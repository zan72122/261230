/*
 * js/cloudLayers.js
 * 独立モジュール：3階層立体積乱雲バンク＋リニア空間シルバーライニング＋外縁ウィスプ18枚＋周辺縁取り専用薄層4層雲ステージ（v3 全面刷新版）
 * - 村の上空およびカメラから村・風車丘・港・遠山を見通す中央視線通路には雲を一切置かず、窓口周囲と画面左右・下端の縁のみを額縁演出
 * - 3階層積雲シルエット（扁平凝結雲底 flatY=0.34・中間カリフラワー塔・非対称小雲房3〜4個）で素の楕円輪郭を完全排除
 * - 日向ウォームアイボリー(#F7F0E2)→中間クールパール(#BCCDE4)→雲底スレートインディゴ(#3C5075)→机直下濃藍(#22314C)の色温度陰影
 * - onBeforeCompile の加算位置を #include <tonemapping_fragment> 直前（リニア色空間・係数0.18）へ修正し白クリップを根絶
 */
(function (global) {
  'use strict';

  // 周辺縁取り専用の薄層4層（中央開口 holeRx 0.31..0.34、奥側中央視界コリドー完全透明）
  var LAYER_SPECS = [
    { y: -0.58, zCenter: -5.8,  scale: 56.0, holeRx: 0.31, holeRy: 0.27, offX:  0.35, offZ: -0.20, lobes: 7, phase: 0.4, opacity: 0.48, topR: 247, topG: 240, topB: 226, shadeR: 132, shadeG: 154, shadeB: 190, seed: 2101 },
    { y: -1.48, zCenter: -8.4,  scale: 62.0, holeRx: 0.32, holeRy: 0.28, offX: -0.85, offZ:  0.35, lobes: 8, phase: 1.5, opacity: 0.38, topR: 230, topG: 233, topB: 239, shadeR: 106, shadeG: 130, shadeB: 172, seed: 2203 },
    { y: -2.45, zCenter: -11.2, scale: 68.0, holeRx: 0.33, holeRy: 0.29, offX:  0.90, offZ:  0.40, lobes: 6, phase: 2.7, opacity: 0.28, topR: 206, topG: 219, topB: 236, shadeR:  82, shadeG: 106, shadeB: 150, seed: 2309 },
    { y: -3.50, zCenter: -14.0, scale: 74.0, holeRx: 0.34, holeRy: 0.30, offX: -0.75, offZ: -0.35, lobes: 7, phase: 3.9, opacity: 0.20, topR: 188, topG: 205, topB: 228, shadeR:  60, shadeG:  80, shadeB: 117, seed: 2411 }
  ];

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function smoothstep(e0, e1, x) {
    var t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  }

  function hash3D(ix, iy, iz, seed) {
    var n = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + (seed || 1) * 1442695041) | 0;
    n = ((n ^ (n >>> 13)) * 1274126177) | 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function valueNoise3D(x, y, z, seed) {
    var ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    var fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    fz = fz * fz * (3 - 2 * fz);

    var n000 = hash3D(ix, iy, iz, seed);
    var n100 = hash3D(ix + 1, iy, iz, seed);
    var n010 = hash3D(ix, iy + 1, iz, seed);
    var n110 = hash3D(ix + 1, iy + 1, iz, seed);
    var n001 = hash3D(ix, iy, iz + 1, seed);
    var n101 = hash3D(ix + 1, iy, iz + 1, seed);
    var n011 = hash3D(ix, iy + 1, iz + 1, seed);
    var n111 = hash3D(ix + 1, iy + 1, iz + 1, seed);

    var nx00 = n000 + (n100 - n000) * fx;
    var nx10 = n010 + (n110 - n010) * fx;
    var nx01 = n001 + (n101 - n001) * fx;
    var nx11 = n011 + (n111 - n011) * fx;
    var nxy0 = nx00 + (nx10 - nx00) * fy;
    var nxy1 = nx01 + (nx11 - nx01) * fy;
    return nxy0 + (nxy1 - nx00 + nx00 - nxy0) * fz;
  }

  function fbm3D(x, y, z, octaves, seed) {
    var sum = 0, amp = 0.5, norm = 0, f = 1.0;
    for (var i = 0; i < octaves; i++) {
      var ix = Math.floor(x * f), iy = Math.floor(y * f), iz = Math.floor(z * f);
      var fx = x * f - ix, fy = y * f - iy, fz = z * f - iz;
      fx = fx * fx * (3 - 2 * fx);
      fy = fy * fy * (3 - 2 * fy);
      fz = fz * fz * (3 - 2 * fz);
      var sd = seed + i * 53;
      var n000 = hash3D(ix, iy, iz, sd);
      var n100 = hash3D(ix + 1, iy, iz, sd);
      var n010 = hash3D(ix, iy + 1, iz, sd);
      var n110 = hash3D(ix + 1, iy + 1, iz, sd);
      var n001 = hash3D(ix, iy, iz + 1, sd);
      var n101 = hash3D(ix + 1, iy, iz + 1, sd);
      var n011 = hash3D(ix, iy + 1, iz + 1, sd);
      var n111 = hash3D(ix + 1, iy + 1, iz + 1, sd);
      var nx00 = n000 + (n100 - n000) * fx;
      var nx10 = n010 + (n110 - n010) * fx;
      var nx01 = n001 + (n101 - n001) * fx;
      var nx11 = n011 + (n111 - n011) * fx;
      var nxy0 = nx00 + (nx10 - nx00) * fy;
      var nxy1 = nx01 + (nx11 - nx01) * fy;
      sum += (nxy0 + (nxy1 - nxy0) * fz) * amp;
      norm += amp;
      f *= 2.05;
      amp *= 0.5;
    }
    return sum / norm;
  }

  // r128 の非インデックス IcosahedronGeometry を頂点溶接して滑らかな法線計算を可能にするテンプレート
  var weldedIcoCache = null;
  function getWeldedUnitIcosahedron() {
    if (weldedIcoCache) return weldedIcoCache;
    var raw = new THREE.IcosahedronGeometry(1, 5);
    var pos = raw.attributes.position;
    var map = {};
    var uniquePos = [];
    var indices = [];
    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var key = Math.round(x * 10000) + '_' + Math.round(y * 10000) + '_' + Math.round(z * 10000);
      var idx = map[key];
      if (idx === undefined) {
        idx = uniquePos.length / 3;
        map[key] = idx;
        uniquePos.push(x, y, z);
      }
      indices.push(idx);
    }
    raw.dispose();
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(uniquePos, 3));
    geo.setIndex(indices);
    weldedIcoCache = geo;
    return geo;
  }

  // 3階層（土台大雲房・中間カリフラワー塔・輪郭に非対称に飛び出す小雲房3〜4個）の積乱雲クラスタ生成
  function makeCumulusLobeCluster(spanX, spanY, spanZ, baseLobeCount, seed) {
    var lobes = [];
    var baseCount = Math.max(4, Math.floor(baseLobeCount * 0.55));
    var towerCount = Math.max(3, baseLobeCount - baseCount);
    var budCount = 3 + (seed % 2); // 3〜4個の非対称小雲房

    // ① 土台の大雲房（幅広で扁平な凝結雲底を形成）
    for (var i = 0; i < baseCount; i++) {
      var t = baseCount > 1 ? (i / (baseCount - 1)) - 0.5 : 0;
      var h1 = hash3D(i, 1, 7, seed);
      var h2 = hash3D(i, 3, 11, seed);
      var h3 = hash3D(i, 5, 19, seed);
      var arch = Math.cos(t * Math.PI * 0.85);
      lobes.push({
        tier: 0,
        ox: t * spanX * 1.18 + (h1 - 0.5) * spanX * 0.24,
        oy: (-0.24 + (h2 - 0.5) * 0.14) * spanY,
        oz: (h3 - 0.5) * spanZ * 0.72,
        rx: spanX * (0.44 + arch * 0.12 + h1 * 0.10),
        ry: spanY * (0.46 + h2 * 0.16),
        rz: spanZ * (0.46 + arch * 0.10 + h3 * 0.10)
      });
    }

    // ② 中間の盛り上がるカリフラワー塔（非対称な高さリズム）
    for (var j = 0; j < towerCount; j++) {
      var tj = towerCount > 1 ? (j / (towerCount - 1)) - 0.5 : 0;
      var k1 = hash3D(j + 20, 2, 9, seed);
      var k2 = hash3D(j + 20, 4, 13, seed);
      var k3 = hash3D(j + 20, 6, 23, seed);
      var spire = (j % 2 === 0 ? 0.34 : 0.08) + Math.cos(tj * Math.PI) * 0.28;
      var mul = 0.56 + k1 * 0.32;
      lobes.push({
        tier: 1,
        ox: tj * spanX * 0.92 + (k1 - 0.5) * spanX * 0.32,
        oy: (0.12 + spire + (k2 - 0.5) * 0.18) * spanY,
        oz: (k3 - 0.5) * spanZ * 0.68,
        rx: spanX * 0.38 * mul,
        ry: spanY * (0.66 + k2 * 0.34) * mul,
        rz: spanZ * 0.42 * mul
      });
    }

    // ③ 輪郭の縁に非対称に飛び出す小雲房（半径 0.32〜0.48倍 を3〜4個追加）
    for (var b = 0; b < budCount; b++) {
      var b1 = hash3D(b + 50, 7, 17, seed);
      var b2 = hash3D(b + 50, 11, 29, seed);
      var b3 = hash3D(b + 50, 13, 37, seed);
      var budScale = 0.32 + b1 * 0.16; // 0.32..0.48倍
      var ang = (b / budCount) * Math.PI * 1.65 - Math.PI * 0.32 + (b2 - 0.5) * 0.55;
      lobes.push({
        tier: 2,
        ox: Math.cos(ang) * spanX * (0.62 + b3 * 0.26),
        oy: (0.10 + Math.sin(Math.abs(ang)) * 0.42 + b2 * 0.26) * spanY,
        oz: (b3 - 0.5) * spanZ * 0.78,
        rx: spanX * 0.46 * budScale,
        ry: spanY * 0.58 * budScale,
        rz: spanZ * 0.48 * budScale
      });
    }

    return lobes;
  }

  // 3階層FBM変位Icosahedron雲房を結合し、3段色温度＋机下濃藍遮蔽を頂点カラーに焼き込む
  function buildCumulusBankGeometry(bankCenter, lobeSpecs, seed) {
    var proto = getWeldedUnitIcosahedron();
    var basePos = proto.attributes.position;
    var baseIdx = proto.index.array;
    var vPerLobe = basePos.count;
    var lobeCount = lobeSpecs.length;

    var totalVerts = vPerLobe * lobeCount;
    var totalIdx = baseIdx.length * lobeCount;
    var outPos = new Float32Array(totalVerts * 3);
    var outNorm = new Float32Array(totalVerts * 3);
    var outUV = new Float32Array(totalVerts * 2);
    var outCol = new Float32Array(totalVerts * 3);
    var outIdx = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);

    var bankMinY = 999, bankMaxY = -999;
    var lobeGeos = [];

    for (var l = 0; l < lobeCount; l++) {
      var sp = lobeSpecs[l];
      var lg = new THREE.BufferGeometry();
      var lPos = new Float32Array(vPerLobe * 3);

      for (var i = 0; i < vPerLobe; i++) {
        var ux = basePos.getX(i);
        var uy = basePos.getY(i);
        var uz = basePos.getZ(i);

        // 扁平な凝結雲底（uy < 0 を 0.34 倍に扁平化）
        var flatY = uy < 0 ? uy * 0.34 : uy;

        var wx0 = bankCenter[0] + sp.ox + ux * sp.rx;
        var wy0 = bankCenter[1] + sp.oy + flatY * sp.ry;
        var wz0 = bankCenter[2] + sp.oz + uz * sp.rz;

        var fbmLow = fbm3D(wx0 * 0.52, wy0 * 0.52, wz0 * 0.52, 3, seed + l * 17) - 0.38;
        var fbmHigh = fbm3D(wx0 * 1.55, wy0 * 1.55, wz0 * 1.55, 2, seed + 199 + l * 23) - 0.45;
        var disp = (fbmLow * 0.28 + fbmHigh * 0.095) * (0.42 + 0.58 * Math.max(0, uy));

        var px = sp.ox + ux * (sp.rx * (1.0 + disp));
        var py = sp.oy + flatY * (sp.ry * (1.0 + (uy > 0 ? disp * 1.22 : disp * 0.28)));
        var pz = sp.oz + uz * (sp.rz * (1.0 + disp));

        // 窓口カウンター天板領域では天板下面 (-0.22) 以下へ確実にクランプ
        var wX = bankCenter[0] + px;
        var wY = bankCenter[1] + py;
        var wZ = bankCenter[2] + pz;
        if (Math.abs(wX) < 5.48 && wZ > 0.02 && wZ < 4.48) {
          var inDeskX = 1.0 - smoothstep(4.88, 5.45, Math.abs(wX));
          var inDeskZ = smoothstep(0.04, 0.42, wZ) * (1.0 - smoothstep(4.02, 4.45, wZ));
          var clampMask = inDeskX * inDeskZ;
          if (clampMask > 0.01) {
            var maxAllowedWorldY = -0.26;
            if (wY > maxAllowedWorldY) {
              wY = wY * (1.0 - clampMask) + maxAllowedWorldY * clampMask;
              py = wY - bankCenter[1];
            }
          }
        }

        // 中奥の左右雲バンクが中央視線通路 x ∈ [-6.8, +6.8] へ張り出さない安全ガード
        if (Math.abs(bankCenter[0]) > 7.5) {
          var signX = bankCenter[0] > 0 ? 1 : -1;
          if (signX * wX < 6.85) {
            wX = signX * 6.85;
            px = wX - bankCenter[0];
          }
        }

        lPos[i * 3] = px;
        lPos[i * 3 + 1] = py;
        lPos[i * 3 + 2] = pz;

        if (py < bankMinY) bankMinY = py;
        if (py > bankMaxY) bankMaxY = py;
      }

      lg.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
      lg.setIndex(proto.index);
      lg.computeVertexNormals();
      lobeGeos.push(lg);
    }

    var sunX = 0.5481, sunY = 0.6852, sunZ = 0.4796;
    var spanY = Math.max(0.65, bankMaxY - bankMinY);

    // 雲の3段色温度グラデーション＋机下濃藍接触影
    // 日向雲頂 #F7F0E2 -> (0.969, 0.941, 0.886)
    // 中間散乱 #BCCDE4 -> (0.737, 0.804, 0.894)
    // 雲底・クレバス陰 #3C5075 -> (0.235, 0.314, 0.459)
    // 机直下接触影 #22314C -> (0.133, 0.192, 0.298)

    for (var m = 0; m < lobeCount; m++) {
      var g = lobeGeos[m];
      var gp = g.attributes.position.array;
      var gn = g.attributes.normal.array;
      var vOffset = m * vPerLobe;
      var iOffset = m * baseIdx.length;

      for (var k = 0; k < baseIdx.length; k++) {
        outIdx[iOffset + k] = baseIdx[k] + vOffset;
      }

      for (var vi = 0; vi < vPerLobe; vi++) {
        var vx = gp[vi * 3], vy = gp[vi * 3 + 1], vz = gp[vi * 3 + 2];
        var nx = gn[vi * 3], ny = gn[vi * 3 + 1], nz = gn[vi * 3 + 2];

        var dst3 = (vOffset + vi) * 3;
        var dst2 = (vOffset + vi) * 2;
        outPos[dst3] = vx;
        outPos[dst3 + 1] = vy;
        outPos[dst3 + 2] = vz;
        outNorm[dst3] = nx;
        outNorm[dst3 + 1] = ny;
        outNorm[dst3 + 2] = nz;

        var worldX = bankCenter[0] + vx;
        var worldY = bankCenter[1] + vy;
        var worldZ = bankCenter[2] + vz;

        outUV[dst2] = (worldX + worldZ * 0.45) * 0.24;
        outUV[dst2 + 1] = (worldY + worldZ * 0.55) * 0.24;

        var minOther = 9.0;
        for (var o = 0; o < lobeCount; o++) {
          if (o === m) continue;
          var osp = lobeSpecs[o];
          var dx = (vx - osp.ox) / osp.rx;
          var dy = (vy - osp.oy) / osp.ry;
          var dz = (vz - osp.oz) / osp.rz;
          var dEll = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (dEll < minOther) minOther = dEll;
        }
        var creviceAO = smoothstep(1.24, 0.82, minOther);

        var ndotl = nx * sunX + ny * sunY + nz * sunZ;
        var hNorm = clamp01((vy - bankMinY) / spanY);
        var upLight = clamp01(ny * 0.5 + 0.5);

        var lit = clamp01(hNorm * 0.44 + (ndotl * 0.5 + 0.5) * 0.42 + upLight * 0.18 - creviceAO * 0.40);

        var cr, cg, cb;
        if (lit < 0.50) {
          var tLow = lit / 0.50;
          cr = 0.235 + (0.737 - 0.235) * tLow;
          cg = 0.314 + (0.804 - 0.314) * tLow;
          cb = 0.459 + (0.894 - 0.459) * tLow;
        } else {
          var tHigh = (lit - 0.50) / 0.50;
          cr = 0.737 + (0.969 - 0.737) * tHigh;
          cg = 0.804 + (0.941 - 0.804) * tHigh;
          cb = 0.894 + (0.886 - 0.894) * tHigh;
        }

        if (Math.abs(worldX) < 5.15 && worldZ > -0.35 && worldZ < 3.75 && worldY < 0.18) {
          var oxMask = 1.0 - smoothstep(4.15, 5.10, Math.abs(worldX));
          var ozMask = smoothstep(-0.32, 0.35, worldZ) * (1.0 - smoothstep(2.85, 3.70, worldZ));
          var oyMask = 1.0 - smoothstep(-0.42, 0.14, worldY);
          var deskOcc = oxMask * ozMask * oyMask * 0.94;
          cr = cr * (1.0 - deskOcc) + 0.133 * deskOcc;
          cg = cg * (1.0 - deskOcc) + 0.192 * deskOcc;
          cb = cb * (1.0 - deskOcc) + 0.298 * deskOcc;
        }

        outCol[dst3] = cr;
        outCol[dst3 + 1] = cg;
        outCol[dst3 + 2] = cb;
      }

      g.dispose();
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(outUV, 2));
    merged.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
    merged.setIndex(new THREE.BufferAttribute(outIdx, 1));
    merged.computeBoundingSphere();
    return merged;
  }

  // 周辺縁取り専用の薄層4層棚雲テクスチャ生成（1024x1024、村・遠山方向の中央視線通路は alpha=0.0 完全透明）
  function buildCloudStratumTextures(spec) {
    var size = 1024;
    var cColor = document.createElement('canvas');
    cColor.width = size; cColor.height = size;
    var cAlpha = document.createElement('canvas');
    cAlpha.width = size; cAlpha.height = size;
    var cBump = document.createElement('canvas');
    cBump.width = size; cBump.height = size;

    var ctxC = cColor.getContext('2d');
    var ctxA = cAlpha.getContext('2d');
    var ctxB = cBump.getContext('2d');

    var imgC = ctxC.createImageData(size, size);
    var imgA = ctxA.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var dC = imgC.data, dA = imgA.data, dB = imgB.data;

    var fbm = global.ProceduralTextures.fbmTile;
    var makeSampler = global.ProceduralTextures.makeFbmSampler;
    var sampleBillow = makeSampler(256, function (u, v) { return fbm(u, v, 6, 4, spec.seed); });
    var sampleDetail = makeSampler(256, function (u, v) { return fbm(u + 0.17, v + 0.31, 16, 3, spec.seed + 71); });

    var centerU = 0.50 + (spec.offX || 0) / spec.scale;
    var centerV = 0.50 + (spec.offZ || 0) / spec.scale;
    var lobeCount = spec.lobes || 7;
    var lobePhase = spec.phase || 0;

    var angLutSize = 1024;
    var angLut = new Float32Array(angLutSize);
    for (var ai = 0; ai < angLutSize; ai++) {
      var a = (ai / angLutSize) * Math.PI * 2 - Math.PI;
      angLut[ai] = Math.sin(a * lobeCount + lobePhase) * 0.15 +
                   Math.cos(a * (lobeCount + 2) - lobePhase * 1.3) * 0.09;
    }

    var invHoleRx = 1.0 / spec.holeRx;
    var invHoleRy = 1.0 / spec.holeRy;

    for (var y = 0; y < size; y++) {
      var v = y / size;
      var dy = (v - centerV) * invHoleRy;
      var ey = (v - 0.5) * 2.0;

      // 奥側 (v < 0.52: 村全12区画・風車丘・港・遠山方向) の水平白帯を完全にゼロにする視線開放マスク
      var farHorizonClear = 1.0 - smoothstep(0.34, 0.48, v);
      var farT = v < 0.55 ? (1.0 - smoothstep(0.42, 0.55, v)) : 0.0;
      var widen = v < 0.55 ? (0.55 - v) * 0.78 : 0.0;

      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var vistaCorridor = 1.0;
        if (v < 0.55) {
          var centerOpen = 1.0 - smoothstep(spec.holeRx * 0.90 + widen, spec.holeRx * 1.45 + widen * 1.35, Math.abs(u - centerU));
          var clearVal = farT * centerOpen + farHorizonClear;
          if (clearVal >= 1.0) {
            dC[idx] = spec.shadeR;
            dC[idx + 1] = spec.shadeG;
            dC[idx + 2] = spec.shadeB;
            dC[idx + 3] = 255;
            dA[idx] = dA[idx + 1] = dA[idx + 2] = 0;
            dA[idx + 3] = 255;
            dB[idx] = dB[idx + 1] = dB[idx + 2] = 128;
            dB[idx + 3] = 255;
            continue;
          }
          vistaCorridor = 1.0 - clearVal;
        }

        var ex = (u - 0.5) * 2.0;
        var edgeDist = Math.sqrt(ex * ex + ey * ey);
        var outerFade = 1.0 - clamp01((edgeDist - 0.66) / 0.31);
        if (outerFade <= 0.0) {
          dC[idx] = spec.shadeR;
          dC[idx + 1] = spec.shadeG;
          dC[idx + 2] = spec.shadeB;
          dC[idx + 3] = 255;
          dA[idx] = dA[idx + 1] = dA[idx + 2] = 0;
          dA[idx + 3] = 255;
          dB[idx] = dB[idx + 1] = dB[idx + 2] = 128;
          dB[idx + 3] = 255;
          continue;
        }

        var billow = sampleBillow(u, v);
        var detail = sampleDetail(u, v);
        var density = billow * 0.70 + detail * 0.30;

        var dx = (u - centerU) * invHoleRx;
        var angIdx = (((Math.atan2(dy, dx) + Math.PI) * (angLutSize / (Math.PI * 2))) | 0) & (angLutSize - 1);
        var normHole = Math.sqrt(dx * dx + dy * dy) + angLut[angIdx] + (billow - 0.5) * 0.32;

        // normHole < 1.55 で緩やかにフェード
        var apertureMask = normHole < 1.55 ? smoothstep(0.92, 1.55, normHole) : 1.0;

        var rawAlpha = clamp01((density - 0.24) * 1.72) * apertureMask * outerFade * vistaCorridor;

        var sunSide = clamp01(0.52 + dx * 0.14 - dy * 0.12);
        var rimGlow = 0;
        if (normHole >= 0.90 && normHole <= 1.68) {
          var rt = 1.0 - Math.abs(normHole - 1.28) / 0.40;
          rimGlow = Math.max(0, rt) * (0.20 + sunSide * 0.18);
        }

        var selfShadow = smoothstep(0.28, 0.76, density);
        var lightMix = clamp01(selfShadow * 0.84 + rimGlow * 0.55);

        var r = spec.shadeR + (spec.topR - spec.shadeR) * lightMix + rimGlow * 24;
        var g = spec.shadeG + (spec.topG - spec.shadeG) * lightMix + rimGlow * 18;
        var b = spec.shadeB + (spec.topB - spec.shadeB) * lightMix + rimGlow * 8;

        dC[idx] = clampByte(r);
        dC[idx + 1] = clampByte(g);
        dC[idx + 2] = clampByte(b);
        dC[idx + 3] = 255;

        var aByte = clampByte(rawAlpha * 255);
        dA[idx] = dA[idx + 1] = dA[idx + 2] = aByte;
        dA[idx + 3] = 255;

        var bByte = clampByte(density * 255);
        dB[idx] = dB[idx + 1] = dB[idx + 2] = bByte;
        dB[idx + 3] = 255;
      }
    }

    ctxC.putImageData(imgC, 0, 0);
    ctxA.putImageData(imgA, 0, 0);
    ctxB.putImageData(imgB, 0, 0);

    var colorTex = new THREE.CanvasTexture(cColor);
    if (THREE.sRGBEncoding) colorTex.encoding = THREE.sRGBEncoding;
    var alphaTex = new THREE.CanvasTexture(cAlpha);
    var bumpTex = new THREE.CanvasTexture(cBump);

    return {
      map: colorTex,
      alphaMap: alphaTex,
      bumpMap: bumpTex
    };
  }

  function buildRimPuffTextures() {
    var size = 1024;
    var cMap = document.createElement('canvas');
    cMap.width = size; cMap.height = size;
    var cBump = document.createElement('canvas');
    cBump.width = size; cBump.height = size;
    var cRough = document.createElement('canvas');
    cRough.width = size; cRough.height = size;

    var ctxM = cMap.getContext('2d');
    var ctxB = cBump.getContext('2d');
    var ctxR = cRough.getContext('2d');
    var imgM = ctxM.createImageData(size, size);
    var imgB = ctxB.createImageData(size, size);
    var imgR = ctxR.createImageData(size, size);
    var dM = imgM.data, dB = imgB.data, dR = imgR.data;
    var fbm = global.ProceduralTextures.fbmTile;
    var makeSampler = global.ProceduralTextures.makeFbmSampler;
    var sampleN = makeSampler(256, function (u, v) { return fbm(u, v, 8, 4, 2801); });
    var sampleFine = makeSampler(256, function (u, v) { return fbm(u + 0.31, v + 0.19, 24, 3, 2833); });

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;
        var n = sampleN(u, v);
        var fine = sampleFine(u, v);
        var mix = n * 0.68 + fine * 0.32;

        dM[idx] = clampByte(232 + mix * 21);
        dM[idx + 1] = clampByte(235 + mix * 18);
        dM[idx + 2] = clampByte(241 + mix * 12);
        dM[idx + 3] = 255;

        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(86 + mix * 155);
        dB[idx + 3] = 255;

        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(208 + (1 - mix) * 42);
        dR[idx + 3] = 255;
      }
    }
    ctxM.putImageData(imgM, 0, 0);
    ctxB.putImageData(imgB, 0, 0);
    ctxR.putImageData(imgR, 0, 0);

    var map = new THREE.CanvasTexture(cMap);
    if (THREE.sRGBEncoding) map.encoding = THREE.sRGBEncoding;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    var bump = new THREE.CanvasTexture(cBump);
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    var rough = new THREE.CanvasTexture(cRough);
    rough.wrapS = rough.wrapT = THREE.RepeatWrapping;

    return { map: map, bumpMap: bump, roughnessMap: rough };
  }

  function createVolumetricCloudStage(scene, materialRegistry, texLib) {
    var root = new THREE.Group();
    root.name = 'VolumetricCloudStage';
    var layers = [];

    // 1. 周辺縁取り専用の薄層4層・半透明棚雲ステージ
    for (var i = LAYER_SPECS.length - 1; i >= 0; i--) {
      var spec = LAYER_SPECS[i];
      var texSet = buildCloudStratumTextures(spec);
      var mat = new THREE.MeshStandardMaterial({
        name: 'cloudLayerMat_' + i,
        map: texSet.map,
        alphaMap: texSet.alphaMap,
        bumpMap: texSet.bumpMap,
        bumpScale: 0.14,
        transparent: true,
        opacity: spec.opacity,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.18,
        depthWrite: false,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0.0
      });

      if (materialRegistry) {
        materialRegistry.push({
          name: 'cloudLayerMat_' + i,
          maps: 'map (1024x1024), alphaMap (1024x1024), bumpMap (1024x1024) peripheral framing stratum'
        });
      }

      var geo = new THREE.PlaneGeometry(spec.scale, spec.scale, 32, 32);
      geo.rotateX(-Math.PI / 2);
      var pos = geo.attributes.position;
      for (var p = 0; p < pos.count; p++) {
        var px = pos.getX(p);
        var pz = pos.getZ(p);
        var r2 = (px * px + pz * pz) / (spec.scale * spec.scale);
        var undulate = Math.sin(px * 0.22 + i * 0.9) * 0.16 + Math.cos(pz * 0.24 - i * 0.7) * 0.16;
        pos.setY(p, undulate - r2 * 0.85);
      }
      geo.computeVertexNormals();

      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, spec.y, spec.zCenter);
      mesh.renderOrder = -24 + (LAYER_SPECS.length - i);
      root.add(mesh);

      layers.push({
        index: i,
        spec: spec,
        mesh: mesh,
        material: mat,
        baseX: 0,
        baseZ: spec.zCenter
      });
    }

    // 2. 窓口机を支える立体積乱雲バンク＋画面左右外縁の積乱雲（リニア色空間シルバーライニング）
    var puffTex = buildRimPuffTextures();
    var rimPuffMat = new THREE.MeshStandardMaterial({
      name: 'cloudRimPuffMat',
      map: puffTex.map,
      bumpMap: puffTex.bumpMap,
      bumpScale: 0.06,
      roughnessMap: puffTex.roughnessMap,
      roughness: 0.94,
      metalness: 0.0,
      vertexColors: true,
      envMapIntensity: 0.20,
      emissive: new THREE.Color(0x000000),
      emissiveIntensity: 0.0
    });

    // トーンマッピング直前（リニア色空間）で控えめに太陽透過光（係数 0.18）を加算
    rimPuffMat.customProgramCacheKey = function () { return 'cumulus_silver_lining_v3_linear'; };
    rimPuffMat.onBeforeCompile = function (shader) {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vSunScatterBias;'
        )
        .replace(
          '#include <beginnormal_vertex>',
          '#include <beginnormal_vertex>\n' +
          'vec3 worldNormApprox = normalize(mat3(modelMatrix) * objectNormal);\n' +
          'vec3 sunWorldDir = normalize(vec3(16.0, 20.0, 14.0));\n' +
          'vSunScatterBias = clamp(0.32 + 0.38 * max(0.0, worldNormApprox.y) + 0.32 * max(0.0, dot(worldNormApprox, sunWorldDir)), 0.0, 1.05);'
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vSunScatterBias;'
        )
        .replace(
          '#include <tonemapping_fragment>',
          'float viewFacing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);\n' +
          'float silverRim = pow(1.0 - viewFacing, 2.4);\n' +
          'float occAtten = smoothstep(0.24, 0.72, dot(diffuseColor.rgb, vec3(0.3333)));\n' +
          'gl_FragColor.rgb += vec3(1.0, 0.90, 0.70) * (silverRim * 0.18 * vSunScatterBias * occAtten);\n' +
          '#include <tonemapping_fragment>'
        );
    };

    if (materialRegistry) {
      materialRegistry.push({
        name: 'cloudRimPuffMat',
        maps: 'map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024) + 3-stage color-temp vertexColors + linear silver-lining (0.18)'
      });
    }

    var bankDefinitions = [
      // 机直下の土台雲3基 (y: -0.94..-1.02, 天板下クランプ maxAllowedWorldY = -0.22)
      { pos: [-3.85, -0.94,  2.15], span: [2.45, 0.74, 1.88], lobes:  9, seed: 3101 },
      { pos: [ 0.00, -1.02,  2.45], span: [3.25, 0.72, 1.98], lobes: 11, seed: 3119 },
      { pos: [ 3.85, -0.94,  2.15], span: [2.45, 0.74, 1.88], lobes:  9, seed: 3137 },
      // 机両袖外側の袖雲2基 (x: ±6.15, y: -0.45)
      { pos: [-6.15, -0.45,  1.62], span: [1.38, 0.86, 1.65], lobes:  8, seed: 3163 },
      { pos: [ 6.15, -0.45,  1.62], span: [1.38, 0.86, 1.65], lobes:  8, seed: 3181 },
      // 中奥の左右雲バンク6基：|x| = 8.6, 12.4, 16.8 / y = -0.55, -1.38, -2.28 で中央 x ∈ [-6.8, +6.8] を完全開放
      { pos: [-8.60, -0.55, -1.15], span: [1.52, 1.24, 1.95], lobes:  8, seed: 3203 },
      { pos: [ 8.60, -0.55, -1.15], span: [1.52, 1.24, 1.95], lobes:  8, seed: 3221 },
      { pos: [-12.4, -1.38, -6.40], span: [2.35, 1.52, 2.50], lobes: 10, seed: 3307 },
      { pos: [ 12.4, -1.38, -6.40], span: [2.35, 1.52, 2.50], lobes: 10, seed: 3329 },
      { pos: [-16.8, -2.28, -13.2], span: [3.05, 1.82, 3.05], lobes: 10, seed: 3407 },
      { pos: [ 16.8, -2.28, -13.2], span: [3.05, 1.82, 3.05], lobes: 10, seed: 3433 }
    ];

    var puffGroup = new THREE.Group();
    var rimPuffs = [];
    bankDefinitions.forEach(function (bd, idx) {
      var lobeList = makeCumulusLobeCluster(bd.span[0], bd.span[1], bd.span[2], bd.lobes, bd.seed);
      var bankGeo = buildCumulusBankGeometry(bd.pos, lobeList, bd.seed);
      var m = new THREE.Mesh(bankGeo, rimPuffMat);
      m.position.set(bd.pos[0], bd.pos[1], bd.pos[2]);
      m.receiveShadow = true;
      m.castShadow = true;
      puffGroup.add(m);
      rimPuffs.push({ mesh: m, baseY: bd.pos[1], phase: idx * 0.68 });
    });
    root.add(puffGroup);

    // 3. 積乱雲の輪郭のみを柔らかく溶かす半透明クラウドウィスプ18枚（机下裾 y <= -0.88 または画面左右外縁 |wx| >= 8.0 厳格制限）
    var wispTex = (texLib && texLib.cloudWispSprite) ? texLib.cloudWispSprite : null;
    var cloudWisps = [];
    if (wispTex) {
      var wispGroup = new THREE.Group();
      var wispTiers = [
        { name: 'cloudWispTopMat',   color: 0xF7F0E2, opacity: 0.26 },
        { name: 'cloudWispMidMat',   color: 0xC8D8EC, opacity: 0.22 },
        { name: 'cloudWispLowMat',   color: 0x7A93BA, opacity: 0.19 },
        { name: 'cloudWispShadeMat', color: 0x455B82, opacity: 0.16 }
      ];
      var wispMats = wispTiers.map(function (wt, ti) {
        var wm = new THREE.MeshStandardMaterial({
          name: wt.name,
          map: wispTex.map,
          alphaMap: wispTex.alphaMap,
          color: wt.color,
          transparent: true,
          opacity: wt.opacity,
          depthWrite: false,
          roughness: 0.95,
          metalness: 0.0,
          envMapIntensity: 0.16,
          side: THREE.DoubleSide
        });
        if (ti === 0 && materialRegistry) {
          materialRegistry.push({
            name: 'cloudWispSpriteMat',
            maps: 'map (512x512), alphaMap (512x512) 18 outer-edge translucent cloud wisps (opacity 0.16..0.26)'
          });
        }
        return wm;
      });

      var wispPlaneGeo = new THREE.PlaneGeometry(1, 1);
      var wispCount = 18;
      for (var wi = 0; wi < wispCount; wi++) {
        var hA = hash3D(wi, 2, 5, 3701);
        var hB = hash3D(wi, 7, 13, 3701);
        var hC = hash3D(wi, 11, 17, 3701);

        var wx, wy, wz, tierIdx, sx, sy, rotY;
        if (wi < 6) {
          // 机下裾のみ (y <= -0.88 を厳守)
          var uDesk = (wi / 5) - 0.5;
          wx = uDesk * 9.2 + (hA - 0.5) * 0.6;
          wy = Math.min(-0.90, -1.04 + (hB - 0.5) * 0.18);
          wz = 2.85 + (1.0 - Math.abs(uDesk)) * 0.45 + (hC - 0.5) * 0.30;
          sx = 2.2 + hA * 1.1;
          sy = 1.15 + hB * 0.45;
          tierIdx = Math.abs(wx) < 3.6 ? 3 : 2;
          rotY = -uDesk * 0.30;
        } else {
          // 左右外縁のみ (|wx| >= 8.0 を厳守、計12枚)
          var side = (wi % 2 === 0) ? -1 : 1;
          var depthIdx = Math.floor((wi - 6) / 2) / 5; // 0..1
          var absX = Math.max(8.15, 8.35 + depthIdx * 8.6 + (hA - 0.5) * 0.9);
          wx = side * absX;
          wy = -0.52 - depthIdx * 2.05 + (hB - 0.5) * 0.38;
          wz = 0.2 - depthIdx * 15.2 + (hC - 0.5) * 1.2;
          sx = 2.3 + depthIdx * 2.2 + hA * 0.6;
          sy = 1.4 + depthIdx * 1.2 + hB * 0.5;
          tierIdx = hB > 0.65 ? 0 : (hB > 0.34 ? 1 : (wy < -1.6 ? 3 : 2));
          rotY = side * (-0.34 + depthIdx * 0.14);
        }

        var wmMesh = new THREE.Mesh(wispPlaneGeo, wispMats[tierIdx]);
        wmMesh.position.set(wx, wy, wz);
        wmMesh.scale.set(sx, sy, 1);
        wmMesh.rotation.set(-0.20 + (hC - 0.5) * 0.14, rotY, (hA - 0.5) * 0.30);
        wmMesh.renderOrder = -6;
        wispGroup.add(wmMesh);
        cloudWisps.push({
          mesh: wmMesh,
          baseX: wx,
          baseY: wy,
          isDeskHem: wi < 6,
          phase: wi * 0.53
        });
      }
      root.add(wispGroup);
    }

    // 4. 雲の切れ間を貫く透過光柱（奇跡発動時：ピーク opacity 0.26 に抑制）
    var shaftGeo = new THREE.CylinderGeometry(0.65, 2.6, 9.5, 28, 1, true);
    var shaftMat = new THREE.MeshBasicMaterial({
      color: 0xFFE28A,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false
    });
    var lightShaft = new THREE.Mesh(shaftGeo, shaftMat);
    lightShaft.position.set(0, -3.2, -16.0);
    root.add(lightShaft);

    scene.add(root);

    var transmissionTimer = 0;
    var transmissionColor = new THREE.Color(0xFFE082);

    function triggerLightTransmission(kind, targetWorldPos) {
      transmissionTimer = 1.0;
      if (kind === 'rain' || kind === 'calm') {
        transmissionColor.setHex(0x7CD4FF);
      } else {
        transmissionColor.setHex(0xFFE07D);
      }
      shaftMat.color.copy(transmissionColor);
      if (targetWorldPos) {
        lightShaft.position.x = targetWorldPos.x * 0.85;
        lightShaft.position.z = targetWorldPos.z * 0.82;
      }
    }

    function update(elapsed, dt) {
      for (var i = 0; i < layers.length; i++) {
        var L = layers[i];
        L.mesh.position.x = L.baseX + Math.sin(elapsed * 0.22 + L.index * 0.85) * (0.30 + L.index * 0.08);
        L.mesh.position.z = L.baseZ + Math.cos(elapsed * 0.18 + L.index * 0.65) * (0.22 + L.index * 0.06);

        if (transmissionTimer > 0) {
          var wave = Math.max(0, Math.sin((1 - transmissionTimer) * Math.PI * 1.45 - (L.index * 0.14)));
          L.material.emissive.copy(transmissionColor);
          L.material.emissiveIntensity = wave * 0.38;
        } else {
          L.material.emissiveIntensity = 0.0;
        }
      }

      for (var j = 0; j < rimPuffs.length; j++) {
        var rp = rimPuffs[j];
        rp.mesh.position.y = rp.baseY + Math.sin(elapsed * 0.80 + rp.phase) * 0.028;
      }

      for (var w = 0; w < cloudWisps.length; w++) {
        var cw = cloudWisps[w];
        var nextX = cw.baseX + Math.sin(elapsed * 0.52 + cw.phase) * 0.08;
        var nextY = cw.baseY + Math.cos(elapsed * 0.68 + cw.phase) * 0.03;
        if (cw.isDeskHem) {
          nextY = Math.min(-0.88, nextY);
        } else {
          nextX = (cw.baseX > 0 ? 1 : -1) * Math.max(8.0, Math.abs(nextX));
        }
        cw.mesh.position.x = nextX;
        cw.mesh.position.y = nextY;
      }

      if (transmissionTimer > 0) {
        transmissionTimer = Math.max(0, transmissionTimer - dt * 0.70);
        shaftMat.opacity = Math.sin(transmissionTimer * Math.PI) * 0.26;
        lightShaft.rotation.y += dt * 0.8;
      } else {
        shaftMat.opacity = 0;
      }
    }

    return {
      group: root,
      layerCount: LAYER_SPECS.length,
      layers: layers,
      triggerLightTransmission: triggerLightTransmission,
      update: update
    };
  }

  global.CloudLayersModule = {
    LAYER_COUNT: LAYER_SPECS.length,
    createVolumetricCloudStage: createVolumetricCloudStage
  };
})(window);
