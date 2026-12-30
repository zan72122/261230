/**
 * js/models.js
 * 真の3Dジオメトリ＆マテリアル構築モジュール
 * - 主役ハムスター・2連ジェット・伸縮燃料タンク・切り株・石畳・三日月・星などは
 *   回転体 (LatheGeometry)、面取り押し出し (ExtrudeGeometry + bevel)、高分割球・チューブで滑らかに造形。
 *   素の直方体や低分割球を主役に一切使用しない。
 * - 草ブレード、野花、岩、木立、綿毛、背景立体雲、立体星群、接地AOデカール群に InstancedMesh を使用し空間密度を向上。
 * - 全マテリアルに一意の name を設定し、プロシージャルテクスチャ（map / bumpMap / roughnessMap 等）を適用。
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  function createMaterials(tex) {
    const mats = {};

    mats.mat_ground_grass = new THREE.MeshStandardMaterial({
      name: 'mat_ground_grass',
      map: tex.grassSoil.map,
      bumpMap: tex.grassSoil.bumpMap,
      bumpScale: 0.16,
      roughnessMap: tex.grassSoil.roughnessMap,
      roughness: 0.88,
      metalness: 0.0
    });

    mats.mat_stone_masonry = new THREE.MeshStandardMaterial({
      name: 'mat_stone_masonry',
      map: tex.stone.map,
      bumpMap: tex.stone.bumpMap,
      bumpScale: 0.14,
      roughnessMap: tex.stone.roughnessMap,
      roughness: 0.78,
      metalness: 0.04
    });

    mats.mat_wood_bark = new THREE.MeshStandardMaterial({
      name: 'mat_wood_bark',
      map: tex.woodBark.map,
      bumpMap: tex.woodBark.bumpMap,
      bumpScale: 0.18,
      roughnessMap: tex.woodBark.roughnessMap,
      roughness: 0.84,
      metalness: 0.0
    });

    mats.mat_wood_frame = new THREE.MeshStandardMaterial({
      name: 'mat_wood_frame',
      map: tex.woodCarved.map,
      bumpMap: tex.woodCarved.bumpMap,
      bumpScale: 0.09,
      roughnessMap: tex.woodCarved.roughnessMap,
      roughness: 0.64,
      metalness: 0.05
    });

    mats.mat_fabric_strap = new THREE.MeshStandardMaterial({
      name: 'mat_fabric_strap',
      map: tex.fabric.map,
      bumpMap: tex.fabric.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.fabric.roughnessMap,
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide
    });

    mats.mat_metal_steel = new THREE.MeshStandardMaterial({
      name: 'mat_metal_steel',
      map: tex.metalSteel.map,
      bumpMap: tex.metalSteel.bumpMap,
      bumpScale: 0.06,
      roughnessMap: tex.metalSteel.roughnessMap,
      roughness: 0.28,
      metalness: 0.82
    });

    mats.mat_metal_brass = new THREE.MeshStandardMaterial({
      name: 'mat_metal_brass',
      map: tex.metalBrass.map,
      bumpMap: tex.metalBrass.bumpMap,
      bumpScale: 0.06,
      roughnessMap: tex.metalBrass.roughnessMap,
      roughness: 0.25,
      metalness: 0.86
    });

    mats.mat_water_pond = new THREE.MeshStandardMaterial({
      name: 'mat_water_pond',
      map: tex.water.map,
      bumpMap: tex.water.bumpMap,
      bumpScale: 0.09,
      roughnessMap: tex.water.roughnessMap,
      roughness: 0.14,
      metalness: 0.18
    });

    mats.mat_hamster_fur_gold = new THREE.MeshStandardMaterial({
      name: 'mat_hamster_fur_gold',
      map: tex.furGold.map,
      bumpMap: tex.furGold.bumpMap,
      bumpScale: 0.055,
      roughnessMap: tex.furGold.roughnessMap,
      roughness: 0.84,
      metalness: 0.0
    });

    mats.mat_hamster_fur_cream = new THREE.MeshStandardMaterial({
      name: 'mat_hamster_fur_cream',
      map: tex.furCream.map,
      bumpMap: tex.furCream.bumpMap,
      bumpScale: 0.045,
      roughnessMap: tex.furCream.roughnessMap,
      roughness: 0.86,
      metalness: 0.0
    });

    mats.mat_hamster_feature = new THREE.MeshStandardMaterial({
      name: 'mat_hamster_feature',
      map: tex.feature.map,
      bumpMap: tex.feature.bumpMap,
      bumpScale: 0.015,
      roughnessMap: tex.feature.roughnessMap,
      roughness: 0.18,
      metalness: 0.08
    });

    mats.mat_tank_glass = new THREE.MeshStandardMaterial({
      name: 'mat_tank_glass',
      map: tex.glass.map,
      roughnessMap: tex.glass.roughnessMap,
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.44,
      depthWrite: false
    });

    mats.mat_fuel_liquid = new THREE.MeshStandardMaterial({
      name: 'mat_fuel_liquid',
      map: tex.liquid.map,
      bumpMap: tex.liquid.bumpMap,
      bumpScale: 0.04,
      roughnessMap: tex.liquid.roughnessMap,
      emissive: new THREE.Color(0xd97a10),
      emissiveMap: tex.liquid.map,
      emissiveIntensity: 0.65,
      roughness: 0.22,
      metalness: 0.10
    });

    mats.mat_seed_shell = new THREE.MeshStandardMaterial({
      name: 'mat_seed_shell',
      map: tex.seedShell.map,
      bumpMap: tex.seedShell.bumpMap,
      bumpScale: 0.07,
      roughnessMap: tex.seedShell.roughnessMap,
      roughness: 0.54,
      metalness: 0.06
    });

    mats.mat_foliage_leaf = new THREE.MeshStandardMaterial({
      name: 'mat_foliage_leaf',
      map: tex.leaf.map,
      bumpMap: tex.leaf.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.leaf.roughnessMap,
      roughness: 0.76,
      metalness: 0.0,
      side: THREE.DoubleSide
    });

    mats.mat_flower_petal = new THREE.MeshStandardMaterial({
      name: 'mat_flower_petal',
      map: tex.petal.map,
      bumpMap: tex.petal.bumpMap,
      bumpScale: 0.05,
      roughnessMap: tex.petal.roughnessMap,
      roughness: 0.68,
      metalness: 0.0,
      side: THREE.DoubleSide
    });

    mats.mat_cloud_puff = new THREE.MeshStandardMaterial({
      name: 'mat_cloud_puff',
      map: tex.cloud.map,
      bumpMap: tex.cloud.bumpMap,
      bumpScale: 0.09,
      roughnessMap: tex.cloud.roughnessMap,
      roughness: 0.90,
      metalness: 0.0
    });

    mats.mat_star_crystal = new THREE.MeshStandardMaterial({
      name: 'mat_star_crystal',
      map: tex.star.map,
      bumpMap: tex.star.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.star.roughnessMap,
      emissive: new THREE.Color(0xc88a1e),
      emissiveMap: tex.star.map,
      emissiveIntensity: 0.52,
      roughness: 0.28,
      metalness: 0.36
    });

    mats.mat_moon_surface = new THREE.MeshStandardMaterial({
      name: 'mat_moon_surface',
      map: tex.moon.map,
      bumpMap: tex.moon.bumpMap,
      bumpScale: 0.14,
      roughnessMap: tex.moon.roughnessMap,
      emissive: new THREE.Color(0x9e7b2f),
      emissiveMap: tex.moon.map,
      emissiveIntensity: 0.38,
      roughness: 0.72,
      metalness: 0.06
    });

    mats.mat_nozzle_core = new THREE.MeshStandardMaterial({
      name: 'mat_nozzle_core',
      map: tex.nozzleCore.map,
      emissive: new THREE.Color(0xff7b1c),
      emissiveMap: tex.nozzleCore.map,
      emissiveIntensity: 0.9,
      roughness: 0.30,
      metalness: 0.10
    });

    mats.mat_contact_ao = new THREE.MeshBasicMaterial({
      name: 'mat_contact_ao',
      map: tex.contactAO.map,
      alphaMap: tex.contactAO.alphaMap,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });

    // 高度連動3段階空グラデーション用スカイドーム ShaderMaterial
    mats.mat_sky_dome = new THREE.ShaderMaterial({
      name: 'mat_sky_dome',
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x165aa8) },
        uMidColor: { value: new THREE.Color(0x469be0) },
        uBotColor: { value: new THREE.Color(0xbce0ec) },
        uSunDir: { value: new THREE.Vector3(0.45, 0.72, -0.52).normalize() },
        uStarBlend: { value: 0.0 }
      },
      vertexShader: [
        'varying vec3 vDir;',
        'void main() {',
        '  vDir = normalize(position);',
        '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform vec3 uTopColor;',
        'uniform vec3 uMidColor;',
        'uniform vec3 uBotColor;',
        'uniform vec3 uSunDir;',
        'uniform float uStarBlend;',
        'varying vec3 vDir;',
        'void main() {',
        '  float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);',
        '  vec3 col = h < 0.52 ? mix(uBotColor, uMidColor, h / 0.52) : mix(uMidColor, uTopColor, (h - 0.52) / 0.48);',
        '  float sunAmt = max(0.0, dot(normalize(vDir), uSunDir));',
        '  col += vec3(0.95, 0.72, 0.36) * pow(sunAmt, 14.0) * (0.24 * (1.0 - uStarBlend * 0.65));',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    });

    return mats;
  }

  // 面取り5角星ジオメトリ生成ヘルパー
  function createBeveledStarGeometry(outerR, innerR, depth, bevelSize) {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i / 10) * Math.PI * 2.0 - Math.PI * 0.5;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    shape.closePath();
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelThickness: bevelSize,
      bevelSize: bevelSize,
      bevelSegments: 4,
      curveSegments: 16
    });
    geom.center();
    return geom;
  }

  // 王冠（一番星クラウン）メッシュグループ
  function buildCrownGroup(mats) {
    const g = new THREE.Group();
    const profile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.20, 0.0),
      new THREE.Vector2(0.24, 0.16),
      new THREE.Vector2(0.27, 0.28),
      new THREE.Vector2(0.21, 0.28),
      new THREE.Vector2(0.18, 0.06),
      new THREE.Vector2(0.0, 0.06)
    ];
    const baseGeom = new THREE.LatheGeometry(profile, 32);
    const baseMesh = new THREE.Mesh(baseGeom, mats.mat_metal_brass);
    baseMesh.castShadow = true;
    g.add(baseMesh);

    const rimGeom = new THREE.TorusGeometry(0.21, 0.032, 16, 32);
    rimGeom.rotateX(Math.PI * 0.5);
    const rimMesh = new THREE.Mesh(rimGeom, mats.mat_metal_brass);
    rimMesh.position.y = 0.03;
    g.add(rimMesh);

    const starCrestGeom = createBeveledStarGeometry(0.13, 0.06, 0.04, 0.016);
    const starCrest = new THREE.Mesh(starCrestGeom, mats.mat_star_crystal);
    starCrest.position.set(0, 0.30, 0.20);
    starCrest.castShadow = true;
    g.add(starCrest);

    return g;
  }

  /**
   * 主役ハムスター＋2連ジェットバックパック＋中央伸縮燃料タンクの3Dリグ構築
   */
  function buildHamsterRig(mats) {
    const root = new THREE.Group();
    const bodyTiltPivot = new THREE.Group();
    root.add(bodyTiltPivot);

    // 1. 洋梨型のぷっくりしたハムスター胴体（回転体 LatheGeometry 36分割）
    const torsoPts = [];
    const steps = 26;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps; // 0(お尻底) .. 1(首元)
      const y = -0.52 + t * 1.02;
      const sinP = Math.sin(t * Math.PI);
      const pearBulge = 1.0 + 0.22 * Math.cos(t * Math.PI * 1.15);
      const r = Math.max(0.001, 0.46 * Math.pow(sinP, 0.58) * pearBulge);
      torsoPts.push(new THREE.Vector2(r, y));
    }
    const torsoGeom = new THREE.LatheGeometry(torsoPts, 36);
    const torsoMesh = new THREE.Mesh(torsoGeom, mats.mat_hamster_fur_gold);
    torsoMesh.scale.set(1.02, 1.0, 0.94);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    bodyTiltPivot.add(torsoMesh);

    // お腹のクリーム色毛並みパッチ（高分割回転体の一部）
    const bellyGeom = new THREE.SphereGeometry(0.41, 32, 24);
    const bellyMesh = new THREE.Mesh(bellyGeom, mats.mat_hamster_fur_cream);
    bellyMesh.scale.set(0.84, 0.96, 0.55);
    bellyMesh.position.set(0.0, -0.06, 0.24);
    bellyMesh.castShadow = true;
    bodyTiltPivot.add(bellyMesh);

    // 2. 頭部・ぷっくり頬袋・丸耳・瞳・鼻・口元
    const headGroup = new THREE.Group();
    headGroup.position.set(0.0, 0.50, 0.04);
    bodyTiltPivot.add(headGroup);

    const headGeom = new THREE.SphereGeometry(0.40, 36, 28);
    const headMesh = new THREE.Mesh(headGeom, mats.mat_hamster_fur_gold);
    headMesh.scale.set(1.06, 0.96, 0.98);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headGroup.add(headMesh);

    // マズル＆左右の膨らむ頬袋
    const cheekGeom = new THREE.SphereGeometry(0.21, 28, 22);
    const leftCheek = new THREE.Mesh(cheekGeom, mats.mat_hamster_fur_cream);
    leftCheek.position.set(-0.24, -0.08, 0.19);
    leftCheek.castShadow = true;
    headGroup.add(leftCheek);

    const rightCheek = new THREE.Mesh(cheekGeom, mats.mat_hamster_fur_cream);
    rightCheek.position.set(0.24, -0.08, 0.19);
    rightCheek.castShadow = true;
    headGroup.add(rightCheek);

    const muzzleMesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 20), mats.mat_hamster_fur_cream);
    muzzleMesh.scale.set(1.15, 0.85, 0.90);
    muzzleMesh.position.set(0, -0.07, 0.31);
    headGroup.add(muzzleMesh);

    // 左右の丸耳
    [-1, 1].forEach(function (side) {
      const earPivot = new THREE.Group();
      earPivot.position.set(side * 0.29, 0.29, -0.04);
      earPivot.rotation.z = -side * 0.36;
      earPivot.rotation.x = 0.15;

      const outerEar = new THREE.Mesh(new THREE.SphereGeometry(0.145, 24, 18), mats.mat_hamster_fur_gold);
      outerEar.scale.set(1.0, 1.12, 0.48);
      outerEar.castShadow = true;
      earPivot.add(outerEar);

      const innerEar = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 16), mats.mat_hamster_fur_cream);
      innerEar.scale.set(0.95, 1.05, 0.38);
      innerEar.position.z = 0.035;
      earPivot.add(innerEar);

      headGroup.add(earPivot);
    });

    // 艶のある瞳（ハイライトはクリーム毛並み小粒で表現）と小さな鼻・にっこり口
    const eyeGeom = new THREE.SphereGeometry(0.058, 24, 18);
    const glintGeom = new THREE.SphereGeometry(0.019, 14, 12);
    [-1, 1].forEach(function (side) {
      const eye = new THREE.Mesh(eyeGeom, mats.mat_hamster_feature);
      eye.position.set(side * 0.165, 0.07, 0.35);
      headGroup.add(eye);

      const glint = new THREE.Mesh(glintGeom, mats.mat_hamster_fur_cream);
      glint.position.set(side * 0.152, 0.09, 0.398);
      headGroup.add(glint);
    });

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.042, 20, 16), mats.mat_fabric_strap);
    nose.scale.set(1.2, 0.88, 0.9);
    nose.position.set(0.0, -0.015, 0.44);
    headGroup.add(nose);

    const smileCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.075, -0.085, 0.42),
      new THREE.Vector3(0.0, -0.115, 0.435),
      new THREE.Vector3(0.075, -0.085, 0.42)
    ]);
    const smileMesh = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 16, 0.012, 10, false), mats.mat_hamster_feature);
    headGroup.add(smileMesh);

    // 3. 手・足・ちょこんとした丸しっぽ
    const pawGeom = new THREE.SphereGeometry(0.115, 22, 18);
    const leftArm = new THREE.Mesh(pawGeom, mats.mat_hamster_fur_cream);
    leftArm.scale.set(0.85, 1.35, 0.85);
    leftArm.position.set(-0.42, 0.12, 0.16);
    leftArm.rotation.z = 0.45;
    leftArm.castShadow = true;
    bodyTiltPivot.add(leftArm);

    const rightArm = new THREE.Mesh(pawGeom, mats.mat_hamster_fur_cream);
    rightArm.scale.set(0.85, 1.35, 0.85);
    rightArm.position.set(0.42, 0.12, 0.16);
    rightArm.rotation.z = -0.45;
    rightArm.castShadow = true;
    bodyTiltPivot.add(rightArm);

    const leftFoot = new THREE.Mesh(pawGeom, mats.mat_hamster_fur_cream);
    leftFoot.scale.set(0.95, 0.72, 1.42);
    leftFoot.position.set(-0.22, -0.50, 0.12);
    leftFoot.castShadow = true;
    bodyTiltPivot.add(leftFoot);

    const rightFoot = new THREE.Mesh(pawGeom, mats.mat_hamster_fur_cream);
    rightFoot.scale.set(0.95, 0.72, 1.42);
    rightFoot.position.set(0.22, -0.50, 0.12);
    rightFoot.castShadow = true;
    bodyTiltPivot.add(rightFoot);

    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 16), mats.mat_hamster_fur_cream);
    tail.position.set(0.0, -0.40, -0.42);
    tail.castShadow = true;
    bodyTiltPivot.add(tail);

    // 4. 織り布の背負いハーネス（胴体を立体的に包むチューブベルト）
    [-1, 1].forEach(function (side) {
      const strapCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.18, 0.36, -0.34),
        new THREE.Vector3(side * 0.34, 0.40, 0.05),
        new THREE.Vector3(side * 0.32, 0.12, 0.39),
        new THREE.Vector3(side * 0.28, -0.22, 0.32),
        new THREE.Vector3(side * 0.22, -0.26, -0.35)
      ]);
      const strapMesh = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 28, 0.038, 12, false), mats.mat_fabric_strap);
      strapMesh.castShadow = true;
      bodyTiltPivot.add(strapMesh);
    });

    const chestBeltCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.31, 0.04, 0.37),
      new THREE.Vector3(0.0, 0.02, 0.44),
      new THREE.Vector3(0.31, 0.04, 0.37)
    ]);
    const chestBelt = new THREE.Mesh(new THREE.TubeGeometry(chestBeltCurve, 18, 0.034, 10, false), mats.mat_fabric_strap);
    bodyTiltPivot.add(chestBelt);

    const buckle = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.018, 14, 24), mats.mat_metal_brass);
    buckle.position.set(0, 0.02, 0.45);
    bodyTiltPivot.add(buckle);

    // 5. 背中のジェットパック（面取り木製バックプレート ＋ 左右2本の金属ベルノズルジェット ＋ 中央伸縮燃料タンク）
    const backpackGroup = new THREE.Group();
    backpackGroup.position.set(0.0, 0.04, -0.44);
    bodyTiltPivot.add(backpackGroup);

    // 面取り角丸バックプレート
    const plateShape = new THREE.Shape();
    const pw = 0.44, ph = 0.32, pr = 0.12;
    plateShape.moveTo(-pw + pr, -ph);
    plateShape.lineTo(pw - pr, -ph);
    plateShape.quadraticCurveTo(pw, -ph, pw, -ph + pr);
    plateShape.lineTo(pw, ph - pr);
    plateShape.quadraticCurveTo(pw, ph, pw - pr, ph);
    plateShape.lineTo(-pw + pr, ph);
    plateShape.quadraticCurveTo(-pw, ph, -pw, ph - pr);
    plateShape.lineTo(-pw, -ph + pr);
    plateShape.quadraticCurveTo(-pw, -ph, -pw + pr, -ph);
    const plateGeom = new THREE.ExtrudeGeometry(plateShape, {
      depth: 0.07,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.028,
      bevelSegments: 4
    });
    plateGeom.center();
    const backplate = new THREE.Mesh(plateGeom, mats.mat_wood_frame);
    backplate.castShadow = true;
    backpackGroup.add(backplate);

    // 左右2本のジェットノズル構築（回転体 LatheGeometry 32分割：ドーム圧力筒＋くびれスロート＋放物線ベルノズル）
    const jetPts = [
      new THREE.Vector2(0.185, -0.46), // ベルノズル下端開口
      new THREE.Vector2(0.155, -0.35),
      new THREE.Vector2(0.105, -0.24), // スロートくびれ部
      new THREE.Vector2(0.152, -0.15),
      new THREE.Vector2(0.162, 0.24),
      new THREE.Vector2(0.135, 0.34),
      new THREE.Vector2(0.075, 0.40),
      new THREE.Vector2(0.001, 0.42)   // ドーム頂部
    ];
    const jetBodyGeom = new THREE.LatheGeometry(jetPts, 32);

    function createOneJetThruster(side) {
      const jg = new THREE.Group();
      jg.position.set(side * 0.44, -0.02, -0.11);
      // 少しだけ外側へ開いた愛嬌のある取り付け角
      jg.rotation.z = side * 0.05;

      const cylinder = new THREE.Mesh(jetBodyGeom, mats.mat_metal_steel);
      cylinder.castShadow = true;
      cylinder.receiveShadow = true;
      jg.add(cylinder);

      // 真鍮固定バンド2本
      [-0.08, 0.16].forEach(function (by) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.166, 0.024, 14, 28), mats.mat_metal_brass);
        band.rotation.x = Math.PI * 0.5;
        band.position.y = by;
        band.castShadow = true;
        jg.add(band);
      });

      // 噴射口内部の発光コア
      const coreMat = mats.mat_nozzle_core.clone();
      coreMat.name = 'mat_nozzle_core';
      const coreDisc = new THREE.Mesh(new THREE.CircleGeometry(0.14, 24), coreMat);
      coreDisc.rotation.x = Math.PI * 0.5;
      coreDisc.position.y = -0.44;
      jg.add(coreDisc);

      // ソフトパーティクル・スプラット放出アンカー点
      const nozzleAnchor = new THREE.Object3D();
      nozzleAnchor.position.set(0, -0.49, 0);
      jg.add(nozzleAnchor);

      backpackGroup.add(jg);
      return { group: jg, coreMat: coreMat, anchor: nozzleAnchor };
    }

    const leftJet = createOneJetThruster(-1);
    const rightJet = createOneJetThruster(1);

    // 中央の伸縮燃料タンク（蓄積①：残量と回収で物理的な見た目サイズと内部液面が変化）
    const tankRoot = new THREE.Group();
    tankRoot.position.set(0.0, 0.02, -0.17);
    backpackGroup.add(tankRoot);

    const capProfile = [
      new THREE.Vector2(0.001, 0.11),
      new THREE.Vector2(0.12, 0.09),
      new THREE.Vector2(0.205, 0.03),
      new THREE.Vector2(0.21, 0.0)
    ];
    const topCapGeom = new THREE.LatheGeometry(capProfile, 28);
    const topCap = new THREE.Mesh(topCapGeom, mats.mat_metal_brass);
    topCap.position.y = 0.27;
    topCap.castShadow = true;
    tankRoot.add(topCap);

    const botCap = new THREE.Mesh(topCapGeom, mats.mat_metal_brass);
    botCap.rotation.x = Math.PI;
    botCap.position.y = -0.27;
    botCap.castShadow = true;
    tankRoot.add(botCap);

    // 内部の黄金燃料液メッシュ（底基準で高さが変化）
    const liquidGeom = new THREE.CylinderGeometry(0.172, 0.172, 0.50, 28, 1);
    liquidGeom.translate(0, 0.25, 0);
    const liquidMesh = new THREE.Mesh(liquidGeom, mats.mat_fuel_liquid);
    liquidMesh.position.y = -0.25;
    tankRoot.add(liquidMesh);

    // 外装ガラスカプセル胴
    const glassShell = new THREE.Mesh(new THREE.CylinderGeometry(0.202, 0.202, 0.54, 32, 1), mats.mat_tank_glass);
    tankRoot.add(glassShell);

    // タンクと左右ジェットを繋ぐ真鍮燃料パイプ
    [-1, 1].forEach(function (side) {
      const pipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.15, -0.20, -0.17),
        new THREE.Vector3(side * 0.28, -0.24, -0.16),
        new THREE.Vector3(side * 0.39, -0.16, -0.12)
      ]);
      const pipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 14, 0.022, 10, false), mats.mat_metal_brass);
      backpackGroup.add(pipe);
    });

    // 6. 状態別構造変化メッシュ群（排他的な到達状態で表示構成が切り替わる）

    // (a) STATE_SPINOUT_TUMBLE 用：頭上を公転する3D目回し星リング
    const dizzyStarsGroup = new THREE.Group();
    dizzyStarsGroup.position.set(0, 0.98, 0.05);
    dizzyStarsGroup.visible = false;
    const smallStarGeom = createBeveledStarGeometry(0.13, 0.058, 0.04, 0.014);
    for (let s = 0; s < 4; s++) {
      const a = (s / 4) * Math.PI * 2;
      const sm = new THREE.Mesh(smallStarGeom, mats.mat_star_crystal);
      sm.position.set(Math.cos(a) * 0.48, Math.sin(s * 1.5) * 0.05, Math.sin(a) * 0.48);
      sm.castShadow = true;
      dizzyStarsGroup.add(sm);
    }
    bodyTiltPivot.add(dizzyStarsGroup);

    // (b) STATE_FUEL_DEPLETED_GLIDE 用：緊急ハンカチ傘メッシュ
    const parachuteGroup = new THREE.Group();
    parachuteGroup.position.set(0, 0.92, -0.04);
    parachuteGroup.visible = false;
    const handleMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.72, 14), mats.mat_wood_frame);
    handleMesh.position.y = 0.22;
    parachuteGroup.add(handleMesh);

    const canopyPts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const r = Math.sin(t * Math.PI * 0.5) * 0.92;
      const y = 0.58 - (1.0 - Math.cos(t * Math.PI * 0.5)) * 0.34;
      canopyPts.push(new THREE.Vector2(Math.max(0.001, r), y));
    }
    const canopyMesh = new THREE.Mesh(new THREE.LatheGeometry(canopyPts, 32), mats.mat_fabric_strap);
    canopyMesh.castShadow = true;
    parachuteGroup.add(canopyMesh);
    bodyTiltPivot.add(parachuteGroup);

    // (c) STATE_STARLIGHT_CROWN 用：頭上に装着される一番星クラウン
    const equippedCrown = buildCrownGroup(mats);
    equippedCrown.position.set(0, 0.84, 0.04);
    equippedCrown.visible = false;
    bodyTiltPivot.add(equippedCrown);

    // 7. 動的接触影（地面または最上位の積層雲クッション面に投影されるAOデカール）
    const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), mats.mat_contact_ao.clone());
    contactShadow.material.name = 'mat_contact_ao';
    contactShadow.rotation.x = -Math.PI * 0.5;
    contactShadow.renderOrder = 2;

    return {
      root: root,
      bodyTiltPivot: bodyTiltPivot,
      headGroup: headGroup,
      leftCheek: leftCheek,
      rightCheek: rightCheek,
      leftArm: leftArm,
      rightArm: rightArm,
      leftFoot: leftFoot,
      rightFoot: rightFoot,
      leftJet: leftJet,
      rightJet: rightJet,
      tankRoot: tankRoot,
      liquidMesh: liquidMesh,
      dizzyStarsGroup: dizzyStarsGroup,
      parachuteGroup: parachuteGroup,
      equippedCrown: equippedCrown,
      contactShadow: contactShadow
    };
  }

  /**
   * 3段階すべてを含む真の3Dワールド構築
   */
  function buildWorld(scene, mats, stateEngine) {
    const worldRefs = {};

    // 0. 高度連動グラデーションスカイドーム
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(260, 36, 24), mats.mat_sky_dome);
    scene.add(skyDome);
    worldRefs.skyDome = skyDome;

    // =========================================================================
    // 第1段階：地面のすぐ上 (Stage 1: Rolling Meadow, Stone Launchpad, Pond, Stumps, Windmill, InstancedMesh Props)
    // =========================================================================
    const stage1Group = new THREE.Group();
    scene.add(stage1Group);

    // 起伏のある3D草原地形（1024x1024 草・土テクスチャ）
    const terrainGeom = new THREE.PlaneGeometry(220, 220, 72, 72);
    terrainGeom.rotateX(-Math.PI * 0.5);
    const posAttr = terrainGeom.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      const dist = Math.hypot(vx, vz);
      // 中央の発射台・池周辺 (dist < 18) は平坦、外周になだらかな3D丘陵を作る
      const hillMask = Math.max(0.0, Math.min(1.0, (dist - 18.0) / 28.0));
      const h = hillMask * hillMask * (
        3.6 +
        2.4 * Math.sin(vx * 0.065) * Math.cos(vz * 0.058) +
        1.8 * Math.cos(vx * 0.035 + vz * 0.042)
      );
      posAttr.setY(i, h);
    }
    terrainGeom.computeVertexNormals();
    const terrainMesh = new THREE.Mesh(terrainGeom, mats.mat_ground_grass);
    terrainMesh.receiveShadow = true;
    stage1Group.add(terrainMesh);

    // 中央の石畳発射台（回転体で滑らかに面取りされた円形石台＋接触影AO）
    const padPts = [
      new THREE.Vector2(0.0, 0.36),
      new THREE.Vector2(3.15, 0.36),
      new THREE.Vector2(3.42, 0.27),
      new THREE.Vector2(3.65, 0.02),
      new THREE.Vector2(3.75, 0.0)
    ];
    const launchpad = new THREE.Mesh(new THREE.LatheGeometry(padPts, 44), mats.mat_stone_masonry);
    launchpad.receiveShadow = true;
    launchpad.castShadow = true;
    stage1Group.add(launchpad);

    const launchpadAO = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 8.8), mats.mat_contact_ao);
    launchpadAO.rotation.x = -Math.PI * 0.5;
    launchpadAO.position.y = 0.025;
    stage1Group.add(launchpadAO);

    // 輝く小池（512x512 水面波紋テクスチャ＋縁石 InstancedMesh）
    const pondPos = new THREE.Vector3(-12.5, 0.06, -7.5);
    const pondMesh = new THREE.Mesh(new THREE.CircleGeometry(6.4, 48), mats.mat_water_pond);
    pondMesh.rotation.x = -Math.PI * 0.5;
    pondMesh.position.copy(pondPos);
    pondMesh.receiveShadow = true;
    stage1Group.add(pondMesh);
    worldRefs.pondMesh = pondMesh;

    // 根張りのある立体切り株4基（回転体＋断面＋接地AO）
    const stumpPts = [
      new THREE.Vector2(1.48, 0.0),
      new THREE.Vector2(1.18, 0.28),
      new THREE.Vector2(0.96, 0.76),
      new THREE.Vector2(0.92, 1.18),
      new THREE.Vector2(0.86, 1.24)
    ];
    const stumpBarkGeom = new THREE.LatheGeometry(stumpPts, 28);
    const stumpTopGeom = new THREE.CircleGeometry(0.86, 28);
    stumpTopGeom.rotateX(-Math.PI * 0.5);

    const stumpCoords = [
      { x: 7.4, z: -4.2, s: 1.05 },
      { x: -6.8, z: 3.4, s: 0.88 },
      { x: 11.8, z: 5.2, s: 1.15 },
      { x: -15.5, z: 5.8, s: 0.95 }
    ];
    stumpCoords.forEach(function (sc) {
      const sg = new THREE.Group();
      sg.position.set(sc.x, 0, sc.z);
      sg.scale.setScalar(sc.s);

      const bark = new THREE.Mesh(stumpBarkGeom, mats.mat_wood_bark);
      bark.castShadow = true;
      bark.receiveShadow = true;
      sg.add(bark);

      const top = new THREE.Mesh(stumpTopGeom, mats.mat_wood_frame);
      top.position.y = 1.245;
      top.receiveShadow = true;
      sg.add(top);

      const ao = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), mats.mat_contact_ao);
      ao.rotation.x = -Math.PI * 0.5;
      ao.position.y = 0.025;
      sg.add(ao);

      stage1Group.add(sg);
    });

    // 木製風車小屋（石積み土台＋木塔＋回転する布張り4枚羽根＋接地AO）
    const windmillGroup = new THREE.Group();
    windmillGroup.position.set(14.5, 0, -11.5);
    windmillGroup.rotation.y = -0.38;
    stage1Group.add(windmillGroup);

    const wmBase = new THREE.Mesh(
      new THREE.LatheGeometry([
        new THREE.Vector2(2.6, 0.0),
        new THREE.Vector2(2.3, 1.8),
        new THREE.Vector2(0.0, 1.8)
      ], 28),
      mats.mat_stone_masonry
    );
    wmBase.castShadow = true;
    wmBase.receiveShadow = true;
    windmillGroup.add(wmBase);

    const wmTower = new THREE.Mesh(
      new THREE.LatheGeometry([
        new THREE.Vector2(2.15, 1.75),
        new THREE.Vector2(1.55, 6.8),
        new THREE.Vector2(1.72, 7.0),
        new THREE.Vector2(0.01, 8.6)
      ], 28),
      mats.mat_wood_bark
    );
    wmTower.castShadow = true;
    wmTower.receiveShadow = true;
    windmillGroup.add(wmTower);

    const wmAO = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 6.8), mats.mat_contact_ao);
    wmAO.rotation.x = -Math.PI * 0.5;
    wmAO.position.y = 0.03;
    windmillGroup.add(wmAO);

    const windmillRotor = new THREE.Group();
    windmillRotor.position.set(0, 6.3, 1.75);
    windmillGroup.add(windmillRotor);
    worldRefs.windmillRotor = windmillRotor;

    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.42, 22, 18), mats.mat_metal_brass);
    windmillRotor.add(hub);

    const sailShape = new THREE.Shape();
    sailShape.moveTo(-0.28, 0.45);
    sailShape.lineTo(0.28, 0.45);
    sailShape.lineTo(0.42, 3.85);
    sailShape.lineTo(-0.22, 3.85);
    sailShape.closePath();
    const sailGeom = new THREE.ExtrudeGeometry(sailShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2
    });

    for (let b = 0; b < 4; b++) {
      const bladePivot = new THREE.Group();
      bladePivot.rotation.z = (b / 4) * Math.PI * 2;
      const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.9, 12), mats.mat_wood_frame);
      spar.position.y = 1.95;
      spar.castShadow = true;
      bladePivot.add(spar);

      const sail = new THREE.Mesh(sailGeom, mats.mat_fabric_strap);
      sail.position.set(0.12, 0, 0.03);
      sail.castShadow = true;
      bladePivot.add(sail);
      windmillRotor.add(bladePivot);
    }

    // ■ InstancedMesh 群による高密度な自然配置
    const dummy = new THREE.Object3D();

    // (1) InstancedMesh: 420本の立体草ブレード房
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.08, 0.0);
    bladeShape.quadraticCurveTo(-0.09, 0.45, 0.02, 0.92);
    bladeShape.quadraticCurveTo(0.09, 0.45, 0.08, 0.0);
    bladeShape.closePath();
    const bladeGeom = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.015, bevelEnabled: false });
    const grassCount = 420;
    const grassInst = new THREE.InstancedMesh(bladeGeom, mats.mat_foliage_leaf, grassCount);
    grassInst.castShadow = false;
    grassInst.receiveShadow = true;
    for (let i = 0; i < grassCount; i++) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      const rad = 4.2 + Math.sqrt(i / grassCount) * 34.0;
      const gx = Math.cos(ang) * rad;
      const gz = Math.sin(ang) * rad;
      if (Math.hypot(gx - pondPos.x, gz - pondPos.z) < 6.8) {
        dummy.position.set(gx + 10.0, 0, gz - 8.0);
      } else {
        dummy.position.set(gx, 0, gz);
      }
      dummy.rotation.set(( (i % 5) - 2 ) * 0.08, ang * 1.7, 0);
      const s = 0.55 + (i % 7) * 0.12;
      dummy.scale.set(s, s * (0.8 + (i % 4) * 0.18), s);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
    }
    grassInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(grassInst);

    // (2) InstancedMesh: 120輪の立体野花
    const flowerGeom = new THREE.LatheGeometry([
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.09, 0.08),
      new THREE.Vector2(0.22, 0.16),
      new THREE.Vector2(0.18, 0.20)
    ], 14);
    const flowerCount = 120;
    const flowerInst = new THREE.InstancedMesh(flowerGeom, mats.mat_flower_petal, flowerCount);
    for (let i = 0; i < flowerCount; i++) {
      const ang = i * 1.91;
      const rad = 4.8 + ((i * 17) % 100) * 0.26;
      let fx = Math.cos(ang) * rad;
      let fz = Math.sin(ang) * rad;
      if (Math.hypot(fx - pondPos.x, fz - pondPos.z) < 7.0) fx += 14.0;
      dummy.position.set(fx, 0.32 + (i % 3) * 0.08, fz);
      dummy.rotation.set(0.15 * Math.sin(i), ang, 0.15 * Math.cos(i));
      const fs = 0.8 + (i % 5) * 0.18;
      dummy.scale.setScalar(fs);
      dummy.updateMatrix();
      flowerInst.setMatrixAt(i, dummy.matrix);
    }
    flowerInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(flowerInst);

    // (3) InstancedMesh: 68個の自然丸石（池の縁石＋草原の小岩）＆接触影AO InstancedMesh
    const rockGeom = new THREE.IcosahedronGeometry(0.52, 2);
    const rPos = rockGeom.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const rx = rPos.getX(i), ry = rPos.getY(i), rz = rPos.getZ(i);
      const n = 0.86 + 0.18 * Math.sin(rx * 5.0 + ry * 4.0) * Math.cos(rz * 5.0);
      rPos.setXYZ(i, rx * n, ry * n * 0.72, rz * n);
    }
    rockGeom.computeVertexNormals();

    const rockCount = 68;
    const rockInst = new THREE.InstancedMesh(rockGeom, mats.mat_stone_masonry, rockCount);
    const rockAOInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.5, 1.5), mats.mat_contact_ao, rockCount);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;

    for (let i = 0; i < rockCount; i++) {
      let rx, rz, rs;
      if (i < 28) {
        // 池の縁をぐるりと囲む石
        const a = (i / 28) * Math.PI * 2;
        rx = pondPos.x + Math.cos(a) * (6.35 + (i % 3) * 0.18);
        rz = pondPos.z + Math.sin(a) * (6.35 + (i % 2) * 0.22);
        rs = 0.72 + (i % 4) * 0.22;
      } else {
        const a = i * 2.17;
        const d = 5.4 + ((i * 29) % 100) * 0.30;
        rx = Math.cos(a) * d;
        rz = Math.sin(a) * d;
        rs = 0.65 + (i % 5) * 0.26;
      }
      dummy.position.set(rx, rs * 0.22, rz);
      dummy.rotation.set(i * 0.4, i * 1.1, 0);
      dummy.scale.set(rs * 1.15, rs, rs * 0.95);
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(rx, 0.03, rz);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.setScalar(rs * 1.15);
      dummy.updateMatrix();
      rockAOInst.setMatrixAt(i, dummy.matrix);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    rockAOInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(rockInst);
    stage1Group.add(rockAOInst);

    // (4) InstancedMesh: 周囲の丘陵を彩る28本の丸木立（幹＋樹冠＋接地AO）
    const treeCount = 28;
    const trunkGeom = new THREE.CylinderGeometry(0.32, 0.52, 2.8, 16);
    trunkGeom.translate(0, 1.4, 0);
    const crownGeom = new THREE.SphereGeometry(1.85, 22, 18);
    const trunkInst = new THREE.InstancedMesh(trunkGeom, mats.mat_wood_bark, treeCount);
    const foliageInst = new THREE.InstancedMesh(crownGeom, mats.mat_foliage_leaf, treeCount);
    const treeAOInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.4, 4.4), mats.mat_contact_ao, treeCount);
    trunkInst.castShadow = true;
    foliageInst.castShadow = true;
    foliageInst.receiveShadow = true;

    for (let i = 0; i < treeCount; i++) {
      const a = (i / treeCount) * Math.PI * 2 + 0.18;
      // カメラ正面手前 (-0.45 < a - PI/2 < 0.45) を開けて視界を確保
      const radius = 23.0 + (i % 4) * 5.5;
      const tx = Math.cos(a) * radius;
      const tz = Math.sin(a) * radius - 4.0;
      const dist = Math.hypot(tx, tz);
      const hillMask = Math.max(0.0, Math.min(1.0, (dist - 18.0) / 28.0));
      const ty = hillMask * hillMask * (
        3.6 +
        2.4 * Math.sin(tx * 0.065) * Math.cos(tz * 0.058) +
        1.8 * Math.cos(tx * 0.035 + tz * 0.042)
      );
      const ts = 0.85 + (i % 5) * 0.18;

      dummy.position.set(tx, ty - 0.15, tz);
      dummy.rotation.set(0, a, 0);
      dummy.scale.setScalar(ts);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tx, ty + 3.0 * ts, tz);
      dummy.scale.set(ts * 1.1, ts * 0.95, ts * 1.1);
      dummy.updateMatrix();
      foliageInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tx, ty + 0.05, tz);
      dummy.rotation.set(-Math.PI * 0.5, 0, 0);
      dummy.scale.setScalar(ts);
      dummy.updateMatrix();
      treeAOInst.setMatrixAt(i, dummy.matrix);
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    foliageInst.instanceMatrix.needsUpdate = true;
    treeAOInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(trunkInst);
    stage1Group.add(foliageInst);
    stage1Group.add(treeAOInst);

    // (5) InstancedMesh: 72個の舞うたんぽぽ綿毛（第1段階の空気に浮かぶ）
    const fluffCount = 72;
    const fluffInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 12, 10), mats.mat_flower_petal, fluffCount);
    const fluffSeeds = [];
    for (let i = 0; i < fluffCount; i++) {
      fluffSeeds.push({
        x: (Math.sin(i * 7.13) * 22.0),
        y: 1.5 + (i / fluffCount) * 34.0,
        z: Math.cos(i * 5.71) * 12.0 - 2.0,
        spd: 0.5 + (i % 5) * 0.18,
        phase: i * 0.9
      });
    }
    stage1Group.add(fluffInst);
    worldRefs.fluffInst = fluffInst;
    worldRefs.fluffSeeds = fluffSeeds;

    // 6羽の立体小鳥（虫・寄生生物ゼロ、滑らかな回転体ボディと羽ばたく翼）
    const birds = [];
    const birdBodyGeom = new THREE.SphereGeometry(0.24, 20, 16);
    const wingGeom = new THREE.SphereGeometry(0.22, 16, 12);
    for (let b = 0; b < 6; b++) {
      const bg = new THREE.Group();
      const body = new THREE.Mesh(birdBodyGeom, mats.mat_hamster_fur_cream);
      body.scale.set(0.85, 0.82, 1.35);
      body.castShadow = true;
      bg.add(body);

      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 12), mats.mat_metal_brass);
      beak.rotation.x = Math.PI * 0.5;
      beak.position.z = 0.34;
      bg.add(beak);

      const lw = new THREE.Mesh(wingGeom, mats.mat_fabric_strap);
      lw.scale.set(1.3, 0.18, 0.65);
      lw.position.set(-0.24, 0.05, 0.0);
      bg.add(lw);

      const rw = new THREE.Mesh(wingGeom, mats.mat_fabric_strap);
      rw.scale.set(1.3, 0.18, 0.65);
      rw.position.set(0.24, 0.05, 0.0);
      bg.add(rw);

      scene.add(bg);
      birds.push({
        group: bg,
        lw: lw,
        rw: rw,
        baseY: 9.0 + b * 5.2,
        radius: 9.5 + (b % 3) * 3.8,
        speed: 0.42 + (b % 3) * 0.11,
        phase: b * 1.1
      });
    }
    worldRefs.birds = birds;

    // =========================================================================
    // 第2段階：雲の中 ＆ 蓄積②「通り過ぎた雲の層の積層システム」
    // =========================================================================
    const cloudGroup = new THREE.Group();
    scene.add(cloudGroup);

    const puffGeom = new THREE.SphereGeometry(1.35, 22, 18);

    // 各雲レイヤー（未突破の雲リング ＋ 突破後に足元へ1段ずつ積み上がる実在3D雲クッション段）
    const cloudLayerVisuals = stateEngine.cloudLayers.map(function (cl, idx) {
      // 上空に浮かぶ雲の層（10個の立体雲塊リング）
      const ringGroup = new THREE.Group();
      ringGroup.position.set(cl.centerX, cl.altitude, 0);
      const puffs = [];
      const puffCount = 10;
      for (let p = 0; p < puffCount; p++) {
        const a = (p / puffCount) * Math.PI * 2;
        const pm = new THREE.Mesh(puffGeom, mats.mat_cloud_puff);
        const rx = Math.cos(a) * 3.8;
        const rz = Math.sin(a) * 2.2;
        pm.position.set(rx, Math.sin(p * 1.7) * 0.28, rz);
        const sx = 1.25 + (p % 3) * 0.28;
        const sy = 0.72 + (p % 2) * 0.18;
        pm.scale.set(sx, sy, sx * 0.92);
        pm.castShadow = true;
        pm.receiveShadow = true;
        ringGroup.add(pm);
        puffs.push({ mesh: pm, dirX: Math.cos(a), dirZ: Math.sin(a), origX: rx, origZ: rz });
      }
      cloudGroup.add(ringGroup);

      // 突破後に足元に実体として積層されて残るふかふか雲クッション段
      const cushionGroup = new THREE.Group();
      cushionGroup.position.set(0, cl.stackedY, 0);
      cushionGroup.visible = false;
      for (let c = 0; c < 12; c++) {
        const ca = (c / 12) * Math.PI * 2;
        const rad = c < 4 ? 1.8 : 4.8;
        const cm = new THREE.Mesh(puffGeom, mats.mat_cloud_puff);
        cm.position.set(Math.cos(ca) * rad * 1.35, (c % 2) * 0.22 - 0.35, Math.sin(ca) * rad * 0.78);
        cm.scale.set(1.95, 0.82, 1.55);
        cm.receiveShadow = true;
        cm.castShadow = true;
        cushionGroup.add(cm);
      }
      cloudGroup.add(cushionGroup);

      return {
        ringGroup: ringGroup,
        puffs: puffs,
        cushionGroup: cushionGroup
      };
    });
    worldRefs.cloudLayerVisuals = cloudLayerVisuals;

    // (6) InstancedMesh: 奥行きの遠近視差を強調する96個の背景立体雲群
    const bgCloudCount = 96;
    const bgCloudInst = new THREE.InstancedMesh(puffGeom, mats.mat_cloud_puff, bgCloudCount);
    for (let i = 0; i < bgCloudCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const cx = side * (11.0 + ((i * 19) % 28)) + Math.sin(i) * 5.0;
      const cy = 22.0 + (i / bgCloudCount) * 76.0;
      const cz = -9.0 - ((i * 13) % 36);
      dummy.position.set(cx, cy, cz);
      dummy.rotation.set(0, i * 0.6, 0);
      const cs = 1.4 + (i % 5) * 0.55;
      dummy.scale.set(cs * 1.5, cs * 0.78, cs * 1.15);
      dummy.updateMatrix();
      bgCloudInst.setMatrixAt(i, dummy.matrix);
    }
    bgCloudInst.instanceMatrix.needsUpdate = true;
    cloudGroup.add(bgCloudInst);

    // =========================================================================
    // 空中燃料カプセル群（ひまわり種シェル＋黄金エネルギーコア 3Dメッシュ）
    // =========================================================================
    const seedPts = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const y = -0.44 + t * 0.88;
      const r = Math.max(0.002, Math.sin(t * Math.PI) * (0.30 - t * 0.08));
      seedPts.push(new THREE.Vector2(r, y));
    }
    const seedHuskGeom = new THREE.LatheGeometry(seedPts, 24);
    const fuelOrbGeom = new THREE.SphereGeometry(0.22, 22, 18);
    const haloRingGeom = new THREE.TorusGeometry(0.52, 0.032, 12, 28);

    const fuelMeshes = stateEngine.fuelCapsules.map(function (cap) {
      const fg = new THREE.Group();
      fg.position.set(cap.x, cap.y, cap.z);
      const sc = cap.isBig ? 1.26 : 1.0;
      fg.scale.setScalar(sc);

      const husk = new THREE.Mesh(seedHuskGeom, mats.mat_seed_shell);
      husk.scale.set(1.0, 1.0, 0.74);
      husk.position.y = -0.06;
      husk.castShadow = true;
      fg.add(husk);

      const gem = new THREE.Mesh(fuelOrbGeom, mats.mat_fuel_liquid);
      gem.position.set(0, 0.14, 0.14);
      fg.add(gem);

      const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.028, 12, 22), mats.mat_metal_brass);
      capRing.rotation.x = Math.PI * 0.5;
      capRing.position.y = 0.34;
      fg.add(capRing);

      const halo = new THREE.Mesh(haloRingGeom, mats.mat_star_crystal);
      fg.add(halo);

      scene.add(fg);
      return { group: fg, halo: halo, baseScale: sc };
    });
    worldRefs.fuelMeshes = fuelMeshes;

    // =========================================================================
    // 第3段階：星の近く ＆ 頂上の星空展望浮島（一番星クラウン台座）
    // =========================================================================
    const stage3Group = new THREE.Group();
    scene.add(stage3Group);

    // 立体三日月（面取り押し出し ExtrudeGeometry）
    const moonShape = new THREE.Shape();
    moonShape.absarc(0, 0, 5.2, -Math.PI * 0.44, Math.PI * 0.44, false);
    moonShape.absarc(1.95, 0.3, 4.35, Math.PI * 0.38, -Math.PI * 0.38, true);
    moonShape.closePath();
    const moonGeom = new THREE.ExtrudeGeometry(moonShape, {
      depth: 1.1,
      bevelEnabled: true,
      bevelThickness: 0.42,
      bevelSize: 0.38,
      bevelSegments: 5,
      curveSegments: 32
    });
    moonGeom.center();
    const moonMesh = new THREE.Mesh(moonGeom, mats.mat_moon_surface);
    moonMesh.position.set(17.5, 116.0, -24.0);
    moonMesh.rotation.set(0.1, -0.35, 0.28);
    stage3Group.add(moonMesh);
    worldRefs.moonMesh = moonMesh;

    // (7) InstancedMesh: 160個の立体5角星群（奥行き -45..+10 に3D分布）
    const starGeom = createBeveledStarGeometry(0.46, 0.21, 0.14, 0.045);
    const starCount = 160;
    const starInst = new THREE.InstancedMesh(starGeom, mats.mat_star_crystal, starCount);
    const starMeta = [];
    for (let i = 0; i < starCount; i++) {
      const sx = Math.sin(i * 4.73) * 34.0 + Math.cos(i * 2.1) * 8.0;
      const sy = 80.0 + (i / starCount) * 68.0;
      let sz = -6.0 - ((i * 11) % 38);
      if (i % 5 === 0) sz = 2.5 + (i % 4) * 1.6; // 手前を通過する立体視差星
      // 飛行ライン直上だけは衝突感がないよう少し左右へ寄せる
      const adjX = (Math.abs(sz) < 2.2 && Math.abs(sx) < 3.5) ? sx + 6.5 : sx;
      starMeta.push({ x: adjX, y: sy, z: sz, s: 0.55 + (i % 5) * 0.24, spd: 0.8 + (i % 4) * 0.35 });
      dummy.position.set(adjX, sy, sz);
      dummy.rotation.set(0, i * 0.5, 0);
      dummy.scale.setScalar(0.55 + (i % 5) * 0.24);
      dummy.updateMatrix();
      starInst.setMatrixAt(i, dummy.matrix);
    }
    starInst.instanceMatrix.needsUpdate = true;
    stage3Group.add(starInst);
    worldRefs.starInst = starInst;
    worldRefs.starMeta = starMeta;

    // 流れ星3基
    const shootingStars = [];
    for (let s = 0; s < 3; s++) {
      const sm = new THREE.Mesh(starGeom, mats.mat_star_crystal);
      sm.scale.setScalar(0.85);
      stage3Group.add(sm);
      shootingStars.push({ mesh: sm, phase: s * 2.4 });
    }
    worldRefs.shootingStars = shootingStars;

    // 頂上の星空展望浮島（y = 130.0：一番星クラウンのゴール台座＋接触影AO）
    const summitIsland = new THREE.Group();
    summitIsland.position.set(0, 130.0, 0);
    stage3Group.add(summitIsland);

    const terraceMesh = new THREE.Mesh(
      new THREE.LatheGeometry([
        new THREE.Vector2(0.0, 0.45),
        new THREE.Vector2(4.6, 0.45),
        new THREE.Vector2(4.95, 0.25),
        new THREE.Vector2(4.1, -0.55),
        new THREE.Vector2(1.8, -1.6),
        new THREE.Vector2(0.01, -2.0)
      ], 40),
      mats.mat_stone_masonry
    );
    terraceMesh.receiveShadow = true;
    terraceMesh.castShadow = true;
    summitIsland.add(terraceMesh);

    // 浮島を支える雲の台座リング
    for (let c = 0; c < 10; c++) {
      const a = (c / 10) * Math.PI * 2;
      const cp = new THREE.Mesh(puffGeom, mats.mat_cloud_puff);
      cp.position.set(Math.cos(a) * 4.4, -0.55, Math.sin(a) * 4.4);
      cp.scale.set(1.45, 0.78, 1.45);
      summitIsland.add(cp);
    }

    // 展望台の木柱アーチ4本＋茜布バナー＋柱足元の接触影AO
    for (let p = 0; p < 4; p++) {
      const pa = (p / 4) * Math.PI * 2 + Math.PI * 0.25;
      const px = Math.cos(pa) * 3.7;
      const pz = Math.sin(pa) * 3.7;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.20, 3.2, 16), mats.mat_wood_bark);
      post.position.set(px, 2.0, pz);
      post.castShadow = true;
      summitIsland.add(post);

      const postCap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), mats.mat_metal_brass);
      postCap.position.set(px, 3.65, pz);
      summitIsland.add(postCap);

      const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 1.45), mats.mat_fabric_strap);
      banner.position.set(px * 0.92, 2.55, pz * 0.92);
      banner.lookAt(0, 2.55, 0);
      summitIsland.add(banner);

      const postAO = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), mats.mat_contact_ao);
      postAO.rotation.x = -Math.PI * 0.5;
      postAO.position.set(px, 0.465, pz);
      summitIsland.add(postAO);
    }

    // 中央のクラウン台座＆未獲得時の待機一番星クラウン
    const pedestalAO = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), mats.mat_contact_ao);
    pedestalAO.rotation.x = -Math.PI * 0.5;
    pedestalAO.position.y = 0.465;
    summitIsland.add(pedestalAO);

    const shrineCrown = buildCrownGroup(mats);
    shrineCrown.scale.setScalar(1.45);
    shrineCrown.position.set(0, 1.65, 0);
    summitIsland.add(shrineCrown);
    worldRefs.shrineCrown = shrineCrown;

    // 頂上到達時に周囲を舞う祝福の星オービットリング
    const victoryOrbitGroup = new THREE.Group();
    victoryOrbitGroup.position.set(0, 1.8, 0);
    victoryOrbitGroup.visible = false;
    for (let v = 0; v < 8; v++) {
      const va = (v / 8) * Math.PI * 2;
      const vs = new THREE.Mesh(starGeom, mats.mat_star_crystal);
      vs.scale.setScalar(0.65);
      vs.position.set(Math.cos(va) * 3.1, Math.sin(v * 1.2) * 0.4, Math.sin(va) * 3.1);
      victoryOrbitGroup.add(vs);
    }
    summitIsland.add(victoryOrbitGroup);
    worldRefs.victoryOrbitGroup = victoryOrbitGroup;

    // =========================================================================
    // カメラ左脇に追従する非文字3Dミニ雲トーテム（何層の雲を積み上げたかが常時ひと目でわかる立体表現）
    // =========================================================================
    const cloudTotemGroup = new THREE.Group();
    const miniCloudItems = [];
    for (let i = 0; i < stateEngine.cloudLayers.length; i++) {
      const mg = new THREE.Group();
      mg.position.y = i * 0.30;
      for (let k = 0; k < 3; k++) {
        const mp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), mats.mat_cloud_puff);
        mp.position.set((k - 1) * 0.13, (k === 1 ? 0.04 : 0.0), 0);
        mp.scale.set(1.25, 0.78, 0.9);
        mg.add(mp);
      }
      mg.visible = false;
      cloudTotemGroup.add(mg);
      miniCloudItems.push(mg);
    }
    worldRefs.cloudTotemGroup = cloudTotemGroup;
    worldRefs.miniCloudItems = miniCloudItems;

    return worldRefs;
  }

  HamsterJet.Models = {
    createMaterials: createMaterials,
    buildHamsterRig: buildHamsterRig,
    buildWorld: buildWorld
  };
})(typeof window !== 'undefined' ? window : globalThis);

/*
================================================================================
【全マテリアルと使用マップ（map / bumpMap / roughnessMap 等）の対応表】
| No. | マテリアル名 (material.name) | 素材の対象物 | 使用マップ・解像度 |
| --- | ---------------------------- | ------------ | ------------------ |
| 01 | mat_ground_grass        | 地面の草原・丘陵地形 | map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024) |
| 02 | mat_stone_masonry       | 発射台石畳・池縁石・自然石・風車土台・頂上展望台石床 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 03 | mat_wood_bark           | 切り株外皮・木立の幹・風車木塔・展望台木柱 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 04 | mat_wood_frame          | ジェット背負い木枠・切り株断面・風車桁・ハンカチ傘の柄 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 05 | mat_fabric_strap        | 背負い布ハーネス・ハムスター鼻・風車羽根布・小鳥翼・展望台旗・緊急ハンカチ傘 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 06 | mat_metal_steel         | 左右2本のジェット圧力筒・放物線ベルノズル | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 07 | mat_metal_brass         | 燃料タンク上下蓋・ジェット固定バンド・配管・バックル・一番星クラウン本体 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 08 | mat_water_pond          | 地上の小池の水面 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 09 | mat_hamster_fur_gold    | 主役ハムスターのゴールデン毛並み（胴体・頭部・外耳） | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 10 | mat_hamster_fur_cream   | 主役ハムスターのクリーム腹毛・膨らむ頬袋・手足・しっぽ・瞳ハイライト・小鳥胴 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 11 | mat_hamster_feature     | 主役ハムスターの瞳・口元ライン | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 12 | mat_tank_glass          | 背中中央の伸縮燃料タンク外装ガラス | map (512x512), roughnessMap (512x512) |
| 13 | mat_fuel_liquid         | 燃料タンク内部の黄金燃料液・空中燃料カプセルのエネルギー核 | map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512) |
| 14 | mat_seed_shell          | 空中燃料カプセルの縞模様ひまわり種シェル外殻 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 15 | mat_foliage_leaf        | 草原の立体草ブレード群・周囲の木立の樹冠 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 16 | mat_flower_petal        | 野花の花頭・空中を舞うたんぽぽ綿毛 | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 17 | mat_cloud_puff          | 第2段階の雲レイヤー・足元の積層雲クッション段・背景立体雲・非文字3D雲トーテム | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 18 | mat_star_crystal        | 第3段階の立体星群・流れ星・王冠宝石・目回し星・燃料ハローリング | map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512) |
| 19 | mat_moon_surface        | 第3段階の立体三日月 | map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512) |
| 20 | mat_nozzle_core         | 左右ジェット噴射口内部の発光燃焼コア | map (512x512), emissiveMap (512x512) |
| 21 | mat_contact_ao          | ハムスター動的接地影および各地上構造物の接触影AOデカール | map (512x512), alphaMap (512x512) |
| 22 | mat_sky_dome            | 第1〜第3段階の高度連動空グラデーションドーム | ShaderMaterial (3段階グラデーションシェーダー) |
| 23 | mat_soft_particle_splat | ソフトパーティクル・スプラット法による炎と煙 (js/softParticleSplat.js) | uSplatMap (512x512), uDepthMap (シーン深度バッファ) |
================================================================================
*/
