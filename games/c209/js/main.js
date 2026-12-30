/**
 * js/main.js
 * Three.js (r128) 真の3Dシーン統合・プロシージャルIBL環境マップ・斜め3/4太陽光＆2048pxシャドウ・
 * タップ＆ドラッグ入力・動的透視投影カメラ・メイン描画ループ
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  /**
   * PMREMGenerator によるプロシージャル IBL 環境キューブマップ生成
   * Three.js r128 の RGBEEncoding レンダーターゲットでの指数加算オーバーフローを防ぐため、
   * envScene 内はすべて不透明 (transparent: false) の標準 MeshBasicMaterial で構成する。
   */
  function buildProceduralEnvironmentMap(renderer) {
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileCubemapShader();

    const envScene = new THREE.Scene();

    // 半径60の内向き天球（天頂 #1652a8 → 水平線 #d8eef6 → 地面照り返し #2d5424）
    const domeGeom = new THREE.SphereGeometry(60, 48, 32);
    const pos = domeGeom.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const cZenith = new THREE.Color(0x1652a8);
    const cMidSky = new THREE.Color(0x4c9fe2);
    const cHorizon = new THREE.Color(0xd8eef6);
    const cGround = new THREE.Color(0x2d5424);
    const cSunWarm = new THREE.Color(0xfff2d2);
    const sunDir = new THREE.Vector3(18.0, 21.0, 7.5).normalize();
    const vDir = new THREE.Vector3();
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      vDir.fromBufferAttribute(pos, i).normalize();
      if (vDir.y >= 0.0) {
        const h = Math.pow(vDir.y, 0.55);
        if (h < 0.42) {
          tmpCol.copy(cHorizon).lerp(cMidSky, h / 0.42);
        } else {
          tmpCol.copy(cMidSky).lerp(cZenith, (h - 0.42) / 0.58);
        }
      } else {
        const g = Math.min(1.0, Math.pow(-vDir.y, 0.48) * 1.25);
        tmpCol.copy(cHorizon).lerp(cGround, g);
      }
      const sunDot = Math.max(0.0, vDir.dot(sunDir));
      tmpCol.lerp(cSunWarm, Math.pow(sunDot, 8.0) * 0.42);
      cols[i * 3] = tmpCol.r;
      cols[i * 3 + 1] = tmpCol.g;
      cols[i * 3 + 2] = tmpCol.b;
    }
    domeGeom.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const domeMat = new THREE.MeshBasicMaterial({
      side: THREE.BackSide,
      vertexColors: true
    });
    const domeMesh = new THREE.Mesh(domeGeom, domeMat);
    envScene.add(domeMesh);

    // 太陽方向 (18, 21, 7.5) の高輝度太陽ディスク（不透明 MeshBasicMaterial）
    const sunDiscGeom = new THREE.CircleGeometry(5.6, 28);
    const sunDiscMat = new THREE.MeshBasicMaterial({
      color: 0xfff4d8,
      side: THREE.DoubleSide
    });
    const sunDisc = new THREE.Mesh(sunDiscGeom, sunDiscMat);
    sunDisc.position.set(18.0, 21.0, 7.5);
    sunDisc.lookAt(0, 0, 0);
    envScene.add(sunDisc);

    // 水平線付近の明るい雲バウンス面3枚（金属・水面・ガラスに自然なハイライト帯を映す）
    const bounceGeom = new THREE.PlaneGeometry(24, 9);
    const bounceMat = new THREE.MeshBasicMaterial({
      color: 0xf3f7fb,
      side: THREE.DoubleSide
    });
    const bounceAngles = [0.35, 2.45, 4.45];
    const bounceMeshes = [];
    for (let i = 0; i < 3; i++) {
      const a = bounceAngles[i];
      const bm = new THREE.Mesh(bounceGeom, bounceMat);
      bm.position.set(Math.cos(a) * 44.0, 10.5 + i * 2.0, Math.sin(a) * 44.0);
      bm.lookAt(0, 6.0, 0);
      envScene.add(bm);
      bounceMeshes.push(bm);
    }

    const envRT = pmremGenerator.fromScene(envScene, 0.02);

    domeGeom.dispose();
    domeMat.dispose();
    sunDiscGeom.dispose();
    sunDiscMat.dispose();
    bounceGeom.dispose();
    bounceMat.dispose();
    pmremGenerator.dispose();

    return envRT.texture;
  }

  function initGame() {
    const canvas = document.getElementById('webgl-canvas');
    const guideLayer = document.getElementById('touch-guide-layer');
    const pointerFeedbackLayer = document.getElementById('pointer-feedback-layer');
    const btnAudio = document.getElementById('btn-audio-toggle');
    const iconSoundOn = document.getElementById('icon-sound-on');
    const iconSoundOff = document.getElementById('icon-sound-off');
    const btnReplay = document.getElementById('btn-replay');

    if (!canvas || typeof THREE === 'undefined') return;

    // 1. WebGLRenderer & ACESFilmic トーンマッピング・高精細ソフトシャドウ設定
    const renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;

    // 2. シーン・プロシージャルIBL環境マップ・同期フォグ・透視投影カメラ
    const scene = new THREE.Scene();
    scene.environment = buildProceduralEnvironmentMap(renderer);
    scene.fog = new THREE.FogExp2(0xcbe8f2, 0.0046);

    const camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.3,
      520.0
    );
    camera.position.set(1.6, 3.1, 9.8);
    scene.add(camera);

    // 3. 光源構成（キー対フィル比 約3.7:1 の斜め3/4太陽光 ＋ 抑制された半球フィル光 ＋ 逆光リムライト）
    const hemiLight = new THREE.HemisphereLight(0xb8dcff, 0x1d3318, 0.42);
    scene.add(hemiLight);

    const sunOffset = new THREE.Vector3(18.0, 21.0, 7.5);
    const sunDirWorld = sunOffset.clone().normalize();

    const sunLight = new THREE.DirectionalLight(0xfff1d0, 1.55);
    sunLight.position.copy(sunOffset);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 4.0;
    sunLight.shadow.camera.far = 56.0;
    let currentDShadow = 10.5;
    sunLight.shadow.camera.left = -currentDShadow;
    sunLight.shadow.camera.right = currentDShadow;
    sunLight.shadow.camera.top = currentDShadow;
    sunLight.shadow.camera.bottom = -currentDShadow;
    sunLight.shadow.bias = -0.00025;
    sunLight.shadow.normalBias = 0.018;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // 輪郭分離用の左奥逆光リムライト
    const rimLight = new THREE.DirectionalLight(0x8ec8ff, 0.32);
    rimLight.position.set(-14.0, 12.0, -16.0);
    rimLight.castShadow = false;
    scene.add(rimLight);
    scene.add(rimLight.target);

    const jetGlowLight = new THREE.PointLight(0xff8c2a, 0.0, 11.0, 2.0);
    scene.add(jetGlowLight);

    // 4. プロシージャルテクスチャ・マテリアル・状態エンジン・3Dワールド・ソフトパーティクル初期化
    const textures = HamsterJet.Textures.createAllProceduralTextures();
    const materials = HamsterJet.Models.createMaterials(textures);
    const stateEngine = new HamsterJet.StateEngine.GameStateEngine();
    const sound = new HamsterJet.SoundEngine();

    const hamsterRig = HamsterJet.Models.buildHamsterRig(materials);
    scene.add(hamsterRig.root);
    scene.add(hamsterRig.contactShadow);

    const worldRefs = HamsterJet.Models.buildWorld(scene, materials, stateEngine);
    camera.add(worldRefs.cloudTotemGroup);

    const softParticles = new HamsterJet.SoftParticleSplat.SoftParticleSplatSystem({
      renderer: renderer,
      maxParticles: 480
    });
    scene.add(softParticles.points);
    softParticles.setViewport(window.innerWidth, window.innerHeight, dpr, camera);

    function updateTotemAnchor() {
      const aspect = window.innerWidth / Math.max(1, window.innerHeight);
      const xEdge = -Math.min(2.35, aspect * 1.52);
      worldRefs.cloudTotemGroup.position.set(xEdge, -1.35, -4.6);
    }
    updateTotemAnchor();

    // 5. タップ＆ドラッグ入力管理（マルチタッチ同時押し＆1本指スライド完全維持）
    const activePointers = new Map();

    function syncTouchDots() {
      pointerFeedbackLayer.innerHTML = '';
      activePointers.forEach(function (pt) {
        const dot = document.createElement('div');
        dot.className = 'touch-dot';
        dot.style.left = pt.clientX + 'px';
        dot.style.top = pt.clientY + 'px';
        pointerFeedbackLayer.appendChild(dot);
      });
    }

    function computeInputAggregate() {
      const pts = Array.from(activePointers.values());
      if (pts.length === 0) {
        return { active: false, normX: 0.5, normY: 0.5, dual: false };
      }
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      if (pts.length >= 2) {
        let hasLeft = false;
        let hasRight = false;
        let sumX = 0;
        let sumY = 0;
        pts.forEach(function (p) {
          const nx = p.clientX / w;
          if (nx < 0.5) hasLeft = true;
          else hasRight = true;
          sumX += nx;
          sumY += p.clientY / h;
        });
        return {
          active: true,
          normX: sumX / pts.length,
          normY: sumY / pts.length,
          dual: hasLeft && hasRight
        };
      }
      return {
        active: true,
        normX: pts[0].clientX / w,
        normY: pts[0].clientY / h,
        dual: false
      };
    }

    canvas.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      sound.unlock();
      if (guideLayer) guideLayer.classList.remove('guide-visible');

      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch (e) { /* sandbox safe */ }

      activePointers.set(ev.pointerId, { clientX: ev.clientX, clientY: ev.clientY });
      syncTouchDots();
      const agg = computeInputAggregate();
      stateEngine.applyPointerDown(agg.normX, agg.normY, agg.dual);
    }, { passive: false });

    canvas.addEventListener('pointermove', function (ev) {
      if (!activePointers.has(ev.pointerId)) return;
      ev.preventDefault();
      activePointers.set(ev.pointerId, { clientX: ev.clientX, clientY: ev.clientY });
      syncTouchDots();
      const agg = computeInputAggregate();
      stateEngine.applyPointerMove(agg.normX, agg.normY, agg.dual);
    }, { passive: false });

    function handlePointerEnd(ev) {
      if (!activePointers.has(ev.pointerId)) return;
      activePointers.delete(ev.pointerId);
      syncTouchDots();
      const agg = computeInputAggregate();
      stateEngine.applyPointerUp(agg.active, agg.normX, agg.normY, agg.dual);
    }

    canvas.addEventListener('pointerup', handlePointerEnd);
    canvas.addEventListener('pointercancel', handlePointerEnd);

    btnAudio.addEventListener('click', function (ev) {
      ev.stopPropagation();
      const muted = sound.toggleMute();
      iconSoundOn.classList.toggle('hidden', muted);
      iconSoundOff.classList.toggle('hidden', !muted);
    });

    function resetTrial() {
      activePointers.clear();
      syncTouchDots();
      stateEngine.reset();
      btnReplay.classList.add('hidden');
      if (guideLayer) guideLayer.classList.add('guide-visible');
      worldRefs.shrineCrown.visible = true;
      worldRefs.victoryOrbitGroup.visible = false;
    }

    btnReplay.addEventListener('click', function (ev) {
      ev.stopPropagation();
      sound.unlock();
      resetTrial();
    });

    window.addEventListener('resize', function () {
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      softParticles.setViewport(w, h, dpr, camera);
      updateTotemAnchor();
    });

    // 6. 高度連動の空・フォグ・太陽光・半球光パレット
    const cStage1Top = new THREE.Color(0x104596);
    const cStage1Mid = new THREE.Color(0x3d95e0);
    const cStage1Bot = new THREE.Color(0xcbe8f2);
    const cStage1Haze = new THREE.Color(0x88b4c4);

    const cStage2Top = new THREE.Color(0x0c3682);
    const cStage2Mid = new THREE.Color(0x2a72c4);
    const cStage2Bot = new THREE.Color(0xd8e8f6);
    const cStage2Haze = new THREE.Color(0x9ab4d0);

    const cStage3Top = new THREE.Color(0x050818);
    const cStage3Mid = new THREE.Color(0x142354);
    const cStage3Bot = new THREE.Color(0x3c3168);
    const cStage3Haze = new THREE.Color(0x181632);

    const cSun1 = new THREE.Color(0xfff1d0);
    const cSun2 = new THREE.Color(0xfff7e6);
    const cSun3 = new THREE.Color(0xd8e6ff);

    const cHemiSky1 = new THREE.Color(0xb8dcff);
    const cHemiGnd1 = new THREE.Color(0x1d3318);
    const cHemiSky2 = new THREE.Color(0xc8e4ff);
    const cHemiGnd2 = new THREE.Color(0x465c7e);
    const cHemiSky3 = new THREE.Color(0x24346e);
    const cHemiGnd3 = new THREE.Color(0x090d1f);

    const workTop = new THREE.Color();
    const workMid = new THREE.Color();
    const workBot = new THREE.Color();
    const workHaze = new THREE.Color();

    const camCurrentPos = new THREE.Vector3(1.8, 3.2, 9.8);
    const camCurrentLook = new THREE.Vector3(0.0, 1.8, 0.0);
    const camTargetPos = new THREE.Vector3();
    const camTargetLook = new THREE.Vector3();

    const leftNozzleWorld = new THREE.Vector3();
    const rightNozzleWorld = new THREE.Vector3();
    const jetDirWorld = new THREE.Vector3();
    const tempQuat = new THREE.Quaternion();
    const upAxis = new THREE.Vector3(0, 1, 0);
    const surfaceNormal = new THREE.Vector3(0, 1, 0);
    const dummyMatrixObj = new THREE.Object3D();

    let lastTime = performance.now();

    function animate(now) {
      requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
      lastTime = now;

      const currentStateId = stateEngine.step(dt);
      const events = stateEngine.consumeEvents();

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (ev.type === 'JET_PUFF') {
          sound.playTapPuff(ev.side, ev.fuelEmpty);
        } else if (ev.type === 'LOCKED_TAP_FEEDBACK') {
          sound.playTapPuff(0, true);
        } else if (ev.type === 'FUEL_COLLECTED') {
          sound.playFuelCollect(ev.chainCount);
          softParticles.emitRadialBurst(new THREE.Vector3(ev.x, ev.y, ev.z), 20, 'fuel');
        } else if (ev.type === 'CLOUD_PIERCED') {
          sound.playCloudPierce(ev.layerIndex);
          softParticles.emitRadialBurst(new THREE.Vector3(ev.x, ev.y, ev.z), 28, 'cloud');
        } else if (ev.type === 'ENTER_SPINOUT_TUMBLE') {
          sound.playSpinoutWhistle();
          btnReplay.classList.remove('hidden');
        } else if (ev.type === 'CUSHION_BOUNCE') {
          sound.playCushionBoing();
          softParticles.emitRadialBurst(new THREE.Vector3(stateEngine.x, stateEngine.y - 0.5, stateEngine.z), 18, 'cloud');
        } else if (ev.type === 'ENTER_STARLIGHT_CROWN') {
          sound.playStarCrownFanfare();
          worldRefs.shrineCrown.visible = false;
          worldRefs.victoryOrbitGroup.visible = true;
          btnReplay.classList.remove('hidden');
          softParticles.emitRadialBurst(new THREE.Vector3(stateEngine.x, stateEngine.y + 0.8, stateEngine.z), 36, 'fuel');
        } else if (ev.type === 'CELEBRATION_HOP') {
          sound.playCushionBoing();
          softParticles.emitRadialBurst(new THREE.Vector3(stateEngine.x, stateEngine.y, stateEngine.z), 14, 'fuel');
        } else if (ev.type === 'ENTER_FUEL_DEPLETED_GLIDE') {
          sound.playTapPuff(0, true);
          btnReplay.classList.remove('hidden');
        }
      }

      sound.updateJetHum(stateEngine.leftThrust + stateEngine.rightThrust, stateEngine.boostTimer > 0);

      // 7. 主役ハムスター＆バックパック3Dメッシュの姿勢・膨張・液面メニスカス更新
      hamsterRig.root.position.set(stateEngine.x, stateEngine.y, stateEngine.z);
      hamsterRig.bodyTiltPivot.rotation.z = -stateEngine.tiltAngle;
      hamsterRig.bodyTiltPivot.rotation.y = -stateEngine.yawAngle;
      const pitchTarget = Math.max(-0.28, Math.min(0.32, stateEngine.vy * 0.022));
      hamsterRig.bodyTiltPivot.rotation.x = lerp(hamsterRig.bodyTiltPivot.rotation.x, pitchTarget, dt * 6.0);

      const cheekS = 1.0 + stateEngine.cheekPuffFactor * 0.62;
      hamsterRig.leftCheek.scale.set(cheekS, cheekS * 0.96, cheekS);
      hamsterRig.rightCheek.scale.set(cheekS, cheekS * 0.96, cheekS);

      const flapFreq = stateEngine.dizzyStarsVisible ? 18.0 : 8.5;
      const flapAmp = (stateEngine.leftThrust + stateEngine.rightThrust) * 0.16 + stateEngine.cheekPuffFactor * 0.25;
      hamsterRig.leftArm.rotation.x = Math.sin(stateEngine.time * flapFreq) * flapAmp;
      hamsterRig.rightArm.rotation.x = -Math.sin(stateEngine.time * flapFreq) * flapAmp;
      hamsterRig.leftFoot.rotation.x = -Math.sin(stateEngine.time * flapFreq * 0.8) * (0.12 + flapAmp * 0.6);
      hamsterRig.rightFoot.rotation.x = Math.sin(stateEngine.time * flapFreq * 0.8) * (0.12 + flapAmp * 0.6);

      const pop = Math.sin(stateEngine.tankPulsePop * Math.PI) * 0.20;
      const ts = stateEngine.tankVisualScale + pop;
      hamsterRig.tankRoot.scale.set(ts, 0.72 + ts * 0.36, ts);

      const fillRatio = Math.max(0.0, Math.min(1.0, stateEngine.fuelLevel / HamsterJet.StateEngine.CONSTANTS.MAX_FUEL_CAPACITY));
      const hasFuelVisible = fillRatio > 0.012;
      const clampedFill = Math.max(0.02, fillRatio);
      hamsterRig.liquidMesh.visible = hasFuelVisible;
      hamsterRig.liquidMesh.scale.y = clampedFill;
      if (hamsterRig.meniscusMesh) {
        hamsterRig.meniscusMesh.visible = hasFuelVisible;
        hamsterRig.meniscusMesh.position.y = -0.25 + 0.50 * clampedFill;
      }
      materials.mat_fuel_liquid.emissiveIntensity = 0.38 + fillRatio * 0.55 + (stateEngine.boostTimer > 0 ? 0.35 : 0.0);

      hamsterRig.leftJet.coreMat.emissiveIntensity = 0.15 + stateEngine.leftThrust * 1.45;
      hamsterRig.rightJet.coreMat.emissiveIntensity = 0.15 + stateEngine.rightThrust * 1.45;

      hamsterRig.dizzyStarsGroup.visible = stateEngine.dizzyStarsVisible;
      if (stateEngine.dizzyStarsVisible) {
        hamsterRig.dizzyStarsGroup.rotation.y += dt * 5.2;
      }
      hamsterRig.parachuteGroup.visible = stateEngine.parachuteDeployed;
      hamsterRig.equippedCrown.visible = stateEngine.crownEquipped;

      // ハムスター動的乗算接地影（発進台上面 y=0.362・地形法線・積層雲クッション・頂上テラスへ精密追従）
      const terrainH = worldRefs.getTerrainHeight(stateEngine.x, stateEngine.z);
      let nearestSurfaceY;
      surfaceNormal.set(0, 1, 0);

      if (currentStateId === HamsterJet.StateEngine.STATES.STARLIGHT_CROWN) {
        nearestSurfaceY = 130.455;
      } else if (stateEngine.stackedCloudCount > 0 && stateEngine.y >= stateEngine.safetyCushionY - 0.5) {
        nearestSurfaceY = stateEngine.safetyCushionY - 0.12;
      } else if (Math.hypot(stateEngine.x, stateEngine.z) < 3.25 && stateEngine.y < 4.5) {
        nearestSurfaceY = 0.362;
      } else {
        nearestSurfaceY = terrainH + 0.015;
        worldRefs.getTerrainNormal(stateEngine.x, stateEngine.z, surfaceNormal);
      }

      const hFoot = Math.max(0.0, stateEngine.y - 0.58 - nearestSurfaceY);
      const aoFade = Math.max(0.0, 1.0 - hFoot / 8.5);
      hamsterRig.contactShadow.visible = aoFade > 0.015;
      hamsterRig.contactShadow.position.set(stateEngine.x, nearestSurfaceY, stateEngine.z);
      hamsterRig.contactShadow.quaternion.setFromUnitVectors(upAxis, surfaceNormal);
      const aoScale = 1.0 + hFoot * 0.22;
      hamsterRig.contactShadow.scale.set(aoScale, 1.0, aoScale);
      hamsterRig.contactShadow.material.opacity = 0.86 * Math.pow(aoFade, 1.7);

      // 8. ソフトパーティクル・スプラット法による炎と立体陰影煙の放出・更新
      hamsterRig.root.updateMatrixWorld(true);
      hamsterRig.leftJet.anchor.getWorldPosition(leftNozzleWorld);
      hamsterRig.rightJet.anchor.getWorldPosition(rightNozzleWorld);

      hamsterRig.bodyTiltPivot.getWorldQuaternion(tempQuat);
      jetDirWorld.set(0, -1, -0.08).applyQuaternion(tempQuat).normalize();

      softParticles.emitJetPlume(
        dt,
        leftNozzleWorld,
        rightNozzleWorld,
        jetDirWorld,
        stateEngine.leftThrust,
        stateEngine.rightThrust,
        {
          stageIndex: stateEngine.stage,
          boostActive: stateEngine.boostTimer > 0,
          isSpinout: currentStateId === HamsterJet.StateEngine.STATES.SPINOUT_TUMBLE && !stateEngine.settledOnSurface,
          fuelEmpty: stateEngine.fuelLevel <= 0.001,
          hamsterVel: { x: stateEngine.vx, y: stateEngine.vy, z: stateEngine.vz }
        }
      );

      softParticles.update(dt, {
        groundY: terrainH + 0.02,
        cloudFloorY: stateEngine.stackedCloudCount > 0 ? stateEngine.safetyCushionY : -999.0
      });

      const totalT = stateEngine.leftThrust + stateEngine.rightThrust;
      jetGlowLight.position.set(stateEngine.x, stateEngine.y - 0.55, stateEngine.z - 0.35);
      jetGlowLight.intensity = totalT * 0.95 + (stateEngine.boostTimer > 0 ? 0.65 : 0.0);

      // 9. ワールド各段階の動的3Dオブジェクト更新
      textures.water.map.offset.x += dt * 0.038;
      textures.water.map.offset.y += dt * 0.026;
      textures.water.bumpMap.offset.x -= dt * 0.032;
      worldRefs.windmillRotor.rotation.z -= dt * 0.58;

      // 吹き流し風見（ウィンドソック）の自然な風揺れ
      if (worldRefs.windsock) {
        const ws = worldRefs.windsock;
        ws.swivelPivot.rotation.y = -0.32 + Math.sin(stateEngine.time * 0.85) * 0.16;
        for (let k = 0; k < ws.sockSegments.length; k++) {
          ws.sockSegments[k].rotation.z = -0.11 - k * 0.05 + Math.sin(stateEngine.time * 3.4 - k * 0.85) * (0.055 + k * 0.032);
          ws.sockSegments[k].rotation.y = Math.cos(stateEngine.time * 2.6 - k * 0.9) * (0.045 + k * 0.028);
        }
      }

      // 頂上展望台の燕尾タペストリー旗の風揺れ
      if (worldRefs.summitBanners) {
        for (let i = 0; i < worldRefs.summitBanners.length; i++) {
          const sb = worldRefs.summitBanners[i];
          sb.mesh.rotation.x = 0.06 + Math.sin(stateEngine.time * 2.2 + sb.phase) * 0.075;
          sb.mesh.rotation.z = Math.cos(stateEngine.time * 1.7 + sb.phase) * 0.042;
        }
      }

      for (let i = 0; i < worldRefs.fluffSeeds.length; i++) {
        const fs = worldRefs.fluffSeeds[i];
        const fy = ((fs.y + stateEngine.time * fs.spd * 0.55) % 35.0) + 1.0;
        const fx = fs.x + Math.sin(stateEngine.time * 0.8 + fs.phase) * 1.8;
        const fz = fs.z + Math.cos(stateEngine.time * 0.7 + fs.phase) * 1.2;
        dummyMatrixObj.position.set(fx, fy, fz);
        dummyMatrixObj.rotation.set(0, stateEngine.time + i, 0);
        dummyMatrixObj.scale.setScalar(0.85 + Math.sin(stateEngine.time * 2 + i) * 0.2);
        dummyMatrixObj.updateMatrix();
        worldRefs.fluffInst.setMatrixAt(i, dummyMatrixObj.matrix);
      }
      worldRefs.fluffInst.instanceMatrix.needsUpdate = true;

      for (let b = 0; b < worldRefs.birds.length; b++) {
        const bd = worldRefs.birds[b];
        const ba = stateEngine.time * bd.speed + bd.phase;
        const bx = Math.cos(ba) * bd.radius;
        const bz = Math.sin(ba) * bd.radius - 5.0;
        const by = bd.baseY + Math.sin(ba * 2.0) * 0.75;
        bd.group.position.set(bx, by, bz);
        bd.group.rotation.y = -ba + Math.PI;
        const wingAng = Math.sin(stateEngine.time * 11.0 + bd.phase) * 0.52;
        bd.lw.rotation.z = wingAng;
        bd.rw.rotation.z = -wingAng;
      }

      for (let i = 0; i < stateEngine.fuelCapsules.length; i++) {
        const cap = stateEngine.fuelCapsules[i];
        const fm = worldRefs.fuelMeshes[i];
        if (cap.status === 'COLLECTED') {
          fm.group.visible = false;
          continue;
        }
        fm.group.visible = true;
        fm.group.position.set(cap.x, cap.y, cap.z);
        fm.group.rotation.y = stateEngine.time * 1.8 + i;
        fm.halo.rotation.x = Math.sin(stateEngine.time * 2.4 + i) * 0.65;
        fm.halo.rotation.y = stateEngine.time * 2.2;
      }

      for (let i = 0; i < stateEngine.cloudLayers.length; i++) {
        const cl = stateEngine.cloudLayers[i];
        const vis = worldRefs.cloudLayerVisuals[i];

        if (cl.status === 'PIERCED') {
          const open = cl.openProgress;
          for (let p = 0; p < vis.puffs.length; p++) {
            const pf = vis.puffs[p];
            pf.mesh.position.x = pf.origX + pf.dirX * open * 4.4;
            pf.mesh.position.z = pf.origZ + pf.dirZ * open * 2.6;
          }
        } else {
          for (let p = 0; p < vis.puffs.length; p++) {
            const pf = vis.puffs[p];
            pf.mesh.position.x = pf.origX;
            pf.mesh.position.z = pf.origZ;
          }
        }

        const isStacked = cl.cushionState !== 'HIDDEN';
        vis.cushionGroup.visible = isStacked;
        if (isStacked) {
          vis.cushionGroup.position.y = cl.stackedY;
          const squash = 1.0 - cl.bounceCompression * 0.36;
          const stretch = 1.0 + cl.bounceCompression * 0.18;
          vis.cushionGroup.scale.set(stretch, squash, stretch);
        }

        worldRefs.miniCloudItems[i].visible = i < stateEngine.stackedCloudCount;
        if (i < stateEngine.stackedCloudCount) {
          worldRefs.miniCloudItems[i].rotation.y = Math.sin(stateEngine.time * 1.6 + i * 0.6) * 0.18;
        }
      }

      for (let i = 0; i < worldRefs.starMeta.length; i++) {
        const sm = worldRefs.starMeta[i];
        dummyMatrixObj.position.set(sm.x, sm.y, sm.z);
        dummyMatrixObj.rotation.set(0, stateEngine.time * sm.spd + i, Math.sin(stateEngine.time + i) * 0.15);
        const twinkle = sm.s * (0.88 + 0.16 * Math.sin(stateEngine.time * 3.2 + i * 1.7));
        dummyMatrixObj.scale.setScalar(twinkle);
        dummyMatrixObj.updateMatrix();
        worldRefs.starInst.setMatrixAt(i, dummyMatrixObj.matrix);
      }
      worldRefs.starInst.instanceMatrix.needsUpdate = true;

      for (let s = 0; s < worldRefs.shootingStars.length; s++) {
        const ss = worldRefs.shootingStars[s];
        const cycle = (stateEngine.time * 0.42 + ss.phase) % 4.0;
        if (cycle < 1.3) {
          ss.mesh.visible = true;
          const u = cycle / 1.3;
          ss.mesh.position.set(-24.0 + u * 48.0, 128.0 - u * 22.0 + s * 6.0, -18.0 - s * 4.0);
          ss.mesh.rotation.z = -0.45;
        } else {
          ss.mesh.visible = false;
        }
      }

      if (worldRefs.shrineCrown.visible) {
        worldRefs.shrineCrown.rotation.y += dt * 1.4;
        worldRefs.shrineCrown.position.y = 1.65 + Math.sin(stateEngine.time * 2.5) * 0.14;
      }
      if (worldRefs.victoryOrbitGroup.visible) {
        worldRefs.victoryOrbitGroup.rotation.y += dt * 1.6;
      }

      // 10. 高度段階に応じた空地平線色・フォグ・太陽光・半球光の完全同期補間
      const alt = stateEngine.y;
      let starBlend = 0.0;
      if (alt < 38.0) {
        const t = Math.max(0.0, alt / 38.0);
        workTop.copy(cStage1Top).lerp(cStage2Top, t);
        workMid.copy(cStage1Mid).lerp(cStage2Mid, t);
        workBot.copy(cStage1Bot).lerp(cStage2Bot, t);
        workHaze.copy(cStage1Haze).lerp(cStage2Haze, t);
        scene.fog.density = lerp(0.0046, 0.0034, t);

        sunLight.color.copy(cSun1).lerp(cSun2, t);
        sunLight.intensity = lerp(1.55, 1.65, t);
        hemiLight.color.copy(cHemiSky1).lerp(cHemiSky2, t);
        hemiLight.groundColor.copy(cHemiGnd1).lerp(cHemiGnd2, t);
        hemiLight.intensity = lerp(0.42, 0.46, t);
      } else if (alt < 88.0) {
        const t = (alt - 38.0) / 50.0;
        workTop.copy(cStage2Top).lerp(cStage3Top, t * 0.72);
        workMid.copy(cStage2Mid).lerp(cStage3Mid, t * 0.72);
        workBot.copy(cStage2Bot).lerp(cStage3Bot, t * 0.72);
        workHaze.copy(cStage2Haze).lerp(cStage3Haze, t * 0.72);
        scene.fog.density = lerp(0.0034, 0.0022, t);
        starBlend = t * 0.55;

        sunLight.color.copy(cSun2).lerp(cSun3, t * 0.70);
        sunLight.intensity = lerp(1.65, 1.24, t);
        hemiLight.color.copy(cHemiSky2).lerp(cHemiSky3, t * 0.70);
        hemiLight.groundColor.copy(cHemiGnd2).lerp(cHemiGnd3, t * 0.70);
        hemiLight.intensity = lerp(0.46, 0.36, t);
      } else {
        const t = Math.min(1.0, (alt - 88.0) / 36.0);
        const k = 0.72 + t * 0.28;
        workTop.copy(cStage2Top).lerp(cStage3Top, k);
        workMid.copy(cStage2Mid).lerp(cStage3Mid, k);
        workBot.copy(cStage2Bot).lerp(cStage3Bot, k);
        workHaze.copy(cStage2Haze).lerp(cStage3Haze, k);
        scene.fog.density = lerp(0.0022, 0.0018, t);
        starBlend = 0.55 + t * 0.45;

        const lk = 0.70 + t * 0.30;
        sunLight.color.copy(cSun2).lerp(cSun3, lk);
        sunLight.intensity = lerp(1.24, 1.12, t);
        hemiLight.color.copy(cHemiSky2).lerp(cHemiSky3, lk);
        hemiLight.groundColor.copy(cHemiGnd2).lerp(cHemiGnd3, lk);
        hemiLight.intensity = lerp(0.36, 0.32, t);
      }

      const skyUniforms = materials.mat_sky_dome.uniforms;
      skyUniforms.uTopColor.value.copy(workTop);
      skyUniforms.uMidColor.value.copy(workMid);
      skyUniforms.uBotColor.value.copy(workBot);
      skyUniforms.uLowerHazeColor.value.copy(workHaze);
      skyUniforms.uSunDir.value.copy(sunDirWorld);
      skyUniforms.uStarBlend.value = starBlend;
      skyUniforms.uTime.value = stateEngine.time;
      // フォグ色は毎フレーム必ずスカイドーム地平線色 (uBotColor) と完全同期
      scene.fog.color.copy(skyUniforms.uBotColor.value);

      // 斜め3/4太陽光シャドウ追従＆動的シャドウ範囲補間（地上付近 10.5m で足裏密着、高速時最大 14.5m）
      const speedRatio = Math.min(1.0, Math.abs(stateEngine.vy) / 14.0);
      const altTightFactor = Math.min(1.0, Math.max(0.0, (alt - 2.0) / 18.0));
      const targetDShadow = lerp(10.5, 14.5, Math.max(speedRatio * 0.85, altTightFactor * 0.45));
      if (Math.abs(targetDShadow - currentDShadow) > 0.04) {
        currentDShadow = lerp(currentDShadow, targetDShadow, Math.min(1.0, dt * 4.0));
        sunLight.shadow.camera.left = -currentDShadow;
        sunLight.shadow.camera.right = currentDShadow;
        sunLight.shadow.camera.top = currentDShadow;
        sunLight.shadow.camera.bottom = -currentDShadow;
        sunLight.shadow.camera.updateProjectionMatrix();
      }

      sunLight.position.set(
        stateEngine.x + sunOffset.x,
        stateEngine.y + sunOffset.y,
        stateEngine.z + sunOffset.z
      );
      sunLight.target.position.set(stateEngine.x, stateEngine.y, stateEngine.z);
      sunLight.target.updateMatrixWorld();

      rimLight.position.set(stateEngine.x - 14.0, stateEngine.y + 12.0, stateEngine.z - 16.0);
      rimLight.target.position.set(stateEngine.x, stateEngine.y, stateEngine.z);
      rimLight.target.updateMatrixWorld();

      // 11. 操作に応じて遠近・視差・仰俯角が動的に変化する真の3D透視投影カメラ制御
      const bankAzimuth =
        currentStateId === HamsterJet.StateEngine.STATES.GROUND_READY
          ? Math.sin(stateEngine.time * 0.45) * 0.22 + 0.16
          : currentStateId === HamsterJet.StateEngine.STATES.STARLIGHT_CROWN
            ? Math.sin(stateEngine.time * 0.65) * 0.42
            : -stateEngine.tiltAngle * 0.34 + (stateEngine.normX - 0.5) * 0.22;

      const camDist = 9.6 + speedRatio * 3.8 + (stateEngine.boostTimer > 0 ? 1.4 : 0.0);
      const verticalOffset =
        currentStateId === HamsterJet.StateEngine.STATES.SPINOUT_TUMBLE ||
        currentStateId === HamsterJet.StateEngine.STATES.FUEL_DEPLETED_GLIDE
          ? 3.8
          : (1.75 - Math.max(-1.8, Math.min(2.2, stateEngine.vy * 0.14)));

      camTargetPos.set(
        stateEngine.x + Math.sin(bankAzimuth) * camDist * 0.68,
        Math.max(1.65, stateEngine.y + verticalOffset),
        stateEngine.z + Math.cos(bankAzimuth) * camDist
      );

      const lookAheadY =
        currentStateId === HamsterJet.StateEngine.STATES.SPINOUT_TUMBLE ||
        currentStateId === HamsterJet.StateEngine.STATES.FUEL_DEPLETED_GLIDE
          ? stateEngine.y - 1.4
          : stateEngine.y + 1.15 + Math.max(-0.8, Math.min(2.6, stateEngine.vy * 0.18));

      camTargetLook.set(
        stateEngine.x * 0.88 + stateEngine.vx * 0.14,
        Math.max(0.85, lookAheadY),
        stateEngine.z
      );

      camCurrentPos.lerp(camTargetPos, Math.min(1.0, dt * 4.2));
      camCurrentLook.lerp(camTargetLook, Math.min(1.0, dt * 5.4));
      camera.position.copy(camCurrentPos);
      camera.lookAt(camCurrentLook);
      camera.updateMatrixWorld();

      worldRefs.skyDome.position.copy(camera.position);

      // 葉・花弁透過光および積雲陰影シェーダー用のビュー空間太陽・上方向ベクトルをカメラ姿勢と同期
      if (materials._sharedLightingUniforms) {
        materials._sharedLightingUniforms.uSunDirView.value
          .copy(sunDirWorld)
          .transformDirection(camera.matrixWorldInverse)
          .normalize();
        materials._sharedLightingUniforms.uUpDirView.value
          .set(0, 1, 0)
          .transformDirection(camera.matrixWorldInverse)
          .normalize();
      }

      const targetFov = 51.0 + speedRatio * 7.5 + (stateEngine.boostTimer > 0 ? 2.5 : 0.0);
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = lerp(camera.fov, targetFov, Math.min(1.0, dt * 4.0));
        camera.updateProjectionMatrix();
      }

      // 12. シーン深度キャプチャ（ソフトパーティクル交差フェード用）＆本描画
      softParticles.captureSceneDepth(renderer, scene, camera);
      renderer.render(scene, camera);
    }

    // デバッグ・自動検証用にグローバル公開
    HamsterJet.runtime = {
      scene: scene,
      camera: camera,
      renderer: renderer,
      materials: materials,
      worldRefs: worldRefs,
      hamsterRig: hamsterRig,
      stateEngine: stateEngine,
      softParticles: softParticles,
      verifyInteractiveStateBranches: HamsterJet.StateEngine.verifyInteractiveStateBranches
    };
    global.__verifyInteractiveStates = HamsterJet.StateEngine.verifyInteractiveStateBranches;

    requestAnimationFrame(animate);
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', initGame);
  } else {
    initGame();
  }
})(typeof window !== 'undefined' ? window : globalThis);

/*
================================================================================
【全マテリアルと使用マップ（map / bumpMap / roughnessMap 等）の対応表】
シーン内で使用する全26種のマテリアル（＋ソフトパーティクル専用シェーダーマテリアル 計27種）すべてを網羅：

| No. | マテリアル名 (material.name) | 素材の対象物 | シェーダー/型 | 使用マップ・解像度 |
| --- | ---------------------------- | ------------ | ------------- | ------------------ |
| 01 | mat_ground_grass        | 直径340m円形草原地形・赤土小道・掘り下げ池盆地（ワールド頂点カラー併用） | MeshStandardMaterial | map (1024x1024 sRGB), bumpMap (1024x1024 Linear), roughnessMap (1024x1024 Linear) |
| 02 | mat_stone_masonry       | 発進デッキ石畳天板・面取り縁石16個・階段・風車石土台・頂上テラス＆2段星見台座 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 03 | mat_natural_rock        | 3形状自然岩クラスター72個（川石・露頭岩・苔小石）・頂上浮島下部の節理浮遊岩盤 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 04 | mat_wood_bark           | 根張り切り株外皮・広葉樹/針葉樹の幹・係留丸太杭・ガマの穂・風車木塔・展望台柱 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 05 | mat_wood_frame          | 発進台木枠・補給木箱・吹き流し柱・背負い板・風車縦梁＆張り出し軒屋根・頂上曲木アーチ・傘柄 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 06 | mat_wood_endgrain       | 切り株4基および係留ボラード丸太の同心円22重年輪・乾燥割れ目断面 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 07 | mat_fabric_strap        | 背負い布ハーネス・鼻・風車羽根・吹き流し布筒・小鳥翼・頂上燕尾タペストリー旗・ハンカチ傘 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 08 | mat_metal_steel         | 左右2本のジェット圧力筒・熱焼けテンパーカラー付き放物線ベルノズル | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 09 | mat_metal_brass         | 燃料タンク蓋・配管・固定バンド・発進台8芒星コンパス象嵌＆係留金具・木箱タガ・一番星クラウン | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 10 | mat_nozzle_soot         | ジェット噴射口内壁の煤色暗部コーン・風車アーチ扉凹み・上階小窓凹み・軒裏ソフィット | MeshStandardMaterial | bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 11 | mat_water_pond          | 掘り下げ池の水面（深さ透過 aWaterDepth ＋ フレネル鏡面反射シェーダー拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 12 | mat_hamster_fur_gold    | 主役ハムスターのゴールデン毛並み（起毛フレネル逆光リム拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 13 | mat_hamster_fur_cream   | 主役ハムスターのクリーム腹毛・頬袋・手足・尻尾・小鳥胴（起毛フレネル逆光リム拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 14 | mat_hamster_feature     | 主役ハムスターのIBL反射する濡れ艶の瞳・口元ライン | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 15 | mat_tank_glass          | 背中中央の伸縮燃料タンク外装クリアコートガラス（縁反射＆内部透過） | MeshPhysicalMaterial | map (512x512 sRGB), roughnessMap (512x512 Linear) |
| 16 | mat_fuel_liquid         | 燃料タンク内部の黄金燃料液＆液面メニスカスリング・燃料カプセル核・野花の花芯ドーム | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear), emissiveMap (512x512 sRGB) |
| 17 | mat_seed_shell          | 空中燃料カプセルおよび地上補給木箱内の縞模様ひまわり種シェル | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 18 | mat_foliage_leaf        | 5枚束草タフト320束・ガマ葉・野花茎葉・広葉樹18本・針葉樹20本・低木26株（太陽透過光拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 19 | mat_flower_petal        | 3色立体野花110株の6枚独立花冠・舞うたんぽぽ綿毛72個（クチクラ艶＋暖橙透過光拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 20 | mat_cloud_puff          | 彫塑的積雲レイヤー8層・積層雲クッション・遠景入道雲バンク18個＋背景雲96個・ミニ雲トーテム | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 21 | mat_star_crystal        | 第3段階の立体星群160個・流れ星・王冠宝石・目回し星・燃料ハローリング | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear), emissiveMap (512x512 sRGB) |
| 22 | mat_moon_surface        | 第3段階の面取り立体三日月 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear), emissiveMap (512x512 sRGB) |
| 23 | mat_nozzle_core         | 左右ジェット噴射口奥の発光燃焼コア | MeshStandardMaterial | map (512x512 sRGB), emissiveMap (512x512 sRGB) |
| 24 | mat_distant_mountain    | 360度3重遠景山並みリング（r=145m / 215m / 290m、頂点シェーディング＋フォグ空気遠近） | MeshStandardMaterial | bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 25 | mat_contact_ao          | ハムスター動的接地影（1.45x1.25）および発進台・切り株・木箱・風車・岩・樹木の乗算接触影AO | MeshBasicMaterial (Multiply CustomBlending) | map (512x512 sRGB 無彩色ウォーム放射グラデーション) |
| 26 | mat_sky_dome            | 地平線基準の非線形大気グラデーション＋上層巻雲＋太陽ミー散乱＋天の川星雲ドーム | ShaderMaterial | プロシージャル大気・巻雲FBM・天の川微細星屑シェーダー |
| 27 | mat_soft_particle_splat | ソフトパーティクル・スプラット法による炎と立体陰影煙 (480粒, js/softParticleSplat.js) | ShaderMaterial | uSplatMap (512x512 Linearカーネル), uDepthMap (シーン深度バッファ交差ソフト化) |

================================================================================
【3件の具体的入力値・発火条件式・到達状態ID・発生する構造変化の対応表】
（js/stateEngine.js 内の検証用アサーション関数 `verifyInteractiveStateBranches()` で実機検証済み）

1. 具体的入力値①：`{ normX: 0.06, normY: 0.50, gesture: 'pointerdown + drag hold' }`（左端偏り入力）
   - 発火条件式：`normX < 0.38` により `leftThrust > 0.96, rightThrust < 0.12` (`thrustDiff > 0.82`) となり、
     回転角運動が復元アシストを上回って `Math.abs(tiltAngle) >= 1.35` が成立。
   - 到達状態ID：`STATE_SPINOUT_TUMBLE`（目標不成立状態A：片押し過負荷による回転落下破綻・自動補正なし）
   - 発生する構造変化：
     ・表示要素の構成：頭上に3D目回し星リング (`dizzyStarsGroup.visible = true`) が出現、頬袋が最大膨張、
       ジェット炎が停止して白煙スプラットへ変化、積層雲クッションまたは草地に着地バウンスし、非文字リプレイボタンが出現。
     ・要素の物理的・論理的ステータス：`jetsLocked = true`, `canGenerateThrust = false` となり自動姿勢補正なしの回転落下へ移行。
     ・次に実行可能な操作：左右ジェット噴射操作は無効化され、`['RESET_TRIAL']`（リプレイアイコンタップ）のみ実行可能。

2. 具体的入力値②：`{ normX: 0.50, normY: 0.50, gesture: 'pointerdown + drag hold' }`（範囲中央バランス入力）
   - 発火条件式：`0.38 <= normX && normX <= 0.62` により `leftThrust = 0.91, rightThrust = 0.91` で姿勢が安定し、
     中央回廊の燃料カプセル回収→タンク膨張＆過給ブースト→雲8層突破＆足元雲クッション積層の連鎖を経て `y >= 130.0` が成立。
   - 到達状態ID：`STATE_STARLIGHT_CROWN`（目標成立状態：星の頂・一番星クラウン到達）
   - 発生する構造変化：
     ・表示要素の構成：頂上の星空展望浮島に着地し、台座の一番星クラウンが消えてハムスター頭上に装着 (`crownEquipped = true`)、
       祝福の8連立体星オービット (`victoryOrbitGroup.visible = true`) が出現・公転し、非文字リプレイボタンが出現。
     ・要素の物理的・論理的ステータス：雲8層の蓄積完了 (`stackedCloudCount = 8`)、頂上台座接地ステータス (`settledOnSurface = true`) へ移行。
     ・次に実行可能な操作：通常飛行操作から切り替わり、`['CELEBRATION_HOP', 'RESET_TRIAL']`（画面タップで祝福ジャンプ、またはリプレイ）が実行可能。

3. 具体的入力値③：`{ normX: 0.72, normY: 0.50, gesture: 'pointerdown + drag hold' }`（右中域偏り横ドリフト入力）
   - 発火条件式：`normX > 0.62` の中程度右偏りにより、復元力と釣り合う安全傾斜角 (`|tiltAngle| ≈ 0.76 < 1.35`) のまま
     左外方 (`x = -26`) へ燃料回廊から横逸脱して燃料を全消費し、`fuelLevel <= 0.0001 && y < 130.0 && vy <= 0.35` が成立。
   - 到達状態ID：`STATE_FUEL_DEPLETED_GLIDE`（目標不成立状態B：燃料枯渇による失速・ハンカチ傘滑空不成立・自動補正なし）
   - 発生する構造変化：
     ・表示要素の構成：背中の燃料タンクが最小 (`tankVisualScale = 0.50`) に縮み内部燃料液＆液面メニスカスが消失 (`liquidMesh.visible = false`)、
       頭上に織り布の緊急ハンカチ傘 (`parachuteGroup.visible = true`) が展開し、非文字リプレイボタンが出現。
     ・要素の物理的・論理的ステータス：`fuelLevel = 0`, `canGenerateThrust = false` となり自動補給なしの減速滑空降下へ移行。
     ・次に実行可能な操作：画面タップでは空弁音のみで推力は発生せず、`['RESET_TRIAL']`（リプレイアイコンタップ）のみ実行可能。
================================================================================
*/
