import React, {useState} from 'react';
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
} from '../types/contentFactory';
import {Project} from '../types/projectos';
import {ContentOverviewTab} from './content/ContentOverviewTab';
import {ContentLibraryTab} from './content/ContentLibraryTab';
import {ContentEditorTab} from './content/ContentEditorTab';
import {ContentCalendarQueueTab} from './content/ContentCalendarQueueTab';
import {ContentChannelsTab} from './content/ContentChannelsTab';
import {ContentAutomationTab} from './content/ContentAutomationTab';
import {ContentAnalyticsTab} from './content/ContentAnalyticsTab';
import {ContentSettingsTab} from './content/ContentSettingsTab';

type ContentFactoryTab =
  | 'overview'
  | 'library'
  | 'editor'
  | 'calendar'
  | 'channels'
  | 'automation'
  | 'analytics'
  | 'settings';

interface ContentFactoryViewProps {
  ownerId: string;
  projects: Project[];
  campaigns: Campaign[];
  contentItems: ContentItem[];
  variants: ContentVariant[];
  mediaAssets: MediaAsset[];
  channels: PublishingChannel[];
  jobs: PublishingJob[];
  rules: AutomationRule[];
  executions: AutomationExecution[];
  history: PublicationHistoryRecord[];
  analytics: AnalyticsRecord[];
  revisions: ContentRevision[];
  aiConfig: AIProviderConfig | null;
  defaultTimezone: string;
  queuePaused: boolean;
  onToggleQueuePaused: () => void;
  onCreateItem: (payload: {
    projectId: string;
    campaignId?: string;
    title: string;
    body: string;
    contentType: ContentSourceType;
    topic: string;
    tags: string[];
    isTemplate: boolean;
  }) => Promise<string | void>;
  onSaveSourceItem: (item: ContentItem, revisionNote: string) => Promise<void>;
  onDuplicateItem: (item: ContentItem, asDraftFromTemplate?: boolean) => Promise<void>;
  onToggleArchiveItem: (item: ContentItem) => Promise<void>;
  onLoadRevisions: (itemId: string) => Promise<void>;
  onCreateCampaign: (payload: {
    projectId: string;
    name: string;
    objective: string;
    startDate: string;
    endDate: string;
  }) => Promise<void>;
  onSaveVariant: (variant: ContentVariant) => Promise<void>;
  onUploadMediaFile: (file: File, projectId: string, contentItemId?: string) => Promise<MediaAsset>;
  onAddMediaUrl: (payload: {
    projectId: string;
    contentItemId?: string;
    name: string;
    mediaType: ContentMediaType;
    sourceUrl: string;
    altText: string;
  }) => Promise<MediaAsset>;
  onEnqueuePublishingJob: (payload: {
    variant: ContentVariant;
    channel: PublishingChannel;
    scheduledAtIso: string;
    scheduledEpochMs: number;
    timezone: string;
    recurrenceRule: RecurrenceRule;
  }) => Promise<void>;
  onRescheduleJob: (job: PublishingJob, newEpochMs: number, newIso: string, tz: string) => Promise<void>;
  onBulkSchedule: (payload: {
    variantIds: string[];
    channelId: string;
    startDateTime: string;
    intervalHours: number;
    timezone: string;
    recurrenceRule: RecurrenceRule;
  }) => Promise<void>;
  onUpdateJobStatus: (
    job: PublishingJob,
    status: PublishingJob['status'],
    externalUrl?: string
  ) => Promise<void>;
  onDispatchDueJobs: (jobId?: string) => Promise<void>;
  onCreateChannel: (payload: {
    projectId: string;
    platform: ContentPlatform;
    displayName: string;
    accountHandle: string;
    externalAccountId: string;
  }) => Promise<PublishingChannel>;
  onUpdateChannel: (channelId: string, patch: Partial<PublishingChannel>) => Promise<void>;
  onDeleteChannel: (channelId: string) => Promise<void>;
  onCreateRule: (payload: Omit<AutomationRule, 'id' | 'ownerId' | 'schemaVersion'>) => Promise<void>;
  onUpdateRule: (ruleId: string, patch: Partial<AutomationRule>) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
  onRunRuleManually: (rule: AutomationRule) => Promise<void>;
  onSaveAiConfig: (patch: Partial<AIProviderConfig>) => Promise<void>;
}

const TABS: Array<{id: ContentFactoryTab; label: string}> = [
  {id: 'overview', label: 'Overview'},
  {id: 'library', label: 'Library'},
  {id: 'editor', label: 'Editor'},
  {id: 'calendar', label: 'Calendar & Queue'},
  {id: 'channels', label: 'Channels'},
  {id: 'automation', label: 'Automation'},
  {id: 'analytics', label: 'Analytics'},
  {id: 'settings', label: 'AI & Backend'},
];

export const ContentFactoryView: React.FC<ContentFactoryViewProps> = ({
  ownerId,
  projects,
  campaigns,
  contentItems,
  variants,
  mediaAssets,
  channels,
  jobs,
  rules,
  executions,
  history,
  analytics,
  revisions,
  aiConfig,
  defaultTimezone,
  queuePaused,
  onToggleQueuePaused,
  onCreateItem,
  onSaveSourceItem,
  onDuplicateItem,
  onToggleArchiveItem,
  onLoadRevisions,
  onCreateCampaign,
  onSaveVariant,
  onUploadMediaFile,
  onAddMediaUrl,
  onEnqueuePublishingJob,
  onRescheduleJob,
  onBulkSchedule,
  onUpdateJobStatus,
  onDispatchDueJobs,
  onCreateChannel,
  onUpdateChannel,
  onDeleteChannel,
  onCreateRule,
  onUpdateRule,
  onDeleteRule,
  onRunRuleManually,
  onSaveAiConfig,
}) => {
  const [activeTab, setActiveTab] = useState<ContentFactoryTab>('overview');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(
    contentItems[0]?.id || null
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-400">Native Production Pipeline</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Content Factory
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Centralized content source library, platform variants, calendar queue, native rules, and official API publishing.
          </p>
        </div>
      </div>

      <nav
        aria-label="Content Factory modules"
        className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--border-hairline)] pb-3"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === t.id
                ? 'bg-indigo-500 text-white'
                : 'text-[var(--text-muted)] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[var(--text-primary)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {activeTab === 'overview' && (
        <ContentOverviewTab
          projects={projects}
          contentItems={contentItems}
          jobs={jobs}
          channels={channels}
          executions={executions}
          timezone={defaultTimezone}
          queuePaused={queuePaused}
          onToggleQueuePaused={onToggleQueuePaused}
          onGoToTab={(tab) => setActiveTab(tab)}
        />
      )}

      {activeTab === 'library' && (
        <ContentLibraryTab
          projects={projects}
          campaigns={campaigns}
          contentItems={contentItems}
          variants={variants}
          jobs={jobs}
          revisions={revisions}
          onCreateItem={async (payload) => {
            const created = await onCreateItem(payload);
            if (created) setSelectedItemId(created);
            return created;
          }}
          onDuplicateItem={onDuplicateItem}
          onToggleArchiveItem={onToggleArchiveItem}
          onCreateCampaign={onCreateCampaign}
          onOpenInEditor={(itemId) => {
            setSelectedItemId(itemId);
            setActiveTab('editor');
          }}
          onLoadRevisions={onLoadRevisions}
        />
      )}

      {activeTab === 'editor' && (
        <ContentEditorTab
          ownerId={ownerId}
          contentItems={contentItems}
          selectedItemId={selectedItemId}
          variants={variants}
          mediaAssets={mediaAssets}
          channels={channels}
          aiConfig={aiConfig}
          defaultTimezone={defaultTimezone}
          onSelectItem={setSelectedItemId}
          onSaveSourceItem={onSaveSourceItem}
          onSaveVariant={onSaveVariant}
          onUploadMediaFile={onUploadMediaFile}
          onAddMediaUrl={onAddMediaUrl}
          onEnqueuePublishingJob={onEnqueuePublishingJob}
        />
      )}

      {activeTab === 'calendar' && (
        <ContentCalendarQueueTab
          projects={projects}
          contentItems={contentItems}
          variants={variants}
          channels={channels}
          jobs={jobs}
          history={history}
          defaultTimezone={defaultTimezone}
          queuePaused={queuePaused}
          onToggleQueuePaused={onToggleQueuePaused}
          onRescheduleJob={onRescheduleJob}
          onBulkSchedule={onBulkSchedule}
          onUpdateJobStatus={onUpdateJobStatus}
          onDispatchDueJobs={onDispatchDueJobs}
        />
      )}

      {activeTab === 'channels' && (
        <ContentChannelsTab
          projects={projects}
          channels={channels}
          onCreateChannel={onCreateChannel}
          onUpdateChannel={onUpdateChannel}
          onDeleteChannel={onDeleteChannel}
        />
      )}

      {activeTab === 'automation' && (
        <ContentAutomationTab
          projects={projects}
          rules={rules}
          executions={executions}
          onCreateRule={onCreateRule}
          onUpdateRule={onUpdateRule}
          onDeleteRule={onDeleteRule}
          onRunRuleManually={onRunRuleManually}
        />
      )}

      {activeTab === 'analytics' && (
        <ContentAnalyticsTab
          projects={projects}
          campaigns={campaigns}
          channels={channels}
          jobs={jobs}
          analytics={analytics}
        />
      )}

      {activeTab === 'settings' && (
        <ContentSettingsTab aiConfig={aiConfig} onSaveAiConfig={onSaveAiConfig} />
      )}
    </div>
  );
};
