import React, {useState} from 'react';
import {BarChart3, RefreshCw} from 'lucide-react';
import {AnalyticsRecord, Campaign, PublishingChannel, PublishingJob} from '../../types/contentFactory';
import {Project} from '../../types/projectos';
import {requestOfficialAnalyticsSync} from '../../lib/contentBackendClient';
import {getPlatformSpec} from '../../lib/contentAdapters';

interface ContentAnalyticsTabProps {
  projects: Project[];
  campaigns: Campaign[];
  channels: PublishingChannel[];
  jobs: PublishingJob[];
  analytics: AnalyticsRecord[];
}

export const ContentAnalyticsTab: React.FC<ContentAnalyticsTabProps> = ({
  projects,
  campaigns,
  channels,
  jobs,
  analytics,
}) => {
  const [selectedProjectId, setSelectedProjectId] = useState(projects[0]?.id || 'all');
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');

  const filteredAnalytics = analytics.filter(
    (a) => selectedProjectId === 'all' || a.projectId === selectedProjectId
  );

  const totals = filteredAnalytics.reduce(
    (acc, r) => ({
      impressions: acc.impressions + (r.impressions || 0),
      reach: acc.reach + (r.reach || 0),
      engagement: acc.engagement + (r.engagement || 0),
      clicks: acc.clicks + (r.clicks || 0),
      videoViews: acc.videoViews + (r.videoViews || 0),
      failuresCount: acc.failuresCount + (r.failuresCount || 0),
    }),
    {impressions: 0, reach: 0, engagement: 0, clicks: 0, videoViews: 0, failuresCount: 0}
  );

  const failedQueueJobs = jobs.filter(
    (j) =>
      j.status === 'FAILED' &&
      (selectedProjectId === 'all' || j.projectId === selectedProjectId)
  ).length;

  const handleSyncAnalytics = async () => {
    const targetProject =
      selectedProjectId !== 'all' ? selectedProjectId : projects[0]?.id;
    if (!targetProject) return;
    setSyncBusy(true);
    setSyncMessage('');
    try {
      const res = await requestOfficialAnalyticsSync({projectId: targetProject});
      setSyncMessage(`Synced ${res.synced} official platform analytics record(s).`);
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'Unable to sync official analytics.');
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Official API Analytics & Attribution
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Displays metrics retrieved strictly from official platform APIs alongside source API name, retrieval timestamp, and platform reporting delay notices.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={syncBusy || projects.length === 0}
            onClick={() => void handleSyncAnalytics()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-45 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {syncBusy ? 'Syncing…' : 'Sync Official APIs'}
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-300">
          {syncMessage}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {label: 'Impressions', value: totals.impressions},
          {label: 'Reach', value: totals.reach},
          {label: 'Engagement', value: totals.engagement},
          {label: 'Clicks', value: totals.clicks},
          {label: 'Video Views', value: totals.videoViews},
          {label: 'Queue Failures', value: Math.max(totals.failuresCount, failedQueueJobs)},
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4"
          >
            <div className="text-xs text-[var(--text-muted)]">{kpi.label}</div>
            <div className="mt-1.5 font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums">
              {kpi.value.toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Channel & Campaign Analytics Records
        </h3>
        {filteredAnalytics.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <BarChart3 className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
            <p className="text-sm text-[var(--text-muted)]">
              No official analytics snapshots fetched yet. Connect an analytics-capable channel (Facebook Page, Instagram, YouTube, X, LinkedIn, Pinterest) and run Sync Official APIs.
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Note: Telegram Bot API and deprecated Facebook Groups do not provide automated analytics retrieval.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-2 pr-3 font-semibold">Channel</th>
                  <th className="py-2 px-3 font-semibold">Campaign</th>
                  <th className="py-2 px-3 font-semibold">Source API</th>
                  <th className="py-2 px-3 font-semibold text-right">Impr.</th>
                  <th className="py-2 px-3 font-semibold text-right">Reach</th>
                  <th className="py-2 px-3 font-semibold text-right">Engage</th>
                  <th className="py-2 px-3 font-semibold text-right">Clicks</th>
                  <th className="py-2 pl-3 font-semibold">Fetched & Delay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {filteredAnalytics.map((r) => {
                  const ch = channels.find((c) => c.id === r.channelId);
                  const camp = campaigns.find((c) => c.id === r.campaignId);
                  return (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                        {ch?.displayName || getPlatformSpec(r.platform).label}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-muted)]">
                        {camp?.name || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[var(--text-muted)]">
                        {r.sourceApi}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right tabular-nums">
                        {r.impressions.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right tabular-nums">
                        {r.reach.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right tabular-nums">
                        {r.engagement.toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right tabular-nums">
                        {r.clicks.toLocaleString()}
                      </td>
                      <td className="py-2.5 pl-3 text-[var(--text-muted)]">
                        <div className="font-mono">{r.fetchedAtIso.slice(0, 16).replace('T', ' ')}</div>
                        {r.dataDelayNotice && (
                          <div className="text-[11px]">{r.dataDelayNotice}</div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
