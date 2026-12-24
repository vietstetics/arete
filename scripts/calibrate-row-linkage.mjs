// Offline experiment for fixed-camera, plate-loaded rows. No workout writes.
// node scripts/calibrate-row-linkage.mjs manifest.json > comparison.csv
// Manifest is an array of {id, fit, frames, markers, pulls}. Frames are relative
// to the manifest. Extract from portrait video with ffmpeg -i input.mov -vf
// "fps=30,scale=360:640,crop=360:280:0:360,format=gray" -f rawvideo frames.bin
// Markers are [x,y,frame, x,y,frame] in this crop, zero based, same moving bolt
// at rest and contracted. Pulls are verified, ordered {start,top,classification,
// vitruve} with times in seconds and peg mean velocity in m/s. Check motion
// against the video before pairing. Never align by speed or drop short pulls.
import fs from 'node:fs';
import path from 'node:path';

const width = 360, height = 280, pixels = width * height;
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
function median(a) {
  const sorted = a.slice().sort((x,y) => x-y);
  return (sorted[Math.floor(a.length/2)] + sorted[Math.floor((a.length-1)/2)]) / 2;
}

function track(buf, markers) {
  const [x,y,first,u,v,last] = markers;
  if (buf.length % pixels || markers.length !== 6 || !markers.every(Number.isInteger) ||
      first < 0 || first >= last || last >= buf.length / pixels || y - v < 20 ||
      Math.min(x,u) < 14 || Math.max(x,u) >= width-16 || v < 8 || y >= height-9)
    throw Error('Check the marker coordinates, frames and crop');

  function template(frame, cx, cy) {
    const values = [];
    for (let j = cy-8; j <= cy+9; j++)
      for (let i = cx-9; i <= cx+9; i++)
        values.push(buf[frame*pixels+j*width+i]);
    const center = mean(values), centered = values.map(q => q-center);
    const norm = Math.hypot(...centered);
    if (!norm) throw Error('Select a distinct feature on the lever');
    return centered.map(q => q/norm);
  }
  const lower = template(first,x,y), upper = template(last,u,v);
  const trace = [];
  for (let k = 0; k < buf.length / pixels; k++) {
    const previous = trace.at(-1);
    let best = null;
    // Interpolate the appearance along a nearly vertical, slightly bowed
    // path. Search either side of it for the strongest normalized match.
    for (let j = Math.max(8,v-17); j <= Math.min(y+8,height-10); j++) {
      const f = (j-y)/(v-y), center = Math.round(x+(u-x)*f+4*f*(1-f));
      for (let i = Math.max(9,center-4); i <= Math.min(width-10,center+4); i++) {
        let dot = 0, sum = 0, sum2 = 0, n = 0;
        for (let b = j-8; b <= j+9; b++) for (let c = i-9; c <= i+9; c++) {
          const q = buf[k*pixels+b*width+c];
          dot += q*(lower[n]*(1-f)+upper[n]*f);
          sum += q;
          sum2 += q*q;
          n++;
        }
        const variance = sum2-sum*sum/n;
        if (!(variance > 0)) continue;
        const jump = previous?.score > 0.3 ? Math.max(0,Math.abs(j-previous.y)-6) : 0;
        const score = dot/Math.sqrt(variance)-jump*0.03;
        if (!best || score > best.score) best = {y:j,score};
      }
    }
    trace.push({ t:(k+0.5)/30, ...(best || {score:0,y:NaN}) });
  }
  return trace;
}

function measure(trace, {start,top}) {
  const frames = trace.filter(q => q.t >= start-0.18 && q.t <= top+0.09);
  if (frames.length < 6 || frames.some((q,i) => q.score < 0.3 ||
      (i && Math.abs(q.y-frames[i-1].y) > 10))) throw Error('Lost the linkage');
  const z = frames.map(p => {
    let sum = 0, mass = 0;
    for (const q of frames) {
      const w = Math.exp(-0.5*((q.t-p.t)/0.04)**2);
      sum -= w*q.y;
      mass += w;
    }
    return sum/mass;
  });
  const end = z.indexOf(Math.max(...z)), low = Math.min(...z.slice(0,end+1));
  const range = z[end]-low;
  function crossing(f) {
    const target = low+f*range;
    for (let i = z.indexOf(low)+1; i <= end; i++) {
      if (z[i] >= target && z[i-1] < target)
        return frames[i-1].t + (frames[i].t-frames[i-1].t)*(target-z[i-1])/(z[i]-z[i-1]);
    }
  }
  const duration = crossing(0.95)-crossing(0.05);
  if (!(duration > 0.1 && range >= 10)) throw Error('Incomplete movement');
  return { range, duration };
}

const manifest = path.resolve(process.argv[2]);
const sets = JSON.parse(fs.readFileSync(manifest,'utf8'));
if (!sets.some(s => s.fit === true) || !sets.some(s => s.fit === false))
  throw Error('Provide separate fitting and evaluation sets');
const files = new Set();
for (const s of sets) {
  const file = fs.realpathSync(path.resolve(path.dirname(manifest),s.frames));
  if (files.has(file) || typeof s.fit !== 'boolean' || !/^[\w-]+$/.test(s.id) || s.pulls.length < 3)
    throw Error('Check the set ID, split, sample size and duplicate clips');
  files.add(file);
  const trace = track(fs.readFileSync(file),s.markers);
  for (const [i,r] of s.pulls.entries()) {
    if (!(Number.isFinite(r.vitruve) && r.vitruve > 0 && r.start >= 0 && r.top > r.start &&
        r.top <= trace.at(-1).t && (!i || r.start > s.pulls[i-1].top)))
      throw Error('Invalid reference or timing at '+s.id+' rep '+(i+1));
    try { Object.assign(r,measure(trace,r)); }
    catch (error) { throw Error(s.id+' rep '+(i+1)+': '+error.message); }
  }
  // Normalize image magnification within each completed set. Assumes similar
  // typical ROM across sets. This cannot provide instant or partial-set speed.
  const typical = median(s.pulls.map(r => r.range));
  for (const r of s.pulls) r.rate = r.range/typical/r.duration;
}
const scale = mean(sets.filter(s => s.fit).map(s => median(s.pulls.map(r => r.vitruve/r.rate))));
console.error('Effective travel (m)',scale);
console.log('Set,Split,Rep,Classification,Tracker peak s,Bolt travel px,5-95% duration s,Vitruve peg m/s,Estimated peg m/s,Error m/s,Within 0.05');
for (const s of sets) {
  for (const [i,r] of s.pulls.entries()) {
    r.estimate = scale*r.rate;
    r.error = r.estimate-r.vitruve;
    console.log([s.id,s.fit?'fit':'evaluation',i+1,['short','counted','unclear'].includes(r.classification)?r.classification:'unknown',
      ...[r.top,r.range,r.duration,r.vitruve,r.estimate,r.error].map(x => x.toFixed(5)),Math.abs(r.error)<=0.05].join(','));
  }
  const loss = key => 100*(1-s.pulls.at(-1)[key]/Math.max(...s.pulls.map(r => r[key])));
  const errors = s.pulls.map(r => r.error);
  console.error(s.id, { mae:mean(errors.map(Math.abs)), bias:mean(errors),
    within:errors.filter(e => Math.abs(e)<=0.05).length/errors.length,
    lossErrorPP:Math.abs(loss('estimate')-loss('vitruve')) });
}
