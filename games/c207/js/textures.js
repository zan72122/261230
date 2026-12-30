/*
 * js/textures.js
 * 実行時プロシージャルテクスチャ生成モジュール（v3 全面刷新版）
 * - 窓口カウンター天板：波模様・モアレを根絶した不等幅5枚剥ぎ挽き板（異方ワープ0.10・年輪振幅±3.5%・V目地・長手導管バンプのみ）
 * - シームレス多階層牧草・クローバー・微細土壌地面（1024x1024 repeat 5x5）＋遠景丘陵用ハイキー牧草ディテール＋赤土小石小道（512x512）
 * - 建築壁材3種（自然乱積み石壁・コテ塗り漆喰壁・濃色古材梁）＆瓦屋根3系統（素焼き赤瓦・古色アンバー褐瓦・苔青灰スレート瓦）
 * - 四辺金縁織り布ランナー・フェルト敷き・自然繊維/干し草バンプ・鍛金古美真鍮・水面・多層葉叢
 * - 乗算減光対応の二段放射/角丸矩形Contact AO（外縁alpha=0保証）・窓辺暖色接地グロウ・雲フェザーウィスプ
 * - 完全ノンバーバル（文字・数字・記号ゼロ）の和紙繊維＆焼き色ビネット祈り札イラスト12種
 */
(function (global) {
  'use strict';

  function hash2D(ix, iy, seed) {
    var n = (ix * 374761393 + iy * 668265263 + (seed || 1) * 1442695041) | 0;
    n = ((n ^ (n >>> 13)) * 1274126177) | 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function smoothstep01(t) {
    return t <= 0 ? 0 : (t >= 1 ? 1 : t * t * (3 - 2 * t));
  }

  function smoothRange(edge0, edge1, x) {
    var t = (x - edge0) / (edge1 - edge0);
    return smoothstep01(t);
  }

  function tileNoise2D(u, v, freq, seed) {
    var p = freq < 1 ? 1 : (freq | 0);
    var x = u * p;
    var y = v * p;
    var ix0 = Math.floor(x);
    var iy0 = Math.floor(y);
    var fx = x - ix0;
    var fy = y - iy0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    var wx0 = ((ix0 % p) + p) % p;
    var wy0 = ((iy0 % p) + p) % p;
    var wx1 = wx0 + 1;
    if (wx1 >= p) wx1 = 0;
    var wy1 = wy0 + 1;
    if (wy1 >= p) wy1 = 0;
    var v00 = hash2D(wx0, wy0, seed);
    var v10 = hash2D(wx1, wy0, seed);
    var v01 = hash2D(wx0, wy1, seed);
    var v11 = hash2D(wx1, wy1, seed);
    var vx0 = v00 + (v10 - v00) * fx;
    var vx1 = v01 + (v11 - v01) * fx;
    return vx0 + (vx1 - vx0) * fy;
  }

  function anisoNoise2D(u, v, freqU, freqV, seed) {
    var pu = freqU < 1 ? 1 : (freqU | 0);
    var pv = freqV < 1 ? 1 : (freqV | 0);
    var x = u * pu;
    var y = v * pv;
    var ix0 = Math.floor(x);
    var iy0 = Math.floor(y);
    var fx = x - ix0;
    var fy = y - iy0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    var wx0 = ((ix0 % pu) + pu) % pu;
    var wy0 = ((iy0 % pv) + pv) % pv;
    var wx1 = (wx0 + 1) % pu;
    var wy1 = (wy0 + 1) % pv;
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

  function fbmAniso(u, v, baseFreqU, baseFreqV, octaves, seed) {
    var sum = 0;
    var amp = 0.5;
    var norm = 0;
    var fu = baseFreqU;
    var fv = baseFreqV;
    for (var i = 0; i < octaves; i++) {
      sum += anisoNoise2D(u, v, fu, fv, seed + i * 37) * amp;
      norm += amp;
      fu *= 2;
      fv *= 2;
      amp *= 0.5;
    }
    return sum / norm;
  }

  // バンド制限FBMを周期グリッドに事前ベイクし、高解像度ループでバイリニア補間高速参照するサンプラ
  function makeFbmSampler(gridSize, evalFn) {
    var g = gridSize || 256;
    var buf = new Float32Array(g * g);
    var inv = 1.0 / g;
    for (var y = 0; y < g; y++) {
      var v = y * inv;
      var row = y * g;
      for (var x = 0; x < g; x++) {
        buf[row + x] = evalFn(x * inv, v);
      }
    }
    var mask = g - 1;
    return function (u, v) {
      var gx = (u - Math.floor(u)) * g;
      var gy = (v - Math.floor(v)) * g;
      var x0 = gx | 0;
      var y0 = gy | 0;
      var fx = gx - x0;
      var fy = gy - y0;
      x0 &= mask;
      y0 &= mask;
      var x1 = (x0 + 1) & mask;
      var y1 = (y0 + 1) & mask;
      var r0 = y0 * g;
      var r1 = y1 * g;
      var v00 = buf[r0 + x0];
      var v10 = buf[r0 + x1];
      var v01 = buf[r1 + x0];
      var v11 = buf[r1 + x1];
      var vx0 = v00 + (v10 - v00) * fx;
      var vx1 = v01 + (v11 - v01) * fx;
      return vx0 + (vx1 - vx0) * fy;
    };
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
    tex.anisotropy = 8;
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
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  // ---------------------------------------------------------------------------
  // 1. 村の地面（シームレス多階層牧草・クローバー・微細土壌粒子 1024x1024）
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

    var sampleMacro = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 5, 4, 101); });
    var sampleTuft = makeFbmSampler(256, function (u, v) { return fbmTile(u + 0.13, v + 0.29, 28, 3, 211); });
    var sampleMicro = makeFbmSampler(256, function (u, v) { return tileNoise2D(u, v, 112, 307); });
    var sampleClover = makeFbmSampler(128, function (u, v) { return fbmTile(u + 0.41, v + 0.17, 11, 2, 419); });

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var macro = sampleMacro(u, v);
        var tuft = sampleTuft(u, v);
        var micro = sampleMicro(u, v);
        var cloverPatch = sampleClover(u, v);

        var soilPeek = Math.max(0, Math.min(0.45, (0.34 - tuft + (macro - 0.5) * 0.20) * 1.95));

        var gR = 46 + macro * 42 + tuft * 22 + (cloverPatch - 0.5) * 12;
        var gG = 94 + macro * 48 + tuft * 26 + (micro - 0.5) * 14;
        var gB = 36 + macro * 22 + tuft * 13 + (cloverPatch > 0.62 ? 7 : 0);

        var sR = 110 + macro * 28 + micro * 16;
        var sG = 80 + macro * 22 + micro * 12;
        var sB = 50 + macro * 14 + micro * 10;

        var r = gR * (1 - soilPeek) + sR * soilPeek;
        var g = gG * (1 - soilPeek) + sG * soilPeek;
        var b = gB * (1 - soilPeek) + sB * soilPeek;

        if (cloverPatch > 0.68 && micro > 0.977) {
          r = 238; g = 228; b = 172;
        } else if (cloverPatch < 0.34 && micro > 0.983) {
          r = 238; g = 190; b = 70;
        }

        var bumpVal = (tuft * 0.62 + micro * 0.38) * (1 - soilPeek * 0.3) * 235;
        var roughVal = 182 + (1 - tuft) * 46 + soilPeek * 14;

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
      map: makeTexture(cMap, 5, 5, true),
      bumpMap: makeTexture(cBump, 5, 5, false),
      roughnessMap: makeTexture(cRough, 5, 5, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 1A-2. 第1遠景360度パッチワーク丘陵用ニュートラル草地ディテール (1024x1024)
  //       頂点カラーの大気青緑色 (#4E805E / #2F4F48) を黒潰れさせず草畝・生垣粒度を付与
  // ---------------------------------------------------------------------------
  function createDistantMeadowDetailTextures() {
    var size = 1024;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data;

    var sField = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 6, 3, 131); });
    var sFurrow = makeFbmSampler(256, function (u, v) { return fbmAniso(u, v, 10, 42, 2, 139); });
    var sGrain = makeFbmSampler(256, function (u, v) { return tileNoise2D(u, v, 88, 149); });

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;
        var fld = sField(u, v);
        var fur = sFurrow(u + fld * 0.06, v);
        var grn = sGrain(u, v);
        var lum = 206 + fld * 24 + fur * 16 + (grn - 0.5) * 14;
        dM[idx] = clampByte(lum * 0.98);
        dM[idx + 1] = clampByte(lum * 1.01);
        dM[idx + 2] = clampByte(lum * 0.99);
        dM[idx + 3] = 255;

        var bVal = clampByte(90 + fur * 105 + grn * 48);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
        dB[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    return {
      map: makeTexture(cMap, 1, 1, true),
      bumpMap: makeTexture(cBump, 1, 1, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 1B. 村の小道リボン用（踏み固めた赤土＋灰色小石粒 512x512）
  // ---------------------------------------------------------------------------
  function createCobbleEarthPathTextures() {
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

    var sEarth = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 6, 4, 151); });
    var sGrit = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 32, 3, 173); });
    var sPebble = makeFbmSampler(128, function (u, v) { return tileNoise2D(u, v, 46, 191); });

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var earth = sEarth(u, v);
        var grit = sGrit(u, v);
        var pebbleField = sPebble(u, v);
        var wheelRut = Math.exp(-Math.pow((u - 0.34) * 9, 2)) + Math.exp(-Math.pow((u - 0.66) * 9, 2));

        var edgeDist = Math.min(u, 1 - u);
        var centerWear = smoothRange(0.04, 0.28, edgeDist);

        var r = 134 + earth * 34 + centerWear * 18 - wheelRut * 10 + (grit - 0.5) * 16;
        var g = 99 + earth * 26 + centerWear * 14 - wheelRut * 8 + (grit - 0.5) * 13;
        var b = 65 + earth * 18 + centerWear * 10 - wheelRut * 5 + (grit - 0.5) * 10;

        var bump = 92 + grit * 88 - wheelRut * 18;
        var rough = 198 + (1 - earth) * 32 - wheelRut * 10;

        if (pebbleField > 0.78 && edgeDist > 0.08) {
          var pTone = (pebbleField - 0.78) * 4.5;
          r = r * 0.40 + (154 + pTone * 30) * 0.60;
          g = g * 0.40 + (148 + pTone * 28) * 0.60;
          b = b * 0.40 + (138 + pTone * 26) * 0.60;
          bump = 182 + pTone * 55;
          rough = 172 + (1 - pTone) * 22;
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
      map: makeTexture(cMap, 1, 7, true),
      bumpMap: makeTexture(cBump, 1, 7, false),
      roughnessMap: makeTexture(cRough, 1, 7, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 2. 木目テクスチャ v3全面刷新（波模様・等高線モアレ根絶）
  //    'cedar' : 1024x1024 不等幅5枚剥ぎ挽き板（異方ワープ0.10・年輪振幅±3.5%・V目地・導管微細凹みバンプ）
  //    'oak'   : 512x512  蜜色オーク（祈り札・判子ハンドル）
  //    'timber': 512x512  高コントラスト古材梁（木組み家・橋・水車）
  // ---------------------------------------------------------------------------
  function createWoodGrainTextures(variant) {
    var isCedar = variant === 'cedar';
    var isTimber = variant === 'timber';
    var size = isCedar ? 1024 : 512;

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

    var baseR = isCedar ? 108 : (isTimber ? 72 : 194);
    var baseG = isCedar ? 65  : (isTimber ? 44 : 139);
    var baseB = isCedar ? 38  : (isTimber ? 27 : 78);
    var rootSeed = isCedar ? 409 : (isTimber ? 463 : 503);

    // cedarは不等幅5枚剥ぎ板、timberは2枚、oakは1枚柾目〜穏やかな板目
    var vBreaks = isCedar
      ? [0.0, 0.21, 0.46, 0.68, 0.85, 1.0]
      : (isTimber ? [0.0, 0.52, 1.0] : [0.0, 1.0]);
    var plankTones = isCedar
      ? [0.93, 1.03, 0.96, 1.05, 0.95]
      : (isTimber ? [0.94, 1.06] : [1.0]);
    var plankWarmShifts = isCedar
      ? [-3.2, 2.8, -1.6, 3.8, -2.4]
      : (isTimber ? [-2.0, 2.0] : [0.0]);

    var plankSamplers = [];
    for (var ps = 0; ps < vBreaks.length - 1; ps++) {
      (function (seedPlank) {
        plankSamplers.push({
          warp: makeFbmSampler(128, function (u, v) { return fbmAniso(u, v, 1, 8, 2, seedPlank) * 0.10; }),
          vessel: makeFbmSampler(256, function (u, v) { return fbmAniso(u, v, 3, 96, 3, seedPlank + 19); }),
          pore: makeFbmSampler(256, function (u, v) { return anisoNoise2D(u, v, 8, 220, seedPlank + 41); })
        });
      })(rootSeed + ps * 97);
    }

    for (var y = 0; y < size; y++) {
      var v = y / size;

      var plankIdx = 0;
      for (var p = 0; p < vBreaks.length - 1; p++) {
        if (v >= vBreaks[p] && v <= vBreaks[p + 1]) {
          plankIdx = p;
          break;
        }
      }
      var v0 = vBreaks[plankIdx];
      var v1 = vBreaks[plankIdx + 1];
      var vLocal = (v - v0) / Math.max(0.001, v1 - v0);
      var plankTone = plankTones[plankIdx];
      var plankWarm = plankWarmShifts[plankIdx];

      // 板継目の面取りV目地（distSeam < 0.0032 で明度 0.48倍、bump = 28）
      var distSeam = 1.0;
      if (isCedar || isTimber) {
        var d0 = Math.abs(v - v0);
        var d1 = Math.abs(v - v1);
        var dWrap = Math.min(v, 1.0 - v);
        distSeam = Math.min(d0, d1, dWrap);
      }
      var seamThreshold = isCedar ? 0.0032 : 0.0026;
      var isGroove = (isCedar || isTimber) && distSeam < seamThreshold;
      var grooveFactor = isGroove ? (0.48 + (distSeam / seamThreshold) * 0.52) : 1.0;

      var archBase = Math.pow(Math.sin(vLocal * Math.PI), 1.45) * 0.88;
      var pSamp = plankSamplers[plankIdx];

      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var slowWarp = pSamp.warp(u, v);
        var arch = archBase + slowWarp;
        var cathedral = 0.5 + 0.5 * Math.sin((arch * 0.75 + u * 0.18) * Math.PI * 2);

        var vessel = pSamp.vessel(u, v);
        var pore = pSamp.pore(u, v);

        // 年輪による明度振幅を ±3.5% (0.965〜1.035) に厳密抑制し、導管繊維で木質感を表現
        var ringMod = 0.965 + cathedral * 0.070;
        var fiberAmp = isTimber ? 0.10 : 0.068;
        var grainMod = ringMod + (vessel - 0.5) * fiberAmp;
        if (isCedar) {
          grainMod = Math.max(0.945, Math.min(1.055, grainMod));
        }

        var poreDip = pore > 0.76 ? ((pore - 0.76) / 0.24) * 0.088 : 0.0;
        var totalShade = plankTone * (grainMod - poreDip) * grooveFactor;

        var warmShift = plankWarm + (cathedral - 0.5) * 2.2;
        dM[idx] = clampByte((baseR + warmShift) * totalShade);
        dM[idx + 1] = clampByte((baseG + warmShift * 0.50) * totalShade);
        dM[idx + 2] = clampByte((baseB - warmShift * 0.25) * totalShade);
        dM[idx + 3] = 255;

        var bumpVal;
        var roughVal;
        if (isGroove) {
          bumpVal = 28;
          roughVal = 228;
        } else {
          // 鉋がけされた平らな板面として光が真っ直ぐ返るよう cathedral 波バンプを完全除去し導管微細凹みのみ残す
          bumpVal = 136 + (vessel - 0.5) * 24 - poreDip * 460;
          if (isCedar) {
            roughVal = pore > 0.76
              ? (156 + ((pore - 0.76) / 0.24) * 26)
              : (106 + (1 - vessel) * 24);
          } else if (isTimber) {
            roughVal = 172 + (1 - vessel) * 30;
          } else {
            roughVal = 142 + (1 - vessel) * 28;
          }
        }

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
      map: makeTexture(cMap, 1, 1, true),
      bumpMap: makeTexture(cBump, 1, 1, false),
      roughnessMap: makeTexture(cRough, 1, 1, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 2B. 干し草ロール・麦わら繊維バンプテクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createStrawFiberTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data;

    var sStalk = makeFbmSampler(256, function (u, v) { return fbmAniso(u, v, 8, 128, 3, 557); });
    var sBundle = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 8, 2, 569); });

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;
        var stalk = sStalk(u, v);
        var bundle = sBundle(u, v);
        var shade = 0.80 + stalk * 0.24 + (bundle - 0.5) * 0.12;
        dM[idx] = clampByte(245 * shade);
        dM[idx + 1] = clampByte(236 * shade);
        dM[idx + 2] = clampByte(214 * shade);
        dM[idx + 3] = 255;

        var bVal = clampByte(55 + stalk * 175 + bundle * 25);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bVal;
        dB[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    return {
      map: makeTexture(cMap, 2, 2, true),
      bumpMap: makeTexture(cBump, 2, 2, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 3A. 自然石乱積み壁プロシージャルテクスチャ (512 x 512)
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
    var sWobble = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 11, 3, 613); });
    var sGrain = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 28, 3, 631); });
    var sPit = makeFbmSampler(128, function (u, v) { return tileNoise2D(u, v, 92, 653); });

    for (var y = 0; y < size; y++) {
      var v = y / size;
      var vWobble = v + (fbmTile(0.35, v, 8, 2, 607) - 0.5) * 0.025;
      var row = Math.floor(vWobble * rows);
      var rowFrac = (vWobble * rows) - row;
      var rowIdx = ((row % rows) + rows) % rows;

      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var wobble = (sWobble(u, v) - 0.5) * 0.075;
        var rowShift = (rowIdx % 2) * (0.5 / cols) + (hash2D(rowIdx, 3, 617) - 0.5) * 0.08;
        var uShift = u + rowShift + wobble;
        var col = Math.floor(uShift * cols);
        var colFrac = (uShift * cols) - col;
        var colIdx = ((col % cols) + cols) % cols;

        var edgeX = Math.min(colFrac, 1 - colFrac);
        var edgeY = Math.min(rowFrac, 1 - rowFrac);
        var isMortar = (edgeX < 0.058 || edgeY < 0.088);

        var cellTone = hash2D(colIdx, rowIdx, 619);
        var cellCool = hash2D(colIdx + 13, rowIdx + 7, 641);
        var grain = sGrain(u, v);
        var pit = sPit(u, v);

        var r, g, b, bump, rough;
        if (isMortar) {
          r = 92 + grain * 22;
          g = 86 + grain * 20;
          b = 78 + grain * 18;
          bump = 24 + grain * 16;
          rough = 234;
        } else {
          var bevel = Math.min(1, Math.min(edgeX / 0.15, edgeY / 0.22));
          bevel = Math.pow(bevel, 0.72);
          var tempShift = (cellTone - 0.5) * 52;
          var coolShift = (cellCool - 0.5) * 26;
          var faceShade = (0.72 + 0.28 * bevel) * (0.91 + pit * 0.15);
          r = (170 + tempShift - coolShift * 0.45 + grain * 28) * faceShade;
          g = (157 + tempShift * 0.78 + grain * 26) * faceShade;
          b = (140 + tempShift * 0.40 + coolShift * 0.70 + grain * 24) * faceShade;
          bump = 150 + (grain * 0.65 + pit * 0.35) * 85 * bevel;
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
  // 3B. 木組み家用 温かい漆喰塗り壁プロシージャルテクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createLimePlasterTextures() {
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

    var sTrowel = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 7, 4, 673); });
    var sSweep = makeFbmSampler(128, function (u, v) { return fbmAniso(u, v, 6, 18, 2, 683); });
    var sSand = makeFbmSampler(128, function (u, v) { return tileNoise2D(u, v, 96, 691); });

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var trowel = sTrowel(u, v);
        var sweep = sSweep(u + trowel * 0.08, v);
        var sand = sSand(u, v);

        var mix = trowel * 0.65 + sweep * 0.35;
        var r = 218 + mix * 18 + (sand - 0.5) * 8;
        var g = 197 + mix * 26 + (sand - 0.5) * 8;
        var b = 164 + mix * 34 + (sand - 0.5) * 7;

        var bump = 112 + sweep * 74 + trowel * 38 + sand * 24;
        var rough = 198 + (1 - sweep) * 26 + (1 - sand) * 14;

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
      map: makeTexture(cMap, 1, 1, true),
      bumpMap: makeTexture(cBump, 1, 1, false),
      roughnessMap: makeTexture(cRough, 1, 1, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 4. 織り布（四辺金縁ランナー・判子布面・帆・幌・トレイフェルト） (512 x 512)
  // ---------------------------------------------------------------------------
  var cachedFabricSlub = null;
  var cachedFabricFold = null;
  function createFabricWovenTextures(palette, opts) {
    if (!cachedFabricSlub) {
      cachedFabricSlub = makeFbmSampler(128, function (u, v) {
        return anisoNoise2D(u, v, 24, 96, 701) * 0.5 + anisoNoise2D(u, v, 96, 24, 709) * 0.5;
      });
      cachedFabricFold = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 5, 3, 719); });
    }
    var pal = palette || { r: 168, g: 52, b: 64, trimR: 232, trimG: 182, trimB: 84 };
    var options = opts || {};
    var fourSided = Boolean(options.fourSidedTrim);
    var noTrim = Boolean(options.noTrim);
    var repX = options.repeatX !== undefined ? options.repeatX : 2;
    var repY = options.repeatY !== undefined ? options.repeatY : 2;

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

        var warp = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 108);
        var weft = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 108);
        var weave = (((x >> 1) + (y >> 1)) & 1) === 0 ? warp : weft;
        var slub = cachedFabricSlub(u, v);
        var fold = cachedFabricFold(u, v);

        var isTrim = false;
        var isStitch = false;
        if (!noTrim) {
          if (fourSided) {
            var edgeMin = Math.min(u, 1 - u, v * 1.25, (1 - v) * 1.25);
            isTrim = edgeMin < 0.068;
            var stitchBand = edgeMin > 0.086 && edgeMin < 0.102;
            var dash = (((x >> 3) + (y >> 3)) % 2) === 0;
            isStitch = stitchBand && dash;
          } else {
            isTrim = (v < 0.075 || v > 0.925);
            isStitch = ((v > 0.098 && v < 0.115) || (v < 0.902 && v > 0.885)) && (((x >> 3) % 2) === 0);
          }
        }

        var r = pal.r, g = pal.g, b = pal.b;
        var roughBase = 216;
        if (isTrim || isStitch) {
          r = pal.trimR; g = pal.trimG; b = pal.trimB;
          roughBase = 158;
        }

        var shade = 0.82 + weave * 0.16 + (slub - 0.5) * 0.10 + (fold - 0.5) * 0.12;
        dM[idx] = clampByte(r * shade);
        dM[idx + 1] = clampByte(g * shade);
        dM[idx + 2] = clampByte(b * shade);
        dM[idx + 3] = 255;

        var bump = clampByte(96 + weave * 112 + slub * 30 + (isTrim || isStitch ? 24 : 0));
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bump;
        dB[idx + 3] = 255;

        var rough = clampByte(roughBase + (1 - weave) * 32);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = rough;
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    if (fourSided) {
      return {
        map: makeClampedTexture(cMap, true),
        bumpMap: makeClampedTexture(cBump, false),
        roughnessMap: makeClampedTexture(cRough, false)
      };
    }
    return {
      map: makeTexture(cMap, repX, repY, true),
      bumpMap: makeTexture(cBump, repX, repY, false),
      roughnessMap: makeTexture(cRough, repX, repY, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 5. 金属（鍛金アンティーク真鍮・古美パティナ）プロシージャルテクスチャ (512 x 512)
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

    var sBrush = makeFbmSampler(256, function (u, v) { return anisoNoise2D(u, v, 14, 140, 811); });
    var sHammer = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 12, 3, 823); });
    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var brush = sBrush(u, v);
        var hammer = sHammer(u, v);
        var patina = Math.max(0, (0.44 - hammer) * 2.1);

        var sheen = 0.84 + brush * 0.16 + (hammer - 0.5) * 0.22;
        var r = (232 * (1 - patina * 0.42) + 118 * (patina * 0.42)) * sheen;
        var g = (182 * (1 - patina * 0.38) + 96 * (patina * 0.38)) * sheen;
        var b = (82 * (1 - patina * 0.25) + 58 * (patina * 0.25)) * sheen;

        dM[idx] = clampByte(r);
        dM[idx + 1] = clampByte(g);
        dM[idx + 2] = clampByte(b);
        dM[idx + 3] = 255;

        var bump = clampByte(108 + hammer * 102 + brush * 34);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bump;
        dB[idx + 3] = 255;

        var rough = clampByte(44 + (1 - hammer) * 48 + patina * 58 + (1 - brush) * 18);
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
  // 6. 水面（さざ波法線起伏・コースティクス・空映り用低粗さ） (512 x 512)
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

    var sw1 = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 10, 3, 907); });
    var sw2 = makeFbmSampler(128, function (u, v) { return fbmTile(u + 0.37, v + 0.21, 20, 3, 919); });
    var sFine = makeFbmSampler(128, function (u, v) { return anisoNoise2D(u, v, 36, 18, 929); });
    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var w1 = sw1(u, v);
        var w2 = sw2(u, v);
        var fine = sFine(u, v);
        var caustic = Math.pow(Math.max(0, 1 - Math.abs(w1 - w2) * 2.35), 3.2);

        var r = 166 + w1 * 32 + caustic * 56;
        var g = 212 + w1 * 26 + caustic * 42;
        var b = 234 + w1 * 18 + caustic * 22;

        dM[idx] = clampByte(r);
        dM[idx + 1] = clampByte(g);
        dM[idx + 2] = clampByte(b);
        dM[idx + 3] = 255;

        var bump = clampByte(84 + (w1 * 0.50 + w2 * 0.35 + fine * 0.15) * 155);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bump;
        dB[idx + 3] = 255;

        var rough = clampByte(14 + (1 - caustic) * 28 + fine * 10);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = rough;
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeTexture(cMap, 3, 7, true),
      bumpMap: makeTexture(cBump, 3, 7, false),
      roughnessMap: makeTexture(cRough, 3, 7, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 7. 屋根瓦3系統プロシージャルテクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createRoofTileTextures(paletteKey) {
    var key = paletteKey || 'terracotta';
    var baseR = 178, baseG = 74, baseB = 45, seed = 953;
    if (key === 'ochreSlate') {
      baseR = 144; baseG = 92; baseB = 52; seed = 971;
    } else if (key === 'blueSlate') {
      baseR = 78; baseG = 96; baseB = 114; seed = 983;
    }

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

    var cols = key === 'blueSlate' ? 11 : 10;
    var rows = 9;
    var sClay = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 24, 3, seed); });

    for (var y = 0; y < size; y++) {
      var v = y / size;
      var row = Math.floor(v * rows);
      var rv = (v * rows) - row;
      var rowIdx = ((row % rows) + rows) % rows;

      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;
        var cu = u * cols + (rowIdx % 2) * 0.5;
        var col = Math.floor(cu);
        var cf = cu - col;
        var colIdx = ((col % cols) + cols) % cols;

        var arch = key === 'blueSlate'
          ? (0.78 + 0.22 * Math.sin(cf * Math.PI))
          : Math.sin(cf * Math.PI);
        var overlapShadow = rv < 0.14 ? (0.52 + (rv / 0.14) * 0.48) : (0.86 + 0.14 * rv);
        var sideSeam = Math.min(cf, 1 - cf) < 0.045 ? 0.65 : 1.0;

        var clayNoise = sClay(u, v);
        var tileHue = hash2D(colIdx, rowIdx, seed + 17);
        var firing = 0.80 + tileHue * 0.38;

        var shade = (0.68 + arch * 0.34) * overlapShadow * sideSeam;
        var r = (baseR * firing + (clayNoise - 0.5) * 22) * shade;
        var g = (baseG * firing + (clayNoise - 0.5) * 16) * shade;
        var b = (baseB * firing + (clayNoise - 0.5) * 14) * shade;

        if (key === 'blueSlate') {
          var mossMask = Math.max(0, (clayNoise - 0.54) * 2.2) * (1 - rv * 0.65);
          if (mossMask > 0) {
            r = r * (1 - mossMask * 0.48) + 72 * (mossMask * 0.48);
            g = g * (1 - mossMask * 0.48) + 106 * (mossMask * 0.48);
            b = b * (1 - mossMask * 0.48) + 62 * (mossMask * 0.48);
          }
        }

        dM[idx] = clampByte(r);
        dM[idx + 1] = clampByte(g);
        dM[idx + 2] = clampByte(b);
        dM[idx + 3] = 255;

        var bump = clampByte((arch * 165 + rv * 65 + clayNoise * 24) * sideSeam);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bump;
        dB[idx + 3] = 255;

        var rough = clampByte((key === 'blueSlate' ? 118 : 134) + (1 - arch) * 52 + clayNoise * 28);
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
  // 8. 多層葉叢テクスチャ（8色相 setColorAt ＆頂点AOが鮮やかに発色する設計 512x512）
  // ---------------------------------------------------------------------------
  function createFoliageCanopyTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');

    ctxM.fillStyle = '#7A9A6A';
    ctxM.fillRect(0, 0, size, size);
    ctxB.fillStyle = '#383838';
    ctxB.fillRect(0, 0, size, size);
    ctxR.fillStyle = '#D8D8D8';
    ctxR.fillRect(0, 0, size, size);

    var layers = [
      { count: 420, rx: 18, ry: 9, colA: '#8CAB7B', colB: '#9AB889', bump: '#787878', rough: '#C4C4C4' },
      { count: 520, rx: 14, ry: 6.5, colA: '#B0CE9D', colB: '#C2DEB0', bump: '#B6B6B6', rough: '#AEAEAE' },
      { count: 380, rx: 10, ry: 4.8, colA: '#D8F0C8', colB: '#EAF8DC', bump: '#EFEFEF', rough: '#989898' }
    ];

    layers.forEach(function (L, li) {
      for (var i = 0; i < L.count; i++) {
        var s = 1013 + li * 311;
        var cx = hash2D(i, 1, s) * size;
        var cy = hash2D(i, 2, s) * size;
        var ang = hash2D(i, 3, s) * Math.PI * 2;
        var sc = 0.72 + hash2D(i, 4, s) * 0.58;
        var col = (i & 1) === 0 ? L.colA : L.colB;

        for (var oy = -1; oy <= 1; oy++) {
          for (var ox = -1; ox <= 1; ox++) {
            var px = cx + ox * size;
            var py = cy + oy * size;
            if (px < -30 || px > size + 30 || py < -30 || py > size + 30) continue;

            [
              { ctx: ctxM, fill: col },
              { ctx: ctxB, fill: L.bump },
              { ctx: ctxR, fill: L.rough }
            ].forEach(function (target) {
              var c = target.ctx;
              c.save();
              c.translate(px, py);
              c.rotate(ang);
              c.fillStyle = target.fill;
              c.beginPath();
              c.moveTo(-L.rx * sc, 0);
              c.quadraticCurveTo(0, -L.ry * sc, L.rx * sc, 0);
              c.quadraticCurveTo(0, L.ry * sc, -L.rx * sc, 0);
              c.fill();
              c.restore();
            });
          }
        }
      }
    });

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

    var sClod = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 28, 3, 1103); });
    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;
        var ridge = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 10);
        var clod = sClod(u, v);

        var baseR = isWet ? 74 : 152;
        var baseG = isWet ? 50 : 112;
        var baseB = isWet ? 33 : 68;
        var shade = 0.66 + ridge * 0.34 + (clod - 0.5) * 0.18;

        dM[idx] = clampByte(baseR * shade);
        dM[idx + 1] = clampByte(baseG * shade);
        dM[idx + 2] = clampByte(baseB * shade);
        dM[idx + 3] = 255;

        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(ridge * 180 + clod * 68);
        dB[idx + 3] = 255;

        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(isWet ? (82 + (1 - ridge) * 62) : (205 + (1 - ridge) * 40));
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
  // 9. 光の玉（二層水晶外殻用光脈テクスチャ）＆封蝋紋章テクスチャ (512 x 512)
  // ---------------------------------------------------------------------------
  function createOrbCrystalTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');

    var grad = ctxM.createRadialGradient(size * 0.36, size * 0.32, 14, size * 0.5, size * 0.5, size * 0.55);
    grad.addColorStop(0, '#FFFDF0');
    grad.addColorStop(0.42, '#FFD564');
    grad.addColorStop(0.82, '#EA9224');
    grad.addColorStop(1, '#BD6216');
    ctxM.fillStyle = grad;
    ctxM.fillRect(0, 0, size, size);

    for (var i = 0; i < 32; i++) {
      var cx = hash2D(i, 3, 1201) * size;
      var cy = hash2D(i, 7, 1201) * size;
      var rad = 20 + hash2D(i, 11, 1201) * 56;
      var g2 = ctxM.createRadialGradient(cx, cy, 2, cx, cy, rad);
      g2.addColorStop(0, 'rgba(255,252,224,0.52)');
      g2.addColorStop(1, 'rgba(255,190,60,0)');
      ctxM.fillStyle = g2;
      ctxM.beginPath();
      ctxM.arc(cx, cy, rad, 0, Math.PI * 2);
      ctxM.fill();
    }

    ctxB.fillStyle = '#808080';
    ctxB.fillRect(0, 0, size, size);
    for (var j = 0; j < 24; j++) {
      var bx = hash2D(j, 2, 1217) * size;
      var by = hash2D(j, 5, 1217) * size;
      var br = 18 + hash2D(j, 9, 1217) * 40;
      var gb = ctxB.createRadialGradient(bx, by, 1, bx, by, br);
      gb.addColorStop(0, 'rgba(255,255,255,0.28)');
      gb.addColorStop(1, 'rgba(128,128,128,0)');
      ctxB.fillStyle = gb;
      ctxB.beginPath();
      ctxB.arc(bx, by, br, 0, Math.PI * 2);
      ctxB.fill();
    }

    ctxR.fillStyle = '#0F0F0F';
    ctxR.fillRect(0, 0, size, size);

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

    ctxM.fillStyle = isMiracle ? '#B82C1E' : '#2C3D7A';
    ctxM.fillRect(0, 0, size, size);

    var g = ctxM.createRadialGradient(size * 0.42, size * 0.38, 18, size * 0.5, size * 0.5, size * 0.49);
    if (isMiracle) {
      g.addColorStop(0, '#EE5638');
      g.addColorStop(0.58, '#C93220');
      g.addColorStop(1, '#851A11');
    } else {
      g.addColorStop(0, '#5E7AC8');
      g.addColorStop(0.58, '#3B5196');
      g.addColorStop(1, '#202E61');
    }
    ctxM.fillStyle = g;
    ctxM.beginPath();
    ctxM.arc(256, 256, 248, 0, Math.PI * 2);
    ctxM.fill();

    var bRim = ctxB.createRadialGradient(256, 256, 152, 256, 256, 246);
    bRim.addColorStop(0, '#585858');
    bRim.addColorStop(0.32, '#DCDCDC');
    bRim.addColorStop(0.68, '#F4F4F4');
    bRim.addColorStop(1, '#787878');
    ctxB.fillStyle = bRim;
    ctxB.fillRect(0, 0, size, size);

    ctxR.fillStyle = '#444444';
    ctxR.fillRect(0, 0, size, size);

    ctxM.strokeStyle = isMiracle ? '#FFD97A' : '#BBD4FF';
    ctxM.lineWidth = 15;
    ctxM.beginPath();
    ctxM.arc(256, 256, 174, 0, Math.PI * 2);
    ctxM.stroke();

    ctxB.strokeStyle = '#EFEFEF';
    ctxB.lineWidth = 18;
    ctxB.beginPath();
    ctxB.arc(256, 256, 174, 0, Math.PI * 2);
    ctxB.stroke();

    if (isMiracle) {
      ctxM.fillStyle = '#FFE89A';
      ctxB.fillStyle = '#FFFFFF';
      ctxR.fillStyle = '#2E2E2E';
      for (var i = 0; i < 8; i++) {
        var ang = (i / 8) * Math.PI * 2;
        var rx = 256 + Math.cos(ang) * 118;
        var ry = 256 + Math.sin(ang) * 118;
        ctxM.beginPath(); ctxM.arc(rx, ry, 18, 0, Math.PI * 2); ctxM.fill();
        ctxB.beginPath(); ctxB.arc(rx, ry, 18, 0, Math.PI * 2); ctxB.fill();
        ctxR.beginPath(); ctxR.arc(rx, ry, 18, 0, Math.PI * 2); ctxR.fill();
      }
      ctxM.beginPath(); ctxM.arc(256, 256, 68, 0, Math.PI * 2); ctxM.fill();
      ctxB.beginPath(); ctxB.arc(256, 256, 68, 0, Math.PI * 2); ctxB.fill();
      ctxR.beginPath(); ctxR.arc(256, 256, 68, 0, Math.PI * 2); ctxR.fill();

      ctxM.fillStyle = '#9E2416';
      ctxM.beginPath();
      ctxM.arc(234, 245, 9, 0, Math.PI * 2);
      ctxM.arc(278, 245, 9, 0, Math.PI * 2);
      ctxM.fill();
      ctxM.strokeStyle = '#9E2416';
      ctxM.lineWidth = 9;
      ctxM.lineCap = 'round';
      ctxM.beginPath();
      ctxM.arc(256, 257, 22, 0.2, Math.PI - 0.2, false);
      ctxM.stroke();
    } else {
      ctxM.fillStyle = '#D4E4FF';
      ctxB.fillStyle = '#FFFFFF';
      ctxR.fillStyle = '#2E2E2E';
      var puffs = [[210, 246, 46], [256, 224, 56], [304, 246, 44], [256, 260, 48]];
      puffs.forEach(function (p) {
        ctxM.beginPath(); ctxM.arc(p[0], p[1], p[2], 0, Math.PI * 2); ctxM.fill();
        ctxB.beginPath(); ctxB.arc(p[0], p[1], p[2], 0, Math.PI * 2); ctxB.fill();
        ctxR.beginPath(); ctxR.arc(p[0], p[1], p[2], 0, Math.PI * 2); ctxR.fill();
      });
      ctxM.fillStyle = '#25356B';
      ctxM.beginPath();
      ctxM.arc(234, 245, 8.5, 0, Math.PI * 2);
      ctxM.arc(278, 245, 8.5, 0, Math.PI * 2);
      ctxM.fill();
      ctxM.strokeStyle = '#25356B';
      ctxM.lineWidth = 9;
      ctxM.lineCap = 'round';
      ctxM.beginPath();
      ctxM.arc(256, 282, 20, Math.PI + 0.35, -0.35, false);
      ctxM.stroke();

      ctxM.fillStyle = '#6CC8FF';
      ctxM.beginPath();
      ctxM.moveTo(310, 270);
      ctxM.quadraticCurveTo(326, 296, 310, 312);
      ctxM.quadraticCurveTo(294, 296, 310, 270);
      ctxM.fill();
    }

    return {
      map: makeClampedTexture(cMap, true),
      bumpMap: makeClampedTexture(cBump, false),
      roughnessMap: makeClampedTexture(cRough, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 10. 乗算減光対応の接触影2系統（外周alpha=0厳守）＋窓辺暖色グロウ＋雲ウィスプ
  // ---------------------------------------------------------------------------
  function createContactShadowTexture() {
    var size = 512;
    var c = makeCanvas(size, size);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(size, size);
    var d = img.data;
    for (var y = 0; y < size; y++) {
      var ny = (y / (size - 1) - 0.5) * 2.0;
      for (var x = 0; x < size; x++) {
        var nx = (x / (size - 1) - 0.5) * 2.0;
        var r = Math.sqrt(nx * nx + ny * ny);
        var alpha = 0.0;
        if (r < 0.32) {
          var t0 = r / 0.32;
          alpha = 0.90 - t0 * t0 * 0.12;
        } else if (r < 0.94) {
          var t1 = (r - 0.32) / 0.62;
          alpha = Math.pow(1.0 - t1, 2.15) * 0.78;
        }
        var idx = (y * size + x) * 4;
        d[idx] = 0;
        d[idx + 1] = 0;
        d[idx + 2] = 0;
        d[idx + 3] = clampByte(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    return makeClampedTexture(c, false);
  }

  function createContactShadowRectTexture() {
    var size = 512;
    var c = makeCanvas(size, size);
    var ctx = c.getContext('2d');
    var img = ctx.createImageData(size, size);
    var d = img.data;

    for (var y = 0; y < size; y++) {
      var v = y / (size - 1);
      var dy = Math.max(Math.abs(v - 0.5) - 0.28, 0);
      for (var x = 0; x < size; x++) {
        var u = x / (size - 1);
        var dx = Math.max(Math.abs(u - 0.5) - 0.28, 0);
        var dist = Math.sqrt(dx * dx + dy * dy) / 0.205;
        var alpha = dist >= 1.0 ? 0.0 : Math.pow(1.0 - dist, 1.95) * 0.90;
        var idx = (y * size + x) * 4;
        d[idx] = 0;
        d[idx + 1] = 0;
        d[idx + 2] = 0;
        d[idx + 3] = clampByte(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    return makeClampedTexture(c, false);
  }

  function createWarmGroundGlowTexture() {
    var size = 256;
    var c = makeCanvas(size, size);
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(128, 128, 6, 128, 128, 122);
    g.addColorStop(0.0, 'rgba(255, 198, 96, 0.92)');
    g.addColorStop(0.42, 'rgba(255, 166, 62, 0.42)');
    g.addColorStop(1.0, 'rgba(255, 145, 42, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    return makeClampedTexture(c, true);
  }

  function createCloudWispSpriteTextures() {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cAlpha = makeCanvas(size, size);
    var ctxM = cMap.getContext('2d');
    var ctxA = cAlpha.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgA = ctxA.createImageData(size, size);
    var dM = imgM.data, dA = imgA.data;

    var sWisp1 = makeFbmSampler(128, function (u, v) { return fbmTile(u, v, 4, 3, 2909); });
    var sWisp2 = makeFbmSampler(128, function (u, v) { return fbmTile(u + 0.23, v + 0.41, 10, 3, 2939); });
    for (var y = 0; y < size; y++) {
      var v = y / size;
      var ny = (v - 0.5) * 2.0;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var nx = (u - 0.5) * 2.0;
        var r = Math.sqrt(nx * nx + ny * ny);
        var idx = (y * size + x) * 4;

        var radial = 1.0 - smoothRange(0.18, 0.94, r);
        var wispFbm = sWisp1(u, v);
        var fineFbm = sWisp2(u, v);
        var fiber = wispFbm * 0.68 + fineFbm * 0.32;

        var alpha = radial * Math.max(0, Math.min(1, (fiber - 0.26) * 1.55));
        var topLift = Math.max(0, Math.min(1, 0.55 - ny * 0.38 + (fiber - 0.5) * 0.35));
        var cr = 198 + topLift * 49;
        var cg = 212 + topLift * 30;
        var cb = 232 + topLift * 10;

        dM[idx] = clampByte(cr);
        dM[idx + 1] = clampByte(cg);
        dM[idx + 2] = clampByte(cb);
        dM[idx + 3] = 255;

        var aByte = clampByte(alpha * 255);
        dA[idx] = dA[idx + 1] = dA[idx + 2] = aByte;
        dA[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxA.putImageData(imgA, 0, 0);

    return {
      map: makeClampedTexture(cMap, true),
      alphaMap: makeClampedTexture(cAlpha, false)
    };
  }

  // ---------------------------------------------------------------------------
  // 11. 文字を一切使わない「祈りの札」絵柄テクスチャ生成 (512 x 512 × 12種)
  // ---------------------------------------------------------------------------
  function drawWeatherBadge(ctx, kind) {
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

  var cachedWashiH = null;
  var cachedWashiV = null;
  function createPlaqueIllustrationSet(iconKey) {
    var size = 512;
    var cMap = makeCanvas(size, size);
    var cBump = makeCanvas(size, size);
    var cRough = makeCanvas(size, size);
    var ctx = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');

    var bg = ctx.createLinearGradient(0, 0, 0, size);
    bg.addColorStop(0, '#FCF2DC');
    bg.addColorStop(1, '#EED8AF');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    for (var i = 0; i < 180; i++) {
      var fx = hash2D(i, 1, 1409) * size;
      var fy = hash2D(i, 2, 1409) * size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(205,168,112,0.16)' : 'rgba(255,255,255,0.20)';
      ctx.beginPath();
      ctx.arc(fx, fy, 4 + hash2D(i, 3, 1409) * 14, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = '#C4833B';
    ctx.lineWidth = 16;
    ctx.strokeRect(24, 24, size - 48, size - 48);
    ctx.strokeStyle = '#E4B264';
    ctx.lineWidth = 6;
    ctx.strokeRect(38, 38, size - 76, size - 76);

    if (iconKey === 'bridge_rainbow') {
      drawWeatherBadge(ctx, 'sun');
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
      ctx.fillStyle = '#EF476F';
      ctx.beginPath();
      ctx.arc(247, 268, 12, 0, Math.PI * 2);
      ctx.arc(265, 268, 12, 0, Math.PI * 2);
      ctx.moveTo(236, 273); ctx.lineTo(256, 298); ctx.lineTo(276, 273);
      ctx.fill();
    } else if (iconKey === 'farm_rain') {
      drawWeatherBadge(ctx, 'rain');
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
      ctx.fillStyle = '#FFB703';
      ctx.beginPath();
      ctx.ellipse(296, 364, 36, 20, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(260, 368); ctx.lineTo(236, 350); ctx.lineTo(240, 386); ctx.closePath();
      ctx.fill();
    } else if (iconKey === 'festival_sun') {
      drawWeatherBadge(ctx, 'sun');
      ctx.fillStyle = '#E63946';
      ctx.fillRect(142, 286, 228, 36);
      ctx.fillStyle = '#FFF8E6';
      ctx.fillRect(188, 286, 46, 36);
      ctx.fillRect(278, 286, 46, 36);
      ctx.fillStyle = '#9C6644';
      ctx.fillRect(158, 322, 16, 112);
      ctx.fillRect(338, 322, 16, 112);
      ctx.fillRect(152, 382, 208, 52);
      [194, 256, 318].forEach(function (lx, i) {
        ctx.fillStyle = i % 2 === 0 ? '#FFB703' : '#FF595E';
        ctx.beginPath();
        ctx.ellipse(lx, 352, 18, 24, 0, 0, Math.PI * 2);
        ctx.fill();
      });
    } else if (iconKey === 'pasture_rain') {
      drawWeatherBadge(ctx, 'rain');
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

    var imgC = ctx.getImageData(0, 0, size, size);
    var dC = imgC.data;
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dB = imgB.data, dR = imgR.data;

    if (!cachedWashiH) {
      cachedWashiH = makeFbmSampler(256, function (u, v) { return anisoNoise2D(u, v, 18, 128, 1451); });
      cachedWashiV = makeFbmSampler(256, function (u, v) { return anisoNoise2D(u, v, 128, 18, 1459); });
    }
    for (var py = 0; py < size; py++) {
      var v = py / size;
      var dy = (v - 0.5) * 2.0;
      for (var px = 0; px < size; px++) {
        var u = px / size;
        var dx = (u - 0.5) * 2.0;
        var idx = (py * size + px) * 4;

        var fiberH = cachedWashiH(u, v);
        var fiberV = cachedWashiV(u, v);
        var washi = (fiberH * 0.55 + fiberV * 0.45 - 0.5) * 0.085;

        var cornerDist = Math.sqrt(dx * dx + dy * dy) / 1.4142;
        var vig = smoothRange(0.46, 1.0, cornerDist) * 0.135;

        var mulR = 1.0 + washi - vig * 0.85;
        var mulG = 1.0 + washi - vig * 1.05;
        var mulB = 1.0 + washi - vig * 1.32;

        dC[idx] = clampByte(dC[idx] * mulR);
        dC[idx + 1] = clampByte(dC[idx + 1] * mulG);
        dC[idx + 2] = clampByte(dC[idx + 2] * mulB);

        var lum = (dC[idx] * 0.3 + dC[idx + 1] * 0.59 + dC[idx + 2] * 0.11);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(96 + washi * 420 + lum * 0.22);
        dB[idx + 3] = 255;

        var onBorder = (px >= 18 && px <= 44) || (px >= size - 44 && px <= size - 18) ||
                       (py >= 18 && py <= 44) || (py >= size - 44 && py <= size - 18);
        var rough = onBorder ? 148 : (204 + (0.5 - fiberH) * 32);
        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(rough);
        dR[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgC, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    return {
      map: makeClampedTexture(cMap, true),
      bumpMap: makeClampedTexture(cBump, false),
      roughnessMap: makeClampedTexture(cRough, false)
    };
  }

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
      terrainGrassSoil: createTerrainGrassSoilTextures(), // 1024x1024 (repeat 5x5)
      distantMeadowDetail: createDistantMeadowDetailTextures(), // 1024x1024 第1遠景丘陵用
      cobbleEarthPath: createCobbleEarthPathTextures(),   // 512x512 (repeat 1x7)
      cedarWood: createWoodGrainTextures('cedar'),        // 1024x1024 不等幅5枚剥ぎ挽き板
      honeyOakWood: createWoodGrainTextures('oak'),       // 512x512 蜜色オーク
      timberDarkWood: createWoodGrainTextures('timber'),  // 512x512 木組み濃色古材梁
      strawFiber: createStrawFiberTextures(),             // 512x512 干し草・麦わら繊維バンプ
      stoneBrick: createStoneBrickTextures(),             // 512x512 乱積み自然石壁
      limePlaster: createLimePlasterTextures(),           // 512x512 コテ塗り漆喰壁
      runnerCloth: createFabricWovenTextures(
        { r: 158, g: 42, b: 58, trimR: 238, trimG: 188, trimB: 82 },
        { fourSidedTrim: true, repeatX: 1, repeatY: 1 }
      ),                                                  // 512x512 四辺金縁ランナー
      miraclePadCloth: createFabricWovenTextures({ r: 214, g: 78, b: 48, trimR: 252, trimG: 212, trimB: 98 }),
      sorryPadCloth: createFabricWovenTextures({ r: 62, g: 82, b: 152, trimR: 172, trimG: 204, trimB: 248 }),
      villageCloth: createFabricWovenTextures(
        { r: 244, g: 238, b: 226, trimR: 230, trimG: 218, trimB: 194 },
        { noTrim: true, repeatX: 2, repeatY: 2 }
      ),                                                  // 512x512 自然織り布（色乗算用無地）
      trayFeltCloth: createFabricWovenTextures(
        { r: 59, g: 37, b: 34, trimR: 59, trimG: 37, trimB: 34 },
        { noTrim: true, repeatX: 2, repeatY: 2 }
      ),                                                  // 512x512 却下木箱底の濃茶フェルト
      brushedBrass: createMetalBrushedBrassTextures(),    // 512x512 鍛金古美真鍮
      waterRipple: createWaterRippleTextures(),           // 512x512 波紋水面
      terracottaTile: createRoofTileTextures('terracotta'), // 512x512 素焼き赤瓦
      ochreSlateTile: createRoofTileTextures('ochreSlate'), // 512x512 古色アンバー褐瓦
      blueSlateTile: createRoofTileTextures('blueSlate'),   // 512x512 苔むした青灰スレート瓦
      foliageCanopy: createFoliageCanopyTextures(),       // 512x512 多層尖葉樹冠
      farmlandDry: createFarmlandFurrowTextures(false),   // 512x512
      farmlandWet: createFarmlandFurrowTextures(true),    // 512x512
      orbCrystal: createOrbCrystalTextures(),             // 512x512
      waxSealMiracle: createWaxSealTextures('miracle'),   // 512x512
      waxSealSorry: createWaxSealTextures('sorry'),       // 512x512
      contactShadow: createContactShadowTexture(),        // 512x512 二段減衰放射乗算Contact AO
      contactShadowRect: createContactShadowRectTexture(),// 512x512 角丸矩形SDF乗算Contact AO
      warmGroundGlow: createWarmGroundGlowTexture(),      // 256x256 窓辺・玄関灯の暖色接地明かり
      cloudWispSprite: createCloudWispSpriteTextures(),   // 512x512 雲フェザー用半透明ウィスプ
      plaques: plaques                                    // 512x512 x 12
    };
  }

  global.ProceduralTextures = {
    buildAllProceduralTextures: buildAllProceduralTextures,
    createRoofTileTextures: createRoofTileTextures,
    fbmTile: fbmTile,
    tileNoise2D: tileNoise2D,
    anisoNoise2D: anisoNoise2D,
    fbmAniso: fbmAniso,
    makeFbmSampler: makeFbmSampler,
    hash2D: hash2D
  };
})(window);
