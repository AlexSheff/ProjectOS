import {
  ContactCategory,
  FIELD_LIMITS,
  NetworkContact,
  Project,
  ProjectStatus,
  ProjectVisibility,
  TaskItem,
  TaskPriority,
  TaskStatus,
  TransactionType,
  TreasuryTransaction,
  Wallet,
} from '../types/projectos';
import {normalizeCurrencyCode} from './financeMath';
import {LocalSnapshot} from './syncResilience';

export function makeEntityId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function safeDocId(rawId: unknown, prefix: string): string {
  if (
    typeof rawId === 'string' &&
    rawId.length >= 1 &&
    rawId.length <= 128 &&
    FIELD_LIMITS.ID_REGEX.test(rawId)
  ) {
    return rawId;
  }
  return makeEntityId(prefix);
}

export interface SanitizedRestoreResult {
  projects: Project[];
  wallets: Wallet[];
  tasks: TaskItem[];
  transactions: TreasuryTransaction[];
  contacts: NetworkContact[];
  prunedCounts: {
    tasks: number;
    transactions: number;
    contactLinks: number;
  };
}

export function buildRestoredWorkspaceFromBackup(
  raw: Partial<LocalSnapshot>,
  ownerId: string,
  existingProjects: Project[],
  existingWallets: Wallet[]
): SanitizedRestoreResult {
  const validStatuses: ProjectStatus[] = ['Active', 'In Development', 'Paused', 'Background'];
  const validVisibilities: ProjectVisibility[] = ['Private', 'Link Only', 'Public'];
  const validTaskStatuses: TaskStatus[] = ['todo', 'in_progress', 'review', 'done'];
  const validPriorities: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
  const validCategories: ContactCategory[] = ['team', 'partner', 'community', 'service'];
  const validTxTypes: TransactionType[] = ['income', 'expense', 'transfer'];

  const projectIdRemap = new Map<string, string>();
  const restoredProjects: Project[] = (Array.isArray(raw.projects) ? raw.projects : [])
    .filter((p) => p && typeof p.name === 'string' && p.name.trim().length > 0 && !p.sharedRole)
    .slice(0, 50)
    .map((p) => {
      const newId = safeDocId(p.id, 'proj');
      if (p.id) projectIdRemap.set(p.id, newId);
      return {
        id: newId,
        ownerId,
        name: p.name.trim().slice(0, FIELD_LIMITS.NAME_MAX),
        symbol: (String(p.symbol || '◈').trim() || '◈').slice(0, 4),
        type: String(p.type || 'Project').slice(0, FIELD_LIMITS.TYPE_MAX),
        desc: String(p.desc || '').slice(0, FIELD_LIMITS.DESC_MAX),
        status: validStatuses.includes(p.status) ? p.status : 'Active',
        visibility: validVisibilities.includes(p.visibility) ? p.visibility : 'Private',
        attention: String(p.attention || '').slice(0, FIELD_LIMITS.ATTENTION_MAX),
        nextStep: String(p.nextStep || '').slice(0, FIELD_LIMITS.NEXT_STEP_MAX),
        notes: String(p.notes || '').slice(0, FIELD_LIMITS.NOTES_MAX),
        coverStart: String(p.coverStart || '#463c86').slice(0, 20),
        coverEnd: String(p.coverEnd || '#172e51').slice(0, 20),
        links: (Array.isArray(p.links) ? p.links : [])
          .filter((x): x is string => typeof x === 'string')
          .slice(0, FIELD_LIMITS.MAX_BOUNDED_ARRAY),
        locations: (Array.isArray(p.locations) ? p.locations : [])
          .filter((x): x is string => typeof x === 'string')
          .slice(0, FIELD_LIMITS.MAX_BOUNDED_ARRAY),
      };
    });

  const knownProjectIds = new Set<string>([
    ...existingProjects.map((p) => p.id),
    ...restoredProjects.map((p) => p.id),
  ]);

  const walletIdRemap = new Map<string, string>();
  const restoredWallets: Wallet[] = (Array.isArray(raw.wallets) ? raw.wallets : [])
    .filter((w) => w && typeof w.name === 'string' && w.name.trim().length > 0)
    .slice(0, 50)
    .map((w) => {
      const newId = safeDocId(w.id, 'wal');
      if (w.id) walletIdRemap.set(w.id, newId);
      const rawProj = w.projectId ? projectIdRemap.get(w.projectId) || w.projectId : undefined;
      const validProj = rawProj && knownProjectIds.has(rawProj) ? rawProj.slice(0, 128) : undefined;
      return {
        id: newId,
        ownerId,
        ...(validProj ? {projectId: validProj} : {}),
        name: w.name.trim().slice(0, 100),
        currency: normalizeCurrencyCode(w.currency),
        balance: Number.isFinite(Number(w.balance)) ? Number(w.balance) : 0,
        monthlyBudget: Math.max(
          0,
          Number.isFinite(Number(w.monthlyBudget)) ? Number(w.monthlyBudget) : 0
        ),
        accentColor: String(w.accentColor || '#8b9cff').slice(0, 20),
      };
    });

  const knownWalletIds = new Set<string>([
    ...existingWallets.map((w) => w.id),
    ...restoredWallets.map((w) => w.id),
  ]);

  const rawTaskCandidates = (Array.isArray(raw.tasks) ? raw.tasks : [])
    .filter((t) => t && typeof t.title === 'string' && t.title.trim().length > 0)
    .slice(0, 100)
    .map((t) => {
      const mappedProj = projectIdRemap.get(t.projectId) || t.projectId;
      return {
        id: safeDocId(t.id, 'task'),
        ownerId,
        projectId: mappedProj,
        title: t.title.trim().slice(0, FIELD_LIMITS.TASK_TITLE_MAX),
        description: String(t.description || '').slice(0, FIELD_LIMITS.TASK_DESC_MAX),
        status: validTaskStatuses.includes(t.status) ? t.status : 'todo',
        priority: validPriorities.includes(t.priority) ? t.priority : 'medium',
        dueDate: String(t.dueDate || '').slice(0, 32),
        assignee: String(t.assignee || '').slice(0, 120),
        ...(t.calendarEventId ? {calendarEventId: String(t.calendarEventId).slice(0, 200)} : {}),
        ...(typeof t.sheetSynced === 'boolean' ? {sheetSynced: t.sheetSynced} : {}),
      };
    });
  const restoredTasks = rawTaskCandidates.filter((t) => knownProjectIds.has(t.projectId));

  const rawTxCandidates = (Array.isArray(raw.transactions) ? raw.transactions : [])
    .filter((tx) => tx && Number(tx.amount) > 0 && typeof tx.category === 'string')
    .slice(0, 100)
    .map((tx) => {
      const mappedWallet = walletIdRemap.get(tx.walletId) || tx.walletId;
      const mappedProj = tx.projectId ? projectIdRemap.get(tx.projectId) || tx.projectId : undefined;
      return {
        id: safeDocId(tx.id, 'tx'),
        ownerId,
        walletId: mappedWallet,
        ...(mappedProj && knownProjectIds.has(mappedProj) ? {projectId: mappedProj.slice(0, 128)} : {}),
        type: validTxTypes.includes(tx.type) ? tx.type : 'expense',
        amount: Number(tx.amount),
        category: tx.category.trim().slice(0, 60) || 'General',
        date: String(tx.date || new Date().toISOString().slice(0, 10)).slice(0, 32),
        note: String(tx.note || '').slice(0, 300),
      };
    });
  const restoredTransactions = rawTxCandidates.filter((tx) => knownWalletIds.has(tx.walletId));

  let prunedContactLinks = 0;
  const restoredContacts: NetworkContact[] = (Array.isArray(raw.contacts) ? raw.contacts : [])
    .filter((c) => c && typeof c.name === 'string' && c.name.trim().length > 0)
    .slice(0, 100)
    .map((c) => {
      const mappedIds = (Array.isArray(c.projectIds) ? c.projectIds : [])
        .filter((x): x is string => typeof x === 'string')
        .map((pid) => projectIdRemap.get(pid) || pid);
      const validIds = mappedIds.filter((pid) => knownProjectIds.has(pid));
      prunedContactLinks += mappedIds.length - validIds.length;
      return {
        id: safeDocId(c.id, 'cnt'),
        ownerId,
        name: c.name.trim().slice(0, FIELD_LIMITS.CONTACT_NAME_MAX),
        organization: String(c.organization || '').slice(0, 120),
        category: validCategories.includes(c.category) ? c.category : 'community',
        role: String(c.role || '').slice(0, 100),
        locationName: String(c.locationName || '').slice(0, 120),
        lat: Math.max(-90, Math.min(90, Number(c.lat) || 0)),
        lng: Math.max(-180, Math.min(180, Number(c.lng) || 0)),
        email: String(c.email || '').slice(0, 200),
        phone: String(c.phone || '').slice(0, 40),
        telegram: String(c.telegram || '').slice(0, 64),
        url: String(c.url || '').slice(0, 300),
        notes: String(c.notes || '').slice(0, 1000),
        projectIds: validIds.slice(0, FIELD_LIMITS.MAX_BOUNDED_ARRAY),
      };
    });

  return {
    projects: restoredProjects,
    wallets: restoredWallets,
    tasks: restoredTasks,
    transactions: restoredTransactions,
    contacts: restoredContacts,
    prunedCounts: {
      tasks: rawTaskCandidates.length - restoredTasks.length,
      transactions: rawTxCandidates.length - restoredTransactions.length,
      contactLinks: prunedContactLinks,
    },
  };
}
