import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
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
import {useContentFactoryActions} from './hooks/useContentFactoryActions';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {commitWriteOps, useWorkspaceSync} from './hooks/useWorkspaceSync';
import {buildRestoredWorkspaceFromBackup, makeEntityId} from './lib/driveBackupRestore';
import {formatMoney, normalizeCurrencyCode} from './lib/financeMath';
import {
  OperationType,
  db,
  getAccessToken,
  googleSignIn,
  handleFirestoreError,
} from './lib/firebase';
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
import {LocalSnapshot, countSnapshotRecords, normalizeWorkspaceError} from './lib/syncResilience';
import {getDateKeyInTimeZone, isDueWithinDaysInTimeZone} from './lib/timeUtils';
import {applyProjectCascadeLocally, buildProjectDeleteCascade} from './lib/workspaceIntegrity';
import {
  ActivityType,
  MemberRole,
  NetworkContact,
  Project,
  ProjectInvite,
  ProjectStatus,
  ProjectVisibility,
  TaskItem,
  TaskPriority,
  TransactionType,
  UserWorkspaceSettings,
  ViewId,
  Wallet,
} from './types/projectos';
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

interface ConfirmDialogState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'primary' | 'danger';
  action: (() => Promise<void>) | null;
}

declare global {
  interface Window {
    __projectosApplyPwaUpdate?: () => void;
  }
}

function WorkspaceShell() {
  const isOnline = useOnlineStatus();
  const [toastMsg, setToastMsg] = useState('');

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? '' : prev)), 3500);
  }, []);

  const sync = useWorkspaceSync(isOnline, showToast);
  const {
    user,
    uid,
    hasWorkspaceToken,
    setHasWorkspaceToken,
    syncState,
    runMutation,
    retryCloudSync,
    pendingLocalImport,
    importLocalDraftsToCloud,
    dismissPendingLocalImport,
    handleSignOut: signOutWorkspace,
    projects,
    setProjects,
    sharedProjects,
    tasks,
    setTasks,
    wallets,
    setWallets,
    transactions,
    setTransactions,
    contacts,
    setContacts,
    activities,
    setActivities,
    invites,
    setInvites,
    settings,
    setSettings,
    campaigns,
    setCampaigns,
    contentItems,
    setContentItems,
    contentVariants,
    setContentVariants,
    mediaAssets,
    setMediaAssets,
    publishingChannels,
    setPublishingChannels,
    publishingJobs,
    setPublishingJobs,
    automationRules,
    setAutomationRules,
    automationExecutions,
    setAutomationExecutions,
    publicationHistory,
    setPublicationHistory,
    analyticsRecords,
    contentRevisions,
    setContentRevisions,
    aiProviderConfig,
    setAiProviderConfig,
    queuePaused,
    setQueuePaused,
  } = sync;

  const [activeView, setActiveView] = useState<ViewId>('overview');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [autoOpenNewTask, setAutoOpenNewTask] = useState(false);
  const [pwaUpdateAvailable, setPwaUpdateAvailable] = useState(false);

  // Google Workspace transient session state
  const [calendarEvents, setCalendarEvents] = useState<CalendarEventItem[]>([]);
  const [spreadsheetId, setSpreadsheetId] = useState<string>(
    () => localStorage.getItem('projectos_sheet_id') || ''
  );
  const [driveBackups, setDriveBackups] = useState<DriveBackupFile[]>([]);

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

  // Theme class sync on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  // Listen for service worker update readiness emitted from src/main.tsx
  useEffect(() => {
    const onPwaUpdate = () => setPwaUpdateAvailable(true);
    window.addEventListener('projectos:pwa-update', onPwaUpdate);
    return () => window.removeEventListener('projectos:pwa-update', onPwaUpdate);
  }, []);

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

  useEffect(() => {
    localStorage.setItem('projectos_sheet_id', spreadsheetId);
  }, [spreadsheetId]);

  const allProjects = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    sharedProjects.forEach((p) => {
      if (!map.has(p.id)) map.set(p.id, p);
    });
    return Array.from(map.values());
  }, [projects, sharedProjects]);

  const dueSoonTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.status !== 'done' && isDueWithinDaysInTimeZone(t.dueDate, 3, settings.timezone))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [tasks, settings.timezone]
  );

  const logActivity = useCallback(
    async (type: ActivityType, title: string, detail: string, projectId?: string) => {
      const id = makeEntityId('act');
      if (!uid) {
        setActivities((prev) =>
          [{id, ownerId: 'local', type, title, detail, projectId}, ...prev].slice(0, 40)
        );
        return;
      }
      try {
        await runMutation(() =>
          setDoc(doc(db, 'activity', id), {
            ownerId: uid,
            type,
            title: title.slice(0, 120),
            detail: detail.slice(0, 300),
            ...(projectId ? {projectId} : {}),
            createdAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `activity/${id}`);
      }
    },
    [uid, setActivities, runMutation]
  );

  const contentFactory = useContentFactoryActions({
    uid,
    timezone: settings.timezone || 'UTC',
    allProjects,
    contentItems,
    setContentItems,
    contentVariants,
    setContentVariants,
    mediaAssets,
    setMediaAssets,
    publishingChannels,
    setPublishingChannels,
    publishingJobs,
    setPublishingJobs,
    automationRules,
    setAutomationRules,
    automationExecutions,
    setAutomationExecutions,
    setPublicationHistory,
    setCampaigns,
    setContentRevisions,
    aiProviderConfig,
    setAiProviderConfig,
    queuePaused,
    setQueuePaused,
    runMutation,
    logActivity,
    showToast,
  });

  const handleSignIn = async () => {
    try {
      const res = await googleSignIn(true);
      setHasWorkspaceToken(Boolean(res.accessToken));
      showToast(`Signed in as ${res.user.email}`);
    } catch (err) {
      showToast(normalizeWorkspaceError(err));
    }
  };

  const handleAcceptPendingInvite = async () => {
    if (!pendingInviteParams || !uid || !user?.email) return;
    const {inviteId, token} = pendingInviteParams;
    try {
      await runMutation(async () => {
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
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `projectInvites/${inviteId}`);
    }
  };

  // --- Core CRUD Handlers ---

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
          await runMutation(() =>
            updateDoc(doc(db, 'projects', editingProject.id), {
              ...payload,
              updatedAt: serverTimestamp(),
            })
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `projects/${editingProject.id}`);
        }
      }
      await logActivity('project', payload.name, 'Updated project details', editingProject.id);
      showToast('Project updated');
      return;
    }

    const id = makeEntityId('proj');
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
        await runMutation(() =>
          setDoc(doc(db, 'projects', id), {
            ownerId: uid,
            ...payload,
            attention: '',
            nextStep: 'Define next verifiable milestone',
            notes: '',
            links: [],
            locations: [],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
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
      await runMutation(() =>
        updateDoc(doc(db, 'projects', projectId), {
          ...patch,
          updatedAt: serverTimestamp(),
        })
      );
      showToast('Project updated');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${projectId}`);
    }
  };

  const requestDeleteProject = (project: Project) => {
    const plan = buildProjectDeleteCascade(project.id, {
      projects,
      tasks,
      wallets,
      transactions,
      contacts,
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
    });

    const cfCount =
      plan.contentItemIdsToDelete.length +
      plan.variantIdsToDelete.length +
      plan.jobIdsToDelete.length +
      plan.channelIdsToDelete.length +
      plan.ruleIdsToDelete.length;

    setConfirmState({
      open: true,
      title: `Delete "${project.name}"?`,
      description: `This permanently deletes the project, ${plan.taskIdsToDelete.length} task(s), and ${cfCount} Content Factory record(s). ${plan.walletIdsToUnlink.length} wallet(s) and ${plan.contactPatches.length} contact(s) will be unlinked cleanly.`,
      confirmLabel: 'Delete Project & Linked Data',
      tone: 'danger',
      action: async () => {
        if (!uid) {
          const next = applyProjectCascadeLocally(plan, {
            projects,
            tasks,
            wallets,
            transactions,
            contacts,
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
          });
          setProjects(next.projects);
          setTasks(next.tasks);
          setWallets(next.wallets);
          setTransactions(next.transactions);
          setContacts(next.contacts);
          setCampaigns(next.campaigns || []);
          setContentItems(next.contentItems || []);
          setContentVariants(next.contentVariants || []);
          setMediaAssets(next.mediaAssets || []);
          setPublishingChannels(next.publishingChannels || []);
          setPublishingJobs(next.publishingJobs || []);
          setAutomationRules(next.automationRules || []);
          setAutomationExecutions(next.automationExecutions || []);
          setPublicationHistory(next.publicationHistory || []);
        } else {
          try {
            await runMutation(async () => {
              const childOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
              plan.taskIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'tasks', id)))
              );
              plan.contentItemIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'contentItems', id)))
              );
              plan.variantIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'contentVariants', id)))
              );
              plan.mediaAssetIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'mediaAssets', id)))
              );
              plan.channelIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'publishingChannels', id)))
              );
              plan.jobIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'publishingJobs', id)))
              );
              plan.campaignIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'campaigns', id)))
              );
              plan.ruleIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'automationRules', id)))
              );
              plan.executionIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'automationExecutions', id)))
              );
              plan.historyIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'publicationHistory', id)))
              );
              plan.analyticsIdsToDelete.forEach((id) =>
                childOps.push((b) => b.delete(doc(db, 'analyticsRecords', id)))
              );
              plan.walletIdsToUnlink.forEach((id) =>
                childOps.push((b) =>
                  b.update(doc(db, 'wallets', id), {
                    projectId: deleteField(),
                    updatedAt: serverTimestamp(),
                  })
                )
              );
              plan.contactPatches.forEach((patch) =>
                childOps.push((b) =>
                  b.update(doc(db, 'contacts', patch.contactId), {
                    projectIds: patch.nextProjectIds,
                    updatedAt: serverTimestamp(),
                  })
                )
              );
              if (childOps.length > 0) {
                await commitWriteOps(childOps);
              }
              await deleteDoc(doc(db, 'projects', project.id));
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.DELETE, `projects/${project.id}`);
          }
        }
        setSelectedProjectId(null);
        setActiveView('projects');
        showToast('Project and linked artifacts cleaned up');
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
    const id = makeEntityId('task');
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
        await runMutation(() =>
          setDoc(doc(db, 'tasks', id), {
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
          })
        );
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
      await runMutation(() =>
        updateDoc(doc(db, 'tasks', taskId), {
          ...patch,
          updatedAt: serverTimestamp(),
        })
      );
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
            await runMutation(() => deleteDoc(doc(db, 'tasks', task.id)));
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
    const id = makeEntityId('wal');
    const currency = normalizeCurrencyCode(payload.currency);
    const wallet: Wallet = {
      id,
      ownerId: uid || 'local',
      ...payload,
      currency,
    };
    if (!uid) {
      setWallets((prev) => [...prev, wallet]);
    } else {
      try {
        await runMutation(() =>
          setDoc(doc(db, 'wallets', id), {
            ownerId: uid,
            ...(payload.projectId ? {projectId: payload.projectId} : {}),
            name: payload.name,
            currency,
            balance: payload.balance,
            monthlyBudget: payload.monthlyBudget,
            accentColor: payload.accentColor,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `wallets/${id}`);
      }
    }
    await logActivity(
      'finance',
      payload.name,
      `Created treasury wallet (${formatMoney(payload.balance, currency)})`
    );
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
    const currency = normalizeCurrencyCode(targetWallet.currency);
    const delta = payload.type === 'income' ? payload.amount : -payload.amount;
    const nextBalance = Number((targetWallet.balance + delta).toFixed(2));
    const txId = makeEntityId('tx');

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
        await runMutation(async () => {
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
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
      }
    }

    await logActivity(
      'finance',
      `${targetWallet.name} (${payload.type})`,
      `${payload.type === 'income' ? '+' : '-'}${formatMoney(payload.amount, currency)} · ${payload.category}`
    );
    showToast('Transaction recorded');
  };

  const handleCreateContact = async (
    payload: Omit<NetworkContact, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => {
    const id = makeEntityId('cnt');
    if (!uid) {
      setContacts((prev) => [{id, ownerId: 'local', ...payload}, ...prev]);
    } else {
      try {
        await runMutation(() =>
          setDoc(doc(db, 'contacts', id), {
            ownerId: uid,
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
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
      await runMutation(() =>
        updateDoc(doc(db, 'contacts', contactId), {
          ...patch,
          updatedAt: serverTimestamp(),
        })
      );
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
            await runMutation(() => deleteDoc(doc(db, 'contacts', contact.id)));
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
    const id = makeEntityId('inv');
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
      await runMutation(() =>
        setDoc(doc(db, 'projectInvites', id), {
          projectId: invite.projectId,
          projectName: invite.projectName,
          targetEmail: invite.targetEmail,
          role: invite.role,
          token: invite.token,
          createdBy: uid,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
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
      await runMutation(() =>
        updateDoc(doc(db, 'projectInvites', inviteId), {
          status: 'revoked',
          updatedAt: serverTimestamp(),
        })
      );
      showToast('Invite revoked');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projectInvites/${inviteId}`);
    }
  };

  // --- Google Workspace Actions ---

  const handlePullCalendarEvents = async () => {
    const token = getAccessToken();
    if (!token) {
      showToast('Sign in with Google first to access Calendar.');
      return;
    }
    try {
      const events = await runMutation(() => listUpcomingCalendarEvents(token));
      setCalendarEvents(events);
      showToast(`Loaded ${events.length} Google Calendar events`);
    } catch (err) {
      showToast(normalizeWorkspaceError(err));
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
        const event = await runMutation(() => upsertTaskCalendarEvent(token, task, projName));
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
    const todayKey = getDateKeyInTimeZone(Date.now(), settings.timezone);
    setConfirmState({
      open: true,
      title: 'Create Google Sheet for ProjectOS?',
      description: `This will create a new spreadsheet titled "ProjectOS Workspace (${todayKey})" in your Google Drive with ${tasks.length} tasks and ${allProjects.length} projects.`,
      confirmLabel: 'Create Google Sheet',
      tone: 'primary',
      action: async () => {
        const res = await runMutation(() =>
          createProjectOSSpreadsheet(
            token,
            `ProjectOS Workspace (${todayKey})`,
            tasks,
            allProjects
          )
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
        const res = await runMutation(() =>
          syncTasksWithSheet(token, spreadsheetId.trim(), tasks, allProjects)
        );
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
        const file = await runMutation(() => uploadDriveBackup(token, payload, filename));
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
      const files = await runMutation(() => listDriveBackups(token));
      setDriveBackups(files);
      showToast(`Found ${files.length} Drive backup(s)`);
    } catch (err) {
      showToast(normalizeWorkspaceError(err));
    }
  };

  const requestRestoreDriveBackup = (file: DriveBackupFile) => {
    const token = getAccessToken();
    if (!token) return;
    setConfirmState({
      open: true,
      title: `Restore from "${file.name}"?`,
      description:
        'This imports projects, tasks, wallets, and contacts from the selected Google Drive backup into your workspace and prunes broken references.',
      confirmLabel: 'Restore Backup',
      tone: 'primary',
      action: async () => {
        const raw = (await runMutation(() =>
          downloadDriveBackup(token, file.id)
        )) as Partial<LocalSnapshot>;
        const restored = buildRestoredWorkspaceFromBackup(
          raw,
          uid || 'local',
          projects,
          wallets
        );

        if (uid) {
          await runMutation(async () => {
            const parentOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
            restored.projects.forEach(({id, ...pData}) => {
              parentOps.push((batch) =>
                batch.set(doc(db, 'projects', id), {
                  ...pData,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                })
              );
            });
            restored.wallets.forEach(({id, ...wData}) => {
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
            restored.tasks.forEach(({id, ...tData}) => {
              childOps.push((batch) =>
                batch.set(doc(db, 'tasks', id), {
                  ...tData,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                })
              );
            });
            restored.transactions.forEach(({id, ...txData}) => {
              childOps.push((batch) =>
                batch.set(doc(db, 'transactions', id), {
                  ...txData,
                  createdAt: serverTimestamp(),
                })
              );
            });
            restored.contacts.forEach(({id, ...cData}) => {
              childOps.push((batch) =>
                batch.set(doc(db, 'contacts', id), {
                  ...cData,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                })
              );
            });
            await commitWriteOps(childOps);
          });
          await logActivity('sync', 'Google Drive Restore', `Restored workspace from ${file.name}`);
        } else {
          if (raw.projects) setProjects(restored.projects);
          if (raw.tasks) setTasks(restored.tasks);
          if (raw.wallets) setWallets(restored.wallets);
          if (raw.transactions) setTransactions(restored.transactions);
          if (raw.contacts) setContacts(restored.contacts);
        }
        const totalPruned =
          restored.prunedCounts.tasks +
          restored.prunedCounts.transactions +
          restored.prunedCounts.contactLinks;
        showToast(
          totalPruned > 0
            ? `Workspace restored (${totalPruned} invalid link(s) pruned)`
            : 'Workspace restored from Google Drive backup'
        );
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
        await runMutation(() => deleteDriveBackup(token, file.id));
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
        await runMutation(() =>
          sendProjectInviteEmail(token, {
            toEmail: invite.targetEmail,
            projectName: invite.projectName,
            role: invite.role,
            inviteUrl,
            senderEmail: user.email!,
          })
        );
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
      await runMutation(() =>
        setDoc(
          doc(db, 'users', uid),
          {
            ...next,
            uid,
            updatedAt: serverTimestamp(),
          },
          {merge: true}
        )
      );
      showToast('Settings saved');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  };

  const handleLoadStarterTemplate = async () => {
    const idMap = new Map<string, string>();
    const createdProjects: Project[] = STARTER_PROJECTS.map((sp) => {
      const realId = makeEntityId('proj');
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
      id: makeEntityId('wal'),
      ownerId: uid || 'local',
      ...(sw.projectKey ? {projectId: idMap.get(sw.projectKey)} : {}),
      name: sw.name,
      currency: normalizeCurrencyCode(sw.currency),
      balance: sw.balance,
      monthlyBudget: sw.monthlyBudget,
      accentColor: sw.accentColor,
    }));

    const createdTasks: TaskItem[] = STARTER_TASKS.map((st) => ({
      id: makeEntityId('task'),
      ownerId: uid || 'local',
      projectId: idMap.get(st.projectKey) || createdProjects[0].id,
      title: st.title,
      description: st.description,
      status: st.status,
      priority: st.priority,
      dueDate: getDateKeyInTimeZone(Date.now() + st.daysOffset * 86_400_000, settings.timezone),
      assignee: st.assignee,
    }));

    const createdContacts: NetworkContact[] = STARTER_CONTACTS.map((sc) => ({
      id: makeEntityId('cnt'),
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
      await runMutation(async () => {
        const parentOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        createdProjects.forEach(({id, ...pData}) => {
          parentOps.push((batch) =>
            batch.set(doc(db, 'projects', id), {
              ...pData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        });
        createdWallets.forEach(({id, ...wData}) => {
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
        createdTasks.forEach(({id, ...tData}) => {
          childOps.push((batch) =>
            batch.set(doc(db, 'tasks', id), {
              ...tData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        });
        createdContacts.forEach(({id, ...cData}) => {
          childOps.push((batch) =>
            batch.set(doc(db, 'contacts', id), {
              ...cData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        });
        await commitWriteOps(childOps);
      });
      await logActivity(
        'project',
        'Starter Template',
        'Imported sample portfolio projects, wallets, tasks, and contacts'
      );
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

  const handleExportWorkspaceJson = () => {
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
    a.download = `ProjectOS-Export-${getDateKeyInTimeZone(Date.now(), settings.timezone)}.json`;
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
          signOutWorkspace();
          setCalendarEvents([]);
          setDriveBackups([]);
          setSelectedProjectId(null);
          setSelectedContactId(null);
          if (activeView === 'projectDetail') {
            setActiveView('overview');
          }
        }}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          activeView={activeView}
          projectTitle={selectedProject?.name}
          theme={settings.theme}
          isOnline={isOnline}
          syncState={syncState}
          pwaUpdateAvailable={pwaUpdateAvailable}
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
          onRetrySync={() => void retryCloudSync()}
          onApplyPwaUpdate={() => window.__projectosApplyPwaUpdate?.()}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-8 py-7">
          {pendingLocalImport && user && (
            <div className="mb-6 rounded-2xl border border-amber-500/40 bg-amber-500/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-primary)]">
                <strong>Offline Local Drafts Detected:</strong>{' '}
                {countSnapshotRecords(pendingLocalImport)} record(s) saved locally before sign-in can
                be merged into your cloud workspace.
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void importLocalDraftsToCloud()}
                  className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Merge into Cloud
                </button>
                <button
                  type="button"
                  onClick={dismissPendingLocalImport}
                  className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Discard Local Drafts
                </button>
              </div>
            </div>
          )}

          {syncState.status === 'error' && syncState.lastError && (
            <div className="mb-6 rounded-2xl border border-rose-500/40 bg-rose-500/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-rose-100">
                <strong>Cloud Sync Issue:</strong> {syncState.lastError}
              </div>
              <button
                type="button"
                onClick={() => void retryCloudSync()}
                className="rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 shrink-0"
              >
                Retry Sync
              </button>
            </div>
          )}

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
                exportPortfolioPdf(
                  settings.workspaceName,
                  allProjects,
                  tasks,
                  wallets,
                  settings.timezone
                )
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
                  wallets.find((w) => w.projectId === selectedProject.id),
                  settings.timezone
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
              onToggleQueuePaused={() => void contentFactory.handleToggleQueuePaused()}
              onCreateItem={contentFactory.handleCreateContentItem}
              onSaveSourceItem={contentFactory.handleSaveSourceItem}
              onDuplicateItem={contentFactory.handleDuplicateItem}
              onToggleArchiveItem={contentFactory.handleToggleArchiveItem}
              onLoadRevisions={contentFactory.handleLoadRevisions}
              onCreateCampaign={contentFactory.handleCreateCampaign}
              onSaveVariant={contentFactory.handleSaveVariant}
              onUploadMediaFile={contentFactory.handleUploadMediaFile}
              onAddMediaUrl={contentFactory.handleAddMediaUrl}
              onEnqueuePublishingJob={contentFactory.handleEnqueuePublishingJob}
              onRescheduleJob={contentFactory.handleRescheduleJob}
              onBulkSchedule={contentFactory.handleBulkSchedule}
              onUpdateJobStatus={contentFactory.handleUpdateJobStatus}
              onDispatchDueJobs={contentFactory.handleDispatchDueJobs}
              onCreateChannel={contentFactory.handleCreateChannel}
              onUpdateChannel={contentFactory.handleUpdateChannel}
              onDeleteChannel={contentFactory.handleDeleteChannel}
              onCreateRule={contentFactory.handleCreateRule}
              onUpdateRule={contentFactory.handleUpdateRule}
              onDeleteRule={contentFactory.handleDeleteRule}
              onRunRuleManually={contentFactory.handleRunRuleManually}
              onSaveAiConfig={contentFactory.handleSaveAiConfig}
            />
          )}

          {activeView === 'finance' && (
            <FinanceView
              projects={allProjects}
              wallets={wallets}
              transactions={transactions}
              timezone={settings.timezone}
              onCreateWallet={handleCreateWallet}
              onLogTransaction={handleLogTransaction}
              onExportTreasuryPdf={() =>
                exportTreasuryPdf(settings.workspaceName, wallets, transactions, settings.timezone)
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
                exportPortfolioPdf(
                  settings.workspaceName,
                  allProjects,
                  tasks,
                  wallets,
                  settings.timezone
                )
              }
              onExportTreasuryPdf={() =>
                exportTreasuryPdf(settings.workspaceName, wallets, transactions, settings.timezone)
              }
              onLoadStarterTemplate={handleLoadStarterTemplate}
              onExportWorkspaceJson={handleExportWorkspaceJson}
            />
          )}
        </main>
      </div>

      {/* Compact Mobile Bottom Quick-Nav */}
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
            showToast(normalizeWorkspaceError(err));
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
