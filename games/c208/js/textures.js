/**
 * にんじゃ エアホッケー — 実行時生成プロシージャルテクスチャ群 (js/textures.js)
 *
 * 【3D品質仕様1 準拠】
 * 素材ごとに独立した生成関数を用意し、すべて実行時 Canvas ImageData + パス描画で生成。
 * - 地面（道場檜床・外庭苔砂利土）：1024×1024
 * - 主要素材（古木・石垣・織布・鍛造金属・水面・和紙・エネルギー紋・接触影AO）：すべて 512×512 以上
 * - 各素材につきカラー map に加え bumpMap / roughnessMap（金属は metalnessMap も）を生成。
 * - 文字・数字・記号テキストは一切描画せず、幾何学的な渦巻き・手裏剣・円環紋様のみで構成。
 */
(function (root, factory) {
  root.NinjaTextures = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 決定論的ハッシュ＆2Dバリューノイズ＋FBM（高速・シームレス対応）
  function hash2(ix, iy, seed) {
    let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  function valueNoise2D(x, y, periodX, periodY, seed) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);

    const x0 = ((xi % periodX) + periodX) % periodX;
    const x1 = (x0 + 1) % periodX;
    const y0 = ((yi % periodY) + periodY) % periodY;
    const y1 = (y0 + 1) % periodY;

    const a = hash2(x0, y0, seed);
    const b = hash2(x1, y0, seed);
    const c = hash2(x0, y1, seed);
    const d = hash2(x1, y1, seed);

    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  function fbm2D(u, v, baseFreqX, baseFreqY, octaves, seed) {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    let fx = baseFreqX;
    let fy = baseFreqY;
    for (let i = 0; i < octaves; i++) {
      sum += amp * valueNoise2D(u * fx, v * fy, fx, fy, seed + i * 31);
      norm += amp;
      amp *= 0.5;
      fx *= 2;
      fy *= 2;
    }
    return sum / norm;
  }

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v | 0;
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function toThreeTexture(canvas, repeatX, repeatY, isColor) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    if (repeatX || repeatY) {
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    if (isColor && THREE.sRGBEncoding) {
      tex.encoding = THREE.sRGBEncoding;
    }
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 素材1（地面・木目床 1024×1024）：道場アリーナの檜板張り床
   * map / bumpMap / roughnessMap を生成
   */
  function createHinokiFloorTextures(width, height) {
    const w = width || 1024;
    const h = height || 1024;
    const colCanvas = makeCanvas(w, h);
    const bumpCanvas = makeCanvas(w, h);
    const roughCanvas = makeCanvas(w, h);

    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(w, h);
    const bumpImg = bumpCtx.createImageData(w, h);
    const roughImg = roughCtx.createImageData(w, h);

    const cd = colImg.data;
    const bd = bumpImg.data;
    const rd = roughImg.data;

    const plankCols = 12;
    const plankW = w / plankCols;

    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const idx = (y * w + x) * 4;

        const colIdx = Math.floor(x / plankW);
        const localX = (x - colIdx * plankW) / plankW;
        const rowShift = (colIdx % 3) * 0.33;
        const plankRow = Math.floor((v + rowShift) * 3);
        const localY = ((v + rowShift) * 3) % 1;

        const plankSeed = colIdx * 17 + plankRow * 53;
        const plankTint = (hash2(colIdx, plankRow, 11) - 0.5) * 26;

        // 木目繊維と年輪のうねり
        const warp = fbm2D(u, v, 6, 4, 3, 101 + plankSeed) * 0.35;
        const ringWave = Math.sin((localX * 8.5 + warp * 9.0) * Math.PI) * 0.5 + 0.5;
        const fineFiber = fbm2D(u, v, 64, 8, 2, 211);
        const grain = ringWave * 0.62 + fineFiber * 0.38;

        // 板継ぎ目の目地溝
        const edgeX = Math.min(localX, 1 - localX);
        const edgeY = Math.min(localY, 1 - localY);
        const groove = (edgeX < 0.024 || edgeY < 0.009) ? 0.25 : 1.0;

        // 飽和した琥珀檜の中間色と暗部（白飛ばし・パステル回避）
        const r = (134 + grain * 54 + plankTint) * groove;
        const g = (84 + grain * 38 + plankTint * 0.7) * groove;
        const b = (42 + grain * 20 + plankTint * 0.4) * groove;

        cd[idx] = clampByte(r);
        cd[idx + 1] = clampByte(g);
        cd[idx + 2] = clampByte(b);
        cd[idx + 3] = 255;

        const bumpVal = groove < 1 ? 35 : 115 + grain * 115;
        bd[idx] = bd[idx + 1] = bd[idx + 2] = clampByte(bumpVal);
        bd[idx + 3] = 255;

        // 磨き込まれた木肌は粗さ低め、木目溝は粗さ高め
        const roughVal = groove < 1 ? 235 : 88 + (1 - grain) * 82;
        rd[idx] = rd[idx + 1] = rd[idx + 2] = clampByte(roughVal);
        rd[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    // 道場中央と陣地境界の幾何学象嵌ライン（文字ゼロ、円環と渦紋のみ）
    colCtx.save();
    colCtx.strokeStyle = 'rgba(62, 32, 14, 0.72)';
    colCtx.lineWidth = 8;
    colCtx.beginPath();
    colCtx.moveTo(36, h * 0.5);
    colCtx.lineTo(w - 36, h * 0.5);
    colCtx.stroke();

    colCtx.strokeStyle = 'rgba(196, 138, 58, 0.65)';
    colCtx.lineWidth = 6;
    colCtx.beginPath();
    colCtx.arc(w * 0.5, h * 0.5, w * 0.16, 0, Math.PI * 2);
    colCtx.stroke();

    // ゴール前の半円陣ライン
    colCtx.beginPath();
    colCtx.arc(w * 0.5, 18, w * 0.24, 0, Math.PI);
    colCtx.stroke();
    colCtx.beginPath();
    colCtx.arc(w * 0.5, h - 18, w * 0.24, Math.PI, Math.PI * 2);
    colCtx.stroke();
    colCtx.restore();

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false)
    };
  }

  /**
   * 素材2（古木・丸太・柱梁 512×512）：焙煎杉・欅の深い木目と樹皮
   */
  function createDarkTimberTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(s, s);
    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);

    for (let y = 0; y < s; y++) {
      const v = y / s;
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const idx = (y * s + x) * 4;
        const n1 = fbm2D(u, v, 8, 3, 4, 307);
        const ridge = Math.sin((u * 18 + n1 * 7) * Math.PI) * 0.5 + 0.5;
        const bark = fbm2D(u, v, 32, 12, 3, 409);
        const val = ridge * 0.55 + bark * 0.45;

        colImg.data[idx] = clampByte(56 + val * 58);
        colImg.data[idx + 1] = clampByte(32 + val * 34);
        colImg.data[idx + 2] = clampByte(18 + val * 20);
        colImg.data[idx + 3] = 255;

        const bVal = 70 + val * 165;
        bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = clampByte(bVal);
        bumpImg.data[idx + 3] = 255;

        const rVal = 140 + (1 - val) * 90;
        roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = clampByte(rVal);
        roughImg.data[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 2, 2, true),
      bumpMap: toThreeTexture(bumpCanvas, 2, 2, false),
      roughnessMap: toThreeTexture(roughCanvas, 2, 2, false)
    };
  }

  /**
   * 素材3（石垣・石灯籠 512×512）：ノミ跡のある御影石・城郭石積みと苔目地
   */
  function createStoneMasonryTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(s, s);
    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);

    const rows = 6;
    const cols = 4;

    for (let y = 0; y < s; y++) {
      const v = y / s;
      const rIdx = Math.floor(v * rows);
      const localV = (v * rows) % 1;
      const rowOffset = (rIdx % 2) * 0.5;

      for (let x = 0; x < s; x++) {
        const u = x / s;
        const shiftedU = (u * cols + rowOffset) % cols;
        const cIdx = Math.floor(shiftedU);
        const localU = shiftedU % 1;
        const idx = (y * s + x) * 4;

        const warp = (fbm2D(u, v, 16, 16, 3, 503) - 0.5) * 0.08;
        const dEdge = Math.min(
          localU + warp,
          1 - localU - warp,
          (localV + warp) * 0.75,
          (1 - localV - warp) * 0.75
        );
        const isMortar = dEdge < 0.045;

        const blockTint = (hash2(cIdx, rIdx, 61) - 0.5) * 28;
        const speckle = fbm2D(u, v, 48, 48, 3, 617);
        const moss = fbm2D(u, v, 10, 10, 3, 733);

        let cr, cg, cb, bv, rv;
        if (isMortar) {
          const mossMix = moss > 0.52 ? 1 : 0;
          cr = mossMix ? 38 + speckle * 24 : 44 + speckle * 20;
          cg = mossMix ? 68 + speckle * 36 : 48 + speckle * 20;
          cb = mossMix ? 36 + speckle * 18 : 52 + speckle * 22;
          bv = 32 + speckle * 40;
          rv = 238;
        } else {
          const bevel = Math.min(1, dEdge / 0.12);
          const base = (86 + speckle * 54 + blockTint) * (0.72 + 0.28 * bevel);
          cr = base * 0.96;
          cg = base * 1.0 + (moss > 0.66 ? 14 : 0);
          cb = base * 1.06;
          bv = 95 + bevel * 95 + speckle * 55;
          rv = 165 + (1 - speckle) * 65;
        }

        colImg.data[idx] = clampByte(cr);
        colImg.data[idx + 1] = clampByte(cg);
        colImg.data[idx + 2] = clampByte(cb);
        colImg.data[idx + 3] = 255;

        bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = clampByte(bv);
        bumpImg.data[idx + 3] = 255;

        roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = clampByte(rv);
        roughImg.data[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 2, 2, true),
      bumpMap: toThreeTexture(bumpCanvas, 2, 2, false),
      roughnessMap: toThreeTexture(roughCanvas, 2, 2, false)
    };
  }

  /**
   * 素材4（外庭地面・苔と玉砂利土 1024×1024）：枯山水風の砂紋玉砂利と深い杉苔
   */
  function createCourtyardGroundTextures(width, height) {
    const w = width || 1024;
    const h = height || 1024;
    const colCanvas = makeCanvas(w, h);
    const bumpCanvas = makeCanvas(w, h);
    const roughCanvas = makeCanvas(w, h);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(w, h);
    const bumpImg = bumpCtx.createImageData(w, h);
    const roughImg = roughCtx.createImageData(w, h);

    for (let y = 0; y < h; y++) {
      const v = y / h;
      for (let x = 0; x < w; x++) {
        const u = x / w;
        const idx = (y * w + x) * 4;

        const mossPatch = fbm2D(u, v, 6, 6, 4, 811);
        const pebble = fbm2D(u, v, 96, 96, 2, 907);
        const rakeWave = Math.sin((u * 42 + fbm2D(u, v, 4, 4, 2, 953) * 2.2) * Math.PI) * 0.5 + 0.5;

        let cr, cg, cb, bv, rv;
        if (mossPatch > 0.53) {
          // 深い緑の杉苔と土の陰影
          const lush = (mossPatch - 0.53) / 0.47;
          cr = 32 + pebble * 26 + lush * 14;
          cg = 68 + pebble * 44 + lush * 34;
          cb = 34 + pebble * 20;
          bv = 110 + pebble * 95;
          rv = 210 + (1 - pebble) * 35;
        } else {
          // 砂紋の入った湿り土と川砂利
          const shade = 0.76 + 0.24 * rakeWave;
          cr = (76 + pebble * 42) * shade;
          cg = (70 + pebble * 38) * shade;
          cb = (62 + pebble * 36) * shade;
          bv = 80 + rakeWave * 85 + pebble * 75;
          rv = 188 + (1 - rakeWave) * 48;
        }

        colImg.data[idx] = clampByte(cr);
        colImg.data[idx + 1] = clampByte(cg);
        colImg.data[idx + 2] = clampByte(cb);
        colImg.data[idx + 3] = 255;

        bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = clampByte(bv);
        bumpImg.data[idx + 3] = 255;

        roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = clampByte(rv);
        roughImg.data[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 4, 4, true),
      bumpMap: toThreeTexture(bumpCanvas, 4, 4, false),
      roughnessMap: toThreeTexture(roughCanvas, 4, 4, false)
    };
  }

  /**
   * 素材5（織布・忍者装束・のぼり旗 512×512）：経糸・緯糸の織り目と文字なしの幾何学忍者紋
   * variant: 'INDIGO_NINJA' | 'CRIMSON_ACCENT' | 'BANNER_NORMAL' | 'BANNER_CHARGE' | 'BANNER_PARRY' | 'SKIN_WARM'
   */
  function createWovenClothTextures(variant, size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const palettes = {
      INDIGO_NINJA: { r: 30, g: 45, b: 92, vr: 24, vg: 30, vb: 44 },
      PLAYER_TEAL: { r: 24, g: 82, b: 96, vr: 22, vg: 38, vb: 42 },
      CRIMSON_ACCENT: { r: 174, g: 38, b: 44, vr: 40, vg: 22, vb: 22 },
      BANNER_NORMAL: { r: 34, g: 68, b: 142, vr: 28, vg: 36, vb: 50 },
      BANNER_CHARGE: { r: 192, g: 52, b: 32, vr: 44, vg: 28, vb: 20 },
      BANNER_PARRY: { r: 178, g: 130, b: 28, vr: 52, vg: 42, vb: 18 },
      SKIN_WARM: { r: 218, g: 166, b: 132, vr: 20, vg: 16, vb: 14 }
    };
    const pal = palettes[variant] || palettes.INDIGO_NINJA;

    const colImg = colCtx.createImageData(s, s);
    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);

    for (let y = 0; y < s; y++) {
      const v = y / s;
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const idx = (y * s + x) * 4;

        // 細かな平織り・綾織りの凹凸パターン
        const warpThread = Math.sin(x * 1.45) * 0.5 + 0.5;
        const weftThread = Math.sin(y * 1.45) * 0.5 + 0.5;
        const weave = ((x + y) & 2) ? warpThread : weftThread;
        const fold = fbm2D(u, v, 5, 5, 3, 1103);

        const shade = 0.78 + weave * 0.16 + fold * 0.18;
        colImg.data[idx] = clampByte((pal.r + fold * pal.vr) * shade);
        colImg.data[idx + 1] = clampByte((pal.g + fold * pal.vg) * shade);
        colImg.data[idx + 2] = clampByte((pal.b + fold * pal.vb) * shade);
        colImg.data[idx + 3] = 255;

        const bv = variant === 'SKIN_WARM' ? 120 + fold * 40 : 85 + weave * 115 + fold * 40;
        bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = clampByte(bv);
        bumpImg.data[idx + 3] = 255;

        const rv = variant === 'BANNER_PARRY' ? 115 + (1 - weave) * 60 : 185 + (1 - weave) * 55;
        roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = clampByte(rv);
        roughImg.data[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    // のぼり旗種別ごとの幾何学紋様（渦巻き・手裏剣など絵柄のみ、文字ゼロ）
    if (variant === 'BANNER_NORMAL' || variant === 'BANNER_CHARGE' || variant === 'BANNER_PARRY') {
      colCtx.save();
      const cx = s * 0.5;
      const cy = s * 0.46;

      // 縁飾りライン
      colCtx.strokeStyle = variant === 'BANNER_PARRY' ? '#FFF1B8' : '#F4D58D';
      colCtx.lineWidth = 14;
      colCtx.strokeRect(24, 24, s - 48, s - 48);

      // 中央の丸紋ベース
      colCtx.fillStyle = 'rgba(255, 244, 214, 0.92)';
      colCtx.beginPath();
      colCtx.arc(cx, cy, s * 0.24, 0, Math.PI * 2);
      colCtx.fill();

      if (variant === 'BANNER_PARRY') {
        // 黄金パリイ旗：四方手裏剣の幾何学絵柄
        colCtx.fillStyle = '#8C2D19';
        colCtx.beginPath();
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2;
          const ox = cx + Math.cos(ang) * s * 0.20;
          const oy = cy + Math.sin(ang) * s * 0.20;
          const rx = cx + Math.cos(ang + 0.45) * s * 0.065;
          const ry = cy + Math.sin(ang + 0.45) * s * 0.065;
          const lx = cx + Math.cos(ang - 0.35) * s * 0.045;
          const ly = cy + Math.sin(ang - 0.35) * s * 0.045;
          if (i === 0) colCtx.moveTo(lx, ly);
          else colCtx.lineTo(lx, ly);
          colCtx.lineTo(ox, oy);
          colCtx.lineTo(rx, ry);
        }
        colCtx.closePath();
        colCtx.fill();

        colCtx.fillStyle = '#F5C242';
        colCtx.beginPath();
        colCtx.arc(cx, cy, s * 0.036, 0, Math.PI * 2);
        colCtx.fill();
      } else {
        // 通常旗・チャージ大旗：力強い渦巻き絵柄
        colCtx.strokeStyle = variant === 'BANNER_CHARGE' ? '#B52B18' : '#1B3B7A';
        colCtx.lineWidth = variant === 'BANNER_CHARGE' ? 16 : 13;
        colCtx.lineCap = 'round';
        colCtx.beginPath();
        const turns = variant === 'BANNER_CHARGE' ? 3.2 : 2.5;
        for (let t = 0; t <= 90; t++) {
          const ratio = t / 90;
          const ang = ratio * Math.PI * 2 * turns;
          const rad = ratio * s * 0.19;
          const px = cx + Math.cos(ang) * rad;
          const py = cy + Math.sin(ang) * rad;
          if (t === 0) colCtx.moveTo(px, py);
          else colCtx.lineTo(px, py);
        }
        colCtx.stroke();
      }

      // 裾の山形幾何学模様
      colCtx.fillStyle = variant === 'BANNER_PARRY' ? '#FFF1B8' : '#F4D58D';
      for (let k = 0; k < 5; k++) {
        const bx = 42 + k * ((s - 84) / 5);
        const bw = (s - 84) / 5;
        colCtx.beginPath();
        colCtx.moveTo(bx, s - 36);
        colCtx.lineTo(bx + bw * 0.5, s - 82);
        colCtx.lineTo(bx + bw, s - 36);
        colCtx.closePath();
        colCtx.fill();
      }
      colCtx.restore();
    }

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false)
    };
  }

  /**
   * 素材6（鍛造金属・青銅・黄金金具 512×512）：槌目（つちめ）とヘアライン研磨の金属質感
   * tone: 'BRONZE' | 'DARK_IRON' | 'GILDED_GOLD'
   */
  function createForgedMetalTextures(tone, size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const metalCanvas = makeCanvas(s, s);

    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const metalCtx = metalCanvas.getContext('2d');

    const tones = {
      BRONZE: { r: 176, g: 128, b: 64 },
      DARK_IRON: { r: 72, g: 78, b: 92 },
      GILDED_GOLD: { r: 232, g: 184, b: 68 }
    };
    const base = tones[tone] || tones.BRONZE;

    const colImg = colCtx.createImageData(s, s);
    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);
    const metalImg = metalCtx.createImageData(s, s);

    for (let y = 0; y < s; y++) {
      const v = y / s;
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const idx = (y * s + x) * 4;

        const dx = u - 0.5;
        const dy = v - 0.5;
        const angle = Math.atan2(dy, dx);
        const radialBrush = Math.sin(angle * 48 + fbm2D(u, v, 24, 24, 2, 1217) * 6) * 0.5 + 0.5;
        const hammer = fbm2D(u, v, 18, 18, 3, 1301);
        const patina = fbm2D(u, v, 7, 7, 2, 1409);

        const sheen = 0.76 + hammer * 0.24 + radialBrush * 0.14;
        colImg.data[idx] = clampByte(base.r * sheen);
        colImg.data[idx + 1] = clampByte(base.g * sheen);
        colImg.data[idx + 2] = clampByte(base.b * sheen);
        colImg.data[idx + 3] = 255;

        const bv = 95 + hammer * 110 + radialBrush * 40;
        bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = clampByte(bv);
        bumpImg.data[idx + 3] = 255;

        const rv = 48 + (1 - hammer) * 65 + patina * 35;
        roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = clampByte(rv);
        roughImg.data[idx + 3] = 255;

        const mv = 212 + hammer * 38;
        metalImg.data[idx] = metalImg.data[idx + 1] = metalImg.data[idx + 2] = clampByte(mv);
        metalImg.data[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
    metalCtx.putImageData(metalImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false),
      metalnessMap: toThreeTexture(metalCanvas, 1, 1, false)
    };
  }

  /**
   * 素材7（水面 512×512）：道場周囲の堀池・水盤の干渉波紋テクスチャ
   */
  function createWaterRippleTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(s, s);
    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);

    for (let y = 0; y < s; y++) {
      const v = y / s;
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const idx = (y * s + x) * 4;

        const w1 = Math.sin((u * 10 + v * 6) * Math.PI * 2);
        const w2 = Math.sin((u * 8 - v * 12) * Math.PI * 2);
        const n = fbm2D(u, v, 12, 12, 3, 1511);
        const wave = (w1 * 0.35 + w2 * 0.35) * 0.5 + 0.5;
        const caustic = Math.pow( clamp01(wave * 0.65 + n * 0.45), 1.6 );

        colImg.data[idx] = clampByte(18 + caustic * 46);
        colImg.data[idx + 1] = clampByte(58 + caustic * 82);
        colImg.data[idx + 2] = clampByte(88 + caustic * 96);
        colImg.data[idx + 3] = 255;

        const bv = 80 + (wave * 0.6 + n * 0.4) * 160;
        bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = clampByte(bv);
        bumpImg.data[idx + 3] = 255;

        const rv = 16 + (1 - wave) * 28;
        roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = clampByte(rv);
        roughImg.data[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 3, 4, true),
      bumpMap: toThreeTexture(bumpCanvas, 3, 4, false),
      roughnessMap: toThreeTexture(roughCanvas, 3, 4, false)
    };
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  /**
   * 素材8（和紙・障子・提灯火袋 512×512）：楮（こうぞ）繊維の透かし和紙と木桟
   */
  function createWashiPaperTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(s, s);
    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);

    for (let y = 0; y < s; y++) {
      const v = y / s;
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const idx = (y * s + x) * 4;

        const fiberA = fbm2D(u, v, 28, 8, 3, 1607);
        const fiberB = fbm2D(u, v, 8, 28, 3, 1709);
        const fiber = fiberA * 0.5 + fiberB * 0.5;

        colImg.data[idx] = clampByte(218 + fiber * 30);
        colImg.data[idx + 1] = clampByte(192 + fiber * 32);
        colImg.data[idx + 2] = clampByte(148 + fiber * 28);
        colImg.data[idx + 3] = 255;

        const bv = 110 + fiber * 110;
        bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = clampByte(bv);
        bumpImg.data[idx + 3] = 255;

        const rv = 175 + (1 - fiber) * 60;
        roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = clampByte(rv);
        roughImg.data[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false)
    };
  }

  /**
   * 素材9（竹林の青竹節テクスチャ 512×512）：InstancedMesh 竹林用
   */
  function createBambooTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(s, s);
    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);

    for (let y = 0; y < s; y++) {
      const v = y / s;
      const nodeDist = Math.abs(((v * 4) % 1) - 0.5);
      const isNode = nodeDist < 0.045;

      for (let x = 0; x < s; x++) {
        const u = x / s;
        const idx = (y * s + x) * 4;
        const streak = fbm2D(u, v, 40, 4, 2, 1811);

        const nodeFactor = isNode ? 0.68 : 1.0;
        colImg.data[idx] = clampByte((52 + streak * 34) * nodeFactor);
        colImg.data[idx + 1] = clampByte((108 + streak * 48) * nodeFactor);
        colImg.data[idx + 2] = clampByte((54 + streak * 24) * nodeFactor);
        colImg.data[idx + 3] = 255;

        const bv = isNode ? 235 : 105 + streak * 70;
        bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = clampByte(bv);
        bumpImg.data[idx + 3] = 255;

        const rv = isNode ? 175 : 78 + (1 - streak) * 52;
        roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = clampByte(rv);
        roughImg.data[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 2, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 2, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 2, false)
    };
  }

  /**
   * 素材10（エネルギー玉プラズマ紋 512×512）：玉とオーラリング用の渦状エネルギーテクスチャ
   */
  function createEnergyOrbTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = colCtx.createImageData(s, s);
    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);

    for (let y = 0; y < s; y++) {
      const v = y / s;
      for (let x = 0; x < s; x++) {
        const u = x / s;
        const idx = (y * s + x) * 4;
        const swirl = Math.sin((u * 6 + v * 4 + fbm2D(u, v, 8, 8, 3, 1901) * 2.5) * Math.PI * 2) * 0.5 + 0.5;
        const core = 0.55 + swirl * 0.45;

        colImg.data[idx] = clampByte(195 * core + 60);
        colImg.data[idx + 1] = clampByte(215 * core + 40);
        colImg.data[idx + 2] = clampByte(235 * core + 20);
        colImg.data[idx + 3] = 255;

        bumpImg.data[idx] = bumpImg.data[idx + 1] = bumpImg.data[idx + 2] = clampByte(90 + swirl * 150);
        bumpImg.data[idx + 3] = 255;

        roughImg.data[idx] = roughImg.data[idx + 1] = roughImg.data[idx + 2] = clampByte(25 + (1 - swirl) * 45);
        roughImg.data[idx + 3] = 255;
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false)
    };
  }

  /**
   * 接触影（Contact AO 512×512）：すべての接地物の足元に配置する柔らかいアンビエントオクルージョン暗がり
   */
  function createContactAOTexture(size) {
    const s = size || 512;
    const canvas = makeCanvas(s, s);
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.04, s * 0.5, s * 0.5, s * 0.49);
    grad.addColorStop(0.0, 'rgba(10, 6, 4, 0.78)');
    grad.addColorStop(0.42, 'rgba(12, 8, 5, 0.48)');
    grad.addColorStop(0.75, 'rgba(12, 8, 5, 0.16)');
    grad.addColorStop(1.0, 'rgba(12, 8, 5, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    const tex = new THREE.CanvasTexture(canvas);
    if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 全プロシージャルテクスチャ一括生成
   */
  function buildAllTextures() {
    return {
      hinokiFloor: createHinokiFloorTextures(1024, 1024),
      courtyardGround: createCourtyardGroundTextures(1024, 1024),
      darkTimber: createDarkTimberTextures(512),
      stoneMasonry: createStoneMasonryTextures(512),
      clothIndigo: createWovenClothTextures('INDIGO_NINJA', 512),
      clothPlayerTeal: createWovenClothTextures('PLAYER_TEAL', 512),
      clothCrimson: createWovenClothTextures('CRIMSON_ACCENT', 512),
      clothSkin: createWovenClothTextures('SKIN_WARM', 512),
      bannerNormal: createWovenClothTextures('BANNER_NORMAL', 512),
      bannerCharge: createWovenClothTextures('BANNER_CHARGE', 512),
      bannerParry: createWovenClothTextures('BANNER_PARRY', 512),
      metalBronze: createForgedMetalTextures('BRONZE', 512),
      metalDarkIron: createForgedMetalTextures('DARK_IRON', 512),
      metalGold: createForgedMetalTextures('GILDED_GOLD', 512),
      waterRipple: createWaterRippleTextures(512),
      washiPaper: createWashiPaperTextures(512),
      bamboo: createBambooTextures(512),
      energyOrb: createEnergyOrbTextures(512),
      contactAO: createContactAOTexture(512)
    };
  }

  return {
    createHinokiFloorTextures: createHinokiFloorTextures,
    createCourtyardGroundTextures: createCourtyardGroundTextures,
    createDarkTimberTextures: createDarkTimberTextures,
    createStoneMasonryTextures: createStoneMasonryTextures,
    createWovenClothTextures: createWovenClothTextures,
    createForgedMetalTextures: createForgedMetalTextures,
    createWaterRippleTextures: createWaterRippleTextures,
    createWashiPaperTextures: createWashiPaperTextures,
    createBambooTextures: createBambooTextures,
    createEnergyOrbTextures: createEnergyOrbTextures,
    createContactAOTexture: createContactAOTexture,
    buildAllTextures: buildAllTextures
  };
});
