'use strict';
// ASTRAVEIL フル3D: タイル格子 → 連続した地形データ(高さ・法線・材質・草の密度)。CPUだけで動く。
// X.world が他の全員の足場になる:
//   X.world.heightAt(X,Z) 近景マップの高さ(m)   X.world.outer(X,Z) 遠景も含む高さ
//   X.world.sample(name,X,Z) name: path water pit cliff wall tall grass ...(0..1)
//   X.world.occlude(X,Z,r,k) 置いた物の足元を暗くする(build中のみ)
(() => {
  const X = G.gfx,
    N = X.noise,
    S = N.smooth;
  const TM = 1.6,
    R = 0.4,
    MARG = 28.8; // タイルm / テクセルm / 外周の余白m
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const W = (X.world = { TM, R, MARG, waterY: -0.34, fogBase: 0, ready: false });

  const CLS = {
    path: '=',
    water: '~',
    pit: '_',
    cliff: '^',
    wall: '#* ',
    sand: 's',
    lava: 'l',
    tall: 'h',
    thick: ',',
    flower: 'F',
    tree: 'T',
    house: 'w',
    crystal: 'c',
    slab: 'frgDM',
    bridge: 'b',
    vent: 'o',
  };
  W.CLS = CLS;

  // 小分けに進める版。yield のたびに1コマ休める(題字やゾーン名の裏で作るため)
  W.steps = function* (zone) {
    const g = G.world.S,
      tw = g.tw,
      th = g.th,
      bio = X.biomeOf(zone);
    W.zone = zone;
    W.w = tw * TM;
    W.d = th * TM;
    W.bio = bio;
    const nx = (W.nx = Math.round((W.w + 2 * MARG) / R) + 1),
      nz = (W.nz = Math.round((W.d + 2 * MARG) / R) + 1),
      n = nx * nz;
    W.ox = -MARG;
    W.oz = -MARG;
    X.frame.set4('uMap', W.ox - R / 2, W.oz - R / 2, 1 / (nx * R), 1 / (nz * R));
    // 外側の地形は country.js が焼いた遠くの国。描く網と同じ高さを返す(ゾーンの内側では0)
    W.ready = false;
    yield* X.country.steps(zone, bio, W.w, W.d);
    const far = X.country.ready;
    W.surf = (x, z) => (far && Math.max(-x, x - W.w, -z, z - W.d) > 0 ? X.country.heightAt(x, z) : 0);
    W.forestAt = (x, z) => (far ? X.country.forest(x, z) : 0);
    // 使われている種別だけ場を作る
    const flat = g.grid.join ? g.grid : [],
      used = {},
      gateOpen = {};
    const lut = new Uint8Array(256);
    const names = Object.keys(CLS);
    names.forEach((k, i) => {
      for (const ch of CLS[k]) lut[ch.charCodeAt(0)] = i + 1;
    });
    for (const row of flat)
      for (const ch of row) {
        const i = lut[ch.charCodeAt(0)];
        if (i) used[names[i - 1]] = 1;
      }
    const D = (W.D = {});
    for (const k in used) D[k] = new Float32Array(n);
    const code = new Uint8Array(n);
    const inner = new Float32Array(n);
    const tileCh = (x, z) => (x < 0 || z < 0 || x >= W.w || z >= W.d ? '' : flat[Math.floor(z / TM)][Math.floor(x / TM)]);
    const edgeCh = (tx, tz) => {
      // 外は最寄りの縁タイルを延ばす(道と壁だけ)
      const c = flat[clamp(tz, 0, th - 1)][clamp(tx, 0, tw - 1)];
      return c;
    };
    for (let j = 0, i = 0; j < nz; j++) {
      if (j % 32 === 31) yield null;
      for (let k = 0; k < nx; k++, i++) {
        const x = W.ox + k * R,
          z = W.oz + j * R;
        const wx = x + N.perlin(x * 0.52, z * 0.52) * 0.4 + N.perlin(x * 1.65 + 9, z * 1.65) * 0.17;
        const wz = z + N.perlin(x * 0.52 + 31, z * 0.52 + 17) * 0.4 + N.perlin(x * 1.65, z * 1.65 + 13) * 0.17;
        const tx = Math.floor(wx / TM),
          tz = Math.floor(wz / TM),
          ins = tx >= 0 && tz >= 0 && tx < tw && tz < th;
        const c = edgeCh(tx, tz),
          id = lut[c.charCodeAt(0)];
        const dx = Math.max(-x, x - W.w, 0),
          dz = Math.max(-z, z - W.d, 0),
          d = Math.hypot(dx, dz);
        inner[i] = d;
        if (id && (ins || (c === '=' && d < 26) || c === '~' || ('#* '.includes(c) && d < 3) || c === 'g')) {
          D[names[id - 1]][i] = 1;
          code[i] = id;
        }
      }
    }
    // 箱ぼかし(分離)。r はテクセル
    const tmp = new Float32Array(n);
    const blur = (a, r, it = 1) => {
      for (let q = 0; q < it; q++) {
        const w = 1 / (2 * r + 1);
        for (let j = 0; j < nz; j++) {
          let s = 0;
          const o = j * nx;
          for (let k = -r; k <= r; k++) s += a[o + clamp(k, 0, nx - 1)];
          for (let k = 0; k < nx; k++) {
            tmp[o + k] = s * w;
            s += a[o + Math.min(nx - 1, k + r + 1)] - a[o + Math.max(0, k - r)];
          }
        }
        for (let k = 0; k < nx; k++) {
          let s = 0;
          for (let j = -r; j <= r; j++) s += tmp[clamp(j, 0, nz - 1) * nx + k];
          for (let j = 0; j < nz; j++) {
            a[j * nx + k] = s * w;
            s += tmp[Math.min(nz - 1, j + r + 1) * nx + k] - tmp[Math.max(0, j - r) * nx + k];
          }
        }
      }
      return a;
    };
    const zero = new Float32Array(n),
      get = k => D[k] || zero,
      copy = a => Float32Array.from(a);
    const flatten = new Float32Array(n);
    for (const k of ['path', 'slab', 'bridge', 'house', 'water', 'pit', 'lava', 'vent'])
      if (D[k]) for (let i = 0; i < n; i++) if (D[k][i]) flatten[i] = 1;
    blur(flatten, 4, 2);
    const waterB = D.water ? blur(copy(D.water), 3, 2) : zero;
    if (D.bridge && D.water) {
      const b = copy(D.bridge);
      blur(b, 2, 2);
      for (let i = 0; i < n; i++) waterB[i] = Math.min(1, waterB[i] + b[i]);
    }
    const pitB = D.pit ? blur(copy(D.pit), 1, 1) : zero,
      cliffB = D.cliff ? blur(copy(D.cliff), 1, 1) : zero,
      wallB = D.wall ? blur(copy(D.wall), 1, 1) : zero;
    const lavaB = D.lava ? blur(copy(D.lava), 1, 2) : zero;
    const pathB = D.path ? blur(copy(D.path), 1, 1) : zero,
      pathW = D.path ? blur(copy(D.path), 4, 2) : zero;
    const slabB = D.slab ? blur(copy(D.slab), 1, 1) : zero,
      sandB = D.sand ? blur(copy(D.sand), 3, 2) : zero;
    const tallB = D.tall ? blur(copy(D.tall), 1, 1) : zero,
      thickB = D.thick ? blur(copy(D.thick), 1, 1) : zero,
      treeB = D.tree ? blur(copy(D.tree), 2, 1) : zero;
    const houseB = D.house ? blur(copy(D.house), 1, 1) : zero;
    W.B = {
      water: waterB,
      pit: pitB,
      cliff: cliffB,
      wall: wallB,
      path: pathB,
      pathW,
      slab: slabB,
      sand: sandB,
      tall: tallB,
      tree: treeB,
      house: houseB,
      lava: lavaB,
      thick: thickB,
    };

    // 出口のまわり(外へ12m)は壁と土手を低くする。着いた時のカメラはここに居る
    const mouths = (W.mouths = (zone.exits || []).map(e => {
      const dx = e.x <= 0 && e.h >= e.w ? -1 : e.x + e.w >= tw && e.h >= e.w ? 1 : 0;
      return { x: (e.x + e.w / 2) * TM, z: (e.y + e.h / 2) * TM, dx, dz: dx ? 0 : e.y <= 0 ? -1 : 1, w: ((dx ? e.h : e.w) * TM) / 2 };
    }));
    // 出口の口からの横のはみ出し(m)。口の前後にいなければ 1e9
    W.mouthGap = (x, z, back = 1.9, out = 14) => {
      let r = 1e9;
      for (const m of mouths) {
        const o = m.dx ? (x - m.x) * m.dx : (z - m.z) * m.dz;
        if (o < -back || o > out) continue;
        r = Math.min(r, Math.abs(m.dx ? z - m.z : x - m.x) - m.w - Math.max(0, o - 1) * 0.12);
      }
      return r;
    };

    const rim = (W.rim = bio.rimH === undefined ? Math.min(bio.wallH, 1.5) : bio.rimH),
      solidFloor = !!bio.floor;
    const H = (W.H = new Float32Array(n)),
      amp = bio.amp;
    const HS = (W.HS = new Float32Array(n));
    for (let j = 0, i = 0; j < nz; j++) {
      if (j % 32 === 31) yield null;
      for (let k = 0; k < nx; k++, i++) {
        const x = W.ox + k * R,
          z = W.oz + j * R,
          d = inner[i];
        let h = 0;
        if (amp)
          h =
            (N.perlin(x / 13 + 3, z / 13) * 0.75 + N.perlin(x / 5.2, z / 5.2 + 5) * 0.25) *
            amp *
            (1 - 0.85 * Math.min(1, flatten[i] * 1.4));
        if (!solidFloor) h += N.perlin(x / 1.7, z / 1.7) * 0.035;
        const gap = mouths.length ? W.mouthGap(x, z) : 1e9;
        const low = gap < 4.6 ? S(0.8, 4.4, gap) : 1;
        const p = pathB[i];
        if (p > 0) h -= 0.07 * S(0.25, 0.8, p) + 0.03 * p * N.perlin(x * 1.3, z * 1.3); // 踏み固められて少し沈む
        if (treeB[i] > 0) h += 0.3 * low * S(0.15, 0.8, treeB[i]) * (0.6 + 0.8 * N.perlin(x / 3, z / 3 + 8)); // 縁の土手
        if (d > 0 && far) h += X.country.texH(x, z) * S(0, 9, d) * (1 - Math.min(1, waterB[i] * 1.5));
        const wl = wallB[i];
        if (wl > 0 && !solidFloor) {
          const lump = N.fbm(x / 3.1, z / 3.1, 3);
          const qx = clamp(Math.floor(x / TM), 0, tw - 1),
            qz = clamp(Math.floor(z / TM), 0, th - 1);
          // 縁の壁は低くして、向こうの景色を見せる(当たり判定は同じ)
          const wh = rim + (bio.wallH - rim) * S(1.5, 2.6, Math.min(x, z, W.w - x, W.d - z) / TM);
          const top = '*' === flat[qz][qx] ? wh * 0.5 + lump * 0.9 : wh + lump * 0.45 * wh;
          const w2 = wl + 0.16 * N.perlin(x / 1.5 + 4, z / 1.5) + 0.07 * N.perlin(x / 0.7, z / 0.7 + 9),
            lg = 0.38 + 0.22 * N.perlin(x / 5 + 1, z / 5 + 6);
          const cur = lg * S(0.24, 0.4, w2) + (1 - lg) * S(0.52, 0.78, w2);
          h = Math.max(h, h * (1 - cur) + top * cur * (0.06 + 0.94 * low));
        }
        const cl = cliffB[i];
        if (cl > 0) h += (2.7 + 0.5 * N.fbm(x / 4, z / 4, 2)) * S(0.3, 0.72, cl);
        const wt = waterB[i];
        if (wt > 0) {
          const e = clamp(0.62 * S(0.16, 0.62, wt + 0.06 * N.perlin(x / 1.4, z / 1.4)) + 0.38 * S(0.55, 0.98, wt), 0, 1);
          h = h * (1 - e) - 1.1 * e - 0.25 * e * (0.5 + 0.5 * N.perlin(x / 4, z / 4));
        }
        HS[i] = h;
        const pt = pitB[i];
        if (pt > 0) {
          // 縁は欠けた岩の線にし、途中に一段だけ棚を残す
          const p2 = pt + (0.13 * N.perlin(x / 1.7 + 9, z / 1.7) + 0.07 * N.perlin(x / 0.6, z / 0.6 + 2)) * S(0.02, 0.2, pt);
          h -= 2.2 * S(0.36, 0.5, p2) + 14.8 * S(0.52, 0.8, p2);
        }
        const lv = lavaB[i];
        if (lv > 0) h -= S(0.2, 0.7, lv) * 0.28;
        H[i] = h;
      }
    }
    // 遮蔽: 周りより低い所と、壁ぎわを暗く
    const ao = (W.AO = new Float32Array(n)),
      hb = blur(copy(H), 3, 2);
    for (let i = 0; i < n; i++) ao[i] = clamp(1 - Math.max(0, hb[i] - H[i]) * 0.42, 0.22, 1);

    // ---- 材質 ----
    const M1 = (W.M1 = new Uint8Array(n * 4)),
      M2 = (W.M2 = new Uint8Array(n * 4)),
      NX = (W.NX = new Float32Array(n)),
      NZ = (W.NZ = new Float32Array(n));
    const dn = Math.min(1, bio.dens),
      slabK = bio.slab || 0;
    for (let j = 0, i = 0; j < nz; j++) {
      if (j % 32 === 31) yield null;
      for (let k = 0; k < nx; k++, i++) {
        const x = W.ox + k * R,
          z = W.oz + j * R;
        const l = H[i - (k > 0 ? 1 : 0)],
          r = H[i + (k < nx - 1 ? 1 : 0)],
          u = H[i - (j > 0 ? nx : 0)],
          b = H[i + (j < nz - 1 ? nx : 0)];
        let gx = (l - r) / (2 * R),
          gz = (u - b) / (2 * R);
        const il = 1 / Math.hypot(gx, 1, gz);
        NX[i] = gx * il;
        NZ[i] = gz * il;
        const slope = 1 - il,
          n1 = N.perlin(x / 2.6 + 7, z / 2.6),
          n2 = N.perlin(x / 9, z / 9 + 4),
          n3 = N.fbm(x / 24 + 2, z / 24, 2);
        const rut = pathB[i];
        let dirt = clamp(rut * 1.25 + (rut > 0.02 ? n1 * 0.22 : 0), 0, 1);
        // 道の外にも土がのぞく
        dirt = Math.max(dirt, S(0.46, 0.75, n1 * 0.6 + n2 * 0.55) * 0.75 * (1 - tallB[i]));
        const wet = S(0.14, 0.45, waterB[i]);
        dirt = Math.max(dirt, wet);
        const rock = clamp(
          Math.max(
            S(0.1, 0.3, slope + n1 * 0.05) * (1 - 0.9 * S(0.03, 0.12, waterB[i])),
            wallB[i] * 1.2,
            pitB[i] * 0.9,
            cliffB[i] * 0.9
          ),
          0,
          1
        );
        const slab = Math.max(slabB[i], slabK * S(0.35, 0.75, rut) * S(-0.35, 0.05, n1 + 0.25));
        const sand = clamp(
          sandB[i] * 1.2 + (bio.sur === 'sea' ? S(0.05, 0.3, waterB[i]) : bio.sur === 'seabed' ? S(0.0, 0.35, n3 + n1 * 0.2) : 0),
          0,
          1
        );
        let gr =
          dn *
          (1 - S(0.1, 0.62, rut * 1.15 + n1 * 0.1 * S(0, 0.2, rut))) *
          (1 - rock) *
          (1 - S(0.16, 0.42, waterB[i])) *
          (1 - slab) *
          (1 - 0.92 * sand) *
          (1 - S(0.2, 0.6, houseB[i])) *
          (1 - S(0.1, 0.5, lavaB[i]));
        if (dirt > 0.3 && rut < 0.1) gr *= 1 - 0.75 * S(0.35, 0.7, dirt);
        if (D.vent) gr *= 1 - D.vent[i];
        if (bio.dens < 0.6) gr *= S(-0.25, 0.35, n2 + n1 * 0.5 + bio.dens - 0.35);
        M1[i * 4] = dirt * 255;
        M1[i * 4 + 1] = rock * 255;
        M1[i * 4 + 2] = gr * 255;
        // 特別な床では砂の欄を「光るタイル」の印に使う
        M1[i * 4 + 3] = solidFloor ? (tileCh(x, z) === 'g' ? 255 : 0) : sand * 255;
        let gh = 0.33 + 0.2 * n2 + 0.22 * S(0.0, 0.6, n3) + 0.14 * thickB[i] + 0.55 * tallB[i];
        gh *= bio.hgt * (1 - 0.55 * S(0.02, 0.5, pathW[i] * (1 - tallB[i]))); // 道端は低い
        gh += 0.1 * S(0.1, 0.5, treeB[i]) + 0.22 * S(0.03, 0.2, waterB[i]) * S(-0.2, 0.4, n1);
        M2[i * 4] = clamp(gh, 0, 1) * 255;
        M2[i * 4 + 2] = clamp(0.5 * S(0.15, 0.7, n2 * 0.7 + n3 * 0.6) * bio.dry + 0.35 * tallB[i] * S(-0.2, 0.5, n1), 0, 1) * 255;
        M2[i * 4 + 3] = slab * 255;
      }
    }
    W.code = code;
    W.dist = inner;
    W.ready = true;
    W.waterMask = waterB;
    // 奈落・雲海の霧の基準
    W.cloudY = far && bio.far.clouds !== undefined ? bio.far.clouds : null;
    W.fogBase = bio.fogY !== undefined ? bio.fogY : W.cloudY !== null ? W.cloudY : 0;
    // 沖の水面(海だけ。湖は遠くの国が自分で描く)
    W.farWater = bio.far.sea ? W.waterY : null;
  };
  W.build = zone => {
    for (const _ of W.steps(zone)) void _;
  };
  // 物の足元の接地影を焼き込む
  W.occlude = (x, z, r, k) => {
    const nx = W.nx,
      i0 = Math.max(0, Math.floor((x - r - W.ox) / R)),
      i1 = Math.min(nx - 1, Math.ceil((x + r - W.ox) / R)),
      j0 = Math.max(0, Math.floor((z - r - W.oz) / R)),
      j1 = Math.min(W.nz - 1, Math.ceil((z + r - W.oz) / R));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const q = Math.hypot(W.ox + i * R - x, W.oz + j * R - z) / r;
        if (q < 1) {
          const a = 1 - q * q;
          W.AO[j * nx + i] *= 1 - k * a * a;
        }
      }
  };
  W.thin = (x, z, r, k) => {
    // 草を薄くする
    const nx = W.nx,
      i0 = Math.max(0, Math.floor((x - r - W.ox) / R)),
      i1 = Math.min(nx - 1, Math.ceil((x + r - W.ox) / R)),
      j0 = Math.max(0, Math.floor((z - r - W.oz) / R)),
      j1 = Math.min(W.nz - 1, Math.ceil((z + r - W.oz) / R));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const q = Math.hypot(W.ox + i * R - x, W.oz + j * R - z) / r;
        if (q < 1) {
          const o = (j * nx + i) * 4 + 2;
          W.M1[o] = W.M1[o] * (1 - k * (1 - q * q));
        }
      }
  };
  // 双線形の読み取り
  const bil = (A, x, z) => {
    const nx = W.nx;
    let u = (x - W.ox) / R,
      v = (z - W.oz) / R;
    u = clamp(u, 0, nx - 1.001);
    v = clamp(v, 0, W.nz - 1.001);
    const i = u | 0,
      j = v | 0,
      f = u - i,
      g = v - j,
      o = j * nx + i;
    return (A[o] * (1 - f) + A[o + 1] * f) * (1 - g) + (A[o + nx] * (1 - f) + A[o + nx + 1] * f) * g;
  };
  W.heightAt = (x, z) => (W.ready ? bil(W.H, x, z) : 0);
  // 立っている高さ: 奈落の上を跳んでいる間も、底ではなく縁の高さを返す
  // 橋と桟橋(b)の上では、板の高さより下へは沈まない
  const DECK = 0.09;
  W.standAt = (x, z) => {
    if (!W.ready) return 0;
    const y = Math.max(bil(W.H, x, z), bil(W.HS, x, z) - 0.3);
    return y < DECK && W.tileAt(x, z) === 'b' ? DECK : y;
  };
  W.inMap = (x, z) => x > W.ox + 1 && z > W.oz + 1 && x < W.w + MARG - 1 && z < W.d + MARG - 1;
  W.anyHeight = (x, z) => (W.inMap(x, z) ? bil(W.H, x, z) : W.surf(x, z));
  W.sample = (k, x, z) => (W.B && W.B[k] && W.B[k].length > 1 ? bil(W.B[k], x, z) : 0);
  W.grassAt = (x, z) => {
    const i = clamp(Math.round((z - W.oz) / R), 0, W.nz - 1) * W.nx + clamp(Math.round((x - W.ox) / R), 0, W.nx - 1);
    return W.M1[i * 4 + 2] / 255;
  };
  W.normalAt = (o, x, z) => {
    const e = 0.4;
    const a = W.anyHeight(x - e, z) - W.anyHeight(x + e, z),
      b = W.anyHeight(x, z - e) - W.anyHeight(x, z + e);
    const l = 1 / Math.hypot(a, 2 * e, b);
    o[0] = a * l;
    o[1] = 2 * e * l;
    o[2] = b * l;
    return o;
  };
  W.tileAt = (x, z) => G.world.tile(Math.floor(x / TM), Math.floor(z / TM));
})();
