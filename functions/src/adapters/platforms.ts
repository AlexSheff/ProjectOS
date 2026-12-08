import {assertSafeExternalHttpsUrl} from '../crypto';

export type ContentPlatform =
  | 'facebook_page'
  | 'facebook_group'
  | 'instagram'
  | 'youtube'
  | 'telegram'
  | 'x'
  | 'linkedin'
  | 'pinterest';

export interface ChannelSecretPayload {
  platform: ContentPlatform;
  accessToken: string;
  refreshToken?: string;
  expiresAtMs?: number;
  externalAccountId?: string;
  pageAccessToken?: string;
}

export interface PublishDispatchInput {
  platform: ContentPlatform;
  externalAccountId: string;
  title: string;
  bodyText: string;
  mediaUrls: Array<{mediaType: 'image' | 'video' | 'audio' | 'document'; url: string}>;
  scheduledIso?: string;
  secret: ChannelSecretPayload;
}

export interface PublishDispatchResult {
  externalPostId: string;
  externalUrl?: string;
}

export interface AnalyticsFetchResult {
  sourceApi: string;
  metricWindow: string;
  impressions: number;
  reach: number;
  engagement: number;
  clicks: number;
  videoViews: number;
  dataDelayNotice: string;
}

export interface OAuthClientCredentials {
  googleClientId?: string;
  googleClientSecret?: string;
  xClientId?: string;
  xClientSecret?: string;
  pinterestClientId?: string;
  pinterestClientSecret?: string;
}

const MAX_REMOTE_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MiB OOM guard in serverless worker
const API_TIMEOUT_MS = 30_000;
const MEDIA_TRANSFER_TIMEOUT_MS = 90_000;

export class PlatformApiError extends Error {
  statusCode: number;
  retryable: boolean;
  requiresManualAction: boolean;
  uncertainOutcome: boolean;

  constructor(
    message: string,
    statusCode: number,
    options?: {retryable?: boolean; requiresManualAction?: boolean; uncertainOutcome?: boolean}
  ) {
    super(message);
    this.statusCode = statusCode;
    this.uncertainOutcome = options?.uncertainOutcome ?? false;
    this.requiresManualAction = options?.requiresManualAction ?? this.uncertainOutcome;
    this.retryable =
      options?.retryable ??
      (!this.uncertainOutcome &&
        (statusCode === 429 || statusCode === 503));
  }
}

async function fetchPublishPostWithUncertaintyGuard(
  url: string,
  init: RequestInit,
  timeoutMs = API_TIMEOUT_MS
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new PlatformApiError(
      `Network response lost or timed out after transmitting publish request (${detail}). Verify whether the post appeared on the platform before retrying.`,
      504,
      {retryable: false, requiresManualAction: true, uncertainOutcome: true}
    );
  }
}

export async function refreshChannelSecretIfNeeded(
  secret: ChannelSecretPayload,
  creds: OAuthClientCredentials
): Promise<{secret: ChannelSecretPayload; refreshed: boolean}> {
  if (!secret.refreshToken || !secret.expiresAtMs) {
    return {secret, refreshed: false};
  }
  if (secret.expiresAtMs > Date.now() + 300_000) {
    return {secret, refreshed: false};
  }

  if (secret.platform === 'youtube' && creds.googleClientId && creds.googleClientSecret) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({
        client_id: creds.googleClientId,
        client_secret: creds.googleClientSecret,
        refresh_token: secret.refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const json = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
    };
    if (res.ok && json.access_token) {
      return {
        refreshed: true,
        secret: {
          ...secret,
          accessToken: json.access_token,
          refreshToken: json.refresh_token || secret.refreshToken,
          expiresAtMs: json.expires_in ? Date.now() + json.expires_in * 1000 : secret.expiresAtMs,
        },
      };
    }
  }

  if (secret.platform === 'x' && creds.xClientId && creds.xClientSecret) {
    const basicAuth = Buffer.from(`${creds.xClientId}:${creds.xClientSecret}`).toString('base64');
    const res = await fetch('https://api.twitter.com/2/oauth2/token', {
      method: 'POST',
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: secret.refreshToken,
      }),
    });
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (res.ok && json.access_token) {
      return {
        refreshed: true,
        secret: {
          ...secret,
          accessToken: json.access_token,
          refreshToken: json.refresh_token || secret.refreshToken,
          expiresAtMs: json.expires_in ? Date.now() + json.expires_in * 1000 : secret.expiresAtMs,
        },
      };
    }
  }

  if (secret.platform === 'pinterest' && creds.pinterestClientId && creds.pinterestClientSecret) {
    const basicAuth = Buffer.from(
      `${creds.pinterestClientId}:${creds.pinterestClientSecret}`
    ).toString('base64');
    const res = await fetch('https://api.pinterest.com/v5/oauth/token', {
      method: 'POST',
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: secret.refreshToken,
      }),
    });
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (res.ok && json.access_token) {
      return {
        refreshed: true,
        secret: {
          ...secret,
          accessToken: json.access_token,
          refreshToken: json.refresh_token || secret.refreshToken,
          expiresAtMs: json.expires_in ? Date.now() + json.expires_in * 1000 : secret.expiresAtMs,
        },
      };
    }
  }

  return {secret, refreshed: false};
}

export async function revokeUpstreamOAuthToken(
  secret: ChannelSecretPayload,
  creds: OAuthClientCredentials
): Promise<{upstreamRevoked: boolean; note: string}> {
  try {
    if (secret.platform === 'youtube') {
      const tokenToRevoke = secret.refreshToken || secret.accessToken;
      const res = await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`,
        {method: 'POST', signal: AbortSignal.timeout(API_TIMEOUT_MS)}
      );
      return {
        upstreamRevoked: res.ok,
        note: res.ok ? 'Google OAuth token revoked upstream.' : `Google revoke status ${res.status}`,
      };
    }
    if (secret.platform === 'facebook_page' || secret.platform === 'instagram') {
      const res = await fetch(
        `https://graph.facebook.com/v21.0/me/permissions?access_token=${encodeURIComponent(
          secret.accessToken
        )}`,
        {method: 'DELETE', signal: AbortSignal.timeout(API_TIMEOUT_MS)}
      );
      return {
        upstreamRevoked: res.ok,
        note: res.ok ? 'Meta permissions revoked upstream.' : `Meta revoke status ${res.status}`,
      };
    }
    if (secret.platform === 'x' && creds.xClientId && creds.xClientSecret) {
      const basicAuth = Buffer.from(`${creds.xClientId}:${creds.xClientSecret}`).toString('base64');
      const res = await fetch('https://api.twitter.com/2/oauth2/revoke', {
        method: 'POST',
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({token: secret.refreshToken || secret.accessToken}),
      });
      return {
        upstreamRevoked: res.ok,
        note: res.ok ? 'X OAuth2 token revoked upstream.' : `X revoke status ${res.status}`,
      };
    }
    return {
      upstreamRevoked: false,
      note: 'Local encrypted token deleted; provider does not expose a standardized programmatic revoke endpoint.',
    };
  } catch (err) {
    return {
      upstreamRevoked: false,
      note: `Local secret deleted; upstream revocation call failed (${
        err instanceof Error ? err.message : 'network error'
      }).`,
    };
  }
}

export async function publishToOfficialPlatform(
  input: PublishDispatchInput
): Promise<PublishDispatchResult> {
  if (input.platform === 'facebook_group') {
    throw new PlatformApiError(
      'Facebook Groups publishing API was deprecated by Meta in April 2024. Use Manual Action confirmation.',
      400,
      {retryable: false, requiresManualAction: true}
    );
  }

  for (const m of input.mediaUrls) {
    assertSafeExternalHttpsUrl(m.url);
  }

  if (input.platform === 'telegram') {
    const token = input.secret.accessToken;
    const chatId = input.externalAccountId || input.secret.externalAccountId;
    if (!token || !chatId) {
      throw new PlatformApiError('Telegram bot token or chat ID missing.', 401, {retryable: false});
    }
    const base = `https://api.telegram.org/bot${encodeURIComponent(token)}`;
    const images = input.mediaUrls.filter((m) => m.mediaType === 'image');
    const videos = input.mediaUrls.filter((m) => m.mediaType === 'video');

    let endpoint = `${base}/sendMessage`;
    let payload: Record<string, unknown> = {
      chat_id: chatId,
      text: input.bodyText,
      disable_web_page_preview: false,
    };

    if (images.length > 1) {
      endpoint = `${base}/sendMediaGroup`;
      payload = {
        chat_id: chatId,
        media: images.slice(0, 10).map((img, idx) => ({
          type: 'photo',
          media: img.url,
          ...(idx === 0 ? {caption: input.bodyText.slice(0, 1024)} : {}),
        })),
      };
    } else if (videos.length > 0) {
      endpoint = `${base}/sendVideo`;
      payload = {
        chat_id: chatId,
        video: videos[0].url,
        caption: input.bodyText.slice(0, 1024),
      };
    } else if (images.length === 1) {
      endpoint = `${base}/sendPhoto`;
      payload = {
        chat_id: chatId,
        photo: images[0].url,
        caption: input.bodyText.slice(0, 1024),
      };
    }

    const res = await fetchPublishPostWithUncertaintyGuard(endpoint, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      description?: string;
      result?: {message_id?: number} | Array<{message_id?: number}>;
    };
    if (!res.ok || !data.ok) {
      const retryable = res.status === 429 || res.status === 503;
      throw new PlatformApiError(
        `Telegram Bot API error: ${data.description || res.status}`,
        res.status,
        {
          retryable,
          uncertainOutcome: res.status === 502 || res.status === 504,
        }
      );
    }
    const msgId = Array.isArray(data.result)
      ? data.result[0]?.message_id
      : data.result?.message_id;
    return {
      externalPostId: String(msgId ?? Date.now()),
    };
  }

  if (input.platform === 'facebook_page') {
    const token = input.secret.pageAccessToken || input.secret.accessToken;
    const pageId = input.externalAccountId || input.secret.externalAccountId;
    if (!token || !pageId) {
      throw new PlatformApiError('Facebook Page ID or token missing.', 401, {retryable: false});
    }
    const image = input.mediaUrls.find((m) => m.mediaType === 'image');
    const url = image
      ? `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/photos`
      : `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/feed`;
    const bodyParams = image
      ? {url: image.url, message: input.bodyText, access_token: token}
      : {message: input.bodyText, access_token: token};

    const res = await fetchPublishPostWithUncertaintyGuard(url, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(bodyParams),
    });
    const data = (await res.json()) as {id?: string; post_id?: string; error?: {message?: string}};
    if (!res.ok || !data.id) {
      throw new PlatformApiError(
        `Meta Graph API error: ${data.error?.message || res.status}`,
        res.status,
        {
          retryable: res.status === 429 || res.status === 503,
          uncertainOutcome: res.status === 502 || res.status === 504,
        }
      );
    }
    return {externalPostId: data.post_id || data.id};
  }

  if (input.platform === 'instagram') {
    const token = input.secret.accessToken;
    const igUserId = input.externalAccountId || input.secret.externalAccountId;
    const media = input.mediaUrls.find((m) => m.mediaType === 'image' || m.mediaType === 'video');
    if (!token || !igUserId) {
      throw new PlatformApiError('Instagram Business Account ID or token missing.', 401, {
        retryable: false,
      });
    }
    if (!media) {
      throw new PlatformApiError('Instagram Graph API requires an image or video URL.', 400, {
        retryable: false,
      });
    }

    const createRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(igUserId)}/media`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          ...(media.mediaType === 'video'
            ? {media_type: 'REELS', video_url: media.url}
            : {image_url: media.url}),
          caption: input.bodyText.slice(0, 2200),
          access_token: token,
        }),
      }
    );
    const created = (await createRes.json()) as {id?: string; error?: {message?: string}};
    if (!createRes.ok || !created.id) {
      throw new PlatformApiError(
        `Instagram container error: ${created.error?.message || createRes.status}`,
        createRes.status
      );
    }

    const pubRes = await fetchPublishPostWithUncertaintyGuard(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(igUserId)}/media_publish`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({creation_id: created.id, access_token: token}),
      }
    );
    const pubData = (await pubRes.json()) as {id?: string; error?: {message?: string}};
    if (!pubRes.ok || !pubData.id) {
      throw new PlatformApiError(
        `Instagram publish error: ${pubData.error?.message || pubRes.status}`,
        pubRes.status,
        {
          retryable: pubRes.status === 429 || pubRes.status === 503,
          uncertainOutcome: pubRes.status === 502 || pubRes.status === 504,
        }
      );
    }
    return {externalPostId: pubData.id};
  }

  if (input.platform === 'x') {
    const token = input.secret.accessToken;
    if (!token) {
      throw new PlatformApiError('X OAuth access token missing.', 401, {retryable: false});
    }
    const res = await fetchPublishPostWithUncertaintyGuard('https://api.twitter.com/2/tweets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({text: input.bodyText.slice(0, 280)}),
    });
    const data = (await res.json()) as {data?: {id?: string}; detail?: string; title?: string};
    if (!res.ok || !data.data?.id) {
      throw new PlatformApiError(
        `X API v2 error: ${data.detail || data.title || res.status}`,
        res.status,
        {
          retryable: res.status === 429 || res.status === 503,
          uncertainOutcome: res.status === 502 || res.status === 504,
        }
      );
    }
    return {
      externalPostId: data.data.id,
      externalUrl: `https://x.com/i/web/status/${data.data.id}`,
    };
  }

  if (input.platform === 'linkedin') {
    const token = input.secret.accessToken;
    const authorUrn = input.externalAccountId || input.secret.externalAccountId;
    if (!token || !authorUrn) {
      throw new PlatformApiError('LinkedIn author URN or OAuth token missing.', 401, {
        retryable: false,
      });
    }
    const res = await fetchPublishPostWithUncertaintyGuard('https://api.linkedin.com/rest/posts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'LinkedIn-Version': '202405',
        'X-Restli-Protocol-Version': '2.0.0',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        author: authorUrn,
        commentary: input.bodyText.slice(0, 3000),
        visibility: 'PUBLIC',
        distribution: {
          feedDistribution: 'MAIN_FEED',
          targetEntities: [],
          thirdPartyDistributionChannels: [],
        },
        lifecycleState: 'PUBLISHED',
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new PlatformApiError(`LinkedIn Posts API error: ${errText || res.status}`, res.status, {
        retryable: res.status === 429 || res.status === 503,
        uncertainOutcome: res.status === 502 || res.status === 504,
      });
    }
    const postId = res.headers.get('x-restli-id') || `li_${Date.now()}`;
    return {externalPostId: postId};
  }

  if (input.platform === 'pinterest') {
    const token = input.secret.accessToken;
    const boardId = input.externalAccountId || input.secret.externalAccountId;
    const image = input.mediaUrls.find((m) => m.mediaType === 'image');
    if (!token || !boardId) {
      throw new PlatformApiError('Pinterest board ID or token missing.', 401, {retryable: false});
    }
    if (!image) {
      throw new PlatformApiError('Pinterest Pin API v5 requires an image URL.', 400, {
        retryable: false,
      });
    }
    const res = await fetchPublishPostWithUncertaintyGuard('https://api.pinterest.com/v5/pins', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        board_id: boardId,
        title: input.title.slice(0, 100),
        description: input.bodyText.slice(0, 800),
        media_source: {source_type: 'image_url', url: image.url},
      }),
    });
    const data = (await res.json()) as {id?: string; message?: string};
    if (!res.ok || !data.id) {
      throw new PlatformApiError(
        `Pinterest API v5 error: ${data.message || res.status}`,
        res.status,
        {
          retryable: res.status === 429 || res.status === 503,
          uncertainOutcome: res.status === 502 || res.status === 504,
        }
      );
    }
    return {
      externalPostId: data.id,
      externalUrl: `https://www.pinterest.com/pin/${data.id}/`,
    };
  }

  if (input.platform === 'youtube') {
    const token = input.secret.accessToken;
    const video = input.mediaUrls.find((m) => m.mediaType === 'video');
    if (!token) {
      throw new PlatformApiError('YouTube OAuth token missing.', 401, {retryable: false});
    }
    if (!video) {
      throw new PlatformApiError('YouTube upload requires a video asset URL.', 400, {
        retryable: false,
      });
    }

    assertSafeExternalHttpsUrl(video.url);
    const mediaRes = await fetch(video.url, {
      redirect: 'error',
      signal: AbortSignal.timeout(MEDIA_TRANSFER_TIMEOUT_MS),
    });
    if (!mediaRes.ok) {
      throw new PlatformApiError(`Unable to fetch source video (${mediaRes.status}).`, 502, {
        retryable: true,
      });
    }
    const contentLengthHeader = Number(mediaRes.headers.get('content-length') || '0');
    if (contentLengthHeader > MAX_REMOTE_VIDEO_BYTES) {
      throw new PlatformApiError(
        `Video exceeds serverless worker memory limit (${MAX_REMOTE_VIDEO_BYTES / (1024 * 1024)} MiB).`,
        413,
        {retryable: false}
      );
    }
    const videoBytes = await mediaRes.arrayBuffer();
    if (videoBytes.byteLength > MAX_REMOTE_VIDEO_BYTES) {
      throw new PlatformApiError(
        `Downloaded video exceeds ${MAX_REMOTE_VIDEO_BYTES / (1024 * 1024)} MiB worker memory limit.`,
        413,
        {retryable: false}
      );
    }

    const metadata = {
      snippet: {
        title: (input.title || 'ProjectOS Video').slice(0, 100),
        description: input.bodyText.slice(0, 5000),
      },
      status: {
        privacyStatus: input.scheduledIso ? 'private' : 'public',
        ...(input.scheduledIso ? {publishAt: input.scheduledIso} : {}),
      },
    };
    const initRes = await fetch(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Length': String(videoBytes.byteLength),
          'X-Upload-Content-Type': mediaRes.headers.get('content-type') || 'video/mp4',
        },
        body: JSON.stringify(metadata),
      }
    );
    const uploadUrl = initRes.headers.get('location');
    if (!initRes.ok || !uploadUrl) {
      const txt = await initRes.text();
      throw new PlatformApiError(`YouTube upload init failed: ${txt || initRes.status}`, initRes.status);
    }
    const putRes = await fetchPublishPostWithUncertaintyGuard(
      uploadUrl,
      {
        method: 'PUT',
        headers: {'Content-Type': mediaRes.headers.get('content-type') || 'video/mp4'},
        body: videoBytes,
      },
      MEDIA_TRANSFER_TIMEOUT_MS
    );
    const putData = (await putRes.json()) as {id?: string; error?: {message?: string}};
    if (!putRes.ok || !putData.id) {
      throw new PlatformApiError(
        `YouTube video upload failed: ${putData.error?.message || putRes.status}`,
        putRes.status,
        {
          retryable: putRes.status === 429 || putRes.status === 503,
          uncertainOutcome: putRes.status === 502 || putRes.status === 504,
        }
      );
    }
    return {
      externalPostId: putData.id,
      externalUrl: `https://www.youtube.com/watch?v=${putData.id}`,
    };
  }

  throw new PlatformApiError(`Unsupported platform adapter: ${input.platform}`, 400, {
    retryable: false,
  });
}

export async function fetchOfficialPlatformAnalytics(
  platform: ContentPlatform,
  externalAccountId: string,
  secret: ChannelSecretPayload
): Promise<AnalyticsFetchResult | null> {
  if (platform === 'facebook_group' || platform === 'telegram') {
    return null;
  }

  if (platform === 'facebook_page') {
    const token = secret.pageAccessToken || secret.accessToken;
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(
        externalAccountId
      )}/insights?metric=page_impressions,page_post_engagements&period=days_28&access_token=${encodeURIComponent(
        token
      )}`,
      {signal: AbortSignal.timeout(API_TIMEOUT_MS)}
    );
    const data = (await res.json()) as {
      data?: Array<{name: string; values?: Array<{value?: number}>}>;
    };
    if (!res.ok) return null;
    const impr =
      data.data?.find((m) => m.name === 'page_impressions')?.values?.slice(-1)[0]?.value ?? 0;
    const eng =
      data.data?.find((m) => m.name === 'page_post_engagements')?.values?.slice(-1)[0]?.value ?? 0;
    return {
      sourceApi: 'Meta Graph API v21.0 (/insights)',
      metricWindow: 'last_28d',
      impressions: Number(impr) || 0,
      reach: 0,
      engagement: Number(eng) || 0,
      clicks: 0,
      videoViews: 0,
      dataDelayNotice: 'Meta Insights metrics can lag up to 24-48 hours.',
    };
  }

  if (platform === 'instagram') {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(
        externalAccountId
      )}/insights?metric=impressions,reach&period=day&access_token=${encodeURIComponent(
        secret.accessToken
      )}`,
      {signal: AbortSignal.timeout(API_TIMEOUT_MS)}
    );
    const data = (await res.json()) as {
      data?: Array<{name: string; values?: Array<{value?: number}>}>;
    };
    if (!res.ok) return null;
    const impr =
      data.data?.find((m) => m.name === 'impressions')?.values?.slice(-1)[0]?.value ?? 0;
    const reach = data.data?.find((m) => m.name === 'reach')?.values?.slice(-1)[0]?.value ?? 0;
    return {
      sourceApi: 'Instagram Graph API v21.0 (/insights)',
      metricWindow: 'last_24h',
      impressions: Number(impr) || 0,
      reach: Number(reach) || 0,
      engagement: 0,
      clicks: 0,
      videoViews: 0,
      dataDelayNotice: 'Instagram Graph API insights exclude profiles under 100 followers.',
    };
  }

  if (platform === 'youtube') {
    const startDate = new Date(Date.now() - 28 * 86400_000).toISOString().slice(0, 10);
    const endDate = new Date().toISOString().slice(0, 10);
    const res = await fetch(
      `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${startDate}&endDate=${endDate}&metrics=views,likes,comments,shares`,
      {
        headers: {Authorization: `Bearer ${secret.accessToken}`},
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      }
    );
    const data = (await res.json()) as {rows?: number[][]};
    if (!res.ok) return null;
    const row = data.rows?.[0] || [0, 0, 0, 0];
    return {
      sourceApi: 'YouTube Analytics API v2',
      metricWindow: 'last_28d',
      impressions: 0,
      reach: 0,
      engagement: (row[1] || 0) + (row[2] || 0) + (row[3] || 0),
      clicks: 0,
      videoViews: row[0] || 0,
      dataDelayNotice: 'YouTube Analytics metrics may lag 48-72 hours.',
    };
  }

  if (platform === 'pinterest') {
    const startDate = new Date(Date.now() - 28 * 86400_000).toISOString().slice(0, 10);
    const endDate = new Date().toISOString().slice(0, 10);
    const res = await fetch(
      `https://api.pinterest.com/v5/user_account/analytics?start_date=${startDate}&end_date=${endDate}`,
      {
        headers: {Authorization: `Bearer ${secret.accessToken}`},
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      }
    );
    const data = (await res.json()) as {
      all?: {summary_metrics?: {IMPRESSION?: number; PIN_CLICK?: number; SAVE?: number}};
    };
    if (!res.ok) return null;
    const m = data.all?.summary_metrics;
    return {
      sourceApi: 'Pinterest API v5 (/user_account/analytics)',
      metricWindow: 'last_28d',
      impressions: m?.IMPRESSION || 0,
      reach: 0,
      engagement: m?.SAVE || 0,
      clicks: m?.PIN_CLICK || 0,
      videoViews: 0,
      dataDelayNotice: 'Pinterest analytics reflect delayed daily totals.',
    };
  }

  return null;
}
