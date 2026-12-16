import test from 'node:test';
import assert from 'node:assert/strict';
import { maintenance, makePlan } from '../services/mealPlan.js';

const adult = { age:30, heightCm:170, weightKg:70, eligible:true, sex:'female', activity:'light', diet:'mixed' };
test('2023 adult EER equations include activity exactly once',()=>{
  const categories=['sedentary','light','moderate','very'];
  for(const [sex,expected] of Object.entries({female:[2167,2337,2476,2723], male:[2520,2713,2902,3149]})){
    assert.deepEqual(categories.map(activity=>maintenance({...adult,sex,activity})),expected);
  }
});
test('missing inputs and unsupported life stages cannot create goals',()=>{
  for(const change of [{age:18},{age:30.5},{eligible:false},{eligible:null},{heightCm:NaN},{weightKg:0},{sex:''},{activity:'unknown'},{diet:'other'}])
    assert.equal(makePlan({...adult,...change}),null);
});
test('each sample menu matches its maintenance estimate within portion rounding',()=>{
  for(const diet of ['mixed','vegetarian','vegan','targets']){
    const {goals,meals}=makePlan({...adult,diet});
    assert.equal(goals.kcal,2337);
    if(diet==='targets'){
      assert.equal(meals.length,0);
      assert.deepEqual(goals,{kcal:2337,protein:117,carbs:292,fat:78});
      continue;
    }
    assert.equal(meals.length,4);
    assert.ok(Math.abs(meals.reduce((sum,m)=>sum+m.kcal,0)-goals.kcal)<15);
    const menu=meals.flatMap(m=>m.portions).join(' ');
    if(diet!=='mixed') assert.doesNotMatch(menu,/Salmon|Chicken/);
    if(diet==='vegan') assert.doesNotMatch(menu,/yoghurt/);
  }
});
