(async () => {
  const btn = [...document.querySelectorAll('button')].find((b) => /Start Workout/i.test(b.textContent));
  if (!btn) return 'no start button';
  btn.click();
  await new Promise((r) => setTimeout(r, 900));
  const a = JSON.parse(localStorage.getItem('jarvis_active_workout'));
  a.startedAt = Date.now() - 19 * 60e3;
  const sq = a.exercises[0];
  const t = Date.now();
  sq.sets[0] = { ...sq.sets[0], weight: 127.5, reps: 6, rir: 2, completed: true, completedAt: t - 8 * 60e3 };
  sq.sets[1] = { ...sq.sets[1], weight: 127.5, reps: 5, rir: 1, completed: true, completedAt: t - 4 * 60e3 };
  localStorage.setItem('jarvis_active_workout', JSON.stringify(a));
  return a.exercises.map((e) => e.name + ':' + e.sets.length);
})();
