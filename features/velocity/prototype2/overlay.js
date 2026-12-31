import {pixels,joints,edges} from './tracker.js';

export function drawPose(canvas,image,profile,state,marker,tap){
  const {width:w,height:h}=canvas;
  const ctx=canvas.getContext('2d'),pts=pixels(image,w,h);
  ctx.clearRect(0,0,w,h);
  const u=Math.max(w,h)/700;
  ctx.lineCap='round';
  ctx.lineJoin='round';
  const side=state?.side??0, green='#48ef97';
  function segment(a,b,active){
    if(!a||!b)return;
    ctx.strokeStyle=active?green:'rgba(255,255,255,.76)';
    ctx.lineWidth=u*(active?3:1.5);
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
  }
  function dot(p,active){
    if(!p)return;
    ctx.fillStyle=active?green:'white';
    ctx.beginPath();ctx.arc(p.x,p.y,(active?4:2)*u,0,Math.PI*2);ctx.fill();
  }
  for(const i of [11,23])segment(pts[i],pts[i+1],false);
  const active=[...(profile.angle||[]),profile.point];
  for(const s of [1-side,side]){
    const measured=profile.bilateral||state.paired||side===s;
    for(const [a,b] of [...edges,['ankle','heel'],['shoulder','ear']]){
      segment(pts[joints[a]+s],pts[joints[b]+s],measured&&active.includes(a)&&active.includes(b));
    }
    for(const [name,i] of Object.entries(joints))dot(pts[i+s],measured&&active.includes(name));
  }
  if(profile.bilateral)segment(pts[joints[profile.point]],pts[joints[profile.point]+1],true);
  const joint=profile.angle && pts[joints[profile.angle[1]]+side];
  if(joint&&Number.isFinite(state?.angle)){
    const x=Math.min(w-55*u,joint.x+9*u),y=Math.max(28*u,joint.y-8*u);
    ctx.fillStyle='#0c201cda';ctx.fillRect(x,y-20*u,51*u,27*u);
    ctx.fillStyle='#fff';ctx.font='600 '+16*u+'px system-ui';
    ctx.fillText(Math.round(state.angle)+'°',x+5*u,y);
  }
  dot(tap,true);
  if(marker?.ok){
    const e=marker.ellipse;
    ctx.strokeStyle=green;ctx.lineWidth=u*2.5;ctx.beginPath();
    if(e)ctx.ellipse(e.cx,e.cy,e.a,e.b,e.phi,0,2*Math.PI);
    else ctx.arc(marker.x,marker.y,12*u,0,2*Math.PI);
    ctx.stroke();dot(marker,true);
  }
}

export function plot(canvas,trail){
  const ctx=canvas.getContext('2d'),{width:w,height:h}=canvas;
  ctx.clearRect(0,0,w,h);
  if(trail.length<2)return;
  const qs=trail.map(p=>p.q),min=Math.min(...qs),span=Math.max(...qs)-min;
  if(!span)return;
  ctx.beginPath();ctx.strokeStyle='#11824a';ctx.lineWidth=3;
  for(const [i,p] of trail.entries()){
    const x=w*(1-(trail.at(-1).t-p.t)/5),y=h-6-(h-12)*(p.q-min)/span;
    if(!i||p.t-trail[i-1].t>.2)ctx.moveTo(x,y);
    else ctx.lineTo(x,y);
  }
  ctx.stroke();
}
