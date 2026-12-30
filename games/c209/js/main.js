/**
 * js/main.js
 * Three.js 真の3Dシーン統合・透視投影ダイナミックカメラ・タップ＆ドラッグ入力・メイン描画ループ
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  function lerp(a, b, t) {
    return a + (b - a) * t;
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

    // 1. WebGLRenderer & シャドウ設定（白飛び防止の落ち着いたトーンとソフトシャドウ）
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
    renderer.toneMappingExposure = 0.96;

    // 2. シーン・フォグ・透視投影カメラ（固定カメラ禁止、操作で遠近・視差・仰俯角が動的に変化）
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x8ec6de, 0.0082);

    const camera = new THREE.PerspectiveCamera(
      52,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.3,
      380.0
    );
    camera.position.set(1.6, 3.1, 9.8);
    scene.add(camera);

    // 3. 光源構成（太陽光シャドウ＋空/草地照り返し＋ジェット噴射＆燃料タンクの動的ポイントライト）
    const hemiLight = new THREE.HemisphereLight(0xd9efff, 0x385e2c, 0.72);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff0d4, 1.08);
    sunLight.position.set(14, 24, 16);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 2.0;
    sunLight.shadow.camera.far = 75.0;
    const dShadow = 16.0;
    sunLight.shadow.camera.left = -dShadow;
    sunLight.shadow.camera.right = dShadow;
    sunLight.shadow.camera.top = dShadow;
    sunLight.shadow.camera.bottom = -dShadow;
    sunLight.shadow.bias = -0.0008;
    scene.add(sunLight);
    scene.add(sunLight.target);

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

    // 5. タップ＆ドラッグ入力管理（キーボード操作なし、マルチタッチ同時押し＆1本指スライド対応）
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

    // 非文字アイコンUIボタン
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

    // リサイズ対応
    window.addEventListener('resize', function () {
      const w = window.innerWidth;
      const h = Math.max(1, window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      softParticles.setViewport(w, h, dpr, camera);
      updateTotemAnchor();
    });

    // 6. 空グラデーション・フォグ・カメラの状態変数
    const cStage1Top = new THREE.Color(0x1356a6);
    const cStage1Mid = new THREE.Color(0x3f96dc);
    const cStage1Bot = new THREE.Color(0xaed8e6);

    const cStage2Top = new THREE.Color(0x0f3b8c);
    const cStage2Mid = new THREE.Color(0x2d77c8);
    const cStage2Bot = new THREE.Color(0xd9e8f5);

    const cStage3Top = new THREE.Color(0x070b20);
    const cStage3Mid = new THREE.Color(0x182657);
    const cStage3Bot = new THREE.Color(0x4b3869);

    const workTop = new THREE.Color();
    const workMid = new THREE.Color();
    const workBot = new THREE.Color();

    const camCurrentPos = new THREE.Vector3(1.8, 3.2, 9.8);
    const camCurrentLook = new THREE.Vector3(0.0, 1.8, 0.0);
    const camTargetPos = new THREE.Vector3();
    const camTargetLook = new THREE.Vector3();

    const leftNozzleWorld = new THREE.Vector3();
    const rightNozzleWorld = new THREE.Vector3();
    const jetDirWorld = new THREE.Vector3();
    const dummyMatrixObj = new THREE.Object3D();

    let lastTime = performance.now();

    function animate(now) {
      requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
      lastTime = now;

      // 物理・連鎖・状態遷移ステップ実行
      const currentStateId = stateEngine.step(dt);
      const events = stateEngine.consumeEvents();

      // イベントに応じた効果音とソフトスプラット放射演出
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

      // 7. 主役ハムスター＆バックパック3Dメッシュの姿勢・膨張更新
      hamsterRig.root.position.set(stateEngine.x, stateEngine.y, stateEngine.z);
      // 3D空間での傾き＋旋回バンク＋上昇/下降ピッチ変化
      hamsterRig.bodyTiltPivot.rotation.z = -stateEngine.tiltAngle;
      hamsterRig.bodyTiltPivot.rotation.y = -stateEngine.yawAngle;
      const pitchTarget = Math.max(-0.28, Math.min(0.32, stateEngine.vy * 0.022));
      hamsterRig.bodyTiltPivot.rotation.x = lerp(hamsterRig.bodyTiltPivot.rotation.x, pitchTarget, dt * 6.0);

      // ほっぺ膨らみ（傾き限界予兆または回転落下時のコミカル表現）
      const cheekS = 1.0 + stateEngine.cheekPuffFactor * 0.62;
      hamsterRig.leftCheek.scale.set(cheekS, cheekS * 0.96, cheekS);
      hamsterRig.rightCheek.scale.set(cheekS, cheekS * 0.96, cheekS);

      // 手足のばたつきアニメーション
      const flapFreq = stateEngine.dizzyStarsVisible ? 18.0 : 8.5;
      const flapAmp = (stateEngine.leftThrust + stateEngine.rightThrust) * 0.16 + stateEngine.cheekPuffFactor * 0.25;
      hamsterRig.leftArm.rotation.x = Math.sin(stateEngine.time * flapFreq) * flapAmp;
      hamsterRig.rightArm.rotation.x = -Math.sin(stateEngine.time * flapFreq) * flapAmp;
      hamsterRig.leftFoot.rotation.x = -Math.sin(stateEngine.time * flapFreq * 0.8) * (0.12 + flapAmp * 0.6);
      hamsterRig.rightFoot.rotation.x = Math.sin(stateEngine.time * flapFreq * 0.8) * (0.12 + flapAmp * 0.6);

      // 蓄積①：中央燃料タンクの物理的膨張と内部液面高の更新（文字・数字ゼロ）
      const pop = Math.sin(stateEngine.tankPulsePop * Math.PI) * 0.20;
      const ts = stateEngine.tankVisualScale + pop;
      hamsterRig.tankRoot.scale.set(ts, 0.72 + ts * 0.36, ts);

      const fillRatio = Math.max(0.0, Math.min(1.0, stateEngine.fuelLevel / HamsterJet.StateEngine.CONSTANTS.MAX_FUEL_CAPACITY));
      hamsterRig.liquidMesh.visible = fillRatio > 0.012;
      hamsterRig.liquidMesh.scale.y = Math.max(0.02, fillRatio);
      materials.mat_fuel_liquid.emissiveIntensity = 0.38 + fillRatio * 0.55 + (stateEngine.boostTimer > 0 ? 0.35 : 0.0);

      // 左右ジェット噴射口の発光強度更新
      hamsterRig.leftJet.coreMat.emissiveIntensity = 0.15 + stateEngine.leftThrust * 1.45;
      hamsterRig.rightJet.coreMat.emissiveIntensity = 0.15 + stateEngine.rightThrust * 1.45;

      // 排他的到達状態の構造要素表示切替
      hamsterRig.dizzyStarsGroup.visible = stateEngine.dizzyStarsVisible;
      if (stateEngine.dizzyStarsVisible) {
        hamsterRig.dizzyStarsGroup.rotation.y += dt * 5.2;
      }
      hamsterRig.parachuteGroup.visible = stateEngine.parachuteDeployed;
      hamsterRig.equippedCrown.visible = stateEngine.crownEquipped;

      // 動的接触影（地面または最上位の積層雲クッション面に投影）
      const nearestSurfaceY = currentStateId === HamsterJet.StateEngine.STATES.STARLIGHT_CROWN
        ? 130.46
        : (stateEngine.stackedCloudCount > 0 && stateEngine.y >= stateEngine.safetyCushionY - 0.5
          ? stateEngine.safetyCushionY - 0.15
          : (stateEngine.y < 4.0 && Math.hypot(stateEngine.x, stateEngine.z) < 3.6 ? 0.37 : 0.04));
      const heightAboveSurface = Math.max(0.0, stateEngine.y - nearestSurfaceY);
      const aoFade = Math.max(0.0, 1.0 - heightAboveSurface / 11.0);
      hamsterRig.contactShadow.visible = aoFade > 0.02;
      hamsterRig.contactShadow.position.set(stateEngine.x, nearestSurfaceY + 0.02, stateEngine.z);
      const aoScale = 1.0 + heightAboveSurface * 0.16;
      hamsterRig.contactShadow.scale.set(aoScale, aoScale, 1.0);
      hamsterRig.contactShadow.material.opacity = 0.74 * aoFade * aoFade;

      // 8. ソフトパーティクル・スプラット法による炎と煙の放出・更新
      hamsterRig.root.updateMatrixWorld(true);
      hamsterRig.leftJet.anchor.getWorldPosition(leftNozzleWorld);
      hamsterRig.rightJet.anchor.getWorldPosition(rightNozzleWorld);

      // ジェットの下向き噴射方向ベクトルを機体ワールド姿勢から取得
      jetDirWorld.set(0, -1, -0.08).applyQuaternion(hamsterRig.bodyTiltPivot.getWorldQuaternion(new THREE.Quaternion())).normalize();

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
        groundY: 0.05,
        cloudFloorY: stateEngine.stackedCloudCount > 0 ? stateEngine.safetyCushionY : -999.0
      });

      // ジェットの炎による動的ポイントライト照明
      const totalT = stateEngine.leftThrust + stateEngine.rightThrust;
      jetGlowLight.position.set(stateEngine.x, stateEngine.y - 0.55, stateEngine.z - 0.35);
      jetGlowLight.intensity = totalT * 0.95 + (stateEngine.boostTimer > 0 ? 0.65 : 0.0);

      // 9. ワールド各段階の動的3Dオブジェクト更新
      // (a) 水面UVアニメーション＆風車回転＆綿毛・小鳥
      textures.water.map.offset.x += dt * 0.045;
      textures.water.map.offset.y += dt * 0.032;
      textures.water.bumpMap.offset.x -= dt * 0.038;
      worldRefs.windmillRotor.rotation.z -= dt * 0.58;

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

      // (b) 燃料カプセルの回転・吸着移動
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

      // (c) 蓄積②：雲レイヤーの突破割れ＆足元の積層雲クッション段＆非文字3D雲トーテム更新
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

      // (d) 第3段階の星々のきらめき回転・流れ星・王冠オービット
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

      // 10. 高度段階に応じた空グラデーション・フォグ・照明の連続補間
      const alt = stateEngine.y;
      let starBlend = 0.0;
      if (alt < 38.0) {
        const t = Math.max(0.0, alt / 38.0);
        workTop.copy(cStage1Top).lerp(cStage2Top, t);
        workMid.copy(cStage1Mid).lerp(cStage2Mid, t);
        workBot.copy(cStage1Bot).lerp(cStage2Bot, t);
        scene.fog.density = lerp(0.0082, 0.0065, t);
      } else if (alt < 88.0) {
        const t = (alt - 38.0) / 50.0;
        workTop.copy(cStage2Top).lerp(cStage3Top, t * 0.72);
        workMid.copy(cStage2Mid).lerp(cStage3Mid, t * 0.72);
        workBot.copy(cStage2Bot).lerp(cStage3Bot, t * 0.72);
        scene.fog.density = lerp(0.0065, 0.0046, t);
        starBlend = t * 0.55;
      } else {
        const t = Math.min(1.0, (alt - 88.0) / 36.0);
        workTop.copy(cStage2Top).lerp(cStage3Top, 0.72 + t * 0.28);
        workMid.copy(cStage2Mid).lerp(cStage3Mid, 0.72 + t * 0.28);
        workBot.copy(cStage2Bot).lerp(cStage3Bot, 0.72 + t * 0.28);
        scene.fog.density = lerp(0.0046, 0.0032, t);
        starBlend = 0.55 + t * 0.45;
      }

      materials.mat_sky_dome.uniforms.uTopColor.value.copy(workTop);
      materials.mat_sky_dome.uniforms.uMidColor.value.copy(workMid);
      materials.mat_sky_dome.uniforms.uBotColor.value.copy(workBot);
      materials.mat_sky_dome.uniforms.uStarBlend.value = starBlend;
      worldRefs.skyDome.position.copy(camera.position);
      scene.fog.color.copy(workBot);

      // 太陽光シャドウ追従
      sunLight.position.set(stateEngine.x + 14.0, stateEngine.y + 22.0, stateEngine.z + 15.0);
      sunLight.target.position.set(stateEngine.x, stateEngine.y, stateEngine.z);
      sunLight.target.updateMatrixWorld();

      // 11. 操作に応じて遠近・視差・仰俯角が動的に変化する真の3D透視投影カメラ制御
      const speedRatio = Math.min(1.0, Math.abs(stateEngine.vy) / 14.0);
      const bankAzimuth =
        currentStateId === HamsterJet.StateEngine.STATES.GROUND_READY
          ? Math.sin(stateEngine.time * 0.45) * 0.22 + 0.16
          : currentStateId === HamsterJet.StateEngine.STATES.STARLIGHT_CROWN
            ? Math.sin(stateEngine.time * 0.65) * 0.42
            : -stateEngine.tiltAngle * 0.34 + (stateEngine.normX - 0.5) * 0.22;

      const camDist = 9.6 + speedRatio * 3.8 + (stateEngine.boostTimer > 0 ? 1.4 : 0.0);
      // 上昇噴射時はやや下から上空を見上げる遠近パース、落下・着地時はやや上から足元の雲段を見下ろす立体パース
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

      const targetFov = 51.0 + speedRatio * 7.5 + (stateEngine.boostTimer > 0 ? 2.5 : 0.0);
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = lerp(camera.fov, targetFov, Math.min(1.0, dt * 4.0));
        camera.updateProjectionMatrix();
      }

      // 12. シーン深度キャプチャ（ソフトパーティクル交差フェード用）＆本描画
      softParticles.captureSceneDepth(renderer, scene, camera);
      renderer.render(scene, camera);
    }

    // デバッグ・自動テスト用にグローバル公開
    HamsterJet.runtime = {
      scene: scene,
      camera: camera,
      renderer: renderer,
      materials: materials,
      stateEngine: stateEngine,
      softParticles: softParticles,
      verifyInteractiveStateBranches: HamsterJet.StateEngine.verifyInteractiveStateBranches
    };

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
シーン内で使用する全22種のマテリアル（＋ソフトパーティクル専用シェーダーマテリアル 計23種）すべてを網羅：

| No. | マテリアル名 (material.name) | 素材の対象物 | シェーダー/型 | 使用マップ・解像度 |
| --- | ---------------------------- | ------------ | ------------- | ------------------ |
| 01 | mat_ground_grass      | 地面の草原・丘陵地形 | MeshStandardMaterial | map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024) |
| 02 | mat_stone_masonry     | 発射台石畳・池縁石・自然石・風車土台・頂上展望台石床 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 03 | mat_wood_bark         | 切り株外皮・木立の幹・風車木塔・展望台木柱 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 04 | mat_wood_frame        | ジェット背負い木枠・切り株断面・風車桁・ハンカチ傘の柄 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 05 | mat_fabric_strap      | 背負い布ハーネス・ハムスター鼻・風車羽根布・小鳥翼・展望台旗・緊急ハンカチ傘 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 06 | mat_metal_steel       | 左右2本のジェット圧力筒・放物線ベルノズル | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 07 | mat_metal_brass       | 燃料タンク上下蓋・ジェット固定バンド・配管・バックル・一番星クラウン本体 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 08 | mat_water_pond        | 地上の小池の水面（UV波紋スクロール付） | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 09 | mat_hamster_fur_gold  | 主役ハムスターのゴールデン毛並み（胴体・頭部・外耳） | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 10 | mat_hamster_fur_cream | 主役ハムスターのクリーム腹毛・膨らむ頬袋・手足・しっぽ・瞳ハイライト・小鳥胴 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 11 | mat_hamster_feature   | 主役ハムスターの瞳・口元ライン | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 12 | mat_tank_glass        | 背中中央の伸縮燃料タンク外装ガラス | MeshStandardMaterial | map (512x512), roughnessMap (512x512) |
| 13 | mat_fuel_liquid       | 燃料タンク内部の黄金燃料液・空中燃料カプセルのエネルギー核 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512) |
| 14 | mat_seed_shell        | 空中燃料カプセルの縞模様ひまわり種シェル外殻 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 15 | mat_foliage_leaf      | 草原の立体草ブレード群・周囲の木立の樹冠 (InstancedMesh) | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 16 | mat_flower_petal      | 野花の花頭・空中を舞うたんぽぽ綿毛 (InstancedMesh) | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 17 | mat_cloud_puff        | 第2段階の雲レイヤー・足元の積層雲クッション段・背景立体雲・非文字3D雲トーテム | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 18 | mat_star_crystal      | 第3段階の立体星群・流れ星・王冠宝石・目回し星・燃料ハローリング | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512) |
| 19 | mat_moon_surface      | 第3段階の立体三日月 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512) |
| 20 | mat_nozzle_core       | 左右ジェット噴射口内部の発光燃焼コア | MeshStandardMaterial | map (512x512), emissiveMap (512x512) |
| 21 | mat_contact_ao        | ハムスター動的接地影および石畳・切り株・風車・岩・樹木・展望台柱の接触影AOデカール | MeshBasicMaterial | map (512x512), alphaMap (512x512) |
| 22 | mat_sky_dome          | 第1〜第3段階の高度連動空グラデーションドーム | ShaderMaterial | プロシージャル天頂/中間/地平3色グラデーション＋太陽・星明かりシェーダー |
| 23 | mat_soft_particle_splat | ソフトパーティクル・スプラット法による炎と煙 (480粒, js/softParticleSplat.js) | ShaderMaterial | uSplatMap (512x512 ガウシアン+ノイズカーネル), uDepthMap (シーン深度バッファ交差ソフト化) |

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
     ・表示要素の構成：背中の燃料タンクが最小 (`tankVisualScale = 0.50`) に縮み内部燃料液メッシュが消失 (`liquidMesh.visible = false`)、
       頭上に織り布の緊急ハンカチ傘 (`parachuteGroup.visible = true`) が展開し、非文字リプレイボタンが出現。
     ・要素の物理的・論理的ステータス：`fuelLevel = 0`, `canGenerateThrust = false` となり自動補給なしの減速滑空降下へ移行。
     ・次に実行可能な操作：画面タップでは空弁音のみで推力は発生せず、`['RESET_TRIAL']`（リプレイアイコンタップ）のみ実行可能。
================================================================================
*/
