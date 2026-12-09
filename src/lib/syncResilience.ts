import {
  ActivityEvent,
  NetworkContact,
  Project,
  TaskItem,
  TreasuryTransaction,
  UserWorkspaceSettings,
  Wallet,
} from '../types/projectos';
import {
  AIProviderConfig,
  AnalyticsRecord,
  AutomationExecution,
  AutomationRule,
  Campaign,
  ContentItem,
  ContentRevision,
  ContentVariant,
  MediaAsset,
  PublicationHistoryRecord,
  PublishingChannel,
  PublishingJob,
} from '../types/contentFactory';

export type SyncMode = 'local' | 'cloud';
export type SyncStatusKind = 'synced' | 'syncing' | 'offline' | 'error';

export interface SyncStatusState {
  mode: SyncMode;
  status: SyncStatusKind;
  pendingOps: number;
  lastSyncedAtIso?: string;
  lastError?: string;
}

export interface LocalSnapshot {
  projects: Project[];
  tasks: TaskItem[];
  wallets: Wallet[];
  transactions: TreasuryTransaction[];
  contacts: NetworkContact[];
  activities: ActivityEvent[];
  settings: UserWorkspaceSettings;
  campaigns?: Campaign[];
  contentItems?: ContentItem[];
  contentVariants?: ContentVariant[];
  mediaAssets?: MediaAsset[];
  publishingChannels?: PublishingChannel[];
  publishingJobs?: PublishingJob[];
  automationRules?: AutomationRule[];
  automationExecutions?: AutomationExecution[];
  publicationHistory?: PublicationHistoryRecord[];
  analyticsRecords?: AnalyticsRecord[];
  contentRevisions?: ContentRevision[];
  aiProviderConfig?: AIProviderConfig | null;
  queuePaused?: boolean;
  updatedAtMs?: number;
}

export interface LocalDirtyMeta {
  hasUnsyncedDrafts: boolean;
  updatedAtMs: number;
}

export const LOCAL_STORAGE_KEY = 'projectos_local_workspace_v1';
export const LOCAL_DIRTY_META_KEY = 'projectos_local_dirty_meta_v1';

export const DEFAULT_WORKSPACE_SETTINGS: UserWorkspaceSettings = {
  uid: 'local',
  workspaceName: 'My Workspace',
  roleTitle: 'Workspace Owner',
  timezone: 'UTC',
  theme: 'dark',
  autoBackupDrive: false,
  deadlineAlertsEnabled: true,
};

export function createEmptySnapshot(): LocalSnapshot {
  return {
    projects: [],
    tasks: [],
    wallets: [],
    transactions: [],
    contacts: [],
    activities: [],
    settings: DEFAULT_WORKSPACE_SETTINGS,
    campaigns: [],
    contentItems: [],
    contentVariants: [],
    mediaAssets: [],
    publishingChannels: [],
    publishingJobs: [],
    automationRules: [],
    automationExecutions: [],
    publicationHistory: [],
    analyticsRecords: [],
    contentRevisions: [],
    aiProviderConfig: null,
    queuePaused: false,
  };
}

export function loadLocalSnapshot(): LocalSnapshot {
  try {
    if (typeof localStorage === 'undefined') return createEmptySnapshot();
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return createEmptySnapshot();
    const parsed = JSON.parse(raw) as Partial<LocalSnapshot>;
    return {
      projects: parsed.projects || [],
      tasks: parsed.tasks || [],
      wallets: parsed.wallets || [],
      transactions: parsed.transactions || [],
      contacts: parsed.contacts || [],
      activities: parsed.activities || [],
      settings: {...DEFAULT_WORKSPACE_SETTINGS, ...(parsed.settings || {})},
      campaigns: parsed.campaigns || [],
      contentItems: parsed.contentItems || [],
      contentVariants: parsed.contentVariants || [],
      mediaAssets: parsed.mediaAssets || [],
      publishingChannels: parsed.publishingChannels || [],
      publishingJobs: parsed.publishingJobs || [],
      automationRules: parsed.automationRules || [],
      automationExecutions: parsed.automationExecutions || [],
      publicationHistory: parsed.publicationHistory || [],
      analyticsRecords: parsed.analyticsRecords || [],
      contentRevisions: parsed.contentRevisions || [],
      aiProviderConfig: parsed.aiProviderConfig || null,
      queuePaused: Boolean(parsed.queuePaused),
      updatedAtMs: parsed.updatedAtMs,
    };
  } catch {
    return createEmptySnapshot();
  }
}

export function saveLocalSnapshot(snapshot: LocalSnapshot): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      LOCAL_STORAGE_KEY,
      JSON.stringify({
        ...snapshot,
        updatedAtMs: Date.now(),
      })
    );
  } catch {
    // Quota or private mode; non-fatal in memory
  }
}

export function countSnapshotRecords(snapshot: LocalSnapshot): number {
  return (
    snapshot.projects.length +
    snapshot.tasks.length +
    snapshot.wallets.length +
    snapshot.transactions.length +
    snapshot.contacts.length +
    (snapshot.contentItems?.length || 0)
  );
}

export function readLocalDirtyMeta(): LocalDirtyMeta {
  try {
    if (typeof localStorage === 'undefined') {
      return {hasUnsyncedDrafts: false, updatedAtMs: 0};
    }
    const raw = localStorage.getItem(LOCAL_DIRTY_META_KEY);
    if (!raw) return {hasUnsyncedDrafts: false, updatedAtMs: 0};
    const parsed = JSON.parse(raw) as Partial<LocalDirtyMeta>;
    return {
      hasUnsyncedDrafts: Boolean(parsed.hasUnsyncedDrafts),
      updatedAtMs: Number(parsed.updatedAtMs) || 0,
    };
  } catch {
    return {hasUnsyncedDrafts: false, updatedAtMs: 0};
  }
}

export function setLocalDirtyMeta(hasUnsyncedDrafts: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      LOCAL_DIRTY_META_KEY,
      JSON.stringify({hasUnsyncedDrafts, updatedAtMs: Date.now()})
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function isTransientError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as {code?: unknown}).code).toLowerCase()
      : '';

  if (
    code.includes('permission-denied') ||
    code.includes('unauthenticated') ||
    code.includes('invalid-argument') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('401') ||
    msg.includes('403')
  ) {
    return false;
  }

  return (
    code.includes('unavailable') ||
    code.includes('deadline-exceeded') ||
    code.includes('resource-exhausted') ||
    code.includes('aborted') ||
    msg.includes('unavailable') ||
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('429') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504')
  );
}

export function normalizeWorkspaceError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as {error?: string; path?: string};
      if (parsed.error) {
        return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // Fallback to raw message
    }
  }
  return raw || 'Operation failed.';
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options?: {
    maxAttempts?: number;
    baseDelayMs?: number;
    isRetryable?: (err: unknown) => boolean;
    onRetry?: (attempt: number, err: unknown) => void;
  }
): Promise<T> {
  const maxAttempts = Math.max(1, Math.min(5, options?.maxAttempts ?? 3));
  const baseDelayMs = Math.max(10, options?.baseDelayMs ?? 250);
  const checkRetryable = options?.isRetryable ?? isTransientError;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !checkRetryable(err)) {
        throw err;
      }
      options?.onRetry?.(attempt, err);
      const delay = baseDelayMs * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}
