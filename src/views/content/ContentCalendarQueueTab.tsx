import React, {useMemo, useState} from 'react';
import {
  CheckCircle2,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import {
  ContentItem,
  ContentPlatform,
  ContentVariant,
  PublicationHistoryRecord,
  PublishingChannel,
  PublishingJob,
  RecurrenceRule,
} from '../../types/contentFactory';
import {Project} from '../../types/projectos';
import {
  COMMON_TIMEZONES,
  formatEpochInTimeZone,
  getPlatformSpec,
  toUtcEpochAndIso,
} from '../../lib/contentAdapters';

interface ContentCalendarQueueTabProps {
  projects: Project[];
  contentItems: ContentItem[];
  variants: ContentVariant[];
  channels: PublishingChannel[];
  jobs: PublishingJob[];
  history: PublicationHistoryRecord[];
  defaultTimezone: string;
  queuePaused: boolean;
  onToggleQueuePaused: () => void;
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
}

export const ContentCalendarQueueTab: React.FC<ContentCalendarQueueTabProps> = ({
  projects,
  contentItems,
  variants,
  channels,
  jobs,
  history,
  defaultTimezone,
  queuePaused,
  onToggleQueuePaused,
  onRescheduleJob,
  onBulkSchedule,
  onUpdateJobStatus,
  onDispatchDueJobs,
}) => {
  const [calendarView, setCalendarView] = useState<'day' | 'week' | 'month'>('week');
  const [anchorDate, setAnchorDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [timezone, setTimezone] = useState(defaultTimezone || 'UTC');
  const [filterProject, setFilterProject] = useState('all');
  const [filterChannel, setFilterChannel] = useState('all');
  const [draggedJobId, setDraggedJobId] = useState<string | null>(null);

  const [bulkOpen, setBulkOpen] = useState(false);
  const [selectedBulkVariantIds, setSelectedBulkVariantIds] = useState<string[]>([]);
  const [bulkChannelId, setBulkChannelId] = useState(channels[0]?.id || '');
  const [bulkStart, setBulkStart] = useState(() => new Date(Date.now() + 3600_000).toISOString().slice(0, 16));
  const [bulkIntervalHours, setBulkIntervalHours] = useState(24);
  const [bulkRecurrence, setBulkRecurrence] = useState<RecurrenceRule>('none');

  const [manualModalJob, setManualModalJob] = useState<PublishingJob | null>(null);
  const [manualUrl, setManualUrl] = useState('');
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [dispatchFeedback, setDispatchFeedback] = useState('');

  const filteredJobs = useMemo(() => {
    return jobs
      .filter((j) => {
        if (filterProject !== 'all' && j.projectId !== filterProject) return false;
        if (filterChannel !== 'all' && j.channelId !== filterChannel) return false;
        return true;
      })
      .sort((a, b) => a.scheduledEpochMs - b.scheduledEpochMs);
  }, [jobs, filterProject, filterChannel]);

  const calendarDays = useMemo(() => {
    const base = new Date(`${anchorDate}T00:00:00Z`);
    if (calendarView === 'day') {
      return [anchorDate];
    }
    if (calendarView === 'week') {
      const days: string[] = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(base.getTime() + i * 86400_000);
        days.push(d.toISOString().slice(0, 10));
      }
      return days;
    }
    // Month view: 30 days starting from 1st of anchor month
    const first = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1));
    const days: string[] = [];
    const month = first.getUTCMonth();
    const cur = new Date(first);
    while (cur.getUTCMonth() === month) {
      days.push(cur.toISOString().slice(0, 10));
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return days;
  }, [anchorDate, calendarView]);

  const handleDropOnDay = async (targetDateStr: string) => {
    if (!draggedJobId) return;
    const job = jobs.find((j) => j.id === draggedJobId);
    setDraggedJobId(null);
    if (!job) return;
    const existingTime = formatEpochInTimeZone(job.scheduledEpochMs, timezone).slice(11, 16) || '09:00';
    const {epochMs, iso} = toUtcEpochAndIso(`${targetDateStr}T${existingTime}`, timezone);
    await onRescheduleJob(job, epochMs, iso, timezone);
  };

  const handleDispatch = async (jobId?: string) => {
    setDispatchBusy(true);
    setDispatchFeedback('');
    try {
      await onDispatchDueJobs(jobId);
    } catch (err) {
      setDispatchFeedback(err instanceof Error ? err.message : 'Queue dispatch failed.');
    } finally {
      setDispatchBusy(false);
    }
  };

  const approvedVariants = variants.filter((v) => v.workflowStatus === 'APPROVED');

  return (
    <div className="space-y-6">
      {/* Calendar Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-0.5">
            {(['day', 'week', 'month'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setCalendarView(mode)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${
                  calendarView === mode
                    ? 'bg-indigo-500 text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <input
            type="date"
            value={anchorDate}
            onChange={(e) => setAnchorDate(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs font-mono text-[var(--text-primary)]"
          />

          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>

          <select
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={filterChannel}
            onChange={(e) => setFilterChannel(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="all">All Channels</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setBulkOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            Bulk Schedule
          </button>
          <button
            type="button"
            onClick={onToggleQueuePaused}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] whitespace-nowrap"
          >
            {queuePaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {queuePaused ? 'Resume Queue' : 'Pause Queue'}
          </button>
          <button
            type="button"
            disabled={dispatchBusy || queuePaused}
            onClick={() => void handleDispatch()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-45 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            {dispatchBusy ? 'Dispatching…' : 'Dispatch Due Jobs'}
          </button>
        </div>
      </div>

      {dispatchFeedback && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-300">
          {dispatchFeedback}
        </div>
      )}

      {bulkOpen && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Bulk Schedule Approved Variants
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={bulkChannelId || channels[0]?.id || ''}
              onChange={(e) => setBulkChannelId(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName} ({getPlatformSpec(c.platform).shortLabel})
                </option>
              ))}
            </select>
            <input
              type="datetime-local"
              value={bulkStart}
              onChange={(e) => setBulkStart(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
            />
            <input
              type="number"
              min={1}
              max={720}
              value={bulkIntervalHours}
              onChange={(e) => setBulkIntervalHours(Number(e.target.value) || 24)}
              placeholder="Interval hours"
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
            />
            <select
              value={bulkRecurrence}
              onChange={(e) => setBulkRecurrence(e.target.value as RecurrenceRule)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="none">One-time</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          <div className="max-h-40 overflow-y-auto divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)] rounded-xl">
            {approvedVariants.length === 0 ? (
              <p className="p-3 text-xs text-[var(--text-muted)]">
                Approve variants in Content Editor first to bulk-schedule them.
              </p>
            ) : (
              approvedVariants.map((v) => {
                const checked = selectedBulkVariantIds.includes(v.id);
                return (
                  <label
                    key={v.id}
                    className="flex items-center gap-2.5 p-2.5 text-xs cursor-pointer hover:bg-white/5"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setSelectedBulkVariantIds((prev) =>
                          e.target.checked ? [...prev, v.id] : prev.filter((id) => id !== v.id)
                        );
                      }}
                      className="accent-indigo-500"
                    />
                    <span className="font-mono text-[var(--text-muted)]">{v.platform}</span>
                    <span className="text-[var(--text-primary)] truncate">
                      {v.title || v.body.slice(0, 60)}
                    </span>
                  </label>
                );
              })
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setBulkOpen(false)}
              className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-muted)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedBulkVariantIds.length === 0 || !(bulkChannelId || channels[0]?.id)}
              onClick={() => {
                void onBulkSchedule({
                  variantIds: selectedBulkVariantIds,
                  channelId: bulkChannelId || channels[0]?.id || '',
                  startDateTime: bulkStart,
                  intervalHours: bulkIntervalHours,
                  timezone,
                  recurrenceRule: bulkRecurrence,
                });
                setSelectedBulkVariantIds([]);
                setBulkOpen(false);
              }}
              className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-45"
            >
              Schedule {selectedBulkVariantIds.length} Item(s)
            </button>
          </div>
        </div>
      )}

      {/* Drag-and-Drop Calendar Grid */}
      <div
        className={`grid gap-3 ${
          calendarView === 'day'
            ? 'grid-cols-1'
            : calendarView === 'week'
            ? 'grid-cols-1 md:grid-cols-7'
            : 'grid-cols-2 sm:grid-cols-5 lg:grid-cols-7'
        }`}
      >
        {calendarDays.map((dayStr) => {
          const dayJobs = filteredJobs.filter((j) =>
            formatEpochInTimeZone(j.scheduledEpochMs, timezone).startsWith(dayStr)
          );
          return (
            <div
              key={dayStr}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => void handleDropOnDay(dayStr)}
              className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-3 min-h-[128px] flex flex-col gap-2"
            >
              <div className="text-[11px] font-mono font-semibold text-[var(--text-muted)] tabular-nums">
                {dayStr}
              </div>
              <div className="space-y-1.5">
                {dayJobs.map((job) => {
                  const item = contentItems.find((i) => i.id === job.contentItemId);
                  return (
                    <div
                      key={job.id}
                      draggable
                      onDragStart={() => setDraggedJobId(job.id)}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2 cursor-grab active:cursor-grabbing"
                    >
                      <div className="text-[11px] font-medium text-[var(--text-primary)] truncate">
                        {item?.title || job.variantId}
                      </div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums mt-0.5">
                        {getPlatformSpec(job.platform as ContentPlatform).shortLabel} ·{' '}
                        {formatEpochInTimeZone(job.scheduledEpochMs, timezone).slice(11, 16)} ·{' '}
                        {job.status}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Publishing Queue Table */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Publishing Queue & State Machine
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Idempotent queue: DRAFT → REVIEW → APPROVED → SCHEDULED → PROCESSING → PUBLISHED
            </p>
          </div>
          <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
            {filteredJobs.length} job(s)
          </span>
        </div>

        {filteredJobs.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            No publishing jobs queued yet.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {filteredJobs.map((job) => {
              const item = contentItems.find((i) => i.id === job.contentItemId);
              const ch = channels.find((c) => c.id === job.channelId);
              return (
                <div
                  key={job.id}
                  className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {item?.title || job.variantId}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                      {ch?.displayName || job.platform} ·{' '}
                      {formatEpochInTimeZone(job.scheduledEpochMs, timezone)} ({timezone}) ·{' '}
                      {job.status} · retries {job.retryCount}/{job.maxRetries}
                      {job.recurrenceRule !== 'none' ? ` · ${job.recurrenceRule}` : ''}
                    </div>
                    {job.lastError && (
                      <div className="text-[11px] text-rose-400 truncate">{job.lastError}</div>
                    )}
                    {job.externalUrl && (
                      <div className="text-[11px] font-mono text-emerald-400 truncate">
                        {job.externalUrl}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {job.status === 'REQUIRES_MANUAL_ACTION' && (
                      <button
                        type="button"
                        onClick={() => {
                          setManualModalJob(job);
                          setManualUrl('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/30 whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Complete Manual Post
                      </button>
                    )}
                    {job.status === 'FAILED' && (
                      <button
                        type="button"
                        onClick={() => void onUpdateJobStatus(job, 'RETRY')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5 whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Queue Retry
                      </button>
                    )}
                    {(job.status === 'SCHEDULED' || job.status === 'APPROVED') && (
                      <button
                        type="button"
                        onClick={() => void handleDispatch(job.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-indigo-400 hover:bg-white/5 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Dispatch Now
                      </button>
                    )}
                    {job.status !== 'PUBLISHED' && job.status !== 'CANCELLED' && (
                      <button
                        type="button"
                        onClick={() => void onUpdateJobStatus(job, 'CANCELLED')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-rose-400 whitespace-nowrap"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Execution History Log */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Publication Execution Log
        </h3>
        {history.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No execution transitions recorded yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--border-hairline)] max-h-64 overflow-y-auto">
            {history.slice(0, 25).map((h) => (
              <li key={h.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <span className="font-mono text-indigo-400">{h.action}</span>{' '}
                  <span className="text-[var(--text-primary)]">{h.detail}</span>
                </div>
                <span className="font-mono text-[11px] text-[var(--text-muted)] whitespace-nowrap shrink-0 tabular-nums">
                  {formatEpochInTimeZone(h.recordedAtMs, timezone)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Manual Publication Confirmation Modal */}
      {manualModalJob && (
        <div className="fixed inset-0 z-50 bg-black/70 grid place-items-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4 shadow-2xl">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Confirm Manual Publication
            </h3>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              {getPlatformSpec(manualModalJob.platform).manualInstructions ||
                'Confirm only after manually publishing this variant in the target platform interface.'}
            </p>
            <input
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="Optional published post URL (https://...)"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualModalJob(null)}
                className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = manualModalJob;
                  setManualModalJob(null);
                  void onUpdateJobStatus(target, 'PUBLISHED', manualUrl.trim() || undefined);
                }}
                className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                Mark Published
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
