import React from 'react';
import {
  Activity,
  CheckSquare,
  FolderKanban,
  Globe2,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Plug,
  Settings,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import {User} from 'firebase/auth';
import {ViewId} from '../types/projectos';

interface SidebarProps {
  activeView: ViewId;
  onSelectView: (view: ViewId) => void;
  projectCount: number;
  openTaskCount: number;
  contentJobCount?: number;
  workspaceName: string;
  roleTitle: string;
  user: User | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onSignOut: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  projectCount,
  openTaskCount,
  contentJobCount,
  workspaceName,
  roleTitle,
  user,
  mobileOpen,
  onCloseMobile,
  onSignOut,
}) => {
  const workspaceItems: Array<{id: ViewId; label: string; icon: React.ReactNode; badge?: number}> = [
    {id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" />},
    {id: 'projects', label: 'Projects', icon: <FolderKanban className="w-4 h-4" />, badge: projectCount},
    {id: 'tasks', label: 'Tasks & Deadlines', icon: <CheckSquare className="w-4 h-4" />, badge: openTaskCount},
    {id: 'contentFactory', label: 'Content Factory', icon: <Megaphone className="w-4 h-4" />, badge: contentJobCount},
    {id: 'finance', label: 'Finance & Treasury', icon: <Wallet className="w-4 h-4" />},
    {id: 'network', label: 'Network & Locations', icon: <Globe2 className="w-4 h-4" />},
  ];

  const managementItems: Array<{id: ViewId; label: string; icon: React.ReactNode}> = [
    {id: 'access', label: 'Access & Visibility', icon: <ShieldCheck className="w-4 h-4" />},
    {id: 'activity', label: 'Activity', icon: <Activity className="w-4 h-4" />},
    {id: 'integrations', label: 'Integrations', icon: <Plug className="w-4 h-4" />},
    {id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" />},
  ];

  const renderNavItem = (item: {id: ViewId; label: string; icon: React.ReactNode; badge?: number}) => {
    const isActive =
      activeView === item.id || (item.id === 'projects' && activeView === 'projectDetail');
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          onSelectView(item.id);
          onCloseMobile();
        }}
        className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
          isActive
            ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
            : 'text-[var(--text-muted)] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[var(--text-primary)]'
        }`}
      >
        <span className="shrink-0">{item.icon}</span>
        <span className="truncate">{item.label}</span>
        {typeof item.badge === 'number' && (
          <span className="ml-auto font-mono text-xs tabular-nums text-[var(--text-muted)]">
            {item.badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-64 shrink-0 border-r border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3.5 py-5 flex flex-col gap-6 transition-transform duration-200 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex items-center justify-between px-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-400 to-indigo-600 grid place-items-center text-white font-display font-bold text-sm">
              P
            </div>
            <span className="font-display font-bold text-base tracking-tight text-[var(--text-primary)] whitespace-nowrap">
              ProjectOS
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden rounded-lg p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            aria-label="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Workspace</div>
          <div className="text-xs font-semibold text-[var(--text-primary)] truncate mt-0.5">
            {workspaceName}
          </div>
        </div>

        <div className="space-y-5 overflow-y-auto flex-1 pr-0.5">
          <div>
            <div className="px-3 mb-1.5 text-[11px] font-semibold tracking-wide text-[var(--text-muted)]">
              Workspace
            </div>
            <nav className="space-y-1">{workspaceItems.map(renderNavItem)}</nav>
          </div>

          <div>
            <div className="px-3 mb-1.5 text-[11px] font-semibold tracking-wide text-[var(--text-muted)]">
              Management
            </div>
            <nav className="space-y-1">{managementItems.map(renderNavItem)}</nav>
          </div>
        </div>

        <div className="border-t border-[var(--border-hairline)] pt-4 px-2">
          {user ? (
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-full bg-indigo-500/20 text-indigo-400 grid place-items-center text-xs font-bold shrink-0">
                {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {user.displayName || 'Google User'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">{roleTitle}</div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-black/5 dark:hover:bg-white/5 hover:text-[var(--text-primary)]"
                aria-label="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="text-xs text-[var(--text-muted)]">Local offline mode active</div>
          )}
        </div>
      </aside>
    </>
  );
};
