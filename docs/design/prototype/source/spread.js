// How values vary. A setting holds a function, such as lognormal(5 min, 2.5 min), and that text is all that is stored.
// "Variation" and the settings below it only read and rewrite the text. The numbers are a stand-in for the samplers of sim-core.
const AVG = ['Mean', 'time', 'The average of all values.'], SD = ['Standard deviation', 'time', 'About two of three values are within this much of the mean.'], LO = ['Minimum', 'time0', 'Nothing is below this.'], HI = ['Maximum', 'time0', 'Nothing is above this.'];
// Name, name in statistics, when to use it, function, its settings.
const VARIES = {
  fixed: ['Constant', 'One value', 'Always the same.', '', []],
  random: ['Exponential', 'Often short', 'Mostly quick, with a few long ones. Right for time between arrivals when people come on their own.', 'exponential', [AVG]],
  even: ['Uniform', 'Between two', 'Everything between the two is equally likely. Good when only the limits are known.', 'uniform', [LO, HI]],
  near: ['Triangular', 'Mostly near one', 'Between two limits, and mostly near the mode. Good for an estimate from someone who does the work.', 'triangular', [LO, ['Mode', 'time0', 'The value that comes up most often.'], HI]],
  bell: ['Normal', 'Bell shape', 'As often above the mean as below it. Good for machines and practised work.', 'normal', [AVG, SD]],
  tail: ['Lognormal', 'Long tail', 'Close to the mean, but now and then one takes far longer. Fits most work done by people.', 'lognormal', [AVG, SD]],
  own: ['Empirical', 'From a list', 'Only the values in your list come up, each as often as you say.', 'values', []],
  steps: ['Erlang', 'Several phases', 'The sum of several exponential phases, one after the other. More phases vary less.', 'erlang', [AVG, ['Phases', 'count', 'How many phases follow each other. With 1 it is the same as exponential.']]],
  flex: ['Gamma', 'Adjustable', 'Goes from exponential to nearly normal, depending on the standard deviation.', 'gamma', [AVG, SD]],
  wear: ['Weibull', 'Until it fails', 'For the time until something fails. The shape says whether old parts fail more often than new ones.', 'weibull', [AVG, ['Shape', 'shape', '1: the failure rate is constant. Above 1: it grows with age. Below 1: it falls with age.']]],
  whole: ['Uniform, whole', 'Between two', 'Every whole number between the two is equally likely.', 'math.random', [['Minimum', 'number', 'Nothing is below this.'], ['Maximum', 'number', 'Nothing is above this.']]],
  pois: ['Poisson', 'Random count', 'Whole numbers around the mean, as when many arrivals happen on their own.', 'poisson', [['Mean', 'mean', 'The average of all numbers.']]],
  calc: ['Formula', '', 'Worked out from the function that you typed.', '', []],
  table: ['From a table', 'Comes later', 'Takes the values from a table of the model, so that many objects can share the same measured times. Not available yet.', '', []],
};
const TIME_KINDS = [['Often used', ['fixed', 'random', 'even', 'near', 'bell', 'tail', 'own', 'table']], ['Special cases', ['steps', 'flex', 'wear']]], COUNT_KINDS = [['', ['fixed', 'whole', 'pois', 'own', 'table']]];
const KIND_OF = Object.fromEntries(Object.entries(VARIES).filter(([, q]) => q[3]).map(([k, q]) => [q[3], k]));
// The function around the whole text, with its values as they were typed.
function shapeIn(text) {
  const m = /^\s*([a-z][\w.]*)\s*\(([\s\S]*?)\)?\s*$/i.exec(text || ''); if (!m || !KIND_OF[m[1]]) return null;
  const args = ['']; let deep = 0; for (const c of m[2]) { if (c === '(') deep++; if (c === ')' && --deep < 0) return null; if (c === ',' && !deep) args.push(''); else args[args.length - 1] += c; }
  return deep ? null : { how: KIND_OF[m[1]], args: args.map((a) => a.trim()) };
}
const kindIn = (text) => { const q = shapeIn(text); return q ? q.how : /[a-z][\w.]*\s*\(/i.test(text || '') && !steady(text) ? 'calc' : 'fixed'; }, steady = (text) => { const q = readFn(text); return !q.err && !q.rnd; };
const written = (how, args) => VARIES[how][3] + '(' + args.join(', ') + ')';
// Reads a formula. d is 1 for a time (in minutes) and 0 for a number, f gives a value, rnd says whether it varies.
const WORDS = { min: 1, max: 1, floor: 1, ceil: 1, round: 1, abs: 1, sqrt: 0, exp: 0, log: 0 }, READ = new Map();
function readFn(text) {
  if (READ.has(text)) return READ.get(text); if (READ.size > 400) READ.clear();
  const T = [], re = /\s*(?:(\d+\.?\d*|\.\d+)(?:\s*(seconds?|sec|s|minutes?|min|hours?|h)(?![\w(]))?|([a-z_][\w.]*)|([-+*/(),]))/iy; let out;
  const no = (m) => { throw { say: m }; };
  try {
    const src = text || ''; let at = 0; if (!src.trim()) no('Enter a time, such as 5 min.');
    while (src.slice(at).trim()) { re.lastIndex = at; const m = re.exec(src); if (!m) no('“' + src.slice(at).trim()[0] + '” does not fit here.'); at = re.lastIndex; T.push(m[1] ? { n: m[2] ? +m[1] * { s: 1 / 60, m: 1, h: 60 }[m[2][0].toLowerCase()] : +m[1], d: m[2] ? 1 : 0 } : m[3] ? { w: m[3] } : { o: m[4] }); }
    let i = 0; const is = (o) => T[i] && T[i].o === o, eat = (o) => is(o) && ++i;
    const con = (n, d) => ({ d, f: () => n }), join = (a, b, d, f) => ({ d, rnd: a.rnd || b.rnd, f: (r) => { const x = a.f(r); return f(x, b.f(r)); } });
    const sum = () => { let a = prod(); while (is('+') || is('-')) { const o = T[i++].o, b = prod(); if (a.d !== b.d) no('A time and a number cannot be added. Give both a unit.'); a = join(a, b, a.d, o === '+' ? (x, y) => x + y : (x, y) => x - y); } return a; };
    const prod = () => { let a = one(); while (is('*') || is('/')) { const o = T[i++].o, b = one(), d = o === '*' ? a.d + b.d : a.d - b.d; if (d !== 0 && d !== 1) no(o === '*' ? 'Two times cannot be multiplied.' : 'A number cannot be divided by a time.'); a = join(a, b, d, o === '*' ? (x, y) => x * y : (x, y) => x / y); } return a; };
    const one = () => {
      if (eat('-')) { const a = one(); return { ...a, f: (r) => -a.f(r) }; }
      if (eat('(')) { const a = sum(); if (!eat(')')) no('Add a closing bracket.'); return a; }
      const t = T[i]; if (!t || t.o) no(t ? 'Something is missing before “' + t.o + '”.' : 'Something is missing at the end.'); i++;
      if (t.n !== undefined) return con(t.n, t.d);
      if (!is('(')) no(t.w.startsWith('entity') ? 'Attributes of the entity work in the studio, not in this prototype.' : '“' + t.w + '” is not known here.');
      i++; const a = []; if (!is(')')) do a.push(sum()); while (eat(',')); if (!eat(')')) no('Add a closing bracket.');
      return call(t.w, a);
    };
    const call = (w, a) => {
      const how = KIND_OF[w], bare_ = w.replace('math.', '');
      if (['seconds', 'minutes', 'hours'].includes(w)) { if (a.length !== 1 || a[0].d) no(w + ' needs one number.'); const k = { s: 1 / 60, m: 1, h: 60 }[w[0]]; return { ...a[0], d: 1, f: (r) => a[0].f(r) * k }; }
      if (how) {
        const P = VARIES[how][4]; if (w === 'math.random' && !a.length) return { d: 0, rnd: true, f: (r) => r() };
        if (how === 'whole' && a.length === 1) a.unshift(con(1, 0));
        if (how === 'own' ? !a.length || a.length % 2 : a.length !== P.length) no(w + ' needs ' + (how === 'own' ? 'pairs: a value and its share.' : P.length + (P.length > 1 ? ' values: ' : ' value: ') + P.map((p) => p[0].toLowerCase()).join(', ') + '.'));
        if (a.some((q) => q.rnd)) no('Put a time or a number inside ' + w + ', not another random value.');
        const v = a.map((q) => q.f()), d = a[how === 'own' ? 0 : how === 'pois' || how === 'whole' ? 0 : 0].d;
        if (how === 'own' ? a.some((q, j) => q.d !== (j % 2 ? 0 : d)) : P.some((p, j) => a[j].d !== (['time', 'time0'].includes(p[1]) ? d : 0))) no('Check the units inside ' + w + '.');
        const q = tableOf(how, v); if (!q) no('Check the values inside ' + w + '.');
        return { d, rnd: true, table: q, f: how === 'random' ? (r) => -v[0] * Math.log(1 - r()) : (r) => q.q(r()) };
      }
      if (WORDS[bare_] === undefined) no('There is no function “' + w + '”.'); if (w === bare_) no('Write math.' + w + '.');
      const many = ['min', 'max'].includes(bare_); if (many ? a.length < 1 : a.length !== 1) no(w + ' needs ' + (many ? 'values to compare.' : 'one value.'));
      if (a.some((q) => q.d !== a[0].d)) no('Give all values inside ' + w + ' a unit.'); if (!WORDS[bare_] && a[0].d) no(w + ' needs a number without a unit.');
      const k = a[0].d ? 60 : 1; return { d: a[0].d, rnd: a.some((q) => q.rnd), f: (r) => Math[bare_](...a.map((q) => q.f(r) * k)) / k };
    };
    out = sum(); if (i < T.length) no(T[i].n === undefined ? 'Something is missing before “' + (T[i].w || T[i].o) + '”.' : 'Something is missing between two numbers.');
  } catch (e) { if (!e.say) throw e; out = { err: e.say }; }
  READ.set(text, out); return out;
}
const mainOf = (v, pre) => (pre ? 'batch' : 'work' in v ? 'work' : 'gap');
// A setting as it is shown: f is a stored one, or f.how, f.own and f.0, f.1 for what the function is made of.
const partOf = (f) => { const m = /^(work|gap|batch)\.(\w+)$/.exec(f); return m && { main: m[1], part: m[2], pre: m[1] === 'batch' ? 'b_' : '' }; };
function valueOf(x, f) { const P = x.kind && !DEFS.includes(x.kind) && POINTS[f]; if (P) return f !== 'xy' && !P.some((k) => (x.v[k] || '').trim()) ? '' : pointText(...P.map((k, i) => ((x.v[k] || '').trim() ? x.v[k] : f === 'in' ? [0, geo(x).l / 2][i] : [geo(x).w, geo(x).l / 2][i]))); const p = partOf(f); if (!p) return x.v[f]; const text = x.v[p.main]; if (p.part === 'how') return kindIn(text); const a = (shapeIn(text) || { args: [] }).args; return p.part === 'own' ? keepOwn(Array.from({ length: Math.ceil(a.length / 2) }, (_, i) => ({ x: a[2 * i], p: a[2 * i + 1] || '' })).filter((q) => q.x || q.p || a.length > 1)) : a[+p.part] || ''; }
function withPart(v, f, value) { if (POINTS[f] && 'x' in v) { const q = readPoint(value), [a, b] = POINTS[f]; return f === 'xy' ? (q ? { [a]: q.x, [b]: q.y } : {}) : q ? { [a]: q.x + ' m', [b]: q.y + ' m' } : value.trim() ? {} : { [a]: '', [b]: '' }; } const p = partOf(f); if (!p) return { [f]: value }; const q = shapeIn(v[p.main]); if (!q) return {}; const clean = (s) => s.replace(/,/g, '.'); if (p.part === 'own') return { [p.main]: written('own', readOwn(value).flatMap((o) => [clean(o.x), clean(o.p)])) }; const a = VARIES[q.how][4].map((_, i) => q.args[i] || ''); a[+p.part] = clean(value); return { [p.main]: written(q.how, a) }; }
// A function setting, followed by its variation and the settings of that kind.
const grow = (x, fs) => fs.flatMap((r) => { if (r[2] !== 'fn') return [r]; const [f] = r, how = kindIn(x.v[f]); return [r, [f + '.how', 'Distribution', 'spread', f === 'batch' ? 'The probability distribution of the number of entities in each arrival.' : SPREAD], ...(how === 'own' ? [[f + '.own', 'Values', 'own', '']] : VARIES[how][4].map(([label, type, help], i) => [f + '.' + i, label, type, help]))]; });
const tell = (m) => { const r = (x) => String(+x.toPrecision(x >= 100 ? 4 : 3)); return m < 0.9995 ? r(m * 60) + ' s' : m < 90 ? r(m) + ' min' : r(m / 60) + ' h'; };
const readOwn = (s) => (s || '').split(';').filter((q) => q.length).map((q) => { const [x, p] = q.split('|'); return { x, p: p || '' }; }), keepOwn = (list) => list.map((q) => q.x.replace(/[|;]/g, '') + '|' + q.p.replace(/[|;%]/g, '')).join(';');
const lgamma = (x) => { if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x); const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953]; let y = x, s = 1.000000000190015; const t = x + 5.5; c.forEach((k) => { s += k / ++y; }); return (x + 0.5) * Math.log(t) - t + Math.log(2.5066282746310005 * s / x); };
// How likely each value is, for a kind and its numbers. Null when the numbers do not fit it.
function tableOf(how, v) {
  const m = v[0], lo = v[0], hi = v[v.length - 1], mid = v[1], sd = v[1], k = v[1], a = v[1];
  let list = null, f = null, top = 0, from = 0, cut = 0;
  if (how === 'own') { const L = Array.from({ length: v.length / 2 }, (_, i) => ({ x: v[2 * i], p: v[2 * i + 1] })); if (L.length && L.every((q) => q.x >= 0 && q.p >= 0) && L.some((q) => q.p > 0)) list = L.sort((p, q) => p.x - q.x); }
  else if (how === 'whole') { if (hi > lo && hi - lo < 1000 && lo % 1 === 0 && hi % 1 === 0) list = Array.from({ length: hi - lo + 1 }, (_, i) => ({ x: lo + i, p: 1 })); }
  else if (how === 'pois') { if (m > 0 && m <= 50) list = Array.from({ length: Math.ceil(m + 6 * Math.sqrt(m) + 4) }, (_, i) => ({ x: i, p: Math.exp(i * Math.log(m) - m - lgamma(i + 1)) })); }
  else if (how === 'even') { if (hi > lo) { f = () => 1; from = lo; top = hi; } }
  else if (how === 'near') { if (hi > lo && mid >= lo && mid <= hi) { f = (x) => (x < mid ? (x - lo) / (mid - lo) : (hi - x) / (hi - mid || 1)); from = lo; top = hi; } }
  else if (m > 0) {
    if (how === 'random') { f = (x) => Math.exp(-x / m); top = 14 * m; }
    if (how === 'steps' && k >= 1) { f = (x) => Math.exp((k - 1) * Math.log(x / m) - k * (x / m - 1)); top = m * (1 + 14 / Math.sqrt(k)); }
    if (sd > 0 && sd <= 5 * m) {
      if (how === 'bell') { f = (x) => Math.exp(-((x - m) ** 2) / 2 / sd / sd); top = m + 6 * sd; let all = 0; for (let i = 0; i < 1200; i++) { const z = -6 + i / 100 + 0.005; if (m + z * sd < 0) cut += Math.exp(-z * z / 2); all += Math.exp(-z * z / 2); } cut /= all; }
      if (how === 'tail') { const s2 = Math.log(1 + sd * sd / m / m), mu = Math.log(m) - s2 / 2; f = (x) => Math.exp(-((Math.log(x) - mu) ** 2) / 2 / s2) / x; top = Math.exp(mu + 4.5 * Math.sqrt(s2)); }
      if (how === 'flex') { const g = m * m / sd / sd; f = (x) => Math.exp((g - 1) * Math.log(x / m) - g * (x / m)); top = m + 14 * Math.max(sd, sd * sd / m); }
    }
    if (how === 'wear' && a >= 0.5 && a <= 10) { const L = m / Math.exp(lgamma(1 + 1 / a)); f = (x) => (x / L) ** (a - 1) * Math.exp(-((x / L) ** a)); top = L * 14 ** (1 / a); }
  }
  // Steps get wider away from the start, so a sharp peak near 0 is not missed.
  if (f) { const n = 1500, at = (i) => (from ? from + (top - from) * i / n : top * (i / n) ** 2); list = Array.from({ length: n }, (_, i) => { const x = (at(i) + at(i + 1)) / 2; return { x, h: f(x), p: f(x) * (at(i + 1) - at(i)) }; }); }
  let out = null;
  if (list) { let all = 0; list.forEach((q) => { all += q.p; q.c = all; }); const L = list, avg = L.reduce((s, q) => s + q.x * q.p, 0) / all, q = (u) => { let a_ = 0, b = L.length - 1; while (a_ < b) { const c = (a_ + b) >> 1; if (L[c].c < u * all) a_ = c + 1; else b = c; } return L[a_].x; }; out = { how, avg, q, cut, smooth: !!f, list: L, from }; }
  return out;
}
// Everything about the values of one setting, or null while something is wrong. A longer formula is tried out 20,000 times.
const SEEN = new Map();
function spreadOf(v, pre = '') {
  const text = v[mainOf(v, pre)], key = pre + text; if (SEEN.has(key)) return SEEN.get(key); if (SEEN.size > 400) SEEN.clear();
  const e = readFn(text); let out = null;
  if (!e.err && e.d === (pre ? 0 : 1)) {
    if (!e.rnd) { const x = e.f(); if (x >= 0) out = { how: 'fixed', avg: x, q: () => x, cut: 0, smooth: false, list: [{ x, p: 1, h: 1 }] }; }
    else if (e.table && !(pre && e.table.smooth)) out = e.table;
    else {
      const r = rng(7), n = 20000; let cut = 0; const L = Array.from({ length: n }, () => { const x = e.f(r); if (x < 0) cut++; return Math.max(0, pre ? Math.round(x) : x); }).sort((p, q) => p - q), avg = L.reduce((p, q) => p + q, 0) / n, q = (u) => L[Math.min(n - 1, Math.floor(u * n))];
      const kinds = [...new Set(L.map((x) => +x.toFixed(6)))];
      if (Number.isFinite(avg)) {
        if (pre || kinds.length < 40) { const at = new Map(); L.forEach((x) => { const y = +x.toFixed(6); at.set(y, (at.get(y) || 0) + 1); }); out = { how: 'calc', avg, q, cut: cut / n, smooth: false, list: [...at].map(([x, p]) => ({ x, p })) }; }
        else { const from = L[0], top = q(0.985), N = 36, w = (top - from) / N, raw = Array(N).fill(0); L.forEach((x) => { if (x <= top) raw[Math.min(N - 1, Math.floor((x - from) / w))]++; }); const h = raw.map((c, j) => ((raw[j - 1] ?? c) + 2 * c + (raw[j + 1] ?? c)) / 4); out = { how: 'calc', avg, q, cut: cut / n, smooth: true, list: h.map((p, j) => ({ x: from + (j + 0.5) * w, h: p, p })) }; }
      }
    }
  }
  SEEN.set(key, out); return out;
}
const drawn = (r, v, pre) => { const e = readFn(v[mainOf(v, pre)]); if (e.err) return 0; if (!e.rnd) { r(); return e.f(); } const x = Math.max(0, e.f(r)); return pre ? Math.round(x) : x; };
const avgText = (v, pre = '') => { const q = spreadOf(v, pre); return q ? (pre ? String(Math.round(q.avg * 10) / 10) : tell(q.how === 'calc' ? +q.avg.toPrecision(2) : q.avg)) : '?'; }, howSay = (v, pre = '') => SAY[kindIn(v[mainOf(v, pre)])];
// A picture W wide and H high: a filled curve, or a bar for each value.
function shapeOf(q, W, H) {
  if (!q) return { path: '', avg: -9 };
  const big = Math.max(...q.list.map((b) => b.p)), last = q.list.filter((b) => q.smooth || b.p > big / 200).pop().x, bars = !q.smooth && q.how !== 'fixed', end = q.how === 'fixed' ? Math.max(last * 2, 0.001) : !q.smooth ? Math.max(last * 1.12, 0.001) : ['even', 'near'].includes(q.how) ? last * 1.12 : q.q(0.985) * 1.05, X = (x) => Math.round((bars ? 0.05 + x / last * 0.9 : x / end) * W * 10) / 10;
  if (!q.smooth) { const w = q.how === 'fixed' ? 3 : Math.max(2, Math.min(9, W / q.list.length * 0.6)), t = Math.max(...q.list.map((b) => b.p)); return { avg: q.how === 'fixed' ? -9 : X(q.avg), path: q.list.filter((b) => b.p > t / 200).map((b) => { const h = Math.max(1, Math.round(b.p / t * (H - 2) * 10) / 10), x = Math.max(0, Math.min(W - w, X(b.x) - w / 2)); return 'M' + x.toFixed(1) + ' ' + H + 'v' + -h + 'h' + w.toFixed(1) + 'v' + h + 'z'; }).join('') }; }
  const pts = q.list.filter((b) => b.x <= end), hs = pts.map((b) => b.h).sort((a, b) => a - b), t = Math.min(hs[hs.length - 1], hs[Math.floor(hs.length * 0.94)] * 1.6), some = pts.filter((_, i) => i % Math.ceil(pts.length / 90) === 0 || i === pts.length - 1);
  return { avg: X(q.avg), path: 'M' + X(some[0].x) + ' ' + H + some.map((b) => 'L' + X(b.x) + ' ' + Math.round((H - Math.min(1, b.h / t) * (H - 2)) * 10) / 10).join('') + 'V' + H + 'z' };
}
const SAMPLE_FN = { fixed: '4 min', random: 'exponential(4 min)', even: 'uniform(2 min, 7 min)', near: 'triangular(2 min, 3.4 min, 7 min)', bell: 'normal(4 min, 1.1 min)', tail: 'lognormal(4 min, 2.6 min)', own: 'values(2 min, 3, 3.5 min, 5, 6 min, 2)', steps: 'erlang(4 min, 3)', flex: 'gamma(4 min, 2.8 min)', wear: 'weibull(4 min, 3)', whole: 'math.random(1, 5)', pois: 'poisson(4)', calc: '2 min + exponential(2 min)' }, GRID = 'M2 3H94V28H2zM4 11H31V17H4zM34 11H62V17H34zM65 11H92V17H65zM4 20H31V26H4zM34 20H62V26H34zM65 20H92V26H65z';
const tilePath = (how, pre) => (how === 'table' ? GRID : shapeOf(spreadOf(pre ? { batch: { fixed: '4', own: 'values(1, 5, 2, 3, 6, 1)', calc: '1 + poisson(2)' }[how] || SAMPLE_FN[how] } : { work: SAMPLE_FN[how] || SAMPLE_FN.calc }, pre), 96, 30).path);
// What is wrong with a setting, with those beside it taken into account.
function wrongAt(x, f, type, low) {
  if (type === 'spread') return ''; if (type === 'money') low = x.v[f + 'Cur'];
  if (type === 'fn') {
    const text = x.v[f], pre = f === 'batch' ? 'b_' : '', q = shapeIn(text); if (!pre && bare(text)) return fieldError('time', text);
    const e = readFn(text); if (e.err) return q && grow(x, [[f, '', 'fn']]).slice(2).some(([k, , t]) => wrongAt(x, k, t)) && (q.how === 'own' || q.args.length === VARIES[q.how][4].length) ? '' : e.err;
    if (e.d !== (pre ? 0 : 1)) return pre ? 'Enter a number, without a unit.' : 'The result needs a unit, such as min.';
    const s = spreadOf(x.v, pre); if (!s) return 'The result cannot be below 0.'; if (pre) return !e.rnd ? (s.avg % 1 === 0 ? fieldError('count', String(s.avg)) : 'Enter a whole number.') : s.avg > 50 ? 'The mean can be at most 50.' : s.avg > 0 ? '' : 'The mean must be above 0.';
    return s.avg >= 0.05 ? '' : 'Enter at least 3 s.';
  }
  const p = partOf(f); if (!p) return fieldError(type, x.v[f], low); const text = valueOf(x, f);
  const num = (t) => { const e = readFn(t); return e.err || e.rnd ? NaN : e.f(); }, unit_ = (t) => readFn(t).d;
  if (type === 'own') { const L = readOwn(text), d = p.pre ? 0 : 1; return !L.length ? 'Add at least one value.' : L.some((q) => !(num(q.x) >= 0) || unit_(q.x) !== d) ? (p.pre ? 'Each value is a whole number, 0 or more.' : 'Each value needs a time, such as 5 min.') : L.some((q) => !(num(q.p) >= 0) || unit_(q.p)) || !L.some((q) => num(q.p) > 0) ? 'Each share is a number, such as 25.' : ''; }
  const time = ['time', 'time0'].includes(type), v = num(text); if (readFn(text).rnd) return 'Enter one value, not another function that varies.'; if (time && bare(text)) return fieldError(type, text); if (Number.isNaN(v)) return time ? 'Enter a time, such as 5 min.' : 'Enter a number.'; if (unit_(text) !== (time ? 1 : 0)) return time ? 'Enter a time, such as 5 min.' : 'Enter a number, without a unit.';
  if (type === 'time0' && v < 0) return 'Enter a time, such as 0 min.'; if (type === 'time' && v < 0.05 && p.part === '0') return 'Enter at least 3 s.'; if (type === 'time' && v <= 0) return 'Enter more than 0.';
  if (type === 'shape' && !(v >= 0.5 && v <= 10)) return 'Enter 0.5 to 10.'; if (type === 'mean' && !(v > 0 && v <= 50)) return 'Enter more than 0, up to 50.'; if (type === 'count' && !(v % 1 === 0 && v >= 1 && v <= 50)) return 'Enter 1 to 50.'; if (type === 'number' && !(v % 1 === 0 && v >= 0 && v <= 50)) return 'Enter 0 to 50.';
  const { how, args } = shapeIn(x.v[p.main]), n = args.map(num), last = +p.part === VARIES[how][4].length - 1;
  if (['even', 'near', 'whole'].includes(how) && last && v <= n[0]) return 'Enter more than ' + args[0] + '.'; if (how === 'near' && p.part === '1' && (v < n[0] || v > n[2])) return 'Enter ' + args[0] + ' to ' + args[2] + '.';
  if (['bell', 'tail', 'flex'].includes(how) && last && v > 5 * n[0]) return 'Enter at most 5 times the mean.';
  return '';
}
// The function for a kind that was just chosen, so that the average stays the same.
function startWith_(v, pre, how) {
  const q = spreadOf(v, pre), avg = q ? q.avg : pre ? 1 : 5, say = pre ? (x) => String(Math.max(0, Math.round(x))) : tell, one = pre ? String(Math.round(avg * 10) / 10) : tell(avg);
  const args = { random: [one], even: [say(avg / 2), say(avg * 1.5)], near: [say(avg / 2), one, say(avg * 1.5)], bell: [one, say(avg / 5)], tail: [one, say(avg / 2)], flex: [one, say(avg / 2)], steps: [one, '3'], wear: [one, '2'], pois: [one], whole: [say(Math.min(1, avg)), say(Math.max(2, 2 * avg - 1))], own: pre ? ['1', '50', '2', '30', '5', '20'] : [say(avg / 2), '30', one, '50', say(avg * 1.75), '20'] }[how];
  return { [mainOf(v, pre)]: args ? written(how, args) : pre ? say(Math.max(1, avg)) : one };
}
// A file or pasted text: one value on each line, with its share after it if there is one. Same values are counted together.
function listFrom(text, pre) {
  const seen = new Map(); text.split(/\r?\n/).forEach((l) => { const [a, b] = l.split(/[,;\t]/).map((s) => s.trim().replace(/^"|"$/g, '')); if (!a || !/^\d*\.?\d+/.test(a)) return; const x = pre || !/^\d*\.?\d+$/.test(a) ? a : a + ' min', p = b && /^\d*\.?\d+%?$/.test(b) ? parseFloat(b) : 1; seen.set(x, (seen.get(x) || 0) + p); });
  return keepOwn([...seen].sort((a, b) => (pre ? a[0] - b[0] : mins(a[0]) - mins(b[0]))).map(([x, p]) => ({ x, p: String(p) })));
}
