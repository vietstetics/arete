import { adaptSet, comparabilityKey } from './measurement.js';
import { fitRir, fitRtf, predictRir, predictRirFromRtf } from './repetitions.js';
import { errorMetrics, mean, quantile, sd } from './stats.js';
import { rpeEquivalent } from './rpe.js';

export function quickRating(choice, at=Date.now()) {
  const rir=['0','1','2','3'].includes(choice) ? Number(choice) : null;
  return {rir,rpe:null,choice,enteredAs:'rir',at};
}

export function ratingText(report) {
  if (report?.choice==='4+') return 'Reported 4+ RIR';
  if (report?.choice==='Unsure') return 'RIR unsure';
  if (Number.isFinite(report?.rir)) return 'Reported '+report.rir+' RIR';
  if (Number.isFinite(report?.rpe)) return 'Reported RPE '+report.rpe;
  return '';
}

export function referenceFor(record, speeds, code) {
  if (record?.units!=='m/s' || !Array.isArray(speeds) || !speeds.length ||
      speeds.length!==record.counted || speeds.length!==record.reps?.length ||
      !record.reps.every(r=>r?.result==='counted') || !speeds.every(v=>Number.isFinite(v) && v>0)) return null;
  return {samePoint:true,speeds:[...speeds],code};
}

export function savedEffort(record) {
  if (!record?.personalEffort) return null;
  const set=adaptSet(record), result=record.personalEffort;
  if (result.state==='calibrated' && (result.key!==setupKey(set) || result.loadKg!==set.loadKg ||
      result.completed!==set.completedReps))return {state:'unclear'};
  return eligible(set) ? result : {state:'unclear'};
}

// Each observation represents one full rep. Only information available
// by that rep can be a predictor. Capacity is reserved for the label.
function observations(set, velocities) {
  let best = 0;
  return velocities.map((velocity, index) => {
    best = Math.max(best, velocity);
    return {
      velocity, mcv: velocity, valid: true, full: true, i: index + 1,
      features: [velocity, 1 - velocity / best, set.loadKg, index + 1, set.setNumber, set.restSec],
    };
  });
}

function eligible(set) {
  return set.quality.accepted && !['rejected','unsupported','elevated'].includes(set.quality.class)
    && !set.synthetic && !set.loadChanged && !set.missed && !set.failure.assisted
    && !set.failure.forcedReps && set.intent.maximal && !set.intent.controlledTempo
    && set.point.matches && set.point.measured && set.units === 'm/s'
    && !(set.source?.startsWith('plate') && set.scale.status!=='confirmed')
    && set.metric === 'mean-concentric-velocity' && set.loadUnit === 'kg' && set.loadKg > 0
    && set.setType !== 'warmup' && set.reps.length > 0 && set.reps.every(r => r.valid && r.full && r.mcv > 0);
}

function setupKey(set) {
  const key = comparabilityKey(set);
  if (!key || !set.equipmentKey || !set.protocol || !set.loadConvention || !set.failure.endpoint ||
      !set.captureSetup || !set.scale.method || !set.sessionId || !set.trackerId) return null;
  return JSON.stringify([key, set.failure.endpoint]);
}

function example(set, velocities) {
  const reps = observations(set, velocities);
  reps.forEach(r => { r.rir = reps.length - r.i; });
  return { ...set, reps, N: reps.length, firstVelocity: velocities[0] };
}

// Local regression using the nearest rep from each of three different
// sets. Standardise on training data so kg cannot dominate m/s.
function fitCombined(train) {
  const rows = train.flatMap(s => s.reps);
  // Set order and rest are optional. Never replace an unknown rest with zero.
  const dimensions = rows[0].features.map((_,i)=>i).filter(i=>rows.every(r=>Number.isFinite(r.features[i])));
  if (train.length < 3 || dimensions.length<5) return () => null;
  const scales = dimensions.map(i => sd(rows.map(r => r.features[i])) || 1);
  const limits = scales.map((_, i) => {
    const values = rows.map(r => r.features[dimensions[i]]);
    return [Math.min(...values), Math.max(...values)];
  });
  return rep => {
    const features=dimensions.map(i=>rep.features[i]);
    if (features.some((x, i) => !Number.isFinite(x) || x < limits[i][0] || x > limits[i][1])) return null;
    const nearest = train.map(s => {
      let best = { distance: Infinity };
      for (const r of s.reps) {
        const distance = dimensions.reduce((sum, d, i) => sum + ((r.features[d] - features[i]) / scales[i]) ** 2, 0);
        if (distance < best.distance) best = { distance, rir: r.rir };
      }
      return best;
    }).sort((a,b) => a.distance - b.distance);
    return mean(nearest.slice(0,3).map(r => r.rir));
  };
}

function models(train) {
  const linear = fitRir(train), quadratic = fitRir(train, 2), capacity = fitRtf(train);
  const combined = fitCombined(train);
  const value = p => p.status === 'available' && !p.from?.inconsistent && Number.isFinite(p.value) ? Math.max(0,p.value) : null;
  return {
    linear: (set,i) => value(predictRir(linear,set,i)),
    quadratic: (set,i) => value(predictRir(quadratic,set,i)),
    capacity: (set,i) => value(predictRirFromRtf(capacity,set,i)),
    combined: (set,i) => combined(set.reps[i-1]),
  };
}

function score(predict, sets) {
  const rows = sets.flatMap(set => set.reps.map(r => ({actual:r.rir,predicted:predict(set,r.i)})));
  const near = rows.filter(r => r.actual <= 3);
  const errors = rows.filter(r => Number.isFinite(r.predicted)).map(r => Math.abs(r.predicted-r.actual));
  const metrics = errorMetrics(rows);
  const withinOne = near.filter(r => Number.isFinite(r.predicted) && Math.abs(r.predicted-r.actual)<=1).length / near.length;
  return { ...metrics, withinOne, coverage: errors.length/rows.length, errors };
}

function evaluate(pairs, source, split, validation) {
  const series = pairs.map(p => p[source]);
  const candidates = models(series.slice(0,split));
  const selection = series.slice(split, validation);
  const ranking = Object.entries(candidates).map(([name,predict]) => ({name,...score(predict,selection)}))
    .filter(m => m.coverage >= .85 && m.withinOne >= .85 && m.mae <= 1 && Math.abs(m.bias)<=.5)
    .sort((a,b) => a.mae-b.mae);
  if (!ranking.length) return null;
  const winner = ranking[0];
  const predict = models(series.slice(0,validation))[winner.name];
  // Use errors on earlier unseen sets for the range. The final sessions
  // can veto the estimator but never tune it or choose a different model.
  const radius = Math.max(1, Math.ceil(quantile(winner.errors,.95)));
  const test = score(predict,series.slice(validation));
  const rangeCoverage = test.errors.filter(e => e<=radius).length/test.n;
  const passed = test.coverage>=.85 && test.mae<=1 && Math.abs(test.bias)<=.5 &&
    test.withinOne>=.85 && rangeCoverage>=.95 && radius<=2;
  return {predict, radius, passed, metrics:{model:winner.name,mae:test.mae,bias:test.bias,
    nearWithinOne:test.withinOne,coverage:test.coverage,rangeCoverage,n:test.n}};
}

function agreement(test) {
  const errors = [];
  let worstLoss = 0;
  for (const {camera,device} of test) {
    let fastestCamera = 0, fastestDevice = 0;
    camera.reps.forEach((r,i) => {
      const ref = device.reps[i].velocity;
      fastestCamera = Math.max(fastestCamera,r.velocity);
      fastestDevice = Math.max(fastestDevice,ref);
      errors.push(r.velocity-ref);
      worstLoss = Math.max(worstLoss,100*Math.abs(r.velocity/fastestCamera-ref/fastestDevice));
    });
  }
  const mae = mean(errors.map(Math.abs)), bias = mean(errors);
  const within = errors.filter(e => Math.abs(e)<=.05).length/errors.length;
  return {mae,bias,within,worstLoss,passed:mae<=.03 && Math.abs(bias)<=.02 && within>=.95 && worstLoss<=5};
}

// Hold out complete sessions, even when that requires more than 12 sets.
function holdoutStart(pairs,end) {
  let i = Math.max(0,end-3);
  const held=new Set(pairs.slice(i,end).map(p=>p.camera.sessionId));
  for(let j=i-1;j>=0;j--){
    if(!held.has(pairs[j].camera.sessionId))continue;
    while(i>j)held.add(pairs[--i].camera.sessionId);
  }
  return i;
}

export function effortProfile(history, current) {
  const key = setupKey(current);
  if (!key) return {state:'learning',reason:'Choose an endpoint, equipment ID, load convention and protocol.'};
  const pairs = [], ids = new Set(), codes = new Set();
  for (const record of history) {
    const ref = record?.effortReference;
    if (ref?.samePoint!==true || !referenceFor(record,ref.speeds) || !record.id || ids.has(record.id) ||
        !Number.isFinite(record.at) || !(record.at<current.at)) continue;
    const set = adaptSet(record);
    if (set.sessionId===current.sessionId || setupKey(set)!==key || !eligible(set) ||
        !set.failure.confirmed || set.endedVoluntarily || record.failureEndpoint?.unassisted!==true ||
        (set.reported.rir!=null && set.reported.rir!==0) || (set.reported.rpe!=null && set.reported.rpe!==10) ||
        ['4+','Unsure'].includes(record.reportedEffort?.choice)) continue;
    const code=String(ref.code || '').trim().toLowerCase();
    if(code && codes.has(code))continue;
    if(code)codes.add(code);
    ids.add(record.id);
    pairs.push({camera:example(set,set.reps.map(r=>r.mcv)),device:example(set,ref.speeds)});
  }
  pairs.sort((a,b)=>a.camera.at-b.camera.at);
  const learning = {state:'learning',sets:pairs.length};
  if (pairs.length<12) return learning;
  const validation = holdoutStart(pairs,pairs.length);
  const split = holdoutStart(pairs,validation);
  if (validation<9 || split<3 || validation-split<3) return {...learning,reason:'More independent sessions needed.'};
  const training = pairs.slice(0,validation).map(p=>p.camera);
  const bands=[[5,8],[9,12],[13,20]];
  const bandCounts = bands.map(([lo,hi])=>training.filter(s=>s.N>=lo && s.N<=hi).length);
  if (bandCounts.some(n=>n<3) || new Set(training.map(s=>s.loadKg)).size<3)
    return {...learning,reason:'Needs matched sets across three loads and rep ranges.',bandCounts};
  const held=pairs.slice(validation);
  if (!bands.every(([lo,hi])=>held.some(p=>p.camera.N>=lo && p.camera.N<=hi)))
    return {...learning,reason:'Later sessions need sets in all three rep ranges.'};
  const device = evaluate(pairs,'device',split,validation);
  const accuracy = agreement(held);
  const camera = evaluate(pairs,'camera',split,validation);
  const validationReport = {device:device?.metrics,camera:camera?.metrics,accuracy};
  if (!device?.passed || !accuracy.passed || !camera?.passed)
    return {...learning,reason:'More consistent results needed on later sessions.',validationReport};
  return {state:'calibrated',key,sets:pairs.length,validationReport,predict:camera.predict,radius:camera.radius};
}

export function estimateEffort(record, profile) {
  const set = adaptSet(record);
  if (!eligible(set))return {state:'unclear'};
  if (profile.state!=='calibrated')return profile;
  if (profile.key!==setupKey(set))return {state:'learning'};
  const reps=observations(set,set.reps.map(r=>r.mcv));
  const value=profile.predict({...set,reps},reps.length);
  if (!Number.isFinite(value))return {state:'unclear'};
  const lower=Math.max(0,Math.floor(value-profile.radius+1e-9)),upper=Math.ceil(value+profile.radius-1e-9);
  const rpe=rpeEquivalent({status:'available',value,lower,upper});
  return {state:'calibrated',key:profile.key,loadKg:set.loadKg,completed:set.completedReps,
    rir:Math.round(value),lower,upper,rpe:rpe.central??null,
    rpeRange:rpe.status==='available'?[rpe.lower,rpe.upper]:null,validationReport:profile.validationReport,sets:profile.sets};
}

export function effortText(result) {
  if (!result)return '';
  if (result.state==='unclear')return 'RIR unclear';
  if (result.state==='learning')return 'Learning RIR'+(result.sets!=null?' · '+result.sets+' paired sets':'');
  const rpe=result.rpe ?? result.rpeRange?.join('–');
  return 'Est. '+result.rir+' RIR ('+result.lower+'–'+result.upper+')'+(rpe!=null?' · RPE ≈ '+rpe:'');
}
