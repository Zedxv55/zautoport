import type {
  PlatformConnectionDoc,
  PlatformId,
  PlatformOptions,
  VideoAssetDoc,
} from '../types/autoport';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export const PLATFORM_SPECS: Record<
  PlatformId,
  {
    maxSizeBytes: number;
    minDurationSec: number;
    maxDurationSec: number;
    maxCaptionChars: number;
    allowedMimeTypes: string[];
  }
> = {
  facebook: {
    maxSizeBytes: 1024 * 1024 * 1024, // 1 GB: single-request upload
    minDurationSec: 3,
    maxDurationSec: 1200,
    maxCaptionChars: 5000,
    allowedMimeTypes: ['video/mp4', 'video/quicktime'],
  },
  instagram: {
    maxSizeBytes: 300 * 1024 * 1024, // Instagram Reels API limit
    minDurationSec: 3,
    maxDurationSec: 900,
    maxCaptionChars: 2200,
    allowedMimeTypes: ['video/mp4', 'video/quicktime'],
  },
  youtube: {
    maxSizeBytes: 4 * 1024 * 1024 * 1024, // 4 GB browser limit
    minDurationSec: 1,
    maxDurationSec: 43200, // 12 hours
    maxCaptionChars: 5000,
    allowedMimeTypes: ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-msvideo'],
  },
  tiktok: {
    maxSizeBytes: 4 * 1024 * 1024 * 1024, // 4 GB
    minDurationSec: 1,
    maxDurationSec: 600, // overridden by creator_info.maxVideoDurationSec when present
    maxCaptionChars: 2200,
    allowedMimeTypes: ['video/mp4', 'video/quicktime', 'video/webm'],
  },
};

export function validateVideoForPlatform(
  video: Pick<VideoAssetDoc, 'fileName' | 'mimeType' | 'sizeBytes' | 'durationSec' | 'width' | 'height'>,
  platform: PlatformId,
  options: {
    caption: string;
    hashtags: string;
    youtubeTitle: string;
    platformOptions: PlatformOptions;
    connection?: PlatformConnectionDoc;
  },
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const spec = PLATFORM_SPECS[platform];

  if (!spec.allowedMimeTypes.includes(video.mimeType)) {
    errors.push(
      `ไฟล์ ${video.fileName} (${video.mimeType}) ไม่รองรับบน ${platform} (รองรับ: ${spec.allowedMimeTypes.join(', ')})`,
    );
  }

  if (video.sizeBytes <= 0 || video.sizeBytes > spec.maxSizeBytes) {
    errors.push(`ไฟล์ ${video.fileName} มีขนาดเกินขีดจำกัดของ ${platform} (สูงสุด ${formatFileSize(spec.maxSizeBytes)})`);
  }

  const maxDur =
    platform === 'tiktok' && options.connection?.creatorInfo?.maxVideoDurationSec
      ? options.connection.creatorInfo.maxVideoDurationSec
      : spec.maxDurationSec;

  if (video.durationSec > 0 && video.durationSec < spec.minDurationSec) {
    errors.push(
      `วิดีโอ ${video.fileName} สั้นเกินไปสำหรับ ${platform} (ขั้นต่ำ ${spec.minDurationSec} วินาที)`,
    );
  }

  if (video.durationSec > maxDur) {
    errors.push(
      `วิดีโอ ${video.fileName} ยาว ${Math.round(video.durationSec)} วินาที เกินขีดจำกัดของ ${platform} (สูงสุด ${maxDur} วินาที)`,
    );
  }

  if ((platform === 'instagram' || platform === 'facebook') && video.width > 0 && video.height > 0) {
    if (video.width > video.height) {
      warnings.push(
        `วิดีโอ ${video.fileName} เป็นแนวนอน (${video.width}×${video.height}) — Reels แนะนำสัดส่วนแนวตั้ง 9:16`,
      );
    }
  }

  const combinedCaption = [options.caption.trim(), options.hashtags.trim()].filter(Boolean).join('\n\n');
  if (combinedCaption.length > spec.maxCaptionChars) {
    errors.push(
      `แคปชั่นและแฮชแท็กสำหรับ ${platform} ยาวเกิน ${spec.maxCaptionChars.toLocaleString()} ตัวอักษร`,
    );
  }

  if (platform === 'instagram' && (combinedCaption.match(/#[^\s#]+/g)?.length || 0) > 30) {
    errors.push('Instagram ใส่แฮชแท็กได้ไม่เกิน 30 อัน');
  }

  if (platform === 'youtube') {
    const title = (options.youtubeTitle || '').trim();
    if (!title) {
      errors.push('กรุณากรอกชื่อคลิป YouTube');
    } else if (title.length > 100) {
      errors.push('ชื่อคลิป YouTube ต้องไม่เกิน 100 ตัวอักษร');
    }
  }

  if (platform === 'facebook') {
    const pageId = options.platformOptions.facebookPageId || options.connection?.selectedPageId;
    if (!pageId) {
      errors.push('กรุณาเลือกเพจ Facebook ที่ต้องการโพสต์');
    }
  }

  if (platform === 'tiktok') {
    if (!options.platformOptions.tiktokPrivacyLevel) {
      errors.push('กรุณาเลือกความเป็นส่วนตัวสำหรับ TikTok (ไม่มีค่าเริ่มต้นอัตโนมัติ)');
    }
    if (
      options.platformOptions.tiktokCommercialContent &&
      !options.platformOptions.tiktokBrandOrganic &&
      !options.platformOptions.tiktokBrandedContent
    ) {
      errors.push('เมื่อเปิดการเปิดเผยเนื้อหาเชิงพาณิชย์ TikTok กรุณาเลือกรูปแบบอย่างน้อย 1 ข้อ');
    }
    if (!options.platformOptions.tiktokTermsAccepted) {
      errors.push('กรุณายอมรับเงื่อนไขการเผยแพร่เนื้อหาของ TikTok ก่อนเริ่มโพสต์');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
