import {NetworkContact, Project, TaskItem, TreasuryTransaction, Wallet} from '../types/projectos';
import {
  AnalyticsRecord,
  AutomationExecution,
  AutomationRule,
  Campaign,
  ContentItem,
  ContentVariant,
  MediaAsset,
  PublicationHistoryRecord,
  PublishingChannel,
  PublishingJob,
} from '../types/contentFactory';

export interface WorkspaceDataset {
  projects: Project[];
  tasks: TaskItem[];
  wallets: Wallet[];
  transactions: TreasuryTransaction[];
  contacts: NetworkContact[];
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
}

export interface WorkspaceIntegrityReport {
  orphanTaskIds: string[];
  orphanWalletIds: string[];
  orphanTransactionIds: string[];
  danglingContactLinks: Array<{contactId: string; missingProjectIds: string[]}>;
  orphanContentItemIds: string[];
  orphanVariantIds: string[];
  orphanJobIds: string[];
  orphanRuleIds: string[];
  totalIssues: number;
}

export interface ProjectDeleteCascadePlan {
  projectId: string;
  taskIdsToDelete: string[];
  walletIdsToUnlink: string[];
  contactPatches: Array<{contactId: string; nextProjectIds: string[]}>;
  contentItemIdsToDelete: string[];
  variantIdsToDelete: string[];
  mediaAssetIdsToDelete: string[];
  channelIdsToDelete: string[];
  jobIdsToDelete: string[];
  campaignIdsToDelete: string[];
  ruleIdsToDelete: string[];
  executionIdsToDelete: string[];
  historyIdsToDelete: string[];
  analyticsIdsToDelete: string[];
}

export function auditWorkspaceIntegrity(data: WorkspaceDataset): WorkspaceIntegrityReport {
  const projectIds = new Set(data.projects.map((p) => p.id));
  const walletIds = new Set(data.wallets.map((w) => w.id));
  const contentItemIds = new Set((data.contentItems || []).map((c) => c.id));
  const variantIds = new Set((data.contentVariants || []).map((v) => v.id));
  const channelIds = new Set((data.publishingChannels || []).map((ch) => ch.id));

  const orphanTaskIds = data.tasks
    .filter((t) => !projectIds.has(t.projectId))
    .map((t) => t.id);

  const orphanWalletIds = data.wallets
    .filter((w) => Boolean(w.projectId) && !projectIds.has(w.projectId!))
    .map((w) => w.id);

  const orphanTransactionIds = data.transactions
    .filter((tx) => !walletIds.has(tx.walletId))
    .map((tx) => tx.id);

  const danglingContactLinks: Array<{contactId: string; missingProjectIds: string[]}> = [];
  for (const c of data.contacts) {
    const missing = c.projectIds.filter((pid) => !projectIds.has(pid));
    if (missing.length > 0) {
      danglingContactLinks.push({contactId: c.id, missingProjectIds: missing});
    }
  }

  const orphanContentItemIds = (data.contentItems || [])
    .filter((c) => !projectIds.has(c.projectId))
    .map((c) => c.id);

  const orphanVariantIds = (data.contentVariants || [])
    .filter((v) => !projectIds.has(v.projectId) || !contentItemIds.has(v.contentItemId))
    .map((v) => v.id);

  const orphanJobIds = (data.publishingJobs || [])
    .filter(
      (j) =>
        !projectIds.has(j.projectId) ||
        !variantIds.has(j.variantId) ||
        !channelIds.has(j.channelId)
    )
    .map((j) => j.id);

  const orphanRuleIds = (data.automationRules || [])
    .filter((r) => !projectIds.has(r.projectId))
    .map((r) => r.id);

  const totalIssues =
    orphanTaskIds.length +
    orphanWalletIds.length +
    orphanTransactionIds.length +
    danglingContactLinks.length +
    orphanContentItemIds.length +
    orphanVariantIds.length +
    orphanJobIds.length +
    orphanRuleIds.length;

  return {
    orphanTaskIds,
    orphanWalletIds,
    orphanTransactionIds,
    danglingContactLinks,
    orphanContentItemIds,
    orphanVariantIds,
    orphanJobIds,
    orphanRuleIds,
    totalIssues,
  };
}

export function buildProjectDeleteCascade(
  projectId: string,
  data: WorkspaceDataset
): ProjectDeleteCascadePlan {
  const taskIdsToDelete = data.tasks
    .filter((t) => t.projectId === projectId)
    .map((t) => t.id);

  const walletIdsToUnlink = data.wallets
    .filter((w) => w.projectId === projectId)
    .map((w) => w.id);

  const contactPatches = data.contacts
    .filter((c) => c.projectIds.includes(projectId))
    .map((c) => ({
      contactId: c.id,
      nextProjectIds: c.projectIds.filter((pid) => pid !== projectId),
    }));

  const contentItemIdsToDelete = (data.contentItems || [])
    .filter((c) => c.projectId === projectId)
    .map((c) => c.id);

  const variantIdsToDelete = (data.contentVariants || [])
    .filter((v) => v.projectId === projectId)
    .map((v) => v.id);

  const mediaAssetIdsToDelete = (data.mediaAssets || [])
    .filter((m) => m.projectId === projectId)
    .map((m) => m.id);

  const channelIdsToDelete = (data.publishingChannels || [])
    .filter((ch) => ch.projectId === projectId)
    .map((ch) => ch.id);

  const jobIdsToDelete = (data.publishingJobs || [])
    .filter((j) => j.projectId === projectId)
    .map((j) => j.id);

  const campaignIdsToDelete = (data.campaigns || [])
    .filter((c) => c.projectId === projectId)
    .map((c) => c.id);

  const ruleIdsToDelete = (data.automationRules || [])
    .filter((r) => r.projectId === projectId)
    .map((r) => r.id);

  const executionIdsToDelete = (data.automationExecutions || [])
    .filter((e) => e.projectId === projectId)
    .map((e) => e.id);

  const historyIdsToDelete = (data.publicationHistory || [])
    .filter((h) => h.projectId === projectId)
    .map((h) => h.id);

  const analyticsIdsToDelete = (data.analyticsRecords || [])
    .filter((a) => a.projectId === projectId)
    .map((a) => a.id);

  return {
    projectId,
    taskIdsToDelete,
    walletIdsToUnlink,
    contactPatches,
    contentItemIdsToDelete,
    variantIdsToDelete,
    mediaAssetIdsToDelete,
    channelIdsToDelete,
    jobIdsToDelete,
    campaignIdsToDelete,
    ruleIdsToDelete,
    executionIdsToDelete,
    historyIdsToDelete,
    analyticsIdsToDelete,
  };
}

export function applyProjectCascadeLocally(
  plan: ProjectDeleteCascadePlan,
  data: WorkspaceDataset
): WorkspaceDataset {
  const taskSet = new Set(plan.taskIdsToDelete);
  const walletSet = new Set(plan.walletIdsToUnlink);
  const contactMap = new Map(plan.contactPatches.map((p) => [p.contactId, p.nextProjectIds]));
  const itemSet = new Set(plan.contentItemIdsToDelete);
  const variantSet = new Set(plan.variantIdsToDelete);
  const mediaSet = new Set(plan.mediaAssetIdsToDelete);
  const channelSet = new Set(plan.channelIdsToDelete);
  const jobSet = new Set(plan.jobIdsToDelete);
  const campSet = new Set(plan.campaignIdsToDelete);
  const ruleSet = new Set(plan.ruleIdsToDelete);
  const execSet = new Set(plan.executionIdsToDelete);
  const histSet = new Set(plan.historyIdsToDelete);
  const analyticsSet = new Set(plan.analyticsIdsToDelete);

  return {
    projects: data.projects.filter((p) => p.id !== plan.projectId),
    tasks: data.tasks.filter((t) => !taskSet.has(t.id)),
    wallets: data.wallets.map((w) =>
      walletSet.has(w.id) ? {...w, projectId: undefined} : w
    ),
    transactions: data.transactions.map((tx) =>
      tx.projectId === plan.projectId ? {...tx, projectId: undefined} : tx
    ),
    contacts: data.contacts.map((c) => {
      const nextIds = contactMap.get(c.id);
      return nextIds ? {...c, projectIds: nextIds} : c;
    }),
    campaigns: (data.campaigns || []).filter((c) => !campSet.has(c.id)),
    contentItems: (data.contentItems || []).filter((c) => !itemSet.has(c.id)),
    contentVariants: (data.contentVariants || []).filter((v) => !variantSet.has(v.id)),
    mediaAssets: (data.mediaAssets || []).filter((m) => !mediaSet.has(m.id)),
    publishingChannels: (data.publishingChannels || []).filter((c) => !channelSet.has(c.id)),
    publishingJobs: (data.publishingJobs || []).filter((j) => !jobSet.has(j.id)),
    automationRules: (data.automationRules || []).filter((r) => !ruleSet.has(r.id)),
    automationExecutions: (data.automationExecutions || []).filter((e) => !execSet.has(e.id)),
    publicationHistory: (data.publicationHistory || []).filter((h) => !histSet.has(h.id)),
    analyticsRecords: (data.analyticsRecords || []).filter((a) => !analyticsSet.has(a.id)),
  };
}
