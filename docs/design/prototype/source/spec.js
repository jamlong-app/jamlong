const TIMES = 'Use any unit: 90 s, 1.5 min or 1 h.', SPREAD = 'How much each one differs from the average. "Often short" means mostly quick, with a few long ones.', ROUTE = 'Which link an order takes when there are several.';
const NAMED = [['name', 'Name', 'text', 'Shown on the label. F2 renames on the floor.'], ['notes', 'Notes', 'note', 'For you and your team. It never changes the results.']];
const PROP = (kind) => ['Property', '', [...NAMED, ['w', 'Width', 'size', 'Left to right, with its waiting areas. Dragging a corner works too. Empty means standard.', WIDE[kind] / 2], ['l', 'Length', 'size', 'Front to back. Dragging a corner works too. Empty means standard.', 2], ['h', 'Height', 'size', 'Seen in 3D only. Empty means standard.', 0.1], ['x', 'Across', 'place', 'Metres from the left. Dragging or the arrow keys work too.'], ['y', 'Down', 'place', 'Metres from the top.']]];
const TINT = ['color', 'Colour', 'color', 'Colours the tile, or the main parts of a 3D model.'], NOTED = ['tag', 'Show notes', 'check', 'Puts the notes on the floor next to it.'], SEE = 'How many orders to draw. The rest show as a number, such as +12. It never changes the results.';
const LOOK = (kind) => { const [zi, , zo] = zones(kind); return ['Visualization', '', [['model', 'Model', 'model', 'What it looks like on the floor.'], TINT, ...(zi || kind === 'queue' ? [['seeIn', kind === 'queue' ? 'Draw waiting' : 'Draw in IN', 'see', SEE]] : []), ...(zo ? [['seeOut', 'Draw in OUT', 'see', SEE]] : []), NOTED]]; };
// Where links end: one IN node and one OUT node per object, measured from the object's top-left corner.
const hasIn = (k) => !HUBS.includes(k) && !['source', 'enter'].includes(k), hasOut = (k) => !HUBS.includes(k) && !['sink', 'exit'].includes(k);
const NODES = (kind) => { const all = [...(hasIn(kind) ? [['ix', 'In, across', 'off', 'Where links arrive, in metres from the left edge of the object. Dragging the blue dot works too. Empty means standard.'], ['iy', 'In, down', 'off', 'Where links arrive, in metres from the back edge of the object.']] : []), ...(hasOut(kind) ? [['ox', 'Out, across', 'off', 'Where links leave, in metres from the left edge of the object. Dragging the green dot works too. Empty means standard.'], ['oy', 'Out, down', 'off', 'Where links leave, in metres from the back edge of the object.']] : [])]; return all.length ? [['Nodes', '', all]] : []; };
const LOOKS = { ix: '', iy: '', ox: '', oy: '', notes: '', w: '', l: '', h: '', color: '', seeIn: '', seeOut: '', tag: '' };
const FULL = ['cap', 'Max waiting', 'limit', 'When it is full, orders wait at the object before.'], WAIT = ['Incoming', 'in', [FULL]], FIRST = ['order', 'Goes first', 'order', 'Who goes next.'], OUT = ['Outgoing', 'out', [['route', 'Send to', 'route', ROUTE]]];
const S_ = (kind, groups, v) => ({ type: ABOUT[kind][0], about: ABOUT[kind][1], model: 'default', groups: [PROP(kind), ...groups, ...NODES(kind), LOOK(kind)], v: { ...LOOKS, ...v } });
const inert = (kind) => S_(kind, [OUT], { route: 'short' }), W_ = (fields) => ['Work', 'work', fields], set = (name, fields) => [name, 'work', fields];
const POOL = (help) => ['pool', 'From', 'ref', help, ['pool']];
const SPEC = {
  source: S_('source', [set('Arrivals', [['gap', 'One every', 'time', 'Average time between arrivals. ' + TIMES], ['spread', 'Variation', 'spread', SPREAD], ['batch', 'At a time', 'count', 'Orders in each arrival.'], ['rush', 'Rush share', 'percent', 'Rush orders are red. Objects can serve them first.'], ['first', 'Start after', 'time0', 'Time before the first arrival.'], ['stop', 'Stop after', 'limit', 'Total orders to create.']]), OUT], { gap: '5 min', spread: 'random', batch: '1', first: '0 min', stop: '', rush: '0%', route: 'short' }),
  sink: S_('sink', [], {}),
  queue: S_('queue', [['Waiting', 'in', [FULL, FIRST]], OUT], { cap: '', order: 'fifo', route: 'short' }),
  service: S_('service', [['Incoming', 'in', [FULL, FIRST]], W_([['work', 'Time each', 'time', 'Average time to work on one order. ' + TIMES], ['spread', 'Variation', 'spread', SPREAD], ['staff', 'Workers', 'count', 'Each worker handles one order at a time.'], ['setup', 'Setup', 'time0', 'Extra time before each order.']]), ['Outgoing', 'out', [['outCap', 'Max waiting', 'limit', 'When it is full, workers are blocked and the light turns red.'], ['route', 'Send to', 'route', ROUTE]]]], { cap: '', order: 'fifo', work: '4 min', spread: 'random', staff: '1', setup: '0 min', outCap: '3', route: 'short' }),
  delay: S_('delay', [['Incoming', 'in', [FULL, FIRST]], set('Delay', [['work', 'Time each', 'time', 'Average time an order stays. ' + TIMES], ['spread', 'Variation', 'spread', SPREAD], ['room', 'At once', 'limit', 'How many orders it can keep at the same time.']]), OUT], { cap: '', order: 'fifo', work: '10 min', spread: 'fixed', room: '', setup: '0 min', route: 'short' }),
  select: S_('select', [WAIT, set('Decision', [['rule', 'Choose by', 'rule', 'How each order picks its exit. The numbers on the links show which exit is which.'], ['share', 'Exit 1 share', 'percent', 'How many orders take exit 1. The rest share the other exits.']])], { cap: '', rule: 'rush', share: '50%' }),
  hold: S_('hold', [set('Hold', [['need', 'Release at', 'count', 'Orders wait until this many are here, then all of them go.']]), OUT], { need: '10', route: 'short' }),
  gate: S_('gate', [WAIT, set('Cycle', [['every', 'Opens every', 'time', 'Time from one opening to the next. ' + TIMES], ['open', 'Stays open', 'time', 'How long it stays open each time.']]), OUT], { cap: '', every: '60 min', open: '10 min', route: 'short' }),
  exit: S_('exit', [set('Jump', [['to', 'Goes to', 'ref', 'The Enter object where orders come out.', ['enter']]])], { to: '' }), enter: S_('enter', [OUT], { route: 'short' }),
  batch: S_('batch', [set('Load', [['need', 'Orders in one', 'count', 'Waits for this many orders, then packs them into one load.']]), OUT], { need: '4', route: 'short' }), unbatch: S_('unbatch', [WAIT, OUT], { cap: '', route: 'short' }),
  split: S_('split', [WAIT, set('Copies', [['copies', 'Copies', 'few', 'The order takes exit 1. Its copies take exit 2, or exit 1 if there is no other.']])], { cap: '', copies: '1' }),
  combine: S_('combine', [OUT], { route: 'short' }), match: S_('match', [], {}),
  assemble: S_('assemble', [set('Parts', [['need', 'From link 2', 'count', 'Parts needed from link 2 for each order from link 1.']]), W_([['work', 'Time each', 'time', 'Average time to build one. ' + TIMES], ['spread', 'Variation', 'spread', SPREAD], ['staff', 'Workers', 'count', 'Each worker builds one at a time.']]), ['Outgoing', 'out', [['outCap', 'Max waiting', 'limit', 'When it is full, workers are blocked.'], ['route', 'Send to', 'route', ROUTE]]]], { need: '1', work: '4 min', spread: 'random', staff: '1', setup: '0 min', outCap: '3', route: 'short' }),
  pickup: S_('pickup', [set('Pick up', [['need', 'Up to', 'count', 'Each order from link 1 takes up to this many waiting from link 2. It does not wait for more.']]), OUT], { need: '5', route: 'short' }), dropoff: S_('dropoff', [WAIT], { cap: '' }),
  pool: S_('pool', [set('Team', [['size', 'How many', 'count', 'Workers or machines in this pool. Seize takes them and Release returns them.']])], { size: '2' }),
  seize: S_('seize', [['Incoming', 'in', [FULL, FIRST]], set('Seize', [POOL('The pool to take from.'), ['need', 'How many', 'count', 'Each order waits until this many are free.']]), OUT], { cap: '', order: 'fifo', pool: '', need: '1', route: 'short' }), release: S_('release', [set('Release', [POOL('The pool to give back to.')]), OUT], { pool: '', route: 'short' }),
  send: inert('send'), attach: inert('attach'), detach: inert('detach'), prepare: inert('prepare'), finish: inert('finish'),
  downtime: S_('downtime', [set('Downtime', [['target', 'Stops', 'ref', 'The object that stops. Work already started is finished first.', ['service', 'assemble', 'delay']], ['every', 'Every', 'time', 'Time from one stop to the next. ' + TIMES], ['lasts', 'For', 'time', 'How long each stop lasts.']])], { target: '', every: '2 h', lasts: '15 min' }),
  schedule: S_('schedule', [set('Change', [['target', 'Changes', 'ref', 'The object whose number of workers changes.', ['service', 'assemble', 'pool']], ['from', 'From', 'clock', 'Time of day, between the start and stop time of the run.'], ['until', 'Until', 'clock', 'Time of day, between the start and stop time of the run.'], ['level', 'Workers', 'number', 'How many are on during this time. 0 is allowed.']])], { target: '', from: '12:00', until: '13:00', level: '1' }),
  measureStart: S_('measureStart', [OUT], { route: 'short' }), measureEnd: S_('measureEnd', [set('Timer', [['pair', 'Since', 'ref', 'The Start timer to measure from.', ['measureStart']]]), OUT], { pair: '', route: 'short' }),
  zoneStart: S_('zoneStart', [WAIT, set('Limit', [['need', 'Max inside', 'count', 'Orders wait here while this many are inside.']]), OUT], { cap: '', need: '3', route: 'short' }), zoneEnd: S_('zoneEnd', [set('Zone', [['pair', 'Ends', 'ref', 'The Zone start this belongs to.', ['zoneStart']]]), OUT], { pair: '', route: 'short' }),
  storage: S_('storage', [set('Storage', [['size', 'Slots', 'slots', 'One slot keeps one order.']])], { size: '20' }), store: S_('store', [WAIT, set('Store', [['pool', 'In', 'ref', 'The storage to use. Orders wait while it is full.', ['storage']]]), OUT], { cap: '', pool: '', route: 'short' }), retrieve: S_('retrieve', [set('Retrieve', [['pool', 'From', 'ref', 'The storage to take from.', ['storage']]]), OUT], { pool: '', route: 'short' }),
  link: { type: 'Link', groups: [['Property', '', [...NAMED, ['line', 'Line', 'line', 'Straight goes directly from start to end. Right angles follows aisles. Its length changes the travel time.']]], ['Turning points', '', []], ['Travel', 'work', [['mode', 'Distance', 'measure', 'The floor is to scale, so the length of the link is the distance. Choose Typed to override it.'], ['dist', 'Length', 'length', 'Use any unit: 20 m, 0.1 km or 60 ft.'], ['speed', 'Speed', 'speed', 'Walking is about 1.2 m/s.'], ['cap', 'Max moving', 'limit', 'Orders on the link at once, such as the number of trolleys.']]], ['Visualization', '', [['color', 'Colour', 'color', 'Colours the line, or the edges of a painted lane.'], ['width', 'Lane width', 'wide', 'Empty draws a thin line. Give a width, such as 1.5 m, to paint a lane. It never changes the results.'], NOTED]]], v: { name: '', notes: '', line: 'straight', turns: [], width: '', color: '', tag: '', mode: 'drawn', dist: '20 m', speed: '1.2 m/s', cap: '' } }
};
const SAY = { random: 'often short', wide: 'within 50%', narrow: 'within 20%', fixed: 'no variation', fifo: 'first come', rush: 'rush first', lifo: 'newest first', prio: 'highest priority first', straight: 'straight', grid: 'right angles', curve: 'curved', short: 'shortest queue', turns: 'take turns', space: 'first with space', chance: 'by chance', drawn: 'from the floor', typed: 'typed' };
const PICKS = ['spread', 'order', 'route', 'measure', 'rule', 'line'];
// Minutes after the start, for a time of day within the run.
const clock = (s) => { let t = ofDay(s) - OPEN; if (t < 0) t += 1440; return t <= DAY + 1e-9 ? Math.min(t, DAY) : NaN; };
const hidden = (x, f) => (f === 'dist' && x.v.mode !== 'typed') || (f === 'share' && x.v.rule !== 'chance');
const unit = (s, table) => { const m = /^\s*(\d+\.?\d*|\.\d+)\s*([a-z/]+)\s*$/i.exec(s); return m && table[m[2].toLowerCase()] ? +m[1] * table[m[2].toLowerCase()] : NaN; };
const mins = (s) => unit(s, { s: 1 / 60, sec: 1 / 60, min: 1, h: 60 }), metres = (s) => unit(s, { m: 1, cm: 0.01, km: 1000, ft: 0.3048 }), perMin = (s) => unit(s, { 'm/s': 60, 'km/h': 1000 / 60, 'm/min': 1 });
const limit = (s) => s.trim() ? +s : Infinity, bare = (x) => /^\s*[\d.]+\s*$/.test(x), UNITS = { time: 'min', time0: 'min', length: 'm', speed: 'm/s' };
const size = (s) => (bare(s || '') ? +s : metres(s || ''));
const METRES = /^\s*-?\d+(\.\d+)?( ?m)?\s*$/;
function fieldError(type, x, low) {
  if (type === 'size' && (x || '').trim() && !(size(x) >= low && size(x) <= 100)) return 'Enter ' + low + ' to 100 m.';
  if (type === 'see' && (x || '').trim() && !(/^\s*\d+\s*$/.test(x) && +x <= 99)) return 'Enter 0 to 99, or leave empty.';
  if (type === 'off' && (x || '').trim() && !(METRES.test(x) && Math.abs(parseFloat(x)) <= 100)) return 'Enter metres, such as 1.5, or leave empty.';
  if (type === 'wide' && (x || '').trim() && !(size(x) >= 0 && size(x) <= 10)) return 'Enter 0 to 10 m, or leave empty.';
  if (UNITS[type] && bare(x)) return 'Add a unit, such as ' + x.trim() + ' ' + UNITS[type] + '.';
  if (type === 'time' && !(mins(x) >= 0.05)) return 'Enter at least 3 s.';
  if (type === 'time0' && !(mins(x) >= 0)) return 'Enter a time, such as 0 min.';
  if (type === 'length' && !(metres(x) >= 0)) return 'Enter a length, such as 20 m.';
  if (type === 'speed' && !(perMin(x) > 0)) return 'Enter a speed, such as 1.2 m/s.';
  if (type === 'count' && !(/^\s*\d+\s*$/.test(x) && +x >= 1 && +x <= 50)) return 'Enter 1 to 50.';
  if (type === 'limit' && x.trim() && !(/^\s*\d+\s*$/.test(x) && +x >= 1)) return 'Enter 1 or more, or leave empty.';
  if (type === 'percent' && !(/^\s*\d+(\.\d+)?\s*%?\s*$/.test(x) && parseFloat(x) <= 100)) return 'Enter 0% to 100%.';
  if (type === 'few' && !/^\s*[1-5]\s*$/.test(x)) return 'Enter 1 to 5.';
  if (type === 'clock' && !(clock(x) >= 0)) return 'Enter a time from ' + stamp(0, 1) + ' to ' + stamp(DAY, 1) + '.';
  if (type === 'number' && !(/^\s*\d+\s*$/.test(x) && +x <= 50)) return 'Enter 0 to 50.';
  if (type === 'slots' && !(/^\s*\d+\s*$/.test(x) && +x >= 1 && +x <= 999)) return 'Enter 1 to 999.';
  if (type === 'place' && !METRES.test(x)) return 'Enter metres, such as 12.';
  return '';
}
// Size of an object in metres, and how far it is stretched from the standard size.
const tall = (n) => (n.v.model === 'mesh' && n.v.mesh ? n.v.mesh.h : MODELS[n.v.model] ? Math.max(...MODELS[n.v.model][2].map((b) => b[2] + b[5])) : THICK);
const geo = (n, plain) => { const base = WIDE[n.kind], [zi, mw, zo] = zones(n.kind), fit = (v, low, std) => { const x = size(v); return x >= low && x <= 100 ? x : std; }, w = fit(n.v.w, base / 2, base), l = fit(n.v.l, 2, D), std = tall(n), h = fit(n.v.h, 0.1, std), sx = w / base; return { w, l, h, sx, sy: l / D, sz: plain && n.v.model !== 'default' ? 1 : h / std, zi: zi * sx, mw: mw * sx, zo: zo * sx }; };
const places = (doc) => Object.fromEntries(doc.nodes.map((n) => { const q = geo(n), x = parseFloat(n.v.x) || 0, y = parseFloat(n.v.y) || 0, at = (f, std) => (METRES.test(n.v[f] || '') ? parseFloat(n.v[f]) : std); return [n.id, { x, y, w: q.w, d: q.l, in: { x: x + at('ix', 0), y: y + at('iy', q.l / 2) }, out: { x: x + at('ox', q.w), y: y + at('oy', q.l / 2) } }]; }));
// The fixed points of a link: the OUT node, its turning points, the IN node.
const stops_ = (l, pos) => [pos[l.from].out, ...(l.v.turns || []).map((q) => ({ x: parseFloat(q.x) || 0, y: parseFloat(q.y) || 0 })), pos[l.to].in];
// The line itself, as a list of points joined by straight pieces. A curve has a fixed number of pieces.
const lane = (l, pos) => {
  const P = stops_(l, pos), a = P[0], b = P[P.length - 1], A = pos[l.from], B = pos[l.to], same = (p, q) => Math.abs(p.x - q.x) < 0.05 && Math.abs(p.y - q.y) < 0.05;
  if (l.v.line === 'curve') {
    const flat = (p, q) => ({ x: 1.5 * Math.max(2, Math.abs(q.x - p.x)), y: 0 }), last = P.length - 2, m = P.map((p, i) => (i === 0 ? flat(p, P[1]) : i > last ? flat(P[last], p) : { x: (P[i + 1].x - P[i - 1].x) / 2, y: (P[i + 1].y - P[i - 1].y) / 2 }));
    return [a, ...P.slice(1).flatMap((q, i) => { const p = P[i]; return Array.from({ length: 24 }, (_, k) => { const t = (k + 1) / 24, u = 1 - t, f = [(1 + 2 * t) * u * u, t * u * u, t * t * (3 - 2 * t), -t * t * u]; return { x: f[0] * p.x + f[1] * m[i].x + f[2] * q.x + f[3] * m[i + 1].x, y: f[0] * p.y + f[1] * m[i].y + f[2] * q.y + f[3] * m[i + 1].y }; }); })];
  }
  if (l.v.line !== 'grid') return P;
  if (P.length > 2) return P.reduce((out, q, i) => { if (!i) return [q]; const p = P[i - 1], e = i === P.length - 1 ? { x: p.x, y: q.y } : { x: q.x, y: p.y }; if (!same(e, p) && !same(e, q)) out.push(e); out.push(q); return out; }, []);
  if (b.x - a.x >= 1) { const m = (a.x + b.x) / 2; return Math.abs(a.y - b.y) < 0.05 ? [a, b] : [a, { x: m, y: a.y }, { x: m, y: b.y }, b]; }
  const y = Math.abs(a.y - b.y) >= 6 ? (a.y + b.y) / 2 : Math.max(A.y + A.d, B.y + B.d) + 3; return [a, { x: a.x + 1.3, y: a.y }, { x: a.x + 1.3, y }, { x: b.x - 1.3, y }, { x: b.x - 1.3, y: b.y }, b];
};
// The line cut at its turning points: one piece between each two fixed points.
const parts = (l, pos) => { const P = stops_(l, pos), line = lane(l, pos); let from = 0; return P.slice(1).map((q, i) => { let to = line.length - 1; if (i < P.length - 2) for (to = from + 1; to < line.length - 1; to++) if (Math.hypot(line[to].x - q.x, line[to].y - q.y) < 1e-6) break; const piece = line.slice(from, to + 1); from = to; return piece; }); };
// Which part of the link is closest to a point: the place in the list for a new turning point.
const partAt = (l, pos, p) => { let best = 0, far = Infinity; stops_(l, pos).forEach((b, i, P) => { if (!i) return; const a = P[i - 1], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L / L)), d = Math.hypot(p.x - a.x - t * (b.x - a.x), p.y - a.y - t * (b.y - a.y)); if (d < far) { far = d; best = i - 1; } }); return best; };
const long = (p) => p.reduce((n, q, i) => n + (i ? Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);
const along = (p, f) => { let left = Math.max(0, Math.min(1, f)) * long(p); for (let i = 1; i < p.length; i++) { const d = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y); if (left <= d || i === p.length - 1) { const k = d ? Math.min(1, left / d) : 0; return { x: p[i - 1].x + (p[i].x - p[i - 1].x) * k, y: p[i - 1].y + (p[i].y - p[i - 1].y) * k, a: Math.atan2(p[i].y - p[i - 1].y, p[i].x - p[i - 1].x) }; } left -= d; } return { ...p[0], a: 0 }; };
const span = (l, pos) => (l.v.mode === 'typed' ? metres(l.v.dist) : Math.round(long(lane(l, pos)) * 10) / 10);
const seed = (s) => { let h = 2166136261; for (const c of s + ':42') h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h; };
const rng = (a) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const draw = (r, mean, how) => { const u = r(); return how === 'fixed' ? mean : how === 'wide' ? mean * (0.5 + u) : how === 'narrow' ? mean * (0.8 + 0.4 * u) : -mean * Math.log(1 - u); };
