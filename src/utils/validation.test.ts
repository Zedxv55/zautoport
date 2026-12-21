import test from 'node:test';
import assert from 'node:assert/strict';
import { validateVideoForPlatform } from './validation';

const sampleVideo = {
  fileName: 'promo.mp4',
  mimeType: 'video/mp4' as const,
  sizeBytes: 25 * 1024 * 1024,
  durationSec: 45,
  width: 1080,
  height: 1920,
};

test('TikTok validation requires explicit privacy level and terms consent', () => {
  const res = validateVideoForPlatform(sampleVideo, 'tiktok', {
    caption: 'ทดสอบวิดีโอ',
    hashtags: '#autoport',
    youtubeTitle: '',
    platformOptions: {
      tiktokPrivacyLevel: '',
      tiktokTermsAccepted: false,
    },
  });
  assert.equal(res.valid, false);
  assert.equal(res.errors.length, 2);
});

test('Instagram Reels rejects videos longer than 15 minutes', () => {
  const res = validateVideoForPlatform(
    { ...sampleVideo, durationSec: 901 },
    'instagram',
    {
      caption: 'IG Reel',
      hashtags: '',
      youtubeTitle: '',
      platformOptions: {},
    },
  );
  assert.equal(res.valid, false);
  assert.match(res.errors[0], /900 วินาที/);
});

test('YouTube validation passes with valid title and video', () => {
  const res = validateVideoForPlatform(
    { ...sampleVideo, mimeType: 'video/webm', durationSec: 300 },
    'youtube',
    {
      caption: 'คำอธิบายคลิป',
      hashtags: '#vlog',
      youtubeTitle: 'รีวิวระบบ zautoport',
      platformOptions: { youtubePrivacy: 'unlisted', youtubeMadeForKids: false },
    },
  );
  assert.equal(res.valid, true);
});
