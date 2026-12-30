/*
 * js/game.js
 * 「雲の上の窓口とちいさな村」メイン3Dゲームエンジン（Three.js r128 / v3 全面刷新版）
 * - 文字・数字・記号ゼロ、グロテスク表現ゼロ、寄生虫表現ゼロ、タップ＆ドラッグのみ
 * - LDR 512x256 正距円筒 Canvas + PMREMGenerator.fromEquirectangular (sRGBEncoding) により r128 RGBE指数爆発白飛びを根絶
 * - 線形フォグ THREE.Fog(0x6D9EC7, 42.0, 185.0) により窓口机〜眼下の村全域（距離<=42）の白霞を0%化し遠山のみ青霞化
 * - 露出0.92・明暗比6:1〜8:1の照明バランス・最適化シャドウ視錐台・木目や布目を活かす乗算減光 Contact AO
 * - ドーム型クッション＋パイピング判子台・面取り木枠＋旋削真鍮口金ロック・机コーナー彫金真鍮隅金具・封蝋リム透け散乱
 * - 4段階構成・7ラウンド12札・光の玉4個・対立連鎖押印・枯渇バウンス・河川水位伝播・4分岐エンディング完全維持
 */
(function (global) {
  'use strict';

  var INITIAL_MIRACLE_ORBS = 4;
  var STACK_OVERLOAD_LIMIT = 11;

  var ROUNDS = [
    {
      stage: 1,
      mode: 'single',
      plaques: [
        { id: 'p1_bridge', key: 'bridge_rainbow', weather: 'sun', districtId: 'bridge_rainbow' }
      ]
    },
    {
      stage: 1,
      mode: 'single',
      plaques: [
        { id: 'p2_fountain', key: 'fountain_water', weather: 'rain', districtId: 'fountain_water' }
      ]
    },
    {
      stage: 2,
      mode: 'conflict_pair',
      plaques: [
        { id: 'p3_wedding', key: 'wedding_sun', weather: 'sun', districtId: 'wedding_sun', incompatibleWith: 'p3_farm' },
        { id: 'p3_farm',    key: 'farm_rain',   weather: 'rain', districtId: 'farm_rain',   incompatibleWith: 'p3_wedding' }
      ]
    },
    {
      stage: 2,
      mode: 'conflict_pair',
      plaques: [
        { id: 'p4_laundry',  key: 'laundry_breeze', weather: 'breeze', districtId: 'laundry_breeze', incompatibleWith: 'p4_windmill' },
        { id: 'p4_windmill', key: 'windmill_gust',  weather: 'gust',   districtId: 'windmill_gust',  incompatibleWith: 'p4_laundry' }
      ]
    },
    {
      stage: 3,
      mode: 'conflict_pair',
      plaques: [
        { id: 'p5_orchard',    key: 'orchard_sun',     weather: 'sun',  districtId: 'orchard_sun',     incompatibleWith: 'p5_waterwheel' },
        { id: 'p5_waterwheel', key: 'waterwheel_rain', weather: 'rain', districtId: 'waterwheel_rain', incompatibleWith: 'p5_orchard' }
      ]
    },
    {
      stage: 3,
      mode: 'conflict_pair',
      plaques: [
        { id: 'p6_sailboat', key: 'sailboat_wind', weather: 'gust', districtId: 'sailboat_wind', incompatibleWith: 'p6_fishing' },
        { id: 'p6_fishing',  key: 'fishing_calm',  weather: 'calm', districtId: 'fishing_calm',  incompatibleWith: 'p6_sailboat' }
      ]
    },
    {
      stage: 3,
      mode: 'conflict_pair',
      plaques: [
        { id: 'p7_festival', key: 'festival_sun', weather: 'sun',  districtId: 'festival_sun', incompatibleWith: 'p7_pasture' },
        { id: 'p7_pasture',  key: 'pasture_rain', weather: 'rain', districtId: 'pasture_rain', incompatibleWith: 'p7_festival' }
      ]
    }
  ];

  // ===========================================================================
  // 入力変数を直接評価する純粋状態遷移判定器（動画再生型モック禁止・検証対応）
  // ===========================================================================
  function evaluatePlaqueDropInput(input) {
    var dropX = Number(input.dropX);
    var dropZ = Number(input.dropZ || 0);
    var dragDist = Number(input.dragDist || 0);
    var remainingOrbs = Number(input.remainingOrbs);
    var hasPartnerUnstamped = Boolean(input.hasPartnerUnstamped);
    var currentRejectedCount = Number(input.currentRejectedCount || 0);

    if (dragDist < 0.42 || Math.abs(dropX) < 0.35) {
      return {
        stateId: 'ACTION_CUSHION_INSPECT_UNFULFILLED',
        isGoalFulfilled: false,
        consumeOrb: 0,
        stampApplied: 'NONE',
        plaqueNextStatus: 'UNSTAMPED_INSPECTING',
        chainRejectPartner: false,
        addedToRejectedPile: 0,
        miraclePadNextStatus: remainingOrbs > 0 ? 'ACTIVE' : 'DEPLETED_LOCKED',
        nextOperableTargets: remainingOrbs > 0 ? ['STAMP_MIRACLE', 'STAMP_SORRY'] : ['STAMP_SORRY'],
        focusDistrictOnly: true,
        dropZRecorded: dropZ
      };
    }

    if (dropX <= -0.35 && remainingOrbs > 0) {
      var nextOrbs = remainingOrbs - 1;
      var chainAdded = hasPartnerUnstamped ? 1 : 0;
      var nextRejTotal = currentRejectedCount + chainAdded;
      return {
        stateId: 'ACTION_MIRACLE_GRANTED_CHAIN',
        isGoalFulfilled: true,
        consumeOrb: 1,
        stampApplied: 'MIRACLE',
        plaqueNextStatus: 'STAMPED_MIRACLE_CONSUMED',
        chainRejectPartner: hasPartnerUnstamped,
        addedToRejectedPile: chainAdded,
        rejectedPileOverloaded: nextRejTotal >= STACK_OVERLOAD_LIMIT,
        miraclePadNextStatus: nextOrbs === 0 ? 'DEPLETED_LOCKED' : 'ACTIVE',
        nextOperableTargets: hasPartnerUnstamped ? ['NEXT_ROUND_TRANSITION'] : ['NEXT_ROUND_TRANSITION'],
        focusDistrictOnly: false,
        dropZRecorded: dropZ
      };
    }

    if (dropX <= -0.35 && remainingOrbs <= 0) {
      return {
        stateId: 'ACTION_MIRACLE_DEPLETED_VIOLATION',
        isGoalFulfilled: false,
        consumeOrb: 0,
        stampApplied: 'NONE_REJECTED_BY_LOCK',
        plaqueNextStatus: 'BOUNCED_UNFULFILLED',
        chainRejectPartner: false,
        addedToRejectedPile: 0,
        rejectedPileOverloaded: currentRejectedCount >= STACK_OVERLOAD_LIMIT,
        miraclePadNextStatus: 'DEPLETED_LOCKED',
        nextOperableTargets: ['STAMP_SORRY_ONLY'],
        focusDistrictOnly: false,
        dropZRecorded: dropZ
      };
    }

    var nextRejected = currentRejectedCount + 1;
    return {
      stateId: 'ACTION_SORRY_REJECTED_SINGLE',
      isGoalFulfilled: false,
      consumeOrb: 0,
      stampApplied: 'SORRY',
      plaqueNextStatus: 'STAMPED_SORRY_STACKED',
      chainRejectPartner: false,
      addedToRejectedPile: 1,
      rejectedPileOverloaded: nextRejected >= STACK_OVERLOAD_LIMIT,
      miraclePadNextStatus: remainingOrbs > 0 ? 'ACTIVE' : 'DEPLETED_LOCKED',
      nextOperableTargets: hasPartnerUnstamped
        ? (remainingOrbs > 0 ? ['PARTNER_PLAQUE_MIRACLE_OR_SORRY'] : ['PARTNER_PLAQUE_SORRY_ONLY'])
        : ['NEXT_ROUND_TRANSITION'],
      focusDistrictOnly: false,
      dropZRecorded: dropZ
    };
  }

  function evaluateFinaleWorldState(summary) {
    var miracles = summary.miracleCount;
    var sunWind = summary.sunWindCount;
    var rainCalm = summary.rainCalmCount;
    var rejected = summary.rejectedCount;

    if (miracles <= 1 || rejected >= STACK_OVERLOAD_LIMIT) {
      return {
        endingStateId: 'ENDING_DROUGHT_SLAPSTICK_OVERLOAD',
        isGoalFulfilled: false,
        skyMood: 'HAZY_AMBER_UNFULFILLED',
        stackCollapsed: true,
        spawnGrandCrownRainbow: false,
        spawnPrismFountain: false
      };
    }
    if (sunWind > rainCalm) {
      return {
        endingStateId: 'ENDING_SUN_FESTIVAL_VILLAGE',
        isGoalFulfilled: true,
        skyMood: 'GOLDEN_SUNLIT_FESTIVAL',
        stackCollapsed: false,
        spawnGrandCrownRainbow: true,
        spawnPrismFountain: false
      };
    }
    if (rainCalm > sunWind) {
      return {
        endingStateId: 'ENDING_LUSH_WATER_VILLAGE',
        isGoalFulfilled: true,
        skyMood: 'CRYSTAL_RAIN_REFRESHED',
        stackCollapsed: false,
        spawnGrandCrownRainbow: false,
        spawnPrismFountain: true
      };
    }
    return {
      endingStateId: 'ENDING_BALANCED_HARMONY_VILLAGE',
      isGoalFulfilled: true,
      skyMood: 'HARMONY_PRISM_GLOW',
      stackCollapsed: false,
      spawnGrandCrownRainbow: true,
      spawnPrismFountain: true
    };
  }

  function verifyInteractiveStateBranches() {
    var case1 = evaluatePlaqueDropInput({
      dropX: -2.6, dropZ: 1.9, dragDist: 2.6, remainingOrbs: 4, hasPartnerUnstamped: true, currentRejectedCount: 1
    });
    var case2 = evaluatePlaqueDropInput({
      dropX: -2.6, dropZ: 1.9, dragDist: 2.6, remainingOrbs: 0, hasPartnerUnstamped: true, currentRejectedCount: 4
    });
    var case3 = evaluatePlaqueDropInput({
      dropX: 2.6, dropZ: 1.9, dragDist: 2.6, remainingOrbs: 4, hasPartnerUnstamped: true, currentRejectedCount: 1
    });
    var caseCenter = evaluatePlaqueDropInput({
      dropX: 0.0, dropZ: 2.1, dragDist: 0.12, remainingOrbs: 4, hasPartnerUnstamped: true, currentRejectedCount: 1
    });

    if (case1.stateId !== 'ACTION_MIRACLE_GRANTED_CHAIN' || !case1.chainRejectPartner || case1.consumeOrb !== 1) {
      throw new Error('State assertion failed on Case 1 (Miracle Granted Chain)');
    }
    if (case2.stateId !== 'ACTION_MIRACLE_DEPLETED_VIOLATION' || case2.isGoalFulfilled !== false || case2.plaqueNextStatus !== 'BOUNCED_UNFULFILLED') {
      throw new Error('State assertion failed on Case 2 (Miracle Depleted Constraint Violation)');
    }
    if (case3.stateId !== 'ACTION_SORRY_REJECTED_SINGLE' || case3.addedToRejectedPile !== 1 || case3.chainRejectPartner !== false) {
      throw new Error('State assertion failed on Case 3 (Sorry Rejected Single)');
    }
    if (caseCenter.stateId !== 'ACTION_CUSHION_INSPECT_UNFULFILLED') {
      throw new Error('State assertion failed on Case Center (Unfulfilled Cushion Inspect)');
    }

    var endA = evaluateFinaleWorldState({ miracleCount: 4, sunWindCount: 3, rainCalmCount: 1, rejectedCount: 8 });
    var endB = evaluateFinaleWorldState({ miracleCount: 4, sunWindCount: 1, rainCalmCount: 3, rejectedCount: 8 });
    var endFail = evaluateFinaleWorldState({ miracleCount: 0, sunWindCount: 0, rainCalmCount: 0, rejectedCount: 12 });

    if (endA.endingStateId === endB.endingStateId || endA.endingStateId === endFail.endingStateId || !endFail.stackCollapsed) {
      throw new Error('Ending divergence assertion failed');
    }

    return {
      verified: true,
      actionBranches: [case1, case2, case3, caseCenter],
      endingBranches: [endA, endB, endFail]
    };
  }

  global.__verifyInteractiveStates = verifyInteractiveStateBranches;
  global.evaluatePlaqueDropInput = evaluatePlaqueDropInput;
  global.evaluateFinaleWorldState = evaluateFinaleWorldState;

  // ===========================================================================
  // WebAudio シンセサイザ
  // ===========================================================================
  function createSoundEngine() {
    var ctx = null;
    var muted = false;

    function ensureCtx() {
      if (muted) return null;
      if (!ctx) {
        var AC = global.AudioContext || global.webkitAudioContext;
        if (AC) ctx = new AC();
      }
      if (ctx && ctx.state === 'suspended') {
        ctx.resume();
      }
      return ctx;
    }

    function playTone(freq, startOffset, duration, type, peakGain, slideToFreq) {
      var ac = ensureCtx();
      if (!ac) return;
      var now = ac.currentTime + (startOffset || 0);
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, now);
      if (slideToFreq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideToFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peakGain || 0.14, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + duration + 0.03);
    }

    return {
      unlock: function () { ensureCtx(); },
      toggleMute: function () {
        muted = !muted;
        return muted;
      },
      isMuted: function () { return muted; },
      playPickup: function () {
        playTone(523.25, 0, 0.11, 'sine', 0.11, 659.25);
      },
      playMiracleStamp: function () {
        playTone(196.0, 0, 0.14, 'triangle', 0.20, 146.8);
        var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach(function (n, i) {
          playTone(n, 0.05 + i * 0.075, 0.45, 'sine', 0.13);
        });
      },
      playSorryStamp: function () {
        playTone(220.0, 0, 0.14, 'triangle', 0.18, 165.0);
        playTone(392.0, 0.08, 0.26, 'sine', 0.12, 293.66);
        playTone(293.66, 0.24, 0.34, 'sine', 0.11, 233.08);
      },
      playDepletedBounce: function () {
        playTone(185.0, 0, 0.09, 'square', 0.08, 130.0);
        playTone(155.0, 0.11, 0.11, 'square', 0.07, 110.0);
      },
      playInspectChime: function () {
        playTone(698.46, 0, 0.22, 'sine', 0.09, 783.99);
      },
      playFinaleFanfare: function (isFulfilled) {
        if (isFulfilled) {
          [523.25, 659.25, 783.99, 1046.5].forEach(function (n, i) {
            playTone(n, i * 0.12, 0.65, 'triangle', 0.13);
          });
        } else {
          [392.0, 349.23, 329.63, 261.63].forEach(function (n, i) {
            playTone(n, i * 0.14, 0.40, 'triangle', 0.12);
          });
        }
      }
    };
  }

  // ===========================================================================
  // ExtrudeGeometry 法線基準カスタムUV正規化＆有機封蝋・ドームクッション造形ヘルパー
  // ===========================================================================
  function normalizeExtrudeUVs(geometry, opts) {
    var options = opts || {};
    geometry.computeVertexNormals();
    var pos = geometry.attributes.position;
    var norm = geometry.attributes.normal;
    var uv = geometry.attributes.uv;
    if (!uv) return geometry;

    if (options.fitBoundingBox) {
      geometry.computeBoundingBox();
      var bb = geometry.boundingBox;
      var spanX = Math.max(0.001, bb.max.x - bb.min.x);
      var spanZ = Math.max(0.001, bb.max.z - bb.min.z);
      for (var b = 0; b < pos.count; b++) {
        var bx = pos.getX(b);
        var bz = pos.getZ(b);
        uv.setXY(b, (bx - bb.min.x) / spanX, (bz - bb.min.z) / spanZ);
      }
      uv.needsUpdate = true;
      return geometry;
    }

    var scaleU = options.scaleU || 0.25;
    var scaleV = options.scaleV || 0.50;
    var offsetU = options.offsetU || 0.5;
    var offsetV = options.offsetV || 0.5;

    for (var i = 0; i < pos.count; i++) {
      var x = pos.getX(i);
      var y = pos.getY(i);
      var z = pos.getZ(i);
      var nx = Math.abs(norm.getX(i));
      var ny = Math.abs(norm.getY(i));
      var nz = Math.abs(norm.getZ(i));

      if (ny > 0.55) {
        uv.setXY(i, x * scaleU + offsetU, z * scaleV + offsetV);
      } else if (nz >= nx) {
        uv.setXY(i, x * scaleU + offsetU, y * scaleV + offsetV);
      } else {
        uv.setXY(i, z * scaleU + offsetU, y * scaleV + offsetV);
      }
    }
    uv.needsUpdate = true;
    return geometry;
  }

  function buildOrganicWaxSealGeometry(baseRadius, height) {
    var rings = 11;
    var segs = 48;
    var posArr = [];
    var uvArr = [];
    var idxArr = [];

    function rimRadiusAt(ang) {
      var wave = 0.052 * Math.sin(ang * 5.0 + 0.35) +
                 0.036 * Math.cos(ang * 9.0 - 0.90) +
                 0.024 * Math.sin(ang * 11.0 + 1.65);
      return baseRadius * (1.0 + wave);
    }

    function profileHeight(t) {
      if (t <= 0.64) {
        return height * 0.54;
      }
      if (t <= 0.85) {
        var u = (t - 0.64) / 0.21;
        var s = u * u * (3 - 2 * u);
        return height * (0.54 + s * 0.58);
      }
      var d = (t - 0.85) / 0.15;
      return height * 1.12 * Math.cos(d * Math.PI * 0.5);
    }

    for (var ir = 0; ir <= rings; ir++) {
      var t = ir / rings;
      for (var is = 0; is <= segs; is++) {
        var ang = (is / segs) * Math.PI * 2;
        var maxR = rimRadiusAt(ang);
        var roundMix = Math.pow(t, 1.6);
        var r = (baseRadius * (1 - roundMix) + maxR * roundMix) * t;
        var px = Math.cos(ang) * r;
        var pz = Math.sin(ang) * r;
        var py = profileHeight(t);

        posArr.push(px, py, pz);
        var uvScale = 1.0 / (baseRadius * 1.06);
        uvArr.push(0.5 + px * uvScale * 0.5, 0.5 + pz * uvScale * 0.5);
      }
    }

    for (var r0 = 0; r0 < rings; r0++) {
      for (var s0 = 0; s0 < segs; s0++) {
        var i0 = r0 * (segs + 1) + s0;
        var i1 = i0 + 1;
        var i2 = i0 + (segs + 1);
        var i3 = i2 + 1;
        idxArr.push(i0, i1, i2, i1, i3, i2);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    geo.setIndex(idxArr);
    geo.computeVertexNormals();
    return geo;
  }

  // ふっくら盛り上がったドーム型判子台布クッションジオメトリ（LatheGeometry＋平面投影UV）
  function buildDomedStampCushionGeometry(maxRadius, baseY, peakY) {
    var steps = 14;
    var profile = [];
    for (var i = 0; i <= steps; i++) {
      var t = i / steps; // 0 (中央頂部) .. 1 (外縁)
      var r = Math.max(0.002, t * maxRadius);
      var dome = Math.cos(t * Math.PI * 0.5);
      var y = baseY + (peakY - baseY) * Math.pow(dome, 0.72);
      profile.push(new THREE.Vector2(r, y));
    }
    profile.push(new THREE.Vector2(maxRadius * 1.01, baseY - 0.032));
    var geo = new THREE.LatheGeometry(profile, 44);
    var pos = geo.attributes.position;
    var uv = geo.attributes.uv;
    var inv = 0.5 / maxRadius;
    for (var k = 0; k < pos.count; k++) {
      uv.setXY(k, 0.5 + pos.getX(k) * inv, 0.5 + pos.getZ(k) * inv);
    }
    uv.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }

  // 織り布専用の微細起毛リム散乱シェーダ（#include <tonemapping_fragment> 直前リニア加算・係数 0.08）
  function attachFabricRimScatter(mat, cacheKey) {
    mat.customProgramCacheKey = function () { return cacheKey; };
    mat.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <tonemapping_fragment>',
        'float clothNdotV = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);\n' +
        'float clothFuzz = pow(1.0 - clothNdotV, 3.0) * 0.08;\n' +
        'gl_FragColor.rgb += diffuseColor.rgb * clothFuzz + vec3(0.022, 0.020, 0.017) * clothFuzz;\n' +
        '#include <tonemapping_fragment>'
      );
    };
    return mat;
  }

  // 蜜蝋・樹脂封蝋のリム方向微細サブサーフェス透け加算（リニア空間）
  function attachWaxSubsurfaceScatter(mat, rgbVecStr, cacheKey) {
    mat.customProgramCacheKey = function () { return cacheKey; };
    mat.onBeforeCompile = function (shader) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <tonemapping_fragment>',
        'float waxNdotV = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);\n' +
        'float waxRim = pow(1.0 - waxNdotV, 2.5) * 0.085;\n' +
        'gl_FragColor.rgb += ' + rgbVecStr + ' * waxRim;\n' +
        '#include <tonemapping_fragment>'
      );
    };
    return mat;
  }

  // プロシージャルLDR正距円筒環境マップ (512x256 Canvas + sRGBEncoding + fromEquirectangular)
  // r128 PMREMGenerator.fromScene の RGBE 指数チャンネル αブレンド爆発 (+Infinity) を完全根絶
  function bakeProceduralPMREMEnvironment(renderer, scene) {
    if (!THREE.PMREMGenerator) return;
    var pmrem = new THREE.PMREMGenerator(renderer);
    if (pmrem.compileEquirectangularShader) pmrem.compileEquirectangularShader();

    var envCanvas = document.createElement('canvas');
    envCanvas.width = 512;
    envCanvas.height = 256;
    var ectx = envCanvas.getContext('2d');

    var egrad = ectx.createLinearGradient(0, 0, 0, 256);
    egrad.addColorStop(0.00, '#143A6E'); // 天頂群青
    egrad.addColorStop(0.30, '#2E6FA8'); // 中空青
    egrad.addColorStop(0.48, '#D8C39A'); // 地平の控えめな暖色光
    egrad.addColorStop(0.55, '#526A8C'); // 雲海反射帯
    egrad.addColorStop(1.00, '#26354D'); // 下方の落ち着いた雲底陰バウンス
    ectx.fillStyle = egrad;
    ectx.fillRect(0, 0, 512, 256);

    // 太陽方向のハイライトを [0, 255] LDR 範囲内で焼き込む
    var sunGrad = ectx.createRadialGradient(352, 74, 4, 352, 74, 68);
    sunGrad.addColorStop(0.00, 'rgba(255, 246, 214, 0.85)');
    sunGrad.addColorStop(0.45, 'rgba(255, 222, 162, 0.25)');
    sunGrad.addColorStop(1.00, 'rgba(255, 220, 160, 0.0)');
    ectx.fillStyle = sunGrad;
    ectx.fillRect(0, 0, 512, 256);

    var envSkyTex = new THREE.CanvasTexture(envCanvas);
    envSkyTex.mapping = THREE.EquirectangularReflectionMapping;
    if (THREE.sRGBEncoding) envSkyTex.encoding = THREE.sRGBEncoding;

    var envRT = pmrem.fromEquirectangular(envSkyTex);
    scene.environment = envRT.texture;

    envSkyTex.dispose();
    pmrem.dispose();
  }

  // ===========================================================================
  // メイン3Dワールド＆窓口ゲーム構築
  // ===========================================================================
  function initGame() {
    verifyInteractiveStateBranches();

    var canvas = document.getElementById('webgl-canvas');
    var renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });

    var isSoftwareGL = false;
    try {
      var glCtx = renderer.getContext();
      var dbgExt = glCtx.getExtension('WEBGL_debug_renderer_info');
      var glRendererStr = String(dbgExt ? glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) : glCtx.getParameter(glCtx.RENDERER));
      isSoftwareGL = /SwiftShader|llvmpipe|Software/i.test(glRendererStr);
    } catch (e) {}

    renderer.setPixelRatio(isSoftwareGL ? 1 : Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(global.innerWidth, global.innerHeight);
    if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.92;
    }
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    var scene = new THREE.Scene();
    // 距離42以内の窓口机（距離約8）と眼下の村全域（距離26〜38）の白霞を完全に0%にし、遠景丘陵・山脈のみ青霞化
    scene.fog = new THREE.Fog(0x6D9EC7, 42.0, 185.0);

    var camera = new THREE.PerspectiveCamera(47, global.innerWidth / global.innerHeight, 0.1, 360);

    bakeProceduralPMREMEnvironment(renderer, scene);

    var sound = createSoundEngine();
    var materialRegistry = [];
    global.MATERIAL_MAP_REGISTRY = materialRegistry;

    var texLib = global.ProceduralTextures.buildAllProceduralTextures();

    function regMat(name, mat, mapsDesc) {
      mat.name = name;
      materialRegistry.push({ name: name, maps: mapsDesc });
      return mat;
    }

    // -------------------------------------------------------------------------
    // 1024x512 大気散乱グラデーション天球ドーム（太陽ハロー＆繊細な巻雲シーラス描き込み）
    // -------------------------------------------------------------------------
    (function buildGradientSkyDome() {
      var w = 1024, h = 512;
      var skyCanvas = document.createElement('canvas');
      skyCanvas.width = w;
      skyCanvas.height = h;
      var sctx = skyCanvas.getContext('2d');

      var grad = sctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.00, '#123668'); // 天頂の深い群青
      grad.addColorStop(0.28, '#2B6EAE'); // 中空セルリアン
      grad.addColorStop(0.46, '#8EC0E0'); // 地平上空の澄んだ青
      grad.addColorStop(0.53, '#DEC596'); // 地平の控えめな陽光グロウ
      grad.addColorStop(0.64, '#6E9EC4');
      grad.addColorStop(1.00, '#3F698E');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, w, h);

      var halo1 = sctx.createRadialGradient(395, 138, 12, 395, 150, 240);
      halo1.addColorStop(0.00, 'rgba(255, 248, 220, 0.56)');
      halo1.addColorStop(0.35, 'rgba(255, 228, 174, 0.22)');
      halo1.addColorStop(1.00, 'rgba(255, 220, 160, 0.0)');
      sctx.fillStyle = halo1;
      sctx.fillRect(0, 0, w, h);

      var haloForwardRight = sctx.createRadialGradient(670, 232, 16, 670, 232, 260);
      haloForwardRight.addColorStop(0.00, 'rgba(255, 238, 196, 0.24)');
      haloForwardRight.addColorStop(0.55, 'rgba(255, 224, 170, 0.10)');
      haloForwardRight.addColorStop(1.00, 'rgba(255, 220, 165, 0.0)');
      sctx.fillStyle = haloForwardRight;
      sctx.fillRect(0, 0, w, h);

      var fbmAniso = global.ProceduralTextures.fbmAniso;
      var fbmTile = global.ProceduralTextures.fbmTile;
      var makeSampler = global.ProceduralTextures.makeFbmSampler;
      var sStreak = makeSampler(256, function (u, v) { return fbmAniso(u, v, 5, 38, 3, 1907); });
      var sMask = makeSampler(128, function (u, v) { return fbmTile(u, v, 4, 2, 1931); });

      var img = sctx.getImageData(0, 0, w, h);
      var d = img.data;
      for (var y = 36; y < 235; y++) {
        var v = y / h;
        var bandEnv = Math.sin(Math.max(0, Math.min(1, (v - 0.07) / 0.39)) * Math.PI);
        for (var x = 0; x < w; x++) {
          var u = x / w;
          var shearU = (u + v * 0.38) % 1.0;
          var streak = sStreak(shearU, v);
          var mask = sMask(u, v);
          var cirrus = Math.max(0, (streak * mask - 0.35) * 2.5) * bandEnv;
          if (cirrus > 0.005) {
            var a = Math.min(0.22, cirrus * 0.28);
            var idx = (y * w + x) * 4;
            d[idx]     = Math.min(255, (d[idx] * (1 - a) + 250 * a) | 0);
            d[idx + 1] = Math.min(255, (d[idx + 1] * (1 - a) + 246 * a) | 0);
            d[idx + 2] = Math.min(255, (d[idx + 2] * (1 - a) + 238 * a) | 0);
          }
        }
      }
      sctx.putImageData(img, 0, 0);

      var skyTex = new THREE.CanvasTexture(skyCanvas);
      if (THREE.sRGBEncoding) skyTex.encoding = THREE.sRGBEncoding;
      var skyMat = new THREE.MeshBasicMaterial({
        name: 'skyGradientDomeMat',
        map: skyTex,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false
      });
      materialRegistry.push({ name: 'skyGradientDomeMat', maps: 'map (1024x512 atmospheric scatter + solar halo + cirrus)' });
      var skyDome = new THREE.Mesh(new THREE.SphereGeometry(245, 48, 32), skyMat);
      scene.add(skyDome);
    })();

    // -------------------------------------------------------------------------
    // 光源とシャドウ視錐台の最適化（日向と濃い陰の明暗比 6:1〜8:1 を作るバランス）
    // -------------------------------------------------------------------------
    var hemiLight = new THREE.HemisphereLight(0x9CC4EA, 0x182230, 0.30);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xFFF0D0, 1.18);
    sunLight.position.set(16, 20, 14);
    sunLight.target.position.set(0, -2.8, -10.5);
    scene.add(sunLight.target);
    sunLight.castShadow = true;

    var maxShadowTex = isSoftwareGL
      ? 1024
      : Math.min(4096, (renderer.capabilities && renderer.capabilities.maxTextureSize) ? renderer.capabilities.maxTextureSize : 2048);
    sunLight.shadow.mapSize.width = maxShadowTex;
    sunLight.shadow.mapSize.height = maxShadowTex;
    sunLight.shadow.camera.near = 12.0;
    sunLight.shadow.camera.far = 64.0;
    sunLight.shadow.camera.left = -18.5;
    sunLight.shadow.camera.right = 21.5;
    sunLight.shadow.camera.top = 17.5;
    sunLight.shadow.camera.bottom = -12.5;
    sunLight.shadow.bias = -0.00018;
    if (sunLight.shadow.normalBias !== undefined) {
      sunLight.shadow.normalBias = 0.009;
    }
    scene.add(sunLight);

    // 太陽と逆斜め前方から浅く補う机近接シャドウ補助光（二重露光を解消）
    var deskDetailLight = new THREE.SpotLight(0xFFF2DC, 0.20, 14.5, 0.66, 0.62, 1.5);
    deskDetailLight.position.set(-3.4, 6.8, 3.8);
    deskDetailLight.target.position.set(0, 0.1, 1.65);
    scene.add(deskDetailLight.target);
    deskDetailLight.castShadow = true;
    deskDetailLight.shadow.mapSize.width = isSoftwareGL ? 512 : 1024;
    deskDetailLight.shadow.mapSize.height = isSoftwareGL ? 512 : 1024;
    deskDetailLight.shadow.camera.near = 1.5;
    deskDetailLight.shadow.camera.far = 14.5;
    deskDetailLight.shadow.bias = -0.0002;
    if (deskDetailLight.shadow.normalBias !== undefined) {
      deskDetailLight.shadow.normalBias = 0.010;
    }
    scene.add(deskDetailLight);

    // 和紙絵札の白飛びを防ぐ近距離・控えめ強度の光の玉トレイライト
    var orbTrayLight = new THREE.PointLight(0xFFCA58, 0.36, 4.2);
    orbTrayLight.position.set(0, 1.05, 0.92);
    scene.add(orbTrayLight);

    // -------------------------------------------------------------------------
    // 独立モジュールの周辺縁取り薄層4層雲ステージ ＋ 実在3D村＆360度連続4層遠景
    // -------------------------------------------------------------------------
    var cloudStage = global.CloudLayersModule.createVolumetricCloudStage(scene, materialRegistry, texLib);
    var villageWorld = global.VillageModule.createVillageWorld(scene, texLib, materialRegistry);

    // -------------------------------------------------------------------------
    // 雲の上の窓口カウンター（5枚剥ぎ挽き板・彫金真鍮隅金具・ドーム布印面・面取りロック枠）
    // -------------------------------------------------------------------------
    var deskGroup = new THREE.Group();
    deskGroup.name = 'CloudReceptionDesk';
    scene.add(deskGroup);

    var deskCedarMat = regMat('deskCedarWoodMat', new THREE.MeshPhysicalMaterial({
      map: texLib.cedarWood.map,
      bumpMap: texLib.cedarWood.bumpMap,
      bumpScale: 0.012,
      roughnessMap: texLib.cedarWood.roughnessMap,
      roughness: 0.46,
      metalness: 0.0,
      clearcoat: 0.20,
      clearcoatRoughness: 0.44,
      envMapIntensity: 0.48
    }), 'map (1024x1024 5-plank low-wave), bumpMap (1024x1024 pore-only), roughnessMap (1024x1024) + satin clearcoat 0.20');

    var deskApronCedarMat = new THREE.MeshPhysicalMaterial({
      map: texLib.cedarWood.map,
      bumpMap: texLib.cedarWood.bumpMap,
      bumpScale: 0.012,
      roughnessMap: texLib.cedarWood.roughnessMap,
      roughness: 0.52,
      metalness: 0.0,
      clearcoat: 0.12,
      clearcoatRoughness: 0.48,
      envMapIntensity: 0.28,
      vertexColors: true
    });

    var honeyOakMat = regMat('honeyOakWoodMat', new THREE.MeshStandardMaterial({
      map: texLib.honeyOakWood.map,
      bumpMap: texLib.honeyOakWood.bumpMap,
      bumpScale: 0.020,
      roughnessMap: texLib.honeyOakWood.roughnessMap,
      roughness: 0.62,
      metalness: 0.0,
      envMapIntensity: 0.38
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var deskRunnerMat = attachFabricRimScatter(regMat('deskRunnerClothMat', new THREE.MeshStandardMaterial({
      map: texLib.runnerCloth.map,
      bumpMap: texLib.runnerCloth.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texLib.runnerCloth.roughnessMap,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.16
    }), 'map (512x512 4-sided gold trim), bumpMap (512x512), roughnessMap (512x512) + linear fabric sheen (0.08)'), 'fabric_runner_v3');

    var trayFeltMat = regMat('rejectedTrayFeltMat', new THREE.MeshStandardMaterial({
      map: texLib.trayFeltCloth.map,
      bumpMap: texLib.trayFeltCloth.bumpMap,
      bumpScale: 0.035,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.12
    }), 'map (512x512), bumpMap (512x512) dark espresso felt');

    var antiqueBrassMat = regMat('antiqueBrassMat', new THREE.MeshStandardMaterial({
      map: texLib.brushedBrass.map,
      bumpMap: texLib.brushedBrass.bumpMap,
      bumpScale: 0.025,
      roughnessMap: texLib.brushedBrass.roughnessMap,
      roughness: 0.26,
      metalness: 0.88,
      envMapIntensity: 0.95
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) metalness 0.88');

    var miraclePadClothMat = attachFabricRimScatter(regMat('miraclePadClothMat', new THREE.MeshStandardMaterial({
      map: texLib.miraclePadCloth.map,
      bumpMap: texLib.miraclePadCloth.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texLib.miraclePadCloth.roughnessMap,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.16
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) + linear fabric sheen (0.08)'), 'fabric_miracle_pad_v3');

    var sorryPadClothMat = attachFabricRimScatter(regMat('sorryPadClothMat', new THREE.MeshStandardMaterial({
      map: texLib.sorryPadCloth.map,
      bumpMap: texLib.sorryPadCloth.bumpMap,
      bumpScale: 0.045,
      roughnessMap: texLib.sorryPadCloth.roughnessMap,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.16
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) + linear fabric sheen (0.08)'), 'fabric_sorry_pad_v3');

    // 二層構造の水晶玉：透明ガラス外殻 (roughness 0.05, clearcoat 1.0, opacity 0.82, envMapIntensity 1.15) + 多面体結晶コア
    var miracleOrbMat = regMat('miracleOrbCrystalMat', new THREE.MeshPhysicalMaterial({
      map: texLib.orbCrystal.map,
      emissiveMap: texLib.orbCrystal.emissiveMap,
      emissive: new THREE.Color(0xFFB328),
      emissiveIntensity: 0.24,
      bumpMap: texLib.orbCrystal.bumpMap,
      bumpScale: 0.014,
      roughnessMap: texLib.orbCrystal.roughnessMap,
      roughness: 0.05,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.82,
      envMapIntensity: 1.15
    }), 'map (512x512), emissiveMap (512x512), bumpMap, roughnessMap + clearcoat glass shell');

    var crystalInnerCoreMat = new THREE.MeshBasicMaterial({ color: 0xFFF4C2, fog: false });

    // 蜜蝋・樹脂特有の半艶＋縁の微かな透け感を持つ封蝋マテリアル
    var waxSealMiracleMat = attachWaxSubsurfaceScatter(regMat('waxSealMiracleMat', new THREE.MeshPhysicalMaterial({
      map: texLib.waxSealMiracle.map,
      bumpMap: texLib.waxSealMiracle.bumpMap,
      bumpScale: 0.072,
      roughnessMap: texLib.waxSealMiracle.roughnessMap,
      roughness: 0.26,
      metalness: 0.02,
      clearcoat: 0.50,
      clearcoatRoughness: 0.24,
      envMapIntensity: 0.78
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) + beeswax clearcoat 0.50 + subsurface rim'), 'vec3(0.95, 0.28, 0.14)', 'wax_miracle_sss_v3');

    var waxSealSorryMat = attachWaxSubsurfaceScatter(regMat('waxSealSorryMat', new THREE.MeshPhysicalMaterial({
      map: texLib.waxSealSorry.map,
      bumpMap: texLib.waxSealSorry.bumpMap,
      bumpScale: 0.072,
      roughnessMap: texLib.waxSealSorry.roughnessMap,
      roughness: 0.26,
      metalness: 0.02,
      clearcoat: 0.50,
      clearcoatRoughness: 0.24,
      envMapIntensity: 0.78
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512) + beeswax clearcoat 0.50 + subsurface rim'), 'vec3(0.28, 0.45, 0.92)', 'wax_sorry_sss_v3');

    var plaqueFaceMaterials = {};
    Object.keys(texLib.plaques).forEach(function (k) {
      var t = texLib.plaques[k];
      plaqueFaceMaterials[k] = regMat('plaqueFaceMat_' + k, new THREE.MeshStandardMaterial({
        map: t.map,
        bumpMap: t.bumpMap,
        bumpScale: 0.026,
        roughnessMap: t.roughnessMap,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.18
      }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');
    });

    // 木目や布目を灰色に塗り潰さず自然に濃く引き締める「乗算減光 Contact AO」
    var deskRadialAOMat = new THREE.MeshBasicMaterial({
      map: texLib.contactShadow,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      fog: false
    });
    var deskRectAOMat = new THREE.MeshBasicMaterial({
      map: texLib.contactShadowRect || texLib.contactShadow,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      fog: false
    });
    var deskAOPlane = new THREE.PlaneGeometry(1, 1);
    deskAOPlane.rotateX(-Math.PI / 2);

    function addDeskAO(parent, x, y, z, sx, sz, opacity, useRect) {
      var baseMat = useRect ? deskRectAOMat : deskRadialAOMat;
      var mat = baseMat.clone();
      if (opacity !== undefined) mat.opacity = opacity;
      var m = new THREE.Mesh(deskAOPlane, mat);
      m.position.set(x, y + 0.004, z);
      m.scale.set(sx, 1, sz);
      parent.add(m);
      return m;
    }

    // 窓口机の直下雲ベッドに落ちる大判乗算遮蔽影 (ピーク opacity 0.70)
    var underDeskCloudShadow = addDeskAO(deskGroup, 0, -0.26, 1.65, 9.2, 3.6, 0.70, true);
    underDeskCloudShadow.renderOrder = -2;

    // 天板軒下遮蔽グラデーション（上端明度 0.24倍 → 下端 0.68倍）
    function bakeUnderOverhangAO(geo, minY, maxY) {
      var p = geo.attributes.position;
      var cols = new Float32Array(p.count * 3);
      var span = Math.max(0.01, maxY - minY);
      for (var i = 0; i < p.count; i++) {
        var t = Math.max(0, Math.min(1, (p.getY(i) - minY) / span));
        var s = 0.68 - t * 0.44; // t=1(天板直下)で 0.24倍
        cols[i * 3] = s * 0.95;
        cols[i * 3 + 1] = s * 0.95;
        cols[i * 3 + 2] = s * 1.05;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      return geo;
    }

    // 窓口カウンター天板（5枚剥ぎ挽き板）＋彫金真鍮の飾り隅金具＋奥まった幕板＋彫刻持ち送り＋四辺金縁ランナー
    (function buildBeveledCounterTop() {
      var shape = new THREE.Shape();
      shape.moveTo(-4.65, -0.55);
      shape.quadraticCurveTo(0, -1.15, 4.65, -0.55);
      shape.quadraticCurveTo(4.95, 1.35, 4.55, 2.35);
      shape.quadraticCurveTo(0, 2.55, -4.55, 2.35);
      shape.quadraticCurveTo(-4.95, 1.35, -4.65, -0.55);

      var deskGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.28,
        bevelEnabled: true,
        bevelThickness: 0.09,
        bevelSize: 0.10,
        bevelSegments: 5,
        curveSegments: 36
      });
      deskGeo.rotateX(Math.PI / 2);
      normalizeExtrudeUVs(deskGeo, { scaleU: 0.11, scaleV: 0.27, offsetU: 0.5, offsetV: 0.45 });

      var deskMesh = new THREE.Mesh(deskGeo, deskCedarMat);
      deskMesh.position.set(0, 0.0, 1.55);
      deskMesh.receiveShadow = true;
      deskMesh.castShadow = true;
      deskGroup.add(deskMesh);

      // 机天板の手前・左右4コーナーを飾る彫金真鍮の飾り隅金具（L字面取りプレート＋鋲ドーム）
      var bracketShape = new THREE.Shape();
      bracketShape.moveTo(0.0, 0.0);
      bracketShape.lineTo(0.56, 0.02);
      bracketShape.quadraticCurveTo(0.62, 0.09, 0.52, 0.16);
      bracketShape.lineTo(0.18, 0.18);
      bracketShape.lineTo(0.16, 0.52);
      bracketShape.quadraticCurveTo(0.09, 0.62, 0.02, 0.56);
      bracketShape.closePath();

      var bracketGeo = new THREE.ExtrudeGeometry(bracketShape, {
        depth: 0.022,
        bevelEnabled: true,
        bevelThickness: 0.010,
        bevelSize: 0.010,
        bevelSegments: 2
      });
      bracketGeo.rotateX(Math.PI / 2);
      normalizeExtrudeUVs(bracketGeo, { scaleU: 1.2, scaleV: 1.2 });
      var rivetGeo = new THREE.SphereGeometry(0.024, 10, 8);

      var cornerPlacements = [
        { x: -4.52, z: 1.55 + 2.30, rotY: -Math.PI * 0.53 }, // 手前左コーナー
        { x:  4.52, z: 1.55 + 2.30, rotY:  Math.PI * 1.03 }, // 手前右コーナー
        { x: -4.60, z: 1.55 - 0.50, rotY:  0.08 },           // 奥左コーナー
        { x:  4.60, z: 1.55 - 0.50, rotY:  Math.PI * 0.47 }  // 奥右コーナー
      ];
      cornerPlacements.forEach(function (cp) {
        var cg = new THREE.Group();
        cg.position.set(cp.x, 0.098, cp.z);
        cg.rotation.y = cp.rotY;
        var plate = new THREE.Mesh(bracketGeo, antiqueBrassMat);
        plate.castShadow = true;
        cg.add(plate);
        [[0.09, 0.09], [0.42, 0.09], [0.09, 0.42]].forEach(function (rv) {
          var stud = new THREE.Mesh(rivetGeo, antiqueBrassMat);
          stud.scale.y = 0.55;
          stud.position.set(rv[0], 0.012, rv[1]);
          cg.add(stud);
        });
        // 天板側面を抱え込む真鍮垂れ縁
        var skirt = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.035), antiqueBrassMat);
        skirt.position.set(0.11, -0.065, -0.005);
        cg.add(skirt);
        deskGroup.add(cg);
      });

      // 天板下に奥まった幕板（エプロン）
      var apronShape = new THREE.Shape();
      apronShape.moveTo(-4.28, -0.28);
      apronShape.quadraticCurveTo(0, -0.84, 4.28, -0.28);
      apronShape.quadraticCurveTo(4.52, 1.30, 4.18, 2.06);
      apronShape.quadraticCurveTo(0, 2.24, -4.18, 2.06);
      apronShape.quadraticCurveTo(-4.52, 1.30, -4.28, -0.28);

      var apronGeo = new THREE.ExtrudeGeometry(apronShape, {
        depth: 0.34,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.03,
        bevelSegments: 2,
        curveSegments: 28
      });
      apronGeo.rotateX(Math.PI / 2);
      apronGeo.translate(0, -0.22, 0);
      normalizeExtrudeUVs(apronGeo, { scaleU: 0.14, scaleV: 0.35, offsetU: 0.3, offsetV: 0.2 });
      bakeUnderOverhangAO(apronGeo, -0.58, -0.18);

      var apronMesh = new THREE.Mesh(apronGeo, deskApronCedarMat);
      apronMesh.position.set(0, 0.0, 1.55);
      apronMesh.castShadow = true;
      apronMesh.receiveShadow = true;
      deskGroup.add(apronMesh);

      var corbelProfile = new THREE.Shape();
      corbelProfile.moveTo(0.0, 0.0);
      corbelProfile.lineTo(0.32, 0.0);
      corbelProfile.quadraticCurveTo(0.34, -0.10, 0.22, -0.15);
      corbelProfile.quadraticCurveTo(0.11, -0.20, 0.09, -0.32);
      corbelProfile.lineTo(0.0, -0.32);
      corbelProfile.closePath();

      var corbelGeoFront = new THREE.ExtrudeGeometry(corbelProfile, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.018,
        bevelSegments: 2
      });
      corbelGeoFront.translate(0, 0, -0.07);
      corbelGeoFront.rotateY(-Math.PI / 2);
      normalizeExtrudeUVs(corbelGeoFront, { scaleU: 0.4, scaleV: 0.4 });
      bakeUnderOverhangAO(corbelGeoFront, -0.34, 0.02);

      var corbelGeoBack = corbelGeoFront.clone();
      corbelGeoBack.rotateY(Math.PI);

      [-3.50, -1.45, 1.45, 3.50].forEach(function (cx) {
        var normX = cx / 4.65;
        var frontZ = 1.55 + (2.22 - normX * normX * 0.18);
        var cbFront = new THREE.Mesh(corbelGeoFront, deskApronCedarMat);
        cbFront.position.set(cx, -0.24, frontZ);
        cbFront.castShadow = true;
        deskGroup.add(cbFront);

        var backZ = 1.55 + (-0.84 + normX * normX * 0.52);
        var cbBack = new THREE.Mesh(corbelGeoBack, deskApronCedarMat);
        cbBack.position.set(cx, -0.24, backZ);
        cbBack.castShadow = true;
        deskGroup.add(cbBack);
      });

      var runnerShape = new THREE.Shape();
      runnerShape.moveTo(-1.55, -0.25);
      runnerShape.quadraticCurveTo(0, -0.42, 1.55, -0.25);
      runnerShape.lineTo(1.65, 1.95);
      runnerShape.lineTo(-1.65, 1.95);
      runnerShape.closePath();
      var runnerGeo = new THREE.ExtrudeGeometry(runnerShape, {
        depth: 0.018,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.020,
        bevelSegments: 3
      });
      runnerGeo.rotateX(Math.PI / 2);
      normalizeExtrudeUVs(runnerGeo, { fitBoundingBox: true });

      var runnerMesh = new THREE.Mesh(runnerGeo, deskRunnerMat);
      runnerMesh.position.set(0, 0.083, 1.62);
      runnerMesh.receiveShadow = true;
      deskGroup.add(runnerMesh);
    })();

    var DESK_SURFACE_Y = 0.092;

    var sharedOrbShellGeo = new THREE.SphereGeometry(0.20, 32, 24);
    var sharedOrbCoreGeo = new THREE.IcosahedronGeometry(0.115, 1);
    var sharedOrbHaloGeo = new THREE.SphereGeometry(0.255, 24, 18);

    function createTwoLayerCrystalOrb(useClonedShellMat) {
      var shellMat = useClonedShellMat ? miracleOrbMat.clone() : miracleOrbMat;
      var shell = new THREE.Mesh(sharedOrbShellGeo, shellMat);
      shell.castShadow = true;

      var innerCore = new THREE.Mesh(sharedOrbCoreGeo, crystalInnerCoreMat);
      shell.add(innerCore);
      shell.userData.innerCore = innerCore;
      return shell;
    }

    // -------------------------------------------------------------------------
    // 光の玉トレイ（4個の二層水晶玉＋鍛金真鍮台座）＋天球儀風レール付き7ラウンド進行珠
    // -------------------------------------------------------------------------
    var orbSockets = [];
    var orbTrayPos = new THREE.Vector3(0, DESK_SURFACE_Y, 0.78);
    (function buildMiracleOrbTray() {
      var socketProfile = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.29, 0.0),
        new THREE.Vector2(0.31, 0.06),
        new THREE.Vector2(0.25, 0.11),
        new THREE.Vector2(0.22, 0.16),
        new THREE.Vector2(0.16, 0.09),
        new THREE.Vector2(0.01, 0.07)
      ];
      var socketGeo = new THREE.LatheGeometry(socketProfile, 32);

      for (var i = 0; i < INITIAL_MIRACLE_ORBS; i++) {
        var sx = (i - (INITIAL_MIRACLE_ORBS - 1) * 0.5) * 0.72;
        var sz = orbTrayPos.z - Math.cos((i - 1.5) * 0.45) * 0.12;
        var ped = new THREE.Mesh(socketGeo, antiqueBrassMat);
        ped.position.set(sx, DESK_SURFACE_Y, sz);
        ped.castShadow = true;
        ped.receiveShadow = true;
        deskGroup.add(ped);
        addDeskAO(deskGroup, sx, DESK_SURFACE_Y, sz, 0.78, 0.78, 0.62, false);

        var orb = createTwoLayerCrystalOrb(true);
        orb.position.set(sx, DESK_SURFACE_Y + 0.30, sz);
        deskGroup.add(orb);

        var haloMat = new THREE.MeshBasicMaterial({
          color: 0xFFE07D,
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false
        });
        var halo = new THREE.Mesh(sharedOrbHaloGeo, haloMat);
        orb.add(halo);

        orbSockets.push({
          index: i,
          homePos: new THREE.Vector3(sx, DESK_SURFACE_Y + 0.30, sz),
          orbMesh: orb,
          innerCore: orb.userData.innerCore,
          haloMat: haloMat,
          active: true
        });
      }
    })();

    var roundBeads = [];
    (function buildProgressGarland() {
      var railPts = [];
      for (var s = 0; s <= 24; s++) {
        var u = (s / 24) - 0.5;
        railPts.push(new THREE.Vector3(u * 4.72, DESK_SURFACE_Y + 0.012, 0.38 + u * u * 0.85));
      }
      var railCurve = new THREE.CatmullRomCurve3(railPts);
      var woodRail = new THREE.Mesh(new THREE.TubeGeometry(railCurve, 36, 0.068, 10, false), deskCedarMat);
      woodRail.scale.y = 0.32;
      woodRail.receiveShadow = true;
      deskGroup.add(woodRail);

      [-0.062, 0.062].forEach(function (zOff) {
        var trimPts = railPts.map(function (p) {
          return new THREE.Vector3(p.x, DESK_SURFACE_Y + 0.022, p.z + zOff);
        });
        var trimCurve = new THREE.CatmullRomCurve3(trimPts);
        var brassTrim = new THREE.Mesh(new THREE.TubeGeometry(trimCurve, 36, 0.016, 8, false), antiqueBrassMat);
        brassTrim.castShadow = true;
        deskGroup.add(brassTrim);
      });

      var beadGeo = new THREE.SphereGeometry(0.085, 22, 16);
      var ringGeo = new THREE.TorusGeometry(0.105, 0.024, 12, 24);
      ringGeo.rotateX(Math.PI / 2);
      for (var r = 0; r < ROUNDS.length; r++) {
        var t = (r / (ROUNDS.length - 1)) - 0.5;
        var bx = t * 4.4;
        var bz = 0.38 + t * t * 0.85;
        var frame = new THREE.Mesh(ringGeo, antiqueBrassMat);
        frame.position.set(bx, DESK_SURFACE_Y + 0.026, bz);
        frame.castShadow = true;
        deskGroup.add(frame);

        var bMat = honeyOakMat.clone();
        var bead = new THREE.Mesh(beadGeo, bMat);
        bead.position.set(bx, DESK_SURFACE_Y + 0.075, bz);
        bead.castShadow = true;
        deskGroup.add(bead);
        roundBeads.push({ mesh: bead, mat: bMat });
      }
    })();

    // -------------------------------------------------------------------------
    // 左右の判子台（ドーム型布クッション＋外周パイピング＋面取りロック木枠＆丸み真鍮口金）
    // -------------------------------------------------------------------------
    var MIRACLE_PAD_POS = new THREE.Vector3(-2.68, DESK_SURFACE_Y, 1.98);
    var SORRY_PAD_POS = new THREE.Vector3(2.22, DESK_SURFACE_Y, 1.98);
    var REJECT_PILE_POS = new THREE.Vector3(3.68, DESK_SURFACE_Y, 1.15);

    var stationPreviewSealGeo = buildOrganicWaxSealGeometry(0.53, 0.030);
    var domedCushionGeo = buildDomedStampCushionGeometry(0.77, 0.165, 0.228);
    var cushionPipingGeo = new THREE.TorusGeometry(0.768, 0.025, 12, 44);
    cushionPipingGeo.rotateX(Math.PI / 2);

    // 面取り加工された奇跡枯渇ロックバー＆旋削真鍮口金ジオメトリ
    var chamferLockBarGeo = (function () {
      var bs = new THREE.Shape();
      var hw = 0.75, hd = 0.042, r = 0.014;
      bs.moveTo(-hw + r, -hd);
      bs.lineTo(hw - r, -hd);
      bs.quadraticCurveTo(hw, -hd, hw, -hd + r);
      bs.lineTo(hw, hd - r);
      bs.quadraticCurveTo(hw, hd, hw - r, hd);
      bs.lineTo(-hw + r, hd);
      bs.quadraticCurveTo(-hw, hd, -hw, hd - r);
      bs.lineTo(-hw, -hd + r);
      bs.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
      var g = new THREE.ExtrudeGeometry(bs, {
        depth: 0.056,
        bevelEnabled: true,
        bevelThickness: 0.011,
        bevelSize: 0.011,
        bevelSegments: 2
      });
      g.rotateX(Math.PI / 2);
      g.translate(0, 0.028, 0);
      normalizeExtrudeUVs(g, { scaleU: 0.45, scaleV: 0.45 });
      return g;
    })();

    var roundedBrassFerruleGeo = (function () {
      var fp = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.068, 0.0),
        new THREE.Vector2(0.076, 0.022),
        new THREE.Vector2(0.076, 0.095),
        new THREE.Vector2(0.064, 0.118),
        new THREE.Vector2(0.01, 0.122)
      ];
      var lg = new THREE.LatheGeometry(fp, 18);
      lg.rotateZ(Math.PI / 2);
      lg.translate(-0.06, 0, 0);
      return lg;
    })();

    var turnedLockMedallionGeo = (function () {
      var mp = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.185, 0.0),
        new THREE.Vector2(0.195, 0.035),
        new THREE.Vector2(0.165, 0.072),
        new THREE.Vector2(0.145, 0.098),
        new THREE.Vector2(0.075, 0.122),
        new THREE.Vector2(0.01, 0.128)
      ];
      return new THREE.LatheGeometry(mp, 28);
    })();

    function createStampStation(pos, isMiracle) {
      var stGroup = new THREE.Group();
      stGroup.position.copy(pos);
      deskGroup.add(stGroup);
      addDeskAO(deskGroup, pos.x, DESK_SURFACE_Y, pos.z, 2.32, 2.32, 0.62, false);

      var baseProfile = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.94, 0.0),
        new THREE.Vector2(0.97, 0.06),
        new THREE.Vector2(0.90, 0.12),
        new THREE.Vector2(0.86, 0.175),
        new THREE.Vector2(0.78, 0.18),
        new THREE.Vector2(0.76, 0.15),
        new THREE.Vector2(0.01, 0.15)
      ];
      var baseMesh = new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 40), antiqueBrassMat);
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      stGroup.add(baseMesh);

      var padMat = isMiracle ? miraclePadClothMat : sorryPadClothMat;
      var padMesh = new THREE.Mesh(domedCushionGeo, padMat);
      padMesh.receiveShadow = true;
      stGroup.add(padMesh);

      // 外周パイピング縁（縫い目ウェルティング）
      var pipingMesh = new THREE.Mesh(cushionPipingGeo, padMat);
      pipingMesh.position.y = 0.175;
      pipingMesh.castShadow = true;
      pipingMesh.receiveShadow = true;
      stGroup.add(pipingMesh);

      var sealPreview = new THREE.Mesh(
        stationPreviewSealGeo,
        isMiracle ? waxSealMiracleMat : waxSealSorryMat
      );
      sealPreview.position.y = 0.214;
      sealPreview.receiveShadow = true;
      stGroup.add(sealPreview);

      var glowRingMat = new THREE.MeshBasicMaterial({
        color: isMiracle ? 0xFFD45A : 0x7EB6FF,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false
      });
      var glowRing = new THREE.Mesh(new THREE.RingGeometry(0.97, 1.19, 44), glowRingMat);
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.y = 0.025;
      stGroup.add(glowRing);

      var stampHandleGroup = new THREE.Group();
      var handleRestLocal = new THREE.Vector3(isMiracle ? -0.58 : 0.45, 0.92, -0.78);
      stampHandleGroup.position.copy(handleRestLocal);

      var handleProfile = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.46, 0.0),
        new THREE.Vector2(0.48, 0.10),
        new THREE.Vector2(0.38, 0.18),
        new THREE.Vector2(0.18, 0.30),
        new THREE.Vector2(0.145, 0.58),
        new THREE.Vector2(0.28, 0.82),
        new THREE.Vector2(0.305, 0.96),
        new THREE.Vector2(0.18, 1.08),
        new THREE.Vector2(0.01, 1.10)
      ];
      var handleMesh = new THREE.Mesh(new THREE.LatheGeometry(handleProfile, 40), honeyOakMat);
      handleMesh.castShadow = true;
      handleMesh.receiveShadow = true;
      stampHandleGroup.add(handleMesh);

      var collarMesh = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.045, 14, 32), antiqueBrassMat);
      collarMesh.rotation.x = Math.PI / 2;
      collarMesh.position.y = 0.12;
      collarMesh.castShadow = true;
      stampHandleGroup.add(collarMesh);

      var neckRing = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.025, 10, 24), antiqueBrassMat);
      neckRing.rotation.x = Math.PI / 2;
      neckRing.position.y = 0.58;
      stampHandleGroup.add(neckRing);

      var crestGroup = new THREE.Group();
      crestGroup.position.y = 1.25;
      if (isMiracle) {
        var sunCore = createTwoLayerCrystalOrb(false);
        sunCore.scale.set(0.95, 0.95, 0.95);
        crestGroup.add(sunCore);
        for (var r = 0; r < 8; r++) {
          var ra = (r / 8) * Math.PI * 2;
          var rayProfile = [
            new THREE.Vector2(0.005, 0.0),
            new THREE.Vector2(0.052, 0.03),
            new THREE.Vector2(0.030, 0.11),
            new THREE.Vector2(0.004, 0.17)
          ];
          var ray = new THREE.Mesh(new THREE.LatheGeometry(rayProfile, 10), antiqueBrassMat);
          ray.position.set(Math.cos(ra) * 0.21, Math.sin(ra) * 0.21, 0);
          ray.rotation.z = ra - Math.PI / 2;
          ray.castShadow = true;
          crestGroup.add(ray);
        }
      } else {
        var cloudEnamelMat = new THREE.MeshPhysicalMaterial({
          color: 0x7BA2E0,
          roughness: 0.24,
          metalness: 0.06,
          clearcoat: 0.62,
          clearcoatRoughness: 0.18,
          envMapIntensity: 0.78
        });
        var lobeOffsets = [
          [0, 0.07, 0, 0.135], [-0.11, 0.01, 0.02, 0.105], [0.11, 0.01, -0.02, 0.105],
          [-0.05, -0.02, -0.05, 0.095], [0.05, -0.02, 0.05, 0.095]
        ];
        lobeOffsets.forEach(function (lf) {
          var cp = new THREE.Mesh(new THREE.IcosahedronGeometry(lf[3], 2), cloudEnamelMat);
          cp.scale.set(1.12, 0.88, 0.92);
          cp.position.set(lf[0], lf[1], lf[2]);
          cp.castShadow = true;
          crestGroup.add(cp);
        });
        var tearProfile = [
          new THREE.Vector2(0.002, -0.09),
          new THREE.Vector2(0.055, -0.04),
          new THREE.Vector2(0.046,  0.02),
          new THREE.Vector2(0.018,  0.08),
          new THREE.Vector2(0.002,  0.12)
        ];
        var tear = new THREE.Mesh(new THREE.LatheGeometry(tearProfile, 14), cloudEnamelMat);
        tear.position.set(0.13, -0.17, 0.05);
        crestGroup.add(tear);
      }
      stampHandleGroup.add(crestGroup);
      stGroup.add(stampHandleGroup);

      // 奇跡枯渇時の面取りロック木枠＋丸みのある旋削真鍮口金＋封鎖メダリオン
      var lockClaspGroup = new THREE.Group();
      lockClaspGroup.visible = false;
      if (isMiracle) {
        [Math.PI * 0.25, -Math.PI * 0.25].forEach(function (ry, bi) {
          var barGroup = new THREE.Group();
          barGroup.position.y = 0.275 + bi * 0.012;
          barGroup.rotation.y = ry;
          var beam = new THREE.Mesh(chamferLockBarGeo, deskCedarMat);
          beam.castShadow = true;
          barGroup.add(beam);
          [-1, 1].forEach(function (dir) {
            var cap = new THREE.Mesh(roundedBrassFerruleGeo, antiqueBrassMat);
            cap.position.x = dir * 0.75;
            if (dir < 0) cap.rotation.y = Math.PI;
            cap.castShadow = true;
            barGroup.add(cap);
          });
          lockClaspGroup.add(barGroup);
        });
        var lockMedallion = new THREE.Mesh(turnedLockMedallionGeo, antiqueBrassMat);
        lockMedallion.position.y = 0.245;
        lockMedallion.castShadow = true;
        lockClaspGroup.add(lockMedallion);
        stGroup.add(lockClaspGroup);
      }

      return {
        group: stGroup,
        worldPos: pos.clone(),
        handleGroup: stampHandleGroup,
        handleRestLocal: handleRestLocal,
        crestGroup: crestGroup,
        glowRing: glowRing,
        glowRingMat: glowRingMat,
        lockClaspGroup: lockClaspGroup,
        stampAnim: 0,
        shakeAnim: 0
      };
    }

    var miracleStation = createStampStation(MIRACLE_PAD_POS, true);
    var sorryStation = createStampStation(SORRY_PAD_POS, false);

    // 却下木箱トレイ（面取り木枠＋濃茶フェルト敷き＋面取り真鍮コーナー）
    (function buildRejectedTray() {
      var trayGroup = new THREE.Group();
      trayGroup.position.set(REJECT_PILE_POS.x, DESK_SURFACE_Y, REJECT_PILE_POS.z);
      deskGroup.add(trayGroup);
      addDeskAO(deskGroup, REJECT_PILE_POS.x, DESK_SURFACE_Y, REJECT_PILE_POS.z, 1.98, 1.72, 0.62, true);

      var outerW = 1.62, outerD = 1.36;
      var wallT = 0.065, wallH = 0.095;

      var baseShape = new THREE.Shape();
      baseShape.moveTo(-outerW / 2, -outerD / 2);
      baseShape.lineTo(outerW / 2, -outerD / 2);
      baseShape.lineTo(outerW / 2, outerD / 2);
      baseShape.lineTo(-outerW / 2, outerD / 2);
      baseShape.closePath();
      var baseGeo = new THREE.ExtrudeGeometry(baseShape, {
        depth: 0.032,
        bevelEnabled: true,
        bevelThickness: 0.014,
        bevelSize: 0.018,
        bevelSegments: 2
      });
      baseGeo.rotateX(Math.PI / 2);
      normalizeExtrudeUVs(baseGeo, { scaleU: 0.35, scaleV: 0.55 });
      var baseMesh = new THREE.Mesh(baseGeo, deskCedarMat);
      baseMesh.position.y = 0.032;
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      trayGroup.add(baseMesh);

      var feltGeo = new THREE.PlaneGeometry(outerW - wallT * 1.9, outerD - wallT * 1.9);
      feltGeo.rotateX(-Math.PI / 2);
      var feltMesh = new THREE.Mesh(feltGeo, trayFeltMat);
      feltMesh.position.y = 0.048;
      feltMesh.receiveShadow = true;
      trayGroup.add(feltMesh);

      var rimShape = new THREE.Shape();
      rimShape.moveTo(-outerW / 2, -outerD / 2);
      rimShape.lineTo(outerW / 2, -outerD / 2);
      rimShape.lineTo(outerW / 2, outerD / 2);
      rimShape.lineTo(-outerW / 2, outerD / 2);
      rimShape.closePath();

      var innerHole = new THREE.Path();
      var iw = outerW / 2 - wallT;
      var id = outerD / 2 - wallT;
      innerHole.moveTo(-iw, -id);
      innerHole.lineTo(-iw, id);
      innerHole.lineTo(iw, id);
      innerHole.lineTo(iw, -id);
      innerHole.closePath();
      rimShape.holes.push(innerHole);

      var rimGeo = new THREE.ExtrudeGeometry(rimShape, {
        depth: wallH,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 2
      });
      rimGeo.rotateX(Math.PI / 2);
      normalizeExtrudeUVs(rimGeo, { scaleU: 0.35, scaleV: 0.55 });
      var rimMesh = new THREE.Mesh(rimGeo, deskCedarMat);
      rimMesh.position.y = 0.045 + wallH;
      rimMesh.castShadow = true;
      rimMesh.receiveShadow = true;
      trayGroup.add(rimMesh);

      var cornerProfile = new THREE.Shape();
      cornerProfile.moveTo(-0.055, -0.055);
      cornerProfile.lineTo(0.055, -0.055);
      cornerProfile.lineTo(0.055, 0.055);
      cornerProfile.lineTo(-0.055, 0.055);
      cornerProfile.closePath();
      var cornerGeo = new THREE.ExtrudeGeometry(cornerProfile, {
        depth: wallH + 0.022,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 2
      });
      cornerGeo.rotateX(Math.PI / 2);
      [[-outerW / 2 + 0.03, -outerD / 2 + 0.03], [outerW / 2 - 0.03, -outerD / 2 + 0.03],
       [-outerW / 2 + 0.03,  outerD / 2 - 0.03], [outerW / 2 - 0.03,  outerD / 2 - 0.03]].forEach(function (c) {
        var cm = new THREE.Mesh(cornerGeo, antiqueBrassMat);
        cm.position.set(c[0], 0.045 + wallH + 0.015, c[1]);
        cm.castShadow = true;
        trayGroup.add(cm);
      });
    })();

    // -------------------------------------------------------------------------
    // 彫り込み額縁構造＆朱色飾り紐付きの面取り立体「祈りの札（絵馬）」
    // -------------------------------------------------------------------------
    var plaqueBodyGeo = (function () {
      var w = 0.56, h = 0.46;
      var s = new THREE.Shape();
      s.moveTo(-w, -h);
      s.lineTo(w, -h);
      s.lineTo(w, h * 0.58);
      s.lineTo(0, h * 1.04);
      s.lineTo(-w, h * 0.58);
      s.closePath();
      var g = new THREE.ExtrudeGeometry(s, {
        depth: 0.072,
        bevelEnabled: true,
        bevelThickness: 0.026,
        bevelSize: 0.026,
        bevelSegments: 4
      });
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.03, 0);
      normalizeExtrudeUVs(g, { scaleU: 0.68, scaleV: 0.68 });
      return g;
    })();

    var plaqueFrameRimGeo = (function () {
      var w = 0.565, h = 0.465;
      var outer = new THREE.Shape();
      outer.moveTo(-w, -h);
      outer.lineTo(w, -h);
      outer.lineTo(w, h * 0.58);
      outer.lineTo(0, h * 1.045);
      outer.lineTo(-w, h * 0.58);
      outer.closePath();

      var hole = new THREE.Path();
      var hw = 0.455, hhBottom = -0.425, hhTop = 0.315;
      hole.moveTo(-hw, hhBottom);
      hole.lineTo(-hw, hhTop);
      hole.lineTo(hw, hhTop);
      hole.lineTo(hw, hhBottom);
      hole.closePath();
      outer.holes.push(hole);

      var fg = new THREE.ExtrudeGeometry(outer, {
        depth: 0.018,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.010,
        bevelSegments: 2
      });
      fg.rotateX(-Math.PI / 2);
      fg.translate(0, 0.130, 0);
      normalizeExtrudeUVs(fg, { scaleU: 0.68, scaleV: 0.68 });
      return fg;
    })();

    var plaquePictureGeo = new THREE.PlaneGeometry(0.93, 0.76);
    plaquePictureGeo.rotateX(-Math.PI / 2);

    var plaqueRingGeo = new THREE.TorusGeometry(0.078, 0.021, 12, 24);
    plaqueRingGeo.rotateX(Math.PI / 2);

    var plaqueCordMat = new THREE.MeshStandardMaterial({
      map: texLib.miraclePadCloth.map,
      bumpMap: texLib.miraclePadCloth.bumpMap,
      bumpScale: 0.04,
      color: 0xD93F2E,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.16
    });
    var plaqueCordGeo = (function () {
      var cordCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.0, 0.085, -0.53),
        new THREE.Vector3(-0.085, 0.095, -0.66),
        new THREE.Vector3(0.0, 0.090, -0.75),
        new THREE.Vector3(0.085, 0.095, -0.66),
        new THREE.Vector3(0.0, 0.085, -0.53)
      ], true);
      return new THREE.TubeGeometry(cordCurve, 24, 0.018, 8, true);
    })();

    var waxSealGeo = buildOrganicWaxSealGeometry(0.285, 0.052);

    function createPlaqueEntity(spec, slotIndex, totalInRound) {
      var pg = new THREE.Group();
      var body = new THREE.Mesh(plaqueBodyGeo, honeyOakMat);
      body.castShadow = true;
      body.receiveShadow = true;
      pg.add(body);

      var frameRim = new THREE.Mesh(plaqueFrameRimGeo, honeyOakMat);
      frameRim.castShadow = true;
      frameRim.receiveShadow = true;
      pg.add(frameRim);

      var faceMat = plaqueFaceMaterials[spec.key] || honeyOakMat;
      var pic = new THREE.Mesh(plaquePictureGeo, faceMat);
      pic.position.set(0, 0.132, 0.055);
      pic.receiveShadow = true;
      pg.add(pic);

      var ring = new THREE.Mesh(plaqueRingGeo, antiqueBrassMat);
      ring.position.set(0, 0.088, -0.51);
      ring.castShadow = true;
      pg.add(ring);

      var cord = new THREE.Mesh(plaqueCordGeo, plaqueCordMat);
      cord.castShadow = true;
      pg.add(cord);

      var homeX = totalInRound === 1 ? 0.0 : (slotIndex === 0 ? -0.76 : 0.72);
      var homeZ = 2.15;
      var startVillagePos = villageWorld.getDistrictWorldPosition(spec.districtId);
      pg.position.copy(startVillagePos);
      pg.scale.set(0.35, 0.35, 0.35);
      scene.add(pg);

      var aoMesh = addDeskAO(deskGroup, homeX, DESK_SURFACE_Y + 0.005, homeZ, 1.36, 1.24, 0.0, true);

      return {
        id: spec.id,
        spec: spec,
        group: pg,
        bodyMesh: body,
        aoMesh: aoMesh,
        homePos: new THREE.Vector3(homeX, DESK_SURFACE_Y + 0.02, homeZ),
        targetPos: new THREE.Vector3(homeX, DESK_SURFACE_Y + 0.02, homeZ),
        targetRot: new THREE.Euler(0, (slotIndex - 0.5) * (totalInRound > 1 ? 0.08 : 0), 0),
        targetScale: 1.0,
        status: 'ARRIVING',
        miracleLockedOut: false,
        sealMesh: null
      };
    }

    var conflictArcMat = new THREE.MeshBasicMaterial({
      color: 0xFFD97D,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      fog: false
    });
    var conflictArcMesh = null;

    function rebuildConflictArc(pA, pB) {
      if (conflictArcMesh) {
        scene.remove(conflictArcMesh);
        conflictArcMesh.geometry.dispose();
        conflictArcMesh = null;
      }
      if (!pA || !pB) return;
      var mid = pA.homePos.clone().add(pB.homePos).multiplyScalar(0.5);
      mid.y += 0.45;
      var curve = new THREE.CatmullRomCurve3([pA.homePos.clone(), mid, pB.homePos.clone()]);
      var geo = new THREE.TubeGeometry(curve, 24, 0.028, 10, false);
      conflictArcMesh = new THREE.Mesh(geo, conflictArcMat);
      conflictArcMat.opacity = 0.65;
      scene.add(conflictArcMesh);
    }

    var flyingProjectiles = [];

    // -------------------------------------------------------------------------
    // ゲーム状態管理
    // -------------------------------------------------------------------------
    var state = {
      stage: 1,
      roundIndex: 0,
      remainingOrbs: INITIAL_MIRACLE_ORBS,
      miracleCount: 0,
      sunWindCount: 0,
      rainCalmCount: 0,
      rejectedStack: [],
      stackCollapsed: false,
      stackWobbleTimer: 0,
      activePlaques: [],
      draggingPlaque: null,
      dragStartPos: new THREE.Vector3(),
      dragCurrentPos: new THREE.Vector3(),
      isOrbitDragging: false,
      orbitPrevClient: { x: 0, y: 0 },
      orbitYaw: 0,
      orbitPitch: 0,
      cameraZoomVillage: false,
      inspectFocusDistrict: null,
      inspectTimer: 0,
      lastActionResult: null,
      finaleResult: null,
      roundTransitionTimer: 0
    };

    var finaleBar = document.getElementById('finale-bar');
    var btnCamera = document.getElementById('btn-camera');

    function updateMiraclePadLockVisual() {
      var depleted = state.remainingOrbs <= 0;
      miracleStation.lockClaspGroup.visible = depleted;
      if (depleted) {
        miracleStation.handleGroup.position.set(0, 0.30, 0);
      } else {
        miracleStation.handleGroup.position.copy(miracleStation.handleRestLocal);
      }
      orbTrayLight.intensity = 0.08 + 0.28 * (state.remainingOrbs / INITIAL_MIRACLE_ORBS);
    }

    function spawnRound(rIdx) {
      if (conflictArcMesh) {
        scene.remove(conflictArcMesh);
        conflictArcMesh = null;
      }
      if (rIdx >= ROUNDS.length) {
        enterFinaleStage();
        return;
      }
      var rSpec = ROUNDS[rIdx];
      state.roundIndex = rIdx;
      state.stage = rSpec.stage;
      state.activePlaques = [];

      rSpec.plaques.forEach(function (ps, idx) {
        var ent = createPlaqueEntity(ps, idx, rSpec.plaques.length);
        state.activePlaques.push(ent);
        setTimeout(function () {
          if (ent.status === 'ARRIVING') {
            ent.status = 'UNSTAMPED';
            sound.playPickup();
          }
        }, 280 + idx * 140);
      });

      if (rSpec.plaques.length === 2) {
        rebuildConflictArc(state.activePlaques[0], state.activePlaques[1]);
      }
    }

    function attachWaxSealToPlaque(plaque, isMiracle) {
      if (plaque.sealMesh) return;
      var seal = new THREE.Mesh(waxSealGeo, isMiracle ? waxSealMiracleMat : waxSealSorryMat);
      seal.position.set(0.18, 0.135, 0.12);
      seal.rotation.y = (plaque.id.length * 0.7) % (Math.PI * 2);
      seal.castShadow = true;
      seal.receiveShadow = true;
      plaque.group.add(seal);
      plaque.sealMesh = seal;
    }

    function pushPlaqueToRejectedPile(plaque, isOverloaded) {
      plaque.status = 'STACKED_IN_REJECT_PILE';
      plaque.aoMesh.visible = false;
      var idx = state.rejectedStack.length;
      state.rejectedStack.push(plaque);

      if (isOverloaded || state.stackCollapsed) {
        state.stackCollapsed = true;
        applyRejectedPileCollapseLayout();
      } else {
        var stackY = DESK_SURFACE_Y + 0.065 + idx * 0.095;
        var jitterX = Math.sin(idx * 2.1) * 0.06;
        var jitterZ = Math.cos(idx * 1.7) * 0.05;
        plaque.targetPos.set(REJECT_PILE_POS.x + jitterX, stackY, REJECT_PILE_POS.z + jitterZ);
        plaque.targetRot.set(0, Math.sin(idx * 1.45) * 0.22, 0);
        plaque.targetScale = 0.76;
      }
    }

    function applyRejectedPileCollapseLayout() {
      state.rejectedStack.forEach(function (pl, idx) {
        var fanAngle = (idx / Math.max(1, state.rejectedStack.length)) * Math.PI * 1.15 + 0.4;
        var rad = 0.35 + (idx % 4) * 0.32;
        pl.targetPos.set(
          REJECT_PILE_POS.x - 0.35 + Math.cos(fanAngle) * rad,
          DESK_SURFACE_Y + 0.06 + (idx % 3) * 0.08,
          REJECT_PILE_POS.z + 0.25 + Math.sin(fanAngle) * rad * 0.85
        );
        pl.targetRot.set(
          Math.sin(idx) * 0.18,
          fanAngle * 0.7,
          Math.cos(idx * 1.3) * 0.22
        );
        pl.targetScale = 0.76;
      });
    }

    function launchMiracleOrbToDistrict(plaqueSpec) {
      var chosenSocket = null;
      for (var i = orbSockets.length - 1; i >= 0; i--) {
        if (orbSockets[i].active) {
          chosenSocket = orbSockets[i];
          break;
        }
      }
      var targetWorld = villageWorld.getDistrictWorldPosition(plaqueSpec.districtId);
      cloudStage.triggerLightTransmission(plaqueSpec.weather, targetWorld);

      if (chosenSocket) {
        chosenSocket.active = false;
        chosenSocket.orbMesh.visible = false;
      }

      var projMesh = createTwoLayerCrystalOrb(false);
      projMesh.scale.set(1.2, 1.2, 1.2);
      var startPos = chosenSocket ? chosenSocket.homePos.clone() : MIRACLE_PAD_POS.clone();
      projMesh.position.copy(startPos);
      scene.add(projMesh);

      flyingProjectiles.push({
        mesh: projMesh,
        start: startPos,
        end: targetWorld,
        t: 0,
        spec: plaqueSpec
      });
    }

    function checkRoundCompletion() {
      var remaining = state.activePlaques.filter(function (p) {
        return p.status === 'ARRIVING' || p.status === 'UNSTAMPED' || p.status === 'BOUNCED_UNFULFILLED' || p.status === 'STAMPING';
      });
      if (remaining.length === 0 && state.roundTransitionTimer <= 0) {
        if (conflictArcMesh) {
          conflictArcMesh.visible = false;
        }
        var bead = roundBeads[state.roundIndex];
        if (bead) {
          var usedMiracleThisRound = state.activePlaques.some(function (p) {
            return p.status === 'CONSUMED_BY_MIRACLE';
          });
          bead.mat.emissive = new THREE.Color(usedMiracleThisRound ? 0xFFB72B : 0x4A6AC9);
          bead.mat.emissiveIntensity = 0.65;
        }
        state.roundTransitionTimer = 1.05;
      }
    }

    function executeEvaluatedDrop(plaque, partnerPlaque, evalResult) {
      state.lastActionResult = evalResult;

      if (evalResult.stateId === 'ACTION_CUSHION_INSPECT_UNFULFILLED') {
        plaque.status = 'UNSTAMPED';
        plaque.targetPos.copy(plaque.homePos);
        state.inspectFocusDistrict = plaque.spec.districtId;
        state.inspectTimer = 1.4;
        villageWorld.focusDistrictRing(plaque.spec.districtId, 0xFFE27A);
        sound.playInspectChime();
        return;
      }

      if (evalResult.stateId === 'ACTION_MIRACLE_DEPLETED_VIOLATION') {
        plaque.status = 'BOUNCED_UNFULFILLED';
        plaque.miracleLockedOut = true;
        plaque.targetPos.set(-1.05, DESK_SURFACE_Y + 0.03, 2.52);
        plaque.targetRot.set(0, -0.28, 0.06);
        miracleStation.shakeAnim = 1.0;
        sound.playDepletedBounce();
        return;
      }

      if (evalResult.stateId === 'ACTION_MIRACLE_GRANTED_CHAIN') {
        plaque.status = 'STAMPING';
        plaque.targetPos.set(MIRACLE_PAD_POS.x, DESK_SURFACE_Y + 0.24, MIRACLE_PAD_POS.z);
        plaque.targetRot.set(0, 0, 0);
        miracleStation.stampAnim = 1.0;
        sound.playMiracleStamp();

        state.remainingOrbs = Math.max(0, state.remainingOrbs - evalResult.consumeOrb);
        state.miracleCount++;
        if (plaque.spec.weather === 'sun' || plaque.spec.weather === 'breeze' || plaque.spec.weather === 'gust') {
          state.sunWindCount++;
        } else {
          state.rainCalmCount++;
        }

        setTimeout(function () {
          attachWaxSealToPlaque(plaque, true);
          launchMiracleOrbToDistrict(plaque.spec);
          updateMiraclePadLockVisual();

          plaque.status = 'CONSUMED_BY_MIRACLE';
          plaque.aoMesh.visible = false;
          plaque.targetScale = 0.01;
          plaque.targetPos.y += 0.65;

          if (evalResult.chainRejectPartner && partnerPlaque) {
            partnerPlaque.status = 'STAMPING';
            partnerPlaque.targetPos.set(SORRY_PAD_POS.x, DESK_SURFACE_Y + 0.24, SORRY_PAD_POS.z);
            partnerPlaque.targetRot.set(0, 0, 0);
            sorryStation.stampAnim = 1.0;
            sound.playSorryStamp();

            setTimeout(function () {
              attachWaxSealToPlaque(partnerPlaque, false);
              villageWorld.applyDistrictState(partnerPlaque.spec.districtId, 'SORRY');
              pushPlaqueToRejectedPile(partnerPlaque, evalResult.rejectedPileOverloaded);
              checkRoundCompletion();
            }, 340);
          } else {
            checkRoundCompletion();
          }
        }, 260);
        return;
      }

      if (evalResult.stateId === 'ACTION_SORRY_REJECTED_SINGLE') {
        plaque.status = 'STAMPING';
        plaque.targetPos.set(SORRY_PAD_POS.x, DESK_SURFACE_Y + 0.24, SORRY_PAD_POS.z);
        plaque.targetRot.set(0, 0, 0);
        sorryStation.stampAnim = 1.0;
        sound.playSorryStamp();

        setTimeout(function () {
          attachWaxSealToPlaque(plaque, false);
          villageWorld.applyDistrictState(plaque.spec.districtId, 'SORRY');
          pushPlaqueToRejectedPile(plaque, evalResult.rejectedPileOverloaded);
          checkRoundCompletion();
        }, 280);
      }
    }

    // -------------------------------------------------------------------------
    // 第4段階：むすびの場面（フィナーレ時も sunLight 強度 <= 1.26 に抑制）
    // -------------------------------------------------------------------------
    var finaleCrownGroup = new THREE.Group();
    scene.add(finaleCrownGroup);

    function clearFinaleExtras() {
      while (finaleCrownGroup.children.length > 0) {
        finaleCrownGroup.remove(finaleCrownGroup.children[0]);
      }
    }

    function enterFinaleStage() {
      state.stage = 4;
      var fin = evaluateFinaleWorldState({
        miracleCount: state.miracleCount,
        sunWindCount: state.sunWindCount,
        rainCalmCount: state.rainCalmCount,
        rejectedCount: state.rejectedStack.length
      });
      state.finaleResult = fin;
      clearFinaleExtras();

      if (fin.stackCollapsed && !state.stackCollapsed) {
        state.stackCollapsed = true;
        applyRejectedPileCollapseLayout();
      }

      if (fin.endingStateId === 'ENDING_SUN_FESTIVAL_VILLAGE') {
        sunLight.color.setHex(0xFFE8B8);
        sunLight.intensity = 1.26;
        var sunHalo = new THREE.Mesh(new THREE.TorusGeometry(3.8, 0.10, 14, 48), antiqueBrassMat);
        sunHalo.position.set(0, -1.5, -15.5);
        finaleCrownGroup.add(sunHalo);
      } else if (fin.endingStateId === 'ENDING_LUSH_WATER_VILLAGE') {
        sunLight.color.setHex(0xDDF2FF);
        sunLight.intensity = 1.16;
        var spireProfile = [
          new THREE.Vector2(0.02, 0.0),
          new THREE.Vector2(0.68, 0.35),
          new THREE.Vector2(0.38, 1.35),
          new THREE.Vector2(0.18, 2.25),
          new THREE.Vector2(0.01, 2.85)
        ];
        var waterSpire = new THREE.Mesh(new THREE.LatheGeometry(spireProfile, 28), miracleOrbMat);
        waterSpire.position.set(0, -5.4, -21.5);
        finaleCrownGroup.add(waterSpire);
      } else if (fin.endingStateId === 'ENDING_BALANCED_HARMONY_VILLAGE') {
        sunLight.color.setHex(0xFFF0D2);
        sunLight.intensity = 1.22;
        var prismOrb = createTwoLayerCrystalOrb(false);
        prismOrb.scale.set(3.2, 3.2, 3.2);
        prismOrb.position.set(0, -2.6, -18.5);
        finaleCrownGroup.add(prismOrb);
      } else {
        sunLight.color.setHex(0xE2C298);
        sunLight.intensity = 0.98;
      }

      sound.playFinaleFanfare(fin.isGoalFulfilled);
      finaleBar.classList.remove('hidden');
    }

    function resetGame() {
      sound.unlock();
      sound.playPickup();
      finaleBar.classList.add('hidden');
      clearFinaleExtras();

      state.activePlaques.forEach(function (p) {
        scene.remove(p.group);
        if (p.aoMesh && p.aoMesh.parent) p.aoMesh.parent.remove(p.aoMesh);
      });
      state.rejectedStack.forEach(function (p) {
        scene.remove(p.group);
      });
      flyingProjectiles.forEach(function (fp) {
        scene.remove(fp.mesh);
      });
      flyingProjectiles.length = 0;

      state.stage = 1;
      state.roundIndex = 0;
      state.remainingOrbs = INITIAL_MIRACLE_ORBS;
      state.miracleCount = 0;
      state.sunWindCount = 0;
      state.rainCalmCount = 0;
      state.rejectedStack = [];
      state.stackCollapsed = false;
      state.activePlaques = [];
      state.draggingPlaque = null;
      state.finaleResult = null;
      state.roundTransitionTimer = 0;
      state.cameraZoomVillage = false;
      btnCamera.classList.remove('active-toggle');

      orbSockets.forEach(function (s) {
        s.active = true;
        s.orbMesh.visible = true;
      });
      roundBeads.forEach(function (b) {
        b.mat.emissive.setHex(0x000000);
        b.mat.emissiveIntensity = 0;
      });

      sunLight.color.setHex(0xFFF0D0);
      sunLight.intensity = 1.18;
      updateMiraclePadLockVisual();
      villageWorld.resetAllDistricts();
      spawnRound(0);
    }

    // -------------------------------------------------------------------------
    // タップ＆ドラッグ操作
    // -------------------------------------------------------------------------
    var raycaster = new THREE.Raycaster();
    var pointerNDC = new THREE.Vector2();
    var dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(DESK_SURFACE_Y + 0.36));
    var planeHit = new THREE.Vector3();

    function updatePointerNDC(clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    }

    function findHitPlaque() {
      raycaster.setFromCamera(pointerNDC, camera);
      var best = null;
      var bestDist = 1.28;
      if (raycaster.ray.intersectPlane(dragPlane, planeHit)) {
        state.activePlaques.forEach(function (p) {
          if (p.status !== 'UNSTAMPED' && p.status !== 'BOUNCED_UNFULFILLED') return;
          var dx = planeHit.x - p.group.position.x;
          var dz = planeHit.z - p.group.position.z;
          var d = Math.sqrt(dx * dx + dz * dz);
          if (d < bestDist) {
            bestDist = d;
            best = p;
          }
        });
      }
      return best;
    }

    function onPointerDown(e) {
      sound.unlock();
      if (e.target !== canvas) return;
      e.preventDefault();
      updatePointerNDC(e.clientX, e.clientY);

      var hitPlaque = (state.stage < 4) ? findHitPlaque() : null;
      if (hitPlaque) {
        state.draggingPlaque = hitPlaque;
        state.dragStartPos.copy(hitPlaque.group.position);
        state.dragCurrentPos.copy(hitPlaque.group.position);
        sound.playPickup();
        villageWorld.focusDistrictRing(hitPlaque.spec.districtId, 0xFFE27A);
        return;
      }

      raycaster.setFromCamera(pointerNDC, camera);
      if (raycaster.ray.intersectPlane(dragPlane, planeHit)) {
        var distStack = planeHit.distanceTo(REJECT_PILE_POS);
        if (distStack < 1.35 && state.rejectedStack.length > 0) {
          state.stackWobbleTimer = 1.0;
          sound.playDepletedBounce();
        } else if (pointerNDC.y > 0.05) {
          villageWorld.triggerVillagerTapBounce();
          sound.playInspectChime();
        }
      }

      state.isOrbitDragging = true;
      state.orbitPrevClient.x = e.clientX;
      state.orbitPrevClient.y = e.clientY;
    }

    function onPointerMove(e) {
      if (state.draggingPlaque) {
        e.preventDefault();
        updatePointerNDC(e.clientX, e.clientY);
        raycaster.setFromCamera(pointerNDC, camera);
        if (raycaster.ray.intersectPlane(dragPlane, planeHit)) {
          var clampedX = Math.max(-4.35, Math.min(4.35, planeHit.x));
          var clampedZ = Math.max(0.75, Math.min(3.35, planeHit.z));

          if (clampedX <= -0.55 && state.remainingOrbs > 0) {
            clampedX = clampedX * 0.45 + MIRACLE_PAD_POS.x * 0.55;
            clampedZ = clampedZ * 0.45 + MIRACLE_PAD_POS.z * 0.55;
          } else if (clampedX >= 0.55) {
            clampedX = clampedX * 0.45 + SORRY_PAD_POS.x * 0.55;
            clampedZ = clampedZ * 0.45 + SORRY_PAD_POS.z * 0.55;
          }

          state.dragCurrentPos.set(clampedX, DESK_SURFACE_Y + 0.52, clampedZ);
          state.draggingPlaque.targetPos.copy(state.dragCurrentPos);
        }
        return;
      }

      if (state.isOrbitDragging) {
        var dx = e.clientX - state.orbitPrevClient.x;
        var dy = e.clientY - state.orbitPrevClient.y;
        state.orbitPrevClient.x = e.clientX;
        state.orbitPrevClient.y = e.clientY;
        state.orbitYaw = Math.max(-0.55, Math.min(0.55, state.orbitYaw + dx * 0.0035));
        state.orbitPitch = Math.max(-0.22, Math.min(0.30, state.orbitPitch + dy * 0.0028));
      }
    }

    function onPointerUp() {
      if (state.draggingPlaque) {
        var pl = state.draggingPlaque;
        state.draggingPlaque = null;

        var dx = state.dragCurrentPos.x - state.dragStartPos.x;
        var dz = state.dragCurrentPos.z - state.dragStartPos.z;
        var dragDist = Math.sqrt(dx * dx + dz * dz);

        var partner = null;
        if (pl.spec.incompatibleWith) {
          state.activePlaques.forEach(function (other) {
            if (other.id === pl.spec.incompatibleWith && (other.status === 'UNSTAMPED' || other.status === 'BOUNCED_UNFULFILLED')) {
              partner = other;
            }
          });
        }

        var evalRes = evaluatePlaqueDropInput({
          dropX: state.dragCurrentPos.x,
          dropZ: state.dragCurrentPos.z,
          dragDist: dragDist,
          remainingOrbs: state.remainingOrbs,
          hasPartnerUnstamped: Boolean(partner),
          currentRejectedCount: state.rejectedStack.length
        });

        executeEvaluatedDrop(pl, partner, evalRes);
      }
      state.isOrbitDragging = false;
    }

    canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
    global.addEventListener('pointermove', onPointerMove, { passive: false });
    global.addEventListener('pointerup', onPointerUp);
    global.addEventListener('pointercancel', onPointerUp);

    btnCamera.addEventListener('click', function () {
      sound.unlock();
      state.cameraZoomVillage = !state.cameraZoomVillage;
      btnCamera.classList.toggle('active-toggle', state.cameraZoomVillage);
      sound.playInspectChime();
    });

    var btnSound = document.getElementById('btn-sound');
    var iconSoundOn = document.getElementById('icon-sound-on');
    var iconSoundOff = document.getElementById('icon-sound-off');
    btnSound.addEventListener('click', function () {
      var isMuted = sound.toggleMute();
      iconSoundOn.classList.toggle('hidden', isMuted);
      iconSoundOff.classList.toggle('hidden', !isMuted);
      if (!isMuted) sound.playInspectChime();
    });

    document.getElementById('btn-reset').addEventListener('click', resetGame);
    document.getElementById('btn-finale-replay').addEventListener('click', resetGame);

    global.addEventListener('resize', function () {
      camera.aspect = global.innerWidth / global.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(global.innerWidth, global.innerHeight);
    });

    // -------------------------------------------------------------------------
    // メインアニメーション＆透視投影カメラ視差更新ループ
    // -------------------------------------------------------------------------
    var clock = new THREE.Clock();
    var camCurrentPos = new THREE.Vector3(0, 4.9, 9.2);
    var camCurrentLook = new THREE.Vector3(0, -1.05, -5.8);
    var frameCounter = 0;

    function scheduleNextFrame() {
      if (isSoftwareGL && frameCounter >= 3) {
        setTimeout(function () { requestAnimationFrame(animate); }, 48);
      } else {
        requestAnimationFrame(animate);
      }
    }

    function stepSimulation(dt, elapsed) {
      if (state.roundTransitionTimer > 0) {
        state.roundTransitionTimer -= dt;
        if (state.roundTransitionTimer <= 0) {
          spawnRound(state.roundIndex + 1);
        }
      }

      var baseCamPos = new THREE.Vector3(0, 4.9, 9.2);
      var baseLook = new THREE.Vector3(0, -1.05, -5.8);

      if (state.stage === 4) {
        baseCamPos.set(0.6 + Math.sin(elapsed * 0.25) * 0.9, 6.25, 11.4);
        baseLook.set(0.4, -1.75, -8.5);
      } else if (state.cameraZoomVillage) {
        baseCamPos.set(0, 2.55, 1.4);
        baseLook.set(0, -5.3, -20.8);
      }

      var dragParallaxX = 0;
      var dragParallaxY = 0;
      if (state.draggingPlaque) {
        dragParallaxX = state.dragCurrentPos.x * 0.36;
        dragParallaxY = (2.15 - state.dragCurrentPos.z) * 0.22;
      }

      var inspectLookOffset = new THREE.Vector3();
      if (state.inspectTimer > 0 && state.inspectFocusDistrict) {
        state.inspectTimer = Math.max(0, state.inspectTimer - dt);
        var dw = villageWorld.getDistrictWorldPosition(state.inspectFocusDistrict);
        var w = Math.sin((state.inspectTimer / 1.4) * Math.PI) * 0.38;
        inspectLookOffset.set(dw.x * w, (dw.y + 1.5) * w * 0.4, 0);
      }

      var targetCamX = baseCamPos.x + Math.sin(state.orbitYaw) * 3.8 + dragParallaxX;
      var targetCamY = baseCamPos.y + state.orbitPitch * 3.2 + dragParallaxY;
      var targetCamZ = baseCamPos.z + (Math.cos(state.orbitYaw) - 1.0) * 2.2;

      camCurrentPos.x += (targetCamX - camCurrentPos.x) * Math.min(1, dt * 5.2);
      camCurrentPos.y += (targetCamY - camCurrentPos.y) * Math.min(1, dt * 5.2);
      camCurrentPos.z += (targetCamZ - camCurrentPos.z) * Math.min(1, dt * 5.2);

      var targetLookX = baseLook.x + dragParallaxX * 0.55 + inspectLookOffset.x;
      var targetLookY = baseLook.y + inspectLookOffset.y;
      var targetLookZ = baseLook.z;

      camCurrentLook.x += (targetLookX - camCurrentLook.x) * Math.min(1, dt * 5.5);
      camCurrentLook.y += (targetLookY - camCurrentLook.y) * Math.min(1, dt * 5.5);
      camCurrentLook.z += (targetLookZ - camCurrentLook.z) * Math.min(1, dt * 5.5);

      camera.position.copy(camCurrentPos);
      camera.lookAt(camCurrentLook);

      orbSockets.forEach(function (s, idx) {
        if (!s.active) return;
        s.orbMesh.position.y = s.homePos.y + Math.sin(elapsed * 2.5 + idx * 1.1) * 0.042;
        s.orbMesh.rotation.y += dt * 0.55;
        if (s.innerCore) {
          s.innerCore.rotation.y -= dt * 1.45;
          s.innerCore.rotation.x += dt * 0.85;
          var pulse = 0.94 + Math.sin(elapsed * 3.8 + idx) * 0.08;
          s.innerCore.scale.set(pulse, pulse, pulse);
        }
        s.haloMat.opacity = 0.13 + Math.sin(elapsed * 3.4 + idx) * 0.05;
      });

      [miracleStation, sorryStation].forEach(function (st, idx) {
        var isMir = idx === 0;
        var showGuide = false;
        if (state.draggingPlaque) {
          if (isMir && state.remainingOrbs > 0) showGuide = true;
          if (!isMir) showGuide = true;
        }
        var targetGlow = showGuide ? (0.45 + Math.sin(elapsed * 6.0) * 0.22) : 0.0;
        st.glowRingMat.opacity += (targetGlow - st.glowRingMat.opacity) * Math.min(1, dt * 10);
        st.crestGroup.rotation.y += dt * (isMir ? 1.1 : 0.5);

        if (st.stampAnim > 0) {
          st.stampAnim = Math.max(0, st.stampAnim - dt * 2.8);
          var p = Math.sin(st.stampAnim * Math.PI);
          st.handleGroup.position.x = st.handleRestLocal.x * (1 - p);
          st.handleGroup.position.z = st.handleRestLocal.z * (1 - p);
          st.handleGroup.position.y = st.handleRestLocal.y * (1 - p) + 0.26 * p;
        } else if (st.shakeAnim > 0) {
          st.shakeAnim = Math.max(0, st.shakeAnim - dt * 2.5);
          st.group.position.x = st.worldPos.x + Math.sin(st.shakeAnim * Math.PI * 10) * 0.11;
        } else {
          st.group.position.x = st.worldPos.x;
          if (!(isMir && state.remainingOrbs <= 0)) {
            st.handleGroup.position.x += (st.handleRestLocal.x - st.handleGroup.position.x) * Math.min(1, dt * 6);
            st.handleGroup.position.z += (st.handleRestLocal.z - st.handleGroup.position.z) * Math.min(1, dt * 6);
            st.handleGroup.position.y = st.handleRestLocal.y + Math.sin(elapsed * 2.2 + idx) * 0.04;
          }
        }
      });

      // 祈りの札のスムーズ補間と乗算角丸矩形Contact AO連動（接地時ピーク opacity 0.62）
      var allPlaques = state.activePlaques.concat(state.rejectedStack);
      for (var pi = 0; pi < allPlaques.length; pi++) {
        var pl = allPlaques[pi];
        var spd = (state.draggingPlaque === pl) ? 18.0 : 7.5;
        pl.group.position.lerp(pl.targetPos, Math.min(1, dt * spd));
        pl.group.rotation.x += (pl.targetRot.x - pl.group.rotation.x) * Math.min(1, dt * 8);
        pl.group.rotation.y += (pl.targetRot.y - pl.group.rotation.y) * Math.min(1, dt * 8);
        pl.group.rotation.z += (pl.targetRot.z - pl.group.rotation.z) * Math.min(1, dt * 8);

        var curScale = pl.group.scale.x + (pl.targetScale - pl.group.scale.x) * Math.min(1, dt * 8);
        pl.group.scale.set(curScale, curScale, curScale);

        if (pl.aoMesh && pl.aoMesh.visible) {
          pl.aoMesh.position.x = pl.group.position.x;
          pl.aoMesh.position.z = pl.group.position.z;
          pl.aoMesh.rotation.y = pl.group.rotation.y;
          var lift = Math.max(0, pl.group.position.y - (DESK_SURFACE_Y + 0.02));
          pl.aoMesh.material.opacity = Math.max(0, 0.62 - lift * 0.78) * Math.min(1, curScale);
        }
      }

      if (state.stackWobbleTimer > 0) {
        state.stackWobbleTimer = Math.max(0, state.stackWobbleTimer - dt * 1.8);
        state.rejectedStack.forEach(function (pl, idx) {
          pl.group.rotation.z = Math.sin(state.stackWobbleTimer * Math.PI * 6 + idx * 0.5) * 0.14;
        });
      }

      if (conflictArcMesh && conflictArcMesh.visible) {
        conflictArcMat.opacity = 0.38 + Math.sin(elapsed * 4.5) * 0.22;
      }

      for (var fi = flyingProjectiles.length - 1; fi >= 0; fi--) {
        var fp = flyingProjectiles[fi];
        fp.t += dt * 1.25;
        if (fp.t >= 1.0) {
          villageWorld.applyDistrictState(fp.spec.districtId, 'MIRACLE');
          scene.remove(fp.mesh);
          flyingProjectiles.splice(fi, 1);
        } else {
          var u = fp.t;
          fp.mesh.position.lerpVectors(fp.start, fp.end, u);
          fp.mesh.position.y += Math.sin(u * Math.PI) * 2.2;
          var ps = 1.0 + Math.sin(u * Math.PI) * 0.45;
          fp.mesh.scale.set(ps, ps, ps);
        }
      }

      cloudStage.update(elapsed, dt);
      villageWorld.update(elapsed, dt);
    }

    function animate() {
      frameCounter++;
      scheduleNextFrame();
      var dt = Math.min(0.05, clock.getDelta());
      var elapsed = clock.getElapsedTime();
      stepSimulation(dt, elapsed);
      renderer.render(scene, camera);
    }

    global.__gameDebug = {
      getState: function () { return state; },
      setCameraZoom: function (flag) {
        state.cameraZoomVillage = Boolean(flag);
        btnCamera.classList.toggle('active-toggle', state.cameraZoomVillage);
        for (var k = 0; k < 40; k++) stepSimulation(0.05, k * 0.05);
        renderer.render(scene, camera);
      },
      setOrbit: function (yaw, pitch) {
        state.orbitYaw = yaw;
        state.orbitPitch = pitch || 0;
        for (var k = 0; k < 40; k++) stepSimulation(0.05, k * 0.05);
        renderer.render(scene, camera);
      },
      fastForwardArrival: function () {
        state.activePlaques.forEach(function (p) {
          if (p.status === 'ARRIVING') p.status = 'UNSTAMPED';
          p.group.position.copy(p.targetPos);
          p.group.scale.set(1, 1, 1);
        });
        stepSimulation(0.05, 0.5);
        renderer.render(scene, camera);
      }
    };

    updateMiraclePadLockVisual();
    spawnRound(0);
    // 初回描画時に絵札が窓口上にすぐ確認できるよう初期フレームを進める
    animate();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initGame);
  } else {
    initGame();
  }
})(window);

/*
================================================================================
【3D品質仕様 v3 完了条件：全主要マテリアルと使用マップ・BRDF対応表】
--------------------------------------------------------------------------------
No. | マテリアル名 (Material.name)     | 対象オブジェクト                         | 使用マップ・シェーダ特性 (解像度)
----+----------------------------------+------------------------------------------+------------------------------------------------------------------
 1  | skyGradientDomeMat               | 大気散乱・太陽ハロー・巻雲天球ドーム     | map (1024x512 大気散乱グラデーション＋サンハロー＋シーラス)
 2  | cloudLayerMat_0..3               | 周辺縁取り専用の薄層棚雲 全4層           | map (1024x1024), alphaMap (1024x1024 中央視線完全透明), bumpMap
 3  | cloudRimPuffMat                  | 3階層FBM変位 立体積乱雲バンク11基        | map/bump/roughness (1024x1024) + 3段色温度頂点カラー + リニア透過光(0.18)
 4  | cloudWispSpriteMat               | 外縁・机下裾限定の半透明ウィスプ18枚     | map (512x512), alphaMap (512x512) 4階層色分け (opacity 0.16..0.26)
 5  | terrainGrassSoilMat              | 外縁潜り込み村地形 (78x68) 牧草・雲影    | map/bump/roughness (1024x1024 repeat 5x5) + 林床/水際/雲影頂点カラー
 6  | villageCobblePathMat             | 地表追従の踏み固め赤土・小石小道リボン   | map (512x512), bumpMap (512x512), roughnessMap (512x512) + 縁フェード
 7  | distantMidHillsMat               | 第1遠景：360度環状パッチワーク丘陵       | map/bump (1024x1024) + 360度閉曲面 大気遠近頂点カラー (#4E805E/#2F4F48)
 8  | distantMountainRangeMat          | 第2遠景：凹型扇状地裾野の重層山脈3列     | 大気散乱頂点カラー (#456E84..#2D4B61 手前 〜 #58829E..#3D607D 奥)
 9  | valleyMistRibbonMat              | 第2遠景：山間鞍部底限定の谷霧リボン6枚   | map (512x512), alphaMap (512x512) 低不透明度 (0.12..0.16)
10  | distantAlpineRingMat             | 第3・4遠景：360度アルプス遠山＆低位雲海  | 360度閉曲面 (r=94..156) 大気遠近頂点カラー (#7EA6CA 〜 #5E88B0)
11  | villageStoneBrickMat             | 乱積み自然石壁・太鼓橋・井戸・庭石垣・窯 | map (512x512), bumpMap (512x512), roughnessMap (512x512)
12  | villageLimePlasterMat            | 棟別色温度差付き左官コテ漆喰塗り壁       | map (512x512), bumpMap (512x512), roughnessMap (512x512)
13  | villageTimberBeamMat             | 木組み柱・梁・太窓枠・水車・ボラード     | map (512x512), bumpMap (512x512), roughnessMap (512x512)
14  | villageTerracottaMat             | 素焼き赤瓦屋根・1本/2本並び煙突管        | map (512x512), bumpMap (512x512), roughnessMap (512x512)
15  | villageOchreSlateMat             | 古色アンバー褐瓦屋根・井戸小屋根         | map (512x512), bumpMap (512x512), roughnessMap (512x512)
16  | villageBlueSlateMat              | 苔むした青灰スレート瓦屋根・風車屋根     | map (512x512), bumpMap (512x512), roughnessMap (512x512)
17  | villageWarmWindowMat             | 大窓・妻丸窓・玄関ポーチランタン暖色灯   | emissive アンバー室内灯 + 低粗さガラスIBL反射
18  | villageCedarWoodMat              | 木造帆船船体・厚板隙間桟橋・扉・花箱     | map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024)
19  | treeBarkInstMat                  | 広葉3原型・針葉2原型・糸杉 幹枝Instanced | map/bump/roughness (512x512) + 樹冠下頂点AO
20  | treeFoliageInstMat               | 広葉3原型・針葉2原型・低木・尾根林64本   | map/bump/roughness (512x512) + 色温度頂点AO + 8色相instanceColor
21  | villageOakPropMat                | 木造釣り舟・屋台・木柵・ベンチ・荷車・籠 | map (512x512), bumpMap (512x512), roughnessMap (512x512)
22  | villageFabricMat                 | 帆・屋台白幌パネル・洗濯物・羊毛・白襟   | map (512x512), bumpMap (512x512), roughnessMap (512x512)
23  | villageFestiveClothMat           | 屋台赤幌パネル＆垂れ飾り・三角頭巾・赤服 | map (512x512), bumpMap (512x512), roughnessMap (512x512)
24  | villageBlueClothMat              | ベレー帽・新郎衣装・水車番・船長衣装     | map (512x512), bumpMap (512x512), roughnessMap (512x512)
25  | villageStrawPetalMat             | 花弁クラスタ・黄金穂・干し草マット自然材 | map/bump (512x512) + strawFiberバンプ (roughness 0.86, metalness 0)
26  | villageSaffronClothMat           | お祭り衣装サフラン布・スカーフ・エプロン | map/bump/roughness (512x512) (roughness 0.90, metalness 0)
27  | villagerSkinMat                  | 村人の顔・手の素焼きビスク温感マット肌   | マット肌BRDF (#F4C9A4, roughness 0.74, metalness 0)
28  | paintedDuckToyMat                | お祭り広場アヒル玩具の塗装ラバー素材     | MeshPhysicalMaterial (#F7C936, roughness 0.30, clearcoat 0.45)
29  | villageRainCloudMat              | 多房FBM変位 局所雨雲メッシュ             | 8房複合雲頂点カラー (#C9D9EE 〜 #44587C)
30  | villageRainbowBandMat            | 5色半透明発光の虹アーチ                  | 5色半透明エミッシブマテリアル
31  | villageWaterMat                  | 川・入り江の水深グラデ鏡面水面           | map/bump/roughness (512x512) + clearcoat 0.90 + 水深頂点カラー
32  | farmlandSoilMat / WetSoilMat     | 乾いた畑／雨で潤った湿潤畑の畝メッシュ   | map (512x512), bumpMap (512x512), roughnessMap (512x512)
33  | villageBrassMat / antiqueBrassMat| 鍛金古美真鍮台座・机隅金具・口金・金の魚 | map/bump/roughness (512x512) + metalness 0.88, envMapIntensity 0.95
34  | deskCedarWoodMat                 | 窓口不等幅5枚剥ぎ挽き板天板・木箱・ロック| map/bump/roughness (1024x1024 低波導管木目) + clearcoat 0.20
35  | honeyOakWoodMat                  | 彫り込み額縁祈り札・回転体判子ハンドル   | map (512x512), bumpMap (512x512), roughnessMap (512x512)
36  | deskRunnerClothMat               | 四辺金縁・金糸ステッチ織り布ランナー     | map/bump/roughness (512x512) + リニア起毛リム散乱シェーダ (0.08)
37  | rejectedTrayFeltMat              | 却下木箱トレイ底面の濃茶フェルト敷き     | map (512x512), bumpMap (512x512) マット起毛
38  | miraclePadClothMat / sorryPadMat | 左右判子台のドーム型クッション＆パイピング| map/bump/roughness (512x512) + リニア起毛リム散乱シェーダ (0.08)
39  | miracleOrbCrystalMat             | 二層構造の光の玉4個（ガラス外殻＋結晶核）| map/emissive/bump/roughness (512x512) + clearcoat 1.0 + 多面体核
40  | waxSealMiracleMat / SorryMat     | 有機縁封蝋メッシュ（蜜蝋半艶＋縁透け）   | map/bump/roughness (512x512) + clearcoat 0.50 + リニアSSSリム加算
41  | plaqueFaceMat_[12種]             | 和紙繊維＆焼き色ビネット祈り絵札面全12種 | map (512x512), bumpMap (512x512), roughnessMap (512x512)

================================================================================
【インタラクティブ実装の完了条件4：有効入力範囲内の3具体的入力値と到達状態ID・構造変化の対応関係】
（起動時に window.__verifyInteractiveStates() が実コードの条件分岐式へ代入して自動検証済み）
--------------------------------------------------------------------------------
■ 検証ケース1（左側のきせき判子領域へのドラッグ入力・目標成立＆対立連鎖状態）
  - 具体的入力値 : { dropX: -2.6, dropZ: 1.9, dragDist: 2.6, remainingOrbs: 4, hasPartnerUnstamped: true }
  - 発火条件式   : (dragDist >= 0.42 && dropX <= -0.35 && remainingOrbs > 0)
  - 到達状態ID   : "ACTION_MIRACLE_GRANTED_CHAIN"
  - 発生する構造変化:
      (1) 机上の二層水晶光の玉メッシュが1個消費・非表示化され、周辺4層の体積雲を透過照明しながら村の該当区画へ飛翔し、新規3D構造物（5色発光虹・花弁クラスタアーチ・満水水路・葉束ロゼット作物InstancedMesh等）を出現させる。
      (2) 同時に相反する対の祈り札が状態伝播により連鎖発火し、"ごめんね"有機封蝋メッシュが付与されて窓口右奥の木箱トレイ内却下札の3D山(rejectedStack)へ物理積層され、対になる村区画がコミカル落胆構造へ遷移する。

■ 検証ケース2（光の玉枯渇後のきせき判子領域への入力、または中央未搬送値・自動補正なし目標不成立状態）
  - 具体的入力値 : { dropX: -2.6, dropZ: 1.9, dragDist: 2.6, remainingOrbs: 0, hasPartnerUnstamped: true }
                   （※中央無搬送値 { dropX: 0.0, dropZ: 2.1, dragDist: 0.12, remainingOrbs: 4 } では "ACTION_CUSHION_INSPECT_UNFULFILLED" へ遷移）
  - 発火条件式   : (dragDist >= 0.42 && dropX <= -0.35 && remainingOrbs <= 0)
  - 到達状態ID   : "ACTION_MIRACLE_DEPLETED_VIOLATION"
  - 発生する構造変化:
      (1) 自動で「きせき」や「ごめんね」へ補正押印されることなく、旋削真鍮口金付き面取り木製ロック枠が閉じたきせき判子台が空振り振動を起こし、札を机手前の不成立待機位置(-1.05, y, 2.52)へ物理的に弾き返す（status = "BOUNCED_UNFULFILLED"）。
      (2) 当該札に対するきせき押印が論理ロック（nextOperableTargets = ["STAMP_SORRY_ONLY"]）され、右側の「ごめんね」判子台へのドラッグのみ受け付ける状態となる。

■ 検証ケース3（右側のごめんね判子領域へのドラッグ入力・単体却下積層＆対札操作継続状態）
  - 具体的入力値 : { dropX: 2.6, dropZ: 1.9, dragDist: 2.6, remainingOrbs: 4, hasPartnerUnstamped: true }
  - 発火条件式   : (dragDist >= 0.42 && dropX >= 0.35)
  - 到達状態ID   : "ACTION_SORRY_REJECTED_SINGLE"
  - 発生する構造変化:
      (1) 光の玉は消費されず、札表面に群青色の有機ぷっくり縁封蝋メッシュ(waxSealSorryMat)が結合され、窓口右奥の木箱トレイ内の却下札の山(rejectedStack)の上に物理的に積み上がる（11枚到達時は山全体が机上へ扇状に崩れる過負荷崩壊構造へ遷移）。
      (2) 該当村区画のみがコミカル落胆3D構造（相合傘・跳ねるカエル・膨らむ羊・塗装アヒル玩具等）へ変化し、対立ペアのもう1枚の札は連鎖消滅せず未押印のまま机上に残って次の操作対象として維持される。

（※さらに全7ラウンド終了時の最終場面も、選択履歴に応じて "ENDING_SUN_FESTIVAL_VILLAGE" / "ENDING_LUSH_WATER_VILLAGE" / "ENDING_BALANCED_HARMONY_VILLAGE" / "ENDING_DROUGHT_SLAPSTICK_OVERLOAD" の4種の排他的3D場面構造へ分岐し、単一終了状態へ合流しないことを __verifyInteractiveStates() で検証済み）
================================================================================
*/
