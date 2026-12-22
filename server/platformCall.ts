import { timedFetch } from './http.ts';
// Small helpers shared by every route that talks to Facebook, Instagram or TikTok.
export type Data = Record<string, any>;
export type Session = {
  uid: string; p: string; expires: number; token: string; accountId: string;
  pageTokens?: Record<string, string>; r?: string; rx?: number;
};

export class Problem extends Error {
  status: number;
  uncertain: boolean;
  constructor(message: string, status = 400, uncertain = false) {
    super(message);
    this.status = status;
    this.uncertain = uncertain;
  }
}

export const REASONS: Record<string, string> = {
  unaudited_client_can_only_post_to_private_accounts: 'TikTok: ตั้งบัญชีเป็น "ส่วนตัว" ในแอปก่อน แล้วเลือก "เฉพาะฉัน" (แอปยังไม่ผ่านการตรวจ)',
  spam_risk_too_many_posts: 'TikTok: วันนี้บัญชีนี้โพสต์ครบโควตาแล้ว ลองใหม่พรุ่งนี้',
  reached_active_user_cap: 'TikTok: วันนี้มีคนโพสต์ผ่านแอปครบจำนวนแล้ว ลองใหม่พรุ่งนี้',
  rate_limit_exceeded: 'TikTok: ส่งถี่เกินไป รอ 1 นาทีแล้วกดอีกครั้ง',
  access_token_invalid: 'สิทธิ์ TikTok หมดอายุ กรุณาเชื่อมบัญชีใหม่',
};

export async function call(url: string, init: RequestInit): Promise<Data> {
  const res = await timedFetch(url, init);
  const data = (await res.json().catch(() => ({}))) as Data;
  const code = data.error?.code;
  if (!res.ok || (code && code !== 'ok')) {
    throw new Problem(REASONS[code] || data.error?.message || data.debug_info?.message || 'แพลตฟอร์มปฏิเสธคำขอ (' + res.status + ')', 502);
  }
  return data;
}

export const json = (token: string, body: object): RequestInit => ({
  method: 'POST',
  headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8' },
  body: JSON.stringify(body),
});

export const digits = (value: unknown) => {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) throw new Problem('รหัสอัปโหลดไม่ถูกต้อง');
  return value;
};
