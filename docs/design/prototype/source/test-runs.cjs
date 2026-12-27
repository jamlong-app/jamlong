process.chdir(__dirname);
const h=require('fs').readFileSync('../Main.dc.html','utf8');const js=h.split(/data-dc-script[^\n]*>\n/)[1].split('</script>')[0];
global.DCLogic=class{constructor(p){this.props=p||{}}setState(u){const n=typeof u==='function'?u(this.state):u;if(n)this.state={...this.state,...n}}};
global.window={};const X=new Function(js+';return {Component,places,lane,long,span,stamp,clock,ofDay,simulate,geo,camera,parts,day:()=>DAY}')();
let bad=0;const ok=(n,c,x)=>{if(!c)bad++;console.log((c?'ok   ':'FAIL ')+n,x===undefined?'':x)};
const el={clientWidth:900,clientHeight:560,offsetWidth:900,offsetHeight:560,getBoundingClientRect:()=>({left:0,top:0,width:900,height:560})};
const mk=(p)=>{const c=new X.Component(p||{});c.ws.current=el;c.root.current={...el,focus(){},querySelector:()=>null};return c};
const ev=(x,y,o)=>({button:0,clientX:x,clientY:y,currentTarget:{},preventDefault(){},stopPropagation(){},...o});
const R=(c)=>c.renderVals(),runs=(c)=>{c.setState({tab:'runs',bottom:true});return R(c)};
{const c=mk();let v=R(c);ok('starts part-way, with an ID',/^[0-9a-f]{7}$/.test(v.sceneId)&&v.sceneNow==='Two pickers'&&v.statusText==='Paused'&&v.modelName==='Order fulfilment',v.sceneId);
 v=runs(c);ok('three rows, newest first',v.runRows.length===3&&v.runRows[0].state==='Paused'&&v.runRows[2].name==='One picker'&&v.runRows[2].diff==='First run',v.runRows.map(r=>[r.at,r.id,r.name,r.diff,r.done,r.avg,r.state].join(' | ')));
 ok('live run cannot be replayed',v.noReplay);const id=v.sceneId;c.play();c.stop();ok('continue keeps the ID',R(c).sceneId===id);c.finish();v=R(c);ok('finished keeps the ID',v.sceneId===id&&c.state.runs.length===3&&v.statusText==='Finished'&&v.hasTable&&v.nowId===id);
 c.scrub(100);ok('looking back hides no history',c.state.runs.length===3&&R(c).noTable);c.scrub(480);ok('dragging to the end twice adds nothing',c.state.runs.length===3&&R(c).hasTable);
 c.play();c.stop();ok('a new run has a new ID',R(c).sceneId!==id&&runs(c).runRows.length===4);
 // rename
 v=R(c);v.runRows[1].rename();ok('rename opens',R(c).runRows[1].edit&&R(c).runNameValue==='Two pickers');R(c).setRunName({target:{value:'  Day shift '}});R(c).runNameKey({key:'Enter',preventDefault(){}});v=R(c);ok('rename reaches every run of it',v.runRows.filter(r=>r.name==='Day shift').length===3&&v.sceneNow==='Day shift');
 v.runRows[1].rename();R(c).setRunName({target:{value:''}});R(c).runNameKey({key:'Enter',preventDefault(){}});ok('empty name refused',R(c).sceneNow==='Day shift');R(c).runRows[1].rename();R(c).setRunName({target:{value:'zzz'}});R(c).runNameKey({key:'Escape',preventDefault(){}});R(c).runNameDone();ok('escape drops it',R(c).sceneNow==='Day shift');
 // edits
 const o=c.state.doc;c.setField('o2','staff','4');v=R(c);ok('an edit is a new scenario',v.sceneNow==='Scenario 3',v.sceneNow);c.rush();v=R(c);ok('what changed',v.runRows[0].diff.includes('2 → 4'),v.runRows[0].diff);
 // replay
 const old=v.runRows.find(r=>r.name==='One picker'),n=c.state.runs.length,sim=c.state.runs.find(q=>q.id===old.id).sim;old.pick();ok('selected',R(c).runRows.find(r=>r.id===old.id).on==='yes'&&!R(c).noReplay);R(c).replayRun();c.stop();v=R(c);ok('replay brings the model back',c.state.doc.nodes.find(q=>q.id==='o2').v.staff==='1'&&c.state.t===0&&c.state.playing&&v.sceneId===old.id&&v.sceneNow==='One picker'&&v.barText.includes(old.id),v.barText);
 c.finish();ok('replay gives the same results, no new row',c.state.runs.length===n&&R(c).kpis[3].now===old.done&&R(c).kpis[0].now===old.avg);
 ok('same model, same results',JSON.stringify(X.simulate(c.state.doc).kpi)===JSON.stringify(sim.kpi));c.rerun(old.id);c.halt();ok('stopping a replay keeps the finished run',c.state.runs.find(q=>q.id===old.id).end===null&&c.state.runs.length===n);
 c.rerun(old.id);c.scrub(50);c.setField('o2','staff','3');ok('editing a replay is a new run',R(c).sceneId!==old.id&&R(c).sceneNow!=='One picker');c.stop();c.travel(true);c.travel(true);ok('undo returns the edited model',c.state.doc.nodes.find(q=>q.id==='o2').v.staff==='4');}
{const c=mk();c.halt();c.scrub(300);const id=R(c).sceneId;c.finish();ok('a stopped run can be completed',c.state.runs.length===3&&c.state.runs[2].id===id&&c.state.runs[2].end===null);c.renderVals().keys;c.setField('o2','staff','9 x');let v=R(c);ok('one error',v.statusText==='1 error',v.statusText);c.travel(true);ok('ready again',R(c).statusText==='Ready'&&R(c).hasTable&&R(c).sceneId===id,R(c).sceneId);
 c.add('gate');c.travel(true);const w=c.state.doc;c.commit({...w,nodes:w.nodes.map(q=>q.id==='o4'?{...q,kind:'gate',v:{...q.v}}:q)},'',{});v=R(c);console.log('     status with an unfinished object:',v.statusText);}
{const c=mk({startWith:'empty'});let v=R(c);ok('empty model',v.statusText==='No objects yet'&&v.sceneId==='not run yet'&&runs(c).noRunRows&&v.modelName==='New model');}
{const c=mk({startWith:'warehouse'});c.rush();ok('blocked orders are not model warnings',R(c).statusText==='Finished',R(c).statusText);for(let i=0;i<40;i++)c.rush();ok('long history',c.state.runs.length===30&&new Set(c.state.runs.map(q=>q.id)).size===30);}
console.log(bad+' FAILED');
