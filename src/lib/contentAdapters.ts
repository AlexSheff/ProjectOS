import {
  ContentItem,
  ContentPlatform,
  ContentVariant,
  MediaAsset,
  PlatformCapabilityMatrix,
  PublishingChannel,
  PublishingJobStatus,
  RecurrenceRule,
} from '../types/contentFactory';

export interface PlatformAdapterSpec {
  platform: ContentPlatform;
  label: string;
  shortLabel: string;
  apiName: string;
  oauthScopes: string[];
  maxTitleChars: number;
  maxBodyChars: number;
  maxMediaCaptionChars?: number;
  requiresMedia: boolean;
  requiresVideo: boolean;
  supportsTextOnly: boolean;
  capabilities: PlatformCapabilityMatrix;
  notes: string;
  manualInstructions?: string;
}

export const PLATFORM_SPECS: Record<ContentPlatform, PlatformAdapterSpec> = {
  facebook_page: {
    platform: 'facebook_page',
    label: 'Facebook Pages',
    shortLabel: 'FB Page',
    apiName: 'Meta Graph API v21.0',
    oauthScopes: ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement'],
    maxTitleChars: 180,
    maxBodyChars: 10000,
    requiresMedia: false,
    requiresVideo: false,
    supportsTextOnly: true,
    capabilities: {
      text: true,
      image: true,
      video: true,
      carousel: true,
      scheduled: true,
      comments: true,
      analytics: true,
    },
    notes: 'Supports official Page feed posts, photo/video uploads, and scheduled publishing via Meta Graph API.',
  },
  facebook_group: {
    platform: 'facebook_group',
    label: 'Facebook Groups',
    shortLabel: 'FB Group',
    apiName: 'Unsupported (Meta Groups API deprecated Apr 2024)',
    oauthScopes: [],
    maxTitleChars: 180,
    maxBodyChars: 10000,
    requiresMedia: false,
    requiresVideo: false,
    supportsTextOnly: true,
    capabilities: {
      text: false,
      image: false,
      video: false,
      carousel: false,
      scheduled: false,
      comments: false,
      analytics: false,
    },
    notes: 'Meta removed official Groups publishing APIs. Jobs route strictly to REQUIRES_MANUAL_ACTION — never scraped or automated unofficially.',
    manualInstructions: 'Copy the formatted variant text and attached media manually into your Facebook Group composer, then mark the job Published.',
  },
  instagram: {
    platform: 'instagram',
    label: 'Instagram Professional',
    shortLabel: 'Instagram',
    apiName: 'Instagram Graph API v21.0',
    oauthScopes: ['instagram_basic', 'instagram_content_publish', 'instagram_manage_insights', 'pages_show_list'],
    maxTitleChars: 120,
    maxBodyChars: 2200,
    requiresMedia: true,
    requiresVideo: false,
    supportsTextOnly: false,
    capabilities: {
      text: false,
      image: true,
      video: true,
      carousel: true,
      scheduled: false,
      comments: true,
      analytics: true,
    },
    notes: 'Requires at least one image or video asset (Business/Creator account linked to a Page). Scheduling runs via ProjectOS Cloud Scheduler.',
  },
  youtube: {
    platform: 'youtube',
    label: 'YouTube',
    shortLabel: 'YouTube',
    apiName: 'YouTube Data API v3 & Analytics API',
    oauthScopes: [
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
    ],
    maxTitleChars: 100,
    maxBodyChars: 5000,
    requiresMedia: true,
    requiresVideo: true,
    supportsTextOnly: false,
    capabilities: {
      text: false,
      image: false,
      video: true,
      carousel: false,
      scheduled: true,
      comments: true,
      analytics: true,
    },
    notes: 'Requires a video asset. Supports native scheduled publishAt timestamps and YouTube Analytics retrieval.',
  },
  telegram: {
    platform: 'telegram',
    label: 'Telegram Channels',
    shortLabel: 'Telegram',
    apiName: 'Telegram Bot API',
    oauthScopes: ['bot_admin_post_messages'],
    maxTitleChars: 180,
    maxBodyChars: 4096,
    maxMediaCaptionChars: 1024,
    requiresMedia: false,
    requiresVideo: false,
    supportsTextOnly: true,
    capabilities: {
      text: true,
      image: true,
      video: true,
      carousel: true,
      scheduled: false,
      comments: false,
      analytics: false,
    },
    notes: 'Uses Bot API sendMessage/sendPhoto/sendVideo/sendMediaGroup. Bot API does not expose channel view analytics.',
  },
  x: {
    platform: 'x',
    label: 'X (Twitter)',
    shortLabel: 'X',
    apiName: 'X API v2',
    oauthScopes: ['tweet.read', 'tweet.write', 'users.read', 'offline.access'],
    maxTitleChars: 120,
    maxBodyChars: 280,
    requiresMedia: false,
    requiresVideo: false,
    supportsTextOnly: true,
    capabilities: {
      text: true,
      image: true,
      video: true,
      carousel: false,
      scheduled: false,
      comments: true,
      analytics: true,
    },
    notes: 'Strict 280-character post limit for standard accounts. Multi-image/video requires media upload permissions.',
  },
  linkedin: {
    platform: 'linkedin',
    label: 'LinkedIn',
    shortLabel: 'LinkedIn',
    apiName: 'LinkedIn Posts API',
    oauthScopes: ['w_member_social', 'r_liteprofile', 'w_organization_social', 'r_organization_social'],
    maxTitleChars: 150,
    maxBodyChars: 3000,
    requiresMedia: false,
    requiresVideo: false,
    supportsTextOnly: true,
    capabilities: {
      text: true,
      image: true,
      video: true,
      carousel: false,
      scheduled: false,
      comments: true,
      analytics: true,
    },
    notes: 'Supports member and organization Posts API. Organization analytics require Community Management API approval.',
  },
  pinterest: {
    platform: 'pinterest',
    label: 'Pinterest',
    shortLabel: 'Pinterest',
    apiName: 'Pinterest API v5',
    oauthScopes: ['pins:read', 'pins:write', 'boards:read', 'user_accounts:read'],
    maxTitleChars: 100,
    maxBodyChars: 800,
    requiresMedia: true,
    requiresVideo: false,
    supportsTextOnly: false,
    capabilities: {
      text: false,
      image: true,
      video: true,
      carousel: true,
      scheduled: false,
      comments: false,
      analytics: true,
    },
    notes: 'Requires an image or video asset plus target board selection stored as externalAccountId.',
  },
};

export const ALL_PLATFORMS: ContentPlatform[] = [
  'facebook_page',
  'instagram',
  'youtube',
  'telegram',
  'x',
  'linkedin',
  'pinterest',
  'facebook_group',
];

export function getPlatformSpec(platform: ContentPlatform): PlatformAdapterSpec {
  return PLATFORM_SPECS[platform];
}

export function composeVariantFullText(
  variant: Pick<ContentVariant, 'title' | 'body' | 'hashtags' | 'mentions' | 'ctaText' | 'ctaUrl' | 'platform'>
): string {
  const parts: string[] = [];
  if (variant.platform === 'youtube' || variant.platform === 'pinterest') {
    if (variant.body.trim()) parts.push(variant.body.trim());
  } else {
    if (variant.title.trim()) parts.push(variant.title.trim());
    if (variant.body.trim()) parts.push(variant.body.trim());
  }

  if (variant.ctaText.trim() || variant.ctaUrl.trim()) {
    const ctaLine = [variant.ctaText.trim(), variant.ctaUrl.trim()].filter(Boolean).join(': ');
    if (ctaLine) parts.push(ctaLine);
  }

  const tags = variant.hashtags
    .map((h) => h.trim())
    .filter(Boolean)
    .map((h) => (h.startsWith('#') ? h : `#${h}`));
  const mentions = variant.mentions
    .map((m) => m.trim())
    .filter(Boolean)
    .map((m) => (m.startsWith('@') ? m : `@${m}`));

  const footer = [...mentions, ...tags].join(' ');
  if (footer) parts.push(footer);

  return parts.join('\n\n').trim();
}

export function validateVariantForPlatform(
  variant: Pick<
    ContentVariant,
    'platform' | 'title' | 'body' | 'hashtags' | 'mentions' | 'ctaText' | 'ctaUrl' | 'mediaAssetIds'
  >,
  mediaAssets: MediaAsset[],
  channel?: PublishingChannel
): {characterCount: number; errors: string[]; manualOnly: boolean} {
  const spec = PLATFORM_SPECS[variant.platform];
  const fullText = composeVariantFullText(variant);
  const characterCount = fullText.length;
  const errors: string[] = [];

  const linkedAssets = mediaAssets.filter((m) => variant.mediaAssetIds.includes(m.id));
  const hasAnyMedia = linkedAssets.length > 0;
  const hasVideo = linkedAssets.some((m) => m.mediaType === 'video');

  if (variant.title.trim().length > spec.maxTitleChars) {
    errors.push(`Title exceeds ${spec.maxTitleChars} characters (${variant.title.trim().length}).`);
  }

  const effectiveBodyLimit =
    hasAnyMedia && spec.maxMediaCaptionChars ? spec.maxMediaCaptionChars : spec.maxBodyChars;

  if (characterCount > effectiveBodyLimit) {
    errors.push(
      `Formatted post exceeds ${spec.label} limit (${characterCount}/${effectiveBodyLimit} chars).`
    );
  }

  if (characterCount === 0 && !hasAnyMedia) {
    errors.push('Variant requires body text or attached media.');
  }

  if (spec.requiresVideo && !hasVideo) {
    errors.push(`${spec.label} requires an attached video asset.`);
  } else if (spec.requiresMedia && !hasAnyMedia) {
    errors.push(`${spec.label} requires at least one image or video asset.`);
  }

  if (variant.platform === 'x' && linkedAssets.length > 4) {
    errors.push('X supports at most 4 images or 1 video per post.');
  }

  if (variant.ctaUrl.trim() && !/^https?:\/\//i.test(variant.ctaUrl.trim())) {
    errors.push('CTA URL must start with http:// or https://.');
  }

  const manualOnly =
    variant.platform === 'facebook_group' ||
    channel?.status === 'manual_only' ||
    (!spec.capabilities.text && !spec.capabilities.image && !spec.capabilities.video);

  return {characterCount, errors, manualOnly};
}

export function adaptContentItemToVariant(
  item: ContentItem,
  platform: ContentPlatform,
  ownerId: string,
  mediaAssets: MediaAsset[],
  existing?: ContentVariant
): ContentVariant {
  const spec = PLATFORM_SPECS[platform];
  const nowId = existing?.id || `var_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  let adaptedTitle = item.title.slice(0, spec.maxTitleChars);
  let adaptedBody = item.body;

  const tailSample = composeVariantFullText({
    platform,
    title: '',
    body: '',
    hashtags: item.hashtags,
    mentions: item.mentions,
    ctaText: item.ctaText,
    ctaUrl: item.ctaUrl,
  });
  const hasAnyMedia = item.mediaAssetIds.length > 0;
  const effectiveBodyLimit =
    hasAnyMedia && spec.maxMediaCaptionChars ? spec.maxMediaCaptionChars : spec.maxBodyChars;
  const reservedTailLength = tailSample ? tailSample.length + 2 : 0;
  const titleOverhead =
    platform === 'youtube' || platform === 'pinterest' || !adaptedTitle.trim()
      ? 0
      : adaptedTitle.trim().length + 2;
  const maxBodyBudget = Math.max(20, effectiveBodyLimit - reservedTailLength - titleOverhead);

  if (
    platform === 'x' &&
    adaptedTitle.trim().length + adaptedBody.trim().length + reservedTailLength > effectiveBodyLimit
  ) {
    adaptedTitle = '';
    const xBudget = Math.max(20, effectiveBodyLimit - reservedTailLength);
    const sourceText = [item.title.trim(), item.body.trim()].filter(Boolean).join(' — ');
    adaptedBody =
      sourceText.length > xBudget ? `${sourceText.slice(0, Math.max(1, xBudget - 1)).trimEnd()}…` : sourceText;
  } else if (adaptedBody.trim().length > maxBodyBudget) {
    adaptedBody = `${adaptedBody.trim().slice(0, Math.max(1, maxBodyBudget - 1)).trimEnd()}…`;
  }

  const candidate: ContentVariant = {
    id: nowId,
    ownerId,
    projectId: item.projectId,
    contentItemId: item.id,
    platform,
    title: adaptedTitle,
    body: adaptedBody,
    hashtags: [...item.hashtags],
    mentions: [...item.mentions],
    ctaText: item.ctaText,
    ctaUrl: item.ctaUrl,
    mediaAssetIds: [...item.mediaAssetIds],
    characterCount: 0,
    validationErrors: [],
    workflowStatus: existing?.workflowStatus || 'DRAFT',
    aiGenerated: existing?.aiGenerated || false,
    ...(existing?.aiProvider ? {aiProvider: existing.aiProvider} : {}),
    schemaVersion: 1,
  };

  let check = validateVariantForPlatform(candidate, mediaAssets);
  if (check.characterCount > effectiveBodyLimit && candidate.body.length > 10) {
    const excess = check.characterCount - effectiveBodyLimit;
    const trimmedLen = Math.max(1, candidate.body.length - excess - 1);
    candidate.body = `${candidate.body.slice(0, trimmedLen).trimEnd()}…`;
    check = validateVariantForPlatform(candidate, mediaAssets);
  }
  candidate.characterCount = check.characterCount;
  candidate.validationErrors = check.errors;
  return candidate;
}

export function computeIdempotencyKey(
  variantId: string,
  channelId: string,
  scheduledEpochMs: number
): string {
  const cleanVar = variantId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const cleanChan = channelId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const bucket = Math.floor(scheduledEpochMs / 60000);
  return `idem_${cleanVar}_${cleanChan}_${bucket}`.slice(0, 175);
}

export function calculateBackoffDelayMs(retryCount: number): number {
  const clamped = Math.max(0, Math.min(10, Math.floor(retryCount)));
  const baseMs = 60_000 * Math.pow(2, clamped);
  return Math.min(3_600_000, baseMs);
}

export function resolveInitialJobStatus(
  platform: ContentPlatform,
  channel: PublishingChannel | undefined,
  variantStatus: ContentVariant['workflowStatus'],
  scheduledEpochMs: number,
  nowMs = Date.now()
): PublishingJobStatus {
  const spec = PLATFORM_SPECS[platform];
  if (
    platform === 'facebook_group' ||
    channel?.status === 'manual_only' ||
    (!spec.capabilities.text && !spec.capabilities.image && !spec.capabilities.video)
  ) {
    return 'REQUIRES_MANUAL_ACTION';
  }
  if (variantStatus !== 'APPROVED') {
    return variantStatus;
  }
  if (scheduledEpochMs >= nowMs - 60_000) {
    return 'SCHEDULED';
  }
  return 'APPROVED';
}

export function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') map[part.type] = part.value;
    }
    const hour = map.hour === '24' ? '00' : map.hour;
    const utcEquivalent = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(hour),
      Number(map.minute),
      Number(map.second)
    );
    return utcEquivalent - date.getTime();
  } catch {
    return 0;
  }
}

export function toUtcEpochAndIso(
  localDateTimeStr: string,
  timeZone: string
): {epochMs: number; iso: string} {
  const cleaned = localDateTimeStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(cleaned);
  if (!match) {
    const fallback = Date.now();
    return {epochMs: fallback, iso: new Date(fallback).toISOString()};
  }
  const [, y, m, d, hh = '09', mm = '00', ss = '00'] = match;
  const wallUtcGuess = Date.UTC(
    Number(y),
    Number(m) - 1,
    Number(d),
    Number(hh),
    Number(mm),
    Number(ss)
  );
  const offset1 = getTimeZoneOffsetMs(new Date(wallUtcGuess), timeZone);
  const epoch1 = wallUtcGuess - offset1;
  const offset2 = getTimeZoneOffsetMs(new Date(epoch1), timeZone);
  const finalEpoch = wallUtcGuess - offset2;
  return {
    epochMs: finalEpoch,
    iso: new Date(finalEpoch).toISOString(),
  };
}

export function formatEpochInTimeZone(epochMs: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(epochMs));
  } catch {
    return new Date(epochMs).toISOString().slice(0, 16).replace('T', ' ');
  }
}

function getLocalWallParts(
  epochMs: number,
  timeZone: string
): {year: number; month: number; day: number; hour: number; minute: number; second: number} {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = formatter.formatToParts(new Date(epochMs));
    const map: Record<string, string> = {};
    for (const part of parts) {
      if (part.type !== 'literal') map[part.type] = part.value;
    }
    const hour = map.hour === '24' ? 0 : Number(map.hour);
    return {
      year: Number(map.year),
      month: Number(map.month),
      day: Number(map.day),
      hour,
      minute: Number(map.minute),
      second: Number(map.second),
    };
  } catch {
    const d = new Date(epochMs);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
    };
  }
}

export function computeNextRecurrenceEpoch(
  currentEpochMs: number,
  rule: RecurrenceRule,
  timeZone = 'UTC',
  minFutureEpochMs = currentEpochMs
): number | null {
  if (rule === 'none') return null;

  const base = getLocalWallParts(currentEpochMs, timeZone);
  let stepCount = 1;
  const MAX_STEPS = 400;

  while (stepCount <= MAX_STEPS) {
    let targetYear = base.year;
    let targetMonth = base.month;
    let targetDay = base.day;

    if (rule === 'daily' || rule === 'weekly') {
      const daysToAdd = rule === 'daily' ? stepCount : stepCount * 7;
      const calendarRef = new Date(Date.UTC(base.year, base.month - 1, base.day + daysToAdd));
      targetYear = calendarRef.getUTCFullYear();
      targetMonth = calendarRef.getUTCMonth() + 1;
      targetDay = calendarRef.getUTCDate();
    } else if (rule === 'monthly') {
      const totalMonths = base.year * 12 + (base.month - 1) + stepCount;
      targetYear = Math.floor(totalMonths / 12);
      targetMonth = (totalMonths % 12) + 1;
      const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
      targetDay = Math.min(base.day, daysInTargetMonth);
    }

    const wallStr = `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(
      2,
      '0'
    )}-${String(targetDay).padStart(2, '0')}T${String(base.hour).padStart(2, '0')}:${String(
      base.minute
    ).padStart(2, '0')}:${String(base.second).padStart(2, '0')}`;
    const candidateEpoch = toUtcEpochAndIso(wallStr, timeZone).epochMs;

    if (candidateEpoch > minFutureEpochMs) {
      return candidateEpoch;
    }
    stepCount++;
  }

  return null;
}

export const COMMON_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Moscow',
  'Asia/Dubai',
  'Asia/Manila',
  'Asia/Tokyo',
  'Australia/Sydney',
] as const;
