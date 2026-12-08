import {auth} from './firebase';
import {AIProviderId, ContentPlatform} from '../types/contentFactory';

const FUNCTIONS_URL_STORAGE_KEY = 'projectos_functions_base_url';

export function getFunctionsBaseUrl(): string {
  try {
    const runtime = localStorage.getItem(FUNCTIONS_URL_STORAGE_KEY)?.trim();
    if (runtime) return runtime.replace(/\/+$/, '');
  } catch {
    // SSR or restricted storage
  }
  const envUrl = import.meta.env.VITE_FUNCTIONS_BASE_URL as string | undefined;
  return envUrl ? envUrl.trim().replace(/\/+$/, '') : '';
}

export function setFunctionsBaseUrl(url: string): void {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (!cleaned) {
    localStorage.removeItem(FUNCTIONS_URL_STORAGE_KEY);
  } else {
    localStorage.setItem(FUNCTIONS_URL_STORAGE_KEY, cleaned);
  }
}

async function callBackend<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const baseUrl = getFunctionsBaseUrl();
  if (!baseUrl) {
    throw new Error(
      'Firebase Cloud Functions URL is not configured. Deploy functions/ to Firebase Blaze and set VITE_FUNCTIONS_BASE_URL or configure it in Content Factory Settings.'
    );
  }
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new Error('Sign in with Google first to authorize server-side operations.');
  }
  const idToken = await currentUser.getIdToken();
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {error: text || `HTTP ${res.status}`};
  }
  if (!res.ok) {
    throw new Error(String(parsed.error || `Backend request failed (HTTP ${res.status})`));
  }
  return parsed as T;
}

export async function requestChannelOAuthStart(params: {
  projectId: string;
  channelId: string;
  platform: ContentPlatform;
  redirectOrigin: string;
}): Promise<{authUrl: string}> {
  return callBackend<{authUrl: string}>('/oauthStart', params);
}

export async function connectTelegramBotChannel(params: {
  projectId: string;
  channelId: string;
  botToken: string;
  chatId: string;
  displayName: string;
}): Promise<{status: string; accountHandle: string}> {
  return callBackend<{status: string; accountHandle: string}>('/connectTelegramChannel', params);
}

export async function revokeChannelSecret(channelId: string): Promise<{revoked: boolean}> {
  return callBackend<{revoked: boolean}>('/revokeChannelSecret', {channelId});
}

export async function saveServerAiSecret(params: {
  provider: AIProviderId;
  model: string;
  customEndpoint?: string;
  apiKey: string;
}): Promise<{saved: boolean}> {
  return callBackend<{saved: boolean}>('/saveAiSecret', params);
}

export async function requestAiVariantDraft(params: {
  provider: AIProviderId;
  model: string;
  platform: ContentPlatform;
  sourceTitle: string;
  sourceBody: string;
  hashtags: string[];
  ctaText: string;
  ctaUrl: string;
  toneInstruction: string;
  explicitUserConsent: boolean;
}): Promise<{title: string; body: string; hashtags: string[]; provider: string}> {
  return callBackend<{title: string; body: string; hashtags: string[]; provider: string}>(
    '/generateAiVariant',
    params
  );
}

export async function rotateUserSecrets(): Promise<{rotatedChannels: number; rotatedAi: boolean}> {
  return callBackend<{rotatedChannels: number; rotatedAi: boolean}>('/rotateUserSecrets', {});
}

export async function triggerServerPublishingRun(jobId?: string): Promise<{processed: number}> {
  return callBackend<{processed: number}>('/dispatchPublishingQueue', {
    ...(jobId ? {jobId} : {}),
  });
}

export async function requestOfficialAnalyticsSync(params: {
  projectId: string;
  channelId?: string;
}): Promise<{synced: number}> {
  return callBackend<{synced: number}>('/syncChannelAnalytics', params);
}
