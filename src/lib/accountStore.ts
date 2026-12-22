import type { Channel } from './youtube';
import type { SocialSession } from './socialPost';
import type { NodePosition } from '../types/autoport';

export type Layout = { extras: string[]; positions: Record<string, NodePosition> };
/** Connected accounts and the canvas layout remembered on this device, separately for each signed-in email. Keys are node keys. */
export type Accounts = { channels: Record<string, Channel>; social: Record<string, SocialSession>; layout: Layout };
const key = (uid: string) => 'zautoport:accounts:' + uid;

export function loadAccounts(uid: string): Accounts {
  try {
    const saved = JSON.parse(localStorage.getItem(key(uid)) || '{}') as Partial<Accounts> & { youtube?: Channel | null };
    // A TikTok account past its day can still be renewed until its refresh time ends.
    const live = (a?: { expires: number; renewUntil?: number } | null) => !!a && Math.max(a.expires, a.renewUntil || 0) > Date.now();
    const channels = { ...(saved.youtube ? { youtube: saved.youtube } : {}), ...(saved.channels || {}) };
    const keep = <T extends { expires: number; renewUntil?: number }>(all: Record<string, T>) =>
      Object.fromEntries(Object.entries(all).filter(([, a]) => live(a))) as Record<string, T>;
    return {
      channels: keep(channels),
      social: keep(saved.social || {}),
      layout: { extras: saved.layout?.extras || [], positions: saved.layout?.positions || {} },
    };
  } catch {
    return { channels: {}, social: {}, layout: { extras: [], positions: {} } };
  }
}

export function saveAccounts(uid: string, accounts: Accounts) {
  try { localStorage.setItem(key(uid), JSON.stringify(accounts)); } catch { /* storage full or blocked */ }
}
