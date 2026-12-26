// Run from repo root after decoding the four demos into test-videos/lmNNN.bin
// ffmpeg -i INPUT -vf fps=50,scale=960:540,format=gray -f rawvideo OUTPUT
// Supply validation-data/external/zhao-landmine-2026 as the first argument.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shaftReader, landmineReps } from '../../../features/velocity/services/landmine.js';

// Setup marks in 540 x 304 preview coordinates, as in the upload flow.
const marks = { '001':[421,233,166,155], '002':[393,232,173,96],
  '003':[443,276,143,105], '050':[445,227,228,158] };
const point = (x,y) => ({x:x*960/540, y:y*540/304});
const frameSize = 960*540;
console.log('video,fps,rep,GymAware,ARETE,error');
for (const [id,[x,y,u,v]] of Object.entries(marks)) {
  const reference = [];
  if (id==='001' || id==='050') {
    const csv = readFileSync(join(process.argv[2], 'extracted/LP_data/GymAware_rawdata', id+'.csv'),'utf8').split(/\r?\n/);
    const col = csv.find(l=>l.startsWith('Row Type')).split(',').findIndex(h=>/Mean Velocity/.test(h));
    for (const line of csv.filter(l=>l.startsWith('Rep,'))) reference.push(+line.split(',')[col]);
    if (reference.length!==3 || !reference.every(Number.isFinite)) throw Error('Invalid reference');
  }
  const frames = readFileSync('test-videos/lm'+id+'.bin');
  const read = shaftReader(960,540,point(x,y),point(u,v));
  const trace = [];
  for (let i=0;i<frames.length;i+=frameSize) {
    trace.push({t:trace.length/50, ...read(frames.subarray(i,i+frameSize))});
  }
  for (const fps of [50,30]) {
    const samples = Array.from({length:Math.floor(trace.length*fps/50)},(_,j)=>trace[Math.floor((j+0.5)*50/fps)]);
    const reps = landmineReps(samples,2.05);
    if (reps.length!==3) throw Error(id+' at '+fps+' fps counted '+reps.length+' of 3');
    reps.forEach(({mean},i)=>console.log([id,fps,i+1,reference[i],mean.toFixed(5),
      reference.length?(mean-reference[i]).toFixed(5):''].join(',')));
  }
}
