/**
 * にんじゃ エアホッケー — Three.js r128 3D空間・メッシュ・照明・動的透視カメラ構築 v2 (js/world.js)
 *
 * 【v2 3Dビジュアル全面刷新】
 * 1. カメラ構図＆手前忍者の大円盾ストライカー：
 *    - カメラ基準 (0, 7.6, 16.6) -> 注視 (0, 1.35, -0.9), fov 51。手前最引き z=7.15 でも一切画面下端で切れない。
 *    - ストライカーを本朱漆段付きリング(#c82e24)・浅葱布パッド(#1b8a94)・鍛造青銅リム・八方鋲・8本彫刻導溝・
 *      蓮華座ベゼル多面体チャクラコア（待機中も2.2s周期呼吸発光）・組紐グリップを握る手前忍者の青銅手甲と両手へ刷新。
 * 2. プロシージャルIBL（PMREM環境マップ）＆明暗ダイナミックレンジ＆形状適合AO：
 *    - Equirectangular環境テクスチャ(512×256)から PMREMGenerator で scene.environment を生成し、金属・水面・磨き檜床・
 *      結晶外殻に真の角度依存フレネル反射を付与。
 *    - hemiLight 0.34 で竹林奥・堀底・軒下に深い暗部(L<0.08)を確保し、斜光キーライト(-16.5, 11.8, -5.8, shadow ±24m)と
 *      寒色リム光・道場中央暖色プール光で劇的な明暗勾配を構築。角丸長方形SDF接触影(contactAORect)で矩形構造物を密着接地。
 * 3. 対戦場檜床の法線分類UV・ゴール受け敷居溝(-0.22m)・青銅隅金具。
 * 4. 3層チャクラ玉（風手裏剣コア＋螺旋フルーティング半透明結晶シェル＋常時表示の経絡リング＆種火粒＋チャージ共鳴予兆）。
 * 5. 外庭3段階立体ゾーニング（深堀底-0.82m/水面-0.46m → 延石縁石と白川砂枯山水-0.54m＆千鳥飛石 → 隆起する杉苔築山+0.35〜1.45m）。
 * 6. 脱クローン竹林（節膨らみ＋自然反り3種の竹幹 × 笹葉スプレイ房280個 × 筍・苔石 × 視線の抜けを備えた14株立ち3層配置）。
 * 7. 5段階の奥行き空間（前景置石・フレーム竹 → 道場 → 旗・礎石付き大鳥居・八稜鏡手裏剣メダリオン →
 *    石造り反り太鼓橋・白壁土塀・木桟障子が灯る入母屋本堂・火の見隅櫓・夕靄リボン → 3層連山 → 夕雲と三日月の宵空）。
 */
(function (root, factory) {
  root.NinjaWorld = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function hash1(n) {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return s - Math.floor(s);
  }

  /**
   * 複数の BufferGeometry を単一ジオメトリへ結合する軽量ヘルパー（r128単体対応）
   */
  function mergeSimpleGeometries(geos) {
    const nonIdx = [];
    let totalVerts = 0;
    for (let i = 0; i < geos.length; i++) {
      const g = geos[i].index ? geos[i].toNonIndexed() : geos[i];
      if (!g.attributes.normal) g.computeVertexNormals();
      nonIdx.push(g);
      totalVerts += g.attributes.position.count;
    }
    const pos = new Float32Array(totalVerts * 3);
    const norm = new Float32Array(totalVerts * 3);
    const uv = new Float32Array(totalVerts * 2);
    let vOffset = 0;
    for (let i = 0; i < nonIdx.length; i++) {
      const g = nonIdx[i];
      const pA = g.attributes.position.array;
      const nA = g.attributes.normal.array;
      const uAttr = g.attributes.uv;
      pos.set(pA, vOffset * 3);
      norm.set(nA, vOffset * 3);
      if (uAttr) {
        uv.set(uAttr.array, vOffset * 2);
      }
      vOffset += g.attributes.position.count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return out;
  }

  /**
   * 角丸長方形の THREE.Path / THREE.Shape を作成
   */
  function writeRoundedRectPath(path, w, h, r, cx, cy) {
    const ox = cx || 0;
    const oy = cy || 0;
    const hw = w * 0.5;
    const hh = h * 0.5;
    const cr = Math.min(r, hw * 0.48, hh * 0.48);

    path.moveTo(ox - hw + cr, oy - hh);
    path.lineTo(ox + hw - cr, oy - hh);
    path.quadraticCurveTo(ox + hw, oy - hh, ox + hw, oy - hh + cr);
    path.lineTo(ox + hw, oy + hh - cr);
    path.quadraticCurveTo(ox + hw, oy + hh, ox + hw - cr, oy + hh);
    path.lineTo(ox - hw + cr, oy + hh);
    path.quadraticCurveTo(ox - hw, oy + hh, ox - hw, oy + hh - cr);
    path.lineTo(ox - hw, oy - hh + cr);
    path.quadraticCurveTo(ox - hw, oy - hh, ox - hw + cr, oy - hh);
    return path;
  }

  function createRoundedRectShape(w, h, r, cx, cy) {
    return writeRoundedRectPath(new THREE.Shape(), w, h, r, cx, cy);
  }

  function createHollowRoundedRectShape(outerW, outerH, outerR, innerW, innerH, innerR) {
    const shape = createRoundedRectShape(outerW, outerH, outerR, 0, 0);
    const hole = writeRoundedRectPath(new THREE.Path(), innerW, innerH, innerR, 0, 0);
    shape.holes.push(hole);
    return shape;
  }

  /**
   * 星形・手裏剣形・八稜鏡形の THREE.Shape ヘルパー
   */
  function createStarShape(pointsCount, outerR, innerR) {
    const shape = new THREE.Shape();
    const total = pointsCount * 2;
    for (let i = 0; i < total; i++) {
      const ang = (i * Math.PI) / pointsCount - Math.PI * 0.5;
      const rad = i % 2 === 0 ? outerR : innerR;
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    return shape;
  }

  function createCurvedWindShurikenShape(outerR, hubR) {
    const shape = new THREE.Shape();
    const blades = 4;
    for (let i = 0; i < blades; i++) {
      const a0 = (i * Math.PI * 2) / blades;
      const aMid = a0 + 0.34;
      const aTip = a0 + 0.22;
      const aBack = a0 + (Math.PI * 2) / blades;
      const ix = Math.cos(a0) * hubR;
      const iy = Math.sin(a0) * hubR;
      const cx1 = Math.cos(aMid) * outerR * 0.74;
      const cy1 = Math.sin(aMid) * outerR * 0.74;
      const tx = Math.cos(aTip) * outerR;
      const ty = Math.sin(aTip) * outerR;
      const cx2 = Math.cos(a0 + 0.72) * hubR * 1.35;
      const cy2 = Math.sin(a0 + 0.72) * hubR * 1.35;
      const nx = Math.cos(aBack) * hubR;
      const ny = Math.sin(aBack) * hubR;
      if (i === 0) shape.moveTo(ix, iy);
      shape.quadraticCurveTo(cx1, cy1, tx, ty);
      shape.quadraticCurveTo(cx2, cy2, nx, ny);
    }
    shape.closePath();
    return shape;
  }

  function createEightLobedMirrorShape(outerR, valleyR) {
    const shape = new THREE.Shape();
    const lobes = 8;
    for (let i = 0; i < lobes; i++) {
      const a0 = (i * Math.PI * 2) / lobes;
      const aMid = a0 + Math.PI / lobes;
      const a1 = ((i + 1) * Math.PI * 2) / lobes;
      const vx0 = Math.cos(a0) * valleyR;
      const vy0 = Math.sin(a0) * valleyR;
      const px = Math.cos(aMid) * outerR;
      const py = Math.sin(aMid) * outerR;
      const vx1 = Math.cos(a1) * valleyR;
      const vy1 = Math.sin(a1) * valleyR;
      if (i === 0) shape.moveTo(vx0, vy0);
      shape.quadraticCurveTo(px, py, vx1, vy1);
    }
    shape.closePath();
    return shape;
  }

  /**
   * PMREM IBL用 Equirectangular 環境マップテクスチャ生成（512×256 LDR sRGB）
   * r128 の RGBE 透明ブレンドオーバーフローを回避しつつ、天頂群青・地平茜琥珀・四方提灯暖色・地面暗褐色を焼き込む。
   */
  function createIBLCanvasTexture() {
    const w = 512;
    const h = 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    // 基本空地グラデーション（y=128 が地平線）
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#142048');
    grad.addColorStop(0.30, '#202d5c');
    grad.addColorStop(0.44, '#8b3e4c');
    grad.addColorStop(0.49, '#d46a34');
    grad.addColorStop(0.505, '#ff9e4a');
    grad.addColorStop(0.54, '#3c2414');
    grad.addColorStop(0.70, '#1e130b');
    grad.addColorStop(1.0, '#0f0906');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 斜め奥夕日方向の強い琥珀ローブ（sunLight 方位 (-16.5, 11.8, -5.8) に整合）
    const sunGlow = ctx.createRadialGradient(w * 0.31, h * 0.44, 4, w * 0.31, h * 0.46, w * 0.24);
    sunGlow.addColorStop(0.0, 'rgba(255, 198, 118, 0.85)');
    sunGlow.addColorStop(0.45, 'rgba(255, 146, 68, 0.42)');
    sunGlow.addColorStop(1.0, 'rgba(212, 106, 52, 0.0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);

    // 道場四方の暖色提灯バウンスローブ (#ff8c2e)
    const lanternAzimuths = [0.14, 0.38, 0.64, 0.88];
    for (let i = 0; i < lanternAzimuths.length; i++) {
      const lx = w * lanternAzimuths[i];
      const ly = h * 0.51;
      const lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, w * 0.09);
      lg.addColorStop(0.0, 'rgba(255, 148, 52, 0.52)');
      lg.addColorStop(1.0, 'rgba(255, 140, 46, 0.0)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, w, h);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 空グラデーションドーム用プロシージャルテクスチャ（2048×1024）
   * SphereGeometry(185, 48, 32) の極角仕様（0.50 = 地平線 Y=0、0.0〜0.50 = 地上の上空半球）に厳密準拠。
   * 棚引く薄茜色の夕雲帯と、上空 (z=-170, x=+38, y=+21.2 -> ndcY≈+0.92) に輝く宵の三日月を描画。
   */
  function createSkyDomeTexture() {
    const w = 2048;
    const h = 1024;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.00, '#070b1c');
    grad.addColorStop(0.26, '#121e46');
    grad.addColorStop(0.38, '#2d2f66');
    grad.addColorStop(0.44, '#7d354d');
    grad.addColorStop(0.485, '#d46834');
    grad.addColorStop(0.505, '#e88c46');
    grad.addColorStop(0.56, '#1a1829');
    grad.addColorStop(1.00, '#0d0f1c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 夕日側（左奥方位）の茜空グロー
    const westSun = ctx.createRadialGradient(w * 0.69, h * 0.485, 10, w * 0.69, h * 0.485, w * 0.22);
    westSun.addColorStop(0.0, 'rgba(255, 174, 92, 0.48)');
    westSun.addColorStop(0.5, 'rgba(228, 108, 62, 0.22)');
    westSun.addColorStop(1.0, 'rgba(125, 53, 77, 0.0)');
    ctx.fillStyle = westSun;
    ctx.fillRect(0, 0, w, h);

    // 上空の微かな一番星・宵星（上部夜藍〜群青帯）
    for (let s = 0; s < 55; s++) {
      const sx = hash1(s * 3.1 + 1.7) * w;
      const sy = (0.14 + hash1(s * 5.7 + 2.3) * 0.25) * h;
      const sr = 0.8 + hash1(s * 7.3) * 1.3;
      const sa = 0.18 + hash1(s * 11.1) * 0.42;
      ctx.fillStyle = 'rgba(235, 240, 255, ' + sa.toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 棚引く薄茜色・菫色の夕雲帯（地平線直上〜連山背後の v = 0.405..0.485）
    const cloudBands = [
      { u: 0.73, v: 0.432, rw: 0.11, rh: 0.0085, col: 'rgba(228, 118, 86, 0.34)' },
      { u: 0.78, v: 0.452, rw: 0.14, rh: 0.010, col: 'rgba(244, 148, 88, 0.38)' },
      { u: 0.66, v: 0.446, rw: 0.12, rh: 0.009, col: 'rgba(196, 88, 92, 0.32)' },
      { u: 0.83, v: 0.422, rw: 0.09, rh: 0.007, col: 'rgba(154, 78, 108, 0.28)' },
      { u: 0.61, v: 0.466, rw: 0.15, rh: 0.011, col: 'rgba(246, 158, 88, 0.36)' },
      { u: 0.74, v: 0.472, rw: 0.17, rh: 0.009, col: 'rgba(252, 174, 96, 0.34)' }
    ];
    for (let i = 0; i < cloudBands.length; i++) {
      const cb = cloudBands[i];
      const cx = cb.u * w;
      const cy = cb.v * h;
      const rx = cb.rw * w;
      const ry = cb.rh * h;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const cg = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
      cg.addColorStop(0.0, cb.col);
      cg.addColorStop(0.58, cb.col.replace(/0\.\d+\)/, '0.16)'));
      cg.addColorStop(1.0, 'rgba(125, 53, 77, 0.0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 宵の三日月（ワールド方向 x=+38, y=+21.2, z=-170 -> u=0.715, v=0.461 -> ndcY≈+0.92）
    const moonX = w * 0.715;
    const moonY = h * 0.456;
    const moonR = 17.5;

    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.4, moonX, moonY, moonR * 4.2);
    halo.addColorStop(0.0, 'rgba(255, 236, 186, 0.42)');
    halo.addColorStop(0.38, 'rgba(255, 198, 136, 0.16)');
    halo.addColorStop(1.0, 'rgba(180, 110, 120, 0.0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 4.2, 0, Math.PI * 2);
    ctx.fill();

    // オフスクリーンキャンバスでシャープな三日月シルエットを切り抜いて合成
    const mc = document.createElement('canvas');
    mc.width = 96;
    mc.height = 96;
    const mctx = mc.getContext('2d');
    mctx.fillStyle = '#fff5d6';
    mctx.beginPath();
    mctx.arc(48, 48, moonR, 0, Math.PI * 2);
    mctx.fill();
    mctx.globalCompositeOperation = 'destination-out';
    mctx.beginPath();
    mctx.arc(48 - moonR * 0.46, 48 - moonR * 0.24, moonR * 0.90, 0, Math.PI * 2);
    mctx.fill();
    ctx.drawImage(mc, moonX - 48, moonY - 48);

    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 全36マテリアルを一元生成（末尾のマテリアル対応表と1対1完全一致）
   */
  function createMaterialRegistry(tex) {
    const skyTex = createSkyDomeTexture();

    // 第2層：チャクラ玉の半透明風結晶アウターシェル（視線角フレネルリム発光付き）
    const crystalShellMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x0b3564),
      bumpMap: tex.energyOrb.bumpMap,
      bumpScale: 0.026,
      roughnessMap: tex.energyOrb.roughnessMap,
      roughness: 0.08,
      metalness: 0.05,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.36,
      depthWrite: false
    });
    crystalShellMat.userData.rimUniforms = {
      uRimColor: { value: new THREE.Color(0x36dcff) },
      uRimStrength: { value: 1.42 }
    };
    crystalShellMat.onBeforeCompile = function (shader) {
      shader.uniforms.uRimColor = crystalShellMat.userData.rimUniforms.uRimColor;
      shader.uniforms.uRimStrength = crystalShellMat.userData.rimUniforms.uRimStrength;
      shader.fragmentShader =
        'uniform vec3 uRimColor;\nuniform float uRimStrength;\n' +
        shader.fragmentShader.replace(
          '#include <tonemapping_fragment>',
          [
            'float fresnelNdotV = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);',
            'float fresnelRim = pow(1.0 - fresnelNdotV, 2.6);',
            'gl_FragColor.rgb += uRimColor * (fresnelRim * uRimStrength);',
            'gl_FragColor.a = clamp(gl_FragColor.a + fresnelRim * 0.52, 0.0, 0.94);',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    return {
      // 01. 道場檜縁甲板＋欅外周框（主役地面 1024×1024）
      mat_01_hinokiFloor: new THREE.MeshStandardMaterial({
        map: tex.hinokiFloor.map,
        bumpMap: tex.hinokiFloor.bumpMap,
        bumpScale: 0.028,
        roughnessMap: tex.hinokiFloor.roughnessMap,
        roughness: 1.0,
        metalness: 0.04,
        envMapIntensity: 0.72
      }),
      // 02. 枯山水・白川砂の中庭（1024×1024, 2.0mタイリング）
      mat_02_karesansuiGravel: new THREE.MeshStandardMaterial({
        map: tex.karesansuiGravel.map,
        bumpMap: tex.karesansuiGravel.bumpMap,
        bumpScale: 0.072,
        roughnessMap: tex.karesansuiGravel.roughnessMap,
        roughness: 1.0,
        metalness: 0.0,
        envMapIntensity: 0.26
      }),
      // 03. 道場木枠レール・柱梁・鳥居・変わり身丸太樹皮（古木 512×512）
      mat_03_darkTimber: new THREE.MeshStandardMaterial({
        map: tex.darkTimber.map,
        bumpMap: tex.darkTimber.bumpMap,
        bumpScale: 0.055,
        roughnessMap: tex.darkTimber.roughnessMap,
        roughness: 0.82,
        metalness: 0.04,
        envMapIntensity: 0.42
      }),
      // 04. 城郭石垣・延石・太鼓橋・石灯籠・飛石（石材 512×512）
      mat_04_stoneMasonry: new THREE.MeshStandardMaterial({
        map: tex.stoneMasonry.map,
        bumpMap: tex.stoneMasonry.bumpMap,
        bumpScale: 0.08,
        roughnessMap: tex.stoneMasonry.roughnessMap,
        roughness: 0.90,
        metalness: 0.02,
        envMapIntensity: 0.28
      }),
      // 05. 深堀の水面（鏡面フレネル反射 512×512）
      mat_05_waterMoat: new THREE.MeshStandardMaterial({
        map: tex.waterRipple.map,
        bumpMap: tex.waterRipple.bumpMap,
        bumpScale: 0.032,
        roughnessMap: tex.waterRipple.roughnessMap,
        roughness: 0.72,
        metalness: 0.08,
        envMapIntensity: 1.25,
        transparent: true,
        opacity: 0.86
      }),
      // 06. 相手忍者の藍染め装束（織布 512×512）
      mat_06_clothOpponentIndigo: new THREE.MeshStandardMaterial({
        map: tex.clothIndigo.map,
        bumpMap: tex.clothIndigo.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.clothIndigo.roughnessMap,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.28
      }),
      // 07. 自陣ストライカー内周布パッド・手前忍者袖の浅葱青緑装束（織布 512×512）
      mat_07_clothPlayerTeal: new THREE.MeshStandardMaterial({
        map: tex.clothPlayerTeal.map,
        bumpMap: tex.clothPlayerTeal.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.clothPlayerTeal.roughnessMap,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.34
      }),
      // 08. 鉢巻・手首帯・房飾りの茜朱布（織布 512×512）
      mat_08_clothCrimsonAccent: new THREE.MeshStandardMaterial({
        map: tex.clothCrimson.map,
        bumpMap: tex.clothCrimson.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.clothCrimson.roughnessMap,
        roughness: 0.80,
        metalness: 0.02,
        envMapIntensity: 0.32
      }),
      // 09. 忍者の顔肌・手指・丸太木口用の暖色素材（512×512）
      mat_09_clothNinjaSkin: new THREE.MeshStandardMaterial({
        map: tex.clothSkin.map,
        bumpMap: tex.clothSkin.bumpMap,
        bumpScale: 0.015,
        roughnessMap: tex.clothSkin.roughnessMap,
        roughness: 0.74,
        metalness: 0.0,
        envMapIntensity: 0.28
      }),
      // 10. 通常ゴールのぼり旗（藍色渦巻き織布 512×512）
      mat_10_bannerNormal: new THREE.MeshStandardMaterial({
        map: tex.bannerNormal.map,
        bumpMap: tex.bannerNormal.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.bannerNormal.roughnessMap,
        roughness: 0.82,
        metalness: 0.02,
        envMapIntensity: 0.30,
        side: THREE.DoubleSide
      }),
      // 11. チャージ押し込みゴールのぼり旗（朱色大渦織布 512×512）
      mat_11_bannerCharge: new THREE.MeshStandardMaterial({
        map: tex.bannerCharge.map,
        bumpMap: tex.bannerCharge.bumpMap,
        bumpScale: 0.035,
        roughnessMap: tex.bannerCharge.roughnessMap,
        roughness: 0.78,
        metalness: 0.05,
        emissive: new THREE.Color(0x3a0c04),
        emissiveMap: tex.bannerCharge.map,
        emissiveIntensity: 0.35,
        envMapIntensity: 0.35,
        side: THREE.DoubleSide
      }),
      // 12. ジャストパリイゴールのぼり旗（金襴手裏剣紋織布 512×512）
      mat_12_bannerParry: new THREE.MeshStandardMaterial({
        map: tex.bannerParry.map,
        bumpMap: tex.bannerParry.bumpMap,
        bumpScale: 0.035,
        roughnessMap: tex.bannerParry.roughnessMap,
        roughness: 0.48,
        metalness: 0.38,
        emissive: new THREE.Color(0x523608),
        emissiveMap: tex.bannerParry.map,
        emissiveIntensity: 0.48,
        envMapIntensity: 0.65,
        side: THREE.DoubleSide
      }),
      // 13. ストライカー外周リム・手甲・隅金具・鋲の鍛造青銅（金属 512×512）
      mat_13_metalBronze: new THREE.MeshStandardMaterial({
        map: tex.metalBronze.map,
        bumpMap: tex.metalBronze.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.metalBronze.roughnessMap,
        metalnessMap: tex.metalBronze.metalnessMap,
        roughness: 0.38,
        metalness: 0.88,
        envMapIntensity: 1.15
      }),
      // 14. 本堂瓦屋根・土塀笠木・ゴール敷居溝・灯籠笠の黒鉄（金属 512×512）
      mat_14_metalDarkIron: new THREE.MeshStandardMaterial({
        map: tex.metalDarkIron.map,
        bumpMap: tex.metalDarkIron.bumpMap,
        bumpScale: 0.035,
        roughnessMap: tex.metalDarkIron.roughnessMap,
        metalnessMap: tex.metalDarkIron.metalnessMap,
        roughness: 0.44,
        metalness: 0.84,
        envMapIntensity: 1.15
      }),
      // 15. 竿頭宝珠・巡目八稜鏡手裏剣メダリオン・目回し星の鍍金黄金（金属 512×512）
      mat_15_metalGold: new THREE.MeshStandardMaterial({
        map: tex.metalGold.map,
        bumpMap: tex.metalGold.bumpMap,
        bumpScale: 0.025,
        roughnessMap: tex.metalGold.roughnessMap,
        metalnessMap: tex.metalGold.metalnessMap,
        roughness: 0.28,
        metalness: 0.92,
        emissive: new THREE.Color(0x3a2604),
        emissiveMap: tex.metalGold.map,
        emissiveIntensity: 0.34,
        envMapIntensity: 1.15
      }),
      // 16. 未点灯時の灯籠和紙火袋（種火の温もりが微かに透ける楮和紙 512×512）
      mat_16_washiUnlit: new THREE.MeshStandardMaterial({
        map: tex.washiPaper.map,
        bumpMap: tex.washiPaper.bumpMap,
        bumpScale: 0.02,
        roughnessMap: tex.washiPaper.roughnessMap,
        roughness: 0.84,
        metalness: 0.0,
        emissive: new THREE.Color(0x7a3410),
        emissiveMap: tex.washiPaper.emissiveMap,
        emissiveIntensity: 0.38,
        envMapIntensity: 0.25
      }),
      // 17. 点灯時の灯籠火袋・本堂障子和紙（中央が暖かく木枠際が締まる発光和紙 512×512）
      mat_17_washiLit: new THREE.MeshStandardMaterial({
        map: tex.washiPaper.map,
        bumpMap: tex.washiPaper.bumpMap,
        bumpScale: 0.02,
        roughnessMap: tex.washiPaper.roughnessMap,
        roughness: 0.65,
        metalness: 0.0,
        emissive: new THREE.Color(0xff922a),
        emissiveMap: tex.washiPaper.emissiveMap,
        emissiveIntensity: 1.25,
        envMapIntensity: 0.30
      }),
      // 18. 節付き湾曲竹3種の竹幹（維管束・蝋質艶 512×512, InstancedMesh色相ばらつき対応）
      mat_18_bambooStalk: new THREE.MeshStandardMaterial({
        map: tex.bamboo.map,
        bumpMap: tex.bamboo.bumpMap,
        bumpScale: 0.04,
        roughnessMap: tex.bamboo.roughnessMap,
        roughness: 0.68,
        metalness: 0.04,
        envMapIntensity: 0.65
      }),
      // 19. 笹葉の枝房スプレイ（披針形笹葉48枚アルファカットアウト 1024×1024）
      mat_19_bambooFoliage: new THREE.MeshStandardMaterial({
        map: tex.bambooLeafCluster.map,
        bumpMap: tex.bambooLeafCluster.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.bambooLeafCluster.roughnessMap,
        roughness: 0.88,
        metalness: 0.0,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(0x162b0c),
        emissiveIntensity: 0.32,
        envMapIntensity: 0.35
      }),
      // 20. チャクラ玉第1層：風手裏剣コア＆ストライカー中央多面体宝玉（高彩度プラズマ渦紋 512×512）
      mat_20_energyOrbCore: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x083d78),
        map: tex.energyOrb.map,
        bumpMap: tex.energyOrb.bumpMap,
        bumpScale: 0.024,
        roughnessMap: tex.energyOrb.roughnessMap,
        emissive: new THREE.Color(0x18c4ff),
        emissiveMap: tex.energyOrb.emissiveMap,
        emissiveIntensity: 1.05,
        roughness: 0.22,
        metalness: 0.16,
        envMapIntensity: 1.05
      }),
      // 21. チャクラ経絡リング・チャージ光輪・床3重紋様・灯籠炎（高彩度プラズマ渦紋 512×512）
      mat_21_energyAuraRing: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x10384e),
        map: tex.energyOrb.map,
        roughnessMap: tex.energyOrb.roughnessMap,
        emissive: new THREE.Color(0x28e2c4),
        emissiveMap: tex.energyOrb.emissiveMap,
        emissiveIntensity: 1.15,
        roughness: 0.24,
        metalness: 0.25,
        envMapIntensity: 0.95,
        transparent: true,
        opacity: 0.88
      }),
      // 22. パリイ受け流し波紋リング（512×512）
      mat_22_parryShockwave: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x0a2e46),
        map: tex.energyOrb.map,
        emissive: new THREE.Color(0x56f0ff),
        emissiveMap: tex.energyOrb.emissiveMap,
        emissiveIntensity: 1.55,
        roughness: 0.15,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
      // 23. 次ラリー召喚陣リング（512×512）
      mat_23_serveSummonRing: new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x0a2e46),
        map: tex.energyOrb.map,
        emissive: new THREE.Color(0x46c8ff),
        emissiveMap: tex.energyOrb.emissiveMap,
        emissiveIntensity: 1.35,
        roughness: 0.25,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
      // 24. 宵空グラデーション・夕雲・三日月天球ドーム（2048×1024）
      mat_24_skyGradientDome: new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        fog: false
      }),
      // 25. 3層遠景連山シルエット（石材凹凸 512×512, 層別大気色 Instanced/Color）
      mat_25_distantMountain: new THREE.MeshStandardMaterial({
        map: tex.stoneMasonry.map,
        bumpMap: tex.stoneMasonry.bumpMap,
        bumpScale: 0.08,
        roughnessMap: tex.stoneMasonry.roughnessMap,
        color: new THREE.Color(0xffffff),
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.18
      }),
      // 26. 円形放射 Contact AO 接触影（512×512, fog無効で遠景青白化を防止）
      mat_26_contactAO: new THREE.MeshBasicMaterial({
        map: tex.contactAO,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),
      // 27. 相手忍者の白目ドーム（和紙 512×512）
      mat_27_eyeWhite: new THREE.MeshStandardMaterial({
        map: tex.washiPaper.map,
        roughnessMap: tex.washiPaper.roughnessMap,
        color: new THREE.Color(0xfff8ec),
        roughness: 0.34,
        metalness: 0.0,
        envMapIntensity: 0.35
      }),
      // 28. 相手忍者の黒目瞳＆太眉用濃墨素材（黒鉄 512×512）
      mat_28_eyePupil: new THREE.MeshStandardMaterial({
        map: tex.metalDarkIron.map,
        roughnessMap: tex.metalDarkIron.roughnessMap,
        color: new THREE.Color(0x141722),
        roughness: 0.26,
        metalness: 0.32,
        envMapIntensity: 0.55
      }),
      // 29. 分化エフェクト粒子（閃光ダイヤ・和紙短冊吹雪・煙塊 512×512）
      mat_29_particleSpark: new THREE.MeshStandardMaterial({
        map: tex.energyOrb.map,
        emissive: new THREE.Color(0xffaa2b),
        emissiveMap: tex.energyOrb.emissiveMap,
        emissiveIntensity: 1.25,
        roughness: 0.35,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide
      }),
      // 30. 外周築山の杉苔・腐葉土・枯れ笹落ち葉林床（1024×1024, 3.6mタイリング）
      mat_30_forestMossSoil: new THREE.MeshStandardMaterial({
        map: tex.forestMossSoil.map,
        bumpMap: tex.forestMossSoil.bumpMap,
        bumpScale: 0.095,
        roughnessMap: tex.forestMossSoil.roughnessMap,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.25
      }),
      // 31. 自陣ストライカー円盾の本朱漆塗り面（#c82e24 艶漆仕上げ 512×512）
      mat_31_urushiVermilion: new THREE.MeshStandardMaterial({
        map: tex.urushiVermilion.map,
        bumpMap: tex.urushiVermilion.bumpMap,
        bumpScale: 0.018,
        roughnessMap: tex.urushiVermilion.roughnessMap,
        roughness: 0.26,
        metalness: 0.06,
        envMapIntensity: 0.95
      }),
      // 32. チャクラ玉第2層：透ける風結晶アウターシェル（螺旋フルーティング＋フレネル発光 512×512）
      mat_32_energyCrystalShell: crystalShellMat,
      // 33. 白壁土塀・火の見隅櫓の灰白漆喰壁（#9a9488 鏝仕上げ 512×512）
      mat_33_shikkuiPlaster: new THREE.MeshStandardMaterial({
        map: tex.shikkuiPlaster.map,
        bumpMap: tex.shikkuiPlaster.bumpMap,
        bumpScale: 0.04,
        roughnessMap: tex.shikkuiPlaster.roughnessMap,
        roughness: 0.90,
        metalness: 0.0,
        envMapIntensity: 0.25
      }),
      // 34. 角丸長方形SDFベースの形状適合型 Contact AO（512×512）
      mat_34_contactAORect: new THREE.MeshBasicMaterial({
        map: tex.contactAORect,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),
      // 35. 竹林株元の筍（タケノコ）竹皮素材（512×512）
      mat_35_takenokoHusk: new THREE.MeshStandardMaterial({
        map: tex.takenokoHusk.map,
        bumpMap: tex.takenokoHusk.bumpMap,
        bumpScale: 0.045,
        roughnessMap: tex.takenokoHusk.roughnessMap,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.28
      }),
      // 36. 中景竹林・本堂足元の夕靄リボン（512×256 RGBA）
      mat_36_eveningMist: new THREE.MeshBasicMaterial({
        map: tex.mistRibbon,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide
      })
    };
  }

  /**
   * 接触影（円形 / 矩形SDF Contact AO）メッシュを配置するヘルパー
   */
  function addContactAOMesh(parent, matAO, x, y, z, scaleX, scaleZ, opacity) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI * 0.5);
    const mat = opacity !== undefined ? matAO.clone() : matAO;
    if (opacity !== undefined) mat.opacity = opacity;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(scaleX, 1, scaleZ);
    mesh.renderOrder = 1;
    parent.add(mesh);
    return mesh;
  }

  /**
   * 外周杉苔築山（つきやま）の解析的地形高さ関数 getTsukiyamaHeight(x, z)
   * - 白川砂中庭・水堀の内部は y = -0.96m に沈めて干渉を完全排除
   * - 奥の本堂・土塀境内回廊は平坦な基壇面を保持
   * - r = 14.8〜32m の外周で y = +0.35〜+1.45m の自然な築山マウンドを形成
   */
  function getCourtyardSignedDist(x, z) {
    const qx = Math.abs(x) - (14.6 - 3.2);
    const qz = Math.abs(z + 1.0) - (13.6 - 3.2);
    const ox = qx > 0 ? qx : 0;
    const oz = qz > 0 ? qz : 0;
    return Math.sqrt(ox * ox + oz * oz) + Math.min(Math.max(qx, qz), 0) - 3.2;
  }

  function getTsukiyamaHeight(x, z) {
    const dCourt = getCourtyardSignedDist(x, z);
    if (dCourt < -0.15) {
      return -0.96;
    }

    // 奥の道場母屋（本堂）境内敷地は穏やかな平坦面 (-0.50m) に抑える
    const templeCorridor =
      (1.0 - smoothstep(6.2, 9.6, Math.abs(x))) *
      smoothstep(-25.5, -22.0, z) *
      (1.0 - smoothstep(-15.5, -13.5, z));

    const rise = smoothstep(-0.15, 4.6, dCourt);
    const farTaper = 1.0 - 0.58 * smoothstep(23.0, 56.0, dCourt);

    const waveA = Math.sin(x * 0.18 + 0.7) * Math.cos(z * 0.16 - 0.4) * 0.5 + 0.5;
    const waveB = Math.cos((x - z) * 0.13 + 1.1) * 0.5 + 0.5;
    const mound = 0.42 + waveA * 0.66 + waveB * 0.36; // 0.42 .. 1.44m

    const rawY = -0.56 + rise * farTaper * (0.54 + mound);
    return lerp(rawY, -0.50, templeCorridor * 0.92);
  }

  /**
   * 変わり身丸太（回転体 LatheGeometry ＋ 縄巻き ＋ 双葉 ExtrudeGeometry）
   */
  function buildSubstitutionLog(mats) {
    const group = new THREE.Group();

    const pts = [
      new THREE.Vector2(0.0, -0.62),
      new THREE.Vector2(0.38, -0.60),
      new THREE.Vector2(0.44, -0.35),
      new THREE.Vector2(0.41, 0.0),
      new THREE.Vector2(0.45, 0.38),
      new THREE.Vector2(0.39, 0.60),
      new THREE.Vector2(0.0, 0.62)
    ];
    const logGeo = new THREE.LatheGeometry(pts, 28);
    logGeo.rotateZ(Math.PI * 0.22);
    const logMesh = new THREE.Mesh(logGeo, mats.mat_03_darkTimber);
    logMesh.position.y = 0.52;
    logMesh.castShadow = true;
    logMesh.receiveShadow = true;
    group.add(logMesh);

    // 木口の年輪断面
    const capPts = [
      new THREE.Vector2(0.0, 0.03),
      new THREE.Vector2(0.34, 0.025),
      new THREE.Vector2(0.36, 0.0),
      new THREE.Vector2(0.0, 0.0)
    ];
    const capGeo = new THREE.LatheGeometry(capPts, 24);
    capGeo.rotateZ(Math.PI * 0.22);
    const capTop = new THREE.Mesh(capGeo, mats.mat_09_clothNinjaSkin);
    capTop.position.set(-0.39, 0.99, 0);
    group.add(capTop);

    // 頭頂から生えたコミカルな若葉2枚（alphaTest切れのないソリッド青竹面）
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(0.18, 0.16, 0.0, 0.38);
    leafShape.quadraticCurveTo(-0.18, 0.16, 0, 0);
    const leafGeo = new THREE.ExtrudeGeometry(leafShape, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 3
    });

    const sproutMat = new THREE.InstancedMesh(leafGeo, mats.mat_18_bambooStalk, 2);
    const d = new THREE.Object3D();
    d.position.set(-0.08, 0.95, 0.05);
    d.rotation.set(0, 0, 0.48);
    d.updateMatrix();
    sproutMat.setMatrixAt(0, d.matrix);
    sproutMat.setColorAt(0, new THREE.Color(0x68bd44));

    d.position.set(-0.02, 0.95, -0.04);
    d.rotation.set(0, 0.5, -0.42);
    d.updateMatrix();
    sproutMat.setMatrixAt(1, d.matrix);
    sproutMat.setColorAt(1, new THREE.Color(0x58ab38));
    sproutMat.instanceMatrix.needsUpdate = true;
    sproutMat.instanceColor.needsUpdate = true;
    sproutMat.castShadow = true;
    group.add(sproutMat);

    addContactAOMesh(group, mats.mat_26_contactAO, 0, 0.015, 0, 1.5, 1.2);
    group.visible = false;
    return group;
  }

  /**
   * 相手コミカル忍者の高密度3Dモデル構築（v2 改善版）
   * - 布の重なり襟巻きマフラー＋肩当て袖フラップ
   * - 額の曲面に沿った面取り金属額当てプレート＋鋲2個
   * - 状態連動で角度が変わる立体太眉メッシュ2本＋瞼リム
   * - 足首脚絆（きゃはん）付きの地下足袋シルエット
   * - 衣服・頭部は castShadow=true, receiveShadow=false でシャドウアクネ黒ずみを防止＋足元濃淡2重接地AO
   */
  function buildComicalOpponentNinja(mats) {
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // ぽっちゃり丸っこい忍者胴体（LatheGeometry 32分割）
    const torsoPts = [
      new THREE.Vector2(0.0, 0.20),
      new THREE.Vector2(0.45, 0.24),
      new THREE.Vector2(0.64, 0.54),
      new THREE.Vector2(0.61, 0.94),
      new THREE.Vector2(0.45, 1.25),
      new THREE.Vector2(0.0, 1.30)
    ];
    const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 32), mats.mat_06_clothOpponentIndigo);
    torso.castShadow = true;
    torso.receiveShadow = false;
    bodyPivot.add(torso);

    // 首元の布の重なり襟巻きマフラー（2段重なりトーラス＋結び垂れ）
    const scarfLower = new THREE.Mesh(
      new THREE.TorusGeometry(0.41, 0.105, 16, 36),
      mats.mat_08_clothCrimsonAccent
    );
    scarfLower.rotation.set(Math.PI * 0.52, 0.08, 0.05);
    scarfLower.position.set(0, 1.26, 0.03);
    scarfLower.castShadow = true;
    scarfLower.receiveShadow = false;
    bodyPivot.add(scarfLower);

    const scarfUpper = new THREE.Mesh(
      new THREE.TorusGeometry(0.38, 0.085, 14, 32),
      mats.mat_06_clothOpponentIndigo
    );
    scarfUpper.rotation.set(Math.PI * 0.48, -0.1, -0.06);
    scarfUpper.position.set(0, 1.34, 0.02);
    scarfUpper.castShadow = true;
    scarfUpper.receiveShadow = false;
    bodyPivot.add(scarfUpper);

    // 左右の曲面肩当て袖（ExtrudeGeometry 面取りフラップ）
    const flapShape = createRoundedRectShape(0.36, 0.30, 0.09);
    const flapGeo = new THREE.ExtrudeGeometry(flapShape, {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 3
    });
    for (let s = -1; s <= 1; s += 2) {
      const shoulderFlap = new THREE.Mesh(flapGeo, mats.mat_06_clothOpponentIndigo);
      shoulderFlap.position.set(s * 0.56, 1.12, 0.04);
      shoulderFlap.rotation.set(0.12, s * 0.38, -s * 0.62);
      shoulderFlap.castShadow = true;
      shoulderFlap.receiveShadow = false;
      bodyPivot.add(shoulderFlap);
    }

    // 茜色の腰帯＋結び目
    const beltGeo = new THREE.TorusGeometry(0.60, 0.085, 16, 36);
    beltGeo.rotateX(Math.PI * 0.5);
    const belt = new THREE.Mesh(beltGeo, mats.mat_08_clothCrimsonAccent);
    belt.position.y = 0.62;
    belt.castShadow = true;
    belt.receiveShadow = false;
    bodyPivot.add(belt);

    // 胸元の面取り八角手裏剣紋プレート（素の円柱を廃止）
    const chestOct = createEightLobedMirrorShape(0.20, 0.175);
    const chestPlate = new THREE.Mesh(
      new THREE.ExtrudeGeometry(chestOct, {
        depth: 0.04,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 2
      }),
      mats.mat_13_metalBronze
    );
    chestPlate.position.set(0, 0.93, 0.58);
    chestPlate.rotation.x = -0.12;
    bodyPivot.add(chestPlate);

    // 頭巾ヘッドグループ
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.68, 0.03);
    bodyPivot.add(headGroup);

    const headGeo = new THREE.SphereGeometry(0.50, 36, 28);
    headGeo.scale(1.03, 0.98, 1.0);
    const headMesh = new THREE.Mesh(headGeo, mats.mat_06_clothOpponentIndigo);
    headMesh.castShadow = true;
    headMesh.receiveShadow = false;
    headGroup.add(headMesh);

    // 頭巾の目出し窓（暖色肌＋上下の布折り返し縁）
    const faceOpeningGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.25, 28, 1, false, -0.78, 1.56);
    const faceOpening = new THREE.Mesh(faceOpeningGeo, mats.mat_09_clothNinjaSkin);
    faceOpening.position.set(0, 0.03, 0.14);
    faceOpening.receiveShadow = false;
    headGroup.add(faceOpening);

    const maskTrimCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.34, -0.07, 0.36),
      new THREE.Vector3(0.0, -0.10, 0.49),
      new THREE.Vector3(0.34, -0.07, 0.36)
    ]);
    const maskTrim = new THREE.Mesh(
      new THREE.TubeGeometry(maskTrimCurve, 16, 0.042, 10, false),
      mats.mat_06_clothOpponentIndigo
    );
    headGroup.add(maskTrim);

    // コミカルな両目（瞼トリム付きで素の球感を解消）
    const eyeWhiteGeo = new THREE.SphereGeometry(0.122, 24, 18);
    const pupilGeo = new THREE.SphereGeometry(0.066, 20, 16);

    function makeEye(sign) {
      const eyeGrp = new THREE.Group();
      eyeGrp.position.set(sign * 0.165, 0.05, 0.45);
      const white = new THREE.Mesh(eyeWhiteGeo, mats.mat_27_eyeWhite);
      white.scale.set(1.0, 1.12, 0.62);
      const pupil = new THREE.Mesh(pupilGeo, mats.mat_28_eyePupil);
      pupil.scale.set(1.0, 1.05, 0.65);
      pupil.position.set(-sign * 0.02, 0.0, 0.062);
      eyeGrp.add(white, pupil);
      return eyeGrp;
    }
    const leftEye = makeEye(-1);
    const rightEye = makeEye(1);
    headGroup.add(leftEye, rightEye);

    // 立体的な太眉メッシュ2本（状態に応じて角度がリアルタイム連動）
    const browShape = createRoundedRectShape(0.21, 0.062, 0.026);
    const browGeo = new THREE.ExtrudeGeometry(browShape, {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.014,
      bevelSegments: 2
    });
    browGeo.center();

    const leftBrow = new THREE.Mesh(browGeo, mats.mat_28_eyePupil);
    leftBrow.position.set(-0.175, 0.17, 0.49);
    headGroup.add(leftBrow);

    const rightBrow = new THREE.Mesh(browGeo, mats.mat_28_eyePupil);
    rightBrow.position.set(0.175, 0.17, 0.49);
    headGroup.add(rightBrow);

    // 額の茜鉢巻＋額の曲面に沿って湾曲させた面取り金属額当てプレート＋鋲2個
    const bandGeo = new THREE.TorusGeometry(0.475, 0.062, 14, 36);
    bandGeo.rotateX(Math.PI * 0.5);
    const headband = new THREE.Mesh(bandGeo, mats.mat_08_clothCrimsonAccent);
    headband.position.y = 0.22;
    headband.receiveShadow = false;
    headGroup.add(headband);

    const guardShape = createRoundedRectShape(0.36, 0.13, 0.038);
    const guardGeo = new THREE.ExtrudeGeometry(guardShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 3,
      curveSegments: 12
    });
    guardGeo.center();
    // 額の曲率半径 R≈0.50 に沿って頂点を湾曲変形
    const gPos = guardGeo.attributes.position;
    for (let i = 0; i < gPos.count; i++) {
      const gx = gPos.getX(i);
      const gz = gPos.getZ(i);
      const bendZ = -gx * gx * 0.85;
      gPos.setZ(i, gz + bendZ);
    }
    guardGeo.computeVertexNormals();
    const foreheadPlate = new THREE.Mesh(guardGeo, mats.mat_15_metalGold);
    foreheadPlate.position.set(0, 0.24, 0.505);
    headGroup.add(foreheadPlate);

    const rivetPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.024, 0),
      new THREE.Vector2(0.018, 0.018),
      new THREE.Vector2(0, 0.025)
    ];
    const rivetGeo = new THREE.LatheGeometry(rivetPts, 12);
    rivetGeo.rotateX(Math.PI * 0.5);
    for (let s = -1; s <= 1; s += 2) {
      const riv = new THREE.Mesh(rivetGeo, mats.mat_13_metalBronze);
      riv.position.set(s * 0.135, 0.24, 0.512);
      headGroup.add(riv);
    }

    // 風になびく鉢巻リボン2本
    const ribbonCurveL = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.12, 0.21, -0.45),
      new THREE.Vector3(-0.36, 0.27, -0.78),
      new THREE.Vector3(-0.56, 0.10, -1.14)
    ]);
    const ribbonL = new THREE.Mesh(
      new THREE.TubeGeometry(ribbonCurveL, 18, 0.055, 12, false),
      mats.mat_08_clothCrimsonAccent
    );
    ribbonL.castShadow = true;
    ribbonL.receiveShadow = false;
    headGroup.add(ribbonL);

    const ribbonCurveR = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.12, 0.21, -0.45),
      new THREE.Vector3(0.38, 0.19, -0.80),
      new THREE.Vector3(0.58, -0.02, -1.12)
    ]);
    const ribbonR = new THREE.Mesh(
      new THREE.TubeGeometry(ribbonCurveR, 18, 0.055, 12, false),
      mats.mat_08_clothCrimsonAccent
    );
    ribbonR.castShadow = true;
    ribbonR.receiveShadow = false;
    headGroup.add(ribbonR);

    // 両腕＋手甲付きの丸手甲盾
    function makeNinjaArm(sign) {
      const armPivot = new THREE.Group();
      armPivot.position.set(sign * 0.56, 1.02, 0.10);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(sign * 0.26, -0.14, 0.26),
        new THREE.Vector3(sign * 0.20, -0.22, 0.56)
      ]);
      const sleeve = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 16, 0.13, 14, false),
        mats.mat_06_clothOpponentIndigo
      );
      sleeve.castShadow = true;
      sleeve.receiveShadow = false;
      armPivot.add(sleeve);

      const fanPts = [
        new THREE.Vector2(0, 0.0),
        new THREE.Vector2(0.32, 0.04),
        new THREE.Vector2(0.36, 0.10),
        new THREE.Vector2(0.24, 0.14),
        new THREE.Vector2(0.0, 0.16)
      ];
      const fanShield = new THREE.Mesh(
        new THREE.LatheGeometry(fanPts, 28),
        mats.mat_13_metalBronze
      );
      fanShield.rotation.x = Math.PI * 0.45;
      fanShield.position.set(sign * 0.20, -0.24, 0.64);
      fanShield.castShadow = true;
      armPivot.add(fanShield);
      return armPivot;
    }
    const leftArm = makeNinjaArm(-1);
    const rightArm = makeNinjaArm(1);
    bodyPivot.add(leftArm, rightArm);

    // 足首脚絆（きゃはん）付きの地下足袋シルエット（単なる楕円球を廃止）
    function makeJikatabiFoot(sign) {
      const footGrp = new THREE.Group();
      footGrp.position.set(sign * 0.26, 0.0, 0.06);

      // 脚絆（足首すね当て回転体）
      const kyahanPts = [
        new THREE.Vector2(0.115, 0.10),
        new THREE.Vector2(0.105, 0.20),
        new THREE.Vector2(0.125, 0.30),
        new THREE.Vector2(0.0, 0.31)
      ];
      const kyahan = new THREE.Mesh(new THREE.LatheGeometry(kyahanPts, 18), mats.mat_08_clothCrimsonAccent);
      kyahan.castShadow = true;
      kyahan.receiveShadow = false;
      footGrp.add(kyahan);

      // 二股つま先の地下足袋形状（ExtrudeGeometry）
      const tabiShape = new THREE.Shape();
      tabiShape.moveTo(-0.12, -0.15);
      tabiShape.lineTo(0.12, -0.15);
      tabiShape.quadraticCurveTo(0.14, 0.06, 0.11, 0.20);
      tabiShape.quadraticCurveTo(0.06, 0.25, 0.02, 0.18);
      tabiShape.lineTo(0.0, 0.15);
      tabiShape.lineTo(-0.02, 0.18);
      tabiShape.quadraticCurveTo(-0.07, 0.26, -0.12, 0.19);
      tabiShape.quadraticCurveTo(-0.14, 0.05, -0.12, -0.15);
      const tabiGeo = new THREE.ExtrudeGeometry(tabiShape, {
        depth: 0.09,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.025,
        bevelSegments: 3
      });
      tabiGeo.rotateX(Math.PI * 0.5);
      const tabi = new THREE.Mesh(tabiGeo, mats.mat_06_clothOpponentIndigo);
      tabi.position.y = 0.11;
      tabi.castShadow = true;
      tabi.receiveShadow = false;
      footGrp.add(tabi);

      return footGrp;
    }
    const leftFoot = makeJikatabiFoot(-1);
    const rightFoot = makeJikatabiFoot(1);
    bodyPivot.add(leftFoot, rightFoot);

    // 頭上目回し星リング
    const dizzyStarsGroup = new THREE.Group();
    dizzyStarsGroup.position.set(0, 2.40, 0.1);
    const starShape = createStarShape(5, 0.15, 0.068);
    const starGeo = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 3
    });
    for (let i = 0; i < 5; i++) {
      const ang = (i * Math.PI * 2) / 5;
      const starMesh = new THREE.Mesh(starGeo, mats.mat_15_metalGold);
      starMesh.position.set(Math.cos(ang) * 0.56, 0, Math.sin(ang) * 0.56);
      starMesh.rotation.x = Math.PI * 0.25;
      dizzyStarsGroup.add(starMesh);
    }
    dizzyStarsGroup.visible = false;
    root.add(dizzyStarsGroup);

    // 第3段階：相手パリイ光輪バリア
    const oppParryRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.065, 16, 40),
      mats.mat_22_parryShockwave.clone()
    );
    oppParryRing.position.set(0, 0.92, 0.78);
    oppParryRing.visible = false;
    root.add(oppParryRing);

    // 足元の濃淡2重接地影（Contact AO）
    const aoInner = addContactAOMesh(root, mats.mat_26_contactAO, 0, 0.015, 0.03, 1.15, 0.98, 0.92);
    const aoMesh = addContactAOMesh(root, mats.mat_26_contactAO, 0, 0.013, 0, 1.95, 1.65, 0.62);

    return {
      root: root,
      bodyPivot: bodyPivot,
      headGroup: headGroup,
      leftEye: leftEye,
      rightEye: rightEye,
      leftBrow: leftBrow,
      rightBrow: rightBrow,
      leftArm: leftArm,
      rightArm: rightArm,
      leftFoot: leftFoot,
      rightFoot: rightFoot,
      ribbonL: ribbonL,
      ribbonR: ribbonR,
      dizzyStarsGroup: dizzyStarsGroup,
      oppParryRing: oppParryRing,
      aoInner: aoInner,
      aoMesh: aoMesh
    };
  }

  /**
   * 自陣ストライカー（手前忍者の大円盾＝八卦チャクラ打ち具）の高視認・高密度3D造形（セクション 3-1.2）
   * - 段付き本朱漆リング(#c82e24, roughness 0.26) ＋ 浅葱青緑装束布パッド(#1b8a94)
   * - 鍛造青銅バンパーリング Torus(0.88, 0.085, 20, 56) ＋ 八方飾り鋲8個 ＋ 8本放射エネルギー彫刻導溝リブ
   * - 青銅蓮華座ベゼル ＋ 多面体カットチャクラコア宝玉 Icosahedron(0.26, 1)（待機中も周期2.2s呼吸発光）
   * - コンパクト範囲(x=±0.44, y=0.26〜0.56, z=+0.18〜+0.68)に収まる組紐グリップハンドル2基と、
   *   それをしっかり握る手前忍者の両手（指塊＋青銅手甲プレート＋茜鉢巻リストバンド＋浅葱立体袖カフス）
   */
  function buildPlayerPaddle(mats) {
    const root = new THREE.Group();

    // 1. 下部ベーススカート（黒鉄・古木台座 y=0.03..0.15, 外径0.90m）
    const basePts = [
      new THREE.Vector2(0.0, 0.03),
      new THREE.Vector2(0.80, 0.03),
      new THREE.Vector2(0.90, 0.08),
      new THREE.Vector2(0.89, 0.16),
      new THREE.Vector2(0.76, 0.19),
      new THREE.Vector2(0.0, 0.19)
    ];
    const baseSkirt = new THREE.Mesh(new THREE.LatheGeometry(basePts, 48), mats.mat_14_metalDarkIron);
    baseSkirt.castShadow = true;
    baseSkirt.receiveShadow = true;
    root.add(baseSkirt);

    // 2. 段付き本朱漆の傾斜リング面（LatheGeometry 48分割, y=0.17..0.33, 檜床に対して鮮烈なコントラスト）
    const urushiPts = [
      new THREE.Vector2(0.48, 0.29),
      new THREE.Vector2(0.52, 0.315),
      new THREE.Vector2(0.74, 0.255),
      new THREE.Vector2(0.855, 0.195),
      new THREE.Vector2(0.84, 0.165),
      new THREE.Vector2(0.48, 0.18)
    ];
    const urushiRing = new THREE.Mesh(new THREE.LatheGeometry(urushiPts, 48), mats.mat_31_urushiVermilion);
    urushiRing.castShadow = true;
    urushiRing.receiveShadow = true;
    root.add(urushiRing);

    // 3. 内周の浅葱青緑装束布クッションパッド面（LatheGeometry 48分割, y=0.29..0.38）
    const tealPadPts = [
      new THREE.Vector2(0.24, 0.35),
      new THREE.Vector2(0.31, 0.375),
      new THREE.Vector2(0.51, 0.33),
      new THREE.Vector2(0.53, 0.295),
      new THREE.Vector2(0.24, 0.295)
    ];
    const tealPad = new THREE.Mesh(new THREE.LatheGeometry(tealPadPts, 48), mats.mat_07_clothPlayerTeal);
    tealPad.castShadow = true;
    tealPad.receiveShadow = true;
    root.add(tealPad);

    // 4. 鍛造青銅の重厚外周バンパーリング TorusGeometry(0.88, 0.085, 20, 56) -> 最外径 0.965m (実効半径 ~0.93m)
    const bronzeRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.085, 20, 56),
      mats.mat_13_metalBronze
    );
    bronzeRim.rotation.x = Math.PI * 0.5;
    bronzeRim.position.y = 0.155;
    bronzeRim.castShadow = true;
    root.add(bronzeRim);

    // 内周青銅段差リング
    const innerBronzeCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.515, 0.026, 14, 48),
      mats.mat_13_metalBronze
    );
    innerBronzeCollar.rotation.x = Math.PI * 0.5;
    innerBronzeCollar.position.y = 0.322;
    root.add(innerBronzeCollar);

    // 5. 八方飾り鋲（半径 0.065m ドーム回転体 × 8個）＋ 8本放射エネルギー彫刻導溝プレート
    const bossPts = [
      new THREE.Vector2(0.0, 0.058),
      new THREE.Vector2(0.036, 0.052),
      new THREE.Vector2(0.065, 0.022),
      new THREE.Vector2(0.065, 0.0),
      new THREE.Vector2(0.0, 0.0)
    ];
    const bossGeo = new THREE.LatheGeometry(bossPts, 20);

    const ribShape = createRoundedRectShape(0.068, 0.50, 0.022);
    const ribGeo = new THREE.ExtrudeGeometry(ribShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2
    });
    ribGeo.rotateX(-Math.PI * 0.5);

    const conduitGlowMat = mats.mat_21_energyAuraRing.clone();
    conduitGlowMat.emissive.setHex(0x28d6e8);
    conduitGlowMat.emissiveIntensity = 0.75;
    conduitGlowMat.opacity = 0.90;

    const grooveShape = createRoundedRectShape(0.024, 0.44, 0.01);
    const grooveGeo = new THREE.ExtrudeGeometry(grooveShape, { depth: 0.018, bevelEnabled: false });
    grooveGeo.rotateX(-Math.PI * 0.5);

    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4 + Math.PI / 8;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      // 八方青銅鋲
      const boss = new THREE.Mesh(bossGeo, mats.mat_13_metalBronze);
      boss.position.set(ca * 0.855, 0.222, sa * 0.855);
      boss.castShadow = true;
      root.add(boss);

      // 外周から中央宝玉へ向かう彫刻導溝プレート＋微発光エネルギー溝
      const ribPivot = new THREE.Group();
      ribPivot.position.set(ca * 0.565, 0.285, sa * 0.565);
      ribPivot.rotation.y = -ang + Math.PI * 0.5;
      ribPivot.rotation.x = 0.23;

      const ribMesh = new THREE.Mesh(ribGeo, mats.mat_13_metalBronze);
      ribMesh.castShadow = true;
      ribPivot.add(ribMesh);

      const grooveMesh = new THREE.Mesh(grooveGeo, conduitGlowMat);
      grooveMesh.position.y = 0.017;
      ribPivot.add(grooveMesh);

      root.add(ribPivot);
    }

    // 6. 中央の青銅蓮華座ベゼル（y=0.33〜0.43m）＋ 多面体カットチャクラコア宝玉 IcosahedronGeometry(0.26, 1)
    const bezelPts = [
      new THREE.Vector2(0.0, 0.33),
      new THREE.Vector2(0.31, 0.33),
      new THREE.Vector2(0.33, 0.38),
      new THREE.Vector2(0.275, 0.425),
      new THREE.Vector2(0.235, 0.415),
      new THREE.Vector2(0.22, 0.36),
      new THREE.Vector2(0.0, 0.36)
    ];
    const lotusBezel = new THREE.Mesh(new THREE.LatheGeometry(bezelPts, 32), mats.mat_13_metalBronze);
    lotusBezel.castShadow = true;
    root.add(lotusBezel);

    // 蓮華座の8枚花弁爪（ExtrudeGeometry）
    const clawShape = createStarShape(8, 0.31, 0.245);
    const clawGeo = new THREE.ExtrudeGeometry(clawShape, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    clawGeo.rotateX(-Math.PI * 0.5);
    const lotusClaw = new THREE.Mesh(clawGeo, mats.mat_15_metalGold);
    lotusClaw.position.y = 0.395;
    root.add(lotusClaw);

    // 多面体カットのチャクラコア宝玉（内核発光多面体＋半透明結晶ファセット外層）
    const gemCoreMat = mats.mat_20_energyOrbCore.clone();
    const coreGem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.245, 1), gemCoreMat);
    coreGem.scale.set(1.0, 0.62, 1.0);
    coreGem.position.y = 0.425;
    root.add(coreGem);

    const gemFacetShell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.265, 1),
      mats.mat_32_energyCrystalShell
    );
    gemFacetShell.scale.set(1.0, 0.66, 1.0);
    gemFacetShell.position.y = 0.43;
    root.add(gemFacetShell);

    // 7. 手前忍者の組紐グリップハンドル2基＋両手・青銅手甲（籠手）・茜リストバンド・浅葱袖カフス
    // すべて x = ±0.44m, y = 0.26〜0.56m, z = +0.18〜+0.68m のコンパクト領域内に収め画面外切断をゼロにする
    const tekkoShape = new THREE.Shape();
    tekkoShape.moveTo(-0.085, -0.10);
    tekkoShape.lineTo(0.085, -0.10);
    tekkoShape.lineTo(0.105, 0.02);
    tekkoShape.lineTo(0.065, 0.11);
    tekkoShape.lineTo(-0.065, 0.11);
    tekkoShape.lineTo(-0.105, 0.02);
    tekkoShape.closePath();
    const tekkoGeo = new THREE.ExtrudeGeometry(tekkoShape, {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    tekkoGeo.rotateX(-Math.PI * 0.5);

    const gripMountGeo = new THREE.CylinderGeometry(0.042, 0.054, 0.07, 16);

    for (let s = -1; s <= 1; s += 2) {
      const gx = s * 0.43;

      // 組紐巻きアーチグリップハンドル + 前後青銅座金
      const handleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(gx - s * 0.03, 0.27, 0.18),
        new THREE.Vector3(gx, 0.38, 0.27),
        new THREE.Vector3(gx + s * 0.02, 0.38, 0.39),
        new THREE.Vector3(gx + s * 0.03, 0.25, 0.48)
      ]);
      const handleTube = new THREE.Mesh(
        new THREE.TubeGeometry(handleCurve, 18, 0.036, 12, false),
        mats.mat_03_darkTimber
      );
      handleTube.castShadow = true;
      root.add(handleTube);

      const mountFront = new THREE.Mesh(gripMountGeo, mats.mat_13_metalBronze);
      mountFront.position.set(gx - s * 0.03, 0.275, 0.18);
      const mountBack = new THREE.Mesh(gripMountGeo, mats.mat_13_metalBronze);
      mountBack.position.set(gx + s * 0.03, 0.255, 0.48);
      root.add(mountFront, mountBack);

      // グリップを握り込む手前忍者の拳・指塊＋親指
      const handRig = new THREE.Group();
      handRig.position.set(gx + s * 0.01, 0.385, 0.34);
      handRig.rotation.set(0.24, -s * 0.16, -s * 0.12);

      // 4本指の握り塊（面取り角丸ブロック）
      const fingersShape = createRoundedRectShape(0.17, 0.15, 0.045);
      const fingersGeo = new THREE.ExtrudeGeometry(fingersShape, {
        depth: 0.095,
        bevelEnabled: true,
        bevelThickness: 0.022,
        bevelSize: 0.022,
        bevelSegments: 3
      });
      fingersGeo.rotateX(-Math.PI * 0.5);
      const fingersMesh = new THREE.Mesh(fingersGeo, mats.mat_09_clothNinjaSkin);
      fingersMesh.position.set(0, -0.045, -0.02);
      fingersMesh.castShadow = true;
      handRig.add(fingersMesh);

      // 内側へ回り込む親指
      const thumbCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-s * 0.075, 0.01, 0.04),
        new THREE.Vector3(-s * 0.105, -0.02, -0.02),
        new THREE.Vector3(-s * 0.065, -0.04, -0.07)
      ]);
      const thumbMesh = new THREE.Mesh(
        new THREE.TubeGeometry(thumbCurve, 10, 0.032, 10, false),
        mats.mat_09_clothNinjaSkin
      );
      handRig.add(thumbMesh);

      // 手の甲の鍛造青銅手甲プレート（籠手）＋黄金鋲2個
      const tekkoPlate = new THREE.Mesh(tekkoGeo, mats.mat_13_metalBronze);
      tekkoPlate.position.set(0, 0.048, 0.01);
      tekkoPlate.castShadow = true;
      handRig.add(tekkoPlate);

      const studGeo = new THREE.SphereGeometry(0.018, 12, 10);
      for (let r = -1; r <= 1; r += 2) {
        const stud = new THREE.Mesh(studGeo, mats.mat_15_metalGold);
        stud.position.set(r * 0.045, 0.082, 0.01);
        handRig.add(stud);
      }

      // 茜色の手首鉢巻リストバンド
      const wristWrap = new THREE.Mesh(
        new THREE.TorusGeometry(0.095, 0.034, 14, 28),
        mats.mat_08_clothCrimsonAccent
      );
      wristWrap.position.set(s * 0.015, 0.03, 0.13);
      wristWrap.rotation.y = s * 0.08;
      wristWrap.castShadow = true;
      handRig.add(wristWrap);

      // 浅葱青緑のコンパクト立体前腕袖カフス（z <= +0.66m で綺麗に縁折り返し終端し画面下端に余裕を残す）
      const cuffPts = [
        new THREE.Vector2(0.092, 0.0),
        new THREE.Vector2(0.118, 0.08),
        new THREE.Vector2(0.142, 0.21),
        new THREE.Vector2(0.152, 0.26),
        new THREE.Vector2(0.126, 0.275),
        new THREE.Vector2(0.0, 0.265)
      ];
      const cuffGeo = new THREE.LatheGeometry(cuffPts, 24);
      cuffGeo.rotateX(Math.PI * 0.44);
      const sleeveCuff = new THREE.Mesh(cuffGeo, mats.mat_07_clothPlayerTeal);
      sleeveCuff.position.set(s * 0.02, 0.035, 0.135);
      sleeveCuff.rotation.y = s * 0.10;
      sleeveCuff.castShadow = true;
      handRig.add(sleeveCuff);

      root.add(handRig);
    }

    // 8. チャージ第2段階「光の輪」＆第3段階「満タンの黄金オーラ」＋パリイ波紋
    const chargeRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(1.06, 0.045, 16, 52),
      mats.mat_21_energyAuraRing.clone()
    );
    chargeRingInner.rotation.x = Math.PI * 0.5;
    chargeRingInner.position.y = 0.24;
    chargeRingInner.visible = false;
    root.add(chargeRingInner);

    const chargeRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.32, 0.06, 16, 56),
      mats.mat_21_energyAuraRing.clone()
    );
    chargeRingOuter.rotation.x = Math.PI * 0.5;
    chargeRingOuter.position.y = 0.30;
    chargeRingOuter.visible = false;
    root.add(chargeRingOuter);

    const parryWaveMesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.16, 0.08, 16, 48),
      mats.mat_22_parryShockwave
    );
    parryWaveMesh.rotation.x = Math.PI * 0.5;
    parryWaveMesh.position.y = 0.25;
    parryWaveMesh.visible = false;
    root.add(parryWaveMesh);

    const paddleLight = new THREE.PointLight(0x38d8ff, 0.48, 6.8);
    paddleLight.position.set(0, 0.85, 0);
    root.add(paddleLight);

    addContactAOMesh(root, mats.mat_26_contactAO, 0, 0.012, 0.04, 2.25, 2.30, 0.88);

    return {
      root: root,
      coreGem: coreGem,
      gemFacetShell: gemFacetShell,
      conduitGlowMat: conduitGlowMat,
      chargeRingInner: chargeRingInner,
      chargeRingOuter: chargeRingOuter,
      parryWaveMesh: parryWaveMesh,
      paddleLight: paddleLight
    };
  }

  /**
   * 3層立体構造チャクラ玉（セクション 3-4.2）
   * - 第1層：直交2枚の湾曲四方手裏剣ブレード (半径 0.56*r) ＋ 多面体コア Icosahedron(0.34, 1)
   * - 第2層：螺旋フルーティング凹凸を備えた半透明風結晶アウターシェル Sphere(1.0, 48, 36)
   * - 第3層：Tier 1（開始時点）から常時表示される交差チャクラ経絡リング2本 Torus(1.06, 0.028, 12, 48) (±34°)
   *          ＋ 軌道周回する3個の多面体種火エネルギー粒（パドルのチャージ蓄積にリアルタイム共鳴！）
   *          ＋ Tier 2/3 で開花する手裏剣光輪＆テーパー八面体彗星尾12連
   */
  function buildEnergyOrb(scene, mats) {
    const root = new THREE.Group();

    // 第1層：中心核・風手裏剣チャクラコア
    const innerCoreGroup = new THREE.Group();
    root.add(innerCoreGroup);

    const shurikenShape = createCurvedWindShurikenShape(0.56, 0.16);
    const shurikenGeo = new THREE.ExtrudeGeometry(shurikenShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2
    });
    shurikenGeo.center();

    const bladeA = new THREE.Mesh(shurikenGeo, mats.mat_20_energyOrbCore);
    bladeA.rotation.x = Math.PI * 0.5;
    const bladeB = new THREE.Mesh(shurikenGeo, mats.mat_20_energyOrbCore);
    bladeB.rotation.z = Math.PI * 0.25;
    const polyCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.34, 1),
      mats.mat_20_energyOrbCore
    );
    innerCoreGroup.add(bladeA, bladeB, polyCore);

    // 第2層：螺旋フルーティング凹凸を付与した半透明風結晶アウターシェル（48×36分割）
    const shellGeo = new THREE.SphereGeometry(1.0, 48, 36);
    const sPos = shellGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const vx = sPos.getX(i);
      const vy = sPos.getY(i);
      const vz = sPos.getZ(i);
      const theta = Math.atan2(vz, vx);
      const flute = 1.0 + 0.028 * Math.sin(theta * 8.0 + vy * 5.5) * (1.0 - vy * vy * 0.65);
      sPos.setXYZ(i, vx * flute, vy * flute, vz * flute);
    }
    shellGeo.computeVertexNormals();
    const crystalShell = new THREE.Mesh(shellGeo, mats.mat_32_energyCrystalShell);
    crystalShell.castShadow = true;
    root.add(crystalShell);

    // 第3層：開始時点（Tier 1）から常時見える「封印経絡リング2本 (±34°) ＋ 種火エネルギー粒3個」
    const meridianGroup = new THREE.Group();
    root.add(meridianGroup);

    const meridianMat = mats.mat_21_energyAuraRing.clone();
    const meridianRingGeo = new THREE.TorusGeometry(1.06, 0.028, 12, 48);

    const meridianA = new THREE.Mesh(meridianRingGeo, meridianMat);
    meridianA.rotation.x = (34 * Math.PI) / 180;
    const meridianB = new THREE.Mesh(meridianRingGeo, meridianMat);
    meridianB.rotation.x = (-34 * Math.PI) / 180;
    meridianB.rotation.y = Math.PI * 0.35;
    meridianGroup.add(meridianA, meridianB);

    // 経絡軌道を周回する3個の種火エネルギー多面体粒（素の球ではなく8面/20面カット結晶粒）
    const seedMotes = [];
    const moteGeo = new THREE.OctahedronGeometry(0.082, 1);
    for (let m = 0; m < 3; m++) {
      const mote = new THREE.Mesh(moteGeo, meridianMat);
      meridianGroup.add(mote);
      seedMotes.push(mote);
    }

    // Tier 3 で開花する外周二重黄金手裏剣光輪（1.45*r / 1.65*r ＋ 4枚の手裏剣光刃フィン）
    const haloMat = mats.mat_21_energyAuraRing.clone();
    const haloA = new THREE.Group();
    const haloATorus = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.062, 14, 52), haloMat);
    haloA.add(haloATorus);

    const finShape = createStarShape(4, 1.72, 1.32);
    const finHole = new THREE.Path();
    finHole.absarc(0, 0, 1.38, 0, Math.PI * 2, true);
    finShape.holes.push(finHole);
    const haloFins = new THREE.Mesh(
      new THREE.ExtrudeGeometry(finShape, { depth: 0.035, bevelEnabled: false }),
      haloMat
    );
    haloFins.position.z = -0.017;
    haloA.add(haloFins);

    const haloB = new THREE.Mesh(
      new THREE.TorusGeometry(1.65, 0.048, 14, 52),
      haloMat
    );
    haloB.rotation.x = Math.PI * 0.42;
    haloA.visible = false;
    haloB.visible = false;
    root.add(haloA, haloB);

    const orbLight = new THREE.PointLight(0x28c8ff, 1.5, 10.5);
    orbLight.position.set(0, 0.55, 0);
    root.add(orbLight);

    const aoMesh = addContactAOMesh(scene, mats.mat_26_contactAO, 0, 0.013, 0, 1.25, 1.25, 0.72);

    // Tier 2 / Tier 3 用の立体テーパー彗星尾12連（素のSphereではなく進行方向へ伸びる多面テーパー結晶）
    const trailMeshes = [];
    const trailGeo = new THREE.OctahedronGeometry(0.28, 1);
    trailGeo.scale(0.82, 0.68, 1.65);
    for (let i = 0; i < 12; i++) {
      const tMat = mats.mat_21_energyAuraRing.clone();
      tMat.opacity = 0.0;
      tMat.depthWrite = false;
      const tMesh = new THREE.Mesh(trailGeo, tMat);
      tMesh.visible = false;
      scene.add(tMesh);
      trailMeshes.push({ mesh: tMesh });
    }

    scene.add(root);

    return {
      root: root,
      innerCoreGroup: innerCoreGroup,
      crystalShell: crystalShell,
      meridianGroup: meridianGroup,
      meridianA: meridianA,
      meridianB: meridianB,
      meridianMat: meridianMat,
      seedMotes: seedMotes,
      haloA: haloA,
      haloB: haloB,
      haloMat: haloMat,
      orbLight: orbLight,
      aoMesh: aoMesh,
      trailMeshes: trailMeshes,
      trailHistory: []
    };
  }

  /**
   * 蓄積②：道場周囲8基の石灯籠・木枠縦桟入り和紙火袋・種火芯の構築（セクション 3-7.4）
   */
  function buildDojoLanterns(scene, mats) {
    const lanterns = [];

    const pedestalPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.48, 0.0),
      new THREE.Vector2(0.42, 0.16),
      new THREE.Vector2(0.21, 0.34),
      new THREE.Vector2(0.18, 1.04),
      new THREE.Vector2(0.43, 1.18),
      new THREE.Vector2(0.0, 1.20)
    ];
    const pedestalGeo = new THREE.LatheGeometry(pedestalPts, 24);

    // 蛇腹和紙火袋
    const chamberPts = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const rib = Math.sin(t * Math.PI * 6) * 0.018;
      const rad = Math.sin(t * Math.PI) * 0.18 + 0.19 + rib;
      chamberPts.push(new THREE.Vector2(i === 0 || i === 18 ? 0.04 : rad, 1.22 + t * 0.68));
    }
    const chamberGeo = new THREE.LatheGeometry(chamberPts, 28);

    // 火袋の上下を締める木枠リングと4本の細い木枠縦桟
    const frameRingGeo = new THREE.TorusGeometry(0.24, 0.028, 10, 24);
    frameRingGeo.rotateX(Math.PI * 0.5);
    const mullionGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.70, 10);

    // 反り笠屋根＋宝珠
    const roofPts = [
      new THREE.Vector2(0.0, 2.38),
      new THREE.Vector2(0.07, 2.31),
      new THREE.Vector2(0.05, 2.24),
      new THREE.Vector2(0.14, 2.16),
      new THREE.Vector2(0.32, 2.03),
      new THREE.Vector2(0.58, 1.93),
      new THREE.Vector2(0.53, 1.89),
      new THREE.Vector2(0.0, 1.89)
    ];
    const roofGeo = new THREE.LatheGeometry(roofPts, 24);

    // 雫形の立体炎メッシュ（素の球を廃止）
    const flamePts = [
      new THREE.Vector2(0.0, -0.10),
      new THREE.Vector2(0.085, -0.04),
      new THREE.Vector2(0.095, 0.04),
      new THREE.Vector2(0.045, 0.15),
      new THREE.Vector2(0.0, 0.24)
    ];
    const flameGeo = new THREE.LatheGeometry(flamePts, 16);

    const zPositions = [-5.4, -1.8, 1.8, 5.4];
    let idx = 0;
    for (let row = 0; row < 4; row++) {
      for (let side = -1; side <= 1; side += 2) {
        const lx = side * 5.75;
        const lz = zPositions[row];
        const grp = new THREE.Group();
        grp.position.set(lx, 0, lz);

        const ped = new THREE.Mesh(pedestalGeo, mats.mat_04_stoneMasonry);
        ped.castShadow = true;
        ped.receiveShadow = true;
        grp.add(ped);

        const chamber = new THREE.Mesh(chamberGeo, mats.mat_16_washiUnlit);
        chamber.castShadow = true;
        grp.add(chamber);

        // 上下木枠リング＋4本の木枠縦桟
        const ringBottom = new THREE.Mesh(frameRingGeo, mats.mat_03_darkTimber);
        ringBottom.position.y = 1.23;
        const ringTop = new THREE.Mesh(frameRingGeo, mats.mat_03_darkTimber);
        ringTop.position.y = 1.89;
        grp.add(ringBottom, ringTop);

        for (let m = 0; m < 4; m++) {
          const ma = (m * Math.PI) / 2 + Math.PI / 4;
          const bar = new THREE.Mesh(mullionGeo, mats.mat_03_darkTimber);
          bar.position.set(Math.cos(ma) * 0.365, 1.56, Math.sin(ma) * 0.365);
          bar.castShadow = true;
          grp.add(bar);
        }

        const cap = new THREE.Mesh(roofGeo, mats.mat_14_metalDarkIron);
        cap.castShadow = true;
        grp.add(cap);

        // 内部の種火の芯（未点灯時も小さな種火として微発光し、点灯時に大きく輝く）
        const flame = new THREE.Mesh(flameGeo, mats.mat_21_energyAuraRing);
        flame.position.y = 1.52;
        flame.visible = true;
        flame.scale.setScalar(0.45);
        grp.add(flame);

        const light = new THREE.PointLight(0xff9636, 0.0, 7.8);
        light.position.set(0, 1.6, 0);
        grp.add(light);

        addContactAOMesh(grp, mats.mat_26_contactAO, 0, 0.015, 0, 1.4, 1.4, 0.88);
        scene.add(grp);

        lanterns.push({
          index: idx++,
          group: grp,
          chamber: chamber,
          flame: flame,
          light: light,
          lit: false
        });
      }
    }

    return lanterns;
  }

  /**
   * 蓄積①：6本の「忍者のぼり旗」掛け、礎石・根巻金具・木鼻・額束を備えた大鳥居冠木門、
   * および八稜鏡＋四方手裏剣レリーフ2層彫金の巡目メダリオン5基（セクション 3-7.4）
   */
  function buildBannerGallery(scene, mats) {
    const slots = [];
    const rackZ = -9.15;

    // 旗掛け下を支える石垣張り出しテラス（堀の上に浮かない重厚な石積み基礎）
    const terraceShape = createRoundedRectShape(11.6, 1.85, 0.32);
    const terraceGeo = new THREE.ExtrudeGeometry(terraceShape, {
      depth: 0.84,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 3
    });
    terraceGeo.rotateX(-Math.PI * 0.5);
    const terraceMesh = new THREE.Mesh(terraceGeo, mats.mat_04_stoneMasonry);
    terraceMesh.position.set(0, -0.82, rackZ);
    terraceMesh.castShadow = true;
    terraceMesh.receiveShadow = true;
    scene.add(terraceMesh);

    // 高台の檜縁台（面取り ExtrudeGeometry ＋ 矩形SDF接触影 contactAORect）
    const stageShape = createRoundedRectShape(10.8, 1.35, 0.25);
    const stageGeo = new THREE.ExtrudeGeometry(stageShape, {
      depth: 0.48,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 4
    });
    stageGeo.rotateX(-Math.PI * 0.5);
    const galleryBase = new THREE.Mesh(stageGeo, mats.mat_03_darkTimber);
    galleryBase.position.set(0, 0.0, rackZ);
    galleryBase.castShadow = true;
    galleryBase.receiveShadow = true;
    scene.add(galleryBase);
    addContactAOMesh(scene, mats.mat_34_contactAORect, 0, 0.015, rackZ, 12.6, 2.2, 0.85);

    // 竿頭用の擬宝珠（宝珠）回転体ジオメトリ（素のSphereを廃止）
    const hojuPts = [
      new THREE.Vector2(0.0, -0.08),
      new THREE.Vector2(0.085, -0.06),
      new THREE.Vector2(0.115, 0.02),
      new THREE.Vector2(0.075, 0.11),
      new THREE.Vector2(0.0, 0.19)
    ];
    const hojuGeo = new THREE.LatheGeometry(hojuPts, 20);

    // 節付きテーパー旗竿回転体
    const polePts = [];
    for (let k = 0; k <= 16; k++) {
      const t = k / 16;
      const nodeBump = k % 4 === 2 ? 0.011 : 0;
      polePts.push(new THREE.Vector2(0.064 - t * 0.016 + nodeBump, t * 3.32));
    }
    const poleGeo = new THREE.LatheGeometry(polePts, 18);

    for (let i = 0; i < 6; i++) {
      const sx = -4.0 + i * 1.6;
      const slotRoot = new THREE.Group();
      slotRoot.position.set(sx, 0.48, rackZ);
      scene.add(slotRoot);

      const socketPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.24, 0),
        new THREE.Vector2(0.18, 0.26),
        new THREE.Vector2(0, 0.28)
      ];
      const socket = new THREE.Mesh(new THREE.LatheGeometry(socketPts, 20), mats.mat_13_metalBronze);
      socket.castShadow = true;
      slotRoot.add(socket);

      const flagRig = new THREE.Group();
      flagRig.scale.set(0.01, 0.01, 0.01);
      flagRig.visible = false;
      slotRoot.add(flagRig);

      const pole = new THREE.Mesh(poleGeo, mats.mat_03_darkTimber);
      pole.castShadow = true;
      flagRig.add(pole);

      const crossArm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.032, 0.036, 1.04, 14),
        mats.mat_03_darkTimber
      );
      crossArm.rotation.z = Math.PI * 0.5;
      crossArm.position.set(0.48, 3.16, 0);
      flagRig.add(crossArm);

      const finialHoju = new THREE.Mesh(hojuGeo, mats.mat_15_metalGold);
      finialHoju.position.y = 3.38;
      flagRig.add(finialHoju);

      const shurikenShape = createStarShape(4, 0.23, 0.075);
      const finialStar = new THREE.Mesh(
        new THREE.ExtrudeGeometry(shurikenShape, {
          depth: 0.03,
          bevelEnabled: true,
          bevelThickness: 0.01,
          bevelSize: 0.01,
          bevelSegments: 2
        }),
        mats.mat_15_metalGold
      );
      finialStar.position.set(0, 3.46, -0.015);
      finialStar.visible = false;
      flagRig.add(finialStar);

      const clothGeo = new THREE.PlaneGeometry(0.94, 2.25, 14, 22);
      const basePositions = clothGeo.attributes.position.array.slice();
      const clothMesh = new THREE.Mesh(clothGeo, mats.mat_10_bannerNormal);
      clothMesh.position.set(0.48, 2.0, 0.02);
      clothMesh.castShadow = true;
      flagRig.add(clothMesh);

      const tasselPts = [
        new THREE.Vector2(0.0, 0.18),
        new THREE.Vector2(0.038, 0.16),
        new THREE.Vector2(0.032, 0.08),
        new THREE.Vector2(0.088, -0.16),
        new THREE.Vector2(0.0, -0.18)
      ];
      const tassel = new THREE.Mesh(
        new THREE.LatheGeometry(tasselPts, 16),
        mats.mat_08_clothCrimsonAccent
      );
      tassel.position.set(0.95, 2.95, 0.03);
      tassel.visible = false;
      flagRig.add(tassel);

      slots.push({
        index: i,
        flagRig: flagRig,
        clothMesh: clothMesh,
        clothGeo: clothGeo,
        basePositions: basePositions,
        finialStar: finialStar,
        tassel: tassel,
        activeType: null,
        riseProgress: 0
      });
    }

    // 奥の道場大鳥居・冠木門（z = -10.3m）
    const gateGroup = new THREE.Group();
    gateGroup.position.set(0, 0, -10.3);
    scene.add(gateGroup);

    // エンタシス（胴張り）を持つ立体丸柱回転体＋面取り御影石礎石（亀腹）＋青銅根巻金具
    const kamebaraPts = [
      new THREE.Vector2(0.0, -0.82),
      new THREE.Vector2(0.76, -0.82),
      new THREE.Vector2(0.74, -0.12),
      new THREE.Vector2(0.64, 0.08),
      new THREE.Vector2(0.48, 0.22),
      new THREE.Vector2(0.0, 0.24)
    ];
    const kamebaraGeo = new THREE.LatheGeometry(kamebaraPts, 12); // 12面体ノミ切り亀腹礎石

    const nemakiPts = [
      new THREE.Vector2(0.38, 0.20),
      new THREE.Vector2(0.435, 0.22),
      new THREE.Vector2(0.425, 0.56),
      new THREE.Vector2(0.39, 0.62),
      new THREE.Vector2(0.415, 0.68),
      new THREE.Vector2(0.37, 0.72)
    ];
    const nemakiGeo = new THREE.LatheGeometry(nemakiPts, 28);

    const pillarPts = [];
    for (let k = 0; k <= 14; k++) {
      const t = k / 14;
      const entasis = Math.sin(t * Math.PI) * 0.024;
      const rad = lerp(0.39, 0.31, t) + entasis;
      pillarPts.push(new THREE.Vector2(rad, 0.20 + t * 5.28));
    }
    pillarPts.push(new THREE.Vector2(0.0, 5.48));
    const toriiPillarGeo = new THREE.LatheGeometry(pillarPts, 28);

    for (let s = -1; s <= 1; s += 2) {
      const px = s * 5.1;
      const plinth = new THREE.Mesh(kamebaraGeo, mats.mat_04_stoneMasonry);
      plinth.position.x = px;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      gateGroup.add(plinth);

      const collar = new THREE.Mesh(nemakiGeo, mats.mat_13_metalBronze);
      collar.position.x = px;
      collar.castShadow = true;
      gateGroup.add(collar);

      const pillar = new THREE.Mesh(toriiPillarGeo, mats.mat_03_darkTimber);
      pillar.position.x = px;
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      gateGroup.add(pillar);

      addContactAOMesh(gateGroup, mats.mat_26_contactAO, px, -0.44, 0, 1.85, 1.85, 0.78);
    }

    // 反り屋根笠木（島木＋黒鉄反り笠木の2段構成）
    const shimakiCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-6.2, 5.28, 0),
      new THREE.Vector3(-3.0, 5.05, 0),
      new THREE.Vector3(0.0, 4.98, 0),
      new THREE.Vector3(3.0, 5.05, 0),
      new THREE.Vector3(6.2, 5.28, 0)
    ]);
    const shimakiBeam = new THREE.Mesh(
      new THREE.TubeGeometry(shimakiCurve, 32, 0.20, 14, false),
      mats.mat_03_darkTimber
    );
    shimakiBeam.castShadow = true;
    gateGroup.add(shimakiBeam);

    const beamCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-6.65, 5.58, 0),
      new THREE.Vector3(-3.1, 5.26, 0),
      new THREE.Vector3(0.0, 5.18, 0),
      new THREE.Vector3(3.1, 5.26, 0),
      new THREE.Vector3(6.65, 5.58, 0)
    ]);
    const topBeam = new THREE.Mesh(
      new THREE.TubeGeometry(beamCurve, 36, 0.27, 18, false),
      mats.mat_14_metalDarkIron
    );
    topBeam.castShadow = true;
    gateGroup.add(topBeam);

    // 貫（ぬき）＋柱外側へ突き出す彫刻木鼻（楔）＋中央の額束（がくづか）
    const subBeamShape = createRoundedRectShape(11.6, 0.34, 0.08);
    const subBeam = new THREE.Mesh(
      new THREE.ExtrudeGeometry(subBeamShape, {
        depth: 0.34,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 3
      }),
      mats.mat_03_darkTimber
    );
    subBeam.position.set(0, 4.38, -0.17);
    subBeam.castShadow = true;
    gateGroup.add(subBeam);

    // 左右の木鼻（楔）装飾
    const kibanaShape = new THREE.Shape();
    kibanaShape.moveTo(0, -0.18);
    kibanaShape.lineTo(0.68, -0.13);
    kibanaShape.quadraticCurveTo(0.82, 0.0, 0.72, 0.19);
    kibanaShape.lineTo(0, 0.18);
    kibanaShape.closePath();
    const kibanaGeo = new THREE.ExtrudeGeometry(kibanaShape, {
      depth: 0.28,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    for (let s = -1; s <= 1; s += 2) {
      const kb = new THREE.Mesh(kibanaGeo, mats.mat_03_darkTimber);
      kb.scale.x = s;
      kb.position.set(s * 5.42, 4.38, -0.14);
      kb.castShadow = true;
      gateGroup.add(kb);

      // 柱貫通部の青銅楔金具
      const wedge = new THREE.Mesh(
        new THREE.ExtrudeGeometry(createRoundedRectShape(0.14, 0.46, 0.03), { depth: 0.42, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 }),
        mats.mat_13_metalBronze
      );
      wedge.position.set(s * 4.72, 4.38, -0.21);
      gateGroup.add(wedge);
    }

    // 中央の額束（がくづか）＋青銅飾り枠（文字ゼロ）
    const gakuzuka = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(0.56, 0.72, 0.07), {
        depth: 0.30,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2
      }),
      mats.mat_03_darkTimber
    );
    gakuzuka.position.set(0, 4.76, -0.15);
    gakuzuka.castShadow = true;
    gateGroup.add(gakuzuka);

    // 巡目達成メダリオン5基：素のドーナツを廃止し「面取り八稜鏡プレート＋中央四方手裏剣レリーフ」の2層彫金飾りへ刷新
    const mirrorGeo = new THREE.ExtrudeGeometry(createEightLobedMirrorShape(0.28, 0.235), {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 3
    });
    const reliefGeo = new THREE.ExtrudeGeometry(createCurvedWindShurikenShape(0.20, 0.065), {
      depth: 0.035,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });

    const cycleMedallions = [];
    for (let m = 0; m < 5; m++) {
      const mx = -2.8 + m * 1.4;
      const medGroup = new THREE.Group();
      medGroup.position.set(mx, 4.38, 0.22);

      const plateMesh = new THREE.Mesh(mirrorGeo, mats.mat_13_metalBronze);
      plateMesh.castShadow = true;
      const reliefMesh = new THREE.Mesh(reliefGeo, mats.mat_14_metalDarkIron);
      reliefMesh.position.z = 0.042;
      medGroup.add(plateMesh, reliefMesh);

      gateGroup.add(medGroup);
      cycleMedallions.push({ group: medGroup, plate: plateMesh, relief: reliefMesh });
    }

    return {
      slots: slots,
      cycleMedallions: cycleMedallions
    };
  }

  /**
   * 節の膨らみ（約0.85mごとに半径+18%）と自然な先細り湾曲を頂点造形した竹幹チューブジオメトリ
   */
  function createCurvedNodedBambooGeometry(height, baseRad, topRad, bendX, bendZ) {
    const radialSegs = 14;
    const nodeInterval = 0.84;
    const heightSegs = Math.max(26, Math.round(height / 0.24));
    const vertsPerRow = radialSegs + 1;
    const totalVerts = (heightSegs + 1) * vertsPerRow;

    const positions = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const indices = [];

    for (let iy = 0; iy <= heightSegs; iy++) {
      const t = iy / heightSegs;
      const y = t * height;

      // 約 0.84m ごとの節（ふし）二重膨らみ（+18% 輪郭に明確に出る立体節）
      const nodePhase = (y / nodeInterval) % 1;
      const distToNode = Math.min(nodePhase, 1 - nodePhase) * nodeInterval;
      const nodeBulge = Math.exp(-Math.pow(distToNode / 0.036, 2)) * 0.19;
      // 節と節の間のわずかな窪み引き締め
      const internodeDip = -0.025 * Math.sin(nodePhase * Math.PI);

      const r = lerp(baseRad, topRad, Math.pow(t, 0.85)) * (1.0 + nodeBulge + internodeDip);

      // 上へ行くほど緩やかにしなる自然湾曲
      const bendFactor = Math.pow(t, 1.92);
      const cx = bendX * bendFactor;
      const cz = bendZ * bendFactor;

      // 曲げ接線ベクトルに合わせて断面リングを傾ける
      const dBendFactor = (1.92 * Math.pow(Math.max(0.001, t), 0.92)) / height;
      const slopeX = bendX * dBendFactor;
      const slopeZ = bendZ * dBendFactor;

      for (let ix = 0; ix <= radialSegs; ix++) {
        const u = ix / radialSegs;
        const ang = u * Math.PI * 2;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);

        const lx = ca * r;
        const lz = sa * r;
        const ly = -(lx * slopeX + lz * slopeZ);

        const vIdx = iy * vertsPerRow + ix;
        positions[vIdx * 3] = cx + lx;
        positions[vIdx * 3 + 1] = y + ly;
        positions[vIdx * 3 + 2] = cz + lz;

        uvs[vIdx * 2] = u;
        uvs[vIdx * 2 + 1] = y / (nodeInterval * 4.0);
      }
    }

    for (let iy = 0; iy < heightSegs; iy++) {
      for (let ix = 0; ix < radialSegs; ix++) {
        const a = iy * vertsPerRow + ix;
        const b = a + vertsPerRow;
        const c = b + 1;
        const d = a + 1;
        indices.push(a, b, d, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * 潰した十二面体を廃止し、しなる曲面クアッド6枚を扇状・立体交差配置した「笹葉の枝房ジオメトリ」
   * 幅 1.6m × 奥行 1.5m × 垂れ 0.85m
   */
  function createBambooLeafSprayGeometry() {
    const blades = [];
    const configs = [
      { yaw: 0.0, pitch: 0.22, roll: 0.0, w: 1.05, l: 1.28, droop: 0.44, ox: 0.0, oy: 0.04, oz: 0.0 },
      { yaw: -0.52, pitch: 0.30, roll: -0.18, w: 0.96, l: 1.18, droop: 0.48, ox: -0.06, oy: 0.02, oz: 0.02 },
      { yaw: 0.52, pitch: 0.30, roll: 0.18, w: 0.96, l: 1.18, droop: 0.48, ox: 0.06, oy: 0.02, oz: 0.02 },
      { yaw: -0.98, pitch: 0.38, roll: -0.26, w: 0.86, l: 1.05, droop: 0.52, ox: -0.08, oy: -0.02, oz: -0.02 },
      { yaw: 0.98, pitch: 0.38, roll: 0.26, w: 0.86, l: 1.05, droop: 0.52, ox: 0.08, oy: -0.02, oz: -0.02 },
      { yaw: 0.12, pitch: -0.06, roll: 0.08, w: 0.92, l: 1.10, droop: 0.36, ox: 0.0, oy: 0.12, oz: 0.05 }
    ];

    const dummyMat = new THREE.Matrix4();
    const euler = new THREE.Euler();

    for (let b = 0; b < configs.length; b++) {
      const cfg = configs[b];
      const segW = 4;
      const segL = 5;
      const g = new THREE.PlaneGeometry(cfg.w, cfg.l, segW, segL);
      // 根元(v=0 -> local y=-l/2) を原点にし、先端(v=1 -> local y=+l/2) へ伸ばして重みでしならせる
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const px = p.getX(i);
        const py = p.getY(i) + cfg.l * 0.5; // 0 .. cfg.l
        const t = py / cfg.l;
        const archCross = -Math.pow(px / (cfg.w * 0.5), 2) * 0.08;
        const droopY = Math.sin(t * Math.PI * 0.65) * 0.18 - Math.pow(t, 2.0) * cfg.droop + archCross;
        const forwardZ = py * (1.0 - t * 0.14);
        p.setXYZ(i, px, droopY, forwardZ);
      }
      g.computeVertexNormals();

      euler.set(cfg.pitch, cfg.yaw, cfg.roll, 'YXZ');
      dummyMat.makeRotationFromEuler(euler);
      dummyMat.setPosition(cfg.ox, cfg.oy, cfg.oz);
      g.applyMatrix4(dummyMat);
      blades.push(g);
    }

    return mergeSimpleGeometries(blades);
  }

  /**
   * 脱クローン竹林（3種湾曲節竹 × 笹葉スプレイ285房 × 筍16本 × 株立ち14クラスター3層）＋
   * 千鳥飛石・堀縁自然石・青銅飾り鋲・精密接地AOパッドの InstancedMesh 構築（セクション 3-5, 3-6）
   */
  function buildInstancedEnvironment(scene, mats) {
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();

    // 1. 3種類の節付き湾曲竹幹アーキタイプ
    // ① 太く高い親竹 (基準 H=10.4m, 径0.16m -> 半径0.082->0.045, 反り0.80m)
    const culmGeoTall = createCurvedNodedBambooGeometry(10.4, 0.084, 0.046, 0.78, 0.18);
    // ② 中庸の若竹 (基準 H=7.4m, 径0.116m -> 半径0.059->0.032, 反り0.56m)
    const culmGeoMed = createCurvedNodedBambooGeometry(7.4, 0.060, 0.033, 0.54, -0.14);
    // ③ 細く低い添え竹・手前竹 (基準 H=4.8m, 径0.084m -> 半径0.043->0.023, 反り0.38m)
    const culmGeoLow = createCurvedNodedBambooGeometry(4.8, 0.043, 0.023, 0.36, 0.10);

    // 14個の株立ちクラスター（奥の本堂 z<-10, |x|<7.8 と左奥隅櫓 x=-12.5, z=-22.5 への視線の抜けを確保）
    const clusters = [
      // 前景フレーミング株（左右2株：プレイ領域とレイキャストを一切妨げず画面左右端を縁取る）
      { cx: -8.7, cz: 8.5, spread: 0.75, count: 5, layer: 'FORE' },
      { cx: 8.8, cz: 8.7, spread: 0.75, count: 5, layer: 'FORE' },

      // 中景メイン竹林（8株：杉苔築山の上に群生し斜光の木漏れ日影を白川砂庭に落とす）
      { cx: -15.6, cz: 3.4, spread: 1.15, count: 8, layer: 'MID' },
      { cx: -16.4, cz: -3.2, spread: 1.25, count: 9, layer: 'MID' },
      { cx: -15.2, cz: -9.8, spread: 1.10, count: 8, layer: 'MID' },
      { cx: -8.9, cz: -13.6, spread: 0.85, count: 6, layer: 'MID' }, // 本堂と隅櫓の間を引き立てる中株
      { cx: 9.2, cz: -14.2, spread: 1.05, count: 8, layer: 'MID' },
      { cx: 15.4, cz: -9.4, spread: 1.20, count: 9, layer: 'MID' },
      { cx: 16.5, cz: -2.6, spread: 1.20, count: 8, layer: 'MID' },
      { cx: 15.8, cz: 4.0, spread: 1.10, count: 7, layer: 'MID' },

      // 遠景バック竹林（4株：中景の隙間を奥で受け止め夕靄フォグへ溶け込む深林シルエット）
      { cx: -23.5, cz: -14.8, spread: 1.45, count: 9, layer: 'FAR' },
      { cx: -17.6, cz: -25.2, spread: 1.40, count: 8, layer: 'FAR' }, // 隅櫓の左奥背後
      { cx: 15.8, cz: -23.8, spread: 1.45, count: 9, layer: 'FAR' },
      { cx: 24.2, cz: -13.5, spread: 1.40, count: 9, layer: 'FAR' }
    ];

    const tallRecords = [];
    const medRecords = [];
    const lowRecords = [];
    const shootRecords = [];

    // 竹1本ごとの色相パレット（深い青竹 #2a5c34 / 鮮やかな若竹 #5fa142 / 黄味を帯びた古竹 #7d8738）
    const bambooPalette = [
      new THREE.Color(0x2a5c34),
      new THREE.Color(0x37723b),
      new THREE.Color(0x5fa142),
      new THREE.Color(0x4d8c3e),
      new THREE.Color(0x7d8738),
      new THREE.Color(0x6b8236)
    ];

    let seedCounter = 1;
    for (let ci = 0; ci < clusters.length; ci++) {
      const cl = clusters[ci];
      for (let k = 0; k < cl.count; k++) {
        seedCounter++;
        const rLocal = (0.18 + Math.pow(hash1(seedCounter * 1.7), 0.75) * 0.82) * cl.spread;
        const aLocal = hash1(seedCounter * 3.1) * Math.PI * 2;
        const bx = cl.cx + Math.cos(aLocal) * rLocal;
        const bz = cl.cz + Math.sin(aLocal) * rLocal;
        const by = cl.layer === 'FORE' ? -0.54 : getTsukiyamaHeight(bx, bz) - 0.05;

        // 外側へ自然に扇状に傾きしなるヨー角（道場中心から外向き＋ランダムばらつき）
        const outwardYaw = Math.atan2( bz + 2.0, bx ) + (hash1(seedCounter * 5.3) - 0.5) * 1.15;
        const tiltX = (hash1(seedCounter * 7.9) - 0.5) * 0.07;
        const tiltZ = (hash1(seedCounter * 11.3) - 0.5) * 0.07;

        let archetype = 'MED';
        if (cl.layer === 'FORE') {
          archetype = k < 2 ? 'TALL' : k < 4 ? 'MED' : 'LOW';
        } else if (cl.layer === 'FAR') {
          archetype = k < 6 ? 'TALL' : 'MED';
        } else {
          archetype = k < 3 ? 'TALL' : k < 6 ? 'MED' : 'LOW';
        }

        const hScale = 0.86 + hash1(seedCounter * 13.7) * 0.28;
        const rScale = 0.88 + hash1(seedCounter * 17.1) * 0.26;
        const palCol = bambooPalette[(seedCounter + k) % bambooPalette.length].clone();
        if (cl.layer === 'FAR') {
          palCol.multiplyScalar(0.68); // 遠景深林は落ち着いた暗緑に締める
        } else if (cl.layer === 'FORE') {
          palCol.multiplyScalar(0.76); // 前景は逆光シルエット気味に引き締める
        }

        const rec = {
          x: bx,
          y: by,
          z: bz,
          yaw: outwardYaw,
          tiltX: tiltX,
          tiltZ: tiltZ,
          hScale: hScale,
          rScale: rScale,
          color: palCol,
          layer: cl.layer,
          archetype: archetype
        };

        if (archetype === 'TALL') tallRecords.push(rec);
        else if (archetype === 'MED') medRecords.push(rec);
        else lowRecords.push(rec);
      }

      // 各クラスター株元にタケノコ（筍）を1〜2本配置（合計16本）
      const shootsHere = ci < 2 || ci % 4 === 0 ? 1 : ci < 6 ? 2 : 1;
      for (let sh = 0; sh < shootsHere && shootRecords.length < 16; sh++) {
        const sa = hash1((ci + 1) * 29.3 + sh * 7.1) * Math.PI * 2;
        const sr = 0.45 + hash1((ci + 1) * 31.7 + sh) * (cl.spread * 0.75);
        const sx = cl.cx + Math.cos(sa) * sr;
        const sz = cl.cz + Math.sin(sa) * sr;
        const sy = cl.layer === 'FORE' ? -0.54 : getTsukiyamaHeight(sx, sz) - 0.02;
        shootRecords.push({
          x: sx,
          y: sy,
          z: sz,
          scale: 0.78 + hash1(ci * 19 + sh * 5) * 0.48,
          yaw: sa,
          tilt: (hash1(ci * 23 + sh) - 0.5) * 0.18
        });
      }
    }

    function populateBambooInst(geo, records) {
      const inst = new THREE.InstancedMesh(geo, mats.mat_18_bambooStalk, records.length);
      inst.castShadow = true;
      inst.receiveShadow = true;
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        dummy.position.set(r.x, r.y, r.z);
        dummy.rotation.set(r.tiltX, r.yaw, r.tiltZ, 'YXZ');
        dummy.scale.set(r.rScale, r.hScale, r.rScale);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        inst.setColorAt(i, r.color);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      scene.add(inst);
      return inst;
    }

    populateBambooInst(culmGeoTall, tallRecords);
    populateBambooInst(culmGeoMed, medRecords);
    populateBambooInst(culmGeoLow, lowRecords);

    // 2. 笹葉の枝房スプレイ InstancedMesh（各竹の上部節 2〜4 箇所から湾曲位置に正確に追従して枝垂れる）
    const allCulms = tallRecords.concat(medRecords, lowRecords);
    const sprayRecords = [];
    for (let i = 0; i < allCulms.length; i++) {
      const c = allCulms[i];
      const baseH = c.archetype === 'TALL' ? 10.4 : c.archetype === 'MED' ? 7.4 : 4.8;
      const bX = c.archetype === 'TALL' ? 0.78 : c.archetype === 'MED' ? 0.54 : 0.36;
      const bZ = c.archetype === 'TALL' ? 0.18 : c.archetype === 'MED' ? -0.14 : 0.10;
      const sprayCount = c.layer === 'FORE' ? 2 : c.archetype === 'TALL' ? 3 : c.archetype === 'MED' ? 3 : 2;

      for (let s = 0; s < sprayCount; s++) {
        // 前景竹の葉は画面上端コーナーのみをかすめ、プレイ領域を絶対に遮らない高さ t=0.72..0.94 に配置
        const tNode =
          c.layer === 'FORE'
            ? 0.74 + s * 0.16
            : 0.54 + (s / Math.max(1, sprayCount - 1)) * 0.38 + (hash1(i * 11 + s * 3) - 0.5) * 0.05;
        const bendF = Math.pow(tNode, 1.92);
        const localX = bX * bendF * c.rScale;
        const localY = baseH * tNode * c.hScale;
        const localZ = bZ * bendF * c.rScale;

        const cy = Math.cos(c.yaw);
        const sy = Math.sin(c.yaw);
        const wx = c.x + localX * cy + localZ * sy;
        const wy = c.y + localY;
        const wz = c.z - localX * sy + localZ * cy;

        // 前景株でアリーナ中央側(|x| < 6.4m)へ張り出す枝は外側へ回して視界を100%クリアに保つ
        let branchYaw = c.yaw + (s - 1) * 1.15 + (hash1(i * 17 + s * 7) - 0.5) * 0.7;
        if (c.layer === 'FORE') {
          branchYaw = c.x < 0 ? Math.PI + (s - 0.5) * 0.55 : (s - 0.5) * 0.55;
        }

        const sunLit = clamp((tNode - 0.45) * 1.4, 0, 1);
        const leafCol = new THREE.Color().setHSL(
          0.27 + (hash1(i * 23 + s) - 0.5) * 0.05,
          0.42 + sunLit * 0.16,
          c.layer === 'FAR' ? 0.24 + sunLit * 0.12 : c.layer === 'FORE' ? 0.26 + sunLit * 0.12 : 0.34 + sunLit * 0.22
        );

        sprayRecords.push({
          x: wx,
          y: wy,
          z: wz,
          yaw: branchYaw,
          pitch: 0.12 + (1 - tNode) * 0.22,
          scale: (0.86 + hash1(i * 29 + s * 13) * 0.38) * (c.archetype === 'LOW' ? 0.82 : 1.0),
          color: leafCol
        });
      }
    }

    const sprayGeo = createBambooLeafSprayGeometry();
    const leafInst = new THREE.InstancedMesh(sprayGeo, mats.mat_19_bambooFoliage, sprayRecords.length);
    leafInst.castShadow = true;
    leafInst.receiveShadow = false;
    for (let i = 0; i < sprayRecords.length; i++) {
      const sp = sprayRecords[i];
      dummy.position.set(sp.x, sp.y, sp.z);
      dummy.rotation.set(sp.pitch, sp.yaw, 0, 'YXZ');
      dummy.scale.setScalar(sp.scale);
      dummy.updateMatrix();
      leafInst.setMatrixAt(i, dummy.matrix);
      leafInst.setColorAt(i, sp.color);
    }
    leafInst.instanceMatrix.needsUpdate = true;
    if (leafInst.instanceColor) leafInst.instanceColor.needsUpdate = true;
    scene.add(leafInst);

    // 3. 株元のタケノコ（筍）16本（円錐回転体＋茶褐色竹皮テクスチャ）
    const shootPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.14, 0.02),
      new THREE.Vector2(0.155, 0.14),
      new THREE.Vector2(0.125, 0.30),
      new THREE.Vector2(0.072, 0.48),
      new THREE.Vector2(0.022, 0.62),
      new THREE.Vector2(0.0, 0.66)
    ];
    const shootGeo = new THREE.LatheGeometry(shootPts, 16);
    const shootInst = new THREE.InstancedMesh(shootGeo, mats.mat_35_takenokoHusk, shootRecords.length);
    shootInst.castShadow = true;
    shootInst.receiveShadow = true;
    for (let i = 0; i < shootRecords.length; i++) {
      const sh = shootRecords[i];
      dummy.position.set(sh.x, sh.y, sh.z);
      dummy.rotation.set(sh.tilt, sh.yaw, -sh.tilt * 0.6);
      dummy.scale.setScalar(sh.scale);
      dummy.updateMatrix();
      shootInst.setMatrixAt(i, dummy.matrix);
    }
    shootInst.instanceMatrix.needsUpdate = true;
    scene.add(shootInst);

    // 4. 白川砂の上に千鳥掛け配置した平らな自然石の飛石（とびいし）18個
    const stepStonePts = [
      new THREE.Vector2(0.0, 0.075),
      new THREE.Vector2(0.36, 0.072),
      new THREE.Vector2(0.45, 0.048),
      new THREE.Vector2(0.47, 0.0),
      new THREE.Vector2(0.0, 0.0)
    ];
    const stepStoneGeo = new THREE.LatheGeometry(stepStonePts, 14);
    const spPos = stepStoneGeo.attributes.position;
    for (let i = 0; i < spPos.count; i++) {
      const vx = spPos.getX(i);
      const vy = spPos.getY(i);
      const vz = spPos.getZ(i);
      const n = 0.88 + 0.16 * Math.sin(vx * 6.2 + vz * 5.1);
      spPos.setXYZ(i, vx * n * 1.12, vy, vz * n * 0.94);
    }
    stepStoneGeo.computeVertexNormals();

    // 太鼓橋北詰(z=-12.8)から本堂へ、および左右の白川砂回廊へ連なる千鳥飛石座標
    const steppingCoords = [
      // 太鼓橋奥 → 本堂正面石段への参道千鳥列
      { x: -0.22, z: -13.15, s: 1.05 },
      { x: 0.26, z: -13.95, s: 0.98 },
      { x: -0.18, z: -14.75, s: 1.08 },
      { x: 0.20, z: -15.55, s: 1.02 },
      // 左回廊（白川砂 x ≈ -10.8..-12.2）千鳥飛石列
      { x: -2.4, z: -13.5, s: 0.94 },
      { x: -4.6, z: -13.8, s: 0.98 },
      { x: -7.2, z: -13.3, s: 0.92 },
      { x: -9.8, z: -11.8, s: 1.02 },
      { x: -11.2, z: -8.6, s: 0.96 },
      { x: -11.6, z: -4.8, s: 1.04 },
      { x: -11.1, z: -1.0, s: 0.94 },
      { x: -11.5, z: 2.8, s: 1.00 },
      // 右回廊（白川砂 x ≈ +10.8..+12.2）千鳥飛石列
      { x: 2.5, z: -13.5, s: 0.95 },
      { x: 4.8, z: -13.8, s: 0.96 },
      { x: 7.4, z: -13.2, s: 0.92 },
      { x: 10.0, z: -11.6, s: 1.02 },
      { x: 11.3, z: -8.2, s: 0.98 },
      { x: 11.5, z: -4.2, s: 1.04 }
    ];

    const stepStoneInst = new THREE.InstancedMesh(stepStoneGeo, mats.mat_04_stoneMasonry, steppingCoords.length);
    stepStoneInst.castShadow = true;
    stepStoneInst.receiveShadow = true;
    for (let i = 0; i < steppingCoords.length; i++) {
      const st = steppingCoords[i];
      dummy.position.set(st.x, -0.54, st.z);
      dummy.rotation.set(0, i * 1.15, 0);
      dummy.scale.set(st.s, 1.0, st.s * 0.92);
      dummy.updateMatrix();
      stepStoneInst.setMatrixAt(i, dummy.matrix);
      tmpCol.setRGB(0.88 + (i % 3) * 0.06, 0.89 + (i % 2) * 0.05, 0.92);
      stepStoneInst.setColorAt(i, tmpCol);
    }
    stepStoneInst.instanceMatrix.needsUpdate = true;
    if (stepStoneInst.instanceColor) stepStoneInst.instanceColor.needsUpdate = true;
    scene.add(stepStoneInst);

    // 5. 築山株元・水堀際の苔むした景石64個
    const rockGeo = new THREE.IcosahedronGeometry(0.42, 2);
    const rPos = rockGeo.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const vx = rPos.getX(i);
      const vy = rPos.getY(i);
      const vz = rPos.getZ(i);
      const n = 0.80 + 0.24 * Math.sin(vx * 5.1 + vy * 3.7) * Math.cos(vz * 4.3);
      rPos.setXYZ(i, vx * n * 1.25, vy * n * 0.64, vz * n);
    }
    rockGeo.computeVertexNormals();

    const rockRecords = [];
    // 株元の添え苔石（各竹クラスターに2個ずつ = 28個）
    for (let ci = 0; ci < clusters.length; ci++) {
      const cl = clusters[ci];
      for (let m = 0; m < 2; m++) {
        const ra = ci * 2.1 + m * 2.8;
        const rx = cl.cx + Math.cos(ra) * (cl.spread * 0.68);
        const rz = cl.cz + Math.sin(ra) * (cl.spread * 0.68);
        const ry = cl.layer === 'FORE' ? -0.54 : getTsukiyamaHeight(rx, rz);
        rockRecords.push({ x: rx, y: ry + 0.06, z: rz, aoY: ry + 0.012, s: 0.78 + ((ci + m) % 4) * 0.18 });
      }
    }
    // 枯山水白川砂の四隅・延石際に配した枯山水組石（石組 20個）
    const zenRockGroups = [
      { x: -12.6, z: -12.2, s: 1.35 },
      { x: -13.3, z: -11.5, s: 0.85 },
      { x: 12.7, z: -12.0, s: 1.28 },
      { x: 13.4, z: -11.2, s: 0.82 },
      { x: -12.8, z: 6.4, s: 1.22 },
      { x: -12.1, z: 7.1, s: 0.78 },
      { x: 12.8, z: 6.6, s: 1.25 },
      { x: 12.0, z: 7.2, s: 0.80 }
    ];
    for (let zri = 0; zri < zenRockGroups.length; zri++) {
      const zr = zenRockGroups[zri];
      rockRecords.push({ x: zr.x, y: -0.54 + zr.s * 0.12, z: zr.z, aoY: -0.528, s: zr.s });
    }

    const stoneInst = new THREE.InstancedMesh(rockGeo, mats.mat_04_stoneMasonry, rockRecords.length);
    stoneInst.castShadow = true;
    stoneInst.receiveShadow = true;
    for (let i = 0; i < rockRecords.length; i++) {
      const rk = rockRecords[i];
      dummy.position.set(rk.x, rk.y, rk.z);
      dummy.rotation.set(0, i * 1.37, 0);
      dummy.scale.setScalar(rk.s);
      dummy.updateMatrix();
      stoneInst.setMatrixAt(i, dummy.matrix);
    }
    stoneInst.instanceMatrix.needsUpdate = true;
    scene.add(stoneInst);

    // 6. 竹・筍・飛石・景石すべての正確な地表高さ密着 AO パッド（浮きゼロ +0.012m）
    const totalAOCount = allCulms.length + shootRecords.length + steppingCoords.length + rockRecords.length;
    const aoGeo = new THREE.PlaneGeometry(1, 1);
    aoGeo.rotateX(-Math.PI * 0.5);
    const aoInst = new THREE.InstancedMesh(aoGeo, mats.mat_26_contactAO, totalAOCount);
    aoInst.renderOrder = 1;
    let aoIdx = 0;

    for (let i = 0; i < allCulms.length; i++) {
      const c = allCulms[i];
      const groundY = c.layer === 'FORE' ? -0.54 : getTsukiyamaHeight(c.x, c.z);
      dummy.position.set(c.x, groundY + 0.014, c.z);
      dummy.rotation.set(0, 0, 0);
      const radAO = c.archetype === 'TALL' ? 0.92 : c.archetype === 'MED' ? 0.72 : 0.56;
      dummy.scale.set(radAO, 1, radAO);
      dummy.updateMatrix();
      aoInst.setMatrixAt(aoIdx++, dummy.matrix);
    }
    for (let i = 0; i < shootRecords.length; i++) {
      const sh = shootRecords[i];
      dummy.position.set(sh.x, sh.y + 0.032, sh.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.62 * sh.scale, 1, 0.62 * sh.scale);
      dummy.updateMatrix();
      aoInst.setMatrixAt(aoIdx++, dummy.matrix);
    }
    for (let i = 0; i < steppingCoords.length; i++) {
      const st = steppingCoords[i];
      dummy.position.set(st.x, -0.528, st.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1.22 * st.s, 1, 1.12 * st.s);
      dummy.updateMatrix();
      aoInst.setMatrixAt(aoIdx++, dummy.matrix);
    }
    for (let i = 0; i < rockRecords.length; i++) {
      const rk = rockRecords[i];
      dummy.position.set(rk.x, rk.aoY, rk.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1.38 * rk.s, 1, 1.22 * rk.s);
      dummy.updateMatrix();
      aoInst.setMatrixAt(aoIdx++, dummy.matrix);
    }
    aoInst.instanceMatrix.needsUpdate = true;
    scene.add(aoInst);

    // 7. アリーナ木枠レールの鍛造青銅飾り鋲56個
    const studCount = 56;
    const studPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.085, 0),
      new THREE.Vector2(0.07, 0.05),
      new THREE.Vector2(0, 0.075)
    ];
    const studInst = new THREE.InstancedMesh(
      new THREE.LatheGeometry(studPts, 16),
      mats.mat_13_metalBronze,
      studCount
    );
    let sIdx = 0;
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < 22 && sIdx < studCount; k++) {
        const sz = -7.35 + k * 0.7;
        dummy.position.set(side * 4.82, 0.46, sz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        studInst.setMatrixAt(sIdx++, dummy.matrix);
      }
    }
    for (let end = -1; end <= 1; end += 2) {
      for (let b = -1; b <= 1; b += 2) {
        for (let m = 0; m < 3 && sIdx < studCount; m++) {
          dummy.position.set(b * (3.0 + m * 0.65), 0.46, end * 7.98);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          studInst.setMatrixAt(sIdx++, dummy.matrix);
        }
      }
    }
    while (sIdx < studCount) {
      dummy.position.set(0, -50, 0);
      dummy.updateMatrix();
      studInst.setMatrixAt(sIdx++, dummy.matrix);
    }
    studInst.instanceMatrix.needsUpdate = true;
    scene.add(studInst);
  }

  /**
   * 3層の遠景連山レイヤー（ndcY = +0.66〜+0.91）＋ 夕靄リボン4枚の構築（セクション 3-7.2）
   */
  function buildLayeredMountainsAndMist(scene, mats) {
    const layers = [
      // 近景里山稜線 (r=44m, y=4.2〜7.2m -> ndcY≈+0.67..+0.74, 暗青緑 #15242c)
      { radius: 44, minPeak: 4.2, maxPeak: 7.2, color: 0x15242c, seed: 1.1, freqA: 5, freqB: 11, freqC: 19 },
      // 中景山脈 (r=68m, y=7.5〜11.6m -> ndcY≈+0.76..+0.84, 群青紫 #212d52)
      { radius: 68, minPeak: 7.5, maxPeak: 11.6, color: 0x212d52, seed: 2.7, freqA: 4, freqB: 9, freqC: 17 },
      // 遠景高山連峰 (r=98m, y=10.5〜15.8m -> ndcY≈+0.83..+0.91, 鋭い峰シルエット #2f3764)
      { radius: 98, minPeak: 10.5, maxPeak: 15.8, color: 0x2f3764, seed: 4.3, freqA: 6, freqB: 13, freqC: 23 }
    ];

    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const radialSegs = 96;
      const heightSegs = 5;
      const geo = new THREE.CylinderGeometry(L.radius, L.radius * 1.07, 1.0, radialSegs, heightSegs, true);
      const pos = geo.attributes.position;

      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i) + 0.5; // 0 (bottom) .. 1 (ridge top)
        const vz = pos.getZ(i);
        const ang = Math.atan2(vz, vx);

        const w1 = Math.sin(ang * L.freqA + L.seed) * 0.5 + 0.5;
        const w2 = Math.cos(ang * L.freqB + L.seed * 2.1) * 0.5 + 0.5;
        const w3 = Math.sin(ang * L.freqC - L.seed * 1.4) * 0.5 + 0.5;
        // 遠景ほど鋭い高山ピークを持たせる
        const ridgeNorm = Math.pow(clamp(w1 * 0.50 + w2 * 0.32 + w3 * 0.18, 0, 1), li === 2 ? 1.25 : 0.95);
        const peakY = lerp(L.minPeak, L.maxPeak, ridgeNorm);
        const baseY = -1.6;

        // 中腹の尾根ひだ凹凸
        const fold = (1.0 - Math.abs(vy - 0.55)) * (w2 - 0.5) * 2.4;
        pos.setXYZ(i, vx + Math.cos(ang) * fold, lerp(baseY, peakY, vy), vz + Math.sin(ang) * fold);
      }
      geo.computeVertexNormals();

      // mat_25_distantMountain を1インスタンス InstancedMesh で大気色分け（未登録マテリアルを増やさない）
      const mInst = new THREE.InstancedMesh(geo, mats.mat_25_distantMountain, 1);
      const d = new THREE.Object3D();
      d.updateMatrix();
      mInst.setMatrixAt(0, d.matrix);
      mInst.setColorAt(0, new THREE.Color(L.color));
      mInst.instanceMatrix.needsUpdate = true;
      mInst.instanceColor.needsUpdate = true;
      mInst.castShadow = false;
      mInst.receiveShadow = false;
      scene.add(mInst);
    }

    // 中景竹林と建物の足元（y=0.4〜2.4m, z=-15〜-34m）にたなびく夕靄リボンメッシュ4枚
    const mistRibbons = [];
    const mistConfigs = [
      { x: -7.5, y: 1.25, z: -17.0, w: 22.0, h: 2.1, rotY: 0.12, phase: 0.0 },
      { x: 8.2, y: 1.45, z: -18.5, w: 22.0, h: 2.2, rotY: -0.14, phase: 1.6 },
      { x: 0.0, y: 1.85, z: -26.0, w: 34.0, h: 2.8, rotY: 0.03, phase: 3.1 },
      { x: -2.0, y: 2.25, z: -33.0, w: 42.0, h: 3.2, rotY: -0.04, phase: 4.7 }
    ];
    for (let i = 0; i < mistConfigs.length; i++) {
      const mc = mistConfigs[i];
      const mGeo = new THREE.PlaneGeometry(mc.w, mc.h, 16, 2);
      const mp = mGeo.attributes.position;
      for (let v = 0; v < mp.count; v++) {
        const px = mp.getX(v);
        mp.setZ(v, Math.sin((px / mc.w) * Math.PI * 2) * 1.4);
      }
      mGeo.computeVertexNormals();
      const mesh = new THREE.Mesh(mGeo, mats.mat_36_eveningMist);
      mesh.position.set(mc.x, mc.y, mc.z);
      mesh.rotation.y = mc.rotY;
      mesh.renderOrder = 2;
      scene.add(mesh);
      mistRibbons.push({ mesh: mesh, baseX: mc.x, phase: mc.phase });
    }
    return mistRibbons;
  }

  /**
   * 反りのある和風瓦屋根スラブを作成するヘルパー（入母屋本堂・火の見隅櫓用）
   */
  function createCurvedRoofGeometry(width, depth, riseH, flare) {
    const segX = 18;
    const segZ = 14;
    const topGeo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    topGeo.rotateX(-Math.PI * 0.5);
    const pos = topGeo.attributes.position;
    const hw = width * 0.5;
    const hd = depth * 0.5;

    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const pz = pos.getZ(i);
      const nx = Math.abs(px) / hw; // 0(中央) .. 1(妻端)
      const nz = Math.abs(pz) / hd; // 0(棟) .. 1(軒先)

      // 入母屋風：前後勾配と左右寄棟勾配の組み合わせ＋日本建築特有の美しい軒反り（凹曲線）
      const hipMix = Math.max(nz, Math.max(0, (nx - 0.44) / 0.56));
      const concaveCurve = Math.pow(1.0 - hipMix, 1.55);
      // 瓦の畝リブ
      const tileRib = Math.sin(px * 13.5) * 0.018 * (0.2 + hipMix * 0.8);
      const cornerLift = Math.pow(nx * nz, 2.2) * flare;
      const py = concaveCurve * riseH + cornerLift + tileRib;
      pos.setY(i, py);
    }
    topGeo.computeVertexNormals();
    return topGeo;
  }

  /**
   * 中景の忍者道場境内建築群（z = -10.5〜-25.0m）の構築（セクション 3-7.3）
   * - 石造りの反り太鼓橋 (z = -11.3m)
   * - 道場母屋（本堂）：入母屋黒鉄瓦屋根（幅13.5m, 棟高 y=6.8m）＋欅柱列＋暖かく灯る木桟入り障子戸4面
   * - 左右の白壁土塀（瓦屋根笠木・腰板古木・漆喰壁, x=±6.5〜±16.5m, z=-14.0〜-17.5m, 高さ2.5m）
   * - 左奥の火の見隅櫓（x=-12.5m, z=-22.5m, 高さ8.8m）
   */
  function buildMidgroundDojoArchitecture(scene, mats) {
    const compound = new THREE.Group();
    scene.add(compound);

    // 1. 石造りの反り太鼓橋（後方の水堀 z=-9.8..-12.8m を跨いで本堂参道へ続くアーチ石橋）
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(0, 0, -11.3);
    compound.add(bridgeGroup);

    const archSpan = 3.3;
    const bridgeW = 2.9;
    const archShape = new THREE.Shape();
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const sz = (t - 0.5) * archSpan;
      const sy = -0.34 + Math.sin(t * Math.PI) * 0.82;
      if (i === 0) archShape.moveTo(sz, sy);
      else archShape.lineTo(sz, sy);
    }
    for (let i = 20; i >= 0; i--) {
      const t = i / 20;
      const sz = (t - 0.5) * archSpan;
      const sy = -0.78 + Math.sin(t * Math.PI) * 0.86;
      archShape.lineTo(sz, sy);
    }
    archShape.closePath();

    const archGeo = new THREE.ExtrudeGeometry(archShape, {
      depth: bridgeW,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 3
    });
    archGeo.rotateY(Math.PI * 0.5);
    archGeo.translate(-bridgeW * 0.5, 0, 0);
    const bridgeDeck = new THREE.Mesh(archGeo, mats.mat_04_stoneMasonry);
    bridgeDeck.castShadow = true;
    bridgeDeck.receiveShadow = true;
    bridgeGroup.add(bridgeDeck);

    // 太鼓橋の左右石欄干（手すり）と4本の擬宝珠付き親柱
    const railPts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      railPts.push(new THREE.Vector3(0, 0.14 + Math.sin(t * Math.PI) * 0.80, (t - 0.5) * archSpan));
    }
    const bridgeRailCurve = new THREE.CatmullRomCurve3(railPts);
    const bridgeRailGeo = new THREE.TubeGeometry(bridgeRailCurve, 20, 0.065, 10, false);

    const bridgePostPts = [
      new THREE.Vector2(0, -0.55),
      new THREE.Vector2(0.14, -0.55),
      new THREE.Vector2(0.12, 0.24),
      new THREE.Vector2(0.15, 0.30),
      new THREE.Vector2(0.08, 0.42),
      new THREE.Vector2(0, 0.48)
    ];
    const bridgePostGeo = new THREE.LatheGeometry(bridgePostPts, 16);

    for (let s = -1; s <= 1; s += 2) {
      const bx = s * (bridgeW * 0.5 - 0.06);
      const handrail = new THREE.Mesh(bridgeRailGeo, mats.mat_04_stoneMasonry);
      handrail.position.x = bx;
      handrail.castShadow = true;
      bridgeGroup.add(handrail);

      for (let e = -1; e <= 1; e += 2) {
        const bPost = new THREE.Mesh(bridgePostGeo, mats.mat_13_metalBronze);
        bPost.position.set(bx, 0.0, e * (archSpan * 0.48));
        bPost.castShadow = true;
        bridgeGroup.add(bPost);
      }
    }
    addContactAOMesh(bridgeGroup, mats.mat_34_contactAORect, 0, -0.525, 1.55, 3.6, 1.1, 0.78);
    addContactAOMesh(bridgeGroup, mats.mat_34_contactAORect, 0, -0.525, -1.55, 3.6, 1.1, 0.78);

    // 2. 道場母屋（本堂：x=0, z=-19.5m, 建物幅13.5m, 大棟高 y=6.8m）
    const hondoGroup = new THREE.Group();
    hondoGroup.position.set(0, 0, -19.5);
    compound.add(hondoGroup);

    // 石積み基壇＋正面石段＋檜縁側
    const podiumGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(14.0, 5.4, 0.28), {
      depth: 0.76,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 3
    });
    podiumGeo.rotateX(-Math.PI * 0.5);
    const podium = new THREE.Mesh(podiumGeo, mats.mat_04_stoneMasonry);
    podium.position.y = -0.56;
    podium.castShadow = true;
    podium.receiveShadow = true;
    hondoGroup.add(podium);
    addContactAOMesh(hondoGroup, mats.mat_34_contactAORect, 0, -0.525, 0.1, 15.6, 6.8, 0.88);

    // 正面参道石段（3段）
    for (let st = 0; st < 3; st++) {
      const stepGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(3.4, 0.52, 0.06), {
        depth: 0.22,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 2
      });
      stepGeo.rotateX(-Math.PI * 0.5);
      const stepMesh = new THREE.Mesh(stepGeo, mats.mat_04_stoneMasonry);
      stepMesh.position.set(0, -0.54 + st * 0.22, 3.25 - st * 0.36);
      stepMesh.castShadow = true;
      stepMesh.receiveShadow = true;
      hondoGroup.add(stepMesh);
    }

    // 縁側木床
    const verandaGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(13.4, 4.8, 0.16), {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    verandaGeo.rotateX(-Math.PI * 0.5);
    const veranda = new THREE.Mesh(verandaGeo, mats.mat_03_darkTimber);
    veranda.position.y = 0.20;
    veranda.receiveShadow = true;
    hondoGroup.add(veranda);

    // 本堂壁体（両脇の漆喰袖壁＋奥の暗部壁）
    const hallBackGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(12.2, 3.4, 0.12), {
      depth: 3.15,
      bevelEnabled: false
    });
    hallBackGeo.rotateX(-Math.PI * 0.5);
    const hallBody = new THREE.Mesh(hallBackGeo, mats.mat_33_shikkuiPlaster);
    hallBody.position.set(0, 0.34, -0.15);
    hallBody.castShadow = true;
    hallBody.receiveShadow = true;
    hondoGroup.add(hallBody);

    // 太い欅の丸柱列（正面6本）＋頭貫梁
    const hondoPillarGeo = new THREE.CylinderGeometry(0.18, 0.21, 3.15, 20);
    for (let p = 0; p < 6; p++) {
      const px = -5.75 + p * 2.3;
      const col = new THREE.Mesh(hondoPillarGeo, mats.mat_03_darkTimber);
      col.position.set(px, 1.92, 1.62);
      col.castShadow = true;
      hondoGroup.add(col);
    }
    const lintel = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(12.6, 0.26, 0.04), { depth: 0.28, bevelEnabled: false }),
      mats.mat_03_darkTimber
    );
    lintel.position.set(0, 3.24, 1.48);
    hondoGroup.add(lintel);

    // 穏やかな暖色琥珀灯りが透ける「木桟入り障子戸 4面」（intensity: 0.65 ＋ 縦横の黒木桟メッシュ）
    const shojiMat = mats.mat_17_washiLit.clone();
    shojiMat.emissive.setHex(0xff9636);
    shojiMat.emissiveIntensity = 0.65;

    const shojiPanelGeo = new THREE.PlaneGeometry(1.96, 1.92);
    const wainscotGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(2.02, 0.64, 0.03), { depth: 0.08, bevelEnabled: false });
    const vBarGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.92, 6);
    const hBarGeo = new THREE.CylinderGeometry(0.016, 0.016, 1.96, 6);
    hBarGeo.rotateZ(Math.PI * 0.5);

    const shojiCentersX = [-3.45, -1.15, 1.15, 3.45];
    for (let si = 0; si < 4; si++) {
      const sx = shojiCentersX[si];
      const doorGrp = new THREE.Group();
      doorGrp.position.set(sx, 0, 1.56);

      const lowerBoard = new THREE.Mesh(wainscotGeo, mats.mat_03_darkTimber);
      lowerBoard.position.set(0, 0.68, -0.02);
      doorGrp.add(lowerBoard);

      const paper = new THREE.Mesh(shojiPanelGeo, shojiMat);
      paper.position.set(0, 1.96, 0.02);
      doorGrp.add(paper);

      // 縦桟5本・横桟6本
      for (let vb = -2; vb <= 2; vb++) {
        const bar = new THREE.Mesh(vBarGeo, mats.mat_03_darkTimber);
        bar.position.set(vb * 0.46, 1.96, 0.045);
        doorGrp.add(bar);
      }
      for (let hb = 0; hb <= 5; hb++) {
        const bar = new THREE.Mesh(hBarGeo, mats.mat_03_darkTimber);
        bar.position.set(0, 1.02 + hb * 0.37, 0.045);
        doorGrp.add(bar);
      }
      hondoGroup.add(doorGrp);
    }

    // 障子前の縁側をほんのり照らす暖色漏れ灯り
    const shojiSpillLight = new THREE.PointLight(0xff9838, 0.55, 11.0, 1.8);
    shojiSpillLight.position.set(0, 2.1, 2.6);
    hondoGroup.add(shojiSpillLight);

    // 反りのある入母屋黒鉄瓦大屋根（幅14.6m, 軒下暗部を作り大棟高 y=6.8m へ聳える）
    // 軒裏の暗い野地板（軒下の深い陰影 L < 0.06 を確実に成立させる）
    const soffitGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(14.5, 6.2, 0.2), {
      depth: 0.14,
      bevelEnabled: false
    });
    soffitGeo.rotateX(-Math.PI * 0.5);
    const soffit = new THREE.Mesh(soffitGeo, mats.mat_03_darkTimber);
    soffit.position.set(0, 3.36, 0.05);
    soffit.castShadow = true;
    hondoGroup.add(soffit);

    const mainRoofGeo = createCurvedRoofGeometry(14.8, 6.6, 3.15, 0.38);
    const mainRoof = new THREE.Mesh(mainRoofGeo, mats.mat_14_metalDarkIron);
    mainRoof.position.set(0, 3.44, 0.05);
    mainRoof.castShadow = true;
    mainRoof.receiveShadow = true;
    hondoGroup.add(mainRoof);

    // 入母屋の左右妻破風（白漆喰三角形妻壁）
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-1.35, 0);
    gableShape.lineTo(1.35, 0);
    gableShape.lineTo(0, 1.45);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.16, bevelEnabled: false });
    gableGeo.rotateY(Math.PI * 0.5);
    for (let s = -1; s <= 1; s += 2) {
      const gWall = new THREE.Mesh(gableGeo, mats.mat_33_shikkuiPlaster);
      gWall.position.set(s * 3.85, 5.05, 0.05);
      hondoGroup.add(gWall);
    }

    // 正面中央の千鳥破風（ちどりはふ）＋青銅懸魚飾り
    const frontGableRoofShape = new THREE.Shape();
    frontGableRoofShape.moveTo(-2.35, 0);
    frontGableRoofShape.quadraticCurveTo(-1.1, 0.72, 0, 1.48);
    frontGableRoofShape.quadraticCurveTo(1.1, 0.72, 2.35, 0);
    frontGableRoofShape.lineTo(1.95, -0.16);
    frontGableRoofShape.lineTo(0, 1.12);
    frontGableRoofShape.lineTo(-1.95, -0.16);
    frontGableRoofShape.closePath();
    const frontGableMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(frontGableRoofShape, {
        depth: 1.55,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 2
      }),
      mats.mat_14_metalDarkIron
    );
    frontGableMesh.position.set(0, 4.18, 1.05);
    frontGableMesh.castShadow = true;
    hondoGroup.add(frontGableMesh);

    const frontGablePlaster = new THREE.Mesh(
      new THREE.ExtrudeGeometry(gableShape, { depth: 0.12, bevelEnabled: false }),
      mats.mat_33_shikkuiPlaster
    );
    frontGablePlaster.scale.set(1.28, 0.78, 1);
    frontGablePlaster.position.set(0, 4.12, 2.42);
    hondoGroup.add(frontGablePlaster);

    const gegyo = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createStarShape(4, 0.26, 0.10), { depth: 0.06, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 }),
      mats.mat_15_metalGold
    );
    gegyo.position.set(0, 4.86, 2.62);
    hondoGroup.add(gegyo);

    // 大棟（おおむね）瓦＋両端の鬼瓦（棟高 y = 6.80m に到達）
    const ridgeBeam = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(8.6, 0.32, 0.08), {
        depth: 0.36,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 2
      }),
      mats.mat_14_metalDarkIron
    );
    ridgeBeam.position.set(0, 6.56, -0.13);
    ridgeBeam.castShadow = true;
    hondoGroup.add(ridgeBeam);

    const onigawaraGeo = new THREE.ExtrudeGeometry(createEightLobedMirrorShape(0.36, 0.26), {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    onigawaraGeo.rotateY(Math.PI * 0.5);
    for (let s = -1; s <= 1; s += 2) {
      const oni = new THREE.Mesh(onigawaraGeo, mats.mat_13_metalBronze);
      oni.position.set(s * 4.32, 6.68, 0.05);
      oni.castShadow = true;
      hondoGroup.add(oni);
    }

    // 3. 左右の白壁土塀（x = ±6.5〜±16.5m, z = -14.5〜-17.2m, 高さ 2.5m）
    function buildEarthenWallSegment(len, x, z, rotY) {
      const wGrp = new THREE.Group();
      wGrp.position.set(x, 0, z);
      wGrp.rotation.y = rotY;

      // 石垣基礎 (y=-0.58..+0.26)
      const baseG = new THREE.ExtrudeGeometry(createRoundedRectShape(len, 0.52, 0.08), {
        depth: 0.84,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2
      });
      baseG.rotateX(-Math.PI * 0.5);
      const baseM = new THREE.Mesh(baseG, mats.mat_04_stoneMasonry);
      baseM.position.y = -0.58;
      baseM.castShadow = true;
      baseM.receiveShadow = true;
      wGrp.add(baseM);

      // 腰板古木 (y=+0.26..+1.05)
      const wainG = new THREE.ExtrudeGeometry(createRoundedRectShape(len - 0.08, 0.38, 0.04), {
        depth: 0.80,
        bevelEnabled: false
      });
      wainG.rotateX(-Math.PI * 0.5);
      const wainM = new THREE.Mesh(wainG, mats.mat_03_darkTimber);
      wainM.position.y = 0.26;
      wainM.castShadow = true;
      wainM.receiveShadow = true;
      wGrp.add(wainM);

      // 灰白漆喰壁 (#9a9488, y=+1.05..+2.24)
      const plasG = new THREE.ExtrudeGeometry(createRoundedRectShape(len - 0.10, 0.34, 0.04), {
        depth: 1.20,
        bevelEnabled: false
      });
      plasG.rotateX(-Math.PI * 0.5);
      const plasM = new THREE.Mesh(plasG, mats.mat_33_shikkuiPlaster);
      plasM.position.y = 1.05;
      plasM.castShadow = true;
      plasM.receiveShadow = true;
      wGrp.add(plasM);

      // 黒瓦屋根笠木 (y=+2.22..+2.56)
      const copeShape = new THREE.Shape();
      copeShape.moveTo(-0.44, 0);
      copeShape.lineTo(0, 0.32);
      copeShape.lineTo(0.44, 0);
      copeShape.lineTo(0.38, -0.06);
      copeShape.lineTo(-0.38, -0.06);
      copeShape.closePath();
      const copeG = new THREE.ExtrudeGeometry(copeShape, {
        depth: len + 0.24,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 2
      });
      copeG.rotateY(Math.PI * 0.5);
      copeG.translate(-(len + 0.24) * 0.5, 2.24, 0);
      const copeM = new THREE.Mesh(copeG, mats.mat_14_metalDarkIron);
      copeM.castShadow = true;
      wGrp.add(copeM);

      addContactAOMesh(wGrp, mats.mat_34_contactAORect, 0, -0.525, 0, len + 0.9, 1.3, 0.80);
      compound.add(wGrp);
    }

    buildEarthenWallSegment(5.4, -9.1, -16.8, 0.06);
    buildEarthenWallSegment(5.2, -14.1, -15.3, 0.38);
    buildEarthenWallSegment(5.4, 9.1, -16.8, -0.06);
    buildEarthenWallSegment(5.2, 14.1, -15.3, -0.38);

    // 4. 左奥の火の見隅櫓（x = -12.5m, z = -22.5m, 高さ 8.8m）
    const turret = new THREE.Group();
    turret.position.set(-12.5, 0, -22.5);
    turret.rotation.y = 0.16;
    compound.add(turret);

    // 城郭石垣台座（勾配付きの4角錐台回転体 y=-0.6..+2.3m）
    const turretBasePts = [
      new THREE.Vector2(0.0, -0.60),
      new THREE.Vector2(2.45, -0.60),
      new THREE.Vector2(2.15, 0.85),
      new THREE.Vector2(1.92, 2.30),
      new THREE.Vector2(0.0, 2.30)
    ];
    const turretStone = new THREE.Mesh(new THREE.LatheGeometry(turretBasePts, 4), mats.mat_04_stoneMasonry);
    turretStone.rotation.y = Math.PI * 0.25;
    turretStone.castShadow = true;
    turretStone.receiveShadow = true;
    turret.add(turretStone);
    addContactAOMesh(turret, mats.mat_34_contactAORect, 0, -0.51, 0, 4.4, 4.4, 0.84);

    // 初層白漆喰壁＋古木腰板 (y=2.3..4.8m)
    const tFloor1Geo = new THREE.ExtrudeGeometry(createRoundedRectShape(2.65, 2.65, 0.08), {
      depth: 2.55,
      bevelEnabled: false
    });
    tFloor1Geo.rotateX(-Math.PI * 0.5);
    const tFloor1 = new THREE.Mesh(tFloor1Geo, mats.mat_33_shikkuiPlaster);
    tFloor1.position.y = 2.30;
    tFloor1.castShadow = true;
    turret.add(tFloor1);

    // 初層腰屋根 (y=4.65..5.45m)
    const tRoof1 = new THREE.Mesh(createCurvedRoofGeometry(4.2, 4.2, 0.88, 0.22), mats.mat_14_metalDarkIron);
    tRoof1.position.y = 4.65;
    tRoof1.castShadow = true;
    turret.add(tRoof1);

    // 二層物見室（白漆喰＋高欄手すり＋暖色武者窓 y=5.3..7.1m）
    const tFloor2Geo = new THREE.ExtrudeGeometry(createRoundedRectShape(1.95, 1.95, 0.06), {
      depth: 1.85,
      bevelEnabled: false
    });
    tFloor2Geo.rotateX(-Math.PI * 0.5);
    const tFloor2 = new THREE.Mesh(tFloor2Geo, mats.mat_33_shikkuiPlaster);
    tFloor2.position.y = 5.30;
    tFloor2.castShadow = true;
    turret.add(tFloor2);

    const balustrade = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createHollowRoundedRectShape(2.45, 2.45, 0.08, 2.15, 2.15, 0.06), {
        depth: 0.36,
        bevelEnabled: false
      }).rotateX(-Math.PI * 0.5),
      mats.mat_03_darkTimber
    );
    balustrade.position.y = 5.35;
    turret.add(balustrade);

    // 物見室の灯り窓
    const turretWin = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.72), shojiMat);
    turretWin.position.set(0, 6.28, 0.99);
    turret.add(turretWin);
    for (let b = -2; b <= 2; b++) {
      const lattice = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 6), mats.mat_03_darkTimber);
      lattice.position.set(b * 0.20, 6.28, 1.01);
      turret.add(lattice);
    }

    // 二層反り本屋根 (y=7.0..8.35m) ＋ 頂部の青銅宝珠相輪 (y=8.85m)
    const tRoof2 = new THREE.Mesh(createCurvedRoofGeometry(3.45, 3.45, 1.32, 0.26), mats.mat_14_metalDarkIron);
    tRoof2.position.y = 7.02;
    tRoof2.castShadow = true;
    turret.add(tRoof2);

    const spirePts = [
      new THREE.Vector2(0.0, 8.26),
      new THREE.Vector2(0.22, 8.30),
      new THREE.Vector2(0.11, 8.48),
      new THREE.Vector2(0.15, 8.58),
      new THREE.Vector2(0.06, 8.74),
      new THREE.Vector2(0.0, 8.86)
    ];
    const turretSpire = new THREE.Mesh(new THREE.LatheGeometry(spirePts, 16), mats.mat_13_metalBronze);
    turret.add(turretSpire);
  }

  /**
   * ゴール受け敷居溝（z=±8.18m, 深さ-0.22m）・四隅青銅金具・手前石畳踏み段＆左右置石笹下草（セクション 3-3.2, 3-7.4）
   */
  function buildArenaArchitecturalTrimAndForeground(scene, mats) {
    // 1. 手前・奥のゴール開口部外側（z = ±8.18m, x = -2.55..+2.55m）の「ゴール受け敷居溝（深さ -0.22m）」
    const troughOuterW = 5.36;
    const troughOuterD = 0.62;
    const troughWallShape = createHollowRoundedRectShape(troughOuterW, troughOuterD, 0.14, 4.92, 0.36, 0.08);
    const troughWallGeo = new THREE.ExtrudeGeometry(troughWallShape, {
      depth: 0.26,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2
    });
    troughWallGeo.rotateX(-Math.PI * 0.5);

    const troughFloorGeo = new THREE.PlaneGeometry(5.05, 0.44);
    troughFloorGeo.rotateX(-Math.PI * 0.5);

    const slatGeo = new THREE.CylinderGeometry(0.022, 0.022, 4.92, 8);
    slatGeo.rotateZ(Math.PI * 0.5);

    for (let end = -1; end <= 1; end += 2) {
      const tz = end * 8.18;
      const tGrp = new THREE.Group();
      tGrp.position.set(0, 0, tz);

      const frame = new THREE.Mesh(troughWallGeo, mats.mat_03_darkTimber);
      frame.position.y = -0.24;
      frame.castShadow = true;
      frame.receiveShadow = true;
      tGrp.add(frame);

      // 深さ -0.22m の黒鉄受け底面＋格子ルーバー棒3本＋内部暗がりAO
      const bottom = new THREE.Mesh(troughFloorGeo, mats.mat_14_metalDarkIron);
      bottom.position.y = -0.22;
      bottom.receiveShadow = true;
      tGrp.add(bottom);

      for (let s = -1; s <= 1; s++) {
        const slat = new THREE.Mesh(slatGeo, mats.mat_14_metalDarkIron);
        slat.position.set(0, -0.17, s * 0.10);
        tGrp.add(slat);
      }

      addContactAOMesh(tGrp, mats.mat_34_contactAORect, 0, -0.205, 0, 5.1, 0.46, 0.88);
      scene.add(tGrp);
    }

    // 2. アリーナ四隅を締める鍛造青銅L字コーナー隅金具（4箇所）
    const lShape = new THREE.Shape();
    lShape.moveTo(0, 0);
    lShape.lineTo(0.82, 0);
    lShape.lineTo(0.82, 0.36);
    lShape.lineTo(0.36, 0.36);
    lShape.lineTo(0.36, 0.82);
    lShape.lineTo(0, 0.82);
    lShape.closePath();
    const cornerBracketGeo = new THREE.ExtrudeGeometry(lShape, {
      depth: 0.46,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    cornerBracketGeo.rotateX(-Math.PI * 0.5);

    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        const brk = new THREE.Mesh(cornerBracketGeo, mats.mat_13_metalBronze);
        brk.scale.set(-sx, 1, sz);
        brk.position.set(sx * 5.08, 0.01, sz * 8.24);
        brk.castShadow = true;
        scene.add(brk);
      }
    }

    // 3. 手前フレーミング要素（z = +8.55〜+9.55m）：一段低い石畳の踏み石段（y = -0.28m）
    const stepLandingGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(6.8, 0.86, 0.18), {
      depth: 0.28,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 3
    });
    stepLandingGeo.rotateX(-Math.PI * 0.5);
    const stepLanding = new THREE.Mesh(stepLandingGeo, mats.mat_04_stoneMasonry);
    stepLanding.position.set(0, -0.56, 8.95);
    stepLanding.castShadow = true;
    stepLanding.receiveShadow = true;
    scene.add(stepLanding);
    addContactAOMesh(scene, mats.mat_34_contactAORect, 0, -0.44, 9.0, 7.4, 1.25, 0.76);

    // 左右手前端（x = ±6.35m, z = +8.75m, 石垣基礎テラス上）の低い苔むした置石・笹下草（プレイ領域とレイキャストは一切遮らない）
    const foreRockGeo = new THREE.IcosahedronGeometry(0.46, 2);
    const frPos = foreRockGeo.attributes.position;
    for (let i = 0; i < frPos.count; i++) {
      const vx = frPos.getX(i);
      const vy = frPos.getY(i);
      const vz = frPos.getZ(i);
      const n = 0.82 + 0.20 * Math.sin(vx * 5.2 + vz * 4.4);
      frPos.setXYZ(i, vx * n * 1.35, vy * n * 0.52, vz * n * 1.05);
    }
    foreRockGeo.computeVertexNormals();

    const sasaSprayGeo = createBambooLeafSprayGeometry();

    for (let side = -1; side <= 1; side += 2) {
      const fx = side * 6.15;
      const fz = 8.65;
      const fGrp = new THREE.Group();
      fGrp.position.set(fx, -0.02, fz);

      const mainStone = new THREE.Mesh(foreRockGeo, mats.mat_04_stoneMasonry);
      mainStone.position.y = 0.14;
      mainStone.rotation.y = side * 0.6;
      mainStone.castShadow = true;
      mainStone.receiveShadow = true;
      fGrp.add(mainStone);

      const subStone = new THREE.Mesh(foreRockGeo, mats.mat_30_forestMossSoil);
      subStone.scale.set(0.68, 0.62, 0.68);
      subStone.position.set(side * 0.42, 0.08, 0.24);
      subStone.castShadow = true;
      fGrp.add(subStone);

      // 低い笹下草（外側へ傾け高さ y<=0.38m に抑える）
      const sasa = new THREE.Mesh(sasaSprayGeo, mats.mat_19_bambooFoliage);
      sasa.scale.setScalar(0.54);
      sasa.position.set(side * 0.22, 0.26, 0.12);
      sasa.rotation.set(0.24, side > 0 ? 0.35 : Math.PI - 0.35, 0, 'YXZ');
      sasa.castShadow = true;
      fGrp.add(sasa);

      addContactAOMesh(fGrp, mats.mat_26_contactAO, 0.1 * side, 0.025, 0.08, 1.65, 1.25, 0.85);
      scene.add(fGrp);
    }
  }

  /**
   * 分化パーティクルジオメトリ（SPARK=鋭い八面ダイヤ閃光、CONFETTI=薄型和紙短冊、SMOKE=重なり合う柔らか煙塊）
   */
  function buildParticleGeometries() {
    const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
    sparkGeo.scale(0.62, 0.62, 2.35);

    const confettiGeo = new THREE.PlaneGeometry(0.19, 0.115, 2, 1);
    const cp = confettiGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const px = cp.getX(i);
      cp.setZ(i, px * px * 1.4);
    }
    confettiGeo.computeVertexNormals();

    // 4つの丸みローブが重なり合う柔らかい煙塊ジオメトリ（単一の素の球を廃止）
    const lobes = [];
    const lobeOffsets = [
      { x: 0.0, y: 0.0, z: 0.0, r: 0.11 },
      { x: 0.065, y: 0.035, z: 0.03, r: 0.085 },
      { x: -0.06, y: 0.025, z: -0.035, r: 0.082 },
      { x: 0.01, y: 0.068, z: -0.02, r: 0.076 }
    ];
    for (let i = 0; i < lobeOffsets.length; i++) {
      const lo = lobeOffsets[i];
      const g = new THREE.IcosahedronGeometry(lo.r, 1);
      g.translate(lo.x, lo.y, lo.z);
      lobes.push(g);
    }
    const smokeGeo = mergeSimpleGeometries(lobes);

    return {
      SPARK: sparkGeo,
      CONFETTI: confettiGeo,
      SMOKE: smokeGeo
    };
  }

  /**
   * 道場アリーナ・3段階外庭・水堀・中景建築群・3層連山・宵空・IBL・照明の全体構築
   */
  function createWorld(container) {
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.04;
    }
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1026);
    scene.fog = new THREE.FogExp2(0x26294c, 0.0082);

    // プロシージャルIBL（PMREMGenerator による環境マップ生成 -> scene.environment）
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const iblSourceTex = createIBLCanvasTexture();
    const iblRenderTarget = pmremGenerator.fromEquirectangular(iblSourceTex);
    scene.environment = iblRenderTarget.texture;
    iblSourceTex.dispose();
    pmremGenerator.dispose();

    // 透視投影カメラ刷新（俯角 -19.7°、上端仰角 +5.8° で空・連山から手前ストライカー全体まで階層収容）
    const camera = new THREE.PerspectiveCamera(51, width / height, 0.2, 260);
    camera.position.set(0, 7.6, 16.6);
    camera.lookAt(0, 1.35, -0.9);

    const textures = window.NinjaTextures.buildAllTextures();
    const mats = createMaterialRegistry(textures);

    // 1. 宵空グラデーション・夕雲・三日月天球ドーム SphereGeometry(185, 48, 32)
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(185, 48, 32),
      mats.mat_24_skyGradientDome
    );
    scene.add(skyDome);

    // 2. 3層連山リング（r=44m, 68m, 98m）＋ 夕靄リボン4枚
    const mistRibbons = buildLayeredMountainsAndMist(scene, mats);

    // 3. 外周を取り囲む立体的な杉苔の築山（つきやま）土塁 PlaneGeometry(180, 180, 72, 72)
    const tsukiyamaGeo = new THREE.PlaneGeometry(180, 180, 72, 72);
    tsukiyamaGeo.rotateX(-Math.PI * 0.5);
    const tPos = tsukiyamaGeo.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      const tx = tPos.getX(i);
      const tz = tPos.getZ(i);
      tPos.setY(i, getTsukiyamaHeight(tx, tz));
    }
    tsukiyamaGeo.computeVertexNormals();
    const tsukiyamaMesh = new THREE.Mesh(tsukiyamaGeo, mats.mat_30_forestMossSoil);
    tsukiyamaMesh.receiveShadow = true;
    scene.add(tsukiyamaMesh);

    // 4. 延石縁石で区切られた枯山水・白川砂の中庭（y = -0.54m、水堀開口部を正確にくり抜き 2.0m×2.0m 実寸UV投影）
    const moatCenterZ = -0.8;
    const moatW = 17.8;
    const moatL = 24.4;
    const gravelCenterZ = -1.0;
    const gravelW = 29.4;
    const gravelL = 27.4;

    const gravelShape = createRoundedRectShape(gravelW, gravelL, 3.2, 0, -gravelCenterZ);
    const moatHole = writeRoundedRectPath(new THREE.Path(), moatW, moatL, 2.4, 0, -moatCenterZ);
    gravelShape.holes.push(moatHole);

    const gravelGeo = new THREE.ShapeGeometry(gravelShape, 28);
    gravelGeo.rotateX(-Math.PI * 0.5);
    // 1リピート = 実寸 2.0m × 2.0m (512px/m) のワールド座標UV割り当て
    const gPos = gravelGeo.attributes.position;
    const gUv = gravelGeo.attributes.uv;
    for (let i = 0; i < gPos.count; i++) {
      gUv.setXY(i, gPos.getX(i) / 2.0, gPos.getZ(i) / 2.0);
    }
    const gravelMesh = new THREE.Mesh(gravelGeo, mats.mat_02_karesansuiGravel);
    gravelMesh.position.y = -0.54;
    gravelMesh.receiveShadow = true;
    scene.add(gravelMesh);

    // 堀外周と白川砂の境界「内側延石縁石」（幅 0.28m、水堀外周石垣壁として y=-0.84..y=-0.39m まで立ち上がる）
    const innerCurbShape = createHollowRoundedRectShape(moatW + 0.56, moatL + 0.56, 2.55, moatW, moatL, 2.4);
    const innerCurbGeo = new THREE.ExtrudeGeometry(innerCurbShape, {
      depth: 0.43,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2
    });
    innerCurbGeo.rotateX(-Math.PI * 0.5);
    const innerCurbMesh = new THREE.Mesh(innerCurbGeo, mats.mat_04_stoneMasonry);
    innerCurbMesh.position.set(0, -0.84, moatCenterZ);
    innerCurbMesh.castShadow = true;
    innerCurbMesh.receiveShadow = true;
    scene.add(innerCurbMesh);

    // 白川砂と外周杉苔築山の境界「外側延石縁石」（高さ 0.14m、幅 0.28m）
    const outerCurbShape = createHollowRoundedRectShape(gravelW + 0.56, gravelL + 0.56, 3.35, gravelW, gravelL, 3.2);
    const outerCurbGeo = new THREE.ExtrudeGeometry(outerCurbShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2
    });
    outerCurbGeo.rotateX(-Math.PI * 0.5);
    const outerCurbMesh = new THREE.Mesh(outerCurbGeo, mats.mat_04_stoneMasonry);
    outerCurbMesh.position.set(0, -0.62, gravelCenterZ);
    outerCurbMesh.castShadow = true;
    outerCurbMesh.receiveShadow = true;
    scene.add(outerCurbMesh);

    // 5. 沈み込んだ石積み水堀（y = -0.82m 暗い濡れ石の堀底 / y = -0.46m 鏡面フレネル水面）
    const moatBottomShape = createRoundedRectShape(moatW + 0.2, moatL + 0.2, 2.4);
    const moatBottomGeo = new THREE.ShapeGeometry(moatBottomShape, 24);
    moatBottomGeo.rotateX(-Math.PI * 0.5);
    const moatBottomInst = new THREE.InstancedMesh(moatBottomGeo, mats.mat_04_stoneMasonry, 1);
    const mbDummy = new THREE.Object3D();
    mbDummy.position.set(0, -0.82, moatCenterZ);
    mbDummy.updateMatrix();
    moatBottomInst.setMatrixAt(0, mbDummy.matrix);
    moatBottomInst.setColorAt(0, new THREE.Color(0x141e2b)); // 濃紺灰の濡れ石堀底
    moatBottomInst.instanceMatrix.needsUpdate = true;
    moatBottomInst.instanceColor.needsUpdate = true;
    moatBottomInst.receiveShadow = true;
    scene.add(moatBottomInst);

    const waterShape = createRoundedRectShape(moatW, moatL, 2.4);
    const waterGeo = new THREE.ShapeGeometry(waterShape, 28);
    waterGeo.rotateX(-Math.PI * 0.5);
    const waterMesh = new THREE.Mesh(waterGeo, mats.mat_05_waterMoat);
    waterMesh.position.set(0, -0.46, moatCenterZ);
    waterMesh.receiveShadow = true;
    scene.add(waterMesh);

    // 6. 城郭石垣の道場土台（堀底 y=-0.82m までしっかり根入れされた面取り石垣 ＋ 矩形SDF Contact AO）
    const stoneBaseShape = createRoundedRectShape(13.3, 18.3, 0.85);
    const stoneBaseGeo = new THREE.ExtrudeGeometry(stoneBaseShape, {
      depth: 0.78,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 4
    });
    stoneBaseGeo.rotateX(-Math.PI * 0.5);
    const stoneFoundation = new THREE.Mesh(stoneBaseGeo, mats.mat_04_stoneMasonry);
    stoneFoundation.position.set(0, -0.82, 0);
    stoneFoundation.receiveShadow = true;
    stoneFoundation.castShadow = true;
    scene.add(stoneFoundation);
    addContactAOMesh(scene, mats.mat_34_contactAORect, 0, -0.448, 0, 15.6, 20.8, 0.80);

    // 7. 道場アリーナの檜縁甲板（法線分類投影UVにより上面は 0..1 平面UV、側面ベベルは欅框木端UVを連続投影）
    const floorShape = createRoundedRectShape(9.5, 15.9, 0.32);
    const floorGeo = new THREE.ExtrudeGeometry(floorShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 3
    });
    floorGeo.computeVertexNormals();
    floorGeo.computeBoundingBox();
    const fBox = floorGeo.boundingBox;
    const fSpanX = Math.max(1e-5, fBox.max.x - fBox.min.x);
    const fSpanY = Math.max(1e-5, fBox.max.y - fBox.min.y);
    const fUv = floorGeo.attributes.uv;
    const fPos = floorGeo.attributes.position;
    const fNorm = floorGeo.attributes.normal;
    for (let i = 0; i < fPos.count; i++) {
      const px = fPos.getX(i);
      const py = fPos.getY(i);
      const pz = fPos.getZ(i);
      const nz = fNorm.getZ(i);
      if (Math.abs(nz) > 0.7) {
        // 水平上面・底面：0..1 平面正規化投影
        const u = (px - fBox.min.x) / fSpanX;
        const v = (py - fBox.min.y) / fSpanY;
        fUv.setXY(i, u, v);
      } else {
        // 側面・ベベル面：外周濃色欅框領域(u = 0.012..0.052)に沿った木端連続UVで側面伸びを完全解消
        const perim = ((px + py) * 0.06) % 0.75;
        const uEdge = 0.015 + clamp((pz + 0.03) / 0.22, 0, 1) * 0.035;
        const vEdge = 0.12 + Math.abs(perim);
        fUv.setXY(i, uEdge, vEdge);
      }
    }
    floorGeo.rotateX(-Math.PI * 0.5);
    const arenaFloor = new THREE.Mesh(floorGeo, mats.mat_01_hinokiFloor);
    arenaFloor.position.y = -0.15;
    arenaFloor.receiveShadow = true;
    scene.add(arenaFloor);

    // ゴール受け敷居溝（z=±8.18m, 深さ-0.22m）・四隅青銅金具・手前踏み石段・置石笹下草
    buildArenaArchitecturalTrimAndForeground(scene, mats);

    // 床に彫り込まれた3重の発光円環紋様（蓄積②の光レベルに呼応して段階点灯）
    const floorCrestRings = [];
    const crestRadii = [1.15, 1.85, 2.55];
    for (let c = 0; c < 3; c++) {
      const cMat = mats.mat_21_energyAuraRing.clone();
      cMat.opacity = 0.09;
      cMat.emissiveIntensity = 0.22;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(crestRadii[c], 0.032, 12, 56),
        cMat
      );
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 0.014;
      scene.add(ring);
      floorCrestRings.push(ring);
    }

    // 左右とゴール脇の面取り木枠バンパーレール（矩形SDF接触影 contactAORect 使用）
    const sideRailShape = createRoundedRectShape(0.44, 15.8, 0.14);
    const sideRailGeo = new THREE.ExtrudeGeometry(sideRailShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 5
    });
    sideRailGeo.rotateX(-Math.PI * 0.5);

    for (let side = -1; side <= 1; side += 2) {
      const rail = new THREE.Mesh(sideRailGeo, mats.mat_03_darkTimber);
      rail.position.set(side * 4.82, 0.0, 0);
      rail.castShadow = true;
      rail.receiveShadow = true;
      scene.add(rail);
      addContactAOMesh(scene, mats.mat_34_contactAORect, side * 4.80, 0.013, 0, 0.92, 16.5, 0.78);
    }

    const endSegmentW = 4.6 - 2.55 + 0.35;
    const endRailShape = createRoundedRectShape(endSegmentW, 0.44, 0.14);
    const endRailGeo = new THREE.ExtrudeGeometry(endRailShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 5
    });
    endRailGeo.rotateX(-Math.PI * 0.5);

    const postPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.32, 0),
      new THREE.Vector2(0.28, 0.65),
      new THREE.Vector2(0.34, 0.74),
      new THREE.Vector2(0.22, 0.92),
      new THREE.Vector2(0, 1.02)
    ];
    const cornerPostGeo = new THREE.LatheGeometry(postPts, 24);

    for (let end = -1; end <= 1; end += 2) {
      for (let side = -1; side <= 1; side += 2) {
        const seg = new THREE.Mesh(endRailGeo, mats.mat_03_darkTimber);
        seg.position.set(side * 3.75, 0, end * 7.98);
        seg.castShadow = true;
        seg.receiveShadow = true;
        scene.add(seg);
        addContactAOMesh(scene, mats.mat_34_contactAORect, side * 3.75, 0.013, end * 7.98, 2.85, 0.92, 0.78);

        const goalPost = new THREE.Mesh(cornerPostGeo, mats.mat_13_metalBronze);
        goalPost.position.set(side * 2.62, 0, end * 7.98);
        goalPost.castShadow = true;
        scene.add(goalPost);
        addContactAOMesh(scene, mats.mat_26_contactAO, side * 2.62, 0.015, end * 7.98, 0.98, 0.98, 0.85);
      }
    }

    // 決着・不成立時に自陣床に浮かぶ「次ラリー召喚陣リング」
    const serveSummonGroup = new THREE.Group();
    serveSummonGroup.position.set(0, 0.025, 5.2);
    const summonOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.06, 14, 48),
      mats.mat_23_serveSummonRing
    );
    summonOuter.rotation.x = Math.PI * 0.5;
    const summonInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.04, 14, 40),
      mats.mat_23_serveSummonRing
    );
    summonInner.rotation.x = Math.PI * 0.5;
    serveSummonGroup.add(summonOuter, summonInner);
    serveSummonGroup.visible = false;
    scene.add(serveSummonGroup);

    // 8. 照明設計（明暗ダイナミックレンジ拡大＋斜光シャドウ ±24m＋寒色リム＋道場暖色プール光）
    const hemiLight = new THREE.HemisphereLight(0x41589c, 0x1a110b, 0.34);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffb974, 1.55);
    sunLight.position.set(-16.5, 11.8, -5.8);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 1.5;
    sunLight.shadow.camera.far = 68;
    sunLight.shadow.camera.left = -24;
    sunLight.shadow.camera.right = 24;
    sunLight.shadow.camera.top = 26;
    sunLight.shadow.camera.bottom = -22;
    sunLight.shadow.bias = -0.00035;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.02;
    }
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x5882ff, 0.52);
    rimLight.position.set(12.0, 9.5, -14.0);
    scene.add(rimLight);

    // 道場舞台を暖かく浮かび上がらせる局所暖色プール光（外周の暗い竹林・堀との明暗勾配を作る）
    const dojoPoolLightCenter = new THREE.PointLight(0xff9a44, 0.48, 22, 1.6);
    dojoPoolLightCenter.position.set(0, 5.2, 0.2);
    scene.add(dojoPoolLightCenter);

    const dojoPoolLightNear = new THREE.PointLight(0xffa458, 0.34, 15, 1.6);
    dojoPoolLightNear.position.set(0, 3.6, 5.8);
    scene.add(dojoPoolLightNear);

    // 9. 中景境内建築群（太鼓橋・本堂・白壁土塀・火の見隅櫓）＋ 脱クローン竹林・飛石
    buildMidgroundDojoArchitecture(scene, mats);
    buildInstancedEnvironment(scene, mats);

    // 10. 蓄積①・蓄積②・キャラクター・ストライカー・3層チャクラ玉・変わり身丸太
    const bannerGallery = buildBannerGallery(scene, mats);
    const lanterns = buildDojoLanterns(scene, mats);
    const opponentNinja = buildComicalOpponentNinja(mats);
    scene.add(opponentNinja.root);

    const opponentLog = buildSubstitutionLog(mats);
    scene.add(opponentLog);

    const playerLog = buildSubstitutionLog(mats);
    playerLog.position.set(0, 0, 6.4);
    scene.add(playerLog);

    const playerPaddle = buildPlayerPaddle(mats);
    scene.add(playerPaddle.root);

    const energyOrb = buildEnergyOrb(scene, mats);

    // 11. 形状分化パーティクルプール（SPARK: 八面ダイヤ閃光 / CONFETTI: 和紙短冊 / SMOKE: 多重煙塊）
    const particles = [];
    const particleGeos = buildParticleGeometries();
    for (let i = 0; i < 90; i++) {
      const pMat = mats.mat_29_particleSpark.clone();
      const pMesh = new THREE.Mesh(particleGeos.SPARK, pMat);
      pMesh.visible = false;
      scene.add(pMesh);
      particles.push({
        mesh: pMesh,
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        life: 0,
        maxLife: 0.6,
        kind: 'SPARK'
      });
    }

    // 動的透視投影カメラ状態（セクション 3-1.1 基準値）
    const cameraRig = {
      x: 0,
      y: 7.6,
      z: 16.6,
      lookX: 0,
      lookY: 1.35,
      lookZ: -0.9,
      fov: 51,
      portraitBoost: 0,
      portraitBack: 0,
      portraitLift: 0,
      shakeAmp: 0,
      impulseZ: 0
    };

    const raycaster = new THREE.Raycaster();
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitVec = new THREE.Vector3();

    function screenToArenaXZ(clientX, clientY) {
      const rect = renderer.domElement.getBoundingClientRect();
      const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      const ndcY = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
      const hit = raycaster.ray.intersectPlane(floorPlane, hitVec);
      if (!hit) return { x: 0, z: 6.0 };
      return { x: hit.x, z: hit.z };
    }

    function spawnBurst(x, y, z, count, colorHex, speedScale, kind) {
      let spawned = 0;
      const pKind = kind || 'SPARK';
      for (let i = 0; i < particles.length && spawned < count; i++) {
        const p = particles[i];
        if (p.active) continue;
        p.active = true;
        p.kind = pKind;
        p.mesh.geometry = particleGeos[pKind] || particleGeos.SPARK;
        p.x = x + (Math.random() - 0.5) * 0.35;
        p.y = y + Math.random() * 0.25;
        p.z = z + (Math.random() - 0.5) * 0.35;
        const ang = Math.random() * Math.PI * 2;
        const spd = (1.5 + Math.random() * 4.5) * (speedScale || 1);
        p.vx = Math.cos(ang) * spd;
        p.vy = (pKind === 'CONFETTI' ? 4.5 : 2.2) + Math.random() * 3.8;
        p.vz = Math.sin(ang) * spd;
        p.rx = Math.random() * Math.PI * 2;
        p.ry = Math.random() * Math.PI * 2;
        p.rz = Math.random() * Math.PI * 2;
        p.vrx = (Math.random() - 0.5) * 11.0;
        p.vry = (Math.random() - 0.5) * 11.0;
        p.vrz = (Math.random() - 0.5) * 11.0;
        p.maxLife = pKind === 'CONFETTI' ? 1.4 : pKind === 'SMOKE' ? 0.78 : 0.48;
        p.life = p.maxLife;
        p.mesh.material.color.setHex(colorHex);
        p.mesh.material.emissive.setHex(pKind === 'SMOKE' ? 0x262a38 : colorHex);
        p.mesh.material.emissiveIntensity = pKind === 'SMOKE' ? 0.18 : pKind === 'CONFETTI' ? 0.65 : 1.45;
        p.mesh.visible = true;
        spawned++;
      }
    }

    function triggerCameraImpulse(dollyZ, shake) {
      cameraRig.impulseZ = clamp(cameraRig.impulseZ + dollyZ, -2.2, 1.8);
      cameraRig.shakeAmp = Math.max(cameraRig.shakeAmp, shake || 0);
    }

    /**
     * 毎フレームの3Dシーン同期・共鳴演出・動的透視カメラ更新
     */
    function syncWithState(state, dt, elapsedSec) {
      // 水面の波紋スクロールと夕靄リボンの緩やかな漂い
      textures.waterRipple.map.offset.x = elapsedSec * 0.025;
      textures.waterRipple.map.offset.y = elapsedSec * 0.018;
      textures.waterRipple.bumpMap.offset.x = -elapsedSec * 0.022;

      for (let m = 0; m < mistRibbons.length; m++) {
        const mr = mistRibbons[m];
        mr.mesh.position.x = mr.baseX + Math.sin(elapsedSec * 0.16 + mr.phase) * 1.4;
      }

      // 1. 自陣ストライカーと待機呼吸脈動（周期2.2s）・3段階チャージ光・パリイ波紋
      const pState = state.paddle;
      playerPaddle.root.visible = !pState.substitutionLogVisible;
      playerPaddle.root.position.set(pState.x, 0.018, pState.z);
      playerPaddle.root.rotation.z = clamp(-pState.vx * 0.014, -0.16, 0.16);
      playerPaddle.root.rotation.x = clamp(pState.vz * 0.010, -0.13, 0.13);

      playerPaddle.coreGem.rotation.y = elapsedSec * 1.6;
      playerPaddle.gemFacetShell.rotation.y = -elapsedSec * 1.1;

      const cStage = pState.chargeStage;
      const idleBreath = 0.5 + 0.5 * Math.sin((elapsedSec * Math.PI * 2) / 2.2);

      if (cStage === 0) {
        // 開始時点（待機中）も周期 2.2s・強度 0.65〜0.95 で呼吸発光し操作対象であることを無言で示す
        const breathInt = lerp(0.65, 0.95, idleBreath);
        playerPaddle.coreGem.material.color.setHex(0x0a4478);
        playerPaddle.coreGem.material.emissive.setHex(0x28c8f8);
        playerPaddle.coreGem.material.emissiveIntensity = breathInt;
        playerPaddle.conduitGlowMat.emissive.setHex(0x22b8e0);
        playerPaddle.conduitGlowMat.emissiveIntensity = lerp(0.38, 0.72, idleBreath);
        playerPaddle.chargeRingInner.visible = false;
        playerPaddle.chargeRingOuter.visible = false;
        playerPaddle.paddleLight.color.setHex(0x36c8f8);
        playerPaddle.paddleLight.intensity = lerp(0.36, 0.56, idleBreath);
      } else if (cStage === 1) {
        playerPaddle.coreGem.material.color.setHex(0x0c5888);
        playerPaddle.coreGem.material.emissive.setHex(0x46ecff);
        playerPaddle.coreGem.material.emissiveIntensity = 1.35;
        playerPaddle.conduitGlowMat.emissive.setHex(0x46ecff);
        playerPaddle.conduitGlowMat.emissiveIntensity = 1.15;
        playerPaddle.chargeRingInner.visible = false;
        playerPaddle.chargeRingOuter.visible = false;
        playerPaddle.paddleLight.color.setHex(0x46ecff);
        playerPaddle.paddleLight.intensity = 0.95;
      } else if (cStage === 2) {
        playerPaddle.coreGem.material.color.setHex(0x681c04);
        playerPaddle.coreGem.material.emissive.setHex(0xff8a24);
        playerPaddle.coreGem.material.emissiveIntensity = 1.65;
        playerPaddle.conduitGlowMat.emissive.setHex(0xff8a24);
        playerPaddle.conduitGlowMat.emissiveIntensity = 1.45;
        playerPaddle.chargeRingInner.visible = true;
        playerPaddle.chargeRingInner.material.emissive.setHex(0xff8a24);
        playerPaddle.chargeRingInner.rotation.z = elapsedSec * 4.5;
        playerPaddle.chargeRingOuter.visible = false;
        playerPaddle.paddleLight.color.setHex(0xff8a24);
        playerPaddle.paddleLight.intensity = 1.5;
      } else {
        playerPaddle.coreGem.material.color.setHex(0x704600);
        playerPaddle.coreGem.material.emissive.setHex(0xffda38);
        playerPaddle.coreGem.material.emissiveIntensity = 1.95;
        playerPaddle.conduitGlowMat.emissive.setHex(0xffda38);
        playerPaddle.conduitGlowMat.emissiveIntensity = 1.75;
        playerPaddle.chargeRingInner.visible = true;
        playerPaddle.chargeRingOuter.visible = true;
        playerPaddle.chargeRingInner.material.emissive.setHex(0xffb82e);
        playerPaddle.chargeRingOuter.material.emissive.setHex(0xffe24a);
        playerPaddle.chargeRingInner.rotation.z = elapsedSec * 6.2;
        playerPaddle.chargeRingOuter.rotation.z = -elapsedSec * 4.8;
        const pulse = 1.0 + Math.sin(elapsedSec * 16) * 0.07;
        playerPaddle.chargeRingOuter.scale.set(pulse, pulse, 1);
        playerPaddle.paddleLight.color.setHex(0xffd23f);
        playerPaddle.paddleLight.intensity = 2.15;
      }

      if (pState.parryWaveTimer > 0) {
        const prog = 1 - pState.parryWaveTimer / 0.36;
        playerPaddle.parryWaveMesh.visible = true;
        const s = 0.85 + prog * 1.45;
        playerPaddle.parryWaveMesh.scale.set(s, s, 1);
        playerPaddle.parryWaveMesh.material.opacity = (1 - prog) * 0.88;
      } else {
        playerPaddle.parryWaveMesh.visible = false;
      }

      // 空振り不成立時の変わり身丸太＆召喚陣
      playerLog.visible = pState.substitutionLogVisible;
      if (playerLog.visible) {
        playerLog.position.set(0, 0, 6.45);
        playerLog.rotation.y = Math.sin(elapsedSec * 6) * 0.22;
      }

      if (pState.serveRingMode !== 'NONE') {
        serveSummonGroup.visible = true;
        serveSummonGroup.rotation.y = elapsedSec * 1.8;
        const pulse = 1.0 + Math.sin(elapsedSec * 6.5) * 0.08;
        serveSummonGroup.scale.set(pulse, 1, pulse);
        mats.mat_23_serveSummonRing.opacity = 0.72 + Math.sin(elapsedSec * 6.5) * 0.18;
        if (pState.serveRingMode === 'BLUE_SERVE') {
          mats.mat_23_serveSummonRing.emissive.setHex(0x42c6ff);
        } else if (pState.serveRingMode === 'AMBER_STRIKE') {
          mats.mat_23_serveSummonRing.emissive.setHex(0xff8428);
        } else {
          mats.mat_23_serveSummonRing.emissive.setHex(0xffdf42);
        }
      } else {
        serveSummonGroup.visible = false;
      }

      // 2. 3層チャクラ玉（風手裏剣コア＋透ける結晶外殻＋常時経絡リング＆種火粒＋チャージ共鳴予兆）
      const oState = state.orb;
      energyOrb.root.visible = oState.active;
      energyOrb.aoMesh.visible = oState.active;
      if (oState.active) {
        const r = oState.radius;
        const oy = r + 0.06 + Math.sin(elapsedSec * 11) * 0.028;
        energyOrb.root.position.set(oState.x, oy, oState.z);

        // 第1層（手裏剣コア）と第2層（結晶外殻）のスケール＆高速自転
        energyOrb.innerCoreGroup.scale.setScalar(r);
        energyOrb.innerCoreGroup.rotation.y += dt * (8.5 + oState.visualTier * 3.2);
        energyOrb.innerCoreGroup.rotation.x += dt * 4.4;

        energyOrb.crystalShell.scale.setScalar(r);
        energyOrb.crystalShell.rotation.y -= dt * 2.6;
        energyOrb.crystalShell.rotation.z += dt * 1.8;

        energyOrb.aoMesh.position.set(oState.x, 0.013, oState.z);
        energyOrb.aoMesh.scale.set(r * 3.2, 1, r * 3.2);

        const rimUni = mats.mat_32_energyCrystalShell.userData.rimUniforms;

        // 第3層：封印経絡リング＋種火エネルギー粒（Tier 1でも常時表示＋パドルチャージ共鳴！）
        const chargeResonance = cStage; // 0, 1, 2, 3
        const spinBoost = 1.0 + chargeResonance * 0.78 + (oState.visualTier - 1) * 0.85;
        energyOrb.meridianGroup.rotation.y += dt * 3.2 * spinBoost;
        energyOrb.meridianGroup.rotation.z += dt * 1.9 * spinBoost;

        if (oState.visualTier === 1) {
          // Tier 1：深い蒼氷シアン（白飛びゼロ）
          mats.mat_20_energyOrbCore.color.setHex(0x083d78);
          mats.mat_20_energyOrbCore.emissive.setHex(0x18c4ff);
          mats.mat_20_energyOrbCore.emissiveIntensity = 1.05;
          mats.mat_32_energyCrystalShell.color.setHex(0x093464);
          rimUni.uRimColor.value.setHex(chargeResonance >= 3 ? 0xffd638 : chargeResonance === 2 ? 0xff8a24 : 0x2ed8ff);
          rimUni.uRimStrength.value = 1.38 + chargeResonance * 0.16;

          energyOrb.orbLight.color.setHex(chargeResonance >= 2 ? 0xff9a38 : 0x28c8ff);
          energyOrb.orbLight.intensity = 1.35 + chargeResonance * 0.25;

          // パドルチャージ（1 -> 2 -> 3）に呼応して経絡リングと種火粒が青緑 -> 琥珀橙 -> 黄金へ共鳴変化
          const resScale = r * (1.0 + chargeResonance * 0.055);
          energyOrb.meridianGroup.scale.setScalar(resScale);
          if (chargeResonance === 0) {
            energyOrb.meridianMat.color.setHex(0x2b4a42);
            energyOrb.meridianMat.emissive.setHex(0x24deb8);
            energyOrb.meridianMat.emissiveIntensity = 0.95;
          } else if (chargeResonance === 1) {
            energyOrb.meridianMat.color.setHex(0x185668);
            energyOrb.meridianMat.emissive.setHex(0x46f2e2);
            energyOrb.meridianMat.emissiveIntensity = 1.30;
          } else if (chargeResonance === 2) {
            energyOrb.meridianMat.color.setHex(0x642608);
            energyOrb.meridianMat.emissive.setHex(0xff8e24);
            energyOrb.meridianMat.emissiveIntensity = 1.55;
          } else {
            energyOrb.meridianMat.color.setHex(0x6e4804);
            energyOrb.meridianMat.emissive.setHex(0xffdc38);
            energyOrb.meridianMat.emissiveIntensity = 1.80;
          }

          energyOrb.haloA.visible = false;
          energyOrb.haloB.visible = false;
        } else if (oState.visualTier === 2) {
          // Tier 2：紅蓮朱橙＋外径 1.24*r の回転オーラ輪へ膨張
          mats.mat_20_energyOrbCore.color.setHex(0x6e1404);
          mats.mat_20_energyOrbCore.emissive.setHex(0xff5e1a);
          mats.mat_20_energyOrbCore.emissiveIntensity = 1.25;
          mats.mat_32_energyCrystalShell.color.setHex(0x5c1808);
          rimUni.uRimColor.value.setHex(0xff7224);
          rimUni.uRimStrength.value = 1.55;

          energyOrb.meridianGroup.scale.setScalar(r * (1.24 / 1.06));
          energyOrb.meridianMat.color.setHex(0x6e1c06);
          energyOrb.meridianMat.emissive.setHex(0xff6b1e);
          energyOrb.meridianMat.emissiveIntensity = 1.50;

          energyOrb.orbLight.color.setHex(0xff6e22);
          energyOrb.orbLight.intensity = 2.15;
          energyOrb.haloA.visible = false;
          energyOrb.haloB.visible = false;
        } else {
          // Tier 3：黄金雷光＋外径 1.45*r / 1.65*r の二重黄金手裏剣光輪が開花
          mats.mat_20_energyOrbCore.color.setHex(0x704200);
          mats.mat_20_energyOrbCore.emissive.setHex(0xffd230);
          mats.mat_20_energyOrbCore.emissiveIntensity = 1.45;
          mats.mat_32_energyCrystalShell.color.setHex(0x623c06);
          rimUni.uRimColor.value.setHex(0xffe048);
          rimUni.uRimStrength.value = 1.72;

          energyOrb.meridianGroup.scale.setScalar(r * (1.18 / 1.06));
          energyOrb.meridianMat.color.setHex(0x724a04);
          energyOrb.meridianMat.emissive.setHex(0xffe246);
          energyOrb.meridianMat.emissiveIntensity = 1.65;

          energyOrb.haloMat.color.setHex(0x684200);
          energyOrb.haloMat.emissive.setHex(0xffd838);
          energyOrb.haloMat.emissiveIntensity = 1.65;

          energyOrb.orbLight.color.setHex(0xffda46);
          energyOrb.orbLight.intensity = 2.85;
          energyOrb.haloA.visible = true;
          energyOrb.haloB.visible = true;
          energyOrb.haloA.scale.setScalar(r);
          energyOrb.haloB.scale.setScalar(r);
          energyOrb.haloA.rotation.x += dt * 8.5;
          energyOrb.haloA.rotation.z += dt * 7.2;
          energyOrb.haloB.rotation.y -= dt * 10.2;
          energyOrb.haloB.rotation.z += dt * 7.8;
        }

        // 3個の種火エネルギー多面体粒を経絡軌道上で公転＋自転
        const moteSpeed = 4.2 * spinBoost;
        const tiltRad = (34 * Math.PI) / 180;
        for (let m = 0; m < energyOrb.seedMotes.length; m++) {
          const mote = energyOrb.seedMotes[m];
          const a = elapsedSec * moteSpeed + (m * Math.PI * 2) / 3;
          const orbR = 1.07;
          const lx = Math.cos(a) * orbR;
          const ly = Math.sin(a) * Math.sin(m % 2 === 0 ? tiltRad : -tiltRad) * orbR;
          const lz = Math.sin(a) * Math.cos(tiltRad) * orbR;
          mote.position.set(lx, ly, lz);
          mote.rotation.x = elapsedSec * 7.0 + m;
          mote.rotation.y = elapsedSec * 5.5;
          mote.scale.setScalar(1.0 + chargeResonance * 0.16);
        }

        // Tier 2 / Tier 3 用の立体テーパー彗星トレイル12連（進行方向へ鋭く整列）
        energyOrb.trailHistory.unshift({ x: oState.x, y: oy, z: oState.z });
        if (energyOrb.trailHistory.length > 13) energyOrb.trailHistory.pop();

        for (let i = 0; i < energyOrb.trailMeshes.length; i++) {
          const tm = energyOrb.trailMeshes[i];
          const hist = energyOrb.trailHistory[i + 1];
          const prevHist = energyOrb.trailHistory[i];
          if (oState.visualTier >= 2 && hist && prevHist) {
            tm.mesh.visible = true;
            const fade = 1 - (i + 1) / (energyOrb.trailMeshes.length + 1);
            tm.mesh.position.set(hist.x, hist.y, hist.z);
            tm.mesh.scale.setScalar(r * fade * 1.65);
            tm.mesh.lookAt(prevHist.x, prevHist.y, prevHist.z);
            tm.mesh.material.opacity = fade * (oState.visualTier >= 3 ? 0.68 : 0.52);
            tm.mesh.material.color.setHex(oState.visualTier >= 3 ? 0x6e4400 : 0x681804);
            tm.mesh.material.emissive.setHex(oState.visualTier >= 3 ? 0xffd83a : 0xff621c);
          } else {
            tm.mesh.visible = false;
          }
        }
      } else {
        energyOrb.trailHistory.length = 0;
        for (let i = 0; i < energyOrb.trailMeshes.length; i++) {
          energyOrb.trailMeshes[i].mesh.visible = false;
        }
      }

      // 3. 相手コミカル忍者＆太眉感情連動＆変わり身丸太＆目回し星
      const opp = state.opponent;
      opponentNinja.root.position.set(opp.x, 0, opp.z);
      opponentNinja.root.visible = !opp.substitutionLogVisible;

      opponentLog.visible = opp.substitutionLogVisible;
      if (opponentLog.visible) {
        opponentLog.position.set(opp.x, 0, opp.z);
        opponentLog.rotation.z = Math.sin(elapsedSec * 8.5) * 0.16;
      }

      opponentNinja.dizzyStarsGroup.visible = opp.dizzyStarsVisible;
      if (opp.dizzyStarsVisible) {
        opponentNinja.dizzyStarsGroup.rotation.y = elapsedSec * 4.2;
      }

      const runCycle = Math.sin(elapsedSec * 14) * clamp(Math.abs(opp.vx) / 5.0, 0.12, 1.0);
      if (opp.state === 'PUSHED_KO' || opp.state === 'DIZZY_DIVE') {
        opponentNinja.bodyPivot.rotation.x = -1.18;
        opponentNinja.bodyPivot.position.y = 0.35;
        opponentNinja.bodyPivot.rotation.z = opp.state === 'DIZZY_DIVE' ? 0.42 : 0;
        opponentNinja.leftFoot.rotation.x = Math.sin(elapsedSec * 18) * 0.6;
        opponentNinja.rightFoot.rotation.x = -Math.sin(elapsedSec * 18) * 0.6;
        opponentNinja.leftEye.scale.set(1.32, 1.32, 1);
        opponentNinja.rightEye.scale.set(1.32, 1.32, 1);
        // 困り下がり眉（八の字）
        opponentNinja.leftBrow.rotation.z = 0.38;
        opponentNinja.rightBrow.rotation.z = -0.38;
        opponentNinja.leftBrow.position.y = 0.19;
        opponentNinja.rightBrow.position.y = 0.19;
      } else {
        const tremble = opp.state === 'CHARGING' ? Math.sin(elapsedSec * 46) * 0.06 : 0;
        opponentNinja.bodyPivot.position.set(tremble, Math.abs(runCycle) * 0.09, 0);
        opponentNinja.bodyPivot.rotation.x = opp.state === 'PUSHED_BACK' ? -0.34 : 0.10;
        opponentNinja.bodyPivot.rotation.z = clamp(-opp.vx * 0.045, -0.24, 0.24);
        opponentNinja.leftFoot.rotation.x = 0;
        opponentNinja.rightFoot.rotation.x = 0;
        opponentNinja.leftFoot.position.z = 0.06 + runCycle * 0.20;
        opponentNinja.rightFoot.position.z = 0.06 - runCycle * 0.20;
        opponentNinja.leftArm.rotation.x = -runCycle * 0.35;
        opponentNinja.rightArm.rotation.x = runCycle * 0.35;
        opponentNinja.leftEye.scale.set(1, opp.state === 'PARRY_STANCE' ? 0.74 : 1, 1);
        opponentNinja.rightEye.scale.set(1, opp.state === 'PARRY_STANCE' ? 0.74 : 1, 1);

        // 状態別の立体太眉アングル連動
        if (opp.state === 'PARRY_STANCE' || opp.state === 'PARRY_RETURN') {
          // 鋭い吊り眉
          opponentNinja.leftBrow.rotation.z = -0.44;
          opponentNinja.rightBrow.rotation.z = 0.44;
          opponentNinja.leftBrow.position.y = 0.165;
          opponentNinja.rightBrow.position.y = 0.165;
        } else if (opp.state === 'CHARGING') {
          // 力み眉
          opponentNinja.leftBrow.rotation.z = -0.32;
          opponentNinja.rightBrow.rotation.z = 0.32;
          opponentNinja.leftBrow.position.y = 0.155;
          opponentNinja.rightBrow.position.y = 0.155;
        } else if (opp.state === 'PUSHED_BACK') {
          // 驚き困り下がり眉
          opponentNinja.leftBrow.rotation.z = 0.30;
          opponentNinja.rightBrow.rotation.z = -0.30;
          opponentNinja.leftBrow.position.y = 0.185;
          opponentNinja.rightBrow.position.y = 0.185;
        } else {
          // ALERT（きりり基本眉）
          opponentNinja.leftBrow.rotation.z = -0.18;
          opponentNinja.rightBrow.rotation.z = 0.18;
          opponentNinja.leftBrow.position.y = 0.172;
          opponentNinja.rightBrow.position.y = 0.172;
        }
      }

      opponentNinja.ribbonL.rotation.y = Math.sin(elapsedSec * 7.5) * 0.18;
      opponentNinja.ribbonR.rotation.y = -Math.cos(elapsedSec * 7.2) * 0.18;

      if (opp.parryReady || opp.state === 'PARRY_RETURN') {
        opponentNinja.oppParryRing.visible = true;
        const pScale = 0.92 + Math.sin(elapsedSec * 12) * 0.08;
        opponentNinja.oppParryRing.scale.set(pScale, pScale, 1);
        opponentNinja.oppParryRing.material.opacity = 0.64;
        opponentNinja.oppParryRing.material.emissive.setHex(0xb458ff);
      } else {
        opponentNinja.oppParryRing.visible = false;
      }

      // 4. 蓄積①：6本ののぼり旗掲揚＆風なびき＆八稜鏡手裏剣メダリオン5基点灯
      const rackFlags = state.accumulationFlags.rackFlags;
      for (let i = 0; i < bannerGallery.slots.length; i++) {
        const slot = bannerGallery.slots[i];
        const flagData = rackFlags[i];
        if (flagData) {
          slot.flagRig.visible = true;
          slot.riseProgress = Math.min(1, slot.riseProgress + dt * 3.4);
          const ease =
            slot.riseProgress < 1
              ? 1 - Math.pow(1 - slot.riseProgress, 3) + Math.sin(slot.riseProgress * Math.PI) * 0.12
              : 1.0;

          const sizeBonus =
            flagData.bannerType === 'PARRY'
              ? 1.18
              : flagData.bannerType === 'CHARGE'
              ? 1.10
              : 1.0;

          slot.flagRig.scale.set(sizeBonus, ease * sizeBonus, sizeBonus);

          if (slot.activeType !== flagData.bannerType) {
            slot.activeType = flagData.bannerType;
            slot.clothMesh.material =
              flagData.bannerType === 'PARRY'
                ? mats.mat_12_bannerParry
                : flagData.bannerType === 'CHARGE'
                ? mats.mat_11_bannerCharge
                : mats.mat_10_bannerNormal;
            slot.finialStar.visible = flagData.bannerType === 'PARRY';
            slot.tassel.visible = flagData.bannerType !== 'NORMAL';
          }

          const posAttr = slot.clothGeo.attributes.position;
          const base = slot.basePositions;
          for (let v = 0; v < posAttr.count; v++) {
            const bx = base[v * 3];
            const by = base[v * 3 + 1];
            const distFromPole = (bx + 0.47) / 0.94;
            const wave =
              Math.sin(elapsedSec * 5.2 - distFromPole * 3.6 + by * 1.4 + i) *
              0.13 *
              distFromPole;
            posAttr.setZ(v, base[v * 3 + 2] + wave);
          }
          posAttr.needsUpdate = true;
          slot.clothGeo.computeVertexNormals();
          slot.tassel.rotation.z = Math.sin(elapsedSec * 4.5 + i) * 0.22;
        } else {
          slot.flagRig.visible = false;
          slot.riseProgress = 0;
          slot.activeType = null;
        }
      }

      const cycles = state.accumulationFlags.cycleCount;
      for (let m = 0; m < bannerGallery.cycleMedallions.length; m++) {
        const med = bannerGallery.cycleMedallions[m];
        const unlocked = m < cycles;
        med.plate.material = unlocked ? mats.mat_15_metalGold : mats.mat_13_metalBronze;
        med.relief.material = unlocked ? mats.mat_15_metalGold : mats.mat_14_metalDarkIron;
        if (unlocked) {
          med.relief.rotation.z = elapsedSec * 1.2 + m;
        }
      }

      // 5. 蓄積②：8基の石灯籠（未点灯時も小さな種火が揺らぎ、点灯時に火袋と光源が力強く灯る）＋床3重紋様
      const litCount = state.accumulationLight.litLanternCount;
      for (let i = 0; i < lanterns.length; i++) {
        const lan = lanterns[i];
        const isLit = i < litCount;
        lan.chamber.material = isLit ? mats.mat_17_washiLit : mats.mat_16_washiUnlit;
        lan.flame.visible = true;
        if (isLit) {
          const flicker = 0.92 + Math.sin(elapsedSec * 13 + i * 1.7) * 0.14;
          lan.flame.scale.set(0.95 * flicker, 1.15 * flicker, 0.95 * flicker);
          lan.light.intensity = 1.10 * flicker;
        } else {
          const pilotFlicker = 0.42 + Math.sin(elapsedSec * 6.5 + i * 2.1) * 0.05;
          lan.flame.scale.setScalar(pilotFlicker);
          lan.light.intensity = 0.0;
        }
      }

      const crestStage = state.accumulationLight.floorCrestStage;
      for (let c = 0; c < floorCrestRings.length; c++) {
        const active = c < crestStage;
        const rMat = floorCrestRings[c].material;
        rMat.opacity = lerp(rMat.opacity, active ? 0.78 : 0.09, dt * 6);
        rMat.emissiveIntensity = lerp(rMat.emissiveIntensity, active ? 1.40 : 0.22, dt * 6);
      }

      // 6. 形状分化パーティクル更新
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!p.active) continue;
        p.life -= dt;
        if (p.life <= 0) {
          p.active = false;
          p.mesh.visible = false;
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.kind === 'SMOKE') {
          p.vy *= 0.96;
          p.vx *= 0.97;
          p.vz *= 0.97;
        } else if (p.kind === 'CONFETTI') {
          p.vy -= 4.8 * dt;
          p.vx += Math.sin(elapsedSec * 8 + i) * 1.8 * dt;
        } else {
          p.vy -= 9.8 * dt;
        }
        if (p.y < 0.05) {
          p.y = 0.05;
          p.vy = Math.abs(p.vy) * 0.35;
        }
        const ratio = p.life / p.maxLife;
        p.mesh.position.set(p.x, p.y, p.z);

        if (p.kind === 'SPARK') {
          // 進行方向へ伸びる鋭い八面ダイヤ閃光
          p.mesh.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);
          p.mesh.scale.setScalar(Math.max(0.06, ratio * 1.15));
        } else if (p.kind === 'CONFETTI') {
          // ひらひら回転する和紙短冊
          p.rx += p.vrx * dt;
          p.ry += p.vry * dt;
          p.rz += p.vrz * dt;
          p.mesh.rotation.set(p.rx, p.ry, p.rz);
          p.mesh.scale.setScalar(1.0);
        } else {
          // 膨らみながら消える多重煙塊
          p.ry += p.vry * 0.25 * dt;
          p.mesh.rotation.set(0, p.ry, 0);
          p.mesh.scale.setScalar(Math.max(0.1, (1.85 - ratio) * 1.75));
        }
        p.mesh.material.opacity = ratio * 0.92;
      }

      // 7. 動的透視投影カメラ追従更新（セクション 3-1.1 指定式へ完全準拠）
      cameraRig.impulseZ = lerp(cameraRig.impulseZ, 0, Math.min(1, dt * 4.5));
      cameraRig.shakeAmp = Math.max(0, cameraRig.shakeAmp - dt * 1.4);

      const chargeZoom = pState.chargeEnergy * 1.35;
      const dragForwardOffset = (pState.z - 6.0) * 0.36;
      const targetCamX = pState.x * 0.42 + (oState.active ? oState.x * 0.12 : 0);
      const targetCamY = 7.6 + cameraRig.portraitLift - chargeZoom * 0.55 + dragForwardOffset * 0.18;
      const targetCamZ =
        16.6 + cameraRig.portraitBack - chargeZoom * 0.95 + dragForwardOffset * 0.48 + cameraRig.impulseZ;

      cameraRig.x = lerp(cameraRig.x, targetCamX, Math.min(1, dt * 6.5));
      cameraRig.y = lerp(cameraRig.y, targetCamY, Math.min(1, dt * 5.5));
      cameraRig.z = lerp(cameraRig.z, targetCamZ, Math.min(1, dt * 5.5));

      const targetLookX = pState.x * 0.16 + (oState.active ? oState.x * 0.20 : 0);
      const targetLookY = 1.35 - chargeZoom * 0.18;
      const portraitLookZShift = -cameraRig.portraitBack * 0.72;
      const targetLookZ = (oState.active ? clamp(oState.z * 0.15 - 0.9, -2.3, 0.3) : -1.0) + portraitLookZShift;

      cameraRig.lookX = lerp(cameraRig.lookX, targetLookX, Math.min(1, dt * 7.0));
      cameraRig.lookY = lerp(cameraRig.lookY, targetLookY, Math.min(1, dt * 5.5));
      cameraRig.lookZ = lerp(cameraRig.lookZ, targetLookZ, Math.min(1, dt * 5.5));

      const targetFov = 51 + pState.chargeEnergy * 2.8 + (oState.visualTier >= 3 ? 1.5 : 0);
      cameraRig.fov = lerp(cameraRig.fov, targetFov, Math.min(1, dt * 6.0));
      const desiredCameraFov = cameraRig.fov + cameraRig.portraitBoost;
      if (Math.abs(desiredCameraFov - camera.fov) > 0.015) {
        camera.fov = desiredCameraFov;
        camera.updateProjectionMatrix();
      }

      const sx = cameraRig.shakeAmp > 0 ? (Math.random() - 0.5) * cameraRig.shakeAmp : 0;
      const sy = cameraRig.shakeAmp > 0 ? (Math.random() - 0.5) * cameraRig.shakeAmp : 0;
      camera.position.set(cameraRig.x + sx, cameraRig.y + sy, cameraRig.z);
      camera.lookAt(cameraRig.lookX, cameraRig.lookY, cameraRig.lookZ);

      renderer.render(scene, camera);
    }

    function onResize() {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / Math.max(1, h);
      // 横長(aspect>=1.0)は基準値維持、縦長(aspect<1.0)は FOV +(1-aspect)*16 と距離 +(1-aspect)*3.2m 後退補正
      if (camera.aspect < 1.0) {
        cameraRig.portraitBoost = (1.0 - camera.aspect) * 16;
        const baseBack = (1.0 - camera.aspect) * 3.2;
        const halfFovRad = ((51 + cameraRig.portraitBoost) * Math.PI) / 360;
        const tanH = Math.max(0.12, camera.aspect * Math.tan(halfFovRad));
        const fitNearRailBack = Math.max(0, 5.08 / tanH - 9.2);
        cameraRig.portraitBack = Math.max(baseBack, fitNearRailBack);
        cameraRig.portraitLift = cameraRig.portraitBack * 0.30;
      } else {
        cameraRig.portraitBoost = 0;
        cameraRig.portraitBack = 0;
        cameraRig.portraitLift = 0;
      }
      camera.fov = cameraRig.fov + cameraRig.portraitBoost;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    }

    window.addEventListener('resize', onResize);
    onResize();

    return {
      renderer: renderer,
      scene: scene,
      camera: camera,
      materials: mats,
      screenToArenaXZ: screenToArenaXZ,
      spawnBurst: spawnBurst,
      triggerCameraImpulse: triggerCameraImpulse,
      syncWithState: syncWithState,
      onResize: onResize
    };
  }

  return {
    createWorld: createWorld
  };
});

/*
====================================================================================================
【3D品質仕様5 完了条件：全36マテリアルと使用マップ（map／bumpMap／roughnessMap／metalnessMap／emissiveMap）対応表】
プロジェクト内の全36マテリアル（対応表に無い主要マテリアルは存在しない）：

No | マテリアル名                 | 対象メッシュ・部位                               | 使用プロシージャルテクスチャ（解像度） | 使用マップ種別
---+------------------------------+--------------------------------------------------+----------------------------------------+--------------------------------------------------
01 | mat_01_hinokiFloor           | 道場アリーナ長尺檜縁甲板＋欅外周框・間合い象嵌   | hinokiFloor (1024×1024)                | map, bumpMap, roughnessMap (IBL envMap)
02 | mat_02_karesansuiGravel      | 延石で区切られた白川砂・枯山水砂紋中庭(2m実寸)   | karesansuiGravel (1024×1024)           | map, bumpMap, roughnessMap
03 | mat_03_darkTimber            | 木枠レール・大鳥居柱梁・本堂柱/木桟・丸太樹皮    | darkTimber (512×512)                   | map, bumpMap, roughnessMap
04 | mat_04_stoneMasonry          | 城郭石垣・延石・太鼓橋・亀腹礎石・飛石・石灯籠   | stoneMasonry (512×512)                 | map, bumpMap, roughnessMap
05 | mat_05_waterMoat             | 深堀の鏡面フレネル反射水面                       | waterRipple (512×512)                  | map, bumpMap, roughnessMap (IBL envMap)
06 | mat_06_clothOpponentIndigo   | 相手忍者の藍染め装束・頭巾・肩当て袖・地下足袋   | clothIndigo (512×512)                  | map, bumpMap, roughnessMap
07 | mat_07_clothPlayerTeal       | 自陣ストライカー浅葱青緑布パッド・手前忍者袖口   | clothPlayerTeal (512×512)              | map, bumpMap, roughnessMap
08 | mat_08_clothCrimsonAccent    | 忍者襟巻き・鉢巻・手首帯・脚絆・のぼり旗房飾り   | clothCrimson (512×512)                 | map, bumpMap, roughnessMap
09 | mat_09_clothNinjaSkin        | 忍者顔肌・手前忍者の握り拳指・変わり身丸太木口   | clothSkin (512×512)                    | map, bumpMap, roughnessMap
10 | mat_10_bannerNormal          | 通常ゴールのぼり旗（藍色渦巻き紋）               | bannerNormal (512×512)                 | map, bumpMap, roughnessMap
11 | mat_11_bannerCharge          | チャージ押し込みゴールのぼり旗（朱色大渦紋）     | bannerCharge (512×512)                 | map, bumpMap, roughnessMap, emissiveMap
12 | mat_12_bannerParry           | ジャストパリイゴールのぼり旗（金襴手裏剣紋）     | bannerParry (512×512)                  | map, bumpMap, roughnessMap, emissiveMap
13 | mat_13_metalBronze           | ストライカー外周リム/八方鋲/導溝/手甲・隅金具    | metalBronze (512×512)                  | map, bumpMap, roughnessMap, metalnessMap
14 | mat_14_metalDarkIron         | 本堂入母屋瓦屋根・土塀笠木・ゴール敷居溝・灯籠笠 | metalDarkIron (512×512)                | map, bumpMap, roughnessMap, metalnessMap
15 | mat_15_metalGold             | 竿頭宝珠・八稜鏡手裏剣メダリオン・額当て・目回し星| metalGold (512×512)                    | map, bumpMap, roughnessMap, metalnessMap, emissiveMap
16 | mat_16_washiUnlit            | 未点灯時の石灯籠和紙火袋（種火の芯が微かに透ける）| washiPaper (512×512)                   | map, bumpMap, roughnessMap, emissiveMap
17 | mat_17_washiLit              | 点灯時の灯籠火袋・道場母屋の木桟入り障子戸4面    | washiPaper (512×512)                   | map, bumpMap, roughnessMap, emissiveMap
18 | mat_18_bambooStalk           | 節膨らみ＋自然湾曲3種の竹幹 (InstancedMesh色変化)| bamboo (512×512)                       | map, bumpMap, roughnessMap
19 | mat_19_bambooFoliage         | しなる笹葉枝房スプレイ・手前笹下草 (RGBAカット)  | bambooLeafCluster (1024×1024)          | map, bumpMap, roughnessMap (alphaTest)
20 | mat_20_energyOrbCore         | チャクラ玉第1層：風手裏剣コア・ストライカー宝玉核| energyOrb (512×512)                    | map, bumpMap, roughnessMap, emissiveMap
21 | mat_21_energyAuraRing        | 第3層経絡リング/種火粒・手裏剣光輪・彗星尾・床紋 | energyOrb (512×512)                    | map, roughnessMap, emissiveMap
22 | mat_22_parryShockwave        | 自陣＆相手忍者のパリイ受け流し波紋リング         | energyOrb (512×512)                    | map, emissiveMap
23 | mat_23_serveSummonRing       | 決着・不成立時の次ラリー召喚陣二重リング         | energyOrb (512×512)                    | map, emissiveMap
24 | mat_24_skyGradientDome       | 宵空グラデーション・薄茜夕雲・三日月天球ドーム   | skyDomeGradient (2048×1024)            | map
25 | mat_25_distantMountain       | 3層遠景連山リング（里山44m・中山68m・高山98m）   | stoneMasonry (512×512)                 | map, bumpMap, roughnessMap
26 | mat_26_contactAO             | 円形放射接地影（竹・飛石・忍者濃淡2重・ストライカー）| contactAO (512×512)                | map (RGBA放射オクルージョン)
27 | mat_27_eyeWhite              | 相手忍者の白目ドーム                             | washiPaper (512×512)                   | map, roughnessMap
28 | mat_28_eyePupil              | 相手忍者の黒目瞳＆感情連動の立体太眉2本          | metalDarkIron (512×512)                | map, roughnessMap
29 | mat_29_particleSpark         | 形状分化粒子（八面閃光・和紙短冊吹雪・多重煙塊） | energyOrb (512×512)                    | map, emissiveMap
30 | mat_30_forestMossSoil        | 外周立体築山の杉苔・黒土・枯れ笹落ち葉林床(3.6m) | forestMossSoil (1024×1024)             | map, bumpMap, roughnessMap
31 | mat_31_urushiVermilion       | 自陣ストライカー円盾の段付き本朱漆リング(#c82e24)| urushiVermilion (512×512)              | map, bumpMap, roughnessMap (IBL envMap)
32 | mat_32_energyCrystalShell    | チャクラ玉第2層：螺旋フルーティング半透明結晶外殻| energyOrb (512×512)                    | bumpMap, roughnessMap (Fresnel onBeforeCompile)
33 | mat_33_shikkuiPlaster        | 左右の白壁土塀・火の見隅櫓・本堂袖壁の灰白漆喰   | shikkuiPlaster (512×512)               | map, bumpMap, roughnessMap
34 | mat_34_contactAORect         | 角丸長方形SDF接触影（石垣・木枠・縁台・本堂・土塀）| contactAORect (512×512)              | map (RGBA角丸矩形SDFオクルージョン)
35 | mat_35_takenokoHusk          | 竹林クラスター株元のタケノコ（筍）16本           | takenokoHusk (512×512)                 | map, bumpMap, roughnessMap
36 | mat_36_eveningMist           | 中景竹林・本堂足元をたなびく夕靄リボン4枚        | mistRibbon (512×256)                   | map (RGBAグラデーションベール)
====================================================================================================
*/
