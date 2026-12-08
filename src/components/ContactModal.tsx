import React, {useEffect, useState} from 'react';
import {LocateFixed, X} from 'lucide-react';
import {normalizeTelegramHandle} from '../lib/contactLinks';
import {findCountryAt, getWorldAtlasData} from '../lib/worldAtlas';
import {
  ContactCategory,
  FIELD_LIMITS,
  NetworkContact,
  Project,
} from '../types/projectos';

export interface ContactModalInitialDraft {
  lat?: number;
  lng?: number;
  locationName?: string;
  projectIds?: string[];
}

interface ContactModalProps {
  open: boolean;
  editingContact: NetworkContact | null;
  initialDraft?: ContactModalInitialDraft;
  projects: Project[];
  onClose: () => void;
  onSave: (
    payload: Omit<NetworkContact, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    editingId?: string
  ) => Promise<void>;
}

export const ContactModal: React.FC<ContactModalProps> = ({
  open,
  editingContact,
  initialDraft,
  projects,
  onClose,
  onSave,
}) => {
  const worldMap = getWorldAtlasData();

  const [cName, setCName] = useState('');
  const [cOrg, setCOrg] = useState('');
  const [cCat, setCCat] = useState<ContactCategory>('team');
  const [cRole, setCRole] = useState('');
  const [cLocation, setCLocation] = useState('');
  const [cCountry, setCCountry] = useState('');
  const [cLat, setCLat] = useState('');
  const [cLng, setCLng] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cTelegram, setCTelegram] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cUrl, setCUrl] = useState('');
  const [cNotes, setCNotes] = useState('');
  const [cProjects, setCProjects] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLocationError('');
    setLocating(false);

    if (editingContact) {
      setCName(editingContact.name);
      setCOrg(editingContact.organization);
      setCCat(editingContact.category);
      setCRole(editingContact.role);
      setCCountry(findCountryAt(editingContact.lng, editingContact.lat));
      setCLocation(editingContact.locationName);
      setCLat(String(editingContact.lat));
      setCLng(String(editingContact.lng));
      setCPhone(editingContact.phone || '');
      setCTelegram(editingContact.telegram || '');
      setCEmail(editingContact.email);
      setCUrl(editingContact.url);
      setCNotes(editingContact.notes);
      setCProjects(editingContact.projectIds);
    } else {
      const lat = initialDraft?.lat;
      const lng = initialDraft?.lng;
      const detectedCountry =
        initialDraft?.locationName ||
        (typeof lat === 'number' && typeof lng === 'number' ? findCountryAt(lng, lat) : '');
      setCName('');
      setCOrg('');
      setCCat('team');
      setCRole('');
      setCCountry(detectedCountry);
      setCLocation(initialDraft?.locationName || detectedCountry);
      setCLat(typeof lat === 'number' ? String(lat) : '');
      setCLng(typeof lng === 'number' ? String(lng) : '');
      setCPhone('');
      setCTelegram('');
      setCEmail('');
      setCUrl('');
      setCNotes('');
      setCProjects(
        initialDraft?.projectIds && initialDraft.projectIds.length > 0
          ? initialDraft.projectIds
          : projects[0]
          ? [projects[0].id]
          : []
      );
    }
  }, [open, editingContact, initialDraft, projects]);

  if (!open) return null;

  const handleSelectCountry = (countryName: string) => {
    setLocationError('');
    const prevCountry = cCountry;
    setCCountry(countryName);
    if (!countryName) return;
    const match = worldMap.countryOptions.find((item) => item.name === countryName);
    if (!match) return;
    setCLat(String(match.lat));
    setCLng(String(match.lng));
    if (!cLocation.trim() || cLocation.trim() === prevCountry) {
      setCLocation(match.name);
    }
  };

  const handleDetectLocation = () => {
    setLocationError('');
    if (!('geolocation' in navigator)) {
      setLocationError('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(2));
        const lng = Number(pos.coords.longitude.toFixed(2));
        const detected = findCountryAt(lng, lat);
        const prevCountry = cCountry;
        setCLat(String(lat));
        setCLng(String(lng));
        if (detected) {
          setCCountry(detected);
          if (!cLocation.trim() || cLocation.trim() === prevCountry) {
            setCLocation(detected);
          }
        }
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setLocationError(
          err.code === err.PERMISSION_DENIED
            ? 'Location access denied. Select a country or enter coordinates manually.'
            : 'Unable to detect current location. Select a country instead.'
        );
      },
      {enableHighAccuracy: false, timeout: 8000, maximumAge: 60000}
    );
  };

  const handleToggleProjectLink = (pid: string) => {
    setCProjects((prev) => {
      if (prev.includes(pid)) return prev.filter((id) => id !== pid);
      if (prev.length >= FIELD_LIMITS.MAX_BOUNDED_ARRAY) return prev;
      return [...prev, pid];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) return;
    setSaving(true);
    try {
      const payload: Omit<NetworkContact, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> = {
        name: cName.trim().slice(0, FIELD_LIMITS.CONTACT_NAME_MAX),
        organization: cOrg.trim().slice(0, 120),
        category: cCat,
        role: cRole.trim().slice(0, 100),
        locationName: cLocation.trim().slice(0, 120),
        lat: Math.max(-90, Math.min(90, Number(cLat) || 0)),
        lng: Math.max(-180, Math.min(180, Number(cLng) || 0)),
        email: cEmail.trim().slice(0, 200),
        phone: cPhone.trim().slice(0, 40),
        telegram: normalizeTelegramHandle(cTelegram).slice(0, 64),
        url: cUrl.trim().slice(0, 300),
        notes: cNotes.trim().slice(0, 1000),
        projectIds: cProjects.slice(0, FIELD_LIMITS.MAX_BOUNDED_ARRAY),
      };
      await onSave(payload, editingContact?.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            {editingContact ? 'Edit Network Contact' : 'Add Network Contact'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Name</label>
              <input
                required
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                placeholder="Person or organization"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Group</label>
              <select
                value={cCat}
                onChange={(e) => setCCat(e.target.value as ContactCategory)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="team">Blue — Team & Staff</option>
                <option value="partner">Purple — Partners & Orgs</option>
                <option value="community">Green — Contacts & Community</option>
                <option value="service">Orange — Services & Suppliers</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Organization</label>
              <input
                value={cOrg}
                onChange={(e) => setCOrg(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Role</label>
              <input
                value={cRole}
                onChange={(e) => setCRole(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-canvas)]/50 p-3">
            <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
              <div className="flex-1">
                <label className="block text-xs text-[var(--text-muted)] mb-1">
                  Country / Territory (auto-fills coordinates)
                </label>
                <select
                  value={cCountry}
                  onChange={(e) => handleSelectCountry(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                >
                  <option value="">Select a country…</option>
                  {worldMap.countryOptions.map((item) => (
                    <option key={item.id} value={item.name}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handleDetectLocation}
                disabled={locating}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-400/40 bg-indigo-500/10 px-3 py-2 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-60 whitespace-nowrap"
              >
                <LocateFixed className="w-3.5 h-3.5" />
                {locating ? 'Locating…' : 'Use My Location'}
              </button>
            </div>

            {locationError && <p className="text-[11px] text-rose-400">{locationError}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Location</label>
                <input
                  value={cLocation}
                  onChange={(e) => setCLocation(e.target.value)}
                  placeholder="City, Country"
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Latitude</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={cLat}
                  onChange={(e) => setCLat(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Longitude</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={cLng}
                  onChange={(e) => setCLng(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">
                Phone (WhatsApp / Call / Telegram)
              </label>
              <input
                type="tel"
                maxLength={40}
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
                placeholder="+1 555 010 9988"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs font-mono text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">
                Telegram Username (optional)
              </label>
              <input
                type="text"
                maxLength={64}
                value={cTelegram}
                onChange={(e) => setCTelegram(e.target.value)}
                placeholder="@username (uses phone if blank)"
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Email</label>
              <input
                type="email"
                value={cEmail}
                onChange={(e) => setCEmail(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">Website / Link</label>
              <input
                value={cUrl}
                onChange={(e) => setCUrl(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1.5">
              Linked Projects (Multi-project connections supported)
            </label>
            {projects.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No projects created yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {projects.map((p) => {
                  const checked = cProjects.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleToggleProjectLink(p.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                        checked
                          ? 'border-indigo-400 bg-indigo-500/20 text-indigo-300'
                          : 'border-[var(--border-hairline)] text-[var(--text-muted)]'
                      }`}
                    >
                      {p.symbol} {p.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">Notes</label>
            <textarea
              value={cNotes}
              onChange={(e) => setCNotes(e.target.value)}
              rows={2}
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-3 py-2 text-xs text-[var(--text-primary)]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border-hairline)] px-4 py-2 text-xs text-[var(--text-primary)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !cName.trim()}
              className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Contact'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
