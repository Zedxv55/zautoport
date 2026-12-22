import { createHash, createHmac } from 'node:crypto';
import { timedFetch } from './http.ts';

export interface StoredObject { key: string; size: number; lastModified: number }
/** The small slice of S3 that the queue needs. R2 implements it; tests use memory. */
export interface Store {
  put(key: string, body: string | Uint8Array): Promise<void>;
  get(key: string): Promise<string | null>;
  head(key: string): Promise<{ size: number } | null>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<StoredObject[]>;
  range(key: string, start: number, end: number): Promise<Uint8Array>;
  presignPut(key: string, seconds: number): Promise<string>;
  presignGet(key: string, seconds: number): Promise<string>;
}

const sha = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = (path: string) => path.split('/').map(enc).join('/');

export interface SigInput { method: string; host: string; path: string; accessKeyId: string; secret: string; region: string; amz: string }
const keyFor = (secret: string, date: string, region: string) =>
  hmac(hmac(hmac(hmac('AWS4' + secret, date), region), 's3'), 'aws4_request');
const queryString = (q: Record<string, string>) =>
  Object.keys(q).sort().map(k => enc(k) + '=' + enc(q[k])).join('&');

/** Value for the Authorization header. `headers` are the ones to sign (lower-case names). */
export function authorization(i: SigInput & { query?: Record<string, string>; headers: Record<string, string>; payloadHash: string }) {
  const names = Object.keys(i.headers).sort();
  const canonical = [i.method, encPath(i.path), queryString(i.query || {}),
    names.map(n => n + ':' + i.headers[n] + '\n').join(''), names.join(';'), i.payloadHash].join('\n');
  const scope = i.amz.slice(0, 8) + '/' + i.region + '/s3/aws4_request';
  const toSign = ['AWS4-HMAC-SHA256', i.amz, scope, sha(canonical)].join('\n');
  const signature = createHmac('sha256', keyFor(i.secret, i.amz.slice(0, 8), i.region)).update(toSign).digest('hex');
  return `AWS4-HMAC-SHA256 Credential=${i.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
}

/** Query string of a presigned URL that signs only the host header. */
export function presignedQuery(i: SigInput & { seconds: number }) {
  const scope = i.amz.slice(0, 8) + '/' + i.region + '/s3/aws4_request';
  const query: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': i.accessKeyId + '/' + scope,
    'X-Amz-Date': i.amz, 'X-Amz-Expires': String(i.seconds), 'X-Amz-SignedHeaders': 'host',
  };
  const canonical = [i.method, encPath(i.path), queryString(query), 'host:' + i.host + '\n', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', i.amz, scope, sha(canonical)].join('\n');
  const signature = createHmac('sha256', keyFor(i.secret, i.amz.slice(0, 8), i.region)).update(toSign).digest('hex');
  return queryString({ ...query, 'X-Amz-Signature': signature });
}

export interface R2Config { accountId: string; bucket: string; accessKeyId: string; secretAccessKey: string }

export function r2ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): R2Config | undefined {
  const c = {
    accountId: env.R2_ACCOUNT_ID?.trim() || '', bucket: env.R2_BUCKET?.trim() || '',
    accessKeyId: env.R2_ACCESS_KEY_ID?.trim() || '', secretAccessKey: env.R2_SECRET_ACCESS_KEY?.trim() || '',
  };
  return c.accountId && c.bucket && c.accessKeyId && c.secretAccessKey ? c : undefined;
}

/** AWS Signature V4 for Cloudflare R2, written with built-in crypto so no package is needed. */
export function r2Store(cfg: R2Config): Store {
  const host = cfg.accountId + '.r2.cloudflarestorage.com';
  const region = 'auto';
  const stamp = () => new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const pathOf = (key: string) => '/' + cfg.bucket + (key ? '/' + key : '');
  const base = { host, region, accessKeyId: cfg.accessKeyId, secret: cfg.secretAccessKey };

  async function request(method: string, key: string, query: Record<string, string> = {}, body?: string | Uint8Array, extra: Record<string, string> = {}) {
    const amz = stamp();
    const payloadHash = sha(body ?? '');
    const headers = { host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amz };
    const qs = queryString(query);
    return timedFetch('https://' + host + encPath(pathOf(key)) + (qs ? '?' + qs : ''), {
      method, body: body as BodyInit | undefined,
      headers: {
        ...extra, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amz,
        Authorization: authorization({ ...base, method, path: pathOf(key), amz, query, headers, payloadHash }),
      },
    }, 30000);
  }

  const presign = (method: 'GET' | 'PUT', key: string, seconds: number) =>
    'https://' + host + encPath(pathOf(key)) + '?' + presignedQuery({ ...base, method, path: pathOf(key), amz: stamp(), seconds });

  const fail = (what: string, res: Response) => new Error('R2 ' + what + ' failed (' + res.status + ')');
  return {
    async put(key, body) {
      const res = await request('PUT', key, {}, body);
      if (!res.ok) throw fail('put', res);
    },
    async get(key) {
      const res = await request('GET', key);
      if (res.status === 404) return null;
      if (!res.ok) throw fail('get', res);
      return res.text();
    },
    async head(key) {
      const res = await request('HEAD', key);
      if (res.status === 404) return null;
      if (!res.ok) throw fail('head', res);
      return { size: Number(res.headers.get('content-length') || 0) };
    },
    async delete(key) {
      const res = await request('DELETE', key);
      if (!res.ok && res.status !== 404) throw fail('delete', res);
    },
    async list(prefix) {
      const out: StoredObject[] = [];
      let token = '';
      do {
        const res = await request('GET', '', { 'list-type': '2', prefix, ...(token ? { 'continuation-token': token } : {}) });
        if (!res.ok) throw fail('list', res);
        const xml = await res.text();
        for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const part = (tag: string) => new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>').exec(m[1])?.[1] ?? '';
          out.push({ key: part('Key').replace(/&amp;/g, '&'), size: Number(part('Size')), lastModified: Date.parse(part('LastModified')) });
        }
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1] ?? '' : '';
      } while (token);
      return out;
    },
    async range(key, start, end) {
      const res = await request('GET', key, {}, undefined, { Range: `bytes=${start}-${end}` });
      if (!res.ok) throw fail('range', res);
      return new Uint8Array(await res.arrayBuffer());
    },
    presignPut: async (key, seconds) => presign('PUT', key, seconds),
    presignGet: async (key, seconds) => presign('GET', key, seconds),
  };
}

/** In-memory store for tests. */
export function memoryStore(): Store & { objects: Map<string, { body: Uint8Array; at: number }> } {
  const objects = new Map<string, { body: Uint8Array; at: number }>();
  const bytes = (b: string | Uint8Array) => typeof b === 'string' ? new TextEncoder().encode(b) : b;
  return {
    objects,
    async put(key, body) { objects.set(key, { body: bytes(body), at: Date.now() }); },
    async get(key) { const o = objects.get(key); return o ? new TextDecoder().decode(o.body) : null; },
    async head(key) { const o = objects.get(key); return o ? { size: o.body.length } : null; },
    async delete(key) { objects.delete(key); },
    async list(prefix) {
      return [...objects].filter(([k]) => k.startsWith(prefix)).map(([key, o]) => ({ key, size: o.body.length, lastModified: o.at }));
    },
    async range(key, start, end) { return objects.get(key)!.body.slice(start, end + 1); },
    presignPut: async (key) => 'memory://put/' + key,
    presignGet: async (key) => 'memory://get/' + key,
  };
}
