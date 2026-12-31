"""Private VBT replay input. First run node scripts/prototype2-reference.mjs.

Requires Python with mediapipe, opencv-python, numpy, and Google's float16 model
https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task
in test-videos/prototype2. Uses the chronological VIDEO API with one athlete.
No rep counts or reference velocities are passed to the pose model.
"""
import argparse
import json
import os
import time
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "test-videos" / "prototype2"
MODEL = BASE / "pose_landmarker_heavy.task"
OUTPUT = BASE / "poses"


def landmarks(groups):
    return [dict(x=round(p.x, 6), y=round(p.y, 6), z=round(p.z, 6),
                 visibility=round(p.visibility, 5)) for p in groups[0]] if groups else []


def extract(task):
    import cv2
    import mediapipe as mp
    code, filename, fps = task
    started = time.monotonic()
    print("Starting", code, flush=True)
    source = (ROOT / filename).resolve()
    if not source.is_relative_to((ROOT / 'VBT speeds').resolve()) or Path(code).name != code:
        raise ValueError("Unexpected source or code")
    cv2.setNumThreads(1)
    cap = cv2.VideoCapture(str(source), cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 2])
    if not cap.isOpened():
        raise ValueError(f"Cannot decode {code}")
    rate = cap.get(cv2.CAP_PROP_FPS)
    frame_count = cap.get(cv2.CAP_PROP_FRAME_COUNT)
    opts = mp.tasks.vision.PoseLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL)),
        running_mode=mp.tasks.vision.RunningMode.VIDEO, num_poses=1)
    frames = []
    due = 0
    decoded = 0
    try:
        with mp.tasks.vision.PoseLandmarker.create_from_options(opts) as model:
            while cap.grab():
                decoded += 1
                t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
                if t + .5 / rate < due:
                    continue
                if frames and round(t * 1000) <= round(frames[-1]["t"] * 1000):
                    continue
                due = max(due + 1 / fps, t + .5 / fps)
                ok, bgr = cap.retrieve()
                if not ok:
                    raise ValueError(f"Cannot read {code} frame {decoded}")
                height, width = bgr.shape[:2]
                scale = min(1, 960 / max(width, height))
                if scale < 1:
                    bgr = cv2.resize(bgr, None, fx=scale, fy=scale, interpolation=cv2.INTER_LINEAR)
                rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
                image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
                res = model.detect_for_video(image, round(t * 1000))
                frames.append(dict(t=round(t, 6), image=landmarks(res.pose_landmarks),
                                   world=landmarks(res.pose_world_landmarks)))
    finally:
        cap.release()
    if len(frames) < 2 or (frame_count > 0 and decoded < frame_count - 1):
        raise ValueError(f"Incomplete {code}: decoded {decoded}/{frame_count}, sampled {len(frames)}")
    record = dict(code=code, model="heavy", mediapipe=mp.__version__, width=width, height=height,
                  fps=fps, sourceFps=rate, decoded=decoded, inferenceSize=[rgb.shape[1], rgb.shape[0]],
                  frames=frames)
    out = OUTPUT / (code + ".json")
    temp = out.with_suffix(".tmp")
    temp.write_text(json.dumps(record, separators=(",", ":"), allow_nan=False), encoding="utf8")
    temp.replace(out)
    print(code, len(frames), "frames", sum(bool(f["image"]) for f in frames), "poses",
          round(time.monotonic() - started, 1), "s", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("codes", nargs="*")
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--fps", type=float, default=15)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    if args.workers < 1 or not 1 <= args.fps <= 120:
        parser.error("Invalid worker count or sample rate")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((BASE / "reference.json").read_text(encoding="utf8"))
    ordered = sorted(manifest["sets"], key=lambda s: (s["point"] != "bar", s["point"]=="unknown"))
    groups = defaultdict(list)
    for s in ordered:
        if args.codes and s["code"] not in args.codes:
            continue
        out = OUTPUT / (s["code"] + ".json")
        if out.exists() and not args.force:
            continue
        groups[s["exercise"]].append((s["code"], s["file"], args.fps))
    tasks = [g[i] for i in range(len(ordered)) for g in groups.values() if i < len(g)]
    print(len(tasks), "recordings to process", flush=True)
    os.environ["OPENBLAS_NUM_THREADS"] = "1"
    errors = []
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        pending = [(t[0], pool.submit(extract,t)) for t in tasks]
        for code, future in pending:
            try:
                future.result()
            except Exception as error:
                print(code, repr(error), flush=True)
                errors.append(code)
    if errors:
        raise SystemExit(f"Failed: {errors}")


if __name__ == "__main__":
    main()
