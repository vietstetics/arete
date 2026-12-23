import { jointAngle } from './repEngine.js';

const bones = [[11,12], [11,23], [12,24], [23,24], [11,13], [13,15], [12,14], [14,16],
  [23,25], [25,27], [24,26], [26,28], [27,29], [29,31], [27,31], [28,30], [30,32], [28,32]];
const joints = {
  Elbow: [11,13,15], Shoulder: [23,11,13], Hip: [11,23,25], Knee: [23,25,27], Ankle: [25,27,31],
};
const assignments = {
  Elbow: ['curl','triceps','row','press','shoulderPress','pulldown','pullUp','pullUpShoulders','dip','dipShoulders','bench'],
  Shoulder: ['lateralRaise','lateralRaiseWrist'],
  Hip: ['deadlift','hipThrust','backExtension'],
  Knee: ['squat','hackSquat','hackSquatShoulders','legExtension','legCurl'],
  Ankle: ['calfRaise'],
};
const jointFor = new Map(Object.entries(assignments).flatMap(([name, lifts]) => lifts.map(lift => [lift, name])));
const visible = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
  p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && (p.visibility ?? 0) >= 0.55 && (p.presence ?? 1) >= 0.55;

// A front view collapses movement toward the camera. Measure the opening
// between upper arms or thighs from the matching person's 3D vectors.
function opening(lift, pose, world) {
  const arms = lift === 'fly';
  const ids = arms ? [11,13,12,14] : [23,25,24,26];
  if (!ids.every(i => visible(pose[i]) && world?.[i])) return null;
  const [a,b,c,d] = ids.map(i => world[i]);
  const u = [b.x-a.x,b.y-a.y,b.z-a.z], v = [d.x-c.x,d.y-c.y,d.z-c.z];
  const length = Math.hypot(...u) * Math.hypot(...v);
  if (!(length > 0.001)) return null;
  const cosine = u.reduce((sum, x, i) => sum + x * v[i], 0) / length;
  if (!Number.isFinite(cosine)) return null;
  return { name: arms ? 'Arm spread' : 'Thigh spread', ids, degrees: Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI };
}

export function poseAngle(lift, pose, world, side, width, height) {
  if (!pose) return null;
  if (['fly','hipAbduction','hipAdduction'].includes(lift)) return opening(lift, pose, world);
  const name = jointFor.get(lift);
  if (!name) return null;
  const sides = side === 'L' || side === 'R' ? [side] : ['L','R'];
  let best = null;
  for (const limb of sides) {
    const ids = joints[name].map(i => limb === 'L' ? i : i + 1);
    if (!ids.every(i => visible(pose[i]))) continue;
    const [a,b,c] = ids.map(i => ({ x: pose[i].x * width, y: pose[i].y * height }));
    const length = Math.min(Math.hypot(a.x-b.x,a.y-b.y), Math.hypot(c.x-b.x,c.y-b.y));
    if (length < Math.max(4, Math.min(width,height) * 0.025)) continue;
    const confidence = Math.min(...ids.map(i => pose[i].visibility));
    if (!best || confidence > best.confidence) best = { name, ids, limb, confidence, degrees: jointAngle(a,b,c) };
  }
  return best;
}

// The angle follows the joint in canvas coordinates, including the front-camera
// reflection. A spread belongs between the two arms or thighs.
function drawDegrees(ctx, angle, points, dpr) {
  const [a,b,c,d] = angle.ids.map(i => points[i]);
  const x = angle.limb ? b.x : (a.x+b.x+c.x+d.x)/4;
  const y = angle.limb ? b.y : (a.y+b.y+c.y+d.y)/4;
  const { width, height } = ctx.canvas;
  if (x < 0 || x > width || y < 0 || y > height) return;
  const text = Math.round(angle.degrees) + '°';
  ctx.font = `600 ${14*dpr}px system-ui, sans-serif`;
  const w = ctx.measureText(text).width + 16*dpr, h = 24*dpr;
  const margin = 4*dpr;
  // Keep the label on the outside of the limb and flip it at the frame edge.
  const opposite = angle.ids[1] % 2 ? angle.ids[1]+1 : angle.ids[1]-1;
  const right = x >= (points[opposite]?.x ?? width/2);
  const gap = 11*dpr;
  const onRight = x < w+gap+margin || (right && x+w+gap+margin <= width);
  const left = angle.limb ? (onRight ? x+gap : x-gap-w) : x-w/2;
  const px = Math.max(margin, Math.min(width-w-margin, left));
  const py = Math.max(margin, Math.min(height-h-margin, y-h/2));
  ctx.beginPath();
  ctx.roundRect(px,py,w,h,h/2);
  ctx.fillStyle = 'rgba(16,20,19,.76)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.28)';
  ctx.lineWidth = 0.75*dpr;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(text,px+w/2,py+h/2);
}

// Project through the same crop, letterbox and front-camera reflection as the video.
export function drawPoseOverlay(ctx, pose, project, angle, dpr) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const points = pose.map((p,i) => visible(p) ? project(i) : null);
  const active = new Set(angle?.ids);
  const green = '#46e888';
  function line(a,b,color,size) {
    ctx.beginPath();
    ctx.moveTo(a.x,a.y);
    ctx.lineTo(b.x,b.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = size * dpr;
    ctx.stroke();
  }
  // Paint the working segments last so the far side can't obscure them.
  const shown = new Set();
  const working = angle?.ids || [];
  for (const [i,j] of bones) {
    const a = points[i], b = points[j];
    if (!a || !b) continue;
    shown.add(i);
    shown.add(j);
    line(a,b,'rgba(0,0,0,.26)',2.25);
    line(a,b,'rgba(255,255,255,.9)',1.25);
  }
  function dot(i,radius,color) {
    const p = points[i];
    ctx.beginPath();
    ctx.arc(p.x,p.y,radius*dpr,0,2*Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 0.8*dpr;
    ctx.strokeStyle = 'rgba(0,0,0,.32)';
    ctx.stroke();
  }
  for (const i of shown) if (!active.has(i)) dot(i,2,'white');
  // For spread measurements, highlight only the two separate limb segments.
  const step = angle?.limb ? 1 : 2;
  for (let k = 0; k+1 < working.length; k += step) {
    const a = points[working[k]], b = points[working[k+1]];
    line(a,b,'rgba(0,26,13,.35)',4);
    line(a,b,green,2.75);
  }
  for (const i of working) dot(i, angle.limb && i === working[1] ? 4.5 : 3.25, green);
  if (angle?.limb) {
    const [a,b,c] = angle.ids.map(i => points[i]);
    const radius = Math.min(19*dpr, 0.34*Math.hypot(a.x-b.x,a.y-b.y), 0.34*Math.hypot(c.x-b.x,c.y-b.y));
    const start = Math.atan2(a.y-b.y,a.x-b.x), end = Math.atan2(c.y-b.y,c.x-b.x);
    ctx.beginPath();
    ctx.arc(b.x,b.y,radius,start,end,Math.sin(end-start)<0);
    ctx.strokeStyle = green;
    ctx.lineWidth = 1.5*dpr;
    ctx.stroke();
  }
  if (angle) drawDegrees(ctx, angle, points, dpr);
  ctx.restore();
  return angle ? (angle.limb ? angle.limb + ' ' : '') + angle.name + ' ~' + Math.round(angle.degrees) + '°' : '';
}
