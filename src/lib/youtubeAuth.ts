import { getChannel, youtubeScopes, YouTubeError } from './youtube';

interface GoogleResponse { access_token?: string; expires_in: number; error?: string }
interface Identity {
  initTokenClient(options: {
    client_id: string; scope: string; prompt: string; include_granted_scopes: boolean;
    callback: (response: GoogleResponse) => void;
    error_callback: () => void;
  }): { requestAccessToken(): void };
}
declare global {
  interface Window { google?: { accounts?: { oauth2?: Identity } } }
}

// Public web client ID only. No client secret or refresh token is used in the browser.
const clientId = import.meta.env.VITE_YOUTUBE_CLIENT_ID?.trim() || '478055218387-urssm44d8n4i3hkcn1csp4fv47ke6enb.apps.googleusercontent.com';
export function prepareGoogle() {
  if (!clientId || document.getElementById('google-identity')) return;
  const script = document.createElement('script');
  script.id = 'google-identity';
  script.async = true;
  script.src = 'https://accounts.google.com/gsi/client';
  script.onerror = () => script.remove();
  document.head.appendChild(script);
}

function requestGoogle(): Promise<GoogleResponse> {
  return new Promise((resolve, reject) => {
    const oauth = window.google?.accounts?.oauth2;
    if (!oauth) {
      prepareGoogle();
      return reject(new YouTubeError('กำลังโหลด Google กรุณาตรวจเครือข่ายแล้วลองอีกครั้ง'));
    }
    const client = oauth.initTokenClient({
      client_id: clientId, scope: youtubeScopes.join(' '), prompt: 'select_account',
      include_granted_scopes: false,
      callback: resolve,
      error_callback: () => reject(new YouTubeError('หน้าต่าง Google ปิดหรือถูกบล็อก กรุณาอนุญาตป๊อปอัป')),
    });
    client.requestAccessToken();
  });
}

export async function authorizeChannel(signal: AbortSignal) {
  const { access_token, expires_in } = await requestGoogle();
  signal.throwIfAborted();
  if (!access_token) throw new YouTubeError('ยังไม่ได้รับอนุญาตจาก Google');
  return getChannel(access_token, Date.now() + (Number(expires_in || 3600) - 60) * 1000, signal);
}
