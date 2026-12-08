import React, {useState} from 'react';
import {Play, Plus, Power, Trash2, Zap} from 'lucide-react';
import {
  AutomationActionType,
  AutomationExecution,
  AutomationRule,
  AutomationTriggerType,
  ContentPlatform,
} from '../../types/contentFactory';
import {Project} from '../../types/projectos';
import {ACTION_LABELS, TRIGGER_LABELS} from '../../lib/automationEngine';
import {ALL_PLATFORMS, getPlatformSpec} from '../../lib/contentAdapters';

interface ContentAutomationTabProps {
  projects: Project[];
  rules: AutomationRule[];
  executions: AutomationExecution[];
  onCreateRule: (payload: Omit<AutomationRule, 'id' | 'ownerId' | 'schemaVersion'>) => Promise<void>;
  onUpdateRule: (ruleId: string, patch: Partial<AutomationRule>) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
  onRunRuleManually: (rule: AutomationRule) => Promise<void>;
}

const ALL_TRIGGERS = Object.keys(TRIGGER_LABELS) as AutomationTriggerType[];
const ALL_ACTIONS = Object.keys(ACTION_LABELS) as AutomationActionType[];

export const ContentAutomationTab: React.FC<ContentAutomationTabProps> = ({
  projects,
  rules,
  executions,
  onCreateRule,
  onUpdateRule,
  onDeleteRule,
  onRunRuleManually,
}) => {
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [triggerType, setTriggerType] = useState<AutomationTriggerType>('new_content_item');
  const [targetPlatform, setTargetPlatform] = useState<ContentPlatform>('telegram');
  const [rssOrSourceUrl, setRssOrSourceUrl] = useState('');
  const [minQueueThreshold, setMinQueueThreshold] = useState(2);
  const [conditionStatus, setConditionStatus] = useState('');
  const [conditionContentType, setConditionContentType] = useState('');
  const [actions, setActions] = useState<AutomationActionType[]>([
    'generate_variants',
    'enqueue_job',
    'internal_notification',
  ]);
  const [delayMinutes, setDelayMinutes] = useState(15);
  const [maxExecutions, setMaxExecutions] = useState(50);
  const [retryLimit, setRetryLimit] = useState(3);
  const [cooldownMinutes, setCooldownMinutes] = useState(30);

  const toggleAction = (action: AutomationActionType) => {
    setActions((prev) =>
      prev.includes(action) ? prev.filter((a) => a !== action) : [...prev, action]
    );
  };

  const handleSubmitRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProj = projectId || projects[0]?.id;
    if (!targetProj || !name.trim() || actions.length === 0) return;

    await onCreateRule({
      projectId: targetProj,
      name: name.trim(),
      enabled: true,
      triggerType,
      targetPlatform,
      ...(rssOrSourceUrl.trim() ? {rssOrSourceUrl: rssOrSourceUrl.trim()} : {}),
      ...(triggerType === 'queue_below_threshold' ? {minQueueThreshold} : {}),
      ...(conditionStatus ? {conditionStatus} : {}),
      ...(conditionContentType ? {conditionContentType} : {}),
      actions,
      delayMinutes: Math.max(0, delayMinutes),
      maxExecutions: Math.max(1, maxExecutions),
      executionCount: 0,
      retryLimit: Math.max(0, retryLimit),
      cooldownMinutes: Math.max(0, cooldownMinutes),
    });

    setName('');
    setRssOrSourceUrl('');
    setFormOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Native Event-Driven Automation Engine
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Project-scoped declarative triggers, safety guards, cooldowns, and execution logs. Zero third-party middleware or arbitrary code execution.
          </p>
        </div>
        <button
          type="button"
          disabled={projects.length === 0}
          onClick={() => setFormOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-45 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Automation Rule
        </button>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSubmitRule}
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Configure Project Automation Rule
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rule name (e.g. Auto-queue release announcements)"
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <select
              value={projectId || projects[0]?.id || ''}
              onChange={(e) => setProjectId(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <select
              value={triggerType}
              onChange={(e) => setTriggerType(e.target.value as AutomationTriggerType)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {ALL_TRIGGERS.map((tr) => (
                <option key={tr} value={tr}>
                  {TRIGGER_LABELS[tr]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={targetPlatform}
              onChange={(e) => setTargetPlatform(e.target.value as ContentPlatform)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {ALL_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  Target: {getPlatformSpec(p).shortLabel}
                </option>
              ))}
            </select>
            <select
              value={conditionStatus}
              onChange={(e) => setConditionStatus(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">Condition: Any Project Status</option>
              <option value="Active">Project Status = Active</option>
              <option value="In Development">Project Status = In Development</option>
              <option value="Paused">Project Status = Paused</option>
            </select>
            <select
              value={conditionContentType}
              onChange={(e) => setConditionContentType(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">Condition: Any Content Type</option>
              <option value="text">Text</option>
              <option value="image">Image</option>
              <option value="video">Video</option>
              <option value="link">Link</option>
            </select>
            {(triggerType === 'new_rss_item' || triggerType === 'new_youtube_video') ? (
              <input
                value={rssOrSourceUrl}
                onChange={(e) => setRssOrSourceUrl(e.target.value)}
                placeholder="HTTPS RSS / YouTube Feed URL"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            ) : triggerType === 'queue_below_threshold' ? (
              <input
                type="number"
                min={1}
                max={50}
                value={minQueueThreshold}
                onChange={(e) => setMinQueueThreshold(Number(e.target.value) || 1)}
                placeholder="Min queue threshold"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
              />
            ) : (
              <div className="text-xs text-[var(--text-muted)] flex items-center px-2">
                No extra feed URL required
              </div>
            )}
          </div>

          <div>
            <div className="text-xs font-medium text-[var(--text-muted)] mb-2">
              Actions to Execute (in order)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {ALL_ACTIONS.map((act) => (
                <label
                  key={act}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={actions.includes(act)}
                    onChange={() => toggleAction(act)}
                    className="accent-indigo-500"
                  />
                  <span className="text-[var(--text-primary)]">{ACTION_LABELS[act]}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--border-hairline)]">
            <label className="text-xs text-[var(--text-muted)] space-y-1 block">
              <span>Delay (minutes)</span>
              <input
                type="number"
                min={0}
                max={43200}
                value={delayMinutes}
                onChange={(e) => setDelayMinutes(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs font-mono text-[var(--text-primary)]"
              />
            </label>
            <label className="text-xs text-[var(--text-muted)] space-y-1 block">
              <span>Max Executions</span>
              <input
                type="number"
                min={1}
                max={10000}
                value={maxExecutions}
                onChange={(e) => setMaxExecutions(Number(e.target.value) || 1)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs font-mono text-[var(--text-primary)]"
              />
            </label>
            <label className="text-xs text-[var(--text-muted)] space-y-1 block">
              <span>Retry Limit</span>
              <input
                type="number"
                min={0}
                max={10}
                value={retryLimit}
                onChange={(e) => setRetryLimit(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs font-mono text-[var(--text-primary)]"
              />
            </label>
            <label className="text-xs text-[var(--text-muted)] space-y-1 block">
              <span>Cooldown (minutes)</span>
              <input
                type="number"
                min={0}
                max={43200}
                value={cooldownMinutes}
                onChange={(e) => setCooldownMinutes(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs font-mono text-[var(--text-primary)]"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-muted)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={actions.length === 0}
              className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-45"
            >
              Create Rule
            </button>
          </div>
        </form>
      )}

      {/* Rules List */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Configured Rules</h3>
        {rules.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <Zap className="w-5 h-5 mx-auto text-[var(--text-muted)]" />
            <p className="text-xs text-[var(--text-muted)]">No native automation rules defined yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {rules.map((rule) => {
              const projName = projects.find((p) => p.id === rule.projectId)?.name || 'Unknown';
              return (
                <div
                  key={rule.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {rule.name}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                      {projName} · {TRIGGER_LABELS[rule.triggerType]} ·{' '}
                      {rule.enabled ? 'enabled' : 'disabled'} · runs {rule.executionCount}/
                      {rule.maxExecutions} · cooldown {rule.cooldownMinutes}m
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Actions: {rule.actions.map((a) => ACTION_LABELS[a]).join(' → ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void onRunRuleManually(rule)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-400 hover:bg-indigo-500/25 whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Run Now
                    </button>
                    <button
                      type="button"
                      onClick={() => void onUpdateRule(rule.id, {enabled: !rule.enabled})}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5 whitespace-nowrap"
                    >
                      <Power className="w-3.5 h-3.5" />
                      {rule.enabled ? 'Disable' : 'Enable'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteRule(rule.id)}
                      className="rounded-lg border border-[var(--border-hairline)] p-1.5 text-[var(--text-muted)] hover:text-rose-400"
                      aria-label="Delete rule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Execution History */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">Execution History</h3>
        {executions.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No automation rule executions yet.</p>
        ) : (
          <ul className="divide-y divide-[var(--border-hairline)] max-h-64 overflow-y-auto">
            {executions.slice(0, 25).map((ex) => (
              <li key={ex.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-[var(--text-primary)] truncate">
                    {ex.ruleName} · <span className="font-mono text-indigo-400">{ex.status}</span>
                  </div>
                  <div className="text-[var(--text-muted)] truncate">{ex.summary}</div>
                </div>
                <span className="font-mono text-[11px] text-[var(--text-muted)] whitespace-nowrap shrink-0 tabular-nums">
                  {new Date(ex.executedAtMs).toISOString().slice(0, 16).replace('T', ' ')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
