/**
 * js/softParticleSplat.js
 * 【独立モジュール】ソフトパーティクル・スプラット法（Soft Particle Splatting v3）
 *
 * 仕様：
 * - ジェット噴射の炎と煙、および雲突破・ブースト時の水滴／星屑スプラットを
 *   柔らかく滲むガウシアン＋多重雲状ノイズ粒子の集まりで描画する。
 * - 粒子プール数：560粒（必須要件「最低300粒」を満たす 560 >= 300）。
 * - 太陽方向ベクトル uSunDir を main.js の新しいゴールデン3/4太陽位置 (25.0, 15.8, 9.2) と完全同期。
 * - 煙スプラットの擬似球面ライティング明暗幅を mix(0.34, 1.10, ...) へ拡大し、
 *   太陽光を受ける煙の上縁は暖白に輝き、煙の腹と下側は濃い青灰色の自己陰影を持つ立体噴煙を表現。
 * - 下向き噴射粒子が発進台デッキ・地面・積層雲クッション直上 0.38m 以内に達した際、
 *   鉛直速度を減衰させつつ水平放射方向へ外側拡散させ、接地デッキを白煙が這う実在感を演出。
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  const MIN_REQUIRED_PARTICLES = 300;
  const PARTICLE_POOL_SIZE = 560; // 480 -> 560粒へ拡張 (>= 300粒)

  // 512x512 ソフトガウシアン＋多層雲状ノイズのスプラットカーネルテクスチャ（非カラー LinearEncoding）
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

        const ang = Math.atan2(ny, nx);
        const lobe =
          0.075 * Math.sin(ang * 3.0 + r * 4.2) +
          0.052 * Math.cos(ang * 5.0 - r * 6.2) +
          0.032 * Math.sin(ang * 7.0 + r * 8.5);

        const effR = Math.max(0.0, r + lobe);
        const windowFade = effR >= 1.0 ? 0.0 : Math.pow(1.0 - effR * effR, 2.2);
        const gaussian = Math.exp(-effR * effR * 3.05);
        const density = Math.max(0.0, Math.min(1.0, gaussian * windowFade));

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
    tex.encoding = THREE.LinearEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  class SoftParticleSplatSystem {
    constructor(options) {
      const opts = options || {};
      this.maxParticles = Math.max(MIN_REQUIRED_PARTICLES, opts.maxParticles || PARTICLE_POOL_SIZE);
      this.splatTexture = createSoftSplatKernelTexture(512);

      this.hasDepthTexture = false;
      this.depthTarget = null;
      this._depthOverrideMat = null;
      if (opts.renderer && typeof THREE.DepthTexture !== 'undefined') {
        const gl = opts.renderer.getContext();
        const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
        const ext = gl && (isWebGL2 || gl.getExtension('WEBGL_depth_texture') || gl.getExtension('WEBKIT_WEBGL_depth_texture'));
        if (ext) {
          this.depthTarget = new THREE.WebGLRenderTarget(384, 384, {
            minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter,
            format: THREE.RGBAFormat
          });
          this.depthTarget.depthTexture = new THREE.DepthTexture();
          this.depthTarget.depthTexture.type = isWebGL2 ? THREE.UnsignedIntType : THREE.UnsignedShortType;
          this._depthOverrideMat = new THREE.MeshBasicMaterial({ colorWrite: false });
          this.hasDepthTexture = true;
        }
      }

      this.positions = new Float32Array(this.maxParticles * 3);
      this.sizes = new Float32Array(this.maxParticles);
      this.ages = new Float32Array(this.maxParticles);
      this.heats = new Float32Array(this.maxParticles);
      this.rotations = new Float32Array(this.maxParticles);
      this.tints = new Float32Array(this.maxParticles * 3);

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
      this.lastPlumeCenterX = 0.0;
      this.lastPlumeCenterZ = 0.0;
      this._activeCount = 0;

      this.geometry = new THREE.BufferGeometry();
      this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
      this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
      this.geometry.setAttribute('aAge', new THREE.BufferAttribute(this.ages, 1));
      this.geometry.setAttribute('aHeat', new THREE.BufferAttribute(this.heats, 1));
      this.geometry.setAttribute('aRotation', new THREE.BufferAttribute(this.rotations, 1));
      this.geometry.setAttribute('aTint', new THREE.BufferAttribute(this.tints, 3));

      for (let i = 0; i < this.maxParticles; i++) {
        this.positions[i * 3 + 1] = -9999.0;
        this.ages[i] = 1.0;
      }

      const dummyDepth = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
      dummyDepth.needsUpdate = true;

      const defaultSunDir = new THREE.Vector3(25.0, 15.8, 9.2).normalize();

      this.material = new THREE.ShaderMaterial({
        name: 'mat_soft_particle_splat',
        uniforms: {
          uSplatMap: { value: this.splatTexture },
          uDepthMap: { value: this.hasDepthTexture ? this.depthTarget.depthTexture : dummyDepth },
          uUseDepthTex: { value: this.hasDepthTexture ? 1.0 : 0.0 },
          uViewport: { value: new THREE.Vector2(1024, 768) },
          uCameraNear: { value: 0.3 },
          uCameraFar: { value: 520.0 },
          uPixelRatio: { value: 1.0 },
          uSoftThickness: { value: 1.35 },
          uGroundY: { value: 0.0 },
          uCloudFloorY: { value: -999.0 },
          uSunDir: { value: defaultSunDir.clone() },
          uSunDirView: { value: defaultSunDir.clone() }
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
          'uniform vec3 uSunDir;',
          'uniform vec3 uSunDirView;',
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
          '  float depthFade = 1.0;',
          '  if (uUseDepthTex > 0.5) {',
          '    vec2 screenUV = gl_FragCoord.xy / uViewport;',
          '    float sceneDepth = texture2D(uDepthMap, screenUV).x;',
          '    if (sceneDepth < 0.9999) {',
          '      float sceneViewZ = viewZFromDepth(sceneDepth);',
          '      depthFade = smoothstep(0.0, uSoftThickness, sceneViewZ - vViewZ);',
          '    }',
          '  }',
          '  float localDeckY = (length(vWorldPos.xz) < 3.48) ? max(uGroundY, 0.36) : uGroundY;',
          '  float groundSoft = smoothstep(-0.18, 0.78, vWorldPos.y - localDeckY);',
          '  float cloudSoft = uCloudFloorY > -500.0 ? smoothstep(-0.22, 0.80, abs(vWorldPos.y - uCloudFloorY) + 0.30) : 1.0;',
          '  float softFactor = depthFade * groundSoft * cloudSoft;',
          '',
          '  float flamePhase = clamp((1.0 - vAge * 2.35) * vHeat, 0.0, 1.0);',
          '  vec3 hotCoreCol = vec3(1.00, 0.96, 0.74);',
          '  vec3 midFlameCol = vec3(0.98, 0.42, 0.08);',
          '  vec3 flameCol = mix(midFlameCol, hotCoreCol, splat.r * flamePhase);',
          '',
          '  // 太陽方向 uSunDirView に完全同期した擬似球面ライティング（明暗幅 0.34 .. 1.10）',
          '  vec2 sphereXY = centered * 2.0;',
          '  float sphereZ = sqrt(max(0.04, 1.0 - dot(sphereXY, sphereXY) * 0.86));',
          '  vec3 pseudoN = normalize(vec3(sphereXY.x, -sphereXY.y, sphereZ * (0.58 + 0.58 * splat.g)));',
          '  vec3 keyDir = normalize(uSunDirView + vec3(0.0, 0.0, 0.22));',
          '  float lit = clamp(dot(pseudoN, keyDir) * 0.5 + 0.5, 0.0, 1.0);',
          '  float shadeT = smoothstep(0.08, 0.90, lit * 0.84 + splat.g * 0.20);',
          '  float smokeLight = mix(0.34, 1.10, shadeT);',
          '  vec3 coolShadowTint = vec3(0.76, 0.85, 1.04);',
          '  vec3 warmSunTint = vec3(1.05, 1.01, 0.93);',
          '  vec3 smokeBase = vTint * mix(coolShadowTint, warmSunTint, shadeT) * smokeLight;',
          '',
          '  vec3 finalRgb = mix(smokeBase, flameCol, flamePhase);',
          '',
          '  float lifeCurve = smoothstep(0.0, 0.08, vAge) * pow(1.0 - vAge, 1.32);',
          '  float alpha = splat.a * lifeCurve * softFactor * mix(0.68, 0.95, flamePhase);',
          '  if (alpha < 0.008) discard;',
          '',
          '  float additiveGlow = flamePhase * splat.r * 0.62;',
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

    setSunDirection(sunDirWorld, camera) {
      if (sunDirWorld) {
        this.material.uniforms.uSunDir.value.copy(sunDirWorld).normalize();
        if (camera) {
          this.material.uniforms.uSunDirView.value
            .copy(this.material.uniforms.uSunDir.value)
            .transformDirection(camera.matrixWorldInverse)
            .normalize();
        } else {
          this.material.uniforms.uSunDirView.value.copy(this.material.uniforms.uSunDir.value);
        }
      }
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
        const dw = Math.min(512, Math.max(256, Math.floor((width * pr) * 0.35)));
        const dh = Math.min(512, Math.max(256, Math.floor((height * pr) * 0.35)));
        if (this.depthTarget.width !== dw || this.depthTarget.height !== dh) {
          this.depthTarget.setSize(dw, dh);
        }
      }
    }

    captureSceneDepth(renderer, scene, camera) {
      if (!this.hasDepthTexture || !this.depthTarget || this._activeCount === 0) return;
      const prevVisible = this.points.visible;
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      const prevOverride = scene.overrideMaterial;

      this.points.visible = false;
      // 深度取得パスで4096pxシャドウマップが二重更新されるのを防ぎ、colorWrite:false 軽量マテリアルで高速キャプチャ
      renderer.shadowMap.autoUpdate = false;
      scene.overrideMaterial = this._depthOverrideMat;
      renderer.setRenderTarget(this.depthTarget);
      renderer.clear(true, true, false);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      scene.overrideMaterial = prevOverride;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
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

    emitJetPlume(dt, leftNozzleWorld, rightNozzleWorld, jetDirWorld, leftThrust, rightThrust, options) {
      const opts = options || {};
      const stageIndex = opts.stageIndex || 1;
      const boostActive = !!opts.boostActive;
      const isSpinout = !!opts.isSpinout;
      const hamsterVel = opts.hamsterVel || { x: 0, y: 0, z: 0 };

      this.lastPlumeCenterX = (leftNozzleWorld.x + rightNozzleWorld.x) * 0.5;
      this.lastPlumeCenterZ = (leftNozzleWorld.z + rightNozzleWorld.z) * 0.5;

      let smokeR = 0.90, smokeG = 0.89, smokeB = 0.87;
      if (stageIndex === 2) {
        smokeR = 0.86; smokeG = 0.92; smokeB = 0.98;
      } else if (stageIndex >= 3) {
        smokeR = 0.84; smokeG = 0.82; smokeB = 0.99;
      }
      if (boostActive) {
        smokeR = 0.98; smokeG = 0.90; smokeB = 0.72;
      }

      const emitOneNozzle = (pos, thrust, carryProp) => {
        let effectiveThrust = Math.max(0.0, Math.min(1.25, thrust));
        if (isSpinout) {
          effectiveThrust = 0.35;
        }
        const rate = effectiveThrust > 0.02
          ? (30.0 + effectiveThrust * 176.0 * (boostActive ? 1.24 : 1.0))
          : (opts.fuelEmpty ? 0.0 : 6.0);

        this[carryProp] += rate * dt;
        const count = Math.floor(this[carryProp]);
        this[carryProp] -= count;

        for (let n = 0; n < count; n++) {
          const frac = count > 1 ? n / count : 0.0;
          const speed = isSpinout
            ? (2.2 + Math.random() * 1.8)
            : (1.8 + effectiveThrust * 10.6 + (boostActive ? 3.2 : 0.0)) * (0.85 + Math.random() * 0.32);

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
            : (0.48 + effectiveThrust * 0.58 + Math.random() * 0.24);
          const heat = isSpinout
            ? 0.0
            : (effectiveThrust > 0.04 ? Math.min(1.0, 0.45 + effectiveThrust * 0.72) : 0.12);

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
      let groundY = 0.05;
      let cloudFloorY = -999.0;
      if (envState) {
        if (typeof envState.groundY === 'number') {
          groundY = envState.groundY;
          this.material.uniforms.uGroundY.value = groundY;
        }
        if (typeof envState.cloudFloorY === 'number') {
          cloudFloorY = envState.cloudFloorY;
          this.material.uniforms.uCloudFloorY.value = cloudFloorY;
        }
        if (envState.sunDirWorld) {
          this.setSunDirection(envState.sunDirWorld, envState.camera);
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

        const drag = Math.max(0.0, 1.0 - dt * 2.4);
        const curlPhase = this.time * 4.2 + i * 0.37;
        this.velocities[i3] = this.velocities[i3] * drag + Math.sin(curlPhase) * 1.45 * dt;
        this.velocities[i3 + 1] = this.velocities[i3 + 1] * drag + (0.85 + age * 1.4) * dt;
        this.velocities[i3 + 2] = this.velocities[i3 + 2] * drag + Math.cos(curlPhase * 0.83) * 1.45 * dt;

        let nx = this.positions[i3] + this.velocities[i3] * dt;
        let ny = this.positions[i3 + 1] + this.velocities[i3 + 1] * dt;
        let nz = this.positions[i3 + 2] + this.velocities[i3 + 2] * dt;

        const onPad = (Math.hypot(nx, nz) < 3.45);
        const deckSurfaceY = onPad ? Math.max(groundY, 0.36) : groundY;
        let hitFloorY = null;

        if (ny < deckSurfaceY + 0.38 && ny > deckSurfaceY - 0.35 && this.velocities[i3 + 1] < 0.2) {
          hitFloorY = deckSurfaceY;
        } else if (cloudFloorY > -500.0 && ny < cloudFloorY + 0.38 && ny > cloudFloorY - 0.30 && this.velocities[i3 + 1] < 0.2) {
          hitFloorY = cloudFloorY;
        }

        if (hitFloorY !== null) {
          const proximity = Math.max(0.0, Math.min(1.0, 1.0 - (ny - hitFloorY) / 0.38));
          const downSpeed = Math.max(0.0, -this.velocities[i3 + 1]);
          this.velocities[i3 + 1] *= Math.max(0.0, 1.0 - dt * 14.0 * (0.4 + proximity));
          if (ny < hitFloorY + 0.08) {
            ny = hitFloorY + 0.08;
            this.velocities[i3 + 1] = Math.max(0.05, this.velocities[i3 + 1]);
          }

          let rx = nx - this.lastPlumeCenterX;
          let rz = nz - this.lastPlumeCenterZ;
          let rLen = Math.hypot(rx, rz);
          if (rLen < 0.02) {
            const rndAng = i * 2.39996 + this.time;
            rx = Math.cos(rndAng);
            rz = Math.sin(rndAng);
            rLen = 1.0;
          }
          const push = (2.8 + downSpeed * 0.72) * proximity * dt * 4.2;
          this.velocities[i3] += (rx / rLen) * push;
          this.velocities[i3 + 2] += (rz / rLen) * push;
          this.growRates[i] = Math.min(3.6, this.growRates[i] + proximity * dt * 1.4);
        }

        this.positions[i3] = nx;
        this.positions[i3 + 1] = ny;
        this.positions[i3 + 2] = nz;

        this.sizes[i] = this.baseSizes[i] * (1.0 + age * this.growRates[i]);
        this.rotations[i] += this.spinRates[i] * dt;
      }

      this._activeCount = activeCount;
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
