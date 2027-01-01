/* ============================================================================
 *  Arete service worker — makes the app installable and usable offline.
 *  - HTML: network-first (always fresh when online, cached copy offline)
 *  - Assets (css/js): network-first, cached copy offline (never old scripts with a new page)
 *  - Never touches /api/ or cross-origin requests (Open Food Facts, fonts…)
 *  Bump VERSION to invalidate old caches on deploy.
 * ==========================================================================*/
const VERSION = 'arete-v137';

const CORE = [
  'js/updates.js', 'css/updates.css',
  'css/form.css', 'features/form/catalog.js', 'features/form/guide.js', 'features/form/motion.js', 'features/form/live.js',
  'index.html', 'workouts.html', 'nutrition.html', 'recovery.html', 'demo.html', 'js/demo.js',
  'steps.html', 'habits.html', 'exercises.html',
  'connections.html', 'connected-health.html', 'analytics.html', 'consistency.html',
  'finance.html', 'goals.html', 'settings.html', 'login.html', 'onboarding.html', 'programs.html', 'tasks.html',
  'features/nutrition/onboarding.js', 'features/nutrition/services/mealPlan.js',
  'features/velocity/services/bodyCalibration.js', 'features/velocity/services/personalScale.js', 'features/velocity/bodyScan.js',
  'css/theme.css', 'css/touch.css', 'css/training.css', 'css/motion.css', 'js/motion.js', 'brand-logo.png', 'brand-logo-light.png', 'brand-mark.png', 'icon-fat.png', 'favicon-32.png', 'brand-mark-base.png', 'brand-mark-line.png', 'js/splash.js',
  'js/auth.js', 'js/setSync.js', 'js/authguard.js', 'js/fitness.js', 'js/habits.js',
  'js/mobilenav.js', 'js/workoutcard.js', 'js/focuslock.js', 'js/feel.js', 'css/train.css', 'arete-logo.png', 'js/consistency.js', 'js/wearables.js', 'js/energy.js',
  'features/training/index.js', 'features/training/services/schedule.js',
  'features/training/services/consistency.js', 'features/training/services/analytics.js', 'features/training/repositories/planStore.js',
  'features/training/data/starters.js', 'features/training/ui/planWizard.js', 'features/training/ui/planHome.js',
  'features/steps/stepsApp.js', 'features/steps/util/date.js', 'features/steps/native/stepCounterPlugin.js',
  'features/steps/repositories/stepRepository.js', 'features/steps/services/stepTrackingService.js',
  'features/steps/services/stepSyncService.js', 'features/steps/services/stepStats.js',
  'features/steps/components/stepStyles.js', 'features/steps/components/stepProgress.js',
  'features/steps/components/stepHistoryChart.js', 'features/steps/components/stepPermissionCard.js',
  'features/health/native/healthPlugin.js', 'features/health/repositories/healthRepository.js',
  'features/health/providers/nativeAdapter.js', 'features/health/providers/appleHealthAdapter.js',
  'features/health/providers/healthConnectAdapter.js', 'features/health/providers/cloudAdapters.js',
  'features/health/services/healthDataService.js', 'features/health/services/healthDeduplication.js',
  'features/health/services/healthSourcePreferences.js', 'features/health/services/healthSyncService.js',
  'features/health/ui/connectedHealth.js', 'features/health/ui/healthPermissionDialog.js',
  'features/health/ui/healthSourceSettings.js', 'js/zxing.min.js',
  'features/muscles/index.js', 'features/muscles/data/muscleActions.js',
  'features/muscles/services/parse.js', 'features/muscles/repositories/exerciseLinks.js',
  'features/exercises/index.js', 'features/exercises/data/catalogue.js',
  'features/exercises/services/catalogue.js', 'features/exercises/services/overlap.js',
  'features/exercises/services/coverage.js', 'features/exercises/ui/overlapPanel.js',
  'css/machines.css',
  'features/machines/index.js', 'features/machines/data/machines.js', 'features/machines/data/exercises.js',
  'features/machines/services/source.js', 'features/machines/services/actions.js', 'features/machines/services/muscles.js',
  'features/machines/services/profile.js', 'features/machines/services/match.js', 'features/machines/services/db.js',
  'features/machines/ui/machineUI.js',
  'manifest.webmanifest',
  'icon-180.png', 'icon-192.png', 'icon-512.png',
  'velocity.html', 'css/velocity.css', 'features/velocity/dashboard.js', 'features/velocity/services/analytics.js', 'curl-lab.html', 'velocity-lab.html', 'isometric.html', 'vbt-dashboard.html', 'machine-cam.html', 'calibrate.html', 'body-sandbox.html',
  'features/velocity/services/vision/patchTracker.js', 'features/velocity/services/machineSet.js',
  'features/velocity/data/vbtExercises.js', 'features/velocity/services/vbtProgress.js',
  'features/velocity/services/vbtJoin.js', 'features/velocity/services/bodyMotion.js', 'features/velocity/data/vbtMachines.js', 'features/velocity/services/clipVault.js', 'features/velocity/services/vbtSync.js', 'features/velocity/services/calibration.js', 'features/velocity/services/calibrationRaw.js',
  'features/standard/services/repEngine.js', 'features/standard/services/poseOverlay.js', 'features/standard/services/velocity.js',
  'features/standard/services/liftFeatures.js', 'features/standard/services/liftTrackers.js', 'features/standard/services/liftDemo.js',
  'features/standard/services/liftSession.js', 'features/standard/services/lifterGuard.js', 'features/standard/services/cameraView.js', 'features/standard/services/pressGeometry.js',
  'features/velocity/index.js', 'features/velocity/services/record.js',
  'features/velocity/services/workout.js', 'features/velocity/services/sources.js',
  'velocity-live.html', 'css/velocity-live.css',
  'features/velocity/prototype2/camera.js', 'features/velocity/prototype2/profiles.js',
  'features/velocity/prototype2/tracker.js', 'features/velocity/prototype2/cycles.js',
  'features/velocity/prototype2/load.js', 'features/velocity/prototype2/overlay.js',
  'features/velocity/prototype2/record.js',
  'features/velocity/services/pipeline.js', 'features/velocity/services/timing.js',
  'features/velocity/services/smooth.js', 'features/velocity/services/metrics.js',
  'features/velocity/services/weight.js', 'features/velocity/services/compare.js',
  'features/velocity/services/bar3d.js', 'features/velocity/demo/synth.js',
  'features/velocity/services/live/plateSession.js', 'features/velocity/services/live/frameGrabber.js',
  'features/velocity/services/live/motion.js', 'features/velocity/services/sbd.js', 'features/velocity/services/vision/marker.js',
  'features/velocity/services/pecDeck.js',
  'features/velocity/services/pushdown.js',
  'features/velocity/services/tbar.js',
  'features/velocity/services/machineStack.js',
  'features/velocity/services/live/frameClock.js', 'features/velocity/services/live/playVideo.js', 'features/velocity/services/live/lens.js',
  'features/isometric/services/isometric.js', 'features/isometric/services/handoff.js',
  'features/isometric/services/figure.js', 'features/isometric/data/actions.js',
  'features/velocity/services/vision/image.js', 'features/velocity/services/vision/geometry.js',
  'features/velocity/services/vision/ellipse.js', 'features/velocity/services/vision/plate.js',
  'features/velocity/services/vision/camera.js', 'features/velocity/services/vision/circle3d.js',
  'features/velocity/services/vision/plate3d.js',
  'css/velocity-coach.css', 'features/velocity/services/coachMetrics.js',
  'features/velocity/services/predictions.js', 'features/velocity/services/readiness.js', 'features/velocity/services/setChain.js',
  // ARETE Predict (features/predict) and the shared modules it imports
  'features/predict/services/eligibility.js', 'features/predict/services/engine.js', 'features/predict/services/fatigue.js',
  'features/predict/services/history.js', 'features/predict/services/measurement.js', 'features/predict/services/personalModels.js', 'features/predict/services/personalEffort.js',
  'features/predict/services/progression.js', 'features/predict/services/readiness.js', 'features/predict/services/repetitions.js',
  'features/predict/services/rpe.js', 'features/predict/services/stats.js', 'features/predict/services/store.js', 'features/predict/services/strength.js',
  'features/predict/services/support.js', 'features/predict/services/uncertainty.js', 'features/predict/services/validation.js',
  'features/predict/data/calibration.js', 'features/predict/data/evidence.js', 'features/predict/data/models.js', 'features/predict/data/rpeScale.js',
  'features/predict/ui/dashboard.js', 'css/predict.css', 'features/velocity/data/trackingRegistry.js', 'features/velocity/services/trackingProfile.js',
  'features/velocity/services/measurementQuality.js', 'features/validation/stats.js', 'features/validation/protocol.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION).then((cache) =>
      // add files one-by-one so a single 404 can't block install
      Promise.allSettled(CORE.map((u) => cache.add(u)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;      // OFF, fonts, etc.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__dev/')) return;

  const isHTML = req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname === '/';
  if (isHTML) {
    // network-first: fresh pages online, cached pages offline
    e.respondWith(
      fetch(req).then(async (res) => {
        if (res.ok && new URL(res.url).pathname === url.pathname) {
          try { await (await caches.open(VERSION)).put(req, res.clone()); } catch (_) {}
        }
        if (res.status >= 500) return await caches.match(req) || res;
        return res;
      }).catch(async () => {
        const hit = await caches.match(req, { ignoreSearch:true });
        if (hit) return hit;
        if (req.mode === 'navigate') return await caches.match('index.html') || Response.error();
        return Response.error();
      })
    );
    return;
  }

  // assets: network-first too, the cache only when offline. Serving cached scripts first meant the first
  // open after a deploy mixed a new page with old scripts, and a page importing something new broke.
  // On a very slow network (a gym's), the cached copy is used after 3 s so pages still open.
  const net = fetch(req).then((res) => {
    if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {}); }
    return res;
  });
  e.respondWith(
    caches.match(req).then((hit) => hit
      ? Promise.race([net.catch(() => hit), new Promise((r) => setTimeout(() => r(hit), 3000))])
      : net.catch(() => Response.error()))
  );
});
