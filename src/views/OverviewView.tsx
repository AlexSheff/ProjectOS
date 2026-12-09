import React, {useState} from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Download,
  FileDown,
  FolderPlus,
  Plus,
  Sparkles,
  Wallet as WalletIcon,
} from 'lucide-react';
import {aggregateTreasuryByCurrency, formatMoney} from '../lib/financeMath';
import {
  ActivityEvent,
  FIELD_LIMITS,
  Project,
  TaskItem,
  TaskPriority,
  ViewId,
  Wallet,
} from '../types/projectos';
import {GoogleSignInButton} from '../components/GoogleSignInButton';

interface OverviewViewProps {
  isAuthenticated: boolean;
  hasWorkspaceToken: boolean;
  projects: Project[];
  tasks: TaskItem[];
  wallets: Wallet[];
  activities: ActivityEvent[];
  lastDriveBackupAt?: string;
  onSignIn: () => void;
  onSelectView: (view: ViewId) => void;
  onOpenProject: (projectId: string) => void;
  onOpenNewProject: () => void;
  onQuickCreateTask: (payload: {
    projectId: string;
    title: string;
    dueDate: string;
    priority: TaskPriority;
  }) => Promise<void>;
  onLoadStarterTemplate: () => Promise<void>;
  onExportPortfolioPdf: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  isAuthenticated,
  hasWorkspaceToken,
  projects,
  tasks,
  wallets,
  activities,
  lastDriveBackupAt,
  onSignIn,
  onSelectView,
  onOpenProject,
  onOpenNewProject,
  onQuickCreateTask,
  onLoadStarterTemplate,
  onExportPortfolioPdf,
}) => {
  const [quickTitle, setQuickTitle] = useState('');
  const [quickProjectId, setQuickProjectId] = useState('');
  const [quickDueDate, setQuickDueDate] = useState('');
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('medium');
  const [quickBusy, setQuickBusy] = useState(false);

  const openTasks = tasks.filter((t) => t.status !== 'done');
  const upcomingDeadlines = openTasks
    .filter((t) => Boolean(t.dueDate))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 4);

  const currencySummaries = aggregateTreasuryByCurrency(wallets, []);
  const primaryTreasury = currencySummaries[0];
  const activeCount = projects.filter((p) => p.status === 'Active').length;
  const attentionCount = projects.filter((p) => Boolean(p.attention)).length;

  const effectiveProjectId = quickProjectId || projects[0]?.id || '';

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim() || !effectiveProjectId) return;
    setQuickBusy(true);
    try {
      await onQuickCreateTask({
        projectId: effectiveProjectId,
        title: quickTitle.trim(),
        dueDate: quickDueDate,
        priority: quickPriority,
      });
      setQuickTitle('');
      setQuickDueDate('');
    } finally {
      setQuickBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-400">Portfolio Intelligence</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Command Center
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)] max-w-2xl">
            Real-time multi-device coordination across projects, deadlines, treasury wallets, and partner locations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!isAuthenticated && <GoogleSignInButton onClick={onSignIn} label="Connect Google Sync" />}
          <button
            type="button"
            onClick={onExportPortfolioPdf}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      {/* Empty Clean Workspace Onboarding Card (respects clean GitHub self-hosting default) */}
      {projects.length === 0 && (
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Clean Workspace Ready
            </h2>
            <p className="text-sm text-[var(--text-muted)] max-w-xl">
              Your workspace starts empty so every deployment remains private and isolated. Create your first project or import the optional starter portfolio template to explore all features.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenNewProject}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 whitespace-nowrap"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Create First Project
            </button>
            <button
              type="button"
              onClick={() => void onLoadStarterTemplate()}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              Load Starter Template
            </button>
          </div>
        </section>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Total Projects</div>
          <div className="mt-2 text-2xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
            {projects.length}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {activeCount} active · {attentionCount} attention
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Open Tasks</div>
          <div className="mt-2 text-2xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
            {openTasks.length}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            {upcomingDeadlines.length} with due dates
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4">
          <div className="text-xs text-[var(--text-muted)]">
            {currencySummaries.length > 1 ? 'Treasury (Multi-Currency)' : 'Treasury Balance'}
          </div>
          {currencySummaries.length === 0 ? (
            <>
              <div className="mt-2 text-2xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
                —
              </div>
              <div className="mt-1 text-xs text-[var(--text-muted)]">No wallets configured</div>
            </>
          ) : currencySummaries.length === 1 && primaryTreasury ? (
            <>
              <div className="mt-2 text-2xl font-mono font-bold tabular-nums text-[var(--text-primary)]">
                {formatMoney(primaryTreasury.totalBalance, primaryTreasury.currency)}
              </div>
              <div className="mt-1 text-xs text-[var(--text-muted)]">
                {formatMoney(primaryTreasury.totalMonthlyBudget, primaryTreasury.currency)} monthly allocation
              </div>
            </>
          ) : (
            <>
              <div className="mt-2 space-y-1">
                {currencySummaries.slice(0, 2).map((s) => (
                  <div key={s.currency} className="flex items-baseline justify-between gap-2">
                    <span className="text-[11px] font-mono text-[var(--text-muted)]">{s.currency}</span>
                    <span className="text-base font-mono font-bold tabular-nums text-[var(--text-primary)]">
                      {formatMoney(s.totalBalance, s.currency)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                {currencySummaries.length} separate currencies
              </div>
            </>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Cloud & Workspace Sync</div>
          <div className="mt-2 text-base font-semibold text-[var(--text-primary)]">
            {isAuthenticated ? (hasWorkspaceToken ? 'Google + Cloud Live' : 'Cloud Live') : 'Local Cache'}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)] truncate">
            {lastDriveBackupAt ? `Drive backup ${lastDriveBackupAt}` : 'No Drive backup yet'}
          </div>
        </div>
      </section>

      {/* Quick-Access Home Screen Widgets */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Quick-Access Widgets
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            Pin ProjectOS to your home screen for one-tap shortcuts
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Widget 1: Quick Task Capture */}
          <form
            onSubmit={handleQuickAdd}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-primary)]">Quick Task Capture</span>
              <Plus className="w-4 h-4 text-indigo-400" />
            </div>
            <input
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              maxLength={FIELD_LIMITS.TASK_TITLE_MAX}
              placeholder={projects.length ? 'Add task and deadline…' : 'Create a project first…'}
              disabled={projects.length === 0}
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400 disabled:opacity-50"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={effectiveProjectId}
                onChange={(e) => setQuickProjectId(e.target.value)}
                disabled={projects.length === 0}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={quickDueDate}
                onChange={(e) => setQuickDueDate(e.target.value)}
                disabled={projects.length === 0}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs font-mono text-[var(--text-primary)] outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <select
                value={quickPriority}
                onChange={(e) => setQuickPriority(e.target.value as TaskPriority)}
                disabled={projects.length === 0}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none"
              >
                <option value="low">Low priority</option>
                <option value="medium">Medium priority</option>
                <option value="high">High priority</option>
                <option value="urgent">Urgent</option>
              </select>
              <button
                type="submit"
                disabled={quickBusy || !quickTitle.trim() || !effectiveProjectId}
                className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 whitespace-nowrap"
              >
                {quickBusy ? 'Adding…' : 'Add Task'}
              </button>
            </div>
          </form>

          {/* Widget 2: Upcoming Deadlines */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Upcoming Deadlines
                </span>
                <CalendarClock className="w-4 h-4 text-amber-400" />
              </div>
              {upcomingDeadlines.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-4">
                  No scheduled task deadlines yet.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-hairline)]">
                  {upcomingDeadlines.map((t) => {
                    const proj = projects.find((p) => p.id === t.projectId);
                    return (
                      <li key={t.id} className="py-2 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                            {t.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {proj?.name || 'Project'} · {t.priority}
                          </div>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-amber-400 shrink-0">
                          {t.dueDate}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSelectView('tasks')}
              className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-indigo-400 hover:text-indigo-300 self-start"
            >
              Open Tasks & Calendar
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Widget 3: Treasury & Network Shortcuts */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 flex flex-col justify-between space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Treasury & Network
              </span>
              <WalletIcon className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="space-y-2 text-xs">
              {wallets.slice(0, 3).map((w) => (
                <div key={w.id} className="flex items-center justify-between py-1 border-b border-[var(--border-hairline)] last:border-0">
                  <span className="text-[var(--text-primary)] truncate">{w.name}</span>
                  <span className="font-mono tabular-nums text-[var(--text-muted)]">
                    {formatMoney(w.balance, w.currency)}
                  </span>
                </div>
              ))}
              {wallets.length === 0 && (
                <p className="text-xs text-[var(--text-muted)] py-2">
                  No project wallets created yet.
                </p>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => onSelectView('finance')}
                className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
              >
                Treasury →
              </button>
              <button
                type="button"
                onClick={() => onSelectView('network')}
                className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
              >
                Network Map →
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Projects */}
      {projects.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Projects</h2>
            <button
              type="button"
              onClick={() => onSelectView('projects')}
              className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
            >
              All projects ({projects.length}) →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {projects.slice(0, 6).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpenProject(p.id)}
                className="text-left rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] overflow-hidden hover:border-indigo-400/60 transition-colors group"
              >
                <div
                  className="h-20 px-4 py-3 flex items-start justify-between"
                  style={{background: `linear-gradient(120deg, ${p.coverStart}, ${p.coverEnd})`}}
                >
                  <span className="text-xl text-white">{p.symbol || '◈'}</span>
                  <span className="text-[11px] font-medium text-white/80">{p.type || 'Project'}</span>
                </div>
                <div className="p-4 space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-indigo-400 transition-colors truncate">
                      {p.name}
                    </h3>
                    <span className="text-xs text-[var(--text-muted)] whitespace-nowrap shrink-0">
                      {p.status}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] line-clamp-2 min-h-[2.25rem]">
                    {p.desc || 'No description provided.'}
                  </p>
                  <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>
                      {p.visibility}
                      {p.sharedRole ? ` · Shared (${p.sharedRole})` : ''}
                    </span>
                    <span className="text-indigo-400">Open space ↗</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Recent Activity & Shortcuts */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Recent Activity</h2>
            <button
              type="button"
              onClick={() => onSelectView('activity')}
              className="text-xs text-indigo-400 hover:text-indigo-300"
            >
              Full log →
            </button>
          </div>
          {activities.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-6">
              Activity events appear automatically as you create projects, tasks, backups, and shares.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {activities.slice(0, 5).map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {a.title}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] truncate">{a.detail}</div>
                  </div>
                  <span className="text-[11px] font-mono text-[var(--text-muted)] whitespace-nowrap shrink-0">
                    {a.type}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Workspace Actions</h2>
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => onSelectView('integrations')}
              className="w-full flex items-center justify-between rounded-xl border border-[var(--border-hairline)] px-3.5 py-2.5 text-left hover:bg-[var(--surface-elevated)] transition-colors"
            >
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">Google Workspace Sync</div>
                <div className="text-[11px] text-[var(--text-muted)]">Calendar, Sheets, Drive backups</div>
              </div>
              <CheckCircle2 className="w-4 h-4 text-indigo-400 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => onSelectView('settings')}
              className="w-full flex items-center justify-between rounded-xl border border-[var(--border-hairline)] px-3.5 py-2.5 text-left hover:bg-[var(--surface-elevated)] transition-colors"
            >
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">Self-Hosting JSON + .env</div>
                <div className="text-[11px] text-[var(--text-muted)]">Portable setup for GitHub clones</div>
              </div>
              <Download className="w-4 h-4 text-indigo-400 shrink-0" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
