'use strict';
// 大型の敵の動き: 大蛇(Serpent)・竜(Dragon)・深潭の主(Kraken)・触手(Tentacle)。
// 人や四つ足のリグとは骨組みが違うので、どれも骨の「世界での位置と向き」(I.wp / I.wq / I.ws)を直接書く。
// 長い体は、頭が通った跡(点列)の上に骨を並べる。だから角を切らず、足も腹も滑らない。
// 使い方: G.gfx.anim.attach(I) がモデルの meta.rig を見て、ここの動きを選ぶ。
(function () {
  const G = window.G = window.G || {};
  const gfx = G.gfx = G.gfx || {};
  if (!gfx.anim || !gfx.anim.util) return; // 3Dの土台より先に読まれたときは、何もしない
  const { clamp, lerp, smooth, damp, qmul, qrot, qeuler, qbasis, qnlerp } = gfx.anim.util;
  const { sin, cos, abs, sqrt, atan2, hypot, min, max, PI, exp, floor, ceil } = Math;
  const TAU = PI * 2;
  const D = PI / 180;

  // ======== 共通の道具 ========
  const wrap = a => a - TAU * Math.round(a / TAU);
  const dampA = (a, b, k, dt) => a + wrap(b - a) * (1 - exp(-k * dt));
  const pulse = (a, b, c, d, x) => smooth(a, b, x) * (1 - smooth(c, d, x)); // a→b で上がり c→d で下がる
  const v1 = new Float32Array(3);
  const v2 = new Float32Array(3);
  const v3 = new Float32Array(3);
  const q1 = new Float32Array(4);
  const q2 = new Float32Array(4);
  const Z4 = new Float32Array([0, 0, 0, 1]);

  // ばね付きの制御値。T に目標を書くと V が追う。w は速さ(大きいほど鋭い)、z は減衰(1 で行き過ぎない)
  class Channels {
    constructor(names) {
      this.id = {};
      names.forEach((n, i) => { this.id[n] = i; });
      this.n = names.length;
      this.V = new Float32Array(this.n);
      this.W = new Float32Array(this.n);
      this.T = new Float32Array(this.n);
    }

    snap() {
      this.V.set(this.T);
      this.W.fill(0);
    }

    step(dt, w, z) {
      const { V, W, T } = this;
      const m = max(1, ceil(dt * w / 0.35));
      const h = dt / m;
      for (let s = 0; s < m; s++) {
        for (let i = 0; i < this.n; i++) {
          W[i] += (w * w * (T[i] - V[i]) - 2 * z * w * W[i]) * h;
          V[i] += W[i] * h;
        }
      }
    }
  }

  // 親の世界姿勢と、自分のローカル姿勢(I.q / I.t)から世界姿勢を出す
  function fk(I, i) {
    const M = I.model;
    const p = M.parent[i];
    const i3 = i * 3;
    const p3 = p * 3;
    const s = I.ws[p];
    qrot(v3, 0, I.wq, p * 4, (M.off[i3] + I.t[i3]) * s, (M.off[i3 + 1] + I.t[i3 + 1]) * s, (M.off[i3 + 2] + I.t[i3 + 2]) * s);
    I.wp[i3] = I.wp[p3] + v3[0];
    I.wp[i3 + 1] = I.wp[p3 + 1] + v3[1];
    I.wp[i3 + 2] = I.wp[p3 + 2] + v3[2];
    qmul(I.wq, i * 4, I.wq, p * 4, I.q, i * 4);
    I.ws[i] = s * I.bs[i];
  }
  function put(I, i, x, y, z, q, s) {
    I.wp[i * 3] = x;
    I.wp[i * 3 + 1] = y;
    I.wp[i * 3 + 2] = z;
    I.wq[i * 4] = q[0];
    I.wq[i * 4 + 1] = q[1];
    I.wq[i * 4 + 2] = q[2];
    I.wq[i * 4 + 3] = q[3];
    I.ws[i] = s;
  }
  // 前 z・左 x(おおよそ)から向きを作る。x は z に直交させる
  function face(out, xx, xy, xz, zx, zy, zz) {
    let l = 1 / (hypot(zx, zy, zz) || 1);
    zx *= l;
    zy *= l;
    zz *= l;
    const d = xx * zx + xy * zy + xz * zz;
    xx -= zx * d;
    xy -= zy * d;
    xz -= zz * d;
    l = 1 / (hypot(xx, xy, xz) || 1);
    xx *= l;
    xy *= l;
    xz *= l;
    qbasis(out, 0, xx, xy, xz, zy * xz - zz * xy, zz * xx - zx * xz, zx * xy - zy * xx, zx, zy, zz);
  }
  // 土ぼこり・水しぶき。当たり判定には関わらない見た目だけの粒
  function dust(x, z, color, n, speed) {
    if (G.fx && G.fx.burst && G.world && G.world.zone) G.fx.burst(x * 20, z * 20, color, n, speed);
  }

  // 全員に共通の窓口(actors.js と確認ページが使う)
  class Base {
    constructor(I) {
      this.I = I;
      this.time = Math.random() * 20;
      this.look = null; // [x, y, z] 見つめる相手
      this.ground = null; // (x, z) => 地面の高さ
      this.act = null;
      this.layers = [];
      this.talking = false;
      this.C = null;
      I.anim = this;
      I.setClip = (n, o) => this.play(n, o);
    }

    // 見た目の体の位置(ex, ez)。ゲームの敵は主人公と重なれるが、巨体が重なると中に埋もれて何も見えない。
    // そこで、主人公から r(m)より内へは入らず、押し返されたぶんだけずらして描く。離れれば元の座標に戻る
    stand(r, dt) {
      const x = this.I.pos[0];
      const z = this.I.pos[2];
      const p = G.player;
      const k = exp(-7 * dt);
      let ox = (this.ox || 0) * k;
      let oz = (this.oz || 0) * k;
      if (p && !p.dead && gfx.scene && gfx.scene.on) {
        let dx = x + ox - p.x / 20;
        let dz = z + oz - p.y / 20;
        let l = hypot(dx, dz);
        if (l < r) {
          if (l < 0.02) {
            dx = -sin(this.yaw);
            dz = -cos(this.yaw);
            l = 1;
          }
          // 敵の座標が主人公の向こう側へ抜けたら、体は脇を回り込む
          const w = hypot(ox, oz) > r * 1.15 ? 6 * dt : 0;
          const nx = (dx * cos(w) - dz * sin(w)) / l;
          const nz = (dx * sin(w) + dz * cos(w)) / l;
          const q = l + (r - l) * (1 - exp(-22 * dt));
          ox += nx * q - dx;
          oz += nz * q - dz;
        }
      }
      this.ox = ox;
      this.oz = oz;
      this.ex = x + ox;
      this.ez = z + oz;
    }

    // 地点(x, z)から体の表面までの水平距離(m)。bones[k] を太さ radii[k] の球と見なす
    gapTo(x, z, bones, radii) {
      const w = this.I.wp;
      let g = 1e9;
      for (let k = 0; k < bones.length; k++) {
        const o = bones[k] * 3;
        g = min(g, hypot(w[o] - x, w[o + 2] - z) - radii[k]);
      }
      return max(0, g);
    }

    gy(x, z) {
      if (this.ground) return this.ground(x, z);
      const W = gfx.world;
      return W && W.ready && W.standAt ? W.standAt(x, z) : this.I.pos[1];
    }

    play(name, o) {
      if (!this.acts[name]) return null;
      this.act = { name, t: 0, dur: (o && o.dur) || this.acts[name], ev: 0, hold: !!(o && o.hold), onEnd: o && o.onEnd };
      return this.act;
    }

    stop() { this.act = null; }
    playing(n) { return !!this.act && this.act.name === n; }
    list() { return ['idle', ...Object.keys(this.acts)]; }

    demo(n) {
      this.stop();
      if (n !== 'idle') this.play(n, { onEnd: () => setTimeout(() => this.demo(n), 700) });
    }

    // 動作の時計を進める。返り値は 0..1 の進み具合(動作なしは -1)
    tick(dt) {
      const a = this.act;
      if (!a) return -1;
      a.t += dt;
      if (a.t >= a.dur && !a.hold) {
        this.act = null;
        if (a.onEnd) a.onEnd();
        return -1;
      }
      return min(1, a.t / a.dur);
    }

    // 進み具合が at を越えた瞬間に1回だけ true
    once(at, p, bit) {
      const a = this.act;
      if (!a || p < at || a.ev & bit) return false;
      a.ev |= bit;
      return true;
    }
  }

  // ======== 大蛇 ========
  // 数値は m と度。calm: ふだん / fight: 戦い / rear: 鎌首を引いた高さ
  const SNAKES = {
    giant: { neck: 4.3, calm: 0.80, fight: 1.75, rear: 2.75, roar: 3.05, low: 0.78, back: 1.5, reach: 0.75, bend: 1.15, near: 1.7, turn: 3.6, wave: 5.4, amp: 0.36, coil: 1.35, sweep: 5.2, teleport: 3.4, tongue: 1, dust: '#8a7a55', heavy: 1 },
    bog: { neck: 1.15, calm: 0.17, fight: 0.62, rear: 0.86, roar: 0.90, low: 0.24, back: 0.42, reach: 0.30, bend: 0.24, near: 1.0, turn: 8, wave: 1.45, amp: 0.13, coil: 0.40, sweep: 1.6, teleport: 2.2, tongue: 1, dust: '#5a5238', heavy: 0 },
  };

  class Serpent extends Base {
    constructor(I, o) {
      super(I);
      const M = I.model;
      const m = M.meta.serpent;
      this.o = SNAKES[m.style || 'giant'];
      this.acts = { roar: 1.9, windup: 0.45, lunge: 0.28, recover: 0.55, tell: 0.6, sweep: 0.7, stun: 1.2, down: 2.5, death: 3.0 };
      this.u = I.scale * (M.meta.bake || 1); // 実寸 1m が世界で何 m か
      this.n = m.n;
      this.st = m.step * this.u;
      this.len = this.n * this.st;
      this.rad = Float32Array.from(m.r, v => v * this.u);
      this.wid = Float32Array.from(m.w, v => v * this.u);
      this.open = m.open;
      this.b = Int16Array.from({ length: this.n }, (_, i) => M.id['b' + i]);
      this.hb = this.b; // 攻撃が届くかを見る骨と、その太さ
      this.hr = this.rad;
      const id = n => (M.id[n] === undefined ? -1 : M.id[n]);
      this.head = id('head');
      this.jaw = id('jaw');
      this.pouch = id('pouch');
      this.tongue = [id('tongue1'), id('tongue2'), id('tongue3')].filter(i => i >= 0);
      this.rest = [id('eyeL'), id('eyeR')].filter(i => i >= 0);
      this.frill = [id('frillL'), id('frillR')];
      this.fan = 0; // 威嚇の扇の開き 0..1
      this.ds = this.st * 0.34;
      this.m = ceil(this.len * 1.3 / this.ds);
      this.tx = new Float32Array(this.m);
      this.tz = new Float32Array(this.m);
      const N = this.n;
      this.px = new Float32Array(N);
      this.py = new Float32Array(N);
      this.pz = new Float32Array(N);
      this.base = new Float32Array(N);
      this.lift = new Float32Array(N);
      this.want = new Float32Array(N);
      this.NC = 33;
      this.cx = new Float32Array(this.NC);
      this.cy = new Float32Array(this.NC);
      this.cz = new Float32Array(this.NC);
      this.cs = new Float32Array(this.NC);
      this.c = new Channels(['rise', 'fwd', 'side', 'coil', 'hp', 'hy', 'hr', 'jaw', 'roll', 'tail', 'out']);
      this.K = this.c.id;
      this.S = Math.random() * 9;
      this.speed = 0;
      this.fight = 0;
      this.mood = 'calm'; // actors 側が 'fight' にする
      this.shiver = 0;
      this.flick = 1;
      this.bulge = -9;
      this.yaw = I.yaw;
      this.fresh = true;
      this.wk = 5;
      this.spin = 0;
      this.dirS = I.uid & 1 ? 1 : -1; // 尾を振る向き。毎回入れ替わる
      this.con = this.o.neck * this.u * 0.9;
      void o;
    }

    // とぐろを巻いた姿から始める
    reset() {
      const I = this.I;
      const R = this.o.coil * this.u;
      this.yaw = I.yaw;
      this.lx = this.hx = I.pos[0];
      this.lz = this.hz = I.pos[2];
      const fx = sin(this.yaw);
      const fz = cos(this.yaw);
      this.dx = fx;
      this.dz = fz;
      const sd = I.uid & 1 ? 1 : -1;
      const ox = this.lx - fx * 0.7 * R + fz * R * sd;
      const oz = this.lz - fz * 0.7 * R - fx * R * sd;
      for (let i = 0; i < this.m; i++) {
        const s = i * this.ds;
        const t = max(0, s - 0.7 * R) / R;
        const k = R * (1 + 0.05 * t);
        const w = s < 0.7 * R ? s - 0.7 * R : 0;
        this.tx[i] = ox - fz * sd * cos(t) * k - fx * sin(t) * k - fx * w;
        this.tz[i] = oz + fx * sd * cos(t) * k - fz * sin(t) * k - fz * w;
      }
      this.rem = 0;
      this.hd = this.yaw;
      this.targets(0);
      this.c.snap();
      this.fresh = false;
    }

    hit(angle, power) {
      const a = wrap(PI / 2 - angle - this.yaw);
      const W = this.c.W;
      const k = (power || 1) * (this.o.heavy ? 0.55 : 1);
      W[this.K.hy] += -sin(a) * 260 * k;
      W[this.K.hp] += cos(a) * -170 * k;
      W[this.K.rise] -= 1.6 * k * this.u;
      this.shiver = min(1, this.shiver + 0.6 * k);
    }

    update(dt) {
      const I = this.I;
      dt = min(dt, 0.12);
      this.time += dt;
      if (this.fresh) this.reset();
      this.move(dt);
      this.targets(dt);
      this.relax(dt);
      if (this.spin > 0) this.whirl(dt);
      this.neck();
      this.place(dt);
      this.faceBones(dt);
      void I;
    }

    // 頭の動いた跡を点列に足す。跡そのものを左右に波打たせるので、体は地面に対して滑らない
    move(dt) {
      const I = this.I;
      this.stand(this.o.near * this.u, dt);
      const x = this.ex;
      const z = this.ez;
      const dx = x - this.lx;
      const dz = z - this.lz;
      let d = hypot(dx, dz);
      this.lx = x;
      this.lz = z;
      if (d > this.o.teleport * this.u) { // 瞬間移動: 跡ごと運ぶ
        for (let i = 0; i < this.m; i++) {
          this.tx[i] += dx;
          this.tz[i] += dz;
        }
        d = 0;
      }
      if (d > 1e-5) {
        const k = min(1, d / (0.45 * this.u));
        this.dx += (dx / d - this.dx) * k;
        this.dz += (dz / d - this.dz) * k;
        const l = 1 / (hypot(this.dx, this.dz) || 1);
        this.dx *= l;
        this.dz *= l;
      }
      if (dt > 0) this.speed = damp(this.speed, d / dt, 10, dt);
      this.S += d;
      const a = this.o.amp * this.u * smooth(0.2, 1.6, this.speed / this.u) * (1 - smooth(6, 11, this.speed / this.u));
      this.wa = damp(this.wa || 0, a, 5, dt);
      const w = this.wa * sin(this.S / (this.o.wave * this.u) * TAU);
      this.hx = x + this.dz * w;
      this.hz = z - this.dx * w;
      const { tx, tz, ds } = this;
      let ex = this.hx - tx[0];
      let ez = this.hz - tz[0];
      let e = hypot(ex, ez);
      let guard = 0;
      while (e >= ds && guard++ < 60) {
        const nx = tx[0] + ex / e * ds;
        const nz = tz[0] + ez / e * ds;
        tx.copyWithin(1, 0, this.m - 1);
        tz.copyWithin(1, 0, this.m - 1);
        tx[0] = nx;
        tz[0] = nz;
        ex = this.hx - nx;
        ez = this.hz - nz;
        e = hypot(ex, ez);
      }
      this.rem = e;
      const f = I.yaw;
      this.yaw = dampA(this.yaw, f, this.act && this.act.name === 'lunge' ? 20 : 9, dt);
    }

    // 太い胴は急に折れない。頭の側から順に、前の節との角度が限度を越えた点だけを動かす。
    // 来た道をそのまま引き返しても、体は脇へふくらんで U の字に回り込む(折り重なって裏返らない)
    relax(dt) {
      const { tx, tz, m, ds } = this;
      const lim = ds / (this.o.bend * this.u);
      const e = wrap(this.yaw - this.hd);
      // 真後ろを向くときは、いつも同じ側へ回る
      const t = abs(e) > 2.7 ? this.dirS * abs(e) : e;
      this.hd += clamp(t * 6, -this.o.turn, this.o.turn) * dt;
      let ax = this.hx;
      let az = this.hz;
      let an = this.hd + PI;
      let l = this.rem = min(ds, hypot(ax - tx[0], az - tz[0]));
      for (let i = 0; i < m; i++) {
        const x = tx[i] - ax;
        const z = tz[i] - az;
        const d = hypot(x, z);
        if (d > 1e-5) {
          const w = wrap(atan2(x, z) - an);
          const k = i ? lim : lim * 3;
          an += abs(w) > 2.9 ? this.dirS * k : clamp(w, -k, k);
        }
        ax += sin(an) * l;
        az += cos(an) * l;
        tx[i] = ax;
        tz[i] = az;
        l = ds;
      }
    }

    sweep() {
      this.dirS = this.dirS > 0 ? -1 : 1;
      this.play('sweep');
    }

    // 尾薙ぎ: 跡の後ろ半分を頭のまわりに振り回す。跡に書き戻すので、終わったあとも姿がつながる
    whirl(dt) {
      const { tx, tz, m, ds } = this;
      const R = this.o.sweep * this.u;
      const c0 = this.con + 0.4 * this.u;
      for (let i = 0; i < m; i++) {
        const s = i * ds;
        const g = smooth(c0, c0 + 0.22 * this.len, s) * (1 - 0.30 * smooth(0.55 * this.len, this.len, s));
        if (g <= 0) continue;
        const a = this.spin * this.dirS * g * dt;
        const x = tx[i] - this.hx;
        const z = tz[i] - this.hz;
        const ca = cos(a);
        const sa = sin(a);
        let nx = x * ca - z * sa;
        let nz = x * sa + z * ca;
        const l = hypot(nx, nz);
        if (l > R) {
          const k = lerp(1, R / l, min(1, dt * 14));
          nx *= k;
          nz *= k;
        }
        tx[i] = this.hx + nx;
        tz[i] = this.hz + nz;
      }
    }

    at(d, out) {
      const { tx, tz, m, ds } = this;
      if (d <= this.rem) {
        const t = this.rem > 1e-6 ? max(0, d) / this.rem : 0;
        out[0] = lerp(this.hx, tx[0], t);
        out[1] = lerp(this.hz, tz[0], t);
        return;
      }
      const q = min((d - this.rem) / ds, m - 1.001);
      const i = q | 0;
      const f = q - i;
      out[0] = tx[i] + (tx[i + 1] - tx[i]) * f;
      out[1] = tz[i] + (tz[i + 1] - tz[i]) * f;
    }

    // 動作ごとの目標
    targets(dt) {
      const { o, u, K } = this;
      const T = this.c.T;
      const t = this.time;
      const p = this.tick(dt);
      const a = this.act;
      const name = a ? a.name : '';
      const want = this.mood === 'fight' || name === 'roar' ? 1 : 0;
      this.fight = damp(this.fight, want, 3, dt);
      const f = this.fight;
      // 相手の方を見る角度
      let ly = 0;
      let lp = 0;
      if (this.look) {
        const dx = this.look[0] - this.I.pos[0];
        const dz = this.look[2] - this.I.pos[2];
        ly = clamp(wrap(atan2(dx, dz) - this.yaw) / D, -55, 55);
        lp = clamp(atan2(this.c.V[K.rise] - 1.2 * u, max(0.6 * u, hypot(dx, dz))) / D, -10, 38);
      }
      const br = sin(t * 1.5);
      T[K.rise] = lerp(o.calm, o.fight, f) * u + br * 0.05 * u + f * 0.10 * u * sin(t * 1.05);
      T[K.fwd] = lerp(0.25, -0.15, f) * u * (o.neck / 4.3) + 0.10 * u * f * sin(t * 0.8 + 1);
      T[K.side] = f * 0.22 * u * (o.neck / 4.3) * sin(t * 0.93);
      T[K.coil] = lerp(0.1, 0.75, f);
      T[K.hp] = lerp(6, 8 + lp * 0.75, f) + br * 1.5;
      T[K.hy] = lerp(16 * sin(t * 0.55), ly, f);
      T[K.hr] = f * 5 * sin(t * 0.93 + 0.6);
      T[K.jaw] = 1.5 + f * (4 + 2.5 * sin(t * 1.5 + 0.5));
      T[K.roll] = 0;
      T[K.tail] = 0;
      T[K.out] = 0;
      const ti = this.tired || 0; // 残りわずか: 鎌首が下がり、口を開けて荒い息をする
      if (ti > 0.01) {
        const h = 0.5 + 0.5 * sin(t * 3.6);
        T[K.rise] *= 1 - ti * (0.34 + 0.07 * h);
        T[K.hp] += ti * (10 + 7 * h);
        T[K.hr] += ti * 13 * sin(t * 1.3);
        T[K.side] += ti * 0.3 * u * (o.neck / 4.3) * sin(t * 1.3);
        T[K.jaw] += ti * (14 + 16 * h);
      }
      let w = 5;
      let z = 0.9;
      this.spin = 0;
      if (name === 'windup') { // 鎌首を引いて口を開く
        const k = smooth(0, 0.75, p);
        T[K.rise] = lerp(T[K.rise], o.rear * u, k);
        T[K.fwd] = -o.back * u * k;
        T[K.side] *= 0.3;
        T[K.coil] = 1;
        T[K.hp] = lerp(T[K.hp], 20, k);
        T[K.hy] = 0;
        T[K.jaw] = 8 + 66 * smooth(0.45, 0.95, p);
        w = 13;
        z = 0.85;
      } else if (name === 'lunge') { // 噛みつき
        T[K.rise] = o.low * u;
        T[K.fwd] = o.reach * u;
        T[K.side] = 0;
        T[K.coil] = 0;
        T[K.hp] = lerp(12, -6, p);
        T[K.hy] = 0;
        T[K.hr] = 14;
        T[K.jaw] = p < 0.72 ? 82 : 2;
        w = p < 0.72 ? 26 : 45;
        z = 0.8;
        if (o.heavy && this.once(0.72, p, 1)) dust(this.hx + sin(this.yaw) * 1.4 * u, this.hz + cos(this.yaw) * 1.4 * u, o.dust, 14, 150);
      } else if (name === 'recover') { // 勢いを殺し、頭を低く振ってから起こす
        const k = smooth(0.45, 1, p);
        T[K.rise] = lerp(o.low * 0.95, o.fight * 0.8, k) * u;
        T[K.fwd] = lerp(o.reach * 0.8, 0, k) * u;
        T[K.coil] = 0.3 * k;
        T[K.hp] = lerp(16, 8, k);
        T[K.hy] = 16 * sin(p * 9) * (1 - p);
        T[K.hr] = -10 * sin(p * 7) * (1 - p);
        T[K.jaw] = 4 + 14 * pulse(0.25, 0.4, 0.6, 0.9, p);
        w = 9;
      } else if (name === 'roar') { // 高く伸び上がって吠える
        const k = pulse(0.02, 0.30, 0.86, 1, p);
        const r = pulse(0.24, 0.34, 0.80, 0.94, p);
        T[K.rise] = lerp(T[K.rise], o.roar * u, k);
        T[K.fwd] = lerp(T[K.fwd], -0.35 * o.back * u, k);
        T[K.coil] = lerp(T[K.coil], 0.9, k);
        T[K.hp] = lerp(12, -24, r) + r * 2.5 * sin(t * 47);
        T[K.hy] = r * (9 * sin(t * 5.2) + 2 * sin(t * 41));
        T[K.hr] = r * 6 * sin(t * 4.1);
        T[K.jaw] = 4 + 78 * r + 4 * r * sin(t * 38);
        T[K.out] = r;
        T[K.tail] = r * 0.6;
        w = 9;
        this.shiver = max(this.shiver, r * 0.35);
        if (o.heavy && this.once(0.32, p, 1)) dust(this.hx, this.hz, o.dust, 18, 170);
      } else if (name === 'tell') { // 尾を高く上げて震わせる(尾薙ぎの前ぶれ)
        T[K.tail] = 1;
        T[K.rise] *= 0.85;
        T[K.jaw] = 18;
        w = 8;
      } else if (name === 'sweep') {
        T[K.tail] = 0.30 * (1 - p);
        T[K.rise] = o.fight * 0.62 * u;
        T[K.fwd] = -0.2 * u;
        T[K.hp] = 14;
        T[K.hy] = -this.dirS * 40 * sin(p * PI);
        T[K.hr] = this.dirS * 16 * sin(p * PI);
        T[K.jaw] = 42 * (1 - p);
        this.spin = 9.5 * smooth(0, 0.14, p) * (1 - smooth(0.55, 1, p));
        w = 12;
        if (o.heavy && this.once(0.15, p, 1)) this.ringDust();
        if (o.heavy && this.once(0.45, p, 2)) this.ringDust();
      } else if (name === 'stun') {
        T[K.rise] = o.low * u;
        T[K.fwd] = 0.2 * u;
        T[K.hp] = 24;
        T[K.hy] = 14 * sin(t * 2.4);
        T[K.hr] = 16 * sin(t * 2.4 + 1);
        T[K.jaw] = 22;
      } else if (name === 'down') { // 崩れる: 横ざまに頭を打ちつけ、もがき、起き上がる
        const f = smooth(0, 0.10, p) * (1 - smooth(0.80, 0.97, p));
        const th = pulse(0.16, 0.24, 0.66, 0.78, p);
        const s = this.I.uid & 1 ? 1 : -1;
        T[K.rise] = lerp(o.fight, o.low * 0.55, f) * u + 0.16 * u * th * max(0, sin(t * 6.1));
        T[K.fwd] = lerp(-0.1, o.reach * 1.1, f) * u;
        T[K.side] = s * (0.2 * f + 0.05 * th * sin(t * 4.3)) * o.neck * u;
        T[K.coil] = 1 - 0.7 * f;
        T[K.hp] = 10;
        T[K.hy] = s * (26 * f + 12 * th * sin(t * 4.3));
        T[K.hr] = -s * (52 * f + 14 * th * sin(t * 5.2));
        T[K.jaw] = 8 + 34 * f + 14 * th * sin(t * 7);
        T[K.out] = f;
        T[K.tail] = 0.55 * th * max(0, sin(t * 7.3));
        w = p < 0.16 ? 15 : 8;
        z = 0.62;
        this.shiver = max(this.shiver, 0.5 * th);
        if (this.once(0.09, p, 1)) dust(this.hx + sin(this.yaw) * u, this.hz + cos(this.yaw) * u, o.dust, 22, 190);
      } else if (name === 'death') this.dying(p, T, K, t);
      if (name === 'death') {
        w = p < 0.42 ? 7 : 11;
        z = p < 0.42 ? 0.7 : 0.55;
      }
      this.wk = dt > 0 ? lerp(this.wk, w, 1 - exp(-30 * dt)) : w;
      this.c.step(dt, this.wk, z);
      this.shiver = damp(this.shiver, 0, 5, dt);
    }

    ringDust() {
      const R = this.o.sweep * this.u;
      for (let i = 0; i < 6; i++) {
        const a = i / 6 * TAU + this.time;
        dust(this.hx + cos(a) * R * 0.8, this.hz + sin(a) * R * 0.8, this.o.dust, 3, 90);
      }
    }

    // 断末魔: 高く伸び上がり、横ざまに倒れ、尾が二度跳ねて静まる
    dying(p, T, K, t) {
      const { o, u } = this;
      const up = pulse(0.0, 0.16, 0.34, 0.44, p);
      const fall = smooth(0.34, 0.47, p);
      const s = this.I.uid & 1 ? 1 : -1;
      T[K.rise] = lerp(lerp(o.fight, o.roar * 1.05, up), o.low * 0.42, fall) * u;
      T[K.fwd] = lerp(-0.2, o.reach * 1.2, fall) * u;
      T[K.side] = s * lerp(0.25 * sin(t * 7) * up, 0.36 * o.neck, fall) * u;
      T[K.coil] = 1 - fall;
      T[K.hp] = lerp(-48 * up, 14, fall);
      T[K.hy] = lerp(22 * sin(t * 6.3) * up, s * 30, fall);
      T[K.hr] = lerp(12 * sin(t * 5), -s * 74, fall);
      T[K.jaw] = lerp(84 * up, 34, fall) + 10 * pulse(0.60, 0.66, 0.72, 0.80, p);
      T[K.out] = 1;
      T[K.roll] = -s * 74 * smooth(0.44, 0.66, p);
      T[K.tail] = pulse(0.40, 0.46, 0.50, 0.55, p) * 0.9 + pulse(0.62, 0.67, 0.70, 0.75, p) * 0.45;
      this.shiver = max(this.shiver, up);
      if (this.once(0.475, p, 1)) {
        dust(this.hx + sin(this.yaw) * u, this.hz + cos(this.yaw) * u, o.dust, o.heavy ? 26 : 8, o.heavy ? 200 : 90);
        if (o.heavy && G.fx && G.fx.shake) G.fx.shake(7);
      }
    }

    // 首: 接地点から頭までの S 字。長さが変わったぶんは胴が跡の上を前後する
    neck() {
      const { o, u, K, NC, cx, cy, cz, cs } = this;
      const V = this.c.V;
      const rise = max(V[K.rise], this.rad[0] * 0.8);
      const L = o.neck * u;
      const fx = sin(this.yaw);
      const fz = cos(this.yaw);
      const H = this.H || (this.H = new Float32Array(3));
      H[0] = this.hx + fx * V[K.fwd] + fz * V[K.side];
      H[2] = this.hz + fz * V[K.fwd] - fx * V[K.side];
      const g0 = this.gy(H[0], H[2]);
      H[1] = g0 + rise;
      const span = sqrt(max((L * 0.88) ** 2 - rise * rise, (0.34 * L) ** 2));
      this.con = max(0.12 * L, span - V[K.fwd]);
      this.at(this.con, v1);
      this.at(this.con + 0.10 * L, v2);
      const ax = v1[0];
      const az = v1[1];
      let tx = ax - v2[0];
      let tz = az - v2[1];
      let l = 1 / (hypot(tx, tz) || 1);
      tx *= l;
      tz *= l;
      let ex = H[0] - ax;
      let ez = H[2] - az;
      const Dh = hypot(ex, ez);
      if (Dh > 0.05 * L) {
        ex /= Dh;
        ez /= Dh;
      } else {
        ex = fx;
        ez = fz;
      }
      const ay = this.gy(ax, az) + this.radAt(L);
      const co = V[K.coil];
      const hp = V[K.hp] * D;
      const hh = rise - this.radAt(L);
      const P = this.P || (this.P = new Float32Array(21));
      const set = (i, x, y, z) => {
        P[i * 3] = x;
        P[i * 3 + 1] = y;
        P[i * 3 + 2] = z;
      };
      const wob = 0.10 * L * co * sin(this.time * 0.93 + 1.7) * this.fight;
      const back = 0.17 * L;
      set(0, ax - tx * 0.2 * L, ay, az - tz * 0.2 * L);
      set(1, ax, ay, az);
      const s2 = min(0.36 * Dh + 0.05 * L, 0.42 * L);
      set(2, ax + (tx * 0.6 + ex * 0.4) * s2, ay + hh * 0.10, az + (tz * 0.6 + ez * 0.4) * s2);
      const s3 = Dh * lerp(0.62, 0.86, co) + 0.05 * L * co;
      set(3, ax + ex * s3 + ez * wob, ay + hh * lerp(0.55, 0.52, co), az + ez * s3 - ex * wob);
      const cp = cos(hp * 0.5);
      set(4, H[0] - fx * back * cp, H[1] + back * (0.30 * co + sin(hp * 0.5) * 0.8), H[2] - fz * back * cp);
      set(5, H[0], H[1], H[2]);
      set(6, H[0] + fx * back * cos(hp), H[1] - back * sin(hp), H[2] + fz * back * cos(hp));
      // Catmull-Rom で 1..5 をつなぐ。順番は頭から胴へ
      const seg = (NC - 1) / 4;
      for (let i = 0; i < NC; i++) {
        const q = 4 - i / seg;
        const j = min(3, q | 0);
        const f = q - j;
        for (let k = 0; k < 3; k++) {
          const a = P[j * 3 + k];
          const b = P[(j + 1) * 3 + k];
          const c = P[(j + 2) * 3 + k];
          const d = P[(j + 3) * 3 + k];
          const r = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
          if (k === 0) cx[i] = r;
          else if (k === 1) cy[i] = r;
          else cz[i] = r;
        }
        cs[i] = i ? cs[i - 1] + hypot(cx[i] - cx[i - 1], cy[i] - cy[i - 1], cz[i] - cz[i - 1]) : 0;
      }
      l = 0;
    }

    radAt(s) {
      const q = clamp(s / this.st, 0, this.n - 1.001);
      const i = q | 0;
      return lerp(this.rad[i], this.rad[i + 1], q - i);
    }

    // 骨を曲線の上に置く。自分の胴と重なる所は、頭に近い側が上へ乗り上げる
    place(dt) {
      const { I, n, st, px, py, pz, NC, cx, cy, cz, cs, rad, wid, lift, want, base, K, u } = this;
      const V = this.c.V;
      const Ln = cs[NC - 1];
      let c = 0;
      this.nk = 0;
      for (let k = 0; k < n; k++) {
        const s = k * st;
        if (s < Ln) {
          while (c < NC - 2 && cs[c + 1] < s) c++;
          const f = (s - cs[c]) / max(1e-6, cs[c + 1] - cs[c]);
          px[k] = lerp(cx[c], cx[c + 1], f);
          pz[k] = lerp(cz[c], cz[c + 1], f);
          base[k] = max(lerp(cy[c], cy[c + 1], f), this.gy(px[k], pz[k]) + rad[k] * 0.9);
          this.nk = k;
        } else {
          this.at(this.con + s - Ln, v1);
          px[k] = v1[0];
          pz[k] = v1[1];
          const r = rad[k];
          const g = this.gy(px[k], pz[k]);
          const e = smooth(0.62, 1, s / this.len);
          base[k] = g + r + V[K.tail] * e * e * 1.7 * u * (this.o.neck / 4.3) * (1 + 0.10 * sin(this.time * 31 + k));
          if (V[K.tail] > 0.02) {
            const q = V[K.tail] * e * 0.55 * u * (this.o.neck / 4.3) * sin(this.time * 4 + k * 0.5);
            px[k] += q * this.dz;
            pz[k] -= q * this.dx;
          }
        }
        if (this.shiver > 0.01) {
          const q = this.shiver * 0.07 * u * sin(k * 1.3 - this.time * 34);
          px[k] += q * cos(this.yaw);
          pz[k] -= q * sin(this.yaw);
        }
      }
      for (let i = n - 1; i >= 0; i--) {
        let need = 0;
        for (let j = i + 3; j < n; j++) {
          const R = (wid[i] + wid[j]) * 0.88;
          if ((j - i) * st < R * 1.45) continue;
          const x = px[i] - px[j];
          const z = pz[i] - pz[j];
          const d2 = x * x + z * z;
          if (d2 >= R * R) continue;
          const h = base[j] + lift[j] + sqrt(1 - d2 / (R * R)) * (rad[i] + rad[j]) * 0.86;
          if (h - base[i] > need) need = h - base[i];
        }
        // 地面を這う胴は、下の胴に半ば沈めて重ねる(持ち上げすぎると、とぐろが宙に浮いて見える)
        want[i] = i > this.nk + 1 ? min(need * 0.6, 0.8 * u) : min(need, 1.7 * u);
      }
      for (let it = 0; it < 3; it++) {
        let a = want[0];
        for (let i = 1; i < n - 1; i++) {
          const b = want[i];
          want[i] = max(b * 0.94, (a + 2 * b + want[i + 1]) / 4);
          a = b;
        }
      }
      for (let i = 0; i < n; i++) {
        lift[i] = damp(lift[i], want[i], 9, dt);
        py[i] = base[i] + lift[i];
      }
      if (this.fixLift) {
        lift.set(want);
        this.fixLift = false;
      }
      // 向き: 接線と「水平な左」から。真上を向く所は、ひとつ尾側の左を引き継ぐ
      const hp = V[K.hp] * D;
      const hy = this.yaw + V[K.hy] * D * 0.4;
      let X = 1;
      let Y = 0;
      let Z = 0;
      const heave = this.time * 1.5;
      if (this.bulge > -1) this.bulge += dt * 2.2 * u;
      if (this.bulge > this.len * 0.6) this.bulge = -9;
      for (let k = n - 1; k >= 0; k--) {
        const a = max(0, k - 1);
        const b = min(n - 1, k + 1);
        let tx = px[a] - px[b];
        let ty = py[a] - py[b];
        let tz = pz[a] - pz[b];
        if (k === 0) { // 首の先は頭の向きへなじませる
          const l = hypot(tx, ty, tz) || 1;
          tx = tx / l + sin(hy) * cos(hp);
          ty = ty / l - sin(hp);
          tz = tz / l + cos(hy) * cos(hp);
        }
        const l = 1 / (hypot(tx, ty, tz) || 1);
        tx *= l;
        ty *= l;
        tz *= l;
        const h = hypot(tx, tz);
        if (k === n - 1) {
          X = tz / (h || 1);
          Y = 0;
          Z = -tx / (h || 1);
        } else {
          const d = X * tx + Y * ty + Z * tz;
          X -= tx * d;
          Y -= ty * d;
          Z -= tz * d;
          if (h > 0.02) {
            const s = (X * tz - Z * tx < 0 ? -1 : 1) / h;
            const w = smooth(0.05, 0.45, h);
            X = lerp(X, tz * s, w);
            Y = lerp(Y, 0, w);
            Z = lerp(Z, -tx * s, w);
          }
        }
        face(q1, X, Y, Z, tx, ty, tz);
        const e = smooth(0, 0.25, k / n) * (1 - 0.25 * smooth(0.7, 1, k / n));
        const ro = V[K.roll] * e;
        if (abs(ro) > 0.1) {
          qeuler(q2, 0, 0, 0, ro);
          qmul(q1, 0, q1, 0, q2, 0);
        }
        const bd = (k * st - this.bulge) / (0.42 * u);
        const br = 1 + 0.020 * sin(heave - k * 0.28) * smooth(0.02, 0.4, k / n) + (this.bulge > -1 ? 0.16 * exp(-bd * bd) : 0);
        put(I, this.b[k], px[k], py[k], pz[k], q1, I.scale * br);
      }
      // root は飾りの基準に使われるだけなので、敵の位置に置く
      put(I, 0, I.pos[0], I.pos[1], I.pos[2], Z4, I.scale);
    }

    faceBones(dt) {
      const { I, K, u } = this;
      const V = this.c.V;
      const t = this.time;
      qeuler(q1, 0, this.yaw / D + V[K.hy], V[K.hp], V[K.hr]);
      put(I, this.head, this.px[0], this.py[0], this.pz[0], q1, I.scale);
      const jaw = clamp(V[K.jaw], 0, 88);
      qeuler(I.q, this.jaw * 4, 0, jaw - this.open, 0);
      fk(I, this.jaw);
      if (this.pouch >= 0) {
        I.bs[this.pouch] = 1 + 0.05 * sin(t * 1.5) + 0.10 * max(0, sin(t * 5)) * this.fight * (jaw < 20 ? 1 : 0) + 0.10 * V[K.out];
        fk(I, this.pouch);
      }
      for (const i of this.rest) fk(I, i);
      if (this.frill[0] >= 0) {
        const n = this.act ? this.act.name : '';
        const o = n === 'windup' || n === 'roar' || n === 'lunge' ? 1 : n === 'death' ? 0.1 : this.fight * 0.34 + 0.06;
        this.fan = damp(this.fan, o, n === 'windup' ? 14 : 7, dt);
        const f = (1 - this.fan) * 74 + 3 * sin(t * 2.1) + this.shiver * 10 * sin(t * 40);
        for (let k = 0; k < 2; k++) {
          const s = k ? -1 : 1;
          qeuler(I.q, this.frill[k] * 4, s * f, -10 * (1 - this.fan), 0);
          fk(I, this.frill[k]);
        }
      }
      // 舌: 口を閉じている間、ときどき長く出して震わせる
      this.flick -= dt;
      if (this.flick < -0.75) this.flick = 0.6 + Math.random() * 2.4;
      let e = this.flick < 0 ? sin(clamp(-this.flick / 0.75, 0, 1) * PI) : 0;
      if (jaw > 24) e = lerp(0.35, 0.75, V[K.out]);
      this.tg = damp(this.tg || 0, e, 16, dt);
      const T = this.tongue;
      const off = lerp(-0.62, 0.36, this.tg) * u / I.scale;
      for (let k = 0; k < T.length; k++) {
        const i = T[k];
        if (k === 0) {
          const a = this.open * D;
          I.t[i * 3 + 1] = -sin(a) * off;
          I.t[i * 3 + 2] = cos(a) * off;
        }
        qeuler(I.q, i * 4, 5 * sin(t * 9 + k) * this.tg, (k ? 16 : 4) * sin(t * 26 - k * 1.1) * this.tg - (k === 1 ? 6 : 0) + (jaw > 24 ? 9 * k : 0), 0);
        fk(I, i);
      }
    }
  }

  // ======== 竜 ========
  // 体は「前足のすぐ前」を敵の位置に合わせる(頭が主人公の頭上まで届き、胴は後ろに残る)。
  // 足は地面に置いた場所を覚えていて、体が離れすぎた足から順に踏み替える。
  const WING = ['hum', 'ulna', 'f0a', 'f1a', 'f2a', 'f3a', 'f0b', 'f1b', 'f2b'];
  const LEGS = [['arm', 'fore', 'hand', null], ['thigh', 'shin', 'foot', 'toes']];

  function conj(o, a) {
    o[0] = -a[0];
    o[1] = -a[1];
    o[2] = -a[2];
    o[3] = a[3];
  }

  class Dragon extends Base {
    constructor(I, o) {
      super(I);
      void o;
      const M = I.model;
      const m = M.meta.dragon;
      const s = I.scale;
      this.u = s * (M.meta.bake || 1);
      this.acts = { roar: 2.0, windup: 0.45, lunge: 0.28, recover: 0.6, tell: 0.8, breath: 0.6, takeoff: 0.7, dive: 1.1, stun: 1.2, down: 3, death: 3.8 };
      this.side = I.uid & 1 ? 1 : -1; // 尾を巻く側・倒れる側
      this.mode = 'rest'; // 'rest' 座って見下ろす / 'ground' 地上戦 / 'fly' 滞空
      this.open = m.open;
      const N = M.parent.length;
      const B = this.B = new Float32Array(N * 3); // 作ったときの骨の位置(世界の長さ)
      for (let i = 1; i < N; i++) {
        for (let k = 0; k < 3; k++) B[i * 3 + k] = B[M.parent[i] * 3 + k] + M.off[i * 3 + k] * s;
      }
      const id = n => M.id[n];
      this.i = { hips: id('hips'), spine: id('spine'), chest: id('chest'), head: id('head'), jaw: id('jaw'), tongue: id('tongue') };
      this.neck = [0, 1, 2, 3, 4].map(k => id('neck' + k));
      this.tail = [0, 1, 2, 3, 4, 5, 6, 7].map(k => id('tail' + k));
      this.hb = [this.i.hips, this.i.spine, this.i.chest, ...this.tail]; // 攻撃が届くかを見る骨と、その太さ
      this.hr = [1.0, 1.0, 1.1, 0.6, 0.55, 0.5, 0.45, 0.4, 0.35, 0.3, 0.25].map(v => v * this.u);
      this.nr = Float32Array.from([0.50, 0.42, 0.35, 0.30, 0.27, 0.34], v => v * this.u);
      this.tr = Float32Array.from([0.44, 0.36, 0.29, 0.23, 0.18, 0.13, 0.09, 0.06, 0.16], v => v * this.u);
      this.nl = hypot(M.off[id('neck1') * 3 + 1], M.off[id('neck1') * 3 + 2]) * s;
      this.tl = m.tailStep * this.u;
      this.qn = new Float32Array(4);
      qeuler(this.qn, 0, 0, m.neckPitch, 0);
      // 翼: たたんだ向きを「先の向き・表の向き」で決め、広げた形からの回転にしておく
      const th = [170, 177, 184, 191];
      const folded = [[[0.42, 0.42, -0.80], [0.85, 0.3, 0.45]], [[0.04, 0.35, 0.93], [1, 0.1, -0.05]], ...th.map((a, k) => {
        const c = cos(a * D);
        const n = sin(a * D);
        return [[0.05 - 0.035 * k, 0.35 * c - 0.93 * n, 0.93 * c + 0.35 * n], [1, 0.05, 0]];
      })];
      const next = ['ulna', 'f0a', 'f0b', 'f1b', 'f2b', null];
      this.wing = ['L', 'R'].map((S, k) => {
        const sg = k ? -1 : 1;
        const w = { sg, id: WING.map(n => id(n + S)), q: [] };
        for (let j = 0; j < 6; j++) {
          const a = w.id[j] * 3;
          const d = next[j] ? [0, 1, 2].map(c => B[id(next[j] + S) * 3 + c] - B[a + c]) : [-0.5 * sg, -0.4, -3.9];
          const f = folded[j];
          const A = new Float32Array(4);
          const C = new Float32Array(4);
          // face(左, 前): 表の向き n に対して 左 = n × 前
          const X = (n, z) => [n[1] * z[2] - n[2] * z[1], n[2] * z[0] - n[0] * z[2], n[0] * z[1] - n[1] * z[0]];
          const d1 = [f[0][0] * sg, f[0][1], f[0][2]];
          const n1 = [f[1][0] * sg, f[1][1], f[1][2]];
          face(A, ...X([0, 1, 0], d), ...d);
          face(C, ...X(n1, d1), ...d1);
          conj(q1, A);
          const q = new Float32Array(4);
          qmul(q, 0, C, 0, q1, 0);
          w.q.push(q);
        }
        return w;
      });
      // 足: 前 L R / 後 L R
      this.legs = [];
      for (let g = 0; g < 2; g++) {
        for (let k = 0; k < 2; k++) {
          const b = LEGS[g].map(n => n && id(n + (k ? 'R' : 'L')));
          const P = b.map(i => (i ? [B[i * 3], B[i * 3 + 1], B[i * 3 + 2]] : null));
          const l = { g, sg: k ? -1 : 1, b, l1: 0, l2: 0, qa: new Float32Array(4), qb: new Float32Array(4), qc: null, x: 0, y: 0, z: 0, sx: 0, sz: 0, tx: 0, tz: 0, st: -1, sd: 0.3, yaw: 0, syaw: 0, cyc: -1, off: g ? (k ? 0 : 0.5) : (k ? 0.5 : 0) };
          const sub3 = (p, q) => p.map((v, c) => v - q[c]);
          const ab = sub3(P[1], P[0]);
          const bc = sub3(P[2], P[1]);
          l.l1 = hypot(...ab);
          l.l2 = hypot(...bc);
          face(q1, 1, 0, 0, ...ab);
          conj(l.qa, q1);
          face(q1, 1, 0, 0, ...bc);
          conj(l.qb, q1);
          const foot = g ? P[3] : P[2];
          l.h = foot.slice(); // 足首(後ろ足は指の付け根)の置き場所
          if (g) l.up = sub3(P[2], P[3]);
          this.legs.push(l);
        }
      }
      this.c = new Channels(['lift', 'push', 'pit', 'rol', 'sp', 'sy', 'np0', 'np1', 'ny0', 'ny1', 'hp', 'hy', 'hr', 'jaw', 'fold', 'wing', 'flap', 'tl', 'tc', 'reach', 'glow', 'amp']);
      this.K = this.c.id;
      this.px = this.py = this.pz = 0;
      this.vx = this.vz = 0;
      this.Y = 0; // 地面からの高さ
      this.VY = 0;
      this.air = 0;
      this.yaw = I.yaw;
      this.W = new Float32Array(3); // 飛んでいる間の目標
      this.tn = new Float32Array(27);
      this.phase = Math.random();
      this.fp = 0;
      this.shiver = 0;
      this.fresh = true;
      this.wk = 5;
    }

    // 位置 = 親から、向き = 指定した世界の向き
    fkw(i, q) {
      const I = this.I;
      const M = I.model;
      const p = M.parent[i];
      const s = I.ws[p];
      qrot(v3, 0, I.wq, p * 4, M.off[i * 3] * s, M.off[i * 3 + 1] * s, M.off[i * 3 + 2] * s);
      put(I, i, I.wp[p * 3] + v3[0], I.wp[p * 3 + 1] + v3[1], I.wp[p * 3 + 2] + v3[2], q, I.scale);
    }

    reset() {
      const I = this.I;
      this.yaw = I.yaw;
      const a = this.anchor();
      this.px = a[0];
      this.pz = a[1];
      this.targets(0);
      this.c.snap();
      const f = [sin(this.yaw), cos(this.yaw)];
      for (const l of this.legs) {
        this.home(l, v1);
        l.x = v1[0];
        l.z = v1[1];
        l.yaw = this.yaw;
      }
      const side = this.side;
      for (let k = 0; k < 9; k++) {
        const s = 2.05 * this.u + k * this.tl;
        this.tn[k * 3] = this.px - f[0] * s + f[1] * side * k * k * 0.03 * this.u;
        this.tn[k * 3 + 1] = I.pos[1] + 1.0 * this.u;
        this.tn[k * 3 + 2] = this.pz - f[1] * s - f[0] * side * k * k * 0.03 * this.u;
      }
      this.fresh = false;
    }

    anchor() {
      const r = this.r0 || (this.r0 = new Float32Array(2));
      const a = 1.9 * this.u;
      r[0] = (this.ex === undefined ? this.I.pos[0] : this.ex) - sin(this.yaw) * a;
      r[1] = (this.ez === undefined ? this.I.pos[2] : this.ez) - cos(this.yaw) * a;
      return r;
    }

    // 足の置き場所(体の向きと位置から)
    home(l, o) {
      const s = sin(this.yaw);
      const c = cos(this.yaw);
      const x = l.h[0];
      const z = l.h[2] + (l.g ? 0.15 * this.rest : 0.62 * this.rest) * this.u;
      o[0] = this.px + c * x + s * z;
      o[1] = this.pz - s * x + c * z;
    }

    hit(angle, power) {
      const a = wrap(PI / 2 - angle - this.yaw);
      const { W } = this.c;
      const K = this.K;
      const k = power || 1;
      W[K.ny1] += -sin(a) * 160 * k;
      W[K.hp] += cos(a) * -140 * k;
      W[K.rol] += sin(a) * 26 * k;
      W[K.np0] += cos(a) * 60 * k;
      this.shiver = min(1, this.shiver + 0.4 * k);
    }

    update(dt) {
      dt = min(dt, 0.12);
      this.time += dt;
      this.rest = this.rest === undefined ? (this.mode === 'rest' ? 1 : 0) : damp(this.rest, this.mode === 'rest' ? 1 : 0, 4, dt);
      if (this.fresh) this.reset();
      this.travel(dt);
      this.targets(dt);
      this.body();
      this.necks();
      this.wings(dt);
      for (const l of this.legs) this.leg(l, dt);
      this.tails(dt);
      this.light();
    }

    // 飛び立つ・急降下する。target は降りる場所(世界座標)
    dive(x, z, dur) {
      this.dv = this.dv || new Float32Array(8);
      const d = this.dv;
      d[0] = this.px;
      d[1] = this.Y;
      d[2] = this.pz;
      d[3] = x;
      d[4] = z;
      const dx = x - this.px;
      const dz = z - this.pz;
      const l = hypot(dx, dz);
      const f = l > 2.5 * this.u ? atan2(dx, dz) : this.yaw;
      d[5] = f;
      // いちばん高い所: 後ろへ跳びすさってから突っ込む
      const back = max(0, 6.5 * this.u - l);
      d[6] = this.px - sin(f) * back;
      d[7] = this.pz - cos(f) * back;
      this.play('dive', { dur });
    }

    // 急降下を終えて地上戦へ戻る
    land() {
      this.VY = 0;
      this.vx = this.vz = 0;
      if (this.playing('dive')) this.stop();
    }

    travel(dt) {
      const I = this.I;
      const u = this.u;
      const a = this.act;
      const n = a ? a.name : '';
      const ox = this.px;
      const oz = this.pz;
      if (n === 'dive') {
        const t = a.t;
        const d = this.dv;
        const D1 = a.dur * 0.30;
        const D2 = a.dur * 0.682; // 着弾(1.1 秒のうち 0.75 秒)
        const top = max(d[1] + 0.8 * u, 4.2 * u);
        // 主人公のいた点を、前足と頭が打つ所に降りる(体の中心はその 2.9m 手前)
        const lx = d[3] - sin(d[5]) * 2.9 * u;
        const lz = d[4] - cos(d[5]) * 2.9 * u;
        if (t < D1) {
          const e = 1 - (1 - t / D1) ** 2;
          this.px = lerp(d[0], d[6], e);
          this.pz = lerp(d[2], d[7], e);
          this.Y = lerp(d[1], top, e);
        } else if (t < D2) {
          const e = ((t - D1) / (D2 - D1)) ** 1.7;
          this.px = lerp(d[6], lx, e);
          this.pz = lerp(d[7], lz, e);
          this.Y = lerp(top, 0, e);
        } else {
          this.px = lx;
          this.pz = lz;
          this.Y = 0;
        }
        this.VY = 0;
        this.yaw = dampA(this.yaw, d[5], 9, dt);
      } else if (this.mode === 'fly') {
        // 主人公から離れた空中で向き合う
        const L = this.look || I.pos;
        const dx = L[0] - this.px;
        const dz = L[2] - this.pz;
        const l = hypot(dx, dz) || 1;
        this.yaw = dampA(this.yaw, atan2(dx, dz), 3, dt);
        const go = n === 'takeoff' && a.t < 0.16 ? 0 : 1;
        const w = (l - 7.2 * u) * 1.6 * go;
        this.vx = damp(this.vx, dx / l * w + dz / l * 0.9 * u, 3, dt);
        this.vz = damp(this.vz, dz / l * w - dx / l * 0.9 * u, 3, dt);
        this.px += this.vx * dt;
        this.pz += this.vz * dt;
        const goal = go ? (4.1 + 0.22 * sin(this.fp)) * u : 0;
        this.VY += (18 * (goal - this.Y) - 6.4 * this.VY) * dt;
        this.Y = max(0, this.Y + this.VY * dt);
      } else {
        // 地上: 向きはゆっくり、位置はしっかり敵の座標に付ける
        const e = wrap(I.yaw - this.yaw);
        const rate = (n === 'windup' ? 5.5 : n === 'lunge' ? 7 : 2.7);
        this.vyaw = damp(this.vyaw || 0, clamp(e * 5, -rate, rate), 12, dt);
        if (this.mode === 'rest') this.vyaw = damp(this.vyaw, abs(e) > 0.9 || this.turning ? clamp(e * 2, -0.9, 0.9) : 0, 6, dt);
        this.turning = this.mode === 'rest' && abs(e) > (this.turning ? 0.15 : 0.9);
        if (n !== 'death') this.yaw += this.vyaw * dt;
        this.stand(1.5 * this.u, dt);
        const t = this.anchor();
        const k = 1 - exp(-(n === 'lunge' ? 30 : this.Y > 0.05 ? 8 : 13) * dt);
        this.px += (t[0] - this.px) * k;
        this.pz += (t[1] - this.pz) * k;
        this.VY -= 22 * u * dt;
        this.Y = max(0, this.Y + this.VY * dt);
        if (this.Y === 0) this.VY = 0;
      }
      if (dt > 0) {
        const vx = (this.px - ox) / dt;
        const vz = (this.pz - oz) / dt;
        this.speed = damp(this.speed || 0, hypot(vx, vz), 8, dt);
        this.mx = damp(this.mx || 0, vx, 8, dt);
        this.mz = damp(this.mz || 0, vz, 8, dt);
      }
      this.air = damp(this.air, this.Y > 0.35 * u ? 1 : 0, this.Y > 0.35 * u ? 7 : 16, dt);
    }

    targets(dt) {
      const { K, u } = this;
      const T = this.c.T;
      const t = this.time;
      const p = this.tick(dt);
      const a = this.act;
      const name = a ? a.name : '';
      const r = this.rest;
      const br = sin(t * (1.15 + 0.5 * (1 - r)));
      const run = smooth(0.4, 3.5, (this.speed || 0) / u) * (1 - this.air);
      // 相手の向き
      let ly = 0;
      let dl = 6 * u;
      let hy = 1.2 * u;
      if (this.look) {
        const dx = this.look[0] - (this.px + sin(this.yaw) * 1.2 * u);
        const dz = this.look[2] - (this.pz + cos(this.yaw) * 1.2 * u);
        ly = clamp(wrap(atan2(dx, dz) - this.yaw) / D, -100, 100);
        dl = max(1.5 * u, hypot(dx, dz));
        hy = this.look[1] - this.I.pos[1];
      }
      const drop = clamp(atan2(3.4 * u + this.Y - hy, dl) / D, -5, 48);
      const step = run * sin(this.phase * TAU * 2);
      T[K.lift] = (-0.98 * r + 0.03 * br - 0.10 * run + 0.05 * step) * u;
      T[K.push] = 0;
      T[K.pit] = 1.5 * run + 1.2 * step * 0.5;
      T[K.rol] = run * 2.0 * sin(this.phase * TAU);
      T[K.sp] = -1.5 * (1 - r);
      T[K.sy] = clamp(ly * 0.05, -5, 5) + run * 4 * sin(this.phase * TAU);
      T[K.np0] = lerp(58, 72, r) + 2 * br - 16 * run + 3 * sin(t * 0.8);
      T[K.np1] = lerp(16, 34, r) + 3 * br - 6 * run;
      T[K.ny0] = ly * 0.30 + 5 * sin(t * 0.6);
      T[K.ny1] = clamp(ly * 0.80, -75, 75) + 7 * sin(t * 0.6 - 0.8);
      T[K.hp] = lerp(drop, drop * 0.75, r) + 1.5 * br;
      T[K.hy] = ly;
      T[K.hr] = 3 * sin(t * 0.7);
      T[K.jaw] = 1 + (1 - r) * (3 + 3 * sin(t * 1.7));
      T[K.fold] = 1;
      T[K.wing] = 3 * br;
      T[K.flap] = 0;
      T[K.amp] = 0;
      T[K.tl] = (1 - r) * 0.35;
      T[K.tc] = this.side * (r * 26 + 3);
      T[K.reach] = 0;
      T[K.glow] = 0;
      const ti = this.mode === 'ground' ? this.tired || 0 : 0; // 残りわずか: 首と翼が垂れ、荒い息に胸が揺れる
      if (ti > 0.01) {
        const h = 0.5 + 0.5 * sin(t * 3.2);
        T[K.lift] -= ti * (0.22 + 0.12 * h) * u;
        T[K.np0] -= ti * 24;
        T[K.np1] -= ti * (8 - 7 * h);
        T[K.hr] += ti * 9 * sin(t * 1.3);
        T[K.rol] += ti * 3 * sin(t * 1.3);
        T[K.jaw] += ti * (12 + 16 * h);
        T[K.fold] -= ti * 0.3;
        T[K.wing] -= ti * 9;
      }
      let w = 5;
      let z = 0.9;
      if (this.mode === 'fly' || name === 'dive') {
        T[K.fold] = 0;
        T[K.amp] = 1;
        T[K.lift] = 0;
        T[K.pit] = -28;
        T[K.np0] = 40;
        T[K.np1] = -10;
        T[K.tl] = -0.4;
        T[K.tc] = this.side * 4;
        w = 6;
      }
      if (name === 'takeoff') { // 身を沈め、翼を振り下ろして跳ぶ
        const c = pulse(0, 0.15, 0.20, 0.34, p);
        T[K.lift] = -0.65 * u * c;
        T[K.pit] = lerp(-32, 6, c);
        T[K.wing] = 46 * c;
        T[K.amp] = 1 - c;
        w = 11;
        if (this.once(0.24, p, 1)) {
          this.VY = 7 * u;
          this.fp = PI * 0.5;
          this.ring(16, 200);
        }
      } else if (name === 'dive') {
        const rise = 1 - smooth(0.24, 0.36, p);
        const flare = smooth(0.56, 0.66, p);
        const down = smooth(0.66, 0.69, p);
        T[K.pit] = lerp(lerp(40, -26, rise), -14, flare) * (1 - down);
        T[K.fold] = lerp(0.62 * (1 - rise), 0.05, flare);
        T[K.wing] = lerp(rise * 25, 34, flare);
        T[K.amp] = rise * 0.8;
        T[K.np0] = lerp(lerp(4, 45, rise), 58, down);
        T[K.np1] = lerp(lerp(2, 5, rise), 6, down);
        T[K.hp] = lerp(lerp(38, 20, rise), 30, down);
        T[K.ny0] *= rise;
        T[K.ny1] *= rise;
        T[K.hy] *= rise;
        T[K.jaw] = lerp(12, 62, smooth(0.40, 0.60, p));
        T[K.reach] = smooth(0.42, 0.60, p) * (1 - down);
        T[K.lift] = -0.62 * u * pulse(0.67, 0.72, 0.80, 1.0, p);
        T[K.tl] = 0.7;
        w = 15;
        if (this.once(0.682, p, 1)) {
          this.ring(26, 260);
          for (const l of this.legs) this.settle(l);
        }
      } else if (name === 'windup') { // 前足を浮かせ、翼を半ば上げて身を引く
        const k = smooth(0, 0.8, p);
        T[K.pit] = -20 * k;
        T[K.push] = -0.75 * u * k;
        T[K.lift] = -0.22 * u * k;
        T[K.np0] = lerp(58, 96, k);
        T[K.np1] = lerp(16, 6, k);
        T[K.hp] = 30;
        T[K.jaw] = 10 + 34 * k;
        T[K.fold] = 1 - 0.55 * k;
        T[K.wing] = 38 * k;
        T[K.reach] = 0.8 * k;
        T[K.tl] = 0.9;
        w = 12;
      } else if (name === 'lunge') { // 前足で叩きつけながら噛む
        const e = smooth(0.35, 0.95, p);
        T[K.pit] = lerp(-12, 9, e);
        T[K.push] = 0.9 * u;
        T[K.lift] = -0.35 * u * e;
        T[K.np0] = 12;
        T[K.np1] = -14;
        T[K.hp] = 16;
        T[K.ny0] = T[K.ny1] = T[K.hy] = 0;
        T[K.jaw] = p < 0.75 ? 66 : 4;
        T[K.fold] = 0.5;
        T[K.wing] = lerp(40, 4, e);
        T[K.reach] = 1 - e;
        w = p < 0.75 ? 20 : 34;
        if (this.once(0.85, p, 1)) {
          this.ring(14, 170);
          this.settle(this.legs[0]);
          this.settle(this.legs[1]);
        }
      } else if (name === 'recover') {
        const k = smooth(0.35, 1, p);
        T[K.lift] = -0.42 * u * (1 - k);
        T[K.push] = 0.6 * u * (1 - k);
        T[K.pit] = 6 * (1 - k);
        T[K.np0] = lerp(12, 54, k);
        T[K.np1] = lerp(-10, 14, k);
        T[K.fold] = 0.55 + 0.45 * k;
        T[K.wing] = 6;
        T[K.hr] = 9 * sin(p * 8) * (1 - k);
        T[K.jaw] = 14 * (1 - k);
        w = 8;
      } else if (name === 'tell') { // 息を溜める: 首を立てて引き、のどと額の星が光る
        const k = smooth(0, 0.7, p);
        T[K.np0] = lerp(58, 104, k);
        T[K.np1] = lerp(16, 38, k);
        T[K.hp] = lerp(drop, 6, k);
        T[K.pit] = -6 * k;
        T[K.push] = -0.3 * u * k;
        T[K.fold] = 1 - 0.35 * k;
        T[K.wing] = 26 * k;
        T[K.jaw] = 5 + 14 * smooth(0.6, 1, p);
        T[K.glow] = k;
        w = 7;
      } else if (name === 'breath') { // 首を突き出して吐く
        const k = pulse(0, 0.12, 0.65, 1, p);
        T[K.np0] = lerp(58, 26, k);
        T[K.np1] = lerp(16, -16, k);
        T[K.hp] = lerp(drop, 10, k);
        T[K.ny0] = ly * 0.5;
        T[K.ny1] = ly * 0.9;
        T[K.push] = 0.35 * u * k;
        T[K.jaw] = 64 * k;
        T[K.fold] = 0.65 + 0.35 * (1 - k);
        T[K.wing] = 16 * k;
        T[K.glow] = 1.2 * k;
        w = 18;
        this.shiver = max(this.shiver, 0.5 * k);
      } else if (name === 'roar') {
        const k = pulse(0.02, 0.28, 0.84, 1, p);
        const e = pulse(0.24, 0.32, 0.80, 0.94, p);
        T[K.lift] = 0;
        T[K.pit] = -15 * k;
        T[K.push] = -0.35 * u * k;
        T[K.np0] = lerp(58, 92, k);
        T[K.np1] = lerp(16, 40, k) - 10 * e;
        T[K.ny0] = 0;
        T[K.ny1] = 8 * sin(t * 4.6) * e;
        T[K.hy] = T[K.ny1];
        T[K.hp] = lerp(20, -26, e) + 2 * e * sin(t * 43);
        T[K.jaw] = 4 + 66 * e + 4 * e * sin(t * 37);
        T[K.fold] = 1 - 0.95 * k;
        T[K.wing] = 34 * k + 3 * e * sin(t * 19);
        T[K.tl] = 1;
        T[K.glow] = e;
        w = 8;
        this.shiver = max(this.shiver, 0.4 * e);
        if (this.once(0.30, p, 1)) this.ring(18, 220);
      } else if (name === 'stun') {
        T[K.lift] = -0.5 * u;
        T[K.np0] = 6;
        T[K.np1] = -14;
        T[K.hp] = 26;
        T[K.hr] = 18 * sin(t * 2.3);
        T[K.rol] = 3 * sin(t * 2.3);
        T[K.fold] = 0.7;
        T[K.wing] = -8;
        T[K.jaw] = 20;
      } else if (name === 'down') { // 崩れる: 前のめりに胸を落とし、首を投げ出してもがき、起き上がる
        const f = smooth(0, 0.11, p) * (1 - smooth(0.80, 0.98, p));
        const th = pulse(0.18, 0.26, 0.66, 0.78, p);
        const s = this.side;
        T[K.lift] = -0.98 * f * u;
        T[K.pit] = 7 * f;
        T[K.push] = 0.25 * f * u;
        T[K.rol] = s * (9 * f + 3 * th * sin(t * 4.1));
        T[K.np0] = lerp(58, -3, f);
        T[K.np1] = lerp(16, -9, f) + 7 * th * max(0, sin(t * 3.7));
        T[K.ny0] = s * (10 * f + 9 * th * sin(t * 2.9));
        T[K.ny1] = s * (20 * f + 14 * th * sin(t * 2.9 + 0.6));
        T[K.hy] = T[K.ny1];
        T[K.hp] = lerp(20, 6, f);
        T[K.hr] = -s * (22 * f + 12 * th * sin(t * 3.7));
        T[K.jaw] = 6 + 26 * f + 14 * th * sin(t * 6);
        T[K.fold] = 1 - 0.5 * f;
        T[K.wing] = -14 * f + 16 * th * max(0, sin(t * 5.3));
        T[K.tl] = 1 - 0.6 * f;
        w = p < 0.16 ? 14 : 8;
        z = 0.7;
        this.shiver = max(this.shiver, 0.35 * th);
        if (this.once(0.10, p, 1)) this.ring(24, 230);
      } else if (name === 'death') {
        const up = pulse(0, 0.14, 0.26, 0.36, p);
        const sway = pulse(0.26, 0.34, 0.42, 0.50, p);
        const dn = smooth(0.42, 0.56, p);
        const s = this.side;
        T[K.pit] = -17 * up + 5 * dn;
        T[K.lift] = (-0.35 * sway - 1.16 * dn) * u;
        T[K.push] = -0.3 * up * u;
        T[K.rol] = s * (8 * sin(t * 4.2) * sway + 13 * dn);
        T[K.np0] = lerp(60 + 34 * up - 22 * sway, 0, smooth(0.44, 0.60, p));
        T[K.np1] = lerp(20 + 24 * up - 24 * sway, -6, smooth(0.46, 0.64, p));
        T[K.ny0] = s * (14 * sin(t * 3.4) * sway + 16 * dn);
        T[K.ny1] = s * (30 * sin(t * 3.0) * sway + 44 * dn);
        T[K.hy] = T[K.ny1] + s * 14 * dn;
        T[K.hp] = lerp(-34 * up + 24 * sway, 4, dn);
        T[K.hr] = -s * 24 * dn;
        T[K.jaw] = 66 * up + 26 * sway + lerp(0, 17, dn);
        T[K.fold] = lerp(1 - 0.98 * up, 0.14, smooth(0.34, 0.54, p));
        T[K.wing] = 40 * up - 10 * sway - 17 * dn;
        T[K.tl] = up;
        T[K.tc] = s * 9;
        T[K.glow] = up - 0.95 * smooth(0.5, 0.85, p);
        w = p < 0.4 ? 7 : 8.5;
        z = 0.75;
        this.shiver = max(this.shiver, 0.6 * up);
        if (this.once(0.545, p, 1)) {
          this.ring(30, 240);
          if (G.fx && G.fx.shake) G.fx.shake(9);
        }
      }
      this.wk = dt > 0 ? lerp(this.wk, w, 1 - exp(-30 * dt)) : w;
      this.c.step(dt, this.wk, z);
      this.shiver = damp(this.shiver, 0, 5, dt);
      this.fp += dt * (this.VY > 1 ? 10.5 : 7.4);
    }

    ring(n, v) {
      const u = this.u;
      const x = this.px + sin(this.yaw) * 0.9 * u;
      const z = this.pz + cos(this.yaw) * 0.9 * u;
      dust(x, z, '#d8c69a', n, v);
      for (let i = 0; i < 6; i++) dust(x + cos(i * 1.05) * 1.8 * u, z + sin(i * 1.05) * 1.8 * u, '#cbbd9c', 3, v * 0.5);
    }

    body() {
      const { I, K, u, B } = this;
      const V = this.c.V;
      const g = this.gy(this.px, this.pz);
      const s = sin(this.yaw);
      const c = cos(this.yaw);
      this.g = g;
      put(I, 0, this.px, g, this.pz, Z4, I.scale);
      qeuler(q1, 0, this.yaw / D, V[K.pit], V[K.rol]);
      const h = this.i.hips;
      const z = B[h * 3 + 2] + V[K.push];
      put(I, h, this.px + s * z, g + this.Y + V[K.lift] + B[h * 3 + 1], this.pz + c * z, q1, I.scale);
      qeuler(I.q, this.i.spine * 4, V[K.sy], V[K.sp], 0);
      fk(I, this.i.spine);
      I.bs[this.i.chest] = 1 + 0.012 * sin(this.time * 1.6);
      qeuler(I.q, this.i.chest * 4, V[K.sy], V[K.sp], 0);
      fk(I, this.i.chest);
      I.ws[this.i.chest] = I.scale;
    }

    necks() {
      const { I, K, u } = this;
      const V = this.c.V;
      const t = this.time;
      const i0 = this.neck[0];
      const p = I.model.parent[i0];
      const o = I.model.off;
      qrot(v3, 0, I.wq, p * 4, o[i0 * 3] * I.scale, o[i0 * 3 + 1] * I.scale, o[i0 * 3 + 2] * I.scale);
      let x = I.wp[p * 3] + v3[0];
      let y = I.wp[p * 3 + 1] + v3[1];
      let z = I.wp[p * 3 + 2] + v3[2];
      const base = -V[K.pit] * 0.5; // 胴が反ったぶん首も少し起きる
      for (let k = 0; k < 5; k++) {
        const f = k / 4;
        const e = (lerp(V[K.np0], V[K.np1], f * f * (3 - 2 * f)) + base * (1 - f)) * D;
        const yw = this.yaw + lerp(V[K.ny0], V[K.ny1], f) * D + this.shiver * 0.05 * sin(t * 38 - k);
        let dy = sin(e);
        // 地面より下へは行かない
        const low = this.g + this.nr[k + 1] * 0.95;
        if (y + dy * this.nl < low) dy = clamp((low - y) / this.nl, -1, 1);
        const c = sqrt(max(0, 1 - dy * dy)) * (cos(e) < 0 ? -1 : 1);
        const dx = sin(yw) * c;
        const dz = cos(yw) * c;
        face(q1, cos(yw), 0, -sin(yw), dx, dy, dz);
        if (abs(V[K.rol]) > 6) { // 横倒しになるときは首もねじれる
          qeuler(q2, 0, 0, 0, V[K.rol] * 1.4 * (0.4 + 0.6 * f));
          qmul(q1, 0, q1, 0, q2, 0);
        }
        qmul(q2, 0, q1, 0, this.qn, 0);
        put(I, this.neck[k], x, y, z, q2, I.scale * (1 + 0.03 * V[K.glow] * sin(t * 9 - k)));
        x += dx * this.nl;
        y += dy * this.nl;
        z += dz * this.nl;
      }
      qeuler(q1, 0, this.yaw / D + V[K.hy], V[K.hp], V[K.hr]);
      put(I, this.i.head, x, y, z, q1, I.scale);
      qeuler(I.q, this.i.jaw * 4, 0, clamp(V[K.jaw], 0, 74) - this.open, 0);
      fk(I, this.i.jaw);
      const j = V[K.jaw];
      qeuler(I.q, this.i.tongue * 4, 4 * sin(t * 6), -smooth(20, 50, j) * 14 + 3 * sin(t * 11), 0);
      fk(I, this.i.tongue);
      void u;
    }

    wings(dt) {
      const { I, K } = this;
      const V = this.c.V;
      const ph = this.fp;
      const A = V[K.amp];
      const ch = this.i.chest * 4;
      const up = max(0, cos(ph)); // 振り上げの間は少したたむ
      for (const w of this.wing) {
        const lag = w.sg * 0.10;
        for (let j = 0; j < 9; j++) {
          const seg = j === 0 ? 0 : j === 1 ? 1 : j < 6 ? 2 : 3;
          const src = j < 6 ? j : j - 4;
          const fl = A * (seg === 0 ? 30 * sin(ph) + 8 : seg === 1 ? 36 * sin(ph - 0.35) + 4 : seg === 2 ? 40 * sin(ph - 0.85) : 46 * sin(ph - 1.3));
          const roll = fl + V[K.wing] * (seg === 0 ? 1 : seg === 1 ? 1.12 : 1.2) + this.shiver * 2.5 * sin(this.time * 41 + j);
          const fold = clamp(V[K.fold] + A * 0.16 * up, 0, 1);
          qnlerp(q1, 0, Z4, 0, w.q[src], 0, fold);
          qeuler(q2, 0, 0, 0, w.sg * roll * (1 - 0.75 * fold));
          qmul(q1, 0, q2, 0, q1, 0);
          qmul(q2, 0, I.wq, ch, q1, 0);
          this.fkw(w.id[j], q2);
        }
        void lag;
      }
      void dt;
    }

    settle(l) {
      this.home(l, v1);
      l.x = v1[0];
      l.z = v1[1];
      l.yaw = this.yaw;
      l.st = -1;
    }

    leg(l, dt) {
      const { I, K, u } = this;
      const V = this.c.V;
      const a = this.act ? this.act.name : '';
      const run = this.speed / u > 0.7 && this.air < 0.5;
      if (l === this.legs[0]) this.phase = (this.phase + dt * (run ? clamp(this.speed / (2.7 * u), 0.7, 2.3) : 0)) % 1;
      this.home(l, v1);
      const hx = v1[0];
      const hz = v1[1];
      if (this.air > 0.6) {
        l.x = hx;
        l.z = hz;
        l.yaw = this.yaw;
        l.st = -1;
      } else if (l.st < 0) {
        const d = hypot(hx - l.x, hz - l.z);
        const f = (this.phase + l.off) % 1;
        const other = this.legs[l.g * 2 + (l.sg > 0 ? 1 : 0)];
        let go = d > 1.05 * u;
        if (run && f < 0.25 && d > 0.12 * u) go = true;
        if (!run && other.st < 0 && (d > 0.26 * u || abs(wrap(l.yaw - this.yaw)) > 0.35)) go = true;
        if (go && a !== 'death') {
          l.st = 0;
          l.sd = run ? clamp(1.0 / max(1, this.speed / u), 0.15, 0.32) : 0.34;
          l.sx = l.x;
          l.sz = l.z;
          l.syaw = l.yaw;
        }
      }
      let lift = 0;
      if (l.st >= 0) {
        l.st += dt / l.sd;
        const lead = run ? 0.24 : 0;
        const e = smooth(0, 1, l.st);
        l.x = lerp(l.sx, hx + this.mx * lead, e);
        l.z = lerp(l.sz, hz + this.mz * lead, e);
        l.yaw = l.syaw + wrap(this.yaw - l.syaw) * e;
        lift = sin(min(1, l.st) * PI) * (run ? 0.34 : 0.22) * u;
        if (l.st >= 1) {
          l.st = -1;
          if (run && l.g === 0) dust(l.x, l.z, '#cbbd9c', 2, 50);
        }
      }
      const s = sin(this.yaw);
      const c = cos(this.yaw);
      let fx = l.x;
      let fz = l.z;
      let fy = this.gy(fx, fz) + l.h[1] + lift;
      let fyaw = l.yaw;
      let fp = lift / u * 90 * (l.g ? 1 : 0.8);
      // 空中では体に引き寄せる。前足は reach で前へ突き出す
      const re = V[K.reach];
      const air = l.g ? this.air : max(this.air, re);
      if (air > 0.01) {
        const h = l.g ? this.i.hips : this.i.chest;
        const bz = l.g ? -1.15 : lerp(0.55, 1.25, re);
        const by = l.g ? -1.15 : lerp(-1.05, -0.85, re);
        qrot(v2, 0, I.wq, h * 4, l.h[0] * (l.g ? 0.85 : lerp(0.85, 1.05, re)), by * u, bz * u);
        fx = lerp(fx, I.wp[h * 3] + v2[0], air);
        fy = lerp(fy, max(fy, I.wp[h * 3 + 1] + v2[1]), air);
        fz = lerp(fz, I.wp[h * 3 + 2] + v2[2], air);
        fyaw = this.yaw;
        fp = lerp(fp, l.g ? 62 : lerp(48, -25, re), air);
      }
      // 後ろ足: かかとは指の付け根から上へ立つ
      let cx = fx;
      let cy = fy;
      let cz = fz;
      if (l.g) {
        const e = (fp * 0.6 + 14 * this.rest) * D;
        const zz = l.up[2] * cos(e) - l.up[1] * sin(e) * -0.35;
        const yy = l.up[1] * cos(e * 0.8);
        cx += sin(fyaw) * zz;
        cz += cos(fyaw) * zz;
        cy += yy;
      }
      this.ik(l, cx, cy, cz, s, c);
      if (l.g) {
        // 足の甲: かかと → 指の付け根
        qeuler(q1, 0, fyaw / D, fp * 0.55, 0);
        put(I, l.b[2], this.ex, this.ey, this.ez, q1, I.scale);
        qeuler(q1, 0, fyaw / D, fp, 0);
        put(I, l.b[3], this.ex + fx - cx, this.ey + fy - cy, this.ez + fz - cz, q1, I.scale);
      } else {
        qeuler(q1, 0, fyaw / D, fp, 0);
        put(I, l.b[2], this.ex, this.ey, this.ez, q1, I.scale);
      }
    }

    // 2本の骨を目標へ届かせる。届かないときは伸びきる
    ik(l, cx, cy, cz, s, c) {
      const I = this.I;
      const i = l.b[0];
      const p = I.model.parent[i];
      const o = I.model.off;
      qrot(v3, 0, I.wq, p * 4, o[i * 3] * I.scale, o[i * 3 + 1] * I.scale, o[i * 3 + 2] * I.scale);
      const ax = I.wp[p * 3] + v3[0];
      const ay = I.wp[p * 3 + 1] + v3[1];
      const az = I.wp[p * 3 + 2] + v3[2];
      let dx = cx - ax;
      let dy = cy - ay;
      let dz = cz - az;
      let d = hypot(dx, dy, dz) || 1e-4;
      const mx = (l.l1 + l.l2) * 0.995;
      const mn = abs(l.l1 - l.l2) + 0.10 * this.u;
      const k = clamp(d, mn, mx) / d;
      dx *= k;
      dy *= k;
      dz *= k;
      d *= k;
      this.ex = ax + dx;
      this.ey = ay + dy;
      this.ez = az + dz;
      // ひじは後ろ外、ひざは前外へ曲がる
      const out = 0.28 + 0.35 * this.rest;
      const fw = l.g ? 1 : -1;
      let qx = s * fw + c * l.sg * out;
      let qy = l.g ? 0.25 : 0.1;
      let qz = c * fw - s * l.sg * out;
      const e = (qx * dx + qy * dy + qz * dz) / (d * d);
      qx -= dx * e;
      qy -= dy * e;
      qz -= dz * e;
      const ql = 1 / (hypot(qx, qy, qz) || 1);
      const a1 = (l.l1 * l.l1 - l.l2 * l.l2 + d * d) / (2 * d);
      const hh = sqrt(max(0, l.l1 * l.l1 - a1 * a1)) * ql;
      const bx = ax + dx / d * a1 + qx * hh;
      const by = ay + dy / d * a1 + qy * hh;
      const bz = az + dz / d * a1 + qz * hh;
      face(q1, c, 0, -s, bx - ax, by - ay, bz - az);
      qmul(q2, 0, q1, 0, l.qa, 0);
      put(I, i, ax, ay, az, q2, I.scale);
      face(q1, c, 0, -s, this.ex - bx, this.ey - by, this.ez - bz);
      qmul(q2, 0, q1, 0, l.qb, 0);
      put(I, l.b[1], bx, by, bz, q2, I.scale);
    }

    // 尾: 付け根に引かれて、遅れて付いてくる節の列
    tails(dt) {
      const { I, K, u, tn, tl } = this;
      const V = this.c.V;
      const t = this.time;
      const i0 = this.tail[0];
      const p = I.model.parent[i0];
      const o = I.model.off;
      qrot(v3, 0, I.wq, p * 4, o[i0 * 3] * I.scale, o[i0 * 3 + 1] * I.scale, o[i0 * 3 + 2] * I.scale);
      tn[0] = I.wp[p * 3] + v3[0];
      tn[1] = I.wp[p * 3 + 1] + v3[1];
      tn[2] = I.wp[p * 3 + 2] + v3[2];
      qrot(v2, 0, I.wq, p * 4, 0, 0, -1);
      let yw = atan2(v2[0], v2[2]);
      let pt = v2[1];
      const stiff = 1 - exp(-(2.6 + 2 * this.air) * dt);
      for (let k = 0; k < 8; k++) {
        const a = k * 3;
        const b = a + 3;
        let dx = tn[b] - tn[a];
        let dy = tn[b + 1] - tn[a + 1];
        let dz = tn[b + 2] - tn[a + 2];
        // 目標の向き: ひとつ前の節から少しずつ曲がる
        const sw = 7 * sin(t * (this.air > 0.5 ? 2.6 : 1.3) - k * 0.55) * (k / 7) * (1 + 1.4 * V[K.tl]);
        const want = yw + (V[K.tc] + sw) * D;
        const cur = atan2(dx, dz);
        let ny = cur + wrap(want - cur) * stiff;
        ny = yw + clamp(wrap(ny - yw), -0.52, 0.52);
        const gr = this.gy(tn[a] + sin(ny) * tl, tn[a + 2] + cos(ny) * tl) + this.tr[k + 1];
        const f = (k + 1) / 8;
        const rise = V[K.tl] * u * 1.1 * f * f * (1 + 0.25 * sin(t * 1.7 - k * 0.4));
        const hang = lerp(tn[a + 1] - 0.30 * tl * (1 - 0.4 * f), tn[a + 1] + (0.12 * sin(t * 2.6 - k * 0.6) - 0.10) * tl, this.air);
        let wy = this.air > 0.5 ? hang : max(gr + rise, hang);
        wy = max(gr, damp(tn[b + 1], wy, 9, dt));
        dy = clamp((wy - tn[a + 1]) / tl, -0.85, 0.85);
        dy = clamp(dy, pt - 0.45, pt + 0.45);
        const h = sqrt(1 - dy * dy);
        dx = sin(ny) * h;
        dz = cos(ny) * h;
        tn[b] = tn[a] + dx * tl;
        tn[b + 1] = tn[a + 1] + dy * tl;
        tn[b + 2] = tn[a + 2] + dz * tl;
        // 骨は -Z へ伸びる形で作ってあるので、前(+Z)は進む向きの逆
        face(q1, -cos(ny), 0, sin(ny), -dx, -dy, -dz);
        const ro = V[K.rol] * (1 - f);
        if (abs(ro) > 0.5) {
          qeuler(q2, 0, 0, 0, ro);
          qmul(q1, 0, q1, 0, q2, 0);
        }
        put(I, this.tail[k], tn[a], tn[a + 1], tn[a + 2], q1, I.scale);
        yw = ny;
        pt = dy;
      }
    }

    // 翼に透ける光。太陽と視点が膜の反対側にあるときだけ明るくする(膜の自影で透過が消えるのを補う)
    light() {
      const { I, K } = this;
      const V = this.c.V;
      const pal = I.pal;
      if (!pal) return;
      const env = gfx.env && gfx.env.env;
      const cam = gfx.camera && gfx.camera.pos;
      for (const w of this.wing) {
        const sl = (w.sg > 0 ? 1 : 7) * 4;
        let g = 1;
        if (env && cam) {
          const i = w.id[3];
          qrot(v3, 0, I.wq, i * 4, 0, 1, 0);
          const a = v3[0] * env.keyDir[0] + v3[1] * env.keyDir[1] + v3[2] * env.keyDir[2];
          const x = cam[0] - I.wp[i * 3];
          const y = cam[1] - I.wp[i * 3 + 1];
          const z = cam[2] - I.wp[i * 3 + 2];
          const b = (v3[0] * x + v3[1] * y + v3[2] * z) / (hypot(x, y, z) || 1);
          g = 1 + 1.3 * smooth(0.02, 0.35, -a * b * 1.6) * (1 - 0.6 * V[K.fold]);
        }
        const k = this['g' + sl] = lerp(this['g' + sl] || g, g, 0.2);
        pal[sl] = k * 1.10;
        pal[sl + 1] = k * 0.96;
        pal[sl + 2] = k * 0.86;
      }
      const e = max(0.05, 0.75 + 2.0 * V[K.glow] + 0.12 * sin(this.time * 2.2));
      pal[36] = pal[37] = pal[38] = e;
    }
  }

  // ======== 深潭の主 ========
  // その場から動かない巨体。沈んだ姿(sleep)からせり上がり、触手が残る間は口を閉じて身を引き(guard)、
  // 触手を失うと口を開けて前へ倒れ込む(open: 弱点)。眼は1つずつ別々に相手を追う。
  class Kraken extends Base {
    constructor(I, o) {
      super(I);
      void o;
      const M = I.model;
      const m = M.meta.kraken;
      this.u = I.scale * (M.meta.bake || 1);
      this.acts = { rise: 2.4, pull: 2.2, tell: 0.6, ink: 1.1, flinch: 0.5, roar: 1.8, down: 2.6, bite: 2.3, death: 3.6 };
      this.mode = 'sleep';
      this.open0 = m.open;
      this.pet = m.pet;
      this.eyes = m.eyes;
      this.az = m.arms;
      const id = n => M.id[n];
      this.i = { base: id('base'), mid: id('mid'), head: id('head'), mantle: id('mantle'), finL: id('finL'), finR: id('finR') };
      this.pb = [0, 1, 2, 3].map(k => id('pet' + k));
      this.eb = m.eyes.map((_, k) => id('eye' + k));
      this.lb = [id('lid0'), id('lid1')];
      this.ab = m.arms.map((_, k) => [0, 1, 2].map(j => id('a' + k + j)));
      this.ev = m.eyes.map(() => new Float32Array([0, 0, 1, 1, 0])); // 向き xyz・開き・次に目をやる時刻
      this.c = new Channels(['rise', 'lean', 'ly', 'rol', 'hp', 'mp', 'open', 'lid', 'arm', 'curl', 'fan', 'glow', 'eye', 'puff']);
      this.K = this.c.id;
      this.yaw = I.yaw;
      this.wk = 3;
      this.shiver = 0;
      this.dead = 0;
      this.targets(0);
      this.c.snap();
    }

    hit(angle, power) {
      const a = wrap(PI / 2 - angle - this.yaw);
      const { W } = this.c;
      const K = this.K;
      const k = power || 1;
      W[K.lean] += cos(a) * -40 * k;
      W[K.rol] += sin(a) * 40 * k;
      W[K.lid] += 5 * k;
      W[K.puff] += 0.8 * k;
      this.shiver = min(1, this.shiver + 0.6 * k);
    }

    update(dt) {
      const { I } = this;
      dt = min(dt, 0.12);
      this.time += dt;
      const e = wrap(I.yaw - this.yaw);
      const rate = this.mode === 'sleep' || this.act && this.act.name === 'death' ? 0 : this.act && this.act.name === 'bite' ? 2.4 : 1.1;
      this.vy = damp(this.vy || 0, clamp(e * 2.2, -rate, rate), 5, dt);
      this.yaw += this.vy * dt;
      this.targets(dt);
      this.pose(dt);
    }

    targets(dt) {
      const { K, u } = this;
      const T = this.c.T;
      const t = this.time;
      const p = this.tick(dt);
      const a = this.act;
      const name = a ? a.name : '';
      const br = sin(t * 0.9);
      let ly = 0;
      if (this.look) ly = clamp(wrap(atan2(this.look[0] - this.I.pos[0], this.look[2] - this.I.pos[2]) - this.yaw) / D, -50, 50);
      const sl = this.mode === 'sleep';
      const op = this.mode === 'open';
      T[K.rise] = (sl ? -4.35 : op ? -0.35 : 0) * u + 0.10 * u * br;
      T[K.lean] = sl ? -4 : op ? 13 + 2.5 * br : -5 + 2 * br;
      T[K.ly] = sl ? 0 : ly * 0.7 + 5 * sin(t * 0.47);
      T[K.rol] = sl ? 0 : (op ? 5 : 3) * sin(t * 0.61);
      T[K.hp] = sl ? 0 : op ? 7 : -2;
      T[K.mp] = 5 * sin(t * 0.9 - 0.9) + (op ? 10 : 0);
      T[K.open] = sl ? -4 : op ? 40 + 9 * sin(t * 1.9) : 3 + 3 * sin(t * 1.3);
      T[K.lid] = sl ? 1 : op ? 0.18 : 0.46;
      T[K.arm] = op ? 0.5 : 0.1;
      T[K.curl] = 1;
      T[K.fan] = sl ? 0 : 0.6 + 0.2 * br;
      T[K.glow] = op ? 0.6 + 0.3 * sin(t * 3) : 0;
      T[K.eye] = sl ? 0.72 : op ? 1.10 : 0.98;
      T[K.puff] = 0.02 * br;
      const ti = this.tired || 0; // 残りわずか: まぶたが落ち、傾いで喘ぐ
      if (ti > 0.01) {
        T[K.lid] += ti * 0.3;
        T[K.lean] += ti * (7 + 5 * sin(t * 2.6));
        T[K.rol] += ti * 6 * sin(t * 1.1);
        T[K.puff] += ti * 0.04 * sin(t * 2.6);
      }
      let w = 3.2;
      let z = 0.85;
      if (name === 'rise') { // 海底を割ってせり上がり、口を開いて吠える
        const up = smooth(0.02, 0.45, p);
        const r = pulse(0.38, 0.50, 0.84, 1, p);
        T[K.rise] = lerp(-4.35, 0.45 * r, up) * u;
        T[K.lean] = lerp(-4, -13, up) + 6 * r;
        T[K.hp] = -9 * r;
        T[K.open] = lerp(0, 58, r) + 4 * r * sin(t * 33);
        T[K.lid] = 1 - smooth(0.30, 0.42, p);
        T[K.eye] = lerp(0.72, 1.14, smooth(0.3, 0.45, p));
        T[K.arm] = r;
        T[K.fan] = 1.3 * r;
        T[K.glow] = r;
        T[K.puff] = 0.06 * r;
        T[K.ly] = 5 * sin(t * 4) * r;
        w = 5.5;
        this.shiver = max(this.shiver, 0.8 * r + 0.4 * (1 - up));
        if (this.once(0.05, p, 1)) this.foam(26, 220);
        if (this.once(0.28, p, 2)) this.foam(18, 160);
      } else if (name === 'roar') {
        const r = pulse(0.1, 0.3, 0.8, 1, p);
        T[K.lean] = -8 * r;
        T[K.open] = 8 + 50 * r;
        T[K.fan] = 1.3 * r;
        T[K.arm] = r;
        w = 6;
        this.shiver = max(this.shiver, 0.7 * r);
      } else if (name === 'tell') { // 吸い込む前に、大きく身を縮める
        const k = smooth(0, 0.8, p);
        T[K.puff] = -0.10 * k;
        T[K.lean] = -12 * k;
        T[K.open] = -4;
        T[K.fan] = 0;
        T[K.arm] = 0;
        w = 7;
      } else if (name === 'pull') { // 渦潮: 口を開ききって吸い込む
        const k = pulse(0, 0.10, 0.86, 1, p);
        T[K.lean] = 17 * k;
        T[K.hp] = 6 * k;
        T[K.open] = lerp(4, 62, k) + 5 * k * sin(t * 15);
        T[K.puff] = 0.07 * k * (1 + 0.5 * sin(t * 15));
        T[K.arm] = 1.25 * k;
        T[K.fan] = 1.2 * k;
        T[K.eye] = 1.16;
        T[K.lid] = 0;
        T[K.glow] = 1.2 * k;
        w = 7;
        this.shiver = max(this.shiver, 0.25 * k);
      } else if (name === 'ink') {
        const k = pulse(0, 0.25, 0.32, 0.45, p);
        const s = pulse(0.32, 0.42, 0.75, 1, p);
        T[K.puff] = 0.12 * k - 0.10 * s;
        T[K.open] = 60 * s;
        T[K.lean] = -10 * k + 14 * s;
        w = 9;
        if (this.once(0.36, p, 1)) for (let i = 0; i < 8; i++) dust(this.I.pos[0] + sin(this.yaw + (i - 4) * 0.3) * 2.6 * u, this.I.pos[2] + cos(this.yaw + (i - 4) * 0.3) * 2.6 * u, '#0c1020', 5, 170);
      } else if (name === 'bite') { // 噛み砕き: 大きく身を反らして口を開き(0.95秒)、前へ叩きつけて、しばらく伏せる
        const up = smooth(0, 0.30, p) * (1 - smooth(0.37, 0.42, p));
        const dn = smooth(0.37, 0.42, p) * (1 - smooth(0.74, 1, p));
        T[K.rise] = (0.5 * up - 0.9 * dn) * u;
        T[K.lean] = -27 * up + 44 * dn;
        T[K.hp] = -14 * up + 22 * dn;
        T[K.mp] = 16 * up - 12 * dn;
        T[K.open] = 14 + 50 * up - 12 * dn + 3 * up * sin(t * 24);
        T[K.lid] = 0.1 + 0.4 * dn;
        T[K.eye] = 1.16;
        T[K.arm] = 1.2 * up;
        T[K.fan] = 1.3 * up;
        T[K.glow] = 1.3 * up;
        w = p > 0.36 && p < 0.5 ? 17 : 6;
        this.shiver = max(this.shiver, 0.5 * up);
        if (this.once(0.41, p, 1)) this.foam(26, 230);
      } else if (name === 'down') { // 崩れる: 前へうなだれ、口の奥の光をさらけ出す
        const f = smooth(0, 0.14, p) * (1 - smooth(0.80, 0.98, p));
        const th = pulse(0.18, 0.28, 0.66, 0.78, p);
        T[K.rise] = -1.15 * f * u;
        T[K.lean] = 30 * f + 5 * th * sin(t * 3.1);
        T[K.rol] = 12 * f * sin(t * 1.7);
        T[K.hp] = 16 * f;
        T[K.mp] = 14 * th * sin(t * 3.4);
        T[K.open] = 4 + 58 * f + 7 * th * sin(t * 6);
        T[K.lid] = 0.2 + 0.55 * f;
        T[K.arm] = 0.2 * (1 - f);
        T[K.fan] = 0;
        T[K.glow] = 1.3 * f;
        w = 8;
        this.shiver = max(this.shiver, 0.4 * th);
        if (this.once(0.12, p, 1)) this.foam(24, 200);
      } else if (name === 'flinch') {
        T[K.lid] = 0.9;
        T[K.open] = 14;
        T[K.lean] = -12;
        w = 9;
      } else if (name === 'death') {
        const up = pulse(0, 0.10, 0.30, 0.42, p);
        const th = pulse(0.08, 0.16, 0.36, 0.52, p);
        const dn = smooth(0.34, 0.94, p);
        const s = this.I.uid & 1 ? 1 : -1;
        T[K.rise] = (0.5 * up - 7.6 * dn * sqrt(dn)) * u;
        T[K.lean] = -20 * up + 12 * th * sin(t * 6) + 16 * dn;
        T[K.rol] = 11 * th * sin(t * 4.7) + s * 34 * smooth(0.36, 0.8, p);
        T[K.ly] = 14 * th * sin(t * 3.6);
        T[K.mp] = 20 * th * sin(t * 5.5) + 24 * dn;
        T[K.open] = 66 * up + 12 * th * sin(t * 13) + 34 * smooth(0.36, 0.5, p);
        T[K.lid] = smooth(0.40, 0.56, p) * 0.75;
        T[K.eye] = 1.2 - 0.3 * smooth(0.3, 0.6, p);
        T[K.arm] = 1.3 * up;
        T[K.fan] = 1.3 * up;
        T[K.glow] = up - smooth(0.35, 0.6, p);
        w = 6;
        z = 0.75;
        this.dead = smooth(0.14, 0.60, p);
        this.shiver = max(this.shiver, 0.9 * th);
        if (this.once(0.12, p, 1)) this.foam(20, 200);
        if (this.once(0.50, p, 2)) this.foam(26, 190);
        if (this.once(0.72, p, 4)) this.foam(20, 130);
      }
      this.wk = dt > 0 ? lerp(this.wk, w, 1 - exp(-20 * dt)) : w;
      this.c.step(dt, this.wk, z);
      this.shiver = damp(this.shiver, 0, 4, dt);
    }

    foam(n, v) {
      const { I, u } = this;
      dust(I.pos[0], I.pos[2], '#a8d8ff', n, v);
      for (let i = 0; i < 8; i++) dust(I.pos[0] + cos(i * 0.79) * 2.3 * u, I.pos[2] + sin(i * 0.79) * 2.3 * u, i & 1 ? '#6f87a0' : '#bfe2ff', 3, v * 0.45);
    }

    pose(dt) {
      const { I, K, u, i } = this;
      const V = this.c.V;
      const Q = I.q;
      const t = this.time;
      const sh = this.shiver;
      const pf = V[K.puff];
      put(I, 0, I.pos[0], I.pos[1], I.pos[2], Z4, I.scale);
      qeuler(q1, 0, this.yaw / D, V[K.lean] * 0.25, V[K.rol] * 0.3);
      put(I, i.base, I.pos[0], this.gy(I.pos[0], I.pos[2]) + 0.2 * u + V[K.rise], I.pos[2], q1, I.scale * (1 + 0.5 * pf));
      const S = I.scale;
      qeuler(Q, i.mid * 4, V[K.ly] * 0.35, V[K.lean] * 0.40, V[K.rol] * 0.35 + 1.5 * sh * sin(t * 31));
      fk(I, i.mid);
      I.ws[i.mid] = S * (1 + pf);
      qeuler(Q, i.head * 4, V[K.ly] * 0.65, V[K.lean] * 0.35 + V[K.hp], V[K.rol] * 0.35 + 1.5 * sh * sin(t * 37 + 1));
      fk(I, i.head);
      I.ws[i.head] = S * (1 + 0.6 * pf);
      qeuler(Q, i.mantle * 4, 4 * sin(t * 0.8 - 1), V[K.mp], 3 * sin(t * 0.7));
      fk(I, i.mantle);
      I.ws[i.mantle] = S * (1 - 0.5 * pf + 0.015 * sin(t * 1.8));
      // 花びら状のあご: 付け根の接線を軸に開く
      for (let k = 0; k < 4; k++) {
        const a = this.pet[k] * D;
        const h = (V[K.open] - this.open0 + (4 + 3 * sh) * sin(t * (2.3 + 0.4 * k) + k * 1.7)) * D / 2;
        const s = sin(h);
        const b = this.pb[k] * 4;
        Q[b] = -sin(a) * s;
        Q[b + 1] = cos(a) * s;
        Q[b + 2] = 0;
        Q[b + 3] = cos(h);
        fk(I, this.pb[k]);
      }
      this.look3(dt);
      // ひれ: ゆっくりあおぐ
      const fl = 14 * sin(t * 1.5) + 34 * (V[K.fan] - 0.6);
      qeuler(Q, i.finL * 4, -fl - 12, 0, 8 * sin(t * 1.5 - 0.8));
      fk(I, i.finL);
      qeuler(Q, i.finR * 4, fl + 12, 0, -8 * sin(t * 1.5 - 0.8));
      fk(I, i.finR);
      // 腕: 地をはい、吸い込むときは前へ集まる
      for (let k = 0; k < this.ab.length; k++) {
        const az = this.az[k];
        const f = V[K.arm];
        const to = (az > 0 ? 1 : -1) * (24 + 6 * k) - az;
        for (let j = 0; j < 3; j++) {
          const w = sin(t * (1.1 + 0.13 * k) - j * 0.9 + k * 2.1);
          const pit = j === 0 ? 14 - 22 * f + 5 * w : j === 1 ? -4 + 9 * w - 8 * f : -22 * V[K.curl] + 14 * w;
          const yw = (j === 0 ? to * 0.55 * min(1, f) : to * 0.20 * min(1, f)) + 11 * sin(t * (0.9 + 0.1 * k) - j + k);
          qeuler(q1, 0, az, pit, 0);
          qeuler(q2, 0, -az + yw, 0, 0);
          qmul(Q, this.ab[k][j] * 4, q1, 0, q2, 0);
          fk(I, this.ab[k][j]);
        }
      }
      // 光: 眼と口の明るさ
      const pal = I.pal;
      if (pal) {
        const e = max(0.03, (1 + 0.12 * sin(t * 2.7)) * (1 - 0.97 * this.dead) * (this.mode === 'sleep' ? 0.35 : 1));
        pal[32] = pal[33] = pal[34] = e;
        const g = 1 + 0.45 * max(-0.5, V[K.glow]);
        pal[24] = g;
        pal[25] = pal[26] = 1 + 0.15 * max(-0.5, V[K.glow]);
      }
    }

    // 眼を1つずつ相手へ向ける。大きい2つは必ず追い、小さい眼は気まぐれに遅れて追う
    look3(dt) {
      const { I, K } = this;
      const V = this.c.V;
      const h = this.i.head * 4;
      const t = this.time;
      q2[0] = -I.wq[h];
      q2[1] = -I.wq[h + 1];
      q2[2] = -I.wq[h + 2];
      q2[3] = I.wq[h + 3];
      const M = I.model;
      for (let k = 0; k < this.eb.length; k++) {
        const n = this.eyes[k];
        const s = this.ev[k];
        const b = this.eb[k];
        const o = b * 3;
        const hs = I.ws[this.i.head];
        qrot(v3, 0, I.wq, h, M.off[o] * hs, M.off[o + 1] * hs, M.off[o + 2] * hs);
        let x = n[0];
        let y = n[1];
        let z = n[2];
        if (this.look) {
          const dx = this.look[0] - I.wp[this.i.head * 3] - v3[0];
          const dy = this.look[1] - I.wp[this.i.head * 3 + 1] - v3[1];
          const dz = this.look[2] - I.wp[this.i.head * 3 + 2] - v3[2];
          const l = 1 / (hypot(dx, dy, dz) || 1);
          qrot(v2, 0, q2, 0, dx * l, dy * l, dz * l);
          if (k > 1 && t > s[4]) {
            s[4] = t + 0.4 + Math.random() * 2.6;
            s[3] = Math.random() < 0.3 ? 0 : 1;
          }
          const f = k < 2 ? 1 : s[3];
          x = lerp(n[0], v2[0], f);
          y = lerp(n[1], v2[1], f);
          z = lerp(n[2], v2[2], f);
        }
        // 眼窩から外れない範囲(およそ 34 度)に収める
        const l = 1 / (hypot(x, y, z) || 1);
        x *= l;
        y *= l;
        z *= l;
        const c = x * n[0] + y * n[1] + z * n[2];
        const lim = 0.83;
        if (c < lim) {
          let px = x - n[0] * c;
          let py = y - n[1] * c;
          let pz = z - n[2] * c;
          const pl = 0.558 / (hypot(px, py, pz) || 1);
          px *= pl;
          py *= pl;
          pz *= pl;
          x = n[0] * lim + px;
          y = n[1] * lim + py;
          z = n[2] * lim + pz;
        }
        const r = 1 - exp(-(k < 2 ? 9 : 16) * dt);
        if (dt === 0 || s[0] === 0 && s[1] === 0) {
          s[0] = n[0];
          s[1] = n[1];
          s[2] = n[2];
        }
        s[0] += (x - s[0]) * r;
        s[1] += (y - s[1]) * r;
        s[2] += (z - s[2]) * r;
        // n → s への最短回転
        const m = 1 / (hypot(s[0], s[1], s[2]) || 1);
        const ax = (n[1] * s[2] - n[2] * s[1]) * m;
        const ay = (n[2] * s[0] - n[0] * s[2]) * m;
        const aw = (n[0] * s[1] - n[1] * s[0]) * m;
        const w = 1 + (n[0] * s[0] + n[1] * s[1] + n[2] * s[2]) * m;
        const q = 1 / hypot(ax, ay, aw, w);
        I.q[b * 4] = ax * q;
        I.q[b * 4 + 1] = ay * q;
        I.q[b * 4 + 2] = aw * q;
        I.q[b * 4 + 3] = w * q;
        const bl = k < 2 ? 0 : pulse(0, 0.03, 0.05, 0.09, (t * (0.11 + 0.013 * k) + k * 0.37) % 1);
        I.bs[b] = clamp(V[K.eye], 0.68, 1.2) * (1 - 0.28 * bl) * (k > 1 ? 1 - 0.3 * smooth(k / 14, k / 14 + 0.15, this.dead) : 1);
        fk(I, b);
      }
      for (let k = 0; k < 2; k++) {
        const n = this.eyes[k];
        const bl = pulse(0, 0.02, 0.03, 0.06, (t * 0.16 + k * 0.5) % 1);
        const a = clamp(V[K.lid] + bl, -0.15, 1) * 66 * D / 2;
        // 上から前へかぶさる軸 = 上 × 向き
        const l = 1 / (hypot(n[2], n[0]) || 1);
        const s = sin(a);
        const b = this.lb[k];
        I.q[b * 4] = n[2] * l * s;
        I.q[b * 4 + 1] = 0;
        I.q[b * 4 + 2] = -n[0] * l * s;
        I.q[b * 4 + 3] = cos(a);
        I.bs[b] = I.bs[this.eb[k]] > 1 ? I.bs[this.eb[k]] : 1;
        fk(I, b);
      }
    }
  }

  // ======== 触手 ========
  // 根もと → 3つの制御点 で描いた曲線に沿って骨を並べる。叩きつけは、先端が決まった時刻に決まった場所へ落ちる。
  class Tentacle extends Base {
    constructor(I, o) {
      super(I);
      void o;
      const M = I.model;
      const m = M.meta.tentacle;
      this.u = I.scale * (M.meta.bake || 1);
      this.n = m.n;
      this.len = m.len * this.u;
      this.acts = { slam: 1.0, shot: 0.55, tell: 0.5, flinch: 0.4, death: 1.7 };
      this.b = Int16Array.from({ length: m.n }, (_, i) => M.id['b' + i]);
      this.c = new Channels(['x1', 'y1', 'z1', 'x2', 'y2', 'z2', 'x3', 'y3', 'z3', 'curl', 'fat', 'sink']);
      this.K = this.c.id;
      this.grow = 0;
      this.yaw = I.yaw;
      this.wk = 5;
      this.shiver = 0;
      this.hx = 0;
      this.hz = 3;
      this.T3 = new Float32Array((m.n + 1) * 3);
      this.sp = new Float32Array(40 * 4);
      this.seed = Math.random() * 9;
      this.targets(0);
      this.c.snap();
    }

    hit(angle, power) {
      const a = wrap(PI / 2 - angle - this.yaw);
      const { W } = this.c;
      const K = this.K;
      const k = (power || 1) * this.u;
      W[K.x3] += sin(a) * 9 * k;
      W[K.z3] += cos(a) * 9 * k;
      W[K.x2] += sin(a) * 6 * k;
      W[K.z2] += cos(a) * 6 * k;
      this.shiver = min(1, this.shiver + 0.7);
    }

    // x, z は世界座標。dur のうち 0.55 秒ちょうどで着地する
    slam(x, z) {
      this.wx = x;
      this.wz = z;
      this.play('slam');
      this.from = this.from || new Float32Array(9);
      this.from.set(this.c.V.subarray(0, 9));
    }

    update(dt) {
      const { I } = this;
      dt = min(dt, 0.12);
      this.time += dt;
      this.grow = min(1, this.grow + dt / 0.95);
      const n = this.act ? this.act.name : '';
      const want = n === 'slam' ? atan2(this.wx - I.pos[0], this.wz - I.pos[2]) : I.yaw;
      if (n !== 'death') this.yaw = dampA(this.yaw, want, n === 'slam' ? 14 : 3.5, dt);
      this.targets(dt);
      this.place();
    }

    targets(dt) {
      const { K, u } = this;
      const { T, V } = this.c;
      const t = this.time + this.seed;
      const p = this.tick(dt);
      const a = this.act;
      const name = a ? a.name : '';
      const set = (x1, y1, z1, x2, y2, z2, x3, y3, z3) => {
        T[0] = x1 * u;
        T[1] = y1 * u;
        T[2] = z1 * u;
        T[3] = x2 * u;
        T[4] = y2 * u;
        T[5] = z2 * u;
        T[6] = x3 * u;
        T[7] = y3 * u;
        T[8] = z3 * u;
      };
      const s1 = sin(t * 0.9);
      const s2 = sin(t * 1.27 + 1);
      set(0.15 * s2, 2.0, -0.45, 0.9 * s1, 5.0 + 0.2 * s2, -1.5 + 0.3 * s2, 1.0 * sin(t * 0.9 - 0.7), 5.0 + 0.3 * s1, 0.9 + 0.45 * s2);
      T[K.curl] = 16 + 9 * sin(t * 1.6);
      T[K.fat] = 1;
      T[K.sink] = 0;
      let w = 4;
      let z = 0.75;
      if (name === 'tell') { // 引き絞る
        const k = smooth(0, 0.8, p);
        set(0, 2.2, -0.7 * k, 0, 5.2, -2.2 * k, 0.2 * s1, 5.6, -1.4 * k);
        T[K.curl] = 24;
        T[K.fat] = 1 + 0.10 * k * (1 + 0.6 * sin(t * 24));
        w = 7;
      } else if (name === 'shot') { // しならせて弾く
        const k = pulse(0, 0.12, 0.4, 1, p);
        set(0, 2.0, 0.2 * k, 0, 4.4, 1.5 * k, 0, 3.6, 3.6 * k + 0.8 * (1 - k));
        T[K.curl] = -10 * k;
        w = 17;
        z = 0.6;
      } else if (name === 'flinch') {
        set(0.6 * s2, 1.9, -0.6, 1.3 * s1, 4.2, -1.2, 1.4 * s2, 3.6, 0.4);
        T[K.curl] = 34;
        w = 8;
      } else if (name === 'death') { // 力が抜けて横ざまに倒れ、海底へ引き込まれる
        const f = smooth(0.08, 0.42, p);
        const q = this.I.uid & 1 ? 1 : -1;
        const e = pulse(0, 0.08, 0.16, 0.26, p);
        set(q * 0.4 * f, lerp(2.2, 1.5, f), -0.4, q * 2.0 * f, lerp(5.6, 1.2, f), 0.4 * f, q * 4.0 * f, lerp(6.0 + e, 0.22, f), 1.0 * f + 1.2 * e);
        T[K.curl] = 30 * e + 8 * f;
        T[K.fat] = 1 - 0.42 * smooth(0.35, 1, p);
        T[K.sink] = -3.0 * u * smooth(0.55, 1, p) ** 1.5;
        this.shiver = max(this.shiver, e);
        w = 8;
        if (this.once(0.42, p, 1)) dust(this.I.pos[0], this.I.pos[2], '#6f87a0', 12, 110);
      }
      if (name === 'slam') {
        // 時刻で決まる曲線(ばねを通さない)
        const dx = this.wx - this.I.pos[0];
        const dz = this.wz - this.I.pos[2];
        const d = clamp(hypot(dx, dz), 1.0 * u, 6.1 * u);
        const tm = a.t;
        const F = this.from;
        const up = smooth(0, 0.30, tm);
        const go = clamp((tm - 0.32) / 0.23, 0, 1) ** 1.8;
        const back = smooth(0.80, 1.0, tm);
        const g = this.gy(this.wx, this.wz) - this.I.pos[1];
        const R = [0, 2.3 * u, -0.6 * u, 0, 5.4 * u, -2.0 * u, 0, 6.6 * u, -2.6 * u];
        const E = this.E || (this.E = new Float32Array(9));
        const slack = max(0, 6.0 * u - d); // 近い相手には高い弧を描いて落とす
        E[0] = 0;
        E[1] = (1.3 + 0.0) * u + slack * 0.42;
        E[2] = 0.08 * d - slack * 0.12;
        E[3] = 0;
        E[4] = 1.35 * u + slack * 0.72;
        E[5] = d * 0.72 + slack * 0.05;
        E[6] = 0;
        E[7] = g + 0.16 * u;
        E[8] = d;
        const f1 = min(1, go * 1.35);
        for (let i = 0; i < 9; i++) {
          const r = lerp(F[i], R[i], up);
          V[i] = lerp(r, E[i], i < 6 ? f1 : go);
          if (i === 4) V[i] += sin(go * PI) * 1.2 * u;
          if (back > 0) V[i] = lerp(V[i], T[i], back * 0.35);
          this.c.W[i] = 0;
        }
        V[K.curl] = lerp(18 * up, 0, go);
        V[K.fat] = 1 + 0.08 * up;
        V[K.sink] = 0;
        if (this.once(0.55, p, 1)) {
          dust(this.wx, this.wz, '#8fa6bf', 14, 170);
          this.shiver = 1;
        }
      } else {
        this.wk = dt > 0 ? lerp(this.wk, w, 1 - exp(-25 * dt)) : w;
        this.c.step(dt, this.wk, z);
      }
      this.shiver = damp(this.shiver, 0, 6, dt);
    }

    place() {
      const { I, K, u, n, sp, T3 } = this;
      const V = this.c.V;
      const gr = smooth(0, 1, this.grow);
      const s = sin(this.yaw);
      const c = cos(this.yaw);
      // 曲線を細かく刻み、長さで等分する
      const m = 39;
      let L = 0;
      for (let i = 0; i <= m; i++) {
        const t = i / m;
        const a = (1 - t) ** 3;
        const b1 = 3 * t * (1 - t) ** 2;
        const b2 = 3 * t * t * (1 - t);
        const b3 = t * t * t;
        const o = i * 4;
        void a;
        sp[o] = b1 * V[0] + b2 * V[3] + b3 * V[6];
        sp[o + 1] = b1 * V[1] + b2 * V[4] + b3 * V[7];
        sp[o + 2] = b1 * V[2] + b2 * V[5] + b3 * V[8];
        if (i) L += hypot(sp[o] - sp[o - 4], sp[o + 1] - sp[o - 3], sp[o + 2] - sp[o - 2]);
        sp[o + 3] = L;
      }
      const seg = L / n;
      let j = 0;
      for (let i = 0; i <= n; i++) {
        const d = i * seg;
        while (j < m - 1 && sp[j * 4 + 7] < d) j++;
        const f = clamp((d - sp[j * 4 + 3]) / max(1e-6, sp[j * 4 + 7] - sp[j * 4 + 3]), 0, 1);
        for (let k = 0; k < 3; k++) T3[i * 3 + k] = lerp(sp[j * 4 + k], sp[j * 4 + 4 + k], f);
      }
      const st = L / this.len; // 伸び縮み
      const fat = V[K.fat] * clamp(1 / sqrt(max(0.4, st)), 0.86, 1.14) * lerp(0.55, 1, gr);
      const by = this.gy(I.pos[0], I.pos[2]) + V[K.sink] - (1 - gr) * 4.6 * u;
      put(I, 0, I.pos[0], I.pos[1], I.pos[2], Z4, I.scale);
      // 表(吸盤)の向きは根もとから順に、ねじれないように運ぶ
      let fx = 0;
      let fy = 0;
      let fz = 1;
      let px = 0;
      let py = 0;
      let pz = 0;
      let bend = 0;
      const t0 = this.time + this.seed;
      for (let i = 0; i < n; i++) {
        const a = i * 3;
        let tx = T3[a + 3] - T3[a];
        let ty = T3[a + 4] - T3[a + 1];
        let tz = T3[a + 5] - T3[a + 2];
        const l = 1 / (hypot(tx, ty, tz) || 1);
        tx *= l;
        ty *= l;
        tz *= l;
        if (i === 0) {
          tx *= 0.4;
          tz *= 0.4;
          ty = max(0.5, ty);
          const q = 1 / hypot(tx, ty, tz);
          tx *= q;
          ty *= q;
          tz *= q;
        }
        let d = fx * tx + fy * ty + fz * tz;
        fx -= tx * d;
        fy -= ty * d;
        fz -= tz * d;
        d = 1 / (hypot(fx, fy, fz) || 1);
        fx *= d;
        fy *= d;
        fz *= d;
        // 先ほど強く巻く
        let ux = tx;
        let uy = ty;
        let uz = tz;
        let gx = fx;
        let gy = fy;
        let gz = fz;
        if (i > n - 6) {
          bend += (V[K.curl] + 6 * this.shiver * sin(t0 * 40 + i)) * D;
          const cb = cos(bend);
          const sb = sin(bend);
          ux = tx * cb + fx * sb;
          uy = ty * cb + fy * sb;
          uz = tz * cb + fz * sb;
          gx = fx * cb - tx * sb;
          gy = fy * cb - ty * sb;
          gz = fz * cb - tz * sb;
        }
        // 左 = 接線 × 表
        const X = uy * gz - uz * gy;
        const Y = uz * gx - ux * gz;
        const Z = ux * gy - uy * gx;
        qbasis(q1, 0, c * X + s * Z, Y, c * Z - s * X, c * ux + s * uz, uy, c * uz - s * ux, c * gx + s * gz, gy, c * gz - s * gx);
        const pulse2 = 1 + 0.035 * sin(t0 * 3.2 - i * 0.7);
        put(I, this.b[i], I.pos[0] + c * px + s * pz, by + py, I.pos[2] + c * pz - s * px, q1, I.scale * fat * pulse2);
        px += ux * seg;
        py += uy * seg;
        pz += uz * seg;
      }
    }
  }

  // ======== 窓口 ========
  const rigs = { serpent: Serpent, dragon: Dragon, kraken: Kraken, tentacle: Tentacle };
  const attach0 = gfx.anim.attach;
  gfx.anim.attach = (I, o) => {
    const R = rigs[I.model.meta.rig];
    return R ? new R(I, o || {}) : attach0(I, o);
  };
  gfx.great = { rigs, Base, Channels, fk, put, face, dust, wrap, dampA, pulse, Serpent, SNAKES, Dragon, Kraken, Tentacle };
})();
