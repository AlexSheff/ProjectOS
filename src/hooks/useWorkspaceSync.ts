import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {User} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {db, getAccessToken, initAuth, logout, testFirestoreConnection} from '../lib/firebase';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  LocalSnapshot,
  SyncStatusState,
  countSnapshotRecords,
  loadLocalSnapshot,
  normalizeWorkspaceError,
  readLocalDirtyMeta,
  saveLocalSnapshot,
  setLocalDirtyMeta,
  withRetry,
} from '../lib/syncResilience';
import {buildRestoredWorkspaceFromBackup} from '../lib/driveBackupRestore';
import {
  ActivityEvent,
  MemberRole,
  NetworkContact,
  Project,
  ProjectInvite,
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

export async function commitWriteOps(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>
): Promise<void> {
  const CHUNK = 400;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const chunk = ops.slice(i, i + CHUNK);
    await withRetry(async () => {
      const batch = writeBatch(db);
      chunk.forEach((fn) => fn(batch));
      await batch.commit();
    });
  }
}

export function useWorkspaceSync(
  isOnline: boolean,
  showToast: (msg: string) => void
) {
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

  const [pendingLocalImport, setPendingLocalImport] = useState<LocalSnapshot | null>(null);
  const [syncState, setSyncState] = useState<SyncStatusState>({
    mode: 'local',
    status: isOnline ? 'synced' : 'offline',
    pendingOps: 0,
  });

  const previousUidRef = useRef<string | null>(null);

  const runMutation = useCallback(
    async <T,>(fn: () => Promise<T>, options?: {retry?: boolean}): Promise<T> => {
      setSyncState((prev) => ({
        ...prev,
        pendingOps: prev.pendingOps + 1,
        status: prev.mode === 'cloud' && !isOnline ? 'offline' : 'syncing',
        lastError: undefined,
      }));
      try {
        const result = options?.retry === false ? await fn() : await withRetry(fn);
        setSyncState((prev) => {
          const nextPending = Math.max(0, prev.pendingOps - 1);
          return {
            ...prev,
            pendingOps: nextPending,
            status: !isOnline ? 'offline' : nextPending > 0 ? 'syncing' : 'synced',
            lastSyncedAtIso: new Date().toISOString(),
            lastError: undefined,
          };
        });
        return result;
      } catch (err) {
        const message = normalizeWorkspaceError(err);
        setSyncState((prev) => ({
          ...prev,
          pendingOps: Math.max(0, prev.pendingOps - 1),
          status: !isOnline ? 'offline' : 'error',
          lastError: message,
        }));
        throw err;
      }
    },
    [isOnline]
  );

  // Sync offline/online reflection cleanly
  useEffect(() => {
    setSyncState((prev) => ({
      ...prev,
      mode: user ? 'cloud' : 'local',
      status: !isOnline
        ? 'offline'
        : prev.pendingOps > 0
        ? 'syncing'
        : prev.lastError
        ? 'error'
        : 'synced',
    }));
  }, [isOnline, user]);

  // Persist local snapshot cleanly only while unauthenticated
  useEffect(() => {
    if (!authReady || user) return;
    const snap: LocalSnapshot = {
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
    saveLocalSnapshot(snap);
    if (countSnapshotRecords(snap) > 0) {
      setLocalDirtyMeta(true);
    }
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

  // Auth listener
  useEffect(() => {
    const unsub = initAuth((authUser, hasToken) => {
      setUser(authUser);
      setHasWorkspaceToken(hasToken || Boolean(getAccessToken()));
      setAuthReady(true);
      if (authUser) {
        void testFirestoreConnection().then((status) => {
          if (status === 'offline-or-misconfigured') {
            setSyncState((prev) => ({...prev, status: 'offline'}));
          }
        });
      }
    });
    return unsub;
  }, []);

  const uid = user?.uid || null;

  // Detect unsynced local drafts when transitioning into an authenticated session
  useEffect(() => {
    if (!authReady) return;
    if (uid && previousUidRef.current !== uid) {
      const dirtyMeta = readLocalDirtyMeta();
      const localSnap = loadLocalSnapshot();
      if (dirtyMeta.hasUnsyncedDrafts && countSnapshotRecords(localSnap) > 0) {
        setPendingLocalImport(localSnap);
      } else {
        setPendingLocalImport(null);
      }
      // Clear stale cross-user/local memory immediately before cloud listeners emit
      setSharedProjects([]);
      setInvites([]);
    }
    previousUidRef.current = uid;
  }, [authReady, uid]);

  // Real-time Firestore listeners
  useEffect(() => {
    if (!authReady || !uid) return;
    let active = true;

    const handleListenerError = (err: unknown, path: string) => {
      if (!active) return;
      const msg = normalizeWorkspaceError(err);
      setSyncState((prev) => ({
        ...prev,
        status: !isOnline ? 'offline' : 'error',
        lastError: `${path}: ${msg}`,
      }));
    };

    const userRef = doc(db, 'users', uid);
    void getDoc(userRef)
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          setSettings(snap.data() as UserWorkspaceSettings);
        } else {
          const initialSettings: UserWorkspaceSettings = {
            ...DEFAULT_WORKSPACE_SETTINGS,
            uid,
            workspaceName: `${user?.displayName || 'Personal'} · Workspace`,
          };
          setSettings(initialSettings);
          void setDoc(userRef, {...initialSettings, updatedAt: serverTimestamp()});
        }
      })
      .catch((err) => handleListenerError(err, `users/${uid}`));

    const unsubs: Array<() => void> = [];

    const qProjects = query(collection(db, 'projects'), where('ownerId', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        qProjects,
        (snap) => {
          if (!active) return;
          setProjects(snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Project, 'id'>)})));
          setSyncState((prev) => ({
            ...prev,
            status: !isOnline ? 'offline' : 'synced',
            lastSyncedAtIso: new Date().toISOString(),
            lastError: undefined,
          }));
        },
        (err) => handleListenerError(err, 'projects')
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
          if (active) setSharedProjects(loaded);
        },
        (err) => handleListenerError(err, `users/${uid}/sharedProjects`)
      )
    );

    const qTasks = query(collection(db, 'tasks'), where('ownerId', '==', uid), limit(100));
    unsubs.push(
      onSnapshot(
        qTasks,
        (snap) => {
          if (active) setTasks(snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TaskItem, 'id'>)})));
        },
        (err) => handleListenerError(err, 'tasks')
      )
    );

    const qWallets = query(collection(db, 'wallets'), where('ownerId', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        qWallets,
        (snap) => {
          if (active) setWallets(snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Wallet, 'id'>)})));
        },
        (err) => handleListenerError(err, 'wallets')
      )
    );

    const qTx = query(collection(db, 'transactions'), where('ownerId', '==', uid), limit(100));
    unsubs.push(
      onSnapshot(
        qTx,
        (snap) => {
          if (!active) return;
          const rows = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TreasuryTransaction, 'id'>),
          }));
          rows.sort((a, b) => b.date.localeCompare(a.date));
          setTransactions(rows);
        },
        (err) => handleListenerError(err, 'transactions')
      )
    );

    const qContacts = query(collection(db, 'contacts'), where('ownerId', '==', uid), limit(100));
    unsubs.push(
      onSnapshot(
        qContacts,
        (snap) => {
          if (active) {
            setContacts(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<NetworkContact, 'id'>)}))
            );
          }
        },
        (err) => handleListenerError(err, 'contacts')
      )
    );

    const qActivity = query(collection(db, 'activity'), where('ownerId', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        qActivity,
        (snap) => {
          if (active) {
            setActivities(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<ActivityEvent, 'id'>)}))
            );
          }
        },
        (err) => handleListenerError(err, 'activity')
      )
    );

    const qInvites = query(collection(db, 'projectInvites'), where('createdBy', '==', uid), limit(50));
    unsubs.push(
      onSnapshot(
        qInvites,
        (snap) => {
          if (active) {
            setInvites(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<ProjectInvite, 'id'>)}))
            );
          }
        },
        (err) => handleListenerError(err, 'projectInvites')
      )
    );

    const cfCollections = [
      {name: 'campaigns', setter: (docs: Campaign[]) => setCampaigns(docs), lim: 50},
      {name: 'contentItems', setter: (docs: ContentItem[]) => setContentItems(docs), lim: 100},
      {name: 'contentVariants', setter: (docs: ContentVariant[]) => setContentVariants(docs), lim: 150},
      {name: 'mediaAssets', setter: (docs: MediaAsset[]) => setMediaAssets(docs), lim: 100},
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
      {name: 'automationRules', setter: (docs: AutomationRule[]) => setAutomationRules(docs), lim: 50},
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
      {name: 'analyticsRecords', setter: (docs: AnalyticsRecord[]) => setAnalyticsRecords(docs), lim: 80},
    ] as const;

    cfCollections.forEach((cfg) => {
      const qRef = query(collection(db, cfg.name), where('ownerId', '==', uid), limit(cfg.lim));
      unsubs.push(
        onSnapshot(
          qRef,
          (snap) => {
            if (!active) return;
            const rows = snap.docs.map((d) => ({id: d.id, ...d.data()})) as never;
            cfg.setter(rows);
          },
          (err) => handleListenerError(err, cfg.name)
        )
      );
    });

    const qAiCfg = query(collection(db, 'aiProviderConfigs'), where('ownerId', '==', uid), limit(5));
    unsubs.push(
      onSnapshot(
        qAiCfg,
        (snap) => {
          if (!active) return;
          const first = snap.docs[0];
          setAiProviderConfig(
            first ? ({id: first.id, ...(first.data() as Omit<AIProviderConfig, 'id'>)}) : null
          );
        },
        (err) => handleListenerError(err, 'aiProviderConfigs')
      )
    );

    return () => {
      active = false;
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, user?.displayName, isOnline]);

  const importLocalDraftsToCloud = useCallback(async () => {
    if (!uid || !pendingLocalImport) return;
    await runMutation(async () => {
      const restored = buildRestoredWorkspaceFromBackup(
        pendingLocalImport,
        uid,
        projects,
        wallets
      );
      const existingProjectIds = new Set(projects.map((p) => p.id));
      const existingWalletIds = new Set(wallets.map((w) => w.id));
      const existingTaskIds = new Set(tasks.map((t) => t.id));
      const existingContactIds = new Set(contacts.map((c) => c.id));
      const existingTxIds = new Set(transactions.map((tx) => tx.id));

      const parentOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      restored.projects
        .filter((p) => !existingProjectIds.has(p.id))
        .forEach(({id, ...pData}) => {
          parentOps.push((batch) =>
            batch.set(doc(db, 'projects', id), {
              ...pData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        });
      restored.wallets
        .filter((w) => !existingWalletIds.has(w.id))
        .forEach(({id, ...wData}) => {
          parentOps.push((batch) =>
            batch.set(doc(db, 'wallets', id), {
              ...wData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        });
      if (parentOps.length > 0) await commitWriteOps(parentOps);

      const childOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      restored.tasks
        .filter((t) => !existingTaskIds.has(t.id))
        .forEach(({id, ...tData}) => {
          childOps.push((batch) =>
            batch.set(doc(db, 'tasks', id), {
              ...tData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        });
      restored.transactions
        .filter((tx) => !existingTxIds.has(tx.id))
        .forEach(({id, ...txData}) => {
          childOps.push((batch) =>
            batch.set(doc(db, 'transactions', id), {
              ...txData,
              createdAt: serverTimestamp(),
            })
          );
        });
      restored.contacts
        .filter((c) => !existingContactIds.has(c.id))
        .forEach(({id, ...cData}) => {
          childOps.push((batch) =>
            batch.set(doc(db, 'contacts', id), {
              ...cData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        });
      if (childOps.length > 0) await commitWriteOps(childOps);

      setLocalDirtyMeta(false);
      setPendingLocalImport(null);
      showToast('Merged offline local drafts into your cloud workspace.');
    });
  }, [uid, pendingLocalImport, projects, wallets, tasks, contacts, transactions, runMutation, showToast]);

  const dismissPendingLocalImport = useCallback(() => {
    setLocalDirtyMeta(false);
    setPendingLocalImport(null);
  }, []);

  const retryCloudSync = useCallback(async () => {
    const status = await testFirestoreConnection();
    setSyncState((prev) => ({
      ...prev,
      status: status === 'online' ? 'synced' : 'offline',
      lastError: status === 'online' ? undefined : 'Network unavailable.',
    }));
    showToast(status === 'online' ? 'Cloud connection verified.' : 'Still offline — local cache active.');
  }, [showToast]);

  const handleSignOut = useCallback(() => {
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
    setPendingLocalImport(null);
    void logout();
    setHasWorkspaceToken(false);
    setSyncState({mode: 'local', status: isOnline ? 'synced' : 'offline', pendingOps: 0});
    showToast('Signed out');
  }, [isOnline, showToast]);

  return {
    user,
    uid,
    authReady,
    hasWorkspaceToken,
    setHasWorkspaceToken,
    syncState,
    runMutation,
    retryCloudSync,
    pendingLocalImport,
    importLocalDraftsToCloud,
    dismissPendingLocalImport,
    handleSignOut,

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
    setAnalyticsRecords,
    contentRevisions,
    setContentRevisions,
    aiProviderConfig,
    setAiProviderConfig,
    queuePaused,
    setQueuePaused,
  };
}
