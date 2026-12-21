import type { Channel } from './youtube';
import type { SocialPlatform, SocialSession } from './socialPost';

/** Connected accounts remembered on this device, separately for each signed-in email. */
export type Accounts = { youtube: Channel | null; social: Partial<Record<SocialPlatform, SocialSession>> };
const key = (uid: string) => 'zautoport:accounts:' + uid;

export function loadAccounts(uid: string): Accounts {
  try {
    const saved = JSON.parse(localStorage.getItem(key(uid)) || '{}') as Partial<Accounts>;
    const live = (a?: { expires: number } | null) => !!a && a.expires > Date.now();
    return {
      youtube: live(saved.youtube) ? saved.youtube! : null,
      social: Object.fromEntries(Object.entries(saved.social || {}).filter(([, a]) => live(a))),
    };
  } catch {
    return { youtube: null, social: {} };
  }
}

export function saveAccounts(uid: string, accounts: Accounts) {
  try { localStorage.setItem(key(uid), JSON.stringify(accounts)); } catch { /* storage full or blocked */ }
}
