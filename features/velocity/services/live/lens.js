// The 0.5× (ultra-wide) back lens: lets people film from closer in a crowded gym, at some cost in
// accuracy (the plate is smaller in the picture and the edges bend more). Offered as an option, never the
// default; every set records which lens filmed it, and sets are only compared with sets from the same lens.
//
// Phones expose the ultra-wide either as its own camera (iPhone: "Back Ultra Wide Camera") or as zoom
// below 1 on the main camera (some Android phones). Labels are only readable after camera permission.

import { DEFAULT_HFOV_DEG } from './plateSession.js';

export const LENS_KEY = 'arete.lens';
export const LENSES = ['1x', '0.5x'];
/** A set filmed before lenses were recorded was on 1×. */
export const lensOf = (record) => record?.lens === '0.5x' ? '0.5x' : '1x';

/**
 * Field of view across the long side for the 0.5× lens: half the main lens's focal length, so
 * tan(fov/2) doubles (63° → about 102°). The 3D fit still corrects the focal length by up to ±20%.
 */
export const ULTRA_HFOV_DEG = Math.round((2 * Math.atan(2 * Math.tan((DEFAULT_HFOV_DEG * Math.PI) / 360)) * 180) / Math.PI);
export const hfovFor = (lens) => lens === '0.5x' ? ULTRA_HFOV_DEG : DEFAULT_HFOV_DEG;

const FRONT = /\b(front|user|facetime|selfie)\b/i;
/** The phone's ultra-wide back camera among enumerateDevices() results, or null. */
export function findUltraWide(devices = []) {
  const cams = devices.filter((d) => d && d.kind === 'videoinput' && d.label && !FRONT.test(d.label));
  return cams.find((d) => /ultra[\s-]?wide/i.test(d.label) && !/\b(dual|triple)\b/i.test(d.label))
    || cams.find((d) => /\b0[.,]5\s*[x×]?\b/i.test(d.label))
    || null;
}

/** getUserMedia video constraints for a lens on the back camera. */
export function lensConstraints(lens, ultra, base = {}) {
  return lens === '0.5x' && ultra?.deviceId ? { ...base, deviceId: { exact: ultra.deviceId } } : { ...base, facingMode: 'environment' };
}

/** Zoom below 1 on a camera that offers it (the other way phones reach the ultra-wide). True when applied. */
export async function zoomOut(track) {
  const z = track?.getCapabilities?.().zoom;
  if (!z || !(z.min < 1)) return false;
  try { await track.applyConstraints({ advanced: [{ zoom: Math.max(z.min, 0.5) }] }); return true; } catch { return false; }
}

/** Whether this phone has a 0.5× lens the page can use: its own camera, or zoom below 1 on this track. */
export async function ultraWideAvailable(track) {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    if (findUltraWide(devices)) return true;
  } catch {}
  const z = track?.getCapabilities?.().zoom;
  return !!(z && z.min < 1);
}

export function savedLens(storage) { try { return storage.getItem(LENS_KEY) === '0.5x' ? '0.5x' : '1x'; } catch { return '1x'; } }
export function saveLens(storage, lens) { try { storage.setItem(LENS_KEY, lens); } catch {} }
