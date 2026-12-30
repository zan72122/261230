/**
 * にんじゃ エアホッケー — Three.js r128 真の3D空間・メッシュ・動的透視カメラ構築 (js/world.js)
 *
 * 【3D必須仕様・3D品質仕様 準拠】
 * - すべて実在の3Dメッシュ（回転体 LatheGeometry、面取り ExtrudeGeometry、曲線 TubeGeometry、高分割 Sphere/Torus）で構築。
 * - 素の直方体や低分割球を主役に一切不使用。スプライト主役・2.5D・固定カメラ不使用。
 * - 繰り返し物（竹林72本、竹葉房180個、堀川石88個、青銅鋲56個、接触影パッド160枚）は InstancedMesh で高密度配置。
 * - 全接地オブジェクトに接触影（Contact AO）メッシュを配置。
 * - 空は天頂から地平線までの多段グラデーションドーム、遠景には連山メッシュと指数フォグで奥行きを表現。
 * - 透視投影カメラがドラッグ座標・チャージ蓄積・パリイ/強打イベントに応じて実空間で移動・画角変化し、遠近が動的に変化する。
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

  /**
   * 角丸長方形の THREE.Shape を作成（面取り ExtrudeGeometry 用）
   */
  function createRoundedRectShape(w, h, r) {
    const shape = new THREE.Shape();
    const hw = w * 0.5;
    const hh = h * 0.5;
    const cr = Math.min(r, hw * 0.48, hh * 0.48);

    shape.moveTo(-hw + cr, -hh);
    shape.lineTo(hw - cr, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    shape.lineTo(hw, hh - cr);
    shape.quadraticCurveTo(hw, hh, hw - cr, hh);
    shape.lineTo(-hw + cr, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    shape.lineTo(-hw, -hh + cr);
    shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
    return shape;
  }

  /**
   * 星形（目回し演出・手裏剣飾り用）の THREE.Shape を作成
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

  /**
   * 空グラデーションドーム用プロシージャルテクスチャ（512×512）
   * パステルベタ塗りや白飛ばしを避け、宵の群青から茜・琥珀へ遷移する飽和グラデーション
   */
  function createSkyDomeTexture() {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#0d132b');
    grad.addColorStop(0.28, '#1b2956');
    grad.addColorStop(0.46, '#393468');
    grad.addColorStop(0.56, '#8b3f3b');
    grad.addColorStop(0.64, '#c96b33');
    grad.addColorStop(0.72, '#2d243b');
    grad.addColorStop(1.0, '#121526');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    const tex = new THREE.CanvasTexture(c);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 全29マテリアルを一元生成（末尾のマテリアル対応表と1対1対応）
   */
  function createMaterialRegistry(tex) {
    const skyTex = createSkyDomeTexture();

    return {
      // 1. 道場檜板床（地面 1024×1024）
      mat_01_hinokiFloor: new THREE.MeshStandardMaterial({
        map: tex.hinokiFloor.map,
        bumpMap: tex.hinokiFloor.bumpMap,
        bumpScale: 0.035,
        roughnessMap: tex.hinokiFloor.roughnessMap,
        roughness: 0.52,
        metalness: 0.06
      }),
      // 2. 外庭の苔・玉砂利地面（地面 1024×1024）
      mat_02_courtyardGround: new THREE.MeshStandardMaterial({
        map: tex.courtyardGround.map,
        bumpMap: tex.courtyardGround.bumpMap,
        bumpScale: 0.09,
        roughnessMap: tex.courtyardGround.roughnessMap,
        roughness: 0.92,
        metalness: 0.0
      }),
      // 3. 道場木枠レール・柱・梁・変わり身丸太樹皮（古木 512×512）
      mat_03_darkTimber: new THREE.MeshStandardMaterial({
        map: tex.darkTimber.map,
        bumpMap: tex.darkTimber.bumpMap,
        bumpScale: 0.055,
        roughnessMap: tex.darkTimber.roughnessMap,
        roughness: 0.76,
        metalness: 0.04
      }),
      // 4. 城郭石垣基礎・石灯籠・川石（石材 512×512）
      mat_04_stoneMasonry: new THREE.MeshStandardMaterial({
        map: tex.stoneMasonry.map,
        bumpMap: tex.stoneMasonry.bumpMap,
        bumpScale: 0.085,
        roughnessMap: tex.stoneMasonry.roughnessMap,
        roughness: 0.88,
        metalness: 0.03
      }),
      // 5. 道場周囲の堀池水面（水面 512×512）
      mat_05_waterMoat: new THREE.MeshStandardMaterial({
        map: tex.waterRipple.map,
        bumpMap: tex.waterRipple.bumpMap,
        bumpScale: 0.045,
        roughnessMap: tex.waterRipple.roughnessMap,
        roughness: 0.14,
        metalness: 0.24,
        transparent: true,
        opacity: 0.93
      }),
      // 6. 相手忍者の藍染め装束（織布 512×512）
      mat_06_clothOpponentIndigo: new THREE.MeshStandardMaterial({
        map: tex.clothIndigo.map,
        bumpMap: tex.clothIndigo.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.clothIndigo.roughnessMap,
        roughness: 0.86,
        metalness: 0.0
      }),
      // 7. 自陣パドル持ち手・手前忍者袖の青緑装束（織布 512×512）
      mat_07_clothPlayerTeal: new THREE.MeshStandardMaterial({
        map: tex.clothPlayerTeal.map,
        bumpMap: tex.clothPlayerTeal.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.clothPlayerTeal.roughnessMap,
        roughness: 0.84,
        metalness: 0.0
      }),
      // 8. 鉢巻・帯・房飾りの茜朱布（織布 512×512）
      mat_08_clothCrimsonAccent: new THREE.MeshStandardMaterial({
        map: tex.clothCrimson.map,
        bumpMap: tex.clothCrimson.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.clothCrimson.roughnessMap,
        roughness: 0.80,
        metalness: 0.02
      }),
      // 9. 忍者の顔まわり肌・丸太木口用の暖色素材（織布/木肌 512×512）
      mat_09_clothNinjaSkin: new THREE.MeshStandardMaterial({
        map: tex.clothSkin.map,
        bumpMap: tex.clothSkin.bumpMap,
        bumpScale: 0.015,
        roughnessMap: tex.clothSkin.roughnessMap,
        roughness: 0.74,
        metalness: 0.0
      }),
      // 10. 通常ゴールのぼり旗（藍色渦巻き織布 512×512）
      mat_10_bannerNormal: new THREE.MeshStandardMaterial({
        map: tex.bannerNormal.map,
        bumpMap: tex.bannerNormal.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.bannerNormal.roughnessMap,
        roughness: 0.82,
        metalness: 0.02,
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
        side: THREE.DoubleSide
      }),
      // 13. パドル縁金具・道場装飾鋲の鍛造青銅（金属 512×512）
      mat_13_metalBronze: new THREE.MeshStandardMaterial({
        map: tex.metalBronze.map,
        bumpMap: tex.metalBronze.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.metalBronze.roughnessMap,
        metalnessMap: tex.metalBronze.metalnessMap,
        roughness: 0.34,
        metalness: 0.86
      }),
      // 14. 屋根瓦・鉄金具・手裏剣刃の黒鉄（金属 512×512）
      mat_14_metalDarkIron: new THREE.MeshStandardMaterial({
        map: tex.metalDarkIron.map,
        bumpMap: tex.metalDarkIron.bumpMap,
        bumpScale: 0.035,
        roughnessMap: tex.metalDarkIron.roughnessMap,
        metalnessMap: tex.metalDarkIron.metalnessMap,
        roughness: 0.40,
        metalness: 0.82
      }),
      // 15. 旗竿頭・巡目達成メダリオン・目回し星の鍍金黄金（金属 512×512）
      mat_15_metalGold: new THREE.MeshStandardMaterial({
        map: tex.metalGold.map,
        bumpMap: tex.metalGold.bumpMap,
        bumpScale: 0.025,
        roughnessMap: tex.metalGold.roughnessMap,
        metalnessMap: tex.metalGold.metalnessMap,
        roughness: 0.26,
        metalness: 0.92,
        emissive: new THREE.Color(0x4a3206),
        emissiveMap: tex.metalGold.map,
        emissiveIntensity: 0.42
      }),
      // 16. 未点灯時の提灯火袋・障子和紙（和紙 512×512）
      mat_16_washiUnlit: new THREE.MeshStandardMaterial({
        map: tex.washiPaper.map,
        bumpMap: tex.washiPaper.bumpMap,
        bumpScale: 0.02,
        roughnessMap: tex.washiPaper.roughnessMap,
        roughness: 0.86,
        metalness: 0.0,
        emissive: new THREE.Color(0x281a0c),
        emissiveMap: tex.washiPaper.map,
        emissiveIntensity: 0.22
      }),
      // 17. 点灯時の提灯火袋・障子和紙（和紙 512×512）
      mat_17_washiLit: new THREE.MeshStandardMaterial({
        map: tex.washiPaper.map,
        bumpMap: tex.washiPaper.bumpMap,
        bumpScale: 0.02,
        roughnessMap: tex.washiPaper.roughnessMap,
        roughness: 0.65,
        metalness: 0.0,
        emissive: new THREE.Color(0xff942e),
        emissiveMap: tex.washiPaper.map,
        emissiveIntensity: 1.35
      }),
      // 18. 竹林の青竹幹（竹節 512×512）
      mat_18_bambooStalk: new THREE.MeshStandardMaterial({
        map: tex.bamboo.map,
        bumpMap: tex.bamboo.bumpMap,
        bumpScale: 0.04,
        roughnessMap: tex.bamboo.roughnessMap,
        roughness: 0.46,
        metalness: 0.05
      }),
      // 19. 竹林の葉房・変わり身丸太の若葉（苔緑テクスチャ 1024×1024 流用）
      mat_19_bambooFoliage: new THREE.MeshStandardMaterial({
        map: tex.courtyardGround.map,
        bumpMap: tex.courtyardGround.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.courtyardGround.roughnessMap,
        color: new THREE.Color(0x52a458),
        roughness: 0.78,
        metalness: 0.0
      }),
      // 20. エネルギー玉コア（プラズマ渦紋 512×512）
      mat_20_energyOrbCore: new THREE.MeshStandardMaterial({
        map: tex.energyOrb.map,
        bumpMap: tex.energyOrb.bumpMap,
        bumpScale: 0.02,
        roughnessMap: tex.energyOrb.roughnessMap,
        emissive: new THREE.Color(0x38d4ff),
        emissiveMap: tex.energyOrb.map,
        emissiveIntensity: 1.45,
        roughness: 0.18,
        metalness: 0.12
      }),
      // 21. チャージ・光輪オーラ＆床紋様発光リング（プラズマ渦紋 512×512）
      mat_21_energyAuraRing: new THREE.MeshStandardMaterial({
        map: tex.energyOrb.map,
        roughnessMap: tex.energyOrb.roughnessMap,
        emissive: new THREE.Color(0xffb830),
        emissiveMap: tex.energyOrb.map,
        emissiveIntensity: 1.5,
        roughness: 0.22,
        metalness: 0.2,
        transparent: true,
        opacity: 0.88
      }),
      // 22. パリイ受け流し波紋リング（プラズマ渦紋 512×512）
      mat_22_parryShockwave: new THREE.MeshStandardMaterial({
        map: tex.energyOrb.map,
        emissive: new THREE.Color(0x56f0ff),
        emissiveMap: tex.energyOrb.map,
        emissiveIntensity: 1.8,
        roughness: 0.15,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
      // 23. 次ラリー召喚陣リング（プラズマ渦紋 512×512）
      mat_23_serveSummonRing: new THREE.MeshStandardMaterial({
        map: tex.energyOrb.map,
        emissive: new THREE.Color(0x46c8ff),
        emissiveMap: tex.energyOrb.map,
        emissiveIntensity: 1.4,
        roughness: 0.25,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
      // 24. 空グラデーション天球ドーム（空グラデーション 512×512）
      mat_24_skyGradientDome: new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        fog: false
      }),
      // 25. 遠景連山シルエット（石材凹凸テクスチャ 512×512）
      mat_25_distantMountain: new THREE.MeshStandardMaterial({
        map: tex.stoneMasonry.map,
        bumpMap: tex.stoneMasonry.bumpMap,
        bumpScale: 0.12,
        roughnessMap: tex.stoneMasonry.roughnessMap,
        color: new THREE.Color(0x283358),
        roughness: 0.95,
        metalness: 0.0
      }),
      // 26. 接地部アンビエントオクルージョン接触影（放射AO 512×512）
      mat_26_contactAO: new THREE.MeshBasicMaterial({
        map: tex.contactAO,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),
      // 27. 忍者のコミカルな白目ドーム（和紙テクスチャ 512×512）
      mat_27_eyeWhite: new THREE.MeshStandardMaterial({
        map: tex.washiPaper.map,
        roughnessMap: tex.washiPaper.roughnessMap,
        color: new THREE.Color(0xfff9ee),
        roughness: 0.32,
        metalness: 0.0
      }),
      // 28. 忍者の黒目瞳ドーム（黒鉄テクスチャ 512×512）
      mat_28_eyePupil: new THREE.MeshStandardMaterial({
        map: tex.metalDarkIron.map,
        roughnessMap: tex.metalDarkIron.roughnessMap,
        color: new THREE.Color(0x151824),
        roughness: 0.22,
        metalness: 0.35
      }),
      // 29. 火花・煙玉・紙吹雪エフェクト粒子（プラズマテクスチャ 512×512）
      mat_29_particleSpark: new THREE.MeshStandardMaterial({
        map: tex.energyOrb.map,
        emissive: new THREE.Color(0xffaa2b),
        emissiveMap: tex.energyOrb.map,
        emissiveIntensity: 1.25,
        roughness: 0.35,
        vertexColors: false,
        transparent: true,
        opacity: 0.92
      })
    };
  }

  /**
   * 接触影（Contact AO）メッシュを配置するヘルパー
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
   * 変わり身丸太（回転体 LatheGeometry ＋ 双葉 ExtrudeGeometry）の作成
   */
  function buildSubstitutionLog(mats) {
    const group = new THREE.Group();

    // 丸太本体（少し中央がくびれた温かみのある回転体シルエット）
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

    // 木口の明るい断面ディスク
    const capGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.05, 24);
    capGeo.rotateZ(Math.PI * 0.22);
    const capTop = new THREE.Mesh(capGeo, mats.mat_09_clothNinjaSkin);
    capTop.position.set(-0.39, 0.99, 0);
    group.add(capTop);

    // 頭頂からひょっこり生えたコミカルな若葉2枚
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

    const leafL = new THREE.Mesh(leafGeo, mats.mat_19_bambooFoliage);
    leafL.position.set(-0.08, 0.95, 0.05);
    leafL.rotation.z = 0.48;
    leafL.castShadow = true;
    group.add(leafL);

    const leafR = new THREE.Mesh(leafGeo, mats.mat_19_bambooFoliage);
    leafR.position.set(-0.02, 0.95, -0.04);
    leafR.rotation.z = -0.42;
    leafR.rotation.y = 0.5;
    leafR.castShadow = true;
    group.add(leafR);

    addContactAOMesh(group, mats.mat_26_contactAO, 0, 0.015, 0, 1.45, 1.15);
    group.visible = false;
    return group;
  }

  /**
   * 相手コミカル忍者の3Dキャラクターモデル構築
   * 回転体胴体・頭巾・曲線チューブ手足＆鉢巻・表情変化する目玉・回転星リング・パリイ波紋盾
   */
  function buildComicalOpponentNinja(mats) {
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // ぽっちゃり丸っこい忍者胴体（回転体 LatheGeometry 32分割）
    const torsoPts = [
      new THREE.Vector2(0.0, 0.18),
      new THREE.Vector2(0.46, 0.22),
      new THREE.Vector2(0.64, 0.52),
      new THREE.Vector2(0.62, 0.92),
      new THREE.Vector2(0.46, 1.24),
      new THREE.Vector2(0.0, 1.28)
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoPts, 32);
    const torso = new THREE.Mesh(torsoGeo, mats.mat_06_clothOpponentIndigo);
    torso.castShadow = true;
    bodyPivot.add(torso);

    // 茜色の腰帯（高分割トーラス）
    const beltGeo = new THREE.TorusGeometry(0.60, 0.085, 16, 36);
    beltGeo.rotateX(Math.PI * 0.5);
    const belt = new THREE.Mesh(beltGeo, mats.mat_08_clothCrimsonAccent);
    belt.position.y = 0.62;
    belt.castShadow = true;
    bodyPivot.add(belt);

    // 胸元の青銅丸紋プレート
    const chestPlateGeo = new THREE.CylinderGeometry(0.18, 0.20, 0.06, 24);
    chestPlateGeo.rotateX(Math.PI * 0.5);
    const chestPlate = new THREE.Mesh(chestPlateGeo, mats.mat_13_metalBronze);
    chestPlate.position.set(0, 0.92, 0.56);
    bodyPivot.add(chestPlate);

    // 丸い頭巾ヘッド（高分割 SphereGeometry 36×28）
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.66, 0.02);
    bodyPivot.add(headGroup);

    const headGeo = new THREE.SphereGeometry(0.50, 36, 28);
    const headMesh = new THREE.Mesh(headGeo, mats.mat_06_clothOpponentIndigo);
    headMesh.castShadow = true;
    headGroup.add(headMesh);

    // 頭巾の目出し窓（暖色肌メッシュ）
    const faceOpeningGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 28, 1, false, -0.75, 1.5);
    const faceOpening = new THREE.Mesh(faceOpeningGeo, mats.mat_09_clothNinjaSkin);
    faceOpening.position.set(0, 0.03, 0.14);
    headGroup.add(faceOpening);

    // コミカルな大きな両目（驚き・目回し時にスケール＆回転変化）
    const eyeWhiteGeo = new THREE.SphereGeometry(0.125, 24, 18);
    const pupilGeo = new THREE.SphereGeometry(0.068, 20, 16);

    const leftEye = new THREE.Group();
    leftEye.position.set(-0.16, 0.06, 0.45);
    const leftWhite = new THREE.Mesh(eyeWhiteGeo, mats.mat_27_eyeWhite);
    leftWhite.scale.set(1.0, 1.15, 0.65);
    const leftPupil = new THREE.Mesh(pupilGeo, mats.mat_28_eyePupil);
    leftPupil.position.set(0.02, 0.0, 0.065);
    leftEye.add(leftWhite, leftPupil);
    headGroup.add(leftEye);

    const rightEye = new THREE.Group();
    rightEye.position.set(0.16, 0.06, 0.45);
    const rightWhite = new THREE.Mesh(eyeWhiteGeo, mats.mat_27_eyeWhite);
    rightWhite.scale.set(1.0, 1.15, 0.65);
    const rightPupil = new THREE.Mesh(pupilGeo, mats.mat_28_eyePupil);
    rightPupil.position.set(-0.02, 0.0, 0.065);
    rightEye.add(rightWhite, rightPupil);
    headGroup.add(rightEye);

    // 額の茜鉢巻＋風になびく2本の鉢巻リボン（TubeGeometry）
    const bandGeo = new THREE.TorusGeometry(0.47, 0.065, 14, 36);
    bandGeo.rotateX(Math.PI * 0.5);
    const headband = new THREE.Mesh(bandGeo, mats.mat_08_clothCrimsonAccent);
    headband.position.y = 0.20;
    headGroup.add(headband);

    const foreheadCrest = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.05, 20),
      mats.mat_15_metalGold
    );
    foreheadCrest.rotation.x = Math.PI * 0.5;
    foreheadCrest.position.set(0, 0.21, 0.50);
    headGroup.add(foreheadCrest);

    const ribbonCurveL = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.12, 0.20, -0.45),
      new THREE.Vector3(-0.36, 0.26, -0.78),
      new THREE.Vector3(-0.55, 0.10, -1.12)
    ]);
    const ribbonL = new THREE.Mesh(
      new THREE.TubeGeometry(ribbonCurveL, 18, 0.055, 12, false),
      mats.mat_08_clothCrimsonAccent
    );
    ribbonL.castShadow = true;
    headGroup.add(ribbonL);

    const ribbonCurveR = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.12, 0.20, -0.45),
      new THREE.Vector3(0.38, 0.18, -0.80),
      new THREE.Vector3(0.58, -0.02, -1.10)
    ]);
    const ribbonR = new THREE.Mesh(
      new THREE.TubeGeometry(ribbonCurveR, 18, 0.055, 12, false),
      mats.mat_08_clothCrimsonAccent
    );
    ribbonR.castShadow = true;
    headGroup.add(ribbonR);

    // 曲線チューブの両腕＋両手に構えた丸い忍者小盾（打ち返し具）
    function makeNinjaArm(sign) {
      const armPivot = new THREE.Group();
      armPivot.position.set(sign * 0.56, 1.02, 0.10);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(sign * 0.26, -0.14, 0.26),
        new THREE.Vector3(sign * 0.20, -0.22, 0.56)
      ]);
      const sleeve = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 16, 0.135, 14, false),
        mats.mat_06_clothOpponentIndigo
      );
      sleeve.castShadow = true;
      armPivot.add(sleeve);

      // 手の丸盾ファン
      const fanPts = [
        new THREE.Vector2(0, 0.0),
        new THREE.Vector2(0.32, 0.04),
        new THREE.Vector2(0.36, 0.10),
        new THREE.Vector2(0.0, 0.14)
      ];
      const fanShield = new THREE.Mesh(
        new THREE.LatheGeometry(fanPts, 24),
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

    // ちょこちょこ走る両足
    function makeFoot(sign) {
      const footGeo = new THREE.SphereGeometry(0.19, 20, 16);
      footGeo.scale(0.95, 0.65, 1.35);
      const foot = new THREE.Mesh(footGeo, mats.mat_06_clothOpponentIndigo);
      foot.position.set(sign * 0.26, 0.13, 0.08);
      foot.castShadow = true;
      return foot;
    }
    const leftFoot = makeFoot(-1);
    const rightFoot = makeFoot(1);
    bodyPivot.add(leftFoot, rightFoot);

    // 頭上でくるくる回る目回し星リング（5個の面取り黄金星メッシュ）
    const dizzyStarsGroup = new THREE.Group();
    dizzyStarsGroup.position.set(0, 2.38, 0.1);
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

    // 第3段階：相手忍者が展開するパリイ光輪バリア
    const oppParryRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.065, 16, 40),
      mats.mat_22_parryShockwave.clone()
    );
    oppParryRing.position.set(0, 0.92, 0.78);
    oppParryRing.visible = false;
    root.add(oppParryRing);

    // 足元の接触影（Contact AO）
    const aoMesh = addContactAOMesh(root, mats.mat_26_contactAO, 0, 0.014, 0, 1.85, 1.55);

    return {
      root: root,
      bodyPivot: bodyPivot,
      headGroup: headGroup,
      leftEye: leftEye,
      rightEye: rightEye,
      leftArm: leftArm,
      rightArm: rightArm,
      leftFoot: leftFoot,
      rightFoot: rightFoot,
      ribbonL: ribbonL,
      ribbonR: ribbonR,
      dizzyStarsGroup: dizzyStarsGroup,
      oppParryRing: oppParryRing,
      aoMesh: aoMesh
    };
  }

  /**
   * プレイヤー自陣パドル（丸い回転体木製青銅盾＋3段階チャージ光輪＋パリイ衝撃波）の構築
   */
  function buildPlayerPaddle(mats) {
    const root = new THREE.Group();

    // 回転体（LatheGeometry 40分割）による重厚な丸型忍者盾パドル
    const shieldPts = [
      new THREE.Vector2(0.0, 0.34),
      new THREE.Vector2(0.28, 0.32),
      new THREE.Vector2(0.58, 0.24),
      new THREE.Vector2(0.84, 0.16),
      new THREE.Vector2(0.88, 0.06),
      new THREE.Vector2(0.76, 0.02),
      new THREE.Vector2(0.0, 0.02)
    ];
    const shieldWood = new THREE.Mesh(
      new THREE.LatheGeometry(shieldPts, 40),
      mats.mat_03_darkTimber
    );
    shieldWood.castShadow = true;
    shieldWood.receiveShadow = true;
    root.add(shieldWood);

    // 鍛造青銅の外周リムリング（TorusGeometry 48分割）
    const bronzeRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.84, 0.075, 18, 48),
      mats.mat_13_metalBronze
    );
    bronzeRim.rotation.x = Math.PI * 0.5;
    bronzeRim.position.y = 0.15;
    bronzeRim.castShadow = true;
    root.add(bronzeRim);

    // 盾を両脇から支える手前忍者の袖口グリップ（織布）
    for (let s = -1; s <= 1; s += 2) {
      const gripCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.52, 0.22, 0.25),
        new THREE.Vector3(s * 0.62, 0.32, 0.62),
        new THREE.Vector3(s * 0.55, 0.38, 0.96)
      ]);
      const sleeve = new THREE.Mesh(
        new THREE.TubeGeometry(gripCurve, 14, 0.12, 14, false),
        mats.mat_07_clothPlayerTeal
      );
      sleeve.castShadow = true;
      root.add(sleeve);
    }

    // 中央の宝玉コア（チャージ第1段階「小発光」から輝く）
    const coreGem = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 32, 24),
      mats.mat_20_energyOrbCore.clone()
    );
    coreGem.scale.set(1, 0.55, 1);
    coreGem.position.y = 0.31;
    root.add(coreGem);

    // チャージ第2段階「光の輪」リング
    const chargeRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(1.04, 0.045, 16, 48),
      mats.mat_21_energyAuraRing.clone()
    );
    chargeRingInner.rotation.x = Math.PI * 0.5;
    chargeRingInner.position.y = 0.24;
    chargeRingInner.visible = false;
    root.add(chargeRingInner);

    // チャージ第3段階「満タンの黄金オーラ」二重光輪
    const chargeRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.30, 0.06, 16, 56),
      mats.mat_21_energyAuraRing.clone()
    );
    chargeRingOuter.rotation.x = Math.PI * 0.5;
    chargeRingOuter.position.y = 0.30;
    chargeRingOuter.visible = false;
    root.add(chargeRingOuter);

    // タップパリイ時の受け流し波紋メッシュ
    const parryWaveMesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.08, 16, 48),
      mats.mat_22_parryShockwave
    );
    parryWaveMesh.rotation.x = Math.PI * 0.5;
    parryWaveMesh.position.y = 0.25;
    parryWaveMesh.visible = false;
    root.add(parryWaveMesh);

    const paddleLight = new THREE.PointLight(0xffb840, 0.4, 6.5);
    paddleLight.position.set(0, 0.85, 0);
    root.add(paddleLight);

    addContactAOMesh(root, mats.mat_26_contactAO, 0, 0.012, 0, 2.15, 2.15);

    return {
      root: root,
      coreGem: coreGem,
      chargeRingInner: chargeRingInner,
      chargeRingOuter: chargeRingOuter,
      parryWaveMesh: parryWaveMesh,
      paddleLight: paddleLight
    };
  }

  /**
   * エネルギー玉（3段階：1.小さな光球 → 2.尾を引く大玉 → 3.光輪をまとった特大エネルギー球）構築
   */
  function buildEnergyOrb(scene, mats) {
    const root = new THREE.Group();

    const sphereMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.0, 48, 36),
      mats.mat_20_energyOrbCore
    );
    sphereMesh.castShadow = true;
    root.add(sphereMesh);

    // Tier 3 用のジャイロ光輪2重トーラス
    const haloA = new THREE.Mesh(
      new THREE.TorusGeometry(1.42, 0.075, 16, 48),
      mats.mat_21_energyAuraRing
    );
    const haloB = new THREE.Mesh(
      new THREE.TorusGeometry(1.62, 0.055, 16, 48),
      mats.mat_21_energyAuraRing
    );
    haloB.rotation.x = Math.PI * 0.42;
    haloA.visible = false;
    haloB.visible = false;
    root.add(haloA, haloB);

    const orbLight = new THREE.PointLight(0x4ee2ff, 1.8, 10.5);
    orbLight.position.set(0, 0.6, 0);
    root.add(orbLight);

    const aoMesh = addContactAOMesh(scene, mats.mat_26_contactAO, 0, 0.013, 0, 1.2, 1.2, 0.65);

    // Tier 2 / Tier 3 で尾を引く彗星トレイル球群
    const trailMeshes = [];
    const trailGeo = new THREE.SphereGeometry(0.32, 16, 12);
    for (let i = 0; i < 12; i++) {
      const tMat = mats.mat_21_energyAuraRing.clone();
      tMat.opacity = 0.0;
      tMat.depthWrite = false;
      const tMesh = new THREE.Mesh(trailGeo, tMat);
      tMesh.visible = false;
      scene.add(tMesh);
      trailMeshes.push({ mesh: tMesh, x: 0, z: 0, active: false });
    }

    scene.add(root);

    return {
      root: root,
      sphereMesh: sphereMesh,
      haloA: haloA,
      haloB: haloB,
      orbLight: orbLight,
      aoMesh: aoMesh,
      trailMeshes: trailMeshes,
      trailHistory: []
    };
  }

  /**
   * 蓄積②：道場周囲8基の石灯籠・和紙提灯の構築
   */
  function buildDojoLanterns(scene, mats) {
    const lanterns = [];

    // 回転体による石灯籠台座
    const pedestalPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.46, 0.0),
      new THREE.Vector2(0.40, 0.18),
      new THREE.Vector2(0.20, 0.35),
      new THREE.Vector2(0.18, 1.05),
      new THREE.Vector2(0.42, 1.18),
      new THREE.Vector2(0.0, 1.20)
    ];
    const pedestalGeo = new THREE.LatheGeometry(pedestalPts, 24);

    // 提灯の蛇腹和紙火袋（サイン波でリブをつけた回転体）
    const chamberPts = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const rib = Math.sin(t * Math.PI * 6) * 0.022;
      const rad = Math.sin(t * Math.PI) * 0.22 + 0.18 + rib;
      chamberPts.push(new THREE.Vector2(i === 0 || i === 18 ? 0.02 : rad, 1.20 + t * 0.72));
    }
    const chamberGeo = new THREE.LatheGeometry(chamberPts, 28);

    // 笠屋根（反りのある回転体）
    const roofPts = [
      new THREE.Vector2(0.0, 2.34),
      new THREE.Vector2(0.10, 2.24),
      new THREE.Vector2(0.28, 2.06),
      new THREE.Vector2(0.56, 1.94),
      new THREE.Vector2(0.52, 1.90),
      new THREE.Vector2(0.0, 1.90)
    ];
    const roofGeo = new THREE.LatheGeometry(roofPts, 24);

    const flameGeo = new THREE.SphereGeometry(0.12, 16, 14);
    flameGeo.scale(0.8, 1.45, 0.8);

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

        const cap = new THREE.Mesh(roofGeo, mats.mat_14_metalDarkIron);
        cap.castShadow = true;
        grp.add(cap);

        const flame = new THREE.Mesh(flameGeo, mats.mat_21_energyAuraRing);
        flame.position.y = 1.54;
        flame.visible = false;
        grp.add(flame);

        const light = new THREE.PointLight(0xff9636, 0.0, 7.5);
        light.position.set(0, 1.6, 0);
        grp.add(light);

        addContactAOMesh(grp, mats.mat_26_contactAO, 0, 0.015, 0, 1.35, 1.35);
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
   * 蓄積①：奥の高台に立ち並ぶ6本の「忍者のぼり旗」掛けと、5つの巡目達成黄金メダリオンの構築
   */
  function buildBannerGallery(scene, mats) {
    const slots = [];
    const rackZ = -9.15;

    // 高台の檜縁台（面取り ExtrudeGeometry）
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
    addContactAOMesh(scene, mats.mat_26_contactAO, 0, 0.012, rackZ, 11.4, 2.0);

    // 6つの旗スロット台座とアニメーション旗メッシュ一式
    for (let i = 0; i < 6; i++) {
      const sx = -4.0 + i * 1.6;
      const slotRoot = new THREE.Group();
      slotRoot.position.set(sx, 0.48, rackZ);
      scene.add(slotRoot);

      // 青銅の旗立てソケット
      const socketPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.24, 0),
        new THREE.Vector2(0.18, 0.26),
        new THREE.Vector2(0, 0.28)
      ];
      const socket = new THREE.Mesh(
        new THREE.LatheGeometry(socketPts, 20),
        mats.mat_13_metalBronze
      );
      socket.castShadow = true;
      slotRoot.add(socket);

      // 旗本体グループ（ゴール時に下から勢いよくせり上がる）
      const flagRig = new THREE.Group();
      flagRig.scale.set(0.01, 0.01, 0.01);
      flagRig.visible = false;
      slotRoot.add(flagRig);

      // 旗竿＋横腕木
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.065, 3.3, 18),
        mats.mat_03_darkTimber
      );
      pole.position.y = 1.65;
      pole.castShadow = true;
      flagRig.add(pole);

      const crossArm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 1.02, 14),
        mats.mat_03_darkTimber
      );
      crossArm.rotation.z = Math.PI * 0.5;
      crossArm.position.set(0.48, 3.16, 0);
      flagRig.add(crossArm);

      // 竿頭の黄金宝珠／手裏剣飾り
      const finialSphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 20, 16),
        mats.mat_15_metalGold
      );
      finialSphere.position.y = 3.36;
      flagRig.add(finialSphere);

      const shurikenShape = createStarShape(4, 0.22, 0.07);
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
      finialStar.position.set(0, 3.42, -0.015);
      finialStar.visible = false;
      flagRig.add(finialStar);

      // 風になびく布メッシュ（14×22分割の頂点をリアルタイム波打ち変形）
      const clothGeo = new THREE.PlaneGeometry(0.94, 2.25, 14, 22);
      const basePositions = clothGeo.attributes.position.array.slice();
      const clothMesh = new THREE.Mesh(clothGeo, mats.mat_10_bannerNormal);
      clothMesh.position.set(0.48, 2.0, 0.02);
      clothMesh.castShadow = true;
      flagRig.add(clothMesh);

      // パリイ黄金旗専用の揺れる茜金房飾り
      const tassel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.09, 0.36, 16),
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

    // 奥の道場大鳥居門梁と巡目達成メダリオン5基
    const gateGroup = new THREE.Group();
    gateGroup.position.set(0, 0, -10.3);
    scene.add(gateGroup);

    for (let s = -1; s <= 1; s += 2) {
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.38, 5.4, 28),
        mats.mat_03_darkTimber
      );
      pillar.position.set(s * 5.1, 2.7, 0);
      pillar.castShadow = true;
      gateGroup.add(pillar);
      addContactAOMesh(gateGroup, mats.mat_26_contactAO, s * 5.1, 0.014, 0, 1.4, 1.4);
    }

    // 反り屋根笠木（TubeGeometry）
    const beamCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-6.4, 5.45, 0),
      new THREE.Vector3(-3.0, 5.18, 0),
      new THREE.Vector3(0.0, 5.10, 0),
      new THREE.Vector3(3.0, 5.18, 0),
      new THREE.Vector3(6.4, 5.45, 0)
    ]);
    const topBeam = new THREE.Mesh(
      new THREE.TubeGeometry(beamCurve, 32, 0.28, 18, false),
      mats.mat_14_metalDarkIron
    );
    topBeam.castShadow = true;
    gateGroup.add(topBeam);

    const subBeamShape = createRoundedRectShape(11.4, 0.34, 0.08);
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
    subBeam.position.set(0, 4.45, -0.17);
    subBeam.castShadow = true;
    gateGroup.add(subBeam);

    // 6本満杯達成ごとに1つずつ黄金点灯する屋根メダリオン（5個）
    const cycleMedallions = [];
    for (let m = 0; m < 5; m++) {
      const mx = -2.6 + m * 1.3;
      const med = new THREE.Mesh(
        new THREE.TorusGeometry(0.24, 0.07, 16, 32),
        mats.mat_13_metalBronze
      );
      med.position.set(mx, 4.45, 0.24);
      gateGroup.add(med);
      cycleMedallions.push(med);
    }

    return {
      slots: slots,
      cycleMedallions: cycleMedallions
    };
  }

  /**
   * 繰り返しオブジェクトの InstancedMesh 群（竹林・竹葉・川石・青銅鋲・接触影パッド）構築
   */
  function buildInstancedEnvironment(scene, mats) {
    const dummy = new THREE.Object3D();

    // 1. 竹林72本（外庭の左右〜奥を囲む立体竹林）
    const bambooCount = 72;
    const stalkGeo = new THREE.CylinderGeometry(0.105, 0.145, 7.6, 16, 4);
    const bambooInst = new THREE.InstancedMesh(stalkGeo, mats.mat_18_bambooStalk, bambooCount);
    bambooInst.castShadow = true;
    bambooInst.receiveShadow = true;

    // 2. 竹葉房180個（変形十二面体ベースの豊かな葉群）
    const leafCount = 180;
    const foliageGeo = new THREE.DodecahedronGeometry(0.68, 1);
    foliageGeo.scale(1.35, 0.62, 1.15);
    const leafInst = new THREE.InstancedMesh(foliageGeo, mats.mat_19_bambooFoliage, leafCount);
    leafInst.castShadow = true;

    // 3. 堀池縁の川石88個（頂点摂動した滑らかな自然石）
    const stoneCount = 88;
    const rockGeo = new THREE.SphereGeometry(0.42, 18, 14);
    const rPos = rockGeo.attributes.position;
    for (let i = 0; i < rPos.count; i++) {
      const vx = rPos.getX(i);
      const vy = rPos.getY(i);
      const vz = rPos.getZ(i);
      const n = 0.82 + 0.26 * Math.sin(vx * 5.1 + vy * 3.7) * Math.cos(vz * 4.3);
      rPos.setXYZ(i, vx * n * 1.2, vy * n * 0.68, vz * n);
    }
    rockGeo.computeVertexNormals();
    const stoneInst = new THREE.InstancedMesh(rockGeo, mats.mat_04_stoneMasonry, stoneCount);
    stoneInst.castShadow = true;
    stoneInst.receiveShadow = true;

    // 4. 竹と川石すべての接地接触影パッド（160枚）
    const aoGeo = new THREE.PlaneGeometry(1, 1);
    aoGeo.rotateX(-Math.PI * 0.5);
    const aoInst = new THREE.InstancedMesh(
      aoGeo,
      mats.mat_26_contactAO,
      bambooCount + stoneCount
    );
    let aoIdx = 0;
    let leafIdx = 0;

    for (let i = 0; i < bambooCount; i++) {
      const t = i / bambooCount;
      const arc = -Math.PI * 1.12 + t * Math.PI * 1.24 - Math.PI * 0.5;
      const radius = 12.6 + ((i * 37) % 11) * 0.75;
      const bx = Math.sin(arc) * radius * 1.05;
      const bz = Math.cos(arc) * radius * 1.12 - 2.0;
      const hScale = 0.82 + ((i * 19) % 7) * 0.08;

      dummy.position.set(bx, 3.8 * hScale - 0.55, bz);
      dummy.rotation.set(((i % 5) - 2) * 0.03, i * 0.7, ((i % 7) - 3) * 0.025);
      dummy.scale.set(1, hScale, 1);
      dummy.updateMatrix();
      bambooInst.setMatrixAt(i, dummy.matrix);

      // 足元接触影
      dummy.position.set(bx, -0.53, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.85, 1, 0.85);
      dummy.updateMatrix();
      aoInst.setMatrixAt(aoIdx++, dummy.matrix);

      // 葉房を上部に取り付け
      for (let c = 0; c < 3 && leafIdx < leafCount; c++) {
        dummy.position.set(
          bx + (c - 1) * 0.55,
          5.2 * hScale + c * 0.65,
          bz + ((c % 2) - 0.5) * 0.5
        );
        dummy.rotation.set(c * 0.2, i + c, 0.15);
        const ls = 0.85 + (c % 2) * 0.35;
        dummy.scale.set(ls, ls, ls);
        dummy.updateMatrix();
        leafInst.setMatrixAt(leafIdx++, dummy.matrix);
      }
    }
    while (leafIdx < leafCount) {
      dummy.position.set(0, -50, 0);
      dummy.scale.set(0.01, 0.01, 0.01);
      dummy.updateMatrix();
      leafInst.setMatrixAt(leafIdx++, dummy.matrix);
    }

    // 堀池の外周に沿って川石を配置
    for (let i = 0; i < stoneCount; i++) {
      const ratio = i / stoneCount;
      const ang = ratio * Math.PI * 2;
      const rx = Math.cos(ang) * (9.2 + Math.sin(i * 2.3) * 0.45);
      const rz = Math.sin(ang) * (12.2 + Math.cos(i * 1.9) * 0.45) - 0.6;
      const sScale = 0.72 + ((i * 23) % 9) * 0.09;

      dummy.position.set(rx, -0.44, rz);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.set(sScale, sScale, sScale);
      dummy.updateMatrix();
      stoneInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(rx, -0.53, rz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1.25 * sScale, 1, 1.15 * sScale);
      dummy.updateMatrix();
      aoInst.setMatrixAt(aoIdx++, dummy.matrix);
    }

    // 5. アリーナ木枠レールの鍛造青銅飾り鋲56個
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

    bambooInst.instanceMatrix.needsUpdate = true;
    leafInst.instanceMatrix.needsUpdate = true;
    stoneInst.instanceMatrix.needsUpdate = true;
    aoInst.instanceMatrix.needsUpdate = true;
    studInst.instanceMatrix.needsUpdate = true;

    scene.add(bambooInst, leafInst, stoneInst, aoInst, studInst);
  }

  /**
   * 道場アリーナ・外庭・堀池・遠景連山・空・照明の全体構築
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
    scene.background = new THREE.Color(0x1b2444);
    scene.fog = new THREE.FogExp2(0x232d52, 0.0105);

    // 真の透視投影カメラ（固定せず操作と連動して位置・注視点・FOVが動的に変化する）
    const camera = new THREE.PerspectiveCamera(47, width / height, 0.2, 260);
    camera.position.set(0, 9.4, 14.6);
    camera.lookAt(0, 0.4, -1.6);

    const textures = window.NinjaTextures.buildAllTextures();
    const mats = createMaterialRegistry(textures);

    // 空グラデーション天球
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(190, 32, 24),
      mats.mat_24_skyGradientDome
    );
    scene.add(skyDome);

    // 遠景の山並みリング（フォグと溶け合って奥行きを作る）
    const mountainGeo = new THREE.CylinderGeometry(86, 94, 24, 64, 4, true);
    const mPos = mountainGeo.attributes.position;
    for (let i = 0; i < mPos.count; i++) {
      const my = mPos.getY(i);
      if (my > 0) {
        const mx = mPos.getX(i);
        const mz = mPos.getZ(i);
        const ang = Math.atan2(mz, mx);
        const peak =
          Math.sin(ang * 5) * 4.8 +
          Math.cos(ang * 11 + 1.2) * 2.6 +
          Math.sin(ang * 19) * 1.2;
        mPos.setY(i, my + peak);
      }
    }
    mountainGeo.computeVertexNormals();
    const mountainMesh = new THREE.Mesh(mountainGeo, mats.mat_25_distantMountain);
    mountainMesh.position.y = 6.5;
    scene.add(mountainMesh);

    // 外庭の苔・玉砂利地面（1024×1024）
    const courtyardGeo = new THREE.PlaneGeometry(180, 180, 24, 24);
    courtyardGeo.rotateX(-Math.PI * 0.5);
    const courtyardMesh = new THREE.Mesh(courtyardGeo, mats.mat_02_courtyardGround);
    courtyardMesh.position.y = -0.56;
    courtyardMesh.receiveShadow = true;
    scene.add(courtyardMesh);

    // 道場を囲む堀池の水面（512×512 波紋アニメーション対応）
    const waterShape = createRoundedRectShape(17.8, 23.8, 2.4);
    const waterGeo = new THREE.ShapeGeometry(waterShape, 24);
    waterGeo.rotateX(-Math.PI * 0.5);
    const waterMesh = new THREE.Mesh(waterGeo, mats.mat_05_waterMoat);
    waterMesh.position.set(0, -0.46, -0.6);
    waterMesh.receiveShadow = true;
    scene.add(waterMesh);

    // 城郭石垣の道場土台（面取り ExtrudeGeometry）
    const stoneBaseShape = createRoundedRectShape(13.2, 18.2, 0.9);
    const stoneBaseGeo = new THREE.ExtrudeGeometry(stoneBaseShape, {
      depth: 0.52,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 4
    });
    stoneBaseGeo.rotateX(-Math.PI * 0.5);
    const stoneFoundation = new THREE.Mesh(stoneBaseGeo, mats.mat_04_stoneMasonry);
    stoneFoundation.position.set(0, -0.54, 0);
    stoneFoundation.receiveShadow = true;
    stoneFoundation.castShadow = true;
    scene.add(stoneFoundation);
    addContactAOMesh(scene, mats.mat_26_contactAO, 0, -0.45, 0, 14.4, 19.4, 0.72);

    // 道場アリーナの檜板張り床（1024×1024 地面主役メッシュ）
    const floorShape = createRoundedRectShape(9.5, 15.9, 0.35);
    const floorGeo = new THREE.ExtrudeGeometry(floorShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 3
    });
    // ExtrudeGeometry の UV を 0..1 に正規化して 1024×1024 木目＆象嵌テクスチャを正確に貼る
    floorGeo.computeBoundingBox();
    const fBox = floorGeo.boundingBox;
    const fUv = floorGeo.attributes.uv;
    const fPos = floorGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      const u = (fPos.getX(i) - fBox.min.x) / (fBox.max.x - fBox.min.x);
      const v = (fPos.getY(i) - fBox.min.y) / (fBox.max.y - fBox.min.y);
      fUv.setXY(i, u, v);
    }
    floorGeo.rotateX(-Math.PI * 0.5);
    const arenaFloor = new THREE.Mesh(floorGeo, mats.mat_01_hinokiFloor);
    arenaFloor.position.y = -0.15;
    arenaFloor.receiveShadow = true;
    scene.add(arenaFloor);

    // 床に彫り込まれた3重の発光円環紋様（蓄積②の光レベルに呼応して段階点灯）
    const floorCrestRings = [];
    const crestRadii = [1.15, 1.85, 2.55];
    for (let c = 0; c < 3; c++) {
      const cMat = mats.mat_21_energyAuraRing.clone();
      cMat.opacity = 0.08;
      cMat.emissiveIntensity = 0.2;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(crestRadii[c], 0.035, 12, 56),
        cMat
      );
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 0.014;
      scene.add(ring);
      floorCrestRings.push(ring);
    }

    // 左右とゴール脇の面取り木枠バンパーレール（素の BoxGeometry を一切使わず ExtrudeGeometry で滑らかに面取り）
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
      addContactAOMesh(scene, mats.mat_26_contactAO, side * 4.72, 0.012, 0, 0.85, 16.0, 0.68);
    }

    // ゴール口の左右を固めるエンドバンパーレール4本＋青銅擬宝珠コーナー柱4基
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

        // ゴールポスト柱（回転体擬宝珠）
        const goalPost = new THREE.Mesh(cornerPostGeo, mats.mat_13_metalBronze);
        goalPost.position.set(side * 2.62, 0, end * 7.98);
        goalPost.castShadow = true;
        scene.add(goalPost);
        addContactAOMesh(
          scene,
          mats.mat_26_contactAO,
          side * 2.62,
          0.014,
          end * 7.98,
          0.95,
          0.95
        );
      }
    }

    // 決着・不成立時に自陣床に浮かび上がる「次ラリー召喚陣リング」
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

    // 照明設計（夕暮れ黄金リム太陽光＋空地バウンス半球光）
    const hemiLight = new THREE.HemisphereLight(0x7c96db, 0x3b2618, 0.68);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffcb88, 1.28);
    sunLight.position.set(11.5, 16.5, 9.5);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 48;
    sunLight.shadow.camera.left = -13;
    sunLight.shadow.camera.right = 13;
    sunLight.shadow.camera.top = 14;
    sunLight.shadow.camera.bottom = -14;
    sunLight.shadow.bias = -0.0006;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x5d82ff, 0.42);
    rimLight.position.set(-10, 8, -12);
    scene.add(rimLight);

    // InstancedMesh による周囲の竹林・川石・青銅鋲・接触影パッド構築
    buildInstancedEnvironment(scene, mats);

    // 蓄積①・蓄積②・キャラクター・パドル・玉・変わり身丸太の構築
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

    // パーティクルプール（火花・煙玉・祝祭和紙吹雪）
    const particles = [];
    const sparkGeo = new THREE.SphereGeometry(0.11, 12, 10);
    for (let i = 0; i < 90; i++) {
      const pMat = mats.mat_29_particleSpark.clone();
      const pMesh = new THREE.Mesh(sparkGeo, pMat);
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
        life: 0,
        maxLife: 0.6,
        kind: 'SPARK'
      });
    }

    // 動的透視投影カメラの状態（操作に反応して遠近をリアルタイム変化させる）
    const cameraRig = {
      x: 0,
      y: 9.4,
      z: 14.6,
      lookX: 0,
      lookY: 0.4,
      lookZ: -1.6,
      fov: 47,
      shakeAmp: 0,
      impulseZ: 0
    };

    // 床面（Y=0）への正確な3Dレイキャスト変換用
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
      for (let i = 0; i < particles.length && spawned < count; i++) {
        const p = particles[i];
        if (p.active) continue;
        p.active = true;
        p.kind = kind || 'SPARK';
        p.x = x + (Math.random() - 0.5) * 0.35;
        p.y = y + Math.random() * 0.25;
        p.z = z + (Math.random() - 0.5) * 0.35;
        const ang = Math.random() * Math.PI * 2;
        const spd = (1.5 + Math.random() * 4.5) * (speedScale || 1);
        p.vx = Math.cos(ang) * spd;
        p.vy = (kind === 'CONFETTI' ? 4.5 : 2.2) + Math.random() * 3.8;
        p.vz = Math.sin(ang) * spd;
        p.maxLife = kind === 'CONFETTI' ? 1.35 : kind === 'SMOKE' ? 0.75 : 0.48;
        p.life = p.maxLife;
        p.mesh.material.color.setHex(colorHex);
        p.mesh.material.emissive.setHex(kind === 'SMOKE' ? 0x333848 : colorHex);
        p.mesh.material.emissiveIntensity = kind === 'SMOKE' ? 0.25 : 1.35;
        p.mesh.visible = true;
        spawned++;
      }
    }

    function triggerCameraImpulse(dollyZ, shake) {
      cameraRig.impulseZ = clamp(cameraRig.impulseZ + dollyZ, -2.4, 1.8);
      cameraRig.shakeAmp = Math.max(cameraRig.shakeAmp, shake || 0);
    }

    /**
     * 毎フレームの3Dシーン同期・動的透視投影カメラ更新
     */
    function syncWithState(state, dt, elapsedSec) {
      // 水面の波紋スクロール
      textures.waterRipple.map.offset.x = elapsedSec * 0.03;
      textures.waterRipple.map.offset.y = elapsedSec * 0.02;
      textures.waterRipple.bumpMap.offset.x = -elapsedSec * 0.025;

      // 1. プレイヤーパドルと3段階チャージ光・パリイ波紋の更新
      const pState = state.paddle;
      playerPaddle.root.visible = !pState.substitutionLogVisible;
      playerPaddle.root.position.set(pState.x, 0.02, pState.z);
      playerPaddle.root.rotation.z = clamp(-pState.vx * 0.015, -0.18, 0.18);
      playerPaddle.root.rotation.x = clamp(pState.vz * 0.012, -0.15, 0.15);

      const cStage = pState.chargeStage;
      if (cStage === 0) {
        playerPaddle.coreGem.material.emissive.setHex(0x2898cc);
        playerPaddle.coreGem.material.emissiveIntensity = 0.7;
        playerPaddle.chargeRingInner.visible = false;
        playerPaddle.chargeRingOuter.visible = false;
        playerPaddle.paddleLight.intensity = 0.35;
      } else if (cStage === 1) {
        // 第1チャージ段階：小発光
        playerPaddle.coreGem.material.emissive.setHex(0x52e8ff);
        playerPaddle.coreGem.material.emissiveIntensity = 1.45;
        playerPaddle.chargeRingInner.visible = false;
        playerPaddle.chargeRingOuter.visible = false;
        playerPaddle.paddleLight.color.setHex(0x52e8ff);
        playerPaddle.paddleLight.intensity = 0.95;
      } else if (cStage === 2) {
        // 第2チャージ段階：光の輪
        playerPaddle.coreGem.material.emissive.setHex(0xff9228);
        playerPaddle.coreGem.material.emissiveIntensity = 1.8;
        playerPaddle.chargeRingInner.visible = true;
        playerPaddle.chargeRingInner.rotation.z = elapsedSec * 4.5;
        playerPaddle.chargeRingOuter.visible = false;
        playerPaddle.paddleLight.color.setHex(0xff9228);
        playerPaddle.paddleLight.intensity = 1.55;
      } else {
        // 第3チャージ段階：満タンの黄金オーラ
        playerPaddle.coreGem.material.emissive.setHex(0xffdf4d);
        playerPaddle.coreGem.material.emissiveIntensity = 2.2;
        playerPaddle.chargeRingInner.visible = true;
        playerPaddle.chargeRingOuter.visible = true;
        playerPaddle.chargeRingInner.rotation.z = elapsedSec * 6.2;
        playerPaddle.chargeRingOuter.rotation.z = -elapsedSec * 4.8;
        const pulse = 1.0 + Math.sin(elapsedSec * 16) * 0.07;
        playerPaddle.chargeRingOuter.scale.set(pulse, pulse, 1);
        playerPaddle.paddleLight.color.setHex(0xffd23f);
        playerPaddle.paddleLight.intensity = 2.25;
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

      // 空振り不成立時の手前変わり身丸太＆次ラリー召喚陣リング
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

      // 2. エネルギー玉（3段階の姿・光輪・彗星トレイル）の更新
      const oState = state.orb;
      energyOrb.root.visible = oState.active;
      energyOrb.aoMesh.visible = oState.active;
      if (oState.active) {
        const oy = oState.radius + 0.06 + Math.sin(elapsedSec * 12) * 0.03;
        energyOrb.root.position.set(oState.x, oy, oState.z);
        energyOrb.sphereMesh.scale.setScalar(oState.radius);
        energyOrb.sphereMesh.rotation.y += dt * 5.5;
        energyOrb.sphereMesh.rotation.x += dt * 3.2;

        energyOrb.aoMesh.position.set(oState.x, 0.013, oState.z);
        energyOrb.aoMesh.scale.set(oState.radius * 3.1, 1, oState.radius * 3.1);

        if (oState.visualTier === 1) {
          mats.mat_20_energyOrbCore.emissive.setHex(0x3ad6ff);
          mats.mat_20_energyOrbCore.emissiveIntensity = 1.35;
          energyOrb.orbLight.color.setHex(0x3ad6ff);
          energyOrb.orbLight.intensity = 1.5;
          energyOrb.haloA.visible = false;
          energyOrb.haloB.visible = false;
        } else if (oState.visualTier === 2) {
          mats.mat_20_energyOrbCore.emissive.setHex(0xff6b1f);
          mats.mat_20_energyOrbCore.emissiveIntensity = 1.75;
          energyOrb.orbLight.color.setHex(0xff7728);
          energyOrb.orbLight.intensity = 2.3;
          energyOrb.haloA.visible = false;
          energyOrb.haloB.visible = false;
        } else {
          mats.mat_20_energyOrbCore.emissive.setHex(0xffe048);
          mats.mat_20_energyOrbCore.emissiveIntensity = 2.15;
          energyOrb.orbLight.color.setHex(0xffdf52);
          energyOrb.orbLight.intensity = 3.1;
          energyOrb.haloA.visible = true;
          energyOrb.haloB.visible = true;
          energyOrb.haloA.scale.setScalar(oState.radius);
          energyOrb.haloB.scale.setScalar(oState.radius);
          energyOrb.haloA.rotation.x += dt * 9.0;
          energyOrb.haloA.rotation.y += dt * 7.0;
          energyOrb.haloB.rotation.y -= dt * 10.5;
          energyOrb.haloB.rotation.z += dt * 8.0;
        }

        // トレイル履歴更新（Tier 2 以上で尾を引く）
        energyOrb.trailHistory.unshift({ x: oState.x, y: oy, z: oState.z });
        if (energyOrb.trailHistory.length > 13) energyOrb.trailHistory.pop();

        for (let i = 0; i < energyOrb.trailMeshes.length; i++) {
          const tm = energyOrb.trailMeshes[i];
          const hist = energyOrb.trailHistory[i + 1];
          if (oState.visualTier >= 2 && hist) {
            tm.mesh.visible = true;
            const fade = 1 - (i + 1) / (energyOrb.trailMeshes.length + 1);
            tm.mesh.position.set(hist.x, hist.y, hist.z);
            tm.mesh.scale.setScalar(oState.radius * fade * 1.9);
            tm.mesh.material.opacity = fade * (oState.visualTier >= 3 ? 0.65 : 0.48);
            tm.mesh.material.emissive.setHex(oState.visualTier >= 3 ? 0xffdf48 : 0xff6b22);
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

      // 3. 相手コミカル忍者＆変わり身丸太＆目回し星の更新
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

      // 状態に応じたコミカルな全身ポーズ変化
      const runCycle = Math.sin(elapsedSec * 14) * clamp(Math.abs(opp.vx) / 5.0, 0.12, 1.0);
      if (opp.state === 'PUSHED_KO' || opp.state === 'DIZZY_DIVE') {
        opponentNinja.bodyPivot.rotation.x = -1.18;
        opponentNinja.bodyPivot.position.y = 0.35;
        opponentNinja.bodyPivot.rotation.z = opp.state === 'DIZZY_DIVE' ? 0.42 : 0;
        opponentNinja.leftFoot.rotation.x = Math.sin(elapsedSec * 18) * 0.6;
        opponentNinja.rightFoot.rotation.x = -Math.sin(elapsedSec * 18) * 0.6;
        opponentNinja.leftEye.scale.set(1.35, 1.35, 1);
        opponentNinja.rightEye.scale.set(1.35, 1.35, 1);
      } else {
        const tremble = opp.state === 'CHARGING' ? Math.sin(elapsedSec * 46) * 0.06 : 0;
        opponentNinja.bodyPivot.position.set(tremble, Math.abs(runCycle) * 0.09, 0);
        opponentNinja.bodyPivot.rotation.x = opp.state === 'PUSHED_BACK' ? -0.34 : 0.10;
        opponentNinja.bodyPivot.rotation.z = clamp(-opp.vx * 0.045, -0.24, 0.24);
        opponentNinja.leftFoot.position.z = 0.08 + runCycle * 0.20;
        opponentNinja.rightFoot.position.z = 0.08 - runCycle * 0.20;
        opponentNinja.leftArm.rotation.x = -runCycle * 0.35;
        opponentNinja.rightArm.rotation.x = runCycle * 0.35;
        opponentNinja.leftEye.scale.set(1, opp.state === 'PARRY_STANCE' ? 0.72 : 1, 1);
        opponentNinja.rightEye.scale.set(1, opp.state === 'PARRY_STANCE' ? 0.72 : 1, 1);
      }

      opponentNinja.ribbonL.rotation.y = Math.sin(elapsedSec * 7.5) * 0.18;
      opponentNinja.ribbonR.rotation.y = -Math.cos(elapsedSec * 7.2) * 0.18;

      if (opp.parryReady || opp.state === 'PARRY_RETURN') {
        opponentNinja.oppParryRing.visible = true;
        const pScale = 0.92 + Math.sin(elapsedSec * 12) * 0.08;
        opponentNinja.oppParryRing.scale.set(pScale, pScale, 1);
        opponentNinja.oppParryRing.material.opacity = 0.62;
        opponentNinja.oppParryRing.material.emissive.setHex(0xb458ff);
      } else {
        opponentNinja.oppParryRing.visible = false;
      }

      // 4. 蓄積①：6本ののぼり旗の掲揚アニメーション・風なびき頂点変形・巡目メダリオン点灯
      const rackFlags = state.accumulationFlags.rackFlags;
      for (let i = 0; i < bannerGallery.slots.length; i++) {
        const slot = bannerGallery.slots[i];
        const flagData = rackFlags[i];
        if (flagData) {
          slot.flagRig.visible = true;
          slot.riseProgress = Math.min(1, slot.riseProgress + dt * 3.4);
          // 弾むようなイージングで立ち上がる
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

          // 布頂点を風でリアルタイムに波打たせる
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
        bannerGallery.cycleMedallions[m].material =
          m < cycles ? mats.mat_15_metalGold : mats.mat_13_metalBronze;
      }

      // 5. 蓄積②：8基の石灯籠点灯＆床3重紋様リングの発光
      const litCount = state.accumulationLight.litLanternCount;
      for (let i = 0; i < lanterns.length; i++) {
        const lan = lanterns[i];
        const isLit = i < litCount;
        lan.chamber.material = isLit ? mats.mat_17_washiLit : mats.mat_16_washiUnlit;
        lan.flame.visible = isLit;
        if (isLit) {
          const flicker = 0.92 + Math.sin(elapsedSec * 13 + i * 1.7) * 0.14;
          lan.flame.scale.set(0.8 * flicker, 1.45 * flicker, 0.8 * flicker);
          lan.light.intensity = 1.05 * flicker;
        } else {
          lan.light.intensity = 0.0;
        }
      }

      const crestStage = state.accumulationLight.floorCrestStage;
      for (let c = 0; c < floorCrestRings.length; c++) {
        const active = c < crestStage;
        const rMat = floorCrestRings[c].material;
        rMat.opacity = lerp(rMat.opacity, active ? 0.78 : 0.10, dt * 6);
        rMat.emissiveIntensity = lerp(rMat.emissiveIntensity, active ? 1.45 : 0.2, dt * 6);
      }

      // 6. パーティクル更新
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
        } else {
          p.vy -= (p.kind === 'CONFETTI' ? 5.2 : 9.8) * dt;
        }
        if (p.y < 0.05) {
          p.y = 0.05;
          p.vy = Math.abs(p.vy) * 0.35;
        }
        const ratio = p.life / p.maxLife;
        p.mesh.position.set(p.x, p.y, p.z);
        const sc = p.kind === 'SMOKE' ? (1.8 - ratio) * 1.6 : ratio * 1.15;
        p.mesh.scale.setScalar(Math.max(0.05, sc));
        p.mesh.material.opacity = ratio * 0.92;
      }

      // 7. 動的透視投影カメラ更新（ドラッグ位置・チャージ量・玉の奥行きで実3D遠近が変化する）
      cameraRig.impulseZ = lerp(cameraRig.impulseZ, 0, Math.min(1, dt * 4.5));
      cameraRig.shakeAmp = Math.max(0, cameraRig.shakeAmp - dt * 1.4);

      const chargeZoom = pState.chargeEnergy * 1.65;
      const dragForwardOffset = (pState.z - 6.0) * 0.42;
      const targetCamX = pState.x * 0.46 + (oState.active ? oState.x * 0.12 : 0);
      const targetCamY = 9.35 - chargeZoom * 0.72 + dragForwardOffset * 0.22;
      const targetCamZ = 14.55 - chargeZoom * 1.05 + dragForwardOffset * 0.55 + cameraRig.impulseZ;

      cameraRig.x = lerp(cameraRig.x, targetCamX, Math.min(1, dt * 6.5));
      cameraRig.y = lerp(cameraRig.y, targetCamY, Math.min(1, dt * 5.5));
      cameraRig.z = lerp(cameraRig.z, targetCamZ, Math.min(1, dt * 5.5));

      const targetLookX = pState.x * 0.18 + (oState.active ? oState.x * 0.22 : 0);
      const targetLookZ = oState.active ? clamp(oState.z * 0.18 - 1.4, -3.2, 0.4) : -1.8;
      cameraRig.lookX = lerp(cameraRig.lookX, targetLookX, Math.min(1, dt * 7.0));
      cameraRig.lookZ = lerp(cameraRig.lookZ, targetLookZ, Math.min(1, dt * 5.5));

      const targetFov = 47 + pState.chargeEnergy * 3.6 + (oState.visualTier >= 3 ? 1.8 : 0);
      if (Math.abs(targetFov - cameraRig.fov) > 0.02) {
        cameraRig.fov = lerp(cameraRig.fov, targetFov, Math.min(1, dt * 6.0));
        camera.fov = cameraRig.fov;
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
      // 縦長画面（スマホ縦持ち等）では引き距離と視野角を補正しアリーナ全域が快適に収まるようにする
      const portraitBoost = camera.aspect < 1.0 ? (1.0 - camera.aspect) * 14 : 0;
      camera.fov = cameraRig.fov + portraitBoost;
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
【3D品質仕様5 完了条件：全マテリアルと使用マップ（map／bumpMap／roughnessMap／metalnessMap等）対応表】
プロジェクト内の全29マテリアル（対応表に無い主要マテリアルは存在しない）：

No | マテリアル名                 | 対象メッシュ・部位                         | 使用プロシージャルテクスチャ（解像度） | 使用マップ種別
---+------------------------------+--------------------------------------------+----------------------------------------+------------------------------------------
01 | mat_01_hinokiFloor           | 道場アリーナ檜板張り床（主役地面）         | hinokiFloor (1024×1024)                | map, bumpMap, roughnessMap
02 | mat_02_courtyardGround       | 外庭の杉苔・砂紋玉砂利地面（外周地面）     | courtyardGround (1024×1024)            | map, bumpMap, roughnessMap
03 | mat_03_darkTimber            | 面取り木枠レール・鳥居柱・丸太樹皮・盾本体 | darkTimber (512×512)                   | map, bumpMap, roughnessMap
04 | mat_04_stoneMasonry          | 道場城郭石垣基礎・石灯籠台座・堀川石(Inst) | stoneMasonry (512×512)                 | map, bumpMap, roughnessMap
05 | mat_05_waterMoat             | 道場周囲の堀池・水盤水面                   | waterRipple (512×512)                  | map, bumpMap, roughnessMap
06 | mat_06_clothOpponentIndigo   | 相手コミカル忍者の藍染め装束・頭巾・袖足   | clothIndigo (512×512)                  | map, bumpMap, roughnessMap
07 | mat_07_clothPlayerTeal       | 自陣パドルを握る手前忍者の青緑袖グリップ   | clothPlayerTeal (512×512)              | map, bumpMap, roughnessMap
08 | mat_08_clothCrimsonAccent    | 忍者鉢巻・腰帯・なびくリボン・旗房飾り     | clothCrimson (512×512)                 | map, bumpMap, roughnessMap
09 | mat_09_clothNinjaSkin        | 忍者の目出し顔肌・変わり身丸太の木口断面   | clothSkin (512×512)                    | map, bumpMap, roughnessMap
10 | mat_10_bannerNormal          | 通常ゴールのぼり旗（藍色渦巻き紋）         | bannerNormal (512×512)                 | map, bumpMap, roughnessMap
11 | mat_11_bannerCharge          | チャージ押し込みゴールのぼり旗（朱色大渦） | bannerCharge (512×512)                 | map, bumpMap, roughnessMap, emissiveMap
12 | mat_12_bannerParry           | ジャストパリイゴールのぼり旗（金襴手裏剣） | bannerParry (512×512)                  | map, bumpMap, roughnessMap, emissiveMap
13 | mat_13_metalBronze           | パドル外周縁金具・旗ソケット・鋲(Inst)     | metalBronze (512×512)                  | map, bumpMap, roughnessMap, metalnessMap
14 | mat_14_metalDarkIron         | 灯籠笠屋根・鳥居反り笠木                   | metalDarkIron (512×512)                | map, bumpMap, roughnessMap, metalnessMap
15 | mat_15_metalGold             | 竿頭宝珠/手裏剣・巡目メダリオン・目回し星  | metalGold (512×512)                    | map, bumpMap, roughnessMap, metalnessMap, emissiveMap
16 | mat_16_washiUnlit            | 未点灯時の提灯蛇腹和紙火袋                 | washiPaper (512×512)                   | map, bumpMap, roughnessMap, emissiveMap
17 | mat_17_washiLit              | 点灯蓄積時の提灯蛇腹和紙火袋               | washiPaper (512×512)                   | map, bumpMap, roughnessMap, emissiveMap
18 | mat_18_bambooStalk           | 外庭竹林の青竹幹72本 (InstancedMesh)       | bamboo (512×512)                       | map, bumpMap, roughnessMap
19 | mat_19_bambooFoliage         | 竹林葉房180個(Inst)・変わり身丸太の若葉    | courtyardGround (1024×1024)            | map, bumpMap, roughnessMap
20 | mat_20_energyOrbCore         | エネルギー玉本体（高分割球）・パドル宝玉   | energyOrb (512×512)                    | map, bumpMap, roughnessMap, emissiveMap
21 | mat_21_energyAuraRing        | チャージ光輪・特大球光輪・床紋様・提灯炎   | energyOrb (512×512)                    | map, roughnessMap, emissiveMap
22 | mat_22_parryShockwave        | 自陣＆相手忍者のパリイ受け流し波紋リング   | energyOrb (512×512)                    | map, emissiveMap
23 | mat_23_serveSummonRing       | 決着・不成立時の次ラリー召喚陣二重リング   | energyOrb (512×512)                    | map, emissiveMap
24 | mat_24_skyGradientDome       | 宵〜茜グラデーション天球ドーム             | skyDomeGradient (512×512)              | map
25 | mat_25_distantMountain       | 遠景連山シルエットリング（フォグ奥行き用） | stoneMasonry (512×512)                 | map, bumpMap, roughnessMap
26 | mat_26_contactAO             | 全接地物の接触影（個別＋Instanced 160枚）  | contactAO (512×512)                    | map (RGBA放射オクルージョン)
27 | mat_27_eyeWhite              | 相手忍者のコミカル白目ドーム               | washiPaper (512×512)                   | map, roughnessMap
28 | mat_28_eyePupil              | 相手忍者の黒目瞳ドーム                     | metalDarkIron (512×512)                | map, roughnessMap
29 | mat_29_particleSpark         | 打撃火花・変わり身煙玉・祝祭紙吹雪粒子     | energyOrb (512×512)                    | map, emissiveMap
====================================================================================================
*/
