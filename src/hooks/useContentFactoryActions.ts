import {useEffect} from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {getDownloadURL, ref, uploadBytes} from 'firebase/storage';
import {db, OperationType, handleFirestoreError, storage} from '../lib/firebase';
import {
  computeIdempotencyKey,
  getPlatformSpec,
  resolveInitialJobStatus,
  toUtcEpochAndIso,
  validateVariantForPlatform,
} from '../lib/contentAdapters';
import {evaluateAutomationRule} from '../lib/automationEngine';
import {
  broadcastAutomationExecution,
  releaseAutomationLock,
  subscribeAutomationBroadcast,
  tryAcquireAutomationLock,
} from '../lib/automationCoordination';
import {triggerServerPublishingRun} from '../lib/contentBackendClient';
import {makeEntityId, safeDocId} from '../lib/driveBackupRestore';
import {commitWriteOps} from './useWorkspaceSync';
import {ActivityType, Project} from '../types/projectos';
import {
  AIProviderConfig,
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
} from '../types/contentFactory';

interface ContentFactoryHookParams {
  uid: string | null;
  timezone: string;
  allProjects: Project[];
  contentItems: ContentItem[];
  setContentItems: React.Dispatch<React.SetStateAction<ContentItem[]>>;
  contentVariants: ContentVariant[];
  setContentVariants: React.Dispatch<React.SetStateAction<ContentVariant[]>>;
  mediaAssets: MediaAsset[];
  setMediaAssets: React.Dispatch<React.SetStateAction<MediaAsset[]>>;
  publishingChannels: PublishingChannel[];
  setPublishingChannels: React.Dispatch<React.SetStateAction<PublishingChannel[]>>;
  publishingJobs: PublishingJob[];
  setPublishingJobs: React.Dispatch<React.SetStateAction<PublishingJob[]>>;
  automationRules: AutomationRule[];
  setAutomationRules: React.Dispatch<React.SetStateAction<AutomationRule[]>>;
  automationExecutions: AutomationExecution[];
  setAutomationExecutions: React.Dispatch<React.SetStateAction<AutomationExecution[]>>;
  setPublicationHistory: React.Dispatch<React.SetStateAction<PublicationHistoryRecord[]>>;
  setCampaigns: React.Dispatch<React.SetStateAction<Campaign[]>>;
  setContentRevisions: React.Dispatch<React.SetStateAction<ContentRevision[]>>;
  aiProviderConfig: AIProviderConfig | null;
  setAiProviderConfig: React.Dispatch<React.SetStateAction<AIProviderConfig | null>>;
  queuePaused: boolean;
  setQueuePaused: React.Dispatch<React.SetStateAction<boolean>>;
  runMutation: <T>(fn: () => Promise<T>, options?: {retry?: boolean}) => Promise<T>;
  logActivity: (type: ActivityType, title: string, detail: string, projectId?: string) => Promise<void>;
  showToast: (msg: string) => void;
}

export function useContentFactoryActions(params: ContentFactoryHookParams) {
  const {
    uid,
    timezone,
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
  } = params;

  // Multi-tab automation state broadcast sync
  useEffect(() => {
    return subscribeAutomationBroadcast((evt) => {
      if (evt.ownerId !== (uid || 'local')) return;
      setAutomationRules((prev) =>
        prev.map((r) =>
          r.id === evt.ruleId
            ? {
                ...r,
                lastExecutedAtIso: evt.executedAtIso,
                executionCount: Math.max(r.executionCount, evt.nextExecutionCount),
              }
            : r
        )
      );
    });
  }, [uid, setAutomationRules]);

  const recordPublicationEvent = async (
    entry: Omit<PublicationHistoryRecord, 'id' | 'ownerId' | 'schemaVersion'>
  ) => {
    const id = makeEntityId('phist');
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
      await runMutation(() =>
        setDoc(doc(db, 'publicationHistory', id), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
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
    const id = makeEntityId('citem');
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
        await runMutation(() =>
          setDoc(doc(db, 'contentItems', id), {
            ...docData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `contentItems/${id}`);
      }
    }
    await logActivity('content', item.title, 'Created source content item', item.projectId);
    showToast('Source content created');
    return id;
  };

  const handleSaveSourceItem = async (item: ContentItem, revisionNote: string) => {
    const revId = makeEntityId('crev');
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
        await runMutation(async () => {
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
        await runMutation(() =>
          updateDoc(doc(db, 'contentItems', item.id), {
            archived: nextArchived,
            updatedAt: serverTimestamp(),
          })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `contentItems/${item.id}`);
      }
    }
    showToast(nextArchived ? 'Content archived' : 'Content restored');
  };

  const handleLoadRevisions = async (itemId: string) => {
    if (!uid) return;
    try {
      const snap = await runMutation(() =>
        getDocs(query(collection(db, 'contentItems', itemId, 'revisions'), limit(20)))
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
    const id = makeEntityId('camp');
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
        await runMutation(() =>
          setDoc(doc(db, 'campaigns', id), {
            ...data,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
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
        await runMutation(() =>
          exists
            ? updateDoc(doc(db, 'contentVariants', validId), {
                ...payload,
                updatedAt: serverTimestamp(),
              })
            : setDoc(doc(db, 'contentVariants', validId), {
                ...payload,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              })
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `contentVariants/${validId}`);
      }
    }
    showToast(
      `Saved ${getPlatformSpec(variant.platform).shortLabel} variant (${variant.workflowStatus})`
    );
  };

  const handleUploadMediaFile = async (
    file: File,
    projectId: string,
    contentItemId?: string
  ): Promise<MediaAsset> => {
    if (!uid) {
      throw new Error('Sign in with Google to upload media assets into Firebase Storage.');
    }
    const id = makeEntityId('med');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    const storagePath = `users/${uid}/content-media/${id}_${safeName}`;
    const storageRef = ref(storage, storagePath);
    const downloadUrl = await runMutation(async () => {
      await uploadBytes(storageRef, file, {contentType: file.type || 'application/octet-stream'});
      return getDownloadURL(storageRef);
    });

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
    await runMutation(() =>
      setDoc(doc(db, 'mediaAssets', id), {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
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
    const id = makeEntityId('med');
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
      await runMutation(() =>
        setDoc(doc(db, 'mediaAssets', id), {
          ...docData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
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
    const id = makeEntityId('pjob');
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
        await runMutation(() =>
          setDoc(doc(db, 'publishingJobs', id), {
            ...docData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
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
        await runMutation(() =>
          updateDoc(doc(db, 'publishingJobs', job.id), {
            scheduledEpochMs: epochInt,
            scheduledAtIso: newIso,
            timezone: tz,
            updatedAt: serverTimestamp(),
          })
        );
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
        await runMutation(() =>
          updateDoc(doc(db, 'publishingJobs', job.id), {
            status,
            ...(externalUrl ? {externalUrl: externalUrl.slice(0, 500)} : {}),
            ...(status === 'RETRY' ? {retryCount: job.retryCount + 1} : {}),
            updatedAt: serverTimestamp(),
          })
        );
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
      if (ops.length > 0) await runMutation(() => commitWriteOps(ops));
    } else {
      setPublishingJobs((prev) => prev.map((j) => ({...j, queuePaused: next})));
    }
    showToast(next ? 'Publishing queue paused' : 'Publishing queue resumed');
  };

  const handleDispatchDueJobs = async (jobId?: string) => {
    const res = await runMutation(() => triggerServerPublishingRun(jobId), {retry: false});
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
    const id = makeEntityId('chan');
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
        await runMutation(() =>
          setDoc(doc(db, 'publishingChannels', id), {
            ...docData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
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
      await runMutation(() =>
        updateDoc(doc(db, 'publishingChannels', channelId), {
          ...patch,
          updatedAt: serverTimestamp(),
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `publishingChannels/${channelId}`);
    }
  };

  const handleDeleteChannel = async (channelId: string) => {
    if (!uid) {
      setPublishingChannels((prev) => prev.filter((c) => c.id !== channelId));
    } else {
      try {
        await runMutation(() => deleteDoc(doc(db, 'publishingChannels', channelId)));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `publishingChannels/${channelId}`);
      }
    }
    showToast('Channel removed');
  };

  const handleCreateRule = async (
    payload: Omit<AutomationRule, 'id' | 'ownerId' | 'schemaVersion'>
  ) => {
    const id = makeEntityId('rule');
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
        await runMutation(() =>
          setDoc(doc(db, 'automationRules', id), {
            ...docData,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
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
      await runMutation(() =>
        updateDoc(doc(db, 'automationRules', ruleId), {
          ...patch,
          updatedAt: serverTimestamp(),
        })
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `automationRules/${ruleId}`);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (!uid) {
      setAutomationRules((prev) => prev.filter((r) => r.id !== ruleId));
    } else {
      try {
        await runMutation(() => deleteDoc(doc(db, 'automationRules', ruleId)));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `automationRules/${ruleId}`);
      }
    }
    showToast('Automation rule removed');
  };

  const handleRunRuleManually = async (rule: AutomationRule) => {
    const owner = uid || 'local';
    const lock = tryAcquireAutomationLock(owner, rule.id, 30_000);
    if (!lock.acquired || !lock.token) {
      showToast(lock.reason || 'Automation rule is already running.');
      return;
    }

    try {
      const latestRule = automationRules.find((r) => r.id === rule.id) || rule;
      const res = evaluateAutomationRule(
        latestRule,
        {
          ownerId: owner,
          projects: allProjects,
          contentItems,
          variants: contentVariants,
          mediaAssets,
          channels: publishingChannels,
          jobs: publishingJobs,
          recentExecutions: automationExecutions,
          timezone,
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
        await runMutation(() => commitWriteOps(ops));
      }

      if (res.execution.status === 'succeeded' && res.rulePatch.lastExecutedAtIso) {
        broadcastAutomationExecution({
          ownerId: owner,
          ruleId: rule.id,
          executedAtIso: res.rulePatch.lastExecutedAtIso,
          nextExecutionCount: res.rulePatch.executionCount ?? latestRule.executionCount + 1,
        });
      }

      for (const alert of res.internalAlerts) {
        await logActivity('content', alert.title, alert.detail, alert.projectId);
      }
      showToast(res.execution.summary);
    } finally {
      releaseAutomationLock(owner, rule.id, lock.token);
    }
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
      await runMutation(() =>
        aiProviderConfig
          ? updateDoc(doc(db, 'aiProviderConfigs', id), {
              ...payload,
              updatedAt: serverTimestamp(),
            })
          : setDoc(doc(db, 'aiProviderConfigs', id), {
              ...payload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
      );
    }
    showToast('AI configuration saved');
  };

  return {
    recordPublicationEvent,
    handleCreateContentItem,
    handleSaveSourceItem,
    handleDuplicateItem,
    handleToggleArchiveItem,
    handleLoadRevisions,
    handleCreateCampaign,
    handleSaveVariant,
    handleUploadMediaFile,
    handleAddMediaUrl,
    handleEnqueuePublishingJob,
    handleRescheduleJob,
    handleBulkSchedule,
    handleUpdateJobStatus,
    handleToggleQueuePaused,
    handleDispatchDueJobs,
    handleCreateChannel,
    handleUpdateChannel,
    handleDeleteChannel,
    handleCreateRule,
    handleUpdateRule,
    handleDeleteRule,
    handleRunRuleManually,
    handleSaveAiConfig,
  };
}
