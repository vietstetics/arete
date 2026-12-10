// Test fixtures: set records shaped like the camera pages save them (features/velocity/services/record.js plus the
// trackingProfile, measurementQuality and logger labels). Synthetic numbers for tests only, never a baseline.
const DAY = 864e5;
export const T0 = Date.UTC(2026, 0, 5, 9);

/**
 * velocities: m/s per rep. opts: exercise, registryId, quantity, loadKg, session (index), setNumber, maximalIntent,
 * failure (true → confirmed technical), units, quality ('reliable' | 'elevated' | 'rejected'), restSec, calibration.
 */
export function setRecord(velocities, opts = {}) {
  const session = opts.session ?? 0, setNumber = opts.setNumber ?? 1;
  const at = opts.at ?? T0 + session * 3 * DAY + setNumber * 300e3;
  const units = opts.units ?? 'm/s';
  const quality = opts.quality ?? 'reliable';
  const reps = velocities.map((v, i) => ({
    n: i + 1, result: opts.results?.[i] ?? 'counted', velocity: v == null ? 'none' : 'ok',
    mcv: units === 'm/s' ? v : null, rel: v == null ? null : +(v / velocities[0]).toFixed(4), peak: v == null ? null : +(v * 1.6).toFixed(3),
    mpv: v == null ? null : +(v * 1.08).toFixed(3), distance: 0.5, T: v ? 0.5 / v : null, tStart: i * 2, tEnd: i * 2 + (v ? 0.5 / v : 0),
    measurementQuality: { class: opts.repQuality?.[i] ?? quality, reasons: [] },
  }));
  const id = opts.id ?? `set-${opts.registryId ?? 'squat'}-${session}-${setNumber}`;
  return {
    v: 2, id, at, exercise: opts.exercise ?? 'Squat', exerciseId: (opts.exercise ?? 'Squat').toLowerCase(), userId: opts.userId ?? 'lifter@example.test',
    equipmentKey: opts.equipmentKey ?? 'rack-1', sessionId: opts.sessionId ?? `w-${session}`, source: 'plate', tracker: 'plate3d-live',
    metric: 'mean-concentric-velocity', measurementVersion: 'own-concentric-v2', units, loadKg: opts.loadKg ?? 100,
    calibration: opts.calibration ?? { version: 'plate-diameter-v1', diameterM: 0.45, status: 'confirmed', validated: false },
    quality: { accepted: quality !== 'rejected' }, measurementQuality: { class: quality, reasons: [] },
    trackingProfile: { id: opts.registryId ?? 'squat', version: '1.0.0', variant: opts.variant ?? 'barbell', mode: 'equipment', target: opts.point ?? 'plate',
      quantity: opts.quantity ?? 'vertical-bar-velocity', unit: 'm/s', measured: opts.point ?? 'plate', matches: true },
    maximalIntent: opts.maximalIntent ?? true, setNumber, setType: opts.setType ?? 'working',
    failureEndpoint: opts.failure ? { verified: true, type: 'technical', at } : null,
    reportedEffort: opts.reportedEffort ?? null, restSec: opts.restSec ?? 180,
    ...(opts.predictCalibration ? { predictCalibration: opts.predictCalibration } : {}),
    ...(opts.tested1RM ? { tested1RM: { verified: true, loadKg: opts.loadKg ?? 100, at } } : {}),
    synthetic: opts.synthetic ?? false, reps,
  };
}

/** A clean individual load–velocity line v = a + b·L with small alternating residuals. */
export const lvVelocity = (loadKg, { a = 1.6, b = -0.01, noise = 0 } = {}) => +(a + b * loadKg + noise).toFixed(4);
