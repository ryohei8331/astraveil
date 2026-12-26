'use strict';
// 小さく奇妙な魔物たちの動き。人でも四つ足でもない骨組みを、それぞれの体に合わせて動かす。
// 使い方: G.gfx.small.attach(I, 'blob', {…}) → I.anim.play('windup', { dur: 0.45, hold: true })
// ・技の姿は「値の表」(clips) を時間で読み、歩き・呼吸・ゆれの上に重ねる
// ・体の重さは、実際に動いた速さと向きの変わり方から毎フレーム求めたばねで出す
(function () {
  const G = (window.G = window.G || {});
  const gfx = (G.gfx = G.gfx || {});
  if (!gfx.anim) return;
  const { track, evalT, dangle } = gfx.anim;
  const { clamp, lerp, smooth, qmul, qeuler, D } = gfx.anim.util;
  const { sin, cos, abs, sqrt, exp, PI } = Math;
  const TAU = PI * 2;
  const KINDS = {};

  // ======== 道具 ========
  const wrap = a => {
    while (a > PI) a -= TAU;
    while (a < -PI) a += TAU;
    return a;
  };
  const damp = (a, b, k, dt) => a + (b - a) * (1 - exp(-k * dt));
  // 減衰ばね。k: かたさ、c: 止まりやすさ
  class Spring {
    constructor(k, c) {
      this.k = k;
      this.c = c;
      this.x = 0;
      this.v = 0;
    }
    step(to, dt) {
      const n = dt > 0.02 ? 2 : 1;
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        this.v += ((to - this.x) * this.k - this.v * this.c) * h;
        this.x += this.v * h;
      }
      return this.x;
    }
  }
  // 骨の回転を度で与える(yaw=左右, pit=前へ倒す, rol=横へ倒す)
  const rot = (I, i, yaw, pit, rol) => {
    if (i !== undefined) qeuler(I.q, i * 4, yaw, pit, rol);
  };
  const move = (I, i, x, y, z) => {
    if (i === undefined) return;
    I.t[i * 3] = x;
    I.t[i * 3 + 1] = y;
    I.t[i * 3 + 2] = z;
  };

  // ---- 2本の骨の逆運動学。I.pose() のあとに呼び、最後にもう一度 I.pose() する ----
  const T4 = new Float32Array(12);
  const arc = (o, ax, ay, az, bx, by, bz) => {
    // a から b への最短の回転
    const x = ay * bz - az * by;
    const y = az * bx - ax * bz;
    const z = ax * by - ay * bx;
    const w = 1 + ax * bx + ay * by + az * bz;
    const l = 1 / (sqrt(x * x + y * y + z * z + w * w) || 1);
    o[0] = x * l;
    o[1] = y * l;
    o[2] = z * l;
    o[3] = w * l;
  };
  const toLocal = (I, i, q, qi) => {
    // 世界の向き q を、親から見た向きに直して骨 i に入れる
    const p = I.model.parent[i] * 4;
    const w = I.wq;
    const ax = -w[p];
    const ay = -w[p + 1];
    const az = -w[p + 2];
    const aw = w[p + 3];
    const bx = q[qi];
    const by = q[qi + 1];
    const bz = q[qi + 2];
    const bw = q[qi + 3];
    const o = I.q;
    const j = i * 4;
    o[j] = aw * bx + ax * bw + ay * bz - az * by;
    o[j + 1] = aw * by - ax * bz + ay * bw + az * bx;
    o[j + 2] = aw * bz + ax * by - ay * bx + az * bw;
    o[j + 3] = aw * bw - ax * bx - ay * by - az * bz;
  };
  // a-b-c の骨で c を (tx,ty,tz) へ。ひざは (px,py,pz) の向きへ曲がる
  function ik2(I, a, b, c, tx, ty, tz, px, py, pz) {
    const W = I.wp;
    const Q = I.wq;
    const a3 = a * 3;
    const b3 = b * 3;
    const c3 = c * 3;
    const ax = W[a3];
    const ay = W[a3 + 1];
    const az = W[a3 + 2];
    let ux = W[b3] - ax;
    let uy = W[b3 + 1] - ay;
    let uz = W[b3 + 2] - az;
    let vx = W[c3] - W[b3];
    let vy = W[c3 + 1] - W[b3 + 1];
    let vz = W[c3 + 2] - W[b3 + 2];
    const la = sqrt(ux * ux + uy * uy + uz * uz) || 1e-4;
    const lb = sqrt(vx * vx + vy * vy + vz * vz) || 1e-4;
    let dx = tx - ax;
    let dy = ty - ay;
    let dz = tz - az;
    let d = sqrt(dx * dx + dy * dy + dz * dz) || 1e-4;
    dx /= d;
    dy /= d;
    dz /= d;
    d = clamp(d, abs(la - lb) + 0.01, (la + lb) * 0.998);
    const k = (la * la - lb * lb + d * d) / (2 * d);
    const h = sqrt(Math.max(0, la * la - k * k));
    const g = px * dx + py * dy + pz * dz;
    let nx = px - dx * g;
    let ny = py - dy * g;
    let nz = pz - dz * g;
    const nl = 1 / (sqrt(nx * nx + ny * ny + nz * nz) || 1);
    nx *= nl;
    ny *= nl;
    nz *= nl;
    const kx = dx * k + nx * h;
    const ky = dy * k + ny * h;
    const kz = dz * k + nz * h;
    arc(T4, ux / la, uy / la, uz / la, kx / la, ky / la, kz / la);
    // 上の骨
    qmul(T4, 4, T4, 0, Q, a * 4);
    toLocal(I, a, T4, 4);
    // 下の骨の今の向きも、上の骨といっしょに回っている
    const x = T4[0];
    const y = T4[1];
    const z = T4[2];
    const w = T4[3];
    const rx = 2 * (y * vz - z * vy);
    const ry = 2 * (z * vx - x * vz);
    const rz = 2 * (x * vy - y * vx);
    vx += w * rx + y * rz - z * ry;
    vy += w * ry + z * rx - x * rz;
    vz += w * rz + x * ry - y * rx;
    qmul(T4, 8, T4, 0, Q, b * 4);
    const ex = dx * d - kx;
    const ey = dy * d - ky;
    const ez = dz * d - kz;
    const el = 1 / (sqrt(ex * ex + ey * ey + ez * ez) || 1);
    Q[a * 4] = T4[4];
    Q[a * 4 + 1] = T4[5];
    Q[a * 4 + 2] = T4[6];
    Q[a * 4 + 3] = T4[7];
    arc(T4, vx / lb, vy / lb, vz / lb, ex * el, ey * el, ez * el);
    qmul(T4, 4, T4, 0, T4, 8);
    toLocal(I, b, T4, 4);
    Q[b * 4] = T4[4];
    Q[b * 4 + 1] = T4[5];
    Q[b * 4 + 2] = T4[6];
    Q[b * 4 + 3] = T4[7];
    W[b3] = ax + kx;
    W[b3 + 1] = ay + ky;
    W[b3 + 2] = az + kz;
    W[c3] = ax + dx * d;
    W[c3 + 1] = ay + dy * d;
    W[c3 + 2] = az + dz * d;
  }

  // ---- 足運び。足先は世界の一点に着いたまま動かず、離れすぎたら次の場所へ踏み出す ----
  class Steps {
    // legs: [{home:[x,z] 体から見た足の置き場, group}]
    constructor(legs, o) {
      this.legs = legs.map(l => ({ hx: l.home[0], hz: l.home[1], g: l.group || 0, x: 0, y: 0, z: 0, x0: 0, z0: 0, y0: 0, x1: 0, z1: 0, t: 1, up: 0, land: 0, on: false }));
      this.o = Object.assign({ reach: 0.35, dur: 0.32, lift: 0.18, lead: 0.5 }, o);
      this.turn = 0;
      this.landed = 0;
    }
    step(a, I, dt) {
      const o = this.o;
      const c = cos(I.yaw);
      const s = sin(I.yaw);
      const g = a.ground;
      const k = I.scale;
      const v = a.speed;
      const dur = o.dur / (1 + v * (o.quick || 0.35));
      this.landed = 0;
      let busy = -1;
      for (const l of this.legs) if (l.t < 1) busy = l.g;
      let worst = null;
      let wd = 0;
      for (const l of this.legs) {
        const hx = I.pos[0] + (l.hx * c + l.hz * s) * k;
        const hz = I.pos[2] + (-l.hx * s + l.hz * c) * k;
        if (!l.on || (l.x - hx) ** 2 + (l.z - hz) ** 2 > 9) {
          l.on = true;
          l.x = hx;
          l.z = hz;
          l.t = 1;
          l.y = g ? g(hx, hz) : I.pos[1];
        }
        l.wx = hx;
        l.wz = hz;
        if (l.t >= 1) {
          const e = Math.hypot(l.x - hx, l.z - hz);
          if (e > wd) {
            wd = e;
            worst = l;
          }
        }
      }
      // いちばん離れた足の組が踏み出す。ほかの組が宙にある間は待つ
      if (worst && wd > o.reach * k * (v > 0.2 ? 0.55 : 0.4) && busy < 0) {
        for (const l of this.legs) {
          if (l.g !== worst.g || l.t < 1) continue;
          const lead = dur * (1 + o.lead);
          l.x0 = l.x;
          l.z0 = l.z;
          l.y0 = l.y;
          l.x1 = l.wx + a.vx * lead;
          l.z1 = l.wz + a.vz * lead;
          l.t = 0;
          l.dur = dur;
        }
      }
      for (const l of this.legs) {
        l.up = 0;
        if (l.t < 1) {
          l.t = Math.min(1, l.t + dt / l.dur);
          const q = l.t * l.t * (3 - 2 * l.t);
          // 着く先は体の動きに合わせて直し続ける
          const lead = (1 - l.t) * l.dur + dur * o.lead;
          l.x1 = lerp(l.x1, l.wx + a.vx * lead, 0.25);
          l.z1 = lerp(l.z1, l.wz + a.vz * lead, 0.25);
          l.x = lerp(l.x0, l.x1, q);
          l.z = lerp(l.z0, l.z1, q);
          const y1 = g ? g(l.x1, l.z1) : I.pos[1];
          l.up = sin(PI * Math.pow(l.t, 0.8)) * o.lift * k;
          l.y = lerp(l.y0, y1, q);
          if (l.t >= 1) {
            this.landed++;
            l.land = 1;
          }
        }
        l.land = Math.max(0, l.land - dt * 5);
      }
      return this.landed;
    }
  }

  // ---- 簡略形へ替わる距離 ----
  // actors.js の境目は体の高さで決まり、背の低い魔物では 7m(主人公のすぐ隣)で顔が崩れる。
  // 余裕のある機種では 11m までは元の形で見せる
  const nearLod = I => {
    let v = I.lod || 0;
    Object.defineProperty(I, 'lod', {
      configurable: true,
      enumerable: true,
      get: () => v,
      set: x => {
        v = x;
        if (x !== 1 || !gfx.camera || !gfx.camera.pos) return;
        const c = gfx.camera.pos;
        const q = gfx.quality;
        const far = !q || q.level === 2 ? 11 : q.level === 1 ? 8.5 : 0;
        const dx = c[0] - I.pos[0];
        const dy = c[1] - I.pos[1];
        const dz = c[2] - I.pos[2];
        if (dx * dx + dy * dy + dz * dz < far * far) v = 0;
      },
    });
  };

  // ======== 共通の動き係 ========
  class SmallAnim {
    constructor(I, kind, o) {
      const K = KINDS[kind];
      this.I = I;
      this.kind = kind;
      this.K = K;
      this.o = Object.assign({}, K.def, o);
      this.t = (I.uid || 1) * 1.37;
      this.seed = ((I.uid || 1) * 0.618) % 1;
      this.speed = 0; // 進んだ速さ(m/s)
      this.fwd = 0; // 体の前向きの速さ
      this.side = 0;
      this.turn = 0; // 向きの変わる速さ(rad/s)
      this.vx = this.vz = 0;
      this.ax = this.az = 0; // 体から見た加速(前 az, 左 ax)
      this.look = null;
      this.ground = null;
      this.calm = 0; // 1 で仲間・のんびり
      this.alert = 0;
      this.alertTo = 0;
      this.stun = 0;
      this.first = true;
      this.px = this.pz = this.pyaw = 0;
      this.ch = new Float32Array(K.ch.length);
      this.layers = [];
      for (let i = 0; i < 4; i++) this.layers.push({ c: null, name: '', t: 0, dur: 1, w: 0, out: 0, hold: false, on: false, end: null });
      this.kick = { x: new Spring(210, 9), z: new Spring(210, 9), y: new Spring(260, 10) };
      this.lookYaw = this.lookPit = 0;
      this.blink = 1 + this.seed * 3;
      this.lid = 0;
      const springs = I.model.meta.springs;
      if (springs) {
        dangle(I);
        this.sp = I.anim.sp;
      } else this.sp = null;
      if (gfx.soft) gfx.soft.hook(I);
      nearLod(I);
      I.squash = new Float32Array([1, 1, 1, 0, 0]);
      K.init && K.init(this, I);
      I.anim = this;
    }
    list() {
      return Object.keys(this.K.clips);
    }
    playing(name) {
      return this.layers.some(l => l.on && !l.leaving && (!name || l.name === name));
    }
    play(name, o) {
      const c = this.K.clips[name];
      if (!c) return false;
      o = o || {};
      let pick = null;
      for (const l of this.layers) {
        if (l.on) l.leaving = true;
        else if (!pick) pick = l;
      }
      if (!pick) pick = this.layers.reduce((a, b) => (a.w < b.w ? a : b));
      pick.c = c;
      pick.name = name;
      pick.t = 0;
      pick.dur = o.dur || c.dur;
      pick.hold = o.hold === undefined ? !!c.hold : o.hold;
      pick.fade = o.fade === undefined ? (c.fade === undefined ? 0.07 : c.fade) : o.fade;
      pick.outT = c.out === undefined ? 0.16 : c.out;
      pick.end = o.onEnd || null;
      pick.at = o.at || null;
      pick.w = pick.fade > 0 ? 0 : 1;
      pick.on = true;
      pick.leaving = false;
      return true;
    }
    stop(fade) {
      for (const l of this.layers)
        if (l.on) {
          l.leaving = true;
          if (fade !== undefined) l.outT = Math.max(fade, 0.001);
        }
    }
    // のけぞり。angle は力の向き(ゲームの角度)
    hit(angle, power) {
      const p = power === undefined ? 1 : power;
      const a = PI / 2 - (angle || 0) - this.I.yaw; // 体から見た向き
      this.kick.x.v += sin(a) * 2.6 * p;
      this.kick.z.v += cos(a) * 2.6 * p;
      this.kick.y.v -= 2.2 * p;
      this.hurt = 1;
      this.K.onHit && this.K.onHit(this, this.I, p, a);
    }
    c(name) {
      return this.ch[this.K.id[name]];
    }
    update(dt) {
      const I = this.I;
      dt = Math.min(dt, 0.05);
      this.t += dt;
      // ---- 動きの実測 ----
      if (this.first || abs(I.pos[0] - this.px) + abs(I.pos[2] - this.pz) > 3) {
        this.first = false;
        this.px = I.pos[0];
        this.pz = I.pos[2];
        this.pyaw = I.yaw;
        this.moved = 0;
      }
      if (dt > 0) {
        const dx = I.pos[0] - this.px;
        const dz = I.pos[2] - this.pz;
        const k = 1 - exp(-14 * dt);
        const ox = this.vx;
        const oz = this.vz;
        this.vx += (dx / dt - this.vx) * k;
        this.vz += (dz / dt - this.vz) * k;
        this.moved = Math.hypot(dx, dz) / I.scale;
        const c = cos(I.yaw);
        const s = sin(I.yaw);
        this.fwd = (this.vx * s + this.vz * c) / I.scale;
        this.side = (this.vx * c - this.vz * s) / I.scale;
        this.speed = Math.hypot(this.vx, this.vz) / I.scale;
        const gx = (this.vx - ox) / dt;
        const gz = (this.vz - oz) / dt;
        this.ax = lerp(this.ax, clamp(gx * c - gz * s, -40, 40), 0.5);
        this.az = lerp(this.az, clamp(gx * s + gz * c, -40, 40), 0.5);
        this.turn = damp(this.turn, clamp(wrap(I.yaw - this.pyaw) / dt, -12, 12), 12, dt);
        this.px = I.pos[0];
        this.pz = I.pos[2];
        this.pyaw = I.yaw;
      }
      // 止まっている間(一時停止・当たりの硬直)に、前のコマの移動を数え直さない
      if (!(dt > 0)) this.moved = 0;
      this.alert = damp(this.alert, this.alertTo, 6, dt);
      this.hurt = Math.max(0, (this.hurt || 0) - dt * 3.2);
      this.kick.x.step(0, dt);
      this.kick.y.step(0, dt);
      this.kick.z.step(0, dt);
      // ---- 技の値 ----
      const ch = this.ch;
      ch.fill(0);
      for (const l of this.layers) {
        if (!l.on) continue;
        if (l.at) l.t = l.at() * l.dur;
        else l.t += dt;
        if (l.t >= l.dur && !l.leaving) {
          if (l.end) {
            const f = l.end;
            l.end = null;
            f();
          }
          if (!l.hold && !l.leaving) l.leaving = true;
        }
        l.w = l.leaving ? l.w - dt / l.outT : Math.min(1, l.w + (l.fade > 0 ? dt / l.fade : 1));
        if (l.w <= 0) {
          l.on = false;
          l.w = 0;
          continue;
        }
        const p = Math.min(l.t / l.dur, 1) * l.c.dur;
        const w = l.w * l.w * (3 - 2 * l.w);
        for (const r of l.c.tr) ch[r.i] += w * evalT(r.k, p);
      }
      // ---- 視線(体から見た左右・上下、度) ----
      let ly = 0;
      let lp = 0;
      if (this.look) {
        const h = (this.K.eyeY || 0.4) * I.scale;
        const dx = this.look[0] - I.pos[0];
        const dy = this.look[1] - I.pos[1] - h;
        const dz = this.look[2] - I.pos[2];
        ly = clamp(wrap(Math.atan2(dx, dz) - I.yaw) / D, -80, 80);
        lp = clamp(-Math.atan2(dy, Math.hypot(dx, dz)) / D, -45, 45);
      } else {
        // 相手がいない時は、ときどきよそを見る
        const q = sin(this.t * 0.37 + this.seed * 9) + sin(this.t * 0.23 + this.seed * 4);
        ly = 26 * smooth(0.5, 1.1, abs(q)) * Math.sign(q);
        lp = 5 * sin(this.t * 0.31 + this.seed * 7);
      }
      this.lookYaw = damp(this.lookYaw, ly, 7, dt);
      this.lookPit = damp(this.lookPit, lp, 7, dt);
      // ---- まばたき ----
      this.blink -= dt;
      if (this.blink < 0) this.blink = 1.6 + ((this.t * 7.13) % 1) * 3.4;
      this.lid = this.blink < 0.16 ? sin((this.blink / 0.16) * PI) : 0;
      // ---- 姿 ----
      I.reset();
      const q = I.squash;
      q[0] = q[1] = q[2] = 1;
      q[3] = q[4] = 0;
      this.K.pose(this, I, dt);
      if (!this.posed) I.pose();
      this.posed = false;
      if (this.sp) {
        const w = this.sp.wind;
        const e = gfx.env && gfx.env.wind;
        if (e && e.length >= 2) {
          w[0] = e[0];
          w[1] = 0;
          w[2] = e.length > 2 ? e[2] : e[1];
        }
        this.K.air && this.K.air(this, w);
        this.sp.step(I, dt, this.t);
      }
      this.K.late && this.K.late(this, I, dt);
    }
  }
  // 骨の組を番号にしておく(毎フレーム名前を引かない)
  const ids = (I, names) => names.map(n => I.model.id[n]);
  function kind(name, K) {
    K.id = {};
    K.ch.forEach((n, i) => (K.id[n] = i));
    for (const c in K.clips) {
      const C = K.clips[c];
      C.tr = [];
      for (const n in C.keys) {
        if (K.id[n] === undefined) throw new Error(name + ':' + c + ' 不明な値 ' + n);
        C.tr.push({ i: K.id[n], k: track(C.keys[n]) });
      }
    }
    KINDS[name] = K;
  }
  // 配色の明るさを脈打たせる(slot の色を元の色の k 倍に)
  const pulse = (I, slot, k) => {
    // 暗い所では目が慣れて光が強く見えるので、そのぶん抑える(gfx.soft.dim)
    if (gfx.soft) k *= 0.25 + 0.75 * gfx.soft.dim;
    const p = I.pal;
    const b = I.pal0 || (I.pal0 = new Float32Array(I.pal));
    const j = slot * 4;
    p[j] = b[j] * k;
    p[j + 1] = b[j + 1] * k;
    p[j + 2] = b[j + 2] * k;
  };

  gfx.small = {
    KINDS,
    kind,
    Spring,
    Steps,
    SmallAnim,
    ik2,
    ids,
    rot,
    move,
    pulse,
    damp,
    wrap,
    attach: (I, k, o) => new SmallAnim(I, k, o),
  };

  // ======== blob: スライムの仲間 ========
  // 歩きは「ためて跳ぶ」。着いている間は地面の一点に止まり、宙で進むので、足もとが滑らない
  kind('blob', {
    eyeY: 0.3,
    def: { hop: 0.26, stride: 1.15, heavy: 0, creep: 0.8, ring: 0.030, blink: 1 },
    ch: ['sy', 'sz', 'lean', 'y', 'z', 'quiv', 'lid', 'open', 'wide', 'eye', 'glow', 'face', 'tilt', 'roll'],
    clips: {
      windup: {
        dur: 0.45,
        hold: true,
        keys: {
          sy: [[0, 0], [0.12, 0.10], [0.36, -0.40], [0.45, -0.44]],
          lean: [[0, 0], [0.12, 0.10], [0.36, -0.42], [0.45, -0.46]],
          z: [[0, 0], [0.45, -0.10]],
          quiv: [[0, 0], [0.18, 0.1], [0.45, 1]],
          lid: [[0, 0], [0.14, 1], [0.45, 1]],
          open: [[0, 0], [0.45, -0.3]],
          glow: [[0, 0], [0.45, 1]],
        },
      },
      lunge: {
        dur: 0.28,
        hold: true,
        fade: 0.03,
        keys: {
          sy: [[0, -0.25], [0.06, 0.12], [0.18, -0.02], [0.28, -0.24]],
          sz: [[0, 0], [0.08, 0.42], [0.20, 0.30], [0.28, 0]],
          lean: [[0, 0.1], [0.08, 0.35], [0.28, -0.05]],
          y: [[0, 0], [0.13, 0.36], [0.28, 0.0]],
          lid: [[0, 1], [0.28, 1]],
          open: [[0, 0], [0.07, 1], [0.28, 1]],
          tilt: [[0, -8], [0.12, 4], [0.28, 16]],
          glow: [[0, 1], [0.28, 0.6]],
        },
      },
      recover: {
        dur: 0.55,
        fade: 0.03,
        out: 0.2,
        keys: {
          sy: [[0, -0.48], [0.10, -0.52], [0.24, 0.20], [0.36, -0.12], [0.47, 0.05], [0.55, 0]],
          eye: [[0, -0.9], [0.22, -0.85], [0.32, 0], [0.55, 0]],
          open: [[0, 0.5], [0.2, 0.2], [0.55, 0]],
          wide: [[0, 0.5], [0.25, 0], [0.55, 0]],
        },
      },
      // 仲間の体当たり: 1回でため・跳び・着地まで
      bump: {
        dur: 0.62,
        keys: {
          sy: [[0, 0], [0.10, -0.38], [0.18, 0.20], [0.32, 0.02], [0.38, -0.36], [0.48, 0.12], [0.62, 0]],
          sz: [[0, 0], [0.12, 0], [0.22, 0.34], [0.36, 0], [0.62, 0]],
          y: [[0, 0], [0.12, 0], [0.24, 0.32], [0.37, 0], [0.62, 0]],
          z: [[0, 0], [0.10, -0.08], [0.26, 0.34], [0.40, 0.30], [0.62, 0]],
          open: [[0, 0], [0.16, 1], [0.34, 1], [0.5, 0], [0.62, 0]],
          lid: [[0, 0], [0.08, 0.8], [0.36, 0.8], [0.5, 0], [0.62, 0]],
        },
      },
      happy: {
        dur: 1.1,
        keys: {
          y: [[0, 0], [0.12, 0], [0.30, 0.30], [0.48, 0], [0.60, 0], [0.76, 0.22], [0.92, 0], [1.1, 0]],
          sy: [[0, 0], [0.10, -0.26], [0.20, 0.18], [0.36, 0.05], [0.50, -0.26], [0.62, 0.14], [0.80, 0.04], [0.94, -0.20], [1.1, 0]],
          eye: [[0, 0], [0.1, -0.75], [0.95, -0.75], [1.1, 0]],
          open: [[0, 0], [0.1, 0.8], [0.95, 0.8], [1.1, 0]],
          roll: [[0, 0], [0.3, 9], [0.76, -9], [1.1, 0]],
        },
      },
      death: {
        dur: 1.0,
        hold: true,
        fade: 0.04,
        keys: {
          sy: [[0, 0], [0.12, 0.30], [0.22, 0.34], [0.42, -0.55], [0.52, -0.46], [0.75, -0.80], [1.0, -0.86]],
          eye: [[0, -0.9], [1, -0.95]],
          open: [[0, 0.8], [0.3, 0.6], [0.6, 0], [1, 0]],
          quiv: [[0, 0.4], [0.2, 1], [0.4, 0], [1, 0]],
          glow: [[0, 1.4], [0.22, 2], [0.5, -0.4], [1, -0.95]],
          roll: [[0, 0], [0.3, 6], [1, 0]],
        },
      },
    },
    init(a, I) {
      const M = I.model.id;
      a.b = { body: M.body, top: M.top, base: M.base, core: M.core, face: M.face, mouth: M.mouth };
      a.ring = [0, 1, 2, 3, 4, 5].map(i => M['ring' + i]);
      a.items = ids(I, ['it1', 'it2', 'it3']).filter(i => i !== undefined);
      a.plates = [];
      for (let i = 0; M['pl' + i] !== undefined; i++) a.plates.push(M['pl' + i]);
      a.eyes = [M.eyeL, M.eyeR];
      a.lids = [M.lidL, M.lidR];
      // 縦横べつべつに伸び縮みさせる骨: 目・まぶた・口
      a.nu = [M.eyeL, M.eyeR, M.lidL, M.lidR, M.mouth].map(i => ({ i, x: 1, y: 1, z: 1 }));
      I.nu = a.nu;
      const h = a.o.heavy;
      a.leanX = new Spring(130 - 40 * h, 7.5 + 3 * h);
      a.leanZ = new Spring(130 - 40 * h, 7.5 + 3 * h);
      a.bounce = new Spring(240 - 90 * h, 9 + 5 * h);
      a.inX = new Spring(38, 4);
      a.inY = new Spring(38, 4);
      a.inZ = new Spring(38, 4);
      a.ph = a.seed;
      a.jig = 0;
      a.air = 0;
      a.lidW = 0;
      a.openW = 0;
      a.coreSlot = I.model.slots.core;
    },
    onHit(a, I, p) {
      a.bounce.v -= 5.5 * p;
      a.jig = Math.min(1.6, a.jig + 1.1 * p);
    },
    pose(a, I, dt) {
      const o = a.o;
      const c = a.ch;
      const C = this.id;
      const t = a.t;
      const b = a.b;
      const v = a.speed;
      const busy = a.playing() ? 1 : 0;
      a.busy = damp(a.busy || 0, busy, 12, dt);
      const go = smooth(0.12, 0.5, v) * (1 - a.busy);
      const hop = smooth(o.creep, o.creep + 0.5, v);
      // ---- 跳ねる歩き ----
      const S = lerp(0.5, o.stride, hop);
      a.ph = (a.ph + a.moved / S) % 1;
      if (go < 0.02 && !busy) a.ph = damp(a.ph, a.ph > 0.5 ? 1 : 0, 8, dt) % 1;
      const duty = 0.40;
      const p = a.ph;
      let y = 0;
      let sq = 0;
      let z = 0;
      let lean = 0;
      let nowAir = 0;
      if (p < duty) {
        const q = p / duty;
        sq = -0.34 * sin(PI * Math.pow(q, 0.75)) + 0.10 * smooth(0.75, 1, q);
        lean = lerp(-0.10, 0.22, smooth(0.3, 1, q));
        z = -S * p + (S * duty) / 2;
      } else {
        const q = (p - duty) / (1 - duty);
        nowAir = 1;
        y = 4 * q * (1 - q) * o.hop * hop;
        sq = 0.18 * cos(q * TAU) * (0.4 + 0.6 * hop) + 0.02;
        lean = lerp(0.24, -0.16, q);
        z = S * (q - p) + (S * duty) / 2;
      }
      if (a.air && !nowAir && go > 0.5 && hop > 0.5) {
        // 着地: 皮がふるえ、中身が沈む
        a.jig = Math.min(1.5, a.jig + 0.8);
        a.inY.v -= 0.5;
        a.land = 1;
      }
      a.land = Math.max(0, (a.land || 0) - dt * 4);
      a.air = nowAir;
      // 遅い時は、這うように伸び縮みして進む
      const cr = go * (1 - hop);
      const crz = 0.16 * cos(p * TAU) * cr;
      // ---- 体の重さ ----
      const lx = a.leanX.step(clamp(-a.ax * 0.016, -0.5, 0.5), dt) + a.kick.x.x * 1.5;
      const lz = a.leanZ.step(clamp(-a.az * 0.016, -0.5, 0.5), dt) + a.kick.z.x * 1.5;
      const br = 0.030 * sin(t * (1.9 + a.alert * 1.6)) * (1 - 0.6 * go);
      const bo = a.bounce.step(0, dt);
      let sy = 1 + (sq * hop * go + br + c[C.sy]) * (1 - 0.25 * o.heavy) + bo + a.kick.y.x * 0.8 + crz * -0.35;
      sy = clamp(sy, 0.13, 1.6);
      const sl = clamp(1 + c[C.sz] + crz, 0.6, 1.7);
      const wd = Math.min(1 / sqrt(sy), 1.42); // つぶれても広がりすぎない
      const q = I.squash;
      q[0] = wd / sqrt(sl);
      q[1] = sy;
      q[2] = wd * sqrt(sl) * (sl > 1 ? sqrt(sl) : 1);
      const qv = c[C.quiv] * (1 - 0.4 * o.heavy);
      q[3] = lz + lean * hop * go + c[C.lean] + 0.02 * qv * sin(t * 71);
      q[4] = lx + 0.035 * qv * sin(t * 83) + a.side * -0.03;
      move(I, 0, 0, (y * go + c[C.y]) * 1, z * go * hop + c[C.z]);
      rot(I, 0, 0, c[C.tilt] - (nowAir ? 10 * cos(((p - duty) / (1 - duty)) * PI) : 0) * go * hop, c[C.roll] + clamp(a.turn * 2.5, -12, 12));
      // ---- 皮の波 ----
      a.jig *= exp(-dt * (4.2 - 1.6 * o.heavy));
      const j = a.jig * 0.034 * (1 - 0.5 * o.heavy);
      for (let i = 0; i < 6; i++) {
        const an = (i / 6) * TAU;
        const wv = o.ring * 0.30 * sin(t * 2.1 + i * 2.4) + j * sin(t * 26 + i * 2.1) + 0.030 * cr * sin(p * TAU + an) + 0.02 * qv * sin(t * 60 + i * 2.6);
        move(I, a.ring[i], sin(an) * wv, 0.5 * j * sin(t * 23 + i * 1.7), cos(an) * wv);
      }
      move(I, b.top, a.leanX.v * -0.006, 0.010 * sin(t * 2.3) + j * 0.8 * sin(t * 21), a.leanZ.v * -0.006);
      // ---- 中身: 遅れてついてくる ----
      const ix = a.inX.step(clamp(-a.ax * 0.010, -0.09, 0.09), dt) + a.kick.x.x * 0.4;
      const iy = a.inY.step(clamp(nowAir * go * hop * 0.03 - 0.0, -0.05, 0.05), dt);
      const iz = a.inZ.step(clamp(-a.az * 0.010, -0.09, 0.09), dt) + a.kick.z.x * 0.4;
      move(I, b.core, ix + 0.012 * sin(t * 1.3), iy + 0.014 * sin(t * 1.7), iz + 0.010 * cos(t * 1.1));
      rot(I, b.core, t * 23, 12 * sin(t * 0.8), 0);
      if (b.core !== undefined) I.bs[b.core] = 1 + 0.05 * sin(t * 3.1) + 0.18 * c[C.glow];
      for (let i = 0; i < a.items.length; i++) {
        const h = t * (0.7 + i * 0.23) + i * 2;
        move(I, a.items[i], ix * 1.3 + 0.020 * sin(h), iy * 1.4 + 0.022 * sin(h * 1.3 + 1), iz * 1.3 + 0.018 * cos(h * 0.9));
        rot(I, a.items[i], 40 * sin(h * 0.6) + t * 9, 24 * sin(h * 0.9), 20 * cos(h * 0.7));
      }
      // ---- 甲羅の板(溶岩)は、皮のうねりと怒りで持ち上がる ----
      for (let i = 0; i < a.plates.length; i++) {
        const n = 0.007 * sin(t * 1.4 + i * 1.9) + 0.030 * Math.max(0, c[C.glow]) + 0.02 * a.jig * sin(t * 19 + i) + 0.020 * a.hurt;
        const r = I.model.rest;
        const k = a.plates[i] * 3;
        const l = Math.hypot(r[k], r[k + 1] - 0.15, r[k + 2]) || 1;
        move(I, a.plates[i], (r[k] / l) * n, ((r[k + 1] - 0.15) / l) * n, (r[k + 2] / l) * n);
      }
      // ---- 顔 ----
      a.lidW = damp(a.lidW, Math.max(c[C.lid], a.alert * 0.62) * (1 - a.calm), 14, dt);
      const ly = clamp(a.lookYaw, -50, 50);
      const lp = clamp(a.lookPit, -30, 30);
      move(I, b.face, ly * 0.0011, -lp * 0.0008 + c[C.face], -abs(ly) * 0.0006);
      const shut = Math.max(a.lid, clamp(-c[C.eye], 0, 1), a.hurt > 0.45 ? 0.85 : 0, a.stun * 0.55);
      const n = a.nu;
      const ey = Math.max(0.07, 1 - shut) * (1 + 0.10 * a.alert * (1 - a.calm));
      n[0].y = n[1].y = ey;
      n[0].x = n[1].x = 1 + 0.18 * shut;
      const fl = a.lidW;
      for (let i = 0; i < 2; i++) {
        const s = i ? -1 : 1;
        // まぶたは内側ほど低く: 怒った目
        const g = fl * (1 - shut);
        n[2 + i].x = n[2 + i].y = n[2 + i].z = 1;
        if (o.melt) {
          // 岩の眉: ふだんは浮かせ、怒ると目にかぶさる。目を閉じる時は下まで落ちる
          move(I, a.lids[i], 0, lerp(0.022, -0.010, fl) - 0.045 * shut, 0.006 * fl);
          rot(I, a.lids[i], 0, 0, s * (lerp(-12, 6, fl) - 8 * shut));
          continue;
        }
        I.bs[a.lids[i]] = g < 0.06 ? 0.0001 : 0.86 + 0.14 * g;
        move(I, a.lids[i], 0, lerp(0.05, 0.004, g), lerp(-0.045, 0.004, g));
        rot(I, a.lids[i], 0, 0, s * 17 * g);
      }
      a.openW = damp(a.openW, c[C.open] + 0.35 * a.hurt, 24, dt);
      n[4].y = clamp(1 + a.openW * 1.7, 0.3, 3.2);
      n[4].x = clamp(1 + a.openW * 0.25 + c[C.wide] - (a.alert > 0.3 ? 0.15 : 0), 0.4, 2);
      n[4].z = 1 + 0.3 * a.openW;
      rot(I, b.mouth, 0, a.openW > 0 ? 6 * a.openW : 0, 0);
      if (o.melt && I.softS) {
        // 中の溶岩: 怒り・ため・被弾で明るくなり、死ぬと黒く冷える
        const m = I.softS.parts[0].opt;
        const g = c[C.glow];
        m[0] = clamp(0.95 + 0.10 * sin(t * 2.3) + 0.35 * a.alert * (1 - a.calm) + 1.1 * g + 0.8 * a.hurt, 0.12, 3.2);
        m[2] = clamp(0.35 - 0.5 * g - 0.3 * a.hurt, -0.5, 1.6);
        pulse(I, 3, clamp(1 + 0.6 * g, 0.04, 2.4));
      }
      if (a.coreSlot) pulse(I, a.coreSlot, clamp(1 + 0.15 * sin(t * 3.1) + 0.9 * c[C.glow] + 0.5 * a.hurt, 0.05, 4));
    },
  });

  // ======== wisp: 漂う火の霊(夜の鬼火・天の霊火) ========
  // 炎の舌と尾はばねで遅れ、面だけが先に相手を向く。a.charge(0..1) は次の一発までのため
  kind('wisp', {
    eyeY: 0.8,
    def: { hover: 0.55, spin: 0, base: 1.6 },
    ch: ['y', 'z', 'pit', 'rol', 'jaw', 'flare', 'grow', 'spin', 'drop', 'tumble', 'eye'],
    clips: {
      // 撃った瞬間: のけぞって炎が広がり、戻る
      shoot: {
        dur: 0.55,
        fade: 0.02,
        out: 0.2,
        keys: {
          z: [[0, 0.10], [0.05, -0.24], [0.30, -0.08], [0.55, 0]],
          pit: [[0, 14], [0.05, -30], [0.28, 6], [0.55, 0]],
          jaw: [[0, 10], [0.04, 38], [0.22, 24], [0.55, 0]],
          flare: [[0, 1.2], [0.05, 1.6], [0.25, 0.1], [0.55, 0]],
          grow: [[0, 0.1], [0.06, 0.34], [0.30, -0.12], [0.55, 0]],
          spin: [[0, 1], [0.1, 1], [0.55, 0]],
          eye: [[0, 1], [0.2, 1], [0.55, 0]],
        },
      },
      happy: {
        dur: 1.2,
        keys: {
          y: [[0, 0], [0.3, 0.22], [0.6, 0.02], [0.9, 0.18], [1.2, 0]],
          rol: [[0, 0], [0.3, 18], [0.6, -18], [0.9, 14], [1.2, 0]],
          jaw: [[0, 0], [0.2, 20], [0.9, 20], [1.2, 0]],
          flare: [[0, 0], [0.4, 0.4], [1.2, 0]],
          spin: [[0, 0], [0.4, 1], [1.2, 0]],
        },
      },
      // 火が吹き上がって消え、抜け殻の面だけが落ちる
      death: {
        dur: 1.15,
        hold: true,
        fade: 0.03,
        keys: {
          flare: [[0, 1.4], [0.12, 2.2], [0.34, 0.2], [0.5, -1], [1.15, -1]],
          grow: [[0, 0], [0.12, 0.45], [0.42, -0.70], [0.55, -1], [1.15, -1]],
          y: [[0, 0], [0.16, 0.16], [0.36, 0.14], [1.15, 0]],
          drop: [[0, 0], [0.34, 0], [0.46, 0.18], [0.58, 0.62], [0.66, 1], [0.76, 0.90], [0.86, 1], [1.15, 1]],
          tumble: [[0, 0], [0.34, 0], [0.66, 1], [0.76, 0.82], [0.90, 1.05], [1.15, 1]],
          jaw: [[0, 30], [0.4, 10], [0.66, 30], [1.15, 24]],
          eye: [[0, 1], [0.3, 0], [0.45, -1], [1.15, -1]],
        },
      },
    },
    init(a, I) {
      const M = I.model.id;
      a.b = { body: M.body, head: M.head, jaw: M.jaw, halo: M.halo, halo2: M.halo2 };
      a.fl = ids(I, ['u1', 'u2', 'u3', 'l1', 'l2', 'r1', 'r2', 't1', 't2', 't3', 't4']);
      a.nu = [M.eyeL, M.eyeR].map(i => ({ i, x: 1, y: 1, z: 1 }));
      I.nu = a.nu;
      a.sx = new Spring(60, 9);
      a.sz = new Spring(60, 9);
      a.charge = 0;
      a.chargeTo = 0;
      a.hx = a.hp = 0;
      a.bright = 1;
      a.haloA = 0;
      a.haloB = 0;
    },
    onHit(a, I, p) {
      a.flick = Math.min(1.5, (a.flick || 0) + p);
    },
    // 炎は体の動きと反対へなびく(ばねに渡す風)。宙に浮く速さそのものが向かい風になる
    air(a, w) {
      w[0] = w[0] * 0.8 - a.vx * 1.3;
      w[2] = w[2] * 0.8 - a.vz * 1.3;
      w[1] = 1.2;
    },
    pose(a, I, dt) {
      const o = a.o;
      const c = a.ch;
      const C = this.id;
      const t = a.t;
      const b = a.b;
      a.charge = damp(a.charge, a.chargeTo, a.chargeTo > a.charge ? 9 : 14, dt);
      a.flick = Math.max(0, (a.flick || 0) - dt * 2.4);
      const q = a.charge;
      const D0 = c[C.drop];
      const al = 1 - D0;
      // ---- 漂い: ゆっくりした8の字と、進む向きへの傾き ----
      const bob = (0.075 * sin(t * 1.75) + 0.03 * sin(t * 3.1 + 1)) * al * (1 - 0.6 * q);
      const sway = 0.05 * sin(t * 1.1 + 2) * al * (1 - q);
      const lx = a.sx.step(clamp(a.side * 5 + a.ax * 0.5, -26, 26), dt);
      const lz = a.sz.step(clamp(a.fwd * 7 + a.az * 0.6, -26, 30), dt);
      const shake = (q > 0.6 ? (q - 0.6) * 0.05 : 0) + a.flick * 0.03;
      move(I, 0, sway + shake * sin(t * 67), bob + c[C.y] - (o.hover + 0.44) * D0 + a.kick.y.x * 0.5, c[C.z] - 0.10 * q + a.kick.z.x * 0.8);
      I.t[0] += a.kick.x.x * 0.8;
      rot(I, b.body, clamp(a.turn * -3, -14, 14), lz * al, -lx * al + c[C.rol]);
      // ---- 面: 体より先に相手を見る ----
      const yaw = clamp(a.lookYaw, -46, 46);
      const pit = clamp(a.lookPit, -24, 28);
      rot(I, b.head, yaw * 0.85 + 5 * sin(t * 0.9) * (1 - a.alert), pit * 0.8 - lz * 0.7 * al + c[C.pit] + 7 * q + 3 * sin(t * 1.9) * (1 - a.alert) + 74 * c[C.tumble], lx * 0.6 + 6 * sin(t * 0.7) * (1 - a.alert) + 34 * c[C.tumble] + a.kick.x.x * 60);
      if (b.jaw !== undefined) rot(I, b.jaw, 0, c[C.jaw] + 9 * q + 3 + 2 * sin(t * 2.7) + 14 * a.hurt, 0);
      // ---- 輪と星くず ----
      if (b.halo !== undefined) {
        a.haloA += dt * (14 + 150 * q * q + 260 * c[C.spin]) * al;
        a.haloB -= dt * (9 + 90 * q * q + 200 * c[C.spin]) * al;
        rot(I, b.halo, 6 * sin(t * 0.8), 5 * sin(t * 0.6 + 1) + 50 * c[C.tumble], a.haloA);
        rot(I, b.halo2, 0, 0, a.haloB);
        I.bs[b.halo] = (1 - 0.13 * q + 0.24 * c[C.grow]) * (D0 > 0.9 ? 1 : 1);
        I.bs[b.halo2] = Math.max(0.0001, (1 - 0.30 * q + 0.5 * c[C.grow]) * al);
      }
      // ---- 炎: 脈打ち、ためると縮んで明るくなり、放つとふくらむ ----
      const g = Math.max(0.0001, 1 + c[C.grow] - 0.16 * q + 0.05 * sin(t * 5.3) + 0.035 * sin(t * 8.9 + 1) - 0.3 * a.flick);
      for (let i = 0; i < a.fl.length; i++) {
        // 親の大きさは子へ伝わるので、付け根だけに掛け、先はわずかにゆらす
        const root = i === 0 || i === 3 || i === 5 || i === 7;
        I.bs[a.fl[i]] = root ? g : clamp(1 + 0.06 * sin(t * 6.1 + i * 1.7) + 0.10 * a.alert - 0.05 * q, 0.5, 1.4);
        rot(I, a.fl[i], 10 * sin(t * (2.1 + (i % 3) * 0.4) + i * 1.3), 9 * sin(t * (2.6 - (i % 2) * 0.5) + i * 2.1), 0);
      }
      const S = I.softS;
      if (S) {
        const f = S.parts[0].opt;
        a.bright = damp(a.bright, 1 + 0.25 * a.alert + 2.0 * q + 1.1 * c[C.flare], 20, dt);
        const k = Math.max(0, a.bright + 0.06 * sin(t * 13.7) - 0.45 * a.flick);
        f[0] = o.base * k;
        f[1] = clamp(0.62 + 0.15 * k, 0, 1) * smooth(0, 0.25, k);
        S.parts[0].wave[0] = (0.26 + 0.22 * a.alert + 0.3 * a.flick) * smooth(0.05, 0.6, k); // 消える時はゆらぎも止める
      }
      const e = clamp(1 + 0.5 * a.alert + 1.0 * q + c[C.eye], 0.02, 3) * (1 - 0.9 * a.lid * (1 - a.alert));
      pulse(I, 3, e);
      const n = a.nu;
      n[0].y = n[1].y = clamp(1 - a.lid * 0.9 + (o.lids ? 0.9 * q + 0.5 * c[C.eye] : 0), 0.05, 2.4);
      a.light = Math.max(0, a.bright * al);
    },
  });

  // ---- 世界に落とす小さな物(葉・泥の粒)。体から離れて落ち、地面で止まって消える ----
  // 骨は root の子で、大きさ0で待つ。o: { fall 落ちる速さ, sway 揺れ, rest 地面に残る秒, grav }
  class Loose {
    constructor(I, names, o) {
      this.o = o;
      this.L = names
        .filter(n => I.model.id[n] !== undefined)
        .map((n, k) => ({ i: I.model.id[n], t: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: k * 1.7, k: 1, g: 0 }));
      this.next = 0;
    }
    // 世界の位置 (x,y,z) から、速さ (vx,vy,vz) で1つ放つ
    shed(x, y, z, vx, vy, vz, size) {
      if (!this.L.length) return;
      const l = this.L[this.next++ % this.L.length];
      l.t = 0;
      l.x = x;
      l.y = y;
      l.z = z;
      l.vx = vx;
      l.vy = vy;
      l.vz = vz;
      l.g = 0;
      l.k = size || 1;
    }
    step(a, I, dt) {
      const o = this.o;
      const c = cos(I.yaw);
      const s = sin(I.yaw);
      const R = I.model.rest;
      const gr = a.ground;
      const k = 1 / I.scale;
      for (const l of this.L) {
        if (l.t < 0) {
          I.bs[l.i] = 0.0001;
          continue;
        }
        l.t += dt;
        const gy = (gr ? gr(l.x, l.z) : I.pos[1]) + 0.02;
        if (l.y > gy || l.vy > 0) {
          const dr = exp(-(o.drag || 0) * dt);
          l.vx *= dr;
          l.vz *= dr;
          l.vy = Math.max(-o.fall, l.vy - o.grav * dt);
          l.x += (l.vx + o.sway * cos(l.t * 4.1 + l.s)) * dt;
          l.z += (l.vz + o.sway * sin(l.t * 3.3 + l.s * 2)) * dt;
          l.y = Math.max(gy, l.y + l.vy * dt);
          l.s += dt * o.spin;
        } else l.g += dt;
        const e = l.g > o.rest ? 1 - (l.g - o.rest) / 0.4 : 1;
        if (e <= 0) {
          l.t = -1;
          I.bs[l.i] = 0.0001;
          continue;
        }
        I.bs[l.i] = l.k * e * Math.min(1, l.t * 9);
        const x = (l.x - I.pos[0]) * k;
        const z = (l.z - I.pos[2]) * k;
        // 持ち主が遠くへ移った(場所替え・復活)ら、残った粒は消す
        if (x * x + z * z > 30) {
          l.t = -1;
          I.bs[l.i] = 0.0001;
          continue;
        }
        move(I, l.i, x * c - z * s - R[l.i * 3], (l.y - I.pos[1]) * k - R[l.i * 3 + 1], x * s + z * c - R[l.i * 3 + 2]);
        const w = l.g > 0 ? 0 : 1;
        rot(I, l.i, (l.s * 57) % 360, w * 50 * sin(l.t * 5 + l.s), w * 40 * cos(l.t * 4.3 + l.s));
      }
    }
  }
  const YQ = new Float32Array(4); // 足うらを地面に向けておくための向き
  const flatFoot = (I, i, yaw, pit) => {
    // yaw(ラジアン)だけ向いた、かかとの上がり pit(ラジアン)の足
    const cy = cos(yaw / 2);
    const sy = sin(yaw / 2);
    const cp = cos(pit / 2);
    const sp = sin(pit / 2);
    YQ[0] = cy * sp;
    YQ[1] = sy * cp;
    YQ[2] = -sy * sp;
    YQ[3] = cy * cp;
    toLocal(I, i, YQ, 0);
  };
  gfx.small.Loose = Loose;
  gfx.small.flatFoot = flatFoot;

  // ======== trent: 歩く古木 ========
  // 4本の根が1歩ずつ地面をつかむ。幹は遅れて揺れ、着地のたびに梢がざわめく
  const TLEG = ['FL', 'FR', 'BL', 'BR'];
  kind('trent', {
    eyeY: 1.6,
    def: {},
    ch: ['y', 'pit', 'rol', 'tw', 'Lp', 'Lr', 'Le', 'Lh', 'Rp', 'Rr', 'Re', 'Rh', 'jaw', 'eye', 'rust', 'sag'],
    clips: {
      // 地面を打つ: 相手の足もとから槍が出る(出るのは 0.28 秒後)
      slam: {
        dur: 1.15,
        fade: 0.03,
        out: 0.3,
        keys: {
          Lp: [[0, -150], [0.07, -168], [0.20, -46], [0.26, -40], [0.62, -44], [1.15, 0]],
          Lr: [[0, 20], [0.2, -8], [0.6, -8], [1.15, 0]],
          Le: [[0, -50], [0.07, -60], [0.20, -4], [0.6, -6], [1.15, 0]],
          Rp: [[0, 20], [0.2, 42], [0.6, 34], [1.15, 0]],
          Rr: [[0, 14], [0.2, 34], [0.6, 24], [1.15, 0]],
          pit: [[0, -10], [0.07, -14], [0.21, 27], [0.30, 22], [0.62, 21], [1.15, 0]],
          tw: [[0, 16], [0.2, -20], [0.6, -14], [1.15, 0]],
          y: [[0, 0.03], [0.2, -0.17], [0.32, -0.12], [0.6, -0.13], [1.15, 0]],
          jaw: [[0, 16], [0.2, 30], [0.5, 20], [1.15, 0]],
          eye: [[0, 0.8], [0.22, 1.4], [0.6, 0.6], [1.15, 0]],
          rust: [[0, 0], [0.2, 1], [0.6, 0.2], [1.15, 0]],
        },
      },
      // 蔦を投げる: 長い右腕を鞭のように振りぬく
      whip: {
        dur: 0.95,
        fade: 0.03,
        out: 0.25,
        keys: {
          Rp: [[0, -110], [0.06, -128], [0.18, -40], [0.30, -14], [0.95, 0]],
          Rr: [[0, -40], [0.06, -52], [0.20, 26], [0.34, 34], [0.95, 0]],
          Re: [[0, -70], [0.08, -80], [0.20, 0], [0.4, -6], [0.95, 0]],
          Rh: [[0, -40], [0.12, -50], [0.22, 34], [0.4, 10], [0.95, 0]],
          Lp: [[0, 6], [0.2, 26], [0.95, 0]],
          tw: [[0, -26], [0.06, -30], [0.22, 32], [0.4, 26], [0.95, 0]],
          pit: [[0, -6], [0.2, 13], [0.95, 0]],
          jaw: [[0, 8], [0.18, 24], [0.95, 0]],
          eye: [[0, 0.6], [0.2, 1], [0.95, 0]],
          rust: [[0, 0.3], [0.2, 0.8], [0.95, 0]],
        },
      },
      // 吠える: 両腕を広げ、梢を震わせて弾を散らす
      roar: {
        dur: 1.25,
        fade: 0.04,
        out: 0.3,
        keys: {
          Lp: [[0, -60], [0.14, -78], [0.8, -70], [1.25, 0]],
          Lr: [[0, 34], [0.14, 62], [0.8, 56], [1.25, 0]],
          Le: [[0, -30], [0.14, -56], [0.8, -50], [1.25, 0]],
          Rp: [[0, -60], [0.14, -84], [0.8, -76], [1.25, 0]],
          Rr: [[0, 34], [0.14, 58], [0.8, 52], [1.25, 0]],
          Re: [[0, -30], [0.14, -56], [0.8, -50], [1.25, 0]],
          Rh: [[0, 0], [0.14, 30], [0.8, 26], [1.25, 0]],
          pit: [[0, -8], [0.12, -16], [0.24, 13], [0.8, 10], [1.25, 0]],
          jaw: [[0, 20], [0.12, 42], [0.85, 38], [1.25, 0]],
          eye: [[0, 1], [0.12, 2.2], [0.85, 1.6], [1.25, 0]],
          rust: [[0, 0.6], [0.12, 1.5], [0.85, 1.2], [1.25, 0]],
        },
      },
      happy: {
        dur: 1.6,
        keys: {
          tw: [[0, 0], [0.3, 14], [0.7, -14], [1.1, 10], [1.6, 0]],
          rol: [[0, 0], [0.3, 6], [0.7, -6], [1.1, 4], [1.6, 0]],
          Lp: [[0, 0], [0.3, -104], [0.6, -84], [0.9, -108], [1.6, 0]],
          Lr: [[0, 0], [0.3, 24], [1.1, 20], [1.6, 0]],
          Le: [[0, 0], [0.3, -52], [0.6, -30], [0.9, -56], [1.6, 0]],
          Rp: [[0, 0], [0.3, -92], [0.6, -116], [0.9, -90], [1.6, 0]],
          Rr: [[0, 0], [0.3, 22], [1.1, 22], [1.6, 0]],
          Re: [[0, 0], [0.3, -40], [0.6, -66], [0.9, -40], [1.6, 0]],
          y: [[0, 0], [0.2, -0.06], [0.45, 0.05], [0.7, -0.06], [0.95, 0.05], [1.6, 0]],
          rust: [[0, 0], [0.3, 1], [1.1, 0.8], [1.6, 0]],
          jaw: [[0, 0], [0.3, 16], [1.1, 12], [1.6, 0]],
          eye: [[0, 0], [0.4, 0.7], [1.6, 0]],
        },
      },
      // 根がほどけ、幹が傾いて倒れ、目の火が消える
      death: {
        dur: 1.9,
        hold: true,
        fade: 0.05,
        keys: {
          pit: [[0, 0], [0.16, -17], [0.42, -11], [0.95, 46], [1.18, 72], [1.28, 66], [1.42, 71], [1.9, 71]],
          rol: [[0, 0], [0.5, 7], [1.2, 15], [1.9, 15]],
          y: [[0, 0], [0.2, 0.05], [0.7, -0.22], [1.18, -0.56], [1.28, -0.51], [1.42, -0.55], [1.9, -0.56]],
          Lp: [[0, 0], [0.18, -70], [0.5, -40], [1.2, -96], [1.9, -100]],
          Lr: [[0, 0], [0.18, 50], [0.6, 20], [1.2, 30], [1.9, 30]],
          Rp: [[0, 0], [0.18, -80], [0.5, -50], [1.2, -110], [1.9, -112]],
          Rr: [[0, 0], [0.18, 56], [0.6, 30], [1.2, 44], [1.9, 44]],
          Re: [[0, 0], [0.18, -40], [0.8, -10], [1.9, -10]],
          jaw: [[0, 44], [0.6, 40], [1.2, 14], [1.9, 20]],
          eye: [[0, 2], [0.3, 1], [0.7, 0], [1.1, -1], [1.9, -1]],
          rust: [[0, 1.6], [0.4, 0.6], [1.1, 0.6], [1.2, 2], [1.5, 0], [1.9, 0]],
          sag: [[0, 0], [0.5, 0.2], [1.2, 1], [1.9, 1]],
        },
      },
    },
    init(a, I) {
      const M = I.model.id;
      a.b = {};
      for (const n of ['base', 'tr1', 'tr2', 'crown', 'jaw', 'eyeL', 'eyeR', 'aL1', 'aL2', 'aL3', 'fL', 'aR1', 'aR2', 'aR3', 'fR', 'b1a', 'b2a', 'b3a']) a.b[n] = M[n];
      const R = I.model.rest;
      a.leg = TLEG.map(k => [M['l1' + k], M['l2' + k], M['l3' + k]]);
      a.steps = new Steps(
        TLEG.map((k, n) => ({ home: [R[a.leg[n][2] * 3], R[a.leg[n][2] * 3 + 2]], group: n === 0 || n === 3 ? 0 : 1 })),
        { reach: 0.42, dur: 0.46, lift: 0.24, lead: 0.55, quick: 0.12 }
      );
      a.leaves = new Loose(I, ['lf0', 'lf1', 'lf2', 'lf3', 'lf4', 'lf5', 'lf6', 'lf7'], { fall: 1.05, sway: 0.75, grav: 3, drag: 1.6, spin: 1.3, rest: 1.1 });
      a.bob = new Spring(120, 9);
      a.swX = new Spring(34, 4.2);
      a.swZ = new Spring(34, 4.2);
      a.charge = 0;
      a.chargeTo = 0;
      a.drip = 2;
      a.rustle = 0;
    },
    onHit(a, I, p) {
      a.rustle = Math.min(1.6, a.rustle + 0.8 * p);
      this.shed(a, I, 2 + Math.round(2 * p), 1.5);
    },
    // 梢から葉を散らす
    shed(a, I, n, v) {
      const w = I.wp;
      for (let i = 0; i < n; i++) {
        const q = (a.t * 7.31 + i * 0.618) % 1;
        const b = (q < 0.34 ? a.b.b1a : q < 0.7 ? a.b.b2a : a.b.b3a) * 3;
        const an = q * 40 + i * 2.4;
        a.leaves.shed(w[b] + sin(an) * 0.5, w[b + 1] + 0.35 + 0.3 * q, w[b + 2] + cos(an) * 0.5, sin(an) * v * 0.8, 0.6 * v * q, cos(an) * v * 0.8, 0.85 + 0.35 * q);
      }
    },
    pose(a, I, dt) {
      const c = a.ch;
      const C = this.id;
      const t = a.t;
      const b = a.b;
      const down = c[C.sag];
      const live = 1 - down;
      const q = (a.charge = damp(a.charge, a.chargeTo, a.chargeTo > a.charge ? 8 : 12, dt));
      // ---- 足運び ----
      a.steps.o.dur = a.speed > 2.2 ? 0.34 : 0.46;
      if (a.steps.step(a, I, dt)) {
        a.bob.v -= 0.85;
        a.rustle = Math.min(1.2, a.rustle + 0.22);
      }
      a.bob.step(0, dt);
      a.rustle = Math.max(0, a.rustle - dt * 1.9);
      const go = smooth(0.1, 0.8, a.speed);
      const L = a.steps.legs;
      // 上がっている足のぶん、腰は反対へ寄る
      const wl = L[0].up + L[2].up - L[1].up - L[3].up;
      const wf = L[0].up + L[1].up - L[2].up - L[3].up;
      const sx = a.swX.step(clamp(a.ax * 0.9 - wl * 26, -14, 14), dt);
      const sz = a.swZ.step(clamp(a.az * 0.9 + 5 * go, -14, 16), dt);
      const br = sin(t * 1.25);
      const rust = a.rustle + c[C.rust];
      const tr = rust * 1.1 * sin(t * 47);
      move(I, b.base, -wl * 0.22 + a.kick.x.x * 0.35, c[C.y] + a.bob.x * 0.5 + 0.012 * br - 0.05 * q, -0.04 * q + a.kick.z.x * 0.35);
      rot(I, b.base, c[C.tw] * 0.45 + clamp(a.turn * -5, -12, 12), sz * 0.5 + c[C.pit] * 0.52 - 6 * q + wf * 8, -sx * 0.45 + c[C.rol] * 0.6 + a.kick.x.x * 22);
      const ly = clamp(a.lookYaw, -40, 40) * live;
      rot(I, b.tr1, c[C.tw] * 0.35 + ly * 0.25, sz * 0.3 + c[C.pit] * 0.28 - 3 * q + br * 0.8, -sx * 0.3 + c[C.rol] * 0.4);
      rot(I, b.tr2, c[C.tw] * 0.2 + ly * 0.35, clamp(a.lookPit, -12, 16) * live + c[C.pit] * 0.2 + 5 * go - 4 * q + br + tr * 0.6 - a.kick.z.x * 26, -sx * 0.35 + a.kick.x.x * 26);
      rot(I, b.crown, 0, -sz * 0.3 + tr, sx * 0.4 + tr * 0.8);
      const wd = 1.6 * sin(t * 1.1 + 1);
      rot(I, b.b1a, wd, tr * 1.5 + 1.5 * sin(t * 0.9), tr * 1.6 + wd);
      rot(I, b.b2a, -wd, -tr * 1.5 + 1.5 * sin(t * 1.05 + 2), -tr * 1.4 - wd);
      rot(I, b.b3a, wd, tr * 1.8, wd);
      // ---- 顔 ----
      rot(I, b.jaw, 0, c[C.jaw] + 2.5 + 2 * br * live + 13 * q + 15 * Math.min(1, a.hurt) + 5 * a.alert, 0);
      pulse(I, 3, Math.max(0.02, (0.72 + 0.4 * a.alert + 0.9 * q + c[C.eye]) * (1 + 0.10 * sin(t * 9.1) + 0.07 * sin(t * 14.3))));
      // ---- 腕: 歩きでは体の揺れに遅れてぶら下がる ----
      const sL = (L[1].t < 1 ? sin(L[1].t * PI) : 0) * 15 * go;
      const sR = (L[0].t < 1 ? sin(L[0].t * PI) : 0) * 15 * go;
      const al = a.alert * live;
      rot(I, b.aL1, 0, -sL - 7 * al - 62 * q + c[C.Lp] - sz * 0.6, 4 * br * live + 6 * al + 16 * q + c[C.Lr] + sx * 0.5);
      rot(I, b.aL2, 0, -7 * al - 46 * q + c[C.Le] + 3 * br, 0);
      rot(I, b.aL3, 0, 6 * q + c[C.Lh], 0);
      rot(I, b.fL, 0, -8 - 20 * q + 4 * br, 0);
      rot(I, b.aR1, 0, -sR - 12 * al - 40 * q + c[C.Rp] - sz * 0.6, -(4 * br * live + 7 * al + 20 * q + c[C.Rr]) + sx * 0.5);
      rot(I, b.aR2, 0, -16 * al - 34 * q + c[C.Re] - 3 * br, 0);
      rot(I, b.aR3, 0, -6 * al + c[C.Rh] + 4 * sin(t * 1.7), 0);
      rot(I, b.fR, 0, 6 + 12 * sin(t * 1.3) * live - 26 * q + 14 * al, 0);
      I.pose();
      // ---- 根を地面へ ----
      for (let n = 0; n < 4; n++) {
        const l = L[n];
        const g = a.leg[n];
        const hx = l.wx - I.pos[0];
        const hz = l.wz - I.pos[2];
        const h = 1 / (Math.hypot(hx, hz) || 1);
        // 倒れる時は、根が力なく広がる
        const ex = down * 0.35;
        const fy = l.y + (0.06 + l.up * 0.95) * I.scale;
        ik2(I, g[0], g[1], g[2], l.x + hx * ex, fy, l.z + hz * ex, hx * h * 0.6, 1, hz * h * 0.6);
        const pi = l.t < 1 ? 0.55 * sin(l.t * PI) : 0;
        flatFoot(I, g[2], I.yaw, pi);
      }
      a.posed = true;
      // ---- 葉 ----
      a.drip -= dt * (1 + go);
      if (a.drip < 0) {
        a.drip = 1.4 + 2.2 * ((t * 3.77) % 1);
        this.shed(a, I, 1, 0.3);
      }
      a.leaves.step(a, I, dt);
      I.pose();
      a.posed = true;
    },
  });

  // ======== mud: 泥潜り ========
  // 低い体をくねらせて歩き、鋤の爪で掘る。潜っている間は背の甲板と泥の山だけが地面を進む
  const MLEG = ['fL', 'fR', 'bL', 'bR'];
  kind('mud', {
    eyeY: 0.45,
    def: {},
    // cw: 前脚を地面から離す量  cx,cy,cz: その時の爪の位置(立っている時からの差)  sink: 地中へ沈む量
    ch: ['y', 'z', 'pit', 'rol', 'neck', 'jaw', 'cw', 'cx', 'cy', 'cz', 'cp', 'sink', 'open', 'shake', 'dig', 'flat', 'eye', 'tail'],
    clips: {
      windup: {
        dur: 0.45,
        hold: true,
        keys: {
          pit: [[0, 0], [0.12, 6], [0.34, -27], [0.45, -31]],
          y: [[0, 0], [0.12, -0.05], [0.34, 0.10], [0.45, 0.12]],
          z: [[0, 0], [0.45, -0.12]],
          neck: [[0, 0], [0.34, 24], [0.45, 26]],
          cw: [[0, 0], [0.10, 0], [0.24, 1], [0.45, 1]],
          cy: [[0, 0], [0.34, 0.62], [0.45, 0.70]],
          cx: [[0, 0], [0.34, 0.12], [0.45, 0.14]],
          cz: [[0, 0], [0.34, 0.06], [0.45, 0.0]],
          cp: [[0, 0], [0.34, -62], [0.45, -76]],
          jaw: [[0, 0], [0.3, 24], [0.45, 30]],
          open: [[0, 0], [0.3, 0.8], [0.45, 1]],
          tail: [[0, 0], [0.45, 22]],
        },
      },
      lunge: {
        dur: 0.28,
        hold: true,
        fade: 0.02,
        out: 0.1,
        keys: {
          pit: [[0, -30], [0.08, -8], [0.18, 15], [0.28, 20]],
          y: [[0, 0.12], [0.08, 0.24], [0.18, 0.10], [0.28, -0.06]],
          z: [[0, -0.1], [0.08, 0.12], [0.28, 0.14]],
          neck: [[0, 24], [0.12, -8], [0.28, -20]],
          cw: [[0, 1], [0.24, 1], [0.28, 0.9]],
          cy: [[0, 0.70], [0.08, 0.62], [0.18, 0.12], [0.28, -0.02]],
          cz: [[0, 0], [0.08, 0.34], [0.18, 0.42], [0.28, 0.26]],
          cx: [[0, 0.14], [0.1, 0.02], [0.28, -0.12]],
          cp: [[0, -76], [0.08, -50], [0.20, 26], [0.28, 34]],
          jaw: [[0, 32], [0.16, 34], [0.24, 4], [0.28, 0]],
          open: [[0, 1], [0.28, 0.2]],
          tail: [[0, 22], [0.28, -14]],
        },
      },
      recover: {
        dur: 0.55,
        fade: 0.05,
        keys: {
          y: [[0, -0.08], [0.12, -0.10], [0.55, 0]],
          pit: [[0, 13], [0.14, 11], [0.55, 0]],
          neck: [[0, -14], [0.2, -4], [0.55, 0]],
          shake: [[0, 0], [0.16, 0.4], [0.28, 1], [0.42, 0.7], [0.55, 0]],
          eye: [[0, -0.5], [0.3, -0.6], [0.55, 0]],
          open: [[0, 0.4], [0.3, 0.2], [0.55, 0]],
        },
      },
      // 仲間の一かき: 立ち上がって両の爪で打ちおろすまでを1つに
      swipe: {
        dur: 0.72,
        fade: 0.03,
        keys: {
          pit: [[0, 0], [0.12, -28], [0.22, 14], [0.36, 12], [0.72, 0]],
          y: [[0, 0], [0.12, 0.12], [0.22, -0.05], [0.36, -0.08], [0.72, 0]],
          z: [[0, 0], [0.10, -0.08], [0.22, 0.22], [0.40, 0.18], [0.72, 0]],
          neck: [[0, 0], [0.12, 22], [0.24, -16], [0.72, 0]],
          cw: [[0, 0], [0.05, 1], [0.24, 1], [0.34, 0], [0.72, 0]],
          cy: [[0, 0], [0.12, 0.66], [0.21, 0.08], [0.72, 0]],
          cz: [[0, 0], [0.12, 0.10], [0.21, 0.40], [0.34, 0.1], [0.72, 0]],
          cp: [[0, 0], [0.12, -66], [0.22, 26], [0.36, 0], [0.72, 0]],
          jaw: [[0, 0], [0.12, 28], [0.24, 0], [0.72, 0]],
          open: [[0, 0], [0.12, 1], [0.3, 0.2], [0.72, 0]],
          tail: [[0, 0], [0.12, 20], [0.26, -12], [0.72, 0]],
        },
      },
      // 潜る: 爪で掘りながら、頭から地面へ入る
      dive: {
        dur: 0.55,
        hold: true,
        fade: 0.04,
        out: 0.05,
        keys: {
          pit: [[0, -10], [0.08, -16], [0.20, 30], [0.40, 22], [0.55, 4]],
          y: [[0, 0.05], [0.10, 0.16], [0.24, 0]],
          sink: [[0, 0], [0.10, 0], [0.30, 0.34], [0.55, 1]],
          neck: [[0, 0], [0.2, -10], [0.55, 0]],
          cw: [[0, 0], [0.08, 1], [0.55, 1]],
          cy: [[0, 0], [0.08, 0.4], [0.2, 0.05], [0.55, 0.0]],
          cz: [[0, 0], [0.1, 0.2], [0.55, 0.1]],
          dig: [[0, 0], [0.12, 0.3], [0.2, 1], [0.55, 1]],
          open: [[0, 0.5], [0.55, 0]],
        },
      },
      // 突き上げ: 泥を割って飛び出し、腹から落ちて体を振る
      burst: {
        dur: 0.8,
        fade: 0,
        out: 0.12,
        keys: {
          sink: [[0, 0.75], [0.08, 0], [0.8, 0]],
          y: [[0, 0.1], [0.10, 0.52], [0.20, 0.66], [0.38, 0.05], [0.42, -0.14], [0.54, -0.06], [0.8, 0]],
          pit: [[0, -46], [0.14, -40], [0.26, -14], [0.38, 10], [0.5, 4], [0.8, 0]],
          neck: [[0, 10], [0.2, 26], [0.4, -12], [0.8, 0]],
          cw: [[0, 1], [0.32, 1], [0.40, 0], [0.8, 0]],
          cy: [[0, 0.95], [0.14, 1.20], [0.26, 0.9], [0.40, 0.1], [0.8, 0]],
          cx: [[0, 0.05], [0.2, 0.22], [0.4, 0], [0.8, 0]],
          cz: [[0, 0.2], [0.2, 0.1], [0.4, 0], [0.8, 0]],
          cp: [[0, -80], [0.2, -90], [0.38, 0], [0.8, 0]],
          jaw: [[0, 36], [0.24, 38], [0.40, 0], [0.8, 0]],
          open: [[0, 1], [0.3, 1], [0.8, 0]],
          shake: [[0, 0.5], [0.3, 0], [0.46, 0.2], [0.56, 1], [0.70, 0.8], [0.8, 0]],
          tail: [[0, -20], [0.2, 26], [0.8, 0]],
        },
      },
      happy: {
        dur: 1.2,
        keys: {
          y: [[0, 0], [0.15, -0.05], [0.3, 0.10], [0.45, 0], [0.6, 0.10], [0.8, 0], [1.2, 0]],
          shake: [[0, 0], [0.7, 0.3], [0.85, 1], [1.05, 0.7], [1.2, 0]],
          jaw: [[0, 0], [0.2, 16], [0.7, 16], [1.2, 0]],
          open: [[0, 0], [0.8, 0.6], [1.2, 0]],
          tail: [[0, 0], [0.3, 20], [0.8, 20], [1.2, 0]],
        },
      },
      // 力が抜けて腹ばいに。甲板が開いて閉じ、泥に溶けるように沈む
      death: {
        dur: 1.5,
        hold: true,
        fade: 0.04,
        keys: {
          pit: [[0, 0], [0.16, -24], [0.40, -14], [0.62, 5], [1.5, 4]],
          y: [[0, 0], [0.16, 0.14], [0.40, 0.08], [0.60, -0.17], [0.70, -0.14], [0.82, -0.19], [1.5, -0.24]],
          rol: [[0, 0], [0.3, -9], [0.62, 9], [0.8, 7], [1.5, 8]],
          neck: [[0, 0], [0.16, 28], [0.6, -4], [0.72, -12], [1.5, -14]],
          cw: [[0, 0], [0.12, 1], [0.34, 1], [0.5, 0], [1.5, 0]],
          cy: [[0, 0], [0.16, 0.5], [0.4, 0.3], [0.6, 0], [1.5, 0]],
          cx: [[0, 0], [0.16, 0.2], [1.5, 0]],
          flat: [[0, 0], [0.42, 0], [0.62, 1], [1.5, 1]],
          jaw: [[0, 34], [0.4, 26], [0.62, 6], [0.8, 18], [1.5, 20]],
          open: [[0, 1], [0.3, 1], [0.62, 0], [0.9, 0.35], [1.5, 0.1]],
          eye: [[0, 0.6], [0.4, 0], [0.8, -1], [1.5, -1]],
          tail: [[0, 26], [0.6, -8], [1.5, -8]],
        },
      },
    },
    init(a, I) {
      const M = I.model.id;
      const R = I.model.rest;
      a.b = {};
      for (const n of ['base', 'chest', 'head', 'nose', 'jaw', 'wL', 'wR', 't1', 't2', 't3', 'mound', 'eyeL', 'eyeR']) a.b[n] = M[n];
      a.pl = [0, 1, 2, 3, 4].map(i => M['p' + i]);
      a.dr = [0, 1, 2, 3].map(i => ({ i: M['d' + i], x: 1, y: 1, z: 1 }));
      a.eyes = [M.eyeL, M.eyeR].map(i => ({ i, x: 1, y: 1, z: 1 }));
      I.nu = a.dr.concat(a.eyes);
      a.leg = MLEG.map(k => [M[k[0] + '1' + k[1]], M[k[0] + '2' + k[1]], M[k[0] + '3' + k[1]]]);
      a.hm = a.leg.map(g => [R[g[2] * 3], R[g[2] * 3 + 1], R[g[2] * 3 + 2]]);
      a.steps = new Steps(
        a.hm.map((h, n) => ({ home: [h[0], h[2]], group: n === 0 || n === 3 ? 0 : 1 })),
        { reach: 0.24, dur: 0.24, lift: 0.13, lead: 0.55, quick: 0.18 }
      );
      a.clods = new Loose(I, ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'], { fall: 9, sway: 0, grav: 9.5, drag: 0.3, spin: 3, rest: 0.45 });
      a.bob = new Spring(260, 12);
      a.cur = new Spring(60, 9);
      a.under = 0;
      a.underTo = 0;
      a.spit = 0;
      a.gait = 0;
      a.lift = new Spring(190, 8);
      I.hide.mound = true;
    },
    onHit(a, I, p) {
      a.lift.v += 9 * p;
      this.spray(a, I, 2, 1.6);
    },
    spray(a, I, n, v) {
      const w = I.wp;
      const b = a.b.chest * 3;
      for (let i = 0; i < n; i++) {
        const q = (a.t * 5.17 + i * 0.618) % 1;
        const an = q * 31 + i * 2.1;
        a.clods.shed(w[b] + sin(an) * 0.3, I.pos[1] + 0.14, w[b + 2] + cos(an) * 0.3, sin(an) * v * (0.6 + q), v * (1.1 + q), cos(an) * v * (0.6 + q), 0.7 + 0.7 * q);
      }
    },
    pose(a, I, dt) {
      const c = a.ch;
      const C = this.id;
      const t = a.t;
      const b = a.b;
      const live = 1 - c[C.flat];
      // ---- 地中にいる度合い ----
      a.under = damp(a.under, a.underTo, a.underTo > a.under ? 9 : 40, dt);
      const sink = Math.max(c[C.sink], a.playing('dive') || a.playing('burst') ? 0 : a.under);
      const go = smooth(0.15, 1.2, a.speed);
      a.gait += a.moved * 5.2 + dt * 0.4;
      const wig = sin(a.gait) * (0.25 + 0.75 * go) * live;
      a.steps.o.dur = 0.24;
      if (a.steps.step(a, I, dt) && sink < 0.3) a.bob.v -= 0.35;
      a.bob.step(0, dt);
      const tc = a.cur.step(clamp(a.turn * 9, -26, 26), dt);
      const br = sin(t * 2.1);
      const sh = c[C.shake] * sin(t * 44);
      const dig = c[C.dig] + sink * 0.8;
      // 潜っている時は、掘る力で体が前後にうねる
      const y = c[C.y] + a.bob.x * 0.6 + 0.008 * br * live - 0.50 * sink + 0.035 * sink * sin(t * 13);
      move(I, b.base, 0.012 * wig + a.kick.x.x * 0.4, y + a.kick.y.x * 0.2, c[C.z] + a.kick.z.x * 0.5);
      rot(I, b.base, -9 * wig - tc * 0.4, c[C.pit] * 0.75 + a.az * 0.15 + 5 * sink * sin(t * 13 + 1), 3.5 * wig + c[C.rol] + 13 * sh + a.kick.x.x * 40);
      rot(I, b.chest, 13 * wig + tc * 0.5, c[C.pit] * 0.25 + 1.2 * br * live, -2 * wig - 5 * sh);
      const ly = clamp(a.lookYaw, -38, 38) * live;
      const sniff = (1 - a.alert) * live * smooth(0.2, 0.9, sin(t * 0.9 + a.seed * 6));
      rot(I, b.head, ly * 0.8 + 8 * wig + tc * 0.4 + 10 * sin(t * 1.7) * sniff, clamp(a.lookPit, -14, 14) * 0.7 * live - c[C.neck] - 6 * a.alert + 12 * sniff + a.kick.z.x * -40, -6 * wig + 16 * sh);
      rot(I, b.nose, 8 * sin(t * 9) * sniff, 6 * sin(t * 11.3) * (sniff + 0.25 * live), 0);
      rot(I, b.jaw, 0, c[C.jaw] + 3 + 2 * br * live + 14 * Math.min(1, a.hurt) + 5 * a.alert, 0);
      rot(I, b.t1, -16 * wig - tc * 0.7, c[C.tail] * 0.5 - 4 * a.alert, 0);
      rot(I, b.t2, -20 * sin(a.gait - 0.9) * (0.25 + 0.75 * go) * live - tc * 0.6, c[C.tail] * 0.4, 0);
      rot(I, b.t3, -24 * sin(a.gait - 1.7) * (0.25 + 0.75 * go) * live - tc * 0.5, c[C.tail] * 0.3, 0);
      // ---- 甲板: 怒ると逆立ち、体の曲がりに合わせてずれる ----
      a.lift.step(0, dt);
      const op = c[C.open] * 20 + 4 * a.alert + a.lift.x * 26 + 1.3 * br;
      for (let i = 0; i < 5; i++) rot(I, a.pl[i], (i - 2) * -1.5 * wig, -Math.max(-2, op * (0.7 + 0.12 * i)) + 7 * sh * (i % 2 ? 1 : -1), 0);
      // ---- 目・泥のしずく ----
      const cl = clamp(1 - a.lid + Math.min(0, c[C.eye]), 0.08, 1) * (a.alert > 0.5 ? 0.86 : 1);
      a.eyes[0].y = a.eyes[1].y = cl;
      pulse(I, 3, 0.75 + 0.55 * a.alert + 0.8 * Math.max(0, c[C.eye]) + 0.6 * sink);
      for (let i = 0; i < 4; i++) {
        // 伸びて、切れて、また溜まる
        const p = (t * (0.31 + 0.05 * i) + i * 0.29) % 1;
        const d = a.dr[i];
        d.y = p < 0.8 ? lerp(0.35, 1.5, smooth(0, 0.8, p)) : lerp(1.5, 0.35, smooth(0.8, 0.88, p));
        d.x = d.z = 1.15 - 0.25 * d.y;
      }
      I.pose();
      // ---- 脚 ----
      const L = a.steps.legs;
      const cs = cos(I.yaw);
      const sn = sin(I.yaw);
      const k = I.scale;
      for (let n = 0; n < 4; n++) {
        const l = L[n];
        const g = a.leg[n];
        const h = a.hm[n];
        const sd = n % 2 ? -1 : 1;
        const front = n < 2;
        let x = l.x;
        let yy = l.y + (h[1] + l.up) * k;
        let z = l.z;
        let pi = l.t < 1 ? 0.7 * sin(l.t * PI) : 0;
        const ph = t * 21 + (n % 2 ? PI : 0);
        const w = Math.max(front ? c[C.cw] : 0, smooth(0, 0.3, sink), (c[C.y] > 0.12 ? smooth(0.12, 0.3, c[C.y]) : 0));
        if (w > 0) {
          // 体についた位置: 振り上げた爪、または地中で掻く脚
          const dg = dig * (front ? 1 : 0.6);
          const bx = h[0] + sd * (front ? c[C.cx] : 0.04) - sd * 0.08 * dg;
          const by = h[1] + (front ? c[C.cy] : Math.max(0, c[C.y]) * 0.8) + y * 0.6 + 0.13 * dg * sin(ph);
          const bz = h[2] + (front ? c[C.cz] : -0.10 * smooth(0.1, 0.4, c[C.y])) + 0.17 * dg * cos(ph);
          x = lerp(x, I.pos[0] + (bx * cs + bz * sn) * k, w);
          z = lerp(z, I.pos[2] + (-bx * sn + bz * cs) * k, w);
          yy = lerp(yy, I.pos[1] + by * k, w);
          pi = lerp(pi, (front ? c[C.cp] * (PI / 180) : 0.4 * smooth(0.1, 0.4, c[C.y])) + 0.7 * dg * sin(ph + 1), w);
        }
        const f = c[C.flat] * 0.16 * k * sd;
        x += f * cs;
        z -= f * sn;
        // ひじは外と後ろへ張り出す
        const ox = sd * (front ? 0.9 : 0.7);
        const oz = front ? -0.35 : 0.5;
        ik2(I, g[0], g[1], g[2], x, yy, z, ox * cs + oz * sn, 0.7, -ox * sn + oz * cs);
        flatFoot(I, g[2], I.yaw + (front ? sd * -0.05 : 0), pi);
      }
      // ---- 泥の山と、飛び散る土 ----
      const m = smooth(0.35, 0.95, sink) * (1 - smooth(0.2, 0.9, c[C.y]));
      I.hide.mound = m < 0.02;
      if (m >= 0.02) {
        I.bs[b.mound] = m * (1 + 0.05 * sin(t * 17));
        rot(I, b.mound, 4 * sin(t * 9), 3 * sin(t * 13), 3 * sin(t * 11 + 1));
        move(I, b.mound, 0, -0.12 * (1 - m), 0);
      }
      a.spit -= dt;
      if (sink > 0.3 && a.spit < 0) {
        a.spit = 0.09 + 0.05 * ((t * 7.7) % 1);
        this.spray(a, I, 1, 1.5 + go);
      }
      a.clods.step(a, I, dt);
      I.pose();
      a.posed = true;
    },
  });

  // 世界の向き(体の yaw を基準に、度で yaw/pit/rol)を骨に直接入れる。親がどう曲がっていても、この向きになる
  const YO = new Float32Array(8);
  const aimTo = (I, i, yaw, pit, rol) => {
    YO[0] = 0;
    YO[1] = sin(I.yaw / 2);
    YO[2] = 0;
    YO[3] = cos(I.yaw / 2);
    qeuler(YO, 4, yaw, pit, rol);
    qmul(YQ, 0, YO, 0, YO, 4);
    toLocal(I, i, YQ, 0);
  };
  // ---- 2本脚の歩き・走り ----
  // 進んだ距離で脚の位相を進めるので、着いている足は地面を滑らない。進む向きは体の向きと違ってよい
  class Gait {
    constructor(o) {
      this.o = Object.assign({ base: 0.8, per: 0.34, duty: 0.42, lift: 0.2, width: 0.1 }, o);
      this.ph = 0;
      this.go = 0;
      this.dx = 0;
      this.dz = 1;
      this.f = [
        { x: 0, y: 0, z: 0, pit: 0, up: 0 },
        { x: 0, y: 0, z: 0, pit: 0, up: 0 },
      ];
    }
    step(a, dt) {
      const o = this.o;
      const v = a.speed;
      this.go = damp(this.go, smooth(0.08, 0.7, v), 12, dt);
      if (v > 0.1) {
        this.dx = damp(this.dx, a.side / v, 14, dt);
        this.dz = damp(this.dz, a.fwd / v, 14, dt);
      }
      const S = o.base + o.per * v; // 1周期で進む距離
      const old = this.ph;
      this.ph = (this.ph + a.moved / S) % 1;
      const du = clamp(o.duty - 0.03 * v, 0.28, 0.6);
      this.duty = du;
      for (let n = 0; n < 2; n++) {
        const f = this.f[n];
        const p = (this.ph + n * 0.5) % 1;
        const h = S * du * 0.5;
        let s;
        if (p < du) {
          s = lerp(h, -h, p / du);
          f.up = 0;
          f.pit = p > du * 0.6 ? smooth(du * 0.6, du, p) * 0.7 : 0;
        } else {
          const q = (p - du) / (1 - du);
          s = lerp(-h, h, q * q * (3 - 2 * q));
          f.up = sin(PI * Math.pow(q, 0.8)) * (o.lift + 0.035 * v);
          f.pit = lerp(0.7, -0.25, smooth(0, 0.8, q));
        }
        f.x = s * this.dx * this.go;
        f.z = s * this.dz * this.go;
        f.y = f.up * this.go;
        f.pit *= this.go * (this.dz < 0 ? -0.6 : 1);
      }
      // どちらかの足が着いた瞬間
      this.land = this.go > 0.4 && Math.floor(old * 2) !== Math.floor(this.ph * 2);
      return this.land;
    }
  }
  gfx.small.aimTo = aimTo;
  gfx.small.Gait = Gait;

  // ======== archer: 森の射手 ========
  kind('archer', {
    eyeY: 1.5,
    def: {},
    // kn: ひざを曲げて腰を落とす量  dr: 弦の振動  lx..: 左手, rx..: 右手の位置の差
    ch: ['y', 'z', 'pit', 'tw', 'rol', 'head', 'lx', 'ly', 'lz', 'rx', 'ry', 'rz', 'snap', 'eye', 'kneel', 'fall', 'hop'],
    clips: {
      shoot: {
        dur: 0.6,
        fade: 0,
        out: 0.2,
        keys: {
          snap: [[0, 1], [0.35, 0.25], [0.6, 0]],
          rx: [[0, -0.02], [0.06, -0.10], [0.25, -0.16], [0.6, 0]],
          ry: [[0, 0], [0.06, 0.04], [0.25, 0.08], [0.6, 0]],
          rz: [[0, -0.34], [0.06, -0.48], [0.25, -0.42], [0.6, 0]],
          lz: [[0, 0.02], [0.05, 0.08], [0.2, 0.02], [0.6, 0]],
          ly: [[0, 0], [0.05, 0.03], [0.22, -0.03], [0.6, 0]],
          tw: [[0, 0], [0.06, -9], [0.3, -4], [0.6, 0]],
          pit: [[0, 0], [0.06, -4], [0.2, 2], [0.6, 0]],
          eye: [[0, 1.4], [0.15, 0.4], [0.6, 0]],
          head: [[0, 0], [0.1, 0], [0.3, -10], [0.6, 0]],
        },
      },
      happy: {
        dur: 1.3,
        keys: {
          hop: [[0, 0], [0.16, -0.10], [0.32, 0.16], [0.48, -0.06], [0.64, 0.14], [0.82, -0.04], [1.3, 0]],
          rol: [[0, 0], [0.32, 8], [0.64, -8], [1.0, 0], [1.3, 0]],
          ly: [[0, 0], [0.3, 0.5], [0.9, 0.5], [1.3, 0]],
          lx: [[0, 0], [0.3, 0.12], [0.9, 0.12], [1.3, 0]],
          head: [[0, 0], [0.4, 16], [0.9, -10], [1.3, 0]],
        },
      },
      // ひざをつき、前へ崩れる。外套がかぶさって、落ち葉の山のように残る
      death: {
        dur: 1.6,
        hold: true,
        fade: 0.04,
        keys: {
          pit: [[0, 0], [0.12, -18], [0.40, -6], [0.62, 12], [0.95, 78], [1.03, 72], [1.12, 77], [1.6, 77]],
          tw: [[0, 0], [0.14, 26], [0.6, 12], [1.6, 10]],
          rol: [[0, 0], [0.5, -6], [1.0, -12], [1.6, -12]],
          kneel: [[0, 0], [0.14, 0.1], [0.46, 1], [1.6, 1]],
          fall: [[0, 0], [0.62, 0], [0.95, 1], [1.6, 1]],
          head: [[0, 0], [0.14, -30], [0.5, 24], [0.95, -20], [1.6, -8]],
          lx: [[0, 0], [0.14, 0.22], [0.6, 0.10], [1.0, 0.30], [1.6, 0.30]],
          ly: [[0, 0], [0.14, 0.35], [0.6, 0], [1.0, -0.2], [1.6, -0.2]],
          rx: [[0, 0], [0.14, -0.22], [0.6, -0.05], [1.0, -0.24], [1.6, -0.24]],
          ry: [[0, 0], [0.14, 0.45], [0.6, 0.1], [1.0, -0.1], [1.6, -0.1]],
          eye: [[0, 1], [0.3, 0], [0.7, -0.5], [1.1, -1], [1.6, -1]],
        },
      },
    },
    init(a, I) {
      const M = I.model.id;
      const R = I.model.rest;
      a.b = {};
      for (const n of ['base', 'sp1', 'sp2', 'neck', 'head', 'eye', 'twL', 'twR', 'a1L', 'a2L', 'a3L', 'a1R', 'a2R', 'a3R', 'l1L', 'l2L', 'l3L', 'l1R', 'l2R', 'l3R', 'bow', 'bowU', 'bowD', 'str', 'arw']) a.b[n] = M[n];
      const at = i => [R[i * 3], R[i * 3 + 1], R[i * 3 + 2]];
      a.ank = at(a.b.l3L); // 立っている時のかかと(体から見た位置)
      a.hand = at(a.b.a3L);
      a.gait = new Gait({ base: 1.0, per: 0.36, duty: 0.44, lift: 0.16 });
      a.eyeN = [{ i: M.eye, x: 1, y: 1, z: 1 }];
      I.nu = a.eyeN;
      a.leaves = new Loose(I, ['lf0', 'lf1', 'lf2', 'lf3', 'lf4'], { fall: 0.95, sway: 0.7, grav: 3, drag: 1.8, spin: 1.5, rest: 0.9 });
      a.bob = new Spring(200, 12);
      a.leanX = new Spring(70, 10);
      a.leanZ = new Spring(70, 10);
      a.L = new Float32Array([0.33, 0.86, 0.2]);
      a.R = new Float32Array([-0.33, 0.86, 0.14]);
      a.charge = 0;
      a.chargeTo = 0;
      a.lateral = 0;
      a.aim = 0;
      a.ready = 0;
      a.arrow = 0;
    },
    onHit(a, I, p) {
      this.shed(a, I, 2 + Math.round(p), 1.3);
    },
    shed(a, I, n, v) {
      const w = I.wp;
      const b = a.b.sp2 * 3;
      for (let i = 0; i < n; i++) {
        const q = (a.t * 6.13 + i * 0.618) % 1;
        const an = q * 37 + i * 2.2;
        a.leaves.shed(w[b] + sin(an) * 0.22, w[b + 1] - 0.3 * q, w[b + 2] + cos(an) * 0.22, sin(an) * v, 0.7 * v * q, cos(an) * v, 0.8 + 0.4 * q);
      }
    },
    // 走っている間、外套は後ろへ流れる
    air(a, w) {
      w[0] = w[0] * 0.8 - a.vx * 0.55;
      w[2] = w[2] * 0.8 - a.vz * 0.55;
      w[1] = 0.12 * a.speed;
    },
    pose(a, I, dt) {
      const c = a.ch;
      const C = this.id;
      const t = a.t;
      const b = a.b;
      const live = 1 - c[C.fall];
      const q = (a.charge = damp(a.charge, a.chargeTo, a.chargeTo > a.charge ? 10 : 16, dt));
      const snap = c[C.snap];
      // aim: 弓を構える  draw: 弦を引く  ready: 弓を半ばまで上げて走る
      a.aim = damp(a.aim, Math.max(smooth(0.02, 0.4, q), smooth(0, 0.2, snap)), 14, dt);
      a.ready = damp(a.ready, a.alert * live, 6, dt);
      const aim = a.aim * live;
      const rdy = a.ready;
      const draw = smooth(0.38, 0.95, q);
      const G1 = a.gait;
      if (G1.step(a, dt)) a.bob.v -= 0.5 + 0.16 * a.speed;
      a.bob.step(0, dt);
      const go = G1.go;
      const run = smooth(1.2, 3.2, a.speed);
      const back = G1.dz < 0 ? 1 : 0;
      const ph = G1.ph * PI * 4;
      const br = sin(t * 1.9);
      const lx = a.leanX.step(clamp(a.ax * 0.35 + a.side * 2.4, -13, 13), dt);
      const lz = a.leanZ.step(clamp(a.az * 0.35 + a.fwd * 3.4, -14, 17), dt);
      // ---- 腰: 走りでは低く、着地で沈む。構えでは腰を落とす ----
      const low = 0.035 + 0.03 * rdy + 0.05 * aim + 0.05 * run * go;
      const y = -low + a.bob.x * 0.45 + 0.030 * go * cos(ph + 0.6) + 0.006 * br - 0.42 * c[C.kneel] - 0.22 * c[C.fall] + c[C.hop];
      move(I, b.base, a.kick.x.x * 0.35 + 0.02 * go * sin(G1.ph * PI * 2), y, c[C.z] + a.kick.z.x * 0.4 - 0.03 * aim);
      const swing = 9 * go * sin(G1.ph * PI * 2) * (back ? -1 : 1) * (1 - 0.6 * aim);
      // 弓を引く時は左肩を前へ、半身になる
      const tw = -38 * aim - 10 * rdy * (1 - aim) + c[C.tw];
      rot(I, b.base, swing * 0.8 + tw * 0.35, 5 + lz * 0.55 + 5 * rdy * (1 - aim) + c[C.pit] * 0.55, -lx * 0.7 + c[C.rol] * 0.5 + a.kick.x.x * 24);
      rot(I, b.sp1, -swing * 0.9 + tw * 0.3, 5 + lz * 0.35 + 6 * rdy * (1 - aim) - 4 * aim + c[C.pit] * 0.25 + br, -lx * 0.3 + c[C.rol] * 0.3);
      rot(I, b.sp2, -swing * 0.9 + tw * 0.35, 6 + lz * 0.2 + 5 * rdy * (1 - aim) - 5 * aim - 5 * draw + c[C.pit] * 0.20 + 1.4 * br - a.kick.z.x * 40, c[C.rol] * 0.2 + a.kick.x.x * 30);
      // ---- 頭: いつも獲物へ。ときどき鳥のように小首をかしげる ----
      const tilt = 15 * smooth(0.55, 0.75, sin(t * 0.83 + a.seed * 8)) * (1 - aim);
      const sumY = tw;
      const ly = clamp(a.lookYaw, -62, 62) * live;
      const sumP = 16 + lz * 1.1 + 16 * rdy * (1 - aim) - 9 * aim;
      rot(I, b.neck, (ly - sumY) * 0.45, -sumP * 0.35 + 6 * rdy * (1 - aim) + c[C.head] * 0.4, 0);
      rot(I, b.head, (ly - sumY) * 0.55, -sumP * 0.6 + clamp(a.lookPit, -20, 26) * live + c[C.head] * 0.7 + a.kick.z.x * -30, tilt * live + 5 * aim);
      const tk = 5 * sin(t * 7) * smooth(0.7, 1, sin(t * 0.61 + 1));
      rot(I, b.twL, 0, 5 * br + tk - 10 * aim, -5 * aim);
      rot(I, b.twR, 0, 5 * br - tk - 10 * aim, 5 * aim);
      const blink = a.lid * (1 - aim);
      const e = clamp(1 - blink + Math.min(0, c[C.eye]), 0.04, 1);
      a.eyeN[0].y = e * (1 - 0.34 * draw * live); // 狙う時は目を細める
      pulse(I, 3, Math.max(0.02, (0.8 + 0.5 * a.alert + 1.3 * draw + c[C.eye]) * (0.3 + 0.7 * e)));
      // ---- 弓の弦と矢 ----
      const v = snap * sin(t * 95) * 0.035;
      const pull = 0.36 * draw + v;
      move(I, b.str, 0, 0, -pull);
      move(I, b.arw, 0, 0, -0.36 * draw);
      rot(I, b.bowU, 0, -13 * draw + v * 120, 0);
      rot(I, b.bowD, 0, 13 * draw - v * 120, 0);
      a.arrow = snap > 0.02 ? 0 : damp(a.arrow, smooth(0.10, 0.25, q) > 0.5 ? 1 : 0, 16, dt);
      I.bs[b.arw] = Math.max(0.0001, a.arrow * live);
      I.pose();
      // ---- 脚 ----
      const cs = cos(I.yaw);
      const sn = sin(I.yaw);
      const k = I.scale;
      const gr = a.ground;
      const px = I.pos[0];
      const pz = I.pos[2];
      const kn = c[C.kneel];
      for (let n = 0; n < 2; n++) {
        const sd = n ? -1 : 1;
        const f = G1.f[n];
        // 構えると左足を前、右足を後ろへ開く
        const st = aim * (1 - go) * 0.17 * sd + (rdy * 0.05 + kn * -0.22) * (kn ? 1 : sd);
        const bx = sd * (a.ank[0] + 0.02 * rdy + 0.05 * c[C.fall]) + f.x;
        const pit = f.pit + kn * 1.15 + c[C.fall] * 0.4;
        const bz = f.z + st;
        const x = px + (bx * cs + bz * sn) * k;
        const z = pz + (-bx * sn + bz * cs) * k;
        const g = gr ? gr(x, z) : I.pos[1];
        // つま先を軸に、かかとが上がる
        const cp = cos(pit);
        const sp = sin(pit);
        const hy = a.ank[1] - 0.02;
        const hz = a.ank[2] - 0.03;
        const ay = 0.02 + hy * cp - hz * sp + f.y;
        const az = 0.03 + hy * sp + hz * cp;
        const wx = x + az * sn * k;
        const wz = z + az * cs * k;
        const leg = n ? b.l1R : b.l1L;
        ik2(I, leg, leg === b.l1L ? b.l2L : b.l2R, n ? b.l3R : b.l3L, wx, g + ay * k, wz, sn + sd * 0.22 * cs, 0.15, cs - sd * 0.22 * sn);
        flatFoot(I, n ? b.l3R : b.l3L, I.yaw + sd * 0.12, pit);
      }
      // ---- 左手(弓) ----
      const sw = swing * 0.012 * (1 - aim);
      const H = a.L;
      const lr = 1 - rdy;
      const hx = lerp(0.37 * lr + 0.27 * rdy, 0.085, aim) + c[C.lx];
      const hy2 = lerp(0.84 * lr + 1.00 * rdy + 0.02 * br, 1.375, aim) + c[C.ly] + y * 0.6;
      const hz2 = lerp(0.20 * lr + 0.40 * rdy + sw + 0.06 * run, 0.63, aim) + c[C.lz];
      const s1 = 1 - exp(-22 * dt);
      H[0] += (hx - H[0]) * s1;
      H[1] += (hy2 - H[1]) * s1;
      H[2] += (hz2 - H[2]) * s1;
      const bf = c[C.fall];
      const fwd = bf * 0.75;
      ik2(I, b.a1L, b.a2L, b.a3L, px + (H[0] * cs + (H[2] + fwd) * sn) * k, I.pos[1] + H[1] * k, pz + (-H[0] * sn + (H[2] + fwd) * cs) * k, 0.9 * cs - 0.5 * sn, -0.6, -0.9 * sn - 0.5 * cs);
      const lp = clamp(a.lookPit, -20, 20) * aim;
      aimTo(I, b.a3L, 10 - 10 * aim, -88 * Math.max(aim, 0.35 * rdy) + 10 * lr, 0);
      I.pose();
      // 弓そのものは、構えで立て、走りでは前へ寝かせる
      aimTo(I, b.bow, (1 - aim) * (8 + 12 * rdy) + 3 * aim, (1 - aim) * (18 * lr + 52 * rdy + 5 * swing * 0.2) + lp + 60 * bf, (1 - aim) * (8 + 20 * rdy) - 10 * aim);
      I.pose();
      // ---- 右手: 引く時は弦の真ん中へ ----
      const sj = b.str * 3;
      const W = I.wp;
      const nx = W[sj] - px;
      const ny = (W[sj + 1] - I.pos[1]) / k;
      const nz = W[sj + 2] - pz;
      const sx2 = (nx * cs - nz * sn) / k - 0.035;
      const sz2 = (nx * sn + nz * cs) / k - 0.05;
      const grab = smooth(0.12, 0.36, q) * live;
      // 矢を腰から抜いて番えるまで、手は一度うしろへ回る
      const reach = smooth(0.0, 0.12, q) * (1 - grab);
      const H2 = a.R;
      const ox = -0.37 * lr - 0.30 * rdy + 0.02 * reach + c[C.rx];
      const oy = 0.85 * lr + 0.98 * rdy + 0.05 * reach + 0.02 * br + c[C.ry] + y * 0.6 + 0.36 * smooth(0, 0.2, snap);
      const oz = 0.12 * lr + 0.24 * rdy - sw - 0.32 * reach + c[C.rz] + 0.06 * run + 0.42 * smooth(0, 0.2, snap);
      const gx = lerp(ox, sx2, grab);
      const gy = lerp(oy, ny + 0.02, grab);
      const gz = lerp(oz, sz2, grab);
      const s2 = 1 - exp(-(grab > 0.9 ? 60 : 24) * dt);
      H2[0] += (gx - H2[0]) * s2;
      H2[1] += (gy - H2[1]) * s2;
      H2[2] += (gz - H2[2]) * s2;
      ik2(I, b.a1R, b.a2R, b.a3R, px + (H2[0] * cs + (H2[2] + fwd) * sn) * k, I.pos[1] + H2[1] * k, pz + (-H2[0] * sn + (H2[2] + fwd) * cs) * k, -0.95 * cs - 0.4 * sn, -0.15 + 0.6 * grab, 0.95 * sn - 0.4 * cs);
      aimTo(I, b.a3R, -10 + 45 * grab, -20 * lr - 40 * rdy - 55 * grab, 0);
      a.leaves.step(a, I, dt);
      I.pose();
      a.posed = true;
    },
  });

  // ---- 体を曲げながら後を追う節: 頭の向きの変化が、少しずつ遅れて尾へ伝わる ----
  class Trail {
    constructor(I, names, rate, lim) {
      this.b = ids(I, names);
      this.y = new Float32Array(this.b.length);
      this.rate = rate;
      this.lim = lim;
      this.on = false;
    }
    // f(i): 節 i に足す曲がり(度)
    step(I, dt, f, pit) {
      const n = this.b.length;
      if (!this.on) {
        this.on = true;
        this.y.fill(I.yaw);
      }
      let prev = I.yaw;
      for (let i = 0; i < n; i++) {
        let d = wrap(this.y[i] - prev);
        d = clamp(d * exp(-this.rate * dt), -this.lim, this.lim);
        this.y[i] = prev + d;
        prev = this.y[i];
        rot(I, this.b[i], d * 57.3 + f(i), pit ? pit(i) : 0, 0);
      }
    }
  }
  gfx.small.Trail = Trail;

  // ======== eel: 深みの追跡者。泳ぎのうねりは尾ほど大きく、進むほど速い ========
  const COIL = [22, 34, 12, -28, -42, -30, -12];
  kind('eel', {
    eyeY: 0.55,
    def: { hover: 0.5 },
    // coil: S字にたわむ  wave: うねりの大きさ  glow: 光の強さ  roll: 腹を上にする  sink: 沈む
    ch: ['y', 'z', 'pit', 'head', 'jaw', 'coil', 'wave', 'glow', 'roll', 'sink', 'fin', 'eye', 'shake'],
    clips: {
      windup: {
        dur: 0.45,
        hold: true,
        keys: {
          z: [[0, 0], [0.30, -0.34], [0.45, -0.40]],
          y: [[0, 0], [0.30, -0.05], [0.45, -0.08]],
          pit: [[0, 0], [0.25, -9], [0.45, -7]],
          head: [[0, 0], [0.2, 4], [0.45, -14]],
          jaw: [[0, 0], [0.22, 6], [0.45, 34]],
          coil: [[0, 0], [0.32, 1], [0.45, 1.12]],
          wave: [[0, 0], [0.3, -0.7], [0.45, -0.8]],
          glow: [[0, 0], [0.45, 1]],
          fin: [[0, 0], [0.3, 1], [0.45, 1]],
          eye: [[0, 0], [0.45, 1]],
        },
      },
      lunge: {
        dur: 0.28,
        fade: 0.03,
        hold: true,
        keys: {
          z: [[0, -0.36], [0.06, 0.12], [0.18, 0.20], [0.28, 0.10]],
          pit: [[0, -4], [0.08, 4], [0.28, 2]],
          head: [[0, -16], [0.12, -20], [0.19, 8], [0.28, 4]],
          jaw: [[0, 36], [0.12, 50], [0.175, -2], [0.22, 5], [0.28, 0]],
          coil: [[0, 1], [0.08, -0.22], [0.18, 0.06], [0.28, 0]],
          wave: [[0, -0.6], [0.1, 0.4], [0.28, 0.8]],
          glow: [[0, 1.2], [0.17, 1.5], [0.28, 0.4]],
          fin: [[0, 1], [0.06, -1], [0.28, -0.6]],
          eye: [[0, 1], [0.28, 0.6]],
        },
      },
      recover: {
        dur: 0.55,
        out: 0.2,
        keys: {
          z: [[0, 0.08], [0.55, 0]],
          head: [[0, 3], [0.2, -5], [0.55, 0]],
          jaw: [[0, 0], [0.10, 12], [0.18, 1], [0.30, 9], [0.40, 1], [0.55, 0]],
          shake: [[0, 1], [0.35, 0.6], [0.55, 0]],
          wave: [[0, 0.6], [0.55, 0]],
          glow: [[0, 0.3], [0.2, -0.5], [0.55, 0]],
          fin: [[0, -0.5], [0.15, 1], [0.55, 0]],
          eye: [[0, 0.3], [0.55, 0]],
        },
      },
      // 仲間の時の一噛み: ためから噛むまでを1つに
      bite: {
        dur: 0.62,
        fade: 0.04,
        keys: {
          z: [[0, 0], [0.14, -0.30], [0.24, 0.62], [0.34, 0.56], [0.62, 0]],
          head: [[0, 0], [0.14, -14], [0.24, -18], [0.29, 8], [0.62, 0]],
          jaw: [[0, 0], [0.14, 32], [0.23, 48], [0.28, -2], [0.62, 0]],
          coil: [[0, 0], [0.14, 0.9], [0.24, -0.2], [0.62, 0]],
          glow: [[0, 0], [0.14, 1], [0.28, 1.4], [0.62, 0]],
          fin: [[0, 0], [0.14, 1], [0.24, -1], [0.62, 0]],
        },
      },
      happy: {
        dur: 1.4,
        keys: {
          roll: [[0, 0], [0.2, 0], [1.0, 360], [1.4, 360]],
          y: [[0, 0], [0.5, 0.22], [1.1, 0.05], [1.4, 0]],
          jaw: [[0, 0], [0.4, 16], [1.0, 14], [1.4, 0]],
          glow: [[0, 0], [0.5, 1], [1.4, 0]],
          wave: [[0, 0], [0.4, 0.6], [1.4, 0]],
        },
      },
      // けいれんして光がまたたき、腹を上に、ゆっくり沈む
      death: {
        dur: 2.0,
        hold: true,
        fade: 0.04,
        keys: {
          jaw: [[0, 0], [0.10, 46], [0.40, 26], [0.6, 40], [1.2, 30], [2.0, 34]],
          head: [[0, 0], [0.10, -30], [0.40, 10], [0.65, -20], [1.3, -8], [2.0, -10]],
          coil: [[0, 0], [0.10, 1.1], [0.30, -0.8], [0.50, 0.7], [0.75, -0.25], [1.2, 0.30], [2.0, 0.34]],
          wave: [[0, 0], [0.5, -0.4], [0.9, -0.9], [2.0, -1]],
          glow: [[0, 1.5], [0.08, -0.6], [0.16, 1.2], [0.30, -0.8], [0.42, 0.6], [0.60, -0.7], [0.72, 0.1], [0.90, -1], [2.0, -1]],
          roll: [[0, 0], [0.4, 14], [1.1, 150], [1.5, 166], [2.0, 162]],
          y: [[0, 0], [0.12, 0.10], [0.5, 0], [2.0, 0]],
          sink: [[0, 0], [0.45, 0], [0.9, 0.34], [1.35, 0.88], [1.5, 1], [1.62, 0.96], [1.75, 1], [2.0, 1]],
          fin: [[0, 0], [0.1, 1], [0.6, 0.4], [1.3, 0.8], [2.0, 0.6]],
          eye: [[0, 1], [0.4, 0], [0.8, -1], [2.0, -1]],
        },
      },
    },
    init(a, I) {
      const M = I.model.id;
      a.b = {};
      for (const n of ['base', 'head', 'jaw', 'eyeL', 'eyeR', 'p1L', 'p2L', 'p1R', 'p2R', 's7']) a.b[n] = M[n];
      a.trail = new Trail(I, ['s1', 's2', 's3', 's4', 's5', 's6', 's7'], 9, 0.5);
      a.nu = [M.eyeL, M.eyeR].map(i => ({ i, x: 1, y: 1, z: 1 }));
      I.nu = a.nu;
      a.ph = a.seed * 9;
      a.run = 0;
      a.bank = new Spring(50, 9);
      a.dive = new Spring(60, 10);
      a.light = 1;
      a.amp = 1;
      a.finA = 0;
    },
    onHit(a, I, p) {
      a.flick = Math.min(1.4, (a.flick || 0) + p);
    },
    pose(a, I, dt) {
      const c = a.ch;
      const C = this.id;
      const t = a.t;
      const b = a.b;
      const dead = c[C.sink];
      a.flick = Math.max(0, (a.flick || 0) - dt * 2.6);
      const v = a.speed;
      const go = smooth(0.2, 2.5, v);
      a.ph += dt * (2.0 + 1.5 * a.alert + 2.2 * Math.min(v, 7)) * (1 - 0.6 * a.stun);
      a.amp = damp(a.amp, 0.55 + 0.25 * a.alert + 0.6 * go, 5, dt);
      const A = Math.max(0, a.amp * (1 + c[C.wave]));
      const ph = a.ph;
      const bank = a.bank.step(clamp(a.turn * -7 + a.side * -4, -34, 34), dt);
      const dive = a.dive.step(clamp(a.fwd * 1.2 + a.az * 0.35, -12, 14), dt);
      const coil = c[C.coil];
      const roll = c[C.roll];
      // 頭は体のうねりと逆へわずかに振れる
      const sway = 5.5 * A * sin(ph + 0.9);
      const bob = 0.05 * sin(t * 1.35 + a.seed * 6) + 0.02 * sin(t * 2.3);
      move(I, 0, 0.035 * A * sin(ph) + a.kick.x.x * 0.9, (bob + c[C.y]) * (1 - dead) - (a.o.hover + 0.235) * dead + a.kick.y.x * 0.4, c[C.z] + a.kick.z.x * 0.9);
      rot(I, b.base, sway - 13 * coil + 10 * a.kick.x.x, dive * (1 - dead) + c[C.pit] + 3 * sin(t * 1.1) * (1 - a.alert) - a.kick.z.x * 40, bank * (1 - dead) + roll + 5 * sin(t * 0.9 + 1) * (1 - go) * (1 - dead));
      a.trail.step(
        I,
        dt,
        i => {
          const k = 0.35 + 0.16 * i;
          return 17 * A * k * sin(ph - 0.5 - i * 0.82) + COIL[i] * coil + a.flick * 9 * sin(t * 31 - i);
        },
        i => -dive * 0.25 + 2.5 * sin(t * 1.2 - i * 0.6) + dead * (i < 3 ? 3 : -4)
      );
      const ly = clamp(a.lookYaw, -38, 38) * (1 - dead);
      const lp = clamp(a.lookPit, -22, 22) * (1 - dead);
      rot(I, b.head, ly * 0.7 - sway * 1.25 + 9 * coil * (roll ? 0 : 1) + 16 * c[C.shake] * sin(t * 33), lp * 0.8 - dive * 0.5 + c[C.head] - 10 * a.hurt, -bank * 0.4 * (1 - dead) + 14 * c[C.shake] * sin(t * 33 + 1));
      // 息: あごがゆっくり開閉する
      rot(I, b.jaw, 0, Math.max(-3, 3 + 3.5 * sin(t * 1.7) + 6 * a.alert + c[C.jaw] + 20 * a.hurt), 0);
      // ---- 胸びれ: 舵。止まっている時は扇いで浮き、突進では体に沿わせる ----
      a.finA = damp(a.finA, c[C.fin] - 0.55 * go, 14, dt);
      const fa = a.finA;
      const fl = (1 - go) * (1 - Math.abs(c[C.fin])) * (1 - dead);
      for (let n = 0; n < 2; n++) {
        const s = n ? -1 : 1;
        const w = sin(t * 3.1 + n * 0.5);
        const w2 = sin(t * 3.1 + n * 0.5 - 0.9);
        rot(I, n ? b.p1R : b.p1L, s * (22 * fa + 8 * w * fl), 16 * w * fl - 8 * dive * 0.2, s * (22 * fa + 20 * w * fl) + bank * 0.5);
        rot(I, n ? b.p2R : b.p2L, s * (10 * fa + 6 * w2 * fl), 14 * w2 * fl, s * (12 * fa + 24 * w2 * fl));
      }
      // ---- 光の点: 3組が順に光り、尾から頭へ走って見える。襲う前は速く、強い ----
      const g = c[C.glow];
      a.gp = (a.gp || 0) + dt * (3.2 + 4 * a.alert + 17 * clamp(g, 0, 1));
      const lv = Math.max(0, (0.32 + 0.38 * a.alert + 1.7 * Math.max(0, g)) * (1 + Math.min(0, g)) * (1 - 0.8 * a.flick * (0.5 + 0.5 * sin(t * 60))));
      for (let j = 0; j < 3; j++) {
        const m = 0.5 + 0.5 * sin(a.gp + j * 2.094);
        pulse(I, 9 + j, Math.max(0.02, lv * (0.22 + 1.5 * m * m)));
      }
      a.light = damp(a.light, lv, 14, dt);
      const e = clamp(1 + 0.4 * a.alert + 0.9 * c[C.eye], 0.03, 3) * (1 - 0.9 * a.lid * (1 - a.alert));
      pulse(I, 3, e);
      a.nu[0].y = a.nu[1].y = clamp(1 - 0.9 * a.lid * (1 - a.alert) + 0.12 * a.alert + Math.min(0, c[C.eye]) * 0.5, 0.06, 1.3);
      const S = I.softS;
      if (S) {
        const f = S.parts[0];
        f.opt[1] = 0.35 + 1.1 * a.light;
        f.wave[0] = 0.0035;
      }
    },
  });

  // ======== angler: 灯籠持ち ========
  kind('angler', {
    eyeY: 0.75,
    def: { hover: 0.35 },
    // rod: 竿を前へ振る(度)  puff: 腹のふくらみ  lamp: 灯の明るさ
    ch: ['y', 'z', 'pit', 'rol', 'jaw', 'rod', 'puff', 'lamp', 'motes', 'sink', 'eye', 'fin'],
    clips: {
      shoot: {
        dur: 0.6,
        fade: 0,
        out: 0.2,
        keys: {
          rod: [[0, -34], [0.05, 42], [0.13, 30], [0.25, -10], [0.40, 5], [0.6, 0]],
          lamp: [[0, 2.8], [0.05, 3.4], [0.12, -0.75], [0.40, -0.55], [0.6, 0]],
          motes: [[0, 1], [0.10, 1.4], [0.6, 0]],
          jaw: [[0, 4], [0.06, 30], [0.22, 24], [0.30, 0], [0.36, 5], [0.6, 0]],
          z: [[0, -0.10], [0.05, 0.10], [0.16, -0.20], [0.6, 0]],
          pit: [[0, -8], [0.05, 10], [0.18, -9], [0.6, 0]],
          puff: [[0, 0.16], [0.06, -0.10], [0.25, 0.05], [0.6, 0]],
          fin: [[0, 1], [0.08, -1], [0.3, 0.5], [0.6, 0]],
          eye: [[0, 0.4], [0.6, 0]],
        },
      },
      happy: {
        dur: 1.3,
        keys: {
          y: [[0, 0], [0.25, 0.20], [0.5, 0.02], [0.75, 0.18], [1.3, 0]],
          rol: [[0, 0], [0.25, 16], [0.6, -16], [0.95, 10], [1.3, 0]],
          rod: [[0, 0], [0.2, 24], [0.45, -18], [0.7, 24], [0.95, -14], [1.3, 0]],
          jaw: [[0, 0], [0.2, 18], [0.9, 16], [1.3, 0]],
          lamp: [[0, 0], [0.4, 1], [1.3, 0]],
          motes: [[0, 0], [0.4, 1], [1.3, 0]],
        },
      },
      // 灯が明滅して消え、息を吐いてしぼみ、横倒しに底へ着く。中の光だけが少し残る
      death: {
        dur: 1.9,
        hold: true,
        fade: 0.04,
        keys: {
          lamp: [[0, 3], [0.07, -0.8], [0.18, 1.5], [0.28, -0.8], [0.45, 0.6], [0.60, -0.9], [0.72, -0.4], [0.90, -1], [1.9, -1]],
          motes: [[0, 1.2], [0.5, 0.4], [1.2, -0.3], [1.9, -0.75]],
          rod: [[0, 0], [0.10, -46], [0.40, 26], [0.8, 34], [1.3, 58], [1.9, 62]],
          jaw: [[0, 0], [0.10, 38], [0.45, 30], [0.9, 14], [1.4, 30], [1.9, 28]],
          puff: [[0, 0.2], [0.12, 0.28], [0.6, -0.10], [1.4, -0.22], [1.9, -0.24]],
          pit: [[0, 0], [0.10, -24], [0.5, 8], [1.2, 12], [1.9, 9]],
          rol: [[0, 0], [0.5, 12], [1.25, 74], [1.45, 66], [1.6, 70], [1.9, 69]],
          y: [[0, 0], [0.12, 0.10], [0.5, 0], [1.9, 0]],
          sink: [[0, 0], [0.4, 0], [0.8, 0.36], [1.20, 0.92], [1.30, 1], [1.42, 0.95], [1.55, 1], [1.9, 1]],
          eye: [[0, 1], [0.4, 0], [0.8, -1], [1.9, -1]],
          fin: [[0, 1], [0.6, 0.2], [1.9, 0.6]],
        },
      },
    },
    init(a, I) {
      const M = I.model.id;
      a.b = {};
      for (const n of ['base', 'jaw', 'belly', 'core', 'eyeL', 'eyeR', 't1', 't2', 'i1', 'i2', 'i3', 'i4', 'bulb', 'p1L', 'p2L', 'p1R', 'p2R']) a.b[n] = M[n];
      a.eyes = [M.eyeL, M.eyeR].map(i => ({ i, x: 1, y: 1, z: 1 }));
      a.bag = { i: M.belly, x: 1, y: 1, z: 1 };
      I.nu = [...a.eyes, a.bag];
      a.trail = new Trail(I, ['t1', 't2'], 8, 0.5);
      a.ph = a.seed * 9;
      // 竿は2本のばね: 前後と左右。根もとより先が遅れる
      a.rx = [new Spring(130, 7), new Spring(90, 5)];
      a.rz = [new Spring(130, 7), new Spring(90, 5)];
      a.bank = new Spring(45, 8);
      a.dive = new Spring(50, 8);
      a.jig = new Spring(120, 6);
      a.charge = 0;
      a.chargeTo = 0;
      a.lampK = 1;
      a.light = 1;
    },
    onHit(a, I, p) {
      a.flick = Math.min(1.4, (a.flick || 0) + p);
      a.jig.v += 3.2 * p;
    },
    pose(a, I, dt) {
      const c = a.ch;
      const C = this.id;
      const t = a.t;
      const b = a.b;
      const dead = c[C.sink];
      const live = 1 - dead;
      a.charge = damp(a.charge, a.chargeTo, a.chargeTo > a.charge ? 9 : 14, dt);
      const q = a.charge;
      a.flick = Math.max(0, (a.flick || 0) - dt * 2.4);
      const v = a.speed;
      const go = smooth(0.2, 2.4, v);
      const back = a.fwd < -0.4 ? 1 : 0;
      a.ph += dt * (3.0 + 2.6 * Math.min(v, 5));
      const ph = a.ph;
      const bank = a.bank.step(clamp(a.turn * -5 + a.side * -5, -28, 28), dt);
      const dive = a.dive.step(clamp(a.fwd * 3 + a.az * 0.6, -18, 18), dt);
      const bob = 0.055 * sin(t * 1.5 + a.seed * 5) + 0.02 * sin(t * 2.7);
      const wag = (0.45 + 0.75 * go) * (1 - 0.5 * q) * live;
      const shake = (q > 0.55 ? (q - 0.55) * 0.045 : 0) * sin(t * 61) + a.flick * 0.02 * sin(t * 47);
      move(I, 0, shake + a.kick.x.x * 0.9, (bob + c[C.y] + 0.05 * q) * live - (a.o.hover + 0.225) * dead + a.kick.y.x * 0.5, c[C.z] - 0.12 * q + a.kick.z.x * 0.9);
      const ly = clamp(a.lookYaw, -26, 26) * live;
      rot(I, b.base, ly * 0.8 + 5 * wag * sin(ph + 2.4), dive * live + clamp(a.lookPit, -16, 16) * 0.6 * live + c[C.pit] - 9 * q + 2.5 * sin(t * 1.3) - a.kick.z.x * 45, bank * live + c[C.rol] + 4 * sin(t * 0.8) * live + a.kick.x.x * 40);
      a.trail.step(
        I,
        dt,
        i => (i ? 24 : 15) * wag * sin(ph - i * 1.1),
        i => 3 * sin(t * 1.4 - i)
      );
      // ---- あごと腹 ----
      const br = sin(t * 1.9);
      rot(I, b.jaw, 0, Math.max(-6, 2.5 + 3.5 * br + 3 * a.alert - 5 * q + c[C.jaw] + 16 * a.hurt), 0);
      const j = a.jig.step(0, dt);
      const pf = 1 + c[C.puff] + 0.14 * q + 0.030 * br;
      a.bag.x = pf + j * 0.10;
      a.bag.y = pf - j * 0.16;
      a.bag.z = pf + j * 0.08;
      rot(I, b.core, 18 * sin(t * 0.9), 16 * sin(t * 1.2) + j * 60, 20 * sin(t * 0.7 + 1));
      move(I, b.core, 0.015 * sin(t * 1.1), 0.015 * sin(t * 1.6) + j * 0.05, 0);
      I.bs[b.core] = 1 + 0.05 * sin(t * 4.3) + 0.12 * q;
      // ---- 竿: 泳ぎの加速・首の振りで遅れてしなる ----
      const px = clamp(-a.az * 1.3 - a.fwd * 2.2 + a.kick.z.x * -120, -40, 40);
      const pz = clamp(a.ax * 1.3 + a.side * 2.2 + a.turn * 5 + a.kick.x.x * 120, -40, 40);
      const x0 = a.rx[0].step(px, dt);
      const z0 = a.rz[0].step(pz, dt);
      const x1 = a.rx[1].step(x0 * 1.3 - 20 * q + c[C.rod] * 0.5, dt);
      const z1 = a.rz[1].step(z0 * 1.3, dt);
      const rd = c[C.rod] - 24 * q;
      const L = [b.i1, b.i2, b.i3, b.i4];
      for (let i = 0; i < 4; i++) {
        const k = i < 1 ? 0.4 : i < 2 ? 0.7 : 1;
        rot(I, L[i], z1 * 0.12 * k, (i < 2 ? x0 : x1) * 0.34 * k + rd * (i < 2 ? 0.36 : 0.26) + 3.5 * sin(t * 1.6 - i * 0.7) * live, (i < 2 ? z0 : z1) * 0.34 * k + 3.5 * sin(t * 1.15 - i * 0.6) * live);
      }
      // 灯はいつも真下へ下がろうとする
      rot(I, b.bulb, 0, -(x1 * 0.6 + rd * 0.9) + 8 * sin(t * 2.2), -z1 * 0.6 + 7 * sin(t * 1.8));
      // ---- ひれ: 小さなひれをせわしなく漕ぐ。後ずさりでは逆に回す ----
      const ps = t * (6 + 5 * go + 4 * q) * (back ? -1 : 1);
      for (let n = 0; n < 2; n++) {
        const s = n ? -1 : 1;
        const w = sin(ps + n * 0.6);
        const w2 = sin(ps + n * 0.6 - 1);
        const f = c[C.fin];
        rot(I, n ? b.p1R : b.p1L, s * (20 * w * live + 20 * f), 12 * cos(ps + n * 0.6) * live, s * (18 * f - 10 * live) + bank * 0.4);
        rot(I, n ? b.p2R : b.p2L, s * 22 * w2 * live, 10 * w2 * live, s * 10 * f);
      }
      // ---- 光 ----
      const lamp = Math.max(0, (0.72 + 0.28 * a.alert + 0.07 * sin(t * 7.3) + 2.0 * q * q + Math.max(0, c[C.lamp])) * (1 + Math.min(0, c[C.lamp])) * (1 - 0.8 * a.flick * (0.5 + 0.5 * sin(t * 53))));
      a.lampK = damp(a.lampK, lamp, 30, dt);
      pulse(I, 5, Math.max(0.03, a.lampK));
      const mo = Math.max(0.02, (0.7 + 0.5 * q + Math.max(0, c[C.motes])) * (1 + Math.min(0, c[C.motes])) * (0.85 + 0.25 * sin(t * 2.6)));
      pulse(I, 8, mo);
      pulse(I, 9, Math.max(0.02, (0.55 + 0.35 * a.alert + 1.2 * q * (0.5 + 0.5 * sin(t * 24)) + 0.3 * sin(t * 1.9)) * Math.max(0.03, 1 + Math.min(0, c[C.eye]))));
      pulse(I, 3, clamp(1 + 0.3 * a.alert + 0.8 * q + c[C.eye], 0.03, 3));
      for (const n of a.eyes) n.y = clamp(1 - 0.9 * a.lid + 0.10 * q + Math.min(0, c[C.eye]) * 0.55, 0.06, 1.3);
      a.light = a.lampK;
      const S = I.softS;
      if (S) for (const p of S.parts) if (p.name === 'belly' || p.kind === 'jelly') p.opt[1] = 0.55 * mo;
    },
  });
})();
