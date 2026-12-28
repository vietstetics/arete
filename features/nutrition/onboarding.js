import { makePlan, describeEquation } from './services/mealPlan.js';
import { setupScan } from '../velocity/bodyScan.js';

const $ = id => document.getElementById(id);
const steps = [...document.querySelectorAll('.step')];
const params = new URLSearchParams(location.search);
const previewMode = params.has('preview');
const editing = !previewMode && params.get('edit') === '1';
const scanOnly = editing && params.get('scan')==='1';
const destination = scanOnly && params.get('from')==='settings' ? 'settings.html' : editing ? 'nutrition.html' : 'index.html';
const wantsPlan = () => $('form').elements.plan.value === 'yes';
let step = 0, basics, inputs, plan, scanFor;

function show(i) {
  step=i;
  steps.forEach((s,k)=>s.classList.toggle('on',k===i));
  document.querySelectorAll('.bars i').forEach((b,k)=>b.className=k<i?'done':k===i?'now':'');
  $('count').textContent=['01   /   Profile','02   /   Nutrition','03   /   Personalise','04   /   Review'][i];
  $('back').hidden=i===0;
  $('profile-only').hidden=!editing || i!==0;
  $('skip').textContent=editing?'Cancel':'Skip setup';
  $('err').textContent='';
  $('go').textContent=['Continue',wantsPlan()?'Continue':'Finish setup','Preview plan','Save my plan'][i];
  if(previewMode && i===3)$('go').textContent='Preview saved data';
  window.scrollTo(0,0);
  const heading=steps[i].querySelector('h1');
  heading.tabIndex=-1;
  heading.focus({preventScroll:true});
}
function error(message,id) {
  $('err').textContent=message;
  if(id) $(id).focus();
}
function units() {
  const metric=$('unit').value==='cm';
  $('metric').hidden=!metric;
  $('feet').hidden=$('inches').hidden=metric;
}
function readHeight() {
  const heightUnit=$('unit').value;
  let cm=$('cm').valueAsNumber;
  if(heightUnit==='ftin'){
    const ft=$('ft').valueAsNumber, inch=$('inch').valueAsNumber;
    if(!Number.isInteger(ft)||ft<3||ft>7) return error('Enter your height in whole feet and inches.','ft');
    if($('inch').validity.badInput || (Number.isFinite(inch)&&(inch<0||inch>=12))) return error('Inches must be between 0 and less than 12.','inch');
    cm=(ft*12+(inch||0))*2.54;
  }
  if(!(cm>=120&&cm<=230)) return error('The camera supports heights between 120 and 230 cm. Check the unit.',heightUnit==='cm'?'cm':'ft');
  $('err').textContent='';
  return Math.round(cm*10)/10;
}
function profile(only=false) {
  const age=$('age').valueAsNumber;
  if(!Number.isInteger(age)||age<16||age>100) return error('Enter a whole age from 16 to 100.','age');
  const cm=readHeight();
  if(!cm)return;
  const heightUnit=$('unit').value;
  const bf=$('bf').valueAsNumber;
  if($('bf').validity.badInput || (Number.isFinite(bf)&&(bf<3||bf>60))) return error('Enter 3–60% or leave body fat blank.','bf');
  basics={age,ageAt:new Date().toISOString().slice(0,10),heightCm:Math.round(cm*10)/10,heightUnit,bodyFatPct:Number.isFinite(bf)?bf:null};
  if(only)return save('profile');
  $('yes').hidden=age<19;
  if(age<19){
    $('form').elements.plan.value='no';
    $('offer').textContent='The automatic calculator is for ages 19 and up. You can still use Nutrition to log meals and follow your own plan.';
  }else $('offer').textContent='Get a daily estimate for maintaining your weight. You can review it before saving or choose your own goals.';
  show(1);
}
function preview() {
  const weightKg=$('weight').valueAsNumber*($('wu').value==='lb'?0.45359237:1);
  if(!(weightKg>20&&weightKg<400)) return error('Check your weight and the selected unit.','weight');
  if(!$('sex').value) return error('Choose the equation to use.','sex');
  if(!$('activity').value) return error('Choose your daily activity.','activity');
  if(!$('eligible').checked) return error('Confirm the adult equation applies, or choose your own plan.','eligible');
  inputs={...basics, weightKg:Math.round(weightKg*100)/100,sex:$('sex').value,activity:$('activity').value,diet:$('diet').value};
  plan=makePlan({...inputs,eligible:true});
  if(!plan) return error('We can’t estimate this profile. Check your entries or use your own plan.');
  const {kcal,protein,carbs,fat}=plan.goals;
  $('preview').innerHTML=`<strong>${kcal.toLocaleString()} kcal</strong>Protein ${protein} g · Carbs ${carbs} g · Fat ${fat} g
    ${plan.meals.length?`<p class="hint">Sample day · cooked weights unless marked dry. Portions are rounded. Check ingredients before use.</p><ul>${plan.meals.map(m=>`<li><b>${m.title}<span>${m.kcal} kcal</span></b><p class="hint">${m.portions.join(' · ')}</p></li>`).join('')}</ul>`:''}`;
  $('formula').textContent=describeEquation(inputs);
  $('method').textContent=plan.meals.length?'Arete scales a sample menu to your calorie estimate and totals macros from the food diary. This example does not assess micronutrient needs.':'Arete uses 20% protein, 50% carbohydrate and 30% fat, a preset within the adult reference ranges.';
  show(3);
}

async function save(mode) {
  if(editing && mode==='skip') return location.replace(destination);
  try {
    if(!previewMode && !editing && !Auth.needsOnboarding()) return location.replace(destination);
    const prior=previewMode?{}:JSON.parse(localStorage.getItem('jarvis_profile')||'{}');
    const next={...prior,savedAt:new Date().toISOString()};
    const entries={};
    if(mode==='skip') next.skipped=true;
    else {
      Object.assign(next,basics,{skipped:false});
      if(mode!=='profile' && mode!=='scan')next.mealPlanning=mode;
      const scan=scanFor(basics.heightCm);
      if(scanFor.removed()){
        delete next.bodyCalibration;
        next.bodyCalibrationUpdatedAt=Date.now();
      }else if(scan && (previewMode || scanFor.changed())){
        next.bodyCalibration=scan;
        next.bodyCalibrationUpdatedAt=Date.now();
      }else if(!scan && (mode==='scan'||scanFor.changed())) return error('Complete a scan at the height shown before saving.');
      entries.arete_lab_height_cm=String(basics.heightCm);
      if(mode==='auto'){
        Object.assign(next,inputs,{mealPlan:{...plan,method:'DRI-2023'}});
        delete next.activityFactor;
        const current=previewMode?{}:JSON.parse(localStorage.getItem('jarvis_nutrition_goals')||'{}');
        entries.jarvis_nutrition_goals=JSON.stringify({...current,...plan.goals});
      }else if(mode==='manual') delete next.mealPlan;
    }
    entries.jarvis_profile=JSON.stringify(next);
    if(previewMode){
      $('form').hidden=$('count').hidden=document.querySelector('.bars').hidden=true;
      $('back').hidden=$('skip').hidden=true;
      $('dev-note').textContent='Preview complete. These are the values Arete would save.';
      $('dev-results').textContent=JSON.stringify(Object.fromEntries(Object.entries(entries).map(([key,value])=>[key,JSON.parse(value)])),null,2);
      $('dev-results').hidden=false;
      window.scrollTo(0,0);
      return;
    }
    const previous=[];
    try {
      for(const [key,value] of Object.entries(entries)){
        previous.push([key,localStorage.getItem(key)]);
        localStorage.setItem(key,value);
        if(localStorage.getItem(key)!==value)throw new Error('Storage unavailable');
      }
    }catch(e){
      for(const [key,value] of previous.reverse()){
        if(value==null) localStorage.removeItem(key);
        else localStorage.setItem(key,value);
      }
      throw e;
    }
    const cloud=Auth.isConfigured();
    if(cloud){
      $('go').disabled=true;
      const sync=Auth.syncProfile();
      const synced=await Promise.race([sync,new Promise(resolve=>setTimeout(()=>resolve(false),4000))]);
      $('go').disabled=false;
      if(mode==='scan') $('scan-confirm').textContent=(scanFor.removed()?'Removal saved':'Measurements saved')+
        (synced?' to your account.':' on this device. Account sync pending.');
    }
    if(mode==='scan'){
      $('err').textContent='';
      if(!cloud)$('scan-confirm').textContent=scanFor.removed()?'Removal saved on this device.':'Measurements and height saved to your profile on this device.';
      scanFor.saved();
      $('skip').textContent='Done';
      return;
    }
    Auth.clearOnboarding();
    location.replace(destination);
  }catch {error('Couldn’t save setup. Check available device storage and try again.');}
}

async function start(){
  if(!previewMode && Auth.isConfigured()){
    await window.__areteAuthReady;
    await Promise.race([window.__areteProfileReady,new Promise(resolve=>setTimeout(resolve,4000))]);
  }
  if(!previewMode && !editing && !Auth.needsOnboarding()) return location.replace(destination);
  let stored;
  if(previewMode){
    try {
      const response=await fetch('/__dev/ping',{cache:'no-store',headers:{'X-Dev-Key':localStorage.getItem('arete.devkey')||''},signal:AbortSignal.timeout(5000)});
      const dev=await response.json();
      if(!dev.dev || !dev.paired)throw new Error();
    } catch {location.replace('index.html');return;}
    $('dev-preview').hidden=false;
    const mode=params.get('preview');
    if(mode==='scan'||mode==='meals'){
      $('age').value=30;
      $('cm').value=170;
      if(mode==='scan'){
        stored={method:'sample',heightCm:170,values:{upperArm:31,forearm:25,shoulders:39,torso:49,thigh:42,shin:41}};
        $('dev-note').textContent='Example measurements. To store a real scan, open Dev → Body scan · Scan and save.';
      }else{
        $('dev-note').textContent='Example profile · 30 years old, 170 cm. Change any answers to try another plan.';
        $('weight').value=70;
        $('sex').value='female';
        $('activity').value='light';
      }
    }
  }
  if(editing){
    const old=JSON.parse(localStorage.getItem('jarvis_profile')||'{}');
    $('age').value=old.age??'';
    $('cm').value=old.heightCm||localStorage.getItem('arete_lab_height_cm')||'';
    stored=old.bodyCalibration;
    $('bf').value=old.bodyFatPct??'';
    $('weight').value=old.weightKg??'';
    $('sex').value=old.sex||'';
    $('activity').value=old.activity||'';
    $('diet').value=old.diet||'mixed';
    steps[0].querySelector('h1').textContent='Your profile';
  }
  scanFor=setupScan(readHeight,stored?.values && (stored.method==='front-t-v1' || previewMode) ? stored : null,scanOnly);
  $('profile-only').onclick=()=>profile(true);
  $('unit').onchange=units;
  $('wu').onchange=()=>{ $('weight').value=''; };
  $('form').onchange=()=>{if(step===1) $('go').textContent=wantsPlan()?'Continue':'Finish setup';};
  $('form').onsubmit=e=>{
    e.preventDefault();
    if(scanOnly){
      const heightCm=readHeight();
      if(!heightCm)return;
      basics={heightCm,heightUnit:$('unit').value};
      return save('scan');
    }
    if(step===0) return profile();
    if(step===1){
      if(!$('form').elements.plan.value) return error('Choose whether you want a plan.');
      return wantsPlan() && basics.age>=19 ? show(2) : save('manual');
    }
    if(step===2) return preview();
    save('auto');
  };
  $('skip').onclick=()=>save('skip');
  $('back').onclick=()=>show(step-1);
  $('manual').onclick=$('decline').onclick=()=>save('manual');
  units();
  show(0);
  if(scanOnly){
    $('profile-only').hidden=true;
    $('age').required=false;
    for(const id of ['age','bf']) $(id).closest('label').hidden=true;
    steps[0].querySelector('h1').textContent='Body scan';
    steps[0].querySelector('.lede').textContent='Check your height, then scan. Save here to update your real profile without changing nutrition.';
    steps[0].querySelector('.hint:last-child').hidden=true;
    document.querySelector('.bars').hidden=true;
    $('count').textContent='Your profile';
    $('go').textContent='Save measurements';
    const confirm=document.createElement('p');
    confirm.id='scan-confirm';
    confirm.setAttribute('role','status');
    $('go').before(confirm);
    $('form').addEventListener('input',()=>{confirm.textContent='';});
    $('scan-start').addEventListener('click',()=>{confirm.textContent='';});
    $('scan-results').addEventListener('click',()=>{confirm.textContent='';});
  }
  if(previewMode && params.get('preview')==='meals'){
    profile();
    $('form').elements.plan.value='yes';
    show(2);
  }
}
start();
