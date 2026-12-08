import {Firestore, Timestamp} from 'firebase-admin/firestore';
import {
  ChannelSecretPayload,
  ContentPlatform,
  OAuthClientCredentials,
  PlatformApiError,
  publishToOfficialPlatform,
  refreshChannelSecretIfNeeded,
} from './adapters/platforms';
import {
  assertSafeExternalHttpsUrl,
  decryptJsonSecretWithKeyRing,
  encryptJsonSecret,
} from './crypto';

interface JobDoc {
  ownerId: string;
  projectId: string;
  contentItemId: string;
  variantId: string;
  channelId: string;
  campaignId?: string;
  platform: ContentPlatform;
  status: string;
  scheduledAtIso: string;
  timezone: string;
  scheduledEpochMs: number;
  idempotencyKey: string;
  retryCount: number;
  maxRetries: number;
  nextRetryAtMs?: number;
  recurrenceRule: 'none' | 'daily' | 'weekly' | 'monthly';
  queuePaused: boolean;
  externalPostId?: string;
  lockedBy?: string;
  lockedAtMs?: number;
  dispatchAttemptedAtMs?: number;
}

export interface DispatchOptions {
  ownerId?: string;
  jobId?: string;
  workerId?: string;
  previousEncryptionKeys?: string;
  oauthCreds?: OAuthClientCredentials;
}

const PROCESSING_LEASE_MS = 300_000; // 5 minutes

function nextBackoffDelayMs(retryCount: number): number {
  return Math.min(3_600_000, 60_000 * Math.pow(2, Math.max(0, Math.min(10, retryCount))));
}

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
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

function localWallToUtcEpochMs(
  parts: {year: number; month: number; day: number; hour: number; minute: number; second: number},
  timeZone: string
): number {
  const wallUtcGuess = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  const offset1 = getTimeZoneOffsetMs(new Date(wallUtcGuess), timeZone);
  const epoch1 = wallUtcGuess - offset1;
  const offset2 = getTimeZoneOffsetMs(new Date(epoch1), timeZone);
  return wallUtcGuess - offset2;
}

/**
 * Computes the next recurring UTC timestamp while preserving local wall-clock time
 * in the target IANA timezone across DST transitions, clamping month-end days
 * (e.g. Jan 31 -> Feb 28/29 instead of rolling into March), and advancing past
 * `minFutureEpochMs` so missed recurring runs never emit a burst of catch-up posts.
 */
export function computeNextRecurrenceInTimeZone(
  epochMs: number,
  rule: JobDoc['recurrenceRule'],
  timeZone = 'UTC',
  minFutureEpochMs = epochMs
): number | null {
  if (rule === 'none') return null;

  const base = getLocalWallParts(epochMs, timeZone);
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

    const candidateEpoch = localWallToUtcEpochMs(
      {
        year: targetYear,
        month: targetMonth,
        day: targetDay,
        hour: base.hour,
        minute: base.minute,
        second: base.second,
      },
      timeZone
    );

    if (candidateEpoch > minFutureEpochMs) {
      return candidateEpoch;
    }
    stepCount++;
  }

  return null;
}

export async function dispatchDuePublishingJobs(
  db: Firestore,
  encryptionKey: string,
  options?: DispatchOptions
): Promise<number> {
  const nowMs = Date.now();
  const workerId = options?.workerId || `worker_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;
  const candidatesMap = new Map<string, JobDoc>();

  if (options?.jobId) {
    const snap = await db.collection('publishingJobs').doc(options.jobId).get();
    if (snap.exists) {
      const data = snap.data() as JobDoc;
      if (!options.ownerId || data.ownerId === options.ownerId) {
        candidatesMap.set(snap.id, data);
      }
    }
  } else {
    const baseScheduled = options?.ownerId
      ? db
          .collection('publishingJobs')
          .where('ownerId', '==', options.ownerId)
          .where('status', '==', 'SCHEDULED')
          .where('queuePaused', '==', false)
          .where('scheduledEpochMs', '<=', nowMs)
          .orderBy('scheduledEpochMs', 'asc')
          .limit(20)
      : db
          .collection('publishingJobs')
          .where('status', '==', 'SCHEDULED')
          .where('queuePaused', '==', false)
          .where('scheduledEpochMs', '<=', nowMs)
          .orderBy('scheduledEpochMs', 'asc')
          .limit(20);

    const baseRetry = options?.ownerId
      ? db
          .collection('publishingJobs')
          .where('ownerId', '==', options.ownerId)
          .where('status', '==', 'RETRY')
          .where('queuePaused', '==', false)
          .limit(20)
      : db
          .collection('publishingJobs')
          .where('status', '==', 'RETRY')
          .where('queuePaused', '==', false)
          .limit(20);

    const staleProcessing = options?.ownerId
      ? db
          .collection('publishingJobs')
          .where('ownerId', '==', options.ownerId)
          .where('status', '==', 'PROCESSING')
          .where('lockedAtMs', '<=', nowMs - PROCESSING_LEASE_MS)
          .limit(10)
      : db
          .collection('publishingJobs')
          .where('status', '==', 'PROCESSING')
          .where('lockedAtMs', '<=', nowMs - PROCESSING_LEASE_MS)
          .limit(10);

    const [schedSnap, retrySnap, staleSnap] = await Promise.all([
      baseScheduled.get(),
      baseRetry.get(),
      staleProcessing.get(),
    ]);

    for (const d of schedSnap.docs) candidatesMap.set(d.id, d.data() as JobDoc);
    for (const d of retrySnap.docs) candidatesMap.set(d.id, d.data() as JobDoc);
    for (const d of staleSnap.docs) candidatesMap.set(d.id, d.data() as JobDoc);
  }

  let processedCount = 0;
  const perOwnerCounts = new Map<string, number>();

  for (const [candId, candData] of candidatesMap.entries()) {
    if (candData.status === 'RETRY' && candData.nextRetryAtMs && candData.nextRetryAtMs > nowMs) {
      continue;
    }

    // Fair-share cap per owner during global multi-tenant worker ticks
    if (!options?.ownerId) {
      const ownerTotal = perOwnerCounts.get(candData.ownerId) || 0;
      if (ownerTotal >= 5) continue;
    }

    const jobRef = db.collection('publishingJobs').doc(candId);

    // Atomic transaction lock + zombie lease recovery + uncertain-dispatch protection
    const lockOutcome = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(jobRef);
      if (!fresh.exists) return {action: 'skip' as const};
      const job = fresh.data() as JobDoc;
      if (job.queuePaused || job.externalPostId) return {action: 'skip' as const};

      const isDueStatus = ['SCHEDULED', 'APPROVED', 'RETRY'].includes(job.status);
      const isExpiredProcessing =
        job.status === 'PROCESSING' &&
        typeof job.lockedAtMs === 'number' &&
        nowMs - job.lockedAtMs >= PROCESSING_LEASE_MS;

      if (!isDueStatus && !isExpiredProcessing) {
        return {action: 'skip' as const};
      }
      if (isDueStatus && job.lockedAtMs && nowMs - job.lockedAtMs < PROCESSING_LEASE_MS) {
        return {action: 'skip' as const};
      }

      // If a crashed worker had already begun an unacknowledged non-idempotent POST,
      // do NOT risk duplicate social publishing — escalate to manual verification.
      if (isExpiredProcessing && job.dispatchAttemptedAtMs) {
        tx.update(jobRef, {
          status: 'REQUIRES_MANUAL_ACTION',
          lastError:
            'Previous worker timed out after initiating external publish request. Verify whether the post appeared on the platform before retrying.',
          lockedBy: '',
          lockedAtMs: 0,
          updatedAt: Timestamp.now(),
        });
        return {action: 'escalated' as const};
      }

      tx.update(jobRef, {
        status: 'PROCESSING',
        lockedBy: workerId,
        lockedAtMs: nowMs,
        updatedAt: Timestamp.now(),
      });
      return {action: 'claimed' as const, job};
    });

    if (lockOutcome.action !== 'claimed') continue;
    const locked = lockOutcome.job;
    processedCount++;
    perOwnerCounts.set(locked.ownerId, (perOwnerCounts.get(locked.ownerId) || 0) + 1);

    const idemLockId = `${locked.ownerId}_${locked.idempotencyKey}`
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 180);
    const idemRef = db.collection('idempotencyLocks').doc(idemLockId);

    try {
      // Atomic idempotency check before dispatching
      const idemState = await db.runTransaction(async (tx) => {
        const snap = await tx.get(idemRef);
        if (snap.exists) {
          const existing = snap.data() as {status?: string; externalPostId?: string; jobId?: string};
          if (existing.status === 'PUBLISHED' || existing.externalPostId) {
            return {alreadyPublished: true, externalPostId: existing.externalPostId};
          }
        }
        tx.set(
          idemRef,
          {
            ownerId: locked.ownerId,
            jobId: candId,
            status: 'IN_FLIGHT',
            updatedAt: Timestamp.now(),
          },
          {merge: true}
        );
        return {alreadyPublished: false};
      });

      if (idemState.alreadyPublished) {
        await jobRef.update({
          status: 'CANCELLED',
          lastError: `Skipped duplicate by idempotency key (already published as ${
            idemState.externalPostId || 'existing post'
          }).`,
          lockedBy: '',
          lockedAtMs: 0,
          updatedAt: Timestamp.now(),
        });
        continue;
      }

      const [varSnap, chanSnap, secSnap, aiCfgSnap] = await Promise.all([
        db.collection('contentVariants').doc(locked.variantId).get(),
        db.collection('publishingChannels').doc(locked.channelId).get(),
        db.collection('channelSecrets').doc(locked.channelId).get(),
        db.collection('aiProviderConfigs').doc(locked.ownerId).get(),
      ]);

      if (!varSnap.exists || !chanSnap.exists) {
        throw new PlatformApiError('Referenced variant or channel not found.', 404, {
          retryable: false,
        });
      }

      const variant = varSnap.data() as {
        ownerId?: string;
        projectId?: string;
        title?: string;
        body?: string;
        hashtags?: string[];
        mentions?: string[];
        ctaText?: string;
        ctaUrl?: string;
        mediaAssetIds?: string[];
        workflowStatus?: string;
        aiGenerated?: boolean;
      };
      const channel = chanSnap.data() as {
        ownerId?: string;
        projectId?: string;
        externalAccountId?: string;
        platform: ContentPlatform;
        enabled?: boolean;
      };

      // Strict cross-tenant & project ownership enforcement inside Admin SDK worker
      if (
        variant.ownerId !== locked.ownerId ||
        variant.projectId !== locked.projectId ||
        channel.ownerId !== locked.ownerId ||
        channel.projectId !== locked.projectId
      ) {
        throw new PlatformApiError(
          'Cross-tenant or cross-project resource reference rejected.',
          403,
          {retryable: false}
        );
      }

      if (variant.aiGenerated && variant.workflowStatus !== 'APPROVED') {
        const allowAuto = aiCfgSnap.exists
          ? Boolean((aiCfgSnap.data() as {allowAutoPublishGenerated?: boolean}).allowAutoPublishGenerated)
          : false;
        if (!allowAuto) {
          throw new PlatformApiError(
            'AI-generated variant requires explicit manual approval before publishing.',
            403,
            {retryable: false}
          );
        }
      }

      if (locked.platform === 'facebook_group') {
        throw new PlatformApiError(
          'Facebook Groups require manual action; Meta Groups API is unsupported.',
          400,
          {retryable: false, requiresManualAction: true}
        );
      }
      if (!channel.enabled) {
        throw new PlatformApiError('Target channel is disabled.', 400, {retryable: false});
      }
      if (!secSnap.exists) {
        throw new PlatformApiError('No encrypted OAuth secret found for channel.', 401, {
          retryable: false,
        });
      }

      const secData = secSnap.data() as {ownerId?: string; encryptedPayload: string};
      if (secData.ownerId !== locked.ownerId) {
        throw new PlatformApiError('Channel secret ownership mismatch rejected.', 403, {
          retryable: false,
        });
      }

      const aad = `channel:${locked.channelId}:${locked.ownerId}`;
      const decrypted = decryptJsonSecretWithKeyRing<ChannelSecretPayload>(
        secData.encryptedPayload,
        encryptionKey,
        {previousKeysRaw: options?.previousEncryptionKeys, aad}
      );

      let activeSecret = decrypted.payload;
      let secretNeedsSave = decrypted.needsReencrypt;

      if (options?.oauthCreds) {
        const refreshed = await refreshChannelSecretIfNeeded(activeSecret, options.oauthCreds);
        if (refreshed.refreshed) {
          activeSecret = refreshed.secret;
          secretNeedsSave = true;
        }
      }

      if (secretNeedsSave) {
        const reencrypted = encryptJsonSecret(
          activeSecret as unknown as Record<string, unknown>,
          encryptionKey,
          aad
        );
        await secSnap.ref.set({
          ownerId: locked.ownerId,
          encryptedPayload: reencrypted,
          keyVersion: 'v2_primary',
          updatedAt: Timestamp.now(),
        });
        if (activeSecret.expiresAtMs) {
          await chanSnap.ref.update({
            tokenExpiresAt: new Date(activeSecret.expiresAtMs).toISOString(),
            updatedAt: Timestamp.now(),
          });
        }
      }

      const mediaIds = Array.isArray(variant.mediaAssetIds) ? variant.mediaAssetIds.slice(0, 10) : [];
      const mediaUrls: Array<{
        mediaType: 'image' | 'video' | 'audio' | 'document';
        url: string;
      }> = [];
      for (const mid of mediaIds) {
        const mSnap = await db.collection('mediaAssets').doc(mid).get();
        if (!mSnap.exists) continue;
        const mData = mSnap.data() as {
          ownerId?: string;
          projectId?: string;
          mediaType: 'image' | 'video' | 'audio' | 'document';
          downloadUrl?: string;
          sourceUrl?: string;
        };
        if (mData.ownerId !== locked.ownerId || mData.projectId !== locked.projectId) {
          throw new PlatformApiError('Cross-tenant media asset reference rejected.', 403, {
            retryable: false,
          });
        }
        const url = mData.downloadUrl || mData.sourceUrl;
        if (url) {
          assertSafeExternalHttpsUrl(url);
          mediaUrls.push({mediaType: mData.mediaType, url});
        }
      }

      const bodyParts = [
        variant.title?.trim(),
        variant.body?.trim(),
        [variant.ctaText?.trim(), variant.ctaUrl?.trim()].filter(Boolean).join(': '),
        [
          ...(variant.mentions || []).map((m) => (m.startsWith('@') ? m : `@${m}`)),
          ...(variant.hashtags || []).map((h) => (h.startsWith('#') ? h : `#${h}`)),
        ].join(' '),
      ].filter(Boolean);

      // Mark dispatch attempted before network POST so zombie recovery never double-posts
      await db.runTransaction(async (tx) => {
        const current = await tx.get(jobRef);
        const curData = current.data() as JobDoc | undefined;
        if (!curData || curData.lockedBy !== workerId) {
          throw new PlatformApiError('Worker lost job lease before dispatch.', 409, {
            retryable: false,
          });
        }
        tx.update(jobRef, {
          dispatchAttemptedAtMs: Date.now(),
          updatedAt: Timestamp.now(),
        });
      });

      const result = await publishToOfficialPlatform({
        platform: locked.platform,
        externalAccountId: channel.externalAccountId || '',
        title: variant.title || '',
        bodyText: bodyParts.join('\n\n'),
        mediaUrls,
        secret: activeSecret,
      });

      // Fenced write: verify we still hold the worker lock before marking PUBLISHED
      await db.runTransaction(async (tx) => {
        const current = await tx.get(jobRef);
        const curData = current.data() as JobDoc | undefined;
        if (!curData || curData.lockedBy !== workerId) {
          return;
        }
        tx.update(jobRef, {
          status: 'PUBLISHED',
          externalPostId: result.externalPostId,
          ...(result.externalUrl ? {externalUrl: result.externalUrl} : {}),
          lockedBy: '',
          lockedAtMs: 0,
          lastError: '',
          updatedAt: Timestamp.now(),
        });
        tx.set(
          idemRef,
          {
            ownerId: locked.ownerId,
            jobId: candId,
            status: 'PUBLISHED',
            externalPostId: result.externalPostId,
            updatedAt: Timestamp.now(),
          },
          {merge: true}
        );
      });

      // Non-critical post-publish bookkeeping isolated so failures never roll back PUBLISHED status
      try {
        await db.collection('publicationHistory').add({
          ownerId: locked.ownerId,
          projectId: locked.projectId,
          jobId: candId,
          contentItemId: locked.contentItemId,
          variantId: locked.variantId,
          channelId: locked.channelId,
          platform: locked.platform,
          action: 'published',
          externalPostId: result.externalPostId,
          ...(result.externalUrl ? {externalUrl: result.externalUrl} : {}),
          detail: `Published via official API (${result.externalPostId})`,
          recordedAtMs: Date.now(),
          schemaVersion: 1,
          createdAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });

        const nextEpoch = computeNextRecurrenceInTimeZone(
          locked.scheduledEpochMs,
          locked.recurrenceRule,
          locked.timezone || 'UTC',
          Date.now()
        );
        if (nextEpoch) {
          const nextIdem = `idem_${locked.variantId}_${locked.channelId}_${Math.floor(
            nextEpoch / 60000
          )}`.slice(0, 175);
          const dup = await db
            .collection('publishingJobs')
            .where('ownerId', '==', locked.ownerId)
            .where('idempotencyKey', '==', nextIdem)
            .limit(1)
            .get();
          if (dup.empty) {
            await db.collection('publishingJobs').add({
              ownerId: locked.ownerId,
              projectId: locked.projectId,
              contentItemId: locked.contentItemId,
              variantId: locked.variantId,
              channelId: locked.channelId,
              ...(locked.campaignId ? {campaignId: locked.campaignId} : {}),
              platform: locked.platform,
              status: 'SCHEDULED',
              scheduledAtIso: new Date(nextEpoch).toISOString(),
              timezone: locked.timezone || 'UTC',
              scheduledEpochMs: nextEpoch,
              idempotencyKey: nextIdem,
              retryCount: 0,
              maxRetries: Math.min(5, locked.maxRetries),
              recurrenceRule: locked.recurrenceRule,
              queuePaused: false,
              schemaVersion: 1,
              createdAt: Timestamp.now(),
              updatedAt: Timestamp.now(),
            });
          }
        }
      } catch {
        // Non-fatal bookkeeping failure; job remains PUBLISHED
      }
    } catch (err) {
      const apiErr =
        err instanceof PlatformApiError
          ? err
          : new PlatformApiError(err instanceof Error ? err.message : String(err), 500, {
              retryable: false,
            });

      const nextRetry = locked.retryCount + 1;
      const shouldRetry =
        !apiErr.uncertainOutcome &&
        !apiErr.requiresManualAction &&
        apiErr.retryable &&
        nextRetry <= Math.min(5, locked.maxRetries);

      const nextStatus =
        apiErr.requiresManualAction || apiErr.uncertainOutcome
          ? 'REQUIRES_MANUAL_ACTION'
          : shouldRetry
          ? 'RETRY'
          : 'FAILED';

      await db.runTransaction(async (tx) => {
        const current = await tx.get(jobRef);
        const curData = current.data() as JobDoc | undefined;
        if (!curData || curData.lockedBy !== workerId) return;
        tx.update(jobRef, {
          status: nextStatus,
          retryCount: shouldRetry ? nextRetry : locked.retryCount,
          ...(shouldRetry ? {nextRetryAtMs: Date.now() + nextBackoffDelayMs(nextRetry)} : {}),
          lastError: apiErr.message.slice(0, 500),
          lockedBy: '',
          lockedAtMs: 0,
          updatedAt: Timestamp.now(),
        });
        if (!shouldRetry) {
          tx.set(
            idemRef,
            {
              ownerId: locked.ownerId,
              jobId: candId,
              status: nextStatus,
              updatedAt: Timestamp.now(),
            },
            {merge: true}
          );
        }
      });

      if (apiErr.statusCode === 401 || apiErr.statusCode === 403) {
        await db.collection('publishingChannels').doc(locked.channelId).update({
          status: 'expired',
          lastError: apiErr.message.slice(0, 400),
          updatedAt: Timestamp.now(),
        });
      }

      await db.collection('publicationHistory').add({
        ownerId: locked.ownerId,
        projectId: locked.projectId,
        jobId: candId,
        contentItemId: locked.contentItemId,
        variantId: locked.variantId,
        channelId: locked.channelId,
        platform: locked.platform,
        action: shouldRetry ? 'retried' : 'failed',
        detail: apiErr.message.slice(0, 500),
        recordedAtMs: Date.now(),
        schemaVersion: 1,
        createdAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
    }
  }

  return processedCount;
}

export async function runScheduledAutomations(db: Firestore): Promise<number> {
  const nowMs = Date.now();
  const snap = await db.collection('automationRules').where('enabled', '==', true).limit(50).get();
  let executed = 0;

  for (const ruleDoc of snap.docs) {
    const rule = ruleDoc.data() as {
      ownerId: string;
      projectId: string;
      name: string;
      triggerType: string;
      rssOrSourceUrl?: string;
      executionCount: number;
      maxExecutions: number;
      cooldownMinutes: number;
      lastExecutedAtIso?: string;
    };
    if (rule.executionCount >= rule.maxExecutions) continue;
    if (rule.lastExecutedAtIso && rule.cooldownMinutes > 0) {
      const elapsed = (nowMs - Date.parse(rule.lastExecutedAtIso)) / 60_000;
      if (elapsed < rule.cooldownMinutes) continue;
    }

    if (
      (rule.triggerType === 'new_rss_item' || rule.triggerType === 'new_youtube_video') &&
      rule.rssOrSourceUrl
    ) {
      try {
        const safeUrl = assertSafeExternalHttpsUrl(rule.rssOrSourceUrl);
        const feedRes = await fetch(safeUrl.toString(), {
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        });
        if (feedRes.ok) {
          const xml = (await feedRes.text()).slice(0, 512_000);
          const titleMatch = /<entry>[\s\S]*?<title>([^<]+)<\/title>/i.exec(xml) ||
            /<item>[\s\S]*?<title>([^<]+)<\/title>/i.exec(xml);
          const linkMatch = /<entry>[\s\S]*?<link[^>]+href="([^"]+)"/i.exec(xml) ||
            /<item>[\s\S]*?<link>([^<]+)<\/link>/i.exec(xml);
          if (titleMatch?.[1]) {
            const title = titleMatch[1].trim().slice(0, 180);
            const rawLink = linkMatch?.[1]?.trim() || safeUrl.toString();
            const safeLink = assertSafeExternalHttpsUrl(rawLink).toString().slice(0, 500);
            const existing = await db
              .collection('contentItems')
              .where('ownerId', '==', rule.ownerId)
              .where('projectId', '==', rule.projectId)
              .where('title', '==', title)
              .limit(1)
              .get();
            if (existing.empty) {
              await db.collection('contentItems').add({
                ownerId: rule.ownerId,
                projectId: rule.projectId,
                title,
                body: `Detected new feed item: ${title}\n${safeLink}`,
                contentType: rule.triggerType === 'new_youtube_video' ? 'video' : 'link',
                topic: 'Feed Sync',
                tags: ['automation', 'feed'],
                hashtags: [],
                mentions: [],
                ctaText: 'Watch / Read',
                ctaUrl: safeLink,
                mediaAssetIds: [],
                isTemplate: false,
                archived: false,
                revision: 1,
                schemaVersion: 1,
                createdAt: Timestamp.now(),
                updatedAt: Timestamp.now(),
              });
              await ruleDoc.ref.update({
                executionCount: rule.executionCount + 1,
                lastExecutedAtIso: new Date(nowMs).toISOString(),
                updatedAt: Timestamp.now(),
              });
              await db.collection('automationExecutions').add({
                ownerId: rule.ownerId,
                projectId: rule.projectId,
                ruleId: ruleDoc.id,
                ruleName: rule.name,
                triggerType: rule.triggerType,
                status: 'succeeded',
                summary: `Ingested new feed item "${title}".`,
                createdJobIds: [],
                executedAtMs: nowMs,
                schemaVersion: 1,
                createdAt: Timestamp.now(),
                updatedAt: Timestamp.now(),
              });
              executed++;
            }
          }
        }
      } catch {
        // SSRF check failed, timeout, or upstream feed unreachable; skip safely
      }
    }
  }

  return executed;
}
