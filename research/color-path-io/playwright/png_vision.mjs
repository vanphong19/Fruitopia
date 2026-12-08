import zlib from 'zlib';

/**
 * Minimal pure-Node PNG decoder (8-bit RGB/RGBA, non-interlaced) for inspecting
 * Playwright screenshot buffers purely visually without touching any game internals.
 */
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error('Not a PNG');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format bitDepth=${bitDepth} colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const pixels = new Uint8Array(width * height * bpp);

  function paeth(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  }

  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const rowStart = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[src++];
      const a = x >= bpp ? pixels[rowStart + x - bpp] : 0;
      const b = y > 0 ? pixels[prevRow + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[prevRow + x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paeth(a, b, c)) & 0xff;
      pixels[rowStart + x] = recon;
    }
  }
  return { width, height, bpp, pixels };
}

export function getPixel(img, x, y) {
  const i = (y * img.width + x) * img.bpp;
  return [img.pixels[i], img.pixels[i + 1], img.pixels[i + 2]];
}

/**
 * Classify visual screen state & locate territories/arrows purely from rendered RGB pixels.
 */
export function analyzeFrame(pngBuf) {
  const img = decodePng(pngBuf);
  const { width: w, height: h } = img;

  let creamCount = 0;
  let menuBgCount = 0;
  let darkCount = 0;
  let yellowTerrCount = 0;
  let yellowTrailCount = 0;
  let greenTerrCount = 0;
  let redTerrCount = 0;
  let purpleTerrCount = 0;
  let cyanCount = 0;
  let sampled = 0;

  let yellowTerrSumX = 0;
  let yellowTerrSumY = 0;

  // Enemy territory/character centroids in arena (excluding top-right leaderboard x > 0.62w, y < 0.22h)
  const enemyClusters = {
    red: { n: 0, sx: 0, sy: 0 },
    green: { n: 0, sx: 0, sy: 0 },
    purple: { n: 0, sx: 0, sy: 0 },
    cyan: { n: 0, sx: 0, sy: 0 },
  };

  // Sample every 4th pixel for speed (<5ms!)
  const step = 4;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const [r, g, b] = getPixel(img, x, y);
      sampled++;

      const inHud = x > w * 0.62 && y < h * 0.22;
      if (r < 35 && g < 35 && b < 35) darkCount++;

      // Arena bare floor: #FFFFED (255, 255, 237)
      if (r > 240 && g > 240 && b > 220 && b < 248) creamCount++;
      // Main menu background: #FFEAA6 (255, 234, 166)
      if (r > 240 && g > 218 && g < 245 && b > 145 && b < 185) menuBgCount++;

      if (inHud) continue;

      // Yellow owned territory: #F5C23F approx (R:230-255, G:175-210, B:40-85)
      if (r > 220 && g > 165 && g < 212 && b > 30 && b < 90) {
        yellowTerrCount++;
        yellowTerrSumX += x;
        yellowTerrSumY += y;
      }
      // Yellow trail: lighter #FFD16B approx (R:240-255, G:195-225, B:85-135)
      else if (r > 235 && g > 195 && g < 228 && b > 85 && b < 140) {
        yellowTrailCount++;
      }
      // Red opponent/territory/arrow: high R, low G/B
      else if (r > 195 && g < 90 && b < 95) {
        redTerrCount++;
        enemyClusters.red.n++;
        enemyClusters.red.sx += x;
        enemyClusters.red.sy += y;
      }
      // Green opponent/territory/arrow
      else if (g > 180 && r < 120 && b < 110) {
        greenTerrCount++;
        enemyClusters.green.n++;
        enemyClusters.green.sx += x;
        enemyClusters.green.sy += y;
      }
      // Purple opponent/territory/arrow
      else if (r > 130 && b > 180 && g < 110) {
        purpleTerrCount++;
        enemyClusters.purple.n++;
        enemyClusters.purple.sx += x;
        enemyClusters.purple.sy += y;
      }
      // Cyan (either outer void or Charles's territory)
      else if (g > 195 && b > 210 && r < 95) {
        cyanCount++;
        enemyClusters.cyan.n++;
        enemyClusters.cyan.sx += x;
        enemyClusters.cyan.sy += y;
      }
    }
  }

  // Check RETRY red button region (rx: 0.35..0.65, ry: 0.64..0.72)
  let retryRedBtn = 0;
  let retryTotal = 0;
  for (let y = Math.floor(h * 0.65); y < Math.floor(h * 0.71); y += 3) {
    for (let x = Math.floor(w * 0.36); x < Math.floor(w * 0.64); x += 3) {
      const [r, g, b] = getPixel(img, x, y);
      retryTotal++;
      if (r > 190 && g < 60 && b < 60) retryRedBtn++;
    }
  }

  // Check START green button region (rx: 0.35..0.65, ry: 0.68..0.75)
  let startGreenBtn = 0;
  let startTotal = 0;
  for (let y = Math.floor(h * 0.68); y < Math.floor(h * 0.75); y += 3) {
    for (let x = Math.floor(w * 0.36); x < Math.floor(w * 0.64); x += 3) {
      const [r, g, b] = getPixel(img, x, y);
      startTotal++;
      if (g > 180 && r < 130 && b < 100) startGreenBtn++;
    }
  }

  // Check dimmed Game Over background (greyish dimmed cream: R~115-145, G~115-145, B~105-135)
  let dimmedCount = 0;
  for (let y = Math.floor(h * 0.78); y < Math.floor(h * 0.92); y += 4) {
    for (let x = Math.floor(w * 0.15); x < Math.floor(w * 0.85); x += 4) {
      const [r, g, b] = getPixel(img, x, y);
      if (r > 95 && r < 155 && g > 95 && g < 155 && b > 85 && b < 145) dimmedCount++;
    }
  }

  // Check top-right leaderboard grey bar presence (rx: 0.65..0.98, ry: 0.01..0.18)
  // Leaderboard bars are muted grey/teal-grey (low saturation or medium brightness)
  let hudBarPx = 0;
  let hudTotal = 0;
  for (let y = Math.floor(h * 0.01); y < Math.floor(h * 0.18); y += 3) {
    for (let x = Math.floor(w * 0.65); x < Math.floor(w * 0.98); x += 3) {
      const [r, g, b] = getPixel(img, x, y);
      hudTotal++;
      // Grey bar over cream (~145,145,140) or over cyan (~45,120,130) or over yellow (~140,120,60)
      const isGreyOverCream = r > 115 && r < 175 && g > 115 && g < 175 && b > 105 && b < 170 && Math.abs(r - g) < 25;
      const isGreyOverCyan = r > 20 && r < 115 && g > 85 && g < 175 && b > 95 && b < 185;
      const isGreyOverYellow = r > 105 && r < 185 && g > 85 && g < 160 && b > 25 && b < 100;
      if (isGreyOverCream || isGreyOverCyan || isGreyOverYellow) hudBarPx++;
    }
  }
  const hudBarRatio = hudBarPx / Math.max(1, hudTotal);

  // Measure yellow character centroid around screen center (rx: 0.43..0.57, ry: 0.43..0.54)
  // Character is vivid shaded yellow/gold with distinct saturation vs cream/white floor
  let playerX = null;
  let playerY = null;
  let pSumX = 0;
  let pSumY = 0;
  let pN = 0;
  for (let y = Math.floor(h * 0.43); y < Math.floor(h * 0.54); y += 2) {
    for (let x = Math.floor(w * 0.43); x < Math.floor(w * 0.57); x += 2) {
      const [r, g, b] = getPixel(img, x, y);
      if (r > 180 && g > 135 && b < 80 && r - b > 120) {
        pSumX += x;
        pSumY += y;
        pN++;
      }
    }
  }
  if (pN > 20) {
    playerX = Math.round(pSumX / pN);
    playerY = Math.round(pSumY / pN);
  }

  // Check leaderboard presence in top-right
  const retryRatio = retryRedBtn / Math.max(1, retryTotal);
  const startRatio = startGreenBtn / Math.max(1, startTotal);
  const menuBgRatio = menuBgCount / sampled;
  const creamRatio = creamCount / sampled;
  const darkRatio = darkCount / sampled;
  const cyanRatio = cyanCount / sampled;

  const areaScale = (w * h) / (498 * 855);
  const minPlayerPx = Math.max(14, Math.round(75 * areaScale));
  const minTerrSkipHud = Math.max(250, Math.round(1500 * areaScale));

  let state = 'unknown';
  if (darkRatio > 0.65) {
    state = 'loading_or_ad';
  } else if (menuBgRatio > 0.55 && startRatio > 0.3) {
    state = 'main_menu';
  } else if (retryRatio > 0.35 && dimmedCount > Math.max(10, Math.round(25 * areaScale))) {
    state = 'game_over_lose';
  } else if (
    pN >= minPlayerPx &&
    (hudBarRatio > 0.12 || yellowTerrCount > minTerrSkipHud) &&
    (creamRatio > 0.03 || cyanRatio > 0.03 || yellowTerrCount > Math.max(10, Math.round(30 * areaScale)))
  ) {
    state = 'in_game';
  } else if (startRatio > 0.3 && dimmedCount > Math.max(15, Math.round(50 * areaScale))) {
    state = 'game_over_win_or_menu';
  } else {
    state = 'ad_or_transition';
  }

  return {
    width: w,
    height: h,
    state,
    ratios: {
      cream: +(creamRatio * 100).toFixed(1),
      menuBg: +(menuBgRatio * 100).toFixed(1),
      dark: +(darkRatio * 100).toFixed(1),
      cyan: +(cyanRatio * 100).toFixed(1),
      retryBtn: +(retryRatio * 100).toFixed(1),
      startBtn: +(startRatio * 100).toFixed(1),
      hudBar: +(hudBarRatio * 100).toFixed(1),
    },
    counts: {
      yellowTerr: yellowTerrCount,
      yellowTrail: yellowTrailCount,
      red: redTerrCount,
      green: greenTerrCount,
      purple: purpleTerrCount,
      cyan: cyanCount,
    },
    yellowTerrCenter:
      yellowTerrCount > 10
        ? { x: Math.round(yellowTerrSumX / yellowTerrCount), y: Math.round(yellowTerrSumY / yellowTerrCount) }
        : null,
    playerCenter: playerX !== null ? { x: playerX, y: playerY, n: pN } : null,
    enemies: Object.fromEntries(
      Object.entries(enemyClusters).map(([k, v]) => [
        k,
        v.n > 3 ? { n: v.n, x: Math.round(v.sx / v.n), y: Math.round(v.sy / v.n) } : null,
      ])
    ),
  };
}

export function frameDiffPct(pngBufA, pngBufB) {
  const a = decodePng(pngBufA);
  const b = decodePng(pngBufB);
  if (a.width !== b.width || a.height !== b.height) return 100;
  let diff = 0;
  let total = 0;
  for (let y = 0; y < a.height; y += 6) {
    for (let x = 0; x < a.width; x += 6) {
      const i = (y * a.width + x) * a.bpp;
      const d =
        Math.abs(a.pixels[i] - b.pixels[i]) +
        Math.abs(a.pixels[i + 1] - b.pixels[i + 1]) +
        Math.abs(a.pixels[i + 2] - b.pixels[i + 2]);
      total++;
      if (d > 25) diff++;
    }
  }
  return +(diff * 100 / Math.max(1, total)).toFixed(2);
}
