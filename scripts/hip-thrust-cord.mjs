// Paired recording analysis only. Requires a visible turquoise bead on the
// Vitruve line. The radial distance to the cable outlet, unlike vertical peg
// travel, accounts for the changing direction of the tether through the arc.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';

function median(a) {
  a.sort((x,y)=>x-y);
  return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;
}

// Coordinates in a 1080 x 1920 portrait view. The mask excludes the green
// status light on the unit, which can be brighter than the moving bead.
export function markerPosition(points, peg, { offset, maskY }) {
  const mx = peg.x*3+offset[0], my = peg.y*3+offset[1];
  const near = points.filter(([x,y]) => Math.abs(x-mx)<60 && Math.abs(y-my)<65 && y<maskY);
  if (near.length<8) return null;
  const x0 = median(near.map(p=>p[0])), y0 = median(near.map(p=>p[1]));
  const cluster = near.filter(([x,y]) => Math.abs(x-x0)<12 && Math.abs(y-y0)<22);
  if (cluster.length<8) return null;
  const mass = cluster.reduce((s,p)=>s+p[2],0);
  return [0,1].map(k=>cluster.reduce((s,p)=>s+p[k]*p[2],0)/mass);
}

export async function readCord(dir, setup, trace) {
  const pair = p => Array.isArray(p) && p.length===2 && p.every(Number.isFinite);
  if (!pair(setup?.anchor) || !pair(setup.offset) || !Number.isFinite(setup.maskY))
    throw Error('Provide cord.anchor, cord.offset and cord.maskY in 1080 x 1920 coordinates');
  // Crop first for speed. Same midpoint grid as the 360 x 640 peg replay.
  const proc = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
    '-nostdin','-loglevel','error','-i',path.resolve(dir,setup.video),'-vf',
    'fps=30,crop=iw*600/1080:ih*750/1920:iw*480/1080:ih*1170/1920,scale=600:750,format=rgb24','-f','rawvideo','pipe:1',
  ], {stdio:['ignore','pipe','inherit'],windowsHide:true});
  const closed = once(proc,'close');
  const frame = Buffer.alloc(600*750*3);
  let at = 0;
  const positions = [];
  for await (const chunk of proc.stdout) {
    let cursor = 0;
    while (cursor<chunk.length) {
      const n = Math.min(chunk.length-cursor,frame.length-at);
      chunk.copy(frame,at,cursor,cursor+n);
      cursor += n;
      at += n;
      if (at!==frame.length) continue;
      at = 0;
      const points = [];
      for (let k=0; k<frame.length; k+=3) {
        const r=frame[k], g=frame[k+1], b=frame[k+2], q=Math.min(g-r,b-r);
        if (q>15 && g>55 && g>=b-20) points.push([480+k/3%600,1170+Math.floor(k/1800),q]);
      }
      const peg = trace[positions.length];
      positions.push(peg ? markerPosition(points,peg,setup) : null);
    }
  }
  const [exit] = await closed;
  if (exit!==0 || at || positions.length!==trace.length) throw Error('Check FFmpeg and source frame alignment');
  return cordProfile(positions,setup.anchor,setup.radius);
}

export function cordProfile(positions, [ax,ay], radius) {
  if (!(radius>0) || !positions.length) throw Error('Missing plate scale or marker track');
  const points = positions.slice();
  for (let j=0; j<points.length; j++) {
    if (points[j]) continue;
    let end=j+1;
    while (end<points.length && !points[end]) end++;
    // Never extrapolate endpoints or bridge more than five 30 Hz frames.
    if (!j || end===points.length || end-j>5) throw Error('Lost cord marker at frame '+j);
    const prev=points[j-1];
    for (let k=j; k<end; k++)
      points[k]=prev.map((x,d)=>x+(points[end][d]-x)*(k-j+1)/(end-j+1));
    j=end-1;
  }
  const distance = points.map(([x,y])=>Math.hypot(x-ax,y-ay)/(3*radius));
  const z = distance.map((_,i)=>{
    let sum=0, weight=0;
    for (let j=Math.max(0,i-6); j<=Math.min(i+6,distance.length-1); j++) {
      const w=Math.exp(-0.5*((j-i)/30/0.025)**2);
      sum += w*distance[j];
      weight += w;
    }
    return sum/weight;
  });
  const v=z.slice(1).map((p,i)=>30*(p-z[i]));
  function position(t) {
    const i=Math.floor(t);
    return z[i]+(t-i)*(z[i+1]-z[i]);
  }
  return (bottom,top)=>{
    let peak=bottom;
    for (let j=bottom+1;j<top;j++) if (v[j]>v[peak]) peak=j;
    // Speeds in projected plate radii per second. Find the continuous pull
    // crossing the onset threshold and ending at its first reversal.
    const onset=0.25;
    let l=peak, r=peak;
    while (l>0 && v[l-1]>onset) l--;
    while (r<v.length-1 && v[r+1]>0) r++;
    if (!(v[peak]>onset && l>0 && r<v.length-1)) throw Error('Incomplete cord pull near frame '+peak);
    const a=l+0.5-(v[l]-onset)/(v[l]-v[l-1]);
    const b=r+0.5+v[r]/(v[r]-v[r+1]);
    const rate=30*(position(b)-position(a))/(b-a);
    if (!(b-a>=4.5 && rate>0 && Number.isFinite(rate))) throw Error('Invalid cord timing near frame '+peak);
    const interpolated=positions.slice(Math.floor(a),Math.ceil(b)+1).filter(p=>!p).length;
    return {t0:(a+0.5)/30,t1:(b+0.5)/30,rate,interpolated};
  };
}
