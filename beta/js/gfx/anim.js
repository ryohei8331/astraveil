'use strict';
// 動き: 「操り人形の糸」にあたる制御値(腰の位置・足先の目標・剣の向きなど)をクリップが決め、
// リグが逆運動学で骨に直す。混ぜ合わせ・のけぞり・視線・ばね(髪や裾)・足の接地もここ。
(function () {
  const G = (window.G = window.G || {}),
    gfx = (G.gfx = G.gfx || {}),
    D = Math.PI / 180,
    sin = Math.sin,
    cos = Math.cos,
    abs = Math.abs,
    sqrt = Math.sqrt,
    PI2 = Math.PI * 2;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
    lerp = (a, b, t) => a + (b - a) * t,
    smooth = (a, b, x) => {
      const t = clamp((x - a) / (b - a), 0, 1);
      return t * t * (3 - 2 * t);
    },
    damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

  // ---- 四元数(配列 a の先頭位置 i を指定して使う) ----
  const qmul = (o, i, a, j, b, k) => {
    const ax = a[j],
      ay = a[j + 1],
      az = a[j + 2],
      aw = a[j + 3],
      bx = b[k],
      by = b[k + 1],
      bz = b[k + 2],
      bw = b[k + 3];
    o[i] = aw * bx + ax * bw + ay * bz - az * by;
    o[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
    o[i + 2] = aw * bz + ax * by - ay * bx + az * bw;
    o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
  };
  const qmulInv = (o, i, a, j, b, k) => {
    const ax = -a[j],
      ay = -a[j + 1],
      az = -a[j + 2],
      aw = a[j + 3],
      bx = b[k],
      by = b[k + 1],
      bz = b[k + 2],
      bw = b[k + 3];
    o[i] = aw * bx + ax * bw + ay * bz - az * by;
    o[i + 1] = aw * by - ax * bz + ay * bw + az * bx;
    o[i + 2] = aw * bz + ax * by - ay * bx + az * bw;
    o[i + 3] = aw * bw - ax * bx - ay * by - az * bz;
  }; // a^-1 * b
  const qrot = (o, i, q, j, x, y, z) => {
    const a = q[j],
      b = q[j + 1],
      c = q[j + 2],
      w = q[j + 3],
      tx = 2 * (b * z - c * y),
      ty = 2 * (c * x - a * z),
      tz = 2 * (a * y - b * x);
    o[i] = x + w * tx + b * tz - c * ty;
    o[i + 1] = y + w * ty + c * tx - a * tz;
    o[i + 2] = z + w * tz + a * ty - b * tx;
  };
  const qeuler = (o, i, yaw, pit, rol) => {
    const cy = cos((yaw * D) / 2),
      sy = sin((yaw * D) / 2),
      cp = cos((pit * D) / 2),
      sp = sin((pit * D) / 2),
      cr = cos((rol * D) / 2),
      sr = sin((rol * D) / 2),
      ax = cy * sp,
      ay = sy * cp,
      az = -sy * sp,
      aw = cy * cp;
    o[i] = ax * cr + ay * sr;
    o[i + 1] = ay * cr - ax * sr;
    o[i + 2] = az * cr + aw * sr;
    o[i + 3] = aw * cr - az * sr;
  };
  const qnlerp = (o, i, a, j, b, k, t) => {
    const d = a[j] * b[k] + a[j + 1] * b[k + 1] + a[j + 2] * b[k + 2] + a[j + 3] * b[k + 3],
      s = d < 0 ? -t : t,
      r = 1 - t;
    let x = a[j] * r + b[k] * s,
      y = a[j + 1] * r + b[k + 1] * s,
      z = a[j + 2] * r + b[k + 2] * s,
      w = a[j + 3] * r + b[k + 3] * s;
    const l = 1 / (sqrt(x * x + y * y + z * z + w * w) || 1);
    o[i] = x * l;
    o[i + 1] = y * l;
    o[i + 2] = z * l;
    o[i + 3] = w * l;
  };
  const qbasis = (o, i, ax, ay, az, bx, by, bz, cx, cy, cz) => {
    const t = ax + by + cz;
    let x, y, z, w;
    if (t > 0) {
      const s = sqrt(t + 1) * 2;
      w = s / 4;
      x = (bz - cy) / s;
      y = (cx - az) / s;
      z = (ay - bx) / s;
    } else if (ax > by && ax > cz) {
      const s = sqrt(1 + ax - by - cz) * 2;
      w = (bz - cy) / s;
      x = s / 4;
      y = (bx + ay) / s;
      z = (cx + az) / s;
    } else if (by > cz) {
      const s = sqrt(1 + by - ax - cz) * 2;
      w = (cx - az) / s;
      x = (bx + ay) / s;
      y = s / 4;
      z = (cy + bz) / s;
    } else {
      const s = sqrt(1 + cz - ax - by) * 2;
      w = (ay - bx) / s;
      x = (cx + az) / s;
      y = (cy + bz) / s;
      z = s / 4;
    }
    o[i] = x;
    o[i + 1] = y;
    o[i + 2] = z;
    o[i + 3] = w;
  }; // 列 a,b,c が各軸
  const qdh = (o, i, d, h) =>
    qbasis(
      o,
      i,
      d[0],
      d[1],
      d[2],
      h[0],
      h[1],
      h[2],
      d[1] * h[2] - d[2] * h[1],
      d[2] * h[0] - d[0] * h[2],
      d[0] * h[1] - d[1] * h[0]
    ); // 向き d と蝶番の軸 h から
  const nrm = v => {
      const l = 1 / (Math.hypot(v[0], v[1], v[2]) || 1);
      v[0] *= l;
      v[1] *= l;
      v[2] *= l;
      return v;
    },
    crs = (o, a, b) => {
      const x = a[1] * b[2] - a[2] * b[1],
        y = a[2] * b[0] - a[0] * b[2],
        z = a[0] * b[1] - a[1] * b[0];
      o[0] = x;
      o[1] = y;
      o[2] = z;
      return o;
    },
    dt3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  // ---- 制御値の一覧 ----
  const NAMES = (
    'hx hy hz hYaw hPit hRol sYaw sPit sRol cYaw cPit cRol nYaw nPit nRol bYaw bPit bRol bPy bx by bz jaw lid eyeX eyeY browUp ' +
    ['L', 'R']
      .map(
        s =>
          `k${s}u k${s}f a${s}s a${s}o a${s}t a${s}e w${s}x w${s}y w${s}z i${s} t${s}x t${s}y t${s}z p${s} g${s} o${s}x o${s}y o${s}z o${s}w f${s} F${s}x F${s}y F${s}z F${s}p F${s}w F${s}r T${s} K${s}`
      )
      .join(' ') +
    ' ' +
    ['L', 'R'].map(s => `H${s}x H${s}y H${s}z H${s}p H${s}w H${s}r U${s} J${s}`).join(' ') +
    ' tY tP tC ear mth'
  ).split(' '); // H*: 四つ足の前足 / t*: 尾
  const CH = {};
  NAMES.forEach((n, i) => (CH[n] = i));
  const NC = NAMES.length,
    DEF = new Float32Array(NC);
  DEF[CH.oLw] = DEF[CH.oRw] = 1;
  DEF[CH.aLo] = DEF[CH.aRo] = 9;
  DEF[CH.aLe] = DEF[CH.aRe] = 16;
  DEF[CH.fL] = DEF[CH.fR] = 0.35;
  DEF[CH.bPy] = 0.9;
  DEF[CH.aLs] = DEF[CH.aRs] = 2;

  // ---- キー表 → なめらかな曲線 ----
  // キーの省略記法: h:[x,y,z] 腰位置 / hr:[yaw,pitch,roll] 腰 / s,c,n: 背・胸・頭 / b:[yaw,pitch,roll] 体全体 / R,L:{p:[x,y,z]手の位置, b:剣の向き, e:刃の向き, sw:ひじの回し, f:握り}
  // FL,FR:[x,y,z,つま先の上下,向き] 足 / その他は制御値の名前そのまま
  function expand(k) {
    const o = {};
    const put = (ns, v) =>
      ns.split(' ').forEach((n, i) => {
        if (v[i] !== undefined) o[n] = v[i];
      });
    for (const q in k) {
      const v = k[q];
      if (q === 'h') put('hx hy hz', v);
      else if (q === 'hr') put('hYaw hPit hRol', v);
      else if (q === 's') put('sYaw sPit sRol', v);
      else if (q === 'c') put('cYaw cPit cRol', v);
      else if (q === 'n') put('nYaw nPit nRol', v);
      else if (q === 'b') put('bYaw bPit bRol', v);
      else if (q === 'off') put('bx by bz', v);
      else if (q === 'FL' || q === 'FR' || q === 'HL' || q === 'HR')
        put(['x', 'y', 'z', 'p', 'w', 'r'].map(c => q + c).join(' '), v);
      else if (q === 'aL' || q === 'aR') put(['s', 'o', 't', 'e'].map(c => q + c).join(' '), v);
      else if (q === 'wL' || q === 'wR') put(['x', 'y', 'z'].map(c => q + c).join(' '), v);
      else if (q === 'kL' || q === 'kR') put([q + 'u', q + 'f'].join(' '), v);
      else if (q === 'R' || q === 'L') {
        if (v.p) {
          put(['x', 'y', 'z'].map(c => 't' + q + c).join(' '), v.p);
          o['i' + q] = v.i === undefined ? 1 : v.i;
        }
        if (v.b) {
          const X = nrm(v.b.slice()),
            E = v.e.slice(),
            d = dt3(X, E);
          nrm(E.map((_, i) => (E[i] -= d * X[i])) && E);
          o['_o' + q] = [X, E];
          o['g' + q] = 1;
        }
        if (v.sw !== undefined) o['p' + q] = v.sw;
        if (v.f !== undefined) o['f' + q] = v.f;
      } else if (q !== 't') o[q] = v;
    }
    return o;
  }
  function track(ks) {
    // [[t,v],...] → 行き過ぎない3次曲線
    const n = ks.length,
      T = ks.map(k => k[0]),
      Y = ks.map(k => k[1]),
      m = new Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) {
      const a = (Y[i] - Y[i - 1]) / (T[i] - T[i - 1]),
        b = (Y[i + 1] - Y[i]) / (T[i + 1] - T[i]);
      m[i] = a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    }
    return { T, Y, m, n };
  }
  const evalT = (k, t) => {
    const { T, Y, m, n } = k;
    if (n === 1 || t <= T[0]) return Y[0];
    if (t >= T[n - 1]) return Y[n - 1];
    let i = 0;
    while (t > T[i + 1]) i++;
    const h = T[i + 1] - T[i],
      s = (t - T[i]) / h,
      s2 = s * s,
      s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * Y[i] + (s3 - 2 * s2 + s) * h * m[i] + (3 * s2 - 2 * s3) * Y[i + 1] + (s3 - s2) * h * m[i + 1];
  };
  const clips = {}; // 名前 → クリップ
  function clip(name, o, keys) {
    if (typeof o === 'function') {
      clips[name] = { name, dur: 1, loop: true, fn: o };
      return;
    }
    const c = (clips[name] = { name, dur: 1, loop: false, ...o });
    if (!keys) return;
    const tr = {};
    for (const k of keys) {
      const e = expand(k[1]);
      for (const q in e) (tr[q] = tr[q] || []).push([k[0], e[q]]);
    }
    c.tr = [];
    for (const q in tr) {
      if (q[0] === '_') {
        let p = null;
        const s = q[2],
          Q = tr[q].map(([t, v]) => {
            const f = new Float32Array(4);
            f.v = v;
            return [t, f];
          });
        c['ori' + s] = Q;
        void p;
        continue;
      }
      if (!(q in CH)) throw new Error(name + ': 不明な制御値 ' + q);
      c.tr.push([CH[q], track(tr[q])]);
    }
  }

  // ---- 骨格に合わせたリグ ----
  const rigs = new WeakMap(),
    Z4 = new Float32Array([0, 0, 0, 1]);
  function limb(M, a, b, c, d) {
    // 太もも-すね-足-つま先 / 上腕-前腕-手
    const I = [a, b, c, d].map(n => (n === undefined ? -1 : M.id[n] === undefined ? -1 : M.id[n])),
      P = i => [M.rest[i * 3], M.rest[i * 3 + 1], M.rest[i * 3 + 2]],
      A = P(I[0]),
      B = P(I[1]),
      C = P(I[2]),
      sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]],
      u = sub(B, A),
      v = sub(C, B),
      L = { a: I[0], b: I[1], c: I[2], d: I[3], la: Math.hypot(...u), lb: Math.hypot(...v), A, B, C };
    nrm(u);
    nrm(v);
    const h = nrm(crs([0, 0, 0], u, v));
    L.h0 = h;
    L.e0 = Math.acos(clamp(dt3(u, v), -1, 1));
    L.qa = new Float32Array(4);
    L.qb = new Float32Array(4);
    qdh(L.qa, 0, u, h);
    qdh(L.qb, 0, v, h);
    if (I[3] >= 0) L.D = P(I[3]);
    return L;
  }
  function rigOf(M) {
    let R = rigs.get(M);
    if (R) return R;
    const id = n => (M.id[n] === undefined ? -1 : M.id[n]);
    R = { M, kind: M.meta.rig || 'human' };
    for (const n of ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'jaw', 'eyeL', 'eyeR', 'lidL', 'lidR', 'clavL', 'clavR'])
      R[n] = id(n);
    R.legL = limb(M, 'thighL', 'shinL', 'footL', 'toeL');
    R.legR = limb(M, 'thighR', 'shinR', 'footR', 'toeR');
    R.k = R.legL.A[1] / 0.905;
    if (R.kind === 'human') {
      R.armL = limb(M, 'armL', 'foreL', 'handL');
      R.armR = limb(M, 'armR', 'foreR', 'handR');
      const h = M.meta.hand;
      for (const s of ['L', 'R']) {
        const f = v => (s === 'L' ? v : [-v[0], v[1], v[2]]),
          X = f(h.X),
          Y = f(h.Y),
          Z = f(h.Z),
          g = s === 'L' ? 1 : -1;
        R['hq' + s] = new Float32Array(4);
        qbasis(R['hq' + s], 0, X[0], X[1], X[2], Y[0], Y[1], Y[2], g * Z[0], g * Z[1], g * Z[2]);
        R['fg' + s] = ['thumb1', 'thumb2', 'index1', 'index2', 'grip1', 'grip2'].map(n => id(n + s));
        R['hx' + s] = X;
        R['hy' + s] = Y;
        R['hz' + s] = Z;
      }
      R.ak = R.armL.la / 0.272;
    } else {
      R.k = R.legL.A[1] / 0.7;
      R.foreL = limb(M, 'armL', 'foreL', 'handL', 'pawL');
      R.foreR = limb(M, 'armR', 'foreR', 'handR', 'pawR');
      for (const l of [R.legL, R.legR, R.foreL, R.foreR]) l.paw = true;
      R.foreL.back = R.foreR.back = true;
      R.tail = [1, 2, 3, 4].map(i => id('tail' + i)).filter(i => i >= 0);
      R.ears = ['earL', 'earR'].map(id);
    }
    rigs.set(M, R);
    return R;
  }

  // ---- 制御値 → 骨の姿勢(q: ローカル回転, t: 腰のずれ) ----
  const NB = 64,
    wq = new Float32Array(NB * 4),
    wp = new Float32Array(NB * 3),
    T1 = new Float32Array(8),
    v1 = [0, 0, 0],
    v2 = [0, 0, 0],
    v3 = [0, 0, 0],
    hv = [0, 0, 0],
    uv = [0, 0, 0],
    vv = [0, 0, 0],
    qt = new Float32Array(4),
    qs = new Float32Array(4),
    qr = new Float32Array(4);
  // solve が扱っている1体(毎フレーム関数を作らないよう、モジュールの変数に置く)
  let sOff = null,
    sPar = null,
    sTr = null,
    sQ = null,
    sC = null;
  const fk = i => {
    const p = sPar[i],
      i3 = i * 3,
      p3 = p * 3;
    qrot(wp, i3, wq, p * 4, sOff[i3] + sTr[i3], sOff[i3 + 1] + sTr[i3 + 1], sOff[i3 + 2] + sTr[i3 + 2]);
    wp[i3] += wp[p3];
    wp[i3 + 1] += wp[p3 + 1];
    wp[i3 + 2] += wp[p3 + 2];
    qmul(wq, i * 4, wq, p * 4, sQ, i * 4);
  };
  // 世界の向きを指定
  const setW = (i, q, j) => {
    qmulInv(sQ, i * 4, wq, sPar[i] * 4, q, j);
    fk(i);
  };
  const g = n => sC[CH[n]];
  function solve(R, C, Q, Tr) {
    const M = R.M,
      k = R.k;
    sOff = M.off;
    sPar = M.parent;
    sTr = Tr;
    sQ = Q;
    sC = C;
    Tr.fill(0);
    for (let i = 0; i < M.nb * 4; i++) Q[i] = (i & 3) === 3 ? 1 : 0;
    // 体全体の傾き(でんぐり返し・倒れる)。root に入れる
    const r = R.root;
    wq[r * 4] = wq[r * 4 + 1] = wq[r * 4 + 2] = 0;
    wq[r * 4 + 3] = 1;
    wp[r * 3] = wp[r * 3 + 1] = wp[r * 3 + 2] = 0;
    const py = C[CH.bPy] * k;
    qeuler(Q, r * 4, g('bYaw'), g('bPit'), g('bRol'));
    qrot(v1, 0, Q, r * 4, 0, -py, 0);
    Tr[r * 3] = v1[0] + g('bx') * k;
    Tr[r * 3 + 1] = v1[1] + py + g('by') * k;
    Tr[r * 3 + 2] = v1[2] + g('bz') * k; // 以下は root から見た座標で解く
    const h = R.hips;
    Tr[h * 3] = g('hx') * k;
    Tr[h * 3 + 1] = g('hy') * k;
    Tr[h * 3 + 2] = g('hz') * k;
    qeuler(Q, h * 4, g('hYaw'), g('hPit'), g('hRol'));
    fk(h);
    qeuler(Q, R.spine * 4, g('sYaw'), g('sPit'), g('sRol'));
    fk(R.spine);
    qeuler(Q, R.chest * 4, g('cYaw'), g('cPit'), g('cRol'));
    fk(R.chest);
    if (R.neck >= 0) {
      qeuler(Q, R.neck * 4, g('nYaw') * 0.45, g('nPit') * 0.45, g('nRol') * 0.5);
      fk(R.neck);
    }
    qeuler(Q, R.head * 4, g('nYaw') * 0.55, g('nPit') * 0.55, g('nRol') * 0.5);
    fk(R.head);
    if (R.jaw >= 0) qeuler(Q, R.jaw * 4, 0, g('jaw'), 0);
    if (R.eyeL >= 0) qeuler(Q, R.eyeL * 4, g('eyeX'), g('eyeY'), 0);
    if (R.eyeR >= 0) qeuler(Q, R.eyeR * 4, g('eyeX'), g('eyeY'), 0);
    const lid = g('lid') * 41 + g('eyeY') * 0.35;
    if (R.lidL >= 0) qeuler(Q, R.lidL * 4, 0, lid, 0);
    if (R.lidR >= 0) qeuler(Q, R.lidR * 4, 0, lid, 0);
    leg(R.legL, C, CH.FLx, CH.TL, CH.KL, 1, k, fk, setW, Q);
    leg(R.legR, C, CH.FRx, CH.TR, CH.KR, -1, k, fk, setW, Q);
    if (R.kind === 'human') {
      arm(R, 'L', 1, C, fk, setW, Q);
      arm(R, 'R', -1, C, fk, setW, Q);
    } else {
      if (R.clavL >= 0) {
        qeuler(Q, R.clavL * 4, 0, g('JL'), 0);
        fk(R.clavL);
      }
      if (R.clavR >= 0) {
        qeuler(Q, R.clavR * 4, 0, g('JR'), 0);
        fk(R.clavR);
      }
      leg(R.foreL, C, CH.HLx, CH.UL, -1, 1, k, fk, setW, Q);
      leg(R.foreR, C, CH.HRx, CH.UR, -1, -1, k, fk, setW, Q);
      const tail = R.tail,
        ears = R.ears;
      for (let n = 0; n < tail.length; n++) qeuler(Q, tail[n] * 4, g('tY') * (0.6 + n * 0.25), g('tP') + g('tC') * n, 0);
      for (let n = 0; n < 2; n++) if (ears[n] >= 0) qeuler(Q, ears[n] * 4, 0, g('ear'), (n ? 1 : -1) * g('ear') * 0.4);
    }
  }
  // 2本の骨を目標へ届かせる。pole はひじ・ひざを向けたい方向
  function ik(L, ax, ay, az, tx, ty, tz, px, py, pz) {
    let dx = tx - ax,
      dy = ty - ay,
      dz = tz - az,
      d = sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    dx /= d;
    dy /= d;
    dz /= d;
    const mx = (L.la + L.lb) * 0.9985,
      mn = abs(L.la - L.lb) * 1.02 + 0.02;
    d = clamp(d, mn, mx);
    let q = px * dx + py * dy + pz * dz;
    px -= q * dx;
    py -= q * dy;
    pz -= q * dz;
    q = 1 / (sqrt(px * px + py * py + pz * pz) || 1);
    px *= q;
    py *= q;
    pz *= q;
    const c = clamp((L.la * L.la + d * d - L.lb * L.lb) / (2 * L.la * d), -1, 1),
      s = sqrt(1 - c * c);
    uv[0] = dx * c + px * s;
    uv[1] = dy * c + py * s;
    uv[2] = dz * c + pz * s;
    vv[0] = dx * d - uv[0] * L.la;
    vv[1] = dy * d - uv[1] * L.la;
    vv[2] = dz * d - uv[2] * L.la;
    nrm(vv); // 蝶番: u から v へ曲がる軸
    hv[0] = dy * pz - dz * py;
    hv[1] = dz * px - dx * pz;
    hv[2] = dx * py - dy * px;
    hv[0] = -hv[0];
    hv[1] = -hv[1];
    hv[2] = -hv[2];
    nrm(hv);
  }
  const conj = new Float32Array(4),
    fromRest = (o, d, h, q0) => {
      qdh(qt, 0, d, h);
      conj[0] = -q0[0];
      conj[1] = -q0[1];
      conj[2] = -q0[2];
      conj[3] = q0[3];
      qmul(o, 0, qt, 0, conj, 0);
    };
  function leg(L, C, f, tc, kc, sd, k, fk, setW, Q) {
    // f から順に x,y,z,p,w,r: 足首(かかとを着けた姿勢)のずれ・つま先の上下・向き・傾き
    const pit = -C[f + 3],
      yaw = C[f + 4] * sd; // 負=かかとを上げる, 正=つま先を上げる
    qeuler(qs, 0, yaw, pit, C[f + 5]);
    let x = L.C[0] + C[f] * k * sd,
      y = L.C[1] + C[f + 1] * k,
      z = L.C[2] + C[f + 2] * k;
    if (L.D) {
      // つま先を下げるときは母指球、上げるときはかかとを支点に
      const t = pit > 0 || L.paw,
        bx = t ? L.D[0] - L.C[0] : 0,
        by = t ? L.D[1] - L.C[1] : -L.C[1] * 0.9,
        bz = t ? L.D[2] - L.C[2] : -0.035 * k;
      qeuler(qr, 0, yaw, 0, 0);
      qrot(v1, 0, qr, 0, bx, by, bz);
      qrot(v2, 0, qs, 0, bx, by, bz);
      x += v1[0] - v2[0];
      y += v1[1] - v2[1];
      z += v1[2] - v2[2];
    }
    const a = L.a,
      i3 = a * 3;
    fk(a);
    const ka = kc >= 0 ? C[kc] * sd * D : 0,
      ya = yaw * D * 0.7 + ka;
    ik(L, wp[i3], wp[i3 + 1], wp[i3 + 2], x, y, z, sin(ya) * (L.back ? -1 : 1), 0, cos(ya) * (L.back ? -1 : 1));
    fromRest(qr, uv, hv, L.qa);
    setW(a, qr, 0);
    fromRest(qr, vv, hv, L.qb);
    setW(L.b, qr, 0);
    setW(L.c, qs, 0);
    if (L.d >= 0) {
      qeuler(Q, L.d * 4, 0, C[tc], 0);
      fk(L.d);
    }
  }
  // 手首・指の小さな回転
  const twist = (Q, i, ax, a) => {
    const s = sin((a * D) / 2);
    qr[0] = ax[0] * s;
    qr[1] = ax[1] * s;
    qr[2] = ax[2] * s;
    qr[3] = cos((a * D) / 2);
    qmul(qs, 0, Q, i * 4, qr, 0);
    Q.set(qs, i * 4);
  };
  const bend = (Q, i, X, sd, a) => {
    if (i < 0) return;
    const s = sin((-a * D) / 2) * sd;
    Q[i * 4] = X[0] * s;
    Q[i * 4 + 1] = X[1] * s;
    Q[i * 4 + 2] = X[2] * s;
    Q[i * 4 + 3] = cos((a * D) / 2);
  };
  const AKEY = {
    L: { arm: 'armL', ku: CH.kLu, clav: 'clavL', hx: 'hxL', hy: 'hyL', hz: 'hzL', hq: 'hqL', fg: 'fgL' },
    R: { arm: 'armR', ku: CH.kRu, clav: 'clavR', hx: 'hxR', hy: 'hyR', hz: 'hzR', hq: 'hqR', fg: 'fgR' },
  };
  function arm(R, S, sd, C, fk, setW, Q) {
    const N = AKEY[S],
      L = R[N.arm],
      c = N.ku,
      cl = R[N.clav],
      ak = R.ak;
    qeuler(Q, cl * 4, C[c + 1] * -sd, 0, C[c] * sd);
    fk(cl);
    fk(L.a);
    const i3 = L.a * 3,
      wi = C[c + 9],
      ch = R.chest * 4;
    // 直接指定: 振り・開き・ひねり・ひじ(胸から見た向き)
    const sw = C[c + 2] * D,
      ou = C[c + 3] * D,
      tw = C[c + 4] * D,
      el = C[c + 5] * D;
    v1[0] = sin(ou) * sd;
    v1[1] = -cos(ou) * cos(sw);
    v1[2] = cos(ou) * sin(sw);
    v2[0] = -1;
    v2[1] = 0;
    v2[2] = 0;
    let d = dt3(v1, v2);
    for (let i = 0; i < 3; i++) v2[i] -= d * v1[i];
    nrm(v2);
    crs(v3, v1, v2);
    const ct = cos(tw),
      st = sin(tw) * sd;
    for (let i = 0; i < 3; i++) hv[i] = v2[i] * ct + v3[i] * st;
    crs(v3, hv, v1);
    const ce = cos(el),
      se = sin(el);
    for (let i = 0; i < 3; i++) {
      uv[i] = v1[i];
      vv[i] = v1[i] * ce + v3[i] * se;
    }
    qrot(uv, 0, wq, ch, uv[0], uv[1], uv[2]);
    qrot(vv, 0, wq, ch, vv[0], vv[1], vv[2]);
    qrot(hv, 0, wq, ch, hv[0], hv[1], hv[2]);
    fromRest(qa, uv, hv, L.qa);
    fromRest(qb, vv, hv, L.qb);
    if (wi > 0) {
      // 目標へ手を伸ばす(root から見た位置)
      const kk = R.k,
        front = C[c + 13] >= 120, // ひじの回しに 180 を足すと、ひじを体の前へ出す(腕組み)
        p = (C[c + 13] - (front ? 180 : 0)) * D;
      qrot(v3, 0, wq, ch, sd * cos(p) * 0.75, -sin(p) - 0.45, (front ? 0.45 : -0.55) * cos(p));
      ik(L, wp[i3], wp[i3 + 1], wp[i3 + 2], C[c + 10] * ak * 1, C[c + 11] * kk, C[c + 12] * ak, v3[0], v3[1], v3[2]);
      fromRest(qc, uv, hv, L.qa);
      fromRest(qd, vv, hv, L.qb);
      if (wi >= 0.999) {
        qa.set(qc);
        qb.set(qd);
      } else {
        qnlerp(qa, 0, qa, 0, qc, 0, wi);
        qnlerp(qb, 0, qb, 0, qd, 0, wi);
      }
    }
    setW(L.a, qa, 0);
    setW(L.b, qb, 0);
    qeuler(Q, L.c * 4, 0, 0, 0);
    const X = R[N.hx];
    twist(Q, L.c, R[N.hy], C[c + 8] * sd);
    twist(Q, L.c, X, C[c + 6] * sd);
    twist(Q, L.c, R[N.hz], C[c + 7] * sd);
    fk(L.c);
    const wg = C[c + 14];
    if (wg > 0) {
      qs[0] = C[c + 15];
      qs[1] = C[c + 16];
      qs[2] = C[c + 17];
      qs[3] = C[c + 18];
      const l = 1 / (Math.hypot(qs[0], qs[1], qs[2], qs[3]) || 1);
      for (let i = 0; i < 4; i++) qs[i] *= l;
      const h0 = R[N.hq];
      conj[0] = -h0[0];
      conj[1] = -h0[1];
      conj[2] = -h0[2];
      conj[3] = h0[3];
      qmul(qr, 0, qs, 0, conj, 0);
      const j = L.c * 4;
      if (wg < 0.999) {
        qnlerp(qr, 0, wq, j, qr, 0, wg);
      }
      setW(L.c, qr, 0);
    }
    // 手首のひねりの半分を前腕へ回す(袖口がねじ切れないように)
    {
      const j = L.c * 4,
        e = L.ax || (L.ax = nrm([L.C[0] - L.B[0], L.C[1] - L.B[1], L.C[2] - L.B[2]]));
      let a = 2 * Math.atan2(Q[j] * e[0] + Q[j + 1] * e[1] + Q[j + 2] * e[2], Q[j + 3]);
      if (a > Math.PI) a -= PI2;
      if (a < -Math.PI) a += PI2;
      const n = sin(a * 0.25),
        w = cos(a * 0.25);
      qr[0] = e[0] * n;
      qr[1] = e[1] * n;
      qr[2] = e[2] * n;
      qr[3] = w;
      qmul(qs, 0, Q, L.b * 4, qr, 0);
      Q.set(qs, L.b * 4);
      qr[0] = -qr[0];
      qr[1] = -qr[1];
      qr[2] = -qr[2];
      qmul(qs, 0, qr, 0, Q, j);
      Q.set(qs, j);
      fk(L.b);
      fk(L.c);
    }
    // 指: 0=開く 1=握る
    const f = C[c + 19],
      F = R[N.fg],
      e = f - 0.3;
    bend(Q, F[2], X, sd, e * 78 - 4);
    bend(Q, F[3], X, sd, e * 105);
    bend(Q, F[4], X, sd, e * 88);
    bend(Q, F[5], X, sd, e * 112);
    bend(Q, F[0], X, sd, e * 26);
    bend(Q, F[1], X, sd, e * 45);
  }
  const qa = new Float32Array(4),
    qb = new Float32Array(4),
    qc = new Float32Array(4),
    qd = new Float32Array(4);

  // 剣の向き {b,e} → 四元数の列を作る(手の軸: 親指側=刃先, 指先側=刃)
  function oriQ(Q, C, t, wIdx) {
    if (!Q.done) {
      Q.done = 1;
      for (const [, f] of Q) {
        const [X, E] = f.v,
          z = crs([0, 0, 0], X, E);
        qbasis(f, 0, X[0], X[1], X[2], E[0], E[1], E[2], z[0], z[1], z[2]);
      }
      for (let i = 1; i < Q.length; i++) {
        const a = Q[i - 1][1],
          b = Q[i][1];
        if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0) for (let k = 0; k < 4; k++) b[k] = -b[k];
      }
      Q.tk = [0, 1, 2, 3].map(k => track(Q.map(([t, f]) => [t, f[k]])));
    }
    for (let k = 0; k < 4; k++) C[wIdx + k] = evalT(Q.tk[k], t);
  }

  function evalClip(c, t, C, ctx) {
    C.set(DEF);
    if (c.base) evalClip(clips[c.base], ctx.time, C, ctx);
    if (c.fn) c.fn(C, t, ctx);
    if (c.tr) for (let n = 0; n < c.tr.length; n++) C[c.tr[n][0]] = evalT(c.tr[n][1], t);
    if (c.oriL) oriQ(c.oriL, C, t, CH.oLx);
    if (c.oriR) oriQ(c.oriR, C, t, CH.oRx);
    if (c.post) c.post(C, t, ctx);
  }

  // ---- 風 ----
  // env.wind は [x,z] / [x,y,z] / {x,z,s} のどれでもよい。数でない値が混じっていたら無風とみなす
  // (ばねに NaN が1度でも入ると、髪や裾が消えたまま戻らないため)
  const readWind = (W, own) => {
    const e = gfx.env,
      w = (e && e.wind) || own;
    let x = 0,
      y = 0,
      z = 0;
    if (w) {
      const s = e && e.windPow !== undefined ? e.windPow * (e.closed ? 0.35 : 1) : 1;
      if (w.length === 2) {
        x = w[0] * s;
        z = w[1] * s;
      } else if (w.length > 2) {
        x = w[0];
        y = w[1];
        z = w[2];
      } else {
        const k = w.s === undefined ? 1 : w.s;
        x = w.x * k;
        y = (w.y || 0) * k;
        z = w.z * k;
      }
    }
    const ok = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
    W[0] = ok ? x : 0;
    W[1] = ok ? y : 0;
    W[2] = ok ? z : 0;
  };

  // ---- ばね(髪・襟巻き・裾・尾) ----
  class Springs {
    constructor(I, defs) {
      const M = I.model;
      this.list = [];
      this.wind = [0, 0, 0];
      for (const d of defs)
        d.bones.forEach((n, j) => {
          const i = M.id[n];
          if (i === undefined) return;
          const nx = d.bones[j + 1],
            e = nx ? M.id[nx] : -1,
            r = M.rest,
            tail = e >= 0 ? [r[e * 3], r[e * 3 + 1], r[e * 3 + 2]] : d.end,
            ax = [tail[0] - r[i * 3], tail[1] - r[i * 3 + 1], tail[2] - r[i * 3 + 2]],
            len = Math.hypot(...ax);
          nrm(ax);
          this.list.push({
            i,
            p: M.parent[i],
            ax,
            len,
            cur: null,
            prev: [0, 0, 0],
            stiff: d.stiff,
            drag: d.drag,
            grav: d.grav || 0,
            wind: d.wind || 0,
            rad: d.rad || 0.02,
            soft: j / d.bones.length,
            col: (d.col || []).map(c => ({ a: M.id[c[0]], b: M.id[c[1]], r: c[2], r2: c[3] || c[2] })),
            lim: cos((d.lim || 75) * D),
            ph: j * 0.9 + i,
          });
        });
      this.acc = 0;
    }
    reset() {
      for (const s of this.list) s.cur = null;
    }
    step(I, dt, time) {
      if (dt <= 0) return;
      const n = Math.min(3, Math.max(1, Math.round(dt * 60))),
        h = Math.min(dt / n, 1 / 40),
        W = this.wind;
      for (let k = 0; k < n; k++)
        for (const s of this.list) {
          const wq = I.wq,
            wp = I.wp,
            p = s.p * 4,
            i = s.i,
            hx = wp[i * 3],
            hy = wp[i * 3 + 1],
            hz = wp[i * 3 + 2],
            L = s.len * I.ws[i];
          qrot(v1, 0, wq, p, s.ax[0], s.ax[1], s.ax[2]);
          if (!s.cur) {
            s.cur = [hx + v1[0] * L, hy + v1[1] * L, hz + v1[2] * L];
            s.prev = s.cur.slice();
          }
          // 離れすぎた時と、数でなくなった時は置き直す
          if (!((s.cur[0] - hx) ** 2 + (s.cur[1] - hy) ** 2 + (s.cur[2] - hz) ** 2 < 4)) {
            s.cur[0] = s.prev[0] = hx + v1[0] * L;
            s.cur[1] = s.prev[1] = hy + v1[1] * L;
            s.cur[2] = s.prev[2] = hz + v1[2] * L;
          }
          const gust = 0.55 + 0.45 * sin(time * 1.7 + s.ph * 0.6) + 0.3 * sin(time * 5.3 + s.ph * 1.3),
            wi = s.wind * gust,
            c = s.cur,
            q = s.prev,
            dr = Math.pow(1 - s.drag, h * 60),
            st = s.stiff * L * h * h;
          let x = c[0] + (c[0] - q[0]) * dr + v1[0] * st + W[0] * wi * h * h,
            y =
              c[1] +
              (c[1] - q[1]) * dr +
              v1[1] * st -
              s.grav * h * h +
              (W[1] + 0.25 * abs(W[0]) * sin(time * 7 + s.ph * 2)) * wi * h * h,
            z = c[2] + (c[2] - q[2]) * dr + v1[2] * st + W[2] * wi * h * h;
          for (const o of s.col)
            for (let f = 1; f > 0.4; f -= 0.45) {
              const a = o.a * 3,
                b = o.b * 3,
                ex = wp[b] - wp[a],
                ey = wp[b + 1] - wp[a + 1],
                ez = wp[b + 2] - wp[a + 2],
                X = hx + (x - hx) * f,
                Y = hy + (y - hy) * f,
                Z = hz + (z - hz) * f,
                l2 = ex * ex + ey * ey + ez * ez || 1,
                t = clamp(((X - wp[a]) * ex + (Y - wp[a + 1]) * ey + (Z - wp[a + 2]) * ez) / l2, 0, 1),
                dx = X - wp[a] - ex * t,
                dy = Y - wp[a + 1] - ey * t,
                dz = Z - wp[a + 2] - ez * t,
                d = sqrt(dx * dx + dy * dy + dz * dz),
                r = (lerp(o.r, o.r2, t) + s.rad) * I.scale;
              if (d < r && d > 1e-5) {
                const m = (r - d) / d / f;
                x += dx * m;
                y += dy * m;
                z += dz * m;
              }
            }
          let dx = x - hx,
            dy = y - hy,
            dz = z - hz,
            l = 1 / (sqrt(dx * dx + dy * dy + dz * dz) || 1);
          dx *= l;
          dy *= l;
          dz *= l;
          const dt_ = dx * v1[0] + dy * v1[1] + dz * v1[2];
          if (dt_ < s.lim) {
            let ox = dx - v1[0] * dt_,
              oy = dy - v1[1] * dt_,
              oz = dz - v1[2] * dt_;
            const m = sqrt(1 - s.lim * s.lim) / (sqrt(ox * ox + oy * oy + oz * oz) || 1);
            dx = v1[0] * s.lim + ox * m;
            dy = v1[1] * s.lim + oy * m;
            dz = v1[2] * s.lim + oz * m;
          }
          q[0] = c[0];
          q[1] = c[1];
          q[2] = c[2];
          c[0] = hx + dx * L;
          c[1] = hy + dy * L;
          c[2] = hz + dz * L;
          if (k < n - 1) continue; // 元の向き v1 → 実際の向き への最短回転を骨に反映
          const cx = v1[1] * dz - v1[2] * dy,
            cy = v1[2] * dx - v1[0] * dz,
            cz = v1[0] * dy - v1[1] * dx,
            w = 1 + dx * v1[0] + dy * v1[1] + dz * v1[2],
            m = 1 / (sqrt(cx * cx + cy * cy + cz * cz + w * w) || 1);
          qr[0] = cx * m;
          qr[1] = cy * m;
          qr[2] = cz * m;
          qr[3] = w * m;
          qmul(qs, 0, qr, 0, wq, p);
          wq.set(qs, i * 4);
          qmulInv(I.q, i * 4, wq, p, qs, 0);
          child(I, i);
        }
    }
  }
  function child(I, i) {
    const M = I.model,
      P = M.parent,
      o = M.off,
      wq = I.wq,
      wp = I.wp;
    for (let c = i + 1; c < M.nb; c++)
      if (P[c] === i) {
        const s = I.ws[i],
          c3 = c * 3;
        qrot(v3, 0, wq, i * 4, (o[c3] + I.t[c3]) * s, (o[c3 + 1] + I.t[c3 + 1]) * s, (o[c3 + 2] + I.t[c3 + 2]) * s);
        wp[c3] = wp[i * 3] + v3[0];
        wp[c3 + 1] = wp[i * 3 + 1] + v3[1];
        wp[c3 + 2] = wp[i * 3 + 2] + v3[2];
        qmul(wq, c * 4, wq, i * 4, I.q, c * 4);
        child(I, c);
      }
  }

  // ---- 1体ぶんの動きの管理 ----
  const UPPER = ['spine', 'chest', 'neck', 'head', 'clavL', 'clavR', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR'];
  // 骨 i に小さな回転を上乗せする
  const addRot = (q, i, y, p, r) => {
    if (i < 0) return;
    qeuler(qr, 0, y, p, r);
    qmul(qs, 0, q, i * 4, qr, 0);
    q.set(qs, i * 4);
  };
  // かなの母音(0 閉じる 1あ 2い 3う 4え 5お)。漢字や記号は、文字の番号から決める
  const ROWS = ['んっンッまばぱむぶぷマバパムブプ・', 'あかさたなはやらわがざだゃアカサタナハヤラワガザダャァ', 'いきしちにひりぎじみびぴイキシチニヒリギジミビピィ', 'うくすつぬふゆるぐずゅウクスツヌフユルグズュゥ', 'えけせてねへれげぜでめべぺエケセテネヘレゲゼデメベペェ', 'おこそとのほよろをごぞどもぼぽょオコソトノホヨロヲゴゾドモボポョォ'];
  const vowel = c => {
    for (let i = 0; i < 6; i++) if (ROWS[i].includes(c)) return i;
    const n = c.charCodeAt(0);
    return n < 0x3040 ? 0 : 1 + (n % 5);
  };
  class Anim {
    constructor(I, o = {}) {
      this.I = I;
      const M = I.model,
        n = M.nb;
      this.R = rigOf(M);
      this.C = new Float32Array(NC);
      this.q0 = new Float32Array(n * 4);
      this.t0 = new Float32Array(n * 3);
      this.q1 = new Float32Array(n * 4);
      this.t1 = new Float32Array(n * 3);
      this.layers = [];
      this.time = Math.random() * 10;
      this.seed = Math.random() * 100;
      this.phase = 0;
      this.speed = 0;
      this.lx = I.pos[0];
      this.lz = I.pos[2];
      this.lyaw = I.yaw;
      this.turn = 0;
      this.lean = 0;
      this.leanV = 0;
      this.hitV = [0, 0, 0];
      this.hitP = [0, 0, 0];
      this.look = null;
      this.lkX = 0;
      this.lkY = 0;
      this.blinkT = 2;
      this.talking = false;
      this.ground = null;
      this.footL = 0;
      this.footR = 0;
      this.style = o.style || M.meta.style || {};
      this.armed = !!o.armed;
      this.set = clipSets[this.R.kind];
      this.idle = o.idle || this.set.idle;
      this.idleNow = '';
      this.idleWas = '';
      this.idleK = 1;
      this.crouch = 0;
      this.moveW = 0;
      this.forced = null;
      this.accel = 0;
      this.mask = new Float32Array(n);
      const up = new Set(UPPER.map(k => M.id[k]));
      for (let i = 0; i < n; i++) this.mask[i] = up.has(i) || (M.parent[i] >= 0 && this.mask[M.parent[i]] > 0) ? 1 : 0;
      if (M.id.spine !== undefined) this.mask[M.id.spine] = 0.5;
      this.sp = M.meta.springs ? new Springs(I, M.meta.springs) : null;
      I.anim = this;
      I.setClip = (n, o) => this.play(n, o);
      Object.defineProperty(I, 'layers', { get: () => this.layers, configurable: true });
    }
    list() {
      const k = this.R.kind + ':';
      return Object.keys(clips)
        .filter(c => (k === 'human:' ? !c.includes(':') : c.startsWith(k)))
        .map(c => c.replace(k, ''));
    }
    find(n) {
      return clips[this.R.kind + ':' + n] || clips[n];
    }
    // 再生。o: fade 秒, dur 実際の長さ(秒), hold 最後で止める, mask 'upper', at 0..1 の進み具合を外から指定
    play(name, o = {}) {
      const c = this.find(name);
      if (!c) return null;
      const l = {
        c,
        t: (o.from || 0) * c.dur,
        w: 0,
        fade: o.fade === undefined ? 0.09 : o.fade,
        out: o.out === undefined ? c.out || 0.16 : o.out,
        rate: o.dur ? c.dur / o.dur : o.rate || 1,
        hold: o.hold === undefined ? !!c.hold : o.hold,
        mask: o.mask || c.mask || null,
        at: null,
        low: 1, // 下半身への効き。歩きながらの攻撃では下げて、足は歩かせたままにする
        end: false,
        onEnd: o.onEnd,
      };
      if (l.fade === 0) l.w = 1;
      for (const k of this.layers)
        if (!k.end && (k.mask === l.mask || !l.mask)) {
          k.end = true;
          k.out = Math.max(l.fade, 0.05);
          k.frozen = true;
        }
      this.layers.push(l);
      this.forced = null;
      return l;
    }
    stop(fade) {
      for (const l of this.layers) {
        l.end = true;
        if (fade !== undefined) l.out = fade;
      }
    }
    playing(name) {
      return this.layers.some(l => !l.end && (l.c.name === name || l.c.name === this.R.kind + ':' + name));
    }
    demo(name) {
      this.stop(0.2);
      this.forced = null;
      if (name === 'idle') return;
      if (name in this.set.gaits) this.forced = this.set.gaits[name];
      else {
        const f = () => this.play(name, { onEnd: () => setTimeout(f, 500) });
        f();
      }
    }
    // しゃがみ具合 crouch(0..1): 腰を落として背を丸める。立ち姿にも歩きにも効く
    sink(C) {
      const k = this.crouch;
      if (!k) return;
      C[CH.hy] -= 0.17 * k;
      C[CH.hz] -= 0.05 * k;
      C[CH.hPit] += 14 * k;
      C[CH.sPit] += 13 * k;
      C[CH.cPit] += 6 * k;
      C[CH.nPit] -= 28 * k;
    }
    hit(angle, power = 1) {
      const a = angle - this.I.yaw;
      this.hitV[0] += cos(a) * -9 * power;
      this.hitV[1] += sin(a) * 7 * power;
      this.hitV[2] += (Math.random() - 0.5) * 5 * power;
    } // のけぞりを上乗せ
    update(dt) {
      const I = this.I,
        R = this.R,
        nb = I.model.nb;
      this.time += dt; // --- 速さは実際に動いた距離から ---
      let dx = I.pos[0] - this.lx,
        dz = I.pos[2] - this.lz,
        dist = Math.hypot(dx, dz);
      this.lx = I.pos[0];
      this.lz = I.pos[2];
      if (dist > 3) {
        dist = 0;
        if (this.sp) this.sp.reset();
      }
      const f = this.forced;
      if (f) dist = f * dt;
      const v = dt > 0 ? dist / dt / I.scale : 0,
        pv = this.speed;
      this.speed = damp(this.speed, v, 14, dt);
      const fw = dist > 1e-5 && !f ? (dx * sin(I.yaw) + dz * cos(I.yaw)) / dist : 1;
      this.dir = fw < -0.35 ? -1 : 1;
      if (dt > 0) this.accel = damp(this.accel, (this.speed - pv) / dt, 10, dt);
      let dy = I.yaw - this.lyaw;
      this.lyaw = I.yaw;
      dy = Math.atan2(sin(dy), cos(dy));
      this.turn = damp(this.turn, dt > 0 ? clamp(dy / dt, -9, 9) : 0, 8, dt);
      const gait = this.set.move,
        S = gait.stride(this.speed);
      this.phase = (this.phase + (this.dir * dist) / I.scale / R.k / S + 1) % 1;
      this.moveW = damp(this.moveW, smooth(0.12, 0.55, this.speed), 16, dt);
      const C = this.C,
        w = this.moveW;
      // 立ち姿の切り替え(構える・構えを解く)はなめらかに混ぜる
      if (this.idle !== this.idleNow) {
        this.idleWas = this.idleNow && this.idleK > 0.5 ? this.idleNow : this.idleWas;
        this.idleNow = this.idle;
        this.idleK = this.idleWas ? 0 : 1;
      }
      this.idleK = Math.min(1, this.idleK + dt * 4.5);
      if (w < 0.995) {
        evalClip(clips[this.idle], this.time, C, this);
        this.sink(C);
        solve(R, C, this.q0, this.t0);
        if (this.idleK < 1) {
          const k = this.idleK;
          evalClip(clips[this.idleWas], this.time, C, this);
          this.sink(C);
          solve(R, C, this.q1, this.t1);
          mixP(this.q0, this.t0, this.q1, this.t1, 1 - k * k * (3 - 2 * k), null, nb);
        }
      }
      if (w > 0.005) {
        C.set(DEF);
        gait.fn(C, this.phase, this);
        this.sink(C);
        solve(R, C, w < 0.995 ? this.q1 : this.q0, w < 0.995 ? this.t1 : this.t0);
        if (w < 0.995) mixP(this.q0, this.t0, this.q1, this.t1, w, null, nb);
      }
      let act = 0,
        brow = 0;
      for (const l of this.layers) {
        // --- 重ねる動き ---
        if (l.at !== null) l.t = clamp(l.at, 0, 1) * l.c.dur;
        else if (!l.frozen) l.t += dt * l.rate;
        if (l.c.loop) {
          if (l.t > l.c.dur) l.t %= l.c.dur;
        } else if (l.t >= l.c.dur) {
          l.t = l.c.dur;
          if (!l.hold && !l.end) {
            l.end = true;
            if (l.onEnd) l.onEnd();
          }
        }
        l.w = l.end ? l.w - dt / Math.max(0.01, l.out) : Math.min(1, l.w + dt / Math.max(0.01, l.fade));
        if (l.w <= 0) continue;
        const k = l.w * l.w * (3 - 2 * l.w);
        evalClip(l.c, l.t, C, this);
        solve(R, C, this.q1, this.t1);
        mixP(this.q0, this.t0, this.q1, this.t1, k, l.mask === 'upper' || l.low < 1 ? this.mask : null, nb, l.mask === 'upper' ? 0 : l.low);
        if (!l.mask) act = Math.max(act, k * l.low);
        brow = lerp(brow, C[CH.browUp], k);
      }
      // 終わった動きを詰める(配列を作り直さない)
      let keep = 0;
      for (let i = 0; i < this.layers.length; i++) {
        const l = this.layers[i];
        if (l.w > 0 || !l.end) this.layers[keep++] = l;
      }
      this.layers.length = keep;
      this.act = act;
      this.brow = brow;
      const q = this.q0;
      // --- 上乗せ: 加速の傾き・曲がる傾き・のけぞり・視線・まばたき・口 ---
      const kL = 150,
        dL = 15,
        tgt = clamp(this.accel * 0.55, -14, 11);
      this.leanV += (kL * (tgt - this.lean) - dL * this.leanV) * Math.min(dt, 0.03);
      this.lean += this.leanV * Math.min(dt, 0.03);
      const bank = clamp(-this.turn * this.speed * 0.95, -17, 17) * (1 - act);
      addRot(q, R.hips, 0, this.lean * 0.45 * (1 - act), bank * 0.6);
      addRot(q, R.spine, clamp(this.turn * 3, -14, 14) * w, this.lean * 0.55 * (1 - act), bank * 0.3);
      if (R.kind === 'human') {
        addRot(q, R.legL.a, 0, -this.lean * 0.45 * (1 - act), -bank * 0.35);
        addRot(q, R.legR.a, 0, -this.lean * 0.45 * (1 - act), -bank * 0.35);
      }
      for (let i = 0; i < 3; i++) {
        const h = Math.min(dt, 0.03);
        this.hitV[i] += (-210 * this.hitP[i] - 17 * this.hitV[i]) * h * 1;
        this.hitP[i] += this.hitV[i] * h * 12;
      }
      const hp = this.hitP;
      if (abs(hp[0]) + abs(hp[1]) + abs(hp[2]) > 0.05) {
        addRot(q, R.spine, hp[2] * 0.8, hp[0] * 0.9, hp[1]);
        addRot(q, R.chest, hp[2], hp[0] * 1.1, hp[1] * 0.8);
        addRot(q, R.head, -hp[2], hp[0] * -0.8, hp[1] * -0.9);
      }
      let ty = 0,
        tp = 0;
      if (this.look) {
        const L = this.look,
          ex = L[0] - I.pos[0],
          ez = L[2] - I.pos[2],
          ey = L[1] - (I.pos[1] + I.model.height * 0.92 * I.scale),
          a = Math.atan2(ex, ez) - I.yaw,
          yaw = Math.atan2(sin(a), cos(a)) / D;
        if (abs(yaw) < 110) {
          ty = clamp(yaw, -72, 72);
          tp = clamp(-Math.atan2(ey, Math.hypot(ex, ez)) / D, -30, 30);
        }
      }
      this.lkX = damp(this.lkX, ty, 6, dt);
      this.lkY = damp(this.lkY, tp, 6, dt);
      const lk = 1 - act * 0.7;
      addRot(q, R.neck, this.lkX * 0.28 * lk, this.lkY * 0.25 * lk, 0);
      addRot(q, R.head, this.lkX * 0.42 * lk, this.lkY * 0.45 * lk, 0);
      if (I.model.face) this.alive(dt, q);
      else {
        const sac = (this.sac = this.sac || { t: 0, x: 0, y: 0 });
        if ((sac.t -= dt) < 0) {
          sac.t = 0.5 + Math.random() * 2.2;
          sac.x = (Math.random() - 0.5) * 9;
          sac.y = (Math.random() - 0.5) * 4;
        }
        const ex = clamp(ty - this.lkX * 0.7 + sac.x, -22, 22),
          eyy = clamp(tp - this.lkY * 0.7 + sac.y, -10, 12);
        addRot(q, R.eyeL, ex, eyy, 0);
        addRot(q, R.eyeR, ex, eyy, 0);
        this.blinkT -= dt;
        if (this.blinkT < -0.16) this.blinkT = 1.5 + Math.random() * 4;
        if (this.blinkT < 0) {
          const b = sin(clamp(-this.blinkT / 0.16, 0, 1) * Math.PI) * (I.model.meta.lidShut || 40); // まぶたが閉じきる角度は頭ごとに違う
          addRot(q, R.lidL, 0, b, 0);
          addRot(q, R.lidR, 0, b, 0);
        }
        if (this.talking) {
          const jaw = (0.5 + 0.5 * sin(this.time * 19)) * (0.55 + 0.45 * sin(this.time * 6.3)) * 7;
          addRot(q, R.jaw, 0, Math.max(0, jaw), 0);
        }
      }
      I.q.set(q);
      I.t.set(this.t0);
      I.pose();
      if (this.ground) this.plant(dt, act);
      if (this.sp && !this.still) {
        readWind(this.sp.wind, this.windVec);
        this.sp.step(I, dt, this.time);
      }
    }
    // ---- 生きた顔(models.js の face を持つ人だけ)----
    // look 頭を向ける先 / gaze 目を向ける先(無ければ look) / talking, saying 話しているか・いまの文字 / warm 人あたり 0..1 / greeting あいさつの残り秒
    // 表情そのもの(口の端・ほお・眉)は I.mood に書き、頂点シェーダが動かす
    alive(dt, q) {
      const I = this.I,
        R = this.R,
        M = I.model;
      const S =
        this.soul ||
        (this.soul = { x: 0, y: 0, ox: 0, oy: 0, ax: 0, ay: 0, t: 0, away: false, bt: 1 + Math.random() * 3, b: -1, twice: false, joy: 0, met: false, jaw: 0, jt: 0, lip: 0, lt: 0, vt: 0, flash: 0, smile: 0.1 });
      const warm = this.warm === undefined ? 0.45 : this.warm;
      // --- 視線: 頭がどう動いても、目は見ている相手から離れない(前のコマの頭の向きから逆算する) ---
      const T = this.gaze || this.look;
      const h = R.head * 4,
        e = R.eyeL * 3,
        z = R.eyeR * 3;
      let yaw = 0,
        pit = 2,
        seen = false;
      if (T) {
        v1[0] = T[0] - (I.wp[e] + I.wp[z]) / 2;
        v1[1] = T[1] - (I.wp[e + 1] + I.wp[z + 1]) / 2;
        v1[2] = T[2] - (I.wp[e + 2] + I.wp[z + 2]) / 2;
        qr[0] = -I.wq[h];
        qr[1] = -I.wq[h + 1];
        qr[2] = -I.wq[h + 2];
        qr[3] = I.wq[h + 3];
        qrot(v2, 0, qr, 0, v1[0], v1[1], v1[2]);
        const a = Math.atan2(v2[0], v2[2]) / D;
        if (abs(a) < 62) {
          seen = true;
          yaw = clamp(a, -27, 27);
          pit = clamp(-Math.atan2(v2[1], Math.hypot(v2[0], v2[2])) / D, -14, 18);
        }
      }
      S.t -= dt;
      if (S.t < 0) {
        // 相手の目・口もとを細かく見くらべ、ときどき目をそらして考える
        const r = Math.random(),
          far = !S.away && r < (this.gaze ? 0.12 : seen ? 0.38 : 0.55);
        const was = S.ox;
        S.away = far;
        if (far) {
          S.ox = (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * (seen ? 7 : 11));
          S.oy = Math.random() < (this.gaze ? 0.35 : 0.6) ? 2 + Math.random() * (this.gaze ? 3 : 7) : -2 - Math.random() * 4; // 話し相手の前では、うつむいて目を伏せない
          S.t = 0.35 + Math.random() * (this.gaze ? 0.45 : seen ? 0.8 : 1.8);
        } else {
          S.ox = (Math.random() - 0.5) * 2.6;
          S.oy = (Math.random() - (this.gaze ? 0.6 : 0.3)) * 1.8;
          S.t = seen ? 0.35 + Math.random() * Math.random() * 3.4 : 0.7 + Math.random() * 2.6;
        }
        if (abs(S.ox - was) > 7 && S.b < 0 && Math.random() < 0.28) S.bt = 0; // 大きく目を動かす時は、よくまばたきをする
      }
      S.x = damp(S.x, clamp(yaw + S.ox, -28, 28), 38, dt);
      S.y = damp(S.y, clamp(pit + S.oy, -14, 19), 38, dt);
      addRot(q, R.eyeL, S.x, S.y, 0);
      addRot(q, R.eyeR, S.x, S.y, 0);
      // --- まばたき: 素早く閉じ、いちど閉じきってから、ゆっくり開く。間合いは不ぞろいで、たまに2度続く ---
      let shut = 0;
      if (S.b < 0) {
        S.bt -= dt;
        if (S.bt <= 0) S.b = 0;
      }
      if (S.b >= 0) {
        const t = S.b;
        shut = t < 0.07 ? smooth(-0.02, 0.07, t) : t < 0.125 ? 1 : 1 - smooth(0.125, 0.31, t);
        S.b += Math.min(dt, 0.05); // 引っかかったコマでも、閉じきった所を必ず見せる
        if (t >= 0.31) {
          S.b = -1;
          S.twice = !S.twice && Math.random() < 0.16;
          S.bt = S.twice ? 0.07 + Math.random() * 0.1 : Math.min(9, 1.3 - Math.log(1 - Math.random()) * (this.gaze ? 3.0 : 3.4));
        }
      }
      // --- 機嫌: 顔を合わせた時に眉がふっと上がってほほえみ、だんだん落ち着く ---
      if (this.greeting > 0) this.greeting -= dt;
      const met = !!this.gaze || this.greeting > 0;
      if (met && !S.met) {
        S.joy = 1;
        S.flash = 1;
      }
      S.met = met;
      S.joy = damp(S.joy, met ? 0.42 : 0, met ? 0.75 : 0.9, dt);
      S.flash = damp(S.flash, 0, 2.6, dt);
      const say = this.talking ? this.saying || '' : '';
      if (say === '?' || say === '？' || say === '!' || say === '！') S.flash = Math.max(S.flash, 0.7);
      // --- 口: 送っている文字の母音に合わせて、開き方と形を変える ---
      S.vt -= dt;
      if (S.vt <= 0) {
        const v = say ? vowel(say) : 0;
        S.vt = say ? 0.075 + Math.random() * 0.055 : 0;
        S.jt = [0, 7.2, 2.6, 2.2, 4.6, 5.2][v] * (0.75 + Math.random() * 0.45);
        S.lt = [0, 0.1, 0.85, -0.8, 0.5, -0.6][v];
      }
      S.jaw = damp(S.jaw, S.jt, S.jt > S.jaw ? 24 : 17, dt);
      S.lip = damp(S.lip, S.lt, 16, dt);
      if (S.jaw > 0.02 && R.jaw >= 0) addRot(q, R.jaw, 0, S.jaw, 0);
      S.smile = damp(S.smile, warm * (0.3 + 1.3 * S.joy) * (say ? 0.75 : 1), 5, dt);
      I.mood[0] = S.smile;
      I.mood[1] = clamp(0.75 * S.flash + this.brow, -1, 1);
      I.mood[2] = S.lip;
      // まぶたは、目が下を向けば一緒に下がり、笑うと少し細まる
      const full = M.meta.lidShut || 34, // 閉じきる角度(度)
        ease = S.y > 0 ? S.y * (this.gaze ? 0.4 : 0.55) : S.y * 0.3;
      const had = (2 * Math.asin(clamp(q[R.lidL * 4], -1, 1))) / D; // 動きのほうが閉じている分(倒れる・ひるむ)
      I.shut = clamp(Math.max(shut, had / full), 0, 1);
      const lid = Math.max(0, lerp(ease + S.smile * 2.2 - S.flash * 1.5, full, shut) - had);
      addRot(q, R.lidL, 0, lid, 0);
      addRot(q, R.lidR, 0, lid, 0);
    }
    // 地面の高さに足を合わせ、腰を落とす
    plant(dt, act) {
      const I = this.I,
        R = this.R,
        g = this.ground,
        legs = R.legs || (R.legs = R.kind === 'human' ? [R.legL, R.legR] : [R.legL, R.legR, R.foreL, R.foreR]),
        F = this.pf || (this.pf = new Float32Array(legs.length)),
        y0 = I.pos[1];
      let low = 0;
      for (let i = 0; i < legs.length; i++) {
        const c = legs[i].c * 3,
          d = clamp(g(I.wp[c], I.wp[c + 2]) - y0, -0.45, 0.45);
        F[i] = damp(F[i], d, 18, dt);
        low = Math.min(low, F[i]);
      }
      const hh = (this.ph = damp(this.ph || 0, low, 12, dt));
      let any = abs(hh) > 0.003;
      for (let i = 0; i < F.length; i++) if (abs(F[i]) > 0.003) any = true;
      if (!any) return;
      const h = R.hips;
      for (let i = 0; i < legs.length; i++) {
        const L = legs[i];
        for (let k = 0; k < 3; k++) {
          pT[i][k] = I.wp[L.c * 3 + k];
          pK[i][k] = I.wp[L.b * 3 + k];
        }
        for (let k = 0; k < 4; k++) pQ[i][k] = I.wq[L.c * 4 + k];
      }
      I.t[h * 3 + 1] += hh / I.scale;
      I.pose();
      for (let i = 0; i < legs.length; i++) {
        const L = legs[i],
          s = I.scale,
          a = L.a * 3,
          wq = I.wq,
          wp = I.wp,
          T = pT[i],
          K = pK[i],
          sc = pS;
        sc.la = L.la * s;
        sc.lb = L.lb * s;
        const mx = (wp[a] + T[0]) / 2,
          my = (wp[a + 1] + T[1]) / 2,
          mz = (wp[a + 2] + T[2]) / 2;
        ik(sc, wp[a], wp[a + 1], wp[a + 2], T[0], T[1] + F[i], T[2], K[0] - mx, K[1] - my, K[2] - mz);
        putBone(I, L.a, uv, L.qa);
        putBone(I, L.b, vv, L.qb);
        const e = 0.13 * s,
          z0 = I.yaw,
          gx = (g(T[0] + sin(z0) * e, T[2] + cos(z0) * e) - g(T[0] - sin(z0) * e, T[2] - cos(z0) * e)) / (2 * e);
        const near = clamp(1 - (T[1] - y0 - L.C[1] * s) * 6, 0, 1),
          sl = (-Math.atan(gx) / D) * near;
        const sn = sin((sl * D) / 2);
        qr[0] = cos(z0) * sn;
        qr[1] = 0;
        qr[2] = -sin(z0) * sn;
        qr[3] = cos((sl * D) / 2);
        qmul(qs, 0, qr, 0, pQ[i], 0);
        qmulInv(I.q, L.c * 4, wq, L.b * 4, qs, 0);
        wq.set(qs, L.c * 4);
        child(I, L.c);
      }
      void act;
    }
  }
  // 足の接地で使い回す入れ物(4本ぶん)
  const pT = [0, 1, 2, 3].map(() => new Float32Array(3)),
    pK = [0, 1, 2, 3].map(() => new Float32Array(3)),
    pQ = [0, 1, 2, 3].map(() => new Float32Array(4)),
    pS = { la: 1, lb: 1 };
  const putBone = (I, b, d, q0) => {
    fromRest(qa, d, hv, q0);
    qmulInv(I.q, b * 4, I.wq, I.model.parent[b] * 4, qa, 0);
    I.wq.set(qa, b * 4);
    child(I, b);
  };
  // mask があれば上半身だけ。low はその時の下半身の重み
  function mixP(q0, t0, q1, t1, w, mask, nb, low = 0) {
    for (let i = 0; i < nb; i++) {
      const k = mask ? w * (mask[i] + (1 - mask[i]) * low) : w;
      if (k <= 0) continue;
      const j = i * 4,
        m = i * 3;
      qnlerp(q0, j, q0, j, q1, j, k);
      t0[m] += (t1[m] - t0[m]) * k;
      t0[m + 1] += (t1[m + 1] - t0[m + 1]) * k;
      t0[m + 2] += (t1[m + 2] - t0[m + 2]) * k;
    }
  }

  const clipSets = {};
  // 武器を握らせる: 武器の +Y(切っ先)を手の親指側へ、+Z(刃)を指先側へ合わせる
  const hold = (I, child, S = 'R') => {
    const R = rigOf(I.model),
      y = R['hx' + S],
      z = R['hy' + S],
      x = crs([0, 0, 0], y, z),
      q = new Float32Array(4);
    qbasis(q, 0, x[0], x[1], x[2], y[0], y[1], y[2], z[0], z[1], z[2]);
    if (child.owner) child.owner.detach(child);
    return I.attach(child, 'hand' + S, { rot: q });
  };
  // 骨を動かさず、ばねだけで揺れる小物(鞘など)
  // 専用の動きを持たない物用: ばねだけ動かす。fn(I, 経過秒, dt) を渡すと、その中で I.q / I.t(骨のローカル姿勢)を直接書ける
  const dangle = (I, fn) => {
    const sp = I.model.meta.springs ? new Springs(I, I.model.meta.springs) : null;
    let t = 0;
    I.anim = {
      sp,
      update(dt) {
        t += dt;
        if (fn) fn(I, t, dt);
        I.pose();
        if (sp) {
          readWind(sp.wind);
          sp.step(I, dt, t);
        }
      },
      hit() {},
      play: () => null,
      stop() {},
      playing: () => false,
      list: () => [],
    };
    return I;
  };
  const euler = (yaw, pit, rol) => {
    const q = new Float32Array(4);
    qeuler(q, 0, yaw, pit, rol);
    return q;
  };
  gfx.anim = {
    clip,
    clips,
    CH,
    DEF,
    clipSets,
    Anim,
    solve,
    rigOf,
    evalClip,
    evalT,
    track,
    // 骨格に合う動きの係を付けて返す。人・四つ足の骨が無い物(剣・箱など)には、ばねがあれば揺れだけ、無ければ何も付けない
    attach: (I, o) => {
      const id = I.model.id,
        set = clipSets[I.model.meta.rig || 'human'];
      if (set && id.hips !== undefined && id.thighL !== undefined && id.spine !== undefined) new Anim(I, o);
      else if (I.model.meta.springs) dangle(I);
      else I.anim = null;
      return I.anim;
    },
    readWind,
    hold,
    dangle,
    euler,
    util: { clamp, lerp, smooth, damp, qmul, qrot, qeuler, qbasis, qnlerp, D },
  };
})();
