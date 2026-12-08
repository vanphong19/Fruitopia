"""
Utility script to inspect recorded gameplay videos, extract keyframes,
and compute pixel-level visual/motion measurements from captured PNG screenshots.
Strictly operates on captured screenshots and video files (no game code inspection).
"""
import sys
import os
import json
import cv2
import numpy as np
from PIL import Image


def video_info(video_path):
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return {"error": f"Cannot open {video_path}"}
    fps = cap.get(cv2.CAP_PROP_FPS)
    frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    # WebM sometimes reports frame_count <= 0; count manually if needed
    if frames <= 0:
        count = 0
        while True:
            ret, _ = cap.read()
            if not ret:
                break
            count += 1
        frames = count
    duration = frames / fps if fps > 0 else 0
    cap.release()
    return {
        "path": video_path,
        "width": w,
        "height": h,
        "fps": round(fps, 2),
        "frames": frames,
        "duration_sec": round(duration, 2),
        "size_bytes": os.path.getsize(video_path),
    }


def extract_frame(video_path, sec, out_path):
    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        raise RuntimeError(f"Cannot open {video_path}")
    cap.set(cv2.CAP_PROP_POS_MSEC, sec * 1000.0)
    ret, frame = cap.read()
    cap.release()
    if not ret:
        raise RuntimeError(f"Could not read frame at {sec}s from {video_path}")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    cv2.imwrite(out_path, frame)
    return {"saved": out_path, "sec": sec, "shape": list(frame.shape)}


def dominant_colors(img_path, k=10):
    img = Image.open(img_path).convert("RGB")
    arr = np.array(img.resize((320, 180))).reshape(-1, 3).astype(np.float32)
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0)
    _, labels, centers = cv2.kmeans(arr, k, None, criteria, 5, cv2.KMEANS_PP_CENTERS)
    counts = np.bincount(labels.flatten())
    order = np.argsort(-counts)
    total = counts.sum()
    result = []
    for idx in order:
        r, g, b = [int(round(v)) for v in centers[idx]]
        result.append({
            "hex": f"#{r:02X}{g:02X}{b:02X}",
            "rgb": [r, g, b],
            "pct": round(float(counts[idx]) * 100.0 / total, 2),
        })
    return {"image": img_path, "size": list(img.size), "colors": result}


def sample_rect_stats(img_path, x, y, w, h):
    img = np.array(Image.open(img_path).convert("RGB"))
    crop = img[y:y+h, x:x+w]
    mean = crop.mean(axis=(0, 1))
    med = np.median(crop, axis=(0, 1))
    r, g, b = [int(round(v)) for v in med]
    return {
        "rect": [x, y, w, h],
        "mean_rgb": [round(float(v), 1) for v in mean],
        "median_hex": f"#{r:02X}{g:02X}{b:02X}",
    }


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "video_info":
        print(json.dumps([video_info(p) for p in sys.argv[2:]], indent=2))
    elif cmd == "extract":
        print(json.dumps(extract_frame(sys.argv[2], float(sys.argv[3]), sys.argv[4]), indent=2))
    elif cmd == "colors":
        print(json.dumps(dominant_colors(sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 10), indent=2))
    elif cmd == "sample":
        print(json.dumps(sample_rect_stats(sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), int(sys.argv[6])), indent=2))
