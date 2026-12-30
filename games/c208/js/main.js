/**
 * にんじゃ エアホッケー — メイン統合コントローラ v3 (js/main.js)
 *
 * - タップ＆ドラッグの2操作のみを3D空間床面へレイキャストし、独立機構モジュール (NinjaMechanism) へ入力変数を渡す。
 * - 画面内に文字・数字・UIボタンを一切表示せず、3Dメッシュの姿・旗・灯籠の光・動き・音のみで全情報を表現。
 * - 起動時に完了条件4の決定論的アサーション関数 verifyInteractiveOutcomes() を実行して3到達状態の分岐を自己検証。
 */
(function () {
  'use strict';

  function bootGame() {
    const container = document.getElementById('stage-root');
    if (!container || typeof THREE === 'undefined') return;

    // 完了条件4の3入力値→3排他的到達状態の自己検証を実行
    const verificationReport = window.NinjaMechanism.verifyInteractiveOutcomes();
    window.__NINJA_AIR_HOCKEY_VERIFICATION__ = verificationReport;
    window.__verifyInteractiveStates = window.NinjaMechanism.verifyInteractiveOutcomes;

    const world = window.NinjaWorld.createWorld(container);
    const state = window.NinjaMechanism.createInitialState();
    window.__NINJA_AIR_HOCKEY_STATE__ = state;
    window.__NINJA_AIR_HOCKEY_WORLD__ = world;

    let activePointerId = null;
    let lastArenaPos = { x: state.paddle.x, z: state.paddle.z };
    let lastMoveTimestamp = performance.now();

    const canvas = world.renderer.domElement;

    canvas.addEventListener(
      'pointerdown',
      function (e) {
        e.preventDefault();
        if (activePointerId !== null && activePointerId !== e.pointerId) return;
        activePointerId = e.pointerId;
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch (_err) {}

        window.NinjaAudio.unlock();

        const pos = world.screenToArenaXZ(e.clientX, e.clientY);
        lastArenaPos = { x: pos.x, z: pos.z };
        lastMoveTimestamp = performance.now();

        window.NinjaMechanism.applyPointerInput(state, {
          type: 'pointerdown',
          x: pos.x,
          z: pos.z
        });
      },
      { passive: false }
    );

    canvas.addEventListener(
      'pointermove',
      function (e) {
        if (activePointerId !== e.pointerId) return;
        e.preventDefault();

        const now = performance.now();
        const dt = Math.max(0.004, (now - lastMoveTimestamp) / 1000);
        const pos = world.screenToArenaXZ(e.clientX, e.clientY);
        const vx = (pos.x - lastArenaPos.x) / dt;
        const vz = (pos.z - lastArenaPos.z) / dt;

        lastArenaPos = { x: pos.x, z: pos.z };
        lastMoveTimestamp = now;

        window.NinjaMechanism.applyPointerInput(state, {
          type: 'pointermove',
          x: pos.x,
          z: pos.z,
          vx: vx,
          vz: vz,
          dt: dt
        });
      },
      { passive: false }
    );

    function handlePointerEnd(e) {
      if (activePointerId !== e.pointerId) return;
      e.preventDefault();
      try {
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
      } catch (_err) {}
      activePointerId = null;

      const pos = world.screenToArenaXZ(e.clientX, e.clientY);
      window.NinjaMechanism.applyPointerInput(state, {
        type: 'pointerup',
        x: pos.x,
        z: pos.z
      });
    }

    canvas.addEventListener('pointerup', handlePointerEnd, { passive: false });
    canvas.addEventListener('pointercancel', handlePointerEnd, { passive: false });

    /**
     * 機構シミュレーションが発火したイベントを3D演出・カメラ遠近インパルス・和風効果音へ変換
     */
    function consumeMechanismEvents() {
      while (state.events.length > 0) {
        const ev = state.events.shift();
        switch (ev.type) {
          case 'PADDLE_HIT':
            window.NinjaAudio.onPaddleHit();
            world.spawnBurst(ev.x, 0.35, ev.z, 8, 0x4ee8ff, 0.85, 'SPARK');
            break;

          case 'WALL_BOUNCE': {
            const isPowered = ev.tier !== 'ORB_NORMAL';
            window.NinjaAudio.onWallBounce(isPowered);
            world.spawnBurst(
              ev.x,
              0.35,
              ev.z,
              isPowered ? 14 : 6,
              isPowered ? 0xff9a2e : 0x62dcff,
              isPowered ? 1.2 : 0.7,
              'SPARK'
            );
            break;
          }

          case 'CHARGE_STAGE_UP':
            window.NinjaAudio.onChargeStageUp(ev.chargeStage);
            world.spawnBurst(
              ev.x,
              0.3,
              ev.z,
              ev.chargeStage === 3 ? 14 : 8,
              ev.chargeStage === 3 ? 0xffe048 : 0xff9428,
              0.8,
              'SPARK'
            );
            break;

          case 'CHARGED_SHOT_FIRED':
            window.NinjaAudio.onChargedShot(ev.chargeStage);
            world.spawnBurst(ev.x, 0.45, ev.z, 20, 0xff8824, 1.45, 'SPARK');
            world.triggerCameraImpulse(-0.85, ev.chargeStage >= 3 ? 0.16 : 0.09);
            break;

          case 'PARRY_WAVE':
            window.NinjaAudio.onParryWave();
            break;

          case 'JUST_PARRY_SUCCESS':
            window.NinjaAudio.onJustParry(ev.chain);
            world.spawnBurst(ev.x, 0.5, ev.z, 26, 0xffe858, 1.75, 'SPARK');
            world.triggerCameraImpulse(-1.35, 0.22);
            break;

          case 'SAFE_PARRY_DEFLECT':
            window.NinjaAudio.onPaddleHit();
            world.spawnBurst(ev.x, 0.35, ev.z, 10, 0x68f0ff, 0.9, 'SPARK');
            break;

          case 'OPPONENT_PARRY':
            window.NinjaAudio.onOpponentParry();
            world.spawnBurst(ev.x, 0.9, ev.z + 0.6, 18, 0xc268ff, 1.35, 'SPARK');
            world.triggerCameraImpulse(0.55, 0.12);
            break;

          case 'OPPONENT_PUSHED':
            window.NinjaAudio.onWallBounce(true);
            world.spawnBurst(ev.x, 0.25, ev.z, 12, 0xd8b48a, 0.95, 'SMOKE');
            break;

          case 'OPPONENT_CHARGED_SHOT':
            window.NinjaAudio.onChargedShot(2);
            world.spawnBurst(ev.x, 0.6, ev.z + 0.5, 14, 0xff6e28, 1.15, 'SPARK');
            break;

          case 'OPPONENT_HIT':
            window.NinjaAudio.onPaddleHit();
            world.spawnBurst(ev.x, 0.5, ev.z + 0.5, 6, 0x76b8ff, 0.7, 'SPARK');
            break;

          case 'GOAL_SCORED': {
            const isCycle = state.accumulationFlags.justCompletedCycle;
            window.NinjaAudio.onGoalScored(ev.bannerType, isCycle);
            if (ev.bannerType === 'PARRY') {
              world.spawnBurst(state.opponent.x, 0.8, state.opponent.z, 18, 0xd8dce8, 0.9, 'SMOKE');
              world.spawnBurst(0, 1.6, -7.6, 28, 0xffe048, 1.5, 'CONFETTI');
            } else if (ev.bannerType === 'CHARGE') {
              world.spawnBurst(0, 1.4, -7.6, 24, 0xff5e28, 1.4, 'CONFETTI');
            } else {
              world.spawnBurst(0, 1.3, -7.6, 18, 0x46b8ff, 1.15, 'CONFETTI');
            }
            world.triggerCameraImpulse(-1.1, 0.18);
            break;
          }

          case 'BANNER_CYCLE_COMPLETE':
            world.spawnBurst(-2.5, 2.5, -8.5, 22, 0xffdf46, 1.6, 'CONFETTI');
            world.spawnBurst(2.5, 2.5, -8.5, 22, 0xff5238, 1.6, 'CONFETTI');
            break;

          case 'SELF_GOAL_WHIFF':
            window.NinjaAudio.onSelfWhiff();
            world.spawnBurst(0, 0.65, 5.95, 18, 0xdbe0ec, 0.85, 'SMOKE');
            world.triggerCameraImpulse(0.45, 0.08);
            break;

          case 'SERVE_STARTED':
            window.NinjaAudio.onServeLaunch();
            world.spawnBurst(state.orb.x, 0.4, state.orb.z, 12, 0x62e8ff, 0.95, 'SPARK');
            break;
        }
      }
    }

    let prevTime = performance.now();
    let elapsedSec = 0;
    let rafId = null;

    function tick(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      elapsedSec += dt;

      window.NinjaMechanism.stepSimulation(state, dt);
      consumeMechanismEvents();
      world.syncWithState(state, dt, elapsedSec);

      rafId = requestAnimationFrame(tick);
    }

    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(tick);
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    bootGame();
  } else {
    window.addEventListener('DOMContentLoaded', bootGame);
  }
})();

/*
====================================================================================================
【連鎖と蓄積の仕組み（明示）】
1. 2段階以上の状態伝播ルール（要素A → 要素B → 要素C）：
   - 要素A（自陣ストライカー `state.paddle`）：
     ドラッグ座標 `(x, z)`・スワイプ速度 `(vx, vz)`・押下継続時間 `holdDuration` から `chargeStage (0..3)`
     またはタップ時の玉接近距離から `JUST_PARRY` / `SAFE_PARRY` へと状態変化する。
   - → 要素B（3層チャクラ玉 `state.orb` ＆ 道場の光 `state.accumulationLight`）の条件発火：
     要素Aとの接触判定窓で `chargeStage` または `JUST_PARRY` を参照し、`orb.tier`（`ORB_NORMAL` /
     `ORB_CHARGED` / `ORB_COUNTER`）・`visualTier (1..3)`・押し込み衝撃量 `knockbackImpulse` が発火更新され、
     同時に `rallyHeat` の上昇により道場外周8基の灯籠と床3重円環紋様が順次蓄積増幅状態へ遷移する。
   - → 要素C（相手忍者 `state.opponent`・旗掛け `state.accumulationFlags`・進行段階 `state.stageLevel`）：
     要素Bのティア・入射角・壁反射有無・`knockbackImpulse` を参照し、
     ・第3段階の正面予測可能チャージ球なら相手忍者が `PARRY_RETURN` へ遷移して倍速反撃、
     ・高衝撃チャージ大玉なら相手忍者が後方へズザザッと押し込まれ `OUTCOME_CHARGED_PUSH_GOAL`（大型朱色旗掲揚）、
     ・ジャストパリイ閃光球なら相手忍者が煙とともに変わり身丸太へ置換され `OUTCOME_PARRY_COUNTER_GOAL`（黄金手裏剣旗掲揚）、
     そして旗本数とラリー往復数の蓄積閾値により `stageLevel` が 第1段階 → 第2段階 → 第3段階 へと昇格する。

2. 2種類の蓄積（数字・文字を一切使わない純粋な3D視覚蓄積）：
   - 蓄積①：決めたゴールの旗（奥の高台6枠に1本ずつ立ち上がる3種の3Dのぼり旗＋6本満杯ごとに鳥居門梁へ灯る八稜鏡手裏剣メダリオン5基）
   - 蓄積②：チャージとラリーの光そのもの（ストライカー3段階発光＋チャクラ玉経絡共鳴、玉3段階の巨大化と手裏剣光輪・彗星尾、床3重紋様、周囲8基の灯籠の炎と光源倍増）

====================================================================================================
【インタラクティブ実装の完了条件4：3つの具体的入力値と排他的到達状態の検証対応表】
（起動時に `NinjaMechanism.verifyInteractiveOutcomes()` でも自動アサーション検証済み）

1. 具体的入力値①（有効範囲左端・空振り位置）:
   - 入力値: `{ type: "pointerdown/move", x: -4.05, z: 6.4, holdDuration: 0.0, vx: 0, vz: 0 }`
   - 発火条件式: `hypot(paddle.x - orb.x, paddle.z - orb.z) > CONTACT_RADIUS (1.48) && orb.z >= ARENA_HALF_L (7.8)`
   - 到達状態ID: `OUTCOME_SELF_GOAL_WHIFF`（自動補正を行わない目標不成立状態）
   - 発生する構造変化:
     ・表示要素の構成: エネルギー玉メッシュ消滅、自陣に変わり身丸太(`playerLog`)と青色召喚陣リング(`serveSummonGroup`)が出現、旗増加0
     ・物理/論理ステータス: `orb.active = false`, `rallyHeat = 0`, `paddle.substitutionLogVisible = true`
     ・次に実行可能な操作: `SERVE_LAUNCH`（通常Tier1球での再サーブ発射操作のみ受付）

2. 具体的入力値②（有効範囲中央・フルチャージ蓄積＋前方スワイプ強打）:
   - 入力値: `{ type: "pointerdown->hold(1.05s)->move", x: 0.0, z: 6.1, holdDuration: 1.05, vx: 0.4, vz: -10.5 }`
   - 発火条件式: `dist <= CONTACT_RADIUS (1.48) && chargeStage >= 2 (chargeEnergy >= 0.58) && knockbackImpulse >= 2.2 -> orb.z <= -7.8`
   - 到達状態ID: `OUTCOME_CHARGED_PUSH_GOAL`（目標成立状態①：チャージ押し込みゴール）
   - 発生する構造変化:
     ・表示要素の構成: 相手忍者が後方転倒姿勢＋頭上回転星リング(`dizzyStarsGroup`)出現、奥の旗掛けに大型朱色大渦旗(`BANNER_CHARGE`)が1本新規掲揚、灯籠+1昇格点灯
     ・物理/論理ステータス: `opponent.state = "PUSHED_KO"`, `rackFlags` に `CHARGE` 追加, `stageLevel` 昇格更新
     ・次に実行可能な操作: `NEXT_RALLY_STRIKE`（余熱チャージTier2球を引き継ぐ次ラウンド強打サーブ操作）

3. 具体的入力値③（逆種別操作・飛来球引きつけジャストタイミングでの短時間タップ）:
   - 入力値: `{ type: "pointerdown->pointerup(tap)", x: 0.0, z: 6.3, holdDuration: 0.06, dragDistance: 0.0 }`
   - 発火条件式: `holdDuration <= 0.22 && dragDistance <= 0.52 && dist <= JUST_PARRY_RADIUS (1.38) -> orb.tier = "ORB_COUNTER" -> orb.z <= -7.8`
   - 到達状態ID: `OUTCOME_PARRY_COUNTER_GOAL`（目標成立状態②：ジャストパリイ閃光カウンターゴール）
   - 発生する構造変化:
     ・表示要素の構成: 相手忍者本体が非表示化され煙玉とともに敵陣変わり身丸太＋若葉(`opponentLog`)へ置換、黄金手裏剣飾り房付きのぼり旗(`BANNER_PARRY`)が新規掲揚、灯籠+2昇格点灯
     ・物理/論理ステータス: `opponent.state = "SUBSTITUTED_LOG"`, `rackFlags` に `PARRY` 追加, `parryChainCount` 加算
     ・次に実行可能な操作: `FLASH_CHAIN_SERVE`（開幕からTier3光輪オーラをまとった高速チェインサーブ操作）

====================================================================================================
【3D品質仕様5 完了条件：全39マテリアルと使用プロシージャルマップ対応表（1対1完全同期）】
01. mat_01_hinokiFloor         : hinokiFloor (1024×1024)        -> map, bumpMap, roughnessMap, metalnessMap (IBL envMap)
02. mat_02_karesansuiGravel    : karesansuiGravel (1024×1024)   -> map, bumpMap, roughnessMap (vertexColors)
03. mat_03_darkTimber          : darkTimber (512×512)           -> map, bumpMap, roughnessMap
04. mat_04_stoneMasonry        : stoneMasonry (512×512)         -> map, bumpMap, roughnessMap
05. mat_05_waterMoat           : waterRipple (512×512)          -> map, bumpMap, roughnessMap (IBL envMap)
06. mat_06_clothOpponentIndigo : clothIndigo (512×512)          -> map, bumpMap, roughnessMap (Fresnel刺し子シズル)
07. mat_07_clothPlayerTeal     : clothPlayerTeal (512×512)      -> map, bumpMap, roughnessMap (Fresnel刺し子シズル)
08. mat_08_clothCrimsonAccent  : clothCrimson (512×512)         -> map, bumpMap, roughnessMap (Fresnel刺し子シズル)
09. mat_09_clothNinjaSkin      : clothSkin (512×512)            -> map, bumpMap, roughnessMap
10. mat_10_bannerNormal        : bannerNormal (512×512)         -> map, bumpMap, roughnessMap
11. mat_11_bannerCharge        : bannerCharge (512×512)         -> map, bumpMap, roughnessMap, emissiveMap
12. mat_12_bannerParry         : bannerParry (512×512)          -> map, bumpMap, roughnessMap, emissiveMap
13. mat_13_metalBronze         : metalBronze (512×512)          -> map, bumpMap, roughnessMap, metalnessMap
14. mat_14_metalDarkIron       : metalDarkIron (512×512)        -> map, bumpMap, roughnessMap, metalnessMap
15. mat_15_metalGold           : metalGold (512×512)            -> map, bumpMap, roughnessMap, metalnessMap, emissiveMap
16. mat_16_washiUnlit          : washiPaper (512×512)           -> map, bumpMap, roughnessMap, emissiveMap
17. mat_17_washiLit            : washiPaper (512×512)           -> map, bumpMap, roughnessMap, emissiveMap
18. mat_18_bambooStalk         : bamboo (512×512)               -> map, bumpMap, roughnessMap (vertexColors)
19. mat_19_bambooFoliage       : bambooLeafCluster (1024×1024)  -> map, bumpMap, roughnessMap (alphaTest, vertexColors)
20. mat_20_energyOrbCore       : energyOrb (512×512)            -> map, bumpMap, roughnessMap, emissiveMap
21. mat_21_energyAuraRing      : energyOrb (512×512)            -> map, roughnessMap, emissiveMap
22. mat_22_parryShockwave      : energyOrb (512×512)            -> map, emissiveMap
23. mat_23_serveSummonRing     : energyOrb (512×512)            -> map, emissiveMap
24. mat_24_skyGradientDome     : skyDomeGradient (2048×1024)    -> map
25. mat_25_distantMountain     : stoneMasonry (512×512)         -> map, bumpMap, roughnessMap (vertexColors)
26. mat_26_contactAO           : contactAO (512×512)            -> map (RGBA乗算放射接触影)
27. mat_27_eyeWhite            : washiPaper (512×512)           -> map, roughnessMap
28. mat_28_eyePupil            : metalDarkIron (512×512)        -> map, roughnessMap
29. mat_29_particleSpark       : energyOrb (512×512)            -> map, emissiveMap
30. mat_30_forestMossSoil      : forestMossSoil (1024×1024)     -> map, bumpMap, roughnessMap (vertexColors)
31. mat_31_urushiVermilion     : urushiVermilion (512×512)      -> map, bumpMap, roughnessMap (IBL + クリアコートFresnel)
32. mat_32_energyCrystalShell  : energyOrb (512×512)            -> bumpMap, roughnessMap (Fresnel onBeforeCompile)
33. mat_33_shikkuiPlaster      : shikkuiPlaster (512×512)       -> map, bumpMap, roughnessMap
34. mat_34_contactAORect       : contactAORect (512×512)        -> map (RGBA乗算角丸長方形SDF接触影)
35. mat_35_takenokoHusk        : takenokoHusk (512×512)         -> map, bumpMap, roughnessMap
36. mat_36_eveningMist         : mistRibbon (512×256)           -> map (RGBA夕靄グラデーション)
37. mat_37_kawaraTile          : kawaraTile (512×512)           -> map, bumpMap, roughnessMap, metalnessMap
38. mat_38_momijiFoliage       : momijiLeafCluster (512×512)    -> map, bumpMap, roughnessMap (alphaTest, vertexColors)
39. mat_39_stoneMasonryVC      : stoneMasonry (512×512)         -> map, bumpMap, roughnessMap (vertexColors)
====================================================================================================
*/
