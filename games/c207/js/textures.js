/*
 * js/textures.js
 * 実行時プロシージャルテクスチャ生成モジュール（全テクスチャ 512x512 以上、地面は 1024x1024）
 * 8種類の素材別生成関数 + 文字に頼らない絵と記号の祈り札イラスト12種 + 封蝋紋章 + 接触影(AO)
 */
(function (global) {
  'use strict';

  // 決定論的擬似乱数と2Dバリューノイズ／FBM
  function hash2D(ix, iy, seed) {
    var n = ix * 374761393 + iy * 668265263 + (seed || 1) * 1442695041;
    n = (n ^ (n >> 13)) * 1274126177;
    return ((n ^ (n >> 16)) >>> 0) / 4294967295;
  }

  function smoothstep(t) {
    return t * t * (3 - 2 * t);
  }

  function valueNoise2D(x, y, seed) {
    var ix = Math.floor(x);
    var iy = Math.floor(y);
    var fx = smoothstep(x - ix);
    var fy = smoothstep(y - iy);
    // タイル境界をシームレスに繋ぐ場合は呼び出し側で周期ラップ可能
    var v00 = hash2D(ix, iy, seed);
    var v10 = hash2D(ix + 1, iy, seed);
    var v01 = hash2D(ix, iy + 1, seed);
    var v11 = hash2D(ix + 1, iy + 1, seed);
    var vx0 = v00 + (v10 - v00) * fx;
    var vx1 = v01 + (v11 - v01) * fx;
    return vx0 + (vx1 - vx0) * fy;
  }

  function tileNoise2D(u, v, freq, seed) {
    var x = u * freq;
    var y = v * freq;
    var ix0 = Math.floor(x);
    var iy0 = Math.floor(y);
    var fx = smoothstep(x - ix0);
    var fy = smoothstep(y - iy0);
    var p = Math.max(1, Math.round(freq));
    var wx0 = ((ix0 % p) + p) % p;
    var wy0 = ((iy0 % p) + p) % p;
    var wx1 = (wx0 + 1) % p;
    var wy1 = (wy0 + 1) % p;
    var v00 = hash2D(wx0, wy0, seed);
    var v10 = hash2D(wx1, wy0, seed);
    var v01 = hash2D(wx0, wy1, seed);
    var v11 = hash2D(wx1, wy1, seed);
    var vx0 = v00 + (v10 - v00) * fx;
    var vx1 = v01 + (v11 - v01) * fx;
    return vx0 + (vx1 - vx0) * fy;
  }

  function fbmTile(u, v, baseFreq, octaves, seed) {
    var sum = 0;
    var amp = 0.5;
    var norm = 0;
    var freq = baseFreq;
    for (var i = 0; i < octaves; i++) {
      sum += tileNoise2D(u, v, freq, seed + i * 31) * amp;
      norm += amp;
      freq *= 2;
      amp *= 0.5;
    }
    return sum / norm;
  }

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function makeTexture(canvas, repeatX, repeatY, isSRGB) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX || 1, repeatY || 1);
    if (isSRGB && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  function makeClampedTexture(canvas, isSRGB) {
    var tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    if (isSRGB && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  // ---------------------------------------------------------------------------
  // 1. 地面（草・土・小道）プロシージャルテクスチャ (1024 x 1024)
  // ---------------------------------------------------------------------------
  function createTerrainGrassSoilTextures() {
    var size = 1024;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var macro = fbmTile(u, v, 6, 4, 101);
        var blade = fbmTile(u, v, 36, 3, 211);
        var micro = tileNoise2D(u, v, 128, 307);

        // 中央付近を通る土の小道と川岸の土味
        var pathCenter = 0.52 + Math.sin(v * Math.PI * 2) * 0.09;
        var distPath = Math.abs(u - pathCenter);
        var soilMask = Math.max(0, Math.min(1, (0.075 - distPath + (macro - 0.5) * 0.04) * 18));

        // 彩度と明暗のある豊かな緑（パステルベタ塗り禁止）
        var gR = 54 + macro * 42 + blade * 24;
        var gG = 116 + macro * 54 + blade * 30;
        var gB = 44 + macro * 24 + blade * 14;

        // 温かみのある赤褐色土壌
        var sR = 126 + macro * 36 + micro * 18;
        var sG = 92 + macro * 28 + micro * 14;
        var sB = 58 + macro * 18 + micro * 10;

        var r = gR * (1 - soilMask) + sR * soilMask;
        var g = gG * (1 - soilMask) + sG * soilMask;
        var b = gB * (1 - soilMask) + sB * soilMask;

        // 野花の小さな色粒
        if (soilMask < 0.2 && micro > 0.965) {
          r = 238; g = 196; b = 68;
        }

        var bumpVal = (blade * 0.65 + micro * 0.35) * (1 - soilMask * 0.35) * 255;
        var roughVal = (175 + (1 - blade) * 55 - soilMask * 20);

        dM[idx] = clampByte(r);
        dM[idx + 1] = clampByte(g);
        dM[idx + 2] = clampByte(b);
        dM[idx + 3] = 255;

        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bumpVal);
        dB[idx + 3] = 255;

        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(roughVal);
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 2, 2, true),
      bumpMap: makeTexture(cBump, 2, 2, false),
      roughnessMap: makeTexture(cRough, 2, 2, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 2. 木目（蜜色オーク／深煎り杉）プロシージャルテクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createWoodGrainTextures(variant) {
    var isDark = variant === 'cedar';
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;

    var baseR = isDark ? 108 : 196;
    var baseG = isDark ? 66 : 138;
    var baseB = isDark ? 38 : 74;
    var seed = isDark ? 409 : 503;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var warp = fbmTile(u, v, 4, 3, seed) * 0.18;
        var ringPhase = (u * 11 + warp * 8) * Math.PI * 2;
        var ring = 0.5 + 0.5 * Math.sin(ringPhase);
        var fiber = tileNoise2D(u * 0.25, v, 64, seed + 17);

        // 板継ぎ目の陰影
        var plankEdge = Math.abs(((u * 4) % 1) - 0.5);
        var groove = plankEdge > 0.485 ? 0.55 : 1.0;

        var shade = (0.76 + ring * 0.26 + (fiber - 0.5) * 0.14) * groove;

        dM[idx] = clampByte(baseR * shade);
        dM[idx + 1] = clampByte(baseG * shade);
        dM[idx + 2] = clampByte(baseB * shade);
        dM[idx + 3] = 255;

        var bVal = clampByte((ring * 120 + fiber * 95) * groove);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
        dB[idx + 3] = 255;

        var rVal = clampByte(132 + (1 - ring) * 65 + (1 - groove) * 50);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = rVal;
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 1, 1, true),
      bumpMap: makeTexture(cBump, 1, 1, false),
      roughnessMap: makeTexture(cRough, 1, 1, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 3. 石・レンガ積み壁プロシージャルテクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createStoneBrickTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;

    var rows = 8;
    var cols = 4;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      var row = Math.floor(v * rows);
      var rowFrac = (v * rows) - row;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var wobble = (fbmTile(u, v, 12, 3, 613) - 0.5) * 0.06;
        var uShift = u + (row % 2) * (0.5 / cols) + wobble;
        var col = Math.floor(uShift * cols);
        var colFrac = (uShift * cols) - col;

        var edgeX = Math.min(colFrac, 1 - colFrac);
        var edgeY = Math.min(rowFrac, 1 - rowFrac);
        var mortar = (edgeX < 0.055 || edgeY < 0.085) ? 1 : 0;

        var cellTone = hash2D(((col % cols) + cols) % cols, row, 619);
        var grain = fbmTile(u, v, 32, 3, 631);

        var r, g, b, bump, rough;
        if (mortar) {
          r = 148 + grain * 24;
          g = 142 + grain * 22;
          b = 132 + grain * 20;
          bump = 45 + grain * 30;
          rough = 228;
        } else {
          var bevel = Math.min(1, Math.min(edgeX / 0.14, edgeY / 0.2));
          var warmShift = (cellTone - 0.5) * 34;
          r = (176 + warmShift + grain * 34) * (0.78 + 0.22 * bevel);
          g = (164 + warmShift * 0.7 + grain * 30) * (0.78 + 0.22 * bevel);
          b = (146 + warmShift * 0.4 + grain * 28) * (0.78 + 0.22 * bevel);
          bump = (135 + grain * 85) * bevel;
          rough = 158 + (1 - grain) * 52;
        }

        dM[idx] = clampByte(r);
        dM[idx + 1] = clampByte(g);
        dM[idx + 2] = clampByte(b);
        dM[idx + 3] = 255;

        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(bump);
        dB[idx + 3] = 255;

        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough);
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 2, 2, true),
      bumpMap: makeTexture(cBump, 2, 2, false),
      roughnessMap: makeTexture(cRough, 2, 2, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 4. 織り布（机ランナー・判子布面・帆・幌）プロシージャルテクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createFabricWovenTextures(palette) {
    var pal = palette || { r: 168, g: 52, b: 64, trimR: 232, trimG: 182, trimB: 84 };
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var warp = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 96);
        var weft = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 96);
        var weave = ((x >> 2) + (y >> 2)) % 2 === 0 ? warp : weft;
        var fold = fbmTile(u, v, 5, 3, 709);

        var border = (v < 0.08 || v > 0.92);
        var stitch = (v > 0.10 && v < 0.118) || (v < 0.90 && v > 0.882);

        var r = pal.r, g = pal.g, b = pal.b;
        if (border || (stitch && ((x >> 3) % 2 === 0))) {
          r = pal.trimR; g = pal.trimG; b = pal.trimB;
        }

        var shade = 0.82 + weave * 0.18 + (fold - 0.5) * 0.16;
        dM[idx] = clampByte(r * shade);
        dM[idx + 1] = clampByte(g * shade);
        dM[idx + 2] = clampByte(b * shade);
        dM[idx + 3] = 255;

        var bump = clampByte(100 + weave * 110 + fold * 35);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bump;
        dB[idx + 3] = 255;

        var rough = clampByte(198 + (1 - weave) * 44);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = rough;
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 2, 2, true),
      bumpMap: makeTexture(cBump, 2, 2, false),
      roughnessMap: makeTexture(cRough, 2, 2, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 5. 金属（鍛金アンティーク真鍮・黄金金具）プロシージャルテクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createMetalBrushedBrassTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var brush = tileNoise2D(u * 0.15, v, 120, 811);
        var hammer = fbmTile(u, v, 14, 3, 823);
        var sheen = 0.78 + brush * 0.18 + (hammer - 0.5) * 0.22;

        dM[idx] = clampByte(226 * sheen);
        dM[idx + 1] = clampByte(174 * sheen);
        dM[idx + 2] = clampByte(74 * sheen);
        dM[idx + 3] = 255;

        var bump = clampByte(110 + hammer * 95 + brush * 40);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bump;
        dB[idx + 3] = 255;

        var rough = clampByte(58 + (1 - hammer) * 56 + (1 - brush) * 28);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = rough;
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 1, 1, true),
      bumpMap: makeTexture(cBump, 1, 1, false),
      roughnessMap: makeTexture(cRough, 1, 1, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 6. 水面（川・水路・港の波紋とコースティクス）プロシージャルテクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createWaterRippleTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var w1 = fbmTile(u, v, 10, 3, 907);
        var w2 = fbmTile(u + 0.37, v + 0.21, 18, 3, 919);
        var caustic = Math.pow(1 - Math.abs(w1 - w2) * 2.2, 3);
        if (caustic < 0 || isNaN(caustic)) caustic = 0;

        var r = 26 + w1 * 26 + caustic * 115;
        var g = 114 + w1 * 48 + caustic * 105;
        var b = 172 + w1 * 44 + caustic * 72;

        dM[idx] = clampByte(r);
        dM[idx + 1] = clampByte(g);
        dM[idx + 2] = clampByte(b);
        dM[idx + 3] = 255;

        var bump = clampByte(90 + (w1 * 0.6 + w2 * 0.4) * 145);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bump;
        dB[idx + 3] = 255;

        var rough = clampByte(28 + (1 - caustic) * 42);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = rough;
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 3, 6, true),
      bumpMap: makeTexture(cBump, 3, 6, false),
      roughnessMap: makeTexture(cRough, 3, 6, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 7. 素焼きテラコッタ瓦屋根プロシージャルテクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createTerracottaTileTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;

    var cols = 10;
    var rows = 8;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      var row = Math.floor(v * rows);
      var rv = (v * rows) - row;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;
        var cu = (u * cols + (row % 2) * 0.5);
        var col = Math.floor(cu);
        var cf = cu - col;

        var arch = Math.sin(cf * Math.PI);
        var overlap = 0.72 + 0.28 * rv;
        var clayNoise = fbmTile(u, v, 24, 3, 953);
        var tileHue = hash2D(((col % cols) + cols) % cols, row, 967);

        var shade = (0.68 + arch * 0.34) * overlap;
        var r = (188 + (tileHue - 0.5) * 32 + clayNoise * 22) * shade;
        var g = (84 + (tileHue - 0.5) * 18 + clayNoise * 14) * shade;
        var b = (52 + (tileHue - 0.5) * 12 + clayNoise * 10) * shade;

        dM[idx] = clampByte(r);
        dM[idx + 1] = clampByte(g);
        dM[idx + 2] = clampByte(b);
        dM[idx + 3] = 255;

        var bump = clampByte((arch * 175 + rv * 55 + clayNoise * 25));
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bump;
        dB[idx + 3] = 255;

        var rough = clampByte(124 + (1 - arch) * 58 + clayNoise * 30);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = rough;
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 2, 2, true),
      bumpMap: makeTexture(cBump, 2, 2, false),
      roughnessMap: makeTexture(cRough, 2, 2, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 8. 葉叢・果樹の樹冠プロシージャルテクスチャ (512 x 512) & 畑土壌テクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createFoliageCanopyTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;
        var leafCluster = fbmTile(u, v, 16, 4, 1013);
        var leafFine = tileNoise2D(u, v, 64, 1021);
        var val = leafCluster * 0.7 + leafFine * 0.3;

        dM[idx] = clampByte(38 + val * 58);
        dM[idx + 1] = clampByte(104 + val * 78);
        dM[idx + 2] = clampByte(46 + val * 36);
        dM[idx + 3] = 255;

        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(75 + val * 165);
        dB[idx + 3] = 255;

        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(150 + (1 - val) * 70);
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 2, 2, true),
      bumpMap: makeTexture(cBump, 2, 2, false),
      roughnessMap: makeTexture(cRough, 2, 2, false)
    };
  }

  function createFarmlandFurrowTextures(isWet) {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;
        var ridge = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 10);
        var clod = fbmTile(u, v, 28, 3, 1103);

        var baseR = isWet ? 78 : 154;
        var baseG = isWet ? 52 : 114;
        var baseB = isWet ? 34 : 70;
        var shade = 0.72 + ridge * 0.28 + (clod - 0.5) * 0.18;

        dM[idx] = clampByte(baseR * shade);
        dM[idx + 1] = clampByte(baseG * shade);
        dM[idx + 2] = clampByte(baseB * shade);
        dM[idx + 3] = 255;

        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(ridge * 175 + clod * 70);
        dB[idx + 3] = 255;

        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(isWet ? (95 + (1 - ridge) * 60) : (205 + (1 - ridge) * 40));
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 1, 1, true),
      bumpMap: makeTexture(cBump, 1, 1, false),
      roughnessMap: makeTexture(cRough, 1, 1, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 9. 光の玉（結晶表面 512 x 512）および封蝋紋章テクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createOrbCrystalTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');

    var grad = ctxM.createRadialGradient(size * 0.38, size * 0.34, 16, size * 0.5, size * 0.5, size * 0.55);
    grad.addColorStop(0, '#FFF8D6');
    grad.addColorStop(0.45, '#FFC947');
    grad.addColorStop(0.85, '#E68A1E');
    grad.addColorStop(1, '#B85A14');
    ctxM.fillStyle = grad;
    ctxM.fillRect(0, 0, size, size);

    // 結晶内部の光脈模様（単色回避）
    for (var i = 0; i < 28; i++) {
      var cx = hash2D(i, 3, 1201) * size;
      var cy = hash2D(i, 7, 1201) * size;
      var rad = 24 + hash2D(i, 11, 1201) * 58;
      var g2 = ctxM.createRadialGradient(cx, cy, 2, cx, cy, rad);
      g2.addColorStop(0, 'rgba(255,250,210,0.45)');
      g2.addColorStop(1, 'rgba(255,190,60,0)');
      ctxM.fillStyle = g2;
      ctxM.beginPath();
      ctxM.arc(cx, cy, rad, 0, Math.PI * 2);
      ctxM.fill();
    }

    ctxB.fillStyle = '#808080';
    ctxB.fillRect(0, 0, size, size);
    for (var j = 0; j < 36; j++) {
      var bx = hash2D(j, 2, 1217) * size;
      var by = hash2D(j, 5, 1217) * size;
      var br = 18 + hash2D(j, 9, 1217) * 44;
      var gb = ctxB.createRadialGradient(bx, by, 1, bx, by, br);
      gb.addColorStop(0, 'rgba(255,255,255,0.45)');
      gb.addColorStop(1, 'rgba(128,128,128,0)');
      ctxB.fillStyle = gb;
      ctxB.beginPath();
      ctxB.arc(bx, by, br, 0, Math.PI * 2);
      ctxB.fill();
    }

    ctxR.fillStyle = '#262626';
    ctxR.fillRect(0, 0, size, size);
    ctxR.strokeStyle = 'rgba(90,90,90,0.45)';
    ctxR.lineWidth = 4;
    for (var k = 0; k < 14; k++) {
      ctxR.beginPath();
      ctxR.arc(size * 0.5, size * 0.5, 30 + k * 16, 0, Math.PI * 2);
      ctxR.stroke();
    }

    var mapTex = makeTexture(cMap, 1, 1, true);
    return {
      map: mapTex,
      emissiveMap: mapTex,
      bumpMap: makeTexture(cBump, 1, 1, false),
      roughnessMap: makeTexture(cRough, 1, 1, false)
    };
  }

  function createWaxSealTextures(kind) {
    var isMiracle = kind === 'miracle';
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');

    ctxM.fillStyle = isMiracle ? '#D9432E' : '#3E5396';
    ctxM.fillRect(0, 0, size, size);

    var g = ctxM.createRadialGradient(size * 0.45, size * 0.42, 20, size * 0.5, size * 0.5, size * 0.48);
    if (isMiracle) {
      g.addColorStop(0, '#FFD45E');
      g.addColorStop(0.55, '#E35336');
      g.addColorStop(1, '#9E2418');
    } else {
      g.addColorStop(0, '#8FB0F0');
      g.addColorStop(0.55, '#465EA8');
      g.addColorStop(1, '#27366B');
    }
    ctxM.fillStyle = g;
    ctxM.beginPath();
    ctxM.arc(256, 256, 236, 0, Math.PI * 2);
    ctxM.fill();

    ctxM.strokeStyle = isMiracle ? '#FFE48F' : '#C8DCFF';
    ctxM.lineWidth = 16;
    ctxM.beginPath();
    ctxM.arc(256, 256, 196, 0, Math.PI * 2);
    ctxM.stroke();

    // 文字なしの紋章記号（きせき＝太陽と光線／ごめんね＝しょんぼり雲と涙粒）
    ctxB.fillStyle = '#707070';
    ctxB.fillRect(0, 0, size, size);
    ctxB.strokeStyle = '#E6E6E6';
    ctxB.lineWidth = 18;
    ctxB.beginPath();
    ctxB.arc(256, 256, 196, 0, Math.PI * 2);
    ctxB.stroke();

    if (isMiracle) {
      ctxM.fillStyle = '#FFF3B0';
      ctxB.fillStyle = '#FFFFFF';
      for (var i = 0; i < 8; i++) {
        var ang = (i / 8) * Math.PI * 2;
        var rx = 256 + Math.cos(ang) * 132;
        var ry = 256 + Math.sin(ang) * 132;
        ctxM.beginPath();
        ctxM.arc(rx, ry, 20, 0, Math.PI * 2);
        ctxM.fill();
        ctxB.beginPath();
        ctxB.arc(rx, ry, 20, 0, Math.PI * 2);
        ctxB.fill();
      }
      ctxM.beginPath();
      ctxM.arc(256, 256, 74, 0, Math.PI * 2);
      ctxM.fill();
      ctxB.beginPath();
      ctxB.arc(256, 256, 74, 0, Math.PI * 2);
      ctxB.fill();

      // にっこり顔（点目＋上向き弧口）
      ctxM.fillStyle = '#B8331D';
      ctxM.beginPath();
      ctxM.arc(232, 244, 10, 0, Math.PI * 2);
      ctxM.arc(280, 244, 10, 0, Math.PI * 2);
      ctxM.fill();
      ctxM.strokeStyle = '#B8331D';
      ctxM.lineWidth = 10;
      ctxM.lineCap = 'round';
      ctxM.beginPath();
      ctxM.arc(256, 258, 24, 0.2, Math.PI - 0.2, false);
      ctxM.stroke();
    } else {
      // しょんぼり雲＋しずく（点目＋下向き弧口）
      ctxM.fillStyle = '#DCE8FF';
      ctxB.fillStyle = '#FFFFFF';
      var puffs = [[206, 248, 52], [256, 224, 62], [308, 248, 50], [256, 264, 54]];
      puffs.forEach(function (p) {
        ctxM.beginPath(); ctxM.arc(p[0], p[1], p[2], 0, Math.PI * 2); ctxM.fill();
        ctxB.beginPath(); ctxB.arc(p[0], p[1], p[2], 0, Math.PI * 2); ctxB.fill();
      });
      ctxM.fillStyle = '#2A3B75';
      ctxM.beginPath();
      ctxM.arc(232, 246, 9, 0, Math.PI * 2);
      ctxM.arc(280, 246, 9, 0, Math.PI * 2);
      ctxM.fill();
      ctxM.strokeStyle = '#2A3B75';
      ctxM.lineWidth = 10;
      ctxM.lineCap = 'round';
      ctxM.beginPath();
      ctxM.arc(256, 286, 22, Math.PI + 0.35, -0.35, false);
      ctxM.stroke();

      // 涙粒
      ctxM.fillStyle = '#6CC8FF';
      ctxM.beginPath();
      ctxM.moveTo(316, 272);
      ctxM.quadraticCurveTo(334, 300, 316, 318);
      ctxM.quadraticCurveTo(298, 300, 316, 272);
      ctxM.fill();
    }

    ctxR.fillStyle = '#6E6E6E';
    ctxR.fillRect(0, 0, size, size);

    return {
      map: makeClampedTexture(cMap, true),
      bumpMap: makeClampedTexture(cBump, false),
      roughnessMap: makeClampedTexture(cRough, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 10. 接触影（Contact AO 512 x 512）
  // ---------------------------------------------------------------------------
  function createContactShadowTexture() {
    var size = 512;
    var c = makeCanvas(size, size);
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(256, 256, 18, 256, 256, 245);
    g.addColorStop(0, 'rgba(18, 24, 38, 0.72)');
    g.addColorStop(0.45, 'rgba(18, 24, 38, 0.38)');
    g.addColorStop(0.8, 'rgba(18, 24, 38, 0.10)');
    g.addColorStop(1, 'rgba(18, 24, 38, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return makeClampedTexture(c, true);
  }

  // ---------------------------------------------------------------------------
  // 11. 文字を一切使わない「祈りの札」絵柄テクスチャ生成 (512 x 512 × 12種)
  // ---------------------------------------------------------------------------
  function drawWeatherBadge(ctx, kind) {
    // 札の上部に「どんな天気を願っているか」を一目で伝える大きな絵記号を描く
    if (kind === 'sun') {
      ctx.fillStyle = '#FFB72B';
      for (var i = 0; i < 10; i++) {
        var a = (i / 10) * Math.PI * 2;
        var x1 = 256 + Math.cos(a) * 66;
        var y1 = 126 + Math.sin(a) * 66;
        ctx.beginPath();
        ctx.arc(x1, y1, 11, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#FFD95A';
      ctx.beginPath();
      ctx.arc(256, 126, 46, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'rain') {
      ctx.fillStyle = '#5B8FD9';
      var puffs = [[212, 122, 32], [254, 104, 40], [298, 122, 32], [254, 130, 34]];
      puffs.forEach(function (p) {
        ctx.beginPath(); ctx.arc(p[0], p[1], p[2], 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = '#38B6FF';
      [212, 256, 300].forEach(function (dx, idx) {
        var dy = 172 + (idx % 2) * 10;
        ctx.beginPath();
        ctx.moveTo(dx, dy);
        ctx.quadraticCurveTo(dx + 13, dy + 22, dx, dy + 32);
        ctx.quadraticCurveTo(dx - 13, dy + 22, dx, dy);
        ctx.fill();
      });
    } else if (kind === 'breeze') {
      ctx.strokeStyle = '#58C4DD';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      [112, 142].forEach(function (wy, i) {
        ctx.beginPath();
        ctx.moveTo(164 + i * 18, wy);
        ctx.bezierCurveTo(220, wy - 20, 270, wy + 20, 326, wy - 6);
        ctx.arc(326, wy - 20, 14, Math.PI * 0.5, -Math.PI * 0.8, true);
        ctx.stroke();
      });
    } else if (kind === 'gust') {
      ctx.strokeStyle = '#2A9D8F';
      ctx.lineWidth = 15;
      ctx.lineCap = 'round';
      [100, 132, 162].forEach(function (wy, i) {
        ctx.beginPath();
        ctx.moveTo(148 + i * 10, wy);
        ctx.bezierCurveTo(215, wy - 26, 285, wy + 24, 348, wy - 8);
        ctx.arc(348, wy - 24, 16, Math.PI * 0.5, -Math.PI * 0.9, true);
        ctx.stroke();
      });
    } else if (kind === 'calm') {
      // 穏やかな鏡の水面と三日月・きらめき
      ctx.fillStyle = '#FFE07D';
      ctx.beginPath();
      ctx.arc(256, 114, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4EA8DE';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(176, 166);
      ctx.lineTo(336, 166);
      ctx.moveTo(202, 188);
      ctx.lineTo(310, 188);
      ctx.stroke();
    }
  }

  function drawCuteFace(ctx, cx, cy, r, happy) {
    ctx.fillStyle = '#FFE0BD';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3B2B20';
    ctx.beginPath();
    ctx.arc(cx - r * 0.34, cy - r * 0.1, Math.max(3, r * 0.13), 0, Math.PI * 2);
    ctx.arc(cx + r * 0.34, cy - r * 0.1, Math.max(3, r * 0.13), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3B2B20';
    ctx.lineWidth = Math.max(2.5, r * 0.12);
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (happy) {
      ctx.arc(cx, cy + r * 0.08, r * 0.3, 0.2, Math.PI - 0.2, false);
    } else {
      ctx.arc(cx, cy + r * 0.42, r * 0.25, Math.PI + 0.3, -0.3, false);
    }
    ctx.stroke();
  }

  function createPlaqueIllustrationSet(iconKey) {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctx = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');

    // 和紙・羊皮紙の温かい下地（繊維ムラ付き）
    var bg = ctx.createLinearGradient(0, 0, 0, size);
    bg.addColorStop(0, '#FFF8E6');
    bg.addColorStop(1, '#F3E1BC');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    for (var i = 0; i < 180; i++) {
      var fx = hash2D(i, 1, 1409) * size;
      var fy = hash2D(i, 2, 1409) * size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(205,168,112,0.16)' : 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(fx, fy, 4 + hash2D(i, 3, 1409) * 14, 0, Math.PI * 2);
      ctx.fill();
    }

    // 飾り枠（文字なし）
    ctx.strokeStyle = '#C98A42';
    ctx.lineWidth = 16;
    ctx.strokeRect(24, 24, size - 48, size - 48);
    ctx.strokeStyle = '#E8B86D';
    ctx.lineWidth = 6;
    ctx.strokeRect(38, 38, size - 76, size - 76);

    // 12種類の祈りモチーフ描画（完全ノンバーバル）
    if (iconKey === 'bridge_rainbow') {
      drawWeatherBadge(ctx, 'sun');
      // 虹と石橋と花
      var cols = ['#EF476F', '#FFD166', '#06D6A0', '#118AB2'];
      cols.forEach(function (col, idx) {
        ctx.strokeStyle = col;
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.arc(256, 370, 140 - idx * 16, Math.PI, 0, false);
        ctx.stroke();
      });
      ctx.fillStyle = '#9E9488';
      ctx.beginPath();
      ctx.arc(256, 420, 118, Math.PI, 0, false);
      ctx.fill();
      ctx.fillStyle = '#52B788';
      ctx.fillRect(72, 405, 368, 48);
    } else if (iconKey === 'fountain_water') {
      drawWeatherBadge(ctx, 'rain');
      // 石の噴水と水しぶき
      ctx.fillStyle = '#8D99AE';
      ctx.fillRect(146, 388, 220, 44);
      ctx.fillRect(228, 314, 56, 76);
      ctx.strokeStyle = '#38B6FF';
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      [-1, 1].forEach(function (dir) {
        ctx.beginPath();
        ctx.moveTo(256, 312);
        ctx.quadraticCurveTo(256 + dir * 78, 228, 256 + dir * 96, 364);
        ctx.stroke();
      });
    } else if (iconKey === 'wedding_sun') {
      drawWeatherBadge(ctx, 'sun');
      // 花のアーチと新郎新婦（晴れ祈願）
      ctx.strokeStyle = '#52B788';
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.arc(256, 396, 126, Math.PI, 0, false);
      ctx.stroke();
      for (var f = 0; f <= 6; f++) {
        var fa = Math.PI + (f / 6) * Math.PI;
        ctx.fillStyle = f % 2 === 0 ? '#FF6B8B' : '#FFD166';
        ctx.beginPath();
        ctx.arc(256 + Math.cos(fa) * 126, 396 + Math.sin(fa) * 126, 18, 0, Math.PI * 2);
        ctx.fill();
      }
      // 新郎（青タキシード）と新婦（白・桃ドレス）
      ctx.fillStyle = '#2B59C3';
      ctx.beginPath();
      ctx.moveTo(188, 434); ctx.lineTo(238, 434); ctx.lineTo(228, 344); ctx.lineTo(198, 344); ctx.closePath();
      ctx.fill();
      drawCuteFace(ctx, 213, 320, 24, true);

      ctx.fillStyle = '#FFF0F5';
      ctx.beginPath();
      ctx.moveTo(262, 434); ctx.lineTo(336, 434); ctx.lineTo(312, 344); ctx.lineTo(286, 344); ctx.closePath();
      ctx.fill();
      drawCuteFace(ctx, 299, 320, 24, true);
      // ハート記号
      ctx.fillStyle = '#EF476F';
      ctx.beginPath();
      ctx.arc(247, 268, 12, 0, Math.PI * 2);
      ctx.arc(265, 268, 12, 0, Math.PI * 2);
      ctx.moveTo(236, 273); ctx.lineTo(256, 298); ctx.lineTo(276, 273);
      ctx.fill();
    } else if (iconKey === 'farm_rain') {
      drawWeatherBadge(ctx, 'rain');
      // 乾いた畝と双葉・にんじん（雨祈願）
      ctx.fillStyle = '#A47148';
      for (var r = 0; r < 3; r++) {
        ctx.beginPath();
        ctx.ellipse(256, 360 + r * 34, 165, 24, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      [170, 256, 342].forEach(function (sx) {
        ctx.strokeStyle = '#40916C';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(sx, 355); ctx.lineTo(sx, 305);
        ctx.stroke();
        ctx.fillStyle = '#52B788';
        ctx.beginPath();
        ctx.ellipse(sx - 18, 305, 18, 11, -0.4, 0, Math.PI * 2);
        ctx.ellipse(sx + 18, 305, 18, 11, 0.4, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (iconKey === 'laundry_breeze') {
      drawWeatherBadge(ctx, 'breeze');
      // 洗濯物ロープと白いシャツ（そよ風祈願）
      ctx.strokeStyle = '#7F5539';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(106, 256); ctx.lineTo(106, 434);
      ctx.moveTo(406, 256); ctx.lineTo(406, 434);
      ctx.stroke();
      ctx.strokeStyle = '#B08968';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(106, 276);
      ctx.quadraticCurveTo(256, 302, 406, 276);
      ctx.stroke();
      // シャツ2枚
      [[154, '#FFCAD4'], [274, '#FFFDF7']].forEach(function (sh) {
        ctx.fillStyle = sh[1];
        ctx.beginPath();
        ctx.moveTo(sh[0], 286);
        ctx.lineTo(sh[0] + 88, 286);
        ctx.lineTo(sh[0] + 102, 330);
        ctx.lineTo(sh[0] + 78, 338);
        ctx.lineTo(sh[0] + 76, 396);
        ctx.lineTo(sh[0] + 12, 396);
        ctx.lineTo(sh[0] + 10, 338);
        ctx.lineTo(sh[0] - 14, 330);
        ctx.closePath();
        ctx.fill();
      });
    } else if (iconKey === 'windmill_gust') {
      drawWeatherBadge(ctx, 'gust');
      // 大きな風車小屋（突風祈願）
      ctx.fillStyle = '#C97B53';
      ctx.beginPath();
      ctx.moveTo(206, 436); ctx.lineTo(306, 436); ctx.lineTo(286, 288); ctx.lineTo(226, 288); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#7F4F24';
      ctx.beginPath();
      ctx.moveTo(214, 288); ctx.lineTo(256, 244); ctx.lineTo(298, 288); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#6C4627';
      ctx.lineWidth = 10;
      for (var w = 0; w < 4; w++) {
        var wa = 0.78 + w * Math.PI * 0.5;
        ctx.beginPath();
        ctx.moveTo(256, 304);
        ctx.lineTo(256 + Math.cos(wa) * 116, 304 + Math.sin(wa) * 116);
        ctx.stroke();
        ctx.fillStyle = '#FFE6A7';
        ctx.beginPath();
        ctx.arc(256 + Math.cos(wa) * 82, 304 + Math.sin(wa) * 82, 22, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (iconKey === 'orchard_sun') {
      drawWeatherBadge(ctx, 'sun');
      // 赤いリンゴの果樹園（太陽祈願）
      ctx.fillStyle = '#7F4F24';
      ctx.fillRect(232, 346, 48, 92);
      ctx.fillStyle = '#40916C';
      [[206, 314, 62], [306, 314, 62], [256, 274, 72]].forEach(function (c) {
        ctx.beginPath(); ctx.arc(c[0], c[1], c[2], 0, Math.PI * 2); ctx.fill();
      });
      ctx.fillStyle = '#E63946';
      [[210, 312], [256, 266], [300, 314], [244, 332], [278, 292]].forEach(function (ap) {
        ctx.beginPath(); ctx.arc(ap[0], ap[1], 17, 0, Math.PI * 2); ctx.fill();
      });
    } else if (iconKey === 'waterwheel_rain') {
      drawWeatherBadge(ctx, 'rain');
      // 水車小屋と川（雨祈願）
      ctx.fillStyle = '#38B6FF';
      ctx.fillRect(88, 396, 336, 42);
      ctx.strokeStyle = '#7F4F24';
      ctx.lineWidth = 16;
      ctx.beginPath();
      ctx.arc(256, 332, 78, 0, Math.PI * 2);
      ctx.stroke();
      for (var s = 0; s < 8; s++) {
        var sa = (s / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(256, 332);
        ctx.lineTo(256 + Math.cos(sa) * 86, 332 + Math.sin(sa) * 86);
        ctx.stroke();
      }
    } else if (iconKey === 'sailboat_wind') {
      drawWeatherBadge(ctx, 'gust');
      // 白い帆船（追い風祈願）
      ctx.fillStyle = '#219EBC';
      ctx.fillRect(84, 398, 344, 44);
      ctx.fillStyle = '#8D5524';
      ctx.beginPath();
      ctx.moveTo(148, 366); ctx.lineTo(364, 366); ctx.lineTo(332, 412); ctx.lineTo(180, 412); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5C3A21';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(252, 232); ctx.lineTo(252, 368);
      ctx.stroke();
      ctx.fillStyle = '#FFFDF7';
      ctx.beginPath();
      ctx.moveTo(258, 240);
      ctx.quadraticCurveTo(356, 294, 346, 356);
      ctx.lineTo(258, 356);
      ctx.closePath();
      ctx.fill();
    } else if (iconKey === 'fishing_calm') {
      drawWeatherBadge(ctx, 'calm');
      // 静かな入り江と釣り竿・金色の魚（凪祈願）
      ctx.fillStyle = '#48CAE4';
      ctx.fillRect(84, 382, 344, 58);
      ctx.strokeStyle = '#7F4F24';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(132, 380);
      ctx.quadraticCurveTo(222, 252, 304, 268);
      ctx.stroke();
      ctx.strokeStyle = '#A8DADC';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(304, 268); ctx.lineTo(304, 352);
      ctx.stroke();
      // 魚
      ctx.fillStyle = '#FFB703';
      ctx.beginPath();
      ctx.ellipse(296, 364, 36, 20, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(260, 368); ctx.lineTo(236, 350); ctx.lineTo(240, 386); ctx.closePath();
      ctx.fill();
    } else if (iconKey === 'festival_sun') {
      drawWeatherBadge(ctx, 'sun');
      // お祭り屋台と提灯（晴れ祈願）
      ctx.fillStyle = '#E63946';
      ctx.fillRect(142, 286, 228, 36);
      ctx.fillStyle = '#FFF8E6';
      ctx.fillRect(188, 286, 46, 36);
      ctx.fillRect(278, 286, 46, 36);
      ctx.fillStyle = '#9C6644';
      ctx.fillRect(158, 322, 16, 112);
      ctx.fillRect(338, 322, 16, 112);
      ctx.fillRect(152, 382, 208, 52);
      // 提灯3つ
      [194, 256, 318].forEach(function (lx, i) {
        ctx.fillStyle = i % 2 === 0 ? '#FFB703' : '#FF595E';
        ctx.beginPath();
        ctx.ellipse(lx, 352, 18, 24, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (iconKey === 'pasture_rain') {
      drawWeatherBadge(ctx, 'rain');
      // 牧場のもこもこ羊とクローバー（涼しい夕立祈願）
      ctx.fillStyle = '#52B788';
      ctx.fillRect(86, 388, 340, 52);
      ctx.fillStyle = '#FFFDF7';
      [[216, 348, 36], [256, 334, 42], [296, 348, 36], [256, 362, 36]].forEach(function (fl) {
        ctx.beginPath(); ctx.arc(fl[0], fl[1], fl[2], 0, Math.PI * 2); ctx.fill();
      });
      drawCuteFace(ctx, 312, 344, 24, true);
      ctx.fillStyle = '#4A3B32';
      ctx.fillRect(222, 382, 12, 30);
      ctx.fillRect(278, 382, 12, 30);
    }

    // 凹凸マップと粗さマップも絵札ごとに生成
    ctxB.fillStyle = '#929292';
    ctxB.fillRect(0, 0, size, size);
    ctxB.drawImage(cMap, 0, 0);

    ctxR.fillStyle = '#B8B8B8';
    ctxR.fillRect(0, 0, size, size);
    ctxR.strokeStyle = '#787878';
    ctxR.lineWidth = 18;
    ctxR.strokeRect(24, 24, size - 48, size - 48);

    return {
      map: makeClampedTexture(cMap, true),
      bumpMap: makeClampedTexture(cBump, false),
      roughnessMap: makeClampedTexture(cRough, false)
    };
  }

  // 全素材テクスチャを一括構築するファクトリ
  function buildAllProceduralTextures() {
    var plaqueKeys = [
      'bridge_rainbow', 'fountain_water',
      'wedding_sun', 'farm_rain',
      'laundry_breeze', 'windmill_gust',
      'orchard_sun', 'waterwheel_rain',
      'sailboat_wind', 'fishing_calm',
      'festival_sun', 'pasture_rain'
    ];
    var plaques = {};
    plaqueKeys.forEach(function (k) {
      plaques[k] = createPlaqueIllustrationSet(k);
    });

    return {
      terrainGrassSoil: createTerrainGrassSoilTextures(), // 1024x1024
      honeyOakWood: createWoodGrainTextures('oak'),       // 512x512
      cedarWood: createWoodGrainTextures('cedar'),        // 512x512
      stoneBrick: createStoneBrickTextures(),             // 512x512
      runnerCloth: createFabricWovenTextures({ r: 164, g: 46, b: 62, trimR: 235, trimG: 186, trimB: 82 }), // 512x512
      miraclePadCloth: createFabricWovenTextures({ r: 214, g: 78, b: 48, trimR: 252, trimG: 212, trimB: 98 }), // 512x512
      sorryPadCloth: createFabricWovenTextures({ r: 62, g: 82, b: 152, trimR: 172, trimG: 204, trimB: 248 }), // 512x512
      villageCloth: createFabricWovenTextures({ r: 242, g: 236, b: 222, trimR: 226, trimG: 92, trimB: 76 }), // 512x512
      brushedBrass: createMetalBrushedBrassTextures(),    // 512x512
      waterRipple: createWaterRippleTextures(),           // 512x512
      terracottaTile: createTerracottaTileTextures(),     // 512x512
      foliageCanopy: createFoliageCanopyTextures(),       // 512x512
      farmlandDry: createFarmlandFurrowTextures(false),   // 512x512
      farmlandWet: createFarmlandFurrowTextures(true),    // 512x512
      orbCrystal: createOrbCrystalTextures(),             // 512x512
      waxSealMiracle: createWaxSealTextures('miracle'),   // 512x512
      waxSealSorry: createWaxSealTextures('sorry'),       // 512x512
      contactShadow: createContactShadowTexture(),        // 512x512
      plaques: plaques                                    // 512x512 x 12
    };
  }

  global.ProceduralTextures = {
    buildAllProceduralTextures: buildAllProceduralTextures,
    fbmTile: fbmTile,
    hash2D: hash2D
  };
})(window);
