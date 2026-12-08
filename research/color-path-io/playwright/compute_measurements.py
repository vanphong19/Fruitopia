import os
import json
import numpy as np
from PIL import Image

ROOT = os.path.join("research", "color-path-io", "screenshots")


def analyze_player_and_world(rel_path):
    p = os.path.join(ROOT, rel_path)
    if not os.path.exists(p):
        return None
    im = np.array(Image.open(p).convert("RGB"))
    h, w, _ = im.shape
    crop = im[370:465, 200:300]
    char_mask = (
        (crop[:, :, 0] > 140)
        & (crop[:, :, 1] > 105)
        & (crop[:, :, 2] < 55)
        & ((crop[:, :, 0].astype(int) - crop[:, :, 2].astype(int)) > 110)
    )
    ys, xs = np.where(char_mask)
    if len(xs):
        cx = round(200 + float(xs.mean()), 1)
        cy = round(370 + float(ys.mean()), 1)
        bw = int(xs.max() - xs.min() + 1)
        bh = int(ys.max() - ys.min() + 1)
    else:
        cx, cy, bw, bh = -1, -1, 0, 0

    terr = (
        (im[:, :, 0] > 225)
        & (im[:, :, 1] > 175)
        & (im[:, :, 1] < 210)
        & (im[:, :, 2] > 40)
        & (im[:, :, 2] < 85)
    )
    terr[360:465, 210:290] = False
    tys, txs = np.where(terr)
    t_bbox = (
        [int(txs.min()), int(tys.min()), int(txs.max()), int(tys.max())]
        if len(txs) > 20
        else None
    )
    return {
        "file": rel_path,
        "canvas": [w, h],
        "char_center": [cx, cy],
        "char_size": [bw, bh],
        "terr_bbox": t_bbox,
    }


def measure_ui(rel_path):
    p = os.path.join(ROOT, rel_path)
    if not os.path.exists(p):
        return None
    im = np.array(Image.open(p).convert("RGB"))
    h, w, _ = im.shape
    # Leaderboard grey bars in top right
    lb = (
        (im[:200, 300:, 0] > 115)
        & (im[:200, 300:, 0] < 175)
        & (im[:200, 300:, 1] > 115)
        & (im[:200, 300:, 1] < 175)
        & (im[:200, 300:, 2] > 105)
        & (im[:200, 300:, 2] < 170)
    )
    lys, lxs = np.where(lb)
    lb_bbox = (
        [int(lxs.min() + 300), int(lys.min()), int(lxs.max() + 300), int(lys.max())]
        if len(lxs)
        else None
    )
    # Floating "YOU" label above character (y: 310..365, x: 200..300)
    lbl_crop = im[310:365, 200:300]
    lbl = (lbl_crop[:, :, 0] > 190) & (lbl_crop[:, :, 1] > 120) & (lbl_crop[:, :, 2] < 60)
    ys, xs = np.where(lbl)
    lbl_bbox = (
        [int(xs.min() + 200), int(ys.min() + 310), int(xs.max() + 200), int(ys.max() + 310)]
        if len(xs)
        else None
    )
    return {"file": rel_path, "leaderboard_bbox": lb_bbox, "you_label_bbox": lbl_bbox}


shots = [
    "03-game-start/01_match_start_350ms.png",
    "03-game-start/02_match_start_1200ms.png",
    "06-territory-capture/01_outside_base_before_turn.png",
    "06-territory-capture/02_turning_east_trail.png",
    "06-territory-capture/03_returning_south_trail.png",
    "06-territory-capture/04_loop1_close_f01.png",
    "06-territory-capture/04_loop1_close_f02.png",
    "06-territory-capture/04_loop1_close_f03.png",
    "04-player-movement/08_kbd_diagonal_se_t1.png",
    "04-player-movement/09_kbd_diagonal_se_t2.png",
]
results = [r for r in (analyze_player_and_world(s) for s in shots) if r]
print(json.dumps(results, indent=2))
print("--- UI ---")
print(json.dumps(measure_ui("03-game-start/02_match_start_1200ms.png"), indent=2))
