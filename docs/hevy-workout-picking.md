# How Hevy keeps picking a workout simple

Research done 2026-12-11 with REA (browser capture of Hevy's public pages: hevyapp.com home, the
"How to use Hevy" tutorial, the program-library and exercise-library feature pages). Hevy's web app
(hevy.com) needs an account, so nothing behind sign-in was opened and the mobile app was not
decompiled. Everything below is what Hevy itself publishes about its screens, compared with
Arete's `workouts.html` as of this date.

## What Hevy does

1. **One idea: the routine.** A routine is a reusable workout template. Everything you can start
   is a routine or an empty workout. Programs from the library are only folders of routines;
   saving one drops a folder under Routines. There is no separate "plan", "schedule" or
   "weekday program" to learn.
2. **One place to start.** The Workout tab holds everything: Start Empty Workout at the top,
   then your routines (in folders), each with its own Start button. Hevy says it doesn't tell
   you when to train, so there is no calendar between you and the session.
3. **Starting is one tap.** Open the Workout tab, tap a routine, tap Start. It's the same path
   every time, and the empty workout ("build it as you train") sits right next to it.
4. **A library with three filters, short by default.** Explore shows the top three programs.
   Filters at the top are Level, Goal and Equipment, plus "Show all 26 programs". Below are 8
   plain categories (At home, Travel, Dumbbells only, Band, Cardio & HIIT, Gym, Bodyweight,
   Suspension). You save the whole program or a single routine from it.
5. **Everything saved is editable the same way.** A saved program becomes your own routines. You
   swap, add, remove or reorder exercises, change sets, rest and supersets, with no special mode.
6. **One exercise list.** "+ Add Exercise" sits at the bottom of every routine or workout. It
   opens one searchable list with two filters (equipment, muscle). Each exercise has an
   animation, how-to steps and your history. If an exercise is missing, you create or duplicate
   one.
7. **The session asks for almost nothing.** Your previous weight and reps appear next to every
   set. Tapping the tick marks the set done and starts the rest timer. Set types (warm-up, drop,
   failure) are a tap on the set number; normal is the default.

The pattern: **few nouns, one start screen, the same edit model everywhere, sensible defaults
and filters that hide the rest.**

## Where Arete differs today

Arete already follows part of this. The Today tab has one main action, with the other options
as quiet rows (`renderToday`, workouts.html ~L758). These are the gaps:

| Hevy | Arete now | Effect |
|---|---|---|
| One noun: routine (programs = folders of routines) | Five overlapping nouns: plan (wizard), programs ("Workouts by weekday"), routines (`jarvis_templates`), scheduled workouts, imported video workouts | People have to learn which one to use; the Plan tab and the Today rows both offer ways to start |
| Routines listed with Start on one screen | Today shows up to 3 routines, then "Show all"; programs and the plan live under the Plan tab in collapsed `<details>` | Your own workouts are split across two tabs |
| Routine row previews its exercises | Row says "Routine · 5 exercises" | You can't tell routines apart without opening them |
| Library filtered by Level / Goal / Equipment, top 3 first | Plan wizard picks a split; no browsable library of ready routines | No quick "give me a dumbbell-only workout" path |
| One exercise list, search + equipment + muscle filters | Picker opens on a Machines / Exercises toggle; search is only on the Exercises side; no filters, no recent exercises | Extra decision before you can search |
| Previous weight/reps beside every set; tick starts rest | Arete shows "weights to beat" and has a rest timer | Mostly matched |

## Suggested changes for Arete (not built)

Ordered by how much they simplify, smallest first:

1. **Preview exercises on routine rows.** Change the subtitle to the first 3 exercise names,
   e.g. "Bench press, Incline DB press, Fly +2". It's a one-line change in `renderToday` and
   doesn't affect stored data.
2. **One exercise picker.** Open on a single search box, with recent exercises first and
   equipment/muscle chips. Machines become a filter (or the step after picking, which
   `addExercise` already does), not a separate tab.
3. **Put all your workouts on Today.** Show every routine and the plan's sessions as one list
   on Today, grouped like Hevy's folders: the plan's split as one folder, routines in another.
   The Plan tab then only edits.
4. **Fold programs into routines.** "Workouts by weekday" programs and plan sessions become
   routines in a folder named after the program. Saving a split from the wizard creates that
   folder. This is the biggest change: it touches `features/training/` plan storage and
   `jarvis_templates`, so it needs a data migration and its own plan.
5. **A small starter library.** Show a handful of ready routines filtered by goal, level and
   equipment, using Arete's existing starter splits. Saving one copies it into your routines.

Items 1–2 are safe UI changes. Items 3–5 change how training data is organised and should be
planned with the plan store and sync (`arete_*` / `jarvis_*` keys) before building.
