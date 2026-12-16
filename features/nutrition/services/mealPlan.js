// National Academies, Dietary Reference Intakes for Energy (2023), adults 19+.
// https://www.nationalacademies.org/read/26818/chapter/2
// Intercept, age in years, height in cm, weight in kg. Activity is already included.
const equations = {
  male: {
    sedentary: [753.07,-10.83,6.50,14.10], light: [581.47,-10.83,8.30,14.94],
    moderate: [1004.82,-10.83,6.52,15.91], very: [-517.88,-10.83,15.61,19.11],
  },
  female: {
    sedentary: [584.90,-7.01,5.72,11.71], light: [575.77,-7.01,6.60,12.14],
    moderate: [710.25,-7.01,6.54,12.34], very: [511.83,-7.01,9.07,12.56],
  },
};

export function describeEquation({age, heightCm, weightKg, sex, activity}) {
  const [base, years, cm, kg] = equations[sex][activity];
  return `${base} − (${-years} × ${age} years) + (${cm} × ${heightCm} cm) + (${kg} × ${weightKg} kg), rounded to the nearest kcal.`;
}

export function maintenance({age, heightCm, weightKg, sex, activity, eligible}) {
  const coefficients = equations[sex]?.[activity];
  if (!Array.isArray(coefficients) || eligible !== true || !Number.isInteger(age) || age < 19 || age > 100 ||
      !Number.isFinite(heightCm) || heightCm < 120 || heightCm > 230 ||
      !Number.isFinite(weightKg) || weightKg <= 20 || weightKg >= 400) return null;
  const [base, years, cm, kg] = coefficients;
  const kcal = Math.round(base + years*age + cm*heightCm + kg*weightKg);
  return kcal > 0 ? kcal : null;
}

// Serving values from the Arete food diary. Grams, kcal, protein, carbs, fat.
const foods = {
  'Dry oats':[40,150,5,27,2.5], Banana:[118,105,1.3,27,0.4], Blueberries:[148,84,1.1,21,0.5],
  'Plain nonfat Greek yoghurt':[170,100,17,6,0.7], 'Chia seeds':[12,58,2,5,3.7],
  'Brown rice':[195,218,5,46,1.6], 'Chicken breast':[100,165,31,0,3.6],
  Broccoli:[156,55,3.7,11,0.6], 'Olive oil':[14,119,0,0,14],
  'Firm tofu':[126,94,10,2.3,6], Lentils:[198,230,18,40,0.8],
  Salmon:[100,206,22,0,12], 'Baked potato':[173,161,4.3,37,0.2],
  'Green beans':[125,44,2.4,10,0.3], Apple:[182,95,0.5,25,0.3],
  'Sunflower seeds':[28,165,5.5,6.5,14], Avocado:[100,160,2,9,15],
};

export function makePlan(input) {
  const kcal = maintenance(input);
  const { diet } = input;
  if (!kcal || !['mixed','vegetarian','vegan','targets'].includes(diet)) return null;
  // The app's targets-only preset uses 20/50/30 within the adult AMDR.
  if (diet === 'targets') return { goals: {kcal, protein:Math.round(kcal/20), carbs:Math.round(kcal/8), fat:Math.round(kcal/30)}, meals:[] };
  const mixed = diet === 'mixed';
  const menu = [
    ['Breakfast', {'Dry oats':65, Banana:100, Blueberries:80, ...(diet==='vegan'?{'Chia seeds':18}:{'Plain nonfat Greek yoghurt':170})}],
    ['Lunch', {'Brown rice':210, ...(mixed?{'Chicken breast':120}:{'Firm tofu':200}), Broccoli:150, 'Olive oil':10}],
    ['Dinner', {...(mixed?{Salmon:135}:{Lentils:185, Avocado:70}), 'Baked potato':240, 'Green beans':125, 'Olive oil':8}],
    ['Snack', {Apple:160, 'Sunflower seeds':30}],
  ];
  const energy = (name,g) => foods[name][1]*g/foods[name][0];
  const base = menu.reduce((sum,[,items])=>sum+Object.entries(items).reduce((v,[n,g])=>v+energy(n,g),0),0);
  const totals = [0,0,0];
  const meals = menu.map(([title,items])=>{
    let calories = 0;
    const portions = Object.entries(items).map(([name,amount])=>{
      const g = Math.round(amount*kcal/base);
      const values = foods[name];
      calories += energy(name,g);
      for(let i=0;i<3;i++) totals[i]+=values[i+2]*g/values[0];
      return name+' '+g+' g';
    });
    return {title, portions, kcal: Math.round(calories)};
  });
  const [protein,carbs,fat] = totals.map(Math.round);
  return {goals:{kcal,protein,carbs,fat}, meals};
}
