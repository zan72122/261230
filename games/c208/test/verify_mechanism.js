'use strict';

const assert = require('assert');
const NinjaMechanism = require('../js/mechanism.js');

// 1. 完了条件4：3つの具体的入力値による排他的到達状態3種の検証
const report = NinjaMechanism.verifyInteractiveOutcomes();
assert.strictEqual(report.passed, true);
assert.strictEqual(report.cases.length, 3);

// 2. 段階（第1段階 → 第2段階 → 第3段階）と2種類の蓄積（旗6本満杯巡目・提灯8基点灯）の連続検証
const sim = NinjaMechanism.createInitialState();
assert.strictEqual(sim.stageLevel, 1, '初期段階は第1段階');

// 6ゴール決めて段階遷移（1 -> 2 -> 3）および旗掛け満杯巡目（cycleCount=1）を検証
for (let g = 0; g < 6; g++) {
  sim.roundState = NinjaMechanism.ROUND_STATES.RALLY_ACTIVE;
  sim.orb.active = true;
  sim.orb.x = 0;
  sim.orb.z = 5.6;
  sim.orb.vx = 0;
  sim.orb.vz = 9.0;
  NinjaMechanism.applyPointerInput(sim, { type: 'pointerdown', x: 0, z: 6.25 });
  NinjaMechanism.stepSimulation(sim, 0.02);
  NinjaMechanism.applyPointerInput(sim, {
    type: 'pointerup',
    x: 0,
    z: 6.25,
    holdDuration: 0.05,
    dragDistance: 0.0
  });
  for (let t = 0; t < 80 && sim.roundState === NinjaMechanism.ROUND_STATES.RALLY_ACTIVE; t++) {
    NinjaMechanism.stepSimulation(sim, 0.016);
  }
  assert.notStrictEqual(sim.roundState, NinjaMechanism.ROUND_STATES.RALLY_ACTIVE);
  if (g === 0) assert.strictEqual(sim.stageLevel, 2, '1ゴール目で第2段階へ遷移');
  if (g === 2) assert.strictEqual(sim.stageLevel, 3, '3ゴール目で第3段階へ遷移');

  // 次のサーブ操作で再開可能であることを検証
  sim.settleLockSec = 0;
  const resumed = NinjaMechanism.executeNextRoundAction(sim, 0.5, 6.0, 1.0, -5.0);
  assert.strictEqual(resumed, true);
}

assert.strictEqual(sim.accumulationFlags.totalGoals, 6, '累計6ゴール蓄積');
assert.strictEqual(sim.accumulationFlags.cycleCount, 1, '旗6本満杯で1巡目達成');
assert.strictEqual(sim.accumulationLight.litLanternCount, 8, '提灯8基すべて点灯蓄積');

// 3. 第3段階での相手パリイ発火と再パリイ合戦の検証
const s3 = NinjaMechanism.createInitialState();
s3.stageLevel = 3;
s3.orb.active = true;
s3.orb.x = 0;
s3.orb.z = -4.8;
s3.orb.vx = 0.3; // 正面予測可能コース
s3.orb.vz = -14.0;
s3.orb.tier = 'ORB_CHARGED';
s3.orb.wallBounceCount = 0;
for (let i = 0; i < 30; i++) {
  NinjaMechanism.stepSimulation(s3, 0.016);
}
assert.strictEqual(
  s3.events.some((e) => e.type === 'OPPONENT_PARRY'),
  true,
  '第3段階で正面チャージ球に対して相手忍者のパリイが発火すること'
);

console.log('ALL MECHANISM ASSERTIONS PASSED:');
console.log(JSON.stringify(report, null, 2));
