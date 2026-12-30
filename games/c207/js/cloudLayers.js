/*
 * js/cloudLayers.js
 * 独立モジュール：体積レンダリング法の考え方に基づく多層半透明雲レイヤー生成
 * - 半透明の雲層を7層（必須条件：最低5層以上）重ね、層ごとに濃さ(opacity)・明るさ・散乱色を変化させる
 * - 斜め見下ろし視線に沿った開口（雲の覗き窓）を形成し、雲の重なりと光の透け越しに眼下の村を見せる
 */
(function (global) {
  'use strict';

  var LAYER_SPECS = [
    // 上層（太陽光を受ける明るく温かみのある高密度層）→ 下層（雲底の青みを帯びた陰影・薄層）
    { y: -0.65, zCenter: -8.2,  scale: 58.0, holeRx: 0.23, holeRy: 0.19, opacity: 0.88, topR: 255, topG: 248, topB: 234, shadeR: 226, shadeG: 214, shadeB: 205, seed: 2101 },
    { y: -1.18, zCenter: -9.8,  scale: 62.0, holeRx: 0.24, holeRy: 0.20, opacity: 0.79, topR: 250, topG: 242, topB: 230, shadeR: 210, shadeG: 206, shadeB: 214, seed: 2203 },
    { y: -1.72, zCenter: -11.4, scale: 66.0, holeRx: 0.25, holeRy: 0.21, opacity: 0.70, topR: 240, topG: 238, topB: 240, shadeR: 192, shadeG: 202, shadeB: 222, seed: 2309 },
    { y: -2.28, zCenter: -13.1, scale: 70.0, holeRx: 0.26, holeRy: 0.22, opacity: 0.60, topR: 226, topG: 233, topB: 245, shadeR: 174, shadeG: 192, shadeB: 220, seed: 2411 },
    { y: -2.86, zCenter: -14.8, scale: 75.0, holeRx: 0.27, holeRy: 0.23, opacity: 0.50, topR: 210, topG: 224, topB: 243, shadeR: 155, shadeG: 180, shadeB: 215, seed: 2503 },
    { y: -3.45, zCenter: -16.5, scale: 80.0, holeRx: 0.28, holeRy: 0.24, opacity: 0.40, topR: 192, topG: 212, topB: 239, shadeR: 136, shadeG: 166, shadeB: 208, seed: 2609 },
    { y: -4.05, zCenter: -18.2, scale: 86.0, holeRx: 0.29, holeRy: 0.25, opacity: 0.30, topR: 176, topG: 202, topB: 235, shadeR: 118, shadeG: 152, shadeB: 198, seed: 2707 }
  ];

  function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : (v | 0));
  }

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

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;

        var billow = fbm(u, v, 6, 4, spec.seed);
        var detail = fbm(u + 0.17, v + 0.31, 16, 3, spec.seed + 71);
        var density = billow * 0.72 + detail * 0.28;

        // 中心開口（覗き窓）：楕円距離＋もこもこ輪郭
        var dx = (u - 0.50) / spec.holeRx;
        var dy = (v - 0.50) / spec.holeRy;
        var normHole = Math.sqrt(dx * dx + dy * dy) + (billow - 0.5) * 0.42;

        var apertureMask = 1.0;
        if (normHole < 1.32) {
          var t = Math.max(0, Math.min(1, (normHole - 0.80) / 0.52));
          apertureMask = t * t * (3 - 2 * t);
        }

        // 外周フェード
        var ex = (u - 0.5) * 2.0;
        var ey = (v - 0.5) * 2.0;
        var edgeDist = Math.sqrt(ex * ex + ey * ey);
        var outerFade = 1.0 - Math.max(0, Math.min(1, (edgeDist - 0.66) / 0.32));

        var rawAlpha = Math.max(0, Math.min(1, (density - 0.22) * 1.82)) * apertureMask * outerFade;

        // 雲の縁の透過光（太陽光が雲の薄い縁を黄金〜乳白色に透かす効果）
        var rimGlow = 0;
        if (normHole >= 0.72 && normHole <= 1.55) {
          var rt = 1.0 - Math.abs(normHole - 1.12) / 0.43;
          rimGlow = Math.max(0, rt) * 0.50;
        }

        var lightMix = Math.min(1, density * 0.85 + rimGlow);
        var r = spec.shadeR + (spec.topR - spec.shadeR) * lightMix + rimGlow * 42;
        var g = spec.shadeG + (spec.topG - spec.shadeG) * lightMix + rimGlow * 32;
        var b = spec.shadeB + (spec.topB - spec.shadeB) * lightMix + rimGlow * 14;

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

    for (var y = 0; y < size; y++) {
      var v = y / size;
      for (var x = 0; x < size; x++) {
        var u = x / size;
        var idx = (y * size + x) * 4;
        var n = fbm(u, v, 8, 4, 2801);
        dM[idx] = clampByte(226 + n * 29);
        dM[idx + 1] = clampByte(231 + n * 23);
        dM[idx + 2] = clampByte(244 + n * 11);
        dM[idx + 3] = 255;

        dB[idx] = dB[idx + 1] = dB[idx + 2] = clampByte(95 + n * 145);
        dB[idx + 3] = 255;

        dR[idx] = dR[idx + 1] = dR[idx + 2] = clampByte(178 + (1 - n) * 62);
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

  function createVolumetricCloudStage(scene, materialRegistry) {
    var root = new THREE.Group();
    root.name = 'VolumetricCloudStage';
    var layers = [];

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
        roughness: 0.92,
        metalness: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(0x324B72),
        emissiveIntensity: 0.13 + (1 - i / LAYER_SPECS.length) * 0.13
      });

      if (materialRegistry) {
        materialRegistry.push({
          name: 'cloudLayerMat_' + i,
          maps: 'map (1024x1024), alphaMap (1024x1024), bumpMap (1024x1024)'
        });
      }

      var geo = new THREE.PlaneGeometry(spec.scale, spec.scale, 28, 28);
      geo.rotateX(-Math.PI / 2);
      var pos = geo.attributes.position;
      for (var p = 0; p < pos.count; p++) {
        var px = pos.getX(p);
        var pz = pos.getZ(p);
        var r2 = (px * px + pz * pz) / (spec.scale * spec.scale);
        var undulate = Math.sin(px * 0.25 + i) * 0.16 + Math.cos(pz * 0.25 - i) * 0.16;
        pos.setY(p, undulate - r2 * 0.75);
      }
      geo.computeVertexNormals();

      var mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, spec.y, spec.zCenter);
      mesh.renderOrder = -20 + (LAYER_SPECS.length - i);
      root.add(mesh);

      layers.push({
        index: i,
        spec: spec,
        mesh: mesh,
        material: mat,
        baseX: 0,
        baseZ: spec.zCenter,
        baseEmissive: mat.emissive.clone(),
        baseEmissiveIntensity: mat.emissiveIntensity
      });
    }

    // 窓口の机を支える立体雲の土台＋左右の雲柱フレーミング
    var puffTex = buildRimPuffTextures();
    var rimPuffMat = new THREE.MeshStandardMaterial({
      name: 'cloudRimPuffMat',
      map: puffTex.map,
      bumpMap: puffTex.bumpMap,
      bumpScale: 0.08,
      roughnessMap: puffTex.roughnessMap,
      roughness: 0.88,
      metalness: 0.0,
      emissive: new THREE.Color(0x5B7199),
      emissiveIntensity: 0.16
    });

    if (materialRegistry) {
      materialRegistry.push({
        name: 'cloudRimPuffMat',
        maps: 'map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024)'
      });
    }

    var puffGroup = new THREE.Group();
    var sphereGeo = new THREE.SphereGeometry(1, 28, 22);
    var puffLayout = [
      // 窓口机の雲の土台（視線を遮らず机の下縁をふかふかに支える）
      [-4.4, -0.58, 2.3, 1.85, 0.76, 1.55],
      [-2.3, -0.62, 2.5, 2.10, 0.80, 1.65],
      [0.0,  -0.64, 2.7, 2.40, 0.80, 1.75],
      [2.3,  -0.62, 2.5, 2.10, 0.80, 1.65],
      [4.4,  -0.58, 2.3, 1.85, 0.76, 1.55],
      // 左右の覗き窓縁取り雲（中央視界 x ∈ [-6.5, +6.5] を大きく開ける）
      [-6.8, -0.35, -0.8, 2.0, 0.95, 1.8],
      [6.8,  -0.35, -0.8, 2.0, 0.95, 1.8],
      [-9.2, -0.95, -5.8, 2.7, 1.15, 2.4],
      [9.2,  -0.95, -5.8, 2.7, 1.15, 2.4],
      [-12.2, -1.65, -12.5, 3.4, 1.35, 3.0],
      [12.2,  -1.65, -12.5, 3.4, 1.35, 3.0]
    ];

    var rimPuffs = [];
    puffLayout.forEach(function (cfg, idx) {
      var m = new THREE.Mesh(sphereGeo, rimPuffMat);
      m.position.set(cfg[0], cfg[1], cfg[2]);
      m.scale.set(cfg[3], cfg[4], cfg[5]);
      m.receiveShadow = true;
      m.castShadow = true;
      puffGroup.add(m);
      rimPuffs.push({ mesh: m, baseY: cfg[1], phase: idx * 0.7 });
    });
    root.add(puffGroup);

    // 雲の切れ間を貫く透過光柱（奇跡発動時）
    var shaftGeo = new THREE.CylinderGeometry(0.65, 2.8, 9.5, 28, 1, true);
    var shaftMat = new THREE.MeshBasicMaterial({
      color: 0xFFE28A,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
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
        L.mesh.position.x = L.baseX + Math.sin(elapsed * 0.25 + L.index * 0.85) * (0.42 + L.index * 0.10);
        L.mesh.position.z = L.baseZ + Math.cos(elapsed * 0.20 + L.index * 0.65) * (0.30 + L.index * 0.07);

        if (transmissionTimer > 0) {
          var wave = Math.max(0, Math.sin((1 - transmissionTimer) * Math.PI * 1.4 - (L.index * 0.13)));
          L.material.emissive.copy(L.baseEmissive).lerp(transmissionColor, wave * 0.78);
          L.material.emissiveIntensity = L.baseEmissiveIntensity + wave * 0.68;
        } else {
          L.material.emissive.copy(L.baseEmissive);
          L.material.emissiveIntensity = L.baseEmissiveIntensity;
        }
      }

      for (var j = 0; j < rimPuffs.length; j++) {
        var rp = rimPuffs[j];
        rp.mesh.position.y = rp.baseY + Math.sin(elapsed * 0.9 + rp.phase) * 0.035;
      }

      if (transmissionTimer > 0) {
        transmissionTimer = Math.max(0, transmissionTimer - dt * 0.70);
        shaftMat.opacity = Math.sin(transmissionTimer * Math.PI) * 0.35;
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
