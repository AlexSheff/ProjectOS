import React, {useEffect, useState} from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  FileDown,
  Globe,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Send,
  Trash2,
  Unlink,
  Users,
} from 'lucide-react';
import {ContactModal} from '../components/ContactModal';
import {sanitizeTelHref, telegramHref, whatsappHref} from '../lib/contactLinks';
import {formatMoney} from '../lib/financeMath';
import {
  CATEGORY_META,
  FIELD_LIMITS,
  MemberRole,
  NetworkContact,
  Project,
  ProjectInvite,
  ProjectVisibility,
  TaskItem,
  TaskPriority,
  TaskStatus,
  Wallet,
} from '../types/projectos';

interface ProjectDetailViewProps {
  project: Project;
  allProjects: Project[];
  tasks: TaskItem[];
  contacts: NetworkContact[];
  wallet?: Wallet;
  invites: ProjectInvite[];
  hasWorkspaceToken: boolean;
  onBack: () => void;
  onEditProject: (project: Project) => void;
  onDeleteProject: (project: Project) => void;
  onUpdateProjectFields: (projectId: string, patch: Partial<Project>) => Promise<void>;
  onCreateTask: (payload: {
    projectId: string;
    title: string;
    description: string;
    priority: TaskPriority;
    dueDate: string;
    assignee: string;
  }) => Promise<void>;
  onToggleTaskStatus: (task: TaskItem, status: TaskStatus) => Promise<void>;
  onCreateContact: (
    payload: Omit<NetworkContact, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateContact: (contactId: string, patch: Partial<NetworkContact>) => Promise<void>;
  onIssueInvite: (project: Project, targetEmail: string, role: MemberRole) => Promise<ProjectInvite>;
  onSendInviteViaGmail: (invite: ProjectInvite, inviteUrl: string) => void;
  onRevokeInvite: (inviteId: string) => Promise<void>;
  onExportDossierPdf: () => void;
  onOpenNetworkContact: (contact: NetworkContact) => void;
}

type DetailTab = 'summary' | 'tasks' | 'contacts' | 'resources' | 'access' | 'notes';

export const ProjectDetailView: React.FC<ProjectDetailViewProps> = ({
  project,
  allProjects,
  tasks,
  contacts,
  wallet,
  invites,
  hasWorkspaceToken,
  onBack,
  onEditProject,
  onDeleteProject,
  onUpdateProjectFields,
  onCreateTask,
  onToggleTaskStatus,
  onCreateContact,
  onUpdateContact,
  onIssueInvite,
  onSendInviteViaGmail,
  onRevokeInvite,
  onExportDossierPdf,
  onOpenNetworkContact,
}) => {
  const [tab, setTab] = useState<DetailTab>('summary');
  const [nextStep, setNextStep] = useState(project.nextStep || '');
  const [attention, setAttention] = useState(project.attention || '');
  const [notes, setNotes] = useState(project.notes || '');
  const [newLink, setNewLink] = useState('');
  const [newLocation, setNewLocation] = useState('');

  // Inline task creation
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');

  // Linked contact creation / linking
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<NetworkContact | null>(null);
  const [linkContactId, setLinkContactId] = useState('');

  // Email invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('editor');
  const [generatedUrl, setGeneratedUrl] = useState('');
  const [lastCreatedInvite, setLastCreatedInvite] = useState<ProjectInvite | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setNextStep(project.nextStep || '');
    setAttention(project.attention || '');
    setNotes(project.notes || '');
    setGeneratedUrl('');
    setLastCreatedInvite(null);
    setLinkContactId('');
  }, [project]);

  const projectTasks = tasks.filter((t) => t.projectId === project.id);
  const projectContacts = contacts.filter((c) => c.projectIds.includes(project.id));
  const unlinkedContacts = contacts.filter(
    (c) => !c.projectIds.includes(project.id) && c.projectIds.length < FIELD_LIMITS.MAX_BOUNDED_ARRAY
  );
  const projectInvites = invites.filter((i) => i.projectId === project.id);

  const tabs: Array<{id: DetailTab; label: string}> = [
    {id: 'summary', label: 'Summary'},
    {id: 'tasks', label: `Tasks (${projectTasks.length})`},
    {id: 'contacts', label: `Contacts & Locations (${projectContacts.length})`},
    {id: 'resources', label: `Links & Resources (${project.links.length})`},
    {id: 'access', label: 'Access & Email Links'},
    {id: 'notes', label: 'Notes'},
  ];

  const handleSaveSummary = async () => {
    setBusy(true);
    try {
      await onUpdateProjectFields(project.id, {
        nextStep: nextStep.trim().slice(0, FIELD_LIMITS.NEXT_STEP_MAX),
        attention: attention.trim().slice(0, FIELD_LIMITS.ATTENTION_MAX),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNotes = async () => {
    setBusy(true);
    try {
      await onUpdateProjectFields(project.id, {
        notes: notes.slice(0, FIELD_LIMITS.NOTES_MAX),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newLink.trim();
    if (!cleaned || project.links.length >= FIELD_LIMITS.MAX_BOUNDED_ARRAY) return;
    await onUpdateProjectFields(project.id, {links: [...project.links, cleaned]});
    setNewLink('');
  };

  const handleRemoveLink = async (index: number) => {
    await onUpdateProjectFields(project.id, {
      links: project.links.filter((_, i) => i !== index),
    });
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newLocation.trim();
    if (!cleaned || project.locations.length >= FIELD_LIMITS.MAX_BOUNDED_ARRAY) return;
    await onUpdateProjectFields(project.id, {locations: [...project.locations, cleaned]});
    setNewLocation('');
  };

  const handleRemoveLocation = async (index: number) => {
    await onUpdateProjectFields(project.id, {
      locations: project.locations.filter((_, i) => i !== index),
    });
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setBusy(true);
    try {
      await onCreateTask({
        projectId: project.id,
        title: taskTitle.trim(),
        description: '',
        priority: taskPriority,
        dueDate: taskDue,
        assignee: '',
      });
      setTaskTitle('');
      setTaskDue('');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = inviteEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) return;
    setBusy(true);
    try {
      const invite = await onIssueInvite(project, email, inviteRole);
      const url = `${window.location.origin}${window.location.pathname}?invite=${encodeURIComponent(invite.id)}&token=${encodeURIComponent(invite.token)}`;
      setGeneratedUrl(url);
      setLastCreatedInvite(invite);
      setInviteEmail('');
    } finally {
      setBusy(false);
    }
  };

  const copyUrl = async (url: string) => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleLinkExistingContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkContactId) return;
    const target = contacts.find((c) => c.id === linkContactId);
    if (!target || target.projectIds.includes(project.id)) return;
    setBusy(true);
    try {
      await onUpdateContact(target.id, {
        projectIds: [...target.projectIds, project.id].slice(0, FIELD_LIMITS.MAX_BOUNDED_ARRAY),
      });
      setLinkContactId('');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkContact = async (contact: NetworkContact) => {
    await onUpdateContact(contact.id, {
      projectIds: contact.projectIds.filter((pid) => pid !== project.id),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-400 hover:text-indigo-300"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Projects
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExportDossierPdf}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] whitespace-nowrap"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export Dossier PDF
          </button>
          <button
            type="button"
            onClick={() => onEditProject(project)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] whitespace-nowrap"
          >
            <Pencil className="w-3.5 h-3.5" />
            Edit
          </button>
          {!project.sharedRole && (
            <button
              type="button"
              onClick={() => onDeleteProject(project)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/20 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
        </div>
      </div>

      {/* Hero Banner */}
      <div
        className="rounded-2xl p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        style={{background: `linear-gradient(115deg, ${project.coverStart}, ${project.coverEnd})`}}
      >
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-white/75">
            {project.symbol || '◈'} · {project.type || 'Project Space'}
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{project.name}</h1>
          <p className="text-sm text-white/85 max-w-2xl">
            {project.desc || 'No project overview entered yet.'}
          </p>
        </div>
        <div className="text-left sm:text-right shrink-0 space-y-1">
          <div className="text-xs font-semibold text-white">{project.status}</div>
          <div className="text-xs text-white/80">{project.visibility}</div>
          {wallet && (
            <div className="text-xs font-mono tabular-nums text-white/90 pt-1">
              Treasury: {formatMoney(wallet.balance, wallet.currency)}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-[var(--border-hairline)] overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'border-indigo-400 text-indigo-400'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Summary Tab */}
      {tab === 'summary' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Operational State & Next Step
            </h2>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1.5">
                Attention / Current Focus
              </label>
              <input
                value={attention}
                onChange={(e) => setAttention(e.target.value)}
                maxLength={FIELD_LIMITS.ATTENTION_MAX}
                placeholder="Any blockers or critical focus area"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1.5">
                Next Verifiable Milestone
              </label>
              <input
                value={nextStep}
                onChange={(e) => setNextStep(e.target.value)}
                maxLength={FIELD_LIMITS.NEXT_STEP_MAX}
                placeholder="Define the next concrete outcome"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-400"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleSaveSummary()}
              disabled={busy}
              className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-60"
            >
              {busy ? 'Saving…' : 'Save State'}
            </button>
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Locations</h2>
            <form onSubmit={handleAddLocation} className="flex gap-2">
              <input
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
                maxLength={120}
                placeholder="City, Country"
                className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
              />
              <button
                type="submit"
                className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5"
              >
                Add
              </button>
            </form>
            {project.locations.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No project locations added yet.</p>
            ) : (
              <ul className="space-y-2">
                {project.locations.map((loc, idx) => (
                  <li
                    key={`${loc}-${idx}`}
                    className="flex items-center justify-between text-xs text-[var(--text-primary)] py-1 border-b border-[var(--border-hairline)] last:border-0"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-indigo-400" />
                      {loc}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRemoveLocation(idx)}
                      className="text-[var(--text-muted)] hover:text-rose-400"
                      aria-label="Remove location"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Tasks Tab */}
      {tab === 'tasks' && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
          <form onSubmit={handleAddTask} className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <input
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              maxLength={FIELD_LIMITS.TASK_TITLE_MAX}
              placeholder={`Add task to ${project.name}…`}
              className="md:col-span-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
            />
            <input
              type="date"
              value={taskDue}
              onChange={(e) => setTaskDue(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)] outline-none"
            />
            <select
              value={taskPriority}
              onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
            <button
              type="submit"
              disabled={busy || !taskTitle.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Task
            </button>
          </form>

          {projectTasks.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">
              No tasks linked to this project yet.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {projectTasks.map((t) => (
                <div key={t.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-medium ${
                        t.status === 'done'
                          ? 'line-through text-[var(--text-muted)]'
                          : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {t.title}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {t.priority} · Due {t.dueDate || 'Unscheduled'}
                    </div>
                  </div>
                  <select
                    value={t.status}
                    onChange={(e) => void onToggleTaskStatus(t, e.target.value as TaskStatus)}
                    className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    <option value="todo">To Do</option>
                    <option value="in_progress">In Progress</option>
                    <option value="review">Review</option>
                    <option value="done">Done</option>
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Linked Contacts & Locations Tab */}
      {tab === 'contacts' && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Linked Network Contacts & People
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Add new contacts directly to {project.name} or link existing workspace contacts.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingContact(null);
                setContactModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Contact
            </button>
          </div>

          {unlinkedContacts.length > 0 && (
            <form
              onSubmit={handleLinkExistingContact}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)]/50 p-3"
            >
              <select
                value={linkContactId}
                onChange={(e) => setLinkContactId(e.target.value)}
                className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="">Select existing workspace contact to link…</option>
                {unlinkedContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.organization ? ` · ${c.organization}` : ''}
                    {c.locationName ? ` (${c.locationName})` : ''}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy || !linkContactId}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-indigo-400/50 disabled:opacity-50 whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5 text-indigo-400" />
                Link Contact
              </button>
            </form>
          )}

          {projectContacts.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">
              No contacts linked to {project.name} yet. Click Add Contact above to create one for this project.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {projectContacts.map((c) => {
                const meta = CATEGORY_META[c.category];
                const telUrl = sanitizeTelHref(c.phone);
                const waUrl = whatsappHref(c.phone);
                const tgUrl = telegramHref(c.telegram, c.phone);
                return (
                  <div
                    key={c.id}
                    onClick={() => onOpenNetworkContact(c)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onOpenNetworkContact(c);
                      }
                    }}
                    className="text-left rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-4 hover:border-indigo-400/50 transition-colors cursor-pointer space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">
                        {c.name}
                      </span>
                      <span className="text-[11px] font-medium" style={{color: meta.color}}>
                        {meta.label}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {c.role || 'Member'} {c.organization ? `· ${c.organization}` : ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3" />
                        {c.locationName || `${c.lat.toFixed(1)}, ${c.lng.toFixed(1)}`}
                      </span>
                      {c.phone && (
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[var(--text-primary)]">
                          <Phone className="w-3 h-3 text-indigo-400" />
                          {c.phone}
                        </span>
                      )}
                      {c.email && <span className="truncate">{c.email}</span>}
                    </div>
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-hairline)]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        {telUrl && (
                          <a
                            href={telUrl}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-indigo-400/50"
                          >
                            <Phone className="w-3 h-3 text-indigo-400" />
                            Call
                          </a>
                        )}
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/20"
                          >
                            <MessageCircle className="w-3 h-3" />
                            WhatsApp
                          </a>
                        )}
                        {tgUrl && (
                          <a
                            href={tgUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-400 hover:bg-sky-500/20"
                          >
                            <Send className="w-3 h-3" />
                            Telegram
                          </a>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingContact(c);
                            setContactModalOpen(true);
                          }}
                          className="text-[11px] font-medium text-indigo-400 hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUnlinkContact(c)}
                          className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-rose-400"
                          title="Unlink from project"
                        >
                          <Unlink className="w-3 h-3" />
                          Unlink
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Resources & Links Tab */}
      {tab === 'resources' && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Project Links & External Resources
          </h2>
          <form onSubmit={handleAddLink} className="flex gap-2">
            <input
              value={newLink}
              onChange={(e) => setNewLink(e.target.value)}
              maxLength={300}
              placeholder="https://github.com/... or Google Doc / Figma link"
              className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
            />
            <button
              type="submit"
              disabled={!newLink.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
            >
              <Link2 className="w-3.5 h-3.5" />
              Add Link
            </button>
          </form>

          {project.links.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-3">
              No repositories, docs, or resource URLs attached yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-hairline)]">
              {project.links.map((url, idx) => (
                <li key={`${url}-${idx}`} className="py-2.5 flex items-center justify-between gap-3">
                  <a
                    href={url.startsWith('http') ? url : `https://${url}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 text-xs text-indigo-400 hover:underline truncate"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{url}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleRemoveLink(idx)}
                    className="text-xs text-[var(--text-muted)] hover:text-rose-400"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Access & Email Sharing Tab */}
      {tab === 'access' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Visibility & Email Access Links
            </h2>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1.5">
                Project Visibility Level
              </label>
              <select
                value={project.visibility}
                onChange={(e) =>
                  void onUpdateProjectFields(project.id, {
                    visibility: e.target.value as ProjectVisibility,
                  })
                }
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="Private">Private — Owner & invited collaborators</option>
                <option value="Link Only">Link Only — Anyone with invite token</option>
                <option value="Public">Public — Portfolio visible</option>
              </select>
            </div>

            <form onSubmit={handleIssueInvite} className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Issue Role-Scoped Access Link via Email
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="collaborator@email.com"
                  className="sm:col-span-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
                />
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as MemberRole)}
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="admin">Admin</option>
                  <option value="editor">Editor</option>
                  <option value="member">Member</option>
                  <option value="viewer">Viewer</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busy || !inviteEmail.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                <Users className="w-3.5 h-3.5" />
                Generate Access Link
              </button>
            </form>

            {generatedUrl && lastCreatedInvite && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3.5 space-y-2.5">
                <div className="text-xs font-medium text-indigo-300">
                  Access link issued for {lastCreatedInvite.targetEmail} ({lastCreatedInvite.role})
                </div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={generatedUrl}
                    className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-[11px] font-mono text-[var(--text-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() => void copyUrl(generatedUrl)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {hasWorkspaceToken && (
                    <button
                      type="button"
                      onClick={() => onSendInviteViaGmail(lastCreatedInvite, generatedUrl)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      Send via Gmail
                    </button>
                  )}
                  <a
                    href={`mailto:${encodeURIComponent(lastCreatedInvite.targetEmail)}?subject=${encodeURIComponent(
                      `ProjectOS Invite: ${project.name}`
                    )}&body=${encodeURIComponent(
                      `You have been granted ${lastCreatedInvite.role} access to ${project.name}.\n\nOpen: ${generatedUrl}`
                    )}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    Open Mail Client
                  </a>
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Active & Pending Email Invites
            </h2>
            {projectInvites.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-4">
                No email invites issued for this project yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-hairline)]">
                {projectInvites.map((inv) => (
                  <li key={inv.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                        {inv.targetEmail}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Role: {inv.role} · Status: {inv.status}
                      </div>
                    </div>
                    {inv.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => void onRevokeInvite(inv.id)}
                        className="text-xs text-rose-400 hover:underline shrink-0"
                      >
                        Revoke
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Notes Tab */}
      {tab === 'notes' && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">Working Notes</h2>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={FIELD_LIMITS.NOTES_MAX}
            rows={8}
            placeholder="Architecture decisions, hypotheses, meeting notes, and key links…"
            className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3.5 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-400"
          />
          <button
            type="button"
            onClick={() => void handleSaveNotes()}
            disabled={busy}
            className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-60"
          >
            {busy ? 'Saving…' : 'Save Notes'}
          </button>
        </div>
      )}
      <ContactModal
        open={contactModalOpen}
        editingContact={editingContact}
        initialDraft={{
          locationName: project.locations[0] || '',
          projectIds: [project.id],
        }}
        projects={allProjects}
        onClose={() => {
          setContactModalOpen(false);
          setEditingContact(null);
        }}
        onSave={async (payload, editingId) => {
          if (editingId) {
            await onUpdateContact(editingId, payload);
          } else {
            await onCreateContact(payload);
          }
        }}
      />
    </div>
  );
};
