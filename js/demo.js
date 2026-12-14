export const DEMO_KEY = 'arete-demo-data';

export function demoData(now = new Date()) {
  const email = 'alex@example.test';
  const dateKey = date => [date.getFullYear(), date.getMonth()+1, date.getDate()]
    .map(part => String(part).padStart(2,'0')).join('-');
  const offset = (days, hour = 7) => new Date(now.getFullYear(), now.getMonth(), now.getDate()-days, hour);
  const today = dateKey(now);
  const workouts = [], records = [], meals = {}, steps = {}, water = {}, weights = [], health = [], sleep = [];
  const exercises = [
    {name:'Back Squat', registry:'squat', weight:100, speed:0.63},
    {name:'Bench Press', registry:'bench', weight:75, speed:0.57},
    {name:'Deadlift', registry:'deadlift', weight:120, speed:0.67},
  ];
  const muscles = {
    squat: [['quads-l','quads-r'], ['glutes-l','glutes-r']],
    bench: [['chest-l','chest-r'], ['triceps-l','triceps-r']],
    deadlift: [['glutes-l','glutes-r','lower-back'], ['hamstrings-l','hamstrings-r']],
  };
  const routine = {id:'demo-routine', name:'Full body strength', exercises:exercises.map(({name}) => ({name, targetSets:3, targetReps:5}))};
  const plan = {planId:'demo-plan', id:'demo-version', name:'Strength foundations', routines:[routine],
    mode:'custom', assignments:{[now.getDay()]:routine.id}, startDate:dateKey(offset(55)), effectiveFrom:dateKey(offset(55)), createdAt:+offset(55)};
  for (let days = 55; days >= 0; days--) {
    const date = dateKey(offset(days));
    steps[date] = {date, steps:days ? 7600+(days*1379)%4300 : 8432, goal:10000, source:'manual'};
    weights.push({date, kg:+(78.2+days*0.027+Math.sin(days)*0.25).toFixed(1)});
    water[date] = days ? 2000+(days%4)*250 : 1750;
    meals[date] = [
      ['breakfast','Blueberry oats with Greek yogurt',510,32,65,13,'08:00'],
      ['lunch','Chicken and rice bowl',680,49,79,19,'12:30'],
      ['snack','Banana and protein shake',295,27,35,5,'15:00'],
      ['dinner','Salmon, potatoes and greens',710,46,69,28,'18:45'],
    ].slice(0,days ? 4 : 3).map(([meal,name,kcal,protein,carbs,fat,time], index) =>
      ({id:date+'-'+index, meal, name, kcal, protein, carbs, fat, time, serving:'1 portion', qty:1}));
    sleep.push({date,onset:'23:10',wake:'07:00',quality:7+days%3,source:'manual'});
    for (const [type,value,unit] of [['steps',steps[date].steps,'count'],['resting_heart_rate',54+days%7,'bpm'],['hrv',62+days%12,'ms']]) {
      const startTime = offset(days).toISOString();
      health.push({type,value,unit,startTime,sourceProvider:'apple_health',sourceRecordId:date+'-'+type,importedAt:startTime});
    }
    if (days && days%3) continue;
    const id = 'demo-workout-'+days;
    const time = days ? +offset(days) : +now-3600000;
    workouts.push({id,userId:email,name:routine.name,startedAt:time,completedAt:time+2700000,
      date,planId:plan.planId,routineId:routine.id,exercises:exercises.map(({name,registry,weight,speed}, exerciseIndex) => ({
        id:id+'-'+registry,name,equipmentKey:'demo rack',
        primaryMuscles:muscles[registry][0],secondaryMuscles:muscles[registry][1],
        sets:[0,1,2].map(setIndex => {
          const setId = id+'-'+registry+'-'+setIndex;
          const profileSet = days === 12;
          const loadKg = profileSet ? weight-10*(2-setIndex) : setIndex === 2 || days === 6 || days === 15 ? weight-10 : weight;
          const at = time+exerciseIndex*600000+setIndex*180000;
          const reps = [0,-0.025,-0.075,-0.11,-0.147].map((drop,index) => {
            const mcv = +(speed+drop-days*0.0014+Math.sin(days)*0.009-setIndex*0.023+(weight-loadKg)*0.006).toFixed(3);
            return {n:index+1,result:'counted',velocity:'ok',mcv,mcvOwn:mcv,distance:0.48,T:0.48/mcv,tStart:index*3,
              eccentricSec:1.4,pauseSec:0.3,isStandard:index===0,measurementQuality:{class:'reliable'}};
          });
          const lossPct = 100*(1-reps.at(-1).mcv/reps[0].mcv);
          const velocity = {v:2,id:setId+'-velocity',setId,workoutId:id,sessionId:id,userId:email,exercise:name,exerciseId:registry,at,
            source:'plate',tracker:'plate3d-live',units:'m/s',metric:'mean-concentric-velocity',measurementVersion:'own-concentric-v2',
            equipmentKey:'demo rack',protocol:'same rack and camera position',loadConvention:'Total barbell',calibrationVersion:'demo-v1',
            calibration:{version:'demo-v1',diameterM:0.45, status:'confirmed'},quality:{accepted:true},maximalIntent:true,
            trackingProfile:{id:registry,variant:'barbell',target:'plate',measured:'plate',matches:true,quantity:'vertical-bar-velocity'},
            setNumber:setIndex+1,setType:'working',restSec:180,loadKg,counted:5,best:reps[0].mcv,lossPct,reps,
            reportedEffort:{rir:2,rpe:8},vlThreshold:{thresholdPct:20},
            ...(profileSet ? {predictCalibration:{protocol:'load-velocity',rested:true}} : {})};
          records.push(velocity);
          return {id:setId,type:'working',weight:loadKg,unit:'kg',reps:5,rir:2,rpe:8,completed:true,completedAt:at,velocity};
        }),
      }))});
  }
  return {
    arete_session:{email,at:+now},
    jarvis_profile:{name:'Alex Morgan',heightCm:178,heightUnit:'cm',age:29,bodyFatPct:17,activityFactor:1.55},
    jarvis_workouts:workouts.reverse(), arete_velocity_sets:records,
    jarvis_training_plan:{versions:[plan]},
    jarvis_templates:[{id:'demo-template',name:routine.name,exercises:routine.exercises.map(ex => ({...ex,sets:[{type:'working',weight:60,reps:5}]}))}],
    jarvis_nutrition_log:meals, jarvis_nutrition_goals:{kcal:2450,protein:160,carbs:290,fat:75},
    jarvis_water:water, jarvis_steps:steps, jarvis_steps_goal:10000, jarvis_steps_perm:'granted',
    arete_weighins:weights, jarvis_health_records:health, jarvis_sleep_log:sleep, jarvis_tasks_reset_date:today,
    jarvis_tasks:[{id:'demo-task-water',text:'Fill my water bottle',done:true},{id:'demo-task-walk',text:'Take a lunchtime walk',done:true},
      {id:'demo-task-train',text:'Do my evening mobility routine',done:false}],
  };
}

if (typeof document !== 'undefined') {
  document.querySelector('#resume').hidden = sessionStorage.getItem(DEMO_KEY) === null;
  document.querySelector('#start').onclick = () => {
    try {
      const data = Object.fromEntries(Object.entries(demoData()).map(([key,value]) => [key,JSON.stringify(value)]));
      sessionStorage.setItem(DEMO_KEY,JSON.stringify(data));
      location.replace('index.html');
    } catch {
      document.querySelector('#status').textContent = 'Demo storage is unavailable in this tab.';
    }
  };
  document.querySelector('#exit').onclick = () => {
    sessionStorage.removeItem(DEMO_KEY);
    location.replace('index.html');
  };
}
