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

// Project through the same crop, letterbox and front-camera reflection as the video.
export function drawPoseOverlay(ctx, pose, project, angle, dpr) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const points = pose.map((p,i) => visible(p) ? project(i) : null);
  const active = new Set(angle?.ids);
  const green = '#47ef95';
  function line(a,b,color,size) {
    ctx.beginPath();
    ctx.moveTo(a.x,a.y);
    ctx.lineTo(b.x,b.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = size * dpr;
    ctx.stroke();
  }
  const shown = new Set();
  for (const [i,j] of bones) {
    const a = points[i], b = points[j];
    if (!a || !b) continue;
    shown.add(i);
    shown.add(j);
    const working = active.has(i) && active.has(j);
    line(a,b,'rgba(5,22,15,.54)',working ? 6 : 4);
    line(a,b,working ? green : 'rgba(255,255,255,.88)',working ? 3.5 : 2);
  }
  for (const i of shown) {
    const p = points[i];
    ctx.beginPath();
    ctx.arc(p.x,p.y,(active.has(i) ? 4 : 2.8)*dpr,0,2*Math.PI);
    ctx.fillStyle = active.has(i) ? green : 'white';
    ctx.fill();
    ctx.lineWidth = 1.4*dpr;
    ctx.strokeStyle = '#103523';
    ctx.stroke();
  }
  if (angle?.limb) {
    const [a,b,c] = angle.ids.map(i => points[i]);
    const radius = Math.min(24*dpr, 0.38*Math.hypot(a.x-b.x,a.y-b.y), 0.38*Math.hypot(c.x-b.x,c.y-b.y));
    const start = Math.atan2(a.y-b.y,a.x-b.x), end = Math.atan2(c.y-b.y,c.x-b.x);
    ctx.beginPath();
    ctx.arc(b.x,b.y,radius,start,end,Math.sin(end-start)<0);
    ctx.strokeStyle = green;
    ctx.lineWidth = 2*dpr;
    ctx.stroke();
  }
  ctx.restore();
  return angle ? (angle.limb ? angle.limb + ' ' : '') + angle.name + ' ~' + Math.round(angle.degrees) + '°' : '';
}
