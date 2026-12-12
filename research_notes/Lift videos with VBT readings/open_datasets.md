# Open research datasets pairing resistance-training lift video with per-rep velocity from a real VBT device

Scope: external datasets and papers whose shared data (or "on request" route) pairs lift video with readings from a linear position/velocity transducer, IMU unit, 3D motion capture, or force plate. Camera-only apps are listed only in the last section. Researched 2026-12-12. Every URL below was opened unless marked "(not opened)" or "(snippet only)". No files were downloaded; contents of zip/CSV files were seen only through repository file listings.

## Q1. Which public datasets contain lift video AND synchronized or per-rep device velocity?

### Takeaway
Only one public deposit pairs lift video with per-rep LPT readings: Zhao et al.'s landmine press set on Zenodo (GymAware, CC BY 4.0). It holds all the GymAware CSVs but only 4 raw demo videos, not the full 247-trial video set. No public dataset was found that covers squat/bench/deadlift/OHP/rows, cable machines, or dumbbells with both full raw video and per-rep device velocity.

### Cited Findings

**1. Landmine press: vision (YOLOv8) vs GymAware. Zenodo, open, CC BY 4.0. Best downloadable match.**
- Record: "a landmine press test involving 24 male athletes, based on video-based and GymAware measurements", Rui Zhao, published 10 Feb 2026, DOI 10.5281/zenodo.18598087, licence CC BY 4.0, open access. One file, LP_data.zip, 325.3 MB. The description reads: "synchronized measurements of barbell velocity and power from a vision-based motion tracking system and a GymAware linear encoder" — [Zenodo record](https://zenodo.org/records/18598087)
- Zip contents (from Zenodo's file preview, nothing downloaded):
  - `GA_vision_data.xlsx` (60.2 kB)
  - `GymAware_rawdata/` with 254 CSV files (numbered 001–151 and 174–276, each about 0.4–0.6 kB)
  - `LP_yolo_python/`: YOLOv8 code and weights (best.pt, 22.5 MB), 4 demo videos (001.MP4 63.5 MB, 002.MP4 44.6 MB, 003.MTS 7.8 MB, 050.MP4 48.1 MB) and 2 tracked-output AVIs
  - [Zenodo zip preview](https://zenodo.org/records/18598087/preview/LP_data.zip)
- Paper: Zhao R, Cong R, Zhou R, et al. "Landmine Press Kinematics Measured with an Enhanced YOLOv8 Model and Mathematical Modeling." *Sensors* 2026;26(4):1161, DOI 10.3390/s26041161. Preprint posted 29 Dec 2025 (10.20944/preprints202512.2460.v1) — [Sciety](https://sciety.org/articles/activity/10.20944/preprints202512.2460.v1)
- Design:
  - 24 male collegiate athletes (age 21.3 ± 2.2 y); 247 valid trials; 3 reps at each of 20/25/30/35 kg (n = 72/63/56/56)
  - Camera: Sony FDR-AX60, 1080p, 50 fps, "direct 90° frontal view"; distance not given
  - GymAware: Velcro attached 15 cm from the bar's moving end, unit anchored to the floor, "Landmine Press (R)" mode, zeroed before each trial
  - Metrics: peak velocity, mean velocity, peak power, mean power
  - Alignment: the paper says GymAware "collected barbell kinematic data synchronously" but gives no time-alignment or rep-matching method
  - Results: mean-velocity bias +0.23 m/s (LoA 0.02–0.45), peak-velocity bias +0.19 m/s; r = 0.86 (MV) and 0.91 (PV)
  - Data availability statement points to the Zenodo DOI
  - [PMC12944738](https://pmc.ncbi.nlm.nih.gov/articles/PMC12944738/)
- Caveat: the archive has 254 GymAware CSVs against 247 valid trials, and only 4 raw videos. The remaining trial videos are not in the deposit as far as the file listing shows — [Zenodo zip preview](https://zenodo.org/records/18598087/preview/LP_data.zip)

**2. Powerlifting apps vs RepOne vs Vicon (Renner, Mitter & Baca 2024). Analysis data public; videos not public.**
- The paper's data statement reads: "All relevant data are available at https://doi.org/10.5281/zenodo.10864547" — [PLOS ONE 19(11): e0313919](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0313919)
- That DOI resolves to a Zenodo *software* record:
  - v1.1.0, DOI 10.5281/zenodo.10868463, published 25 Mar 2024, Apache-2.0
  - Authors Benedikt Mitter and Alexander Renner (University of Vienna)
  - One zip of 2.8 MB, mirroring GitHub tag v1.1.0, including "a Python script for processing Vicon data"
  - [Zenodo record](https://zenodo.org/records/10864547)
- GitHub repo: folders `analysis/` and `data processing/`. The README describes ".py, .R and .stan scripts" and says nothing about videos — [GitHub BeniSportSci/Concurrent-Validity-of-Novel-Smartphone-Based-Apps](https://github.com/BeniSportSci/Concurrent-Validity-of-Novel-Smartphone-Based-Apps)
- Design:
  - 20 competitive powerlifters (14 M, 6 F); squat, bench and deadlift (sumo or conventional)
  - Single reps at 45–90% of competition best in 5% steps; 600 planned reps, 589 analysed
  - Devices: RepOne Tether LPT; Vicon V8 with 12 cameras at 200 Hz (gold standard); three iPhone SE 2022 phones
  - Phones on a 1 m stand, 3 m lateral to the bar end (side view)
  - Qwik VBT footage came from the native camera at 1920×1080, 60 fps, and was imported into the app. Metric VBT and MyLift recorded in-app; their frame rates are not reported.
  - Metric: mean concentric velocity
  - Vicon reps detected with a 0.02 m/s threshold and a 10 cm distance threshold; no temporal synchronisation between devices is described
  - [PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0313919)

**3. Seven devices on the same reps (Martínez-Cava et al. 2020). Per-rep spreadsheet public; no video.**
- Data statement: "All raw data files are available on OSF via doi: 10.17605/OSF.IO/ACSQU." — [PLOS ONE e0232465](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0232465)
- The OSF storage holds a single file, `Data-RAW.xlsx` (23,519 bytes, modified 2020-05-12). It has no video files — [OSF API listing](https://api.osf.io/v2/nodes/acsqu/files/osfstorage/)
- Design:
  - 15 males; Smith-machine bench press and full squat; 1 rep at each of 8 loads (25–95 kg)
  - All 7 devices measured each rep at the same time: 2× T-Force, 2× Speed4Lifts, 2× My Lift app (iPhone 5S), and an STT 3D motion-analysis system with 6 cameras
  - Phones on tripods 2.4 m from the bar; app frame rate not reported
  - Metrics: MV, MPV and PV
  - [PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0232465)

**4. Back squat and OHP: smartphone markerless vs CODA optical mocap (Aderinola et al. 2023). Code and processed data on GitHub; raw video not confirmed.**
- Design:
  - 16 healthy adults; 12 tasks including back squat (BSQ) and overhead press (OHP), 3 reps each
  - Velocity ground truth: 4 CODA cameras at 100 Hz with two LED markers on the barbell
  - Phones: four unsynchronised Motorola G4s, 720p, 30 fps; front view for BSQ and OHP
  - Alignment: segmentation around motion maxima, then FFT resampling to the mocap length
  - Mean-velocity ICC: OHP 0.95–0.97, BSQ 0.80. Peak-velocity MAE: 0.06–0.14 m/s
  - Ethics: UCD LS-C-22-117
  - The paper says "the code and data necessary to reproduce our analysis are available on GitHub" — [arXiv 2312.11340](https://arxiv.org/html/2312.11340v1)
- Repo `mlgig/mvespa`: MIT licence, uses OpenPose v1.7.0. `data/` contains only a `pickle/` folder and a LICENSE file. The folder's contents are not listed, so raw videos, keypoints and CODA traces are unconfirmed — [GitHub mvespa](https://github.com/mlgig/mvespa); [mvespa/data](https://github.com/mlgig/mvespa/tree/main/data)

**5. Snatch: marker-less video auto-tracking vs Vicon (Nagao & Yamashita 2022). Kinematics CSV public; no video.**
- Design:
  - 8 men; 160 snatches at 60/70/80/90% 1RM
  - Camera: Sony ILCE-7M3 at 100 Hz, 1080×1920, right side, 20 m away, 0.70 m high
  - Reference: Vicon MX, 8 cameras, 600 Hz, 4 bar markers. Tracking used KLT in Mathematica
  - Peak vertical velocity bias −0.006 m/s
  - Synchronisation method not described
  - Data statement: "All relevant data are within the manuscript and its Supporting Information files." S1 Table is a CSV of "Barbell kinematics data". No videos are listed.
  - [PLOS ONE e0263224](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0263224)

### Inferences
- Only Zenodo 18598087 (landmine) puts lift video and per-trial LPT files in one public deposit, and its video is a 4-clip sample. To get the full trial videos you would have to ask the author (Rui Zhao). The landmine press is also an arc movement and the camera faces it head-on, so it transfers poorly to vertical bar paths.
- Items 2, 3 and 5 give per-rep reference velocities without the video. You can't score a camera estimate against them unless the authors release the videos.
- These deposits all leave video out (only 4 demo clips in item 1). That is consistent with consent and identifiability limits on sharing participant video, but no source says so explicitly.

### Gaps
- The contents of `GA_vision_data.xlsx`, the 254 GymAware CSVs, the Renner 2.8 MB zip and the mvespa pickles were not inspected (no downloads). Whether they hold per-rep MV/PV, raw displacement-time traces or timestamps is unverified.
- No public dataset was found for cable machines (lat pulldown, seated row, triceps pushdown) or dumbbell lifts with any VBT device reference.
- Licence of the OSF ACSQU file: not shown in the API listing.

## Q2. Which smartphone/video VBT validation studies published raw videos or offer data on request?

### Takeaway
None of the validation studies checked published raw lift videos. The best request targets, all with existing videos plus a real LPT, are:
- Pueo et al. 2021: 240 fps phone, Chronojump, 160 back squats; data on request, contact email given
- Grossi et al. 2026: same device as yours (Vitruve), MetricVBT videos, Smith bench press; on request
- Renner et al. 2024: 589 reps across squat, bench and deadlift with RepOne + Vicon; per-rep data public, videos not
- Zhao et al. 2026: landmine; the remaining videos

### Cited Findings

**Pueo B, Lopez JJ, Mossi JM, Colomer A, Jimenez-Olmedo JM (2021). "Video-Based System for Automatic Measurement of Barbell Velocity in Back Squat." *Sensors* 21(3):925, DOI 10.3390/s21030925.**
- Reference: Chronojump LPT (optical rotary encoder, 1000 Hz)
- Lift: back squat on a multipower (Smith) machine; 20 recreationally active males; 160 lifts (2 reps at each of 75/85/90/95% 1RM across 2 visits)
- Camera: Pocophone F1 at 240 fps, 1920×1080, on a tripod about 2.2 m in front of the machine (frontal view, with perspective compensation)
- Metrics: mean velocity, force, power, ROM. No MPV
- Results: velocity bias −0.016 m/s, r = 0.997
- Rep alignment not described
- Data: "available on reasonable request from the corresponding author", Basilio Pueo (basilio@ua.es)
- [PMC7866505](https://pmc.ncbi.nlm.nih.gov/articles/PMC7866505/)

**Grossi T, Micheli L, Magnoni M, Shoaei V, Benelli P, Ferri Marini C, Lucertini F (2026). "Comparison of the MetricVBT App and the Vitruve Linear Position Transducer for Assessing Execution Velocity and ROM." *J Funct Morphol Kinesiol* 11(2):197.**
- 18 resistance-trained men; Smith-machine bench press; full load-velocity protocol from 20 kg up to 1RM, but only 1RM values analysed
- Camera: iPhone 12, 720p, 60 fps, tripod 1.50 m lateral, lens height 1.30 m, perpendicular to the bar
- Reference: two Vitruve LPTs at 1000 Hz (Vitruve Teams v1.30.10). MPV was recorded but not analysed
- Metrics: MV, PV, ROM. MV ICC 0.612; LoA −0.07 to 0.04 m/s
- No explicit rep-matching method
- Data: "available on request from the corresponding author"
- Internal inconsistencies noted in the paper: abstract vs results p-values; Vitruve placement described differently in Methods and Figure 1
- [MDPI](https://www.mdpi.com/2411-5142/11/2/197)

**Renner A, Mitter B, Baca A (2024). PLOS ONE 19(11):e0313919.**
- Qwik VBT, Metric VBT and MyLift vs RepOne vs Vicon; details under Q1 item 2
- Videos are not in the public deposit
- The paper names "My Jump Lab version 3.2.9" for MyLift, which is inconsistent
- [PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0313919)

**Zhao R et al. (2026). *Sensors* 26(4):1161.**
- Landmine press, GymAware; Zenodo deposit with 4 videos (see Q1 item 1)
- [PMC12944738](https://pmc.ncbi.nlm.nih.gov/articles/PMC12944738/)

**Martínez-Cava A et al. (2020). PLOS ONE e0232465.**
- My Lift app videos recorded alongside T-Force, Speed4Lifts and STT mocap; OSF holds a spreadsheet only
- [PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0232465); [OSF listing](https://api.osf.io/v2/nodes/acsqu/files/osfstorage/)

**Nagao H, Yamashita D (2022). PLOS ONE e0263224.**
- Snatch, 100 Hz video vs Vicon; S1 CSV only
- [PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0263224)

**Studies located but not verified** (page blocked or snippet only; details unconfirmed):
- "Validation of a commercially available mobile application for velocity-based resistance training", *PeerJ* 2024 (article 17789). The page returned HTTP 403; app, device and supplements are unknown. PeerJ articles often carry raw-data supplements, so it is worth checking manually — [PeerJ 17789](https://peerj.com/articles/17789) (not opened, 403)
- Puppyn N, Brughelli M (2026). Systematic review of smartphone VBT apps in SAGE (DOI 10.1177/17479541261447622). The search snippet says 18 studies were included and that iLoad, Metric, My Jump Lab and WL Analysis showed acceptable validity. Use its reference list to find more candidate studies — [SAGE](https://journals.sagepub.com/doi/10.1177/17479541261447622) (not opened, 403; snippet only)
- Thompson et al. "The validity of a smartphone app using artificial intelligence for the real time measurement of barbell velocity in the bench press exercise" (Sheffield Hallam accepted manuscript). A search snippet links it to a GymAware comparison; the page was blocked by bot protection — [SHURA PDF](https://shura.shu.ac.uk/32150/3/Thompson-TheValiditySmartphone%28AM%29.pdf) (not opened)
- Kinovea vs LPT, bench press: 21 weight-trained men, Kinovea 0.8.15. The snippet says video gave higher MPV and Vmax than the LPT — [core.ac.uk PDF](https://core.ac.uk/download/157761909.pdf) (snippet only)
- Kinovea / high-speed phone vs LPT, back squat (*J Hum Sport Exerc* 2021) — [core.ac.uk PDF](https://core.ac.uk/download/325988553.pdf) (snippet only)
- Balsalobre-Fernández et al. My Lift (iPhone) bench-press validity and 1RM study — [ResearchGate](https://www.researchgate.net/publication/312496102_Validity_and_reliability_of_a_novel_iPhone_app_for_the_measurement_of_barbell_velocity_and_1-RM_on_the_bench-press_exercise) (snippet only)
- "Use of a Mobile Phone for Assessing the Intensity of Strength Exercises", Preprints.org 202511.1394. Blocked by Akamai; content unknown — [Preprints](https://www.preprints.org/manuscript/202511.1394) (not opened)

### Inferences
- The Pueo 2021 videos are the best single request for a frontal, high-frame-rate phone camera. Grossi 2026 is the best for matching your own device (Vitruve) on a side-view bench press. Renner 2024 is the largest multi-lift set (589 reps, 3 lifts, 60 fps side view, RepOne + Vicon) and already has public per-rep analysis data, so a video release would make it immediately usable.
- Contacts:
  - Pueo: basilio@ua.es (stated in the paper)
  - Renner, Grossi and Zhao: use the corresponding-author details on each article page. Their emails were not captured here.
- None of these studies describes timestamp synchronisation between camera and device. Even with videos, you would have to match reps by order or by bar-trajectory events.

### Gaps
- Corresponding-author emails for Renner/Mitter/Baca, Grossi/Lucertini and Zhao were not extracted.
- No validation study was found for cable or machine exercises (lat pulldown, seated row, triceps pushdown) or dumbbell lifts with video plus an LPT or IMU.
- iLOAD (PeerJ 2019, article 7372) appeared in search, but whether it is camera-based and what its data supplements hold was not checked.

## Q3. Which motion-capture-plus-video exercise datasets could serve as a secondary tier?

### Takeaway
Fit3D is the only verified mocap-plus-video dataset that includes barbell and dumbbell exercises with repetition intervals (Vicon, 4 views at 50 fps). Its licence is personal, non-commercial research only and explicitly bars training neural networks for commercial purposes. MM-Fit is CC BY 4.0, but its reference is RGB-D video, pose estimates and wrist-worn smartwatch IMUs, not mocap or a VBT device.

### Cited Findings

**Fit3D (AIFit, CVPR 2021)**
- Content:
  - 11 subjects (8 train; test set of 1 trainer + 2 trainees); 47 exercises in 4 groups (warm-ups, barbell, dumbbell, equipment-free)
  - 611 recordings, each with time intervals for more than 5 reps; 4 views at 900×900, 50 fps
  - Vicon marker-based mocap; 25-joint 3D skeletons plus GHUM/SMPL-X meshes
  - The page does not say whether the barbell or dumbbells carried markers. Hand or wrist joint velocity is the only derivable proxy for bar velocity.
  - [Fit3D page](https://fit3d.imar.ro/fit3d)
- Citation: Fieraru M, Zanfir M, Pirlea SC, Olaru V, Sminchisescu C, "AIFit: Automatic 3D Human-Interpretable Feedback Models for Fitness Training", CVPR 2021 — [fit3d.imar.ro](https://fit3d.imar.ro/)
- Licence:
  - Personal, free, for "non-commercial scientific research, non-commercial education, or non-commercial artistic projects"
  - No redistribution
  - Commercial use prohibited, "including using it to train algorithms or neural networks for commercial purposes"
  - Commercial licence via licenses@imar.ro
  - [Fit3D licence](https://fit3d.imar.ro/legal)
- Download sizes and the full exercise list are not shown on the public pages — [Fit3D page](https://fit3d.imar.ro/fit3d)

**MM-Fit (Strömbäck, Huang, Radu; ACM IMWUT 2020)**
- Modalities:
  - Orbbec Astra Pro RGB-D at 30 Hz
  - 2 TicWatch Pro smartwatches (accelerometer and gyroscope, 100 Hz)
  - Samsung S7 and Huawei P20 phones; eSense earbud
  - 2D/3D pose estimates (derivation not stated on the page)
- Exercises: squats, push-ups, dumbbell shoulder press, lunges, standing dumbbell rows, sit-ups, dumbbell triceps extensions, biceps curls, seated dumbbell lateral raises, jumping jacks
- Over 800 minutes of data
- Downloads: full zip at s3.eu-west-2.amazonaws.com/vradu.uk/mm-fit.zip; code at GitHub KDMStromback/mm-fit
- [MM-Fit page](https://mmfit.github.io/)
- RGB video: Zenodo record 7672767, 20 workout sessions, 21 MP4 files totalling 39.1 GB, CC BY 4.0, open — [Zenodo MM-Fit video](https://zenodo.org/records/7672767)

**MM-CleanJerk (arXiv 2611.41034, Nov/Dec 2026)**
- 19 athletes; 246 clean-and-jerk lifts in 54 sets, 15–40 kg
- 26 body-worn IMUs (limbs and spine) at 100 Hz; frontal and sagittal video at 30 fps
- Offline cross-correlation sync with a median residual lag of 31.2 ms; 11-phase annotations
- No barbell-mounted sensor or velocity labels are mentioned. The arXiv page lists the paper licence as CC BY-SA 4.0 and gives no Zenodo link
- [arXiv 2611.41034](https://arxiv.org/abs/2611.41034)
- A search snippet claimed a Zenodo deposit under CC BY 4.0 of 8.1 GB / 123 files; this was not verified on the arXiv page — [arXiv PDF](https://arxiv.org/pdf/2611.41034) (snippet only)

### Inferences
- If Arete is a commercial app (it has App Store screenshot work), Fit3D cannot be used to tune or train it without a commercial licence from IMAR. Treat it as research-only validation material, if at all.
- MM-Fit has no VBT reference: wrist smartwatches are not validated bar-velocity devices, and its pose is estimated, not mocap. It suits rep counting on dumbbell exercises, not velocity accuracy.
- MM-CleanJerk has body IMUs and no bar sensor, so bar velocity is not ground-truthed.

### Gaps
- Fit3D's full exercise list (which barbell and dumbbell lifts) and whether equipment was marker-tracked could not be confirmed from the public pages.
- How MM-Fit's 3D pose was derived, and its subject count, are not stated on the project page.
- No marker-based mocap dataset of cable-machine exercises with video was found.

## Q4. Which items look relevant but do not qualify (camera-only reference, no device, or no lifts)?

### Takeaway
Many GitHub, Hugging Face, Roboflow and Mendeley "barbell tracking" resources have video or labels but no device ground truth. They are useful only as test footage or detector training data.

### Cited Findings
**Camera-only or unvalidated barbell trackers (no device reference)**
- NeythonLecStreitz/BarbellTrackingCode ("Raise The Bar"): ArUco-tag squat tracker with 2 squat videos in the repo. No reference device, no validation section, licence not stated — [GitHub](https://github.com/NeythonLecStreitz/BarbellTrackingCode)
- tlancon/barbellcv: webcam tracker using a high-contrast bar marker; no device comparison in the snippet — [GitHub](https://github.com/tlancon/barbellcv) (snippet only)
- Jiibben/vbt-studio: YOLO11n plate detector. The README reportedly says velocity is not yet validated against a reference device and that LPT comparison is on its roadmap — [GitHub](https://github.com/Jiibben/vbt-studio) (snippet only)
- jeffersonbrewer/Velocity-App: plans validation against GymAware; Phase 1 is "in progress" — [GitHub](https://github.com/jeffersonbrewer/Velocity-App) (snippet only)
- julianty/barbell-speed-estimator: YOLO pose/segmentation velocity; no validation reported — [GitHub](https://github.com/julianty/barbell-speed-estimator) (snippet only)
- amadeu01/image-tracker: Rust phone-video bar tracker with CSV/JSON export; no device validation — [GitHub](https://github.com/amadeu01/image-tracker) (snippet only)
- DaveBergstein/BarTrace: the author's own gym videos; no device — [GitHub](https://github.com/DaveBergstein/BarTrace) (snippet only)

**Videos or labels with no velocity data**
- Hugging Face 34data/workout-vids: exercise clips with no velocity or rep labels — [HF](https://huggingface.co/datasets/34data/workout-vids/viewer/default/train) (snippet only)
- Qualcomm QEVD benchmark (via Voxel51): coaching feedback and rep timing, no velocity — [Voxel51 docs](https://docs.voxel51.com/dataset_zoo/datasets_hf/qualcomm_exercise_video_dataset_benchmark.html) (snippet only)
- Roboflow "barbell tracking": bounding boxes only, CC BY 4.0 — [Roboflow](https://universe.roboflow.com/kakann/barbell-tracking-olmop) (snippet only)
- Mendeley MyDeadlift: form classes (correct, rounded back, knees past toes) and joint angles; no velocity — [Mendeley](https://data.mendeley.com/datasets/w5prmmxyt9/1) (snippet only)
- Mendeley multi-view raw video of 7 fitness exercises with good/bad form labels; no device — [Mendeley](https://data.mendeley.com/datasets/kgbb3yn47p/3) (snippet only)

**No velocity, or no loaded lifts**
- "Markerless Pose Estimation for Resistance Training Technique Assessment" (arXiv 2608.24384, Aug 2026): BlazePose on squat, bench and deadlift videos. No velocity, no named mocap reference, no data link — [arXiv](https://arxiv.org/abs/2608.24384)
- Bodyweight-only datasets (no loaded lifts):
  - *Scientific Data* 2026 synchronized marker-based and markerless dataset (21 males, 7 fitness activities) — [Nature](https://www.nature.com/articles/s41597-026-07862-4) (snippet only)
  - nihar787airobotics/squat_dataset_publication (dual-view bodyweight squats) — [GitHub](https://github.com/nihar787airobotics/squat_dataset_publication) (snippet only)

**Camera-only apps (not ground truth)**
- Qwik VBT, Metric VBT and MyLift appear only as test devices in Renner 2024 — [PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0313919)
- MetricVBT in Grossi 2026 — [MDPI](https://www.mdpi.com/2411-5142/11/2/197)
- My Lift in Martínez-Cava 2020 — [PLOS ONE](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0232465)

### Inferences
- The camera-only repos have footage but no device readings, so they cannot be used for rep-by-rep accuracy checks.

### Gaps
- Kaggle, IEEE DataPort, PhysioNet and Harvard Dataverse were not searched site-by-site. General web and Europe PMC full-text searches combining "barbell velocity" or LPT names with zenodo/figshare/osf/mendeley/dataverse/github surfaced only the items above — [Europe PMC search 1](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=%22barbell%20velocity%22%20AND%20(video%20OR%20smartphone%20OR%20camera)%20AND%20(zenodo%20OR%20figshare%20OR%20%22osf.io%22%20OR%20%22data.mendeley%22%20OR%20dataverse)&format=json&pageSize=50&resultType=lite); [Europe PMC search 2](https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=(GymAware%20OR%20Vitruve%20OR%20%22T-Force%22%20OR%20Chronojump%20OR%20%22linear%20position%20transducer%22)%20AND%20(%22pose%20estimation%22%20OR%20%22computer%20vision%22%20OR%20MediaPipe%20OR%20OpenPose)&format=json&pageSize=50&resultType=lite)
- The Europe PMC repository search also returned VBT papers by Jukic et al. (*Sci Rep* 2023, *Physiol Rep* 2024, *Eur J Appl Physiol* 2023, *Sports Med* 2023). They may have device-only velocity deposits without video, but these were not opened or verified.
