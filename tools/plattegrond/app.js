// Plattegrond-editor voor data/building.json.
// Coördinaten in meters: x naar rechts (oost), z naar beneden (zuid), zoals in het spel.
'use strict';

const SNAP = 0.25;
const FINE = 0.05;
const WALL_SNAP = 0.9;

const ROOM_KINDS = {
  lokaal:      { label: 'Lokaal',        icon: 'square-academic-cap', fill: '#EBD8C3', size: [8, 7],   type: 'classroom',  wall: 'lokaal_muur', floor: 'lokaal_vloer', ceiling: { type: 'flat', material: 'plafond' } },
  gang:        { label: 'Gang',          icon: 'streets',             fill: '#E4DCC9', size: [3, 20],  type: 'corridor',   wall: 'gang_muur',   floor: 'gang_vloer',   ceiling: { type: 'flat', material: 'plafond' } },
  hal:         { label: 'Hal',           icon: 'buildings-2',         fill: '#E8CEC6', size: [10, 14], type: 'hall',       wall: 'hal_muur',    floor: 'hal_vloer',    ceiling: { type: 'flat', material: 'plafond' } },
  trappenhuis: { label: 'Trappenhuis',   icon: 'sort-from-bottom-to-top', fill: '#DCD5CF', size: [6, 7], type: 'stairwell', wall: 'trap_muur', floor: 'trap_vloer', ceiling: { type: 'flat', material: 'plafond' } },
  zolder:      { label: 'Zolder',        icon: 'home-angle',          fill: '#EADCC0', size: [22, 11], type: 'exam_attic', wall: 'zolder_muur', floor: 'zolder_vloer',
                 ceiling: { type: 'pitched', ridge_axis: 'x', knee_height: 1.0, ridge_height: 5.0, material: 'dak', beam_material: 'balk', beams: true, beam_spacing: 2.5, tie_height: 0.4 } },
  ruimte:      { label: 'Andere ruimte', icon: 'widget',              fill: '#EFE7DF', size: [4, 4],   type: 'room',       wall: 'lokaal_muur', floor: 'lokaal_vloer', ceiling: { type: 'flat', material: 'plafond' } },
  mediatheek:  { label: 'Mediatheek',    icon: 'notes',               fill: '#E2DDEA', size: [20, 12], type: 'library',    wall: 'lokaal_muur', floor: 'lokaal_vloer', ceiling: { type: 'flat', material: 'plafond' } },
  aula:        { label: 'Aula',          icon: 'user',                fill: '#EAD9C6', size: [24, 12], type: 'aula',       wall: 'aula_muur',   floor: 'aula_vloer',   ceiling: { type: 'flat', material: 'plafond' } },
  buiten:      { label: 'Buiten',        icon: 'map',                 fill: '#DCE5D2', size: [12, 8],  type: 'outdoor',    wall: 'baksteen',    floor: 'gras',         ceiling: { type: 'none' } },
};
const TYPE_TO_KIND = { classroom: 'lokaal', corridor: 'gang', hall: 'hal', stairwell: 'trappenhuis', exam_attic: 'zolder', outdoor: 'buiten', library: 'mediatheek', aula: 'aula' };
// Soorten zonder eigen tegel in het palet; ze tekenen als "Andere ruimte".
const EXTRA_TYPES = [
  { v: 'teachers_room', l: 'Lerarenkamer' }, { v: 'office', l: 'Kantoor' }, { v: 'toilet', l: 'Toiletten' },
  { v: 'gym', l: 'Gymzaal' }, { v: 'changing_room', l: 'Kleedkamer' }, { v: 'commons', l: 'Zitruimte' }, { v: 'storage', l: 'Berging' },
];
// Vakken: bepalen de inrichting van een lokaal (bijvoorbeeld zuurkast en labjassen bij scheikunde).
const SUBJECTS = [
  { v: '', l: 'Geen vak' }, { v: 'nederlands', l: 'Nederlands' }, { v: 'frans', l: 'Frans' }, { v: 'engels', l: 'Engels' },
  { v: 'duits', l: 'Duits' }, { v: 'klassieke_talen', l: 'Klassieke talen' }, { v: 'natuurkunde', l: 'Natuurkunde' },
  { v: 'scheikunde', l: 'Scheikunde' }, { v: 'biologie', l: 'Biologie' }, { v: 'wiskunde', l: 'Wiskunde' }, { v: 'economie', l: 'Economie' },
  { v: 'aardrijkskunde', l: 'Aardrijkskunde' }, { v: 'geschiedenis', l: 'Geschiedenis' }, { v: 'filosofie', l: 'Filosofie' },
  { v: 'practicum', l: 'Practicum (betalab)' },
];

const THINGS = {
  deur:        { label: 'Deur',         icon: 'login-3' },
  raam:        { label: 'Raam',         icon: 'window-frame' },
  lamp:        { label: 'Lamp',         icon: 'lamp' },
  wenteltrap:  { label: 'Wenteltrap',   icon: 'restart' },
  bordestrap:  { label: 'Grote trap',   icon: 'sort-from-bottom-to-top' },
  beeld:       { label: 'Beeld',        icon: 'crown-minimalistic' },
  sleutel:     { label: 'Sleutel',      icon: 'key' },
  verstopplek: { label: 'Verstopplek',  icon: 'incognito' },
  notitie:     { label: 'Notitie',      icon: 'notes' },
  docent:      { label: 'Docent',       icon: 'ghost' },
  startpunt:   { label: 'Startpunt',    icon: 'map-point' },
};
const MARKER_KINDS = ['beeld', 'sleutel', 'verstopplek', 'notitie', 'docent'];
const SIDE_OPTIONS = [['north', 'Boven'], ['south', 'Onder'], ['west', 'Links'], ['east', 'Rechts']];

// Materialen die de editor kan toewijzen; ontbreken ze in building.json, dan worden ze toegevoegd.
const MATERIAL_DEFAULTS = {
  lokaal_muur:  { pattern: 'plaster', base: '#e9e2cc', grime: 0.3 },
  lokaal_vloer: { pattern: 'paint', base: '#4a4a4c', roughness: 0.4 },
  gang_muur:    { pattern: 'wainscot', base: '#e8e3d6', accent: '#e3d6b8', motif: '#b26b35', motif_strength: 0.85, grout: '#cfc5b0', rail: '#efece4', tile_size: 0.15, wainscot_height: 1.25, grime: 0.35 },
  gang_vloer:   { pattern: 'cross', base: '#ddd1b6', accent: '#8f6238', grout: '#bdb29a', tile_size: 0.17, grime: 0.4 },
  hal_muur:     { pattern: 'paint', base: '#eeeae2', grime: 0.25 },
  hal_vloer:    { pattern: 'marble', base: '#e8e4dc', accent: '#1f1f1f', grout: '#9a958c', tile_size: 0.3, grime: 0.2 },
  trap_muur:    { pattern: 'wainscot', base: '#eeeae2', accent: '#dfe5ec', motif: '#2e4f8f', motif_strength: 1.0, grout: '#c9cdd2', rail: '#f0eee8', tile_size: 0.14, wainscot_height: 1.4, grime: 0.25 },
  trap_vloer:   { pattern: 'paint', base: '#3a3d42', roughness: 0.35, grime: 0.2 },
  zolder_muur:  { pattern: 'paint', base: '#e4e0d6', grime: 0.35 },
  zolder_vloer: { pattern: 'planks', base: '#c28a50', grime: 0.3 },
  plafond:      { pattern: 'plaster', base: '#e6e2d8', grime: 0.3 },
  dak:          { pattern: 'plaster', base: '#e2ddd2', grime: 0.25 },
  balk:         { pattern: 'paint', base: '#e9e6de', grime: 0.2 },
  baksteen:     { pattern: 'brick', base: '#6e3a2c', grout: '#8a8076', grime: 0.4 },
  gras:         { pattern: 'plaster', base: '#2c3a23', roughness: 0.95, grime: 0.5 },
  aula_muur:    { pattern: 'paint', base: '#8a8a8a', grime: 0.25, pbr: 'Bricks059', pbr_scale: 1.0, pbr_mode: 'full', plinth: false },
  aula_vloer:   { pattern: 'paint', base: '#9a9ea2', roughness: 0.35, grime: 0.1, pbr: 'Concrete034', pbr_scale: 2.0, pbr_strength: 0.5 },
};
const MATERIAL_NAMES = {
  lokaal_muur: 'Lokaal, crème pleister', lokaal_vloer: 'Lokaal, grijze vloer',
  gang_muur: 'Gang, tegels met oranje motief', gang_vloer: 'Gang, cementtegels met kruis',
  hal_muur: 'Hal, wit', hal_vloer: 'Hal, zwart-wit marmer',
  trap_muur: 'Trappenhuis, blauwe tegels', trap_vloer: 'Trappenhuis, hardsteen',
  zolder_muur: 'Zolder, wit', zolder_vloer: 'Zolder, lichte planken', plafond: 'Plafond, wit',
  baksteen: 'Buiten, baksteen', gras: 'Buiten, gras',
  aula_muur: 'Aula, oude baksteen gevel', aula_vloer: 'Aula, lichtgrijze vloer',
};

// ------------------------------------------------------------------ toestand

const state = {
  data: null,
  levelIdx: 0,
  sel: null,           // { kind: 'room'|'door'|'window'|'light'|'marker'|'stair'|'spawn', i }
  extra: [],           // meer geselecteerde onderdelen (Shift+klik of Shift+slepen op leeg vel)
  snapOn: true,        // uitlijnen op het raster
  dims: false,         // maten van alle ruimtes tonen
  view: { x: 60, y: 60, s: 28 },   // pixels per meter
  ghost: true,
  moveUnderlay: false,
  calib: null,         // { pts: [] }
  undo: [], redo: [],
  saveTimer: null,
  saving: false,
  mtime: null,
  characters: [{ id: 'vos', display_name: 'Meneer Vos' }, { id: 'kraai', display_name: 'Mevrouw Kraai' }, { id: 'das', display_name: 'Meneer Das' }, { id: 'rector', display_name: 'De oud-rector' }],
  icons: {},
};

const $ = (id) => document.getElementById(id);
const svg = $('canvas');
const world = $('world');
const NS = 'http://www.w3.org/2000/svg';

function level() { return state.data.levels[state.levelIdx]; }
function levelsSorted() { return state.data.levels.map((l, i) => ({ l, i })).sort((a, b) => (a.l.index ?? a.i) - (b.l.index ?? b.i)); }
function snap(v, fine) { if (!state.snapOn) return r2(v); const g = fine ? FINE : SNAP; return Math.round(v / g) * g; }
function r2(v) { return Math.round(v * 100) / 100; }
function fmt(v) { return String(r2(v)).replace('.', ','); }
function parseNum(s, fallback) { const v = parseFloat(String(s).replace(',', '.')); return Number.isFinite(v) ? v : fallback; }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ------------------------------------------------------------------ laden en opslaan

async function loadIcons() {
  const names = new Set([...document.querySelectorAll('[data-icon]')].map((e) => e.dataset.icon));
  Object.values(ROOM_KINDS).forEach((k) => names.add(k.icon));
  Object.values(THINGS).forEach((k) => names.add(k.icon));
  ['trash-bin-minimalistic', 'copy', 'alt-arrow-down', 'add-circle', 'download-minimalistic', 'check-circle'].forEach((n) => names.add(n));
  await Promise.all([...names].map(async (n) => {
    try { const r = await fetch(`icons/${n}.svg`); state.icons[n] = r.ok ? await r.text() : ''; } catch { state.icons[n] = ''; }
  }));
  document.querySelectorAll('[data-icon]').forEach((e) => { e.innerHTML = state.icons[e.dataset.icon] || ''; });
}
function icon(n) { return `<span class="icon">${state.icons[n] || ''}</span>`; }

async function load() {
  try {
    const r = await fetch('/api/building', { cache: 'no-store' });
    state.data = await r.json();
    await fetchVersion();
    try {
      const c = await fetch('/api/characters', { cache: 'no-store' });
      if (c.ok) state.characters = (await c.json()).characters || state.characters;
    } catch { /* oude server: vaste lijst */ }
  } catch {
    setStatus('error', 'Server niet bereikbaar');
    $('inspector').innerHTML = '<div class="insp-head"><h2>Start de editor via Plattegrond.bat</h2></div><p class="muted">De editor praat met een klein servertje dat building.json leest en schrijft.</p>';
    return false;
  }
  normalize();
  const first = levelsSorted().find(({ l }) => (l.rooms || []).length > 0);
  state.levelIdx = first ? first.i : 0;
  return true;
}

// Ramen met count/step uitvouwen en ontbrekende lijsten aanmaken, zodat alles los te slepen is.
function normalize() {
  const d = state.data;
  d.stairs ??= [];
  d.editor ??= {};
  d.editor.underlays ??= {};
  d.materials ??= {};
  for (const l of d.levels) {
    for (const key of ['rooms', 'doors', 'windows', 'lights', 'markers']) l[key] ??= [];
    const out = [];
    for (const w of l.windows) {
      const n = w.count ?? 1, step = w.step ?? 2.5;
      for (let i = 0; i < n; i++) {
        const c = { ...w, at: [...w.at] };
        delete c.count; delete c.step;
        if ((w.axis ?? 'x') === 'x') c.at[0] = r2(w.at[0] + step * i); else c.at[1] = r2(w.at[1] + step * i);
        out.push(c);
      }
    }
    l.windows = out;
  }
}

function ensureMaterial(name) {
  if (name && !state.data.materials[name] && MATERIAL_DEFAULTS[name]) state.data.materials[name] = { ...MATERIAL_DEFAULTS[name] };
}

function setStatus(kind, text) {
  const s = $('status');
  s.className = 'status ' + (kind || '');
  $('status-text').textContent = text;
}

function scheduleSave() {
  setStatus('saving', 'Opslaan');
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(save, 450);
}

async function fetchVersion() {
  try {
    const r = await fetch('/api/version', { cache: 'no-store' });
    if (r.ok) return (state.mtime = (await r.json()).mtime);
  } catch { /* oude server */ }
  return null;
}

async function save() {
  state.saveTimer = null;
  state.saving = true;
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (state.mtime != null) headers['X-Base-Mtime'] = String(state.mtime);
    const r = await fetch('/api/building', { method: 'PUT', headers, body: JSON.stringify(state.data) });
    if (r.status === 409) {
      await reloadFromDisk('Buiten de editor veranderd, opnieuw geladen');
      return;
    }
    if (!r.ok) throw new Error(await r.text());
    const res = await r.json().catch(() => ({}));
    if (res.mtime != null) state.mtime = res.mtime;
    setStatus('', 'Opgeslagen');
  } catch (e) {
    setStatus('error', 'Opslaan mislukt');
    console.error(e);
  } finally {
    state.saving = false;
  }
}

// Verandert building.json buiten de editor (een script, het spel), dan de nieuwe versie inladen.
async function reloadFromDisk(message) {
  const levelId = state.data?.levels?.[state.levelIdx]?.id;
  const r = await fetch('/api/building', { cache: 'no-store' });
  state.data = await r.json();
  normalize();
  await fetchVersion();
  const idx = state.data.levels.findIndex((l) => l.id === levelId);
  state.levelIdx = idx >= 0 ? idx : 0;
  state.sel = null;
  renderAll();
  setStatus('', message);
}

setInterval(async () => {
  if (!state.data || state.mtime == null || drag || state.saveTimer || state.saving) return;
  const before = state.mtime;
  try {
    const r = await fetch('/api/version', { cache: 'no-store' });
    if (!r.ok) return;
    const m = (await r.json()).mtime;
    if (Math.abs(m - before) > 0.001 && !state.saveTimer && !state.saving) await reloadFromDisk('Bijgewerkt van buitenaf');
  } catch { /* server weg */ }
}, 2000);

// ------------------------------------------------------------------ geschiedenis

function snapshot() { return JSON.stringify(state.data); }
function pushUndo() {
  state.undo.push(snapshot());
  if (state.undo.length > 150) state.undo.shift();
  state.redo = [];
  updateUndoButtons();
}
function undo() {
  if (!state.undo.length) return;
  state.redo.push(snapshot());
  state.data = JSON.parse(state.undo.pop());
  afterHistory();
}
function redo() {
  if (!state.redo.length) return;
  state.undo.push(snapshot());
  state.data = JSON.parse(state.redo.pop());
  afterHistory();
}
function afterHistory() {
  state.levelIdx = Math.min(state.levelIdx, state.data.levels.length - 1);
  state.sel = null;
  renderAll();
  scheduleSave();
}
function updateUndoButtons() {
  $('btn-undo').disabled = !state.undo.length;
  $('btn-redo').disabled = !state.redo.length;
}

// ------------------------------------------------------------------ elementen opvragen

function collection(kind) {
  const l = level();
  return { room: l.rooms, door: l.doors, window: l.windows, light: l.lights, marker: l.markers, stair: state.data.stairs }[kind];
}
function selList() { return state.sel ? [state.sel, ...state.extra] : []; }
function selObj(s) { return s.kind === 'spawn' ? state.data.spawn : collection(s.kind)?.[s.i] ?? null; }
function isSel(kind, i) { return selList().some((s) => s.kind === kind && s.i === i); }
function selected() {
  if (!state.sel) return null;
  if (state.sel.kind === 'spawn') return state.data.spawn;
  return collection(state.sel.kind)?.[state.sel.i] ?? null;
}
function roomKind(room) { return TYPE_TO_KIND[room.type] || 'ruimte'; }
function roomTitle(room) {
  const k = ROOM_KINDS[roomKind(room)];
  if (room.name) return room.name;
  if (room.number) return `${k.label === 'Andere ruimte' ? 'Ruimte' : k.label} ${room.number}`;
  return k.label;
}
function allIds() {
  const ids = new Set();
  for (const l of state.data.levels) for (const key of ['rooms', 'doors', 'markers']) for (const e of l[key]) if (e.id) ids.add(e.id);
  for (const s of state.data.stairs) if (s.id) ids.add(s.id);
  return ids;
}
function uid(base) {
  const ids = allIds();
  base = String(base).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_|_$/g, '') || 'item';
  if (!ids.has(base)) return base;
  let n = 2;
  while (ids.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}
function stairsOnLevel(levelId) {
  return state.data.stairs.map((s, i) => ({ s, i })).filter(({ s }) => s.level === levelId || s.to === levelId);
}

// ------------------------------------------------------------------ tekenen

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function svgIcon(name, x, y, size, color, parent) {
  const g = el('svg', { x: x - size / 2, y: y - size / 2, width: size, height: size, viewBox: '0 0 24 24', style: `color:${color}`, 'pointer-events': 'none' }, parent);
  const tmp = document.createElement('div');
  tmp.innerHTML = state.icons[name] || '';
  const inner = tmp.querySelector('svg');
  if (inner) for (const c of [...inner.childNodes]) g.appendChild(c);
  return g;
}

function applyView() {
  const v = state.view;
  world.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.s})`);
  $('zoom-label').textContent = Math.round(v.s / 28 * 100) + '%';
}

function render() {
  if (!state.data) return;
  applyView();
  world.innerHTML = '';
  const l = level();
  const px = 1 / state.view.s;   // één schermpixel in meters

  // onderlegger
  const ul = state.data.editor.underlays[l.id];
  if (ul && ul.file) {
    el('image', { href: `/underlays/${ul.file}?v=${ul.v || 0}`, x: ul.x, y: ul.z, width: ul.width, opacity: ul.opacity ?? 0.5,
      preserveAspectRatio: 'xMinYMin meet', class: state.moveUnderlay ? 'thing' : '', 'data-underlay': '1',
      'pointer-events': state.moveUnderlay ? 'all' : 'none' }, world);
  }

  // raster: lijnen per meter, dikker per 5 meter, alleen wat in beeld is
  {
    const r = svg.getBoundingClientRect();
    const a = toWorld(r.left, r.top), b = toWorld(r.right, r.bottom);
    const g = el('g', { 'pointer-events': 'none' }, world);
    const step = state.view.s < 9 ? 5 : 1;
    for (let x = Math.floor(a.x / step) * step; x <= b.x; x += step) {
      el('line', { x1: x, y1: a.z, x2: x, y2: b.z, stroke: x % 5 === 0 ? 'rgba(20,20,20,0.13)' : 'rgba(20,20,20,0.055)', 'stroke-width': 1, class: 'ns' }, g);
    }
    for (let z = Math.floor(a.z / step) * step; z <= b.z; z += step) {
      el('line', { x1: a.x, y1: z, x2: b.x, y2: z, stroke: z % 5 === 0 ? 'rgba(20,20,20,0.13)' : 'rgba(20,20,20,0.055)', 'stroke-width': 1, class: 'ns' }, g);
    }
  }

  // verdieping eronder
  if (state.ghost) {
    const below = levelsSorted().filter(({ l: o }) => (o.elevation ?? 0) < (l.elevation ?? 0)).pop();
    if (below) {
      const g = el('g', { class: 'ghost', 'pointer-events': 'none' }, world);
      for (const r of below.l.rooms) el('rect', { x: r.rect[0], y: r.rect[1], width: r.rect[2], height: r.rect[3] }, g);
    }
  }

  // ruimtes
  l.rooms.forEach((r, i) => {
    const [x, z, w, d] = r.rect;
    const k = ROOM_KINDS[roomKind(r)];
    const g = el('g', { class: 'room' }, world);
    el('rect', { class: 'body', x, y: z, width: w, height: d, fill: k.fill, 'data-sel': `room:${i}` }, g);
    const fs = Math.max(0.28, Math.min(0.6, w / 7, d / 3.5));
    el('text', { x: x + w / 2, y: z + d / 2 - fs * 0.15, 'font-size': fs, 'text-anchor': 'middle', 'font-weight': 600 }, g).textContent = roomTitle(r);
    el('text', { class: 'dim', x: x + w / 2, y: z + d / 2 + fs * 1.0, 'font-size': fs * 0.72, 'text-anchor': 'middle' }, g).textContent = `${fmt(w)} × ${fmt(d)} m`;
    if (r.note) el('text', { class: 'dim', x: x + w / 2, y: z + d / 2 + fs * 1.9, 'font-size': fs * 0.62, 'text-anchor': 'middle', 'font-style': 'italic' }, g).textContent = r.note;
  });

  // trappen
  stairsOnLevel(l.id).forEach(({ s, i }) => {
    const [x, z, w, d] = s.rect;
    const here = s.level === l.id;
    const g = el('g', { class: 'thing', opacity: here ? 1 : 0.55 }, world);
    el('rect', { x, y: z, width: w, height: d, fill: '#FFFCFA', stroke: '#141414', 'stroke-width': 1.5, class: 'ns', 'data-sel': `stair:${i}` }, g);
    if (s.type === 'spiral') {
      const cx = x + w / 2, cz = z + d / 2, rad = Math.min(w, d) / 2 - 0.1;
      el('circle', { cx, cy: cz, r: rad, fill: 'none', stroke: '#141414', 'stroke-width': 1, class: 'ns', 'pointer-events': 'none' }, g);
      for (let a = 0; a < 16; a++) {
        const t = a / 16 * Math.PI * 2;
        el('line', { x1: cx + Math.cos(t) * 0.18, y1: cz + Math.sin(t) * 0.18, x2: cx + Math.cos(t) * rad, y2: cz + Math.sin(t) * rad, stroke: 'rgba(20,20,20,.35)', 'stroke-width': 1, class: 'ns', 'pointer-events': 'none' }, g);
      }
      el('circle', { cx, cy: cz, r: 0.18, fill: '#141414', 'pointer-events': 'none' }, g);
    } else {
      // twee trapbomen met treden van 30 cm en een bordes aan de bovenkant
      const runW = w * 0.42;
      for (const sx of [x + 0.1, x + w - 0.1 - runW]) {
        for (let tz = z + 1.4; tz < z + d - 0.1; tz += 0.3) {
          el('line', { x1: sx, y1: tz, x2: sx + runW, y2: tz, stroke: 'rgba(20,20,20,.35)', 'stroke-width': 1, class: 'ns', 'pointer-events': 'none' }, g);
        }
      }
      el('line', { x1: x + 0.1, y1: z + 1.3, x2: x + w - 0.1, y2: z + 1.3, stroke: 'rgba(20,20,20,.5)', 'stroke-width': 1, class: 'ns', 'pointer-events': 'none' }, g);
    }
    const to = state.data.levels.find((o) => o.id === (here ? s.to : s.level));
    const label = (s.label || (s.type === 'spiral' ? 'Wenteltrap' : 'Grote trap')) + (to ? (here ? ` naar ${to.name}` : ` van ${to.name}`) : '');
    el('text', { x: x + w / 2, y: z - 0.25, 'font-size': 0.36, 'text-anchor': 'middle', fill: '#141414', 'pointer-events': 'none' }, g).textContent = label;
  });

  // ramen
  l.windows.forEach((wi, i) => {
    const [x, z] = wi.at, w = wi.width ?? 1.3, ax = (wi.axis ?? 'x') === 'x';
    const g = el('g', { class: 'thing' }, world);
    const x1 = ax ? x - w / 2 : x, x2 = ax ? x + w / 2 : x, z1 = ax ? z : z - w / 2, z2 = ax ? z : z + w / 2;
    el('line', { x1, y1: z1, x2, y2: z2, stroke: '#FAF4F0', 'stroke-width': 7, class: 'ns' }, g);
    const o = 0.09;
    el('line', { x1: ax ? x1 : x1 - o, y1: ax ? z1 - o : z1, x2: ax ? x2 : x2 - o, y2: ax ? z2 - o : z2, stroke: '#141414', 'stroke-width': 1.2, class: 'ns' }, g);
    el('line', { x1: ax ? x1 : x1 + o, y1: ax ? z1 + o : z1, x2: ax ? x2 : x2 + o, y2: ax ? z2 + o : z2, stroke: '#141414', 'stroke-width': 1.2, class: 'ns' }, g);
    el('rect', { x: Math.min(x1, x2) - 0.2, y: Math.min(z1, z2) - 0.2, width: Math.abs(x2 - x1) + 0.4, height: Math.abs(z2 - z1) + 0.4, fill: 'transparent', 'data-sel': `window:${i}` }, g);
  });

  // deuren: deurblad open getekend met draaiboog; scharnierkant, draairichting en dubbele deuren
  const bad = new Set();
  for (const [p1, p2] of overlaps()) { bad.add(`${p1.kind}:${p1.i}`); bad.add(`${p2.kind}:${p2.i}`); }
  l.doors.forEach((dr, i) => {
    const [x, z] = dr.at, w = dr.width ?? 1.0, ax = (dr.axis ?? 'x') === 'x';
    const g = el('g', { class: 'thing' }, world);
    const u = ax ? [1, 0] : [0, 1];
    const sw = dr.swing === -1 ? -1 : 1;
    const n = ax ? [0, -sw] : [-sw, 0];
    const a = [x - u[0] * w / 2, z - u[1] * w / 2], b = [x + u[0] * w / 2, z + u[1] * w / 2];
    el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#FAF4F0', 'stroke-width': 7, class: 'ns' }, g);
    const leafColor = dr.kickable ? '#F42D05' : '#141414';
    const pts = [a, b];
    if (!dr.opening) {
      const leaves = dr.double ? [[a, u, w / 2], [b, [-u[0], -u[1]], w / 2]]
        : dr.hinge === 'end' ? [[b, [-u[0], -u[1]], w]] : [[a, u, w]];
      for (const [h, c, lw] of leaves) {
        const tip = [h[0] + n[0] * lw, h[1] + n[1] * lw], shut = [h[0] + c[0] * lw, h[1] + c[1] * lw];
        const sweep = n[0] * c[1] - n[1] * c[0] > 0 ? 1 : 0;
        el('line', { x1: h[0], y1: h[1], x2: tip[0], y2: tip[1], stroke: leafColor, 'stroke-width': 2, class: 'ns' }, g);
        el('path', { d: `M${tip[0]} ${tip[1]} A${lw} ${lw} 0 0 ${sweep} ${shut[0]} ${shut[1]}`, fill: 'none', stroke: leafColor, 'stroke-width': 1, 'stroke-dasharray': '3 3', class: 'ns' }, g);
        pts.push(tip);
      }
    } else {
      el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#8C8681', 'stroke-width': 1, 'stroke-dasharray': '2 3', class: 'ns' }, g);
    }
    if (bad.has(`door:${i}`)) el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#C0392B', 'stroke-width': 4, 'stroke-linecap': 'round', class: 'ns', 'pointer-events': 'none' }, g);
    if (dr.locked) el('circle', { cx: x, cy: z, r: 0.13, fill: '#141414' }, g);
    if (dr.exit) el('text', { x, y: z + (ax ? 0.75 : 0), 'font-size': 0.32, 'text-anchor': 'middle', fill: '#F42D05', 'font-weight': 600, 'pointer-events': 'none' }, g).textContent = 'Uitgang';
    const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]);
    const x0 = Math.min(...xs) - 0.15, z0 = Math.min(...zs) - 0.15;
    el('rect', { x: x0, y: z0, width: Math.max(...xs) + 0.15 - x0, height: Math.max(...zs) + 0.15 - z0, fill: 'transparent', 'data-sel': `door:${i}` }, g);
  });
  l.windows.forEach((wi, i) => {
    if (!bad.has(`window:${i}`)) return;
    const sp = span(wi);
    const ax = sp.axis === 'x';
    el('line', { x1: ax ? sp.a0 : sp.line, y1: ax ? sp.line : sp.a0, x2: ax ? sp.a1 : sp.line, y2: ax ? sp.line : sp.a1, stroke: '#C0392B', 'stroke-width': 4, 'stroke-linecap': 'round', class: 'ns', 'pointer-events': 'none' }, world);
  });

  // lampen
  l.lights.forEach((li, i) => {
    const [x, z] = li.at;
    const st = li.state ?? 'on';
    const g = el('g', { class: 'thing' }, world);
    el('circle', { cx: x, cy: z, r: 0.42, fill: st === 'dead' ? 'none' : 'rgba(201,161,123,0.25)', 'pointer-events': 'none' }, g);
    el('circle', { cx: x, cy: z, r: 0.2, fill: st === 'dead' ? '#FAF4F0' : '#C9A17B', stroke: '#141414', 'stroke-width': 1.2, 'stroke-dasharray': st === 'flicker' ? '2 2' : null, class: 'ns', 'data-sel': `light:${i}` }, g);
  });

  // markeringen
  l.markers.forEach((m, i) => {
    const [x, z] = m.at;
    const g = el('g', { class: 'thing' }, world);
    if (m.type === 'notitie') {
      const text = m.text || 'Notitie';
      const lines = text.split('\n').slice(0, 4);
      const wN = Math.max(2.2, Math.min(7, Math.max(...lines.map((s) => s.length)) * 0.2 + 0.6));
      const hN = 0.5 + lines.length * 0.38;
      el('rect', { x, y: z, width: wN, height: hN, rx: 0.2, fill: '#FFFCFA', stroke: '#141414', 'stroke-width': 1, class: 'ns', 'data-sel': `marker:${i}` }, g);
      lines.forEach((s, j) => { el('text', { x: x + 0.3, y: z + 0.6 + j * 0.38, 'font-size': 0.3, fill: '#141414', 'pointer-events': 'none' }, g).textContent = s; });
    } else {
      el('circle', { cx: x, cy: z, r: 0.42, fill: '#FFFCFA', stroke: '#141414', 'stroke-width': 1.2, class: 'ns', 'data-sel': `marker:${i}` }, g);
      svgIcon(THINGS[m.type]?.icon || 'notes', x, z, 0.5, '#141414', g);
      if (m.type === 'docent') {
        const who = state.characters.find((c) => c.id === m.who);
        el('text', { x, y: z + 0.8, 'font-size': 0.3, 'text-anchor': 'middle', fill: '#141414', 'pointer-events': 'none' }, g).textContent = who ? who.display_name : m.who;
      } else if (m.label) el('text', { x, y: z + 0.8, 'font-size': 0.3, 'text-anchor': 'middle', fill: '#141414', 'pointer-events': 'none' }, g).textContent = m.label;
    }
  });

  // startpunt
  const sp = state.data.spawn;
  if (sp && sp.level === l.id) {
    const [x, z] = sp.at;
    const g = el('g', { class: 'thing' }, world);
    const yaw = (sp.yaw ?? 0) * Math.PI / 180;
    // yaw 0 kijkt naar -z (omhoog op de kaart), -90 naar +x
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    el('line', { x1: x, y1: z, x2: x + dx * 1.1, y2: z + dz * 1.1, stroke: '#F42D05', 'stroke-width': 2, class: 'ns', 'pointer-events': 'none' }, g);
    el('circle', { cx: x, cy: z, r: 0.42, fill: '#F42D05', 'data-sel': 'spawn:0' }, g);
    svgIcon('map-point', x, z, 0.5, '#FAF4F0', g);
  }

  // maten van alle ruimtes
  if (state.dims) l.rooms.forEach((r) => roomDims(r, px));

  // selectie
  for (const extra of state.extra) {
    const o = selObj(extra);
    if (!o) continue;
    if (o.rect) el('rect', { class: 'sel-outline', x: o.rect[0], y: o.rect[1], width: o.rect[2], height: o.rect[3] }, world);
    else el('circle', { class: 'sel-outline', cx: o.at[0], cy: o.at[1], r: Math.max(0.55, (o.width ?? 0.9) * 0.65) }, world);
  }
  const s = selected();
  if (s && state.sel) {
    const k = state.sel.kind;
    const single = !state.extra.length;
    if (k === 'room' || k === 'stair') {
      const [x, z, w, d] = s.rect;
      el('rect', { class: 'sel-outline', x, y: z, width: w, height: d }, world);
      if (single && !state.dims) roomDims(s, px);
      const hs = 9 * px;
      const pts = { nw: [x, z], n: [x + w / 2, z], ne: [x + w, z], e: [x + w, z + d / 2], se: [x + w, z + d], s: [x + w / 2, z + d], sw: [x, z + d], w: [x, z + d / 2] };
      if (single) for (const h in pts) {
        el('rect', { class: 'handle', x: pts[h][0] - hs / 2, y: pts[h][1] - hs / 2, width: hs, height: hs, rx: 2 * px, 'data-handle': h,
          style: `cursor:${{ nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw', n: 'ns', s: 'ns', e: 'ew', w: 'ew' }[h]}-resize` }, world);
      }
    } else {
      const at = s.at;
      const w = (k === 'door' ? s.width ?? 1 : k === 'window' ? s.width ?? 1.3 : 0.9);
      el('circle', { class: 'sel-outline', cx: at[0], cy: at[1], r: Math.max(0.55, w * 0.65) }, world);
      if ((k === 'door' || k === 'window') && single) {
        wallDims(s);
        const ax = (s.axis ?? 'x') === 'x';
        const hs = 9 * px;
        for (const sgn of [-1, 1]) {
          const hx = ax ? at[0] + sgn * w / 2 : at[0], hz = ax ? at[1] : at[1] + sgn * w / 2;
          el('rect', { class: 'handle', x: hx - hs / 2, y: hz - hs / 2, width: hs, height: hs, rx: 2 * px, 'data-handle': sgn < 0 ? 'a' : 'b', style: `cursor:${ax ? 'ew' : 'ns'}-resize` }, world);
        }
      }
    }
  }

  // selectierechthoek
  if (drag && drag.mode === 'box' && drag.now) {
    const x0 = Math.min(drag.start.x, drag.now.x), z0 = Math.min(drag.start.z, drag.now.z);
    el('rect', { class: 'box-select', x: x0, y: z0, width: Math.abs(drag.now.x - drag.start.x), height: Math.abs(drag.now.z - drag.start.z) }, world);
  }

  // kalibratiepunten
  if (state.calib) for (const p of state.calib.pts) el('circle', { cx: p[0], cy: p[1], r: 6 * px, fill: '#F42D05' }, world);

  $('empty').hidden = l.rooms.length > 0;
  $('hint').innerHTML = state.calib
    ? `Klik <b>twee punten</b> op de onderlegger waarvan je de echte afstand weet`
    : state.moveUnderlay
      ? `Sleep de <b>onderlegger</b> op zijn plek`
      : `Sleep om te verplaatsen · <b>Shift</b> fijner · <b>R</b> draaien · <b>Del</b> wissen · slepen op leeg vel schuift`;
}

// Maatlijn met getal: buiten de ruimte langs de bovenkant en de linkerkant.
function dimLine(x1, z1, x2, z2, label, nx, nz) {
  const g = el('g', { class: 'dimline', 'pointer-events': 'none' }, world);
  el('line', { x1, y1: z1, x2, y2: z2, class: 'ns' }, g);
  const t = 0.12;
  el('line', { x1: x1 - nx * t, y1: z1 - nz * t, x2: x1 + nx * t, y2: z1 + nz * t, class: 'ns' }, g);
  el('line', { x1: x2 - nx * t, y1: z2 - nz * t, x2: x2 + nx * t, y2: z2 + nz * t, class: 'ns' }, g);
  const tx = (x1 + x2) / 2 + nx * 0.28, tz = (z1 + z2) / 2 + nz * 0.28 + 0.1;
  const txt = el('text', { x: tx, y: tz, 'font-size': 0.3, 'text-anchor': 'middle' }, g);
  if (nx) txt.setAttribute('transform', `rotate(-90 ${tx} ${tz})`);
  txt.textContent = label;
}
function roomDims(r) {
  const [x, z, w, d] = r.rect;
  dimLine(x, z - 0.45, x + w, z - 0.45, `${fmt(w)} m`, 0, -1);
  dimLine(x - 0.45, z, x - 0.45, z + d, `${fmt(d)} m`, -1, 0);
}
// Afstand van een deur of raam tot de hoeken van de muur waar hij in zit.
function wallDims(item) {
  const sp = span(item);
  let seg = null;
  for (const r of level().rooms) {
    const [x, z, w, d] = r.rect;
    const lines = sp.axis === 'x' ? [[z, x, x + w], [z + d, x, x + w]] : [[x, z, z + d], [x + w, z, z + d]];
    for (const [line, from, to] of lines) {
      if (Math.abs(line - sp.line) < 0.15 && sp.a0 >= from - 0.01 && sp.a1 <= to + 0.01 && (!seg || to - from < seg.to - seg.from)) seg = { from, to };
    }
  }
  if (!seg) return;
  const off = 0.55;
  const put = (a0, a1) => {
    if (a1 - a0 < 0.05) return;
    if (sp.axis === 'x') dimLine(a0, sp.line + off, a1, sp.line + off, fmt(a1 - a0), 0, 1);
    else dimLine(sp.line + off, a0, sp.line + off, a1, fmt(a1 - a0), 1, 0);
  };
  put(seg.from, sp.a0);
  put(sp.a1, seg.to);
}

// ------------------------------------------------------------------ verdiepingen

function renderLevels() {
  const nav = $('levels');
  nav.innerHTML = '';
  for (const { l, i } of levelsSorted()) {
    const b = document.createElement('button');
    b.textContent = l.name || l.id;
    if (i === state.levelIdx) b.className = 'active';
    b.onclick = () => { state.levelIdx = i; state.sel = null; renderAll(); };
    nav.appendChild(b);
  }
  const add = document.createElement('button');
  add.className = 'add';
  add.title = 'Verdieping toevoegen';
  add.innerHTML = icon('add-circle');
  add.onclick = addLevel;
  nav.appendChild(add);
}

function addLevel() {
  pushUndo();
  const top = levelsSorted().pop()?.l;
  const idx = (top?.index ?? 0) + 1;
  const elev = r2((top?.elevation ?? 0) + (top?.height ?? 4) + 0.2);
  const l = { id: uid(`verdieping_${idx}`), index: idx, name: `Verdieping ${idx}`, elevation: elev, height: 4.0, rooms: [], doors: [], windows: [], lights: [], markers: [] };
  state.data.levels.push(l);
  state.levelIdx = state.data.levels.length - 1;
  state.sel = null;
  renderAll();
  scheduleSave();
}

// ------------------------------------------------------------------ palet

function renderPalette() {
  const p = $('palette');
  let html = '';
  for (const k in ROOM_KINDS) {
    const r = ROOM_KINDS[k];
    html += `<div class="palette-item" draggable="true" data-new="room:${k}"><span class="swatch" style="background:${r.fill}">${icon(r.icon)}</span>${r.label}</div>`;
  }
  html += '<div class="sep"></div>';
  for (const k of ['deur', 'raam', 'lamp']) html += item(k);
  html += '<div class="sep"></div>';
  for (const k of ['bordestrap', 'wenteltrap']) html += item(k);
  html += '<div class="sep"></div>';
  for (const k of ['docent', 'beeld', 'sleutel', 'verstopplek', 'notitie', 'startpunt']) html += item(k);
  p.innerHTML = html;
  function item(k) { return `<div class="palette-item" draggable="true" data-new="thing:${k}"><span class="bubble">${icon(THINGS[k].icon)}</span>${THINGS[k].label}</div>`; }

  p.querySelectorAll('.palette-item').forEach((e) => {
    e.addEventListener('dragstart', (ev) => { ev.dataTransfer.setData('text/x-plattegrond', e.dataset.new); ev.dataTransfer.effectAllowed = 'copy'; });
    e.addEventListener('click', () => {
      const r = svg.getBoundingClientRect();
      create(e.dataset.new, toWorld(r.left + r.width / 2, r.top + r.height / 2));
    });
  });
}

const sheet = $('sheet');
sheet.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('text/x-plattegrond')) { ev.preventDefault(); sheet.classList.add('drop-target'); } });
sheet.addEventListener('dragleave', () => sheet.classList.remove('drop-target'));
sheet.addEventListener('drop', (ev) => {
  sheet.classList.remove('drop-target');
  const what = ev.dataTransfer.getData('text/x-plattegrond');
  if (!what) return;
  ev.preventDefault();
  create(what, toWorld(ev.clientX, ev.clientY));
});

function nextRoomNumber() {
  const l = level();
  const base = (l.index ?? state.levelIdx) * 100;
  const used = new Set(l.rooms.map((r) => String(r.number || '')));
  for (let n = 1; n < 99; n++) { const s = String(base + n).padStart(3, '0'); if (!used.has(s)) return s; }
  return '';
}

function create(what, p) {
  const [group, k] = what.split(':');
  const l = level();
  pushUndo();
  if (group === 'room') {
    const pre = ROOM_KINDS[k];
    const [w, d] = pre.size;
    const room = { id: '', type: pre.type, rect: [snap(p.x - w / 2), snap(p.z - d / 2), w, d], wall: pre.wall, floor: pre.floor, ceiling: JSON.parse(JSON.stringify(pre.ceiling)) };
    if (k === 'lokaal') room.number = nextRoomNumber();
    room.id = uid(k === 'lokaal' ? `lokaal_${room.number}` : `${k}_${l.id}`);
    ensureMaterial(pre.wall); ensureMaterial(pre.floor); ensureMaterial(pre.ceiling.material); ensureMaterial(pre.ceiling.beam_material);
    l.rooms.push(room);
    select('room', l.rooms.length - 1);
  } else if (k === 'deur') {
    const dr = { id: uid(`deur_${l.id}`), label: 'Deur', at: [snap(p.x), snap(p.z)], axis: 'x', width: 1.0, locked: false };
    snapToWall(dr, p);
    l.doors.push(dr);
    select('door', l.doors.length - 1);
  } else if (k === 'raam') {
    const wi = { at: [snap(p.x), snap(p.z)], axis: 'x', width: 1.4, sill: 1.0, top: r2((l.height ?? 4) - 0.5) };
    snapToWall(wi, p);
    l.windows.push(wi);
    select('window', l.windows.length - 1);
  } else if (k === 'lamp') {
    l.lights.push({ at: [snap(p.x), snap(p.z), r2((l.height ?? 4) - 0.9)], fixture: 'dome', state: 'on', group: 'blackout', hang: 0.9 });
    select('light', l.lights.length - 1);
  } else if (k === 'wenteltrap' || k === 'bordestrap') {
    const spiral = k === 'wenteltrap';
    const [w, d] = spiral ? [3, 3] : [6, 7];
    const sorted = levelsSorted().map((o) => o.l);
    const above = sorted[sorted.indexOf(l) + 1];
    state.data.stairs.push({ id: uid(spiral ? 'wenteltrap' : 'grote_trap'), type: spiral ? 'spiral' : 'switchback', level: l.id, to: above ? above.id : l.id, rect: [snap(p.x - w / 2), snap(p.z - d / 2), w, d] });
    select('stair', state.data.stairs.length - 1);
  } else if (MARKER_KINDS.includes(k)) {
    const m = { id: uid(`${k}_${l.id}`), type: k, at: [snap(p.x), snap(p.z)] };
    if (k === 'notitie') m.text = 'Schrijf hier wat er is';
    if (k === 'docent') m.who = state.characters[0]?.id || 'vos';
    if (k === 'sleutel') { m.key = uid('sleutel'); m.label = 'Sleutel'; }
    if (k === 'verstopplek') m.yaw = 0;
    l.markers.push(m);
    select('marker', l.markers.length - 1);
  } else if (k === 'startpunt') {
    state.data.spawn = { level: l.id, at: [snap(p.x), snap(p.z)], yaw: state.data.spawn?.yaw ?? 0 };
    select('spawn', 0);
  }
  renderAll();
  scheduleSave();
}

// Deur of raam op de dichtstbijzijnde muurlijn van een ruimte leggen.
function snapToWall(item, p) {
  let best = null;
  for (const r of level().rooms) {
    const [x, z, w, d] = r.rect;
    const cands = [
      { axis: 'x', line: z, from: x, to: x + w, d: Math.abs(p.z - z), along: p.x },
      { axis: 'x', line: z + d, from: x, to: x + w, d: Math.abs(p.z - (z + d)), along: p.x },
      { axis: 'z', line: x, from: z, to: z + d, d: Math.abs(p.x - x), along: p.z },
      { axis: 'z', line: x + w, from: z, to: z + d, d: Math.abs(p.x - (x + w)), along: p.z },
    ];
    for (const c of cands) {
      if (c.along < c.from - 0.2 || c.along > c.to + 0.2) continue;
      if (c.d < WALL_SNAP && (!best || c.d < best.d)) best = c;
    }
  }
  if (best) {
    const half = (item.width ?? 1) / 2;
    let along = Math.min(best.to - half, Math.max(best.from + half, snap(best.along, true)));
    along = freeSpot(item, best.axis, best.line, along, half, best.from, best.to);
    item.axis = best.axis;
    item.at = best.axis === 'x' ? [r2(along), r2(best.line)] : [r2(best.line), r2(along)];
  } else {
    item.at = [snap(p.x), snap(p.z)];
  }
}

// ------------------------------------------------------------------ deuren en ramen naast elkaar

const GAP = 0.1;   // minimale strook muur tussen twee deuren of ramen

// Stuk muur dat een deur of raam inneemt: as, muurlijn en begin en eind langs de muur.
function span(item) {
  const ax = (item.axis ?? 'x') === 'x';
  const w = item.width ?? (item.sill !== undefined ? 1.3 : 1.0);
  const along = ax ? item.at[0] : item.at[1];
  return { axis: ax ? 'x' : 'z', line: ax ? item.at[1] : item.at[0], a0: along - w / 2, a1: along + w / 2 };
}
function wallNeighbours(item, axis, line) {
  const l = level();
  return [...l.doors, ...l.windows].filter((o) => o !== item && o.at && (o.axis ?? 'x') === axis && Math.abs((axis === 'x' ? o.at[1] : o.at[0]) - line) < 0.15);
}
// Dichtstbijzijnde plek op de muur waar het onderdeel niemand raakt. Lukt dat niet, dan blijft
// het waar het is en tekent de editor een waarschuwing.
function freeSpot(item, axis, line, along, half, from, to) {
  const others = wallNeighbours(item, axis, line).map(span);
  const fits = (c) => c - half >= from - 0.001 && c + half <= to + 0.001 && others.every((o) => c + half + GAP <= o.a0 + 0.001 || c - half - GAP >= o.a1 - 0.001);
  if (fits(along)) return along;
  const cands = [];
  for (const o of others) cands.push(o.a0 - GAP - half, o.a1 + GAP + half);
  const ok = cands.map((c) => r2(c)).filter(fits).sort((a, b) => Math.abs(a - along) - Math.abs(b - along));
  return ok.length && Math.abs(ok[0] - along) < 3 ? ok[0] : along;
}
// Paren deuren of ramen die op dezelfde muur over elkaar heen liggen.
function overlaps() {
  const l = level();
  const items = [...l.doors.map((d, i) => ({ d, kind: 'door', i })), ...l.windows.map((d, i) => ({ d, kind: 'window', i }))];
  const out = [];
  for (let a = 0; a < items.length; a++) {
    const sa = span(items[a].d);
    for (let b = a + 1; b < items.length; b++) {
      const sb = span(items[b].d);
      if (sa.axis !== sb.axis || Math.abs(sa.line - sb.line) > 0.15) continue;
      if (Math.min(sa.a1, sb.a1) - Math.max(sa.a0, sb.a0) > 0.02) out.push([items[a], items[b]]);
    }
  }
  return out;
}
function itemName(it) { return it.kind === 'door' ? (it.d.label || (it.d.opening ? 'Opening' : 'Deur')) : 'Raam'; }

// Een tweede deur direct naast de geselecteerde, op dezelfde muur.
function doorBeside() {
  const s = selected();
  if (!s || state.sel.kind !== 'door') return;
  pushUndo();
  const c = JSON.parse(JSON.stringify(s));
  c.id = uid(s.id || `deur_${level().id}`);
  const sp = span(s);
  const w = c.width ?? 1;
  const along = sp.a1 + GAP + w / 2;
  if (c.axis === 'z') c.at = [s.at[0], r2(along)]; else c.at = [r2(along), s.at[1]];
  if (c.hinge) c.hinge = c.hinge === 'end' ? 'start' : 'end';
  level().doors.push(c);
  snapToWall(c, { x: c.at[0], z: c.at[1] });
  select('door', level().doors.length - 1);
  renderAll(); scheduleSave();
}

// Alle sleutel-id's in het gebouw: van sleutels op de kaart en van deuren.
function allKeys() {
  const keys = new Map();
  for (const l of state.data.levels) {
    for (const m of l.markers) if (m.type === 'sleutel' && m.key) keys.set(m.key, m.label || m.key);
    for (const d of l.doors) if (d.key && !keys.has(d.key)) keys.set(d.key, d.key);
  }
  return [...keys].map(([v, label]) => ({ v, l: label, h: label !== v ? v : undefined }));
}
function newKeyForDoor() {
  const s = selected();
  if (!s) return;
  pushUndo();
  const key = uid(`sleutel_${(s.label || 'deur').toLowerCase()}`);
  s.key = key;
  s.locked = true;
  // de sleutel zelf komt een paar meter van de deur te liggen; versleep hem naar zijn echte plek
  const off = (s.axis ?? 'x') === 'x' ? [0, 2] : [2, 0];
  level().markers.push({ id: uid(key), type: 'sleutel', at: [r2(s.at[0] + off[0]), r2(s.at[1] + off[1])], key, label: `Sleutel ${s.label || 'deur'}`.trim() });
  render(); renderInspector(); scheduleSave();
  setStatus('', 'Sleutel gelegd naast de deur');
}

// ------------------------------------------------------------------ selectie en inspector

function select(kind, i) { state.sel = kind ? { kind, i } : null; state.extra = []; }
function toggleExtra(kind, i) {
  if (!state.sel) { select(kind, i); return; }
  if (state.sel.kind === kind && state.sel.i === i) {
    state.sel = state.extra.shift() || null;
    return;
  }
  const j = state.extra.findIndex((s) => s.kind === kind && s.i === i);
  if (j >= 0) state.extra.splice(j, 1); else state.extra.push({ kind, i });
}

function renderAll() {
  renderLevels();
  render();
  renderInspector();
  updateUndoButtons();
}

function field(label, inner, cls = 'field') { return `<div class="${cls}"><span class="field-label">${label}</span>${inner}</div>`; }
function textInput(path, value, unit) {
  const inp = `<input type="text" data-path="${path}" value="${esc(value)}" ${unit ? 'class="num"' : ''}>`;
  return unit ? `<div class="unit" data-unit="${unit}">${inp}</div>` : inp;
}
// Veld voor een waarde die mag ontbreken: leeg laten betekent "standaard" (staat als grijze tekst).
function optNum(path, value, placeholder, unit) {
  const inp = `<input type="text" data-path="${path}" data-opt="num" value="${value != null ? esc(fmt(value)) : ''}" placeholder="${esc(placeholder)}" class="num">`;
  return unit ? `<div class="unit" data-unit="${unit}">${inp}</div>` : inp;
}
function optText(path, value, placeholder) {
  return `<input type="text" data-path="${path}" data-opt="text" value="${esc(value ?? '')}" placeholder="${esc(placeholder)}">`;
}
function seg(path, value, options) {
  return `<div class="seg" data-seg="${path}">${options.map(([v, l]) => `<button data-v='${JSON.stringify(v)}' class="${JSON.stringify(v) === JSON.stringify(value) ? 'active' : ''}">${l}</button>`).join('')}</div>`;
}
function selectBox(path, value, options) {
  const cur = options.find((o) => o.v === value) || { l: value ?? 'Kies' };
  return `<div class="select" data-select="${path}" data-options='${esc(JSON.stringify(options))}'><button type="button"><span>${esc(cur.l)}</span>${icon('alt-arrow-down')}</button></div>`;
}

function renderInspector() {
  const box = $('inspector');
  if (!state.data) return;
  const s = selected();
  const k = state.sel?.kind;
  let h = '';
  if (s && state.extra.length) {
    h += head('widget', `${state.extra.length + 1} onderdelen`);
    h += `<p class="muted">Sleep of gebruik de pijltjes om ze samen te verschuiven. <span class="kbd">Shift</span>+klik haalt er een uit.</p>`;
    h += actions();
  } else if (!s) {
    const l = level();
    const ul = state.data.editor.underlays[l.id];
    h += `<div class="insp-head"><span class="bubble">${icon('layers-minimalistic')}</span><h2>${esc(l.name || l.id)}</h2></div>`;
    h += field('Naam', textInput('level.name', l.name));
    h += `<div class="row">${field('Vloerhoogte', textInput('level.elevation', fmt(l.elevation ?? 0), 'm'))}${field('Plafondhoogte', textInput('level.height', fmt(l.height ?? 4), 'm'))}</div>`;
    h += field('Noodverlichting boven deuren', seg('level.emergency_lights', l.emergency_lights !== false, [[true, 'Aan'], [false, 'Uit']]));
    h += `<div class="stats"><span>Ruimtes</span><span>${l.rooms.length}</span><span>Deuren</span><span>${l.doors.length}</span><span>Ramen</span><span>${l.windows.length}</span><span>Lampen</span><span>${l.lights.length}</span></div>`;
    if (ul && ul.file) {
      h += '<div class="sep" style="margin:14px 0"></div>';
      h += field('Onderlegger: breedte op de kaart', textInput('ul.width', fmt(ul.width), 'm'));
      h += `<div class="row">${field('Links', textInput('ul.x', fmt(ul.x), 'm'))}${field('Boven', textInput('ul.z', fmt(ul.z), 'm'))}</div>`;
      h += field('Zichtbaarheid', `<input type="range" min="0.1" max="1" step="0.05" data-path="ul.opacity" value="${ul.opacity ?? 0.5}">`);
      h += `<div class="btn-row"><button class="btn ${state.moveUnderlay ? 'primary' : ''}" data-act="move-ul"><span class="bubble">${icon('maximize-square-minimalistic')}</span>${state.moveUnderlay ? 'Klaar met schuiven' : 'Schuiven'}</button>`;
      h += `<button class="btn" data-act="calib"><span class="bubble">${icon('magnifer-zoom-in')}</span>IJken</button>`;
      h += `<button class="btn danger" data-act="del-ul"><span class="bubble">${icon('trash-bin-minimalistic')}</span>Weg</button></div>`;
      if (state.calib && state.calib.pts.length === 2) {
        h += `<div class="field" style="margin-top:14px">${field('Echte afstand tussen de twee punten', textInput('calib.dist', '', 'm'))}<button class="btn primary" data-act="calib-apply"><span class="bubble">${icon('check-circle')}</span>Toepassen</button></div>`;
      }
    } else {
      h += `<p class="muted">Leg een foto van een schets of plattegrond onder deze verdieping om overheen te tekenen.</p><div class="btn-row"><button class="btn" data-act="add-ul"><span class="bubble">${icon('gallery-add')}</span>Onderlegger kiezen</button></div>`;
    }
    h += `<div class="btn-row"><button class="btn" data-act="copy-level"><span class="bubble">${icon('copy')}</span>Verdieping kopiëren</button></div>`;
    if (!l.rooms.length && state.data.levels.length > 1) h += `<div class="btn-row"><button class="btn danger" data-act="del-level"><span class="bubble">${icon('trash-bin-minimalistic')}</span>Verdieping weg</button></div>`;
    h += `<p class="muted" style="margin-top:18px">Sneltoetsen: <span class="kbd">Ctrl+D</span> kopie, <span class="kbd">R</span> draaien, pijltjes schuiven (<span class="kbd">Shift</span> 1 m), <span class="kbd">Shift</span>+klik of slepen meer kiezen, <span class="kbd">G</span> raster, <span class="kbd">M</span> maten, <span class="kbd">Ctrl+F</span> zoeken, <span class="kbd">0</span> alles in beeld.</p>`;
  } else if (k === 'room') {
    const kind = roomKind(s);
    h += head(ROOM_KINDS[kind].icon, roomTitle(s));
    h += field('Soort', selectBox('type', s.type, [...Object.entries(ROOM_KINDS).map(([kk, v]) => ({ v: v.type, l: v.label })), ...EXTRA_TYPES]));
    h += `<div class="row">${field('Nummer', textInput('number', s.number ?? ''))}${field('Naam', textInput('name', s.name ?? ''))}</div>`;
    if (s.type === 'classroom') {
      h += field('Vak', selectBox('subject', s.subject ?? '', SUBJECTS));
      h += field('Bord hangt aan', seg('board', s.board ?? '', [['', 'Vanzelf'], ['north', 'Boven'], ['south', 'Onder'], ['west', 'Links'], ['east', 'Rechts'], ['none', 'Geen']]));
      h += field('Bureau docent', seg('desk', s.desk ?? '', [['', 'Vanzelf'], ['north', 'Boven'], ['south', 'Onder'], ['west', 'Links'], ['east', 'Rechts']]));
      h += field('Kast', seg('cabinet', s.cabinet ?? '', [['', 'Vanzelf'], ['north', 'Boven'], ['south', 'Onder'], ['west', 'Links'], ['east', 'Rechts']]));
      h += `<div class="row">${field('Tafels in het midden', optNum('middle', s.middle, '4'))}${field('Tafels links en rechts', optNum('sides', s.sides, '2'))}</div>`;
    }
    h += `<div class="row">${field('Links', textInput('rect.0', fmt(s.rect[0]), 'm'))}${field('Boven', textInput('rect.1', fmt(s.rect[1]), 'm'))}</div>`;
    h += `<div class="row">${field('Breedte', textInput('rect.2', fmt(s.rect[2]), 'm'))}${field('Diepte', textInput('rect.3', fmt(s.rect[3]), 'm'))}</div>`;
    h += field('Plafondhoogte', optNum('height', s.height, `${fmt(level().height ?? 4)}, zoals de verdieping`, 'm'));
    if (['classroom', 'library', 'aula'].includes(s.type)) h += field('Inrichting', seg('furnish', s.furnish !== false, [[true, 'Vanzelf'], [false, 'Leeg']]));
    if (s.type === 'outdoor') h += field('Tuin met gazon en bomen', seg('garden', !!s.garden, [[true, 'Ja'], [false, 'Nee']]));
    h += field('Plafond', seg('ceiling.type', s.ceiling?.type ?? 'flat', [['flat', 'Vlak'], ['pitched', 'Schuin dak'], ['none', 'Open']]));
    h += field('Muren', selectBox('wall', s.wall, matOptions('muur')));
    h += field('Vloer', selectBox('floor', s.floor, matOptions('vloer')));
    h += field('Open kanten (geen muur)', `<div class="seg" data-sides>${[['north', 'Boven'], ['south', 'Onder'], ['west', 'Links'], ['east', 'Rechts']].map(([v, l]) => `<button data-side="${v}" class="${(s.open_sides || []).includes(v) ? 'active' : ''}">${l}</button>`).join('')}</div>`);
    h += field('Notitie', `<textarea data-path="note" placeholder="Wat is hier bijzonder?">${esc(s.note ?? '')}</textarea>`);
    h += actions();
  } else if (k === 'door') {
    h += head('login-3', s.label || (s.opening ? 'Opening' : 'Deur'));
    const me = (q) => q.kind === 'door' && q.i === state.sel.i;
    const clash = overlaps().filter(([p1, p2]) => me(p1) || me(p2)).map(([p1, p2]) => (me(p1) ? p2 : p1));
    if (clash.length) h += `<div class="warn">${icon('danger-triangle')}<div>Ligt over <b>${esc(clash.map(itemName).join(', '))}</b> heen. Schuif hem op of maak hem smaller.</div></div>`;
    h += field('Naam', textInput('label', s.label ?? ''));
    h += field('Soort', seg('door.kind', s.opening ? 'opening' : s.double ? 'double' : 'single', [['single', 'Deur'], ['double', 'Dubbel'], ['opening', 'Opening']]));
    h += `<div class="row">${field('Breedte', textInput('width', fmt(s.width ?? 1), 'm'))}${field('Hoogte', optNum('height', s.height, fmt(state.data.defaults?.door_height ?? 2.15), 'm'))}</div>`;
    if (!s.opening) {
      const ax = (s.axis ?? 'x') === 'x';
      if (!s.double) h += field('Scharnier', seg('hinge', s.hinge === 'end' ? 'end' : 'start', ax ? [['start', 'Links'], ['end', 'Rechts']] : [['start', 'Boven'], ['end', 'Onder']]));
      h += field('Draait open naar', seg('swing', s.swing === -1 ? -1 : 1, ax ? [[1, 'Boven'], [-1, 'Onder']] : [[1, 'Links'], [-1, 'Rechts']]));
      h += field('Uitgang naar buiten', seg('exit', !!s.exit, [[true, 'Ja'], [false, 'Nee']]));
      h += field('Op slot', seg('locked', !!s.locked, [[true, 'Ja'], [false, 'Nee']]));
      if (s.locked) {
        h += field('Intrappen', seg('kickable', !!s.kickable, [[true, 'Kan'], [false, 'Kan niet']]));
        h += field('Gaat open met', selectBox('key', s.key ?? '', [{ v: '', l: 'Geen sleutel' }, ...allKeys()]));
        h += field('Melding bij op slot', textInput('locked_message', s.locked_message ?? ''));
      }
    }
    h += actions(`<button class="btn" data-act="beside"><span class="bubble">${icon('add-circle')}</span>Deur ernaast</button>${s.locked ? `<button class="btn" data-act="new-key"><span class="bubble">${icon('key')}</span>Nieuwe sleutel</button>` : ''}`);
  } else if (k === 'window') {
    h += head('window-frame', 'Raam');
    h += field('Breedte', textInput('width', fmt(s.width ?? 1.3), 'm'));
    h += `<div class="row">${field('Onderkant', textInput('sill', fmt(s.sill ?? 1), 'm'))}${field('Bovenkant', textInput('top', fmt(s.top ?? 3), 'm'))}</div>`;
    h += actions();
  } else if (k === 'light') {
    h += head('lamp', 'Lamp');
    h += field('Soort', selectBox('fixture', s.fixture ?? 'bulb', [{ v: 'dome', l: 'Koepellamp', h: 'Hangt aan een snoer, zoals in de gangen' }, { v: 'tube', l: 'Tl-balk', h: 'Plat, zoals op de zolder' }, { v: 'bulb', l: 'Peertje' }, { v: 'globe', l: 'Bol' }]));
    h += field('Begint', seg('state', s.state ?? 'on', [['on', 'Aan'], ['flicker', 'Flikkert'], ['dead', 'Kapot']]));
    h += field('Valt uit bij stroomstoring', seg('group', s.group === 'blackout' ? 'blackout' : '', [['blackout', 'Ja'], ['', 'Nee']]));
    h += `<div class="row">${field('Hoogte', textInput('at.2', fmt(s.at[2] ?? 3), 'm'))}${field('Bereik', optNum('range', s.range, 'vanzelf', 'm'))}</div>`;
    h += `<div class="row">${field('Sterkte', optNum('energy', s.energy, '1'))}${field('Kleur', optText('color', s.color, '#fff1dc'))}</div>`;
    h += field('Werpt schaduw', seg('shadow', s.shadow !== false, [[true, 'Ja'], [false, 'Nee']]));
    h += actions();
  } else if (k === 'marker') {
    h += head(THINGS[s.type]?.icon || 'notes', THINGS[s.type]?.label || 'Markering');
    if (s.type === 'notitie') h += field('Tekst', `<textarea data-path="text">${esc(s.text ?? '')}</textarea>`);
    else if (s.type === 'docent') h += field('Wie', selectBox('who', s.who, state.characters.map((c) => ({ v: c.id, l: c.display_name, h: c.punishment === 'catch' ? 'Pakt je: game over' : c.punishment === 'phone' ? 'Pakt je telefoon af' : 'Geeft strafwerk' }))));
    else h += field('Omschrijving', textInput('label', s.label ?? ''));
    if (s.type === 'sleutel') h += field('Sleutel-id (zelfde als bij de deur)', textInput('key', s.key ?? ''));
    if (s.type === 'verstopplek') h += field('Kastdeur wijst naar', seg('yaw', s.yaw ?? 0, [[0, 'Boven'], [90, 'Links'], [180, 'Onder'], [-90, 'Rechts']]));
    h += actions();
  } else if (k === 'stair') {
    h += head(s.type === 'spiral' ? 'restart' : 'sort-from-bottom-to-top', s.label || (s.type === 'spiral' ? 'Wenteltrap' : 'Grote trap'));
    h += field('Soort', seg('type', s.type, [['switchback', 'Grote trap'], ['spiral', 'Wenteltrap']]));
    const opts = levelsSorted().map(({ l }) => ({ v: l.id, l: l.name || l.id }));
    h += `<div class="row">${field('Van', selectBox('level', s.level, opts))}${field('Naar', selectBox('to', s.to, opts))}</div>`;
    h += field(s.type === 'spiral' ? 'Opstap onderaan' : 'Opstap aan', seg('start', s.start ?? (s.type === 'spiral' ? 'south' : (s.rect[2] >= s.rect[3] ? 'west' : 'north')), SIDE_OPTIONS));
    if (s.type === 'spiral') h += field('Uitstap bovenaan', seg('end', s.end ?? s.start ?? 'south', SIDE_OPTIONS));
    if (s.type !== 'spiral') h += field('Breedte van een steek', optNum('flight_width', s.flight_width, '2,4', 'm'));
    h += `<div class="row">${field('Links', textInput('rect.0', fmt(s.rect[0]), 'm'))}${field('Boven', textInput('rect.1', fmt(s.rect[1]), 'm'))}</div>`;
    h += `<div class="row">${field('Breedte', textInput('rect.2', fmt(s.rect[2]), 'm'))}${field('Diepte', textInput('rect.3', fmt(s.rect[3]), 'm'))}</div>`;
    h += field('Naam', textInput('label', s.label ?? ''));
    h += actions();
  } else if (k === 'spawn') {
    h += head('map-point', 'Startpunt');
    h += field('Kijkrichting', seg('yaw', s.yaw ?? 0, [[0, 'Boven'], [-90, 'Rechts'], [180, 'Onder'], [90, 'Links']]));
  }
  box.innerHTML = h;
  bindInspector(box);

  function head(ic, title) { return `<div class="insp-head"><span class="bubble">${icon(ic)}</span><h2>${esc(title)}</h2></div>`; }
  function actions(more = '') {
    return `<div class="btn-row">${more}<button class="btn" data-act="dup"><span class="bubble">${icon('copy')}</span>Kopie</button><button class="btn danger" data-act="del"><span class="bubble">${icon('trash-bin-minimalistic')}</span>Wissen</button></div>`;
  }
}

function matOptions(kindWord) {
  return Object.keys(MATERIAL_DEFAULTS).filter((m) => m.includes(kindWord) && MATERIAL_NAMES[m]).map((m) => ({ v: m, l: MATERIAL_NAMES[m] }));
}

function setPath(obj, path, value) {
  const parts = path.split('.');
  let o = obj;
  for (let i = 0; i < parts.length - 1; i++) { o[parts[i]] ??= {}; o = o[parts[i]]; }
  o[parts[parts.length - 1]] = value;
}
function getPath(obj, path) { return path.split('.').reduce((o, p) => (o == null ? o : o[p]), obj); }

function applyField(path, raw, opt) {
  const l = level();
  if (path.startsWith('level.')) {
    const key = path.slice(6);
    l[key] = key === 'name' ? raw : parseNum(raw, l[key]);
    renderLevels(); render(); scheduleSave(); return;
  }
  if (path.startsWith('ul.')) {
    const ul = state.data.editor.underlays[l.id];
    ul[path.slice(3)] = parseNum(raw, ul[path.slice(3)]);
    render(); scheduleSave(); return;
  }
  if (path === 'calib.dist') { state.calib.dist = parseNum(raw, 0); return; }
  const s = selected();
  if (!s) return;
  if (opt) {
    // leeg = standaardwaarde: de sleutel verdwijnt uit building.json
    const t = String(raw).trim();
    const parts = path.split('.');
    const parent = parts.length > 1 ? getPath(s, parts.slice(0, -1).join('.')) : s;
    if (!t) { if (parent) delete parent[parts[parts.length - 1]]; }
    else if (opt === 'num') { const n = parseNum(t, NaN); if (Number.isFinite(n)) setPath(s, path, n); }
    else setPath(s, path, t);
    if (path === 'width' && (state.sel.kind === 'door' || state.sel.kind === 'window')) snapToWall(s, { x: s.at[0], z: s.at[1] });
    render(); scheduleSave(); return;
  }
  const old = getPath(s, path);
  let v = raw;
  if (typeof old === 'number' || /^(rect\.|at\.|width|sill|top)/.test(path)) v = parseNum(raw, old);
  if (path.startsWith('rect.') && (path === 'rect.2' || path === 'rect.3')) v = Math.max(0.5, v);
  setPath(s, path, v);
  if (path === 'width' && (state.sel.kind === 'door' || state.sel.kind === 'window')) snapToWall(s, { x: s.at[0], z: s.at[1] });
  render(); scheduleSave();
}

function bindInspector(box) {
  box.querySelectorAll('input[data-path], textarea[data-path]').forEach((inp) => {
    let pushed = false;
    inp.addEventListener('focus', () => { pushed = false; });
    inp.addEventListener('input', () => {
      if (!pushed && !inp.dataset.path.startsWith('calib')) { pushUndo(); pushed = true; }
      applyField(inp.dataset.path, inp.value, inp.dataset.opt);
    });
    inp.addEventListener('change', () => { if (!inp.dataset.path.startsWith('calib') && inp.type !== 'range') renderInspector(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && inp.tagName === 'INPUT') inp.blur(); e.stopPropagation(); });
  });
  box.querySelectorAll('[data-seg]').forEach((segEl) => {
    segEl.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const path = segEl.dataset.seg;
      const v = JSON.parse(b.dataset.v);
      pushUndo();
      const s = selected();
      // standaardwaarden laten we weg, zodat building.json leesbaar blijft
      const DEFAULTS = { furnish: true, shadow: true, hinge: 'start', swing: 1, garden: false };
      if (path === 'level.emergency_lights') { if (v) delete level().emergency_lights; else level().emergency_lights = false; }
      else if (path === 'door.kind') {
        delete s.opening; delete s.double;
        if (v === 'opening') s.opening = true;
        if (v === 'double') { s.double = true; delete s.hinge; if ((s.width ?? 1) < 1.5) s.width = 1.8; }
        if (v === 'single' && (s.width ?? 1) > 1.4) s.width = 1.0;
        snapToWall(s, { x: s.at[0], z: s.at[1] });
      }
      else if (path === 'group') { if (v) s.group = v; else delete s.group; }
      else if ((path === 'board' || path === 'desk' || path === 'cabinet') && !v) delete s[path];
      else if (path in DEFAULTS && DEFAULTS[path] === v) delete s[path];
      else setPath(s, path, v);
      if (path === 'locked' && !v) { delete selected().kickable; }
      if (path === 'ceiling.type' && v === 'pitched') Object.assign(selected().ceiling, { ...ROOM_KINDS.zolder.ceiling, type: 'pitched' });
      render(); renderInspector(); scheduleSave();
    }));
  });
  box.querySelectorAll('[data-sides] button').forEach((b) => b.addEventListener('click', () => {
    const s = selected();
    pushUndo();
    s.open_sides ??= [];
    const i = s.open_sides.indexOf(b.dataset.side);
    if (i >= 0) s.open_sides.splice(i, 1); else s.open_sides.push(b.dataset.side);
    if (!s.open_sides.length) delete s.open_sides;
    render(); renderInspector(); scheduleSave();
  }));
  box.querySelectorAll('[data-select]').forEach((wrap) => bindSelect(wrap));
  box.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => action(b.dataset.act)));
}

// Eigen keuzelijst: zelfde hoogte en ronding als de velden, toetsenbord werkt.
function bindSelect(wrap) {
  const opts = JSON.parse(wrap.dataset.options);
  const path = wrap.dataset.select;
  const btn = wrap.querySelector('button');
  let hl = 0;
  const close = () => { wrap.classList.remove('open'); wrap.querySelector('.menu')?.remove(); document.removeEventListener('pointerdown', outside, true); };
  const outside = (e) => { if (!wrap.contains(e.target)) close(); };
  const choose = (o) => {
    close();
    pushUndo();
    const s = selected();
    if ((path === 'subject' || path === 'key') && !o.v) delete s[path];
    else setPath(s, path, o.v);
    if (path === 'type') {
      const kind = TYPE_TO_KIND[o.v] || 'ruimte';
      const pre = ROOM_KINDS[kind];
      Object.assign(s, { wall: pre.wall, floor: pre.floor, ceiling: JSON.parse(JSON.stringify(pre.ceiling)) });
      ensureMaterial(pre.wall); ensureMaterial(pre.floor); ensureMaterial(pre.ceiling.material); ensureMaterial(pre.ceiling.beam_material);
    }
    if (path === 'wall' || path === 'floor') ensureMaterial(o.v);
    render(); renderInspector(); scheduleSave();
  };
  const open = () => {
    if (wrap.classList.contains('open')) return close();
    wrap.classList.add('open');
    const cur = getPath(selected(), path);
    hl = Math.max(0, opts.findIndex((o) => o.v === cur));
    const menu = document.createElement('div');
    menu.className = 'menu';
    menu.innerHTML = opts.map((o, i) => `<div class="opt ${o.v === cur ? 'sel' : ''} ${i === hl ? 'hl' : ''}" data-i="${i}"><span class="check">${icon('check-circle')}</span><div>${esc(o.l)}${o.h ? `<small>${esc(o.h)}</small>` : ''}</div></div>`).join('');
    menu.querySelectorAll('.opt').forEach((e) => e.addEventListener('click', () => choose(opts[+e.dataset.i])));
    wrap.appendChild(menu);
    document.addEventListener('pointerdown', outside, true);
  };
  btn.addEventListener('click', open);
  btn.addEventListener('keydown', (e) => {
    const menu = wrap.querySelector('.menu');
    if (!menu && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); return; }
    if (!menu) return;
    e.stopPropagation();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      hl = (hl + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      menu.querySelectorAll('.opt').forEach((o, i) => o.classList.toggle('hl', i === hl));
    } else if (e.key === 'Enter') { e.preventDefault(); choose(opts[hl]); }
    else if (e.key === 'Escape') close();
  });
}

function action(act) {
  const l = level();
  if (act === 'del') return deleteSelected();
  if (act === 'dup') return duplicateSelected();
  if (act === 'beside') return doorBeside();
  if (act === 'new-key') return newKeyForDoor();
  if (act === 'copy-level') return copyLevel();
  if (act === 'add-ul') return $('file-underlay').click();
  if (act === 'move-ul') { state.moveUnderlay = !state.moveUnderlay; state.calib = null; renderAll(); return; }
  if (act === 'del-ul') { pushUndo(); delete state.data.editor.underlays[l.id]; state.moveUnderlay = false; renderAll(); scheduleSave(); return; }
  if (act === 'calib') { state.calib = { pts: [] }; state.moveUnderlay = false; svg.classList.add('calibrating'); renderAll(); return; }
  if (act === 'calib-apply') {
    const c = state.calib, ul = state.data.editor.underlays[l.id];
    const measured = Math.hypot(c.pts[1][0] - c.pts[0][0], c.pts[1][1] - c.pts[0][1]);
    if (c.dist > 0 && measured > 0) {
      pushUndo();
      const f = c.dist / measured;
      const [px0, pz0] = c.pts[0];
      ul.x = r2(px0 - (px0 - ul.x) * f);
      ul.z = r2(pz0 - (pz0 - ul.z) * f);
      ul.width = r2(ul.width * f);
      scheduleSave();
    }
    state.calib = null; svg.classList.remove('calibrating'); renderAll();
    return;
  }
  if (act === 'del-level') {
    pushUndo();
    state.data.levels.splice(state.levelIdx, 1);
    state.levelIdx = 0; state.sel = null; renderAll(); scheduleSave();
  }
}

function deleteSelected() {
  const list = selList().filter((x) => x.kind !== 'spawn');
  if (!list.length) return;
  pushUndo();
  // per lijst van achter naar voren wissen, zodat de nummers kloppen
  list.sort((p1, p2) => p2.i - p1.i).forEach((x) => collection(x.kind).splice(x.i, 1));
  state.sel = null; state.extra = [];
  renderAll(); scheduleSave();
}

function duplicateSelected() {
  const list = selList().filter((x) => x.kind !== 'spawn');
  if (!list.length) return;
  pushUndo();
  const made = [];
  for (const x of list) {
    const c = JSON.parse(JSON.stringify(selObj(x)));
    if (c.rect) { c.rect[0] = r2(c.rect[0] + 1); c.rect[1] = r2(c.rect[1] + 1); }
    if (c.at) { c.at[0] = r2(c.at[0] + (c.axis === 'z' ? 0 : (c.width ?? 1) + 0.5)); c.at[1] = r2(c.at[1] + (c.axis === 'z' ? (c.width ?? 1) + 0.5 : 0)); }
    if (c.id) c.id = uid(c.number ? `lokaal_${c.number}` : c.id);
    if (c.number && /^\d+$/.test(c.number)) { c.number = String(+c.number + 1).padStart(c.number.length, '0'); c.id = uid(`lokaal_${c.number}`); if (c.name && /^Lokaal /.test(c.name)) c.name = `Lokaal ${c.number}`; }
    const col = collection(x.kind);
    col.push(c);
    if ((x.kind === 'door' || x.kind === 'window') && list.length === 1) snapToWall(c, { x: c.at[0], z: c.at[1] });
    made.push({ kind: x.kind, i: col.length - 1 });
  }
  state.sel = made[0]; state.extra = made.slice(1);
  renderAll(); scheduleSave();
}

// Nieuwe verdieping bovenop, met dezelfde ruimtes, deuren, ramen en lampen als deze.
// Sleutels, docenten en het startpunt gaan niet mee: die horen op één plek.
function copyLevel() {
  pushUndo();
  const src = level();
  const top = levelsSorted().pop().l;
  const idx = (top.index ?? 0) + 1;
  const l = JSON.parse(JSON.stringify(src));
  l.id = uid(`${src.id}_kopie`);
  l.index = idx;
  l.name = `${src.name || src.id} (kopie)`;
  l.elevation = r2((top.elevation ?? 0) + (top.height ?? 4) + 0.3);
  const fresh = (e) => { if (e.id) e.id = uid(`${e.id}_${l.id}`); };
  state.data.levels.push(l);
  l.rooms.forEach(fresh); l.doors.forEach(fresh);
  l.markers = l.markers.filter((m) => !['sleutel', 'docent'].includes(m.type));
  l.markers.forEach(fresh);
  for (const w of l.windows) delete w.id;
  for (const li of l.lights) { delete li.id; if (li.at.length > 2) li.at[2] = r2(Math.min(li.at[2], (l.height ?? 4) - 0.1)); }
  state.levelIdx = state.data.levels.length - 1;
  state.sel = null; state.extra = [];
  renderAll(); scheduleSave();
  setStatus('', 'Verdieping gekopieerd');
}

// ------------------------------------------------------------------ slepen, schuiven, zoomen

function toWorld(cx, cy) {
  const r = svg.getBoundingClientRect();
  return { x: (cx - r.left - state.view.x) / state.view.s, z: (cy - r.top - state.view.y) / state.view.s };
}

let drag = null;
let spaceDown = false;

svg.addEventListener('pointerdown', (e) => {
  if (!state.data) return;
  const p = toWorld(e.clientX, e.clientY);
  const t = e.target;
  svg.setPointerCapture(e.pointerId);

  if (state.calib) {
    state.calib.pts.push([p.x, p.z]);
    if (state.calib.pts.length >= 2) { svg.classList.remove('calibrating'); renderInspector(); setTimeout(() => $('inspector').querySelector('[data-path="calib.dist"]')?.focus(), 0); }
    render();
    return;
  }
  if (e.button === 1 || spaceDown) { drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: state.view.x, vy: state.view.y }; svg.classList.add('panning'); return; }

  if (state.moveUnderlay && t.dataset.underlay) {
    const ul = state.data.editor.underlays[level().id];
    drag = { mode: 'underlay', start: p, orig: { x: ul.x, z: ul.z }, pushed: false };
    return;
  }
  if (t.dataset.handle) {
    const s = selected();
    drag = { mode: 'resize', handle: t.dataset.handle, start: p, orig: JSON.parse(JSON.stringify(s)), pushed: false };
    return;
  }
  if (t.dataset.sel) {
    const [kind, i] = t.dataset.sel.split(':');
    if (e.shiftKey) { toggleExtra(kind, +i); render(); renderInspector(); return; }
    // klik op iets dat al bij een groep hoort: de hele groep slepen
    if (!isSel(kind, +i)) select(kind, +i);
    else if (state.extra.length) { const j = state.extra.findIndex((x) => x.kind === kind && x.i === +i); if (j >= 0) { state.extra.splice(j, 1, state.sel); state.sel = { kind, i: +i }; } }
    const s = selected();
    drag = { mode: 'move', start: p, orig: JSON.parse(JSON.stringify(s)), group: state.extra.map((x) => ({ x, o: JSON.parse(JSON.stringify(selObj(x))) })), pushed: false };
    render(); renderInspector();
    return;
  }
  // Shift op leeg vel: rechthoek trekken om meer te kiezen
  if (e.shiftKey) { drag = { mode: 'box', start: p, now: p }; return; }
  // leeg vel: deselecteren en schuiven
  if (state.sel) { state.sel = null; state.extra = []; render(); renderInspector(); }
  drag = { mode: 'pan', sx: e.clientX, sy: e.clientY, vx: state.view.x, vy: state.view.y };
  svg.classList.add('panning');
});

svg.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (drag.mode === 'pan') {
    state.view.x = drag.vx + (e.clientX - drag.sx);
    state.view.y = drag.vy + (e.clientY - drag.sy);
    applyView();
    return;
  }
  const p = toWorld(e.clientX, e.clientY);
  if (drag.mode === 'box') { drag.now = p; render(); return; }
  const dx = p.x - drag.start.x, dz = p.z - drag.start.z;
  if (!drag.pushed) {
    if (Math.hypot(dx, dz) * state.view.s < 3) return;
    pushUndo(); drag.pushed = true;
  }
  const fine = e.shiftKey;
  if (drag.mode === 'underlay') {
    const ul = state.data.editor.underlays[level().id];
    ul.x = r2(drag.orig.x + dx); ul.z = r2(drag.orig.z + dz);
    render(); return;
  }
  const s = selected();
  const o = drag.orig;
  const k = state.sel.kind;
  if (drag.mode === 'move' && drag.group.length) {
    // groep: iedereen schuift even ver als het eerste onderdeel, op het raster
    const base = o.rect ? [o.rect[0], o.rect[1]] : [o.at[0], o.at[1]];
    const mx = r2(snap(base[0] + dx, fine) - base[0]), mz = r2(snap(base[1] + dz, fine) - base[1]);
    for (const { x, o: go } of [{ x: state.sel, o }, ...drag.group]) {
      const it = selObj(x);
      if (go.rect) { it.rect[0] = r2(go.rect[0] + mx); it.rect[1] = r2(go.rect[1] + mz); }
      else if (go.at) { it.at[0] = r2(go.at[0] + mx); it.at[1] = r2(go.at[1] + mz); }
    }
  } else if (drag.mode === 'move') {
    if (s.rect) {
      s.rect[0] = r2(snap(o.rect[0] + dx, fine));
      s.rect[1] = r2(snap(o.rect[1] + dz, fine));
    } else if (k === 'door' || k === 'window') {
      snapToWall(s, { x: o.at[0] + dx, z: o.at[1] + dz });
    } else {
      s.at[0] = r2(snap(o.at[0] + dx, fine));
      s.at[1] = r2(snap(o.at[1] + dz, fine));
    }
  } else if (drag.mode === 'resize') {
    if (s.rect) {
      let [x, z, w, d] = o.rect;
      let x2 = x + w, z2 = z + d;
      const h = drag.handle;
      if (h.includes('w')) x = snap(x + dx, fine);
      if (h.includes('e')) x2 = snap(x2 + dx, fine);
      if (h.includes('n')) z = snap(z + dz, fine);
      if (h.includes('s')) z2 = snap(z2 + dz, fine);
      if (x2 - x < 0.5) { if (h.includes('w')) x = x2 - 0.5; else x2 = x + 0.5; }
      if (z2 - z < 0.5) { if (h.includes('n')) z = z2 - 0.5; else z2 = z + 0.5; }
      s.rect = [r2(x), r2(z), r2(x2 - x), r2(z2 - z)];
    } else {
      // breedte van deur of raam, het andere uiteinde blijft staan
      const ax = (o.axis ?? 'x') === 'x';
      const along0 = ax ? o.at[0] : o.at[1];
      const w0 = o.width ?? 1;
      const fixed = drag.handle === 'a' ? along0 + w0 / 2 : along0 - w0 / 2;
      const moving = snap((drag.handle === 'a' ? along0 - w0 / 2 : along0 + w0 / 2) + (ax ? dx : dz), true);
      const w = Math.max(0.6, Math.abs(fixed - moving));
      const mid = (fixed + (drag.handle === 'a' ? fixed - w : fixed + w)) / 2;
      s.width = r2(w);
      if (ax) s.at[0] = r2(mid); else s.at[1] = r2(mid);
    }
  }
  render();
});

function endDrag() {
  if (!drag) return;
  svg.classList.remove('panning');
  if (drag.mode === 'box') {
    const a = drag.start, b = drag.now;
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), z0 = Math.min(a.z, b.z), z1 = Math.max(a.z, b.z);
    const inside = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
    const l = level();
    const hit = [];
    l.rooms.forEach((r, i) => { if (inside(r.rect[0], r.rect[1]) && inside(r.rect[0] + r.rect[2], r.rect[1] + r.rect[3])) hit.push({ kind: 'room', i }); });
    for (const [kind, list] of [['door', l.doors], ['window', l.windows], ['light', l.lights], ['marker', l.markers]]) {
      list.forEach((it, i) => { if (inside(it.at[0], it.at[1])) hit.push({ kind, i }); });
    }
    for (const h of hit) if (!isSel(h.kind, h.i)) { if (!state.sel) state.sel = h; else state.extra.push(h); }
    drag = null;
    renderAll();
    return;
  }
  if (drag.pushed) { scheduleSave(); renderInspector(); }
  drag = null;
}
svg.addEventListener('pointerup', endDrag);
svg.addEventListener('pointercancel', endDrag);

svg.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = svg.getBoundingClientRect();
  const mx = e.clientX - r.left, my = e.clientY - r.top;
  zoomAt(mx, my, Math.exp(-e.deltaY * 0.0015));
}, { passive: false });

function zoomAt(mx, my, f) {
  const v = state.view;
  const ns = Math.min(200, Math.max(4, v.s * f));
  const wx = (mx - v.x) / v.s, wz = (my - v.y) / v.s;
  v.s = ns;
  v.x = mx - wx * ns;
  v.y = my - wz * ns;
  render();
}

function fit() {
  const l = level();
  const boxes = [...l.rooms.map((r) => r.rect), ...stairsOnLevel(l.id).map(({ s }) => s.rect)];
  const r = svg.getBoundingClientRect();
  if (!boxes.length) { state.view = { x: 60, y: 60, s: 28 }; render(); return; }
  const minX = Math.min(...boxes.map((b) => b[0])), minZ = Math.min(...boxes.map((b) => b[1]));
  const maxX = Math.max(...boxes.map((b) => b[0] + b[2])), maxZ = Math.max(...boxes.map((b) => b[1] + b[3]));
  const s = Math.min((r.width - 120) / (maxX - minX || 1), (r.height - 140) / (maxZ - minZ || 1), 80);
  state.view = { s, x: r.width / 2 - (minX + maxX) / 2 * s, y: r.height / 2 - (minZ + maxZ) / 2 * s - 10 };
  render();
}

// ------------------------------------------------------------------ toetsenbord

window.addEventListener('keydown', (e) => {
  if (e.target.closest('input, textarea')) return;
  if (e.code === 'Space') { spaceDown = true; e.preventDefault(); return; }
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
  if (e.key === 'Escape') { state.extra = []; state.sel = null; state.calib = null; state.moveUnderlay = false; svg.classList.remove('calibrating'); renderAll(); return; }
  if (e.key === '0') { fit(); return; }
  if (ctrl && e.key.toLowerCase() === 'f') { e.preventDefault(); $('search').focus(); $('search').select(); return; }
  if (!ctrl && e.key.toLowerCase() === 'g') { toggleSnap(); return; }
  if (!ctrl && e.key.toLowerCase() === 'm') { toggleDims(); return; }
  const s = selected();
  if (!s) return;
  if (e.key.toLowerCase() === 'r') {
    pushUndo();
    const k = state.sel.kind;
    if (s.rect) { const [x, z, w, d] = s.rect; const cx = x + w / 2, cz = z + d / 2; s.rect = [r2(snap(cx - d / 2)), r2(snap(cz - w / 2)), d, w]; }
    else if (k === 'door' || k === 'window') { s.axis = (s.axis ?? 'x') === 'x' ? 'z' : 'x'; snapToWall(s, { x: s.at[0], z: s.at[1] }); }
    else if (k === 'spawn') { s.yaw = (((s.yaw ?? 0) - 90 + 540) % 360) - 180; }
    else if (k === 'marker' && s.type === 'verstopplek') { s.yaw = (((s.yaw ?? 0) + 90 + 540) % 360) - 180; }
    else if (k === 'stair' && s.ridge_axis) { /* niets */ }
    render(); renderInspector(); scheduleSave();
    return;
  }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key]) {
    e.preventDefault();
    pushUndo();
    const step = e.shiftKey ? 1 : SNAP;
    const [ax, az] = arrows[e.key];
    for (const x of selList()) {
      const it = selObj(x);
      if (!it) continue;
      if (it.rect) { it.rect[0] = r2(it.rect[0] + ax * step); it.rect[1] = r2(it.rect[1] + az * step); }
      else if (it.at) { it.at[0] = r2(it.at[0] + ax * step); it.at[1] = r2(it.at[1] + az * step); }
    }
    render(); renderInspector(); scheduleSave();
  }
});
window.addEventListener('keyup', (e) => { if (e.code === 'Space') spaceDown = false; });

// ------------------------------------------------------------------ onderlegger

$('btn-underlay').onclick = () => $('file-underlay').click();
$('file-underlay').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  setStatus('saving', 'Onderlegger laden');
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const max = 2400;
  const f = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * f); c.height = Math.round(img.height * f);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.88));
  const l = level();
  const r = await fetch(`/api/underlay/${encodeURIComponent(l.id)}`, { method: 'PUT', body: blob });
  const { file: name } = await r.json();
  pushUndo();
  const old = state.data.editor.underlays[l.id];
  const view = svg.getBoundingClientRect();
  const tl = toWorld(view.left + 40, view.top + 40);
  state.data.editor.underlays[l.id] = { file: name, x: old?.x ?? r2(tl.x), z: old?.z ?? r2(tl.z), width: old?.width ?? r2((view.width - 80) / state.view.s), opacity: old?.opacity ?? 0.5, v: Date.now() };
  state.sel = null;
  renderAll();
  scheduleSave();
});

// ------------------------------------------------------------------ knoppen bovenin

$('btn-undo').onclick = undo;
$('btn-redo').onclick = redo;
$('btn-fit').onclick = fit;
$('btn-zoom-in').onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1.25); };
$('btn-zoom-out').onclick = () => { const r = svg.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 0.8); };
function toggleSnap() { state.snapOn = !state.snapOn; $('btn-snap').classList.toggle('on', state.snapOn); setStatus('', state.snapOn ? 'Raster aan' : 'Raster uit'); }
function toggleDims() { state.dims = !state.dims; $('btn-dims').classList.toggle('on', state.dims); render(); }
$('btn-snap').onclick = toggleSnap;
$('btn-dims').onclick = toggleDims;

// Zoeken op lokaalnummer of naam, over alle verdiepingen. Enter springt naar het volgende resultaat.
let searchHits = [], searchAt = 0;
function findRooms(q) {
  q = q.trim().toLowerCase();
  if (!q) return [];
  const out = [];
  state.data.levels.forEach((l, li) => l.rooms.forEach((r, ri) => {
    const num = String(r.number ?? '').toLowerCase(), name = String(r.name ?? '').toLowerCase(), id = String(r.id ?? '').toLowerCase();
    const score = num === q ? 0 : num.startsWith(q) ? 1 : name.includes(q) ? 2 : id.includes(q) ? 3 : -1;
    if (score >= 0) out.push({ li, ri, score });
  }));
  return out.sort((a, b) => a.score - b.score);
}
function showHit(h) {
  state.levelIdx = h.li;
  select('room', h.ri);
  const [x, z, w, d] = level().rooms[h.ri].rect;
  const r = svg.getBoundingClientRect();
  const sc = Math.min(60, Math.max(state.view.s, 14));
  state.view = { s: sc, x: r.width / 2 - (x + w / 2) * sc, y: r.height / 2 - (z + d / 2) * sc };
  renderAll();
}
$('search').addEventListener('input', () => {
  searchHits = findRooms($('search').value);
  searchAt = 0;
  if (searchHits.length) showHit(searchHits[0]);
  else if ($('search').value.trim()) setStatus('', 'Niets gevonden');
});
$('search').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter' && searchHits.length) { searchAt = (searchAt + 1) % searchHits.length; showHit(searchHits[searchAt]); setStatus('', `${searchAt + 1} van ${searchHits.length}`); }
  if (e.key === 'Escape') { $('search').value = ''; $('search').blur(); }
});
$('btn-ghost').onclick = () => { state.ghost = !state.ghost; $('btn-ghost').classList.toggle('on', state.ghost); render(); };
window.addEventListener('resize', render);

(async function start() {
  await loadIcons();
  renderPalette();
  $('btn-ghost').classList.toggle('on', state.ghost);
  $('btn-snap').classList.toggle('on', state.snapOn);
  if (await load()) {
    renderAll();
    fit();
    setStatus('', 'Opgeslagen');
  }
})();
