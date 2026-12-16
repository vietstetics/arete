import { QC } from './measurementQuality.js';

export const TBAR_PROFILE = 'TBR-1214-chest-supported-side-30kg-v1';

// The chest pad fixes the torso. Use its projected length for scale, and the
// wrist on the side that counted the rep. 3D arm reach loses the part of the
// pull that comes from moving the shoulder and bending the elbow together.
export function createTbarPath() {
  const frames = [];
  let clippedSince = null;
  return {
    get cropped() {
      return clippedSince != null && frames.at(-1).t - clippedSince >= 0.2;
    },
    push(t, lm, w, h) {
      if (!lm || !(w > 0 && h > 0)) return;
      const dx = (lm[11].x + lm[12].x - lm[23].x - lm[24].x) * w / 2;
      const dy = (lm[11].y + lm[12].y - lm[23].y - lm[24].y) * h / 2;
      const scale = Math.hypot(dx, dy);
      if (!(scale > 0)) return;
      const wrist = p => p.visibility >= 0.45 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1
        ? { x: p.x * w, y: p.y * h } : null;
      const clipped = [11, 12, 23, 24].some(i => lm[i].x <= 0 || lm[i].x >= 1 || lm[i].y <= 0 || lm[i].y >= 1);
      clippedSince = clipped ? clippedSince ?? t : null;
      frames.push({ t, scale, dx, clipped, L: wrist(lm[15]), R: wrist(lm[16]) });
    },
    speed(rep, { heightCm, loadKg, mode, fps, handMps }) {
      if (heightCm !== 167 || loadKg !== 30 || mode !== 'joints' || !Number.isFinite(fps) || fps < QC.goodFps ||
          !Number.isFinite(handMps) || handMps < QC.minMps || handMps > QC.maxMps ||
          rep?.result !== 'counted' || rep.vel?.estimate || !(rep.vel?.view >= QC.minView)) return null;
      const src = rep.vel.sources;
      if (src && (src.wrist || 0) + (src.elbow || 0) + (src.missing || 0) > 0.2) return null;
      const { side, startT, topT } = rep;
      if (!['L', 'R'].includes(side) || !(topT > startT)) return null;
      const samples = frames.filter(p => p.t >= startT - 0.25 && p.t <= topT + 0.15 && !p.clipped && p[side]);
      if (samples.length < 8 || samples[0].t > startT || samples.at(-1).t < topT - 0.1 ||
          samples.some((p, i) => i && (p.t <= samples[i-1].t || p.t - samples[i-1].t > 0.15))) return null;
      const median = key => samples.map(p => p[key]).sort((a, b) => a - b)[samples.length >> 1];
      const scale = median('scale'), lean = median('dx') / scale;
      if (Math.abs(lean) < 0.12) return null;
      // Project onto the observed handle direction, mirrored for the other side.
      const path = samples.map(p => -(0.90 * Math.sign(lean) * p[side].x + 0.44 * p[side].y) / scale);
      // Smooth in seconds and interpolate the middle 80% of travel to avoid
      // timing the pauses and small reversals at either end of the handle arc.
      const smooth = samples.map(({ t }) => {
        let sum = 0, weight = 0;
        samples.forEach((p, i) => {
          const k = Math.exp(-0.5 * ((t - p.t) / 0.04) ** 2);
          sum += path[i] * k;
          weight += k;
        });
        return sum / weight;
      });
      const low = Math.min(...smooth), distance = Math.max(...smooth) - low;
      if (!(distance >= 0.5 && distance <= 1.5)) return null;
      function crossing(fraction) {
        const target = low + fraction * distance;
        for (let i = 1; i < smooth.length; i++) {
          const a = smooth[i - 1], b = smooth[i];
          if (a < target && b >= target) return samples[i - 1].t +
            (samples[i].t - samples[i - 1].t) * (target - a) / (b - a);
        }
        return NaN;
      }
      const duration = crossing(0.9) - crossing(0.1);
      // TBR-1214-1 mean Vitruve stack speed / mean projected rate = 0.199 m
      // per torso length. Includes this machine's linkage and timing window.
      const speed = 0.20 * 0.8 * distance / duration;
      return duration >= 0.15 && speed >= QC.minMps && speed <= QC.maxMps ? Math.round(speed * 1000) / 1000 : null;
    },
  };
}
