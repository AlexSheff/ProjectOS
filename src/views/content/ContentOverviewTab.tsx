import React from 'react';
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Pause,
  Play,
  Radio,
  Sparkles,
} from 'lucide-react';
import {
  AutomationExecution,
  ContentItem,
  PublishingChannel,
  PublishingJob,
} from '../../types/contentFactory';
import {Project} from '../../types/projectos';
import {formatEpochInTimeZone, getPlatformSpec} from '../../lib/contentAdapters';

interface ContentOverviewTabProps {
  projects: Project[];
  contentItems: ContentItem[];
  jobs: PublishingJob[];
  channels: PublishingChannel[];
  executions: AutomationExecution[];
  timezone: string;
  queuePaused: boolean;
  onToggleQueuePaused: () => void;
  onGoToTab: (
    tab: 'library' | 'editor' | 'calendar' | 'channels' | 'automation' | 'analytics'
  ) => void;
}

export const ContentOverviewTab: React.FC<ContentOverviewTabProps> = ({
  projects,
  contentItems,
  jobs,
  channels,
  executions,
  timezone,
  queuePaused,
  onToggleQueuePaused,
  onGoToTab,
}) => {
  const draftJobs = jobs.filter((j) =>
    ['DRAFT', 'REVIEW', 'APPROVED'].includes(j.status)
  ).length;
  const scheduledJobs = jobs.filter((j) => j.status === 'SCHEDULED').length;
  const publishedJobs = jobs.filter((j) => j.status === 'PUBLISHED').length;
  const attentionJobs = jobs.filter((j) =>
    ['FAILED', 'RETRY', 'REQUIRES_MANUAL_ACTION'].includes(j.status)
  ).length;

  const upcomingJobs = [...jobs]
    .filter((j) =>
      ['SCHEDULED', 'APPROVED', 'RETRY', 'REQUIRES_MANUAL_ACTION'].includes(j.status)
    )
    .sort((a, b) => a.scheduledEpochMs - b.scheduledEpochMs)
    .slice(0, 6);

  const projectActivity = projects.map((proj) => {
    const items = contentItems.filter((i) => i.projectId === proj.id && !i.archived).length;
    const queued = jobs.filter(
      (j) =>
        j.projectId === proj.id &&
        ['SCHEDULED', 'APPROVED', 'PROCESSING', 'RETRY'].includes(j.status)
    ).length;
    const published = jobs.filter(
      (j) => j.projectId === proj.id && j.status === 'PUBLISHED'
    ).length;
    return {project: proj, items, queued, published};
  });

  const connectedChannels = channels.filter((c) => c.status === 'connected').length;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Drafts & Review</div>
          <div className="mt-2 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {draftJobs}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] font-mono tabular-nums">
            {contentItems.filter((i) => !i.archived).length} source items
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Scheduled</div>
          <div className="mt-2 font-mono text-2xl font-bold text-indigo-500 dark:text-indigo-300 tabular-nums">
            {scheduledJobs}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {queuePaused ? 'Queue paused' : 'Queue active'}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Published</div>
          <div className="mt-2 font-mono text-2xl font-bold text-emerald-500 dark:text-emerald-300 tabular-nums">
            {publishedJobs}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">Confirmed outputs</div>
        </div>
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Failed / Manual</div>
          <div className="mt-2 font-mono text-2xl font-bold text-amber-500 dark:text-amber-300 tabular-nums">
            {attentionJobs}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">Needs review or manual post</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className="lg:col-span-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Upcoming Publishing Calendar
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Timezone: <span className="font-mono">{timezone}</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleQueuePaused}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5 whitespace-nowrap shrink-0"
              >
                {queuePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{queuePaused ? 'Resume Queue' : 'Pause Queue'}</span>
              </button>
              <button
                type="button"
                onClick={() => onGoToTab('calendar')}
                className="rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 whitespace-nowrap shrink-0"
              >
                Open Calendar
              </button>
            </div>
          </div>

          {upcomingJobs.length === 0 ? (
            <div className="py-10 text-center space-y-2 border-t border-[var(--border-hairline)]">
              <CalendarClock className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
              <p className="text-sm text-[var(--text-muted)]">No scheduled publications queued yet.</p>
              <button
                type="button"
                onClick={() => onGoToTab('editor')}
                className="text-xs font-semibold text-indigo-400 hover:underline"
              >
                Create content and schedule variants
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-hairline)]">
              {upcomingJobs.map((job) => {
                const item = contentItems.find((i) => i.id === job.contentItemId);
                const spec = getPlatformSpec(job.platform);
                return (
                  <li key={job.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                        {item?.title || job.variantId}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums mt-0.5">
                        {spec.shortLabel} · {formatEpochInTimeZone(job.scheduledEpochMs, timezone)}
                      </div>
                    </div>
                    <span className="text-xs font-mono text-[var(--text-muted)] whitespace-nowrap shrink-0">
                      {job.status}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Queue & Channel Health
            </h2>
            <button
              type="button"
              onClick={() => onGoToTab('channels')}
              className="text-xs text-indigo-400 hover:underline whitespace-nowrap shrink-0"
            >
              Manage
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between py-2 border-b border-[var(--border-hairline)]">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                <Radio className="w-3.5 h-3.5" />
                Connected API Channels
              </span>
              <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
                {connectedChannels}/{channels.length}
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[var(--border-hairline)]">
              <span className="inline-flex items-center gap-2 text-[var(--text-muted)]">
                {queuePaused ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
                Worker Dispatch State
              </span>
              <span className="font-mono text-[var(--text-primary)]">
                {queuePaused ? 'PAUSED' : 'READY'}
              </span>
            </div>
            <div className="pt-1">
              <div className="text-xs font-medium text-[var(--text-primary)] mb-2">
                Configured Destinations
              </div>
              {channels.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No destinations added yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {channels.slice(0, 5).map((ch) => (
                    <li key={ch.id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-[var(--text-primary)]">{ch.displayName}</span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)] shrink-0">
                        {ch.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Project-Level Content Activity
          </h2>
          {projectActivity.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">
              Create a ProjectOS project first to scope content items and campaigns.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {projectActivity.slice(0, 6).map(({project, items, queued, published}) => (
                <div key={project.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {project.symbol} {project.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                      {items} items · {queued} queued · {published} published
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onGoToTab('library')}
                    className="text-xs text-indigo-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    Library
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Recent Automation Events
            </h2>
            <button
              type="button"
              onClick={() => onGoToTab('automation')}
              className="text-xs text-indigo-400 hover:underline whitespace-nowrap shrink-0"
            >
              Rules
            </button>
          </div>
          {executions.length === 0 ? (
            <div className="py-6 text-center space-y-1.5">
              <Sparkles className="w-5 h-5 mx-auto text-[var(--text-muted)]" />
              <p className="text-xs text-[var(--text-muted)]">No automation runs recorded yet.</p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-hairline)]">
              {executions.slice(0, 5).map((exec) => (
                <li key={exec.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                      <span>{exec.ruleName}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                      {exec.summary}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--text-muted)] whitespace-nowrap shrink-0">
                    {exec.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
