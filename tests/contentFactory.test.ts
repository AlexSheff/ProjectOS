import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import crypto from 'node:crypto';
import {
  ALL_PLATFORMS,
  PLATFORM_SPECS,
  adaptContentItemToVariant,
  calculateBackoffDelayMs,
  computeIdempotencyKey,
  computeNextRecurrenceEpoch,
  formatEpochInTimeZone,
  resolveInitialJobStatus,
  toUtcEpochAndIso,
  validateVariantForPlatform,
} from '../src/lib/contentAdapters';
import {canRuleExecute, evaluateAutomationRule} from '../src/lib/automationEngine';
import {
  assertSafeExternalHttpsUrl,
  decryptJsonSecret,
  decryptJsonSecretWithKeyRing,
  encryptJsonSecret,
  generatePkcePair,
  signOAuthState,
  verifyOAuthState,
} from '../functions/src/crypto';
import {PlatformApiError} from '../functions/src/adapters/platforms';
import {computeNextRecurrenceInTimeZone} from '../functions/src/scheduler';
import {
  AutomationRule,
  ContentItem,
  MediaAsset,
  PublishingChannel,
} from '../src/types/contentFactory';
import {Project} from '../src/types/projectos';

const SAMPLE_PROJECT: Project = {
  id: 'proj_1',
  ownerId: 'user_1',
  name: 'ProjectOS Core',
  symbol: 'P',
  type: 'Software',
  desc: 'Workspace release pipeline',
  status: 'Active',
  visibility: 'Private',
  attention: '',
  nextStep: '',
  notes: '',
  coverStart: '#463c86',
  coverEnd: '#172e51',
  links: [],
  locations: [],
};

const SAMPLE_ITEM: ContentItem = {
  id: 'item_1',
  ownerId: 'user_1',
  projectId: 'proj_1',
  title: 'ProjectOS v2.4 Content Factory Release',
  body: 'Native multi-platform scheduling, encrypted server-side secrets, and explicit workflow approvals without third-party automation middleware. '.repeat(
    4
  ),
  contentType: 'text',
  topic: 'Release',
  tags: ['release', 'privacy'],
  hashtags: ['ProjectOS', 'SelfHosted'],
  mentions: ['projectos'],
  ctaText: 'Read Docs',
  ctaUrl: 'https://example.com/release',
  mediaAssetIds: [],
  isTemplate: false,
  archived: false,
  revision: 1,
  schemaVersion: 1,
};

test('capability matrix separates Facebook Pages from deprecated Facebook Groups', () => {
  assert.equal(ALL_PLATFORMS.length, 8);
  assert.equal(PLATFORM_SPECS.facebook_page.capabilities.text, true);
  assert.equal(PLATFORM_SPECS.facebook_page.capabilities.scheduled, true);
  assert.equal(PLATFORM_SPECS.facebook_page.capabilities.analytics, true);

  assert.equal(PLATFORM_SPECS.facebook_group.capabilities.text, false);
  assert.equal(PLATFORM_SPECS.facebook_group.capabilities.image, false);
  assert.equal(PLATFORM_SPECS.facebook_group.capabilities.video, false);
  assert.equal(PLATFORM_SPECS.facebook_group.capabilities.scheduled, false);
  assert.equal(PLATFORM_SPECS.facebook_group.capabilities.analytics, false);
});

test('non-destructive variant adaptation preserves source ContentItem untouched', () => {
  const originalSnapshot = JSON.stringify(SAMPLE_ITEM);
  const xVariant = adaptContentItemToVariant(SAMPLE_ITEM, 'x', 'user_1', []);
  assert.equal(JSON.stringify(SAMPLE_ITEM), originalSnapshot);
  assert.notEqual(xVariant.id, SAMPLE_ITEM.id);
  assert.equal(xVariant.platform, 'x');
  assert.ok(xVariant.characterCount <= 280, `Expected <=280 chars, got ${xVariant.characterCount}`);
  assert.equal(xVariant.validationErrors.length, 0);
});

test('platform capability validation blocks Instagram without media and YouTube without video', () => {
  const igVariant = adaptContentItemToVariant(SAMPLE_ITEM, 'instagram', 'user_1', []);
  const igCheck = validateVariantForPlatform(igVariant, []);
  assert.ok(igCheck.errors.some((e) => e.includes('requires at least one image or video')));

  const ytVariant = adaptContentItemToVariant(SAMPLE_ITEM, 'youtube', 'user_1', []);
  const ytCheck = validateVariantForPlatform(ytVariant, []);
  assert.ok(ytCheck.errors.some((e) => e.includes('requires an attached video')));

  const videoAsset: MediaAsset = {
    id: 'med_vid',
    ownerId: 'user_1',
    projectId: 'proj_1',
    name: 'demo.mp4',
    mediaType: 'video',
    mimeType: 'video/mp4',
    sizeBytes: 1024000,
    downloadUrl: 'https://storage.googleapis.com/example/demo.mp4',
    altText: 'Demo video',
    schemaVersion: 1,
  };
  const ytValid = validateVariantForPlatform(
    {...ytVariant, mediaAssetIds: ['med_vid']},
    [videoAsset]
  );
  assert.equal(ytValid.errors.length, 0);
});

test('Facebook Groups always queue as REQUIRES_MANUAL_ACTION even when variant is APPROVED', () => {
  const groupChannel: PublishingChannel = {
    id: 'chan_grp',
    ownerId: 'user_1',
    projectId: 'proj_1',
    platform: 'facebook_group',
    displayName: 'Community Group',
    accountHandle: 'community',
    externalAccountId: '12345',
    status: 'manual_only',
    oauthScopes: [],
    capabilities: PLATFORM_SPECS.facebook_group.capabilities,
    enabled: true,
    schemaVersion: 1,
  };
  const status = resolveInitialJobStatus(
    'facebook_group',
    groupChannel,
    'APPROVED',
    Date.now() + 600_000
  );
  assert.equal(status, 'REQUIRES_MANUAL_ACTION');
});

test('idempotency keys, exponential backoff, timezone UTC conversion, and recurrence math are deterministic', () => {
  const keyA = computeIdempotencyKey('var_1', 'chan_1', 1735689600123);
  const keyB = computeIdempotencyKey('var_1', 'chan_1', 1735689630999);
  assert.equal(keyA, keyB);
  assert.ok(/^[a-zA-Z0-9_-]+$/.test(keyA));

  assert.equal(calculateBackoffDelayMs(0), 60_000);
  assert.equal(calculateBackoffDelayMs(1), 120_000);
  assert.equal(calculateBackoffDelayMs(3), 480_000);
  assert.equal(calculateBackoffDelayMs(10), 3_600_000);

  const utc = toUtcEpochAndIso('2026-06-15T12:00', 'UTC');
  assert.equal(utc.iso, '2026-06-15T12:00:00.000Z');

  const manila = toUtcEpochAndIso('2026-06-15T20:00', 'Asia/Manila');
  assert.equal(manila.iso, '2026-06-15T12:00:00.000Z');

  const nextDaily = computeNextRecurrenceEpoch(utc.epochMs, 'daily');
  assert.equal(new Date(nextDaily!).toISOString(), '2026-06-16T12:00:00.000Z');
  const nextWeekly = computeNextRecurrenceEpoch(utc.epochMs, 'weekly');
  assert.equal(new Date(nextWeekly!).toISOString(), '2026-06-22T12:00:00.000Z');
});

test('native automation engine enforces cooldowns, execution caps, and deterministic actions', () => {
  const now = Date.UTC(2026, 5, 15, 12, 0, 0);
  const rule: AutomationRule = {
    id: 'rule_1',
    ownerId: 'user_1',
    projectId: 'proj_1',
    name: 'Telegram Release Queue',
    enabled: true,
    triggerType: 'new_content_item',
    targetPlatform: 'telegram',
    actions: ['generate_variants', 'enqueue_job', 'internal_notification'],
    delayMinutes: 15,
    maxExecutions: 3,
    executionCount: 0,
    retryLimit: 2,
    cooldownMinutes: 60,
    schemaVersion: 1,
  };

  const tgChannel: PublishingChannel = {
    id: 'chan_tg',
    ownerId: 'user_1',
    projectId: 'proj_1',
    platform: 'telegram',
    displayName: 'ProjectOS Announcements',
    accountHandle: '@projectos',
    externalAccountId: '-1001234',
    status: 'connected',
    oauthScopes: ['bot_admin_post_messages'],
    capabilities: PLATFORM_SPECS.telegram.capabilities,
    enabled: true,
    schemaVersion: 1,
  };

  const res = evaluateAutomationRule(rule, {
    ownerId: 'user_1',
    projects: [SAMPLE_PROJECT],
    contentItems: [SAMPLE_ITEM],
    variants: [],
    mediaAssets: [],
    channels: [tgChannel],
    jobs: [],
    nowMs: now,
    timezone: 'UTC',
  });

  assert.equal(res.execution.status, 'succeeded');
  assert.equal(res.createdVariants.length, 1);
  assert.equal(res.createdJobs.length, 1);
  assert.equal(res.internalAlerts.length, 1);
  assert.equal(res.rulePatch.executionCount, 1);

  const cooldownCheck = canRuleExecute(
    {...rule, ...res.rulePatch},
    now + 10 * 60_000
  );
  assert.equal(cooldownCheck.allowed, false);

  const maxCapCheck = canRuleExecute(
    {...rule, executionCount: 3},
    now + 120 * 60_000
  );
  assert.equal(maxCapCheck.allowed, false);
});

test('server-side crypto round-trips AES-256-GCM secrets, supports key rotation with AAD, generates PKCE S256, and blocks SSRF', () => {
  const oldKey = 'old-test-master-key-rotate-32bytes!';
  const newKey = 'new-test-master-key-rotate-32bytes!';
  const aad = 'channel:chan_1:user_1';

  const encrypted = encryptJsonSecret({accessToken: 'tok_secret_123'}, oldKey, aad);
  assert.ok(encrypted.startsWith('v2:v2_primary:'));
  assert.ok(!encrypted.includes('tok_secret_123'));

  const decryptedSame = decryptJsonSecret<{accessToken: string}>(encrypted, oldKey, {aad});
  assert.equal(decryptedSame.accessToken, 'tok_secret_123');

  // Cross-document/cross-owner AAD transplant must fail GCM auth tag verification
  assert.throws(() =>
    decryptJsonSecret<{accessToken: string}>(encrypted, oldKey, {aad: 'channel:chan_2:attacker'})
  );

  // Key rotation recovery: new primary key decrypts old ciphertext seamlessly via ENCRYPTION_PREVIOUS_KEYS
  const rotated = decryptJsonSecretWithKeyRing<{accessToken: string}>(encrypted, newKey, {
    previousKeysRaw: oldKey,
    aad,
  });
  assert.equal(rotated.payload.accessToken, 'tok_secret_123');
  assert.equal(rotated.needsReencrypt, true);

  // PKCE S256 check
  const pkce = generatePkcePair();
  const expectedChallenge = crypto
    .createHash('sha256')
    .update(pkce.codeVerifier, 'ascii')
    .digest('base64url');
  assert.equal(pkce.codeChallenge, expectedChallenge);

  const state = signOAuthState(
    {uid: 'user_1', channelId: 'chan_1', exp: Date.now() + 60_000},
    newKey
  );
  const verified = verifyOAuthState<{uid: string; channelId: string}>(state, newKey);
  assert.equal(verified.uid, 'user_1');
  assert.throws(() => verifyOAuthState(`${state}tamper`, newKey));

  assert.ok(assertSafeExternalHttpsUrl('https://www.youtube.com/feeds/videos.xml?channel_id=123'));
  assert.throws(() => assertSafeExternalHttpsUrl('http://example.com/rss.xml'));
  assert.throws(() => assertSafeExternalHttpsUrl('https://127.0.0.1/admin'));
  assert.throws(() => assertSafeExternalHttpsUrl('https://169.254.169.254/latest/meta-data/'));
  assert.throws(() => assertSafeExternalHttpsUrl('https://10.0.0.5/internal'));
  assert.throws(() => assertSafeExternalHttpsUrl('https://[fd00::1]/secret'));
});

test('DST-aware recurrence preserves local wall-clock hour, clamps month-end, and skips missed catch-up bursts', () => {
  // 2026-03-07 09:00 America/New_York -> 2026-03-08 crosses spring-forward DST (02:00->03:00)
  const preDst = toUtcEpochAndIso('2026-03-07T09:00', 'America/New_York').epochMs;
  const nextClient = computeNextRecurrenceEpoch(preDst, 'daily', 'America/New_York');
  const nextServer = computeNextRecurrenceInTimeZone(preDst, 'daily', 'America/New_York');
  assert.ok(nextClient && nextServer);
  assert.equal(nextClient, nextServer);
  assert.equal(formatEpochInTimeZone(nextClient, 'America/New_York'), '2026-03-08, 09:00');

  // Month-end clamping: Jan 31 -> Feb 28 (non-leap year 2026), not March 3
  const jan31 = toUtcEpochAndIso('2026-01-31T14:30', 'UTC').epochMs;
  const febClamped = computeNextRecurrenceInTimeZone(jan31, 'monthly', 'UTC');
  assert.ok(febClamped);
  assert.equal(new Date(febClamped).toISOString().slice(0, 16), '2026-02-28T14:30');

  // Missed job catch-up: advances past minFutureEpochMs instead of scheduling in the past
  const fiveDaysAgo = jan31;
  const minNow = toUtcEpochAndIso('2026-02-04T12:00', 'UTC').epochMs;
  const nextAfterCatchup = computeNextRecurrenceInTimeZone(fiveDaysAgo, 'daily', 'UTC', minNow);
  assert.ok(nextAfterCatchup && nextAfterCatchup > minNow);
  assert.equal(new Date(nextAfterCatchup).toISOString().slice(0, 16), '2026-02-04T14:30');
});

test('uncertain publish outcome forces manual verification instead of blind automatic retry', () => {
  const uncertain = new PlatformApiError('Timeout after POST', 504, {
    uncertainOutcome: true,
  });
  assert.equal(uncertain.retryable, false);
  assert.equal(uncertain.requiresManualAction, true);

  const rateLimited = new PlatformApiError('Too Many Requests', 429);
  assert.equal(rateLimited.retryable, true);
  assert.equal(rateLimited.requiresManualAction, false);
});

test('firestore.rules denies client access to server secret/lock collections and restricts job lock & dispatch fields', () => {
  const rulesText = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
  assert.match(rulesText, /match \/channelSecrets\/\{secretId\}[\s\S]*?allow read, write: if false;/);
  assert.match(rulesText, /match \/aiProviderSecrets\/\{secretId\}[\s\S]*?allow read, write: if false;/);
  assert.match(rulesText, /match \/oauthStates\/\{stateId\}[\s\S]*?allow read, write: if false;/);
  assert.match(rulesText, /match \/idempotencyLocks\/\{lockId\}[\s\S]*?allow read, write: if false;/);
  assert.match(rulesText, /match \/rateLimits\/\{limitId\}[\s\S]*?allow read, write: if false;/);
  assert.match(rulesText, /match \/aiAuditLogs\/\{logId\}[\s\S]*?allow write: if false;/);
  assert.match(rulesText, /incoming\(\)\.status != 'PROCESSING'/);
  assert.match(rulesText, /!\('dispatchAttemptedAtMs' in incoming\(\)\)/);
  assert.match(rulesText, /data\.maxRetries <= 5/);
  assert.match(rulesText, /incoming\(\)\.idempotencyKey == existing\(\)\.idempotencyKey/);
});
