export type PlatformId = 'facebook' | 'instagram' | 'youtube' | 'tiktok';

export type ConnectionStatus = 'unconfigured' | 'disconnected' | 'connected' | 'needs_reconnect';

export type JobStatus = 'scheduled' | 'processing' | 'published' | 'failed' | 'cancelled';

export type ScheduleMode = 'now' | 'scheduled' | 'staggered' | 'recurring';

export type IntervalUnit = 'minutes' | 'hours' | 'days';

export type YouTubePrivacy = 'public' | 'unlisted' | 'private';

export type TikTokPrivacy =
  | 'PUBLIC_TO_EVERYONE'
  | 'MUTUAL_FOLLOW_FRIENDS'
  | 'FOLLOWER_OF_CREATOR'
  | 'SELF_ONLY'
  | '';

export interface NodePosition {
  x: number;
  y: number;
}

/** A card on the canvas: a platform name ('youtube') or a copy of it ('youtube#2'). */
export type NodeKey = string;
export const platformOf = (key: NodeKey): PlatformId => key.split('#')[0] as PlatformId;

export interface WorkspaceDoc {
  ownerId: string;
  nodePositions: Record<string, NodePosition>;
  activePlatforms: NodeKey[];
  viewport: {
    x: number;
    y: number;
    zoom: number;
  };
  recurringSlots: Record<'0' | '1' | '2' | '3' | '4' | '5' | '6', string[]>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoAssetDoc {
  /** Held in this tab only. */
  file?: File;
  id: string;
  ownerId: string;
  fileName: string;
  storagePath: string;
  mimeType: 'video/mp4' | 'video/quicktime' | 'video/webm' | 'video/x-msvideo';
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  sortOrder: number;
  status: 'ready' | 'archived';
  previewUrl?: string;
  uploadProgress?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FacebookPageSummary {
  id: string;
  name: string;
  category?: string;
  pictureUrl?: string;
}

export interface TikTokCreatorInfo {
  creatorAvatarUrl?: string;
  creatorUsername?: string;
  creatorNickname?: string;
  privacyLevelOptions?: string[];
  stitchDisabled?: boolean;
  duetDisabled?: boolean;
  commentDisabled?: boolean;
  maxVideoDurationSec?: number;
  fetchedAt?: string;
}

export interface PlatformConnectionDoc {
  ownerId: string;
  platform: PlatformId;
  hasCredentials: boolean;
  maskedClientId: string;
  status: ConnectionStatus;
  accountId: string;
  accountName: string;
  accountAvatar: string;
  pages: FacebookPageSummary[];
  selectedPageId: string;
  creatorInfo: TikTokCreatorInfo;
  tokenExpiresAt: string;
  lastError: string;
  updatedAt?: unknown;
}

export interface PlatformOptions {
  youtubePrivacy?: YouTubePrivacy;
  youtubeMadeForKids?: boolean;
  facebookPageId?: string;
  facebookPageName?: string;
  tiktokPrivacyLevel?: TikTokPrivacy;
  tiktokAllowComment?: boolean;
  tiktokAllowDuet?: boolean;
  tiktokAllowStitch?: boolean;
  tiktokCommercialContent?: boolean;
  tiktokBrandOrganic?: boolean;
  tiktokBrandedContent?: boolean;
  tiktokTermsAccepted?: boolean;
}

export interface PerVideoPlatformContent {
  caption: string;
  hashtags: string;
  youtubeTitle: string;
}

export interface PostJobDoc {
  id: string;
  ownerId: string;
  batchId: string;
  videoId: string;
  videoFileName: string;
  storagePath: string;
  videoMimeType: string;
  videoSizeBytes: number;
  videoDurationSec: number;
  platform: PlatformId;
  caption: string;
  hashtags: string;
  youtubeTitle: string;
  platformOptions: PlatformOptions;
  scheduleMode: ScheduleMode;
  scheduledAt: string;
  status: JobStatus;
  attempts: number;
  lockExpiresAt: string;
  lockOwner: string;
  uncertainPublish: boolean;
  platformContainerId: string;
  publishedId: string;
  publishedUrl: string;
  errorMessage: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const PLATFORM_ORDER: PlatformId[] = ['facebook', 'instagram', 'youtube', 'tiktok'];

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  youtube: 'YouTube',
  tiktok: 'TikTok',
};
