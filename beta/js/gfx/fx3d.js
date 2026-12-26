'use strict';
// ASTRAVEIL フル3D: 演出の土台。粒・地面の印・光の帯・小さな立体・瞬く明かりを、それぞれ1回の描画にまとめて出す。
//
// ここは「どう描くか」だけを受け持つ。何が起きたら何を出すかは fx_game.js、天気と空気は fx_air.js。
//   G.gfx.fx.emit(種類, x,y,z, vx,vy,vz, r,g,b, 大きさ, 寿命, 遅れ, 濃さ) … 撃ちっぱなしの粒(動きはGPUが計算する)
//   G.gfx.fx.glow(絵, x,y,z, 大きさ, 回転, r,g,b, 濃さ)            … そのコマだけの光の玉(毎コマ呼ぶ)
//   G.gfx.fx.mark(形, x,y,z, 半径, 進み, 濃さ, 向き, r,g,b, 種, 予備1, 予備2) … そのコマだけの地面の印
//   G.gfx.fx.stamp(形, x,z, 半径, 寿命, r,g,b, 濃さ, 向き)              … 時間で変わる地面の印(波紋・焦げ跡など)
//   G.gfx.fx.ribbon(形, 根もと1, 先1, 根もと2, 先2, 新しさ1, 新しさ2, u1, u2, r,g,b, 濃さ) … 帯の1節
//   G.gfx.fx.solid(形, x,y,z, 四元数, 太さx,y,z, r,g,b, 光)             … 光の当たる立体(岩・とげ)
//   G.gfx.fx.lamp(x,y,z, r,g,b, 半径, 寿命)                             … 周りを照らして消える明かり
// 長さは m、色はリニア。どれも配列を作らず、数は上限で頭打ちになる。
(() => {
  const X = G.gfx;
  const W = X.world;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ======== 粒の種類 ========
  // 絵: 0光 1煙 2煙(もくもく) 3火花の筋 4衝撃の星 5花びら 6葉 7草の切れ端 8水滴 9結晶 10きらめき 11泡 12雪 13炎 14かけら 15斬り筋
  // 姿勢: 0正面を向く 1飛ぶ向きへ伸びる 2宙でひらひら回る 3地面に寝る
  // 濃淡: 0=ふわっと出て消える 1=しばらく保って落ちる 2=いきなり出て止まり、すぐ消える
  const K = {};
  const kind = (name, o) => {
    K[name] = {
      cell: 0,
      pose: 0,
      fade: 1,
      s0: 1,
      s1: 1,
      drag: 1,
      grav: 0,
      add: 0,
      spin: 0,
      wind: 0,
      turb: 0,
      ground: 0,
      lit: 0,
      alpha: 1,
      ...o,
    };
  };
  kind('spark', { cell: 3, pose: 1, s0: 1.25, s1: 0.6, drag: 2.6, grav: 9, add: 1, spin: 0.042, ground: 1 });
  kind('streak', { cell: 3, pose: 1, s0: 1, s1: 0.4, drag: 5, add: 1, spin: 0.05 });
  kind('ember', { cell: 0, s0: 1, s1: 0.5, drag: 1.2, grav: -1.1, add: 1, wind: 0.6, turb: 0.5 });
  kind('mote', { cell: 0, fade: 0, s0: 0.8, s1: 0.5, drag: 1.4, grav: -0.7, add: 1, turb: 0.35 });
  kind('glow', { cell: 0, s0: 1, s1: 1.15, drag: 3, add: 1 });
  kind('pop', { cell: 0, fade: 2, s0: 1, s1: 1.4, drag: 3, add: 1 });
  kind('star', { cell: 4, fade: 2, s0: 1, s1: 0.75, drag: 1, add: 1 });
  kind('cut', { cell: 15, pose: 1, fade: 2, s0: 1, s1: 0.8, drag: 0.1, add: 1, spin: 1 });
  kind('sparkle', { cell: 10, fade: 0, s0: 1, s1: 0.6, drag: 1.6, grav: -0.5, add: 1, spin: 0.6, turb: 0.2 });
  kind('smoke', { cell: 1, fade: 0, s0: 0.45, s1: 1.25, drag: 1.6, grav: -0.5, spin: 0.5, wind: 0.8, lit: 1, alpha: 0.7 });
  kind('dust', { cell: 2, fade: 0, s0: 0.35, s1: 1.15, drag: 3.4, grav: -0.12, spin: 0.7, wind: 0.5, lit: 1, alpha: 0.55 });
  kind('haze', { cell: 1, fade: 0, s0: 0.7, s1: 1.3, drag: 2, spin: 0.2, wind: 0.6, lit: 1, alpha: 0.32 });
  kind('shade', { cell: 2, fade: 0, s0: 0.4, s1: 1.2, drag: 2.6, grav: -0.8, spin: 1.2, turb: 0.3, lit: 0.35, alpha: 0.85 });
  kind('fire', { cell: 2, fade: 1, s0: 0.45, s1: 1.2, drag: 3, grav: -1.6, spin: 1.1, lit: 2, alpha: 1 });
  kind('flame', { cell: 13, pose: 1, fade: 0, s0: 1, s1: 0.35, drag: 2, grav: -2.2, add: 1, spin: 0.01, turb: 0.25 });
  kind('drop', { cell: 8, pose: 1, s0: 1, s1: 0.7, drag: 0.5, grav: 9.8, spin: 0.03, lit: 1, alpha: 0.9, ground: 0.3 });
  kind('mist', { cell: 1, fade: 0, s0: 0.5, s1: 1.4, drag: 2.6, grav: 0.3, spin: 0.4, wind: 0.7, lit: 1, alpha: 0.4 });
  kind('chip', { cell: 14, pose: 2, s0: 1, s1: 0.8, drag: 0.7, grav: 9.8, spin: 9, lit: 1, ground: 1 });
  kind('shard', { cell: 9, pose: 2, s0: 1, s1: 0.7, drag: 0.8, grav: 8, spin: 8, lit: 0.55, add: 0.35, ground: 1 });
  kind('leaf', { cell: 6, pose: 2, s0: 1, s1: 1, drag: 2.4, grav: 2.4, spin: 5, wind: 0.9, turb: 0.5, lit: 1, ground: 0.2 });
  kind('petal', { cell: 5, pose: 2, s0: 1, s1: 1, drag: 2.6, grav: 1.5, spin: 4, wind: 1, turb: 0.6, lit: 1, ground: 0.2 });
  kind('blade', { cell: 7, pose: 2, s0: 1, s1: 1, drag: 2.2, grav: 4.5, spin: 7, wind: 0.6, turb: 0.3, lit: 1, ground: 0.2 });
  kind('bubble', { cell: 11, fade: 0, s0: 0.6, s1: 1.15, drag: 2, grav: -2.2, turb: 0.35, lit: 0.6, add: 0.6, alpha: 0.8 });
  kind('snow', { cell: 12, s0: 1, s1: 0.9, drag: 2.5, grav: 1.6, wind: 0.8, turb: 0.3, lit: 1, ground: 0.2 });
  kind('data', { cell: 14, fade: 0, s0: 1, s1: 0.6, drag: 1.6, grav: -1.1, add: 1 });

  // ======== 粒: 輪になったバッファ ========
  // 出した瞬間の値だけを書き、位置・大きさ・濃さは頂点シェーダが時刻から求める(毎コマの書き込みが要らない)
  const MAXP = 2048;
  const FP = 24; // 1粒の数: 位置,時刻 / 速さ,寿命 / 色,濃さ / 大きさ2,抵抗,重力 / 絵+姿勢,種,回転,加算+濃淡 / 風,ゆらぎ,地面,陰影
  const P = new Float32Array(MAXP * FP);
  let head = 0;
  let high = 0;
  let lo = MAXP;
  let hi = 0;
  let lastEnd = 0;
  let clock = 1;
  let scaleN = 1; // 品質による数の割合
  let owed = 0;
  let alive = false; // この係が動いているか

  const emit = (name, x, y, z, vx, vy, vz, r, g, b, size, life, delay = 0, alpha = 1) => {
    if (!alive) return;
    const k = K[name];
    const o = head * FP;
    P[o] = x;
    P[o + 1] = y;
    P[o + 2] = z;
    P[o + 3] = clock + delay;
    P[o + 4] = vx;
    P[o + 5] = vy;
    P[o + 6] = vz;
    P[o + 7] = life;
    P[o + 8] = r;
    P[o + 9] = g;
    P[o + 10] = b;
    P[o + 11] = alpha * k.alpha;
    P[o + 12] = size * k.s0;
    P[o + 13] = size * k.s1;
    P[o + 14] = k.drag;
    P[o + 15] = k.grav;
    P[o + 16] = k.cell + 16 * k.pose;
    P[o + 17] = Math.random();
    P[o + 18] = k.spin;
    P[o + 19] = k.add + 2 * k.fade;
    P[o + 20] = k.wind;
    P[o + 21] = k.turb;
    P[o + 22] = k.ground;
    P[o + 23] = k.lit;
    if (head < lo) lo = head;
    if (head >= hi) hi = head + 1;
    if (clock + delay + life > lastEnd) lastEnd = clock + delay + life;
    head++;
    if (head > high) high = head;
    if (head >= MAXP) head = 0;
  };
  // 品質に合わせた個数。端数はためて次に回す
  const count = n => {
    owed += n * scaleN;
    const k = owed | 0;
    owed -= k;
    return k;
  };

  // ======== そのコマだけの光の玉 ========
  const MAXG = 96;
  const GL = new Float32Array(MAXG * FP);
  let ng = 0;
  const glow = (cell, x, y, z, size, rot, r, g, b, a = 1, add = 1) => {
    if (ng >= MAXG) return;
    const o = ng++ * FP;
    GL[o] = x;
    GL[o + 1] = y;
    GL[o + 2] = z;
    GL[o + 3] = 0;
    GL[o + 4] = GL[o + 5] = GL[o + 6] = 0;
    GL[o + 7] = -1; // 負の寿命 = 今この瞬間の姿
    GL[o + 8] = r;
    GL[o + 9] = g;
    GL[o + 10] = b;
    GL[o + 11] = a;
    GL[o + 12] = GL[o + 13] = size;
    GL[o + 14] = 1;
    GL[o + 15] = 0;
    GL[o + 16] = cell;
    GL[o + 17] = rot;
    GL[o + 18] = 0;
    GL[o + 19] = add;
    GL[o + 20] = GL[o + 21] = GL[o + 22] = GL[o + 23] = 0;
  };

  // ======== 地面の印 ========
  const M = {
    danger: 0, // 敵の攻撃が落ちる円
    dive: 1, // 上から降ってくる影
    root: 2, // 足もとから突き出す根
    surge: 3, // 触手・水の打ちつけ
    beat: 4, // 拍に合わせて落ちる印
    aim: 5, // 味方の落雷の狙い
    wave: 6, // 広がる輪
    poison: 7,
    sigil: 8, // 詠唱の陣
    scorch: 9,
    crack: 10,
    whirl: 11,
    lane: 12, // 突進の道すじ
    circle: 13, // 回復・レベルアップの陣
    ripple: 14,
    shade: 15, // やわらかい影
    lock: 16, // いま攻撃を押すと向かう相手
  };
  const MAXD = 72;
  const FD = 16;
  const DB = new Float32Array(MAXD * FD);
  let nd = 0;
  const mark = (type, x, y, z, rad, prog, alpha, ang, r, g, b, seed = 0, p0 = 0, p1 = 0) => {
    if (nd >= MAXD || alpha <= 0.003) return;
    if (X.camera.star) alpha *= 0.5; // 主の場面では、地面の光を控えて姿を立てる
    if (!X.scene.passes.opaque.visible(x, y, z, rad * 1.2 + 0.5)) return;
    const o = nd++ * FD;
    DB[o] = x;
    DB[o + 1] = y;
    DB[o + 2] = z;
    DB[o + 3] = rad;
    DB[o + 4] = type;
    DB[o + 5] = prog;
    DB[o + 6] = alpha;
    DB[o + 7] = ang;
    DB[o + 8] = r;
    DB[o + 9] = g;
    DB[o + 10] = b;
    DB[o + 11] = seed;
    DB[o + 12] = p0;
    DB[o + 13] = p1;
    DB[o + 14] = 0;
    DB[o + 15] = 0;
  };
  // 時間で変わる印の置き場
  const stamps = [];
  for (let i = 0; i < 40; i++)
    stamps.push({ on: false, type: 0, x: 0, y: 0, z: 0, r: 1, t: 0, life: 1, cr: 1, cg: 1, cb: 1, a: 1, ang: 0, seed: 0, wait: 0 });
  let stampAt = 0;
  const stamp = (type, x, z, r, life, cr, cg, cb, a = 1, ang = 0, wait = 0) => {
    if (!alive) return null;
    const s = stamps[stampAt];
    stampAt = (stampAt + 1) % stamps.length;
    s.on = true;
    s.type = type;
    s.x = x;
    s.z = z;
    s.y = W.standAt(x, z);
    s.r = r;
    s.t = 0;
    s.life = life;
    s.cr = cr;
    s.cg = cg;
    s.cb = cb;
    s.a = a;
    s.ang = ang;
    s.seed = Math.random() * 10;
    s.wait = wait;
    return s;
  };

  // ======== 光の帯 ========
  const R = { blade: 0, trail: 1, bolt: 2, beam: 3, wind: 4 };
  const MAXR = 640;
  const FR = 20;
  const RB = new Float32Array(MAXR * FR);
  let nr = 0;
  // a,b = 帯の両縁(m)。f0,f1 = 新しさ(1=今)、u0,u1 = 帯に沿った位置
  const ribbon = (type, a0, b0, a1, b1, f0, f1, u0, u1, r, g, b, alpha) => {
    if (nr >= MAXR) return;
    const o = nr++ * FR;
    RB[o] = a0[0];
    RB[o + 1] = a0[1];
    RB[o + 2] = a0[2];
    RB[o + 3] = f0;
    RB[o + 4] = b0[0];
    RB[o + 5] = b0[1];
    RB[o + 6] = b0[2];
    RB[o + 7] = f1;
    RB[o + 8] = a1[0];
    RB[o + 9] = a1[1];
    RB[o + 10] = a1[2];
    RB[o + 11] = u0;
    RB[o + 12] = b1[0];
    RB[o + 13] = b1[1];
    RB[o + 14] = b1[2];
    RB[o + 15] = u1;
    RB[o + 16] = r;
    RB[o + 17] = g;
    RB[o + 18] = b;
    RB[o + 19] = type * 8 + clamp(alpha, 0, 7.9);
  };
  // 中心線と太さから、カメラを向いた帯の1節を作る
  const tA = new Float32Array(3);
  const tB = new Float32Array(3);
  const tC = new Float32Array(3);
  const tD = new Float32Array(3);
  const side = (a, b, x, y, z, dx, dy, dz, w) => {
    const c = X.camera.pos;
    const vx = c[0] - x;
    const vy = c[1] - y;
    const vz = c[2] - z;
    let sx = dy * vz - dz * vy;
    let sy = dz * vx - dx * vz;
    let sz = dx * vy - dy * vx;
    const l = w / (Math.hypot(sx, sy, sz) || 1);
    sx *= l;
    sy *= l;
    sz *= l;
    a[0] = x - sx;
    a[1] = y - sy;
    a[2] = z - sz;
    b[0] = x + sx;
    b[1] = y + sy;
    b[2] = z + sz;
  };
  // 点 p0→p1 の節。向きの折れ目で切れないよう、前後の向きを渡せる
  const strand = (type, x0, y0, z0, x1, y1, z1, w0, w1, f0, f1, u0, u1, r, g, b, alpha, ax, ay, az, bx, by, bz) => {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    side(tA, tB, x0, y0, z0, ax === undefined ? dx : ax, ax === undefined ? dy : ay, ax === undefined ? dz : az, w0);
    side(tC, tD, x1, y1, z1, bx === undefined ? dx : bx, bx === undefined ? dy : by, bx === undefined ? dz : bz, w1);
    ribbon(type, tA, tB, tC, tD, f0, f1, u0, u1, r, g, b, alpha);
  };

  // 稲妻: 折れ線を先に決めておき、消えるまで同じ形を細らせる
  const BN = 20;
  const bolts = [];
  for (let i = 0; i < 14; i++)
    bolts.push({ on: false, P: new Float32Array(BN * 3), n: 0, t: 0, life: 0.2, w: 0.1, r: 1, g: 1, b: 1, a: 1, wait: 0 });
  let boltAt = 0;
  const bolt = (x0, y0, z0, x1, y1, z1, w, jag, life, r, g, b, a = 1, wait = 0, n = BN) => {
    if (!alive) return null;
    const q = bolts[boltAt];
    boltAt = (boltAt + 1) % bolts.length;
    q.on = true;
    q.t = 0;
    q.life = life;
    q.w = w;
    q.r = r;
    q.g = g;
    q.b = b;
    q.a = a;
    q.wait = wait;
    q.n = n;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    let ox = 0;
    let oy = 0;
    let oz = 0;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const e = Math.sin(u * Math.PI) ** 0.5;
      const j = jag * (0.35 + 0.65 * Math.random());
      ox = ox * 0.55 + (Math.random() - 0.5) * 2 * j;
      oy = oy * 0.55 + (Math.random() - 0.5) * 1.2 * j;
      oz = oz * 0.55 + (Math.random() - 0.5) * 2 * j;
      q.P[i * 3] = x0 + dx * u + ox * e;
      q.P[i * 3 + 1] = y0 + dy * u + oy * e;
      q.P[i * 3 + 2] = z0 + dz * u + oz * e;
    }
    return q;
  };
  const drawBolt = q => {
    const B = q.P;
    const u = q.t / q.life;
    // 出た瞬間に強く、いったん沈んでもう一度光って消える
    const k = u < 0.25 ? 1 : u < 0.4 ? 0.35 : 0.85 * (1 - (u - 0.4) / 0.6);
    const w = q.w * (1 - 0.6 * u);
    for (let i = 0; i + 1 < q.n; i++) {
      const o = i * 3;
      const a = i > 0 ? o - 3 : o;
      const c = i + 2 < q.n ? o + 6 : o + 3;
      const x0 = B[o];
      const y0 = B[o + 1];
      const z0 = B[o + 2];
      const x1 = B[o + 3];
      const y1 = B[o + 4];
      const z1 = B[o + 5];
      const t0 = i === 0 ? 0.4 : 1;
      const t1 = i + 2 >= q.n ? 0.25 : 1;
      strand(
        R.bolt, x0, y0, z0, x1, y1, z1, w * t0, w * t1, 1, 1, i, i + 1, q.r, q.g, q.b, q.a * k,
        x1 - B[a], y1 - B[a + 1], z1 - B[a + 2], B[c] - x0, B[c + 1] - y0, B[c + 2] - z0
      );
    }
  };

  // ======== 立体(岩・とげ) ========
  const MAXS = 48;
  const FS = 20;
  const SB = [new Float32Array(MAXS * FS), new Float32Array(MAXS * FS)];
  const ns = [0, 0];
  const solid = (shape, x, y, z, q, sx, sy, sz, r, g, b, er = 0, eg = 0, eb = 0, gloss = 0.1, seed = 0) => {
    if (ns[shape] >= MAXS) return;
    const D = SB[shape];
    const o = ns[shape]++ * FS;
    D[o] = x;
    D[o + 1] = y;
    D[o + 2] = z;
    D[o + 3] = seed;
    D[o + 4] = q[0];
    D[o + 5] = q[1];
    D[o + 6] = q[2];
    D[o + 7] = q[3];
    D[o + 8] = sx;
    D[o + 9] = sy;
    D[o + 10] = sz;
    D[o + 11] = gloss;
    D[o + 12] = r;
    D[o + 13] = g;
    D[o + 14] = b;
    D[o + 15] = 0;
    D[o + 16] = er;
    D[o + 17] = eg;
    D[o + 18] = eb;
    D[o + 19] = 0;
  };
  // 飛び散って落ちる岩のかけら(大きめのもの)
  const rocks = [];
  for (let i = 0; i < 28; i++)
    rocks.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, q: new Float32Array(4), ax: 0, ay: 0, az: 0, w: 0, a: 0, s: 0.1, t: 0, life: 1, r: 1, g: 1, b: 1, seed: 0 });
  let rockAt = 0;
  const rock = (x, y, z, vx, vy, vz, s, r, g, b, life = 1.1) => {
    if (!alive) return;
    const k = rocks[rockAt];
    rockAt = (rockAt + 1) % rocks.length;
    k.on = true;
    k.x = x;
    k.y = y;
    k.z = z;
    k.vx = vx;
    k.vy = vy;
    k.vz = vz;
    k.s = s;
    k.t = 0;
    k.life = life;
    k.r = r;
    k.g = g;
    k.b = b;
    k.a = Math.random() * 6;
    k.w = 6 + Math.random() * 10;
    k.ax = Math.random() - 0.5;
    k.ay = Math.random() - 0.5;
    k.az = Math.random() - 0.5;
    const l = 1 / (Math.hypot(k.ax, k.ay, k.az) || 1);
    k.ax *= l;
    k.ay *= l;
    k.az *= l;
    k.seed = Math.random();
  };

  // ======== 瞬く明かり ========
  // X.lamps は近い順に4つしか使われないので、置くのは3つまで。古いものから使い回す
  const lamps = [];
  for (let i = 0; i < 3; i++) {
    const l = { x: 0, y: -50, z: 0, rad: 5, r: 0, g: 0, b: 0, t: 1, life: 1, a: 0, hold: 0, on: null, fx: true };
    l.on = () => l.a;
    lamps.push(l);
  }
  const lamp = (x, y, z, r, g, b, rad, life) => {
    let l = lamps[0];
    for (const k of lamps) if (k.a < l.a) l = k;
    l.x = x;
    l.y = y;
    l.z = z;
    l.r = r;
    l.g = g;
    l.b = b;
    l.rad = rad;
    l.t = 0;
    l.life = life;
    l.hold = 0;
    l.a = 1;
    return l;
  };
  // 動く物に付いて回る明かり。呼んでいる間だけ灯る。key は持ち主
  const follow = (key, x, y, z, r, g, b, rad) => {
    let l = null;
    for (const k of lamps) if (k.key === key && k.hold > 0) l = k;
    if (!l) {
      for (const k of lamps) if (k.a < 0.25 && (!l || k.a < l.a)) l = k;
      if (!l) return;
      l.key = key;
    }
    l.x = x;
    l.y = y;
    l.z = z;
    l.r = r;
    l.g = g;
    l.b = b;
    l.rad = rad;
    l.hold = 0.08;
    l.t = 0;
    l.life = 0.12;
    l.a = 1;
  };

  // ======== シェーダ ========
  const FS_ATLAS = `
#include <util>
in vec2 vUV; uniform int uZ; // いつも0(shade.js の TILE_NOISE を参照)
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ float s=0.,a=.5; for(int i=0;i<5+uZ;i++){ s+=a*vn(p); p=p*2.03+17.; a*=.5; } return s; }
// 丸い塊を重ねた煙。筆で置いた雲のように、下が平たく上がもくもくする
float puff(vec2 p,float sd,float big){
  float h=0.; vec2 q=p+(vec2(fb(p*2.6+sd),fb(p*2.6+sd+9.))-.5)*.34;
  for(int i=0;i<15+uZ;i++){ vec2 r=hash22(vec2(float(i)*3.7+sd,sd*1.3+float(i))); float an=r.x*6.2832, d=sqrt(r.y)*.47; vec2 c=vec2(cos(an),sin(an))*d; float R=(.20+.22*hash12(r+sd))*big*(1.15-d);
    float k=1.-dot(q-c,q-c)/(R*R); if(k>0.) h=max(h,sqrt(k)*R*1.5+(.45-d)*.35); }
  return max(h-.06+.10*(fb(p*7.+sd)-.5)*step(.01,h),0.);
}
float seg(float d,float w){ return smoothstep(w,0.,abs(d)); }
vec4 cell(int i,vec2 p){ // p: -1..1
  float r=length(p), an=atan(p.y,p.x); vec4 o=vec4(.5,.5,1.,0.);
  if(i==0){ float a=pow(sat(1.-r),2.2); o.a=a; o.b=pow(sat(1.-r*1.25),5.); }
  else if(i==1||i==2){ float s=i==1?3.1:11.7,b=i==1?1.1:.92; float e=.02; float h=puff(p,s,b), hx=puff(p+vec2(e,0.),s,b), hy=puff(p+vec2(0.,e),s,b);
    vec2 g=vec2(h-hx,h-hy)/e; vec3 n=normalize(vec3(g,1.1)); o.rg=n.xy*.5+.5; o.b=sat(h*1.5); o.a=smoothstep(.03,.24,h)*smoothstep(1.,.82,r); }
  else if(i==3){ float w=.34*(1.-.55*p.y)*smoothstep(-1.,-.2,p.y)+.02; float x=abs(p.x)/w; float t=smoothstep(-1.,.55,p.y)*smoothstep(1.,.72,p.y+.12*x*x); o.a=pow(sat(1.-x),1.4)*t; o.b=pow(sat(1.-x*1.7),2.)*t; }
  else if(i==4){ // 衝撃: 太さの違う光条と小さな芯
    float a=0.; for(int k=0;k<9+uZ;k++){ vec2 h=hash22(vec2(float(k),7.3)); float d=an-(float(k)+h.x*.75)*.698; d=abs(mod(d+PI,2.*PI)-PI); float L=(k%3==0?1.:.55)*(.72+.28*h.y); float w=(.10+.05*h.y)*(1.-r/L); a=max(a,smoothstep(w,w*.35,d*max(r,.05))*step(r,L)*(1.-smoothstep(L*.55,L,r)*.4)); }
    float c=smoothstep(.34,.12,r); o.a=max(a*smoothstep(1.,.9,r),c); o.b=max(c,a*smoothstep(.75,.1,r)); }
  else if(i==5){ vec2 q=p*vec2(1.25,1.); q.x*=1.+.35*q.y; float d=length(vec2(q.x*1.35,q.y-.02)); float no=smoothstep(.0,.16,abs(q.x)+(.80-q.y)*.9-.02); float a=smoothstep(.86,.80,d)*no; vec2 g=vec2(p.x*.9,-.25+.35*p.y); vec3 n=normalize(vec3(g,1.)); o=vec4(n.xy*.5+.5,.55+.45*smoothstep(-.8,.7,p.y)+.10*sin(q.x*22.),a); }
  else if(i==6){ float y=p.y*.5+.5; float w=.40*sin(pow(y,.75)*PI)*(1.05-.25*y); float x=abs(p.x+.10*sin(p.y*2.)); float a=smoothstep(w+.02,w-.02,x)*step(.03,y); float rib=seg(p.x+.10*sin(p.y*2.),.035); float ve=seg(fract(p.y*3.2-abs(p.x)*2.4)-.5,.12); vec3 n=normalize(vec3(sign(p.x)*.45,.1,1.)); o=vec4(n.xy*.5+.5,.62+.18*p.y-.10*ve+.30*rib,a); }
  else if(i==7){ float y=p.y*.5+.5; float c=.22*(y-.5)*(y-.5)*4.-.10; float w=.105*(1.-y)*(1.-y*.2)+.015; float x=p.x-c; float a=smoothstep(w+.02,w-.01,abs(x))*smoothstep(0.,.03,y)*smoothstep(1.,.96,y); o=vec4(.5+sign(x)*.16,.5,.45+.65*y,a); }
  else if(i==8){ float w=mix(.46,.10,smoothstep(-.35,.95,p.y)); float yy=p.y<-.35?length(vec2(p.x/.46,(p.y+.35)/.5)):abs(p.x)/w; float a=smoothstep(1.,.88,yy)*smoothstep(1.,.9,p.y); vec3 n=normalize(vec3(p.x*1.6,(p.y+.35)*1.1,.8)); float hi=smoothstep(.20,.08,length(p-vec2(-.14,-.18))); o=vec4(n.xy*.5+.5,.42+.35*yy+hi*1.,a*(.65+.35*yy)); }
  else if(i==9){ float x=p.x,y=p.y; float w=.34*(y>.35?(1.-y)/.65:y<-.45?(y+1.)/.55:1.); float a=smoothstep(w+.015,w-.015,abs(x))*step(abs(y),.985); float f=x<-.08?.55:x<.12?.95:.74; f*=y>.35?1.15:y<-.45?.8:1.; vec3 n=normalize(vec3(x<-.08?-.7:x<.12?0.:.7,y>.35?.5:0.,.7)); o=vec4(n.xy*.5+.5,sat(f*.9+seg(abs(x)-w,.03)*.2),a); }
  else if(i==10){ float a=pow(sat(1.-abs(p.x)/(.16*(1.-abs(p.y))+.004)),1.5)*(1.-abs(p.y))+pow(sat(1.-abs(p.y)/(.16*(1.-abs(p.x))+.004)),1.5)*(1.-abs(p.x)); float g=pow(sat(1.-r*1.6),3.); o.a=sat(a+g*.8); o.b=sat(a*.8+g); }
  else if(i==11){ float ring=smoothstep(.70,.86,r)*smoothstep(.96,.88,r); float hi=smoothstep(.22,.05,length(p-vec2(-.36,.40)))+.5*smoothstep(.16,.03,length(p-vec2(.40,-.42))); o=vec4(p*.5+.5,sat(.5+hi),sat(ring*.8+hi+.10*smoothstep(.9,.5,r))); }
  else if(i==12){ float a=smoothstep(.85,.15,r+.22*(fb(p*3.+4.)-.5)); o=vec4(p*.35+.5,.85+.15*a,a); }
  else if(i==13){ float y=p.y*.5+.5; float wob=(fb(vec2(p.x*1.6+3.,p.y*1.7))-.5)*.55*y; float w=.62*pow(sat(y*1.05),.45)*pow(sat(1.-y),.75); float x=abs(p.x+wob)/max(w,.01); float a=pow(sat(1.-x*x),.8)*smoothstep(0.,.06,y); o.a=a; o.b=sat(pow(sat(1.-x),1.2)*(1.25-y)); }
  else if(i==14){ float k=.62+.16*cos(an*3.+.7)+.10*cos(an*5.+2.); float a=smoothstep(k+.02,k-.03,r); float f=dot(normalize(p+1e-4),normalize(vec2(-.5,.8))); vec3 n=normalize(vec3(p*.9,.7)); o=vec4(n.xy*.5+.5,.62+.30*step(.1,f)+.12*step(p.y*.6+p.x,.1),a); }
  else { float y=abs(p.y); float w=.30*pow(sat(1.-y),1.6)+.004; float x=abs(p.x)/w; o.a=pow(sat(1.-x),1.2)*smoothstep(1.,.75,y); o.b=pow(sat(1.-x*1.5),1.6)*smoothstep(1.,.4,y); }
  return o;
}
void main(){
  vec2 u=vUV*4.; ivec2 c=ivec2(floor(u)); vec2 p=fract(u)*2.-1.; int i=c.y*4+c.x;
  vec4 s=vec4(0.); // 2x2で縁をなめらかに
  for(int k=0;k<4+uZ;k++){ vec2 o=(vec2(k&1,k>>1)-.5)/128.; vec4 q=cell(i,(p+o)*1.06); s+=vec4(q.rgb*max(q.a,.004),q.a); }
  float a=s.a*.25; outColor=vec4(s.rgb/max(s.a,.016),a*smoothstep(1.,.965,max(abs(p.x),abs(p.y))));
}`;

  const VS_P = `
#define SHADOW_TAPS 4
#include <frame>
#include <lighting>
#include <ground>
in vec4 iA; in vec4 iB; in vec4 iC; in vec4 iD; in vec4 iE; in vec4 iF; uniform vec4 uFx; // 時刻, 露出の逆数
out vec4 vT; out vec4 vC; out vec4 vK; out vec4 vS; out vec4 vL; out vec4 vF; out vec4 vR;
void main(){
  float now=step(0.,iB.w); float t=(uFx.x-iA.w)*now, u=now>.5?t/iB.w:0.;
  gl_Position=vec4(2.,2.,2.,1.); vT=vC=vK=vS=vL=vF=vR=vec4(0.);
  if(t<0.||u>=1.) return;
  vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; float seed=iE.y;
  float k=max(iD.z,.02), ek=exp(-k*t), e=(1.-ek)/k; vec3 p=iA.xyz+iB.xyz*e; p.y-=iD.w*(t-e)/k; vec3 v=iB.xyz*ek; v.y-=iD.w*e;
  p.xz+=uWind.xy*uWind.z*iF.x*(t-e)*1.6;
  float ph=seed*40.; p+=vec3(sin(t*3.1+ph),.5*sin(t*2.3+ph*1.7),cos(t*2.7+ph*2.3))*iF.y*min(t*1.5,1.)*.32;
  float mode=floor(iE.x/16.), cell=iE.x-mode*16., fade=floor(iE.w*.5+1e-4), add=iE.w-fade*2.;
  float s=mix(iD.x,iD.y,1.-(1.-u)*(1.-u));
  if(iF.z>0.){ float gy=textureLod(uHeightMap,mapUV(p.xz),0.).r+s*.5; float d=gy-p.y; if(d>0.){ p.y=gy+iF.z*.30*abs(sin(d*3.2))*exp(-d*1.1); v*=.35; } }
  float a=iC.a;
  if(now>.5){ if(fade<.5) a*=smoothstep(0.,.14,u)*pow(1.-u,1.25); else if(fade<1.5) a*=1.-u*u*u; else { a*=1.-smoothstep(.45,1.,u); s*=.72+.28*smoothstep(0.,.12,u); } }
  vec3 Rr=vec3(uView[0].x,uView[1].x,uView[2].x), U=vec3(uView[0].y,uView[1].y,uView[2].y), Fw=vec3(uView[0].z,uView[1].z,uView[2].z);
  vec3 A=Rr,B=U; vec2 z=vec2(s);
  if(mode<.5){ float an=now>.5?seed*6.2832+t*iE.z*(seed-.5)*2.:seed; float c=cos(an),n=sin(an); A=Rr*c+U*n; B=U*c-Rr*n; }
  else if(mode<1.5){ float l=length(v)+1e-4; vec3 d=v/l; vec3 w=cross(d,uCamPos-p); A=w/max(length(w),1e-4); B=d; z.y=s+min(l*iE.z,s*14.); if(iE.z>.5) z=vec2(s*.5,s*1.0); }
  else if(mode<2.5){ float a1=seed*6.28+t*iE.z*(.6+seed), a2=seed*17.+t*iE.z*.7; vec3 ax=vec3(cos(a1),sin(a1)*.6,sin(a1*.7)); A=normalize(ax); B=normalize(cross(A,vec3(sin(a2),cos(a2),.3))); }
  else { A=vec3(1.,0.,0.); B=vec3(0.,0.,1.); }
  float dc=distance(p,uCamPos); a*=smoothstep(.25+s*.3,.9+s*1.1,dc);
  p+=(A*q.x*z.x+B*q.y*z.y);
  gl_Position=uViewProj*vec4(p,1.);
  vec2 cc=vec2(mod(cell,4.),floor(cell*.25)); vT=vec4((cc+(q*.5+.5)*.97+.015)*.25,q);
  vC=vec4(iC.rgb,a); vK=vec4(u,add,seed,iF.w);
  vec3 fd,fe=fogExt(p,fd); vF=vec4(fe,.06+s*.45);
  if(iF.w>.01){ vec3 up=vec3(0.,1.,0.); vS.rgb=uKeyCol.rgb*shadowAt(p,up)*cloudShadow(p.xz); vL.rgb=ambient(up)*.55+ambient(vec3(0.))*.45+lampLight(p,up,1.2); vec3 f=fogColor(fd)*(1.-fe); vS.a=f.r; vL.a=f.g; vR.a=f.b; }
  vR.xyz=vec3(dot(A,Rr),dot(A,U),cell>.5&&cell<2.5?1.:0.);
}`;
  const FS_P = `
#include <frame>
#include <util>
#include <output>
uniform sampler2D uAtlas,uNoise; uniform highp sampler2D uSceneDepth; uniform vec4 uFx;
in vec4 vT; in vec4 vC; in vec4 vK; in vec4 vS; in vec4 vL; in vec4 vF; in vec4 vR;
float viewZ(float d){ return uProj[3][2]/(d*2.-1.+uProj[2][2]); }
void main(){
  vec4 t=texture(uAtlas,vT.xy); float u=vK.x, a=t.a; if(a*vC.a<.004) discard;
  a*=clamp((viewZ(textureLod(uSceneDepth,gl_FragCoord.xy*uRes.zw,0.).r)-viewZ(gl_FragCoord.z))/vF.w,0.,1.);
  float n=.5;
  if(vR.z>.5){ n=textureLod(uNoise,vT.zw*.16+vK.z*vec2(7.3,3.1)+vec2(0.,-u*.10),0.).g; float e=u*1.05; a*=smoothstep(e-.30,e+.16,t.b*.42+n*.85); }
  vec3 N2=vec3(t.rg*2.-1.,0.); vec2 nr=vec2(N2.x*vR.x-N2.y*vR.y,N2.x*vR.y+N2.y*vR.x);
  vec3 c; float add=vK.y;
  if(vK.w>1.5){ // 火: 熱い芯から赤、最後は煤へ
    float h=sat(t.b*.75+n*.75-u*1.25); vec3 hot=vC.rgb*(h*h*5.)+vec3(1.,.78,.42)*pow(h,4.)*4.5; vec3 sm=vec3(.055,.048,.045)*(vL.rgb+vS.rgb*.6); float s=smoothstep(.22,.75,u); c=hot*uFx.y+sm*s; add=1.-(.35+.55*s); }
  else {
    vec3 em=vC.rgb*(.55+.75*t.b)+max(vC.r,max(vC.g,vC.b))*vec3(.85)*pow(t.b,3.)*vK.y;
    c=em*uFx.y;
    if(vK.w>.01){ vec3 R=vec3(uView[0].x,uView[1].x,uView[2].x),U=vec3(uView[0].y,uView[1].y,uView[2].y),F=vec3(uView[0].z,uView[1].z,uView[2].z);
      vec3 N=normalize(R*nr.x+U*nr.y+F*sqrt(max(1.-dot(nr,nr),.05))); float d=dot(N,uKeyDir.xyz);
      vec3 l=vL.rgb*(.78+.22*N.y)+vS.rgb*(.18+.82*sat(d*.65+.35)); vec3 lc=vC.rgb*l*(.62+.5*t.b)*mix(1.,.8+.4*n,vR.z); c=mix(c,lc,vK.w); }
  }
  a*=vC.a; vec3 fo=vK.w>.5&&vK.w<1.5?c*vF.rgb+vec3(vS.a,vL.a,vR.a):c*vF.g;
  outColor=encodeColor(fo*a,a*(1.-add));
}`;

  const VS_D = `
#include <frame>
in vec4 iA; in vec4 iB; in vec4 iC; in vec4 iD; out vec4 vA; out vec4 vB; out vec4 vC; out vec4 vD;
void main(){
  // 立方体を1枚の帯(14頂点)で
  int b=1<<gl_VertexID; vec3 q=vec3((0x287a&b)!=0,(0x02af&b)!=0,(0x31e3&b)!=0)*2.-1.;
  float R=iA.w*1.16; float H=1.1+iA.w*.42; vec3 p=iA.xyz+vec3(q.x*R,q.y*H,q.z*R);
  vA=iA; vB=iB; vC=iC; vD=iD; gl_Position=uViewProj*vec4(p,1.);
}`;
  const FS_D = `
#define SHADOW_TAPS 4
#include <frame>
#include <lighting>
#include <ground>
#include <output>
uniform highp sampler2D uSceneDepth; uniform vec4 uFx; uniform vec4 uBody[8];
in vec4 vA; in vec4 vB; in vec4 vC; in vec4 vD;
float band(float x,float a,float b,float s){ return smoothstep(a-s,a+s,x)*(1.-smoothstep(b-s,b+s,x)); }
void main(){
  vec2 uv=gl_FragCoord.xy*uRes.zw; float z=textureLod(uSceneDepth,uv,0.).r; if(z>=1.) discard;
  vec4 w=uInvViewProj*vec4(vec3(uv,z)*2.-1.,1.); vec3 P=w.xyz/w.w; vec2 d=P.xz-vA.xz; float R=vA.w; vec2 p=d/R; float r=length(p); if(r>1.16) discard;
  int ty=int(vB.x+.5); float pr=vB.y, al=vB.z, t=uTime, seed=vC.w; vec3 col=vC.rgb; float ex=uFx.y;
  vec4 hm=textureLod(uHeightMap,mapUV(P.xz),0.); float gy=hm.r; float h=min(abs(P.y-gy),abs(P.y-vA.y)); bool loud=ty<6||ty==8||ty==11||ty==12;
  float hf=ty==12?1.-smoothstep(.30,.75,h):loud?1.-smoothstep(.55,1.15,h):1.-smoothstep(.22,.60,h);
  // 崖の面には塗らない(道すじが壁を這い上がったり、輪がとげになったりしない)
  hf*=(1.-smoothstep(.55,.78,length(hm.gb)))*(1.-smoothstep(.75+R*.28,1.25+R*.36,abs(P.y-vA.y)));
  // 立っている者の体には、足もとも含めて塗らない
  if(h>.025){ float up=smoothstep(.025,.07,h); for(int i=0;i<8;i++){ vec4 b=uBody[i]; float q=distance(P.xz,b.xz), leg=min(.40,b.w*.9); hf*=(1.-up*(1.-smoothstep(b.w,b.w+.08,q))*step(P.y,b.y))*(1.-smoothstep(.12,.24,h)*(1.-smoothstep(b.w+leg,b.w+leg+.15,q))*step(P.y,b.y)); } } // 大股に開いた脚は、少し広い輪で(草の先は残る高さから)
  if(hf<=.002) discard;
  float dist=distance(P,uCamPos); float aa=clamp(dist*2.2*uRes.w/uProj[1][1]/max((uCamPos.y-P.y)/dist,.12)/R,.004,.12);
  float ca=cos(vB.w),sa=sin(vB.w); vec2 l=vec2(p.x*ca+p.y*sa,-p.x*sa+p.y*ca); float an=atan(l.y,l.x);
  vec3 c=vec3(0.); float k=0.; float n=textureLod(uNoise,P.xz*.23+seed,0.).g, n2=textureLod(uNoise,P.xz*.9+seed*2.,0.).g;
  if(ty<5){
    // 危険の印: 太い縁+内へ向いた歯+中心から満ちる面。面が縁に届いた瞬間に当たる
    float rw=max(.16/R,aa*1.6), nT=floor(clamp(R*6.,9.,26.)), f=1.-abs(fract(an/6.2831853*nT+t*.12)-.5)*2.;
    float in1=1.-smoothstep(1.-aa,1.+aa,r), rim=smoothstep(1.-rw-aa,1.-rw+aa,r)*in1;
    float th=.20/R*1.6, tooth=smoothstep(-aa,aa,r-(1.-rw)+f*th-.002)*in1;
    float q=clamp(pr,0.,1.), fill=(1.-smoothstep(q-aa,q+aa,r))*in1, edge=smoothstep(q-.22,q,r)*(1.-smoothstep(q-aa*.5,q+aa,r))*in1;
    float hat=smoothstep(.30,.42,abs(fract((l.x+l.y)*R*.85-t*.35)-.5));
    float hotK=smoothstep(.80,.97,q); float bl=hotK*(.5+.5*sin(t*50.));
    float dark=band(r,1.-rw-th*1.15,1.075,.03+aa)*.62;
    vec3 warn=vec3(1.45,.20,.045), pale=vec3(2.1,1.25,.75); vec3 body=mix(warn,pale,bl*.7+hotK*.2);
    c=body*(rim*1.15+tooth*.85)+body*(edge*.95+fill*(.20+.20*hat+.25*hotK)); k=max(dark,max(rim*.92,max(tooth*.8,fill*(.34+.22*hat+.2*hotK)+edge*.35)));
    if(ty==1){ // 降ってくる影: 近づくほど濃く締まる
      float s=mix(1.05,.62,q); float sh=smoothstep(s,s*.35,length(l*vec2(1.,.62+.25*sin(an*2.)*0.+.2))); float wing=smoothstep(.22,.0,abs(l.x+.25*abs(l.y))-.10*(1.-abs(l.y)))*step(abs(l.y),.92); sh=max(sh*.55,wing*(1.-q*.5)); k=max(k,sh*(.25+.5*q)); c*=1.-sh*.45; }
    else if(ty==2){ // 根: 中心から走るひび
      float cr=0.; for(int i=0;i<5;i++){ float a0=float(i)*1.2566+seed*6.; float da=abs(mod(an-a0+3.14159+(n-.5)*1.1,6.2831853)-3.14159); cr=max(cr,smoothstep(.055,.015,da*r)*step(r,q*1.05)); } k=max(k,cr*.85); c=mix(c,vec3(.35,1.1,.30)*.6,cr*.8); }
    else if(ty==3){ float sw=sin(an*3.+r*9.-t*7.); float wv=smoothstep(.45,.9,sw)*in1*(.25+.6*q); c+=vec3(.25,.75,1.3)*wv*.55; k=max(k,wv*.45); }
    else if(ty==4){ // 拍: 外の輪が拍ごとに縁へ縮んで重なる
      float o=1.+.15*(1.-vD.x); float sg=step(fract(an/6.2831853*4.+.02),.90); float br=band(r,o-.022,o+.022,aa)*sg; c+=vec3(1.1,.6,1.9)*br*1.4; k=max(k,br*.8); float qk=step(fract(an/6.2831853+.25),q); float inn=band(r,.30,.36,aa)*qk; c+=vec3(1.1,.6,1.9)*inn; k=max(k,inn*.7); }
  } else if(ty==5){ // 味方の狙い: 細い二重の輪が縮んで閉じる。歯も塗りもない
    float o=mix(1.,.30,pr); float r1=band(r,.965,1.,aa)*step(fract(an/6.2831853*6.+t*.25),.62), r2=band(r,o-.03,o+.03,aa); c=col*(r1*.8+r2*1.5)+col*exp(-r*r*7.)*pr*.8; k=(r1+r2)*.35; }
  else if(ty==6){ // 広がる輪
    float e=1.-pow(1.-pr,2.2); float o=e*.97+.03; float wd=.16*(1.-pr)+.03; float b=smoothstep(o-wd*2.2,o,r)*(1.-smoothstep(o,o+aa+.02,r)); b*=.55+.75*n2; float ln=band(r,o-.03-aa,o,aa); c=col*(b*.85+ln*.9); k=b*.18; al*=1.-pr*pr; }
  else if(ty==7){ // 毒の沼
    float ed=.86+.16*(n-.5)*2.+.05*sin(an*5.+seed*7.); float in1=1.-smoothstep(ed-.05-aa,ed+aa,r); float bub=0.; for(int i=0;i<4;i++){ float fi=float(i); float ph=fract(t*.55+fi*.27+seed); vec2 q=vec2(sin(fi*2.4+floor(t*.55+fi*.27+seed)*1.9),cos(fi*3.1+floor(t*.55+fi*.27+seed)*2.3))*.55; float br=.13*ph; bub=max(bub,band(length(l-q),br-.03,br+.01,aa)*(1.-ph)); }
    vec3 N=normalize(vec3((n2-.5)*.7,1.,(textureLod(uNoise,P.xz*.9+vec2(t*.05,.4),0.).g-.5)*.7)); vec3 V=normalize(uCamPos-P); float sp=pow(sat(dot(reflect(-uKeyDir.xyz,N),V)),40.);
    float rim=band(r,ed-.10,ed,aa); vec3 li=ambient(N)+uKeyCol.rgb*.5*cloudShadow(P.xz); c=vec3(.10,.17,.035)*li*(.6+.8*n)+vec3(.28,.62,.08)*ex*(.16+.35*rim+.8*bub)+uKeyCol.rgb*sp*.5; k=in1*.86; c*=in1; al*=.95; c+=vec3(.35,.75,.12)*rim*.35*ex*in1; }
  else if(ty==8){ // 詠唱の陣: 縮む輪が内の輪に重なった時が好機
    float tg=.44, ch=vD.x, sw=vD.y; float o=mix(1.,tg,pr); float wb=ch>1.25?.02*sin(an*9.+t*21.)*min(ch-1.25,1.):0.;
    float base=band(r,tg-.030,tg+.030,aa); float mv=band(r+wb,o-.022-.02*sw,o+.022+.02*sw,aa);
    float tk=band(r,tg+.06,tg+.13,aa)*step(.42,fract(an/6.2831853*18.+t*.10)); float gl=band(r,.14,.38,aa)*smoothstep(.16,.05,abs(fract(an/6.2831853*3.-t*.12+r*.35)-.5)*r*1.6);
    vec3 g=mix(col,vec3(1.7,1.15,.32),sw); c=g*(base*(.75+1.1*sw)+mv*1.5+tk*.5+gl*(.45+.6*sw))+g*exp(-pow((r-tg)*5.5,2.))*(.10+.45*sw)+g*exp(-r*r*14.)*.35*min(ch,1.); k=(base+mv)*.45+tk*.2; }
  else if(ty==9){ float e=.72+.30*(n-.5)*2.; float b=1.-smoothstep(e*.35,e,r); k=b*.72*(1.-smoothstep(.35,1.,pr)); float g=smoothstep(.55,.75,n2)*(1.-smoothstep(.0,.35,pr))*b; c=col*g*1.8*ex; al*=1.; }
  else if(ty==10){ // 地割れ
    float cr=0.,br=0.; for(int i=0;i<7;i++){ float a0=float(i)*.8976+seed*5.+.35*sin(float(i)*7.+seed); float L=.55+.45*fract(sin(float(i)*12.9+seed)*43.7); float da=abs(mod(an-a0+3.14159+(n2-.5)*.9*r+(n-.5)*1.2,6.2831853)-3.14159)*r; float wd=.045*(1.-r/L); cr=max(cr,step(r,L)*smoothstep(wd,wd*.3,da)); } float dent=1.-smoothstep(.10,.42,r+.2*(n-.5));
    k=max(cr*.85,dent*.45)*(1.-smoothstep(.55,1.,pr)); c=col*cr*(1.-smoothstep(0.,.45,pr))*1.4*ex; }
  else if(ty==11){ // 渦
    float sp=an*3.+log(max(r,.03))*7.+t*5.; float s=smoothstep(.35,1.,sin(sp)+(n2-.5)*1.4); float in1=1.-smoothstep(.80,1.,r); float hole=1.-smoothstep(.0,.16,r); c=(vec3(.05,.22,.42)*(ambient(vec3(0.,1.,0.))+uKeyCol.rgb*.3)+col*s*(.35+.6*(1.-r)))*in1; k=in1*(.24+.36*s)+hole*.5; c*=1.-hole*.8; }
  else if(ty==12&&vD.y>.5){ // 小さな敵の突進: 足もとから伸びて満ちる、縁のない扇。重なっても地面が読める
    float x=(l.x+1.)*.5, hw=vD.x*mix(.50,1.,smoothstep(0.,.8,x)); float y=abs(l.y)/hw; float tipx=1.-y*y*.16; float in1=step(0.,x)*smoothstep(1.+aa/hw,.72,y)*(1.-smoothstep(tipx-.05,tipx,x));
    float q=pr*1.04, fillK=1.-smoothstep(q-.03,q,x+y*y*.10), lead=smoothstep(q-.24,q,x+y*y*.10)*fillK; float hotK=smoothstep(.72,.95,pr);
    vec3 body=mix(vec3(1.5,.34,.10),vec3(2.0,1.15,.65),hotK*.7); float fd=smoothstep(.02,.22,x)*(1.-.65*smoothstep(.45,1.,x));
    k=(.10+.16*fillK+.24*lead)*in1*fd; c=body*(.05+.15*fillK+.62*lead+.06*hotK*fillK)*in1*fd; }
  else if(ty==12){ // 大物の突進の道すじ: 明るい縁の中を、細い矢羽が進む向きへ流れ、面が先端まで満ちた瞬間に来る。地面は透けて読める
    float hw=vD.x; float x=(l.x+1.)*.5; float yy=abs(l.y)/hw; float cap=1.-(1.-sqrt(max(0.,1.-min(yy*yy,1.))))*hw*.5; float in1=step(0.,x)*(1.-smoothstep(cap-aa*.5,cap+aa*.5,x))*(1.-smoothstep(1.-aa/hw,1.+aa/hw,yy));
    float s=fract(x*R*.62+yy*.40-t*1.5); float chev=smoothstep(0.,.20,s)*(1.-smoothstep(.20,.23+aa*R*.6,s))*(1.-.55*yy); float ew=max(.085/R,aa); float side=max(smoothstep(1.-ew/hw*2.,1.-ew/hw,yy),smoothstep(cap-ew*.5-aa*.5,cap-ew*.5,x));
    float soft=smoothstep(.55,1.,yy)*.5+smoothstep(cap-.22,cap,x)*.5; float q=1.-smoothstep(pr-.02,pr,x), lead=smoothstep(pr-.13,pr,x)*q, hotK=smoothstep(.80,.97,pr);
    vec3 body=mix(vec3(1.45,.24,.05),vec3(2.0,1.15,.65),hotK*.6); float fd=smoothstep(0.,.20,x);
    c=body*(chev*(.10+.16*q)+side*.95+soft*.10+q*(.035+.05*hotK)+lead*.42)*in1*fd; k=(chev*(.08+.08*q)+side*.62+soft*.10+.04+q*.05+lead*.14)*in1*fd; }
  else if(ty==13){ // 回復・祝福の陣
    float o=1.-pow(1.-min(pr*2.4,1.),3.); vec2 q=p/max(o,.05); float rr=r/max(o,.05); float r1=band(rr,.93,.99,aa)+band(rr,.78,.80,aa); float pet=smoothstep(.06,.0,abs(rr-(.46+.20*cos(an*6.+t*.8)))-.012); float tk=band(rr,.82,.90,aa)*step(.55,fract(an/6.2831853*24.-t*.06)); float gl=exp(-rr*rr*3.); float f=1.-smoothstep(.45,1.,pr); c=col*(r1*1.1+pet*.9+tk*.7+gl*.35)*f*step(rr,1.02); k=(r1+pet)*.25*f; q=q; }
  else if(ty==14){ float o=pr; float b=0.; for(int i=0;i<3;i++){ float f=o-float(i)*.17; if(f>0.) b+=band(r,f-.05,f,.03+aa)*(1.-float(i)*.3); } vec3 V=normalize(uCamPos-P); c=(skyBase(reflect(-V,vec3(0.,1.,0.)))*.8+col*ex*.2)*b*(1.-pr); k=b*.35*(1.-pr); }
  else if(ty==16){ // 狙いの輪: 細い輪と、内を向く四つの爪。pr=届く間合いなら1
    float a4=abs(fract(an/6.2831853*4.+t*.10)-.5)*2.; float claw=band(r,.70+.12*(1.-pr),.96,aa)*smoothstep(.24,.12,(1.-a4)*r+max(0.,.86-r)*.5); float rg=band(r,.93,.985,aa)*.75; c=col*(rg+claw*1.1)*(.55+.45*pr); k=(rg*.45+claw*.6); c+=col*exp(-pow((r-.95)*9.,2.))*.10*pr; }
  else { float b=1.-smoothstep(.0,1.,r); k=b*b*.75; }
  if(ty<7||ty==8||(ty>10&&ty<14&&ty!=11)||ty==16) c*=ex; else if(ty==11) c*=1.;
  vec3 fd; float fg=fogExt(P,fd).g; float A=al*hf; outColor=encodeColor(c*A*fg,clamp(k,0.,1.)*A*fg);
}`;

  const VS_R = `
#include <frame>
in vec4 iA; in vec4 iB; in vec4 iC; in vec4 iD; in vec4 iE; out vec4 vK; out vec3 vC; out vec3 vP; out float vT;
void main(){
  vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1); vec3 a=mix(iA.xyz,iC.xyz,q.x),b=mix(iB.xyz,iD.xyz,q.x); vec3 p=mix(a,b,q.y);
  vT=floor(iE.w/8.); vK=vec4(q.y,mix(iA.w,iB.w,q.x),mix(iC.w,iD.w,q.x),iE.w-vT*8.); vC=iE.rgb; vP=p; gl_Position=uViewProj*vec4(p,1.);
}`;
  const FS_R = `
#include <frame>
#include <lighting>
#include <output>
uniform highp sampler2D uSceneDepth; uniform vec4 uFx; in vec4 vK; in vec3 vC; in vec3 vP; in float vT;
float viewZ(float d){ return uProj[3][2]/(d*2.-1.+uProj[2][2]); }
void main(){
  float v=vK.x,f=vK.y,u=vK.z,a=vK.w; vec3 c; float k=0.; vec3 fd; float fog=fogExt(vP,fd).g;
  if(vT<.5){ // 刃の軌跡: 切っ先側が明るく、根もとへ薄れる。時間とともに筋に千切れる
    float n=textureLod(uNoise,vec2(u*.045,v*.55+.2),0.).g, n1=textureLod(uNoise,vec2(u*.11+.3,v*1.3),0.).g; float f2=f*f; float body=smoothstep(.10,.95,v)*(1.-smoothstep(.985,1.,v)); float tear=smoothstep(.52-f*.55,.78-f*.35,n*.7+n1*.45); float line=smoothstep(.86,.955,v)*(1.-smoothstep(.975,1.,v)); float lead=smoothstep(.80,1.,f);
    float b=body*tear*f2; c=vC*(b*.62+line*f2*(.9+.5*f)+body*lead*.35); c+=max(vC.r,max(vC.g,vC.b))*line*lead*.7; k=b*.16+line*f2*.2; }
  else if(vT<1.5){ float x=abs(v*2.-1.); float g=pow(1.-x,1.5)*f*f; float co=pow(sat(1.-x*2.2),2.)*f*f*f; c=vC*g*.8+(vC*.6+.5*max(vC.r,max(vC.g,vC.b)))*co; k=co*.2; }
  else if(vT<2.5){ float x=abs(v*2.-1.); float co=smoothstep(.20,.07,x); float g=pow(1.-x,2.4); c=vC*g*.95+(vC*.35+1.25*max(vC.r,max(vC.g,vC.b)))*co; k=co*.5; }
  else if(vT<3.5){ float x=abs(v*2.-1.); float co=smoothstep(.36,.22,x); float g=pow(1.-x,2.); float s=.75+.25*sin(u*18.-uTime*60.); c=vC*g*s+(vC*.3+1.3*max(vC.r,max(vC.g,vC.b)))*co; c*=f; k=co*.4*f; }
  else { float x=abs(v*2.-1.); float n=textureLod(uNoise,vec2(u*.10-uTime*.4,v*.35),0.).g; float g=(1.-x*x)*smoothstep(.36,.66,n)*f*f; c=vC*g; k=g*.10; }
  float soft=clamp((viewZ(textureLod(uSceneDepth,gl_FragCoord.xy*uRes.zw,0.).r)-viewZ(gl_FragCoord.z))/.10,0.,1.); float nr=smoothstep(.35,1.1,distance(vP,uCamPos)); a*=soft*nr*fog;
  outColor=encodeColor(c*uFx.y*a,k*a);
}`;

  const VS_S = `
#include <frame>
in vec3 aPos; in vec4 aNrm; in vec4 iA; in vec4 iB; in vec4 iC; in vec4 iD; in vec4 iE;
out vec3 vP; out vec3 vN; out vec3 vL; out vec4 vC; out vec4 vE;
vec3 rot(vec4 q,vec3 v){ return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v); }
void main(){
  vec3 p=rot(iB,aPos*iC.xyz)+iA.xyz; vN=rot(iB,normalize(aNrm.xyz/max(iC.xyz,vec3(1e-3)))); vP=p; vL=aPos+iA.w*7.; vC=vec4(iD.rgb,iC.w); vE=vec4(iE.rgb,aNrm.w);
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(p,1.);
#else
  gl_Position=uViewProj*vec4(p,1.);
#endif
}`;
  const FS_S = `
#define SHADOW_TAPS 4
#include <frame>
#include <lighting>
#include <output>
in vec3 vP; in vec3 vN; in vec3 vL; in vec4 vC; in vec4 vE;
void main(){
  vec3 N=normalize(vN),V=normalize(uCamPos-vP); float n=texture(uNoise,vL.xy*.33+vL.z*.21).g, n1=texture(uNoise,vL.zy*1.1+vL.x*.4).g; N=normalize(N+(vec3(n,n1,n*n1*2.)-.5)*.55);
  Surface s=surface(vC.rgb*(.55+.9*n)*(.75+.5*n1),N); s.ao=mix(.45,1.,vE.w); s.gloss=vC.w; s.rim=.35; s.emissive=vE.rgb*(.55+.9*n1);
  outColor=encodeColor(applyFog(shade(s,vP,V),vP),1.);
}`;
  const FS_SD = `void main(){}`;

  // ======== 立体の形 ========
  const flat = tris => {
    // 面ごとの法線にして、彫刻刀で落としたような面を見せる
    const n = tris.length / 9;
    const pos = new Float32Array(tris);
    const nrm = new Float32Array(n * 12);
    for (let i = 0; i < n; i++) {
      const o = i * 9;
      const ax = pos[o + 3] - pos[o];
      const ay = pos[o + 4] - pos[o + 1];
      const az = pos[o + 5] - pos[o + 2];
      const bx = pos[o + 6] - pos[o];
      const by = pos[o + 7] - pos[o + 1];
      const bz = pos[o + 8] - pos[o + 2];
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      const l = 1 / (Math.hypot(nx, ny, nz) || 1);
      nx *= l;
      ny *= l;
      nz *= l;
      for (let k = 0; k < 3; k++) {
        const q = i * 12 + k * 4;
        nrm[q] = nx;
        nrm[q + 1] = ny;
        nrm[q + 2] = nz;
        nrm[q + 3] = clamp(0.55 + pos[o + k * 3 + 1] * 0.5, 0, 1);
      }
    }
    return { pos, nrm };
  };
  const rockShape = () => {
    // 二十面体を1段分け、点ごとに出し入れする
    const g = (1 + Math.sqrt(5)) / 2;
    const v = [
      [-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g],
      [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1],
    ];
    const f = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
    ];
    const at = p => {
      const l = Math.hypot(p[0], p[1], p[2]);
      const x = p[0] / l;
      const y = p[1] / l;
      const z = p[2] / l;
      const k = 0.86 + 0.22 * Math.sin(x * 5.1 + y * 3.3) * Math.cos(z * 4.7 - x * 2.1) + 0.1 * Math.sin(y * 9 + z * 7);
      return [x * k, y * k, z * k];
    };
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const out = [];
    for (const [a, b, c] of f) {
      const A = v[a];
      const B = v[b];
      const C = v[c];
      const ab = mid(A, B);
      const bc = mid(B, C);
      const ca = mid(C, A);
      for (const t of [[A, ab, ca], [ab, B, bc], [ca, bc, C], [ab, bc, ca]]) for (const p of t) out.push(...at(p));
    }
    return flat(out);
  };
  const spikeShape = () => {
    // 根もと y=0、先 y=1。少しねじれて曲がったとげ
    const S = 6;
    const rings = [
      [0, 1, 0], [0.22, 0.78, 0.02], [0.5, 0.52, 0.09], [0.78, 0.24, 0.2], [1, 0, 0.34],
    ];
    const at = (i, k) => {
      const [y, r, c] = rings[i];
      const a = (k / S) * Math.PI * 2 + y * 1.1;
      const w = r * (1 + 0.16 * Math.sin(k * 2.4 + i * 1.7));
      return [Math.cos(a) * w + c * 0.6, y, Math.sin(a) * w];
    };
    const out = [];
    for (let i = 0; i + 1 < rings.length; i++)
      for (let k = 0; k < S; k++) {
        const a = at(i, k);
        const b = at(i, k + 1);
        const c = at(i + 1, k);
        const d = at(i + 1, k + 1);
        out.push(...a, ...c, ...b);
        if (i + 2 < rings.length) out.push(...b, ...c, ...d);
      }
    return flat(out);
  };

  // ======== 描画 ========
  let pAtlas = null;
  let pP = null;
  let pD = null;
  let pR = null;
  let pS = null;
  let pSD = null;
  let atlas = null;
  let atlasFor = -1;
  let mP = null;
  let mG = null;
  let mD = null;
  let mR = null;
  let mS = [null, null];
  const inst = (data, n, per) => {
    const o = {};
    const names = ['iA', 'iB', 'iC', 'iD', 'iE', 'iF'];
    for (let i = 0; i < n; i++) o[names[i]] = { data, size: 4, stride: per * 4, offset: i * 16, dynamic: true };
    return o;
  };

  // --- ゲームの時計: 当たりの一瞬は粒も止まる(手応え) ---
  const subs = []; // fx_game / fx_air の毎コマの仕事
  const tq = new Float32Array(4);
  const step = dt => {
    clock += dt;
    // 印
    for (const s of stamps) {
      if (!s.on) continue;
      if (s.wait > 0) {
        s.wait -= dt;
        continue;
      }
      s.t += dt;
      if (s.t >= s.life) {
        s.on = false;
        continue;
      }
      mark(s.type, s.x, s.y, s.z, s.r, s.t / s.life, s.a, s.ang, s.cr, s.cg, s.cb, s.seed);
    }
    for (const q of bolts) {
      if (!q.on) continue;
      if (q.wait > 0) {
        q.wait -= dt;
        continue;
      }
      drawBolt(q);
      q.t += dt;
      if (q.t >= q.life) q.on = false;
    }
    for (const k of rocks) {
      if (!k.on) continue;
      k.t += dt;
      if (k.t >= k.life) {
        k.on = false;
        continue;
      }
      k.vy -= 11 * dt;
      k.x += k.vx * dt;
      k.y += k.vy * dt;
      k.z += k.vz * dt;
      const g = W.standAt(k.x, k.z) + k.s * 0.35;
      if (k.y < g) {
        k.y = g;
        if (k.vy < 0) k.vy *= -0.32;
        const f = Math.exp(-9 * dt);
        k.vx *= f;
        k.vz *= f;
        k.w *= f;
      }
      k.a += k.w * dt;
      const s = k.s * (1 - clamp((k.t / k.life - 0.72) / 0.28, 0, 1));
      const n = Math.sin(k.a / 2);
      tq[0] = k.ax * n;
      tq[1] = k.ay * n;
      tq[2] = k.az * n;
      tq[3] = Math.cos(k.a / 2);
      solid(0, k.x, k.y, k.z, tq, s, s * 0.8, s * 0.9, k.r, k.g, k.b, 0, 0, 0, 0.08, k.seed);
    }
    for (const l of lamps) {
      if (l.hold > 0) {
        l.hold -= dt;
        l.a = 0.88 + 0.12 * Math.sin(clock * 31 + l.rad);
        continue;
      }
      l.key = null;
      l.t += dt;
      l.a = l.t >= l.life ? 0 : (1 - l.t / l.life) ** 1.6;
    }
  };

  const fx = (X.fx = {
    K,
    M,
    R,
    emit,
    count,
    glow,
    mark,
    stamp,
    ribbon,
    strand,
    bolt,
    solid,
    rock,
    lamp,
    follow,
    subs,
    time: 1, // 演出の時計(秒)
    dt: 0,
    // 3Dの演出が動いているか。false の間は従来の2Dの粒がそのまま出る
    get on() {
      return alive && !layer.off && X.scene.active();
    },
    stats: () => ({ particles: clock < lastEnd ? high : 0, marks: nd, ribbons: nr, glows: ng, solids: ns[0] + ns[1] }),
    clear() {
      P.fill(0);
      for (let i = 0; i < MAXP; i++) P[i * FP + 7] = 0.001;
      head = high = 0;
      lo = 0;
      hi = MAXP;
      clock = 1;
      lastEnd = 0;
      for (const s of stamps) s.on = false;
      for (const b of bolts) b.on = false;
      for (const k of rocks) k.on = false;
      for (const l of lamps) {
        l.a = 0;
        l.t = l.life;
        l.hold = 0;
        l.key = null;
      }
      ng = nd = nr = 0;
      ns[0] = ns[1] = 0;
    },
  });

  // 近くに立っている者(x, 頭の高さ, z, 半径)。地面の印を体に塗らないために渡す
  const BODY = new Float32Array(32);
  let bodyN = 0;
  const addBody = e => {
    if (bodyN >= 8) return;
    addRec(X.actors && X.actors.get(e));
  };
  // 大股に開いた脚は体の輪からはみ出すので、足首ごとに囲む
  const addFeet = r => {
    const M = r && r.on && r.I && r.I.model;
    if (!M || !M.id || !r.I.wp) return;
    for (const n of FEET) {
      const b = M.id[n];
      if (b === undefined || bodyN >= 8) continue;
      const o = bodyN++ * 4;
      BODY[o] = r.I.wp[b * 3];
      BODY[o + 1] = r.y + 0.6;
      BODY[o + 2] = r.I.wp[b * 3 + 2];
      BODY[o + 3] = 0.24 * Math.max(1, r.height / 1.8);
    }
  };
  const FEET = ['footL', 'footR'];
  const addRec = r => {
    if (!r || !r.on || bodyN >= 8) return;
    const o = bodyN * 4;
    BODY[o] = r.x;
    BODY[o + 1] = r.y + r.height * 1.15;
    BODY[o + 2] = r.z;
    BODY[o + 3] = Math.max(0.42, r.radius * 0.95);
    bodyN++;
  };
  const bodies = () => {
    bodyN = 0;
    BODY.fill(-999);
    if (G.player) {
      addBody(G.player);
      addFeet(X.actors && X.actors.get(G.player));
    }
    const S = G.Boss && G.Boss.scene;
    if (S && X.actors) { // 倒れた主は、もう世界の列にいない
      const r = X.actors.get(S.e) || X.actors.corpses.find(c => c.e === S.e);
      addRec(r);
      addFeet(r);
    }
    for (const e of G.world.entities) if (e.kind === 'enemy' || e.kind === 'npc' || e.kind === 'pet' || e.kind === 'ally') addBody(e);
    return BODY;
  };

  const layer = {
    name: 'fx',
    order: 72,
    init() {
      pAtlas = X.program('fx-atlas', X.fsVS, FS_ATLAS);
      pP = X.program('fx-particle', VS_P, FS_P);
      pD = X.program('fx-mark', VS_D, FS_D);
      pR = X.program('fx-ribbon', VS_R, FS_R);
      pS = X.program('fx-solid', VS_S, FS_S);
      pSD = X.program('fx-solid-depth', VS_S, FS_SD, { DEPTH: 1 });
      atlas = null;
      const strip = X.gl.TRIANGLE_STRIP;
      mP = X.mesh({ instances: inst(P, 6, FP), mode: strip, count: 4 });
      mG = X.mesh({ instances: inst(GL, 6, FP), mode: strip, count: 4 });
      mD = X.mesh({ instances: inst(DB, 4, FD), mode: strip, count: 14 });
      mR = X.mesh({ instances: inst(RB, 5, FR), mode: strip, count: 4 });
      mS = [rockShape(), spikeShape()].map((g, i) =>
        X.mesh({ attributes: { aPos: { data: g.pos, size: 3 }, aNrm: { data: g.nrm, size: 4 } }, instances: inst(SB[i], 5, FS) })
      );
      lo = 0;
      hi = MAXP;
      alive = false;
    },
    // 粒の絵を焼く。5本のシェーダがそろうまでは fx.on が偽で、これまでの2Dの光が代わりを務める
    prepare() {
      let ok = true;
      for (const p of [pAtlas, pP, pD, pR, pS, pSD]) ok = p.got && ok;
      if (!ok) return;
      pAtlas.use();
      if (X.skip) return; // 初めての描画の順番待ち
      const gl = X.gl;
      atlas = X.texture(null, { w: 512, h: 512, format: 'rgba8', mips: true });
      atlasFor = X.gen;
      const fb = gl.createFramebuffer();
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, atlas.h, 0);
      gl.viewport(0, 0, 512, 512);
      X.drawFS();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fb);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
      atlas.mip();
      alive = true;
    },
    enter() {
      fx.clear();
    },
    prebuild() {
      for (const l of lamps) if (!X.lamps.includes(l)) X.lamps.push(l);
    },
    update(dt) {
      if (!atlas) this.prepare();
      if (!atlas) return;
      alive = true;
      const q = X.quality.level;
      scaleN = q === 2 ? 1 : q === 1 ? 0.7 : 0.42;
      ng = nd = nr = 0;
      ns[0] = ns[1] = 0;
      if (clock > lastEnd && high) {
        head = high = 0;
      }
      // 当たりの一瞬は、絵ごと止める
      const d = G.fx.freeze ? 0 : dt * (G.game.mode === 'play' ? (G.game.timeScale || 1) * (0.3 + 0.7 * G.Combat.worldRate()) : 1);
      fx.dt = d;
      fx.real = dt;
      step(d);
      fx.time = clock;
      for (const f of subs) f(d, dt);
    },
    shadow() {
      const cold = pSD.cold;
      if (!ns[0] && !ns[1] && !cold) return;
      pSD.use();
      for (let i = 0; i < 2; i++) {
        if (!ns[i] && !cold) continue;
        if (!ns[i]) SB[i].fill(0, 0, FS);
        mS[i].update('iA', SB[i], (ns[i] || 1) * FS);
        mS[i].draw(ns[i] || 1);
      }
    },
    draw() {
      const cold = pS.cold; // 初めの1回は、何も無くても大きさ0の物を描いておく(gl.js の cold)
      if (!ns[0] && !ns[1] && !cold) return;
      pS.use();
      for (let i = 0; i < 2; i++) {
        if (!ns[i] && !cold) continue;
        if (!ns[i]) SB[i].fill(0, 0, FS);
        mS[i].update('iA', SB[i], (ns[i] || 1) * FS);
        mS[i].draw(ns[i] || 1);
      }
    },
    transparent() {
      if (!alive) return;
      const gl = X.gl;
      const ex = 1 / Math.max(0.35, X.env.exposure || 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      if (nd || pD.cold) {
        // 箱の裏面だけを、奥行きの判定なしで塗る(カメラが箱の中に入っても消えない)
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.FRONT);
        pD.use();
        pD.set('uFx', clock, ex, 0, 0);
        pD.set('uBody', bodies());
        if (!nd) DB.fill(0, 0, FD);
        mD.update('iA', DB, (nd || 1) * FD);
        mD.draw(nd || 1);
        gl.cullFace(gl.BACK);
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST);
      }
      if (nr || pR.cold) {
        pR.use();
        pR.set('uFx', clock, ex, 0, 0);
        if (!nr) RB.fill(0, 0, FR);
        mR.update('iA', RB, (nr || 1) * FR);
        mR.draw(nr || 1);
      }
      if (hi > lo) {
        gl.bindBuffer(gl.ARRAY_BUFFER, mP.bufs.iA);
        gl.bufferSubData(gl.ARRAY_BUFFER, lo * FP * 4, P, lo * FP, (hi - lo) * FP);
        lo = MAXP;
        hi = 0;
      }
      const live = high && clock < lastEnd;
      if (live || ng || pP.cold) {
        const none = !live && !ng;
        pP.use();
        pP.tex('uAtlas', atlas);
        pP.set('uFx', clock, ex, 0, 0);
        if (live) mP.draw(high);
        if (ng || none) {
          if (!ng) GL.fill(0, 0, FP);
          mG.update('iA', GL, (ng || 1) * FP);
          mG.draw(ng || 1);
        }
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    },
  };
  X.layer(layer);
  fx.layer = layer;
  fx.atlas = () => atlas;
})();
