import {getApp, getApps, initializeApp} from 'firebase-admin/app';
import {Firestore, Timestamp, getFirestore} from 'firebase-admin/firestore';
import {defineSecret} from 'firebase-functions/params';
import {onRequest} from 'firebase-functions/v2/https';
import {onSchedule} from 'firebase-functions/v2/scheduler';
import {
  ChannelSecretPayload,
  ContentPlatform,
  OAuthClientCredentials,
  fetchOfficialPlatformAnalytics,
  refreshChannelSecretIfNeeded,
  revokeUpstreamOAuthToken,
} from './adapters/platforms';
import {AIProviderId, ServerAiSecret, generatePlatformVariantWithAi} from './ai';
import {
  assertSafeExternalHttpsUrl,
  decryptJsonSecretWithKeyRing,
  encryptJsonSecret,
  enforceRateLimit,
  generatePkcePair,
  generateRandomNonce,
  signOAuthState,
  verifyCallerToken,
  verifyOAuthState,
} from './crypto';
import {dispatchDuePublishingJobs, runScheduledAutomations} from './scheduler';

const ENCRYPTION_MASTER_KEY = defineSecret('ENCRYPTION_MASTER_KEY');
const META_APP_ID = defineSecret('META_APP_ID');
const META_APP_SECRET = defineSecret('META_APP_SECRET');
const GOOGLE_OAUTH_CLIENT_ID = defineSecret('GOOGLE_OAUTH_CLIENT_ID');
const GOOGLE_OAUTH_CLIENT_SECRET = defineSecret('GOOGLE_OAUTH_CLIENT_SECRET');
const X_CLIENT_ID = defineSecret('X_CLIENT_ID');
const X_CLIENT_SECRET = defineSecret('X_CLIENT_SECRET');
const LINKEDIN_CLIENT_ID = defineSecret('LINKEDIN_CLIENT_ID');
const LINKEDIN_CLIENT_SECRET = defineSecret('LINKEDIN_CLIENT_SECRET');
const PINTEREST_CLIENT_ID = defineSecret('PINTEREST_CLIENT_ID');
const PINTEREST_CLIENT_SECRET = defineSecret('PINTEREST_CLIENT_SECRET');

const ALL_SECRETS = [
  ENCRYPTION_MASTER_KEY,
  META_APP_ID,
  META_APP_SECRET,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  X_CLIENT_ID,
  X_CLIENT_SECRET,
  LINKEDIN_CLIENT_ID,
  LINKEDIN_CLIENT_SECRET,
  PINTEREST_CLIENT_ID,
  PINTEREST_CLIENT_SECRET,
];

const WORKER_SECRETS = [
  ENCRYPTION_MASTER_KEY,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  X_CLIENT_ID,
  X_CLIENT_SECRET,
  PINTEREST_CLIENT_ID,
  PINTEREST_CLIENT_SECRET,
];

function getAdminFirestore(): Firestore {
  const app = getApps().length ? getApp() : initializeApp();
  const dbId = process.env.FIRESTORE_DATABASE_ID?.trim();
  return dbId && dbId !== '(default)' ? getFirestore(app, dbId) : getFirestore(app);
}

function getPreviousEncryptionKeys(): string {
  return process.env.ENCRYPTION_PREVIOUS_KEYS || '';
}

function getOAuthCredentials(): OAuthClientCredentials {
  return {
    googleClientId: GOOGLE_OAUTH_CLIENT_ID.value(),
    googleClientSecret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
    xClientId: X_CLIENT_ID.value(),
    xClientSecret: X_CLIENT_SECRET.value(),
    pinterestClientId: PINTEREST_CLIENT_ID.value(),
    pinterestClientSecret: PINTEREST_CLIENT_SECRET.value(),
  };
}

function getAllowedRedirectOrigin(origin: string): string {
  const allowlist = (process.env.ALLOWED_APP_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowlist.length > 0 && !allowlist.includes(origin)) {
    throw new Error('Redirect origin is not in ALLOWED_APP_ORIGINS.');
  }
  const url = new URL(origin);
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') {
    throw new Error('Redirect origin must use HTTPS.');
  }
  return url.origin;
}

function resolveTrustedCallbackUrl(reqHostHeader: string | undefined): string {
  const configuredBase = process.env.PUBLIC_FUNCTIONS_BASE_URL?.trim();
  if (configuredBase) {
    const parsed = assertSafeExternalHttpsUrl(configuredBase);
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}/oauthCallback`;
  }
  const host = String(reqHostHeader || '').trim();
  const isTrustedHost =
    /^[a-z0-9.-]+\.(cloudfunctions\.net|a\.run\.app)$/i.test(host) ||
    /^localhost:\d+$/i.test(host);
  if (!isTrustedHost) {
    throw new Error(
      'Untrusted Host header for OAuth callback. Configure PUBLIC_FUNCTIONS_BASE_URL.'
    );
  }
  const proto = host.startsWith('localhost:') ? 'http' : 'https';
  return `${proto}://${host}/oauthCallback`;
}

export const contentApi = onRequest(
  {
    secrets: ALL_SECRETS,
    cors: true,
    timeoutSeconds: 60,
    maxInstances: 10,
    memory: '256MiB',
  },
  async (req, res) => {
    const db = getAdminFirestore();
    const path = (req.path || '/').replace(/\/+$/, '') || '/';

    try {
      // Public OAuth callback endpoint validated via HMAC state + single-use oauthStates nonce + PKCE
      if (req.method === 'GET' && path === '/oauthCallback') {
        const code = String(req.query.code || '');
        const oauthError = String(req.query.error || '');
        const stateToken = String(req.query.state || '');
        if (!stateToken) {
          res.status(400).send('Missing OAuth state.');
          return;
        }
        const masterKey = ENCRYPTION_MASTER_KEY.value();
        const prevKeys = getPreviousEncryptionKeys();
        const state = verifyOAuthState<{
          jti: string;
          uid: string;
          channelId: string;
          platform: ContentPlatform;
          redirectOrigin: string;
          callbackUrl: string;
        }>(stateToken, masterKey, prevKeys);

        if (oauthError) {
          res.redirect(`${state.redirectOrigin}?cf_oauth=denied`);
          return;
        }
        if (!code) {
          res.status(400).send('Missing OAuth authorization code.');
          return;
        }

        const stateRef = db.collection('oauthStates').doc(state.jti);
        const consumedState = await db.runTransaction(async (tx) => {
          const snap = await tx.get(stateRef);
          if (!snap.exists) {
            throw new Error('OAuth state nonce not found or already expired.');
          }
          const data = snap.data() as {
            ownerId?: string;
            channelId?: string;
            platform?: ContentPlatform;
            used?: boolean;
            expMs?: number;
            encryptedPkceVerifier?: string;
          };
          if (
            data.used ||
            !data.expMs ||
            Date.now() > data.expMs ||
            data.ownerId !== state.uid ||
            data.channelId !== state.channelId ||
            data.platform !== state.platform
          ) {
            throw new Error('OAuth state replay or ownership validation failed.');
          }
          tx.update(stateRef, {used: true, consumedAt: Timestamp.now()});
          return data;
        });

        // Re-verify channel ownership before binding any token
        const chanSnap = await db.collection('publishingChannels').doc(state.channelId).get();
        if (!chanSnap.exists || chanSnap.data()?.ownerId !== state.uid) {
          res.redirect(`${state.redirectOrigin}?cf_oauth=ownership_denied`);
          return;
        }

        let pkceVerifier = '';
        if (consumedState.encryptedPkceVerifier) {
          const decPkce = decryptJsonSecretWithKeyRing<{codeVerifier: string}>(
            consumedState.encryptedPkceVerifier,
            masterKey,
            {previousKeysRaw: prevKeys, aad: `oauth:${state.jti}`}
          );
          pkceVerifier = decPkce.payload.codeVerifier;
        }

        let tokenPayload: ChannelSecretPayload | null = null;
        if (state.platform === 'facebook_page' || state.platform === 'instagram') {
          const tokenRes = await fetch(
            `https://graph.facebook.com/v21.0/oauth/access_token?client_id=${encodeURIComponent(
              META_APP_ID.value()
            )}&redirect_uri=${encodeURIComponent(
              state.callbackUrl
            )}&client_secret=${encodeURIComponent(
              META_APP_SECRET.value()
            )}&code=${encodeURIComponent(code)}`,
            {signal: AbortSignal.timeout(20_000)}
          );
          const json = (await tokenRes.json()) as {access_token?: string; expires_in?: number};
          if (json.access_token) {
            tokenPayload = {
              platform: state.platform,
              accessToken: json.access_token,
              expiresAtMs: json.expires_in ? Date.now() + json.expires_in * 1000 : undefined,
            };
          }
        } else if (state.platform === 'youtube') {
          const params = new URLSearchParams({
            code,
            client_id: GOOGLE_OAUTH_CLIENT_ID.value(),
            client_secret: GOOGLE_OAUTH_CLIENT_SECRET.value(),
            redirect_uri: state.callbackUrl,
            grant_type: 'authorization_code',
            ...(pkceVerifier ? {code_verifier: pkceVerifier} : {}),
          });
          const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            signal: AbortSignal.timeout(20_000),
            headers: {'Content-Type': 'application/x-www-form-urlencoded'},
            body: params,
          });
          const json = (await tokenRes.json()) as {
            access_token?: string;
            refresh_token?: string;
            expires_in?: number;
          };
          if (json.access_token) {
            tokenPayload = {
              platform: 'youtube',
              accessToken: json.access_token,
              refreshToken: json.refresh_token,
              expiresAtMs: json.expires_in ? Date.now() + json.expires_in * 1000 : undefined,
            };
          }
        } else if (state.platform === 'x') {
          const basicAuth = Buffer.from(
            `${X_CLIENT_ID.value()}:${X_CLIENT_SECRET.value()}`
          ).toString('base64');
          const tokenRes = await fetch('https://api.twitter.com/2/oauth2/token', {
            method: 'POST',
            signal: AbortSignal.timeout(20_000),
            headers: {
              Authorization: `Basic ${basicAuth}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
              code,
              grant_type: 'authorization_code',
              redirect_uri: state.callbackUrl,
              code_verifier: pkceVerifier,
            }),
          });
          const json = (await tokenRes.json()) as {
            access_token?: string;
            refresh_token?: string;
            expires_in?: number;
          };
          if (json.access_token) {
            tokenPayload = {
              platform: 'x',
              accessToken: json.access_token,
              refreshToken: json.refresh_token,
              expiresAtMs: json.expires_in ? Date.now() + json.expires_in * 1000 : undefined,
            };
          }
        } else if (state.platform === 'linkedin') {
          const tokenRes = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
            method: 'POST',
            signal: AbortSignal.timeout(20_000),
            headers: {'Content-Type': 'application/x-www-form-urlencoded'},
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              code,
              redirect_uri: state.callbackUrl,
              client_id: LINKEDIN_CLIENT_ID.value(),
              client_secret: LINKEDIN_CLIENT_SECRET.value(),
            }),
          });
          const json = (await tokenRes.json()) as {
            access_token?: string;
            refresh_token?: string;
            expires_in?: number;
          };
          if (json.access_token) {
            tokenPayload = {
              platform: 'linkedin',
              accessToken: json.access_token,
              refreshToken: json.refresh_token,
              expiresAtMs: json.expires_in ? Date.now() + json.expires_in * 1000 : undefined,
            };
          }
        } else if (state.platform === 'pinterest') {
          const basicAuth = Buffer.from(
            `${PINTEREST_CLIENT_ID.value()}:${PINTEREST_CLIENT_SECRET.value()}`
          ).toString('base64');
          const tokenRes = await fetch('https://api.pinterest.com/v5/oauth/token', {
            method: 'POST',
            signal: AbortSignal.timeout(20_000),
            headers: {
              Authorization: `Basic ${basicAuth}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams({
              grant_type: 'authorization_code',
              code,
              redirect_uri: state.callbackUrl,
            }),
          });
          const json = (await tokenRes.json()) as {
            access_token?: string;
            refresh_token?: string;
            expires_in?: number;
          };
          if (json.access_token) {
            tokenPayload = {
              platform: 'pinterest',
              accessToken: json.access_token,
              refreshToken: json.refresh_token,
              expiresAtMs: json.expires_in ? Date.now() + json.expires_in * 1000 : undefined,
            };
          }
        }

        if (!tokenPayload) {
          res.redirect(`${state.redirectOrigin}?cf_oauth=exchange_failed`);
          return;
        }

        const aad = `channel:${state.channelId}:${state.uid}`;
        const encryptedPayload = encryptJsonSecret(
          tokenPayload as unknown as Record<string, unknown>,
          masterKey,
          aad
        );
        await db.collection('channelSecrets').doc(state.channelId).set({
          ownerId: state.uid,
          encryptedPayload,
          keyVersion: 'v2_primary',
          updatedAt: Timestamp.now(),
        });
        await db.collection('publishingChannels').doc(state.channelId).update({
          status: 'connected',
          lastVerifiedAt: new Date().toISOString(),
          lastError: '',
          ...(tokenPayload.expiresAtMs
            ? {tokenExpiresAt: new Date(tokenPayload.expiresAtMs).toISOString()}
            : {}),
          updatedAt: Timestamp.now(),
        });
        res.redirect(`${state.redirectOrigin}?cf_oauth=connected`);
        return;
      }

      if (req.method !== 'POST') {
        res.status(405).json({error: 'Method not allowed'});
        return;
      }

      const caller = await verifyCallerToken(req.headers.authorization);
      await enforceRateLimit(db, caller.uid, path, 60, 60_000);
      const masterKey = ENCRYPTION_MASTER_KEY.value();
      const prevKeys = getPreviousEncryptionKeys();
      const body = (req.body || {}) as Record<string, unknown>;

      if (path === '/oauthStart') {
        await enforceRateLimit(db, caller.uid, 'oauthStart_hourly', 30, 3_600_000);
        const channelId = String(body.channelId || '');
        const platform = String(body.platform || '') as ContentPlatform;
        const redirectOrigin = getAllowedRedirectOrigin(String(body.redirectOrigin || ''));
        const chanSnap = await db.collection('publishingChannels').doc(channelId).get();
        if (!chanSnap.exists || chanSnap.data()?.ownerId !== caller.uid) {
          res.status(403).json({error: 'Channel access denied.'});
          return;
        }

        const callbackUrl = resolveTrustedCallbackUrl(req.headers.host);
        const jti = generateRandomNonce(18);
        const expMs = Date.now() + 600_000;
        const usesPkce = platform === 'x' || platform === 'youtube';
        const pkce = usesPkce ? generatePkcePair() : null;

        await db.collection('oauthStates').doc(jti).set({
          ownerId: caller.uid,
          channelId,
          platform,
          used: false,
          expMs,
          ...(pkce
            ? {
                encryptedPkceVerifier: encryptJsonSecret(
                  {codeVerifier: pkce.codeVerifier},
                  masterKey,
                  `oauth:${jti}`
                ),
              }
            : {}),
          createdAt: Timestamp.now(),
        });

        const stateToken = signOAuthState(
          {
            jti,
            uid: caller.uid,
            channelId,
            platform,
            redirectOrigin,
            callbackUrl,
            exp: expMs,
          },
          masterKey
        );

        let authUrl = '';
        if (platform === 'facebook_page' || platform === 'instagram') {
          const scopes =
            platform === 'instagram'
              ? 'instagram_basic,instagram_content_publish,instagram_manage_insights,pages_show_list'
              : 'pages_show_list,pages_manage_posts,pages_read_engagement';
          authUrl = `https://www.facebook.com/v21.0/dialog/oauth?client_id=${encodeURIComponent(
            META_APP_ID.value()
          )}&redirect_uri=${encodeURIComponent(callbackUrl)}&state=${encodeURIComponent(
            stateToken
          )}&scope=${encodeURIComponent(scopes)}`;
        } else if (platform === 'youtube') {
          authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(
            GOOGLE_OAUTH_CLIENT_ID.value()
          )}&redirect_uri=${encodeURIComponent(
            callbackUrl
          )}&response_type=code&access_type=offline&prompt=consent&code_challenge=${encodeURIComponent(
            pkce!.codeChallenge
          )}&code_challenge_method=S256&scope=${encodeURIComponent(
            'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly'
          )}&state=${encodeURIComponent(stateToken)}`;
        } else if (platform === 'x') {
          authUrl = `https://twitter.com/i/oauth2/authorize?response_type=code&client_id=${encodeURIComponent(
            X_CLIENT_ID.value()
          )}&redirect_uri=${encodeURIComponent(
            callbackUrl
          )}&scope=${encodeURIComponent(
            'tweet.read tweet.write users.read offline.access'
          )}&state=${encodeURIComponent(stateToken)}&code_challenge=${encodeURIComponent(
            pkce!.codeChallenge
          )}&code_challenge_method=S256`;
        } else if (platform === 'linkedin') {
          authUrl = `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${encodeURIComponent(
            LINKEDIN_CLIENT_ID.value()
          )}&redirect_uri=${encodeURIComponent(callbackUrl)}&state=${encodeURIComponent(
            stateToken
          )}&scope=${encodeURIComponent('w_member_social r_liteprofile')}`;
        } else if (platform === 'pinterest') {
          authUrl = `https://www.pinterest.com/oauth/?client_id=${encodeURIComponent(
            PINTEREST_CLIENT_ID.value()
          )}&redirect_uri=${encodeURIComponent(
            callbackUrl
          )}&response_type=code&scope=${encodeURIComponent(
            'pins:read,pins:write,boards:read,user_accounts:read'
          )}&state=${encodeURIComponent(stateToken)}`;
        } else {
          res.status(400).json({error: `Platform ${platform} does not support this OAuth flow.`});
          return;
        }

        res.json({authUrl});
        return;
      }

      if (path === '/connectTelegramChannel') {
        const channelId = String(body.channelId || '');
        const botToken = String(body.botToken || '').trim();
        const chatId = String(body.chatId || '').trim();
        if (!botToken || !chatId) {
          res.status(400).json({error: 'Telegram bot token and chat ID are required.'});
          return;
        }
        const chanSnap = await db.collection('publishingChannels').doc(channelId).get();
        if (!chanSnap.exists || chanSnap.data()?.ownerId !== caller.uid) {
          res.status(403).json({error: 'Channel ownership check failed.'});
          return;
        }
        const meRes = await fetch(
          `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getMe`,
          {signal: AbortSignal.timeout(15_000)}
        );
        const meJson = (await meRes.json()) as {
          ok?: boolean;
          result?: {username?: string};
          description?: string;
        };
        if (!meRes.ok || !meJson.ok) {
          res.status(400).json({
            error: `Telegram verification failed: ${meJson.description || meRes.status}`,
          });
          return;
        }

        const aad = `channel:${channelId}:${caller.uid}`;
        const encryptedPayload = encryptJsonSecret(
          {platform: 'telegram', accessToken: botToken, externalAccountId: chatId},
          masterKey,
          aad
        );
        await db.collection('channelSecrets').doc(channelId).set({
          ownerId: caller.uid,
          encryptedPayload,
          keyVersion: 'v2_primary',
          updatedAt: Timestamp.now(),
        });
        const handle = meJson.result?.username ? `@${meJson.result.username}` : chatId;
        await db.collection('publishingChannels').doc(channelId).update({
          status: 'connected',
          externalAccountId: chatId,
          accountHandle: handle,
          lastVerifiedAt: new Date().toISOString(),
          lastError: '',
          updatedAt: Timestamp.now(),
        });
        res.json({status: 'connected', accountHandle: handle});
        return;
      }

      if (path === '/revokeChannelSecret') {
        const channelId = String(body.channelId || '');
        const chanSnap = await db.collection('publishingChannels').doc(channelId).get();
        if (!chanSnap.exists || chanSnap.data()?.ownerId !== caller.uid) {
          res.status(403).json({error: 'Channel ownership check failed.'});
          return;
        }
        let revokeNote = 'Local secret removed.';
        const secSnap = await db.collection('channelSecrets').doc(channelId).get();
        if (secSnap.exists && secSnap.data()?.ownerId === caller.uid) {
          try {
            const dec = decryptJsonSecretWithKeyRing<ChannelSecretPayload>(
              (secSnap.data() as {encryptedPayload: string}).encryptedPayload,
              masterKey,
              {previousKeysRaw: prevKeys, aad: `channel:${channelId}:${caller.uid}`}
            );
            const upstream = await revokeUpstreamOAuthToken(dec.payload, getOAuthCredentials());
            revokeNote = upstream.note;
          } catch {
            // Still wipe local encrypted secret even if legacy key or upstream failed
          }
        }
        await db.collection('channelSecrets').doc(channelId).delete();
        await db.collection('publishingChannels').doc(channelId).update({
          status: 'disconnected',
          tokenExpiresAt: '',
          lastError: '',
          updatedAt: Timestamp.now(),
        });
        res.json({revoked: true, detail: revokeNote});
        return;
      }

      if (path === '/saveAiSecret') {
        const provider = String(body.provider || 'openai') as AIProviderId;
        const model = String(body.model || '').slice(0, 120);
        const customEndpoint = body.customEndpoint ? String(body.customEndpoint).trim() : undefined;
        if (provider === 'custom') {
          if (!customEndpoint) {
            res.status(400).json({error: 'Custom provider endpoint is required.'});
            return;
          }
          assertSafeExternalHttpsUrl(customEndpoint);
        }
        const apiKey = String(body.apiKey || '').trim();
        if (!apiKey) {
          res.status(400).json({error: 'API key cannot be empty.'});
          return;
        }
        const secret: ServerAiSecret = {provider, model, customEndpoint, apiKey};
        const encryptedPayload = encryptJsonSecret(
          secret as unknown as Record<string, unknown>,
          masterKey,
          `ai:${caller.uid}`
        );
        await db.collection('aiProviderSecrets').doc(caller.uid).set({
          ownerId: caller.uid,
          encryptedPayload,
          keyVersion: 'v2_primary',
          updatedAt: Timestamp.now(),
        });
        res.json({saved: true});
        return;
      }

      if (path === '/generateAiVariant') {
        await enforceRateLimit(db, caller.uid, 'generateAiVariant_min', 15, 60_000);
        await enforceRateLimit(db, caller.uid, 'generateAiVariant_day', 200, 86_400_000);

        if (body.explicitUserConsent !== true) {
          res.status(400).json({
            error: 'Explicit user consent acknowledgment is required before sending content to AI.',
          });
          return;
        }

        const cfgSnap = await db.collection('aiProviderConfigs').doc(caller.uid).get();
        if (!cfgSnap.exists || cfgSnap.data()?.enabled !== true) {
          res.status(403).json({
            error: 'AI assistance is disabled in Content Settings. Enable it explicitly first.',
          });
          return;
        }

        const secSnap = await db.collection('aiProviderSecrets').doc(caller.uid).get();
        if (!secSnap.exists || secSnap.data()?.ownerId !== caller.uid) {
          res.status(400).json({error: 'No server-side AI API key configured.'});
          return;
        }

        const aad = `ai:${caller.uid}`;
        const dec = decryptJsonSecretWithKeyRing<ServerAiSecret>(
          (secSnap.data() as {encryptedPayload: string}).encryptedPayload,
          masterKey,
          {previousKeysRaw: prevKeys, aad}
        );
        if (dec.needsReencrypt) {
          await secSnap.ref.set({
            ownerId: caller.uid,
            encryptedPayload: encryptJsonSecret(
              dec.payload as unknown as Record<string, unknown>,
              masterKey,
              aad
            ),
            keyVersion: 'v2_primary',
            updatedAt: Timestamp.now(),
          });
        }

        const sourceTitle = String(body.sourceTitle || '');
        const sourceBody = String(body.sourceBody || '');
        const generated = await generatePlatformVariantWithAi(dec.payload, {
          platform: String(body.platform || 'telegram'),
          sourceTitle,
          sourceBody,
          hashtags: Array.isArray(body.hashtags) ? body.hashtags.map(String) : [],
          ctaText: String(body.ctaText || ''),
          ctaUrl: String(body.ctaUrl || ''),
          toneInstruction: String(body.toneInstruction || ''),
        });

        await db.collection('aiAuditLogs').add({
          ownerId: caller.uid,
          provider: dec.payload.provider,
          model: dec.payload.model,
          platform: String(body.platform || 'telegram'),
          sourceTitleChars: sourceTitle.length,
          sourceBodyChars: sourceBody.length,
          explicitUserConsent: true,
          createdAt: Timestamp.now(),
        });

        res.json(generated);
        return;
      }

      if (path === '/rotateUserSecrets') {
        await enforceRateLimit(db, caller.uid, 'rotateUserSecrets', 5, 60_000);
        let rotatedChannels = 0;
        let rotatedAi = false;

        const chSecs = await db
          .collection('channelSecrets')
          .where('ownerId', '==', caller.uid)
          .limit(100)
          .get();
        for (const docSnap of chSecs.docs) {
          const aad = `channel:${docSnap.id}:${caller.uid}`;
          const dec = decryptJsonSecretWithKeyRing<ChannelSecretPayload>(
            (docSnap.data() as {encryptedPayload: string}).encryptedPayload,
            masterKey,
            {previousKeysRaw: prevKeys, aad}
          );
          const reencrypted = encryptJsonSecret(
            dec.payload as unknown as Record<string, unknown>,
            masterKey,
            aad
          );
          await docSnap.ref.set({
            ownerId: caller.uid,
            encryptedPayload: reencrypted,
            keyVersion: 'v2_primary',
            updatedAt: Timestamp.now(),
          });
          rotatedChannels++;
        }

        const aiSec = await db.collection('aiProviderSecrets').doc(caller.uid).get();
        if (aiSec.exists && aiSec.data()?.ownerId === caller.uid) {
          const aad = `ai:${caller.uid}`;
          const dec = decryptJsonSecretWithKeyRing<ServerAiSecret>(
            (aiSec.data() as {encryptedPayload: string}).encryptedPayload,
            masterKey,
            {previousKeysRaw: prevKeys, aad}
          );
          await aiSec.ref.set({
            ownerId: caller.uid,
            encryptedPayload: encryptJsonSecret(
              dec.payload as unknown as Record<string, unknown>,
              masterKey,
              aad
            ),
            keyVersion: 'v2_primary',
            updatedAt: Timestamp.now(),
          });
          rotatedAi = true;
        }

        res.json({rotatedChannels, rotatedAi});
        return;
      }

      if (path === '/dispatchPublishingQueue') {
        await enforceRateLimit(db, caller.uid, 'dispatchPublishingQueue', 15, 60_000);
        const jobId = body.jobId ? String(body.jobId) : undefined;
        const processed = await dispatchDuePublishingJobs(db, masterKey, {
          ownerId: caller.uid,
          jobId,
          previousEncryptionKeys: prevKeys,
          oauthCreds: getOAuthCredentials(),
        });
        res.json({processed});
        return;
      }

      if (path === '/syncChannelAnalytics') {
        await enforceRateLimit(db, caller.uid, 'syncChannelAnalytics', 12, 60_000);
        const projectId = String(body.projectId || '');
        const chansSnap = await db
          .collection('publishingChannels')
          .where('ownerId', '==', caller.uid)
          .where('projectId', '==', projectId)
          .where('status', '==', 'connected')
          .limit(20)
          .get();

        let synced = 0;
        const oauthCreds = getOAuthCredentials();
        for (const chDoc of chansSnap.docs) {
          const chData = chDoc.data() as {
            platform: ContentPlatform;
            externalAccountId?: string;
          };
          const secSnap = await db.collection('channelSecrets').doc(chDoc.id).get();
          if (!secSnap.exists || secSnap.data()?.ownerId !== caller.uid || !chData.externalAccountId) {
            continue;
          }
          const aad = `channel:${chDoc.id}:${caller.uid}`;
          const dec = decryptJsonSecretWithKeyRing<ChannelSecretPayload>(
            (secSnap.data() as {encryptedPayload: string}).encryptedPayload,
            masterKey,
            {previousKeysRaw: prevKeys, aad}
          );
          const refreshed = await refreshChannelSecretIfNeeded(dec.payload, oauthCreds);
          if (refreshed.refreshed || dec.needsReencrypt) {
            await secSnap.ref.set({
              ownerId: caller.uid,
              encryptedPayload: encryptJsonSecret(
                refreshed.secret as unknown as Record<string, unknown>,
                masterKey,
                aad
              ),
              keyVersion: 'v2_primary',
              updatedAt: Timestamp.now(),
            });
          }

          const metrics = await fetchOfficialPlatformAnalytics(
            chData.platform,
            chData.externalAccountId,
            refreshed.secret
          );
          if (metrics) {
            await db.collection('analyticsRecords').add({
              ownerId: caller.uid,
              projectId,
              channelId: chDoc.id,
              platform: chData.platform,
              sourceApi: metrics.sourceApi,
              metricWindow: metrics.metricWindow,
              impressions: metrics.impressions,
              reach: metrics.reach,
              engagement: metrics.engagement,
              clicks: metrics.clicks,
              videoViews: metrics.videoViews,
              failuresCount: 0,
              fetchedAtIso: new Date().toISOString(),
              dataDelayNotice: metrics.dataDelayNotice,
              schemaVersion: 1,
              createdAt: Timestamp.now(),
              updatedAt: Timestamp.now(),
            });
            synced++;
          }
        }
        res.json({synced});
        return;
      }

      res.status(404).json({error: `Unknown endpoint ${path}`});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Internal server error';
      res.status(400).json({error: msg});
    }
  }
);

export const scheduledQueueWorker = onSchedule(
  {
    schedule: 'every 1 minutes',
    secrets: WORKER_SECRETS,
    timeoutSeconds: 120,
    maxInstances: 1,
    memory: '512MiB',
  },
  async () => {
    const db = getAdminFirestore();
    await dispatchDuePublishingJobs(db, ENCRYPTION_MASTER_KEY.value(), {
      previousEncryptionKeys: getPreviousEncryptionKeys(),
      oauthCreds: getOAuthCredentials(),
    });
  }
);

export const scheduledAutomationWorker = onSchedule(
  {
    schedule: 'every 15 minutes',
    timeoutSeconds: 120,
    maxInstances: 1,
    memory: '256MiB',
  },
  async () => {
    const db = getAdminFirestore();
    await runScheduledAutomations(db);
  }
);
