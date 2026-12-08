import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {User} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {getDownloadURL, ref, uploadBytes} from 'firebase/storage';
import {CheckSquare, FolderKanban, Globe2, LayoutDashboard, Wallet as WalletIcon} from 'lucide-react';
import {ConfirmModal} from './components/ConfirmModal';
import {ErrorBoundary} from './components/ErrorBoundary';
import {ProjectModal} from './components/ProjectModal';
import {Sidebar} from './components/Sidebar';
import {TopBar} from './components/TopBar';
import {
  STARTER_CONTACTS,
  STARTER_PROJECTS,
  STARTER_TASKS,
  STARTER_WALLETS,
} from './data/starterTemplate';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {
  OperationType,
  db,
  getAccessToken,
  googleSignIn,
  handleFirestoreError,
  initAuth,
  logout,
  storage,
  testFirestoreConnection,
} from './lib/firebase';
import {
  computeIdempotencyKey,
  getPlatformSpec,
  resolveInitialJobStatus,
  toUtcEpochAndIso,
  validateVariantForPlatform,
} from './lib/contentAdapters';
import {evaluateAutomationRule} from './lib/automationEngine';
import {triggerServerPublishingRun} from './lib/contentBackendClient';
import {
  CalendarEventItem,
  DriveBackupFile,
  createProjectOSSpreadsheet,
  deleteDriveBackup,
  downloadDriveBackup,
  listDriveBackups,
  listUpcomingCalendarEvents,
  sendProjectInviteEmail,
  syncTasksWithSheet,
  uploadDriveBackup,
  upsertTaskCalendarEvent,
} from './lib/googleWorkspace';
import {
  exportPortfolioPdf,
  exportProjectDossierPdf,
  exportTreasuryPdf,
} from './lib/pdfExport';
import {
  ActivityEvent,
  ActivityType,
  ContactCategory,
  FIELD_LIMITS,
  MemberRole,
  NetworkContact,
  Project,
  ProjectInvite,
  ProjectStatus,
  ProjectVisibility,
  TaskItem,
  TaskPriority,
  TaskStatus,
  TransactionType,
  TreasuryTransaction,
  UserWorkspaceSettings,
  ViewId,
  Wallet,
} from './types/projectos';
import {
  AIProviderConfig,
  AnalyticsRecord,
  AutomationExecution,
  AutomationRule,
  Campaign,
  ContentItem,
  ContentMediaType,
  ContentPlatform,
  ContentRevision,
  ContentSourceType,
  ContentVariant,
  MediaAsset,
  PublicationHistoryRecord,
  PublishingChannel,
  PublishingJob,
  RecurrenceRule,
} from './types/contentFactory';
import {AccessView} from './views/AccessView';
import {ActivityView} from './views/ActivityView';
import {ContentFactoryView} from './views/ContentFactoryView';
import {FinanceView} from './views/FinanceView';
import {IntegrationsView} from './views/IntegrationsView';
import {NetworkView} from './views/NetworkView';
import {OverviewView} from './views/OverviewView';
import {ProjectDetailView} from './views/ProjectDetailView';
import {ProjectsView} from './views/ProjectsView';
import {SettingsView} from './views/SettingsView';
import {TasksView} from './views/TasksView';

const LOCAL_STORAGE_KEY = 'projectos_local_workspace_v1';

interface LocalSnapshot {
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
}

const DEFAULT_SETTINGS: UserWorkspaceSettings = {
  uid: 'local',
  workspaceName: 'My Workspace',
  roleTitle: 'Workspace Owner',
  timezone: 'UTC',
  theme: 'dark',
  autoBackupDrive: false,
  deadlineAlertsEnabled: true,
};

function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

function safeDocId(rawId: unknown, prefix: string): string {
  if (
    typeof rawId === 'string' &&
    rawId.length >= 1 &&
    rawId.length <= 128 &&
    FIELD_LIMITS.ID_REGEX.test(rawId)
  ) {
    return rawId;
  }
  return makeId(prefix);
}

async function commitWriteOps(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>
): Promise<void> {
  const CHUNK = 400;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const batch = writeBatch(db);
    ops.slice(i, i + CHUNK).forEach((fn) => fn(batch));
    await batch.commit();
  }
}

function loadLocalSnapshot(): LocalSnapshot {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalSnapshot>;
      return {
        projects: parsed.projects || [],
        tasks: parsed.tasks || [],
        wallets: parsed.wallets || [],
        transactions: parsed.transactions || [],
        contacts: parsed.contacts || [],
        activities: parsed.activities || [],
        settings: {...DEFAULT_SETTINGS, ...(parsed.settings || {})},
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
      };
    }
  } catch {
    // Fallback to clean state
  }
  return {
    projects: [],
    tasks: [],
    wallets: [],
    transactions: [],
    contacts: [],
    activities: [],
    settings: DEFAULT_SETTINGS,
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

interface ConfirmDialogState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'primary' | 'danger';
  action: (() => Promise<void>) | null;
}

function WorkspaceShell() {
  const isOnline = useOnlineStatus();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState(false);

  const initialLocal = useMemo(() => loadLocalSnapshot(), []);
  const [projects, setProjects] = useState<Project[]>(initialLocal.projects);
  const [sharedProjects, setSharedProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>(initialLocal.tasks);
  const [wallets, setWallets] = useState<Wallet[]>(initialLocal.wallets);
  const [transactions, setTransactions] = useState<TreasuryTransaction[]>(initialLocal.transactions);
  const [contacts, setContacts] = useState<NetworkContact[]>(initialLocal.contacts);
  const [activities, setActivities] = useState<ActivityEvent[]>(initialLocal.activities);
  const [invites, setInvites] = useState<ProjectInvite[]>([]);
  const [settings, setSettings] = useState<UserWorkspaceSettings>(initialLocal.settings);

  // Content Factory State
  const [campaigns, setCampaigns] = useState<Campaign[]>(initialLocal.campaigns || []);
  const [contentItems, setContentItems] = useState<ContentItem[]>(initialLocal.contentItems || []);
  const [contentVariants, setContentVariants] = useState<ContentVariant[]>(
    initialLocal.contentVariants || []
  );
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>(initialLocal.mediaAssets || []);
  const [publishingChannels, setPublishingChannels] = useState<PublishingChannel[]>(
    initialLocal.publishingChannels || []
  );
  const [publishingJobs, setPublishingJobs] = useState<PublishingJob[]>(
    initialLocal.publishingJobs || []
  );
  const [automationRules, setAutomationRules] = useState<AutomationRule[]>(
    initialLocal.automationRules || []
  );
  const [automationExecutions, setAutomationExecutions] = useState<AutomationExecution[]>(
    initialLocal.automationExecutions || []
  );
  const [publicationHistory, setPublicationHistory] = useState<PublicationHistoryRecord[]>(
    initialLocal.publicationHistory || []
  );
  const [analyticsRecords, setAnalyticsRecords] = useState<AnalyticsRecord[]>(
    initialLocal.analyticsRecords || []
  );
  const [contentRevisions, setContentRevisions] = useState<ContentRevision[]>(
    initialLocal.contentRevisions || []
  );
  const [aiProviderConfig, setAiProviderConfig] = useState<AIProviderConfig | null>(
    initialLocal.aiProviderConfig || null
  );
  const [queuePaused, setQueuePaused] = useState<boolean>(Boolean(initialLocal.queuePaused));

  const [activeView, setActiveView] = useState<ViewId>('overview');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [autoOpenNewTask, setAutoOpenNewTask] = useState(false);

  // Google Workspace transient session state
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [spreadsheetId, setSpreadsheetId] = useState<string>(
    () => localStorage.getItem('projectos_sheet_id') || ''
  );
  const [driveBackups, setDriveBackups] = useState<DriveBackupFile[]>([]);
  const [toastMsg, setToastMsg] = useState('');

  // Invite URL detection
  const [pendingInviteParams, setPendingInviteParams] = useState<{
    inviteId: string;
    token: string;
  } | null>(null);

  const [confirmState, setConfirmState] = useState<ConfirmDialogState>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Confirm',
    tone: 'primary',
    action: null,
  });
  const [confirmBusy, setConfirmBusy] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3200);
  }, []);

  // Theme class sync on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // URL shortcut & invite query parsing
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view') as ViewId | null;
    const actionParam = params.get('action');
    const inviteId = params.get('invite');
    const token = params.get('token');

    if (
      viewParam &&
      ['overview', 'projects', 'tasks', 'contentFactory', 'finance', 'network', 'settings'].includes(
        viewParam
      )
    ) {
      setActiveView(viewParam);
    }
    if (actionParam === 'new-task') {
      setActiveView('tasks');
      setAutoOpenNewTask(true);
    }
    if (inviteId && token) {
      setPendingInviteParams({inviteId, token});
    }
    const cfOauth = params.get('cf_oauth');
    if (cfOauth) {
      setActiveView('contentFactory');
      showToast(
        cfOauth === 'connected'
          ? 'Publishing channel OAuth connected server-side.'
          : `OAuth notice: ${cfOauth}`
      );
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [showToast]);

  // Persist local mode snapshot when not signed in (never stores OAuth tokens or API keys)
  useEffect(() => {
    if (!authReady || user) return;
    const snapshot: LocalSnapshot = {
      projects,
      tasks,
      wallets,
      transactions,
      contacts,
      activities,
      settings,
      campaigns,
      contentItems,
      contentVariants,
      mediaAssets,
      publishingChannels,
      publishingJobs,
      automationRules,
      automationExecutions,
      publicationHistory,
      analyticsRecords,
      contentRevisions,
      aiProviderConfig,
      queuePaused,
    };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
  }, [
    authReady,
    user,
    projects,
    tasks,
    wallets,
    transactions,
    contacts,
    activities,
    settings,
    campaigns,
    contentItems,
    contentVariants,
    mediaAssets,
    publishingChannels,
    publishingJobs,
    automationRules,
    automationExecutions,
    publicationHistory,
    analyticsRecords,
    contentRevisions,
    aiProviderConfig,
    queuePaused,
  ]);

  useEffect(() => {
    localStorage.setItem('projectos_sheet_id', spreadsheetId);
  }, [spreadsheetId]);

  // Auth listener + authenticated Firestore probe
  useEffect(() => {
    const unsub = initAuth((authUser, hasToken) => {
      setUser(authUser);
      setHasWorkspaceToken(hasToken || Boolean(getAccessToken()));
      setAuthReady(true);
      if (authUser) {
        void testFirestoreConnection();
      }
    });
    return unsub;
  }, []);

  // Real-time Firestore listeners when authenticated
  const uid = user?.uid || null;
  useEffect(() => {
    if (!authReady || !uid) return;

    // Load or initialize user workspace settings
    const userRef = doc(db, 'users', uid);
    void getDoc(userRef)
      .then((snap) => {
        if (snap.exists()) {
          setSettings(snap.data() as UserWorkspaceSettings);
        } else {
          const initialSettings: UserWorkspaceSettings = {
            ...DEFAULT_SETTINGS,
            uid,
            workspaceName: `${user?.displayName || 'Personal'} · Workspace`,
          };
          setSettings(initialSettings);
          void setDoc(userRef, {...initialSettings, updatedAt: serverTimestamp()});
        }
      })
      .catch((err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`));

    const unsubs: Array<() => void> = [];

    const qProjects = query(collection(db, 'projects'), where('ownerId', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        qProjects,
        (snap) => {
          setProjects(
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Project, 'id'>)}))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'projects')
      )
    );

    const qShared = query(collection(db, 'users', uid, 'sharedProjects'), limit(30));
    unsubs.push(
      onSnapshot(
        qShared,
        async (snap) => {
          const loaded: Project[] = [];
          for (const refDoc of snap.docs) {
            const refData = refDoc.data() as {projectId: string; role: MemberRole};
            try {
              const pSnap = await getDoc(doc(db, 'projects', refData.projectId));
              if (pSnap.exists()) {
                loaded.push({
                  id: pSnap.id,
                  ...(pSnap.data() as Omit<Project, 'id'>),
                  sharedRole: refData.role,
                });
              }
            } catch {
              // Revoked or inaccessible shared project
            }
          }
          setSharedProjects(loaded);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, `users/${uid}/sharedProjects`)
      )
    );

    const qTasks = query(collection(db, 'tasks'), where('ownerId', '==', uid), limit(100));
    unsubs.push(
      onSnapshot(
        qTasks,
        (snap) => {
          setTasks(snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TaskItem, 'id'>)})));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'tasks')
      )
    );

    const qWallets = query(collection(db, 'wallets'), where('ownerId', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        qWallets,
        (snap) => {
          setWallets(snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Wallet, 'id'>)})));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'wallets')
      )
    );

    const qTx = query(collection(db, 'transactions'), where('ownerId', '==', uid), limit(100));
    unsubs.push(
      onSnapshot(
        qTx,
        (snap) => {
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TreasuryTransaction, 'id'>),
          }));
          rows.sort((a, b) => b.date.localeCompare(a.date));
          setTransactions(rows);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
      )
    );

    const qContacts = query(collection(db, 'contacts'), where('ownerId', '==', uid), limit(100));
    unsubs.push(
      onSnapshot(
        qContacts,
        (snap) => {
          setContacts(
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<NetworkContact, 'id'>)}))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'contacts')
      )
    );

    const qActivity = query(collection(db, 'activity'), where('ownerId', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        qActivity,
        (snap) => {
          setActivities(
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<ActivityEvent, 'id'>)}))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'activity')
      )
    );

    const qInvites = query(collection(db, 'projectInvites'), where('createdBy', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        qInvites,
        (snap) => {
          setInvites(
            snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<ProjectInvite, 'id'>)}))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'projectInvites')
      )
    );

    const cfCollections = [
      {
        name: 'campaigns',
        setter: (docs: Campaign[]) => setCampaigns(docs),
        lim: 50,
      },
      {
        name: 'contentItems',
        setter: (docs: ContentItem[]) => setContentItems(docs),
        lim: 100,
      },
      {
        name: 'contentVariants',
        setter: (docs: ContentVariant[]) => setContentVariants(docs),
        lim: 150,
      },
      {
        name: 'mediaAssets',
        setter: (docs: MediaAsset[]) => setMediaAssets(docs),
        lim: 100,
      },
      {
        name: 'publishingChannels',
        setter: (docs: PublishingChannel[]) => setPublishingChannels(docs),
        lim: 50,
      },
      {
        name: 'publishingJobs',
        setter: (docs: PublishingJob[]) => {
          docs.sort((a, b) => a.scheduledEpochMs - b.scheduledEpochMs);
          setPublishingJobs(docs);
          if (docs.length > 0) setQueuePaused(docs.every((j) => j.queuePaused));
        },
        lim: 150,
      },
      {
        name: 'automationRules',
        setter: (docs: AutomationRule[]) => setAutomationRules(docs),
        lim: 50,
      },
      {
        name: 'automationExecutions',
        setter: (docs: AutomationExecution[]) => {
          docs.sort((a, b) => b.executedAtMs - a.executedAtMs);
          setAutomationExecutions(docs);
        },
        lim: 50,
      },
      {
        name: 'publicationHistory',
        setter: (docs: PublicationHistoryRecord[]) => {
          docs.sort((a, b) => b.recordedAtMs - a.recordedAtMs);
          setPublicationHistory(docs);
        },
        lim: 80,
      },
      {
        name: 'analyticsRecords',
        setter: (docs: AnalyticsRecord[]) => setAnalyticsRecords(docs),
        lim: 80,
      },
    ] as const;

    cfCollections.forEach((cfg) => {
      const qRef = query(collection(db, cfg.name), where('ownerId', '==', uid), limit(cfg.lim));
      unsubs.push(
        onSnapshot(
          qRef,
          (snap) => {
            const rows = snap.docs.map((d) => ({id: d.id, ...d.data()})) as never;
            cfg.setter(rows);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, cfg.name)
        )
      );
    });

    const qAiCfg = query(collection(db, 'aiProviderConfigs'), where('ownerId', '==', uid), limit(5));
    unsubs.push(
      onSnapshot(
        qAiCfg,
        (snap) => {
          const first = snap.docs[0];
          setAiProviderConfig(
            first ? ({id: first.id, ...(first.data() as Omit<AIProviderConfig, 'id'>)}) : null
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'aiProviderConfigs')
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, user?.displayName]);

  const allProjects = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    sharedProjects.forEach((p) => {
      if (!map.has(p.id)) map.set(p.id, p);
    });
    return Array.from(map.values());
  }, [projects, sharedProjects]);

  const dueSoonTasks = useMemo(() => {
    const cutoff = new Date(Date.now() + 72 * 3600_000).toISOString().slice(0, 10);
    return tasks
      .filter((t) => t.status !== 'done' && Boolean(t.dueDate) && t.dueDate <= cutoff)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [tasks]);

  const logActivity = useCallback(
    async (type: ActivityType, title: string, detail: string, projectId?: string) => {
      const id = makeId('act');
      if (!uid) {
        setActivities((prev) => [{id, ownerId: 'local', type, title, detail, projectId}, ...prev].slice(0, 40));
        return;
      }
      try {
        await setDoc(doc(db, 'activity', id), {
          ownerId: uid,
          type,
          title: title.slice(0, 120),
          detail: detail.slice(0, 300),
          ...(projectId ? {projectId} : {}),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `activity/${id}`);
      }
    },
    [uid]
  );

  const handleSignIn = async () => {
    try {
      const res = await googleSignIn(true);
      setHasWorkspaceToken(Boolean(res.accessToken));
      showToast(`Signed in as ${res.user.email}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    }
  };

  const handleAcceptPendingInvite = async () => {
    if (!pendingInviteParams || !uid || !user?.email) return;
    const {inviteId, token} = pendingInviteParams;
    try {
      const invRef = doc(db, 'projectInvites', inviteId);
      const invSnap = await getDoc(invRef);
      if (!invSnap.exists()) {
        showToast('Invite link was not found or has expired.');
        setPendingInviteParams(null);
        return;
      }
      const inv = invSnap.data() as Omit<ProjectInvite, 'id'>;
      if (inv.token !== token || inv.status !== 'pending') {
        showToast('This invite is no longer valid.');
        setPendingInviteParams(null);
        return;
      }

      const batch = writeBatch(db);
      batch.update(invRef, {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'projects', inv.projectId, 'members', uid), {
        uid,
        projectId: inv.projectId,
        email: user.email,
        role: inv.role,
        inviteId,
        joinedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', uid, 'sharedProjects', inv.projectId), {
        projectId: inv.projectId,
        projectName: inv.projectName,
        role: inv.role,
        joinedAt: serverTimestamp(),
      });
      await batch.commit();
      setPendingInviteParams(null);
      window.history.replaceState({}, '', window.location.pathname);
      showToast(`Joined shared project: ${inv.projectName}`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `projectInvites/${inviteId}`);
    }
  };

  // --- CRUD Handlers ---

  const handleSaveProject = async (payload: {
    name: string;
    symbol: string;
    type: string;
    desc: string;
    status: ProjectStatus;
    visibility: ProjectVisibility;
    coverStart: string;
    coverEnd: string;
  }) => {
    if (editingProject) {
      if (!uid) {
        setProjects((prev) =>
          prev.map((p) => (p.id === editingProject.id ? {...p, ...payload} : p))
        );
      } else {
        try {
          await updateDoc(doc(db, 'projects', editingProject.id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `projects/${editingProject.id}`);
        }
      }
      await logActivity('project', payload.name, 'Updated project details', editingProject.id);
      showToast('Project updated');
      return;
    }

    const id = makeId('proj');
    const newProj: Project = {
      id,
      ownerId: uid || 'local',
      ...payload,
      attention: '',
      nextStep: 'Define next verifiable milestone',
      notes: '',
      links: [],
      locations: [],
    };
    if (!uid) {
      setProjects((prev) => [newProj, ...prev]);
    } else {
      try {
        await setDoc(doc(db, 'projects', id), {
          ownerId: uid,
          ...payload,
          attention: '',
          nextStep: 'Define next verifiable milestone',
          notes: '',
          links: [],
          locations: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `projects/${id}`);
      }
    }
    await logActivity('project', payload.name, 'Created project space', id);
    showToast('Project created');
  };

  const handleUpdateProjectFields = async (projectId: string, patch: Partial<Project>) => {
    if (!uid) {
      setProjects((prev) => prev.map((p) => (p.id === projectId ? {...p, ...patch} : p)));
      showToast('Saved locally');
      return;
    }
    try {
      await updateDoc(doc(db, 'projects', projectId), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      showToast('Project updated');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
    }
  };

  const requestDeleteProject = (project: Project) => {
    setConfirmState({
      open: true,
      title: `Delete "${project.name}"?`,
      description:
        'This permanently deletes the project space from your workspace. Linked tasks and contacts remain unless deleted separately.',
      confirmLabel: 'Delete Project',
      tone: 'danger',
      action: async () => {
        if (!uid) {
          setProjects((prev) => prev.filter((p) => p.id !== project.id));
        } else {
          try {
            await deleteDoc(doc(db, 'projects', project.id));
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `projects/${project.id}`);
          }
        }
        setSelectedProjectId(null);
        setActiveView('projects');
        showToast('Project deleted');
      },
    });
  };

  const handleCreateTask = async (payload: {
    projectId: string;
    title: string;
    description: string;
    priority: TaskPriority;
    dueDate: string;
    assignee: string;
  }) => {
    const id = makeId('task');
    const newTask: TaskItem = {
      id,
      ownerId: uid || 'local',
      projectId: payload.projectId,
      title: payload.title,
      description: payload.description,
      status: 'todo',
      priority: payload.priority,
      dueDate: payload.dueDate,
      assignee: payload.assignee,
    };
    if (!uid) {
      setTasks((prev) => [newTask, ...prev]);
    } else {
      try {
        await setDoc(doc(db, 'tasks', id), {
          ownerId: uid,
          projectId: payload.projectId,
          title: payload.title,
          description: payload.description,
          status: 'todo',
          priority: payload.priority,
          dueDate: payload.dueDate,
          assignee: payload.assignee,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `tasks/${id}`);
      }
    }
    await logActivity('task', payload.title, `Task added (${payload.priority})`, payload.projectId);
    showToast('Task added');
  };

  const handleUpdateTask = async (taskId: string, patch: Partial<TaskItem>) => {
    if (!uid) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? {...t, ...patch} : t)));
      return;
    }
    try {
      await updateDoc(doc(db, 'tasks', taskId), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `tasks/${taskId}`);
    }
  };

  const requestDeleteTask = (task: TaskItem) => {
    setConfirmState({
      open: true,
      title: `Delete task "${task.title}"?`,
      description: 'This removes the task from your board and schedule.',
      confirmLabel: 'Delete Task',
      tone: 'danger',
      action: async () => {
        if (!uid) {
          setTasks((prev) => prev.filter((t) => t.id !== task.id));
        } else {
          try {
            await deleteDoc(doc(db, 'tasks', task.id));
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `tasks/${task.id}`);
          }
        }
        showToast('Task deleted');
      },
    });
  };

  const handleCreateWallet = async (payload: {
    name: string;
    projectId?: string;
    currency: string;
    balance: number;
    monthlyBudget: number;
    accentColor: string;
  }) => {
    const id = makeId('wal');
    const wallet: Wallet = {
      id,
      ownerId: uid || 'local',
      ...payload,
    };
    if (!uid) {
      setWallets((prev) => [...prev, wallet]);
    } else {
      try {
        await setDoc(doc(db, 'wallets', id), {
          ownerId: uid,
          ...(payload.projectId ? {projectId: payload.projectId} : {}),
          name: payload.name,
          currency: payload.currency,
          balance: payload.balance,
          monthlyBudget: payload.monthlyBudget,
          accentColor: payload.accentColor,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `wallets/${id}`);
      }
    }
    await logActivity('finance', payload.name, `Created treasury wallet ($${payload.balance})`);
    showToast('Wallet created');
  };

  const handleLogTransaction = async (payload: {
    walletId: string;
    type: TransactionType;
    amount: number;
    category: string;
    date: string;
    note: string;
  }) => {
    const targetWallet = wallets.find((w) => w.id === payload.walletId);
    if (!targetWallet) return;
    const delta = payload.type === 'income' ? payload.amount : -payload.amount;
    const nextBalance = Number((targetWallet.balance + delta).toFixed(2));
    const txId = makeId('tx');

    if (!uid) {
      setWallets((prev) =>
        prev.map((w) => (w.id === targetWallet.id ? {...w, balance: nextBalance} : w))
      );
      setTransactions((prev) => [
        {
          id: txId,
          ownerId: 'local',
          walletId: payload.walletId,
          projectId: targetWallet.projectId,
          type: payload.type,
          amount: payload.amount,
          category: payload.category,
          date: payload.date,
          note: payload.note,
        },
        ...prev,
      ]);
    } else {
      try {
        const batch = writeBatch(db);
        batch.set(doc(db, 'transactions', txId), {
          ownerId: uid,
          walletId: payload.walletId,
          ...(targetWallet.projectId ? {projectId: targetWallet.projectId} : {}),
          type: payload.type,
          amount: payload.amount,
          category: payload.category,
          date: payload.date,
          note: payload.note,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'wallets', targetWallet.id), {
          balance: nextBalance,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
      }
    }

    await logActivity(
      'finance',
      `${targetWallet.name} (${payload.type})`,
      `${payload.type === 'income' ? '+' : '-'}$${payload.amount} · ${payload.category}`
    );
    showToast('Transaction recorded');
  };

  const handleCreateContact = async (
    payload: Omit<NetworkContact, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => {
    const id = makeId('cnt');
    if (!uid) {
      setContacts((prev) => [{id, ownerId: 'local', ...payload}, ...prev]);
    } else {
      try {
        await setDoc(doc(db, 'contacts', id), {
          ownerId: uid,
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `contacts/${id}`);
      }
    }
    await logActivity('network', payload.name, `Added to Network & Locations (${payload.category})`);
    showToast('Contact added to map');
  };

  const handleUpdateContact = async (contactId: string, patch: Partial<NetworkContact>) => {
    if (!uid) {
      setContacts((prev) => prev.map((c) => (c.id === contactId ? {...c, ...patch} : c)));
      showToast('Contact updated');
      return;
    }
    try {
      await updateDoc(doc(db, 'contacts', contactId), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      showToast('Contact updated');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `contacts/${contactId}`);
    }
  };

  const requestDeleteContact = (contact: NetworkContact) => {
    setConfirmState({
      open: true,
      title: `Remove "${contact.name}"?`,
      description: 'This removes the contact from Network & Locations and unlinks it from all projects.',
      confirmLabel: 'Remove Contact',
      tone: 'danger',
      action: async () => {
        if (!uid) {
          setContacts((prev) => prev.filter((c) => c.id !== contact.id));
        } else {
          try {
            await deleteDoc(doc(db, 'contacts', contact.id));
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `contacts/${contact.id}`);
          }
        }
        setSelectedContactId(null);
        showToast('Contact removed');
      },
    });
  };

  const handleIssueInvite = async (
    project: Project,
    targetEmail: string,
    role: MemberRole
  ): Promise<ProjectInvite> => {
    const id = makeId('inv');
    const token = `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    const invite: ProjectInvite = {
      id,
      projectId: project.id,
      projectName: project.name,
      targetEmail,
      role,
      token,
      createdBy: uid || 'local',
      status: 'pending',
    };
    if (!uid) {
      setInvites((prev) => [invite, ...prev]);
      showToast('Sign in with Google to activate live email invites across users.');
      return invite;
    }
    try {
      await setDoc(doc(db, 'projectInvites', id), {
        projectId: invite.projectId,
        projectName: invite.projectName,
        targetEmail: invite.targetEmail,
        role: invite.role,
        token: invite.token,
        createdBy: uid,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logActivity('share', project.name, `Issued ${role} invite to ${targetEmail}`, project.id);
      showToast('Email invite link generated');
      return invite;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `projectInvites/${id}`);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!uid) {
      setInvites((prev) => prev.filter((i) => i.id !== inviteId));
      return;
    }
    try {
      await updateDoc(doc(db, 'projectInvites', inviteId), {
        status: 'revoked',
        updatedAt: serverTimestamp(),
      });
      showToast('Invite revoked');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projectInvites/${inviteId}`);
    }
  };

  // --- Google Workspace Actions (Always Confirmed for Mutations) ---

  const handlePullCalendarEvents = async () => {
    const token = getAccessToken();
    if (!token) {
      showToast('Sign in with Google first to access Calendar.');
      return;
    }
    try {
      const events = await listUpcomingCalendarEvents(token);
      setCalendarEvents(events);
      showToast(`Loaded ${events.length} Google Calendar events`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to fetch Calendar events.');
    }
  };

  const requestPushTaskToCalendar = (task: TaskItem) => {
    const token = getAccessToken();
    if (!token) {
      showToast('Sign in with Google to sync tasks with Google Calendar.');
      return;
    }
    const projName = allProjects.find((p) => p.id === task.projectId)?.name || 'ProjectOS';
    setConfirmState({
      open: true,
      title: task.calendarEventId
        ? `Update Calendar event for "${task.title}"?`
        : `Add "${task.title}" to Google Calendar?`,
      description: `This will ${
        task.calendarEventId ? 'update the existing event' : 'create a new all-day event'
      } on your primary Google Calendar for ${task.dueDate || 'today'}.`,
      confirmLabel: task.calendarEventId ? 'Update Calendar' : 'Create Event',
      tone: 'primary',
      action: async () => {
        const event = await upsertTaskCalendarEvent(token, task, projName);
        await handleUpdateTask(task.id, {calendarEventId: event.id});
        await logActivity('sync', task.title, 'Synced task deadline with Google Calendar', task.projectId);
        showToast('Synced with Google Calendar');
      },
    });
  };

  const requestCreateTasksSheet = () => {
    const token = getAccessToken();
    if (!token) {
      showToast('Sign in with Google first.');
      return;
    }
    setConfirmState({
      open: true,
      title: 'Create Google Sheet for ProjectOS?',
      description: `This will create a new spreadsheet titled "ProjectOS Workspace (${new Date()
        .toISOString()
        .slice(0, 10)})" in your Google Drive with ${tasks.length} tasks and ${
        allProjects.length
      } projects.`,
      confirmLabel: 'Create Google Sheet',
      tone: 'primary',
      action: async () => {
        const res = await createProjectOSSpreadsheet(
          token,
          `ProjectOS Workspace (${new Date().toISOString().slice(0, 10)})`,
          tasks,
          allProjects
        );
        setSpreadsheetId(res.spreadsheetId);
        await logActivity('sync', 'Google Sheets', `Created spreadsheet ${res.spreadsheetId}`);
        showToast('Created and synced Google Sheet');
      },
    });
  };

  const requestSyncTasksToSheet = () => {
    const token = getAccessToken();
    if (!token || !spreadsheetId.trim()) return;
    setConfirmState({
      open: true,
      title: 'Overwrite Google Sheet range with current tasks?',
      description: `This will inspect the target spreadsheet (${spreadsheetId.trim()}) and update rows A1:G${
        tasks.length + 1
      } on its primary sheet tab with your current ProjectOS tasks.`,
      confirmLabel: 'Update Sheet',
      tone: 'primary',
      action: async () => {
        const res = await syncTasksWithSheet(token, spreadsheetId.trim(), tasks, allProjects);
        await logActivity('sync', 'Google Sheets', `Updated "${res.firstSheetTitle}" tab`);
        showToast(`Synced tasks to "${res.firstSheetTitle}"`);
      },
    });
  };

  const requestDriveBackup = () => {
    const token = getAccessToken();
    if (!token) {
      showToast('Sign in with Google first to upload backups to Drive.');
      return;
    }
    const filename = `ProjectOS-Backup-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    setConfirmState({
      open: true,
      title: 'Save Backup to Google Drive?',
      description: `ProjectOS will upload "${filename}" containing ${allProjects.length} projects, ${tasks.length} tasks, ${wallets.length} wallets, and ${contacts.length} contacts into your Drive using app-created file access.`,
      confirmLabel: 'Upload Backup',
      tone: 'primary',
      action: async () => {
        const payload = {
          exportedAt: new Date().toISOString(),
          version: '1.0',
          workspaceName: settings.workspaceName,
          projects: allProjects,
          tasks,
          wallets,
          transactions,
          contacts,
        };
        const file = await uploadDriveBackup(token, payload, filename);
        setDriveBackups((prev) => [file, ...prev]);
        const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
        await handleSaveSettings({lastDriveBackupAt: stamp});
        await logActivity('sync', 'Google Drive Backup', `Uploaded ${file.name}`);
        showToast('Backup saved to Google Drive');
      },
    });
  };

  const handleRefreshDriveBackups = async () => {
    const token = getAccessToken();
    if (!token) return;
    try {
      const files = await listDriveBackups(token);
      setDriveBackups(files);
      showToast(`Found ${files.length} Drive backup(s)`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to list Drive backups.');
    }
  };

  const requestRestoreDriveBackup = (file: DriveBackupFile) => {
    const token = getAccessToken();
    if (!token) return;
    setConfirmState({
      open: true,
      title: `Restore from "${file.name}"?`,
      description:
        'This imports projects, tasks, wallets, and contacts from the selected Google Drive backup into your workspace.',
      confirmLabel: 'Restore Backup',
      tone: 'primary',
      action: async () => {
        const raw = (await downloadDriveBackup(token, file.id)) as Partial<LocalSnapshot>;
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
              ownerId: uid || 'local',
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

        const walletIdRemap = new Map<string, string>();
        const restoredWallets: Wallet[] = (Array.isArray(raw.wallets) ? raw.wallets : [])
          .filter((w) => w && typeof w.name === 'string' && w.name.trim().length > 0)
          .slice(0, 50)
          .map((w) => {
            const newId = safeDocId(w.id, 'wal');
            if (w.id) walletIdRemap.set(w.id, newId);
            const mappedProjectId = w.projectId ? projectIdRemap.get(w.projectId) || w.projectId : undefined;
            return {
              id: newId,
              ownerId: uid || 'local',
              ...(mappedProjectId ? {projectId: mappedProjectId.slice(0, 128)} : {}),
              name: w.name.trim().slice(0, 100),
              currency: String(w.currency || 'USD').slice(0, 10) || 'USD',
              balance: Number.isFinite(Number(w.balance)) ? Number(w.balance) : 0,
              monthlyBudget: Math.max(0, Number.isFinite(Number(w.monthlyBudget)) ? Number(w.monthlyBudget) : 0),
              accentColor: String(w.accentColor || '#8b9cff').slice(0, 20),
            };
          });

        const knownProjectIds = new Set<string>([
          ...projects.map((p) => p.id),
          ...restoredProjects.map((p) => p.id),
        ]);
        const knownWalletIds = new Set<string>([
          ...wallets.map((w) => w.id),
          ...restoredWallets.map((w) => w.id),
        ]);

        const restoredTasks: TaskItem[] = (Array.isArray(raw.tasks) ? raw.tasks : [])
          .filter((t) => t && typeof t.title === 'string' && t.title.trim().length > 0)
          .slice(0, 100)
          .map((t) => {
            const mappedProj = projectIdRemap.get(t.projectId) || t.projectId;
            return {
              id: safeDocId(t.id, 'task'),
              ownerId: uid || 'local',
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
          })
          .filter((t) => knownProjectIds.has(t.projectId));

        const restoredTransactions: TreasuryTransaction[] = (
          Array.isArray(raw.transactions) ? raw.transactions : []
        )
          .filter((tx) => tx && Number(tx.amount) > 0 && typeof tx.category === 'string')
          .slice(0, 100)
          .map((tx) => {
            const mappedWallet = walletIdRemap.get(tx.walletId) || tx.walletId;
            const mappedProj = tx.projectId ? projectIdRemap.get(tx.projectId) || tx.projectId : undefined;
            return {
              id: safeDocId(tx.id, 'tx'),
              ownerId: uid || 'local',
              walletId: mappedWallet,
              ...(mappedProj ? {projectId: mappedProj.slice(0, 128)} : {}),
              type: validTxTypes.includes(tx.type) ? tx.type : 'expense',
              amount: Number(tx.amount),
              category: tx.category.trim().slice(0, 60) || 'General',
              date: String(tx.date || new Date().toISOString().slice(0, 10)).slice(0, 32),
              note: String(tx.note || '').slice(0, 300),
            };
          })
          .filter((tx) => knownWalletIds.has(tx.walletId));

        const restoredContacts: NetworkContact[] = (Array.isArray(raw.contacts) ? raw.contacts : [])
          .filter((c) => c && typeof c.name === 'string' && c.name.trim().length > 0)
          .slice(0, 100)
          .map((c) => ({
            id: safeDocId(c.id, 'cnt'),
            ownerId: uid || 'local',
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
            projectIds: (Array.isArray(c.projectIds) ? c.projectIds : [])
              .filter((x): x is string => typeof x === 'string')
              .map((pid) => projectIdRemap.get(pid) || pid)
              .slice(0, FIELD_LIMITS.MAX_BOUNDED_ARRAY),
          }));

        if (uid) {
          // Commit parent entities (projects & wallets) before child entities (tasks & transactions)
          // so Firestore referential integrity rules (isProjectOwner / wallet exists) succeed.
          const parentOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          restoredProjects.forEach(({id, ...pData}) => {
            parentOps.push((batch) =>
              batch.set(doc(db, 'projects', id), {
                ...pData,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          });
          restoredWallets.forEach(({id, ...wData}) => {
            parentOps.push((batch) =>
              batch.set(doc(db, 'wallets', id), {
                ...wData,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          });
          await commitWriteOps(parentOps);

          const childOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          restoredTasks.forEach(({id, ...tData}) => {
            childOps.push((batch) =>
              batch.set(doc(db, 'tasks', id), {
                ...tData,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          });
          restoredTransactions.forEach(({id, ...txData}) => {
            childOps.push((batch) =>
              batch.set(doc(db, 'transactions', id), {
                ...txData,
                createdAt: serverTimestamp(),
              })
            );
          });
          restoredContacts.forEach(({id, ...cData}) => {
            childOps.push((batch) =>
              batch.set(doc(db, 'contacts', id), {
                ...cData,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
            );
          });
          await commitWriteOps(childOps);
          await logActivity('sync', 'Google Drive Restore', `Restored workspace from ${file.name}`);
        } else {
          if (raw.projects) setProjects(restoredProjects);
          if (raw.tasks) setTasks(restoredTasks);
          if (raw.wallets) setWallets(restoredWallets);
          if (raw.transactions) setTransactions(restoredTransactions);
          if (raw.contacts) setContacts(restoredContacts);
        }
        showToast('Workspace restored from Google Drive backup');
      },
    });
  };

  const requestDeleteDriveBackup = (file: DriveBackupFile) => {
    const token = getAccessToken();
    if (!token) return;
    setConfirmState({
      open: true,
      title: `Delete "${file.name}" from Google Drive?`,
      description: 'This permanently deletes the backup file from your Google Drive.',
      confirmLabel: 'Delete File',
      tone: 'danger',
      action: async () => {
        await deleteDriveBackup(token, file.id);
        setDriveBackups((prev) => prev.filter((f) => f.id !== file.id));
        showToast('Drive backup deleted');
      },
    });
  };

  const requestSendInviteViaGmail = (invite: ProjectInvite, inviteUrl: string) => {
    const token = getAccessToken();
    if (!token || !user?.email) {
      showToast('Sign in with Google first to send invites via Gmail.');
      return;
    }
    setConfirmState({
      open: true,
      title: `Send invite email to ${invite.targetEmail}?`,
      description: `This will send an email from ${user.email} via Gmail containing the ${invite.role} access link for "${invite.projectName}".`,
      confirmLabel: 'Send Email',
      tone: 'primary',
      action: async () => {
        await sendProjectInviteEmail(token, {
          toEmail: invite.targetEmail,
          projectName: invite.projectName,
          role: invite.role,
          inviteUrl,
          senderEmail: user.email!,
        });
        await logActivity('share', invite.projectName, `Sent invite email to ${invite.targetEmail}`);
        showToast(`Invite sent to ${invite.targetEmail}`);
      },
    });
  };

  const handleSaveSettings = async (patch: Partial<UserWorkspaceSettings>) => {
    const next = {...settings, ...patch};
    setSettings(next);
    if (!uid) {
      showToast('Settings saved locally');
      return;
    }
    try {
      await setDoc(
        doc(db, 'users', uid),
        {
          ...next,
          uid,
          updatedAt: serverTimestamp(),
        },
        {merge: true}
      );
      showToast('Settings saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  };

  const handleLoadStarterTemplate = async () => {
    const idMap = new Map<string, string>();
    const createdProjects: Project[] = STARTER_PROJECTS.map((sp) => {
      const realId = makeId('proj');
      idMap.set(sp.key, realId);
      return {
        id: realId,
        ownerId: uid || 'local',
        name: sp.name,
        symbol: sp.symbol,
        type: sp.type,
        desc: sp.desc,
        status: sp.status,
        visibility: sp.visibility,
        attention: sp.attention,
        nextStep: sp.nextStep,
        notes: '',
        coverStart: sp.coverStart,
        coverEnd: sp.coverEnd,
        links: sp.links,
        locations: sp.locations,
      };
    });

    const createdWallets: Wallet[] = STARTER_WALLETS.map((sw) => ({
      id: makeId('wal'),
      ownerId: uid || 'local',
      ...(sw.projectKey ? {projectId: idMap.get(sw.projectKey)} : {}),
      name: sw.name,
      currency: sw.currency,
      balance: sw.balance,
      monthlyBudget: sw.monthlyBudget,
      accentColor: sw.accentColor,
    }));

    const createdTasks: TaskItem[] = STARTER_TASKS.map((st) => {
      const d = new Date(Date.now() + st.daysOffset * 86400_000).toISOString().slice(0, 10);
      return {
        id: makeId('task'),
        ownerId: uid || 'local',
        projectId: idMap.get(st.projectKey) || createdProjects[0].id,
        title: st.title,
        description: st.description,
        status: st.status,
        priority: st.priority,
        dueDate: d,
        assignee: st.assignee,
      };
    });

    const createdContacts: NetworkContact[] = STARTER_CONTACTS.map((sc) => ({
      id: makeId('cnt'),
      ownerId: uid || 'local',
      name: sc.name,
      organization: sc.organization,
      category: sc.category,
      role: sc.role,
      locationName: sc.locationName,
      lat: sc.lat,
      lng: sc.lng,
      email: sc.email,
      phone: sc.phone,
      telegram: sc.telegram,
      url: sc.url,
      notes: sc.notes,
      projectIds: sc.projectKeys.map((k) => idMap.get(k)).filter(Boolean) as string[],
    }));

    if (!uid) {
      setProjects((prev) => [...createdProjects, ...prev]);
      setWallets((prev) => [...createdWallets, ...prev]);
      setTasks((prev) => [...createdTasks, ...prev]);
      setContacts((prev) => [...createdContacts, ...prev]);
      showToast('Starter portfolio template loaded locally');
      return;
    }

    try {
      const parentBatch = writeBatch(db);
      createdProjects.forEach(({id, ...pData}) => {
        parentBatch.set(doc(db, 'projects', id), {
          ...pData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      createdWallets.forEach(({id, ...wData}) => {
        parentBatch.set(doc(db, 'wallets', id), {
          ...wData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await parentBatch.commit();

      const childBatch = writeBatch(db);
      createdTasks.forEach(({id, ...tData}) => {
        childBatch.set(doc(db, 'tasks', id), {
          ...tData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      createdContacts.forEach(({id, ...cData}) => {
        childBatch.set(doc(db, 'contacts', id), {
          ...cData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await childBatch.commit();
      await logActivity('project', 'Starter Template', 'Imported sample portfolio projects, wallets, tasks, and contacts');
      showToast('Starter portfolio template imported to Firestore');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'starter-template-batch');
    }
  };

  const handleEnableNotifications = async () => {
    if (!('Notification' in window)) {
      showToast('Browser notifications are not supported on this device.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      await handleSaveSettings({deadlineAlertsEnabled: true});
      const firstDue = dueSoonTasks[0];
      new Notification('ProjectOS Deadline Alerts Active', {
        body: firstDue
          ? `Next due: "${firstDue.title}" on ${firstDue.dueDate}`
          : 'You will be notified of upcoming project deadlines.',
      });
      showToast('Deadline notifications enabled');
    } else {
      showToast('Notification permission denied by browser');
    }
  };

  // --- Content Factory Handlers ---

  const recordPublicationEvent = async (
    entry: Omit<PublicationHistoryRecord, 'id' | 'ownerId' | 'schemaVersion'>
  ) => {
    const id = makeId('phist');
    const full: PublicationHistoryRecord = {
      id,
      ownerId: uid || 'local',
      ...entry,
      schemaVersion: 1,
    };
    if (!uid) {
      setPublicationHistory((prev) => [full, ...prev].slice(0, 80));
      return;
    }
    try {
      const {id: _id, ...payload} = full;
      await setDoc(doc(db, 'publicationHistory', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `publicationHistory/${id}`);
    }
  };

  const handleCreateContentItem = async (payload: {
    projectId: string;
    campaignId?: string;
    title: string;
    body: string;
    contentType: ContentSourceType;
    topic: string;
    tags: string[];
    isTemplate: boolean;
  }): Promise<string> => {
    const id = makeId('citem');
    const item: ContentItem = {
      id,
      ownerId: uid || 'local',
      projectId: payload.projectId,
      ...(payload.campaignId ? {campaignId: payload.campaignId} : {}),
      title: payload.title.slice(0, 180),
      body: payload.body.slice(0, 20000),
      contentType: payload.contentType,
      topic: payload.topic.slice(0, 100),
      tags: payload.tags.slice(0, 10),
      hashtags: [],
      mentions: [],
      ctaText: '',
      ctaUrl: '',
      mediaAssetIds: [],
      isTemplate: payload.isTemplate,
      archived: false,
      revision: 1,
      schemaVersion: 1,
    };
    if (!uid) {
      setContentItems((prev) => [item, ...prev]);
    } else {
      try {
        const {id: _id, ...docData} = item;
        await setDoc(doc(db, 'contentItems', id), {
          ...docData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `contentItems/${id}`);
      }
    }
    await logActivity('content', item.title, 'Created source content item', item.projectId);
    showToast('Source content created');
    return id;
  };

  const handleSaveSourceItem = async (item: ContentItem, revisionNote: string) => {
    const revId = makeId('crev');
    const revDoc: ContentRevision = {
      id: revId,
      ownerId: uid || 'local',
      contentItemId: item.id,
      revision: item.revision,
      title: item.title.slice(0, 180),
      body: item.body.slice(0, 20000),
      note: revisionNote.slice(0, 300),
      schemaVersion: 1,
    };
    if (!uid) {
      setContentItems((prev) => prev.map((x) => (x.id === item.id ? item : x)));
      setContentRevisions((prev) => [revDoc, ...prev]);
    } else {
      try {
        await updateDoc(doc(db, 'contentItems', item.id), {
          projectId: item.projectId,
          ...(item.campaignId ? {campaignId: item.campaignId} : {}),
          title: item.title.slice(0, 180),
          body: item.body.slice(0, 20000),
          contentType: item.contentType,
          topic: item.topic.slice(0, 100),
          tags: item.tags.slice(0, 10),
          hashtags: item.hashtags.slice(0, 10),
          mentions: item.mentions.slice(0, 10),
          ctaText: item.ctaText.slice(0, 80),
          ctaUrl: item.ctaUrl.slice(0, 500),
          mediaAssetIds: item.mediaAssetIds.slice(0, 10),
          isTemplate: item.isTemplate,
          archived: item.archived,
          ...(item.expiresAtIso ? {expiresAtIso: item.expiresAtIso} : {}),
          revision: item.revision,
          updatedAt: serverTimestamp(),
        });
        const {id: _id, ...revPayload} = revDoc;
        await setDoc(doc(db, 'contentItems', item.id, 'revisions', revId), {
          ...revPayload,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `contentItems/${item.id}`);
      }
    }
    showToast(`Saved revision ${item.revision}`);
  };

  const handleDuplicateItem = async (item: ContentItem, asDraftFromTemplate = false) => {
    const newId = await handleCreateContentItem({
      projectId: item.projectId,
      campaignId: item.campaignId,
      title: asDraftFromTemplate ? item.title : `${item.title} (Copy)`,
      body: item.body,
      contentType: item.contentType,
      topic: item.topic,
      tags: item.tags,
      isTemplate: false,
    });
    if (newId) {
      showToast(asDraftFromTemplate ? 'Created draft from template' : 'Duplicated content item');
    }
  };

  const handleToggleArchiveItem = async (item: ContentItem) => {
    const nextArchived = !item.archived;
    if (!uid) {
      setContentItems((prev) =>
        prev.map((x) => (x.id === item.id ? {...x, archived: nextArchived} : x))
      );
    } else {
      try {
        await updateDoc(doc(db, 'contentItems', item.id), {
          archived: nextArchived,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `contentItems/${item.id}`);
      }
    }
    showToast(nextArchived ? 'Content archived' : 'Content restored');
  };

  const handleLoadRevisions = async (itemId: string) => {
    if (!uid) return;
    try {
      const snap = await getDocs(
        query(collection(db, 'contentItems', itemId, 'revisions'), limit(20))
      );
      const rows = snap.docs
        .map((d) => ({id: d.id, ...(d.data() as Omit<ContentRevision, 'id'>)}))
        .sort((a, b) => b.revision - a.revision);
      setContentRevisions((prev) => [
        ...rows,
        ...prev.filter((r) => r.contentItemId !== itemId),
      ]);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `contentItems/${itemId}/revisions`);
    }
  };

  const handleCreateCampaign = async (payload: {
    projectId: string;
    name: string;
    objective: string;
    startDate: string;
    endDate: string;
  }) => {
    const id = makeId('camp');
    const camp: Campaign = {
      id,
      ownerId: uid || 'local',
      projectId: payload.projectId,
      name: payload.name.slice(0, 120),
      objective: payload.objective.slice(0, 400),
      status: 'active',
      startDate: payload.startDate,
      endDate: payload.endDate,
      targetChannels: [],
      schemaVersion: 1,
    };
    if (!uid) {
      setCampaigns((prev) => [camp, ...prev]);
    } else {
      try {
        const {id: _id, ...data} = camp;
        await setDoc(doc(db, 'campaigns', id), {
          ...data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `campaigns/${id}`);
      }
    }
    showToast('Campaign created');
  };

  const handleSaveVariant = async (variant: ContentVariant) => {
    const validId = safeDocId(variant.id, 'var');
    const cleanVariant: ContentVariant = {
      ...variant,
      id: validId,
      ownerId: uid || 'local',
      title: variant.title.slice(0, 180),
      body: variant.body.slice(0, 20000),
      hashtags: variant.hashtags.slice(0, 10),
      mentions: variant.mentions.slice(0, 10),
      ctaText: variant.ctaText.slice(0, 80),
      ctaUrl: variant.ctaUrl.slice(0, 500),
      mediaAssetIds: variant.mediaAssetIds.slice(0, 10),
      validationErrors: variant.validationErrors.slice(0, 10),
      schemaVersion: 1,
    };
    if (!uid) {
      setContentVariants((prev) => {
        const exists = prev.some((v) => v.id === validId);
        return exists
          ? prev.map((v) => (v.id === validId ? cleanVariant : v))
          : [cleanVariant, ...prev];
      });
    } else {
      try {
        const {id: _id, createdAt: _c, updatedAt: _u, ...payload} = cleanVariant;
        const exists = contentVariants.some((v) => v.id === validId);
        if (exists) {
          await updateDoc(doc(db, 'contentVariants', validId), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'contentVariants', validId), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `contentVariants/${validId}`);
      }
    }
    showToast(`Saved ${getPlatformSpec(variant.platform).shortLabel} variant (${variant.workflowStatus})`);
  };

  const handleUploadMediaFile = async (
    file: File,
    projectId: string,
    contentItemId?: string
  ): Promise<MediaAsset> => {
    if (!uid) {
      throw new Error('Sign in with Google to upload media assets into Firebase Storage.');
    }
    const id = makeId('med');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    const storagePath = `users/${uid}/content-media/${id}_${safeName}`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, {contentType: file.type || 'application/octet-stream'});
    const downloadUrl = await getDownloadURL(storageRef);

    const mediaType: ContentMediaType = file.type.startsWith('video/')
      ? 'video'
      : file.type.startsWith('audio/')
      ? 'audio'
      : file.type.startsWith('image/')
      ? 'image'
      : 'document';

    const asset: MediaAsset = {
      id,
      ownerId: uid,
      projectId,
      ...(contentItemId ? {contentItemId} : {}),
      name: safeName,
      mediaType,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      storagePath,
      downloadUrl,
      altText: safeName,
      schemaVersion: 1,
    };
    const {id: _id, ...payload} = asset;
    await setDoc(doc(db, 'mediaAssets', id), {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    showToast('Media uploaded to Firebase Storage');
    return asset;
  };

  const handleAddMediaUrl = async (payload: {
    projectId: string;
    contentItemId?: string;
    name: string;
    mediaType: ContentMediaType;
    sourceUrl: string;
    altText: string;
  }): Promise<MediaAsset> => {
    if (!/^https:\/\//i.test(payload.sourceUrl.trim())) {
      throw new Error('External media URL must use https://.');
    }
    const id = makeId('med');
    const asset: MediaAsset = {
      id,
      ownerId: uid || 'local',
      projectId: payload.projectId,
      ...(payload.contentItemId ? {contentItemId: payload.contentItemId} : {}),
      name: payload.name.slice(0, 160),
      mediaType: payload.mediaType,
      mimeType: `${payload.mediaType}/*`,
      sizeBytes: 0,
      sourceUrl: payload.sourceUrl.trim().slice(0, 1000),
      altText: payload.altText.slice(0, 300),
      schemaVersion: 1,
    };
    if (!uid) {
      setMediaAssets((prev) => [asset, ...prev]);
    } else {
      const {id: _id, ...docData} = asset;
      await setDoc(doc(db, 'mediaAssets', id), {
        ...docData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    showToast('Media URL attached');
    return asset;
  };

  const handleEnqueuePublishingJob = async (payload: {
    variant: ContentVariant;
    channel: PublishingChannel;
    scheduledAtIso: string;
    scheduledEpochMs: number;
    timezone: string;
    recurrenceRule: RecurrenceRule;
  }) => {
    const check = validateVariantForPlatform(payload.variant, mediaAssets, payload.channel);
    if (check.errors.length > 0) {
      showToast(check.errors[0]);
      return;
    }
    await handleSaveVariant(payload.variant);
    const epochInt = Math.floor(payload.scheduledEpochMs);
    const idempotencyKey = computeIdempotencyKey(payload.variant.id, payload.channel.id, epochInt);
    if (publishingJobs.some((j) => j.idempotencyKey === idempotencyKey)) {
      showToast('Duplicate schedule prevented (idempotency guard).');
      return;
    }
    const activeQueuedCount = publishingJobs.filter((j) =>
      ['DRAFT', 'REVIEW', 'APPROVED', 'SCHEDULED', 'PROCESSING', 'RETRY'].includes(j.status)
    ).length;
    if (activeQueuedCount >= 250) {
      showToast('Active queue cap reached (250 jobs). Archive or publish queued jobs first.');
      return;
    }

    const status = resolveInitialJobStatus(
      payload.channel.platform,
      payload.channel,
      payload.variant.workflowStatus,
      epochInt
    );
    const id = makeId('pjob');
    const job: PublishingJob = {
      id,
      ownerId: uid || 'local',
      projectId: payload.variant.projectId,
      contentItemId: payload.variant.contentItemId,
      variantId: payload.variant.id,
      channelId: payload.channel.id,
      platform: payload.channel.platform,
      status,
      scheduledAtIso: payload.scheduledAtIso,
      timezone: payload.timezone,
      scheduledEpochMs: epochInt,
      idempotencyKey,
      retryCount: 0,
      maxRetries: 3,
      recurrenceRule: payload.recurrenceRule,
      queuePaused,
      ...(status === 'REQUIRES_MANUAL_ACTION'
        ? {
            manualInstructions:
              getPlatformSpec(payload.channel.platform).manualInstructions ||
              'Manual publishing confirmation required.',
          }
        : {}),
      schemaVersion: 1,
    };

    if (!uid) {
      setPublishingJobs((prev) =>
        [...prev, job].sort((a, b) => a.scheduledEpochMs - b.scheduledEpochMs)
      );
    } else {
      try {
        const {id: _id, ...docData} = job;
        await setDoc(doc(db, 'publishingJobs', id), {
          ...docData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `publishingJobs/${id}`);
      }
    }
    await recordPublicationEvent({
      projectId: job.projectId,
      jobId: job.id,
      contentItemId: job.contentItemId,
      variantId: job.variantId,
      channelId: job.channelId,
      platform: job.platform,
      action: 'queued',
      detail: `Queued as ${job.status} for ${job.scheduledAtIso}`,
      recordedAtMs: Date.now(),
    });
    showToast(`Queued job (${job.status})`);
  };

  const handleRescheduleJob = async (
    job: PublishingJob,
    newEpochMs: number,
    newIso: string,
    tz: string
  ) => {
    const epochInt = Math.floor(newEpochMs);
    if (!uid) {
      setPublishingJobs((prev) =>
        prev.map((j) =>
          j.id === job.id
            ? {...j, scheduledEpochMs: epochInt, scheduledAtIso: newIso, timezone: tz}
            : j
        )
      );
    } else {
      try {
        await updateDoc(doc(db, 'publishingJobs', job.id), {
          scheduledEpochMs: epochInt,
          scheduledAtIso: newIso,
          timezone: tz,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `publishingJobs/${job.id}`);
      }
    }
    showToast(`Rescheduled to ${newIso.slice(0, 16).replace('T', ' ')}`);
  };

  const handleBulkSchedule = async (payload: {
    variantIds: string[];
    channelId: string;
    startDateTime: string;
    intervalHours: number;
    timezone: string;
    recurrenceRule: RecurrenceRule;
  }) => {
    const channel = publishingChannels.find((c) => c.id === payload.channelId);
    if (!channel) return;
    const base = toUtcEpochAndIso(payload.startDateTime, payload.timezone);
    let scheduledCount = 0;
    for (let idx = 0; idx < payload.variantIds.length; idx++) {
      const variant = contentVariants.find((v) => v.id === payload.variantIds[idx]);
      if (!variant) continue;
      const slotMs = base.epochMs + idx * Math.max(1, payload.intervalHours) * 3600_000;
      await handleEnqueuePublishingJob({
        variant,
        channel,
        scheduledAtIso: new Date(slotMs).toISOString(),
        scheduledEpochMs: slotMs,
        timezone: payload.timezone,
        recurrenceRule: payload.recurrenceRule,
      });
      scheduledCount++;
    }
    showToast(`Bulk scheduled ${scheduledCount} item(s)`);
  };

  const handleUpdateJobStatus = async (
    job: PublishingJob,
    status: PublishingJob['status'],
    externalUrl?: string
  ) => {
    if (!uid) {
      setPublishingJobs((prev) =>
        prev.map((j) =>
          j.id === job.id
            ? {
                ...j,
                status,
                ...(externalUrl ? {externalUrl} : {}),
                ...(status === 'RETRY' ? {retryCount: j.retryCount + 1} : {}),
              }
            : j
        )
      );
    } else {
      try {
        await updateDoc(doc(db, 'publishingJobs', job.id), {
          status,
          ...(externalUrl ? {externalUrl: externalUrl.slice(0, 500)} : {}),
          ...(status === 'RETRY' ? {retryCount: job.retryCount + 1} : {}),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `publishingJobs/${job.id}`);
      }
    }
    await recordPublicationEvent({
      projectId: job.projectId,
      jobId: job.id,
      contentItemId: job.contentItemId,
      variantId: job.variantId,
      channelId: job.channelId,
      platform: job.platform,
      action:
        status === 'PUBLISHED'
          ? 'manual_completed'
          : status === 'RETRY'
          ? 'retried'
          : 'cancelled',
      ...(externalUrl ? {externalUrl} : {}),
      detail: `Status updated to ${status}`,
      recordedAtMs: Date.now(),
    });
    showToast(`Job marked ${status}`);
  };

  const handleToggleQueuePaused = async () => {
    const next = !queuePaused;
    setQueuePaused(next);
    if (uid && publishingJobs.length > 0) {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = publishingJobs
        .filter((j) => ['SCHEDULED', 'APPROVED', 'RETRY'].includes(j.status))
        .slice(0, 100)
        .map((j) => (batch) =>
          batch.update(doc(db, 'publishingJobs', j.id), {
            queuePaused: next,
            updatedAt: serverTimestamp(),
          })
        );
      if (ops.length > 0) await commitWriteOps(ops);
    } else {
      setPublishingJobs((prev) => prev.map((j) => ({...j, queuePaused: next})));
    }
    showToast(next ? 'Publishing queue paused' : 'Publishing queue resumed');
  };

  const handleDispatchDueJobs = async (jobId?: string) => {
    const res = await triggerServerPublishingRun(jobId);
    showToast(`Dispatched ${res.processed} job(s) via Cloud Functions`);
  };

  const handleCreateChannel = async (payload: {
    projectId: string;
    platform: ContentPlatform;
    displayName: string;
    accountHandle: string;
    externalAccountId: string;
  }): Promise<PublishingChannel> => {
    const spec = getPlatformSpec(payload.platform);
    const id = makeId('chan');
    const channel: PublishingChannel = {
      id,
      ownerId: uid || 'local',
      projectId: payload.projectId,
      platform: payload.platform,
      displayName: payload.displayName.slice(0, 120),
      accountHandle: payload.accountHandle.slice(0, 120),
      externalAccountId: payload.externalAccountId.slice(0, 160),
      status: payload.platform === 'facebook_group' ? 'manual_only' : 'disconnected',
      oauthScopes: spec.oauthScopes.slice(0, 10),
      capabilities: spec.capabilities,
      enabled: true,
      schemaVersion: 1,
    };
    if (!uid) {
      setPublishingChannels((prev) => [channel, ...prev]);
    } else {
      try {
        const {id: _id, ...docData} = channel;
        await setDoc(doc(db, 'publishingChannels', id), {
          ...docData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `publishingChannels/${id}`);
      }
    }
    showToast(`Added ${spec.label} channel`);
    return channel;
  };

  const handleUpdateChannel = async (channelId: string, patch: Partial<PublishingChannel>) => {
    if (!uid) {
      setPublishingChannels((prev) =>
        prev.map((c) => (c.id === channelId ? {...c, ...patch} : c))
      );
      return;
    }
    try {
      await updateDoc(doc(db, 'publishingChannels', channelId), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `publishingChannels/${channelId}`);
    }
  };

  const handleDeleteChannel = async (channelId: string) => {
    if (!uid) {
      setPublishingChannels((prev) => prev.filter((c) => c.id !== channelId));
    } else {
      try {
        await deleteDoc(doc(db, 'publishingChannels', channelId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `publishingChannels/${channelId}`);
      }
    }
    showToast('Channel removed');
  };

  const handleCreateRule = async (
    payload: Omit<AutomationRule, 'id' | 'ownerId' | 'schemaVersion'>
  ) => {
    const id = makeId('rule');
    const rule: AutomationRule = {
      id,
      ownerId: uid || 'local',
      ...payload,
      schemaVersion: 1,
    };
    if (!uid) {
      setAutomationRules((prev) => [rule, ...prev]);
    } else {
      try {
        const {id: _id, ...docData} = rule;
        await setDoc(doc(db, 'automationRules', id), {
          ...docData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `automationRules/${id}`);
      }
    }
    showToast('Automation rule created');
  };

  const handleUpdateRule = async (ruleId: string, patch: Partial<AutomationRule>) => {
    if (!uid) {
      setAutomationRules((prev) => prev.map((r) => (r.id === ruleId ? {...r, ...patch} : r)));
      return;
    }
    try {
      await updateDoc(doc(db, 'automationRules', ruleId), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `automationRules/${ruleId}`);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (!uid) {
      setAutomationRules((prev) => prev.filter((r) => r.id !== ruleId));
    } else {
      try {
        await deleteDoc(doc(db, 'automationRules', ruleId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `automationRules/${ruleId}`);
      }
    }
    showToast('Automation rule removed');
  };

  const handleRunRuleManually = async (rule: AutomationRule) => {
    const res = evaluateAutomationRule(
      rule,
      {
        ownerId: uid || 'local',
        projects: allProjects,
        contentItems,
        variants: contentVariants,
        mediaAssets,
        channels: publishingChannels,
        jobs: publishingJobs,
        timezone: settings.timezone,
      },
      true
    );

    if (!uid) {
      if (res.createdItems.length > 0) {
        setContentItems((prev) => [...res.createdItems, ...prev]);
      }
      if (res.updatedItemPatches.length > 0) {
        setContentItems((prev) =>
          prev.map((item) => {
            const p = res.updatedItemPatches.find((x) => x.id === item.id);
            return p ? {...item, ...p.patch} : item;
          })
        );
      }
      if (res.createdVariants.length > 0) {
        setContentVariants((prev) => [...res.createdVariants, ...prev]);
      }
      if (res.createdJobs.length > 0) {
        setPublishingJobs((prev) => [...prev, ...res.createdJobs]);
      }
      setAutomationExecutions((prev) => [res.execution, ...prev]);
      if (Object.keys(res.rulePatch).length > 0) {
        setAutomationRules((prev) =>
          prev.map((r) => (r.id === rule.id ? {...r, ...res.rulePatch} : r))
        );
      }
    } else {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      res.createdItems.forEach(({id, ...d}) =>
        ops.push((b) =>
          b.set(doc(db, 'contentItems', id), {
            ...d,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
      );
      res.updatedItemPatches.forEach(({id, patch}) =>
        ops.push((b) =>
          b.update(doc(db, 'contentItems', id), {...patch, updatedAt: serverTimestamp()})
        )
      );
      res.createdVariants.forEach(({id, ...d}) =>
        ops.push((b) =>
          b.set(doc(db, 'contentVariants', id), {
            ...d,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
      );
      res.createdJobs.forEach(({id, ...d}) =>
        ops.push((b) =>
          b.set(doc(db, 'publishingJobs', id), {
            ...d,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        )
      );
      const {id: execId, ...execData} = res.execution;
      ops.push((b) =>
        b.set(doc(db, 'automationExecutions', execId), {
          ...execData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      if (Object.keys(res.rulePatch).length > 0) {
        ops.push((b) =>
          b.update(doc(db, 'automationRules', rule.id), {
            ...res.rulePatch,
            updatedAt: serverTimestamp(),
          })
        );
      }
      await commitWriteOps(ops);
    }

    for (const alert of res.internalAlerts) {
      await logActivity('content', alert.title, alert.detail, alert.projectId);
    }
    showToast(res.execution.summary);
  };

  const handleSaveAiConfig = async (patch: Partial<AIProviderConfig>) => {
    const id = aiProviderConfig?.id || `aicfg_${uid || 'local'}`;
    const next: AIProviderConfig = {
      id,
      ownerId: uid || 'local',
      enabled: patch.enabled ?? aiProviderConfig?.enabled ?? false,
      provider: patch.provider ?? aiProviderConfig?.provider ?? 'openai',
      model: patch.model ?? aiProviderConfig?.model ?? 'gpt-4o-mini',
      customEndpoint: patch.customEndpoint ?? aiProviderConfig?.customEndpoint ?? '',
      hasApiKey: patch.hasApiKey ?? aiProviderConfig?.hasApiKey ?? false,
      requireManualApproval:
        patch.requireManualApproval ?? aiProviderConfig?.requireManualApproval ?? true,
      allowAutoPublishGenerated:
        patch.allowAutoPublishGenerated ?? aiProviderConfig?.allowAutoPublishGenerated ?? false,
      schemaVersion: 1,
    };
    if (!uid) {
      setAiProviderConfig(next);
    } else {
      const {id: _id, createdAt: _c, updatedAt: _u, ...payload} = next;
      if (aiProviderConfig) {
        await updateDoc(doc(db, 'aiProviderConfigs', id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'aiProviderConfigs', id), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    showToast('AI configuration saved');
  };

  const handleExportWorkspaceJson = () => {
    // Secrets, OAuth tokens, and AI API keys never exist in client state and are strictly excluded from exports
    const payload = {
      exportedAt: new Date().toISOString(),
      workspaceName: settings.workspaceName,
      projects: allProjects,
      tasks,
      wallets,
      transactions,
      contacts,
      campaigns,
      contentItems,
      contentVariants,
      publishingChannels: publishingChannels.map((c) => ({
        id: c.id,
        projectId: c.projectId,
        platform: c.platform,
        displayName: c.displayName,
        accountHandle: c.accountHandle,
        status: c.status,
      })),
      automationRules,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ProjectOS-Export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedProject = useMemo(
    () => allProjects.find((p) => p.id === selectedProjectId) || null,
    [allProjects, selectedProjectId]
  );

  const openTaskCount = tasks.filter((t) => t.status !== 'done').length;
  const activeContentJobCount = publishingJobs.filter((j) =>
    ['SCHEDULED', 'APPROVED', 'RETRY', 'REQUIRES_MANUAL_ACTION'].includes(j.status)
  ).length;

  return (
    <div className="min-h-screen flex bg-[var(--surface-canvas)] text-[var(--text-primary)] pb-16 lg:pb-0">
      <Sidebar
        activeView={activeView}
        onSelectView={(v) => setActiveView(v)}
        projectCount={allProjects.length}
        openTaskCount={openTaskCount}
        contentJobCount={activeContentJobCount}
        workspaceName={settings.workspaceName}
        roleTitle={settings.roleTitle}
        user={user}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onSignOut={() => {
          const localSnap = loadLocalSnapshot();
          setProjects(localSnap.projects);
          setSharedProjects([]);
          setTasks(localSnap.tasks);
          setWallets(localSnap.wallets);
          setTransactions(localSnap.transactions);
          setContacts(localSnap.contacts);
          setActivities(localSnap.activities);
          setInvites([]);
          setSettings(localSnap.settings);
          setCampaigns(localSnap.campaigns || []);
          setContentItems(localSnap.contentItems || []);
          setContentVariants(localSnap.contentVariants || []);
          setMediaAssets(localSnap.mediaAssets || []);
          setPublishingChannels(localSnap.publishingChannels || []);
          setPublishingJobs(localSnap.publishingJobs || []);
          setAutomationRules(localSnap.automationRules || []);
          setAutomationExecutions(localSnap.automationExecutions || []);
          setPublicationHistory(localSnap.publicationHistory || []);
          setAnalyticsRecords(localSnap.analyticsRecords || []);
          setContentRevisions(localSnap.contentRevisions || []);
          setAiProviderConfig(localSnap.aiProviderConfig || null);
          setQueuePaused(Boolean(localSnap.queuePaused));
          setCalendarEvents([]);
          setDriveBackups([]);
          setSelectedProjectId(null);
          setSelectedContactId(null);
          if (activeView === 'projectDetail') {
            setActiveView('overview');
          }
          void logout();
          setHasWorkspaceToken(false);
          showToast('Signed out');
        }}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeView={activeView}
          projectTitle={selectedProject?.name}
          theme={settings.theme}
          isOnline={isOnline}
          dueSoonTasks={dueSoonTasks}
          onToggleTheme={() =>
            void handleSaveSettings({theme: settings.theme === 'dark' ? 'light' : 'dark'})
          }
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onNewProject={() => {
            setEditingProject(null);
            setProjectModalOpen(true);
          }}
          onSelectTaskView={() => setActiveView('tasks')}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-8 py-7">
          {pendingInviteParams && (
            <div className="mb-6 rounded-2xl border border-indigo-400/40 bg-indigo-500/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-primary)]">
                <strong>Project Share Invite Detected:</strong>{' '}
                {user
                  ? `Accept this invitation as ${user.email} to unlock the shared project.`
                  : 'Sign in with your invited Google account to accept this project invitation.'}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {user ? (
                  <button
                    type="button"
                    onClick={() => void handleAcceptPendingInvite()}
                    className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
                  >
                    Accept Invite
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleSignIn()}
                    className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
                  >
                    Sign in to Accept
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPendingInviteParams(null)}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {activeView === 'overview' && (
            <OverviewView
              isAuthenticated={Boolean(user)}
              hasWorkspaceToken={hasWorkspaceToken}
              projects={allProjects}
              tasks={tasks}
              wallets={wallets}
              activities={activities}
              lastDriveBackupAt={settings.lastDriveBackupAt}
              onSignIn={() => void handleSignIn()}
              onSelectView={(v) => setActiveView(v)}
              onOpenProject={(id) => {
                setSelectedProjectId(id);
                setActiveView('projectDetail');
              }}
              onOpenNewProject={() => {
                setEditingProject(null);
                setProjectModalOpen(true);
              }}
              onQuickCreateTask={(p) =>
                handleCreateTask({
                  projectId: p.projectId,
                  title: p.title,
                  description: '',
                  priority: p.priority,
                  dueDate: p.dueDate,
                  assignee: '',
                })
              }
              onLoadStarterTemplate={handleLoadStarterTemplate}
              onExportPortfolioPdf={() =>
                exportPortfolioPdf(settings.workspaceName, allProjects, tasks, wallets)
              }
            />
          )}

          {activeView === 'projects' && (
            <ProjectsView
              projects={allProjects}
              onOpenProject={(id) => {
                setSelectedProjectId(id);
                setActiveView('projectDetail');
              }}
              onNewProject={() => {
                setEditingProject(null);
                setProjectModalOpen(true);
              }}
            />
          )}

          {activeView === 'projectDetail' && selectedProject && (
            <ProjectDetailView
              project={selectedProject}
              allProjects={allProjects}
              tasks={tasks}
              contacts={contacts}
              wallet={wallets.find((w) => w.projectId === selectedProject.id)}
              invites={invites}
              hasWorkspaceToken={hasWorkspaceToken}
              onBack={() => setActiveView('projects')}
              onEditProject={(p) => {
                setEditingProject(p);
                setProjectModalOpen(true);
              }}
              onDeleteProject={requestDeleteProject}
              onUpdateProjectFields={handleUpdateProjectFields}
              onCreateTask={handleCreateTask}
              onToggleTaskStatus={(task, status) => handleUpdateTask(task.id, {status})}
              onCreateContact={handleCreateContact}
              onUpdateContact={handleUpdateContact}
              onIssueInvite={handleIssueInvite}
              onSendInviteViaGmail={requestSendInviteViaGmail}
              onRevokeInvite={handleRevokeInvite}
              onExportDossierPdf={() =>
                exportProjectDossierPdf(
                  selectedProject,
                  tasks.filter((t) => t.projectId === selectedProject.id),
                  contacts.filter((c) => c.projectIds.includes(selectedProject.id)),
                  wallets.find((w) => w.projectId === selectedProject.id)
                )
              }
              onOpenNetworkContact={(contact) => {
                setSelectedContactId(contact.id);
                setActiveView('network');
              }}
            />
          )}

          {activeView === 'tasks' && (
            <TasksView
              projects={allProjects}
              tasks={tasks}
              hasWorkspaceToken={hasWorkspaceToken}
              calendarEvents={calendarEvents}
              spreadsheetId={spreadsheetId}
              onSpreadsheetIdChange={setSpreadsheetId}
              onCreateTask={handleCreateTask}
              onUpdateTask={handleUpdateTask}
              onDeleteTask={requestDeleteTask}
              onPullCalendarEvents={handlePullCalendarEvents}
              onPushTaskToCalendar={requestPushTaskToCalendar}
              onCreateTasksSheet={requestCreateTasksSheet}
              onSyncTasksToSheet={requestSyncTasksToSheet}
              onEnableNotifications={handleEnableNotifications}
              autoOpenNewModal={autoOpenNewTask}
              onClearAutoOpen={() => setAutoOpenNewTask(false)}
            />
          )}

          {activeView === 'contentFactory' && (
            <ContentFactoryView
              ownerId={uid || 'local'}
              projects={allProjects}
              campaigns={campaigns}
              contentItems={contentItems}
              variants={contentVariants}
              mediaAssets={mediaAssets}
              channels={publishingChannels}
              jobs={publishingJobs}
              rules={automationRules}
              executions={automationExecutions}
              history={publicationHistory}
              analytics={analyticsRecords}
              revisions={contentRevisions}
              aiConfig={aiProviderConfig}
              defaultTimezone={settings.timezone}
              queuePaused={queuePaused}
              onToggleQueuePaused={() => void handleToggleQueuePaused()}
              onCreateItem={handleCreateContentItem}
              onSaveSourceItem={handleSaveSourceItem}
              onDuplicateItem={handleDuplicateItem}
              onToggleArchiveItem={handleToggleArchiveItem}
              onLoadRevisions={handleLoadRevisions}
              onCreateCampaign={handleCreateCampaign}
              onSaveVariant={handleSaveVariant}
              onUploadMediaFile={handleUploadMediaFile}
              onAddMediaUrl={handleAddMediaUrl}
              onEnqueuePublishingJob={handleEnqueuePublishingJob}
              onRescheduleJob={handleRescheduleJob}
              onBulkSchedule={handleBulkSchedule}
              onUpdateJobStatus={handleUpdateJobStatus}
              onDispatchDueJobs={handleDispatchDueJobs}
              onCreateChannel={handleCreateChannel}
              onUpdateChannel={handleUpdateChannel}
              onDeleteChannel={handleDeleteChannel}
              onCreateRule={handleCreateRule}
              onUpdateRule={handleUpdateRule}
              onDeleteRule={handleDeleteRule}
              onRunRuleManually={handleRunRuleManually}
              onSaveAiConfig={handleSaveAiConfig}
            />
          )}

          {activeView === 'finance' && (
            <FinanceView
              projects={allProjects}
              wallets={wallets}
              transactions={transactions}
              onCreateWallet={handleCreateWallet}
              onLogTransaction={handleLogTransaction}
              onExportTreasuryPdf={() =>
                exportTreasuryPdf(settings.workspaceName, wallets, transactions)
              }
            />
          )}

          {activeView === 'network' && (
            <NetworkView
              projects={allProjects}
              contacts={contacts}
              selectedContactId={selectedContactId}
              onClearSelectedContact={() => setSelectedContactId(null)}
              onCreateContact={handleCreateContact}
              onUpdateContact={handleUpdateContact}
              onDeleteContact={requestDeleteContact}
              onOpenProject={(id) => {
                setSelectedProjectId(id);
                setActiveView('projectDetail');
              }}
            />
          )}

          {activeView === 'access' && (
            <AccessView invites={invites} onRevokeInvite={handleRevokeInvite} />
          )}

          {activeView === 'activity' && <ActivityView activities={activities} />}

          {activeView === 'integrations' && (
            <IntegrationsView
              isAuthenticated={Boolean(user)}
              hasWorkspaceToken={hasWorkspaceToken}
              lastDriveBackupAt={settings.lastDriveBackupAt}
              spreadsheetId={spreadsheetId}
              onConnectGoogle={() => void handleSignIn()}
              onNavigate={(v) => setActiveView(v)}
              onTriggerDriveBackup={requestDriveBackup}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              settings={settings}
              hasWorkspaceToken={hasWorkspaceToken}
              driveBackups={driveBackups}
              onSaveSettings={handleSaveSettings}
              onTriggerDriveBackup={requestDriveBackup}
              onRefreshDriveBackups={handleRefreshDriveBackups}
              onRestoreDriveBackup={requestRestoreDriveBackup}
              onDeleteDriveBackup={requestDeleteDriveBackup}
              onExportPortfolioPdf={() =>
                exportPortfolioPdf(settings.workspaceName, allProjects, tasks, wallets)
              }
              onExportTreasuryPdf={() =>
                exportTreasuryPdf(settings.workspaceName, wallets, transactions)
              }
              onLoadStarterTemplate={handleLoadStarterTemplate}
              onExportWorkspaceJson={handleExportWorkspaceJson}
            />
          )}
        </main>
      </div>

      {/* Compact Mobile Bottom Quick-Nav (under 15% mobile viewport height) */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-20 border-t border-[var(--border-hairline)] bg-[var(--surface-panel)]/95 backdrop-blur-md grid grid-cols-5 h-14"
      >
        {[
          {id: 'overview' as ViewId, label: 'Home', icon: <LayoutDashboard className="w-4 h-4" />},
          {id: 'projects' as ViewId, label: 'Projects', icon: <FolderKanban className="w-4 h-4" />},
          {id: 'tasks' as ViewId, label: 'Tasks', icon: <CheckSquare className="w-4 h-4" />},
          {id: 'finance' as ViewId, label: 'Treasury', icon: <WalletIcon className="w-4 h-4" />},
          {id: 'network' as ViewId, label: 'Network', icon: <Globe2 className="w-4 h-4" />},
        ].map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveView(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                active ? 'text-indigo-400' : 'text-[var(--text-muted)]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <ProjectModal
        open={projectModalOpen}
        editingProject={editingProject}
        onClose={() => {
          setProjectModalOpen(false);
          setEditingProject(null);
        }}
        onSave={handleSaveProject}
      />

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel={confirmState.confirmLabel}
        tone={confirmState.tone}
        busy={confirmBusy}
        onCancel={() => setConfirmState((prev) => ({...prev, open: false, action: null}))}
        onConfirm={async () => {
          if (!confirmState.action) return;
          setConfirmBusy(true);
          try {
            await confirmState.action();
            setConfirmState((prev) => ({...prev, open: false, action: null}));
          } catch (err) {
            showToast(err instanceof Error ? err.message : 'Operation failed.');
          } finally {
            setConfirmBusy(false);
          }
        }}
      />

      {toastMsg && (
        <div
          role="status"
          className="fixed right-4 bottom-18 lg:bottom-5 z-50 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] shadow-2xl"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceShell />
    </ErrorBoundary>
  );
}
