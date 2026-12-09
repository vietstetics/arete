# ARETE — Exercise-to-anatomical-tracking registry

**Coverage:** 138 of 138 supplied exercise names. Each appears in exactly one muscle-group section.  
**Status:** Proposed engineering configuration; not yet physically validated.

## Purpose

Load the selected exercise's tracking profile before camera recording begins. Measure the specified primary body part, not whichever landmark happens to move most. Use the supporting joints and movement definition to identify valid repetitions and the concentric phase. This registry describes anatomical targets, not guaranteed external resistance velocity.

## Implementation rules

- **Wrists** are the default observable proxy for hands gripping moving resistance. A hand centre or equipment contact point is preferable if the wrist moves relative to the load. Lock the selected physical point for the entire repetition.
- **Wrist midpoint** means the average of left and right wrist positions, only when a shared rigid implement undergoes suitable common motion. For independent or opposing movements, track each limb separately; never average opposing trajectories. When linked levers move in opposite directions, still track each side separately.
- **Shoulder midpoint** and **hip midpoint** mean the midpoint of the corresponding left/right anatomical landmarks. These are body-motion proxies, not automatically bar or machine-pad velocity.
- **Pad/cuff contact points** may require a derived anatomical point or direct visual tracking. If unavailable, use an explicitly configured proxy only after testing. Do not silently switch to a different point mid-rep.
- **Conditional targets:** resolve equipment, moving component, active side and intended metric before the set begins. If unknown, ask the user to select the variant or mark velocity unsupported. Do not dynamically choose whichever point yields the largest velocity.
- Use body-relative joint relationships for phase recognition; use physically calibrated scene-relative coordinates for actual linear movement. Hip-centred pose coordinates alone cannot measure whole-body translation. Linear speed requires metric scale and actual frame timestamps. For planar/linear resistance, specify the measurement axis; for curved paths, specify path speed; for rotation, use angular velocity when appropriate.
- Count each valid concentric completion once. Track eccentric movement for rearming, but never count a fast lowering as a second repetition. Recognise immediate starts, pauses, partial repetitions, alternate sides and tracking interruptions. Do not invent unobserved portions of reps.
- No arbitrary landmark switching or unsupported velocity values. Flag occlusion, insufficient calibration, unsuitable viewpoints and uncertainty. Isometric tasks report hold duration and position, not velocity or force.
- Before comparing with Vitruve, verify that both systems measure the same point/quantity, axis and phase. Anatomical path speed, vertical resistance velocity, cable extension speed and joint angular velocity are different quantities.
- Claude should map these exact names to the existing exercise IDs, resolve ambiguous variants from the exercise database and maintain profile versions. Validate each configuration using physical recordings; configuration coverage does not prove measurement accuracy.

## Exercise mapping

### Chest (14)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Bench Press | Wrist midpoint | Elbows and shoulders: press away from chest; barbell proxy. |
| Incline Bench | Wrist midpoint (barbell); wrists independently (dumbbells) | Elbows and shoulders: incline press. Resolve equipment before recording. |
| Flat Machine Chest Press | Wrists | Elbows and shoulders: press handles away; respect handle linkage. |
| Incline Machine Press | Wrists | Elbows and shoulders: incline press. |
| Decline Machine Press | Wrists | Elbows and shoulders: decline press. |
| Converging Chest Press | Wrists independently | Elbow extension and inward shoulder movement; do not average converging positions. |
| Low-Incline Smith Press | Wrist midpoint | Elbows and shoulders: press along rail; wrist midpoint is a bar proxy. |
| Cable Fly | Wrists independently | Shoulders and elbows: inward shoulder adduction, not elbow extension. Handle-path proxy. |
| Dumbbell Fly | Wrists independently | Shoulders and elbows: inward shoulder adduction along an arc. |
| Pec Deck | Wrists (hand grips); elbows / forearm contact (pads) | Shoulder adduction; choose contact configuration before recording. Track each side separately. |
| Push-Up | Shoulder midpoint | Elbows and hips: body rises with elbow extension; hands remain stationary. |
| Dip | Shoulder midpoint | Elbows and hips: body elevation with elbow extension. |
| Assisted Dip | Shoulder midpoint | Elbows and hips: body elevation; not necessarily assistance-stack velocity. |
| Chest-Biased Assisted Dip | Shoulder midpoint | Elbows and hips: body elevation with forward lean. |

### Back — lats and upper back (16)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Assisted Pull-Up | Shoulder midpoint | Elbows and hips: body elevation relative to fixed hands; not assistance-stack velocity. |
| Pull-Up | Shoulder midpoint | Elbows and hips: body elevation relative to fixed hands. |
| Barbell Row | Wrist midpoint | Elbows, shoulders and hips: pull towards torso. |
| Cable Row | Wrists | Elbows and shoulders: pull towards torso; midpoint only for appropriate rigid linked handles. |
| Chest-Supported Upper-Back Row | Wrists | Elbows and shoulders: horizontal shoulder abduction / elbow flexion. |
| Wide Chest-Supported Row | Wrists | Elbows and shoulders: wide row towards torso. |
| High Row | Wrists | Elbows and shoulders: pull from high starting position. |
| Machine Row | Wrists | Elbows and shoulders: row towards body; track independent arms separately. |
| One-Arm Lat-Focused Row | Active wrist | Active elbow and shoulder: shoulder extension with elbow flexion. |
| T-Bar Row | Wrist midpoint (rigid handle); wrists independently (independent handles) | Elbows and shoulders: pull towards torso; handle path may be curved. |
| Lat Pulldown | Wrist midpoint (rigid bar); wrists independently (independent handles) | Shoulders and elbows: pull down towards torso. |
| Medium-Grip Lat Pulldown | Wrist midpoint (rigid bar); wrists independently (independent handles) | Shoulders and elbows: pull down. |
| Neutral-Grip Lat Pulldown | Wrist midpoint (rigid handle); wrists independently (independent handles) | Shoulders and elbows: pull down. |
| Single-Arm Cable Lat Pulldown | Active wrist | Active shoulder and elbow: downward pull. |
| Cable Pullover | Wrists | Shoulders: shoulder extension from overhead; elbows support phase detection. |
| Machine Pullover | Elbows / upper-arm pad contact (padded lever); wrists (hand-driven lever) | Shoulders: shoulder extension. Resolve machine design before recording. |

### Shoulders — anterior, lateral and posterior deltoids (17)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Cable Front Raise | Active wrist or independent wrists | Shoulders and elbows: shoulder flexion. |
| Front Raise | Wrists | Shoulders and elbows: shoulder flexion; midpoint only for a shared rigid implement with common translation. |
| Full-ROM Machine Shoulder Press | Wrists | Elbows and shoulders: full pressing excursion; define valid ROM by variation. |
| Machine Shoulder Press | Wrists | Elbows and shoulders: overhead press. |
| Overhead Press | Wrist midpoint (barbell); wrists independently (dumbbells) | Elbows and shoulders: overhead press. |
| Top-Half Shoulder Press | Wrists | Elbows and shoulders: upper-half press; intentional partial-ROM variation, not full-ROM failure. |
| Cable Lateral Raise | Active wrist or independent wrists | Shoulders and elbows: shoulder abduction. |
| Dumbbell Lateral Raise | Wrists independently | Shoulders and elbows: shoulder abduction. |
| Lateral Raise | Wrists independently (hand-held load); elbows (elbow-pad machine) | Shoulders: shoulder abduction. Resolve equipment first. |
| Machine Lateral Raise | Elbows / forearm contact (pads); wrists (hand grips) | Shoulders: shoulder abduction. Resolve contact point first. |
| Upright Row | Wrists | Shoulders and elbows: elevation / abduction with elbow flexion. |
| Cable Rear-Delt Fly | Wrists independently | Shoulders and elbows: horizontal shoulder abduction. |
| Rear Delt Fly | Wrists independently (hand-held load); elbows (elbow-pad variation) | Shoulders and elbows: horizontal shoulder abduction. |
| Reverse Pec Deck | Wrists (hand grips); elbows / forearm contact (pads) | Shoulders: horizontal shoulder abduction; separate left/right trajectories. |
| Face Pull | Wrists independently | Elbows and shoulders: pull towards face with shoulder horizontal abduction / external rotation. |
| Machine External Rotation | Hand or forearm contact point; joint angle for rotation | Shoulder, elbow and wrist: external rotation; if contact point is nearly stationary, use angular velocity only. |
| Machine Internal Rotation | Hand or forearm contact point; joint angle for rotation | Shoulder, elbow and wrist: internal rotation; if contact point is nearly stationary, use angular velocity only. |

### Biceps and brachialis (12)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Barbell Curl | Wrist midpoint | Elbows and shoulders: elbow flexion. |
| Bayesian Cable Curl | Active wrist | Active elbow and shoulder: elbow flexion from extended shoulder position. |
| Hammer Curl | Wrists independently | Elbows and shoulders: elbow flexion; track alternating sides separately. |
| Machine Biceps Curl | Wrists | Elbows and shoulders: elbow flexion; contact-point proxy. |
| Machine Preacher Curl | Wrists | Elbows and shoulders: elbow flexion. |
| Preacher Curl | Wrist midpoint (bar); active wrist / independent wrists (dumbbells) | Elbows and shoulders: elbow flexion. |
| Preacher Hammer Curl | Active wrist or independent wrists | Elbows and shoulders: elbow flexion. |
| Recline Cable Curl | Active wrist or independent wrists | Elbows and shoulders: elbow flexion in reclined position. |
| Recline Curl | Wrists independently (or midpoint for rigid bar) | Elbows and shoulders: elbow flexion regardless of body orientation. |
| Recline Dumbbell Curl | Wrists independently | Elbows and shoulders: elbow flexion in reclined position. |
| Reverse Curl | Wrist midpoint (bar); wrists independently (dumbbells) | Elbows and shoulders: elbow flexion with pronated grip. |
| Supinated Cable Curl | Active wrist or wrist midpoint for rigid bar | Elbows and shoulders: elbow flexion; resolve handle type. |

### Triceps (12)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Cable Skull Crusher | Wrists | Elbows and shoulders: elbow extension; use handle linkage rules. |
| Cable Triceps Pushdown | Wrists | Elbows and shoulders: elbow extension, typically downward. |
| Close-Grip Machine Press | Wrists | Elbows and shoulders: press away from body. |
| JM Press | Wrist midpoint (bar); wrists independently (dumbbells) | Elbows and shoulders: extension along hybrid press trajectory. |
| Machine Dip | Wrists (moving handles); shoulder midpoint (body-moving dip design) | Elbows: extension. Determine what actually moves before recording. |
| Machine Overhead Triceps Extension | Wrists | Elbows and shoulders: overhead elbow extension. |
| Machine Triceps Extension | Wrists (hand-driven); forearm contact (pad-driven) | Elbows and shoulders: elbow extension; resolve machine design. |
| Overhead Cable Triceps Extension | Wrists | Elbows and shoulders: elbow extension independent of screen direction. |
| Single-Arm Cross-Body Triceps Extension | Active wrist | Active elbow and shoulder: elbow extension across body. |
| Single-Arm Overhead Triceps Extension | Active wrist | Active elbow and shoulder: elbow extension. |
| Skull Crusher | Wrist midpoint (bar); wrists independently (dumbbells) | Elbows and shoulders: elbow extension, independent of bench orientation. |
| Tricep Pushdown | Wrists | Elbows and shoulders: elbow extension, typically downward. |

### Quadriceps and compound leg movements (12)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Belt Squat | Hip midpoint | Knees and hips: extension; pelvic movement is belt-load proxy. |
| Bulgarian Split Squat | Hip midpoint | Front knee, hip and ankles: body rises with knee / hip extension. |
| Hack Squat | Shoulder midpoint | Knees and hips: extension; head is a supporting landmark, not a mid-rep substitute. |
| Leg Extension | Lower-shin pad contact point (ankle proxy) | Knees and hips: knee extension along lever arc. |
| Reclined Leg Extension | Lower-shin pad contact point (ankle proxy) | Knees and hips: knee extension, independent of torso angle. |
| Leg Press | Ankles / foot contact (moving footplate); hip midpoint (moving seat) | Knees and hips: extension. Identify which machine component moves. |
| Lunge | Hip midpoint | Knees and ankles: body elevation through knee / hip extension; distinguish sides. |
| Machine Squat | Shoulder midpoint (shoulder-pad design); hip midpoint (belt / seat design) | Knees and hips: extension. Resolve machine mechanism first. |
| Pendulum Squat | Shoulder midpoint | Knees and hips: extension along machine arc; not automatically vertical speed. |
| Smith Machine Squat | Shoulder midpoint | Knees and hips: extension; bar proxy along rail. |
| Squat | Shoulder midpoint (bar-on-shoulders); hip midpoint (bodyweight); wrists (hand-held load proxy) | Knees and hips: extension. Resolve equipment and metric first. |
| Sumo Squat | Hip midpoint (body movement); wrists (hand-held resistance proxy) | Knees and hips: extension; select metric before recording. |

### Hamstrings, lower back and posterior chain (14)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| 45-Degree Back Extension | Shoulder midpoint | Hips and knees: hip extension; trunk-path speed proxy. |
| Back Extension | Shoulder midpoint | Hips and trunk: hip or trunk extension depending on setup. |
| Deadlift | Wrist midpoint (barbell); wrists independently (dumbbells) | Hips, knees and shoulders: hip / knee extension; bar proxy. |
| Glute-Ham Raise | Shoulder midpoint | Hips and knees: knee flexion / hip extension according to variation. |
| Good Morning | Shoulder midpoint | Hips and knees: hip extension; bar proxy if loaded across shoulders. |
| Kneeling Leg Curl | Active lower-shin pad contact (ankle proxy) | Active knee and hip: knee flexion. |
| Leg Curl | Lower-shin pad contact (ankle proxy) | Knees and hips: knee flexion; identify seated / prone / standing configuration. |
| Machine Deadlift | Wrists (handle contact) | Hips and knees: extension; handle-path speed proxy. |
| Nordic Curl | Shoulder midpoint | Hips and knees: knee flexion during return; eccentric-only variants must not invent a concentric phase. |
| Prone Leg Curl | Lower-shin pad contact (ankle proxy) | Knees and hips: knee flexion. |
| Romanian Deadlift | Wrist midpoint (bar); wrists independently (dumbbells) | Hips and knees: hip extension; relatively stable knee bend. |
| Seated Leg Curl | Lower-shin pad contact (ankle proxy) | Knees and hips: knee flexion. |
| Standing Leg Curl | Active lower-shin pad contact (ankle proxy) | Active knee and hip: knee flexion. |
| Stiff-Leg Deadlift | Wrists | Hips and knees: hip extension; use linkage rules. |

### Glutes, hip abductors, adductors and hip flexors (8)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Cable Adduction | Active ankle / cuff contact (if hip adduction) | Hips and knees: hip adduction. If catalog means shoulder adduction, use active wrist instead; resolve ambiguity first. |
| Cable Hip Abduction | Active ankle / cuff contact | Hip and knee: hip abduction. |
| Hip Abduction Machine | Knees / outer-thigh pad contacts, independently | Hips and ankles: thighs move apart; never average opposing positions. |
| Hip Adduction Machine | Knees / inner-thigh pad contacts, independently | Hips and ankles: thighs move together; never average opposing positions. |
| Hip Thrust | Hip midpoint | Shoulders and knees: hip extension; pelvis-path proxy. |
| Machine Hip Extension | Ankle (foot / distal pad); knee (thigh pad); hip midpoint (pelvis-driven design) | Hip and knee: hip extension. Resolve machine contact before recording. |
| Machine Hip Flexion | Knee / thigh pad contact (thigh-driven); ankle (distal contact) | Hip and knee: hip flexion. Resolve machine contact. |
| Reverse Hyperextension | Ankles / distal resistance contact | Hips and knees: hip extension; track both sides separately if independent. |

### Calves and tibialis (5)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Calf Raise | Heels (heel-rise metric); shoulders (shoulder-loaded resistance proxy) | Ankles and forefeet: plantar flexion; select measurement before recording. |
| Leg-Press Calf Raise | Forefoot / moving footplate contact | Ankles, heels and knees: plantar flexion; heel speed is not sled speed. |
| Seated Calf Raise | Knees / thigh pad contacts (pad-motion proxy); heels (heel-rise metric) | Ankles and forefeet: plantar flexion; choose one metric per set. |
| Standing Calf Raise | Heels (heel rise); shoulder midpoint (shoulder-loaded resistance proxy) | Ankles and forefeet: plantar flexion. |
| Tibialis Raise | Forefoot / toe landmarks | Ankles and heels: dorsiflexion; small displacement may require close framing. |

### Traps (2)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Machine Shrug | Shoulders (scapular elevation); wrists (moving handle proxy) | Head and torso: shoulder elevation; choose a fixed target. |
| Shrug | Shoulders (scapular elevation); wrists (hand-held resistance proxy) | Head and torso: shoulder elevation; avoid head movement contaminating measurement. |

### Core and abdominals (11)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Cable Crunch | Shoulder midpoint | Hips and elbows: trunk flexion; shoulder motion is not necessarily cable travel. |
| Crunch | Shoulder midpoint | Hips and trunk: trunk flexion. |
| Hanging Knee Raise | Knees independently | Hips and shoulders: hip flexion / pelvic curl; fixed hands are not the target. |
| Hanging Leg Raise | Ankles independently | Hips, knees and shoulders: hip flexion / pelvic curl. |
| Machine Abdominal Crunch | Shoulder midpoint or body contact with moving torso pad | Hips and trunk: trunk flexion; resolve machine contact. |
| Pallof Press | Wrist midpoint (shared handle) | Shoulders and hips: outward press with stable torso; hold-only variants use duration. |
| Reverse Crunch | Hip midpoint | Knees and shoulders: pelvic curl; not just knee travel. |
| Rotary Torso | Shoulder midpoint / shoulder-line orientation (moving torso); hip orientation (moving pelvis) | Measure relative trunk rotation in degrees/s; identify moving machine section. |
| Russian Twist | Shoulder-line orientation relative to pelvis; hand path optional | Shoulders and hips: trunk rotation; prefer angular velocity rather than hand-only movement. |
| Plank | Shoulders, hips and ankles (position only) | Hold duration / body alignment; no concentric velocity. |
| Side Plank | Shoulders, hips and ankles (position only) | Hold duration / body alignment; no concentric velocity. |

### Forearms and grip (7)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Cable Wrist Curl | Hand centre | Wrist and elbow: wrist flexion; hand tracking may be needed. |
| Cable Wrist Extension | Hand centre | Wrist and elbow: wrist extension; hand tracking may be needed. |
| Finger Curl | Finger landmarks / fingertips | Finger joints, hand and wrist: finger flexion; dedicated hand tracking required for reliable measurement. |
| Wrist Curl | Hand centre | Wrist and elbow: wrist flexion; do not measure wrist position alone. |
| Wrist Extension | Hand centre | Wrist and elbow: wrist extension. |
| Wrist Pronation | Hand orientation relative to forearm | Wrist and elbow: forearm pronation; angular velocity, not wrist translation. |
| Wrist Supination | Hand orientation relative to forearm | Wrist and elbow: forearm supination; angular velocity, not wrist translation. |

### Neck (1)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Neck Machine | Head orientation / stable head centre | Shoulders and torso: cervical flexion, extension or lateral flexion / rotation as selected. Prefer angular velocity; do not infer force. |

### Isometric strength (6)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Isometric Curl | Wrist, elbow and shoulder (position only) | Hold duration / elbow angle; no lifting velocity or force inference. |
| Isometric Mid-Thigh Pull | Wrists, shoulders, hips and knees (position only) | Hold duration / posture; force requires an appropriate sensor. |
| Isometric Pin Press | Wrists, elbows and shoulders (position only) | Hold duration / joint position; no concentric velocity. |
| Isometric Pin Squat | Shoulders, hips and knees (position only) | Hold duration / joint position; no concentric velocity. |
| Isometric Split Squat | Hips, front knee and ankle (position only) | Hold duration / joint position; no concentric velocity. |
| Isometric Towel Curl | Wrists, elbows and shoulders (position only) | Hold duration / joint position; no concentric velocity. |

### Loaded carries (1)

| Exercise | Primary camera tracking point | Supporting landmarks / movement / special handling |
|---|---|---|
| Farmer's Carry | Hip midpoint (body travel); wrists for posture only | Walking speed, travel distance or duration if scene-calibrated; not concentric rep velocity. |

## MediaPipe landmark reference (if used by ARETE)

Verify the actual pose model and landmark conventions before implementing.

| Anatomical point | Left ID | Right ID |
|---|---:|---:|
| Ear | 7 | 8 |
| Shoulder | 11 | 12 |
| Elbow | 13 | 14 |
| Wrist | 15 | 16 |
| Pinky | 17 | 18 |
| Index | 19 | 20 |
| Thumb | 21 | 22 |
| Hip | 23 | 24 |
| Knee | 25 | 26 |
| Ankle | 27 | 28 |
| Heel | 29 | 30 |
| Foot index | 31 | 32 |

Nose: 0. Midpoints and contact points are derived, not additional native landmarks. Full-body pose landmarks alone may be insufficient for finger tracking, detailed hand orientation or precise neck rotation.

## Developer acceptance checks

- All supplied names resolve to an explicit versioned exercise profile (or a documented unsupported state).
- Primary landmarks are visually highlighted in the developer overlay; unrelated body parts never enter the primary velocity calculation.
- Linked vs independent limbs and machine contact configurations are selected before recording.
- Reference metric, measurement units, coordinate system, phase rule and confidence criteria are explicitly stored with each recording.
- Replay tests cover immediate starts, rapid eccentric motion, partial ROM, alternating limbs, occlusion and standing/seated/reclined variants.
- Physically validate the selected velocity metric against suitable synchronized reference measurements before enabling accuracy claims.
