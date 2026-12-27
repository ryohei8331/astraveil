'use strict';
// 衣装だんす(js/models/folk.js)から部品を選び、体格と顔だちを変えて1人ぶんのモデルに組み立てる。
//   G.gfx.wardrobe.build('mireille', { parts: ['faceF', 'h_bun', ...], body: {...}, face: {...}, slots: {...}, pal: {...} })
//   G.gfx.wardrobe.dress(I, 'mireille')   … instance('folk') をその人に着せ替える
// 組み立てた結果は1回の描画で済み、画像は全員で1組を共有する。1人あたり 10ms ほどかかるので、初めて現れたときに1回だけ行う。
(function () {
  const G = (window.G = window.G || {});
  const gfx = (G.gfx = G.gfx || {});
  const SRC = 'folk';
  const EYE = 1.565; // 目の高さ(m)
  const MM = 0.00103; // 頭ローカル mm → m
  let EX = 31.5; // 目の中心(mm)。骨組みは 31.5、顔ごとの値は js/models/folk.js の meta.eyeX
  const HIP = 0.935;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const bell = (v, w) => Math.exp(-(v / w) * (v / w));

  // ---- 部品の読み出し(形の展開は models.js に任せる)----
  // js/models/folk.js は骨・配色・画像だけがふつうのモデルとして読まれ、服や顔の形(wear)はここで必要な分だけ開く
  let base = null;
  function load() {
    const src = G.models[SRC];
    if (!src) return null;
    if (base && base.src === src) return base;
    const id = {};
    src.bones.forEach((b, i) => (id[b.name] = i));
    // 左右を入れ替えた骨の番号
    const twin = src.bones.map((b, i) => {
      const t = b.name.replace(/([LR])(\d*)$/, (_, s, d) => (s === 'L' ? 'R' : 'L') + d);
      return t in id ? id[t] : i;
    });
    const by = {};
    for (const p of src.wear) by[p.name] = p;
    return (base = { src, id, twin, by, open: {} });
  }
  // 1つの部品を開く。遠景の添字は「頂点0個の部品」として同じ手順で読める
  function piece(D, g) {
    if (D.open[g]) return D.open[g];
    const p = D.by[g];
    if (!p) throw new Error('衣装がありません: ' + g);
    const X = gfx.models;
    const n = SRC + '~' + g;
    const none = [{ name: '-' }]; // models.js に簡略形を作らせない
    const far = p.lods.map((l, i) => ({ name: 'l' + i, verts: 0, count: l.count, center: p.center, scale: p.scale, data: l.data }));
    G.models[n] = { bones: [], parts: [p, ...far], lods: [none, none] };
    const M = X.model(n);
    delete G.models[n];
    delete X.cache[n];
    return (D.open[g] = { name: g, half: !!p.half, n: p.verts, c: p.center, s: p.scale, v: M.parts[0].vbuf, idx: M.parts.map(q => q.ibuf) });
  }

  // ---- 体格と顔だち ----
  // 省略した値は標準の体のまま。
  const BODY = {
    sh: 1, // 肩幅
    ch: 1, // 胸まわり
    wa: 1, // 腰のくびれ
    hi: 1, // 尻まわり
    be: 0, // 腹の出(m)
    bu: 0, // 胸のふくらみ(m)
    ar: 1, // 腕の太さ
    le: 1, // 脚の太さ
    lg: 1, // 脚の長さ
    hd: 1, // 頭の大きさ
    ha: 1, // 手の大きさ
    ft: 1, // 靴の大きさ
    nk: 1, // 首の太さ
    nl: 0.010, // 首を縮める長さ(m)。子どもは首が短い
    sl: 0.030, // なで肩(m)。首から肩先へ下がる高さ。0 だと、えもん掛けのように真横へ張る
  };
  const FACE = {
    w: 1, // 顔の幅
    l: 1, // 目から下の長さ
    jaw: 0, // えら(±0.2)
    chin: 0, // あごの長さ(mm)
    chinW: 0,
    nose: 0, // 鼻の高さ(mm)
    noseW: 0,
    noseL: 0, // 鼻先の下がり(mm)
    eye: 1, // 目の大きさ
    eyeX: 0, // 目の間隔(mm)
    brow: 0, // 眉の高さ(mm)
    browA: 0, // 眉の傾き(+で優しげ, -で険しい)
    browT: 1, // 眉の太さ
    cheek: 0, // ほおの肉(mm)
    mouth: 1, // 口の幅
    smile: 0, // 口角(mm)
    tilt: 0, // 目じりの上がり(mm)
    mid: 0, // 鼻と口を下げる(mm)。+で鼻が長くあごが短い
  };
  const P = new Float64Array(3);
  let B = BODY;
  let F = FACE;
  const col = (y, a, b, c, d, e) => (y < 0.935 ? a : y < 1.05 ? lerp(a, b, smooth(0.935, 1.05, y)) : y < 1.25 ? lerp(b, c, smooth(1.05, 1.25, y)) : y < 1.37 ? lerp(c, d, smooth(1.25, 1.37, y)) : lerp(d, e, smooth(1.37, 1.45, y)));
  // 胴
  function torso(x, y, z, o) {
    const kx = col(y, B.hi, B.wa, B.ch, B.sh, B.nk);
    const kz = col(y, lerp(1, B.hi, 0.9), B.wa, B.ch, lerp(1, B.ch, 0.6), B.nk);
    const front = smooth(-0.04, 0.09, z);
    let X = x * kx;
    let Z = -0.01 + (z + 0.01) * kz;
    if (B.be) {
      const b = y > 1.0 ? bell(y - 1.0, 0.15) : 1 - 0.55 * smooth(1.0, 0.75, y);
      Z += B.be * b * front;
      X += Math.sign(x) * B.be * 0.45 * b * smooth(0, 0.12, Math.abs(x));
      Z -= B.be * 0.25 * b * (1 - front);
    }
    if (B.bu) {
      const a = Math.abs(x);
      Z += B.bu * front * bell(y - 1.245, 0.062) * (0.55 + 0.45 * bell(a - 0.070, 0.045)) * (1 - smooth(0.10, 0.16, a));
    }
    o[0] = X;
    o[1] = y - B.sl * smooth(0.045, 0.18, Math.abs(x)) * smooth(1.14, 1.33, y);
    o[2] = Z;
  }
  // 頭(先に顔だちを変え、そのあと首の付け根を中心に大きさを変える)
  function headMap(x, y, z, o, face) {
    let X = x / MM;
    let Y = (y - EYE) / MM;
    let Z = z / MM;
    const s = X < 0 ? -1 : 1;
    let a = X * s;
    if (Y > -150) {
      a *= F.w;
      const f = smooth(0, 45, Z);
      const low = smooth(-8, -80, Y);
      if (F.l !== 1 && Y < 0) Y = Math.max(-124, Y) * F.l + Math.min(0, Y + 124);
      if (F.jaw) a *= 1 + F.jaw * low * smooth(-30, 10, Z) * smooth(-150, -110, Y);
      if (F.cheek) {
        const c = F.cheek * bell(Y + 40, 30) * smooth(20, 46, a) * smooth(0, 30, Z) * (1 - smooth(84, 110, a));
        a += c;
        Z += c * 0.5;
      }
      if (f > 0) {
        if (F.chin) Y -= F.chin * smooth(-76, -112, Y) * f;
        if (F.mid) Y -= F.mid * smooth(-10, -42, Y) * smooth(-108, -82, Y) * f;
        if (F.chinW) a *= 1 + F.chinW * smooth(-70, -100, Y) * f;
        const n = bell(a, 20) * bell(Y + 35, 22) * smooth(72, 94, Z);
        if (n > 0.001) {
          Z += F.nose * n;
          Y -= F.noseL * n;
          a *= 1 + F.noseW * n;
        }
        if (F.mouth !== 1 || F.smile) {
          const m = bell(Y + 65, 13) * smooth(56, 74, Z) * (1 - smooth(32, 50, a));
          a *= 1 + (F.mouth - 1) * m;
          Y += F.smile * m * smooth(8, 28, a);
        }
        if (F.eye !== 1 || F.eyeX) {
          const dx = a - EX;
          const e = Math.exp(-Math.pow((dx * dx + Y * Y * 1.4) / 900, 2)) * smooth(28, 48, Z);
          a += (dx * (F.eye - 1) + F.eyeX) * e * smooth(0, 13, a); // 鼻すじの上は動かさない(左右の面が離れて穴があく)
          Y *= 1 + (F.eye - 1) * e;
        }
        if (F.tilt) Y += F.tilt * clamp((a - EX) / 15, -1, 1.6) * Math.exp(-Math.pow(((a - EX) * (a - EX) * 0.7 + Y * Y) / 700, 2)) * smooth(26, 46, Z);
      }
    }
    if (face && face < 3 && Y > 6 && Y < 44 && Z > 30) { // 眉は肌に描いてあるので、眉のまわりの肌ごと動かす
      const m = smooth(7, 15, Y) * smooth(44, 28, Y) * smooth(30, 46, Z) * smooth(2, 9, a);
      Y += ((18 - Y) * (1 - F.browT) * 0.5 + F.brow - F.browA * (a - EX) / 20) * m;
    }
    const nk = face !== 3 && Y < -100 ? smooth(-100, -150, Y) : 0; // 3 = 髪。長い髪やお下げは首の太さに合わせず、頭の大きさのまま垂らす
    const k = lerp(B.hd, 1, nk);
    const w = lerp(B.hd, B.nk, nk);
    o[0] = s * a * MM * w;
    o[1] = 1.455 + (EYE + Y * MM - 1.455) * k - B.nl * (1 - nk);
    o[2] = -0.016 + (Z * MM + 0.016) * w;
  }
  let ARM = null; // 左腕の [肩, ひじ, 手首]
  let LEG = null;
  function axis(L, x, y, z) { // 折れ線への最寄り点を P に入れる
    let best = 1e9;
    for (let i = 0; i + 1 < L.length; i++) {
      const a = L[i];
      const b = L[i + 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
      const px = a[0] + dx * t;
      const py = a[1] + dy * t;
      const pz = a[2] + dz * t;
      const d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2;
      if (d < best) {
        best = d;
        P[0] = px;
        P[1] = py;
        P[2] = pz;
      }
    }
  }
  function armMap(x, y, z, o, hand) {
    const s = x < 0 ? -1 : 1;
    const a = x * s;
    axis(ARM, a, y, z);
    const W = ARM[2];
    // 手首の手前から手の大きさへ移す。前腕の端と手の付け根が必ず同じ太さで重なるように
    const near = clamp(((a - ARM[1][0]) * (W[0] - ARM[1][0]) + (y - ARM[1][1]) * (W[1] - ARM[1][1]) + (z - ARM[1][2]) * (W[2] - ARM[1][2])) / ((W[0] - ARM[1][0]) ** 2 + (W[1] - ARM[1][1]) ** 2 + (W[2] - ARM[1][2]) ** 2), 0, 1.2);
    const k = lerp(B.ar, B.ha, Math.max(hand, smooth(0.55, 0.93, near)));
    if (hand > 0.5) {
      P[0] = W[0];
      P[1] = W[1];
      P[2] = W[2];
    }
    o[0] = s * (P[0] + (a - P[0]) * k + ARM[0][0] * (B.sh - 1));
    o[1] = P[1] + (y - P[1]) * k - B.sl;
    o[2] = P[2] + (z - P[2]) * k;
  }
  function legMap(x, y, z, o, foot) {
    const s = x < 0 ? -1 : 1;
    const a = x * s;
    const off = LEG[0][0] * (lerp(1, B.hi, 0.75) - 1);
    if (foot > 0.5) {
      const A = LEG[2];
      o[0] = s * (A[0] + (a - A[0]) * B.ft + off);
      o[1] = y * lerp(B.ft, 1, smooth(0.05, 0.2, y));
      o[2] = A[2] + (z - A[2]) * B.ft;
      return;
    }
    axis(LEG, a, y, z);
    // 股の真ん中(x=0)では動かさない。左右の継ぎ目がずれないように
    o[0] = s * lerp(a, P[0] + (a - P[0]) * B.le + off, smooth(0, 0.06, a));
    o[1] = y;
    o[2] = P[2] + (z - P[2]) * B.le;
  }
  const T = new Float64Array(3);
  // 1点を動かす。wT..wF は 胴・頭・腕・手・脚・足 の割合
  function warp(x, y, z, W, face, o) {
    let X = 0;
    let Y = 0;
    let Z = 0;
    let up = 0; // 脚の長さを変えたぶん、腰から上を平行に下げる
    const drop = HIP * (1 - B.lg);
    const add = w => {
      X += T[0] * w;
      Y += T[1] * w;
      Z += T[2] * w;
    };
    if (W[0] > 0) {
      torso(x, y, z, T);
      T[1] = y < HIP ? y * B.lg + drop : y;
      add(W[0]);
      up += W[0];
    }
    if (W[1] > 0) {
      headMap(x, y, z, T, face);
      add(W[1]);
      up += W[1];
    }
    if (W[2] > 0) {
      armMap(x, y, z, T, 0);
      add(W[2]);
      up += W[2];
    }
    if (W[3] > 0) {
      armMap(x, y, z, T, 1);
      add(W[3]);
      up += W[3];
    }
    if (W[4] > 0) {
      legMap(x, y, z, T, 0);
      T[1] = y < HIP ? y * B.lg : y - drop;
      add(W[4]);
    }
    if (W[5] > 0) {
      legMap(x, y, z, T, 1);
      T[1] *= lerp(1, B.lg, smooth(0.05, 0.3, y));
      add(W[5]);
    }
    o[0] = X;
    o[1] = Y - drop * up;
    o[2] = Z;
  }
  // 骨の名前 → 体の区分(0 胴 1 頭 2 腕 3 手 4 脚 5 足)
  const zoneOf = n => (/^(head|jaw|eye|lid|hair|ear|beard|neck)/.test(n) ? 1 : /^(arm|fore)/.test(n) ? 2 : /^(hand|thumb|index|grip)/.test(n) ? 3 : /^(thigh|shin)/.test(n) ? 4 : /^(foot|toe)/.test(n) ? 5 : 0);

  // ---- 組み立て ----
  const list = {};
  const OVER = /^(vest|tunic|bodice|plate)$/;
  // 上に着た物で必ず隠れる範囲を答える関数。無ければ null
  const HEM = 0.378; // ズボンのすそを切りそろえる高さ。長靴の折り返しの中
  const inBoots = (x, y) => y < HEM;
  const inVest = (x, y, z) => y < 1.10 || (z < 0 && x < 0.085 && y < 1.25);
  const inMantle = (x, y, z) => y > 1.205 && y < 1.385 && x < 0.262 && (z < 0 || x > 0.128);
  const inCoat = (x, y, z) => { // 上着の袖の中。袖口だけは見せる
    const E = ARM[1];
    const H = ARM[2];
    const d = (x - E[0]) * (H[0] - E[0]) + (y - E[1]) * (H[1] - E[1]) + (z - E[2]) * (H[2] - E[2]);
    return d < 0.82 * ((H[0] - E[0]) ** 2 + (H[1] - E[1]) ** 2 + (H[2] - E[2]) ** 2);
  };
  const inSleeve = x => x > 0.225;
  const inVestCoat = (x, y) => y < 1.10 || x > 0.235;
  const WAIST = 0.978; // 前掛けの帯の高さ。胴着のすそはここで切りそろえて、帯の下へ入れる
  const underApron = (x, y) => y < WAIST;
  // 上っ張りの下のシャツ。短い袖の中まで省く
  const inTunic = (x, y, z) => {
    if (y < 1.10 || (z < 0.01 && y < (x > 0.082 ? 1.43 : 1.36) && x < 0.205)) return true;
    if (x < 0.09) return false; // えりの開きからのぞく胸元
    if (x < 0.205) return true;
    const S = ARM[0];
    const E = ARM[1];
    const l = Math.hypot(E[0] - S[0], E[1] - S[1], E[2] - S[2]);
    return ((x - S[0]) * (E[0] - S[0]) + (y - S[1]) * (E[1] - S[1]) + (z - S[2]) * (E[2] - S[2])) / l < 0.076;
  };
  const upArm = (x, y, z) => { // 肩から二の腕に沿った距離(m)
    const S = ARM[0];
    const E = ARM[1];
    return ((x - S[0]) * (E[0] - S[0]) + (y - S[1]) * (E[1] - S[1]) + (z - S[2]) * (E[2] - S[2])) / Math.hypot(E[0] - S[0], E[1] - S[1], E[2] - S[2]);
  };
  const inCap = (x, y, z) => upArm(x, y, z) < 0.085; // 上っ張りの短い袖の中
  const inCapBracer = (x, y, z) => upArm(x, y, z) < 0.050 || inBracer(x, y, z);
  const inBracer = (x, y, z) => { // 腕当ての中の袖
    const E = ARM[1];
    const H = ARM[2];
    return (x - E[0]) * (H[0] - E[0]) + (y - E[1]) * (H[1] - E[1]) + (z - E[2]) * (H[2] - E[2]) > 0.09 * Math.hypot(H[0] - E[0], H[1] - E[1], H[2] - E[2]);
  };
  const inSash = (x, y) => y > 0.955 && y < 1.018; // 飾り帯の中の布。全部の頂点が帯の中の三角形だけ省く
  const inBust = (x, y, z) => y < 1.36 && (x > 0.1 || z < -0.03); // 顔の部品に付いている胸もと。えりの開きのほかは服の中
  const inRobeMantle = (x, y, z) => inMantle(x, y, z) || (x > 0.105 && y > 1.165 && y < 1.44 && upArm(x, y, z) < 0.165); // 長衣は、肩掛けの中の袖もひじの手前まで省く
  const inSashMantle = (x, y, z) => inSash(x, y) || inRobeMantle(x, y, z);
  // 1点でも隠れる三角形は省く(境目が上着の中なので、ぎざぎざは見えない)
  inSleeve.any = inVestCoat.any = inCoat.any = inBracer.any = inCapBracer.any = true;
  function hidden(g, parts) {
    if (/^face/.test(g)) return inBust;
    if (/^(vest|bodice)$/.test(g) && parts.includes('apronW')) return underApron;
    if (g === 'slvL' && parts.includes('coat')) return inCoat;
    if (g === 'slvL' && parts.includes('bracer')) return parts.includes('tunic') ? inCapBracer : inBracer;
    if (/^slv/.test(g) && parts.includes('tunic')) return inCap;
    if (g === 'trousers' && parts.includes('boots')) return inBoots;
    if (g === 'shirt' && parts.includes('coat')) return parts.includes('vest') ? inVestCoat : inSleeve;
    if (g === 'shirt' && parts.includes('tunic')) return inTunic;
    if (g === 'shirt' && parts.some(q => OVER.test(q))) return inVest;
    const sash = parts.includes('sash');
    if (g === 'robe' && parts.includes('mantle')) return sash ? inSashMantle : inRobeMantle;
    if (/^(robe|bodice|vest|tunic)$/.test(g) && sash) return inSash;
    if (/^(bodice|vest|tunic)$/.test(g) && parts.includes('mantle')) return inMantle;
    return null;
  }
  const EXTRA = /^(hairB|ear|cape|beard|sk)/; // 使わないなら落としてよい骨
  function define(name, recipe) {
    list[name] = recipe;
  }
  // 部品ごとに yield で区切ってあり、描画の合間に少しずつ進められる。戻り値がモデル
  function* steps(name, recipe) {
    const D = load();
    if (!D) return null;
    const { src, twin } = D;
    const body = { ...BODY, ...(recipe.body || {}) };
    const look = { ...FACE, ...(recipe.face || {}) };
    const pos = n => src.bones[D.id[n]].pos;
    const ex = (src.meta.eyeX || {})[recipe.parts.find(q => q.startsWith('face'))] || 31.5;
    ARM = [pos('armL'), pos('foreL'), pos('handL')];
    LEG = [pos('thighL'), pos('shinL'), pos('footL')];
    const zone = src.bones.map(b => zoneOf(b.name));
    const neck = D.id.neck;
    // 選ばれた部品
    const use = [];
    // 長衣の広い袖からは腕が見える
    const wears = q => recipe.parts.includes(q);
    // 広い袖口や腕当ての口から見える素肌の前腕
    const wear = (wears('robe') || (wears('bracer') && wears('slvL'))) && !wears('forearm') ? [...recipe.parts, 'forearm'] : recipe.parts;
    for (const g of wear) {
      use.push([piece(D, g), g]);
      yield;
      if (D.by[g + '+']) use.push([piece(D, g + '+'), g]); // 左右非対称の小物
    }
    let cap = 0;
    for (const [p] of use) cap += p.n * (p.half ? 2 : 1);
    const V = new Float32Array(cap * 6); // 位置と法線
    const raw = new Uint8Array(cap * 32);
    const idx = [[], [], []];
    const seen = new Uint8Array(src.bones.length);
    const W = new Float64Array(6);
    const a = new Float64Array(3);
    const b = new Float64Array(3);
    const c = new Float64Array(3);
    let n = 0;
    for (const [p, g] of use) {
      yield;
      B = body; // 途中で別の人の組み立てが挟まっても混ざらないように、毎回置き直す
      F = look;
      EX = ex;
      const dv = new DataView(p.v.buffer, p.v.byteOffset, p.v.byteLength);
      const slots = recipe.slots && recipe.slots[g];
      const isHair = g.startsWith('h_');
      const tuck = isHair && recipe.tuck; // 帽子の中へ収める高さ(mm)
      const isFace = g.startsWith('face');
      // 上に着た物で必ず隠れる所は、三角形ごと省く(長靴の中のすそ、胴着の下のシャツ)
      const crop = hidden(g, recipe.parts);
      const fit = (recipe.fit && recipe.fit[g]) || 0; // 腰まわりを細く合わせる(1 = そのまま)
      const start = n;
      const map = new Int32Array(p.n);
      const low = crop ? new Uint8Array(p.n) : null;
      const over = wears('robe') || wears('bodice') || wears('vest');
      const cinch = wears('sash') && /^(robe|bodice|vest|tunic|skirt|stole)$/.test(g);
      const tunic = wears('tunic');
      const slim = g === 'trousers' && tunic;
      const under = g === 'skirt' && wears('vest'); // 胴着のすそから、スカートの腰がのぞかないように
      const inBand = crop === underApron; // 前掛けの帯の下へ、胴着のすそを細めて差し込む
      const grow = (recipe.grow && recipe.grow[g]) || (g === 'vest' ? 0.004 : g === 'sash' && over ? 0.007 : 0); // 重ね着で突き抜けるときに少しふくらませる(m)
      for (let i = 0; i < p.n; i++) {
        const o = i * 32;
        let x = p.c[0] + (dv.getInt16(o, true) / 32767) * p.s;
        let y = p.c[1] + (dv.getInt16(o + 2, true) / 32767) * p.s;
        let z = p.c[2] + (dv.getInt16(o + 4, true) / 32767) * p.s;
        let nx = dv.getInt8(o + 8);
        let ny = dv.getInt8(o + 9);
        let nz = dv.getInt8(o + 10);
        const seam = p.half && x < 1.2e-3; // 左右の継ぎ目。わずかに離れた点も中央へ寄せて、細いすき間を残さない
        if (seam) {
          x = 0;
          nx = 0;
        }
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl;
        ny /= nl;
        nz /= nl;
        // えりの開きの外にある胸もとの肌と、上っ張りの下のシャツは、服の中へ沈める(粗い布から三角にのぞかないように)
        if (y < 1.405 && (isFace || (g === 'shirt' && tunic))) {
          const V = isFace ? 0.046 : lerp(0.032, 0.068, smooth(1.26, 1.36, y));
          const k = (isFace ? 0.016 : 0.007) * Math.max(smooth(V, V + 0.028, x), smooth(-0.005, -0.03, z)) * smooth(1.405, 1.375, y);
          x = Math.max(0, x - nx * k);
          y -= ny * k;
          z -= nz * k;
        }
        if (under && y > 0.83) {
          const k = 0.011 * smooth(0.83, 0.875, y);
          x = Math.max(0, x - nx * k);
          z -= nz * k;
        }
        if (low && crop(x, y, z)) {
          low[i] = 1;
          if (crop === underApron) y = WAIST;
          if (crop === inBoots) { // 長靴の外へ布が出ないように、すそを切りそろえて細める
            y = HEM;
            x -= nx * 0.006;
            z -= nz * 0.006;
          }
        }
        if (cinch) { // 飾り帯が締めるところは、布を帯の内側へ細める
          const k = 1 - 0.075 * smooth(0.935, 0.965, y) * smooth(1.035, 1.005, y);
          x *= k;
          z = -0.006 + (z + 0.006) * k;
        }
        if (inBand) {
          const k = lerp(0.955, 1, smooth(0.988, 1.045, y));
          x *= k;
          z = -0.006 + (z + 0.006) * k;
        }
        if (slim && y > 0.58) { // 上っ張りの下の太ももを少し細くし、大きく踏み込んでも布から出ないようにする
          const k = 0.014 * smooth(0.58, 0.70, y);
          x -= nx * k;
          y -= ny * k;
          z -= nz * k;
        }
        if (grow) {
          x += nx * grow;
          y += ny * grow;
          z += nz * grow;
        }
        if (fit) {
          const k = lerp(1, fit, smooth(0.80, 0.965, y));
          x *= k;
          z = -0.006 + (z + 0.006) * k;
        }
        if (tuck) {
          const Y = (y - EYE) / MM;
          const k = smooth(tuck - 26, tuck, Y);
          if (k > 0) {
            const X = x / MM;
            const Z = z / MM + 13;
            const r = Math.hypot(X / 74.5, (Y - 47) / 86, Z / 96);
            const q = lerp(1, Math.min(1, 1.03 / r), k);
            x *= q;
            y = EYE + (47 + (Y - 47) * q) * MM;
            z = (Z * q - 13) * MM;
          }
        }
        W.fill(0);
        for (let k = 0; k < 4; k++) {
          const w = p.v[o + 28 + k] / 255;
          if (!w) continue;
          const j = p.v[o + 24 + k];
          if (j === neck) {
            const h = smooth(1.40, 1.47, y);
            W[1] += w * h;
            W[0] += w * (1 - h);
          } else W[zone[j]] += w;
        }
        const face = isFace && p.v[o + 15] === 15 ? 2 : isFace ? 1 : isHair ? 3 : 0;
        warp(x, y, z, W, face, a);
        // 法線: 面に沿った2方向を動かして外積を取り直す
        const e = 0.0012;
        let ux = ny;
        let uy = -nx;
        let uz = 0;
        if (Math.abs(nz) > 0.9) {
          ux = 0;
          uy = nz;
          uz = -ny;
        }
        const ul = Math.hypot(ux, uy, uz) || 1;
        ux /= ul;
        uy /= ul;
        uz /= ul;
        const vx = ny * uz - nz * uy;
        const vy = nz * ux - nx * uz;
        const vz = nx * uy - ny * ux;
        warp(x + ux * e, y + uy * e, z + uz * e, W, face, b);
        warp(x + vx * e, y + vy * e, z + vz * e, W, face, c);
        for (let k = 0; k < 3; k++) {
          b[k] -= a[k];
          c[k] -= a[k];
        }
        let mx = b[1] * c[2] - b[2] * c[1];
        let my = b[2] * c[0] - b[0] * c[2];
        let mz = b[0] * c[1] - b[1] * c[0];
        const ml = Math.hypot(mx, my, mz) || 1;
        mx /= ml;
        my /= ml;
        mz /= ml;
        if (seam) mx = a[0] = 0;
        const put = (sx, swap) => {
          const q = n * 6;
          V[q] = a[0] * sx;
          V[q + 1] = a[1];
          V[q + 2] = a[2];
          V[q + 3] = mx * sx;
          V[q + 4] = my;
          V[q + 5] = mz;
          const r = n * 32;
          for (let k = 11; k < 32; k++) raw[r + k] = p.v[o + k];
          for (let k = 0; k < 4; k++) {
            const j = p.v[o + 24 + k];
            const t = swap ? twin[j] : j;
            raw[r + 24 + k] = t;
            if (p.v[o + 28 + k]) seen[t] = 1;
          }
          const s = p.v[o + 15];
          if (slots && slots[s] !== undefined) raw[r + 15] = slots[s];
          return n++;
        };
        put(1, false);
        map[i] = p.half ? (seam ? n - 1 : put(-1, true)) : -1;
        if (p.half && seam) map[i] = -2 - map[i]; // 継ぎ目は両側で共有
      }
      // 頂点は「左, 右, 左, 右…」と並ぶ。左の番号を引き直す
      const left = new Int32Array(p.n);
      for (let i = 0, q = start; i < p.n; i++) {
        left[i] = q++;
        if (map[i] >= 0) map[i] = q++;
        else if (map[i] < -1) map[i] = left[i];
      }
      for (let l = 0; l < 3; l++) {
        const I = p.idx[l];
        const out = idx[l];
        for (let i = 0; i < I.length; i += 3) {
          const A = I[i];
          const Bb = I[i + 1];
          const Cc = I[i + 2];
          if (low && (crop.any ? low[A] || low[Bb] || low[Cc] : low[A] && low[Bb] && low[Cc])) continue;
          out.push(left[A], left[Bb], left[Cc]);
          if (p.half) out.push(map[A], map[Cc], map[Bb]);
        }
      }
    }
    yield;
    B = body;
    F = look;
    EX = ex;
    // 使わない骨を落とす
    const keep = src.bones.map((q, i) => !EXTRA.test(q.name) || seen[i]);
    for (let i = src.bones.length - 1; i >= 0; i--) if (keep[i] && src.bones[i].parent >= 0) keep[src.bones[i].parent] = true;
    const to = [];
    const bones = [];
    const move = (p, z, nm) => {
      W.fill(0);
      W[z] = 1;
      warp(/^(eye|lid)[LR]$/.test(nm) ? p[0] + Math.sign(p[0]) * (ex - 31.5) * MM : p[0], p[1], p[2], W, 0, a);
      if (nm === 'neck' || nm === 'clavL' || nm === 'clavR') a[0] = p[0];
      return [a[0], a[1], a[2]];
    };
    src.bones.forEach((q, i) => {
      if (!keep[i]) return;
      to[i] = bones.length;
      const z = q.name === 'root' ? -1 : q.name === 'neck' ? 0 : zone[i];
      bones.push({ name: q.name, parent: q.parent < 0 ? -1 : to[q.parent], pos: z < 0 ? q.pos.slice() : move(q.pos, z, q.name) });
    });
    for (let i = 0; i < n * 32; i += 32) for (let k = 0; k < 4; k++) raw[i + 24 + k] = raw[i + 28 + k] ? to[raw[i + 24 + k]] : 0;
    const has = nm => keep[D.id[nm]];
    const springs = (src.meta.springs || []).filter(q => q.bones.every(has)).map(q => ({ ...q, end: move(q.end, zone[D.id[q.bones[q.bones.length - 1]]]) }));
    const sockets = {};
    for (const k in src.sockets) sockets[k] = { ...src.sockets[k], pos: move(src.sockets[k].pos, zone[D.id[src.sockets[k].bone]]) };
    const height = move([0, 1.70, 0], 1)[1];
    return finish(name, { bones, height, palette: src.palette, slots: src.slots, sockets, meta: { ...src.meta, springs, style: recipe.style || {} }, tex: null, parts: [] }, encode(V, raw, n, idx));
  }

  // ---- 描画できる形にする ----
  function encode(V, raw, n, idx) {
    const lo = [1e9, 1e9, 1e9];
    const hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const v = V[i * 6 + k];
        if (v < lo[k]) lo[k] = v;
        if (v > hi[k]) hi[k] = v;
      }
    }
    const c = lo.map((v, k) => (v + hi[k]) / 2);
    const s = Math.max(...hi.map((v, k) => (v - lo[k]) / 2)) * 1.0001;
    const dv = new DataView(raw.buffer);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        dv.setInt16(i * 32 + k * 2, Math.round(((V[i * 6 + k] - c[k]) / s) * 32767), true);
        dv.setInt8(i * 32 + 8 + k, Math.round(V[i * 6 + 3 + k] * 127));
      }
    }
    const bound = new Float32Array([c[0], c[1], c[2], s]);
    const part = (vbuf, L) => ({ name: 'body', count: L.length, center: c, scale: s, vbuf, ibuf: vbuf.length > 65535 * 32 ? new Uint32Array(L) : new Uint16Array(L), vao: null, bound });
    const far = L => { // 遠景は使う頂点だけを抜き出す
      const map = new Int32Array(n).fill(-1);
      const v = new Uint8Array(Math.min(n, L.length) * 32);
      let m = 0;
      const J = new Array(L.length);
      for (let i = 0; i < L.length; i++) {
        const q = L[i];
        if (map[q] < 0) {
          v.set(raw.subarray(q * 32, q * 32 + 32), m * 32);
          map[q] = m++;
        }
        J[i] = map[q];
      }
      return part(v.slice(0, m * 32), J);
    };
    const p = part(raw.slice(0, n * 32), idx[0]);
    p.lods = [far(idx[1]), far(idx[2])];
    return p;
  }
  // models.js の一覧(cache)には載せず、ここで持つ。画像は folk のものを全員で使う
  const made = {}; // 名前 → モデル
  function build(name, recipe) {
    const g = jobs[name] || steps(name, recipe);
    delete jobs[name];
    for (;;) {
      const r = g.next();
      if (r.done) return r.value;
    }
  }
  // あとで要る人を先に組み立てておく。ms ミリ秒ぶん進め、まだ残っていれば true
  const jobs = {};
  function ahead(names, ms) {
    if (!load() || !gfx.models.ready(SRC)) return names.length > 0;
    const t0 = performance.now();
    while (names.length) {
      const n = names[0];
      if (!list[n] || made[n]) {
        names.shift();
        continue;
      }
      const g = jobs[n] || (jobs[n] = steps(n, list[n]));
      if (g.next().done) {
        delete jobs[n];
        names.shift();
      }
      if (performance.now() - t0 > ms) break;
    }
    return names.length > 0;
  }
  function finish(name, src, p) {
    const X = gfx.models;
    const nm = 'folk:' + name;
    G.models[nm] = src;
    const M = X.model(nm);
    delete G.models[nm];
    delete X.cache[nm];
    M.parts.push(p);
    M.tris = p.count / 3;
    M.lodTris = [p, ...p.lods].map(q => q.count / 3);
    Object.defineProperty(M, 'tex', { get: () => (X.cache[SRC] ? X.cache[SRC].tex : null), set() {} });
    delete made[name];
    made[name] = M;
    return M;
  }
  const each = (M, f) => {
    for (const q of [M.parts[0], ...M.parts[0].lods]) f(q);
  };
  // 画面の作り直しとゾーンの移動は models.js の窓口に相乗りして知る
  function watch() {
    const X = gfx.models;
    const { restore, release } = X;
    X.restore = () => {
      for (const k in made) {
        each(made[k], q => (q.vao = null));
        made[k].up = false;
        made[k].now = null;
      }
      return restore();
    };
    X.release = keep => {
      // 人のいない所へ移ったら、組み立てた体も開いた部品もすべて手放す。人のいる所なら最近の24人ぶんは残す
      const names = Object.keys(made);
      const drop = keep.has(SRC) ? names.slice(0, Math.max(0, names.length - 24)) : names;
      for (const k of drop) {
        const gl = gfx.gl;
        each(made[k], q => {
          if (!q.vao) return;
          gl.deleteVertexArray(q.vao);
          gl.deleteBuffer(q.vb);
          gl.deleteBuffer(q.ib);
          q.vao = null;
        });
        delete made[k];
      }
      for (const k in jobs) delete jobs[k];
      if (base) base.open = {};
      return release(keep);
    };
  }
  watch();

  // instance('folk') を、その人の体と配色に着せ替える。o: {idle, armed, style}
  function dress(I, name, o) {
    const R = list[name];
    const M = made[name] || build(name, R);
    if (!M) throw new Error('folk がまだ読めていない');
    I.model = M;
    const nb = M.nb;
    I.q = new Float32Array(nb * 4);
    I.t = new Float32Array(nb * 3);
    I.bs = new Float32Array(nb).fill(1);
    I.world = new Float32Array(nb * 12);
    I.wq = new Float32Array(nb * 4);
    I.wp = new Float32Array(nb * 3);
    I.ws = new Float32Array(nb).fill(1);
    I.pal.set(M.pal);
    I.reset();
    if (R.pal) I.setPalette(R.pal);
    I.scale = R.scale || 1;
    gfx.anim.attach(I, { style: R.style, ...(o || {}) });
    I.pose();
    return I;
  }
  const heightOf = name => (list[name].tall || 1.7) * (list[name].scale || 1);
  // 眉の色: 髪より少し暗く、色みは静かに(金髪や赤毛の眉が、絵の具のように浮かないように)。白髪は白いまま
  const brow = h => {
    const c = [16, 8, 0].map(s => (h >> s) & 255), m = Math.max(...c), v = m - Math.min(...c), g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, k = m > 150 && v < 40 ? 0.92 : lerp(0.72, 0.88, smooth(60, 140, g));
    return c.reduce((o, x, i) => o | (Math.round((x + (g - x) * 0.2) * k * [1.05, 0.98, 0.97][i]) << [16, 8, 0][i]), 0);
  };
  gfx.wardrobe = { define, build, ahead, dress, list, made, load, heightOf, brow };
})();
