/**
 * js/stateEngine.js
 * 「ハムスター ジェット」物理・連鎖・蓄積・排他的状態遷移エンジン
 *
 * ■ 核の指示文に忠実な仕様・数値：
 * - 左右 2 本のジェット（左ジェット・右ジェット）＋背中中央の伸縮燃料タンク（1基）
 * - 3 段階の高度進行：
 *   1) 第1段階：地面のすぐ上 (altitude: 0 .. 38)
 *   2) 第2段階：雲の中       (altitude: 38 .. 88)
 *   3) 第3段階：星の近く     (altitude: 88 .. 130+)
 * - 溜まるもの 2 種類（文字・数字ゼロの純粋視覚表現）：
 *   1) 拾った燃料：背中の燃料タンクの大きさスケール (tankVisualScale: 0.50 .. 1.38) と内部液面高 (fuelLevel)
 *   2) 通り過ぎた雲の層そのもの：雲の層を 1 つ突き抜けるごとに 1 層ずつ足元および雲スタックへ実際に積層 (stackedCloudCount)
 *
 * ■ 連鎖と蓄積の仕組み（2段階以上の状態伝播ルール）：
 *   [伝播系統1：上昇・過給・雲積層連鎖]
 *   (要素A) ユーザーのタップ／ドラッグ入力座標 normX により左右ジェット推力と機体位置・姿勢が変化
 *    → (要素B) 燃料カプセルが吸着圏内 (dist <= magnetRadius) で MAGNETIZED → COLLECTED へ発火し、
 *              燃料タンク要素が膨張するとともに連鎖過給ブースト (boostTimer > 0, chainCount++) が発火
 *    → (要素C) 上昇中の機体が未突破の雲レイヤー要素 (status === 'INTACT') を突破すると、
 *              雲レイヤーが 'PIERCED' へ遷移して上昇気流ボーナスを与え、足元の積層雲クッション要素に
 *              新たな3D雲段が 'STACKED_CUSHION' として 1 段追加され安全受け止め高度 (safetyCushionY) が上昇する。
 *
 *   [伝播系統2：過負荷破綻・積層クッション衝撃吸収連鎖]
 *   (要素A) 片側偏り入力 (|normX - 0.5| 大) の継続により左右推力差 |thrustDiff| が過大となり傾斜角 |tiltAngle| が増大
 *    → (要素B) |tiltAngle| >= TILT_SPINOUT_RAD (1.35 rad) で自動補正なしの過負荷破綻 STATE_SPINOUT_TUMBLE が発火し、
 *              ジェット推進ロック (jetsLocked = true)・目回し星リング出現・回転落下へ遷移
 *    → (要素C) 落下する機体が最上位の積層雲クッション段（または地上草クッション）に接触すると、
 *              該当クッション要素が 'BOUNCE_COMPRESS' へ状態遷移して衝撃を吸収・反発し、'TUMBLED_REST' へ着地停止する。
 *
 * ■ 入力値の違いのみで分岐する排他的な到達状態（3種類以上：目標成立1＋自動補正なし目標不成立2）：
 *   1. STATE_STARLIGHT_CROWN     (目標成立状態：星の頂・一番星クラウン到達)
 *   2. STATE_SPINOUT_TUMBLE      (目標不成立状態A：片押し過負荷による回転落下破綻・自動補正なし)
 *   3. STATE_FUEL_DEPLETED_GLIDE (目標不成立状態B：燃料枯渇による失速・緊急ハンカチ傘降下破綻・自動補正なし)
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  const STATES = {
    GROUND_READY: 'STATE_GROUND_READY',
    ACTIVE_FLIGHT: 'STATE_ACTIVE_FLIGHT',
    STARLIGHT_CROWN: 'STATE_STARLIGHT_CROWN',
    SPINOUT_TUMBLE: 'STATE_SPINOUT_TUMBLE',
    FUEL_DEPLETED_GLIDE: 'STATE_FUEL_DEPLETED_GLIDE'
  };

  const STAGES = {
    GROUND_NEAR: 1, // 第1段階：地面のすぐ上 (0 .. 38)
    IN_CLOUDS: 2,   // 第2段階：雲の中       (38 .. 88)
    NEAR_STARS: 3   // 第3段階：星の近く     (88 .. 130+)
  };

  const CONSTANTS = {
    STAGE_2_ALTITUDE: 38.0,
    STAGE_3_ALTITUDE: 88.0,
    SUMMIT_ALTITUDE: 130.0,
    PLAYFIELD_HALF_WIDTH: 26.0,

    INITIAL_FUEL: 0.66,
    MAX_FUEL_CAPACITY: 1.35,
    FUEL_BURN_RATE: 0.142,
    FUEL_PICKUP_AMOUNT: 0.28,
    MAGNET_RADIUS: 4.85,
    COLLECT_RADIUS: 1.85,

    MIN_TAP_PULSE_SEC: 0.24,
    TILT_WARNING_RAD: 0.85,
    TILT_SPINOUT_RAD: 1.35,

    THRUST_ACCEL: 17.2,
    GRAVITY_STAGE1: 9.2,
    GRAVITY_STAGE2: 8.6,
    GRAVITY_STAGE3: 7.2,
    TORQUE_STRENGTH: 4.05,
    RESTORE_STIFFNESS: 2.25,
    ANGULAR_DAMPING: 2.55
  };

  function createInitialCloudLayers() {
    const altitudes = [18, 30, 42, 54, 66, 78, 94, 110];
    return altitudes.map(function (alt, idx) {
      return {
        id: 'cloud_layer_' + (idx + 1),
        index: idx,
        altitude: alt,
        centerX: Math.sin(idx * 1.35) * 3.2,
        status: 'INTACT',
        openProgress: 0.0,
        stackedY: 2.2 + idx * 2.1,
        cushionState: 'HIDDEN',
        bounceCompression: 0.0
      };
    });
  }

  function createInitialFuelCapsules() {
    const layout = [
      // 第1段階（地面のすぐ上）
      { x: 0.0,  y: 11.0, z: 0.0, big: false },
      { x: -5.8, y: 17.5, z: 0.6, big: true },
      { x: 1.2,  y: 24.0, z: -0.4, big: false },
      { x: 6.2,  y: 31.0, z: 0.5, big: true },
      { x: -0.8, y: 36.0, z: 0.0, big: false },
      // 第2段階（雲の中）
      { x: 0.6,  y: 45.0, z: 0.3, big: false },
      { x: -7.2, y: 51.5, z: -0.5, big: true },
      { x: -0.5, y: 58.5, z: 0.2, big: false },
      { x: 6.8,  y: 65.0, z: 0.5, big: true },
      { x: 0.4,  y: 72.0, z: -0.3, big: false },
      { x: -6.2, y: 79.5, z: 0.4, big: true },
      { x: 0.0,  y: 85.5, z: 0.0, big: false },
      // 第3段階（星の近く）
      { x: 0.8,  y: 94.0, z: 0.2, big: false },
      { x: 6.2,  y: 101.5, z: -0.4, big: true },
      { x: -0.6, y: 108.5, z: 0.0, big: false },
      { x: -5.8, y: 115.5, z: 0.5, big: true },
      { x: 0.0,  y: 122.0, z: 0.0, big: true }
    ];

    return layout.map(function (item, idx) {
      return {
        id: 'fuel_' + (idx + 1),
        baseX: item.x,
        baseY: item.y,
        baseZ: item.z,
        x: item.x,
        y: item.y,
        z: item.z,
        isBig: item.big,
        amount: item.big ? CONSTANTS.FUEL_PICKUP_AMOUNT * 1.32 : CONSTANTS.FUEL_PICKUP_AMOUNT,
        status: 'FLOATING',
        bobPhase: idx * 0.85,
        scale: 1.0
      };
    });
  }

  function computeTankVisualScale(fuelLevel) {
    const clamped = Math.max(0.0, Math.min(CONSTANTS.MAX_FUEL_CAPACITY, fuelLevel));
    return 0.50 + (clamped / CONSTANTS.MAX_FUEL_CAPACITY) * 0.88;
  }

  function computeStageFromAltitude(altitude) {
    if (altitude >= CONSTANTS.STAGE_3_ALTITUDE) return STAGES.NEAR_STARS;
    if (altitude >= CONSTANTS.STAGE_2_ALTITUDE) return STAGES.IN_CLOUDS;
    return STAGES.GROUND_NEAR;
  }

  class GameStateEngine {
    constructor() {
      this.reset();
    }

    reset() {
      this.stateId = STATES.GROUND_READY;
      this.stage = STAGES.GROUND_NEAR;
      this.time = 0.0;

      this.x = 0.0;
      this.y = 0.95;
      this.z = 0.0;
      this.vx = 0.0;
      this.vy = 0.0;
      this.vz = 0.0;
      this.tiltAngle = 0.0;
      this.angularVel = 0.0;
      this.yawAngle = 0.0;

      this.pointerActive = false;
      this.normX = 0.5;
      this.normY = 0.5;
      this.multiTouchDual = false;
      this.leftTapPulseTimer = 0.0;
      this.rightTapPulseTimer = 0.0;

      this.leftThrust = 0.0;
      this.rightThrust = 0.0;

      this.fuelLevel = CONSTANTS.INITIAL_FUEL;
      this.tankVisualScale = computeTankVisualScale(this.fuelLevel);
      this.tankPulsePop = 0.0;

      this.cloudLayers = createInitialCloudLayers();
      this.stackedCloudCount = 0;
      this.safetyCushionY = 0.95;

      this.fuelCapsules = createInitialFuelCapsules();
      this.collectedFuelCount = 0;
      this.chainCount = 0;
      this.chainDecayTimer = 0.0;
      this.boostTimer = 0.0;

      this.jetsLocked = false;
      this.canGenerateThrust = true;
      this.dizzyStarsVisible = false;
      this.crownEquipped = false;
      this.parachuteDeployed = false;
      this.cheekPuffFactor = 0.0;
      this.settledOnSurface = true;
      this.celebrationHopVel = 0.0;
      this.nextAllowedActions = ['TAP_LEFT_JET', 'TAP_RIGHT_JET', 'DRAG_BALANCE'];

      this.events = [];
    }

    applyPointerDown(normX, normY, isDualTouch) {
      const nx = Math.max(0.0, Math.min(1.0, normX));
      const ny = Math.max(0.0, Math.min(1.0, typeof normY === 'number' ? normY : 0.5));

      if (this.stateId === STATES.STARLIGHT_CROWN) {
        if (this.settledOnSurface) {
          this.celebrationHopVel = 4.6;
          this.settledOnSurface = false;
          this.events.push({ type: 'CELEBRATION_HOP' });
        }
        return;
      }

      if (this.stateId === STATES.SPINOUT_TUMBLE || this.stateId === STATES.FUEL_DEPLETED_GLIDE) {
        this.events.push({ type: 'LOCKED_TAP_FEEDBACK', fuelEmpty: this.fuelLevel <= 0.001 });
        return;
      }

      this.pointerActive = true;
      this.normX = nx;
      this.normY = ny;
      this.multiTouchDual = !!isDualTouch;

      if (this.stateId === STATES.GROUND_READY) {
        this.stateId = STATES.ACTIVE_FLIGHT;
        this.settledOnSurface = false;
        this.vy = Math.max(this.vy, 3.8);
      }

      if (this.multiTouchDual || (nx >= 0.38 && nx <= 0.62)) {
        this.leftTapPulseTimer = CONSTANTS.MIN_TAP_PULSE_SEC;
        this.rightTapPulseTimer = CONSTANTS.MIN_TAP_PULSE_SEC;
        this.angularVel *= 0.45;
        this.events.push({ type: 'JET_PUFF', side: 0, fuelEmpty: this.fuelLevel <= 0.001 });
      } else if (nx < 0.38) {
        this.leftTapPulseTimer = CONSTANTS.MIN_TAP_PULSE_SEC;
        if (this.tiltAngle < -0.10) {
          this.angularVel = Math.max(0.0, this.angularVel * 0.25 + 0.85);
        }
        this.events.push({ type: 'JET_PUFF', side: -1, fuelEmpty: this.fuelLevel <= 0.001 });
      } else {
        this.rightTapPulseTimer = CONSTANTS.MIN_TAP_PULSE_SEC;
        if (this.tiltAngle > 0.10) {
          this.angularVel = Math.min(0.0, this.angularVel * 0.25 - 0.85);
        }
        this.events.push({ type: 'JET_PUFF', side: 1, fuelEmpty: this.fuelLevel <= 0.001 });
      }
    }

    applyPointerMove(normX, normY, isDualTouch) {
      if (!this.pointerActive) return;
      if (this.stateId !== STATES.ACTIVE_FLIGHT) return;
      this.normX = Math.max(0.0, Math.min(1.0, normX));
      this.normY = Math.max(0.0, Math.min(1.0, typeof normY === 'number' ? normY : 0.5));
      this.multiTouchDual = !!isDualTouch;
    }

    applyPointerUp(stillTouching, normX, normY, isDualTouch) {
      if (stillTouching) {
        this.pointerActive = true;
        this.normX = Math.max(0.0, Math.min(1.0, normX));
        this.normY = Math.max(0.0, Math.min(1.0, typeof normY === 'number' ? normY : 0.5));
        this.multiTouchDual = !!isDualTouch;
      } else {
        this.pointerActive = false;
        this.multiTouchDual = false;
      }
    }

    _evaluateThrustFromInput() {
      if (this.jetsLocked || !this.canGenerateThrust || this.fuelLevel <= 0.0) {
        return { left: 0.0, right: 0.0 };
      }

      let left = 0.0;
      let right = 0.0;

      if (this.pointerActive) {
        if (this.multiTouchDual) {
          left = 0.94;
          right = 0.94;
        } else {
          const nx = this.normX;
          if (nx >= 0.38 && nx <= 0.62) {
            const offset = (nx - 0.50) / 0.12;
            left = 0.91 - Math.max(0, offset) * 0.06;
            right = 0.91 + Math.min(0, offset) * 0.06;
          } else if (nx < 0.38) {
            const t = nx / 0.38;
            left = 0.98 - t * 0.07;
            right = 0.05 + Math.pow(t, 1.35) * 0.80;
          } else {
            const t = (1.0 - nx) / 0.38;
            right = 0.98 - t * 0.07;
            left = 0.05 + Math.pow(t, 1.35) * 0.80;
          }
        }
      }

      if (this.leftTapPulseTimer > 0.0) {
        left = Math.max(left, 0.78);
      }
      if (this.rightTapPulseTimer > 0.0) {
        right = Math.max(right, 0.78);
      }

      return { left: left, right: right };
    }

    consumeEvents() {
      const out = this.events.slice();
      this.events.length = 0;
      return out;
    }

    step(dtRaw) {
      const dt = Math.min(0.05, Math.max(0.0005, dtRaw));
      this.time += dt;

      if (this.leftTapPulseTimer > 0) this.leftTapPulseTimer = Math.max(0, this.leftTapPulseTimer - dt);
      if (this.rightTapPulseTimer > 0) this.rightTapPulseTimer = Math.max(0, this.rightTapPulseTimer - dt);
      if (this.tankPulsePop > 0) this.tankPulsePop = Math.max(0, this.tankPulsePop - dt * 3.2);

      for (let i = 0; i < this.cloudLayers.length; i++) {
        const cl = this.cloudLayers[i];
        if (cl.status === 'PIERCED' && cl.openProgress < 1.0) {
          cl.openProgress = Math.min(1.0, cl.openProgress + dt * 2.4);
        }
        if (cl.cushionState === 'BOUNCE_COMPRESS') {
          cl.bounceCompression = Math.max(0.0, cl.bounceCompression - dt * 3.4);
          if (cl.bounceCompression <= 0.001) {
            cl.cushionState = 'STACKED_CUSHION';
          }
        }
      }

      if (this.stateId === STATES.GROUND_READY) {
        this.leftThrust = 0.0;
        this.rightThrust = 0.0;
        this.y = 0.95;
        return this.stateId;
      }

      if (this.stateId === STATES.STARLIGHT_CROWN) {
        this.leftThrust = 0.0;
        this.rightThrust = 0.0;
        this.tiltAngle *= Math.max(0, 1.0 - dt * 6.0);
        this.x += (0.0 - this.x) * Math.min(1.0, dt * 3.5);
        this.z += (0.0 - this.z) * Math.min(1.0, dt * 3.5);
        if (!this.settledOnSurface) {
          this.celebrationHopVel -= 11.5 * dt;
          this.y += this.celebrationHopVel * dt;
          if (this.y <= CONSTANTS.SUMMIT_ALTITUDE + 0.85) {
            this.y = CONSTANTS.SUMMIT_ALTITUDE + 0.85;
            this.celebrationHopVel = 0.0;
            this.settledOnSurface = true;
          }
        }
        return this.stateId;
      }

      if (this.stateId === STATES.SPINOUT_TUMBLE) {
        this.leftThrust = 0.0;
        this.rightThrust = 0.0;
        if (!this.settledOnSurface) {
          this.vy -= 12.8 * dt;
          this.vy = Math.max(-18.5, this.vy);
          this.vx *= Math.max(0, 1.0 - dt * 0.9);
          this.x += this.vx * dt;
          this.y += this.vy * dt;
          this.tiltAngle += this.angularVel * dt;

          const catchFloorY = this.stackedCloudCount > 0 ? this.safetyCushionY : 0.95;
          if (this.y <= catchFloorY) {
            this.y = catchFloorY;
            if (this.stackedCloudCount > 0) {
              const topIdx = this.stackedCloudCount - 1;
              this.cloudLayers[topIdx].cushionState = 'BOUNCE_COMPRESS';
              this.cloudLayers[topIdx].bounceCompression = 1.0;
            }
            if (Math.abs(this.vy) > 3.6) {
              this.vy = Math.abs(this.vy) * 0.42;
              this.angularVel *= 0.55;
              this.events.push({ type: 'CUSHION_BOUNCE', onCloud: this.stackedCloudCount > 0 });
            } else {
              this.vy = 0.0;
              this.vx = 0.0;
              this.angularVel = 0.0;
              this.settledOnSurface = true;
              this.events.push({ type: 'TUMBLE_SETTLED' });
            }
          }
        }
        this.stage = computeStageFromAltitude(this.y);
        return this.stateId;
      }

      if (this.stateId === STATES.FUEL_DEPLETED_GLIDE) {
        this.leftThrust = 0.0;
        this.rightThrust = 0.0;
        if (!this.settledOnSurface) {
          this.vy -= 5.8 * dt;
          this.vy = Math.max(-4.4, this.vy);
          this.vx *= Math.max(0, 1.0 - dt * 1.8);
          this.tiltAngle += (Math.sin(this.time * 3.2) * 0.16 - this.tiltAngle) * Math.min(1.0, dt * 4.0);
          this.x += this.vx * dt;
          this.y += this.vy * dt;

          const catchFloorY = this.stackedCloudCount > 0 ? this.safetyCushionY : 0.95;
          if (this.y <= catchFloorY) {
            this.y = catchFloorY;
            this.vy = 0.0;
            this.vx = 0.0;
            this.settledOnSurface = true;
            if (this.stackedCloudCount > 0) {
              const topIdx = this.stackedCloudCount - 1;
              this.cloudLayers[topIdx].cushionState = 'BOUNCE_COMPRESS';
              this.cloudLayers[topIdx].bounceCompression = 0.65;
            }
            this.events.push({ type: 'FUEL_EMPTY_LANDED' });
          }
        }
        this.stage = computeStageFromAltitude(this.y);
        return this.stateId;
      }

      const thrustPair = this._evaluateThrustFromInput();
      this.leftThrust = thrustPair.left;
      this.rightThrust = thrustPair.right;

      const totalThrust = this.leftThrust + this.rightThrust;
      const thrustDiff = this.leftThrust - this.rightThrust;

      if (totalThrust > 0.001) {
        const burn = totalThrust * 0.5 * CONSTANTS.FUEL_BURN_RATE * dt;
        this.fuelLevel = Math.max(0.0, this.fuelLevel - burn);
        this.tankVisualScale = computeTankVisualScale(this.fuelLevel);
      }

      if (this.boostTimer > 0.0) {
        this.boostTimer = Math.max(0.0, this.boostTimer - dt);
      }
      if (this.chainDecayTimer > 0.0) {
        this.chainDecayTimer = Math.max(0.0, this.chainDecayTimer - dt);
        if (this.chainDecayTimer <= 0.0) {
          this.chainCount = 0;
        }
      }

      const angularAcc =
        thrustDiff * CONSTANTS.TORQUE_STRENGTH -
        this.tiltAngle * CONSTANTS.RESTORE_STIFFNESS -
        this.angularVel * CONSTANTS.ANGULAR_DAMPING;

      this.angularVel += angularAcc * dt;
      this.tiltAngle += this.angularVel * dt;
      this.yawAngle = Math.max(-0.48, Math.min(0.48, this.tiltAngle * 0.42));

      const absTilt = Math.abs(this.tiltAngle);
      this.cheekPuffFactor = absTilt > CONSTANTS.TILT_WARNING_RAD
        ? Math.min(1.0, (absTilt - CONSTANTS.TILT_WARNING_RAD) / (CONSTANTS.TILT_SPINOUT_RAD - CONSTANTS.TILT_WARNING_RAD))
        : 0.0;

      this.stage = computeStageFromAltitude(this.y);
      const gravity =
        this.stage === STAGES.NEAR_STARS ? CONSTANTS.GRAVITY_STAGE3 :
        this.stage === STAGES.IN_CLOUDS ? CONSTANTS.GRAVITY_STAGE2 :
        CONSTANTS.GRAVITY_STAGE1;

      const boostMul = this.boostTimer > 0.0 ? 1.28 : 1.0;
      const netThrust = (totalThrust * 0.5) * CONSTANTS.THRUST_ACCEL * boostMul;
      const liftCos = Math.max(0.25, Math.cos(this.tiltAngle * 0.78));

      const ax = Math.sin(this.tiltAngle) * netThrust * 0.95 - this.vx * 1.15;
      const ay = liftCos * netThrust - gravity - this.vy * 0.72;
      const targetZ = Math.sin(this.time * 0.9) * 0.65 - Math.sin(this.tiltAngle) * 1.35;
      const az = (targetZ - this.z) * 3.2 - this.vz * 2.4;

      this.vx += ax * dt;
      this.vy += ay * dt;
      this.vz += az * dt;

      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.z += this.vz * dt;

      if (this.x > CONSTANTS.PLAYFIELD_HALF_WIDTH) {
        this.x = CONSTANTS.PLAYFIELD_HALF_WIDTH;
        this.vx = Math.min(0, this.vx);
      } else if (this.x < -CONSTANTS.PLAYFIELD_HALF_WIDTH) {
        this.x = -CONSTANTS.PLAYFIELD_HALF_WIDTH;
        this.vx = Math.max(0, this.vx);
      }

      const floorY = this.stackedCloudCount > 0 ? this.safetyCushionY : 0.95;
      if (this.y < floorY) {
        this.y = floorY;
        if (this.vy < -2.2) {
          this.vy = Math.abs(this.vy) * 0.46;
          if (this.stackedCloudCount > 0) {
            const topIdx = this.stackedCloudCount - 1;
            this.cloudLayers[topIdx].cushionState = 'BOUNCE_COMPRESS';
            this.cloudLayers[topIdx].bounceCompression = 0.72;
          }
          this.events.push({ type: 'CUSHION_BOUNCE', onCloud: this.stackedCloudCount > 0 });
        } else if (this.vy < 0) {
          this.vy = 0.0;
        }
      }

      for (let i = 0; i < this.fuelCapsules.length; i++) {
        const cap = this.fuelCapsules[i];
        if (cap.status === 'COLLECTED') continue;

        cap.bobPhase += dt * 2.4;
        if (cap.status === 'FLOATING') {
          cap.y = cap.baseY + Math.sin(cap.bobPhase) * 0.42;
        }

        const dx = this.x - cap.x;
        const dy = this.y - cap.y;
        const dz = this.z - cap.z;
        const dist = Math.hypot(dx, dy, dz);

        const effectiveMagnet = CONSTANTS.MAGNET_RADIUS + (this.boostTimer > 0 ? 1.35 : 0.0);
        if (dist <= effectiveMagnet) {
          cap.status = 'MAGNETIZED';
          const pullSpeed = 13.5 + (effectiveMagnet - dist) * 3.5;
          const inv = dist > 0.001 ? 1.0 / dist : 0.0;
          cap.x += dx * inv * pullSpeed * dt;
          cap.y += dy * inv * pullSpeed * dt;
          cap.z += dz * inv * pullSpeed * dt;
        }

        if (dist <= CONSTANTS.COLLECT_RADIUS) {
          cap.status = 'COLLECTED';
          this.collectedFuelCount += 1;
          this.chainCount += 1;
          this.chainDecayTimer = 4.5;
          this.boostTimer = Math.min(2.6, this.boostTimer + 1.05 + this.chainCount * 0.15);

          this.fuelLevel = Math.min(CONSTANTS.MAX_FUEL_CAPACITY, this.fuelLevel + cap.amount);
          this.tankVisualScale = computeTankVisualScale(this.fuelLevel);
          this.tankPulsePop = 1.0;
          this.vy = Math.max(this.vy, 5.2) + 1.35;

          this.events.push({
            type: 'FUEL_COLLECTED',
            capsuleId: cap.id,
            chainCount: this.chainCount,
            x: cap.x,
            y: cap.y,
            z: cap.z
          });
        }
      }

      for (let i = 0; i < this.cloudLayers.length; i++) {
        const cl = this.cloudLayers[i];
        if (cl.status === 'INTACT' && this.y >= cl.altitude && Math.abs(this.x - cl.centerX) <= 17.5) {
          cl.status = 'PIERCED';
          cl.openProgress = 0.08;
          cl.cushionState = 'STACKED_CUSHION';
          this.stackedCloudCount += 1;
          cl.stackedY = Math.max(3.5, cl.altitude - 6.5);
          this.safetyCushionY = Math.max(this.safetyCushionY, cl.stackedY);

          const updraftBonus = 2.1 + (this.boostTimer > 0 ? 1.4 : 0.0);
          this.vy += updraftBonus;

          this.events.push({
            type: 'CLOUD_PIERCED',
            layerIndex: this.stackedCloudCount,
            altitude: cl.altitude,
            x: this.x,
            y: cl.altitude,
            z: this.z
          });
        }
      }

      if (Math.abs(this.tiltAngle) >= CONSTANTS.TILT_SPINOUT_RAD) {
        this.stateId = STATES.SPINOUT_TUMBLE;
        this.jetsLocked = true;
        this.canGenerateThrust = false;
        this.dizzyStarsVisible = true;
        this.cheekPuffFactor = 1.0;
        this.settledOnSurface = false;
        this.leftThrust = 0.0;
        this.rightThrust = 0.0;
        this.y = Math.max(this.y, 2.2);
        this.angularVel = (this.tiltAngle >= 0 ? 1 : -1) * 7.8;
        this.vy = Math.min(Math.max(this.vy, 1.8), 3.2);
        this.nextAllowedActions = ['RESET_TRIAL'];
        this.events.push({ type: 'ENTER_SPINOUT_TUMBLE' });
        return this.stateId;
      }

      if (this.y >= CONSTANTS.SUMMIT_ALTITUDE) {
        this.stateId = STATES.STARLIGHT_CROWN;
        this.stage = STAGES.NEAR_STARS;
        this.y = CONSTANTS.SUMMIT_ALTITUDE + 0.85;
        this.vx = 0.0;
        this.vy = 0.0;
        this.jetsLocked = true;
        this.canGenerateThrust = false;
        this.crownEquipped = true;
        this.settledOnSurface = true;
        this.cheekPuffFactor = 0.0;
        this.nextAllowedActions = ['CELEBRATION_HOP', 'RESET_TRIAL'];
        this.events.push({ type: 'ENTER_STARLIGHT_CROWN' });
        return this.stateId;
      }

      if (this.fuelLevel <= 0.0001 && this.y < CONSTANTS.SUMMIT_ALTITUDE && this.vy <= 0.35) {
        this.fuelLevel = 0.0;
        this.tankVisualScale = computeTankVisualScale(0.0);
        this.stateId = STATES.FUEL_DEPLETED_GLIDE;
        this.jetsLocked = true;
        this.canGenerateThrust = false;
        this.parachuteDeployed = true;
        this.settledOnSurface = false;
        this.leftThrust = 0.0;
        this.rightThrust = 0.0;
        this.nextAllowedActions = ['RESET_TRIAL'];
        this.events.push({ type: 'ENTER_FUEL_DEPLETED_GLIDE' });
        return this.stateId;
      }

      this.stage = computeStageFromAltitude(this.y);
      return this.stateId;
    }
  }

  function verifyInteractiveStateBranches() {
    const testCases = [
      {
        label: 'Case 1: 左端偏りドラッグ保持 (normX = 0.06)',
        normX: 0.06,
        maxSimSeconds: 8.0,
        expectedStateId: STATES.SPINOUT_TUMBLE,
        firingConditionExpr: 'normX = 0.06 (< 0.38) => thrustDiff > 0.82 => Math.abs(tiltAngle) >= 1.35'
      },
      {
        label: 'Case 2: 範囲中央バランスドラッグ保持 (normX = 0.50)',
        normX: 0.50,
        maxSimSeconds: 25.0,
        expectedStateId: STATES.STARLIGHT_CROWN,
        firingConditionExpr: '0.38 <= normX(0.50) <= 0.62 => |tiltAngle| < 0.25 & 中央燃料/雲層連鎖 => (y >= 130.0)'
      },
      {
        label: 'Case 3: 右中域偏り横ドリフト保持 (normX = 0.72)',
        normX: 0.72,
        maxSimSeconds: 25.0,
        expectedStateId: STATES.FUEL_DEPLETED_GLIDE,
        firingConditionExpr: 'normX = 0.72 (> 0.62) => 平衡傾斜(|tiltAngle| < 1.35)のまま燃料回廊外へ横逸脱消費 => (fuelLevel <= 0.0001 && y < 130.0 && vy <= 0.35)'
      }
    ];

    const results = [];
    const dt = 1 / 60;

    for (let c = 0; c < testCases.length; c++) {
      const tc = testCases[c];
      const engine = new GameStateEngine();
      engine.applyPointerDown(tc.normX, 0.5, false);

      const maxSteps = Math.ceil(tc.maxSimSeconds / dt);
      for (let s = 0; s < maxSteps; s++) {
        engine.applyPointerMove(tc.normX, 0.5, false);
        const st = engine.step(dt);
        if (
          st === STATES.SPINOUT_TUMBLE ||
          st === STATES.STARLIGHT_CROWN ||
          st === STATES.FUEL_DEPLETED_GLIDE
        ) {
          break;
        }
      }

      const matched = engine.stateId === tc.expectedStateId;
      if (!matched) {
        throw new Error(
          'State branch verification failed for ' + tc.label +
          ': expected ' + tc.expectedStateId + ', got ' + engine.stateId +
          ' (y=' + engine.y.toFixed(2) + ', x=' + engine.x.toFixed(2) +
          ', tilt=' + engine.tiltAngle.toFixed(2) + ', fuel=' + engine.fuelLevel.toFixed(3) + ')'
        );
      }

      results.push({
        concreteInputValue: { normX: tc.normX, normY: 0.5, gesture: 'pointerdown + drag hold' },
        firingCondition: tc.firingConditionExpr,
        reachedStateId: engine.stateId,
        finalAltitude: Number(engine.y.toFixed(2)),
        finalX: Number(engine.x.toFixed(2)),
        structuralChanges: {
          crownEquipped: engine.crownEquipped,
          dizzyStarsVisible: engine.dizzyStarsVisible,
          parachuteDeployed: engine.parachuteDeployed,
          jetsLocked: engine.jetsLocked,
          canGenerateThrust: engine.canGenerateThrust,
          stackedCloudCount: engine.stackedCloudCount,
          collectedFuelCount: engine.collectedFuelCount,
          nextAllowedActions: engine.nextAllowedActions.slice()
        }
      });
    }

    const uniqueIds = new Set(results.map(function (r) { return r.reachedStateId; }));
    if (uniqueIds.size !== 3) {
      throw new Error('Expected 3 distinct terminal state IDs, got ' + uniqueIds.size);
    }

    return results;
  }

  HamsterJet.StateEngine = {
    STATES: STATES,
    STAGES: STAGES,
    CONSTANTS: CONSTANTS,
    GameStateEngine: GameStateEngine,
    verifyInteractiveStateBranches: verifyInteractiveStateBranches
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = HamsterJet.StateEngine;
  }
})(typeof window !== 'undefined' ? window : globalThis);

/*
================================================================================
【3入力分岐の検証対応表（具体的入力値・発火条件式・到達状態ID・発生する構造変化）】

1. 具体的入力値①：normX = 0.06, normY = 0.50（画面左端でのタップ＆ホールド／左偏りドラッグ）
   - 発火条件式：
     `normX < 0.38` により `leftThrust > 0.96, rightThrust < 0.12` の非対称推力が発生し、
     回転トルクが復元力を上回って `Math.abs(tiltAngle) >= 1.35` が成立。
   - 到達状態ID：`STATE_SPINOUT_TUMBLE`（目標不成立状態A：片押し過負荷による回転落下破綻・自動補正なし）
   - 発生する構造変化：
     ・表示要素の構成：頭上に3D目回し星リング (`dizzyStarsGroup`) が出現、頬袋が最大膨張 (`cheekPuffFactor = 1.0`)、
       ジェット炎が消え白煙のみ放出、落下先で積層雲クッション（または草地）がバウンス変形し、非文字リプレイボタンが表示。
     ・物理的・論理的ステータス：`jetsLocked = true`, `canGenerateThrust = false` となり制御不能な角速度回転落下へ移行。
     ・次に実行可能な操作：左右ジェット噴射操作は無効化され、`['RESET_TRIAL']`（リプレイアイコンタップ）のみ実行可能。

2. 具体的入力値②：normX = 0.50, normY = 0.50（画面中央でのバランスドラッグ保持／左右均等噴射）
   - 発火条件式：
     `0.38 <= normX && normX <= 0.62` により `leftThrust = 0.91, rightThrust = 0.91` と左右推力が均衡し、
     `|tiltAngle| < 0.25` を維持して中央気流の燃料回収連鎖・雲8層突破連鎖を発火させながら `y >= 130.0` が成立。
   - 到達状態ID：`STATE_STARLIGHT_CROWN`（目標成立状態：星の頂・一番星クラウン到達）
   - 発生する構造変化：
     ・表示要素の構成：第3段階頂上の星空展望浮島に着地し、台座の一番星クラウンがハムスターの頭上へ装着 (`crownEquipped = true`)、
       周囲を祝福の立体星リングが公転し、非文字リプレイボタンが表示。
     ・物理的・論理的ステータス：全8層の雲クッション積層完了 (`stackedCloudCount = 8`)、頂上台座への安定接地ステータスへ移行。
     ・次に実行可能な操作：上昇ジェット操作から切り替わり、`['CELEBRATION_HOP', 'RESET_TRIAL']`（ハムスタータップで祝福ジャンプ、またはリプレイ）が実行可能。

3. 具体的入力値③：normX = 0.72, normY = 0.50（画面右中域での継続ドラッグによる横ドリフト燃料空費）
   - 発火条件式：
     `normX > 0.62` の中程度右偏り入力により、復元アシストと釣り合う平衡傾斜角 (`|tiltAngle| < 1.35`) で回転破綻を免れつつ、
     燃料カプセル回廊から左外方 (`x = -26`) へ大きく横逸脱して燃料を全消費し `fuelLevel <= 0.0001 && y < 130.0 && vy <= 0.35` が成立。
   - 到達状態ID：`STATE_FUEL_DEPLETED_GLIDE`（目標不成立状態B：燃料枯渇による失速・ハンカチ傘滑空不成立・自動補正なし）
   - 発生する構造変化：
     ・表示要素の構成：背中の燃料タンクが最小サイズ (`tankVisualScale = 0.50`) に収縮し内部黄金燃料液メッシュが消失、
       ハムスター頭上に織り布の緊急ハンカチ傘メッシュ (`parachuteDeployed = true`) が展開し、非文字リプレイボタンが表示。
     ・物理的・論理的ステータス：`fuelLevel = 0`, `canGenerateThrust = false` となり推力発生不能な終端減速滑空ステータスへ移行。
     ・次に実行可能な操作：タップしても空弁のぷすっという音のみで再上昇は不可、`['RESET_TRIAL']`（リプレイアイコンタップ）のみ実行可能。
================================================================================
*/
