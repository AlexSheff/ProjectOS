import React, {useMemo, useRef, useState} from 'react';
import {
  ExternalLink,
  Globe2,
  Mail,
  MapPin,
  MessageCircle,
  Network,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {ContactModal, ContactModalInitialDraft} from '../components/ContactModal';
import {
  normalizeTelegramHandle,
  sanitizeTelHref,
  telegramHref,
  whatsappHref,
} from '../lib/contactLinks';
import {findCountryAt, getWorldAtlasData, MAP_HEIGHT, MAP_WIDTH} from '../lib/worldAtlas';
import {
  CATEGORY_META,
  ContactCategory,
  NetworkContact,
  Project,
} from '../types/projectos';

interface NetworkViewProps {
  projects: Project[];
  contacts: NetworkContact[];
  selectedContactId?: string | null;
  onClearSelectedContact?: () => void;
  onCreateContact: (payload: Omit<NetworkContact, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateContact: (contactId: string, patch: Partial<NetworkContact>) => Promise<void>;
  onDeleteContact: (contact: NetworkContact) => void;
  onOpenProject: (projectId: string) => void;
}

type MapMode = 'geo' | 'graph';

export const NetworkView: React.FC<NetworkViewProps> = ({
  projects,
  contacts,
  selectedContactId,
  onClearSelectedContact,
  onCreateContact,
  onUpdateContact,
  onDeleteContact,
  onOpenProject,
}) => {
  const [mapMode, setMapMode] = useState<MapMode>('geo');
  const [activeGroups, setActiveGroups] = useState<Record<ContactCategory, boolean>>({
    team: true,
    partner: true,
    community: true,
    service: true,
  });
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({x: 0, y: 0});
  const [hoveredCountry, setHoveredCountry] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
    moved: boolean;
  }>({active: false, startX: 0, startY: 0, panX: 0, panY: 0, moved: false});

  const [inspectedId, setInspectedId] = useState<string | null>(selectedContactId || null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<NetworkContact | null>(null);
  const [modalDraft, setModalDraft] = useState<ContactModalInitialDraft | undefined>(undefined);

  const worldMap = useMemo(() => getWorldAtlasData(), []);

  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (!activeGroups[c.category]) return false;
      if (projectFilter && !c.projectIds.includes(projectFilter)) return false;
      if (!q) return true;
      const linkedNames = c.projectIds
        .map((pid) => projectMap.get(pid)?.name || '')
        .join(' ')
        .toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.organization.toLowerCase().includes(q) ||
        c.locationName.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.telegram || '').toLowerCase().includes(q) ||
        linkedNames.includes(q)
      );
    });
  }, [contacts, activeGroups, projectFilter, search, projectMap]);

  const inspectedContact = useMemo(
    () => contacts.find((c) => c.id === (selectedContactId || inspectedId)) || null,
    [contacts, selectedContactId, inspectedId]
  );

  const toggleGroup = (cat: ContactCategory) => {
    setActiveGroups((prev) => ({...prev, [cat]: !prev[cat]}));
  };

  const openNewContactModal = (lat?: number, lng?: number, prefillLocation = '') => {
    setEditingContact(null);
    setModalDraft({
      lat,
      lng,
      locationName: prefillLocation,
      projectIds: projectFilter ? [projectFilter] : projects[0] ? [projects[0].id] : [],
    });
    setModalOpen(true);
  };

  const openEditContactModal = (c: NetworkContact) => {
    setEditingContact(c);
    setModalDraft(undefined);
    setModalOpen(true);
  };

  const handleMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (dragStateRef.current.moved) {
      dragStateRef.current.moved = false;
      return;
    }
    if (mapMode !== 'geo' || !svgRef.current) return;
    if ((e.target as HTMLElement).dataset?.marker === 'true') return;

    const rect = svgRef.current.getBoundingClientRect();
    const viewX = ((e.clientX - rect.left) / rect.width) * MAP_WIDTH;
    const viewY = ((e.clientY - rect.top) / rect.height) * MAP_HEIGHT;
    const unzoomedX = (viewX - MAP_WIDTH / 2 - pan.x) / zoom + MAP_WIDTH / 2;
    const unzoomedY = (viewY - MAP_HEIGHT / 2 - pan.y) / zoom + MAP_HEIGHT / 2;

    const inverted = worldMap.projection.invert?.([unzoomedX, unzoomedY]);
    if (!inverted) return;
    const [lng, lat] = inverted;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const clampedLat = Number(Math.max(-85, Math.min(85, lat)).toFixed(2));
    const clampedLng = Number(Math.max(-180, Math.min(180, lng)).toFixed(2));
    const detected = hoveredCountry || findCountryAt(clampedLng, clampedLat);

    openNewContactModal(clampedLat, clampedLng, detected);
  };

  // Graph node layout computation
  const graphLayout = useMemo(() => {
    const visibleProjects = projectFilter
      ? projects.filter((p) => p.id === projectFilter)
      : projects;

    const projNodes = visibleProjects.map((p, i) => {
      const angle = (i / Math.max(1, visibleProjects.length)) * Math.PI * 2 - Math.PI / 2;
      const rx = visibleProjects.length === 1 ? 0 : 145;
      const ry = visibleProjects.length === 1 ? 0 : 95;
      return {
        project: p,
        x: 500 + Math.cos(angle) * rx,
        y: 250 + Math.sin(angle) * ry,
      };
    });

    const contactNodes = filteredContacts.map((c, i) => {
      const angle = (i / Math.max(1, filteredContacts.length)) * Math.PI * 2;
      const rx = 350;
      const ry = 190;
      return {
        contact: c,
        x: 500 + Math.cos(angle) * rx,
        y: 250 + Math.sin(angle) * ry,
      };
    });

    const projPos = new Map(projNodes.map((n) => [n.project.id, {x: n.x, y: n.y}]));

    return {projNodes, contactNodes, projPos};
  }, [projects, filteredContacts, projectFilter]);

  const inspectedTelUrl = inspectedContact ? sanitizeTelHref(inspectedContact.phone) : null;
  const inspectedWaUrl = inspectedContact ? whatsappHref(inspectedContact.phone) : null;
  const inspectedTgUrl = inspectedContact
    ? telegramHref(inspectedContact.telegram, inspectedContact.phone)
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-indigo-400">Geographic & Relational Atlas</p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Network & Locations
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Natural Earth world contour map with multi-project connections and instant Phone, WhatsApp, and Telegram actions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-1">
            <button
              type="button"
              onClick={() => setMapMode('geo')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                mapMode === 'geo'
                  ? 'bg-indigo-500 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Globe2 className="w-3.5 h-3.5" />
              World Map
            </button>
            <button
              type="button"
              onClick={() => setMapMode('graph')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                mapMode === 'graph'
                  ? 'bg-indigo-500 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              Network Graph
            </button>
          </div>

          <button
            type="button"
            onClick={() => openNewContactModal()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-400 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Contact
          </button>
        </div>
      </div>

      {/* Color Group Toggles + Search + Project Filter */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(CATEGORY_META) as ContactCategory[]).map((cat) => {
            const meta = CATEGORY_META[cat];
            const active = activeGroups[cat];
            const count = contacts.filter((c) => c.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => toggleGroup(cat)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-opacity whitespace-nowrap ${
                  active
                    ? 'border-[var(--border-hairline)] bg-[var(--surface-panel)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-transparent text-[var(--text-muted)] opacity-50'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{backgroundColor: meta.color}}
                />
                <span>{meta.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px]">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, org, city…"
              className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] pl-9 pr-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-indigo-400"
            />
          </div>

          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-3 py-2 text-xs text-[var(--text-primary)]"
          >
            <option value="">All linked projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Canvas + Contact Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4 items-stretch">
        <div className="xl:col-span-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-4 relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs text-[var(--text-muted)]">
              {mapMode === 'geo'
                ? hoveredCountry
                  ? `${hoveredCountry} · Click to add contact or select a marker`
                  : 'Click anywhere on the world map to add a contact at those coordinates, or click a marker.'
                : 'Showing project-to-contact relationships across linked initiatives.'}
            </span>
            {mapMode === 'geo' && (
              <div className="flex items-center gap-1">
                <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] mr-1.5">
                  {zoom.toFixed(1)}×
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(5, Number((z + 0.5).toFixed(2))))}
                  className="p-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom((z) => {
                      const next = Math.max(1, Number((z - 0.5).toFixed(2)));
                      if (next === 1) setPan({x: 0, y: 0});
                      return next;
                    });
                  }}
                  className="p-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setPan({x: 0, y: 0});
                  }}
                  className="p-1.5 rounded-lg border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  aria-label="Reset map view"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <svg
            ref={svgRef}
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            onClick={handleMapClick}
            onMouseDown={(e) => {
              if (mapMode === 'geo' && zoom > 1) {
                dragStateRef.current = {
                  active: true,
                  startX: e.clientX,
                  startY: e.clientY,
                  panX: pan.x,
                  panY: pan.y,
                  moved: false,
                };
              }
            }}
            onMouseMove={(e) => {
              const st = dragStateRef.current;
              if (!st.active || !svgRef.current) return;
              const dxScreen = e.clientX - st.startX;
              const dyScreen = e.clientY - st.startY;
              if (Math.hypot(dxScreen, dyScreen) > 4) {
                st.moved = true;
              }
              const rect = svgRef.current.getBoundingClientRect();
              const dxSvg = dxScreen * (MAP_WIDTH / Math.max(1, rect.width));
              const dySvg = dyScreen * (MAP_HEIGHT / Math.max(1, rect.height));
              setPan({x: st.panX + dxSvg, y: st.panY + dySvg});
            }}
            onMouseUp={() => {
              dragStateRef.current.active = false;
            }}
            onMouseLeave={() => {
              dragStateRef.current.active = false;
              setHoveredCountry(null);
            }}
            className={`w-full h-[380px] sm:h-[460px] rounded-xl border border-[var(--border-hairline)] bg-[#080c14] select-none ${
              mapMode === 'geo'
                ? zoom > 1
                  ? 'cursor-grab active:cursor-grabbing'
                  : 'cursor-crosshair'
                : 'cursor-default'
            }`}
          >
            {mapMode === 'geo' ? (
              <g
                transform={`translate(${MAP_WIDTH / 2 + pan.x}, ${
                  MAP_HEIGHT / 2 + pan.y
                }) scale(${zoom}) translate(-${MAP_WIDTH / 2}, -${MAP_HEIGHT / 2})`}
              >
                {/* Natural Earth Globe Ocean Sphere */}
                <path
                  d={worldMap.spherePath}
                  fill="#0c1220"
                  stroke="#1f2b42"
                  strokeWidth={1.1 / zoom}
                />

                {/* Lat / Lng Graticule */}
                <path
                  d={worldMap.graticulePath}
                  fill="none"
                  stroke="#172033"
                  strokeWidth={0.6 / zoom}
                />

                {/* Country Contours */}
                {worldMap.countryPaths.map((country) => {
                  const isHovered = hoveredCountry === country.name;
                  return (
                    <path
                      key={country.id}
                      d={country.d}
                      fill={isHovered ? '#1f2c46' : '#162033'}
                      stroke="#2b3b59"
                      strokeWidth={0.65 / zoom}
                      strokeLinejoin="round"
                      onMouseEnter={() => setHoveredCountry(country.name)}
                    />
                  );
                })}

                {/* Crisp International Borders Overlay */}
                <path
                  d={worldMap.bordersPath}
                  fill="none"
                  stroke="#324466"
                  strokeWidth={0.6 / zoom}
                  strokeLinejoin="round"
                  pointerEvents="none"
                />

                {/* Contact Markers */}
                {filteredContacts.map((c) => {
                  const projected = worldMap.projection([c.lng, c.lat]);
                  if (!projected) return null;
                  const [x, y] = projected;
                  const color = CATEGORY_META[c.category].color;
                  const isSelected = inspectedContact?.id === c.id;
                  const multiProject = c.projectIds.length > 1;
                  const invScale = 1 / Math.pow(zoom, 0.65);
                  return (
                    <g
                      key={c.id}
                      transform={`translate(${x}, ${y}) scale(${invScale})`}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onClearSelectedContact?.();
                        setInspectedId(c.id);
                      }}
                      className="cursor-pointer"
                    >
                      {multiProject && (
                        <circle
                          data-marker="true"
                          r={isSelected ? 11.5 : 9}
                          fill="none"
                          stroke={color}
                          strokeOpacity={0.65}
                          strokeWidth={1.4}
                          strokeDasharray="3 2"
                        />
                      )}
                      <circle
                        data-marker="true"
                        r={isSelected ? 7 : 5}
                        fill={color}
                        stroke="#080c14"
                        strokeWidth={1.5}
                      />
                      <text
                        data-marker="true"
                        y={-10}
                        textAnchor="middle"
                        fill="#e2e8f0"
                        fontSize={10}
                        fontWeight={600}
                        style={{textShadow: '0 1px 3px #080c14'}}
                      >
                        {c.name}
                      </text>
                    </g>
                  );
                })}
              </g>
            ) : (
              <g>
                {/* Relationship Edges */}
                {graphLayout.contactNodes.map(({contact, x, y}) =>
                  contact.projectIds.map((pid) => {
                    const target = graphLayout.projPos.get(pid);
                    if (!target) return null;
                    const color = CATEGORY_META[contact.category].color;
                    const highlighted = inspectedContact?.id === contact.id;
                    return (
                      <line
                        key={`${contact.id}-${pid}`}
                        x1={x}
                        y1={y}
                        x2={target.x}
                        y2={target.y}
                        stroke={color}
                        strokeOpacity={highlighted ? 0.9 : 0.35}
                        strokeWidth={highlighted ? 2.2 : 1.2}
                      />
                    );
                  })
                )}

                {/* Project Hubs */}
                {graphLayout.projNodes.map(({project, x, y}) => (
                  <g
                    key={project.id}
                    transform={`translate(${x}, ${y})`}
                    onClick={() => onOpenProject(project.id)}
                    className="cursor-pointer"
                  >
                    <circle r={24} fill="#1b2336" stroke="#8b9cff" strokeWidth={2} />
                    <text
                      y={4}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize={14}
                      fontWeight={700}
                    >
                      {project.symbol || '◈'}
                    </text>
                    <text
                      y={38}
                      textAnchor="middle"
                      fill="#c7d2fe"
                      fontSize={11}
                      fontWeight={600}
                    >
                      {project.name}
                    </text>
                  </g>
                ))}

                {/* Contact Nodes */}
                {graphLayout.contactNodes.map(({contact, x, y}) => {
                  const color = CATEGORY_META[contact.category].color;
                  const isSelected = inspectedContact?.id === contact.id;
                  return (
                    <g
                      key={contact.id}
                      transform={`translate(${x}, ${y})`}
                      onClick={() => {
                        onClearSelectedContact?.();
                        setInspectedId(contact.id);
                      }}
                      className="cursor-pointer"
                    >
                      <circle
                        r={isSelected ? 12 : 9}
                        fill={color}
                        stroke="#0b0e15"
                        strokeWidth={2}
                      />
                      <text
                        y={22}
                        textAnchor="middle"
                        fill="#e2e8f0"
                        fontSize={10.5}
                        fontWeight={500}
                      >
                        {contact.name}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}
          </svg>
        </div>

        {/* Contact Inspector Card */}
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 flex flex-col justify-between">
          {inspectedContact ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div
                    className="text-xs font-semibold"
                    style={{color: CATEGORY_META[inspectedContact.category].color}}
                  >
                    {CATEGORY_META[inspectedContact.category].label}
                  </div>
                  <h2 className="mt-1 text-base font-bold text-[var(--text-primary)]">
                    {inspectedContact.name}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    {inspectedContact.role || 'Contact'}
                    {inspectedContact.organization ? ` · ${inspectedContact.organization}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClearSelectedContact?.();
                    setInspectedId(null);
                  }}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 text-xs text-[var(--text-muted)] border-t border-[var(--border-hairline)] pt-3">
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {inspectedContact.locationName || 'Coordinates'} ({inspectedContact.lat.toFixed(2)},{' '}
                    {inspectedContact.lng.toFixed(2)})
                  </span>
                </div>
                {inspectedContact.phone && (
                  <div className="flex items-center gap-2 text-[var(--text-primary)]">
                    <Phone className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
                    <span className="font-mono tabular-nums">{inspectedContact.phone}</span>
                  </div>
                )}
                {inspectedContact.telegram && (
                  <div className="flex items-center gap-2 text-sky-400">
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>@{normalizeTelegramHandle(inspectedContact.telegram)}</span>
                  </div>
                )}
                {inspectedContact.email && (
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <a
                      href={`mailto:${encodeURIComponent(inspectedContact.email)}`}
                      className="truncate hover:text-indigo-400 hover:underline"
                    >
                      {inspectedContact.email}
                    </a>
                  </div>
                )}
                {inspectedContact.url && (
                  <div className="flex items-center gap-2">
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <a
                      href={
                        inspectedContact.url.startsWith('http')
                          ? inspectedContact.url
                          : `https://${inspectedContact.url}`
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-indigo-400 hover:underline"
                    >
                      {inspectedContact.url}
                    </a>
                  </div>
                )}
              </div>

              {/* Instant Messaging & Call Launchers */}
              {(inspectedTelUrl || inspectedWaUrl || inspectedTgUrl) && (
                <div className="space-y-2 border-t border-[var(--border-hairline)] pt-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Quick Connect
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {inspectedTelUrl && (
                      <a
                        href={inspectedTelUrl}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-canvas)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-indigo-400/60"
                      >
                        <Phone className="w-3.5 h-3.5 text-indigo-400" />
                        Call
                      </a>
                    )}
                    {inspectedWaUrl && (
                      <a
                        href={inspectedWaUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-400 hover:bg-emerald-500/20"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                      </a>
                    )}
                    {inspectedTgUrl && (
                      <a
                        href={inspectedTgUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-2 text-xs font-medium text-sky-400 hover:bg-sky-500/20"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Telegram
                      </a>
                    )}
                  </div>
                </div>
              )}

              {inspectedContact.notes && (
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  {inspectedContact.notes}
                </p>
              )}

              <div className="space-y-2 border-t border-[var(--border-hairline)] pt-3">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Linked Projects ({inspectedContact.projectIds.length})
                </div>
                {inspectedContact.projectIds.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">No projects linked.</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {inspectedContact.projectIds.map((pid) => {
                      const p = projectMap.get(pid);
                      if (!p) return null;
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => onOpenProject(p.id)}
                          className="text-left rounded-lg border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-indigo-400/50 transition-colors"
                        >
                          {p.symbol} {p.name} →
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => openEditContactModal(inspectedContact)}
                  className="flex-1 rounded-lg border border-[var(--border-hairline)] py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-white/5"
                >
                  Edit Contact
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteContact(inspectedContact)}
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-rose-400 hover:bg-rose-500/20"
                  aria-label="Delete contact"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="py-10 text-center space-y-2">
              <MapPin className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
              <div className="text-sm font-medium text-[var(--text-primary)]">
                Select a Contact
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Click any marker on the world map or pick a contact below to open Phone, WhatsApp, or Telegram.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Contact Directory with Quick Phone / WhatsApp / Telegram Actions */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-panel)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Contact Directory ({filteredContacts.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Direct phone dialing, WhatsApp, and Telegram launchers for filtered contacts.
            </p>
          </div>
        </div>

        {filteredContacts.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-4">
            No contacts match your current filters. Click on the world map or press Add Contact to create one.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredContacts.map((c) => {
              const meta = CATEGORY_META[c.category];
              const telUrl = sanitizeTelHref(c.phone);
              const waUrl = whatsappHref(c.phone);
              const tgUrl = telegramHref(c.telegram, c.phone);
              const isSelected = inspectedContact?.id === c.id;
              return (
                <div
                  key={c.id}
                  onClick={() => {
                    onClearSelectedContact?.();
                    setInspectedId(c.id);
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onClearSelectedContact?.();
                      setInspectedId(c.id);
                    }
                  }}
                  className={`rounded-xl border p-4 transition-colors cursor-pointer space-y-2.5 ${
                    isSelected
                      ? 'border-indigo-400/70 bg-indigo-500/5'
                      : 'border-[var(--border-hairline)] bg-[var(--surface-canvas)] hover:border-indigo-400/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {c.name}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] truncate">
                        {c.role || 'Contact'}
                        {c.organization ? ` · ${c.organization}` : ''}
                      </div>
                    </div>
                    <span
                      className="text-[11px] font-medium shrink-0"
                      style={{color: meta.color}}
                    >
                      {meta.short}
                    </span>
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
                  </div>

                  <div
                    className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {telUrl && (
                        <a
                          href={telUrl}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-panel)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-indigo-400/50"
                        >
                          <Phone className="w-3 h-3 text-indigo-400" />
                          Phone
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
                      {!telUrl && !waUrl && !tgUrl && (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          No phone added
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => openEditContactModal(c)}
                      className="text-[11px] font-medium text-indigo-400 hover:underline"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ContactModal
        open={modalOpen}
        editingContact={editingContact}
        initialDraft={modalDraft}
        projects={projects}
        onClose={() => {
          setModalOpen(false);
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
