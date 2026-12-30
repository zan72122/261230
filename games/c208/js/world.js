/**
 * にんじゃ エアホッケー — Three.js (r128〜r178+版横断対応) 3D空間・メッシュ・照明・動的透視カメラ構築 v3 (js/world.js)
 *
 * 【v3 3Dビジュアル全面刷新（5側面：表面・形・光・色・空間）】
 * 1. インスタンシングメッシュ 全廃（0箇所）：
 *    - 静的反復要素（竹幹3種104本・笹葉枝房285房・筍16本・紅葉葉房・千鳥飛石・延段切石・三尊石組・
 *      木枠青銅鋲56個・環境接地AOパッド・3層遠景連山・変わり身若葉）はすべて `mergeTransformedGeometries` で
 *      個体頂点色・法線変換を焼き込んだ単一 `THREE.BufferGeometry` ＋ 標準 `THREE.Mesh` として描画。
 *    - `vertexColors: true` マテリアルと通常マテリアルを厳密に分離し、版差し替え環境の `isInterleavedBufferAttribute` を根絶。
 * 2. 新旧 Three.js 版横断の色空間・物理照明正規化：
 *    - `SRGBColorSpace` / `sRGBEncoding` 両対応、`LIGHT_PI` および `POINT_LIGHT_DECAY / SCALE` により r128〜r178+ で同一輝度を維持。
 * 3. 主役3要素の大型化と脱プリミティブ高密度造形＋素材別光学シェーダ：
 *    - カメラ基準 `(0, 7.35, 15.10)` → 注視 `(0, 1.18, 0.25)`、`fov = 50°`（最引き `z = 7.15` でも下端切れゼロ）。
 *    - 自陣ストライカー：外径半径 `1.30m`（直径 `2.60m`）、八花形鎬入り鍛造青銅リム、本朱漆鏡面段彫りリング（クリアコートシェーダ）、
 *      浅葱刺し子布パッド、黄金蓮華座＋多面体チャクラ宝玉、組紐グリップを握る両手・青銅手甲・袖カフス。
 *    - 相手コミカル青忍者：全高 `2.96m`（背負い刀先端 `3.08m`）・横幅 `1.94m` の2.2頭身、眉庇・頬張り・顎皺を頂点造形した立体頭巾、
 *      鮮やかな刺し子群青藍装束（フレネルシズル付き）、純白キャッチライト入り大瞳、状態連動太眉、大型黄金手裏剣前立て、
 *      2段ドレープ結びマフラー＋非対称布垂れ、二段肩袖、朱漆鞘・金鍔の背負い忍者刀、大鉄扇手甲盾2枚、二股地下足袋。
 * 4. 順光3/4斜光キーライト＆常時種火灯籠＆乗算接地影（Contact AO）：
 *    - 主光源 `sunLight(-13.5, 14.2, +10.5)` で正面逆光黒潰れを解消し `2048px` ソフトシャドウを投射。
 *    - 敵陣専用ステージ光＋朱塗り篝火台灯籠2基＋開始時から種火が灯る外周8基灯籠（雪見六角石灯籠4基＋欅木枠青銅行灯4基）。
 *    - 乗算ブレンド（`DstColorFactor` + `OneMinusSrcAlphaFactor`, `premultipliedAlpha: true`）の Contact AO で木目や砂粒を活かして密着接地。
 * 5. 浮遊物ゼロ・非格子白川砂庭園・左右非対称5層空間：
 *    - `Math.max(0, 1 - hipMix)` による屋根 `NaN` 根絶＋厚み・丸瓦軒先・野地板・垂木を持つ立体本瓦屋根（`mat_37_kawaraTile`）＋負スケール全廃。
 *    - 左上浮遊靄平板を撤去し、遠景谷間（`z = -30..-40m`）のみに低い夕靄を配置。隅櫓石垣は `y = -1.35m` まで根入れ＋足元常夜灯。
 *    - コート脇まで明るい白川砂（`6.4m` 実寸UV＋頂点カラー有機ムラ）を引き寄せ、杉苔の立体苔島6箇所・三尊石組・御影石延段・千鳥飛石を配置。
 *    - 奥の石積み遣水水堀＋反り太鼓橋、大鳥居、中央組子障子と丸提灯が灯る入母屋本堂、左翼隅櫓、右翼潜り木戸門＆竹筧手水鉢、
 *      イロハモミジ（紅葉樹）3本、3層連山、三日月と夕雲の宵空ドームによる5層空間。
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
   * 複数のローカル BufferGeometry を単一ジオメトリへ結合する軽量ヘルパー
   */
  function mergeSimpleGeometries(geos) {
    const items = [];
    const identity = new THREE.Matrix4();
    for (let i = 0; i < geos.length; i++) {
      items.push({ geometry: geos[i], matrix: identity });
    }
    return mergeTransformedGeometries(items, false);
  }

  /**
   * インスタンシングメッシュ 全廃のための統合ヘルパー
   * 各要素 `{ geometry, matrix, color, colorFn }` の座標変換・法線変換・頂点カラー（`color` 属性）を
   * 単一の `THREE.BufferGeometry` に焼き込み、標準 `THREE.Mesh` として安全・高速に描画可能にする。
   */
  function mergeTransformedGeometries(items, withVertexColors) {
    let totalVerts = 0;
    let totalIndices = 0;
    const prepped = [];

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const g = it.geometry;
      if (!g.attributes.normal) {
        g.computeVertexNormals();
      }
      const vCount = g.attributes.position.count;
      const iCount = g.index ? g.index.count : vCount;
      prepped.push({
        geometry: g,
        matrix: it.matrix,
        color: it.color || null,
        colorFn: it.colorFn || null,
        vCount: vCount,
        iCount: iCount
      });
      totalVerts += vCount;
      totalIndices += iCount;
    }

    const posOut = new Float32Array(totalVerts * 3);
    const normOut = new Float32Array(totalVerts * 3);
    const uvOut = new Float32Array(totalVerts * 2);
    const colOut = withVertexColors ? new Float32Array(totalVerts * 3) : null;
    const idxOut =
      totalVerts > 65535 ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);

    const normalMat = new THREE.Matrix3();
    const tmpRGB = { r: 1, g: 1, b: 1 };
    let vOffset = 0;
    let iOffset = 0;

    for (let i = 0; i < prepped.length; i++) {
      const item = prepped[i];
      const g = item.geometry;
      const pAttr = g.attributes.position;
      const nAttr = g.attributes.normal;
      const uAttr = g.attributes.uv;
      const mat = item.matrix;
      const me = mat.elements;
      normalMat.getNormalMatrix(mat);
      const ne = normalMat.elements;

      const baseR = item.color ? item.color.r : 1.0;
      const baseG = item.color ? item.color.g : 1.0;
      const baseB = item.color ? item.color.b : 1.0;
      const cFn = item.colorFn;

      for (let v = 0; v < item.vCount; v++) {
        const lx = pAttr.getX(v);
        const ly = pAttr.getY(v);
        const lz = pAttr.getZ(v);

        const wx = me[0] * lx + me[4] * ly + me[8] * lz + me[12];
        const wy = me[1] * lx + me[5] * ly + me[9] * lz + me[13];
        const wz = me[2] * lx + me[6] * ly + me[10] * lz + me[14];

        const dst3 = (vOffset + v) * 3;
        posOut[dst3] = wx;
        posOut[dst3 + 1] = wy;
        posOut[dst3 + 2] = wz;

        const nx0 = nAttr.getX(v);
        const ny0 = nAttr.getY(v);
        const nz0 = nAttr.getZ(v);
        let tnx = ne[0] * nx0 + ne[3] * ny0 + ne[6] * nz0;
        let tny = ne[1] * nx0 + ne[4] * ny0 + ne[7] * nz0;
        let tnz = ne[2] * nx0 + ne[5] * ny0 + ne[8] * nz0;
        const nLen = Math.sqrt(tnx * tnx + tny * tny + tnz * tnz);
        if (nLen > 1e-6) {
          const invLen = 1.0 / nLen;
          tnx *= invLen;
          tny *= invLen;
          tnz *= invLen;
        } else {
          tnx = 0;
          tny = 1;
          tnz = 0;
        }
        normOut[dst3] = tnx;
        normOut[dst3 + 1] = tny;
        normOut[dst3 + 2] = tnz;

        const dst2 = (vOffset + v) * 2;
        if (uAttr) {
          uvOut[dst2] = uAttr.getX(v);
          uvOut[dst2 + 1] = uAttr.getY(v);
        } else {
          uvOut[dst2] = 0;
          uvOut[dst2 + 1] = 0;
        }

        if (colOut) {
          if (cFn) {
            cFn(lx, ly, lz, wx, wy, wz, tmpRGB);
            colOut[dst3] = tmpRGB.r;
            colOut[dst3 + 1] = tmpRGB.g;
            colOut[dst3 + 2] = tmpRGB.b;
          } else {
            colOut[dst3] = baseR;
            colOut[dst3 + 1] = baseG;
            colOut[dst3 + 2] = baseB;
          }
        }
      }

      if (g.index) {
        const srcIdx = g.index.array;
        for (let k = 0; k < item.iCount; k++) {
          idxOut[iOffset + k] = srcIdx[k] + vOffset;
        }
      } else {
        for (let k = 0; k < item.iCount; k++) {
          idxOut[iOffset + k] = vOffset + k;
        }
      }

      vOffset += item.vCount;
      iOffset += item.iCount;
    }

    const out = new THREE.BufferGeometry();
    out.setIndex(new THREE.BufferAttribute(idxOut, 1));
    out.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
    if (colOut) {
      out.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
    }
    out.computeBoundingSphere();
    return out;
  }

  function applyColorSpace(tex, isColor) {
    if (window.NinjaTextures && window.NinjaTextures.applyTextureColorSpace) {
      window.NinjaTextures.applyTextureColorSpace(tex, isColor);
    } else if (isColor) {
      if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
      else if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    }
  }

  /**
   * 角丸長方形・星形・手裏剣形・八稜鏡形の THREE.Shape ヘルパー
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
   * PMREM IBL用 Equirectangular 環境マップテクスチャ生成（512×256 LDR sRGB、輝度 1.25倍強化）
   * 前方斜め上キーライト (-13.5, 14.2, +10.5) と四方灯籠バウンスに整合させ、漆・真鍮・水面・本瓦の艶を際立たせる。
   */
  function createIBLCanvasTexture() {
    const w = 512;
    const h = 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#1c2c62');
    grad.addColorStop(0.28, '#2b3e7c');
    grad.addColorStop(0.43, '#a84d5e');
    grad.addColorStop(0.485, '#eb7e42');
    grad.addColorStop(0.505, '#ffb85c');
    grad.addColorStop(0.545, '#4e311d');
    grad.addColorStop(0.72, '#2a1b10');
    grad.addColorStop(1.0, '#150d08');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 左前方キーライト方位の琥珀ハイライトローブ
    const sunGlow = ctx.createRadialGradient(w * 0.24, h * 0.36, 4, w * 0.24, h * 0.38, w * 0.28);
    sunGlow.addColorStop(0.0, 'rgba(255, 224, 158, 0.94)');
    sunGlow.addColorStop(0.45, 'rgba(255, 168, 86, 0.52)');
    sunGlow.addColorStop(1.0, 'rgba(220, 118, 58, 0.0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(0, 0, w, h);

    // 右奥月光リム方位の涼やかな青銀ローブ
    const moonGlow = ctx.createRadialGradient(w * 0.74, h * 0.38, 4, w * 0.74, h * 0.40, w * 0.22);
    moonGlow.addColorStop(0.0, 'rgba(148, 194, 255, 0.62)');
    moonGlow.addColorStop(1.0, 'rgba(92, 136, 232, 0.0)');
    ctx.fillStyle = moonGlow;
    ctx.fillRect(0, 0, w, h);

    // 四方の暖色灯籠・篝火バウンスローブ
    const lanternAzimuths = [0.12, 0.36, 0.62, 0.86];
    for (let i = 0; i < lanternAzimuths.length; i++) {
      const lx = w * lanternAzimuths[i];
      const ly = h * 0.505;
      const lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, w * 0.11);
      lg.addColorStop(0.0, 'rgba(255, 174, 72, 0.66)');
      lg.addColorStop(1.0, 'rgba(255, 152, 54, 0.0)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, w, h);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    applyColorSpace(tex, true);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 宵空グラデーション・夕雲・一番星・三日月天球ドームテクスチャ（2048×1024）
   */
  function createSkyDomeTexture() {
    const w = 2048;
    const h = 1024;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.00, '#070c20');
    grad.addColorStop(0.24, '#14204c');
    grad.addColorStop(0.37, '#242b60');
    grad.addColorStop(0.435, '#823850');
    grad.addColorStop(0.482, '#d86c36');
    grad.addColorStop(0.504, '#f0964a');
    grad.addColorStop(0.56, '#201e38');
    grad.addColorStop(1.00, '#0e1020');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 左奥〜正面地平の茜琥珀グロー
    const westSun = ctx.createRadialGradient(w * 0.70, h * 0.485, 12, w * 0.70, h * 0.485, w * 0.25);
    westSun.addColorStop(0.0, 'rgba(255, 190, 106, 0.56)');
    westSun.addColorStop(0.52, 'rgba(234, 116, 66, 0.26)');
    westSun.addColorStop(1.0, 'rgba(130, 56, 80, 0.0)');
    ctx.fillStyle = westSun;
    ctx.fillRect(0, 0, w, h);

    // 上空の一番星・宵星群
    for (let s = 0; s < 68; s++) {
      const sx = hash1(s * 3.1 + 1.7) * w;
      const sy = (0.14 + hash1(s * 5.7 + 2.3) * 0.27) * h;
      const sr = 0.8 + hash1(s * 7.3) * 1.4;
      const sa = 0.22 + hash1(s * 11.1) * 0.48;
      ctx.fillStyle = 'rgba(240, 244, 255, ' + sa.toFixed(2) + ')';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 棚引く夕雲帯（地平線直上〜連山背後）
    const cloudBands = [
      { u: 0.73, v: 0.434, rw: 0.11, rh: 0.0085, col: 'rgba(234, 124, 90, 0.36)' },
      { u: 0.79, v: 0.454, rw: 0.14, rh: 0.010, col: 'rgba(248, 156, 92, 0.42)' },
      { u: 0.67, v: 0.448, rw: 0.12, rh: 0.009, col: 'rgba(202, 92, 96, 0.34)' },
      { u: 0.84, v: 0.426, rw: 0.09, rh: 0.0075, col: 'rgba(162, 82, 114, 0.30)' },
      { u: 0.62, v: 0.468, rw: 0.15, rh: 0.011, col: 'rgba(250, 164, 92, 0.38)' },
      { u: 0.75, v: 0.474, rw: 0.17, rh: 0.0095, col: 'rgba(255, 180, 102, 0.36)' }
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
      cg.addColorStop(0.58, cb.col.replace(/0\.\d+\)/, '0.18)'));
      cg.addColorStop(1.0, 'rgba(130, 56, 80, 0.0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 右奥上空のシャープな三日月（新カメラ (0,7.35,15.10)->(0,1.18,0.25) fov 50° で ndcY ≈ +0.91 に美しく収まる位置）
    const moonX = w * 0.716;
    const moonY = h * 0.462;
    const moonR = 18.5;

    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.38, moonX, moonY, moonR * 4.4);
    halo.addColorStop(0.0, 'rgba(255, 240, 194, 0.46)');
    halo.addColorStop(0.38, 'rgba(255, 204, 142, 0.18)');
    halo.addColorStop(1.0, 'rgba(180, 110, 120, 0.0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 4.4, 0, Math.PI * 2);
    ctx.fill();

    const mc = document.createElement('canvas');
    mc.width = 96;
    mc.height = 96;
    const mctx = mc.getContext('2d');
    mctx.fillStyle = '#fff7dc';
    mctx.beginPath();
    mctx.arc(48, 48, moonR, 0, Math.PI * 2);
    mctx.fill();
    mctx.globalCompositeOperation = 'destination-out';
    mctx.beginPath();
    mctx.arc(48 - moonR * 0.46, 48 - moonR * 0.24, moonR * 0.90, 0, Math.PI * 2);
    mctx.fill();
    ctx.drawImage(mc, moonX - 48, moonY - 48);

    const tex = new THREE.CanvasTexture(c);
    applyColorSpace(tex, true);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 表面の物理反射分化シェーダ付与ヘルパー（織布刺し子ベルベット・フレネルシズル／本朱漆クリアコート）
   */
  function attachFresnelSheenShader(material, sheenColorHex, sheenStrength, powerExp) {
    const uCol = new THREE.Color(sheenColorHex);
    material.onBeforeCompile = function (shader) {
      shader.uniforms.uSheenColor = { value: uCol };
      shader.uniforms.uSheenStrength = { value: sheenStrength };
      shader.uniforms.uSheenPow = { value: powerExp };
      shader.fragmentShader =
        'uniform vec3 uSheenColor;\nuniform float uSheenStrength;\nuniform float uSheenPow;\n' +
        shader.fragmentShader.replace(
          '#include <tonemapping_fragment>',
          [
            'float sheenNdotV = clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0);',
            'float sheenFactor = pow(1.0 - sheenNdotV, uSheenPow);',
            'gl_FragColor.rgb += uSheenColor * (sheenFactor * uSheenStrength);',
            '#include <tonemapping_fragment>'
          ].join('\n')
        );
    };
    material.customProgramCacheKey = function () {
      return 'fresnel_sheen_' + sheenColorHex.toString(16) + '_' + powerExp;
    };
    return material;
  }

  /**
   * 全39マテリアルを一元生成（末尾の3ファイル同期マテリアル対応表と1対1完全一致、未使用0・未記載0）
   */
  function createMaterialRegistry(tex) {
    const skyTex = createSkyDomeTexture();

    // チャクラ玉第2層：透ける風結晶アウターシェル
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

    // 織布3種（刺し子ベルベット・フレネルシズル注入）
    const clothOpponentIndigo = attachFresnelSheenShader(
      new THREE.MeshStandardMaterial({
        map: tex.clothIndigo.map,
        bumpMap: tex.clothIndigo.bumpMap,
        bumpScale: 0.032,
        roughnessMap: tex.clothIndigo.roughnessMap,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.36
      }),
      0x5a92ff,
      0.42,
      2.8
    );

    const clothPlayerTeal = attachFresnelSheenShader(
      new THREE.MeshStandardMaterial({
        map: tex.clothPlayerTeal.map,
        bumpMap: tex.clothPlayerTeal.bumpMap,
        bumpScale: 0.030,
        roughnessMap: tex.clothPlayerTeal.roughnessMap,
        roughness: 0.82,
        metalness: 0.0,
        envMapIntensity: 0.38
      }),
      0x4adce8,
      0.26,
      2.8
    );

    const clothCrimsonAccent = attachFresnelSheenShader(
      new THREE.MeshStandardMaterial({
        map: tex.clothCrimson.map,
        bumpMap: tex.clothCrimson.bumpMap,
        bumpScale: 0.030,
        roughnessMap: tex.clothCrimson.roughnessMap,
        roughness: 0.78,
        metalness: 0.02,
        envMapIntensity: 0.36
      }),
      0xff6a56,
      0.28,
      2.8
    );

    // 本朱漆（クリアコート鏡面フレネル反射 pow(1 - NdotV, 4.2) * 0.28 注入）
    const urushiVermilion = attachFresnelSheenShader(
      new THREE.MeshStandardMaterial({
        map: tex.urushiVermilion.map,
        bumpMap: tex.urushiVermilion.bumpMap,
        bumpScale: 0.014,
        roughnessMap: tex.urushiVermilion.roughnessMap,
        roughness: 0.16,
        metalness: 0.05,
        envMapIntensity: 1.35
      }),
      0xffe2c4,
      0.28,
      4.2
    );

    return {
      // 01. 道場檜縁甲板＋真鍮・漆象嵌（1024×1024: map, bumpMap, roughnessMap, metalnessMap）
      mat_01_hinokiFloor: new THREE.MeshStandardMaterial({
        map: tex.hinokiFloor.map,
        bumpMap: tex.hinokiFloor.bumpMap,
        bumpScale: 0.028,
        roughnessMap: tex.hinokiFloor.roughnessMap,
        metalnessMap: tex.hinokiFloor.metalnessMap,
        roughness: 0.92,
        metalness: 0.88,
        envMapIntensity: 0.88
      }),
      // 02. 白川砂・枯山水大砂紋庭園（1024×1024, 6.4m実寸UV＋有機頂点カラー: vertexColors: true）
      mat_02_karesansuiGravel: new THREE.MeshStandardMaterial({
        map: tex.karesansuiGravel.map,
        bumpMap: tex.karesansuiGravel.bumpMap,
        bumpScale: 0.082,
        roughnessMap: tex.karesansuiGravel.roughnessMap,
        roughness: 1.0,
        metalness: 0.02,
        envMapIntensity: 0.34,
        vertexColors: true
      }),
      // 03. 木枠レール・柱梁・大鳥居・垂木・木戸門・モミジ古木幹（古木 512×512）
      mat_03_darkTimber: new THREE.MeshStandardMaterial({
        map: tex.darkTimber.map,
        bumpMap: tex.darkTimber.bumpMap,
        bumpScale: 0.055,
        roughnessMap: tex.darkTimber.roughnessMap,
        roughness: 0.82,
        metalness: 0.04,
        envMapIntensity: 0.44
      }),
      // 04. 城郭石垣基礎・太鼓橋・亀腹礎石・石灯籠・手水鉢（石材 512×512）
      mat_04_stoneMasonry: new THREE.MeshStandardMaterial({
        map: tex.stoneMasonry.map,
        bumpMap: tex.stoneMasonry.bumpMap,
        bumpScale: 0.075,
        roughnessMap: tex.stoneMasonry.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.32
      }),
      // 05. 奥の遣水水堀・手水鉢の水面（鏡面フレネル反射 512×512）
      mat_05_waterMoat: new THREE.MeshStandardMaterial({
        map: tex.waterRipple.map,
        bumpMap: tex.waterRipple.bumpMap,
        bumpScale: 0.032,
        roughnessMap: tex.waterRipple.roughnessMap,
        roughness: 0.62,
        metalness: 0.12,
        envMapIntensity: 1.38,
        transparent: true,
        opacity: 0.86
      }),
      // 06. 相手忍者の鮮やかな刺し子群青藍装束（織布 512×512 ＋ リムシズル）
      mat_06_clothOpponentIndigo: clothOpponentIndigo,
      // 07. 自陣ストライカー浅葱刺し子布パッド・手前忍者袖（織布 512×512 ＋ リムシズル）
      mat_07_clothPlayerTeal: clothPlayerTeal,
      // 08. 茜マフラー・鉢巻・腰帯・前垂れ・脚絆・房飾り（織布 512×512 ＋ リムシズル）
      mat_08_clothCrimsonAccent: clothCrimsonAccent,
      // 09. 忍者顔肌・手前忍者握り拳指・変わり身丸太木口（512×512）
      mat_09_clothNinjaSkin: new THREE.MeshStandardMaterial({
        map: tex.clothSkin.map,
        bumpMap: tex.clothSkin.bumpMap,
        bumpScale: 0.015,
        roughnessMap: tex.clothSkin.roughnessMap,
        roughness: 0.72,
        metalness: 0.0,
        envMapIntensity: 0.30
      }),
      // 10. 通常ゴールのぼり旗（藍色渦巻き織布 512×512）
      mat_10_bannerNormal: new THREE.MeshStandardMaterial({
        map: tex.bannerNormal.map,
        bumpMap: tex.bannerNormal.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.bannerNormal.roughnessMap,
        roughness: 0.80,
        metalness: 0.02,
        envMapIntensity: 0.32,
        side: THREE.DoubleSide
      }),
      // 11. チャージ押し込みゴールのぼり旗（朱色大渦織布 512×512）
      mat_11_bannerCharge: new THREE.MeshStandardMaterial({
        map: tex.bannerCharge.map,
        bumpMap: tex.bannerCharge.bumpMap,
        bumpScale: 0.035,
        roughnessMap: tex.bannerCharge.roughnessMap,
        roughness: 0.76,
        metalness: 0.05,
        emissive: new THREE.Color(0x421006),
        emissiveMap: tex.bannerCharge.map,
        emissiveIntensity: 0.42,
        envMapIntensity: 0.38,
        side: THREE.DoubleSide
      }),
      // 12. ジャストパリイゴールのぼり旗（金襴手裏剣紋織布 512×512）
      mat_12_bannerParry: new THREE.MeshStandardMaterial({
        map: tex.bannerParry.map,
        bumpMap: tex.bannerParry.bumpMap,
        bumpScale: 0.035,
        roughnessMap: tex.bannerParry.roughnessMap,
        roughness: 0.46,
        metalness: 0.40,
        emissive: new THREE.Color(0x5a3b0a),
        emissiveMap: tex.bannerParry.map,
        emissiveIntensity: 0.52,
        envMapIntensity: 0.72,
        side: THREE.DoubleSide
      }),
      // 13. ストライカー八花形リム・手甲・手甲盾縁・青銅行灯屋根・隅金具（鍛造青銅 512×512）
      mat_13_metalBronze: new THREE.MeshStandardMaterial({
        map: tex.metalBronze.map,
        bumpMap: tex.metalBronze.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.metalBronze.roughnessMap,
        metalnessMap: tex.metalBronze.metalnessMap,
        roughness: 0.35,
        metalness: 0.90,
        envMapIntensity: 1.22
      }),
      // 14. 篝火台火籠・ゴール敷居溝・大鳥居反り笠木（鍛造黒鉄 512×512）
      mat_14_metalDarkIron: new THREE.MeshStandardMaterial({
        map: tex.metalDarkIron.map,
        bumpMap: tex.metalDarkIron.bumpMap,
        bumpScale: 0.035,
        roughnessMap: tex.metalDarkIron.roughnessMap,
        metalnessMap: tex.metalDarkIron.metalnessMap,
        roughness: 0.42,
        metalness: 0.85,
        envMapIntensity: 1.18
      }),
      // 15. 大型黄金手裏剣前立て・背負い刀金鍔・蓮華座爪・竿頭宝珠・メダリオン（鍍金黄金 512×512）
      mat_15_metalGold: new THREE.MeshStandardMaterial({
        map: tex.metalGold.map,
        bumpMap: tex.metalGold.bumpMap,
        bumpScale: 0.025,
        roughnessMap: tex.metalGold.roughnessMap,
        metalnessMap: tex.metalGold.metalnessMap,
        roughness: 0.24,
        metalness: 0.94,
        emissive: new THREE.Color(0x4a3006),
        emissiveMap: tex.metalGold.map,
        emissiveIntensity: 0.42,
        envMapIntensity: 1.28
      }),
      // 16. 開始時種火点灯の灯籠和紙火袋（楮和紙ビネット 512×512, emissiveIntensity: 0.82）
      mat_16_washiUnlit: new THREE.MeshStandardMaterial({
        map: tex.washiPaper.map,
        bumpMap: tex.washiPaper.bumpMap,
        bumpScale: 0.022,
        roughnessMap: tex.washiPaper.roughnessMap,
        roughness: 0.78,
        metalness: 0.0,
        emissive: new THREE.Color(0xff8e36),
        emissiveMap: tex.washiPaper.emissiveMap,
        emissiveIntensity: 0.82,
        envMapIntensity: 0.28
      }),
      // 17. 蓄積点灯時の灯籠火袋・本堂障子・丸提灯・置き行灯（発光楮和紙 512×512, emissiveIntensity: 1.75）
      mat_17_washiLit: new THREE.MeshStandardMaterial({
        map: tex.washiPaper.map,
        bumpMap: tex.washiPaper.bumpMap,
        bumpScale: 0.022,
        roughnessMap: tex.washiPaper.roughnessMap,
        roughness: 0.62,
        metalness: 0.0,
        emissive: new THREE.Color(0xffba4c),
        emissiveMap: tex.washiPaper.emissiveMap,
        emissiveIntensity: 1.75,
        envMapIntensity: 0.32
      }),
      // 18. 統合メッシュ竹幹3種104本・手水鉢竹筧・変わり身若葉（竹維管束 512×512, vertexColors: true）
      mat_18_bambooStalk: new THREE.MeshStandardMaterial({
        map: tex.bamboo.map,
        bumpMap: tex.bamboo.bumpMap,
        bumpScale: 0.04,
        roughnessMap: tex.bamboo.roughnessMap,
        roughness: 0.66,
        metalness: 0.04,
        envMapIntensity: 0.68,
        vertexColors: true
      }),
      // 19. 統合メッシュ笹葉枝房285房・前景笹下草（1024×1024 RGBA, alphaTest, vertexColors: true）
      mat_19_bambooFoliage: new THREE.MeshStandardMaterial({
        map: tex.bambooLeafCluster.map,
        bumpMap: tex.bambooLeafCluster.bumpMap,
        bumpScale: 0.03,
        roughnessMap: tex.bambooLeafCluster.roughnessMap,
        roughness: 0.86,
        metalness: 0.0,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(0x18300e),
        emissiveIntensity: 0.30,
        envMapIntensity: 0.38,
        vertexColors: true
      }),
      // 20. チャクラ玉第1層：風手裏剣コア＆ストライカー中央多面体宝玉（512×512）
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
        envMapIntensity: 1.08
      }),
      // 21. チャクラ経絡リング・チャージ光輪・床3重紋様・灯籠＆篝火立体炎（512×512）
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
      // 24. 宵空グラデーション・夕雲・一番星・三日月天球ドーム（2048×1024）
      mat_24_skyGradientDome: new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        fog: false
      }),
      // 25. 統合3層遠景連山リング（石材凹凸 512×512 ＋ 垂直大気グラデーション vertexColors: true）
      mat_25_distantMountain: new THREE.MeshStandardMaterial({
        map: tex.stoneMasonry.map,
        bumpMap: tex.stoneMasonry.bumpMap,
        bumpScale: 0.07,
        roughnessMap: tex.stoneMasonry.roughnessMap,
        color: new THREE.Color(0xffffff),
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.22,
        side: THREE.DoubleSide,
        vertexColors: true
      }),
      // 26. 乗算合成 円形放射 Contact AO 接触影（512×512, CustomBlending DstColor + OneMinusSrcAlpha）
      mat_26_contactAO: new THREE.MeshBasicMaterial({
        map: tex.contactAO,
        transparent: true,
        premultipliedAlpha: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        opacity: 0.88,
        toneMapped: false,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),
      // 27. 相手忍者の白目ドーム＆瞳キャッチライト（和紙 512×512）
      mat_27_eyeWhite: new THREE.MeshStandardMaterial({
        map: tex.washiPaper.map,
        roughnessMap: tex.washiPaper.roughnessMap,
        color: new THREE.Color(0xfffaf0),
        roughness: 0.30,
        metalness: 0.0,
        envMapIntensity: 0.40
      }),
      // 28. 相手忍者の黒目瞳＆立体太眉（黒鉄 512×512）
      mat_28_eyePupil: new THREE.MeshStandardMaterial({
        map: tex.metalDarkIron.map,
        roughnessMap: tex.metalDarkIron.roughnessMap,
        color: new THREE.Color(0x11141e),
        roughness: 0.22,
        metalness: 0.34,
        envMapIntensity: 0.60
      }),
      // 29. 分化エフェクト粒子（八面閃光・和紙短冊吹雪・多重煙塊 512×512）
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
      // 30. 杉苔立体苔島6箇所・外周深林陰影付き築山・散り紅葉林床（1024×1024, repeat 16×16, vertexColors: true）
      mat_30_forestMossSoil: new THREE.MeshStandardMaterial({
        map: tex.forestMossSoil.map,
        bumpMap: tex.forestMossSoil.bumpMap,
        bumpScale: 0.088,
        roughnessMap: tex.forestMossSoil.roughnessMap,
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.28,
        vertexColors: true
      }),
      // 31. ストライカー円盾・相手手甲盾・背負い刀鞘・篝火台・丸提灯枠の本朱漆（512×512 ＋ クリアコート）
      mat_31_urushiVermilion: urushiVermilion,
      // 32. チャクラ玉第2層：透ける風結晶アウターシェル（512×512 ＋ フレネル発光）
      mat_32_energyCrystalShell: crystalShellMat,
      // 33. 白壁土塀・火の見隅櫓・本堂袖壁の灰白漆喰（512×512）
      mat_33_shikkuiPlaster: new THREE.MeshStandardMaterial({
        map: tex.shikkuiPlaster.map,
        bumpMap: tex.shikkuiPlaster.bumpMap,
        bumpScale: 0.04,
        roughnessMap: tex.shikkuiPlaster.roughnessMap,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.28
      }),
      // 34. 乗算合成 角丸長方形SDF Contact AO 接触影（512×512, CustomBlending DstColor + OneMinusSrcAlpha）
      mat_34_contactAORect: new THREE.MeshBasicMaterial({
        map: tex.contactAORect,
        transparent: true,
        premultipliedAlpha: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        opacity: 0.88,
        toneMapped: false,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      }),
      // 35. 竹林株元のタケノコ（筍）16本統合メッシュ（竹皮 512×512）
      mat_35_takenokoHusk: new THREE.MeshStandardMaterial({
        map: tex.takenokoHusk.map,
        bumpMap: tex.takenokoHusk.bumpMap,
        bumpScale: 0.045,
        roughnessMap: tex.takenokoHusk.roughnessMap,
        roughness: 0.86,
        metalness: 0.0,
        envMapIntensity: 0.30
      }),
      // 36. 本堂・隅櫓背後の遠景谷間に低く漂う夕靄ベール（512×256 RGBA）
      mat_36_eveningMist: new THREE.MeshBasicMaterial({
        map: tex.mistRibbon,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide
      }),
      // 37. 新設：本堂・隅櫓・潜り木戸門・土塀・雪見石灯籠の燻し本瓦（512×512）
      mat_37_kawaraTile: new THREE.MeshStandardMaterial({
        map: tex.kawaraTile.map,
        bumpMap: tex.kawaraTile.bumpMap,
        bumpScale: 0.065,
        roughnessMap: tex.kawaraTile.roughnessMap,
        metalnessMap: tex.kawaraTile.metalnessMap,
        roughness: 0.52,
        metalness: 0.45,
        envMapIntensity: 0.95
      }),
      // 38. 新設：中景イロハモミジ（紅葉樹3本）の紅葉枝房（512×512 RGBA, alphaTest, vertexColors: true）
      mat_38_momijiFoliage: new THREE.MeshStandardMaterial({
        map: tex.momijiLeafCluster.map,
        bumpMap: tex.momijiLeafCluster.bumpMap,
        bumpScale: 0.032,
        roughnessMap: tex.momijiLeafCluster.roughnessMap,
        roughness: 0.78,
        metalness: 0.0,
        alphaTest: 0.38,
        side: THREE.DoubleSide,
        emissive: new THREE.Color(0x3a0e06),
        emissiveIntensity: 0.36,
        envMapIntensity: 0.42,
        vertexColors: true
      }),
      // 39. 新設：個体色変化付き御影石延段・千鳥飛石・三尊石組・遣水堀底（石材 512×512, vertexColors: true）
      mat_39_stoneMasonryVC: new THREE.MeshStandardMaterial({
        map: tex.stoneMasonry.map,
        bumpMap: tex.stoneMasonry.bumpMap,
        bumpScale: 0.075,
        roughnessMap: tex.stoneMasonry.roughnessMap,
        roughness: 0.88,
        metalness: 0.02,
        envMapIntensity: 0.32,
        vertexColors: true
      })
    };
  }

  /**
   * 接触影（乗算 Contact AO）メッシュ配置ヘルパー
   */
  function addContactAOMesh(parent, matAO, x, y, z, scaleX, scaleZ, opacity) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI * 0.5);
    let mat = matAO;
    if (opacity !== undefined) {
      mat = matAO.clone();
      mat.opacity = opacity;
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(scaleX, 1, scaleZ);
    mesh.renderOrder = 1;
    parent.add(mesh);
    return mesh;
  }

  /**
   * 外周杉苔築山の地形高さ関数 `getTsukiyamaHeight(x, z)`
   * - 白川砂中庭（`|x| <= 15.0, z ∈ [-15.2, +11.4]`）内部は `y = -0.96m` に沈めて干渉ゼロ
   * - 奥の本堂・木戸門境内（`|x| <= 12.2, z ∈ [-24.5, -12.5]`）は白川砂と連続する基壇面 `-0.48m`
   * - 外周竹林域で `y = +0.35〜+1.52m` の有機的な杉苔マウンドを形成
   */
  function getCourtyardSignedDist(x, z) {
    const qx = Math.abs(x) - (14.8 - 2.8);
    const qz = Math.abs(z + 1.8) - (13.4 - 2.8);
    const ox = qx > 0 ? qx : 0;
    const oz = qz > 0 ? qz : 0;
    return Math.sqrt(ox * ox + oz * oz) + Math.min(Math.max(qx, qz), 0) - 2.8;
  }

  function getTsukiyamaHeight(x, z) {
    const dCourt = getCourtyardSignedDist(x, z);
    if (dCourt < -0.12) {
      return -0.96;
    }

    const templeCorridor =
      (1.0 - smoothstep(8.2, 11.8, Math.abs(x))) *
      smoothstep(-25.2, -21.8, z) *
      (1.0 - smoothstep(-15.6, -13.2, z));

    const rise = smoothstep(-0.12, 4.4, dCourt);
    const farTaper = 1.0 - 0.56 * smoothstep(23.0, 56.0, dCourt);

    const waveA = Math.sin(x * 0.18 + 0.7) * Math.cos(z * 0.16 - 0.4) * 0.5 + 0.5;
    const waveB = Math.cos((x - z) * 0.13 + 1.1) * 0.5 + 0.5;
    const mound = 0.44 + waveA * 0.68 + waveB * 0.36;

    const rawY = -0.52 + rise * farTaper * (0.52 + mound);
    return lerp(rawY, -0.48, templeCorridor * 0.94);
  }

  /**
   * 変わり身丸太（標準 `THREE.Mesh` 統合若葉2枚、`インスタンシングメッシュ` 不使用）
   */
  function buildSubstitutionLog(mats) {
    const group = new THREE.Group();

    const pts = [
      new THREE.Vector2(0.0, -0.66),
      new THREE.Vector2(0.40, -0.64),
      new THREE.Vector2(0.46, -0.36),
      new THREE.Vector2(0.43, 0.0),
      new THREE.Vector2(0.47, 0.40),
      new THREE.Vector2(0.41, 0.64),
      new THREE.Vector2(0.0, 0.66)
    ];
    const logGeo = new THREE.LatheGeometry(pts, 28);
    logGeo.rotateZ(Math.PI * 0.22);
    const logMesh = new THREE.Mesh(logGeo, mats.mat_03_darkTimber);
    logMesh.position.y = 0.56;
    logMesh.castShadow = true;
    logMesh.receiveShadow = true;
    group.add(logMesh);

    const capPts = [
      new THREE.Vector2(0.0, 0.03),
      new THREE.Vector2(0.36, 0.025),
      new THREE.Vector2(0.38, 0.0),
      new THREE.Vector2(0.0, 0.0)
    ];
    const capGeo = new THREE.LatheGeometry(capPts, 24);
    capGeo.rotateZ(Math.PI * 0.22);
    const capTop = new THREE.Mesh(capGeo, mats.mat_09_clothNinjaSkin);
    capTop.position.set(-0.41, 1.05, 0);
    group.add(capTop);

    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(0.20, 0.18, 0.0, 0.42);
    leafShape.quadraticCurveTo(-0.20, 0.18, 0, 0);
    const leafGeo = new THREE.ExtrudeGeometry(leafShape, {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 3
    });

    const d = new THREE.Object3D();
    const sproutItems = [];
    d.position.set(-0.08, 1.01, 0.05);
    d.rotation.set(0, 0, 0.48);
    d.updateMatrix();
    sproutItems.push({ geometry: leafGeo, matrix: d.matrix.clone(), color: new THREE.Color(0x74cc4c) });

    d.position.set(-0.02, 1.01, -0.04);
    d.rotation.set(0, 0.5, -0.42);
    d.updateMatrix();
    sproutItems.push({ geometry: leafGeo, matrix: d.matrix.clone(), color: new THREE.Color(0x60b83e) });

    const sproutMesh = new THREE.Mesh(mergeTransformedGeometries(sproutItems, true), mats.mat_18_bambooStalk);
    sproutMesh.castShadow = true;
    group.add(sproutMesh);

    addContactAOMesh(group, mats.mat_26_contactAO, 0, 0.014, 0, 1.65, 1.32, 0.88);
    group.visible = false;
    return group;
  }

  /**
   * 相手コミカル青忍者の大型・脱プリミティブ3Dモデル（全高 `2.96m` / 背負い刀鞘先端 `3.08m`・横幅 `1.94m`）
   * - 鮮やかな刺し子群青藍装束 (`mat_06_clothOpponentIndigo` + リムシズル)
   * - 眉庇（まびさし）・頬張り・顎下の布合わせ皺を頂点造形した立体頭巾（幅 `1.36m`・高さ `1.24m`・中心 `y = 2.18m`）
   * - 1.45倍の大瞳＋純白キャッチライト小メッシュ (`emissive: 0xffffff`)＋状態連動の立体太眉＋大型黄金手裏剣前立て（幅 `0.54m`）
   * - 2段布ドレープ＋正面脇の立体結び目＋背後非対称湾曲布垂れ2枚の茜マフラー
   * - 二段肩袖＋前垂れ＋八稜鏡胸当て＋背中右肩越しに突き出す「朱漆鞘・金鍔の背負い忍者刀（長さ `1.65m`, `34°`）」
   * - 青銅縁＋本朱漆面＋金鋲の大鉄扇手甲盾（半径 `0.46m`）×2枚＋茜脚絆＆二股地下足袋
   */
  function buildComicalOpponentNinja(mats) {
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // 1. ぽっちゃり2.2頭身の藍刺し子胴体（LatheGeometry 36分割, y=0.26..1.66m, 最大半径0.84m）
    const torsoPts = [
      new THREE.Vector2(0.0, 0.25),
      new THREE.Vector2(0.58, 0.30),
      new THREE.Vector2(0.84, 0.68),
      new THREE.Vector2(0.82, 1.16),
      new THREE.Vector2(0.62, 1.56),
      new THREE.Vector2(0.0, 1.64)
    ];
    const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 36), mats.mat_06_clothOpponentIndigo);
    torso.castShadow = true;
    torso.receiveShadow = false;
    bodyPivot.add(torso);

    // 2. 茜腰帯（布襞を頂点変形で付与）＋正面の前垂れ（湾曲 ExtrudeGeometry）＋青銅八稜鏡胸当て
    const beltGeo = new THREE.TorusGeometry(0.80, 0.11, 16, 40);
    beltGeo.rotateX(Math.PI * 0.5);
    const bp = beltGeo.attributes.position;
    for (let i = 0; i < bp.count; i++) {
      const bx = bp.getX(i);
      const by = bp.getY(i);
      const bz = bp.getZ(i);
      const a = Math.atan2(bz, bx);
      const fold = 1.0 + 0.035 * Math.sin(a * 6.0);
      bp.setXYZ(i, bx * fold, by + Math.cos(a * 3.0) * 0.018, bz * fold);
    }
    beltGeo.computeVertexNormals();
    const belt = new THREE.Mesh(beltGeo, mats.mat_08_clothCrimsonAccent);
    belt.position.y = 0.78;
    belt.castShadow = true;
    bodyPivot.add(belt);

    const apronShape = new THREE.Shape();
    apronShape.moveTo(-0.30, 0.0);
    apronShape.lineTo(0.30, 0.0);
    apronShape.lineTo(0.38, -0.46);
    apronShape.quadraticCurveTo(0.0, -0.54, -0.38, -0.46);
    apronShape.closePath();
    const apronGeo = new THREE.ExtrudeGeometry(apronShape, {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.016,
      bevelSegments: 2
    });
    const apPos = apronGeo.attributes.position;
    for (let i = 0; i < apPos.count; i++) {
      const ax = apPos.getX(i);
      const ay = apPos.getY(i);
      const az = apPos.getZ(i);
      apPos.setZ(i, az - ax * ax * 0.45 + ay * ay * 0.16);
    }
    apronGeo.computeVertexNormals();
    const apron = new THREE.Mesh(apronGeo, mats.mat_08_clothCrimsonAccent);
    apron.position.set(0, 0.74, 0.84);
    apron.rotation.x = -0.14;
    apron.castShadow = true;
    bodyPivot.add(apron);

    // 胸を斜めに横切る刀負い革帯（襷掛け）
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.54, 1.54, 0.34),
      new THREE.Vector3(0.18, 1.24, 0.82),
      new THREE.Vector3(-0.26, 0.96, 0.84),
      new THREE.Vector3(-0.68, 0.76, 0.38),
      new THREE.Vector3(-0.56, 0.82, -0.56),
      new THREE.Vector3(0.05, 1.20, -0.82),
      new THREE.Vector3(0.52, 1.54, -0.36)
    ], true);
    const chestStrap = new THREE.Mesh(
      new THREE.TubeGeometry(strapCurve, 36, 0.055, 10, true),
      mats.mat_08_clothCrimsonAccent
    );
    bodyPivot.add(chestStrap);

    // 胸元の八稜鏡手裏剣紋胸当て金具＋黄金鋲
    const chestOct = createEightLobedMirrorShape(0.27, 0.235);
    const chestPlate = new THREE.Mesh(
      new THREE.ExtrudeGeometry(chestOct, {
        depth: 0.05,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.018,
        bevelSegments: 2
      }),
      mats.mat_13_metalBronze
    );
    chestPlate.position.set(0, 1.18, 0.80);
    chestPlate.rotation.x = -0.10;
    bodyPivot.add(chestPlate);

    const chestBoss = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createCurvedWindShurikenShape(0.17, 0.055), {
        depth: 0.03,
        bevelEnabled: true,
        bevelThickness: 0.01,
        bevelSize: 0.01,
        bevelSegments: 2
      }),
      mats.mat_15_metalGold
    );
    chestBoss.position.set(0, 1.18, 0.855);
    chestBoss.rotation.x = -0.10;
    bodyPivot.add(chestBoss);

    // 3. 首元の茜マフラー（素のトーラスを廃止：2段波打ち布ドレープ＋正面脇の立体結び目＋背後非対称湾曲布垂れ2枚）
    function createDrapedScarfCollar(rad, tubeR, waveAmp, seed) {
      const pts = [];
      const segs = 28;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const r = rad + Math.sin(a * 3 + seed) * 0.035 + Math.cos(a * 5 - seed) * 0.02;
        const y = Math.sin(a * 2 + seed) * waveAmp - (Math.cos(a) > 0.2 ? 0.045 : 0);
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      return new THREE.TubeGeometry(curve, 44, tubeR, 14, true);
    }

    const scarfLower = new THREE.Mesh(
      createDrapedScarfCollar(0.56, 0.135, 0.045, 0.4),
      mats.mat_08_clothCrimsonAccent
    );
    scarfLower.position.set(0, 1.58, 0.04);
    scarfLower.castShadow = true;
    bodyPivot.add(scarfLower);

    const scarfUpper = new THREE.Mesh(
      createDrapedScarfCollar(0.50, 0.105, 0.035, 2.1),
      mats.mat_08_clothCrimsonAccent
    );
    scarfUpper.position.set(0, 1.69, 0.03);
    scarfUpper.castShadow = true;
    bodyPivot.add(scarfUpper);

    // 正面右脇の立体マフラー結び目（多面丸み造形）
    const knotShape = createRoundedRectShape(0.24, 0.22, 0.08);
    const scarfKnot = new THREE.Mesh(
      new THREE.ExtrudeGeometry(knotShape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.045,
        bevelSegments: 3
      }),
      mats.mat_08_clothCrimsonAccent
    );
    scarfKnot.position.set(0.38, 1.56, 0.44);
    scarfKnot.rotation.set(0.2, 0.55, -0.25);
    scarfKnot.castShadow = true;
    bodyPivot.add(scarfKnot);

    // 背後に左右非対称になびく曲面マフラー布垂れ2枚（ExtrudeGeometry 湾曲変形）
    function createScarfTailMesh(len, wid, yaw, bendX) {
      const tShape = new THREE.Shape();
      tShape.moveTo(-wid * 0.36, 0);
      tShape.lineTo(wid * 0.36, 0);
      tShape.lineTo(wid * 0.54, -len * 0.86);
      tShape.lineTo(0, -len);
      tShape.lineTo(-wid * 0.50, -len * 0.84);
      tShape.closePath();
      const tGeo = new THREE.ExtrudeGeometry(tShape, {
        depth: 0.042,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 2,
        steps: 8
      });
      const tp = tGeo.attributes.position;
      for (let i = 0; i < tp.count; i++) {
        const px = tp.getX(i);
        const py = tp.getY(i); // 0 .. -len
        const pz = tp.getZ(i);
        const t = clamp(-py / len, 0, 1);
        const waveZ = -Math.pow(t, 1.4) * 0.62 + Math.sin(t * Math.PI * 2.2) * 0.10;
        const waveX = bendX * Math.pow(t, 1.6);
        tp.setXYZ(i, px + waveX, py * 0.72, pz + waveZ);
      }
      tGeo.computeVertexNormals();
      const m = new THREE.Mesh(tGeo, mats.mat_08_clothCrimsonAccent);
      m.rotation.y = yaw;
      m.castShadow = true;
      return m;
    }
    const scarfTailA = createScarfTailMesh(1.12, 0.32, 0.32, 0.26);
    scarfTailA.position.set(0.22, 1.56, -0.46);
    const scarfTailB = createScarfTailMesh(0.88, 0.26, -0.24, -0.18);
    scarfTailB.position.set(-0.14, 1.52, -0.48);
    bodyPivot.add(scarfTailA, scarfTailB);

    // 4. 両肩の反り付き二段袖フラップ（上段藍刺し子＋下段茜縁フラップ）
    function createCurvedShoulderFlap(w, h, mat) {
      const fShape = createRoundedRectShape(w, h, 0.11);
      const fGeo = new THREE.ExtrudeGeometry(fShape, {
        depth: 0.055,
        bevelEnabled: true,
        bevelThickness: 0.022,
        bevelSize: 0.022,
        bevelSegments: 3
      });
      const fp = fGeo.attributes.position;
      for (let i = 0; i < fp.count; i++) {
        const fx = fp.getX(i);
        const fy = fp.getY(i);
        fp.setZ(i, fp.getZ(i) + fx * fx * 0.55 - fy * 0.08);
      }
      fGeo.computeVertexNormals();
      const mesh = new THREE.Mesh(fGeo, mat);
      mesh.castShadow = true;
      return mesh;
    }

    for (let s = -1; s <= 1; s += 2) {
      const upperFlap = createCurvedShoulderFlap(0.52, 0.40, mats.mat_06_clothOpponentIndigo);
      upperFlap.position.set(s * 0.76, 1.44, 0.05);
      upperFlap.rotation.set(0.12, s * 0.42, -s * 0.58);
      bodyPivot.add(upperFlap);

      const lowerFlap = createCurvedShoulderFlap(0.46, 0.32, mats.mat_08_clothCrimsonAccent);
      lowerFlap.position.set(s * 0.82, 1.28, 0.04);
      lowerFlap.rotation.set(0.14, s * 0.40, -s * 0.66);
      bodyPivot.add(lowerFlap);
    }

    // 5. 背中右肩越しに斜め34°で突き出す「朱漆鞘・金鍔の背負い忍者刀」（全長 1.65m、鞘/柄先端 y ≈ 3.08m）
    const swordRig = new THREE.Group();
    swordRig.position.set(0.08, 1.48, -0.68);
    // カメラから見て忍者の右肩側（+X または -X：右肩 = local -X ではなく忍者の右肩はカメラから見て左側 -X、左肩が +X。
    // カメラ正面から最もシルエットが映える +X 上方 34°［tiltZ = -34°］に大きく突き出させる）
    swordRig.rotation.set(-0.14, 0.08, -(34 * Math.PI) / 180);
    bodyPivot.add(swordRig);

    // 本朱漆塗りの角丸扁平鞘（長さ 1.14m）＋青銅鐺（こじり）＋栗形帯留め
    const sayaShape = createRoundedRectShape(0.115, 0.068, 0.026);
    const sayaGeo = new THREE.ExtrudeGeometry(sayaShape, {
      depth: 1.14,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2
    });
    sayaGeo.rotateX(-Math.PI * 0.5);
    const sayaMesh = new THREE.Mesh(sayaGeo, mats.mat_31_urushiVermilion);
    sayaMesh.position.y = -0.78;
    sayaMesh.castShadow = true;
    swordRig.add(sayaMesh);

    const kojiriCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.042, 0.14, 14),
      mats.mat_13_metalBronze
    );
    kojiriCap.scale.set(1.1, 1.0, 0.72);
    kojiriCap.position.y = -0.82;
    swordRig.add(kojiriCap);

    // 八角鍍金黄金の大鍔（金鍔）
    const tsubaGeo = new THREE.ExtrudeGeometry(createEightLobedMirrorShape(0.175, 0.155), {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    tsubaGeo.rotateX(-Math.PI * 0.5);
    const tsubaMesh = new THREE.Mesh(tsubaGeo, mats.mat_15_metalGold);
    tsubaMesh.position.y = 0.37;
    tsubaMesh.castShadow = true;
    swordRig.add(tsubaMesh);

    // 柄（つか：古木芯＋茜菱巻き組紐リング5段＋黄金柄頭、上端 local y = +0.87m → world y ≈ 3.08m）
    const tsukaCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.056, 0.46, 16),
      mats.mat_03_darkTimber
    );
    tsukaCore.scale.set(1.12, 1.0, 0.76);
    tsukaCore.position.y = 0.63;
    tsukaCore.castShadow = true;
    swordRig.add(tsukaCore);

    const wrapRingGeo = new THREE.TorusGeometry(0.054, 0.015, 10, 18);
    wrapRingGeo.rotateX(Math.PI * 0.5);
    for (let w = 0; w < 5; w++) {
      const wr = new THREE.Mesh(wrapRingGeo, mats.mat_08_clothCrimsonAccent);
      wr.scale.set(1.14, 0.78, 1.0);
      wr.position.y = 0.46 + w * 0.082;
      swordRig.add(wr);
    }

    const kashiraMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.058, 0.08, 16),
      mats.mat_15_metalGold
    );
    kashiraMesh.scale.set(1.12, 1.0, 0.78);
    kashiraMesh.position.y = 0.88;
    swordRig.add(kashiraMesh);

    // 6. 立体造形頭巾ヘッドグループ（中心 y = 2.18m, 横幅 1.36m, 高さ 1.24m, 頭頂 y ≈ 2.84m / 前立て頂 2.96m）
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 2.18, 0.05);
    bodyPivot.add(headGroup);

    // 素の Sphere を廃止：眉庇（まびさし）の張り出し・頬の布張り・顎下の布合わせ皺・後頭部の頭巾絞りを頂点造形
    const headGeo = new THREE.SphereGeometry(0.64, 44, 34);
    const hp = headGeo.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      let x = hp.getX(i);
      let y = hp.getY(i);
      let z = hp.getZ(i);
      const ny = y / 0.64; // -1 .. +1
      const nx = x / 0.64;
      const nz = z / 0.64;

      // 横幅 1.36m (半径 0.68m)、高さ 1.24m (半径 0.62m) の愛嬌ある2.2頭身フォルム
      const cheekSwell = 1.0 + 0.09 * Math.exp(-Math.pow((ny + 0.14) / 0.42, 2)) * (0.4 + 0.6 * Math.abs(nx));
      x *= 1.05 * cheekSwell;
      y *= 0.97;

      // 眉庇（まびさし）の立体彫り込み（目出し窓の上縁 ny ∈ [0.14..0.44], nz > 0.35）
      if (nz > 0.25) {
        const frontMask = smoothstep(0.25, 0.75, nz);
        const browRidge = Math.exp(-Math.pow((ny - 0.26) / 0.13, 2)) * (1.0 - nx * nx * 0.45);
        z += frontMask * browRidge * 0.068;

        // 目出し窓部分のわずかな窪みで顔窓との段差を自然にする
        const eyeRecess = Math.exp(-Math.pow((ny - 0.02) / 0.18, 2)) * Math.exp(-Math.pow(nx / 0.62, 2));
        z -= frontMask * eyeRecess * 0.045;

        // 顎下の布合わせ重なり皺（ny < -0.18）
        if (ny < -0.15) {
          const chinFold = Math.sin(nx * 9.0 + ny * 6.0) * 0.018 * smoothstep(-0.15, -0.55, ny);
          z += frontMask * (0.028 + chinFold);
        }
      }

      // 後頭部上方の忍者頭巾の布絞りピーク
      if (nz < -0.1 && ny > 0.2) {
        const cowlPeak = smoothstep(-0.1, -0.85, nz) * smoothstep(0.2, 0.85, ny);
        z -= cowlPeak * 0.09;
        y += cowlPeak * 0.05;
      }

      hp.setXYZ(i, x, y, z);
    }
    headGeo.computeVertexNormals();
    const headMesh = new THREE.Mesh(headGeo, mats.mat_06_clothOpponentIndigo);
    headMesh.castShadow = true;
    headMesh.receiveShadow = false;
    headGroup.add(headMesh);

    // 明るい暖色肌の目出し窓＋上下の立体頭巾折り返し縁
    const faceOpeningGeo = new THREE.CylinderGeometry(0.51, 0.50, 0.36, 32, 1, false, -0.82, 1.64);
    const faceOpening = new THREE.Mesh(faceOpeningGeo, mats.mat_09_clothNinjaSkin);
    faceOpening.position.set(0, 0.03, 0.18);
    faceOpening.receiveShadow = false;
    headGroup.add(faceOpening);

    const lowerMaskCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.48, -0.10, 0.46),
      new THREE.Vector3(-0.22, -0.15, 0.65),
      new THREE.Vector3(0.0, -0.16, 0.69),
      new THREE.Vector3(0.22, -0.15, 0.65),
      new THREE.Vector3(0.48, -0.10, 0.46)
    ]);
    const lowerMaskTrim = new THREE.Mesh(
      new THREE.TubeGeometry(lowerMaskCurve, 22, 0.058, 12, false),
      mats.mat_06_clothOpponentIndigo
    );
    headGroup.add(lowerMaskTrim);

    const upperVisorCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.49, 0.18, 0.45),
      new THREE.Vector3(0.0, 0.23, 0.69),
      new THREE.Vector3(0.49, 0.18, 0.45)
    ]);
    const upperVisorTrim = new THREE.Mesh(
      new THREE.TubeGeometry(upperVisorCurve, 20, 0.048, 10, false),
      mats.mat_06_clothOpponentIndigo
    );
    headGroup.add(upperVisorTrim);

    // 1.45倍の大瞳＋純白ハイライト光点（catchlight, emissive: 0xffffff）
    const eyeWhiteGeo = new THREE.SphereGeometry(0.178, 24, 18);
    const pupilGeo = new THREE.SphereGeometry(0.100, 20, 16);
    const catchlightGeo = new THREE.SphereGeometry(0.036, 12, 10);
    const catchlightSubGeo = new THREE.SphereGeometry(0.017, 10, 8);
    const catchlightMat = mats.mat_27_eyeWhite.clone();
    catchlightMat.color.setHex(0xffffff);
    catchlightMat.emissive.setHex(0xffffff);
    catchlightMat.emissiveIntensity = 1.45;
    catchlightMat.roughness = 0.08;

    function makeEye(sign) {
      const eyeGrp = new THREE.Group();
      eyeGrp.position.set(sign * 0.235, 0.055, 0.615);
      const white = new THREE.Mesh(eyeWhiteGeo, mats.mat_27_eyeWhite);
      white.scale.set(1.0, 1.12, 0.60);
      const pupil = new THREE.Mesh(pupilGeo, mats.mat_28_eyePupil);
      pupil.scale.set(1.0, 1.06, 0.64);
      pupil.position.set(-sign * 0.025, 0.0, 0.086);

      // 瞳の斜め上に輝く純白キャッチライト（遠くからでも生き生きした視線が読める）
      const catchMain = new THREE.Mesh(catchlightGeo, catchlightMat);
      catchMain.scale.set(1.0, 1.0, 0.55);
      catchMain.position.set(-0.034, 0.044, 0.138);

      const catchSub = new THREE.Mesh(catchlightSubGeo, catchlightMat);
      catchSub.scale.set(1.0, 1.0, 0.55);
      catchSub.position.set(0.032, -0.034, 0.136);

      eyeGrp.add(white, pupil, catchMain, catchSub);
      return eyeGrp;
    }
    const leftEye = makeEye(-1);
    const rightEye = makeEye(1);
    headGroup.add(leftEye, rightEye);

    // 状態連動の立体太眉2本
    const browShape = createRoundedRectShape(0.30, 0.088, 0.036);
    const browGeo = new THREE.ExtrudeGeometry(browShape, {
      depth: 0.058,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 2
    });
    browGeo.center();

    const leftBrow = new THREE.Mesh(browGeo, mats.mat_28_eyePupil);
    leftBrow.position.set(-0.245, 0.235, 0.68);
    const rightBrow = new THREE.Mesh(browGeo, mats.mat_28_eyePupil);
    rightBrow.position.set(0.245, 0.235, 0.68);
    headGroup.add(leftBrow, rightBrow);

    // 額の立体布巻き茜鉢巻（素のトーラスを廃止し布皺変形した鉢巻バンド）
    const bandPts = [];
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const rx = 0.655 + Math.sin(a * 4) * 0.012;
      const rz = 0.625 + Math.cos(a * 3) * 0.012;
      bandPts.push(new THREE.Vector3(Math.cos(a) * rx, 0.31 + Math.sin(a * 2) * 0.014, Math.sin(a) * rz));
    }
    const headband = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bandPts, true), 44, 0.082, 12, true),
      mats.mat_08_clothCrimsonAccent
    );
    headGroup.add(headband);

    // 額の曲面に沿った「大型黄金手裏剣前立て金具」（横幅 0.54m, mat_15_metalGold）
    const guardShape = createRoundedRectShape(0.54, 0.19, 0.052);
    const guardGeo = new THREE.ExtrudeGeometry(guardShape, {
      depth: 0.042,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.016,
      bevelSegments: 3,
      curveSegments: 12
    });
    guardGeo.center();
    const gp = guardGeo.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const gx = gp.getX(i);
      gp.setZ(i, gp.getZ(i) - gx * gx * 0.68);
    }
    guardGeo.computeVertexNormals();
    const foreheadPlate = new THREE.Mesh(guardGeo, mats.mat_15_metalGold);
    foreheadPlate.position.set(0, 0.33, 0.695);
    headGroup.add(foreheadPlate);

    // 前立て中央からさらに立ち上がる大型黄金手裏剣クレスト（頂点 y = 2.18 + 0.37 + 0.25 = 2.80〜2.96m）
    const crestStarGeo = new THREE.ExtrudeGeometry(createStarShape(4, 0.24, 0.082), {
      depth: 0.038,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.014,
      bevelSegments: 2
    });
    crestStarGeo.center();
    const crestStar = new THREE.Mesh(crestStarGeo, mats.mat_15_metalGold);
    crestStar.position.set(0, 0.36, 0.728);
    headGroup.add(crestStar);

    const rivetPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.032, 0),
      new THREE.Vector2(0.024, 0.022),
      new THREE.Vector2(0, 0.032)
    ];
    const rivetGeo = new THREE.LatheGeometry(rivetPts, 12);
    rivetGeo.rotateX(Math.PI * 0.5);
    for (let s = -1; s <= 1; s += 2) {
      const riv = new THREE.Mesh(rivetGeo, mats.mat_13_metalBronze);
      riv.position.set(s * 0.205, 0.33, 0.695);
      headGroup.add(riv);
    }

    // 風になびく鉢巻リボン2本
    const ribbonCurveL = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.16, 0.30, -0.60),
      new THREE.Vector3(-0.48, 0.38, -1.04),
      new THREE.Vector3(-0.76, 0.14, -1.52)
    ]);
    const ribbonL = new THREE.Mesh(
      new THREE.TubeGeometry(ribbonCurveL, 18, 0.072, 12, false),
      mats.mat_08_clothCrimsonAccent
    );
    ribbonL.castShadow = true;
    headGroup.add(ribbonL);

    const ribbonCurveR = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.16, 0.30, -0.60),
      new THREE.Vector3(0.50, 0.26, -1.06),
      new THREE.Vector3(0.78, -0.02, -1.48)
    ]);
    const ribbonR = new THREE.Mesh(
      new THREE.TubeGeometry(ribbonCurveR, 18, 0.072, 12, false),
      mats.mat_08_clothCrimsonAccent
    );
    ribbonR.castShadow = true;
    headGroup.add(ribbonR);

    // 7. 両腕＋青銅縁・本朱漆面・金鋲の大鉄扇手甲盾（半径 0.46m、全体横幅 1.94m = ±0.97m）
    const shieldRimPts = [
      new THREE.Vector2(0.35, 0.02),
      new THREE.Vector2(0.46, 0.05),
      new THREE.Vector2(0.46, 0.13),
      new THREE.Vector2(0.34, 0.16),
      new THREE.Vector2(0.0, 0.17)
    ];
    const shieldRimGeo = new THREE.LatheGeometry(shieldRimPts, 32);

    const shieldFacePts = [
      new THREE.Vector2(0.0, 0.185),
      new THREE.Vector2(0.18, 0.18),
      new THREE.Vector2(0.36, 0.155),
      new THREE.Vector2(0.35, 0.12)
    ];
    const shieldFaceGeo = new THREE.LatheGeometry(shieldFacePts, 32);

    const shieldBossGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, 0.225),
        new THREE.Vector2(0.095, 0.205),
        new THREE.Vector2(0.11, 0.175),
        new THREE.Vector2(0.0, 0.175)
      ],
      18
    );

    function makeNinjaArm(sign) {
      const armPivot = new THREE.Group();
      armPivot.position.set(sign * 0.72, 1.34, 0.12);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(sign * 0.24, -0.16, 0.30),
        new THREE.Vector3(sign * 0.14, -0.26, 0.68)
      ]);
      const sleeve = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 16, 0.17, 14, false),
        mats.mat_06_clothOpponentIndigo
      );
      sleeve.castShadow = true;
      armPivot.add(sleeve);

      const shieldGrp = new THREE.Group();
      // 盾外縁が x = ±(0.72 - 0.21 + 0.46) ≈ ±0.97m → 全幅 1.94m にピタリ整合
      shieldGrp.position.set(-sign * 0.21, -0.28, 0.76);
      shieldGrp.rotation.x = Math.PI * 0.46;
      shieldGrp.rotation.z = -sign * 0.16;

      const sRim = new THREE.Mesh(shieldRimGeo, mats.mat_13_metalBronze);
      sRim.castShadow = true;
      const sFace = new THREE.Mesh(shieldFaceGeo, mats.mat_31_urushiVermilion);
      const sBoss = new THREE.Mesh(shieldBossGeo, mats.mat_15_metalGold);
      shieldGrp.add(sRim, sFace, sBoss);

      for (let k = 0; k < 6; k++) {
        const ka = (k * Math.PI * 2) / 6;
        const stud = new THREE.Mesh(rivetGeo, mats.mat_15_metalGold);
        stud.rotation.x = -Math.PI * 0.5;
        stud.position.set(Math.cos(ka) * 0.30, 0.168, Math.sin(ka) * 0.30);
        shieldGrp.add(stud);
      }

      armPivot.add(shieldGrp);
      return armPivot;
    }
    const leftArm = makeNinjaArm(-1);
    const rightArm = makeNinjaArm(1);
    bodyPivot.add(leftArm, rightArm);

    // 8. 茜脚絆と二股地下足袋（しっかり床 y=0 を踏みしめる）
    function makeJikatabiFoot(sign) {
      const footGrp = new THREE.Group();
      footGrp.position.set(sign * 0.36, 0.0, 0.08);

      const kyahanPts = [
        new THREE.Vector2(0.155, 0.13),
        new THREE.Vector2(0.142, 0.27),
        new THREE.Vector2(0.172, 0.40),
        new THREE.Vector2(0.0, 0.41)
      ];
      const kyahan = new THREE.Mesh(new THREE.LatheGeometry(kyahanPts, 20), mats.mat_08_clothCrimsonAccent);
      kyahan.castShadow = true;
      footGrp.add(kyahan);

      const tabiShape = new THREE.Shape();
      tabiShape.moveTo(-0.16, -0.20);
      tabiShape.lineTo(0.16, -0.20);
      tabiShape.quadraticCurveTo(0.19, 0.08, 0.15, 0.27);
      tabiShape.quadraticCurveTo(0.08, 0.34, 0.026, 0.24);
      tabiShape.lineTo(0.0, 0.19);
      tabiShape.lineTo(-0.026, 0.24);
      tabiShape.quadraticCurveTo(-0.09, 0.35, -0.16, 0.26);
      tabiShape.quadraticCurveTo(-0.19, 0.07, -0.16, -0.20);
      const tabiGeo = new THREE.ExtrudeGeometry(tabiShape, {
        depth: 0.125,
        bevelEnabled: true,
        bevelThickness: 0.036,
        bevelSize: 0.032,
        bevelSegments: 3
      });
      tabiGeo.rotateX(Math.PI * 0.5);
      const tabi = new THREE.Mesh(tabiGeo, mats.mat_06_clothOpponentIndigo);
      tabi.position.y = 0.155;
      tabi.castShadow = true;
      footGrp.add(tabi);

      return footGrp;
    }
    const leftFoot = makeJikatabiFoot(-1);
    const rightFoot = makeJikatabiFoot(1);
    bodyPivot.add(leftFoot, rightFoot);

    // 9. 頭上目回し星リング（全高 2.96m に合わせ y = 3.22m に配置）
    const dizzyStarsGroup = new THREE.Group();
    dizzyStarsGroup.position.set(0, 3.22, 0.12);
    const starShape = createStarShape(5, 0.20, 0.09);
    const starGeo = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 3
    });
    for (let i = 0; i < 5; i++) {
      const ang = (i * Math.PI * 2) / 5;
      const starMesh = new THREE.Mesh(starGeo, mats.mat_15_metalGold);
      starMesh.position.set(Math.cos(ang) * 0.76, 0, Math.sin(ang) * 0.76);
      starMesh.rotation.x = Math.PI * 0.25;
      dizzyStarsGroup.add(starMesh);
    }
    dizzyStarsGroup.visible = false;
    root.add(dizzyStarsGroup);

    // 第3段階：相手パリイ光輪バリア
    const oppParryRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.26, 0.082, 16, 44),
      mats.mat_22_parryShockwave.clone()
    );
    oppParryRing.position.set(0, 1.28, 0.96);
    oppParryRing.visible = false;
    root.add(oppParryRing);

    // 10. 足袋直下の濃い接地影2枚＋全身楕円AOの2層乗算 Contact AO（y = 0.013..0.016m で床 y=0 に密着）
    addContactAOMesh(root, mats.mat_26_contactAO, -0.36, 0.016, 0.10, 0.86, 0.98, 0.94);
    addContactAOMesh(root, mats.mat_26_contactAO, 0.36, 0.016, 0.10, 0.86, 0.98, 0.94);
    const aoInner = addContactAOMesh(root, mats.mat_26_contactAO, 0, 0.014, 0.04, 1.75, 1.45, 0.88);
    const aoMesh = addContactAOMesh(root, mats.mat_26_contactAO, 0, 0.012, 0.0, 2.65, 2.15, 0.65);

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
      scarfTailA: scarfTailA,
      scarfTailB: scarfTailB,
      dizzyStarsGroup: dizzyStarsGroup,
      oppParryRing: oppParryRing,
      aoInner: aoInner,
      aoMesh: aoMesh
    };
  }

  /**
   * 自陣ストライカー（手前忍者の八卦チャクラ大円盾）の大型化（外径半径 `1.30m` = 直径 `2.60m`）と脱プリミティブ造形
   * - 最外周：素のトーラスを廃止し、8箇所に花弁状の括れと鎬（しのぎ）稜線を頂点造形した八花形鍛造青銅リム（外径 `1.30m`, `y = 0.08..0.26m`）＋八方青銅飾り鋲
   * - 中層：深い段彫りの本朱漆鏡面リング（半径 `0.68..1.18m`, `y = 0.18..0.38m`）＋浅葱刺し子布パッド（半径 `0.34..0.70m`, `y = 0.34..0.44m`）
   * - 8本の青銅彫刻導溝＆発光チャクラ水路＋黄金蓮華座ベゼル（外径 `0.42m`）＋多面体カット宝玉（半径 `0.32m`）
   * - 左右の組紐巻きアーチグリップ（`x = ±0.56m, y = 0.30..0.52m, z = +0.22..+0.62m`）を握る両手・青銅手甲・茜鉢巻・浅葱袖カフス（`z <= +0.84m`）
   */
  function buildPlayerPaddle(mats, pointLightScale, pointLightDecay) {
    const root = new THREE.Group();

    // 1. 下部黒鉄ベーススカート（外径 1.22m, y = 0.03..0.20m）
    const basePts = [
      new THREE.Vector2(0.0, 0.03),
      new THREE.Vector2(1.08, 0.03),
      new THREE.Vector2(1.22, 0.09),
      new THREE.Vector2(1.20, 0.19),
      new THREE.Vector2(1.02, 0.22),
      new THREE.Vector2(0.0, 0.22)
    ];
    const baseSkirt = new THREE.Mesh(new THREE.LatheGeometry(basePts, 64), mats.mat_14_metalDarkIron);
    baseSkirt.castShadow = true;
    baseSkirt.receiveShadow = true;
    root.add(baseSkirt);

    // 2. 八花形（八稜鏡形）鎬入り鍛造青銅バンパーリム（外径半径 1.30m, y = 0.08..0.26m）
    // TorusGeometry(1.19, 0.11, 24, 96) の頂点を変形し、8花弁の括れ＋外周と上面の鋭い鎬（しのぎ）稜線を造形
    const rimGeo = new THREE.TorusGeometry(1.185, 0.115, 24, 96);
    rimGeo.rotateX(Math.PI * 0.5);
    const rp = rimGeo.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      const vx = rp.getX(i);
      const vy = rp.getY(i);
      const vz = rp.getZ(i);
      const theta = Math.atan2(vz, vx);
      const rHoriz = Math.sqrt(vx * vx + vz * vz);
      const dr = rHoriz - 1.185; // -0.115 .. +0.115

      // 8箇所の花弁ピークで外径 1.30m (1.185 + 0.115 = 1.30m)、谷で 1.245m に優美に括れる八稜鏡輪郭
      const petal = 0.5 + 0.5 * Math.cos(theta * 8.0); // ピーク1, 谷0
      const lobeScale = 0.955 + 0.045 * petal;

      // 断面を丸チューブから鎬（しのぎ）六角鍛造断面へ彫刻変形
      const shinogiRidge = 1.0 + 0.12 * Math.max(0, 1.0 - Math.abs(vy) / 0.035) * (dr > 0 ? 1 : 0.4);
      const topCrease = vy > 0 ? vy * (0.82 + 0.24 * (1.0 - Math.abs(dr) / 0.115)) : vy * 0.78;

      const finalR = (1.185 + dr * shinogiRidge) * lobeScale;
      rp.setXYZ(i, Math.cos(theta) * finalR, 0.17 + topCrease, Math.sin(theta) * finalR);
    }
    rimGeo.computeVertexNormals();
    const bronzeRim = new THREE.Mesh(rimGeo, mats.mat_13_metalBronze);
    bronzeRim.castShadow = true;
    bronzeRim.receiveShadow = true;
    root.add(bronzeRim);

    // 3. 深い段彫りの本朱漆鏡面リング（広い面積で濡れた朱漆艶を堂々と見せる：半径 0.58..1.14m, y = 0.22..0.41m）
    const urushiPts = [
      new THREE.Vector2(0.57, 0.38),
      new THREE.Vector2(0.62, 0.415),
      new THREE.Vector2(0.84, 0.365),
      new THREE.Vector2(0.87, 0.33), // 段彫り溝
      new THREE.Vector2(0.90, 0.35),
      new THREE.Vector2(1.09, 0.28),
      new THREE.Vector2(1.15, 0.225),
      new THREE.Vector2(1.12, 0.19),
      new THREE.Vector2(0.57, 0.20)
    ];
    const urushiRing = new THREE.Mesh(new THREE.LatheGeometry(urushiPts, 64), mats.mat_31_urushiVermilion);
    urushiRing.castShadow = true;
    urushiRing.receiveShadow = true;
    root.add(urushiRing);

    // 4. 内周の浅葱刺し子布パッド（半径 0.34..0.60m, y = 0.38..0.45m）＋青銅段差カラー
    const tealPadPts = [
      new THREE.Vector2(0.34, 0.415),
      new THREE.Vector2(0.42, 0.45),
      new THREE.Vector2(0.58, 0.415),
      new THREE.Vector2(0.60, 0.375),
      new THREE.Vector2(0.34, 0.375)
    ];
    const tealPad = new THREE.Mesh(new THREE.LatheGeometry(tealPadPts, 64), mats.mat_07_clothPlayerTeal);
    tealPad.castShadow = true;
    tealPad.receiveShadow = true;
    root.add(tealPad);

    const innerBronzeCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.595, 0.028, 14, 56),
      mats.mat_13_metalBronze
    );
    innerBronzeCollar.rotation.x = Math.PI * 0.5;
    innerBronzeCollar.position.y = 0.408;
    root.add(innerBronzeCollar);

    // 5. 八方青銅飾り鋲8個 ＋ 8本の青銅彫刻導溝＆発光チャクラ水路
    const bossPts = [
      new THREE.Vector2(0.0, 0.076),
      new THREE.Vector2(0.048, 0.068),
      new THREE.Vector2(0.086, 0.028),
      new THREE.Vector2(0.086, 0.0),
      new THREE.Vector2(0.0, 0.0)
    ];
    const bossGeo = new THREE.LatheGeometry(bossPts, 20);

    const ribShape = createRoundedRectShape(0.090, 0.70, 0.028);
    const ribGeo = new THREE.ExtrudeGeometry(ribShape, {
      depth: 0.034,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2
    });
    ribGeo.rotateX(-Math.PI * 0.5);

    const conduitGlowMat = mats.mat_21_energyAuraRing.clone();
    conduitGlowMat.emissive.setHex(0x28d6e8);
    conduitGlowMat.emissiveIntensity = 0.80;
    conduitGlowMat.opacity = 0.92;

    const grooveShape = createRoundedRectShape(0.034, 0.62, 0.014);
    const grooveGeo = new THREE.ExtrudeGeometry(grooveShape, { depth: 0.022, bevelEnabled: false });
    grooveGeo.rotateX(-Math.PI * 0.5);

    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4; // 八花形ピークに飾り鋲、谷筋に導溝またはピーク筋に整列
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);

      const boss = new THREE.Mesh(bossGeo, mats.mat_13_metalBronze);
      boss.position.set(ca * 1.155, 0.255, sa * 1.155);
      boss.castShadow = true;
      root.add(boss);

      const grooveAng = ang + Math.PI / 8;
      const gca = Math.cos(grooveAng);
      const gsa = Math.sin(grooveAng);
      const ribPivot = new THREE.Group();
      ribPivot.position.set(gca * 0.76, 0.34, gsa * 0.76);
      ribPivot.rotation.y = -grooveAng + Math.PI * 0.5;
      ribPivot.rotation.x = 0.23;

      const ribMesh = new THREE.Mesh(ribGeo, mats.mat_13_metalBronze);
      ribMesh.castShadow = true;
      ribPivot.add(ribMesh);

      const grooveMesh = new THREE.Mesh(grooveGeo, conduitGlowMat);
      grooveMesh.position.y = 0.021;
      ribPivot.add(grooveMesh);

      root.add(ribPivot);
    }

    // 6. 中央の黄金蓮華座ベゼル（外径 0.42m）＋多面体カットチャクラ宝玉（半径 0.32m、2.2s呼吸発光）
    const bezelPts = [
      new THREE.Vector2(0.0, 0.38),
      new THREE.Vector2(0.42, 0.38),
      new THREE.Vector2(0.435, 0.44),
      new THREE.Vector2(0.365, 0.495),
      new THREE.Vector2(0.315, 0.48),
      new THREE.Vector2(0.295, 0.415),
      new THREE.Vector2(0.0, 0.415)
    ];
    const lotusBezel = new THREE.Mesh(new THREE.LatheGeometry(bezelPts, 36), mats.mat_13_metalBronze);
    lotusBezel.castShadow = true;
    root.add(lotusBezel);

    const clawShape = createStarShape(8, 0.42, 0.33);
    const clawGeo = new THREE.ExtrudeGeometry(clawShape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.014,
      bevelSegments: 2
    });
    clawGeo.rotateX(-Math.PI * 0.5);
    const lotusClaw = new THREE.Mesh(clawGeo, mats.mat_15_metalGold);
    lotusClaw.position.y = 0.46;
    root.add(lotusClaw);

    const gemCoreMat = mats.mat_20_energyOrbCore.clone();
    const coreGem = new THREE.Mesh(new THREE.IcosahedronGeometry(0.30, 1), gemCoreMat);
    coreGem.scale.set(1.0, 0.64, 1.0);
    coreGem.position.y = 0.50;
    root.add(coreGem);

    const gemFacetShell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.325, 1),
      mats.mat_32_energyCrystalShell
    );
    gemFacetShell.scale.set(1.0, 0.68, 1.0);
    gemFacetShell.position.y = 0.505;
    root.add(gemFacetShell);

    // 7. 組紐巻きアーチグリップ（x = ±0.56m, y = 0.30..0.52m, z = +0.22..+0.62m）＋手前忍者の両手・手甲・袖カフス（z <= +0.84m）
    const tekkoShape = new THREE.Shape();
    tekkoShape.moveTo(-0.11, -0.13);
    tekkoShape.lineTo(0.11, -0.13);
    tekkoShape.lineTo(0.138, 0.03);
    tekkoShape.lineTo(0.085, 0.145);
    tekkoShape.lineTo(-0.085, 0.145);
    tekkoShape.lineTo(-0.138, 0.03);
    tekkoShape.closePath();
    const tekkoGeo = new THREE.ExtrudeGeometry(tekkoShape, {
      depth: 0.034,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.014,
      bevelSegments: 2
    });
    tekkoGeo.rotateX(-Math.PI * 0.5);

    const gripMountGeo = new THREE.CylinderGeometry(0.054, 0.068, 0.085, 18);

    for (let s = -1; s <= 1; s += 2) {
      const gx = s * 0.56;

      const handleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(gx - s * 0.035, 0.32, 0.22),
        new THREE.Vector3(gx, 0.47, 0.34),
        new THREE.Vector3(gx + s * 0.02, 0.47, 0.49),
        new THREE.Vector3(gx + s * 0.035, 0.30, 0.62)
      ]);
      const handleTube = new THREE.Mesh(
        new THREE.TubeGeometry(handleCurve, 20, 0.046, 12, false),
        mats.mat_03_darkTimber
      );
      handleTube.castShadow = true;
      root.add(handleTube);

      const mountFront = new THREE.Mesh(gripMountGeo, mats.mat_13_metalBronze);
      mountFront.position.set(gx - s * 0.035, 0.33, 0.22);
      const mountBack = new THREE.Mesh(gripMountGeo, mats.mat_13_metalBronze);
      mountBack.position.set(gx + s * 0.035, 0.31, 0.62);
      root.add(mountFront, mountBack);

      const handRig = new THREE.Group();
      handRig.position.set(gx + s * 0.02, 0.50, 0.45);
      handRig.rotation.set(0.20, -s * 0.16, -s * 0.12);
      handRig.scale.setScalar(1.18);

      // 4本指の節彫り付き握り塊
      const fingerGeos = [];
      for (let f = 0; f < 4; f++) {
        const fg = new THREE.ExtrudeGeometry(createRoundedRectShape(0.056, 0.185, 0.024), {
          depth: 0.115,
          bevelEnabled: true,
          bevelThickness: 0.016,
          bevelSize: 0.016,
          bevelSegments: 2
        });
        fg.rotateX(-Math.PI * 0.5);
        fg.translate(0, -0.055, -0.10 + f * 0.056);
        fingerGeos.push(fg);
      }
      const fingersMesh = new THREE.Mesh(mergeSimpleGeometries(fingerGeos), mats.mat_09_clothNinjaSkin);
      fingersMesh.castShadow = true;
      handRig.add(fingersMesh);

      const thumbCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-s * 0.095, 0.01, 0.05),
        new THREE.Vector3(-s * 0.135, -0.025, -0.02),
        new THREE.Vector3(-s * 0.085, -0.05, -0.09)
      ]);
      const thumbMesh = new THREE.Mesh(
        new THREE.TubeGeometry(thumbCurve, 12, 0.040, 10, false),
        mats.mat_09_clothNinjaSkin
      );
      handRig.add(thumbMesh);

      // 鍛造青銅手甲プレート＋黄金鋲
      const tekkoPlate = new THREE.Mesh(tekkoGeo, mats.mat_13_metalBronze);
      tekkoPlate.position.set(0, 0.062, 0.01);
      tekkoPlate.castShadow = true;
      handRig.add(tekkoPlate);

      const studPts = [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.024, 0),
        new THREE.Vector2(0.018, 0.016),
        new THREE.Vector2(0, 0.024)
      ];
      const studGeo = new THREE.LatheGeometry(studPts, 12);
      for (let r = -1; r <= 1; r += 2) {
        const stud = new THREE.Mesh(studGeo, mats.mat_15_metalGold);
        stud.position.set(r * 0.058, 0.108, 0.01);
        handRig.add(stud);
      }

      // 茜手首鉢巻（布皺チューブ）
      const wristWrap = new THREE.Mesh(
        new THREE.TorusGeometry(0.122, 0.042, 14, 28),
        mats.mat_08_clothCrimsonAccent
      );
      wristWrap.position.set(s * 0.018, 0.038, 0.16);
      wristWrap.rotation.y = s * 0.08;
      wristWrap.castShadow = true;
      handRig.add(wristWrap);

      // 浅葱立体前腕袖カフス（local z = +0.43 + 0.17 + 0.23 ≈ +0.83m <= +0.84m で円盾外径 1.30m 内に完全収容）
      const cuffPts = [
        new THREE.Vector2(0.118, 0.0),
        new THREE.Vector2(0.150, 0.09),
        new THREE.Vector2(0.182, 0.21),
        new THREE.Vector2(0.194, 0.27),
        new THREE.Vector2(0.162, 0.285),
        new THREE.Vector2(0.0, 0.275)
      ];
      const cuffGeo = new THREE.LatheGeometry(cuffPts, 26);
      cuffGeo.rotateX(Math.PI * 0.44);
      const sleeveCuff = new THREE.Mesh(cuffGeo, mats.mat_07_clothPlayerTeal);
      sleeveCuff.position.set(s * 0.024, 0.042, 0.168);
      sleeveCuff.rotation.y = s * 0.10;
      sleeveCuff.castShadow = true;
      handRig.add(sleeveCuff);

      root.add(handRig);
    }

    // 8. 3段階チャージ光輪＆パリイ衝撃波紋（1.30m 外径に合わせて拡大）
    const chargeRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(1.40, 0.056, 16, 60),
      mats.mat_21_energyAuraRing.clone()
    );
    chargeRingInner.rotation.x = Math.PI * 0.5;
    chargeRingInner.position.y = 0.26;
    chargeRingInner.visible = false;
    root.add(chargeRingInner);

    const chargeRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.70, 0.072, 16, 64),
      mats.mat_21_energyAuraRing.clone()
    );
    chargeRingOuter.rotation.x = Math.PI * 0.5;
    chargeRingOuter.position.y = 0.32;
    chargeRingOuter.visible = false;
    root.add(chargeRingOuter);

    const parryWaveMesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.48, 0.095, 16, 56),
      mats.mat_22_parryShockwave
    );
    parryWaveMesh.rotation.x = Math.PI * 0.5;
    parryWaveMesh.position.y = 0.28;
    parryWaveMesh.visible = false;
    root.add(parryWaveMesh);

    const paddleLight = new THREE.PointLight(0x38d8ff, 0.48 * pointLightScale, 7.6, pointLightDecay);
    paddleLight.position.set(0, 0.95, 0);
    root.add(paddleLight);

    // ストライカー直下の乗算 Contact AO（world y = 0.005 + 0.010 = 0.015m）
    addContactAOMesh(root, mats.mat_26_contactAO, 0, 0.010, 0.03, 2.98, 3.04, 0.90);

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
   * 3層立体構造チャクラ玉（Tier 1: 蒼氷光球 → Tier 2: 紅蓮彗星尾大玉 → Tier 3: 二重手裏剣光輪黄金特大球）
   */
  function buildEnergyOrb(scene, mats, pointLightScale, pointLightDecay) {
    const root = new THREE.Group();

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

    const seedMotes = [];
    const moteGeo = new THREE.OctahedronGeometry(0.082, 1);
    for (let m = 0; m < 3; m++) {
      const mote = new THREE.Mesh(moteGeo, meridianMat);
      meridianGroup.add(mote);
      seedMotes.push(mote);
    }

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

    const haloB = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.048, 14, 52), haloMat);
    haloB.rotation.x = Math.PI * 0.42;
    haloA.visible = false;
    haloB.visible = false;
    root.add(haloA, haloB);

    const orbLight = new THREE.PointLight(0x28c8ff, 1.45 * pointLightScale, 10.5, pointLightDecay);
    orbLight.position.set(0, 0.55, 0);
    root.add(orbLight);

    const aoMesh = addContactAOMesh(scene, mats.mat_26_contactAO, 0, 0.014, 0, 1.35, 1.35, 0.78);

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
   * 蓄積②：脱クローン2種分化の外周8基灯籠（開始時から種火常時点灯 base 0.30 → 蓄積点灯時 base 0.98）
   * - 四隅4基（`z = ±5.55m, x = ±5.85m`）：六角反り笠と猫足3本台座を持つ重厚な「雪見・春日形石灯籠」＋根元添え苔石
   * - 中腹4基（`z = ±1.85m, x = ±5.75m`）：欅四本柱木枠と鍛造青銅反り屋根を持つ背の高い「木枠青銅行灯灯籠」
   * - さらに敵陣ゴール両脇（`x = ±3.45m, z = -7.55m`）に相手忍者をドラマチックに照らす「朱塗り篝火台灯籠 2基」を新設
   */
  function buildDojoLanternsAndBraziers(scene, mats, pointLightScale, pointLightDecay) {
    const lanterns = [];
    const groundY = -0.46; // 白川砂庭園レベル

    // 共通：雫形の立体炎メッシュ
    const flamePts = [
      new THREE.Vector2(0.0, -0.11),
      new THREE.Vector2(0.092, -0.04),
      new THREE.Vector2(0.102, 0.04),
      new THREE.Vector2(0.048, 0.16),
      new THREE.Vector2(0.0, 0.26)
    ];
    const flameGeo = new THREE.LatheGeometry(flamePts, 16);

    // --- 種別A：四隅用の六角猫足・雪見春日形石灯籠ジオメトリ ---
    const hexBaseGeo = new THREE.CylinderGeometry(0.58, 0.66, 0.22, 6);
    const legCurvePts = [
      new THREE.Vector3(0.16, 0.62, 0),
      new THREE.Vector3(0.34, 0.38, 0),
      new THREE.Vector3(0.46, 0.08, 0)
    ];
    const catLegGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(legCurvePts), 12, 0.105, 8, false);
    const stoneShaftGeo = new THREE.CylinderGeometry(0.19, 0.23, 0.88, 6);
    const chudaiPts = [
      new THREE.Vector2(0.0, 1.38),
      new THREE.Vector2(0.24, 1.38),
      new THREE.Vector2(0.48, 1.54),
      new THREE.Vector2(0.45, 1.62),
      new THREE.Vector2(0.0, 1.62)
    ];
    const chudaiGeo = new THREE.LatheGeometry(chudaiPts, 6);
    const hexChamberGeo = new THREE.CylinderGeometry(0.29, 0.27, 0.66, 6);
    const stonePillarBarGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.68, 6);

    // 六角反り本瓦・石笠屋根
    const hexRoofPts = [
      new THREE.Vector2(0.0, 2.86),
      new THREE.Vector2(0.08, 2.78),
      new THREE.Vector2(0.06, 2.70),
      new THREE.Vector2(0.18, 2.58),
      new THREE.Vector2(0.44, 2.40),
      new THREE.Vector2(0.76, 2.28),
      new THREE.Vector2(0.70, 2.23),
      new THREE.Vector2(0.0, 2.23)
    ];
    const hexRoofGeo = new THREE.LatheGeometry(hexRoofPts, 6);

    const sideRockGeo = new THREE.IcosahedronGeometry(0.28, 1);
    sideRockGeo.scale(1.25, 0.62, 1.05);
    const srCols = new Float32Array(sideRockGeo.attributes.position.count * 3).fill(0.95);
    sideRockGeo.setAttribute('color', new THREE.BufferAttribute(srCols, 3));

    // --- 種別B：中腹用の欅四本柱・鍛造青銅反り屋根行灯灯籠ジオメトリ ---
    const andonPlinthGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(0.88, 0.88, 0.12), {
      depth: 0.26,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    andonPlinthGeo.rotateX(-Math.PI * 0.5);

    const andonPostGeo = new THREE.CylinderGeometry(0.044, 0.048, 2.22, 10);
    const andonCrossBarGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.58, 8);
    andonCrossBarGeo.rotateZ(Math.PI * 0.5);
    const andonChamberGeo = new THREE.CylinderGeometry(0.26, 0.25, 0.96, 8);

    const bronzeCapPts = [
      new THREE.Vector2(0.0, 2.98),
      new THREE.Vector2(0.075, 2.89),
      new THREE.Vector2(0.055, 2.81),
      new THREE.Vector2(0.19, 2.68),
      new THREE.Vector2(0.42, 2.52),
      new THREE.Vector2(0.66, 2.43),
      new THREE.Vector2(0.61, 2.39),
      new THREE.Vector2(0.0, 2.39)
    ];
    const bronzeCapGeo = new THREE.LatheGeometry(bronzeCapPts, 4); // 四注青銅反り屋根

    const rowsConfig = [
      { z: -5.55, xAbs: 5.85, kind: 'YUKIMI', scales: [1.05, 0.99], yaws: [0.16, -0.19] },
      { z: -1.85, xAbs: 5.75, kind: 'ANDON', scales: [1.02, 0.97], yaws: [-0.08, 0.09] },
      { z: 1.85, xAbs: 5.75, kind: 'ANDON', scales: [0.96, 1.03], yaws: [0.10, -0.07] },
      { z: 5.55, xAbs: 5.85, kind: 'YUKIMI', scales: [1.00, 1.07], yaws: [-0.15, 0.18] }
    ];

    let idx = 0;
    for (let row = 0; row < 4; row++) {
      const cfg = rowsConfig[row];
      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const side = sIdx === 0 ? -1 : 1;
        const lx = side * cfg.xAbs;
        const lz = cfg.z;
        const sc = cfg.scales[sIdx];
        const yaw = cfg.yaws[sIdx];

        const grp = new THREE.Group();
        grp.position.set(lx, groundY, lz);
        grp.rotation.y = yaw;
        grp.scale.setScalar(sc);

        let chamber;
        let flameY;

        if (cfg.kind === 'YUKIMI') {
          const baseDisc = new THREE.Mesh(hexBaseGeo, mats.mat_04_stoneMasonry);
          baseDisc.position.y = 0.08;
          baseDisc.castShadow = true;
          baseDisc.receiveShadow = true;
          grp.add(baseDisc);

          for (let leg = 0; leg < 3; leg++) {
            const legM = new THREE.Mesh(catLegGeo, mats.mat_04_stoneMasonry);
            legM.rotation.y = (leg * Math.PI * 2) / 3 + 0.3;
            legM.castShadow = true;
            grp.add(legM);
          }

          const shaft = new THREE.Mesh(stoneShaftGeo, mats.mat_04_stoneMasonry);
          shaft.position.y = 0.98;
          shaft.castShadow = true;
          grp.add(shaft);

          const chudai = new THREE.Mesh(chudaiGeo, mats.mat_04_stoneMasonry);
          chudai.castShadow = true;
          grp.add(chudai);

          chamber = new THREE.Mesh(hexChamberGeo, mats.mat_16_washiUnlit);
          chamber.position.y = 1.93;
          chamber.castShadow = true;
          grp.add(chamber);

          for (let m = 0; m < 6; m++) {
            const ma = (m * Math.PI) / 3;
            const bar = new THREE.Mesh(stonePillarBarGeo, mats.mat_04_stoneMasonry);
            bar.position.set(Math.cos(ma) * 0.31, 1.93, Math.sin(ma) * 0.31);
            grp.add(bar);
          }

          const roof = new THREE.Mesh(hexRoofGeo, mats.mat_37_kawaraTile);
          roof.castShadow = true;
          grp.add(roof);

          // 根元の添え苔石
          const companionRock = new THREE.Mesh(sideRockGeo, mats.mat_30_forestMossSoil);
          companionRock.position.set(side * 0.48, 0.10, 0.32);
          companionRock.rotation.y = row * 1.1;
          companionRock.castShadow = true;
          grp.add(companionRock);

          flameY = 1.92;
        } else {
          const plinth = new THREE.Mesh(andonPlinthGeo, mats.mat_04_stoneMasonry);
          plinth.position.y = -0.02;
          plinth.castShadow = true;
          plinth.receiveShadow = true;
          grp.add(plinth);

          for (let px = -1; px <= 1; px += 2) {
            for (let pz = -1; pz <= 1; pz += 2) {
              const post = new THREE.Mesh(andonPostGeo, mats.mat_03_darkTimber);
              post.position.set(px * 0.27, 1.32, pz * 0.27);
              post.castShadow = true;
              grp.add(post);
            }
          }

          const crossHeights = [0.68, 1.36, 2.34];
          for (let ch = 0; ch < crossHeights.length; ch++) {
            for (let sideBar = -1; sideBar <= 1; sideBar += 2) {
              const cbA = new THREE.Mesh(andonCrossBarGeo, mats.mat_03_darkTimber);
              cbA.position.set(0, crossHeights[ch], sideBar * 0.27);
              const cbB = new THREE.Mesh(andonCrossBarGeo, mats.mat_03_darkTimber);
              cbB.rotation.y = Math.PI * 0.5;
              cbB.position.set(sideBar * 0.27, crossHeights[ch], 0);
              grp.add(cbA, cbB);
            }
          }

          chamber = new THREE.Mesh(andonChamberGeo, mats.mat_16_washiUnlit);
          chamber.position.y = 1.86;
          chamber.castShadow = true;
          grp.add(chamber);

          const bCap = new THREE.Mesh(bronzeCapGeo, mats.mat_13_metalBronze);
          bCap.rotation.y = Math.PI * 0.25;
          bCap.castShadow = true;
          grp.add(bCap);

          const finial = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 12), mats.mat_15_metalGold);
          finial.position.y = 2.98;
          grp.add(finial);

          flameY = 1.84;
        }

        const flame = new THREE.Mesh(flameGeo, mats.mat_21_energyAuraRing);
        flame.position.y = flameY;
        flame.scale.setScalar(0.76);
        grp.add(flame);

        // 開始時点から基準強度 0.30 で常時点灯し、周囲の白川砂・苔島・切石を暖かく照らし出す
        const light = new THREE.PointLight(0xff983c, 0.30 * pointLightScale, 8.6, pointLightDecay);
        light.position.set(0, flameY + 0.06, 0);
        grp.add(light);

        addContactAOMesh(scene, mats.mat_26_contactAO, lx, groundY + 0.014, lz, 1.85 * sc, 1.85 * sc, 0.90);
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

    // --- 新設：敵陣ゴール両脇（x = ±3.45m, z = -7.55m）の朱塗り篝火台灯籠 2基 ---
    const braziers = [];
    const brazierBasketPts = [
      new THREE.Vector2(0.0, 1.48),
      new THREE.Vector2(0.24, 1.50),
      new THREE.Vector2(0.44, 1.72),
      new THREE.Vector2(0.48, 1.88),
      new THREE.Vector2(0.40, 1.88),
      new THREE.Vector2(0.22, 1.60),
      new THREE.Vector2(0.0, 1.58)
    ];
    const brazierBasketGeo = new THREE.LatheGeometry(brazierBasketPts, 10);
    const brazierLegGeo = new THREE.CylinderGeometry(0.048, 0.062, 1.58, 12);

    for (let side = -1; side <= 1; side += 2) {
      const bx = side * 3.45;
      const bz = -7.55;
      const bGrp = new THREE.Group();
      // コート石垣土台上面（y = -0.14m）に設置
      bGrp.position.set(bx, -0.14, bz);

      const basePad = new THREE.Mesh(
        new THREE.CylinderGeometry(0.44, 0.50, 0.14, 12),
        mats.mat_04_stoneMasonry
      );
      basePad.position.y = 0.07;
      basePad.castShadow = true;
      bGrp.add(basePad);

      // 朱漆塗り三脚支柱＋鍛造青銅箍（たが）リング
      for (let k = 0; k < 3; k++) {
        const ka = (k * Math.PI * 2) / 3 + (side > 0 ? 0.2 : -0.2);
        const leg = new THREE.Mesh(brazierLegGeo, mats.mat_31_urushiVermilion);
        leg.position.set(Math.cos(ka) * 0.20, 0.82, Math.sin(ka) * 0.20);
        leg.rotation.z = Math.cos(ka) * 0.13;
        leg.rotation.x = -Math.sin(ka) * 0.13;
        leg.castShadow = true;
        bGrp.add(leg);
      }

      const collarRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.21, 0.036, 10, 24),
        mats.mat_13_metalBronze
      );
      collarRing.rotation.x = Math.PI * 0.5;
      collarRing.position.y = 1.08;
      bGrp.add(collarRing);

      // 黒鉄の火籠（ひかご）＋3重の立体篝火炎
      const basket = new THREE.Mesh(brazierBasketGeo, mats.mat_14_metalDarkIron);
      basket.castShadow = true;
      bGrp.add(basket);

      const fireGroup = new THREE.Group();
      fireGroup.position.y = 1.84;
      const fireMat = mats.mat_21_energyAuraRing.clone();
      fireMat.color.setHex(0x6e2004);
      fireMat.emissive.setHex(0xff8e2e);
      fireMat.emissiveIntensity = 1.65;

      for (let f = 0; f < 3; f++) {
        const fl = new THREE.Mesh(flameGeo, fireMat);
        const fa = (f * Math.PI * 2) / 3;
        fl.position.set(Math.cos(fa) * 0.07, f === 0 ? 0.06 : 0.0, Math.sin(fa) * 0.07);
        fl.scale.setScalar(f === 0 ? 1.38 : 1.05);
        fireGroup.add(fl);
      }
      bGrp.add(fireGroup);

      // 相手忍者を左右斜め前から常時暖色で照らし出す篝火ライト
      const bLight = new THREE.PointLight(0xff9640, 0.56 * pointLightScale, 8.8, pointLightDecay);
      bLight.position.set(0, 2.05, 0.15);
      bGrp.add(bLight);

      addContactAOMesh(bGrp, mats.mat_26_contactAO, 0, 0.012, 0, 1.25, 1.25, 0.88);
      scene.add(bGrp);

      braziers.push({ fireGroup: fireGroup, light: bLight, phase: side > 0 ? 0.0 : 2.1 });
    }

    return { lanterns: lanterns, braziers: braziers };
  }

  /**
   * 蓄積①：6本の「忍者のぼり旗」掛け＋大鳥居冠木門（負スケール全廃・八稜鏡手裏剣メダリオン5基）
   */
  function buildBannerGallery(scene, mats) {
    const slots = [];
    const rackZ = -8.75;

    // 石垣張り出しテラス（y = -0.92m までしっかり根入れ）
    const terraceShape = createRoundedRectShape(11.4, 1.75, 0.30);
    const terraceGeo = new THREE.ExtrudeGeometry(terraceShape, {
      depth: 0.86,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 3
    });
    terraceGeo.rotateX(-Math.PI * 0.5);
    const terraceMesh = new THREE.Mesh(terraceGeo, mats.mat_04_stoneMasonry);
    terraceMesh.position.set(0, -0.92, rackZ);
    terraceMesh.castShadow = true;
    terraceMesh.receiveShadow = true;
    scene.add(terraceMesh);

    const stageShape = createRoundedRectShape(10.6, 1.28, 0.24);
    const stageGeo = new THREE.ExtrudeGeometry(stageShape, {
      depth: 0.42,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 4
    });
    stageGeo.rotateX(-Math.PI * 0.5);
    const galleryBase = new THREE.Mesh(stageGeo, mats.mat_03_darkTimber);
    galleryBase.position.set(0, 0.0, rackZ);
    galleryBase.castShadow = true;
    galleryBase.receiveShadow = true;
    scene.add(galleryBase);
    addContactAOMesh(scene, mats.mat_34_contactAORect, 0, -0.446, rackZ, 12.4, 2.3, 0.86);

    const hojuPts = [
      new THREE.Vector2(0.0, -0.08),
      new THREE.Vector2(0.085, -0.06),
      new THREE.Vector2(0.115, 0.02),
      new THREE.Vector2(0.075, 0.11),
      new THREE.Vector2(0.0, 0.19)
    ];
    const hojuGeo = new THREE.LatheGeometry(hojuPts, 20);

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
      slotRoot.position.set(sx, 0.46, rackZ);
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
      const tassel = new THREE.Mesh(new THREE.LatheGeometry(tasselPts, 16), mats.mat_08_clothCrimsonAccent);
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

    // 大鳥居・冠木門（z = -9.65m：遣水水堀の手前岸石台に亀腹礎石を深く据える）
    const gateGroup = new THREE.Group();
    gateGroup.position.set(0, 0, -9.65);
    scene.add(gateGroup);

    const kamebaraPts = [
      new THREE.Vector2(0.0, -0.94),
      new THREE.Vector2(0.82, -0.94),
      new THREE.Vector2(0.76, -0.22),
      new THREE.Vector2(0.64, 0.08),
      new THREE.Vector2(0.48, 0.24),
      new THREE.Vector2(0.0, 0.26)
    ];
    const kamebaraGeo = new THREE.LatheGeometry(kamebaraPts, 12);

    const nemakiPts = [
      new THREE.Vector2(0.38, 0.22),
      new THREE.Vector2(0.44, 0.24),
      new THREE.Vector2(0.43, 0.58),
      new THREE.Vector2(0.39, 0.64),
      new THREE.Vector2(0.42, 0.70),
      new THREE.Vector2(0.37, 0.74)
    ];
    const nemakiGeo = new THREE.LatheGeometry(nemakiPts, 28);

    const pillarPts = [];
    for (let k = 0; k <= 14; k++) {
      const t = k / 14;
      const entasis = Math.sin(t * Math.PI) * 0.024;
      const rad = lerp(0.39, 0.31, t) + entasis;
      pillarPts.push(new THREE.Vector2(rad, 0.22 + t * 5.26));
    }
    pillarPts.push(new THREE.Vector2(0.0, 5.48));
    const toriiPillarGeo = new THREE.LatheGeometry(pillarPts, 28);

    for (let s = -1; s <= 1; s += 2) {
      const px = s * 5.15;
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

      addContactAOMesh(gateGroup, mats.mat_26_contactAO, px, -0.445, 0, 2.05, 2.05, 0.86);
    }

    const shimakiCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-6.25, 5.28, 0),
      new THREE.Vector3(-3.0, 5.05, 0),
      new THREE.Vector3(0.0, 4.98, 0),
      new THREE.Vector3(3.0, 5.05, 0),
      new THREE.Vector3(6.25, 5.28, 0)
    ]);
    const shimakiBeam = new THREE.Mesh(
      new THREE.TubeGeometry(shimakiCurve, 32, 0.20, 14, false),
      mats.mat_03_darkTimber
    );
    shimakiBeam.castShadow = true;
    gateGroup.add(shimakiBeam);

    const beamCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-6.70, 5.58, 0),
      new THREE.Vector3(-3.1, 5.26, 0),
      new THREE.Vector3(0.0, 5.18, 0),
      new THREE.Vector3(3.1, 5.26, 0),
      new THREE.Vector3(6.70, 5.58, 0)
    ]);
    const topBeam = new THREE.Mesh(
      new THREE.TubeGeometry(beamCurve, 36, 0.27, 18, false),
      mats.mat_14_metalDarkIron
    );
    topBeam.castShadow = true;
    gateGroup.add(topBeam);

    const subBeamShape = createRoundedRectShape(11.7, 0.34, 0.08);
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

    // 左右の木鼻（負スケール scale.x = -1 を廃止し、正スケールの左右専用ジオメトリで法線裏返りをゼロにする）
    function createKibanaGeometry(dirSign) {
      const kShape = new THREE.Shape();
      if (dirSign > 0) {
        kShape.moveTo(0, -0.18);
        kShape.lineTo(0.68, -0.13);
        kShape.quadraticCurveTo(0.82, 0.0, 0.72, 0.19);
        kShape.lineTo(0, 0.18);
      } else {
        kShape.moveTo(0, 0.18);
        kShape.lineTo(-0.72, 0.19);
        kShape.quadraticCurveTo(-0.82, 0.0, -0.68, -0.13);
        kShape.lineTo(0, -0.18);
      }
      kShape.closePath();
      return new THREE.ExtrudeGeometry(kShape, {
        depth: 0.28,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2
      });
    }

    for (let s = -1; s <= 1; s += 2) {
      const kb = new THREE.Mesh(createKibanaGeometry(s), mats.mat_03_darkTimber);
      kb.position.set(s * 5.47, 4.38, -0.14);
      kb.castShadow = true;
      gateGroup.add(kb);

      const wedge = new THREE.Mesh(
        new THREE.ExtrudeGeometry(createRoundedRectShape(0.14, 0.46, 0.03), {
          depth: 0.42,
          bevelEnabled: true,
          bevelThickness: 0.015,
          bevelSize: 0.015,
          bevelSegments: 2
        }),
        mats.mat_13_metalBronze
      );
      wedge.position.set(s * 4.77, 4.38, -0.21);
      gateGroup.add(wedge);
    }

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
   * 節付き自然湾曲竹幹ジオメトリ
   */
  function createCurvedNodedBambooGeometry(height, baseRad, topRad, bendX, bendZ) {
    const radialSegs = 14;
    const nodeInterval = 0.84;
    const heightSegs = Math.max(24, Math.round(height / 0.28));
    const vertsPerRow = radialSegs + 1;
    const totalVerts = (heightSegs + 1) * vertsPerRow;

    const positions = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const indices = [];

    for (let iy = 0; iy <= heightSegs; iy++) {
      const t = iy / heightSegs;
      const y = t * height;

      const nodePhase = (y / nodeInterval) % 1;
      const distToNode = Math.min(nodePhase, 1 - nodePhase) * nodeInterval;
      const nodeBulge = Math.exp(-Math.pow(distToNode / 0.036, 2)) * 0.19;
      const internodeDip = -0.025 * Math.sin(nodePhase * Math.PI);

      const r = lerp(baseRad, topRad, Math.pow(t, 0.85)) * (1.0 + nodeBulge + internodeDip);

      const bendFactor = Math.pow(t, 1.92);
      const cx = bendX * bendFactor;
      const cz = bendZ * bendFactor;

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
   * しなる曲面クアッド6枚の笹葉枝房／紅葉枝房スプレイジオメトリ
   */
  function createFoliageSprayGeometry(scaleMul, droopMul) {
    const sm = scaleMul || 1.0;
    const dm = droopMul || 1.0;
    const blades = [];
    const configs = [
      { yaw: 0.0, pitch: 0.22, roll: 0.0, w: 1.05 * sm, l: 1.26 * sm, droop: 0.42 * dm, ox: 0.0, oy: 0.04, oz: 0.0 },
      { yaw: -0.54, pitch: 0.30, roll: -0.18, w: 0.96 * sm, l: 1.16 * sm, droop: 0.46 * dm, ox: -0.06, oy: 0.02, oz: 0.02 },
      { yaw: 0.54, pitch: 0.30, roll: 0.18, w: 0.96 * sm, l: 1.16 * sm, droop: 0.46 * dm, ox: 0.06, oy: 0.02, oz: 0.02 },
      { yaw: -1.02, pitch: 0.38, roll: -0.26, w: 0.86 * sm, l: 1.04 * sm, droop: 0.50 * dm, ox: -0.08, oy: -0.02, oz: -0.02 },
      { yaw: 1.02, pitch: 0.38, roll: 0.26, w: 0.86 * sm, l: 1.04 * sm, droop: 0.50 * dm, ox: 0.08, oy: -0.02, oz: -0.02 },
      { yaw: 0.12, pitch: -0.08, roll: 0.08, w: 0.92 * sm, l: 1.08 * sm, droop: 0.34 * dm, ox: 0.0, oy: 0.12, oz: 0.05 }
    ];

    const dummyMat = new THREE.Matrix4();
    const euler = new THREE.Euler();

    for (let b = 0; b < configs.length; b++) {
      const cfg = configs[b];
      const g = new THREE.PlaneGeometry(cfg.w, cfg.l, 3, 4);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const px = p.getX(i);
        const py = p.getY(i) + cfg.l * 0.5;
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
   * 統合標準 `THREE.Mesh` による環境群の構築（`インスタンシングメッシュ` 0箇所！）
   * - 脱クローン竹林（14株立ち・竹幹104本［根元暗緑AO〜上部青竹/若竹/古竹の頂点カラー勾配］・笹葉枝房285房・筍16本）
   * - イロハモミジ（紅葉樹3本：うねる古木幹と大枝＋鮮やかな茜〜黄金橙の葉房スプレイ）
   * - コート左右の立体杉苔島6箇所＋枯山水三尊石組＋御影石延段（のべだん）切石参道＋千鳥飛石＋木枠青銅鋲56個
   */
  function buildMergedGardenAndForest(scene, mats) {
    const dummy = new THREE.Object3D();
    const sandY = -0.46;
    const aoBatchItems = [];
    const aoPlaneGeo = new THREE.PlaneGeometry(1, 1);
    aoPlaneGeo.rotateX(-Math.PI * 0.5);

    function queueAO(x, y, z, sx, sz) {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(sx, 1, sz);
      dummy.updateMatrix();
      aoBatchItems.push({ geometry: aoPlaneGeo, matrix: dummy.matrix.clone() });
    }

    // 1. コート左右脇の白川砂に浮かぶ「杉苔の立体苔島 6箇所」
    const mossIslands = [
      { x: -8.35, z: 3.65, rx: 1.95, rz: 1.45, h: 0.30, rot: 0.28 },
      { x: -8.85, z: -3.25, rx: 2.25, rz: 1.65, h: 0.36, rot: -0.22 },
      { x: -11.8, z: -7.1, rx: 2.10, rz: 1.55, h: 0.34, rot: 0.42 },
      { x: 8.45, z: 3.35, rx: 2.05, rz: 1.50, h: 0.32, rot: -0.31 },
      { x: 8.95, z: -3.55, rx: 2.30, rz: 1.60, h: 0.37, rot: 0.24 },
      { x: 11.4, z: 7.4, rx: 1.90, rz: 1.40, h: 0.28, rot: -0.36 }
    ];

    const mossIslandItems = [];
    for (let mi = 0; mi < mossIslands.length; mi++) {
      const isl = mossIslands[mi];
      const mGeo = new THREE.SphereGeometry(1.0, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.52);
      const mp = mGeo.attributes.position;
      const mu = mGeo.attributes.uv;
      for (let v = 0; v < mp.count; v++) {
        const lx = mp.getX(v);
        const ly = mp.getY(v);
        const lz = mp.getZ(v);
        const ang = Math.atan2(lz, lx);
        const organic = 1.0 + 0.16 * Math.sin(ang * 3.0 + mi * 1.7) + 0.09 * Math.cos(ang * 5.0 - mi);
        const sx = lx * isl.rx * organic;
        const sz = lz * isl.rz * organic;
        const sy = Math.pow(Math.max(0, ly), 0.78) * isl.h - 0.03;
        mp.setXYZ(v, sx, sy, sz);
        // 築山とスケール感を合わせた自然UV
        mu.setXY(v, (isl.x + sx) / 180.0 + 0.5, (isl.z + sz) / 180.0 + 0.5);
      }
      mGeo.computeVertexNormals();
      dummy.position.set(isl.x, sandY, isl.z);
      dummy.rotation.set(0, isl.rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mossIslandItems.push({ geometry: mGeo, matrix: dummy.matrix.clone() });
      queueAO(isl.x, sandY + 0.012, isl.z, isl.rx * 2.35, isl.rz * 2.35);
    }
    const mossIslandsMesh = new THREE.Mesh(
      mergeTransformedGeometries(mossIslandItems, true),
      mats.mat_30_forestMossSoil
    );
    mossIslandsMesh.castShadow = true;
    mossIslandsMesh.receiveShadow = true;
    scene.add(mossIslandsMesh);

    // 2. 御影石の延段（のべだん）切石参道 ＆ 千鳥飛石 ＆ 枯山水三尊石組（すべて `mat_39_stoneMasonryVC` 統合メッシュ）
    const stoneVCItems = [];

    // 2a. 延段（ノミ切り御影石の方形切石組み合わせ：手前踏み段脇→コート左右外周→奥太鼓橋＆右潜り木戸門へ連絡）
    const nobedanSlabs = [
      // 左外周の延段切石列（灯籠列と苔島の間 x ≈ -6.95m）
      { x: -6.95, z: 6.95, w: 0.92, l: 1.35, rot: -0.18, tone: 1.06 },
      { x: -7.12, z: 5.45, w: 0.78, l: 1.28, rot: -0.05, tone: 0.98 },
      { x: -6.88, z: 3.98, w: 0.88, l: 1.42, rot: 0.02, tone: 1.04 },
      { x: -7.08, z: 2.42, w: 0.76, l: 1.30, rot: -0.03, tone: 0.94 },
      { x: -6.90, z: 0.88, w: 0.90, l: 1.38, rot: 0.01, tone: 1.08 },
      { x: -7.05, z: -0.68, w: 0.80, l: 1.32, rot: 0.03, tone: 0.96 },
      { x: -6.88, z: -2.24, w: 0.86, l: 1.40, rot: -0.02, tone: 1.03 },
      { x: -7.02, z: -3.82, w: 0.82, l: 1.34, rot: 0.04, tone: 0.97 },
      { x: -6.75, z: -5.38, w: 0.92, l: 1.36, rot: 0.14, tone: 1.05 },
      // 右外周の延段切石列（x ≈ +6.95m → 右奥手水鉢・木戸門アプローチへ分岐）
      { x: 6.95, z: 6.95, w: 0.90, l: 1.36, rot: 0.18, tone: 1.04 },
      { x: 7.10, z: 5.42, w: 0.80, l: 1.30, rot: 0.04, tone: 0.96 },
      { x: 6.88, z: 3.92, w: 0.88, l: 1.40, rot: -0.02, tone: 1.07 },
      { x: 7.06, z: 2.36, w: 0.78, l: 1.32, rot: 0.03, tone: 0.95 },
      { x: 6.90, z: 0.82, w: 0.92, l: 1.38, rot: -0.01, tone: 1.03 },
      { x: 7.04, z: -0.74, w: 0.82, l: 1.32, rot: -0.03, tone: 0.98 },
      { x: 6.88, z: -2.30, w: 0.86, l: 1.38, rot: 0.02, tone: 1.06 },
      { x: 7.02, z: -3.86, w: 0.80, l: 1.34, rot: -0.05, tone: 0.94 },
      { x: 6.80, z: -5.42, w: 0.90, l: 1.36, rot: -0.14, tone: 1.05 },
      // 太鼓橋北詰（z=-12.8）→ 本堂正面石段（z=-15.9）への本参道延段
      { x: 0.0, z: -13.35, w: 1.95, l: 1.05, rot: 0.0, tone: 1.06 },
      { x: -0.46, z: -14.48, w: 1.02, l: 1.06, rot: 0.0, tone: 0.97 },
      { x: 0.48, z: -14.48, w: 0.94, l: 1.06, rot: 0.0, tone: 1.08 },
      { x: 0.0, z: -15.55, w: 2.05, l: 0.98, rot: 0.0, tone: 1.03 }
    ];

    for (let ni = 0; ni < nobedanSlabs.length; ni++) {
      const nb = nobedanSlabs[ni];
      const slabGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(nb.w, nb.l, 0.05), {
        depth: 0.085,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.018,
        bevelSegments: 2
      });
      slabGeo.rotateX(-Math.PI * 0.5);
      dummy.position.set(nb.x, sandY - 0.03, nb.z);
      dummy.rotation.set(0, nb.rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      const t = nb.tone;
      stoneVCItems.push({
        geometry: slabGeo,
        matrix: dummy.matrix.clone(),
        color: new THREE.Color(0.92 * t, 0.91 * t, 0.93 * t)
      });
      queueAO(nb.x, sandY + 0.012, nb.z, nb.w + 0.34, nb.l + 0.34);
    }

    // 2b. 千鳥飛石（延段から太鼓橋・手水鉢・木戸門・苔島周りへ軽やかに繋がる自然平石 18個）
    const stepStonePts = [
      new THREE.Vector2(0.0, 0.085),
      new THREE.Vector2(0.38, 0.082),
      new THREE.Vector2(0.47, 0.052),
      new THREE.Vector2(0.49, 0.0),
      new THREE.Vector2(0.0, 0.0)
    ];
    const stepStoneGeo = new THREE.LatheGeometry(stepStonePts, 14);
    const spPos = stepStoneGeo.attributes.position;
    for (let i = 0; i < spPos.count; i++) {
      const vx = spPos.getX(i);
      const vy = spPos.getY(i);
      const vz = spPos.getZ(i);
      const n = 0.88 + 0.16 * Math.sin(vx * 6.2 + vz * 5.1);
      spPos.setXYZ(i, vx * n * 1.14, vy, vz * n * 0.94);
    }
    stepStoneGeo.computeVertexNormals();

    const steppingCoords = [
      // 左延段北端 → 太鼓橋南詰アプローチ
      { x: -6.15, z: -6.85, s: 1.04 },
      { x: -4.95, z: -7.75, s: 0.98 },
      { x: -3.45, z: -8.35, s: 1.02 },
      // 右延段北端 → 太鼓橋南詰アプローチ
      { x: 6.15, z: -6.85, s: 1.02 },
      { x: 4.90, z: -7.75, s: 0.96 },
      { x: 3.40, z: -8.35, s: 1.05 },
      // 太鼓橋北詰 → 右翼の手水鉢(9.1,-13.1)・潜り木戸門(11.6,-16.0)への露地飛石列
      { x: 1.95, z: -13.35, s: 0.98 },
      { x: 3.55, z: -13.65, s: 1.04 },
      { x: 5.25, z: -13.40, s: 0.95 },
      { x: 6.95, z: -13.55, s: 1.02 },
      { x: 8.25, z: -13.85, s: 0.96 },
      { x: 9.95, z: -14.45, s: 1.04 },
      { x: 11.15, z: -15.05, s: 1.08 },
      // 左翼隅櫓への飛石列
      { x: -2.15, z: -13.55, s: 0.96 },
      { x: -4.10, z: -14.10, s: 1.02 },
      { x: -6.20, z: -14.55, s: 0.94 },
      // 手前石段から左右延段への繋ぎ飛石
      { x: -5.45, z: 8.25, s: 1.05 },
      { x: 5.45, z: 8.25, s: 1.05 }
    ];

    for (let i = 0; i < steppingCoords.length; i++) {
      const st = steppingCoords[i];
      dummy.position.set(st.x, sandY - 0.01, st.z);
      dummy.rotation.set(0, i * 1.17, 0);
      dummy.scale.set(st.s, 1.0, st.s * 0.92);
      dummy.updateMatrix();
      const shade = 0.94 + (i % 3) * 0.07;
      stoneVCItems.push({
        geometry: stepStoneGeo,
        matrix: dummy.matrix.clone(),
        color: new THREE.Color(shade, shade * 0.99, shade * 1.02)
      });
      queueAO(st.x, sandY + 0.012, st.z, 1.26 * st.s, 1.16 * st.s);
    }

    // 2c. 苔島の上と竹株元に据えた枯山水「三尊石組」（主石＝立石＋脇石2個）および自然景石
    const tallStoneGeo = new THREE.IcosahedronGeometry(0.46, 2);
    const tsp = tallStoneGeo.attributes.position;
    for (let i = 0; i < tsp.count; i++) {
      const vx = tsp.getX(i);
      const vy = tsp.getY(i);
      const vz = tsp.getZ(i);
      const n = 0.80 + 0.24 * Math.sin(vx * 5.3 + vy * 3.9) * Math.cos(vz * 4.7);
      tsp.setXYZ(i, vx * n * 0.95, (vy + 0.24) * n * 1.48, vz * n * 0.88);
    }
    tallStoneGeo.computeVertexNormals();

    const lowRockGeo = new THREE.IcosahedronGeometry(0.42, 2);
    const lrp = lowRockGeo.attributes.position;
    for (let i = 0; i < lrp.count; i++) {
      const vx = lrp.getX(i);
      const vy = lrp.getY(i);
      const vz = lrp.getZ(i);
      const n = 0.82 + 0.22 * Math.sin(vx * 5.1 + vy * 3.7) * Math.cos(vz * 4.3);
      lrp.setXYZ(i, vx * n * 1.28, vy * n * 0.66, vz * n);
    }
    lowRockGeo.computeVertexNormals();

    // 6つの苔島それぞれに三尊石組（中央立石＋左右添え石）を非対称配置
    for (let mi = 0; mi < mossIslands.length; mi++) {
      const isl = mossIslands[mi];
      const baseTopY = sandY + isl.h * 0.68;

      // 主石（立石）
      dummy.position.set(isl.x - 0.15, baseTopY, isl.z);
      dummy.rotation.set(0.06, mi * 1.4, -0.05);
      dummy.scale.setScalar(0.95 + (mi % 3) * 0.16);
      dummy.updateMatrix();
      stoneVCItems.push({
        geometry: tallStoneGeo,
        matrix: dummy.matrix.clone(),
        color: new THREE.Color(0.84, 0.88, 0.86)
      });

      // 左右の脇石2個
      for (let w = -1; w <= 1; w += 2) {
        dummy.position.set(isl.x + w * 0.78, sandY + isl.h * 0.42, isl.z + w * 0.34);
        dummy.rotation.set(0, mi * 2.1 + w, 0);
        dummy.scale.setScalar(0.76 + (w > 0 ? 0.14 : 0.0));
        dummy.updateMatrix();
        stoneVCItems.push({
          geometry: lowRockGeo,
          matrix: dummy.matrix.clone(),
          color: new THREE.Color(0.78, 0.83, 0.80)
        });
      }
    }

    // 3. 脱クローン竹林（14株立ち・竹幹104本・笹葉枝房285房・筍16本）をすべて標準 `THREE.Mesh` 統合！
    const culmGeoTall = createCurvedNodedBambooGeometry(10.4, 0.084, 0.046, 0.78, 0.18);
    const culmGeoMed = createCurvedNodedBambooGeometry(7.4, 0.060, 0.033, 0.54, -0.14);
    const culmGeoLow = createCurvedNodedBambooGeometry(4.8, 0.043, 0.023, 0.36, 0.10);

    const clusters = [
      { cx: -9.1, cz: 8.6, spread: 0.75, count: 5, layer: 'FORE' },
      { cx: 9.2, cz: 8.7, spread: 0.75, count: 5, layer: 'FORE' },

      { cx: -15.6, cz: 3.4, spread: 1.15, count: 8, layer: 'MID' },
      { cx: -16.4, cz: -3.2, spread: 1.25, count: 9, layer: 'MID' },
      { cx: -15.4, cz: -9.8, spread: 1.10, count: 8, layer: 'MID' },
      { cx: -8.6, cz: -15.2, spread: 0.82, count: 6, layer: 'MID' },
      { cx: 8.9, cz: -15.4, spread: 1.02, count: 8, layer: 'MID' },
      { cx: 15.6, cz: -9.4, spread: 1.20, count: 9, layer: 'MID' },
      { cx: 16.5, cz: -2.6, spread: 1.20, count: 8, layer: 'MID' },
      { cx: 15.8, cz: 4.0, spread: 1.10, count: 7, layer: 'MID' },

      { cx: -23.5, cz: -14.8, spread: 1.45, count: 9, layer: 'FAR' },
      { cx: -17.6, cz: -25.2, spread: 1.40, count: 8, layer: 'FAR' },
      { cx: 15.8, cz: -23.8, spread: 1.45, count: 9, layer: 'FAR' },
      { cx: 24.2, cz: -13.5, spread: 1.40, count: 5, layer: 'FAR' }
    ]; // 合計 104本

    const bambooPalette = [
      new THREE.Color(0x326e3d),
      new THREE.Color(0x418546),
      new THREE.Color(0x6ab24a),
      new THREE.Color(0x559c44),
      new THREE.Color(0x88943e),
      new THREE.Color(0x748e3c)
    ];

    const culmMergeItems = [];
    const allCulms = [];
    const shootItems = [];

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

    let seedCounter = 1;
    for (let ci = 0; ci < clusters.length; ci++) {
      const cl = clusters[ci];
      for (let k = 0; k < cl.count; k++) {
        seedCounter++;
        const rLocal = (0.18 + Math.pow(hash1(seedCounter * 1.7), 0.75) * 0.82) * cl.spread;
        const aLocal = hash1(seedCounter * 3.1) * Math.PI * 2;
        const bx = cl.cx + Math.cos(aLocal) * rLocal;
        const bz = cl.cz + Math.sin(aLocal) * rLocal;
        const groundH = cl.layer === 'FORE' ? sandY : getTsukiyamaHeight(bx, bz);
        const by = groundH - 0.05;

        const outwardYaw = Math.atan2(bz + 2.0, bx) + (hash1(seedCounter * 5.3) - 0.5) * 1.15;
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

        const baseH = archetype === 'TALL' ? 10.4 : archetype === 'MED' ? 7.4 : 4.8;
        const cGeo = archetype === 'TALL' ? culmGeoTall : archetype === 'MED' ? culmGeoMed : culmGeoLow;
        const hScale = 0.86 + hash1(seedCounter * 13.7) * 0.28;
        const rScale = 0.88 + hash1(seedCounter * 17.1) * 0.26;
        const topCol = bambooPalette[(seedCounter + k) % bambooPalette.length].clone();
        if (cl.layer === 'FAR') topCol.multiplyScalar(0.72);
        else if (cl.layer === 'FORE') topCol.multiplyScalar(0.80);

        dummy.position.set(bx, by, bz);
        dummy.rotation.set(tiltX, outwardYaw, tiltZ, 'YXZ');
        dummy.scale.set(rScale, hScale, rScale);
        dummy.updateMatrix();

        // 根元暗緑AOから上部の鮮やかな青竹・若竹・古竹への頂点カラーグラデーション焼き込み
        const tr = topCol.r, tg = topCol.g, tb = topCol.b;
        culmMergeItems.push({
          geometry: cGeo,
          matrix: dummy.matrix.clone(),
          colorFn: function (_lx, ly, _lz, _wx, _wy, _wz, out) {
            const hNorm = clamp(ly / baseH, 0, 1);
            const rootAO = 0.36 + 0.64 * smoothstep(0.0, 0.24, hNorm);
            const crownLift = 1.0 + 0.14 * hNorm;
            out.r = tr * rootAO * crownLift;
            out.g = tg * rootAO * crownLift;
            out.b = tb * rootAO * crownLift;
          }
        });

        allCulms.push({
          x: bx,
          y: by,
          z: bz,
          yaw: outwardYaw,
          hScale: hScale,
          rScale: rScale,
          layer: cl.layer,
          archetype: archetype
        });

        const radAO = archetype === 'TALL' ? 0.92 : archetype === 'MED' ? 0.72 : 0.56;
        queueAO(bx, groundH + 0.014, bz, radAO, radAO);
      }

      // 株元の筍（合計16本）
      const shootsHere = ci < 2 || ci % 4 === 0 ? 1 : ci < 6 ? 2 : 1;
      for (let sh = 0; sh < shootsHere && shootItems.length < 16; sh++) {
        const sa = hash1((ci + 1) * 29.3 + sh * 7.1) * Math.PI * 2;
        const sr = 0.45 + hash1((ci + 1) * 31.7 + sh) * (cl.spread * 0.75);
        const sx = cl.cx + Math.cos(sa) * sr;
        const sz = cl.cz + Math.sin(sa) * sr;
        const sGround = cl.layer === 'FORE' ? sandY : getTsukiyamaHeight(sx, sz);
        const sc = 0.78 + hash1(ci * 19 + sh * 5) * 0.48;
        const tilt = (hash1(ci * 23 + sh) - 0.5) * 0.18;
        dummy.position.set(sx, sGround - 0.02, sz);
        dummy.rotation.set(tilt, sa, -tilt * 0.6);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        shootItems.push({ geometry: shootGeo, matrix: dummy.matrix.clone() });
        queueAO(sx, sGround + 0.014, sz, 0.62 * sc, 0.62 * sc);
      }

      // 株元の添え苔石
      for (let m = 0; m < 2; m++) {
        const ra = ci * 2.1 + m * 2.8;
        const rx = cl.cx + Math.cos(ra) * (cl.spread * 0.68);
        const rz = cl.cz + Math.sin(ra) * (cl.spread * 0.68);
        const ry = cl.layer === 'FORE' ? sandY : getTsukiyamaHeight(rx, rz);
        const rs = 0.76 + ((ci + m) % 4) * 0.18;
        dummy.position.set(rx, ry + 0.05, rz);
        dummy.rotation.set(0, (ci * 2 + m) * 1.37, 0);
        dummy.scale.setScalar(rs);
        dummy.updateMatrix();
        stoneVCItems.push({
          geometry: lowRockGeo,
          matrix: dummy.matrix.clone(),
          color: new THREE.Color(0.74, 0.80, 0.76)
        });
        queueAO(rx, ry + 0.014, rz, 1.32 * rs, 1.18 * rs);
      }
    }

    const bambooStalksMesh = new THREE.Mesh(
      mergeTransformedGeometries(culmMergeItems, true),
      mats.mat_18_bambooStalk
    );
    bambooStalksMesh.castShadow = true;
    bambooStalksMesh.receiveShadow = true;
    scene.add(bambooStalksMesh);

    const bambooShootsMesh = new THREE.Mesh(
      mergeTransformedGeometries(shootItems, false),
      mats.mat_35_takenokoHusk
    );
    bambooShootsMesh.castShadow = true;
    bambooShootsMesh.receiveShadow = true;
    scene.add(bambooShootsMesh);

    // 笹葉の枝房スプレイ 285房（標準 `THREE.Mesh` 統合）
    const bambooSprayGeo = createFoliageSprayGeometry(1.0, 1.0);
    const sprayMergeItems = [];
    for (let i = 0; i < allCulms.length; i++) {
      const c = allCulms[i];
      const baseH = c.archetype === 'TALL' ? 10.4 : c.archetype === 'MED' ? 7.4 : 4.8;
      const bX = c.archetype === 'TALL' ? 0.78 : c.archetype === 'MED' ? 0.54 : 0.36;
      const bZ = c.archetype === 'TALL' ? 0.18 : c.archetype === 'MED' ? -0.14 : 0.10;
      const sprayCount = c.layer === 'FORE' ? 2 : c.archetype === 'LOW' ? 2 : 3;

      for (let s = 0; s < sprayCount; s++) {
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

        let branchYaw = c.yaw + (s - 1) * 1.15 + (hash1(i * 17 + s * 7) - 0.5) * 0.7;
        if (c.layer === 'FORE') {
          branchYaw = c.x < 0 ? Math.PI + (s - 0.5) * 0.55 : (s - 0.5) * 0.55;
        }

        const sunLit = clamp((tNode - 0.45) * 1.4, 0, 1);
        const leafCol = new THREE.Color().setHSL(
          0.27 + (hash1(i * 23 + s) - 0.5) * 0.05,
          0.44 + sunLit * 0.16,
          c.layer === 'FAR' ? 0.28 + sunLit * 0.12 : c.layer === 'FORE' ? 0.30 + sunLit * 0.12 : 0.38 + sunLit * 0.22
        );

        dummy.position.set(wx, wy, wz);
        dummy.rotation.set(0.12 + (1 - tNode) * 0.22, branchYaw, 0, 'YXZ');
        dummy.scale.setScalar((0.86 + hash1(i * 29 + s * 13) * 0.38) * (c.archetype === 'LOW' ? 0.82 : 1.0));
        dummy.updateMatrix();
        sprayMergeItems.push({ geometry: bambooSprayGeo, matrix: dummy.matrix.clone(), color: leafCol });
      }
    }

    // 前景左右の低い笹下草も同マテリアル (`mat_19_bambooFoliage`) に頂点カラー付きで統合
    for (let side = -1; side <= 1; side += 2) {
      dummy.position.set(side * 6.55, sandY + 0.30, 8.75);
      dummy.rotation.set(0.24, side > 0 ? 0.35 : Math.PI - 0.35, 0, 'YXZ');
      dummy.scale.setScalar(0.56);
      dummy.updateMatrix();
      sprayMergeItems.push({
        geometry: bambooSprayGeo,
        matrix: dummy.matrix.clone(),
        color: new THREE.Color(0.58, 0.84, 0.42)
      });
    }

    const bambooFoliageMesh = new THREE.Mesh(
      mergeTransformedGeometries(sprayMergeItems, true),
      mats.mat_19_bambooFoliage
    );
    bambooFoliageMesh.castShadow = true;
    bambooFoliageMesh.receiveShadow = false;
    scene.add(bambooFoliageMesh);

    // 4. 中景の彩り：イロハモミジ（紅葉樹 3本、高さ 4.2〜5.6m：`(-9.6, -13.4)`, `(+10.4, -13.0)`, `(-14.6, -7.0)`）
    const mapleTrees = [
      { x: -9.6, z: -13.4, h: 4.9, leanX: 0.85, leanZ: 0.45, seed: 11 },
      { x: 10.4, z: -13.0, h: 5.4, leanX: -0.92, leanZ: 0.40, seed: 29 },
      { x: -14.6, z: -7.0, h: 4.3, leanX: 1.05, leanZ: 0.35, seed: 47 }
    ];

    const mapleTrunkGeos = [];
    const mapleFoliageItems = [];
    const momijiSprayGeo = createFoliageSprayGeometry(0.92, 0.72);
    const momijiTints = [
      new THREE.Color(0xff5a36), // 鮮朱
      new THREE.Color(0xe63826), // 茜紅
      new THREE.Color(0xff9c38), // 黄金橙
      new THREE.Color(0xd62b20)  // 深紅
    ];

    for (let ti = 0; ti < mapleTrees.length; ti++) {
      const mt = mapleTrees[ti];
      const baseGround = getCourtyardSignedDist(mt.x, mt.z) < 0 ? sandY : getTsukiyamaHeight(mt.x, mt.z);

      // うねる主幹
      const trunkCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(mt.x, baseGround - 0.12, mt.z),
        new THREE.Vector3(mt.x + mt.leanX * 0.28, baseGround + mt.h * 0.32, mt.z + mt.leanZ * 0.22),
        new THREE.Vector3(mt.x + mt.leanX * 0.68, baseGround + mt.h * 0.66, mt.z + mt.leanZ * 0.55),
        new THREE.Vector3(mt.x + mt.leanX, baseGround + mt.h * 0.92, mt.z + mt.leanZ * 0.85)
      ]);
      const trunkGeo = new THREE.TubeGeometry(trunkCurve, 18, 0.16, 10, false);
      // 上に行くほど先細り変形
      const tkp = trunkGeo.attributes.position;
      for (let v = 0; v < tkp.count; v++) {
        const ringIdx = Math.floor(v / 11);
        const t = ringIdx / 18;
        const cPt = trunkCurve.getPoint(t);
        const taper = lerp(1.18, 0.32, t);
        tkp.setXYZ(
          v,
          cPt.x + (tkp.getX(v) - cPt.x) * taper,
          cPt.y + (tkp.getY(v) - cPt.y) * taper,
          cPt.z + (tkp.getZ(v) - cPt.z) * taper
        );
      }
      trunkGeo.computeVertexNormals();
      mapleTrunkGeos.push(trunkGeo);

      // 4本の横張り枝と紅葉枝房クラスター
      for (let b = 0; b < 4; b++) {
        const bt = 0.46 + b * 0.14;
        const origin = trunkCurve.getPoint(bt);
        const bAng = (b * Math.PI * 2) / 4 + ti * 0.9;
        const bReach = 1.25 + (1 - bt) * 0.85;
        const midPt = new THREE.Vector3(
          origin.x + Math.cos(bAng) * bReach * 0.55,
          origin.y + 0.38,
          origin.z + Math.sin(bAng) * bReach * 0.55
        );
        const tipPt = new THREE.Vector3(
          origin.x + Math.cos(bAng) * bReach,
          origin.y + 0.52,
          origin.z + Math.sin(bAng) * bReach
        );
        const brGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([origin, midPt, tipPt]), 10, 0.055, 7, false);
        mapleTrunkGeos.push(brGeo);

        // 各枝に5〜6房の紅葉葉房を水平棚状に広げる
        for (let f = 0; f < 6; f++) {
          const ft = 0.42 + (f / 5) * 0.65;
          const anchor = new THREE.Vector3().lerpVectors(midPt, tipPt, Math.min(1, ft));
          const fa = bAng + (f - 2.5) * 0.58;
          const spreadR = 0.32 + (f % 2) * 0.34;
          dummy.position.set(
            anchor.x + Math.cos(fa) * spreadR,
            anchor.y + (f % 3) * 0.16,
            anchor.z + Math.sin(fa) * spreadR
          );
          dummy.rotation.set(0.16 + (f % 2) * 0.14, fa, (f % 2 === 0 ? 1 : -1) * 0.12, 'YXZ');
          dummy.scale.setScalar(0.92 + hash1(mt.seed + b * 7 + f) * 0.36);
          dummy.updateMatrix();
          mapleFoliageItems.push({
            geometry: momijiSprayGeo,
            matrix: dummy.matrix.clone(),
            color: momijiTints[(ti + b + f) % momijiTints.length]
          });
        }
      }

      queueAO(mt.x, baseGround + 0.014, mt.z, 2.1, 2.1);
    }

    const mapleTrunksMesh = new THREE.Mesh(mergeSimpleGeometries(mapleTrunkGeos), mats.mat_03_darkTimber);
    mapleTrunksMesh.castShadow = true;
    mapleTrunksMesh.receiveShadow = true;
    scene.add(mapleTrunksMesh);

    const mapleFoliageMesh = new THREE.Mesh(
      mergeTransformedGeometries(mapleFoliageItems, true),
      mats.mat_38_momijiFoliage
    );
    mapleFoliageMesh.castShadow = true;
    scene.add(mapleFoliageMesh);

    // 5. 石材VC統合メッシュ＆木枠レール青銅鋲56個統合メッシュ＆環境接地AO統合メッシュ
    const gardenStonesMesh = new THREE.Mesh(
      mergeTransformedGeometries(stoneVCItems, true),
      mats.mat_39_stoneMasonryVC
    );
    gardenStonesMesh.castShadow = true;
    gardenStonesMesh.receiveShadow = true;
    scene.add(gardenStonesMesh);

    const studPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.085, 0),
      new THREE.Vector2(0.07, 0.05),
      new THREE.Vector2(0, 0.075)
    ];
    const studBaseGeo = new THREE.LatheGeometry(studPts, 16);
    const studItems = [];
    for (let side = -1; side <= 1; side += 2) {
      for (let k = 0; k < 22; k++) {
        dummy.position.set(side * 4.82, 0.46, -7.35 + k * 0.7);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        studItems.push({ geometry: studBaseGeo, matrix: dummy.matrix.clone() });
      }
    }
    for (let end = -1; end <= 1; end += 2) {
      for (let b = -1; b <= 1; b += 2) {
        for (let m = 0; m < 3; m++) {
          dummy.position.set(b * (3.0 + m * 0.65), 0.46, end * 7.98);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          studItems.push({ geometry: studBaseGeo, matrix: dummy.matrix.clone() });
        }
      }
    }
    const studsMesh = new THREE.Mesh(mergeTransformedGeometries(studItems, false), mats.mat_13_metalBronze);
    scene.add(studsMesh);

    const envAOMesh = new THREE.Mesh(mergeTransformedGeometries(aoBatchItems, false), mats.mat_26_contactAO);
    envAOMesh.renderOrder = 1;
    scene.add(envAOMesh);
  }

  /**
   * 3層の遠景連山リング（単一標準 `THREE.Mesh` 統合＋麓フォグ色 `#24284a` から稜線への垂直頂点カラー勾配）
   * ＆ 本堂・隅櫓よりさらに奥の谷間（`z = -30..-41m, y = 0.25..1.45m`）のみに低く漂う夕靄（左上浮遊板を完全撤去）
   */
  function buildLayeredMountainsAndValleyMist(scene, mats) {
    const layers = [
      { radius: 44, minPeak: 3.9, maxPeak: 6.5, topCol: new THREE.Color(0x1b2d3a), seed: 1.1, freqA: 5, freqB: 11, freqC: 19 },
      { radius: 68, minPeak: 6.8, maxPeak: 10.2, topCol: new THREE.Color(0x273560), seed: 2.7, freqA: 4, freqB: 9, freqC: 17 },
      { radius: 98, minPeak: 9.4, maxPeak: 13.0, topCol: new THREE.Color(0x3a4274), seed: 4.3, freqA: 6, freqB: 13, freqC: 23 }
    ];
    const baseMistCol = new THREE.Color(0x24284a);
    const sunsetTint = new THREE.Color(0x6e3d4c);
    const identity = new THREE.Matrix4();
    const mountainItems = [];

    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const radialSegs = 96;
      const heightSegs = 5;
      const geo = new THREE.CylinderGeometry(L.radius, L.radius * 1.07, 1.0, radialSegs, heightSegs, true);
      const pos = geo.attributes.position;

      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i) + 0.5; // 0 (bottom) .. 1 (ridge)
        const vz = pos.getZ(i);
        const ang = Math.atan2(vz, vx);

        const w1 = Math.sin(ang * L.freqA + L.seed) * 0.5 + 0.5;
        const w2 = Math.cos(ang * L.freqB + L.seed * 2.1) * 0.5 + 0.5;
        const w3 = Math.sin(ang * L.freqC - L.seed * 1.4) * 0.5 + 0.5;
        const ridgeNorm = Math.pow(clamp(w1 * 0.50 + w2 * 0.32 + w3 * 0.18, 0, 1), li === 2 ? 1.25 : 0.95);
        const peakY = lerp(L.minPeak, L.maxPeak, ridgeNorm);
        const baseY = -1.6;

        const fold = (1.0 - Math.abs(vy - 0.55)) * (w2 - 0.5) * 2.4;
        pos.setXYZ(i, vx + Math.cos(ang) * fold, lerp(baseY, peakY, vy), vz + Math.sin(ang) * fold);
      }
      geo.computeVertexNormals();
      const mNorm = geo.attributes.normal;
      for (let ni = 0; ni < mNorm.count; ni++) {
        mNorm.setXYZ(ni, -mNorm.getX(ni), Math.abs(mNorm.getY(ni)) * 0.45 + 0.25, -mNorm.getZ(ni));
      }

      const tc = L.topCol;
      const maxH = L.maxPeak;
      mountainItems.push({
        geometry: geo,
        matrix: identity,
        colorFn: function (_lx, ly, lz, wx, _wy, _wz, out) {
          const hT = clamp((ly + 1.2) / (maxH + 1.2), 0, 1);
          const gradT = smoothstep(0.0, 0.85, hT);
          // 左奥の残照側稜線にほんのり茜色の空気遠近ハイライトを乗せる
          const westGlow = li >= 1 ? clamp((-wx / L.radius) * 0.5 + 0.3, 0, 1) * gradT * 0.22 : 0;
          out.r = lerp(baseMistCol.r, tc.r, gradT) + sunsetTint.r * westGlow;
          out.g = lerp(baseMistCol.g, tc.g, gradT) + sunsetTint.g * westGlow;
          out.b = lerp(baseMistCol.b, tc.b, gradT) + sunsetTint.b * westGlow;
        }
      });
    }

    const mountainsMesh = new THREE.Mesh(
      mergeTransformedGeometries(mountainItems, true),
      mats.mat_25_distantMountain
    );
    scene.add(mountainsMesh);

    // 遠景谷間（z = -31m, -39m, y = 0.75..1.15m）の地表近くのみに柔らかく漂う夕靄（左上中景 z=-17m の浮遊板は完全撤去！）
    const mistRibbons = [];
    const mistConfigs = [
      { x: 0.0, y: 0.85, z: -31.0, w: 38.0, h: 1.8, rotY: 0.02, phase: 0.8 },
      { x: 1.5, y: 1.15, z: -39.0, w: 46.0, h: 2.2, rotY: -0.03, phase: 2.9 }
    ];
    for (let i = 0; i < mistConfigs.length; i++) {
      const mc = mistConfigs[i];
      const mGeo = new THREE.PlaneGeometry(mc.w, mc.h, 16, 2);
      const mp = mGeo.attributes.position;
      for (let v = 0; v < mp.count; v++) {
        const px = mp.getX(v);
        mp.setZ(v, Math.sin((px / mc.w) * Math.PI * 2) * 1.2);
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
   * `NaN` を100%根絶した厚み `0.16m` の立体和風反り瓦屋根スラブ＋軒丸瓦フリンジ＋野地板・垂木（たるき）アセンブリ構築
   */
  function createThickCurvedRoofGeometry(width, depth, riseH, flare, thickness) {
    const segX = 20;
    const segZ = 14;
    const slabT = thickness || 0.16;
    const hw = Math.max(0.01, width * 0.5);
    const hd = Math.max(0.01, depth * 0.5);

    const cols = segX + 1;
    const rows = segZ + 1;
    const gridCount = cols * rows;
    const totalVerts = gridCount * 2 + (segX * 2 + segZ * 2) * 4;
    const positions = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const indices = [];

    function evalRoofY(px, pz) {
      const nx = clamp(Math.abs(px) / hw, 0.0, 1.0);
      const nz = clamp(Math.abs(pz) / hd, 0.0, 1.0);
      const hipMix = clamp(Math.max(nz, Math.max(0.0, (nx - 0.44) / 0.56)), 0.0, 1.0);
      const safeRemain = Math.max(0.0, 1.0 - hipMix);
      const concaveCurve = Math.pow(safeRemain, 1.55);
      const tileRib = Math.sin(px * 12.5) * 0.016 * (0.2 + hipMix * 0.8);
      const cornerLift = Math.pow(nx * nz, 2.2) * flare;
      return concaveCurve * riseH + cornerLift + tileRib;
    }

    // 上面 (0 .. gridCount-1) ＆ 下面 (gridCount .. 2*gridCount-1)
    for (let iz = 0; iz <= segZ; iz++) {
      const vz = iz / segZ;
      const pz = -hd + vz * depth;
      for (let ix = 0; ix <= segX; ix++) {
        const ux = ix / segX;
        const px = -hw + ux * width;
        const py = evalRoofY(px, pz);

        const topIdx = iz * cols + ix;
        positions[topIdx * 3] = px;
        positions[topIdx * 3 + 1] = py;
        positions[topIdx * 3 + 2] = pz;
        uvs[topIdx * 2] = ux * (width / 3.6);
        uvs[topIdx * 2 + 1] = vz * (depth / 2.4);

        const botIdx = gridCount + topIdx;
        positions[botIdx * 3] = px;
        positions[botIdx * 3 + 1] = py - slabT;
        positions[botIdx * 3 + 2] = pz;
        uvs[botIdx * 2] = ux;
        uvs[botIdx * 2 + 1] = vz;
      }
    }

    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iz * cols + ix;
        const b = a + cols;
        const c = b + 1;
        const d = a + 1;
        indices.push(a, b, d, b, c, d);

        const ba = gridCount + a;
        const bb = gridCount + b;
        const bc = gridCount + c;
        const bd = gridCount + d;
        indices.push(ba, bd, bb, bb, bd, bc);
      }
    }

    // 外周4辺の軒先小口厚み側面
    let sideCursor = gridCount * 2;
    function addEdgeQuad(t0, t1) {
      const b0 = gridCount + t0;
      const b1 = gridCount + t1;
      const baseV = sideCursor;
      const src = [t0, t1, b1, b0];
      for (let k = 0; k < 4; k++) {
        const s = src[k];
        positions[(baseV + k) * 3] = positions[s * 3];
        positions[(baseV + k) * 3 + 1] = positions[s * 3 + 1];
        positions[(baseV + k) * 3 + 2] = positions[s * 3 + 2];
        uvs[(baseV + k) * 2] = k === 1 || k === 2 ? 1 : 0;
        uvs[(baseV + k) * 2 + 1] = k < 2 ? 1 : 0;
      }
      indices.push(baseV, baseV + 2, baseV + 1, baseV, baseV + 3, baseV + 2);
      sideCursor += 4;
    }

    // 前縁 (iz = segZ), 右縁 (ix = segX), 後縁 (iz = 0), 左縁 (ix = 0)
    for (let ix = 0; ix < segX; ix++) addEdgeQuad(segZ * cols + ix, segZ * cols + ix + 1);
    for (let iz = segZ; iz > 0; iz--) addEdgeQuad(iz * cols + segX, (iz - 1) * cols + segX);
    for (let ix = segX; ix > 0; ix--) addEdgeQuad(ix, ix - 1);
    for (let iz = 0; iz < segZ; iz++) addEdgeQuad(iz * cols, (iz + 1) * cols);

    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  /**
   * 立体本瓦屋根＋軒先丸瓦列＋暗い軒裏野地板＆垂木（たるき）＋大棟・降り棟・鬼瓦を一括構築
   */
  function buildCompleteJapaneseRoof(mats, width, depth, riseH, flare, rafterCount) {
    const grp = new THREE.Group();
    const slabT = 0.16;

    const roofSlab = new THREE.Mesh(
      createThickCurvedRoofGeometry(width, depth, riseH, flare, slabT),
      mats.mat_37_kawaraTile
    );
    roofSlab.castShadow = true;
    roofSlab.receiveShadow = true;
    grp.add(roofSlab);

    // 軒裏の暗い野地板と垂木（たるき）列：軒下懐に本物の深い暗部（L < 0.05）と木組み立体感を生む
    const soffitW = width - 0.36;
    const soffitD = depth - 0.36;
    const soffitGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(soffitW, soffitD, 0.14), {
      depth: 0.10,
      bevelEnabled: false
    });
    soffitGeo.rotateX(-Math.PI * 0.5);
    const soffit = new THREE.Mesh(soffitGeo, mats.mat_03_darkTimber);
    soffit.position.y = -0.18;
    soffit.castShadow = true;
    grp.add(soffit);

    const rafters = [];
    const rCount = rafterCount || 16;
    const rafterLen = depth * 0.48;
    const rBaseGeo = new THREE.BoxGeometry(0.085, 0.095, rafterLen);
    const dummy = new THREE.Object3D();
    for (let sideZ = -1; sideZ <= 1; sideZ += 2) {
      for (let i = 0; i < rCount; i++) {
        const rx = -soffitW * 0.47 + (i / Math.max(1, rCount - 1)) * (soffitW * 0.94);
        dummy.position.set(rx, -0.17, sideZ * (depth * 0.25));
        dummy.rotation.set(sideZ * 0.14, 0, 0);
        dummy.updateMatrix();
        rafters.push({ geometry: rBaseGeo, matrix: dummy.matrix.clone() });
      }
    }
    const raftersMesh = new THREE.Mesh(mergeTransformedGeometries(rafters, false), mats.mat_03_darkTimber);
    raftersMesh.castShadow = true;
    grp.add(raftersMesh);

    // 軒先を縁取る丸瓦（軒丸瓦）フリンジ列
    const eaveTiles = [];
    const maruGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.28, 10);
    maruGeo.rotateX(Math.PI * 0.5);
    const tileCountX = Math.max(8, Math.round(width / 0.52));
    for (let sideZ = -1; sideZ <= 1; sideZ += 2) {
      for (let i = 0; i < tileCountX; i++) {
        const u = i / Math.max(1, tileCountX - 1);
        const tx = -width * 0.48 + u * width * 0.96;
        const nx = Math.abs(tx) / (width * 0.5);
        const lift = Math.pow(nx, 2.2) * flare;
        dummy.position.set(tx, 0.01 + lift, sideZ * (depth * 0.49));
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        eaveTiles.push({ geometry: maruGeo, matrix: dummy.matrix.clone() });
      }
    }
    const eaveFringeMesh = new THREE.Mesh(
      mergeTransformedGeometries(eaveTiles, false),
      mats.mat_37_kawaraTile
    );
    grp.add(eaveFringeMesh);

    // 四隅の降り棟（くだりむね）4本
    const hipRidgeItems = [];
    const hipStartX = width * 0.22;
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sz = -1; sz <= 1; sz += 2) {
        const p0 = new THREE.Vector3(sx * hipStartX, riseH * 0.92, 0);
        const pMid = new THREE.Vector3(sx * width * 0.36, riseH * 0.36, sz * depth * 0.27);
        const p1 = new THREE.Vector3(sx * width * 0.50, flare + 0.04, sz * depth * 0.50);
        const hGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([p0, pMid, p1]), 14, 0.085, 8, false);
        hipRidgeItems.push({ geometry: hGeo, matrix: new THREE.Matrix4() });
      }
    }
    const hipRidgesMesh = new THREE.Mesh(
      mergeTransformedGeometries(hipRidgeItems, false),
      mats.mat_37_kawaraTile
    );
    hipRidgesMesh.castShadow = true;
    grp.add(hipRidgesMesh);

    return grp;
  }

  /**
   * 中景の左右非対称・忍者道場境内建築群（`z = -9.4..-23.5m`）
   * - 石積みの遣水（やりみず）水堀（`z = -9.5..-12.6m`, 水面 `y = -0.52m`, 堀底 `y = -0.86m`）＋擬宝珠欄干付き反り太鼓橋
   * - 入母屋本瓦葺き本堂（`z = -19.2m`）：中央2面を明るく（組子欄間＋`0.95`）、両脇2面を落ち着かせた（`0.58`）障子4面＋千鳥破風軒下の丸提灯2基
   * - 左翼：白壁土塀から連なる二層の火の見隅櫓（`x = -12.5m, z = -22.5m`、石垣根入れ `y = -1.35m`＋無傷二層本瓦屋根＋足元常夜灯）
   * - 右翼（鏡像コピー排除）：白壁土塀の途中の本瓦屋根付き「潜り木戸門（`x = +11.6m, z = -16.0m`）」＋竹筧（かけひ）付き「石造り手水鉢（蹲踞 `x = +9.1m, z = -13.1m`）」
   */
  function buildMidgroundDojoArchitecture(scene, mats, pointLightScale, pointLightDecay) {
    const compound = new THREE.Group();
    scene.add(compound);

    // 1. 奥を東西に緩やかに蛇行する「石積み遣水（やりみず）水堀」（z ≈ -9.6..-12.6m, 水面 y=-0.52m, 堀底 y=-0.86m）
    const streamSpanX = 32.0;
    const streamSegX = 40;
    const streamWidthZ = 3.0;
    function streamCenterZ(x) {
      return -11.15 + Math.sin(x * 0.17) * 0.42;
    }

    function createCurvedRibbonGeo(halfWidth, yLevel, uvScaleX, uvScaleZ) {
      const g = new THREE.PlaneGeometry(streamSpanX, halfWidth * 2, streamSegX, 4);
      g.rotateX(-Math.PI * 0.5);
      const p = g.attributes.position;
      const uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) {
        const vx = p.getX(i);
        const vz = p.getZ(i) + streamCenterZ(vx);
        p.setXYZ(i, vx, yLevel, vz);
        uv.setXY(i, vx / uvScaleX, vz / uvScaleZ);
      }
      g.computeVertexNormals();
      return g;
    }

    // 堀底（濡れ濃紺灰の頂点カラー付き `mat_39_stoneMasonryVC`、`インスタンシングメッシュ` 不使用）
    const bedGeo = createCurvedRibbonGeo(streamWidthZ * 0.54, -0.86, 2.2, 2.2);
    const bedCount = bedGeo.attributes.position.count;
    const bedCols = new Float32Array(bedCount * 3);
    for (let i = 0; i < bedCount; i++) {
      bedCols[i * 3] = 0.11;
      bedCols[i * 3 + 1] = 0.16;
      bedCols[i * 3 + 2] = 0.24;
    }
    bedGeo.setAttribute('color', new THREE.BufferAttribute(bedCols, 3));
    const streamBedMesh = new THREE.Mesh(bedGeo, mats.mat_39_stoneMasonryVC);
    streamBedMesh.receiveShadow = true;
    compound.add(streamBedMesh);

    // 遣水水面（y = -0.52m）
    const streamWaterGeo = createCurvedRibbonGeo(streamWidthZ * 0.5, -0.52, 4.0, 2.5);
    const streamWaterMesh = new THREE.Mesh(streamWaterGeo, mats.mat_05_waterMoat);
    streamWaterMesh.receiveShadow = true;
    compound.add(streamWaterMesh);

    // 遣水南北両岸の石積み護岸縁石（y = -0.88..-0.38m）
    const bankItems = [];
    const bankBlockGeo = new THREE.BoxGeometry(0.86, 0.50, 0.34);
    const dummy = new THREE.Object3D();
    for (let bankSide = -1; bankSide <= 1; bankSide += 2) {
      for (let s = 0; s < streamSegX; s++) {
        const bx = -streamSpanX * 0.5 + (s + 0.5) * (streamSpanX / streamSegX);
        const bz = streamCenterZ(bx) + bankSide * (streamWidthZ * 0.5 + 0.14);
        const slope = Math.cos(bx * 0.17) * 0.17;
        dummy.position.set(bx, -0.63, bz);
        dummy.rotation.set(0, -Math.atan(slope), 0);
        dummy.updateMatrix();
        bankItems.push({ geometry: bankBlockGeo, matrix: dummy.matrix.clone() });
      }
    }
    const streamBanksMesh = new THREE.Mesh(
      mergeTransformedGeometries(bankItems, false),
      mats.mat_04_stoneMasonry
    );
    streamBanksMesh.castShadow = true;
    streamBanksMesh.receiveShadow = true;
    compound.add(streamBanksMesh);

    // 2. 擬宝珠欄干付き・石造りの反り太鼓橋（遣水水堀 z=-11.15m を跨ぐ）
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(0, 0, -11.15);
    compound.add(bridgeGroup);

    const archSpan = 3.5;
    const bridgeW = 2.95;
    const archShape = new THREE.Shape();
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const sz = (t - 0.5) * archSpan;
      const sy = -0.44 + Math.sin(t * Math.PI) * 0.88;
      if (i === 0) archShape.moveTo(sz, sy);
      else archShape.lineTo(sz, sy);
    }
    for (let i = 20; i >= 0; i--) {
      const t = i / 20;
      const sz = (t - 0.5) * archSpan;
      const sy = -0.84 + Math.sin(t * Math.PI) * 0.90;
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

    const railPts = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      railPts.push(new THREE.Vector3(0, 0.08 + Math.sin(t * Math.PI) * 0.86, (t - 0.5) * archSpan));
    }
    const bridgeRailGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 20, 0.068, 10, false);

    const bridgePostPts = [
      new THREE.Vector2(0, -0.52),
      new THREE.Vector2(0.14, -0.52),
      new THREE.Vector2(0.12, 0.24),
      new THREE.Vector2(0.155, 0.30),
      new THREE.Vector2(0.085, 0.42),
      new THREE.Vector2(0, 0.49)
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
    addContactAOMesh(bridgeGroup, mats.mat_34_contactAORect, 0, -0.445, 1.65, 3.6, 1.1, 0.82);
    addContactAOMesh(bridgeGroup, mats.mat_34_contactAORect, 0, -0.445, -1.65, 3.6, 1.1, 0.82);

    // 3. 入母屋本瓦葺き本堂（z = -19.2m）
    const hondoGroup = new THREE.Group();
    hondoGroup.position.set(0, 0, -19.2);
    compound.add(hondoGroup);

    const podiumGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(14.2, 5.5, 0.28), {
      depth: 0.76,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 3
    });
    podiumGeo.rotateX(-Math.PI * 0.5);
    const podium = new THREE.Mesh(podiumGeo, mats.mat_04_stoneMasonry);
    podium.position.y = -0.58;
    podium.castShadow = true;
    podium.receiveShadow = true;
    hondoGroup.add(podium);
    addContactAOMesh(hondoGroup, mats.mat_34_contactAORect, 0, -0.445, 0.1, 15.8, 7.0, 0.90);

    for (let st = 0; st < 3; st++) {
      const stepGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(3.5, 0.52, 0.06), {
        depth: 0.22,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 2
      });
      stepGeo.rotateX(-Math.PI * 0.5);
      const stepMesh = new THREE.Mesh(stepGeo, mats.mat_04_stoneMasonry);
      stepMesh.position.set(0, -0.48 + st * 0.22, 3.28 - st * 0.36);
      stepMesh.castShadow = true;
      stepMesh.receiveShadow = true;
      hondoGroup.add(stepMesh);
    }

    const verandaGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(13.5, 4.85, 0.16), {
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

    const hallBackGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(12.3, 3.4, 0.12), {
      depth: 3.15,
      bevelEnabled: false
    });
    hallBackGeo.rotateX(-Math.PI * 0.5);
    const hallBody = new THREE.Mesh(hallBackGeo, mats.mat_33_shikkuiPlaster);
    hallBody.position.set(0, 0.34, -0.15);
    hallBody.castShadow = true;
    hallBody.receiveShadow = true;
    hondoGroup.add(hallBody);

    const hondoPillarGeo = new THREE.CylinderGeometry(0.185, 0.215, 3.15, 20);
    for (let p = 0; p < 6; p++) {
      const px = -5.75 + p * 2.3;
      const col = new THREE.Mesh(hondoPillarGeo, mats.mat_03_darkTimber);
      col.position.set(px, 1.92, 1.62);
      col.castShadow = true;
      hondoGroup.add(col);
    }
    const lintel = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(12.7, 0.26, 0.04), { depth: 0.28, bevelEnabled: false }),
      mats.mat_03_darkTimber
    );
    lintel.position.set(0, 3.24, 1.48);
    hondoGroup.add(lintel);

    // 障子4面：中央2面を明るく（組子欄間＋暖色強度 0.95）、両脇2面を落ち着いた暖色（0.58）に変化
    const shojiMatCenter = mats.mat_17_washiLit.clone();
    shojiMatCenter.emissive.setHex(0xffa642);
    shojiMatCenter.emissiveIntensity = 0.95;

    const shojiMatSide = mats.mat_17_washiLit.clone();
    shojiMatSide.emissive.setHex(0xf08632);
    shojiMatSide.emissiveIntensity = 0.58;

    const shojiPanelGeo = new THREE.PlaneGeometry(1.96, 1.92);
    const wainscotGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(2.02, 0.64, 0.03), { depth: 0.08, bevelEnabled: false });
    const vBarGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.92, 6);
    const hBarGeo = new THREE.CylinderGeometry(0.016, 0.016, 1.96, 6);
    hBarGeo.rotateZ(Math.PI * 0.5);
    const diagBarGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.72, 6);

    const shojiCentersX = [-3.45, -1.15, 1.15, 3.45];
    for (let si = 0; si < 4; si++) {
      const isCenter = si === 1 || si === 2;
      const sx = shojiCentersX[si];
      const doorGrp = new THREE.Group();
      doorGrp.position.set(sx, 0, 1.56);

      const lowerBoard = new THREE.Mesh(wainscotGeo, mats.mat_03_darkTimber);
      lowerBoard.position.set(0, 0.68, -0.02);
      doorGrp.add(lowerBoard);

      const paper = new THREE.Mesh(shojiPanelGeo, isCenter ? shojiMatCenter : shojiMatSide);
      paper.position.set(0, 1.96, 0.02);
      doorGrp.add(paper);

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
      // 中央2面には菱組子（組子欄間）の装飾桟を追加
      if (isCenter) {
        for (let d = -1; d <= 1; d += 2) {
          const dBar = new THREE.Mesh(diagBarGeo, mats.mat_03_darkTimber);
          dBar.position.set(d * 0.46, 2.68, 0.048);
          dBar.rotation.z = d * 0.78;
          doorGrp.add(dBar);
        }
      }
      hondoGroup.add(doorGrp);
    }

    // 千鳥破風の軒下に吊るされた朱枠和紙の「丸提灯 2基」
    const chochinChamberGeo = new THREE.SphereGeometry(0.28, 20, 14);
    chochinChamberGeo.scale(1.0, 1.15, 1.0);
    const chochinCapGeo = new THREE.CylinderGeometry(0.16, 0.19, 0.08, 16);
    for (let side = -1; side <= 1; side += 2) {
      const chGrp = new THREE.Group();
      chGrp.position.set(side * 1.65, 2.96, 2.38);

      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.48, 6), mats.mat_03_darkTimber);
      cord.position.y = 0.46;
      const topRim = new THREE.Mesh(chochinCapGeo, mats.mat_31_urushiVermilion);
      topRim.position.y = 0.28;
      const botRim = new THREE.Mesh(chochinCapGeo, mats.mat_31_urushiVermilion);
      botRim.position.y = -0.28;
      const globe = new THREE.Mesh(chochinChamberGeo, shojiMatCenter);
      chGrp.add(cord, topRim, botRim, globe);
      hondoGroup.add(chGrp);
    }

    const shojiSpillLight = new THREE.PointLight(0xffa042, 0.62 * pointLightScale, 12.5, pointLightDecay);
    shojiSpillLight.position.set(0, 2.2, 2.75);
    hondoGroup.add(shojiSpillLight);

    // 本堂の立体本瓦大屋根（厚み0.16m＋丸瓦フリンジ＋野地板・垂木22列＋大棟・降り棟・鬼瓦、`NaN` 完全ゼロ！）
    const hondoRoof = buildCompleteJapaneseRoof(mats, 14.8, 6.6, 3.15, 0.38, 22);
    hondoRoof.position.set(0, 3.52, 0.05);
    hondoGroup.add(hondoRoof);

    const gableShape = new THREE.Shape();
    gableShape.moveTo(-1.35, 0);
    gableShape.lineTo(1.35, 0);
    gableShape.lineTo(0, 1.45);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.16, bevelEnabled: false });
    gableGeo.rotateY(Math.PI * 0.5);
    for (let s = -1; s <= 1; s += 2) {
      const gWall = new THREE.Mesh(gableGeo, mats.mat_33_shikkuiPlaster);
      gWall.position.set(s * 3.85, 5.10, 0.05);
      hondoGroup.add(gWall);
    }

    // 正面中央の千鳥破風（本瓦葺き `mat_37_kawaraTile`）＋黄金懸魚飾り
    const frontGableRoofShape = new THREE.Shape();
    frontGableRoofShape.moveTo(-2.40, 0);
    frontGableRoofShape.quadraticCurveTo(-1.1, 0.74, 0, 1.52);
    frontGableRoofShape.quadraticCurveTo(1.1, 0.74, 2.40, 0);
    frontGableRoofShape.lineTo(1.98, -0.18);
    frontGableRoofShape.lineTo(0, 1.14);
    frontGableRoofShape.lineTo(-1.98, -0.18);
    frontGableRoofShape.closePath();
    const frontGableMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(frontGableRoofShape, {
        depth: 1.60,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 2
      }),
      mats.mat_37_kawaraTile
    );
    frontGableMesh.position.set(0, 4.24, 1.05);
    frontGableMesh.castShadow = true;
    hondoGroup.add(frontGableMesh);

    const frontGablePlaster = new THREE.Mesh(
      new THREE.ExtrudeGeometry(gableShape, { depth: 0.12, bevelEnabled: false }),
      mats.mat_33_shikkuiPlaster
    );
    frontGablePlaster.scale.set(1.28, 0.78, 1);
    frontGablePlaster.position.set(0, 4.18, 2.45);
    hondoGroup.add(frontGablePlaster);

    const gegyo = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createStarShape(4, 0.28, 0.11), {
        depth: 0.06,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 2
      }),
      mats.mat_15_metalGold
    );
    gegyo.position.set(0, 4.92, 2.66);
    hondoGroup.add(gegyo);

    const ridgeBeam = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(8.7, 0.34, 0.08), {
        depth: 0.38,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 2
      }),
      mats.mat_37_kawaraTile
    );
    ridgeBeam.position.set(0, 6.64, -0.14);
    ridgeBeam.castShadow = true;
    hondoGroup.add(ridgeBeam);

    const onigawaraGeo = new THREE.ExtrudeGeometry(createEightLobedMirrorShape(0.38, 0.28), {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    onigawaraGeo.rotateY(Math.PI * 0.5);
    for (let s = -1; s <= 1; s += 2) {
      const oni = new THREE.Mesh(onigawaraGeo, mats.mat_13_metalBronze);
      oni.position.set(s * 4.38, 6.76, 0.05);
      oni.castShadow = true;
      hondoGroup.add(oni);
    }

    // 4. 白壁土塀セグメントビルダー（本瓦笠木 `mat_37_kawaraTile`・深根入れ石垣基礎 `y = -0.95m`）
    function buildEarthenWallSegment(len, x, z, rotY) {
      const wGrp = new THREE.Group();
      wGrp.position.set(x, 0, z);
      wGrp.rotation.y = rotY;

      const baseG = new THREE.ExtrudeGeometry(createRoundedRectShape(len, 0.54, 0.08), {
        depth: 1.22,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2
      });
      baseG.rotateX(-Math.PI * 0.5);
      const baseM = new THREE.Mesh(baseG, mats.mat_04_stoneMasonry);
      baseM.position.y = -0.96;
      baseM.castShadow = true;
      baseM.receiveShadow = true;
      wGrp.add(baseM);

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

      const copeShape = new THREE.Shape();
      copeShape.moveTo(-0.48, 0);
      copeShape.lineTo(0, 0.34);
      copeShape.lineTo(0.48, 0);
      copeShape.lineTo(0.40, -0.07);
      copeShape.lineTo(-0.40, -0.07);
      copeShape.closePath();
      const copeG = new THREE.ExtrudeGeometry(copeShape, {
        depth: len + 0.28,
        bevelEnabled: true,
        bevelThickness: 0.02,
        bevelSize: 0.02,
        bevelSegments: 2
      });
      copeG.rotateY(Math.PI * 0.5);
      copeG.translate(-(len + 0.28) * 0.5, 2.24, 0);
      const copeM = new THREE.Mesh(copeG, mats.mat_37_kawaraTile);
      copeM.castShadow = true;
      wGrp.add(copeM);

      addContactAOMesh(wGrp, mats.mat_34_contactAORect, 0, -0.445, 0, len + 0.9, 1.35, 0.84);
      compound.add(wGrp);
    }

    // 左翼：土塀2連 → 二層の火の見隅櫓
    buildEarthenWallSegment(5.2, -9.0, -17.0, 0.12);
    buildEarthenWallSegment(4.6, -13.4, -19.2, 0.56);

    // 右翼（非対称）：本堂脇袖塀 → 本瓦葺き「潜り木戸門」 → 外側袖塀
    buildEarthenWallSegment(3.4, 8.2, -16.8, -0.08);
    buildEarthenWallSegment(3.8, 15.0, -15.0, -0.34);

    // 5. 左翼：二層の火の見隅櫓（`x = -12.5m, z = -22.5m`）
    // 石垣基礎を `y = -1.35m` まで深く根入れ接地＋無傷の本瓦初層屋根＆二層本屋根＋足元常夜灯
    const turret = new THREE.Group();
    turret.position.set(-12.5, -0.45, -22.5);
    turret.rotation.y = 0.18;
    compound.add(turret);

    const turretBasePts = [
      new THREE.Vector2(0.0, -1.35),
      new THREE.Vector2(2.85, -1.35),
      new THREE.Vector2(2.50, -0.20),
      new THREE.Vector2(2.16, 0.95),
      new THREE.Vector2(1.92, 2.08),
      new THREE.Vector2(0.0, 2.08)
    ];
    const turretStone = new THREE.Mesh(new THREE.LatheGeometry(turretBasePts, 4), mats.mat_04_stoneMasonry);
    turretStone.rotation.y = Math.PI * 0.25;
    turretStone.castShadow = true;
    turretStone.receiveShadow = true;
    turret.add(turretStone);

    const turretGroundY = getTsukiyamaHeight(-12.5, -22.5);
    addContactAOMesh(turret, mats.mat_34_contactAORect, 0, turretGroundY + 0.47, 0, 5.2, 5.2, 0.88);

    const tFloor1Geo = new THREE.ExtrudeGeometry(createRoundedRectShape(2.68, 2.68, 0.08), {
      depth: 2.28,
      bevelEnabled: false
    });
    tFloor1Geo.rotateX(-Math.PI * 0.5);
    const tFloor1 = new THREE.Mesh(tFloor1Geo, mats.mat_33_shikkuiPlaster);
    tFloor1.position.y = 2.06;
    tFloor1.castShadow = true;
    turret.add(tFloor1);

    // 初層本瓦腰屋根（厚み・丸瓦・垂木付き、`NaN` ゼロ）
    const tRoof1 = buildCompleteJapaneseRoof(mats, 4.30, 4.30, 0.82, 0.20, 8);
    tRoof1.position.y = 4.26;
    turret.add(tRoof1);

    const tFloor2Geo = new THREE.ExtrudeGeometry(createRoundedRectShape(1.98, 1.98, 0.06), {
      depth: 1.72,
      bevelEnabled: false
    });
    tFloor2Geo.rotateX(-Math.PI * 0.5);
    const tFloor2 = new THREE.Mesh(tFloor2Geo, mats.mat_33_shikkuiPlaster);
    tFloor2.position.y = 4.86;
    tFloor2.castShadow = true;
    turret.add(tFloor2);

    const balustrade = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createHollowRoundedRectShape(2.48, 2.48, 0.08, 2.16, 2.16, 0.06), {
        depth: 0.34,
        bevelEnabled: false
      }).rotateX(-Math.PI * 0.5),
      mats.mat_03_darkTimber
    );
    balustrade.position.y = 4.90;
    turret.add(balustrade);

    const turretWin = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.68), shojiMatCenter);
    turretWin.position.set(0, 5.76, 1.01);
    turret.add(turretWin);
    for (let b = -2; b <= 2; b++) {
      const lattice = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.68, 6), mats.mat_03_darkTimber);
      lattice.position.set(b * 0.20, 5.76, 1.03);
      turret.add(lattice);
    }

    // 二層本瓦本屋根（以前は `NaN` で消失していた上層屋根を完全立体復元！）
    const tRoof2 = buildCompleteJapaneseRoof(mats, 3.60, 3.60, 1.24, 0.24, 7);
    tRoof2.position.y = 6.48;
    turret.add(tRoof2);

    const spirePts = [
      new THREE.Vector2(0.0, 7.66),
      new THREE.Vector2(0.22, 7.70),
      new THREE.Vector2(0.11, 7.86),
      new THREE.Vector2(0.15, 7.96),
      new THREE.Vector2(0.06, 8.12),
      new THREE.Vector2(0.0, 8.26)
    ];
    const turretSpire = new THREE.Mesh(new THREE.LatheGeometry(spirePts, 16), mats.mat_13_metalBronze);
    turret.add(turretSpire);

    // 隅櫓足元の暖色常夜灯（地上から連続した城郭石垣建築としてくっきり浮かび上がらせる）
    const turretFootLantern = new THREE.Group();
    const flX = -10.5;
    const flZ = -19.8;
    const flY = getTsukiyamaHeight(flX, flZ);
    turretFootLantern.position.set(flX, flY, flZ);
    const flPole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 1.15, 6), mats.mat_04_stoneMasonry);
    flPole.position.y = 0.55;
    const flBox = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.19, 0.44, 6), shojiMatCenter);
    flBox.position.y = 1.32;
    const flCap = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.28, 6), mats.mat_37_kawaraTile);
    flCap.position.y = 1.66;
    const flLight = new THREE.PointLight(0xff9c44, 0.28 * pointLightScale, 6.8, pointLightDecay);
    flLight.position.set(0, 1.36, 0.25);
    turretFootLantern.add(flPole, flBox, flCap, flLight);
    compound.add(turretFootLantern);

    // 6. 右翼（非対称）：本瓦屋根付き「潜り木戸門」（`x = +11.6m, z = -16.0m`）
    const kidoGate = new THREE.Group();
    kidoGate.position.set(11.6, 0, -16.0);
    kidoGate.rotation.y = -0.22;
    compound.add(kidoGate);

    const kidoPostGeo = new THREE.CylinderGeometry(0.16, 0.18, 3.35, 16);
    for (let s = -1; s <= 1; s += 2) {
      const kPlinth = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.30, 0.65, 8), mats.mat_04_stoneMasonry);
      kPlinth.position.set(s * 1.35, -0.58, 0);
      const kPost = new THREE.Mesh(kidoPostGeo, mats.mat_03_darkTimber);
      kPost.position.set(s * 1.35, 1.35, 0);
      kPost.castShadow = true;
      kidoGate.add(kPlinth, kPost);
    }

    const kidoBeam = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(3.25, 0.28, 0.05), { depth: 0.28, bevelEnabled: false }),
      mats.mat_03_darkTimber
    );
    kidoBeam.position.set(0, 2.68, -0.14);
    kidoGate.add(kidoBeam);

    // 板張りの両開き潜り木戸＋青銅八双金具＆乳金物鋲
    const doorLeafGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(1.18, 2.38, 0.03), {
      depth: 0.10,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2
    });
    const strapBandGeo = new THREE.BoxGeometry(0.95, 0.09, 0.14);
    for (let s = -1; s <= 1; s += 2) {
      const leaf = new THREE.Mesh(doorLeafGeo, mats.mat_03_darkTimber);
      leaf.position.set(s * 0.62, 1.05, -0.05);
      leaf.castShadow = true;
      kidoGate.add(leaf);

      for (let h = 0; h < 2; h++) {
        const band = new THREE.Mesh(strapBandGeo, mats.mat_13_metalBronze);
        band.position.set(s * 0.62, 0.55 + h * 1.15, 0.0);
        kidoGate.add(band);
      }
    }

    // 潜り木戸門の本瓦切妻・寄棟反り屋根
    const kidoRoof = buildCompleteJapaneseRoof(mats, 3.85, 2.15, 0.86, 0.20, 8);
    kidoRoof.position.set(0, 2.98, 0);
    kidoGate.add(kidoRoof);

    const kidoRidge = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(2.55, 0.22, 0.05), { depth: 0.24, bevelEnabled: false }),
      mats.mat_37_kawaraTile
    );
    kidoRidge.position.set(0, 3.82, -0.12);
    kidoGate.add(kidoRidge);
    addContactAOMesh(kidoGate, mats.mat_34_contactAORect, 0, -0.445, 0, 3.8, 1.6, 0.85);

    // 7. 右翼手前の風情：竹筧（かけひ）付き「石造り手水鉢（蹲踞 つくばい）」（`x = +9.1m, z = -13.1m`）
    const tsukubai = new THREE.Group();
    tsukubai.position.set(9.1, -0.46, -13.1);
    compound.add(tsukubai);

    const basinPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.46, 0.0),
      new THREE.Vector2(0.56, 0.28),
      new THREE.Vector2(0.52, 0.58),
      new THREE.Vector2(0.36, 0.60),
      new THREE.Vector2(0.33, 0.36),
      new THREE.Vector2(0.0, 0.36)
    ];
    const basinMesh = new THREE.Mesh(new THREE.LatheGeometry(basinPts, 14), mats.mat_04_stoneMasonry);
    basinMesh.castShadow = true;
    basinMesh.receiveShadow = true;
    tsukubai.add(basinMesh);

    const basinWater = new THREE.Mesh(new THREE.CircleGeometry(0.35, 18), mats.mat_05_waterMoat);
    basinWater.rotation.x = -Math.PI * 0.5;
    basinWater.position.y = 0.52;
    tsukubai.add(basinWater);

    // 青竹の筧（かけひ：立竹支柱＋注ぎ口横竹＋柄杓置き青竹2本、頂点カラー付きで `mat_18_bambooStalk` 使用）
    const kakehiItems = [];
    const vPipeGeo = new THREE.CylinderGeometry(0.055, 0.062, 1.12, 12);
    const hSpoutGeo = new THREE.CylinderGeometry(0.038, 0.042, 0.68, 12);
    const restStickGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.92, 10);

    dummy.position.set(0.48, 0.52, -0.34);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    kakehiItems.push({ geometry: vPipeGeo, matrix: dummy.matrix.clone(), color: new THREE.Color(0x63ad44) });

    dummy.position.set(0.24, 0.88, -0.18);
    dummy.rotation.set(0.22, -0.58, Math.PI * 0.44);
    dummy.updateMatrix();
    kakehiItems.push({ geometry: hSpoutGeo, matrix: dummy.matrix.clone(), color: new THREE.Color(0x70ba4c) });

    for (let r = -1; r <= 1; r += 2) {
      dummy.position.set(0, 0.60, r * 0.08);
      dummy.rotation.set(0, 0.2, Math.PI * 0.5);
      dummy.updateMatrix();
      kakehiItems.push({ geometry: restStickGeo, matrix: dummy.matrix.clone(), color: new THREE.Color(0x78c252) });
    }
    const kakehiMesh = new THREE.Mesh(mergeTransformedGeometries(kakehiItems, true), mats.mat_18_bambooStalk);
    kakehiMesh.castShadow = true;
    tsukubai.add(kakehiMesh);

    // 蹲踞を照らす小さな織部石灯籠
    const oribePole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.82, 6), mats.mat_04_stoneMasonry);
    oribePole.position.set(0.86, 0.38, 0.25);
    const oribeBox = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.28), shojiMatSide);
    oribeBox.position.set(0.86, 0.92, 0.25);
    const oribeCap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 4), mats.mat_37_kawaraTile);
    oribeCap.position.set(0.86, 1.18, 0.25);
    oribeCap.rotation.y = Math.PI * 0.25;
    const oribeLight = new THREE.PointLight(0xffa044, 0.24 * pointLightScale, 5.2, pointLightDecay);
    oribeLight.position.set(0.70, 0.95, 0.25);
    tsukubai.add(oribePole, oribeBox, oribeCap, oribeLight);

    addContactAOMesh(tsukubai, mats.mat_26_contactAO, 0.2, 0.014, 0, 2.2, 1.8, 0.86);
  }

  /**
   * ゴール受け敷居溝（`z = ±8.18m`, 深さ `-0.22m`）・正スケール回転L字隅金具・手前沓脱石段・前景置き行灯2基
   */
  function buildArenaArchitecturalTrimAndForeground(scene, mats, pointLightScale, pointLightDecay) {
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

    // 2. アリーナ四隅の鍛造青銅L字コーナー隅金具（負スケール scale.set(-sx,1,sz) を全廃し、90°回転のみで正スケール配置！）
    const lShape = new THREE.Shape();
    lShape.moveTo(0, 0);
    lShape.lineTo(0.84, 0);
    lShape.lineTo(0.84, 0.36);
    lShape.lineTo(0.36, 0.36);
    lShape.lineTo(0.36, 0.84);
    lShape.lineTo(0, 0.84);
    lShape.closePath();
    const cornerBracketGeo = new THREE.ExtrudeGeometry(lShape, {
      depth: 0.46,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    cornerBracketGeo.rotateX(-Math.PI * 0.5);
    // ローカル形状は原点(0,0,0)から +X (0..0.84), -Z (0..-0.84) に伸びる（南西隅 x<0, z>0 の内向きL字）
    const cornerConfigs = [
      { x: -5.08, z: 8.24, rotY: 0 },
      { x: 5.08, z: 8.24, rotY: Math.PI * 0.5 },
      { x: 5.08, z: -8.24, rotY: Math.PI },
      { x: -5.08, z: -8.24, rotY: -Math.PI * 0.5 }
    ];
    for (let c = 0; c < cornerConfigs.length; c++) {
      const cfg = cornerConfigs[c];
      const brk = new THREE.Mesh(cornerBracketGeo, mats.mat_13_metalBronze);
      brk.position.set(cfg.x, 0.005, cfg.z);
      brk.rotation.y = cfg.rotY;
      brk.castShadow = true;
      scene.add(brk);
    }

    // 3. 手前フレーミング：沓脱石段（z = +8.95m）＋左右苔景石＋低い「置き行灯 2基」（x = ±4.55m, z = +8.85m）
    const stepLandingGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(7.2, 0.92, 0.18), {
      depth: 0.26,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 3
    });
    stepLandingGeo.rotateX(-Math.PI * 0.5);
    const stepLanding = new THREE.Mesh(stepLandingGeo, mats.mat_04_stoneMasonry);
    stepLanding.position.set(0, -0.50, 8.95);
    stepLanding.castShadow = true;
    stepLanding.receiveShadow = true;
    scene.add(stepLanding);
    addContactAOMesh(scene, mats.mat_34_contactAORect, 0, -0.445, 9.0, 7.8, 1.35, 0.82);

    const foreRockGeo = new THREE.IcosahedronGeometry(0.48, 2);
    const frPos = foreRockGeo.attributes.position;
    for (let i = 0; i < frPos.count; i++) {
      const vx = frPos.getX(i);
      const vy = frPos.getY(i);
      const vz = frPos.getZ(i);
      const n = 0.82 + 0.20 * Math.sin(vx * 5.2 + vz * 4.4);
      frPos.setXYZ(i, vx * n * 1.35, vy * n * 0.54, vz * n * 1.05);
    }
    foreRockGeo.computeVertexNormals();
    const frCols = new Float32Array(frPos.count * 3).fill(0.94);
    foreRockGeo.setAttribute('color', new THREE.BufferAttribute(frCols, 3));

    const okiAndonMat = mats.mat_17_washiLit.clone();
    okiAndonMat.emissive.setHex(0xffa448);
    okiAndonMat.emissiveIntensity = 1.05;

    for (let side = -1; side <= 1; side += 2) {
      // 苔むした前景置石
      const fGrp = new THREE.Group();
      fGrp.position.set(side * 6.45, -0.46, 8.70);

      const mainStone = new THREE.Mesh(foreRockGeo, mats.mat_04_stoneMasonry);
      mainStone.position.y = 0.16;
      mainStone.rotation.y = side * 0.6;
      mainStone.castShadow = true;
      mainStone.receiveShadow = true;
      fGrp.add(mainStone);

      const subStone = new THREE.Mesh(foreRockGeo, mats.mat_30_forestMossSoil);
      subStone.scale.set(0.70, 0.65, 0.70);
      subStone.position.set(side * 0.45, 0.10, 0.24);
      subStone.castShadow = true;
      fGrp.add(subStone);

      addContactAOMesh(fGrp, mats.mat_26_contactAO, 0.1 * side, 0.014, 0.08, 1.85, 1.40, 0.88);
      scene.add(fGrp);

      // 足元と手前石段・白砂をほんのり照らす低い「置き行灯」（プレイ領域とレイキャストは100%クリア）
      const andonGrp = new THREE.Group();
      andonGrp.position.set(side * 4.55, -0.46, 8.88);
      andonGrp.rotation.y = -side * 0.22;

      const aBase = new THREE.Mesh(
        new THREE.ExtrudeGeometry(createRoundedRectShape(0.56, 0.56, 0.06), { depth: 0.08, bevelEnabled: false }).rotateX(-Math.PI * 0.5),
        mats.mat_03_darkTimber
      );
      const aPaper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.58, 0.42), okiAndonMat);
      aPaper.position.y = 0.37;
      for (let px = -1; px <= 1; px += 2) {
        for (let pz = -1; pz <= 1; pz += 2) {
          const aPost = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.66, 8), mats.mat_03_darkTimber);
          aPost.position.set(px * 0.22, 0.38, pz * 0.22);
          andonGrp.add(aPost);
        }
      }
      const aRoof = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.20, 4), mats.mat_13_metalBronze);
      aRoof.position.y = 0.76;
      aRoof.rotation.y = Math.PI * 0.25;
      const aLight = new THREE.PointLight(0xffa44c, 0.28 * pointLightScale, 5.8, pointLightDecay);
      aLight.position.set(0, 0.46, 0);
      andonGrp.add(aBase, aPaper, aRoof, aLight);
      addContactAOMesh(andonGrp, mats.mat_34_contactAORect, 0, 0.014, 0, 0.92, 0.92, 0.86);
      scene.add(andonGrp);
    }
  }

  /**
   * 形状分化パーティクルジオメトリ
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
   * 3Dワールド全体の初期化・構築
   */
  function createWorld(container) {
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    // 新旧 Three.js 版横断の照明・色空間定数
    const rev = parseInt(THREE.REVISION, 10) || 128;
    const IS_MODERN_THREE = rev >= 155;
    const LIGHT_PI = IS_MODERN_THREE ? Math.PI : 1.0;
    const POINT_LIGHT_DECAY = IS_MODERN_THREE ? 0 : 1.1;
    const POINT_LIGHT_SCALE = IS_MODERN_THREE ? LIGHT_PI * 0.82 : 1.0;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    } else if (THREE.sRGBEncoding) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }

    if (THREE.ACESFilmicToneMapping) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
    }
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1026);
    scene.fog = new THREE.FogExp2(0x24284a, 0.0074);

    // プロシージャルIBL（PMREM環境マップ生成）
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    if (pmremGenerator.compileEquirectangularShader) {
      pmremGenerator.compileEquirectangularShader();
    }
    const iblSourceTex = createIBLCanvasTexture();
    const iblRenderTarget = pmremGenerator.fromEquirectangular(iblSourceTex);
    scene.environment = iblRenderTarget.texture;
    iblSourceTex.dispose();
    pmremGenerator.dispose();

    // カメラ基準値：(0, 7.35, 15.10) -> 注視点 (0, 1.18, 0.25), fov = 50°
    const camera = new THREE.PerspectiveCamera(50, width / height, 0.2, 260);
    camera.position.set(0, 7.35, 15.10);
    camera.lookAt(0, 1.18, 0.25);

    const textures = window.NinjaTextures.buildAllTextures();
    const mats = createMaterialRegistry(textures);

    // 1. 宵空グラデーション・夕雲・三日月天球ドーム
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(185, 48, 32), mats.mat_24_skyGradientDome);
    scene.add(skyDome);

    // 2. 統合3層連山リング＋遠景谷間のみの低い夕靄
    const mistRibbons = buildLayeredMountainsAndValleyMist(scene, mats);

    // 3. 外周を取り囲む立体的な杉苔・散り紅葉築山 PlaneGeometry(180, 180, 72, 72)
    const tsukiyamaGeo = new THREE.PlaneGeometry(180, 180, 72, 72);
    tsukiyamaGeo.rotateX(-Math.PI * 0.5);
    const tPos = tsukiyamaGeo.attributes.position;
    const tCols = new Float32Array(tPos.count * 3);
    for (let i = 0; i < tPos.count; i++) {
      const tx = tPos.getX(i);
      const tz = tPos.getZ(i);
      tPos.setY(i, getTsukiyamaHeight(tx, tz));
      // 竹林樹冠下の深い夜の暗部（L < 0.04）を外周築山に焼き込み、灯籠に照らされた中庭との劇的な明暗幅を作る
      const dCourt = getCourtyardSignedDist(tx, tz);
      const canopyShade = lerp(0.92, 0.13, smoothstep(0.5, 11.5, dCourt));
      tCols[i * 3] = canopyShade * 0.92;
      tCols[i * 3 + 1] = canopyShade;
      tCols[i * 3 + 2] = canopyShade * 0.96;
    }
    tsukiyamaGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
    tsukiyamaGeo.computeVertexNormals();
    const tsukiyamaMesh = new THREE.Mesh(tsukiyamaGeo, mats.mat_30_forestMossSoil);
    tsukiyamaMesh.receiveShadow = true;
    scene.add(tsukiyamaMesh);

    // 4. コート脇まで広がる明るい白川砂・枯山水庭園（y = -0.46m, 実寸 6.4m 周期シームレスUV＋有機頂点カラームラ）
    // 遣水水堀（z ≈ -11.15m, 幅3.0m）部分のみ自然に窪ませて堀底へ繋ぎ、コートすぐ横（|x| > 5.35m）は全て明るい白川砂にする
    const gravelW = 30.8;
    const gravelL = 27.6;
    const gravelCenterZ = -1.8;
    const gravelGeo = new THREE.PlaneGeometry(gravelW, gravelL, 48, 44);
    gravelGeo.rotateX(-Math.PI * 0.5);
    gravelGeo.translate(0, 0, gravelCenterZ);

    const gPos = gravelGeo.attributes.position;
    const gUv = gravelGeo.attributes.uv;
    const gColors = new Float32Array(gPos.count * 3);
    for (let i = 0; i < gPos.count; i++) {
      const gx = gPos.getX(i);
      const gz = gPos.getZ(i);

      // 遣水水堀（zCenter = -11.15 + sin(x*0.17)*0.42）の流路内だけ砂面を -0.92m へ沈めて水面と干渉させない
      const zStream = -11.15 + Math.sin(gx * 0.17) * 0.42;
      const dStream = Math.abs(gz - zStream);
      let gy = -0.46;
      if (dStream < 1.72) {
        gy = lerp(-0.92, -0.46, smoothstep(1.35, 1.72, dStream));
      }
      gPos.setY(i, gy);

      // 1リピート = 実寸 6.4m × 6.4m の大周期シームレスUV
      gUv.setXY(i, gx / 6.4, gz / 6.4);

      // 有機的な頂点カラー明暗ムラ（タイル反復感を完全に消し、灯籠周りをほんのり暖かく見せる）
      const macroMottle =
        0.94 +
        0.06 * Math.sin(gx * 0.31 + gz * 0.27) +
        0.04 * Math.cos(gx * 0.53 - gz * 0.41);
      const outerVignette = 1.0 - 0.14 * smoothstep(10.5, 15.2, Math.max(Math.abs(gx), Math.abs(gz - gravelCenterZ)));
      const shade = macroMottle * outerVignette;
      gColors[i * 3] = shade * 1.01;
      gColors[i * 3 + 1] = shade * 0.995;
      gColors[i * 3 + 2] = shade * 0.975;
    }
    gravelGeo.setAttribute('color', new THREE.BufferAttribute(gColors, 3));
    gravelGeo.computeVertexNormals();
    const gravelMesh = new THREE.Mesh(gravelGeo, mats.mat_02_karesansuiGravel);
    gravelMesh.receiveShadow = true;
    scene.add(gravelMesh);

    // 白川砂庭園と外周杉苔築山を区切る御影石「外周延石縁石」
    const outerCurbShape = createHollowRoundedRectShape(gravelW + 0.56, gravelL + 0.56, 2.95, gravelW - 0.1, gravelL - 0.1, 2.75);
    const outerCurbGeo = new THREE.ExtrudeGeometry(outerCurbShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2
    });
    outerCurbGeo.rotateX(-Math.PI * 0.5);
    const outerCurbMesh = new THREE.Mesh(outerCurbGeo, mats.mat_04_stoneMasonry);
    outerCurbMesh.position.set(0, -0.56, gravelCenterZ);
    outerCurbMesh.castShadow = true;
    outerCurbMesh.receiveShadow = true;
    scene.add(outerCurbMesh);

    // 5. コート直下の引き締まった城郭石垣土台（|x| <= 5.38m, |z| <= 8.58m, 上面 y = -0.14m, 根入れ y = -0.76m）
    // これによりコートのすぐ脇（|x| > 5.4m）に明るい白川砂・苔島・延段が見え、石灯籠の光が直接砂紋を照らす！
    const stoneBaseShape = createRoundedRectShape(10.76, 17.16, 0.56);
    const stoneBaseGeo = new THREE.ExtrudeGeometry(stoneBaseShape, {
      depth: 0.50,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 4
    });
    stoneBaseGeo.rotateX(-Math.PI * 0.5);
    const stoneFoundation = new THREE.Mesh(stoneBaseGeo, mats.mat_04_stoneMasonry);
    stoneFoundation.position.set(0, -0.70, 0);
    stoneFoundation.receiveShadow = true;
    stoneFoundation.castShadow = true;
    scene.add(stoneFoundation);
    addContactAOMesh(scene, mats.mat_34_contactAORect, 0, -0.446, 0, 12.2, 18.7, 0.88);

    // 6. 道場アリーナの檜縁甲板（上面が正確に y = 0.000m になるよう y = -0.17m に配置し、全 Contact AO を100%可視化！）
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
        fUv.setXY(i, (px - fBox.min.x) / fSpanX, (py - fBox.min.y) / fSpanY);
      } else {
        const perim = ((px + py) * 0.06) % 0.75;
        const uEdge = 0.015 + clamp((pz + 0.03) / 0.22, 0, 1) * 0.035;
        const vEdge = 0.12 + Math.abs(perim);
        fUv.setXY(i, uEdge, vEdge);
      }
    }
    floorGeo.rotateX(-Math.PI * 0.5);
    const arenaFloor = new THREE.Mesh(floorGeo, mats.mat_01_hinokiFloor);
    arenaFloor.position.y = -0.17;
    arenaFloor.receiveShadow = true;
    scene.add(arenaFloor);

    // ゴール敷居溝・正スケール隅金具・手前石段・置石・置き行灯2基
    buildArenaArchitecturalTrimAndForeground(scene, mats, POINT_LIGHT_SCALE, POINT_LIGHT_DECAY);

    // 床に彫り込まれた3重の発光円環紋様（蓄積②）
    const floorCrestRings = [];
    const crestRadii = [1.15, 1.85, 2.55];
    for (let c = 0; c < 3; c++) {
      const cMat = mats.mat_21_energyAuraRing.clone();
      cMat.opacity = 0.11;
      cMat.emissiveIntensity = 0.26;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(crestRadii[c], 0.032, 12, 56), cMat);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 0.016;
      scene.add(ring);
      floorCrestRings.push(ring);
    }

    // 面取り木枠バンパーレール＆青銅ゴールポスト＋乗算 Contact AO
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
      addContactAOMesh(scene, mats.mat_34_contactAORect, side * 4.80, 0.013, 0, 0.96, 16.5, 0.84);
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
        addContactAOMesh(scene, mats.mat_34_contactAORect, side * 3.75, 0.013, end * 7.98, 2.85, 0.96, 0.84);

        const goalPost = new THREE.Mesh(cornerPostGeo, mats.mat_13_metalBronze);
        goalPost.position.set(side * 2.62, 0, end * 7.98);
        goalPost.castShadow = true;
        scene.add(goalPost);
        addContactAOMesh(scene, mats.mat_26_contactAO, side * 2.62, 0.015, end * 7.98, 1.04, 1.04, 0.88);
      }
    }

    // 決着・不成立時に自陣床に浮かぶ「次ラリー召喚陣リング」
    const serveSummonGroup = new THREE.Group();
    serveSummonGroup.position.set(0, 0.025, 5.2);
    const summonOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.24, 0.06, 14, 48),
      mats.mat_23_serveSummonRing
    );
    summonOuter.rotation.x = Math.PI * 0.5;
    const summonInner = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.04, 14, 40),
      mats.mat_23_serveSummonRing
    );
    summonInner.rotation.x = Math.PI * 0.5;
    serveSummonGroup.add(summonOuter, summonInner);
    serveSummonGroup.visible = false;
    scene.add(serveSummonGroup);

    // 7. 光と影の再設計（前方3/4斜光キーライト＋寒色月光リム＋版横断正規化ステージ照明群）
    const hemiLight = new THREE.HemisphereLight(0x4e68b4, 0x22150d, 0.44 * LIGHT_PI);
    scene.add(hemiLight);

    // 前方左斜め上空からの3/4斜光キーライト（逆光黒潰れを完全解消！）
    const sunLight = new THREE.DirectionalLight(0xffc994, 1.36 * LIGHT_PI);
    sunLight.position.set(-13.5, 14.2, 10.5);
    sunLight.target.position.set(0, 0, -2.2);
    scene.add(sunLight.target);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 1.5;
    sunLight.shadow.camera.far = 64;
    sunLight.shadow.camera.left = -22;
    sunLight.shadow.camera.right = 22;
    sunLight.shadow.camera.top = 24;
    sunLight.shadow.camera.bottom = -20;
    sunLight.shadow.bias = -0.0003;
    if ('normalBias' in sunLight.shadow) {
      sunLight.shadow.normalBias = 0.02;
    }
    scene.add(sunLight);

    // 背後の寒色月光リムライト
    const rimLight = new THREE.DirectionalLight(0x6ca6ff, 0.76 * LIGHT_PI);
    rimLight.position.set(12.5, 9.5, -13.5);
    scene.add(rimLight);

    // コート中央暖色プール光・自陣ストライカー光・新設の敵陣相手忍者専用ステージ照明
    const dojoPoolLightCenter = new THREE.PointLight(
      0xffa454,
      0.56 * POINT_LIGHT_SCALE,
      18.5,
      POINT_LIGHT_DECAY
    );
    dojoPoolLightCenter.position.set(0, 5.2, 0.2);
    scene.add(dojoPoolLightCenter);

    const dojoPoolLightNear = new THREE.PointLight(
      0xffb066,
      0.48 * POINT_LIGHT_SCALE,
      11.5,
      POINT_LIGHT_DECAY
    );
    dojoPoolLightNear.position.set(0, 3.5, 5.6);
    scene.add(dojoPoolLightNear);

    const opponentStageLight = new THREE.PointLight(
      0xffb870,
      0.78 * POINT_LIGHT_SCALE,
      9.5,
      POINT_LIGHT_DECAY
    );
    opponentStageLight.position.set(0, 3.0, -4.8);
    scene.add(opponentStageLight);

    // 8. 中景非対称境内建築群＋統合メッシュ庭園・竹林・紅葉樹
    buildMidgroundDojoArchitecture(scene, mats, POINT_LIGHT_SCALE, POINT_LIGHT_DECAY);
    buildMergedGardenAndForest(scene, mats);

    // 9. 蓄積①・蓄積②（8基灯籠＋2基篝火台）・相手青忍者・大型ストライカー・3層チャクラ玉・変わり身丸太
    const bannerGallery = buildBannerGallery(scene, mats);
    const lanternSystem = buildDojoLanternsAndBraziers(scene, mats, POINT_LIGHT_SCALE, POINT_LIGHT_DECAY);
    const lanterns = lanternSystem.lanterns;
    const braziers = lanternSystem.braziers;

    const opponentNinja = buildComicalOpponentNinja(mats);
    opponentNinja.root.scale.setScalar(1.05);
    scene.add(opponentNinja.root);

    const opponentLog = buildSubstitutionLog(mats);
    scene.add(opponentLog);

    const playerLog = buildSubstitutionLog(mats);
    playerLog.position.set(0, 0, 5.95);
    scene.add(playerLog);

    const playerPaddle = buildPlayerPaddle(mats, POINT_LIGHT_SCALE, POINT_LIGHT_DECAY);
    scene.add(playerPaddle.root);

    const energyOrb = buildEnergyOrb(scene, mats, POINT_LIGHT_SCALE, POINT_LIGHT_DECAY);

    // 10. パーティクルプール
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

    // 動的透視投影カメラ状態（基準値：(0, 7.35, 15.10) -> (0, 1.18, 0.25), fov = 50°）
    const cameraRig = {
      x: 0,
      y: 7.35,
      z: 15.10,
      lookX: 0,
      lookY: 1.18,
      lookZ: 0.25,
      fov: 50,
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
      if (!hit) return { x: 0, z: 5.55 };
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
      cameraRig.impulseZ = clamp(cameraRig.impulseZ + dollyZ, -2.0, 1.6);
      cameraRig.shakeAmp = Math.max(cameraRig.shakeAmp, shake || 0);
    }

    /**
     * 毎フレームの3Dシーン同期・共鳴演出・動的透視カメラ更新
     */
    function syncWithState(state, dt, elapsedSec) {
      // 遣水水面の波紋スクロールと遠景谷間夕靄の緩やかな漂い
      textures.waterRipple.map.offset.x = elapsedSec * 0.025;
      textures.waterRipple.map.offset.y = elapsedSec * 0.014;
      textures.waterRipple.bumpMap.offset.x = -elapsedSec * 0.022;

      for (let m = 0; m < mistRibbons.length; m++) {
        const mr = mistRibbons[m];
        mr.mesh.position.x = mr.baseX + Math.sin(elapsedSec * 0.14 + mr.phase) * 1.5;
      }

      // 敵陣篝火台2基の炎揺らぎ
      for (let b = 0; b < braziers.length; b++) {
        const br = braziers[b];
        const bf = 0.94 + Math.sin(elapsedSec * 15.0 + br.phase) * 0.12;
        br.fireGroup.scale.set(bf, 0.92 + Math.cos(elapsedSec * 19.0 + br.phase) * 0.16, bf);
        br.fireGroup.rotation.y = elapsedSec * 1.8 + br.phase;
        br.light.intensity = 0.56 * bf * POINT_LIGHT_SCALE;
      }

      // 1. 自陣ストライカーと待機呼吸脈動（周期2.2s）・3段階チャージ光・パリイ波紋
      const pState = state.paddle;
      playerPaddle.root.visible = !pState.substitutionLogVisible;
      playerPaddle.root.position.set(pState.x, 0.005, pState.z);
      playerPaddle.root.rotation.z = clamp(-pState.vx * 0.013, -0.15, 0.15);
      playerPaddle.root.rotation.x = clamp(pState.vz * 0.009, -0.12, 0.12);

      playerPaddle.coreGem.rotation.y = elapsedSec * 1.6;
      playerPaddle.gemFacetShell.rotation.y = -elapsedSec * 1.1;

      const cStage = pState.chargeStage;
      const idleBreath = 0.5 + 0.5 * Math.sin((elapsedSec * Math.PI * 2) / 2.2);

      if (cStage === 0) {
        const breathInt = lerp(0.68, 0.98, idleBreath);
        playerPaddle.coreGem.material.color.setHex(0x0a4478);
        playerPaddle.coreGem.material.emissive.setHex(0x28c8f8);
        playerPaddle.coreGem.material.emissiveIntensity = breathInt;
        playerPaddle.conduitGlowMat.emissive.setHex(0x22b8e0);
        playerPaddle.conduitGlowMat.emissiveIntensity = lerp(0.42, 0.78, idleBreath);
        playerPaddle.chargeRingInner.visible = false;
        playerPaddle.chargeRingOuter.visible = false;
        playerPaddle.paddleLight.color.setHex(0x36c8f8);
        playerPaddle.paddleLight.intensity = lerp(0.38, 0.58, idleBreath) * POINT_LIGHT_SCALE;
      } else if (cStage === 1) {
        playerPaddle.coreGem.material.color.setHex(0x0c5888);
        playerPaddle.coreGem.material.emissive.setHex(0x46ecff);
        playerPaddle.coreGem.material.emissiveIntensity = 1.35;
        playerPaddle.conduitGlowMat.emissive.setHex(0x46ecff);
        playerPaddle.conduitGlowMat.emissiveIntensity = 1.15;
        playerPaddle.chargeRingInner.visible = false;
        playerPaddle.chargeRingOuter.visible = false;
        playerPaddle.paddleLight.color.setHex(0x46ecff);
        playerPaddle.paddleLight.intensity = 0.95 * POINT_LIGHT_SCALE;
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
        playerPaddle.paddleLight.intensity = 1.50 * POINT_LIGHT_SCALE;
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
        playerPaddle.paddleLight.intensity = 2.15 * POINT_LIGHT_SCALE;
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

      playerLog.visible = pState.substitutionLogVisible;
      if (playerLog.visible) {
        playerLog.position.set(0, 0, 5.95);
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

      // 2. 3層チャクラ玉
      const oState = state.orb;
      energyOrb.root.visible = oState.active;
      energyOrb.aoMesh.visible = oState.active;
      if (oState.active) {
        const r = oState.radius;
        const oy = r + 0.06 + Math.sin(elapsedSec * 11) * 0.028;
        energyOrb.root.position.set(oState.x, oy, oState.z);

        energyOrb.innerCoreGroup.scale.setScalar(r);
        energyOrb.innerCoreGroup.rotation.y += dt * (8.5 + oState.visualTier * 3.2);
        energyOrb.innerCoreGroup.rotation.x += dt * 4.4;

        energyOrb.crystalShell.scale.setScalar(r);
        energyOrb.crystalShell.rotation.y -= dt * 2.6;
        energyOrb.crystalShell.rotation.z += dt * 1.8;

        energyOrb.aoMesh.position.set(oState.x, 0.014, oState.z);
        energyOrb.aoMesh.scale.set(r * 3.3, 1, r * 3.3);

        const rimUni = mats.mat_32_energyCrystalShell.userData.rimUniforms;
        const chargeResonance = cStage;
        const spinBoost = 1.0 + chargeResonance * 0.78 + (oState.visualTier - 1) * 0.85;
        energyOrb.meridianGroup.rotation.y += dt * 3.2 * spinBoost;
        energyOrb.meridianGroup.rotation.z += dt * 1.9 * spinBoost;

        if (oState.visualTier === 1) {
          mats.mat_20_energyOrbCore.color.setHex(0x083d78);
          mats.mat_20_energyOrbCore.emissive.setHex(0x18c4ff);
          mats.mat_20_energyOrbCore.emissiveIntensity = 1.05;
          mats.mat_32_energyCrystalShell.color.setHex(0x093464);
          rimUni.uRimColor.value.setHex(chargeResonance >= 3 ? 0xffd638 : chargeResonance === 2 ? 0xff8a24 : 0x2ed8ff);
          rimUni.uRimStrength.value = 1.38 + chargeResonance * 0.16;

          energyOrb.orbLight.color.setHex(chargeResonance >= 2 ? 0xff9a38 : 0x28c8ff);
          energyOrb.orbLight.intensity = (1.35 + chargeResonance * 0.25) * POINT_LIGHT_SCALE;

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
          energyOrb.orbLight.intensity = 2.15 * POINT_LIGHT_SCALE;
          energyOrb.haloA.visible = false;
          energyOrb.haloB.visible = false;
        } else {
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
          energyOrb.orbLight.intensity = 2.85 * POINT_LIGHT_SCALE;
          energyOrb.haloA.visible = true;
          energyOrb.haloB.visible = true;
          energyOrb.haloA.scale.setScalar(r);
          energyOrb.haloB.scale.setScalar(r);
          energyOrb.haloA.rotation.x += dt * 8.5;
          energyOrb.haloA.rotation.z += dt * 7.2;
          energyOrb.haloB.rotation.y -= dt * 10.2;
          energyOrb.haloB.rotation.z += dt * 7.8;
        }

        const moteSpeed = 4.2 * spinBoost;
        const tiltRad = (34 * Math.PI) / 180;
        for (let m = 0; m < energyOrb.seedMotes.length; m++) {
          const mote = energyOrb.seedMotes[m];
          const a = elapsedSec * moteSpeed + (m * Math.PI * 2) / 3;
          const orbR = 1.07;
          mote.position.set(
            Math.cos(a) * orbR,
            Math.sin(a) * Math.sin(m % 2 === 0 ? tiltRad : -tiltRad) * orbR,
            Math.sin(a) * Math.cos(tiltRad) * orbR
          );
          mote.rotation.x = elapsedSec * 7.0 + m;
          mote.rotation.y = elapsedSec * 5.5;
          mote.scale.setScalar(1.0 + chargeResonance * 0.16);
        }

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

      // 3. 大型化した相手コミカル青忍者（全高 2.96m スケールに合わせた太眉・マフラー・走り連動）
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
        opponentNinja.bodyPivot.rotation.x = -1.16;
        opponentNinja.bodyPivot.position.y = 0.44;
        opponentNinja.bodyPivot.rotation.z = opp.state === 'DIZZY_DIVE' ? 0.42 : 0;
        opponentNinja.leftFoot.rotation.x = Math.sin(elapsedSec * 18) * 0.6;
        opponentNinja.rightFoot.rotation.x = -Math.sin(elapsedSec * 18) * 0.6;
        opponentNinja.leftEye.scale.set(1.24, 1.24, 1);
        opponentNinja.rightEye.scale.set(1.24, 1.24, 1);
        opponentNinja.leftBrow.rotation.z = 0.38;
        opponentNinja.rightBrow.rotation.z = -0.38;
        opponentNinja.leftBrow.position.y = 0.255;
        opponentNinja.rightBrow.position.y = 0.255;
      } else {
        const tremble = opp.state === 'CHARGING' ? Math.sin(elapsedSec * 46) * 0.06 : 0;
        opponentNinja.bodyPivot.position.set(tremble, Math.abs(runCycle) * 0.10, 0);
        opponentNinja.bodyPivot.rotation.x = opp.state === 'PUSHED_BACK' ? -0.32 : 0.08;
        opponentNinja.bodyPivot.rotation.z = clamp(-opp.vx * 0.045, -0.24, 0.24);
        opponentNinja.leftFoot.rotation.x = 0;
        opponentNinja.rightFoot.rotation.x = 0;
        opponentNinja.leftFoot.position.z = 0.08 + runCycle * 0.24;
        opponentNinja.rightFoot.position.z = 0.08 - runCycle * 0.24;
        opponentNinja.leftArm.rotation.x = -runCycle * 0.34;
        opponentNinja.rightArm.rotation.x = runCycle * 0.34;
        opponentNinja.leftEye.scale.set(1, opp.state === 'PARRY_STANCE' ? 0.74 : 1, 1);
        opponentNinja.rightEye.scale.set(1, opp.state === 'PARRY_STANCE' ? 0.74 : 1, 1);

        if (opp.state === 'PARRY_STANCE' || opp.state === 'PARRY_RETURN') {
          opponentNinja.leftBrow.rotation.z = -0.44;
          opponentNinja.rightBrow.rotation.z = 0.44;
          opponentNinja.leftBrow.position.y = 0.225;
          opponentNinja.rightBrow.position.y = 0.225;
        } else if (opp.state === 'CHARGING') {
          opponentNinja.leftBrow.rotation.z = -0.32;
          opponentNinja.rightBrow.rotation.z = 0.32;
          opponentNinja.leftBrow.position.y = 0.215;
          opponentNinja.rightBrow.position.y = 0.215;
        } else if (opp.state === 'PUSHED_BACK') {
          opponentNinja.leftBrow.rotation.z = 0.30;
          opponentNinja.rightBrow.rotation.z = -0.30;
          opponentNinja.leftBrow.position.y = 0.250;
          opponentNinja.rightBrow.position.y = 0.250;
        } else {
          opponentNinja.leftBrow.rotation.z = -0.18;
          opponentNinja.rightBrow.rotation.z = 0.18;
          opponentNinja.leftBrow.position.y = 0.235;
          opponentNinja.rightBrow.position.y = 0.235;
        }
      }

      opponentNinja.ribbonL.rotation.y = Math.sin(elapsedSec * 7.5) * 0.18;
      opponentNinja.ribbonR.rotation.y = -Math.cos(elapsedSec * 7.2) * 0.18;
      opponentNinja.scarfTailA.rotation.x = Math.sin(elapsedSec * 5.8) * 0.12;
      opponentNinja.scarfTailB.rotation.x = -Math.cos(elapsedSec * 6.2) * 0.12;

      if (opp.parryReady || opp.state === 'PARRY_RETURN') {
        opponentNinja.oppParryRing.visible = true;
        const pScale = 0.92 + Math.sin(elapsedSec * 12) * 0.08;
        opponentNinja.oppParryRing.scale.set(pScale, pScale, 1);
        opponentNinja.oppParryRing.material.opacity = 0.66;
        opponentNinja.oppParryRing.material.emissive.setHex(0xb458ff);
      } else {
        opponentNinja.oppParryRing.visible = false;
      }

      // 4. 蓄積①：6本ののぼり旗＆鳥居メダリオン5基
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

      // 5. 蓄積②：外周8基の灯籠（未点灯時も種火 0.30 で常時白川砂・苔島を照らし、点灯時に 0.98 へ倍増）＋床3重紋様
      const litCount = state.accumulationLight.litLanternCount;
      for (let i = 0; i < lanterns.length; i++) {
        const lan = lanterns[i];
        const isLit = i < litCount;
        lan.chamber.material = isLit ? mats.mat_17_washiLit : mats.mat_16_washiUnlit;
        lan.flame.visible = true;
        if (isLit) {
          const flicker = 0.94 + Math.sin(elapsedSec * 13 + i * 1.7) * 0.12;
          lan.flame.scale.set(1.20 * flicker, 1.32 * flicker, 1.20 * flicker);
          lan.light.intensity = 0.98 * flicker * POINT_LIGHT_SCALE;
        } else {
          const pilotFlicker = 0.95 + Math.sin(elapsedSec * 6.5 + i * 2.1) * 0.08;
          lan.flame.scale.setScalar(0.76 * pilotFlicker);
          lan.light.intensity = 0.30 * pilotFlicker * POINT_LIGHT_SCALE;
        }
      }

      const crestStage = state.accumulationLight.floorCrestStage;
      for (let c = 0; c < floorCrestRings.length; c++) {
        const active = c < crestStage;
        const rMat = floorCrestRings[c].material;
        rMat.opacity = lerp(rMat.opacity, active ? 0.80 : 0.11, dt * 6);
        rMat.emissiveIntensity = lerp(rMat.emissiveIntensity, active ? 1.45 : 0.26, dt * 6);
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
          p.mesh.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz);
          p.mesh.scale.setScalar(Math.max(0.06, ratio * 1.15));
        } else if (p.kind === 'CONFETTI') {
          p.rx += p.vrx * dt;
          p.ry += p.vry * dt;
          p.rz += p.vrz * dt;
          p.mesh.rotation.set(p.rx, p.ry, p.rz);
          p.mesh.scale.setScalar(1.0);
        } else {
          p.ry += p.vry * 0.25 * dt;
          p.mesh.rotation.set(0, p.ry, 0);
          p.mesh.scale.setScalar(Math.max(0.1, (1.85 - ratio) * 1.75));
        }
        p.mesh.material.opacity = ratio * 0.92;
      }

      // 7. 動的透視投影カメラ追従更新（基準 (0, 7.35, 15.10) -> (0, 1.18, 0.25), fov = 50°、最引き z=7.15 でも下端切れゼロ）
      cameraRig.impulseZ = lerp(cameraRig.impulseZ, 0, Math.min(1, dt * 4.5));
      cameraRig.shakeAmp = Math.max(0, cameraRig.shakeAmp - dt * 1.4);

      const chargeZoom = pState.chargeEnergy * 1.25;
      const pullDelta = pState.z - 5.55;
      const pullBackFactor = pullDelta > 0 ? pullDelta * 0.62 : pullDelta * 0.34;

      const targetCamX = pState.x * 0.38 + (oState.active ? oState.x * 0.12 : 0);
      const targetCamY = 7.35 + cameraRig.portraitLift - chargeZoom * 0.48 + pullBackFactor * 0.28;
      const targetCamZ =
        15.10 + cameraRig.portraitBack - chargeZoom * 0.85 + pullBackFactor * 0.95 + cameraRig.impulseZ;

      const camFollowRate = pullDelta > 0.2 ? 11.0 : 6.0;
      cameraRig.x = lerp(cameraRig.x, targetCamX, Math.min(1, dt * 6.5));
      cameraRig.y = lerp(cameraRig.y, targetCamY, Math.min(1, dt * camFollowRate));
      cameraRig.z = lerp(cameraRig.z, targetCamZ, Math.min(1, dt * camFollowRate));

      const targetLookX = pState.x * 0.15 + (oState.active ? oState.x * 0.18 : 0);
      const targetLookY = 1.18 - chargeZoom * 0.15;
      const portraitLookZShift = -cameraRig.portraitBack * 0.65;
      const orbLookShift = oState.active ? clamp((oState.z + 1.5) * 0.09, -0.85, 0.65) : -0.15;
      const targetLookZ = 0.25 + orbLookShift + (pullDelta > 0 ? pullDelta * 0.18 : 0) + portraitLookZShift;

      cameraRig.lookX = lerp(cameraRig.lookX, targetLookX, Math.min(1, dt * 7.0));
      cameraRig.lookY = lerp(cameraRig.lookY, targetLookY, Math.min(1, dt * 5.5));
      cameraRig.lookZ = lerp(cameraRig.lookZ, targetLookZ, Math.min(1, dt * camFollowRate));

      const targetFov = 50 + pState.chargeEnergy * 2.5 + (oState.visualTier >= 3 ? 1.4 : 0);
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
      if (camera.aspect < 1.0) {
        cameraRig.portraitBoost = (1.0 - camera.aspect) * 16;
        const baseBack = (1.0 - camera.aspect) * 3.4;
        const halfFovRad = ((50 + cameraRig.portraitBoost) * Math.PI) / 360;
        const tanH = Math.max(0.12, camera.aspect * Math.tan(halfFovRad));
        const fitNearRailBack = Math.max(0, 5.25 / tanH - 8.2);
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
【3D品質仕様5 完了条件：全39マテリアルと使用プロシージャルマップ（map／bumpMap／roughnessMap／metalnessMap／emissiveMap）対応表】
プロジェクト内の全39マテリアル（index.html・js/main.js・js/world.js の3ファイル完全同期、未使用0個・未記載0個）：

No | マテリアル名                 | 対象メッシュ・部位                                     | 使用プロシージャルテクスチャ（解像度） | 使用マップ種別
---+------------------------------+--------------------------------------------------------+----------------------------------------+------------------------------------------------------------
01 | mat_01_hinokiFloor           | 道場アリーナ20枚檜縁甲板＋金真鍮象嵌・朱/浅葱艶漆ライン| hinokiFloor (1024×1024)                | map, bumpMap, roughnessMap, metalnessMap (IBL envMap)
02 | mat_02_karesansuiGravel      | コート外周の白川砂・曲線大砂紋庭園 (6.4m実寸+VCムラ)   | karesansuiGravel (1024×1024)           | map, bumpMap, roughnessMap (vertexColors)
03 | mat_03_darkTimber            | 木枠レール・大鳥居・本堂柱/木桟/垂木・木戸門・モミジ幹 | darkTimber (512×512)                   | map, bumpMap, roughnessMap
04 | mat_04_stoneMasonry          | コート石垣土台・太鼓橋・亀腹礎石・石灯籠・手水鉢・護岸 | stoneMasonry (512×512)                 | map, bumpMap, roughnessMap
05 | mat_05_waterMoat             | 奥の石積み遣水（やりみず）水堀・手水鉢の鏡面水面       | waterRipple (512×512)                  | map, bumpMap, roughnessMap (IBL envMap)
06 | mat_06_clothOpponentIndigo   | 相手青忍者の刺し子群青藍装束・立体頭巾・二段袖・足袋   | clothIndigo (512×512)                  | map, bumpMap, roughnessMap (Fresnel刺し子シズル)
07 | mat_07_clothPlayerTeal       | 自陣ストライカー浅葱刺し子布パッド・手前忍者袖カフス   | clothPlayerTeal (512×512)              | map, bumpMap, roughnessMap (Fresnel刺し子シズル)
08 | mat_08_clothCrimsonAccent    | 2段結びマフラー/布垂れ・鉢巻・前垂れ・脚絆・刀帯・房   | clothCrimson (512×512)                 | map, bumpMap, roughnessMap (Fresnel刺し子シズル)
09 | mat_09_clothNinjaSkin        | 相手忍者の顔肌窓・手前忍者の4本指握り拳・丸太木口      | clothSkin (512×512)                    | map, bumpMap, roughnessMap
10 | mat_10_bannerNormal          | 通常ゴールのぼり旗（藍色渦巻き紋）                     | bannerNormal (512×512)                 | map, bumpMap, roughnessMap
11 | mat_11_bannerCharge          | チャージ押し込みゴールのぼり旗（朱色大渦紋）           | bannerCharge (512×512)                 | map, bumpMap, roughnessMap, emissiveMap
12 | mat_12_bannerParry           | ジャストパリイゴールのぼり旗（金襴手裏剣紋）           | bannerParry (512×512)                  | map, bumpMap, roughnessMap, emissiveMap
13 | mat_13_metalBronze           | ストライカー八花形鎬リム/飾り鋲/手甲・行灯青銅屋根・隅金| metalBronze (512×512)                  | map, bumpMap, roughnessMap, metalnessMap
14 | mat_14_metalDarkIron         | 篝火台火籠・ゴール受け敷居溝・ストライカー下部スカート | metalDarkIron (512×512)                | map, bumpMap, roughnessMap, metalnessMap
15 | mat_15_metalGold             | 大型黄金手裏剣前立て・刀金鍔・蓮華座爪・宝珠・メダリオン| metalGold (512×512)                    | map, bumpMap, roughnessMap, metalnessMap, emissiveMap
16 | mat_16_washiUnlit            | 開始時種火点灯の灯籠和紙火袋（外周12%木桟減衰ビネット）| washiPaper (512×512)                   | map, bumpMap, roughnessMap, emissiveMap
17 | mat_17_washiLit              | 蓄積点灯火袋・本堂組子障子4面・丸提灯2基・置き行灯2基  | washiPaper (512×512)                   | map, bumpMap, roughnessMap, emissiveMap
18 | mat_18_bambooStalk           | 統合メッシュ竹幹104本(根元AO頂点色)・竹筧・変わり身若葉| bamboo (512×512)                       | map, bumpMap, roughnessMap (vertexColors)
19 | mat_19_bambooFoliage         | 統合メッシュ笹葉枝房285房・前景笹下草 (RGBAカット)     | bambooLeafCluster (1024×1024)          | map, bumpMap, roughnessMap (alphaTest, vertexColors)
20 | mat_20_energyOrbCore         | チャクラ玉第1層：風手裏剣コア・ストライカー多面体宝玉核| energyOrb (512×512)                    | map, bumpMap, roughnessMap, emissiveMap
21 | mat_21_energyAuraRing        | 経絡リング/種火粒・光輪・彗星尾・床3重紋様・灯籠/篝火炎| energyOrb (512×512)                    | map, roughnessMap, emissiveMap
22 | mat_22_parryShockwave        | 自陣＆相手忍者のパリイ受け流し衝撃波紋リング           | energyOrb (512×512)                    | map, emissiveMap
23 | mat_23_serveSummonRing       | 決着・不成立時の次ラリー召喚陣二重リング               | energyOrb (512×512)                    | map, emissiveMap
24 | mat_24_skyGradientDome       | 宵空グラデーション・棚引く夕雲・一番星・三日月ドーム   | skyDomeGradient (2048×1024)            | map
25 | mat_25_distantMountain       | 統合3層遠景連山（里山44m・中山68m・高山98m 垂直大気色）| stoneMasonry (512×512)                 | map, bumpMap, roughnessMap (vertexColors)
26 | mat_26_contactAO             | 乗算合成 円形放射接地影（足袋2層・ストライカー・竹・石）| contactAO (512×512)                    | map (RGBA乗算 CustomBlending)
27 | mat_27_eyeWhite              | 相手忍者の1.45倍白目ドーム＆瞳の純白キャッチライト光点 | washiPaper (512×512)                   | map, roughnessMap
28 | mat_28_eyePupil              | 相手忍者の黒目瞳＆感情連動の立体太眉2本                | metalDarkIron (512×512)                | map, roughnessMap
29 | mat_29_particleSpark         | 形状分化粒子（八面閃光・和紙短冊吹雪・多重煙塊）       | energyOrb (512×512)                    | map, emissiveMap
30 | mat_30_forestMossSoil        | コート脇の杉苔立体苔島6箇所・外周深林陰影付き築山      | forestMossSoil (1024×1024)             | map, bumpMap, roughnessMap (vertexColors)
31 | mat_31_urushiVermilion       | ストライカー段彫り本朱漆・手甲盾・背負い刀鞘・篝火台脚 | urushiVermilion (512×512)              | map, bumpMap, roughnessMap (IBL + クリアコートFresnel)
32 | mat_32_energyCrystalShell    | チャクラ玉第2層：螺旋フルーティング半透明風結晶外殻    | energyOrb (512×512)                    | bumpMap, roughnessMap (Fresnel onBeforeCompile)
33 | mat_33_shikkuiPlaster        | 左右非対称の白壁土塀・火の見隅櫓・本堂袖壁の灰白漆喰   | shikkuiPlaster (512×512)               | map, bumpMap, roughnessMap
34 | mat_34_contactAORect         | 乗算合成 角丸長方形SDF接地影（石垣・木枠・本堂・木戸門）| contactAORect (512×512)                | map (RGBA乗算 CustomBlending)
35 | mat_35_takenokoHusk          | 竹林株元のタケノコ（筍）16本統合メッシュ               | takenokoHusk (512×512)                 | map, bumpMap, roughnessMap
36 | mat_36_eveningMist           | 本堂・隅櫓背後の遠景谷間（z=-31..-39m）の低い夕靄ベール| mistRibbon (512×256)                   | map (RGBAグラデーションベール)
37 | mat_37_kawaraTile            | 本堂・隅櫓・潜り木戸門・土塀・雪見灯籠の立体燻し本瓦   | kawaraTile (512×512)                   | map, bumpMap, roughnessMap, metalnessMap
38 | mat_38_momijiFoliage         | 中景イロハモミジ（紅葉樹3本）の統合紅葉枝房スプレイ    | momijiLeafCluster (512×512)            | map, bumpMap, roughnessMap (alphaTest, vertexColors)
39 | mat_39_stoneMasonryVC        | 個体色付き御影石延段切石・千鳥飛石・三尊石組・遣水堀底 | stoneMasonry (512×512)                 | map, bumpMap, roughnessMap (vertexColors)
====================================================================================================
*/
