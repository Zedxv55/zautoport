import { buildAuthorizeUrl, getRedirectUri, type ExchangeResult } from './oauth.ts';

// New Meta apps cannot use Instagram Login, so Instagram is connected through
// Facebook Login for Business: the same app keys, a separate configuration.
const graph = 'https://graph.facebook.com/v22.0/';

export function instagramAuthorizeUrl(appId: string, configId: string, state: string) {
  const url = new URL(buildAuthorizeUrl('facebook', appId, state));
  url.searchParams.set('redirect_uri', getRedirectUri('instagram'));
  url.searchParams.delete('scope');
  url.searchParams.set('config_id', configId);
  return url.toString();
}

async function get(path: string, params: Record<string, string>) {
  const res = await fetch(graph + path + '?' + new URLSearchParams(params));
  const data = (await res.json()) as Record<string, any>;
  if (!res.ok || data.error) throw Error(data.error?.message || 'Meta ปฏิเสธคำขอ (' + res.status + ')');
  return data;
}

export async function exchangeInstagramCode(code: string, appId: string, secret: string): Promise<ExchangeResult> {
  const app = { client_id: appId, client_secret: secret };
  const short = await get('oauth/access_token', { ...app, redirect_uri: getRedirectUri('instagram'), code });
  const long = await get('oauth/access_token', { ...app, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token });
  const pages = await get('me/accounts', {
    fields: 'access_token,instagram_business_account{id,username,profile_picture_url}',
    access_token: long.access_token,
  });
  // The first managed Page that has a professional Instagram account linked to it.
  const page = (pages.data || []).find((p: any) => p.instagram_business_account && p.access_token);
  if (!page) throw Error('ไม่พบบัญชี Instagram แบบมืออาชีพที่ผูกกับเพจ Facebook ของคุณ');
  const account = page.instagram_business_account;
  return {
    accessToken: page.access_token,
    refreshToken: '',
    expiresAtMs: Date.now() + Number(long.expires_in || 5184000) * 1000,
    accountId: String(account.id),
    accountName: account.username ? '@' + account.username : 'บัญชี Instagram',
    accountAvatar: account.profile_picture_url || '',
    pages: [],
    pageTokens: {},
    creatorInfo: {},
  };
}
