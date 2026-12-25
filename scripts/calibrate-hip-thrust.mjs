// Offline side-view experiment. No values from this tool go into workout history.
// node scripts/calibrate-hip-thrust.mjs manifest.json > comparison.csv
// For each portrait recording export 30 Hz luma frames using
// ffmpeg -i clip.mov -vf "fps=30,scale=360:640,format=gray" -f rawvideo clip.bin
// Manifest: array of {id,frames,low,high,radius,fit,reference,exclude}.
// low and high are [frame,x,y] of the peg base at opposite ends of a lift,
// zero based. Radius is the visible plate radius in pixels. Reference is an
// ordered array of Vitruve mean speeds. Exclude only manually verified non-reps
// by one-based motion index. Review all timestamps against the original clip.
// --cord uses the visible Vitruve bead. Each set also needs cord with video
// (path relative to manifest), anchor [outlet x,y], offset [bead x,y relative
// to hub at mid-lift], maskY (top of the LED), all in 1080 x 1920 coordinates.
// Set FFMPEG_PATH if ffmpeg is not on PATH. --cross-check leaves each entire
// recording out of its scale fit. This is development data, not a new session.
// --predict-cord applies the frozen HTH-1224 fit without reference readings.
// Use only on the same machine, plate and visible cord with a comparable view.
// No split or reference fields are required for a new prediction manifest.
import fs from 'node:fs';
import path from 'node:path';
import { readCord } from './hip-thrust-cord.mjs';

const mean = a => a.reduce((s,x) => s+x,0)/a.length;
function median(a) {
  const s = a.slice().sort((x,y) => x-y);
  return (s[Math.floor(s.length/2)] + s[Math.floor((s.length-1)/2)])/2;
}

function track(buf, {low,high}) {
  const w = 360, h = 640, stride = w*h, count = buf.length/stride;
  const [f0,x0,y0] = low, [f1,x1,y1] = high;
  const inside = (x,y) => x>=14 && x<w-20 && y>=14 && y<h-38;
  if (!Number.isInteger(count) || ![low,high].every(p => p.length===3 && p.every(Number.isInteger)
      && p[0]>=0 && p[0]<count && inside(p[1],p[2])) || y0-y1<24)
    throw Error('Check the portrait frame format and peg marks');

  // Include the sleeve below the base. A small patch on the bright hub alone
  // can jump to the reflective end of the sleeve during a fast reversal.
  const mask = [];
  for (let j=-14; j<=38; j+=2) for (let k=-14; k<=20; k+=2) mask.push(j*w+k);
  function template(t,x,y) {
    const a = mask.map(d => buf[t*stride+y*w+x+d]);
    const m = mean(a), centered = a.map(q => q-m), norm = Math.hypot(...centered);
    if (!norm) throw Error('Missing peg contrast');
    return centered.map(q => q/norm);
  }
  const a = template(...low), b = template(...high);
  const dot = a.reduce((s,x,j) => s+x*b[j],0);
  const trace = [];
  for (let t=0; t<count; t++) {
    const prev = trace.at(-1);
    function score(x,y) {
      if (!inside(x,y)) return -Infinity;
      const f = Math.max(0,Math.min(1,(y0-y)/(y0-y1)));
      let prod=0, sum=0, sq=0;
      for (let j=0; j<mask.length; j++) {
        const q = buf[t*stride+y*w+x+mask[j]];
        prod += q*(a[j]*(1-f)+b[j]*f);
        sum += q;
        sq += q*q;
      }
      const variance = sq-sum*sum/mask.length;
      return variance>0 ? prod/Math.sqrt(variance*(1-2*f*(1-f)*(1-dot))) : -Infinity;
    }
    let best=-Infinity, xx, yy;
    function check(x,y) {
      const q=score(x,y);
      if (q>best) { xx=x; yy=y; best=q; }
    }
    // Coarse search along the machine arc, then refine the best match.
    const lo = prev ? Math.max(y1-25,prev.y-21) : y1-25;
    const hi = prev ? Math.min(y0+25,prev.y+21) : y0+25;
    for (let y=Math.round(lo); y<=hi; y+=2) {
      const f=(y0-y)/(y0-y1), cx=Math.round(x0+(x1-x0)*f-32*f*(1-f));
      for (let x=cx-10; x<=cx+10; x+=2) check(x,y);
    }
    const cx=xx, cy=yy;
    for (let y=cy-2; y<=cy+2; y++) for (let x=cx-2; x<=cx+2; x++) check(x,y);
    if (!(best>=0.55) || !inside(xx,yy-1) || !inside(xx,yy+1)) throw Error('Lost peg at frame '+t);
    const l=score(xx,yy-1), r=score(xx,yy+1);
    const dy=Math.max(-0.5,Math.min(0.5,0.5*(r-l)/(2*best-r-l)||0));
    trace.push({t:(t+0.5)/30,x:xx,y:yy+dy});
  }
  return trace;
}

function measure(trace,radius,cord) {
  // Detect reversals from plate motion alone, without the expected rep count.
  const cycles = [];
  let bottom=0, top=null;
  for (let j=0; j<trace.length; j++) {
    const y=trace[j].y;
    if (top===null) {
      if (y>trace[bottom].y) bottom=j;
      if (y<trace[bottom].y-24) top=j;
    } else {
      if (y<trace[top].y) top=j;
      if (y>trace[top].y+24) { cycles.push([bottom,top]); top=null; bottom=j; }
    }
  }
  if (top!==null) cycles.push([bottom,top]);
  if (cord) return cycles.map(([bottom,top])=>cord(bottom,top));
  const z=trace.map((p,i) => {
    let sum=0, weight=0;
    for (let j=Math.max(0,i-6); j<=Math.min(i+6,trace.length-1); j++) {
      const k=Math.exp(-0.5*((j-i)/30/0.04)**2);
      sum -= k*trace[j].y;
      weight += k;
    }
    return sum/weight;
  });
  return cycles.map(([start,end]) => {
    // First reversal after maximum upward speed excludes later adjustments.
    let peak=start+1;
    for (let j=start+1; j<=end; j++) if (z[j]-z[j-1]>z[peak]-z[peak-1]) peak=j;
    for (let j=peak; j<end; j++) if (z[j+1]<=z[j]) { end=j; break; }
    const low=Math.min(...z.slice(Math.max(0,start-4),end));
    const range=Math.max(...z.slice(start,end+1))-low;
    function crossing(f) {
      const goal=low+range*f;
      for (let j=Math.max(1,start-4); j<=end; j++) {
        if (z[j]>=goal && z[j-1]<goal)
          return trace[j-1].t+(goal-z[j-1])/(z[j]-z[j-1])/30;
      }
    }
    const t0=crossing(0.05), t1=crossing(0.95);
    if (!(t1-t0>=0.15 && range>0)) throw Error('Unclear turnaround near frame '+end);
    return {t0,t1,rate:range/radius/(t1-t0)};
  });
}

const manifest=path.resolve(process.argv[2]);
const predict=process.argv.includes('--predict-cord'), cross=process.argv.includes('--cross-check');
const cordMode=predict || process.argv.includes('--cord');
if (predict && cross) throw Error('Choose prediction or cross-check, not both');
// Median reference/rate across all 100 HTH-1224 lifts. Only for future clips.
// Evaluation below always refits without the evaluated set.
const HTH_CORD_SCALE=0.18923313222032445;
const sets=JSON.parse(fs.readFileSync(manifest,'utf8'));
const files=new Set();
const videos=new Set();
if (!sets.length || (!predict && (!sets.some(s=>s.fit===true) || !sets.some(s=>s.fit===false)))) throw Error('Check clips and splits');
for (const s of sets) {
  const file=fs.realpathSync(path.resolve(path.dirname(manifest),s.frames));
  if (files.has(file) || !/^[A-Za-z0-9_-]+$/.test(s.id) ||
      !(Number.isFinite(s.radius) && s.radius>0)) throw Error('Check clip metadata');
  if (!predict && (typeof s.fit!=='boolean' || !s.reference?.length ||
      !s.reference.every(x=>Number.isFinite(x) && x>0))) throw Error('Check splits and references');
  files.add(file);
  if (cordMode) {
    const video=fs.realpathSync(path.resolve(path.dirname(manifest),s.cord.video));
    if (videos.has(video)) throw Error('Duplicate cord recording');
    videos.add(video);
  }
  const trace=track(fs.readFileSync(file),s);
  const cord=cordMode ? await readCord(path.dirname(manifest),{...s.cord,radius:s.radius},trace) : null;
  const cycles=measure(trace,s.radius,cord);
  const exclude=new Set(s.exclude || []);
  s.rows=cycles.filter((r,i)=>!exclude.has(i+1));
  if (!s.rows.length || cycles.length-s.rows.length!==exclude.size || (!predict && s.rows.length!==s.reference.length))
    throw Error(s.id+' has '+cycles.length+' motions. Verify pairing before calibration.');
  if (!predict) s.rows.forEach((r,i)=>{ r.v=s.reference[i]; });
}
if (predict) {
  console.log('Set,Motion,Onset s,Reversal s,Estimated cord m/s,Interpolated frames');
  for (const s of sets) for (const [i,r] of s.rows.entries()) {
    console.log([s.id,i+1,r.t0.toFixed(4),r.t1.toFixed(4),(HTH_CORD_SCALE*r.rate).toFixed(4),r.interpolated].join(','));
  }
} else {
  report(sets);
}
function report(sets) {
  const scaleFor=group=>median(group.flatMap(s=>s.rows.map(r=>r.v/r.rate)));
  const fitted=scaleFor(sets.filter(s=>s.fit));
  console.error('Effective scale for this timing window',cross?scaleFor(sets):fitted);
  console.log(cordMode ? 'Set,Split,Rep,Onset s,Reversal s,Vitruve m/s,Cord estimate m/s,Error m/s,Within 0.05,Interpolated frames' :
    'Set,Split,Rep,Start 5% s,End 95% s,Vitruve m/s,Experimental peg m/s,Error m/s,Within 0.05');
  for (const s of sets) {
    const scale=cross ? scaleFor(sets.filter(other=>other!==s)) : fitted;
    for (const [i,r] of s.rows.entries()) {
      r.estimate=scale*r.rate;
      r.error=r.estimate-r.v;
      console.log([s.id,cross?'held out':s.fit?'fit':'evaluation',i+1,...[r.t0,r.t1,r.v,r.estimate,r.error].map(x=>x.toFixed(6)),
        Math.abs(r.error)<=0.05,...(cordMode?[r.interpolated]:[])].join(','));
    }
    const errors=s.rows.map(r=>r.error);
    const loss=key=>100*(1-s.rows.at(-1)[key]/Math.max(...s.rows.map(r=>r[key])));
    console.error(s.id,{mae:mean(errors.map(Math.abs)),bias:mean(errors),
      within:errors.filter(e=>Math.abs(e)<=0.05).length/errors.length,lossErrorPP:Math.abs(loss('estimate')-loss('v'))});
  }
}
