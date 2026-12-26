import { QC } from './measurementQuality.js';
import { stackRate } from './machineStack.js';

// PDF-1214 front-view pec deck, grips, 30 kg. The fly tracker measures
// change in wrist separation in shoulder widths. Map that native rate
// directly to weight stack m/s, independent of the height setting.
// Mean of Vitruve / native rate on PDF-1214-1, rounded to 0.001 m.
// Keep this separate from wrist m/s, which is used for training history.
export const FLY_PROFILE = 'PDF-1214-front-30kg-v2';
export function flyVbtSpeed(rate, { loadKg, view, estimate, result, projectedRate }) {
  if (loadKg !== 30 || result !== 'counted' || estimate || !Number.isFinite(view) || view < QC.minView ||
      !Number.isFinite(rate) || rate <= 0) return null;
  const native = rate * 0.075;
  // Independent image-plane estimate. One hand moves half the closing gap.
  // Scale fitted to the central 80% of the pull on PDF-1214-1 only.
  const projected = projectedRate * (2 * 0.05131);
  const speed = Number.isFinite(projected) && projected > 0 ? (native + projected)/2 : native;
  return Math.round(speed * 1000) / 1000;
}

export function createFlyPath() {
  const samples=[];
  const rates=new WeakMap();
  return {
    push(t,lm,w,h) {
      if (!Number.isFinite(t) || !lm || !(w>0 && h>0)) return;
      const [a,b,l,r]=[11,12,15,16].map(i=>lm[i]);
      if (![a,b,l,r].every(p=>p && p.visibility>=0.3 && p.x>0 && p.x<1 && p.y>0 && p.y<1)) return;
      const dist=(u,v)=>Math.hypot((u.x-v.x)*w,(u.y-v.y)*h);
      samples.push({t,width:dist(a,b),y:-dist(l,r)/2});
    },
    rate(rep) {
      const cached=rates.get(rep);
      if (cached && cached.start===rep.startT && cached.top===rep.topT) return cached.rate;
      const points=samples.filter(p=>p.t>=rep.startT-0.2 && p.t<=rep.topT+0.15);
      if (!points.length || points[0].t>rep.startT+0.05 || points.at(-1).t<rep.topT ||
          points.some((p,i)=>i && p.t-points[i-1].t>0.085)) return null;
      const rate=stackRate(points,0.1);
      if (samples.at(-1).t>=rep.topT+0.15) rates.set(rep,{start:rep.startT,top:rep.topT,rate});
      return rate;
    },
  };
}
