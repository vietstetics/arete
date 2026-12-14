import { gatherPredictionHistory } from './services/workout.js';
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
    ${rows.map((p,i)=>`<circle data-i="${i}" tabindex="0" role="button" class="${active===p.row?'active':''}" aria-label="${esc(p.label)}" cx="${x(p.x)}" cy="${y(p.y)}" r="6"><title>${esc(p.label)}</title></circle>`).join('')}
    </svg><output class="caption">${esc((rows.find(p=>p.row===active)||rows.at(-1)).label)}</output></div>`;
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
    stats([[physical?'Recorded MCV (m/s)':'Relative speed',num(physical?current.mcv:current.rel)],['Live loss',pct(r.perRep.find(p=>p.index===current.index)?.vlPct)],
      ['Displacement (m)',num(current.rom,3)],['vs reference',reference&&current.rom?signed(100*(current.rom/reference.rom-1)):'—'],
      ['Concentric (s)',num(current.concentricSec)],['Eccentric (s)',num(current.eccentricSec)],['Pause (s)',num(current.pauseSec)],['Start (s)',num(current.t)]])+
      (r.record.reviewId?`<a href="calibrate.html?edit=${encodeURIComponent(r.record.reviewId)}">Open calibration review</a>`:'')):'';
  return panel('Set analysis',select('Recorded set',sets,r,v=>{focused=v;rep=null;},(v,i)=>`Set ${v.set.setNumber??i+1} · ${load(v)}`)+
    `<p>Mean concentric velocity · m/s · ${valid.length} of ${set.reps.length} usable${line?' · '+limit+'% loss target':''}</p>
    <div class="rep-scroll"><div class="reps">${bars}${line}</div></div>`+
    (mixed?'<p>Load changed. Only individual reps are shown.</p>':stats([['First',num(r.first?.mcv)],['Best',best?'#'+best.index+' · '+num(best.mcv):'—'],['Final',num(r.final?.mcv)],['Mean',num(r.mean,3)],['End loss',pct(r.end)],['Maximum loss',pct(r.maximum)],...(prev?[['Decline from set '+(sets.indexOf(prev)+1),signed(100*(1-best.mcv/prev.best.mcv))]]:[])]))+
    (!physical?'<p>No physical MCV measurement. Relative speed is shown where recorded.</p>':'')+
    (!reference?'<p>No qualified range reference.</p>':'')+
    (valid.length!==set.reps.length||set.missed?'<p>Incomplete coverage. Striped estimates and excluded reps do not count toward best or final speed.</p>':'')+
    (!r.complete||valid.length<2?'<p>Descriptive measurements only. Fatigue interpretation needs complete, consistent maximal-intent reps.</p>':''))+detail;
}

function settings(name) {
  const t=targets(localStorage,name);
  return `<details class="panel"><summary>Live feedback targets</summary><form id="targets"><div class="settings">
    ${[['loss','Loss cue (%)'],['low','Minimum (m/s)'],['high','Maximum (m/s)']].map(([k,l])=>`<label>${l}<input name="${k}" type="number" step="0.01" min="0.01" ${k==='loss'?'max="99.99"':''} value="${t[k]??''}"></label>`).join('')}
    </div><p>Applies to ${esc(name)} on the next capture. A programme limit takes priority. Leave blank to turn off. Sound can be muted in the camera.</p>
    <button class="action">Save targets</button><output role="status"></output></form></details>`;
}

function render() {
  actions=[]; charts=[];
  const hash=location.hash.slice(1);
  const tab=Object.hasOwn(tabs,hash)?hash:({measure:'sets',perform:'progress',predict:'profile'}[hash]||'overview');
  $('seg').innerHTML=Object.entries(tabs).map(([k,v])=>`<button data-tab="${k}" class="${tab===k?'on':''}" aria-current="${tab===k?'page':'false'}">${v}</button>`).join('');
  if (!data.length) {
    $('filters').innerHTML='';
    $('section').innerHTML=panel('No tracked sets yet','<p>Record a set with the camera in Train to see your rep speeds and progress.</p><a class="action" href="workouts.html">Open Train</a>');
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
  $('filters').innerHTML=select('Exercise',names,exercise,v=>{exercise=v;variant=selected=anchor=null;})+
    select('Variant & setup',variants,variant,v=>{variant=v;selected=anchor=null;})+
    select('Range',[28,84,0],days,v=>{days=v;anchor=null;},v=>v?v/7+' weeks':'All time')+
    select('Session',sessions,selected,v=>{selected=v;anchor=null;},v=>{
      const r=rows.find(a=>session(a)===v);
      return date(r.set.at)+(r.set.at?' · '+new Date(r.set.at).toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit'}):'');
    });
  let html='';
  const note=`<p class="caption">${esc(last.set.point.measured || last.set.quantity || 'Tracking point unknown')} · ${last.set.scale.referenceValidated?'Reference checked':'Camera estimate · validation pending'}</p>`;
  if(tab==='sets') html=analysis(focused,sets);
  if(tab==='progress') {
    const matched=rows.filter(r=>r===anchor||matches(anchor,r));
    const b=benchmark(anchor,all,baselineDays);
    html=panel('Load · kg','<p>Select a weight to compare the same setup and protocol.</p>'+series(rows,true,{active:anchor,choose:r=>{anchor=r;}})+
      select('Compare',rows,anchor,v=>{anchor=v;},(r,i)=>`${date(r.set.at)} · ${load(r)} · set ${r.set.setNumber??i+1}`))+
      panel('Same-load speed · m/s',series(matched,false,{active:anchor})+'<p>Fastest of the first three valid reps at '+esc(load(anchor))+'.</p>')+
      panel('Performance benchmark',select('Prior history',[28,90,180,365],baselineDays,v=>{baselineDays=v;},v=>v+' days')+
        stats([['Selected (m/s)',num(anchor.velocity)],['Prior sessions',b.sessions],['Median (m/s)',num(b.baseline)],['Change',signed(b.changePct)]])+
        (!anchor.key?'<p>Needs a recorded setup and protocol, load convention, complete reps and maximal intent.</p>':b.sessions<5?'<p>Five earlier matched sessions are needed.</p>':!b.band?'<p>Insufficient precision to classify this change.</p>':
          `<p>Usual range ${num(b.baseline-b.band)}–${num(b.baseline+b.band)} m/s · ${b.pr?'Same-load PR in this window':anchor.velocity>b.baseline+b.band?'Above usual':anchor.velocity<b.baseline-b.band?'Below usual':'Within usual variation'}</p>`));
  }
  if(tab==='overview'||tab==='profile') {
    const prior=all.filter(r=>r.set.at<=last.set.at && r.key && r.key===last.key);
    const pred=last.key && last.set.scale.referenceValidated ? predictionsForSet(last.record,prior.map(r=>r.record),{experimental:false,measuredMaxima:measuredMaxima(localStorage)}) : null;
    const estimate=(item,unit)=>item?.status==='available' && item.range ? `${num(item.range[0],1)}–${num(item.range[1],1)} ${unit}`:'—';
    const e=estimate(pred?.oneRm,'kg');
    const why=pred?.oneRm.status==='available' ? 'Personal load–velocity estimate with uncertainty.' : pred?.oneRm.reason || 'Needs validated tracking and a tested personal profile.';
    if(tab==='overview') {
      const best=sets.reduce((a,r)=>(r.best?.mcv||0)>(a.best?.mcv||0)?r:a,last);
      const first=sets[0], b=benchmark(first,all,baselineDays);
      const card=(title,value,unit,r,reason)=>`<div class="panel"><small>${title}</small><strong>${esc(value)} <span>${value==='—'?'':unit}</span></strong><small>${esc(exercise)} · ${esc(load(r))} · ${date(r.set.at)}</small>${value==='—'?`<p>${esc(reason)}</p>`:''}</div>`;
      html=`<div class="cards">`+card('Best rep',num(best.best?.mcv),'m/s',best,'No accepted MCV.')+
        card('Final-set loss',pct(last.end),'',last,'No comparable rep speeds.')+
        card('Same-load change',signed(b.changePct),'',first,'Needs five matched prior sessions.')+
        card('Estimated 1RM',e,'',last,why)+'</div>'+
        panel('Recent speed · m/s',series(rows)+
          '<p>Fastest of the first three valid reps per set. Loads can differ.</p>'+
          (last.valid.length<2||!last.complete?'<p>Final set has insufficient evidence to interpret fatigue.</p>':'')+
          '<button class="action" data-tab="sets" id="latest">View final set →</button>');
    } else {
      const profile=last.key && currentProfiles(prior.map(r=>r.set)).get(last.key);
      const fit=profile?.status==='available' && profile.distinctLoads>=3 && !profile.needsReview ? profile:null;
      const points=profile?.points || rows.filter(r=>r.velocity && r.set.loadKg>0 && r.set.at<=last.set.at && (!last.key || last.key===r.key)).map(r=>({loadKg:r.set.loadKg,velocity:r.velocity,at:r.set.at}));
      html=panel('Load–velocity profile',chart(points.map(p=>({x:p.loadKg,y:p.velocity,label:date(p.at)+' · '+p.loadKg+' kg · '+num(p.velocity)+' m/s'})),'m/s',{fit})+
        `<p>${distinct(points.map(p=>p.loadKg)).length} distinct loads · ${fit?'Fitted within the observed range. Residual error '+num(fit.s,3)+' m/s.':'Mark rested submaximal sets at three or more well-spaced weights as load–velocity calibration sets in Train. Use the same setup and maximal intended speed.'}</p><a class="action" href="workouts.html">Open Train</a>`)+
        panel('Personal estimates',stats([['Estimated 1RM',e],['Relative intensity',estimate(pred?.relativeIntensity,'%')],['Estimated RIR',estimate(pred?.rir,'reps')],['Reported RIR',last.set.reported.rir??'—']])+
          `<p>${esc(why)}</p>${pred?.rir.status==='available'?'':'<p>Not enough validated personal data for RIR. Manual ratings remain available in Train.</p>'}`);
    }
  }
  $('section').innerHTML=note+html+settings(exercise);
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
