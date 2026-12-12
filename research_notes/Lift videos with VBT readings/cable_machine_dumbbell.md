# Non-barbell lifts (cable, machine, Smith, dumbbell, kettlebell) with velocity from a real VBT device

Research date: 2026-12-12. Only web pages were read, with no logins and no file downloads. PMC article pages were blocked by a browser check, so full texts came from the Europe PMC REST API (`ebi.ac.uk/europepmc/webservices/rest/PMCxxxx/fullTextXML`). Labels used below:
- "verified": the page was opened and the claim was read on it.
- "snippet only": the claim was seen only in a search-engine snippet; the page was not opened or was blocked.
- "title only": the record was confirmed to exist in a Europe PMC listing, but its content was not read.

---

## 1. Which YouTube, Instagram or manufacturer videos show cable, machine or dumbbell sets with a per-rep VBT readout?

### Takeaway
No public video was found and confirmed to show a cable, machine or dumbbell set with a real device's per-rep velocity on screen. The closest leads are the GymAware x ANCORE "Data Plate", a GymAware sensor sold for cable trainers whose app has a "Video Mode", and two YouTube videos about it. Their channels and titles are confirmed, but not their contents. YouTube search pages could not be read by the fetch tool, and Instagram needs a login, so video coverage is the weakest part of these notes.

### Cited Findings
**Cable-specific device product with video (most promising lead)**
- GymAware sells the "Data Plate", an add-on for ANCORE cable trainers. The product page says "Track the velocity of your cable exercises instantly" and lists "Reps, Sets, Velocity, Force, Eccentrics, and more" plus load-velocity graphs. Data goes to the FLEX Stronger app (iOS/Android), whose features include "Video Mode". The page does not say where the plate mounts, which point's velocity it measures, the sensor type, or anything about pulley ratio (verified) — [GymAware Data Plate product page](https://gymaware.com/product/ancore-data-plate-by-gymaware/)
- The press release is dated 17 Sept 2025 (Canberra). It says the Data Plate "Attaches in seconds to all ANCORE cable trainers" and "Tracks velocity, power, eccentrics and rep data in real time". It gives no mounting location, sensor type or video details (verified) — [Fitt Insider press release](https://insider.fitt.co/press-release/smarter-cable-training-starts-here-gymawares-ancore-data-plate-delivers-elite-data/)
- A search snippet says the Data Plate "fits like a standard resistance plate" on ANCORE units. The App Store listing for GymAware V2 is quoted as now supporting "cable-based exercises with the ANCORE Data Plate". Both are snippet only: ancoretraining.com returned HTTP 429 and the App Store page was not opened — [ANCORE Data Plate page](https://ancoretraining.com/products/data-plate); [GymAware V2 App Store](https://apps.apple.com/us/app/gymaware-v2/id6748590437)
- YouTube Short "The Wait is Over: Meet the Data Plate", channel ANCORE (@ANCOREtraining). Title and channel were confirmed through YouTube oEmbed. The upload date and whether per-rep velocity is visible were not confirmed — [YouTube](https://www.youtube.com/shorts/BTLbJ8iHa5Q)
- "ANCORE + GymAware Data Plate Review: The VBT Upgrade That Changes Everything", channel Paired and Powered Up. Title and channel were confirmed through oEmbed. Date, exercises, camera angle and on-screen readouts were not confirmed — [YouTube](https://www.youtube.com/watch?v=w1kfdp3sRvc)

**Manufacturer channels to scan by hand (none confirmed to contain cable or dumbbell sets)**
- Vitruve YouTube channel and tutorial playlists. Search results describe them as covering the encoder, formerly Speed4Lifts, with a barbell focus. No cable content was found — [Vitruve channel](https://www.youtube.com/channel/UClZRCSaTAFcF5M_qxCNNVkQ); [Vitruve tutorials playlist](https://www.youtube.com/playlist?list=PLmQaKRuQ0vzk4Zl1u-S93XUNnJHuuJZRW); [Reviews playlist](https://www.youtube.com/playlist?list=PLmQaKRuQ0vznKwbq6D1pgcIlTcvEdVAoh)
- GymAware channel (@gymaware). It has a VBT course, for example "Module 5 - Upper Body Variants" (title from search; content not checked) — [GymAware channel](https://www.youtube.com/@gymaware); [Module 5](https://www.youtube.com/watch?v=8_ZyTD0jcnQ)
- Enode / Vmaxpro videos. Titles come from search results; contents were not checked for dumbbell, wrist or stack sets: "Introducing Enode" ([link](https://www.youtube.com/watch?v=_XvQVo0_-3Q)), "Is the Enode Vmax Actually Worth It? (VBT Review)" ([link](https://www.youtube.com/watch?v=6i8Z7_04Kd0)), and "Enode Pro - Full Walkthrough (Visually recorded with Vmaxpro)" ([link](https://www.youtube.com/watch?v=PgQsYgmBge0)). The last title was confirmed by opening the page, but its description could not be read.
- Output Sports YouTube channel (from search results; contents not checked) — [Output Sports channel](https://www.youtube.com/channel/UCuTJisBIubcMMqMm4-VCMGQ)

### Excluded / camera-only (not ground truth; listed for completeness)
- Grossi et al. 2026, "Comparison of the MetricVBT App and the Vitruve Linear Position Transducer for Assessing Execution Velocity and ROM", J Funct Morphol Kinesiol, DOI 10.3390/jfmk11020197. MetricVBT is camera-based. The exercises are unknown (title only) — [Europe PMC listing](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=%22MetricVBT%22&format=json)
- Zhao et al. 2026, "Landmine Press Kinematics Measured with an Enhanced YOLOv8 Model and Mathematical Modeling", Sensors, DOI 10.3390/s26041161. A camera/AI method (title only).
- "Video-Based System for Automatic Measurement of Barbell Velocity in Back Squat". A smartphone video method checked against an LPT, barbell only (snippet only) — [PMC7866505](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7866505/)
- No camera-only cable or dumbbell product videos (Metric VBT, Qwik VBT, My Lift, BarSense, Perch, Velowin) were catalogued, because they cannot serve as ground truth.

### Inferences
- The Data Plate and FLEX Stronger "Video Mode" are the most likely commercial source of cable-exercise video with synchronised device velocity. Whether Video Mode overlays per-rep velocity on the recording is unconfirmed.
- If the Data Plate sits with the resistance plates, as the "fits like a standard resistance plate" snippet suggests, it would measure load (stack-side) motion, not handle motion. ANCORE's internal cable ratio would then decide how its numbers relate to handle speed. This is unverified.
- The user's own Vitruve-plus-lat-pulldown recordings remain the only confirmed paired cable videos. External paired cable video seems to be very rare in public.

### Gaps
- No URL was found and confirmed that shows a cable, machine, Smith or dumbbell set with per-rep device velocity visible. Dates, angles and rep counts for the two Data Plate videos are unknown.
- Instagram was not searched, because it needs a login.
- YouTube search result pages could not be parsed by the fetch tool, and web search returned mostly generic lat pulldown technique videos.

---

## 2. Which research studies measured velocity on cable, machine or dumbbell exercises with an LPT or IMU, and did any publish video or raw data?

### Takeaway
Several machine studies exist: lat pulldown, seated cable row, leg press, chest press, knee extension, leg curl, Smith prone bench pull, and a motorised cable machine. Most attach the LPT tether to the weight-stack pin, not the handle. Raw data are public for only one of them (Sousa 2024, an xlsx on OSF). Two more put data in the article or its supplement, and the rest are "on request". None published video. No verified LPT- or mocap-validated dumbbell velocity study was found. The only dumbbell validity evidence is a PUSH band figure, seen in a snippet only.

### Cited Findings
**Lat pulldown, chest press, knee extension, leg press with weight-stack attachment**
- Tao M, …, Banyard H, Li Y. "Load-velocity profiles in machine-based exercises…". BMC Sports Sci Med Rehabil 2026;18:173. DOI 10.1186/s13102-025-01506-7. Details (verified):
  - Device: GymAware Power Tool LPT at 100 Hz.
  - Lateral pull-down, knee extension and chest press: the magnetic base sat on the machine frame and the tether was attached "directly to the weight stack pin", so the study measured stack velocity.
  - Leg press: the device was fixed to the moving platform with the tether on the main bar. Life Fitness Insignia horizontal leg press for the students, and a Life Fitness plate-loaded 45° linear leg press for the older adults.
  - Sample: n = 80 (30 trained students, 29 recreationally active and 21 sedentary middle-aged/older adults).
  - Individual-fit R² (nonlinear/linear), students: lat pulldown 0.95/0.91, chest press 0.95/0.89, knee extension 0.92/0.85, leg press 0.88/0.82. Group-averaged R² was much lower (about 0.29–0.58).
  - Pulley ratio is not mentioned, and no video was mentioned.
  - Data: "All data generated or analyzed during this study are included in this published article." Supplementary files exist.
  - Source: [Europe PMC full text PMC13059189](https://www.ebi.ac.uk/europepmc/webservices/rest/PMC13059189/fullTextXML)

**Leg press and chest press, older adults, T-Force vs Chronojump (public raw data)**
- Sousa T, Pereira A, Marques DL, Neiva HP, Marinho DA, Marques MC. Sci Rep 2024;14:23727. DOI 10.1038/s41598-024-74159-0. Details (verified):
  - Machines: BH Fitness L050 seated leg press and L070 seated chest press.
  - Sample: n = 18 for chest press, 17 for leg press (mean age 79.9).
  - Chest press: inter-device ICC 0.95–0.97, mean bias about 0.03 m/s.
  - Leg press: inter-device ICC 0.97–0.98, bias about 0.02 m/s.
  - Attachment point is not described in the text; Figure 4 shows the devices. The introduction refers to "the linear vertical displacement of the weight stack plates".
  - Pulley ratio not discussed; no video.
  - Data statement: "available in the Open Science Framework repository, https://osf.io/smb7q/". The OSF API listing shows a single file, `AllData_Chrono_TForce_Versus.xlsx` (41,753 bytes), and no video.
  - Sources: [Europe PMC full text PMC11467405](https://www.ebi.ac.uk/europepmc/webservices/rest/PMC11467405/fullTextXML); [OSF file listing](https://api.osf.io/v2/nodes/smb7q/files/osfstorage/)

**Lat pull-down and seated cable row, 1RM from load-velocity**
- Pérez-Castilla A, Suzovic D, Domanovic A, Fernandes JFT, García-Ramos A. JSCR 2021;35(7):1800–1808. DOI 10.1519/jsc.0000000000003076. Details:
  - Abstract (verified): "Mean velocity was recorded with a linear position transducer and a Smartphone application". Velocity-based methods showed no systematic bias, while repetitions-to-failure equations underestimated 1RM.
  - The LPT brand and attachment point are not given in the abstract. A search snippet names the app as Powerlift and gives loads of about 40/55/70/85 %1RM.
  - Data availability unknown (paywalled; the LWW page returned 402).
  - Sources: [Europe PMC record](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:10.1519/jsc.0000000000003076&format=json&resultType=core); [JSCR abstract](https://journals.lww.com/nsca-jscr/abstract/2021/07000/validity_of_different_velocity_based_methods_and.4.aspx); [ResearchGate](https://www.researchgate.net/publication/330010778_Validity_of_different_velocity-based_methods_and_repetitions-to-failure_equations_for_predicting_the_one-repetition_maximum_during_two_upper-body_pulling_exercises)

**Motorised cable machine vs GymAware RS (rep-by-rep agreement)**
- Kim A. "Comparing Repetition-Velocity Output from a Motor-Integrated Magnetic Sensing System with That of a Linear Position Transducer…". Sensors 2026;26(20):6466. DOI 10.3390/s26206466. Details (verified):
  - Machine: MOTY V (MOTY Inc.), a motor-driven cable machine. Hall sensors read the motor shaft, and the motor-to-pulley ratio is 1:1. The author states it measures "cable velocity along the cable direction", not bar motion.
  - Criterion: a GymAware RS tether attached to the exercise bar, which was not rail-guided.
  - Exercises: deadlift and squat only, at 40/60/80% e1RM. Sample: n = 15, 897 paired reps.
  - Agreement: bias +0.0285 m/s; limits of agreement −0.077 to +0.134 m/s; MAE 0.047 m/s; r = 0.933; set-level ICC 0.958; proportional bias present.
  - Data "available from the corresponding author upon request"; no video.
  - Source: [Europe PMC full text PMC13709254](https://www.ebi.ac.uk/europepmc/webservices/rest/PMC13709254/fullTextXML)

**Leg extension and leg curl machine, IMU on the stack**
- Marković M, et al. "Reliability and Sensitivity of Enode/Vmaxpro Sensor for Muscle Power Assessment". Life 2024;14(12):1706. DOI 10.3390/life14121706. Details (verified):
  - Setup: the sensor was placed "atop the defined load (weight stack)". Unilateral leg extension and leg curl at 30% of body mass. n = 27.
  - Reliability only: test-retest ICC 0.937–0.991. There was no criterion device.
  - Data "upon request"; no video.
  - Source: [MDPI](https://www.mdpi.com/2075-1729/14/12/1706)

**Smith machine (guided bar)**
- Miras-Moreno S, García-Ramos A, Rojas-Ruiz FJ, Pérez-Castilla A. Sports Health 2025;17(2):332–341. DOI 10.1177/19417381241235163. Smith machine prone bench pull with an LPT (brand not stated in the abstract), n = 20, testing velocity versus repetitions-to-failure with and without straps (abstract verified) — [Europe PMC record](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:10.1177/19417381241235163&format=json&resultType=core)
- Title only, from Europe PMC listings; relevant but not read:
  - Tsoukos A, et al. 2025. "Effects of Transducer Placement on Load-Velocity Relationships in Smith Machine and Free Weight Squats in Trained Women". J Funct Morphol Kinesiol. DOI 10.3390/jfmk10020178 ([PMC12101428](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12101428/)).
  - Qu HR, et al. 2024. "Validity and test-retest reliability of a resistance training device for Smith machine back squat exercise". iScience. DOI 10.1016/j.isci.2023.108582 (PMC10755361).

**Other machine or leg press studies (title only, from Europe PMC; contents not read)**
- Sousa T, et al. 2025. "Repetition velocity during the leg and chest press in older adults: influence of starting execution technique". BMC SSMR. DOI 10.1186/s13102-025-01326-9 (PMC12465820).
- Marques DL, et al. 2023. "Estimating the relative load from movement velocity in the seated chest press exercise in older adults". PLoS One. DOI 10.1371/journal.pone.0285386 (PMC10159201). The full-text fetch timed out.
- Nishioka T, et al. 2026. "Optimal two-point loading strategy for accurate leg press force-velocity assessment". PLoS One. DOI 10.1371/journal.pone.0356566 (PMC13505900).
- Pérez-Castilla A, et al. 2026. "Associations of 2000 m Rowing Ergometer Performance With Load-Velocity Relationship Variables Obtained During Bilateral and Unilateral Prone Bench Pull and Leg Press". JSCR. DOI 10.1519/jsc.0000000000005505.
- Chen Z, et al. 2025. "Validity of Three Commercial Devices for Recording Movement Velocity in the Bulgarian Split Squat". J Hum Kinet. DOI 10.5114/jhk/189365 (PMC11812161). The loading mode (dumbbell, barbell or Smith) is unknown.
- Reviews: Weakley J, et al. 2021, "The Validity and Reliability of Commercially Available Resistance Training Monitoring Devices", Sports Med (PMC7900050). Marston KJ, et al. 2022, PLoS One (PMC9612483); a snippet says it found valid 1RM predictions for cable lat pull-down and cable seated row. Claassen N, et al. 2026, meta-analysis on LVP reliability and device agreement, Sports Med Open (PMC13542044).
- Source for all of the above: [Europe PMC search (machine + velocity + device)](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=(%22seated%20cable%20row%22%20OR%20%22lat%20pull-down%22%20OR%20%22lat%20pulldown%22%20OR%20%22leg%20press%22%20OR%20%22cable%22%20OR%20%22machine-based%22%20OR%20%22weight%20stack%22)%20AND%20(%22load-velocity%22%20OR%20%22movement%20velocity%22%20OR%20%22mean%20velocity%22)%20AND%20(transducer%20OR%20encoder%20OR%20GymAware%20OR%20Vitruve%20OR%20T-Force%20OR%20Chronojump)&format=json&pageSize=60&resultType=lite)

**Dumbbell / wrist IMU**
- PUSH band 1.0 on the dumbbell shoulder press: deviations of 12.6% in average velocity and 14.0% in maximum velocity. Snippet only, from "Validation of Velocity Measuring Devices in Velocity Based Strength Training" — [ResearchGate](https://www.researchgate.net/publication/354845712_Validation_of_Velocity_Measuring_Devices_in_Velocity_Based_Strength_Training) (403 on fetch)
- A Waikato thesis says the forearm is the manufacturer-recommended PUSH position. Snippet only; it is a PDF and was not opened — [Waikato Research Commons](https://researchcommons.waikato.ac.nz/server/api/core/bitstreams/7a1a99a4-992c-430d-8e47-0b1d4d31715e/content)
- A Europe PMC search for dumbbell/kettlebell + velocity + device (135 hits; first 40 reviewed) found no dumbbell velocity-validation study against an LPT or mocap — [Europe PMC search](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=(dumbbell%20OR%20kettlebell)%20AND%20(%22movement%20velocity%22%20OR%20%22mean%20velocity%22%20OR%20%22peak%20velocity%22)%20AND%20(transducer%20OR%20encoder%20OR%20accelerometer%20OR%20IMU%20OR%20%22motion%20capture%22%20OR%20PUSH%20OR%20Vmaxpro)&format=json&pageSize=40&resultType=lite)

**Not velocity, or out of scope but noted**
- Barba-Ruiz M, et al. 2025, Sports (Basel), DOI 10.3390/sports13080239. Lat pulldown, chest fly, single-arm row and bench press with gravitational vs pneumatic resistance, measured with a SUIFF S2 Pro load cell (force, not velocity) (abstract verified).
- Fritschi R, Seiler J, Gross M. 2021. "Validity and Effects of Placement of Velocity-Based Training Devices". Sports 9(9):123. Barbell only: hang power snatch, CMJ, squat jump, back squat.
  - Devices: GymAware, Vmaxpro, PUSH 2.0, Flex and 1080 Quantum, checked against an 8-camera Vicon.
  - Mean-velocity SEE: GymAware 0.06, Vmaxpro 0.08, Push 0.12, Flex 0.12 m/s.
  - The data set is in the supplementary materials. Useful as an IMU-vs-mocap reference, but not a cable/dumbbell study (verified) — [Europe PMC full text PMC8472848](https://www.ebi.ac.uk/europepmc/webservices/rest/PMC8472848/fullTextXML)
- Lawson DJ, et al. 2024, IJES 17(4). RepOne vs Tendo, barbell squat and bench only. Data on OSF https://osf.io/pxytn/ (verified, out of scope) — [Europe PMC full text PMC11581383](https://www.ebi.ac.uk/europepmc/webservices/rest/PMC11581383/fullTextXML)

### Inferences
- The machine literature mostly ties the LPT to the weight-stack pin (Tao 2026) or puts an IMU on top of the stack (Marković 2024). Published machine velocities are therefore stack velocities. They equal handle velocity only on 1:1 machines with the cable moving along the handle path. The pulley ratio is not reported in any study read.
- Sousa 2024 (OSF xlsx) is the only machine dataset with confirmed public raw per-rep numbers. It has no video, so it cannot be used for frame-by-frame camera comparison. It could help sanity-check typical leg press and chest press velocity ranges in older adults, keeping in mind the memory rule that personal or other cohorts' data are not norms.
- Kim 2026 is the closest analogue to "cable sensor vs handle LPT". It shows about +0.03 m/s bias and about ±0.1 m/s limits of agreement between cable-direction velocity and bar-tether velocity, even on a 1:1 drive.

### Gaps
- No study read reports pulley ratio, or corrects stack velocity to handle velocity.
- No published video was found for any cable, machine or dumbbell velocity study.
- The Pérez-Castilla 2021 LPT brand, attachment point (stack or handle) and data availability are unconfirmed.
- No dumbbell velocity validation against an LPT or mocap was found and confirmed. The PUSH dumbbell figure is snippet only, and its original study (possibly a 2015 PUSH 1.0 paper) was not identified.
- Kettlebell velocity validity was not found.
- The Smith machine studies (Tsoukos 2025, Qu 2024) were not read, so their data links are unknown.

---

## 3. Do VBT makers document cable-stack or dumbbell use (attachment, pulley ratio, wrist mode), and what is known about measuring cable and dumbbell velocity correctly?

### Takeaway
Enode is the only maker found with explicit official placement guidance: wrist for dumbbells and kettlebells, weight stack for cable and machine work. Output Sports lets the user set the sensor position (barbell, dumbbell, wrist). GymAware says its LPT works for "pin loaded exercises" and leg press, and now sells a cable-trainer Data Plate. Vitruve's help pages found say nothing about cables, beyond an UP/DOWN mode that flips which direction counts as the concentric. No maker page found mentions pulley ratio. Pulley mechanics are clear, though: on a 2:1 cable the stack moves half as far, and so half as fast, as the handle.

### Cited Findings
**Enode / Vmaxpro (IMU)**
- The official Enode Pro page says: "Strap one to the bar for barbell work, wear it on the wrist for dumbbells and kettlebells", "on the hip for bodyweight movements, on the weight stack for cable and machine work", and "or on a flywheel with the adapter. The app tells you where it goes." It gives no numerical accuracy figures (verified) — [Enode Pro](https://enode.ai/pages/enode-pro)
- The Vmaxpro Kickstarter is quoted as saying the sensor is for "barbells, dumbbells, machines weight stacks and even in your pocket" (snippet only) — [Kickstarter](https://www.kickstarter.com/projects/629181264/vmaxpro-digitize-your-strength-training-like-the-p)
- In research, the IMU was placed on top of the leg-machine stack (Marković 2024, verified) — [MDPI](https://www.mdpi.com/2075-1729/14/12/1706)

**Output Sports (IMU)**
- The custom exercise workflow says: "Choose the sensor position (for example barbell, dumbbell, wrist)". It does not mention a cable, machine or stack position, and gives no cable instructions (verified) — [Output Sports blog](https://www.outputsports.com/blog/custom-exercise-feature-update)

**GymAware (LPT, and Data Plate)**
- "It can be used for pin loaded exercises, chin ups, leg press and nordics." Setup per the page: place on a metal mass, pull the tether twice to zero, attach the tether to the bar. There is no stack-specific mounting guidance (verified) — [GymAware vs camera-based systems](https://gymaware.com/camera-based-systems-gymaware/)
- GymAware lists minimum (failure) velocity thresholds of "Cable row (seated): 0.40 m/s" and "Lat pulldown: 0.47 m/s", "derived from" *Velocity-Based Training: From Theory to Application*. It gives no tether instructions for these lifts (verified) — [GymAware VBT exercises page](https://gymaware.com/velocity-based-training-exercises-and-workouts/)
- The Data Plate for ANCORE cable trainers is covered in Q1. The mounting point and pulley ratio are not documented (verified) — [GymAware Data Plate](https://gymaware.com/product/ancore-data-plate-by-gymaware/)

**Vitruve (LPT)**
- The setup help page only says to "Find a Suitable Magnetic Surface to Place the Encoder" and to set it up "using the magnets". It does not mention cables, pulleys, stacks, handles or dumbbells (verified) — [Vitruve: Connecting and Setting Up the Encoder](https://support.vitruve.fit/connect-and-set-up-the-encoder)
- In DOWN mode the encoder "measures eccentric reps instead of concentric reps". To return to UP mode: power on, pull the tether exactly three times, then hold the right button for eight seconds. The page does not link DOWN mode to pulling or overhead-mounted setups (verified) — [Vitruve: eccentric instead of concentric](https://support.vitruve.fit/the-encoder-measures-eccentric-reps-instead-of-concentric-rep)

**RepOne, PUSH, Beast**
- A RepOne knowledge base exists. No cable or stack documentation was found; the validation found is for barbell squat and bench (Lawson 2024) — [RepOne Knowledge Base](https://www.reponestrength.com/knowledge)
- PUSH: forearm is the manufacturer-recommended position (snippet only, Waikato thesis).
- No current PUSH or Beast help pages were found.

**Pulley ratio mechanics (what the camera should be compared against)**
- 1:1: "one unit of cable travel at the handle results in one unit of vertical displacement for the weight stack", so the stack moves at the handle's velocity.
- 2:1: "pull 2 units of cable for every 1 unit of stack displacement". A 100 lb stack feels like 50 lb.
- 4:1: "the weight stack moves at only 25% of the velocity of the handle".
- Pulley efficiency is about 0.90–0.98 per pulley.
- All four points verified on a gym-equipment explainer, not peer-reviewed — [Gerva Sport: Understanding Pulley Ratios](https://gervasport.com/mechanics-of-motion/understanding-pulley-ratios/)
- A Force USA support article on FTR stack upgrades and pulley ratios exists, but returned 403 (title only) — [Force USA support](https://support.forceusa.com/hc/en-us/articles/53572223797651-How-Do-FTR-Weight-Stack-Upgrades-and-Pulley-Ratios-Work)
- A motor-integrated cable machine reports "cable velocity along the cable direction", not bar motion, even with a 1:1 motor-to-pulley drive (Kim 2026, verified) — [PMC13709254](https://www.ebi.ac.uk/europepmc/webservices/rest/PMC13709254/fullTextXML)
- Research attaches the LPT tether "directly to the weight stack pin" for lat pull-down and chest press (Tao 2026, verified).
- Device attachment point on a barbell has a negligible effect (SEE ≤ 0.06 m/s, bar end vs 0.43 m from the end; Fritschi 2021, verified). This applies to rigid bars only, not cables.

### Inferences
- **Stack vs handle (key for Arete):**
  - Stack-mounted devices: an Enode on the stack, or an LPT tether on the stack pin (Tao 2026). On a 2:1 functional trainer they read half the handle speed, and on 4:1 a quarter.
  - Handle-tethered LPTs: a Vitruve or GymAware tethered to the handle or bar reads handle speed along the tether line.
  - A camera tracking hands or handle should therefore be compared with (stack velocity × pulley ratio), or with a handle-tethered LPT directly. The ratio must be logged per machine, because no maker app found records it.
- **Cable direction vs handle path:**
  - Any device on the cable or stack measures only the rate of change of cable length. That is the handle-velocity component along the cable line from the last pulley.
  - It is close to full handle speed for seated rows and pushdowns, where the handle moves along the cable. It can be markedly lower for cable flyes, lateral raises or high-to-low arcs, where the handle sweeps around the pulley.
  - This is physics reasoning. Kim 2026 supports it ("cable velocity along the cable direction"), but no study quantifying the difference was found.
- **Wrist IMUs for dumbbells:** these measure wrist or forearm motion, not dumbbell centre-of-mass motion. Enode recommends them, but no validation found covers wrist-mode absolute velocity. Dumbbell comparisons against wrist IMUs should be treated as approximate.
- **Pulling direction on LPTs:** where an LPT is mounted above the handle, as on a lat pulldown frame, the tether retracts on the concentric. Vitruve's DOWN mode may be the setting that counts this correctly. The help page does not say so, so this is unconfirmed.
- **Thresholds:** GymAware's published lat pulldown (0.47 m/s) and seated row (0.40 m/s) minimum velocities do not say whether they are stack or handle speeds. Treat them as 1:1-machine values at best.

### Gaps
- No manufacturer page found documents a pulley-ratio setting (Vitruve, GymAware, Enode, Output, RepOne, Push, Beast).
- Where the Data Plate physically mounts, and whether its velocity is load or handle velocity, is not documented in the pages read.
- Vitruve has no official cable/machine article that could be found.
- No validation study of wrist-worn IMUs on dumbbells against mocap or an LPT was found.

---

## 4. Are there datasets with motion capture plus video for machine or dumbbell exercises?

### Takeaway
Yes for dumbbells, no for machines or cables. Fit3D has multi-view video plus a 12-camera Vicon marker system, and includes a "Dumbbell Exercises" family. MM-Fit has RGB-D video, wearable IMUs and dumbbell exercises, but no mocap or LPT velocity ground truth. No dataset was found that pairs video of cable or machine exercises with device or mocap velocity.

### Cited Findings
- **Fit3D:**
  - Contents: 13 subjects in the original collection and "47 exercise types, in 4 families (Warmups, Barbell Exercises, Dumbbell Exercises, Equipment-Free Exercises)". Four RGB cameras at 50 fps; ground truth "captured with a 12-camera Vicon marker-based system"; each sequence has at least five repetitions. Official split is 8 train / 3 test subjects. These details come from a 2026 arXiv evaluation paper describing Fit3D (verified) — [arXiv 2611.02929](https://arxiv.org/html/2611.02929)
  - The official site says "over 37 repeated exercises" and 611 multi-view sequences with motion-capture ground truth and annotated repetitions. It links License, Download and Log-in pages, so access appears to need registration. The exercise count differs between sources (37 vs 47) (verified) — [Fit3D site](https://fit3d.imar.ro/)
  - The CVPR 2021 AIFit paper introduced the dataset (seen in search, not opened) — [AIFit CVPR 2021](https://openaccess.thecvf.com/content/CVPR2021/papers/Fieraru_AIFit_Automatic_3D_Human-Interpretable_Feedback_Models_for_Fitness_Training_CVPR_2021_paper.pdf)
- **MM-Fit:**
  - Exercises: 10, including dumbbell shoulder presses, standing dumbbell rows, dumbbell tricep extensions, bicep curls and sitting dumbbell lateral raises.
  - Sensors: Orbbec Astra Pro RGB-D at 30 Hz, an eSense earbud IMU, two TicWatch Pro smartwatches, and Samsung S7 and Huawei P20 phones. Time-synchronised multi-view RGB-D with 2D/3D pose estimates.
  - The page mentions no mocap or LPT velocity ground truth.
  - Downloads (not downloaded): S3 zip, and RGB/depth on [Zenodo 7672767](https://zenodo.org/records/7672767).
  - Source (verified): [MM-Fit project page](https://mmfit.github.io/)
- **MM-CleanJerk:** wearable IMU plus dual-view video, Olympic clean and jerk on a barbell, so out of scope. Zenodo DOI 10.5281/zenodo.24676946 (snippet only) — [arXiv 2611.41034](https://arxiv.org/pdf/2611.41034)
- **Machine studies with any public data:**
  - Sousa 2024: OSF xlsx only, no video (verified) — [OSF listing](https://api.osf.io/v2/nodes/smb7q/files/osfstorage/)
  - Tao 2026: data in the article and supplement, no video (verified).
  - Kim 2026 (cable machine): on request (verified).
  - Marković 2024 (stack IMU): on request (verified).

### Inferences
- Fit3D is the best available source for checking dumbbell-exercise velocity against true 3D kinematics. Hand or wrist marker velocity can be derived from the Vicon data, and the multi-view video is synchronised. It provides marker kinematics, not VBT-device output, and whether markers sit on the dumbbells is unknown.
- MM-Fit's smartwatch IMUs are worn on the wrist. They make a rough wrist-IMU analogue for dumbbell lifts, but without a velocity reference.
- For cable and machine exercises, the user will probably need their own paired recordings, as they are doing with lat pulldown and Vitruve. A request to the Kim 2026 author, or to Tao and Banyard (GymAware tether on the stack pin, with lat pulldown), are the only research leads for per-rep cable/machine data.

### Gaps
- No public dataset was found with video of cable or machine exercises plus synchronised LPT, IMU or mocap velocity.
- Fit3D's exact exercise list, dumbbell marker placement and licence terms were not confirmed, because the download and licence pages need a login.
- MM-Fit's subject count and licence are not stated on its project page.
- Zenodo, Figshare, Mendeley Data and GitHub were searched through the web search tool only. Each repository's own search was not queried directly, so smaller uploads may have been missed.
