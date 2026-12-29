// Costs: what an amount in a field is worth, and what a run costs up to a time.
// The settings: wage for an hour of a worker, paid for which hours, fee for each order, keep for an hour of an order. Each has its own currency, such as wageCur.
const COSTED = ['wage', 'fee', 'keep'], COST_PARTS = [['work', 'At work', 'var(--c1)'], ['idle', 'Idle', 'var(--c2)'], ['orders', 'Orders', 'var(--c3)'], ['keep', 'Keeping', 'var(--c4)']];
// Currencies are definitions of the model. One is the currency of the model, and the others say what one of them is worth in it.
const CURRENCIES = [['THB', '฿', 'Thai baht'], ['USD', '$', 'US dollar'], ['EUR', '€', 'Euro'], ['GBP', '£', 'British pound'], ['JPY', '¥', 'Japanese yen'], ['CNY', 'CN¥', 'Chinese yuan'], ['SGD', 'S$', 'Singapore dollar'], ['VND', '₫', 'Vietnamese dong']];
const currencies = (doc) => defsOf(doc).filter((q) => q.kind === 'currency'), baseOf = (doc) => currencies(doc).find((q) => q.id === doc.cur) || currencies(doc)[0] || null, curOf = (doc, id) => currencies(doc).find((q) => q.id === id) || baseOf(doc);
const rateIn = (doc, id) => { const q = curOf(doc, id), b = baseOf(doc); return !q || q === b ? 1 : +q.v.rate > 0 ? +q.v.rate : NaN; };
// The currency that a text begins or ends with, such as €6 or 6 EUR, and the rest of the text.
const curIn = (doc, text) => { const s = (text || '').trim(); for (const q of [...currencies(doc)].sort((a, b) => b.v.sign.length - a.v.sign.length)) for (const w of [q.v.name, q.v.sign]) { if (!w) continue; if (s.toLowerCase().startsWith(w.toLowerCase()) && /^\s*[\d.(]/.test(s.slice(w.length))) return { id: q.id, rest: s.slice(w.length).trim() }; if (s.length > w.length && s.toLowerCase().endsWith(w.toLowerCase()) && /[\d)]\s*$/.test(s.slice(0, -w.length))) return { id: q.id, rest: s.slice(0, -w.length).trim() }; } return null; };
// An amount in the currency of the model: a number, or a formula with inputs. Empty is nothing.
const moneyIn = (doc, text, cur) => {
  const got = curIn(doc, text), src = got ? got.rest : (text || '').trim(); if (!src) return { v: 0 }; const odd = /^[^\w\s.(\-]+/.exec(src); if (odd && currencies(doc).some((q) => q.v.sign === odd[0])) return { err: 'Enter an amount, such as 12.50.' }; if (odd) return { err: 'There is no currency ' + odd[0] + ' yet. Add it under Currencies.' };
  const known = Object.fromEntries(defsOf(doc).filter((q) => q.kind === 'input' && q.v.sort === 's_number').map((q) => [q.v.name, q.v.start])), e = readFn(src.replace(/(?<![.\w])[A-Za-z_]\w*\b(?!\s*\()/g, (w) => (known[w] === undefined ? w : '(' + known[w] + ')')));
  if (e.err) return { err: /^Enter/.test(e.err) ? 'Enter an amount, such as 12.50.' : e.err }; if (e.d) return { err: 'Enter an amount without a unit, such as 12.50.' }; if (e.rnd) return { err: 'An amount cannot vary by chance.' };
  const v = e.f(), id = got ? got.id : cur, rate = rateIn(doc, id); if (!(v >= 0 && isFinite(v))) return { err: 'The amount cannot be below 0.' }; return rate > 0 ? { v: v * rate, raw: v, cur: id } : { err: 'Say what 1 ' + curOf(doc, id).v.name + ' is worth, under Currencies.' };
};
const moneyOf = (doc, x, f) => moneyIn(doc, x.v[f], x.v[f + 'Cur']);
// An amount in words, in the currency chosen under Show in. A sign goes before it, and letters such as THB go after it.
let SHOW_IN = '';
const told_ = (q, v) => { const s = Math.abs(v), n = s >= 100 ? Math.round(s).toLocaleString('en') : s < 0.005 ? '0' : Math.abs(s - Math.round(s)) < 0.005 ? String(Math.round(s)) : s.toFixed(2), c = q ? q.v.sign || q.v.name : ''; return (v < 0 && n !== '0' ? '−' : '') + (!c ? n : /^[A-Za-z]+$/.test(c) ? n + ' ' + c : c + n); };
const cash = (doc, v, cur) => { const q = curOf(doc, cur || SHOW_IN), rate = rateIn(doc, q && q.id); return rate > 0 ? told_(q, v / rate) : told_(baseOf(doc), v); };
const costing = (doc) => [...doc.nodes, ...doc.links].filter((x) => !x.v.off && COSTED.some((f) => (x.v[f] || '').trim()));
// What happens in a run does not depend on its costs. Two models with the same flow differ only in costs and statistics.
const FLOWS = new WeakMap(), flowOf = (doc) => { if (!FLOWS.has(doc)) { const bare_ = (x) => { const { wage, paid, fee, keep, wageCur, feeCur, keepCur, budget, ...v } = x.v; return { ...x, v }; }; FLOWS.set(doc, JSON.stringify([doc.nodes.map(bare_), doc.links.map(bare_), doc.day || null, defsOf(doc).filter((q) => !['stat', 'currency'].includes(q.kind))])); } return FLOWS.get(doc); };
let COST_KEEP = {};
// What the run costs up to t: { rows, total, idle, of, list }. A row is one object, split into COST_PARTS, with its hours at work and idle. of says what each order cost, and list says where: [order, object, part, amount].
const costsOf = (doc, sim, t) => {
  if (COST_KEEP.doc === doc && COST_KEEP.sim === sim && COST_KEEP.t === t) return COST_KEEP.out; const out = countCosts(doc, sim, t); COST_KEEP = { doc, sim, t, out }; return out;
};
const countCosts = (doc, sim, t) => {
  const raw = [], add = (o, id, k, v) => { if (v) raw.push([o, id, k, v]); }, hours = (q) => Math.max(0, Math.min(q.t1, t) - q.t0) / 60;
  const rows = costing(doc).map((n) => {
    const kind = n.kind || 'link', [wage, fee, keep] = COSTED.map((f) => moneyOf(doc, n, f).v || 0), r = { id: n.id, work: 0, idle: 0, orders: 0, keep: 0, worked: 0, spare: 0 }, segs = (sim.by[n.id] || []).filter((q) => q.t0 <= t), uses = (sim.uses[n.id] || []).filter((q) => q.t0 <= t);
    const each = (o, k) => { r.orders += k * fee; if (o) add(o, n.id, 'orders', k * fee); };
    if (kind === 'sink') sim.ends.forEach((e) => { if (e.id === n.id && e.t <= t) each(e.o, 1); }); else if (kind === 'pool' || kind === 'storage') uses.forEach((u) => each(u.o, u.n)); else if (kind === 'downtime') membersOf(doc, n.v.target).forEach((i) => (sim.stops[i] || []).forEach(([at]) => { if (at <= t) each(null, 1); })); else { const k = { link: 'move', service: 'busy', delay: 'busy', assemble: 'busy', queue: 'in', exit: 'in' }[kind] || 'out'; segs.forEach((q) => { if (q.k === k) each(q.o, 1); }); }
    if (keep) (kind === 'storage' ? uses : segs).forEach((q) => { r.keep += hours(q) * keep; add(q.o, n.id, 'keep', hours(q) * keep); });
    if (wage) {
      const busy = kind === 'pool' ? uses : segs.filter((q) => q.k === 'busy'), held = kind === 'pool' ? [] : segs.filter((q) => q.k === 'held'), worked = busy.reduce((a, q) => a + hours(q) * (q.n || 1), 0); busy.forEach((q) => add(q.o, n.id, 'work', hours(q) * (q.n || 1) * wage)); r.work = worked * wage; r.worked = worked;
      // Everybody who is there is paid, and whoever still finishes an order after the shift.
      if (n.v.paid !== 'atwork') { const plan = sim.levels[n.id] || [[0, Infinity, +(kind === 'pool' ? n.v.size : n.v.staff)]], ev = [...busy, ...held].flatMap((q) => [[q.t0, q.n || 1, 0], [q.t1, -(q.n || 1), 0]]).concat(plan.map(([a, , m]) => [a, 0, m, 1])).filter((q) => q[0] <= t).sort((a, b) => a[0] - b[0]); let at = 0, on = 0, level = 0, there = 0; ev.forEach(([k, by, m, set]) => { there += (k - at) * Math.max(on, level); at = k; on += by; if (set) level = m; }); there += (t - at) * Math.max(on, level); r.spare = Math.max(0, there / 60 - worked); r.idle = r.spare * wage; }
    }
    return { ...r, total: r.work + r.idle + r.orders + r.keep };
  });
  // What a load costs is shared by the orders in it.
  const list = [], share = (o, id, k, v) => { const inside = o.parts || []; if (!o.box || !inside.length) list.push([o, id, k, v]); else inside.forEach((q) => share(q, id, k, v / inside.length)); }; raw.forEach((q) => share(...q));
  const of = new Map(); list.forEach(([o, , , v]) => of.set(o, (of.get(o) || 0) + v));
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0), done = sim.ends.filter((e) => e.t <= t).length, total = sum('total'); return { rows, of, list, total, work: sum('work'), idle: sum('idle'), orders: sum('orders'), keep: sum('keep'), done, per: done ? total / done : null };
};
// How the cost of the whole run grew: one point for each hour, or for each day of a run over several days.
let GROW_KEEP = {};
const growthOf = (doc, sim) => { if (GROW_KEEP.doc !== doc || GROW_KEEP.sim !== sim) { const step = DAY > 2880 ? 1440 : 60, at = [0]; while (at[at.length - 1] < DAY - 1e-9) at.push(Math.min(DAY, at[at.length - 1] + step)); GROW_KEEP = { doc, sim, out: at.map((t) => ({ t, ...countCosts(doc, sim, t) })) }; } return GROW_KEEP.out; };
