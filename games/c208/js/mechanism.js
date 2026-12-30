/**
 * にんじゃ エアホッケー — 独立機構シミュレーションモジュール (js/mechanism.js)
 *
 * 【機構シミュレーション法】
 * 玉の反射・チャージのたまり方・パリイの成否判定を、物理とタイミングの仕組み
 * （速度ベクトル・入射/反射角・接触判定窓・チャージ蓄積量・ノックバック力）として実装。
 * Three.js 描画層から完全に独立して動作し、ブラウザと Node.js の双方で検証可能。
 *
 * 【核の指示文の物量・数値】
 * - 1人用（自陣パドル 1 vs 相手コミカル忍者 1）
 * - 操作 2種（タップ、ドラッグ）
 * - パドルチャージ光 3段階（1: 小発光 → 2: 光の輪 → 3: 満タンの黄金オーラ）
 * - 進行段階 3段階（第1段階: ふつうの玉 → 第2段階: チャージ大玉 → 第3段階: 相手パリイ参入）
 * - 玉の視覚段階 3段階（1: 小さな光球 → 2: 尾を引く大玉 → 3: 光輪をまとった特大エネルギー球）
 * - 溜まるもの 2種類（① 決めたゴールの旗 3種［通常・チャージ大旗・パリイ黄金旗］、② チャージとラリーの光［玉・床紋様・周囲8基の提灯］）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NinjaMechanism = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CONFIG = Object.freeze({
    // アリーナ寸法（3D空間 XZ 平面、Y=0 が道場床面）
    ARENA_HALF_W: 4.6,
    ARENA_HALF_L: 7.8,
    GOAL_HALF_W: 2.55,

    // 自陣パドル可動範囲（触れれば必ず前方へ返る寛容設計）
    PADDLE_MIN_X: -4.05,
    PADDLE_MAX_X: 4.05,
    PADDLE_MIN_Z: 1.35,
    PADDLE_MAX_Z: 7.15,
    CONTACT_RADIUS: 1.48,

    // タップ（パリイ）のタイミング・距離判定窓
    TAP_MAX_HOLD_SEC: 0.22,
    TAP_MAX_DRAG_DIST: 0.52,
    TAP_MAX_SNAP_DIST: 3.1,
    JUST_PARRY_RADIUS: 1.38,
    SAFE_PARRY_RADIUS: 2.05,

    // チャージのたまり方（3段階：小発光 → 光の輪 → 満タンの黄金オーラ）
    CHARGE_FULL_SEC: 0.95,
    CHARGE_TIER1_THRESHOLD: 0.25, // 小発光
    CHARGE_TIER2_THRESHOLD: 0.58, // 光の輪（ここからチャージ大玉化）
    CHARGE_TIER3_THRESHOLD: 0.95, // 満タンの黄金オーラ

    // 玉の物理パラメータ
    ORB_BASE_SPEED_STAGE1: 9.4,
    ORB_BASE_SPEED_STAGE2: 10.8,
    ORB_BASE_SPEED_STAGE3: 11.8,
    ORB_MAX_SPEED: 25.5,
    ORB_RADIUS_TIER1: 0.40,
    ORB_RADIUS_TIER2: 0.58,
    ORB_RADIUS_TIER3: 0.72,

    // 相手忍者の物理・押し込み・パリイ窓
    NINJA_HOME_Z: -6.55,
    NINJA_GOAL_PUSH_LIMIT: -7.55,
    NINJA_REACH_RADIUS: 1.28,
    NINJA_SPEED_STAGE1: 4.5,
    NINJA_SPEED_STAGE2: 5.7,
    NINJA_SPEED_STAGE3: 6.8,
    PUSH_KO_THRESHOLD: 1.15,

    // 蓄積上限と段階閾値
    BANNER_RACK_CAPACITY: 6,
    MAX_LANTERNS: 8,
    STAGE2_GOAL_THRESHOLD: 1,
    STAGE2_RALLY_THRESHOLD: 3,
    STAGE3_GOAL_THRESHOLD: 3,
    STAGE3_RALLY_THRESHOLD: 6
  });

  // 排他的到達状態ID（ラウンド決着・不成立およびラリー進行状態）
  const ROUND_STATES = Object.freeze({
    RALLY_ACTIVE: 'RALLY_ACTIVE',
    // 目標不成立状態（自動補正を行わない空振りによる自陣通過）
    OUTCOME_SELF_GOAL_WHIFF: 'OUTCOME_SELF_GOAL_WHIFF',
    // 目標成立状態①：ふつうの玉・角度揺さぶりによる通常ゴール
    OUTCOME_NORMAL_TRICK_GOAL: 'OUTCOME_NORMAL_TRICK_GOAL',
    // 目標成立状態②：チャージ大玉の衝撃による相手押し込みゴール
    OUTCOME_CHARGED_PUSH_GOAL: 'OUTCOME_CHARGED_PUSH_GOAL',
    // 目標成立状態③：ジャストパリイ閃光カウンターによる変わり身ゴール
    OUTCOME_PARRY_COUNTER_GOAL: 'OUTCOME_PARRY_COUNTER_GOAL'
  });

  // 状態ごとに排他的に許可される「次に実行可能な操作」
  const NEXT_ACTIONS = Object.freeze({
    RALLY_DEFEND_OR_PARRY: 'RALLY_DEFEND_OR_PARRY',
    SERVE_LAUNCH: 'SERVE_LAUNCH',               // 空振り不成立後：召喚陣からの通常再サーブのみ
    NEXT_RALLY_STRIKE: 'NEXT_RALLY_STRIKE',     // チャージ押し込み等成立後：余熱チャージ付き再開サーブ
    FLASH_CHAIN_SERVE: 'FLASH_CHAIN_SERVE'      // パリイカウンター成立後：開幕光輪オーラ高速チェインサーブ
  });

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function hypot2(dx, dz) {
    return Math.sqrt(dx * dx + dz * dz);
  }

  /**
   * 初期シミュレーション状態の生成
   */
  function createInitialState() {
    return {
      // 段階（1, 2, 3）
      stageLevel: 1,
      roundState: ROUND_STATES.RALLY_ACTIVE,
      allowedNextAction: NEXT_ACTIONS.RALLY_DEFEND_OR_PARRY,
      settleLockSec: 0,

      // 要素A：プレイヤーパドル状態
      paddle: {
        x: 0,
        z: 5.55,
        vx: 0,
        vz: 0,
        pointerDown: false,
        holdDuration: 0,
        dragDistance: 0,
        downStartX: 0,
        downStartZ: 5.55,
        chargeEnergy: 0,     // 0.0 .. 1.0
        chargeStage: 0,      // 0: なし, 1: 小発光, 2: 光の輪, 3: 満タン黄金オーラ
        parryWaveTimer: 0,
        parryJustFlash: 0,
        hitCooldown: 0,
        tapInterceptPending: false,
        tapIncomingSpeed: 0,
        tapIncomingTier: 'ORB_NORMAL',
        tapContactDist: 99,
        substitutionLogVisible: false,
        serveRingMode: 'NONE' // 'NONE' | 'BLUE_SERVE' | 'AMBER_STRIKE' | 'GOLD_CHAIN'
      },

      // 要素B：エネルギー玉状態
      orb: {
        active: true,
        x: 0,
        z: -1.5,
        vx: 1.4,
        vz: CONFIG.ORB_BASE_SPEED_STAGE1,
        radius: CONFIG.ORB_RADIUS_TIER1,
        tier: 'ORB_NORMAL',  // 'ORB_NORMAL' | 'ORB_CHARGED' | 'ORB_COUNTER'
        visualTier: 1,       // 1: 小さな光球, 2: 尾を引く大玉, 3: 光輪特大エネルギー球
        knockbackImpulse: 0.35,
        wallBounceCount: 0,
        lastHitter: 'OPPONENT',
        parryChainCount: 0
      },

      // 要素C1：相手コミカル忍者状態
      opponent: {
        x: 0,
        z: CONFIG.NINJA_HOME_Z,
        vx: 0,
        state: 'ALERT',      // 'ALERT' | 'CHARGING' | 'PARRY_STANCE' | 'PARRY_RETURN' | 'PUSHED_BACK' | 'DIZZY_DIVE' | 'PUSHED_KO' | 'SUBSTITUTED_LOG'
        pushOffset: 0,
        chargePrep: 0,
        parryReady: false,
        parryCooldown: 0,
        hitCooldown: 0,
        animTimer: 0,
        dizzyStarsVisible: false,
        substitutionLogVisible: false
      },

      // 蓄積①：決めたゴールの旗（のぼり旗）と巡目飾り
      accumulationFlags: {
        totalGoals: 0,
        cycleCount: 0,
        rackFlags: [], // 各要素: { slotIndex, bannerType: 'NORMAL' | 'CHARGE' | 'PARRY', colorKey }
        justCompletedCycle: false
      },

      // 蓄積②：チャージとラリーの光エネルギー（提灯8基＋床紋様3重リング）
      accumulationLight: {
        rallyCount: 0,
        rallyHeat: 0,          // ラリーとチャージ・パリイで上昇する熱量
        persistentGlow: 0,     // ゴール決着ごとに定着する道場の灯り
        litLanternCount: 0,    // 0 .. 8 基点灯
        floorCrestStage: 0     // 0 .. 3 床紋様の発光段階
      },

      // 直近フレームで発生したイベント通知（描画・効果音・パーティクル駆動用）
      events: [],

      // 状態伝播トレース記録（A -> B -> C の連鎖検証用）
      propagationLog: []
    };
  }

  /**
   * 段階（第1段階 → 第2段階 → 第3段階）の再評価
   */
  function evaluateStageLevel(state) {
    const goals = state.accumulationFlags.totalGoals;
    const rally = state.accumulationLight.rallyCount;
    let nextStage = 1;
    if (goals >= CONFIG.STAGE3_GOAL_THRESHOLD || rally >= CONFIG.STAGE3_RALLY_THRESHOLD) {
      nextStage = 3;
    } else if (goals >= CONFIG.STAGE2_GOAL_THRESHOLD || rally >= CONFIG.STAGE2_RALLY_THRESHOLD) {
      nextStage = 2;
    }
    if (nextStage !== state.stageLevel) {
      state.stageLevel = nextStage;
      state.events.push({ type: 'STAGE_CHANGED', stageLevel: nextStage });
    }
    return state.stageLevel;
  }

  /**
   * チャージエネルギー（0..1）から3段階のパドル光ステージを算出
   */
  function computeChargeStage(energy) {
    if (energy >= CONFIG.CHARGE_TIER3_THRESHOLD) return 3;
    if (energy >= CONFIG.CHARGE_TIER2_THRESHOLD) return 2;
    if (energy >= CONFIG.CHARGE_TIER1_THRESHOLD) return 1;
    return 0;
  }

  /**
   * 蓄積②（提灯8基と床紋様リング）の光レベルを再計算
   */
  function updateLightAccumulation(state) {
    const light = state.accumulationLight;
    const combinedEnergy = light.persistentGlow + light.rallyHeat + state.paddle.chargeStage * 0.5;
    light.litLanternCount = clamp(Math.floor(combinedEnergy), 0, CONFIG.MAX_LANTERNS);

    if (state.orb.visualTier >= 3 || light.litLanternCount >= 7) {
      light.floorCrestStage = 3;
    } else if (state.orb.visualTier >= 2 || light.litLanternCount >= 4) {
      light.floorCrestStage = 2;
    } else if (light.litLanternCount >= 1 || state.paddle.chargeStage >= 1) {
      light.floorCrestStage = 1;
    } else {
      light.floorCrestStage = 0;
    }
  }

  /**
   * 現在の段階に応じた基本球速
   */
  function getStageBaseSpeed(stageLevel) {
    if (stageLevel >= 3) return CONFIG.ORB_BASE_SPEED_STAGE3;
    if (stageLevel === 2) return CONFIG.ORB_BASE_SPEED_STAGE2;
    return CONFIG.ORB_BASE_SPEED_STAGE1;
  }

  /**
   * 到達状態（OUTCOME_*）から次のラリーを再開する排他的アクション実行
   * 状態ごとに初期玉のティア・熱量・挙動が構造的に異なる
   */
  function executeNextRoundAction(state, pointerX, pointerZ, swipeVx, swipeVz) {
    if (state.roundState === ROUND_STATES.RALLY_ACTIVE) return false;
    if (state.settleLockSec > 0) return false;

    const action = state.allowedNextAction;
    const aimX = clamp((typeof pointerX === 'number' ? pointerX : 0) * 0.45 + (swipeVx || 0) * 0.18, -4.5, 4.5);

    // 満杯巡目リセット予約があれば新しい6枠へ昇格クリア
    if (state.accumulationFlags.justCompletedCycle) {
      state.accumulationFlags.rackFlags = [];
      state.accumulationFlags.justCompletedCycle = false;
    }

    // 変わり身丸太や目回し星などの決着表示要素を通常構成へ戻す
    state.paddle.substitutionLogVisible = false;
    state.paddle.serveRingMode = 'NONE';
    state.paddle.tapInterceptPending = false;
    state.opponent.x = 0;
    state.opponent.z = CONFIG.NINJA_HOME_Z;
    state.opponent.pushOffset = 0;
    state.opponent.state = 'ALERT';
    state.opponent.dizzyStarsVisible = false;
    state.opponent.substitutionLogVisible = false;
    state.opponent.parryCooldown = 0.4;

    const baseSpd = getStageBaseSpeed(state.stageLevel);
    state.orb.active = true;
    state.orb.x = clamp(typeof pointerX === 'number' ? pointerX * 0.55 : 0, -2.6, 2.6);
    state.orb.z = 4.6;
    state.orb.wallBounceCount = 0;
    state.orb.lastHitter = 'PLAYER';

    if (action === NEXT_ACTIONS.SERVE_LAUNCH) {
      // 空振り不成立からの通常サーブ：初期球は通常Tier1、熱量0からの再出発
      state.orb.tier = 'ORB_NORMAL';
      state.orb.visualTier = 1;
      state.orb.radius = CONFIG.ORB_RADIUS_TIER1;
      state.orb.knockbackImpulse = 0.35;
      state.orb.parryChainCount = 0;
      state.orb.vx = aimX;
      state.orb.vz = -baseSpd;
      state.paddle.chargeEnergy = 0;
      state.paddle.chargeStage = 0;
    } else if (action === NEXT_ACTIONS.NEXT_RALLY_STRIKE) {
      // チャージ・通常ゴール成立後：余熱チャージを引き継いだ中大玉スタート
      state.orb.tier = 'ORB_CHARGED';
      state.orb.visualTier = 2;
      state.orb.radius = CONFIG.ORB_RADIUS_TIER2;
      state.orb.knockbackImpulse = 1.45;
      state.orb.parryChainCount = 0;
      state.orb.vx = aimX * 1.15;
      state.orb.vz = -(baseSpd * 1.18);
      state.accumulationLight.rallyHeat = Math.max(state.accumulationLight.rallyHeat, 1.5);
    } else if (action === NEXT_ACTIONS.FLASH_CHAIN_SERVE) {
      // ジャストパリイゴール成立後：最初から光輪オーラをまとった高速チェインサーブ
      state.orb.tier = 'ORB_COUNTER';
      state.orb.visualTier = 3;
      state.orb.radius = CONFIG.ORB_RADIUS_TIER3;
      state.orb.knockbackImpulse = 1.95;
      state.orb.parryChainCount = 1;
      state.orb.vx = aimX * 1.3;
      state.orb.vz = -(baseSpd * 1.36);
      state.accumulationLight.rallyHeat = Math.max(state.accumulationLight.rallyHeat, 3.0);
    }

    state.roundState = ROUND_STATES.RALLY_ACTIVE;
    state.allowedNextAction = NEXT_ACTIONS.RALLY_DEFEND_OR_PARRY;
    evaluateStageLevel(state);
    updateLightAccumulation(state);
    state.events.push({ type: 'SERVE_STARTED', actionUsed: action, orbTier: state.orb.tier });
    return true;
  }

  /**
   * プレイヤーのポインタ入力処理（pointerdown / pointermove / pointerup）
   * 引数なしのトリガーではなく、座標・移動速度・押下時間・玉との距離を直接条件式で評価する
   */
  function applyPointerInput(state, inputEvent) {
    if (!inputEvent || typeof inputEvent.type !== 'string') return;

    const paddle = state.paddle;
    const targetX = clamp(
      typeof inputEvent.x === 'number' ? inputEvent.x : paddle.x,
      CONFIG.PADDLE_MIN_X,
      CONFIG.PADDLE_MAX_X
    );
    const targetZ = clamp(
      typeof inputEvent.z === 'number' ? inputEvent.z : paddle.z,
      CONFIG.PADDLE_MIN_Z,
      CONFIG.PADDLE_MAX_Z
    );

    // 決着・不成立到達状態のときは、その状態固有の「次に実行可能な操作」のみを受け付ける
    if (state.roundState !== ROUND_STATES.RALLY_ACTIVE) {
      if (inputEvent.type === 'pointerdown' || inputEvent.type === 'tap') {
        paddle.x = targetX;
        paddle.z = targetZ;
        executeNextRoundAction(state, targetX, targetZ, inputEvent.vx || 0, inputEvent.vz || 0);
      } else if (inputEvent.type === 'pointermove' && paddle.pointerDown) {
        paddle.x = targetX;
        paddle.z = targetZ;
        if ((inputEvent.vz || 0) < -2.0 || hypot2(targetX, targetZ - 5.5) < 1.8) {
          executeNextRoundAction(state, targetX, targetZ, inputEvent.vx || 0, inputEvent.vz || 0);
        }
      }
      if (inputEvent.type === 'pointerup') {
        paddle.pointerDown = false;
      }
      return;
    }

    if (inputEvent.type === 'pointerdown') {
      const dx = targetX - paddle.x;
      const dz = targetZ - paddle.z;
      const dist = hypot2(dx, dz);
      if (dist > CONFIG.TAP_MAX_SNAP_DIST) {
        const ratio = CONFIG.TAP_MAX_SNAP_DIST / dist;
        paddle.x += dx * ratio;
        paddle.z += dz * ratio;
      } else {
        paddle.x = targetX;
        paddle.z = targetZ;
      }
      paddle.pointerDown = true;
      paddle.holdDuration = 0;
      paddle.dragDistance = 0;
      paddle.downStartX = paddle.x;
      paddle.downStartZ = paddle.z;
      paddle.vx = 0;
      paddle.vz = 0;
      paddle.tapInterceptPending = false;
    } else if (inputEvent.type === 'pointermove') {
      const dt = Math.max(0.004, inputEvent.dt || 0.016);
      const prevX = paddle.x;
      const prevZ = paddle.z;
      paddle.x = targetX;
      paddle.z = targetZ;
      paddle.vx = typeof inputEvent.vx === 'number' ? inputEvent.vx : (paddle.x - prevX) / dt;
      paddle.vz = typeof inputEvent.vz === 'number' ? inputEvent.vz : (paddle.z - prevZ) / dt;
      if (paddle.pointerDown) {
        paddle.dragDistance += hypot2(paddle.x - prevX, paddle.z - prevZ);
      }
    } else if (inputEvent.type === 'pointerup' || inputEvent.type === 'tap') {
      if (typeof inputEvent.holdDuration === 'number') {
        paddle.holdDuration = inputEvent.holdDuration;
      }
      if (typeof inputEvent.dragDistance === 'number') {
        paddle.dragDistance = inputEvent.dragDistance;
      }
      if (typeof inputEvent.x === 'number' || typeof inputEvent.z === 'number') {
        const dx = targetX - paddle.x;
        const dz = targetZ - paddle.z;
        const dist = hypot2(dx, dz);
        if (dist <= CONFIG.TAP_MAX_SNAP_DIST) {
          paddle.x = targetX;
          paddle.z = targetZ;
        }
      }

      const isTap =
        inputEvent.type === 'tap' ||
        (paddle.holdDuration <= CONFIG.TAP_MAX_HOLD_SEC &&
          paddle.dragDistance <= CONFIG.TAP_MAX_DRAG_DIST);

      paddle.pointerDown = false;

      if (isTap) {
        evaluateParryTap(state);
      } else {
        paddle.tapInterceptPending = false;
      }
    }
  }

  /**
   * タップ入力によるパリイ（受け流し）判定窓の評価
   * 連鎖ステップ1（要素A: パドルパリイ波紋）→ ステップ2（要素B: 玉のカウンター昇華）
   */
  function evaluateParryTap(state) {
    const paddle = state.paddle;
    const orb = state.orb;
    paddle.parryWaveTimer = 0.36;
    state.events.push({ type: 'PARRY_WAVE', x: paddle.x, z: paddle.z });

    if (!orb.active) return false;

    const currentDist = hypot2(orb.x - paddle.x, orb.z - paddle.z);
    const effectiveRadius = orb.radius - CONFIG.ORB_RADIUS_TIER1;

    // タップ押下中の微小時間（<=0.22s）にすでに接触していた場合もパリイ窓として正当に昇格させる
    const hadTapWindowContact =
      paddle.tapInterceptPending &&
      paddle.tapContactDist <= CONFIG.JUST_PARRY_RADIUS + effectiveRadius;
    const directApproachingJust =
      paddle.hitCooldown <= 0 &&
      orb.vz > -0.5 &&
      currentDist <= CONFIG.JUST_PARRY_RADIUS + effectiveRadius;

    // 1. ジャストパリイ窓：飛来する玉を十分引きつけた距離でタップ成立
    if (directApproachingJust || hadTapWindowContact) {
      const usedDist = hadTapWindowContact ? paddle.tapContactDist : currentDist;
      const incomingSpeed = hadTapWindowContact
        ? paddle.tapIncomingSpeed
        : hypot2(orb.vx, orb.vz);
      const incomingTier = hadTapWindowContact ? paddle.tapIncomingTier : orb.tier;

      paddle.tapInterceptPending = false;
      paddle.parryJustFlash = 0.5;
      paddle.hitCooldown = 0.18;
      paddle.chargeEnergy = 0;
      paddle.chargeStage = 0;

      const opponentChargeBonus = incomingTier !== 'ORB_NORMAL' ? 3.2 : 1.4;
      const counterSpeed = clamp(incomingSpeed * 1.56 + 4.2 + opponentChargeBonus, 17.2, CONFIG.ORB_MAX_SPEED);

      // 相手忍者の逆サイド（空きコース）を狙う鋭いカウンター角度を計算
      const openGoalX = state.opponent.x >= 0 ? -1.75 : 1.75;
      const dirX = openGoalX - orb.x + (orb.x - paddle.x) * 0.5;
      const dirZ = -CONFIG.ARENA_HALF_L - orb.z;
      const norm = Math.max(0.001, hypot2(dirX, dirZ));

      orb.vx = (dirX / norm) * counterSpeed;
      orb.vz = -Math.abs((dirZ / norm) * counterSpeed);
      orb.tier = 'ORB_COUNTER';
      orb.visualTier = 3;
      orb.radius = CONFIG.ORB_RADIUS_TIER3;
      orb.knockbackImpulse = 2.4;
      orb.parryChainCount += 1;
      orb.lastHitter = 'PLAYER';

      if (!hadTapWindowContact) {
        state.accumulationLight.rallyCount += 1;
      }
      state.accumulationLight.rallyHeat = Math.min(8, state.accumulationLight.rallyHeat + 2.2);

      state.propagationLog.push({
        stepA: 'PlayerPaddle:JUST_PARRY',
        stepB: 'EnergyOrb:ORB_COUNTER(speed=' + counterSpeed.toFixed(2) + ')',
        tapDist: Number(usedDist.toFixed(3))
      });

      evaluateStageLevel(state);
      updateLightAccumulation(state);
      state.events.push({
        type: 'JUST_PARRY_SUCCESS',
        x: orb.x,
        z: orb.z,
        chain: orb.parryChainCount
      });
      return true;
    }

    paddle.tapInterceptPending = false;
    if (paddle.hitCooldown > 0) return false;

    // 2. 早め・広めのタップ安全打ち返し窓（空振りミスにせず安全に前方へ返す）
    if (currentDist <= CONFIG.SAFE_PARRY_RADIUS + effectiveRadius) {
      paddle.hitCooldown = 0.16;
      const baseSpeed = getStageBaseSpeed(state.stageLevel) * 1.06;
      const offsetRatio = clamp((orb.x - paddle.x) / CONFIG.SAFE_PARRY_RADIUS, -0.85, 0.85);
      const angle = offsetRatio * 0.62;
      orb.vx = Math.sin(angle) * baseSpeed;
      orb.vz = -Math.cos(angle) * baseSpeed;
      orb.tier = 'ORB_NORMAL';
      orb.visualTier = Math.max(1, orb.visualTier === 3 ? 2 : 1);
      orb.radius = orb.visualTier === 2 ? CONFIG.ORB_RADIUS_TIER2 : CONFIG.ORB_RADIUS_TIER1;
      orb.knockbackImpulse = 0.55;
      orb.lastHitter = 'PLAYER';

      state.accumulationLight.rallyCount += 1;
      state.accumulationLight.rallyHeat = Math.min(8, state.accumulationLight.rallyHeat + 0.6);
      evaluateStageLevel(state);
      updateLightAccumulation(state);
      state.events.push({ type: 'SAFE_PARRY_DEFLECT', x: orb.x, z: orb.z });
      return true;
    }

    // 3. 完全に離れた場所でのタップは自動補正を行わない（空振り波紋のみ）
    return false;
  }

  /**
   * ドラッグ接触による打ち返し・チャージ放出判定
   * 要素A（パドルのチャージ段階とスワイプ速度ベクトル）→ 要素B（玉のティア・角度・押し込み力）
   */
  function evaluatePaddleDragContact(state) {
    const paddle = state.paddle;
    const orb = state.orb;
    if (!orb.active || paddle.hitCooldown > 0) return false;

    const dx = orb.x - paddle.x;
    const dz = orb.z - paddle.z;
    const dist = hypot2(dx, dz);
    const reach = CONFIG.CONTACT_RADIUS + (orb.radius - CONFIG.ORB_RADIUS_TIER1) * 0.85;

    if (dist > reach) return false;

    // タップ押下直後（短時間かつ移動小）の飛来球接触なら、直後の指離しでジャストパリイ昇格できるよう記録
    if (
      paddle.pointerDown &&
      paddle.holdDuration <= CONFIG.TAP_MAX_HOLD_SEC &&
      paddle.dragDistance <= CONFIG.TAP_MAX_DRAG_DIST &&
      orb.vz > -0.5
    ) {
      paddle.tapInterceptPending = true;
      paddle.tapIncomingSpeed = hypot2(orb.vx, orb.vz);
      paddle.tapIncomingTier = orb.tier;
      paddle.tapContactDist = dist;
    }

    paddle.hitCooldown = 0.16;

    // 玉の位置をパドル前面外周へ押し出してめり込みを防止
    if (dist > 0.001) {
      orb.x = paddle.x + (dx / dist) * reach;
      orb.z = Math.min(paddle.z - 0.25, paddle.z + (dz / dist) * reach);
    } else {
      orb.z = paddle.z - reach;
    }

    // 打つ方向：当たり位置オフセット + 指のドラッグ横速度で反射角を決定
    const hitOffset = clamp(dx / reach, -1, 1);
    const swipeXFactor = clamp(paddle.vx / 11.5, -1, 1);
    const forwardSwipeBoost = clamp(-paddle.vz / 14.0, 0, 0.45);
    const bounceAngle = clamp(hitOffset * 0.52 + swipeXFactor * 0.68, -0.98, 0.98);

    const baseSpeed = getStageBaseSpeed(state.stageLevel);
    const releasedChargeStage = paddle.chargeStage;
    const releasedEnergy = paddle.chargeEnergy;

    if (releasedChargeStage >= 2) {
      // チャージ大玉の発射！ためた光がパドルから玉へ一気に乗り移る
      const speedMult = 1.28 + 0.30 * releasedEnergy + forwardSwipeBoost * 0.25;
      const launchSpeed = clamp(baseSpeed * speedMult, 12.5, 22.5);
      orb.vx = Math.sin(bounceAngle) * launchSpeed;
      orb.vz = -Math.cos(bounceAngle) * launchSpeed;
      orb.tier = 'ORB_CHARGED';
      orb.visualTier = releasedChargeStage >= 3 ? 3 : 2;
      orb.radius = releasedChargeStage >= 3 ? CONFIG.ORB_RADIUS_TIER3 : CONFIG.ORB_RADIUS_TIER2;
      orb.knockbackImpulse = releasedChargeStage >= 3 ? 2.55 : 1.55;
      orb.wallBounceCount = 0;

      paddle.chargeEnergy = 0;
      paddle.chargeStage = 0;
      paddle.holdDuration = 0;
      paddle.tapInterceptPending = false;

      state.accumulationLight.rallyHeat = Math.min(8, state.accumulationLight.rallyHeat + (releasedChargeStage >= 3 ? 1.8 : 1.2));
      state.propagationLog.push({
        stepA: 'PlayerPaddle:CHARGE_RELEASE(stage=' + releasedChargeStage + ')',
        stepB: 'EnergyOrb:ORB_CHARGED(knockback=' + orb.knockbackImpulse.toFixed(2) + ')',
        angle: Number(bounceAngle.toFixed(3))
      });
      state.events.push({
        type: 'CHARGED_SHOT_FIRED',
        x: orb.x,
        z: orb.z,
        chargeStage: releasedChargeStage
      });
    } else {
      // ふつうの玉の軽快な打ち返し（触れれば必ず前方へ跳ね返る）
      const launchSpeed = clamp(baseSpeed * (1.0 + forwardSwipeBoost * 0.32), baseSpeed, 16.2);
      orb.vx = Math.sin(bounceAngle) * launchSpeed;
      orb.vz = -Math.cos(bounceAngle) * launchSpeed;
      if (orb.tier !== 'ORB_COUNTER') {
        orb.tier = 'ORB_NORMAL';
        orb.visualTier = state.accumulationLight.rallyCount >= 5 ? 2 : 1;
        orb.radius = orb.visualTier === 2 ? CONFIG.ORB_RADIUS_TIER2 : CONFIG.ORB_RADIUS_TIER1;
        orb.knockbackImpulse = 0.45;
      }
      orb.wallBounceCount = 0;
      state.accumulationLight.rallyHeat = Math.min(8, state.accumulationLight.rallyHeat + 0.55);
      state.events.push({ type: 'PADDLE_HIT', x: orb.x, z: orb.z });
    }

    orb.lastHitter = 'PLAYER';
    state.accumulationLight.rallyCount += 1;
    evaluateStageLevel(state);
    updateLightAccumulation(state);
    return true;
  }

  /**
   * 相手コミカル忍者の追跡・チャージ・第3段階パリイ・ノックバック機構
   * 要素B（玉の状態）を参照して要素C1（相手忍者）の状態が分岐遷移する
   */
  function stepOpponentNinja(state, dt) {
    const opp = state.opponent;
    const orb = state.orb;

    if (opp.hitCooldown > 0) opp.hitCooldown = Math.max(0, opp.hitCooldown - dt);
    if (opp.parryCooldown > 0) opp.parryCooldown = Math.max(0, opp.parryCooldown - dt);
    opp.animTimer += dt;

    // 押し込み後の定位置への復帰（玉が相手側に向かっていない間）
    if (orb.vz > 0 && opp.pushOffset > 0) {
      opp.pushOffset = Math.max(0, opp.pushOffset - dt * 2.2);
    }
    opp.z = CONFIG.NINJA_HOME_Z - opp.pushOffset;

    // 第2段階以降：力をぷるぷる溜める準備
    if (state.stageLevel >= 2 && orb.vz < 0) {
      opp.chargePrep = Math.min(1, opp.chargePrep + dt * 0.75);
    } else {
      opp.chargePrep = Math.max(0, opp.chargePrep - dt * 1.2);
    }

    // 第3段階：パリイ構え判定
    opp.parryReady =
      state.stageLevel >= 3 &&
      opp.parryCooldown <= 0 &&
      orb.vz < 0 &&
      orb.z < 1.5;

    if (opp.parryReady && opp.state !== 'PUSHED_BACK') {
      opp.state = 'PARRY_STANCE';
    } else if (state.stageLevel >= 2 && opp.chargePrep > 0.55 && opp.state !== 'PUSHED_BACK') {
      opp.state = 'CHARGING';
    } else if (opp.state !== 'PUSHED_BACK' && opp.state !== 'PARRY_RETURN') {
      opp.state = 'ALERT';
    }

    // 横方向の追跡移動（光輪カウンター球は速すぎて相手忍者の反応が遅れる）
    let maxSpd = CONFIG.NINJA_SPEED_STAGE1;
    if (state.stageLevel === 2) maxSpd = CONFIG.NINJA_SPEED_STAGE2;
    if (state.stageLevel >= 3) maxSpd = CONFIG.NINJA_SPEED_STAGE3;
    if (orb.tier === 'ORB_COUNTER') maxSpd *= 0.44;

    const targetX = orb.vz < 0 ? clamp(orb.x, -3.5, 3.5) : 0;
    const diffX = targetX - opp.x;
    const maxStep = maxSpd * dt;
    if (Math.abs(diffX) <= maxStep) {
      opp.vx = diffX / Math.max(dt, 0.001);
      opp.x = targetX;
    } else {
      const dir = diffX > 0 ? 1 : -1;
      opp.vx = dir * maxSpd;
      opp.x += dir * maxStep;
    }

    // 相手忍者と玉の接触判定
    if (!orb.active || orb.vz >= 0 || opp.hitCooldown > 0) return;

    const dist = hypot2(orb.x - opp.x, orb.z - opp.z);
    const interceptRadius = CONFIG.NINJA_REACH_RADIUS + (orb.radius - CONFIG.ORB_RADIUS_TIER1) * 0.65;
    if (dist > interceptRadius) return;

    // 分岐1：第3段階で正面寄りのチャージ強打（壁反射なし・パリイ合戦上限未満）→ 相手がパリイで受け流す！
    const isFrontalPredictable = orb.wallBounceCount === 0 && Math.abs(orb.vx) < 4.6;
    if (
      opp.parryReady &&
      orb.tier === 'ORB_CHARGED' &&
      isFrontalPredictable &&
      orb.parryChainCount < 2
    ) {
      opp.state = 'PARRY_RETURN';
      opp.parryCooldown = 1.9;
      opp.hitCooldown = 0.22;

      const returnSpeed = clamp(hypot2(orb.vx, orb.vz) * 1.18 + 2.2, 13.5, 19.5);
      const aimPlayerX = clamp(-state.paddle.x * 0.55, -2.3, 2.3);
      const dirX = aimPlayerX - orb.x;
      const dirZ = 6.2 - orb.z;
      const norm = Math.max(0.001, hypot2(dirX, dirZ));

      orb.vx = (dirX / norm) * returnSpeed;
      orb.vz = Math.abs((dirZ / norm) * returnSpeed);
      orb.z = opp.z + interceptRadius + 0.1;
      orb.tier = 'ORB_CHARGED';
      orb.visualTier = 3;
      orb.radius = CONFIG.ORB_RADIUS_TIER3;
      orb.lastHitter = 'OPPONENT';
      orb.wallBounceCount = 0;

      state.accumulationLight.rallyCount += 1;
      state.accumulationLight.rallyHeat = Math.min(8, state.accumulationLight.rallyHeat + 1.5);
      state.propagationLog.push({
        stepB: 'EnergyOrb:ORB_CHARGED(frontal)',
        stepC: 'OpponentNinja:PARRY_RETURN'
      });
      updateLightAccumulation(state);
      state.events.push({ type: 'OPPONENT_PARRY', x: opp.x, z: opp.z });
      return;
    }

    // 分岐2：チャージ大玉の強いノックバック衝撃を受けた場合 → ズザザッと後方へ押し込まれる！
    if (orb.tier === 'ORB_CHARGED' && orb.knockbackImpulse >= CONFIG.PUSH_KO_THRESHOLD) {
      opp.pushOffset += orb.knockbackImpulse * 0.68;
      opp.z = CONFIG.NINJA_HOME_Z - opp.pushOffset;
      opp.state = 'PUSHED_BACK';
      state.events.push({ type: 'OPPONENT_PUSHED', x: opp.x, z: opp.z, pushOffset: opp.pushOffset });

      if (opp.z <= CONFIG.NINJA_GOAL_PUSH_LIMIT || orb.knockbackImpulse >= 2.2) {
        orb.z = -CONFIG.ARENA_HALF_L - 0.05;
        orb.x = clamp(orb.x, -CONFIG.GOAL_HALF_W + 0.25, CONFIG.GOAL_HALF_W - 0.25);
        state.propagationLog.push({
          stepB: 'EnergyOrb:ORB_CHARGED(knockback=' + orb.knockbackImpulse.toFixed(2) + ')',
          stepC: 'OpponentNinja:PUSHED_THROUGH_GOAL'
        });
        resolveOpponentGoal(state);
        return;
      }
    }

    // 分岐3：ジャストパリイ閃光カウンター球が直撃した場合 → 受け止めきれず変わり身ゴール！
    if (orb.tier === 'ORB_COUNTER') {
      orb.z = -CONFIG.ARENA_HALF_L - 0.05;
      orb.x = clamp(orb.x, -CONFIG.GOAL_HALF_W + 0.25, CONFIG.GOAL_HALF_W - 0.25);
      state.propagationLog.push({
        stepB: 'EnergyOrb:ORB_COUNTER',
        stepC: 'OpponentNinja:SUBSTITUTION_BLOWN_AWAY'
      });
      resolveOpponentGoal(state);
      return;
    }

    // 分岐4：通常の打ち返し
    opp.hitCooldown = 0.22;
    const baseSpd = getStageBaseSpeed(state.stageLevel);
    const oppCharged = state.stageLevel >= 2 && opp.chargePrep >= 0.62;
    const retSpeed = oppCharged ? baseSpd * 1.24 : baseSpd * 1.02;

    const targetPlayerX = clamp(-state.paddle.x * 0.45 + (orb.x - opp.x) * 1.2, -3.1, 3.1);
    const dirX = targetPlayerX - orb.x;
    const dirZ = 6.2 - orb.z;
    const norm = Math.max(0.001, hypot2(dirX, dirZ));

    orb.vx = (dirX / norm) * retSpeed;
    orb.vz = Math.abs((dirZ / norm) * retSpeed);
    orb.z = opp.z + interceptRadius + 0.08;
    orb.wallBounceCount = 0;
    orb.lastHitter = 'OPPONENT';

    if (oppCharged) {
      orb.tier = 'ORB_CHARGED';
      orb.visualTier = 2;
      orb.radius = CONFIG.ORB_RADIUS_TIER2;
      orb.knockbackImpulse = 1.25;
      opp.chargePrep = 0;
      state.events.push({ type: 'OPPONENT_CHARGED_SHOT', x: opp.x, z: opp.z });
    } else {
      orb.tier = 'ORB_NORMAL';
      orb.visualTier = state.accumulationLight.rallyCount >= 4 ? 2 : 1;
      orb.radius = orb.visualTier === 2 ? CONFIG.ORB_RADIUS_TIER2 : CONFIG.ORB_RADIUS_TIER1;
      orb.knockbackImpulse = 0.4;
      state.events.push({ type: 'OPPONENT_HIT', x: opp.x, z: opp.z });
    }

    state.accumulationLight.rallyCount += 1;
    state.accumulationLight.rallyHeat = Math.min(8, state.accumulationLight.rallyHeat + 0.5);
    evaluateStageLevel(state);
    updateLightAccumulation(state);
  }

  /**
   * 相手ゴール到達時の決着処理（玉のティアに応じて排他的到達状態・旗の種類・相手構造変化が分岐）
   */
  function resolveOpponentGoal(state) {
    const orb = state.orb;
    const opp = state.opponent;
    const flags = state.accumulationFlags;
    const light = state.accumulationLight;

    orb.active = false;
    state.settleLockSec = 0.35;
    flags.totalGoals += 1;

    let bannerType = 'NORMAL';
    let colorKey = 'INDIGO_SWIRL';

    if (orb.tier === 'ORB_COUNTER') {
      state.roundState = ROUND_STATES.OUTCOME_PARRY_COUNTER_GOAL;
      state.allowedNextAction = NEXT_ACTIONS.FLASH_CHAIN_SERVE;
      state.paddle.serveRingMode = 'GOLD_CHAIN';

      opp.state = 'SUBSTITUTED_LOG';
      opp.substitutionLogVisible = true;
      opp.dizzyStarsVisible = false;

      bannerType = 'PARRY';
      colorKey = 'GOLD_SHURIKEN';
      light.persistentGlow = Math.min(CONFIG.MAX_LANTERNS, light.persistentGlow + 2.0);
    } else if (orb.tier === 'ORB_CHARGED') {
      state.roundState = ROUND_STATES.OUTCOME_CHARGED_PUSH_GOAL;
      state.allowedNextAction = NEXT_ACTIONS.NEXT_RALLY_STRIKE;
      state.paddle.serveRingMode = 'AMBER_STRIKE';

      opp.state = 'PUSHED_KO';
      opp.dizzyStarsVisible = true;
      opp.substitutionLogVisible = false;

      bannerType = 'CHARGE';
      colorKey = 'VERMILION_VORTEX';
      light.persistentGlow = Math.min(CONFIG.MAX_LANTERNS, light.persistentGlow + 1.35);
    } else {
      state.roundState = ROUND_STATES.OUTCOME_NORMAL_TRICK_GOAL;
      state.allowedNextAction = NEXT_ACTIONS.NEXT_RALLY_STRIKE;
      state.paddle.serveRingMode = 'AMBER_STRIKE';

      opp.state = 'DIZZY_DIVE';
      opp.dizzyStarsVisible = true;
      opp.substitutionLogVisible = false;

      bannerType = 'NORMAL';
      colorKey = 'INDIGO_SWIRL';
      light.persistentGlow = Math.min(CONFIG.MAX_LANTERNS, light.persistentGlow + 1.0);
    }

    const slotIndex = flags.rackFlags.length;
    if (slotIndex < CONFIG.BANNER_RACK_CAPACITY) {
      flags.rackFlags.push({
        slotIndex: slotIndex,
        bannerType: bannerType,
        colorKey: colorKey
      });
    }

    if (flags.rackFlags.length >= CONFIG.BANNER_RACK_CAPACITY) {
      flags.cycleCount += 1;
      flags.justCompletedCycle = true;
      state.events.push({ type: 'BANNER_CYCLE_COMPLETE', cycleCount: flags.cycleCount });
    }

    state.propagationLog.push({
      stepC_GoalOutcome: state.roundState,
      bannerAdded: bannerType,
      nextAction: state.allowedNextAction
    });

    evaluateStageLevel(state);
    updateLightAccumulation(state);
    state.events.push({
      type: 'GOAL_SCORED',
      outcomeState: state.roundState,
      bannerType: bannerType,
      totalGoals: flags.totalGoals
    });
  }

  /**
   * 自陣ゴール通過時の目標不成立処理（自動補正なし・減点やゲームオーバーなし）
   */
  function resolveSelfGoalWhiff(state) {
    state.orb.active = false;
    state.roundState = ROUND_STATES.OUTCOME_SELF_GOAL_WHIFF;
    state.allowedNextAction = NEXT_ACTIONS.SERVE_LAUNCH;
    state.settleLockSec = 0.28;

    state.paddle.substitutionLogVisible = true;
    state.paddle.serveRingMode = 'BLUE_SERVE';
    state.paddle.chargeEnergy = 0;
    state.paddle.chargeStage = 0;
    state.paddle.holdDuration = 0;
    state.paddle.tapInterceptPending = false;

    state.accumulationLight.rallyCount = 0;
    state.accumulationLight.rallyHeat = 0;
    updateLightAccumulation(state);

    state.propagationLog.push({
      stepC_FailureOutcome: ROUND_STATES.OUTCOME_SELF_GOAL_WHIFF,
      nextAction: NEXT_ACTIONS.SERVE_LAUNCH
    });

    state.events.push({
      type: 'SELF_GOAL_WHIFF',
      outcomeState: ROUND_STATES.OUTCOME_SELF_GOAL_WHIFF
    });
  }

  /**
   * シミュレーション 1ステップ更新（dt 秒）
   */
  function stepSimulation(state, dt) {
    const clampedDt = clamp(dt, 0.001, 0.05);
    const paddle = state.paddle;
    const orb = state.orb;

    if (state.settleLockSec > 0) {
      state.settleLockSec = Math.max(0, state.settleLockSec - clampedDt);
    }
    if (paddle.parryWaveTimer > 0) {
      paddle.parryWaveTimer = Math.max(0, paddle.parryWaveTimer - clampedDt);
    }
    if (paddle.parryJustFlash > 0) {
      paddle.parryJustFlash = Math.max(0, paddle.parryJustFlash - clampedDt);
    }
    if (paddle.hitCooldown > 0) {
      paddle.hitCooldown = Math.max(0, paddle.hitCooldown - clampedDt);
    }

    if (state.roundState !== ROUND_STATES.RALLY_ACTIVE) {
      state.opponent.animTimer += clampedDt;
      return state;
    }

    if (paddle.pointerDown) {
      paddle.holdDuration += clampedDt;
      if (paddle.holdDuration > CONFIG.TAP_MAX_HOLD_SEC) {
        paddle.tapInterceptPending = false;
      }
      const chargeRate = (state.stageLevel >= 2 ? 1.24 : 1.0) / CONFIG.CHARGE_FULL_SEC;
      const prevStage = paddle.chargeStage;
      paddle.chargeEnergy = clamp(paddle.chargeEnergy + clampedDt * chargeRate, 0, 1);
      paddle.chargeStage = computeChargeStage(paddle.chargeEnergy);
      if (paddle.chargeStage !== prevStage && paddle.chargeStage > 0) {
        state.events.push({
          type: 'CHARGE_STAGE_UP',
          chargeStage: paddle.chargeStage,
          x: paddle.x,
          z: paddle.z
        });
      }
      updateLightAccumulation(state);
    }

    const subSteps = 3;
    const subDt = clampedDt / subSteps;

    for (let s = 0; s < subSteps; s++) {
      if (state.roundState !== ROUND_STATES.RALLY_ACTIVE || !orb.active) break;

      evaluatePaddleDragContact(state);

      orb.x += orb.vx * subDt;
      orb.z += orb.vz * subDt;

      const maxWallX = CONFIG.ARENA_HALF_W - orb.radius;
      if (orb.x > maxWallX) {
        orb.x = maxWallX;
        orb.vx = -Math.abs(orb.vx);
        orb.wallBounceCount += 1;
        state.events.push({ type: 'WALL_BOUNCE', side: 'RIGHT', x: orb.x, z: orb.z, tier: orb.tier });
      } else if (orb.x < -maxWallX) {
        orb.x = -maxWallX;
        orb.vx = Math.abs(orb.vx);
        orb.wallBounceCount += 1;
        state.events.push({ type: 'WALL_BOUNCE', side: 'LEFT', x: orb.x, z: orb.z, tier: orb.tier });
      }

      stepOpponentNinja(state, subDt);
      if (state.roundState !== ROUND_STATES.RALLY_ACTIVE || !orb.active) break;

      const maxEndZ = CONFIG.ARENA_HALF_L - orb.radius;
      if (orb.z <= -maxEndZ) {
        if (Math.abs(orb.x) <= CONFIG.GOAL_HALF_W) {
          if (orb.z <= -CONFIG.ARENA_HALF_L) {
            resolveOpponentGoal(state);
            break;
          }
        } else {
          orb.z = -maxEndZ;
          orb.vz = Math.abs(orb.vz);
          orb.wallBounceCount += 1;
          state.events.push({ type: 'WALL_BOUNCE', side: 'TOP_RAIL', x: orb.x, z: orb.z, tier: orb.tier });
        }
      }

      if (orb.z >= maxEndZ) {
        if (Math.abs(orb.x) <= CONFIG.GOAL_HALF_W) {
          if (orb.z >= CONFIG.ARENA_HALF_L) {
            resolveSelfGoalWhiff(state);
            break;
          }
        } else {
          orb.z = maxEndZ;
          orb.vz = -Math.abs(orb.vz);
          orb.wallBounceCount += 1;
          state.events.push({ type: 'WALL_BOUNCE', side: 'BOTTOM_RAIL', x: orb.x, z: orb.z, tier: orb.tier });
        }
      }
    }

    return state;
  }

  /**
   * 【完了条件4 検証用アサーション関数】
   */
  function verifyInteractiveOutcomes() {
    function makeIncomingScenario() {
      const st = createInitialState();
      st.stageLevel = 2;
      st.orb.active = true;
      st.orb.x = 0.0;
      st.orb.z = 5.55;
      st.orb.vx = 0.0;
      st.orb.vz = 9.2;
      st.opponent.x = 0.0;
      st.opponent.z = CONFIG.NINJA_HOME_Z;
      return st;
    }

    // ケース1：範囲左端（x = -4.05, 空振り領域）へのドラッグ放置 → 目標不成立状態 OUTCOME_SELF_GOAL_WHIFF
    const s1 = makeIncomingScenario();
    applyPointerInput(s1, { type: 'pointerdown', x: -4.05, z: 6.4 });
    applyPointerInput(s1, { type: 'pointermove', x: -4.05, z: 6.4, vx: 0, vz: 0, dt: 0.016 });
    for (let i = 0; i < 40 && s1.roundState === ROUND_STATES.RALLY_ACTIVE; i++) {
      stepSimulation(s1, 0.016);
    }

    // ケース2：範囲中央（x = 0.0）でのフルチャージ蓄積（1.05秒維持）＋前方スワイプ強打 → OUTCOME_CHARGED_PUSH_GOAL
    const s2 = makeIncomingScenario();
    s2.orb.z = -3.8;
    s2.orb.vz = 9.0;
    applyPointerInput(s2, { type: 'pointerdown', x: 0.0, z: 6.3 });
    for (let i = 0; i < 66; i++) {
      stepSimulation(s2, 0.016);
    }
    applyPointerInput(s2, { type: 'pointermove', x: 0.0, z: 6.1, vx: 0.4, vz: -10.5, dt: 0.016 });
    for (let i = 0; i < 90 && s2.roundState === ROUND_STATES.RALLY_ACTIVE; i++) {
      stepSimulation(s2, 0.016);
    }

    // ケース3：引きつけジャスト距離（dist ≈ 0.75 <= 1.38）での短時間タップ（hold = 0.06秒）→ OUTCOME_PARRY_COUNTER_GOAL
    const s3 = makeIncomingScenario();
    applyPointerInput(s3, { type: 'pointerdown', x: 0.0, z: 6.3 });
    stepSimulation(s3, 0.04);
    applyPointerInput(s3, { type: 'pointerup', x: 0.0, z: 6.3, holdDuration: 0.06, dragDistance: 0.0 });
    for (let i = 0; i < 80 && s3.roundState === ROUND_STATES.RALLY_ACTIVE; i++) {
      stepSimulation(s3, 0.016);
    }

    const assertionsPassed =
      s1.roundState === ROUND_STATES.OUTCOME_SELF_GOAL_WHIFF &&
      s1.paddle.substitutionLogVisible === true &&
      s1.allowedNextAction === NEXT_ACTIONS.SERVE_LAUNCH &&
      s2.roundState === ROUND_STATES.OUTCOME_CHARGED_PUSH_GOAL &&
      s2.opponent.dizzyStarsVisible === true &&
      s2.accumulationFlags.rackFlags[0].bannerType === 'CHARGE' &&
      s2.allowedNextAction === NEXT_ACTIONS.NEXT_RALLY_STRIKE &&
      s3.roundState === ROUND_STATES.OUTCOME_PARRY_COUNTER_GOAL &&
      s3.opponent.substitutionLogVisible === true &&
      s3.accumulationFlags.rackFlags[0].bannerType === 'PARRY' &&
      s3.allowedNextAction === NEXT_ACTIONS.FLASH_CHAIN_SERVE;

    if (!assertionsPassed) {
      throw new Error(
        'Mechanism verification failed: ' +
          JSON.stringify({ r1: s1.roundState, r2: s2.roundState, r3: s3.roundState })
      );
    }

    return {
      passed: true,
      cases: [
        {
          input: '{ type: "pointerdown/move", x: -4.05, z: 6.4, holdDuration: 0.0, vx: 0, vz: 0 }',
          condition: 'hypot(paddle.x - orb.x, paddle.z - orb.z) > CONTACT_RADIUS (1.48) && orb.z >= ARENA_HALF_L (7.8)',
          outcomeStateId: s1.roundState,
          structuralChanges: {
            displayElements: 'EnergyOrb非表示、自陣PlayerSubstitutionLog（変わり身丸太）＋青色ServeSummonRing出現、旗追加0',
            logicalStatus: 'orb.active=false, rallyHeat=0, paddle.substitutionLogVisible=true',
            nextExecutableAction: s1.allowedNextAction
          }
        },
        {
          input: '{ type: "pointerdown->hold(1.05s)->move", x: 0.0, z: 6.1, holdDuration: 1.05, vx: 0.4, vz: -10.5 }',
          condition: 'dist <= CONTACT_RADIUS (1.48) && chargeStage >= 2 (energy >= 0.58) && knockbackImpulse >= 2.2 -> orb.z <= -7.8',
          outcomeStateId: s2.roundState,
          structuralChanges: {
            displayElements: '相手忍者が後方転倒＋DizzyStarsGroup（回転星リング）出現、大型朱色チャージ旗(CHARGE)掲揚、石灯籠+1点灯',
            logicalStatus: 'opponent.state="PUSHED_KO", rackFlags[0].bannerType="CHARGE"',
            nextExecutableAction: s2.allowedNextAction
          }
        },
        {
          input: '{ type: "pointerdown->pointerup(tap)", x: 0.0, z: 6.3, holdDuration: 0.06, dragDistance: 0.0 }',
          condition: 'holdDuration <= 0.22 && dragDistance <= 0.52 && dist <= JUST_PARRY_RADIUS (1.38) -> orb.z <= -7.8',
          outcomeStateId: s3.roundState,
          structuralChanges: {
            displayElements: '相手忍者本体が消えOpponentSubstitutionLog（敵陣変わり身丸太＋若葉）へ置換、黄金飾り房手裏剣旗(PARRY)掲揚、石灯籠+2点灯',
            logicalStatus: 'opponent.state="SUBSTITUTED_LOG", rackFlags[0].bannerType="PARRY"',
            nextExecutableAction: s3.allowedNextAction
          }
        }
      ]
    };
  }

  return {
    CONFIG: CONFIG,
    ROUND_STATES: ROUND_STATES,
    NEXT_ACTIONS: NEXT_ACTIONS,
    createInitialState: createInitialState,
    evaluateStageLevel: evaluateStageLevel,
    computeChargeStage: computeChargeStage,
    applyPointerInput: applyPointerInput,
    stepSimulation: stepSimulation,
    executeNextRoundAction: executeNextRoundAction,
    verifyInteractiveOutcomes: verifyInteractiveOutcomes
  };
});
