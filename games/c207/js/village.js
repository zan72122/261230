/*
 * js/village.js
 * 眼下の箱庭3D村ジオラマ＆継ぎ目ゼロ360度4層遠景ランドスケープモジュール（v3 全面刷新版）
 * - 素材別BRDF完全分離（花弁・干し草マット自然素材、サフラン衣装布、素焼きビスク肌、クリアコート塗装玩具、鍛金真鍮金属限定、鏡面水面）
 * - 木目・草目を潰さない乗算減光 Contact AO (CustomBlending: ZeroFactor, OneMinusSrcAlphaFactor) ＋ 窓辺・玄関灯の暖色接地明かり
 * - 村地形外縁 (-1.25m 潜り込み) → 360度環状パッチワーク丘陵 (r=24..118) → 凹型裾野3列重層山脈 → 360度アルプス遠山 (r=94..156) の完全連続空間
 * - 広葉樹3原型＋針葉樹2原型＋糸杉＋低木×8色相樹葉パレット×スケール0.62..1.58×異方比率×傾き＋果樹園5本の多様化
 * - 家並み8棟＋水車小屋の大窓(0.32x0.36)・4色鎧戸・妻丸窓・玄関庇＆アンバー玄関灯・高煙突(煙6棟)・石垣・薪棚・菜園・屋根付き井戸・荷車・ベンチ
 * - 木造船体ジオメトリ（尖船首・シアライン・トランサム・窪みデッキ・腰掛け板・舵）・厚板隙間桟橋＋ボラード・葉束ロゼット作物・紅白交互幌・花弁クラスタ・袖腕＆帽子髪型付き村人
 * - 12区画のきせき／コミカル落胆構造と水系状態伝播（雨区画→河川水位・流速→港満潮＆河口魚群ジャンプ）を完全維持
 */
(function (global) {
  'use strict';

  function clamp01(v) {
    return v < 0 ? 0 : (v > 1 ? 1 : v);
  }

  function smoothstep(e0, e1, x) {
    var t = clamp01((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  }

  function hash2(a, b, seed) {
    var n = (a * 374761393 + b * 668265263 + (seed || 1) * 1442695041) | 0;
    n = ((n ^ (n >>> 13)) * 1274126177) | 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function noise2D(x, z, seed) {
    var ix = Math.floor(x), iz = Math.floor(z);
    var fx = x - ix, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx);
    fz = fz * fz * (3 - 2 * fz);
    var v00 = hash2(ix, iz, seed);
    var v10 = hash2(ix + 1, iz, seed);
    var v01 = hash2(ix, iz + 1, seed);
    var v11 = hash2(ix + 1, iz + 1, seed);
    var vx0 = v00 + (v10 - v00) * fx;
    var vx1 = v01 + (v11 - v01) * fx;
    return vx0 + (vx1 - vx0) * fz;
  }

  function fbm2D(x, z, octaves, seed) {
    var s = 0, amp = 0.5, norm = 0, f = 1.0;
    for (var i = 0; i < octaves; i++) {
      s += noise2D(x * f, z * f, seed + i * 43) * amp;
      norm += amp;
      f *= 2.03;
      amp *= 0.5;
    }
    return s / norm;
  }

  function normalizeArchitecturalUVs(geometry, scaleU, scaleV) {
    geometry.computeVertexNormals();
    var pos = geometry.attributes.position;
    var norm = geometry.attributes.normal;
    var uv = geometry.attributes.uv;
    if (!uv) return geometry;
    var su = scaleU || 0.5;
    var sv = scaleV || 0.5;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      var nx = Math.abs(norm.getX(i));
      var ny = Math.abs(norm.getY(i));
      var nz = Math.abs(norm.getZ(i));
      if (ny >= nx && ny >= nz) {
        uv.setXY(i, x * su, z * sv);
      } else if (nz >= nx) {
        uv.setXY(i, x * su, y * sv);
      } else {
        uv.setXY(i, z * su, y * sv);
      }
    }
    uv.needsUpdate = true;
    return geometry;
  }

  function createDisplacedLobeGeometry(rx, ry, rz, detail, noiseAmp, seed, flattenBottom) {
    var raw = new THREE.IcosahedronGeometry(1, detail);
    var rPos = raw.attributes.position;
    var map = {};
    var uPos = [];
    var uUV = [];
    var indices = [];

    for (var i = 0; i < rPos.count; i++) {
      var x = rPos.getX(i), y = rPos.getY(i), z = rPos.getZ(i);
      var key = Math.round(x * 10000) + '_' + Math.round(y * 10000) + '_' + Math.round(z * 10000);
      var idx = map[key];
      if (idx === undefined) {
        idx = uPos.length / 3;
        map[key] = idx;
        var fy = (flattenBottom && y < 0) ? y * flattenBottom : y;
        var n1 = fbm2D(x * 2.1 + z * 1.3, y * 2.1 - z * 0.9, 3, seed) - 0.48;
        var d = 1.0 + n1 * noiseAmp;
        var px = x * rx * d;
        var py = fy * ry * (1.0 + n1 * noiseAmp * 0.85);
        var pz = z * rz * d;
        uPos.push(px, py, pz);
        uUV.push((x + z) * 0.5 + 0.5, y * 0.5 + 0.5);
      }
      indices.push(idx);
    }
    raw.dispose();

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(uPos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uUV, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function mergeColoredGeometries(parts) {
    var posArr = [], normArr = [], uvArr = [], colArr = [];
    for (var p = 0; p < parts.length; p++) {
      var g = parts[p].geo;
      var ox = parts[p].ox || 0, oy = parts[p].oy || 0, oz = parts[p].oz || 0;
      var nonIdx = g.index ? g.toNonIndexed() : g;
      var gp = nonIdx.attributes.position;
      var gn = nonIdx.attributes.normal;
      var gu = nonIdx.attributes.uv;
      var gc = nonIdx.attributes.color;

      for (var i = 0; i < gp.count; i++) {
        posArr.push(gp.getX(i) + ox, gp.getY(i) + oy, gp.getZ(i) + oz);
        normArr.push(gn ? gn.getX(i) : 0, gn ? gn.getY(i) : 1, gn ? gn.getZ(i) : 0);
        uvArr.push(gu ? gu.getX(i) : 0, gu ? gu.getY(i) : 0);
        if (gc) {
          colArr.push(gc.getX(i), gc.getY(i), gc.getZ(i));
        } else {
          colArr.push(1, 1, 1);
        }
      }
      if (nonIdx !== g) nonIdx.dispose();
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    out.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
    out.computeBoundingSphere();
    return out;
  }

  // 樹冠・幹の上下頂点AO：下側・内側を冷たい深緑青（0.34倍）、日向頂部を暖かい陽光緑（1.08倍）へシフト
  function applyVerticalVertexAO(geo, minY, maxY, bottomShade, topShade, innerDarken) {
    var pos = geo.attributes.position;
    var norm = geo.attributes.normal;
    var cols = new Float32Array(pos.count * 3);
    var span = Math.max(0.05, maxY - minY);
    for (var i = 0; i < pos.count; i++) {
      var y = pos.getY(i);
      var ny = norm ? norm.getY(i) : 0.5;
      var nx = norm ? norm.getX(i) : 0.0;
      var nz = norm ? norm.getZ(i) : 0.0;
      var t = clamp01((y - minY) / span);
      var sunDot = clamp01((nx * 0.55 + ny * 0.68 + nz * 0.48) * 0.5 + 0.5);
      var mixT = clamp01(t * 0.66 + sunDot * 0.34);
      var shade = bottomShade + (topShade - bottomShade) * mixT;
      if (innerDarken) {
        var rHoriz = Math.sqrt(pos.getX(i) * pos.getX(i) + pos.getZ(i) * pos.getZ(i));
        shade *= (0.80 + 0.20 * clamp01(rHoriz / innerDarken));
      }
      // 陰側(mixT=0)は冷たい深緑青寄り、日向頂部(mixT=1)は暖かい陽光緑へ色温度シフト
      cols[i * 3]     = shade * (0.84 + mixT * 0.22);
      cols[i * 3 + 1] = shade * (0.98 + mixT * 0.05);
      cols[i * 3 + 2] = shade * (1.16 - mixT * 0.26);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    return geo;
  }

  // 尖った船首(ステム)・反り上がるシアライン・平らなトランサム・内側が窪んだ船底デッキを持つ木造船体ジオメトリ
  // ローカル +X が船首(ステム)、-X が船尾(トランサム)
  function buildWoodenBoatHullGeometry(length, halfBeam, depth, sheerBow, sheerStern) {
    var nU = 18; // 長手分割 (u=0 船尾トランサム .. u=1 船首ステム)
    var nV = 12; // 横断面分割 (左外舷 -> キール底 -> 右外舷)
    var pos = [];
    var uv = [];
    var idx = [];

    function hullPoint(u, s) {
      // s ∈ [-1, +1]: -1=左舷ガンネル, 0=キール底, +1=右舷ガンネル
      var x = (u - 0.46) * length;
      // 船首 u->1 で鋭く尖り、船尾 u=0 でトランサム幅(0.54)を残す船幅エンベロープ
      var bowTaper = Math.pow(Math.max(0.0001, 1.0 - Math.pow(u, 1.55)), 0.68);
      var sternShape = 0.56 + 0.44 * smoothstep(0.0, 0.36, u);
      var wEnv = halfBeam * bowTaper * sternShape;

      var absS = Math.abs(s);
      var signS = s < 0 ? -1 : 1;
      var z = signS * wEnv * Math.pow(absS, 0.76);

      var sheer = sheerStern * (1.0 - u) + (sheerBow * u * u) + Math.pow(1.0 - u, 2.2) * sheerStern * 0.35;
      var keelRise = smoothstep(0.72, 1.0, u) * depth * 0.55 + (1.0 - smoothstep(0.0, 0.16, u)) * depth * 0.18;
      var yBottom = -depth + keelRise;
      var yTop = sheer;
      var y = yBottom + (yTop - yBottom) * Math.pow(absS, 1.48);
      return [x, y, z];
    }

    // 1. 外殻サーフェス
    for (var iu = 0; iu <= nU; iu++) {
      var u = iu / nU;
      for (var iv = 0; iv <= nV; iv++) {
        var s = (iv / nV) * 2.0 - 1.0;
        var p = hullPoint(u, s);
        pos.push(p[0], p[1], p[2]);
        uv.push(u * 2.0, (iv / nV) * 1.5);
      }
    }
    for (var r = 0; r < nU; r++) {
      for (var c = 0; c < nV; c++) {
        var a = r * (nV + 1) + c;
        var b = a + 1;
        var c1 = a + (nV + 1);
        var d1 = c1 + 1;
        idx.push(a, c1, b, b, c1, d1);
      }
    }

    // 2. 内側が窪んだ船底コックピット内壁＆船底デッキ床
    var innerBase = pos.length / 3;
    for (var iu2 = 0; iu2 <= nU; iu2++) {
      var u2 = iu2 / nU;
      for (var iv2 = 0; iv2 <= nV; iv2++) {
        var s2 = (iv2 / nV) * 2.0 - 1.0;
        var pOut = hullPoint(u2, s2);
        var absS2 = Math.abs(s2);
        // ガンネル縁は外殻と一致し、内側では船底デッキ高さ (-depth * 0.42) で平らな床になる
        var deckFloorY = -depth * 0.40 + smoothstep(0.75, 1.0, u2) * depth * 0.35;
        var wallT = smoothstep(0.58, 1.0, absS2);
        var pyIn = deckFloorY * (1.0 - wallT) + (pOut[1] - 0.015) * wallT;
        var pzIn = pOut[2] * (0.86 + 0.14 * wallT);
        var pxIn = pOut[0] * (0.96 + 0.04 * wallT);
        pos.push(pxIn, pyIn, pzIn);
        uv.push(u2 * 2.0, (iv2 / nV) * 1.5);
      }
    }
    for (var r2 = 0; r2 < nU; r2++) {
      for (var c2 = 0; c2 < nV; c2++) {
        var ia = innerBase + r2 * (nV + 1) + c2;
        var ib = ia + 1;
        var ic = ia + (nV + 1);
        var id = ic + 1;
        // 内向き法線のため逆順インデックス
        idx.push(ia, ib, ic, ib, id, ic);
      }
    }

    // 3. 平らな船尾トランサム板 (u = 0)
    var transomCenterIdx = pos.length / 3;
    var pSternMid = hullPoint(0, 0);
    var pSternGun = hullPoint(0, 1);
    var midY = (pSternMid[1] + pSternGun[1]) * 0.55;
    pos.push(pSternMid[0], midY, 0);
    uv.push(0.5, 0.5);
    var transomRingStart = pos.length / 3;
    for (var iv3 = 0; iv3 <= nV; iv3++) {
      var s3 = (iv3 / nV) * 2.0 - 1.0;
      var pt = hullPoint(0, s3);
      pos.push(pt[0], pt[1], pt[2]);
      uv.push(0.5 + s3 * 0.5, 0.2);
    }
    // 上弦（デッキ縁）も閉じる
    for (var t = 0; t < nV; t++) {
      idx.push(transomCenterIdx, transomRingStart + t + 1, transomRingStart + t);
    }
    idx.push(transomCenterIdx, transomRingStart, transomRingStart + nV);

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  function createVillageWorld(scene, texLib, materialRegistry) {
    var root = new THREE.Group();
    root.name = 'VillageDiorama';
    root.position.set(0, -5.6, -21.5);
    scene.add(root);

    function regMat(name, mat, mapsDesc) {
      mat.name = name;
      if (materialRegistry) {
        materialRegistry.push({ name: name, maps: mapsDesc });
      }
      return mat;
    }

    // -------------------------------------------------------------------------
    // マテリアル群（異素材への金属流用を全面禁止し、素材ごとの光応答BRDFを厳密分離）
    // -------------------------------------------------------------------------
    var terrainMat = regMat('terrainGrassSoilMat', new THREE.MeshStandardMaterial({
      map: texLib.terrainGrassSoil.map,
      bumpMap: texLib.terrainGrassSoil.bumpMap,
      bumpScale: 0.09,
      roughnessMap: texLib.terrainGrassSoil.roughnessMap,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.18,
      vertexColors: true
    }), 'map (1024x1024 repeat 5x5), bumpMap (1024x1024), roughnessMap (1024x1024) + vertexColors');

    var pathRibbonMat = regMat('villageCobblePathMat', new THREE.MeshStandardMaterial({
      map: texLib.cobbleEarthPath.map,
      bumpMap: texLib.cobbleEarthPath.bumpMap,
      bumpScale: 0.065,
      roughnessMap: texLib.cobbleEarthPath.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.16,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      vertexColors: true
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) + vertexColors');

    var stoneMat = regMat('villageStoneBrickMat', new THREE.MeshStandardMaterial({
      map: texLib.stoneBrick.map,
      bumpMap: texLib.stoneBrick.bumpMap,
      bumpScale: 0.085,
      roughnessMap: texLib.stoneBrick.roughnessMap,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.20
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var limePlasterMat = regMat('villageLimePlasterMat', new THREE.MeshStandardMaterial({
      map: texLib.limePlaster.map,
      bumpMap: texLib.limePlaster.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texLib.limePlaster.roughnessMap,
      roughness: 0.91,
      metalness: 0.0,
      envMapIntensity: 0.16
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    // 棟ごとに微差を持たせた漆喰壁バリエーション（クリーム〜砂色）
    var plasterVariants = [
      limePlasterMat,
      (function () { var m = limePlasterMat.clone(); m.color.setHex(0xF6EFE0); return m; })(),
      (function () { var m = limePlasterMat.clone(); m.color.setHex(0xEAD8BC); return m; })(),
      (function () { var m = limePlasterMat.clone(); m.color.setHex(0xE2CBA8); return m; })()
    ];

    var timberBeamMat = regMat('villageTimberBeamMat', new THREE.MeshStandardMaterial({
      map: texLib.timberDarkWood.map,
      bumpMap: texLib.timberDarkWood.bumpMap,
      bumpScale: 0.04,
      roughnessMap: texLib.timberDarkWood.roughnessMap,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.26
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var terracottaMat = regMat('villageTerracottaMat', new THREE.MeshStandardMaterial({
      map: texLib.terracottaTile.map,
      bumpMap: texLib.terracottaTile.bumpMap,
      bumpScale: 0.095,
      roughnessMap: texLib.terracottaTile.roughnessMap,
      roughness: 0.66,
      metalness: 0.0,
      envMapIntensity: 0.30
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var ochreSlateMat = regMat('villageOchreSlateMat', new THREE.MeshStandardMaterial({
      map: texLib.ochreSlateTile.map,
      bumpMap: texLib.ochreSlateTile.bumpMap,
      bumpScale: 0.088,
      roughnessMap: texLib.ochreSlateTile.roughnessMap,
      roughness: 0.68,
      metalness: 0.0,
      envMapIntensity: 0.28
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var blueSlateMat = regMat('villageBlueSlateMat', new THREE.MeshStandardMaterial({
      map: texLib.blueSlateTile.map,
      bumpMap: texLib.blueSlateTile.bumpMap,
      bumpScale: 0.085,
      roughnessMap: texLib.blueSlateTile.roughnessMap,
      roughness: 0.58,
      metalness: 0.02,
      envMapIntensity: 0.38
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var cedarMat = regMat('villageCedarWoodMat', new THREE.MeshStandardMaterial({
      map: texLib.cedarWood.map,
      bumpMap: texLib.cedarWood.bumpMap,
      bumpScale: 0.024,
      roughnessMap: texLib.cedarWood.roughnessMap,
      roughness: 0.68,
      metalness: 0.0,
      envMapIntensity: 0.34
    }), 'map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024)');

    var barkInstMat = regMat('treeBarkInstMat', new THREE.MeshStandardMaterial({
      map: texLib.timberDarkWood.map,
      bumpMap: texLib.timberDarkWood.bumpMap,
      bumpScale: 0.048,
      roughnessMap: texLib.timberDarkWood.roughnessMap,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.20,
      vertexColors: true
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) + vertexColors');

    var oakPropMat = regMat('villageOakPropMat', new THREE.MeshStandardMaterial({
      map: texLib.honeyOakWood.map,
      bumpMap: texLib.honeyOakWood.bumpMap,
      bumpScale: 0.028,
      roughnessMap: texLib.honeyOakWood.roughnessMap,
      roughness: 0.64,
      metalness: 0.0,
      envMapIntensity: 0.34
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    // 4色の木製鎧戸マテリアル（深セージ #4E8A63・コバルト青 #3E76A8・テラコッタ赤 #B84A39・マスタード黄土 #D49B38）
    var shutterSageMat = new THREE.MeshStandardMaterial({
      map: texLib.honeyOakWood.map, bumpMap: texLib.honeyOakWood.bumpMap, bumpScale: 0.025,
      color: 0x4E8A63, roughness: 0.72, metalness: 0.0, envMapIntensity: 0.24
    });
    var shutterCobaltMat = new THREE.MeshStandardMaterial({
      map: texLib.honeyOakWood.map, bumpMap: texLib.honeyOakWood.bumpMap, bumpScale: 0.025,
      color: 0x3E76A8, roughness: 0.72, metalness: 0.0, envMapIntensity: 0.24
    });
    var shutterTerracottaMat = new THREE.MeshStandardMaterial({
      map: texLib.honeyOakWood.map, bumpMap: texLib.honeyOakWood.bumpMap, bumpScale: 0.025,
      color: 0xB84A39, roughness: 0.72, metalness: 0.0, envMapIntensity: 0.24
    });
    var shutterMustardMat = new THREE.MeshStandardMaterial({
      map: texLib.honeyOakWood.map, bumpMap: texLib.honeyOakWood.bumpMap, bumpScale: 0.025,
      color: 0xD49B38, roughness: 0.72, metalness: 0.0, envMapIntensity: 0.24
    });
    var shutterMats = [shutterSageMat, shutterCobaltMat, shutterTerracottaMat, shutterMustardMat];

    // 暖色室内窓ガラス＆玄関ポーチアンバーランタン
    var warmWindowGlassMat = regMat('villageWarmWindowMat', new THREE.MeshStandardMaterial({
      color: 0xFFE3A8,
      emissive: new THREE.Color(0xFFA638),
      emissiveIntensity: 0.54,
      roughness: 0.16,
      metalness: 0.04,
      envMapIntensity: 0.72
    }), 'warm interior window & lantern amber glow + glass IBL');

    var porchLanternMat = new THREE.MeshStandardMaterial({
      color: 0xFFF0C2,
      emissive: new THREE.Color(0xFFB338),
      emissiveIntensity: 0.78,
      roughness: 0.20,
      metalness: 0.0,
      envMapIntensity: 0.50
    });

    var fabricMat = regMat('villageFabricMat', new THREE.MeshStandardMaterial({
      map: texLib.villageCloth.map,
      bumpMap: texLib.villageCloth.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texLib.villageCloth.roughnessMap,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.16,
      side: THREE.DoubleSide
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var festiveRedFabricMat = regMat('villageFestiveClothMat', new THREE.MeshStandardMaterial({
      map: texLib.miraclePadCloth.map,
      bumpMap: texLib.miraclePadCloth.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texLib.miraclePadCloth.roughnessMap,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.16,
      side: THREE.DoubleSide
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var blueUmbrellaClothMat = regMat('villageBlueClothMat', new THREE.MeshStandardMaterial({
      map: texLib.sorryPadCloth.map,
      bumpMap: texLib.sorryPadCloth.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texLib.sorryPadCloth.roughnessMap,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.16,
      side: THREE.DoubleSide
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    // v3新設専用素材1：花弁・干し草用マット自然素材（金属流用を根絶）
    var strawPetalMat = regMat('villageStrawPetalMat', new THREE.MeshStandardMaterial({
      color: 0xF2C14E,
      map: texLib.villageCloth.map,
      bumpMap: texLib.villageCloth.bumpMap,
      bumpScale: 0.048,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.18
    }), 'map (512x512), bumpMap (512x512) matte botanical petal & golden straw (roughness 0.86, metalness 0)');

    // 干し草ロール側面・麦わら帽子用の繊維筋バンプ付きマット麦わら素材
    var strawBaleFiberMat = new THREE.MeshStandardMaterial({
      color: 0xE6B648,
      map: (texLib.strawFiber && texLib.strawFiber.map) ? texLib.strawFiber.map : texLib.villageCloth.map,
      bumpMap: (texLib.strawFiber && texLib.strawFiber.bumpMap) ? texLib.strawFiber.bumpMap : texLib.villageCloth.bumpMap,
      bumpScale: 0.085,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.16
    });

    // 花弁の色バリエーション＆中央花芯用マット素材
    var pinkPetalMat = new THREE.MeshStandardMaterial({
      color: 0xF26D88,
      map: texLib.villageCloth.map,
      bumpMap: texLib.villageCloth.bumpMap,
      bumpScale: 0.04,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.18
    });
    var flowerCoreMat = new THREE.MeshStandardMaterial({
      color: 0xB85D18,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.16
    });

    // v3新設専用素材2：お祭り衣装サフラン布
    var saffronClothMat = regMat('villageSaffronClothMat', new THREE.MeshStandardMaterial({
      color: 0xE89F38,
      map: texLib.villageCloth.map,
      bumpMap: texLib.villageCloth.bumpMap,
      bumpScale: 0.048,
      roughnessMap: texLib.villageCloth.roughnessMap,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.18,
      side: THREE.DoubleSide
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) matte saffron festival cloth');

    // v3新設専用素材3：村人の温かみのある素焼きビスク・マット肌
    var villagerSkinMat = regMat('villagerSkinMat', new THREE.MeshStandardMaterial({
      color: 0xF4C9A4,
      roughness: 0.74,
      metalness: 0.0,
      envMapIntensity: 0.20
    }), 'matte bisque villager skin (roughness 0.74, metalness 0)');

    var villagerHairChestnutMat = new THREE.MeshStandardMaterial({
      color: 0x6E3E26,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.18
    });

    // v3新設専用素材4：クリアコート塗装ラバー玩具（アヒル玩具専用）
    var paintedDuckToyMat = regMat('paintedDuckToyMat', new THREE.MeshPhysicalMaterial({
      color: 0xF7C936,
      roughness: 0.30,
      metalness: 0.0,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0.65
    }), 'clearcoat painted toy BRDF (roughness 0.30, clearcoat 0.45, metalness 0)');

    var duckBillMat = new THREE.MeshPhysicalMaterial({
      color: 0xEE6C29,
      roughness: 0.32,
      metalness: 0.0,
      clearcoat: 0.40,
      envMapIntensity: 0.55
    });

    // 川・入り江の水面（マットな草土 roughness 0.90 と明確に対比する鏡面きらめき）
    var waterMat = regMat('villageWaterMat', new THREE.MeshPhysicalMaterial({
      map: texLib.waterRipple.map,
      bumpMap: texLib.waterRipple.bumpMap,
      bumpScale: 0.052,
      roughnessMap: texLib.waterRipple.roughnessMap,
      roughness: 0.09,
      metalness: 0.03,
      clearcoat: 0.90,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.92,
      transparent: true,
      opacity: 0.92,
      vertexColors: true
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) + clearcoat 0.90 + depth vertexColors');

    var waterPropMat = new THREE.MeshPhysicalMaterial({
      map: texLib.waterRipple.map,
      bumpMap: texLib.waterRipple.bumpMap,
      bumpScale: 0.045,
      color: 0x3BA6CC,
      roughness: 0.09,
      metalness: 0.03,
      clearcoat: 0.90,
      clearcoatRoughness: 0.08,
      envMapIntensity: 0.90,
      transparent: true,
      opacity: 0.88
    });

    // InstancedMesh 樹冠・低木用（8色相パレット＋上下色温度頂点AO）
    var foliageInstMat = regMat('treeFoliageInstMat', new THREE.MeshStandardMaterial({
      map: texLib.foliageCanopy.map,
      bumpMap: texLib.foliageCanopy.bumpMap,
      bumpScale: 0.085,
      roughnessMap: texLib.foliageCanopy.roughnessMap,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.20,
      vertexColors: true
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) + vertexAO + 8-hue instanceColor');

    var foliagePropMat = new THREE.MeshStandardMaterial({
      map: texLib.foliageCanopy.map,
      bumpMap: texLib.foliageCanopy.bumpMap,
      bumpScale: 0.07,
      roughnessMap: texLib.foliageCanopy.roughnessMap,
      color: 0x5D9440,
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.20
    });

    var glossyAppleMat = new THREE.MeshPhysicalMaterial({
      color: 0xDF2935,
      roughness: 0.24,
      metalness: 0.0,
      clearcoat: 0.62,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.78
    });

    var pumpkinRindMat = new THREE.MeshStandardMaterial({
      color: 0xE27128,
      map: texLib.villageCloth.map,
      bumpMap: texLib.villageCloth.bumpMap,
      bumpScale: 0.035,
      roughness: 0.64,
      metalness: 0.0,
      envMapIntensity: 0.26
    });

    var localRainCloudMat = regMat('villageRainCloudMat', new THREE.MeshStandardMaterial({
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.18,
      vertexColors: true
    }), 'FBM multi-lobe cloud vertexColors (#C9D9EE top to #4E6282 base)');

    var farmlandDryMat = regMat('farmlandSoilMat', new THREE.MeshStandardMaterial({
      map: texLib.farmlandDry.map,
      bumpMap: texLib.farmlandDry.bumpMap,
      bumpScale: 0.11,
      roughnessMap: texLib.farmlandDry.roughnessMap,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.16
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var farmlandWetMat = regMat('farmlandWetSoilMat', new THREE.MeshStandardMaterial({
      map: texLib.farmlandWet.map,
      bumpMap: texLib.farmlandWet.bumpMap,
      bumpScale: 0.11,
      roughnessMap: texLib.farmlandWet.roughnessMap,
      roughness: 0.44,
      metalness: 0.04,
      envMapIntensity: 0.62
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    // 鍛金古美真鍮：純粋な金属部品（王冠・真鍮じょうろ・金の魚・金具）専用
    var brassAccentMat = regMat('villageBrassMat', new THREE.MeshStandardMaterial({
      map: texLib.brushedBrass.map,
      bumpMap: texLib.brushedBrass.bumpMap,
      bumpScale: 0.025,
      roughnessMap: texLib.brushedBrass.roughnessMap,
      roughness: 0.26,
      metalness: 0.88,
      envMapIntensity: 0.95
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) metalness 0.88 antique brass');

    // -------------------------------------------------------------------------
    // 木目や草目を潰さない「乗算型 Contact AO」＆ 窓辺・玄関灯の暖色接地明かり
    // -------------------------------------------------------------------------
    var aoShadowMat = new THREE.MeshBasicMaterial({
      map: texLib.contactShadow,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      fog: false
    });
    var aoRectShadowMat = new THREE.MeshBasicMaterial({
      map: texLib.contactShadowRect || texLib.contactShadow,
      transparent: true,
      opacity: 0.66,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      fog: false
    });
    var warmGroundGlowMat = new THREE.MeshBasicMaterial({
      map: texLib.warmGroundGlow || texLib.contactShadow,
      color: 0xFFB64D,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      fog: false
    });

    var aoPlaneGeo = new THREE.PlaneGeometry(1, 1);
    aoPlaneGeo.rotateX(-Math.PI / 2);

    function addContactAO(parent, x, y, z, sx, sz, opacity) {
      var targetOp = opacity !== undefined ? Math.min(0.68, opacity * 0.88) : 0.58;
      var m = aoShadowMat;
      if (Math.abs(targetOp - 0.58) > 0.015) {
        m = aoShadowMat.clone();
        m.opacity = targetOp;
      }
      var ao = new THREE.Mesh(aoPlaneGeo, m);
      ao.position.set(x, y + 0.022, z);
      ao.scale.set(sx, 1, sz);
      parent.add(ao);
      return ao;
    }

    function addRectContactAO(parent, x, y, z, sx, sz, rotY, opacity) {
      var targetOp = opacity !== undefined ? Math.min(0.68, opacity * 0.86) : 0.66;
      var m = aoRectShadowMat;
      if (Math.abs(targetOp - 0.66) > 0.015) {
        m = aoRectShadowMat.clone();
        m.opacity = targetOp;
      }
      var ao = new THREE.Mesh(aoPlaneGeo, m);
      ao.position.set(x, y + 0.024, z);
      ao.rotation.y = rotY || 0;
      ao.scale.set(sx, 1, sz);
      parent.add(ao);
      return ao;
    }

    function addWarmGroundGlow(parent, x, y, z, radius) {
      var gm = new THREE.Mesh(aoPlaneGeo, warmGroundGlowMat);
      gm.position.set(x, y + 0.030, z);
      gm.scale.set(radius, 1, radius);
      parent.add(gm);
      return gm;
    }

    // 丸みのある5弁花クラスタ＋中央花芯ヘルパー（Icosahedron単体の素プリミティブを完全撤廃）
    var sharedPetalGeo = (function () {
      var g = new THREE.SphereGeometry(0.46, 8, 6);
      g.scale(1.0, 0.48, 0.72);
      return g;
    })();
    var sharedFlowerCenterGeo = (function () {
      var g = new THREE.SphereGeometry(0.32, 8, 6);
      g.scale(1.0, 0.62, 1.0);
      return g;
    })();

    function createFlowerBlossom(radius, petalMat) {
      var fg = new THREE.Group();
      for (var p = 0; p < 5; p++) {
        var ang = (p / 5) * Math.PI * 2;
        var pet = new THREE.Mesh(sharedPetalGeo, petalMat);
        pet.position.set(Math.cos(ang) * 0.48, 0, Math.sin(ang) * 0.48);
        pet.rotation.y = -ang;
        pet.rotation.z = 0.22;
        fg.add(pet);
      }
      var core = new THREE.Mesh(sharedFlowerCenterGeo, flowerCoreMat);
      core.position.y = 0.10;
      fg.add(core);
      fg.scale.set(radius, radius, radius);
      return fg;
    }

    // -------------------------------------------------------------------------
    // 1. 蛇行河川＆外縁断崖ゼロ (-1.25m 潜り込み) の村地形 (78 x 68, 144 x 128 分割)
    // -------------------------------------------------------------------------
    function getRiverCenterX(z) {
      var base = Math.sin(z * 0.22) * 2.1;
      if (z < -9.0) {
        var dz = -9.0 - z;
        base -= Math.pow(dz, 1.28) * 0.34;
      }
      return base;
    }

    function getTerrainHeight(x, z) {
      var outerSkirt = (1.0 - smoothstep(24.5, 33.2, Math.abs(z))) *
                       (1.0 - smoothstep(29.5, 38.2, Math.abs(x)));
      var edgeSink = 1.0 - (1.0 - smoothstep(26.5, 33.8, Math.abs(z))) *
                           (1.0 - smoothstep(31.5, 38.8, Math.abs(x)));

      var riverCenterX = getRiverCenterX(z);
      var distRiver = Math.abs(x - riverCenterX);
      var riverFade = (1.0 - smoothstep(18.0, 27.5, -z) * 0.92) * (1.0 - smoothstep(11.0, 19.0, z));
      var riverCarve = distRiver < 2.25
        ? -Math.cos((distRiver / 2.25) * Math.PI * 0.5) * 0.58 * riverFade * outerSkirt
        : 0;

      var dxBay = x - 6.8;
      var dzBay = z - 5.2;
      var dBay = Math.sqrt(dxBay * dxBay + dzBay * dzBay);
      var bayCarve = dBay < 4.9 ? -Math.cos((dBay / 4.9) * Math.PI * 0.5) * 0.74 : 0;

      var dxHill = x - 7.5;
      var dzHill = z + 5.2;
      var dHill = Math.sqrt(dxHill * dxHill + dzHill * dzHill);
      var windmillHill = dHill < 5.3 ? Math.cos((dHill / 5.3) * Math.PI * 0.5) * 1.65 : 0;

      var rad = Math.sqrt((x * 0.72) * (x * 0.72) + (z * 0.84) * (z * 0.84));
      var rimRise = 0;
      if (rad > 12.2) {
        var ang = Math.atan2(z, x);
        var ridgeWave = 0.64 +
                        0.22 * Math.sin(ang * 3.0 + 0.7) +
                        0.15 * Math.cos(ang * 5.0 - 1.2) +
                        0.18 * (fbm2D(x * 0.085, z * 0.085, 3, 5107) - 0.35);
        var valleySaddle = z < -8.0 ? (1.0 - 0.72 * Math.exp(-Math.pow((x - riverCenterX) / 5.8, 2))) : 1.0;
        var frontOpen = z > 7.0 ? (1.0 - 0.78 * smoothstep(7.0, 16.5, z) * Math.exp(-Math.pow(x / 16.0, 2))) : 1.0;
        rimRise = Math.min(4.2, Math.pow((rad - 12.2) * 0.20, 1.20) * ridgeWave * valleySaddle * frontOpen) * outerSkirt;
      }

      var meadowMicro = (fbm2D(x * 0.24, z * 0.24, 2, 5179) - 0.5) * 0.085 *
                        (1.0 - smoothstep(0.0, 2.2, Math.abs(riverCarve + bayCarve) * 3.0)) * outerSkirt;

      // 最外縁で標高が -1.25m まで滑らかに沈み込み、第1遠景環状丘陵の下へ継ぎ目ゼロで潜り込む
      return riverCarve + bayCarve + windmillHill + rimRise + meadowMicro - 1.25 * edgeSink;
    }

    // 第1遠景360度環状丘陵と尾根林64本で完全共有する高さ関数（空中浮遊ゼロ保証）
    function getMidHillHeight(x, z) {
      var r = Math.sqrt(x * x + z * z);
      var inVillageBox = (1.0 - smoothstep(26.0, 35.5, Math.abs(x))) *
                         (1.0 - smoothstep(21.5, 30.5, Math.abs(z)));
      var innerRise = smoothstep(24.0, 39.0, r);
      var outerDrop = 1.0 - smoothstep(94.0, 118.0, r);
      var radialEnv = innerRise * outerDrop;

      var ang = Math.atan2(z, x);
      var roll1 = fbm2D(x * 0.036, z * 0.038, 4, 6101);
      var roll2 = 0.5 + 0.5 * Math.sin(x * 0.068 + 0.5) * Math.cos(z * 0.074 - 0.4);
      var lobeWave = 0.72 + 0.20 * Math.sin(ang * 5.0 + 0.9) + 0.14 * Math.cos(ang * 3.0 - 0.6);

      // カメラ手前側 (z > 16) は視界を塞がない穏やかな緑野へ抑える
      var frontDamp = z > 16.0 ? (1.0 - 0.62 * smoothstep(16.0, 42.0, z)) : 1.0;

      var ridgeAmp = (1.8 + roll1 * 4.4 + roll2 * 2.1) * lobeWave * frontDamp;
      var baseEnd = -2.2 * (1.0 - smoothstep(34.0, 60.0, r)) - 1.8 * smoothstep(88.0, 118.0, r);
      var hillY = baseEnd * (1.0 - radialEnv) + (-0.35 + ridgeAmp) * radialEnv;

      return hillY * (1.0 - inVillageBox) + (-2.6) * inVillageBox;
    }

    var forestClusters = [
      { cx: -11.8, cz: -10.8, rx: 4.8, rz: 4.2 },
      { cx:  -3.6, cz: -13.6, rx: 3.8, rz: 3.4 },
      { cx:   4.8, cz: -13.2, rx: 4.8, rz: 3.8 },
      { cx:  12.4, cz:  -6.4, rx: 4.4, rz: 4.8 },
      { cx: -12.8, cz:   1.2, rx: 4.2, rz: 4.6 },
      { cx:  11.6, cz:   1.0, rx: 3.6, rz: 3.2 },
      { cx: -18.5, cz: -18.5, rx: 7.5, rz: 5.5 },
      { cx:  17.5, cz: -17.5, rx: 7.5, rz: 5.5 }
    ];

    var terrainGeo = new THREE.PlaneGeometry(78, 68, 144, 128);
    terrainGeo.rotateX(-Math.PI / 2);
    var tPos = terrainGeo.attributes.position;
    var tCols = new Float32Array(tPos.count * 3);

    for (var i = 0; i < tPos.count; i++) {
      var vx = tPos.getX(i);
      var vz = tPos.getZ(i);
      var vy = getTerrainHeight(vx, vz);
      tPos.setY(i, vy);

      var cr = 0.94, cg = 1.02, cb = 0.86;

      var hillGlow = smoothstep(0.45, 2.2, vy);
      cr += (1.10 - cr) * hillGlow * 0.72;
      cg += (1.07 - cg) * hillGlow * 0.72;
      cb += (0.84 - cb) * hillGlow * 0.72;

      // 森林クラスタ直下の暗い苔色林床
      var forestShade = 0;
      for (var fc = 0; fc < forestClusters.length; fc++) {
        var fcl = forestClusters[fc];
        var fdx = (vx - fcl.cx) / fcl.rx;
        var fdz = (vz - fcl.cz) / fcl.rz;
        var fd2 = fdx * fdx + fdz * fdz;
        if (fd2 < 1.35) {
          var w = 1.0 - smoothstep(0.22, 1.25, Math.sqrt(fd2));
          if (w > forestShade) forestShade = w;
        }
      }
      if (forestShade > 0) {
        cr = cr * (1 - forestShade * 0.86) + 0.42 * (forestShade * 0.86);
        cg = cg * (1 - forestShade * 0.86) + 0.54 * (forestShade * 0.86);
        cb = cb * (1 - forestShade * 0.86) + 0.42 * (forestShade * 0.86);
      }

      // 水際の湿った濃褐色土（外縁潜り込み域では除外して青緑丘陵へ繋ぐ）
      var innerWetZone = (1.0 - smoothstep(23.0, 29.0, Math.abs(vz))) * (1.0 - smoothstep(27.0, 34.0, Math.abs(vx)));
      var wetMask = (1.0 - smoothstep(-0.24, 0.12, vy)) * innerWetZone;
      if (wetMask > 0) {
        cr = cr * (1 - wetMask * 0.86) + 0.48 * (wetMask * 0.86);
        cg = cg * (1 - wetMask * 0.86) + 0.49 * (wetMask * 0.86);
        cb = cb * (1 - wetMask * 0.86) + 0.39 * (wetMask * 0.86);
      }

      // 外周丘に落ちる大きな雲影ゴボ（明度 0.56倍 の青緑影）
      var gobo1 = 1.0 - smoothstep(4.5, 13.5, Math.sqrt(Math.pow((vx + 19.5) / 1.3, 2) + Math.pow(vz + 15.5, 2)));
      var gobo2 = 1.0 - smoothstep(4.0, 12.5, Math.sqrt(Math.pow((vx - 21.0) / 1.2, 2) + Math.pow(vz + 12.0, 2)));
      var gobo3 = 1.0 - smoothstep(3.5, 11.0, Math.sqrt(Math.pow((vx + 20.0) / 1.2, 2) + Math.pow(vz - 11.5, 2)));
      var cloudShadow = Math.min(0.92, gobo1 + gobo2 + gobo3);
      if (cloudShadow > 0) {
        cr *= (1.0 - cloudShadow * 0.48);
        cg *= (1.0 - cloudShadow * 0.41);
        cb *= (1.0 - cloudShadow * 0.28);
      }

      tCols[i * 3] = cr;
      tCols[i * 3 + 1] = cg;
      tCols[i * 3 + 2] = cb;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
    terrainGeo.computeVertexNormals();
    var terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    root.add(terrainMesh);

    // -------------------------------------------------------------------------
    // 1B. 地表追従の村の小道リボンメッシュ
    // -------------------------------------------------------------------------
    var bridgeCenterX = getRiverCenterX(1.2);

    function buildTerrainPathRibbon(ctrlPts, halfWidth, segments) {
      var curve = new THREE.CatmullRomCurve3(ctrlPts.map(function (p) {
        return new THREE.Vector3(p[0], 0, p[1]);
      }));
      var segs = segments || 44;
      var crossCols = 5;
      var posArr = [];
      var uvArr = [];
      var colArr = [];
      var idxArr = [];
      var cumLen = 0;
      var prevPt = null;

      for (var s = 0; s <= segs; s++) {
        var t = s / segs;
        var pt = curve.getPoint(t);
        var tan = curve.getTangent(t);
        if (prevPt) cumLen += pt.distanceTo(prevPt);
        prevPt = pt;

        var nx = -tan.z;
        var nz = tan.x;
        var nLen = Math.sqrt(nx * nx + nz * nz) || 1;
        nx /= nLen;
        nz /= nLen;

        var endFade = smoothstep(0.0, 0.09, t) * smoothstep(1.0, 0.91, t);

        for (var c = 0; c < crossCols; c++) {
          var u = c / (crossCols - 1);
          var lat = (u - 0.5) * 2.0 * halfWidth;
          var px = pt.x + nx * lat;
          var pz = pt.z + nz * lat;
          var py = getTerrainHeight(px, pz) + 0.026;
          posArr.push(px, py, pz);
          uvArr.push(u, cumLen * 0.28);

          var edgeShade = 0.72 + 0.28 * Math.sin(u * Math.PI) * endFade;
          colArr.push(edgeShade, edgeShade * 0.98, edgeShade * 0.94);
        }
      }

      for (var r = 0; r < segs; r++) {
        for (var k = 0; k < crossCols - 1; k++) {
          var a = r * crossCols + k;
          var b = a + 1;
          var c1 = a + crossCols;
          var d1 = c1 + 1;
          idxArr.push(a, c1, b, b, c1, d1);
        }
      }

      var rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
      rGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
      rGeo.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
      rGeo.setIndex(idxArr);
      rGeo.computeVertexNormals();
      var rMesh = new THREE.Mesh(rGeo, pathRibbonMat);
      rMesh.receiveShadow = true;
      root.add(rMesh);
    }

    buildTerrainPathRibbon([
      [-6.2, 3.1], [-4.4, 2.0], [-2.8, 1.35], [bridgeCenterX - 1.85, 1.2]
    ], 0.48, 36);
    buildTerrainPathRibbon([
      [-2.7, 1.3], [-1.2, -1.6], [-3.2, -2.6], [-5.8, -4.1]
    ], 0.44, 42);
    buildTerrainPathRibbon([
      [bridgeCenterX + 1.85, 1.2], [2.4, 2.1], [3.6, 3.1], [4.4, 3.7]
    ], 0.48, 32);
    buildTerrainPathRibbon([
      [2.3, 1.5], [3.6, -0.3], [4.9, -2.1], [6.6, -4.4]
    ], 0.42, 42);

    // -------------------------------------------------------------------------
    // 1C. 360度連続環状丘陵＋凹型裾野3列重層山脈＋拡張アルプス遠山＋低位雲海（4段階大気遠近）
    // -------------------------------------------------------------------------
    var valleyMistWisps = [];
    (function buildFourLayerDistantLandscape() {
      var vistaGroup = new THREE.Group();
      vistaGroup.name = 'DistantFourLayerLandscape';
      root.add(vistaGroup);

      // 第1遠景：半径 r = 24..118 まで 360度全周を継ぎ目なく囲む極座標パッチワーク丘陵 (segTheta=180, segRad=40)
      var meadowTex = texLib.distantMeadowDetail || texLib.terrainGrassSoil;
      var midHillsMat = regMat('distantMidHillsMat', new THREE.MeshStandardMaterial({
        map: meadowTex.map,
        bumpMap: meadowTex.bumpMap,
        bumpScale: 0.035,
        roughness: 0.93,
        metalness: 0.0,
        envMapIntensity: 0.16,
        vertexColors: true
      }), 'map (1024x1024), bumpMap (1024x1024) + 360-deg annular patchwork hill vertexColors (#4E805E / #2F4F48)');

      var midSegTheta = 180;
      var midSegRad = 40;
      var midPos = [];
      var midUV = [];
      var midCol = [];
      var midIdx = [];

      for (var mr = 0; mr <= midSegRad; mr++) {
        var tr = mr / midSegRad;
        var rad = 24.0 + tr * 94.0; // r = 24 .. 118
        for (var mt = 0; mt <= midSegTheta; mt++) {
          var ang = (mt / midSegTheta) * Math.PI * 2;
          var mx = Math.cos(ang) * rad;
          var mz = Math.sin(ang) * rad;
          var my = getMidHillHeight(mx, mz);

          midPos.push(mx, my, mz);
          midUV.push(mx * 0.045, mz * 0.045);

          // 第1遠景カラー：陽だまりセージ緑 #4E805E (0.306, 0.502, 0.369) ／ 谷影深青緑 #2F4F48 (0.184, 0.310, 0.282)
          var patch = noise2D(mx * 0.095 + 2.3, mz * 0.095 - 1.7, 6151);
          var sunSlope = clamp01(smoothstep(-0.8, 5.2, my) * 0.72 + (patch - 0.5) * 0.28 + 0.14);
          var cr = 0.184 + (0.306 - 0.184) * sunSlope + (patch > 0.56 ? 0.032 : 0.0);
          var cg = 0.310 + (0.502 - 0.310) * sunSlope + (patch > 0.56 ? 0.028 : -0.010);
          var cb = 0.282 + (0.369 - 0.282) * sunSlope;

          // 外縁 (r = 72..118) で第2遠景のスレート青緑へ滑らかに空気遠近遷移
          var farShift = smoothstep(68.0, 115.0, rad) * 0.42;
          cr = cr * (1.0 - farShift) + 0.270 * farShift;
          cg = cg * (1.0 - farShift) + 0.435 * farShift;
          cb = cb * (1.0 - farShift) + 0.525 * farShift;

          midCol.push(cr, cg, cb);
        }
      }
      for (var mr0 = 0; mr0 < midSegRad; mr0++) {
        for (var mt0 = 0; mt0 < midSegTheta; mt0++) {
          var a0 = mr0 * (midSegTheta + 1) + mt0;
          var a1 = a0 + 1;
          var a2 = a0 + (midSegTheta + 1);
          var a3 = a2 + 1;
          midIdx.push(a0, a1, a2, a1, a3, a2);
        }
      }
      var midGeo = new THREE.BufferGeometry();
      midGeo.setAttribute('position', new THREE.Float32BufferAttribute(midPos, 3));
      midGeo.setAttribute('uv', new THREE.Float32BufferAttribute(midUV, 2));
      midGeo.setAttribute('color', new THREE.Float32BufferAttribute(midCol, 3));
      midGeo.setIndex(midIdx);
      midGeo.computeVertexNormals();
      vistaGroup.add(new THREE.Mesh(midGeo, midHillsMat));

      // 第2遠景：凹型扇状地スカート pow(sin(t*PI), 1.65) で谷折りを解消した3列の重層山脈 (z = -48, -66, -86)
      var mountainMat = regMat('distantMountainRangeMat', new THREE.MeshStandardMaterial({
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.16,
        vertexColors: true
      }), '3-tier concave-skirt mountain vertexColors (#456E84..#2D4B61 front to #58829E..#3D607D back)');

      function buildErodedRange(zCenter, xOffset, width, depth, peakHeight, seed, colShadow, colSun) {
        var rg = new THREE.PlaneGeometry(width, depth, 196, 36);
        rg.rotateX(-Math.PI / 2);
        var rp = rg.attributes.position;
        var rc = new Float32Array(rp.count * 3);

        for (var k = 0; k < rp.count; k++) {
          var rx = rp.getX(k);
          var rz = rp.getZ(k);
          var t = clamp01((rz + depth * 0.5) / depth);
          // 鋭いV字谷折りを防ぐ凹型扇状地カーブ
          var crossEnv = Math.pow(Math.sin(t * Math.PI), 1.65);
          var spanEnv = Math.pow(1.0 - smoothstep(width * 0.30, width * 0.50, Math.abs(rx)), 1.25);

          var wx = rx + xOffset;
          var wz = rz + zCenter;
          var nBase = fbm2D(wx * 0.030, wz * 0.040, 4, seed);
          var ridged = 1.0 - Math.abs(fbm2D(wx * 0.062 + 3.1, wz * 0.062, 3, seed + 79) * 2.0 - 1.0);
          ridged = Math.pow(ridged, 1.35);

          var baseFloor = getMidHillHeight(wx, wz) - 0.55;
          var h = baseFloor + (nBase * 0.50 + ridged * 0.68) * peakHeight * crossEnv * spanEnv;
          rp.setY(k, h);

          var crestT = clamp01((h - baseFloor) / Math.max(1.0, peakHeight * 0.86));
          var sunSide = clamp01(0.38 + Math.cos(wx * 0.085 + seed) * 0.28 + crestT * 0.50);

          rc[k * 3]     = colShadow[0] + (colSun[0] - colShadow[0]) * sunSide;
          rc[k * 3 + 1] = colShadow[1] + (colSun[1] - colShadow[1]) * sunSide;
          rc[k * 3 + 2] = colShadow[2] + (colSun[2] - colShadow[2]) * sunSide;
        }
        rg.setAttribute('color', new THREE.BufferAttribute(rc, 3));
        rg.computeVertexNormals();
        var rm = new THREE.Mesh(rg, mountainMat);
        rm.position.set(xOffset, 0, zCenter);
        vistaGroup.add(rm);
      }

      // 手前列 (#456E84 〜 #2D4B61)、中列 (#4F7991 〜 #355670)、奥列 (#58829E 〜 #3D607D)
      buildErodedRange(-48.0, -8.5, 224, 30,  7.4, 6211, [0.176, 0.294, 0.380], [0.271, 0.431, 0.518]);
      buildErodedRange(-66.0, 11.0, 254, 34,  9.8, 6263, [0.208, 0.337, 0.439], [0.310, 0.475, 0.569]);
      buildErodedRange(-86.0, -5.5, 286, 40, 12.6, 6317, [0.239, 0.376, 0.490], [0.345, 0.510, 0.620]);

      // 山間の鞍部底 (z <= -36, y <= 1.5, scaleY <= 2.0) にのみ控えめに漂う谷霧6枚 (opacity: 0.12..0.16)
      if (texLib.cloudWispSprite) {
        var mistMat = regMat('valleyMistRibbonMat', new THREE.MeshBasicMaterial({
          map: texLib.cloudWispSprite.map,
          alphaMap: texLib.cloudWispSprite.alphaMap,
          color: 0xAECCE4,
          transparent: true,
          opacity: 0.15,
          depthWrite: false,
          side: THREE.DoubleSide
        }), 'map (512x512), alphaMap (512x512) 6 low saddle mist ribbons (opacity 0.12..0.16)');

        var mistPlane = new THREE.PlaneGeometry(1, 1);
        var mistSpecs = [
          [-26, 0.95, -39, 20, 1.75, 0.14],
          [ -6, 0.85, -42, 22, 1.65, 0.13],
          [ 16, 1.05, -40, 20, 1.80, 0.15],
          [-22, 1.25, -56, 26, 1.90, 0.16],
          [  4, 1.15, -58, 25, 1.85, 0.12],
          [ 24, 1.35, -55, 24, 1.95, 0.14]
        ];
        mistSpecs.forEach(function (ms, idx) {
          var mClone = mistMat.clone();
          mClone.opacity = ms[5];
          var mm = new THREE.Mesh(mistPlane, idx === 2 ? mistMat : mClone);
          mm.position.set(ms[0], Math.min(1.5, ms[1]), Math.min(-36, ms[2]));
          mm.scale.set(ms[3], Math.min(2.0, ms[4]), 1);
          mm.rotation.x = -0.12;
          mm.renderOrder = -12;
          vistaGroup.add(mm);
          valleyMistWisps.push({ mesh: mm, baseX: ms[0], phase: idx * 0.9 });
        });
      }

      // 第3遠景：360度アルプス遠山リング（内半径 94 .. 外半径 156 で第1遠景 r=24..118 と幅24m完全重複接続）
      var segTheta = 200;
      var segRad = 18;
      var alpinePos = [];
      var alpineCol = [];
      var alpineIdx = [];

      for (var ir = 0; ir <= segRad; ir++) {
        var tr = ir / segRad;
        var radius = 94.0 + tr * 62.0; // r = 94 .. 156
        var profileEnv = Math.pow(Math.sin(tr * Math.PI), 1.42);

        for (var it = 0; it <= segTheta; it++) {
          var angA = (it / segTheta) * Math.PI * 2;
          var ca = Math.cos(angA), sa = Math.sin(angA);
          var ax = ca * radius;
          var az = sa * radius;

          var pNoise = fbm2D(ca * 3.4 + 5.0, sa * 3.4 + 5.0, 4, 6421);
          var sharp = 1.0 - Math.abs(fbm2D(ca * 7.2, sa * 7.2, 3, 6451) * 2.0 - 1.0);
          var dirScale = 0.68 + 0.44 * clamp01(-sa * 0.7 + 0.45);
          var ay = -1.85 + (3.6 + (pNoise * 5.6 + Math.pow(sharp, 1.40) * 7.4) * dirScale) * profileEnv;

          alpinePos.push(ax, ay, az);

          // 第3遠景カラー：山頂 #7EA6CA (0.494, 0.651, 0.792) 〜 山裾 #5E88B0 (0.369, 0.533, 0.690)
          var hT = clamp01((ay + 0.8) / 12.2);
          alpineCol.push(
            0.369 + (0.494 - 0.369) * hT,
            0.533 + (0.651 - 0.533) * hT,
            0.690 + (0.792 - 0.690) * hT
          );
        }
      }
      for (var r0 = 0; r0 < segRad; r0++) {
        for (var t0 = 0; t0 < segTheta; t0++) {
          var i0 = r0 * (segTheta + 1) + t0;
          var i1 = i0 + 1;
          var i2 = i0 + (segTheta + 1);
          var i3 = i2 + 1;
          alpineIdx.push(i0, i1, i2, i1, i3, i2);
        }
      }
      var alpineGeo = new THREE.BufferGeometry();
      alpineGeo.setAttribute('position', new THREE.Float32BufferAttribute(alpinePos, 3));
      alpineGeo.setAttribute('color', new THREE.Float32BufferAttribute(alpineCol, 3));
      alpineGeo.setIndex(alpineIdx);
      alpineGeo.computeVertexNormals();

      var alpineMat = regMat('distantAlpineRingMat', new THREE.MeshStandardMaterial({
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.16,
        vertexColors: true,
        side: THREE.DoubleSide
      }), '360-degree alpine horizon ring (r=94..156) vertexColors (#7EA6CA crest to #5E88B0 base)');
      vistaGroup.add(new THREE.Mesh(alpineGeo, alpineMat));

      // 第4遠景：遠山の稜線より常に下・山裾の谷間のみに覗く低い地平雲海 (r=118..156, sy ∈ [-2.4, +0.45], #5C82AB..#B4CFE8, emissive 0)
      var seaTheta = 120;
      var seaRad = 6;
      var seaPos = [], seaCol = [], seaIdx = [];
      for (var sr = 0; sr <= seaRad; sr++) {
        var st = sr / seaRad;
        var sRadius = 118.0 + st * 38.0; // 118 .. 156
        var billowEnv = Math.sin(st * Math.PI);
        for (var si = 0; si <= seaTheta; si++) {
          var sang = (si / seaTheta) * Math.PI * 2;
          var sca = Math.cos(sang), ssa = Math.sin(sang);
          var puff = 0.5 + 0.5 * Math.sin(sang * 13.0 + sr) * Math.cos(sang * 8.0 - 0.6);
          var nSea = fbm2D(sca * 5.0, ssa * 5.0, 3, 6553);
          var sy = -2.4 + (1.15 + nSea * 1.10 + puff * 0.58) * billowEnv;
          sy = Math.max(-2.4, Math.min(0.45, sy));
          seaPos.push(sca * sRadius, sy, ssa * sRadius);

          var ct = clamp01((sy + 2.4) / 2.85);
          // #5C82AB (0.361, 0.510, 0.671) 〜 #B4CFE8 (0.706, 0.812, 0.910)
          seaCol.push(
            0.361 + (0.706 - 0.361) * ct,
            0.510 + (0.812 - 0.510) * ct,
            0.671 + (0.910 - 0.671) * ct
          );
        }
      }
      for (var sr0 = 0; sr0 < seaRad; sr0++) {
        for (var st0 = 0; st0 < seaTheta; st0++) {
          var k0 = sr0 * (seaTheta + 1) + st0;
          var k1 = k0 + 1;
          var k2 = k0 + (seaTheta + 1);
          var k3 = k2 + 1;
          seaIdx.push(k0, k1, k2, k1, k3, k2);
        }
      }
      var seaGeo = new THREE.BufferGeometry();
      seaGeo.setAttribute('position', new THREE.Float32BufferAttribute(seaPos, 3));
      seaGeo.setAttribute('color', new THREE.Float32BufferAttribute(seaCol, 3));
      seaGeo.setIndex(seaIdx);
      seaGeo.computeVertexNormals();
      var horizonCloudMat = new THREE.MeshStandardMaterial({
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.14,
        vertexColors: true,
        emissive: new THREE.Color(0x000000),
        emissiveIntensity: 0.0,
        side: THREE.DoubleSide
      });
      vistaGroup.add(new THREE.Mesh(seaGeo, horizonCloudMat));
    })();

    // -------------------------------------------------------------------------
    // 2. 水深グラデーション付き川メッシュ・港入り江水面メッシュ＆白波フォームライン
    // -------------------------------------------------------------------------
    var waterGroup = new THREE.Group();
    var riverGeo = new THREE.PlaneGeometry(5.1, 40, 28, 88);
    riverGeo.rotateX(-Math.PI / 2);
    riverGeo.translate(0, 0, -4.5);
    var rPos = riverGeo.attributes.position;
    var rCols = new Float32Array(rPos.count * 3);
    for (var ri = 0; ri < rPos.count; ri++) {
      var rx = rPos.getX(ri);
      var rz = rPos.getZ(ri);
      var depthT = 1.0 - Math.min(1, Math.abs(rx) / 2.25);
      depthT = smoothstep(0.0, 1.0, depthT);
      rPos.setX(ri, rx + getRiverCenterX(rz));

      rCols[ri * 3]     = 0.212 + (0.072 - 0.212) * depthT;
      rCols[ri * 3 + 1] = 0.596 + (0.310 - 0.596) * depthT;
      rCols[ri * 3 + 2] = 0.651 + (0.510 - 0.651) * depthT;
    }
    riverGeo.setAttribute('color', new THREE.BufferAttribute(rCols, 3));
    riverGeo.computeVertexNormals();
    var riverMesh = new THREE.Mesh(riverGeo, waterMat);
    riverMesh.position.y = -0.24;
    riverMesh.receiveShadow = true;
    waterGroup.add(riverMesh);

    var bayRingGeo = new THREE.RingGeometry(0.001, 4.65, 48, 8);
    bayRingGeo.rotateX(-Math.PI / 2);
    var bPos = bayRingGeo.attributes.position;
    var bCols = new Float32Array(bPos.count * 3);
    for (var bi = 0; bi < bPos.count; bi++) {
      var bx = bPos.getX(bi), bz = bPos.getZ(bi);
      var br = Math.sqrt(bx * bx + bz * bz) / 4.65;
      var bDepth = 1.0 - smoothstep(0.25, 1.0, br);
      bCols[bi * 3]     = 0.212 + (0.072 - 0.212) * bDepth;
      bCols[bi * 3 + 1] = 0.596 + (0.310 - 0.596) * bDepth;
      bCols[bi * 3 + 2] = 0.651 + (0.510 - 0.651) * bDepth;
    }
    bayRingGeo.setAttribute('color', new THREE.BufferAttribute(bCols, 3));
    bayRingGeo.computeVertexNormals();
    var bayMesh = new THREE.Mesh(bayRingGeo, waterMat);
    bayMesh.position.set(6.6, -0.23, 5.1);
    bayMesh.receiveShadow = true;
    waterGroup.add(bayMesh);

    var waterFoamMat = new THREE.MeshBasicMaterial({
      color: 0xE6F6FF,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    var foamRipples = [];
    function spawnFoamRing(parent, x, z, innerR, outerR, phase) {
      var fg = new THREE.RingGeometry(innerR, outerR, 28);
      fg.rotateX(-Math.PI / 2);
      var fm = new THREE.Mesh(fg, waterFoamMat.clone());
      fm.position.set(x, 0.015, z);
      parent.add(fm);
      foamRipples.push({ mesh: fm, phase: phase || 0 });
      return fm;
    }
    spawnFoamRing(riverMesh, bridgeCenterX - 1.55, 1.2, 0.24, 0.42, 0.0);
    spawnFoamRing(riverMesh, bridgeCenterX + 1.55, 1.2, 0.24, 0.42, 1.5);
    spawnFoamRing(riverMesh, getRiverCenterX(-6.2) + 0.75, -6.2, 0.30, 0.56, 0.8);
    [-1.78, 1.78].forEach(function (bankOff) {
      var pts = [];
      for (var s = -15; s <= 9; s += 2) {
        pts.push(new THREE.Vector3(getRiverCenterX(s) + bankOff, 0.012, s));
      }
      var fCurve = new THREE.CatmullRomCurve3(pts);
      var fTube = new THREE.TubeGeometry(fCurve, 56, 0.042, 6, false);
      var fMesh = new THREE.Mesh(fTube, waterFoamMat);
      fMesh.scale.y = 0.25;
      riverMesh.add(fMesh);
    });

    root.add(waterGroup);

    // -------------------------------------------------------------------------
    // 3. 家並み8棟＋水車小屋（大窓0.32x0.36・妻丸窓・玄関庇＆ランタン・高煙突6棟煙・石垣・薪棚・井戸・荷車・ベンチ）
    // -------------------------------------------------------------------------
    var chimneySmokePuffs = [];
    var smokePuffGeo = createDisplacedLobeGeometry(0.15, 0.13, 0.15, 3, 0.26, 7103, 0.8);

    // 大窓 (標準 0.32 x 0.36) ＋ 太枠・石まぐさ (0.075m) ＋ 4色鎧戸 ＋ 暖色室内灯
    function createCottageWindow(shutterMat, w, h) {
      var wg = new THREE.Group();
      var ww = w || 0.32;
      var wh = h || 0.36;

      // 太めの木枠 (周囲 0.075m)
      var frame = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.09, wh + 0.09, 0.055), timberBeamMat);
      wg.add(frame);

      // 上部の石まぐさ (0.075m 高)
      var lintel = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.18, 0.075, 0.09), stoneMat);
      lintel.position.set(0, wh * 0.5 + 0.055, 0.015);
      lintel.castShadow = true;
      wg.add(lintel);

      var glass = new THREE.Mesh(new THREE.PlaneGeometry(ww, wh), warmWindowGlassMat);
      glass.position.z = 0.030;
      wg.add(glass);

      var mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.026, wh, 0.022), timberBeamMat);
      mullionV.position.z = 0.034;
      var mullionH = new THREE.Mesh(new THREE.BoxGeometry(ww, 0.026, 0.022), timberBeamMat);
      mullionH.position.z = 0.034;
      wg.add(mullionV, mullionH);

      var shGeo = new THREE.BoxGeometry(ww * 0.48, wh, 0.028);
      var shL = new THREE.Mesh(shGeo, shutterMat);
      shL.position.set(-(ww * 0.5 + ww * 0.26), 0, 0.038);
      shL.rotation.y = -0.26;
      shL.castShadow = true;
      var shR = new THREE.Mesh(shGeo, shutterMat);
      shR.position.set(ww * 0.5 + ww * 0.26, 0, 0.038);
      shR.rotation.y = 0.26;
      shR.castShadow = true;
      wg.add(shL, shR);

      var sill = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.16, 0.048, 0.10), stoneMat);
      sill.position.set(0, -wh * 0.5 - 0.032, 0.030);
      wg.add(sill);
      return wg;
    }

    // 切妻正面妻壁の屋根裏丸窓／アーチ小窓
    function createGableAtticWindow(radius, isArch) {
      var ag = new THREE.Group();
      if (isArch) {
        var archFrame = new THREE.Mesh(new THREE.BoxGeometry(radius * 2.1, radius * 2.3, 0.05), timberBeamMat);
        var archTop = new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.05, radius * 1.05, 0.052, 14), timberBeamMat);
        archTop.rotation.x = Math.PI / 2;
        archTop.position.y = radius * 0.65;
        var archGlass = new THREE.Mesh(new THREE.PlaneGeometry(radius * 1.6, radius * 1.8), warmWindowGlassMat);
        archGlass.position.z = 0.028;
        ag.add(archFrame, archTop, archGlass);
      } else {
        var ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.034, 10, 20), timberBeamMat);
        var disc = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.92, 18), warmWindowGlassMat);
        disc.position.z = 0.014;
        var barH = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.85, 0.022, 0.02), timberBeamMat);
        barH.position.z = 0.020;
        var barV = new THREE.Mesh(new THREE.BoxGeometry(0.022, radius * 1.85, 0.02), timberBeamMat);
        barV.position.z = 0.020;
        ag.add(ring, disc, barH, barV);
      }
      return ag;
    }

    function buildGableWing(w, h, d, peakRatio, wallMat, roofMat, overhang, addTimberFrame) {
      var wg = new THREE.Group();
      var peakH = h * (peakRatio || 0.52);
      var ov = overhang || 0.25;

      var wallShape = new THREE.Shape();
      wallShape.moveTo(-w / 2, 0);
      wallShape.lineTo(w / 2, 0);
      wallShape.lineTo(w / 2, h);
      wallShape.lineTo(0, h + peakH);
      wallShape.lineTo(-w / 2, h);
      wallShape.closePath();

      var wallGeo = new THREE.ExtrudeGeometry(wallShape, {
        depth: d,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 2
      });
      wallGeo.translate(0, 0, -d / 2);
      normalizeArchitecturalUVs(wallGeo, 0.55, 0.55);
      var wallMesh = new THREE.Mesh(wallGeo, wallMat);
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      wg.add(wallMesh);

      if (addTimberFrame) {
        var postGeo = new THREE.BoxGeometry(0.08, h + 0.02, 0.08);
        [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]].forEach(function (c) {
          var p = new THREE.Mesh(postGeo, timberBeamMat);
          p.position.set(c[0], h * 0.5, c[1]);
          wg.add(p);
        });
        var beamFront = new THREE.Mesh(new THREE.BoxGeometry(w + 0.09, 0.07, 0.07), timberBeamMat);
        beamFront.position.set(0, h, d / 2 + 0.022);
        var beamBack = beamFront.clone();
        beamBack.position.z = -d / 2 - 0.022;
        wg.add(beamFront, beamBack);

        var beamMid = new THREE.Mesh(new THREE.BoxGeometry(w + 0.075, 0.055, d + 0.075), timberBeamMat);
        beamMid.position.set(0, h * 0.52, 0);
        wg.add(beamMid);

        [-1, 1].forEach(function (dir) {
          var brace = new THREE.Mesh(new THREE.BoxGeometry(0.052, h * 0.56, 0.052), timberBeamMat);
          brace.position.set(dir * w * 0.33, h * 0.74, d / 2 + 0.024);
          brace.rotation.z = dir * 0.48;
          wg.add(brace);
        });
      }

      var halfSpan = w * 0.5 + ov * 0.76;
      var rise = peakH + ov * 0.76 * (peakH / (w * 0.5));
      var slopeLen = Math.sqrt(halfSpan * halfSpan + rise * rise);
      var roofAngle = Math.atan2(peakH, w * 0.5);
      var roofDepth = d + ov * 1.15;

      var roofPanelShape = new THREE.Shape();
      roofPanelShape.moveTo(-slopeLen / 2, -0.05);
      roofPanelShape.lineTo(slopeLen / 2, -0.05);
      roofPanelShape.lineTo(slopeLen / 2, 0.05);
      roofPanelShape.lineTo(-slopeLen / 2, 0.05);
      roofPanelShape.closePath();
      var roofGeo = new THREE.ExtrudeGeometry(roofPanelShape, {
        depth: roofDepth,
        bevelEnabled: true,
        bevelThickness: 0.022,
        bevelSize: 0.022,
        bevelSegments: 2
      });
      roofGeo.translate(0, 0, -roofDepth / 2);
      normalizeArchitecturalUVs(roofGeo, 0.65, 0.65);

      var midOffsetX = halfSpan * 0.48;
      var midOffsetY = h + peakH - rise * 0.48 + 0.03;

      var leftRoof = new THREE.Mesh(roofGeo, roofMat);
      leftRoof.position.set(-midOffsetX, midOffsetY, 0);
      leftRoof.rotation.z = roofAngle;
      leftRoof.castShadow = true;
      leftRoof.receiveShadow = true;
      wg.add(leftRoof);

      var rightRoof = new THREE.Mesh(roofGeo, roofMat);
      rightRoof.position.set(midOffsetX, midOffsetY, 0);
      rightRoof.rotation.z = -roofAngle;
      rightRoof.castShadow = true;
      rightRoof.receiveShadow = true;
      wg.add(rightRoof);

      var ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, roofDepth + 0.08, 12), roofMat);
      ridge.rotation.x = Math.PI / 2;
      ridge.position.set(0, h + peakH + 0.06, 0);
      ridge.castShadow = true;
      wg.add(ridge);

      var bargeGeo = new THREE.BoxGeometry(slopeLen + 0.05, 0.08, 0.045);
      [roofDepth / 2 + 0.016, -roofDepth / 2 - 0.016].forEach(function (bz) {
        var bL = new THREE.Mesh(bargeGeo, timberBeamMat);
        bL.position.set(-midOffsetX, midOffsetY - 0.01, bz);
        bL.rotation.z = roofAngle;
        var bR = new THREE.Mesh(bargeGeo, timberBeamMat);
        bR.position.set(midOffsetX, midOffsetY - 0.01, bz);
        bR.rotation.z = -roofAngle;
        wg.add(bL, bR);
      });

      // 深い軒裏の遮蔽暗部バー（構造物の濃い陰）
      var eaveShadeMat = new THREE.MeshBasicMaterial({ color: 0x14100E, transparent: true, opacity: 0.66, fog: false });
      [-w / 2 - 0.035, w / 2 + 0.035].forEach(function (ex) {
        var eaveAO = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, d + 0.10), eaveShadeMat);
        eaveAO.position.set(ex, h - 0.04, 0);
        wg.add(eaveAO);
      });

      return wg;
    }

    function buildDetailedCottage(spec) {
      var style = spec.style; // 'A' | 'B' | 'C' | 'D'
      var s = spec.s || 1.0;
      var shutterMat = shutterMats[(spec.shutterIdx || 0) % shutterMats.length];
      var roofMat = spec.roof === 'ochre' ? ochreSlateMat : (spec.roof === 'blue' ? blueSlateMat : terracottaMat);
      var plasterMat = plasterVariants[(spec.plasterIdx || 0) % plasterVariants.length];
      var g = new THREE.Group();

      // 棟ごとの縦横プロポーション差をより明確に（細長い家・L字中庭の家・背の高い2階家・パン焼き窯付き低い小屋）
      var w = (spec.wide ? 1.76 : 1.50) * s;
      var h = 1.05 * s;
      var d = (spec.wide ? 1.18 : 1.30) * s;
      var peakRatio = 0.52;
      var wallMat = stoneMat;

      if (style === 'A') {
        wallMat = plasterMat;
        var plinthA = new THREE.Mesh(new THREE.BoxGeometry(w + 0.10, 0.24 * s, d + 0.10), stoneMat);
        plinthA.position.y = 0.12 * s;
        plinthA.castShadow = true;
        plinthA.receiveShadow = true;
        g.add(plinthA);
        g.add(buildGableWing(w, h, d, peakRatio, wallMat, roofMat, 0.26 * s, true));
      } else if (style === 'B') {
        w = 1.62 * s; h = 1.00 * s; d = 1.24 * s; peakRatio = 0.50;
        wallMat = plasterMat;
        var plinthB = new THREE.Mesh(new THREE.BoxGeometry(w + 0.10, 0.26 * s, d + 0.10), stoneMat);
        plinthB.position.y = 0.13 * s;
        plinthB.castShadow = true;
        g.add(plinthB);
        g.add(buildGableWing(w, h, d, peakRatio, wallMat, roofMat, 0.25 * s, false));

        var wing = buildGableWing(0.90 * s, 0.86 * s, 1.02 * s, 0.56, stoneMat, roofMat, 0.22 * s, true);
        wing.position.set(w * 0.24, 0, d * 0.44);
        g.add(wing);
      } else if (style === 'C') {
        w = 1.34 * s; h = 1.54 * s; d = 1.22 * s; peakRatio = 0.50;
        wallMat = stoneMat;
        g.add(buildGableWing(w, h, d, peakRatio, wallMat, roofMat, 0.26 * s, false));

        var dormer = buildGableWing(0.56 * s, 0.44 * s, 0.60 * s, 0.58, plasterMat, roofMat, 0.13 * s, true);
        dormer.position.set(-w * 0.24, h + 0.06 * s, 0.24 * s);
        dormer.rotation.y = Math.PI / 2;
        g.add(dormer);

        var balc = new THREE.Mesh(new THREE.BoxGeometry(0.76 * s, 0.06 * s, 0.30 * s), timberBeamMat);
        balc.position.set(0, h * 0.54, d * 0.5 + 0.15 * s);
        balc.castShadow = true;
        g.add(balc);
        var rail = new THREE.Mesh(new THREE.BoxGeometry(0.76 * s, 0.20 * s, 0.04 * s), cedarMat);
        rail.position.set(0, h * 0.54 + 0.12 * s, d * 0.5 + 0.28 * s);
        g.add(rail);
      } else {
        // 様式D：急勾配屋根＆石組み丸ドームのパン焼き窯付き小屋
        w = 1.58 * s; h = 0.86 * s; d = 1.38 * s; peakRatio = 0.78;
        wallMat = stoneMat;
        g.add(buildGableWing(w, h, d, peakRatio, wallMat, roofMat, 0.30 * s, true));

        // 石造りの丸いパン焼き石窯ドーム
        var ovenBase = new THREE.Mesh(new THREE.BoxGeometry(0.52 * s, 0.34 * s, 0.56 * s), stoneMat);
        ovenBase.position.set(-w * 0.5 - 0.24 * s, 0.17 * s, -0.08 * s);
        ovenBase.castShadow = true;
        var ovenDome = new THREE.Mesh(createDisplacedLobeGeometry(0.25 * s, 0.22 * s, 0.26 * s, 3, 0.08, 7211, 0.2), stoneMat);
        ovenDome.position.set(-w * 0.5 - 0.24 * s, 0.34 * s, -0.08 * s);
        ovenDome.castShadow = true;
        g.add(ovenBase, ovenDome);

        // 片流れ小屋根付きの薪棚
        var shedRoof = new THREE.Mesh(new THREE.BoxGeometry(0.42 * s, 0.04 * s, 0.64 * s), roofMat);
        shedRoof.position.set(w * 0.5 + 0.18 * s, 0.52 * s, -0.12 * s);
        shedRoof.rotation.z = -0.28;
        shedRoof.castShadow = true;
        g.add(shedRoof);
        for (var lg = 0; lg < 6; lg++) {
          var logMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.062 * s, 0.062 * s, 0.46 * s, 10), oakPropMat);
          logMesh.rotation.x = Math.PI / 2;
          logMesh.position.set(w * 0.5 + 0.14 * s + (lg % 2) * 0.11 * s, (0.07 + Math.floor(lg / 2) * 0.11) * s, -0.12 * s);
          logMesh.castShadow = true;
          g.add(logMesh);
        }
      }

      var peakH = h * peakRatio;

      // 正面切妻の妻丸窓またはアーチ小窓（屋根裏明かり窓）
      var atticWin = createGableAtticWindow(0.135 * s, style === 'C' || style === 'D');
      atticWin.position.set(0, h + peakH * 0.44, d * 0.5 + 0.045);
      g.add(atticWin);

      // 立体木枠付き玄関扉 ＋ 玄関ポーチ庇（片流れ/小切妻）＋ アンバー戸口ランタン (半径 0.075m)
      var doorZ = style === 'B' ? (d * 0.44 + 0.51 * s + 0.04) : (d * 0.5 + 0.04);
      var doorX = style === 'B' ? (w * 0.24) : 0.02 * s;
      var doorArch = new THREE.Mesh(new THREE.BoxGeometry(0.40 * s, 0.58 * s, 0.07), timberBeamMat);
      doorArch.position.set(doorX, 0.29 * s, doorZ);
      var doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.32 * s, 0.52 * s, 0.085), cedarMat);
      doorPanel.position.set(doorX, 0.27 * s, doorZ + 0.01);
      g.add(doorArch, doorPanel);

      // 玄関ポーチ庇（小屋根＋左右斜め腕木）
      var canopyGroup = new THREE.Group();
      canopyGroup.position.set(doorX, 0.64 * s, doorZ + 0.16 * s);
      var canopySlab = new THREE.Mesh(new THREE.BoxGeometry(0.66 * s, 0.055 * s, 0.36 * s), roofMat);
      canopySlab.rotation.x = 0.28;
      canopySlab.castShadow = true;
      canopyGroup.add(canopySlab);
      [-0.26 * s, 0.26 * s].forEach(function (bx) {
        var brk = new THREE.Mesh(new THREE.BoxGeometry(0.045 * s, 0.22 * s, 0.045 * s), timberBeamMat);
        brk.position.set(bx, -0.10 * s, -0.06 * s);
        brk.rotation.x = -0.55;
        canopyGroup.add(brk);
      });
      g.add(canopyGroup);

      // 戸口脇に暖かく灯る玄関ランタン球 (半径 0.075m) ＋ 真鍮キャップ
      var lanternX = doorX + 0.29 * s;
      var lanternY = 0.52 * s;
      var lanternZ = doorZ + 0.10 * s;
      var lanternArm = new THREE.Mesh(new THREE.BoxGeometry(0.04 * s, 0.04 * s, 0.12 * s), timberBeamMat);
      lanternArm.position.set(lanternX, lanternY + 0.06 * s, lanternZ - 0.04 * s);
      var lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.088 * s, 0.06 * s, 8), brassAccentMat);
      lanternCap.position.set(lanternX, lanternY + 0.075 * s, lanternZ);
      var lanternGlobe = new THREE.Mesh(new THREE.SphereGeometry(0.075 * s, 12, 10), porchLanternMat);
      lanternGlobe.position.set(lanternX, lanternY, lanternZ);
      g.add(lanternArm, lanternCap, lanternGlobe);

      // 玄関先・窓下のほんのり暖かい琥珀色の接地明かり
      addWarmGroundGlow(g, doorX + 0.10 * s, 0.01, doorZ + 0.28 * s, 1.15 * s);

      var stepStone = new THREE.Mesh(new THREE.BoxGeometry(0.58 * s, 0.07 * s, 0.36 * s), stoneMat);
      stepStone.position.set(doorX, 0.035 * s, doorZ + 0.19 * s);
      g.add(stepStone);

      // 視認性を高めた大窓 (0.32 x 0.36) ＋ 花弁クラスタ付きプランター
      var winW = 0.32 * s;
      var winH = 0.36 * s;
      var winPositions = [
        { x: -w * 0.31, y: 0.55 * s, z: d * 0.5 + 0.045, ry: 0, flower: true },
        { x: style === 'B' ? -w * 0.04 : w * 0.32, y: (style === 'C' ? 1.08 : 0.55) * s, z: d * 0.5 + 0.045, ry: 0, flower: false },
        { x: w * 0.5 + 0.045, y: 0.55 * s, z: 0.06, ry: Math.PI / 2, flower: true },
        { x: -w * 0.5 - 0.045, y: (style === 'C' ? 1.02 : 0.55) * s, z: -0.06, ry: -Math.PI / 2, flower: false }
      ];
      winPositions.forEach(function (wp, wi) {
        if (style !== 'C' && style !== 'B' && wi === 1 && Math.abs(wp.x - doorX) < 0.44 * s) return;
        var win = createCottageWindow(shutterMat, winW, winH);
        win.position.set(wp.x, wp.y, wp.z);
        win.rotation.y = wp.ry;
        g.add(win);

        if (wp.ry === 0) {
          addWarmGroundGlow(g, wp.x, 0.01, wp.z + 0.24 * s, 0.85 * s);
        }

        if (wp.flower) {
          var box = new THREE.Mesh(new THREE.BoxGeometry(0.36 * s, 0.09 * s, 0.12 * s), cedarMat);
          box.position.set(0, -winH * 0.5 - 0.06 * s, 0.065 * s);
          for (var fb = -1; fb <= 1; fb++) {
            var pMat = ((fb + wi) & 1) === 0 ? pinkPetalMat : strawPetalMat;
            var fl = createFlowerBlossom(0.068 * s, pMat);
            fl.position.set(fb * 0.10 * s, 0.065 * s, 0);
            box.add(fl);
          }
          win.add(box);
        }
      });

      // 庭先の木柵または低い自然石の庭石垣
      if (spec.stoneWall) {
        var swGroup = new THREE.Group();
        swGroup.position.set(-w * 0.46, 0, d * 0.68);
        for (var sb = 0; sb < 6; sb++) {
          var blk = new THREE.Mesh(createDisplacedLobeGeometry(0.14 * s, 0.12 * s, 0.11 * s, 1, 0.18, 7251 + sb, 0.7), stoneMat);
          blk.position.set((sb - 2.5) * 0.19 * s, 0.11 * s, Math.sin(sb) * 0.02 * s);
          blk.castShadow = true;
          swGroup.add(blk);
          if (sb < 5) {
            var topBlk = new THREE.Mesh(createDisplacedLobeGeometry(0.12 * s, 0.09 * s, 0.10 * s, 1, 0.18, 7281 + sb, 0.7), stoneMat);
            topBlk.position.set((sb - 2.0) * 0.19 * s, 0.23 * s, 0);
            topBlk.castShadow = true;
            swGroup.add(topBlk);
          }
        }
        g.add(swGroup);
      } else if (spec.fence) {
        var fenceGroup = new THREE.Group();
        fenceGroup.position.set(-w * 0.50, 0, d * 0.66);
        var railBar = new THREE.Mesh(new THREE.BoxGeometry(0.84 * s, 0.045 * s, 0.038 * s), oakPropMat);
        railBar.position.y = 0.26 * s;
        fenceGroup.add(railBar);
        for (var fp = -2; fp <= 2; fp++) {
          var picket = new THREE.Mesh(new THREE.BoxGeometry(0.055 * s, 0.36 * s, 0.04 * s), oakPropMat);
          picket.position.set(fp * 0.18 * s, 0.18 * s, 0);
          picket.castShadow = true;
          fenceGroup.add(picket);
        }
        g.add(fenceGroup);
      }

      // 存在感のある高煙突 (0.34 x 0.34、屋根棟 h + peakH より +0.46m 以上高く立ち上げ＋段付き笠石＋煙突管1〜2本)
      var ridgeTopY = h + peakH;
      var chimTopY = ridgeTopY + (style === 'D' ? 0.58 : 0.46) * s;
      var chimBaseY = h + peakH * 0.28;
      var chimH = chimTopY - chimBaseY;
      var chimX = (style === 'D' ? -w * 0.26 : w * 0.26);
      var chimZ = -d * 0.18;

      var chimBody = new THREE.Mesh(new THREE.BoxGeometry(0.35 * s, chimH, 0.35 * s), stoneMat);
      chimBody.position.set(chimX, chimBaseY + chimH * 0.5, chimZ);
      chimBody.castShadow = true;
      chimBody.receiveShadow = true;
      g.add(chimBody);

      var chimNeck = new THREE.Mesh(new THREE.BoxGeometry(0.41 * s, 0.065 * s, 0.41 * s), stoneMat);
      chimNeck.position.set(chimX, chimTopY - 0.05 * s, chimZ);
      var chimCap = new THREE.Mesh(new THREE.BoxGeometry(0.46 * s, 0.06 * s, 0.46 * s), stoneMat);
      chimCap.position.set(chimX, chimTopY + 0.01 * s, chimZ);
      chimCap.castShadow = true;
      g.add(chimNeck, chimCap);

      // 素焼き煙突管（2本並びの棟と太管1本の棟を混在）
      if (spec.twinPots) {
        [-0.085 * s, 0.085 * s].forEach(function (px) {
          var pot = new THREE.Mesh(new THREE.CylinderGeometry(0.058 * s, 0.072 * s, 0.22 * s, 12), terracottaMat);
          pot.position.set(chimX + px, chimTopY + 0.14 * s, chimZ);
          pot.castShadow = true;
          g.add(pot);
        });
      } else {
        var fluePot = new THREE.Mesh(new THREE.CylinderGeometry(0.085 * s, 0.105 * s, 0.24 * s, 14), terracottaMat);
        fluePot.position.set(chimX, chimTopY + 0.15 * s, chimZ);
        fluePot.castShadow = true;
        g.add(fluePot);
      }

      // 位相と上昇速度の異なる柔らかい白煙（8棟中6棟で立ち上る）
      if (spec.smoke) {
        var smokeOrigin = new THREE.Group();
        smokeOrigin.position.set(chimX, chimTopY + 0.28 * s, chimZ);
        g.add(smokeOrigin);
        var smokeSpeed = spec.smokeSpeed || 0.24;
        for (var sp = 0; sp < 4; sp++) {
          var smMat = new THREE.MeshStandardMaterial({
            color: 0xEFF4FA,
            roughness: 0.96,
            metalness: 0.0,
            envMapIntensity: 0.16,
            transparent: true,
            opacity: 0.0,
            depthWrite: false
          });
          var smMesh = new THREE.Mesh(smokePuffGeo, smMat);
          smokeOrigin.add(smMesh);
          chimneySmokePuffs.push({
            mesh: smMesh,
            mat: smMat,
            speed: smokeSpeed,
            phase: sp * 0.25 + (spec.smokePhase || 0)
          });
        }
      }

      return g;
    }

    // 家並み8棟（4色鎧戸・3色瓦・4種漆喰トーン・縦横比差・8棟中6棟から位相/速度の異なる白煙）
    var cottagesData = [
      { x: -3.50, z: -1.35, rot:  0.22, s: 1.00, style: 'A', wide: true,  roof: 'terracotta', shutterIdx: 0, plasterIdx: 0, twinPots: true,  smoke: true,  smokeSpeed: 0.25, smokePhase: 0.10, stoneWall: true },
      { x: -5.40, z:  0.85, rot:  0.44, s: 0.95, style: 'B', wide: false, roof: 'ochre',      shutterIdx: 1, plasterIdx: 2, twinPots: false, smoke: true,  smokeSpeed: 0.20, smokePhase: 0.42, fence: true },
      { x: -4.15, z: -5.35, rot:  0.12, s: 1.03, style: 'C', wide: false, roof: 'blue',       shutterIdx: 2, plasterIdx: 1, twinPots: true,  smoke: true,  smokeSpeed: 0.30, smokePhase: 0.73, stoneWall: true },
      { x:  3.35, z: -0.75, rot: -0.28, s: 0.98, style: 'A', wide: false, roof: 'terracotta', shutterIdx: 3, plasterIdx: 3, twinPots: false, smoke: false, fence: true },
      { x:  5.05, z:  0.95, rot: -0.46, s: 0.94, style: 'D', wide: false, roof: 'ochre',      shutterIdx: 2, plasterIdx: 2, twinPots: true,  smoke: true,  smokeSpeed: 0.34, smokePhase: 0.28, stoneWall: false },
      { x:  4.55, z: -3.65, rot: -0.20, s: 0.92, style: 'B', wide: false, roof: 'terracotta', shutterIdx: 1, plasterIdx: 0, twinPots: false, smoke: true,  smokeSpeed: 0.22, smokePhase: 0.61, fence: true },
      { x: -2.30, z:  3.45, rot:  0.32, s: 0.96, style: 'C', wide: false, roof: 'blue',       shutterIdx: 0, plasterIdx: 1, twinPots: true,  smoke: true,  smokeSpeed: 0.27, smokePhase: 0.88, stoneWall: true },
      { x:  0.95, z: -4.15, rot: -0.14, s: 0.90, style: 'D', wide: true,  roof: 'terracotta', shutterIdx: 3, plasterIdx: 3, twinPots: false, smoke: false, fence: true }
    ];
    cottagesData.forEach(function (cd) {
      var hMesh = buildDetailedCottage(cd);
      var ty = getTerrainHeight(cd.x, cd.z);
      hMesh.position.set(cd.x, ty - 0.04, cd.z);
      hMesh.rotation.y = cd.rot;
      root.add(hMesh);
      addRectContactAO(root, cd.x, ty, cd.z, 2.45 * cd.s, 2.15 * cd.s, cd.rot, 0.68);
    });

    // -------------------------------------------------------------------------
    // 3B. 暮らしの手がかり小物群（木組み小屋根付き石組み井戸・家庭菜園と花壇・小道ベンチ・二輪木製荷車）
    // -------------------------------------------------------------------------
    (function buildVillageLifeProps() {
      var lifeGroup = new THREE.Group();
      lifeGroup.name = 'VillageDailyLifeProps';

      // 1) 中央広場近くの木組み小屋根付き石組み井戸
      var wellX = -2.35, wellZ = -0.05;
      var wellY = getTerrainHeight(wellX, wellZ);
      var wellGroup = new THREE.Group();
      wellGroup.position.set(wellX, wellY, wellZ);

      var curbProfile = [
        new THREE.Vector2(0.32, 0.0),
        new THREE.Vector2(0.44, 0.0),
        new THREE.Vector2(0.45, 0.42),
        new THREE.Vector2(0.48, 0.48),
        new THREE.Vector2(0.33, 0.48),
        new THREE.Vector2(0.32, 0.12)
      ];
      var wellCurb = new THREE.Mesh(new THREE.LatheGeometry(curbProfile, 20), stoneMat);
      wellCurb.castShadow = true;
      wellCurb.receiveShadow = true;
      wellGroup.add(wellCurb);

      var wellWater = new THREE.Mesh(new THREE.CircleGeometry(0.33, 18), waterPropMat);
      wellWater.rotation.x = -Math.PI / 2;
      wellWater.position.y = 0.28;
      wellGroup.add(wellWater);

      [-0.38, 0.38].forEach(function (px) {
        var post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.92, 0.07), timberBeamMat);
        post.position.set(px, 0.84, 0);
        post.castShadow = true;
        wellGroup.add(post);
      });
      var axle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.82, 10), oakPropMat);
      axle.rotation.z = Math.PI / 2;
      axle.position.y = 0.92;
      var bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, 0.16, 12), cedarMat);
      bucket.position.set(0.05, 0.66, 0);
      wellGroup.add(axle, bucket);

      var wellRoof = buildGableWing(0.92, 0.06, 0.76, 5.2, timberBeamMat, ochreSlateMat, 0.14, false);
      wellRoof.position.y = 1.18;
      wellGroup.add(wellRoof);
      lifeGroup.add(wellGroup);
      addContactAO(lifeGroup, wellX, wellY, wellZ, 1.35, 1.35, 0.65);

      // 2) 家並み脇の家庭菜園の小さな畝と花壇 (2箇所)
      [[-4.55, 2.05, 0.35], [3.95, -2.15, -0.25]].forEach(function (gd, gi) {
        var gy = getTerrainHeight(gd[0], gd[1]);
        var bed = new THREE.Group();
        bed.position.set(gd[0], gy, gd[1]);
        bed.rotation.y = gd[2];
        var frame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.12, 0.82), cedarMat);
        frame.position.y = 0.06;
        frame.castShadow = true;
        var soil = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.13, 0.70), farmlandWetMat);
        soil.position.y = 0.065;
        bed.add(frame, soil);
        for (var r = -1; r <= 1; r++) {
          for (var c = -2; c <= 2; c++) {
            if ((gi + r) % 2 === 0) {
              var cab = new THREE.Mesh(createDisplacedLobeGeometry(0.085, 0.065, 0.085, 2, 0.20, 7301 + c * 7 + r, 0.5), foliagePropMat);
              cab.position.set(c * 0.20, 0.15, r * 0.20);
              bed.add(cab);
            } else {
              var flw = createFlowerBlossom(0.065, (c & 1) === 0 ? strawPetalMat : pinkPetalMat);
              flw.position.set(c * 0.20, 0.16, r * 0.20);
              bed.add(flw);
            }
          }
        }
        lifeGroup.add(bed);
        addRectContactAO(lifeGroup, gd[0], gy, gd[1], 1.38, 1.02, gd[2], 0.58);
      });

      // 3) 小道脇の木製ベンチ (2基)
      [[-2.05, 1.75, 0.42], [2.15, 0.85, -0.58]].forEach(function (bd) {
        var by = getTerrainHeight(bd[0], bd[1]);
        var bench = new THREE.Group();
        bench.position.set(bd[0], by, bd[1]);
        bench.rotation.y = bd[2];
        var seat = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.045, 0.24), oakPropMat);
        seat.position.y = 0.22;
        seat.castShadow = true;
        var back = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.18, 0.038), oakPropMat);
        back.position.set(0, 0.34, -0.10);
        back.rotation.x = -0.15;
        back.castShadow = true;
        bench.add(seat, back);
        [-0.28, 0.28].forEach(function (lx) {
          var leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.22), timberBeamMat);
          leg.position.set(lx, 0.11, 0);
          bench.add(leg);
        });
        lifeGroup.add(bench);
        addRectContactAO(lifeGroup, bd[0], by, bd[1], 0.88, 0.44, bd[2], 0.55);
      });

      // 4) 小道脇の二輪木製荷車（スポーク車輪＋収穫袋）
      var cartX = 4.05, cartZ = 1.95;
      var cartY = getTerrainHeight(cartX, cartZ);
      var cart = new THREE.Group();
      cart.position.set(cartX, cartY, cartZ);
      cart.rotation.y = 0.52;
      var tray = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.18, 0.54), oakPropMat);
      tray.position.y = 0.28;
      tray.rotation.z = -0.14;
      tray.castShadow = true;
      cart.add(tray);
      [-0.20, 0.20].forEach(function (hz) {
        var handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 8), timberBeamMat);
        handle.rotation.z = Math.PI / 2 - 0.14;
        handle.position.set(-0.56, 0.20, hz);
        cart.add(handle);
      });
      [-0.30, 0.30].forEach(function (wz) {
        var wh = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.032, 8, 18), timberBeamMat);
        wh.position.set(0.06, 0.21, wz);
        wh.castShadow = true;
        cart.add(wh);
      });
      var cartSack = new THREE.Mesh(createDisplacedLobeGeometry(0.20, 0.15, 0.18, 2, 0.18, 7351, 0.8), saffronClothMat);
      cartSack.position.set(0.05, 0.40, 0);
      cart.add(cartSack);
      lifeGroup.add(cart);
      addRectContactAO(lifeGroup, cartX, cartY, cartZ, 1.15, 0.78, 0.52, 0.58);

      root.add(lifeGroup);
    })();

    // 川を跨ぐ本格石積み太鼓橋（アーチ裏の濃い反射影＋欄干＋親柱）
    var bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(bridgeCenterX, 0.0, 1.2);
    (function buildMasonryArchBridge() {
      var bridgeW = 1.48;
      var spanPts = 25;
      function archY(x) {
        var t = Math.min(1, Math.abs(x) / 2.25);
        return -0.06 + Math.cos(t * Math.PI * 0.5) * 0.84;
      }

      var deckShape = new THREE.Shape();
      for (var i = 0; i <= spanPts; i++) {
        var px = -2.25 + (i / spanPts) * 4.50;
        var py = archY(px);
        if (i === 0) deckShape.moveTo(px, py);
        else deckShape.lineTo(px, py);
      }
      for (var j = spanPts; j >= 0; j--) {
        var bx = -2.25 + (j / spanPts) * 4.50;
        var thick = 0.28 + Math.pow(Math.abs(bx) / 2.25, 2) * 0.26;
        deckShape.lineTo(bx, archY(bx) - thick);
      }
      deckShape.closePath();

      var deckGeo = new THREE.ExtrudeGeometry(deckShape, {
        depth: bridgeW,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.035,
        bevelSegments: 2
      });
      deckGeo.translate(0, 0, -bridgeW / 2);
      normalizeArchitecturalUVs(deckGeo, 0.65, 0.65);
      var deckMesh = new THREE.Mesh(deckGeo, stoneMat);
      deckMesh.castShadow = true;
      deckMesh.receiveShadow = true;
      bridgeGroup.add(deckMesh);

      var vaultShape = new THREE.Shape();
      for (var vi = 0; vi <= 18; vi++) {
        var vx = -1.95 + (vi / 18) * 3.90;
        var vy = archY(vx) - 0.28;
        if (vi === 0) vaultShape.moveTo(vx, vy);
        else vaultShape.lineTo(vx, vy);
      }
      for (var vj = 18; vj >= 0; vj--) {
        var vx2 = -1.95 + (vj / 18) * 3.90;
        vaultShape.lineTo(vx2, archY(vx2) - 0.35);
      }
      vaultShape.closePath();
      var vaultGeo = new THREE.ExtrudeGeometry(vaultShape, { depth: bridgeW - 0.08, bevelEnabled: false });
      vaultGeo.translate(0, 0, -(bridgeW - 0.08) / 2);
      var vaultShadeMat = new THREE.MeshBasicMaterial({ color: 0x0F1822 });
      bridgeGroup.add(new THREE.Mesh(vaultGeo, vaultShadeMat));

      var parapetShape = new THREE.Shape();
      for (var pi = 0; pi <= spanPts; pi++) {
        var rx = -2.18 + (pi / spanPts) * 4.36;
        var ry = archY(rx) + 0.22;
        if (pi === 0) parapetShape.moveTo(rx, ry);
        else parapetShape.lineTo(rx, ry);
      }
      for (var pj = spanPts; pj >= 0; pj--) {
        var rx2 = -2.18 + (pj / spanPts) * 4.36;
        parapetShape.lineTo(rx2, archY(rx2) - 0.02);
      }
      parapetShape.closePath();

      var parapetGeo = new THREE.ExtrudeGeometry(parapetShape, {
        depth: 0.13,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 2
      });
      parapetGeo.translate(0, 0, -0.065);
      normalizeArchitecturalUVs(parapetGeo, 0.7, 0.7);

      [-bridgeW * 0.5 + 0.06, bridgeW * 0.5 - 0.06].forEach(function (pz) {
        var par = new THREE.Mesh(parapetGeo, stoneMat);
        par.position.z = pz;
        par.castShadow = true;
        par.receiveShadow = true;
        bridgeGroup.add(par);

        [-2.12, 0.0, 2.12].forEach(function (nx) {
          var ny = archY(nx);
          var post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.36, 0.22), stoneMat);
          post.position.set(nx, ny + 0.16, pz);
          post.castShadow = true;
          var cap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), stoneMat);
          cap.scale.set(1.0, 0.85, 1.0);
          cap.position.set(nx, ny + 0.38, pz);
          bridgeGroup.add(post, cap);
        });
      });

      addRectContactAO(bridgeGroup, 0, -0.22, 0, 3.8, 2.0, 0, 0.68);
    })();
    root.add(bridgeGroup);
    addRectContactAO(root, bridgeCenterX - 2.05, getTerrainHeight(bridgeCenterX - 2.05, 1.2), 1.2, 1.4, 1.8, 0, 0.66);
    addRectContactAO(root, bridgeCenterX + 2.05, getTerrainHeight(bridgeCenterX + 2.05, 1.2), 1.2, 1.4, 1.8, 0, 0.66);

    // -------------------------------------------------------------------------
    // 4. 広葉樹3原型＋針葉樹2原型＋糸杉＋低木＋尾根林64本（樹葉8色パレット・スケール0.62..1.58・異方比率・傾き）
    // -------------------------------------------------------------------------
    var dummy = new THREE.Object3D();
    var foliagePalette = [
      new THREE.Color(0x285436), // 深松影
      new THREE.Color(0x356B38), // 森エメラルド
      new THREE.Color(0x5D9440), // 若葉緑
      new THREE.Color(0x7FA03E), // 陽だまりオリーブ
      new THREE.Color(0x9EA43A), // 黄金オーカー緑
      new THREE.Color(0x4F7F5A), // セージ青緑
      new THREE.Color(0x72AC4D), // 新芽ライム
      new THREE.Color(0x8C8A36)  // 琥珀緑
    ];
    var barkTint = new THREE.Color(1, 1, 1);

    function makeCurvedLimb(pts, rBottom, rTop) {
      var curve = new THREE.CatmullRomCurve3(pts);
      var segs = 10;
      var radSegs = 8;
      var frames = curve.computeFrenetFrames(segs, false);
      var pos = [], uv = [], idx = [];
      for (var i = 0; i <= segs; i++) {
        var t = i / segs;
        var p = curve.getPointAt(t);
        var N = frames.normals[i];
        var B = frames.binormals[i];
        var r = rBottom + (rTop - rBottom) * t;
        for (var j = 0; j <= radSegs; j++) {
          var a = (j / radSegs) * Math.PI * 2;
          var ca = Math.cos(a), sa = Math.sin(a);
          pos.push(
            p.x + (N.x * ca + B.x * sa) * r,
            p.y + (N.y * ca + B.y * sa) * r,
            p.z + (N.z * ca + B.z * sa) * r
          );
          uv.push(j / radSegs, t * 2.0);
        }
      }
      for (var r0 = 0; r0 < segs; r0++) {
        for (var c0 = 0; c0 < radSegs; c0++) {
          var i0 = r0 * (radSegs + 1) + c0;
          var i1 = i0 + 1;
          var i2 = i0 + (radSegs + 1);
          var i3 = i2 + 1;
          idx.push(i0, i2, i1, i1, i2, i3);
        }
      }
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }

    // 広葉樹原型A（大枝張りオーク型：曲がり幹＋三股枝＋切れ込み隙間の見える7房横広非対称樹冠）
    var broadleafTrunkArchA = (function () {
      var tMain = makeCurvedLimb([
        new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.05, 0.42, 0.02), new THREE.Vector3(-0.02, 0.88, -0.02)
      ], 0.23, 0.12);
      var bL = makeCurvedLimb([
        new THREE.Vector3(0, 0.72, 0), new THREE.Vector3(-0.28, 1.02, 0.12), new THREE.Vector3(-0.56, 1.24, 0.18)
      ], 0.10, 0.045);
      var bR = makeCurvedLimb([
        new THREE.Vector3(0, 0.76, 0), new THREE.Vector3(0.30, 1.05, -0.10), new THREE.Vector3(0.58, 1.28, -0.16)
      ], 0.10, 0.045);
      var bU = makeCurvedLimb([
        new THREE.Vector3(-0.02, 0.84, 0), new THREE.Vector3(0.06, 1.18, 0.14), new THREE.Vector3(0.10, 1.48, 0.22)
      ], 0.085, 0.04);
      var m = mergeColoredGeometries([{ geo: tMain }, { geo: bL }, { geo: bR }, { geo: bU }]);
      tMain.dispose(); bL.dispose(); bR.dispose(); bU.dispose();
      return applyVerticalVertexAO(m, 0.0, 1.4, 0.54, 0.38, 0);
    })();

    var broadleafCrownArchA = (function () {
      var lobes = [
        { ox: -0.58, oy: 1.26, oz:  0.18, rx: 0.48, ry: 0.36, rz: 0.44, s: 8101 },
        { ox:  0.60, oy: 1.30, oz: -0.16, rx: 0.50, ry: 0.38, rz: 0.45, s: 8117 },
        { ox:  0.06, oy: 1.66, oz: -0.04, rx: 0.52, ry: 0.42, rz: 0.48, s: 8129 },
        { ox: -0.26, oy: 1.46, oz: -0.38, rx: 0.42, ry: 0.34, rz: 0.40, s: 8147 },
        { ox:  0.24, oy: 1.22, oz:  0.40, rx: 0.44, ry: 0.33, rz: 0.41, s: 8161 },
        { ox: -0.36, oy: 1.06, oz: -0.12, rx: 0.34, ry: 0.27, rz: 0.34, s: 8171 },
        { ox:  0.38, oy: 1.54, oz:  0.16, rx: 0.35, ry: 0.29, rz: 0.35, s: 8179 }
      ];
      var parts = lobes.map(function (c) {
        return { geo: createDisplacedLobeGeometry(c.rx, c.ry, c.rz, 3, 0.26, c.s, 0.68), ox: c.ox, oy: c.oy, oz: c.oz };
      });
      var m = mergeColoredGeometries(parts);
      parts.forEach(function (p) { p.geo.dispose(); });
      return applyVerticalVertexAO(m, 0.78, 2.08, 0.34, 1.08, 0.88);
    })();

    // 広葉樹原型B（二段樹冠ブナ・ニレ型：下段の枝葉塊と上段の頂部樹冠が段違いに分かれた縦長シルエット）
    var broadleafTrunkArchB = (function () {
      var tMain = makeCurvedLimb([
        new THREE.Vector3(0, 0, 0), new THREE.Vector3(-0.04, 0.65, 0.03), new THREE.Vector3(0.03, 1.38, -0.02), new THREE.Vector3(0.0, 1.82, 0)
      ], 0.19, 0.07);
      var bLow1 = makeCurvedLimb([
        new THREE.Vector3(-0.02, 0.76, 0.02), new THREE.Vector3(-0.34, 0.98, 0.14)
      ], 0.075, 0.035);
      var bLow2 = makeCurvedLimb([
        new THREE.Vector3(0.01, 0.88, -0.01), new THREE.Vector3(0.32, 1.10, -0.15)
      ], 0.075, 0.035);
      var m = mergeColoredGeometries([{ geo: tMain }, { geo: bLow1 }, { geo: bLow2 }]);
      tMain.dispose(); bLow1.dispose(); bLow2.dispose();
      return applyVerticalVertexAO(m, 0.0, 1.75, 0.54, 0.36, 0);
    })();

    var broadleafCrownArchB = (function () {
      var lobes = [
        // 下段の枝葉ティア (y ~ 0.98..1.18)
        { ox: -0.38, oy: 1.02, oz:  0.15, rx: 0.44, ry: 0.27, rz: 0.38, s: 8191 },
        { ox:  0.36, oy: 1.12, oz: -0.16, rx: 0.42, ry: 0.26, rz: 0.38, s: 8203 },
        { ox:  0.04, oy: 1.06, oz:  0.30, rx: 0.36, ry: 0.24, rz: 0.34, s: 8219 },
        // 段違いの空間を空けた上段の頂部樹冠 (y ~ 1.66..2.12)
        { ox:  0.00, oy: 1.88, oz:  0.00, rx: 0.48, ry: 0.40, rz: 0.46, s: 8231 },
        { ox: -0.24, oy: 1.68, oz: -0.18, rx: 0.38, ry: 0.32, rz: 0.36, s: 8237 },
        { ox:  0.22, oy: 1.72, oz:  0.18, rx: 0.36, ry: 0.30, rz: 0.35, s: 8249 }
      ];
      var parts = lobes.map(function (c) {
        return { geo: createDisplacedLobeGeometry(c.rx, c.ry, c.rz, 3, 0.24, c.s, 0.65), ox: c.ox, oy: c.oy, oz: c.oz };
      });
      var m = mergeColoredGeometries(parts);
      parts.forEach(function (p) { p.geo.dispose(); });
      return applyVerticalVertexAO(m, 0.74, 2.28, 0.34, 1.08, 0.65);
    })();

    // 広葉樹原型C（斜め傾き丸房型：根元から緩やかに湾曲した幹と大小6房の不規則な樹冠）
    var broadleafTrunkArchC = (function () {
      var tMain = makeCurvedLimb([
        new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.10, 0.45, 0.04), new THREE.Vector3(0.24, 0.96, 0.08), new THREE.Vector3(0.32, 1.32, 0.06)
      ], 0.21, 0.08);
      var bSide = makeCurvedLimb([
        new THREE.Vector3(0.16, 0.72, 0.06), new THREE.Vector3(-0.14, 1.06, -0.14)
      ], 0.085, 0.04);
      var m = mergeColoredGeometries([{ geo: tMain }, { geo: bSide }]);
      tMain.dispose(); bSide.dispose();
      return applyVerticalVertexAO(m, 0.0, 1.32, 0.54, 0.38, 0);
    })();

    var broadleafCrownArchC = (function () {
      var lobes = [
        { ox:  0.34, oy: 1.44, oz:  0.06, rx: 0.52, ry: 0.44, rz: 0.48, s: 8263 },
        { ox: -0.16, oy: 1.14, oz: -0.16, rx: 0.42, ry: 0.36, rz: 0.40, s: 8269 },
        { ox:  0.64, oy: 1.24, oz: -0.14, rx: 0.34, ry: 0.30, rz: 0.34, s: 8273 },
        { ox:  0.14, oy: 1.22, oz:  0.36, rx: 0.38, ry: 0.32, rz: 0.36, s: 8287 },
        { ox:  0.08, oy: 1.62, oz: -0.12, rx: 0.36, ry: 0.33, rz: 0.35, s: 8291 },
        { ox:  0.46, oy: 1.04, oz:  0.24, rx: 0.28, ry: 0.24, rz: 0.28, s: 8297 }
      ];
      var parts = lobes.map(function (c) {
        return { geo: createDisplacedLobeGeometry(c.rx, c.ry, c.rz, 3, 0.25, c.s, 0.72), ox: c.ox, oy: c.oy, oz: c.oz };
      });
      var m = mergeColoredGeometries(parts);
      parts.forEach(function (p) { p.geo.dispose(); });
      return applyVerticalVertexAO(m, 0.78, 1.96, 0.34, 1.08, 0.72);
    })();

    // 針葉樹原型1：裾広がりの4段トウヒ型 (coniferSpruceGeo)
    var coniferSpruceTrunkGeo = (function () {
      var cg = new THREE.CylinderGeometry(0.08, 0.16, 0.78, 9);
      cg.translate(0, 0.38, 0);
      var m = mergeColoredGeometries([{ geo: cg }]);
      cg.dispose();
      return applyVerticalVertexAO(m, 0.0, 0.78, 0.54, 0.36, 0);
    })();

    var coniferSpruceGeo = (function () {
      var tiers = [
        { y0: 0.42, h: 0.78, r: 0.76 },
        { y0: 0.88, h: 0.72, r: 0.60 },
        { y0: 1.28, h: 0.66, r: 0.44 },
        { y0: 1.66, h: 0.62, r: 0.29 }
      ];
      var parts = [];
      tiers.forEach(function (tr, ti) {
        var cone = new THREE.ConeGeometry(tr.r, tr.h, 16, 3, false);
        cone.translate(0, tr.y0 + tr.h * 0.5, 0);
        var cp = cone.attributes.position;
        for (var k = 0; k < cp.count; k++) {
          var vx = cp.getX(k), vy = cp.getY(k), vz = cp.getZ(k);
          var ang = Math.atan2(vz, vx);
          var relH = clamp01((vy - tr.y0) / tr.h);
          var flare = (1.0 - relH) * (0.16 * Math.sin(ang * 7.0 + ti * 1.4) + 0.09 * Math.cos(ang * 5.0));
          cp.setXYZ(k, vx * (1.0 + flare), vy - Math.max(0, flare) * 0.20, vz * (1.0 + flare));
        }
        cone.computeVertexNormals();
        applyVerticalVertexAO(cone, tr.y0 - 0.04, tr.y0 + tr.h, 0.34, 1.08, tr.r * 0.8);
        parts.push({ geo: cone });
      });
      var merged = mergeColoredGeometries(parts);
      parts.forEach(function (p) { p.geo.dispose(); });
      return merged;
    })();

    // 針葉樹原型2：中腹から上に非対称な枝棚を持つアカマツ・カラマツ型 (coniferPineGeo)
    var coniferPineTrunkGeo = (function () {
      var mainP = makeCurvedLimb([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.08, 0.58, -0.04),
        new THREE.Vector3(-0.06, 1.24, 0.05),
        new THREE.Vector3(0.04, 1.86, 0.0)
      ], 0.16, 0.06);
      var limb1 = makeCurvedLimb([new THREE.Vector3(0.02, 1.02, 0), new THREE.Vector3(-0.42, 1.14, 0.16)], 0.065, 0.03);
      var limb2 = makeCurvedLimb([new THREE.Vector3(-0.04, 1.36, 0.04), new THREE.Vector3(0.40, 1.48, -0.14)], 0.06, 0.028);
      var m = mergeColoredGeometries([{ geo: mainP }, { geo: limb1 }, { geo: limb2 }]);
      mainP.dispose(); limb1.dispose(); limb2.dispose();
      return applyVerticalVertexAO(m, 0.0, 1.86, 0.56, 0.40, 0);
    })();

    var coniferPineGeo = (function () {
      var pads = [
        { ox: -0.44, oy: 1.16, oz:  0.16, rx: 0.48, ry: 0.19, rz: 0.40, s: 8301 },
        { ox:  0.42, oy: 1.48, oz: -0.14, rx: 0.46, ry: 0.18, rz: 0.38, s: 8317 },
        { ox: -0.18, oy: 1.72, oz: -0.22, rx: 0.40, ry: 0.18, rz: 0.36, s: 8329 },
        { ox:  0.06, oy: 2.02, oz:  0.04, rx: 0.48, ry: 0.24, rz: 0.44, s: 8341 }
      ];
      var parts = pads.map(function (c) {
        return { geo: createDisplacedLobeGeometry(c.rx, c.ry, c.rz, 3, 0.24, c.s, 0.52), ox: c.ox, oy: c.oy, oz: c.oz };
      });
      var m = mergeColoredGeometries(parts);
      parts.forEach(function (p) { p.geo.dispose(); });
      return applyVerticalVertexAO(m, 0.96, 2.26, 0.34, 1.08, 0.65);
    })();

    // 細身糸杉・ポプラ
    var cypressTrunkGeo = (function () {
      var cg = new THREE.CylinderGeometry(0.06, 0.11, 0.52, 8);
      cg.translate(0, 0.25, 0);
      var m = mergeColoredGeometries([{ geo: cg }]);
      cg.dispose();
      return applyVerticalVertexAO(m, 0.0, 0.52, 0.54, 0.40, 0);
    })();

    var cypressCrownGeo = (function () {
      var tufts = [
        { oy: 0.72, rx: 0.30, ry: 0.42, s: 8351 },
        { oy: 1.12, rx: 0.33, ry: 0.46, s: 8363 },
        { oy: 1.54, rx: 0.27, ry: 0.44, s: 8377 },
        { oy: 1.92, rx: 0.19, ry: 0.38, s: 8389 }
      ];
      var parts = tufts.map(function (tf) {
        return { geo: createDisplacedLobeGeometry(tf.rx, tf.ry, tf.rx, 3, 0.20, tf.s, 0.85), ox: 0, oy: tf.oy, oz: 0 };
      });
      var merged = mergeColoredGeometries(parts);
      parts.forEach(function (p) { p.geo.dispose(); });
      return applyVerticalVertexAO(merged, 0.36, 2.28, 0.34, 1.08, 0.28);
    })();

    // 林縁低木ブッシュ
    var shrubGeo = (function () {
      var mounds = [
        { ox:  0.00, oy: 0.24, oz:  0.00, rx: 0.34, ry: 0.26, rz: 0.32, s: 8419 },
        { ox: -0.20, oy: 0.18, oz:  0.10, rx: 0.26, ry: 0.21, rz: 0.25, s: 8431 },
        { ox:  0.21, oy: 0.19, oz: -0.09, rx: 0.25, ry: 0.20, rz: 0.24, s: 8447 }
      ];
      var parts = mounds.map(function (m) {
        return { geo: createDisplacedLobeGeometry(m.rx, m.ry, m.rz, 2, 0.22, m.s, 0.55), ox: m.ox, oy: m.oy, oz: m.oz };
      });
      var merged = mergeColoredGeometries(parts);
      parts.forEach(function (p) { p.geo.dispose(); });
      return applyVerticalVertexAO(merged, 0.02, 0.48, 0.34, 1.08, 0.35);
    })();

    var reservedSpots = [
      [bridgeCenterX, 1.2, 2.6], [-0.8, -2.2, 2.2], [-5.8, 2.8, 2.3], [-6.8, -4.8, 3.1],
      [-3.8, -3.0, 2.0], [7.4, -5.2, 2.5], [-7.6, -0.2, 2.5], [2.1, -6.4, 2.4],
      [6.4, 4.9, 5.2], [2.8, 2.6, 2.5], [5.4, -1.6, 2.1], [-2.35, -0.05, 1.3]
    ];
    cottagesData.forEach(function (cd) {
      reservedSpots.push([cd.x, cd.z, 2.20 * cd.s]);
    });

    function isTreeSpotClear(x, z, minClearScale) {
      if (Math.abs(x - getRiverCenterX(z)) < 2.55) return false;
      if (z > 6.2 && Math.abs(x) < 7.6) return false;
      var cs = minClearScale || 1.0;
      for (var k = 0; k < reservedSpots.length; k++) {
        var rs = reservedSpots[k];
        var dx = x - rs[0], dz = z - rs[1];
        if (dx * dx + dz * dz < (rs[2] * cs) * (rs[2] * cs)) return false;
      }
      return true;
    }

    function sampleClusterTreeCoords(count, clusterWeights, seedBase, minClear) {
      var list = [];
      var attempt = 0;
      while (list.length < count && attempt < count * 32) {
        attempt++;
        var cw = clusterWeights[attempt % clusterWeights.length];
        var cl = forestClusters[cw];
        var a = hash2(attempt, 1, seedBase) * Math.PI * 2;
        var r = Math.sqrt(hash2(attempt, 2, seedBase)) * 1.06;
        var tx = cl.cx + Math.cos(a) * cl.rx * r;
        var tz = cl.cz + Math.sin(a) * cl.rz * r;
        if (isTreeSpotClear(tx, tz, minClear)) {
          list.push([tx, tz]);
        }
      }
      return list;
    }

    // 広葉樹 46本を3原型 (ArchA 16本・ArchB 15本・ArchC 15本) に分割し、スケール幅 0.62..1.58・異方比率 0.78..1.28・傾き ±0.18 rad 付与
    var broadleafCount = 46;
    var blCoords = sampleClusterTreeCoords(broadleafCount, [0, 0, 1, 2, 4, 4, 5, 3, 6], 8501, 1.0);
    var blSpecs = [
      { count: 16, start: 0,  tGeo: broadleafTrunkArchA, cGeo: broadleafCrownArchA },
      { count: 15, start: 16, tGeo: broadleafTrunkArchB, cGeo: broadleafCrownArchB },
      { count: 15, start: 31, tGeo: broadleafTrunkArchC, cGeo: broadleafCrownArchC }
    ];
    blSpecs.forEach(function (arch, ai) {
      var tInst = new THREE.InstancedMesh(arch.tGeo, barkInstMat, arch.count);
      var cInst = new THREE.InstancedMesh(arch.cGeo, foliageInstMat, arch.count);
      tInst.castShadow = true;
      cInst.castShadow = true;
      cInst.receiveShadow = true;
      for (var li = 0; li < arch.count; li++) {
        var gi = arch.start + li;
        var bc = blCoords[gi] || [-12.5 - (gi % 4), -9.5 - Math.floor(gi / 4)];
        var bty = getTerrainHeight(bc[0], bc[1]);
        var baseS = 0.62 + hash2(gi, 3, 8513) * 0.96; // 0.62 .. 1.58
        var rx = 0.78 + hash2(gi, 4, 8513) * 0.50;    // 0.78 .. 1.28
        var ry = 0.80 + hash2(gi, 5, 8513) * 0.48;
        var rz = 0.78 + hash2(gi, 9, 8513) * 0.50;
        var sx = Math.max(0.62, Math.min(1.62, baseS * rx));
        var sy = Math.max(0.62, Math.min(1.65, baseS * ry));
        var sz = Math.max(0.62, Math.min(1.62, baseS * rz));
        var leanX = (hash2(gi, 6, 8513) - 0.5) * 0.36; // ±0.18 rad
        var leanZ = (hash2(gi, 7, 8513) - 0.5) * 0.36;

        dummy.position.set(bc[0], bty - 0.04, bc[1]);
        dummy.rotation.set(leanX, hash2(gi, 8, 8513) * Math.PI * 2, leanZ);
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        tInst.setMatrixAt(li, dummy.matrix);
        cInst.setMatrixAt(li, dummy.matrix);
        tInst.setColorAt(li, barkTint);
        cInst.setColorAt(li, foliagePalette[(gi + ai * 3) % foliagePalette.length]);
        if (Math.abs(bc[0]) < 24 && Math.abs(bc[1]) < 22) {
          addContactAO(root, bc[0], bty, bc[1], 1.55 * sx, 1.55 * sz, 0.58);
        }
      }
      tInst.instanceColor.needsUpdate = true;
      cInst.instanceColor.needsUpdate = true;
      root.add(tInst, cInst);
    });

    // 針葉樹 42本を2原型（トウヒ型22本・アカマツ型20本）に分割
    var coniferCount = 42;
    var cfCoords = sampleClusterTreeCoords(coniferCount, [0, 1, 2, 2, 3, 6, 6, 7, 7], 8609, 0.95);
    var cfSpecs = [
      { count: 22, start: 0,  tGeo: coniferSpruceTrunkGeo, cGeo: coniferSpruceGeo },
      { count: 20, start: 22, tGeo: coniferPineTrunkGeo,   cGeo: coniferPineGeo }
    ];
    cfSpecs.forEach(function (arch, ai) {
      var tInst = new THREE.InstancedMesh(arch.tGeo, barkInstMat, arch.count);
      var cInst = new THREE.InstancedMesh(arch.cGeo, foliageInstMat, arch.count);
      tInst.castShadow = true;
      cInst.castShadow = true;
      cInst.receiveShadow = true;
      for (var li = 0; li < arch.count; li++) {
        var gi = arch.start + li;
        var cc = cfCoords[gi] || [12.0 + (gi % 5), -11.0 - Math.floor(gi / 5)];
        var cty = getTerrainHeight(cc[0], cc[1]);
        var baseS = 0.62 + hash2(gi, 3, 8623) * 0.94;
        var csx = Math.max(0.60, Math.min(1.58, baseS * (0.80 + hash2(gi, 4, 8623) * 0.44)));
        var csy = Math.max(0.64, Math.min(1.64, baseS * (0.82 + hash2(gi, 5, 8623) * 0.46)));
        var csz = Math.max(0.60, Math.min(1.58, baseS * (0.80 + hash2(gi, 9, 8623) * 0.44)));
        var leanX = (hash2(gi, 6, 8623) - 0.5) * 0.32;
        var leanZ = (hash2(gi, 8, 8623) - 0.5) * 0.32;

        dummy.position.set(cc[0], cty - 0.04, cc[1]);
        dummy.rotation.set(leanX, hash2(gi, 7, 8623) * Math.PI * 2, leanZ);
        dummy.scale.set(csx, csy, csz);
        dummy.updateMatrix();
        tInst.setMatrixAt(li, dummy.matrix);
        cInst.setMatrixAt(li, dummy.matrix);
        tInst.setColorAt(li, barkTint);
        cInst.setColorAt(li, foliagePalette[(gi * 3 + ai) % foliagePalette.length]);
        if (Math.abs(cc[0]) < 24 && Math.abs(cc[1]) < 22) {
          addContactAO(root, cc[0], cty, cc[1], 1.40 * csx, 1.40 * csz, 0.56);
        }
      }
      tInst.instanceColor.needsUpdate = true;
      cInst.instanceColor.needsUpdate = true;
      root.add(tInst, cInst);
    });

    // 細身糸杉・ポプラ 24本
    var cypressCount = 24;
    var cypressTrunks = new THREE.InstancedMesh(cypressTrunkGeo, barkInstMat, cypressCount);
    var cypressCrowns = new THREE.InstancedMesh(cypressCrownGeo, foliageInstMat, cypressCount);
    cypressTrunks.castShadow = true;
    cypressCrowns.castShadow = true;
    cypressCrowns.receiveShadow = true;

    var presetCypress = [
      [5.8, -3.2], [6.6, -3.8], [8.8, -4.1], [9.4, -5.8], [8.6, -7.2],
      [-5.0, -2.2], [-2.1, -3.5], [-6.8, 1.6], [-8.8, 3.6], [4.2, -5.6],
      [-9.5, -6.5], [-9.0, -4.2], [6.8, -0.4], [7.8, 1.6]
    ];
    var extraCypress = sampleClusterTreeCoords(cypressCount, [0, 3, 4, 5], 8707, 0.9);
    for (var pi2 = 0; pi2 < cypressCount; pi2++) {
      var pc = (pi2 < presetCypress.length && isTreeSpotClear(presetCypress[pi2][0], presetCypress[pi2][1], 0.72))
        ? presetCypress[pi2]
        : (extraCypress[pi2 % Math.max(1, extraCypress.length)] || [9.8, -2.0 - pi2 * 0.4]);
      var pty = getTerrainHeight(pc[0], pc[1]);
      var psx = 0.68 + hash2(pi2, 2, 8719) * 0.64;
      var psy = 0.76 + hash2(pi2, 3, 8719) * 0.76;

      dummy.position.set(pc[0], pty - 0.04, pc[1]);
      dummy.rotation.set((hash2(pi2, 4, 8719) - 0.5) * 0.24, pi2 * 1.1, (hash2(pi2, 5, 8719) - 0.5) * 0.24);
      dummy.scale.set(psx, psy, psx * (0.85 + hash2(pi2, 6, 8719) * 0.30));
      dummy.updateMatrix();
      cypressTrunks.setMatrixAt(pi2, dummy.matrix);
      cypressCrowns.setMatrixAt(pi2, dummy.matrix);

      cypressTrunks.setColorAt(pi2, barkTint);
      cypressCrowns.setColorAt(pi2, foliagePalette[(pi2 + 2) % foliagePalette.length]);
      addContactAO(root, pc[0], pty, pc[1], 1.05 * psx, 1.05 * psx, 0.55);
    }
    cypressTrunks.instanceColor.needsUpdate = true;
    cypressCrowns.instanceColor.needsUpdate = true;
    root.add(cypressTrunks, cypressCrowns);

    // 林縁低木ブッシュ 68株
    var shrubCount = 68;
    var shrubInst = new THREE.InstancedMesh(shrubGeo, foliageInstMat, shrubCount);
    shrubInst.castShadow = true;
    shrubInst.receiveShadow = true;

    for (var shi = 0; shi < shrubCount; shi++) {
      var shx, shz;
      if (shi < 16) {
        var cdRef = cottagesData[shi % cottagesData.length];
        var sideS = shi < 8 ? 1 : -1;
        shx = cdRef.x + Math.cos(cdRef.rot + sideS * 1.1) * (1.22 * cdRef.s);
        shz = cdRef.z + Math.sin(cdRef.rot + sideS * 1.1) * (1.16 * cdRef.s);
      } else if (shi < 34) {
        var rbz = -11.5 + ((shi - 16) / 18) * 20.5;
        var rbSide = (shi % 2 === 0) ? -1 : 1;
        shx = getRiverCenterX(rbz) + rbSide * (2.35 + hash2(shi, 1, 8803) * 0.75);
        shz = rbz;
      } else {
        var refCoord = blCoords[(shi - 34) % Math.max(1, blCoords.length)] || [-10, -8];
        var sa = hash2(shi, 2, 8803) * Math.PI * 2;
        shx = refCoord[0] + Math.cos(sa) * 1.18;
        shz = refCoord[1] + Math.sin(sa) * 1.18;
      }
      var shy = getTerrainHeight(shx, shz);
      var shScale = 0.68 + hash2(shi, 3, 8803) * 0.82;
      dummy.position.set(shx, shy - 0.02, shz);
      dummy.rotation.set(0, shi * 1.7, 0);
      dummy.scale.set(shScale * 1.12, shScale * (0.76 + hash2(shi, 4, 8803) * 0.40), shScale);
      dummy.updateMatrix();
      shrubInst.setMatrixAt(shi, dummy.matrix);
      shrubInst.setColorAt(shi, foliagePalette[(shi * 3) % foliagePalette.length]);
    }
    shrubInst.instanceColor.needsUpdate = true;
    root.add(shrubInst);

    // 中遠景環状丘陵の尾根林 64本（針葉樹40本＋広葉樹小シルエット24本、共通関数 getMidHillHeight で空中浮遊ゼロ）
    var ridgeConiferCount = 40;
    var ridgeBroadleafCount = 24;
    var ridgeConiferTrunks = new THREE.InstancedMesh(coniferSpruceTrunkGeo, barkInstMat, ridgeConiferCount);
    var ridgeConifers = new THREE.InstancedMesh(coniferSpruceGeo, foliageInstMat, ridgeConiferCount);
    var ridgeBroadleafTrunks = new THREE.InstancedMesh(broadleafTrunkArchA, barkInstMat, ridgeBroadleafCount);
    var ridgeBroadleaves = new THREE.InstancedMesh(broadleafCrownArchA, foliageInstMat, ridgeBroadleafCount);
    var distantTintA = new THREE.Color(0x3D6A58);
    var distantTintB = new THREE.Color(0x4E7D63);
    var distantBarkTint = new THREE.Color(0x52463D);

    for (var rti = 0; rti < ridgeConiferCount; rti++) {
      var angR = -Math.PI * 0.92 + (rti / (ridgeConiferCount - 1)) * Math.PI * 0.84 + (hash2(rti, 1, 8901) - 0.5) * 0.04;
      var radR = 39.0 + hash2(rti, 2, 8901) * 32.0;
      var rtx = Math.cos(angR) * radR;
      var rtz = Math.sin(angR) * radR;
      var rty = getMidHillHeight(rtx, rtz);
      var rsc = 0.56 + hash2(rti, 3, 8901) * 0.44;

      dummy.position.set(rtx, rty - 0.14, rtz);
      dummy.rotation.set(0, rti * 1.1, 0);
      dummy.scale.set(rsc, rsc * 1.18, rsc);
      dummy.updateMatrix();
      ridgeConiferTrunks.setMatrixAt(rti, dummy.matrix);
      ridgeConiferTrunks.setColorAt(rti, distantBarkTint);
      ridgeConifers.setMatrixAt(rti, dummy.matrix);
      ridgeConifers.setColorAt(rti, (rti & 1) === 0 ? distantTintA : distantTintB);
    }
    ridgeConiferTrunks.instanceColor.needsUpdate = true;
    ridgeConifers.instanceColor.needsUpdate = true;

    for (var rbi = 0; rbi < ridgeBroadleafCount; rbi++) {
      var angB = -Math.PI * 0.88 + (rbi / (ridgeBroadleafCount - 1)) * Math.PI * 0.76 + (hash2(rbi, 1, 8933) - 0.5) * 0.05;
      var radB = 37.5 + hash2(rbi, 2, 8933) * 26.0;
      var rbx = Math.cos(angB) * radB;
      var rbz2 = Math.sin(angB) * radB;
      var rby = getMidHillHeight(rbx, rbz2);
      var rbsc = 0.54 + hash2(rbi, 3, 8933) * 0.40;

      dummy.position.set(rbx, rby - 0.14, rbz2);
      dummy.rotation.set(0, rbi * 1.4, 0);
      dummy.scale.set(rbsc * 1.1, rbsc * 0.95, rbsc);
      dummy.updateMatrix();
      ridgeBroadleafTrunks.setMatrixAt(rbi, dummy.matrix);
      ridgeBroadleafTrunks.setColorAt(rbi, distantBarkTint);
      ridgeBroadleaves.setMatrixAt(rbi, dummy.matrix);
      ridgeBroadleaves.setColorAt(rbi, (rbi & 1) === 0 ? distantTintB : distantTintA);
    }
    ridgeBroadleafTrunks.instanceColor.needsUpdate = true;
    ridgeBroadleaves.instanceColor.needsUpdate = true;
    root.add(ridgeConiferTrunks, ridgeConifers, ridgeBroadleafTrunks, ridgeBroadleaves);

    // 川岸の自然川石
    var stoneCount = 96;
    var pebbleGeo = createDisplacedLobeGeometry(0.19, 0.12, 0.17, 1, 0.24, 8951, 0.65);
    var stoneInst = new THREE.InstancedMesh(pebbleGeo, stoneMat, stoneCount);
    stoneInst.castShadow = true;
    stoneInst.receiveShadow = true;
    for (var si2 = 0; si2 < stoneCount; si2++) {
      var sz2 = -13.5 + (si2 / stoneCount) * 23.5;
      var side = si2 % 2 === 0 ? -1 : 1;
      var sx2 = getRiverCenterX(sz2) + side * (2.02 + (si2 % 3) * 0.22);
      var sy2 = getTerrainHeight(sx2, sz2);
      dummy.position.set(sx2, sy2 + 0.03, sz2);
      dummy.rotation.set(0, si2 * 1.1, 0);
      dummy.scale.set(0.95 + (si2 % 3) * 0.28, 0.65 + (si2 % 2) * 0.22, 0.85 + (si2 % 2) * 0.32);
      dummy.updateMatrix();
      stoneInst.setMatrixAt(si2, dummy.matrix);
    }
    root.add(stoneInst);

    // -------------------------------------------------------------------------
    // 5. 愛らしい立体村人ビルダー（素焼きビスク肌・襟・左右の小さな袖腕・エプロン・帽子/髪型5種）
    // -------------------------------------------------------------------------
    var villagerProfile = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.24, 0.02),
      new THREE.Vector2(0.22, 0.26),
      new THREE.Vector2(0.15, 0.48),
      new THREE.Vector2(0.01, 0.52)
    ];
    var villagerBodyGeo = new THREE.LatheGeometry(villagerProfile, 20);
    var villagerHeadGeo = new THREE.SphereGeometry(0.165, 20, 16);
    var villagerCollarGeo = new THREE.TorusGeometry(0.115, 0.032, 8, 16);
    villagerCollarGeo.rotateX(Math.PI / 2);
    var villagerSleeveGeo = new THREE.CylinderGeometry(0.036, 0.052, 0.20, 10);
    var villagerHandGeo = new THREE.SphereGeometry(0.040, 10, 8);
    var villagerApronGeo = new THREE.CylinderGeometry(0.215, 0.238, 0.25, 14, 1, true, -Math.PI * 0.34, Math.PI * 0.68);

    function createVillager(clothMat, hatType, accentType) {
      var vg = new THREE.Group();
      var body = new THREE.Mesh(villagerBodyGeo, clothMat);
      body.castShadow = true;
      body.receiveShadow = false;
      vg.add(body);

      // 襟元（白襟またはスカーフ）
      var collar = new THREE.Mesh(villagerCollarGeo, accentType === 'scarf' ? saffronClothMat : fabricMat);
      collar.position.y = 0.49;
      vg.add(collar);

      // エプロンまたは腰帯
      if (accentType !== 'none') {
        var apron = new THREE.Mesh(villagerApronGeo, clothMat === fabricMat ? saffronClothMat : fabricMat);
        apron.position.y = 0.19;
        vg.add(apron);
      }

      // 左右の小さな袖（腕）と丸い手
      [-1, 1].forEach(function (dir) {
        var armGrp = new THREE.Group();
        armGrp.position.set(dir * 0.145, 0.43, 0.02);
        armGrp.rotation.z = dir * 0.46;
        armGrp.rotation.x = -0.18;
        var sleeve = new THREE.Mesh(villagerSleeveGeo, clothMat);
        sleeve.position.y = -0.09;
        sleeve.castShadow = true;
        var hand = new THREE.Mesh(villagerHandGeo, villagerSkinMat);
        hand.position.y = -0.20;
        armGrp.add(sleeve, hand);
        vg.add(armGrp);
      });

      // 素焼きビスク肌の頭
      var head = new THREE.Mesh(villagerHeadGeo, villagerSkinMat);
      head.position.y = 0.66;
      head.castShadow = true;
      head.receiveShadow = false;
      vg.add(head);

      // 帽子・髪型バリエーション（麦わら帽子・ベレー帽・お団子髪・三角頭巾・王冠）
      var hat = new THREE.Group();
      hat.position.y = 0.79;
      if (hatType === 'straw') {
        var brim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.31, 0.032, 20), strawBaleFiberMat);
        var crown = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 12), strawBaleFiberMat);
        crown.scale.y = 0.68;
        crown.position.y = 0.055;
        var ribbon = new THREE.Mesh(new THREE.TorusGeometry(0.152, 0.018, 8, 18), festiveRedFabricMat);
        ribbon.rotation.x = Math.PI / 2;
        ribbon.position.y = 0.025;
        hat.add(brim, crown, ribbon);
      } else if (hatType === 'crown') {
        var ring = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.028, 10, 20), brassAccentMat);
        ring.rotation.x = Math.PI / 2;
        hat.add(ring);
        for (var pt = 0; pt < 5; pt++) {
          var ca = (pt / 5) * Math.PI * 2;
          var prong = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.085, 6), brassAccentMat);
          prong.position.set(Math.cos(ca) * 0.12, 0.048, Math.sin(ca) * 0.12);
          hat.add(prong);
        }
      } else if (hatType === 'beret') {
        var beret = new THREE.Mesh(new THREE.SphereGeometry(0.175, 16, 12), blueUmbrellaClothMat);
        beret.scale.set(1.08, 0.44, 1.05);
        beret.position.set(0.03, 0.02, -0.01);
        beret.rotation.z = -0.20;
        var nub = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.05, 6), blueUmbrellaClothMat);
        nub.position.set(0.04, 0.09, -0.01);
        hat.add(beret, nub);
      } else if (hatType === 'kerchief') {
        var kerf = new THREE.Mesh(new THREE.SphereGeometry(0.172, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), festiveRedFabricMat);
        kerf.position.y = -0.11;
        kerf.rotation.x = -0.22;
        var knot = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), festiveRedFabricMat);
        knot.position.set(0, -0.10, -0.16);
        hat.add(kerf, knot);
      } else {
        // 'bun' お団子髪（栗毛）
        var hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.170, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), villagerHairChestnutMat);
        hairCap.position.y = -0.12;
        hairCap.rotation.x = -0.18;
        var bun = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), villagerHairChestnutMat);
        bun.position.set(0, 0.05, -0.10);
        hat.add(hairCap, bun);
      }
      vg.add(hat);

      vg.userData.hat = hat;
      vg.userData.baseY = 0;
      vg.userData.animMode = 'idle';
      vg.userData.phase = Math.random() * Math.PI * 2;
      return vg;
    }

    var allVillagers = [];
    var autoHeadStyles = ['bun', 'beret', 'kerchief', 'bun'];
    function spawnVillager(parent, x, y, z, mat, hatType, accentType) {
      var resolvedHat = hatType || autoHeadStyles[allVillagers.length % autoHeadStyles.length];
      var v = createVillager(mat, resolvedHat, accentType);
      v.position.set(x, y, z);
      v.userData.baseY = y;
      parent.add(v);
      addContactAO(parent, x, y, z, 0.68, 0.68, 0.62);
      allVillagers.push(v);
      return v;
    }

    // 尾びれ・背びれ付きの立体魚メッシュ生成ヘルパー
    function createFishMesh(bodyMat, size) {
      var fg = new THREE.Group();
      var sc = size || 0.15;
      var body = new THREE.Mesh(new THREE.SphereGeometry(sc, 14, 10), bodyMat);
      body.scale.set(1.55, 0.82, 0.52);
      var tail = new THREE.Mesh(new THREE.ConeGeometry(sc * 0.68, sc * 0.95, 4), bodyMat);
      tail.scale.set(1.0, 1.0, 0.32);
      tail.rotation.z = -Math.PI / 2;
      tail.position.x = -sc * 1.65;
      var dorsal = new THREE.Mesh(new THREE.ConeGeometry(sc * 0.32, sc * 0.52, 4), bodyMat);
      dorsal.scale.set(1.2, 1.0, 0.28);
      dorsal.rotation.z = 0.35;
      dorsal.position.set(-sc * 0.1, sc * 0.76, 0);
      fg.add(body, tail, dorsal);
      return fg;
    }

    // =========================================================================
    // 12の祈り対応区画（ベース構造 ＋ きせき成立グループ ＋ コミカル落胆グループ）
    // =========================================================================
    var districts = {};
    var dynamicAnimators = [];

    function registerDistrict(id, focusPos) {
      var baseGroup = new THREE.Group();
      var miracleGroup = new THREE.Group();
      var sorryGroup = new THREE.Group();
      miracleGroup.visible = false;
      sorryGroup.visible = false;
      root.add(baseGroup);
      root.add(miracleGroup);
      root.add(sorryGroup);
      districts[id] = {
        id: id,
        state: 'NEUTRAL',
        focusLocal: focusPos.clone(),
        baseGroup: baseGroup,
        miracleGroup: miracleGroup,
        sorryGroup: sorryGroup,
        villagers: []
      };
      return districts[id];
    }

    var rainbowColors = [0xFF6B6B, 0xFFD166, 0x6BCB77, 0x4D96FF, 0x9B72CF];
    var rainbowBandMats = rainbowColors.map(function (hex, idx) {
      var rm = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: new THREE.Color(hex),
        emissiveIntensity: 0.38,
        roughness: 0.32,
        metalness: 0.0,
        envMapIntensity: 0.20,
        transparent: true,
        opacity: 0.64,
        depthWrite: false
      });
      if (idx === 0) {
        regMat('villageRainbowBandMat', rm, '5-band translucent glowing rainbow shader materials');
      }
      return rm;
    });

    function createRainbowArch(radius, tubeRad) {
      var rg = new THREE.Group();
      for (var b = 0; b < rainbowBandMats.length; b++) {
        var r = radius - b * (tubeRad * 1.72);
        var curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-r, 0, 0),
          new THREE.Vector3(-r * 0.72, r * 0.72, 0),
          new THREE.Vector3(0, r * 1.02, 0),
          new THREE.Vector3(r * 0.72, r * 0.72, 0),
          new THREE.Vector3(r, 0, 0)
        ]);
        var tGeo = new THREE.TubeGeometry(curve, 36, tubeRad, 12, false);
        rg.add(new THREE.Mesh(tGeo, rainbowBandMats[b]));
      }
      return rg;
    }

    var sharedRainCloudGeo = (function () {
      var lobes = [
        { ox:  0.00, oy: 0.24, oz:  0.00, rx: 0.56, ry: 0.44, rz: 0.48, s: 9011 },
        { ox: -0.48, oy: 0.06, oz:  0.04, rx: 0.46, ry: 0.36, rz: 0.42, s: 9029 },
        { ox:  0.48, oy: 0.08, oz: -0.04, rx: 0.46, ry: 0.36, rz: 0.42, s: 9041 },
        { ox: -0.22, oy: 0.04, oz:  0.28, rx: 0.40, ry: 0.32, rz: 0.38, s: 9059 },
        { ox:  0.24, oy: 0.02, oz:  0.26, rx: 0.38, ry: 0.30, rz: 0.36, s: 9067 },
        { ox:  0.02, oy: 0.04, oz: -0.28, rx: 0.42, ry: 0.32, rz: 0.38, s: 9091 },
        { ox: -0.78, oy: -0.02, oz: 0.00, rx: 0.30, ry: 0.24, rz: 0.30, s: 9103 },
        { ox:  0.76, oy:  0.02, oz: 0.08, rx: 0.26, ry: 0.22, rz: 0.26, s: 9109 }
      ];
      var parts = lobes.map(function (c) {
        return {
          geo: createDisplacedLobeGeometry(c.rx, c.ry, c.rz, 3, 0.24, c.s, 0.42),
          ox: c.ox, oy: c.oy, oz: c.oz
        };
      });
      var merged = mergeColoredGeometries(parts);
      parts.forEach(function (p) { p.geo.dispose(); });

      var mp = merged.attributes.position;
      var mc = merged.attributes.color;
      for (var i = 0; i < mp.count; i++) {
        var t = clamp01((mp.getY(i) + 0.18) / 0.85);
        mc.setXYZ(
          i,
          0.265 + (0.788 - 0.265) * t,
          0.345 + (0.851 - 0.345) * t,
          0.485 + (0.933 - 0.485) * t
        );
      }
      mc.needsUpdate = true;
      return merged;
    })();

    var teardropGeo = new THREE.LatheGeometry([
      new THREE.Vector2(0.001, -0.10),
      new THREE.Vector2(0.052, -0.05),
      new THREE.Vector2(0.044,  0.02),
      new THREE.Vector2(0.018,  0.10),
      new THREE.Vector2(0.001,  0.15)
    ], 10);

    function createLocalRainCloud(x, y, z, scale) {
      var cg = new THREE.Group();
      cg.position.set(x, y, z);

      var cloudMesh = new THREE.Mesh(sharedRainCloudGeo, localRainCloudMat);
      cloudMesh.scale.set(scale, scale, scale);
      cloudMesh.castShadow = true;
      cg.add(cloudMesh);

      var drops = [];
      for (var di = 0; di < 14; di++) {
        var dm = new THREE.Mesh(teardropGeo, waterPropMat);
        dm.scale.set(scale, scale, scale);
        dm.position.set(((di % 5) - 2.0) * 0.28 * scale, -0.4 - Math.floor(di / 5) * 0.55, ((di % 3) - 1.0) * 0.20);
        cg.add(dm);
        drops.push({ mesh: dm, phase: di * 0.38 });
      }
      dynamicAnimators.push(function (t) {
        if (!cg.parent || !cg.parent.visible) return;
        cg.position.y = y + Math.sin(t * 1.8) * 0.08;
        drops.forEach(function (d) {
          var cyc = (t * 2.4 + d.phase) % 1;
          d.mesh.position.y = -0.25 - cyc * 2.1;
        });
      });
      return cg;
    }

    // -------------------------------------------------------------------------
    // 区画1 (段階1-1): 石橋の花と小虹 ('bridge_rainbow')
    // -------------------------------------------------------------------------
    (function () {
      var d = registerDistrict('bridge_rainbow', new THREE.Vector3(bridgeCenterX, 0.7, 1.2));
      var vy = getTerrainHeight(bridgeCenterX - 2.4, 1.9);
      d.villagers.push(spawnVillager(d.baseGroup, bridgeCenterX - 2.4, vy, 1.9, festiveRedFabricMat, 'straw'));

      var miniRainbow = createRainbowArch(3.05, 0.085);
      miniRainbow.position.set(bridgeCenterX, 0.18, 1.2);
      d.miracleGroup.add(miniRainbow);

      [-2.25, -1.65, 1.65, 2.25].forEach(function (bx, idx) {
        var fg = new THREE.Group();
        var by = getTerrainHeight(bridgeCenterX + bx, 1.65);
        fg.position.set(bridgeCenterX + bx, by, 1.65);
        var foliageMound = new THREE.Mesh(shrubGeo, foliagePropMat);
        foliageMound.scale.set(0.85, 0.85, 0.85);
        fg.add(foliageMound);
        for (var f = 0; f < 5; f++) {
          var fl = createFlowerBlossom(0.11, (idx + f) % 2 === 0 ? pinkPetalMat : strawPetalMat);
          var a = (f / 5) * Math.PI * 2;
          fl.position.set(Math.cos(a) * 0.19, 0.28 + (f % 2) * 0.06, Math.sin(a) * 0.19);
          fg.add(fl);
        }
        d.miracleGroup.add(fg);
      });

      var basket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.28, 16), oakPropMat);
      basket.position.set(bridgeCenterX - 1.75, vy + 0.16, 2.05);
      basket.rotation.z = Math.PI * 0.42;
      d.sorryGroup.add(basket);
      for (var bi3 = 0; bi3 < 4; bi3++) {
        var ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), glossyAppleMat);
        ball.scale.set(1.05, 0.94, 1.05);
        ball.position.set(bridgeCenterX - 1.45 + bi3 * 0.22, vy + 0.09, 2.15 + (bi3 % 2) * 0.18);
        d.sorryGroup.add(ball);
      }
    })();

    // -------------------------------------------------------------------------
    // 区画2 (段階1-2): 中央広場の石の噴水 ('fountain_water')
    // -------------------------------------------------------------------------
    (function () {
      var fx = -0.8, fz = -2.2;
      var fy = getTerrainHeight(fx, fz);
      var d = registerDistrict('fountain_water', new THREE.Vector3(fx, fy + 0.6, fz));

      var basinProfile = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(1.06, 0.0),
        new THREE.Vector2(1.10, 0.14),
        new THREE.Vector2(1.02, 0.36),
        new THREE.Vector2(0.88, 0.36),
        new THREE.Vector2(0.86, 0.16),
        new THREE.Vector2(0.01, 0.16)
      ];
      var basin = new THREE.Mesh(new THREE.LatheGeometry(basinProfile, 28), stoneMat);
      basin.position.set(fx, fy, fz);
      basin.castShadow = true;
      basin.receiveShadow = true;
      d.baseGroup.add(basin);

      var pillarProfile = [
        new THREE.Vector2(0.01, 0.15),
        new THREE.Vector2(0.30, 0.15),
        new THREE.Vector2(0.20, 0.45),
        new THREE.Vector2(0.36, 0.68),
        new THREE.Vector2(0.18, 0.74),
        new THREE.Vector2(0.16, 0.96),
        new THREE.Vector2(0.01, 0.98)
      ];
      var pillar = new THREE.Mesh(new THREE.LatheGeometry(pillarProfile, 22), stoneMat);
      pillar.position.set(fx, fy, fz);
      pillar.castShadow = true;
      d.baseGroup.add(pillar);
      addContactAO(d.baseGroup, fx, fy, fz, 2.55, 2.55, 0.68);
      d.villagers.push(spawnVillager(d.baseGroup, fx - 1.38, getTerrainHeight(fx - 1.38, fz + 0.5), fz + 0.5, fabricMat, 'beret', 'scarf'));

      var poolWater = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 0.08, 24), waterPropMat);
      poolWater.position.set(fx, fy + 0.30, fz);
      d.miracleGroup.add(poolWater);
      var jets = [];
      for (var ji = 0; ji < 6; ji++) {
        var ja = (ji / 6) * Math.PI * 2;
        var jCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.96, 0),
          new THREE.Vector3(Math.cos(ja) * 0.42, 1.52, Math.sin(ja) * 0.42),
          new THREE.Vector3(Math.cos(ja) * 0.78, 0.34, Math.sin(ja) * 0.78)
        ]);
        var jm = new THREE.Mesh(new THREE.TubeGeometry(jCurve, 18, 0.052, 8, false), waterPropMat);
        jm.position.set(fx, fy, fz);
        d.miracleGroup.add(jm);
        jets.push(jm);
      }
      dynamicAnimators.push(function (t) {
        if (!d.miracleGroup.visible) return;
        jets.forEach(function (jm, idx) {
          jm.scale.y = 0.92 + Math.sin(t * 5.0 + idx) * 0.12;
        });
      });

      var puffs = [];
      for (var pi = 0; pi < 3; pi++) {
        var pm = new THREE.Mesh(smokePuffGeo, fabricMat);
        pm.position.set(fx + (pi - 1) * 0.25, fy + 1.0, fz);
        d.sorryGroup.add(pm);
        puffs.push({ mesh: pm, phase: pi * 0.9 });
      }
      dynamicAnimators.push(function (t) {
        if (!d.sorryGroup.visible) return;
        puffs.forEach(function (p) {
          var c = (t * 0.9 + p.phase) % 1;
          p.mesh.position.y = fy + 0.94 + c * 0.75;
          var s = Math.sin(c * Math.PI) * 1.15;
          p.mesh.scale.set(s, s, s);
        });
      });
    })();

    // -------------------------------------------------------------------------
    // 区画3 (段階2-1A): 結婚式の青空と花アーチ ('wedding_sun')
    // -------------------------------------------------------------------------
    (function () {
      var wx = -5.8, wz = 2.8;
      var wy = getTerrainHeight(wx, wz);
      var d = registerDistrict('wedding_sun', new THREE.Vector3(wx, wy + 0.9, wz));

      var archC = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.05, 0, 0),
        new THREE.Vector3(-0.95, 1.35, 0),
        new THREE.Vector3(0, 1.85, 0),
        new THREE.Vector3(0.95, 1.35, 0),
        new THREE.Vector3(1.05, 0, 0)
      ]);
      var archFrame = new THREE.Mesh(new THREE.TubeGeometry(archC, 28, 0.10, 12, false), oakPropMat);
      archFrame.position.set(wx, wy, wz);
      archFrame.castShadow = true;
      d.baseGroup.add(archFrame);
      addRectContactAO(d.baseGroup, wx, wy, wz, 2.5, 1.3, 0, 0.65);

      var groom = spawnVillager(d.baseGroup, wx - 0.36, wy, wz + 0.25, blueUmbrellaClothMat, 'beret', 'none');
      var bride = spawnVillager(d.baseGroup, wx + 0.36, wy, wz + 0.25, fabricMat, 'crown', 'none');
      d.villagers.push(groom, bride);

      var grandRainbow = createRainbowArch(9.2, 0.16);
      grandRainbow.position.set(-1.0, 0.55, -3.5);
      d.miracleGroup.add(grandRainbow);

      for (var fl = 0; fl <= 10; fl++) {
        var pt = archC.getPoint(fl / 10);
        var blossom = createFlowerBlossom(0.21, fl % 2 === 0 ? pinkPetalMat : strawPetalMat);
        blossom.position.set(wx + pt.x, wy + pt.y, wz + pt.z + 0.10);
        blossom.rotation.x = Math.PI * 0.42;
        d.miracleGroup.add(blossom);
      }

      var umbGroup = new THREE.Group();
      umbGroup.position.set(wx, wy, wz + 0.25);
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.55, 12), cedarMat);
      pole.position.y = 0.78;
      umbGroup.add(pole);
      var dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.48),
        festiveRedFabricMat
      );
      dome.position.y = 1.45;
      dome.castShadow = true;
      umbGroup.add(dome);
      d.sorryGroup.add(umbGroup);
    })();

    // -------------------------------------------------------------------------
    // 区画4 (段階2-1B): カラカラ畑の恵みの雨 ('farm_rain')
    //   素のConeGeometry 6x4整列を廃止し、外へ開いた葉束ロゼット＋実（カボチャ・黄金穂）を揺らして配置
    // -------------------------------------------------------------------------
    var farmlandPlotMesh = null;
    (function () {
      var fx = -6.8, fz = -4.8;
      var fy = getTerrainHeight(fx, fz);
      var d = registerDistrict('farm_rain', new THREE.Vector3(fx, fy + 0.6, fz));

      var plotShape = new THREE.Shape();
      plotShape.moveTo(-2.2, -1.6);
      plotShape.lineTo(2.2, -1.6);
      plotShape.lineTo(2.2, 1.6);
      plotShape.lineTo(-2.2, 1.6);
      plotShape.closePath();
      var plotGeo = new THREE.ExtrudeGeometry(plotShape, {
        depth: 0.22,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.08,
        bevelSegments: 3
      });
      plotGeo.rotateX(Math.PI / 2);
      normalizeArchitecturalUVs(plotGeo, 0.22, 0.28);
      farmlandPlotMesh = new THREE.Mesh(plotGeo, farmlandDryMat);
      farmlandPlotMesh.position.set(fx, fy + 0.24, fz);
      farmlandPlotMesh.receiveShadow = true;
      d.baseGroup.add(farmlandPlotMesh);
      addRectContactAO(d.baseGroup, fx, fy, fz, 5.0, 3.85, 0, 0.68);

      var farmer = spawnVillager(d.baseGroup, fx + 2.55, getTerrainHeight(fx + 2.55, fz + 0.6), fz + 0.6, oakPropMat, 'straw');
      d.villagers.push(farmer);

      d.miracleGroup.add(createLocalRainCloud(fx, fy + 3.4, fz, 1.15));

      var canal = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.14, 0.48), waterPropMat);
      canal.position.set(fx, fy + 0.20, fz + 1.85);
      d.miracleGroup.add(canal);

      // 外へ開いた4枚の葉束ロゼットジオメトリ
      var cropRosetteGeo = (function () {
        var leafParts = [];
        for (var lf = 0; lf < 4; lf++) {
          var la = (lf / 4) * Math.PI * 2 + 0.3;
          var blade = new THREE.SphereGeometry(0.19, 8, 6);
          blade.scale(1.45, 0.24, 0.65);
          blade.rotateZ(0.45);
          blade.rotateY(la);
          blade.translate(Math.cos(la) * 0.17, 0.12, Math.sin(la) * 0.17);
          leafParts.push({ geo: blade });
        }
        var m = mergeColoredGeometries(leafParts);
        leafParts.forEach(function (p) { p.geo.dispose(); });
        return m;
      })();

      // 黄金穂クラスタジオメトリ（しなる3本の穂）
      var goldenEarGeo = (function () {
        var earParts = [];
        for (var e = 0; e < 3; e++) {
          var ea = (e / 3) * Math.PI * 2;
          var ear = new THREE.SphereGeometry(0.09, 8, 6);
          ear.scale(0.65, 2.35, 0.65);
          ear.rotateZ(0.32);
          ear.rotateY(ea);
          ear.translate(Math.cos(ea) * 0.08, 0.36, Math.sin(ea) * 0.08);
          earParts.push({ geo: ear });
        }
        var m = mergeColoredGeometries(earParts);
        earParts.forEach(function (p) { p.geo.dispose(); });
        return m;
      })();

      var pumpkinGeo = createDisplacedLobeGeometry(0.20, 0.145, 0.20, 2, 0.16, 9203, 0.88);
      var cropCount = 24;
      var rosetteInst = new THREE.InstancedMesh(cropRosetteGeo, foliagePropMat, cropCount);
      var pumpkinInst = new THREE.InstancedMesh(pumpkinGeo, pumpkinRindMat, 12);
      var grainEarInst = new THREE.InstancedMesh(goldenEarGeo, strawPetalMat, 12);
      rosetteInst.castShadow = true;
      pumpkinInst.castShadow = true;
      grainEarInst.castShadow = true;

      var pIdx = 0, gIdx = 0;
      for (var ci = 0; ci < cropCount; ci++) {
        var row = Math.floor(ci / 6);
        var col = ci % 6;
        var jx = (hash2(ci, 1, 9211) - 0.5) * 0.20;
        var jz = (hash2(ci, 2, 9211) - 0.5) * 0.18;
        var cSc = 0.82 + hash2(ci, 3, 9211) * 0.42;
        var cx = fx - 1.65 + col * 0.66 + jx;
        var cz = fz - 1.08 + row * 0.72 + jz;

        dummy.position.set(cx, fy + 0.25, cz);
        dummy.rotation.set((hash2(ci, 4, 9211) - 0.5) * 0.16, hash2(ci, 5, 9211) * Math.PI * 2, (hash2(ci, 6, 9211) - 0.5) * 0.16);
        dummy.scale.set(cSc, cSc, cSc);
        dummy.updateMatrix();
        rosetteInst.setMatrixAt(ci, dummy.matrix);

        if (row % 2 === 0 && pIdx < 12) {
          dummy.position.set(cx + 0.04, fy + 0.36, cz - 0.03);
          dummy.scale.set(cSc * 0.95, cSc * 0.92, cSc * 0.95);
          dummy.updateMatrix();
          pumpkinInst.setMatrixAt(pIdx++, dummy.matrix);
        } else if (gIdx < 12) {
          dummy.position.set(cx, fy + 0.28, cz);
          dummy.scale.set(cSc, cSc * 1.08, cSc);
          dummy.updateMatrix();
          grainEarInst.setMatrixAt(gIdx++, dummy.matrix);
        }
      }
      d.miracleGroup.add(rosetteInst, pumpkinInst, grainEarInst);

      // 真鍮じょうろ（注ぎ口・持ち手付き）
      var canGroup = new THREE.Group();
      canGroup.position.set(fx + 2.0, fy + 0.22, fz + 1.0);
      canGroup.rotation.z = Math.PI * 0.64;
      var canBody = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.21, 0.32, 16), brassAccentMat);
      var canSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.055, 0.28, 10), brassAccentMat);
      canSpout.position.set(0.22, 0.06, 0);
      canSpout.rotation.z = -0.65;
      var canHandle = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.022, 8, 14), brassAccentMat);
      canHandle.position.set(-0.14, 0.08, 0);
      canGroup.add(canBody, canSpout, canHandle);
      d.sorryGroup.add(canGroup);

      var frog = new THREE.Group();
      var frogBody = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), foliagePropMat);
      frogBody.scale.set(1.12, 0.82, 1.15);
      frog.add(frogBody);
      [-0.08, 0.08].forEach(function (ex) {
        var eyeBump = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), foliagePropMat);
        eyeBump.position.set(ex, 0.11, 0.08);
        frog.add(eyeBump);
      });
      d.sorryGroup.add(frog);
      dynamicAnimators.push(function (t) {
        if (!d.sorryGroup.visible) return;
        frog.position.set(
          farmer.position.x,
          farmer.position.y + 0.98 + Math.abs(Math.sin(t * 4.5)) * 0.42,
          farmer.position.z
        );
      });
    })();

    // -------------------------------------------------------------------------
    // 区画5 (段階2-2A): 洗濯物日和のそよ風 ('laundry_breeze')
    // -------------------------------------------------------------------------
    (function () {
      var lx = -3.8, lz = -3.0;
      var ly = getTerrainHeight(lx, lz);
      var d = registerDistrict('laundry_breeze', new THREE.Vector3(lx, ly + 0.9, lz));

      [-1.3, 1.3].forEach(function (ox) {
        var post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 1.48, 12), timberBeamMat);
        post.position.set(lx + ox, ly + 0.72, lz);
        post.castShadow = true;
        d.baseGroup.add(post);
        addContactAO(d.baseGroup, lx + ox, ly, lz, 0.42, 0.42, 0.60);
      });
      var ropeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(lx - 1.3, ly + 1.36, lz),
        new THREE.Vector3(lx, ly + 1.28, lz),
        new THREE.Vector3(lx + 1.3, ly + 1.36, lz)
      ]);
      d.baseGroup.add(new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 18, 0.016, 6, false), oakPropMat));

      var washer = spawnVillager(d.baseGroup, lx, ly, lz + 0.65, festiveRedFabricMat, 'kerchief');
      d.villagers.push(washer);

      var shirts = [];
      [-0.9, -0.3, 0.3, 0.9].forEach(function (sx, idx) {
        var shGrp = new THREE.Group();
        shGrp.position.set(lx + sx, ly + 1.30, lz);
        var torso = new THREE.Mesh(
          new THREE.PlaneGeometry(0.36, 0.48, 4, 4),
          idx % 2 === 0 ? fabricMat : saffronClothMat
        );
        torso.position.y = -0.24;
        torso.castShadow = true;
        var slvL = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.18), torso.material);
        slvL.position.set(-0.23, -0.10, 0.005);
        slvL.rotation.z = 0.35;
        var slvR = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.18), torso.material);
        slvR.position.set(0.23, -0.10, 0.005);
        slvR.rotation.z = -0.35;
        shGrp.add(torso, slvL, slvR);
        d.miracleGroup.add(shGrp);
        shirts.push({ mesh: shGrp, phase: idx * 0.8 });
      });
      dynamicAnimators.push(function (t) {
        if (!d.miracleGroup.visible) return;
        shirts.forEach(function (s) {
          s.mesh.rotation.x = -0.28 + Math.sin(t * 3.6 + s.phase) * 0.22;
          s.mesh.rotation.y = Math.cos(t * 2.4 + s.phase) * 0.14;
        });
      });

      var headShirt = new THREE.Mesh(createDisplacedLobeGeometry(0.26, 0.24, 0.25, 3, 0.22, 9281, 0.5), fabricMat);
      d.sorryGroup.add(headShirt);
      dynamicAnimators.push(function (t) {
        if (!d.sorryGroup.visible) return;
        headShirt.position.set(washer.position.x, washer.position.y + 0.76, washer.position.z);
        headShirt.rotation.z = Math.sin(t * 5.0) * 0.24;
      });
    })();

    // -------------------------------------------------------------------------
    // 区画6 (段階2-2B): 丘の大風車を回す突風 ('windmill_gust')
    //   干し草ロールの真鍮流用を廃止し繊維筋バンプ付き strawBaleFiberMat ＋ 麻紐バンドへ刷新
    // -------------------------------------------------------------------------
    (function () {
      var mx = 7.4, mz = -5.2;
      var my = getTerrainHeight(mx, mz);
      var d = registerDistrict('windmill_gust', new THREE.Vector3(mx, my + 1.4, mz));

      var towerProfile = [
        new THREE.Vector2(1.08, 0.0),
        new THREE.Vector2(1.04, 0.35),
        new THREE.Vector2(0.86, 1.45),
        new THREE.Vector2(0.70, 2.45)
      ];
      var tower = new THREE.Mesh(new THREE.LatheGeometry(towerProfile, 24), stoneMat);
      tower.position.set(mx, my - 0.04, mz);
      tower.castShadow = true;
      tower.receiveShadow = true;
      d.baseGroup.add(tower);

      var belt = new THREE.Mesh(new THREE.TorusGeometry(0.87, 0.045, 10, 24), timberBeamMat);
      belt.rotation.x = Math.PI / 2;
      belt.position.set(mx, my + 1.42, mz);
      d.baseGroup.add(belt);

      var wmWin = createCottageWindow(shutterCobaltMat, 0.28, 0.34);
      wmWin.position.set(mx, my + 1.05, mz + 0.94);
      d.baseGroup.add(wmWin);

      var capProfile = [
        new THREE.Vector2(0.86, 0.0),
        new THREE.Vector2(0.78, 0.22),
        new THREE.Vector2(0.36, 0.68),
        new THREE.Vector2(0.02, 0.92)
      ];
      var cap = new THREE.Mesh(new THREE.LatheGeometry(capProfile, 24), blueSlateMat);
      cap.position.set(mx, my + 2.40, mz);
      cap.castShadow = true;
      d.baseGroup.add(cap);
      addContactAO(d.baseGroup, mx, my, mz, 2.75, 2.75, 0.68);

      var hub = new THREE.Group();
      hub.position.set(mx, my + 2.15, mz + 0.80);
      var boss = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.26, 14), timberBeamMat);
      boss.rotation.x = Math.PI / 2;
      hub.add(boss);

      for (var bi4 = 0; bi4 < 4; bi4++) {
        var arm = new THREE.Group();
        arm.rotation.z = (bi4 / 4) * Math.PI * 2;
        var spar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 1.92, 10), timberBeamMat);
        spar.position.y = 0.96;
        spar.castShadow = true;
        arm.add(spar);
        var lattice = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.38, 0.025), oakPropMat);
        lattice.position.set(0.22, 1.08, 0.01);
        lattice.castShadow = true;
        var sail = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 1.32), fabricMat);
        sail.position.set(0.22, 1.08, 0.028);
        sail.castShadow = true;
        arm.add(lattice, sail);
        hub.add(arm);
      }
      d.baseGroup.add(hub);

      var miller = spawnVillager(d.baseGroup, mx - 1.35, getTerrainHeight(mx - 1.35, mz + 0.8), mz + 0.8, oakPropMat, 'straw');
      d.villagers.push(miller);

      for (var sk = 0; sk < 4; sk++) {
        var sack = new THREE.Mesh(createDisplacedLobeGeometry(0.28, 0.20, 0.23, 1, 0.15, 9311 + sk, 0.85), fabricMat);
        sack.position.set(mx + 1.15 + (sk % 2) * 0.36, getTerrainHeight(mx + 1.2, mz + 0.8) + 0.18 + Math.floor(sk / 2) * 0.28, mz + 0.85);
        sack.castShadow = true;
        d.miracleGroup.add(sack);
      }

      // 繊維筋バンプ＋麻紐バンド2本付きのマットな干し草ロール
      var hayGroup = new THREE.Group();
      hayGroup.position.set(mx - 1.35, getTerrainHeight(mx - 1.35, mz + 1.25) + 0.30, mz + 1.25);
      hayGroup.rotation.z = Math.PI / 2;
      var hayBale = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.56, 20), strawBaleFiberMat);
      hayBale.castShadow = true;
      hayGroup.add(hayBale);
      [-0.16, 0.16].forEach(function (ty) {
        var twine = new THREE.Mesh(new THREE.TorusGeometry(0.322, 0.014, 6, 20), timberBeamMat);
        twine.rotation.x = Math.PI / 2;
        twine.position.y = ty;
        hayGroup.add(twine);
      });
      d.sorryGroup.add(hayGroup);

      dynamicAnimators.push(function (t, dt) {
        if (d.state === 'MIRACLE') {
          hub.rotation.z -= dt * 2.8;
        } else if (d.state === 'SORRY') {
          hub.rotation.z = Math.sin(t * 2.0) * 0.08;
        } else {
          hub.rotation.z -= dt * 0.22;
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画7 (段階3-1A): 果樹園の実りの太陽 ('orchard_sun')
    //   5本同型スケール1.0整列を廃止し、3原型×スケール0.82..1.18×回転・傾き・葉色ティント・配置揺らぎを付与
    // -------------------------------------------------------------------------
    (function () {
      var ox = -7.6, oz = -0.2;
      var oy = getTerrainHeight(ox, oz);
      var d = registerDistrict('orchard_sun', new THREE.Vector3(ox, oy + 0.9, oz));

      var orchardProtos = [
        { trunk: broadleafTrunkArchA, crown: broadleafCrownArchA },
        { trunk: broadleafTrunkArchC, crown: broadleafCrownArchC },
        { trunk: broadleafTrunkArchB, crown: broadleafCrownArchB }
      ];
      var orchardTreeConfigs = [
        { ox: -1.18, oz: -0.64, proto: 0, sc: 0.94, rx: 1.08, ry: 0.90, rot: 0.4,  lean:  0.07, col: 0x5D9440 },
        { ox:  0.14, oz: -1.08, proto: 1, sc: 1.16, rx: 0.95, ry: 1.02, rot: 1.8,  lean: -0.09, col: 0x7FA03E },
        { ox:  1.26, oz: -0.34, proto: 2, sc: 0.84, rx: 1.12, ry: 0.86, rot: 3.1,  lean:  0.06, col: 0x72AC4D },
        { ox: -0.48, oz:  0.76, proto: 1, sc: 1.05, rx: 1.04, ry: 0.96, rot: 4.5,  lean: -0.06, col: 0x8C8A36 },
        { ox:  0.96, oz:  0.86, proto: 0, sc: 0.89, rx: 0.94, ry: 1.06, rot: 5.6,  lean:  0.08, col: 0x356B38 }
      ];

      var treeTops = [];
      orchardTreeConfigs.forEach(function (cfg) {
        var tx = ox + cfg.ox, tz = oz + cfg.oz;
        var ty = getTerrainHeight(tx, tz);
        var tg = new THREE.Group();
        tg.position.set(tx, ty - 0.03, tz);
        tg.rotation.set(cfg.lean, cfg.rot, -cfg.lean * 0.6);
        tg.scale.set(cfg.sc * cfg.rx * 0.82, cfg.sc * cfg.ry * 0.78, cfg.sc * 0.82);

        var pr = orchardProtos[cfg.proto];
        var tr = new THREE.Mesh(pr.trunk, barkInstMat);
        tr.castShadow = true;
        var tintedLeafMat = foliageInstMat.clone();
        tintedLeafMat.color.setHex(cfg.col);
        var cr = new THREE.Mesh(pr.crown, tintedLeafMat);
        cr.castShadow = true;
        cr.receiveShadow = true;
        tg.add(tr, cr);
        d.baseGroup.add(tg);
        addContactAO(d.baseGroup, tx, ty, tz, 1.38 * cfg.sc, 1.38 * cfg.sc, 0.58);
        treeTops.push({ pos: new THREE.Vector3(tx, ty + 0.98 * cfg.sc, tz), sc: cfg.sc });
      });

      var picker = spawnVillager(d.baseGroup, ox + 0.2, oy, oz + 1.65, festiveRedFabricMat, 'straw');
      d.villagers.push(picker);

      var appleBodyGeo = new THREE.SphereGeometry(0.11, 14, 10);
      var stemGeo = new THREE.CylinderGeometry(0.012, 0.016, 0.07, 6);
      var tinyLeafGeo = new THREE.SphereGeometry(0.045, 8, 6);

      function buildDetailedApple() {
        var ag = new THREE.Group();
        var body = new THREE.Mesh(appleBodyGeo, glossyAppleMat);
        body.scale.set(1.05, 0.94, 1.05);
        var stem = new THREE.Mesh(stemGeo, timberBeamMat);
        stem.position.y = 0.11;
        var leaf = new THREE.Mesh(tinyLeafGeo, foliagePropMat);
        leaf.scale.set(1.4, 0.35, 0.7);
        leaf.position.set(0.045, 0.12, 0);
        leaf.rotation.z = 0.35;
        ag.add(body, stem, leaf);
        return ag;
      }

      treeTops.forEach(function (tp, ti) {
        for (var ai = 0; ai < 5; ai++) {
          var ang = (ai / 5) * Math.PI * 2 + 0.4 + ti * 0.5;
          var ap = buildDetailedApple();
          var rOff = 0.44 * tp.sc;
          ap.position.set(tp.pos.x + Math.cos(ang) * rOff, tp.pos.y + (ai % 2) * 0.16 - 0.06, tp.pos.z + Math.sin(ang) * rOff);
          d.miracleGroup.add(ap);
        }
      });
      var harvestBasket = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.34, 16), oakPropMat);
      harvestBasket.position.set(ox + 0.85, oy + 0.17, oz + 1.55);
      harvestBasket.castShadow = true;
      d.miracleGroup.add(harvestBasket);
      for (var ba = 0; ba < 4; ba++) {
        var bAp = buildDetailedApple();
        bAp.position.set(ox + 0.85 + (ba - 1.5) * 0.09, oy + 0.36 + (ba % 2) * 0.06, oz + 1.55 + ((ba % 2) - 0.5) * 0.10);
        d.miracleGroup.add(bAp);
      }

      var boingApple = buildDetailedApple();
      d.sorryGroup.add(boingApple);
      dynamicAnimators.push(function (t) {
        if (!d.sorryGroup.visible) return;
        boingApple.position.set(picker.position.x + Math.sin(t * 3) * 0.12, picker.position.y + 0.96 + Math.abs(Math.cos(t * 5.2)) * 0.34, picker.position.z);
      });
    })();

    // -------------------------------------------------------------------------
    // 区画8 (段階3-1B): 水車小屋のざあざあ雨 ('waterwheel_rain')
    // -------------------------------------------------------------------------
    (function () {
      var wx = 1.6, wz = -6.4;
      var wy = getTerrainHeight(wx, wz);
      var d = registerDistrict('waterwheel_rain', new THREE.Vector3(wx, wy + 0.9, wz));

      var millHouse = buildDetailedCottage({ s: 0.92, style: 'A', roof: 'blue', shutterIdx: 1, plasterIdx: 1, twinPots: false, smoke: false, fence: false });
      var mhx = wx + 1.05;
      var mhy = getTerrainHeight(mhx, wz);
      millHouse.position.set(mhx, mhy - 0.04, wz);
      millHouse.rotation.y = -0.35;
      d.baseGroup.add(millHouse);
      addRectContactAO(d.baseGroup, mhx, mhy, wz, 2.15, 1.90, -0.35, 0.66);

      var wheel = new THREE.Group();
      wheel.position.set(wx - 0.12, wy + 0.74, wz + 0.2);
      var rimOuter = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.065, 12, 28), timberBeamMat);
      var rimInner = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 10, 24), timberBeamMat);
      wheel.add(rimOuter, rimInner);
      for (var pi3 = 0; pi3 < 8; pi3++) {
        var pa = (pi3 / 8) * Math.PI * 2;
        var spoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.32, 0.06), timberBeamMat);
        spoke.rotation.z = pa;
        if (pi3 < 4) wheel.add(spoke);
        var paddle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.30, 0.34), oakPropMat);
        paddle.position.set(Math.cos(pa) * 0.70, Math.sin(pa) * 0.70, 0);
        paddle.rotation.z = pa;
        wheel.add(paddle);
      }
      d.baseGroup.add(wheel);
      var keeper = spawnVillager(d.baseGroup, wx + 1.45, getTerrainHeight(wx + 1.45, wz + 1.25), wz + 1.25, blueUmbrellaClothMat, 'beret');
      d.villagers.push(keeper);

      d.miracleGroup.add(createLocalRainCloud(wx, wy + 3.3, wz, 1.05));
      var trough = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.34), timberBeamMat);
      trough.position.set(wx - 0.72, wy + 1.52, wz + 0.2);
      trough.rotation.z = -0.22;
      d.miracleGroup.add(trough);

      var chuteWater = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 1.42, 14), waterPropMat);
      chuteWater.position.set(wx - 0.45, wy + 1.12, wz + 0.2);
      chuteWater.rotation.z = -0.35;
      d.miracleGroup.add(chuteWater);

      var dryBucket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.32, 16), cedarMat);
      dryBucket.position.set(wx + 0.85, getTerrainHeight(wx + 0.85, wz + 1.35) + 0.16, wz + 1.35);
      d.sorryGroup.add(dryBucket);

      dynamicAnimators.push(function (t, dt) {
        if (d.state === 'MIRACLE') {
          wheel.rotation.z += dt * 3.4;
        } else if (d.state === 'SORRY') {
          wheel.rotation.z = Math.sin(t * 1.6) * 0.05;
        } else {
          wheel.rotation.z += dt * 0.35;
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画9 (段階3-2A): 港の帆船の追い風 ('sailboat_wind')
    //   厚板隙間配列桟橋＋係船ボラード ＆ 潰し球を全廃した本格木造船体（ステム・シア・トランサム・窪みデッキ・腰掛け板・舵）
    // -------------------------------------------------------------------------
    var harborSailboat = new THREE.Group();
    var harborFishingBoat = new THREE.Group();
    (function () {
      var hx = 6.2, hz = 4.6;
      var d = registerDistrict('sailboat_wind', new THREE.Vector3(hx, 0.2, hz));

      // 隙間の見える横並び厚板8枚配列＋縦桁＋係船柱（ボラード）付きの桟橋
      var pierGroup = new THREE.Group();
      pierGroup.position.set(4.5, -0.02, 3.8);

      [-0.56, 0.56].forEach(function (sx) {
        var stringer = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 2.30), timberBeamMat);
        stringer.position.set(sx, 0.01, 0);
        stringer.castShadow = true;
        pierGroup.add(stringer);
      });
      var plankCount = 8;
      for (var pk = 0; pk < plankCount; pk++) {
        var pz = -1.04 + (pk / (plankCount - 1)) * 2.08;
        var plank = new THREE.Mesh(new THREE.BoxGeometry(1.44 + (pk % 2) * 0.04, 0.075, 0.225), cedarMat);
        plank.position.set((pk % 3 - 1) * 0.015, 0.105, pz);
        plank.castShadow = true;
        plank.receiveShadow = true;
        pierGroup.add(plank);
      }
      // 係船柱（ボラード）2基＋巻きロープ
      [[0.62, 0.92], [-0.62, 0.92], [0.62, -0.88]].forEach(function (bp, bi) {
        var bollardProfile = [
          new THREE.Vector2(0.01, 0.0),
          new THREE.Vector2(0.075, 0.0),
          new THREE.Vector2(0.058, 0.18),
          new THREE.Vector2(0.088, 0.23),
          new THREE.Vector2(0.070, 0.28),
          new THREE.Vector2(0.01, 0.29)
        ];
        var bollard = new THREE.Mesh(new THREE.LatheGeometry(bollardProfile, 12), timberBeamMat);
        bollard.position.set(bp[0], 0.14, bp[1]);
        bollard.castShadow = true;
        pierGroup.add(bollard);
        if (bi === 0) {
          var ropeCoil = new THREE.Mesh(new THREE.TorusGeometry(0.076, 0.018, 6, 14), saffronClothMat);
          ropeCoil.rotation.x = Math.PI / 2;
          ropeCoil.position.set(bp[0], 0.22, bp[1]);
          pierGroup.add(ropeCoil);
        }
      });
      [[-0.56, -0.95], [0.56, -0.95], [-0.56, 0.0], [0.56, 0.0], [-0.56, 0.95], [0.56, 0.95]].forEach(function (pl) {
        var piling = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.085, 0.76, 10), timberBeamMat);
        piling.position.set(pl[0], -0.14, pl[1]);
        piling.castShadow = true;
        pierGroup.add(piling);
      });
      d.baseGroup.add(pierGroup);
      addRectContactAO(d.baseGroup, 4.5, -0.22, 3.8, 1.78, 2.58, 0, 0.62);

      // 本格木造帆船（尖船首・シアライン・トランサム・窪み船底デッキ・腰掛け板2枚・ステムポスト・船尾舵）
      var sailHullGeo = buildWoodenBoatHullGeometry(2.36, 0.62, 0.34, 0.34, 0.24);
      var hull = new THREE.Mesh(sailHullGeo, cedarMat);
      hull.castShadow = true;
      hull.receiveShadow = true;
      harborSailboat.add(hull);

      // 船首ステム材＆腰掛け板（スウォート）2枚＆船尾舵（ラダー＋ティラー）
      var stemPost = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.06), timberBeamMat);
      stemPost.position.set(1.22, 0.16, 0);
      stemPost.rotation.z = -0.32;
      harborSailboat.add(stemPost);

      [-0.38, 0.32].forEach(function (tx, ti) {
        var thwart = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.045, ti === 0 ? 0.90 : 0.98), oakPropMat);
        thwart.position.set(tx, 0.09, 0);
        thwart.castShadow = true;
        harborSailboat.add(thwart);
      });

      var rudderGroup = new THREE.Group();
      rudderGroup.position.set(-1.12, 0.05, 0);
      var rudderBlade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.38, 0.045), timberBeamMat);
      rudderBlade.position.set(-0.08, -0.06, 0);
      var tiller = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.48, 8), oakPropMat);
      tiller.rotation.z = Math.PI / 2 - 0.18;
      tiller.position.set(0.16, 0.20, 0);
      rudderGroup.add(rudderBlade, tiller);
      harborSailboat.add(rudderGroup);

      var boatWake = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.96, 28), waterFoamMat);
      boatWake.rotation.x = -Math.PI / 2;
      boatWake.scale.set(1.46, 0.72, 1);
      boatWake.position.y = -0.06;
      harborSailboat.add(boatWake);

      var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.065, 1.95, 12), oakPropMat);
      mast.position.set(0.18, 0.92, 0);
      mast.castShadow = true;
      var boom = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 1.05, 8), oakPropMat);
      boom.rotation.z = Math.PI / 2;
      boom.position.set(-0.30, 0.44, 0);
      harborSailboat.add(mast, boom);

      var baseSail = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.25, 8, 8), fabricMat);
      baseSail.position.set(-0.22, 1.08, 0);
      harborSailboat.add(baseSail);

      harborSailboat.position.set(hx, -0.15, hz);
      d.baseGroup.add(harborSailboat);
      var captain = spawnVillager(harborSailboat, -0.45, 0.08, 0, blueUmbrellaClothMat, 'crown', 'scarf');
      d.villagers.push(captain);

      var fullSailShape = new THREE.SphereGeometry(0.78, 18, 14, 0, Math.PI, 0, Math.PI);
      var fullSail = new THREE.Mesh(fullSailShape, fabricMat);
      fullSail.scale.set(0.65, 0.95, 0.85);
      fullSail.position.set(0.05, 1.12, 0);
      var pennant = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.16), festiveRedFabricMat);
      pennant.position.set(-0.04, 1.90, 0);

      dynamicAnimators.push(function (t) {
        if (d.state === 'MIRACLE') {
          baseSail.visible = false;
          if (!fullSail.parent) {
            harborSailboat.add(fullSail);
            harborSailboat.add(pennant);
          }
          fullSail.visible = true;
          pennant.visible = true;
          harborSailboat.position.x = hx + Math.cos(t * 0.85) * 1.45;
          harborSailboat.position.z = hz + Math.sin(t * 0.85) * 1.15;
          harborSailboat.rotation.y = -t * 0.85 + Math.PI * 0.5;
        } else if (d.state === 'SORRY') {
          baseSail.visible = true;
          baseSail.scale.set(0.35, 0.55, 1);
          if (fullSail.parent) { fullSail.visible = false; pennant.visible = false; }
          harborSailboat.rotation.z = Math.sin(t * 4.2) * 0.14;
        } else {
          baseSail.visible = true;
          baseSail.scale.set(1, 1, 1);
          if (fullSail.parent) { fullSail.visible = false; pennant.visible = false; }
          harborSailboat.position.x = hx;
          harborSailboat.position.z = hz;
          harborSailboat.rotation.z = Math.sin(t * 1.6) * 0.05;
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画10 (段階3-2B): 入り江の釣り舟の静かな凪 ('fishing_calm')
    //   潰し球を廃止した木造小舟ジオメトリ（尖船首・腰掛け板・オール・舵）＋ヒレ付き立体魚
    // -------------------------------------------------------------------------
    (function () {
      var bx = 7.8, bz = 6.1;
      var d = registerDistrict('fishing_calm', new THREE.Vector3(bx, 0.1, bz));

      var dinghyGeo = buildWoodenBoatHullGeometry(1.58, 0.45, 0.24, 0.23, 0.17);
      var dinghy = new THREE.Mesh(dinghyGeo, oakPropMat);
      dinghy.castShadow = true;
      dinghy.receiveShadow = true;
      harborFishingBoat.add(dinghy);

      [-0.25, 0.22].forEach(function (tx) {
        var seat = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.038, 0.68), timberBeamMat);
        seat.position.set(tx, 0.06, 0);
        harborFishingBoat.add(seat);
      });
      var dRudder = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.035), timberBeamMat);
      dRudder.position.set(-0.78, -0.02, 0);
      harborFishingBoat.add(dRudder);

      var dinghyWake = new THREE.Mesh(new THREE.RingGeometry(0.54, 0.68, 24), waterFoamMat);
      dinghyWake.rotation.x = -Math.PI / 2;
      dinghyWake.scale.set(1.34, 0.70, 1);
      dinghyWake.position.y = -0.05;
      harborFishingBoat.add(dinghyWake);

      var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.032, 1.35, 8), cedarMat);
      rod.position.set(0.32, 0.56, 0);
      rod.rotation.z = -0.62;
      harborFishingBoat.add(rod);
      harborFishingBoat.position.set(bx, -0.17, bz);
      harborFishingBoat.rotation.y = Math.PI; // 船首を入り江内側へ向ける
      d.baseGroup.add(harborFishingBoat);

      var angler = spawnVillager(harborFishingBoat, -0.08, 0.06, 0, foliagePropMat, 'straw');
      d.villagers.push(angler);

      var goldenFish = [];
      for (var gf = 0; gf < 3; gf++) {
        var fm = createFishMesh(brassAccentMat, 0.14);
        d.miracleGroup.add(fm);
        goldenFish.push({ mesh: fm, phase: gf * 2.1 });
      }

      var cheekyFish = createFishMesh(festiveRedFabricMat, 0.15);
      d.sorryGroup.add(cheekyFish);

      dynamicAnimators.push(function (t) {
        if (d.state === 'MIRACLE') {
          goldenFish.forEach(function (f, idx) {
            var a = (t * 1.8 + f.phase) % Math.PI;
            f.mesh.position.set(
              harborFishingBoat.position.x - 1.1 + (a / Math.PI) * 1.1,
              harborFishingBoat.position.y + Math.sin(a) * 0.95,
              harborFishingBoat.position.z + (idx - 1) * 0.35
            );
            f.mesh.rotation.z = -Math.cos(a) * 0.7;
          });
        } else if (d.state === 'SORRY') {
          harborFishingBoat.rotation.x = Math.sin(t * 5.5) * 0.18;
          var ca = (t * 2.4) % Math.PI;
          cheekyFish.position.set(
            harborFishingBoat.position.x - 0.9 + (ca / Math.PI) * 1.8,
            harborFishingBoat.position.y + 0.55 + Math.sin(ca) * 0.85,
            harborFishingBoat.position.z
          );
          cheekyFish.rotation.z = -Math.cos(ca) * 0.65;
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画11 (段階3-3A): 広場のお祭り屋台と提灯 ('festival_sun')
    //   dancer2 をサフラン衣装布へ分離、四角錐幌を紅白交互パネル＋垂れ飾りバランス付き切妻布幌へ刷新、
    //   rubberDuck をクリアコート塗装玩具マテリアル＋嘴・尾羽・翼付き造形へ刷新
    // -------------------------------------------------------------------------
    (function () {
      var px = 2.8, pz = 2.6;
      var py = getTerrainHeight(px, pz);
      var d = registerDistrict('festival_sun', new THREE.Vector3(px, py + 0.8, pz));

      var plaza = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.2, 0.12, 32), stoneMat);
      plaza.position.set(px, py + 0.05, pz);
      plaza.receiveShadow = true;
      d.baseGroup.add(plaza);
      addContactAO(d.baseGroup, px, py, pz, 4.6, 4.6, 0.56);

      var dancer1 = spawnVillager(d.baseGroup, px - 0.7, py + 0.08, pz + 0.4, festiveRedFabricMat, 'bun', 'scarf');
      var dancer2 = spawnVillager(d.baseGroup, px + 0.7, py + 0.08, pz + 0.4, saffronClothMat, 'beret');
      d.villagers.push(dancer1, dancer2);

      // 紅白交互ストライプパネル＆垂れ飾り（バランス）付きの切妻布幌屋台
      [-1.15, 1.15].forEach(function (sx) {
        var stall = new THREE.Group();
        stall.position.set(px + sx, py + 0.1, pz - 0.85);
        var counter = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.50, 0.70), oakPropMat);
        counter.position.y = 0.25;
        counter.castShadow = true;
        stall.add(counter);

        var counterTop = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.06, 0.78), cedarMat);
        counterTop.position.y = 0.51;
        counterTop.castShadow = true;
        stall.add(counterTop);

        [[-0.50, -0.29], [0.50, -0.29], [-0.50, 0.29], [0.50, 0.29]].forEach(function (sp) {
          var post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.92, 8), timberBeamMat);
          post.position.set(sp[0], 0.58, sp[1]);
          post.castShadow = true;
          stall.add(post);
        });

        var ridgeBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.32, 8), timberBeamMat);
        ridgeBeam.rotation.z = Math.PI / 2;
        ridgeBeam.position.y = 1.24;
        stall.add(ridgeBeam);

        // 紅白交互5列の切妻布幌パネル＋前後垂れ飾り（バランス）
        var stripeCols = 5;
        var stripeW = 1.30 / stripeCols;
        for (var scI = 0; scI < stripeCols; scI++) {
          var sMat = (scI % 2 === 0) ? festiveRedFabricMat : fabricMat;
          var xOff = (scI - (stripeCols - 1) * 0.5) * stripeW;

          [-1, 1].forEach(function (zSign) {
            var slope = new THREE.Mesh(new THREE.BoxGeometry(stripeW + 0.008, 0.032, 0.54), sMat);
            slope.position.set(xOff, 1.12, zSign * 0.22);
            slope.rotation.x = zSign * 0.46;
            slope.castShadow = true;
            stall.add(slope);

            var valance = new THREE.Mesh(new THREE.BoxGeometry(stripeW * 0.92, 0.12, 0.024), sMat);
            valance.position.set(xOff, 0.95, zSign * 0.45);
            stall.add(valance);
          });
        }

        // カウンター上の果物皿・籠
        var bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.11, 0.09, 12), oakPropMat);
        bowl.position.set(-0.24, 0.58, 0.05);
        var treat1 = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), glossyAppleMat);
        treat1.position.set(-0.24, 0.65, 0.05);
        var treat2 = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), strawPetalMat);
        treat2.position.set(0.24, 0.60, 0.04);
        stall.add(bowl, treat1, treat2);

        d.miracleGroup.add(stall);
      });

      var lanternRing = new THREE.Group();
      lanternRing.position.set(px, py + 1.58, pz);
      for (var li = 0; li < 8; li++) {
        var la = (li / 8) * Math.PI * 2;
        var lan = new THREE.Group();
        lan.position.set(Math.cos(la) * 1.45, 0, Math.sin(la) * 1.45);
        var lanBody = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), li % 2 === 0 ? porchLanternMat : festiveRedFabricMat);
        lanBody.scale.y = 1.28;
        var lanRim = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 10), timberBeamMat);
        lanRim.position.y = 0.19;
        lan.add(lanBody, lanRim);
        lanternRing.add(lan);
      }
      d.miracleGroup.add(lanternRing);

      // クリアコート塗装ラバー玩具マテリアルのアヒル玩具（嘴・反り尾・畳んだ羽付き）
      var rubberDuck = new THREE.Group();
      rubberDuck.position.set(px, py + 0.34, pz);
      var dBody = new THREE.Mesh(createDisplacedLobeGeometry(0.32, 0.24, 0.26, 3, 0.05, 9481, 0.7), paintedDuckToyMat);
      var dTail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.22, 10), paintedDuckToyMat);
      dTail.position.set(-0.28, 0.12, 0);
      dTail.rotation.z = 0.85;
      var dHead = new THREE.Mesh(new THREE.SphereGeometry(0.175, 16, 14), paintedDuckToyMat);
      dHead.position.set(0.20, 0.24, 0);
      var dBill = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 8), duckBillMat);
      dBill.scale.set(1.25, 0.42, 0.85);
      dBill.position.set(0.36, 0.22, 0);
      [-0.23, 0.23].forEach(function (wz) {
        var wing = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), paintedDuckToyMat);
        wing.scale.set(1.35, 0.65, 0.35);
        wing.position.set(-0.04, 0.04, wz);
        rubberDuck.add(wing);
      });
      rubberDuck.add(dBody, dTail, dHead, dBill);
      d.sorryGroup.add(rubberDuck);

      dynamicAnimators.push(function (t, dt) {
        if (d.miracleGroup.visible) {
          lanternRing.rotation.y += dt * 0.9;
        }
        if (d.sorryGroup.visible) {
          rubberDuck.scale.y = 0.85 + Math.abs(Math.sin(t * 5.0)) * 0.35;
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画12 (段階3-3B): 牧場の羊たちの涼しい夕立 ('pasture_rain')
    // -------------------------------------------------------------------------
    (function () {
      var sx = 5.4, sz = -1.6;
      var sy = getTerrainHeight(sx, sz);
      var d = registerDistrict('pasture_rain', new THREE.Vector3(sx, sy + 0.6, sz));

      var woolFleeceGeo = createDisplacedLobeGeometry(0.36, 0.29, 0.31, 4, 0.20, 9511, 0.82);
      var sheepList = [];
      [[-0.7, -0.4], [0.5, -0.5], [0.0, 0.6]].forEach(function (of, idx) {
        var sg = new THREE.Group();
        var tx = sx + of[0], tz = sz + of[1];
        var ty = getTerrainHeight(tx, tz);
        var wool = new THREE.Mesh(woolFleeceGeo, fabricMat);
        wool.position.y = 0.32;
        wool.castShadow = true;
        sg.add(wool);
        var sHead = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 12), timberBeamMat);
        sHead.scale.set(1.15, 0.95, 0.92);
        sHead.position.set(0.34, 0.38, 0);
        sg.add(sHead);
        [-0.11, 0.11].forEach(function (ez) {
          var ear = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), timberBeamMat);
          ear.scale.set(0.6, 0.4, 1.3);
          ear.position.set(0.30, 0.40, ez);
          sg.add(ear);
        });
        [[-0.16, -0.12], [0.16, -0.12], [-0.16, 0.12], [0.16, 0.12]].forEach(function (lp) {
          var leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.22, 8), timberBeamMat);
          leg.position.set(lp[0], 0.11, lp[1]);
          sg.add(leg);
        });
        sg.position.set(tx, ty, tz);
        sg.rotation.y = idx * 1.8;
        d.baseGroup.add(sg);
        addContactAO(d.baseGroup, tx, ty, tz, 0.90, 0.78, 0.62);
        sheepList.push({ group: sg, wool: wool, baseY: ty, phase: idx * 1.4 });
      });

      d.miracleGroup.add(createLocalRainCloud(sx, sy + 3.1, sz, 0.95));
      var puddle = new THREE.Mesh(new THREE.CircleGeometry(1.35, 28), waterPropMat);
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.set(sx, sy + 0.04, sz + 0.1);
      d.miracleGroup.add(puddle);

      dynamicAnimators.push(function (t) {
        sheepList.forEach(function (sh) {
          if (d.state === 'MIRACLE') {
            sh.wool.scale.set(1.0, 1.0, 1.0);
            sh.group.position.y = sh.baseY + Math.abs(Math.sin(t * 4.2 + sh.phase)) * 0.35;
          } else if (d.state === 'SORRY') {
            var puff = 1.75 + Math.sin(t * 3.2 + sh.phase) * 0.15;
            sh.wool.scale.set(puff, puff, puff);
            sh.group.rotation.z = Math.sin(t * 2.6 + sh.phase) * 0.25;
          } else {
            sh.wool.scale.set(1.0, 1.0, 1.0);
            sh.group.position.y = sh.baseY;
            sh.group.rotation.z = 0;
          }
        });
      });
    })();

    // 区画注目スポットライトリング
    var highlightRingGeo = new THREE.RingGeometry(1.2, 1.65, 36);
    highlightRingGeo.rotateX(-Math.PI / 2);
    var highlightRingMat = new THREE.MeshBasicMaterial({
      color: 0xFFE27A,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false
    });
    var highlightRing = new THREE.Mesh(highlightRingGeo, highlightRingMat);
    root.add(highlightRing);
    var highlightTimer = 0;

    // -------------------------------------------------------------------------
    // 水系状態伝播エンジン（雨区画 → 河川水位・流速 → 港満潮＆河口魚群ジャンプ）
    // -------------------------------------------------------------------------
    var ecosystemState = {
      rainDistrictCount: 0,
      riverWaterLevel: -0.24,
      targetRiverWaterLevel: -0.24,
      riverFlowSpeed: 0.12,
      harborTideState: 'NORMAL_TIDE',
      jumpingRiverFish: []
    };

    var mouthFishGroup = new THREE.Group();
    mouthFishGroup.visible = false;
    for (var mfi = 0; mfi < 3; mfi++) {
      var mfm = createFishMesh(brassAccentMat, 0.135);
      mouthFishGroup.add(mfm);
      ecosystemState.jumpingRiverFish.push({ mesh: mfm, phase: mfi * 2.0 });
    }
    root.add(mouthFishGroup);

    function propagateVillageEcosystem() {
      var rainCount = 0;
      ['fountain_water', 'farm_rain', 'waterwheel_rain', 'pasture_rain'].forEach(function (id) {
        if (districts[id] && districts[id].state === 'MIRACLE') {
          rainCount++;
        }
      });
      ecosystemState.rainDistrictCount = rainCount;
      ecosystemState.targetRiverWaterLevel = -0.24 + rainCount * 0.075;
      ecosystemState.riverFlowSpeed = 0.12 + rainCount * 0.11;

      if (ecosystemState.targetRiverWaterLevel >= -0.10) {
        ecosystemState.harborTideState = 'HIGH_TIDE_ABUNDANT';
        mouthFishGroup.visible = true;
      } else {
        ecosystemState.harborTideState = 'NORMAL_TIDE';
        mouthFishGroup.visible = false;
      }
      return ecosystemState;
    }

    function applyDistrictState(districtId, mode) {
      var d = districts[districtId];
      if (!d) return null;
      d.state = mode;
      d.miracleGroup.visible = (mode === 'MIRACLE');
      d.sorryGroup.visible = (mode === 'SORRY');

      if (districtId === 'farm_rain' && farmlandPlotMesh) {
        farmlandPlotMesh.material = (mode === 'MIRACLE') ? farmlandWetMat : farmlandDryMat;
      }

      d.villagers.forEach(function (v) {
        v.userData.animMode = (mode === 'MIRACLE') ? 'joy' : ((mode === 'SORRY') ? 'slapstick' : 'idle');
      });

      focusDistrictRing(districtId, mode === 'MIRACLE' ? 0xFFE066 : 0x82B4FF);
      propagateVillageEcosystem();
      return d;
    }

    function focusDistrictRing(districtId, hexColor) {
      var d = districts[districtId];
      if (!d) return;
      highlightRing.position.set(d.focusLocal.x, getTerrainHeight(d.focusLocal.x, d.focusLocal.z) + 0.12, d.focusLocal.z);
      highlightRingMat.color.setHex(hexColor || 0xFFE27A);
      highlightTimer = 1.0;
    }

    function getDistrictWorldPosition(districtId) {
      var d = districts[districtId];
      if (!d) return root.position.clone();
      return d.focusLocal.clone().add(root.position);
    }

    function triggerVillagerTapBounce() {
      allVillagers.forEach(function (v) {
        v.userData.tapBoost = 1.0;
      });
    }

    function resetAllDistricts() {
      Object.keys(districts).forEach(function (k) {
        var d = districts[k];
        d.state = 'NEUTRAL';
        d.miracleGroup.visible = false;
        d.sorryGroup.visible = false;
        d.villagers.forEach(function (v) {
          v.userData.animMode = 'idle';
          v.rotation.set(0, 0, 0);
        });
      });
      if (farmlandPlotMesh) {
        farmlandPlotMesh.material = farmlandDryMat;
      }
      highlightTimer = 0;
      highlightRingMat.opacity = 0;
      propagateVillageEcosystem();
    }

    function update(elapsed, dt) {
      riverMesh.position.y += (ecosystemState.targetRiverWaterLevel - riverMesh.position.y) * Math.min(1, dt * 3.5);
      bayMesh.position.y = riverMesh.position.y + 0.01;
      harborSailboat.position.y = bayMesh.position.y + 0.11 + Math.sin(elapsed * 1.8) * 0.03;
      harborFishingBoat.position.y = bayMesh.position.y + 0.09 + Math.cos(elapsed * 2.1) * 0.03;

      if (texLib.waterRipple && texLib.waterRipple.map) {
        texLib.waterRipple.map.offset.y -= dt * ecosystemState.riverFlowSpeed;
        texLib.waterRipple.bumpMap.offset.y -= dt * ecosystemState.riverFlowSpeed;
      }

      for (var fr = 0; fr < foamRipples.length; fr++) {
        var rip = foamRipples[fr];
        var pulse = (elapsed * 0.7 + rip.phase) % 1;
        var sc = 0.85 + pulse * 0.55;
        rip.mesh.scale.set(sc, 1, sc);
        rip.mesh.material.opacity = (1.0 - pulse) * 0.50;
      }

      for (var sm = 0; sm < chimneySmokePuffs.length; sm++) {
        var sp = chimneySmokePuffs[sm];
        var cyc = (elapsed * sp.speed + sp.phase) % 1;
        sp.mesh.position.set(
          Math.sin(cyc * 4.2 + sp.phase * 6.0) * 0.18 + cyc * 0.25,
          cyc * 1.48,
          Math.cos(cyc * 3.5) * 0.11 - cyc * 0.14
        );
        var pScale = 0.52 + cyc * 1.48;
        sp.mesh.scale.set(pScale, pScale * 0.88, pScale);
        sp.mat.opacity = Math.sin(cyc * Math.PI) * 0.50;
      }

      for (var vm = 0; vm < valleyMistWisps.length; vm++) {
        var mw = valleyMistWisps[vm];
        mw.mesh.position.x = mw.baseX + Math.sin(elapsed * 0.15 + mw.phase) * 1.0;
      }

      if (mouthFishGroup.visible) {
        ecosystemState.jumpingRiverFish.forEach(function (f, idx) {
          var a = (elapsed * 2.2 + f.phase) % Math.PI;
          f.mesh.position.set(2.5 + idx * 0.8, bayMesh.position.y + Math.sin(a) * 0.78, 4.2 + idx * 0.3);
          f.mesh.rotation.z = -Math.cos(a) * 0.65;
        });
      }

      for (var i = 0; i < allVillagers.length; i++) {
        var v = allVillagers[i];
        var boost = v.userData.tapBoost || 0;
        if (boost > 0) {
          v.userData.tapBoost = Math.max(0, boost - dt * 1.8);
        }
        if (v.userData.animMode === 'joy') {
          v.position.y = v.userData.baseY + Math.abs(Math.sin(elapsed * 5.2 + v.userData.phase)) * (0.28 + boost * 0.25);
          v.rotation.y += dt * 2.4;
          v.rotation.z = 0;
        } else if (v.userData.animMode === 'slapstick') {
          v.position.y = v.userData.baseY + boost * 0.2;
          v.rotation.z = Math.sin(elapsed * 4.0 + v.userData.phase) * 0.28;
          if (v.userData.hat) {
            v.userData.hat.position.y = 0.79 + Math.abs(Math.sin(elapsed * 4.0 + v.userData.phase)) * 0.16;
          }
        } else {
          v.position.y = v.userData.baseY + Math.sin(elapsed * 2.0 + v.userData.phase) * 0.03 + boost * 0.22;
          v.rotation.z = 0;
          if (v.userData.hat) v.userData.hat.position.y = 0.79;
        }
      }

      for (var j = 0; j < dynamicAnimators.length; j++) {
        dynamicAnimators[j](elapsed, dt);
      }

      if (highlightTimer > 0) {
        highlightTimer = Math.max(0, highlightTimer - dt * 0.65);
        highlightRingMat.opacity = Math.sin(highlightTimer * Math.PI) * 0.72;
        var hs = 1.0 + (1.0 - highlightTimer) * 0.35;
        highlightRing.scale.set(hs, 1, hs);
      }
    }

    return {
      group: root,
      districts: districts,
      ecosystemState: ecosystemState,
      getTerrainHeight: getTerrainHeight,
      getMidHillHeight: getMidHillHeight,
      applyDistrictState: applyDistrictState,
      focusDistrictRing: focusDistrictRing,
      getDistrictWorldPosition: getDistrictWorldPosition,
      triggerVillagerTapBounce: triggerVillagerTapBounce,
      propagateVillageEcosystem: propagateVillageEcosystem,
      resetAllDistricts: resetAllDistricts,
      update: update
    };
  }

  global.VillageModule = {
    createVillageWorld: createVillageWorld
  };
})(window);
