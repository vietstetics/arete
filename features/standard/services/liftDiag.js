// Diagnostics for a lift session (developers only: the camera page with ?diag=1). Records, frame by frame
// and side by side, what the tracker read and whether it could be used, the filtered path the speed comes
// from, how squarely the phone saw the movement, the rep counter's phase, the standard (the rep's range of
// motion) and the scale, plus every rep event; then exports it all as JSON to check a set by hand.
// Each side's rep lifecycle too (repEngine.js createLifecycle): its state (ready, concentric, complete, hold,
// eccentric), the concentric's cycle number, armed or locked, the line it rearms at, and every change of state
// with its time and reason, so a rep counted twice (or not at all) can be traced to the frame that did it.
// It only reads the session: nothing here changes what is counted or measured.
//
//   const diag = createLiftDiag({ lift: 'curl' });
//   const out = session.push(t, poses, worlds, vw, vh, hands); diag.record(t, out, { bodies: poses.length });
//   diag.export({ reps, lifecycle: session.diagnostics() })
//     → { version, lift, frames: [...], events: [...], transitions: [...], reps, lifecycle }

const r = (v, k) => (Number.isFinite(v) ? Math.round(v * 10 ** k) / 10 ** k : null);
const repOf = (x) => x && { n: x.n, id: x.id ?? null, cycle: x.cycle ?? null, cycles: x.cycles ?? null, side: x.side ?? null, result: x.result, bottom: r(x.bottom, 2), top: r(x.top, 2), startT: r(x.startT, 3), liftT: r(x.liftT, 3), topT: r(x.topT, 3), isStandard: !!x.isStandard, shortStart: !!x.shortStart, shortFinish: !!x.shortFinish };

/** Why a side's reading wasn't used this frame, in words (null: it was). */
export function whyNot(m, warm) {
  if (m && m.ok) return null;
  if (warm) return 'deciding how to read this lift';
  if (!m) return 'no reading';
  if (m.blocked) return 'someone in front of the lifter';
  if (!m.f) return 'lifter not found';
  return 'joints not clear enough';
}

export function createLiftDiag({ lift = null, maxSecs = 300 } = {}) {
  let frames = [], events = [], transitions = [], last = {};
  return {
    /** One frame: the time, what session.push returned (its chans and events), and anything else to keep. */
    record(t, out, extra = {}) {
      frames.push({
        t: r(t, 3), ...extra,
        sides: (out.chans || []).map((c) => {
          const m = c.m || null, ph = c.rc && c.rc.phase;
          return {
            side: c.side ?? null, ok: !!(m && m.ok), why: whyNot(m, !!c.warm), value: r(m && m.value, 2), path: r(m && m.path, 4),
            view: r(m && m.view, 2), mode: (c.tr && c.tr.mode) ?? null, unit: r(c.tr && c.tr.unit, 4),
            phase: ph ? {
              dir: ph.dir, peak: r(ph.peak, 2), trough: r(ph.trough, 2), startSeen: ph.startSeen, H: r(ph.H, 2),
              state: ph.state ?? null, cycle: ph.cycle ?? null, armed: ph.armed ?? null, locked: ph.locked ?? null,
              emitted: ph.emitted ?? null, rearmAt: r(ph.rearmAt, 2),
            } : null,
            standard: c.rc && c.rc.standard ? { start: r(c.rc.standard.start, 2), finish: r(c.rc.standard.finish, 2), tol: r(c.rc.standard.tol, 2) } : null,
          };
        }),
      });
      // A side's lifecycle moved on: when, from what to what, and why (the counter's last reason).
      for (const c of out.chans || []) {
        const ph = c.rc && c.rc.phase, key = c.side ?? '-';
        if (!ph || !ph.state || last[key] === ph.state) continue;
        transitions.push({ t: r(t, 3), side: c.side ?? null, from: last[key] ?? null, to: ph.state, cycle: ph.cycle ?? null, why: ph.why || null });
        last[key] = ph.state;
      }
      for (const ev of out.events || []) events.push({ t: r(t, 3), type: ev.type, ...(ev.why ? { why: ev.why } : {}), ...(ev.rep ? { rep: repOf(ev.rep) } : {}) });
      while (frames.length > 1 && t - frames[0].t > maxSecs) frames.shift();
      while (transitions.length > 1 && t - transitions[0].t > maxSecs) transitions.shift();
    },
    get frames() { return frames.length; },
    /** The lifecycle changes recorded so far (newest last). */
    get transitions() { return transitions.slice(); },
    reset() { frames = []; events = []; transitions = []; last = {}; },
    /** Everything recorded, with anything the page adds (the reps' speeds, the phone, the set's settings). */
    export(extra = {}) { return { version: 2, lift, at: Date.now(), ...extra, frames, events, transitions }; },
  };
}
export { repOf as diagRep };
