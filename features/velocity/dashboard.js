import { gatherPredictionHistory, savedEffort, effortText, ratingText } from './services/workout.js';
import { analyze, benchmark, matches, targets, targetKey } from './services/analytics.js';
import { currentProfiles } from '../predict/services/strength.js';
import { predictionsForSet } from './services/predictions.js';
import { measuredMaxima } from '../predict/services/history.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = (x,d=2) => Number.isFinite(x) ? x.toFixed(d) : '—';
const pct = x => Number.isFinite(x) ? num(x,1)+'%' : '—';
const signed = x => (x > 0 ? '+' : '') + pct(x);
const date = t => t == null ? 'No date' : new Date(t).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'2-digit'});
const load = r => r.set.loadKg == null ? 'Load unknown' : r.set.loadKg+' kg';
const session = r => r.set.sessionId || r.set.recordId || r;
const setup = r => [r.set.exercise.variant,r.set.equipmentKey,r.set.loadConvention,r.set.point.measured || r.set.point.target,r.set.source,r.set.measurementVersion,r.set.calibrationVersion,r.set.captureSetup,r.set.protocol].filter(Boolean).join(' · ') || 'Unknown setup';
const panel = (title,html) => `<section class="panel"><h2>${esc(title)}</h2>${html}</section>`;
const stats = items => `<div class="stats">${items.map(([k,v])=>`<small>${esc(k)}<b>${esc(v)}</b></small>`).join('')}</div>`;
const tabs = {overview:'Overview',sets:'Sets',progress:'Progress',profile:'Profile'};
const distinct = xs => [...new Set(xs)];
let data=[], exercise, variant, selected, focused, rep, anchor, days=28, baselineDays=90;
let actions=[], charts=[];
function select(label,items,value,fn,describe=String) {
  const id=actions.push(i=>fn(items[i]))-1;
  return `<label>${label}<select data-filter="${id}">${items.map((v,i)=>`<option value="${i}" ${v===value?'selected':''}>${esc(describe(v,i))}</option>`).join('')}</select></label>`;
}

function chart(points,unit,{fit,choose,active}={}) {
  const rows=points.filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
  if (!rows.length) return '<p>No matching measurements in this range.</p>';
  const id=charts.push({rows,choose})-1;
  const xs=rows.map(p=>p.x), ys=rows.map(p=>p.y);
  const x0=Math.min(...xs), x1=Math.max(...xs), y1=Math.max(...ys,0.01)*1.12;
  const x=v=>x1===x0?174:40+264*(v-x0)/(x1-x0), y=v=>135-121*v/y1;
  const axis=v=>fit!==undefined?v+' kg':date(v);
  const line=fit ? fit.loadRange.map(v=>[x(v),y(fit.a+fit.b*v)]) : rows.map(p=>[x(p.x),y(p.y)]);
  return `<div class="chart" data-chart="${id}"><svg viewBox="0 0 320 164" aria-label="${unit}">
    ${[0,0.5,1].map(f=>`<path d="M38 ${y(y1*f)}H309" stroke="currentColor" opacity=".13"/><text x="0" y="${y(y1*f)+4}">${num(y1*f,unit==='kg'?0:2)}</text>`).join('')}
    <text x="36" y="156">${axis(x0)}</text>${x1===x0?'':`<text x="308" text-anchor="end" y="156">${axis(x1)}</text>`}
    ${fit===null?'':`<polyline points="${line.join(' ')}" fill="none" stroke="var(--accent)" stroke-width="1.8"/>`}
    ${rows.map((p,i)=>`<circle data-i="${i}" tabindex="0" role="button" class="${active && active===p.row?'active':''}" aria-label="${esc(p.label)}" cx="${x(p.x)}" cy="${y(p.y)}" r="6"><title>${esc(p.label)}</title></circle>`).join('')}
    </svg><output class="caption">${esc((rows.find(p=>active && p.row===active)||rows.at(-1)).label)}</output></div>`;
}
function series(rows,weight=false,options) {
  return chart(rows.map(r=>({row:r,x:r.set.at,y:weight?r.set.loadKg:r.velocity,
    label:date(r.set.at)+' · '+load(r)+' · '+num(r.velocity)+' m/s'})),weight?'kg':'m/s',options);
}

function analysis(r,sets) {
  const {set,valid,physical,mixed,best,reference}=r;
  const current=rep || set.reps.at(-1);
  const limit=r.record.vlThreshold?.thresholdPct;
  const top=best?.mcv || Math.max(0.01,...valid.map(v=>v.mcv));
  const prev=sets.find(a=>a.key && a.key===r.key && a.set.at<set.at && a.set.loadKg===set.loadKg && a.set.setType===set.setType);
  const bars=set.reps.map(v=>{
    const ok=valid.includes(v);
    const uncertain=!ok && physical && v.mcv && v.full && v.qualityClass==='elevated';
    return `<button data-rep="${v.index}" aria-pressed="${current===v}" aria-label="Rep ${v.index}, ${ok?num(v.mcv)+' m/s':esc(v.why.join(', ')||'Unavailable')}">
      ${ok?num(v.mcv):uncertain?'≈'+num(v.mcv):'×'}<i class="${uncertain?'uncertain':''}" style="height:${ok||uncertain?Math.min(110,110*v.mcv/top):0}px"></i>${v.index}</button>`;
  }).join('');
  const line=limit>0 && limit<100 && best && r.end!=null ? `<em style="bottom:${22+110*(1-limit/100)}px"></em>`:'';
  const detail=current ? panel('Rep '+current.index,`<p>${esc(current.why.join(' · ') || current.qualityClass || 'Recorded')} · ${esc(set.point.measured || set.quantity || 'Unknown tracking point')}</p>`+
    stats([[physical?'Rep speed (m/s)':'Relative speed',num(physical?current.mcv:current.rel)],['Live loss',pct(r.perRep.find(p=>p.index===current.index)?.vlPct)],
      ['Distance (m)',num(current.rom,3)],['Range change',reference&&current.rom?signed(100*(current.rom/reference.rom-1)):'—'],
      ['Lifting (s)',num(current.concentricSec)],['Lowering (s)',num(current.eccentricSec)],['Pause (s)',num(current.pauseSec)],['Start (s)',num(current.t)]])+
      (r.record.reviewId?`<a href="calibrate.html?edit=${encodeURIComponent(r.record.reviewId)}">Open calibration review</a>`:'')):'';
  const effort=[effortText(savedEffort(r.record)),ratingText(r.record.reportedEffort)].filter(Boolean).join(' · ');
  return panel('Rep speeds',select('Recorded set',sets,r,v=>{focused=v;rep=null;},(v,i)=>`Set ${v.set.setNumber??i+1} · ${load(v)}`)+
    (effort?`<p>${esc(effort)}</p>`:'')+
    `<p>Tap a rep for details · m/s · ${valid.length} of ${set.reps.length} usable${line?' · '+limit+'% loss target':''}</p>
    <div class="rep-scroll"><div class="reps">${bars}${line}</div></div>`+
    (mixed?'<p>Load changed. Only individual reps are shown.</p>':stats([['First',num(r.first?.mcv)],['Best',best?'#'+best.index+' · '+num(best.mcv):'—'],['Final',num(r.final?.mcv)],['Mean',num(r.mean,3)],['End loss',pct(r.end)],['Maximum loss',pct(r.maximum)],...(prev?.best && best?[['Decline from set '+(sets.indexOf(prev)+1),signed(100*(1-best.mcv/prev.best.mcv))]]:[])]))+
    (!physical?'<p>Speed in m/s is unavailable. Relative speed is shown when recorded.</p>':'')+
    (!reference?'<p>No reference rep to compare distance.</p>':'')+
    (valid.length!==set.reps.length||set.missed?'<p>Incomplete coverage. Striped estimates and excluded reps do not count toward best or final speed.</p>':'')+
    (!r.complete||valid.length<2?'<p>Use these speeds as a guide. Fatigue estimates need a complete set with consistent effort.</p>':''))+detail;
}

function settings(name) {
  const t=targets(localStorage,name);
  return `<details class="panel"><summary>Camera feedback</summary><form id="targets"><div class="settings">
    ${[['loss','Speed loss alert (%)'],['low','Minimum (m/s)'],['high','Maximum (m/s)']].map(([k,l])=>`<label>${l}<input name="${k}" type="number" step="0.01" min="0.01" ${k==='loss'?'max="99.99"':''} value="${t[k]??''}"></label>`).join('')}
    </div><p>Choose a loss alert or a speed range for your next ${esc(name)} set. Leave blank to turn off. Programme limits take priority.</p>
    <button class="action">Save targets</button><output role="status"></output></form></details>`;
}

function render() {
  actions=[]; charts=[];
  const hash=location.hash.slice(1);
  const tab=Object.hasOwn(tabs,hash)?hash:({measure:'sets',perform:'progress',predict:'profile'}[hash]||'overview');
  $('seg').innerHTML=Object.entries(tabs).map(([k,v])=>`<button data-tab="${k}" class="${tab===k?'on':''}" aria-current="${tab===k?'page':'false'}">${v}</button>`).join('');
  if (!data.length) {
    $('filters').innerHTML='';
    $('section').innerHTML=`<section class="panel welcome">
      <div class="speed-icon" aria-hidden="true"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M6 34a19 19 0 1 1 36 0M24 10v4M11 17l3 3M37 17l-3 3M24 29l7-9"/><circle cx="24" cy="29" r="2"/></svg></div>
      <h2>No tracked sets yet</h2><p>Record a set to see how fast you lift and where you slow down.</p>
      <ol><li>Open a workout in Train.</li><li>Choose an exercise and tap the camera.</li><li>Record and save your set, then return here.</li></ol>
      <a class="primary" href="workouts.html">Open Train</a></section>`;
    return;
  }
  const names=distinct(data.map(r=>r.record.exercise));
  if (!names.includes(exercise)) exercise=names.at(-1);
  const own=data.filter(r=>r.record.exercise===exercise);
  const variants=distinct(own.map(setup));
  if (!variants.includes(variant)) variant=setup(own.at(-1));
  const all=own.filter(r=>setup(r)===variant);
  const end=all.at(-1).set.at;
  const rows=all.filter(r=>!days || end-r.set.at<=days*864e5);
  const sessions=distinct(rows.map(session)).reverse();
  if (!sessions.includes(selected)) selected=sessions[0];
  const sets=rows.filter(r=>session(r)===selected);
  const last=sets.at(-1);
  if (!sets.includes(focused)) { focused=last;rep=null; }
  if (!rows.includes(anchor)) anchor=sets[0];
  const expanded=$('filters').querySelector('details')?.open;
  const sessionLabel=v=>{
    const r=rows.find(a=>session(a)===v);
    return date(r.set.at)+(r.set.at && rows.some(a=>session(a)!==v && date(a.set.at)===date(r.set.at))?' · '+new Date(r.set.at).toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit',hour12:false}):'');
  };
  const rangeLabel=v=>v?v/7+' weeks':'All time';
  $('filters').innerHTML=select('Exercise',names,exercise,v=>{exercise=v;variant=selected=anchor=null;})+
    select('Session',sessions,selected,v=>{selected=v;anchor=null;},sessionLabel)+
    `<details class="more" ${expanded?'open':''}><summary><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 6h4m4 0h8M2 14h8m4 0h4"/><circle cx="8" cy="6" r="2"/><circle cx="12" cy="14" r="2"/></svg>Filters<span>${rangeLabel(days)}</span></summary><div class="options">`+
    select('Setup',variants,variant,v=>{variant=v;selected=anchor=null;},(v,i)=>variants.length>1?(i+1)+' · '+v:v)+
    select('History',[28,84,0],days,v=>{days=v;anchor=null;},rangeLabel)+
    `<small>${esc(variant)}</small></div></details>`;
  let html='';
  const note=`<p class="source">Tracking · ${esc(last.set.point.measured || last.set.quantity || 'Tracking point unknown')} · ${last.set.scale.referenceValidated?'Reference checked':'Unverified camera estimate'}</p>`;
  if(tab==='sets') html=analysis(focused,sets);
  if(tab==='progress') {
    const matched=rows.filter(r=>r===anchor||matches(anchor,r));
    const b=benchmark(anchor,all,baselineDays);
    html=panel('Weight over time · kg','<p>Tap a point or choose a set to compare similar lifts.</p>'+series(rows,true,{active:anchor,choose:r=>{anchor=r;}})+
      select('Compare',rows,anchor,v=>{anchor=v;},(r,i)=>`${date(r.set.at)} · ${load(r)} · set ${r.set.setNumber??i+1}`))+
      panel('Speed at this weight · m/s',series(matched,false,{active:anchor})+'<p>Fastest of the first three valid reps at '+esc(load(anchor))+'.</p>')+
      panel('How you compare',select('Prior history',[28,90,180,365],baselineDays,v=>{baselineDays=v;},v=>v+' days')+
        stats([['Selected (m/s)',num(anchor.velocity)],['Prior sessions',b.sessions],['Median (m/s)',num(b.baseline)],['Change',signed(b.changePct)]])+
        (!anchor.key?'<p>Record the setup, how you count the weight and the lifting protocol. Use complete reps and aim to lift quickly.</p>':b.sessions<5?'<p>Five earlier matched sessions are needed.</p>':!b.band?'<p>We need more consistent readings to tell if this change is unusual.</p>':
          `<p>Usual range ${num(b.baseline-b.band)}–${num(b.baseline+b.band)} m/s · ${b.pr?'Same-load PR in this window':anchor.velocity>b.baseline+b.band?'Above usual':anchor.velocity<b.baseline-b.band?'Below usual':'Within usual variation'}</p>`));
  }
  if(tab==='overview'||tab==='profile') {
    const prior=all.filter(r=>r.set.at<=last.set.at && r.key && r.key===last.key);
    const pred=last.key && last.set.scale.referenceValidated ? predictionsForSet(last.record,prior.map(r=>r.record),{experimental:false,measuredMaxima:measuredMaxima(localStorage)}) : null;
    const estimate=(item,unit)=>item?.status==='available' && item.range ? `${num(item.range[0],1)}–${num(item.range[1],1)} ${unit}`:'—';
    const e=estimate(pred?.oneRm,'kg');
    const personal=savedEffort(last.record);
    const why=pred?.oneRm.status==='available' ? 'Personal load–velocity estimate with uncertainty.' : pred?.oneRm.reason || 'To estimate your max, we need verified speed readings and a tested personal profile.';
    if(tab==='overview') {
      const best=sets.reduce((a,r)=>(r.best?.mcv||0)>(a.best?.mcv||0)?r:a,last);
      const first=sets[0], b=benchmark(first,all,baselineDays);
      const spark=best.set.reps.map(v=>`<i class="${v===best.best?'peak':''}" style="height:${best.valid.includes(v)&&best.best?Math.max(4,Math.round(100*v.mcv/best.best.mcv)):0}%"></i>`).join('');
      html=`<section class="panel highlight">
        <div class="lead"><div><h2>Best rep</h2><strong>${num(best.best?.mcv)} ${best.best?'<span>m/s</span>':''}</strong>
        <small>${best.best?'Set '+esc(best.set.setNumber??sets.indexOf(best)+1)+' · Rep '+best.best.index+' · '+esc(load(best)):'No usable rep speed this session'}</small></div>
        ${best.best?'<div class="spark" aria-hidden="true">'+spark+'</div>':''}</div>
        ${stats([['Sets',sets.length],['Usable reps',sets.reduce((n,s)=>n+s.valid.length,0)],['Final-set loss',pct(last.end)]])}
        <button class="open-set" data-tab="sets" id="latest">View final set <span aria-hidden="true">›</span></button>
        </section>`+
        panel('Recent speed', '<p>Fastest of the first three valid reps per set, in m/s. Weights may vary.</p>'+series(rows)+
          (last.valid.length<2||!last.complete?'<p>Too few consistent reps to assess fatigue in the final set.</p>':''))+
        panel('Session insights',stats([['Same-load change',signed(b.changePct)],['Estimated one-rep max',e]])+
          (b.changePct==null?'<p>Compare your first set after five matching sessions at '+esc(load(first))+'.</p>':'')+
          (e==='—'?'<p>'+esc(why)+'</p>':'')+'<button class="action" data-tab="progress">See progress →</button>');
    } else {
      const profile=last.key && currentProfiles(prior.map(r=>r.set)).get(last.key);
      const fit=profile?.status==='available' && profile.distinctLoads>=3 && !profile.needsReview ? profile:null;
      const points=profile?.points || rows.filter(r=>r.velocity && r.set.loadKg>0 && r.set.at<=last.set.at && (!last.key || last.key===r.key)).map(r=>({loadKg:r.set.loadKg,velocity:r.velocity,at:r.set.at}));
      html=panel('Speed by weight · m/s',chart(points.map(p=>({x:p.loadKg,y:p.velocity,label:date(p.at)+' · '+p.loadKg+' kg · '+num(p.velocity)+' m/s'})),'m/s',{fit})+
        `<p>${distinct(points.map(p=>p.loadKg)).length} weights recorded · ${fit?'Fitted within the observed range. Residual error '+num(fit.s,3)+' m/s.':'In Train, mark calibration sets at three or more different weights below your max. Keep the setup consistent, rest between sets and aim to lift quickly.'}</p><a class="action" href="workouts.html">Open Train</a>`)+
        panel('Personal estimates',stats([['Estimated one-rep max',e],['% of one-rep max',estimate(pred?.relativeIntensity,'%')],['Estimated reps left',effortText(personal)||estimate(pred?.rir,'reps')],['Reported effort',ratingText(last.record.reportedEffort)||'—']])+
          `<p>${esc(why)}</p>${personal?.state==='calibrated'||pred?.rir.status==='available'?'':'<p>Until we can estimate reps left, log your own rating in Train.</p>'}`);
    }
  }
  $('section').innerHTML=html+note+settings(exercise);
}

function refresh() {
  try {
    const account=window.Auth?.localSession();
    const ids=[account?.user?.id,account?.id,account?.email,localStorage.getItem('arete_owner')].filter(Boolean).map(id=>String(id).toLowerCase());
    data=gatherPredictionHistory(localStorage).filter(r=>r.exercise && !r.synthetic && (!r.userId || ids.includes(String(r.userId).toLowerCase()))).map(analyze);
    render();
  } catch(e) {
    console.error(e); $('filters').innerHTML=''; $('section').textContent='Unable to load measurements. Your saved sets are unchanged.';
  }
}
document.addEventListener('change',e=>{
  const i=e.target.dataset.filter;
  if(i!=null){actions[i](+e.target.value);render();}
});
function point(e,activate=false) {
  const dot=e.target.closest('circle[data-i]');
  if (!dot) return;
  const chart=dot.closest('[data-chart]'), {rows,choose}=charts[chart.dataset.chart], p=rows[dot.dataset.i];
  chart.querySelector('output').textContent=p.label;
  for(const el of chart.querySelectorAll('circle')) el.classList.toggle('active',el===dot);
  if(activate && choose){choose(p.row);render();}
}
document.addEventListener('focusin',e=>point(e));
document.addEventListener('mouseover',e=>point(e));
document.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key)&&e.target.matches('circle[data-i]')){e.preventDefault();point(e,true);}});
document.addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(button?.dataset.tab){
    if(button.id==='latest')focused=rep=null;
    location.hash=button.dataset.tab;
    window.scrollTo(0,0);
  } else if(button?.dataset.rep){
    rep=focused.set.reps[+button.dataset.rep-1];
    const left=document.querySelector('.rep-scroll').scrollLeft;
    render();
    document.querySelector('.rep-scroll').scrollLeft=left;
    document.querySelector('[data-rep][aria-pressed=true]').focus({preventScroll:true});
  } else point(e,true);
});
document.addEventListener('submit',e=>{
  if(e.target.id!=='targets')return;
  e.preventDefault();
  const form=e.target, out=form.querySelector('output');
  const values=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v===''?null:Number(v)]));
  if((values.low==null)!==(values.high==null)||values.low>values.high){out.textContent='Enter both speeds in ascending order.';return;}
  try {localStorage.setItem(targetKey(exercise),JSON.stringify(values));out.textContent='Saved';}
  catch {out.textContent='Could not save targets.';}
});
window.addEventListener('hashchange',render);
window.addEventListener('storage',refresh);
window.addEventListener('arete:remote-change',refresh);
window.addEventListener('pageshow',refresh);
refresh();
