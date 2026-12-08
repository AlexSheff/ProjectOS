export type ContentPlatform =
  | 'facebook_page'
  | 'facebook_group'
  | 'instagram'
  | 'youtube'
  | 'telegram'
  | 'x'
  | 'linkedin'
  | 'pinterest';

export type ContentMediaType = 'image' | 'audio' | 'video' | 'document';
export type ContentSourceType = 'text' | 'image' | 'audio' | 'video' | 'link' | 'carousel';
export type VariantWorkflowStatus = 'DRAFT' | 'REVIEW' | 'APPROVED';

export type PublishingJobStatus =
  | 'DRAFT'
  | 'REVIEW'
  | 'APPROVED'
  | 'SCHEDULED'
  | 'PROCESSING'
  | 'PUBLISHED'
  | 'FAILED'
  | 'RETRY'
  | 'CANCELLED'
  | 'REQUIRES_MANUAL_ACTION';

export type RecurrenceRule = 'none' | 'daily' | 'weekly' | 'monthly';

export type AutomationTriggerType =
  | 'scheduled_datetime'
  | 'recurring_schedule'
  | 'new_project'
  | 'project_status_change'
  | 'new_youtube_video'
  | 'new_rss_item'
  | 'new_content_item'
  | 'event_approaching'
  | 'content_expiration'
  | 'queue_below_threshold'
  | 'manual';

export type AutomationActionType =
  | 'create_draft'
  | 'generate_variants'
  | 'enqueue_job'
  | 'schedule_job'
  | 'internal_notification'
  | 'archive_evergreen'
  | 'collect_analytics';

export type AIProviderId = 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'custom';

export interface PlatformCapabilityMatrix {
  text: boolean;
  image: boolean;
  video: boolean;
  carousel: boolean;
  scheduled: boolean;
  comments: boolean;
  analytics: boolean;
}

export interface ContentItem {
  id: string;
  ownerId: string;
  projectId: string;
  campaignId?: string;
  title: string;
  body: string;
  contentType: ContentSourceType;
  topic: string;
  tags: string[];
  hashtags: string[];
  mentions: string[];
  ctaText: string;
  ctaUrl: string;
  mediaAssetIds: string[];
  isTemplate: boolean;
  archived: boolean;
  expiresAtIso?: string;
  revision: number;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ContentRevision {
  id: string;
  ownerId: string;
  contentItemId: string;
  revision: number;
  title: string;
  body: string;
  note: string;
  schemaVersion: number;
  createdAt?: unknown;
}

export interface ContentVariant {
  id: string;
  ownerId: string;
  projectId: string;
  contentItemId: string;
  platform: ContentPlatform;
  title: string;
  body: string;
  hashtags: string[];
  mentions: string[];
  ctaText: string;
  ctaUrl: string;
  mediaAssetIds: string[];
  characterCount: number;
  validationErrors: string[];
  workflowStatus: VariantWorkflowStatus;
  aiGenerated: boolean;
  aiProvider?: string;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MediaAsset {
  id: string;
  ownerId: string;
  projectId: string;
  contentItemId?: string;
  name: string;
  mediaType: ContentMediaType;
  mimeType: string;
  sizeBytes: number;
  storagePath?: string;
  downloadUrl?: string;
  sourceUrl?: string;
  altText: string;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublishingChannel {
  id: string;
  ownerId: string;
  projectId: string;
  platform: ContentPlatform;
  displayName: string;
  accountHandle: string;
  externalAccountId: string;
  status: 'connected' | 'manual_only' | 'expired' | 'disconnected' | 'error';
  oauthScopes: string[];
  capabilities: PlatformCapabilityMatrix;
  tokenExpiresAt?: string;
  lastVerifiedAt?: string;
  lastError?: string;
  enabled: boolean;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublishingJob {
  id: string;
  ownerId: string;
  projectId: string;
  contentItemId: string;
  variantId: string;
  channelId: string;
  campaignId?: string;
  platform: ContentPlatform;
  status: PublishingJobStatus;
  scheduledAtIso: string;
  timezone: string;
  scheduledEpochMs: number;
  idempotencyKey: string;
  retryCount: number;
  maxRetries: number;
  nextRetryAtMs?: number;
  recurrenceRule: RecurrenceRule;
  queuePaused: boolean;
  externalPostId?: string;
  externalUrl?: string;
  manualInstructions?: string;
  lastError?: string;
  lockedBy?: string;
  lockedAtMs?: number;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Campaign {
  id: string;
  ownerId: string;
  projectId: string;
  name: string;
  objective: string;
  status: 'active' | 'paused' | 'completed' | 'archived';
  startDate: string;
  endDate: string;
  targetChannels: string[];
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AutomationRule {
  id: string;
  ownerId: string;
  projectId: string;
  name: string;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  targetPlatform?: ContentPlatform;
  rssOrSourceUrl?: string;
  minQueueThreshold?: number;
  conditionStatus?: string;
  conditionContentType?: string;
  actions: AutomationActionType[];
  delayMinutes: number;
  maxExecutions: number;
  executionCount: number;
  retryLimit: number;
  cooldownMinutes: number;
  lastExecutedAtIso?: string;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AutomationExecution {
  id: string;
  ownerId: string;
  projectId: string;
  ruleId: string;
  ruleName: string;
  triggerType: AutomationTriggerType;
  status: 'succeeded' | 'skipped' | 'failed';
  summary: string;
  createdJobIds: string[];
  error?: string;
  executedAtMs: number;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicationHistoryRecord {
  id: string;
  ownerId: string;
  projectId: string;
  jobId: string;
  contentItemId: string;
  variantId: string;
  channelId: string;
  platform: ContentPlatform;
  action:
    | 'queued'
    | 'published'
    | 'failed'
    | 'retried'
    | 'cancelled'
    | 'manual_completed'
    | 'auth_connected'
    | 'auth_revoked';
  externalPostId?: string;
  externalUrl?: string;
  detail: string;
  recordedAtMs: number;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AnalyticsRecord {
  id: string;
  ownerId: string;
  projectId: string;
  channelId: string;
  campaignId?: string;
  jobId?: string;
  platform: ContentPlatform;
  sourceApi: string;
  metricWindow: string;
  impressions: number;
  reach: number;
  engagement: number;
  clicks: number;
  videoViews: number;
  failuresCount: number;
  fetchedAtIso: string;
  dataDelayNotice: string;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AIProviderConfig {
  id: string;
  ownerId: string;
  enabled: boolean;
  provider: AIProviderId;
  model: string;
  customEndpoint?: string;
  hasApiKey: boolean;
  requireManualApproval: boolean;
  allowAutoPublishGenerated: boolean;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const CONTENT_LIMITS = {
  SCHEMA_VERSION: 1,
  TITLE_MAX: 180,
  BODY_MAX: 20000,
  TOPIC_MAX: 100,
  CTA_TEXT_MAX: 80,
  URL_MAX: 500,
  MAX_ARRAY_10: 10,
  TAG_MAX: 48,
  NOTES_MAX: 500,
} as const;
