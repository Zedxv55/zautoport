import { call, json, Problem, type Data } from './platformCall.ts';
import { fetchTikTokCreatorInfo } from './oauth.ts';
import { calculateTikTokChunks } from './publishers.ts';

/** Checks the chosen settings against the account, then opens a TikTok file upload. */
export async function startTikTokUpload(token: string, a: { size: number; durationSec: number; caption: string; options: Data }) {
  const o = a.options || {};
  if (!Number.isSafeInteger(a.size) || a.size <= 0) throw new Problem('ขนาดคลิปไม่ถูกต้อง');
  if (!o.tiktokPrivacyLevel || !o.tiktokTermsAccepted) throw new Problem('เลือกความเป็นส่วนตัวและยอมรับเงื่อนไข TikTok ก่อน');
  const creator = await fetchTikTokCreatorInfo(token);
  if (!creator.privacyLevelOptions?.includes(o.tiktokPrivacyLevel)) throw new Problem('บัญชีนี้ใช้ความเป็นส่วนตัวที่เลือกไม่ได้');
  if (Number(a.durationSec) > (creator.maxVideoDurationSec || 600)) throw new Problem('คลิปยาวเกินที่บัญชี TikTok นี้รับได้');
  const chunks = calculateTikTokChunks(a.size);
  const data = await call('https://open.tiktokapis.com/v2/post/publish/video/init/', json(token, {
    post_info: {
      title: String(a.caption || '').slice(0, 2200),
      privacy_level: o.tiktokPrivacyLevel,
      disable_comment: creator.commentDisabled || !o.tiktokAllowComment,
      disable_duet: creator.duetDisabled || !o.tiktokAllowDuet,
      disable_stitch: creator.stitchDisabled || !o.tiktokAllowStitch,
      brand_content_toggle: Boolean(o.tiktokCommercialContent && o.tiktokBrandedContent),
      brand_organic_toggle: Boolean(o.tiktokCommercialContent && o.tiktokBrandOrganic),
    },
    source_info: { source: 'FILE_UPLOAD', video_size: a.size, chunk_size: chunks.chunkSize, total_chunk_count: chunks.totalChunkCount },
  }));
  return { publishId: String(data.data.publish_id), uploadUrl: String(data.data.upload_url), ranges: chunks.ranges };
}

/** One poll of a TikTok upload. */
export async function tikTokStatus(token: string, publishId: string): Promise<{ pending: true } | { id: string; url: string }> {
  const data = await call('https://open.tiktokapis.com/v2/post/publish/status/fetch/', json(token, { publish_id: publishId }));
  const status = data.data?.status;
  if (status === 'PUBLISH_COMPLETE') return { id: String(data.data.publicaly_available_post_id?.[0] || publishId), url: 'https://www.tiktok.com/' };
  if (status === 'FAILED') throw new Problem('TikTok เผยแพร่ไม่สำเร็จ (' + (data.data.fail_reason || status) + ')');
  return { pending: true };
}
