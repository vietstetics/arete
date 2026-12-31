// The phase signal and the point whose travel we estimate are deliberately
// separate. For example, the knee angle identifies a leg extension while the
// ankle traces its arc. A body landmark never measures stack or plate speed.
import { REGISTRY } from '../data/trackingRegistry.js';
import { VBT_EXERCISES } from '../data/vbtExercises.js';
import { ISO_ACTIONS } from '../../isometric/data/actions.js';

const normalize = value => String(value ?? '').toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const names = new Map(), byId = new Map();
function register(name, id) {
  if (!names.has(normalize(name))) names.set(normalize(name),name);
  if (id) byId.set(normalize(id),name);
}
for (const entry of REGISTRY) register(entry.name,entry.id);
for (const entry of globalThis.formCatalog ?? []) register(entry.name,entry.id);
for (const action of ISO_ACTIONS) register(action.name);
for (const name of [
  'Barbell Deadlift','Machine Chest Press','Machine Pec Fly','Machine Hip Thrust',
  'Machine Hip Abduction','Machine Hip Adduction','Machine Leg Extension',
  'Machine Seated Cable Row','Landmine Press','Single Arm Landmine Press',
  'Triceps Extension','Cable Extension','Hamstring Curl','Seated Hamstring Curl',
  'Biceps Curl','Bicep Curl','Skullcrusher','Tbar Row','Seated Cable Row','Sagittal Plane Row',
  'Incline Machine Chest Press','Rope Triceps Pushdown','Chest Fly','Chest Press','Shoulder Press',
  'Hip Adduction','Hip Abduction','Hip Adduction Machine','Seated Hip Adduction','Seated Hip Abduction',
  'Leg Curl Machine','Neck Curl','Neck Extension','Back Squat','Cable Adduction',
]) register(name);
for (const entry of VBT_EXERCISES) register(entry.name,entry.id);
for (const entry of REGISTRY) for (const alias of entry.aliases) register(alias);

const elbow = ['shoulder','elbow','wrist'];
const shoulder = ['hip','shoulder','elbow'];
const hip = ['shoulder','hip','knee'];
const knee = ['hip','knee','ankle'];
const ankle = ['knee','ankle','toe'];
const neck = ['ear','shoulder','hip'];
const side = 'Film from the side, level with the moving joint. Keep the working side in view.';
const front = 'Face the camera. Keep both sides of your body in view.';
const verticalView = {hint:'Film from the front or side. Keep your torso in view and the phone level.'};

function movement(family, point, angle, curve, direction, first, plane='side', options={}) {
  return {family,mode:'dynamic',plane,point,curve,angle,direction,first,
    reference:'body',bilateral:curve==='width',hint:plane==='front'?front:side,...options};
}
const proxy = {reference:'bar-proxy'};
const unsupported = hint => ({family:'unsupported',mode:'unsupported',plane:'either',
  point:null,angle:null,curve:null,first:null,direction:null,bilateral:false,reference:'body',hint});
function hold(point,angle,plane='side') {
  return {family:'hold',mode:'hold',plane,point,angle,curve:null,direction:null,first:null,
    bilateral:false,reference:'body',hint:'Hold a steady position. This exercise has no repeating concentric stroke.'};
}

// Manual entries describe the stroke itself. Selecting one is explicit and
// cannot accidentally label a body measurement as a bar or machine reading.
const manual = new Map();
function addManual(label, ...args) {
  const name='Manual · '+label;
  register(name);
  manual.set(normalize(name),movement('manual',...args));
}
addManual('Wrist rise','wrist',elbow,'vertical',1,'up');
addManual('Wrist lower','wrist',elbow,'vertical',-1,'up');
addManual('Shoulder rise','shoulder',null,'vertical',1,'up');
addManual('Hip rise','hip',hip,'vertical',1,'up');
addManual('Knee rise','knee',hip,'vertical',1,'up');
addManual('Ankle rise','ankle',knee,'vertical',1,'up');
addManual('Elbow bend','wrist',elbow,'angle',-1,'up');
addManual('Elbow straighten','wrist',elbow,'angle',1,'up');
addManual('Knee bend','ankle',knee,'angle',-1,'up');
addManual('Knee straighten','ankle',knee,'angle',1,'up');
addManual('Hands apart','wrist',null,'width',1,'up','front');
addManual('Hands together','wrist',null,'width',-1,'up','front');
addManual('Knees apart','knee',null,'width',1,'up','front');
addManual('Knees together','knee',null,'width',-1,'up','front');
export const LIFT_NAMES = [...names.values()].sort((a,b)=>a.localeCompare(b,'en'));

const holdSetups = new Map(ISO_ACTIONS.map(({name,setup})=>[normalize(name), setup]));
const holdProfiles = {
  shoulder: hold('shoulder',shoulder), shoulderFront: hold('shoulder',shoulder,'front'),
  goalpost: hold('elbow',elbow,'front'), scapula: hold('shoulder',null,'front'),
  arms: hold('elbow',elbow), legs: hold('knee',knee), ankle: hold('ankle',ankle),
  hipFront: hold('knee',hip,'front'), hinge: hold('hip',hip),
};

// Ordered from specific variants to families. Full-word tests avoid e.g.
// treating a leg curl as an elbow curl or a leg press as a bench press.
function classify(n) {
  if (manual.has(n)) return manual.get(n);
  if (holdSetups.has(n)) return holdProfiles[holdSetups.get(n)];
  if (n==='hip adduction abduction machine') return unsupported('Choose Machine Hip Adduction or Machine Hip Abduction.');
  if (n==='pec deck fly and reverse') return unsupported('Choose Machine Pec Fly or Reverse Pec Deck.');
  if (n==='neck machine') return unsupported('Choose Neck Curl or Neck Extension for a side-on view of the working motion.');
  if (/\beccentric\b/.test(n)) return unsupported('A lowering-only exercise has no unassisted concentric stroke to measure.');
  if (/side plank lateral raise/.test(n)) return movement('lateralRaise','wrist',shoulder,'angle',1,'up','front');
  if (/\b(isometric|hold|plank|wall sit|dead hang|towel hang|plate pinch|single leg balance)\b/.test(n) && !/balance reach/.test(n)) {
    if (/squat|wall sit|balance|knee/.test(n)) return hold('knee',knee);
    if (/neck/.test(n)) return hold('shoulder',neck);
    if (/curl|press|pull|elbow extension|dip|support/.test(n) && !/plank|mid thigh/.test(n)) return hold('elbow',elbow);
    if (/ankle|calf/.test(n)) return hold('ankle',ankle);
    if (/shoulder|hang|overhead/.test(n)) return hold('shoulder',shoulder);
    return hold('hip',hip);
  }
  if (/\b(wrist|finger|forearm pronation)\b/.test(n)) return unsupported('The pose model cannot resolve finger motion, wrist rotation or a short hand stroke reliably.');
  if (/\b(carry|walk|walks|crawl|hiking|swim|cycling|ride|treadmill|run|running|sprint|hill climb|rowing|ski erg|bike|elliptical|arc trainer|stair climber|versaclimber|battle ropes|sled|shadow boxing|bounds|bound|hop|hops|landing|jump rope)\b/.test(n))
    return unsupported('This is a locomotion, landing or conditioning drill. Track time or distance separately.');
  if (/\b(stretch|mobilization|test|roller|pelvic tilt|range of motion|chin tuck|shoulder rolls|hip switches|cat camel|rock backs|hip flexor rock|knee hugs|hip circles|arm circles|ankle circles|dislocates|pass throughs|thoracic extension|pilates mermaid|balance reach)\b/.test(n))
    return unsupported('Use a range-of-motion assessment for this drill. A concentric lift speed is not defined.');
  if (/\b(rotation|rotate|rotary|russian twist|wood chopper|cable chop|open book|halo|windmill|suspension power pull)\b/.test(n))
    return unsupported('Rotation moves into and out of the camera plane. A single view cannot recover the full path.');
  if (/\b(clean|snatch(?! grip deadlift)|jerk|burpee|thruster|jump|jumping|squat thrusts|devil press|man maker|turkish get up|wall ball|medicine ball|scarecrow|atomic push up|squat row|squat to calf|squat to stand|raise to front|raise and pullover|y t raises|body saw|dead bug|bird dog|mountain climber|sprinter start|leg swings)\b/.test(n))
    return unsupported('This movement has several phases or leaves the ground. A single lift curve would miscount reps.');

  // Lower body and hinges
  if (/shrug/.test(n)) return movement('shrug','shoulder',null,'vertical',1,'up','front');
  if (/\b(calf|soleus)\b/.test(n)) return movement('calfRaise','heel',ankle,'vertical',1,'up','side',
    {hint:'Film from the side with the heel and toes fully visible. Keep the forefoot still.'});
  if (/tibialis/.test(n)) return movement('tibialisRaise','toe',ankle,'angle',-1,'up','side',
    {hint:'Film the lower leg side-on with the heel planted and toes visible.'});
  if (/\bhip (abduction|adduction)\b|cable adduction|clamshell|fire hydrant/.test(n)) {
    const open=!/adduction/.test(n);
    if (/machine|clamshell|seated|^hip (abduction|adduction)$/.test(n))
      return movement(open?'hipAbduction':'hipAdduction','knee',hip,'width',open?1:-1,'up','front',
        {hint:'Face the camera with both knees visible throughout. Keep your hips still.'});
    return movement(open?'standingAbduction':'standingAdduction','ankle',hip,'angle',open?-1:1,'up','front',
      {hint:'Face the camera. Keep the working hip, knee and ankle visible and your trunk upright.'});
  }
  if (/slider adductor/.test(n)) return movement('adductorSlide','ankle',null,'width',-1,'down','front');
  if (/leg press/.test(n)) return movement('legPress','ankle',knee,'distance',1,'down','side',
    {anchor:'hip',hint:'Film side-on with the hips and ankles visible. Start with legs extended.'});
  if (/\bleg extension/.test(n)) return movement('legExtension','ankle',knee,'angle',1,'up');
  if (/nordic|glute ham/.test(n)) return movement('nordic','shoulder',knee,'angle',-1,'down');
  if (/\b(leg|hamstring) curls?\b/.test(n)) return movement('legCurl','ankle',knee,'angle',-1,'up');
  if (/\b(hip thrust|glute bridge|frog pump|hip press)\b/.test(n)) return movement('hipThrust','hip',hip,'vertical',1,'up');
  if (/\b(hip extension|hyperextension|kickback|kickbacks)\b/.test(n) && !/tricep/.test(n))
    return movement('hipExtension','ankle',hip,'horizontal',1,'up','side',{anchor:'hip'});
  if (/\b(hip flexion|knee raise|knee raises|leg raise|leg raises|toes to bar|knee tuck|reverse crunch|v up|pike)\b/.test(n) && !/push up/.test(n))
    return movement('hipFlexion',/knee/.test(n)?'knee':'ankle',hip,'angle',-1,'up');
  if (/\bdeadlifts?\b|rack pull|\brdl\b/.test(n)) {
    const top=/romanian|stiff leg|rdl/.test(n);
    if (/bodyweight|lever|machine deadlift|hamstring sweeps/.test(n))
      return movement('hinge','shoulder',hip,'angle',1,'down');
    return movement('deadlift','wrist',hip,'vertical',1,top?'down':'up','side',
      /dumbbell|kettlebell|band|single legged/.test(n)?{}:proxy);
  }
  if (/good morning|\bhinge\b|jefferson curl|pull through/.test(n)) return movement('hinge','shoulder',hip,'angle',1,'down');
  if (/back extension|superman|dragon flag|spinal extension/.test(n)) return movement('backExtension','shoulder',hip,'vertical',1,'up');
  if (/kettlebell swing/.test(n)) return movement('swing','wrist',shoulder,'vertical',1,'up');
  if (/\b(step up|step down)\b/.test(n)) return movement('step','hip',knee,'vertical',1,/step down/.test(n)?'down':'up');
  if (/\b(squats?|lunges?)\b/.test(n)) {
    const bar=/^(squat|back squat|front squat|pause squat)$|barbell|smith|\bbar squat\b|zercher/.test(n) && !/hack/.test(n);
    return movement('squat',bar?'shoulder':'hip',knee,'vertical',1,'down',/lateral|cossack/.test(n)?'front':'side',bar?proxy:{});
  }

  // Upper body
  if (/\b(landmine|land mind) press\b/.test(n)) return movement('landminePress','wrist',elbow,'angle',1,'up');
  if (/push ?ups?|\bdips?\b/.test(n)) {
    if (/machine dip/.test(n))return movement('triceps','wrist',elbow,'angle',1,'up');
    if (/dip/.test(n))return movement('dip','hip',elbow,'vertical',1,'down','either',verticalView);
    return movement('pushUp','shoulder',elbow,'vertical',1,'down');
  }
  if (/pull ?ups?|chin ?ups?|muscle up/.test(n)) return movement('pullUp','hip',elbow,'vertical',1,'up','either',verticalView);
  if (/straight arm lat pull|pullover/.test(n)) return movement('pullover','wrist',shoulder,'angle',-1,/barbell|dumbbell/.test(n)?'down':'up');
  if (/pull ?down/.test(n)) return movement('pulldown','wrist',elbow,'vertical',-1,'up','front',
    {pairedHeight:!/single|one arm|alternating|unilateral/.test(n)});
  if (/upright row/.test(n)) return movement('uprightRow','wrist',elbow,'vertical',1,'up','front');
  if (/inverted row|doorframe row|suspension .*row|suspension row|suspension .*curl|suspension face pull/.test(n))
    return movement('bodyRow','shoulder',elbow,'distance',-1,'up','side',{anchor:'wrist'});
  if (/\bt ?bar rows?\b/.test(n))return movement('tbar','wrist',elbow,'distance',-1,'up','side',{anchor:'shoulder'});
  if (/sagittal plane row/.test(n))return movement('row','wrist',elbow,'horizontal',-1,'up','side',
    {anchor:'shoulder',signed:true,hint:'Film from the side, with your hands, shoulders and head in view. Start with the arm extended.'});
  if (/\brows?\b|face pull/.test(n)) return movement('row','wrist',elbow,'angle',-1,'up');
  if (/lateral raise|suspension y raise/.test(n)) return movement('lateralRaise',/machine/.test(n)?'elbow':'wrist',shoulder,'angle',1,'up','front');
  if (/front raise|suspension i raise/.test(n)) return movement('frontRaise','wrist',shoulder,'angle',1,'up');
  if (/reverse fly|rear delt fly|reverse pec deck|suspension [tw] fly/.test(n))
    return movement('reverseFly','wrist',shoulder,'width',1,'up','front');
  if (/\bfly\b|pec deck/.test(n)) {
    if (/single arm|one arm/.test(n))return movement('singleFly','wrist',null,'horizontal',-1,'up','front',{anchor:'shoulder'});
    return movement('fly','wrist',shoulder,'width',-1,/dumbbell|suspension/.test(n)?'down':'up','front');
  }
  if (/neck curl|neck extension/.test(n))return movement('neck','ear',neck,'vertical',1,'up');
  if (/\bcurls?\b/.test(n)) return movement('curl','wrist',elbow,'angle',-1,'up');
  if (/tricep|skull ?crusher|push ?down|overhead (straight bar |cable )?extension|cable extension|tate press|jm press/.test(n))
    return movement('triceps','wrist',elbow,'angle',1,/skull|tate|jm press/.test(n)?'down':'up');
  if (/\bbench\b|floor press|low incline smith press|incline dumbbell press/.test(n) && !/pull|raise|cable/.test(n))
    return movement('bench','wrist',elbow,'vertical',1,'down','side',/dumbbell|kettlebell|^floor press$/.test(n)?{}:proxy);
  if (/\b(shoulder press|overhead press|military press|ohp|z press|push press|arnold press|neck press|bradford press|cuban press)\b/.test(n))
    return movement('shoulderPress','wrist',elbow,'vertical',1,'up',/side on|single arm/.test(n)?'side':'front');
  if (/pallof press/.test(n))return movement('pallofPress','wrist',elbow,'angle',1,'up');
  if (/chest press|machine press|cable .*bench press|cable bench press|suspension clock press|anti gravity press/.test(n))
    return movement('chestPress',/suspension/.test(n)?'shoulder':'wrist',elbow,'angle',1,/suspension/.test(n)?'down':'up');
  if (/\b(crunch|crunches|sit ?up)\b/.test(n)) return movement('crunch','shoulder',hip,'angle',-1,'up');
  if (/side bend/.test(n)) return movement('sideBend','shoulder',hip,'angle',1,'down','front');
  if (/rollout/.test(n)) return movement('rollout','wrist',shoulder,'angle',-1,'down');
  return unsupported('Choose a specific lift with one clearly visible moving joint.');
}

export function profileForLift(value) {
  const input=typeof value==='object' ? value?.name ?? value?.id : value;
  const key=normalize(input);
  const name=names.get(key) ?? byId.get(key) ?? String(input??'').trim();
  const normalized=normalize(name);
  return {id:normalized.replaceAll(' ','-'),name,...classify(normalized)};
}
