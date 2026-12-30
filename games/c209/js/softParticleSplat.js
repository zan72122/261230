/**
 * js/softParticleSplat.js
 * 【独立モジュール】ソフトパーティクル・スプラット法（Soft Particle Splatting）
 *
 * 仕様：
 * - ジェット噴射の炎と煙、および雲突破・ブースト時の水滴／星屑スプラットを
 *   柔らかく滲むガウシアン＋FBMノイズ粒子の集まりで描画する。
 * - 粒子プール数：480粒（必須要件「最低300粒」を満たす 480 >= 300）。
 * - シーン深度テクスチャ（DepthTexture 対応時）＋ 地面／積層雲クッション平面との
 *   解析的ソフト深度減衰を併用し、実在3Dメッシュとの交差境界がパキッと切れず柔らかく滲む。
 * - 左右ジェットそれぞれの噴射強度（0.0〜1.0＋過給ブースト）に応じて、
 *   1秒あたりの放出粒数、初速、スプラット半径の膨張率、炎から煙への色遷移が連続的に変化する。
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  const MIN_REQUIRED_PARTICLES = 300;
  const PARTICLE_POOL_SIZE = 480; // >= 300粒

  // 512x512 ソフトガウシアン＋多層雲状ノイズのスプラットカーネルテクスチャを生成
  function createSoftSplatKernelTexture(size) {
    const sz = size || 512;
    const canvas = document.createElement('canvas');
    canvas.width = sz;
    canvas.height = sz;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(sz, sz);
    const data = img.data;

    for (let y = 0; y < sz; y++) {
      const ny = (y / (sz - 1)) * 2.0 - 1.0;
      for (let x = 0; x < sz; x++) {
        const nx = (x / (sz - 1)) * 2.0 - 1.0;
        const r2 = nx * nx + ny * ny;
        const r = Math.sqrt(r2);

        // 角度方向の柔らかな揺らぎで完全な円より自然な煙・炎スプラットにする
        const ang = Math.atan2(ny, nx);
        const lobe =
          0.07 * Math.sin(ang * 3.0 + r * 4.0) +
          0.05 * Math.cos(ang * 5.0 - r * 6.0) +
          0.03 * Math.sin(nx * 9.0) * Math.cos(ny * 9.0);

        const effR = Math.max(0.0, r + lobe);
        // 滑らかなガウシアン減衰 × 境界ゼロ収束窓
        const windowFade = effR >= 1.0 ? 0.0 : Math.pow(1.0 - effR * effR, 2.2);
        const gaussian = Math.exp(-effR * effR * 3.1);
        const density = Math.max(0.0, Math.min(1.0, gaussian * windowFade));

        // 中心部の高温コア係数（Rチャンネル：コア輝度、G：中間密度、B：外縁煙ソフト度、A：統合アルファ）
        const core = Math.pow(density, 2.2);
        const idx = (y * sz + x) * 4;
        data[idx] = Math.round(core * 255);
        data[idx + 1] = Math.round(density * 255);
        data[idx + 2] = Math.round(Math.pow(density, 0.72) * 255);
        data[idx + 3] = Math.round(density * 255);
      }
    }

    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  class SoftParticleSplatSystem {
    constructor(options) {
      const opts = options || {};
      this.maxParticles = Math.max(MIN_REQUIRED_PARTICLES, opts.maxParticles || PARTICLE_POOL_SIZE);
      this.splatTexture = createSoftSplatKernelTexture(512);

      // シーン深度キャプチャ用 RenderTarget（DepthTexture が使える環境では実深度バッファ交差ソフト化も有効化）
      this.hasDepthTexture = false;
      this.depthTarget = null;
      if (opts.renderer && typeof THREE.DepthTexture !== 'undefined') {
        const gl = opts.renderer.getContext();
        const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
        const ext = gl && (isWebGL2 || gl.getExtension('WEBGL_depth_texture') || gl.getExtension('WEBKIT_WEBGL_depth_texture'));
        if (ext) {
          this.depthTarget = new THREE.WebGLRenderTarget(512, 512, {
            minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter,
            format: THREE.RGBAFormat
          });
          this.depthTarget.depthTexture = new THREE.DepthTexture();
          this.depthTarget.depthTexture.type = isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;
          this.hasDepthTexture = true;
        }
      }

      // 各パーティクルの状態配列
      this.positions = new Float32Array(this.maxParticles * 3);
      this.sizes = new Float32Array(this.maxParticles);
      this.ages = new Float32Array(this.maxParticles);      // 0..1 正規化寿命進行度
      this.heats = new Float32Array(this.maxParticles);     // 1=高温炎スプラット, 0=煙/雲スプラット
      this.rotations = new Float32Array(this.maxParticles);
      this.tints = new Float32Array(this.maxParticles * 3); // 段階別・ブースト別の煙色味

      this.velocities = new Float32Array(this.maxParticles * 3);
      this.lifeDurations = new Float32Array(this.maxParticles);
      this.baseSizes = new Float32Array(this.maxParticles);
      this.growRates = new Float32Array(this.maxParticles);
      this.spinRates = new Float32Array(this.maxParticles);
      this.activeFlags = new Uint8Array(this.maxParticles);

      this.cursor = 0;
      this.leftEmitCarry = 0.0;
      this.rightEmitCarry = 0.0;
      this.time = 0.0;

      this.geometry = new THREE.BufferGeometry();
      this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
      this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
      this.geometry.setAttribute('aAge', new THREE.BufferAttribute(this.ages, 1));
      this.geometry.setAttribute('aHeat', new THREE.BufferAttribute(this.heats, 1));
      this.geometry.setAttribute('aRotation', new THREE.BufferAttribute(this.rotations, 1));
      this.geometry.setAttribute('aTint', new THREE.BufferAttribute(this.tints, 3));

      // 初期状態で全480粒を待機配置
      for (let i = 0; i < this.maxParticles; i++) {
        this.positions[i * 3 + 1] = -9999.0;
        this.ages[i] = 1.0;
      }

      const dummyDepth = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
      dummyDepth.needsUpdate = true;

      this.material = new THREE.ShaderMaterial({
        name: 'mat_soft_particle_splat',
        uniforms: {
          uSplatMap: { value: this.splatTexture },
          uDepthMap: { value: this.hasDepthTexture ? this.depthTarget.depthTexture : dummyDepth },
          uUseDepthTex: { value: this.hasDepthTexture ? 1.0 : 0.0 },
          uViewport: { value: new THREE.Vector2(1024, 768) },
          uCameraNear: { value: 0.3 },
          uCameraFar: { value: 380.0 },
          uPixelRatio: { value: 1.0 },
          uSoftThickness: { value: 1.35 },
          uGroundY: { value: 0.0 },
          uCloudFloorY: { value: -999.0 }
        },
        vertexShader: [
          'attribute float aSize;',
          'attribute float aAge;',
          'attribute float aHeat;',
          'attribute float aRotation;',
          'attribute vec3 aTint;',
          'uniform float uPixelRatio;',
          'uniform vec2 uViewport;',
          'varying float vAge;',
          'varying float vHeat;',
          'varying float vRot;',
          'varying vec3 vTint;',
          'varying float vViewZ;',
          'varying vec3 vWorldPos;',
          'void main() {',
          '  vAge = aAge;',
          '  vHeat = aHeat;',
          '  vRot = aRotation;',
          '  vTint = aTint;',
          '  vWorldPos = position;',
          '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
          '  vViewZ = -mvPosition.z;',
          '  gl_Position = projectionMatrix * mvPosition;',
          '  float perspectiveScale = (uViewport.y * 0.58) / max(0.35, vViewZ);',
          '  gl_PointSize = clamp(aSize * perspectiveScale * uPixelRatio, 1.0, 260.0);',
          '}'
        ].join('\n'),
        fragmentShader: [
          'uniform sampler2D uSplatMap;',
          'uniform sampler2D uDepthMap;',
          'uniform float uUseDepthTex;',
          'uniform vec2 uViewport;',
          'uniform float uCameraNear;',
          'uniform float uCameraFar;',
          'uniform float uSoftThickness;',
          'uniform float uGroundY;',
          'uniform float uCloudFloorY;',
          'varying float vAge;',
          'varying float vHeat;',
          'varying float vRot;',
          'varying vec3 vTint;',
          'varying float vViewZ;',
          'varying vec3 vWorldPos;',
          '',
          'float viewZFromDepth(float depth) {',
          '  float z_ndc = 2.0 * depth - 1.0;',
          '  return (2.0 * uCameraNear * uCameraFar) / (uCameraFar + uCameraNear - z_ndc * (uCameraFar - uCameraNear));',
          '}',
          '',
          'void main() {',
          '  if (vAge >= 1.0) discard;',
          '  vec2 centered = gl_PointCoord - vec2(0.5);',
          '  float c = cos(vRot);',
          '  float s = sin(vRot);',
          '  vec2 rotUV = vec2(centered.x * c - centered.y * s, centered.x * s + centered.y * c) + vec2(0.5);',
          '  if (rotUV.x < 0.0 || rotUV.x > 1.0 || rotUV.y < 0.0 || rotUV.y > 1.0) discard;',
          '',
          '  vec4 splat = texture2D(uSplatMap, rotUV);',
          '  if (splat.a < 0.012) discard;',
          '',
          '  // シーン深度バッファとの交差ソフトフェード（Soft Particle Depth Fade）',
          '  float depthFade = 1.0;',
          '  if (uUseDepthTex > 0.5) {',
          '    vec2 screenUV = gl_FragCoord.xy / uViewport;',
          '    float sceneDepth = texture2D(uDepthMap, screenUV).x;',
          '    if (sceneDepth < 0.9999) {',
          '      float sceneViewZ = viewZFromDepth(sceneDepth);',
          '      depthFade = smoothstep(0.0, uSoftThickness, sceneViewZ - vViewZ);',
          '    }',
          '  }',
          '  // 地面および積層雲クッション面との解析的ソフト境界滲みも常時適用',
          '  float groundSoft = smoothstep(-0.15, 0.95, vWorldPos.y - uGroundY);',
          '  float cloudSoft = uCloudFloorY > -500.0 ? smoothstep(-0.25, 0.85, abs(vWorldPos.y - uCloudFloorY) + 0.32) : 1.0;',
          '  float softFactor = depthFade * groundSoft * cloudSoft;',
          '',
          '  // 寿命進行に応じた炎→暖色蒸気→柔らかな煙スプラットへの連続色遷移',
          '  float flamePhase = clamp((1.0 - vAge * 2.35) * vHeat, 0.0, 1.0);',
          '  vec3 hotCoreCol = vec3(1.00, 0.93, 0.62);',
          '  vec3 midFlameCol = vec3(0.98, 0.48, 0.12);',
          '  vec3 flameCol = mix(midFlameCol, hotCoreCol, splat.r * flamePhase);',
          '  vec3 smokeBase = vTint * (0.76 + 0.24 * splat.b);',
          '  vec3 finalRgb = mix(smokeBase, flameCol, flamePhase);',
          '',
          '  // 立ち上がりフェードイン＆寿命後半の柔らかな拡散消失',
          '  float lifeCurve = smoothstep(0.0, 0.09, vAge) * pow(1.0 - vAge, 1.35);',
          '  float alpha = splat.a * lifeCurve * softFactor * mix(0.62, 0.92, flamePhase);',
          '  if (alpha < 0.008) discard;',
          '',
          '  // プリマルチプライドアルファ出力（炎の加算的な輝きと煙の柔らかな半透明混合を1パスで両立）',
          '  float additiveGlow = flamePhase * splat.r * 0.55;',
          '  gl_FragColor = vec4(finalRgb * alpha + hotCoreCol * additiveGlow * alpha, alpha * (1.0 - additiveGlow * 0.45));',
          '}'
        ].join('\n'),
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor
      });

      this.points = new THREE.Points(this.geometry, this.material);
      this.points.frustumCulled = false;
      this.points.renderOrder = 18;
    }

    setViewport(width, height, pixelRatio, camera) {
      const pr = pixelRatio || 1;
      this.material.uniforms.uViewport.value.set(width * pr, height * pr);
      this.material.uniforms.uPixelRatio.value = pr;
      if (camera) {
        this.material.uniforms.uCameraNear.value = camera.near;
        this.material.uniforms.uCameraFar.value = camera.far;
      }
      if (this.hasDepthTexture && this.depthTarget) {
        const dw = Math.max(256, Math.floor((width * pr) * 0.5));
        const dh = Math.max(256, Math.floor((height * pr) * 0.5));
        if (this.depthTarget.width !== dw || this.depthTarget.height !== dh) {
          this.depthTarget.setSize(dw, dh);
        }
      }
    }

    captureSceneDepth(renderer, scene, camera) {
      if (!this.hasDepthTexture || !this.depthTarget) return;
      const prevVisible = this.points.visible;
      this.points.visible = false;
      renderer.setRenderTarget(this.depthTarget);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      this.points.visible = prevVisible;
    }

    spawnParticle(cfg) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.maxParticles;

      const i3 = idx * 3;
      this.positions[i3] = cfg.x;
      this.positions[i3 + 1] = cfg.y;
      this.positions[i3 + 2] = cfg.z;

      this.velocities[i3] = cfg.vx;
      this.velocities[i3 + 1] = cfg.vy;
      this.velocities[i3 + 2] = cfg.vz;

      this.baseSizes[idx] = cfg.size;
      this.sizes[idx] = cfg.size;
      this.growRates[idx] = cfg.grow;
      this.lifeDurations[idx] = cfg.life;
      this.ages[idx] = 0.001;
      this.heats[idx] = cfg.heat;
      this.rotations[idx] = Math.random() * Math.PI * 2.0;
      this.spinRates[idx] = (Math.random() - 0.5) * 2.8;

      this.tints[i3] = cfg.tr;
      this.tints[i3 + 1] = cfg.tg;
      this.tints[i3 + 2] = cfg.tb;

      this.activeFlags[idx] = 1;
    }

    /**
     * 左右ジェットからの噴射スプラット放出
     * 噴射の強さ（thrust: 0.0〜1.0、boostActive）で放出頻度・初速・炎熱量・粒子膨張率が大きく変化する
     */
    emitJetPlume(dt, leftNozzleWorld, rightNozzleWorld, jetDirWorld, leftThrust, rightThrust, options) {
      const opts = options || {};
      const stageIndex = opts.stageIndex || 1;
      const boostActive = !!opts.boostActive;
      const isSpinout = !!opts.isSpinout;
      const hamsterVel = opts.hamsterVel || { x: 0, y: 0, z: 0 };

      // 段階に応じた煙色味（第1段階：暖白煙、第2段階：爽やかな青白雲煙、第3段階：星明かりのラベンダー金煙）
      let smokeR = 0.88, smokeG = 0.87, smokeB = 0.86;
      if (stageIndex === 2) {
        smokeR = 0.86; smokeG = 0.92; smokeB = 0.98;
      } else if (stageIndex >= 3) {
        smokeR = 0.84; smokeG = 0.82; smokeB = 0.99;
      }
      if (boostActive) {
        smokeR = 0.98; smokeG = 0.90; smokeB = 0.72;
      }

      const emitOneNozzle = (pos, thrust, carryProp) => {
        // アイドル時はかすかな種火蒸気（毎秒6粒）、最大噴射時は毎秒185粒（左右合計最大370粒/秒で480粒プールを高密度循環）
        let effectiveThrust = Math.max(0.0, Math.min(1.25, thrust));
        if (isSpinout) {
          // 回転落下破綻時は炎が消え、ぷすぷす白い渦煙だけが出る
          effectiveThrust = 0.35;
        }
        const rate = effectiveThrust > 0.02
          ? (26.0 + effectiveThrust * 162.0 * (boostActive ? 1.22 : 1.0))
          : (opts.fuelEmpty ? 0.0 : 5.5);

        this[carryProp] += rate * dt;
        const count = Math.floor(this[carryProp]);
        this[carryProp] -= count;

        for (let n = 0; n < count; n++) {
          const frac = count > 1 ? n / count : 0.0;
          const speed = isSpinout
            ? (2.2 + Math.random() * 1.8)
            : (1.8 + effectiveThrust * 10.5 + (boostActive ? 3.2 : 0.0)) * (0.85 + Math.random() * 0.32);

          const spread = 0.14 + effectiveThrust * 0.34;
          const rx = (Math.random() - 0.5) * spread;
          const ry = (Math.random() - 0.5) * spread;
          const rz = (Math.random() - 0.5) * spread;

          const vx = (jetDirWorld.x + rx) * speed + hamsterVel.x * 0.35;
          const vy = (jetDirWorld.y + ry) * speed + hamsterVel.y * 0.25;
          const vz = (jetDirWorld.z + rz) * speed + hamsterVel.z * 0.35;

          const startSize = isSpinout
            ? (0.34 + Math.random() * 0.20)
            : (0.24 + effectiveThrust * 0.38 + (boostActive ? 0.14 : 0.0));
          const grow = isSpinout
            ? (1.55 + Math.random() * 0.65)
            : (0.95 + effectiveThrust * 1.85);
          const life = isSpinout
            ? (0.85 + Math.random() * 0.45)
            : (0.48 + effectiveThrust * 0.56 + Math.random() * 0.24);
          const heat = isSpinout
            ? 0.0
            : (effectiveThrust > 0.04 ? Math.min(1.0, 0.42 + effectiveThrust * 0.72) : 0.12);

          this.spawnParticle({
            x: pos.x + jetDirWorld.x * frac * 0.16 + rx * 0.18,
            y: pos.y + jetDirWorld.y * frac * 0.16 + ry * 0.18,
            z: pos.z + jetDirWorld.z * frac * 0.16 + rz * 0.18,
            vx: vx,
            vy: vy,
            vz: vz,
            size: startSize,
            grow: grow,
            life: life,
            heat: heat,
            tr: isSpinout ? 0.72 : smokeR,
            tg: isSpinout ? 0.74 : smokeG,
            tb: isSpinout ? 0.78 : smokeB
          });
        }
      };

      emitOneNozzle(leftNozzleWorld, leftThrust, 'leftEmitCarry');
      emitOneNozzle(rightNozzleWorld, rightThrust, 'rightEmitCarry');
    }

    /**
     * 雲突破・燃料回収・着地バウンス時の放射状ソフトスプラット放出
     */
    emitRadialBurst(worldPos, count, style) {
      const mode = style || 'cloud';
      for (let i = 0; i < count; i++) {
        const theta = Math.random() * Math.PI * 2.0;
        const elev = (Math.random() - 0.32) * 1.1;
        const spd = (mode === 'fuel' ? 3.8 : 4.6) * (0.45 + Math.random() * 0.85);
        this.spawnParticle({
          x: worldPos.x + Math.cos(theta) * 0.35,
          y: worldPos.y + (Math.random() - 0.5) * 0.25,
          z: worldPos.z + Math.sin(theta) * 0.35,
          vx: Math.cos(theta) * spd,
          vy: Math.sin(elev) * spd + (mode === 'fuel' ? 1.6 : 0.8),
          vz: Math.sin(theta) * spd,
          size: mode === 'fuel' ? 0.42 : 0.68,
          grow: mode === 'fuel' ? 1.15 : 2.1,
          life: mode === 'fuel' ? 0.62 : 0.92,
          heat: mode === 'fuel' ? 0.92 : 0.0,
          tr: mode === 'fuel' ? 1.0 : 0.91,
          tg: mode === 'fuel' ? 0.86 : 0.95,
          tb: mode === 'fuel' ? 0.38 : 1.0
        });
      }
    }

    update(dt, envState) {
      this.time += dt;
      if (envState) {
        if (typeof envState.groundY === 'number') {
          this.material.uniforms.uGroundY.value = envState.groundY;
        }
        if (typeof envState.cloudFloorY === 'number') {
          this.material.uniforms.uCloudFloorY.value = envState.cloudFloorY;
        }
      }

      let activeCount = 0;
      for (let i = 0; i < this.maxParticles; i++) {
        if (!this.activeFlags[i]) continue;

        const life = this.lifeDurations[i] || 0.6;
        this.ages[i] += dt / life;
        if (this.ages[i] >= 1.0) {
          this.ages[i] = 1.0;
          this.activeFlags[i] = 0;
          this.positions[i * 3 + 1] = -9999.0;
          continue;
        }

        activeCount++;
        const i3 = i * 3;
        const age = this.ages[i];

        // 空気抵抗による減速＋煙の緩やかな上昇浮力＋カール乱流揺らぎ
        const drag = Math.max(0.0, 1.0 - dt * 2.4);
        const curlPhase = this.time * 4.2 + i * 0.37;
        this.velocities[i3] = this.velocities[i3] * drag + Math.sin(curlPhase) * 1.45 * dt;
        this.velocities[i3 + 1] = this.velocities[i3 + 1] * drag + (0.85 + age * 1.4) * dt;
        this.velocities[i3 + 2] = this.velocities[i3 + 2] * drag + Math.cos(curlPhase * 0.83) * 1.45 * dt;

        this.positions[i3] += this.velocities[i3] * dt;
        this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
        this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;

        this.sizes[i] = this.baseSizes[i] * (1.0 + age * this.growRates[i]);
        this.rotations[i] += this.spinRates[i] * dt;
      }

      this.geometry.attributes.position.needsUpdate = true;
      this.geometry.attributes.aSize.needsUpdate = true;
      this.geometry.attributes.aAge.needsUpdate = true;
      this.geometry.attributes.aHeat.needsUpdate = true;
      this.geometry.attributes.aRotation.needsUpdate = true;
      this.geometry.attributes.aTint.needsUpdate = true;
      return activeCount;
    }
  }

  HamsterJet.SoftParticleSplat = {
    MIN_REQUIRED_PARTICLES: MIN_REQUIRED_PARTICLES,
    PARTICLE_POOL_SIZE: PARTICLE_POOL_SIZE,
    SoftParticleSplatSystem: SoftParticleSplatSystem
  };
})(typeof window !== 'undefined' ? window : globalThis);
