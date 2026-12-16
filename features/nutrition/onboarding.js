import { makePlan, describeEquation } from './services/mealPlan.js';

const $ = id => document.getElementById(id);
const steps = [...document.querySelectorAll('.step')];
const editing = new URLSearchParams(location.search).get('edit') === '1';
const destination = editing ? 'nutrition.html' : 'index.html';
const wantsPlan = () => $('form').elements.plan.value === 'yes';
let step = 0, basics, inputs, plan;

function show(i) {
  step=i;
  steps.forEach((s,k)=>s.classList.toggle('on',k===i));
  document.querySelectorAll('.bars i').forEach((b,k)=>b.className=k<i?'done':k===i?'now':'');
  $('count').textContent=['01   /   Profile','02   /   Nutrition','03   /   Personalise','04   /   Review'][i];
  $('back').hidden=i===0;
  $('skip').textContent=editing?'Cancel':'Skip setup';
  $('err').textContent='';
  $('go').textContent=['Continue',wantsPlan()?'Continue':'Finish setup','Preview plan','Save my plan'][i];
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
function profile() {
  const age=$('age').valueAsNumber;
  if(!Number.isInteger(age)||age<16||age>100) return error('Enter a whole age from 16 to 100.','age');
  const heightUnit=$('unit').value;
  let cm=$('cm').valueAsNumber;
  if(heightUnit==='ftin'){
    const ft=$('ft').valueAsNumber, inch=$('inch').valueAsNumber;
    if(!Number.isInteger(ft)||ft<3||ft>7) return error('Enter your height in whole feet and inches.','ft');
    if($('inch').validity.badInput || (Number.isFinite(inch)&&(inch<0||inch>=12))) return error('Inches must be between 0 and less than 12.','inch');
    cm=(ft*12+(inch||0))*2.54;
  }
  if(!(cm>=120&&cm<=230)) return error('The camera supports heights between 120 and 230 cm. Check the unit.',heightUnit==='cm'?'cm':'ft');
  const bf=$('bf').valueAsNumber;
  if($('bf').validity.badInput || (Number.isFinite(bf)&&(bf<3||bf>60))) return error('Enter 3–60% or leave body fat blank.','bf');
  basics={age,ageAt:new Date().toISOString().slice(0,10),heightCm:Math.round(cm*10)/10,heightUnit,bodyFatPct:Number.isFinite(bf)?bf:null};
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

function save(mode) {
  if(editing && mode==='skip') return location.replace(destination);
  try {
    if(!editing && !Auth.needsOnboarding()) return location.replace(destination);
    const prior=JSON.parse(localStorage.getItem('jarvis_profile')||'{}');
    const next={...prior,savedAt:new Date().toISOString()};
    const entries={};
    if(mode==='skip') next.skipped=true;
    else {
      Object.assign(next,basics,{skipped:false,mealPlanning:mode});
      entries.arete_lab_height_cm=String(basics.heightCm);
      if(mode==='auto'){
        Object.assign(next,inputs,{mealPlan:{...plan,method:'DRI-2023'}});
        delete next.activityFactor;
        const current=JSON.parse(localStorage.getItem('jarvis_nutrition_goals')||'{}');
        entries.jarvis_nutrition_goals=JSON.stringify({...current,...plan.goals});
      }else delete next.mealPlan;
    }
    entries.jarvis_profile=JSON.stringify(next);
    const previous=[];
    try {
      for(const [key,value] of Object.entries(entries)){
        previous.push([key,localStorage.getItem(key)]);
        localStorage.setItem(key,value);
      }
    }catch(e){
      for(const [key,value] of previous.reverse()){
        if(value==null) localStorage.removeItem(key);
        else localStorage.setItem(key,value);
      }
      throw e;
    }
    Auth.clearOnboarding();
    location.replace(destination);
  }catch {error('Couldn’t save setup. Check available device storage and try again.');}
}

function start(){
  if(!editing && !Auth.needsOnboarding()) return location.replace(destination);
  if(editing){
    const old=JSON.parse(localStorage.getItem('jarvis_profile')||'{}');
    $('age').value=old.age??'';
    $('cm').value=localStorage.getItem('arete_lab_height_cm')||old.heightCm||'';
    $('bf').value=old.bodyFatPct??'';
    $('weight').value=old.weightKg??'';
    $('sex').value=old.sex||'';
    $('activity').value=old.activity||'';
    $('diet').value=old.diet||'mixed';
    steps[0].querySelector('h1').textContent='Your profile';
  }
  $('unit').onchange=units;
  $('wu').onchange=()=>{ $('weight').value=''; };
  $('form').onchange=()=>{if(step===1) $('go').textContent=wantsPlan()?'Continue':'Finish setup';};
  $('form').onsubmit=e=>{
    e.preventDefault();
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
}
start();
