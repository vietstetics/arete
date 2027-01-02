// The 0.5× (ultra-wide) lens lets people film from closer in a crowded gym, at some cost in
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
const REAR = /\b(back|rear|environment)\b/i;
const isUltra = label => !!label && !/\b(dual|triple|quad)\b/i.test(label) &&
  (/ultra[\s-]?wide/i.test(label) || /\b0[.,]5(?!\d)\s*[x×]?/i.test(label));
const sideOf = label => FRONT.test(label) ? 'user' : REAR.test(label) ? 'environment' : null;

/** A dedicated lens, if exposed on the requested side after permission. */
export function findUltraWide(devices = [], facing = 'environment') {
  return devices.find(d => d?.kind === 'videoinput' && d.deviceId && isUltra(d.label) &&
    (sideOf(d.label) || 'environment') === facing) || null;
}

export function lensConstraints(lens, ultra, base = {}, facing = 'environment') {
  return lens === '0.5x' && ultra?.deviceId ? { ...base, deviceId: { exact: ultra.deviceId } } : { ...base, facingMode: facing };
}

function canZoomOut(track) {
  try {
    const z = track?.getCapabilities?.()?.zoom;
    return z?.min <= 0.5 && z.max >= 0.5 && typeof track.applyConstraints === 'function';
  } catch { return false; }
}

// Advanced constraints may succeed without changing the camera. Always
// read the result before applying wide-angle geometry to a measurement.
export async function zoomOut(track) {
  if (!canZoomOut(track)) return false;
  try {
    await track.applyConstraints({ advanced: [{ zoom: 0.5 }] });
    return Math.abs(track.getSettings().zoom - 0.5) < 0.01;
  } catch { return false; }
}

async function cameras(media) {
  try { return await media.enumerateDevices(); } catch { return []; }
}

export async function ultraWideAvailable(track, facing = 'environment', media = navigator.mediaDevices) {
  return canZoomOut(track) || !!findUltraWide(await cameras(media), facing);
}

// Open at most one stream at a time. On first use the camera list may
// contain blank labels until the default stream has been granted.
export async function openLensCamera({ facing = 'environment', lens = '1x', base = {},
  media = navigator.mediaDevices, active = () => true } = {}) {
  let stream;
  const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const check = () => { if (!active()) throw new DOMException('Camera request cancelled', 'AbortError'); };
  const open = async device => {
    stop();
    check();
    const video = device ? { ...base, deviceId: { exact: device.deviceId } } : lensConstraints('1x', null, base, facing);
    stream = await media.getUserMedia({ audio: false, video });
    check();
    const track = stream.getVideoTracks()[0];
    if (!track) throw Error('No video track');
    return track;
  };
  const side = track => track.getSettings?.().facingMode || sideOf(track.label);
  const result = (track, actual, available) => {
    check();
    return { stream, track, facing: side(track) || facing, lens: actual, available };
  };
  let tried;
  async function dedicated(device, selectedLens = '0.5x') {
    tried = device.deviceId;
    try {
      const track = await open(device);
      const id = track.getSettings?.().deviceId;
      if ((!id || id === tried) && (!side(track) || side(track) === facing)) return result(track, selectedLens, true);
    } catch (err) {
      if (err.name === 'NotAllowedError' || !active()) throw err;
    }
    stop();
    return null;
  }
  try {
    const wide = lens === '0.5x';
    const known = wide && findUltraWide(await cameras(media), facing);
    if (known) {
      const selected = await dedicated(known);
      if (selected) return selected;
    }
    let track = await open(null);
    const actualSide = side(track) || facing;
    const devices = await cameras(media);
    const ultra = findUltraWide(devices, actualSide);
    check();
    const isDedicatedWide = () => isUltra(track.label) || (ultra && track.getSettings?.().deviceId === ultra.deviceId);
    if (!wide && actualSide === facing && isDedicatedWide()) {
      // Some phones remember the last physical lens as the default.
      const main = devices.find(d => d.kind === 'videoinput' && d.deviceId && sideOf(d.label) === facing &&
        !isUltra(d.label) && !/\b(telephoto|dual|triple|quad|macro|depth)\b/i.test(d.label));
      if (main) {
        const selected = await dedicated(main, '1x');
        if (selected) return selected;
        track = await open(null);
      }
    }
    if (isDedicatedWide()) {
      return result(track, '0.5x', true);
    }
    if (!wide && track.getSettings?.().zoom < 1) {
      await track.applyConstraints({ advanced: [{ zoom: 1 }] });
      if (track.getSettings().zoom === 0.5) return result(track, '0.5x', false);
      if (track.getSettings().zoom !== 1) throw Error('Camera could not return to 1×');
    }
    if (!wide || actualSide !== facing) return result(track, '1x', !!ultra || canZoomOut(track));
    if (ultra && ultra.deviceId !== tried) {
      const selected = await dedicated(ultra);
      if (selected) return selected;
      track = await open(null);
    }
    if (canZoomOut(track)) {
      if (await zoomOut(track)) return result(track, '0.5x', true);
      // A clamped zoom is neither 0.5× nor 1×. Reopen at the default.
      if (track.getSettings?.().zoom !== 1) {
        track = await open(null);
        const zoom = track.getSettings?.().zoom;
        if (zoom === 0.5) return result(track, '0.5x', true);
        if (zoom != null && zoom < 1) throw Error('Camera did not restore the standard zoom');
      }
    }
    return result(track, '1x', false);
  } catch (err) { stop(); throw err; }
}

const keyFor = facing => facing === 'user' ? LENS_KEY + '.front' : LENS_KEY;
export function savedLens(storage, facing) { try { return storage.getItem(keyFor(facing)) === '0.5x' ? '0.5x' : '1x'; } catch { return '1x'; } }
export function saveLens(storage, lens, facing) { try { storage.setItem(keyFor(facing), lens); } catch {} }
