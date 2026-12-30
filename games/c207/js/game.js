/*
 * js/game.js
 * 「雲の上の窓口とちいさな村」メイン3Dゲームエンジン（Three.js r128）
 * - 文字・数字ゼロ、グロテスク表現ゼロ、寄生虫表現ゼロ、タップ＆ドラッグのみ
 * - 透視投影カメラ（ドラッグ連動3D視差・背景ドラッグによる自由オービット・遠近切替・最終場面引きカメラ）
 * - 4段階構成（単発導入 → 2枚の衝突 → 村全体の連続衝突 → 見渡すむすびの場面）
 * - 2種類以上の物理的蓄積（①眼下の村に積み重なる奇跡の3D風景、②窓口右隅に高く積もる却下札の3D山）
 * - 2系統以上の多段状態伝播（対立祈りの連鎖却下＆奇跡枯渇ロック伝播 ＋ 村の雨→河川水位→港満潮伝播）
 */
(function (global) {
  'use strict';

  // 核の指示文に準拠した定数設計
  var INITIAL_MIRACLE_ORBS = 4; // 「光の玉が数個だけ並んでいます」（全7ラウンドに対し4個）
  var STACK_OVERLOAD_LIMIT = 11; // 却下札が11枚以上積もると山が物理的に雪崩れ崩れる過負荷閾値

  // 4段階・全7ラウンド（単発2回 ＋ 対立ペア5組 ＝ 計12枚の祈り札）
  var ROUNDS = [
    // 段階1：はじまりの段階（1枚ずつ届く単発の祈り）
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
    // 段階2：衝突の段階（両立しない2つの祈り）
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
    // 段階3：重なり合う段階（果樹園・港の船・広場のお祭りなど村全体の景色を決める連続選択）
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

    // 分岐1：搬送距離不足または中央クッション領域 [-0.35, +0.35] での離し（自動押印しない観察・空振り状態）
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

    // 分岐2：左側「きせき」判子領域 (dropX <= -0.35) かつ 光の玉が残っている（目標成立＋対立連鎖発火）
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

    // 分岐3：左側「きせき」判子領域 (dropX <= -0.35) だが 光の玉が0個（自動補正を行わない制約違反・目標不成立状態）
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

    // 分岐4：右側「ごめんね」判子領域 (dropX >= 0.35)（単体却下押印＋却下札の山へ物理積層）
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

  // セッション全体の選択結果から排他的な最終到達場面IDを判定（同一終了状態への合流禁止）
  function evaluateFinaleWorldState(summary) {
    var miracles = summary.miracleCount;
    var sunWind = summary.sunWindCount;
    var rainCalm = summary.rainCalmCount;
    var rejected = summary.rejectedCount;

    // 目標不成立・過負荷破綻状態：奇跡をほぼ使わず却下札の山が11枚以上に達して崩壊した場合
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
    // 目標成立A：太陽・風系を優勢に選んだ祝祭と大虹の村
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
    // 目標成立B：雨・凪系を優勢に選んだ満潮と緑潤う水郷の村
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
    // 目標成立C：太陽系と雨系を同数ずつ叶えた調和の村
    return {
      endingStateId: 'ENDING_BALANCED_HARMONY_VILLAGE',
      isGoalFulfilled: true,
      skyMood: 'HARMONY_PRISM_GLOW',
      stackCollapsed: false,
      spawnGrandCrownRainbow: true,
      spawnPrismFountain: true
    };
  }

  // ===========================================================================
  // 決定論的状態遷移検証スイート（完了条件4のアサーション検証）
  // ===========================================================================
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
  // WebAudio シンセサイザ（外部音声ファイル不使用・最初の操作で起動・ミュート対応）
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
        // 温かなチェレスタ風アルペジオ＋判子の「ポン！」
        playTone(196.0, 0, 0.14, 'triangle', 0.20, 146.8);
        var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
        notes.forEach(function (n, i) {
          playTone(n, 0.05 + i * 0.075, 0.45, 'sine', 0.13);
        });
      },
      playSorryStamp: function () {
        // コミカルで優しい「ぽてっ・ぷわ〜ん」
        playTone(220.0, 0, 0.14, 'triangle', 0.18, 165.0);
        playTone(392.0, 0.08, 0.26, 'sine', 0.12, 293.66);
        playTone(293.66, 0.24, 0.34, 'sine', 0.11, 233.08);
      },
      playDepletedBounce: function () {
        // 光の玉切れの「コン・コン」木製空振り音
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
          // コミカルなドタバタ終幕チャイム
          [392.0, 349.23, 329.63, 261.63].forEach(function (n, i) {
            playTone(n, i * 0.14, 0.40, 'triangle', 0.12);
          });
        }
      }
    };
  }

  // ===========================================================================
  // メイン3Dワールド＆窓口ゲーム構築
  // ===========================================================================
  function initGame() {
    // 起動時に状態分岐アサーションを実行して論理整合性を検証
    verifyInteractiveStateBranches();

    var canvas = document.getElementById('webgl-canvas');
    var renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
    renderer.setSize(global.innerWidth, global.innerHeight);
    if (THREE.sRGBEncoding) renderer.outputEncoding = THREE.sRGBEncoding;
    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
    }
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    var scene = new THREE.Scene();
    // 遠景に奥行きを出す大気フォグ（白飛ばしせず彩度を保つ空色）
    scene.fog = new THREE.FogExp2(0x7EBCE0, 0.0075);

    var camera = new THREE.PerspectiveCamera(47, global.innerWidth / global.innerHeight, 0.1, 220);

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
    // 空のグラデーション天球ドーム（パステル一色・白飛ばし禁止）
    // -------------------------------------------------------------------------
    (function buildGradientSkyDome() {
      var skyCanvas = document.createElement('canvas');
      skyCanvas.width = 512;
      skyCanvas.height = 512;
      var sctx = skyCanvas.getContext('2d');
      var grad = sctx.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0.00, '#133F73'); // 天頂の深いセルリアンネイビー
      grad.addColorStop(0.32, '#286FB2'); // 鮮やかな中空コバルトブルー
      grad.addColorStop(0.56, '#6EBBE5'); // 澄んだ空色
      grad.addColorStop(0.74, '#F2C98A'); // 地平の温かな陽光アンバー
      grad.addColorStop(1.00, '#5E98B8');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 512, 512);

      var skyTex = new THREE.CanvasTexture(skyCanvas);
      if (THREE.sRGBEncoding) skyTex.encoding = THREE.sRGBEncoding;
      var skyMat = new THREE.MeshBasicMaterial({
        name: 'skyGradientDomeMat',
        map: skyTex,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false
      });
      materialRegistry.push({ name: 'skyGradientDomeMat', maps: 'map (512x512 sky gradient)' });
      var skyDome = new THREE.Mesh(new THREE.SphereGeometry(145, 32, 24), skyMat);
      scene.add(skyDome);
    })();

    // -------------------------------------------------------------------------
    // 光源と影の設定
    // -------------------------------------------------------------------------
    var hemiLight = new THREE.HemisphereLight(0xCFEAFF, 0x4E6B48, 0.72);
    scene.add(hemiLight);

    var sunLight = new THREE.DirectionalLight(0xFFF0D2, 1.24);
    sunLight.position.set(14, 24, 15);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 85;
    sunLight.shadow.camera.left = -22;
    sunLight.shadow.camera.right = 22;
    sunLight.shadow.camera.top = 24;
    sunLight.shadow.camera.bottom = -26;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    var orbTrayLight = new THREE.PointLight(0xFFCA58, 0.95, 9.5);
    orbTrayLight.position.set(0, 1.15, 0.95);
    scene.add(orbTrayLight);

    // -------------------------------------------------------------------------
    // 独立モジュールの体積雲7層ステージ ＋ 実在3D村ジオラマ
    // -------------------------------------------------------------------------
    var cloudStage = global.CloudLayersModule.createVolumetricCloudStage(scene, materialRegistry);
    var villageWorld = global.VillageModule.createVillageWorld(scene, texLib, materialRegistry);

    // -------------------------------------------------------------------------
    // 雲の上の窓口カウンター（面取り形状・回転体・接触影AO）
    // -------------------------------------------------------------------------
    var deskGroup = new THREE.Group();
    deskGroup.name = 'CloudReceptionDesk';
    scene.add(deskGroup);

    var deskCedarMat = regMat('deskCedarWoodMat', new THREE.MeshStandardMaterial({
      map: texLib.cedarWood.map,
      bumpMap: texLib.cedarWood.bumpMap,
      bumpScale: 0.08,
      roughnessMap: texLib.cedarWood.roughnessMap,
      roughness: 0.65,
      metalness: 0.05
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var honeyOakMat = regMat('honeyOakWoodMat', new THREE.MeshStandardMaterial({
      map: texLib.honeyOakWood.map,
      bumpMap: texLib.honeyOakWood.bumpMap,
      bumpScale: 0.07,
      roughnessMap: texLib.honeyOakWood.roughnessMap,
      roughness: 0.56,
      metalness: 0.06
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var deskRunnerMat = regMat('deskRunnerClothMat', new THREE.MeshStandardMaterial({
      map: texLib.runnerCloth.map,
      bumpMap: texLib.runnerCloth.bumpMap,
      bumpScale: 0.07,
      roughnessMap: texLib.runnerCloth.roughnessMap,
      roughness: 0.86,
      metalness: 0.0
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var antiqueBrassMat = regMat('antiqueBrassMat', new THREE.MeshStandardMaterial({
      map: texLib.brushedBrass.map,
      bumpMap: texLib.brushedBrass.bumpMap,
      bumpScale: 0.05,
      roughnessMap: texLib.brushedBrass.roughnessMap,
      roughness: 0.28,
      metalness: 0.82
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var miraclePadClothMat = regMat('miraclePadClothMat', new THREE.MeshStandardMaterial({
      map: texLib.miraclePadCloth.map,
      bumpMap: texLib.miraclePadCloth.bumpMap,
      bumpScale: 0.08,
      roughnessMap: texLib.miraclePadCloth.roughnessMap,
      roughness: 0.80,
      metalness: 0.02
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var sorryPadClothMat = regMat('sorryPadClothMat', new THREE.MeshStandardMaterial({
      map: texLib.sorryPadCloth.map,
      bumpMap: texLib.sorryPadCloth.bumpMap,
      bumpScale: 0.08,
      roughnessMap: texLib.sorryPadCloth.roughnessMap,
      roughness: 0.80,
      metalness: 0.02
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var miracleOrbMat = regMat('miracleOrbCrystalMat', new THREE.MeshStandardMaterial({
      map: texLib.orbCrystal.map,
      emissiveMap: texLib.orbCrystal.emissiveMap,
      emissive: new THREE.Color(0xFFB328),
      emissiveIntensity: 0.72,
      bumpMap: texLib.orbCrystal.bumpMap,
      bumpScale: 0.04,
      roughnessMap: texLib.orbCrystal.roughnessMap,
      roughness: 0.16,
      metalness: 0.12
    }), 'map (512x512), emissiveMap (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var waxSealMiracleMat = regMat('waxSealMiracleMat', new THREE.MeshStandardMaterial({
      map: texLib.waxSealMiracle.map,
      bumpMap: texLib.waxSealMiracle.bumpMap,
      bumpScale: 0.09,
      roughnessMap: texLib.waxSealMiracle.roughnessMap,
      roughness: 0.44,
      metalness: 0.08
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var waxSealSorryMat = regMat('waxSealSorryMat', new THREE.MeshStandardMaterial({
      map: texLib.waxSealSorry.map,
      bumpMap: texLib.waxSealSorry.bumpMap,
      bumpScale: 0.09,
      roughnessMap: texLib.waxSealSorry.roughnessMap,
      roughness: 0.46,
      metalness: 0.08
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    // 12種の絵札マテリアルを事前登録
    var plaqueFaceMaterials = {};
    Object.keys(texLib.plaques).forEach(function (k) {
      var t = texLib.plaques[k];
      plaqueFaceMaterials[k] = regMat('plaqueFaceMat_' + k, new THREE.MeshStandardMaterial({
        map: t.map,
        bumpMap: t.bumpMap,
        bumpScale: 0.035,
        roughnessMap: t.roughnessMap,
        roughness: 0.72,
        metalness: 0.02
      }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');
    });

    var deskAOMat = new THREE.MeshBasicMaterial({
      map: texLib.contactShadow,
      transparent: true,
      opacity: 0.66,
      depthWrite: false
    });
    var deskAOPlane = new THREE.PlaneGeometry(1, 1);
    deskAOPlane.rotateX(-Math.PI / 2);

    function addDeskAO(parent, x, y, z, sx, sz, opacity) {
      var mat = deskAOMat.clone();
      if (opacity !== undefined) mat.opacity = opacity;
      var m = new THREE.Mesh(deskAOPlane, mat);
      m.position.set(x, y + 0.005, z);
      m.scale.set(sx, 1, sz);
      parent.add(m);
      return m;
    }

    // 窓口カウンター天板（奥側が緩やかに弧を描く面取り木製テーブル、素の直方体不使用）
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
        curveSegments: 32
      });
      deskGeo.rotateX(Math.PI / 2);
      var deskMesh = new THREE.Mesh(deskGeo, deskCedarMat);
      deskMesh.position.set(0, 0.0, 1.55);
      deskMesh.receiveShadow = true;
      deskMesh.castShadow = true;
      deskGroup.add(deskMesh);

      // 中央の織り布ランナー（面取り厚み付き）
      var runnerShape = new THREE.Shape();
      runnerShape.moveTo(-1.55, -0.25);
      runnerShape.quadraticCurveTo(0, -0.42, 1.55, -0.25);
      runnerShape.lineTo(1.65, 1.95);
      runnerShape.lineTo(-1.65, 1.95);
      runnerShape.closePath();
      var runnerGeo = new THREE.ExtrudeGeometry(runnerShape, {
        depth: 0.025,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.025,
        bevelSegments: 3
      });
      runnerGeo.rotateX(Math.PI / 2);
      var runnerMesh = new THREE.Mesh(runnerGeo, deskRunnerMat);
      runnerMesh.position.set(0, 0.115, 1.62);
      runnerMesh.receiveShadow = true;
      deskGroup.add(runnerMesh);
    })();

    var DESK_SURFACE_Y = 0.115;

    // -------------------------------------------------------------------------
    // 光の玉トレイ（使える奇跡の残り回数＝4個の実在結晶球）＋7ラウンド進行パール飾り
    // -------------------------------------------------------------------------
    var orbSockets = [];
    var orbTrayPos = new THREE.Vector3(0, DESK_SURFACE_Y, 0.78);
    (function buildMiracleOrbTray() {
      var socketProfile = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.28, 0.0),
        new THREE.Vector2(0.30, 0.08),
        new THREE.Vector2(0.22, 0.15),
        new THREE.Vector2(0.16, 0.09),
        new THREE.Vector2(0.01, 0.07)
      ];
      var socketGeo = new THREE.LatheGeometry(socketProfile, 28);
      var orbGeo = new THREE.SphereGeometry(0.20, 32, 24);
      var haloGeo = new THREE.SphereGeometry(0.27, 24, 18);

      for (var i = 0; i < INITIAL_MIRACLE_ORBS; i++) {
        var sx = (i - (INITIAL_MIRACLE_ORBS - 1) * 0.5) * 0.72;
        var sz = orbTrayPos.z - Math.cos((i - 1.5) * 0.45) * 0.12;
        var ped = new THREE.Mesh(socketGeo, antiqueBrassMat);
        ped.position.set(sx, DESK_SURFACE_Y, sz);
        ped.castShadow = true;
        ped.receiveShadow = true;
        deskGroup.add(ped);
        addDeskAO(deskGroup, sx, DESK_SURFACE_Y, sz, 0.76, 0.76, 0.68);

        var orb = new THREE.Mesh(orbGeo, miracleOrbMat.clone());
        orb.position.set(sx, DESK_SURFACE_Y + 0.30, sz);
        orb.castShadow = true;
        deskGroup.add(orb);

        var haloMat = new THREE.MeshBasicMaterial({
          color: 0xFFE07D,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        });
        var halo = new THREE.Mesh(haloGeo, haloMat);
        orb.add(halo);

        orbSockets.push({
          index: i,
          homePos: new THREE.Vector3(sx, DESK_SURFACE_Y + 0.30, sz),
          orbMesh: orb,
          haloMat: haloMat,
          active: true
        });
      }
    })();

    // ラウンド進行を示す文字なしの7粒の飾り珠（奥の縁に沿って並ぶ）
    var roundBeads = [];
    (function buildProgressGarland() {
      var beadGeo = new THREE.SphereGeometry(0.085, 20, 16);
      var ringGeo = new THREE.TorusGeometry(0.105, 0.022, 10, 20);
      ringGeo.rotateX(Math.PI / 2);
      for (var r = 0; r < ROUNDS.length; r++) {
        var t = (r / (ROUNDS.length - 1)) - 0.5;
        var bx = t * 4.4;
        var bz = 0.38 + t * t * 0.85;
        var frame = new THREE.Mesh(ringGeo, antiqueBrassMat);
        frame.position.set(bx, DESK_SURFACE_Y + 0.02, bz);
        deskGroup.add(frame);

        var bMat = honeyOakMat.clone();
        var bead = new THREE.Mesh(beadGeo, bMat);
        bead.position.set(bx, DESK_SURFACE_Y + 0.07, bz);
        deskGroup.add(bead);
        roundBeads.push({ mesh: bead, mat: bMat });
      }
    })();

    // -------------------------------------------------------------------------
    // 左右の判子台と回転体ハンドル判子（「きせき」左／「ごめんね」右）＋右奥の却下札トレイ
    // -------------------------------------------------------------------------
    var MIRACLE_PAD_POS = new THREE.Vector3(-2.68, DESK_SURFACE_Y, 1.98);
    var SORRY_PAD_POS = new THREE.Vector3(2.22, DESK_SURFACE_Y, 1.98);
    var REJECT_PILE_POS = new THREE.Vector3(3.68, DESK_SURFACE_Y, 1.15);

    function createStampStation(pos, isMiracle) {
      var stGroup = new THREE.Group();
      stGroup.position.copy(pos);
      deskGroup.add(stGroup);
      addDeskAO(deskGroup, pos.x, DESK_SURFACE_Y, pos.z, 2.25, 2.25, 0.72);

      // 回転体の判子台座
      var baseProfile = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.92, 0.0),
        new THREE.Vector2(0.96, 0.07),
        new THREE.Vector2(0.86, 0.16),
        new THREE.Vector2(0.78, 0.17),
        new THREE.Vector2(0.01, 0.17)
      ];
      var baseMesh = new THREE.Mesh(new THREE.LatheGeometry(baseProfile, 36), antiqueBrassMat);
      baseMesh.castShadow = true;
      baseMesh.receiveShadow = true;
      stGroup.add(baseMesh);

      // 布張り印面クッション
      var padGeo = new THREE.CylinderGeometry(0.76, 0.78, 0.08, 36);
      var padMesh = new THREE.Mesh(padGeo, isMiracle ? miraclePadClothMat : sorryPadClothMat);
      padMesh.position.y = 0.18;
      padMesh.receiveShadow = true;
      stGroup.add(padMesh);

      // 台座正面の立体紋章レリーフ（文字ゼロで「きせき＝太陽」「ごめんね＝しょんぼり雲と涙」を明示）
      var sealPreview = new THREE.Mesh(
        new THREE.CylinderGeometry(0.56, 0.56, 0.025, 32),
        isMiracle ? waxSealMiracleMat : waxSealSorryMat
      );
      sealPreview.position.y = 0.225;
      stGroup.add(sealPreview);

      // ドラッグ中に光る吸い寄せガイドリング
      var glowRingMat = new THREE.MeshBasicMaterial({
        color: isMiracle ? 0xFFD45A : 0x7EB6FF,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      var glowRing = new THREE.Mesh(new THREE.RingGeometry(0.96, 1.18, 40), glowRingMat);
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.y = 0.03;
      stGroup.add(glowRing);

      // 回転体木製ハンドルの立体大判子（台の奥側に浮遊待機し、押印時に上からポン！と降りる）
      var stampHandleGroup = new THREE.Group();
      var handleRestLocal = new THREE.Vector3(isMiracle ? -0.58 : 0.45, 0.92, -0.78);
      stampHandleGroup.position.copy(handleRestLocal);

      var handleProfile = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.46, 0.0),
        new THREE.Vector2(0.48, 0.10),
        new THREE.Vector2(0.38, 0.18),
        new THREE.Vector2(0.18, 0.30),
        new THREE.Vector2(0.15, 0.58),
        new THREE.Vector2(0.28, 0.82),
        new THREE.Vector2(0.30, 0.96),
        new THREE.Vector2(0.18, 1.08),
        new THREE.Vector2(0.01, 1.10)
      ];
      var handleMesh = new THREE.Mesh(new THREE.LatheGeometry(handleProfile, 36), honeyOakMat);
      handleMesh.castShadow = true;
      stampHandleGroup.add(handleMesh);

      var collarMesh = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.045, 14, 32), antiqueBrassMat);
      collarMesh.rotation.x = Math.PI / 2;
      collarMesh.position.y = 0.12;
      stampHandleGroup.add(collarMesh);

      // 判子頂部の立体紋章（きせき＝輝く太陽王冠／ごめんね＝しょんぼり雲としずく）
      var crestGroup = new THREE.Group();
      crestGroup.position.y = 1.24;
      if (isMiracle) {
        var sunCore = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 18), miracleOrbMat);
        crestGroup.add(sunCore);
        for (var r = 0; r < 8; r++) {
          var ra = (r / 8) * Math.PI * 2;
          var ray = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 10), antiqueBrassMat);
          ray.position.set(Math.cos(ra) * 0.26, Math.sin(ra) * 0.26, 0);
          ray.rotation.z = ra - Math.PI / 2;
          crestGroup.add(ray);
        }
      } else {
        var cPuffGeo = new THREE.SphereGeometry(0.13, 18, 14);
        [[-0.10, 0, 0], [0, 0.07, 0], [0.10, 0, 0]].forEach(function (of) {
          var cp = new THREE.Mesh(cPuffGeo, sorryPadClothMat);
          cp.position.set(of[0], of[1], of[2]);
          crestGroup.add(cp);
        });
        var tear = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.18, 14), sorryPadClothMat);
        tear.position.set(0.12, -0.18, 0.06);
        crestGroup.add(tear);
      }
      stampHandleGroup.add(crestGroup);
      stGroup.add(stampHandleGroup);

      // きせき判子専用の「奇跡枯渇ロック木枠」（光の玉が0になると閉じて物理的にロックを表現）
      var lockClaspGroup = new THREE.Group();
      lockClaspGroup.visible = false;
      if (isMiracle) {
        var bar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.55, 14), deskCedarMat);
        bar1.rotation.z = Math.PI / 2;
        bar1.rotation.y = Math.PI * 0.25;
        bar1.position.y = 0.27;
        var bar2 = bar1.clone();
        bar2.rotation.y = -Math.PI * 0.25;
        lockClaspGroup.add(bar1);
        lockClaspGroup.add(bar2);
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

    // 却下札が積もる右奥の木製トレイ
    (function buildRejectedTray() {
      var trayShape = new THREE.Shape();
      trayShape.moveTo(-0.76, -0.62);
      trayShape.lineTo(0.76, -0.62);
      trayShape.lineTo(0.76, 0.62);
      trayShape.lineTo(-0.76, 0.62);
      trayShape.closePath();
      var trayGeo = new THREE.ExtrudeGeometry(trayShape, {
        depth: 0.05,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.03,
        bevelSegments: 3
      });
      trayGeo.rotateX(Math.PI / 2);
      var tray = new THREE.Mesh(trayGeo, deskCedarMat);
      tray.position.set(REJECT_PILE_POS.x, DESK_SURFACE_Y + 0.035, REJECT_PILE_POS.z);
      tray.receiveShadow = true;
      tray.castShadow = true;
      deskGroup.add(tray);
      addDeskAO(deskGroup, REJECT_PILE_POS.x, DESK_SURFACE_Y, REJECT_PILE_POS.z, 1.85, 1.55, 0.68);
    })();

    // -------------------------------------------------------------------------
    // 面取り立体「祈りの札（絵馬）」メッシュ生成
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
        depth: 0.075,
        bevelEnabled: true,
        bevelThickness: 0.028,
        bevelSize: 0.028,
        bevelSegments: 4
      });
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.03, 0);
      return g;
    })();

    var plaquePictureGeo = new THREE.PlaneGeometry(0.96, 0.78);
    plaquePictureGeo.rotateX(-Math.PI / 2);

    var plaqueRingGeo = new THREE.TorusGeometry(0.08, 0.022, 12, 24);
    plaqueRingGeo.rotateX(Math.PI / 2);

    var waxSealGeo = new THREE.CylinderGeometry(0.28, 0.30, 0.045, 28);

    function createPlaqueEntity(spec, slotIndex, totalInRound) {
      var pg = new THREE.Group();
      var body = new THREE.Mesh(plaqueBodyGeo, honeyOakMat);
      body.castShadow = true;
      body.receiveShadow = true;
      pg.add(body);

      var faceMat = plaqueFaceMaterials[spec.key] || honeyOakMat;
      var pic = new THREE.Mesh(plaquePictureGeo, faceMat);
      pic.position.set(0, 0.136, 0.05);
      pic.receiveShadow = true;
      pg.add(pic);

      var ring = new THREE.Mesh(plaqueRingGeo, antiqueBrassMat);
      ring.position.set(0, 0.08, -0.52);
      pg.add(ring);

      var homeX = totalInRound === 1 ? 0.0 : (slotIndex === 0 ? -0.76 : 0.72);
      var homeZ = 2.15;
      var startVillagePos = villageWorld.getDistrictWorldPosition(spec.districtId);
      pg.position.copy(startVillagePos);
      pg.scale.set(0.35, 0.35, 0.35);
      scene.add(pg);

      var aoMesh = addDeskAO(deskGroup, homeX, DESK_SURFACE_Y, homeZ, 1.38, 1.25, 0.0);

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
        status: 'ARRIVING', // ARRIVING -> UNSTAMPED -> BOUNCED_UNFULFILLED -> STAMPING -> CONSUMED / STACKED
        miracleLockedOut: false,
        sealMesh: null
      };
    }

    // 対立する2枚の札をつなぐ光の弧（片方を叶えるともう片方が影響を受ける視覚サイン）
    var conflictArcMat = new THREE.MeshBasicMaterial({
      color: 0xFFD97D,
      transparent: true,
      opacity: 0.0,
      depthWrite: false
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

    // 飛翔する奇跡の光の玉エフェクトリスト
    var flyingProjectiles = [];

    // -------------------------------------------------------------------------
    // ゲーム状態管理（段階・蓄積2種・カメラ状態・到達状態履歴）
    // -------------------------------------------------------------------------
    var state = {
      stage: 1,
      roundIndex: 0,
      remainingOrbs: INITIAL_MIRACLE_ORBS,
      miracleCount: 0,
      sunWindCount: 0,
      rainCalmCount: 0,
      rejectedStack: [], // 窓口右隅に残り続ける却下札の3Dメッシュ配列（物理蓄積2）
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
      orbTrayLight.intensity = 0.25 + (state.remainingOrbs / INITIAL_MIRACLE_ORBS) * 0.85;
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
        // 少し時間差でふわりと窓口に降り立つ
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
      seal.position.set(0.18, 0.155, 0.12);
      seal.castShadow = true;
      plaque.group.add(seal);
      plaque.sealMesh = seal;
    }

    // 却下札を右奥の山へ物理的に積み上げる（11枚以上で過負荷雪崩れ崩壊）
    function pushPlaqueToRejectedPile(plaque, isOverloaded) {
      plaque.status = 'STACKED_IN_REJECT_PILE';
      plaque.aoMesh.visible = false;
      var idx = state.rejectedStack.length;
      state.rejectedStack.push(plaque);

      if (isOverloaded || state.stackCollapsed) {
        state.stackCollapsed = true;
        applyRejectedPileCollapseLayout();
      } else {
        var stackY = DESK_SURFACE_Y + 0.10 + idx * 0.095;
        var jitterX = Math.sin(idx * 2.1) * 0.07;
        var jitterZ = Math.cos(idx * 1.7) * 0.06;
        plaque.targetPos.set(REJECT_PILE_POS.x + jitterX, stackY, REJECT_PILE_POS.z + jitterZ);
        plaque.targetRot.set(0, Math.sin(idx * 1.45) * 0.24, 0);
        plaque.targetScale = 0.78;
      }
    }

    function applyRejectedPileCollapseLayout() {
      // 過負荷破綻：高く積もった却下札の山が右側の机上に扇状に崩れ広がる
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
        pl.targetScale = 0.78;
      });
    }

    function launchMiracleOrbToDistrict(plaqueSpec) {
      // 残っている光の玉メッシュを1つ取り出し、雲7層を貫いて村の該当区画へ飛翔させる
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

      var projMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 24, 18),
        miracleOrbMat
      );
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
        // ラウンド進行珠を色づけ（奇跡を使ったラウンドは黄金、全却下は群青）
        var bead = roundBeads[state.roundIndex];
        if (bead) {
          var usedMiracleThisRound = state.activePlaques.some(function (p) {
            return p.status === 'CONSUMED_BY_MIRACLE';
          });
          bead.mat.emissive = new THREE.Color(usedMiracleThisRound ? 0xFFB72B : 0x4A6AC9);
          bead.mat.emissiveIntensity = 0.75;
        }
        state.roundTransitionTimer = 1.05;
      }
    }

    // -------------------------------------------------------------------------
    // 入力評価結果に基づく多段状態伝播（要素A: 札押印 → 要素B: 光の玉/対立札連鎖 → 要素C: 村区画＆水位＆枯渇ロック）
    // -------------------------------------------------------------------------
    function executeEvaluatedDrop(plaque, partnerPlaque, evalResult) {
      state.lastActionResult = evalResult;

      // 1. 中央クッション観察・空振り状態（自動補正せず村の該当区画を照らしてカメラが注目）
      if (evalResult.stateId === 'ACTION_CUSHION_INSPECT_UNFULFILLED') {
        plaque.status = 'UNSTAMPED';
        plaque.targetPos.copy(plaque.homePos);
        state.inspectFocusDistrict = plaque.spec.districtId;
        state.inspectTimer = 1.4;
        villageWorld.focusDistrictRing(plaque.spec.districtId, 0xFFE27A);
        sound.playInspectChime();
        return;
      }

      // 2. 光の玉0個での「きせき」判子への制約違反ドロップ（自動補正なし目標不成立状態）
      if (evalResult.stateId === 'ACTION_MIRACLE_DEPLETED_VIOLATION') {
        plaque.status = 'BOUNCED_UNFULFILLED';
        plaque.miracleLockedOut = true;
        // きせき判子台から手前中央左へ弾き返された不成立物理位置に留まる
        plaque.targetPos.set(-1.05, DESK_SURFACE_Y + 0.03, 2.52);
        plaque.targetRot.set(0, -0.28, 0.06);
        miracleStation.shakeAnim = 1.0;
        sound.playDepletedBounce();
        return;
      }

      // 3. 「きせき」成立状態 ＋ 相反する対の札への自動連鎖却下伝播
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

          // 奇跡を叶えた札は黄金の光となって村へ溶け込む
          plaque.status = 'CONSUMED_BY_MIRACLE';
          plaque.aoMesh.visible = false;
          plaque.targetScale = 0.01;
          plaque.targetPos.y += 0.65;

          // 段階伝播：対立するもう1枚の札が存在し未押印なら連鎖的に「ごめんね」判子が発動して却下山へ積まれる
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

      // 4. 「ごめんね」単体却下押印状態（対のもう1枚は未押印のまま机上に残り操作可能）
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
    // 第4段階：むすびの場面（選び方で変わる排他的到達場面と村＆却下山の並置）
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

      // 到達状態ごとの固有3D構造変化と照明変化
      if (fin.endingStateId === 'ENDING_SUN_FESTIVAL_VILLAGE') {
        sunLight.color.setHex(0xFFE9B8);
        sunLight.intensity = 1.38;
        // 雲の窓口の上にも祝福の太陽リングが出現
        var sunHalo = new THREE.Mesh(new THREE.TorusGeometry(3.8, 0.10, 14, 48), antiqueBrassMat);
        sunHalo.position.set(0, -1.5, -15.5);
        finaleCrownGroup.add(sunHalo);
      } else if (fin.endingStateId === 'ENDING_LUSH_WATER_VILLAGE') {
        sunLight.color.setHex(0xDDF4FF);
        sunLight.intensity = 1.22;
        // 村中央に輝く水鏡クリスタル噴水塔が出現
        var waterSpire = new THREE.Mesh(new THREE.ConeGeometry(0.65, 2.8, 24), miracleOrbMat);
        waterSpire.position.set(0, -4.2, -21.5);
        finaleCrownGroup.add(waterSpire);
      } else if (fin.endingStateId === 'ENDING_BALANCED_HARMONY_VILLAGE') {
        sunLight.color.setHex(0xFFF3D6);
        sunLight.intensity = 1.32;
        var prismOrb = new THREE.Mesh(new THREE.SphereGeometry(0.65, 28, 22), miracleOrbMat);
        prismOrb.position.set(0, -2.6, -18.5);
        finaleCrownGroup.add(prismOrb);
      } else {
        // ENDING_DROUGHT_SLAPSTICK_OVERLOAD（目標不成立・却下札山崩壊状態）
        sunLight.color.setHex(0xE8C89E);
        sunLight.intensity = 0.96;
      }

      sound.playFinaleFanfare(fin.isGoalFulfilled);
      finaleBar.classList.remove('hidden');
    }

    function resetGame() {
      sound.unlock();
      sound.playPickup();
      finaleBar.classList.add('hidden');
      clearFinaleExtras();

      // 既存の札メッシュをすべて撤去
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

      sunLight.color.setHex(0xFFF0D2);
      sunLight.intensity = 1.24;
      updateMiraclePadLockVisual();
      villageWorld.resetAllDistricts();
      spawnRound(0);
    }

    // -------------------------------------------------------------------------
    // タップ＆ドラッグ操作（大きな当たり判定・3D平面レイキャスト・背景オービット）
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
      // 5歳児向けに寛容な当たり判定（メッシュ直接ヒット＋机上の距離判定を併用）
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

      // むすびの場面（または通常時）に却下札の山や村をタップすると気持ちよく反応する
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

      // 札以外の空や村をドラッグすると3Dカメラ視点が滑らかにオービット回転し遠近が変化する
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

          // 判子台に近づくと磁石のように柔らかく吸い寄せる（正確な位置合わせ不要）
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

        // 入力座標・移動距離・残り奇跡数を条件式へ直接渡して状態遷移を決定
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

    // 補助アイコンボタン群（すべて文字なし絵記号）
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

    function animate() {
      requestAnimationFrame(animate);
      var dt = Math.min(0.05, clock.getDelta());
      var elapsed = clock.getElapsedTime();

      // ラウンド遷移タイマー（入力評価完了後の次ラウンド配札）
      if (state.roundTransitionTimer > 0) {
        state.roundTransitionTimer -= dt;
        if (state.roundTransitionTimer <= 0) {
          spawnRound(state.roundIndex + 1);
        }
      }

      // 透視投影カメラの動的3D座標計算（札ドラッグ視差 ＋ オービット ＋ 遠近ズーム ＋ むすびの引き全景）
      var baseCamPos = new THREE.Vector3(0, 4.9, 9.2);
      var baseLook = new THREE.Vector3(0, -1.05, -5.8);

      if (state.stage === 4) {
        // むすびの場面：窓口が少し引き、奇跡で満ちた村と却下札の山が並んで見渡せるパノラマ構図
        baseCamPos.set(0.6 + Math.sin(elapsed * 0.25) * 0.9, 6.25, 11.4);
        baseLook.set(0.4, -1.75, -8.5);
      } else if (state.cameraZoomVillage) {
        // 村クローズアップ視点：雲の開口へカメラが前進して村の立体構造を間近に見下ろす
        baseCamPos.set(0, 2.55, 1.4);
        baseLook.set(0, -5.3, -20.8);
      }

      // ドラッグ中の札の3D座標に応じたリアルなカメラ遠近視差
      var dragParallaxX = 0;
      var dragParallaxY = 0;
      if (state.draggingPlaque) {
        dragParallaxX = state.dragCurrentPos.x * 0.36;
        dragParallaxY = (2.15 - state.dragCurrentPos.z) * 0.22;
      }

      // 中央クッション観察時の村区画注目シフト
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

      // 光の玉の浮遊アニメーション
      orbSockets.forEach(function (s, idx) {
        if (!s.active) return;
        s.orbMesh.position.y = s.homePos.y + Math.sin(elapsed * 2.5 + idx * 1.1) * 0.045;
        s.orbMesh.rotation.y += dt * 0.9;
        s.haloMat.opacity = 0.24 + Math.sin(elapsed * 3.4 + idx) * 0.08;
      });

      // 判子台のガイド発光と押印モーション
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

      // 祈りの札のスムーズ補間と接触影(AO)連動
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
          var lift = Math.max(0, pl.group.position.y - DESK_SURFACE_Y);
          pl.aoMesh.material.opacity = Math.max(0, 0.62 - lift * 0.75) * Math.min(1, curScale);
        }
      }

      // 却下札の山をタップした時のぷるぷる揺れ
      if (state.stackWobbleTimer > 0) {
        state.stackWobbleTimer = Math.max(0, state.stackWobbleTimer - dt * 1.8);
        state.rejectedStack.forEach(function (pl, idx) {
          pl.group.rotation.z = Math.sin(state.stackWobbleTimer * Math.PI * 6 + idx * 0.5) * 0.14;
        });
      }

      // 対立リンク弧の脈動
      if (conflictArcMesh && conflictArcMesh.visible) {
        conflictArcMat.opacity = 0.38 + Math.sin(elapsed * 4.5) * 0.22;
      }

      // 村へ向かって飛ぶ奇跡の光の玉の弾道と着弾時の村区画変化発火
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

      renderer.render(scene, camera);
    }

    updateMiraclePadLockVisual();
    spawnRound(0);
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
【3D品質仕様 完了条件：全主要マテリアルと使用マップ（map／bump／roughness 等）の対応表】
--------------------------------------------------------------------------------
No. | マテリアル名 (Material.name)     | 対象オブジェクト                         | 使用マップ (解像度)
----+----------------------------------+------------------------------------------+----------------------------------------------------------
 1  | skyGradientDomeMat               | グラデーション空天球ドーム               | map (512x512 鉛直大気グラデーション)
 2  | cloudLayerMat_0                  | 体積雲 第1層（最上・陽光散乱高密度層）   | map (1024x1024), alphaMap (1024x1024), bumpMap (1024x1024)
 3  | cloudLayerMat_1                  | 体積雲 第2層                             | map (1024x1024), alphaMap (1024x1024), bumpMap (1024x1024)
 4  | cloudLayerMat_2                  | 体積雲 第3層                             | map (1024x1024), alphaMap (1024x1024), bumpMap (1024x1024)
 5  | cloudLayerMat_3                  | 体積雲 第4層（中間透過層）               | map (1024x1024), alphaMap (1024x1024), bumpMap (1024x1024)
 6  | cloudLayerMat_4                  | 体積雲 第5層                             | map (1024x1024), alphaMap (1024x1024), bumpMap (1024x1024)
 7  | cloudLayerMat_5                  | 体積雲 第6層                             | map (1024x1024), alphaMap (1024x1024), bumpMap (1024x1024)
 8  | cloudLayerMat_6                  | 体積雲 第7層（最下・雲底青影薄層）       | map (1024x1024), alphaMap (1024x1024), bumpMap (1024x1024)
 9  | cloudRimPuffMat                  | 窓口足場および覗き窓周囲の立体雲塊       | map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024)
10  | terrainGrassSoilMat              | 眼下の村の実在地形メッシュ（草・土・道） | map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024)
11  | villageStoneBrickMat             | 家並みの石壁・太鼓橋・噴水・風車塔・丸石 | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
12  | villageTerracottaMat             | 家並み・風車小屋の素焼き瓦屋根           | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
13  | villageCedarWoodMat              | 村の扉・木柱・風車骨・水車・帆船船体・幹 | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
14  | villageOakPropMat                | 花アーチ・釣り舟・屋台木枠・村人頭部・籠 | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
15  | villageFabricMat                 | 帆船の帆・風車羽根布・洗濯物・羊の毛・服 | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
16  | villageFestiveClothMat           | 屋台の紅白幌・花飾り・リンゴ・相合傘布   | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
17  | villageBlueClothMat              | 雨雲塊・新郎衣装・水車番衣装             | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
18  | villageWaterMat                  | 川・入り江・噴水・水路・雨粒・水たまり   | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
19  | treeFoliageInstMat               | 森の木々72本・果樹・野花・作物の葉叢     | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
20  | farmlandSoilMat                  | 乾いた畑の畝メッシュ                     | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
21  | farmlandWetSoilMat               | 雨の奇跡で潤った畑の湿潤土壌メッシュ     | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
22  | villageBrassMat                  | 村の王冠・金の魚・提灯・ジョウロ金具     | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
23  | deskCedarWoodMat                 | 雲の窓口の面取り木製机・却下トレイ・木錠 | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
24  | honeyOakWoodMat                  | 祈りの札（絵馬）木枠・回転体判子ハンドル | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
25  | deskRunnerClothMat               | 窓口机中央の織り布テーブルランナー       | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
26  | antiqueBrassMat                  | 判子台座・判子金具・光の玉台座・絵馬環   | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
27  | miraclePadClothMat               | 左側「きせき」判子台の織り布印面         | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
28  | sorryPadClothMat                 | 右側「ごめんね」判子台の織り布印面・雲紋 | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
29  | miracleOrbCrystalMat             | 机上の光の玉4個・太陽判子核・飛翔光球    | map (512x512),   emissiveMap (512x512), bumpMap, roughnessMap
30  | waxSealMiracleMat                | 札に押される「きせき」太陽封蝋メッシュ   | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
31  | waxSealSorryMat                  | 札に押される「ごめんね」雲封蝋メッシュ   | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
32  | plaqueFaceMat_[12種の祈りキー]   | 文字なし絵と記号の祈り札イラスト面全12種 | map (512x512),   bumpMap (512x512),   roughnessMap (512x512)
（※接地影 Contact AO は createContactShadowTexture() による 512x512 透過マップを全主要接地物直下に配置）

================================================================================
【インタラクティブ実装の完了条件4：有効入力範囲内の3具体的入力値と到達状態ID・構造変化の対応関係】
（起動時に window.__verifyInteractiveStates() が実コードの条件分岐式へ代入して自動検証済み）
--------------------------------------------------------------------------------
■ 検証ケース1（左側のきせき判子領域へのドラッグ入力・目標成立＆対立連鎖状態）
  - 具体的入力値 : { dropX: -2.6, dropZ: 1.9, dragDist: 2.6, remainingOrbs: 4, hasPartnerUnstamped: true }
  - 発火条件式   : (dragDist >= 0.42 && dropX <= -0.35 && remainingOrbs > 0)
  - 到達状態ID   : "ACTION_MIRACLE_GRANTED_CHAIN"
  - 発生する構造変化:
      (1) 机上の光の玉メッシュが1個消費・非表示化され、7層の体積雲を透過照明しながら村の該当区画へ飛翔し、新規3D構造物（大虹・花アーチ・満水水路・作物InstancedMesh等）を出現させる。
      (2) 同時に相反する対の祈り札が状態伝播により連鎖発火し、"ごめんね"封蝋メッシュが付与されて窓口右隅の却下札の3D山(rejectedStack)へ物理積層され、対になる村区画がコミカル落胆構造へ遷移する。

■ 検証ケース2（光の玉枯渇後のきせき判子領域への入力、または中央未搬送値・自動補正なし目標不成立状態）
  - 具体的入力値 : { dropX: -2.6, dropZ: 1.9, dragDist: 2.6, remainingOrbs: 0, hasPartnerUnstamped: true }
                   （※中央無搬送値 { dropX: 0.0, dropZ: 2.1, dragDist: 0.12, remainingOrbs: 4 } では "ACTION_CUSHION_INSPECT_UNFULFILLED" へ遷移）
  - 発火条件式   : (dragDist >= 0.42 && dropX <= -0.35 && remainingOrbs <= 0)
  - 到達状態ID   : "ACTION_MIRACLE_DEPLETED_VIOLATION"
  - 発生する構造変化:
      (1) 自動で「きせき」や「ごめんね」へ補正押印されることなく、木製ロック枠が閉じたきせき判子台が空振り振動を起こし、札を机手前の不成立待機位置(-1.05, y, 2.52)へ物理的に弾き返す（status = "BOUNCED_UNFULFILLED"）。
      (2) 当該札に対するきせき押印が論理ロック（nextOperableTargets = ["STAMP_SORRY_ONLY"]）され、右側の「ごめんね」判子台へのドラッグのみ受け付ける状態となる。

■ 検証ケース3（右側のごめんね判子領域へのドラッグ入力・単体却下積層＆対札操作継続状態）
  - 具体的入力値 : { dropX: 2.6, dropZ: 1.9, dragDist: 2.6, remainingOrbs: 4, hasPartnerUnstamped: true }
  - 発火条件式   : (dragDist >= 0.42 && dropX >= 0.35)
  - 到達状態ID   : "ACTION_SORRY_REJECTED_SINGLE"
  - 発生する構造変化:
      (1) 光の玉は消費されず、札表面に群青色の立体封蝋メッシュ(waxSealSorryMat)が結合され、窓口右奥の却下札の山(rejectedStack)の上に物理的に積み上がる（11枚到達時は山全体が机上へ扇状に崩れる過負荷崩壊構造へ遷移）。
      (2) 該当村区画のみがコミカル落胆3D構造（相合傘・跳ねるカエル・膨らむ羊等）へ変化し、対立ペアのもう1枚の札は連鎖消滅せず未押印のまま机上に残って次の操作対象として維持される。

（※さらに全7ラウンド終了時の最終場面も、選択履歴に応じて "ENDING_SUN_FESTIVAL_VILLAGE" / "ENDING_LUSH_WATER_VILLAGE" / "ENDING_BALANCED_HARMONY_VILLAGE" / "ENDING_DROUGHT_SLAPSTICK_OVERLOAD" の4種の排他的3D場面構造へ分岐し、単一終了状態へ合流しないことを __verifyInteractiveStates() で検証済み）
================================================================================
*/
