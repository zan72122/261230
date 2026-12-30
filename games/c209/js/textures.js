/**
 * js/textures.js
 * 実行時プロシージャルテクスチャ生成モジュール（sRGB / Linear 色空間厳密分離・異方性フィルタ対応）
 * - 地面（草・土・クローバー・小石）：1024x1024（map / bumpMap / roughnessMap）
 * - 木目（樹皮・加工木）：512x512（map / bumpMap / roughnessMap）
 * - 切り株断面（同心円年輪・心材/辺材・乾燥割れ目）：512x512（map / bumpMap / roughnessMap）
 * - 石畳・石積み（加工石材・暗い目地）：512x512（map / bumpMap / roughnessMap）
 * - 自然岩（層状節理・花崗岩粒子・苔パッチ）：512x512（map / bumpMap / roughnessMap）
 * - 布（織り目・金茶ステッチ茜布）：512x512（map / bumpMap / roughnessMap）
 * - 金属（熱焼けテンパー付きブラッシュド鋼・鏡面寄り真鍮）：512x512（map / bumpMap / roughnessMap）
 * - 水面（波紋・コースティクス）：512x512（map / bumpMap / roughnessMap）
 * - 追加素材（ハムスター毛並み、立体積雲、ひまわり種殻、葉脈、花弁、星結晶、三日月、液体燃料、乗算接触影AO）：すべて 512x512
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  // 決定論的ハッシュ＆2D周期バリューノイズ／FBM／ボロノイ関数
  function hash2(x, y, seed) {
    const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function valueNoise2D(x, y, periodX, periodY, seed) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3.0 - 2.0 * fx);
    const uy = fy * fy * (3.0 - 2.0 * fy);

    const wrap = function (v, p) { return ((v % p) + p) % p; };
    const x0 = wrap(ix, periodX);
    const x1 = wrap(ix + 1, periodX);
    const y0 = wrap(iy, periodY);
    const y1 = wrap(iy + 1, periodY);

    const a = hash2(x0, y0, seed);
    const b = hash2(x1, y0, seed);
    const c = hash2(x0, y1, seed);
    const d = hash2(x1, y1, seed);

    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  function fbm2D(u, v, baseFreq, octaves, seed) {
    let sum = 0.0;
    let amp = 0.5;
    let freq = baseFreq;
    let norm = 0.0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * valueNoise2D(u * freq, v * freq, freq, freq, seed + i * 19);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  function worley2D(u, v, cells, seed) {
    const x = u * cells;
    const y = v * cells;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let minD1 = 9.0;
    let minD2 = 9.0;
    let cellId = 0;

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = (((ix + dx) % cells) + cells) % cells;
        const cy = (((iy + dy) % cells) + cells) % cells;
        const px = ix + dx + 0.18 + 0.64 * hash2(cx, cy, seed);
        const py = iy + dy + 0.18 + 0.64 * hash2(cx, cy, seed + 41);
        const dist = Math.hypot(x - px, y - py);
        if (dist < minD1) {
          minD2 = minD1;
          minD1 = dist;
          cellId = hash2(cx, cy, seed + 97);
        } else if (dist < minD2) {
          minD2 = dist;
        }
      }
    }
    return { d1: minD1, edge: minD2 - minD1, id: cellId };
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
   * 斜め奥の地面・石畳のボケを防ぐ異方性フィルタリング (anisotropy = 8) を設定する。
   */
  function wrapTexture(canvas, repeatX, repeatY, isColorMap) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    tex.encoding = isColorMap ? THREE.sRGBEncoding : THREE.LinearEncoding;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  function buildMapTrio(size, repeatX, repeatY, pixelFn) {
    const colCanvas = makeCanvas(size);
    const bumpCanvas = makeCanvas(size);
    const roughCanvas = makeCanvas(size);

    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(size, size);
    const bumpImg = bumpCtx.createImageData(size, size);
    const roughImg = roughCtx.createImageData(size, size);

    const cd = colImg.data;
    const bd = bumpImg.data;
    const rd = roughImg.data;

    const out = { r: 128, g: 128, b: 128, bump: 128, rough: 180 };
    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        pixelFn(u, v, x, y, out);
        const idx = (y * size + x) * 4;
        cd[idx] = clampByte(out.r);
        cd[idx + 1] = clampByte(out.g);
        cd[idx + 2] = clampByte(out.b);
        cd[idx + 3] = 255;

        const bVal = clampByte(out.bump);
        bd[idx] = bVal;
        bd[idx + 1] = bVal;
        bd[idx + 2] = bVal;
        bd[idx + 3] = 255;

        const rVal = clampByte(out.rough);
        rd[idx] = rVal;
        rd[idx + 1] = rVal;
        rd[idx + 2] = rVal;
        rd[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      colCanvas: colCanvas,
      bumpCanvas: bumpCanvas,
      roughCanvas: roughCanvas,
      map: wrapTexture(colCanvas, repeatX, repeatY, true),
      bumpMap: wrapTexture(bumpCanvas, repeatX, repeatY, false),
      roughnessMap: wrapTexture(roughCanvas, repeatX, repeatY, false)
    };
  }

  // 境界をまたいでシームレスにキャンバス描画するための9近傍ラップヘルパー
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

  // 1. 地面（草・土・クローバー・小石）プロシージャルテクスチャ (1024x1024, repeat 14x14)
  function createGrassSoilTexture(size) {
    const sz = size || 1024;
    const trio = buildMapTrio(sz, 14, 14, function (u, v, x, y, out) {
      const macro = fbm2D(u, v, 4, 4, 11);
      const tuft = fbm2D(u, v, 14, 3, 29);
      const micro = fbm2D(u, v, 36, 3, 37);
      const blade = valueNoise2D(u * 112, v * 56, 112, 56, 73);
      const soilMask = smoothstep(0.37, 0.24, macro * 0.72 + tuft * 0.28);

      // 根元の深い暗緑 RGB(22, 62, 20) から陽の当たる若草色 RGB(118, 176, 48) までの広い明暗・彩度幅
      const grassMix = Math.max(0.0, Math.min(1.0, macro * 0.46 + tuft * 0.32 + blade * 0.32 - 0.06));
      const grassR = lerp(22, 118, grassMix) + (micro - 0.5) * 14;
      const grassG = lerp(62, 176, grassMix) + (micro - 0.5) * 18;
      const grassB = lerp(20, 48, grassMix) + (blade - 0.5) * 10;

      // 湿り気のある豊かな赤褐色土粒
      const soilR = 76 + micro * 46 + tuft * 14;
      const soilG = 50 + micro * 32 + tuft * 10;
      const soilB = 30 + micro * 20 + tuft * 6;

      out.r = lerp(grassR, soilR, soilMask);
      out.g = lerp(grassG, soilG, soilMask);
      out.b = lerp(grassB, soilB, soilMask);
      out.bump = lerp(55 + blade * 135 + tuft * 45, 38 + micro * 92, soilMask);
      // 草部 roughness: 190〜232、湿った土粒部 roughness: 148〜185
      const grassRough = 190 + (1.0 - blade) * 26 + (1.0 - tuft) * 16;
      const soilRough = 148 + micro * 37;
      out.rough = lerp(grassRough, soilRough, soilMask);
    });

    const ctx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    const rCtx = trio.roughCanvas.getContext('2d');

    // (a) 草ブレード 3,600本（暗緑シェード層と明緑ハイライト層の2層重ね）
    ctx.lineCap = 'round';
    bCtx.lineCap = 'round';
    for (let i = 0; i < 3600; i++) {
      const bx = hash2(i, 1, 101) * sz;
      const by = hash2(i, 2, 101) * sz;
      const len = 8.0 + hash2(i, 3, 101) * 10.0; // 8〜18px
      const lw = 1.2 + hash2(i, 6, 101) * 1.0;   // 1.2〜2.2px
      const tilt = (hash2(i, 4, 101) - 0.5) * 11.0;
      const isHighlight = hash2(i, 5, 101) > 0.46;

      const colStyle = isHighlight
        ? 'rgba(136, 196, 62, 0.46)'
        : 'rgba(16, 48, 18, 0.55)';
      const bumpStyle = isHighlight
        ? 'rgba(232, 232, 232, 0.36)'
        : 'rgba(42, 42, 42, 0.32)';

      drawWrapped(sz, 22, bx, by, function (wx, wy) {
        ctx.strokeStyle = colStyle;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(wx, wy);
        ctx.quadraticCurveTo(wx + tilt * 0.45, wy - len * 0.55, wx + tilt, wy - len);
        ctx.stroke();

        bCtx.strokeStyle = bumpStyle;
        bCtx.lineWidth = lw;
        bCtx.beginPath();
        bCtx.moveTo(wx, wy);
        bCtx.quadraticCurveTo(wx + tilt * 0.45, wy - len * 0.55, wx + tilt, wy - len);
        bCtx.stroke();
      });
    }

    // (b) 三つ葉クローバー小葉パッチ 320組
    for (let c = 0; c < 320; c++) {
      const cx = hash2(c, 1, 131) * sz;
      const cy = hash2(c, 2, 131) * sz;
      const leafR = 3.0 + hash2(c, 3, 131) * 2.4;
      const baseRot = hash2(c, 4, 131) * Math.PI * 2.0;
      const bright = hash2(c, 5, 131);

      drawWrapped(sz, 14, cx, cy, function (wx, wy) {
        for (let k = 0; k < 3; k++) {
          const ang = baseRot + (k * Math.PI * 2.0) / 3.0;
          const lx = wx + Math.cos(ang) * (leafR * 0.92);
          const ly = wy + Math.sin(ang) * (leafR * 0.92);

          // 葉下の微小な暗緑落ち影
          ctx.fillStyle = 'rgba(14, 42, 16, 0.45)';
          ctx.beginPath();
          ctx.arc(lx + 0.8, ly + 1.0, leafR * 0.72, 0, Math.PI * 2);
          ctx.fill();

          // クローバー小葉本体
          ctx.fillStyle = bright > 0.5
            ? 'rgba(86, 158, 44, 0.62)'
            : 'rgba(42, 108, 34, 0.62)';
          ctx.beginPath();
          ctx.arc(lx, ly, leafR * 0.68, 0, Math.PI * 2);
          ctx.fill();

          // 小葉の淡い斑紋リング
          ctx.strokeStyle = 'rgba(164, 214, 88, 0.32)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.arc(lx, ly, leafR * 0.36, 0, Math.PI * 2);
          ctx.stroke();

          bCtx.fillStyle = 'rgba(218, 218, 218, 0.42)';
          bCtx.beginPath();
          ctx.arc(lx, ly, leafR * 0.62, 0, Math.PI * 2);
          bCtx.arc(lx, ly, leafR * 0.62, 0, Math.PI * 2);
          bCtx.fill();
        }
      });
    }

    // (c) 小石粒 180個（湿った土粒感と微細なハイライト）
    for (let p = 0; p < 180; p++) {
      const px = hash2(p, 1, 163) * sz;
      const py = hash2(p, 2, 163) * sz;
      const pr = 1.6 + hash2(p, 3, 163) * 2.4;
      const tone = 104 + Math.floor(hash2(p, 4, 163) * 44);

      drawWrapped(sz, 10, px, py, function (wx, wy) {
        ctx.fillStyle = 'rgba(24, 20, 14, 0.48)';
        ctx.beginPath();
        ctx.arc(wx + 0.9, wy + 1.0, pr, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(' + (tone + 8) + ',' + (tone + 2) + ',' + (tone - 10) + ', 0.72)';
        ctx.beginPath();
        ctx.arc(wx, wy, pr * 0.88, 0, Math.PI * 2);
        ctx.fill();

        bCtx.fillStyle = 'rgba(242, 242, 242, 0.52)';
        bCtx.beginPath();
        bCtx.arc(wx, wy, pr * 0.85, 0, Math.PI * 2);
        bCtx.fill();

        rCtx.fillStyle = 'rgba(154, 154, 154, 0.65)';
        rCtx.beginPath();
        rCtx.arc(wx, wy, pr, 0, Math.PI * 2);
        rCtx.fill();
      });
    }

    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    trio.roughnessMap.needsUpdate = true;
    return trio;
  }

  // 2. 木目（樹皮・加工木枠）プロシージャルテクスチャ (512x512)
  function createWoodTexture(size, isCarvedTimber) {
    const sz = size || 512;
    return buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const warp = fbm2D(u, v, 4, 4, isCarvedTimber ? 211 : 151);
      const grainFreq = isCarvedTimber ? 16.0 : 26.0;
      const ring = 0.5 + 0.5 * Math.sin((u * grainFreq + warp * 4.2) * Math.PI * 2.0);
      const fineFiber = valueNoise2D(u * 128, v * 22, 128, 22, 193);
      const crevice = Math.pow(ring, isCarvedTimber ? 1.55 : 2.8);

      if (isCarvedTimber) {
        // 温かみのある琥珀〜栗色の加工木材
        out.r = 108 + crevice * 76 + fineFiber * 18;
        out.g = 62 + crevice * 52 + fineFiber * 12;
        out.b = 28 + crevice * 24 + fineFiber * 8;
        out.bump = 92 + crevice * 118 + fineFiber * 34;
        out.rough = 148 + (1.0 - crevice) * 56;
      } else {
        // 深い溝の暗部を持つマットな樹皮
        out.r = 52 + crevice * 74 + fineFiber * 14;
        out.g = 32 + crevice * 46 + fineFiber * 9;
        out.b = 18 + crevice * 24 + fineFiber * 5;
        out.bump = 32 + crevice * 188 + fineFiber * 28;
        out.rough = 204 + (1.0 - crevice) * 42;
      }
    });
  }

  // 2b. 切り株断面専用テクスチャ（同心円年輪22重・心材/辺材・樹皮外縁・放射乾燥割れ目3本：512x512）
  function createWoodEndGrainTexture(size) {
    const sz = size || 512;
    const crackAngles = [0.42, 2.38, 4.55];
    const crackLengths = [0.41, 0.36, 0.39];

    return buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const dx = u - 0.5;
      const dy = v - 0.5;
      const rawR = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const warp = fbm2D(u, v, 6, 4, 257);
      const rayGrain = valueNoise2D((ang / (Math.PI * 2) + 0.5) * 96, rawR * 24, 96, 24, 271);

      const r = Math.max(0.0, rawR + (warp - 0.5) * 0.036);
      // 22重の同心円年輪
      const ringWave = 0.5 + 0.5 * Math.cos(r * 22.0 * Math.PI * 2.0 * 2.15);
      const lateWood = Math.pow(1.0 - ringWave, 2.4);

      // 心材 RGB(132, 78, 40) から明るい辺材 RGB(206, 158, 98) への遷移
      const sapMix = smoothstep(0.11, 0.38, r);
      let baseR = lerp(132, 206, sapMix) - lateWood * 38 + (rayGrain - 0.5) * 16;
      let baseG = lerp(78, 158, sapMix) - lateWood * 30 + (rayGrain - 0.5) * 12;
      let baseB = lerp(40, 98, sapMix) - lateWood * 20 + (rayGrain - 0.5) * 8;
      let bumpVal = 152 - lateWood * 62 + rayGrain * 22;
      let roughVal = 186 + lateWood * 34;

      // 中心から放射状に走る乾燥割れ目3本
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
        baseR = lerp(baseR, 36, cm);
        baseG = lerp(baseG, 20, cm);
        baseB = lerp(baseB, 11, cm);
        bumpVal = lerp(bumpVal, 18, cm);
        roughVal = lerp(roughVal, 238, cm);
      }

      // 外周 r > 0.44 の暗い樹皮縁 RGB(58, 34, 18)
      const barkRim = smoothstep(0.425, 0.455, r);
      if (barkRim > 0.0) {
        const barkRoughNoise = valueNoise2D(u * 48, v * 48, 48, 48, 283);
        baseR = lerp(baseR, 58 + (barkRoughNoise - 0.5) * 18, barkRim);
        baseG = lerp(baseG, 34 + (barkRoughNoise - 0.5) * 12, barkRim);
        baseB = lerp(baseB, 18 + (barkRoughNoise - 0.5) * 8, barkRim);
        bumpVal = lerp(bumpVal, 75 + barkRoughNoise * 95, barkRim);
        roughVal = lerp(roughVal, 224, barkRim);
      }

      out.r = baseR;
      out.g = baseG;
      out.b = baseB;
      out.bump = bumpVal;
      out.rough = roughVal;
    });
  }

  // 3. 石・レンガ（加工石畳・石積み）プロシージャルテクスチャ (512x512)
  function createStoneMasonryTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 3, 3, function (u, v, x, y, out) {
      const w = worley2D(u, v, 7, 307);
      const grit = fbm2D(u, v, 24, 4, 331);
      const speckle = valueNoise2D(u * 96, v * 96, 96, 96, 353);
      const mortar = w.edge < 0.072 ? Math.pow(1.0 - w.edge / 0.072, 0.75) : 0.0;
      const bevelShade = smoothstep(0.05, 0.16, w.edge);

      const stoneTone = (88 + w.id * 56 + grit * 38 + (speckle - 0.5) * 26) * (0.82 + 0.18 * bevelShade);
      const warmTint = (w.id - 0.45) * 22;

      const sr = stoneTone + warmTint;
      const sg = stoneTone - 2;
      const sb = stoneTone - warmTint * 0.65 - 6;

      // 目地は引き締まった深暗灰褐色 RGB(36, 34, 32)
      out.r = sr * (1.0 - mortar) + 36 * mortar;
      out.g = sg * (1.0 - mortar) + 34 * mortar;
      out.b = sb * (1.0 - mortar) + 32 * mortar;
      out.bump = (1.0 - mortar) * (120 + bevelShade * 45 + grit * 75) + mortar * 16;
      out.rough = 154 + grit * 60 + mortar * 38;
    });
  }

  // 3b. 自然岩専用テクスチャ（層状節理ストラタ縞・花崗岩粒子・苔地衣類パッチ：512x512）
  function createNaturalRockTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const fbm = fbm2D(u, v, 5, 4, 367);
      const micro = fbm2D(u, v, 28, 3, 379);
      const mineral = valueNoise2D(u * 128, v * 128, 128, 128, 389);
      const fracture = worley2D(u, v, 5, 397);

      // 層状の節理（ストラタ縞）
      const strataWave = Math.sin((v * 9.0 + fbm * 2.8) * Math.PI);
      const strataLedge = 0.5 + 0.5 * strataWave;
      const crack = Math.max(
        smoothstep(0.08, 0.01, Math.abs(strataWave)),
        smoothstep(0.055, 0.008, fracture.edge) * 0.85
      );

      // 暗部クラック RGB(42, 44, 48) 〜 岩肌 RGB(138, 134, 126)
      const rockMix = Math.max(0.0, Math.min(1.0, strataLedge * 0.45 + fbm * 0.35 + micro * 0.25));
      const speckle = (mineral > 0.76 ? 18 : mineral < 0.22 ? -16 : 0);
      let rr = lerp(68, 138, rockMix) + speckle;
      let rg = lerp(68, 134, rockMix) + speckle;
      let rb = lerp(70, 126, rockMix) + speckle * 0.85;

      // 上面寄りの苔・地衣類パッチ RGB(84, 112, 58)
      const mossNoise = fbm2D(u + 0.23, v + 0.11, 7, 3, 401);
      const mossMask = smoothstep(0.54, 0.72, mossNoise + (1.0 - v) * 0.24) * (1.0 - crack);
      rr = lerp(rr, 84 + (micro - 0.5) * 18, mossMask);
      rg = lerp(rg, 112 + (micro - 0.5) * 24, mossMask);
      rb = lerp(rb, 58 + (micro - 0.5) * 14, mossMask);

      // クラック暗部を引き締める
      rr = lerp(rr, 42, crack);
      rg = lerp(rg, 44, crack);
      rb = lerp(rb, 48, crack);

      out.r = rr;
      out.g = rg;
      out.b = rb;
      out.bump = lerp(110 + strataLedge * 72 + micro * 52, 22, crack);
      // roughness: 168〜238
      out.rough = clampByte(168 + (1.0 - strataLedge) * 34 + mossMask * 26 + crack * 24 + micro * 14);
    });
  }

  // 4. 布（織り目とステッチのある茜色キャンバス布）プロシージャルテクスチャ (512x512)
  function createWovenFabricTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 4, 4, function (u, v, x, y, out) {
      const warpThread = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 64);
      const weftThread = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 64);
      const checker = ((Math.floor(u * 64) + Math.floor(v * 64)) % 2 === 0);
      const weave = checker ? warpThread : weftThread;
      const fold = fbm2D(u, v, 5, 3, 409);

      const stitchBand = (Math.abs(v - 0.14) < 0.016 || Math.abs(v - 0.86) < 0.016);
      const stitchDash = Math.sin(u * Math.PI * 2 * 18) > 0.15;
      const isStitch = stitchBand && stitchDash;

      if (isStitch) {
        out.r = 232;
        out.g = 186;
        out.b = 82;
        out.bump = 235;
        out.rough = 145;
      } else {
        const shade = 0.58 + weave * 0.28 + fold * 0.18;
        out.r = 186 * shade;
        out.g = 42 * shade;
        out.b = 38 * shade;
        out.bump = 86 + weave * 132;
        out.rough = 208 + (1.0 - weave) * 34;
      }
    });
  }

  // 5. 金属（熱焼けテンパーカラー付きブラッシュド鋼・鏡面寄り真鍮＋リベット継ぎ目：512x512）
  function createBrushedMetalTexture(size, isBrass) {
    const sz = size || 512;
    // 鋼はノズル下端 (v > 0.70) の熱焼けが上下反復しないよう repeatY = 1 に設定
    const repY = isBrass ? 2 : 1;
    const trio = buildMapTrio(sz, 2, repY, function (u, v, x, y, out) {
      const brush = valueNoise2D(u * 156, v * 14, 156, 14, isBrass ? 521 : 503);
      const sheen = 0.5 + 0.5 * Math.sin((v * 2.0 + u * 0.5) * Math.PI * 2.0);
      const patina = fbm2D(u, v, 8, 3, 547);
      const seam = (Math.abs(v - 0.48) < 0.011 || Math.abs(u - 0.5) < 0.010) ? 1.0 : 0.0;

      const base = 0.72 + brush * 0.20 + sheen * 0.12 - patina * 0.10;
      let mr, mg, mb;
      let mRough = 38 + (1.0 - brush) * 32 + patina * 18; // 鏡面寄りの 38〜88

      if (isBrass) {
        mr = 224 * base;
        mg = 172 * base;
        mb = 72 * base;
      } else {
        mr = 178 * base;
        mg = 188 * base;
        mb = 204 * base;

        // 鋼ノズル下端 (v > 0.70)：琥珀 #c98842 → 紫青 #6d5b8c → 煤暗部 #2c3344
        if (v > 0.70) {
          const ht = (v - 0.70) / 0.30;
          let tr, tg, tb;
          if (ht < 0.42) {
            const k = ht / 0.42;
            tr = lerp(mr, 201 * base, k);
            tg = lerp(mg, 136 * base, k);
            tb = lerp(mb, 66 * base, k);
          } else if (ht < 0.76) {
            const k = (ht - 0.42) / 0.34;
            tr = lerp(201 * base, 109 * base, k);
            tg = lerp(136 * base, 91 * base, k);
            tb = lerp(66 * base, 140 * base, k);
          } else {
            const k = (ht - 0.76) / 0.24;
            tr = lerp(109 * base, 44, k);
            tg = lerp(91 * base, 51, k);
            tb = lerp(140 * base, 68, k);
            mRough = lerp(mRough, 152, k);
          }
          mr = tr;
          mg = tg;
          mb = tb;
        }
      }

      out.r = mr * (1.0 - seam * 0.50);
      out.g = mg * (1.0 - seam * 0.50);
      out.b = mb * (1.0 - seam * 0.50);
      out.bump = seam > 0 ? 40 : (132 + brush * 78);
      out.rough = seam > 0 ? 175 : clampByte(mRough);
    });

    // リベット鋲（色・バンプ・粗さ175を同期描画）
    const ctx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    const rCtx = trio.roughCanvas.getContext('2d');
    const rivetCount = 12;
    for (let i = 0; i < rivetCount; i++) {
      const rx = ((i + 0.5) / rivetCount) * sz;
      [sz * 0.44, sz * 0.52].forEach(function (ry) {
        ctx.fillStyle = 'rgba(28, 30, 36, 0.45)';
        ctx.beginPath();
        ctx.arc(rx + 1.0, ry + 1.2, 5.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isBrass ? 'rgba(248, 212, 120, 0.85)' : 'rgba(224, 232, 244, 0.85)';
        ctx.beginPath();
        ctx.arc(rx, ry, 4.6, 0, Math.PI * 2);
        ctx.fill();

        bCtx.fillStyle = 'rgb(246, 246, 246)';
        bCtx.beginPath();
        bCtx.arc(rx, ry, 4.8, 0, Math.PI * 2);
        bCtx.fill();

        rCtx.fillStyle = 'rgb(175, 175, 175)';
        rCtx.beginPath();
        rCtx.arc(rx, ry, 6.2, 0, Math.PI * 2);
        rCtx.fill();
      });
    }
    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    trio.roughnessMap.needsUpdate = true;
    return trio;
  }

  // 6. 水面（波紋と光のコースティクス）プロシージャルテクスチャ (512x512)
  function createWaterRippleTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 3, 3, function (u, v, x, y, out) {
      const w1 = worley2D(u, v, 6, 613);
      const w2 = worley2D(u + 0.37, v + 0.21, 9, 641);
      const wave = 0.5 + 0.25 * Math.sin((u * 6 + v * 4) * Math.PI * 2) + 0.25 * Math.cos((u * 4 - v * 7) * Math.PI * 2);
      const caustic = Math.pow(Math.max(0, 1.0 - Math.min(w1.edge, w2.edge) * 3.5), 2.5);

      out.r = 16 + wave * 24 + caustic * 112;
      out.g = 96 + wave * 44 + caustic * 94;
      out.b = 136 + wave * 44 + caustic * 72;
      out.bump = 92 + wave * 96 + caustic * 62;
      out.rough = 18 + (1.0 - caustic) * 24;
    });
  }

  // 7. 主役ハムスターの毛並みテクスチャ (512x512)
  function createHamsterFurTexture(size, isCreamBelly) {
    const sz = size || 512;
    const trio = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const softCoat = fbm2D(u, v, 8, 4, isCreamBelly ? 719 : 701);
      const strand = valueNoise2D(u * 96, v * 28, 96, 28, 733);
      if (isCreamBelly) {
        out.r = 224 + softCoat * 22 + (strand - 0.5) * 14;
        out.g = 202 + softCoat * 24 + (strand - 0.5) * 14;
        out.b = 168 + softCoat * 22 + (strand - 0.5) * 12;
      } else {
        const dorsalShade = 0.74 + 0.26 * Math.sin(v * Math.PI);
        out.r = (194 + softCoat * 44 + strand * 18) * dorsalShade;
        out.g = (108 + softCoat * 36 + strand * 14) * dorsalShade;
        out.b = (34 + softCoat * 20 + strand * 8) * dorsalShade;
      }
      out.bump = 98 + strand * 118 + softCoat * 36;
      out.rough = 206 + (1.0 - strand) * 38;
    });

    const ctx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    for (let i = 0; i < 2000; i++) {
      const fx = hash2(i, 1, 757) * sz;
      const fy = hash2(i, 2, 757) * sz;
      const flen = 6 + hash2(i, 3, 757) * 10;
      const dx = (hash2(i, 4, 757) - 0.5) * 4;
      ctx.strokeStyle = isCreamBelly
        ? 'rgba(248, 236, 210, 0.36)'
        : (hash2(i, 5, 757) > 0.45 ? 'rgba(240, 158, 66, 0.40)' : 'rgba(122, 58, 16, 0.38)');
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + dx, fy + flen);
      ctx.stroke();

      bCtx.strokeStyle = 'rgba(228, 228, 228, 0.32)';
      bCtx.lineWidth = 1.2;
      bCtx.beginPath();
      bCtx.moveTo(fx, fy);
      bCtx.lineTo(fx + dx, fy + flen);
      bCtx.stroke();
    }
    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    return trio;
  }

  // 8. 立体積雲テクスチャ（上部暖白 RGB(246, 244, 238) 〜 渦谷間の青灰陰影 RGB(154, 174, 204)：512x512）
  function createCloudPuffTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const billow = fbm2D(u, v, 5, 4, 809);
      const w = worley2D(u, v, 5, 823);
      const ridge = Math.pow(Math.max(0.0, 1.0 - w.d1 * 0.92), 1.25);
      const puff = Math.max(0.0, Math.min(1.0, ridge * 0.58 + billow * 0.42));

      out.r = lerp(154, 246, puff);
      out.g = lerp(174, 244, puff);
      out.b = lerp(204, 238, puff);
      out.bump = 76 + puff * 164;
      out.rough = 214 + (1.0 - puff) * 32;
    });
  }

  // 9. ひまわり種シェル＆植物葉脈＆花弁＆星結晶・月面・液体燃料・乗算接触影AO（各512x512）
  function createSunflowerSeedTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 2, 1, function (u, v, x, y, out) {
      const stripe = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 7.0);
      const sharpStripe = Math.pow(stripe, 1.8);
      const grain = valueNoise2D(u * 64, v * 128, 64, 128, 857);
      out.r = 42 + sharpStripe * 176 + grain * 18;
      out.g = 32 + sharpStripe * 154 + grain * 15;
      out.b = 24 + sharpStripe * 116 + grain * 12;
      out.bump = 92 + sharpStripe * 120 + grain * 34;
      out.rough = 112 + (1.0 - sharpStripe) * 68;
    });
  }

  function createFoliageTexture(size, isFlowerPetal) {
    const sz = size || 512;
    return buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const n = fbm2D(u, v, 10, 3, isFlowerPetal ? 881 : 863);
      if (isFlowerPetal) {
        // InstancedMesh.setColorAt（暖白・黄金・珊瑚ピンク）が鮮やかに発色するアイボリー花弁脈テクスチャ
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
        // 葉・草タフト用：Canvas下端(v=1 => UV.y=0 根元)を暗緑、上端(v=0 => UV.y=1 葉先)を明るい若草色にシェーディング
        const tipFactor = 1.0 - v; // 0(根元) .. 1(葉先)
        const midrib = Math.exp(-Math.abs(u - 0.5) * 14.0);
        const sideVein = Math.abs(Math.sin((Math.abs(u - 0.5) * 10.0 - tipFactor * 7.0) * Math.PI));

        out.r = lerp(34, 134, tipFactor * 0.82 + n * 0.18) + sideVein * 14 + midrib * 16;
        out.g = lerp(74, 198, tipFactor * 0.80 + n * 0.20) + sideVein * 20 + midrib * 18;
        out.b = lerp(28, 62, tipFactor * 0.75 + n * 0.25) + sideVein * 6;
        out.bump = 96 + sideVein * 92 + midrib * 52;
        out.rough = 158 + (1.0 - sideVein) * 44;
      }
    });
  }

  function createStarAndMoonTextures(size) {
    const sz = size || 512;
    const star = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const w = worley2D(u, v, 8, 907);
      const sparkle = fbm2D(u, v, 16, 3, 919);
      const facet = 0.65 + (1.0 - w.d1) * 0.35;
      out.r = Math.min(248, 210 * facet + sparkle * 36);
      out.g = Math.min(234, 174 * facet + sparkle * 42);
      out.b = Math.min(188, 78 * facet + sparkle * 48);
      out.bump = 90 + (1.0 - w.d1) * 145;
      out.rough = 46 + w.d1 * 68;
    });

    const moon = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const w = worley2D(u, v, 6, 937);
      const dust = fbm2D(u, v, 12, 4, 947);
      const craterRim = w.d1 < 0.32 ? (0.76 + 0.36 * (w.d1 / 0.32)) : 1.0;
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
    const liquid = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const swirl = fbm2D(u, v, 6, 4, 967);
      const bubble = worley2D(u, v, 9, 977);
      const glow = Math.max(0, 1.0 - bubble.d1 * 1.4);
      out.r = 228 + glow * 26;
      out.g = 148 + swirl * 54 + glow * 38;
      out.b = 24 + glow * 54;
      out.bump = 120 + glow * 100;
      out.rough = 32 + (1.0 - glow) * 42;
    });

    const glass = buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const streak = 0.5 + 0.5 * Math.sin(u * Math.PI * 6);
      const etch = fbm2D(u, v, 10, 2, 991);
      out.r = 216 + streak * 28;
      out.g = 234 + streak * 18;
      out.b = 246 + streak * 8;
      out.bump = 124 + etch * 20;
      out.rough = 12 + etch * 18;
    });

    const feature = buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const sheen = fbm2D(u, v, 8, 2, 997);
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

  /**
   * 乗算合成専用の無彩色ウォームアンバー接触影AOテクスチャ (512x512)
   * 緑の色円盤・alphaMapを全廃し、外縁が純白 #ffffff に完全収束することで境界段差ゼロを実現。
   */
  function createContactAOTexture(size) {
    const sz = size || 512;
    const colCanvas = makeCanvas(sz);
    const cCtx = colCanvas.getContext('2d');

    // 四隅を含む背景全域を純白 #ffffff（乗算単位元 1.0）で初期化
    cCtx.fillStyle = 'rgb(255, 255, 255)';
    cCtx.fillRect(0, 0, sz, sz);

    const half = sz * 0.5;
    const cGrad = cCtx.createRadialGradient(half, half, 0.0, half, half, sz * 0.492);
    cGrad.addColorStop(0.00, 'rgb(58, 48, 42)');
    cGrad.addColorStop(0.28, 'rgb(88, 78, 70)');
    cGrad.addColorStop(0.62, 'rgb(176, 170, 164)');
    cGrad.addColorStop(0.92, 'rgb(244, 243, 241)');
    cGrad.addColorStop(1.00, 'rgb(255, 255, 255)');

    cCtx.fillStyle = cGrad;
    cCtx.fillRect(0, 0, sz, sz);

    const mapTex = new THREE.CanvasTexture(colCanvas);
    mapTex.wrapS = THREE.ClampToEdgeWrapping;
    mapTex.wrapT = THREE.ClampToEdgeWrapping;
    mapTex.encoding = THREE.sRGBEncoding;
    mapTex.anisotropy = 8;
    mapTex.needsUpdate = true;

    return {
      map: mapTex
    };
  }

  function createAllProceduralTextures() {
    const grassSoil = createGrassSoilTexture(1024);          // 地面：1024x1024 (repeat 14x14)
    const woodBark = createWoodTexture(512, false);          // 木目（樹皮）：512x512
    const woodCarved = createWoodTexture(512, true);         // 木目（加工木枠）：512x512
    const woodEndGrain = createWoodEndGrainTexture(512);     // 切り株断面（年輪22重）：512x512
    const stone = createStoneMasonryTexture(512);            // 石畳・石積み：512x512
    const naturalRock = createNaturalRockTexture(512);       // 自然岩（節理・苔）：512x512
    const fabric = createWovenFabricTexture(512);            // 布：512x512
    const metalSteel = createBrushedMetalTexture(512, false);// 金属（熱焼け鋼）：512x512
    const metalBrass = createBrushedMetalTexture(512, true); // 金属（真鍮）：512x512
    const water = createWaterRippleTexture(512);             // 水面：512x512
    const furGold = createHamsterFurTexture(512, false);     // 毛並み（金茶）：512x512
    const furCream = createHamsterFurTexture(512, true);     // 毛並み（白腹）：512x512
    const cloud = createCloudPuffTexture(512);               // 立体積雲：512x512
    const seedShell = createSunflowerSeedTexture(512);       // 種殻：512x512
    const leaf = createFoliageTexture(512, false);           // 葉・草：512x512
    const petal = createFoliageTexture(512, true);           // 花弁：512x512
    const celestial = createStarAndMoonTextures(512);        // 星・月：512x512
    const tankSet = createFuelAndGlassTextures(512);         // 燃料液・ガラス・瞳・ノズル核：512x512
    const contactAO = createContactAOTexture(512);           // 乗算接触影AO：512x512

    return {
      grassSoil: grassSoil,
      woodBark: woodBark,
      woodCarved: woodCarved,
      woodEndGrain: woodEndGrain,
      stone: stone,
      naturalRock: naturalRock,
      fabric: fabric,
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
      contactAO: contactAO
    };
  }

  HamsterJet.Textures = {
    createAllProceduralTextures: createAllProceduralTextures
  };
})(typeof window !== 'undefined' ? window : globalThis);
