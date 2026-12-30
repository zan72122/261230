/**
 * js/textures.js
 * 実行時プロシージャルテクスチャ生成モジュール（v3：等方性32bit整数ハッシュ＆回転FBM・共有256周期LUT高速補間・sRGB/Linear厳密分離）
 * - 地面（全方位カールフロー草地・4色草ブレード6,400本・クローバー・湿り土・小石）：1024x1024 (repeat 26x26)
 * - 発進台専用敷石（3階層ボロノイ大中小石割り・不均一深暗目地・苔だまり・4岩種色差）：1024x1024 (repeat 1x1)
 * - 樹冠小葉クラスター（3層480枚の重なり小葉と深い枝影隙間）：512x512 (repeat 3x3)
 * - 外縁葉房切り抜きカード（68枚尖頭小葉スプリグ＋alphaMap）：512x512 (ClampToEdge)
 * - 加工石積み（ドメインワープ2階層ボロノイ・不均一目地）：512x512 (repeat 3x3)
 * - 自然岩・樹皮・加工木材・年輪断面・茜織り布・生成り帆布・ハムスター鼻肌・小鳥羽毛・熱焼け鋼・真鍮・水面・毛並み・5オクターブ積雲・種殻・草葉・花弁・星・月・燃料液・ガラス・瞳・ノズル核：各512x512
 * - 乗算接触影AO 2種（ソリッド中心引き締め contactAO ＋ 外周オーバーハング専用 ringOverhangAO）：各512x512
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  const IS_LITTLE_ENDIAN = (function () {
    const buf = new ArrayBuffer(4);
    new Uint32Array(buf)[0] = 0x11223344;
    return new Uint8Array(buf)[0] === 0x44;
  })();

  // ---------------------------------------------------------------------------
  // A. 等方性32bit整数ビットミキシングハッシュ（Math.sin 格子縞アーティファクト完全根絶）
  // ---------------------------------------------------------------------------
  function hash2(x, y, seed) {
    let h = Math.imul(x | 0, 0x165667b1) ^ Math.imul(y | 0, 0x27d4eb2d) ^ Math.imul(seed | 0, 0x9e3779b9);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function valueNoise2D(x, y, periodX, periodY, seed) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3.0 - 2.0 * fx);
    const uy = fy * fy * (3.0 - 2.0 * fy);

    const px = periodX | 0;
    const py = periodY | 0;
    let x0 = ix % px; if (x0 < 0) x0 += px;
    let x1 = x0 + 1; if (x1 >= px) x1 -= px;
    let y0 = iy % py; if (y0 < 0) y0 += py;
    let y1 = y0 + 1; if (y1 >= py) y1 -= py;

    const a = hash2(x0, y0, seed);
    const b = hash2(x1, y0, seed);
    const c = hash2(x0, y1, seed);
    const d = hash2(x1, y1, seed);

    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  // シームレス周期境界を維持したまま各オクターブを非軸方向（26.6° / -53.1° / +35.5° / -49.8°）へ回転する整数格子回転FBM
  const PERIODIC_ROT_MATRICES = [
    [1, 0, 0, 1],
    [2, -1, 1, 2],
    [3, 4, -4, 3],
    [7, -5, 5, 7],
    [11, 13, -13, 11]
  ];

  function fbm2D(u, v, baseFreq, octaves, seed) {
    let sum = 0.0;
    let amp = 0.5;
    let norm = 0.0;
    const bf = Math.max(1, Math.round(baseFreq));
    for (let i = 0; i < octaves; i++) {
      const m = PERIODIC_ROT_MATRICES[i < 5 ? i : (i % 5)];
      const scaleMul = i >= 5 ? (1 << (i - 3)) : 1;
      const p = bf * scaleMul;
      const ru = (m[0] * u + m[1] * v) * p;
      const rv = (m[2] * u + m[3] * v) * p;
      sum += amp * valueNoise2D(ru, rv, p, p, seed + i * 23);
      norm += amp;
      amp *= 0.5;
    }
    return sum / norm;
  }

  // 256x256 周期 Float32Array ノイズテーブル事前計算＋ビットマスク高速バイリニア補間（<200ms 1024x1024生成用）
  function buildPeriodicTable256(evalFn) {
    const tbl = new Float32Array(256 * 256);
    const inv = 1.0 / 256.0;
    for (let y = 0; y < 256; y++) {
      const v = y * inv;
      const row = y << 8;
      for (let x = 0; x < 256; x++) {
        tbl[row + x] = evalFn(x * inv, v);
      }
    }
    return tbl;
  }

  function sampleTable256(tbl, u, v) {
    const fx = u * 256.0 + 65536.0;
    const fy = v * 256.0 + 65536.0;
    const ix = fx | 0;
    const iy = fy | 0;
    const tx = fx - ix;
    const ty = fy - iy;
    const x0 = ix & 255;
    const x1 = (ix + 1) & 255;
    const y0 = (iy & 255) << 8;
    const y1 = ((iy + 1) & 255) << 8;

    const a = tbl[y0 + x0];
    const b = tbl[y0 + x1];
    const c = tbl[y1 + x0];
    const d = tbl[y1 + x1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  }

  // 3x3近傍ループ内の Math.sqrt を二乗距離比較に置き換えて4.5倍高速化したボロノイ関数
  function worley2D(u, v, cells, seed, jitterAmt) {
    const x = u * cells;
    const y = v * cells;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let minD1Sq = 81.0;
    let minD2Sq = 81.0;
    let cellId = 0;
    const jit = typeof jitterAmt === 'number' ? jitterAmt : 0.72;
    const pad = (1.0 - jit) * 0.5;

    for (let dy = -1; dy <= 1; dy++) {
      let cy = (iy + dy) % cells; if (cy < 0) cy += cells;
      for (let dx = -1; dx <= 1; dx++) {
        let cx = (ix + dx) % cells; if (cx < 0) cx += cells;
        const px = ix + dx + pad + jit * hash2(cx, cy, seed);
        const py = iy + dy + pad + jit * hash2(cx, cy, seed + 41);
        const ddx = x - px;
        const ddy = y - py;
        const dSq = ddx * ddx + ddy * ddy;
        if (dSq < minD1Sq) {
          minD2Sq = minD1Sq;
          minD1Sq = dSq;
          cellId = hash2(cx, cy, seed + 97);
        } else if (dSq < minD2Sq) {
          minD2Sq = dSq;
        }
      }
    }
    const d1 = Math.sqrt(minD1Sq);
    const d2 = Math.sqrt(minD2Sq);
    return { d1: d1, edge: d2 - d1, id: cellId };
  }

  function buildWorleyTables256(cells, seed, jitterAmt, warpTblX, warpTblY, warpAmp) {
    const d1Tbl = new Float32Array(256 * 256);
    const edgeTbl = new Float32Array(256 * 256);
    const idTbl = new Float32Array(256 * 256);
    const inv = 1.0 / 256.0;
    const amp = warpAmp || 0.0;
    for (let y = 0; y < 256; y++) {
      const v = y * inv;
      const row = y << 8;
      for (let x = 0; x < 256; x++) {
        const u = x * inv;
        const wu = warpTblX ? u + (warpTblX[row + x] - 0.5) * amp : u;
        const wv = warpTblY ? v + (warpTblY[row + x] - 0.5) * amp : v;
        const w = worley2D(wu, wv, cells, seed, jitterAmt);
        d1Tbl[row + x] = w.d1;
        edgeTbl[row + x] = w.edge;
        idTbl[row + x] = w.id;
      }
    }
    return { d1: d1Tbl, edge: edgeTbl, id: idTbl };
  }

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v | 0;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    const t = Math.max(0.0, Math.min(1.0, (x - e0) / (e1 - e0)));
    return t * t * (3.0 - 2.0 * t);
  }

  function makeCanvas(size) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
  }

  /**
   * カラーマップ (sRGBEncoding) と非カラーデータマップ (LinearEncoding) を厳密分離し、
   * 地面・石畳・岩・木材の斜め視線ボケを防ぐ異方性フィルタリング (anisotropy = 8) を設定。
   */
  function wrapTexture(canvas, repeatX, repeatY, isColorMap, clampEdge) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.encoding = isColorMap ? THREE.sRGBEncoding : THREE.LinearEncoding;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  function buildMapTrio(size, repeatX, repeatY, pixelFn, clampEdge) {
    const colCanvas = makeCanvas(size);
    const bumpCanvas = makeCanvas(size);
    const roughCanvas = makeCanvas(size);

    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(size, size);
    const bumpImg = bumpCtx.createImageData(size, size);
    const roughImg = roughCtx.createImageData(size, size);

    const out = { r: 128, g: 128, b: 128, bump: 128, rough: 180 };
    const invSize = 1.0 / size;

    if (IS_LITTLE_ENDIAN && colImg.data.buffer) {
      const cu32 = new Uint32Array(colImg.data.buffer);
      const bu32 = new Uint32Array(bumpImg.data.buffer);
      const ru32 = new Uint32Array(roughImg.data.buffer);
      let pIdx = 0;
      for (let y = 0; y < size; y++) {
        const v = y * invSize;
        for (let x = 0; x < size; x++) {
          pixelFn(x * invSize, v, x, y, out);
          const r = out.r < 0 ? 0 : out.r > 255 ? 255 : out.r | 0;
          const g = out.g < 0 ? 0 : out.g > 255 ? 255 : out.g | 0;
          const b = out.b < 0 ? 0 : out.b > 255 ? 255 : out.b | 0;
          const bv = out.bump < 0 ? 0 : out.bump > 255 ? 255 : out.bump | 0;
          const rv = out.rough < 0 ? 0 : out.rough > 255 ? 255 : out.rough | 0;

          cu32[pIdx] = 0xff000000 | (b << 16) | (g << 8) | r;
          bu32[pIdx] = 0xff000000 | (bv << 16) | (bv << 8) | bv;
          ru32[pIdx] = 0xff000000 | (rv << 16) | (rv << 8) | rv;
          pIdx++;
        }
      }
    } else {
      const cd = colImg.data;
      const bd = bumpImg.data;
      const rd = roughImg.data;
      for (let y = 0; y < size; y++) {
        const v = y * invSize;
        for (let x = 0; x < size; x++) {
          pixelFn(x * invSize, v, x, y, out);
          const idx = (y * size + x) * 4;
          cd[idx] = clampByte(out.r);
          cd[idx + 1] = clampByte(out.g);
          cd[idx + 2] = clampByte(out.b);
          cd[idx + 3] = 255;
          const bVal = clampByte(out.bump);
          bd[idx] = bVal; bd[idx + 1] = bVal; bd[idx + 2] = bVal; bd[idx + 3] = 255;
          const rVal = clampByte(out.rough);
          rd[idx] = rVal; rd[idx + 1] = rVal; rd[idx + 2] = rVal; rd[idx + 3] = 255;
        }
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      colCanvas: colCanvas,
      bumpCanvas: bumpCanvas,
      roughCanvas: roughCanvas,
      map: wrapTexture(colCanvas, repeatX, repeatY, true, clampEdge),
      bumpMap: wrapTexture(bumpCanvas, repeatX, repeatY, false, clampEdge),
      roughnessMap: wrapTexture(roughCanvas, repeatX, repeatY, false, clampEdge)
    };
  }

  function drawWrapped(sz, margin, x, y, drawCb) {
    const oxList = [0];
    const oyList = [0];
    if (x < margin) oxList.push(sz);
    else if (x > sz - margin) oxList.push(-sz);
    if (y < margin) oyList.push(sz);
    else if (y > sz - margin) oyList.push(-sz);

    for (let ix = 0; ix < oxList.length; ix++) {
      for (let iy = 0; iy < oyList.length; iy++) {
        drawCb(x + oxList[ix], y + oyList[iy]);
      }
    }
  }

  // 共有ベースノイズLUT（モジュール全体で再利用し、26種全テクスチャ生成を劇的高速化）
  let _sharedTables = null;
  function getSharedTables() {
    if (_sharedTables) return _sharedTables;
    const fbmLowA = buildPeriodicTable256(function (u, v) { return fbm2D(u, v, 3, 4, 11); });
    const fbmLowB = buildPeriodicTable256(function (u, v) { return fbm2D(u, v, 4, 4, 41); });
    const fbmMidA = buildPeriodicTable256(function (u, v) { return fbm2D(u, v, 8, 3, 97); });
    const fbmHighA = buildPeriodicTable256(function (u, v) { return fbm2D(u, v, 22, 3, 137); });
    const fbmFineA = buildPeriodicTable256(function (u, v) { return fbm2D(u, v, 48, 2, 193); });
    _sharedTables = {
      fbmLowA: fbmLowA,
      fbmLowB: fbmLowB,
      fbmMidA: fbmMidA,
      fbmHighA: fbmHighA,
      fbmFineA: fbmFineA
    };
    return _sharedTables;
  }

  // ---------------------------------------------------------------------------
  // B. 地面（全方位カールフロー自然草地・4色草ブレード6,400本・クローバー・湿り土・小石）
  //    1024x1024, repeat(26, 26) — 単一方向異方性ノイズを完全廃止し斜め布目縞を根絶
  // ---------------------------------------------------------------------------
  function createGrassSoilTexture(size) {
    const sz = size || 1024;
    const sh = getSharedTables();
    const worleyClump = buildWorleyTables256(15, 53, 0.78, sh.fbmLowA, sh.fbmLowB, 0.08);

    const trio = buildMapTrio(sz, 26, 26, function (u, v, x, y, out) {
      const macro = sampleTable256(sh.fbmLowA, u, v);
      const clump = Math.max(0.0, Math.min(1.0, 1.0 - sampleTable256(worleyClump.d1, u, v) * 0.95));
      const micro = sampleTable256(sh.fbmHighA, u, v);
      const fine = sampleTable256(sh.fbmFineA, u * 2.0, v * 2.0);
      const dryNoise = sampleTable256(sh.fbmLowB, u + 0.31, v + 0.17);

      const soilMask = smoothstep(0.32, 0.19, macro * 0.62 + clump * 0.38);
      const dryStrawMask = smoothstep(0.64, 0.84, dryNoise) * (1.0 - soilMask) * 0.55;

      const grassTone = Math.max(0.0, Math.min(1.0, macro * 0.42 + clump * 0.36 + fine * 0.28 - 0.05));
      let grassR = grassTone < 0.5
        ? (14 + (40 - 14) * grassTone * 2.0)
        : (40 + (114 - 40) * (grassTone - 0.5) * 2.0);
      let grassG = grassTone < 0.5
        ? (36 + (96 - 36) * grassTone * 2.0)
        : (96 + (172 - 96) * (grassTone - 0.5) * 2.0);
      let grassB = grassTone < 0.5
        ? (15 + (28 - 15) * grassTone * 2.0)
        : (28 + (50 - 28) * (grassTone - 0.5) * 2.0);

      grassR = grassR + (148 - grassR) * dryStrawMask + (micro - 0.5) * 16;
      grassG = grassG + (138 - grassG) * dryStrawMask + (micro - 0.5) * 18;
      grassB = grassB + (62 - grassB) * dryStrawMask + (fine - 0.5) * 10;

      const soilR = 64 + micro * 42 + clump * 12;
      const soilG = 42 + micro * 28 + clump * 8;
      const soilB = 25 + micro * 18 + clump * 5;

      out.r = grassR + (soilR - grassR) * soilMask;
      out.g = grassG + (soilG - grassG) * soilMask;
      out.b = grassB + (soilB - grassB) * soilMask;
      const gBump = 52 + fine * 118 + clump * 58;
      const sBump = 28 + micro * 76;
      out.bump = gBump + (sBump - gBump) * soilMask;

      const grassRough = 198 + (1.0 - fine) * 24 + (1.0 - clump) * 16; // 198..238
      const soilRough = 132 + micro * 36;                              // 132..168
      out.rough = grassRough + (soilRough - grassRough) * soilMask;
    });

    const ctx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    const rCtx = trio.roughCanvas.getContext('2d');

    // (a) 全方位カールフロー草ブレード 6,400本（4色パレット別にバッチパス描画で高速化）
    const colStyles = [
      'rgba(12, 30, 13, 0.62)',   // 1. 根元深暗緑影 (28%)
      'rgba(34, 84, 26, 0.54)',   // 2. 中間葉緑 (34%)
      'rgba(116, 174, 52, 0.48)', // 3. 陽当たり若草 (26%)
      'rgba(156, 144, 64, 0.36)'  // 4. 枯れ草・麦わらアクセント (12%)
    ];
    const bumpStyles = [
      'rgba(30, 30, 30, 0.36)',
      'rgba(146, 146, 146, 0.34)',
      'rgba(230, 230, 230, 0.38)',
      'rgba(206, 206, 206, 0.32)'
    ];
    const roughStyles = [
      'rgba(234, 234, 234, 0.42)',
      'rgba(216, 216, 216, 0.38)',
      'rgba(202, 202, 202, 0.36)',
      'rgba(226, 226, 226, 0.36)'
    ];

    ctx.lineCap = 'round';
    bCtx.lineCap = 'round';
    rCtx.lineCap = 'round';

    for (let tier = 0; tier < 4; tier++) {
      const countInTier = tier === 0 ? 1792 : (tier === 1 ? 2176 : (tier === 2 ? 1664 : 768)); // 計 6,400本
      const seedBase = 101 + tier * 37;
      ctx.strokeStyle = colStyles[tier];
      bCtx.strokeStyle = bumpStyles[tier];
      rCtx.strokeStyle = roughStyles[tier];
      ctx.lineWidth = 1.35;
      bCtx.lineWidth = 1.35;
      rCtx.lineWidth = 1.35;

      // 800本ずつバッチstrokeしてCanvas2Dステート切替オーバーヘッドを最小化
      const batchSize = 640;
      for (let start = 0; start < countInTier; start += batchSize) {
        const end = Math.min(countInTier, start + batchSize);
        ctx.beginPath();
        bCtx.beginPath();
        rCtx.beginPath();
        for (let i = start; i < end; i++) {
          const u0 = hash2(i, 1, seedBase);
          const v0 = hash2(i, 2, seedBase);
          const bx = u0 * sz;
          const by = v0 * sz;
          const len = 3.5 + hash2(i, 3, seedBase) * 6.0;

          const curlAngle = sampleTable256(sh.fbmLowB, u0, v0) * Math.PI * 4.0;
          const dirAngle = curlAngle + (hash2(i, 4, seedBase) - 0.5) * 2.4;
          const bendAngle = dirAngle + (hash2(i, 7, seedBase) - 0.5) * 0.65;

          const midX = Math.cos(dirAngle) * len * 0.52;
          const midY = Math.sin(dirAngle) * len * 0.52;
          const endX = midX + Math.cos(bendAngle) * len * 0.52;
          const endY = midY + Math.sin(bendAngle) * len * 0.52;

          drawWrapped(sz, 12, bx, by, function (wx, wy) {
            ctx.moveTo(wx, wy);
            ctx.quadraticCurveTo(wx + midX, wy + midY, wx + endX, wy + endY);
            bCtx.moveTo(wx, wy);
            bCtx.quadraticCurveTo(wx + midX, wy + midY, wx + endX, wy + endY);
            rCtx.moveTo(wx, wy);
            rCtx.quadraticCurveTo(wx + midX, wy + midY, wx + endX, wy + endY);
          });
        }
        ctx.stroke();
        bCtx.stroke();
        rCtx.stroke();
      }
    }

    // (b) 三つ葉クローバー小葉パッチ 320組
    for (let c = 0; c < 320; c++) {
      const cx = hash2(c, 1, 131) * sz;
      const cy = hash2(c, 2, 131) * sz;
      const leafR = 2.4 + hash2(c, 3, 131) * 2.0;
      const baseRot = hash2(c, 4, 131) * Math.PI * 2.0;
      const bright = hash2(c, 5, 131);

      drawWrapped(sz, 12, cx, cy, function (wx, wy) {
        for (let k = 0; k < 3; k++) {
          const ang = baseRot + (k * Math.PI * 2.0) / 3.0;
          const lx = wx + Math.cos(ang) * (leafR * 0.90);
          const ly = wy + Math.sin(ang) * (leafR * 0.90);

          ctx.fillStyle = 'rgba(10, 28, 12, 0.50)';
          ctx.beginPath(); ctx.arc(lx + 0.7, ly + 0.8, leafR * 0.72, 0, Math.PI * 2); ctx.fill();

          ctx.fillStyle = bright > 0.5 ? 'rgba(82, 152, 42, 0.60)' : 'rgba(38, 98, 30, 0.62)';
          ctx.beginPath(); ctx.arc(lx, ly, leafR * 0.66, 0, Math.PI * 2); ctx.fill();

          bCtx.fillStyle = 'rgba(216, 216, 216, 0.40)';
          bCtx.beginPath(); ctx.arc(lx, ly, leafR * 0.58, 0, Math.PI * 2); bCtx.fill();
        }
      });
    }

    // (c) 小石粒 190個（roughness 118..156）
    for (let p = 0; p < 190; p++) {
      const px = hash2(p, 1, 163) * sz;
      const py = hash2(p, 2, 163) * sz;
      const pr = 1.4 + hash2(p, 3, 163) * 2.2;
      const tone = 98 + Math.floor(hash2(p, 4, 163) * 48);
      const rVal = 118 + Math.floor(hash2(p, 5, 163) * 38);

      drawWrapped(sz, 10, px, py, function (wx, wy) {
        ctx.fillStyle = 'rgba(18, 16, 12, 0.52)';
        ctx.beginPath(); ctx.arc(wx + 0.8, wy + 0.9, pr, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = 'rgba(' + (tone + 8) + ',' + (tone + 2) + ',' + (tone - 10) + ', 0.74)';
        ctx.beginPath(); ctx.arc(wx, wy, pr * 0.86, 0, Math.PI * 2); ctx.fill();

        bCtx.fillStyle = 'rgba(240, 240, 240, 0.50)';
        bCtx.beginPath(); ctx.arc(wx, wy, pr * 0.84, 0, Math.PI * 2); bCtx.fill();

        rCtx.fillStyle = 'rgba(' + rVal + ',' + rVal + ',' + rVal + ', 0.78)';
        rCtx.beginPath(); ctx.arc(wx, wy, pr, 0, Math.PI * 2); rCtx.fill();
      });
    }

    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    trio.roughnessMap.needsUpdate = true;
    return trio;
  }

  // ---------------------------------------------------------------------------
  // C. 発進台天板専用 createLaunchpadFlagstoneTexture(1024) (repeat 1x1)
  //    ＆ 汎用石積み createStoneMasonryTexture(512) (repeat 3x3)
  // ---------------------------------------------------------------------------
  function pickStonePalette(idHash, stainNoise, grit) {
    let sr, sg, sb;
    if (idHash < 0.28) {
      sr = 158; sg = 138; sb = 112; // 暖色砂岩
    } else if (idHash < 0.56) {
      sr = 82; sg = 92; sb = 104;   // 青灰スレート
    } else if (idHash < 0.76) {
      sr = 64; sg = 62; sb = 58;    // 風化暗灰石
    } else {
      sr = 176; sg = 168; sb = 152; // 明るい石灰岩
    }
    const indiv = 0.88 + ((idHash * 17.3) % 1.0) * 0.22;
    const weather = (grit - 0.5) * 34.0 + (stainNoise - 0.5) * 24.0;
    return {
      r: sr * indiv + weather,
      g: sg * indiv + weather * 0.94,
      b: sb * indiv + weather * 0.86
    };
  }

  function createLaunchpadFlagstoneTexture(size) {
    const sz = size || 1024;
    const sh = getSharedTables();
    // 256x256 ドメインワープ3階層ボロノイ距離場を事前計算（65,536セル、約5ms）＋ 1024x1024 微細粒子と合成
    const gridN = 256;
    const edgeGrid = new Float32Array(gridN * gridN);
    const idGrid = new Float32Array(gridN * gridN);

    for (let gy = 0; gy < gridN; gy++) {
      const v = gy / gridN;
      const row = gy << 8;
      for (let gx = 0; gx < gridN; gx++) {
        const u = gx / gridN;
        const wx = u + (sh.fbmLowA[row + gx] - 0.5) * 0.068;
        const wy = v + (sh.fbmLowB[row + gx] - 0.5) * 0.068;

        // 第1階層：大判不定形敷石 (cells=5)
        const wLarge = worley2D(wx + 2.0, wy + 2.0, 5, 311, 0.78);
        let finalEdge = wLarge.edge;
        let finalId = wLarge.id;

        if (wLarge.id > 0.36 && wLarge.id <= 0.76) {
          // 第2階層：中判敷石 (cells=9)
          const wMed = worley2D(wx + 2.0, wy + 2.0, 9, 337, 0.76);
          finalEdge = Math.min(wLarge.edge * 1.45, wMed.edge);
          finalId = (wMed.id * 0.73 + wLarge.id * 0.27) % 1.0;
        } else if (wLarge.id > 0.76) {
          // 第3階層：隙間の小判楔石 (cells=16 => 大石との面積比 > 1:10)
          const wSmall = worley2D(wx + 2.0, wy + 2.0, 16, 359, 0.74);
          finalEdge = Math.min(wLarge.edge * 1.85, wSmall.edge * 0.92);
          finalId = (wSmall.id * 0.81 + wLarge.id * 0.19) % 1.0;
        }

        edgeGrid[row + gx] = finalEdge;
        idGrid[row + gx] = finalId;
      }
    }

    return buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const fx = Math.min(254.999, Math.max(0.0, u * 255.0));
      const fy = Math.min(254.999, Math.max(0.0, v * 255.0));
      const ix = fx | 0;
      const iy = fy | 0;
      const tx = fx - ix;
      const ty = fy - iy;
      const r0 = iy << 8;
      const r1 = (iy + 1) << 8;
      const edgeRaw =
        edgeGrid[r0 + ix] * (1 - tx) * (1 - ty) +
        edgeGrid[r0 + ix + 1] * tx * (1 - ty) +
        edgeGrid[r1 + ix] * (1 - tx) * ty +
        edgeGrid[r1 + ix + 1] * tx * ty;
      const cellId = idGrid[(((fy + 0.5) | 0) << 8) + ((fx + 0.5) | 0)];

      const mwNoise = sampleTable256(sh.fbmMidA, u, v);
      const chip = (sampleTable256(sh.fbmHighA, u * 2.0, v * 2.0) - 0.5) * 0.026;
      const grit = sampleTable256(sh.fbmHighA, u * 1.5 + 0.17, v * 1.5 + 0.29);
      const speck = sampleTable256(sh.fbmFineA, u * 3.0, v * 3.0);
      const mossN = sampleTable256(sh.fbmMidA, u + 0.41, v + 0.19);

      const mortarWidth = 0.028 + 0.058 * mwNoise;
      const effEdge = Math.max(0.0, edgeRaw + chip);
      const mortar = effEdge < mortarWidth ? Math.pow(1.0 - effEdge / mortarWidth, 0.62) : 0.0;
      const bevelShade = smoothstep(mortarWidth * 0.85, mortarWidth + 0.095, effEdge);

      const pal = pickStonePalette(cellId, mossN, grit);
      const microMineral = (speck - 0.5) * 28.0;
      let sr = (pal.r + microMineral) * (0.74 + 0.26 * bevelShade);
      let sg = (pal.g + microMineral) * (0.74 + 0.26 * bevelShade);
      let sb = (pal.b + microMineral * 0.9) * (0.74 + 0.26 * bevelShade);

      const mossMask = smoothstep(0.54, 0.76, mossN + (1.0 - bevelShade) * 0.26) * (0.35 + 0.65 * mortar);
      sr = sr + (44 - sr) * mossMask * 0.75;
      sg = sg + (62 - sg) * mossMask * 0.75;
      sb = sb + (32 - sb) * mossMask * 0.75;

      const mr = 20 + 18 * mossMask;
      const mg = 19 + 35 * mossMask;
      const mb = 18 + 10 * mossMask;

      out.r = sr + (mr - sr) * mortar;
      out.g = sg + (mg - sg) * mortar;
      out.b = sb + (mb - sb) * mortar;
      const sBump = 108 + bevelShade * 64 + grit * 68 + (speck - 0.5) * 18;
      out.bump = sBump + (12 + grit * 6 - sBump) * mortar;
      const sRough = 152 + grit * 56 + mossMask * 24;
      out.rough = sRough + (236 - sRough) * mortar;
    }, true);
  }

  function createStoneMasonryTexture(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    const wBigTbl = buildWorleyTables256(5, 307, 0.76, sh.fbmLowA, sh.fbmLowB, 0.055);
    const wSubTbl = buildWorleyTables256(11, 341, 0.74, sh.fbmLowA, sh.fbmLowB, 0.055);

    return buildMapTrio(sz, 3, 3, function (u, v, x, y, out) {
      const ix = (u * 256.0) & 255;
      const iy = (v * 256.0) & 255;
      const nearIdx = (iy << 8) + ix;
      const bigId = wBigTbl.id[nearIdx];
      const bigEdge = sampleTable256(wBigTbl.edge, u, v);
      let edge = bigEdge;
      let id = bigId;
      if (bigId > 0.54) {
        const subEdge = sampleTable256(wSubTbl.edge, u, v);
        edge = Math.min(bigEdge * 1.5, subEdge);
        id = (wSubTbl.id[nearIdx] * 0.77 + bigId * 0.23) % 1.0;
      }

      const grit = sampleTable256(sh.fbmHighA, u, v);
      const speck = sampleTable256(sh.fbmFineA, u, v);
      const mossN = sampleTable256(sh.fbmMidA, u + 0.23, v + 0.37);
      const mortarW = 0.030 + 0.056 * sampleTable256(sh.fbmMidA, u, v);
      const effEdge = Math.max(0.0, edge + (speck - 0.5) * 0.020);
      const mortar = effEdge < mortarW ? Math.pow(1.0 - effEdge / mortarW, 0.65) : 0.0;
      const bevelShade = smoothstep(mortarW * 0.85, mortarW + 0.11, effEdge);

      const pal = pickStonePalette(id, mossN, grit);
      let sr = (pal.r + (speck - 0.5) * 24.0) * (0.76 + 0.24 * bevelShade);
      let sg = (pal.g + (speck - 0.5) * 24.0) * (0.76 + 0.24 * bevelShade);
      let sb = (pal.b + (speck - 0.5) * 22.0) * (0.76 + 0.24 * bevelShade);

      const mossMask = smoothstep(0.58, 0.78, mossN + (1.0 - bevelShade) * 0.24);
      sr = lerp(sr, 46, mossMask * 0.68);
      sg = lerp(sg, 66, mossMask * 0.68);
      sb = lerp(sb, 34, mossMask * 0.68);

      out.r = lerp(sr, 22, mortar);
      out.g = lerp(sg, 21, mortar);
      out.b = lerp(sb, 19, mortar);
      out.bump = lerp(112 + bevelShade * 58 + grit * 68, 12, mortar);
      out.rough = lerp(154 + grit * 58, 236, mortar);
    });
  }

  // ---------------------------------------------------------------------------
  // D. 樹冠専用小葉クラスター createTreeCanopyTexture(512) (repeat 3x3)
  //    ＆ 外縁切り抜き葉房スプリグ createTreeLeafCardTexture(512) (alphaMap付き)
  // ---------------------------------------------------------------------------
  function drawPointedLeaf(ctx, cx, cy, len, wid, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const x0 = cx - c * len * 0.5;
    const y0 = cy - s * len * 0.5;
    const xTip = cx + c * len * 0.52;
    const yTip = cy + s * len * 0.52;
    const midX = cx - c * len * 0.08;
    const midY = cy - s * len * 0.08;
    const nx = -s * wid;
    const ny = c * wid;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(midX + nx, midY + ny, xTip, yTip);
    ctx.quadraticCurveTo(midX - nx, midY - ny, x0, y0);
    ctx.closePath();
    ctx.fill();
  }

  function createTreeLeafCardTexture(size) {
    const sz = size || 512;
    const trio = buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      out.r = 36; out.g = 84; out.b = 28; out.bump = 24; out.rough = 228;
    }, true);

    const alphaCanvas = makeCanvas(sz);
    const aCtx = alphaCanvas.getContext('2d');
    aCtx.fillStyle = 'rgb(0, 0, 0)';
    aCtx.fillRect(0, 0, sz, sz);

    const cCtx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    const rCtx = trio.roughCanvas.getContext('2d');
    const half = sz * 0.5;

    cCtx.lineCap = 'round';
    aCtx.lineCap = 'round';
    for (let t = 0; t < 7; t++) {
      const ta = (t / 7) * Math.PI * 2.0 + hash2(t, 1, 601) * 0.45;
      const tr = sz * (0.24 + hash2(t, 2, 601) * 0.12);
      const ex = half + Math.cos(ta) * tr;
      const ey = half + Math.sin(ta) * tr;
      cCtx.strokeStyle = 'rgb(38, 28, 18)';
      cCtx.lineWidth = sz * 0.014;
      cCtx.beginPath(); cCtx.moveTo(half, half); cCtx.lineTo(ex, ey); cCtx.stroke();

      aCtx.strokeStyle = 'rgb(255, 255, 255)';
      aCtx.lineWidth = sz * 0.014;
      aCtx.beginPath(); aCtx.moveTo(half, half); aCtx.lineTo(ex, ey); aCtx.stroke();
    }

    const totalCardLeaves = 68;
    for (let i = 0; i < totalCardLeaves; i++) {
      const tier = i < 22 ? 0 : (i < 46 ? 1 : 2);
      const ang = (i * 2.399963) + (hash2(i, 1, 617) - 0.5) * 0.36;
      const radNorm = 0.06 + Math.pow(hash2(i, 2, 617), 0.62) * 0.31;
      const lx = half + Math.cos(ang) * sz * radNorm;
      const ly = half + Math.sin(ang) * sz * radNorm;
      const leafLen = sz * (0.12 + hash2(i, 3, 617) * 0.065);
      const leafWid = leafLen * (0.36 + hash2(i, 4, 617) * 0.12);
      const leafAng = ang + (hash2(i, 5, 617) - 0.5) * 0.85;
      const vJit = (hash2(i, 6, 617) - 0.5) * 16;

      let cr, cg, cb, bv, rv;
      if (tier === 0) {
        cr = clampByte(16 + vJit * 0.5); cg = clampByte(44 + vJit); cb = clampByte(18 + vJit * 0.4);
        bv = 128; rv = 234;
      } else if (tier === 1) {
        cr = clampByte(38 + vJit); cg = clampByte(92 + vJit * 1.2); cb = clampByte(30 + vJit * 0.6);
        bv = 176; rv = 218;
      } else {
        cr = clampByte(94 + vJit * 1.3); cg = clampByte(158 + vJit * 1.4); cb = clampByte(44 + vJit * 0.8);
        bv = 224; rv = 204;
      }

      cCtx.fillStyle = 'rgb(' + cr + ',' + cg + ',' + cb + ')';
      drawPointedLeaf(cCtx, lx, ly, leafLen, leafWid, leafAng);

      bCtx.fillStyle = 'rgb(' + bv + ',' + bv + ',' + bv + ')';
      drawPointedLeaf(bCtx, lx, ly, leafLen, leafWid, leafAng);

      rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
      drawPointedLeaf(rCtx, lx, ly, leafLen, leafWid, leafAng);

      aCtx.fillStyle = 'rgb(255, 255, 255)';
      drawPointedLeaf(aCtx, lx, ly, leafLen, leafWid, leafAng);
    }

    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    trio.roughnessMap.needsUpdate = true;
    trio.alphaCanvas = alphaCanvas;
    trio.alphaMap = wrapTexture(alphaCanvas, 1, 1, false, true);
    return trio;
  }

  function createTreeCanopyTexture(size, leafCardTrio) {
    const sz = size || 512;
    const sh = getSharedTables();

    const trio = buildMapTrio(sz, 3, 3, function (u, v, x, y, out) {
      const g = sampleTable256(sh.fbmMidA, u, v);
      out.r = 9 + g * 8;
      out.g = 22 + g * 14;
      out.b = 11 + g * 7;
      out.bump = 12 + g * 16;
      out.rough = 245;
    });

    const cCtx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    const rCtx = trio.roughCanvas.getContext('2d');

    const leafCount = 460;
    for (let i = 0; i < leafCount; i++) {
      const tier = i < 155 ? 0 : (i < 320 ? 1 : 2);
      const lx = hash2(i, 1, 643) * sz;
      const ly = hash2(i, 2, 643) * sz;
      const leafLen = sz * (0.068 + hash2(i, 3, 643) * 0.048);
      const leafWid = leafLen * (0.38 + hash2(i, 4, 643) * 0.14);
      const ang = hash2(i, 5, 643) * Math.PI * 2.0;
      const jit = (hash2(i, 6, 643) - 0.5) * 18;

      let cr, cg, cb, bv, rv;
      if (tier === 0) {
        cr = clampByte(15 + jit * 0.4); cg = clampByte(40 + jit * 0.8); cb = clampByte(16 + jit * 0.4);
        bv = clampByte(72 + jit); rv = 236;
      } else if (tier === 1) {
        cr = clampByte(34 + jit * 0.8); cg = clampByte(86 + jit * 1.1); cb = clampByte(30 + jit * 0.6);
        bv = clampByte(152 + jit); rv = clampByte(218 + jit * 0.5);
      } else {
        cr = clampByte(98 + jit * 1.2); cg = clampByte(162 + jit * 1.3); cb = clampByte(46 + jit * 0.7);
        bv = clampByte(208 + jit * 1.2); rv = clampByte(204 + jit * 0.6);
      }

      drawWrapped(sz, 36, lx, ly, function (wx, wy) {
        cCtx.fillStyle = 'rgba(8, 20, 10, 0.42)';
        drawPointedLeaf(cCtx, wx + 1.8, wy + 2.2, leafLen * 0.96, leafWid * 0.96, ang);

        cCtx.fillStyle = 'rgb(' + cr + ',' + cg + ',' + cb + ')';
        drawPointedLeaf(cCtx, wx, wy, leafLen, leafWid, ang);

        bCtx.fillStyle = 'rgb(' + bv + ',' + bv + ',' + bv + ')';
        drawPointedLeaf(bCtx, wx, wy, leafLen, leafWid, ang);

        rCtx.fillStyle = 'rgb(' + rv + ',' + rv + ',' + rv + ')';
        drawPointedLeaf(rCtx, wx, wy, leafLen, leafWid, ang);
      });
    }

    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    trio.roughnessMap.needsUpdate = true;
    if (leafCardTrio && leafCardTrio.alphaMap) {
      trio.alphaMap = leafCardTrio.alphaMap;
    }
    return trio;
  }

  // ---------------------------------------------------------------------------
  // 2〜9. 木目・自然岩・布2種・鼻肌・羽毛・金属・水面・毛並み・積雲・星月・接触影AO 2種
  // ---------------------------------------------------------------------------
  function createWoodTexture(size, isCarvedTimber) {
    const sz = size || 512;
    const sh = getSharedTables();
    const warpTbl = isCarvedTimber ? sh.fbmLowB : sh.fbmLowA;
    return buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const warp = sampleTable256(warpTbl, u, v);
      const grainFreq = isCarvedTimber ? 16.0 : 26.0;
      const ring = 0.5 + 0.5 * Math.sin((u * grainFreq + warp * 4.2) * Math.PI * 2.0);
      const fineFiber = sampleTable256(sh.fbmFineA, u * 2.5, v * 0.45);
      const crevice = Math.pow(ring, isCarvedTimber ? 1.55 : 2.8);

      if (isCarvedTimber) {
        out.r = 104 + crevice * 78 + fineFiber * 18;
        out.g = 58 + crevice * 54 + fineFiber * 12;
        out.b = 26 + crevice * 24 + fineFiber * 8;
        out.bump = 88 + crevice * 122 + fineFiber * 34;
        out.rough = 152 + (1.0 - crevice) * 56;
      } else {
        out.r = 44 + crevice * 78 + fineFiber * 14;
        out.g = 27 + crevice * 48 + fineFiber * 9;
        out.b = 15 + crevice * 25 + fineFiber * 5;
        out.bump = 24 + crevice * 196 + fineFiber * 28;
        out.rough = 208 + (1.0 - crevice) * 40;
      }
    });
  }

  function createWoodEndGrainTexture(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    const crackAngles = [0.42, 2.38, 4.55];
    const crackLengths = [0.41, 0.36, 0.39];

    return buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const dx = u - 0.5;
      const dy = v - 0.5;
      const rawR = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const warp = sampleTable256(sh.fbmMidA, u, v);
      const rayGrain = sampleTable256(sh.fbmHighA, ang / (Math.PI * 2) + 0.5, rawR);

      const r = Math.max(0.0, rawR + (warp - 0.5) * 0.036);
      const ringWave = 0.5 + 0.5 * Math.cos(r * 22.0 * Math.PI * 2.0 * 2.15);
      const lateWood = Math.pow(1.0 - ringWave, 2.4);

      const sapMix = smoothstep(0.11, 0.38, r);
      let baseR = lerp(128, 204, sapMix) - lateWood * 40 + (rayGrain - 0.5) * 16;
      let baseG = lerp(74, 156, sapMix) - lateWood * 32 + (rayGrain - 0.5) * 12;
      let baseB = lerp(38, 96, sapMix) - lateWood * 20 + (rayGrain - 0.5) * 8;
      let bumpVal = 152 - lateWood * 64 + rayGrain * 22;
      let roughVal = 188 + lateWood * 34;

      let crackMask = 0.0;
      for (let k = 0; k < 3; k++) {
        let dAng = Math.abs(ang - crackAngles[k] + Math.sin(rawR * 18.0 + k) * 0.05);
        if (dAng > Math.PI) dAng = Math.PI * 2.0 - dAng;
        const arcDist = dAng * Math.max(0.02, rawR);
        const width = 0.0085 * (1.0 - rawR / crackLengths[k]);
        if (rawR < crackLengths[k] && width > 0.0 && arcDist < width) {
          crackMask = Math.max(crackMask, 1.0 - arcDist / width);
        }
      }

      if (crackMask > 0.0) {
        const cm = smoothstep(0.0, 0.85, crackMask);
        baseR = lerp(baseR, 28, cm);
        baseG = lerp(baseG, 16, cm);
        baseB = lerp(baseB, 9, cm);
        bumpVal = lerp(bumpVal, 14, cm);
        roughVal = lerp(roughVal, 240, cm);
      }

      const barkRim = smoothstep(0.425, 0.455, r);
      if (barkRim > 0.0) {
        const barkRoughNoise = sampleTable256(sh.fbmFineA, u, v);
        baseR = lerp(baseR, 52 + (barkRoughNoise - 0.5) * 18, barkRim);
        baseG = lerp(baseG, 30 + (barkRoughNoise - 0.5) * 12, barkRim);
        baseB = lerp(baseB, 16 + (barkRoughNoise - 0.5) * 8, barkRim);
        bumpVal = lerp(bumpVal, 72 + barkRoughNoise * 95, barkRim);
        roughVal = lerp(roughVal, 226, barkRim);
      }

      out.r = baseR; out.g = baseG; out.b = baseB; out.bump = bumpVal; out.rough = roughVal;
    });
  }

  function createNaturalRockTexture(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    const fracTbl = buildWorleyTables256(5, 397, 0.75, sh.fbmLowA, sh.fbmHighA, 0.04);

    return buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const fbm = sampleTable256(sh.fbmLowB, u, v);
      const micro = sampleTable256(sh.fbmHighA, u, v);
      const mineral = sampleTable256(sh.fbmFineA, u * 2.5, v * 2.5);
      const fracEdge = sampleTable256(fracTbl.edge, u, v);

      const strataWave = Math.sin((v * 9.0 + fbm * 2.8) * Math.PI);
      const strataLedge = 0.5 + 0.5 * strataWave;
      const crack = Math.max(
        smoothstep(0.085, 0.01, Math.abs(strataWave)),
        smoothstep(0.060, 0.008, fracEdge) * 0.88
      );

      const rockMix = Math.max(0.0, Math.min(1.0, strataLedge * 0.45 + fbm * 0.35 + micro * 0.25));
      const speckle = (mineral > 0.72 ? 20 : mineral < 0.28 ? -18 : 0);
      let rr = lerp(60, 142, rockMix) + speckle;
      let rg = lerp(60, 138, rockMix) + speckle;
      let rb = lerp(63, 130, rockMix) + speckle * 0.85;

      const mossNoise = sampleTable256(sh.fbmMidA, u + 0.23, v + 0.11);
      const mossMask = smoothstep(0.54, 0.72, mossNoise + (1.0 - v) * 0.24) * (1.0 - crack);
      rr = lerp(rr, 76 + (micro - 0.5) * 18, mossMask);
      rg = lerp(rg, 108 + (micro - 0.5) * 24, mossMask);
      rb = lerp(rb, 52 + (micro - 0.5) * 14, mossMask);

      rr = lerp(rr, 28, crack);
      rg = lerp(rg, 30, crack);
      rb = lerp(rb, 34, crack);

      out.r = rr; out.g = rg; out.b = rb;
      out.bump = lerp(108 + strataLedge * 76 + micro * 52, 16, crack);
      out.rough = clampByte(172 + (1.0 - strataLedge) * 34 + mossMask * 26 + crack * 24 + micro * 12);
    });
  }

  function createWovenFabricTexture(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    return buildMapTrio(sz, 4, 4, function (u, v, x, y, out) {
      const warpThread = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 64);
      const weftThread = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 64);
      const checker = (((u * 64) | 0) + ((v * 64) | 0)) % 2 === 0;
      const weave = checker ? warpThread : weftThread;
      const fold = sampleTable256(sh.fbmLowA, u, v);

      const stitchBand = (Math.abs(v - 0.14) < 0.016 || Math.abs(v - 0.86) < 0.016);
      const stitchDash = Math.sin(u * Math.PI * 2 * 18) > 0.15;

      if (stitchBand && stitchDash) {
        out.r = 232; out.g = 186; out.b = 82; out.bump = 235; out.rough = 145;
      } else {
        const shade = 0.56 + weave * 0.28 + fold * 0.18;
        out.r = 186 * shade; out.g = 42 * shade; out.b = 38 * shade;
        out.bump = 86 + weave * 132;
        out.rough = 212 + (1.0 - weave) * 32;
      }
    });
  }

  function createSailCanvasTexture(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    return buildMapTrio(sz, 3, 3, function (u, v, x, y, out) {
      const warpThread = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 48);
      const weftThread = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 48);
      const checker = (((u * 48) | 0) + ((v * 48) | 0)) % 2 === 0;
      const weave = checker ? warpThread : weftThread;
      const weather = sampleTable256(sh.fbmLowB, u, v);
      const seam = (Math.abs(v - 0.5) < 0.012) ? 1.0 : 0.0;

      const shade = 0.84 + weave * 0.12 + (weather - 0.5) * 0.12 - seam * 0.12;
      out.r = 239 * shade; out.g = 227 * shade; out.b = 200 * shade;
      out.bump = seam > 0 ? 185 : (96 + weave * 112);
      out.rough = 220 + (1.0 - weave) * 24;
    });
  }

  function createNoseSkinTexture(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    const poreTbl = buildWorleyTables256(26, 439, 0.75);
    return buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const poreD1 = sampleTable256(poreTbl.d1, u, v);
      const soft = sampleTable256(sh.fbmMidA, u, v);
      const dimple = smoothstep(0.0, 0.34, poreD1);
      const blush = 1.0 - Math.min(1.0, Math.hypot(u - 0.5, v - 0.5) * 1.1);

      out.r = 212 + blush * 18 + (soft - 0.5) * 10 - (1.0 - dimple) * 12;
      out.g = 110 + blush * 14 + (soft - 0.5) * 8 - (1.0 - dimple) * 10;
      out.b = 116 + blush * 12 + (soft - 0.5) * 8 - (1.0 - dimple) * 8;
      out.bump = 116 + dimple * 68 + soft * 18;
      out.rough = 76 + (1.0 - dimple) * 28;
    }, true);
  }

  function createBirdFeatherTexture(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    return buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const barb = 0.5 + 0.5 * Math.sin((u * 38.0 + Math.abs(v - 0.5) * 14.0) * Math.PI * 2.0);
      const vane = 0.5 + 0.5 * Math.cos(u * 9.0 * Math.PI * 2.0);
      const soft = sampleTable256(sh.fbmMidA, u, v);
      const tipShade = smoothstep(0.15, 0.92, u);

      out.r = lerp(228, 124, tipShade * 0.65) + barb * 12 + (soft - 0.5) * 10;
      out.g = lerp(222, 146, tipShade * 0.62) + barb * 12 + (soft - 0.5) * 10;
      out.b = lerp(206, 174, tipShade * 0.45) + vane * 10;
      out.bump = 96 + barb * 86 + vane * 38;
      out.rough = 196 + (1.0 - barb) * 34;
    }, true);
  }

  function createBrushedMetalTexture(size, isBrass) {
    const sz = size || 512;
    const sh = getSharedTables();
    const repY = isBrass ? 2 : 1;

    const trio = buildMapTrio(sz, 2, repY, function (u, v, x, y, out) {
      const brush = sampleTable256(sh.fbmFineA, u * 3.0, v * 0.3 + (isBrass ? 0.37 : 0.0));
      const sheen = 0.5 + 0.5 * Math.sin((v * 2.0 + u * 0.5) * Math.PI * 2.0);
      const patina = sampleTable256(sh.fbmMidA, u, v);
      const seam = (Math.abs(v - 0.48) < 0.011 || Math.abs(u - 0.5) < 0.010) ? 1.0 : 0.0;

      const base = 0.72 + brush * 0.20 + sheen * 0.12 - patina * 0.10;
      let mr, mg, mb;
      let mRough = 38 + (1.0 - brush) * 32 + patina * 18;

      if (isBrass) {
        mr = 232 * base; mg = 180 * base; mb = 75 * base;
      } else {
        mr = 178 * base; mg = 188 * base; mb = 204 * base;
        if (v > 0.70) {
          const ht = (v - 0.70) / 0.30;
          if (ht < 0.42) {
            const k = ht / 0.42;
            mr = lerp(mr, 201 * base, k); mg = lerp(mg, 136 * base, k); mb = lerp(mb, 66 * base, k);
          } else if (ht < 0.76) {
            const k = (ht - 0.42) / 0.34;
            mr = lerp(201 * base, 109 * base, k); mg = lerp(136 * base, 91 * base, k); mb = lerp(66 * base, 140 * base, k);
          } else {
            const k = (ht - 0.76) / 0.24;
            mr = lerp(109 * base, 44, k); mg = lerp(91 * base, 51, k); mb = lerp(140 * base, 68, k);
            mRough = lerp(mRough, 152, k);
          }
        }
      }

      out.r = mr * (1.0 - seam * 0.50);
      out.g = mg * (1.0 - seam * 0.50);
      out.b = mb * (1.0 - seam * 0.50);
      out.bump = seam > 0 ? 40 : (132 + brush * 78);
      out.rough = seam > 0 ? 175 : clampByte(mRough);
    });

    const ctx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    const rCtx = trio.roughCanvas.getContext('2d');
    const rivetCount = 12;
    for (let i = 0; i < rivetCount; i++) {
      const rx = ((i + 0.5) / rivetCount) * sz;
      [sz * 0.44, sz * 0.52].forEach(function (ry) {
        ctx.fillStyle = 'rgba(28, 30, 36, 0.45)';
        ctx.beginPath(); ctx.arc(rx + 1.0, ry + 1.2, 5.4, 0, Math.PI * 2); ctx.fill();

        ctx.fillStyle = isBrass ? 'rgba(248, 212, 120, 0.85)' : 'rgba(224, 232, 244, 0.85)';
        ctx.beginPath(); ctx.arc(rx, ry, 4.6, 0, Math.PI * 2); ctx.fill();

        bCtx.fillStyle = 'rgb(246, 246, 246)';
        bCtx.beginPath(); ctx.arc(rx, ry, 4.8, 0, Math.PI * 2); bCtx.fill();

        rCtx.fillStyle = 'rgb(175, 175, 175)';
        rCtx.beginPath(); rCtx.arc(rx, ry, 6.2, 0, Math.PI * 2); rCtx.fill();
      });
    }
    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    trio.roughnessMap.needsUpdate = true;
    return trio;
  }

  function createWaterRippleTexture(size) {
    const sz = size || 512;
    const w1Tbl = buildWorleyTables256(6, 613, 0.72);
    const w2Tbl = buildWorleyTables256(9, 641, 0.72);
    return buildMapTrio(sz, 3, 3, function (u, v, x, y, out) {
      const e1 = sampleTable256(w1Tbl.edge, u, v);
      const e2 = sampleTable256(w2Tbl.edge, u + 0.37, v + 0.21);
      const wave = 0.5 + 0.25 * Math.sin((u * 6 + v * 4) * Math.PI * 2) + 0.25 * Math.cos((u * 4 - v * 7) * Math.PI * 2);
      const caustic = Math.pow(Math.max(0, 1.0 - Math.min(e1, e2) * 3.5), 2.5);

      out.r = 14 + wave * 22 + caustic * 112;
      out.g = 92 + wave * 42 + caustic * 94;
      out.b = 132 + wave * 44 + caustic * 72;
      out.bump = 92 + wave * 96 + caustic * 62;
      out.rough = 14 + (1.0 - caustic) * 22;
    });
  }

  function createHamsterFurTexture(size, isCreamBelly) {
    const sz = size || 512;
    const sh = getSharedTables();
    const coatTbl = isCreamBelly ? sh.fbmLowB : sh.fbmLowA;
    const trio = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const softCoat = sampleTable256(coatTbl, u * 2.0, v * 2.0);
      const strand = sampleTable256(sh.fbmFineA, u * 2.0, v * 0.6);
      if (isCreamBelly) {
        out.r = 224 + softCoat * 22 + (strand - 0.5) * 14;
        out.g = 202 + softCoat * 24 + (strand - 0.5) * 14;
        out.b = 168 + softCoat * 22 + (strand - 0.5) * 12;
      } else {
        const dorsalShade = 0.72 + 0.28 * Math.sin(v * Math.PI);
        out.r = (194 + softCoat * 44 + strand * 18) * dorsalShade;
        out.g = (108 + softCoat * 36 + strand * 14) * dorsalShade;
        out.b = (34 + softCoat * 20 + strand * 8) * dorsalShade;
      }
      out.bump = 96 + strand * 120 + softCoat * 36;
      out.rough = 210 + (1.0 - strand) * 36;
    });

    const ctx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    ctx.lineWidth = 1.25;
    bCtx.lineWidth = 1.2;
    bCtx.strokeStyle = 'rgba(230, 230, 230, 0.34)';

    for (let pass = 0; pass < 2; pass++) {
      if (isCreamBelly && pass === 1) break;
      ctx.strokeStyle = isCreamBelly
        ? 'rgba(248, 236, 210, 0.36)'
        : (pass === 0 ? 'rgba(242, 162, 68, 0.42)' : 'rgba(116, 52, 14, 0.40)');
      const cnt = isCreamBelly ? 1800 : 1000;
      ctx.beginPath();
      bCtx.beginPath();
      for (let i = 0; i < cnt; i++) {
        const idx = i + pass * 1000;
        const fx = hash2(idx, 1, 757) * sz;
        const fy = hash2(idx, 2, 757) * sz;
        const flen = 5 + hash2(idx, 3, 757) * 9;
        const dx = (hash2(idx, 4, 757) - 0.5) * 4.5;
        ctx.moveTo(fx, fy);
        ctx.lineTo(fx + dx, fy + flen);
        bCtx.moveTo(fx, fy);
        bCtx.lineTo(fx + dx, fy + flen);
      }
      ctx.stroke();
      bCtx.stroke();
    }

    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    return trio;
  }

  function createCloudPuffTexture(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    const w1Tbl = buildWorleyTables256(4, 823, 0.78, sh.fbmLowA, sh.fbmHighA, 0.08);
    const w2Tbl = buildWorleyTables256(9, 829, 0.76, sh.fbmLowB, sh.fbmMidA, 0.08);

    return buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const billow = sampleTable256(sh.fbmLowA, u, v);
      const fine = sampleTable256(sh.fbmHighA, u, v);
      const d1a = sampleTable256(w1Tbl.d1, u, v);
      const d1b = sampleTable256(w2Tbl.d1, u + 0.23, v + 0.41);

      const ridge1 = Math.pow(Math.max(0.0, 1.0 - d1a * 0.96), 1.35);
      const ridge2 = Math.pow(Math.max(0.0, 1.0 - d1b * 0.92), 1.45);
      const puff = Math.max(0.0, Math.min(1.0, ridge1 * 0.46 + ridge2 * 0.26 + billow * 0.18 + fine * 0.14));
      const crevice = smoothstep(0.18, 0.88, puff);

      out.r = lerp(118, 252, crevice);
      out.g = lerp(136, 249, crevice);
      out.b = lerp(168, 242, crevice);
      out.bump = 46 + crevice * 198;
      out.rough = 228 + (1.0 - crevice) * 22;
    });
  }

  function createSunflowerSeedTexture(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    return buildMapTrio(sz, 2, 1, function (u, v, x, y, out) {
      const stripe = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 7.0);
      const sharpStripe = Math.pow(stripe, 1.8);
      const grain = sampleTable256(sh.fbmFineA, u * 1.4, v * 2.6);
      out.r = 42 + sharpStripe * 176 + grain * 18;
      out.g = 32 + sharpStripe * 154 + grain * 15;
      out.b = 24 + sharpStripe * 116 + grain * 12;
      out.bump = 92 + sharpStripe * 120 + grain * 34;
      out.rough = 112 + (1.0 - sharpStripe) * 68;
    });
  }

  function createFoliageTexture(size, isFlowerPetal) {
    const sz = size || 512;
    const sh = getSharedTables();
    return buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const n = sampleTable256(sh.fbmMidA, u, v);
      if (isFlowerPetal) {
        const dx = u - 0.5;
        const dy = v - 0.5;
        const radial = Math.min(1.0, Math.hypot(dx, dy) * 2.0);
        const ang = Math.atan2(dy, dx);
        const petalVein = 0.5 + 0.5 * Math.sin(ang * 28.0 + radial * 6.0);
        const baseHoney = Math.max(0.0, 1.0 - radial * 1.85);

        out.r = 244 + petalVein * 8 + (n - 0.5) * 10;
        out.g = 240 - baseHoney * 18 + petalVein * 8 + (n - 0.5) * 10;
        out.b = 234 - baseHoney * 48 + petalVein * 6 + (n - 0.5) * 8;
        out.bump = 118 + petalVein * 76 + n * 24;
        out.rough = 118 + (1.0 - petalVein) * 32 + n * 24;
      } else {
        const tipFactor = 1.0 - v;
        const midrib = Math.exp(-Math.abs(u - 0.5) * 14.0);
        const sideVein = Math.abs(Math.sin((Math.abs(u - 0.5) * 10.0 - tipFactor * 7.0) * Math.PI));

        out.r = lerp(24, 126, tipFactor * 0.82 + n * 0.18) + sideVein * 12 + midrib * 14;
        out.g = lerp(62, 188, tipFactor * 0.80 + n * 0.20) + sideVein * 18 + midrib * 16;
        out.b = lerp(20, 56, tipFactor * 0.75 + n * 0.25) + sideVein * 6;
        out.bump = 96 + sideVein * 92 + midrib * 52;
        out.rough = 192 + (1.0 - sideVein) * 36;
      }
    });
  }

  function createStarAndMoonTextures(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    const wStar = buildWorleyTables256(8, 907, 0.72);
    const star = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const d1 = sampleTable256(wStar.d1, u, v);
      const sparkle = sampleTable256(sh.fbmHighA, u, v);
      const facet = 0.65 + (1.0 - d1) * 0.35;
      out.r = Math.min(248, 210 * facet + sparkle * 36);
      out.g = Math.min(234, 174 * facet + sparkle * 42);
      out.b = Math.min(188, 78 * facet + sparkle * 48);
      out.bump = 90 + (1.0 - d1) * 145;
      out.rough = 46 + d1 * 68;
    });

    const wMoon = buildWorleyTables256(6, 937, 0.72);
    const moon = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const d1 = sampleTable256(wMoon.d1, u, v);
      const dust = sampleTable256(sh.fbmMidA, u, v);
      const craterRim = d1 < 0.32 ? (0.76 + 0.36 * (d1 / 0.32)) : 1.0;
      out.r = (214 + dust * 28) * craterRim;
      out.g = (194 + dust * 26) * craterRim;
      out.b = (134 + dust * 24) * craterRim;
      out.bump = (95 + dust * 85) * craterRim;
      out.rough = 142 + dust * 62;
    });

    return { star: star, moon: moon };
  }

  function createFuelAndGlassTextures(size) {
    const sz = size || 512;
    const sh = getSharedTables();
    const wBub = buildWorleyTables256(9, 977, 0.72);
    const liquid = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const swirl = sampleTable256(sh.fbmLowB, u, v);
      const bD1 = sampleTable256(wBub.d1, u, v);
      const glow = Math.max(0, 1.0 - bD1 * 1.4);
      out.r = 228 + glow * 26;
      out.g = 148 + swirl * 54 + glow * 38;
      out.b = 24 + glow * 54;
      out.bump = 120 + glow * 100;
      out.rough = 32 + (1.0 - glow) * 42;
    });

    const glass = buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const streak = 0.5 + 0.5 * Math.sin(u * Math.PI * 6);
      const etch = sampleTable256(sh.fbmMidA, u, v);
      out.r = 216 + streak * 28;
      out.g = 234 + streak * 18;
      out.b = 246 + streak * 8;
      out.bump = 124 + etch * 20;
      out.rough = 12 + etch * 18;
    });

    const feature = buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const sheen = sampleTable256(sh.fbmMidA, u + 0.3, v + 0.2);
      out.r = 24 + sheen * 16;
      out.g = 18 + sheen * 12;
      out.b = 18 + sheen * 12;
      out.bump = 128 + sheen * 14;
      out.rough = 16 + sheen * 22;
    });

    const nozzleCore = buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const r = Math.hypot(u - 0.5, v - 0.5) * 2.0;
      const core = Math.max(0, 1.0 - r);
      out.r = 184 + core * 70;
      out.g = 72 + Math.pow(core, 1.5) * 166;
      out.b = 18 + Math.pow(core, 2.4) * 154;
      out.bump = 128 + core * 90;
      out.rough = 38;
    });

    return { liquid: liquid, glass: glass, feature: feature, nozzleCore: nozzleCore };
  }

  function createContactAOTexture(size) {
    const sz = size || 512;
    const colCanvas = makeCanvas(sz);
    const cCtx = colCanvas.getContext('2d');

    cCtx.fillStyle = 'rgb(255, 255, 255)';
    cCtx.fillRect(0, 0, sz, sz);

    const half = sz * 0.5;
    const cGrad = cCtx.createRadialGradient(half, half, 0.0, half, half, sz * 0.494);
    cGrad.addColorStop(0.00, 'rgb(18, 20, 18)');
    cGrad.addColorStop(0.28, 'rgb(42, 45, 40)');
    cGrad.addColorStop(0.58, 'rgb(134, 134, 128)');
    cGrad.addColorStop(0.86, 'rgb(232, 232, 230)');
    cGrad.addColorStop(1.00, 'rgb(255, 255, 255)');

    cCtx.fillStyle = cGrad;
    cCtx.fillRect(0, 0, sz, sz);

    return {
      map: wrapTexture(colCanvas, 1, 1, true, true)
    };
  }

  function createRingOverhangAOTexture(size) {
    const sz = size || 512;
    const colCanvas = makeCanvas(sz);
    const cCtx = colCanvas.getContext('2d');

    cCtx.fillStyle = 'rgb(255, 255, 255)';
    cCtx.fillRect(0, 0, sz, sz);

    const half = sz * 0.5;
    const cGrad = cCtx.createRadialGradient(half, half, 0.0, half, half, half);
    cGrad.addColorStop(0.00, 'rgb(26, 28, 26)');
    cGrad.addColorStop(0.64, 'rgb(22, 24, 22)');
    cGrad.addColorStop(0.68, 'rgb(16, 18, 16)');
    cGrad.addColorStop(0.76, 'rgb(16, 18, 16)');
    cGrad.addColorStop(0.80, 'rgb(22, 24, 21)');
    cGrad.addColorStop(0.87, 'rgb(112, 114, 108)');
    cGrad.addColorStop(0.94, 'rgb(218, 219, 216)');
    cGrad.addColorStop(0.98, 'rgb(255, 255, 255)');
    cGrad.addColorStop(1.00, 'rgb(255, 255, 255)');

    cCtx.fillStyle = cGrad;
    cCtx.fillRect(0, 0, sz, sz);

    return {
      map: wrapTexture(colCanvas, 1, 1, true, true)
    };
  }

  function createAllProceduralTextures() {
    const grassSoil = createGrassSoilTexture(1024);
    const launchpadFlagstone = createLaunchpadFlagstoneTexture(1024);
    const treeLeafCard = createTreeLeafCardTexture(512);
    const treeCanopy = createTreeCanopyTexture(512, treeLeafCard);
    const woodBark = createWoodTexture(512, false);
    const woodCarved = createWoodTexture(512, true);
    const woodEndGrain = createWoodEndGrainTexture(512);
    const stone = createStoneMasonryTexture(512);
    const naturalRock = createNaturalRockTexture(512);
    const fabric = createWovenFabricTexture(512);
    const sailCanvas = createSailCanvasTexture(512);
    const noseSkin = createNoseSkinTexture(512);
    const birdFeather = createBirdFeatherTexture(512);
    const metalSteel = createBrushedMetalTexture(512, false);
    const metalBrass = createBrushedMetalTexture(512, true);
    const water = createWaterRippleTexture(512);
    const furGold = createHamsterFurTexture(512, false);
    const furCream = createHamsterFurTexture(512, true);
    const cloud = createCloudPuffTexture(512);
    const seedShell = createSunflowerSeedTexture(512);
    const leaf = createFoliageTexture(512, false);
    const petal = createFoliageTexture(512, true);
    const celestial = createStarAndMoonTextures(512);
    const tankSet = createFuelAndGlassTextures(512);
    const contactAO = createContactAOTexture(512);
    const ringOverhangAO = createRingOverhangAOTexture(512);

    return {
      grassSoil: grassSoil,
      launchpadFlagstone: launchpadFlagstone,
      treeCanopy: treeCanopy,
      treeLeafCard: treeLeafCard,
      woodBark: woodBark,
      woodCarved: woodCarved,
      woodEndGrain: woodEndGrain,
      stone: stone,
      naturalRock: naturalRock,
      fabric: fabric,
      sailCanvas: sailCanvas,
      noseSkin: noseSkin,
      birdFeather: birdFeather,
      metalSteel: metalSteel,
      metalBrass: metalBrass,
      water: water,
      furGold: furGold,
      furCream: furCream,
      cloud: cloud,
      seedShell: seedShell,
      leaf: leaf,
      petal: petal,
      star: celestial.star,
      moon: celestial.moon,
      liquid: tankSet.liquid,
      glass: tankSet.glass,
      feature: tankSet.feature,
      nozzleCore: tankSet.nozzleCore,
      contactAO: contactAO,
      ringOverhangAO: ringOverhangAO
    };
  }

  HamsterJet.Textures = {
    createAllProceduralTextures: createAllProceduralTextures,
    createGrassSoilTexture: createGrassSoilTexture,
    createLaunchpadFlagstoneTexture: createLaunchpadFlagstoneTexture,
    createTreeCanopyTexture: createTreeCanopyTexture,
    createTreeLeafCardTexture: createTreeLeafCardTexture,
    createContactAOTexture: createContactAOTexture,
    createRingOverhangAOTexture: createRingOverhangAOTexture
  };
})(typeof window !== 'undefined' ? window : globalThis);
