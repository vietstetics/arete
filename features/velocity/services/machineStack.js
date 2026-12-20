import { QC } from './measurementQuality.js';

// These profiles describe one lifter, machine, load and full range. Scale is
// metres of stack displacement per unit of projected motion, including the
// timing window. Calibrate from the median of paired reference/rate ratios.
export const STACK_PROFILES = {
  legCurl: { id:'LCM-1214-v1', variant:'Seated', label:'LCM-1214 seated curl, side view, 40 cm stack travel', travel:0.40 },
  shoulderPress: { id: 'SPR-1220-v1', variant: 'Seated (selectorized)', label: 'SPR-1220 seated press, front view', scale: 0.204 },
  pulldown: { id: 'LPU-1214-v1', variant: 'Wide', label: 'LPU-1214 wide pulldown, rear view', scale: 0.402, trim: 0.05 },
};

const visible = p => p && p.visibility >= 0.3 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1;
const median = xs => xs.sort((a,b) => a-b)[xs.length >> 1];

function readFrame(lift, lm, w, h) {
  if (!lm || !(w > 0 && h > 0)) return null;
  const wrists = [lm[15],lm[16]].filter(visible);
  if (!wrists.length || !visible(lm[11]) || !visible(lm[12])) return null;
  let width = Math.abs(lm[11].x - lm[12].x)*w;
  if (lift === 'pulldown') {
    // Wide rigid bar. Blend the two projected widths so scapular motion
    // alone doesn't change the scale and reject a lost grip.
    if (wrists.length !== 2) return null;
    width = Math.sqrt(width*Math.abs(lm[15].x-lm[16].x)*w);
  }
  const y = (lift === 'pulldown' ? 1 : -1)*h*wrists.reduce((sum,p) => sum+p.y,0)/wrists.length;
  return { y, width };
}

// Interpolate both crossings. A pause or a reversal outside the lift should
// not enter the duration. Fit and validation use the same video clock.
export function stackRate(samples, trim = 0.025) {
  if (samples.length < 7 || samples.some((p,i) => i && (p.t <= samples[i-1].t || p.t-samples[i-1].t > 0.15))) return null;
  const width = median(samples.map(p => p.width));
  if (!(width > 0)) return null;
  const ys = samples.map(({t}) => {
    let sum = 0, weight = 0;
    for (const p of samples) {
      const k = Math.exp(-0.5*((p.t-t)/0.04)**2);
      sum += p.y*k;
      weight += k;
    }
    return sum/weight;
  });
  const high = Math.max(...ys), end = ys.indexOf(high);
  const low = Math.min(...ys.slice(0,end+1)), start = ys.indexOf(low);
  const range = high-low;
  function crossing(f) {
    const goal = low + f*range;
    for (let i=start+1;i<=end;i++) {
      if (ys[i-1] < goal && ys[i] >= goal) return samples[i-1].t +
        (goal-ys[i-1])/(ys[i]-ys[i-1])*(samples[i].t-samples[i-1].t);
    }
    return NaN;
  }
  const duration = crossing(1-trim)-crossing(trim);
  return duration >= 0.15 && range/width >= 0.4 && range/width <= 3 ? (1-2*trim)*range/width/duration : null;
}

export function createStackPath(lift) {
  const profile = STACK_PROFILES[lift];
  if (!profile) return null;
  const frames = [];
  return {
    profile,
    push(t,lm,w,h) {
      if (profile.travel) return;
      const point = readFrame(lift,lm,w,h);
      if (Number.isFinite(t) && point) frames.push({t,...point});
    },
    speed(rep,{heightCm,loadKg,fps,bodyMps}) {
      if (heightCm !== 167 || loadKg !== 30 || !Number.isFinite(fps) || fps < QC.goodFps ||
          !Number.isFinite(bodyMps) || bodyMps < QC.minMps || bodyMps > QC.maxMps ||
          rep?.result !== 'counted' || rep.vel?.estimate || rep.vel?.viewOk === false ||
          !(rep.vel?.view >= QC.minView) || !(rep.topT > rep.startT)) return null;
      if (profile.travel) {
        // The fixed stop distance comes from the machine's Vitruve ROM.
        // Only use a complete excursion, never impute a partial rep.
        const duration = rep.vel?.T ?? rep.vel?.dur;
        if (!(rep.bottom-rep.top >= 60 && duration >= 0.15 && duration < 5)) return null;
        return Math.round(profile.travel/duration*1000)/1000;
      }
      const samples = frames.filter(p => p.t >= rep.startT-0.25 && p.t <= rep.topT+0.12);
      if (!samples.length || samples[0].t > rep.startT+0.05 || samples.at(-1).t < rep.topT-0.1) return null;
      const rate = stackRate(samples,profile.trim);
      if (!rate) return null;
      const mps = rate*profile.scale;
      return mps >= QC.minMps && mps <= QC.maxMps ? Math.round(mps*1000)/1000 : null;
    },
  };
}
