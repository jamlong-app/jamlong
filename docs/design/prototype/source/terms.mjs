// Writes ../Terms.dc.html: the words on screen, old and new, and how things move. Run: node terms.mjs
process.chdir(import.meta.dirname);
import fs from 'fs';
// [heading, [[now, new, what it says when pointed at], ...]]. A star marks a word that is only in the studio, not in this prototype.
const WORDS = [
  ['What flows', [['Order', 'Entity', 'Anything that moves through the model: an order, a patient, a part, a call'], ['Order type', 'Entity type', 'Its colour and its own values'], ['Rush order', 'High priority', 'A yes or no on each entity'], ['order.lines', 'entity.lines', 'In formulas and scripts. Saved models are changed when they are opened']]],
  ['Queues and routing', [['Goes first', 'Ranking rule', 'Which waiting entity is served next'], ['First come', 'FIFO (first in, first out)', ''], ['Newest first', 'LIFO (last in, first out)', ''], ['Highest priority', 'Largest priority', ''], ['Rush first', 'High priority first', ''], ['Lowest or highest value *', 'Smallest or largest attribute value', ''], ['Max waiting, in', 'Queue capacity', 'The most entities that can wait here'], ['Max waiting, out', 'Buffer capacity', 'The most that can wait in OUT'], ['Send to, Choose by', 'Routing rule', 'How each entity gets its exit'], ['Take turns', 'Round robin', ''], ['First with space', 'First available', ''], ['By chance', 'By probability', ''], ['Give up after *', 'Renege after', 'How long an entity waits before it leaves the queue'], ['Then go to *', 'Renege to', 'Where it goes then']]],
  ['Processing and resources', [['Time each', 'Processing time, Delay time', 'In a Service, in a Delay'], ['Workers, Slots, At once', 'Capacity', 'How many at the same time'], ['Setup', 'Setup time', ''], ['Orders in one', 'Batch size', ''], ['How many, in Seize', 'Units to seize', ''], ['Interrupt work *', 'Preemption', 'None, Resume later, Restart later'], ['Runs for *', 'Uptime', 'Time between failures'], ['Takes *', 'Time to repair', ''], ['Goes next to *', 'Dispatching rule', 'Which job a vehicle takes next']]],
  ['Arrivals', [['At a time', 'Entities per arrival', ''], ['Rush share', 'High-priority share', ''], ['Start after', 'First arrival', 'From the start of the run'], ['Stop after', 'Maximum arrivals', '']]],
  ['Distributions', [['Variation', 'Distribution', ''], ['None', 'Constant', 'One value'], ['Often short', 'Exponential', 'Often short'], ['Between two', 'Uniform', 'Between two'], ['Mostly near one', 'Triangular', 'Mostly near one'], ['Around the average', 'Normal', 'Bell shape'], ['Long tail', 'Lognormal', 'Long tail'], ['Several steps', 'Erlang', 'Several phases'], ['Ageing', 'Weibull', 'Until it fails'], ['By chance', 'Poisson', 'Random count'], ['Own values', 'Empirical', 'From a list'], ['Average, Spread', 'Mean, Standard deviation', ''], ['Shortest, Usual, Longest', 'Minimum, Mode, Maximum', '']]],
  ['Results', [['Average time to finish', 'Average time in system', ''], ['Orders finished', 'Entities completed', ''], ['Workers busy', 'Utilisation', ''], ['Most orders waiting', 'Maximum queue length', ''], ['Half below, 95% below', 'Median, 95th percentile', ''], ['Gave up *', 'Reneged', ''], ['Runs of each *', 'Replications', ''], ['Leave out first *', 'Warm-up period', 'Left out of the results']]],
  ['Costs', [['Worker hour', 'Cost per hour', 'One unit of capacity for an hour'], ['Each order', 'Cost per entity', ''], ['Order hour', 'Holding cost', 'One entity here for an hour'], ['Only at work', 'Only while busy', '']]],
  ['Sections and places', [['Property', 'General', ''], ['Incoming, Work, Outgoing', 'Input queue, Processing, Output', ''], ['Inputs', 'Parameters', ''], ['Across, Down', 'Location (x, y)', 'One field']]],
];
const MOTION = [['Button, chip or day pressed', '50 ms down, 120 ms back', 'Shrinks a little under the pointer'], ['Menu, tooltip, pop-up opens', '140 ms', 'Fades in and grows from the place where it opened'], ['Menu or pop-up closes', 'At once here, 90 ms in the studio', ''], ['Moving along the menu bar while a menu is open', 'At once', 'As in desktop apps'], ['Tabs, and the 3D or Plan switch', '200 ms', 'One highlight slides to the chosen side'], ['Section or bottom panel opens', '160 ms', 'The content fades in and settles'], ['Window, such as the logic editor', '200 ms', 'The background dims at the same time'], ['3D or Plan, Fit, zoom, turn', '280 ms', 'The view glides, from wherever it is'], ['Dragging, turning by hand, the run itself', 'Follows at once', 'Never delayed or smoothed'], ['When the system asks for less motion', 'None', 'Everything changes at once']];
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const table = (heads, rows, wide) => `<table style="width: 100%; border-collapse: collapse; table-layout: fixed"><thead><tr>${heads.map((h, i) => `<th scope="col" style="width: ${wide[i]}; padding: 0 12px 4px 0; text-align: left; font-weight: 500; color: #5a5d54">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td style="padding: 5px 12px 5px 0; border-top: 1px solid #cfd0c8; vertical-align: top${i === 1 ? '; font-weight: 600' : ''}${i === 2 ? '; color: #4d5048' : ''}">${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const part = (title, body) => `<section style="break-inside: avoid; margin: 0 0 26px"><h2 style="margin: 0 0 8px; font-size: 18px; line-height: 1.25; font-weight: 600">${title}</h2>${body}</section>`;
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Jamlong: words and motion</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&display=swap">
<style>
body{margin:0}
</style>
</helmet>
<div style="box-sizing: border-box; width: 1440px; min-height: 100vh; padding: 44px 32px 20px; background: #f3f3ef; color: #1d1f1b; font-family: Barlow, 'Segoe UI', sans-serif; font-size: 15px; line-height: 1.35">
<h1 style="margin: 0; font-size: 26px; line-height: 1.2; font-weight: 600">Words and motion</h1>
<p style="margin: 4px 0 28px; max-width: 860px; color: #4d5048">Settings and results use the words of simulation textbooks. The plain explanation stays in the tooltip, and searching in Definitions still finds the everyday word. Names inside a model, such as Picking or Rush order?, belong to its author and do not change. A star marks a setting that is in the studio but not in this prototype.</p>
<div style="columns: 2; column-gap: 48px">${WORDS.map(([t, rows]) => part(t, table(['Now', 'New', 'Tooltip or note'], rows, ['32%', '34%', '34%']))).join('\n')}
${part('How things move', table(['What', 'How long', 'How'], MOTION, ['38%', '26%', '36%']))}</div>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script>
class Component extends DCLogic { renderVals() { return {}; } }
</script>
</body>
</html>
`;
fs.writeFileSync('../Terms.dc.html', page);
