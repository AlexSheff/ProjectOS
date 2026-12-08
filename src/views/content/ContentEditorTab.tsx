import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  Bold,
  CalendarPlus,
  CheckCircle2,
  Eye,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  Send,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  AIProviderConfig,
  ContentItem,
  ContentMediaType,
  ContentPlatform,
  ContentVariant,
  MediaAsset,
  PublishingChannel,
  RecurrenceRule,
  VariantWorkflowStatus,
} from '../../types/contentFactory';
import {
  ALL_PLATFORMS,
  COMMON_TIMEZONES,
  adaptContentItemToVariant,
  composeVariantFullText,
  formatEpochInTimeZone,
  getPlatformSpec,
  toUtcEpochAndIso,
  validateVariantForPlatform,
} from '../../lib/contentAdapters';
import {requestAiVariantDraft} from '../../lib/contentBackendClient';

interface ContentEditorTabProps {
  ownerId: string;
  contentItems: ContentItem[];
  selectedItemId: string | null;
  variants: ContentVariant[];
  mediaAssets: MediaAsset[];
  channels: PublishingChannel[];
  aiConfig: AIProviderConfig | null;
  defaultTimezone: string;
  onSelectItem: (itemId: string) => void;
  onSaveSourceItem: (item: ContentItem, revisionNote: string) => Promise<void>;
  onSaveVariant: (variant: ContentVariant) => Promise<void>;
  onUploadMediaFile: (file: File, projectId: string, contentItemId?: string) => Promise<MediaAsset>;
  onAddMediaUrl: (payload: {
    projectId: string;
    contentItemId?: string;
    name: string;
    mediaType: ContentMediaType;
    sourceUrl: string;
    altText: string;
  }) => Promise<MediaAsset>;
  onEnqueuePublishingJob: (payload: {
    variant: ContentVariant;
    channel: PublishingChannel;
    scheduledAtIso: string;
    scheduledEpochMs: number;
    timezone: string;
    recurrenceRule: RecurrenceRule;
  }) => Promise<void>;
}

export const ContentEditorTab: React.FC<ContentEditorTabProps> = ({
  ownerId,
  contentItems,
  selectedItemId,
  variants,
  mediaAssets,
  channels,
  aiConfig,
  defaultTimezone,
  onSelectItem,
  onSaveSourceItem,
  onSaveVariant,
  onUploadMediaFile,
  onAddMediaUrl,
  onEnqueuePublishingJob,
}) => {
  const activeItem = useMemo(
    () =>
      contentItems.find((i) => i.id === selectedItemId) ||
      contentItems.find((i) => !i.archived) ||
      contentItems[0] ||
      null,
    [contentItems, selectedItemId]
  );

  const [sourceDraft, setSourceDraft] = useState<ContentItem | null>(activeItem);
  const [revisionNote, setRevisionNote] = useState('Edited source content');
  const [savingSource, setSavingSource] = useState(false);

  const [activePlatform, setActivePlatform] = useState<ContentPlatform>('facebook_page');
  const [variantDraft, setVariantDraft] = useState<ContentVariant | null>(null);
  const [savingVariant, setSavingVariant] = useState(false);

  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [mediaNameInput, setMediaNameInput] = useState('');
  const [mediaTypeInput, setMediaTypeInput] = useState<ContentMediaType>('image');
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaError, setMediaError] = useState('');

  const [scheduleTz, setScheduleTz] = useState(defaultTimezone || 'UTC');
  const [scheduleDateTime, setScheduleDateTime] = useState(() =>
    formatEpochInTimeZone(Date.now() + 3600_000, defaultTimezone || 'UTC').replace(' ', 'T')
  );
  const [selectedChannelId, setSelectedChannelId] = useState('');
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule>('none');

  // Explicit AI Data Disclosure Modal state
  const [aiDisclosureOpen, setAiDisclosureOpen] = useState(false);
  const [aiTone, setAiTone] = useState('Clear, factual, zero-hype tone tailored for platform audience');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');

  const sourceTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setSourceDraft(activeItem);
  }, [activeItem]);

  const existingVariant = useMemo(() => {
    if (!activeItem) return undefined;
    return variants.find(
      (v) => v.contentItemId === activeItem.id && v.platform === activePlatform
    );
  }, [activeItem, variants, activePlatform]);

  useEffect(() => {
    if (!activeItem) {
      setVariantDraft(null);
      return;
    }
    if (existingVariant) {
      setVariantDraft(existingVariant);
    } else {
      setVariantDraft(
        adaptContentItemToVariant(activeItem, activePlatform, ownerId, mediaAssets)
      );
    }
  }, [activeItem, activePlatform, existingVariant, ownerId, mediaAssets]);

  const matchingChannels = useMemo(() => {
    if (!activeItem) return [];
    return channels.filter(
      (c) => c.projectId === activeItem.projectId && c.platform === activePlatform && c.enabled
    );
  }, [channels, activeItem, activePlatform]);

  useEffect(() => {
    setSelectedChannelId(matchingChannels[0]?.id || '');
  }, [matchingChannels]);

  if (!activeItem || !sourceDraft) {
    return (
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] py-14 text-center space-y-2">
        <p className="text-sm text-[var(--text-muted)]">
          No content items exist yet. Create one in Content Library first.
        </p>
      </div>
    );
  }

  const insertFormat = (prefix: string, suffix = '') => {
    const el = sourceTextareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = sourceDraft.body.slice(start, end) || 'text';
    const nextBody =
      sourceDraft.body.slice(0, start) +
      prefix +
      selected +
      suffix +
      sourceDraft.body.slice(end);
    setSourceDraft({...sourceDraft, body: nextBody});
  };

  const spec = getPlatformSpec(activePlatform);
  const activeChannel = matchingChannels.find((c) => c.id === selectedChannelId);
  const liveValidation = variantDraft
    ? validateVariantForPlatform(variantDraft, mediaAssets, activeChannel)
    : {characterCount: 0, errors: [], manualOnly: false};

  const aiEnabled = Boolean(aiConfig?.enabled && aiConfig?.hasApiKey);

  const handleSaveSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSource(true);
    try {
      await onSaveSourceItem(
        {...sourceDraft, revision: sourceDraft.revision + 1},
        revisionNote.trim() || 'Updated source item'
      );
    } finally {
      setSavingSource(false);
    }
  };

  const handleReAdaptFromSource = () => {
    const adapted = adaptContentItemToVariant(
      sourceDraft,
      activePlatform,
      ownerId,
      mediaAssets,
      variantDraft || undefined
    );
    setVariantDraft({...adapted, workflowStatus: 'DRAFT', aiGenerated: false});
  };

  const handlePersistVariant = async (nextStatus?: VariantWorkflowStatus) => {
    if (!variantDraft) return;
    setSavingVariant(true);
    try {
      const check = validateVariantForPlatform(variantDraft, mediaAssets, activeChannel);
      const payload: ContentVariant = {
        ...variantDraft,
        workflowStatus: nextStatus || variantDraft.workflowStatus,
        characterCount: check.characterCount,
        validationErrors: check.errors,
      };
      await onSaveVariant(payload);
      setVariantDraft(payload);
    } finally {
      setSavingVariant(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMediaBusy(true);
    setMediaError('');
    try {
      const asset = await onUploadMediaFile(file, sourceDraft.projectId, sourceDraft.id);
      if (!sourceDraft.mediaAssetIds.includes(asset.id)) {
        setSourceDraft({
          ...sourceDraft,
          mediaAssetIds: [...sourceDraft.mediaAssetIds, asset.id].slice(0, 10),
        });
      }
      if (variantDraft && !variantDraft.mediaAssetIds.includes(asset.id)) {
        setVariantDraft({
          ...variantDraft,
          mediaAssetIds: [...variantDraft.mediaAssetIds, asset.id].slice(0, 10),
        });
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Media upload failed.');
    } finally {
      setMediaBusy(false);
      e.target.value = '';
    }
  };

  const handleAttachMediaUrl = async () => {
    if (!mediaUrlInput.trim()) return;
    setMediaBusy(true);
    setMediaError('');
    try {
      const asset = await onAddMediaUrl({
        projectId: sourceDraft.projectId,
        contentItemId: sourceDraft.id,
        name: mediaNameInput.trim() || 'External Media',
        mediaType: mediaTypeInput,
        sourceUrl: mediaUrlInput.trim(),
        altText: mediaNameInput.trim() || sourceDraft.title,
      });
      setMediaUrlInput('');
      setMediaNameInput('');
      setSourceDraft({
        ...sourceDraft,
        mediaAssetIds: [...sourceDraft.mediaAssetIds, asset.id].slice(0, 10),
      });
      if (variantDraft) {
        setVariantDraft({
          ...variantDraft,
          mediaAssetIds: [...variantDraft.mediaAssetIds, asset.id].slice(0, 10),
        });
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Failed to attach media URL.');
    } finally {
      setMediaBusy(false);
    }
  };

  const handleRunAiAssist = async () => {
    if (!aiConfig || !variantDraft) return;
    setAiBusy(true);
    setAiError('');
    try {
      const generated = await requestAiVariantDraft({
        provider: aiConfig.provider,
        model: aiConfig.model,
        platform: activePlatform,
        sourceTitle: sourceDraft.title,
        sourceBody: sourceDraft.body,
        hashtags: sourceDraft.hashtags,
        ctaText: sourceDraft.ctaText,
        ctaUrl: sourceDraft.ctaUrl,
        toneInstruction: aiTone,
        explicitUserConsent: true,
      });
      const updated: ContentVariant = {
        ...variantDraft,
        title: generated.title || variantDraft.title,
        body: generated.body || variantDraft.body,
        hashtags: generated.hashtags?.length ? generated.hashtags.slice(0, 10) : variantDraft.hashtags,
        aiGenerated: true,
        aiProvider: `${aiConfig.provider}:${aiConfig.model}`,
        workflowStatus: 'DRAFT', // Explicit approval required
      };
      const check = validateVariantForPlatform(updated, mediaAssets, activeChannel);
      updated.characterCount = check.characterCount;
      updated.validationErrors = check.errors;
      setVariantDraft(updated);
      setAiDisclosureOpen(false);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI generation failed.');
    } finally {
      setAiBusy(false);
    }
  };

  const projectMedia = mediaAssets.filter((m) => m.projectId === sourceDraft.projectId);

  return (
    <div className="space-y-6">
      {/* Item Selector Bar */}
      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <span className="text-xs text-[var(--text-muted)] whitespace-nowrap">Editing Source:</span>
          <select
            value={activeItem.id}
            onChange={(e) => onSelectItem(e.target.value)}
            className="flex-1 max-w-md rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
          >
            {contentItems.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title} (rev {i.revision})
              </option>
            ))}
          </select>
        </div>
        <div className="text-xs font-mono text-[var(--text-muted)] tabular-nums">
          Source Revision {sourceDraft.revision} · Original preserved independently
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Left Column: Master Source Editor & Media */}
        <div className="space-y-5">
          <form
            onSubmit={handleSaveSource}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Master Source Material
              </h2>
              <span className="text-xs font-mono text-[var(--text-muted)]">
                {sourceDraft.contentType}
              </span>
            </div>

            <input
              required
              value={sourceDraft.title}
              onChange={(e) => setSourceDraft({...sourceDraft, title: e.target.value})}
              placeholder="Source headline"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm font-medium text-[var(--text-primary)]"
            />

            {/* Formatting Toolbar */}
            <div className="flex items-center gap-1 border-b border-[var(--border-hairline)] pb-2">
              <button
                type="button"
                onClick={() => insertFormat('## ', '')}
                className="p-1.5 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                title="Heading"
              >
                <Heading2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => insertFormat('**', '**')}
                className="p-1.5 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                title="Bold"
              >
                <Bold className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => insertFormat('_', '_')}
                className="p-1.5 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                title="Italic"
              >
                <Italic className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => insertFormat('\n- ', '')}
                className="p-1.5 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                title="Bullet list"
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => insertFormat('[', '](https://)')}
                className="p-1.5 rounded hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                title="Insert Link"
              >
                <Link2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <textarea
              ref={sourceTextareaRef}
              value={sourceDraft.body}
              onChange={(e) => setSourceDraft({...sourceDraft, body: e.target.value})}
              rows={7}
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 text-xs text-[var(--text-primary)] leading-relaxed"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={sourceDraft.hashtags.join(', ')}
                onChange={(e) =>
                  setSourceDraft({
                    ...sourceDraft,
                    hashtags: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .slice(0, 10),
                  })
                }
                placeholder="Hashtags (comma separated)"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <input
                value={sourceDraft.mentions.join(', ')}
                onChange={(e) =>
                  setSourceDraft({
                    ...sourceDraft,
                    mentions: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean)
                      .slice(0, 10),
                  })
                }
                placeholder="Mentions (comma separated)"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <input
                value={sourceDraft.ctaText}
                onChange={(e) => setSourceDraft({...sourceDraft, ctaText: e.target.value})}
                placeholder="CTA label (e.g. Read Release)"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
              <input
                value={sourceDraft.ctaUrl}
                onChange={(e) => setSourceDraft({...sourceDraft, ctaUrl: e.target.value})}
                placeholder="CTA URL (https://...)"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border-hairline)]">
              <input
                value={revisionNote}
                onChange={(e) => setRevisionNote(e.target.value)}
                placeholder="Revision note"
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              />
              <button
                type="submit"
                disabled={savingSource}
                className="rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 whitespace-nowrap"
              >
                {savingSource ? 'Saving…' : 'Save Source Revision'}
              </button>
            </div>
          </form>

          {/* Media Library & Attachments */}
          <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Media Attachments
              </h3>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5 cursor-pointer whitespace-nowrap">
                <Upload className="w-3.5 h-3.5" />
                <span>{mediaBusy ? 'Uploading…' : 'Upload to Storage'}</span>
                <input
                  type="file"
                  accept="image/*,video/*,audio/*"
                  onChange={(e) => void handleFileUpload(e)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                value={mediaUrlInput}
                onChange={(e) => setMediaUrlInput(e.target.value)}
                placeholder="https://... media URL"
                className="sm:col-span-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              />
              <select
                value={mediaTypeInput}
                onChange={(e) => setMediaTypeInput(e.target.value as ContentMediaType)}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="image">Image</option>
                <option value="video">Video</option>
                <option value="audio">Audio</option>
                <option value="document">Document</option>
              </select>
              <button
                type="button"
                disabled={mediaBusy || !mediaUrlInput.trim()}
                onClick={() => void handleAttachMediaUrl()}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5 disabled:opacity-45 whitespace-nowrap"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                Add URL
              </button>
            </div>

            {mediaError && <p className="text-xs text-rose-400">{mediaError}</p>}

            {projectMedia.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No media assets attached to this project yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {projectMedia.map((asset) => {
                  const attachedToVariant = Boolean(
                    variantDraft?.mediaAssetIds.includes(asset.id)
                  );
                  const previewSrc = asset.downloadUrl || asset.sourceUrl;
                  return (
                    <div
                      key={asset.id}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-2.5 flex items-center gap-2.5"
                    >
                      {previewSrc && asset.mediaType === 'image' ? (
                        <img
                          src={previewSrc}
                          alt={asset.altText || asset.name}
                          className="w-11 h-11 rounded object-cover shrink-0 bg-black/20"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded bg-indigo-500/15 grid place-items-center text-[10px] font-mono text-indigo-400 shrink-0">
                          {asset.mediaType}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {asset.name}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]">
                          {asset.mediaType}
                        </div>
                      </div>
                      {variantDraft && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextIds = attachedToVariant
                              ? variantDraft.mediaAssetIds.filter((id) => id !== asset.id)
                              : [...variantDraft.mediaAssetIds, asset.id].slice(0, 10);
                            setVariantDraft({...variantDraft, mediaAssetIds: nextIds});
                          }}
                          className={`rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                            attachedToVariant
                              ? 'bg-indigo-500 text-white'
                              : 'border border-[var(--border-hairline)] text-[var(--text-muted)]'
                          }`}
                        >
                          {attachedToVariant ? 'Attached' : 'Attach'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Platform Variant Editor, Preview & Scheduling */}
        <div className="space-y-5">
          <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Platform Variant & Preview
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleReAdaptFromSource}
                  className="rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] hover:bg-white/5 whitespace-nowrap"
                >
                  Adapt from Source
                </button>
                <button
                  type="button"
                  disabled={!aiEnabled}
                  title={
                    aiEnabled
                      ? 'Open explicit AI disclosure & generation modal'
                      : 'Configure and enable optional AI provider in Content Settings first'
                  }
                  onClick={() => setAiDisclosureOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs text-indigo-400 hover:bg-indigo-500/10 disabled:opacity-40 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  AI Assist
                </button>
              </div>
            </div>

            {/* Platform Tabs */}
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-hairline)] pb-3">
              {ALL_PLATFORMS.map((plat) => {
                const pSpec = getPlatformSpec(plat);
                const hasSaved = variants.some(
                  (v) => v.contentItemId === activeItem.id && v.platform === plat
                );
                return (
                  <button
                    key={plat}
                    type="button"
                    onClick={() => setActivePlatform(plat)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      activePlatform === plat
                        ? 'bg-indigo-500 text-white'
                        : 'border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {pSpec.shortLabel}
                    {hasSaved ? ' ·' : ''}
                  </button>
                );
              })}
            </div>

            {variantDraft && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--text-muted)]">
                    {spec.label} · {spec.apiName}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-muted)]">
                    {liveValidation.characterCount}/{spec.maxMediaCaptionChars && variantDraft.mediaAssetIds.length > 0
                      ? spec.maxMediaCaptionChars
                      : spec.maxBodyChars}{' '}
                    chars · {variantDraft.workflowStatus}
                  </span>
                </div>

                {spec.platform === 'facebook_group' && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
                    Facebook Groups API is deprecated by Meta. Variants remain editable for copy-paste and queue tracking under <span className="font-mono">REQUIRES_MANUAL_ACTION</span>.
                  </div>
                )}

                <input
                  value={variantDraft.title}
                  onChange={(e) => setVariantDraft({...variantDraft, title: e.target.value})}
                  placeholder="Variant title (optional depending on platform)"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />

                <textarea
                  value={variantDraft.body}
                  onChange={(e) => setVariantDraft({...variantDraft, body: e.target.value})}
                  rows={5}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 text-xs text-[var(--text-primary)] leading-relaxed"
                />

                {liveValidation.errors.length > 0 && (
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 space-y-1">
                    {liveValidation.errors.map((errMsg, idx) => (
                      <div key={idx} className="flex items-center gap-1.5 text-xs text-rose-300">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{errMsg}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Workflow State & Save */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  <div className="flex items-center gap-1.5">
                    {(['DRAFT', 'REVIEW', 'APPROVED'] as VariantWorkflowStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => void handlePersistVariant(st)}
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-mono transition-colors ${
                          variantDraft.workflowStatus === st
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'border border-[var(--border-hairline)] text-[var(--text-muted)]'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={savingVariant}
                    onClick={() => void handlePersistVariant()}
                    className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 whitespace-nowrap"
                  >
                    {savingVariant ? 'Saving…' : 'Save Variant'}
                  </button>
                </div>

                {/* Live Destination Preview */}
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                      <Eye className="w-3.5 h-3.5" />
                      {spec.label} Preview
                    </span>
                    {variantDraft.aiGenerated && (
                      <span className="font-mono text-[11px] text-indigo-400">
                        AI Draft ({variantDraft.aiProvider})
                      </span>
                    )}
                  </div>
                  <pre className="whitespace-pre-wrap font-sans text-xs text-[var(--text-primary)] leading-relaxed">
                    {composeVariantFullText(variantDraft) || '(Empty variant)'}
                  </pre>
                  {variantDraft.mediaAssetIds.length > 0 && (
                    <div className="text-[11px] font-mono text-[var(--text-muted)] pt-1">
                      Attached media: {variantDraft.mediaAssetIds.length} asset(s)
                    </div>
                  )}
                </div>

                {/* Queue / Schedule Controls */}
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-4 space-y-3">
                  <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <CalendarPlus className="w-3.5 h-3.5 text-indigo-400" />
                    Schedule Variant to Queue
                  </div>
                  {matchingChannels.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No enabled {spec.label} channel configured for this project yet. Add one in the Channels tab.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <select
                        value={selectedChannelId}
                        onChange={(e) => setSelectedChannelId(e.target.value)}
                        className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      >
                        {matchingChannels.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.displayName} ({c.status})
                          </option>
                        ))}
                      </select>
                      <select
                        value={recurrenceRule}
                        onChange={(e) => setRecurrenceRule(e.target.value as RecurrenceRule)}
                        className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      >
                        <option value="none">One-time</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                      </select>
                      <input
                        type="datetime-local"
                        value={scheduleDateTime}
                        onChange={(e) => setScheduleDateTime(e.target.value)}
                        className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs font-mono text-[var(--text-primary)]"
                      />
                      <select
                        value={scheduleTz}
                        onChange={(e) => setScheduleTz(e.target.value)}
                        className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                      >
                        {COMMON_TIMEZONES.map((tz) => (
                          <option key={tz} value={tz}>
                            {tz}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {matchingChannels.length > 0 && activeChannel && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {variantDraft.workflowStatus !== 'APPROVED'
                          ? 'Approve variant first for scheduled dispatch.'
                          : liveValidation.manualOnly
                          ? 'Queues as REQUIRES_MANUAL_ACTION'
                          : 'Queues as SCHEDULED'}
                      </span>
                      <button
                        type="button"
                        disabled={liveValidation.errors.length > 0}
                        onClick={() => {
                          const {epochMs, iso} = toUtcEpochAndIso(scheduleDateTime, scheduleTz);
                          void onEnqueuePublishingJob({
                            variant: variantDraft,
                            channel: activeChannel,
                            scheduledAtIso: iso,
                            scheduledEpochMs: epochMs,
                            timezone: scheduleTz,
                            recurrenceRule,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-40 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Add to Queue
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </div>

      {/* Explicit AI Data Disclosure Modal */}
      {aiDisclosureOpen && aiConfig && (
        <div className="fixed inset-0 z-50 bg-black/70 grid place-items-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                AI Data Transmission Disclosure
              </h3>
              <span className="font-mono text-xs text-indigo-400">
                {aiConfig.provider} · {aiConfig.model}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Only the explicitly selected content below will be transmitted from your server-side Cloud Function to the configured AI provider. Private project tasks, finances, and OAuth secrets are never included. Generated drafts always require manual review before publishing.
            </p>
            <pre className="max-h-44 overflow-y-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)] p-3 text-[11px] font-mono text-[var(--text-muted)] whitespace-pre-wrap">
              {JSON.stringify(
                {
                  targetPlatform: activePlatform,
                  sourceTitle: sourceDraft.title,
                  sourceBody: sourceDraft.body,
                  hashtags: sourceDraft.hashtags,
                  ctaText: sourceDraft.ctaText,
                  ctaUrl: sourceDraft.ctaUrl,
                },
                null,
                2
              )}
            </pre>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">
                Adaptation Instruction
              </label>
              <input
                value={aiTone}
                onChange={(e) => setAiTone(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-1.5 text-xs text-[var(--text-primary)]"
              />
            </div>
            {aiError && <p className="text-xs text-rose-400">{aiError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAiDisclosureOpen(false)}
                className="rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs text-[var(--text-muted)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void handleRunAiAssist()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {aiBusy ? 'Generating Draft…' : 'Send Selected Content'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
