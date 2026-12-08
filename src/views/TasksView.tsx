import React, {useEffect, useMemo, useState} from 'react';
import {
  BellRing,
  Calendar,
  FileSpreadsheet,
  LayoutGrid,
  List,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {CalendarEventItem} from '../lib/googleWorkspace';
import {FIELD_LIMITS, Project, TaskItem, TaskPriority, TaskStatus} from '../types/projectos';

interface TasksViewProps {
  projects: Project[];
  tasks: TaskItem[];
  hasWorkspaceToken: boolean;
  calendarEvents: CalendarEventItem[];
  spreadsheetId: string;
  onSpreadsheetIdChange: (id: string) => void;
  onCreateTask: (payload: {
    projectId: string;
    title: string;
    description: string;
    priority: TaskPriority;
    dueDate: string;
    assignee: string;
  }) => Promise<void>;
  onUpdateTask: (taskId: string, patch: Partial<TaskItem>) => Promise<void>;
  onDeleteTask: (task: TaskItem) => void;
  onPullCalendarEvents: () => Promise<void>;
  onPushTaskToCalendar: (task: TaskItem) => void;
  onCreateTasksSheet: () => void;
  onSyncTasksToSheet: () => void;
  onEnableNotifications: () => Promise<void>;
  autoOpenNewModal?: boolean;
  onClearAutoOpen?: () => void;
}

type TaskDisplayMode = 'board' | 'list' | 'calendar';

const PRIORITY_TONE: Record<TaskPriority, string> = {
  low: 'text-[var(--text-muted)]',
  medium: 'text-sky-400',
  high: 'text-amber-400',
  urgent: 'text-rose-400',
};

const STATUS_COLUMNS: Array<{id: TaskStatus; label: string}> = [
  {id: 'todo', label: 'To Do'},
  {id: 'in_progress', label: 'In Progress'},
  {id: 'review', label: 'Review'},
  {id: 'done', label: 'Done'},
];

export const TasksView: React.FC<TasksViewProps> = ({
  projects,
  tasks,
  hasWorkspaceToken,
  calendarEvents,
  spreadsheetId,
  onSpreadsheetIdChange,
  onCreateTask,
  onUpdateTask,
  onDeleteTask,
  onPullCalendarEvents,
  onPushTaskToCalendar,
  onCreateTasksSheet,
  onSyncTasksToSheet,
  onEnableNotifications,
  autoOpenNewModal,
  onClearAutoOpen,
}) => {
  const [mode, setMode] = useState<TaskDisplayMode>('board');
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [dueDate, setDueDate] = useState('');
  const [assignee, setAssignee] = useState('');
  const [saving, setSaving] = useState(false);

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  useEffect(() => {
    if (autoOpenNewModal && projects.length > 0) {
      setProjectId(projects[0].id);
      setTitle('');
      setDescription('');
      setPriority('medium');
      setDueDate('');
      setAssignee('');
      setModalOpen(true);
    }
  }, [autoOpenNewModal, projects]);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      const pName = projectMap.get(t.projectId)?.name.toLowerCase() || '';
      const matchesQ =
        !q ||
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        pName.includes(q);
      const matchesProject = !projectFilter || t.projectId === projectFilter;
      const matchesPriority = !priorityFilter || t.priority === priorityFilter;
      return matchesQ && matchesProject && matchesPriority;
    });
  }, [tasks, search, projectFilter, priorityFilter, projectMap]);

  const openModal = () => {
    setProjectId(projects[0]?.id || '');
    setTitle('');
    setDescription('');
    setPriority('medium');
    setDueDate('');
    setAssignee('');
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    onClearAutoOpen?.();
  };

  const handleSaveNewTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProject = projectId || projects[0]?.id;
    if (!title.trim() || !targetProject) return;
    setSaving(true);
    try {
      await onCreateTask({
        projectId: targetProject,
        title: title.trim().slice(0, FIELD_LIMITS.TASK_TITLE_MAX),
        description: description.trim().slice(0, FIELD_LIMITS.TASK_DESC_MAX),
        priority,
        dueDate,
        assignee: assignee.trim(),
      });
      closeModal();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-400">Execution & Deadlines</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Tasks & Deadlines
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Manage cross-project tasks, deadline alerts, Google Calendar events, and Google Sheets sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void onEnableNotifications()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] whitespace-nowrap"
          >
            <BellRing className="w-3.5 h-3.5 text-amber-400" />
            Deadline Alerts
          </button>

          <button
            type="button"
            disabled={projects.length === 0}
            onClick={openModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Task
          </button>
        </div>
      </div>

      {/* Google Calendar & Sheets Sync Bar */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={!hasWorkspaceToken}
            onClick={() => void onPullCalendarEvents()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5 disabled:opacity-45 whitespace-nowrap"
          >
            <Calendar className="w-3.5 h-3.5 text-indigo-400" />
            Pull Google Calendar
          </button>
          <button
            type="button"
            disabled={!hasWorkspaceToken || tasks.length === 0}
            onClick={onCreateTasksSheet}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5 disabled:opacity-45 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            New Google Sheet
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={spreadsheetId}
            onChange={(e) => onSpreadsheetIdChange(e.target.value)}
            placeholder="Existing Google Sheet ID…"
            className="w-56 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-mono text-[var(--text-primary)] outline-none focus:border-indigo-400"
          />
          <button
            type="button"
            disabled={!hasWorkspaceToken || !spreadsheetId.trim()}
            onClick={onSyncTasksToSheet}
            className="rounded-lg bg-emerald-600/90 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 whitespace-nowrap"
          >
            Sync to Sheet
          </button>
          {!hasWorkspaceToken && (
            <span className="text-[11px] text-[var(--text-muted)]">
              Sign in with Google to enable Calendar & Sheets sync
            </span>
          )}
        </div>
      </div>

      {/* Filters & View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks…"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="">All projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        </div>

        <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-1">
          <button
            type="button"
            onClick={() => setMode('board')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              mode === 'board' ? 'bg-indigo-500 text-white' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Board
          </button>
          <button
            type="button"
            onClick={() => setMode('list')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              mode === 'list' ? 'bg-indigo-500 text-white' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            List
          </button>
          <button
            type="button"
            onClick={() => setMode('calendar')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              mode === 'calendar' ? 'bg-indigo-500 text-white' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Calendar
          </button>
        </div>
      </div>

      {/* Board View */}
      {mode === 'board' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {STATUS_COLUMNS.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col.id);
            return (
              <div
                key={col.id}
                className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4 space-y-3"
              >
                <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">{col.label}</span>
                  <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    {colTasks.length}
                  </span>
                </div>

                {colTasks.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-6 text-center">Empty</p>
                ) : (
                  <div className="space-y-2.5">
                    {colTasks.map((t) => {
                      const proj = projectMap.get(t.projectId);
                      return (
                        <div
                          key={t.id}
                          className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-semibold text-[var(--text-primary)] leading-snug">
                              {t.title}
                            </span>
                            <button
                              type="button"
                              onClick={() => onDeleteTask(t)}
                              className="text-[var(--text-muted)] hover:text-rose-400 shrink-0"
                              aria-label="Delete task"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 flex-wrap">
                            <span>{proj?.name || 'Project'}</span>
                            <span>·</span>
                            <span className={PRIORITY_TONE[t.priority]}>{t.priority}</span>
                            {t.dueDate && (
                              <>
                                <span>·</span>
                                <span className="font-mono tabular-nums">{t.dueDate}</span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <select
                              value={t.status}
                              onChange={(e) =>
                                void onUpdateTask(t.id, {status: e.target.value as TaskStatus})
                              }
                              className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
                            >
                              {STATUS_COLUMNS.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.label}
                                </option>
                              ))}
                            </select>

                            {hasWorkspaceToken && (
                              <button
                                type="button"
                                onClick={() => onPushTaskToCalendar(t)}
                                className="text-[11px] text-indigo-400 hover:text-indigo-300 whitespace-nowrap"
                              >
                                {t.calendarEventId ? 'Update Cal' : 'Push Cal'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* List View */}
      {mode === 'list' && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[11px] font-semibold text-[var(--text-muted)]">
                <th className="py-3 px-4">Task</th>
                <th className="py-3 px-4">Project</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Due Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-xs">
              {filteredTasks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                    No tasks match your filters.
                  </td>
                </tr>
              ) : (
                filteredTasks.map((t) => (
                  <tr key={t.id} className="hover:bg-white/[0.02]">
                    <td className="py-3 px-4 font-medium text-[var(--text-primary)]">{t.title}</td>
                    <td className="py-3 px-4 text-[var(--text-muted)]">
                      {projectMap.get(t.projectId)?.name || '—'}
                    </td>
                    <td className={`py-3 px-4 font-medium ${PRIORITY_TONE[t.priority]}`}>
                      {t.priority}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[var(--text-muted)]">
                      {t.dueDate || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={t.status}
                        onChange={(e) =>
                          void onUpdateTask(t.id, {status: e.target.value as TaskStatus})
                        }
                        className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2 py-1 text-xs text-[var(--text-primary)]"
                      >
                        {STATUS_COLUMNS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                      {hasWorkspaceToken && (
                        <button
                          type="button"
                          onClick={() => onPushTaskToCalendar(t)}
                          className="text-indigo-400 hover:underline"
                        >
                          {t.calendarEventId ? 'Sync Cal' : 'Add to Cal'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteTask(t)}
                        className="text-rose-400 hover:underline"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Calendar / Timeline View */}
      {mode === 'calendar' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Scheduled Task Deadlines
            </h2>
            {filteredTasks.filter((t) => Boolean(t.dueDate)).length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6">
                Assign due dates to tasks to view them in chronological order.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-hairline)]">
                {filteredTasks
                  .filter((t) => Boolean(t.dueDate))
                  .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
                  .map((t) => (
                    <li key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {t.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {projectMap.get(t.projectId)?.name || 'Project'} · {t.status}
                        </div>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-amber-400 shrink-0">
                        {t.dueDate}
                      </span>
                    </li>
                  ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Google Calendar Events
              </h2>
              {hasWorkspaceToken && (
                <button
                  type="button"
                  onClick={() => void onPullCalendarEvents()}
                  className="text-xs text-indigo-400 hover:underline"
                >
                  Refresh
                </button>
              )}
            </div>
            {calendarEvents.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6">
                {hasWorkspaceToken
                  ? 'Click "Pull Google Calendar" above to load your upcoming calendar events.'
                  : 'Sign in with Google to view and sync events with Google Calendar.'}
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-hairline)]">
                {calendarEvents.map((ev) => (
                  <li key={ev.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {ev.summary || 'Untitled event'}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                        {ev.start?.date || ev.start?.dateTime?.slice(0, 16).replace('T', ' ') || '—'}
                      </div>
                    </div>
                    {ev.htmlLink && (
                      <a
                        href={ev.htmlLink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-indigo-400 hover:underline shrink-0"
                      >
                        Open ↗
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* New Task Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">New Task</h2>
              <button
                type="button"
                onClick={closeModal}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveNewTask} className="space-y-3.5">
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Project</label>
                <select
                  value={projectId || projects[0]?.id || ''}
                  onChange={(e) => setProjectId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Task Title</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={FIELD_LIMITS.TASK_TITLE_MAX}
                  placeholder="Deliverable or action item"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Notes</label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={FIELD_LIMITS.TASK_DESC_MAX}
                  rows={2}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as TaskPriority)}
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">Due Date</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Assignee</label>
                <input
                  value={assignee}
                  onChange={(e) => setAssignee(e.target.value)}
                  maxLength={120}
                  placeholder="Optional owner or team"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-xs font-medium text-[var(--text-primary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !title.trim()}
                  className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
