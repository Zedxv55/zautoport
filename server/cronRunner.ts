import crypto from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { PlatformConnectionDoc, PostJobDoc } from '../src/types/autoport.ts';
import { PublishError, publishJobToPlatform, type PlatformSecretRecord } from './publishers.ts';

const LOCK_DURATION_MS = 5 * 60 * 1000;
const MAX_RETRIES = 3;

export interface CronRunSummary {
  claimed: number;
  published: number;
  polling: number;
  retried: number;
  failed: number;
}

/**
 * Reserves due scheduled jobs and expired-lock processing jobs atomically
 * using a Firestore transaction so concurrent cron invocations never double-post.
 */
async function claimJobsTransactionally(
  db: Firestore,
  workerId: string,
  ownerFilter?: string,
  limitCount = 10,
): Promise<PostJobDoc[]> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const lockExpiresAt = new Date(nowMs + LOCK_DURATION_MS).toISOString();

  let dueQuery = db
    .collection('post_jobs')
    .where('status', '==', 'scheduled')
    .where('scheduledAt', '<=', nowIso)
    .orderBy('scheduledAt', 'asc')
    .limit(limitCount);

  if (ownerFilter) {
    dueQuery = db
      .collection('post_jobs')
      .where('ownerId', '==', ownerFilter)
      .where('status', '==', 'scheduled')
      .where('scheduledAt', '<=', nowIso)
      .orderBy('scheduledAt', 'asc')
      .limit(limitCount);
  }

  // Also check processing jobs that need polling or whose lock expired (and not uncertain)
  const processingQuery = ownerFilter
    ? db
        .collection('post_jobs')
        .where('ownerId', '==', ownerFilter)
        .where('status', '==', 'processing')
        .where('lockExpiresAt', '<=', nowIso)
        .orderBy('lockExpiresAt', 'asc')
        .limit(5)
    : db
        .collection('post_jobs')
        .where('status', '==', 'processing')
        .where('lockExpiresAt', '<=', nowIso)
        .orderBy('lockExpiresAt', 'asc')
        .limit(5);

  const [dueSnap, procSnap] = await Promise.all([dueQuery.get(), processingQuery.get()]);
  const candidateRefs = [...dueSnap.docs, ...procSnap.docs].map((d) => d.ref);
  if (candidateRefs.length === 0) return [];

  const claimed: PostJobDoc[] = [];

  await db.runTransaction(async (tx) => {
    const snapshots = await Promise.all(candidateRefs.map((ref) => tx.get(ref)));
    for (const snap of snapshots) {
      if (!snap.exists) continue;
      const data = snap.data() as Omit<PostJobDoc, 'id'>;
      const canClaimScheduled =
        data.status === 'scheduled' && data.scheduledAt <= nowIso && !data.uncertainPublish;
      const canClaimPollingOrExpired =
        data.status === 'processing' &&
        !data.uncertainPublish &&
        (!data.lockExpiresAt || data.lockExpiresAt <= nowIso);

      if (!canClaimScheduled && !canClaimPollingOrExpired) {
        continue;
      }

      tx.update(snap.ref, {
        status: 'processing',
        lockExpiresAt,
        lockOwner: workerId,
        updatedAt: FieldValue.serverTimestamp(),
      });

      claimed.push({
        id: snap.id,
        ...data,
        status: 'processing',
        lockExpiresAt,
        lockOwner: workerId,
      });
    }
  });

  return claimed;
}

async function processSingleJob(
  db: Firestore,
  job: PostJobDoc,
): Promise<'published' | 'polling' | 'retried' | 'failed'> {
  const connId = `${job.ownerId}_${job.platform}`;
  const connRef = db.collection('platform_connections').doc(connId);
  const secretRef = db.collection('platform_secrets').doc(connId);
  const jobRef = db.collection('post_jobs').doc(job.id);

  try {
    const [connSnap, secretSnap] = await Promise.all([connRef.get(), secretRef.get()]);
    if (!connSnap.exists || !secretSnap.exists) {
      throw new PublishError(`ยังไม่ได้เชื่อมต่อบัญชี ${job.platform}`, { needsReconnect: true });
    }

    const connection = connSnap.data() as PlatformConnectionDoc;
    const secretDoc = secretSnap.data() as PlatformSecretRecord;

    if (connection.status !== 'connected') {
      throw new PublishError(`บัญชี ${job.platform} ยังไม่พร้อมใช้งาน (${connection.status})`, {
        needsReconnect: connection.status === 'needs_reconnect',
      });
    }

    const outcome = await publishJobToPlatform(job, connection, secretDoc, async (updated) => {
      await secretRef.update({
        ...updated,
        updatedAt: FieldValue.serverTimestamp(),
      });
      await connRef.update({
        tokenExpiresAt: new Date(updated.tokenExpiresAtMs).toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    if (outcome.state === 'polling') {
      // Release lock in 30 seconds so the next 1-minute cron tick picks it up
      const nextCheckIso = new Date(Date.now() + 30 * 1000).toISOString();
      await jobRef.update({
        status: 'processing',
        platformContainerId: outcome.containerId,
        lockExpiresAt: nextCheckIso,
        lockOwner: '',
        updatedAt: FieldValue.serverTimestamp(),
      });
      return 'polling';
    }

    await jobRef.update({
      status: 'published',
      publishedId: outcome.publishedId,
      publishedUrl: outcome.publishedUrl,
      lockExpiresAt: '',
      lockOwner: '',
      errorMessage: '',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return 'published';
  } catch (err) {
    const pubErr =
      err instanceof PublishError
        ? err
        : new PublishError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ');

    if (pubErr.needsReconnect) {
      await connRef
        .update({
          status: 'needs_reconnect',
          lastError: pubErr.message.slice(0, 500),
          updatedAt: FieldValue.serverTimestamp(),
        })
        .catch(() => {});
    }

    if (pubErr.uncertain) {
      // Never auto-retry if outcome on platform is uncertain
      await jobRef.update({
        status: 'failed',
        uncertainPublish: true,
        lockExpiresAt: '',
        lockOwner: '',
        errorMessage: pubErr.message.slice(0, 1000),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return 'failed';
    }

    const nextAttempts = (job.attempts || 0) + 1;
    if (pubErr.retryable && nextAttempts < MAX_RETRIES) {
      const backoffMs = Math.pow(2, nextAttempts) * 60 * 1000;
      await jobRef.update({
        status: 'scheduled',
        attempts: nextAttempts,
        scheduledAt: new Date(Date.now() + backoffMs).toISOString(),
        lockExpiresAt: '',
        lockOwner: '',
        errorMessage: `ลองใหม่ครั้งที่ ${nextAttempts}/${MAX_RETRIES}: ${pubErr.message}`.slice(0, 1000),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return 'retried';
    }

    await jobRef.update({
      status: 'failed',
      attempts: Math.min(MAX_RETRIES, nextAttempts),
      lockExpiresAt: '',
      lockOwner: '',
      errorMessage: pubErr.message.slice(0, 1000),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return 'failed';
  }
}

export async function runDueJobs(db: Firestore, ownerFilter?: string): Promise<CronRunSummary> {
  const workerId = `worker_${crypto.randomBytes(6).toString('hex')}`;
  const jobs = await claimJobsTransactionally(db, workerId, ownerFilter, 10);

  const summary: CronRunSummary = {
    claimed: jobs.length,
    published: 0,
    polling: 0,
    retried: 0,
    failed: 0,
  };

  if (jobs.length === 0) return summary;

  // Fault isolation: each job runs independently via Promise.allSettled
  const settled = await Promise.allSettled(jobs.map((job) => processSingleJob(db, job)));
  for (const item of settled) {
    if (item.status === 'fulfilled') {
      summary[item.value] += 1;
    } else {
      summary.failed += 1;
    }
  }

  return summary;
}
