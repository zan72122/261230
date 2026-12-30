/**
 * js/models.js
 * 真の3Dジオメトリ＆素材別PBR/シェーダー拡張モジュール
 * - 素材ごとの光の返り方（鋼・真鍮の鋭いIBL環境反射、クリアコートガラスと発光液体メニスカス、
 *   池水面の深さ透過とフレネル鏡面反射、毛並みの起毛フレネル逆光リム、葉と花弁の薄膜透過光、
 *   立体積雲の銀縁散乱と雲底青灰陰影、樹皮・土・布・自然岩のマット誘電体凹凸）を明確に分離。
 * - 直径340m円形スカート地形（共通 getTerrainHeight / getTerrainNormal）に赤土エプロン・蛇行小道・
 *   最大 -0.58m 掘り下げた豆型池盆地・雲影ムラをワールド頂点カラーで焼き込み。
 * - 木枠・面取り縁石16個・真鍮係留ボラード4基・中央8芒星幾何学コンパス象嵌・2段階段を備えた立体発進デッキ。
 * - 浮遊円錐を完全撤去し、すべて地形に根を下ろした3パーツ立体野花群（110株・3色群落）、
 *   5枚束曲面草タフト（320束＝1,600ブレード）、水辺のガマ（18株）、木箱入りひまわり種燃料プロップと吹き流しを配置。
 * - 3樹種（枝分かれ5房広葉樹18本・4段スカラップ針葉樹20本・3房低木26株）×3奥行き帯の自然な森と、
 *   3形状自然岩クラスター（72個）、根張り付き年輪切り株（4基）、軒屋根・縦梁・暗い凹み扉/小窓付き風車小屋。
 * - 地平線基準の非線形空シェーダー（巻雲・太陽グロー・天の川星雲）、360度3重遠景山岳リング、
 *   開始画角の遠景入道雲バンク18個＋彫塑的積雲塊3種、節理岩盤＆曲木アーチ＆燕尾旗＆2段星見台座の頂上浮島。
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  // 決定論的ハッシュ＆3D簡易ノイズ（頂点変位・配置用）
  function hash1(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function hash3(x, y, z) {
    const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function noise3D(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    const fx = x - ix, fy = y - iy, fz = z - iz;
    const ux = fx * fx * (3.0 - 2.0 * fx);
    const uy = fy * fy * (3.0 - 2.0 * fy);
    const uz = fz * fz * (3.0 - 2.0 * fz);

    const n000 = hash3(ix, iy, iz);
    const n100 = hash3(ix + 1, iy, iz);
    const n010 = hash3(ix, iy + 1, iz);
    const n110 = hash3(ix + 1, iy + 1, iz);
    const n001 = hash3(ix, iy, iz + 1);
    const n101 = hash3(ix + 1, iy, iz + 1);
    const n011 = hash3(ix, iy + 1, iz + 1);
    const n111 = hash3(ix + 1, iy + 1, iz + 1);

    const nx00 = n000 + (n100 - n000) * ux;
    const nx10 = n010 + (n110 - n010) * ux;
    const nx01 = n001 + (n101 - n001) * ux;
    const nx11 = n011 + (n111 - n011) * ux;
    const nxy0 = nx00 + (nx10 - nx00) * uy;
    const nxy1 = nx01 + (nx11 - nx01) * uy;
    return nxy0 + (nxy1 - nxy0) * uz;
  }

  function fbm3D(x, y, z, octaves) {
    let sum = 0.0, amp = 0.5, freq = 1.0, norm = 0.0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise3D(x * freq, y * freq, z * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0.0, 1.0);
    return t * t * (3.0 - 2.0 * t);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  // 非インデックス BufferGeometry 同士の安全な合体ヘルパー（position, normal, uv を保持）
  function mergeGeometries(geoms) {
    const nonIndexed = [];
    let totalVerts = 0;
    for (let i = 0; i < geoms.length; i++) {
      const g = geoms[i].index ? geoms[i].toNonIndexed() : geoms[i];
      if (!g.attributes.normal) g.computeVertexNormals();
      nonIndexed.push(g);
      totalVerts += g.attributes.position.count;
    }

    const posArr = new Float32Array(totalVerts * 3);
    const normArr = new Float32Array(totalVerts * 3);
    const uvArr = new Float32Array(totalVerts * 2);

    let vOffset = 0;
    for (let i = 0; i < nonIndexed.length; i++) {
      const g = nonIndexed[i];
      const p = g.attributes.position;
      const n = g.attributes.normal;
      const u = g.attributes.uv;
      const count = p.count;

      for (let k = 0; k < count; k++) {
        const i3 = (vOffset + k) * 3;
        const i2 = (vOffset + k) * 2;
        posArr[i3] = p.getX(k);
        posArr[i3 + 1] = p.getY(k);
        posArr[i3 + 2] = p.getZ(k);

        normArr[i3] = n.getX(k);
        normArr[i3 + 1] = n.getY(k);
        normArr[i3 + 2] = n.getZ(k);

        if (u) {
          uvArr[i2] = u.getX(k);
          uvArr[i2 + 1] = u.getY(k);
        } else {
          uvArr[i2] = 0.5;
          uvArr[i2 + 1] = 0.5;
        }
      }
      vOffset += count;
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    return merged;
  }

  /**
   * Three.js r128 の非インデックス IcosahedronGeometry に対し、
   * 同一座標頂点をグループ化して同一変位を適用し、面積重み付き法線を溶接平均することで
   * 継ぎ目ゼロ・フラットポリゴン感ゼロの滑らかな有機塊ジオメトリを生成する。
   */
  function createWeldedSculptedIcosahedron(radius, detail, sculptFn, creaseBlend) {
    const geom = new THREE.IcosahedronGeometry(radius, detail);
    const pos = geom.attributes.position;
    const vCount = pos.count;
    const groups = new Map();
    const vertKeys = new Array(vCount);

    for (let i = 0; i < vCount; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const key = Math.round(x * 10000) + '_' + Math.round(y * 10000) + '_' + Math.round(z * 10000);
      vertKeys[i] = key;
      let bucket = groups.get(key);
      if (!bucket) {
        const pOut = sculptFn(x, y, z);
        bucket = { x: pOut.x, y: pOut.y, z: pOut.z, nx: 0, ny: 0, nz: 0 };
        groups.set(key, bucket);
      }
      pos.setXYZ(i, bucket.x, bucket.y, bucket.z);
    }

    // 三角形ごとの面法線を計算し、共有頂点バケットへ溶接加算
    const faceNormals = new Float32Array(vCount * 3);
    const vA = new THREE.Vector3(), vB = new THREE.Vector3(), vC = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();

    for (let i = 0; i < vCount; i += 3) {
      vA.fromBufferAttribute(pos, i);
      vB.fromBufferAttribute(pos, i + 1);
      vC.fromBufferAttribute(pos, i + 2);
      e1.subVectors(vB, vA);
      e2.subVectors(vC, vA);
      fn.crossVectors(e1, e2);

      for (let k = 0; k < 3; k++) {
        const b = groups.get(vertKeys[i + k]);
        b.nx += fn.x;
        b.ny += fn.y;
        b.nz += fn.z;
      }

      const fl = fn.length() || 1.0;
      for (let k = 0; k < 3; k++) {
        const idx3 = (i + k) * 3;
        faceNormals[idx3] = fn.x / fl;
        faceNormals[idx3 + 1] = fn.y / fl;
        faceNormals[idx3 + 2] = fn.z / fl;
      }
    }

    groups.forEach(function (b) {
      const len = Math.hypot(b.nx, b.ny, b.nz) || 1.0;
      b.nx /= len;
      b.ny /= len;
      b.nz /= len;
    });

    const normAttr = geom.attributes.normal;
    const cb = typeof creaseBlend === 'number' ? creaseBlend : 0.0;
    for (let i = 0; i < vCount; i++) {
      const b = groups.get(vertKeys[i]);
      if (cb > 0.0) {
        const idx3 = i * 3;
        const mx = lerp(b.nx, faceNormals[idx3], cb);
        const my = lerp(b.ny, faceNormals[idx3 + 1], cb);
        const mz = lerp(b.nz, faceNormals[idx3 + 2], cb);
        const ml = Math.hypot(mx, my, mz) || 1.0;
        normAttr.setXYZ(i, mx / ml, my / ml, mz / ml);
      } else {
        normAttr.setXYZ(i, b.nx, b.ny, b.nz);
      }
    }
    normAttr.needsUpdate = true;
    return geom;
  }

  // ===========================================================================
  // 共通地形高・池輪郭・小道距離・地形法線関数（全オブジェクトの厳密接地に使用）
  // ===========================================================================
  const POND_CENTER_X = -12.5;
  const POND_CENTER_Z = -7.5;

  function getPondRadiusAtAngle(theta) {
    return 6.2 + 1.1 * Math.sin(theta * 2.0 + 0.6) + 0.55 * Math.cos(theta * 3.0);
  }

  function getPondNormalizedDist(x, z) {
    const dx = x - POND_CENTER_X;
    const dz = z - POND_CENTER_Z;
    const r = Math.hypot(dx, dz);
    const theta = Math.atan2(dz, dx);
    return r / getPondRadiusAtAngle(theta);
  }

  const PATH_MAIN_PTS = [
    [2.8, 0.9],
    [4.4, -0.4],
    [5.8, -2.2],
    [7.2, -3.5],
    [9.8, -6.2],
    [12.4, -9.2],
    [14.1, -10.8]
  ];

  const PATH_POND_PTS = [
    [-2.9, 1.1],
    [-4.8, 2.2],
    [-6.3, 2.6],
    [-7.6, 0.2],
    [-8.0, -3.1]
  ];

  function distToPolyline2D(x, z, pts) {
    let best = 1e9;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0], az = pts[i][1];
      const bx = pts[i + 1][0], bz = pts[i + 1][1];
      const vx = bx - ax, vz = bz - az;
      const len2 = vx * vx + vz * vz || 1e-6;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / len2, 0.0, 1.0);
      const px = ax + vx * t;
      const pz = az + vz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < best) best = d;
    }
    return best;
  }

  function getMinPathDistance(x, z) {
    return Math.min(distToPolyline2D(x, z, PATH_MAIN_PTS), distToPolyline2D(x, z, PATH_POND_PTS));
  }

  function getTerrainHeight(x, z) {
    const dist = Math.hypot(x, z);

    // 1. 中央草原の緩やかな起伏（発進台 r<5.2 と風車足元は平坦に保つ）
    const padFlat = smoothstep(4.6, 9.5, dist);
    const wmDist = Math.hypot(x - 14.5, z - (-11.5));
    const wmFlat = smoothstep(2.6, 6.2, wmDist);
    const microMeadow = padFlat * wmFlat * (
      0.11 * Math.sin(x * 0.16 + 0.5) * Math.cos(z * 0.15 - 0.3)
    );

    // 2. 中景〜遠景の3D丘陵 (r = 17.5 .. 135m)
    const hillMask = smoothstep(17.5, 48.0, dist);
    const hills = hillMask * (
      3.5 +
      2.45 * Math.sin(x * 0.062) * Math.cos(z * 0.056) +
      1.85 * Math.cos(x * 0.034 + z * 0.041) +
      1.05 * Math.sin(x * 0.105 - z * 0.088)
    );

    // 3. 外周円形スカート (r > 126m)：第1山岳リングの裾へ滑らかにせり上げる
    const skirt = smoothstep(126.0, 168.0, dist) * 8.4;

    let h = microMeadow + hills + skirt;

    // 4. 豆型池の本物の掘り下げ盆地（中心 -0.58m、水面 y = 0.04m が uPond ≈ 1.0 で汀に接する）
    const uPond = getPondNormalizedDist(x, z);
    if (uPond < 1.24) {
      let basinY;
      if (uPond <= 1.0) {
        // 水底：中心 -0.58m から浅瀬の砂礫棚を経て岸辺 y = 0.04m へ上がる
        const shelf = Math.pow(Math.max(0.0, uPond), 1.65);
        basinY = lerp(-0.58, 0.04, shelf);
      } else {
        // 岸辺のわずかな土手 (+0.07m) から周囲地形へ滑らかに接続
        const bankT = (uPond - 1.0) / 0.24;
        basinY = 0.04 + Math.sin(bankT * Math.PI) * 0.035 * (1.0 - bankT);
      }
      const blendToGround = smoothstep(1.02, 1.24, uPond);
      h = lerp(basinY, h, blendToGround);
    }

    return h;
  }

  function getTerrainNormal(x, z, targetVec) {
    const out = targetVec || new THREE.Vector3();
    const eps = 0.25;
    const hL = getTerrainHeight(x - eps, z);
    const hR = getTerrainHeight(x + eps, z);
    const hD = getTerrainHeight(x, z - eps);
    const hU = getTerrainHeight(x, z + eps);
    out.set(hL - hR, 2.0 * eps, hD - hU).normalize();
    return out;
  }

  // ===========================================================================
  // 素材別PBRマテリアル＆シェーダー拡張構築
  // ===========================================================================
  function createMaterials(tex) {
    const mats = {};

    // シェーダー間で共有・同期するビュー空間の太陽ベクトル・上方向ベクトル
    const sharedLightingUniforms = {
      uSunDirView: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
      uUpDirView: { value: new THREE.Vector3(0.0, 1.0, 0.0) }
    };
    mats._sharedLightingUniforms = sharedLightingUniforms;

    // 01. 地面草原（ワールド頂点カラー併用・完全マット誘電体）
    mats.mat_ground_grass = new THREE.MeshStandardMaterial({
      name: 'mat_ground_grass',
      map: tex.grassSoil.map,
      bumpMap: tex.grassSoil.bumpMap,
      bumpScale: 0.18,
      roughnessMap: tex.grassSoil.roughnessMap,
      roughness: 0.91,
      metalness: 0.0,
      envMapIntensity: 0.28,
      vertexColors: true
    });

    // 02. 加工石畳・石積み（発進デッキ天板・縁石・風車石土台・頂上テラス）
    mats.mat_stone_masonry = new THREE.MeshStandardMaterial({
      name: 'mat_stone_masonry',
      map: tex.stone.map,
      bumpMap: tex.stone.bumpMap,
      bumpScale: 0.16,
      roughnessMap: tex.stone.roughnessMap,
      roughness: 0.80,
      metalness: 0.02,
      envMapIntensity: 0.32,
      vertexColors: false
    });

    // 03. 自然岩（層状節理・花崗岩粒子・苔パッチ、InstancedMesh.setColorAt 対応のため vertexColors: false）
    mats.mat_natural_rock = new THREE.MeshStandardMaterial({
      name: 'mat_natural_rock',
      map: tex.naturalRock.map,
      bumpMap: tex.naturalRock.bumpMap,
      bumpScale: 0.21,
      roughnessMap: tex.naturalRock.roughnessMap,
      roughness: 0.89,
      metalness: 0.0,
      envMapIntensity: 0.28,
      vertexColors: false
    });

    // 04. 樹皮（深い縦溝を持つマット誘電体）
    mats.mat_wood_bark = new THREE.MeshStandardMaterial({
      name: 'mat_wood_bark',
      map: tex.woodBark.map,
      bumpMap: tex.woodBark.bumpMap,
      bumpScale: 0.22,
      roughnessMap: tex.woodBark.roughnessMap,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.26
    });

    // 05. 加工木枠（発進台木枠・木箱・背負い板・風車梁・頂上曲木アーチ）
    mats.mat_wood_frame = new THREE.MeshStandardMaterial({
      name: 'mat_wood_frame',
      map: tex.woodCarved.map,
      bumpMap: tex.woodCarved.bumpMap,
      bumpScale: 0.10,
      roughnessMap: tex.woodCarved.roughnessMap,
      roughness: 0.68,
      metalness: 0.03,
      envMapIntensity: 0.34
    });

    // 06. 切り株・丸太断面（同心円年輪22重・心材/辺材・乾燥割れ目）
    mats.mat_wood_endgrain = new THREE.MeshStandardMaterial({
      name: 'mat_wood_endgrain',
      map: tex.woodEndGrain.map,
      bumpMap: tex.woodEndGrain.bumpMap,
      bumpScale: 0.15,
      roughnessMap: tex.woodEndGrain.roughnessMap,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.28
    });

    // 07. 織り布（ハーネス・風車羽根・吹き流し・燕尾タペストリー旗・緊急ハンカチ傘）
    mats.mat_fabric_strap = new THREE.MeshStandardMaterial({
      name: 'mat_fabric_strap',
      map: tex.fabric.map,
      bumpMap: tex.fabric.bumpMap,
      bumpScale: 0.14,
      roughnessMap: tex.fabric.roughnessMap,
      roughness: 0.88,
      metalness: 0.0,
      envMapIntensity: 0.28,
      side: THREE.DoubleSide
    });

    // 08. ブラッシュド鋼（鋭いIBL環境反射＋ノズル下端熱焼けテンパー）
    mats.mat_metal_steel = new THREE.MeshStandardMaterial({
      name: 'mat_metal_steel',
      map: tex.metalSteel.map,
      bumpMap: tex.metalSteel.bumpMap,
      bumpScale: 0.06,
      roughnessMap: tex.metalSteel.roughnessMap,
      roughness: 0.24,
      metalness: 0.88,
      envMapIntensity: 1.32
    });

    // 09. 研磨真鍮（高輝度環境反射）
    mats.mat_metal_brass = new THREE.MeshStandardMaterial({
      name: 'mat_metal_brass',
      map: tex.metalBrass.map,
      bumpMap: tex.metalBrass.bumpMap,
      bumpScale: 0.06,
      roughnessMap: tex.metalBrass.roughnessMap,
      roughness: 0.21,
      metalness: 0.90,
      envMapIntensity: 1.40
    });

    // 10. 煤色暗部コーン・建築凹み暗部（ノズル内壁・風車の奥まった扉＆小窓の暗部アンカー）
    mats.mat_nozzle_soot = new THREE.MeshStandardMaterial({
      name: 'mat_nozzle_soot',
      color: new THREE.Color(0x161922),
      bumpMap: tex.metalSteel.bumpMap,
      bumpScale: 0.05,
      roughnessMap: tex.metalSteel.roughnessMap,
      roughness: 0.85,
      metalness: 0.08,
      envMapIntensity: 0.16,
      side: THREE.DoubleSide
    });

    // 11. 池の水面（深さによる水底透過と視線角フレネル鏡面反射）
    mats.mat_water_pond = new THREE.MeshStandardMaterial({
      name: 'mat_water_pond',
      map: tex.water.map,
      bumpMap: tex.water.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.water.roughnessMap,
      roughness: 0.09,
      metalness: 0.12,
      envMapIntensity: 1.45,
      transparent: true,
      opacity: 0.82
    });
    mats.mat_water_pond.customProgramCacheKey = function () { return 'hamster_water_fresnel_v2'; };
    mats.mat_water_pond.onBeforeCompile = function (shader) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aWaterDepth;\nvarying float vWaterDepth;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterDepth = aWaterDepth;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWaterDepth;')
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 wViewDir = normalize( vViewPosition );',
            'float wFresnel = pow( 1.0 - clamp( dot( normal, wViewDir ), 0.0, 1.0 ), 2.8 );',
            'vec3 deepPondLinear = vec3( 0.005, 0.055, 0.078 ); // #0f424e',
            'vec3 skyReflectLinear = vec3( 0.42, 0.68, 0.92 );',
            'gl_FragColor.rgb = mix( gl_FragColor.rgb, deepPondLinear + gl_FragColor.rgb * 0.38, clamp( vWaterDepth * 0.72, 0.0, 0.78 ) );',
            'gl_FragColor.rgb += skyReflectLinear * wFresnel * 0.36;',
            'float shoreSoft = smoothstep( 0.0, 0.07, vWaterDepth );',
            'float depthOpacity = mix( 0.50, 0.94, clamp( vWaterDepth * 0.76 + wFresnel * 0.58, 0.0, 1.0 ) );',
            'gl_FragColor.a = depthOpacity * ( 0.32 + 0.68 * shoreSoft );',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 12 & 13. ハムスター毛並み（微細起毛バンプ＋かすめ角フレネル逆光リム）
    function attachFurRimShader(mat, keyName) {
      mat.customProgramCacheKey = function () { return keyName; };
      mat.onBeforeCompile = function (shader) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 furViewDir = normalize( vViewPosition );',
            'float furRim = pow( 1.0 - clamp( dot( normal, furViewDir ), 0.0, 1.0 ), 3.2 ) * 0.26;',
            'gl_FragColor.rgb += furRim * vec3( 1.0, 0.72, 0.36 );',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
      };
    }

    mats.mat_hamster_fur_gold = new THREE.MeshStandardMaterial({
      name: 'mat_hamster_fur_gold',
      map: tex.furGold.map,
      bumpMap: tex.furGold.bumpMap,
      bumpScale: 0.068,
      roughnessMap: tex.furGold.roughnessMap,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.32
    });
    attachFurRimShader(mats.mat_hamster_fur_gold, 'hamster_fur_gold_rim_v2');

    mats.mat_hamster_fur_cream = new THREE.MeshStandardMaterial({
      name: 'mat_hamster_fur_cream',
      map: tex.furCream.map,
      bumpMap: tex.furCream.bumpMap,
      bumpScale: 0.056,
      roughnessMap: tex.furCream.roughnessMap,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.32
    });
    attachFurRimShader(mats.mat_hamster_fur_cream, 'hamster_fur_cream_rim_v2');

    // 14. 瞳・口元（IBL空ハイライトを映す濡れた艶）
    mats.mat_hamster_feature = new THREE.MeshStandardMaterial({
      name: 'mat_hamster_feature',
      map: tex.feature.map,
      bumpMap: tex.feature.bumpMap,
      bumpScale: 0.015,
      roughnessMap: tex.feature.roughnessMap,
      roughness: 0.10,
      metalness: 0.06,
      envMapIntensity: 1.40
    });

    // 15. 伸縮燃料タンク外装クリアコートガラス（中央は透明で内部燃料が鮮明に見え、輪郭縁が鋭く反射）
    mats.mat_tank_glass = new THREE.MeshPhysicalMaterial({
      name: 'mat_tank_glass',
      map: tex.glass.map,
      roughnessMap: tex.glass.roughnessMap,
      roughness: 0.08,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.26,
      envMapIntensity: 1.55,
      depthWrite: false
    });

    // 16. 黄金液体燃料（自己発光＋メニスカス艶）
    mats.mat_fuel_liquid = new THREE.MeshStandardMaterial({
      name: 'mat_fuel_liquid',
      map: tex.liquid.map,
      bumpMap: tex.liquid.bumpMap,
      bumpScale: 0.04,
      roughnessMap: tex.liquid.roughnessMap,
      emissive: new THREE.Color(0xd97a10),
      emissiveMap: tex.liquid.map,
      emissiveIntensity: 0.65,
      roughness: 0.20,
      metalness: 0.10,
      envMapIntensity: 0.90
    });

    // 17. ひまわり種シェル外殻
    mats.mat_seed_shell = new THREE.MeshStandardMaterial({
      name: 'mat_seed_shell',
      map: tex.seedShell.map,
      bumpMap: tex.seedShell.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.seedShell.roughnessMap,
      roughness: 0.52,
      metalness: 0.05,
      envMapIntensity: 0.44
    });

    // 18. 草・木の葉（薄膜サブサーフェス太陽透過光、InstancedMesh.setColorAt 用に vertexColors: false）
    mats.mat_foliage_leaf = new THREE.MeshStandardMaterial({
      name: 'mat_foliage_leaf',
      map: tex.leaf.map,
      bumpMap: tex.leaf.bumpMap,
      bumpScale: 0.09,
      roughnessMap: tex.leaf.roughnessMap,
      roughness: 0.72,
      metalness: 0.0,
      envMapIntensity: 0.35,
      side: THREE.DoubleSide,
      vertexColors: false
    });
    mats.mat_foliage_leaf.customProgramCacheKey = function () { return 'hamster_foliage_sss_v2'; };
    mats.mat_foliage_leaf.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;')
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 leafViewDir = normalize( vViewPosition );',
            'float leafSss = pow( clamp( dot( -uSunDirView, leafViewDir ), 0.0, 1.0 ), 2.4 ) * 0.30 + clamp( dot( -normal, uSunDirView ), 0.0, 1.0 ) * 0.22;',
            'vec3 leafTransmit = vec3( 0.33, 0.76, 0.04 ) * ( 0.45 + 0.85 * diffuseColor.rgb ); // #9ce236',
            'gl_FragColor.rgb += leafSss * leafTransmit;',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 19. 花弁（みずみずしいクチクラ光沢＋暖橙サブサーフェス透過光、setColorAt 用に vertexColors: false）
    mats.mat_flower_petal = new THREE.MeshStandardMaterial({
      name: 'mat_flower_petal',
      map: tex.petal.map,
      bumpMap: tex.petal.bumpMap,
      bumpScale: 0.05,
      roughnessMap: tex.petal.roughnessMap,
      roughness: 0.52,
      metalness: 0.0,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide,
      vertexColors: false
    });
    mats.mat_flower_petal.customProgramCacheKey = function () { return 'hamster_petal_sss_v2'; };
    mats.mat_flower_petal.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;')
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 petalViewDir = normalize( vViewPosition );',
            'float petalSss = pow( clamp( dot( -uSunDirView, petalViewDir ), 0.0, 1.0 ), 2.4 ) * 0.30 + clamp( dot( -normal, uSunDirView ), 0.0, 1.0 ) * 0.22;',
            'gl_FragColor.rgb += petalSss * diffuseColor.rgb * vec3( 1.0, 0.48, 0.12 ); // #ffb85c',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 20. 彫塑的立体積雲（雲底の青灰セルフシャドウ #758eb4 と太陽方向のシルバーライニング縁散乱）
    mats.mat_cloud_puff = new THREE.MeshStandardMaterial({
      name: 'mat_cloud_puff',
      map: tex.cloud.map,
      bumpMap: tex.cloud.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.cloud.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.38
    });
    mats.mat_cloud_puff.customProgramCacheKey = function () { return 'hamster_cloud_silver_v2'; };
    mats.mat_cloud_puff.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
      shader.uniforms.uUpDirView = sharedLightingUniforms.uUpDirView;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;\nuniform vec3 uUpDirView;')
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 cViewDir = normalize( vViewPosition );',
            'float worldUpN = dot( normal, normalize( uUpDirView ) );',
            'float bellyMask = smoothstep( 0.32, -0.68, worldUpN );',
            'vec3 cloudBellyTint = vec3( 0.20, 0.30, 0.50 ); // #758eb4 リニア青灰陰影',
            'gl_FragColor.rgb *= mix( vec3( 1.0 ), cloudBellyTint, bellyMask * 0.72 );',
            'float sunForward = 0.45 + 0.55 * clamp( dot( -uSunDirView, cViewDir ), 0.0, 1.0 );',
            'float silverRim = pow( 1.0 - clamp( dot( normal, cViewDir ), 0.0, 1.0 ), 2.6 ) * 0.22 * sunForward;',
            'gl_FragColor.rgb += silverRim * vec3( 1.0, 0.96, 0.88 );',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 21. 星結晶
    mats.mat_star_crystal = new THREE.MeshStandardMaterial({
      name: 'mat_star_crystal',
      map: tex.star.map,
      bumpMap: tex.star.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.star.roughnessMap,
      emissive: new THREE.Color(0xc88a1e),
      emissiveMap: tex.star.map,
      emissiveIntensity: 0.52,
      roughness: 0.24,
      metalness: 0.42,
      envMapIntensity: 1.25
    });

    // 22. 月面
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

    // 23. ノズル奥の発光コア
    mats.mat_nozzle_core = new THREE.MeshStandardMaterial({
      name: 'mat_nozzle_core',
      map: tex.nozzleCore.map,
      emissive: new THREE.Color(0xff7b1c),
      emissiveMap: tex.nozzleCore.map,
      emissiveIntensity: 0.90,
      roughness: 0.30,
      metalness: 0.10
    });

    // 24. 360度3重遠景山並みリング（頂点シェーディング＋フォグ空気遠近）
    mats.mat_distant_mountain = new THREE.MeshStandardMaterial({
      name: 'mat_distant_mountain',
      bumpMap: tex.naturalRock.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.naturalRock.roughnessMap,
      roughness: 0.94,
      metalness: 0.0,
      envMapIntensity: 0.22,
      vertexColors: true
    });

    /**
     * 25. 乗算接触影AOデカール
     * Three.js r128 において任意の opacity (0..1) でも外縁白 (#ffffff) が完全に無色透明（乗算単位元 1.0）になる
     * 真のプリマルチプライド乗算ブレンド dst * mix(1.0, src, opacity) を適用（toneMapped:false, fog:false で四角境界を完全排除）。
     */
    mats.mat_contact_ao = new THREE.MeshBasicMaterial({
      name: 'mat_contact_ao',
      map: tex.contactAO.map,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      toneMapped: false,
      fog: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      premultipliedAlpha: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });

    // 26. 地平線基準の非線形大気カーブ＋上層巻雲＋太陽グロー＋天の川星雲スカイドーム
    mats.mat_sky_dome = new THREE.ShaderMaterial({
      name: 'mat_sky_dome',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x104596) },
        uMidColor: { value: new THREE.Color(0x3d95e0) },
        uBotColor: { value: new THREE.Color(0xcbe8f2) },
        uLowerHazeColor: { value: new THREE.Color(0x88b4c4) },
        uSunDir: { value: new THREE.Vector3(18.0, 21.0, 7.5).normalize() },
        uStarBlend: { value: 0.0 },
        uTime: { value: 0.0 }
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
        'uniform vec3 uLowerHazeColor;',
        'uniform vec3 uSunDir;',
        'uniform float uStarBlend;',
        'uniform float uTime;',
        'varying vec3 vDir;',
        '',
        'float hashSky(vec2 p) {',
        '  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);',
        '}',
        'float noiseSky(vec2 p) {',
        '  vec2 i = floor(p);',
        '  vec2 f = fract(p);',
        '  vec2 u = f * f * (3.0 - 2.0 * f);',
        '  return mix(mix(hashSky(i), hashSky(i + vec2(1.0, 0.0)), u.x),',
        '             mix(hashSky(i + vec2(0.0, 1.0)), hashSky(i + vec2(1.0, 1.0)), u.x), u.y);',
        '}',
        'float fbmSky(vec2 p) {',
        '  float s = 0.0; float a = 0.5;',
        '  for (int i = 0; i < 4; i++) {',
        '    s += a * noiseSky(p);',
        '    p = p * 2.07 + vec2(13.1, 7.7);',
        '    a *= 0.5;',
        '  }',
        '  return s;',
        '}',
        '',
        'void main() {',
        '  vec3 d = normalize(vDir);',
        '  vec3 col;',
        '  if (d.y >= 0.0) {',
        '    float h = pow(clamp(d.y, 0.0, 1.0), 0.52);',
        '    col = h < 0.38 ? mix(uBotColor, uMidColor, h / 0.38) : mix(uMidColor, uTopColor, (h - 0.38) / 0.62);',
        '  } else {',
        '    col = mix(uBotColor, uLowerHazeColor, clamp(-d.y * 3.0, 0.0, 1.0));',
        '  }',
        '',
        '  // 上層巻雲（シーラス：0.12 < d.y < 0.65）の繊細な筋',
        '  if (d.y > 0.06 && uStarBlend < 0.95) {',
        '    vec2 skyUV = d.xz / (d.y + 0.22);',
        '    float wisp = fbmSky(vec2(skyUV.x * 1.45 + uTime * 0.008, skyUV.y * 3.2 - skyUV.x * 0.55));',
        '    float wisp2 = fbmSky(vec2(skyUV.x * 2.9 - wisp * 1.4, skyUV.y * 5.6));',
        '    float cirrusBand = smoothstep(0.10, 0.24, d.y) * smoothstep(0.68, 0.36, d.y);',
        '    float cirrus = smoothstep(0.54, 0.84, wisp * 0.62 + wisp2 * 0.48) * cirrusBand;',
        '    col = mix(col, mix(vec3(0.92, 0.96, 1.0), uBotColor, 0.25), cirrus * 0.34 * (1.0 - uStarBlend));',
        '  }',
        '',
        '  // 太陽方向の大気ミー散乱グロー',
        '  float sunAmt = max(0.0, dot(d, normalize(uSunDir)));',
        '  vec3 sunGlow = vec3(1.0, 0.86, 0.58) * pow(sunAmt, 10.0) * 0.20 + vec3(1.0, 0.95, 0.82) * pow(sunAmt, 64.0) * 0.34;',
        '  col += sunGlow * (1.0 - uStarBlend * 0.78);',
        '',
        '  // 第3段階：背景天の川星雲グラデーションとプロシージャル微細星屑',
        '  if (uStarBlend > 0.01 && d.y > -0.05) {',
        '    float skyMask = smoothstep(-0.04, 0.16, d.y);',
        '    float mwAxis = exp(-pow((d.y - 0.48 + d.x * 0.36) * 3.2, 2.0));',
        '    float nebula = fbmSky(d.xz * 4.5 + vec2(d.y * 2.0, 3.1));',
        '    col += vec3(0.16, 0.13, 0.32) * mwAxis * nebula * uStarBlend * skyMask * 0.75;',
        '',
        '    vec2 starGrid = vec2(atan(d.z, d.x) * 46.0, asin(clamp(d.y, -1.0, 1.0)) * 92.0);',
        '    vec2 cell = floor(starGrid);',
        '    vec2 local = fract(starGrid) - 0.5;',
        '    float rnd = hashSky(cell);',
        '    if (rnd > 0.945) {',
        '      vec2 offset = vec2(hashSky(cell + 7.1) - 0.5, hashSky(cell + 19.3) - 0.5) * 0.56;',
        '      float dist = length(local - offset);',
        '      float twinkle = 0.72 + 0.28 * sin(uTime * 2.6 + rnd * 90.0);',
        '      float spark = smoothstep(0.16, 0.02, dist) * twinkle;',
        '      vec3 starTint = mix(vec3(0.78, 0.86, 1.0), vec3(1.0, 0.92, 0.74), fract(rnd * 31.7));',
        '      col += starTint * spark * uStarBlend * skyMask * 0.92;',
        '    }',
        '  }',
        '',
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

  // ひまわり種シェル共通ジオメトリ（空中燃料カプセル＆地上補給木箱プロップで共用）
  function createSunflowerSeedHuskGeometry() {
    const seedPts = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      const y = -0.44 + t * 0.88;
      const r = Math.max(0.002, Math.sin(t * Math.PI) * (0.30 - t * 0.08));
      seedPts.push(new THREE.Vector2(r, y));
    }
    return new THREE.LatheGeometry(seedPts, 24);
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
   * 主役ハムスター＋2連ジェットバックパック＋中央伸縮クリアコート燃料タンクのリグ構築
   */
  function buildHamsterRig(mats) {
    const root = new THREE.Group();
    const bodyTiltPivot = new THREE.Group();
    root.add(bodyTiltPivot);

    // 1. 洋梨型のぷっくり胴体
    const torsoPts = [];
    const steps = 26;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = -0.52 + t * 1.02;
      const sinP = Math.max(0.0, Math.sin(t * Math.PI));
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

    const bellyGeom = new THREE.SphereGeometry(0.41, 32, 24);
    const bellyMesh = new THREE.Mesh(bellyGeom, mats.mat_hamster_fur_cream);
    bellyMesh.scale.set(0.84, 0.96, 0.55);
    bellyMesh.position.set(0.0, -0.06, 0.24);
    bellyMesh.castShadow = true;
    bellyMesh.receiveShadow = false;
    bodyTiltPivot.add(bellyMesh);

    // 2. 頭部・頬袋・耳・瞳・鼻（重なり小パーツはシャドウアクネ防止のため receiveShadow = false）
    const headGroup = new THREE.Group();
    headGroup.position.set(0.0, 0.50, 0.04);
    bodyTiltPivot.add(headGroup);

    const headGeom = new THREE.SphereGeometry(0.40, 36, 28);
    const headMesh = new THREE.Mesh(headGeom, mats.mat_hamster_fur_gold);
    headMesh.scale.set(1.06, 0.96, 0.98);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headGroup.add(headMesh);

    const cheekGeom = new THREE.SphereGeometry(0.21, 28, 22);
    const leftCheek = new THREE.Mesh(cheekGeom, mats.mat_hamster_fur_cream);
    leftCheek.position.set(-0.24, -0.08, 0.19);
    leftCheek.castShadow = true;
    leftCheek.receiveShadow = false;
    headGroup.add(leftCheek);

    const rightCheek = new THREE.Mesh(cheekGeom, mats.mat_hamster_fur_cream);
    rightCheek.position.set(0.24, -0.08, 0.19);
    rightCheek.castShadow = true;
    rightCheek.receiveShadow = false;
    headGroup.add(rightCheek);

    const muzzleMesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 20), mats.mat_hamster_fur_cream);
    muzzleMesh.scale.set(1.15, 0.85, 0.90);
    muzzleMesh.position.set(0, -0.07, 0.31);
    muzzleMesh.castShadow = true;
    muzzleMesh.receiveShadow = false;
    headGroup.add(muzzleMesh);

    [-1, 1].forEach(function (side) {
      const earPivot = new THREE.Group();
      earPivot.position.set(side * 0.29, 0.29, -0.04);
      earPivot.rotation.z = -side * 0.36;
      earPivot.rotation.x = 0.15;

      const outerEar = new THREE.Mesh(new THREE.SphereGeometry(0.145, 24, 18), mats.mat_hamster_fur_gold);
      outerEar.scale.set(1.0, 1.12, 0.48);
      outerEar.castShadow = true;
      outerEar.receiveShadow = true;
      earPivot.add(outerEar);

      const innerEar = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 16), mats.mat_hamster_fur_cream);
      innerEar.scale.set(0.95, 1.05, 0.38);
      innerEar.position.z = 0.035;
      innerEar.castShadow = true;
      innerEar.receiveShadow = false;
      earPivot.add(innerEar);

      headGroup.add(earPivot);
    });

    const eyeGeom = new THREE.SphereGeometry(0.058, 24, 18);
    const glintGeom = new THREE.SphereGeometry(0.019, 14, 12);
    [-1, 1].forEach(function (side) {
      const eye = new THREE.Mesh(eyeGeom, mats.mat_hamster_feature);
      eye.position.set(side * 0.165, 0.07, 0.35);
      eye.receiveShadow = false;
      headGroup.add(eye);

      const glint = new THREE.Mesh(glintGeom, mats.mat_hamster_fur_cream);
      glint.position.set(side * 0.152, 0.09, 0.398);
      glint.receiveShadow = false;
      headGroup.add(glint);
    });

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.042, 20, 16), mats.mat_fabric_strap);
    nose.scale.set(1.2, 0.88, 0.9);
    nose.position.set(0.0, -0.015, 0.44);
    nose.castShadow = true;
    nose.receiveShadow = false;
    headGroup.add(nose);

    const smileCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.075, -0.085, 0.42),
      new THREE.Vector3(0.0, -0.115, 0.435),
      new THREE.Vector3(0.075, -0.085, 0.42)
    ]);
    const smileMesh = new THREE.Mesh(new THREE.TubeGeometry(smileCurve, 16, 0.012, 10, false), mats.mat_hamster_feature);
    smileMesh.receiveShadow = false;
    headGroup.add(smileMesh);

    // 3. 手・足・しっぽ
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

    // 4. 背負い織り布ハーネス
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

    // 5. ジェットバックパック（木製プレート＋熱焼け鋼ベルノズル＆煤色内壁コーン＋クリアコートガラス燃料タンク＆メニスカス）
    const backpackGroup = new THREE.Group();
    backpackGroup.position.set(0.0, 0.04, -0.44);
    bodyTiltPivot.add(backpackGroup);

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

    const jetPts = [
      new THREE.Vector2(0.185, -0.46),
      new THREE.Vector2(0.155, -0.35),
      new THREE.Vector2(0.105, -0.24),
      new THREE.Vector2(0.152, -0.15),
      new THREE.Vector2(0.162, 0.24),
      new THREE.Vector2(0.135, 0.34),
      new THREE.Vector2(0.075, 0.40),
      new THREE.Vector2(0.001, 0.42)
    ];
    const jetBodyGeom = new THREE.LatheGeometry(jetPts, 32);

    // 噴射口内壁の暗い煤色コーン（アイドル時にノズル奥を引き締まった暗部にする）
    const sootConeGeom = new THREE.CylinderGeometry(0.095, 0.178, 0.215, 28, 1, true);

    function createOneJetThruster(side) {
      const jg = new THREE.Group();
      jg.position.set(side * 0.44, -0.02, -0.11);
      jg.rotation.z = side * 0.05;

      const cylinder = new THREE.Mesh(jetBodyGeom, mats.mat_metal_steel);
      cylinder.castShadow = true;
      cylinder.receiveShadow = true;
      jg.add(cylinder);

      const sootLiner = new THREE.Mesh(sootConeGeom, mats.mat_nozzle_soot);
      sootLiner.position.y = -0.35;
      jg.add(sootLiner);

      [-0.08, 0.16].forEach(function (by) {
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.166, 0.024, 14, 28), mats.mat_metal_brass);
        band.rotation.x = Math.PI * 0.5;
        band.position.y = by;
        band.castShadow = true;
        jg.add(band);
      });

      const coreMat = mats.mat_nozzle_core.clone();
      coreMat.name = 'mat_nozzle_core';
      const coreDisc = new THREE.Mesh(new THREE.CircleGeometry(0.102, 24), coreMat);
      coreDisc.rotation.x = Math.PI * 0.5;
      coreDisc.position.y = -0.33;
      jg.add(coreDisc);

      const nozzleAnchor = new THREE.Object3D();
      nozzleAnchor.position.set(0, -0.49, 0);
      jg.add(nozzleAnchor);

      backpackGroup.add(jg);
      return { group: jg, coreMat: coreMat, anchor: nozzleAnchor };
    }

    const leftJet = createOneJetThruster(-1);
    const rightJet = createOneJetThruster(1);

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

    const liquidGeom = new THREE.CylinderGeometry(0.168, 0.168, 0.50, 28, 1);
    liquidGeom.translate(0, 0.25, 0);
    const liquidMesh = new THREE.Mesh(liquidGeom, mats.mat_fuel_liquid);
    liquidMesh.position.y = -0.25;
    tankRoot.add(liquidMesh);

    // 液面の縁が輝くメニスカスリング（TorusGeometry(0.168, 0.012, 10, 28)）
    const meniscusGeom = new THREE.TorusGeometry(0.168, 0.012, 10, 28);
    meniscusGeom.rotateX(Math.PI * 0.5);
    const meniscusMesh = new THREE.Mesh(meniscusGeom, mats.mat_fuel_liquid);
    meniscusMesh.position.y = 0.0;
    tankRoot.add(meniscusMesh);

    const glassShell = new THREE.Mesh(new THREE.CylinderGeometry(0.202, 0.202, 0.54, 32, 1), mats.mat_tank_glass);
    glassShell.renderOrder = 4;
    tankRoot.add(glassShell);

    [-1, 1].forEach(function (side) {
      const pipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.15, -0.20, -0.17),
        new THREE.Vector3(side * 0.28, -0.24, -0.16),
        new THREE.Vector3(side * 0.39, -0.16, -0.12)
      ]);
      const pipe = new THREE.Mesh(new THREE.TubeGeometry(pipeCurve, 14, 0.022, 10, false), mats.mat_metal_brass);
      backpackGroup.add(pipe);
    });

    // 6. 排他的到達状態メッシュ群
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

    const equippedCrown = buildCrownGroup(mats);
    equippedCrown.position.set(0, 0.84, 0.04);
    equippedCrown.visible = false;
    bodyTiltPivot.add(equippedCrown);

    // 7. 足元実寸（1.45 x 1.25）に絞った無彩色ウォーム乗算接触影AOデカール
    const shadowPlaneGeom = new THREE.PlaneGeometry(1.45, 1.25);
    shadowPlaneGeom.rotateX(-Math.PI * 0.5);
    const contactShadow = new THREE.Mesh(shadowPlaneGeom, mats.mat_contact_ao.clone());
    contactShadow.material.name = 'mat_contact_ao';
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
      meniscusMesh: meniscusMesh,
      dizzyStarsGroup: dizzyStarsGroup,
      parachuteGroup: parachuteGroup,
      equippedCrown: equippedCrown,
      contactShadow: contactShadow
    };
  }

  // ===========================================================================
  // 各種3Dプロップ・植生・積雲・遠景山岳ジオメトリビルダー群
  // ===========================================================================

  // 彫塑的な積雲塊ジオメトリ（IcosahedronGeometry(1.35, 5) ベース、底面フラット＆上部カリフラワー盛り上がり 3種）
  function createCumulusCloudGeometries() {
    const variants = [];
    for (let v = 0; v < 3; v++) {
      const seed = 10.5 + v * 17.3;
      const geom = createWeldedSculptedIcosahedron(1.35, 5, function (x, y, z) {
        const len = Math.hypot(x, y, z) || 1.0;
        const nx = x / len, ny = y / len, nz = z / len;
        const billow1 = fbm3D(nx * 2.1 + seed, ny * 2.1, nz * 2.1 - seed, 3);
        const billow2 = Math.abs(Math.sin(nx * 3.6 + seed) * Math.cos(nz * 3.3 - seed));
        const crownBoost = smoothstep(-0.15, 0.75, ny);
        const rScale = 0.88 + crownBoost * (0.28 * billow1 + 0.16 * billow2) + (1.0 - crownBoost) * 0.12 * billow1;

        let px = x * rScale * (1.12 + 0.08 * Math.sin(v * 2.1));
        let py = y * rScale;
        let pz = z * rScale * (1.04 + 0.08 * Math.cos(v * 1.7));

        // 雲底 (y < -0.25) を滑らかに平らな積雲ベースへ抑える
        if (py < -0.22) {
          py = -0.22 + (py + 0.22) * 0.26;
        }
        return { x: px, y: py, z: pz };
      }, 0.0);
      variants.push(geom);
    }
    return variants;
  }

  // 平面UV投影円柱（石畳デッキ天板や切り株天面で中心UV歪みをゼロにするヘルパー）
  function createPlanarTopCylinderGeometry(radiusTop, radiusBot, height, radialSegs, uvScale) {
    const geom = new THREE.CylinderGeometry(radiusTop, radiusBot, height, radialSegs, 1);
    const pos = geom.attributes.position;
    const norm = geom.attributes.normal;
    const uv = geom.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      if (norm.getY(i) > 0.7) {
        uv.setXY(i, pos.getX(i) * uvScale + 0.5, pos.getZ(i) * uvScale + 0.5);
      }
    }
    uv.needsUpdate = true;
    return geom;
  }

  // 複合3D発進デッキ（平面UV石畳天板 y=0.36 ＋ 面取り縁石16個 ＋ 加工木枠＆真鍮係留ボラード4基 ＋ 中央8芒星コンパス象嵌 ＋ 2段階段）
  function buildLaunchpadDeck(mats) {
    const g = new THREE.Group();

    // 1. 平面UV投影の石畳デッキ天板（半径 2.86m, 上面 y = 0.36m）
    const slabGeom = createPlanarTopCylinderGeometry(2.86, 2.98, 0.42, 48, 0.22);
    slabGeom.translate(0, 0.15, 0); // 上面 = 0.15 + 0.21 = 0.36m
    const slabMesh = new THREE.Mesh(slabGeom, mats.mat_stone_masonry);
    slabMesh.receiveShadow = true;
    slabMesh.castShadow = true;
    g.add(slabMesh);

    // 2. 面取り縁石リング16個（r = 2.82..3.34m、微細な高さ差と個体色差付き）
    const rIn = 2.80, rOut = 3.33;
    const halfSpan = (Math.PI / 16) * 0.93;
    const curbShape = new THREE.Shape();
    const arcSteps = 6;
    for (let s = 0; s <= arcSteps; s++) {
      const a = -halfSpan + (s / arcSteps) * halfSpan * 2.0;
      const x = Math.cos(a) * rOut;
      const y = Math.sin(a) * rOut;
      if (s === 0) curbShape.moveTo(x, y);
      else curbShape.lineTo(x, y);
    }
    for (let s = arcSteps; s >= 0; s--) {
      const a = -halfSpan + (s / arcSteps) * halfSpan * 2.0;
      curbShape.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
    }
    curbShape.closePath();

    const curbGeom = new THREE.ExtrudeGeometry(curbShape, {
      depth: 0.38,
      bevelEnabled: true,
      bevelThickness: 0.026,
      bevelSize: 0.024,
      bevelSegments: 3
    });
    curbGeom.rotateX(Math.PI * 0.5); // 上面が y ≈ 0.026 から下へ伸びる向きに調整
    // UVスケール適正化
    const cUv = curbGeom.attributes.uv;
    for (let i = 0; i < cUv.count; i++) {
      cUv.setXY(i, cUv.getX(i) * 0.28, cUv.getY(i) * 0.28);
    }

    const curbInst = new THREE.InstancedMesh(curbGeom, mats.mat_stone_masonry, 16);
    curbInst.castShadow = true;
    curbInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const cColor = new THREE.Color();
    for (let i = 0; i < 16; i++) {
      const ang = (i / 16) * Math.PI * 2.0;
      const topY = 0.345 + (hash1(i * 7.3) * 0.036); // y = 0.345..0.381m
      dummy.position.set(0, topY, 0);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      curbInst.setMatrixAt(i, dummy.matrix);

      const tone = 0.86 + hash1(i * 13.1) * 0.24;
      cColor.setRGB(tone * 1.03, tone, tone * 0.96);
      curbInst.setColorAt(i, cColor);
    }
    curbInst.instanceMatrix.needsUpdate = true;
    curbInst.instanceColor.needsUpdate = true;
    g.add(curbInst);

    // 3. 加工木材の外周土留めリング（r = 3.41m）と真鍮係留ボラード4基（45°, 135°, 225°, 315°）
    const timberRingGeom = new THREE.TorusGeometry(3.40, 0.13, 14, 48);
    timberRingGeom.rotateX(Math.PI * 0.5);
    const timberRing = new THREE.Mesh(timberRingGeom, mats.mat_wood_frame);
    timberRing.position.y = 0.17;
    timberRing.scale.set(1.0, 1.0, 1.55); // Torus回転後の縦断面厚み
    timberRing.castShadow = true;
    timberRing.receiveShadow = true;
    g.add(timberRing);

    for (let b = 0; b < 4; b++) {
      const ba = (b * 0.5 + 0.25) * Math.PI;
      const bx = Math.cos(ba) * 3.42;
      const bz = Math.sin(ba) * 3.42;
      const bollard = new THREE.Group();
      bollard.position.set(bx, 0.0, bz);
      bollard.rotation.y = -ba;

      const logPost = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.68, 16), mats.mat_wood_bark);
      logPost.position.y = 0.28;
      logPost.castShadow = true;
      logPost.receiveShadow = true;
      bollard.add(logPost);

      const postEnd = new THREE.Mesh(new THREE.CircleGeometry(0.158, 16), mats.mat_wood_endgrain);
      postEnd.rotation.x = -Math.PI * 0.5;
      postEnd.position.y = 0.622;
      postEnd.receiveShadow = true;
      bollard.add(postEnd);

      const brassCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.174, 0.178, 0.11, 18), mats.mat_metal_brass);
      brassCollar.position.y = 0.51;
      brassCollar.castShadow = true;
      bollard.add(brassCollar);

      const mooringRing = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.020, 10, 20), mats.mat_metal_brass);
      mooringRing.position.set(0.19, 0.46, 0.0);
      mooringRing.rotation.y = Math.PI * 0.5;
      mooringRing.rotation.x = 0.35;
      mooringRing.castShadow = true;
      bollard.add(mooringRing);

      g.add(bollard);
    }

    // 4. 中央の幾何学8芒星コンパス象嵌メダリオン（文字・記号ゼロ、純幾何学真鍮＆石象嵌 y = 0.362m）
    const medallion = new THREE.Group();
    medallion.position.y = 0.361;
    g.add(medallion);

    [1.92, 1.18, 0.44].forEach(function (rad, idx) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(rad, idx === 0 ? 0.032 : 0.024, 10, 48),
        mats.mat_metal_brass
      );
      ring.rotation.x = Math.PI * 0.5;
      ring.scale.z = 0.25;
      ring.receiveShadow = true;
      medallion.add(ring);
    });

    const rayShapeLong = new THREE.Shape();
    rayShapeLong.moveTo(0.0, 0.46);
    rayShapeLong.lineTo(0.17, 1.02);
    rayShapeLong.lineTo(0.0, 1.84);
    rayShapeLong.lineTo(-0.17, 1.02);
    rayShapeLong.closePath();
    const rayGeomLong = new THREE.ExtrudeGeometry(rayShapeLong, {
      depth: 0.010,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.006,
      bevelSegments: 2
    });
    rayGeomLong.rotateX(-Math.PI * 0.5);

    const rayShapeShort = new THREE.Shape();
    rayShapeShort.moveTo(0.0, 0.46);
    rayShapeShort.lineTo(0.13, 0.86);
    rayShapeShort.lineTo(0.0, 1.38);
    rayShapeShort.lineTo(-0.13, 0.86);
    rayShapeShort.closePath();
    const rayGeomShort = new THREE.ExtrudeGeometry(rayShapeShort, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.005,
      bevelSegments: 2
    });
    rayGeomShort.rotateX(-Math.PI * 0.5);

    for (let r = 0; r < 8; r++) {
      const ra = (r / 8) * Math.PI * 2.0;
      const isCardinal = r % 2 === 0;
      const rayMesh = new THREE.Mesh(
        isCardinal ? rayGeomLong : rayGeomShort,
        isCardinal ? mats.mat_metal_brass : mats.mat_wood_frame
      );
      rayMesh.rotation.y = ra;
      rayMesh.receiveShadow = true;
      medallion.add(rayMesh);
    }

    // 5. 正面右斜め（小道接続側）の2段石＆木枠ステップ階段（y = 0.12m, 0.24m）
    const stairGroup = new THREE.Group();
    stairGroup.rotation.y = -0.22;
    g.add(stairGroup);

    function createRoundedBoxStep(w, h, d, mat) {
      const sh = new THREE.Shape();
      const hw = w * 0.5, hd = d * 0.5, cr = 0.06;
      sh.moveTo(-hw + cr, -hd);
      sh.lineTo(hw - cr, -hd);
      sh.quadraticCurveTo(hw, -hd, hw, -hd + cr);
      sh.lineTo(hw, hd - cr);
      sh.quadraticCurveTo(hw, hd, hw - cr, hd);
      sh.lineTo(-hw + cr, hd);
      sh.quadraticCurveTo(-hw, hd, -hw, hd - cr);
      sh.lineTo(-hw, -hd + cr);
      sh.quadraticCurveTo(-hw, -hd, -hw + cr, -hd);
      const eg = new THREE.ExtrudeGeometry(sh, {
        depth: h,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.018,
        bevelSegments: 2
      });
      eg.rotateX(-Math.PI * 0.5);
      const m = new THREE.Mesh(eg, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    }

    const stepUpperStone = createRoundedBoxStep(1.24, 0.24, 0.54, mats.mat_stone_masonry);
    stepUpperStone.position.set(3.48, 0.0, 0.0);
    stepUpperStone.rotation.y = Math.PI * 0.5;
    stairGroup.add(stepUpperStone);

    const stepLowerStone = createRoundedBoxStep(1.36, 0.12, 0.52, mats.mat_stone_masonry);
    stepLowerStone.position.set(3.92, 0.0, 0.0);
    stepLowerStone.rotation.y = Math.PI * 0.5;
    stairGroup.add(stepLowerStone);

    [-0.68, 0.68].forEach(function (sideZ) {
      const railBeam = createRoundedBoxStep(0.14, 0.30, 1.05, mats.mat_wood_frame);
      railBeam.position.set(3.68, 0.0, sideZ);
      railBeam.rotation.y = Math.PI * 0.5;
      stairGroup.add(railBeam);
    });

    const launchpadAO = new THREE.Mesh(new THREE.PlaneGeometry(8.8, 8.8), mats.mat_contact_ao);
    launchpadAO.rotation.x = -Math.PI * 0.5;
    launchpadAO.position.y = 0.025;
    g.add(launchpadAO);

    return g;
  }

  // 3パーツ野花ジオメトリ（曲がり茎＋根元双葉 / 外向きに開いた6枚丸花弁 / 黄金花芯ドーム）
  function createWildflowerGeometries() {
    // (1) 曲がり茎＋根元の双葉
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.018, 0.11, 0.008),
      new THREE.Vector3(-0.012, 0.22, 0.016),
      new THREE.Vector3(0.0, 0.31, 0.022)
    ]);
    const stemGeom = new THREE.TubeGeometry(stemCurve, 10, 0.014, 7, false);

    const leafShape = new THREE.Shape();
    leafShape.moveTo(0.0, 0.0);
    leafShape.quadraticCurveTo(0.048, 0.04, 0.018, 0.14);
    leafShape.quadraticCurveTo(0.0, 0.165, -0.018, 0.14);
    leafShape.quadraticCurveTo(-0.048, 0.04, 0.0, 0.0);
    const basalLeafBase = new THREE.ExtrudeGeometry(leafShape, { depth: 0.006, bevelEnabled: false });

    const leaf1 = basalLeafBase.clone();
    leaf1.rotateX(0.92);
    leaf1.rotateY(0.35);
    leaf1.translate(0.008, 0.055, 0.005);

    const leaf2 = basalLeafBase.clone();
    leaf2.rotateX(0.98);
    leaf2.rotateY(Math.PI + 0.25);
    leaf2.translate(-0.008, 0.075, 0.006);

    const stemAndLeavesGeom = mergeGeometries([stemGeom, leaf1, leaf2]);

    // (2) 外へ68〜76度開いた6枚の丸みある独立花弁からなる花冠ジオメトリ
    const petalShape = new THREE.Shape();
    petalShape.moveTo(0.0, 0.018);
    petalShape.bezierCurveTo(0.052, 0.042, 0.064, 0.135, 0.0, 0.168);
    petalShape.bezierCurveTo(-0.064, 0.135, -0.052, 0.042, 0.0, 0.018);
    const onePetalBase = new THREE.ExtrudeGeometry(petalShape, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 1,
      curveSegments: 6
    });
    // 花弁UVを [0,1] 中心放射に正規化
    const pPos = onePetalBase.attributes.position;
    const pUv = onePetalBase.attributes.uv;
    for (let i = 0; i < pPos.count; i++) {
      const px = pPos.getX(i), py = pPos.getY(i);
      // わずかなスプーン状のカールを与える
      pPos.setZ(i, pPos.getZ(i) + Math.pow(py / 0.17, 2.0) * 0.022);
      pUv.setXY(i, 0.5 + px * 3.2, 0.5 + py * 2.6);
    }
    onePetalBase.computeVertexNormals();

    const petalParts = [];
    for (let k = 0; k < 6; k++) {
      const pg = onePetalBase.clone();
      pg.rotateX(1.24 + (k % 2) * 0.07); // 外向き約71〜75度展開
      pg.rotateY((k / 6) * Math.PI * 2.0);
      pg.translate(0.0, 0.312, 0.022);
      petalParts.push(pg);
    }
    const corollaGeom = mergeGeometries(petalParts);

    // (3) ぷっくりした黄金花芯ドーム
    const centerGeom = new THREE.SphereGeometry(0.050, 14, 10);
    centerGeom.scale(1.0, 0.66, 1.0);
    centerGeom.translate(0.0, 0.320, 0.022);

    return {
      stemGeom: stemAndLeavesGeom,
      corollaGeom: corollaGeom,
      centerGeom: centerGeom
    };
  }

  // 5枚の曲面草葉を束ねた立体草タフトジオメトリ（根元 UV.y=0 暗緑 〜 葉先 UV.y=1 明緑）
  function createGrassTuftGeometry() {
    const blades = [];
    for (let b = 0; b < 5; b++) {
      const azimuth = (b / 5) * Math.PI * 2.0 + (b % 2) * 0.28;
      const h = 0.38 + (b % 3) * 0.14 + (b === 2 ? 0.10 : 0.0);
      const wBase = 0.044 + (b % 2) * 0.010;
      const bend = 0.16 + (b % 3) * 0.07;
      const rOffset = 0.035 + (b % 2) * 0.02;

      const segs = 5;
      const positions = [];
      const uvs = [];
      const indices = [];

      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const w = wBase * (1.0 - Math.pow(t, 1.35) * 0.92);
        const forward = rOffset + Math.pow(t, 1.75) * bend;
        const y = t * h * (1.0 - 0.12 * t * t);

        const ca = Math.cos(azimuth), sa = Math.sin(azimuth);
        const tx = -sa, tz = ca;

        // 左右エッジ＋わずかなV字断面で立体的な陰影を作る
        const lx = ca * forward - tx * w;
        const lz = sa * forward - tz * w;
        const rx = ca * forward + tx * w;
        const rz = sa * forward + tz * w;

        positions.push(lx, y, lz);
        positions.push(rx, y, rz);
        uvs.push(0.15, 0.05 + t * 0.90);
        uvs.push(0.85, 0.05 + t * 0.90);

        if (s < segs) {
          const baseIdx = s * 2;
          indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
          indices.push(baseIdx + 1, baseIdx + 3, baseIdx + 2);
        }
      }

      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      bg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      bg.setIndex(indices);
      bg.computeVertexNormals();
      blades.push(bg);
    }
    return mergeGeometries(blades);
  }

  // 水辺のガマ（Cattail：細長い剣葉＋茎 と 茶色のガマの穂）
  function createCattailGeometries() {
    const leafParts = [];
    // 中央茎
    const stalk = new THREE.CylinderGeometry(0.016, 0.024, 1.28, 8);
    stalk.translate(0, 0.64, 0);
    leafParts.push(stalk);

    // 4枚の反り返る細長い水草葉
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2.0 + 0.3;
      const lh = 0.88 + (k % 2) * 0.24;
      const bend = 0.24 + (k % 3) * 0.08;
      const segs = 6;
      const pos = [], uvs = [], idx = [];
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const w = 0.036 * (1.0 - Math.pow(t, 1.5) * 0.90);
        const fwd = 0.03 + Math.pow(t, 1.8) * bend;
        const y = t * lh;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        pos.push(ca * fwd + sa * w, y, sa * fwd - ca * w);
        pos.push(ca * fwd - sa * w, y, sa * fwd + ca * w);
        uvs.push(0.2, 0.05 + t * 0.90, 0.8, 0.05 + t * 0.90);
        if (s < segs) {
          const bi = s * 2;
          idx.push(bi, bi + 1, bi + 2, bi + 1, bi + 3, bi + 2);
        }
      }
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      lg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      lg.setIndex(idx);
      lg.computeVertexNormals();
      leafParts.push(lg);
    }

    // ガマの茶色い丸穂（LatheGeometry でカプセル＋先端穂先を一体成形）
    const headPts = [
      new THREE.Vector2(0.002, 0.92),
      new THREE.Vector2(0.048, 0.95),
      new THREE.Vector2(0.052, 1.16),
      new THREE.Vector2(0.016, 1.20),
      new THREE.Vector2(0.004, 1.32)
    ];
    const headGeom = new THREE.LatheGeometry(headPts, 14);

    return {
      leafGeom: mergeGeometries(leafParts),
      headGeom: headGeom
    };
  }

  // 3樹種ジオメトリ（①枝分かれ5房広葉樹、②4段スカラップ針葉樹、③3房低木ブッシュ）
  function createTreeGeometries() {
    // 樹種① 枝分かれ広葉樹：根張りから途中で3本の枝に分かれる幹＋5つの高分割変位アイコサヘドロン樹冠
    const trunkCurveMain = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, 0.0, 0.0),
      new THREE.Vector3(0.05, 1.1, 0.02),
      new THREE.Vector3(-0.04, 2.2, -0.03),
      new THREE.Vector3(0.02, 3.0, 0.0)
    ]);
    const mainTrunk = new THREE.CylinderGeometry(0.24, 0.56, 2.45, 14, 4);
    const mtPos = mainTrunk.attributes.position;
    for (let i = 0; i < mtPos.count; i++) {
      const px = mtPos.getX(i), py = mtPos.getY(i) + 1.225, pz = mtPos.getZ(i);
      const ang = Math.atan2(pz, px);
      const flare = Math.max(0.0, 1.0 - py / 0.85);
      const buttress = 1.0 + 0.24 * flare * flare * Math.sin(ang * 5.0 + 0.7);
      const sway = Math.sin(py * 1.1) * 0.07;
      mtPos.setXYZ(i, px * buttress + sway, py, pz * buttress);
    }
    mainTrunk.computeVertexNormals();

    const branchSpecs = [
      [new THREE.Vector3(0.04, 2.05, 0.0), new THREE.Vector3(0.55, 2.68, 0.26), new THREE.Vector3(0.95, 3.25, 0.42)],
      [new THREE.Vector3(-0.03, 2.15, -0.02), new THREE.Vector3(-0.58, 2.75, 0.18), new THREE.Vector3(-0.96, 3.30, 0.30)],
      [new THREE.Vector3(0.0, 2.22, -0.04), new THREE.Vector3(0.12, 2.85, -0.52), new THREE.Vector3(0.20, 3.42, -0.88)]
    ];
    const trunkParts = [mainTrunk];
    for (let b = 0; b < branchSpecs.length; b++) {
      const bc = new THREE.CatmullRomCurve3(branchSpecs[b]);
      trunkParts.push(new THREE.TubeGeometry(bc, 10, 0.145, 9, false));
    }
    const broadleafTrunkGeom = mergeGeometries(trunkParts);

    const lobeConfigs = [
      { x: 0.0,   y: 4.05, z: 0.0,   r: 1.48, sx: 1.14, sy: 0.96, sz: 1.10, seed: 3.1 },
      { x: 1.08,  y: 3.42, z: 0.42,  r: 1.18, sx: 1.12, sy: 0.88, sz: 1.06, seed: 9.4 },
      { x: -1.06, y: 3.48, z: 0.32,  r: 1.22, sx: 1.10, sy: 0.90, sz: 1.08, seed: 15.7 },
      { x: 0.24,  y: 3.52, z: -0.96, r: 1.16, sx: 1.12, sy: 0.88, sz: 1.08, seed: 22.2 },
      { x: -0.22, y: 3.36, z: 0.92,  r: 1.08, sx: 1.14, sy: 0.85, sz: 1.02, seed: 28.9 }
    ];
    const crownLobes = lobeConfigs.map(function (cfg) {
      const lg = createWeldedSculptedIcosahedron(cfg.r, 4, function (x, y, z) {
        const len = Math.hypot(x, y, z) || 1.0;
        const nx = x / len, ny = y / len, nz = z / len;
        const n = fbm3D(nx * 2.3 + cfg.seed, ny * 2.3, nz * 2.3 - cfg.seed, 3);
        const disp = 0.86 + n * 0.32;
        return {
          x: x * disp * cfg.sx + cfg.x,
          y: y * disp * cfg.sy + cfg.y,
          z: z * disp * cfg.sz + cfg.z
        };
      }, 0.0);
      // 樹冠下部が暗緑・上部が陽当たり明緑になるよう UV.y を高さに連動補正
      const lPos = lg.attributes.position;
      const lUv = lg.attributes.uv;
      for (let i = 0; i < lPos.count; i++) {
        const hNorm = clamp((lPos.getY(i) - 2.3) / 3.2, 0.08, 0.95);
        lUv.setY(i, hNorm);
      }
      return lg;
    });
    const broadleafCrownGeom = mergeGeometries(crownLobes);

    // 樹種② 4段スカラップ針葉樹：幹 ＋ 下段ほど広く波裾がわずかに反り返る4段コーン樹冠（段裏に深い段差影）
    const coniferTrunkGeom = new THREE.CylinderGeometry(0.14, 0.36, 2.4, 12);
    coniferTrunkGeom.translate(0, 1.2, 0);

    const tierSpecs = [
      { yBot: 1.15, yTop: 2.85, rMax: 1.88, waves: 7, phase: 0.0 },
      { yBot: 2.25, yTop: 3.95, rMax: 1.54, waves: 7, phase: 0.45 },
      { yBot: 3.30, yTop: 4.95, rMax: 1.18, waves: 6, phase: 0.90 },
      { yBot: 4.30, yTop: 6.05, rMax: 0.82, waves: 6, phase: 1.35 }
    ];
    const coniferTiers = tierSpecs.map(function (ts) {
      const h = ts.yTop - ts.yBot;
      const cg = new THREE.CylinderGeometry(0.05, ts.rMax, h, 35, 6, false);
      const cp = cg.attributes.position;
      const cu = cg.attributes.uv;
      for (let i = 0; i < cp.count; i++) {
        const vx = cp.getX(i), vy = cp.getY(i), vz = cp.getZ(i);
        const uNorm = clamp((vy + h * 0.5) / h, 0.0, 1.0); // 0(裾) .. 1(頂)
        const ang = Math.atan2(vz, vx);
        const rad = Math.hypot(vx, vz);

        if (rad > 0.02) {
          // 波打つ7枚スカラップ裾＋先端の優美な反り返りフレア
          const scallop = 1.0 + 0.14 * (1.0 - uNorm * 0.7) * Math.sin(ang * ts.waves + ts.phase);
          const flareCurve = Math.pow(Math.max(0.0, 1.0 - uNorm), 1.18) / Math.max(0.08, 1.0 - uNorm);
          const rMul = scallop * clamp(flareCurve, 0.78, 1.18);
          const droopY = -0.14 * (1.0 - uNorm) * (0.5 + 0.5 * Math.sin(ang * ts.waves + ts.phase));
          cp.setXYZ(i, vx * rMul, ts.yBot + uNorm * h + droopY, vz * rMul);
        } else {
          // 底面中心を少し上へ凹ませて各段の下裏に暗い段差影を作る
          const recess = vy < 0 ? 0.24 : 0.0;
          cp.setXYZ(i, vx, ts.yBot + uNorm * h + recess, vz);
        }
        cu.setY(i, clamp(0.10 + uNorm * 0.78, 0.06, 0.92));
      }
      cg.computeVertexNormals();
      return cg;
    });
    const coniferCrownGeom = mergeGeometries(coniferTiers);

    // 樹種③ 3房の低木ブッシュ（高さ 0.7〜1.3m）
    const bushSpecs = [
      { x: 0.0,   y: 0.54, z: 0.0,  r: 0.58, sx: 1.18, sy: 0.88, sz: 1.12, seed: 41.2 },
      { x: 0.42,  y: 0.40, z: 0.22, r: 0.46, sx: 1.14, sy: 0.82, sz: 1.08, seed: 47.8 },
      { x: -0.38, y: 0.42, z: -0.18, r: 0.48, sx: 1.12, sy: 0.84, sz: 1.14, seed: 53.5 }
    ];
    const bushLobes = bushSpecs.map(function (bs) {
      const bg = createWeldedSculptedIcosahedron(bs.r, 3, function (x, y, z) {
        const len = Math.hypot(x, y, z) || 1.0;
        const n = fbm3D((x / len) * 2.5 + bs.seed, (y / len) * 2.5, (z / len) * 2.5, 3);
        const d = 0.85 + n * 0.30;
        let py = y * d * bs.sy + bs.y;
        if (py < 0.02) py = 0.02 + (py - 0.02) * 0.25;
        return { x: x * d * bs.sx + bs.x, y: py, z: z * d * bs.sz + bs.z };
      }, 0.0);
      const bPos = bg.attributes.position;
      const bUv = bg.attributes.uv;
      for (let i = 0; i < bPos.count; i++) {
        bUv.setY(i, clamp(bPos.getY(i) / 1.05, 0.08, 0.94));
      }
      return bg;
    });
    const bushGeom = mergeGeometries(bushLobes);

    return {
      broadleafTrunkGeom: broadleafTrunkGeom,
      broadleafCrownGeom: broadleafCrownGeom,
      coniferTrunkGeom: coniferTrunkGeom,
      coniferCrownGeom: coniferCrownGeom,
      bushGeom: bushGeom
    };
  }

  // 3種類の自然岩ジオメトリ（IcosahedronGeometry(0.55, 4) ＋ 平面スライス減衰による層状角張りと平坦底面）
  function createNaturalRockGeometries() {
    const configs = [
      // ① 池の縁の扁平な川石
      {
        sx: 1.28, sy: 0.64, sz: 1.06, seed: 61.3, crease: 0.22,
        planes: [[0.2, 0.92, 0.15, 0.32], [-0.4, 0.78, -0.35, 0.36]]
      },
      // ② 草原の層状露頭岩（角張った節理ファセット）
      {
        sx: 1.12, sy: 0.92, sz: 0.96, seed: 73.9, crease: 0.48,
        planes: [[0.62, 0.68, 0.38, 0.36], [-0.72, 0.58, 0.36, 0.35], [0.12, 0.85, -0.52, 0.38]]
      },
      // ③ 小道脇・切り株脇の苔むした小石
      {
        sx: 1.05, sy: 0.76, sz: 0.94, seed: 89.1, crease: 0.32,
        planes: [[-0.32, 0.86, 0.40, 0.36], [0.55, 0.65, -0.52, 0.38]]
      }
    ];

    return configs.map(function (cfg) {
      return createWeldedSculptedIcosahedron(0.55, 4, function (x, y, z) {
        const len = Math.hypot(x, y, z) || 1.0;
        const nx = x / len, ny = y / len, nz = z / len;
        const fbm = fbm3D(nx * 2.4 + cfg.seed, ny * 2.8, nz * 2.4 - cfg.seed, 3);
        const strataStep = Math.sin((ny * 5.0 + fbm * 1.4) * Math.PI) * 0.045;
        const scale = 0.86 + fbm * 0.30 + strataStep;

        let px = x * scale * cfg.sx;
        let py = y * scale * cfg.sy;
        let pz = z * scale * cfg.sz;

        // 平面スライス減衰（自然な節理ファセット面を作る）
        for (let p = 0; p < cfg.planes.length; p++) {
          const pl = cfg.planes[p];
          const plLen = Math.hypot(pl[0], pl[1], pl[2]) || 1.0;
          const ux = pl[0] / plLen, uy = pl[1] / plLen, uz = pl[2] / plLen;
          const dotP = px * ux + py * uy + pz * uz;
          if (dotP > pl[3]) {
            const excess = (dotP - pl[3]) * 0.72;
            px -= ux * excess;
            py -= uy * excess;
            pz -= uz * excess;
          }
        }

        // 底面を平坦化して地面へ安定して半埋め込みできるようにする
        if (py < -0.22) {
          py = -0.22 + (py + 0.22) * 0.20;
        }
        return { x: px, y: py, z: pz };
      }, cfg.crease);
    });
  }

  // 非対称な根張り（バットレス）を持つ切り株ジオメトリ
  function createButtressedStumpBarkGeometry(seed, lobeCount) {
    const radialSegs = 36;
    const heightSegs = 12;
    const h = 1.24;
    const geom = new THREE.CylinderGeometry(0.88, 1.38, h, radialSegs, heightSegs, true);
    geom.translate(0, h * 0.5, 0);

    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      const t = clamp(vy / h, 0.0, 1.0);
      const theta = Math.atan2(vz, vx);
      const baseR = Math.hypot(vx, vz);

      const rootFlare = Math.pow(1.0 - t, 1.85);
      const buttress = 1.0 + (0.24 * Math.sin(theta * lobeCount + seed) + 0.09 * Math.cos(theta * (lobeCount + 2) - seed * 1.4)) * rootFlare;
      const barkRipple = 1.0 + 0.028 * Math.sin(theta * 15.0 + vy * 3.0 + seed);
      const taperCurve = 0.88 + 0.14 * Math.pow(1.0 - t, 0.8);
      const newR = baseR * buttress * barkRipple * (t > 0.92 ? 0.97 : 1.0) * (taperCurve / 0.96);

      pos.setXYZ(i, Math.cos(theta) * newR, vy, Math.sin(theta) * newR);
    }
    geom.computeVertexNormals();
    return geom;
  }

  // 切り株上端の根張り輪郭と一致する平面UV年輪天板ジオメトリ
  function createStumpTopCapGeometry(seed, lobeCount) {
    const segs = 36;
    const shape = new THREE.Shape();
    for (let i = 0; i <= segs; i++) {
      const theta = (i / segs) * Math.PI * 2.0;
      const barkRipple = 1.0 + 0.028 * Math.sin(theta * 15.0 + 1.24 * 3.0 + seed);
      const r = 0.88 * barkRipple * 0.97 * (0.88 / 0.96);
      const px = Math.cos(theta) * r;
      const py = Math.sin(theta) * r;
      if (i === 0) shape.moveTo(px, py);
      else shape.lineTo(px, py);
    }
    const geom = new THREE.ShapeGeometry(shape);
    geom.rotateX(-Math.PI * 0.5);
    const pos = geom.attributes.position;
    const uv = geom.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, 0.5 + pos.getX(i) / 1.72, 0.5 + pos.getZ(i) / 1.72);
    }
    uv.needsUpdate = true;
    return geom;
  }

  // 補給木箱（ひまわり種燃料シェル入り）構築ヘルパー
  function buildFuelSupplyCrate(mats, seedHuskGeom, seedCount) {
    const crate = new THREE.Group();
    const w = 0.86, h = 0.54, d = 0.68;

    // 外枠板壁4枚＋底板
    const wallGeoms = [];
    const frontWall = new THREE.BoxGeometry(w, h, 0.06);
    frontWall.translate(0, h * 0.5, d * 0.5 - 0.03);
    const backWall = new THREE.BoxGeometry(w, h, 0.06);
    backWall.translate(0, h * 0.5, -d * 0.5 + 0.03);
    const leftWall = new THREE.BoxGeometry(0.06, h, d - 0.12);
    leftWall.translate(-w * 0.5 + 0.03, h * 0.5, 0);
    const rightWall = new THREE.BoxGeometry(0.06, h, d - 0.12);
    rightWall.translate(w * 0.5 - 0.03, h * 0.5, 0);
    const bottomBoard = new THREE.BoxGeometry(w - 0.08, 0.18, d - 0.08);
    bottomBoard.translate(0, 0.14, 0);
    wallGeoms.push(frontWall, backWall, leftWall, rightWall, bottomBoard);

    // 四隅の木柱
    [-1, 1].forEach(function (sx) {
      [-1, 1].forEach(function (sz) {
        const post = new THREE.BoxGeometry(0.09, h + 0.05, 0.09);
        post.translate(sx * (w * 0.5 - 0.025), (h + 0.05) * 0.5, sz * (d * 0.5 - 0.025));
        wallGeoms.push(post);
      });
    });

    const crateWoodMesh = new THREE.Mesh(mergeGeometries(wallGeoms), mats.mat_wood_frame);
    crateWoodMesh.castShadow = true;
    crateWoodMesh.receiveShadow = true;
    crate.add(crateWoodMesh);

    // 真鍮タガ（上下2本の金具ベルト）
    [0.14, 0.42].forEach(function (by) {
      const bandFront = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.045, d + 0.04), mats.mat_metal_brass);
      bandFront.position.y = by;
      bandFront.castShadow = true;
      crate.add(bandFront);
    });

    // 箱の中に収められた縞模様ひまわり種燃料プロップ（2〜3個）
    const offsets = [
      { x: -0.18, y: 0.46, z: 0.05, rx: 0.28, ry: 0.4, rz: 0.32 },
      { x: 0.16,  y: 0.48, z: -0.06, rx: -0.22, ry: -0.5, rz: -0.28 },
      { x: 0.01,  y: 0.44, z: 0.14, rx: 0.42, ry: 1.1, rz: -0.15 }
    ];
    for (let s = 0; s < seedCount; s++) {
      const o = offsets[s];
      const seedProp = new THREE.Group();
      seedProp.position.set(o.x, o.y, o.z);
      seedProp.rotation.set(o.rx, o.ry, o.rz);
      seedProp.scale.setScalar(0.66);

      const husk = new THREE.Mesh(seedHuskGeom, mats.mat_seed_shell);
      husk.scale.set(1.0, 1.0, 0.74);
      husk.castShadow = true;
      seedProp.add(husk);

      const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.028, 10, 18), mats.mat_metal_brass);
      capRing.rotation.x = Math.PI * 0.5;
      capRing.position.y = 0.36;
      seedProp.add(capRing);

      const glowTip = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), mats.mat_fuel_liquid);
      glowTip.position.set(0, 0.24, 0.08);
      seedProp.add(glowTip);

      crate.add(seedProp);
    }

    const crateAO = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 1.45), mats.mat_contact_ao);
    crateAO.rotation.x = -Math.PI * 0.5;
    crateAO.position.y = 0.018;
    crate.add(crateAO);

    return crate;
  }

  // 風で揺れる赤い吹き流し風見（ウィンドソックポール 高さ 2.4m）
  function buildWindsockPole(mats) {
    const root = new THREE.Group();

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.072, 2.42, 12), mats.mat_wood_frame);
    pole.position.y = 1.21;
    pole.castShadow = true;
    pole.receiveShadow = true;
    root.add(pole);

    const baseStone = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.18, 14), mats.mat_stone_masonry);
    baseStone.position.y = 0.09;
    baseStone.castShadow = true;
    baseStone.receiveShadow = true;
    root.add(baseStone);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 12), mats.mat_metal_brass);
    finial.position.y = 2.46;
    finial.castShadow = true;
    root.add(finial);

    const swivelPivot = new THREE.Group();
    swivelPivot.position.set(0, 2.30, 0);
    root.add(swivelPivot);

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.22, 8), mats.mat_metal_brass);
    arm.rotation.z = Math.PI * 0.5;
    arm.position.x = 0.11;
    swivelPivot.add(arm);

    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.018, 10, 20), mats.mat_metal_brass);
    hoop.rotation.y = Math.PI * 0.5;
    hoop.position.x = 0.22;
    swivelPivot.add(hoop);

    // 3節連結の布製吹き流しコーン（main.js で関節ごとに風になびかせる）
    const sockSegments = [];
    let parentPivot = swivelPivot;
    const radii = [0.148, 0.122, 0.094, 0.064];
    const segLen = 0.30;
    for (let i = 0; i < 3; i++) {
      const segPivot = new THREE.Group();
      segPivot.position.x = i === 0 ? 0.22 : segLen * 0.94;
      parentPivot.add(segPivot);

      const coneGeom = new THREE.CylinderGeometry(radii[i + 1], radii[i], segLen, 16, 1, true);
      coneGeom.rotateZ(-Math.PI * 0.5);
      coneGeom.translate(segLen * 0.5, 0, 0);
      const coneMesh = new THREE.Mesh(coneGeom, mats.mat_fabric_strap);
      coneMesh.castShadow = true;
      segPivot.add(coneMesh);

      if (i < 2) {
        const stitchRing = new THREE.Mesh(new THREE.TorusGeometry(radii[i + 1], 0.011, 8, 16), mats.mat_metal_brass);
        stitchRing.rotation.y = Math.PI * 0.5;
        stitchRing.position.x = segLen;
        segPivot.add(stitchRing);
      }

      sockSegments.push(segPivot);
      parentPivot = segPivot;
    }

    const ao = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), mats.mat_contact_ao);
    ao.rotation.x = -Math.PI * 0.5;
    ao.position.y = 0.018;
    root.add(ao);

    return { root: root, swivelPivot: swivelPivot, sockSegments: sockSegments };
  }

  // 360度を取り囲む遠景山岳リングメッシュ生成（立体厚み・稜線陰影頂点カラー付き）
  function buildMountainRingMesh(cfg, mats) {
    const segs = cfg.segments || 96;
    const rings = 5; // 内側裾 -> 主稜線 -> 外側斜面
    const positions = [];
    const colors = [];
    const uvs = [];
    const indices = [];

    const baseCol = new THREE.Color(cfg.baseHex);
    const shadowCol = new THREE.Color(cfg.shadowHex);
    const hazeCol = new THREE.Color(cfg.hazeHex);
    const snowCol = cfg.snowHex ? new THREE.Color(cfg.snowHex) : null;
    const workCol = new THREE.Color();
    const sunDirXZ = new THREE.Vector2(18.0, 7.5).normalize();

    // 各角度の稜線高さを事前計算
    const ridgeHeights = new Float32Array(segs + 1);
    for (let s = 0; s <= segs; s++) {
      const iWrap = s % segs;
      const theta = (iWrap / segs) * Math.PI * 2.0;
      const wave1 = 0.5 + 0.5 * Math.sin(theta * 5.0 + cfg.seed);
      const wave2 = 0.5 + 0.5 * Math.cos(theta * 9.0 - cfg.seed * 1.7);
      const wave3 = 0.5 + 0.5 * Math.sin(theta * 17.0 + cfg.seed * 2.9);
      const ridge = Math.pow(wave1 * 0.52 + wave2 * 0.32 + wave3 * 0.16, 1.25);
      ridgeHeights[s] = lerp(cfg.minH, cfg.maxH, ridge);
    }

    // 半径オフセット率と高さ率（内側山裾から稜線ピークを経て外側へ落ちる立体山脈断面）
    const rOffsets = [-cfg.width * 0.55, -cfg.width * 0.24, 0.0, cfg.width * 0.22, cfg.width * 0.50];
    const hRatios = [-0.15, 0.52, 1.0, 0.58, -0.20];

    for (let r = 0; r < rings; r++) {
      for (let s = 0; s <= segs; s++) {
        const theta = ((s % segs) / segs) * Math.PI * 2.0;
        const peakH = ridgeHeights[s];
        const prevH = ridgeHeights[(s - 1 + segs) % segs];
        const nextH = ridgeHeights[(s + 1) % segs];

        const spurJitter = (r === 1 ? 1.0 : 0.0) * Math.sin(theta * 23.0 + cfg.seed) * (cfg.width * 0.08);
        const rad = cfg.radius + rOffsets[r] + spurJitter;
        const y = hRatios[r] < 0 ? cfg.baseY : lerp(cfg.baseY, peakH, hRatios[r]);

        const px = Math.cos(theta) * rad;
        const pz = Math.sin(theta) * rad;
        positions.push(px, y, pz);
        uvs.push((s / segs) * 18.0, clamp((y - cfg.baseY) / Math.max(1.0, cfg.maxH), 0.0, 1.0) * 2.5);

        // 太陽に対する斜面方位（接線方向の傾き＋内外斜面向き）から立体的な陽当たりと谷影を焼き込む
        const tangX = -Math.sin(theta), tangZ = Math.cos(theta);
        const slopeAlong = (prevH - nextH) * 0.14;
        const radialSign = r <= 2 ? -1.0 : 1.0;
        const nx = Math.cos(theta) * radialSign * 0.65 + tangX * slopeAlong;
        const nz = Math.sin(theta) * radialSign * 0.65 + tangZ * slopeAlong;
        const nLen = Math.hypot(nx, nz) || 1.0;
        const sunFacing = clamp((nx / nLen) * sunDirXZ.x + (nz / nLen) * sunDirXZ.y, -1.0, 1.0);
        const litFactor = clamp(0.50 + sunFacing * 0.45, 0.08, 1.0);

        workCol.copy(shadowCol).lerp(baseCol, litFactor);

        // 上部冠雪・岩稜ニュアンス
        const altNorm = clamp(y / cfg.maxH, 0.0, 1.0);
        if (snowCol && altNorm > 0.66) {
          const snowAmt = smoothstep(0.66, 0.94, altNorm) * (0.45 + 0.55 * litFactor);
          workCol.lerp(snowCol, snowAmt * 0.78);
        }

        // 山裾の大気霞ブレンド
        const baseHaze = smoothstep(cfg.minH * 0.55, cfg.baseY + 2.0, y);
        workCol.lerp(hazeCol, baseHaze * 0.45);

        colors.push(workCol.r, workCol.g, workCol.b);
      }
    }

    const rowStride = segs + 1;
    for (let r = 0; r < rings - 1; r++) {
      for (let s = 0; s < segs; s++) {
        const a = r * rowStride + s;
        const b = a + 1;
        const c = (r + 1) * rowStride + s;
        const d = c + 1;
        indices.push(a, b, c);
        indices.push(b, d, c);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    const mesh = new THREE.Mesh(geom, mats.mat_distant_mountain);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  // 燕尾（スワローテイル）型タペストリー旗ジオメトリ
  function createSwallowtailBannerGeometry(width, height) {
    const cols = 4, rows = 8;
    const hw = width * 0.5;
    const pos = [], uvs = [], idx = [];
    for (let r = 0; r <= rows; r++) {
      const v = r / rows; // 0(上端吊り元) .. 1(下端燕尾)
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const x = (u - 0.5) * 2.0 * hw * (1.0 - v * 0.08);
        // 中央がV字に切り込まれた燕尾シルエット
        const notch = (1.0 - Math.abs(u - 0.5) * 2.0) * 0.34 * smoothstep(0.55, 1.0, v);
        const y = -v * height + notch;
        pos.push(x, y, 0.0);
        uvs.push(u, 1.0 - v);
      }
    }
    const stride = cols + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * stride + c;
        const b = a + 1;
        const d0 = (r + 1) * stride + c;
        const d1 = d0 + 1;
        idx.push(a, d0, b, b, d0, d1);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geom.setIndex(idx);
    geom.computeVertexNormals();
    return geom;
  }

  /**
   * 3段階すべてを含む真の3Dワールド構築
   */
  function buildWorld(scene, mats, stateEngine) {
    const worldRefs = {
      getTerrainHeight: getTerrainHeight,
      getTerrainNormal: getTerrainNormal
    };

    // 0. 高度連動非線形スカイドーム（遠景3重山並み r=290m の外周を包む半径 450m）
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(450, 48, 32), mats.mat_sky_dome);
    scene.add(skyDome);
    worldRefs.skyDome = skyDome;

    // =========================================================================
    // 第1段階：地面のすぐ上 (Stage 1)
    // =========================================================================
    const stage1Group = new THREE.Group();
    scene.add(stage1Group);

    // 1. 直径 340m 円形スカート地形＋池掘り下げ盆地＋小道・雲影ワールド頂点カラー
    const terrainGeom = new THREE.PlaneGeometry(340, 340, 136, 136);
    terrainGeom.rotateX(-Math.PI * 0.5);
    const posAttr = terrainGeom.attributes.position;
    const uvAttr = terrainGeom.attributes.uv;
    const colArr = new Float32Array(posAttr.count * 3);

    const cMeadowBase = new THREE.Color(0x7fb46e);
    const cMeadowShadow = new THREE.Color(0x568650);
    const cMeadowSun = new THREE.Color(0xc2dc82);
    const cApronEarth = new THREE.Color(0x9c724c);
    const cPathDirt = new THREE.Color(0xa67a52);
    const cPondMud = new THREE.Color(0x4e5c38);
    const cPondGravel = new THREE.Color(0x8c826c);
    const cPondAbyss = new THREE.Color(0x1b4246);
    const cMountainFoot = new THREE.Color(0x366852);
    const vCol = new THREE.Color();

    for (let i = 0; i < posAttr.count; i++) {
      // 四角グリッドを半径170m（直径340m）の完全な円盤へ等面積写像し、上空からも四角い角を一切露出させない
      const sx = posAttr.getX(i) / 170.0;
      const sz = posAttr.getZ(i) / 170.0;
      const wx = sx * Math.sqrt(Math.max(0.0, 1.0 - 0.5 * sz * sz)) * 170.0;
      const wz = sz * Math.sqrt(Math.max(0.0, 1.0 - 0.5 * sx * sx)) * 170.0;
      const wy = getTerrainHeight(wx, wz);

      posAttr.setXYZ(i, wx, wy, wz);
      // ワールド平面UVでタイル歪みを防ぐ
      uvAttr.setXY(i, wx / 340.0 + 0.5, wz / 340.0 + 0.5);

      // ワールド空間頂点カラー計算（雲影ムラ・丘の陽当たり・赤土エプロン・蛇行小道・池汀と水底）
      const dist = Math.hypot(wx, wz);
      const cloudDapple = 0.5 + 0.5 * Math.sin(wx * 0.055 + 0.7) * Math.cos(wz * 0.048 - 0.4);
      const hillSun = clamp((wy - 0.2) / 7.5, 0.0, 1.0);

      vCol.copy(cMeadowShadow).lerp(cMeadowBase, 0.35 + 0.65 * cloudDapple);
      vCol.lerp(cMeadowSun, hillSun * 0.48);

      // 外周スカートは第1山岳層の森色へ滑らかに馴染ませる
      const skirtBlend = smoothstep(115.0, 166.0, dist);
      vCol.lerp(cMountainFoot, skirtBlend * 0.72);

      // 発進デッキ周囲 (r = 3.1〜5.5m) の踏み固められた赤土エプロンと風車足元エプロン
      const apronMask = smoothstep(5.6, 3.5, dist);
      const wmApron = smoothstep(4.6, 2.5, Math.hypot(wx - 14.5, wz - (-11.5)));
      vCol.lerp(cApronEarth, Math.max(apronMask * 0.88, wmApron * 0.78));

      // 蛇行する土の小道（幅約 1.8m）
      const dPath = getMinPathDistance(wx, wz);
      const pathWobble = 0.14 * Math.sin(wx * 0.9 + wz * 0.8);
      const pathMask = smoothstep(1.25 + pathWobble, 0.52, dPath);
      vCol.lerp(cPathDirt, pathMask * 0.90);

      // 掘り下げた池の汀の湿った泥・苔ベルトと浅瀬砂礫・中央深淵ティール
      const uPond = getPondNormalizedDist(wx, wz);
      if (uPond < 1.20) {
        const mudBelt = smoothstep(1.20, 1.03, uPond) * smoothstep(0.76, 0.98, uPond);
        vCol.lerp(cPondMud, mudBelt * 0.86);
        if (uPond < 1.03) {
          const shallowBed = smoothstep(1.03, 0.82, uPond);
          vCol.lerp(cPondGravel, shallowBed * 0.82);
          const deepBed = smoothstep(0.84, 0.25, uPond);
          vCol.lerp(cPondAbyss, deepBed * 0.94);
        }
      }

      colArr[i * 3] = vCol.r;
      colArr[i * 3 + 1] = vCol.g;
      colArr[i * 3 + 2] = vCol.b;
    }
    terrainGeom.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    terrainGeom.computeVertexNormals();

    const terrainMesh = new THREE.Mesh(terrainGeom, mats.mat_ground_grass);
    terrainMesh.receiveShadow = true;
    stage1Group.add(terrainMesh);

    // 2. 360度を取り囲む3重の遠景山並みパノラマ（硬い地平線を完全に解消）
    const mountainLayer1 = buildMountainRingMesh({
      radius: 145.0, width: 32.0, minH: 10.5, maxH: 22.5, baseY: -4.0, segments: 96,
      baseHex: 0x2f6252, shadowHex: 0x1c3f36, hazeHex: 0x7fb4be, snowHex: null, seed: 1.4
    }, mats);
    const mountainLayer2 = buildMountainRingMesh({
      radius: 215.0, width: 42.0, minH: 22.0, maxH: 42.5, baseY: -6.0, segments: 96,
      baseHex: 0x4f7ea6, shadowHex: 0x33557a, hazeHex: 0xa2cce0, snowHex: 0xc2dced, seed: 3.9
    }, mats);
    const mountainLayer3 = buildMountainRingMesh({
      radius: 290.0, width: 54.0, minH: 34.0, maxH: 58.5, baseY: -8.0, segments: 96,
      baseHex: 0x8ebad9, shadowHex: 0x6c98be, hazeHex: 0xcbe8f2, snowHex: 0xd6ebf7, seed: 7.2
    }, mats);
    stage1Group.add(mountainLayer1);
    stage1Group.add(mountainLayer2);
    stage1Group.add(mountainLayer3);

    // 3. 複合3D石組み＆木枠発進デッキ（上面 y = 0.36m）
    const launchpadDeck = buildLaunchpadDeck(mats);
    stage1Group.add(launchpadDeck);

    // 4. 有機的な豆型輪郭の池水面メッシュ（深さ属性 aWaterDepth 付き、y = 0.04m）
    const pondRadialRings = 12;
    const pondAngSegs = 64;
    const pondPositions = [0.0, 0.0, 0.0];
    const pondUVs = [0.5, 0.5];
    const pondDepths = [1.0];
    const pondIndices = [];

    for (let r = 1; r <= pondRadialRings; r++) {
      const rf = r / pondRadialRings;
      // 浅瀬の透明度グラデーションを滑らかにするため外縁側を細密分割
      const rCurve = Math.sin(rf * Math.PI * 0.5);
      for (let a = 0; a <= pondAngSegs; a++) {
        const theta = ((a % pondAngSegs) / pondAngSegs) * Math.PI * 2.0;
        const maxR = getPondRadiusAtAngle(theta) * 1.015;
        const px = Math.cos(theta) * maxR * rCurve;
        const pz = Math.sin(theta) * maxR * rCurve;
        pondPositions.push(px, 0.0, pz);
        pondUVs.push(0.5 + px * 0.075, 0.5 + pz * 0.075);
        pondDepths.push(Math.pow(Math.max(0.0, 1.0 - rCurve), 0.78));
      }
    }

    const pStride = pondAngSegs + 1;
    for (let a = 0; a < pondAngSegs; a++) {
      pondIndices.push(0, 1 + a + 1, 1 + a);
    }
    for (let r = 1; r < pondRadialRings; r++) {
      const rowA = 1 + (r - 1) * pStride;
      const rowB = 1 + r * pStride;
      for (let a = 0; a < pondAngSegs; a++) {
        pondIndices.push(rowA + a, rowA + a + 1, rowB + a);
        pondIndices.push(rowA + a + 1, rowB + a + 1, rowB + a);
      }
    }

    const pondGeom = new THREE.BufferGeometry();
    pondGeom.setAttribute('position', new THREE.Float32BufferAttribute(pondPositions, 3));
    pondGeom.setAttribute('uv', new THREE.Float32BufferAttribute(pondUVs, 2));
    pondGeom.setAttribute('aWaterDepth', new THREE.Float32BufferAttribute(pondDepths, 1));
    pondGeom.setIndex(pondIndices);
    pondGeom.computeVertexNormals();

    const pondMesh = new THREE.Mesh(pondGeom, mats.mat_water_pond);
    pondMesh.position.set(POND_CENTER_X, 0.04, POND_CENTER_Z);
    pondMesh.receiveShadow = true;
    pondMesh.renderOrder = 3;
    stage1Group.add(pondMesh);
    worldRefs.pondMesh = pondMesh;

    // 5. 非対称根張り＋年輪断面の切り株4基 ＆ 木箱入りひまわり種燃料プロップ ＆ 吹き流し風見
    const seedHuskGeom = createSunflowerSeedHuskGeometry();

    const stumpCoords = [
      { x: 7.4,   z: -4.2, s: 1.05, seed: 1.2, lobes: 5 },
      { x: -6.8,  z: 3.4,  s: 0.88, seed: 2.9, lobes: 4 },
      { x: 11.8,  z: 5.2,  s: 1.15, seed: 4.7, lobes: 5 },
      { x: -15.5, z: 5.8,  s: 0.95, seed: 6.3, lobes: 4 }
    ];
    stumpCoords.forEach(function (sc, idx) {
      const sg = new THREE.Group();
      const baseH = getTerrainHeight(sc.x, sc.z);
      sg.position.set(sc.x, baseH - 0.06, sc.z);
      sg.rotation.y = idx * 1.15;
      sg.scale.setScalar(sc.s);

      const bark = new THREE.Mesh(createButtressedStumpBarkGeometry(sc.seed, sc.lobes), mats.mat_wood_bark);
      bark.castShadow = true;
      bark.receiveShadow = true;
      sg.add(bark);

      const top = new THREE.Mesh(createStumpTopCapGeometry(sc.seed, sc.lobes), mats.mat_wood_endgrain);
      top.position.y = 1.242;
      top.receiveShadow = true;
      sg.add(top);

      const ao = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5), mats.mat_contact_ao);
      ao.rotation.x = -Math.PI * 0.5;
      ao.position.y = 0.08;
      sg.add(ao);

      stage1Group.add(sg);
    });

    // 右手前切り株脇と左中景切り株脇の補給木箱（ひまわり種燃料プロップ入り）
    const crateRight = buildFuelSupplyCrate(mats, seedHuskGeom, 3);
    crateRight.position.set(6.05, getTerrainHeight(6.05, -3.55) - 0.02, -3.55);
    crateRight.rotation.y = -0.46;
    stage1Group.add(crateRight);

    const crateLeft = buildFuelSupplyCrate(mats, seedHuskGeom, 2);
    crateLeft.position.set(-5.65, getTerrainHeight(-5.65, 2.75) - 0.02, 2.75);
    crateLeft.rotation.y = 0.58;
    crateLeft.scale.setScalar(0.92);
    stage1Group.add(crateLeft);

    // 発進台脇・小道沿いの吹き流し風見（高さ 2.4m）
    const windsock = buildWindsockPole(mats);
    windsock.root.position.set(5.15, getTerrainHeight(5.15, -2.15) - 0.02, -2.15);
    stage1Group.add(windsock.root);
    worldRefs.windsock = windsock;

    // 6. 風車小屋（円筒UV石土台・木塔・張り出し軒円錐屋根・縦梁4本・奥まった暗い木製アーチ扉と小窓）
    const windmillGroup = new THREE.Group();
    const wmY = getTerrainHeight(14.5, -11.5);
    windmillGroup.position.set(14.5, wmY - 0.04, -11.5);
    windmillGroup.rotation.y = -0.42;
    stage1Group.add(windmillGroup);

    // 中心UV破綻のない円筒石積み土台
    const wmBaseGeom = new THREE.CylinderGeometry(2.32, 2.68, 1.92, 32, 1);
    wmBaseGeom.translate(0, 0.96, 0);
    const wmBase = new THREE.Mesh(wmBaseGeom, mats.mat_stone_masonry);
    wmBase.castShadow = true;
    wmBase.receiveShadow = true;
    windmillGroup.add(wmBase);

    const wmLedge = new THREE.Mesh(new THREE.TorusGeometry(2.34, 0.09, 10, 32), mats.mat_stone_masonry);
    wmLedge.rotation.x = Math.PI * 0.5;
    wmLedge.position.y = 1.90;
    wmLedge.castShadow = true;
    windmillGroup.add(wmLedge);

    // 石土台正面の奥まった暗い木製アーチ扉（明暗の暗部アンカー）
    const doorAssembly = new THREE.Group();
    doorAssembly.position.set(0.0, 0.0, 2.44);
    windmillGroup.add(doorAssembly);

    const archShapeOuter = new THREE.Shape();
    archShapeOuter.moveTo(-0.56, 0.0);
    archShapeOuter.lineTo(-0.56, 0.96);
    archShapeOuter.absarc(0.0, 0.96, 0.56, Math.PI, 0.0, true);
    archShapeOuter.lineTo(0.56, 0.0);
    archShapeOuter.closePath();

    const archHole = new THREE.Path();
    archHole.moveTo(-0.38, 0.0);
    archHole.lineTo(-0.38, 0.94);
    archHole.absarc(0.0, 0.94, 0.38, Math.PI, 0.0, true);
    archHole.lineTo(0.38, 0.0);
    archHole.closePath();
    archShapeOuter.holes.push(archHole);

    const doorFrameGeom = new THREE.ExtrudeGeometry(archShapeOuter, {
      depth: 0.28,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    const doorFrame = new THREE.Mesh(doorFrameGeom, mats.mat_wood_frame);
    doorFrame.position.z = -0.06;
    doorFrame.castShadow = true;
    doorFrame.receiveShadow = true;
    doorAssembly.add(doorFrame);

    const doorRecessShape = new THREE.Shape();
    doorRecessShape.moveTo(-0.40, 0.0);
    doorRecessShape.lineTo(-0.40, 0.95);
    doorRecessShape.absarc(0.0, 0.95, 0.40, Math.PI, 0.0, true);
    doorRecessShape.lineTo(0.40, 0.0);
    doorRecessShape.closePath();
    const doorRecess = new THREE.Mesh(new THREE.ShapeGeometry(doorRecessShape), mats.mat_nozzle_soot);
    doorRecess.position.z = 0.02;
    doorAssembly.add(doorRecess);

    const doorHandle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.016, 8, 16), mats.mat_metal_brass);
    doorHandle.position.set(0.18, 0.62, 0.06);
    doorAssembly.add(doorHandle);

    // 木塔本体（屋根と別メッシュに分離）
    const wmTowerGeom = new THREE.CylinderGeometry(1.52, 2.18, 4.95, 28, 1);
    wmTowerGeom.translate(0, 4.38, 0);
    const wmTower = new THREE.Mesh(wmTowerGeom, mats.mat_wood_bark);
    wmTower.castShadow = true;
    wmTower.receiveShadow = true;
    windmillGroup.add(wmTower);

    // 木製の縦梁4本と中段胴縁リング
    for (let k = 0; k < 4; k++) {
      const ba = (k * 0.5 + 0.25) * Math.PI;
      const beamCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(ba) * 2.20, 1.92, Math.sin(ba) * 2.20),
        new THREE.Vector3(Math.cos(ba) * 1.88, 4.35, Math.sin(ba) * 1.88),
        new THREE.Vector3(Math.cos(ba) * 1.55, 6.80, Math.sin(ba) * 1.55)
      ]);
      const beamMesh = new THREE.Mesh(new THREE.TubeGeometry(beamCurve, 8, 0.085, 8, false), mats.mat_wood_frame);
      beamMesh.castShadow = true;
      windmillGroup.add(beamMesh);
    }

    const midBelt = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.075, 10, 28), mats.mat_wood_frame);
    midBelt.rotation.x = Math.PI * 0.5;
    midBelt.position.y = 4.35;
    midBelt.castShadow = true;
    windmillGroup.add(midBelt);

    // 上階の奥まった小窓（暗部アンカー）
    const winGroup = new THREE.Group();
    winGroup.position.set(0.0, 3.55, 1.94);
    winGroup.rotation.x = -0.13;
    windmillGroup.add(winGroup);

    const winFrame = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.065, 10, 20), mats.mat_wood_frame);
    winFrame.castShadow = true;
    winGroup.add(winFrame);

    const winDark = new THREE.Mesh(new THREE.CircleGeometry(0.28, 18), mats.mat_nozzle_soot);
    winDark.position.z = -0.03;
    winGroup.add(winDark);

    const winCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.54, 0.04), mats.mat_wood_frame);
    const winCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.04, 0.04), mats.mat_wood_frame);
    winGroup.add(winCrossV);
    winGroup.add(winCrossH);

    // 軒（のき）が大きく張り出した別メッシュの円錐シングル屋根＋暗い軒裏ソフィット
    const roofPts = [
      new THREE.Vector2(1.48, 6.72),
      new THREE.Vector2(2.12, 6.70), // 張り出した軒先
      new THREE.Vector2(2.14, 6.82),
      new THREE.Vector2(1.22, 7.75),
      new THREE.Vector2(0.08, 8.78),
      new THREE.Vector2(0.001, 8.85)
    ];
    const wmRoof = new THREE.Mesh(new THREE.LatheGeometry(roofPts, 32), mats.mat_wood_frame);
    wmRoof.castShadow = true;
    wmRoof.receiveShadow = true;
    windmillGroup.add(wmRoof);

    const roofSoffit = new THREE.Mesh(new THREE.RingGeometry(1.48, 2.08, 28), mats.mat_nozzle_soot);
    roofSoffit.rotation.x = Math.PI * 0.5;
    roofSoffit.position.y = 6.695;
    windmillGroup.add(roofSoffit);

    const roofFinial = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.07, 0.52, 12), mats.mat_metal_brass);
    roofFinial.position.y = 9.02;
    windmillGroup.add(roofFinial);

    const wmAO = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), mats.mat_contact_ao);
    wmAO.rotation.x = -Math.PI * 0.5;
    wmAO.position.y = 0.07;
    windmillGroup.add(wmAO);

    // 風車ローター
    const windmillRotor = new THREE.Group();
    windmillRotor.position.set(0, 6.15, 1.82);
    windmillGroup.add(windmillRotor);
    worldRefs.windmillRotor = windmillRotor;

    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.42, 22, 18), mats.mat_metal_brass);
    hub.castShadow = true;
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
      const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 3.95, 12), mats.mat_wood_frame);
      spar.position.y = 1.98;
      spar.castShadow = true;
      bladePivot.add(spar);

      const sail = new THREE.Mesh(sailGeom, mats.mat_fabric_strap);
      sail.position.set(0.12, 0, 0.03);
      sail.castShadow = true;
      bladePivot.add(sail);
      windmillRotor.add(bladePivot);
    }

    // =========================================================================
    // InstancedMesh 群による自然生態系・3樹種森・3形状岩組み・3パーツ野花・草タフト
    // =========================================================================
    const dummy = new THREE.Object3D();
    const upVec = new THREE.Vector3(0, 1, 0);
    const nVec = new THREE.Vector3();
    const qAlign = new THREE.Quaternion();
    const qYaw = new THREE.Quaternion();
    const instColor = new THREE.Color();

    // (1) 5枚束の立体草タフト群（320束＝計1,600ブレード、地形法線追従）
    const grassTuftGeom = createGrassTuftGeometry();
    const grassTuftCount = 320;
    const grassInst = new THREE.InstancedMesh(grassTuftGeom, mats.mat_foliage_leaf, grassTuftCount);
    grassInst.castShadow = false;
    grassInst.receiveShadow = true;

    let placedGrass = 0;
    let gSeed = 1;
    while (placedGrass < grassTuftCount && gSeed < 4000) {
      gSeed++;
      // 切り株周り・池の周囲・丘の斜面に自然な粗密を作るクラスタ分布
      let gx, gz;
      if (placedGrass < 90) {
        const anchorIdx = placedGrass % 6;
        let ax, az, spread;
        if (anchorIdx < 4) {
          ax = stumpCoords[anchorIdx].x;
          az = stumpCoords[anchorIdx].z;
          spread = 1.4 + hash1(gSeed * 3.1) * 3.2;
        } else {
          const pa = hash1(gSeed * 5.7) * Math.PI * 2.0;
          const pr = getPondRadiusAtAngle(pa) * (1.05 + hash1(gSeed * 2.3) * 0.25);
          ax = POND_CENTER_X + Math.cos(pa) * pr;
          az = POND_CENTER_Z + Math.sin(pa) * pr;
          spread = 0.6;
        }
        const a = hash1(gSeed * 7.9) * Math.PI * 2.0;
        gx = ax + Math.cos(a) * spread;
        gz = az + Math.sin(a) * spread;
      } else {
        const a = hash1(gSeed * 11.3) * Math.PI * 2.0;
        const rad = 4.5 + Math.pow(hash1(gSeed * 17.7), 0.72) * 38.0;
        gx = Math.cos(a) * rad;
        gz = Math.sin(a) * rad;
      }

      // 発進デッキ上・小道中央・池水中・風車土台内部は避ける
      if (Math.hypot(gx, gz) < 4.05) continue;
      if (getMinPathDistance(gx, gz) < 0.92) continue;
      if (getPondNormalizedDist(gx, gz) < 1.03) continue;
      if (Math.hypot(gx - 14.5, gz - (-11.5)) < 3.1) continue;

      const gy = getTerrainHeight(gx, gz);
      getTerrainNormal(gx, gz, nVec);
      qAlign.setFromUnitVectors(upVec, nVec);
      qYaw.setFromAxisAngle(upVec, hash1(gSeed * 23.1) * Math.PI * 2.0);
      dummy.position.set(gx, gy - 0.03, gz);
      dummy.quaternion.copy(qAlign).multiply(qYaw);
      const gs = 0.72 + hash1(gSeed * 29.3) * 0.68;
      dummy.scale.set(gs, gs * (0.82 + hash1(gSeed * 31.7) * 0.42), gs);
      dummy.updateMatrix();
      grassInst.setMatrixAt(placedGrass, dummy.matrix);

      const hueShift = hash1(gSeed * 37.9);
      instColor.setHSL(0.24 + hueShift * 0.05, 0.48 + hueShift * 0.16, 0.42 + hueShift * 0.16);
      grassInst.setColorAt(placedGrass, instColor);
      placedGrass++;
    }
    grassInst.instanceMatrix.needsUpdate = true;
    grassInst.instanceColor.needsUpdate = true;
    stage1Group.add(grassInst);

    // (2) 池畔のガマ・葦（18株：奥岸〜左岸の水際に配置）
    const cattailGeoms = createCattailGeometries();
    const cattailCount = 18;
    const cattailLeafInst = new THREE.InstancedMesh(cattailGeoms.leafGeom, mats.mat_foliage_leaf, cattailCount);
    const cattailHeadInst = new THREE.InstancedMesh(cattailGeoms.headGeom, mats.mat_wood_bark, cattailCount);
    cattailLeafInst.castShadow = true;
    cattailLeafInst.receiveShadow = true;
    cattailHeadInst.castShadow = true;

    const cattailClusters = [-2.55, -2.10, -1.62, 2.55, 2.95, 0.65];
    for (let i = 0; i < cattailCount; i++) {
      const baseTheta = cattailClusters[i % cattailClusters.length] + (hash1(i * 19.1) - 0.5) * 0.34;
      const pr = getPondRadiusAtAngle(baseTheta) * (0.94 + hash1(i * 23.7) * 0.12);
      const cx = POND_CENTER_X + Math.cos(baseTheta) * pr;
      const cz = POND_CENTER_Z + Math.sin(baseTheta) * pr;
      const cy = Math.max(-0.04, getTerrainHeight(cx, cz));

      dummy.position.set(cx, cy - 0.04, cz);
      dummy.rotation.set((hash1(i * 7.1) - 0.5) * 0.14, hash1(i * 13.3) * Math.PI * 2.0, (hash1(i * 17.9) - 0.5) * 0.14);
      const cs = 0.85 + hash1(i * 29.1) * 0.36;
      dummy.scale.setScalar(cs);
      dummy.updateMatrix();
      cattailLeafInst.setMatrixAt(i, dummy.matrix);
      cattailHeadInst.setMatrixAt(i, dummy.matrix);

      instColor.setRGB(0.68 + hash1(i * 5.3) * 0.16, 0.86 + hash1(i * 9.7) * 0.12, 0.54);
      cattailLeafInst.setColorAt(i, instColor);
    }
    cattailLeafInst.instanceMatrix.needsUpdate = true;
    cattailLeafInst.instanceColor.needsUpdate = true;
    cattailHeadInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(cattailLeafInst);
    stage1Group.add(cattailHeadInst);

    // (3) 立体3パーツ野花クラスター（110株・16箇所の自然群落・3色・すべて地形に完全接地）
    const wfGeoms = createWildflowerGeometries();
    const flowerCount = 110;
    const flowerStemInst = new THREE.InstancedMesh(wfGeoms.stemGeom, mats.mat_foliage_leaf, flowerCount);
    const flowerCorollaInst = new THREE.InstancedMesh(wfGeoms.corollaGeom, mats.mat_flower_petal, flowerCount);
    const flowerCenterInst = new THREE.InstancedMesh(wfGeoms.centerGeom, mats.mat_fuel_liquid, flowerCount);
    flowerCorollaInst.castShadow = false;
    flowerCorollaInst.receiveShadow = true;
    flowerStemInst.receiveShadow = true;

    const flowerClusterCenters = [
      [5.4, -0.9], [8.3, -3.1], [6.8, -5.6], [10.4, -5.0],
      [-4.9, 1.4], [-7.8, 2.4], [-5.9, 4.7], [-6.2, -3.5],
      [-8.4, -1.6], [-13.8, -1.1], [3.8, 3.6], [-3.2, -4.6],
      [11.2, 3.4], [12.9, -8.2], [-14.2, 4.4], [1.6, -5.4]
    ];
    const colDaisy = new THREE.Color(0xfff2d4);    // デイジー暖白 (45%)
    const colDandelion = new THREE.Color(0xf6b92d);// たんぽぽ黄金 (35%)
    const colClover = new THREE.Color(0xee7874);   // クローバー珊瑚ピンク (20%)

    for (let i = 0; i < flowerCount; i++) {
      const cIdx = i % flowerClusterCenters.length;
      const cc = flowerClusterCenters[cIdx];
      const ang = hash1(i * 17.3 + 3.0) * Math.PI * 2.0;
      const rad = 0.25 + Math.pow(hash1(i * 23.9 + 5.0), 0.75) * 1.65;
      let fx = cc[0] + Math.cos(ang) * rad;
      let fz = cc[1] + Math.sin(ang) * rad;

      if (Math.hypot(fx, fz) < 3.95) {
        fx *= 1.25;
        fz *= 1.25;
      }
      if (getPondNormalizedDist(fx, fz) < 1.06) {
        fx += 2.2;
      }

      const fy = getTerrainHeight(fx, fz);
      getTerrainNormal(fx, fz, nVec);
      qAlign.setFromUnitVectors(upVec, nVec);
      qYaw.setFromAxisAngle(upVec, hash1(i * 31.1) * Math.PI * 2.0);

      dummy.position.set(fx, fy - 0.015, fz);
      dummy.quaternion.copy(qAlign).multiply(qYaw);
      const fs = 0.78 + hash1(i * 41.7) * 0.46;
      dummy.scale.setScalar(fs);
      dummy.updateMatrix();

      flowerStemInst.setMatrixAt(i, dummy.matrix);
      flowerCorollaInst.setMatrixAt(i, dummy.matrix);
      flowerCenterInst.setMatrixAt(i, dummy.matrix);

      // 群落ごとに主色を持たせつつブレンドして45% / 35% / 20% に配分
      const pick = ((i * 7 + cIdx * 3) % 20) / 20.0;
      if (pick < 0.45) {
        instColor.copy(colDaisy);
      } else if (pick < 0.80) {
        instColor.copy(colDandelion);
      } else {
        instColor.copy(colClover);
      }
      flowerCorollaInst.setColorAt(i, instColor);

      instColor.setRGB(0.62 + hash1(i * 11.1) * 0.16, 0.88 + hash1(i * 13.7) * 0.10, 0.46);
      flowerStemInst.setColorAt(i, instColor);
    }
    flowerStemInst.instanceMatrix.needsUpdate = true;
    flowerStemInst.instanceColor.needsUpdate = true;
    flowerCorollaInst.instanceMatrix.needsUpdate = true;
    flowerCorollaInst.instanceColor.needsUpdate = true;
    flowerCenterInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(flowerStemInst);
    stage1Group.add(flowerCorollaInst);
    stage1Group.add(flowerCenterInst);

    // (4) 自然岩3形状クラスター（計72個、mat_natural_rock、池の粗密石組み＋親岩1＆子岩2〜3の草原岩組み）
    const rockGeoms = createNaturalRockGeometries();
    const rockCounts = [26, 24, 22]; // 計72個
    const rockInsts = rockGeoms.map(function (rg, idx) {
      const im = new THREE.InstancedMesh(rg, mats.mat_natural_rock, rockCounts[idx]);
      im.castShadow = true;
      im.receiveShadow = true;
      return im;
    });
    const rockAOInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.6, 1.6), mats.mat_contact_ao, 72);

    const rockPalette = [
      new THREE.Color(0x9e9486), // 砂岩暖灰
      new THREE.Color(0x6c7580), // 青灰スレート
      new THREE.Color(0x76866e)  // 苔花崗岩
    ];

    const rockPlacements = [];

    // ① 池の縁の粗密石組み（26個：全周均一ではなく約65%を4つの自然な岩群で囲み、一部は浅瀬水底にも沈める）
    const pondRockArcs = [-1.05, -0.35, 0.42, 1.35, 2.05, -2.85];
    for (let i = 0; i < 26; i++) {
      const arcCenter = pondRockArcs[i % pondRockArcs.length];
      const theta = arcCenter + (hash1(i * 13.7) - 0.5) * 0.48;
      // うち5個は浅瀬の水底（uPond = 0.72..0.88）に沈めて水面の透け感を際立たせる
      const uRad = (i % 5 === 0) ? (0.74 + hash1(i * 7.3) * 0.14) : (0.98 + hash1(i * 19.3) * 0.10);
      const pr = getPondRadiusAtAngle(theta) * uRad;
      const rx = POND_CENTER_X + Math.cos(theta) * pr;
      const rz = POND_CENTER_Z + Math.sin(theta) * pr;
      const rs = (i % 4 === 0 ? 1.18 : 0.62) + hash1(i * 29.7) * 0.48;
      rockPlacements.push({ type: 0, x: rx, z: rz, s: rs, pal: i % 3, submerged: i % 5 === 0 });
    }

    // ② 草原・丘斜面の層状露頭岩クラスター（24個：親岩1＋子岩2〜3の6組）
    const outcropAnchors = [
      [10.2, -1.2], [-10.8, 1.6], [17.5, -4.8], [-19.2, -3.5], [7.8, 8.6], [-11.5, -15.8]
    ];
    for (let gIdx = 0; gIdx < outcropAnchors.length; gIdx++) {
      const anc = outcropAnchors[gIdx];
      for (let sub = 0; sub < 4; sub++) {
        const isParent = sub === 0;
        const a = sub * 2.1 + gIdx * 0.9;
        const off = isParent ? 0.0 : (0.85 + hash1((gIdx * 4 + sub) * 17.1) * 0.85);
        const rx = anc[0] + Math.cos(a) * off;
        const rz = anc[1] + Math.sin(a) * off;
        const rs = isParent ? (1.35 + (gIdx % 3) * 0.25) : (0.55 + hash1((gIdx * 4 + sub) * 23.3) * 0.38);
        rockPlacements.push({ type: 1, x: rx, z: rz, s: rs, pal: (gIdx + sub) % 3, submerged: false });
      }
    }

    // ③ 小道脇・切り株脇・風車石垣脇の苔むした小石（22個）
    const cobbleSpots = [
      [4.9, 0.5], [6.6, -1.2], [8.5, -4.8], [12.1, -10.3], [16.8, -10.2],
      [-4.1, 2.5], [-7.5, 4.1], [-16.6, 5.1], [12.8, 4.5], [-3.8, -2.9], [2.4, -4.4]
    ];
    for (let i = 0; i < 22; i++) {
      const sp = cobbleSpots[i % cobbleSpots.length];
      const isPair = i >= 11;
      const rx = sp[0] + (isPair ? 0.58 : 0.0) + (hash1(i * 31.3) - 0.5) * 0.35;
      const rz = sp[1] + (isPair ? -0.42 : 0.0) + (hash1(i * 37.7) - 0.5) * 0.35;
      const rs = (isPair ? 0.44 : 0.76) + hash1(i * 43.1) * 0.28;
      rockPlacements.push({ type: 2, x: rx, z: rz, s: rs, pal: (i + 2) % 3, submerged: false });
    }

    const typeCounters = [0, 0, 0];
    for (let i = 0; i < rockPlacements.length; i++) {
      const rp = rockPlacements[i];
      const ty = getTerrainHeight(rp.x, rp.z);
      const localIdx = typeCounters[rp.type]++;

      dummy.position.set(rp.x, ty + rp.s * 0.14 - 0.10, rp.z);
      dummy.rotation.set(
        (hash1(i * 11.7) - 0.5) * 0.28,
        hash1(i * 19.9) * Math.PI * 2.0,
        (hash1(i * 23.5) - 0.5) * 0.28
      );
      dummy.scale.set(rp.s * 1.12, rp.s * 0.92, rp.s);
      dummy.updateMatrix();
      rockInsts[rp.type].setMatrixAt(localIdx, dummy.matrix);

      const shade = 0.88 + hash1(i * 29.1) * 0.24;
      instColor.copy(rockPalette[rp.pal]).multiplyScalar(shade);
      rockInsts[rp.type].setColorAt(localIdx, instColor);

      getTerrainNormal(rp.x, rp.z, nVec);
      qAlign.setFromUnitVectors(upVec, nVec);
      dummy.position.set(rp.x, rp.submerged ? -999.0 : ty + 0.02, rp.z);
      dummy.quaternion.copy(qAlign);
      dummy.rotateX(-Math.PI * 0.5);
      dummy.scale.setScalar(rp.s * 1.25);
      dummy.updateMatrix();
      rockAOInst.setMatrixAt(i, dummy.matrix);
    }
    rockInsts.forEach(function (im) {
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor.needsUpdate = true;
      stage1Group.add(im);
    });
    rockAOInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(rockAOInst);

    // (5) 3樹種×3奥行き帯の森づくり（ロリポップ複製木の全廃）
    // 中央の発進〜上昇視界コリドー（|x| < 10.5m, z > -42m およびカメラ手前 |x| < 8m, z > 0）を開けて非対称グローブ配置
    const treeGeoms = createTreeGeometries();

    // 樹種① 枝分かれ5房広葉樹（18本：近中景 r=17〜26m ＆ 中景丘陵 r=28〜48m の左右グローブ）
    const broadleafCoords = [
      [-17.8, -13.5, 1.05], [-21.5, -7.2, 0.94], [-19.2, 2.8, 1.12], [-24.6, -18.5, 1.18],
      [19.8, -6.2, 1.02],   [22.4, -15.8, 1.14], [17.6, 3.2, 0.92],  [24.8, -1.5, 1.08],
      [-31.5, -26.0, 1.22], [-36.0, -11.5, 1.15],[-28.4, 12.5, 1.06],[-14.5, -45.5, 1.26],
      [30.5, -24.5, 1.20],  [35.2, -10.8, 1.10], [27.8, 11.8, 0.98], [15.8, -46.8, 1.24],
      [-46.0, -36.0, 1.32], [44.5, -38.5, 1.28]
    ];
    const blCount = broadleafCoords.length; // 18
    const blTrunkInst = new THREE.InstancedMesh(treeGeoms.broadleafTrunkGeom, mats.mat_wood_bark, blCount);
    const blCrownInst = new THREE.InstancedMesh(treeGeoms.broadleafCrownGeom, mats.mat_foliage_leaf, blCount);
    blTrunkInst.castShadow = true;
    blTrunkInst.receiveShadow = true;
    blCrownInst.castShadow = true;
    blCrownInst.receiveShadow = true;

    const blColors = [
      new THREE.Color(0x2c6e31), // 深森緑
      new THREE.Color(0x4d9434), // 中間若葉緑
      new THREE.Color(0x6eb038), // 陽だまり若葉色
      new THREE.Color(0x86ad34)  // 暖黄緑
    ];

    // 樹種② 4段スカラップ針葉樹（20本：中景丘陵〜遠景山裾 r=28〜86m、地平線の単調さを縦シルエットで破る）
    const coniferCoords = [
      [-26.5, -22.5, 0.96], [-33.0, -31.5, 1.14], [-41.5, -20.0, 1.08], [-23.5, -36.5, 1.02],
      [26.8, -20.5, 0.98],  [33.5, -30.0, 1.16],  [40.5, -18.5, 1.05],  [23.2, -35.8, 1.04],
      [-19.5, -54.0, 1.24], [-8.5, -62.0, 1.30],  [7.5, -64.5, 1.28],   [20.5, -55.5, 1.22],
      [-38.5, -52.0, 1.34], [37.5, -50.5, 1.32],  [-56.0, -28.0, 1.26], [55.0, -26.5, 1.25],
      [-64.0, -58.0, 1.42], [-28.0, -76.0, 1.38], [26.5, -78.0, 1.40],  [62.0, -56.0, 1.36]
    ];
    const cfCount = coniferCoords.length; // 20
    const cfTrunkInst = new THREE.InstancedMesh(treeGeoms.coniferTrunkGeom, mats.mat_wood_bark, cfCount);
    const cfCrownInst = new THREE.InstancedMesh(treeGeoms.coniferCrownGeom, mats.mat_foliage_leaf, cfCount);
    cfTrunkInst.castShadow = true;
    cfCrownInst.castShadow = true;
    cfCrownInst.receiveShadow = true;

    const cfColors = [
      new THREE.Color(0x1d5035),
      new THREE.Color(0x255e3d),
      new THREE.Color(0x316d45)
    ];

    const totalTallTrees = blCount + cfCount;
    const treeAOInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.8, 4.8), mats.mat_contact_ao, totalTallTrees);

    for (let i = 0; i < blCount; i++) {
      const tc = broadleafCoords[i];
      const ty = getTerrainHeight(tc[0], tc[1]);
      const ts = tc[2];

      dummy.position.set(tc[0], ty - 0.12, tc[1]);
      dummy.rotation.set((hash1(i * 7.7) - 0.5) * 0.06, i * 1.85, (hash1(i * 11.3) - 0.5) * 0.06);
      dummy.scale.setScalar(ts);
      dummy.updateMatrix();
      blTrunkInst.setMatrixAt(i, dummy.matrix);
      blCrownInst.setMatrixAt(i, dummy.matrix);

      instColor.copy(blColors[i % blColors.length]).multiplyScalar(0.92 + hash1(i * 17.1) * 0.16);
      blCrownInst.setColorAt(i, instColor);

      getTerrainNormal(tc[0], tc[1], nVec);
      qAlign.setFromUnitVectors(upVec, nVec);
      dummy.position.set(tc[0], ty + 0.04, tc[1]);
      dummy.quaternion.copy(qAlign);
      dummy.rotateX(-Math.PI * 0.5);
      dummy.scale.setScalar(ts * 1.12);
      dummy.updateMatrix();
      treeAOInst.setMatrixAt(i, dummy.matrix);
    }

    for (let i = 0; i < cfCount; i++) {
      const tc = coniferCoords[i];
      const ty = getTerrainHeight(tc[0], tc[1]);
      const ts = tc[2];

      dummy.position.set(tc[0], ty - 0.12, tc[1]);
      dummy.rotation.set(0, i * 2.1, 0);
      dummy.scale.set(ts, ts * (0.95 + hash1(i * 13.9) * 0.22), ts);
      dummy.updateMatrix();
      cfTrunkInst.setMatrixAt(i, dummy.matrix);
      cfCrownInst.setMatrixAt(i, dummy.matrix);

      instColor.copy(cfColors[i % cfColors.length]).multiplyScalar(0.90 + hash1(i * 19.7) * 0.18);
      cfCrownInst.setColorAt(i, instColor);

      getTerrainNormal(tc[0], tc[1], nVec);
      qAlign.setFromUnitVectors(upVec, nVec);
      dummy.position.set(tc[0], ty + 0.04, tc[1]);
      dummy.quaternion.copy(qAlign);
      dummy.rotateX(-Math.PI * 0.5);
      dummy.scale.setScalar(ts * 0.92);
      dummy.updateMatrix();
      treeAOInst.setMatrixAt(blCount + i, dummy.matrix);
    }

    blTrunkInst.instanceMatrix.needsUpdate = true;
    blCrownInst.instanceMatrix.needsUpdate = true;
    blCrownInst.instanceColor.needsUpdate = true;
    cfTrunkInst.instanceMatrix.needsUpdate = true;
    cfCrownInst.instanceMatrix.needsUpdate = true;
    cfCrownInst.instanceColor.needsUpdate = true;
    treeAOInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(blTrunkInst);
    stage1Group.add(blCrownInst);
    stage1Group.add(cfTrunkInst);
    stage1Group.add(cfCrownInst);
    stage1Group.add(treeAOInst);

    // 樹種③ 3房の低木ブッシュ（26株：大木の根元・風車石土台脇・池の背後・切り株周辺に添える）
    const bushCoords = [
      [12.1, -12.8, 1.05], [17.1, -12.6, 1.15], [16.2, -9.2, 0.88],
      [-15.8, -12.4, 1.12], [-18.9, -9.6, 0.96], [-11.2, -14.5, 1.08],
      [-19.5, -5.8, 0.94], [-16.6, -14.2, 1.18], [-22.4, -15.8, 1.04],
      [18.4, -5.0, 0.98], [21.0, -14.2, 1.14], [16.4, 4.2, 0.90],
      [13.2, 5.8, 0.92], [-14.2, 6.6, 1.02], [8.8, -4.6, 0.78], [-8.0, 3.8, 0.76],
      [-24.8, -21.2, 1.16], [25.2, -19.2, 1.12], [-29.6, -24.5, 1.22], [29.2, -23.0, 1.18],
      [-17.8, 3.9, 0.95], [23.6, -2.6, 1.04], [-13.2, -43.8, 1.20], [14.4, -44.6, 1.18],
      [-7.2, -14.2, 0.86], [9.6, -14.8, 0.90]
    ];
    const bushCount = bushCoords.length; // 26
    const bushInst = new THREE.InstancedMesh(treeGeoms.bushGeom, mats.mat_foliage_leaf, bushCount);
    const bushAOInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.2, 2.2), mats.mat_contact_ao, bushCount);
    bushInst.castShadow = true;
    bushInst.receiveShadow = true;

    for (let i = 0; i < bushCount; i++) {
      const bc = bushCoords[i];
      const by = getTerrainHeight(bc[0], bc[1]);
      const bs = bc[2];

      dummy.position.set(bc[0], by - 0.06, bc[1]);
      dummy.rotation.set(0, i * 2.3, 0);
      dummy.scale.setScalar(bs);
      dummy.updateMatrix();
      bushInst.setMatrixAt(i, dummy.matrix);

      instColor.copy(blColors[(i + 1) % blColors.length]).multiplyScalar(0.88 + hash1(i * 23.3) * 0.20);
      bushInst.setColorAt(i, instColor);

      getTerrainNormal(bc[0], bc[1], nVec);
      qAlign.setFromUnitVectors(upVec, nVec);
      dummy.position.set(bc[0], by + 0.03, bc[1]);
      dummy.quaternion.copy(qAlign);
      dummy.rotateX(-Math.PI * 0.5);
      dummy.scale.setScalar(bs);
      dummy.updateMatrix();
      bushAOInst.setMatrixAt(i, dummy.matrix);
    }
    bushInst.instanceMatrix.needsUpdate = true;
    bushInst.instanceColor.needsUpdate = true;
    bushAOInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(bushInst);
    stage1Group.add(bushAOInst);

    // (6) 舞うたんぽぽ綿毛（72個）＆ 6羽の丸い小鳥（安心感のある世界観）
    const fluffCount = 72;
    const fluffInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.095, 12, 10), mats.mat_flower_petal, fluffCount);
    const fluffSeeds = [];
    const cFluff = new THREE.Color(0xfff9ea);
    for (let i = 0; i < fluffCount; i++) {
      fluffSeeds.push({
        x: Math.sin(i * 7.13) * 22.0,
        y: 1.5 + (i / fluffCount) * 34.0,
        z: Math.cos(i * 5.71) * 12.0 - 2.0,
        spd: 0.5 + (i % 5) * 0.18,
        phase: i * 0.9
      });
      fluffInst.setColorAt(i, cFluff);
    }
    fluffInst.instanceColor.needsUpdate = true;
    stage1Group.add(fluffInst);
    worldRefs.fluffInst = fluffInst;
    worldRefs.fluffSeeds = fluffSeeds;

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
    // 第2段階：彫塑的な立体積雲レイヤー ＆ 開始画角の遠景入道雲バンク18個 ＆ 積層システム
    // =========================================================================
    const cloudGroup = new THREE.Group();
    scene.add(cloudGroup);

    const cumulusGeoms = createCumulusCloudGeometries();

    const cloudLayerVisuals = stateEngine.cloudLayers.map(function (cl, idx) {
      const ringGroup = new THREE.Group();
      ringGroup.position.set(cl.centerX, cl.altitude, 0);
      const puffs = [];
      const puffCount = 10;
      for (let p = 0; p < puffCount; p++) {
        const a = (p / puffCount) * Math.PI * 2;
        const pm = new THREE.Mesh(cumulusGeoms[(idx + p) % 3], mats.mat_cloud_puff);
        const rx = Math.cos(a) * 3.85;
        const rz = Math.sin(a) * 2.25;
        pm.position.set(rx, Math.sin(p * 1.7) * 0.24, rz);
        pm.rotation.y = a + p * 0.7;
        const sx = 1.18 + (p % 3) * 0.26;
        const sy = 0.78 + (p % 2) * 0.20;
        pm.scale.set(sx, sy, sx * 0.94);
        pm.castShadow = true;
        pm.receiveShadow = true;
        ringGroup.add(pm);
        puffs.push({ mesh: pm, dirX: Math.cos(a), dirZ: Math.sin(a), origX: rx, origZ: rz });
      }
      cloudGroup.add(ringGroup);

      // 突破後に足元へ積層されるふかふか積雲クッション段
      const cushionGroup = new THREE.Group();
      cushionGroup.position.set(0, cl.stackedY, 0);
      cushionGroup.visible = false;
      for (let c = 0; c < 12; c++) {
        const ca = (c / 12) * Math.PI * 2;
        const rad = c < 4 ? 1.75 : 4.75;
        const cm = new THREE.Mesh(cumulusGeoms[(c + idx) % 3], mats.mat_cloud_puff);
        cm.position.set(Math.cos(ca) * rad * 1.32, (c % 2) * 0.20 - 0.32, Math.sin(ca) * rad * 0.78);
        cm.rotation.y = ca * 1.3;
        cm.scale.set(1.88, 0.88, 1.52);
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

    // 背景積雲（96個）＋ 開始画面の地平線山並み上に浮かぶ遠景入道雲バンク（18個）＝計114個を3バリエーションに分配
    const allBgClouds = [];
    // 開始画角から見える遠景入道雲バンク 18個（y = 14〜30m, z = -48〜-115m, x = -55〜+55m）
    for (let h = 0; h < 18; h++) {
      const t = h / 17;
      const hx = lerp(-54.0, 54.0, t) + Math.sin(h * 2.3) * 3.8;
      const hz = -52.0 - ((h * 17) % 60);
      const hy = 15.0 + Math.sin(h * 1.45 + 0.6) * 5.5 + (h % 3) * 3.2;
      const hs = 3.2 + (h % 4) * 1.15;
      allBgClouds.push({
        x: hx, y: hy, z: hz,
        sx: hs * 1.48, sy: hs * (0.95 + (h % 3) * 0.18), sz: hs * 1.12,
        rotY: h * 0.85
      });
    }
    // 第2〜第3段階へ連続する上空視差積雲 96個
    for (let i = 0; i < 96; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const cx = side * (11.5 + ((i * 19) % 30)) + Math.sin(i) * 5.0;
      const cy = 24.0 + (i / 96) * 76.0;
      const cz = -10.0 - ((i * 13) % 42);
      const cs = 1.45 + (i % 5) * 0.56;
      allBgClouds.push({
        x: cx, y: cy, z: cz,
        sx: cs * 1.46, sy: cs * 0.86, sz: cs * 1.14,
        rotY: i * 0.62
      });
    }

    const perVarCount = Math.ceil(allBgClouds.length / 3); // 38 x 3 = 114
    for (let v = 0; v < 3; v++) {
      const inst = new THREE.InstancedMesh(cumulusGeoms[v], mats.mat_cloud_puff, perVarCount);
      inst.castShadow = false;
      inst.receiveShadow = true;
      let idxLocal = 0;
      for (let i = v; i < allBgClouds.length; i += 3) {
        const c = allBgClouds[i];
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, c.rotY, 0);
        dummy.scale.set(c.sx, c.sy, c.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(idxLocal++, dummy.matrix);
      }
      inst.count = idxLocal;
      inst.instanceMatrix.needsUpdate = true;
      cloudGroup.add(inst);
    }

    // =========================================================================
    // 空中燃料カプセル群（ひまわり種シェル＋黄金エネルギーコア 3Dメッシュ）
    // =========================================================================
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
    // 第3段階：星の近く ＆ 節理浮遊岩盤・曲木アーチ・燕尾旗・2段星見台座の頂上展望浮島
    // =========================================================================
    const stage3Group = new THREE.Group();
    scene.add(stage3Group);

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

    const starGeom = createBeveledStarGeometry(0.46, 0.21, 0.14, 0.045);
    const starCount = 160;
    const starInst = new THREE.InstancedMesh(starGeom, mats.mat_star_crystal, starCount);
    const starMeta = [];
    for (let i = 0; i < starCount; i++) {
      const sx = Math.sin(i * 4.73) * 34.0 + Math.cos(i * 2.1) * 8.0;
      const sy = 80.0 + (i / starCount) * 68.0;
      let sz = -6.0 - ((i * 11) % 38);
      if (i % 5 === 0) sz = 2.5 + (i % 4) * 1.6;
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

    const shootingStars = [];
    for (let s = 0; s < 3; s++) {
      const sm = new THREE.Mesh(starGeom, mats.mat_star_crystal);
      sm.scale.setScalar(0.85);
      stage3Group.add(sm);
      shootingStars.push({ mesh: sm, phase: s * 2.4 });
    }
    worldRefs.shootingStars = shootingStars;

    // 頂上の星空展望浮島（y = 130.0）
    const summitIsland = new THREE.Group();
    summitIsland.position.set(0, 130.0, 0);
    stage3Group.add(summitIsland);

    // (a) 上面石畳テラス（平面UV投影、上面 y = 0.45m）
    const terraceTopGeom = createPlanarTopCylinderGeometry(4.72, 4.92, 0.36, 48, 0.16);
    terraceTopGeom.translate(0, 0.27, 0); // 上面 = 0.45m
    const terraceMesh = new THREE.Mesh(terraceTopGeom, mats.mat_stone_masonry);
    terraceMesh.receiveShadow = true;
    terraceMesh.castShadow = true;
    summitIsland.add(terraceMesh);

    const terraceRim = new THREE.Mesh(new THREE.TorusGeometry(4.78, 0.16, 12, 48), mats.mat_stone_masonry);
    terraceRim.rotation.x = Math.PI * 0.5;
    terraceRim.position.y = 0.34;
    terraceRim.castShadow = true;
    terraceRim.receiveShadow = true;
    summitIsland.add(terraceRim);

    // (b) 岩肌の節理ファセットを持つ浮遊岩盤下部（mat_natural_rock）
    const cragGeom = new THREE.CylinderGeometry(4.76, 0.18, 3.15, 22, 7, false);
    cragGeom.translate(0, -1.48, 0);
    const cragPos = cragGeom.attributes.position;
    for (let i = 0; i < cragPos.count; i++) {
      const vx = cragPos.getX(i), vy = cragPos.getY(i), vz = cragPos.getZ(i);
      const t = clamp((0.10 - vy) / 3.15, 0.0, 1.0); // 0(上端) .. 1(下尖端)
      const ang = Math.atan2(vz, vx);
      const rad = Math.hypot(vx, vz);
      if (rad > 0.05) {
        const rib = 1.0 + 0.18 * Math.sin(ang * 7.0 + t * 2.2) + 0.10 * Math.cos(ang * 11.0 - t * 3.5);
        const strataLedge = 1.0 + 0.08 * Math.sin(t * Math.PI * 7.0);
        const coneCurve = Math.pow(Math.max(0.0, 1.0 - t * 0.94), 0.68) / Math.max(0.08, 1.0 - t * 0.96);
        const mul = rib * strataLedge * clamp(coneCurve, 0.65, 1.24);
        cragPos.setXYZ(i, vx * mul, vy + Math.sin(ang * 5.0) * 0.12 * t, vz * mul);
      }
    }
    cragGeom.computeVertexNormals();
    // 節理ファセットのエッジがくっきり立つようフラット寄り法線をブレンド
    const cragNonIdx = cragGeom.toNonIndexed();
    cragNonIdx.computeVertexNormals();
    const cragMesh = new THREE.Mesh(cragNonIdx, mats.mat_natural_rock);
    cragMesh.castShadow = true;
    cragMesh.receiveShadow = true;
    summitIsland.add(cragMesh);

    // 浮島周囲を漂う小さな衛星浮遊岩3個＋彫塑的積雲リング
    for (let sr = 0; sr < 3; sr++) {
      const sa = sr * 2.1 + 0.5;
      const satRock = new THREE.Mesh(rockGeoms[1], mats.mat_natural_rock);
      satRock.position.set(Math.cos(sa) * 5.85, -0.95 - sr * 0.35, Math.sin(sa) * 5.85);
      satRock.rotation.set(sr, sa, sr * 0.7);
      satRock.scale.set(1.15, 1.45, 1.05);
      summitIsland.add(satRock);
    }

    for (let c = 0; c < 10; c++) {
      const a = (c / 10) * Math.PI * 2;
      const cp = new THREE.Mesh(cumulusGeoms[c % 3], mats.mat_cloud_puff);
      cp.position.set(Math.cos(a) * 4.55, -0.58, Math.sin(a) * 4.55);
      cp.rotation.y = a;
      cp.scale.set(1.42, 0.78, 1.42);
      summitIsland.add(cp);
    }

    // (c) 4本の柱・曲木アーチ梁・風で波打つ燕尾型タペストリー旗
    const postPositions = [];
    const summitBanners = [];
    const bannerGeom = createSwallowtailBannerGeometry(0.68, 1.56);

    for (let p = 0; p < 4; p++) {
      const pa = (p / 4) * Math.PI * 2 + Math.PI * 0.25;
      const px = Math.cos(pa) * 3.75;
      const pz = Math.sin(pa) * 3.75;
      postPositions.push(new THREE.Vector3(px, 3.55, pz));

      const postPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.32, 12), mats.mat_stone_masonry);
      postPlinth.position.set(px, 0.61, pz);
      postPlinth.castShadow = true;
      postPlinth.receiveShadow = true;
      summitIsland.add(postPlinth);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 3.15, 16), mats.mat_wood_bark);
      post.position.set(px, 2.15, pz);
      post.castShadow = true;
      summitIsland.add(post);

      const postRing = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.028, 10, 20), mats.mat_metal_brass);
      postRing.rotation.x = Math.PI * 0.5;
      postRing.position.set(px, 3.45, pz);
      summitIsland.add(postRing);

      const postCap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), mats.mat_metal_brass);
      postCap.position.set(px, 3.76, pz);
      summitIsland.add(postCap);

      // 燕尾タペストリー旗＋真鍮横棒
      const bannerPivot = new THREE.Group();
      bannerPivot.position.set(px * 0.91, 3.28, pz * 0.91);
      bannerPivot.lookAt(0, 3.28, 0);
      summitIsland.add(bannerPivot);

      const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.82, 10), mats.mat_metal_brass);
      crossbar.rotation.z = Math.PI * 0.5;
      bannerPivot.add(crossbar);

      const bannerMesh = new THREE.Mesh(bannerGeom.clone(), mats.mat_fabric_strap);
      bannerMesh.castShadow = true;
      bannerPivot.add(bannerMesh);
      summitBanners.push({ mesh: bannerMesh, phase: p * 1.4 });

      const postAO = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), mats.mat_contact_ao);
      postAO.rotation.x = -Math.PI * 0.5;
      postAO.position.set(px, 0.462, pz);
      summitIsland.add(postAO);
    }
    worldRefs.summitBanners = summitBanners;

    // 4本の柱を優美に繋ぐ曲木アーチ梁
    for (let p = 0; p < 4; p++) {
      const pA = postPositions[p];
      const pB = postPositions[(p + 1) % 4];
      const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
      mid.multiplyScalar(1.06);
      mid.y = 4.28;
      const archCurve = new THREE.CatmullRomCurve3([pA, mid, pB]);
      const archBeam = new THREE.Mesh(new THREE.TubeGeometry(archCurve, 22, 0.095, 10, false), mats.mat_wood_frame);
      archBeam.castShadow = true;
      summitIsland.add(archBeam);

      const archCrest = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 10, 18), mats.mat_metal_brass);
      archCrest.position.copy(mid);
      archCrest.lookAt(0, 4.28, 0);
      summitIsland.add(archCrest);
    }

    // (d) 中央の一番星クラウンを載せる2段石造＆真鍮装飾の星見台座（ハムスター着地面 y=0.45m と干渉せず美しく囲む）
    const pedestalGroup = new THREE.Group();
    pedestalGroup.position.y = 0.45;
    summitIsland.add(pedestalGroup);

    const tier1 = new THREE.Mesh(createPlanarTopCylinderGeometry(1.12, 1.26, 0.16, 8, 0.35), mats.mat_stone_masonry);
    tier1.position.y = 0.08;
    tier1.castShadow = true;
    tier1.receiveShadow = true;
    pedestalGroup.add(tier1);

    const tier1Brass = new THREE.Mesh(new THREE.TorusGeometry(1.13, 0.028, 10, 32), mats.mat_metal_brass);
    tier1Brass.rotation.x = Math.PI * 0.5;
    tier1Brass.position.y = 0.16;
    pedestalGroup.add(tier1Brass);

    const tier2 = new THREE.Mesh(createPlanarTopCylinderGeometry(0.72, 0.84, 0.16, 8, 0.35), mats.mat_stone_masonry);
    tier2.position.y = 0.24;
    tier2.castShadow = true;
    tier2.receiveShadow = true;
    pedestalGroup.add(tier2);

    const tier2Brass = new THREE.Mesh(new THREE.TorusGeometry(0.73, 0.026, 10, 32), mats.mat_metal_brass);
    tier2Brass.rotation.x = Math.PI * 0.5;
    tier2Brass.position.y = 0.32;
    pedestalGroup.add(tier2Brass);

    const pedestalAO = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.0), mats.mat_contact_ao);
    pedestalAO.rotation.x = -Math.PI * 0.5;
    pedestalAO.position.y = 0.462;
    summitIsland.add(pedestalAO);

    const shrineCrown = buildCrownGroup(mats);
    shrineCrown.scale.setScalar(1.45);
    shrineCrown.position.set(0, 1.65, 0);
    summitIsland.add(shrineCrown);
    worldRefs.shrineCrown = shrineCrown;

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
    // カメラ左脇に追従する非文字3Dミニ雲トーテム（彫塑的ミニ積雲塊で積層数を表示）
    // =========================================================================
    const miniCumulusGeom = createWeldedSculptedIcosahedron(0.18, 3, function (x, y, z) {
      const len = Math.hypot(x, y, z) || 1.0;
      const n = fbm3D((x / len) * 2.4 + 5.1, (y / len) * 2.4, (z / len) * 2.4, 2);
      const rMul = 0.88 + n * 0.30;
      let py = y * rMul * 0.82;
      if (py < -0.04) py = -0.04 + (py + 0.04) * 0.28;
      return { x: x * rMul * 1.45, y: py, z: z * rMul * 0.95 };
    }, 0.0);

    const cloudTotemGroup = new THREE.Group();
    const miniCloudItems = [];
    for (let i = 0; i < stateEngine.cloudLayers.length; i++) {
      const mg = new THREE.Group();
      mg.position.y = i * 0.30;
      const mp = new THREE.Mesh(miniCumulusGeom, mats.mat_cloud_puff);
      mg.add(mp);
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
    buildWorld: buildWorld,
    getTerrainHeight: getTerrainHeight,
    getTerrainNormal: getTerrainNormal
  };
})(typeof window !== 'undefined' ? window : globalThis);

/*
================================================================================
【全マテリアルと使用マップ（map / bumpMap / roughnessMap 等）の対応表】
| No. | マテリアル名 (material.name) | 素材の対象物 | シェーダー/型 | 使用マップ・解像度 |
| --- | ---------------------------- | ------------ | ------------- | ------------------ |
| 01 | mat_ground_grass        | 直径340m円形草原地形・赤土小道・掘り下げ池盆地（ワールド頂点カラー併用） | MeshStandardMaterial | map (1024x1024), bumpMap (1024x1024), roughnessMap (1024x1024) |
| 02 | mat_stone_masonry       | 発進デッキ石畳天板・面取り縁石16個・階段・風車石土台・頂上テラス＆2段星見台座 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 03 | mat_natural_rock        | 3形状自然岩クラスター72個（川石・露頭岩・苔小石）・頂上浮島下部の節理浮遊岩盤 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 04 | mat_wood_bark           | 根張り切り株外皮・広葉樹/針葉樹の幹・係留丸太杭・ガマの穂・風車木塔・展望台柱 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 05 | mat_wood_frame          | 発進台木枠・補給木箱・吹き流し柱・背負い板・風車縦梁＆張り出し軒屋根・頂上曲木アーチ・傘柄 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 06 | mat_wood_endgrain       | 切り株4基および係留ボラード丸太の同心円22重年輪・乾燥割れ目断面 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 07 | mat_fabric_strap        | 背負い布ハーネス・鼻・風車羽根・吹き流し布筒・小鳥翼・頂上燕尾タペストリー旗・ハンカチ傘 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 08 | mat_metal_steel         | 左右2本のジェット圧力筒・熱焼けテンパーカラー付き放物線ベルノズル | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 09 | mat_metal_brass         | 燃料タンク蓋・配管・固定バンド・発進台8芒星コンパス象嵌＆係留金具・木箱タガ・一番星クラウン | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 10 | mat_nozzle_soot         | ジェット噴射口内壁の煤色暗部コーン・風車アーチ扉凹み・上階小窓凹み・軒裏ソフィット | MeshStandardMaterial | bumpMap (512x512), roughnessMap (512x512) |
| 11 | mat_water_pond          | 掘り下げ池の水面（深さ透過 aWaterDepth ＋ フレネル鏡面反射シェーダー拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 12 | mat_hamster_fur_gold    | 主役ハムスターのゴールデン毛並み（起毛フレネル逆光リム拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 13 | mat_hamster_fur_cream   | 主役ハムスターのクリーム腹毛・頬袋・手足・尻尾・小鳥胴（起毛フレネル逆光リム拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 14 | mat_hamster_feature     | 主役ハムスターのIBL反射する濡れ艶の瞳・口元ライン | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 15 | mat_tank_glass          | 背中中央の伸縮燃料タンク外装クリアコートガラス（縁反射＆内部透過） | MeshPhysicalMaterial | map (512x512), roughnessMap (512x512) |
| 16 | mat_fuel_liquid         | 燃料タンク内部の黄金燃料液＆液面メニスカスリング・燃料カプセル核・野花の花芯ドーム | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512) |
| 17 | mat_seed_shell          | 空中燃料カプセルおよび地上補給木箱内の縞模様ひまわり種シェル | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 18 | mat_foliage_leaf        | 5枚束草タフト320束・ガマ葉・野花茎葉・広葉樹18本・針葉樹20本・低木26株（太陽透過光拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 19 | mat_flower_petal        | 3色立体野花110株の6枚独立花冠・舞うたんぽぽ綿毛72個（クチクラ艶＋暖橙透過光拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 20 | mat_cloud_puff          | 彫塑的積雲レイヤー8層・積層雲クッション・遠景入道雲バンク18個＋背景雲96個・ミニ雲トーテム | MeshStandardMaterial + onBeforeCompile | map (512x512), bumpMap (512x512), roughnessMap (512x512) |
| 21 | mat_star_crystal        | 第3段階の立体星群160個・流れ星・王冠宝石・目回し星・燃料ハローリング | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512) |
| 22 | mat_moon_surface        | 第3段階の面取り立体三日月 | MeshStandardMaterial | map (512x512), bumpMap (512x512), roughnessMap (512x512), emissiveMap (512x512) |
| 23 | mat_nozzle_core         | 左右ジェット噴射口奥の発光燃焼コア | MeshStandardMaterial | map (512x512), emissiveMap (512x512) |
| 24 | mat_distant_mountain    | 360度3重遠景山並みリング（r=145m / 215m / 290m、頂点シェーディング＋フォグ空気遠近） | MeshStandardMaterial | bumpMap (512x512), roughnessMap (512x512) |
| 25 | mat_contact_ao          | ハムスター動的接地影（1.45x1.25）および発進台・切り株・木箱・風車・岩・樹木の乗算接触影AO | MeshBasicMaterial (Multiply CustomBlending) | map (512x512 無彩色ウォーム放射グラデーション) |
| 26 | mat_sky_dome            | 地平線基準の非線形大気グラデーション＋上層巻雲＋太陽ミー散乱＋天の川星雲ドーム | ShaderMaterial | プロシージャル大気・巻雲FBM・天の川微細星屑シェーダー |
| 27 | mat_soft_particle_splat | ソフトパーティクル・スプラット法による炎と立体陰影煙 (480粒, js/softParticleSplat.js) | ShaderMaterial | uSplatMap (512x512 Linearカーネル), uDepthMap (シーン深度バッファ) |
================================================================================
*/
