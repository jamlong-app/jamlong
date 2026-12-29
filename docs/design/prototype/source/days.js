// The simulated period: its length, start (minutes after midnight) and chart step, all in minutes, and its days. setDay() reads them from the model.
let DAY = 480, OPEN = 480, STEP = 2, MANY = false, DAYS = 1, DAY_ONE = 0, DATE = 0;
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], MOST_DAYS = 366;
const ofDay = (s) => { const m = /^\s*(\d{1,2}):([0-5]\d)(?::([0-5]\d)(?:[.,](\d{1,3}))?)?\s*$/.exec(s || ''), v = m ? +m[1] * 60 + +m[2] + (+(m[3] || 0) + +('0.' + (m[4] || 0))) / 60 : NaN; return v <= 1440 ? v : NaN; };
// A date is the day count since 1970, so that adding days is adding numbers.
const dateNo = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null; }, dateText = (no) => new Date(no * 864e5).toISOString().slice(0, 10), weekOf = (no) => (((no + 3) % 7) + 7) % 7;
// Every run has a date. A file without one begins on a Monday.
const NO_DATE = '2026-01-05';
// Without a number of days, a stop at or before the start is on the next day.
const dayOf = (doc) => { const d = doc.day || { from: '08:00', to: '16:00' }, open = ofDay(d.from) % 1440, end = ofDay(d.to), days = Math.max(d.days || 1, end > open ? 1 : 2), date = dateNo(d.date) ?? dateNo(NO_DATE); return { from: d.from, to: d.to, open, days, len: (days - 1) * 1440 + end - open, first: weekOf(date), date }; };
let OPENED = null; const setDay = (doc) => { OPENED = doc; const d = dayOf(doc); DAY = d.len; OPEN = d.open; STEP = DAY / 240; DAYS = d.days; MANY = d.days > 1; DAY_ONE = d.first; DATE = d.date; return d; };
const weekday = (n) => (DAY_ONE + n - 1) % 7, dayMonth = (no) => { const [, m, d] = dateText(no).split('-'); return d + '/' + m; }, fullDate = (no) => dayMonth(no) + '/' + dateText(no).slice(0, 4);
const dayName = (n) => fullDate(DATE + n - 1);
// The end of a run at 24:00 still belongs to its last day.
const atEnd = (t) => t >= DAY - 1e-9 && OPEN + DAY === DAYS * 1440, dayNo = (t) => (atEnd(t) ? DAYS : Math.floor((OPEN + t) / 1440 + 1e-9) + 1);
const clockText = (t, short) => { const ms = Math.floor((OPEN + t) * 60000 + 0.01), two = (v) => String(v).padStart(2, '0'), hm = (atEnd(t) ? '24' : two(Math.floor(ms / 3600000) % 24)) + ':' + two(Math.floor(ms / 60000) % 60); return short ? hm : hm + ':' + two(Math.floor(ms / 1000) % 60) + '.' + String(ms % 1000).padStart(3, '0'); };
// The clock always has its date. Elsewhere, a run of one day shows only the time.
const fullStamp = (t, short) => dayName(dayNo(t)) + ' ' + clockText(t, short), stamp = (t, short) => (MANY ? fullStamp(t, short) : clockText(t, short));
// What people type for a moment: 9:15, 6/1/2026 9:15, 6/1 9:15, 6 Jan 9:15, Wed 9:15 or day 3 9:15. The time can be left out after a day.
const readMoment = (s) => {
  const q = (s || '').trim().toLowerCase().replace(/,/g, ' ').replace(/\s+/g, ' '), end = (text) => (text ? { time: text, min: ofDay(text) } : { time: '', min: NaN, bare: true }); let m;
  if ((m = /^day ?(\d{1,3})(?: (\S+))?$/.exec(q))) return { n: +m[1], ...end(m[2]) };
  const onDate = (d, mo, y, rest) => { const make = (year) => { const no = Date.UTC(year, mo, d) / 864e5, q = new Date(no * 864e5); return q.getUTCDate() === d && q.getUTCMonth() === mo ? no : null; }, now = +dateText(DATE).slice(0, 4); let no = make(y || now); if (!y && (no === null || no < DATE)) no = make(now + 1) ?? no; return no === null ? null : { date: no, ...end(rest) }; };
  if ((m = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}))?(?: (\S+))?$/.exec(q))) return onDate(+m[1], +m[2] - 1, +m[3], m[4]);
  if ((m = /^(\d{1,2}) ([a-z]{3})[a-z]*(?: (\d{4}))?(?: (\S+))?$/.exec(q)) && MONTHS.some((x) => x.toLowerCase() === m[2])) return onDate(+m[1], MONTHS.findIndex((x) => x.toLowerCase() === m[2]), +m[3], m[4]);
  if ((m = /^([a-z]{3})[a-z]*(?: (\S+))?$/.exec(q)) && WEEK.some((x) => x.toLowerCase() === m[1])) return { week: WEEK.findIndex((x) => x.toLowerCase() === m[1]), ...end(m[2]) };
  return ofDay(q) >= 0 ? { time: q, min: ofDay(q) } : null;
};
// Minutes after the start for a typed moment, or NaN outside the run. A time alone is on the day that shows, or on the next one that has it.
const momentAt = (s, t) => {
  const q = readMoment(s), fits = (n) => { const v = (n - 1) * 1440 + (q.bare ? (n === 1 ? OPEN : 0) : q.min) - OPEN; return v >= -1e-9 && v <= DAY + 1e-9 ? Math.max(0, Math.min(v, DAY)) : NaN; }, now = dayNo(t || 0); if (!q || (!q.bare && !(q.min >= 0))) return NaN;
  if (q.n) return fits(q.n); if (q.date !== undefined) return fits(q.date - DATE + 1);
  for (const from of [now, 1]) for (let n = from; n <= DAYS; n++) if ((q.week === undefined || weekday(n) === q.week) && fits(n) >= 0) return fits(n); return NaN;
};
const spanText = (min) => { const d = Math.floor(min / 1440), h = Math.floor(min % 1440 / 60), m = Math.round(min % 60), many = (n, w) => (n ? n + ' ' + w + (n > 1 ? 's' : '') : ''); const all = [many(d, 'day'), many(h, 'hour'), many(m, 'minute')].filter(Boolean); return all.length > 1 ? all.slice(0, -1).join(', ') + ' and ' + all[all.length - 1] : all[0]; };
// Where the days begin, as a share of the run, with names for as many as there is room for.
const dayMarks = () => { if (!MANY) return []; const each = DAYS <= 8 ? 1 : DAYS <= 60 ? 7 : 28; return Array.from({ length: DAYS }, (_, i) => { const n = i + 1, a = Math.max(0, i * 1440 - OPEN) / DAY; return { n, at: a, to: Math.min(1, (n * 1440 - OPEN) / DAY), rest: weekday(n) > 4, name: i % each ? '' : each === 1 ? WEEK[weekday(n)] : dayMonth(DATE + i) }; }).filter((q) => q.to > q.at); };
