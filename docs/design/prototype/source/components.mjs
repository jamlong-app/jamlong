// Cuts the component sheets out of the workspace and writes COMPONENTS.md. Called by build.mjs.
import fs from 'fs'; import { BOARDS } from './parts.mjs';
// Line 1001 and on are the lines of tabs.part.
const T = fs.readFileSync('b3.part', 'utf8').replace('<!--tabs-->', '').split('\n'); fs.readFileSync('tabs.part', 'utf8').trim().split('\n').forEach((l, i) => { T[1000 + i] = l; });
const head = fs.readFileSync('h3.part', 'utf8'), rd = (f) => fs.readFileSync(f, 'utf8');
const app = ['models.js', 'about.js', 'days.js', 'week.js', 'spread.js', 'spec.js', 'logic.js', 'defs.js', 'costs.js', 'reports.js', 'sim.part', 'app.js', 'ui.js', 'pages.js', 'books.js'].map(rd).join('').replace('class Component extends DCLogic', 'class App extends DCLogic').replaceAll('Object.assign(Component.prototype', 'Object.assign(App.prototype');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const cut = (p, cuts) => { let src = cuts.map(([a, b]) => T.slice(a - 1, b).join('\n')).join('\n'), loops = new Set([...src.matchAll(/ as="(\w+)"/g)].map((m) => m[1]));
  const n = (t) => [(src.match(new RegExp('<' + t + '[\\s>]', 'g')) || []).length, (src.match(new RegExp('</' + t + '>', 'g')) || []).length]; for (;;) { const m = /<\/([\w-]+)>\s*$/.exec(src); if (!m) break; const [a, b] = n(m[1]); if (b <= a) break; src = src.slice(0, m.index); } for (const t of ['div', 'section', 'aside', 'main', 'header', 'footer', 'button', 'span', 'sc-if', 'sc-for', 'nav', 'table']) { const [a, b] = n(t); if (a !== b) throw new Error(p + ' ' + t + ' ' + a + '/' + b); }
  return src.replace(/\{\{\s*([\w$]+)((?:\.\w+)*)\s*\}\}/g, (m, a, b) => (loops.has(a) || ['true', 'false', 'null'].includes(a) || /^\d/.test(a) ? m : '{{' + p + '.' + a + b + '}}')).replace(/<(\/?)main\b/g, '<$1div'); };
const CSS = '\n.pt:not(#FloorView):not(#ViewControls):not(#Compass) .compass{display:none}.pt{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:36px;border-top:1px solid #b9bab0;padding:18px 0 26px}.pt[data-wide=yes]{grid-template-columns:minmax(0,1fr);gap:16px}.fr{position:relative;transform:translateZ(0);overflow:hidden;font-size:13px;line-height:1.35;background:var(--panel);box-shadow:0 0 0 1px #b0b1a7;display:flex;flex-direction:column}.jl>h1,.jl section>h2{font-family:\'Barlow Semi Condensed\',Barlow,sans-serif}.pt h2{margin:0;font-size:19px;line-height:1.2;font-weight:600}.pt>div>dl{margin:10px 0 0;display:grid;grid-template-columns:76px minmax(0,1fr);gap:5px 14px;max-width:760px}.pt>div>dl>dt{font-weight:600}.pt>div>dl>dd{margin:0}\n</style>';
const top = (title, h) => head.replace(/<title>.*?<\/title>/, '<title>Jamlong: ' + title.replace('Components: ', '') + '</title>').replace('</style>', CSS), foot = (h, js) => '\n</x-dc>\n<script type="text/x-dc" data-dc-script data-props=\'{"$preview":{"width":1440,"height":' + h + '}}\'>\n' + app + js + '</script>\n</body>\n</html>\n';
// Each specimen is the app itself, set to one state and cut down to one part.
const host = (list) => `
const quiet = (el) => { if (el) el.inert = true; };
class Part extends App { setState(u) { const n = typeof u === 'function' ? u(this.state) : u; if (!n) return; this.state = { ...this.state, ...n }; if (this.host) this.host.setState((s) => ({ n: s.n + 1 })); } fit(c, only) { const next = this.state.next; super.fit(c, only || this.only); this.auto = true; this.state.next = next; } paint() { if (this.cv.current) super.paint(); } focusOn() {} grab() {} }
const PARTS = [${list.map((p) => `['${p.name}', (a) => { ${p.pose || ''} }, (v) => { ${p.over || ''} }, ${JSON.stringify(p.fit || null)}]`).join(',\n')}];
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { n: 0 }; this.list = PARTS.map(([name, pose, over, only]) => { const a = new Part({}); a.only = only; pose(a); a.stop(); return { name, a, over }; }); }
  componentDidMount() { this.list.forEach((q) => { q.a.host = this; if (q.a.ws.current) q.a.componentDidMount(); }); }
  componentDidUpdate() { this.list.forEach((q) => q.a.paint()); }
  componentWillUnmount() { this.list.forEach((q) => q.a.componentWillUnmount()); }
  renderVals() { const out = { quiet }; this.list.forEach((q) => { const v = q.a.renderVals(); q.over(v); out[q.name] = v; }); return out; }
}
`;
const HOME = { studio: 'apps/studio', renderer: 'packages/renderer' };
const frame = (p) => { const body = cut(p.name, p.cut), st = 'width: ' + p.w + 'px; height: ' + p.h + 'px' + (p.floor || p.strip ? '; background: #dcdcd4' : '') + (p.col ? '; flex-direction: row' : '') + (p.row ? '; flex-direction: row; align-items: center; gap: 4px; padding: 0 8px; box-sizing: border-box' : '') + (p.right ? '; flex-direction: row; justify-content: flex-end; background: #dcdcd4' : '') + (p.corner ? '; align-items: flex-end; justify-content: flex-end; padding: 6px; box-sizing: border-box; background: #dcdcd4' : ''); return '<div class="fr" ref="{{quiet}}" style="' + st + '">' + body + '</div>'; };
const heights = fs.existsSync('heights.json') ? JSON.parse(rd('heights.json')) : {};
for (const b of BOARDS) {
  const h = heights[b.file] || 2000, side = Math.max(...b.parts.filter((p) => !p.wide).map((p) => p.w)), body = b.parts.map((p) => `<section class="pt" data-wide="${p.wide ? 'yes' : 'no'}" id="${p.name}"><div style="${p.wide ? '' : 'width: ' + side + 'px'}">${frame(p)}</div>\n<div><h2>${p.name}</h2><p style="margin: 2px 0 0; color: #4d5048">On screen: ${esc(p.seen)}${p.seen.endsWith('…') ? '' : '.'} Code: ${HOME[p.home]}</p><p style="margin: 8px 0 0; font-size: 15px; max-width: 720px">${esc(p.what)}</p><dl><dt>Contains</dt><dd>${esc(p.has)}</dd><dt>States</dt><dd>${esc(p.states)}</dd><dt>Behaviour</dt><dd>${esc(p.does)}</dd><dt>Data</dt><dd>${esc(p.data)}</dd></dl></div></section>`).join('\n');
  fs.writeFileSync('../' + b.file + '.dc.html', top(b.title) + `<div class="jl" data-theme="light" style="box-sizing: border-box; min-height: 100vh; padding: 44px 32px 30px; background: #e9e9e3; color: #1d1f1b; font-family: Barlow, 'Segoe UI', sans-serif; font-size: 14px; line-height: 1.4; font-variant-numeric: tabular-nums">\n<h1 style="margin: 0; font-size: 26px; line-height: 1.2; font-weight: 600">${b.title.replace('Components: ', '').replace(/^./, (c) => c.toUpperCase())}</h1>\n<p style="margin: 4px 0 18px; font-size: 15px; max-width: 760px; color: #4d5048">${esc(b.about)}</p>\n${body}\n</div>` + foot(h, host(b.parts)));
}
// The map: the whole window with its regions named, and the tree of all components.
{
  const W = 1376, H = 800, A = [['AppHeader', 0, 0, W, 34], ['MenuBar', 0, 34, W, 33], ['ObjectsPanel', 0, 67, 184, 633], ['FloorView', 185, 67, 934, 461], ['BottomPanel', 185, 529, 934, 171], ['DetailsPanel', 1120, 67, 256, 633], ['TimelineBar', 0, 700, W, 76], ['StatusBar', 0, 776, W, 24]];
  const at = { AppHeader: 'right: 4px; top: 5px', MenuBar: 'right: 4px; top: 5px', ObjectsPanel: 'left: 8px; bottom: 52px', FloorView: 'left: 8px; top: 8px', BottomPanel: 'right: 50px; top: 5px', DetailsPanel: 'left: 8px; bottom: 8px', TimelineBar: 'left: 40%; top: -12px', StatusBar: 'left: 40%; top: -1px' };
  const marks = A.map(([n, x, y, w, h]) => `<div aria-hidden="true" style="position: absolute; left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px; box-sizing: border-box; border: 2px solid #1f5a94; pointer-events: none"><span style="position: absolute; ${at[n]}; background: #1f5a94; color: #fff; font-size: 13px; font-weight: 600; line-height: 22px; padding: 0 8px">${n}</span></div>`).join('');
  const list = [{ name: 'Whole', cut: [[2, 114]], w: W, h: H }], col = BOARDS.map((b) => `<section><h2 style="margin: 0 0 6px; font-size: 16px; font-weight: 600">${b.title.replace('Components: ', '').replace(/^./, (c) => c.toUpperCase())}</h2>${b.parts.map((p) => `<p style="margin: 0 0 6px"><strong style="font-weight: 600">${p.name}</strong><br>${esc(p.what)}</p>`).join('')}</section>`).join('');
  fs.writeFileSync('../Parts.dc.html', top('component map') + `<div class="jl" data-theme="light" style="box-sizing: border-box; min-height: 100vh; padding: 44px 32px 30px; background: #e9e9e3; color: #1d1f1b; font-family: Barlow, 'Segoe UI', sans-serif; font-size: 13px; line-height: 1.35; font-variant-numeric: tabular-nums">\n<h1 style="margin: 0; font-size: 26px; line-height: 1.2; font-weight: 600">Component map</h1>\n<p style="margin: 4px 0 18px; font-size: 15px; max-width: 860px; color: #4d5048">The names to use in code, documents and requests. Blue frames mark the eight parts of the Workspace. The top, Details, the timeline and the status bar are the same on the tabs Definitions and Database. The other sheets on this page show every component on its own.</p>\n<div style="position: relative; width: ${W}px; height: ${H}px">${frame(list[0])}${marks}</div>\n<div style="display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 22px; margin-top: 28px">${col}</div>\n</div>` + foot(heights.Parts || 1800, host(list)));
}
// Index
const idx = JSON.parse(rd('../canvas.json')); idx.pages = [{ id: 'app', name: 'App' }, { id: 'components', name: 'Components' }]; idx.boards['Main.dc.html'].page = 'app'; idx.boards['Library.dc.html'].page = 'app'; let y = 0; const put = (f, title) => { const h = heights[f] || 1800; idx.boards[f + '.dc.html'] = { x: y, y: 0, w: 1440, h, title, page: 'components' }; if (!idx.order.includes(f + '.dc.html')) idx.order.push(f + '.dc.html'); y += 1520; }; put('Parts', 'Component map'); BOARDS.forEach((b) => put(b.file, b.title)); fs.writeFileSync('../canvas.json', JSON.stringify(idx));
console.log(BOARDS.map((b) => b.file + ' ' + b.parts.length).join(', '), BOARDS.reduce((n, b) => n + b.parts.length, 0));
// The same list as text, for the repository.
const cap = (t) => t.replace('Components: ', '').replace(/^./, (c) => c.toUpperCase()), md = [`# Components

The names to use for the parts of the studio, in code, documents, issues and requests to an agent. The rules behind them are in [UX.md](../UX.md); where the two differ, \`UX.md\` wins.

The three tabs share AppHeader, MenuBar, DetailsPanel, TimelineBar and StatusBar. What each part holds:

\`\`\`text
AppHeader          ModelTabs
MenuBar            Menu, PageTabs
In Workspace:
ObjectsPanel       ObjectGroup > ObjectTile, LinkTool
FloorView          ObjectModel, Link, Node, TurningPoint, NamePlate, LinkTag, ResizeHandles,
                   AddButton, QuickAdd, MessageBar, ViewControls, RenameField, EmptyFloor, StickyNote
BottomPanel        ResultsTab, OutputTab, RunsTab
In Definitions:
DefinitionsList
DefinitionsTable   or SettingsTable or StatisticsTable, with WeekPicture below Schedules and Arrival rates
In Database:
DatabaseTree       ConnectWindow
ColumnsTable       or RowsTable
On every tab:
DetailsPanel       LiveFacts, SettingsSection > SettingRow > FieldTip,
                   DayHours > TimesField, SingleDays > DaysCalendar, ChoiceItems, GroupMembers,
                   FormulaText, UsedBy, CopyOfTable, UseInModel,
                   NodeFields, TurningPointList, VisualizationSection, LogicSection
TimelineBar        RunControls, ClockField, RunPeriod > PeriodCalendar, SpeedControl
StatusBar
On top             AboutWindow, ContextMenu, CloseQuestion, LogicEditor > ProcessDiagram or ScriptView, StepDetails, CheckList
\`\`\`

![The workspace with its eight parts named](component-map.jpg)

- Use these names for React components in \`apps/studio\`. Parts marked \`packages/renderer\` are drawn in the scene and have no React component.
- Create a component when its milestone needs it. A new or changed part is designed in Claude Design and described here first ([README.md](README.md), "Changing the design").
- *Object* and *link* are the words on screen; the file format says \`Block\` and \`connection\` (\`UX.md\`, "Workspace").
- To see a part on its own, open the "Components" page of the design. Its source is \`prototype/Parts*.dc.html\`, cut out of the same code as the workspace.`]; for (const b of BOARDS) { md.push('## ' + cap(b.title), b.about); for (const p of b.parts) md.push('### ' + p.name, p.what + ' Code: `' + HOME[p.home] + '`.', ['On screen', 'Contains', 'States', 'Behaviour', 'Data'].map((k, i) => '- **' + k + ':** ' + [p.seen + (p.seen.endsWith('…') ? '' : '.'), p.has, p.states, p.does, p.data][i]).join('\n')); }
fs.writeFileSync('../../COMPONENTS.md', md.join('\n\n') + '\n');
