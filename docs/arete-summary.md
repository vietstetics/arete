# Arete: app summary

*As of 24 November 2026 (commit `411b0e9`).*

Arete is a fitness app for people who lift. You can plan your training, log every set, and track bar speed with the phone camera. It also covers food, bodyweight and recovery.

It runs as a web app on Vercel. Capacitor wraps the same code as an iPhone and Android app. Accounts and cloud data are on Supabase.

---

## 1. The screens

### Home (`index.html`)
- **Greeting:** Good morning, afternoon or evening, from the phone's clock, above the date.
- **Today's training card:**
  - **Training day:** the planned session, e.g. "PUSH DAY.", its exercises, sets and estimated time, plus a **Train** button that starts it.
  - **Rest day:** "REST." and what's next.
  - **Other states:** **Resume** for a workout in progress, **Done** once today's session is logged, and **No plan yet** with a link to create one.
  - **Week strip:** training days, days trained, and today.
- **Readiness card:** bar speed, sleep, HRV and resting HR. This is a layout trial, so it stays blank until the data is wired in.
- **Calories card:**
  - calories and protein, carbs and fat eaten against goals;
  - water;
  - the bodyweight trend line, e.g. "Weight trend 80.2 kg · −0.3 kg/wk".
- **Rep counter list:** opens the camera for each supported lift.
- **Explore grid, Tasks, Habits focus and the recovery/muscle map preview.**

### Train (`workouts.html`)
Four tabs: **Today | Plan | Analytics | History**.

**Today**
- **No plan:** "NO PLAN YET." with **Create your plan**. You can still start an empty workout.
- **With a plan:** today's session from the plan, ready to start.
- **Workout logger:**
  - one row per set: kg, reps, RIR and a tick;
  - **Log set** fills in the hints and ticks the set;
  - the rest timer survives switching pages;
  - session notes and PR detection.
- **Unilateral exercises:** each set has a RIGHT line and a LEFT line, each with kg and reps. The set is recorded as the heavier side's weight and the weaker side's reps, so progress needs both sides.
- **Live reps change:** typing reps shows **+2** (green) or **−3** (red) against the same set last session. It only appears when the weight matches.
- **Progression coach:** suggests next time's weight and reps (double progression within your rep range and target RIR). A slow bar-speed day holds the weight.
- **Camera icon** on each exercise opens the velocity tracker in chain mode (see Camera below).
- **Speed set to set:** once two or more sets are tracked, shows each set's first-rep speed and speed loss.
- **Your training card:** this week's workouts and session volume. "Or start something else" offers routines, scheduling, and importing a workout from a TikTok, YouTube or Reels link.

**Plan**
- **Plan wizard:** pick a split and days, then build each workout.
- **Rep range** at the top fills every exercise. Change one exercise and it keeps its own range.
- **Per exercise:** a big **− sets +** counter and **Bilateral / Unilateral**. Lunges, split squats and single-arm lifts start as unilateral.
- Machine picker per exercise, workouts by weekday, gym machine database, coaching.

**Analytics**
- **Training days heatmap:** GitHub style, 12 months, darker green for bigger sessions.
- **Drill-down:**
  1. your plans;
  2. tap a plan to see its exercises;
  3. tap an exercise for its **weight progression graph** (top set each session);
  4. tap a weight for its **bar speed over time** at that weight, e.g. "+17% faster at 100 kg since Nov 1: it has got easier".

**History**
- Every finished workout. Tap one for its details, download a shareable **workout card**, or delete it.
- Physique check-ins.

### Camera velocity tracker (`curl-lab.html`)
- **Supported lifts:** 31, including squat, bench, deadlift, curls, rows, presses, pulldown, pull-up, dip, fly, leg extension and curl, calf raise, hip thrust, hack squat and more.
- **Counting:**
  - counting starts as soon as you've been seen for 0.3 s, with no hold-still;
  - **rep 1 sets the standard** for range of motion and counts as a rep;
  - later reps are counted, short or unclear.
- **Per rep:** mean concentric speed, peak and range of motion, plus speed loss across the set. Sound and vibration on each rep.
- **Units:** speeds are in m/s when your height is entered or a plate is tracked; otherwise relative to rep 1.
- **Chain mode** (opened from a workout): the camera stays on for every set of the exercise.
  - A set ends after 10 s without a rep, or 4 s out of view.
  - The set is saved and ticked in the workout.
  - A rest timer shows, and the next set starts when you lift again.
  - **Done with exercise** ends the session.
- **Related pages:** `velocity-lab.html` is the lab for comparing against a reference device such as GymAware, Vitruve or Tendo.

### Nutrition (`nutrition.html`)
- **Diary by date and meal:** portions, custom foods and recipes, water, and food times.
- **Ways to add food:**
  - barcode scanning (Open Food Facts);
  - search by nutrient;
  - photo calorie estimates by AI. Signed-in only, 20 a day per account.
- **Goals:** calorie and macro goals, weekday overrides, and custom nutrient targets and limits.
- **Charts and reports:**
  - nutrient hexagon charts for macros and micros;
  - reports with daily averages, nutrient trends, CSV download and print.
- **Fasting timer.**
- **Bodyweight card:**
  - enter weigh-ins in kg or lb;
  - a smoothed **trend weight** (Hacker's Diet style), so daily swings don't mislead you;
  - weekly rate, shown after 4 weigh-ins across 7 days;
  - a chart.

### Other screens
| Screen | What it does |
|---|---|
| `recovery.html` | Muscle map of what you've trained and how recovered it is |
| `exercises.html` | Exercise and machine catalogue, with muscles worked |
| `steps.html` | Step counting: iPhone pedometer and Android Health Connect |
| `connections.html`, `connected-health.html` | Apple Health, Health Connect, Oura, WHOOP, Strava, Fitbit |
| `settings.html` | Account, sign out, **delete account**, preferences, privacy & terms |
| `login.html` | Sign up and sign in (details below) |
| `privacy.html`, `terms.html` | Privacy Policy and Terms of Use |
| `analytics.html`, `consistency.html`, `goals.html`, `tasks.html`, `habits.html`, `finance.html`, `programs.html` | Older screens still in the app; the new Analytics tab supersedes the old Progress page |

**Bottom navigation (phone):** Home, Train, **+** (start today's workout), Nutrition, More.

---

## 2. Accounts and sign-in
- **Email and password** through Supabase. New accounts confirm their email.
- **The sign-in page:**
  - shows only the sign-in methods switched on in Supabase. Right now that's email. Google, Apple, Facebook or phone appear by themselves once enabled;
  - has a **Show** button on the password, a live "8 more characters" counter, and "Did you mean …@gmail.com?" typo fixes;
  - explains errors in plain words, with **Send it again** for the confirmation email.
- **Forgot password** opens a "New password" screen from the reset email.
- **Sign-up consent:** you must agree to the Terms and Privacy Policy (health data is sensitive). The date and policy version are recorded.
- **Delete account:** Settings removes the account and all its cloud data.

## 3. Where your data lives
- **On the phone, first:**
  - every keystroke in the logger saves to the phone straight away;
  - the app works offline.
- **In the cloud (Supabase), three layers:**
  1. **Whole-account copy** (`user_data`): everything you log, for sync across devices.
     - Uploads 2.5 s after a change, straight away when you leave or background the app, and retries when you're back online.
     - **Unsent changes are never overwritten** by an older cloud copy.
  2. **`exercise_sets`:** one row per logged set (weight, reps, RIR, and right/left for unilateral), for weight progression.
  3. **`velocity_sets`:** one row per camera-tracked set (load, speed per rep, speed loss), for bar-speed history.
     - Both tables only receive changes, and rows are removed only when you delete a workout.
- **Rules:**
  - each account can only read and write its own rows (Row-Level Security);
  - signed-out requests are refused;
  - the AI photo cap is enforced in the database.
- **Never uploaded:** sign-in tokens, connection tokens (Oura, WHOOP, Strava and the others) and personal API keys. They stay on the phone.

## 4. Security
- **The anon key:** the public Supabase key is in the app (that's normal). The secret key is not.
- **AI food photos:** go through the app's server. It checks sign-in, limits images to 3 MB, checks image types, and applies the daily cap before calling Anthropic. Errors never leak internal details.
- **Workout import from video links:** only fetches TikTok, YouTube, Instagram, Facebook, X and Vimeo, re-checking every redirect, with a timeout and size limit. This blocks attacks that try to reach internal servers.
- **Hosting:**
  - security headers on every page (HTTPS-only, no framing by other sites, content-type and referrer rules);
  - a pinned Supabase library with an integrity check;
  - development folders aren't deployed.

## 5. How it's built
- **Front end:**
  - plain HTML, CSS and JavaScript pages, with feature modules in `features/` (training, velocity, nutrition, machines, muscles, exercises, health, steps);
  - offline cache by service worker (`sw.js`).
- **Server:** Vercel serverless functions in `api/` (food photo, workout import, Oura, WHOOP, Strava).
- **Database:** Supabase, set up by `supabase/schema.sql` (safe to re-run).
- **Phone apps:** Capacitor, with native plugins in `native/` for HealthKit, Health Connect, step counting, barcode scanning and focus lock.
- **Design:**
  - light Apple-style cards with green accents;
  - **Barlow Condensed** for the bold Arete headlines ("PUSH DAY.", "REST.", "NO PLAN YET.") and the sign-in screen;
  - Inter for body text.

## 6. Tests
| Suite | Tests |
|---|---|
| Security (`npm run test:security`): API, sync and set-history uploads | 27 |
| Training: plans, progression, analytics | 55 |
| Velocity: camera records, readiness, chain mode | 150 |
| Standard: rep counting and trackers | 142 |
| Nutrition: weight trend | 5 |

**Browser tests:** the workout and camera handoff, two sets in one camera session, and all 31 camera lifts in demo mode.

## 7. Honest status: known limits
- **Velocity accuracy is unproven.** It has never been compared with a reference device (GymAware, Vitruve or Tendo). Use `velocity-lab.html` to do that.
- **Velocity consistency:**
  - **Solid:** filming distance, position and side don't change the speed.
  - **Not solid:** frame rate and shaky tracking can change a rep's speed by 10–25% on some lifts (calf raise, hip adduction, leg curl, chest press, curl, triceps). Shoulder press, lateral raise, row, hack squat and pull-ups stay within about 5%.
  - **Fix plan agreed:** find the cause per lift, then stabilise rep start and end, reject impossible frames, and mark shaky reps "unclear" instead of guessing.
- **Removing the hold-still before rep 1** means a stray movement before you're in position could be counted. Start the camera once you're in position.
- **Two devices at once:** the whole-account copy is "newest upload wins", so use one device at a time. The set tables are not affected.
- **The whole-account copy is capped at 5 MB.** A camera set is about 8.8 KB on the phone, stored twice, so around 280 filmed sets could fill it. The set tables don't depend on this cap.
- **Not yet switched on:** Google, Apple, Facebook and phone sign-in.
- **Placeholders:** the Privacy Policy and Terms still have `[placeholders]` (your name or business, contact email, country) and need a lawyer's review before launch.
- **The phone app** only gets these changes after a rebuild (`npm run sync`); the website updates on every push.

## 8. Roadmap (paused)
1. **Velocity consistency fix:** next up.
2. **Adaptive maintenance calories:** from your intake and trend weight, plus a proper **Goals** page (cut, maintain or bulk, protein and fat targets).
3. **Gyms and machine settings:** seat and pin positions per gym, with progression kept separate per machine.
4. **Exercise swap:** suggests an alternative when the equipment is taken.
5. **Weekly sets per muscle:** indirect sets count half.
6. **Stall and deload check.**
7. **RIR accuracy check:** compares the reps you thought you had left with what you could actually do.
8. **Stretch goals:** form replay with bar path; timed sets and supersets.

## 9. Your to-dos
- Fill in the legal placeholders and get the policies reviewed.
- In Supabase **Authentication → URL Configuration**, set the Site URL and add `https://<your-app>.vercel.app/**` to Redirect URLs.
- Before inviting other users, turn email confirmation back on and set up a proper email provider.
- Optional: enable Google or Apple sign-in in Supabase. The buttons appear by themselves.
- Check that **Table Editor → exercise_sets** fills up after you open Train while signed in.
