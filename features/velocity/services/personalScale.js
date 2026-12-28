// Ratios are broad input sanity limits, not fitted velocity corrections.
// Reject an inconsistent profile as a whole. Never clamp its measurements.
const bounds = {
  upperArm:[.11,.25], forearm:[.09,.21], shoulders:[.12,.33],
  torso:[.19,.4], thigh:[.15,.34], shin:[.15,.33],
};
export function usableScan(scan, cm) {
  if (scan?.method !== 'front-t-v1' || scan.heightCm !== cm ||
      !Number.isFinite(cm) || cm < 120 || cm > 230) return false;
  const v=scan.values;
  if (!Object.entries(bounds).every(([k,[lo,hi]])=>Number.isFinite(v?.[k]) && v[k]>=cm*lo && v[k]<=cm*hi)) return false;
  const standing=(v.torso+v.thigh+v.shin)/cm;
  return standing>=.65 && standing<=.89;
}

export function readBodyProfile(storage) {
  try {
    const p=JSON.parse(storage.getItem('jarvis_profile'));
    return {heightCm:p?.heightCm,scan:p?.bodyCalibration};
  } catch { return {}; }
}

// Match the physical length to the unit in the pose engine. A hand-size
// path, plate, hip width or machine linkage needs a different ruler.
export function personalScale(scan, cm, lift, mode) {
  if (!usableScan(scan,cm) || mode==='palm' || mode==='hand') return null;
  // Rebuild L4 and L8 from components so older profiles and edits use
  // the same scale even if the saved summary is absent or out of date.
  const v=scan.values, arm=v.upperArm+v.forearm, leg=v.thigh+v.shin;
  const lengths={
    // Preserve the existing elbow-to-grip definition with half a hand
    // estimated from stature. L3 ends beyond the grip at the fingertips.
    curl:v.forearm+.054*cm, triceps:v.forearm+.054*cm,
    row:arm, press:arm, shoulderPress:arm, pullUpShoulders:arm, dipShoulders:arm,
    lateralRaiseWrist:arm, lateralRaise:v.upperArm, pulldown:v.upperArm, dip:v.upperArm,
    // Wrist separation in shoulder widths, split across both hands.
    fly:v.shoulders/2, legExtension:v.shin, legCurl:v.shin,
    hackSquat:leg, hackSquatShoulders:leg, deadlift:leg,
    pullUp:v.torso, calfRaise:v.torso, backExtension:v.torso, hipThrust:v.torso,
    squat:v.torso+leg, bench:arm
  };
  const length=lengths[lift];
  if (!Number.isFinite(length)) return null;
  return {version:'body-scan-v1',heightCm:cm,reference:lift,lengthM:Math.round(length*1000)/100000,
    measuredAt:scan.at??null,status:'assumed',validated:false,
    note:'Estimated from personal measurements'+(['curl','triceps'].includes(lift)?' and estimated grip length':'')};
}
