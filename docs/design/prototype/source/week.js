// Working hours. A Schedule has groups of weekdays with their times (v.hours), and single days that differ (v.singles).
// Each number holds until the next time, also past midnight. A day in no group is free. A free day begins when the work of the evening before ends: at the first time of that day's hours.
const minuteOf = (q) => { const m = ofDay(q.from); return m >= 0 && m < 1440 ? m : NaN; }, isLevel = (s) => /^\s*\d+(\.\d+)?\s*$/.test(s), inOrder = (times) => { const l = (times || []).filter((q) => minuteOf(q) >= 0 && isLevel(q.level)).map((q) => ({ m: minuteOf(q), level: +q.level })).sort((a, b) => a.m - b.m); return l.length ? l : null; };
const hoursOn = (v, no) => { const one = v.singles.find((q) => q.dates.includes(no)); if (one) return inOrder(one.times); const g = v.hours.find((q) => q.days.includes(weekOf(no))); return g ? inOrder(g.times) : null; };
// The changes from day a to day b, in minutes since 1970, and the number with which day a begins.
const stepsOf = (v, a, b) => { let before = hoursOn(v, a - 1), level = before ? before[before.length - 1].level : 0; const start = level, steps = [], put = (at, n) => { if (n !== level) steps.push({ at, level: level = n }); }; for (let no = a; no <= b; no++) { const h = hoursOn(v, no); if (h) h.forEach((q) => put(no * 1440 + q.m, q.level)); else if (before) put(no * 1440 + before[0].m, 0); before = h; } return { start, steps }; };
// The number now, and when it changes next.
const levelNow = (v, at) => { const no = Math.floor(at / 1440), { start, steps } = stepsOf(v, no, no + 370); let level = start, i = 0; for (; i < steps.length && steps[i].at <= at + 1e-9; i++) level = steps[i].level; return { level, next: steps[i] || null }; };
const listed = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
// Neighbours joined together: [0,1,2,3,4,6] becomes [[0,4],[6,6]].
const spans = (list) => list.slice().sort((a, b) => a - b).reduce((o, n) => { const l = o[o.length - 1]; if (l && n - l[1] <= 1) l[1] = n; else o.push([n, n]); return o; }, []);
const joined = (list, say, mid) => spans(list).flatMap(([a, b]) => (b - a > 1 ? [say(a) + mid + say(b)] : b > a ? [say(a), say(b)] : [say(a)]));
const daysText = (days) => (days.length === 7 ? 'Every day' : listed(joined(days, (d) => WEEK[d], ' to '))), datesText = (dates) => joined(dates, fullDate, ' – ').join(', ');
// 25/12, 24/12/2026 – 1/1/2027 or 25 Dec. Without a year, a date is the next one from the start of the run.
const readDates = (text) => { const out = [], one = (s) => { const m = readMoment(s); return m && m.date !== undefined && m.bare ? m.date : null; }; for (const part of text.split(/[,;]/)) { if (!part.trim()) continue; const [a, b, more] = part.split(/\s+to\s+|\s*[–-]\s*/).map(one); if (a === null || b === null || more !== undefined || (b !== undefined && (b < a || b - a > 366))) return null; for (let n = a; n <= (b ?? a); n++) if (!out.includes(n)) out.push(n); } return out.length ? out.sort((p, q) => p - q) : null; };
const timesText = (times) => (inOrder(times) || []).map((q) => hm(q.m) + ' ' + q.level).join(', '), hm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.floor(m % 60)).padStart(2, '0');
const hoursText = (v) => v.hours.map((q) => daysText(q.days) + ' ' + timesText(q.times)).join('; '), singlesText = (v) => v.singles.map((q) => datesText(q.dates) + ' ' + (q.times ? timesText(q.times) : 'free')).join('; ') || 'none';
const cardError = (q, days) => (!days.length ? 'Choose a day, or remove this.' : !q.times ? '' : !q.times.length ? 'Add a time.' : q.times.some((x) => !(minuteOf(x) >= 0)) ? 'Enter a time of the day, such as 8:00.' : q.times.some((x) => !isLevel(x.level)) ? 'Enter 0 or more.' : '');
const weekErrors = (v) => [...v.hours.map((q) => cardError(q, q.days)), ...v.singles.map((q) => cardError(q, q.dates))].filter(Boolean);
// One day as blocks from 0 to 24 h.
const blocksOf = (v, no) => { const { start, steps } = stepsOf(v, no, no), out = []; let a = 0, level = start; [...steps, { at: (no + 1) * 1440, level: 0 }].forEach((q) => { const b = q.at - no * 1440; if (b > a) out.push({ a, b, level }); a = b; level = q.level; }); return out; };
const SHIFT = [['08:00', '2'], ['12:00', '1'], ['13:00', '2'], ['16:00', '0']].map(([from, level]) => ({ from, level }));
