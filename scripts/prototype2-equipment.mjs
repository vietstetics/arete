// node scripts/prototype2-equipment.mjs [--half-rate] [VIDEO-CODE ...]
// Requires prototype2-reference.mjs output and Python with OpenCV. Decode
// one frame at a time at its recorded timestamp, with the same orientation
// as the reviewed initial plate outlines. No Vitruve readings, pose data
// or post-set 3D refinement are passed to the plate tracker.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, resolve } from 'node:path';
import { plateMotion,weightMotion } from '../features/velocity/prototype2/load.js';

const dir='test-videos/prototype2';
const width=360,height=640,pixels=width*height;
// Rest-frame coordinates from scripts/experiments/vbt-december.mjs.
// x,y of the selector or x,y,radius of the plate (two edge taps).
const initial={
  'DEA-1228-1':[65,484,76], 'DEA-1228-2':[166,522,78],
  'BSQ-1228-1':[237,213,43], 'BPR-1228-1':[86,235,64],
  'CPR-1224-1':[282,423], 'CPR-1224-2':[287,420], 'CPR-1224-3':[286,421],
};
const decode=String.raw`
import cv2, struct, sys
cv2.setNumThreads(1)
cap = cv2.VideoCapture(sys.argv[1], cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 4])
if not cap.isOpened():
    raise ValueError('Cannot decode recording')
total = cap.get(cv2.CAP_PROP_FRAME_COUNT)
count = 0
try:
    while cap.grab():
        t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
        ok, frame = cap.retrieve()
        if not ok or abs(frame.shape[1] / frame.shape[0] - 360/640) > .01:
            raise ValueError('Damaged frame or unexpected orientation')
        # Drop unrelated pixels before scaling on a full-resolution stack
        # replay. The selector tracker reads only its fixed vertical rail.
        rail = int(sys.argv[2])
        if rail and frame.shape[1] % 360 == 0:
            scale = frame.shape[1] // 360
            crop = frame[:, (rail-12)*scale:(rail+13)*scale]
            band = cv2.cvtColor(cv2.resize(crop,(25,640),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
            gray = cv2.copyMakeBorder(band,0,0,rail-12,360-rail-13,cv2.BORDER_CONSTANT)
        else:
            gray = cv2.cvtColor(cv2.resize(frame,(360,640),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
        sys.stdout.buffer.write(struct.pack('<d',t))
        sys.stdout.buffer.write(gray.tobytes())
        count += 1
finally:
    cap.release()
if not count or count < total-1:
    raise ValueError(f'Incomplete recording: {count} of {total} frames')
`;
async function stream(file,rail,processFrame){
  const PYTHONPATH=[dir+'/runtime',dir+'/libs',process.env.PYTHONPATH].filter(Boolean).join(delimiter);
  const child=spawn(process.env.PYTHON||'python',['-c',decode,file,String(rail)],{
    windowsHide:true,env:{...process.env,PYTHONPATH},stdio:['ignore','pipe','inherit']});
  const exited=once(child,'close');
  let frame=Buffer.allocUnsafe(pixels+8),offset=0,last=-1;
  try{
    for await(const chunk of child.stdout){
      let i=0;
      while(i<chunk.length){
        const n=chunk.copy(frame,offset,i);
        offset+=n;i+=n;
        if(offset!==frame.length)continue;
        const t=frame.readDoubleLE(0);
        if(t>last){
          processFrame({w:width,h:height,data:frame.subarray(8)},t);
          last=t;
        }
        // A tracker can retain the previous frame for texture matching.
        frame=Buffer.allocUnsafe(pixels+8);offset=0;
      }
    }
  } finally {
    if(!child.stdout.readableEnded)child.kill();
  }
  if((await exited)[0]!==0||offset||last<0)throw Error('Video decode failed: '+file);
}

const {sets}=JSON.parse(readFileSync(dir+'/reference.json','utf8'));
const half=process.argv.includes('--half-rate');
const args=process.argv.slice(2).filter(arg=>arg!=='--half-rate');
const output=dir+(half?'/equipment-half':'/equipment');
mkdirSync(output,{recursive:true});
for(const code of args.length?args:Object.keys(initial)){
  const set=sets.find(s=>s.code===code);
  if(!Object.hasOwn(initial,code)||!set||
    !set.file.startsWith('VBT speeds/')||!existsSync(set.file))throw Error('No reviewed plate outline for '+code);
  const [x,y,radius]=initial[code];
  let frame,target;
  const grab=(sx,sy,w,h,ow,oh)=>{
    if(w!==ow || h!==oh)throw Error('Unexpected scaling');
    const data=new Uint8Array(w*h);
    for(let i=0;i<h;i++){
      const start=(sy+i)*width+sx;
      data.set(frame.data.subarray(start,start+w),i*w);
    }
    return {w,h,data};
  };
  const samples=[];
  let index=0;
  await stream(resolve(set.file),radius?0:x,(img,t)=>{
    if(half && index++%2)return;
    frame=img;
    target??=radius?plateMotion(width,height,{x,y:y-radius},{x,y:y+radius},set.plateDiameterCm,grab):
      weightMotion(width,height,{x,y},grab);
    const p=target.sample(t);
    if(p||radius)samples.push({t:p?.t??t,x:p?.x??null,y:p?.y??null,ok:!!p?.ok,countOnly:p?.countOnly,obscured:p?.obscured});
  });
  const record={code,width,height,pxPerM:target.pxPerM,method:radius?'live-plate-rim':'live-weight-patch',samples};
  writeFileSync(output+'/'+code+'.json',JSON.stringify(record));
  console.log(code,record.method,samples.filter(s=>s.ok).length,'valid of',samples.length,'frames');
}
