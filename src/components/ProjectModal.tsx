import React, {useEffect, useState} from 'react';
import {X} from 'lucide-react';
import {
  COVER_PALETTES,
  FIELD_LIMITS,
  Project,
  ProjectStatus,
  ProjectVisibility,
} from '../types/projectos';

interface ProjectModalProps {
  open: boolean;
  editingProject: Project | null;
  onClose: () => void;
  onSave: (payload: {
    name: string;
    symbol: string;
    type: string;
    desc: string;
    status: ProjectStatus;
    visibility: ProjectVisibility;
    coverStart: string;
    coverEnd: string;
  }) => Promise<void>;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  open,
  editingProject,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('◈');
  const [type, setType] = useState('Product & systems');
  const [desc, setDesc] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('In Development');
  const [visibility, setVisibility] = useState<ProjectVisibility>('Private');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    if (editingProject) {
      setName(editingProject.name);
      setSymbol(editingProject.symbol || '◈');
      setType(editingProject.type || 'Project');
      setDesc(editingProject.desc || '');
      setStatus(editingProject.status);
      setVisibility(editingProject.visibility);
      const foundIdx = COVER_PALETTES.findIndex(
        ([s, e]) => s === editingProject.coverStart && e === editingProject.coverEnd
      );
      setPaletteIndex(foundIdx >= 0 ? foundIdx : 0);
    } else {
      setName('');
      setSymbol('◈');
      setType('Product & systems');
      setDesc('');
      setStatus('In Development');
      setVisibility('Private');
      setPaletteIndex(0);
    }
    setError('');
  }, [open, editingProject]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Project name is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const [coverStart, coverEnd] = COVER_PALETTES[paletteIndex] || COVER_PALETTES[0];
      await onSave({
        name: trimmedName.slice(0, FIELD_LIMITS.NAME_MAX),
        symbol: (symbol.trim() || '◈').slice(0, 4),
        type: type.trim().slice(0, FIELD_LIMITS.TYPE_MAX) || 'Project',
        desc: desc.trim().slice(0, FIELD_LIMITS.DESC_MAX),
        status,
        visibility,
        coverStart,
        coverEnd,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save project.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            {editingProject ? 'Edit Project' : 'New Project'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-4 gap-3">
            <div className="col-span-3">
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
                Project Name
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={FIELD_LIMITS.NAME_MAX}
                placeholder="e.g. Core Platform"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
                Symbol
              </label>
              <input
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                maxLength={4}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-center text-[var(--text-primary)] outline-none focus:border-indigo-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
              Category / Type
            </label>
            <input
              value={type}
              onChange={(e) => setType(e.target.value)}
              maxLength={FIELD_LIMITS.TYPE_MAX}
              placeholder="e.g. Engineering, Research, Community"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
              Description
            </label>
            <textarea
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              maxLength={FIELD_LIMITS.DESC_MAX}
              rows={3}
              placeholder="Purpose, scope, and deliverables"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-400"
              >
                <option value="In Development">In Development</option>
                <option value="Active">Active</option>
                <option value="Paused">Paused</option>
                <option value="Background">Background</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
                Visibility
              </label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as ProjectVisibility)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-400"
              >
                <option value="Private">Private</option>
                <option value="Link Only">Link Only</option>
                <option value="Public">Public</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-muted)] mb-1.5">
              Cover Theme
            </label>
            <div className="flex items-center gap-2">
              {COVER_PALETTES.map(([c1, c2], idx) => (
                <button
                  key={c1}
                  type="button"
                  onClick={() => setPaletteIndex(idx)}
                  className={`h-7 w-10 rounded-lg border transition-transform ${
                    paletteIndex === idx
                      ? 'border-white scale-105'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                  style={{background: `linear-gradient(120deg, ${c1}, ${c2})`}}
                  aria-label={`Theme ${idx + 1}`}
                />
              ))}
            </div>
          </div>

          {error && <p className="text-xs text-rose-400">{error}</p>}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-400 disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save Project'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
