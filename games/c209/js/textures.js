/**
 * js/textures.js
 * 実行時プロシージャルテクスチャ生成モジュール
 * - 地面（草・土）：1024x1024（map / bumpMap / roughnessMap）
 * - 木目（樹皮・加工木）：512x512（map / bumpMap / roughnessMap）
 * - 石・レンガ（石畳・自然石）：512x512（map / bumpMap / roughnessMap）
 * - 布（織り布・ハーネス）：512x512（map / bumpMap / roughnessMap）
 * - 金属（ブラッシュド鋼・真鍮）：512x512（map / bumpMap / roughnessMap）
 * - 水面（池の波紋・コースティクス）：512x512（map / bumpMap / roughnessMap）
 * - 追加素材（ハムスター毛並み、立体雲、ひまわり種殻、星結晶、三日月、液体燃料、接触影AO）：すべて 512x512
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  // 決定論的ハッシュ＆2Dバリューノイズ／FBM／ボロノイ関数
  function hash2(x, y, seed) {
    let n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function valueNoise2D(x, y, periodX, periodY, seed) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3.0 - 2.0 * fx);
    const uy = fy * fy * (3.0 - 2.0 * fy);

    const wrap = (v, p) => ((v % p) + p) % p;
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

  function makeCanvas(size) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    return canvas;
  }

  function wrapTexture(canvas, repeatX, repeatY) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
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
      colCanvas,
      bumpCanvas,
      roughCanvas,
      map: wrapTexture(colCanvas, repeatX, repeatY),
      bumpMap: wrapTexture(bumpCanvas, repeatX, repeatY),
      roughnessMap: wrapTexture(roughCanvas, repeatX, repeatY)
    };
  }

  // 1. 地面（草・土）プロシージャルテクスチャ (1024x1024)
  function createGrassSoilTexture(size) {
    const sz = size || 1024;
    const trio = buildMapTrio(sz, 10, 10, function (u, v, x, y, out) {
      const patch = fbm2D(u, v, 6, 4, 11);
      const micro = fbm2D(u, v, 32, 3, 37);
      const blade = valueNoise2D(u * 96, v * 48, 96, 48, 73);
      const soilMask = Math.max(0, Math.min(1, (0.39 - patch) * 4.2));

      // 飽和した豊かな草緑〜深森緑と温かみのある赤土のブレンド（パステル一色・白飛び回避）
      const grassR = 42 + patch * 46 + blade * 28;
      const grassG = 108 + patch * 64 + micro * 32;
      const grassB = 34 + patch * 24 + blade * 14;

      const soilR = 112 + micro * 42;
      const soilG = 78 + micro * 30;
      const soilB = 46 + micro * 18;

      out.r = grassR * (1 - soilMask) + soilR * soilMask;
      out.g = grassG * (1 - soilMask) + soilG * soilMask;
      out.b = grassB * (1 - soilMask) + soilB * soilMask;
      out.bump = (blade * 0.65 + micro * 0.35) * (1 - soilMask * 0.4) * 245;
      out.rough = 175 + soilMask * 48 + (1 - blade) * 28;
    });

    // さらに1024キャンバス上に細密な草ブレードとクローバー小葉を重ね描き
    const ctx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    for (let i = 0; i < 2400; i++) {
      const bx = hash2(i, 1, 101) * sz;
      const by = hash2(i, 2, 101) * sz;
      const len = 7 + hash2(i, 3, 101) * 14;
      const tilt = (hash2(i, 4, 101) - 0.5) * 9;
      const shade = hash2(i, 5, 101);
      ctx.strokeStyle = shade > 0.5
        ? 'rgba(108, 178, 56, 0.48)'
        : 'rgba(28, 86, 32, 0.52)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + tilt * 0.5, by - len * 0.5, bx + tilt, by - len);
      ctx.stroke();

      bCtx.strokeStyle = 'rgba(235, 235, 235, 0.38)';
      bCtx.lineWidth = 1.5;
      bCtx.beginPath();
      bCtx.moveTo(bx, by);
      bCtx.lineTo(bx + tilt, by - len);
      bCtx.stroke();
    }
    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    return trio;
  }

  // 2. 木目（樹皮・加工木枠）プロシージャルテクスチャ (512x512)
  function createWoodTexture(size, isCarvedTimber) {
    const sz = size || 512;
    return buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const warp = fbm2D(u, v, 4, 4, isCarvedTimber ? 211 : 151);
      const grainFreq = isCarvedTimber ? 18.0 : 28.0;
      const ring = 0.5 + 0.5 * Math.sin((u * grainFreq + warp * 4.5) * Math.PI * 2.0);
      const fineFiber = valueNoise2D(u * 120, v * 20, 120, 20, 193);
      const crevice = Math.pow(ring, isCarvedTimber ? 1.6 : 2.6);

      if (isCarvedTimber) {
        // 温かみのある琥珀〜栗色の加工木材
        out.r = 122 + crevice * 68 + fineFiber * 18;
        out.g = 72 + crevice * 46 + fineFiber * 12;
        out.b = 34 + crevice * 22 + fineFiber * 8;
        out.bump = 95 + crevice * 115 + fineFiber * 35;
        out.rough = 138 + (1 - crevice) * 58;
      } else {
        // 深い陰影を持つ樹皮
        out.r = 78 + crevice * 58 + fineFiber * 16;
        out.g = 48 + crevice * 36 + fineFiber * 10;
        out.b = 26 + crevice * 18 + fineFiber * 6;
        out.bump = 45 + crevice * 175 + fineFiber * 30;
        out.rough = 178 + (1 - crevice) * 62;
      }
    });
  }

  // 3. 石・レンガ（石畳・石積み）プロシージャルテクスチャ (512x512)
  function createStoneMasonryTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 3, 3, function (u, v, x, y, out) {
      const w = worley2D(u, v, 7, 307);
      const grit = fbm2D(u, v, 24, 4, 331);
      const speckle = valueNoise2D(u * 96, v * 96, 96, 96, 353);
      const mortar = w.edge < 0.065 ? (1.0 - w.edge / 0.065) : 0.0;

      const stoneTone = 96 + w.id * 52 + grit * 38 + (speckle - 0.5) * 26;
      const warmTint = (w.id - 0.5) * 18;

      const sr = stoneTone + warmTint;
      const sg = stoneTone - 2;
      const sb = stoneTone - warmTint * 0.7 - 6;

      // 目地は暗い深灰褐色で引き締める
      out.r = sr * (1 - mortar) + 52 * mortar;
      out.g = sg * (1 - mortar) + 49 * mortar;
      out.b = sb * (1 - mortar) + 46 * mortar;
      out.bump = (1.0 - mortar) * (145 + grit * 85) + mortar * 24;
      out.rough = 152 + grit * 64 + mortar * 35;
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

      // ステッチライン（金茶色の縫い目）
      const stitchBand = (Math.abs(v - 0.14) < 0.016 || Math.abs(v - 0.86) < 0.016);
      const stitchDash = Math.sin(u * Math.PI * 2 * 18) > 0.15;
      const isStitch = stitchBand && stitchDash;

      if (isStitch) {
        out.r = 232;
        out.g = 186;
        out.b = 82;
        out.bump = 235;
        out.rough = 135;
      } else {
        // 彩度の高い茜〜珊瑚赤と織り目の暗部
        const shade = 0.62 + weave * 0.26 + fold * 0.18;
        out.r = 188 * shade;
        out.g = 46 * shade;
        out.b = 42 * shade;
        out.bump = 90 + weave * 125;
        out.rough = 196 + (1 - weave) * 42;
      }
    });
  }

  // 5. 金属（ブラッシュド鋼・真鍮＋リベット継ぎ目）プロシージャルテクスチャ (512x512)
  function createBrushedMetalTexture(size, isBrass) {
    const sz = size || 512;
    const trio = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const brush = valueNoise2D(u * 140, v * 12, 140, 12, isBrass ? 521 : 503);
      const sheen = 0.5 + 0.5 * Math.sin((v * 2.0 + u * 0.5) * Math.PI * 2);
      const patina = fbm2D(u, v, 8, 3, 547);
      const seam = (Math.abs(v - 0.5) < 0.012 || Math.abs(u - 0.5) < 0.010) ? 1.0 : 0.0;

      const base = 0.68 + brush * 0.22 + sheen * 0.12 - patina * 0.12;
      if (isBrass) {
        out.r = (218 * base) * (1 - seam * 0.45);
        out.g = (166 * base) * (1 - seam * 0.45);
        out.b = (68 * base) * (1 - seam * 0.45);
      } else {
        // ジェットノズル下部にはわずかな熱焼けグラデーションも付与
        const heat = Math.max(0, (v - 0.72) / 0.28);
        out.r = (168 * base + heat * 36) * (1 - seam * 0.45);
        out.g = (178 * base - heat * 12) * (1 - seam * 0.45);
        out.b = (194 * base + heat * 22) * (1 - seam * 0.45);
      }
      out.bump = seam > 0 ? 45 : (130 + brush * 75);
      out.rough = seam > 0 ? 185 : (56 + (1 - brush) * 58 + patina * 32);
    });

    // リベット鋲を縁に沿って描画
    const ctx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    const rivetCount = 12;
    for (let i = 0; i < rivetCount; i++) {
      const rx = ((i + 0.5) / rivetCount) * sz;
      [sz * 0.46, sz * 0.54].forEach(function (ry) {
        ctx.fillStyle = isBrass ? 'rgba(248, 210, 118, 0.75)' : 'rgba(225, 232, 242, 0.75)';
        ctx.beginPath();
        ctx.arc(rx, ry, 5, 0, Math.PI * 2);
        ctx.fill();

        bCtx.fillStyle = 'rgb(245, 245, 245)';
        bCtx.beginPath();
        bCtx.arc(rx, ry, 5, 0, Math.PI * 2);
        bCtx.fill();
      });
    }
    trio.map.needsUpdate = true;
    trio.bumpMap.needsUpdate = true;
    return trio;
  }

  // 6. 水面（波紋と光のコースティクス）プロシージャルテクスチャ (512x512)
  function createWaterRippleTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 3, 3, function (u, v, x, y, out) {
      const w1 = worley2D(u, v, 6, 613);
      const w2 = worley2D(u + 0.37, v + 0.21, 9, 641);
      const wave = 0.5 + 0.25 * Math.sin((u * 6 + v * 4) * Math.PI * 2) + 0.25 * Math.cos((u * 4 - v * 7) * Math.PI * 2);
      const caustic = Math.pow(Math.max(0, 1.0 - Math.min(w1.edge, w2.edge) * 3.4), 2.4);

      out.r = 22 + wave * 28 + caustic * 115;
      out.g = 112 + wave * 48 + caustic * 92;
      out.b = 158 + wave * 46 + caustic * 70;
      out.bump = 90 + wave * 95 + caustic * 65;
      out.rough = 26 + (1.0 - caustic) * 32;
    });
  }

  // 7. 主役ハムスターの毛並みテクスチャ (512x512)
  function createHamsterFurTexture(size, isCreamBelly) {
    const sz = size || 512;
    const trio = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const softCoat = fbm2D(u, v, 8, 4, isCreamBelly ? 719 : 701);
      const strand = valueNoise2D(u * 90, v * 26, 90, 26, 733);
      if (isCreamBelly) {
        out.r = 226 + softCoat * 22 + (strand - 0.5) * 14;
        out.g = 205 + softCoat * 24 + (strand - 0.5) * 14;
        out.b = 172 + softCoat * 22 + (strand - 0.5) * 12;
      } else {
        // 彩度のあるゴールデンアンバー〜シナモンブラウン
        const dorsalShade = 0.78 + 0.22 * Math.sin(v * Math.PI);
        out.r = (196 + softCoat * 42 + strand * 18) * dorsalShade;
        out.g = (112 + softCoat * 34 + strand * 14) * dorsalShade;
        out.b = (38 + softCoat * 20 + strand * 8) * dorsalShade;
      }
      out.bump = 105 + strand * 110 + softCoat * 35;
      out.rough = 192 + (1 - strand) * 44;
    });

    const ctx = trio.colCanvas.getContext('2d');
    const bCtx = trio.bumpCanvas.getContext('2d');
    for (let i = 0; i < 1800; i++) {
      const fx = hash2(i, 1, 757) * sz;
      const fy = hash2(i, 2, 757) * sz;
      const flen = 6 + hash2(i, 3, 757) * 10;
      const dx = (hash2(i, 4, 757) - 0.5) * 4;
      ctx.strokeStyle = isCreamBelly
        ? 'rgba(250, 238, 214, 0.36)'
        : (hash2(i, 5, 757) > 0.45 ? 'rgba(242, 162, 72, 0.38)' : 'rgba(136, 68, 20, 0.34)');
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + dx, fy + flen);
      ctx.stroke();

      bCtx.strokeStyle = 'rgba(225, 225, 225, 0.28)';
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

  // 8. 立体雲テクスチャ（白飛びしない藍白〜暖白の陰影渦巻き：512x512）
  function createCloudPuffTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const billow = fbm2D(u, v, 5, 4, 809);
      const w = worley2D(u, v, 5, 823);
      const puff = Math.max(0, 1.0 - w.d1 * 0.85) * 0.55 + billow * 0.45;
      // 純白255ベタ塗りを避け、青空の反射を含む豊かな立体陰影を持たせる
      out.r = 192 + puff * 46;
      out.g = 204 + puff * 40;
      out.b = 224 + puff * 24;
      out.bump = 90 + puff * 145;
      out.rough = 205 + (1 - puff) * 38;
    });
  }

  // 9. ひまわり種シェル＆植物葉脈＆花弁＆星結晶・月面・液体燃料・接触影AO（各512x512）
  function createSunflowerSeedTexture(size) {
    const sz = size || 512;
    return buildMapTrio(sz, 2, 1, function (u, v, x, y, out) {
      const stripe = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 7.0);
      const sharpStripe = Math.pow(stripe, 1.8);
      const grain = valueNoise2D(u * 64, v * 128, 64, 128, 857);
      out.r = 54 + sharpStripe * 168 + grain * 18;
      out.g = 42 + sharpStripe * 148 + grain * 15;
      out.b = 32 + sharpStripe * 110 + grain * 12;
      out.bump = 95 + sharpStripe * 115 + grain * 35;
      out.rough = 118 + (1 - sharpStripe) * 65;
    });
  }

  function createFoliageTexture(size, isFlowerPetal) {
    const sz = size || 512;
    return buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const vein = Math.abs(Math.sin((u * 8 + v * 6) * Math.PI));
      const n = fbm2D(u, v, 10, 3, isFlowerPetal ? 881 : 863);
      if (isFlowerPetal) {
        const radial = Math.hypot(u - 0.5, v - 0.5) * 2.0;
        const centerGlow = Math.max(0, 1.0 - radial * 1.4);
        out.r = 228 - radial * 24 + n * 18;
        out.g = 118 + centerGlow * 95 + n * 22;
        out.b = 52 + (1 - centerGlow) * 44;
        out.bump = 115 + vein * 85;
        out.rough = 148 + n * 48;
      } else {
        out.r = 46 + n * 42 + vein * 18;
        out.g = 128 + n * 54 + vein * 24;
        out.b = 38 + n * 22;
        out.bump = 100 + vein * 110;
        out.rough = 156 + (1 - vein) * 48;
      }
    });
  }

  function createStarAndMoonTextures(size) {
    const sz = size || 512;
    const star = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const w = worley2D(u, v, 8, 907);
      const sparkle = fbm2D(u, v, 16, 3, 919);
      const facet = 0.65 + (1.0 - w.d1) * 0.35;
      out.r = Math.min(246, 208 * facet + sparkle * 36);
      out.g = Math.min(232, 172 * facet + sparkle * 42);
      out.b = Math.min(185, 76 * facet + sparkle * 48);
      out.bump = 90 + (1.0 - w.d1) * 145;
      out.rough = 52 + w.d1 * 72;
    });

    const moon = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const w = worley2D(u, v, 6, 937);
      const dust = fbm2D(u, v, 12, 4, 947);
      const craterRim = w.d1 < 0.32 ? (0.78 + 0.35 * (w.d1 / 0.32)) : 1.0;
      out.r = (212 + dust * 28) * craterRim;
      out.g = (192 + dust * 26) * craterRim;
      out.b = (132 + dust * 24) * craterRim;
      out.bump = (95 + dust * 85) * craterRim;
      out.rough = 142 + dust * 62;
    });

    return { star, moon };
  }

  function createFuelAndGlassTextures(size) {
    const sz = size || 512;
    const liquid = buildMapTrio(sz, 2, 2, function (u, v, x, y, out) {
      const swirl = fbm2D(u, v, 6, 4, 967);
      const bubble = worley2D(u, v, 9, 977);
      const glow = Math.max(0, 1.0 - bubble.d1 * 1.4);
      out.r = 224 + glow * 28;
      out.g = 146 + swirl * 54 + glow * 38;
      out.b = 26 + glow * 54;
      out.bump = 120 + glow * 100;
      out.rough = 36 + (1 - glow) * 44;
    });

    const glass = buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const streak = 0.5 + 0.5 * Math.sin(u * Math.PI * 6);
      const etch = fbm2D(u, v, 10, 2, 991);
      out.r = 205 + streak * 32;
      out.g = 226 + streak * 22;
      out.b = 242 + streak * 10;
      out.bump = 124 + etch * 24;
      out.rough = 18 + etch * 26;
    });

    const feature = buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const sheen = fbm2D(u, v, 8, 2, 997);
      out.r = 34 + sheen * 18;
      out.g = 26 + sheen * 14;
      out.b = 24 + sheen * 14;
      out.bump = 128 + sheen * 18;
      out.rough = 28 + sheen * 32;
    });

    const nozzleCore = buildMapTrio(sz, 1, 1, function (u, v, x, y, out) {
      const r = Math.hypot(u - 0.5, v - 0.5) * 2.0;
      const core = Math.max(0, 1.0 - r);
      out.r = 180 + core * 72;
      out.g = 72 + Math.pow(core, 1.5) * 164;
      out.b = 20 + Math.pow(core, 2.4) * 150;
      out.bump = 128 + core * 90;
      out.rough = 40;
    });

    return { liquid, glass, feature, nozzleCore };
  }

  // 接地部の接触影（AO相当の暗がりデカール）512x512
  function createContactAOTexture(size) {
    const sz = size || 512;
    const colCanvas = makeCanvas(sz);
    const alphaCanvas = makeCanvas(sz);
    const cCtx = colCanvas.getContext('2d');
    const aCtx = alphaCanvas.getContext('2d');

    const cGrad = cCtx.createRadialGradient(sz * 0.5, sz * 0.5, sz * 0.04, sz * 0.5, sz * 0.5, sz * 0.49);
    cGrad.addColorStop(0.0, '#07110d');
    cGrad.addColorStop(0.55, '#102019');
    cGrad.addColorStop(1.0, '#182c22');
    cCtx.fillStyle = cGrad;
    cCtx.fillRect(0, 0, sz, sz);

    const aGrad = aCtx.createRadialGradient(sz * 0.5, sz * 0.5, sz * 0.03, sz * 0.5, sz * 0.5, sz * 0.49);
    aGrad.addColorStop(0.0, 'rgba(255,255,255,0.86)');
    aGrad.addColorStop(0.42, 'rgba(200,200,200,0.52)');
    aGrad.addColorStop(0.76, 'rgba(90,90,90,0.18)');
    aGrad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    aCtx.fillStyle = '#000000';
    aCtx.fillRect(0, 0, sz, sz);
    aCtx.fillStyle = aGrad;
    aCtx.fillRect(0, 0, sz, sz);

    return {
      map: wrapTexture(colCanvas, 1, 1),
      alphaMap: wrapTexture(alphaCanvas, 1, 1)
    };
  }

  function createAllProceduralTextures() {
    const grassSoil = createGrassSoilTexture(1024); // 地面：1024x1024
    const woodBark = createWoodTexture(512, false); // 木目（樹皮）：512x512
    const woodCarved = createWoodTexture(512, true); // 木目（加工木枠）：512x512
    const stone = createStoneMasonryTexture(512); // 石・レンガ：512x512
    const fabric = createWovenFabricTexture(512); // 布：512x512
    const metalSteel = createBrushedMetalTexture(512, false); // 金属（鋼）：512x512
    const metalBrass = createBrushedMetalTexture(512, true); // 金属（真鍮）：512x512
    const water = createWaterRippleTexture(512); // 水面：512x512
    const furGold = createHamsterFurTexture(512, false); // 毛並み（金茶）：512x512
    const furCream = createHamsterFurTexture(512, true); // 毛並み（白腹）：512x512
    const cloud = createCloudPuffTexture(512); // 立体雲：512x512
    const seedShell = createSunflowerSeedTexture(512); // 種殻：512x512
    const leaf = createFoliageTexture(512, false); // 葉：512x512
    const petal = createFoliageTexture(512, true); // 花弁：512x512
    const celestial = createStarAndMoonTextures(512); // 星・月：512x512
    const tankSet = createFuelAndGlassTextures(512); // 液体燃料・ガラス・瞳・ノズル核：512x512
    const contactAO = createContactAOTexture(512); // 接触影AO：512x512

    return {
      grassSoil,
      woodBark,
      woodCarved,
      stone,
      fabric,
      metalSteel,
      metalBrass,
      water,
      furGold,
      furCream,
      cloud,
      seedShell,
      leaf,
      petal,
      star: celestial.star,
      moon: celestial.moon,
      liquid: tankSet.liquid,
      glass: tankSet.glass,
      feature: tankSet.feature,
      nozzleCore: tankSet.nozzleCore,
      contactAO
    };
  }

  HamsterJet.Textures = {
    createAllProceduralTextures: createAllProceduralTextures
  };
})(typeof window !== 'undefined' ? window : globalThis);
