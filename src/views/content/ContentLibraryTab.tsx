import React, {useMemo, useState} from 'react';
import {Archive, Copy, FileText, FolderPlus, History, Plus, RotateCcw, Search} from 'lucide-react';
import {
  Campaign,
  ContentItem,
  ContentRevision,
  ContentSourceType,
  ContentVariant,
  PublishingJob,
} from '../../types/contentFactory';
import {Project} from '../../types/projectos';

interface ContentLibraryTabProps {
  projects: Project[];
  campaigns: Campaign[];
  contentItems: ContentItem[];
  variants: ContentVariant[];
  jobs: PublishingJob[];
  revisions: ContentRevision[];
  onCreateItem: (payload: {
    projectId: string;
    campaignId?: string;
    title: string;
    body: string;
    contentType: ContentSourceType;
    topic: string;
    tags: string[];
    isTemplate: boolean;
  }) => Promise<string | void>;
  onDuplicateItem: (item: ContentItem, asDraftFromTemplate?: boolean) => Promise<void>;
  onToggleArchiveItem: (item: ContentItem) => Promise<void>;
  onCreateCampaign: (payload: {
    projectId: string;
    name: string;
    objective: string;
    startDate: string;
    endDate: string;
  }) => Promise<void>;
  onOpenInEditor: (itemId: string) => void;
  onLoadRevisions?: (itemId: string) => Promise<void>;
}

export const ContentLibraryTab: React.FC<ContentLibraryTabProps> = ({
  projects,
  campaigns,
  contentItems,
  variants,
  jobs,
  revisions,
  onCreateItem,
  onDuplicateItem,
  onToggleArchiveItem,
  onCreateCampaign,
  onOpenInEditor,
  onLoadRevisions,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterProject, setFilterProject] = useState('all');
  const [filterCampaign, setFilterCampaign] = useState('all');
  const [filterType, setFilterType] = useState<'all' | ContentSourceType>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [templatesOnly, setTemplatesOnly] = useState(false);

  const [newOpen, setNewOpen] = useState(false);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [historyItemId, setHistoryItemId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [projectId, setProjectId] = useState(projects[0]?.id || '');
  const [campaignId, setCampaignId] = useState('');
  const [contentType, setContentType] = useState<ContentSourceType>('text');
  const [topic, setTopic] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [isTemplate, setIsTemplate] = useState(false);

  const [campName, setCampName] = useState('');
  const [campObjective, setCampObjective] = useState('');
  const [campProjectId, setCampProjectId] = useState(projects[0]?.id || '');
  const [campStart, setCampStart] = useState(new Date().toISOString().slice(0, 10));
  const [campEnd, setCampEnd] = useState(
    new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10)
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contentItems.filter((item) => {
      if (!showArchived && item.archived) return false;
      if (templatesOnly && !item.isTemplate) return false;
      if (filterProject !== 'all' && item.projectId !== filterProject) return false;
      if (filterCampaign !== 'all' && item.campaignId !== filterCampaign) return false;
      if (filterType !== 'all' && item.contentType !== filterType) return false;
      if (q) {
        const hay = `${item.title} ${item.topic} ${item.tags.join(' ')} ${item.body}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    contentItems,
    showArchived,
    templatesOnly,
    filterProject,
    filterCampaign,
    filterType,
    searchQuery,
  ]);

  const handleSubmitItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProject = projectId || projects[0]?.id;
    if (!targetProject || !title.trim()) return;
    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 10);
    const createdId = await onCreateItem({
      projectId: targetProject,
      campaignId: campaignId || undefined,
      title: title.trim(),
      body: body.trim(),
      contentType,
      topic: topic.trim(),
      tags,
      isTemplate,
    });
    setTitle('');
    setBody('');
    setTopic('');
    setTagsRaw('');
    setIsTemplate(false);
    setNewOpen(false);
    if (createdId) {
      onOpenInEditor(createdId);
    }
  };

  const handleSubmitCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProject = campProjectId || projects[0]?.id;
    if (!targetProject || !campName.trim()) return;
    await onCreateCampaign({
      projectId: targetProject,
      name: campName.trim(),
      objective: campObjective.trim(),
      startDate: campStart,
      endDate: campEnd,
    });
    setCampName('');
    setCampObjective('');
    setCampaignOpen(false);
  };

  const historyItem = contentItems.find((i) => i.id === historyItemId);
  const itemRevisions = revisions.filter((r) => r.contentItemId === historyItemId);
  const itemPubHistory = jobs.filter((j) => j.contentItemId === historyItemId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search topic, tag, title..."
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] pl-8 pr-3 py-2 text-xs text-[var(--text-primary)]"
            />
          </div>

          <select
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={filterCampaign}
            onChange={(e) => setFilterCampaign(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="all">All Campaigns</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value as 'all' | ContentSourceType)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="all">All Types</option>
            <option value="text">Text</option>
            <option value="image">Image</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
            <option value="link">Link</option>
            <option value="carousel">Carousel</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] px-1 cursor-pointer">
            <input
              type="checkbox"
              checked={templatesOnly}
              onChange={(e) => setTemplatesOnly(e.target.checked)}
              className="accent-indigo-500"
            />
            Templates
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] px-1 cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-indigo-500"
            />
            Archived
          </label>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={projects.length === 0}
            onClick={() => setCampaignOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>New Campaign</span>
          </button>
          <button
            type="button"
            disabled={projects.length === 0}
            onClick={() => setNewOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Source Content</span>
          </button>
        </div>
      </div>

      {projects.length === 0 && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4 text-xs text-[var(--text-muted)]">
          Create at least one Project in Workspace before adding project-scoped content items or campaigns.
        </div>
      )}

      {campaignOpen && (
        <form
          onSubmit={handleSubmitCampaign}
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3"
        >
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Create Campaign</h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={campProjectId || projects[0]?.id || ''}
              onChange={(e) => setCampProjectId(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input
              required
              value={campName}
              onChange={(e) => setCampName(e.target.value)}
              placeholder="Campaign name"
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
            <input
              type="date"
              value={campStart}
              onChange={(e) => setCampStart(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
            />
            <input
              type="date"
              value={campEnd}
              onChange={(e) => setCampEnd(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
            />
          </div>
          <input
            value={campObjective}
            onChange={(e) => setCampObjective(e.target.value)}
            placeholder="Campaign objective (optional)"
            className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCampaignOpen(false)}
              className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-muted)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
            >
              Save Campaign
            </button>
          </div>
        </form>
      )}

      {newOpen && (
        <form
          onSubmit={handleSubmitItem}
          className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3"
        >
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            New Source Content Item (Stored Separately from Variants)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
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
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="">No Campaign</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={contentType}
              onChange={(e) => setContentType(e.target.value as ContentSourceType)}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            >
              <option value="text">Text</option>
              <option value="image">Image</option>
              <option value="video">Video</option>
              <option value="audio">Audio</option>
              <option value="link">Link</option>
              <option value="carousel">Carousel</option>
            </select>
            <input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Topic (e.g. Release Notes)"
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
          </div>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Source title"
            className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
          />
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            placeholder="Master content body (preserved safely while adapting per platform)..."
            className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 text-xs text-[var(--text-primary)]"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1">
              <input
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="Tags (comma separated)"
                className="flex-1 max-w-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <input
                  type="checkbox"
                  checked={isTemplate}
                  onChange={(e) => setIsTemplate(e.target.checked)}
                  className="accent-indigo-500"
                />
                Save as Reusable Template
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                Create & Edit
              </button>
            </div>
          </div>
        </form>
      )}

      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] py-12 text-center space-y-2">
          <FileText className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
          <p className="text-sm text-[var(--text-muted)]">No content items match current filters.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] overflow-hidden">
          <div className="divide-y divide-[var(--border-hairline)]">
            {filteredItems.map((item) => {
              const projName = projects.find((p) => p.id === item.projectId)?.name || 'Unknown';
              const campNameFound = campaigns.find((c) => c.id === item.campaignId)?.name;
              const varCount = variants.filter((v) => v.contentItemId === item.id).length;
              const pubCount = jobs.filter(
                (j) => j.contentItemId === item.id && j.status === 'PUBLISHED'
              ).length;

              return (
                <div
                  key={item.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-black/5 dark:hover:bg-white/[0.02]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenInEditor(item.id)}
                        className="text-sm font-semibold text-[var(--text-primary)] hover:text-indigo-400 text-left truncate"
                      >
                        {item.title}
                      </button>
                      {item.isTemplate && (
                        <span className="text-[11px] font-mono text-indigo-400">template</span>
                      )}
                      {item.archived && (
                        <span className="text-[11px] font-mono text-amber-400">archived</span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono tabular-nums">
                      {projName}
                      {campNameFound ? ` · ${campNameFound}` : ''} · {item.contentType} · rev{' '}
                      {item.revision} · {varCount} variants · {pubCount} published
                      {item.tags.length > 0 ? ` · ${item.tags.join(', ')}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => onOpenInEditor(item.id)}
                      className="rounded-lg bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-500 dark:text-indigo-300 hover:bg-indigo-500/25 whitespace-nowrap shrink-0"
                    >
                      Open Editor
                    </button>
                    {item.isTemplate ? (
                      <button
                        type="button"
                        onClick={() => void onDuplicateItem(item, true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5 whitespace-nowrap shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Use Template
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onDuplicateItem(item, false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5 whitespace-nowrap shrink-0"
                        title="Duplicate item"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Duplicate
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setHistoryItemId(item.id);
                        if (onLoadRevisions) void onLoadRevisions(item.id);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
                    >
                      <History className="w-3.5 h-3.5" />
                      History
                    </button>
                    <button
                      type="button"
                      onClick={() => void onToggleArchiveItem(item)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
                    >
                      {item.archived ? (
                        <>
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </>
                      ) : (
                        <>
                          <Archive className="w-3.5 h-3.5" />
                          Archive
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {historyItem && (
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Revision & Publication History: {historyItem.title}
            </h3>
            <button
              type="button"
              onClick={() => setHistoryItemId(null)}
              className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-[var(--text-primary)]">Revisions</div>
              {itemRevisions.length === 0 ? (
                <p className="text-[var(--text-muted)]">
                  Current revision {historyItem.revision} (save edits in Editor to record snapshots).
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-hairline)]">
                  {itemRevisions.map((r) => (
                    <li key={r.id} className="py-2">
                      <div className="font-mono text-[var(--text-primary)]">
                        Rev {r.revision} · {r.title}
                      </div>
                      <div className="text-[var(--text-muted)]">{r.note}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="space-y-2">
              <div className="font-semibold text-[var(--text-primary)]">Publication Jobs</div>
              {itemPubHistory.length === 0 ? (
                <p className="text-[var(--text-muted)]">No publishing jobs created from this item yet.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-hairline)]">
                  {itemPubHistory.map((j) => (
                    <li key={j.id} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-[var(--text-primary)]">
                        {j.platform} · {j.scheduledAtIso.slice(0, 16).replace('T', ' ')}
                      </span>
                      <span className="font-mono text-[var(--text-muted)]">{j.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
