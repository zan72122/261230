/*
 * js/village.js
 * 眼下の箱庭3D村ジオラマモジュール
 * - 畑・家並み・川・港・風車丘・果樹園・水車・結婚式広場・お祭り広場・牧場をすべて実在3Dメッシュで構築
 * - 木・石・野花・作物は InstancedMesh で高密度配置、全接地物に接触影（Contact AO）を付与
 * - 12区画（単発2＋対立5組10区画）それぞれに「きせき成立構造」と「コミカル落胆構造」を実装
 * - 畑・水車への雨の奇跡 → 川の水位上昇 → 港の船の浮上と魚跳ね、という水系状態伝播も駆動
 */
(function (global) {
  'use strict';

  function createVillageWorld(scene, texLib, materialRegistry) {
    var root = new THREE.Group();
    root.name = 'VillageDiorama';
    // 窓口からの斜め見下ろし視線の正面中央に配置
    root.position.set(0, -5.6, -21.5);
    scene.add(root);

    // -------------------------------------------------------------------------
    // マテリアル定義（すべてプロシージャルマップ＋凹凸／粗さマップ付き、単色ベタ禁止）
    // -------------------------------------------------------------------------
    function regMat(name, mat, mapsDesc) {
      mat.name = name;
      if (materialRegistry) {
        materialRegistry.push({ name: name, maps: mapsDesc });
      }
      return mat;
    }

    var terrainMat = regMat('terrainGrassSoilMat', new THREE.MeshStandardMaterial({
      map: texLib.terrainGrassSoil.map,
      bumpMap: texLib.terrainGrassSoil.bumpMap,
      bumpScale: 0.14,
      roughnessMap: texLib.terrainGrassSoil.roughnessMap,
      roughness: 0.88,
      metalness: 0.0
    }), 'map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024)');

    var stoneMat = regMat('villageStoneBrickMat', new THREE.MeshStandardMaterial({
      map: texLib.stoneBrick.map,
      bumpMap: texLib.stoneBrick.bumpMap,
      bumpScale: 0.10,
      roughnessMap: texLib.stoneBrick.roughnessMap,
      roughness: 0.84,
      metalness: 0.02
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var terracottaMat = regMat('villageTerracottaMat', new THREE.MeshStandardMaterial({
      map: texLib.terracottaTile.map,
      bumpMap: texLib.terracottaTile.bumpMap,
      bumpScale: 0.11,
      roughnessMap: texLib.terracottaTile.roughnessMap,
      roughness: 0.62,
      metalness: 0.04
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var cedarMat = regMat('villageCedarWoodMat', new THREE.MeshStandardMaterial({
      map: texLib.cedarWood.map,
      bumpMap: texLib.cedarWood.bumpMap,
      bumpScale: 0.08,
      roughnessMap: texLib.cedarWood.roughnessMap,
      roughness: 0.72,
      metalness: 0.03
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var oakPropMat = regMat('villageOakPropMat', new THREE.MeshStandardMaterial({
      map: texLib.honeyOakWood.map,
      bumpMap: texLib.honeyOakWood.bumpMap,
      bumpScale: 0.07,
      roughnessMap: texLib.honeyOakWood.roughnessMap,
      roughness: 0.64,
      metalness: 0.04
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var fabricMat = regMat('villageFabricMat', new THREE.MeshStandardMaterial({
      map: texLib.villageCloth.map,
      bumpMap: texLib.villageCloth.bumpMap,
      bumpScale: 0.06,
      roughnessMap: texLib.villageCloth.roughnessMap,
      roughness: 0.86,
      metalness: 0.0,
      side: THREE.DoubleSide
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var festiveRedFabricMat = regMat('villageFestiveClothMat', new THREE.MeshStandardMaterial({
      map: texLib.miraclePadCloth.map,
      bumpMap: texLib.miraclePadCloth.bumpMap,
      bumpScale: 0.06,
      roughnessMap: texLib.miraclePadCloth.roughnessMap,
      roughness: 0.82,
      metalness: 0.0,
      side: THREE.DoubleSide
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var blueUmbrellaClothMat = regMat('villageBlueClothMat', new THREE.MeshStandardMaterial({
      map: texLib.sorryPadCloth.map,
      bumpMap: texLib.sorryPadCloth.bumpMap,
      bumpScale: 0.06,
      roughnessMap: texLib.sorryPadCloth.roughnessMap,
      roughness: 0.82,
      metalness: 0.0,
      side: THREE.DoubleSide
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var waterMat = regMat('villageWaterMat', new THREE.MeshStandardMaterial({
      map: texLib.waterRipple.map,
      bumpMap: texLib.waterRipple.bumpMap,
      bumpScale: 0.09,
      roughnessMap: texLib.waterRipple.roughnessMap,
      roughness: 0.16,
      metalness: 0.18,
      transparent: true,
      opacity: 0.92
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var foliageMat = regMat('treeFoliageInstMat', new THREE.MeshStandardMaterial({
      map: texLib.foliageCanopy.map,
      bumpMap: texLib.foliageCanopy.bumpMap,
      bumpScale: 0.10,
      roughnessMap: texLib.foliageCanopy.roughnessMap,
      roughness: 0.82,
      metalness: 0.0
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var farmlandDryMat = regMat('farmlandSoilMat', new THREE.MeshStandardMaterial({
      map: texLib.farmlandDry.map,
      bumpMap: texLib.farmlandDry.bumpMap,
      bumpScale: 0.12,
      roughnessMap: texLib.farmlandDry.roughnessMap,
      roughness: 0.92,
      metalness: 0.0
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var farmlandWetMat = regMat('farmlandWetSoilMat', new THREE.MeshStandardMaterial({
      map: texLib.farmlandWet.map,
      bumpMap: texLib.farmlandWet.bumpMap,
      bumpScale: 0.12,
      roughnessMap: texLib.farmlandWet.roughnessMap,
      roughness: 0.50,
      metalness: 0.08
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var brassAccentMat = regMat('villageBrassMat', new THREE.MeshStandardMaterial({
      map: texLib.brushedBrass.map,
      bumpMap: texLib.brushedBrass.bumpMap,
      bumpScale: 0.05,
      roughnessMap: texLib.brushedBrass.roughnessMap,
      roughness: 0.30,
      metalness: 0.78
    }), 'map (512x512), bumpMap (512x512), roughnessMap (512x512)');

    var aoShadowMat = new THREE.MeshBasicMaterial({
      map: texLib.contactShadow,
      transparent: true,
      opacity: 0.62,
      depthWrite: false
    });
    var aoPlaneGeo = new THREE.PlaneGeometry(1, 1);
    aoPlaneGeo.rotateX(-Math.PI / 2);

    function getTerrainHeight(x, z) {
      // 中央に蛇行する川溝、右奥に風車の丘、手前右に港の入り江、外周になだらかな緑の丘陵
      var riverCenterX = Math.sin(z * 0.22) * 2.1;
      var distRiver = Math.abs(x - riverCenterX);
      var riverCarve = distRiver < 2.2 ? -Math.cos((distRiver / 2.2) * Math.PI * 0.5) * 0.58 : 0;

      // 右手前の入り江 (x > 3.2, z > 3.2)
      var dxBay = x - 6.8;
      var dzBay = z - 5.2;
      var dBay = Math.sqrt(dxBay * dxBay + dzBay * dzBay);
      var bayCarve = dBay < 4.8 ? -Math.cos((dBay / 4.8) * Math.PI * 0.5) * 0.72 : 0;

      // 右奥の風車丘 (x ~ 7.5, z ~ -5.5)
      var dxHill = x - 7.5;
      var dzHill = z + 5.2;
      var dHill = Math.sqrt(dxHill * dxHill + dzHill * dzHill);
      var windmillHill = dHill < 5.2 ? Math.cos((dHill / 5.2) * Math.PI * 0.5) * 1.65 : 0;

      // 外周の谷壁丘陵（遠景奥行き）
      var rad = Math.sqrt((x * 0.78) * (x * 0.78) + (z * 0.92) * (z * 0.92));
      var rimRise = rad > 11.5 ? Math.pow((rad - 11.5) * 0.28, 1.45) : 0;

      return riverCarve + bayCarve + windmillHill + rimRise;
    }

    function addContactAO(parent, x, y, z, sx, sz, opacity) {
      var m = aoShadowMat;
      if (opacity !== undefined && opacity !== 0.62) {
        m = aoShadowMat.clone();
        m.opacity = opacity;
      }
      var ao = new THREE.Mesh(aoPlaneGeo, m);
      ao.position.set(x, y + 0.025, z);
      ao.scale.set(sx, 1, sz);
      parent.add(ao);
      return ao;
    }

    // -------------------------------------------------------------------------
    // 1. 実在地形メッシュ (1024x1024 テクスチャ適用、96x96 高分割)
    // -------------------------------------------------------------------------
    var terrainGeo = new THREE.PlaneGeometry(46, 36, 96, 80);
    terrainGeo.rotateX(-Math.PI / 2);
    var tPos = terrainGeo.attributes.position;
    for (var i = 0; i < tPos.count; i++) {
      var vx = tPos.getX(i);
      var vz = tPos.getZ(i);
      tPos.setY(i, getTerrainHeight(vx, vz));
    }
    terrainGeo.computeVertexNormals();
    var terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    root.add(terrainMesh);

    // -------------------------------------------------------------------------
    // 2. 実在の川メッシュと港の入り江水面メッシュ（水位伝播に対応）
    // -------------------------------------------------------------------------
    var waterGroup = new THREE.Group();
    var riverGeo = new THREE.PlaneGeometry(5.2, 26, 24, 64);
    riverGeo.rotateX(-Math.PI / 2);
    var rPos = riverGeo.attributes.position;
    for (var ri = 0; ri < rPos.count; ri++) {
      var rx = rPos.getX(ri);
      var rz = rPos.getZ(ri);
      rPos.setX(ri, rx + Math.sin(rz * 0.22) * 2.1);
    }
    riverGeo.computeVertexNormals();
    var riverMesh = new THREE.Mesh(riverGeo, waterMat);
    riverMesh.position.y = -0.24;
    riverMesh.receiveShadow = true;
    waterGroup.add(riverMesh);

    var bayGeo = new THREE.CircleGeometry(4.55, 40);
    bayGeo.rotateX(-Math.PI / 2);
    var bayMesh = new THREE.Mesh(bayGeo, waterMat);
    bayMesh.position.set(6.6, -0.23, 5.1);
    bayMesh.receiveShadow = true;
    waterGroup.add(bayMesh);
    root.add(waterGroup);

    // -------------------------------------------------------------------------
    // 3. 面取り家並み（Cottage Row）と石の太鼓橋
    // -------------------------------------------------------------------------
    function buildBeveledHouse(w, h, d, roofOverhang) {
      var g = new THREE.Group();
      // 面取り壁体 (ExtrudeGeometry with bevel)
      var wallShape = new THREE.Shape();
      wallShape.moveTo(-w / 2, 0);
      wallShape.lineTo(w / 2, 0);
      wallShape.lineTo(w / 2, h);
      wallShape.lineTo(0, h + h * 0.48);
      wallShape.lineTo(-w / 2, h);
      wallShape.closePath();

      var wallGeo = new THREE.ExtrudeGeometry(wallShape, {
        depth: d,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.06,
        bevelSegments: 3
      });
      wallGeo.translate(0, 0, -d / 2);
      var wallMesh = new THREE.Mesh(wallGeo, stoneMat);
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      g.add(wallMesh);

      // 瓦屋根（左右2枚の厚み付き面取り板）
      var slopeLen = Math.sqrt((w * 0.58) * (w * 0.58) + (h * 0.52) * (h * 0.52));
      var roofAngle = Math.atan2(h * 0.48, w * 0.5);
      var roofPanelShape = new THREE.Shape();
      roofPanelShape.moveTo(-slopeLen / 2, -0.06);
      roofPanelShape.lineTo(slopeLen / 2, -0.06);
      roofPanelShape.lineTo(slopeLen / 2, 0.06);
      roofPanelShape.lineTo(-slopeLen / 2, 0.06);
      roofPanelShape.closePath();
      var roofGeo = new THREE.ExtrudeGeometry(roofPanelShape, {
        depth: d + (roofOverhang || 0.28),
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2
      });
      roofGeo.translate(0, 0, -(d + (roofOverhang || 0.28)) / 2);

      var leftRoof = new THREE.Mesh(roofGeo, terracottaMat);
      leftRoof.position.set(-w * 0.27, h + h * 0.23, 0);
      leftRoof.rotation.z = roofAngle;
      leftRoof.castShadow = true;
      g.add(leftRoof);

      var rightRoof = new THREE.Mesh(roofGeo, terracottaMat);
      rightRoof.position.set(w * 0.27, h + h * 0.23, 0);
      rightRoof.rotation.z = -roofAngle;
      rightRoof.castShadow = true;
      g.add(rightRoof);

      // 丸太扉と煙突
      var doorGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.52, 18);
      var door = new THREE.Mesh(doorGeo, cedarMat);
      door.position.set(0, 0.26, d * 0.5 + 0.03);
      door.scale.set(1, 1, 0.35);
      g.add(door);

      var chimGeo = new THREE.CylinderGeometry(0.13, 0.16, 0.55, 16);
      var chim = new THREE.Mesh(chimGeo, stoneMat);
      chim.position.set(w * 0.25, h + h * 0.35, -d * 0.2);
      chim.castShadow = true;
      g.add(chim);

      return g;
    }

    var cottagesData = [
      { x: -3.6, z: -1.8, rot: 0.22, s: 1.0 },
      { x: -5.4, z: -0.6, rot: 0.45, s: 0.92 },
      { x: -2.8, z: -4.2, rot: 0.08, s: 1.06 },
      { x: 3.5,  z: -1.4, rot: -0.28, s: 0.98 },
      { x: 4.8,  z: 0.6,  rot: -0.45, s: 0.90 }
    ];
    var cottages = [];
    cottagesData.forEach(function (cd) {
      var hMesh = buildBeveledHouse(1.45 * cd.s, 1.05 * cd.s, 1.25 * cd.s, 0.26);
      var ty = getTerrainHeight(cd.x, cd.z);
      hMesh.position.set(cd.x, ty - 0.03, cd.z);
      hMesh.rotation.y = cd.rot;
      root.add(hMesh);
      addContactAO(root, cd.x, ty, cd.z, 2.2 * cd.s, 1.95 * cd.s, 0.65);
      cottages.push(hMesh);
    });

    // 川を跨ぐ石の太鼓橋 (z = 1.2)
    var bridgeCenterX = Math.sin(1.2 * 0.22) * 2.1;
    var bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(bridgeCenterX, 0.0, 1.2);
    var archCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-2.1, -0.05, 0),
      new THREE.Vector3(-1.0, 0.55, 0),
      new THREE.Vector3(0.0, 0.78, 0),
      new THREE.Vector3(1.0, 0.55, 0),
      new THREE.Vector3(2.1, -0.05, 0)
    ]);
    var bridgeTube = new THREE.TubeGeometry(archCurve, 28, 0.48, 14, false);
    var bridgeMesh = new THREE.Mesh(bridgeTube, stoneMat);
    bridgeMesh.scale.set(1, 0.52, 1.65);
    bridgeMesh.castShadow = true;
    bridgeMesh.receiveShadow = true;
    bridgeGroup.add(bridgeMesh);
    root.add(bridgeGroup);
    addContactAO(root, bridgeCenterX - 1.9, getTerrainHeight(bridgeCenterX - 1.9, 1.2), 1.2, 1.4, 1.6, 0.55);
    addContactAO(root, bridgeCenterX + 1.9, getTerrainHeight(bridgeCenterX + 1.9, 1.2), 1.2, 1.4, 1.6, 0.55);

    // -------------------------------------------------------------------------
    // 4. InstancedMesh による高密度配置（森の木々72本・川岸の丸石96個・野花128株）
    // -------------------------------------------------------------------------
    var dummy = new THREE.Object3D();

    // 4A. 森の木々 (幹 + 葉冠 InstancedMesh × 72)
    var treeCount = 72;
    var trunkGeo = new THREE.CylinderGeometry(0.11, 0.17, 0.85, 12);
    var crownGeo = new THREE.SphereGeometry(0.62, 18, 14);
    var trunkInst = new THREE.InstancedMesh(trunkGeo, cedarMat, treeCount);
    var crownInst = new THREE.InstancedMesh(crownGeo, foliageMat, treeCount);
    trunkInst.castShadow = true;
    crownInst.castShadow = true;
    crownInst.receiveShadow = true;

    for (var ti = 0; ti < treeCount; ti++) {
      var ang = (ti / treeCount) * Math.PI * 2 + (ti % 3) * 0.08;
      var ring = 10.6 + (ti % 5) * 1.65;
      var tx = Math.cos(ang) * ring * 1.15;
      var tz = Math.sin(ang) * ring * 0.88 - 1.2;
      // 手前中央の覗き窓正面視界は開ける
      if (tz > 7.2 && Math.abs(tx) < 7.0) {
        tz = -10.5 - (ti % 4) * 1.2;
      }
      var ty = getTerrainHeight(tx, tz);
      var sc = 0.82 + (ti % 4) * 0.18;

      dummy.position.set(tx, ty + 0.38 * sc, tz);
      dummy.rotation.set(0, ti * 0.7, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(ti, dummy.matrix);

      dummy.position.set(tx, ty + 1.02 * sc, tz);
      dummy.scale.set(sc * 1.05, sc * 1.22, sc * 1.05);
      dummy.updateMatrix();
      crownInst.setMatrixAt(ti, dummy.matrix);

      addContactAO(root, tx, ty, tz, 1.35 * sc, 1.35 * sc, 0.45);
    }
    root.add(trunkInst);
    root.add(crownInst);

    // 4B. 川岸と小道の丸石 (InstancedMesh × 96、滑らかな分割球でアルミ箔ファセット防止)
    var stoneCount = 96;
    var pebbleGeo = new THREE.SphereGeometry(0.18, 14, 10);
    var stoneInst = new THREE.InstancedMesh(pebbleGeo, stoneMat, stoneCount);
    stoneInst.castShadow = true;
    stoneInst.receiveShadow = true;
    for (var si = 0; si < stoneCount; si++) {
      var sz = -10.5 + (si / stoneCount) * 21.0;
      var side = si % 2 === 0 ? -1 : 1;
      var sx = Math.sin(sz * 0.22) * 2.1 + side * (2.05 + (si % 3) * 0.22);
      var sy = getTerrainHeight(sx, sz);
      dummy.position.set(sx, sy + 0.05, sz);
      dummy.rotation.set(0, si * 1.1, 0);
      dummy.scale.set(1.1 + (si % 3) * 0.25, 0.55, 0.9 + (si % 2) * 0.3);
      dummy.updateMatrix();
      stoneInst.setMatrixAt(si, dummy.matrix);
    }
    root.add(stoneInst);

    // 4C. 草原の野花・草株 (InstancedMesh × 120)
    var tuftCount = 120;
    var tuftGeo = new THREE.SphereGeometry(0.13, 10, 8);
    var tuftInst = new THREE.InstancedMesh(tuftGeo, foliageMat, tuftCount);
    for (var fi = 0; fi < tuftCount; fi++) {
      var fa = fi * 2.39996;
      var fr = 3.2 + Math.sqrt(fi / tuftCount) * 9.2;
      var fx = Math.cos(fa) * fr * 1.15;
      var fz = Math.sin(fa) * fr * 0.85;
      if (Math.abs(fx - Math.sin(fz * 0.22) * 2.1) < 2.3) fx += 3.2;
      var fy = getTerrainHeight(fx, fz);
      dummy.position.set(fx, fy + 0.06, fz);
      dummy.rotation.set(0, fi, 0);
      dummy.scale.set(1.0, 0.65, 1.0);
      dummy.updateMatrix();
      tuftInst.setMatrixAt(fi, dummy.matrix);
    }
    root.add(tuftInst);

    // -------------------------------------------------------------------------
    // かわいい立体村人ビルダー（非グロテスク・丸みのある回転体胴＋高分割頭）
    // -------------------------------------------------------------------------
    var villagerProfile = [
      new THREE.Vector2(0.01, 0.0),
      new THREE.Vector2(0.24, 0.02),
      new THREE.Vector2(0.22, 0.26),
      new THREE.Vector2(0.14, 0.48),
      new THREE.Vector2(0.01, 0.52)
    ];
    var villagerBodyGeo = new THREE.LatheGeometry(villagerProfile, 20);
    var villagerHeadGeo = new THREE.SphereGeometry(0.17, 20, 16);

    function createVillager(clothMat, hatType) {
      var vg = new THREE.Group();
      var body = new THREE.Mesh(villagerBodyGeo, clothMat);
      body.castShadow = true;
      body.receiveShadow = false; // キャラクター衣装のシャドウアクネ防止
      vg.add(body);

      var head = new THREE.Mesh(villagerHeadGeo, oakPropMat);
      head.position.y = 0.66;
      head.castShadow = true;
      head.receiveShadow = false;
      vg.add(head);

      var hat = null;
      if (hatType === 'straw') {
        hat = new THREE.Group();
        var brim = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.32, 0.04, 20), oakPropMat);
        var crown = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), oakPropMat);
        crown.scale.y = 0.7;
        crown.position.y = 0.06;
        hat.add(brim);
        hat.add(crown);
        hat.position.y = 0.80;
        vg.add(hat);
      } else if (hatType === 'crown') {
        hat = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.035, 10, 20), brassAccentMat);
        hat.rotation.x = Math.PI / 2;
        hat.position.y = 0.82;
        vg.add(hat);
      }
      vg.userData.hat = hat;
      vg.userData.baseY = 0;
      vg.userData.animMode = 'idle';
      vg.userData.phase = Math.random() * Math.PI * 2;
      return vg;
    }

    var allVillagers = [];
    function spawnVillager(parent, x, y, z, mat, hatType) {
      var v = createVillager(mat, hatType);
      v.position.set(x, y, z);
      v.userData.baseY = y;
      parent.add(v);
      addContactAO(parent, x, y, z, 0.65, 0.65, 0.55);
      allVillagers.push(v);
      return v;
    }

    // =========================================================================
    // 12の祈り対応区画（ベース構造 ＋ きせき成立グループ ＋ コミカル落胆グループ）
    // =========================================================================
    var districts = {};
    var dynamicAnimators = [];

    function registerDistrict(id, focusPos) {
      var baseGroup = new THREE.Group();
      var miracleGroup = new THREE.Group();
      var sorryGroup = new THREE.Group();
      miracleGroup.visible = false;
      sorryGroup.visible = false;
      root.add(baseGroup);
      root.add(miracleGroup);
      root.add(sorryGroup);
      districts[id] = {
        id: id,
        state: 'NEUTRAL',
        focusLocal: focusPos.clone(),
        baseGroup: baseGroup,
        miracleGroup: miracleGroup,
        sorryGroup: sorryGroup,
        villagers: []
      };
      return districts[id];
    }

    // 虹チューブ生成ヘルパー
    function createRainbowArch(radius, tubeRad) {
      var rg = new THREE.Group();
      var rainbowMats = [festiveRedFabricMat, brassAccentMat, foliageMat, waterMat];
      for (var b = 0; b < rainbowMats.length; b++) {
        var r = radius - b * (tubeRad * 1.85);
        var curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-r, 0, 0),
          new THREE.Vector3(-r * 0.72, r * 0.72, 0),
          new THREE.Vector3(0, r * 1.02, 0),
          new THREE.Vector3(r * 0.72, r * 0.72, 0),
          new THREE.Vector3(r, 0, 0)
        ]);
        var tGeo = new THREE.TubeGeometry(curve, 32, tubeRad, 12, false);
        var m = new THREE.Mesh(tGeo, rainbowMats[b]);
        rg.add(m);
      }
      return rg;
    }

    // 雨雲＋雨粒メッシュ生成ヘルパー
    function createLocalRainCloud(x, y, z, scale) {
      var cg = new THREE.Group();
      cg.position.set(x, y, z);
      var pGeo = new THREE.SphereGeometry(0.55 * scale, 18, 14);
      [[-0.45, 0, 0], [0, 0.2, 0], [0.45, 0, 0], [0, -0.05, 0.25]].forEach(function (ofs) {
        var pm = new THREE.Mesh(pGeo, blueUmbrellaClothMat);
        pm.position.set(ofs[0] * scale, ofs[1] * scale, ofs[2] * scale);
        cg.add(pm);
      });
      var drops = [];
      var dGeo = new THREE.ConeGeometry(0.06 * scale, 0.26 * scale, 10);
      for (var di = 0; di < 12; di++) {
        var dm = new THREE.Mesh(dGeo, waterMat);
        dm.position.set(((di % 4) - 1.5) * 0.34 * scale, -0.4 - Math.floor(di / 4) * 0.55, ((di % 2) - 0.5) * 0.25);
        cg.add(dm);
        drops.push({ mesh: dm, phase: di * 0.45 });
      }
      dynamicAnimators.push(function (t) {
        if (!cg.parent || !cg.parent.visible) return;
        cg.position.y = y + Math.sin(t * 1.8) * 0.08;
        drops.forEach(function (d) {
          var cyc = (t * 2.4 + d.phase) % 1;
          d.mesh.position.y = -0.25 - cyc * 2.1;
        });
      });
      return cg;
    }

    // -------------------------------------------------------------------------
    // 区画1 (段階1-1): 石橋の花と小虹 ('bridge_rainbow')
    // -------------------------------------------------------------------------
    (function () {
      var d = registerDistrict('bridge_rainbow', new THREE.Vector3(bridgeCenterX, 0.6, 1.2));
      var vy = getTerrainHeight(bridgeCenterX - 2.3, 1.8);
      d.villagers.push(spawnVillager(d.baseGroup, bridgeCenterX - 2.3, vy, 1.8, festiveRedFabricMat, 'straw'));

      var miniRainbow = createRainbowArch(3.0, 0.10);
      miniRainbow.position.set(bridgeCenterX, 0.15, 1.2);
      d.miracleGroup.add(miniRainbow);
      // 橋の両脇に咲く花輪ブッシュ
      var bushGeo = new THREE.SphereGeometry(0.28, 16, 12);
      [-2.1, -1.5, 1.5, 2.1].forEach(function (bx, idx) {
        var bm = new THREE.Mesh(bushGeo, idx % 2 === 0 ? festiveRedFabricMat : brassAccentMat);
        bm.position.set(bridgeCenterX + bx, getTerrainHeight(bridgeCenterX + bx, 1.2) + 0.22, 1.55);
        d.miracleGroup.add(bm);
      });

      // コミカル落胆：転がった木の実バスケットとしょんぼり小雲
      var basket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.28, 16), oakPropMat);
      basket.position.set(bridgeCenterX - 1.7, vy + 0.16, 2.0);
      basket.rotation.z = Math.PI * 0.42;
      d.sorryGroup.add(basket);
      for (var bi = 0; bi < 4; bi++) {
        var ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), festiveRedFabricMat);
        ball.position.set(bridgeCenterX - 1.4 + bi * 0.22, vy + 0.09, 2.1 + (bi % 2) * 0.18);
        d.sorryGroup.add(ball);
      }
    })();

    // -------------------------------------------------------------------------
    // 区画2 (段階1-2): 中央広場の石の噴水 ('fountain_water')
    // -------------------------------------------------------------------------
    (function () {
      var fx = -0.8, fz = -2.2;
      var fy = getTerrainHeight(fx, fz);
      var d = registerDistrict('fountain_water', new THREE.Vector3(fx, fy + 0.6, fz));

      var basin = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.34, 24), stoneMat);
      basin.position.set(fx, fy + 0.17, fz);
      basin.castShadow = true;
      d.baseGroup.add(basin);
      var pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.28, 0.82, 20), stoneMat);
      pillar.position.set(fx, fy + 0.52, fz);
      d.baseGroup.add(pillar);
      addContactAO(d.baseGroup, fx, fy, fz, 2.3, 2.3, 0.62);
      d.villagers.push(spawnVillager(d.baseGroup, fx - 1.35, getTerrainHeight(fx - 1.35, fz + 0.5), fz + 0.5, fabricMat, null));

      // きせき：満水の水盤と3段に吹き上がる水柱アーチ
      var poolWater = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.08, 24), waterMat);
      poolWater.position.set(fx, fy + 0.33, fz);
      d.miracleGroup.add(poolWater);
      var jets = [];
      for (var ji = 0; ji < 6; ji++) {
        var ja = (ji / 6) * Math.PI * 2;
        var jCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0.92, 0),
          new THREE.Vector3(Math.cos(ja) * 0.42, 1.48, Math.sin(ja) * 0.42),
          new THREE.Vector3(Math.cos(ja) * 0.76, 0.35, Math.sin(ja) * 0.76)
        ]);
        var jm = new THREE.Mesh(new THREE.TubeGeometry(jCurve, 18, 0.055, 8, false), waterMat);
        jm.position.set(fx, fy, fz);
        d.miracleGroup.add(jm);
        jets.push(jm);
      }
      dynamicAnimators.push(function (t) {
        if (!d.miracleGroup.visible) return;
        jets.forEach(function (jm, idx) {
          jm.scale.y = 0.92 + Math.sin(t * 5.0 + idx) * 0.12;
        });
      });

      // コミカル落胆：空っぽ噴水からぽふっと出る丸い綿ほこり玉
      var puffs = [];
      for (var pi = 0; pi < 3; pi++) {
        var pm = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), fabricMat);
        pm.position.set(fx + (pi - 1) * 0.25, fy + 1.0, fz);
        d.sorryGroup.add(pm);
        puffs.push({ mesh: pm, phase: pi * 0.9 });
      }
      dynamicAnimators.push(function (t) {
        if (!d.sorryGroup.visible) return;
        puffs.forEach(function (p) {
          var c = (t * 0.9 + p.phase) % 1;
          p.mesh.position.y = fy + 0.9 + c * 0.75;
          var s = Math.sin(c * Math.PI);
          p.mesh.scale.set(s, s, s);
        });
      });
    })();

    // -------------------------------------------------------------------------
    // 区画3 (段階2-1A): 結婚式の青空と花アーチ ('wedding_sun')
    // -------------------------------------------------------------------------
    (function () {
      var wx = -5.8, wz = 2.8;
      var wy = getTerrainHeight(wx, wz);
      var d = registerDistrict('wedding_sun', new THREE.Vector3(wx, wy + 0.9, wz));

      // 花アーチ土台
      var archC = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.05, 0, 0),
        new THREE.Vector3(-0.95, 1.35, 0),
        new THREE.Vector3(0, 1.85, 0),
        new THREE.Vector3(0.95, 1.35, 0),
        new THREE.Vector3(1.05, 0, 0)
      ]);
      var archFrame = new THREE.Mesh(new THREE.TubeGeometry(archC, 24, 0.10, 12, false), oakPropMat);
      archFrame.position.set(wx, wy, wz);
      archFrame.castShadow = true;
      d.baseGroup.add(archFrame);
      addContactAO(d.baseGroup, wx, wy, wz, 2.5, 1.4, 0.55);

      var groom = spawnVillager(d.baseGroup, wx - 0.36, wy, wz + 0.25, blueUmbrellaClothMat, null);
      var bride = spawnVillager(d.baseGroup, wx + 0.36, wy, wz + 0.25, fabricMat, 'crown');
      d.villagers.push(groom, bride);

      // きせき：村の空を大きく跨ぐ大虹＋満開の花飾りアーチ＋くるくるダンス
      var grandRainbow = createRainbowArch(9.2, 0.18);
      grandRainbow.position.set(-1.0, 0.5, -3.5);
      d.miracleGroup.add(grandRainbow);

      for (var fl = 0; fl <= 8; fl++) {
        var pt = archC.getPoint(fl / 8);
        var blossom = new THREE.Mesh(
          new THREE.SphereGeometry(0.20, 14, 12),
          fl % 2 === 0 ? festiveRedFabricMat : brassAccentMat
        );
        blossom.position.set(wx + pt.x, wy + pt.y, wz + pt.z + 0.08);
        d.miracleGroup.add(blossom);
      }

      // コミカル落胆：大きな水玉相合傘がポンと開いて新郎新婦が傘の下でちょこんと身を寄せる
      var umbGroup = new THREE.Group();
      umbGroup.position.set(wx, wy, wz + 0.25);
      var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.55, 12), cedarMat);
      pole.position.y = 0.78;
      umbGroup.add(pole);
      var dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.48),
        festiveRedFabricMat
      );
      dome.position.y = 1.45;
      dome.castShadow = true;
      umbGroup.add(dome);
      d.sorryGroup.add(umbGroup);
    })();

    // -------------------------------------------------------------------------
    // 区画4 (段階2-1B): カラカラ畑の恵みの雨 ('farm_rain')
    // -------------------------------------------------------------------------
    var farmlandPlotMesh = null;
    (function () {
      var fx = -6.8, fz = -4.8;
      var fy = getTerrainHeight(fx, fz);
      var d = registerDistrict('farm_rain', new THREE.Vector3(fx, fy + 0.6, fz));

      // 畑の畝メッシュ（面取り厚み付き）
      var plotShape = new THREE.Shape();
      plotShape.moveTo(-2.2, -1.6);
      plotShape.lineTo(2.2, -1.6);
      plotShape.lineTo(2.2, 1.6);
      plotShape.lineTo(-2.2, 1.6);
      plotShape.closePath();
      var plotGeo = new THREE.ExtrudeGeometry(plotShape, {
        depth: 0.22,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.08,
        bevelSegments: 3
      });
      plotGeo.rotateX(Math.PI / 2);
      farmlandPlotMesh = new THREE.Mesh(plotGeo, farmlandDryMat);
      farmlandPlotMesh.position.set(fx, fy + 0.24, fz);
      farmlandPlotMesh.receiveShadow = true;
      d.baseGroup.add(farmlandPlotMesh);
      addContactAO(d.baseGroup, fx, fy, fz, 4.9, 3.7, 0.58);

      var farmer = spawnVillager(d.baseGroup, fx + 2.55, getTerrainHeight(fx + 2.55, fz + 0.6), fz + 0.6, oakPropMat, 'straw');
      d.villagers.push(farmer);

      // きせき：雨雲シャワー＋水路満水＋InstancedMesh の青々とした作物とカボチャが一斉に実る
      d.miracleGroup.add(createLocalRainCloud(fx, fy + 3.4, fz, 1.15));

      var canal = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.14, 0.48), waterMat);
      canal.position.set(fx, fy + 0.20, fz + 1.85);
      d.miracleGroup.add(canal);

      var cropCount = 24;
      var stalkInst = new THREE.InstancedMesh(new THREE.ConeGeometry(0.18, 0.72, 10), foliageMat, cropCount);
      var pumpkinInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.20, 14, 12), festiveRedFabricMat, 12);
      for (var ci = 0; ci < cropCount; ci++) {
        var row = Math.floor(ci / 6);
        var col = ci % 6;
        dummy.position.set(fx - 1.65 + col * 0.66, fy + 0.56, fz - 1.1 + row * 0.72);
        dummy.rotation.set(0, ci * 0.5, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        stalkInst.setMatrixAt(ci, dummy.matrix);
        if (ci % 2 === 0) {
          dummy.position.y = fy + 0.36;
          dummy.scale.set(1.1, 0.82, 1.1);
          dummy.updateMatrix();
          pumpkinInst.setMatrixAt(ci / 2, dummy.matrix);
        }
      }
      d.miracleGroup.add(stalkInst);
      d.miracleGroup.add(pumpkinInst);

      // コミカル落胆：逆さまになった空ジョウロと、農夫の麦わら帽子の上でぴょんぴょん跳ねる丸い緑カエル（非寄生虫・かわいい両生類）
      var emptyCan = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.34, 16), brassAccentMat);
      emptyCan.position.set(fx + 2.0, fy + 0.22, fz + 1.0);
      emptyCan.rotation.z = Math.PI * 0.68;
      d.sorryGroup.add(emptyCan);

      var frog = new THREE.Group();
      var frogBody = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), foliageMat);
      frogBody.scale.set(1.1, 0.85, 1.1);
      frog.add(frogBody);
      d.sorryGroup.add(frog);
      dynamicAnimators.push(function (t) {
        if (!d.sorryGroup.visible) return;
        frog.position.set(
          farmer.position.x,
          farmer.position.y + 0.96 + Math.abs(Math.sin(t * 4.5)) * 0.42,
          farmer.position.z
        );
      });
    })();

    // -------------------------------------------------------------------------
    // 区画5 (段階2-2A): 洗濯物日和のそよ風 ('laundry_breeze')
    // -------------------------------------------------------------------------
    (function () {
      var lx = -3.8, lz = -3.0;
      var ly = getTerrainHeight(lx, lz);
      var d = registerDistrict('laundry_breeze', new THREE.Vector3(lx, ly + 0.9, lz));

      // 物干し柱2本
      [-1.3, 1.3].forEach(function (ox) {
        var post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.45, 12), cedarMat);
        post.position.set(lx + ox, ly + 0.72, lz);
        post.castShadow = true;
        d.baseGroup.add(post);
      });
      var washer = spawnVillager(d.baseGroup, lx, ly, lz + 0.65, festiveRedFabricMat, null);
      d.villagers.push(washer);

      // きせき：カラフルな洗濯物4枚がそよ風で気持ちよくはためく
      var shirts = [];
      [-0.9, -0.3, 0.3, 0.9].forEach(function (sx, idx) {
        var sh = new THREE.Mesh(
          new THREE.PlaneGeometry(0.46, 0.56, 6, 6),
          idx % 2 === 0 ? fabricMat : festiveRedFabricMat
        );
        sh.position.set(lx + sx, ly + 1.12, lz);
        sh.castShadow = true;
        d.miracleGroup.add(sh);
        shirts.push({ mesh: sh, phase: idx * 0.8 });
      });
      dynamicAnimators.push(function (t) {
        if (!d.miracleGroup.visible) return;
        shirts.forEach(function (s) {
          s.mesh.rotation.x = -0.32 + Math.sin(t * 3.6 + s.phase) * 0.22;
          s.mesh.rotation.y = Math.cos(t * 2.4 + s.phase) * 0.14;
        });
      });

      // コミカル落胆：飛んできた白いシャツが村人の頭にすっぽり被さって左右にきょろきょろする
      var headShirt = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.52, 16), fabricMat);
      d.sorryGroup.add(headShirt);
      dynamicAnimators.push(function (t) {
        if (!d.sorryGroup.visible) return;
        headShirt.position.set(washer.position.x, washer.position.y + 0.82, washer.position.z);
        headShirt.rotation.z = Math.sin(t * 5.0) * 0.24;
      });
    })();

    // -------------------------------------------------------------------------
    // 区画6 (段階2-2B): 丘の大風車を回す突風 ('windmill_gust')
    // -------------------------------------------------------------------------
    (function () {
      var mx = 7.4, mz = -5.2;
      var my = getTerrainHeight(mx, mz);
      var d = registerDistrict('windmill_gust', new THREE.Vector3(mx, my + 1.4, mz));

      // 回転体＋面取り屋根の大風車塔
      var tower = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 1.02, 2.45, 24), stoneMat);
      tower.position.set(mx, my + 1.2, mz);
      tower.castShadow = true;
      tower.receiveShadow = true;
      d.baseGroup.add(tower);

      var cap = new THREE.Mesh(new THREE.ConeGeometry(0.84, 0.85, 24), terracottaMat);
      cap.position.set(mx, my + 2.82, mz);
      cap.castShadow = true;
      d.baseGroup.add(cap);
      addContactAO(d.baseGroup, mx, my, mz, 2.5, 2.5, 0.65);

      var hub = new THREE.Group();
      hub.position.set(mx, my + 2.15, mz + 0.78);
      for (var bi = 0; bi < 4; bi++) {
        var arm = new THREE.Group();
        arm.rotation.z = (bi / 4) * Math.PI * 2;
        var spar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.85, 10), cedarMat);
        spar.position.y = 0.92;
        arm.add(spar);
        var sail = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 1.35), fabricMat);
        sail.position.set(0.20, 1.05, 0.02);
        sail.castShadow = true;
        arm.add(sail);
        hub.add(arm);
      }
      d.baseGroup.add(hub);

      var miller = spawnVillager(d.baseGroup, mx - 1.35, getTerrainHeight(mx - 1.35, mz + 0.8), mz + 0.8, oakPropMat, 'straw');
      d.villagers.push(miller);

      // きせき：風車が勢いよく回転＋小麦袋の山が外に積まれる
      for (var sk = 0; sk < 4; sk++) {
        var sack = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), fabricMat);
        sack.scale.set(1.2, 0.8, 0.95);
        sack.position.set(mx + 1.15 + (sk % 2) * 0.36, getTerrainHeight(mx + 1.2, mz + 0.8) + 0.18 + Math.floor(sk / 2) * 0.28, mz + 0.85);
        d.miracleGroup.add(sack);
      }

      // コミカル落胆：羽根が止まったまま、粉ひきさんが藁ロールの上でコテンと尻もちをつく
      var hayBale = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.52, 18), brassAccentMat);
      hayBale.rotation.z = Math.PI / 2;
      hayBale.position.set(mx - 1.35, getTerrainHeight(mx - 1.35, mz + 1.25) + 0.28, mz + 1.25);
      d.sorryGroup.add(hayBale);

      dynamicAnimators.push(function (t, dt) {
        if (d.state === 'MIRACLE') {
          hub.rotation.z -= dt * 2.8;
        } else if (d.state === 'SORRY') {
          // 止まりかけてカクッと戻るコミカルな動き
          hub.rotation.z = Math.sin(t * 2.0) * 0.08;
        } else {
          hub.rotation.z -= dt * 0.22;
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画7 (段階3-1A): 果樹園の実りの太陽 ('orchard_sun')
    // -------------------------------------------------------------------------
    (function () {
      var ox = -7.6, oz = -0.2;
      var oy = getTerrainHeight(ox, oz);
      var d = registerDistrict('orchard_sun', new THREE.Vector3(ox, oy + 0.9, oz));

      var treeOffsets = [[-1.1, -0.7], [0.2, -1.0], [1.2, -0.4], [-0.4, 0.7], [0.9, 0.8]];
      var treeTops = [];
      treeOffsets.forEach(function (of) {
        var tx = ox + of[0], tz = oz + of[1];
        var ty = getTerrainHeight(tx, tz);
        var tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.75, 12), cedarMat);
        tr.position.set(tx, ty + 0.36, tz);
        d.baseGroup.add(tr);
        var cr = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 14), foliageMat);
        cr.position.set(tx, ty + 0.98, tz);
        cr.castShadow = true;
        d.baseGroup.add(cr);
        addContactAO(d.baseGroup, tx, ty, tz, 1.3, 1.3, 0.48);
        treeTops.push(new THREE.Vector3(tx, ty + 0.98, tz));
      });
      var picker = spawnVillager(d.baseGroup, ox + 0.2, oy, oz + 1.65, festiveRedFabricMat, 'straw');
      d.villagers.push(picker);

      // きせき：真っ赤な大粒リンゴがたくさん実り、収穫カゴも山盛りに！
      var appleGeo = new THREE.SphereGeometry(0.13, 14, 12);
      treeTops.forEach(function (tp) {
        for (var ai = 0; ai < 4; ai++) {
          var ang = (ai / 4) * Math.PI * 2 + 0.4;
          var ap = new THREE.Mesh(appleGeo, festiveRedFabricMat);
          ap.position.set(tp.x + Math.cos(ang) * 0.46, tp.y + (ai % 2) * 0.14 - 0.08, tp.z + Math.sin(ang) * 0.46);
          d.miracleGroup.add(ap);
        }
      });
      var harvestBasket = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.34, 16), oakPropMat);
      harvestBasket.position.set(ox + 0.85, oy + 0.17, oz + 1.55);
      d.miracleGroup.add(harvestBasket);

      // コミカル落胆：青くて小さな未熟玉が帽子のつばの上でコロコロ弾む
      var boingApple = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), foliageMat);
      d.sorryGroup.add(boingApple);
      dynamicAnimators.push(function (t) {
        if (!d.sorryGroup.visible) return;
        boingApple.position.set(picker.position.x + Math.sin(t * 3) * 0.12, picker.position.y + 0.95 + Math.abs(Math.cos(t * 5.2)) * 0.34, picker.position.z);
      });
    })();

    // -------------------------------------------------------------------------
    // 区画8 (段階3-1B): 水車小屋のざあざあ雨 ('waterwheel_rain')
    // -------------------------------------------------------------------------
    (function () {
      var wx = 1.6, wz = -6.4;
      var wy = getTerrainHeight(wx, wz);
      var d = registerDistrict('waterwheel_rain', new THREE.Vector3(wx, wy + 0.9, wz));

      var millHouse = buildBeveledHouse(1.35, 0.98, 1.2, 0.24);
      millHouse.position.set(wx + 0.95, getTerrainHeight(wx + 0.95, wz), wz);
      millHouse.rotation.y = -0.35;
      d.baseGroup.add(millHouse);

      var wheel = new THREE.Group();
      wheel.position.set(wx - 0.1, wy + 0.72, wz + 0.2);
      var rim = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.08, 12, 28), cedarMat);
      wheel.add(rim);
      for (var pi = 0; pi < 8; pi++) {
        var paddle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.34, 0.32), oakPropMat);
        var pa = (pi / 8) * Math.PI * 2;
        paddle.position.set(Math.cos(pa) * 0.70, Math.sin(pa) * 0.70, 0);
        paddle.rotation.z = pa;
        wheel.add(paddle);
      }
      d.baseGroup.add(wheel);
      var keeper = spawnVillager(d.baseGroup, wx + 1.4, getTerrainHeight(wx + 1.4, wz + 1.2), wz + 1.2, blueUmbrellaClothMat, null);
      d.villagers.push(keeper);

      // きせき：雨雲と木製樋から流れる滝で水車が高速回転
      d.miracleGroup.add(createLocalRainCloud(wx, wy + 3.3, wz, 1.05));
      var chuteWater = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 1.45, 14), waterMat);
      chuteWater.position.set(wx - 0.45, wy + 1.15, wz + 0.2);
      chuteWater.rotation.z = -0.35;
      d.miracleGroup.add(chuteWater);

      // コミカル落胆：空バケツに腰掛けて足をパタパタ
      var dryBucket = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, 0.32, 16), cedarMat);
      dryBucket.position.set(wx + 0.85, getTerrainHeight(wx + 0.85, wz + 1.35) + 0.16, wz + 1.35);
      d.sorryGroup.add(dryBucket);

      dynamicAnimators.push(function (t, dt) {
        if (d.state === 'MIRACLE') {
          wheel.rotation.z += dt * 3.4;
        } else if (d.state === 'SORRY') {
          wheel.rotation.z = Math.sin(t * 1.6) * 0.05;
        } else {
          wheel.rotation.z += dt * 0.35;
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画9 (段階3-2A): 港の帆船の追い風 ('sailboat_wind')
    // -------------------------------------------------------------------------
    var harborSailboat = new THREE.Group();
    var harborFishingBoat = new THREE.Group();
    (function () {
      var hx = 6.2, hz = 4.6;
      var d = registerDistrict('sailboat_wind', new THREE.Vector3(hx, 0.2, hz));

      // 石造りの桟橋
      var pier = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.32, 2.2), cedarMat);
      pier.position.set(4.5, -0.02, 3.8);
      pier.castShadow = true;
      d.baseGroup.add(pier);

      // 船体（回転体ハーフハル）
      var hullGeo = new THREE.SphereGeometry(0.85, 22, 14);
      var hull = new THREE.Mesh(hullGeo, cedarMat);
      hull.scale.set(1.35, 0.45, 0.68);
      hull.castShadow = true;
      harborSailboat.add(hull);

      var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.85, 12), oakPropMat);
      mast.position.y = 0.95;
      harborSailboat.add(mast);

      var baseSail = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.25, 8, 8), fabricMat);
      baseSail.position.set(0.15, 1.08, 0);
      harborSailboat.add(baseSail);

      harborSailboat.position.set(hx, -0.15, hz);
      d.baseGroup.add(harborSailboat);
      var captain = spawnVillager(harborSailboat, -0.35, 0.16, 0, blueUmbrellaClothMat, 'crown');
      d.villagers.push(captain);

      // きせき：大きく膨らんだ追い風の帆と金色の船首旗で入り江を悠々巡航
      var fullSailShape = new THREE.SphereGeometry(0.78, 18, 14, 0, Math.PI, 0, Math.PI);
      var fullSail = new THREE.Mesh(fullSailShape, fabricMat);
      fullSail.scale.set(0.65, 0.95, 0.85);
      fullSail.position.set(0.28, 1.12, 0);
      var pennant = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.52, 10), festiveRedFabricMat);
      pennant.rotation.z = -Math.PI / 2;
      pennant.position.set(0.25, 1.92, 0);

      dynamicAnimators.push(function (t) {
        if (d.state === 'MIRACLE') {
          baseSail.visible = false;
          if (!fullSail.parent) {
            harborSailboat.add(fullSail);
            harborSailboat.add(pennant);
          }
          fullSail.visible = true;
          pennant.visible = true;
          harborSailboat.position.x = hx + Math.cos(t * 0.85) * 1.45;
          harborSailboat.position.z = hz + Math.sin(t * 0.85) * 1.15;
          harborSailboat.rotation.y = -t * 0.85 + Math.PI * 0.5;
        } else if (d.state === 'SORRY') {
          // 帆がぺしゃんこに垂れて船長が小さなしゃもじオールでパタパタ漕ぐ
          baseSail.visible = true;
          baseSail.scale.set(0.35, 0.55, 1);
          if (fullSail.parent) { fullSail.visible = false; pennant.visible = false; }
          harborSailboat.rotation.z = Math.sin(t * 4.2) * 0.14;
        } else {
          baseSail.visible = true;
          baseSail.scale.set(1, 1, 1);
          if (fullSail.parent) { fullSail.visible = false; pennant.visible = false; }
          harborSailboat.position.x = hx;
          harborSailboat.position.z = hz;
          harborSailboat.rotation.z = Math.sin(t * 1.6) * 0.05;
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画10 (段階3-2B): 入り江の釣り舟の静かな凪 ('fishing_calm')
    // -------------------------------------------------------------------------
    (function () {
      var bx = 7.8, bz = 6.1;
      var d = registerDistrict('fishing_calm', new THREE.Vector3(bx, 0.1, bz));

      var dinghy = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 12), oakPropMat);
      dinghy.scale.set(1.25, 0.38, 0.68);
      harborFishingBoat.add(dinghy);
      var rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.035, 1.35, 8), cedarMat);
      rod.position.set(-0.35, 0.58, 0);
      rod.rotation.z = 0.65;
      harborFishingBoat.add(rod);
      harborFishingBoat.position.set(bx, -0.17, bz);
      d.baseGroup.add(harborFishingBoat);

      var angler = spawnVillager(harborFishingBoat, 0.1, 0.12, 0, foliageMat, 'straw');
      d.villagers.push(angler);

      // きせき：穏やかな鏡の水面から黄金の魚3匹が楽しそうに弧を描いてカゴへジャンプ！
      var goldenFish = [];
      for (var gf = 0; gf < 3; gf++) {
        var fm = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), brassAccentMat);
        fm.scale.set(1.6, 0.85, 0.55);
        d.miracleGroup.add(fm);
        goldenFish.push({ mesh: fm, phase: gf * 2.1 });
      }

      // コミカル落胆：ちゃぷちゃぷ波に揺られて魚が釣り人の頭の上を素通りジャンプ！
      var cheekyFish = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), festiveRedFabricMat);
      cheekyFish.scale.set(1.6, 0.85, 0.55);
      d.sorryGroup.add(cheekyFish);

      dynamicAnimators.push(function (t) {
        if (d.state === 'MIRACLE') {
          goldenFish.forEach(function (f, idx) {
            var a = (t * 1.8 + f.phase) % (Math.PI);
            f.mesh.position.set(
              harborFishingBoat.position.x - 1.1 + (a / Math.PI) * 1.1,
              harborFishingBoat.position.y + Math.sin(a) * 0.95,
              harborFishingBoat.position.z + (idx - 1) * 0.35
            );
            f.mesh.rotation.z = -Math.cos(a) * 0.7;
          });
        } else if (d.state === 'SORRY') {
          harborFishingBoat.rotation.x = Math.sin(t * 5.5) * 0.18;
          var ca = (t * 2.4) % Math.PI;
          cheekyFish.position.set(
            harborFishingBoat.position.x - 0.9 + (ca / Math.PI) * 1.8,
            harborFishingBoat.position.y + 0.55 + Math.sin(ca) * 0.85,
            harborFishingBoat.position.z
          );
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画11 (段階3-3A): 広場のお祭り屋台と提灯 ('festival_sun')
    // -------------------------------------------------------------------------
    (function () {
      var px = 2.8, pz = 2.6;
      var py = getTerrainHeight(px, pz);
      var d = registerDistrict('festival_sun', new THREE.Vector3(px, py + 0.8, pz));

      // 広場の石畳円盤とやぐら土台
      var plaza = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.2, 0.12, 28), stoneMat);
      plaza.position.set(px, py + 0.05, pz);
      plaza.receiveShadow = true;
      d.baseGroup.add(plaza);
      var dancer1 = spawnVillager(d.baseGroup, px - 0.7, py + 0.08, pz + 0.4, festiveRedFabricMat, null);
      var dancer2 = spawnVillager(d.baseGroup, px + 0.7, py + 0.08, pz + 0.4, brassAccentMat, null);
      d.villagers.push(dancer1, dancer2);

      // きせき：紅白屋台2棟＋金と朱の提灯輪＋中央やぐら太鼓
      [-1.15, 1.15].forEach(function (sx) {
        var stall = new THREE.Group();
        stall.position.set(px + sx, py + 0.1, pz - 0.85);
        var counter = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.52, 0.68), oakPropMat);
        counter.position.y = 0.26;
        stall.add(counter);
        var awning = new THREE.Mesh(new THREE.ConeGeometry(0.86, 0.55, 4), festiveRedFabricMat);
        awning.rotation.y = Math.PI * 0.25;
        awning.position.y = 1.08;
        stall.add(awning);
        d.miracleGroup.add(stall);
      });

      var lanternRing = new THREE.Group();
      lanternRing.position.set(px, py + 1.55, pz);
      for (var li = 0; li < 8; li++) {
        var la = (li / 8) * Math.PI * 2;
        var lan = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), li % 2 === 0 ? brassAccentMat : festiveRedFabricMat);
        lan.scale.y = 1.3;
        lan.position.set(Math.cos(la) * 1.45, 0, Math.sin(la) * 1.45);
        lanternRing.add(lan);
      }
      d.miracleGroup.add(lanternRing);

      // コミカル落胆：太鼓の上に大きな黄色いアヒルおもちゃがぽよんと乗って揺れる
      var rubberDuck = new THREE.Group();
      rubberDuck.position.set(px, py + 0.36, pz);
      var dBody = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), brassAccentMat);
      dBody.scale.set(1.2, 0.9, 1.0);
      var dHead = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), brassAccentMat);
      dHead.position.set(0.20, 0.24, 0);
      rubberDuck.add(dBody);
      rubberDuck.add(dHead);
      d.sorryGroup.add(rubberDuck);

      dynamicAnimators.push(function (t, dt) {
        if (d.miracleGroup.visible) {
          lanternRing.rotation.y += dt * 0.9;
        }
        if (d.sorryGroup.visible) {
          rubberDuck.scale.y = 0.85 + Math.abs(Math.sin(t * 5.0)) * 0.35;
        }
      });
    })();

    // -------------------------------------------------------------------------
    // 区画12 (段階3-3B): 牧場の羊たちの涼しい夕立 ('pasture_rain')
    // -------------------------------------------------------------------------
    (function () {
      var sx = 5.4, sz = -1.6;
      var sy = getTerrainHeight(sx, sz);
      var d = registerDistrict('pasture_rain', new THREE.Vector3(sx, sy + 0.6, sz));

      var sheepList = [];
      [[-0.7, -0.4], [0.5, -0.5], [0.0, 0.6]].forEach(function (of, idx) {
        var sg = new THREE.Group();
        var tx = sx + of[0], tz = sz + of[1];
        var ty = getTerrainHeight(tx, tz);
        var wool = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), fabricMat);
        wool.scale.set(1.25, 0.95, 1.0);
        wool.position.y = 0.32;
        wool.castShadow = true;
        sg.add(wool);
        var sHead = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), cedarMat);
        sHead.position.set(0.32, 0.38, 0);
        sg.add(sHead);
        sg.position.set(tx, ty, tz);
        d.baseGroup.add(sg);
        addContactAO(d.baseGroup, tx, ty, tz, 0.85, 0.75, 0.50);
        sheepList.push({ group: sg, wool: wool, baseY: ty, phase: idx * 1.4 });
      });

      // きせき：涼しい夕立雲＋水たまりとクローバーの絨毯で羊たちがぴょんぴょん水遊び
      d.miracleGroup.add(createLocalRainCloud(sx, sy + 3.1, sz, 0.95));
      var puddle = new THREE.Mesh(new THREE.CircleGeometry(1.35, 24), waterMat);
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.set(sx, sy + 0.04, sz + 0.1);
      d.miracleGroup.add(puddle);

      // コミカル落胆：暑さで羊の毛が巨大なまんまる綿あめボールに膨らんでコロコロ転がる
      dynamicAnimators.push(function (t) {
        sheepList.forEach(function (sh) {
          if (d.state === 'MIRACLE') {
            sh.wool.scale.set(1.25, 0.95, 1.0);
            sh.group.position.y = sh.baseY + Math.abs(Math.sin(t * 4.2 + sh.phase)) * 0.35;
          } else if (d.state === 'SORRY') {
            var puff = 1.85 + Math.sin(t * 3.2 + sh.phase) * 0.15;
            sh.wool.scale.set(puff, puff, puff);
            sh.group.rotation.z = Math.sin(t * 2.6 + sh.phase) * 0.25;
          } else {
            sh.wool.scale.set(1.25, 0.95, 1.0);
            sh.group.position.y = sh.baseY;
            sh.group.rotation.z = 0;
          }
        });
      });
    })();

    // 区画注目スポットライトリング（中央置き観察時や奇跡着弾時に光る）
    var highlightRingGeo = new THREE.RingGeometry(1.2, 1.65, 36);
    highlightRingGeo.rotateX(-Math.PI / 2);
    var highlightRingMat = new THREE.MeshBasicMaterial({
      color: 0xFFE27A,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    var highlightRing = new THREE.Mesh(highlightRingGeo, highlightRingMat);
    root.add(highlightRing);
    var highlightTimer = 0;

    // -------------------------------------------------------------------------
    // 水系状態伝播エンジン（要素A: 畑/水車の雨状態 → 要素B: 川の水位・流速 → 要素C: 港の船の浮上・満潮）
    // -------------------------------------------------------------------------
    var ecosystemState = {
      rainDistrictCount: 0,
      riverWaterLevel: -0.24,
      targetRiverWaterLevel: -0.24,
      riverFlowSpeed: 0.12,
      harborTideState: 'NORMAL_TIDE',
      jumpingRiverFish: []
    };

    // 満潮時に川口にも跳ねる魚が出現する伝播構造
    var mouthFishGroup = new THREE.Group();
    mouthFishGroup.visible = false;
    for (var mfi = 0; mfi < 3; mfi++) {
      var mfm = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), brassAccentMat);
      mfm.scale.set(1.5, 0.8, 0.5);
      mouthFishGroup.add(mfm);
      ecosystemState.jumpingRiverFish.push({ mesh: mfm, phase: mfi * 2.0 });
    }
    root.add(mouthFishGroup);

    function propagateVillageEcosystem() {
      var rainCount = 0;
      ['fountain_water', 'farm_rain', 'waterwheel_rain', 'pasture_rain'].forEach(function (id) {
        if (districts[id] && districts[id].state === 'MIRACLE') {
          rainCount++;
        }
      });
      ecosystemState.rainDistrictCount = rainCount;
      // Step 1: 雨区画の成立数を参照して川と入り江の目標水位と流速を更新
      ecosystemState.targetRiverWaterLevel = -0.24 + rainCount * 0.075;
      ecosystemState.riverFlowSpeed = 0.12 + rainCount * 0.11;

      // Step 2: 川の水位閾値判定から港の満潮ステータスと河口の魚群活性へ伝播
      if (ecosystemState.targetRiverWaterLevel >= -0.10) {
        ecosystemState.harborTideState = 'HIGH_TIDE_ABUNDANT';
        mouthFishGroup.visible = true;
      } else {
        ecosystemState.harborTideState = 'NORMAL_TIDE';
        mouthFishGroup.visible = false;
      }
      return ecosystemState;
    }

    function applyDistrictState(districtId, mode) {
      var d = districts[districtId];
      if (!d) return null;
      d.state = mode; // 'MIRACLE' | 'SORRY' | 'NEUTRAL'
      d.miracleGroup.visible = (mode === 'MIRACLE');
      d.sorryGroup.visible = (mode === 'SORRY');

      if (districtId === 'farm_rain' && farmlandPlotMesh) {
        farmlandPlotMesh.material = (mode === 'MIRACLE') ? farmlandWetMat : farmlandDryMat;
      }

      d.villagers.forEach(function (v) {
        v.userData.animMode = (mode === 'MIRACLE') ? 'joy' : ((mode === 'SORRY') ? 'slapstick' : 'idle');
      });

      focusDistrictRing(districtId, mode === 'MIRACLE' ? 0xFFE066 : 0x82B4FF);
      propagateVillageEcosystem();
      return d;
    }

    function focusDistrictRing(districtId, hexColor) {
      var d = districts[districtId];
      if (!d) return;
      highlightRing.position.set(d.focusLocal.x, getTerrainHeight(d.focusLocal.x, d.focusLocal.z) + 0.12, d.focusLocal.z);
      highlightRingMat.color.setHex(hexColor || 0xFFE27A);
      highlightTimer = 1.0;
    }

    function getDistrictWorldPosition(districtId) {
      var d = districts[districtId];
      if (!d) return root.position.clone();
      return d.focusLocal.clone().add(root.position);
    }

    function triggerVillagerTapBounce() {
      allVillagers.forEach(function (v) {
        v.userData.tapBoost = 1.0;
      });
    }

    function resetAllDistricts() {
      Object.keys(districts).forEach(function (k) {
        var d = districts[k];
        d.state = 'NEUTRAL';
        d.miracleGroup.visible = false;
        d.sorryGroup.visible = false;
        d.villagers.forEach(function (v) {
          v.userData.animMode = 'idle';
          v.rotation.set(0, 0, 0);
        });
      });
      if (farmlandPlotMesh) {
        farmlandPlotMesh.material = farmlandDryMat;
      }
      highlightTimer = 0;
      highlightRingMat.opacity = 0;
      propagateVillageEcosystem();
    }

    function update(elapsed, dt) {
      // 水面のスクロールと水位補間＋港の船への浮力伝播
      riverMesh.position.y += (ecosystemState.targetRiverWaterLevel - riverMesh.position.y) * Math.min(1, dt * 3.5);
      bayMesh.position.y = riverMesh.position.y + 0.01;
      harborSailboat.position.y = bayMesh.position.y + 0.08 + Math.sin(elapsed * 1.8) * 0.03;
      harborFishingBoat.position.y = bayMesh.position.y + 0.06 + Math.cos(elapsed * 2.1) * 0.03;

      if (texLib.waterRipple && texLib.waterRipple.map) {
        texLib.waterRipple.map.offset.y -= dt * ecosystemState.riverFlowSpeed;
        texLib.waterRipple.bumpMap.offset.y -= dt * ecosystemState.riverFlowSpeed;
      }

      if (mouthFishGroup.visible) {
        ecosystemState.jumpingRiverFish.forEach(function (f, idx) {
          var a = (elapsed * 2.2 + f.phase) % Math.PI;
          f.mesh.position.set(2.5 + idx * 0.8, bayMesh.position.y + Math.sin(a) * 0.78, 4.2 + idx * 0.3);
        });
      }

      // 村人アニメーション（大喜びジャンプ／コミカルずっこけ揺れ／待機呼吸）
      for (var i = 0; i < allVillagers.length; i++) {
        var v = allVillagers[i];
        var boost = v.userData.tapBoost || 0;
        if (boost > 0) {
          v.userData.tapBoost = Math.max(0, boost - dt * 1.8);
        }
        if (v.userData.animMode === 'joy') {
          v.position.y = v.userData.baseY + Math.abs(Math.sin(elapsed * 5.2 + v.userData.phase)) * (0.28 + boost * 0.25);
          v.rotation.y += dt * 2.4;
          v.rotation.z = 0;
        } else if (v.userData.animMode === 'slapstick') {
          v.position.y = v.userData.baseY + boost * 0.2;
          v.rotation.z = Math.sin(elapsed * 4.0 + v.userData.phase) * 0.28;
          if (v.userData.hat) {
            v.userData.hat.position.y = 0.80 + Math.abs(Math.sin(elapsed * 4.0 + v.userData.phase)) * 0.16;
          }
        } else {
          v.position.y = v.userData.baseY + Math.sin(elapsed * 2.0 + v.userData.phase) * 0.03 + boost * 0.22;
          v.rotation.z = 0;
          if (v.userData.hat) v.userData.hat.position.y = 0.80;
        }
      }

      for (var j = 0; j < dynamicAnimators.length; j++) {
        dynamicAnimators[j](elapsed, dt);
      }

      if (highlightTimer > 0) {
        highlightTimer = Math.max(0, highlightTimer - dt * 0.65);
        highlightRingMat.opacity = Math.sin(highlightTimer * Math.PI) * 0.72;
        var hs = 1.0 + (1.0 - highlightTimer) * 0.35;
        highlightRing.scale.set(hs, 1, hs);
      }
    }

    return {
      group: root,
      districts: districts,
      ecosystemState: ecosystemState,
      applyDistrictState: applyDistrictState,
      focusDistrictRing: focusDistrictRing,
      getDistrictWorldPosition: getDistrictWorldPosition,
      triggerVillagerTapBounce: triggerVillagerTapBounce,
      propagateVillageEcosystem: propagateVillageEcosystem,
      resetAllDistricts: resetAllDistricts,
      update: update
    };
  }

  global.VillageModule = {
    createVillageWorld: createVillageWorld
  };
})(window);
