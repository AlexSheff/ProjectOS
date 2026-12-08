import React, {useMemo, useState} from 'react';
import {Plus, Search} from 'lucide-react';
import {Project, ProjectStatus, ProjectVisibility} from '../types/projectos';

interface ProjectsViewProps {
  projects: Project[];
  onOpenProject: (id: string) => void;
  onNewProject: () => void;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  onOpenProject,
  onNewProject,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [visibilityFilter, setVisibilityFilter] = useState<string>('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      const matchesText =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.desc.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q);
      const matchesStatus = !statusFilter || p.status === (statusFilter as ProjectStatus);
      const matchesVisibility =
        !visibilityFilter || p.visibility === (visibilityFilter as ProjectVisibility);
      return matchesText && matchesStatus && matchesVisibility;
    });
  }, [projects, search, statusFilter, visibilityFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-400">Portfolio</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            All Projects
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Switch between project workspaces, tasks, linked contacts, and sharing rules.
          </p>
        </div>

        <button
          type="button"
          onClick={onNewProject}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Project
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects by name, type, or description…"
            className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] pl-9 pr-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-400"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none"
        >
          <option value="">All statuses</option>
          <option value="Active">Active</option>
          <option value="In Development">In Development</option>
          <option value="Paused">Paused</option>
          <option value="Background">Background</option>
        </select>

        <select
          value={visibilityFilter}
          onChange={(e) => setVisibilityFilter(e.target.value)}
          className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none"
        >
          <option value="">Any visibility</option>
          <option value="Private">Private</option>
          <option value="Link Only">Link Only</option>
          <option value="Public">Public</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-10 text-center space-y-3">
          <p className="text-sm text-[var(--text-muted)]">
            {projects.length === 0
              ? 'No projects in this workspace yet.'
              : 'No projects match your current filters.'}
          </p>
          {projects.length === 0 && (
            <button
              type="button"
              onClick={onNewProject}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
            >
              <Plus className="w-3.5 h-3.5" />
              Create First Project
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => (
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
      )}
    </div>
  );
};
