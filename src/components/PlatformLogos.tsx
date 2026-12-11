import type { PlatformId } from '../types/autoport';

export function PlatformLogo({
  platform,
  className = 'w-6 h-6',
}: {
  platform: PlatformId;
  className?: string;
}) {
  if (platform === 'facebook') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="#1877F2" />
        <path
          d="M15.6 12.7l.45-2.9h-2.78V7.92c0-.79.39-1.56 1.63-1.56h1.26V3.9S15.02 3.7 13.93 3.7c-2.27 0-3.75 1.38-3.75 3.87V9.8H7.65v2.9h2.53v7.02a10.2 10.2 0 003.09 0V12.7h2.33z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  if (platform === 'instagram') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <defs>
          <linearGradient id="ig-grad" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F58529" />
            <stop offset="50%" stopColor="#DD2A7B" />
            <stop offset="100%" stopColor="#8134AF" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="20" height="20" rx="6" fill="url(#ig-grad)" />
        <rect
          x="6.2"
          y="6.2"
          width="11.6"
          height="11.6"
          rx="3.4"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="1.7"
        />
        <circle cx="12" cy="12" r="2.8" fill="none" stroke="#FFFFFF" strokeWidth="1.7" />
        <circle cx="15.7" cy="8.3" r="0.9" fill="#FFFFFF" />
      </svg>
    );
  }

  if (platform === 'youtube') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <rect x="2" y="5" width="20" height="14" rx="4" fill="#FF0000" />
        <polygon points="10,8.8 15.8,12 10,15.2" fill="#FFFFFF" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#0B0F17" stroke="#334155" strokeWidth="1" />
      <path
        d="M14.2 6.2c.4 1.6 1.5 2.7 3.1 2.9v2.2c-1.1 0-2.1-.35-3.1-.95v4.35a4.2 4.2 0 11-4.2-4.2c.25 0 .5.02.75.07v2.25a2 2 0 101.25 1.88V6.2h2.2z"
        fill="#25F4EE"
        transform="translate(-0.4,-0.3)"
      />
      <path
        d="M14.2 6.2c.4 1.6 1.5 2.7 3.1 2.9v2.2c-1.1 0-2.1-.35-3.1-.95v4.35a4.2 4.2 0 11-4.2-4.2c.25 0 .5.02.75.07v2.25a2 2 0 101.25 1.88V6.2h2.2z"
        fill="#FE2C55"
        transform="translate(0.4,0.3)"
      />
      <path
        d="M14.2 6.2c.4 1.6 1.5 2.7 3.1 2.9v2.2c-1.1 0-2.1-.35-3.1-.95v4.35a4.2 4.2 0 11-4.2-4.2c.25 0 .5.02.75.07v2.25a2 2 0 101.25 1.88V6.2h2.2z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

export const PLATFORM_GUIDE_STEPS: Record<
  PlatformId,
  {
    portalName: string;
    portalUrl: string;
    idLabel: string;
    secretLabel: string;
    steps: string[];
  }
> = {
  facebook: {
    portalName: 'Meta for Developers',
    portalUrl: 'https://developers.facebook.com/apps/',
    idLabel: 'App ID (Client ID)',
    secretLabel: 'App Secret (Client Secret)',
    steps: [
      'เข้าไปที่ Meta for Developers แล้วกดสร้างแอปใหม่ (Create App) เลือกประเภท Business',
      'เพิ่มผลิตภัณฑ์ Facebook Login for Business เข้าไปในแอป',
      'ไปที่เมนู Facebook Login > Settings แล้วนำ Redirect URI ด้านบนไปใส่ในช่อง Valid OAuth Redirect URIs',
      'เปิดขอสิทธิ์ pages_show_list, pages_read_engagement และ pages_manage_posts (สำหรับโพสต์ลงเพจและ Reels)',
      'ไปที่ App Settings > Basic เพื่อคัดลอก App ID และ App Secret มากรอกในช่องด้านล่าง',
    ],
  },
  instagram: {
    portalName: 'Meta for Developers (Instagram API)',
    portalUrl: 'https://developers.facebook.com/apps/',
    idLabel: 'Instagram App ID',
    secretLabel: 'Instagram App Secret',
    steps: [
      'ตรวจสอบว่าบัญชี Instagram ของคุณเปลี่ยนเป็นบัญชี Business หรือ Creator แล้ว',
      'สร้างแอปใน Meta for Developers และเพิ่มผลิตภัณฑ์ Instagram (Instagram API with Instagram Login)',
      'ไปที่การตั้งค่า Business Login for Instagram แล้วนำ Redirect URI ด้านบนไปเพิ่มใน Valid OAuth Redirect URIs',
      'กำหนด Scopes ที่ต้องการ: instagram_business_basic และ instagram_business_content_publish',
      'คัดลอก Instagram App ID และ Instagram App Secret มากรอกและบันทึก',
    ],
  },
  youtube: {
    portalName: 'Google Cloud Console',
    portalUrl: 'https://console.cloud.google.com/apis/credentials',
    idLabel: 'OAuth Client ID',
    secretLabel: 'OAuth Client Secret',
    steps: [
      'เปิด Google Cloud Console เลือกโปรเจกต์ แล้วเปิดใช้งาน YouTube Data API v3 ในเมนู APIs & Services',
      'ตั้งค่า OAuth Consent Screen (ใส่ชื่อแอป อีเมล และเพิ่ม Test Users หากยังอยู่ในโหมด Testing)',
      'ไปที่ Credentials > Create Credentials > OAuth client ID และเลือกประเภท Web application',
      'นำ Redirect URI ด้านบนไปเพิ่มในช่อง Authorized redirect URIs แล้วกดบันทึก',
      'คัดลอก Client ID และ Client Secret มากรอกในช่องด้านล่าง',
    ],
  },
  tiktok: {
    portalName: 'TikTok for Developers',
    portalUrl: 'https://developers.tiktok.com/apps/',
    idLabel: 'Client Key',
    secretLabel: 'Client Secret',
    steps: [
      'เข้าสู่ระบบ TikTok for Developers และสร้างแอปใหม่ใน Manage Apps',
      'เปิดใช้งานผลิตภัณฑ์ Login Kit และ Content Posting API (เลือก Direct Post)',
      'ในส่วน Login Kit > Web ให้เพิ่ม Redirect URI ด้านบนลงใน Redirect URI',
      'เพิ่ม Scopes ที่จำเป็น: user.info.basic และ video.publish',
      'คัดลอก Client Key และ Client Secret มากรอกในช่องด้านล่าง (โหมด Sandbox ใช้ได้เฉพาะบัญชี Test User ที่เพิ่มไว้)',
    ],
  },
};
