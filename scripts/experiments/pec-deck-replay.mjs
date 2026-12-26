// Run from repo root with local VBT Hub pose exports and the paired workbook.
import { readFileSync } from 'node:fs';
import { readSheet } from '../vbt-hub/xlsx.mjs';
import { createFlyPath, flyVbtSpeed } from '../../features/velocity/services/pecDeck.js';
import { createLiftSession } from '../../features/standard/services/liftSession.js';
import { repConcentric } from '../../features/standard/services/velocity.js';
import { toPose, toWorld } from '../../features/standard/services/liftFeatures.js';

const name = 'Pec deck fly and reverse';
const rows = readSheet(readFileSync(`VBT speeds/Chest/${name}/${name} - VBT speeds.xlsx`),'Reps');
console.log('set,rep,Vitruve,previous,updated,error');
for (const set of [1,3,4,5]) {
  const id = 'PDF-1214-'+set;
  const reference = rows.filter(r=>r[0].trim()===id).map(r=>r[7]);
  const {frames,vw,vh} = JSON.parse(readFileSync('test-videos/.poses/vbt-hub/'+id+'.json'));
  const session = createLiftSession('fly'), path = createFlyPath();
  for (const {t,poses} of frames) {
    const out = session.push(t,poses.map(p=>toPose(p.lm)),poses.map(p=>toWorld(p.w)),vw,vh);
    path.push(t,out.lm,vw,vh);
  }
  if (reference.length!==20 || session.reps.length!==reference.length) throw Error('Check alignment for '+id);
  session.reps.forEach((rep,i)=>{
    const velocity = repConcentric(session.traceOf(rep),rep,session.reps);
    const options = {loadKg:30,result:rep.result,view:session.viewCheck(rep,velocity).score};
    const previous = flyVbtSpeed(velocity?.mv,options);
    const updated = flyVbtSpeed(velocity?.mv,{...options,projectedRate:path.rate(rep)});
    if (![updated,reference[i]].every(Number.isFinite)) throw Error('Missing measurement for '+id+' rep '+(i+1));
    console.log([id,i+1,reference[i],previous,updated,(updated-reference[i]).toFixed(3)].join(','));
  });
}
