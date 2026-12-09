import {
  AutomationActionType,
  AutomationExecution,
  AutomationRule,
  AutomationTriggerType,
  ContentItem,
  ContentVariant,
  MediaAsset,
  PublishingChannel,
  PublishingJob,
} from '../types/contentFactory';
import {
  adaptContentItemToVariant,
  computeIdempotencyKey,
  resolveInitialJobStatus,
} from './contentAdapters';
import {Project} from '../types/projectos';

export const TRIGGER_LABELS: Record<AutomationTriggerType, string> = {
  scheduled_datetime: 'Scheduled Date & Time',
  recurring_schedule: 'Recurring Schedule',
  new_project: 'New Project Created',
  project_status_change: 'Project Status Changed',
  new_youtube_video: 'New YouTube Video Detected',
  new_rss_item: 'New RSS Feed Item',
  new_content_item: 'New Library Content Added',
  event_approaching: 'Calendar / Campaign Event Approaching',
  content_expiration: 'Content Expiration Reached',
  queue_below_threshold: 'Publishing Queue Below Threshold',
  manual: 'Manual Execution',
};

export const ACTION_LABELS: Record<AutomationActionType, string> = {
  create_draft: 'Create Draft Content Item',
  generate_variants: 'Generate Platform Variants',
  enqueue_job: 'Add to Publishing Queue',
  schedule_job: 'Schedule Publication',
  internal_notification: 'Log Internal Activity Alert',
  archive_evergreen: 'Archive / Recycle Evergreen Content',
  collect_analytics: 'Request Official Analytics Sync',
};

export interface RuleEvaluationContext {
  ownerId: string;
  projects: Project[];
  contentItems: ContentItem[];
  variants: ContentVariant[];
  mediaAssets: MediaAsset[];
  channels: PublishingChannel[];
  jobs: PublishingJob[];
  recentExecutions?: AutomationExecution[];
  nowMs?: number;
  timezone?: string;
}

export interface RuleEvaluationResult {
  execution: AutomationExecution;
  rulePatch: Partial<AutomationRule>;
  createdItems: ContentItem[];
  updatedItemPatches: Array<{id: string; patch: Partial<ContentItem>}>;
  createdVariants: ContentVariant[];
  createdJobs: PublishingJob[];
  internalAlerts: Array<{title: string; detail: string; projectId: string}>;
  requiresBackendAnalyticsSync: boolean;
}

export function canRuleExecute(
  rule: AutomationRule,
  nowMs: number,
  recentExecutions?: AutomationExecution[]
): {allowed: boolean; reason?: string} {
  if (!rule.enabled) {
    return {allowed: false, reason: 'Rule is disabled.'};
  }
  if (rule.executionCount >= rule.maxExecutions) {
    return {
      allowed: false,
      reason: `Execution cap reached (${rule.executionCount}/${rule.maxExecutions}).`,
    };
  }
  if (rule.lastExecutedAtIso && rule.cooldownMinutes > 0) {
    const lastMs = Date.parse(rule.lastExecutedAtIso);
    if (Number.isFinite(lastMs)) {
      const elapsedMinutes = (nowMs - lastMs) / 60_000;
      if (elapsedMinutes < rule.cooldownMinutes) {
        return {
          allowed: false,
          reason: `Cooldown active (${Math.ceil(rule.cooldownMinutes - elapsedMinutes)} min remaining).`,
        };
      }
    }
  }
  if (recentExecutions && rule.cooldownMinutes > 0) {
    const latestSuccess = recentExecutions.find(
      (e) => e.ruleId === rule.id && e.status === 'succeeded'
    );
    if (latestSuccess && (nowMs - latestSuccess.executedAtMs) / 60_000 < rule.cooldownMinutes) {
      return {
        allowed: false,
        reason: 'Recent execution already recorded within cooldown window.',
      };
    }
  }
  return {allowed: true};
}

export function evaluateAutomationRule(
  rule: AutomationRule,
  ctx: RuleEvaluationContext,
  forceManual = false
): RuleEvaluationResult {
  const nowMs = ctx.nowMs ?? Date.now();
  const timezone = ctx.timezone || 'UTC';
  const execId = `aexec_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;

  const project = ctx.projects.find((p) => p.id === rule.projectId);
  if (!project) {
    return {
      execution: {
        id: execId,
        ownerId: ctx.ownerId,
        projectId: rule.projectId,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType: rule.triggerType,
        status: 'failed',
        summary: 'Target project no longer exists.',
        createdJobIds: [],
        error: 'Project not found',
        executedAtMs: nowMs,
        schemaVersion: 1,
      },
      rulePatch: {},
      createdItems: [],
      updatedItemPatches: [],
      createdVariants: [],
      createdJobs: [],
      internalAlerts: [],
      requiresBackendAnalyticsSync: false,
    };
  }

  const guard = forceManual
    ? rule.executionCount >= rule.maxExecutions
      ? {allowed: false, reason: `Execution cap reached (${rule.executionCount}/${rule.maxExecutions}).`}
      : {allowed: true}
    : canRuleExecute(rule, nowMs, ctx.recentExecutions);

  if (!guard.allowed) {
    return {
      execution: {
        id: execId,
        ownerId: ctx.ownerId,
        projectId: rule.projectId,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType: rule.triggerType,
        status: 'skipped',
        summary: guard.reason || 'Skipped by rule guard.',
        createdJobIds: [],
        executedAtMs: nowMs,
        schemaVersion: 1,
      },
      rulePatch: {},
      createdItems: [],
      updatedItemPatches: [],
      createdVariants: [],
      createdJobs: [],
      internalAlerts: [],
      requiresBackendAnalyticsSync: false,
    };
  }

  // Condition evaluation (deterministic, no eval or arbitrary script execution)
  if (rule.conditionStatus && project.status !== rule.conditionStatus) {
    return {
      execution: {
        id: execId,
        ownerId: ctx.ownerId,
        projectId: rule.projectId,
        ruleId: rule.id,
        ruleName: rule.name,
        triggerType: rule.triggerType,
        status: 'skipped',
        summary: `Project status "${project.status}" did not match condition "${rule.conditionStatus}".`,
        createdJobIds: [],
        executedAtMs: nowMs,
        schemaVersion: 1,
      },
      rulePatch: {},
      createdItems: [],
      updatedItemPatches: [],
      createdVariants: [],
      createdJobs: [],
      internalAlerts: [],
      requiresBackendAnalyticsSync: false,
    };
  }

  const projectItems = ctx.contentItems.filter(
    (item) =>
      item.projectId === rule.projectId &&
      !item.archived &&
      (!rule.conditionContentType || item.contentType === rule.conditionContentType)
  );

  if (rule.triggerType === 'queue_below_threshold' && !forceManual) {
    const activeQueued = ctx.jobs.filter(
      (j) =>
        j.projectId === rule.projectId &&
        (j.status === 'SCHEDULED' || j.status === 'APPROVED' || j.status === 'PROCESSING')
    ).length;
    const minThreshold = rule.minQueueThreshold ?? 2;
    if (activeQueued >= minThreshold) {
      return {
        execution: {
          id: execId,
          ownerId: ctx.ownerId,
          projectId: rule.projectId,
          ruleId: rule.id,
          ruleName: rule.name,
          triggerType: rule.triggerType,
          status: 'skipped',
          summary: `Queue size ${activeQueued} meets minimum threshold ${minThreshold}.`,
          createdJobIds: [],
          executedAtMs: nowMs,
          schemaVersion: 1,
        },
        rulePatch: {},
        createdItems: [],
        updatedItemPatches: [],
        createdVariants: [],
        createdJobs: [],
        internalAlerts: [],
        requiresBackendAnalyticsSync: false,
      };
    }
  }

  const createdItems: ContentItem[] = [];
  const updatedItemPatches: Array<{id: string; patch: Partial<ContentItem>}> = [];
  const createdVariants: ContentVariant[] = [];
  const createdJobs: PublishingJob[] = [];
  const internalAlerts: Array<{title: string; detail: string; projectId: string}> = [];
  let requiresBackendAnalyticsSync = false;

  const targetPlatform = rule.targetPlatform || 'telegram';
  const projectChannels = ctx.channels.filter(
    (c) => c.projectId === rule.projectId && c.enabled && (!rule.targetPlatform || c.platform === rule.targetPlatform)
  );

  for (const action of rule.actions) {
    if (action === 'create_draft') {
      const draftId = `citem_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
      const draftItem: ContentItem = {
        id: draftId,
        ownerId: ctx.ownerId,
        projectId: rule.projectId,
        title: `${project.name} · Automated Draft (${TRIGGER_LABELS[rule.triggerType]})`.slice(0, 180),
        body: `Generated draft template from rule "${rule.name}". Review and edit before approval.`,
        contentType: 'text',
        topic: project.type || 'Update',
        tags: ['automation'],
        hashtags: [],
        mentions: [],
        ctaText: '',
        ctaUrl: '',
        mediaAssetIds: [],
        isTemplate: false,
        archived: false,
        revision: 1,
        schemaVersion: 1,
      };
      createdItems.push(draftItem);
    }

    if (action === 'generate_variants') {
      const sourceItem = createdItems[0] || projectItems[0];
      if (sourceItem) {
        const existingVar = ctx.variants.find(
          (v) => v.contentItemId === sourceItem.id && v.platform === targetPlatform
        );
        if (!existingVar) {
          createdVariants.push(
            adaptContentItemToVariant(sourceItem, targetPlatform, ctx.ownerId, ctx.mediaAssets)
          );
        }
      }
    }

    if (action === 'enqueue_job' || action === 'schedule_job') {
      const candidateVariant =
        createdVariants[0] ||
        ctx.variants.find(
          (v) =>
            v.projectId === rule.projectId &&
            (!rule.targetPlatform || v.platform === rule.targetPlatform)
        );
      const targetChannel =
        projectChannels.find((c) => !candidateVariant || c.platform === candidateVariant.platform) ||
        projectChannels[0];

      if (candidateVariant && targetChannel) {
        const scheduledEpochMs =
          nowMs + Math.max(0, rule.delayMinutes) * 60_000;
        const idempotencyKey = computeIdempotencyKey(
          candidateVariant.id,
          targetChannel.id,
          scheduledEpochMs
        );
        const alreadyExists =
          ctx.jobs.some((j) => j.idempotencyKey === idempotencyKey) ||
          createdJobs.some((j) => j.idempotencyKey === idempotencyKey);

        if (!alreadyExists) {
          const initialStatus =
            action === 'schedule_job' && candidateVariant.workflowStatus === 'APPROVED'
              ? resolveInitialJobStatus(
                  targetChannel.platform,
                  targetChannel,
                  candidateVariant.workflowStatus,
                  scheduledEpochMs,
                  nowMs
                )
              : targetChannel.platform === 'facebook_group' || targetChannel.status === 'manual_only'
              ? 'REQUIRES_MANUAL_ACTION'
              : candidateVariant.workflowStatus;

          createdJobs.push({
            id: `pjob_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
            ownerId: ctx.ownerId,
            projectId: rule.projectId,
            contentItemId: candidateVariant.contentItemId,
            variantId: candidateVariant.id,
            channelId: targetChannel.id,
            platform: targetChannel.platform,
            status: initialStatus,
            scheduledAtIso: new Date(scheduledEpochMs).toISOString(),
            timezone,
            scheduledEpochMs,
            idempotencyKey,
            retryCount: 0,
            maxRetries: rule.retryLimit,
            recurrenceRule: 'none',
            queuePaused: false,
            schemaVersion: 1,
          });
        }
      }
    }

    if (action === 'internal_notification') {
      internalAlerts.push({
        title: `Rule: ${rule.name}`,
        detail: `Triggered (${TRIGGER_LABELS[rule.triggerType]}) on ${project.name}.`,
        projectId: rule.projectId,
      });
    }

    if (action === 'archive_evergreen') {
      const expiredItems = projectItems.filter(
        (item) => item.expiresAtIso && Date.parse(item.expiresAtIso) <= nowMs
      );
      for (const expired of expiredItems.slice(0, 5)) {
        updatedItemPatches.push({id: expired.id, patch: {archived: true}});
      }
    }

    if (action === 'collect_analytics') {
      requiresBackendAnalyticsSync = true;
    }
  }

  const actionsSummary = [
    createdItems.length > 0 ? `${createdItems.length} draft(s)` : null,
    createdVariants.length > 0 ? `${createdVariants.length} variant(s)` : null,
    createdJobs.length > 0 ? `${createdJobs.length} job(s)` : null,
    updatedItemPatches.length > 0 ? `${updatedItemPatches.length} archived` : null,
    internalAlerts.length > 0 ? `${internalAlerts.length} alert(s)` : null,
    requiresBackendAnalyticsSync ? 'analytics sync queued' : null,
  ]
    .filter(Boolean)
    .join(', ');

  return {
    execution: {
      id: execId,
      ownerId: ctx.ownerId,
      projectId: rule.projectId,
      ruleId: rule.id,
      ruleName: rule.name,
      triggerType: rule.triggerType,
      status: 'succeeded',
      summary: actionsSummary ? `Executed: ${actionsSummary}.` : 'Rule evaluated cleanly with no new items required.',
      createdJobIds: createdJobs.map((j) => j.id).slice(0, 10),
      executedAtMs: nowMs,
      schemaVersion: 1,
    },
    rulePatch: {
      executionCount: rule.executionCount + 1,
      lastExecutedAtIso: new Date(nowMs).toISOString(),
    },
    createdItems,
    updatedItemPatches,
    createdVariants,
    createdJobs,
    internalAlerts,
    requiresBackendAnalyticsSync,
  };
}
