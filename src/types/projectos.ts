export type ProjectStatus = 'Active' | 'In Development' | 'Paused' | 'Background';
export type ProjectVisibility = 'Private' | 'Link Only' | 'Public';
export type MemberRole = 'admin' | 'editor' | 'member' | 'viewer';
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type ContactCategory = 'team' | 'partner' | 'community' | 'service';
export type TransactionType = 'income' | 'expense' | 'transfer';
export type ActivityType =
  | 'project'
  | 'task'
  | 'finance'
  | 'network'
  | 'sync'
  | 'share'
  | 'content';

export type ViewId =
  | 'overview'
  | 'projects'
  | 'projectDetail'
  | 'tasks'
  | 'finance'
  | 'network'
  | 'contentFactory'
  | 'access'
  | 'activity'
  | 'integrations'
  | 'settings';

export interface Project {
  id: string;
  ownerId: string;
  name: string;
  symbol: string;
  type: string;
  desc: string;
  status: ProjectStatus;
  visibility: ProjectVisibility;
  attention: string;
  nextStep: string;
  notes: string;
  coverStart: string;
  coverEnd: string;
  links: string[];
  locations: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
  sharedRole?: MemberRole;
}

export interface ProjectInvite {
  id: string;
  projectId: string;
  projectName: string;
  targetEmail: string;
  role: MemberRole;
  token: string;
  createdBy: string;
  status: 'pending' | 'accepted' | 'revoked';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProjectMember {
  uid: string;
  projectId: string;
  email: string;
  role: MemberRole;
  inviteId?: string;
  joinedAt?: unknown;
}

export interface TaskItem {
  id: string;
  ownerId: string;
  projectId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate: string;
  assignee: string;
  calendarEventId?: string;
  sheetSynced?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Wallet {
  id: string;
  ownerId: string;
  projectId?: string;
  name: string;
  currency: string;
  balance: number;
  monthlyBudget: number;
  accentColor: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TreasuryTransaction {
  id: string;
  ownerId: string;
  walletId: string;
  projectId?: string;
  type: TransactionType;
  amount: number;
  category: string;
  date: string;
  note: string;
  createdAt?: unknown;
}

export interface NetworkContact {
  id: string;
  ownerId: string;
  name: string;
  organization: string;
  category: ContactCategory;
  role: string;
  locationName: string;
  lat: number;
  lng: number;
  email: string;
  phone: string;
  telegram: string;
  url: string;
  notes: string;
  projectIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActivityEvent {
  id: string;
  ownerId: string;
  type: ActivityType;
  title: string;
  detail: string;
  projectId?: string;
  createdAt?: unknown;
}

export interface UserWorkspaceSettings {
  uid: string;
  workspaceName: string;
  roleTitle: string;
  timezone: string;
  theme: 'dark' | 'light';
  autoBackupDrive: boolean;
  deadlineAlertsEnabled: boolean;
  lastDriveBackupAt?: string;
  updatedAt?: unknown;
}

export const FIELD_LIMITS = {
  ID_REGEX: /^[a-zA-Z0-9_-]+$/,
  NAME_MAX: 100,
  TYPE_MAX: 60,
  DESC_MAX: 1000,
  ATTENTION_MAX: 240,
  NEXT_STEP_MAX: 300,
  NOTES_MAX: 10000,
  TASK_TITLE_MAX: 180,
  TASK_DESC_MAX: 1500,
  CONTACT_NAME_MAX: 120,
  MAX_BOUNDED_ARRAY: 10,
} as const;

export const COVER_PALETTES: Array<[string, string]> = [
  ['#463c86', '#172e51'],
  ['#874d42', '#392b46'],
  ['#426d73', '#1c3549'],
  ['#88734a', '#3d4936'],
  ['#8a5472', '#392b4c'],
  ['#4d6b8d', '#202d4b'],
];

export const CATEGORY_META: Record<
  ContactCategory,
  {label: string; short: string; color: string; bgClass: string; textClass: string}
> = {
  team: {
    label: 'Team & Staff',
    short: 'Team',
    color: '#3b82f6',
    bgClass: 'bg-blue-500/15 border-blue-500/40',
    textClass: 'text-blue-400',
  },
  partner: {
    label: 'Partners & Orgs',
    short: 'Partner',
    color: '#a855f7',
    bgClass: 'bg-purple-500/15 border-purple-500/40',
    textClass: 'text-purple-400',
  },
  community: {
    label: 'Contacts & Community',
    short: 'Community',
    color: '#10b981',
    bgClass: 'bg-emerald-500/15 border-emerald-500/40',
    textClass: 'text-emerald-400',
  },
  service: {
    label: 'Services & Suppliers',
    short: 'Service',
    color: '#f97316',
    bgClass: 'bg-orange-500/15 border-orange-500/40',
    textClass: 'text-orange-400',
  },
};

export * from './contentFactory';

