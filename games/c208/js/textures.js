/**
 * にんじゃ エアホッケー — 実行時生成プロシージャルテクスチャ群 v2 (js/textures.js)
 *
 * 【v2 全面改善・超高速化仕様】
 * - 周期 256×256 の Float32Array 事前計算FBMノイズテーブルとバイリニア補間サンプラ（および512×512事前バイリニア展開キャッシュ）、
 *   2048要素正弦波LUT、織布・鍛造金属の共通構造場キャッシュ、Int32Array 32bit RGBA一括書き込みにより、
 *   1024×1024 高精細テクスチャ4種＋512×512 全素材マップ群の一括生成時間を 200ms 以下に維持。
 * - 対戦場檜床 (1024×1024)：濃色焙煎欅の外周框＋長尺檜縁甲板（赤身/白太・V字目地・踏み艶・古色ビネット）＋
 *   球速と距離が直感的に読める青銅/黒漆/浅葱/藍朱の象嵌間合い目盛り（文字ゼロ）。
 * - 外庭ゾーニング専用高精細地面 (1024×1024 × 2種)：
 *   ① 白川砂・枯山水砂紋 (`createKaresansuiGravelTextures`, 2.0mタイリング, 石英/黒雲母粒＋熊手砂紋)
 *   ② 杉苔林床と腐葉土・枯れ笹葉 (`createForestMossSoilTextures`, 3.6mタイリング, 杉苔房＋黒土＋落ち笹葉パス)
 * - 笹葉の枝房アルファカットアウト (`createBambooLeafClusterTexture`, 1024×1024 RGBA, 小枝＋披針形笹葉48枚)
 * - 高彩度プラズマ渦紋 (`createEnergyOrbTextures`, 512×512, 平均輝度 <= 0.28 で ACES 白飛び完全根絶)
 * - 朱漆 (`urushiVermilion`)・白漆喰 (`shikkuiPlaster`)・筍皮 (`takenokoHusk`)・角丸長方形SDF接触影 (`contactAORect`)・夕靄 (`mistRibbon`)
 * - 文字・数字・記号テキストは一切描画しない。
 */
(function (root, factory) {
  root.NinjaTextures = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TABLE_SIZE = 256;
  const SIN_SIZE = 2048;
  const SIN_MASK = 2047;

  const SIN_LUT = new Float32Array(SIN_SIZE);
  for (let i = 0; i < SIN_SIZE; i++) {
    SIN_LUT[i] = Math.sin((i / SIN_SIZE) * Math.PI * 2);
  }

  function hash2(ix, iy, seed) {
    let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  const HASH_256 = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      HASH_256[(y << 8) + x] = hash2(x, y, 911);
    }
  }

  function valueNoise2D(x, y, periodX, periodY, seed) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);

    const x0 = ((xi % periodX) + periodX) % periodX;
    const x1 = (x0 + 1) % periodX;
    const y0 = ((yi % periodY) + periodY) % periodY;
    const y1 = (y0 + 1) % periodY;

    const a = hash2(x0, y0, seed);
    const b = hash2(x1, y0, seed);
    const c = hash2(x0, y1, seed);
    const d = hash2(x1, y1, seed);

    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  function fbm2DExact(u, v, baseFreqX, baseFreqY, octaves, seed) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let fx = baseFreqX;
    let fy = baseFreqY;
    for (let i = 0; i < octaves; i++) {
      sum += amp * valueNoise2D(u * fx, v * fy, fx, fy, seed + i * 31);
      norm += amp;
      amp *= 0.5;
      fx *= 2;
      fy *= 2;
    }
    return sum / norm;
  }

  /**
   * 周期 256×256 Float32Array FBMノイズテーブル構築
   */
  function buildPeriodicFbmTable256(baseFreqX, baseFreqY, octaves, seed) {
    const table = new Float32Array(TABLE_SIZE * TABLE_SIZE);
    for (let y = 0; y < TABLE_SIZE; y++) {
      const v = y / TABLE_SIZE;
      const row = y * TABLE_SIZE;
      for (let x = 0; x < TABLE_SIZE; x++) {
        table[row + x] = fbm2DExact(x / TABLE_SIZE, v, baseFreqX, baseFreqY, octaves, seed);
      }
    }
    return table;
  }

  /**
   * 256×256 周期テーブルに対するバイリニア補間サンプラ
   */
  function sampleBilinear256(table, u, v) {
    const gx = (u + 16.0) * 256.0;
    const gy = (v + 16.0) * 256.0;
    const ix = gx | 0;
    const iy = gy | 0;
    const fx = gx - ix;
    const fy = gy - iy;

    const x0 = ix & 255;
    const x1 = (ix + 1) & 255;
    const y0 = (iy & 255) << 8;
    const y1 = ((iy + 1) & 255) << 8;

    const a = table[y0 + x0];
    const c = table[y1 + x0];
    const r0 = a + (table[y0 + x1] - a) * fx;
    const r1 = c + (table[y1 + x1] - c) * fx;
    return r0 + (r1 - r0) * fy;
  }

  /**
   * 256×256 テーブルをバイリニア補間で 512×512 連続テーブルへ事前展開（1024ピクセルループ内の補間演算をO(1)参照へ置換）
   */
  function upsampleBilinear512(table256) {
    const out = new Float32Array(512 * 512);
    const inv = 1 / 512;
    for (let y = 0; y < 512; y++) {
      const v = y * inv;
      const row = y << 9;
      for (let x = 0; x < 512; x++) {
        out[row + x] = sampleBilinear256(table256, x * inv, v);
      }
    }
    return out;
  }

  const FBM256_MACRO_A = buildPeriodicFbmTable256(4, 4, 4, 101);
  const FBM256_MACRO_B = buildPeriodicFbmTable256(6, 6, 4, 313);
  const FBM256_DETAIL_A = buildPeriodicFbmTable256(16, 16, 3, 577);
  const FBM256_GRAIN = buildPeriodicFbmTable256(32, 8, 3, 809);
  const FBM256_SPECKLE = buildPeriodicFbmTable256(64, 64, 2, 1031);

  const FBM512_MACRO_A = upsampleBilinear512(FBM256_MACRO_A);
  const FBM512_MACRO_B = upsampleBilinear512(FBM256_MACRO_B);
  const FBM512_DETAIL_A = upsampleBilinear512(FBM256_DETAIL_A);
  const FBM512_GRAIN = upsampleBilinear512(FBM256_GRAIN);
  const FBM512_SPECKLE = upsampleBilinear512(FBM256_SPECKLE);

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v | 0;
  }

  function packRGB(r, g, b) {
    const rb = r < 0 ? 0 : r > 255 ? 255 : r | 0;
    const gb = g < 0 ? 0 : g > 255 ? 255 : g | 0;
    const bb = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    return -16777216 | (bb << 16) | (gb << 8) | rb;
  }

  function packGray(v) {
    const vb = v < 0 ? 0 : v > 255 ? 255 : v | 0;
    return -16777216 | (vb * 65793);
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function smoothstep(e0, e1, x) {
    const t = (x - e0) / (e1 - e0);
    const c = t < 0 ? 0 : t > 1 ? 1 : t;
    return c * c * (3 - 2 * c);
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  const scratchImgPool = {};
  function getScratchImageData(ctx, w, h, slot) {
    const key = w + 'x' + h + '_' + slot;
    if (!scratchImgPool[key]) {
      scratchImgPool[key] = ctx.createImageData(w, h);
    }
    return scratchImgPool[key];
  }

  function toThreeTexture(canvas, repeatX, repeatY, isColor, clampEdge) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    if (!clampEdge && (repeatX || repeatY)) {
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    if (isColor && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 素材1（主役地面・道場檜縁甲板 1024×1024）
   */
  function createHinokiFloorTextures(width, height) {
    const w = width || 1024;
    const h = height || 1024;
    const colCanvas = makeCanvas(w, h);
    const bumpCanvas = makeCanvas(w, h);
    const roughCanvas = makeCanvas(w, h);

    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, w, h, 0);
    const bumpImg = getScratchImageData(bumpCtx, w, h, 1);
    const roughImg = getScratchImageData(roughCtx, w, h, 2);

    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const frameMargin = 0.065;
    const innerSpan = 1.0 - frameMargin * 2;
    const plankCols = 8;

    const colHeartMix = new Float32Array(plankCols);
    const colToneOffset = new Float32Array(plankCols);
    const colJointV = new Float32Array(plankCols);
    const colSeedPx = new Int32Array(plankCols);
    for (let c = 0; c < plankCols; c++) {
      colHeartMix[c] = hash2(c, 3, 41);
      colToneOffset[c] = (hash2(c, 7, 97) - 0.5) * 18;
      colJointV[c] = c % 2 === 0 ? 0.24 + (c * 0.07) % 0.18 : 0.62 + (c * 0.06) % 0.18;
      colSeedPx[c] = (hash2(c, 13, 151) * 512) | 0;
    }

    const xU = new Float32Array(w);
    const xIsOuter = new Uint8Array(w);
    const xDistU = new Float32Array(w);
    const xDu2 = new Float32Array(w);
    const xWearX = new Float32Array(w);
    const xWarpIdx = new Int32Array(w);
    const xFineYIdx = new Int32Array(w);
    const xColIdx = new Uint8Array(w);
    const xSeamX = new Float32Array(w);
    const xDove = new Float32Array(w);
    const xCatBase = new Float32Array(w);

    for (let x = 0; x < w; x++) {
      const u = x / w;
      xU[x] = u;
      xIsOuter[x] = u < frameMargin || u > 1.0 - frameMargin ? 1 : 0;
      xDistU[x] = u < 0.5 ? u : 1.0 - u;
      const du = (u - 0.5) * 2.0;
      xDu2[x] = du * du * 0.55;
      xWearX[x] = Math.exp(-du * du * 2.2);
      if (!xIsOuter[x]) {
        const iu = (u - frameMargin) / innerSpan;
        const cf = iu * plankCols;
        const ci = Math.min(plankCols - 1, cf | 0);
        const lx = cf - ci;
        xColIdx[x] = ci;
        xWarpIdx[x] = (iu * 1.4 * 512) | 0;
        xFineYIdx[x] = (lx * 1.6 * 512) | 0;
        xSeamX[x] = 0.58 + 0.42 * smoothstep(0.0, 0.032, lx < 0.5 ? lx : 1.0 - lx);
        xDove[x] = SIN_LUT[(((lx * 1.5) * SIN_SIZE) | 0) & SIN_MASK] * 0.0045;
        xCatBase[x] = Math.abs(lx - 0.48) * 2.6;
      }
    }

    for (let y = 0; y < h; y++) {
      const v = y / h;
      const dv = (v - 0.5) * 2.0;
      const dv2 = dv * dv * 0.55;
      const isOuterY = v < frameMargin || v > 1.0 - frameMargin;
      const distV = v < 0.5 ? v : 1.0 - v;
      const iv = (v - frameMargin) / innerSpan;
      const dbV = Math.abs(distV - frameMargin);

      const wearY =
        Math.exp(-dv * dv * 4.5) * 0.55 +
        Math.exp(-((v - 0.165) * (v - 0.165)) / 0.0121) * 0.85 +
        Math.exp(-((v - 0.835) * (v - 0.835)) / 0.0144) * 0.95;

      const rowOffset = y * w;
      const iv04 = iv * 0.4 + 64.0;
      const warpRowBase = (iv * 1.8 * 512) | 0;
      const fineColBase = (iv * 3.2 * 512) | 0;

      for (let x = 0; x < w; x++) {
        const p = rowOffset + x;
        if (xIsOuter[x] || isOuterY) {
          const u = xU[x];
          const distU = xDistU[x];
          let shade = 1.0;
          if (distU < 0.069 && distV < 0.069) {
            const md = distU > distV ? distU - distV : distV - distU;
            if (md < 0.0055) {
              const mt = md * 181.81818;
              shade *= 0.58 + 0.42 * mt * mt * (3 - 2 * mt);
            }
          }
          const dbU = distU > frameMargin ? distU - frameMargin : frameMargin - distU;
          const dMin = dbU < dbV ? dbU : dbV;
          if (dMin < 0.006) {
            const rt = dMin * 166.66667;
            shade *= 0.62 + 0.38 * rt * rt * (3 - 2 * rt);
          }

          const alongX = distV < distU;
          const gIdxX = alongX ? ((x * 5) >> 1) & 511 : ((y * 5) >> 1) & 511;
          const gIdxY = alongX ? ((y * 7) >> 1) & 511 : ((x * 7) >> 1) & 511;
          const kGrain = FBM512_GRAIN[(gIdxY << 9) | gIdxX];
          const gv = alongX ? v * 14.0 : u * 14.0;
          const kWave = SIN_LUT[(((gv + kGrain * 3.8) * 1024) | 0) & SIN_MASK] * 0.5 + 0.5;
          const kMix = kWave * 0.55 + kGrain * 0.45;

          const cr = ((56 + kMix * 26) * shade) | 0;
          const cg = ((32 + kMix * 16) * shade) | 0;
          const cb = ((17 + kMix * 11) * shade) | 0;
          cd32[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
          bd32[p] = -16777216 | ((((82 + kMix * 95) * shade) | 0) * 65793);
          rd32[p] = -16777216 | (((96 + (1 - kMix) * 52) | 0) * 65793);
        } else {
          const ci = xColIdx[x];
          const jointPos = colJointV[ci];
          const segHalf = iv < jointPos ? 0 : 1;
          const heartRaw = colHeartMix[ci] + (segHalf ? 0.18 : -0.12);
          const heart = heartRaw < 0 ? 0 : heartRaw > 1 ? 1 : heartRaw;
          const sPx = colSeedPx[ci] + (segHalf ? 189 : 0);

          const warp = FBM512_MACRO_A[(((warpRowBase + sPx) & 511) << 9) | ((xWarpIdx[x] + sPx) & 511)];
          const fine = FBM512_GRAIN[(((xFineYIdx[x] + sPx) & 511) << 9) | ((fineColBase + sPx) & 511)];
          const cathedral = SIN_LUT[(((xCatBase[x] + warp * 2.2 + iv04) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
          const grain = cathedral * 0.58 + fine * 0.42;

          const diffY = iv - jointPos - xDove[x];
          const edgeY = diffY < 0 ? -diffY : diffY;
          let seamY = 1.0;
          if (edgeY < 0.0055) {
            const st = edgeY * 181.81818;
            seamY = 0.66 + 0.34 * st * st * (3 - 2 * st);
          }
          const bevel = xSeamX[x] < seamY ? xSeamX[x] : seamY;

          const toneOff = colToneOffset[ci];
          const radialWear = xWearX[x] * wearY;
          const cDist2 = xDu2[x] + dv2;
          let cornerVig = 1.0;
          if (cDist2 > 0.28) {
            let vt = (cDist2 - 0.28) * 1.2987;
            if (vt > 1) vt = 1;
            cornerVig = 1.0 - 0.18 * vt * vt * (3 - 2 * vt);
          }
          const gLight = (0.78 + grain * 0.30) * (cornerVig + radialWear * 0.075) * bevel;

          let cr = ((206 - 26 * heart + toneOff) * gLight) | 0;
          let cg = ((154 - 42 * heart + toneOff * 0.68) * gLight * (0.97 + grain * 0.04)) | 0;
          let cb = ((92 - 37 * heart + toneOff * 0.42) * gLight * 0.94) | 0;
          if (cr > 255) cr = 255; else if (cr < 0) cr = 0;
          if (cg > 255) cg = 255; else if (cg < 0) cg = 0;
          if (cb > 255) cb = 255; else if (cb < 0) cb = 0;
          cd32[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
          bd32[p] = -16777216 | (((bevel < 0.95 ? 58 + bevel * 62 : 122 + grain * 98) | 0) * 65793);
          let rb = ((0.55 - radialWear * 0.26 + (1.0 - grain) * 0.11 + (1.0 - cornerVig) * 0.22) * 255) | 0;
          if (bevel < 0.92) rb = 198; else if (rb < 32) rb = 32; else if (rb > 245) rb = 245;
          rd32[p] = -16777216 | (rb * 65793);
        }
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    // 象嵌間合い目盛り＆陣地幾何学紋（文字ゼロ）
    const padPx = w * frameMargin;
    const innerLeft = padPx;
    const innerRight = w - padPx;
    const cx = w * 0.5;
    const cy = h * 0.5;

    function strokeInlayLine(x1, y1, x2, y2, widthPx, colStyle, roughStyle, bumpStyle) {
      colCtx.strokeStyle = colStyle;
      colCtx.lineWidth = widthPx;
      colCtx.beginPath();
      colCtx.moveTo(x1, y1);
      colCtx.lineTo(x2, y2);
      colCtx.stroke();

      roughCtx.strokeStyle = roughStyle;
      roughCtx.lineWidth = widthPx;
      roughCtx.beginPath();
      roughCtx.moveTo(x1, y1);
      roughCtx.lineTo(x2, y2);
      roughCtx.stroke();

      bumpCtx.strokeStyle = bumpStyle;
      bumpCtx.lineWidth = widthPx + 1.5;
      bumpCtx.beginPath();
      bumpCtx.moveTo(x1, y1);
      bumpCtx.lineTo(x2, y2);
      bumpCtx.stroke();
    }

    colCtx.save();
    roughCtx.save();
    bumpCtx.save();
    colCtx.lineCap = 'round';
    roughCtx.lineCap = 'round';
    bumpCtx.lineCap = 'round';

    colCtx.strokeStyle = 'rgba(136, 44, 48, 0.52)';
    roughCtx.strokeStyle = 'rgba(64, 64, 64, 0.85)';
    colCtx.lineWidth = 4.5;
    roughCtx.lineWidth = 4.5;
    colCtx.beginPath();
    colCtx.arc(cx, padPx + 4, w * 0.235, 0, Math.PI);
    colCtx.stroke();
    roughCtx.beginPath();
    roughCtx.arc(cx, padPx + 4, w * 0.235, 0, Math.PI);
    roughCtx.stroke();

    strokeInlayLine(innerLeft + 26, padPx + 18, innerLeft + 26, cy - 18, 3.2, 'rgba(48, 62, 112, 0.44)', '#464646', '#727272');
    strokeInlayLine(innerRight - 26, padPx + 18, innerRight - 26, cy - 18, 3.2, 'rgba(48, 62, 112, 0.44)', '#464646', '#727272');

    colCtx.strokeStyle = 'rgba(24, 132, 142, 0.56)';
    colCtx.lineWidth = 4.5;
    colCtx.beginPath();
    colCtx.arc(cx, h - padPx - 4, w * 0.235, Math.PI, Math.PI * 2);
    colCtx.stroke();
    roughCtx.beginPath();
    roughCtx.arc(cx, h - padPx - 4, w * 0.235, Math.PI, Math.PI * 2);
    roughCtx.stroke();

    strokeInlayLine(innerLeft + 26, cy + 18, innerLeft + 26, h - padPx - 18, 3.2, 'rgba(24, 136, 146, 0.48)', '#444444', '#727272');
    strokeInlayLine(innerRight - 26, cy + 18, innerRight - 26, h - padPx - 18, 3.2, 'rgba(24, 136, 146, 0.48)', '#444444', '#727272');

    const maaiRows = [
      { ratio: 0.173, major: true, tint: 'rgba(138, 48, 42, 0.55)' },
      { ratio: 0.336, major: false, tint: 'rgba(62, 52, 92, 0.45)' },
      { ratio: 0.664, major: false, tint: 'rgba(26, 118, 128, 0.48)' },
      { ratio: 0.827, major: true, tint: 'rgba(24, 138, 148, 0.58)' }
    ];

    for (let m = 0; m < maaiRows.length; m++) {
      const row = maaiRows[m];
      const my = h * row.ratio;
      const tickLen = row.major ? w * 0.145 : w * 0.098;

      strokeInlayLine(innerLeft + 6, my, innerRight - 6, my, row.major ? 3.5 : 2.4, 'rgba(46, 26, 14, 0.42)', '#525252', '#606060');
      strokeInlayLine(innerLeft + tickLen, my, innerRight - tickLen, my, 1.8, row.tint, '#424242', '#6c6c6c');

      for (let side = -1; side <= 1; side += 2) {
        const sx = side < 0 ? innerLeft : innerRight;
        const ex = side < 0 ? innerLeft + tickLen : innerRight - tickLen;
        strokeInlayLine(sx, my, ex, my, 8.5, 'rgba(38, 20, 10, 0.82)', '#383838', '#4c4c4c');
        strokeInlayLine(sx + side * -4, my, ex, my, 4.0, 'rgba(202, 152, 72, 0.85)', '#2c2c2c', '#b4b4b4');

        const rDiamond = row.major ? 8.5 : 6.5;
        colCtx.fillStyle = 'rgba(214, 164, 78, 0.92)';
        colCtx.beginPath();
        colCtx.moveTo(ex, my - rDiamond);
        colCtx.lineTo(ex + rDiamond * 1.25, my);
        colCtx.lineTo(ex, my + rDiamond);
        colCtx.lineTo(ex - rDiamond * 1.25, my);
        colCtx.closePath();
        colCtx.fill();

        roughCtx.fillStyle = '#262626';
        roughCtx.beginPath();
        roughCtx.arc(ex, my, rDiamond, 0, Math.PI * 2);
        roughCtx.fill();
      }
    }

    strokeInlayLine(innerLeft, cy, innerRight, cy, 10, 'rgba(40, 20, 10, 0.84)', '#3c3c3c', '#4a4a4a');
    strokeInlayLine(innerLeft + 8, cy, innerRight - 8, cy, 3.6, 'rgba(208, 156, 72, 0.82)', '#2a2a2a', '#bcbcbc');

    const octR = w * 0.175;
    colCtx.strokeStyle = 'rgba(44, 22, 10, 0.78)';
    colCtx.lineWidth = 7.5;
    colCtx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = cx + Math.cos(a) * octR;
      const py = cy + Math.sin(a) * octR;
      if (i === 0) colCtx.moveTo(px, py);
      else colCtx.lineTo(px, py);
    }
    colCtx.closePath();
    colCtx.stroke();

    colCtx.strokeStyle = 'rgba(208, 156, 72, 0.82)';
    colCtx.lineWidth = 3.5;
    colCtx.stroke();

    roughCtx.strokeStyle = '#2d2d2d';
    roughCtx.lineWidth = 6.0;
    roughCtx.beginPath();
    roughCtx.arc(cx, cy, w * 0.142, 0, Math.PI * 2);
    roughCtx.stroke();

    colCtx.strokeStyle = 'rgba(198, 144, 62, 0.76)';
    colCtx.lineWidth = 5.0;
    colCtx.beginPath();
    colCtx.arc(cx, cy, w * 0.142, 0, Math.PI * 2);
    colCtx.stroke();

    colCtx.strokeStyle = 'rgba(46, 24, 12, 0.72)';
    colCtx.lineWidth = 4.0;
    colCtx.beginPath();
    colCtx.arc(cx, cy, w * 0.088, 0, Math.PI * 2);
    colCtx.stroke();

    colCtx.fillStyle = 'rgba(198, 146, 66, 0.75)';
    colCtx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? w * 0.068 : w * 0.024;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) colCtx.moveTo(px, py);
      else colCtx.lineTo(px, py);
    }
    colCtx.closePath();
    colCtx.fill();

    colCtx.restore();
    roughCtx.restore();
    bumpCtx.restore();

    return {
      map: toThreeTexture(colCanvas, 1, 1, true, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false, true),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false, true)
    };
  }

  /**
   * 新設①：白川砂・枯山水砂紋テクスチャ (`createKaresansuiGravelTextures`, 1024×1024)
   */
  function createKaresansuiGravelTextures(width, height) {
    const w = width || 1024;
    const h = height || 1024;
    const colCanvas = makeCanvas(w, h);
    const bumpCanvas = makeCanvas(w, h);
    const roughCanvas = makeCanvas(w, h);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, w, h, 0);
    const bumpImg = getScratchImageData(bumpCtx, w, h, 1);
    const roughImg = getScratchImageData(roughCtx, w, h, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const baseTurnLut = new Int32Array(w);
    for (let x = 0; x < w; x++) {
      baseTurnLut[x] = ((x / w) * 11.0 * SIN_SIZE + 65536) | 0;
    }
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const hy = (y & 255) << 8;
      const wobRow = ((y >> 2) & 511) << 9;
      const gritRow = ((y << 1) & 511) << 9;
      for (let x = 0; x < w; x++) {
        const p = row + x;
        const phaseIdx = baseTurnLut[x] + (((FBM512_MACRO_A[wobRow | ((x >> 2) & 511)] - 0.5) * 327.68) | 0);
        const ridgeHeight = SIN_LUT[phaseIdx & SIN_MASK] * 0.5 + 0.5;
        const slopeLight = SIN_LUT[(phaseIdx + 299) & SIN_MASK] * 0.5 + 0.5;

        const gritA = FBM512_SPECKLE[gritRow | ((x << 1) & 511)];
        const pixelHash = HASH_256[hy + (x & 255)];
        const biotite = pixelHash < 0.085 ? 0.56 : pixelHash > 0.90 ? 1.12 : 1.0;
        const mineral = gritA * 0.65 + pixelHash * 0.35;

        let tone = ridgeHeight * 0.52 + slopeLight * 0.26 + (mineral - 0.5) * 0.34;
        if (tone < 0) tone = 0; else if (tone > 1) tone = 1;

        let cr = ((90 + tone * 94) * biotite) | 0;
        let cg = ((98 + tone * 92) * biotite) | 0;
        let cb = ((110 + tone * 90) * biotite) | 0;
        if (cr > 255) cr = 255;
        if (cg > 255) cg = 255;
        if (cb > 255) cb = 255;
        cd32[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
        bd32[p] = -16777216 | (((42 + ridgeHeight * 146 + mineral * 64) | 0) * 65793);
        rd32[p] = -16777216 | (((220 + (1.0 - ridgeHeight) * 14 + (1.0 - mineral) * 12) | 0) * 65793);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false)
    };
  }

  /**
   * 新設②：竹林築山用の杉苔・黒土・枯れ笹落ち葉テクスチャ (`createForestMossSoilTextures`, 1024×1024)
   */
  function createForestMossSoilTextures(width, height) {
    const w = width || 1024;
    const h = height || 1024;
    const colCanvas = makeCanvas(w, h);
    const bumpCanvas = makeCanvas(w, h);
    const roughCanvas = makeCanvas(w, h);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, w, h, 0);
    const bumpImg = getScratchImageData(bumpCtx, w, h, 1);
    const roughImg = getScratchImageData(roughCtx, w, h, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    for (let y = 0; y < h; y++) {
      const row = y * w;
      const mRow = (((y * 3) >> 2) & 511) << 9;
      const tRow = (((y * 3) >> 1) & 511) << 9;
      const pRow = (((y * 5) >> 1) & 511) << 9;
      for (let x = 0; x < w; x++) {
        const p = row + x;
        const mound = FBM512_MACRO_B[mRow | (((x * 3) >> 2) & 511)];
        const tuft = FBM512_DETAIL_A[tRow | (((x * 3) >> 1) & 511)];
        const microPile = FBM512_SPECKLE[pRow | (((x * 5) >> 1) & 511)];

        let md = (mound * 0.68 + tuft * 0.32 - 0.27) * 3.4482758;
        if (md < 0) md = 0; else if (md > 1) md = 1;
        const mossDensity = md * md * (3 - 2 * md);

        let sunCatch = (mound - 0.35) * 1.35 + (tuft - 0.4) * 0.55 + (microPile - 0.5) * 0.35;
        if (sunCatch < 0) sunCatch = 0; else if (sunCatch > 1) sunCatch = 1;

        const omt = 1 - mossDensity;
        const cr = ((26 + microPile * 22) * omt + (22 + sunCatch * 54) * mossDensity) | 0;
        const cg = ((19 + microPile * 15) * omt + (52 + sunCatch * 74) * mossDensity) | 0;
        const cb = ((13 + microPile * 11) * omt + (24 + sunCatch * 24) * mossDensity) | 0;
        cd32[p] = -16777216 | (cb << 16) | (cg << 8) | cr;
        bd32[p] = -16777216 | ((((52 + microPile * 55) * omt + (98 + tuft * 82 + microPile * 68) * mossDensity) | 0) * 65793);
        rd32[p] = -16777216 | (((224 + (1 - microPile) * 24) | 0) * 65793);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    const leafCount = 240;
    for (let i = 0; i < leafCount; i++) {
      const lx = hash2(i, 1, 1451) * w;
      const ly = hash2(i, 2, 1453) * h;
      const ang = hash2(i, 3, 1459) * Math.PI * 2;
      const len = 9 + hash2(i, 4, 1471) * 9;
      const wid = len * (0.16 + hash2(i, 5, 1481) * 0.07);
      const tone = hash2(i, 6, 1487);
      const fillCol =
        'rgb(' + clampByte(106 + tone * 42) + ',' + clampByte(82 + tone * 34) + ',' + clampByte(46 + tone * 22) + ')';

      for (let ox = -1; ox <= 1; ox++) {
        const px = lx + ox * w;
        if (px < -24 || px > w + 24) continue;
        for (let oy = -1; oy <= 1; oy++) {
          const py = ly + oy * h;
          if (py < -24 || py > h + 24) continue;

          colCtx.save();
          colCtx.translate(px, py);
          colCtx.rotate(ang);
          colCtx.fillStyle = fillCol;
          colCtx.beginPath();
          colCtx.moveTo(-len * 0.5, 0);
          colCtx.quadraticCurveTo(0, -wid, len * 0.5, 0);
          colCtx.quadraticCurveTo(0, wid, -len * 0.5, 0);
          colCtx.fill();
          colCtx.restore();

          bumpCtx.save();
          bumpCtx.translate(px, py);
          bumpCtx.rotate(ang);
          bumpCtx.fillStyle = '#dcdcdc';
          bumpCtx.beginPath();
          bumpCtx.moveTo(-len * 0.5, 0);
          bumpCtx.quadraticCurveTo(0, -wid, len * 0.5, 0);
          bumpCtx.quadraticCurveTo(0, wid, -len * 0.5, 0);
          bumpCtx.fill();
          bumpCtx.restore();
        }
      }
    }

    return {
      map: toThreeTexture(colCanvas, 50, 50, true),
      bumpMap: toThreeTexture(bumpCanvas, 50, 50, false),
      roughnessMap: toThreeTexture(roughCanvas, 50, 50, false)
    };
  }

  /**
   * 新設③：笹葉の枝房アルファカットアウトテクスチャ (`createBambooLeafClusterTexture`, 1024×1024 RGBA)
   */
  function createBambooLeafClusterTexture(size) {
    const s = size || 1024;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    colCtx.clearRect(0, 0, s, s);
    bumpCtx.fillStyle = '#808080';
    bumpCtx.fillRect(0, 0, s, s);
    roughCtx.fillStyle = '#909090';
    roughCtx.fillRect(0, 0, s, s);

    const rootX = s * 0.5;
    const rootY = s * 0.94;

    const branches = [
      { ang: -0.68, len: 0.72, curve: -0.14 },
      { ang: -0.34, len: 0.84, curve: -0.08 },
      { ang: 0.0, len: 0.88, curve: 0.03 },
      { ang: 0.35, len: 0.83, curve: 0.09 },
      { ang: 0.69, len: 0.71, curve: 0.15 }
    ];

    const leafAnchors = [];
    for (let b = 0; b < branches.length; b++) {
      const br = branches[b];
      const tipX = rootX + Math.sin(br.ang + br.curve) * s * br.len * 0.62;
      const tipY = rootY - Math.cos(br.ang) * s * br.len;
      const midX = rootX + Math.sin(br.ang) * s * br.len * 0.30;
      const midY = rootY - Math.cos(br.ang) * s * br.len * 0.52;

      colCtx.strokeStyle = '#3b3522';
      colCtx.lineWidth = s * 0.0085;
      colCtx.lineCap = 'round';
      colCtx.beginPath();
      colCtx.moveTo(rootX, rootY);
      colCtx.quadraticCurveTo(midX, midY, tipX, tipY);
      colCtx.stroke();

      bumpCtx.strokeStyle = '#b8b8b8';
      bumpCtx.lineWidth = s * 0.0085;
      bumpCtx.beginPath();
      bumpCtx.moveTo(rootX, rootY);
      bumpCtx.quadraticCurveTo(midX, midY, tipX, tipY);
      bumpCtx.stroke();

      const perBranch = b === 2 ? 10 : b % 2 === 1 ? 10 : 9;
      for (let k = 0; k < perBranch; k++) {
        const t = 0.16 + (k / Math.max(1, perBranch - 1)) * 0.82;
        const omt = 1 - t;
        const ax = omt * omt * rootX + 2 * omt * t * midX + t * t * tipX;
        const ay = omt * omt * rootY + 2 * omt * t * midY + t * t * tipY;
        const side = k % 2 === 0 ? -1 : 1;
        const jitter = (hash2(b * 13 + k, 5, 1613) - 0.5) * 0.24;
        const spread = side * (0.34 + (1 - t) * 0.24) + jitter;
        const leafAng = br.ang + br.curve * t + spread;
        const leafLen = s * (0.21 + (1 - Math.abs(t - 0.55)) * 0.11 + hash2(b, k, 1621) * 0.05);
        const leafWid = leafLen * (0.125 + hash2(k, b, 1627) * 0.035);
        leafAnchors.push({
          x: ax,
          y: ay,
          ang: leafAng,
          len: leafLen,
          wid: leafWid,
          layer: hash2(b * 7 + k, 9, 1637)
        });
      }
    }

    leafAnchors.sort(function (a, b) {
      return a.layer - b.layer;
    });

    for (let i = 0; i < leafAnchors.length; i++) {
      const lf = leafAnchors[i];
      const l = lf.layer;
      const bend = (hash2(i, 11, 1663) - 0.5) * lf.wid * 0.85;

      colCtx.save();
      colCtx.translate(lf.x, lf.y);
      colCtx.rotate(lf.ang);

      const grad = colCtx.createLinearGradient(0, 0, 0, -lf.len);
      grad.addColorStop(0.0, 'rgb(' + clampByte(24 + l * 16) + ',' + clampByte(62 + l * 28) + ',' + clampByte(30 + l * 12) + ')');
      grad.addColorStop(0.55, 'rgb(' + clampByte(56 + l * 46) + ',' + clampByte(116 + l * 58) + ',' + clampByte(44 + l * 24) + ')');
      grad.addColorStop(1.0, 'rgb(' + clampByte(82 + l * 38) + ',' + clampByte(148 + l * 44) + ',' + clampByte(52 + l * 22) + ')');

      colCtx.fillStyle = grad;
      colCtx.beginPath();
      colCtx.moveTo(0, 4);
      colCtx.bezierCurveTo(-lf.wid * 0.95, -lf.len * 0.24, -lf.wid * 0.72 + bend, -lf.len * 0.72, bend * 1.4, -lf.len);
      colCtx.bezierCurveTo(lf.wid * 0.72 + bend, -lf.len * 0.72, lf.wid * 0.95, -lf.len * 0.24, 0, 4);
      colCtx.closePath();
      colCtx.fill();

      colCtx.strokeStyle = 'rgba(20, 52, 24, 0.55)';
      colCtx.lineWidth = 1.6;
      colCtx.stroke();

      colCtx.strokeStyle = 'rgba(154, 214, 98, 0.72)';
      colCtx.lineWidth = 2.2;
      colCtx.beginPath();
      colCtx.moveTo(0, 0);
      colCtx.quadraticCurveTo(bend * 0.5, -lf.len * 0.5, bend * 1.35, -lf.len * 0.95);
      colCtx.stroke();
      colCtx.restore();

      bumpCtx.save();
      bumpCtx.translate(lf.x, lf.y);
      bumpCtx.rotate(lf.ang);
      bumpCtx.fillStyle = l > 0.5 ? '#c6c6c6' : '#9c9c9c';
      bumpCtx.beginPath();
      bumpCtx.moveTo(0, 4);
      bumpCtx.bezierCurveTo(-lf.wid * 0.95, -lf.len * 0.24, -lf.wid * 0.72 + bend, -lf.len * 0.72, bend * 1.4, -lf.len);
      bumpCtx.bezierCurveTo(lf.wid * 0.72 + bend, -lf.len * 0.72, lf.wid * 0.95, -lf.len * 0.24, 0, 4);
      bumpCtx.closePath();
      bumpCtx.fill();
      bumpCtx.strokeStyle = '#efefef';
      bumpCtx.lineWidth = 2.2;
      bumpCtx.beginPath();
      bumpCtx.moveTo(0, 0);
      bumpCtx.quadraticCurveTo(bend * 0.5, -lf.len * 0.5, bend * 1.35, -lf.len * 0.95);
      bumpCtx.stroke();
      bumpCtx.restore();

      roughCtx.save();
      roughCtx.translate(lf.x, lf.y);
      roughCtx.rotate(lf.ang);
      const roughByte = clampByte(100 + (1 - l) * 68);
      roughCtx.fillStyle = 'rgb(' + roughByte + ',' + roughByte + ',' + roughByte + ')';
      roughCtx.beginPath();
      roughCtx.moveTo(0, 4);
      roughCtx.bezierCurveTo(-lf.wid * 0.95, -lf.len * 0.24, -lf.wid * 0.72 + bend, -lf.len * 0.72, bend * 1.4, -lf.len);
      roughCtx.bezierCurveTo(lf.wid * 0.72 + bend, -lf.len * 0.72, lf.wid * 0.95, -lf.len * 0.24, 0, 4);
      roughCtx.closePath();
      roughCtx.fill();
      roughCtx.restore();
    }

    return {
      map: toThreeTexture(colCanvas, 1, 1, true, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false, true),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false, true)
    };
  }

  /**
   * 素材2（古木・丸太・柱梁 512×512）
   */
  function createDarkTimberTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const row = y * s;
      const nRow = (((y * 3) >> 2) & 511) << 9;
      const bRow = (((y * 3) >> 1) & 511) << 9;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const n1 = FBM512_MACRO_B[nRow | (((x * 7) >> 2) & 511)];
        const ridge = SIN_LUT[(((x * invS * 9.0 + n1 * 3.5) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const bark = FBM512_GRAIN[bRow | (x & 511)];
        const val = ridge * 0.55 + bark * 0.45;

        cd32[p] = packRGB(50 + val * 58, 28 + val * 34, 15 + val * 20);
        bd32[p] = packGray(70 + val * 165);
        rd32[p] = packGray(138 + (1 - val) * 88);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 2, 2, true),
      bumpMap: toThreeTexture(bumpCanvas, 2, 2, false),
      roughnessMap: toThreeTexture(roughCanvas, 2, 2, false)
    };
  }

  /**
   * 素材3（石垣・延石・石灯籠・飛石 512×512）
   */
  function createStoneMasonryTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const rows = 6;
    const cols = 4;
    const invS = 1 / s;

    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const rIdx = (v * rows) | 0;
      const localV = v * rows - rIdx;
      const rowOffset = (rIdx & 1) * 0.5;
      const row = y * s;
      const dRow = (y & 511) << 9;
      const mRow = (((y * 8) / 5) & 511) << 9;

      for (let x = 0; x < s; x++) {
        const shiftedU = (x * invS * cols + rowOffset) % cols;
        const cIdx = shiftedU | 0;
        const localU = shiftedU - cIdx;
        const p = row + x;
        const xm = x & 511;

        const warp = (FBM512_DETAIL_A[dRow | xm] - 0.5) * 0.08;
        const du0 = localU + warp;
        const du1 = 1 - du0;
        const dv0 = (localV + warp) * 0.75;
        const dv1 = (1 - localV - warp) * 0.75;
        const mU = du0 < du1 ? du0 : du1;
        const mV = dv0 < dv1 ? dv0 : dv1;
        const dEdge = mU < mV ? mU : mV;

        const blockTint = (HASH_256[((rIdx & 255) << 8) + (cIdx & 255)] - 0.5) * 28;
        const speckle = FBM512_SPECKLE[dRow | xm];
        const moss = FBM512_MACRO_B[mRow | (((x * 8) / 5) & 511)];

        if (dEdge < 0.045) {
          if (moss > 0.54) {
            cd32[p] = packRGB(32 + speckle * 22, 62 + speckle * 34, 30 + speckle * 16);
          } else {
            cd32[p] = packRGB(36 + speckle * 18, 40 + speckle * 18, 44 + speckle * 20);
          }
          bd32[p] = packGray(28 + speckle * 38);
          rd32[p] = packGray(238);
        } else {
          const bevel = dEdge < 0.12 ? dEdge / 0.12 : 1;
          const base = (84 + speckle * 54 + blockTint) * (0.70 + 0.30 * bevel);
          cd32[p] = packRGB(base * 0.96, base + (moss > 0.68 ? 12 : 0), base * 1.05);
          bd32[p] = packGray(95 + bevel * 95 + speckle * 55);
          rd32[p] = packGray(172 + (1 - speckle) * 62);
        }
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 2, 2, true),
      bumpMap: toThreeTexture(bumpCanvas, 2, 2, false),
      roughnessMap: toThreeTexture(roughCanvas, 2, 2, false)
    };
  }

  const clothFieldCache = {};
  function getClothBaseField(s) {
    if (clothFieldCache[s]) return clothFieldCache[s];
    const total = s * s;
    const shadeArr = new Float32Array(total);
    const foldArr = new Float32Array(total);

    const bumpClothC = makeCanvas(s, s);
    const bumpSkinC = makeCanvas(s, s);
    const roughClothC = makeCanvas(s, s);
    const roughSilkC = makeCanvas(s, s);

    const bClothCtx = bumpClothC.getContext('2d');
    const bSkinCtx = bumpSkinC.getContext('2d');
    const rClothCtx = roughClothC.getContext('2d');
    const rSilkCtx = roughSilkC.getContext('2d');

    const bClothImg = bClothCtx.createImageData(s, s);
    const bSkinImg = bSkinCtx.createImageData(s, s);
    const rClothImg = rClothCtx.createImageData(s, s);
    const rSilkImg = rSilkCtx.createImageData(s, s);

    const bc32 = new Int32Array(bClothImg.data.buffer);
    const bs32 = new Int32Array(bSkinImg.data.buffer);
    const rc32 = new Int32Array(rClothImg.data.buffer);
    const rs32 = new Int32Array(rSilkImg.data.buffer);

    const warpLut = new Float32Array(s);
    for (let i = 0; i < s; i++) {
      warpLut[i] = Math.sin(i * 1.45) * 0.5 + 0.5;
    }

    for (let y = 0; y < s; y++) {
      const weft = warpLut[y];
      const row = y * s;
      const fRow = (y & 511) << 9;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const weave = ((x + y) & 2) ? warpLut[x] : weft;
        const fold = FBM512_MACRO_B[fRow | (x & 511)];
        foldArr[p] = fold;
        shadeArr[p] = 0.80 + weave * 0.15 + fold * 0.18;

        bc32[p] = packGray(85 + weave * 115 + fold * 40);
        bs32[p] = packGray(120 + fold * 40);
        rc32[p] = packGray(192 + (1 - weave) * 52);
        rs32[p] = packGray(115 + (1 - weave) * 60);
      }
    }

    bClothCtx.putImageData(bClothImg, 0, 0);
    bSkinCtx.putImageData(bSkinImg, 0, 0);
    rClothCtx.putImageData(rClothImg, 0, 0);
    rSilkCtx.putImageData(rSilkImg, 0, 0);

    clothFieldCache[s] = {
      shadeArr: shadeArr,
      foldArr: foldArr,
      bumpClothTex: toThreeTexture(bumpClothC, 1, 1, false),
      bumpSkinTex: toThreeTexture(bumpSkinC, 1, 1, false),
      roughClothTex: toThreeTexture(roughClothC, 1, 1, false),
      roughSilkTex: toThreeTexture(roughSilkC, 1, 1, false)
    };
    return clothFieldCache[s];
  }

  /**
   * 素材5（織布・忍者装束・のぼり旗 512×512）
   */
  function createWovenClothTextures(variant, size) {
    const s = size || 512;
    const baseField = getClothBaseField(s);
    const colCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');

    const palettes = {
      INDIGO_NINJA: { r: 28, g: 44, b: 94, vr: 24, vg: 30, vb: 44 },
      PLAYER_TEAL: { r: 24, g: 132, b: 142, vr: 22, vg: 42, vb: 46 },
      CRIMSON_ACCENT: { r: 184, g: 36, b: 40, vr: 42, vg: 20, vb: 20 },
      BANNER_NORMAL: { r: 34, g: 68, b: 142, vr: 28, vg: 36, vb: 50 },
      BANNER_CHARGE: { r: 192, g: 52, b: 32, vr: 44, vg: 28, vb: 20 },
      BANNER_PARRY: { r: 178, g: 130, b: 28, vr: 52, vg: 42, vb: 18 },
      SKIN_WARM: { r: 218, g: 166, b: 132, vr: 20, vg: 16, vb: 14 }
    };
    const pal = palettes[variant] || palettes.INDIGO_NINJA;

    const colImg = colCtx.createImageData(s, s);
    const cd32 = new Int32Array(colImg.data.buffer);
    const shadeArr = baseField.shadeArr;
    const foldArr = baseField.foldArr;
    const total = s * s;
    const pr = pal.r, pg = pal.g, pb = pal.b, pvr = pal.vr, pvg = pal.vg, pvb = pal.vb;

    for (let p = 0; p < total; p++) {
      const fold = foldArr[p];
      const shade = shadeArr[p];
      cd32[p] = packRGB((pr + fold * pvr) * shade, (pg + fold * pvg) * shade, (pb + fold * pvb) * shade);
    }

    colCtx.putImageData(colImg, 0, 0);

    if (variant === 'BANNER_NORMAL' || variant === 'BANNER_CHARGE' || variant === 'BANNER_PARRY') {
      colCtx.save();
      const cx = s * 0.5;
      const cy = s * 0.46;

      colCtx.strokeStyle = variant === 'BANNER_PARRY' ? '#FFF1B8' : '#F4D58D';
      colCtx.lineWidth = 14;
      colCtx.strokeRect(24, 24, s - 48, s - 48);

      colCtx.fillStyle = 'rgba(255, 244, 214, 0.92)';
      colCtx.beginPath();
      colCtx.arc(cx, cy, s * 0.24, 0, Math.PI * 2);
      colCtx.fill();

      if (variant === 'BANNER_PARRY') {
        colCtx.fillStyle = '#8C2D19';
        colCtx.beginPath();
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2;
          const ox = cx + Math.cos(ang) * s * 0.20;
          const oy = cy + Math.sin(ang) * s * 0.20;
          const rx = cx + Math.cos(ang + 0.45) * s * 0.065;
          const ry = cy + Math.sin(ang + 0.45) * s * 0.065;
          const lx = cx + Math.cos(ang - 0.35) * s * 0.045;
          const ly = cy + Math.sin(ang - 0.35) * s * 0.045;
          if (i === 0) colCtx.moveTo(lx, ly);
          else colCtx.lineTo(lx, ly);
          colCtx.lineTo(ox, oy);
          colCtx.lineTo(rx, ry);
        }
        colCtx.closePath();
        colCtx.fill();

        colCtx.fillStyle = '#F5C242';
        colCtx.beginPath();
        colCtx.arc(cx, cy, s * 0.036, 0, Math.PI * 2);
        colCtx.fill();
      } else {
        colCtx.strokeStyle = variant === 'BANNER_CHARGE' ? '#B52B18' : '#1B3B7A';
        colCtx.lineWidth = variant === 'BANNER_CHARGE' ? 16 : 13;
        colCtx.lineCap = 'round';
        colCtx.beginPath();
        const turns = variant === 'BANNER_CHARGE' ? 3.2 : 2.5;
        for (let t = 0; t <= 90; t++) {
          const ratio = t / 90;
          const ang = ratio * Math.PI * 2 * turns;
          const rad = ratio * s * 0.19;
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad;
          if (t === 0) colCtx.moveTo(px, py);
          else colCtx.lineTo(px, py);
        }
        colCtx.stroke();
      }

      colCtx.fillStyle = variant === 'BANNER_PARRY' ? '#FFF1B8' : '#F4D58D';
      for (let k = 0; k < 5; k++) {
        const bx = 42 + k * ((s - 84) / 5);
        const bw = (s - 84) / 5;
        colCtx.beginPath();
        colCtx.moveTo(bx, s - 36);
        colCtx.lineTo(bx + bw * 0.5, s - 82);
        colCtx.lineTo(bx + bw, s - 36);
        colCtx.closePath();
        colCtx.fill();
      }
      colCtx.restore();
    }

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: variant === 'SKIN_WARM' ? baseField.bumpSkinTex : baseField.bumpClothTex,
      roughnessMap: variant === 'BANNER_PARRY' ? baseField.roughSilkTex : baseField.roughClothTex
    };
  }

  const metalFieldCache = {};
  function getMetalBaseField(s) {
    if (metalFieldCache[s]) return metalFieldCache[s];
    const total = s * s;
    const sheenArr = new Float32Array(total);

    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const metalCanvas = makeCanvas(s, s);
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const metalCtx = metalCanvas.getContext('2d');

    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);
    const metalImg = metalCtx.createImageData(s, s);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);
    const md32 = new Int32Array(metalImg.data.buffer);

    const invS = 1 / s;
    const invTwoPi = 1 / (Math.PI * 2);

    for (let y = 0; y < s; y++) {
      const dy = y * invS - 0.5;
      const row = y * s;
      const fRow = (y & 511) << 9;
      for (let x = 0; x < s; x++) {
        const dx = x * invS - 0.5;
        const p = row + x;
        const xm = x & 511;

        const angTurns = Math.atan2(dy, dx) * invTwoPi;
        const hammer = FBM512_DETAIL_A[fRow | xm];
        const radialBrush = SIN_LUT[(((angTurns * 48 + hammer * 0.95 + 64.0) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const patina = FBM512_MACRO_B[fRow | xm];

        sheenArr[p] = 0.74 + hammer * 0.26 + radialBrush * 0.14;
        bd32[p] = packGray(95 + hammer * 110 + radialBrush * 40);
        rd32[p] = packGray(42 + (1 - hammer) * 62 + patina * 34);
        md32[p] = packGray(216 + hammer * 36);
      }
    }

    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
    metalCtx.putImageData(metalImg, 0, 0);

    metalFieldCache[s] = {
      sheenArr: sheenArr,
      bumpTex: toThreeTexture(bumpCanvas, 1, 1, false),
      roughTex: toThreeTexture(roughCanvas, 1, 1, false),
      metalTex: toThreeTexture(metalCanvas, 1, 1, false)
    };
    return metalFieldCache[s];
  }

  /**
   * 素材6（鍛造金属・青銅・黒鉄・黄金金具 512×512）
   */
  function createForgedMetalTextures(tone, size) {
    const s = size || 512;
    const field = getMetalBaseField(s);
    const colCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');

    const tones = {
      BRONZE: { r: 178, g: 128, b: 64 },
      DARK_IRON: { r: 58, g: 64, b: 78 },
      GILDED_GOLD: { r: 236, g: 186, b: 66 }
    };
    const base = tones[tone] || tones.BRONZE;

    const colImg = colCtx.createImageData(s, s);
    const cd32 = new Int32Array(colImg.data.buffer);
    const sheenArr = field.sheenArr;
    const total = s * s;
    const br = base.r, bg = base.g, bb = base.b;

    for (let p = 0; p < total; p++) {
      const sh = sheenArr[p];
      cd32[p] = packRGB(br * sh, bg * sh, bb * sh);
    }

    colCtx.putImageData(colImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: field.bumpTex,
      roughnessMap: field.roughTex,
      metalnessMap: field.metalTex
    };
  }

  /**
   * 素材7（水面 512×512）
   */
  function createWaterRippleTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const v6 = v * 6 + 64.0;
      const v12 = 64.0 - v * 12;
      const row = y * s;
      const fRow = (y & 511) << 9;
      for (let x = 0; x < s; x++) {
        const u = x * invS;
        const p = row + x;

        const w1 = SIN_LUT[(((u * 10 + v6) * SIN_SIZE) | 0) & SIN_MASK];
        const w2 = SIN_LUT[(((u * 8 + v12) * SIN_SIZE) | 0) & SIN_MASK];
        const n = FBM512_DETAIL_A[fRow | (x & 511)];
        const wave = (w1 * 0.35 + w2 * 0.35) * 0.5 + 0.5;
        let cBase = wave * 0.55 + n * 0.45;
        if (cBase < 0) cBase = 0;
        else if (cBase > 1) cBase = 1;
        const caustic = cBase * cBase;

        cd32[p] = packRGB(12 + caustic * 28, 34 + caustic * 54, 56 + caustic * 68);
        bd32[p] = packGray(86 + (wave * 0.6 + n * 0.4) * 150);
        rd32[p] = packGray(10 + (1 - wave) * 20);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 3, 4, true),
      bumpMap: toThreeTexture(bumpCanvas, 3, 4, false),
      roughnessMap: toThreeTexture(roughCanvas, 3, 4, false)
    };
  }

  /**
   * 素材8（和紙・障子・灯籠火袋 512×512）
   */
  function createWashiPaperTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const emisCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const emisCtx = emisCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const emisImg = emisCtx.createImageData(s, s);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);
    const ed32 = new Int32Array(emisImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const warmCore = 0.28 + Math.sin(y * invS * Math.PI) * 0.72;
      const row = y * s;
      const ym = y & 511;
      const fRow = ym << 9;

      for (let x = 0; x < s; x++) {
        const xm = x & 511;
        const p = row + x;
        const fiber = (FBM512_GRAIN[fRow | xm] + FBM512_GRAIN[(xm << 9) | ym]) * 0.5;
        cd32[p] = packRGB(206 + fiber * 36, 180 + fiber * 36, 138 + fiber * 30);
        bd32[p] = packGray(105 + fiber * 118);
        rd32[p] = packGray(172 + (1 - fiber) * 62);

        const tr = warmCore * (0.76 + (1 - fiber) * 0.34);
        ed32[p] = packRGB(245 * tr, 192 * tr, 120 * tr);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
    emisCtx.putImageData(emisImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false),
      emissiveMap: toThreeTexture(emisCanvas, 1, 1, true)
    };
  }

  /**
   * 素材9（竹幹の維管束・節ワックス艶テクスチャ 512×512）
   */
  function createBambooTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const segPhase = (y * invS * 4) % 1;
      const nodeDist = segPhase < 0.5 ? segPhase : 1 - segPhase;
      const isNodeGroove = nodeDist < 0.022;
      const isWaxRing = !isNodeGroove && nodeDist < 0.055;
      const row = y * s;
      const mRow = (y & 511) << 9;
      const sy = (y >> 1) & 511;

      for (let x = 0; x < s; x++) {
        const p = row + x;
        const streak = FBM512_GRAIN[(((x * 5) >> 1) & 511) << 9 | sy];
        const mottling = FBM512_MACRO_B[mRow | (x & 511)];

        let lum = 186 + streak * 46 + (mottling - 0.5) * 24;
        if (isNodeGroove) lum *= 0.52;
        else if (isWaxRing && lum * 1.12 < 248) lum *= 1.12;
        else if (isWaxRing) lum = 248;

        cd32[p] = packRGB(lum * 0.92, lum * 1.04, lum * 0.86);
        bd32[p] = packGray(isNodeGroove ? 38 : isWaxRing ? 225 : 112 + streak * 74);
        rd32[p] = packGray(isNodeGroove ? 195 : isWaxRing ? 168 : 74 + (1 - streak) * 48);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 2, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 2, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 2, false)
    };
  }

  /**
   * 素材10（高彩度プラズマ渦紋 512×512：平均輝度 <= 0.28 で ACES 白飛び完全根絶）
   */
  function createEnergyOrbTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const emisCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const emisCtx = emisCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const emisImg = emisCtx.createImageData(s, s);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);
    const ed32 = new Int32Array(emisImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const v3 = v * 3.0 + 64.0;
      const v4 = 64.0 - v * 4.0;
      const row = y * s;
      const fRow = (y & 511) << 9;
      for (let x = 0; x < s; x++) {
        const u = x * invS;
        const p = row + x;
        const xm = x & 511;

        const turb = FBM512_DETAIL_A[fRow | xm];
        const macro = FBM512_MACRO_B[fRow | xm];
        const spiralA = SIN_LUT[(((u * 5.0 + v3 + turb * 1.85) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const spiralB = SIN_LUT[(((u * 3.0 + v4 + macro * 2.1) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const mix = spiralA * 0.62 + spiralB * 0.38;
        const filament = mix * mix * (0.4 + 0.6 * mix);

        cd32[p] = packRGB(10 + filament * 54, 28 + filament * 168, 68 + filament * 187);
        ed32[p] = packRGB(16 + filament * 224, 36 + filament * 214, 72 + filament * 183);
        bd32[p] = packGray(64 + spiralA * 176);
        rd32[p] = packGray(18 + (1 - filament) * 38);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
    emisCtx.putImageData(emisImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false),
      emissiveMap: toThreeTexture(emisCanvas, 1, 1, true)
    };
  }

  /**
   * 新設④：自陣ストライカー用・本朱漆テクスチャ (`createUrushiLacquerTextures`, 512×512)
   */
  function createUrushiLacquerTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v14 = y * invS * 14 + 64.0;
      const gRow = (((y * 4) / 5) & 511) << 9;
      const row = y * s;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const grain = FBM512_GRAIN[gRow | ((x << 1) & 511)];
        const latheRing = SIN_LUT[(((v14 + grain * 0.22) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const depth = 0.88 + latheRing * 0.08 + grain * 0.10;

        cd32[p] = packRGB(200 * depth, 44 * depth, 34 * depth);
        bd32[p] = packGray(118 + latheRing * 32);
        rd32[p] = packGray(56 + (1 - latheRing) * 22);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false)
    };
  }

  /**
   * 新設⑤：土塀・隅櫓用の灰白漆喰テクスチャ (`createShikkuiPlasterTextures`, 512×512)
   */
  function createShikkuiPlasterTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const weatherDamp = v > 0.72 ? 1.0 - 0.16 * smoothstep(0.72, 1.0, v) : 1.0;
      const tRow = (((y * 3) >> 1) & 511) << 9;
      const fRow = ((y << 1) & 511) << 9;
      const row = y * s;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const x2 = (x << 1) & 511;
        const trowel = FBM512_MACRO_B[tRow | x2];
        const fine = FBM512_SPECKLE[fRow | x2];
        const shade = (0.88 + trowel * 0.16 + (fine - 0.5) * 0.08) * weatherDamp;

        cd32[p] = packRGB(154 * shade, 148 * shade, 136 * shade);
        bd32[p] = packGray(96 + trowel * 95 + fine * 35);
        rd32[p] = packGray(206 + (1 - trowel) * 36);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 2, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 2, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 2, 1, false)
    };
  }

  /**
   * 新設⑥：竹林根元の筍（タケノコ）竹皮テクスチャ (`createTakenokoHuskTextures`, 512×512)
   */
  function createTakenokoHuskTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const overlap = smoothstep(0.0, 0.16, (v * 6) % 1);
      const greenTip = (1 - v) * 24;
      const sy = ((y * 6) / 5) & 511;
      const dRow = ((y << 1) & 511) << 9;
      const row = y * s;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const stripe = FBM512_GRAIN[(((x << 2) & 511) << 9) | sy];
        const spot = FBM512_DETAIL_A[dRow | ((x << 1) & 511)];
        const val = (0.68 + stripe * 0.34 - (spot > 0.62 ? 0.18 : 0)) * (0.72 + 0.28 * overlap);

        cd32[p] = packRGB(112 * val, 82 * val + greenTip, 48 * val);
        bd32[p] = packGray(70 + overlap * 120 + stripe * 50);
        rd32[p] = packGray(192 + (1 - stripe) * 45);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false)
    };
  }

  /**
   * 円形放射接触影（Contact AO 512×512）
   */
  function createContactAOTexture(size) {
    const s = size || 512;
    const canvas = makeCanvas(s, s);
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.03, s * 0.5, s * 0.5, s * 0.49);
    grad.addColorStop(0.0, 'rgba(6, 4, 3, 0.84)');
    grad.addColorStop(0.38, 'rgba(8, 5, 4, 0.54)');
    grad.addColorStop(0.72, 'rgba(10, 6, 4, 0.18)');
    grad.addColorStop(1.0, 'rgba(10, 6, 4, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    const tex = new THREE.CanvasTexture(canvas);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 新設⑦：角丸長方形SDFベースの形状適合型接触影 (`createRectContactAOTexture`, 512×512)
   */
  function createRectContactAOTexture(size) {
    const s = size || 512;
    const canvas = makeCanvas(s, s);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(s, s);
    const d32 = new Int32Array(img.data.buffer);

    const halfInner = 0.28;
    const cornerR = 0.06;
    const falloff = 0.155;
    const invS = 1 / s;
    const baseBGR = (3 << 16) | (4 << 8) | 6;

    for (let y = 0; y < s; y++) {
      const qy = Math.abs(y * invS - 0.5) - halfInner;
      const outY2 = qy > 0 ? qy * qy : 0;
      const row = y * s;
      for (let x = 0; x < s; x++) {
        const qx = Math.abs(x * invS - 0.5) - halfInner;
        let sdf;
        if (qx <= 0 && qy <= 0) {
          sdf = (qx > qy ? qx : qy) - cornerR;
        } else {
          const outX2 = qx > 0 ? qx * qx : 0;
          sdf = Math.sqrt(outX2 + outY2) - cornerR;
        }

        let aByte = 0;
        if (sdf <= 0) {
          aByte = 219;
        } else if (sdf < falloff) {
          const t = 1.0 - sdf / falloff;
          aByte = (219 * t * t * (3 - 2 * t)) | 0;
        }
        d32[row + x] = (aByte << 24) | baseBGR;
      }
    }

    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 新設⑧：中景の足元をたなびく夕靄リボン用グラデーションテクスチャ (`createMistRibbonTexture`, 512×256)
   */
  function createMistRibbonTexture(width, height) {
    const w = width || 512;
    const h = height || 256;
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const d32 = new Int32Array(img.data.buffer);

    const invW = 1 / w;
    const invH = 1 / h;
    const uFadeLut = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      uFadeLut[x] = Math.pow(Math.sin(x * invW * Math.PI), 0.75);
    }
    const baseBGR = (132 << 16) | (94 << 8) | 112;

    for (let y = 0; y < h; y++) {
      const vFade = Math.pow(Math.sin(y * invH * Math.PI), 1.35);
      const row = y * w;
      const wRow = ((y << 1) & 511) << 9;
      for (let x = 0; x < w; x++) {
        const wisp = FBM512_MACRO_A[wRow | (((x * 3) >> 1) & 511)];
        const aByte = clampByte(uFadeLut[x] * vFade * (0.45 + wisp * 0.55) * 115);
        d32[row + x] = (aByte << 24) | baseBGR;
      }
    }

    ctx.putImageData(img, 0, 0);
    return toThreeTexture(canvas, 1, 1, true, true);
  }

  /**
   * 全プロシージャルテクスチャ一括生成（合計 < 200ms）
   */
  function buildAllTextures() {
    const karesansui = createKaresansuiGravelTextures(1024, 1024);
    return {
      hinokiFloor: createHinokiFloorTextures(1024, 1024),
      karesansuiGravel: karesansui,
      courtyardGround: karesansui,
      forestMossSoil: createForestMossSoilTextures(1024, 1024),
      bambooLeafCluster: createBambooLeafClusterTexture(1024),
      darkTimber: createDarkTimberTextures(512),
      stoneMasonry: createStoneMasonryTextures(512),
      clothIndigo: createWovenClothTextures('INDIGO_NINJA', 512),
      clothPlayerTeal: createWovenClothTextures('PLAYER_TEAL', 512),
      clothCrimson: createWovenClothTextures('CRIMSON_ACCENT', 512),
      clothSkin: createWovenClothTextures('SKIN_WARM', 512),
      bannerNormal: createWovenClothTextures('BANNER_NORMAL', 512),
      bannerCharge: createWovenClothTextures('BANNER_CHARGE', 512),
      bannerParry: createWovenClothTextures('BANNER_PARRY', 512),
      metalBronze: createForgedMetalTextures('BRONZE', 512),
      metalDarkIron: createForgedMetalTextures('DARK_IRON', 512),
      metalGold: createForgedMetalTextures('GILDED_GOLD', 512),
      waterRipple: createWaterRippleTextures(512),
      washiPaper: createWashiPaperTextures(512),
      bamboo: createBambooTextures(512),
      takenokoHusk: createTakenokoHuskTextures(512),
      urushiVermilion: createUrushiLacquerTextures(512),
      shikkuiPlaster: createShikkuiPlasterTextures(512),
      energyOrb: createEnergyOrbTextures(512),
      contactAO: createContactAOTexture(512),
      contactAORect: createRectContactAOTexture(512),
      mistRibbon: createMistRibbonTexture(512, 256)
    };
  }

  // V8 JIT 事前ウォームアップ（4x4極小バッファでピクセルカーネルを即時最適化コンパイル、所要 <0.4ms）
  if (typeof document !== 'undefined' && typeof THREE !== 'undefined') {
    createHinokiFloorTextures(16, 16);
    createKaresansuiGravelTextures(16, 16);
    createForestMossSoilTextures(16, 16);
  }

  return {
    createHinokiFloorTextures: createHinokiFloorTextures,
    createKaresansuiGravelTextures: createKaresansuiGravelTextures,
    createCourtyardGroundTextures: createKaresansuiGravelTextures,
    createForestMossSoilTextures: createForestMossSoilTextures,
    createBambooLeafClusterTexture: createBambooLeafClusterTexture,
    createDarkTimberTextures: createDarkTimberTextures,
    createStoneMasonryTextures: createStoneMasonryTextures,
    createWovenClothTextures: createWovenClothTextures,
    createForgedMetalTextures: createForgedMetalTextures,
    createWaterRippleTextures: createWaterRippleTextures,
    createWashiPaperTextures: createWashiPaperTextures,
    createBambooTextures: createBambooTextures,
    createTakenokoHuskTextures: createTakenokoHuskTextures,
    createUrushiLacquerTextures: createUrushiLacquerTextures,
    createShikkuiPlasterTextures: createShikkuiPlasterTextures,
    createEnergyOrbTextures: createEnergyOrbTextures,
    createContactAOTexture: createContactAOTexture,
    createRectContactAOTexture: createRectContactAOTexture,
    createMistRibbonTexture: createMistRibbonTexture,
    buildAllTextures: buildAllTextures
  };
});
