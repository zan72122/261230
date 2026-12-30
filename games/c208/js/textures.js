/**
 * にんじゃ エアホッケー — 実行時生成プロシージャルPBRテクスチャ群 v3 (js/textures.js)
 *
 * 【v3 全面刷新・超高速化仕様】
 * - 周期 256×256 Float32Array 事前計算FBMテーブル＋512×512事前バイリニア展開、2048要素正弦波LUT、
 *   Int32Array 32bit RGBA一括書き込みにより、1024×1024 高精細テクスチャ4種＋512×512 全素材マップ群の
 *   一括生成時間を 200ms 以下に維持。
 * - 新旧 Three.js 版横断対応（SRGBColorSpace / sRGBEncoding 自動切替、データマップ完全リニア維持、anisotropy = 8）。
 * - 1024×1024 地面2種の周期不一致シームバグを完全根絶（整数周期LUT参照）：
 *   ① 白川砂・枯山水大砂紋 (`createKaresansuiGravelTextures`, 6.4m実寸周期, 2方向うねり曲線砂紋8本,
 *      高明度 R:168..232/G:166..228/B:160..222, 石英白粒12%・黒雲母粒7%・石英結晶微細キラメキ roughness)
 *   ② 杉苔築山・腐葉土・落ち笹180枚＆散り紅葉45枚 (`createForestMossSoilTextures`, repeat 16×16)
 * - 対戦場檜床 (`createHinokiFloorTextures`, 1024×1024)：8列×千鳥2〜3分割＝計20枚の縁甲板＋自然小節7箇所＋
 *   V字暗褐色目地＋metalnessMap分離による金真鍮象嵌(metalness 228)／朱・浅葱艶漆(metalness 12)／蝋艶檜板(metalness 0..8)の反射分化。
 * - 相手忍者藍装束 (`INDIGO_NINJA`)：鮮やかな刺し子群青藍 rgb(62,106,196) ＋ 白藍破線刺し子ステッチ格子。
 * - 本瓦葺き・いぶし銀瓦 (`createKawaraTileTextures`, 512×512) ＆ 紅葉の枝房 (`createMomijiLeafClusterTexture`, 512×512 RGBA)。
 * - 和紙火袋・障子 (`createWashiPaperTextures`, 512×512)：外周12%木桟際減衰ビネット付き emissiveMap。
 * - 乗算合成用 Contact AO 2種 (`contactAO`, `contactAORect`)：外縁 rgba(255,255,255,0) → 中心暖黒影 rgba(18,12,10,0.90)。
 * - 文字・数字・記号テキストは一切描画しない。
 */
(function (root, factory) {
  root.NinjaTextures = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TABLE_SIZE = 256;
  const SIN_SIZE = 2048;
  const SIN_MASK = 2047;

  const SIN_LUT = new Float32Array(SIN_SIZE);
  for (let i = 0; i < SIN_SIZE; i++) {
    SIN_LUT[i] = Math.sin((i / SIN_SIZE) * Math.PI * 2);
  }

  function hash2(ix, iy, seed) {
    let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }

  const HASH_256 = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      HASH_256[(y << 8) + x] = hash2(x, y, 911);
    }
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

  function fbm2DExact(u, v, baseFreqX, baseFreqY, octaves, seed) {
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

  function buildPeriodicFbmTable256(baseFreqX, baseFreqY, octaves, seed) {
    const table = new Float32Array(TABLE_SIZE * TABLE_SIZE);
    for (let y = 0; y < TABLE_SIZE; y++) {
      const v = y / TABLE_SIZE;
      const row = y * TABLE_SIZE;
      for (let x = 0; x < TABLE_SIZE; x++) {
        table[row + x] = fbm2DExact(x / TABLE_SIZE, v, baseFreqX, baseFreqY, octaves, seed);
      }
    }
    return table;
  }

  function sampleBilinear256(table, u, v) {
    const gx = (u + 16.0) * 256.0;
    const gy = (v + 16.0) * 256.0;
    const ix = gx | 0;
    const iy = gy | 0;
    const fx = gx - ix;
    const fy = gy - iy;

    const x0 = ix & 255;
    const x1 = (ix + 1) & 255;
    const y0 = (iy & 255) << 8;
    const y1 = ((iy + 1) & 255) << 8;

    const a = table[y0 + x0];
    const c = table[y1 + x0];
    const r0 = a + (table[y0 + x1] - a) * fx;
    const r1 = c + (table[y1 + x1] - c) * fx;
    return r0 + (r1 - r0) * fy;
  }

  function upsampleBilinear512(table256) {
    const out = new Float32Array(512 * 512);
    const inv = 1 / 512;
    for (let y = 0; y < 512; y++) {
      const v = y * inv;
      const row = y << 9;
      for (let x = 0; x < 512; x++) {
        out[row + x] = sampleBilinear256(table256, x * inv, v);
      }
    }
    return out;
  }

  const FBM256_MACRO_A = buildPeriodicFbmTable256(4, 4, 4, 101);
  const FBM256_MACRO_B = buildPeriodicFbmTable256(6, 6, 4, 313);
  const FBM256_DETAIL_A = buildPeriodicFbmTable256(16, 16, 3, 577);
  const FBM256_GRAIN = buildPeriodicFbmTable256(32, 8, 3, 809);
  const FBM256_SPECKLE = buildPeriodicFbmTable256(64, 64, 2, 1031);

  const FBM512_MACRO_A = upsampleBilinear512(FBM256_MACRO_A);
  const FBM512_MACRO_B = upsampleBilinear512(FBM256_MACRO_B);
  const FBM512_DETAIL_A = upsampleBilinear512(FBM256_DETAIL_A);
  const FBM512_GRAIN = upsampleBilinear512(FBM256_GRAIN);
  const FBM512_SPECKLE = upsampleBilinear512(FBM256_SPECKLE);

  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v | 0;
  }

  function packRGB(r, g, b) {
    const rb = r < 0 ? 0 : r > 255 ? 255 : r | 0;
    const gb = g < 0 ? 0 : g > 255 ? 255 : g | 0;
    const bb = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    return -16777216 | (bb << 16) | (gb << 8) | rb;
  }

  function packRGBA(r, g, b, a) {
    const rb = r < 0 ? 0 : r > 255 ? 255 : r | 0;
    const gb = g < 0 ? 0 : g > 255 ? 255 : g | 0;
    const bb = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    const ab = a < 0 ? 0 : a > 255 ? 255 : a | 0;
    return (ab << 24) | (bb << 16) | (gb << 8) | rb;
  }

  function packGray(v) {
    const vb = v < 0 ? 0 : v > 255 ? 255 : v | 0;
    return -16777216 | (vb * 65793);
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    const t = (x - e0) / (e1 - e0);
    const c = t < 0 ? 0 : t > 1 ? 1 : t;
    return c * c * (3 - 2 * c);
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  const scratchImgPool = {};
  function getScratchImageData(ctx, w, h, slot) {
    const key = w + 'x' + h + '_' + slot;
    if (!scratchImgPool[key]) {
      scratchImgPool[key] = ctx.createImageData(w, h);
    }
    return scratchImgPool[key];
  }

  /**
   * 新旧 Three.js 版横断の色空間（SRGBColorSpace / sRGBEncoding）＆異方性フィルタ（anisotropy = 8）設定
   */
  function applyTextureColorSpace(tex, isColor) {
    if (isColor) {
      if ('colorSpace' in tex && THREE.SRGBColorSpace) {
        tex.colorSpace = THREE.SRGBColorSpace;
      } else if (THREE.sRGBEncoding) {
        tex.encoding = THREE.sRGBEncoding;
      }
    } else {
      if ('colorSpace' in tex && THREE.NoColorSpace !== undefined) {
        tex.colorSpace = THREE.NoColorSpace;
      } else if (THREE.LinearEncoding) {
        tex.encoding = THREE.LinearEncoding;
      }
    }
  }

  function toThreeTexture(canvas, repeatX, repeatY, isColor, clampEdge) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    if (!clampEdge && (repeatX || repeatY)) {
      tex.repeat.set(repeatX || 1, repeatY || 1);
    }
    applyTextureColorSpace(tex, !!isColor);
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 素材1（主役地面・道場檜縁甲板＋真鍮・漆象嵌の金属反射分離 1024×1024）
   * - 8列×千鳥目地2〜3分割＝計20枚の個別檜縁甲板（赤身/白太色味差 R:184..236, G:134..184, B:80..122）＋自然小節7箇所
   * - V字目地暗褐色溝（0.48倍, bump=32, roughness=235）
   * - 滑走ゾーン蝋艶（roughness=54..92）、外周框際半艶（roughness=135..175）、木板部 metalnessMap=0..8
   * - 金真鍮象嵌（rgba(226,178,86,0.95), roughness=46, metalnessMap=228）と朱・浅葱艶漆（roughness=38, metalnessMap=12）を分離
   */
  function createHinokiFloorTextures(width, height) {
    const w = width || 1024;
    const h = height || 1024;
    const colCanvas = makeCanvas(w, h);
    const bumpCanvas = makeCanvas(w, h);
    const roughCanvas = makeCanvas(w, h);
    const metalCanvas = makeCanvas(w, h);

    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const metalCtx = metalCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, w, h, 0);
    const bumpImg = getScratchImageData(bumpCtx, w, h, 1);
    const roughImg = getScratchImageData(roughCtx, w, h, 2);
    const metalImg = getScratchImageData(metalCtx, w, h, 3);

    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);
    const md32 = new Int32Array(metalImg.data.buffer);

    const frameMargin = 0.064;
    const innerSpan = 1.0 - frameMargin * 2;
    const plankCols = 8;

    // 8列のうち偶数列は3分割（目地2箇所）、奇数列は2分割（目地1箇所）=> 4*3 + 4*2 = 計20枚の縁甲板
    const colJointA = new Float32Array(plankCols);
    const colJointB = new Float32Array(plankCols);
    const plankHeart = new Float32Array(plankCols * 3);
    const plankTone = new Float32Array(plankCols * 3);
    const plankSeed = new Int32Array(plankCols * 3);

    for (let c = 0; c < plankCols; c++) {
      if ((c & 1) === 0) {
        colJointA[c] = 0.27 + ((c * 0.045) % 0.11);
        colJointB[c] = 0.66 + ((c * 0.052) % 0.12);
      } else {
        colJointA[c] = 0.44 + ((c * 0.063) % 0.16);
        colJointB[c] = 2.0; // 2分割列
      }
      for (let seg = 0; seg < 3; seg++) {
        const idx = c * 3 + seg;
        plankHeart[idx] = hash2(c * 5 + seg, 3, 41);
        plankTone[idx] = (hash2(c * 7 + seg, 11, 97) - 0.5) * 16.0;
        plankSeed[idx] = (hash2(c * 3 + seg, 17, 151) * 512) | 0;
      }
    }

    // 自然な木節（小節 7箇所：列インデックスO(1)テーブル参照で100万画素ループを高速化）
    const knotU = new Float32Array([0.52, 0.36, 0.62, 0.42, 0.58, 0.34, 0.66, -9.0]);
    const knotV = new Float32Array([0.84, 0.22, 0.51, 0.78, 0.16, 0.63, 0.38, -9.0]);
    const knotInvRx = new Float32Array([6.67, 6.25, 7.14, 5.88, 6.67, 6.67, 7.14, 1.0]);
    const knotInvRy = new Float32Array([50.0, 45.4, 52.6, 41.6, 50.0, 47.6, 55.5, 1.0]);

    const xU = new Float32Array(w);
    const xIsOuter = new Uint8Array(w);
    const xDistU = new Float32Array(w);
    const xDu2 = new Float32Array(w);
    const xSlideX = new Float32Array(w);
    const xWarpIdx = new Int32Array(w);
    const xFineYIdx = new Int32Array(w);
    const xColIdx = new Uint8Array(w);
    const xLocalU = new Float32Array(w);
    const xSeamX = new Float32Array(w);
    const xDove = new Float32Array(w);
    const xCatBase = new Float32Array(w);

    for (let x = 0; x < w; x++) {
      const u = x / w;
      xU[x] = u;
      xIsOuter[x] = u < frameMargin || u > 1.0 - frameMargin ? 1 : 0;
      xDistU[x] = u < 0.5 ? u : 1.0 - u;
      const du = (u - 0.5) * 2.0;
      xDu2[x] = du * du;
      xSlideX[x] = 1.0 - smoothstep(0.52, 0.94, Math.abs(du));
      if (!xIsOuter[x]) {
        const iu = (u - frameMargin) / innerSpan;
        const cf = iu * plankCols;
        const ci = Math.min(plankCols - 1, cf | 0);
        const lx = cf - ci;
        xColIdx[x] = ci;
        xLocalU[x] = lx;
        xWarpIdx[x] = (iu * 1.5 * 512) | 0;
        xFineYIdx[x] = (lx * 1.7 * 512) | 0;
        const edgeDistX = lx < 0.5 ? lx : 1.0 - lx;
        xSeamX[x] = 0.48 + 0.52 * smoothstep(0.0, 0.036, edgeDistX);
        xDove[x] = SIN_LUT[(((lx * 1.5) * SIN_SIZE) | 0) & SIN_MASK] * 0.0035;
        xCatBase[x] = Math.abs(lx - 0.48) * 2.55;
      }
    }

    for (let y = 0; y < h; y++) {
      const v = y / h;
      const dv = (v - 0.5) * 2.0;
      const dv2 = dv * dv;
      const isOuterY = v < frameMargin || v > 1.0 - frameMargin;
      const distV = v < 0.5 ? v : 1.0 - v;
      const iv = (v - frameMargin) / innerSpan;
      const dbV = Math.abs(distV - frameMargin);
      const slideY = 1.0 - smoothstep(0.68, 0.96, Math.abs(dv));

      const rowOffset = y * w;
      const iv04 = iv * 0.42 + 64.0;
      const warpRowBase = (iv * 1.8 * 512) | 0;
      const fineColBase = (iv * 3.2 * 512) | 0;

      for (let x = 0; x < w; x++) {
        const p = rowOffset + x;
        if (xIsOuter[x] || isOuterY) {
          const u = xU[x];
          const distU = xDistU[x];
          let shade = 1.0;
          if (distU < 0.068 && distV < 0.068) {
            const md = Math.abs(distU - distV);
            if (md < 0.0055) {
              const mt = md * 181.81818;
              shade *= 0.56 + 0.44 * mt * mt * (3 - 2 * mt);
            }
          }
          const dbU = Math.abs(distU - frameMargin);
          const dMin = dbU < dbV ? dbU : dbV;
          if (dMin < 0.006) {
            const rt = dMin * 166.66667;
            shade *= 0.58 + 0.42 * rt * rt * (3 - 2 * rt);
          }

          const alongX = distV < distU;
          const gIdxX = alongX ? ((x * 4) >> 1) & 511 : ((y * 4) >> 1) & 511;
          const gIdxY = alongX ? ((y * 6) >> 1) & 511 : ((x * 6) >> 1) & 511;
          const kGrain = FBM512_GRAIN[(gIdxY << 9) | gIdxX];
          const gv = alongX ? v * 14.0 : u * 14.0;
          const kWave = SIN_LUT[(((gv + kGrain * 3.6) * 1024) | 0) & SIN_MASK] * 0.5 + 0.5;
          const kMix = kWave * 0.55 + kGrain * 0.45;

          const cr = ((64 + kMix * 30) * shade) | 0;
          const cg = ((37 + kMix * 19) * shade) | 0;
          const cb = ((20 + kMix * 12) * shade) | 0;
          cd32[p] = packRGB(cr, cg, cb);
          bd32[p] = packGray((82 + kMix * 96) * shade);
          rd32[p] = packGray(118 + (1 - kMix) * 48);
          md32[p] = packGray(4);
        } else {
          const ci = xColIdx[x];
          const jA = colJointA[ci];
          const jB = colJointB[ci];
          const seg = iv < jA ? 0 : iv < jB ? 1 : 2;
          const pIdx = ci * 3 + seg;
          const heart = plankHeart[pIdx];
          const toneOff = plankTone[pIdx];
          const sPx = plankSeed[pIdx];

          const warp = FBM512_MACRO_A[(((warpRowBase + sPx) & 511) << 9) | ((xWarpIdx[x] + sPx) & 511)];
          const fine = FBM512_GRAIN[(((xFineYIdx[x] + sPx) & 511) << 9) | ((fineColBase + sPx) & 511)];

          // 木節（小節）の歪みと濃色核（O(1)列テーブル参照＋Y距離早期スキップ）
          let knotDark = 0.0;
          let knotSwirl = 0.0;
          const kdyRaw = iv - knotV[ci];
          if (kdyRaw > -0.046 && kdyRaw < 0.046) {
            const kdx = (xLocalU[x] - knotU[ci]) * knotInvRx[ci];
            const kdy = kdyRaw * knotInvRy[ci];
            const kd2 = kdx * kdx + kdy * kdy;
            if (kd2 < 3.6) {
              const kd = Math.sqrt(kd2);
              knotSwirl = (1.0 - kd * 0.5263) * 0.65;
              if (kd < 1.0) {
                const kt = 1.0 - kd;
                knotDark = kt * kt * 0.52;
              }
            }
          }

          const cathedral =
            SIN_LUT[(((xCatBase[x] + warp * 2.25 + knotSwirl + iv04) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
          const grain = cathedral * 0.60 + fine * 0.40;

          const edgeA = Math.abs(iv - jA - xDove[x]);
          const edgeB = Math.abs(iv - jB + xDove[x]);
          const edgeY = edgeA < edgeB ? edgeA : edgeB;
          let seamY = 1.0;
          if (edgeY < 0.0052) {
            const st = edgeY / 0.0052;
            seamY = 0.48 + 0.52 * st * st * (3 - 2 * st);
          }
          const bevel = xSeamX[x] < seamY ? xSeamX[x] : seamY;

          const slidePolish = xSlideX[x] * slideY;
          const borderDist2 = xDu2[x] * 0.5 + dv2 * 0.5;
          const cornerVig = borderDist2 > 0.34 ? 1.0 - 0.12 * smoothstep(0.34, 0.96, borderDist2) : 1.0;

          // 照明下で白飛びせず白川砂と鮮やかに分離する温かみのある蜜琥珀色の檜縁甲板 (赤身〜白太)
          const baseR = lerp(198, 162, heart) + toneOff;
          const baseG = lerp(142, 108, heart) + toneOff * 0.72;
          const baseB = lerp(86, 62, heart) + toneOff * 0.46;
          const gMod = (0.84 + grain * 0.24) * cornerVig * (1.0 - knotDark) * bevel;

          cd32[p] = packRGB(baseR * gMod, baseG * gMod, baseB * gMod);

          if (bevel < 0.86) {
            bd32[p] = packGray(32 + (bevel - 0.48) * 140);
            rd32[p] = packGray(235);
            md32[p] = packGray(0);
          } else {
            bd32[p] = packGray(118 + grain * 98 - knotDark * 44);
            // 中央滑走面は蝋艶 54..92、外周框際は半艶 135..175
            const waxRough = 54 + (1.0 - grain) * 36;
            const edgeRough = 138 + (1.0 - grain) * 35;
            const rVal = lerp(edgeRough, waxRough, slidePolish) + knotDark * 42;
            rd32[p] = packGray(rVal);
            md32[p] = packGray(4);
          }
        }
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
    metalCtx.putImageData(metalImg, 0, 0);

    // 真鍮象嵌＆本漆陣地ラインの4マップ同時描画（文字・数字ゼロ）
    const padPx = w * frameMargin;
    const innerLeft = padPx;
    const innerRight = w - padPx;
    const cx = w * 0.5;
    const cy = h * 0.5;

    function strokeMultiLine(x1, y1, x2, y2, widthPx, colStyle, roughStyle, bumpStyle, metalStyle) {
      const ctxs = [colCtx, roughCtx, bumpCtx, metalCtx];
      const styles = [colStyle, roughStyle, bumpStyle, metalStyle];
      const widths = [widthPx, widthPx, widthPx + 1.2, widthPx];
      for (let i = 0; i < 4; i++) {
        ctxs[i].strokeStyle = styles[i];
        ctxs[i].lineWidth = widths[i];
        ctxs[i].beginPath();
        ctxs[i].moveTo(x1, y1);
        ctxs[i].lineTo(x2, y2);
        ctxs[i].stroke();
      }
    }

    function strokeMultiArc(ax, ay, rad, a0, a1, widthPx, colStyle, roughStyle, bumpStyle, metalStyle) {
      const ctxs = [colCtx, roughCtx, bumpCtx, metalCtx];
      const styles = [colStyle, roughStyle, bumpStyle, metalStyle];
      for (let i = 0; i < 4; i++) {
        ctxs[i].strokeStyle = styles[i];
        ctxs[i].lineWidth = widthPx;
        ctxs[i].beginPath();
        ctxs[i].arc(ax, ay, rad, a0, a1);
        ctxs[i].stroke();
      }
    }

    colCtx.save();
    roughCtx.save();
    bumpCtx.save();
    metalCtx.save();
    colCtx.lineCap = 'round';
    roughCtx.lineCap = 'round';
    bumpCtx.lineCap = 'round';
    metalCtx.lineCap = 'round';

    const LACQUER_ROUGH = '#262626'; // 38/255 濡れ漆艶
    const LACQUER_METAL = '#0c0c0c'; // 12/255 誘電体反射
    const BRASS_COL = 'rgba(226, 178, 86, 0.95)';
    const BRASS_ROUGH = '#2e2e2e';   // 46/255 磨き真鍮
    const BRASS_BUMP = '#dcdcdc';
    const BRASS_METAL = '#e4e4e4';   // 228/255 鋭い金属反射

    // 敵陣（朱漆）・自陣（浅葱漆）の陣地円弧とサイドガイド
    strokeMultiArc(cx, padPx + 4, w * 0.235, 0, Math.PI, 5.2, 'rgba(182, 42, 34, 0.78)', LACQUER_ROUGH, '#969696', LACQUER_METAL);
    strokeMultiLine(innerLeft + 26, padPx + 18, innerLeft + 26, cy - 18, 3.6, 'rgba(168, 44, 38, 0.62)', LACQUER_ROUGH, '#909090', LACQUER_METAL);
    strokeMultiLine(innerRight - 26, padPx + 18, innerRight - 26, cy - 18, 3.6, 'rgba(168, 44, 38, 0.62)', LACQUER_ROUGH, '#909090', LACQUER_METAL);

    strokeMultiArc(cx, h - padPx - 4, w * 0.235, Math.PI, Math.PI * 2, 5.2, 'rgba(22, 146, 158, 0.78)', LACQUER_ROUGH, '#969696', LACQUER_METAL);
    strokeMultiLine(innerLeft + 26, cy + 18, innerLeft + 26, h - padPx - 18, 3.6, 'rgba(22, 146, 158, 0.64)', LACQUER_ROUGH, '#909090', LACQUER_METAL);
    strokeMultiLine(innerRight - 26, cy + 18, innerRight - 26, h - padPx - 18, 3.6, 'rgba(22, 146, 158, 0.64)', LACQUER_ROUGH, '#909090', LACQUER_METAL);

    // 間合い目盛りライン＋金真鍮象嵌菱形紋
    const maaiRows = [
      { ratio: 0.173, major: true, tint: 'rgba(176, 46, 36, 0.68)' },
      { ratio: 0.336, major: false, tint: 'rgba(92, 62, 118, 0.52)' },
      { ratio: 0.664, major: false, tint: 'rgba(24, 128, 138, 0.56)' },
      { ratio: 0.827, major: true, tint: 'rgba(22, 148, 158, 0.68)' }
    ];

    for (let m = 0; m < maaiRows.length; m++) {
      const row = maaiRows[m];
      const my = h * row.ratio;
      const tickLen = row.major ? w * 0.148 : w * 0.102;

      strokeMultiLine(innerLeft + 6, my, innerRight - 6, my, row.major ? 3.2 : 2.2, row.tint, LACQUER_ROUGH, '#787878', LACQUER_METAL);

      for (let side = -1; side <= 1; side += 2) {
        const sx = side < 0 ? innerLeft : innerRight;
        const ex = side < 0 ? innerLeft + tickLen : innerRight - tickLen;
        strokeMultiLine(sx, my, ex, my, 8.8, 'rgba(42, 22, 12, 0.86)', '#303030', '#484848', LACQUER_METAL);
        strokeMultiLine(sx + side * -4, my, ex, my, 4.4, BRASS_COL, BRASS_ROUGH, BRASS_BUMP, BRASS_METAL);

        const rDiamond = row.major ? 9.5 : 7.2;
        const ctxs = [colCtx, roughCtx, bumpCtx, metalCtx];
        const fills = [BRASS_COL, BRASS_ROUGH, BRASS_BUMP, BRASS_METAL];
        for (let ci = 0; ci < 4; ci++) {
          ctxs[ci].fillStyle = fills[ci];
          ctxs[ci].beginPath();
          ctxs[ci].moveTo(ex, my - rDiamond);
          ctxs[ci].lineTo(ex + rDiamond * 1.28, my);
          ctxs[ci].lineTo(ex, my + rDiamond);
          ctxs[ci].lineTo(ex - rDiamond * 1.28, my);
          ctxs[ci].closePath();
          ctxs[ci].fill();
        }
      }
    }

    // センターライン黒漆縁＋金真鍮象嵌ライン
    strokeMultiLine(innerLeft, cy, innerRight, cy, 10.5, 'rgba(38, 18, 10, 0.88)', LACQUER_ROUGH, '#464646', LACQUER_METAL);
    strokeMultiLine(innerLeft + 8, cy, innerRight - 8, cy, 4.4, BRASS_COL, BRASS_ROUGH, BRASS_BUMP, BRASS_METAL);

    // 中央八角八卦紋＆八芒星真鍮象嵌
    const octR = w * 0.176;
    function traceOctagon(targetCtx) {
      targetCtx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8;
        const px = cx + Math.cos(a) * octR;
        const py = cy + Math.sin(a) * octR;
        if (i === 0) targetCtx.moveTo(px, py);
        else targetCtx.lineTo(px, py);
      }
      targetCtx.closePath();
    }

    const allCtxs = [colCtx, roughCtx, bumpCtx, metalCtx];
    const darkBorderStyles = ['rgba(42, 20, 10, 0.84)', LACQUER_ROUGH, '#4a4a4a', LACQUER_METAL];
    const brassStyles = [BRASS_COL, BRASS_ROUGH, BRASS_BUMP, BRASS_METAL];

    for (let ci = 0; ci < 4; ci++) {
      allCtxs[ci].strokeStyle = darkBorderStyles[ci];
      allCtxs[ci].lineWidth = 8.4;
      traceOctagon(allCtxs[ci]);
      allCtxs[ci].stroke();

      allCtxs[ci].strokeStyle = brassStyles[ci];
      allCtxs[ci].lineWidth = 4.2;
      traceOctagon(allCtxs[ci]);
      allCtxs[ci].stroke();
    }

    strokeMultiArc(cx, cy, w * 0.142, 0, Math.PI * 2, 5.2, BRASS_COL, BRASS_ROUGH, BRASS_BUMP, BRASS_METAL);
    strokeMultiArc(cx, cy, w * 0.088, 0, Math.PI * 2, 4.2, 'rgba(176, 42, 34, 0.78)', LACQUER_ROUGH, '#808080', LACQUER_METAL);

    for (let ci = 0; ci < 4; ci++) {
      allCtxs[ci].fillStyle = brassStyles[ci];
      allCtxs[ci].beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const rad = i % 2 === 0 ? w * 0.070 : w * 0.025;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (i === 0) allCtxs[ci].moveTo(px, py);
        else allCtxs[ci].lineTo(px, py);
      }
      allCtxs[ci].closePath();
      allCtxs[ci].fill();
    }

    colCtx.restore();
    roughCtx.restore();
    bumpCtx.restore();
    metalCtx.restore();

    return {
      map: toThreeTexture(colCanvas, 1, 1, true, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false, true),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false, true),
      metalnessMap: toThreeTexture(metalCanvas, 1, 1, false, true)
    };
  }

  /**
   * 地面①：白川砂・枯山水大砂紋テクスチャ (`createKaresansuiGravelTextures`, 1024×1024)
   * - 周期512の FBM512 を完全整数周期（1周期/2周期/4周期）で参照しタイル境界シームを完全ゼロ化。
   * - 2方向うねりを合成した緩やかな曲線大砂紋（1タイル=実寸6.4m×6.4mで8本の太い熊手砂紋, bump=36..228）。
   * - アルベド高明度化 R:168..232, G:166..228, B:160..222（石英白粒12%・長石淡桃灰粒・黒雲母粒7%[0.52倍]）。
   * - roughnessMap 216..244 の中に8%の石英結晶微細キラメキ(110..145)を混在。
   */
  function createKaresansuiGravelTextures(width, height) {
    const w = width || 1024;
    const h = height || 1024;
    const colCanvas = makeCanvas(w, h);
    const bumpCanvas = makeCanvas(w, h);
    const roughCanvas = makeCanvas(w, h);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, w, h, 0);
    const bumpImg = getScratchImageData(bumpCtx, w, h, 1);
    const roughImg = getScratchImageData(roughCtx, w, h, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const xIdx1 = new Int32Array(w);
    const xIdx2 = new Int32Array(w);
    const xIdx4 = new Int32Array(w);
    const xPhaseBase = new Int32Array(w);
    const xDiagPhase = new Int32Array(w);

    for (let x = 0; x < w; x++) {
      const u = x / w;
      xIdx1[x] = ((u * 512) | 0) & 511;  // w=1024 で (x >> 1) & 511 (正確に1周期)
      xIdx2[x] = ((u * 1024) | 0) & 511; // w=1024 で x & 511 (正確に2周期)
      xIdx4[x] = ((u * 2048) | 0) & 511; // w=1024 で (x << 1) & 511 (正確に4周期)
      xPhaseBase[x] = (u * 8.0 * SIN_SIZE + 65536) | 0; // 1タイル8本の太い砂紋
      xDiagPhase[x] = (u * SIN_SIZE + 65536) | 0;
    }

    for (let y = 0; y < h; y++) {
      const v = y / h;
      const row = y * w;
      const hy = (y & 255) << 8;
      const y1 = (((v * 512) | 0) & 511) << 9;   // (y >> 1) & 511 (1周期)
      const y2 = (((v * 1024) | 0) & 511) << 9;  // y & 511 (2周期)
      const y4 = (((v * 2048) | 0) & 511) << 9;  // (y << 1) & 511 (4周期)

      const vTurn1 = (v * SIN_SIZE) | 0;
      const vTurn2 = (v * 2.0 * SIN_SIZE) | 0;
      const swayA = SIN_LUT[vTurn1 & SIN_MASK] * 390.0;
      const swayB = SIN_LUT[(vTurn2 + 420) & SIN_MASK] * 175.0;

      for (let x = 0; x < w; x++) {
        const p = row + x;
        // 2方向うねり＋整数周期FBMで自然に蛇行する曲線熊手砂紋
        const crossSwell = SIN_LUT[(xDiagPhase[x] + vTurn1) & SIN_MASK] * 265.0;
        const macroFlow = (FBM512_MACRO_A[y1 | xIdx1[x]] - 0.5) * 410.0;
        const phaseIdx = (xPhaseBase[x] + swayA + swayB + crossSwell + macroFlow) | 0;

        const ridgeWave = SIN_LUT[phaseIdx & SIN_MASK];
        const ridgeHeight = ridgeWave * 0.5 + 0.5; // 0..1
        // 熊手の山と谷のくっきりした陰影スロープ
        const slopeLight = SIN_LUT[(phaseIdx + 340) & SIN_MASK] * 0.5 + 0.5;

        const gritA = FBM512_SPECKLE[y4 | xIdx4[x]];
        const patchTone = FBM512_MACRO_B[y2 | xIdx2[x]];
        const pixelHash = HASH_256[hy + (x & 255)];

        // 花崗岩鉱物粒子：黒雲母7% (0.52倍)、石英白粒12% (+14)、長石淡桃灰粒
        const isBiotite = pixelHash < 0.07;
        const isQuartz = pixelHash > 0.88;
        const isSparkle = pixelHash > 0.92; // 8% 石英結晶キラメキ
        const isFeldspar = !isBiotite && !isQuartz && pixelHash > 0.72;

        const mineral = gritA * 0.62 + pixelHash * 0.38;
        // 熊手で掻いた砂紋の山(陽)と谷(陰)の立体コントラストを強め、俯瞰カメラから一目で曲線砂紋を読ませる
        const grooveShadow = 0.66 + 0.38 * ridgeHeight;
        let tone =
          ridgeHeight * 0.50 +
          slopeLight * 0.28 +
          patchTone * 0.10 +
          mineral * 0.12;
        if (tone < 0) tone = 0;
        else if (tone > 1) tone = 1;

        // 白川砂の高明度レンジ（谷筋 138..168 → 砂紋頂部 212..234）
        let cr = (158 + tone * 74) * grooveShadow + (isQuartz ? 14 : isFeldspar ? 6 : 0);
        let cg = (156 + tone * 72) * grooveShadow + (isQuartz ? 14 : isFeldspar ? 2 : 0);
        let cb = (150 + tone * 72) * grooveShadow + (isQuartz ? 15 : isFeldspar ? 1 : 0);

        if (isBiotite) {
          cr *= 0.52;
          cg *= 0.52;
          cb *= 0.53;
        }

        cd32[p] = packRGB(cr, cg, cb);
        // 山と谷の高低差 bump = 36..228
        bd32[p] = packGray(36 + ridgeHeight * 156 + mineral * 36);
        // 基本ざらつき 216..244 ＋ 8%画素の石英微細キラメキ 110..145
        const rByte = isSparkle
          ? 110 + (1.0 - mineral) * 35
          : 216 + (1.0 - ridgeHeight) * 16 + (1.0 - mineral) * 12;
        rd32[p] = packGray(rByte);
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
   * 五裂〜七裂のカエデ小葉パス描画ヘルパー（林床散り紅葉＆紅葉枝房テクスチャ共用）
   */
  function traceMapleLeafPath(ctx, radius, lobes) {
    const lobeCount = lobes || 5;
    ctx.beginPath();
    ctx.moveTo(0, radius * 0.18);
    const totalSteps = lobeCount * 4;
    for (let s = 0; s <= totalSteps; s++) {
      const t = s / totalSteps;
      const ang = -Math.PI * 0.82 + t * Math.PI * 1.64;
      const lobePhase = (s % 4);
      const env = 0.58 + 0.42 * Math.cos(ang * 0.55);
      let r;
      if (lobePhase === 2) {
        r = radius * (1.02 * env);
      } else if (lobePhase === 0) {
        r = radius * (0.36 * env);
      } else {
        r = radius * (0.72 * env);
      }
      const px = Math.sin(ang) * r;
      const py = -Math.cos(ang) * r;
      ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  /**
   * 地面②：杉苔築山・腐葉土・落ち笹180枚＆散り紅葉45枚テクスチャ (`createForestMossSoilTextures`, 1024×1024)
   * - 半端周期バグ ((y*3)>>2)&511 を完全修正し整数周期 (1周期/2周期/4周期) のみで参照。
   * - repeat を (16, 16) に変更しタイル反復感を根絶。
   * - 杉苔濃緑〜若草緑 (R:34..96, G:72..146, B:30..64)、黒土腐葉土 (R:28..48, G:20..36, B:14..26)。
   */
  function createForestMossSoilTextures(width, height) {
    const w = width || 1024;
    const h = height || 1024;
    const colCanvas = makeCanvas(w, h);
    const bumpCanvas = makeCanvas(w, h);
    const roughCanvas = makeCanvas(w, h);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, w, h, 0);
    const bumpImg = getScratchImageData(bumpCtx, w, h, 1);
    const roughImg = getScratchImageData(roughCtx, w, h, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const xIdx1 = new Int32Array(w);
    const xIdx2 = new Int32Array(w);
    const xIdx4 = new Int32Array(w);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      xIdx1[x] = ((u * 512) | 0) & 511;
      xIdx2[x] = ((u * 1024) | 0) & 511;
      xIdx4[x] = ((u * 2048) | 0) & 511;
    }

    for (let y = 0; y < h; y++) {
      const v = y / h;
      const row = y * w;
      const mRow = (((v * 512) | 0) & 511) << 9;   // (y >> 1) & 511 (1周期)
      const tRow = (((v * 1024) | 0) & 511) << 9;  // y & 511 (2周期)
      const pRow = (((v * 2048) | 0) & 511) << 9;  // (y << 1) & 511 (4周期)

      for (let x = 0; x < w; x++) {
        const p = row + x;
        const mound = FBM512_MACRO_B[mRow | xIdx1[x]];
        const tuft = FBM512_DETAIL_A[tRow | xIdx2[x]];
        const microPile = FBM512_SPECKLE[pRow | xIdx4[x]];

        let md = (mound * 0.66 + tuft * 0.34 - 0.24) * 3.1;
        if (md < 0) md = 0;
        else if (md > 1) md = 1;
        const mossDensity = md * md * (3 - 2 * md);

        let sunCatch = (mound - 0.30) * 1.32 + (tuft - 0.38) * 0.56 + (microPile - 0.5) * 0.34;
        if (sunCatch < 0) sunCatch = 0;
        else if (sunCatch > 1) sunCatch = 1;

        const omt = 1.0 - mossDensity;
        // 窪み黒土腐葉土 R:28..48, G:20..36, B:14..26 / 杉苔 R:34..96, G:72..146, B:30..64
        const cr = (28 + microPile * 20) * omt + (34 + sunCatch * 62) * mossDensity;
        const cg = (20 + microPile * 16) * omt + (72 + sunCatch * 74) * mossDensity;
        const cb = (14 + microPile * 12) * omt + (30 + sunCatch * 34) * mossDensity;

        cd32[p] = packRGB(cr, cg, cb);
        bd32[p] = packGray((48 + microPile * 54) * omt + (102 + tuft * 84 + microPile * 64) * mossDensity);
        rd32[p] = packGray(218 + (1 - microPile) * 26);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    if (w >= 256) {
      // 枯れ笹葉 180枚（黄土色 rgb(124..162, 96..128, 54..76)）シームレス描画
      const sasaCount = 180;
      for (let i = 0; i < sasaCount; i++) {
        const lx = hash2(i, 1, 1451) * w;
        const ly = hash2(i, 2, 1453) * h;
        const ang = hash2(i, 3, 1459) * Math.PI * 2;
        const len = (10 + hash2(i, 4, 1471) * 11) * (w / 1024);
        const wid = len * (0.16 + hash2(i, 5, 1481) * 0.07);
        const tone = hash2(i, 6, 1487);
        const fillCol =
          'rgb(' +
          clampByte(124 + tone * 38) +
          ',' +
          clampByte(96 + tone * 32) +
          ',' +
          clampByte(54 + tone * 22) +
          ')';

        for (let ox = -1; ox <= 1; ox++) {
          const px = lx + ox * w;
          if (px < -28 || px > w + 28) continue;
          for (let oy = -1; oy <= 1; oy++) {
            const py = ly + oy * h;
            if (py < -28 || py > h + 28) continue;

            colCtx.save();
            colCtx.translate(px, py);
            colCtx.rotate(ang);
            colCtx.fillStyle = fillCol;
            colCtx.beginPath();
            colCtx.moveTo(-len * 0.5, 0);
            colCtx.quadraticCurveTo(0, -wid, len * 0.5, 0);
            colCtx.quadraticCurveTo(0, wid, -len * 0.5, 0);
            colCtx.fill();
            colCtx.restore();

            bumpCtx.save();
            bumpCtx.translate(px, py);
            bumpCtx.rotate(ang);
            bumpCtx.fillStyle = '#dcdcdc';
            bumpCtx.beginPath();
            bumpCtx.moveTo(-len * 0.5, 0);
            bumpCtx.quadraticCurveTo(0, -wid, len * 0.5, 0);
            bumpCtx.quadraticCurveTo(0, wid, -len * 0.5, 0);
            bumpCtx.fill();
            bumpCtx.restore();
          }
        }
      }

      // 散り紅葉（五裂カエデ小葉 45枚、茜朱色 rgb(176..218, 48..76, 32..48)）シームレス描画
      const mapleCount = 45;
      for (let i = 0; i < mapleCount; i++) {
        const lx = hash2(i, 11, 2213) * w;
        const ly = hash2(i, 12, 2221) * h;
        const ang = hash2(i, 13, 2237) * Math.PI * 2;
        const rad = (9.5 + hash2(i, 14, 2243) * 7.5) * (w / 1024);
        const tone = hash2(i, 15, 2251);
        const mapleCol =
          'rgb(' +
          clampByte(176 + tone * 42) +
          ',' +
          clampByte(48 + tone * 28) +
          ',' +
          clampByte(32 + tone * 16) +
          ')';

        for (let ox = -1; ox <= 1; ox++) {
          const px = lx + ox * w;
          if (px < -28 || px > w + 28) continue;
          for (let oy = -1; oy <= 1; oy++) {
            const py = ly + oy * h;
            if (py < -28 || py > h + 28) continue;

            colCtx.save();
            colCtx.translate(px, py);
            colCtx.rotate(ang);
            colCtx.fillStyle = mapleCol;
            traceMapleLeafPath(colCtx, rad, 5);
            colCtx.fill();
            colCtx.restore();

            bumpCtx.save();
            bumpCtx.translate(px, py);
            bumpCtx.rotate(ang);
            bumpCtx.fillStyle = '#e8e8e8';
            traceMapleLeafPath(bumpCtx, rad, 5);
            bumpCtx.fill();
            bumpCtx.restore();

            roughCtx.save();
            roughCtx.translate(px, py);
            roughCtx.rotate(ang);
            roughCtx.fillStyle = '#9a9a9a';
            traceMapleLeafPath(roughCtx, rad, 5);
            roughCtx.fill();
            roughCtx.restore();
          }
        }
      }
    }

    return {
      map: toThreeTexture(colCanvas, 16, 16, true),
      bumpMap: toThreeTexture(bumpCanvas, 16, 16, false),
      roughnessMap: toThreeTexture(roughCanvas, 16, 16, false)
    };
  }

  /**
   * 笹葉の枝房アルファカットアウトテクスチャ (`createBambooLeafClusterTexture`, 1024×1024 RGBA)
   */
  function createBambooLeafClusterTexture(size) {
    const s = size || 1024;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    colCtx.clearRect(0, 0, s, s);
    bumpCtx.fillStyle = '#808080';
    bumpCtx.fillRect(0, 0, s, s);
    roughCtx.fillStyle = '#909090';
    roughCtx.fillRect(0, 0, s, s);

    const rootX = s * 0.5;
    const rootY = s * 0.94;

    const branches = [
      { ang: -0.68, len: 0.72, curve: -0.14 },
      { ang: -0.34, len: 0.84, curve: -0.08 },
      { ang: 0.0, len: 0.88, curve: 0.03 },
      { ang: 0.35, len: 0.83, curve: 0.09 },
      { ang: 0.69, len: 0.71, curve: 0.15 }
    ];

    const leafAnchors = [];
    for (let b = 0; b < branches.length; b++) {
      const br = branches[b];
      const tipX = rootX + Math.sin(br.ang + br.curve) * s * br.len * 0.62;
      const tipY = rootY - Math.cos(br.ang) * s * br.len;
      const midX = rootX + Math.sin(br.ang) * s * br.len * 0.30;
      const midY = rootY - Math.cos(br.ang) * s * br.len * 0.52;

      colCtx.strokeStyle = '#3b3522';
      colCtx.lineWidth = s * 0.0085;
      colCtx.lineCap = 'round';
      colCtx.beginPath();
      colCtx.moveTo(rootX, rootY);
      colCtx.quadraticCurveTo(midX, midY, tipX, tipY);
      colCtx.stroke();

      bumpCtx.strokeStyle = '#b8b8b8';
      bumpCtx.lineWidth = s * 0.0085;
      bumpCtx.beginPath();
      bumpCtx.moveTo(rootX, rootY);
      bumpCtx.quadraticCurveTo(midX, midY, tipX, tipY);
      bumpCtx.stroke();

      const perBranch = b === 2 ? 10 : b % 2 === 1 ? 10 : 9;
      for (let k = 0; k < perBranch; k++) {
        const t = 0.16 + (k / Math.max(1, perBranch - 1)) * 0.82;
        const omt = 1 - t;
        const ax = omt * omt * rootX + 2 * omt * t * midX + t * t * tipX;
        const ay = omt * omt * rootY + 2 * omt * t * midY + t * t * tipY;
        const side = k % 2 === 0 ? -1 : 1;
        const jitter = (hash2(b * 13 + k, 5, 1613) - 0.5) * 0.24;
        const spread = side * (0.34 + (1 - t) * 0.24) + jitter;
        const leafAng = br.ang + br.curve * t + spread;
        const leafLen = s * (0.21 + (1 - Math.abs(t - 0.55)) * 0.11 + hash2(b, k, 1621) * 0.05);
        const leafWid = leafLen * (0.125 + hash2(k, b, 1627) * 0.035);
        leafAnchors.push({
          x: ax,
          y: ay,
          ang: leafAng,
          len: leafLen,
          wid: leafWid,
          layer: hash2(b * 7 + k, 9, 1637)
        });
      }
    }

    leafAnchors.sort(function (a, b) {
      return a.layer - b.layer;
    });

    for (let i = 0; i < leafAnchors.length; i++) {
      const lf = leafAnchors[i];
      const l = lf.layer;
      const bend = (hash2(i, 11, 1663) - 0.5) * lf.wid * 0.85;

      colCtx.save();
      colCtx.translate(lf.x, lf.y);
      colCtx.rotate(lf.ang);

      const grad = colCtx.createLinearGradient(0, 0, 0, -lf.len);
      grad.addColorStop(0.0, 'rgb(' + clampByte(28 + l * 18) + ',' + clampByte(70 + l * 30) + ',' + clampByte(32 + l * 14) + ')');
      grad.addColorStop(0.55, 'rgb(' + clampByte(62 + l * 48) + ',' + clampByte(126 + l * 60) + ',' + clampByte(48 + l * 26) + ')');
      grad.addColorStop(1.0, 'rgb(' + clampByte(90 + l * 40) + ',' + clampByte(158 + l * 46) + ',' + clampByte(56 + l * 24) + ')');

      colCtx.fillStyle = grad;
      colCtx.beginPath();
      colCtx.moveTo(0, 4);
      colCtx.bezierCurveTo(-lf.wid * 0.95, -lf.len * 0.24, -lf.wid * 0.72 + bend, -lf.len * 0.72, bend * 1.4, -lf.len);
      colCtx.bezierCurveTo(lf.wid * 0.72 + bend, -lf.len * 0.72, lf.wid * 0.95, -lf.len * 0.24, 0, 4);
      colCtx.closePath();
      colCtx.fill();

      colCtx.strokeStyle = 'rgba(20, 52, 24, 0.55)';
      colCtx.lineWidth = 1.6;
      colCtx.stroke();

      colCtx.strokeStyle = 'rgba(162, 222, 104, 0.74)';
      colCtx.lineWidth = 2.2;
      colCtx.beginPath();
      colCtx.moveTo(0, 0);
      colCtx.quadraticCurveTo(bend * 0.5, -lf.len * 0.5, bend * 1.35, -lf.len * 0.95);
      colCtx.stroke();
      colCtx.restore();

      bumpCtx.save();
      bumpCtx.translate(lf.x, lf.y);
      bumpCtx.rotate(lf.ang);
      bumpCtx.fillStyle = l > 0.5 ? '#c6c6c6' : '#9c9c9c';
      bumpCtx.beginPath();
      bumpCtx.moveTo(0, 4);
      bumpCtx.bezierCurveTo(-lf.wid * 0.95, -lf.len * 0.24, -lf.wid * 0.72 + bend, -lf.len * 0.72, bend * 1.4, -lf.len);
      bumpCtx.bezierCurveTo(lf.wid * 0.72 + bend, -lf.len * 0.72, lf.wid * 0.95, -lf.len * 0.24, 0, 4);
      bumpCtx.closePath();
      bumpCtx.fill();
      bumpCtx.strokeStyle = '#efefef';
      bumpCtx.lineWidth = 2.2;
      bumpCtx.beginPath();
      bumpCtx.moveTo(0, 0);
      bumpCtx.quadraticCurveTo(bend * 0.5, -lf.len * 0.5, bend * 1.35, -lf.len * 0.95);
      bumpCtx.stroke();
      bumpCtx.restore();

      roughCtx.save();
      roughCtx.translate(lf.x, lf.y);
      roughCtx.rotate(lf.ang);
      const roughByte = clampByte(100 + (1 - l) * 68);
      roughCtx.fillStyle = 'rgb(' + roughByte + ',' + roughByte + ',' + roughByte + ')';
      roughCtx.beginPath();
      roughCtx.moveTo(0, 4);
      roughCtx.bezierCurveTo(-lf.wid * 0.95, -lf.len * 0.24, -lf.wid * 0.72 + bend, -lf.len * 0.72, bend * 1.4, -lf.len);
      roughCtx.bezierCurveTo(lf.wid * 0.72 + bend, -lf.len * 0.72, lf.wid * 0.95, -lf.len * 0.24, 0, 4);
      roughCtx.closePath();
      roughCtx.fill();
      roughCtx.restore();
    }

    return {
      map: toThreeTexture(colCanvas, 1, 1, true, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false, true),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false, true)
    };
  }

  /**
   * 新設：紅葉（イロハモミジ）の枝房アルファカットアウトテクスチャ (`createMomijiLeafClusterTexture`, 512×512 RGBA)
   * - しなやかな黒褐色の小枝から五裂〜七裂のカエデ葉 36枚 が重なり合う枝房（深紅 #9e1e18 〜 鮮朱 #e04224 〜 黄金橙 #f08c28）
   */
  function createMomijiLeafClusterTexture(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    colCtx.clearRect(0, 0, s, s);
    bumpCtx.fillStyle = '#808080';
    bumpCtx.fillRect(0, 0, s, s);
    roughCtx.fillStyle = '#969696';
    roughCtx.fillRect(0, 0, s, s);

    const rootX = s * 0.5;
    const rootY = s * 0.94;
    const twigs = [
      { ang: -0.74, len: 0.68, curve: -0.15, leaves: 6 },
      { ang: -0.38, len: 0.80, curve: -0.07, leaves: 7 },
      { ang: -0.04, len: 0.86, curve: 0.04, leaves: 8 },
      { ang: 0.34, len: 0.81, curve: 0.09, leaves: 8 },
      { ang: 0.72, len: 0.69, curve: 0.16, leaves: 7 }
    ]; // 合計 36枚

    const leaves = [];
    for (let b = 0; b < twigs.length; b++) {
      const tw = twigs[b];
      const tipX = rootX + Math.sin(tw.ang + tw.curve) * s * tw.len * 0.64;
      const tipY = rootY - Math.cos(tw.ang) * s * tw.len;
      const midX = rootX + Math.sin(tw.ang) * s * tw.len * 0.30;
      const midY = rootY - Math.cos(tw.ang) * s * tw.len * 0.52;

      colCtx.strokeStyle = '#33221a';
      colCtx.lineWidth = s * 0.011;
      colCtx.lineCap = 'round';
      colCtx.beginPath();
      colCtx.moveTo(rootX, rootY);
      colCtx.quadraticCurveTo(midX, midY, tipX, tipY);
      colCtx.stroke();

      bumpCtx.strokeStyle = '#bcbcbc';
      bumpCtx.lineWidth = s * 0.011;
      bumpCtx.beginPath();
      bumpCtx.moveTo(rootX, rootY);
      bumpCtx.quadraticCurveTo(midX, midY, tipX, tipY);
      bumpCtx.stroke();

      for (let k = 0; k < tw.leaves; k++) {
        const t = 0.18 + (k / Math.max(1, tw.leaves - 1)) * 0.80;
        const omt = 1 - t;
        const bx = omt * omt * rootX + 2 * omt * t * midX + t * t * tipX;
        const by = omt * omt * rootY + 2 * omt * t * midY + t * t * tipY;
        const side = k % 2 === 0 ? -1 : 1;
        const off = s * (0.04 + hash2(b * 11 + k, 3, 3109) * 0.06);
        const lang = tw.ang + side * (0.48 + hash2(b, k, 3119) * 0.38);
        const lx = bx + Math.sin(lang) * off;
        const ly = by - Math.cos(lang) * off;

        // 細い葉柄
        colCtx.strokeStyle = '#5c2a1e';
        colCtx.lineWidth = s * 0.0045;
        colCtx.beginPath();
        colCtx.moveTo(bx, by);
        colCtx.lineTo(lx, ly);
        colCtx.stroke();

        leaves.push({
          x: lx,
          y: ly,
          ang: lang + (hash2(k, b, 3137) - 0.5) * 0.5,
          rad: s * (0.095 + hash2(b * 7 + k, 5, 3163) * 0.048),
          lobes: (b + k) % 3 === 0 ? 7 : 5,
          hueMix: hash2(b * 13 + k, 9, 3181),
          layer: hash2(b * 17 + k, 11, 3191)
        });
      }
    }

    leaves.sort(function (a, b) {
      return a.layer - b.layer;
    });

    for (let i = 0; i < leaves.length; i++) {
      const lf = leaves[i];
      const hm = lf.hueMix;
      // 深紅 #9e1e18 (158,30,24) -> 鮮朱 #e04224 (224,66,36) -> 黄金橙 #f08c28 (240,140,40)
      let r0, g0, b0, r1, g1, b1;
      if (hm < 0.5) {
        const t = hm * 2.0;
        r0 = lerp(142, 198, t); g0 = lerp(24, 48, t); b0 = lerp(20, 28, t);
        r1 = lerp(196, 234, t); g1 = lerp(46, 86, t); b1 = lerp(28, 36, t);
      } else {
        const t = (hm - 0.5) * 2.0;
        r0 = lerp(198, 228, t); g0 = lerp(48, 106, t); b0 = lerp(28, 32, t);
        r1 = lerp(234, 246, t); g1 = lerp(86, 156, t); b1 = lerp(36, 44, t);
      }

      colCtx.save();
      colCtx.translate(lf.x, lf.y);
      colCtx.rotate(lf.ang);
      const grad = colCtx.createRadialGradient(0, 0, lf.rad * 0.1, 0, -lf.rad * 0.25, lf.rad);
      grad.addColorStop(0.0, 'rgb(' + clampByte(r0) + ',' + clampByte(g0) + ',' + clampByte(b0) + ')');
      grad.addColorStop(1.0, 'rgb(' + clampByte(r1) + ',' + clampByte(g1) + ',' + clampByte(b1) + ')');
      colCtx.fillStyle = grad;
      traceMapleLeafPath(colCtx, lf.rad, lf.lobes);
      colCtx.fill();

      colCtx.strokeStyle = 'rgba(78, 16, 12, 0.48)';
      colCtx.lineWidth = 1.3;
      colCtx.stroke();

      // 掌状葉脈
      colCtx.strokeStyle = 'rgba(255, 198, 112, 0.52)';
      colCtx.lineWidth = 1.3;
      for (let v = -2; v <= 2; v++) {
        const va = v * 0.42;
        colCtx.beginPath();
        colCtx.moveTo(0, lf.rad * 0.08);
        colCtx.lineTo(Math.sin(va) * lf.rad * 0.78, -Math.cos(va) * lf.rad * 0.78);
        colCtx.stroke();
      }
      colCtx.restore();

      bumpCtx.save();
      bumpCtx.translate(lf.x, lf.y);
      bumpCtx.rotate(lf.ang);
      bumpCtx.fillStyle = lf.layer > 0.5 ? '#d0d0d0' : '#a8a8a8';
      traceMapleLeafPath(bumpCtx, lf.rad, lf.lobes);
      bumpCtx.fill();
      bumpCtx.restore();

      roughCtx.save();
      roughCtx.translate(lf.x, lf.y);
      roughCtx.rotate(lf.ang);
      const rb = clampByte(108 + (1 - lf.layer) * 58);
      roughCtx.fillStyle = 'rgb(' + rb + ',' + rb + ',' + rb + ')';
      traceMapleLeafPath(roughCtx, lf.rad, lf.lobes);
      roughCtx.fill();
      roughCtx.restore();
    }

    return {
      map: toThreeTexture(colCanvas, 1, 1, true, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false, true),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false, true)
    };
  }

  /**
   * 新設：本瓦葺き・いぶし銀瓦テクスチャ (`createKawaraTileTextures`, 512×512)
   * - 丸瓦と平瓦が交互に並ぶ明確な縦畝（1リピート8列, bump=28..242）と瓦小口段差影（横6段）
   * - 銀鼠色の燻し釉薬艶（rgb(64..118, 70..124, 80..136), roughness=72..138, metalness=88..140）
   */
  function createKawaraTileTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const metalCanvas = makeCanvas(s, s);

    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const metalCtx = metalCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const metalImg = getScratchImageData(metalCtx, s, s, 3);

    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);
    const md32 = new Int32Array(metalImg.data.buffer);

    const cols = 8;
    const courses = 6;
    const invS = 1 / s;

    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const courseF = v * courses;
      const courseIdx = courseF | 0;
      const lv = courseF - courseIdx; // 0..1 瓦1段内の縦位置
      // 瓦小口の重なり段差影（lv < 0.09 が上段瓦の影落ち、lv > 0.93 が小口ハイライト端）
      const lipShadow = lv < 0.11 ? 0.50 + 0.50 * smoothstep(0.0, 0.11, lv) : 1.0;
      const lipEdge = lv > 0.93 ? 1.10 : 1.0;
      const courseTilt = 0.90 + lv * 0.14;

      const row = y * s;
      const fRow = (y & 511) << 9;

      for (let x = 0; x < s; x++) {
        const u = x * invS;
        const p = row + x;
        const xm = x & 511;

        const colF = u * cols;
        const colIdx = colF | 0;
        const lu = colF - colIdx; // 0..1

        const patina = FBM512_MACRO_B[fRow | xm];
        const grain = FBM512_DETAIL_A[fRow | xm];
        const tileVar = (HASH_256[((courseIdx & 255) << 8) + (colIdx & 255)] - 0.5) * 14.0;

        // lu ∈ [0.32..0.68] を丸瓦（半円筒凸）、それ以外を平瓦（緩やかな凹曲面）とする
        let profileH;
        let glazeSheen;
        let seamDark = 1.0;

        const dMaru = Math.abs(lu - 0.5);
        if (dMaru < 0.19) {
          const nt = dMaru / 0.19;
          const dome = Math.sqrt(Math.max(0, 1.0 - nt * nt));
          profileH = 0.56 + dome * 0.44;
          glazeSheen = 0.72 + dome * 0.28;
          if (dMaru > 0.155) {
            seamDark = 0.62 + 0.38 * ((0.19 - dMaru) / 0.035);
          }
        } else {
          // 平瓦の優美な凹カーブ (0..0.31, 0.69..1.0 -> -1..+1)
          const panU = lu < 0.5 ? (lu / 0.31) : ((lu - 0.69) / 0.31); // 0..1
          const panCentered = (panU - 0.5) * 2.0;
          const dish = panCentered * panCentered; // 端が高く中央が低い平瓦谷
          profileH = 0.10 + dish * 0.34;
          glazeSheen = 0.54 + dish * 0.24;
        }

        const shade = lipShadow * lipEdge * courseTilt * seamDark * (0.86 + patina * 0.20 + (grain - 0.5) * 0.10);
        // 銀鼠いぶし瓦 rgb(64..118, 70..124, 80..136)
        const baseLum = 64 + glazeSheen * 48 + tileVar;
        const cr = baseLum * shade;
        const cg = (baseLum + 6) * shade;
        const cb = (baseLum + 16) * shade;

        cd32[p] = packRGB(cr, cg, cb);
        bd32[p] = packGray(28 + profileH * 196 * lipShadow + grain * 18);
        rd32[p] = packGray(clampByte(72 + (1.0 - glazeSheen) * 48 + patina * 18 + (lv < 0.09 ? 36 : 0)));
        md32[p] = packGray(clampByte(88 + glazeSheen * 44 + (grain - 0.5) * 14));
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
    metalCtx.putImageData(metalImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 4, 3, true),
      bumpMap: toThreeTexture(bumpCanvas, 4, 3, false),
      roughnessMap: toThreeTexture(roughCanvas, 4, 3, false),
      metalnessMap: toThreeTexture(metalCanvas, 4, 3, false)
    };
  }

  /**
   * 古木・丸太・柱梁 512×512
   */
  function createDarkTimberTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const row = y * s;
      const nRow = (y & 511) << 9;
      const bRow = ((y << 1) & 511) << 9;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const n1 = FBM512_MACRO_B[nRow | ((x << 1) & 511)];
        const ridge = SIN_LUT[(((x * invS * 9.0 + n1 * 3.5) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const bark = FBM512_GRAIN[bRow | (x & 511)];
        const val = ridge * 0.55 + bark * 0.45;

        cd32[p] = packRGB(56 + val * 62, 32 + val * 38, 18 + val * 22);
        bd32[p] = packGray(70 + val * 165);
        rd32[p] = packGray(134 + (1 - val) * 88);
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
   * 石垣・御影石延段・石灯籠・飛石 512×512
   */
  function createStoneMasonryTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const rows = 6;
    const cols = 4;
    const invS = 1 / s;

    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const rIdx = (v * rows) | 0;
      const localV = v * rows - rIdx;
      const rowOffset = (rIdx & 1) * 0.5;
      const row = y * s;
      const dRow = (y & 511) << 9;
      const mRow = ((y << 1) & 511) << 9;

      for (let x = 0; x < s; x++) {
        const shiftedU = (x * invS * cols + rowOffset) % cols;
        const cIdx = shiftedU | 0;
        const localU = shiftedU - cIdx;
        const p = row + x;
        const xm = x & 511;

        const warp = (FBM512_DETAIL_A[dRow | xm] - 0.5) * 0.08;
        const du0 = localU + warp;
        const du1 = 1 - du0;
        const dv0 = (localV + warp) * 0.75;
        const dv1 = (1 - localV - warp) * 0.75;
        const mU = du0 < du1 ? du0 : du1;
        const mV = dv0 < dv1 ? dv0 : dv1;
        const dEdge = mU < mV ? mU : mV;

        const blockTint = (HASH_256[((rIdx & 255) << 8) + (cIdx & 255)] - 0.5) * 30;
        const speckle = FBM512_SPECKLE[dRow | xm];
        const moss = FBM512_MACRO_B[mRow | ((x << 1) & 511)];

        if (dEdge < 0.044) {
          if (moss > 0.54) {
            cd32[p] = packRGB(36 + speckle * 24, 68 + speckle * 36, 32 + speckle * 18);
          } else {
            cd32[p] = packRGB(38 + speckle * 20, 42 + speckle * 20, 46 + speckle * 22);
          }
          bd32[p] = packGray(26 + speckle * 38);
          rd32[p] = packGray(236);
        } else {
          const bevel = dEdge < 0.12 ? dEdge / 0.12 : 1;
          const base = (104 + speckle * 58 + blockTint) * (0.72 + 0.28 * bevel);
          cd32[p] = packRGB(base * 0.98, base + (moss > 0.68 ? 12 : 0), base * 1.03);
          bd32[p] = packGray(95 + bevel * 95 + speckle * 55);
          rd32[p] = packGray(168 + (1 - speckle) * 62);
        }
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

  const clothFieldCache = {};
  function getClothBaseField(s) {
    if (clothFieldCache[s]) return clothFieldCache[s];
    const total = s * s;
    const shadeArr = new Float32Array(total);
    const foldArr = new Float32Array(total);

    const bumpClothC = makeCanvas(s, s);
    const bumpSashikoC = makeCanvas(s, s);
    const bumpSkinC = makeCanvas(s, s);
    const roughClothC = makeCanvas(s, s);
    const roughSilkC = makeCanvas(s, s);

    const bClothCtx = bumpClothC.getContext('2d');
    const bSashikoCtx = bumpSashikoC.getContext('2d');
    const bSkinCtx = bumpSkinC.getContext('2d');
    const rClothCtx = roughClothC.getContext('2d');
    const rSilkCtx = roughSilkC.getContext('2d');

    const bClothImg = bClothCtx.createImageData(s, s);
    const bSkinImg = bSkinCtx.createImageData(s, s);
    const rClothImg = rClothCtx.createImageData(s, s);
    const rSilkImg = rSilkCtx.createImageData(s, s);

    const bc32 = new Int32Array(bClothImg.data.buffer);
    const bs32 = new Int32Array(bSkinImg.data.buffer);
    const rc32 = new Int32Array(rClothImg.data.buffer);
    const rs32 = new Int32Array(rSilkImg.data.buffer);

    const warpLut = new Float32Array(s);
    for (let i = 0; i < s; i++) {
      warpLut[i] = Math.sin(i * 1.45) * 0.5 + 0.5;
    }

    for (let y = 0; y < s; y++) {
      const weft = warpLut[y];
      const row = y * s;
      const fRow = (y & 511) << 9;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const weave = (x + y) & 2 ? warpLut[x] : weft;
        const fold = FBM512_MACRO_B[fRow | (x & 511)];
        foldArr[p] = fold;
        shadeArr[p] = 0.82 + weave * 0.14 + fold * 0.18;

        bc32[p] = packGray(85 + weave * 115 + fold * 40);
        bs32[p] = packGray(120 + fold * 40);
        rc32[p] = packGray(190 + (1 - weave) * 52);
        rs32[p] = packGray(112 + (1 - weave) * 60);
      }
    }

    bClothCtx.putImageData(bClothImg, 0, 0);
    bSashikoCtx.putImageData(bClothImg, 0, 0);
    bSkinCtx.putImageData(bSkinImg, 0, 0);
    rClothCtx.putImageData(rClothImg, 0, 0);
    rSilkCtx.putImageData(rSilkImg, 0, 0);

    // 刺し子ステッチの凹凸を専用バンプにも焼き込む
    bSashikoCtx.save();
    bSashikoCtx.strokeStyle = 'rgba(240, 240, 240, 0.65)';
    bSashikoCtx.lineWidth = 2.2;
    bSashikoCtx.setLineDash([7, 6]);
    const step = s / 16;
    for (let k = -s; k < s * 2; k += step) {
      bSashikoCtx.beginPath();
      bSashikoCtx.moveTo(k, 0);
      bSashikoCtx.lineTo(k + s, s);
      bSashikoCtx.stroke();
      bSashikoCtx.beginPath();
      bSashikoCtx.moveTo(k + s, 0);
      bSashikoCtx.lineTo(k, s);
      bSashikoCtx.stroke();
    }
    bSashikoCtx.restore();

    clothFieldCache[s] = {
      shadeArr: shadeArr,
      foldArr: foldArr,
      bumpClothTex: toThreeTexture(bumpClothC, 1, 1, false),
      bumpSashikoTex: toThreeTexture(bumpSashikoC, 1, 1, false),
      bumpSkinTex: toThreeTexture(bumpSkinC, 1, 1, false),
      roughClothTex: toThreeTexture(roughClothC, 1, 1, false),
      roughSilkTex: toThreeTexture(roughSilkC, 1, 1, false)
    };
    return clothFieldCache[s];
  }

  /**
   * 織布・刺し子忍者装束・のぼり旗 512×512
   */
  function createWovenClothTextures(variant, size) {
    const s = size || 512;
    const baseField = getClothBaseField(s);
    const colCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');

    const palettes = {
      INDIGO_NINJA: { r: 62, g: 106, b: 196, vr: 34, vg: 44, vb: 58 },
      PLAYER_TEAL: { r: 28, g: 150, b: 162, vr: 26, vg: 44, vb: 48 },
      CRIMSON_ACCENT: { r: 212, g: 44, b: 46, vr: 42, vg: 22, vb: 22 },
      BANNER_NORMAL: { r: 44, g: 84, b: 168, vr: 30, vg: 38, vb: 52 },
      BANNER_CHARGE: { r: 206, g: 56, b: 34, vr: 44, vg: 28, vb: 20 },
      BANNER_PARRY: { r: 192, g: 142, b: 32, vr: 52, vg: 42, vb: 18 },
      SKIN_WARM: { r: 236, g: 188, b: 154, vr: 18, vg: 15, vb: 13 }
    };
    const pal = palettes[variant] || palettes.INDIGO_NINJA;

    const colImg = colCtx.createImageData(s, s);
    const cd32 = new Int32Array(colImg.data.buffer);
    const shadeArr = baseField.shadeArr;
    const foldArr = baseField.foldArr;
    const total = s * s;
    const pr = pal.r, pg = pal.g, pb = pal.b, pvr = pal.vr, pvg = pal.vg, pvb = pal.vb;

    for (let p = 0; p < total; p++) {
      const fold = foldArr[p];
      const shade = shadeArr[p];
      cd32[p] = packRGB((pr + fold * pvr) * shade, (pg + fold * pvg) * shade, (pb + fold * pvb) * shade);
    }

    colCtx.putImageData(colImg, 0, 0);

    // 藍装束・浅葱装束には白藍/白浅葱の伝統的な刺し子破線ステッチ格子を描き込む
    if (variant === 'INDIGO_NINJA' || variant === 'PLAYER_TEAL') {
      colCtx.save();
      colCtx.strokeStyle =
        variant === 'INDIGO_NINJA' ? 'rgba(136, 178, 246, 0.36)' : 'rgba(148, 232, 238, 0.28)';
      colCtx.lineWidth = 2.1;
      colCtx.lineCap = 'round';
      colCtx.setLineDash([7, 6]);
      const step = s / 16;
      for (let k = -s; k < s * 2; k += step) {
        colCtx.beginPath();
        colCtx.moveTo(k, 0);
        colCtx.lineTo(k + s, s);
        colCtx.stroke();

        colCtx.beginPath();
        colCtx.moveTo(k + s, 0);
        colCtx.lineTo(k, s);
        colCtx.stroke();
      }
      colCtx.restore();
    }

    if (variant === 'BANNER_NORMAL' || variant === 'BANNER_CHARGE' || variant === 'BANNER_PARRY') {
      colCtx.save();
      const cx = s * 0.5;
      const cy = s * 0.46;

      colCtx.strokeStyle = variant === 'BANNER_PARRY' ? '#FFF1B8' : '#F4D58D';
      colCtx.lineWidth = 14;
      colCtx.strokeRect(24, 24, s - 48, s - 48);

      colCtx.fillStyle = 'rgba(255, 244, 214, 0.92)';
      colCtx.beginPath();
      colCtx.arc(cx, cy, s * 0.24, 0, Math.PI * 2);
      colCtx.fill();

      if (variant === 'BANNER_PARRY') {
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

    const useSashikoBump = variant === 'INDIGO_NINJA' || variant === 'PLAYER_TEAL';
    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap:
        variant === 'SKIN_WARM'
          ? baseField.bumpSkinTex
          : useSashikoBump
          ? baseField.bumpSashikoTex
          : baseField.bumpClothTex,
      roughnessMap: variant === 'BANNER_PARRY' ? baseField.roughSilkTex : baseField.roughClothTex
    };
  }

  const metalFieldCache = {};
  function getMetalBaseField(s) {
    if (metalFieldCache[s]) return metalFieldCache[s];
    const total = s * s;
    const sheenArr = new Float32Array(total);

    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const metalCanvas = makeCanvas(s, s);
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const metalCtx = metalCanvas.getContext('2d');

    const bumpImg = bumpCtx.createImageData(s, s);
    const roughImg = roughCtx.createImageData(s, s);
    const metalImg = metalCtx.createImageData(s, s);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);
    const md32 = new Int32Array(metalImg.data.buffer);

    const invS = 1 / s;
    const invTwoPi = 1 / (Math.PI * 2);

    for (let y = 0; y < s; y++) {
      const dy = y * invS - 0.5;
      const row = y * s;
      const fRow = (y & 511) << 9;
      for (let x = 0; x < s; x++) {
        const dx = x * invS - 0.5;
        const p = row + x;
        const xm = x & 511;

        const angTurns = Math.atan2(dy, dx) * invTwoPi;
        const hammer = FBM512_DETAIL_A[fRow | xm];
        const radialBrush = SIN_LUT[(((angTurns * 48 + hammer * 0.95 + 64.0) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const patina = FBM512_MACRO_B[fRow | xm];

        sheenArr[p] = 0.76 + hammer * 0.25 + radialBrush * 0.14;
        bd32[p] = packGray(95 + hammer * 110 + radialBrush * 40);
        rd32[p] = packGray(40 + (1 - hammer) * 60 + patina * 32);
        md32[p] = packGray(218 + hammer * 36);
      }
    }

    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
    metalCtx.putImageData(metalImg, 0, 0);

    metalFieldCache[s] = {
      sheenArr: sheenArr,
      bumpTex: toThreeTexture(bumpCanvas, 1, 1, false),
      roughTex: toThreeTexture(roughCanvas, 1, 1, false),
      metalTex: toThreeTexture(metalCanvas, 1, 1, false)
    };
    return metalFieldCache[s];
  }

  /**
   * 鍛造金属・青銅・黒鉄・鍍金黄金 512×512
   */
  function createForgedMetalTextures(tone, size) {
    const s = size || 512;
    const field = getMetalBaseField(s);
    const colCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');

    const tones = {
      BRONZE: { r: 186, g: 134, b: 68 },
      DARK_IRON: { r: 62, g: 68, b: 82 },
      GILDED_GOLD: { r: 242, g: 192, b: 70 }
    };
    const base = tones[tone] || tones.BRONZE;

    const colImg = colCtx.createImageData(s, s);
    const cd32 = new Int32Array(colImg.data.buffer);
    const sheenArr = field.sheenArr;
    const total = s * s;
    const br = base.r, bg = base.g, bb = base.b;

    for (let p = 0; p < total; p++) {
      const sh = sheenArr[p];
      cd32[p] = packRGB(br * sh, bg * sh, bb * sh);
    }

    colCtx.putImageData(colImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: field.bumpTex,
      roughnessMap: field.roughTex,
      metalnessMap: field.metalTex
    };
  }

  /**
   * 遣水水堀の水面 512×512
   */
  function createWaterRippleTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const v6 = v * 6 + 64.0;
      const v12 = 64.0 - v * 12;
      const row = y * s;
      const fRow = (y & 511) << 9;
      for (let x = 0; x < s; x++) {
        const u = x * invS;
        const p = row + x;

        const w1 = SIN_LUT[(((u * 10 + v6) * SIN_SIZE) | 0) & SIN_MASK];
        const w2 = SIN_LUT[(((u * 8 + v12) * SIN_SIZE) | 0) & SIN_MASK];
        const n = FBM512_DETAIL_A[fRow | (x & 511)];
        const wave = (w1 * 0.35 + w2 * 0.35) * 0.5 + 0.5;
        let cBase = wave * 0.55 + n * 0.45;
        if (cBase < 0) cBase = 0;
        else if (cBase > 1) cBase = 1;
        const caustic = cBase * cBase;

        cd32[p] = packRGB(16 + caustic * 36, 44 + caustic * 64, 70 + caustic * 78);
        bd32[p] = packGray(86 + (wave * 0.6 + n * 0.4) * 150);
        rd32[p] = packGray(10 + (1 - wave) * 18);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 4, 2, true),
      bumpMap: toThreeTexture(bumpCanvas, 4, 2, false),
      roughnessMap: toThreeTexture(roughCanvas, 4, 2, false)
    };
  }

  /**
   * 楮（こうぞ）和紙・障子・灯籠火袋 512×512
   * - 長繊維の絡み合いを強調し、emissiveMap に外周12%の木桟際減衰ビネット（中央火芯 1.0 → 木枠際 0.42）を焼き込む
   */
  function createWashiPaperTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const emisCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const emisCtx = emisCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const emisImg = emisCtx.createImageData(s, s);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);
    const ed32 = new Int32Array(emisImg.data.buffer);

    const invS = 1 / s;
    const xVigLut = new Float32Array(s);
    for (let x = 0; x < s; x++) {
      const u = x * invS;
      const dEdgeX = u < 0.5 ? u : 1.0 - u;
      xVigLut[x] = lerp(0.42, 1.0, smoothstep(0.0, 0.12, dEdgeX)) * (0.86 + 0.14 * Math.sin(u * Math.PI));
    }

    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const dEdgeY = v < 0.5 ? v : 1.0 - v;
      const yVig = lerp(0.42, 1.0, smoothstep(0.0, 0.12, dEdgeY)) * (0.78 + 0.22 * Math.sin(v * Math.PI));
      const row = y * s;
      const ym = y & 511;
      const fRow = ym << 9;

      for (let x = 0; x < s; x++) {
        const xm = x & 511;
        const p = row + x;
        const fA = FBM512_GRAIN[fRow | xm];
        const fB = FBM512_GRAIN[(xm << 9) | ym];
        const diag = FBM512_GRAIN[(((ym + xm) & 511) << 9) | ((xm * 2) & 511)];
        const fiber = fA * 0.38 + fB * 0.38 + diag * 0.24;

        cd32[p] = packRGB(214 + fiber * 34, 188 + fiber * 34, 146 + fiber * 28);
        bd32[p] = packGray(96 + fiber * 134);
        rd32[p] = packGray(174 + (1 - fiber) * 60);

        const vig = Math.max(0.42, xVigLut[x] * yVig);
        const tr = vig * (0.78 + (1.0 - fiber) * 0.30);
        ed32[p] = packRGB(252 * tr, 198 * tr, 124 * tr);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
    emisCtx.putImageData(emisImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false, true),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false, true),
      emissiveMap: toThreeTexture(emisCanvas, 1, 1, true, true)
    };
  }

  /**
   * 竹幹の維管束・節ワックス艶テクスチャ 512×512
   */
  function createBambooTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const segPhase = (y * invS * 4) % 1;
      const nodeDist = segPhase < 0.5 ? segPhase : 1 - segPhase;
      const isNodeGroove = nodeDist < 0.022;
      const isWaxRing = !isNodeGroove && nodeDist < 0.055;
      const row = y * s;
      const mRow = (y & 511) << 9;
      const sy = y & 511;

      for (let x = 0; x < s; x++) {
        const p = row + x;
        const streak = FBM512_GRAIN[(((x * 2) & 511) << 9) | sy];
        const mottling = FBM512_MACRO_B[mRow | (x & 511)];

        let lum = 192 + streak * 44 + (mottling - 0.5) * 24;
        if (isNodeGroove) lum *= 0.52;
        else if (isWaxRing && lum * 1.12 < 248) lum *= 1.12;
        else if (isWaxRing) lum = 248;

        cd32[p] = packRGB(lum * 0.92, lum * 1.05, lum * 0.86);
        bd32[p] = packGray(isNodeGroove ? 38 : isWaxRing ? 225 : 112 + streak * 74);
        rd32[p] = packGray(isNodeGroove ? 195 : isWaxRing ? 168 : 72 + (1 - streak) * 46);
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
   * 高彩度プラズマ渦紋 512×512
   */
  function createEnergyOrbTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const emisCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    const emisCtx = emisCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const emisImg = emisCtx.createImageData(s, s);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);
    const ed32 = new Int32Array(emisImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const v3 = v * 3.0 + 64.0;
      const v4 = 64.0 - v * 4.0;
      const row = y * s;
      const fRow = (y & 511) << 9;
      for (let x = 0; x < s; x++) {
        const u = x * invS;
        const p = row + x;
        const xm = x & 511;

        const turb = FBM512_DETAIL_A[fRow | xm];
        const macro = FBM512_MACRO_B[fRow | xm];
        const spiralA = SIN_LUT[(((u * 5.0 + v3 + turb * 1.85) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const spiralB = SIN_LUT[(((u * 3.0 + v4 + macro * 2.1) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const mix = spiralA * 0.62 + spiralB * 0.38;
        const filament = mix * mix * (0.4 + 0.6 * mix);

        cd32[p] = packRGB(10 + filament * 54, 28 + filament * 168, 68 + filament * 187);
        ed32[p] = packRGB(16 + filament * 224, 36 + filament * 214, 72 + filament * 183);
        bd32[p] = packGray(64 + spiralA * 176);
        rd32[p] = packGray(18 + (1 - filament) * 38);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
    emisCtx.putImageData(emisImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 1, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 1, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 1, 1, false),
      emissiveMap: toThreeTexture(emisCanvas, 1, 1, true)
    };
  }

  /**
   * 本朱漆テクスチャ (`createUrushiLacquerTextures`, 512×512)
   * - 深みのある本朱漆 rgb(214, 42, 30)、轆轤（ろくろ）挽きの微細同心円杢、roughness=32..52 (鏡面濡れ漆艶)
   */
  function createUrushiLacquerTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v18 = y * invS * 18 + 64.0;
      const gRow = (y & 511) << 9;
      const row = y * s;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const grain = FBM512_GRAIN[gRow | ((x << 1) & 511)];
        const latheRing = SIN_LUT[(((v18 + grain * 0.24) * SIN_SIZE) | 0) & SIN_MASK] * 0.5 + 0.5;
        const depth = 0.90 + latheRing * 0.08 + grain * 0.08;

        cd32[p] = packRGB(214 * depth, 42 * depth, 30 * depth);
        bd32[p] = packGray(120 + latheRing * 28);
        rd32[p] = packGray(32 + (1 - latheRing) * 20);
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
   * 白壁土塀・火の見隅櫓用の灰白漆喰テクスチャ (`createShikkuiPlasterTextures`, 512×512)
   */
  function createShikkuiPlasterTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const weatherDamp = v > 0.72 ? 1.0 - 0.15 * smoothstep(0.72, 1.0, v) : 1.0;
      const tRow = (y & 511) << 9;
      const fRow = ((y << 1) & 511) << 9;
      const row = y * s;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const x2 = (x << 1) & 511;
        const trowel = FBM512_MACRO_B[tRow | (x & 511)];
        const fine = FBM512_SPECKLE[fRow | x2];
        const shade = (0.90 + trowel * 0.15 + (fine - 0.5) * 0.08) * weatherDamp;

        cd32[p] = packRGB(178 * shade, 172 * shade, 160 * shade);
        bd32[p] = packGray(96 + trowel * 95 + fine * 35);
        rd32[p] = packGray(204 + (1 - trowel) * 36);
      }
    }

    colCtx.putImageData(colImg, 0, 0);
    bumpCtx.putImageData(bumpImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);

    return {
      map: toThreeTexture(colCanvas, 2, 1, true),
      bumpMap: toThreeTexture(bumpCanvas, 2, 1, false),
      roughnessMap: toThreeTexture(roughCanvas, 2, 1, false)
    };
  }

  /**
   * 筍（タケノコ）竹皮テクスチャ (`createTakenokoHuskTextures`, 512×512)
   */
  function createTakenokoHuskTextures(size) {
    const s = size || 512;
    const colCanvas = makeCanvas(s, s);
    const bumpCanvas = makeCanvas(s, s);
    const roughCanvas = makeCanvas(s, s);
    const colCtx = colCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');

    const colImg = getScratchImageData(colCtx, s, s, 0);
    const bumpImg = getScratchImageData(bumpCtx, s, s, 1);
    const roughImg = getScratchImageData(roughCtx, s, s, 2);
    const cd32 = new Int32Array(colImg.data.buffer);
    const bd32 = new Int32Array(bumpImg.data.buffer);
    const rd32 = new Int32Array(roughImg.data.buffer);

    const invS = 1 / s;
    for (let y = 0; y < s; y++) {
      const v = y * invS;
      const overlap = smoothstep(0.0, 0.16, (v * 6) % 1);
      const greenTip = (1 - v) * 28;
      const sy = y & 511;
      const dRow = ((y << 1) & 511) << 9;
      const row = y * s;
      for (let x = 0; x < s; x++) {
        const p = row + x;
        const stripe = FBM512_GRAIN[(((x << 2) & 511) << 9) | sy];
        const spot = FBM512_DETAIL_A[dRow | ((x << 1) & 511)];
        const val = (0.70 + stripe * 0.34 - (spot > 0.62 ? 0.18 : 0)) * (0.74 + 0.26 * overlap);

        cd32[p] = packRGB(122 * val, 90 * val + greenTip, 54 * val);
        bd32[p] = packGray(70 + overlap * 120 + stripe * 50);
        rd32[p] = packGray(190 + (1 - stripe) * 45);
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
   * 乗算合成用 円形放射接触影（Contact AO 512×512）
   * - 外縁 rgba(255, 255, 255, 0.0) → 中心接地核 rgba(18, 12, 10, 0.90) へ滑らかに遷移
   */
  function createContactAOTexture(size) {
    const s = size || 512;
    const canvas = makeCanvas(s, s);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, s, s);
    const grad = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.02, s * 0.5, s * 0.5, s * 0.49);
    grad.addColorStop(0.0, 'rgba(18, 12, 10, 0.90)');
    grad.addColorStop(0.36, 'rgba(28, 20, 16, 0.62)');
    grad.addColorStop(0.72, 'rgba(110, 96, 88, 0.22)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    applyTextureColorSpace(tex, true);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 乗算合成用 角丸長方形SDFベースの形状適合型接触影 (`createRectContactAOTexture`, 512×512)
   * - 外縁 rgba(255, 255, 255, 0.0) → 中心接地核 rgba(18, 12, 10, 0.90)
   */
  function createRectContactAOTexture(size) {
    const s = size || 512;
    const canvas = makeCanvas(s, s);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(s, s);
    const d32 = new Int32Array(img.data.buffer);

    const halfInner = 0.28;
    const cornerR = 0.06;
    const falloff = 0.155;
    const invS = 1 / s;

    for (let y = 0; y < s; y++) {
      const qy = Math.abs(y * invS - 0.5) - halfInner;
      const outY2 = qy > 0 ? qy * qy : 0;
      const row = y * s;
      for (let x = 0; x < s; x++) {
        const qx = Math.abs(x * invS - 0.5) - halfInner;
        let sdf;
        if (qx <= 0 && qy <= 0) {
          sdf = (qx > qy ? qx : qy) - cornerR;
        } else {
          const outX2 = qx > 0 ? qx * qx : 0;
          sdf = Math.sqrt(outX2 + outY2) - cornerR;
        }

        let fall = 0.0;
        if (sdf <= 0) {
          fall = 1.0;
        } else if (sdf < falloff) {
          const t = 1.0 - sdf / falloff;
          fall = t * t * (3 - 2 * t);
        }

        if (fall <= 0.0) {
          d32[row + x] = packRGBA(255, 255, 255, 0);
        } else {
          const r = 255 - (255 - 18) * fall;
          const g = 255 - (255 - 12) * fall;
          const b = 255 - (255 - 10) * fall;
          d32[row + x] = packRGBA(r, g, b, fall * 0.90 * 255);
        }
      }
    }

    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    applyTextureColorSpace(tex, true);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 遠景谷間を低く漂う夕靄ベールテクスチャ (`createMistRibbonTexture`, 512×256)
   */
  function createMistRibbonTexture(width, height) {
    const w = width || 512;
    const h = height || 256;
    const canvas = makeCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(w, h);
    const d32 = new Int32Array(img.data.buffer);

    const invW = 1 / w;
    const invH = 1 / h;
    const uFadeLut = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      uFadeLut[x] = Math.pow(Math.sin(x * invW * Math.PI), 0.95);
    }
    const baseBGR = (118 << 16) | (82 << 8) | 96;

    for (let y = 0; y < h; y++) {
      const vFade = Math.pow(Math.sin(y * invH * Math.PI), 1.75);
      const row = y * w;
      const wRow = ((y << 1) & 511) << 9;
      for (let x = 0; x < w; x++) {
        const wisp = FBM512_MACRO_A[wRow | ((x << 1) & 511)];
        const aByte = clampByte(uFadeLut[x] * vFade * (0.42 + wisp * 0.58) * 92);
        d32[row + x] = (aByte << 24) | baseBGR;
      }
    }

    ctx.putImageData(img, 0, 0);
    return toThreeTexture(canvas, 1, 1, true, true);
  }

  /**
   * 全プロシージャルテクスチャ一括生成（合計 < 200ms）
   */
  function buildAllTextures() {
    const karesansui = createKaresansuiGravelTextures(1024, 1024);
    return {
      hinokiFloor: createHinokiFloorTextures(1024, 1024),
      karesansuiGravel: karesansui,
      courtyardGround: karesansui,
      forestMossSoil: createForestMossSoilTextures(1024, 1024),
      bambooLeafCluster: createBambooLeafClusterTexture(1024),
      momijiLeafCluster: createMomijiLeafClusterTexture(512),
      kawaraTile: createKawaraTileTextures(512),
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
      takenokoHusk: createTakenokoHuskTextures(512),
      urushiVermilion: createUrushiLacquerTextures(512),
      shikkuiPlaster: createShikkuiPlasterTextures(512),
      energyOrb: createEnergyOrbTextures(512),
      contactAO: createContactAOTexture(512),
      contactAORect: createRectContactAOTexture(512),
      mistRibbon: createMistRibbonTexture(512, 256)
    };
  }

  // V8 JIT 事前ウォームアップ（16x16極小バッファでピクセルカーネルを即時最適化コンパイル）
  if (typeof document !== 'undefined' && typeof THREE !== 'undefined') {
    createHinokiFloorTextures(16, 16);
    createKaresansuiGravelTextures(16, 16);
    createForestMossSoilTextures(16, 16);
  }

  return {
    applyTextureColorSpace: applyTextureColorSpace,
    createHinokiFloorTextures: createHinokiFloorTextures,
    createKaresansuiGravelTextures: createKaresansuiGravelTextures,
    createCourtyardGroundTextures: createKaresansuiGravelTextures,
    createForestMossSoilTextures: createForestMossSoilTextures,
    createBambooLeafClusterTexture: createBambooLeafClusterTexture,
    createMomijiLeafClusterTexture: createMomijiLeafClusterTexture,
    createKawaraTileTextures: createKawaraTileTextures,
    createDarkTimberTextures: createDarkTimberTextures,
    createStoneMasonryTextures: createStoneMasonryTextures,
    createWovenClothTextures: createWovenClothTextures,
    createForgedMetalTextures: createForgedMetalTextures,
    createWaterRippleTextures: createWaterRippleTextures,
    createWashiPaperTextures: createWashiPaperTextures,
    createBambooTextures: createBambooTextures,
    createTakenokoHuskTextures: createTakenokoHuskTextures,
    createUrushiLacquerTextures: createUrushiLacquerTextures,
    createShikkuiPlasterTextures: createShikkuiPlasterTextures,
    createEnergyOrbTextures: createEnergyOrbTextures,
    createContactAOTexture: createContactAOTexture,
    createRectContactAOTexture: createRectContactAOTexture,
    createMistRibbonTexture: createMistRibbonTexture,
    buildAllTextures: buildAllTextures
  };
});
