// Rebuilds the prototype pages, the component sheets and COMPONENTS.md. Run: node build.mjs
import fs from 'node:fs';
process.chdir(import.meta.dirname);
const join = (files) => files.map((f) => fs.readFileSync(f, 'utf8')).join('') + '</script>\n</body>\n</html>\n';
fs.writeFileSync('../Main.dc.html', join(['h3.part', 'b3.part', 'models.js', 'about.js', 'days.js', 'spread.js', 'spec.js', 'logic.js', 'sim.part', 'app.js', 'ui.js']));
fs.writeFileSync('../Library.dc.html', join(['lib.html', 'models.js', 'about.js', 'libapp.js']));
await import('./components.mjs');
