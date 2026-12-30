/**
 * js/models.js
 * 真の3Dジオメトリ＆素材別PBR/シェーダー拡張モジュール (v3 全面ルックデブ刷新版)
 *
 * 主な刷新点（5側面すべてを網羅）：
 * 1. 【表面・素材分離】
 *    - 地面 `mat_ground_grass`：26x26等方性カールフロー草地テクスチャ＋29度回転の非周期2スケールワールドマクロ変調（周期19m/47m）＋池岸ウェットゾーン（y=0.04..0.22mで濡れ暗色＆粗さ0.28化）。
 *    - 樹冠 `mat_tree_canopy` / `mat_tree_leaf_card`：単葉流用と影面黄緑発光を全廃。460枚重なり小葉テクスチャ＋外縁68枚切り抜きスプリグカード（alphaTest:0.42 & customDepthMaterial木漏れ日影）、実効粗さ0.93完全マット、内部自己遮蔽 `aCanopyOcc`（最暗部×0.28）、外縁かすめ角限定の逆光薄膜散乱。
 *    - 積雲 `mat_cloud_puff`：`fog: false`＋高度140m以遠の大気ブレンド最大22%限定。複合雲内の正規化高さ `aCloudHeight` と外縁度 `aCloudEdge` に連動し、雲頂暖白 `#fffaf0` 〜 中腹渦陰影 `#7d93b8` 〜 雲底深青紫灰 `#465a7d`（リニア乗算 0.11, 0.17, 0.30）とソフトなミー散乱縁を実現。
 *    - 誤流用解消：ハムスター鼻専用皮膚 `mat_hamster_nose`（`#d87479` 微細毛穴・粗さ0.34）、風車帆布専用生成り麻布 `mat_sail_canvas`（`#efe3c8`＋木製格子桟5本）、小鳥翼専用羽毛 `mat_bird_feather`、発進台玄武岩インレイ `mat_basalt_inlay`（`#1e222a`）＆象牙石灰岩 `mat_ivory_limestone`（`#dfd6c2`）。
 * 2. 【造形・空間設計】
 *    - 雲：単一楕円球と等間隔横一列を全廃。粒径比 1:4.4 の9〜13パフ複合積雲5種（層積雲・中積雲・雄大積雲タワー・かなとこ積乱雲・ちぎれ飛雲）を構築し、山岳背後の巨大積乱雲マッシフ5基（雲頂y=50〜68m）・非対称中層雲バンク9基（大小比5倍超）・ちぎれ飛雲18個・18クラスター非対称突破雲海リング・上昇空間の小型浮遊岩礁7基を配置。
 *    - 発進台：暗いモルタル床盤（y=0.346m）上に42個の面取り不定形3D敷石ブロック（微細段差 y=0.355..0.367m・傾き±0.014rad・4岩種色差）を立体構築。中央は彫り込み濃紺黒玄武岩盤（y=0.358m）＋厚み22mmダイヤ断面稜線の真鍮＆象牙石灰岩8芒星コンパス象嵌で16度浅仰角から鮮明に視認可能。
 *    - 樹木：広葉樹を3種の異なる樹形アーキタイプ（大樹型A 18房＋38葉房カード、段状抜け型B 15房＋34葉房カード、双幹傾き型C 14房＋30葉房カード）に分割。針葉樹は軸ずれ6段の深い切れ込み枝房化、低木は8房＋16葉房カード化。
 *    - 空間重なり：カメラ手前左右下隅（z=4.8..8.2m）に苔境界石・低木杭と麻ロープ柵・シダ＆ススキ穂・野花の前景フレーミングを追加。遠景3重山脈は4オクターブリッジドFBMによる鋭い浸食主稜線・U字谷・支尾根リブへ刷新。
 */
(function (global) {
  'use strict';

  const HamsterJet = (global.HamsterJet = global.HamsterJet || {});

  // ---------------------------------------------------------------------------
  // 等方性32bit整数ハッシュ＆3Dノイズ（Math.sin 格子干渉ゼロ）
  // ---------------------------------------------------------------------------
  function hash1(n) {
    let h = Math.imul((n * 4099) | 0, 0x27d4eb2d) ^ 0x165667b1;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }

  function hash3(x, y, z) {
    let h = Math.imul(x | 0, 0x165667b1) ^ Math.imul(y | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x9e3779b9);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10;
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
    let sum = 0.0, amp = 0.5, norm = 0.0;
    let px = x, py = y, pz = z;
    const c = 0.80, s = 0.60;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise3D(px, py, pz);
      norm += amp;
      amp *= 0.5;
      const nx = (px * c - pz * s) * 2.03 + 13.7;
      const nz = (px * s + pz * c) * 2.03 + 7.9;
      px = nx;
      py = py * 2.03 + 5.3;
      pz = nz;
    }
    return sum / norm;
  }

  // リッジドマルチフラクタル3Dノイズ（鋭い山岳浸食稜線用）
  function ridgedFbm3D(x, y, z, octaves) {
    let sum = 0.0, amp = 0.5, weight = 1.0, norm = 0.0;
    let px = x, py = y, pz = z;
    const c = 0.7986, s = 0.6018;
    for (let i = 0; i < octaves; i++) {
      let signal = 1.0 - Math.abs(2.0 * noise3D(px, py, pz) - 1.0);
      signal = signal * signal * weight;
      weight = clamp(signal * 1.85, 0.15, 1.0);
      sum += signal * amp;
      norm += amp;
      amp *= 0.5;
      const nx = (px * c - pz * s) * 2.11 + 19.1;
      const nz = (px * s + pz * c) * 2.11 + 11.3;
      px = nx;
      py = py * 2.11 + 7.1;
      pz = nz;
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

  // 非インデックス BufferGeometry 同士の安全な合体ヘルパー（position, normal, uv ＋ カスタム1D属性を保持）
  function mergeGeometries(geoms) {
    const nonIndexed = [];
    let totalVerts = 0;
    const extraAttrSet = new Set();

    for (let i = 0; i < geoms.length; i++) {
      const g = geoms[i].index ? geoms[i].toNonIndexed() : geoms[i];
      if (!g.attributes.normal) g.computeVertexNormals();
      nonIndexed.push(g);
      totalVerts += g.attributes.position.count;
      Object.keys(g.attributes).forEach(function (k) {
        if (k !== 'position' && k !== 'normal' && k !== 'uv' && g.attributes[k].itemSize === 1) {
          extraAttrSet.add(k);
        }
      });
    }

    const posArr = new Float32Array(totalVerts * 3);
    const normArr = new Float32Array(totalVerts * 3);
    const uvArr = new Float32Array(totalVerts * 2);
    const extraNames = Array.from(extraAttrSet);
    const extraArrays = {};
    for (let e = 0; e < extraNames.length; e++) {
      extraArrays[extraNames[e]] = new Float32Array(totalVerts);
    }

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

      for (let e = 0; e < extraNames.length; e++) {
        const name = extraNames[e];
        const attr = g.attributes[name];
        const dst = extraArrays[name];
        if (attr) {
          for (let k = 0; k < count; k++) {
            dst[vOffset + k] = attr.getX(k);
          }
        }
      }

      vOffset += count;
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    for (let e = 0; e < extraNames.length; e++) {
      const name = extraNames[e];
      merged.setAttribute(name, new THREE.BufferAttribute(extraArrays[name], 1));
    }
    return merged;
  }

  /**
   * 同一座標頂点を溶接して有機変位＋面積重み法線平均を行うスカルプトヘルパー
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
  // 共通地形高・池輪郭・小道距離・地形法線関数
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

    const padFlat = smoothstep(4.6, 9.5, dist);
    const wmDist = Math.hypot(x - 14.5, z - (-11.5));
    const wmFlat = smoothstep(2.6, 6.2, wmDist);
    const microMeadow = padFlat * wmFlat * (
      0.11 * Math.sin(x * 0.16 + 0.5) * Math.cos(z * 0.15 - 0.3)
    );

    const hillMask = smoothstep(17.5, 48.0, dist);
    const hills = hillMask * (
      3.5 +
      2.45 * Math.sin(x * 0.062) * Math.cos(z * 0.056) +
      1.85 * Math.cos(x * 0.034 + z * 0.041) +
      1.05 * Math.sin(x * 0.105 - z * 0.088)
    );

    const skirt = smoothstep(126.0, 168.0, dist) * 8.4;
    let h = microMeadow + hills + skirt;

    const uPond = getPondNormalizedDist(x, z);
    if (uPond < 1.24) {
      let basinY;
      if (uPond <= 1.0) {
        const shelf = Math.pow(Math.max(0.0, uPond), 1.65);
        basinY = lerp(-0.58, 0.04, shelf);
      } else {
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
  // 素材別PBRマテリアル＆シェーダー拡張構築（v3 全35マテリアル）
  // ===========================================================================
  function createMaterials(tex) {
    const mats = {};

    const defaultSunDir = new THREE.Vector3(25.0, 15.8, 9.2).normalize();
    const sharedLightingUniforms = {
      uSunDirView: { value: defaultSunDir.clone() },
      uUpDirView: { value: new THREE.Vector3(0.0, 1.0, 0.0) },
      uCameraPosWorld: { value: new THREE.Vector3(1.8, 3.2, 9.8) },
      uCloudAtmosphereColor: { value: new THREE.Color(0x6daee2) },
      uStarBlend: { value: 0.0 }
    };
    mats._sharedLightingUniforms = sharedLightingUniforms;

    // 01. 地面草原（26x26等方性カール草地 ＋ 29°回転の非周期19m/47mワールドマクロ変調 ＋ 池岸ウェットゾーン粗さ0.28分離）
    mats.mat_ground_grass = new THREE.MeshStandardMaterial({
      name: 'mat_ground_grass',
      map: tex.grassSoil.map,
      bumpMap: tex.grassSoil.bumpMap,
      bumpScale: 0.16,
      roughnessMap: tex.grassSoil.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.20,
      vertexColors: true
    });
    mats.mat_ground_grass.customProgramCacheKey = function () { return 'hj_ground_macro_wet_v3'; };
    mats.mat_ground_grass.onBeforeCompile = function (shader) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHjWorldPos;')
        .replace(
          '#include <project_vertex>',
          [
            '#include <project_vertex>',
            'vec4 hjWp = modelMatrix * vec4( transformed, 1.0 );',
            'vHjWorldPos = hjWp.xyz;'
          ].join('\n')
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'varying vec3 vHjWorldPos;',
            'float hjHash2(vec2 p) {',
            '  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));',
            '  p3 += dot(p3, p3.yzx + 33.33);',
            '  return fract((p3.x + p3.y) * p3.z);',
            '}',
            'float hjNoise2(vec2 p) {',
            '  vec2 i = floor(p);',
            '  vec2 f = fract(p);',
            '  vec2 u = f * f * (3.0 - 2.0 * f);',
            '  return mix(mix(hjHash2(i), hjHash2(i + vec2(1.0, 0.0)), u.x),',
            '             mix(hjHash2(i + vec2(0.0, 1.0)), hjHash2(i + vec2(1.0, 1.0)), u.x), u.y);',
            '}'
          ].join('\n')
        )
        .replace(
          '#include <color_fragment>',
          [
            '#include <color_fragment>',
            '// ワールド座標を29度回転させた非周期マクロノイズ（周期19mおよび47m）でタイル反復と斜め筋を完全解消',
            'vec2 hjRotXZ = vec2(vHjWorldPos.x * 0.87462 - vHjWorldPos.z * 0.48481, vHjWorldPos.x * 0.48481 + vHjWorldPos.z * 0.87462);',
            'float hjMacro19 = hjNoise2(hjRotXZ / 19.0) * 0.65 + hjNoise2(hjRotXZ / 8.7 + vec2(5.2, 3.1)) * 0.35;',
            'float hjMacro47 = hjNoise2(hjRotXZ / 47.0 + vec2(11.4, 7.8));',
            'float hjValMod = mix(0.76, 1.16, clamp(hjMacro19 * 0.58 + hjMacro47 * 0.42, 0.0, 1.0));',
            'vec3 hjLushTint = vec3(0.86, 1.04, 0.84);',
            'vec3 hjWarmStrawTint = vec3(1.12, 1.04, 0.82);',
            'vec3 hjMacroHue = mix(hjLushTint, hjWarmStrawTint, smoothstep(0.32, 0.78, hjMacro47));',
            'diffuseColor.rgb *= hjValMod * hjMacroHue;',
            '// 池水面 y=0.04m 〜 y=0.22m の岸辺ウェットゾーン（濡れ色暗化 ×0.52）',
            'float hjPondDist = length(vHjWorldPos.xz - vec2(-12.5, -7.5));',
            'float hjWetZone = smoothstep(0.23, 0.035, vHjWorldPos.y) * smoothstep(9.2, 7.2, hjPondDist);',
            'diffuseColor.rgb *= mix(1.0, 0.52, hjWetZone);'
          ].join('\n')
        )
        .replace(
          '#include <roughnessmap_fragment>',
          [
            '#include <roughnessmap_fragment>',
            'float hjPondDistR = length(vHjWorldPos.xz - vec2(-12.5, -7.5));',
            'float hjWetRoughMask = smoothstep(0.23, 0.035, vHjWorldPos.y) * smoothstep(9.2, 7.2, hjPondDistR);',
            'roughnessFactor = mix(roughnessFactor, 0.28, hjWetRoughMask);'
          ].join('\n')
        );
    };

    // 02. 発進台3D立体敷石専用マテリアル（1024x1024 非反復3階層敷石マップ＋4岩種バリエーション）
    mats.mat_launchpad_flagstone = new THREE.MeshStandardMaterial({
      name: 'mat_launchpad_flagstone',
      map: tex.launchpadFlagstone.map,
      bumpMap: tex.launchpadFlagstone.bumpMap,
      bumpScale: 0.20,
      roughnessMap: tex.launchpadFlagstone.roughnessMap,
      roughness: 0.83,
      metalness: 0.02,
      envMapIntensity: 0.26,
      vertexColors: false
    });

    // 03. 加工石積み（風車石土台・階段・頂上テラス＆台座）
    mats.mat_stone_masonry = new THREE.MeshStandardMaterial({
      name: 'mat_stone_masonry',
      map: tex.stone.map,
      bumpMap: tex.stone.bumpMap,
      bumpScale: 0.18,
      roughnessMap: tex.stone.roughnessMap,
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.28,
      vertexColors: false
    });

    // 04. 発進台中央コンパス基盤・深暗玄武岩インレイ (#1e222a)
    mats.mat_basalt_inlay = new THREE.MeshStandardMaterial({
      name: 'mat_basalt_inlay',
      color: new THREE.Color(0x1e222a),
      bumpMap: tex.naturalRock.bumpMap,
      bumpScale: 0.06,
      roughnessMap: tex.naturalRock.roughnessMap,
      roughness: 0.76,
      metalness: 0.04,
      envMapIntensity: 0.20
    });

    // 05. 発進台コンパス副方位・象牙石灰岩インレイ (#dfd6c2)
    mats.mat_ivory_limestone = new THREE.MeshStandardMaterial({
      name: 'mat_ivory_limestone',
      color: new THREE.Color(0xebe2ce),
      map: tex.launchpadFlagstone.map,
      bumpMap: tex.launchpadFlagstone.bumpMap,
      bumpScale: 0.05,
      roughnessMap: tex.launchpadFlagstone.roughnessMap,
      roughness: 0.64,
      metalness: 0.02,
      envMapIntensity: 0.32
    });

    // 06. 自然岩（池岸ウェットゾーンでの濡れ艶分離対応、setColorAt 用に vertexColors: false）
    mats.mat_natural_rock = new THREE.MeshStandardMaterial({
      name: 'mat_natural_rock',
      map: tex.naturalRock.map,
      bumpMap: tex.naturalRock.bumpMap,
      bumpScale: 0.22,
      roughnessMap: tex.naturalRock.roughnessMap,
      roughness: 0.89,
      metalness: 0.0,
      envMapIntensity: 0.24,
      vertexColors: false
    });
    mats.mat_natural_rock.customProgramCacheKey = function () { return 'hj_natural_rock_wet_v3'; };
    mats.mat_natural_rock.onBeforeCompile = function (shader) {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHjRockWorld;')
        .replace(
          '#include <project_vertex>',
          [
            '#include <project_vertex>',
            'vec4 hjRwp = vec4( transformed, 1.0 );',
            '#ifdef USE_INSTANCING',
            '  hjRwp = instanceMatrix * hjRwp;',
            '#endif',
            'hjRwp = modelMatrix * hjRwp;',
            'vHjRockWorld = hjRwp.xyz;'
          ].join('\n')
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHjRockWorld;')
        .replace(
          '#include <color_fragment>',
          [
            '#include <color_fragment>',
            'float rPondDist = length(vHjRockWorld.xz - vec2(-12.5, -7.5));',
            'float rWet = smoothstep(0.24, 0.04, vHjRockWorld.y) * smoothstep(9.5, 7.0, rPondDist);',
            'diffuseColor.rgb *= mix(1.0, 0.50, rWet);'
          ].join('\n')
        )
        .replace(
          '#include <roughnessmap_fragment>',
          [
            '#include <roughnessmap_fragment>',
            'float rPondDist2 = length(vHjRockWorld.xz - vec2(-12.5, -7.5));',
            'float rWet2 = smoothstep(0.24, 0.04, vHjRockWorld.y) * smoothstep(9.5, 7.0, rPondDist2);',
            'roughnessFactor = mix(roughnessFactor, 0.26, rWet2);'
          ].join('\n')
        );
    };

    // 07. 樹皮（深い縦溝を持つ完全マット誘電体）
    mats.mat_wood_bark = new THREE.MeshStandardMaterial({
      name: 'mat_wood_bark',
      map: tex.woodBark.map,
      bumpMap: tex.woodBark.bumpMap,
      bumpScale: 0.24,
      roughnessMap: tex.woodBark.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.20
    });

    // 08. 加工木枠（発進台木枠・木箱・背負い板・風車梁＆格子桟・頂上曲木アーチ）
    mats.mat_wood_frame = new THREE.MeshStandardMaterial({
      name: 'mat_wood_frame',
      map: tex.woodCarved.map,
      bumpMap: tex.woodCarved.bumpMap,
      bumpScale: 0.11,
      roughnessMap: tex.woodCarved.roughnessMap,
      roughness: 0.70,
      metalness: 0.02,
      envMapIntensity: 0.28
    });

    // 09. 切り株・丸太断面（同心円年輪22重・心材/辺材・乾燥割れ目）
    mats.mat_wood_endgrain = new THREE.MeshStandardMaterial({
      name: 'mat_wood_endgrain',
      map: tex.woodEndGrain.map,
      bumpMap: tex.woodEndGrain.bumpMap,
      bumpScale: 0.15,
      roughnessMap: tex.woodEndGrain.roughnessMap,
      roughness: 0.85,
      metalness: 0.0,
      envMapIntensity: 0.22
    });

    // 10. 茜色織り布（ハーネス・吹き流し・燕尾タペストリー旗・緊急ハンカチ傘専用）
    mats.mat_fabric_strap = new THREE.MeshStandardMaterial({
      name: 'mat_fabric_strap',
      map: tex.fabric.map,
      bumpMap: tex.fabric.bumpMap,
      bumpScale: 0.14,
      roughnessMap: tex.fabric.roughnessMap,
      roughness: 0.89,
      metalness: 0.0,
      envMapIntensity: 0.22,
      side: THREE.DoubleSide
    });

    // 11. 風車羽根＆麻ロープ専用・生成りアイボリー麻帆布 (#efe3c8、太陽光透過SSS付き)
    mats.mat_sail_canvas = new THREE.MeshStandardMaterial({
      name: 'mat_sail_canvas',
      map: tex.sailCanvas.map,
      bumpMap: tex.sailCanvas.bumpMap,
      bumpScale: 0.12,
      roughnessMap: tex.sailCanvas.roughnessMap,
      roughness: 0.89,
      metalness: 0.0,
      envMapIntensity: 0.22,
      side: THREE.DoubleSide
    });
    mats.mat_sail_canvas.customProgramCacheKey = function () { return 'hj_sail_canvas_sss_v3'; };
    mats.mat_sail_canvas.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;')
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 sailView = normalize( vViewPosition );',
            'float sailBackSun = pow( clamp( dot( -uSunDirView, sailView ), 0.0, 1.0 ), 2.2 ) * 0.24;',
            'gl_FragColor.rgb += sailBackSun * vec3( 0.96, 0.84, 0.58 ) * diffuseColor.rgb;',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 12. ハムスターの鼻専用・しっとりした淡紅色皮膚質感 (#d87479、微細毛穴バンプ、織り布ステッチ一切なし)
    mats.mat_hamster_nose = new THREE.MeshStandardMaterial({
      name: 'mat_hamster_nose',
      map: tex.noseSkin.map,
      bumpMap: tex.noseSkin.bumpMap,
      bumpScale: 0.018,
      roughnessMap: tex.noseSkin.roughnessMap,
      roughness: 0.34,
      metalness: 0.0,
      envMapIntensity: 0.65
    });
    mats.mat_hamster_nose.customProgramCacheKey = function () { return 'hj_nose_skin_sss_v3'; };
    mats.mat_hamster_nose.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;')
        .replace(
          '#include <tonemapping_fragment>',
          [
            'float noseSss = smoothstep( -0.35, 0.75, dot( normal, uSunDirView ) ) * 0.08;',
            'gl_FragColor.rgb += noseSss * vec3( 0.88, 0.26, 0.30 );',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 13. 小鳥の翼専用・柔らかな羽毛マテリアル（織り布誤流用を解消）
    mats.mat_bird_feather = new THREE.MeshStandardMaterial({
      name: 'mat_bird_feather',
      map: tex.birdFeather.map,
      bumpMap: tex.birdFeather.bumpMap,
      bumpScale: 0.06,
      roughnessMap: tex.birdFeather.roughnessMap,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.26
    });

    // 14. ブラッシュド鋼（鋭いIBL環境反射＋ノズル下端熱焼けテンパー）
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

    // 15. 研磨真鍮（高輝度環境反射・発進台主方位ダイヤ稜線）
    mats.mat_metal_brass = new THREE.MeshStandardMaterial({
      name: 'mat_metal_brass',
      color: new THREE.Color(0xf4d27a),
      map: tex.metalBrass.map,
      bumpMap: tex.metalBrass.bumpMap,
      bumpScale: 0.055,
      roughnessMap: tex.metalBrass.roughnessMap,
      roughness: 0.20,
      metalness: 0.90,
      envMapIntensity: 1.42
    });

    // 16. 煤色暗部コーン・建築凹み暗部（ノズル内壁・風車扉/窓凹み・軒裏ソフィットの引き締まった暗部アンカー）
    mats.mat_nozzle_soot = new THREE.MeshStandardMaterial({
      name: 'mat_nozzle_soot',
      color: new THREE.Color(0x0f1219),
      bumpMap: tex.metalSteel.bumpMap,
      bumpScale: 0.05,
      roughnessMap: tex.metalSteel.roughnessMap,
      roughness: 0.90,
      metalness: 0.06,
      envMapIntensity: 0.10,
      side: THREE.DoubleSide
    });

    // 17. 池の水面（深さによる水底透過と視線角フレネル鏡面反射）
    mats.mat_water_pond = new THREE.MeshStandardMaterial({
      name: 'mat_water_pond',
      map: tex.water.map,
      bumpMap: tex.water.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.water.roughnessMap,
      roughness: 0.08,
      metalness: 0.12,
      envMapIntensity: 1.48,
      transparent: true,
      opacity: 0.84
    });
    mats.mat_water_pond.customProgramCacheKey = function () { return 'hj_water_fresnel_v3'; };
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
            'vec3 deepPondLinear = vec3( 0.004, 0.046, 0.068 );',
            'vec3 skyReflectLinear = vec3( 0.42, 0.68, 0.92 );',
            'gl_FragColor.rgb = mix( gl_FragColor.rgb, deepPondLinear + gl_FragColor.rgb * 0.34, clamp( vWaterDepth * 0.76, 0.0, 0.82 ) );',
            'gl_FragColor.rgb += skyReflectLinear * wFresnel * 0.38;',
            'float shoreSoft = smoothstep( 0.0, 0.07, vWaterDepth );',
            'float depthOpacity = mix( 0.48, 0.95, clamp( vWaterDepth * 0.78 + wFresnel * 0.58, 0.0, 1.0 ) );',
            'gl_FragColor.a = depthOpacity * ( 0.30 + 0.70 * shoreSoft );',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 18 & 19. ハムスター毛並み（太陽光方向マスク付きフレネルリム ＋ ベルト下・首元・脇下頂点AO減衰 ×0.62）
    function attachFurRimShader(mat, keyName) {
      mat.customProgramCacheKey = function () { return keyName; };
      mat.onBeforeCompile = function (shader) {
        shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aFurOcc;\nvarying float vFurOcc;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFurOcc = aFurOcc;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;\nvarying float vFurOcc;')
          .replace(
            '#include <color_fragment>',
            [
              '#include <color_fragment>',
              'diffuseColor.rgb *= ( 1.0 - 0.38 * clamp( vFurOcc, 0.0, 1.0 ) );'
            ].join('\n')
          )
          .replace(
            '#include <tonemapping_fragment>',
            [
              'vec3 furViewDir = normalize( vViewPosition );',
              'float furSunMask = 0.18 + 0.82 * smoothstep( -0.25, 0.55, dot( normal, uSunDirView ) );',
              'float furRim = pow( 1.0 - clamp( dot( normal, furViewDir ), 0.0, 1.0 ), 3.2 ) * 0.28 * furSunMask * ( 1.0 - 0.45 * clamp( vFurOcc, 0.0, 1.0 ) );',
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
      roughness: 0.91,
      metalness: 0.0,
      envMapIntensity: 0.26
    });
    attachFurRimShader(mats.mat_hamster_fur_gold, 'hj_fur_gold_rim_v3');

    mats.mat_hamster_fur_cream = new THREE.MeshStandardMaterial({
      name: 'mat_hamster_fur_cream',
      map: tex.furCream.map,
      bumpMap: tex.furCream.bumpMap,
      bumpScale: 0.056,
      roughnessMap: tex.furCream.roughnessMap,
      roughness: 0.91,
      metalness: 0.0,
      envMapIntensity: 0.26
    });
    attachFurRimShader(mats.mat_hamster_fur_cream, 'hj_fur_cream_rim_v3');

    // 20. 瞳・口元（IBL空ハイライトを映す濡れた艶）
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

    // 21. 伸縮燃料タンク外装クリアコートガラス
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

    // 22. 黄金液体燃料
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

    // 23. ひまわり種シェル外殻
    mats.mat_seed_shell = new THREE.MeshStandardMaterial({
      name: 'mat_seed_shell',
      map: tex.seedShell.map,
      bumpMap: tex.seedShell.bumpMap,
      bumpScale: 0.08,
      roughnessMap: tex.seedShell.roughnessMap,
      roughness: 0.52,
      metalness: 0.05,
      envMapIntensity: 0.42
    });

    // 24. 樹冠専用マテリアル mat_tree_canopy（完全マット roughness:0.93, envMapIntensity:0.15, 影面発光ゼロ, 内部AO ×0.28）
    function attachTreeCanopyShader(mat, keyName) {
      mat.customProgramCacheKey = function () { return keyName; };
      mat.onBeforeCompile = function (shader) {
        shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute float aCanopyOcc;\nvarying float vCanopyOcc;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCanopyOcc = aCanopyOcc;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;\nvarying float vCanopyOcc;')
          .replace(
            '#include <color_fragment>',
            [
              '#include <color_fragment>',
              '// 樹冠下部・内奥の自己遮蔽AO乗算（最暗部 ×0.28 で深い葉陰を形成）',
              'float canopyAO = 1.0 - 0.72 * clamp( vCanopyOcc, 0.0, 1.0 );',
              'diffuseColor.rgb *= canopyAO;'
            ].join('\n')
          )
          .replace(
            '#include <tonemapping_fragment>',
            [
              '// 影面全体の発光を廃止し、外縁シルエットのかすめ角かつ太陽光が背後から差す箇所のみに限定した薄膜散乱',
              'vec3 leafViewDir = normalize( vViewPosition );',
              'float rimMask = pow( 1.0 - clamp( dot( normal, leafViewDir ), 0.0, 1.0 ), 2.8 );',
              'float sunGrazing = smoothstep( -0.25, 0.55, dot( normal, uSunDirView ) );',
              'float backSun = pow( clamp( dot( -uSunDirView, leafViewDir ), 0.0, 1.0 ), 2.6 );',
              'float outerMask = 1.0 - 0.68 * clamp( vCanopyOcc, 0.0, 1.0 );',
              'float canopySss = rimMask * ( 0.12 * sunGrazing + 0.26 * backSun ) * outerMask;',
              'gl_FragColor.rgb += canopySss * vec3( 0.28, 0.66, 0.05 ) * ( 0.35 + 0.85 * diffuseColor.rgb );',
              '#include <tonemapping_fragment>'
            ].join('\n')
          );
      };
    }

    mats.mat_tree_canopy = new THREE.MeshStandardMaterial({
      name: 'mat_tree_canopy',
      map: tex.treeCanopy.map,
      bumpMap: tex.treeCanopy.bumpMap,
      bumpScale: 0.26,
      roughnessMap: tex.treeCanopy.roughnessMap,
      roughness: 0.93,
      metalness: 0.0,
      envMapIntensity: 0.15,
      vertexColors: false
    });
    attachTreeCanopyShader(mats.mat_tree_canopy, 'hj_tree_canopy_v3');

    // 25. 樹冠外縁切り抜き葉房カード専用 mat_tree_leaf_card（alphaTest: 0.42 ＋ 木漏れ日シャドウ用 customDepthMaterial）
    mats.mat_tree_leaf_card = new THREE.MeshStandardMaterial({
      name: 'mat_tree_leaf_card',
      map: tex.treeLeafCard.map,
      bumpMap: tex.treeLeafCard.bumpMap,
      bumpScale: 0.20,
      roughnessMap: tex.treeLeafCard.roughnessMap,
      alphaMap: tex.treeLeafCard.alphaMap,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.15,
      vertexColors: false
    });
    attachTreeCanopyShader(mats.mat_tree_leaf_card, 'hj_tree_leaf_card_v3');

    mats._leafCardDepthMaterial = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      alphaMap: tex.treeLeafCard.alphaMap,
      alphaTest: 0.42
    });

    // 26. 草タフト・ガマ・シダ葉（単葉テクスチャ専用、樹木への流用を全廃）
    mats.mat_foliage_leaf = new THREE.MeshStandardMaterial({
      name: 'mat_foliage_leaf',
      map: tex.leaf.map,
      bumpMap: tex.leaf.bumpMap,
      bumpScale: 0.09,
      roughnessMap: tex.leaf.roughnessMap,
      roughness: 0.86,
      metalness: 0.0,
      envMapIntensity: 0.22,
      side: THREE.DoubleSide,
      vertexColors: false
    });
    mats.mat_foliage_leaf.customProgramCacheKey = function () { return 'hj_grass_blade_sss_v3'; };
    mats.mat_foliage_leaf.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;')
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 bladeViewDir = normalize( vViewPosition );',
            'float bladeBackSun = pow( clamp( dot( -uSunDirView, bladeViewDir ), 0.0, 1.0 ), 2.5 ) * 0.24;',
            'gl_FragColor.rgb += bladeBackSun * vec3( 0.30, 0.72, 0.05 ) * ( 0.40 + 0.80 * diffuseColor.rgb );',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 27. 花弁（みずみずしいクチクラ艶＋逆光透過光）
    mats.mat_flower_petal = new THREE.MeshStandardMaterial({
      name: 'mat_flower_petal',
      map: tex.petal.map,
      bumpMap: tex.petal.bumpMap,
      bumpScale: 0.05,
      roughnessMap: tex.petal.roughnessMap,
      roughness: 0.54,
      metalness: 0.0,
      envMapIntensity: 0.36,
      side: THREE.DoubleSide,
      vertexColors: false
    });
    mats.mat_flower_petal.customProgramCacheKey = function () { return 'hj_petal_sss_v3'; };
    mats.mat_flower_petal.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunDirView;')
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 petalViewDir = normalize( vViewPosition );',
            'float petalSss = pow( clamp( dot( -uSunDirView, petalViewDir ), 0.0, 1.0 ), 2.4 ) * 0.28;',
            'gl_FragColor.rgb += petalSss * diffuseColor.rgb * vec3( 1.0, 0.48, 0.12 );',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 28. 複合積雲マテリアル mat_cloud_puff（fog:false、雲塊高さ aCloudHeight 連動の深青紫灰 #465a7d 雲底陰影＋ソフト縁散乱）
    mats.mat_cloud_puff = new THREE.MeshStandardMaterial({
      name: 'mat_cloud_puff',
      map: tex.cloud.map,
      bumpMap: tex.cloud.bumpMap,
      bumpScale: 0.11,
      roughnessMap: tex.cloud.roughnessMap,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.22,
      fog: false
    });
    mats.mat_cloud_puff.customProgramCacheKey = function () { return 'hj_composite_cloud_v3'; };
    mats.mat_cloud_puff.onBeforeCompile = function (shader) {
      shader.uniforms.uSunDirView = sharedLightingUniforms.uSunDirView;
      shader.uniforms.uUpDirView = sharedLightingUniforms.uUpDirView;
      shader.uniforms.uCameraPosWorld = sharedLightingUniforms.uCameraPosWorld;
      shader.uniforms.uCloudAtmosphereColor = sharedLightingUniforms.uCloudAtmosphereColor;
      shader.uniforms.uStarBlend = sharedLightingUniforms.uStarBlend;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'attribute float aCloudHeight;',
            'attribute float aCloudEdge;',
            'varying float vCloudHeight;',
            'varying float vCloudEdge;',
            'varying vec3 vCloudWorldPos;'
          ].join('\n')
        )
        .replace(
          '#include <project_vertex>',
          [
            '#include <project_vertex>',
            'vCloudHeight = aCloudHeight;',
            'vCloudEdge = aCloudEdge;',
            'vec4 hjCwp = vec4( transformed, 1.0 );',
            '#ifdef USE_INSTANCING',
            '  hjCwp = instanceMatrix * hjCwp;',
            '#endif',
            'hjCwp = modelMatrix * hjCwp;',
            'vCloudWorldPos = hjCwp.xyz;'
          ].join('\n')
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          [
            '#include <common>',
            'uniform vec3 uSunDirView;',
            'uniform vec3 uUpDirView;',
            'uniform vec3 uCameraPosWorld;',
            'uniform vec3 uCloudAtmosphereColor;',
            'uniform float uStarBlend;',
            'varying float vCloudHeight;',
            'varying float vCloudEdge;',
            'varying vec3 vCloudWorldPos;'
          ].join('\n')
        )
        .replace(
          '#include <tonemapping_fragment>',
          [
            'vec3 cViewDir = normalize( vViewPosition );',
            'float worldUpN = dot( normal, normalize( uUpDirView ) );',
            'float sunN = dot( normal, normalize( uSunDirView ) );',
            '',
            '// 複合雲塊内の正規化高さ aCloudHeight (0=雲底フラットベース .. 1=雲頂タレット) と法線による多層セルフシャドウ',
            'float macroBaseMask = smoothstep( 0.44, 0.04, vCloudHeight );',
            'float normalBellyMask = smoothstep( 0.36, -0.62, worldUpN );',
            'float deepBaseMask = clamp( macroBaseMask * 0.72 + normalBellyMask * 0.56 - max(0.0, sunN) * 0.20, 0.0, 1.0 );',
            'float midCreviceMask = smoothstep( 0.72, 0.22, vCloudHeight ) * smoothstep( 0.45, -0.25, sunN );',
            '',
            '// 中腹渦陰影 #7d93b8 (linear ≈ 0.21, 0.29, 0.48) 〜 雲底深青紫灰 #465a7d (linear ≈ 0.11, 0.17, 0.30)',
            'vec3 midCreviceCol = vec3( 0.21, 0.29, 0.48 );',
            'vec3 deepBellyCol = vec3( 0.11, 0.17, 0.30 );',
            'gl_FragColor.rgb *= mix( vec3( 1.0 ), midCreviceCol, midCreviceMask * 0.62 );',
            'gl_FragColor.rgb = mix( gl_FragColor.rgb, gl_FragColor.rgb * 0.22 + deepBellyCol * 0.85, deepBaseMask * 0.86 );',
            '',
            '// 雲頂タレット陽当たり部の暖白ハイライト (#fffaf0)',
            'float crownSun = smoothstep( 0.52, 0.96, vCloudHeight ) * smoothstep( -0.05, 0.75, sunN );',
            'gl_FragColor.rgb += crownSun * vec3( 0.16, 0.14, 0.10 ) * ( 1.0 - uStarBlend * 0.65 );',
            '',
            '// 硬い輪郭線を消すソフトな外縁大気馴染み＆ミー散乱リム',
            'float grazing = pow( 1.0 - clamp( dot( normal, cViewDir ), 0.0, 1.0 ), 2.2 );',
            'float softFringe = clamp( grazing * ( 0.45 + 0.55 * vCloudEdge ), 0.0, 0.72 );',
            'float sunForward = pow( clamp( dot( -uSunDirView, cViewDir ), 0.0, 1.0 ), 2.0 );',
            'vec3 mieWarm = vec3( 1.0, 0.95, 0.85 ) * ( 0.10 + 0.22 * sunForward ) * ( 0.35 + 0.65 * vCloudHeight );',
            'gl_FragColor.rgb = mix( gl_FragColor.rgb, uCloudAtmosphereColor, softFringe * 0.42 );',
            'gl_FragColor.rgb += grazing * mieWarm * ( 1.0 - deepBaseMask * 0.65 );',
            '',
            '// 距離140m以遠のみ高度連動の大気色を最大22%だけブレンド（地上白フォグによる陰影消失を完全防止）',
            'float cloudDist = length( vCloudWorldPos - uCameraPosWorld );',
            'float farAtmo = smoothstep( 140.0, 310.0, cloudDist ) * 0.22;',
            'gl_FragColor.rgb = mix( gl_FragColor.rgb, uCloudAtmosphereColor, farAtmo );',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };

    // 29. 星結晶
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

    // 30. 月面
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

    // 31. ノズル奥の発光コア
    mats.mat_nozzle_core = new THREE.MeshStandardMaterial({
      name: 'mat_nozzle_core',
      map: tex.nozzleCore.map,
      emissive: new THREE.Color(0xff7b1c),
      emissiveMap: tex.nozzleCore.map,
      emissiveIntensity: 0.90,
      roughness: 0.30,
      metalness: 0.10
    });

    // 32. 360度3重遠景浸食山脈（リッジドFBM頂点シェーディング＋フォグ空気遠近）
    mats.mat_distant_mountain = new THREE.MeshStandardMaterial({
      name: 'mat_distant_mountain',
      bumpMap: tex.naturalRock.bumpMap,
      bumpScale: 0.11,
      roughnessMap: tex.naturalRock.roughnessMap,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.16,
      vertexColors: true
    });

    // 33. ソリッド乗算接触影AOデカール（中心 rgb(18,20,18) 引き締め版、opacity: 0.92）
    mats.mat_contact_ao = new THREE.MeshBasicMaterial({
      name: 'mat_contact_ao',
      map: tex.contactAO.map,
      transparent: true,
      opacity: 0.92,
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

    // 34. 外周オーバーハング専用リング乗算接触影AO（発進台木枠外周・風車石土台外周直下に濃い接地暗部を形成）
    mats.mat_ring_ao = new THREE.MeshBasicMaterial({
      name: 'mat_ring_ao',
      map: tex.ringOverhangAO.map,
      transparent: true,
      opacity: 0.94,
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

    // 35. 非線形大気グラデーション＋上層巻雲＋新太陽方向ミー散乱＋天の川星雲スカイドーム
    mats.mat_sky_dome = new THREE.ShaderMaterial({
      name: 'mat_sky_dome',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color(0x0e3f8e) },
        uMidColor: { value: new THREE.Color(0x3a8fd9) },
        uBotColor: { value: new THREE.Color(0xc8e5f0) },
        uLowerHazeColor: { value: new THREE.Color(0x7aa4b6) },
        uSunDir: { value: defaultSunDir.clone() },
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
        '  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));',
        '  p3 += dot(p3, p3.yzx + 33.33);',
        '  return fract((p3.x + p3.y) * p3.z);',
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
        '  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);',
        '  for (int i = 0; i < 4; i++) {',
        '    s += a * noiseSky(p);',
        '    p = rot * p * 2.07 + vec2(13.1, 7.7);',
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
        '  if (d.y > 0.06 && uStarBlend < 0.95) {',
        '    vec2 skyUV = d.xz / (d.y + 0.22);',
        '    float wisp = fbmSky(vec2(skyUV.x * 1.45 + uTime * 0.008, skyUV.y * 3.2 - skyUV.x * 0.55));',
        '    float wisp2 = fbmSky(vec2(skyUV.x * 2.9 - wisp * 1.4, skyUV.y * 5.6));',
        '    float cirrusBand = smoothstep(0.10, 0.24, d.y) * smoothstep(0.68, 0.36, d.y);',
        '    float cirrus = smoothstep(0.54, 0.84, wisp * 0.62 + wisp2 * 0.48) * cirrusBand;',
        '    col = mix(col, mix(vec3(0.93, 0.97, 1.0), uBotColor, 0.22), cirrus * 0.32 * (1.0 - uStarBlend));',
        '  }',
        '',
        '  float sunAmt = max(0.0, dot(d, normalize(uSunDir)));',
        '  vec3 sunGlow = vec3(1.0, 0.85, 0.55) * pow(sunAmt, 9.0) * 0.24 + vec3(1.0, 0.95, 0.82) * pow(sunAmt, 56.0) * 0.38;',
        '  col += sunGlow * (1.0 - uStarBlend * 0.80);',
        '',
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

  // ひまわり種シェル共通ジオメトリ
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

  // 王冠（一番星クラウン）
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
   * 主役ハムスター＋2連ジェットバックパック＋中央伸縮クリアコート燃料タンクのリグ構築（v3：専用鼻肌・ベルト下AO・ヒゲ8本・小毛房追加）
   */
  function buildHamsterRig(mats) {
    const root = new THREE.Group();
    const bodyTiltPivot = new THREE.Group();
    root.add(bodyTiltPivot);

    // 1. 洋梨型のぷっくり胴体（ハーネスベルト下・首元・脇下の頂点AO aFurOcc を焼き込み）
    const torsoPts = [];
    const steps = 28;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = -0.52 + t * 1.02;
      const sinP = Math.max(0.0, Math.sin(t * Math.PI));
      const pearBulge = 1.0 + 0.22 * Math.cos(t * Math.PI * 1.15);
      const r = Math.max(0.001, 0.46 * Math.pow(sinP, 0.58) * pearBulge);
      torsoPts.push(new THREE.Vector2(r, y));
    }
    const torsoGeom = new THREE.LatheGeometry(torsoPts, 36);
    const tPos = torsoGeom.attributes.position;
    const torsoOcc = new Float32Array(tPos.count);
    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i), vy = tPos.getY(i), vz = tPos.getZ(i);
      const ax = Math.abs(vx);
      // 肩ストラップ軌道・胸ベルト下・首元・背面バックパック接地部・股下に食い込みAOを付与
      const strapDist = Math.abs(ax - 0.29);
      const strapOcc = smoothstep(0.11, 0.0, strapDist) * smoothstep(-0.30, -0.10, vy) * smoothstep(0.45, 0.28, vy);
      const chestOcc = smoothstep(0.09, 0.0, Math.abs(vy - 0.03)) * smoothstep(0.18, 0.36, vz) * smoothstep(0.36, 0.22, ax);
      const neckOcc = smoothstep(0.28, 0.44, vy) * 0.55;
      const backplateOcc = smoothstep(-0.14, -0.34, vz) * smoothstep(0.42, 0.18, Math.hypot(vx, vy - 0.04)) * 0.85;
      const underOcc = smoothstep(-0.22, -0.48, vy) * 0.55;
      torsoOcc[i] = clamp(Math.max(strapOcc, chestOcc, neckOcc, backplateOcc, underOcc), 0.0, 1.0);
    }
    torsoGeom.setAttribute('aFurOcc', new THREE.BufferAttribute(torsoOcc, 1));

    const torsoMesh = new THREE.Mesh(torsoGeom, mats.mat_hamster_fur_gold);
    torsoMesh.scale.set(1.02, 1.0, 0.94);
    torsoMesh.castShadow = true;
    torsoMesh.receiveShadow = true;
    bodyTiltPivot.add(torsoMesh);

    const bellyGeom = new THREE.SphereGeometry(0.41, 32, 24);
    const bPos = bellyGeom.attributes.position;
    const bellyOcc = new Float32Array(bPos.count);
    for (let i = 0; i < bPos.count; i++) {
      const vy = bPos.getY(i), vz = bPos.getZ(i);
      const beltBand = smoothstep(0.09, 0.0, Math.abs(vy - 0.08)) * smoothstep(0.10, 0.28, vz) * 0.85;
      const bottomShade = smoothstep(-0.10, -0.38, vy) * 0.45;
      bellyOcc[i] = clamp(Math.max(beltBand, bottomShade), 0.0, 1.0);
    }
    bellyGeom.setAttribute('aFurOcc', new THREE.BufferAttribute(bellyOcc, 1));

    const bellyMesh = new THREE.Mesh(bellyGeom, mats.mat_hamster_fur_cream);
    bellyMesh.scale.set(0.84, 0.96, 0.55);
    bellyMesh.position.set(0.0, -0.06, 0.24);
    bellyMesh.castShadow = true;
    bellyMesh.receiveShadow = false;
    bodyTiltPivot.add(bellyMesh);

    // 2. 頭部・頬袋・耳・瞳・専用鼻肌・ヒゲ左右各4本・毛房タフト
    const headGroup = new THREE.Group();
    headGroup.position.set(0.0, 0.50, 0.04);
    bodyTiltPivot.add(headGroup);

    const headGeom = new THREE.SphereGeometry(0.40, 36, 28);
    const hPos = headGeom.attributes.position;
    const headOcc = new Float32Array(hPos.count);
    for (let i = 0; i < hPos.count; i++) {
      const vy = hPos.getY(i);
      headOcc[i] = smoothstep(-0.12, -0.36, vy) * 0.65;
    }
    headGeom.setAttribute('aFurOcc', new THREE.BufferAttribute(headOcc, 1));

    const headMesh = new THREE.Mesh(headGeom, mats.mat_hamster_fur_gold);
    headMesh.scale.set(1.06, 0.96, 0.98);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headGroup.add(headMesh);

    // 頭頂＆頬脇のふわふわ小毛房（シルエットに生き物らしい毛束感を追加）
    const tuftConeGeom = new THREE.ConeGeometry(0.052, 0.14, 10);
    tuftConeGeom.translate(0, 0.06, 0);
    [
      { x: 0.0, y: 0.36, z: 0.04, rx: -0.35, rz: 0.0, s: 1.0, mat: mats.mat_hamster_fur_gold },
      { x: -0.05, y: 0.35, z: 0.01, rx: -0.25, rz: 0.38, s: 0.85, mat: mats.mat_hamster_fur_gold },
      { x: 0.05, y: 0.35, z: 0.01, rx: -0.25, rz: -0.38, s: 0.85, mat: mats.mat_hamster_fur_gold },
      { x: -0.38, y: -0.06, z: 0.12, rx: 0.1, rz: 1.25, s: 0.92, mat: mats.mat_hamster_fur_cream },
      { x: 0.38, y: -0.06, z: 0.12, rx: 0.1, rz: -1.25, s: 0.92, mat: mats.mat_hamster_fur_cream }
    ].forEach(function (tf) {
      const tm = new THREE.Mesh(tuftConeGeom, tf.mat);
      tm.position.set(tf.x, tf.y, tf.z);
      tm.rotation.set(tf.rx, 0, tf.rz);
      tm.scale.setScalar(tf.s);
      headGroup.add(tm);
    });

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

      const innerEar = new THREE.Mesh(new THREE.SphereGeometry(0.095, 20, 16), mats.mat_hamster_nose);
      innerEar.scale.set(0.92, 1.02, 0.34);
      innerEar.position.z = 0.036;
      innerEar.receiveShadow = false;
      earPivot.add(innerEar);

      // 耳元のふわふわ内毛タフト
      const earFluff = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), mats.mat_hamster_fur_cream);
      earFluff.position.set(-side * 0.03, -0.07, 0.04);
      earPivot.add(earFluff);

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

    // 鼻：布ステッチ誤流用を廃止し、専用皮膚質感 mat_hamster_nose を適用
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.042, 20, 16), mats.mat_hamster_nose);
    nose.scale.set(1.2, 0.88, 0.9);
    nose.position.set(0.0, -0.015, 0.44);
    nose.castShadow = true;
    nose.receiveShadow = false;
    headGroup.add(nose);

    // 左右各4本の繊細な曲線ヒゲ（TubeGeometry）
    [-1, 1].forEach(function (side) {
      for (let w = 0; w < 4; w++) {
        const yOff = -0.025 - w * 0.018;
        const zOff = 0.39 - w * 0.012;
        const span = 0.22 + (w % 2) * 0.045;
        const droop = -0.015 - w * 0.020;
        const wCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.11, yOff, zOff),
          new THREE.Vector3(side * (0.11 + span * 0.55), yOff + 0.012 + droop * 0.35, zOff - 0.02),
          new THREE.Vector3(side * (0.11 + span), yOff + droop, zOff - 0.065)
        ]);
        const whisker = new THREE.Mesh(new THREE.TubeGeometry(wCurve, 8, 0.0038, 6, false), mats.mat_hamster_fur_cream);
        whisker.receiveShadow = false;
        headGroup.add(whisker);
      }
    });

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

    // 5. ジェットバックパック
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

    // 7. 動的接地影AOデカール
    const shadowPlaneGeom = new THREE.PlaneGeometry(1.52, 1.32);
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
  // 複合積雲アーキテクチャ（5種の非対称多パフクラスター、粒径比 1:4.4、aCloudHeight & aCloudEdge 焼き込み）
  // ===========================================================================
  function buildCompositeCloudCluster(puffSpecs, baseFloorY, seedOffset) {
    const subGeoms = [];
    for (let i = 0; i < puffSpecs.length; i++) {
      const sp = puffSpecs[i];
      const seed = seedOffset + i * 11.7;
      const detail = sp.r >= 1.46 ? 3 : 2;
      const g = createWeldedSculptedIcosahedron(sp.r, detail, function (x, y, z) {
        const len = Math.hypot(x, y, z) || 1.0;
        const nx = x / len, ny = y / len, nz = z / len;
        const b1 = fbm3D(nx * 2.3 + seed, ny * 2.3, nz * 2.3 - seed, 3);
        const b2 = 1.0 - Math.abs(2.0 * noise3D(nx * 4.2 - seed, ny * 4.2, nz * 4.2 + seed) - 1.0);
        const crown = smoothstep(-0.25, 0.72, ny);
        const rScale = 0.82 + crown * (0.34 * b1 + 0.22 * b2) + (1.0 - crown) * 0.14 * b1;

        let px = x * rScale * (sp.sx || 1.0) + sp.x;
        let py = y * rScale * (sp.sy || 1.0) + sp.y;
        let pz = z * rScale * (sp.sz || 1.0) + sp.z;

        // 複合雲底を積雲らしい水平ベースへ滑らかに圧縮
        if (py < baseFloorY) {
          py = baseFloorY + (py - baseFloorY) * 0.20;
        }
        return { x: px, y: py, z: pz };
      }, 0.06);
      subGeoms.push(g);
    }

    const merged = mergeGeometries(subGeoms);
    const pos = merged.attributes.position;
    let minY = 1e9, maxY = -1e9, maxRad = 0.01;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
      const r = Math.hypot(vx, vz);
      if (r > maxRad) maxRad = r;
    }
    const spanY = Math.max(0.2, maxY - minY);
    const heightArr = new Float32Array(pos.count);
    const edgeArr = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      heightArr[i] = clamp((vy - minY) / spanY, 0.0, 1.0);
      edgeArr[i] = clamp(Math.hypot(vx, vz) / maxRad, 0.0, 1.0);
    }
    merged.setAttribute('aCloudHeight', new THREE.BufferAttribute(heightArr, 1));
    merged.setAttribute('aCloudEdge', new THREE.BufferAttribute(edgeArr, 1));
    return merged;
  }

  function createCumulusCloudGeometries() {
    // 5種類の非対称複合積雲クラスター（単一球配置を完全廃止、各雲内で最小0.34m〜最大1.52m＝粒径比1:4.47）
    return [
      // 0: 扁平層積雲シェルフ（広い暗色雲底＋非対称な低いカリフラワー隆起 10パフ）
      buildCompositeCloudCluster([
        { x: -0.95, y: -0.08, z: 0.12, r: 1.05, sx: 1.28, sy: 0.68, sz: 1.08 },
        { x: 0.85,  y: -0.10, z: -0.08, r: 1.12, sx: 1.32, sy: 0.65, sz: 1.04 },
        { x: -0.15, y: 0.42,  z: -0.05, r: 1.28, sx: 1.12, sy: 0.88, sz: 1.06 },
        { x: -1.45, y: 0.18,  z: -0.22, r: 0.78, sx: 1.18, sy: 0.76, sz: 0.96 },
        { x: 1.52,  y: 0.12,  z: 0.24,  r: 0.72, sx: 1.22, sy: 0.72, sz: 0.94 },
        { x: 0.58,  y: 0.58,  z: 0.18,  r: 0.92, sx: 1.04, sy: 0.92, sz: 1.02 },
        { x: -0.82, y: 0.34,  z: 0.58,  r: 0.62, sx: 1.08, sy: 0.80, sz: 0.95 },
        { x: 2.08,  y: -0.14, z: 0.08,  r: 0.44, sx: 1.30, sy: 0.62, sz: 0.90 },
        { x: -2.02, y: -0.12, z: 0.15,  r: 0.36, sx: 1.26, sy: 0.60, sz: 0.88 },
        { x: 0.15,  y: 0.16,  z: -0.78, r: 0.66, sx: 1.10, sy: 0.78, sz: 0.96 }
      ], -0.44, 11.3),

      // 1: 中規模非対称積雲（左寄りに高く盛り上がる主タレット＋右へ流れる大小脇パフ 11パフ）
      buildCompositeCloudCluster([
        { x: -0.72, y: -0.06, z: 0.05,  r: 1.15, sx: 1.24, sy: 0.70, sz: 1.10 },
        { x: 0.78,  y: -0.10, z: -0.06, r: 1.08, sx: 1.28, sy: 0.66, sz: 1.04 },
        { x: -0.42, y: 0.76,  z: -0.04, r: 1.44, sx: 1.04, sy: 1.08, sz: 1.02 },
        { x: 0.46,  y: 0.44,  z: 0.16,  r: 1.02, sx: 1.08, sy: 0.92, sz: 0.98 },
        { x: -1.38, y: 0.24,  z: 0.22,  r: 0.82, sx: 1.12, sy: 0.82, sz: 0.96 },
        { x: -0.18, y: 1.28,  z: 0.06,  r: 0.86, sx: 0.96, sy: 1.06, sz: 0.96 },
        { x: 1.42,  y: 0.14,  z: -0.18, r: 0.68, sx: 1.18, sy: 0.76, sz: 0.92 },
        { x: 1.94,  y: -0.14, z: 0.10,  r: 0.42, sx: 1.24, sy: 0.64, sz: 0.88 },
        { x: -1.92, y: -0.16, z: -0.12, r: 0.35, sx: 1.20, sy: 0.60, sz: 0.86 },
        { x: 0.08,  y: 0.32,  z: 0.78,  r: 0.64, sx: 1.04, sy: 0.84, sz: 0.94 },
        { x: -0.58, y: 0.48,  z: -0.76, r: 0.58, sx: 1.02, sy: 0.86, sz: 0.96 }
      ], -0.46, 37.9),

      // 2: 雄大積雲タワー（縦に高くそびえ立つ入道雲カリフラワー柱 12パフ）
      buildCompositeCloudCluster([
        { x: -0.68, y: -0.10, z: 0.08,  r: 1.18, sx: 1.25, sy: 0.66, sz: 1.12 },
        { x: 0.72,  y: -0.12, z: -0.06, r: 1.12, sx: 1.26, sy: 0.64, sz: 1.08 },
        { x: 0.05,  y: 0.62,  z: 0.0,   r: 1.48, sx: 1.04, sy: 1.08, sz: 1.04 },
        { x: -0.32, y: 1.46,  z: -0.08, r: 1.26, sx: 0.98, sy: 1.14, sz: 0.98 },
        { x: 0.24,  y: 2.16,  z: 0.06,  r: 0.96, sx: 0.96, sy: 1.12, sz: 0.96 },
        { x: -0.08, y: 2.64,  z: -0.02, r: 0.66, sx: 0.94, sy: 1.05, sz: 0.94 },
        { x: 0.84,  y: 1.12,  z: 0.22,  r: 0.82, sx: 1.02, sy: 0.96, sz: 0.96 },
        { x: -0.96, y: 0.88,  z: 0.28,  r: 0.78, sx: 1.04, sy: 0.92, sz: 0.96 },
        { x: 1.46,  y: 0.16,  z: -0.16, r: 0.62, sx: 1.16, sy: 0.72, sz: 0.92 },
        { x: -1.52, y: 0.10,  z: -0.20, r: 0.54, sx: 1.18, sy: 0.70, sz: 0.90 },
        { x: 0.18,  y: 0.94,  z: -0.78, r: 0.68, sx: 1.0,  sy: 0.92, sz: 0.94 },
        { x: 1.96,  y: -0.18, z: 0.12,  r: 0.36, sx: 1.25, sy: 0.58, sz: 0.88 }
      ], -0.48, 71.5),

      // 3: かなとこ積乱雲マッシフ（重厚な暗色雲底＋巨大な縦柱＋上空で横に張り出すかなとこ頂 13パフ）
      buildCompositeCloudCluster([
        { x: -0.92, y: -0.12, z: 0.06,  r: 1.24, sx: 1.32, sy: 0.64, sz: 1.14 },
        { x: 0.88,  y: -0.12, z: -0.08, r: 1.22, sx: 1.30, sy: 0.64, sz: 1.10 },
        { x: -0.10, y: 0.68,  z: 0.04,  r: 1.52, sx: 1.08, sy: 1.10, sz: 1.06 },
        { x: 0.22,  y: 1.58,  z: -0.06, r: 1.36, sx: 1.04, sy: 1.15, sz: 1.02 },
        { x: -0.18, y: 2.38,  z: 0.04,  r: 1.22, sx: 1.26, sy: 0.96, sz: 1.08 },
        { x: 0.76,  y: 2.62,  z: 0.10,  r: 0.94, sx: 1.44, sy: 0.76, sz: 1.06 },
        { x: 1.54,  y: 2.54,  z: 0.04,  r: 0.58, sx: 1.52, sy: 0.58, sz: 0.96 },
        { x: -1.04, y: 1.22,  z: 0.24,  r: 0.84, sx: 1.04, sy: 0.94, sz: 0.98 },
        { x: 1.02,  y: 0.96,  z: -0.22, r: 0.82, sx: 1.06, sy: 0.92, sz: 0.96 },
        { x: -1.72, y: 0.08,  z: -0.14, r: 0.58, sx: 1.22, sy: 0.68, sz: 0.92 },
        { x: 1.76,  y: 0.06,  z: 0.18,  r: 0.52, sx: 1.24, sy: 0.66, sz: 0.90 },
        { x: 0.06,  y: 1.18,  z: 0.86,  r: 0.72, sx: 1.02, sy: 0.92, sz: 0.94 },
        { x: -2.20, y: -0.18, z: 0.10,  r: 0.34, sx: 1.30, sy: 0.56, sz: 0.86 }
      ], -0.50, 109.1),

      // 4: ちぎれ飛雲・薄靄ウィスプ（主雲の周囲に漂い輪郭の硬さを崩す小型非対称6パフ）
      buildCompositeCloudCluster([
        { x: -0.45, y: 0.02,  z: 0.04,  r: 0.68, sx: 1.38, sy: 0.64, sz: 0.98 },
        { x: 0.38,  y: 0.14,  z: -0.06, r: 0.76, sx: 1.28, sy: 0.74, sz: 0.96 },
        { x: 0.98,  y: -0.06, z: 0.08,  r: 0.44, sx: 1.42, sy: 0.58, sz: 0.88 },
        { x: -1.04, y: -0.08, z: -0.08, r: 0.34, sx: 1.46, sy: 0.54, sz: 0.84 },
        { x: -0.06, y: 0.38,  z: 0.14,  r: 0.52, sx: 1.14, sy: 0.80, sz: 0.92 },
        { x: 0.18,  y: 0.04,  z: -0.44, r: 0.38, sx: 1.20, sy: 0.62, sz: 0.88 }
      ], -0.30, 149.7)
    ];
  }

  // 平面UV投影円柱ヘルパー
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

  // 中央が高く左右斜面が光を拾うダイヤ断面（屋根型プリズム）コンパス方位針ジオメトリ
  function createDiamondCompassRayGeometry(rInner, rMid, rOuter, halfWidth, ridgeHeight) {
    // 6頂点：tail(0,0,rInner), left(-hw,0,rMid), right(hw,0,rMid), tip(0,0,rOuter), spineA(0,h,rInner+0.12), spineB(0,h,rMid*1.02)
    const pTail = [0.0, 0.0, rInner];
    const pLeft = [-halfWidth, 0.0, rMid];
    const pRight = [halfWidth, 0.0, rMid];
    const pTip = [0.0, 0.0, rOuter];
    const pCrown = [0.0, ridgeHeight, rMid];

    const tris = [
      // 左斜面（太陽と反対または順光で明確な明暗コントラストを作るフラット法線面）
      pTail, pCrown, pLeft,
      pLeft, pCrown, pTip,
      // 右斜面
      pTail, pRight, pCrown,
      pRight, pTip, pCrown
    ];

    const pos = new Float32Array(tris.length * 3);
    const uvs = new Float32Array(tris.length * 2);
    for (let i = 0; i < tris.length; i++) {
      const v = tris[i];
      pos[i * 3] = v[0];
      pos[i * 3 + 1] = v[1];
      pos[i * 3 + 2] = v[2];
      uvs[i * 2] = v[0] * 0.5 + 0.5;
      uvs[i * 2 + 1] = (v[2] - rInner) / Math.max(0.1, rOuter - rInner);
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geom.computeVertexNormals();
    return geom;
  }

  // ===========================================================================
  // 立体レリーフ敷石42個＋濃紺黒玄武岩＆ダイヤ稜線8芒星コンパス象嵌の発進デッキ
  // ===========================================================================
  function buildLaunchpadDeck(mats) {
    const g = new THREE.Group();

    // 1. 暗いモルタル目地床盤（上面 y = 0.346m, 色 #1c1b19 相当の深暗玄武岩モルタル）
    const mortarBedGeom = new THREE.CylinderGeometry(2.87, 2.99, 0.40, 56, 1);
    mortarBedGeom.translate(0, 0.146, 0); // 上面 = 0.346m
    const mortarBed = new THREE.Mesh(mortarBedGeom, mats.mat_basalt_inlay);
    mortarBed.receiveShadow = true;
    mortarBed.castShadow = true;
    g.add(mortarBed);

    // 2. 4種類の天然石色バリエーションマテリアル（暖色砂岩・青灰スレート・風化暗灰・明るい石灰岩）
    const stoneTints = [
      new THREE.Color(0xd2bda0), // 暖色砂岩
      new THREE.Color(0x90a0b4), // 青灰スレート
      new THREE.Color(0x807d76), // 風化暗灰石
      new THREE.Color(0xe0d8c8)  // 明るい石灰岩
    ];
    const flagstoneVariantMats = stoneTints.map(function (col) {
      const m = mats.mat_launchpad_flagstone.clone();
      m.name = 'mat_launchpad_flagstone';
      m.color.copy(col);
      return m;
    });
    const bucketGeoms = [[], [], [], []];

    // 不定形面取り3D石ブロックを生成し、ワールド平面UV (1024x1024) と微細段差・傾きを付与するヘルパー
    function addIrregular3DStoneBlock(rInBase, rOutBase, a0, a1, seedIdx, forceBucket) {
      const span = a1 - a0;
      const gapAng = 0.011 + hash1(seedIdx * 3.7) * 0.013; // 不均一な縦目地隙間 (2.2〜5.0cm)
      const sa0 = a0 + gapAng;
      const sa1 = a1 - gapAng;
      if (sa1 <= sa0 + 0.02) return;

      const rGapIn = 0.012 + hash1(seedIdx * 5.3) * 0.014;
      const rGapOut = 0.012 + hash1(seedIdx * 7.1) * 0.014;
      const rIn = rInBase + rGapIn;
      const rOut = rOutBase - rGapOut;

      // 角の欠け（チッピング）を含む非対称ポリゴン輪郭
      const sh = new THREE.Shape();
      const segs = span > 0.42 ? 5 : 4;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const a = lerp(sa0, sa1, t);
        const chipR = (s === 0 || s === segs)
          ? -0.018 * hash1(seedIdx * 11.1 + s)
          : (hash1(seedIdx * 13.7 + s) - 0.5) * 0.026;
        const rr = rOut + chipR;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (s === 0) sh.moveTo(px, py);
        else sh.lineTo(px, py);
      }
      for (let s = segs; s >= 0; s--) {
        const t = s / segs;
        const a = lerp(sa0, sa1, t);
        const chipR = (s === 0 || s === segs)
          ? 0.018 * hash1(seedIdx * 17.3 + s)
          : (hash1(seedIdx * 19.9 + s) - 0.5) * 0.024;
        const rr = rIn + chipR;
        sh.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      sh.closePath();

      const blockDepth = 0.048;
      const eg = new THREE.ExtrudeGeometry(sh, {
        depth: blockDepth,
        bevelEnabled: true,
        bevelThickness: 0.009,
        bevelSize: 0.011,
        bevelSegments: 2
      });
      eg.rotateX(Math.PI * 0.5); // 上面が y ≈ +0.009、底面が y ≈ -0.057

      const midA = (sa0 + sa1) * 0.5;
      const midR = (rIn + rOut) * 0.5;
      const cx = Math.cos(midA) * midR;
      const cz = Math.sin(midA) * midR;
      const topY = 0.355 + hash1(seedIdx * 23.3) * 0.012; // y = 0.355..0.367m の微細段差
      const tiltX = (hash1(seedIdx * 29.1) - 0.5) * 0.026; // ±0.013 rad
      const tiltZ = (hash1(seedIdx * 31.7) - 0.5) * 0.026;

      eg.translate(-cx, 0, -cz);
      eg.rotateX(tiltX);
      eg.rotateZ(tiltZ);
      eg.translate(cx, topY - 0.009, cz);

      // 平面UV投影（1024x1024 launchpadFlagstone 全域にマッピング）
      const pAttr = eg.attributes.position;
      const uvAttr = eg.attributes.uv;
      for (let i = 0; i < pAttr.count; i++) {
        const wx = pAttr.getX(i);
        const wz = pAttr.getZ(i);
        uvAttr.setXY(i, clamp(wx / 5.9 + 0.5, 0.01, 0.99), clamp(wz / 5.9 + 0.5, 0.01, 0.99));
      }

      const bIdx = typeof forceBucket === 'number' ? forceBucket : ((seedIdx + Math.floor(hash1(seedIdx * 41.3) * 4)) % 4);
      bucketGeoms[bIdx].push(eg);
    }

    // 不均一角度分割配列を作るヘルパー（大石・中石・小楔石のサイズ差を生む）
    function buildIrregularAngles(count, seedBase) {
      const weights = [];
      let sum = 0.0;
      for (let i = 0; i < count; i++) {
        // 0.42（小楔石）〜 1.68（大判敷石）の4倍幅差
        const w = 0.42 + Math.pow(hash1(seedBase + i * 7.7), 1.15) * 1.26;
        weights.push(w);
        sum += w;
      }
      const angles = [0.0];
      let acc = 0.0;
      for (let i = 0; i < count; i++) {
        acc += (weights[i] / sum) * Math.PI * 2.0;
        angles.push(acc);
      }
      return angles;
    }

    // 内周リング (r = 1.96..2.26m, 13個)、中層リング (r = 2.26..2.57m, 14個)、外周リング (r = 2.57..2.85m, 15個) ＝ 計42個の3D敷石！
    const ringConfigs = [
      { r0: 1.96, r1: 2.26, count: 13, seed: 105.0, rotOff: 0.14 },
      { r0: 2.26, r1: 2.57, count: 14, seed: 215.0, rotOff: 0.41 },
      { r0: 2.57, r1: 2.85, count: 15, seed: 325.0, rotOff: 0.05 }
    ];
    let globalStoneSeed = 1;
    ringConfigs.forEach(function (rc) {
      const angs = buildIrregularAngles(rc.count, rc.seed);
      for (let i = 0; i < rc.count; i++) {
        const rJitter0 = (hash1(globalStoneSeed * 9.1) - 0.5) * 0.032;
        const rJitter1 = (hash1(globalStoneSeed * 12.7) - 0.5) * 0.032;
        addIrregular3DStoneBlock(
          rc.r0 + rJitter0,
          rc.r1 + rJitter1,
          angs[i] + rc.rotOff,
          angs[i + 1] + rc.rotOff,
          globalStoneSeed++
        );
      }
    });

    // 外周の面取り大判縁石リング16個（r = 2.83..3.34m、幅と高さ・色味が不揃いな立体縁石）
    const curbAngles = buildIrregularAngles(16, 445.0);
    for (let i = 0; i < 16; i++) {
      const cSeed = 80 + i;
      const ca0 = curbAngles[i] + 0.012;
      const ca1 = curbAngles[i + 1] - 0.012;
      const sh = new THREE.Shape();
      const segs = 5;
      const rOutC = 3.31 + (hash1(cSeed * 5.1) - 0.5) * 0.05;
      const rInC = 2.83 + (hash1(cSeed * 8.3) - 0.5) * 0.03;
      for (let s = 0; s <= segs; s++) {
        const a = lerp(ca0, ca1, s / segs);
        const px = Math.cos(a) * rOutC;
        const py = Math.sin(a) * rOutC;
        if (s === 0) sh.moveTo(px, py);
        else sh.lineTo(px, py);
      }
      for (let s = segs; s >= 0; s--) {
        const a = lerp(ca0, ca1, s / segs);
        sh.lineTo(Math.cos(a) * rInC, Math.sin(a) * rInC);
      }
      sh.closePath();

      const cg = new THREE.ExtrudeGeometry(sh, {
        depth: 0.38,
        bevelEnabled: true,
        bevelThickness: 0.024,
        bevelSize: 0.022,
        bevelSegments: 3
      });
      cg.rotateX(Math.PI * 0.5);
      const topY = 0.348 + hash1(cSeed * 14.7) * 0.036; // y = 0.348..0.384m
      cg.translate(0, topY, 0);

      const pA = cg.attributes.position;
      const uA = cg.attributes.uv;
      for (let k = 0; k < pA.count; k++) {
        uA.setXY(k, clamp(pA.getX(k) / 6.9 + 0.5, 0.01, 0.99), clamp(pA.getZ(k) / 6.9 + 0.5, 0.01, 0.99));
      }
      bucketGeoms[i % 4].push(cg);
    }

    for (let b = 0; b < 4; b++) {
      if (bucketGeoms[b].length === 0) continue;
      const mesh = new THREE.Mesh(mergeGeometries(bucketGeoms[b]), flagstoneVariantMats[b]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }

    // 3. 加工木材の外周土留めリング（r = 3.40m）と真鍮係留ボラード4基
    const timberRingGeom = new THREE.TorusGeometry(3.40, 0.135, 16, 56);
    timberRingGeom.rotateX(Math.PI * 0.5);
    const timberRing = new THREE.Mesh(timberRingGeom, mats.mat_wood_frame);
    timberRing.position.y = 0.175;
    timberRing.scale.set(1.0, 1.0, 1.58);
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

      // ボラード根元の個別接触影AO
      const bAo = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), mats.mat_contact_ao);
      bAo.rotation.x = -Math.PI * 0.5;
      bAo.position.y = 0.022;
      bollard.add(bAo);

      g.add(bollard);
    }

    // 4. 中央8芒星コンパス象嵌メダリオン（濃紺黒玄武岩インレイ基盤 y=0.358m ＋ 厚み22mmダイヤ稜線真鍮/象牙石灰岩）
    const basaltDiscGeom = new THREE.CylinderGeometry(1.96, 1.98, 0.036, 64);
    basaltDiscGeom.translate(0, 0.340, 0); // 上面 y = 0.358m
    const basaltDisc = new THREE.Mesh(basaltDiscGeom, mats.mat_basalt_inlay);
    basaltDisc.receiveShadow = true;
    g.add(basaltDisc);

    const medallion = new THREE.Group();
    medallion.position.y = 0.358;
    g.add(medallion);

    // 立体真鍮リング3重（外輪 r=1.94m 管径48mm/高さ18mm、中輪 r=1.18m、内輪 r=0.46m）
    [
      { r: 1.94, tube: 0.026, sy: 0.72 },
      { r: 1.18, tube: 0.022, sy: 0.68 },
      { r: 0.46, tube: 0.024, sy: 0.75 }
    ].forEach(function (cfg) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(cfg.r, cfg.tube, 14, 56),
        mats.mat_metal_brass
      );
      ring.rotation.x = Math.PI * 0.5;
      ring.scale.z = cfg.sy; // 回転後のY方向断面高 = 約18mm
      ring.castShadow = true;
      ring.receiveShadow = true;
      medallion.add(ring);
    });

    // 外周の純幾何学トライアングル目盛り16個（文字・数字ゼロ、暗い玄武岩上で輝く象牙＆真鍮チップ）
    const tickGeom = createDiamondCompassRayGeometry(1.70, 1.77, 1.88, 0.058, 0.014);
    for (let t = 0; t < 16; t++) {
      if (t % 2 === 0) continue; // 主副方位の間8箇所＋サブ目盛り
      const ta = (t / 16) * Math.PI * 2.0;
      const tick = new THREE.Mesh(tickGeom, mats.mat_ivory_limestone);
      tick.rotation.y = ta;
      tick.castShadow = true;
      tick.receiveShadow = true;
      medallion.add(tick);
    }

    // 主方位4本（研磨真鍮 #e8b84b, 厚み22mmダイヤ稜線 y=0.358..0.380m）＋ 副方位4本（象牙石灰岩 #dfd6c2, 厚み19mm）
    const cardinalRayGeom = createDiamondCompassRayGeometry(0.45, 1.02, 1.88, 0.195, 0.022);
    const intercardinalRayGeom = createDiamondCompassRayGeometry(0.45, 0.88, 1.46, 0.150, 0.019);

    for (let r = 0; r < 8; r++) {
      const ra = (r / 8) * Math.PI * 2.0;
      const isCardinal = r % 2 === 0;
      const rayMesh = new THREE.Mesh(
        isCardinal ? cardinalRayGeom : intercardinalRayGeom,
        isCardinal ? mats.mat_metal_brass : mats.mat_ivory_limestone
      );
      rayMesh.rotation.y = ra;
      rayMesh.castShadow = true;
      rayMesh.receiveShadow = true;
      medallion.add(rayMesh);
    }

    // 中央ハブの象牙リング＆真鍮ドームボス
    const centerIvoryDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.43, 0.012, 32), mats.mat_ivory_limestone);
    centerIvoryDisc.position.y = 0.006;
    centerIvoryDisc.receiveShadow = true;
    medallion.add(centerIvoryDisc);

    const centerBrassBoss = new THREE.Mesh(new THREE.SphereGeometry(0.18, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), mats.mat_metal_brass);
    centerBrassBoss.scale.set(1.0, 0.16, 1.0);
    centerBrassBoss.position.y = 0.010;
    centerBrassBoss.receiveShadow = true;
    medallion.add(centerBrassBoss);

    // 5. 正面右斜め（小道接続側）の2段石＆木枠ステップ階段＋階段下の濃い接地AO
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

    const stairAO = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.2), mats.mat_contact_ao);
    stairAO.rotation.x = -Math.PI * 0.5;
    stairAO.position.set(3.75, 0.024, 0.0);
    stairGroup.add(stairAO);

    // 6. 新設リングAO（9.2x9.2m => r_norm 0.68..0.80 = r_world 3.13..3.68m の木枠外周直下に最暗部 rgb(16,18,16) クレバス影！）
    const launchpadAO = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 9.2), mats.mat_ring_ao);
    launchpadAO.rotation.x = -Math.PI * 0.5;
    launchpadAO.position.y = 0.025;
    g.add(launchpadAO);

    return g;
  }

  // 3パーツ野花ジオメトリ
  function createWildflowerGeometries() {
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
    const pPos = onePetalBase.attributes.position;
    const pUv = onePetalBase.attributes.uv;
    for (let i = 0; i < pPos.count; i++) {
      const px = pPos.getX(i), py = pPos.getY(i);
      pPos.setZ(i, pPos.getZ(i) + Math.pow(py / 0.17, 2.0) * 0.022);
      pUv.setXY(i, 0.5 + px * 3.2, 0.5 + py * 2.6);
    }
    onePetalBase.computeVertexNormals();

    const petalParts = [];
    for (let k = 0; k < 6; k++) {
      const pg = onePetalBase.clone();
      pg.rotateX(1.24 + (k % 2) * 0.07);
      pg.rotateY((k / 6) * Math.PI * 2.0);
      pg.translate(0.0, 0.312, 0.022);
      petalParts.push(pg);
    }
    const corollaGeom = mergeGeometries(petalParts);

    const centerGeom = new THREE.SphereGeometry(0.050, 14, 10);
    centerGeom.scale(1.0, 0.66, 1.0);
    centerGeom.translate(0.0, 0.320, 0.022);

    return {
      stemGeom: stemAndLeavesGeom,
      corollaGeom: corollaGeom,
      centerGeom: centerGeom
    };
  }

  // 5枚束の立体草タフトジオメトリ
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

  // 前景フレーミング用の大振りシダ・ススキ葉束ジオメトリ（7枚の大きく反り返る剣葉）
  function createForegroundFernGeometry() {
    const fronds = [];
    for (let f = 0; f < 7; f++) {
      const azimuth = (f / 7) * Math.PI * 2.0 + (f % 2) * 0.22;
      const h = 0.72 + (f % 3) * 0.22;
      const wBase = 0.085 + (f % 2) * 0.025;
      const bend = 0.42 + (f % 3) * 0.16;
      const segs = 7;
      const positions = [];
      const uvs = [];
      const indices = [];

      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const widthCurve = Math.sin(Math.min(1.0, t * 0.85 + 0.15) * Math.PI) * (1.0 - t * 0.35);
        const w = Math.max(0.006, wBase * widthCurve);
        const forward = 0.05 + Math.pow(t, 1.55) * bend;
        const y = t * h * (1.0 - 0.24 * t * t);

        const ca = Math.cos(azimuth), sa = Math.sin(azimuth);
        const tx = -sa, tz = ca;

        positions.push(ca * forward - tx * w, y, sa * forward - tz * w);
        positions.push(ca * forward + tx * w, y, sa * forward + tz * w);
        uvs.push(0.10, 0.04 + t * 0.92, 0.90, 0.04 + t * 0.92);

        if (s < segs) {
          const bi = s * 2;
          indices.push(bi, bi + 1, bi + 2, bi + 1, bi + 3, bi + 2);
        }
      }
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      fg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      fg.setIndex(indices);
      fg.computeVertexNormals();
      fronds.push(fg);
    }
    return mergeGeometries(fronds);
  }

  // 水辺のガマ
  function createCattailGeometries() {
    const leafParts = [];
    const stalk = new THREE.CylinderGeometry(0.016, 0.024, 1.28, 8);
    stalk.translate(0, 0.64, 0);
    leafParts.push(stalk);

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

  // ===========================================================================
  // 樹木の脱・緑玉造形（広葉樹3アーキタイプ × 14〜18凹凸房 ＋ 外縁葉房カード28〜40枚、6段非対称針葉樹、8房低木）
  // ===========================================================================
  function buildSculptedCanopyLobesAndCards(lobeList, crownCenter, minCrownY, maxCrownY, cardCount, seedBase) {
    const lobeGeoms = [];
    const spanY = Math.max(0.5, maxCrownY - minCrownY);

    for (let i = 0; i < lobeList.length; i++) {
      const cfg = lobeList[i];
      const seed = seedBase + i * 7.3;
      const lg = createWeldedSculptedIcosahedron(cfg.r, 2, function (x, y, z) {
        const len = Math.hypot(x, y, z) || 1.0;
        const nx = x / len, ny = y / len, nz = z / len;
        // 大小2周波の葉束バンプで球体のツルッとした輪郭を崩す
        const coarse = fbm3D(nx * 2.5 + seed, ny * 2.5, nz * 2.5 - seed, 3);
        const tuft = 1.0 - Math.abs(2.0 * noise3D(nx * 5.4 - seed, ny * 5.4, nz * 5.4 + seed) - 1.0);
        const disp = 0.72 + coarse * 0.36 + tuft * 0.22;
        let py = y * disp * cfg.sy;
        if (py < -cfg.r * 0.35) {
          py = -cfg.r * 0.35 + (py + cfg.r * 0.35) * 0.45;
        }
        return {
          x: x * disp * cfg.sx + cfg.x,
          y: py + cfg.y,
          z: z * disp * cfg.sz + cfg.z
        };
      }, 0.16);

      const pos = lg.attributes.position;
      const norm = lg.attributes.normal;
      const occ = new Float32Array(pos.count);
      for (let k = 0; k < pos.count; k++) {
        const vx = pos.getX(k), vy = pos.getY(k), vz = pos.getZ(k);
        const ny = norm.getY(k);
        const hNorm = clamp((vy - minCrownY) / spanY, 0.0, 1.0);
        const distFromCore = Math.hypot(vx - crownCenter.x, (vy - crownCenter.y) * 1.15, vz - crownCenter.z);
        const innerFactor = smoothstep(2.45, 0.55, distFromCore);
        const underFactor = smoothstep(0.25, -0.75, ny);
        // 下部・内奥ほど 1.0 に近づきシェーダー内で ×0.28 まで深く落ちる
        occ[k] = clamp((1.0 - hNorm) * 0.46 + innerFactor * 0.36 + underFactor * 0.42, 0.0, 1.0);
      }
      lg.setAttribute('aCanopyOcc', new THREE.BufferAttribute(occ, 1));
      lobeGeoms.push(lg);
    }

    // 外周シルエットおよび下枝先端に配置する立体交差・放射葉房カード（球面外向き法線ブレンド済み）
    const cardGeoms = [];
    const basePlane = new THREE.PlaneGeometry(1.0, 1.0, 2, 2);
    // カードをわずかにドーム状に反らせて平面板感を消す
    const bpPos = basePlane.attributes.position;
    for (let k = 0; k < bpPos.count; k++) {
      const px = bpPos.getX(k), py = bpPos.getY(k);
      bpPos.setZ(k, 0.14 * (1.0 - Math.min(1.0, (px * px + py * py) * 2.4)));
    }
    basePlane.computeVertexNormals();

    const qRot = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const vTmp = new THREE.Vector3();
    const nTmp = new THREE.Vector3();
    const radialDir = new THREE.Vector3();

    for (let c = 0; c < cardCount; c++) {
      const lobeRef = lobeList[c % lobeList.length];
      const s1 = hash1(seedBase * 13.1 + c * 3.7);
      const s2 = hash1(seedBase * 17.9 + c * 5.3);
      const s3 = hash1(seedBase * 23.7 + c * 7.1);

      // 葉塊の外周縁へ押し出してシルエットをギザギザの葉房にする
      const theta = c * 2.39996 + (s1 - 0.5) * 0.5;
      const phi = -0.32 + s2 * 1.48; // 下枝の垂れ葉から頭頂葉までカバー
      const dirX = Math.cos(phi) * Math.cos(theta);
      const dirY = Math.sin(phi);
      const dirZ = Math.cos(phi) * Math.sin(theta);

      const pushR = lobeRef.r * (0.78 + s3 * 0.30);
      const cx = lobeRef.x + dirX * pushR * lobeRef.sx;
      const cy = lobeRef.y + dirY * pushR * lobeRef.sy;
      const cz = lobeRef.z + dirZ * pushR * lobeRef.sz;

      const cardScale = (0.86 + s1 * 0.54) * Math.max(0.75, lobeRef.r * 1.18);
      const cg = basePlane.clone();
      cg.scale(cardScale, cardScale * (0.88 + s2 * 0.24), cardScale);

      // 外向き接線方向＋ランダムロール角で自然な葉房の重なりを作る
      const yaw = Math.atan2(cx - crownCenter.x, cz - crownCenter.z) + (s1 - 0.5) * 0.95;
      const pitch = -Math.asin(clamp((cy - crownCenter.y) / 2.6, -0.85, 0.85)) * 0.68 + (s2 - 0.5) * 0.72;
      const roll = s3 * Math.PI * 2.0;
      euler.set(pitch, yaw, roll, 'YXZ');
      qRot.setFromEuler(euler);

      const cPos = cg.attributes.position;
      const cNorm = cg.attributes.normal;
      const cOcc = new Float32Array(cPos.count);

      for (let k = 0; k < cPos.count; k++) {
        vTmp.fromBufferAttribute(cPos, k).applyQuaternion(qRot);
        vTmp.x += cx;
        vTmp.y += cy;
        vTmp.z += cz;
        cPos.setXYZ(k, vTmp.x, vTmp.y, vTmp.z);

        // カード法線を樹冠中心からの外向き球面法線と72%ブレンドし、板ポリ感を完全排除
        nTmp.fromBufferAttribute(cNorm, k).applyQuaternion(qRot);
        radialDir.set(vTmp.x - crownCenter.x, (vTmp.y - crownCenter.y) * 1.1 + 0.25, vTmp.z - crownCenter.z).normalize();
        nTmp.lerp(radialDir, 0.72).normalize();
        cNorm.setXYZ(k, nTmp.x, nTmp.y, nTmp.z);

        const hNorm = clamp((vTmp.y - minCrownY) / spanY, 0.0, 1.0);
        const under = smoothstep(0.20, -0.65, radialDir.y);
        cOcc[k] = clamp((1.0 - hNorm) * 0.48 + under * 0.36, 0.0, 0.90);
      }

      cg.setAttribute('aCanopyOcc', new THREE.BufferAttribute(cOcc, 1));
      cardGeoms.push(cg);
    }

    return {
      crownGeom: mergeGeometries(lobeGeoms),
      cardGeom: mergeGeometries(cardGeoms)
    };
  }

  function createRootedTrunkPart(rTop, rBot, height, flareAmp, swayX, swayZ, lobes, seed) {
    const g = new THREE.CylinderGeometry(rTop, rBot, height, 14, 5);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i) + height * 0.5, pz = pos.getZ(i);
      const t = clamp(py / height, 0.0, 1.0);
      const ang = Math.atan2(pz, px);
      const flare = Math.max(0.0, 1.0 - py / (height * 0.38));
      const buttress = 1.0 + flareAmp * flare * flare * Math.sin(ang * lobes + seed);
      const sx = Math.sin(t * Math.PI * 0.85) * swayX + t * swayX * 0.65;
      const sz = Math.sin(t * Math.PI * 0.75) * swayZ + t * swayZ * 0.65;
      pos.setXYZ(i, px * buttress + sx, py, pz * buttress + sz);
    }
    g.computeVertexNormals();
    return g;
  }

  function createTreeGeometries() {
    // -------------------------------------------------------------------------
    // 広葉樹アーキタイプA：横に大きく張る大樹（左端前景 [-19.2, 2.8] 等、太い根張り幹＋4大枝＋18葉塊＋38葉房カード）
    // -------------------------------------------------------------------------
    const trunkPartsA = [createRootedTrunkPart(0.28, 0.64, 2.45, 0.28, 0.06, -0.03, 5, 0.7)];
    const branchesA = [
      [[0.04, 1.95, 0.0], [0.78, 2.55, 0.34], [1.56, 3.05, 0.58]],
      [[-0.04, 2.02, -0.02], [-0.82, 2.62, 0.26], [-1.62, 3.12, 0.44]],
      [[0.02, 2.12, -0.04], [0.24, 2.78, -0.74], [0.46, 3.35, -1.42]],
      [[-0.02, 2.08, 0.04], [-0.22, 2.68, 0.68], [-0.42, 3.18, 1.28]],
      [[0.58, 2.45, 0.24], [0.95, 3.45, -0.15], [1.18, 4.05, -0.32]],
      [[-0.62, 2.52, 0.18], [-0.88, 3.55, -0.22], [-1.05, 4.12, -0.40]]
    ];
    branchesA.forEach(function (pts, idx) {
      const curve = new THREE.CatmullRomCurve3(pts.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); }));
      trunkPartsA.push(new THREE.TubeGeometry(curve, 10, idx < 4 ? 0.155 : 0.105, 8, false));
    });
    const broadleafTrunkA = mergeGeometries(trunkPartsA);

    const lobesA = [
      // 下層張り出し枝房（左右非対称の扁平キャノピー棚）
      { x: -1.78, y: 3.12, z: 0.48,  r: 0.82, sx: 1.26, sy: 0.72, sz: 1.12 },
      { x: -1.24, y: 2.96, z: -0.58, r: 0.76, sx: 1.20, sy: 0.70, sz: 1.14 },
      { x: 1.72,  y: 3.04, z: 0.62,  r: 0.84, sx: 1.28, sy: 0.72, sz: 1.10 },
      { x: 1.38,  y: 3.18, z: -0.48, r: 0.74, sx: 1.18, sy: 0.74, sz: 1.12 },
      { x: 0.44,  y: 3.28, z: -1.52, r: 0.80, sx: 1.16, sy: 0.72, sz: 1.22 },
      { x: -0.46, y: 3.14, z: 1.38,  r: 0.74, sx: 1.22, sy: 0.70, sz: 1.14 },
      { x: 0.62,  y: 2.88, z: 1.16,  r: 0.62, sx: 1.18, sy: 0.68, sz: 1.08 },
      { x: -0.78, y: 3.22, z: -1.24, r: 0.68, sx: 1.15, sy: 0.74, sz: 1.16 },
      // 中層葉房（段差と隙間を作る）
      { x: -1.08, y: 3.88, z: 0.14,  r: 0.88, sx: 1.18, sy: 0.82, sz: 1.10 },
      { x: 1.04,  y: 3.82, z: -0.08, r: 0.86, sx: 1.16, sy: 0.80, sz: 1.12 },
      { x: 0.08,  y: 3.74, z: 0.88,  r: 0.78, sx: 1.14, sy: 0.78, sz: 1.08 },
      { x: -0.14, y: 3.92, z: -0.82, r: 0.82, sx: 1.16, sy: 0.82, sz: 1.10 },
      { x: -1.62, y: 3.66, z: -0.16, r: 0.58, sx: 1.22, sy: 0.72, sz: 1.04 },
      { x: 1.58,  y: 3.62, z: 0.18,  r: 0.56, sx: 1.20, sy: 0.70, sz: 1.06 },
      // 上層クラウン（非対称ドーム頂）
      { x: -0.32, y: 4.56, z: -0.06, r: 0.92, sx: 1.14, sy: 0.86, sz: 1.10 },
      { x: 0.48,  y: 4.44, z: 0.18,  r: 0.80, sx: 1.12, sy: 0.84, sz: 1.08 },
      { x: -0.86, y: 4.32, z: -0.44, r: 0.64, sx: 1.10, sy: 0.78, sz: 1.06 },
      { x: 0.12,  y: 4.92, z: -0.14, r: 0.60, sx: 1.08, sy: 0.80, sz: 1.04 }
    ];
    const builtA = buildSculptedCanopyLobesAndCards(lobesA, new THREE.Vector3(0, 3.65, 0), 2.35, 5.35, 38, 11.4);

    // -------------------------------------------------------------------------
    // 広葉樹アーキタイプB：縦に伸びる段状広葉樹（主幹が高く3段の葉層に分かれ、枝間の抜けから空や山が覗く15房＋34葉房カード）
    // -------------------------------------------------------------------------
    const trunkPartsB = [createRootedTrunkPart(0.18, 0.50, 4.35, 0.24, -0.14, 0.06, 4, 2.1)];
    const branchesB = [
      [[0.0, 2.15, 0.0], [0.85, 2.48, 0.28], [1.42, 2.65, 0.44]],
      [[-0.04, 2.35, 0.02], [-0.78, 2.68, -0.32], [-1.32, 2.84, -0.52]],
      [[-0.08, 3.35, 0.04], [-0.72, 3.72, 0.34], [-1.18, 3.92, 0.52]],
      [[-0.06, 3.48, 0.02], [0.64, 3.85, -0.36], [1.08, 4.04, -0.54]],
      [[-0.12, 4.25, 0.06], [0.22, 4.82, 0.18], [0.38, 5.22, 0.24]]
    ];
    branchesB.forEach(function (pts, idx) {
      const curve = new THREE.CatmullRomCurve3(pts.map(function (p) { return new THREE.Vector3(p[0], p[1], p[2]); }));
      trunkPartsB.push(new THREE.TubeGeometry(curve, 9, idx < 2 ? 0.125 : 0.095, 8, false));
    });
    const broadleafTrunkB = mergeGeometries(trunkPartsB);

    const lobesB = [
      // 下段シェルフ (y ≈ 2.65..2.95m)
      { x: 1.44,  y: 2.72, z: 0.44,  r: 0.74, sx: 1.28, sy: 0.66, sz: 1.12 },
      { x: 0.88,  y: 2.84, z: 0.78,  r: 0.58, sx: 1.20, sy: 0.64, sz: 1.08 },
      { x: -1.34, y: 2.88, z: -0.50, r: 0.76, sx: 1.26, sy: 0.68, sz: 1.14 },
      { x: -0.82, y: 2.76, z: 0.42,  r: 0.62, sx: 1.18, sy: 0.64, sz: 1.08 },
      { x: 0.28,  y: 2.92, z: -0.96, r: 0.64, sx: 1.22, sy: 0.66, sz: 1.12 },
      // 中段シェルフ (y ≈ 3.90..4.25m — 下段との間に空が覗く明確な抜け空間)
      { x: -1.16, y: 3.98, z: 0.50,  r: 0.78, sx: 1.22, sy: 0.72, sz: 1.10 },
      { x: -0.52, y: 4.12, z: 0.76,  r: 0.62, sx: 1.14, sy: 0.70, sz: 1.08 },
      { x: 1.06,  y: 4.08, z: -0.52, r: 0.76, sx: 1.24, sy: 0.72, sz: 1.10 },
      { x: 0.54,  y: 3.94, z: 0.42,  r: 0.60, sx: 1.16, sy: 0.68, sz: 1.06 },
      { x: -0.26, y: 4.18, z: -0.78, r: 0.68, sx: 1.18, sy: 0.74, sz: 1.12 },
      // 上段クラウン (y ≈ 5.05..5.68m)
      { x: 0.26,  y: 5.18, z: 0.18,  r: 0.84, sx: 1.16, sy: 0.84, sz: 1.10 },
      { x: -0.44, y: 5.08, z: -0.14, r: 0.74, sx: 1.14, sy: 0.80, sz: 1.08 },
      { x: 0.68,  y: 4.96, z: -0.22, r: 0.56, sx: 1.18, sy: 0.72, sz: 1.04 },
      { x: -0.06, y: 5.58, z: 0.06,  r: 0.62, sx: 1.08, sy: 0.86, sz: 1.06 },
      { x: 0.34,  y: 5.44, z: 0.52,  r: 0.50, sx: 1.10, sy: 0.76, sz: 1.04 }
    ];
    const builtB = buildSculptedCanopyLobesAndCards(lobesB, new THREE.Vector3(0, 4.10, 0), 2.20, 6.05, 34, 47.8);

    // -------------------------------------------------------------------------
    // 広葉樹アーキタイプC：少し傾いた野原の双幹樹（株立ちした2本幹＋非対称14房＋30葉房カード）
    // -------------------------------------------------------------------------
    const stem1Curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.08, 0.0, 0.02),
      new THREE.Vector3(-0.36, 1.15, 0.12),
      new THREE.Vector3(-0.78, 2.35, 0.24),
      new THREE.Vector3(-1.12, 3.25, 0.32)
    ]);
    const stem2Curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.10, 0.0, -0.02),
      new THREE.Vector3(0.46, 0.95, -0.14),
      new THREE.Vector3(0.96, 1.98, -0.28),
      new THREE.Vector3(1.38, 2.78, -0.36)
    ]);
    const subTwigC1 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.62, 2.05, 0.18),
      new THREE.Vector3(-0.24, 2.95, -0.46),
      new THREE.Vector3(-0.05, 3.55, -0.86)
    ]);
    const subTwigC2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.78, 1.75, -0.22),
      new THREE.Vector3(0.55, 2.48, 0.42),
      new THREE.Vector3(0.42, 2.92, 0.86)
    ]);
    const broadleafTrunkC = mergeGeometries([
      createRootedTrunkPart(0.32, 0.56, 0.75, 0.26, 0.0, 0.0, 5, 3.9),
      new THREE.TubeGeometry(stem1Curve, 12, 0.17, 10, false),
      new THREE.TubeGeometry(stem2Curve, 12, 0.14, 10, false),
      new THREE.TubeGeometry(subTwigC1, 8, 0.095, 8, false),
      new THREE.TubeGeometry(subTwigC2, 8, 0.088, 8, false)
    ]);

    const lobesC = [
      // 左主幹の高めキャノピー群
      { x: -1.16, y: 3.48, z: 0.34,  r: 0.88, sx: 1.20, sy: 0.82, sz: 1.12 },
      { x: -1.78, y: 3.22, z: 0.12,  r: 0.68, sx: 1.24, sy: 0.72, sz: 1.08 },
      { x: -0.74, y: 3.88, z: 0.56,  r: 0.74, sx: 1.14, sy: 0.80, sz: 1.08 },
      { x: -1.32, y: 3.96, z: -0.18, r: 0.66, sx: 1.12, sy: 0.78, sz: 1.08 },
      { x: -0.82, y: 4.34, z: 0.18,  r: 0.64, sx: 1.10, sy: 0.82, sz: 1.06 },
      { x: -0.08, y: 3.66, z: -0.88, r: 0.76, sx: 1.18, sy: 0.76, sz: 1.14 },
      { x: -0.58, y: 3.36, z: -0.56, r: 0.62, sx: 1.14, sy: 0.72, sz: 1.08 },
      // 右副幹の低め傾きキャノピー群
      { x: 1.44,  y: 2.92, z: -0.38, r: 0.84, sx: 1.24, sy: 0.74, sz: 1.12 },
      { x: 2.02,  y: 2.68, z: -0.14, r: 0.60, sx: 1.26, sy: 0.68, sz: 1.04 },
      { x: 1.06,  y: 3.32, z: -0.08, r: 0.72, sx: 1.16, sy: 0.78, sz: 1.08 },
      { x: 1.32,  y: 2.74, z: -0.96, r: 0.58, sx: 1.18, sy: 0.68, sz: 1.10 },
      { x: 0.44,  y: 3.04, z: 0.88,  r: 0.72, sx: 1.20, sy: 0.74, sz: 1.12 },
      { x: 0.92,  y: 2.86, z: 0.54,  r: 0.56, sx: 1.16, sy: 0.68, sz: 1.06 },
      { x: 0.16,  y: 3.48, z: 0.16,  r: 0.64, sx: 1.14, sy: 0.76, sz: 1.08 }
    ];
    const builtC = buildSculptedCanopyLobesAndCards(lobesC, new THREE.Vector3(0.05, 3.35, 0.0), 2.15, 4.85, 30, 89.2);

    // -------------------------------------------------------------------------
    // 針葉樹：6段の軸ずれ＆深い非対称切れ込み枝房（円錐図形感を完全払拭）
    // -------------------------------------------------------------------------
    const coniferTrunkGeom = createRootedTrunkPart(0.11, 0.38, 3.8, 0.20, 0.08, -0.04, 4, 5.2);

    const tierSpecs = [
      { yBot: 0.95, yTop: 2.45, rMax: 1.96, waves: 8, phase: 0.1,  ox: 0.00,  oz: 0.00,  tiltX: 0.02,  tiltZ: -0.02 },
      { yBot: 1.82, yTop: 3.32, rMax: 1.66, waves: 9, phase: 0.85, ox: 0.09,  oz: -0.06, tiltX: -0.03, tiltZ: 0.03 },
      { yBot: 2.68, yTop: 4.12, rMax: 1.38, waves: 8, phase: 1.75, ox: -0.07, oz: 0.08,  tiltX: 0.04,  tiltZ: 0.02 },
      { yBot: 3.48, yTop: 4.86, rMax: 1.10, waves: 7, phase: 2.55, ox: 0.08,  oz: 0.04,  tiltX: -0.02, tiltZ: -0.04 },
      { yBot: 4.24, yTop: 5.58, rMax: 0.82, waves: 7, phase: 3.40, ox: -0.05, oz: -0.05, tiltX: 0.03,  tiltZ: 0.03 },
      { yBot: 4.96, yTop: 6.38, rMax: 0.54, waves: 6, phase: 4.20, ox: 0.04,  oz: -0.02, tiltX: -0.02, tiltZ: 0.02 }
    ];
    const coniferTiers = tierSpecs.map(function (ts, tIdx) {
      const h = ts.yTop - ts.yBot;
      const cg = new THREE.CylinderGeometry(0.04, ts.rMax, h, 42, 7, false);
      const cp = cg.attributes.position;
      const cu = cg.attributes.uv;
      const cOcc = new Float32Array(cp.count);

      for (let i = 0; i < cp.count; i++) {
        const vx = cp.getX(i), vy = cp.getY(i), vz = cp.getZ(i);
        const uNorm = clamp((vy + h * 0.5) / h, 0.0, 1.0);
        const ang = Math.atan2(vz, vx);
        const rad = Math.hypot(vx, vz);

        if (rad > 0.02) {
          // 深い切れ込み（枝房ごとに長さと垂れ角が非対称にばらけ、先端が少し跳ね上がる）
          const lobeWave = Math.sin(ang * ts.waves + ts.phase);
          const asymNoise = noise3D(Math.cos(ang) * 2.4 + tIdx * 3.1, uNorm * 2.0, Math.sin(ang) * 2.4);
          const deepCleft = 0.72 + 0.32 * lobeWave + 0.24 * (asymNoise - 0.5);
          const branchSpread = Math.pow(Math.max(0.0, 1.0 - uNorm), 1.15) / Math.max(0.08, 1.0 - uNorm);
          const rMul = clamp(deepCleft * (0.35 + 0.65 * (1.0 - uNorm)) + uNorm * 0.85, 0.48, 1.32) * clamp(branchSpread, 0.76, 1.20);

          // 枝中腹が重みで垂れ、外縁先端のみわずかに上へ反り返る松・モミ特有の曲線
          const tipCurl = Math.pow(Math.max(0.0, 1.0 - uNorm), 2.4) * 0.18 * Math.max(0.0, lobeWave);
          const droopY = -0.22 * (1.0 - uNorm) * (0.4 + 0.6 * Math.max(0.0, lobeWave)) + tipCurl;

          const nx = vx * rMul + ts.ox + (uNorm - 0.5) * ts.tiltX * h;
          const ny = ts.yBot + uNorm * h + droopY;
          const nz = vz * rMul + ts.oz + (uNorm - 0.5) * ts.tiltZ * h;
          cp.setXYZ(i, nx, ny, nz);

          // 段の下裏・切れ込み谷間を深く暗く落とす
          const valleyDark = smoothstep(0.4, -0.8, lobeWave) * 0.45;
          const tierUnder = (1.0 - uNorm) * 0.36 + (1.0 - tIdx / 6.0) * 0.22;
          cOcc[i] = clamp(valleyDark + tierUnder, 0.0, 0.95);
        } else {
          const isBottomCenter = vy < 0;
          const recess = isBottomCenter ? 0.34 : 0.0;
          cp.setXYZ(i, vx + ts.ox, ts.yBot + uNorm * h + recess, vz + ts.oz);
          cOcc[i] = isBottomCenter ? 0.96 : 0.10;
        }
        cu.setY(i, clamp(0.08 + uNorm * 0.84, 0.05, 0.95));
      }
      cg.computeVertexNormals();
      cg.setAttribute('aCanopyOcc', new THREE.BufferAttribute(cOcc, 1));
      return cg;
    });
    const coniferCrownGeom = mergeGeometries(coniferTiers);

    // -------------------------------------------------------------------------
    // 低木ブッシュ：8房の多スケール凹凸葉塊 ＋ 16枚の外縁葉房カード
    // -------------------------------------------------------------------------
    const bushLobeSpecs = [
      { x: -0.05, y: 0.58, z: 0.02,  r: 0.46, sx: 1.18, sy: 0.84, sz: 1.12 },
      { x: 0.46,  y: 0.42, z: 0.22,  r: 0.38, sx: 1.22, sy: 0.76, sz: 1.08 },
      { x: -0.44, y: 0.44, z: -0.18, r: 0.40, sx: 1.16, sy: 0.78, sz: 1.14 },
      { x: 0.14,  y: 0.38, z: -0.46, r: 0.34, sx: 1.18, sy: 0.74, sz: 1.12 },
      { x: -0.18, y: 0.36, z: 0.44,  r: 0.32, sx: 1.20, sy: 0.72, sz: 1.08 },
      { x: 0.72,  y: 0.26, z: -0.12, r: 0.26, sx: 1.24, sy: 0.68, sz: 1.06 },
      { x: -0.68, y: 0.28, z: 0.18,  r: 0.25, sx: 1.22, sy: 0.68, sz: 1.08 },
      { x: 0.12,  y: 0.76, z: -0.06, r: 0.30, sx: 1.10, sy: 0.82, sz: 1.06 }
    ];
    const builtBush = buildSculptedCanopyLobesAndCards(bushLobeSpecs, new THREE.Vector3(0, 0.45, 0), 0.05, 1.05, 16, 131.6);

    return {
      broadleafArchetypes: [
        { trunkGeom: broadleafTrunkA, crownGeom: builtA.crownGeom, cardGeom: builtA.cardGeom },
        { trunkGeom: broadleafTrunkB, crownGeom: builtB.crownGeom, cardGeom: builtB.cardGeom },
        { trunkGeom: broadleafTrunkC, crownGeom: builtC.crownGeom, cardGeom: builtC.cardGeom }
      ],
      coniferTrunkGeom: coniferTrunkGeom,
      coniferCrownGeom: coniferCrownGeom,
      bushGeom: builtBush.crownGeom,
      bushCardGeom: builtBush.cardGeom
    };
  }

  // 3種類の自然岩ジオメトリ
  function createNaturalRockGeometries() {
    const configs = [
      {
        sx: 1.28, sy: 0.64, sz: 1.06, seed: 61.3, crease: 0.24,
        planes: [[0.2, 0.92, 0.15, 0.32], [-0.4, 0.78, -0.35, 0.36]]
      },
      {
        sx: 1.12, sy: 0.92, sz: 0.96, seed: 73.9, crease: 0.50,
        planes: [[0.62, 0.68, 0.38, 0.36], [-0.72, 0.58, 0.36, 0.35], [0.12, 0.85, -0.52, 0.38]]
      },
      {
        sx: 1.05, sy: 0.76, sz: 0.94, seed: 89.1, crease: 0.34,
        planes: [[-0.32, 0.86, 0.40, 0.36], [0.55, 0.65, -0.52, 0.38]]
      }
    ];

    return configs.map(function (cfg) {
      return createWeldedSculptedIcosahedron(0.55, 3, function (x, y, z) {
        const len = Math.hypot(x, y, z) || 1.0;
        const nx = x / len, ny = y / len, nz = z / len;
        const fbm = fbm3D(nx * 2.4 + cfg.seed, ny * 2.8, nz * 2.4 - cfg.seed, 3);
        const strataStep = Math.sin((ny * 5.0 + fbm * 1.4) * Math.PI) * 0.045;
        const scale = 0.86 + fbm * 0.30 + strataStep;

        let px = x * scale * cfg.sx;
        let py = y * scale * cfg.sy;
        let pz = z * scale * cfg.sz;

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

        if (py < -0.22) {
          py = -0.22 + (py + 0.22) * 0.20;
        }
        return { x: px, y: py, z: pz };
      }, cfg.crease);
    });
  }

  // 根張り切り株ジオメトリ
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

  function createStumpTopCapGeometry(seed) {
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

  // 補給木箱プロップ
  function buildFuelSupplyCrate(mats, seedHuskGeom, seedCount) {
    const crate = new THREE.Group();
    const w = 0.86, h = 0.54, d = 0.68;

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

    [0.14, 0.42].forEach(function (by) {
      const bandFront = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.045, d + 0.04), mats.mat_metal_brass);
      bandFront.position.y = by;
      bandFront.castShadow = true;
      crate.add(bandFront);
    });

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

    const crateAO = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 1.55), mats.mat_contact_ao);
    crateAO.rotation.x = -Math.PI * 0.5;
    crateAO.position.set(-0.18, 0.018, -0.08);
    crate.add(crateAO);

    return crate;
  }

  // 吹き流し風見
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

    const ao = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), mats.mat_contact_ao);
    ao.rotation.x = -Math.PI * 0.5;
    ao.position.set(-0.10, 0.018, -0.04);
    root.add(ao);

    return { root: root, swivelPivot: swivelPivot, sockSegments: sockSegments };
  }

  // ===========================================================================
  // 遠景3重浸食山脈リング（4オクターブ リッジドFBM尖頭稜線・U字谷・手前張り出し支尾根リブ・高コントラスト陰影）
  // ===========================================================================
  function buildMountainRingMesh(cfg, mats) {
    const segs = cfg.segments || 180;
    const rings = 7; // 山裾 -> 手前支尾根先端 -> 山腹下段 -> 山腹上段 -> 鋭い主稜線ピーク -> 背斜面 -> 外裾
    const positions = [];
    const colors = [];
    const uvs = [];
    const indices = [];

    const baseCol = new THREE.Color(cfg.baseHex);
    const shadowCol = new THREE.Color(cfg.shadowHex);
    const hazeCol = new THREE.Color(cfg.hazeHex);
    const snowCol = cfg.snowHex ? new THREE.Color(cfg.snowHex) : null;
    const workCol = new THREE.Color();
    const sunDirXZ = new THREE.Vector2(25.0, 9.2).normalize();

    const ridgeHeights = new Float32Array(segs + 1);
    const spurStrengths = new Float32Array(segs + 1);

    for (let s = 0; s <= segs; s++) {
      const iWrap = s % segs;
      const theta = (iWrap / segs) * Math.PI * 2.0;
      const cx = Math.cos(theta);
      const cz = Math.sin(theta);

      // 円周上で完全にシームレスかつ正弦波感ゼロの4オクターブ・リッジドFBM浸食稜線
      const rMain = ridgedFbm3D(cx * 3.1 + cfg.seed * 4.3, cfg.seed * 1.7, cz * 3.1 - cfg.seed * 2.9, 4);
      const macroMassif = fbm3D(cx * 1.45 - cfg.seed * 2.1, 3.4, cz * 1.45 + cfg.seed * 1.9, 3);
      // U字谷の深い切れ込み（谷間を低く抑え、主峰群を鋭く立ち上げる）
      const valleyCarve = Math.pow(clamp(macroMassif * 1.18 - 0.08, 0.0, 1.0), 1.45);
      const sharpPeak = clamp(rMain * (0.42 + 0.78 * valleyCarve), 0.0, 1.0);

      ridgeHeights[s] = lerp(cfg.minH, cfg.maxH, sharpPeak);
      // 山腹から手前へ突き出す支尾根（スパーリブ）
      const spurNoise = ridgedFbm3D(cx * 7.8 + cfg.seed * 9.1, 5.2, cz * 7.8 - cfg.seed * 6.4, 3);
      spurStrengths[s] = spurNoise * sharpPeak;
    }

    const rOffsets = [-cfg.width * 0.62, -cfg.width * 0.40, -cfg.width * 0.22, -cfg.width * 0.09, 0.0, cfg.width * 0.22, cfg.width * 0.52];
    const hRatios = [-0.14, 0.20, 0.48, 0.76, 1.0, 0.56, -0.18];

    for (let r = 0; r < rings; r++) {
      for (let s = 0; s <= segs; s++) {
        const theta = ((s % segs) / segs) * Math.PI * 2.0;
        const peakH = ridgeHeights[s];
        const spur = spurStrengths[s];

        // 支尾根リブが手前（内側）へ立体的に張り出し、U字谷の奥行きを作る
        const spurPullIn = (r >= 1 && r <= 3)
          ? -spur * cfg.width * (r === 2 ? 0.28 : 0.18)
          : 0.0;
        const spurHeightBoost = (r >= 1 && r <= 3) ? spur * (peakH - cfg.baseY) * 0.16 : 0.0;

        const rad = cfg.radius + rOffsets[r] + spurPullIn;
        const y = hRatios[r] < 0
          ? cfg.baseY
          : (lerp(cfg.baseY, peakH, hRatios[r]) + spurHeightBoost);

        const px = Math.cos(theta) * rad;
        const pz = Math.sin(theta) * rad;
        positions.push(px, y, pz);
        uvs.push((s / segs) * 22.0, clamp((y - cfg.baseY) / Math.max(1.0, cfg.maxH), 0.0, 1.0) * 3.0);

        const prevH = ridgeHeights[(s - 1 + segs) % segs];
        const nextH = ridgeHeights[(s + 1) % segs];
        const prevSpur = spurStrengths[(s - 1 + segs) % segs];
        const nextSpur = spurStrengths[(s + 1) % segs];

        const tangX = -Math.sin(theta), tangZ = Math.cos(theta);
        const slopeAlong = (prevH - nextH) * 0.22 + (prevSpur - nextSpur) * (r <= 3 ? 2.4 : 0.4);
        const radialSign = r <= 4 ? -1.0 : 1.0;
        const nx = Math.cos(theta) * radialSign * 0.55 + tangX * slopeAlong;
        const nz = Math.sin(theta) * radialSign * 0.55 + tangZ * slopeAlong;
        const nLen = Math.hypot(nx, nz) || 1.0;
        const sunFacing = clamp((nx / nLen) * sunDirXZ.x + (nz / nLen) * sunDirXZ.y, -1.0, 1.0);

        // 太陽側斜面と谷影斜面のコントラストを強化
        const valleyAO = (r <= 3) ? smoothstep(0.05, 0.65, spur) * 0.35 + 0.65 : 0.85;
        const litFactor = clamp((0.44 + sunFacing * 0.54) * valleyAO, 0.04, 1.0);

        workCol.copy(shadowCol).lerp(baseCol, litFactor);

        const altNorm = clamp(y / cfg.maxH, 0.0, 1.0);
        if (snowCol && altNorm > 0.62) {
          const ridgeCrest = r === 4 ? 1.0 : (r === 3 ? 0.75 : 0.35);
          const snowAmt = smoothstep(0.62, 0.92, altNorm) * (0.30 + 0.70 * litFactor) * ridgeCrest;
          workCol.lerp(snowCol, snowAmt * 0.84);
        }

        const baseHaze = smoothstep(cfg.minH * 0.52, cfg.baseY + 2.0, y);
        workCol.lerp(hazeCol, baseHaze * 0.42);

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

  // 燕尾タペストリー旗
  function createSwallowtailBannerGeometry(width, height) {
    const cols = 4, rows = 8;
    const hw = width * 0.5;
    const pos = [], uvs = [], idx = [];
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const x = (u - 0.5) * 2.0 * hw * (1.0 - v * 0.08);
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

  // ===========================================================================
  // カメラ手前の前景フレーミング（左右下隅：苔境界石・低木杭と麻ロープ柵・シダ＆ススキ穂束）
  // ===========================================================================
  function buildForegroundFraming(stage1Group, mats, rockGeoms, fernGeom) {
    const fgGroup = new THREE.Group();
    stage1Group.add(fgGroup);

    // 操作と中央上昇視界を一切邪魔せず、開始画面の左右下隅で4層奥行きを作る木杭＆麻ロープ柵
    const fenceSides = [
      // 左手前柵（画面左下隅に覗く）
      {
        posts: [[-2.95, 5.75, 0.86], [-4.55, 6.45, 0.96], [-6.35, 7.15, 0.88]],
        boulders: [[-2.65, 5.45, 0.62], [-3.85, 6.05, 0.82], [-5.25, 6.85, 0.95]]
      },
      // 右手前柵（画面右下隅に覗く）
      {
        posts: [[3.95, 5.85, 0.88], [5.55, 6.50, 0.98], [7.25, 7.20, 0.86]],
        boulders: [[3.60, 5.50, 0.66], [4.95, 6.15, 0.86], [6.45, 6.85, 0.92]]
      }
    ];

    const fernPlacements = [];
    const plumeCurves = [];

    fenceSides.forEach(function (sideCfg, sIdx) {
      const postTops = [];
      sideCfg.posts.forEach(function (p, pIdx) {
        const px = p[0], pz = p[1], ph = p[2];
        const py = getTerrainHeight(px, pz);

        const postGroup = new THREE.Group();
        postGroup.position.set(px, py - 0.04, pz);
        postGroup.rotation.set((hash1(sIdx * 11 + pIdx) - 0.5) * 0.10, pIdx * 1.1, (hash1(sIdx * 17 + pIdx) - 0.5) * 0.10);

        const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.115, ph, 12), mats.mat_wood_bark);
        stake.position.y = ph * 0.5;
        stake.castShadow = true;
        stake.receiveShadow = true;
        postGroup.add(stake);

        const stakeCap = new THREE.Mesh(new THREE.CircleGeometry(0.083, 12), mats.mat_wood_endgrain);
        stakeCap.rotation.x = -Math.PI * 0.5;
        stakeCap.position.y = ph + 0.002;
        stakeCap.receiveShadow = true;
        postGroup.add(stakeCap);

        const brassBand = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.016, 8, 16), mats.mat_metal_brass);
        brassBand.rotation.x = Math.PI * 0.5;
        brassBand.position.y = ph * 0.80;
        brassBand.castShadow = true;
        postGroup.add(brassBand);

        const pAo = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.72), mats.mat_contact_ao);
        pAo.rotation.x = -Math.PI * 0.5;
        pAo.rotation.z = -0.35;
        pAo.position.set(-0.14, 0.055, -0.05);
        postGroup.add(pAo);

        fgGroup.add(postGroup);
        postTops.push(new THREE.Vector3(px, py + ph * 0.76, pz));

        // 木杭足元のシダ束＆ススキ穂
        fernPlacements.push({ x: px + (sIdx === 0 ? 0.28 : -0.28), z: pz - 0.18, s: 0.92 + pIdx * 0.12 });
        fernPlacements.push({ x: px + (sIdx === 0 ? -0.35 : 0.35), z: pz + 0.15, s: 1.05 + pIdx * 0.10 });
      });

      // 木杭間を優美に弛んで繋ぐ麻ロープ（TubeGeometry + mat_sail_canvas）
      for (let k = 0; k < postTops.length - 1; k++) {
        const a = postTops[k];
        const b = postTops[k + 1];
        const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
        mid.y -= 0.16;
        const ropeCurve = new THREE.CatmullRomCurve3([a, mid, b]);
        const ropeMesh = new THREE.Mesh(new THREE.TubeGeometry(ropeCurve, 14, 0.022, 8, false), mats.mat_sail_canvas);
        ropeMesh.castShadow = true;
        fgGroup.add(ropeMesh);
      }

      // 苔むした前景境界石
      sideCfg.boulders.forEach(function (b, bIdx) {
        const bx = b[0], bz = b[1], bs = b[2];
        const by = getTerrainHeight(bx, bz);
        const bm = new THREE.Mesh(rockGeoms[(bIdx + sIdx) % 3], mats.mat_natural_rock);
        bm.position.set(bx, by + bs * 0.14 - 0.09, bz);
        bm.rotation.set(0.12 * (bIdx - 1), bIdx * 1.9 + sIdx, -0.08 * bIdx);
        bm.scale.set(bs * 1.18, bs * 0.88, bs);
        bm.castShadow = true;
        bm.receiveShadow = true;
        fgGroup.add(bm);

        const rAo = new THREE.Mesh(new THREE.PlaneGeometry(bs * 2.1, bs * 1.6), mats.mat_contact_ao);
        rAo.rotation.x = -Math.PI * 0.5;
        rAo.rotation.z = -0.35;
        rAo.position.set(bx - bs * 0.24, by + 0.024, bz - bs * 0.09);
        fgGroup.add(rAo);

        fernPlacements.push({ x: bx + (sIdx === 0 ? -0.36 : 0.36), z: bz + 0.22, s: 0.84 + bIdx * 0.16 });

        // 風に揺れるススキの穂（金色麦わら色）
        for (let p = 0; p < 2; p++) {
          const sx = bx + (p === 0 ? -0.22 : 0.24) * (sIdx === 0 ? 1 : -1);
          const sz = bz + 0.16 + p * 0.14;
          const sy = getTerrainHeight(sx, sz);
          const leanX = (sIdx === 0 ? 0.24 : -0.24) + (p - 0.5) * 0.12;
          plumeCurves.push({
            base: new THREE.Vector3(sx, sy, sz),
            leanX: leanX,
            h: 0.96 + bIdx * 0.14 + p * 0.10
          });
        }
      });
    });

    // シダ束 InstancedMesh
    const fernInst = new THREE.InstancedMesh(fernGeom, mats.mat_foliage_leaf, fernPlacements.length);
    fernInst.castShadow = true;
    fernInst.receiveShadow = true;
    fernInst.frustumCulled = false;
    const dummy = new THREE.Object3D();
    const fCol = new THREE.Color();
    for (let i = 0; i < fernPlacements.length; i++) {
      const fp = fernPlacements[i];
      const fy = getTerrainHeight(fp.x, fp.z);
      dummy.position.set(fp.x, fy - 0.03, fp.z);
      dummy.rotation.set(0, i * 1.95, 0);
      dummy.scale.setScalar(fp.s);
      dummy.updateMatrix();
      fernInst.setMatrixAt(i, dummy.matrix);
      fCol.setHSL(0.26 + (i % 3) * 0.02, 0.52, 0.34 + (i % 4) * 0.05);
      fernInst.setColorAt(i, fCol);
    }
    fernInst.instanceMatrix.needsUpdate = true;
    fernInst.instanceColor.needsUpdate = true;
    fgGroup.add(fernInst);

    // ススキ穂メッシュ群
    const stalkGeoms = [];
    const plumeHeadGeoms = [];
    plumeCurves.forEach(function (pc) {
      const c = new THREE.CatmullRomCurve3([
        pc.base,
        new THREE.Vector3(pc.base.x + pc.leanX * 0.4, pc.base.y + pc.h * 0.55, pc.base.z - 0.06),
        new THREE.Vector3(pc.base.x + pc.leanX, pc.base.y + pc.h, pc.base.z - 0.14)
      ]);
      stalkGeoms.push(new THREE.TubeGeometry(c, 8, 0.011, 6, false));

      const tipC = new THREE.CatmullRomCurve3([
        new THREE.Vector3(pc.base.x + pc.leanX * 0.65, pc.base.y + pc.h * 0.74, pc.base.z - 0.09),
        new THREE.Vector3(pc.base.x + pc.leanX * 1.05, pc.base.y + pc.h * 1.02, pc.base.z - 0.15),
        new THREE.Vector3(pc.base.x + pc.leanX * 1.32, pc.base.y + pc.h * 1.12, pc.base.z - 0.20)
      ]);
      plumeHeadGeoms.push(new THREE.TubeGeometry(tipC, 7, 0.032, 7, false));
    });
    if (stalkGeoms.length > 0) {
      const stalkMesh = new THREE.Mesh(mergeGeometries(stalkGeoms), mats.mat_foliage_leaf);
      stalkMesh.castShadow = true;
      fgGroup.add(stalkMesh);

      const plumeMesh = new THREE.Mesh(mergeGeometries(plumeHeadGeoms), mats.mat_sail_canvas);
      plumeMesh.castShadow = true;
      fgGroup.add(plumeMesh);
    }
  }

  // ===========================================================================
  // 第2〜第3段階の上昇空間ランドマーク：節理岩肌の小型浮遊岩礁7基（草木・石灯・垂れ雲付き）
  // ===========================================================================
  function buildFloatingSkyCrags(scene, mats, cumulusGeoms, bushGeom, bushCardGeom) {
    const cragSpecs = [
      { x: -25.5, y: 46.0,  z: -18.5, s: 1.05, treeTint: 0x3b8432, rot: 0.4 },
      { x: 26.8,  y: 58.5,  z: -21.0, s: 1.18, treeTint: 0x4c9636, rot: 1.7 },
      { x: -34.0, y: 72.0,  z: -28.0, s: 1.38, treeTint: 0x2f7432, rot: 2.9 },
      { x: 32.5,  y: 84.5,  z: -25.5, s: 1.26, treeTint: 0x5aa038, rot: 4.1 },
      { x: -27.0, y: 98.0,  z: -20.5, s: 1.15, treeTint: 0x3b8432, rot: 5.2 },
      { x: 38.0,  y: 108.5, z: -32.0, s: 1.42, treeTint: 0x2d6e38, rot: 0.9 },
      { x: -36.5, y: 116.5, z: -30.0, s: 1.28, treeTint: 0x488f38, rot: 2.3 }
    ];

    // 共通浮遊岩礁スパイアジオメトリ
    const spireGeom = new THREE.CylinderGeometry(2.15, 0.12, 2.35, 16, 5, false);
    spireGeom.translate(0, -1.12, 0);
    const spPos = spireGeom.attributes.position;
    for (let i = 0; i < spPos.count; i++) {
      const vx = spPos.getX(i), vy = spPos.getY(i), vz = spPos.getZ(i);
      const t = clamp((0.06 - vy) / 2.35, 0.0, 1.0);
      const ang = Math.atan2(vz, vx);
      const rad = Math.hypot(vx, vz);
      if (rad > 0.04) {
        const rib = 1.0 + 0.22 * Math.sin(ang * 6.0 + t * 2.5) + 0.12 * Math.cos(ang * 9.0 - t * 3.1);
        const cone = Math.pow(Math.max(0.0, 1.0 - t * 0.92), 0.65) / Math.max(0.08, 1.0 - t * 0.95);
        const mul = rib * clamp(cone, 0.62, 1.28);
        spPos.setXYZ(i, vx * mul, vy, vz * mul);
      }
    }
    const spireNonIdx = spireGeom.toNonIndexed();
    spireNonIdx.computeVertexNormals();

    const turfCapGeom = createPlanarTopCylinderGeometry(2.08, 2.18, 0.26, 20, 0.22);
    turfCapGeom.translate(0, 0.10, 0);

    const crags = [];
    cragSpecs.forEach(function (cs, idx) {
      const g = new THREE.Group();
      g.position.set(cs.x, cs.y, cs.z);
      g.rotation.y = cs.rot;
      g.scale.setScalar(cs.s);

      const rockBody = new THREE.Mesh(spireNonIdx, mats.mat_natural_rock);
      rockBody.castShadow = true;
      rockBody.receiveShadow = true;
      g.add(rockBody);

      const turfCap = new THREE.Mesh(turfCapGeom, mats.mat_stone_masonry);
      turfCap.receiveShadow = true;
      g.add(turfCap);

      // 岩礁上の緑ブッシュ（樹冠マットマテリアル＋切り抜き葉房カード）
      const bushMat = mats.mat_tree_canopy.clone();
      bushMat.name = 'mat_tree_canopy';
      bushMat.color.setHex(cs.treeTint);
      const bushM = new THREE.Mesh(bushGeom, bushMat);
      bushM.position.set(-0.45, 0.20, -0.15);
      bushM.scale.setScalar(1.35);
      bushM.castShadow = true;
      g.add(bushM);

      const cardMat = mats.mat_tree_leaf_card.clone();
      cardMat.name = 'mat_tree_leaf_card';
      cardMat.color.setHex(cs.treeTint);
      const bushCards = new THREE.Mesh(bushCardGeom, cardMat);
      bushCards.position.copy(bushM.position);
      bushCards.scale.copy(bushM.scale);
      g.add(bushCards);

      // 小さな石灯（文字ゼロの幾何学石柱＋星結晶コア）
      const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 0.48, 8), mats.mat_stone_masonry);
      lanternBase.position.set(0.82, 0.46, 0.32);
      g.add(lanternBase);

      const lanternGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), mats.mat_star_crystal);
      lanternGem.position.set(0.82, 0.84, 0.32);
      g.add(lanternGem);

      const lanternRoof = new THREE.Mesh(new THREE.ConeGeometry(0.30, 0.22, 8), mats.mat_stone_masonry);
      lanternRoof.position.set(0.82, 1.06, 0.32);
      g.add(lanternRoof);

      // 岩礁の足元に絡みつく雲の滝シェルフ
      const wispA = new THREE.Mesh(cumulusGeoms[idx % 2 === 0 ? 0 : 4], mats.mat_cloud_puff);
      wispA.position.set(0.4, -0.52, 0.3);
      wispA.scale.set(1.25, 0.72, 1.15);
      g.add(wispA);

      scene.add(g);
      crags.push({ group: g, baseY: cs.y, phase: idx * 1.15 });
    });

    return crags;
  }

  /**
   * 3段階すべてを含む真の3Dワールド構築
   */
  function buildWorld(scene, mats, stateEngine) {
    const worldRefs = {
      getTerrainHeight: getTerrainHeight,
      getTerrainNormal: getTerrainNormal
    };

    // 0. 高度連動非線形スカイドーム
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(450, 48, 32), mats.mat_sky_dome);
    scene.add(skyDome);
    worldRefs.skyDome = skyDome;

    // =========================================================================
    // 第1段階：地面のすぐ上 (Stage 1)
    // =========================================================================
    const stage1Group = new THREE.Group();
    scene.add(stage1Group);

    // 1. 直径 340m 円形スカート地形（変数分離格子波 sin*cos を全廃し、等方性3D FBMパッチへ刷新）
    const terrainGeom = new THREE.PlaneGeometry(340, 340, 160, 160);
    terrainGeom.rotateX(-Math.PI * 0.5);
    const posAttr = terrainGeom.attributes.position;
    const uvAttr = terrainGeom.attributes.uv;
    const colArr = new Float32Array(posAttr.count * 3);

    const cMeadowBase = new THREE.Color(0x6fa65c);
    const cMeadowShadow = new THREE.Color(0x3f703a);
    const cMeadowSun = new THREE.Color(0xb6d272);
    const cApronEarth = new THREE.Color(0x8e6440);
    const cPathDirt = new THREE.Color(0x9a6f49);
    const cPondMud = new THREE.Color(0x3d4b2c);
    const cPondGravel = new THREE.Color(0x827862);
    const cPondAbyss = new THREE.Color(0x14383c);
    const cMountainFoot = new THREE.Color(0x285440);
    const vCol = new THREE.Color();

    for (let i = 0; i < posAttr.count; i++) {
      const sx = posAttr.getX(i) / 170.0;
      const sz = posAttr.getZ(i) / 170.0;
      const wx = sx * Math.sqrt(Math.max(0.0, 1.0 - 0.5 * sz * sz)) * 170.0;
      const wz = sz * Math.sqrt(Math.max(0.0, 1.0 - 0.5 * sx * sx)) * 170.0;
      const wy = getTerrainHeight(wx, wz);

      posAttr.setXYZ(i, wx, wy, wz);
      uvAttr.setXY(i, wx / 340.0 + 0.5, wz / 340.0 + 0.5);

      const dist = Math.hypot(wx, wz);
      // 格子縞の原因だった sin(wx)*cos(wz) を廃止し、回転付き3D等方FBMパッチで自然な草原の明暗ムラを生成
      const organicPatch = fbm3D(wx * 0.036 + 13.4, 2.1, wz * 0.036 - 9.7, 3);
      const hillSun = clamp((wy - 0.2) / 7.5, 0.0, 1.0);

      vCol.copy(cMeadowShadow).lerp(cMeadowBase, clamp(organicPatch * 1.18 - 0.06, 0.0, 1.0));
      vCol.lerp(cMeadowSun, hillSun * 0.44);

      const skirtBlend = smoothstep(115.0, 166.0, dist);
      vCol.lerp(cMountainFoot, skirtBlend * 0.74);

      const apronMask = smoothstep(5.6, 3.5, dist);
      const wmApron = smoothstep(4.6, 2.5, Math.hypot(wx - 14.5, wz - (-11.5)));
      vCol.lerp(cApronEarth, Math.max(apronMask * 0.86, wmApron * 0.78));

      const dPath = getMinPathDistance(wx, wz);
      const pathWobble = (fbm3D(wx * 0.28, 0.5, wz * 0.28, 2) - 0.5) * 0.34;
      const pathMask = smoothstep(1.25 + pathWobble, 0.52, dPath);
      vCol.lerp(cPathDirt, pathMask * 0.90);

      const uPond = getPondNormalizedDist(wx, wz);
      if (uPond < 1.20) {
        const mudBelt = smoothstep(1.20, 1.03, uPond) * smoothstep(0.76, 0.98, uPond);
        vCol.lerp(cPondMud, mudBelt * 0.88);
        if (uPond < 1.03) {
          const shallowBed = smoothstep(1.03, 0.82, uPond);
          vCol.lerp(cPondGravel, shallowBed * 0.82);
          const deepBed = smoothstep(0.84, 0.25, uPond);
          vCol.lerp(cPondAbyss, deepBed * 0.95);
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

    // 2. 360度を取り囲む3重の遠景浸食山並み（リッジドFBM＋U字谷＋手前張り出し支尾根）
    const mountainLayer1 = buildMountainRingMesh({
      radius: 145.0, width: 36.0, minH: 9.5, maxH: 25.5, baseY: -4.0, segments: 180,
      baseHex: 0x2d604e, shadowHex: 0x112b24, hazeHex: 0x76aab8, snowHex: null, seed: 1.4
    }, mats);
    const mountainLayer2 = buildMountainRingMesh({
      radius: 215.0, width: 48.0, minH: 20.0, maxH: 46.5, baseY: -6.0, segments: 180,
      baseHex: 0x4b7ba4, shadowHex: 0x233f5e, hazeHex: 0x9ec8de, snowHex: 0xd0e6f4, seed: 3.9
    }, mats);
    const mountainLayer3 = buildMountainRingMesh({
      radius: 290.0, width: 60.0, minH: 31.0, maxH: 64.0, baseY: -8.0, segments: 180,
      baseHex: 0x86b4d6, shadowHex: 0x5682aa, hazeHex: 0xc8e5f0, snowHex: 0xe4f3fc, seed: 7.2
    }, mats);
    stage1Group.add(mountainLayer1);
    stage1Group.add(mountainLayer2);
    stage1Group.add(mountainLayer3);

    // 3. 立体レリーフ敷石42個＋濃紺黒玄武岩＆ダイヤ稜線8芒星コンパス象嵌の発進デッキ
    const launchpadDeck = buildLaunchpadDeck(mats);
    stage1Group.add(launchpadDeck);

    // 4. 豆型輪郭の池水面メッシュ
    const pondRadialRings = 12;
    const pondAngSegs = 64;
    const pondPositions = [0.0, 0.0, 0.0];
    const pondUVs = [0.5, 0.5];
    const pondDepths = [1.0];
    const pondIndices = [];

    for (let r = 1; r <= pondRadialRings; r++) {
      const rf = r / pondRadialRings;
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

    // 5. 切り株4基 ＆ 補給木箱 ＆ 吹き流し風見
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

      const top = new THREE.Mesh(createStumpTopCapGeometry(sc.seed), mats.mat_wood_endgrain);
      top.position.y = 1.242;
      top.receiveShadow = true;
      sg.add(top);

      // 太陽光と逆方向へオフセットした濃い根元接触影AO
      const ao = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.2), mats.mat_contact_ao);
      ao.rotation.x = -Math.PI * 0.5;
      ao.position.set(-0.32, 0.08, -0.12);
      sg.add(ao);

      stage1Group.add(sg);
    });

    const crateRight = buildFuelSupplyCrate(mats, seedHuskGeom, 3);
    crateRight.position.set(6.05, getTerrainHeight(6.05, -3.55) - 0.02, -3.55);
    crateRight.rotation.y = -0.46;
    stage1Group.add(crateRight);

    const crateLeft = buildFuelSupplyCrate(mats, seedHuskGeom, 2);
    crateLeft.position.set(-5.65, getTerrainHeight(-5.65, 2.75) - 0.02, 2.75);
    crateLeft.rotation.y = 0.58;
    crateLeft.scale.setScalar(0.92);
    stage1Group.add(crateLeft);

    const windsock = buildWindsockPole(mats);
    windsock.root.position.set(5.15, getTerrainHeight(5.15, -2.15) - 0.02, -2.15);
    stage1Group.add(windsock.root);
    worldRefs.windsock = windsock;

    // 6. 風車小屋（新設リングAO ＋ 生成りアイボリー麻帆布 mat_sail_canvas ＋ 背面木製格子桟5本）
    const windmillGroup = new THREE.Group();
    const wmY = getTerrainHeight(14.5, -11.5);
    windmillGroup.position.set(14.5, wmY - 0.04, -11.5);
    windmillGroup.rotation.y = -0.42;
    stage1Group.add(windmillGroup);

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

    const wmTowerGeom = new THREE.CylinderGeometry(1.52, 2.18, 4.95, 28, 1);
    wmTowerGeom.translate(0, 4.38, 0);
    const wmTower = new THREE.Mesh(wmTowerGeom, mats.mat_wood_bark);
    wmTower.castShadow = true;
    wmTower.receiveShadow = true;
    windmillGroup.add(wmTower);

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

    winGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.54, 0.04), mats.mat_wood_frame));
    winGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.04, 0.04), mats.mat_wood_frame));

    const roofPts = [
      new THREE.Vector2(1.48, 6.72),
      new THREE.Vector2(2.12, 6.70),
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

    // 風車石土台外周 (r=2.68m / 3.60m = 0.744) にぴたりと重なる濃いリング接触影AO
    const wmAO = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), mats.mat_ring_ao);
    wmAO.rotation.x = -Math.PI * 0.5;
    wmAO.position.y = 0.07;
    windmillGroup.add(wmAO);

    // 風車ローター（生成りアイボリー麻帆布 mat_sail_canvas ＋ 背面木製格子桟5本＋外枠縦桟）
    const windmillRotor = new THREE.Group();
    windmillRotor.position.set(0, 6.15, 1.82);
    windmillGroup.add(windmillRotor);
    worldRefs.windmillRotor = windmillRotor;

    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.42, 22, 18), mats.mat_metal_brass);
    hub.castShadow = true;
    windmillRotor.add(hub);

    const sailShape = new THREE.Shape();
    sailShape.moveTo(-0.26, 0.52);
    sailShape.lineTo(0.30, 0.52);
    sailShape.lineTo(0.44, 3.86);
    sailShape.lineTo(-0.20, 3.86);
    sailShape.closePath();
    const sailGeom = new THREE.ExtrudeGeometry(sailShape, {
      depth: 0.026,
      bevelEnabled: true,
      bevelThickness: 0.010,
      bevelSize: 0.010,
      bevelSegments: 2
    });

    // 帆布背面の木製格子桟（横木5本＋外枠縦桟1本）を合体したジオメトリ
    const latticeParts = [];
    const outerRail = new THREE.BoxGeometry(0.045, 3.40, 0.055);
    outerRail.rotateZ(-0.04);
    outerRail.translate(0.48, 2.19, 0.01);
    latticeParts.push(outerRail);
    for (let s = 0; s < 5; s++) {
      const sy = 0.68 + s * 0.76;
      const slatW = lerp(0.64, 0.72, s / 4);
      const slat = new THREE.BoxGeometry(slatW, 0.048, 0.055);
      slat.translate(0.16 + (s / 4) * 0.04, sy, 0.01);
      latticeParts.push(slat);
    }
    const sailLatticeGeom = mergeGeometries(latticeParts);

    for (let b = 0; b < 4; b++) {
      const bladePivot = new THREE.Group();
      bladePivot.rotation.z = (b / 4) * Math.PI * 2;
      const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 3.98, 12), mats.mat_wood_frame);
      spar.position.y = 1.99;
      spar.castShadow = true;
      bladePivot.add(spar);

      const lattice = new THREE.Mesh(sailLatticeGeom, mats.mat_wood_frame);
      lattice.castShadow = true;
      bladePivot.add(lattice);

      const sail = new THREE.Mesh(sailGeom, mats.mat_sail_canvas);
      sail.position.set(0.12, 0, 0.036);
      sail.castShadow = true;
      sail.receiveShadow = true;
      bladePivot.add(sail);
      windmillRotor.add(bladePivot);
    }

    // =========================================================================
    // InstancedMesh 群：草タフト・ガマ・野花・自然岩・3アーキタイプ広葉樹＋葉房カード・6段針葉樹・低木・前景フレーミング
    // =========================================================================
    const dummy = new THREE.Object3D();
    const upVec = new THREE.Vector3(0, 1, 0);
    const nVec = new THREE.Vector3();
    const qAlign = new THREE.Quaternion();
    const qYaw = new THREE.Quaternion();
    const instColor = new THREE.Color();

    // 太陽逆方向 (-25, -9.2) => 正規化 (-0.938, -0.346)、仕様通り (-0.78, -0.29) 方向オフセット＆ 1.35:1 楕円伸長角
    const shadowAzimuth = Math.atan2(-9.2, -25.0);

    function setDirectionalAOMatrix(targetInst, idx, wx, wy, wz, radiusScale) {
      getTerrainNormal(wx, wz, nVec);
      qAlign.setFromUnitVectors(upVec, nVec);
      qYaw.setFromAxisAngle(upVec, -shadowAzimuth);
      const offDist = radiusScale * 0.22;
      dummy.position.set(wx - 0.78 * offDist, wy, wz - 0.29 * offDist);
      dummy.quaternion.copy(qAlign).multiply(qYaw);
      dummy.rotateX(-Math.PI * 0.5);
      dummy.scale.set(radiusScale * 1.35, radiusScale * 1.0, 1.0);
      dummy.updateMatrix();
      targetInst.setMatrixAt(idx, dummy.matrix);
    }

    // (1) 5枚束立体草タフト（320束）
    const grassTuftGeom = createGrassTuftGeometry();
    const grassTuftCount = 320;
    const grassInst = new THREE.InstancedMesh(grassTuftGeom, mats.mat_foliage_leaf, grassTuftCount);
    grassInst.castShadow = false;
    grassInst.receiveShadow = true;
    grassInst.frustumCulled = false;

    let placedGrass = 0;
    let gSeed = 1;
    while (placedGrass < grassTuftCount && gSeed < 4000) {
      gSeed++;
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
      instColor.setHSL(0.23 + hueShift * 0.06, 0.46 + hueShift * 0.16, 0.36 + hueShift * 0.16);
      grassInst.setColorAt(placedGrass, instColor);
      placedGrass++;
    }
    grassInst.instanceMatrix.needsUpdate = true;
    grassInst.instanceColor.needsUpdate = true;
    stage1Group.add(grassInst);

    // (2) 池畔のガマ（18株）
    const cattailGeoms = createCattailGeometries();
    const cattailCount = 18;
    const cattailLeafInst = new THREE.InstancedMesh(cattailGeoms.leafGeom, mats.mat_foliage_leaf, cattailCount);
    const cattailHeadInst = new THREE.InstancedMesh(cattailGeoms.headGeom, mats.mat_wood_bark, cattailCount);
    cattailLeafInst.castShadow = true;
    cattailLeafInst.receiveShadow = true;
    cattailHeadInst.castShadow = true;
    cattailLeafInst.frustumCulled = false;
    cattailHeadInst.frustumCulled = false;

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

      instColor.setRGB(0.62 + hash1(i * 5.3) * 0.16, 0.82 + hash1(i * 9.7) * 0.12, 0.48);
      cattailLeafInst.setColorAt(i, instColor);
    }
    cattailLeafInst.instanceMatrix.needsUpdate = true;
    cattailLeafInst.instanceColor.needsUpdate = true;
    cattailHeadInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(cattailLeafInst);
    stage1Group.add(cattailHeadInst);

    // (3) 立体3パーツ野花クラスター（126株：カメラ手前の左右前景群落を追加）
    const wfGeoms = createWildflowerGeometries();
    const flowerCount = 126;
    const flowerStemInst = new THREE.InstancedMesh(wfGeoms.stemGeom, mats.mat_foliage_leaf, flowerCount);
    const flowerCorollaInst = new THREE.InstancedMesh(wfGeoms.corollaGeom, mats.mat_flower_petal, flowerCount);
    const flowerCenterInst = new THREE.InstancedMesh(wfGeoms.centerGeom, mats.mat_fuel_liquid, flowerCount);
    flowerCorollaInst.castShadow = false;
    flowerCorollaInst.receiveShadow = true;
    flowerStemInst.receiveShadow = true;
    flowerStemInst.frustumCulled = false;
    flowerCorollaInst.frustumCulled = false;
    flowerCenterInst.frustumCulled = false;

    const flowerClusterCenters = [
      [5.4, -0.9], [8.3, -3.1], [6.8, -5.6], [10.4, -5.0],
      [-4.9, 1.4], [-7.8, 2.4], [-5.9, 4.7], [-6.2, -3.5],
      [-8.4, -1.6], [-13.8, -1.1], [3.8, 3.6], [-3.2, -4.6],
      [11.2, 3.4], [12.9, -8.2], [-14.2, 4.4], [1.6, -5.4],
      [-3.4, 5.7], [4.4, 5.8] // 前景左右フレーミング群落
    ];
    const colDaisy = new THREE.Color(0xfff2d4);
    const colDandelion = new THREE.Color(0xf6b92d);
    const colClover = new THREE.Color(0xee7874);

    for (let i = 0; i < flowerCount; i++) {
      const cIdx = i % flowerClusterCenters.length;
      const cc = flowerClusterCenters[cIdx];
      const ang = hash1(i * 17.3 + 3.0) * Math.PI * 2.0;
      const rad = 0.25 + Math.pow(hash1(i * 23.9 + 5.0), 0.75) * 1.45;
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
      const fs = 0.78 + hash1(i * 41.7) * 0.48;
      dummy.scale.setScalar(fs);
      dummy.updateMatrix();

      flowerStemInst.setMatrixAt(i, dummy.matrix);
      flowerCorollaInst.setMatrixAt(i, dummy.matrix);
      flowerCenterInst.setMatrixAt(i, dummy.matrix);

      const pick = ((i * 7 + cIdx * 3) % 20) / 20.0;
      if (pick < 0.45) instColor.copy(colDaisy);
      else if (pick < 0.80) instColor.copy(colDandelion);
      else instColor.copy(colClover);
      flowerCorollaInst.setColorAt(i, instColor);

      instColor.setRGB(0.56 + hash1(i * 11.1) * 0.16, 0.82 + hash1(i * 13.7) * 0.10, 0.42);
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

    // (4) 自然岩3形状クラスター（72個 ＋ 太陽光逆方向オフセット＆楕円伸長接触影AO）
    const rockGeoms = createNaturalRockGeometries();
    const rockCounts = [26, 24, 22];
    const rockInsts = rockGeoms.map(function (rg, idx) {
      const im = new THREE.InstancedMesh(rg, mats.mat_natural_rock, rockCounts[idx]);
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      return im;
    });
    const rockAOInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.75, 1.75), mats.mat_contact_ao, 72);

    const rockPalette = [
      new THREE.Color(0x9e9486),
      new THREE.Color(0x6c7580),
      new THREE.Color(0x76866e)
    ];

    const rockPlacements = [];
    const pondRockArcs = [-1.05, -0.35, 0.42, 1.35, 2.05, -2.85];
    for (let i = 0; i < 26; i++) {
      const arcCenter = pondRockArcs[i % pondRockArcs.length];
      const theta = arcCenter + (hash1(i * 13.7) - 0.5) * 0.48;
      const uRad = (i % 5 === 0) ? (0.74 + hash1(i * 7.3) * 0.14) : (0.98 + hash1(i * 19.3) * 0.10);
      const pr = getPondRadiusAtAngle(theta) * uRad;
      const rx = POND_CENTER_X + Math.cos(theta) * pr;
      const rz = POND_CENTER_Z + Math.sin(theta) * pr;
      const rs = (i % 4 === 0 ? 1.18 : 0.62) + hash1(i * 29.7) * 0.48;
      rockPlacements.push({ type: 0, x: rx, z: rz, s: rs, pal: i % 3, submerged: i % 5 === 0 });
    }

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

      const shade = 0.86 + hash1(i * 29.1) * 0.26;
      instColor.copy(rockPalette[rp.pal]).multiplyScalar(shade);
      rockInsts[rp.type].setColorAt(localIdx, instColor);

      if (rp.submerged) {
        dummy.position.set(rp.x, -999.0, rp.z);
        dummy.scale.setScalar(0.01);
        dummy.updateMatrix();
        rockAOInst.setMatrixAt(i, dummy.matrix);
      } else {
        setDirectionalAOMatrix(rockAOInst, i, rp.x, ty + 0.022, rp.z, rp.s * 1.22);
      }
    }
    rockInsts.forEach(function (im) {
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor.needsUpdate = true;
      stage1Group.add(im);
    });
    rockAOInst.frustumCulled = false;
    rockAOInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(rockAOInst);

    // (4b) カメラ手前の前景フレーミング構築（左右下隅の木杭＆麻ロープ柵・苔境界石・シダ＆ススキ穂束）
    const fernGeom = createForegroundFernGeometry();
    buildForegroundFraming(stage1Group, mats, rockGeoms, fernGeom);

    // (5) 3アーキタイプ広葉樹（各6本＝計18本＋外縁葉房カード）＋ 6段非対称針葉樹（20本）＋ 8房低木（26株＋葉房カード）
    const treeGeoms = createTreeGeometries();

    // 第4引数にアーキタイプ (0:横に張る大樹A, 1:段状抜け樹B, 2:双幹傾き樹C) を指定し隣接木のシルエット重複をゼロにする
    const broadleafCoords = [
      // アーキタイプA (6本：左端前景主役大樹 [-19.2, 2.8] を含む)
      [-19.2, 2.8, 1.14, 0],  [22.4, -15.8, 1.16, 0], [-24.6, -18.5, 1.18, 0],
      [30.5, -24.5, 1.22, 0], [-36.0, -11.5, 1.16, 0],[15.8, -46.8, 1.25, 0],
      // アーキタイプB (6本：段の間から向こうの山や空が覗く)
      [-21.5, -7.2, 0.98, 1], [19.8, -6.2, 1.04, 1],  [-31.5, -26.0, 1.24, 1],
      [35.2, -10.8, 1.12, 1], [-14.5, -45.5, 1.28, 1],[44.5, -38.5, 1.30, 1],
      // アーキタイプC (6本：野原の双幹株立ち樹)
      [-17.8, -13.5, 1.06, 2],[17.6, 3.2, 0.94, 2],   [24.8, -1.5, 1.08, 2],
      [-28.4, 12.5, 1.06, 2], [27.8, 11.8, 0.98, 2],  [-46.0, -36.0, 1.32, 2]
    ];

    const blColors = [
      new THREE.Color(0x5d8e46), // 深森緑（テクスチャ自体が豊富な明暗を持つため乗算ティントは自然な葉色域に設定）
      new THREE.Color(0x76a84c), // 若葉緑
      new THREE.Color(0x8ab852), // 陽だまり新緑
      new THREE.Color(0x98b24a)  // 暖オリーブ緑
    ];

    const coniferCoords = [
      [-26.5, -22.5, 0.96], [-33.0, -31.5, 1.14], [-41.5, -20.0, 1.08], [-23.5, -36.5, 1.02],
      [26.8, -20.5, 0.98],  [33.5, -30.0, 1.16],  [40.5, -18.5, 1.05],  [23.2, -35.8, 1.04],
      [-19.5, -54.0, 1.24], [-8.5, -62.0, 1.30],  [7.5, -64.5, 1.28],   [20.5, -55.5, 1.22],
      [-38.5, -52.0, 1.34], [37.5, -50.5, 1.32],  [-56.0, -28.0, 1.26], [55.0, -26.5, 1.25],
      [-64.0, -58.0, 1.42], [-28.0, -76.0, 1.38], [26.5, -78.0, 1.40],  [62.0, -56.0, 1.36]
    ];
    const cfCount = coniferCoords.length;

    const totalTallTrees = broadleafCoords.length + cfCount;
    const treeAOInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(5.4, 5.4), mats.mat_contact_ao, totalTallTrees);
    let aoTreeIdx = 0;

    // 3種の広葉樹アーキタイプそれぞれに幹・凹凸塊・切り抜き葉房カード InstancedMesh を生成
    for (let archIdx = 0; archIdx < 3; archIdx++) {
      const arch = treeGeoms.broadleafArchetypes[archIdx];
      const subset = broadleafCoords.filter(function (item) { return item[3] === archIdx; });
      const subCount = subset.length;

      const tInst = new THREE.InstancedMesh(arch.trunkGeom, mats.mat_wood_bark, subCount);
      const cInst = new THREE.InstancedMesh(arch.crownGeom, mats.mat_tree_canopy, subCount);
      const cardInst = new THREE.InstancedMesh(arch.cardGeom, mats.mat_tree_leaf_card, subCount);

      tInst.castShadow = true;
      tInst.receiveShadow = true;
      cInst.castShadow = true;
      cInst.receiveShadow = true;
      cardInst.castShadow = true;
      cardInst.receiveShadow = true;
      cardInst.customDepthMaterial = mats._leafCardDepthMaterial;
      tInst.frustumCulled = false;
      cInst.frustumCulled = false;
      cardInst.frustumCulled = false;

      for (let i = 0; i < subCount; i++) {
        const tc = subset[i];
        const ty = getTerrainHeight(tc[0], tc[1]);
        const ts = tc[2];
        const seedI = archIdx * 10 + i;

        dummy.position.set(tc[0], ty - 0.12, tc[1]);
        dummy.rotation.set(
          (hash1(seedI * 7.7) - 0.5) * 0.07,
          seedI * 1.93 + archIdx * 0.8,
          (hash1(seedI * 11.3) - 0.5) * 0.07
        );
        dummy.scale.set(
          ts * (0.94 + hash1(seedI * 5.1) * 0.14),
          ts * (0.93 + hash1(seedI * 8.9) * 0.16),
          ts * (0.94 + hash1(seedI * 12.3) * 0.14)
        );
        dummy.updateMatrix();

        tInst.setMatrixAt(i, dummy.matrix);
        cInst.setMatrixAt(i, dummy.matrix);
        cardInst.setMatrixAt(i, dummy.matrix);

        instColor.copy(blColors[(seedI + archIdx) % blColors.length]).multiplyScalar(0.92 + hash1(seedI * 17.1) * 0.18);
        cInst.setColorAt(i, instColor);
        cardInst.setColorAt(i, instColor);

        setDirectionalAOMatrix(treeAOInst, aoTreeIdx++, tc[0], ty + 0.045, tc[1], ts * 1.18);
      }

      tInst.instanceMatrix.needsUpdate = true;
      cInst.instanceMatrix.needsUpdate = true;
      cInst.instanceColor.needsUpdate = true;
      cardInst.instanceMatrix.needsUpdate = true;
      cardInst.instanceColor.needsUpdate = true;

      stage1Group.add(tInst);
      stage1Group.add(cInst);
      stage1Group.add(cardInst);
    }

    // 6段非対称針葉樹（mat_tree_canopy を割り当て）
    const cfTrunkInst = new THREE.InstancedMesh(treeGeoms.coniferTrunkGeom, mats.mat_wood_bark, cfCount);
    const cfCrownInst = new THREE.InstancedMesh(treeGeoms.coniferCrownGeom, mats.mat_tree_canopy, cfCount);
    cfTrunkInst.castShadow = true;
    cfTrunkInst.receiveShadow = true;
    cfCrownInst.castShadow = true;
    cfCrownInst.receiveShadow = true;

    const cfColors = [
      new THREE.Color(0x3f7050),
      new THREE.Color(0x4b805c),
      new THREE.Color(0x588e64)
    ];

    for (let i = 0; i < cfCount; i++) {
      const tc = coniferCoords[i];
      const ty = getTerrainHeight(tc[0], tc[1]);
      const ts = tc[2];

      dummy.position.set(tc[0], ty - 0.12, tc[1]);
      dummy.rotation.set((hash1(i * 4.3) - 0.5) * 0.05, i * 2.15, (hash1(i * 9.1) - 0.5) * 0.05);
      dummy.scale.set(ts, ts * (0.94 + hash1(i * 13.9) * 0.24), ts);
      dummy.updateMatrix();
      cfTrunkInst.setMatrixAt(i, dummy.matrix);
      cfCrownInst.setMatrixAt(i, dummy.matrix);

      instColor.copy(cfColors[i % cfColors.length]).multiplyScalar(0.90 + hash1(i * 19.7) * 0.18);
      cfCrownInst.setColorAt(i, instColor);

      setDirectionalAOMatrix(treeAOInst, aoTreeIdx++, tc[0], ty + 0.045, tc[1], ts * 0.96);
    }

    cfTrunkInst.instanceMatrix.needsUpdate = true;
    cfCrownInst.instanceMatrix.needsUpdate = true;
    cfCrownInst.instanceColor.needsUpdate = true;
    cfTrunkInst.frustumCulled = false;
    cfCrownInst.frustumCulled = false;
    treeAOInst.frustumCulled = false;
    treeAOInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(cfTrunkInst);
    stage1Group.add(cfCrownInst);
    stage1Group.add(treeAOInst);

    // 8房低木ブッシュ＋外縁切り抜き葉房カード（26株、mat_tree_canopy & mat_tree_leaf_card）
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
    const bushCount = bushCoords.length;
    const bushInst = new THREE.InstancedMesh(treeGeoms.bushGeom, mats.mat_tree_canopy, bushCount);
    const bushCardInst = new THREE.InstancedMesh(treeGeoms.bushCardGeom, mats.mat_tree_leaf_card, bushCount);
    const bushAOInst = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.5, 2.5), mats.mat_contact_ao, bushCount);

    bushInst.castShadow = true;
    bushInst.receiveShadow = true;
    bushCardInst.castShadow = true;
    bushCardInst.receiveShadow = true;
    bushCardInst.customDepthMaterial = mats._leafCardDepthMaterial;
    bushInst.frustumCulled = false;
    bushCardInst.frustumCulled = false;
    bushAOInst.frustumCulled = false;

    for (let i = 0; i < bushCount; i++) {
      const bc = bushCoords[i];
      const by = getTerrainHeight(bc[0], bc[1]);
      const bs = bc[2];

      dummy.position.set(bc[0], by - 0.05, bc[1]);
      dummy.rotation.set(0, i * 2.3, 0);
      dummy.scale.setScalar(bs);
      dummy.updateMatrix();
      bushInst.setMatrixAt(i, dummy.matrix);
      bushCardInst.setMatrixAt(i, dummy.matrix);

      instColor.copy(blColors[(i + 1) % blColors.length]).multiplyScalar(0.88 + hash1(i * 23.3) * 0.22);
      bushInst.setColorAt(i, instColor);
      bushCardInst.setColorAt(i, instColor);

      setDirectionalAOMatrix(bushAOInst, i, bc[0], by + 0.032, bc[1], bs * 1.05);
    }
    bushInst.instanceMatrix.needsUpdate = true;
    bushInst.instanceColor.needsUpdate = true;
    bushCardInst.instanceMatrix.needsUpdate = true;
    bushCardInst.instanceColor.needsUpdate = true;
    bushAOInst.instanceMatrix.needsUpdate = true;
    stage1Group.add(bushInst);
    stage1Group.add(bushCardInst);
    stage1Group.add(bushAOInst);

    // (6) 舞うたんぽぽ綿毛（72個）＆ 6羽の小鳥（翼に専用羽毛 mat_bird_feather を適用）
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
    fluffInst.frustumCulled = false;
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

      const lw = new THREE.Mesh(wingGeom, mats.mat_bird_feather);
      lw.scale.set(1.32, 0.16, 0.68);
      lw.position.set(-0.24, 0.05, 0.0);
      lw.castShadow = true;
      bg.add(lw);

      const rw = new THREE.Mesh(wingGeom, mats.mat_bird_feather);
      rw.scale.set(1.32, 0.16, 0.68);
      rw.position.set(0.24, 0.05, 0.0);
      rw.castShadow = true;
      bg.add(rw);

      const tailFeather = new THREE.Mesh(wingGeom, mats.mat_bird_feather);
      tailFeather.scale.set(0.45, 0.14, 0.85);
      tailFeather.position.set(0.0, 0.04, -0.34);
      bg.add(tailFeather);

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
    // 第2段階：5種の複合積雲クラスター ＆ 3奥行き層×非対称入道雲マッシフ ＆ 18クラスター突破雲海シェルフ ＆ 浮遊岩礁7基
    // =========================================================================
    const cloudGroup = new THREE.Group();
    scene.add(cloudGroup);

    const cumulusGeoms = createCumulusCloudGeometries(); // 5バリエーション複合積雲

    // 突破対象の8層雲レイヤー：均一10個リングを全廃し、大小差（0.65m..2.65m）と上下段差（-0.8..+1.9m）を持つ18個の非対称雲海シェルフへ刷新
    const cloudLayerVisuals = stateEngine.cloudLayers.map(function (cl, idx) {
      const ringGroup = new THREE.Group();
      ringGroup.position.set(cl.centerX, cl.altitude, 0);
      const puffs = [];
      const puffCount = 18;

      for (let p = 0; p < puffCount; p++) {
        const sA = hash1(idx * 31.7 + p * 7.3);
        const sB = hash1(idx * 43.1 + p * 11.9);
        const sC = hash1(idx * 59.3 + p * 17.1);

        // 等角度配置を崩す角度ジッターと内外2重シェルフ構造
        const a = (p / puffCount) * Math.PI * 2.0 + (sA - 0.5) * 0.26;
        const radJitter = 0.82 + sB * 0.56;
        const rx = Math.cos(a) * 4.35 * radJitter;
        const rz = Math.sin(a) * 2.65 * radJitter;
        const dy = lerp(-0.80, 1.90, Math.pow(sC, 1.35));

        // 巨大タレット塊から小型ちぎれ飛雲まで織り交ぜる（スケール幅 0.52 .. 2.05 => 実寸半径 0.65m .. 2.65m）
        let archPick;
        if (sC > 0.78) archPick = 2;      // 雄大積雲タレット
        else if (sC < 0.24) archPick = 4; // 外縁ちぎれウィスプ
        else archPick = (idx + p) % 2;    // 層積雲／中積雲

        const pm = new THREE.Mesh(cumulusGeoms[archPick], mats.mat_cloud_puff);
        pm.position.set(rx, dy, rz);
        pm.rotation.y = a * 0.8 + sA * Math.PI * 2.0;

        const baseS = lerp(0.50, 1.72, Math.pow(sB, 0.85));
        const sy = baseS * (archPick === 2 ? 1.12 : (0.76 + sC * 0.36));
        pm.scale.set(baseS, sy, baseS * (0.88 + sA * 0.24));
        pm.castShadow = archPick !== 4;
        pm.receiveShadow = true;
        ringGroup.add(pm);

        puffs.push({ mesh: pm, dirX: Math.cos(a), dirZ: Math.sin(a), origX: rx, origZ: rz });
      }
      cloudGroup.add(ringGroup);

      // 突破後に足元へ積層される非対称ふかふか積雲クッション段
      const cushionGroup = new THREE.Group();
      cushionGroup.position.set(0, cl.stackedY, 0);
      cushionGroup.visible = false;
      for (let c = 0; c < 14; c++) {
        const ca = (c / 14) * Math.PI * 2.0 + (hash1(c * 9.3 + idx) - 0.5) * 0.22;
        const rad = c < 5 ? (1.45 + (c % 2) * 0.55) : (4.35 + hash1(c * 13.1) * 1.15);
        const arch = c < 5 ? 0 : (c % 4 === 0 ? 1 : 0);
        const cm = new THREE.Mesh(cumulusGeoms[arch], mats.mat_cloud_puff);
        cm.position.set(Math.cos(ca) * rad * 1.26, (c % 3) * 0.22 - 0.36, Math.sin(ca) * rad * 0.78);
        cm.rotation.y = ca * 1.35;
        const cs = 1.05 + hash1(c * 19.7 + idx) * 0.75;
        cm.scale.set(cs * 1.24, cs * 0.82, cs * 1.08);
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

    // -------------------------------------------------------------------------
    // 背景雲の全面刷新：等間隔横一列 (lerp(-54,54)) を全廃し、3奥行きレイヤー×非対称群落＋青空の窓を構築
    // -------------------------------------------------------------------------
    const bgBuckets = [[], [], [], [], []]; // 5種の複合雲アーキタイプ別バケット

    // (1) 遠景山岳背後の巨大積乱雲マッシフ 5基（z = -132..-184m、不等間隔、雲底 y=14m から雲頂 y=44..68m まで縦にそびえ立つ）
    const horizonMassifs = [
      { arch: 3, x: -96.0, y: 22.0, z: -152.0, sx: 11.5, sy: 14.5, sz: 10.5, rotY: 0.35 },
      { arch: 2, x: -41.0, y: 23.5, z: -168.0, sx: 13.0, sy: 16.8, sz: 11.8, rotY: -0.52 },
      { arch: 3, x: 19.5,  y: 21.0, z: -146.0, sx: 10.2, sy: 13.2, sz: 9.6,  rotY: 0.78 },
      { arch: 3, x: 69.0,  y: 24.5, z: -178.0, sx: 14.4, sy: 18.2, sz: 12.8, rotY: -0.28 },
      { arch: 2, x: 114.0, y: 20.5, z: -138.0, sx: 9.8,  sy: 12.6, sz: 9.2,  rotY: 1.15 }
    ];
    horizonMassifs.forEach(function (m) { bgBuckets[m.arch].push(m); });

    // (2) 中遠景の中層雲バンク 9基（z = -62..-110m、スケール幅 1.6..8.8 => 大小比 5.5倍、高低差 y=12..34m と青空の抜け窓）
    const midCloudBanks = [
      // 左群落
      { arch: 1, x: -58.0, y: 18.5, z: -84.0,  sx: 6.4, sy: 6.2, sz: 5.4, rotY: 0.6 },
      { arch: 0, x: -44.5, y: 14.2, z: -70.0,  sx: 3.4, sy: 2.8, sz: 3.0, rotY: 1.9 },
      { arch: 2, x: -74.0, y: 26.0, z: -104.0, sx: 7.8, sy: 8.6, sz: 6.8, rotY: -0.4 },
      // 中央やや左〜右の非対称窓脇バンク（中央〜右上に広い青空の抜けを残す）
      { arch: 1, x: -16.5, y: 21.5, z: -92.0,  sx: 4.8, sy: 4.6, sz: 4.2, rotY: 2.4 },
      { arch: 0, x: -7.5,  y: 13.5, z: -66.0,  sx: 1.6, sy: 1.4, sz: 1.5, rotY: 0.9 },
      // 右群落
      { arch: 2, x: 36.5,  y: 24.5, z: -96.0,  sx: 7.2, sy: 8.2, sz: 6.4, rotY: -1.1 },
      { arch: 1, x: 49.0,  y: 16.5, z: -76.0,  sx: 4.2, sy: 3.9, sz: 3.6, rotY: 0.3 },
      { arch: 0, x: 26.0,  y: 12.8, z: -64.0,  sx: 2.1, sy: 1.7, sz: 1.9, rotY: 2.8 },
      { arch: 1, x: 78.0,  y: 31.5, z: -108.0, sx: 8.8, sy: 7.6, sz: 7.2, rotY: 1.5 }
    ];
    midCloudBanks.forEach(function (m) { bgBuckets[m.arch].push(m); });

    // (3) ちぎれ飛雲・薄靄ウィスプ 18個（主雲の周囲に添えて硬い輪郭を崩す小型脇雲 スケール 0.7..1.6）
    const wispAnchors = horizonMassifs.concat(midCloudBanks);
    for (let w = 0; w < 18; w++) {
      const parent = wispAnchors[w % wispAnchors.length];
      const side = (w % 2 === 0 ? 1 : -1);
      const ws = 0.72 + hash1(w * 13.7) * 0.92;
      bgBuckets[4].push({
        x: parent.x + side * (parent.sx * 1.45 + 2.5 + hash1(w * 7.1) * 5.0),
        y: parent.y + (hash1(w * 19.3) - 0.55) * parent.sy * 0.9,
        z: parent.z + 4.0 + hash1(w * 23.9) * 8.0,
        sx: ws * (1.2 + hash1(w * 5.3) * 0.6),
        sy: ws * (0.75 + hash1(w * 11.1) * 0.35),
        sz: ws,
        rotY: w * 1.37
      });
    }

    // (4) 第2〜第3段階へ連続する多層視差雲海キャニオン 84基（近・中・遠の3奥行き層で雲の峡谷を形成）
    for (let i = 0; i < 84; i++) {
      const s1 = hash1(i * 17.3 + 201);
      const s2 = hash1(i * 29.1 + 307);
      const s3 = hash1(i * 41.9 + 419);
      const side = (i % 2 === 0 ? 1 : -1);

      const depthTier = i % 3; // 0:近脇峡谷, 1:中層雲海, 2:遠方大雲峰
      const cz = depthTier === 0
        ? (-12.0 - s1 * 16.0)
        : depthTier === 1
          ? (-30.0 - s1 * 28.0)
          : (-62.0 - s1 * 48.0);
      const minClearX = depthTier === 0 ? 16.5 : (depthTier === 1 ? 20.0 : 12.0);
      const cx = side * (minClearX + Math.pow(s2, 0.85) * (depthTier === 2 ? 75.0 : 38.0));
      const cy = 26.0 + (i / 84) * 82.0 + (s3 - 0.5) * 6.0;

      const arch = s3 > 0.78 ? 2 : (s3 > 0.62 ? 3 : (s3 < 0.22 ? 4 : (i % 2)));
      const cs = depthTier === 2
        ? lerp(3.2, 8.6, s2)
        : depthTier === 1
          ? lerp(1.6, 4.8, s2)
          : lerp(0.85, 2.8, s2);

      bgBuckets[arch].push({
        x: cx,
        y: cy,
        z: cz,
        sx: cs * (0.95 + s1 * 0.35),
        sy: cs * (arch >= 2 ? 1.15 : (0.80 + s3 * 0.35)),
        sz: cs * (0.90 + s2 * 0.25),
        rotY: s1 * Math.PI * 2.0
      });
    }

    for (let arch = 0; arch < 5; arch++) {
      const list = bgBuckets[arch];
      if (list.length === 0) continue;
      const inst = new THREE.InstancedMesh(cumulusGeoms[arch], mats.mat_cloud_puff, list.length);
      inst.castShadow = false;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, c.rotY, 0);
        dummy.scale.set(c.sx, c.sy, c.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      cloudGroup.add(inst);
    }

    // 第2〜第3段階の上昇空間に浮かぶ節理岩礁7基（地上→雲の峡谷→浮遊岩礁群→星空頂上展望台への空間ストーリー）
    worldRefs.floatingCrags = buildFloatingSkyCrags(scene, mats, cumulusGeoms, treeGeoms.bushGeom, treeGeoms.bushCardGeom);

    // =========================================================================
    // 空中燃料カプセル群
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
    // 第3段階：星の近く ＆ 頂上展望浮島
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
    starInst.frustumCulled = false;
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

    const terraceTopGeom = createPlanarTopCylinderGeometry(4.72, 4.92, 0.36, 48, 0.16);
    terraceTopGeom.translate(0, 0.27, 0);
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

    const cragGeom = new THREE.CylinderGeometry(4.76, 0.18, 3.15, 22, 7, false);
    cragGeom.translate(0, -1.48, 0);
    const cragPos = cragGeom.attributes.position;
    for (let i = 0; i < cragPos.count; i++) {
      const vx = cragPos.getX(i), vy = cragPos.getY(i), vz = cragPos.getZ(i);
      const t = clamp((0.10 - vy) / 3.15, 0.0, 1.0);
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
    const cragNonIdx = cragGeom.toNonIndexed();
    cragNonIdx.computeVertexNormals();
    const cragMesh = new THREE.Mesh(cragNonIdx, mats.mat_natural_rock);
    cragMesh.castShadow = true;
    cragMesh.receiveShadow = true;
    summitIsland.add(cragMesh);

    for (let sr = 0; sr < 3; sr++) {
      const sa = sr * 2.1 + 0.5;
      const satRock = new THREE.Mesh(rockGeoms[1], mats.mat_natural_rock);
      satRock.position.set(Math.cos(sa) * 5.85, -0.95 - sr * 0.35, Math.sin(sa) * 5.85);
      satRock.rotation.set(sr, sa, sr * 0.7);
      satRock.scale.set(1.15, 1.45, 1.05);
      summitIsland.add(satRock);
    }

    for (let c = 0; c < 12; c++) {
      const a = (c / 12) * Math.PI * 2 + (c % 2) * 0.12;
      const cp = new THREE.Mesh(cumulusGeoms[c % 3 === 0 ? 1 : (c % 3 === 1 ? 0 : 4)], mats.mat_cloud_puff);
      cp.position.set(Math.cos(a) * (4.35 + (c % 2) * 0.55), -0.58 + (c % 3) * 0.14, Math.sin(a) * (4.35 + (c % 2) * 0.55));
      cp.rotation.y = a * 1.4;
      const cs = 0.85 + (c % 3) * 0.32;
      cp.scale.set(cs * 1.15, cs * 0.78, cs * 1.05);
      summitIsland.add(cp);
    }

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

      const postAO = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), mats.mat_contact_ao);
      postAO.rotation.x = -Math.PI * 0.5;
      postAO.position.set(px - 0.10, 0.462, pz - 0.04);
      summitIsland.add(postAO);
    }
    worldRefs.summitBanners = summitBanners;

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

    const pedestalAO = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 3.1), mats.mat_contact_ao);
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
    // カメラ左脇に追従する非文字3Dミニ複合積雲トーテム
    // =========================================================================
    const miniCumulusGeom = buildCompositeCloudCluster([
      { x: -0.10, y: -0.02, z: 0.0,  r: 0.14, sx: 1.32, sy: 0.68, sz: 0.95 },
      { x: 0.11,  y: -0.03, z: 0.0,  r: 0.13, sx: 1.28, sy: 0.65, sz: 0.92 },
      { x: -0.03, y: 0.08,  z: 0.01, r: 0.15, sx: 1.05, sy: 0.92, sz: 0.96 },
      { x: 0.09,  y: 0.05,  z: -0.01,r: 0.10, sx: 1.08, sy: 0.84, sz: 0.90 },
      { x: -0.21, y: -0.04, z: 0.0,  r: 0.07, sx: 1.25, sy: 0.60, sz: 0.85 }
    ], -0.08, 211.3);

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
【全マテリアルと使用マップ（map / bumpMap / roughnessMap / alphaMap）の対応表（v3 全36種）】
| No. | マテリアル名 (material.name) | 素材の対象物 | シェーダー/型 | 使用マップ・解像度 |
| --- | ---------------------------- | ------------ | ------------- | ------------------ |
| 01 | mat_ground_grass        | 直径340m円形草原地形・赤土小道・池岸ウェットゾーン（29°回転非周期マクロ変調） | MeshStandardMaterial + onBeforeCompile | map (1024x1024 sRGB), bumpMap (1024x1024 Linear), roughnessMap (1024x1024 Linear) |
| 02 | mat_launchpad_flagstone | 発進台42個の面取り不定形3D敷石ブロック・16個の外周立体縁石（4岩種色差） | MeshStandardMaterial | map (1024x1024 sRGB), bumpMap (1024x1024 Linear), roughnessMap (1024x1024 Linear) |
| 03 | mat_stone_masonry       | 発進台階段・風車石土台・吹き流し基礎石・浮遊岩礁石灯・頂上テラス＆2段星見台座 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 04 | mat_basalt_inlay        | 発進台中央コンパス彫り込み濃紺黒玄武岩基盤ディスク (#1e222a)・暗色モルタル床盤 | MeshStandardMaterial | bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 05 | mat_ivory_limestone     | 発進台8芒星コンパスの副方位4本ダイヤ断面稜線・外周幾何学目盛り・中央象牙ハブ盤 | MeshStandardMaterial | map (1024x1024 sRGB), bumpMap (1024x1024 Linear), roughnessMap (1024x1024 Linear) |
| 06 | mat_natural_rock        | 3形状自然岩72個（池岸ウェット濡れ艶分離対応）・前景境界石・浮遊岩礁7基・頂上浮島岩盤 | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 07 | mat_wood_bark           | 根張り切り株・3アーキタイプ広葉樹/6段針葉樹の幹・係留丸太杭・前景木杭・風車木塔・展望台柱 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 08 | mat_wood_frame          | 発進台木枠・補給木箱・吹き流し柱・背負い板・風車縦梁＆軒屋根＆羽根背面格子桟5本・曲木アーチ | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 09 | mat_wood_endgrain       | 切り株4基・係留ボラード丸太・前景木杭天面の同心円22重年輪＆乾燥割れ目断面 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 10 | mat_fabric_strap        | 背負い茜色ハーネス・吹き流し布筒・頂上燕尾タペストリー旗・緊急ハンカチ傘 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 11 | mat_sail_canvas         | 風車ローター4枚の生成りアイボリー麻帆布 (#efe3c8、太陽透過SSS)・前景麻ロープ柵・ススキ穂 | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 12 | mat_hamster_nose        | 主役ハムスターの鼻・内耳専用の淡紅色しっとり皮膚質感 (#d87479、微細毛穴・粗さ0.34) | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 13 | mat_bird_feather        | 6羽の小鳥の翼・尾羽専用の柔らかな積層羽毛マテリアル | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 14 | mat_metal_steel         | 左右2本のジェット圧力筒・熱焼けテンパーカラー付き放物線ベルノズル | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 15 | mat_metal_brass         | 燃料タンク蓋・配管・発進台主方位ダイヤ稜線＆3重真鍮輪・係留金具・木箱タガ・一番星クラウン | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 16 | mat_nozzle_soot         | ジェット噴射口内壁の煤色暗部コーン・風車アーチ扉凹み・上階小窓凹み・軒裏ソフィット | MeshStandardMaterial | bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 17 | mat_water_pond          | 掘り下げ池の水面（深さ透過 aWaterDepth ＋ フレネル鏡面反射シェーダー拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 18 | mat_hamster_fur_gold    | 主役ハムスターの金茶毛並み（ベルト下頂点AO aFurOcc ＋ 太陽方向マスク付きフレネルリム） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 19 | mat_hamster_fur_cream   | クリーム腹毛・頬袋・手足・尻尾・ヒゲ8本・毛房タフト・小鳥胴（太陽マスク付きフレネルリム） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 20 | mat_hamster_feature     | 主役ハムスターのIBL反射する濡れ艶の瞳・口元ライン | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 21 | mat_tank_glass          | 背中中央の伸縮燃料タンク外装クリアコートガラス | MeshPhysicalMaterial | map (512x512 sRGB), roughnessMap (512x512 Linear) |
| 22 | mat_fuel_liquid         | 燃料タンク内部の黄金燃料液＆メニスカスリング・燃料カプセル核・野花の花芯ドーム | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear), emissiveMap (512x512 sRGB) |
| 23 | mat_seed_shell          | 空中燃料カプセルおよび地上補給木箱内の縞模様ひまわり種シェル | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 24 | mat_tree_canopy         | 広葉樹3種18本・6段針葉樹20本・低木26株・浮遊岩礁樹木の460枚小葉樹冠（完全マット・内部AO ×0.28） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 25 | mat_tree_leaf_card      | 広葉樹＆低木の外縁シルエット68枚切り抜き葉房カード（alphaTest:0.42 & customDepthMaterial木漏れ日影） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear), alphaMap (512x512 Linear) |
| 26 | mat_foliage_leaf        | 5枚束草タフト320束・水辺ガマ18株・野花茎葉126株・前景大シダ葉束（逆光透過光拡張） | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 27 | mat_flower_petal        | 3色立体野花126株の6枚独立花冠・舞うたんぽぽ綿毛72個 | MeshStandardMaterial + onBeforeCompile | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 28 | mat_cloud_puff          | 5種複合積雲（入道雲マッシフ5基・中層雲9基・飛雲18個・雲海峡谷84基・突破雲海8層・ミニ雲トーテム） | MeshStandardMaterial + onBeforeCompile (fog:false) | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 29 | mat_star_crystal        | 第3段階の立体星群160個・流れ星・王冠宝石・目回し星・燃料ハロー・浮遊岩礁石灯コア | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear), emissiveMap (512x512 sRGB) |
| 30 | mat_moon_surface        | 第3段階の面取り立体三日月 | MeshStandardMaterial | map (512x512 sRGB), bumpMap (512x512 Linear), roughnessMap (512x512 Linear), emissiveMap (512x512 sRGB) |
| 31 | mat_nozzle_core         | 左右ジェット噴射口奥の発光燃焼コア | MeshStandardMaterial | map (512x512 sRGB), emissiveMap (512x512 sRGB) |
| 32 | mat_distant_mountain    | 360度3重遠景浸食山脈リング（4オクターブリッジドFBM稜線・U字谷・支尾根頂点陰影） | MeshStandardMaterial | bumpMap (512x512 Linear), roughnessMap (512x512 Linear) |
| 33 | mat_contact_ao          | ハムスター動的接地影および樹木・低木・岩・切り株・木箱・階段・木杭の太陽逆方向オフセット乗算接触影AO | MeshBasicMaterial (Multiply CustomBlending) | map (512x512 sRGB 中心引き締め rgb(18,20,18) 放射AO) |
| 34 | mat_ring_ao             | 発進台木枠外周直下 (r=3.1..3.7m) および風車石土台外周直下 (r=2.5..2.9m) の濃い輪状クレバス乗算AO | MeshBasicMaterial (Multiply CustomBlending) | map (512x512 sRGB r=0.68..0.80 最暗部 rgb(16,18,16) リングAO) |
| 35 | mat_sky_dome            | 地平線基準の非線形大気グラデーション＋上層巻雲＋31.4°太陽ミー散乱＋天の川星雲ドーム | ShaderMaterial | プロシージャル大気・回転巻雲FBM・天の川微細星屑シェーダー |
| 36 | mat_soft_particle_splat | ソフトパーティクル・スプラット法による炎と立体陰影煙 (560粒, js/softParticleSplat.js) | ShaderMaterial | uSplatMap (512x512 Linearカーネル), uDepthMap (シーン深度バッファ) |
================================================================================
*/
