import React, {useState} from 'react';
import {Bell, Menu, Moon, Plus, Sun, WifiOff} from 'lucide-react';
import {TaskItem, ViewId} from '../types/projectos';
import {PWAInstallButton} from './PWAInstallButton';

interface TopBarProps {
  activeView: ViewId;
  projectTitle?: string;
  theme: 'dark' | 'light';
  isOnline: boolean;
  dueSoonTasks: TaskItem[];
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onNewProject: () => void;
  onSelectTaskView: () => void;
}

const VIEW_LABELS: Record<ViewId, string> = {
  overview: 'Overview',
  projects: 'Projects',
  projectDetail: 'Project Space',
  tasks: 'Tasks & Deadlines',
  contentFactory: 'Content Factory',
  finance: 'Finance & Treasury',
  network: 'Network & Locations',
  access: 'Access & Visibility',
  activity: 'Activity',
  integrations: 'Integrations',
  settings: 'Settings',
};

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  projectTitle,
  theme,
  isOnline,
  dueSoonTasks,
  onToggleTheme,
  onOpenMobileMenu,
  onNewProject,
  onSelectTaskView,
}) => {
  const [showAlerts, setShowAlerts] = useState(false);

  return (
    <header className="sticky top-0 z-20 border-b border-[var(--border-hairline)] bg-[var(--surface-canvas)]/90 backdrop-blur-md px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] text-[var(--text-primary)]"
          aria-label="Open navigation"
        >
          <Menu className="w-4 h-4" />
        </button>

        <nav className="flex items-center gap-2 text-xs text-[var(--text-muted)] truncate">
          <span>Workspace</span>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-[var(--text-primary)] truncate">
            {activeView === 'projectDetail' && projectTitle ? projectTitle : VIEW_LABELS[activeView]}
          </span>
        </nav>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {!isOnline && (
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-400 whitespace-nowrap">
            <WifiOff className="w-3.5 h-3.5" />
            <span>Offline Cache</span>
          </div>
        )}

        <PWAInstallButton />

        <div className="relative">
          <button
            type="button"
            onClick={() => setShowAlerts((prev) => !prev)}
            className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors"
            aria-label="Deadline notifications"
          >
            <Bell className="w-4 h-4" />
            {dueSoonTasks.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-amber-500 text-[10px] font-mono font-bold text-slate-950 grid place-items-center tabular-nums">
                {dueSoonTasks.length}
              </span>
            )}
          </button>

          {showAlerts && (
            <div className="absolute right-0 mt-2 w-80 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-3.5 shadow-2xl z-30">
              <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Deadline Alerts
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowAlerts(false);
                    onSelectTaskView();
                  }}
                  className="text-xs text-indigo-400 hover:text-indigo-300"
                >
                  View all tasks
                </button>
              </div>
              {dueSoonTasks.length === 0 ? (
                <p className="py-4 text-xs text-[var(--text-muted)] text-center">
                  No upcoming or overdue deadlines within 72 hours.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-hairline)] max-h-64 overflow-y-auto">
                  {dueSoonTasks.slice(0, 6).map((t) => (
                    <li key={t.id} className="py-2.5">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {t.title}
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono text-amber-400 tabular-nums">
                        Due {t.dueDate} · {t.priority}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors"
          aria-label="Toggle color theme"
          title={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onNewProject}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Project</span>
        </button>
      </div>
    </header>
  );
};
