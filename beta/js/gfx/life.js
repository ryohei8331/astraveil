'use strict';
// ASTRAVEIL フル3D: 小さな命。小鳥・渡り鳥・かもめ・蝶・とんぼ・魚・蛙・野うさぎ・鹿・蟹・猫・にわとり・くらげ・魚の群れ。
//
// 体は種類ごとに1つの小さな網で、骨の代わりに「羽・脚・首・尾」の印を頂点に持たせ、曲げるのは頂点シェーダ。
// 同じ種類は何匹いても描画1回。戦いや当たりには関わらない(見るためだけの物)。
// 種類と数は LAND(土地)と ZONE(場所ごとの上書き)で決める。
(() => {
  const X = G.gfx;
  const W = X.world;
  const N = X.noise;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mix = (a, b, t) => a + (b - a) * t;
  const ss = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const rnd = (a = 1, b = 0) => b + Math.random() * (a - b);
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

  // ======== 形 ======== x=右 y=上 z=前。印: 0 胴 1 羽 2 尾のしなり 3 前脚 4 後脚 5 首 6 かさ(くらげ) 7 蝶の羽
  const LIN = h => X.lin(h);
  class Shape {
    constructor() {
      this.p = [];
      this.n = [];
      this.c = [];
      this.b = [];
      this.i = [];
      this.bone = [0, 0, 0, 0]; // 種類, 付け根の高さ, 付け根の前後, ひじまでの長さ
    }
    v(p, n, c) {
      this.p.push(p[0], p[1], p[2]);
      this.n.push(n[0], n[1], n[2]);
      this.c.push(c[0], c[1], c[2], c[3] || 0);
      this.b.push(...this.bone);
      return this.p.length / 3 - 1;
    }
    // 平たい多角形(羽・ひれ・耳)。c は1色か頂点ごとの色
    poly(ps, c, mirror) {
      for (const s of mirror ? [1, -1] : [1]) {
        const q = ps.map(p => [p[0] * s, p[1], p[2]]);
        const u = [0, 1, 2].map(k => q[1][k] - q[0][k]);
        const w = [0, 1, 2].map(k => q[2][k] - q[0][k]);
        let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        const l = Math.hypot(...n) || 1;
        n = n.map(t => t / l);
        if (n[1] < 0) n = n.map(t => -t);
        const k = q.map((p, j) => this.v(p, n, Array.isArray(c[0]) ? c[j] : c));
        for (let j = 2; j < k.length; j++) this.i.push(k[0], k[j - 1], k[j]);
      }
      return this;
    }
    // 輪切りをつないだ胴。rings: [前後, 高さ, 半幅, 半高, 色, 左右]
    loft(rings, sides, mirror) {
      for (const s of mirror ? [1, -1] : [1]) {
        const rows = rings.map((r, j) => {
          const a = rings[Math.max(0, j - 1)];
          const b = rings[Math.min(rings.length - 1, j + 1)];
          const dz = b[0] - a[0] || 1e-3;
          const row = [];
          for (let k = 0; k < sides; k++) {
            const t = (k / sides) * TAU + Math.PI / sides;
            const cx = Math.cos(t);
            const cy = Math.sin(t);
            const sl = -((b[2] - a[2]) * cx * cx + (b[3] - a[3]) * cy * cy) / Math.abs(dz) * Math.sign(dz);
            let n = [cx * s, cy, sl];
            const l = Math.hypot(...n);
            n = n.map(q => q / l);
            const col = typeof r[4][0] === 'number' ? r[4] : cy < -0.3 ? r[4][1] : r[4][0]; // [背, 腹]
            row.push(this.v([((r[5] || 0) + cx * r[2]) * s, r[1] + cy * r[3], r[0]], n, col));
          }
          return row;
        });
        for (let j = 0; j + 1 < rows.length; j++) {
          for (let k = 0; k < sides; k++) {
            const m = (k + 1) % sides;
            this.i.push(rows[j][k], rows[j + 1][k], rows[j + 1][m], rows[j][k], rows[j + 1][m], rows[j][m]);
          }
        }
      }
      return this;
    }
    at(...b) {
      this.bone = [b[0] || 0, b[1] || 0, b[2] || 0, b[3] === undefined ? 9 : b[3]];
      return this;
    }
  }
  const catHead = (S, dy, dz) => {
    const c = [[0.82, 0.82, 0.82], [1.25, 1.25, 1.25]];
    const k = [0.02, 0.02, 0.02];
    S.at(5, 0.5 + dy, 0.36 + dz);
    S.loft([[0.33, 0.54, 0.07, 0.08, c], [0.41, 0.58, 0.11, 0.105, c], [0.51, 0.575, 0.1, 0.09, c], [0.575, 0.55, 0.055, 0.045, [c[1], c[1]]], [0.605, 0.555, 0.012, 0.01, [0.8, 0.4, 0.36]]].map(q => [q[0] + dz, q[1] + dy, ...q.slice(2)]), 7);
    S.loft([[0.525, 0.595, 0.02, 0.022, [2, 2.6, 0.7], 0.05], [0.55, 0.595, 0.013, 0.015, k, 0.048]].map(q => [q[0] + dz, q[1] + dy, ...q.slice(2)]), 5, true);
    S.poly([[0.02, 0.665, 0.44], [0.105, 0.64, 0.42], [0.085, 0.77, 0.4]].map(q => [q[0], q[1] + dy, q[2] + dz]), [c[0], c[0], [0.5, 0.5, 0.5]], true);
    S.poly([[0.02, 0.665, 0.4], [0.105, 0.64, 0.38], [0.085, 0.77, 0.4]].map(q => [q[0], q[1] + dy, q[2] + dz]), c[0], true);
  };
  const SHAPES = {
    // 小鳥(体長1)。色は実体ごとの色かけで変える
    bird(S) {
      const back = LIN('#8d7a66');
      const wing = LIN('#5d4d42');
      const belly = LIN('#efe3cf');
      const dark = LIN('#2b2523');
      const bk = [back, belly];
      S.loft([[-0.62, 0.02, 0.05, 0.015, wing], [-0.3, 0.02, 0.07, 0.05, bk], [-0.08, 0, 0.17, 0.17, bk], [0.14, 0.03, 0.18, 0.19, bk], [0.3, 0.11, 0.12, 0.13, bk]], 7);
      S.at(5, 0.06, 0.2);
      S.loft([[0.2, 0.12, 0.11, 0.11, bk], [0.33, 0.21, 0.125, 0.12, bk], [0.44, 0.215, 0.08, 0.075, bk], [0.5, 0.2, 0.03, 0.03, dark], [0.6, 0.185, 0.004, 0.004, dark]], 6);
      S.loft([[0.405, 0.245, 0.018, 0.02, dark, 0.078], [0.435, 0.245, 0.012, 0.014, dark, 0.084]], 4, true);
      S.at(0);
      // たたんだ羽
      S.poly([[0.17, 0.1, 0.16], [0.185, -0.04, 0.02], [0.1, 0.02, -0.42], [0.13, 0.11, -0.1]], [wing, wing, dark, wing], true);
      S.poly([[0.05, -0.15, 0.03], [0.065, -0.15, 0.03], [0.06, -0.33, 0.06]], dark, true);
      S.at(1, 0.09, 0.1, 0.3);
      S.poly([[0.1, 0.09, 0.2], [0.42, 0.09, 0.24], [0.42, 0.09, -0.1], [0.1, 0.09, -0.16]], [back, wing, wing, back], true);
      S.poly([[0.42, 0.09, 0.24], [0.68, 0.09, 0.12], [0.86, 0.09, -0.08], [0.66, 0.09, -0.14], [0.42, 0.09, -0.1]], [wing, dark, dark, wing, wing], true);
    },
    // 大きな鳥(翼長2)。かもめ・渡り鳥・鳶を色かけで兼ねる
    gull(S) {
      const w = LIN('#f4f3ee');
      const g = LIN('#a3adb8');
      const k = LIN('#30343a');
      const o = LIN('#e8a53a');
      S.loft([[-0.42, 0, 0.09, 0.01, w], [-0.24, 0, 0.05, 0.035, w], [-0.06, 0, 0.085, 0.08, w], [0.12, 0.01, 0.09, 0.085, w], [0.26, 0.03, 0.055, 0.055, w], [0.35, 0.045, 0.058, 0.055, w], [0.42, 0.04, 0.03, 0.03, w], [0.5, 0.025, 0.006, 0.01, o]], 7);
      S.loft([[0.365, 0.062, 0.008, 0.01, k, 0.047], [0.385, 0.062, 0.006, 0.008, k, 0.046]], 4, true);
      S.poly([[0.03, -0.07, 0.0], [0.045, -0.07, 0.0], [0.035, -0.2, 0.03]], o, true);
      S.poly([[0.075, 0.06, 0.12], [0.09, -0.02, 0.0], [0.03, 0.02, -0.46], [0.06, 0.06, -0.1]], [g, g, k, g], true);
      S.at(1, 0.04, 0, 0.42);
      S.poly([[0.05, 0.04, 0.15], [0.47, 0.04, 0.21], [0.47, 0.04, 0.0], [0.05, 0.04, -0.09]], [g, g, w, w], true);
      S.poly([[0.47, 0.04, 0.21], [0.78, 0.04, 0.08], [1.0, 0.04, -0.12], [0.74, 0.04, -0.09], [0.47, 0.04, 0.0]], [g, g, k, w, w], true);
    },
    // 蝶(片羽1)
    fly(S) {
      const c = LIN('#ffffff');
      const k = LIN('#201b22');
      const m = c.map(v => v * 0.75);
      S.loft([[-0.42, 0, 0.02, 0.02, k], [0, 0, 0.05, 0.05, k], [0.24, 0.02, 0.045, 0.045, k], [0.34, 0.03, 0.01, 0.01, k]], 4);
      for (const x of [1, -1]) S.poly([[x * 0.01, 0.05, 0.32], [x * 0.02, 0.05, 0.3], [x * 0.17, 0.12, 0.66], [x * 0.155, 0.12, 0.67]], k);
      // 羽は四角い板。形と模様は絵づくりの側(FS)で切り抜く
      S.at(7);
      S.poly([[0.0, 0.01, 0.9], [1.02, 0.01, 0.9], [1.02, 0.01, -0.78], [0.0, 0.01, -0.78]], c, true);
    },
    // とんぼ(片羽1)
    dragon(S) {
      const c = LIN('#ffffff');
      const g = [0.55, 0.7, 0.74];
      const e = LIN('#1d2b2b');
      S.loft([[-1.5, 0.02, 0.02, 0.02, c], [-0.4, 0.02, 0.035, 0.035, c], [-0.1, 0, 0.09, 0.09, c], [0.2, 0, 0.09, 0.09, c], [0.3, 0.02, 0.12, 0.09, e], [0.42, 0.01, 0.05, 0.04, e]], 5);
      S.at(1);
      S.poly([[0.05, 0.06, 0.14], [0.95, 0.06, 0.26], [1.0, 0.06, 0.14], [0.05, 0.06, 0.03]], g, true);
      S.poly([[0.05, 0.05, 0.0], [0.85, 0.05, -0.1], [0.88, 0.05, -0.28], [0.05, 0.05, -0.16]], g, true);
    },
    // 魚(体長1)
    fish(S) {
      const c = LIN('#ffffff');
      const b = [c, [0.9, 0.92, 0.88]];
      const f = c.map(v => v * 0.62);
      const k = [0.01, 0.01, 0.012];
      S.at(2);
      S.loft([[-0.36, 0, 0.012, 0.045, b], [-0.18, 0, 0.05, 0.1, b], [0.06, 0, 0.085, 0.155, b], [0.26, 0, 0.08, 0.135, b], [0.42, -0.01, 0.045, 0.07, b], [0.5, -0.02, 0.012, 0.02, b]], 6);
      S.loft([[0.34, 0.03, 0.016, 0.024, k, 0.058], [0.375, 0.03, 0.01, 0.014, k, 0.052]], 4, true);
      S.poly([[0, 0, -0.33], [0, 0.17, -0.58], [0, 0.0, -0.5], [0, -0.17, -0.58]], [c, f, f, f]);
      S.poly([[0, 0.13, 0.16], [0, 0.26, -0.04], [0, 0.1, -0.14]], [c, f, f]);
      S.poly([[0.07, -0.06, 0.18], [0.2, -0.12, 0.02], [0.07, -0.08, 0.06]], [c, f, f], true);
    },
    frog(S) {
      const g = LIN('#6f9a3a');
      const b = LIN('#e6e2b4');
      const k = LIN('#16160f');
      const y = LIN('#e8c14a');
      S.loft([[-0.42, 0.14, 0.06, 0.06, [g, b]], [-0.2, 0.2, 0.26, 0.18, [g, b]], [0.12, 0.27, 0.27, 0.2, [g, b]], [0.38, 0.3, 0.22, 0.13, [g, b]], [0.52, 0.28, 0.09, 0.05, [g, b]]], 7);
      S.loft([[0.16, 0.45, 0.05, 0.05, g, 0.14], [0.26, 0.47, 0.085, 0.085, y, 0.15], [0.33, 0.47, 0.05, 0.05, k, 0.16]], 5, true);
      S.at(4, 0.12, -0.2);
      S.loft([[-0.4, 0.1, 0.06, 0.07, g, 0.24], [-0.18, 0.16, 0.12, 0.13, g, 0.3], [0.08, 0.14, 0.05, 0.05, g, 0.36]], 5, true);
      S.poly([[0.3, 0.02, -0.3], [0.5, 0.02, 0.1], [0.36, 0.02, 0.14]], g, true);
      S.at(3, 0.2, 0.25);
      S.loft([[0.2, 0.18, 0.05, 0.05, g, 0.24], [0.32, 0.03, 0.05, 0.02, g, 0.3]], 4, true);
    },
    hare(S) {
      const c = LIN('#b08e68');
      const b = LIN('#f2e8d8');
      const d = LIN('#6d5038');
      const k = LIN('#140f0d');
      const pk = LIN('#d9a08c');
      S.loft([[-0.42, 0.3, 0.09, 0.1, [c, b]], [-0.26, 0.33, 0.17, 0.2, [c, b]], [0, 0.31, 0.15, 0.17, [c, b]], [0.22, 0.32, 0.12, 0.15, [c, b]], [0.34, 0.38, 0.08, 0.1, [c, b]]], 8);
      S.loft([[-0.52, 0.37, 0.03, 0.03, b], [-0.45, 0.37, 0.075, 0.075, b], [-0.38, 0.34, 0.03, 0.03, b]], 6);
      S.at(5, 0.4, 0.3);
      S.loft([[0.26, 0.47, 0.07, 0.08, [c, b]], [0.37, 0.52, 0.1, 0.105, [c, b]], [0.49, 0.5, 0.075, 0.075, [c, b]], [0.57, 0.47, 0.04, 0.04, [b, b]], [0.6, 0.47, 0.012, 0.012, pk]], 7);
      S.loft([[0.42, 0.54, 0.018, 0.026, k, 0.083], [0.46, 0.54, 0.012, 0.018, k, 0.078]], 4, true);
      S.poly([[0.03, 0.6, 0.36], [0.095, 0.6, 0.33], [0.115, 0.86, 0.22], [0.08, 0.95, 0.19], [0.035, 0.84, 0.24]], [c, c, d, k, c], true);
      S.at(4, 0.3, -0.24);
      S.loft([[-0.36, 0.2, 0.05, 0.08, c, 0.12], [-0.22, 0.2, 0.075, 0.14, c, 0.14], [-0.08, 0.12, 0.05, 0.07, c, 0.13]], 6, true);
      S.loft([[-0.32, 0.03, 0.03, 0.03, b, 0.13], [-0.04, 0.025, 0.035, 0.025, b, 0.13]], 5, true);
      S.at(3, 0.26, 0.2);
      S.loft([[0.17, 0.22, 0.045, 0.05, c, 0.07], [0.22, 0.04, 0.028, 0.03, b, 0.07], [0.29, 0.02, 0.028, 0.018, b, 0.07]], 5, true);
    },
    // 鹿(肩の高さ1)
    deer(S) {
      const c = LIN('#a8703f');
      const b = LIN('#efdfc4');
      const d = LIN('#4c3222');
      const h = LIN('#d8c6a2');
      const k = LIN('#120d0b');
      S.loft([[-0.62, 0.86, 0.08, 0.1, [c, b]], [-0.5, 0.86, 0.17, 0.2, [c, b]], [-0.2, 0.83, 0.18, 0.2, [c, b]], [0.16, 0.83, 0.17, 0.21, [c, b]], [0.4, 0.88, 0.13, 0.17, [c, b]], [0.5, 0.96, 0.09, 0.11, [c, b]]], 9);
      S.poly([[-0.05, 0.95, -0.6], [0.05, 0.95, -0.6], [0.03, 0.74, -0.7], [-0.03, 0.74, -0.7]], b);
      S.at(5, 0.92, 0.38);
      S.loft([[0.36, 0.92, 0.1, 0.14, [c, b]], [0.5, 1.08, 0.075, 0.1, [c, b]], [0.58, 1.26, 0.062, 0.08, [c, b]], [0.63, 1.38, 0.07, 0.075, [c, c]], [0.76, 1.37, 0.06, 0.06, [c, b]], [0.9, 1.32, 0.036, 0.036, [d, b]], [0.94, 1.31, 0.015, 0.015, k]], 7);
      S.loft([[0.7, 1.41, 0.012, 0.018, k, 0.056], [0.74, 1.41, 0.008, 0.012, k, 0.052]], 4, true);
      S.poly([[0.04, 1.43, 0.62], [0.09, 1.4, 0.6], [0.24, 1.5, 0.55], [0.14, 1.5, 0.6]], [c, c, d, c], true);
      // 角
      const horn = (a, e, r) => {
        const u = [e[0] - a[0], e[1] - a[1], e[2] - a[2]];
        S.poly([[a[0] - r, a[1], a[2]], [a[0] + r, a[1], a[2]], e], [h, h, b], true);
        S.poly([[a[0], a[1], a[2] - r], [a[0], a[1], a[2] + r], e], [h, h, b], true);
        return u;
      };
      horn([0.035, 1.44, 0.62], [0.2, 1.86, 0.5], 0.022);
      horn([0.1, 1.6, 0.575], [0.17, 1.72, 0.76], 0.014);
      horn([0.15, 1.72, 0.54], [0.3, 1.8, 0.62], 0.012);
      const leg = (z, w, bone) => {
        S.at(bone, 0.78, z);
        S.loft([[z, 0.8, w, w * 1.5, c, 0.1], [z - 0.02, 0.46, 0.034, 0.04, c, 0.1], [z + 0.015, 0.1, 0.024, 0.028, c, 0.1], [z + 0.02, 0, 0.032, 0.036, k, 0.1]], 5, true);
      };
      leg(0.34, 0.07, 3);
      leg(-0.46, 0.085, 4);
    },
    crab(S) {
      const c = LIN('#d2553a');
      const b = LIN('#f0c9a0');
      const k = LIN('#140f0d');
      S.loft([[-0.24, 0.2, 0.18, 0.05, [c, b]], [-0.05, 0.24, 0.4, 0.12, [c, b]], [0.14, 0.24, 0.36, 0.1, [c, b]], [0.24, 0.22, 0.2, 0.04, [c, b]]], 8);
      S.loft([[0.2, 0.36, 0.03, 0.03, k, 0.12], [0.26, 0.36, 0.03, 0.03, k, 0.12]], 4, true);
      S.loft([[0.12, 0.2, 0.05, 0.05, c, 0.42], [0.3, 0.2, 0.12, 0.09, c, 0.46], [0.5, 0.2, 0.03, 0.03, b, 0.36]], 5, true);
      for (let i = 0; i < 3; i++) {
        S.at(i % 2 ? 3 : 4, 0.22, 0);
        const z = 0.08 - i * 0.14;
        S.poly([[0.3, 0.22, z + 0.03], [0.3, 0.2, z - 0.03], [0.58, 0.3, z - 0.04], [0.74, 0, z - 0.05]], c, true);
      }
    },
    // 猫(胴の長さ1)。歩く姿と座る姿
    cat(S) {
      const c = [[0.82, 0.82, 0.82], [1.25, 1.25, 1.25]];
      S.loft([[-0.42, 0.44, 0.06, 0.07, c], [-0.3, 0.43, 0.115, 0.13, c], [-0.02, 0.41, 0.11, 0.13, c], [0.24, 0.43, 0.11, 0.135, c], [0.38, 0.49, 0.07, 0.09, c]], 7);
      S.loft([[-0.38, 0.46, 0.035, 0.05, c[0]], [-0.62, 0.53, 0.032, 0.06, c[0]], [-0.78, 0.72, 0.03, 0.08, c[0]], [-0.8, 0.94, 0.02, 0.03, c[1]]], 5);
      catHead(S, 0, 0);
      const leg = (z, b) => {
        S.at(b, 0.42, z);
        S.loft([[z - 0.06, 0.38, 0.05, 0.09, c[0], 0.07], [z, 0.07, 0.032, 0.05, c[1], 0.07], [z + 0.07, 0.03, 0.036, 0.028, c[1], 0.07]], 5, true);
      };
      leg(0.25, 3);
      leg(-0.3, 4);
    },
    sit(S) {
      const c = [[0.82, 0.82, 0.82], [1.25, 1.25, 1.25]];
      S.loft([[-0.34, 0.1, 0.07, 0.08, c], [-0.22, 0.17, 0.17, 0.16, c], [-0.04, 0.24, 0.16, 0.22, c], [0.08, 0.36, 0.125, 0.22, c], [0.17, 0.48, 0.095, 0.16, c], [0.23, 0.58, 0.06, 0.09, c]], 8);
      S.loft([[0.1, 0.28, 0.045, 0.14, c[0], 0.065], [0.18, 0.08, 0.036, 0.07, c[1], 0.06], [0.26, 0.03, 0.04, 0.03, c[1], 0.06]], 5, true);
      S.loft([[-0.12, 0.09, 0.06, 0.09, c[0], 0.15], [0.12, 0.035, 0.045, 0.035, c[1], 0.16]], 5, true);
      S.at(2);
      S.loft([[-0.26, 0.06, 0.04, 0.04, c[0]], [-0.5, 0.05, 0.036, 0.036, c[0]], [-0.74, 0.045, 0.032, 0.032, c[0]], [-0.84, 0.045, 0.012, 0.012, c[1]]], 5);
      catHead(S, 0.13, -0.17);
    },
    // にわとり(体長1)
    hen(S) {
      const c = [[1, 1, 1], [0.9, 0.86, 0.8]];
      const w = [0.72, 0.66, 0.6];
      const o = [0.85, 0.42, 0.06];
      const r = [0.75, 0.05, 0.04];
      const k = [0.02, 0.015, 0.015];
      S.loft([[-0.5, 0.66, 0.03, 0.08, w], [-0.34, 0.56, 0.12, 0.17, c], [-0.08, 0.43, 0.21, 0.22, c], [0.16, 0.42, 0.19, 0.21, c], [0.32, 0.5, 0.11, 0.16, c]], 8);
      for (const x of [-0.05, 0, 0.05]) S.poly([[x, 0.56, -0.3], [x * 2, 0.92, -0.52 - Math.abs(x)], [x * 2.4, 0.86, -0.72], [x, 0.6, -0.52]], [w, k, k, w]);
      S.poly([[0.17, 0.54, 0.16], [0.235, 0.4, 0.02], [0.15, 0.44, -0.38], [0.19, 0.56, -0.1]], w, true);
      S.at(5, 0.5, 0.26);
      S.loft([[0.22, 0.5, 0.1, 0.13, c], [0.34, 0.68, 0.068, 0.1, c], [0.4, 0.82, 0.066, 0.07, c], [0.47, 0.82, 0.035, 0.035, o], [0.57, 0.8, 0.004, 0.004, o]], 6);
      S.poly([[0, 0.86, 0.32], [0, 0.98, 0.33], [0, 0.93, 0.38], [0, 1.0, 0.41], [0, 0.93, 0.45], [0, 0.86, 0.47]], r);
      S.poly([[0.02, 0.8, 0.46], [0.035, 0.68, 0.46], [0.02, 0.76, 0.41]], r, true);
      S.loft([[0.4, 0.84, 0.012, 0.016, k, 0.063], [0.425, 0.84, 0.008, 0.01, k, 0.06]], 4, true);
      for (const s of [1, -1]) {
        S.at(s > 0 ? 3 : 4, 0.3, 0);
        S.loft([[-0.03, 0.27, 0.04, 0.07, c[1], 0.09 * s], [0.0, 0.05, 0.018, 0.04, o, 0.09 * s], [0.1, 0.014, 0.05, 0.01, o, 0.09 * s]], 4);
      }
      S.at(1, 0.52, 0.05, 0.3);
      S.poly([[0.14, 0.52, 0.18], [0.44, 0.52, 0.2], [0.56, 0.52, 0.0], [0.4, 0.52, -0.16], [0.14, 0.52, -0.18]], [c[0], w, k, w, c[0]], true);
    },
    // くらげ(かさの半径1)
    jelly(S) {
      const c = [0.8, 0.85, 0.95, 0.25];
      const e = [1, 1, 1, 1];
      S.at(6);
      const R = [[0.02, 0.72], [0.45, 0.62], [0.8, 0.34], [1.0, -0.02], [0.93, -0.14]];
      const M = 14;
      const rows = R.map(([r, y], j) => {
        const row = [];
        for (let k = 0; k < M; k++) {
          const a = (k / M) * TAU;
          const rr = r * (j === 4 && k % 2 ? 0.9 : 1);
          row.push(S.v([Math.cos(a) * rr, y, Math.sin(a) * rr], [Math.cos(a) * (0.2 + r), 1 - r * 0.8, Math.sin(a) * (0.2 + r)], j > 2 ? e : c));
        }
        return row;
      });
      for (let j = 0; j + 1 < R.length; j++) for (let k = 0; k < M; k++) {
        const m = (k + 1) % M;
        S.i.push(rows[j][k], rows[j + 1][k], rows[j + 1][m], rows[j][k], rows[j + 1][m], rows[j][m]);
      }
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU + 0.3;
        const r = k % 3 ? 0.78 : 0.25;
        const L = k % 3 ? 2.1 + (k % 2) * 0.6 : 1.5;
        const w = k % 3 ? 0.03 : 0.12;
        const x = Math.cos(a);
        const z = Math.sin(a);
        let pa = null;
        for (let j = 0; j <= 5; j++) {
          const t = j / 5;
          const ww = w * (1 - t * 0.85);
          const q = [S.v([x * r - z * ww, -0.05 - t * L, z * r + x * ww], [x, 0.3, z], t < 0.5 ? e : c), S.v([x * r + z * ww, -0.05 - t * L, z * r - x * ww], [x, 0.3, z], t < 0.5 ? e : c)];
          if (pa) S.i.push(pa[0], pa[1], q[1], pa[0], q[1], q[0]);
          pa = q;
        }
      }
    },
  };

  const VS = `
#include <frame>
#include <util>
#ifndef DEPTH
#include <lighting>
out vec3 vP; out vec3 vN; out vec4 vC; out vec2 vG; out vec3 vW;
#endif
in vec3 aPos; in vec3 aNrm; in vec4 aCol; in vec4 aBone;
in vec4 iA; // 位置, 大きさ
in vec4 iB; // 向き, 縦の傾き, 横の傾き, 羽の開き
in vec4 iC; // 羽の角(脚の振り), ひじの角, 首の角, しなりの位相
in vec4 iD; // 色かけ, 光り
vec2 turn(vec2 v, float a){ float c=cos(a), s=sin(a); return vec2(v.x*c-v.y*s, v.x*s+v.y*c); }
void main(){
  vec3 p=aPos, n=aNrm; float k=aBone.x, fly=0.; if(k>6.5){ k=1.; fly=1.; }
  if(k>.5&&k<1.5){ // 羽: 付け根とひじの2か所で曲がる
    float s=sign(p.x), d=abs(p.x)*iB.w, e=aBone.w*iB.w, a=iC.x, b=iC.x+iC.y, m=min(d,e), o=max(d-e,0.);
    p.x=s*(m*cos(a)+o*cos(b)); p.y=aBone.y+(p.y-aBone.y)+m*sin(a)+o*sin(b); n.xy=turn(n.xy,s*(d>e?b:a)); p.z*=mix(.4,1.,iB.w);
  } else if(k>1.5&&k<2.5){ float w=.5-p.z; p.x+=sin(iC.w-p.z*3.4)*iC.x*w*w; }
  else if(k>2.5&&k<4.5){ vec2 q=turn(p.yz-aBone.yz, k<3.5?iC.x:iC.y); p.yz=q+aBone.yz; }
  else if(k>4.5&&k<5.5){ vec2 q=turn(p.yz-aBone.yz, iC.z); p.yz=q+aBone.yz; n.yz=turn(n.yz,iC.z); }
  else if(k>5.5){ float u=sin(iC.w+min(p.y,0.)*1.1), q=p.y>-.03?0.:1.; p.xz*=1.+.17*u*(1.-q)*sat(1.-p.y)+.10*u*q; p.y*=1.-.12*u*(1.-q); p.x+=q*sin(iC.w*.6+p.y*1.5)*p.y*.10; p.z+=q*cos(iC.w*.5+p.y*1.3)*p.y*.10; }
  p.xy=turn(p.xy,-iB.z); n.xy=turn(n.xy,-iB.z);
  p.zy=turn(p.zy,iB.y); n.zy=turn(n.zy,iB.y);
  vec2 f=vec2(cos(iB.x),sin(iB.x)), r=vec2(-f.y,f.x);
  vec3 P=iA.xyz+iA.w*vec3(r.x*p.x+f.x*p.z, p.y, r.y*p.x+f.y*p.z);
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(P,1.);
#else
  vN=vec3(r.x*n.x+f.x*n.z, n.y, r.y*n.x+f.y*n.z); vP=P; vC=vec4(aCol.rgb*iD.rgb, 1.); vG=vec2(aCol.a*iD.w, k>.5&&k<1.5?1.:0.); vW=vec3(abs(aPos.x),aPos.z,fly); gl_Position=uViewProj*vec4(P,1.);
#endif
}`;
  const FS = `
#include <frame>
#include <util>
#include <lighting>
#include <output>
in vec3 vP; in vec3 vN; in vec4 vC; in vec2 vG; in vec3 vW;
void main(){
  vec3 V=normalize(uCamPos-vP), n=normalize(vN); if(vG.y>.5&&dot(n,V)<0.) n=-n;
  vec3 c=vC.rgb;
  if(vW.z>.5){ // 蝶の羽: 前の羽と後ろの羽を極座標で切り抜き、縁・脈・斑を描く
    vec2 q=vW.xy; float a=atan(q.y,q.x), r=length(q), w=fwidth(r)+1e-4;
    float f=.98*pow(max(cos((a-.70)*1.32),0.),.42), h=(.74+.018*sin(a*21.))*pow(max(cos((a+.62)*1.22),0.),.5);
    float R=a>.10?max(f,h*.96):h, e=(R-r); if(e<0.) discard;
    float edge=1.-smoothstep(.09,.13+w,e), rib=smoothstep(.10+w*4.,.02,abs(fract(a*(a>.1?4.6:3.6)+.2)-.5)*r)*smoothstep(.12,.3,r)*(1.-smoothstep(.02,.09,w));
    float dots=smoothstep(.022+w,.012,length(vec2(e-.055,(fract(a*5.2)-.5)*r/5.2)));
    c*=mix(.42,.82,smoothstep(.02,.5,r)); c=mix(c,vec3(.018,.013,.016),max(edge,rib*.75)); c=mix(c,vec3(.95,.9,.8),dots*edge);
    n=normalize(n+.12*vec3(sin(a*23.),0.,cos(a*23.))*smoothstep(.1,.4,r));
  }
  Surface s=surface(c,n); s.rim=.35; s.trans=vG.y*.8; s.gloss=.18; s.emissive=c*vG.x;
  outColor=encodeColor(applyFog(shade(s,vP,V),vP),1.);
}`;

  // ======== 誰がどこに ========
  // birds:地面の小鳥の群れ sky:空の群れ gulls:かもめ fly:蝶 dragon:とんぼ fish:池の魚 frog hare deer crab jelly school:魚の群れ
  const LAND = {
    town: { birds: 2, sky: 7, fly: 6, fish: 5 },
    grass: { birds: 3, sky: 9, fly: 9, dragon: 5, fish: 8, hare: 3, deer: 3 },
    forest: { birds: 2, sky: 5, fly: 8, dragon: 3, fish: 5, hare: 2, deer: 2 },
    swamp: { birds: 1, sky: 5, fly: 3, dragon: 9, fish: 8, frog: 6 },
    cave: { sky: 7, fly: 5 },
    beach: { birds: 2, gulls: 7, fly: 3, fish: 12, crab: 6 },
    moon: { fly: 7, hare: 3, fish: 6, sky: 5 },
    abyss: { jelly: 11, school: 54 },
  };
  const ZONE = {
    alba_town: { hen: 5, cat: 1 },
    brenzal_town: { cat: 2 },
    terce_town: { cat: 2, hen: 3 },
    quinsia: { cat: 2 },
    title: { birds: 0, hare: 0, deer: 2, dragon: 3, sky: 12 }, // 題字の丘(カメラのすぐ前に鳥を降ろさない)
    jukai: { deer: 3, fly: 9, sky: 3 },
    lunaria: { hare: 5, deer: 0 },
    hisono: { fly: 10, hare: 2, fish: 7 },
    tenkan_peak: { fly: 5, sky: 7, hare: 0, fish: 0 },
    kanade_arena: { fly: 6, sky: 0, hare: 0, fish: 0 },
    archive_layer: { fly: 7, sky: 0, hare: 0, fish: 0 },
    kagami_ma: { fly: 6, sky: 0, hare: 0, fish: 0 },
  };
  // 色かけ [r,g,b,光り]
  const TINT = {
    bird: [[1, 1, 1], [0.72, 0.95, 1.5], [1.35, 0.95, 0.6], [1.15, 1.2, 1.25]],
    fly: [[1.0, 0.72, 0.16], [0.95, 0.95, 0.98], [0.3, 0.6, 1.05], [1.0, 0.42, 0.2], [0.95, 0.9, 0.4]],
    glow: [[0.35, 0.75, 1.3, 1.6], [0.75, 0.55, 1.4, 1.5], [0.4, 1.15, 1.1, 1.5]],
    cat: [[0.62, 0.27, 0.08], [0.035, 0.033, 0.04], [0.62, 0.6, 0.56], [0.24, 0.17, 0.11]],
    hen: [[0.82, 0.78, 0.7], [0.42, 0.17, 0.07], [0.8, 0.76, 0.68]],
    moth: [[0.85, 0.74, 0.55], [0.7, 0.66, 0.6]],
    dragon: [[0.12, 0.5, 0.62], [0.75, 0.16, 0.08], [0.2, 0.42, 0.75]],
    koi: [[0.95, 0.42, 0.12], [0.92, 0.88, 0.82], [0.85, 0.2, 0.08], [0.28, 0.32, 0.3], [0.9, 0.62, 0.2]],
    sea: [[0.45, 0.62, 0.72], [0.85, 0.72, 0.25], [0.35, 0.55, 0.85]],
    deep: [[0.5, 0.8, 1.1, 0.35], [0.35, 0.95, 1.0, 0.45]],
    jelly: [[0.12, 0.34, 0.85, 0.8], [0.42, 0.18, 0.8, 0.8], [0.08, 0.55, 0.55, 0.8], [0.75, 0.24, 0.4, 0.7]],
  };
  const pick = L => L[(Math.random() * L.length) | 0];

  const MAX = 64;
  let mesh = null;
  let progM = null;
  let progD = null;
  let slots = null;
  let packs = null; // このゾーンの群れ
  let shore = []; // 水ぎわ
  let deep = []; // 泳げる水
  let sand = [];
  let jump = 0;
  let hx = 0;
  let hz = 0;
  let clock = 0;
  let noisy = 0; // 主人公が武器を振った直後など、生き物が驚く度合い
  let lamps = [];

  const day = () => 1 - X.env.night;
  const dry = () => 1 - (X.env.grey || 0);
  const sees = (x, y, z, r) => X.scene.passes.opaque.visible(x, y, z, r);
  const far2 = (x, z) => Math.hypot(x - hx, z - hz);
  const openAt = (x, z) => {
    if (x < 1 || z < 1 || x > W.w - 1 || z > W.d - 1) return false;
    const c = W.tileAt(x, z);
    return c === '.' || c === ',' || c === '=' || c === 's' || c === 'r' || c === '_';
  };
  const wildAt = (x, z) => {
    if (x > 0 && z > 0 && x < W.w && z < W.d) {
      const c = W.tileAt(x, z);
      return c === '.' || c === ',' || c === 'h';
    }
    return x > -11 && z > -11 && x < W.w + 11 && z < W.d + 11 && W.forestAt(x, z) < 0.45 && W.anyHeight(x, z) > W.waterY + 0.25 && W.anyHeight(x, z) < 3.5;
  };
  // 草が低くて、小さな体でも見える所
  const lowAt = (x, z) => W.tileAt(x, z) === '=' || W.grassAt(x, z) < 0.3;
  const inWater = (x, z) => W.sample('water', x, z) > 0.55 && W.heightAt(x, z) < W.waterY - 0.12;
  // 主人公のまわり a..b m の、条件に合う所。見ている方を多めに選ぶ。hidden なら画面に入らない所か、遠い所だけ
  const around = () => (Math.random() < 0.7 ? X.camera.yaw + rnd(0.8, -0.8) : rnd(TAU));
  const spotNear = (a, b, ok, hidden, tries = 24) => {
    for (let i = 0; i < tries; i++) {
      const t = around();
      const d = rnd(a, b);
      const x = hx + Math.cos(t) * d;
      const z = hz + Math.sin(t) * d;
      if (!ok(x, z)) continue;
      if (hidden && d < hidden && sees(x, W.anyHeight(x, z) + 0.4, z, 1)) continue;
      return [x, z];
    }
    return null;
  };
  const nearIn = (L, a, b) => {
    for (let i = 0; i < 14 && L.length; i++) {
      const q = pick(L);
      const d = far2(q[0], q[1]);
      if (d >= a && d <= b) return q;
    }
    return null;
  };

  // 1匹を描く列へ
  const put = (name, x, y, z, s, yaw, pitch, roll, open, a, b, c, ph, col) => {
    const q = slots[name];
    if (!q || q.n >= MAX || s <= 0.001) return;
    const o = q.n * 16;
    const B = q.buf;
    B[o] = x;
    B[o + 1] = y;
    B[o + 2] = z;
    B[o + 3] = s;
    B[o + 4] = yaw;
    B[o + 5] = pitch;
    B[o + 6] = roll;
    B[o + 7] = open;
    B[o + 8] = a;
    B[o + 9] = b;
    B[o + 10] = c;
    B[o + 11] = ph;
    B[o + 12] = col[0];
    B[o + 13] = col[1];
    B[o + 14] = col[2];
    B[o + 15] = col[3] || 0;
    q.n++;
  };

  // ---- 地面の小鳥: 近づくと一斉に飛び立ち、離れた所へ降りる ----
  const flock = o => {
    const L = [];
    const gull = o.shape === 'gull';
    const home = { x: 0, z: 0, on: false, t: 0 };
    const land = (x, z) => {
      home.x = x;
      home.z = z;
    };
    const place = hidden => {
      const seat = (x, z) => openAt(x, z) && (!gull || W.anyHeight(x, z) > W.waterY + 0.05);
      const q = spotNear(hidden ? 13 : 7, hidden ? 30 : 20, (x, z) => seat(x, z) && lowAt(x, z), hidden && 17) || spotNear(hidden ? 13 : 7, 30, seat, hidden && 17);
      if (!q) return false;
      land(q[0], q[1]);
      for (const b of L) {
        b.x = q[0] + rnd(1.6, -1.6);
        b.z = q[1] + rnd(1.6, -1.6);
        b.fly = 0;
        b.wait = rnd(2);
      }
      return true;
    };
    const n = gull ? 3 : 3 + ((Math.random() * 4) | 0);
    const col = gull ? [1, 1, 1] : pick(TINT.bird);
    for (let i = 0; i < n; i++) L.push({ x: 0, z: 0, yaw: rnd(TAU), fly: 0, wait: rnd(2), hop: 0, peck: 0, s: (gull ? 0.62 : 0.23) * rnd(1.12, 0.9), ph: rnd(TAU), col, y: 0 });
    home.on = place(false);
    const scare = b => {
      b.fly = 0.0001;
      b.x0 = b.x;
      b.z0 = b.z;
      b.x1 = home.x + rnd(1.8, -1.8);
      b.z1 = home.z + rnd(1.8, -1.8);
      b.len = Math.max(6, Math.hypot(b.x1 - b.x0, b.z1 - b.z0));
      b.bow = rnd(5, -5);
      b.top = rnd(4.2, 2.6) + b.len * 0.1;
      b.wait = rnd(0.32);
    };
    return dt => {
      const quiet = day() > 0.35 && dry() > 0.45;
      if (!home.on) {
        if (quiet && (home.t -= dt) < 0) {
          home.t = 2;
          home.on = place(true);
        }
        return;
      }
      const air = L.some(b => b.fly);
      const d = far2(home.x, home.z);
      if (!air) {
        if (d > 46 || !quiet) {
          if (!sees(home.x, W.anyHeight(home.x, home.z) + 1, home.z, 3)) home.on = false;
          return void (home.on && draw(0));
        }
        if (L.some(b => far2(b.x, b.z) < (gull ? 3.6 : 4.4) + noisy * 5)) {
          const q = spotNear(12, 24, (x, z) => openAt(x, z) && lowAt(x, z), false) || spotNear(12, 24, openAt, false) || [home.x + 14, home.z];
          land(q[0], q[1]);
          for (const b of L) scare(b);
        }
      }
      draw(dt);
    };
    function draw(dt) {
      for (const b of L) {
        let pitch = 0;
        let open = 0;
        let a = 0;
        let e = 0;
        let head = 0;
        let y = W.anyHeight(b.x, b.z) + b.s * 0.32;
        if (b.fly && b.wait > 0) b.wait -= dt;
        else if (b.fly) {
          b.fly = Math.min(1, b.fly + (dt * (gull ? 5.5 : 7)) / b.len);
          const t = b.fly;
          const nx = (b.z1 - b.z0) / b.len;
          const nz = -(b.x1 - b.x0) / b.len;
          const w = Math.sin(t * Math.PI) * b.bow;
          const x = mix(b.x0, b.x1, t) + nx * w;
          const z = mix(b.z0, b.z1, t) + nz * w;
          const up = Math.pow(Math.sin(Math.pow(t, 0.7) * Math.PI), 0.8) * b.top;
          y = Math.max(mix(W.anyHeight(b.x0, b.z0), W.anyHeight(b.x1, b.z1), t), W.anyHeight(x, z)) + b.s * 0.32 + up;
          if (Math.hypot(x - b.x, z - b.z) > 1e-4) b.yaw = Math.atan2(z - b.z, x - b.x);
          pitch = clamp((y - b.y) / Math.max(dt, 0.008) / 9, -0.5, 0.8);
          b.x = x;
          b.z = z;
          open = ss(0, 0.04, t) * ss(1, 0.97, t);
          const sp = gull ? 11 : 24;
          const glide = gull ? 0.45 : ss(0.55, 0.8, t) * 0.6;
          b.ph += dt * sp;
          a = Math.sin(b.ph) * 0.95 * (1 - glide) + 0.12;
          e = -Math.cos(b.ph) * 0.55 * (1 - glide) - 0.1;
          if (t >= 1) {
            b.fly = 0;
            b.wait = rnd(1.5, 0.3);
          }
        } else {
          b.wait -= dt;
          if (b.hop > 0) {
            b.hop = Math.max(0, b.hop - dt * 4.5);
            const s = b.s * 2.6 * dt * 4.5;
            const x = b.x + Math.cos(b.yaw) * s;
            const z = b.z + Math.sin(b.yaw) * s;
            if (openAt(x, z)) {
              b.x = x;
              b.z = z;
            }
            y += Math.sin(b.hop * Math.PI) * b.s * 0.45;
          } else if (b.wait < 0) {
            b.wait = rnd(1.9, 0.25);
            if (Math.random() < 0.5) b.peck = 1;
            else {
              b.hop = 1;
              b.yaw += rnd(1.2, -1.2);
              if (Math.hypot(b.x - home.x, b.z - home.z) > 2.4) b.yaw = Math.atan2(home.z - b.z, home.x - b.x);
            }
          }
          if (b.peck > 0) {
            b.peck = Math.max(0, b.peck - dt * 1.7);
            head = -Math.abs(Math.sin(b.peck * Math.PI * 2)) * 1.0;
            pitch = head * 0.45;
          } else head = Math.sin(clock * 0.9 + b.ph) > 0.6 ? 0.18 : 0;
        }
        b.y = y;
        if (far2(b.x, b.z) < 60) put(gull ? 'gull' : 'bird', b.x, y, b.z, b.s, b.yaw, pitch, 0, open, a, e, head, 0, b.col);
      }
    }
  };

  // ---- 空の群れ: ゆるい「く」の字で、地図の上を大きく回る ----
  const skyFlock = n => {
    const R = rnd(105, 70);
    const H = rnd(44, 30);
    const cx = W.w / 2 + rnd(25, -25);
    const cz = W.d / 2 + rnd(25, -25);
    const dir = Math.random() < 0.5 ? 1 : -1;
    let t = rnd(TAU);
    const wild = pick([[0.34, 0.33, 0.34], [0.95, 0.96, 1], [0.5, 0.42, 0.36]]);
    const L = [];
    for (let i = 0; i < n; i++) L.push({ k: Math.ceil(i / 2) * (i % 2 ? 1 : -1), ph: rnd(TAU), dy: rnd(1.4, -1.4) });
    return dt => {
      if (day() < 0.2 || dry() < 0.3) return;
      t += (dt * 8.5 * dir) / R;
      const cxx = cx + Math.cos(t) * R;
      const czz = cz + Math.sin(t) * R;
      const yaw = t + (Math.PI / 2) * dir;
      const y = H + Math.sin(t * 3) * 5 + Math.max(0, W.anyHeight(cxx, czz));
      if (!sees(cxx, y, czz, 22)) return;
      const fx = Math.cos(yaw);
      const fz = Math.sin(yaw);
      for (const b of L) {
        const back = Math.abs(b.k) * 2.6;
        const side = b.k * 2.2;
        const w = clock * 5.2 + b.ph;
        const flap = ss(-0.3, 0.4, Math.sin(clock * 0.45 + b.ph * 0.4));
        put('gull', cxx - fx * back - fz * side, y + b.dy + Math.sin(w) * -0.12, czz - fz * back + fx * side, 1.05, yaw, 0, 0.12 * dir, 1, Math.sin(w) * 0.5 * flap + 0.1, -Math.cos(w) * 0.32 * flap - 0.08, 0, 0, wild);
      }
    };
  };

  // ---- かもめ: 港の上を滑るように回り、時々羽ばたく ----
  const gulls = n => {
    const L = [];
    for (let i = 0; i < n; i++) {
      const q = deep.length ? pick(deep) : [W.w / 2, W.d / 2];
      L.push({ x: mix(q[0], W.w / 2, 0.4), z: mix(q[1], W.d / 2, 0.4), r: rnd(15, 7), h: rnd(12, 4.5), t: rnd(TAU), dir: Math.random() < 0.5 ? 1 : -1, ph: rnd(TAU), v: rnd(6.4, 4.6) });
    }
    return dt => {
      const k = ss(0.15, 0.4, day());
      if (k <= 0) return;
      for (const b of L) {
        b.t += (dt * b.v * b.dir) / b.r;
        const wob = 1 + 0.25 * Math.sin(b.t * 2 + b.ph);
        const x = b.x + Math.cos(b.t) * b.r * wob;
        const z = b.z + Math.sin(b.t) * b.r * wob;
        const y = b.h + Math.sin(b.t * 1.7 + b.ph) * 1.4;
        const f = ss(0.35, 0.8, Math.sin(clock * 0.7 + b.ph * 3));
        const w = clock * 9 + b.ph;
        put('gull', x, y, z, 0.68 * k, b.t + (Math.PI / 2) * b.dir, 0, 0.38 * b.dir, 1, Math.sin(w) * 0.6 * f + 0.14, -Math.cos(w) * 0.4 * f - 0.2, 0, 0, [1, 1, 1]);
      }
    };
  };

  // ---- 蝶: 花のあたりを気ままに。夜の灯りには蛾が集まる。月と星の土地では光る蝶 ----
  const flies = (n, bio) => {
    const glow = bio === 'moon' || bio === 'cave';
    const L = [];
    for (let i = 0; i < n; i++) L.push({ x: 0, z: 0, y: 0, k: 0, ph: rnd(100), s: rnd(0.092, 0.066), col: null, off: true, px: 0, pz: 0, yaw: 0, lamp: null });
    const seat = b => {
      const nightly = !glow && day() < 0.35;
      b.lamp = null;
      b.off = true;
      if (nightly) {
        const q = lamps.length && nearIn(lamps, 0, 22);
        if (!q) return;
        b.lamp = q;
        b.x = q[0];
        b.z = q[1];
        b.col = pick(TINT.moth);
      } else {
        const q = spotNear(2.6, 10, (x, z) => (openAt(x, z) || wildAt(x, z)) && W.anyHeight(x, z) > W.waterY + 0.1, false, 8);
        if (!q) return;
        b.x = q[0];
        b.z = q[1];
        b.col = pick(glow ? TINT.glow : TINT.fly);
      }
      b.off = false;
      b.k = 0;
    };
    return dt => {
      const wet = dry() < 0.45;
      for (const b of L) {
        if (b.off) {
          if (!wet && Math.random() < dt * 2) seat(b);
          continue;
        }
        const nightly = !glow && day() < 0.35;
        const gone = far2(b.x, b.z) > 17 || wet || nightly !== !!b.lamp;
        b.k = clamp(b.k + (gone ? -dt * 1.5 : dt), 0, 1);
        if (gone && b.k <= 0) {
          b.off = true;
          continue;
        }
        const t = clock * (b.lamp ? 1.5 : 0.75) + b.ph;
        const R = b.lamp ? 0.45 : 1.7;
        const x = b.x + (Math.sin(t * 0.61) + 0.5 * Math.sin(t * 1.9 + 1)) * R;
        const z = b.z + (Math.cos(t * 0.53 + b.ph) + 0.5 * Math.sin(t * 1.6)) * R;
        const y = b.lamp ? b.lamp[2] + 0.1 + Math.sin(t * 1.3) * 0.35 : W.anyHeight(x, z) + 0.95 + 0.4 * Math.sin(t * 0.9) + 0.13 * Math.sin(t * 5.3);
        const vx = x - b.px;
        const vz = z - b.pz;
        if (vx * vx + vz * vz > 1e-6) b.yaw += wrap(Math.atan2(vz, vx) - b.yaw) * Math.min(1, dt * 7);
        b.px = x;
        b.pz = z;
        const f = 0.55 + 0.75 * Math.sin(clock * 21 + b.ph * 7);
        // カメラの目の前は横切らない
        const c = X.camera.pos;
        const nx = x - c[0];
        const ny = y - c[1];
        const nz = z - c[2];
        const near = ss(1.9, 3.2, Math.sqrt(nx * nx + ny * ny + nz * nz));
        if (near > 0.02) put('fly', x, y, z, b.s * b.k * near * (b.lamp ? 0.7 : 1), b.yaw, 0.25, 0, 1, f, 0, 0, 0, b.col);
      }
    };
  };

  // ---- とんぼ: 水ぎわで止まっては、すっと動く ----
  const dragons = n => {
    const L = [];
    for (let i = 0; i < n; i++) L.push({ x: 0, y: 0, z: 0, tx: 0, tz: 0, ty: 0.5, wait: 0, home: null, yaw: 0, col: pick(TINT.dragon), k: 0 });
    return dt => {
      const ok = day() > 0.4 && dry() > 0.5;
      for (const b of L) {
        if (!b.home || far2(b.home[0], b.home[1]) > 26) {
          b.home = ok ? nearIn(shore, 3, 20) : null;
          if (!b.home) continue;
          b.x = b.tx = b.home[0];
          b.z = b.tz = b.home[1];
          b.y = 0.6;
          b.k = 0;
        }
        b.k = clamp(b.k + (ok ? dt : -dt), 0, 1);
        if ((b.wait -= dt) < 0) {
          b.wait = rnd(2.1, 0.5);
          b.tx = b.home[0] + rnd(2.4, -2.4);
          b.tz = b.home[1] + rnd(2.4, -2.4);
          b.ty = Math.max(W.anyHeight(b.tx, b.tz), W.waterY) + rnd(1.15, 0.4);
        }
        const e = 1 - Math.exp(-dt * 5);
        const dx = b.tx - b.x;
        const dz = b.tz - b.z;
        b.x += dx * e;
        b.z += dz * e;
        b.y += (b.ty - b.y) * e;
        if (dx * dx + dz * dz > 0.04) b.yaw += wrap(Math.atan2(dz, dx) - b.yaw) * Math.min(1, dt * 9);
        put('dragon', b.x, b.y + Math.sin(clock * 3 + b.wait) * 0.02, b.z, 0.095 * b.k, b.yaw, 0, 0, 1, Math.sin(clock * 60 + b.tx * 9) * 0.22 + 0.08, 0, 0, 0, b.col);
      }
    };
  };

  // ---- 池と海の魚: 水面のすぐ下を泳ぎ、時々1匹が跳ねる ----
  const fishes = (n, bio) => {
    const L = [];
    const T = bio === 'beach' ? TINT.sea : TINT.koi;
    for (let i = 0; i < n; i++) L.push({ x: 0, z: 0, yaw: rnd(TAU), v: 0.5, ph: rnd(TAU), s: rnd(0.52, 0.34), col: pick(T), on: false, turn: 0, k: 0 });
    const J = { t: -1, x: 0, z: 0, yaw: 0, col: null, wet: 0 };
    jump = rnd(7, 3);
    return dt => {
      for (const b of L) {
        if (!b.on || far2(b.x, b.z) > 27) {
          const q = nearIn(deep, 2, 22);
          b.on = !!q;
          if (!q) continue;
          b.x = q[0] + rnd(0.5, -0.5);
          b.z = q[1] + rnd(0.5, -0.5);
          b.k = 0;
        }
        b.k = Math.min(1, b.k + dt);
        // 人が水に近いと、さっと逃げる
        const d = far2(b.x, b.z);
        const fear = d < 2.6 ? 1 : 0;
        b.v += ((fear ? 2.6 : 0.42 + 0.3 * Math.sin(clock * 0.4 + b.ph)) - b.v) * Math.min(1, dt * (fear ? 8 : 1.2));
        if (fear) b.yaw += wrap(Math.atan2(b.z - hz, b.x - hx) - b.yaw) * Math.min(1, dt * 6);
        b.yaw += Math.sin(clock * 0.33 + b.ph * 5) * 0.4 * dt;
        const ax = b.x + Math.cos(b.yaw) * 0.7;
        const az = b.z + Math.sin(b.yaw) * 0.7;
        if (!inWater(ax, az)) {
          if (!b.turn) b.turn = Math.random() < 0.5 ? 1 : -1;
          b.yaw += b.turn * dt * 3.4;
        } else {
          b.turn = 0;
          b.x += Math.cos(b.yaw) * b.v * dt;
          b.z += Math.sin(b.yaw) * b.v * dt;
        }
        const bed = W.heightAt(b.x, b.z);
        b.ph += dt * (3 + b.v * 5);
        put('fish', b.x, Math.max(bed + 0.07, W.waterY - 0.2), b.z, b.s * b.k, b.yaw, 0, 0, 1, 0.16, 0, 0, b.ph, b.col);
      }
      // 跳ねる
      if (J.t >= 0) {
        J.t += dt / 0.85;
        const t = J.t;
        const x = J.x + Math.cos(J.yaw) * (t - 0.5) * 1.5;
        const z = J.z + Math.sin(J.yaw) * (t - 0.5) * 1.5;
        const y = W.waterY + (1 - (2 * t - 1) * (2 * t - 1)) * 0.75 - 0.05;
        if (t < 1) put('fish', x, y, z, J.s, J.yaw, (0.5 - t) * 2.2, 0, 1, 0.3, 0, 0, clock * 26, J.col);
        const sp = X.fx && X.fx.splash;
        if (sp && J.wet === 0) sp(x, W.waterY, z, 0.55);
        if (sp && t >= 1) sp(x, W.waterY, z, 0.8);
        J.wet = 1;
        if (t >= 1) J.t = -1;
      } else if ((jump -= dt) < 0) {
        jump = rnd(11, 4.5);
        for (let i = 0; i < 8; i++) {
          const q = nearIn(deep, 4.5, 18);
          if (!q || !sees(q[0], 0.3, q[1], 0.6)) continue;
          J.x = q[0];
          J.z = q[1];
          J.yaw = rnd(TAU);
          J.s = rnd(0.6, 0.42);
          J.col = pick(T);
          J.t = 0;
          J.wet = 0;
          break;
        }
      }
    };
  };

  // ---- 蛙: 近づくと水へ跳びこむ ----
  const frogs = n => {
    const L = [];
    for (let i = 0; i < n; i++) L.push({ on: false, x: 0, z: 0, yaw: 0, j: -1, wait: rnd(4), s: rnd(0.3, 0.22), col: pick([[1, 1, 1], [1.2, 1.05, 0.6], [0.8, 1.1, 0.75]]), again: 0 });
    return dt => {
      for (const b of L) {
        if (!b.on || far2(b.x, b.z) > 30) {
          if ((b.again -= dt) > 0) continue;
          b.again = 1.5;
          const q = nearIn(shore, 4.5, 24);
          b.on = !!q && !sees(q[0], 0.2, q[1], 0.3);
          if (!b.on && !(q && clock < 1)) continue;
          b.on = true;
          b.x = q[0];
          b.z = q[1];
          b.j = -1;
          b.yaw = rnd(TAU);
        }
        const d = far2(b.x, b.z);
        let y = Math.max(W.heightAt(b.x, b.z), W.waterY - 0.03);
        let lg = 0;
        let pt = 0;
        if (b.j < 0) {
          b.wait -= dt;
          const flee = d < 2.9 + noisy * 3;
          if (flee || b.wait < 0) {
            b.wait = rnd(6, 1.6);
            b.j = 0;
            b.x0 = b.x;
            b.z0 = b.z;
            b.dive = false;
            if (flee) {
              let best = null;
              let bd = 9;
              for (const q of deep) {
                const e = Math.hypot(q[0] - b.x, q[1] - b.z) + (far2(q[0], q[1]) < d ? 3 : 0);
                if (e < bd) {
                  bd = e;
                  best = q;
                }
              }
              if (best) {
                const k = Math.min(1, 1.7 / Math.max(0.1, Math.hypot(best[0] - b.x, best[1] - b.z)));
                b.x1 = mix(b.x, best[0], k);
                b.z1 = mix(b.z, best[1], k);
                b.dive = inWater(b.x1, b.z1);
              } else b.j = -1;
            } else {
              b.yaw += rnd(1.5, -1.5);
              b.x1 = b.x + Math.cos(b.yaw) * 0.55;
              b.z1 = b.z + Math.sin(b.yaw) * 0.55;
              if (!openAt(b.x1, b.z1)) b.j = -1;
            }
            if (b.j === 0) b.yaw = Math.atan2(b.z1 - b.z0, b.x1 - b.x0);
          }
        } else {
          b.j += dt * 2.3;
          const t = Math.min(1, b.j);
          b.x = mix(b.x0, b.x1, t);
          b.z = mix(b.z0, b.z1, t);
          y = Math.max(W.heightAt(b.x, b.z), W.waterY - 0.05) + Math.sin(t * Math.PI) * 0.42;
          lg = Math.sin(t * Math.PI) * 1.4;
          pt = (0.5 - t) * 1.1;
          if (t >= 1) {
            b.j = -1;
            if (b.dive) {
              if (X.fx && X.fx.splash) X.fx.splash(b.x, W.waterY, b.z, 0.5);
              b.on = false;
              b.again = rnd(16, 7);
              continue;
            }
          }
        }
        put('frog', b.x, y, b.z, b.s, b.yaw, pt, 0, 1, -lg * 0.5, -lg, 0, 0, b.col);
      }
    };
  };

  // ---- 野うさぎと鹿: 遠くで草を食み、気づくと耳を立て、近づくと走り去る ----
  const herd = (kind, n, bio) => {
    const deerK = kind === 'deer';
    const L = [];
    const col = bio === 'moon' ? [1.75, 2.0, 2.6] : [1, 1, 1];
    for (let i = 0; i < n; i++) L.push({ x: 0, z: 0, yaw: rnd(TAU), v: 0, st: 0, wait: rnd(4), head: 0, ph: rnd(TAU), s: (deerK ? 1.02 : 0.52) * rnd(1.08, 0.82), up: 0, k: 0 });
    let on = false;
    let t = 0;
    const place = hidden => {
      const q = spotNear(deerK ? 15 : 9, deerK ? 29 : 24, wildAt, hidden && 27);
      if (!q) return false;
      for (const b of L) {
        const e = spotNear2(q, deerK ? 4.5 : 6) || q;
        b.x = e[0];
        b.z = e[1];
        b.st = 0;
        b.k = 1;
        b.v = 0;
      }
      return true;
    };
    const spotNear2 = (q, r) => {
      for (let i = 0; i < 8; i++) {
        const x = q[0] + rnd(r, -r);
        const z = q[1] + rnd(r, -r);
        if (wildAt(x, z) && far2(x, z) > (deerK ? 12 : 7)) return [x, z];
      }
      return null;
    };
    on = place(false);
    return dt => {
      if (!on) {
        if ((t -= dt) < 0) {
          t = 3;
          on = place(true);
        }
        return;
      }
      let live = 0;
      const alarm = deerK ? 11.5 : 6.5;
      let bolt = noisy > 0.5 && L.some(b => far2(b.x, b.z) < alarm + 8);
      for (const b of L) if (b.k > 0 && far2(b.x, b.z) < alarm) bolt = true;
      for (const b of L) {
        if (b.k <= 0) continue;
        live++;
        const d = far2(b.x, b.z);
        if (bolt && b.st !== 2) {
          b.st = 2;
          b.wait = rnd(deerK ? 0.35 : 0.2);
          b.run = 0;
          b.dir = Math.atan2(b.z - hz, b.x - hx) + rnd(0.5, -0.5);
        }
        let want = 0;
        let lift = 0;
        let pitch = 0;
        let fa = 0;
        let ha = 0;
        let head = 0;
        if (b.st === 2) {
          b.wait -= dt;
          if (b.wait < 0) {
            want = deerK ? 8.2 : 6.6;
            b.run += dt;
            // 行き止まりなら曲がる
            const a = b.dir + (deerK ? 0 : Math.sin(clock * 5 + b.ph) * 0.35);
            let turn = a;
            for (const o of [0, 0.7, -0.7, 1.4, -1.4]) {
              if (wildAt(b.x + Math.cos(a + o) * 2.4, b.z + Math.sin(a + o) * 2.4)) {
                turn = a + o;
                break;
              }
            }
            b.yaw += wrap(turn - b.yaw) * Math.min(1, dt * 9);
          }
          if (d > 34 || b.run > 6) {
            b.k = Math.max(0, b.k - dt * 1.2);
          }
        } else {
          b.wait -= dt;
          if (b.wait < 0) {
            b.st = b.st === 0 ? (Math.random() < 0.4 ? 1 : 3) : 0;
            b.wait = b.st === 0 ? rnd(6, 2.5) : b.st === 1 ? rnd(1.6, 0.7) : rnd(3.5, 1.5);
            if (b.st === 1) b.yaw += rnd(1.3, -1.3);
          }
          if (b.st === 1 && wildAt(b.x + Math.cos(b.yaw) * 1.5, b.z + Math.sin(b.yaw) * 1.5)) want = deerK ? 0.9 : 1.6;
          // 近くまで来ると、頭を上げてこちらを見る
          const eye = d < alarm * 1.5;
          head = eye ? 0.12 : b.st === 0 ? (deerK ? -1.55 : -0.5) + Math.sin(clock * 5 + b.ph) * 0.05 : 0;
        }
        b.v += (want - b.v) * Math.min(1, dt * 5);
        b.x += Math.cos(b.yaw) * b.v * dt;
        b.z += Math.sin(b.yaw) * b.v * dt;
        b.head += (head - b.head) * Math.min(1, dt * 4);
        const run = ss(0.3, 3, b.v);
        if (deerK) {
          b.ph += dt * (b.v < 2 ? b.v * 5.5 : 11);
          const w = Math.sin(b.ph);
          fa = w * mix(0.35, 0.95, run) * ss(0.05, 0.5, b.v);
          ha = -Math.sin(b.ph + run * 0.9) * mix(0.35, 0.95, run) * ss(0.05, 0.5, b.v);
          lift = run * Math.max(0, Math.sin(b.ph + 0.6)) * 0.42;
          pitch = run * Math.cos(b.ph + 0.6) * 0.16;
        } else if (b.v > 0.15) {
          b.ph += dt * (6 + b.v * 1.6);
          const w = Math.sin(b.ph);
          lift = Math.max(0, w) * (0.1 + run * 0.16);
          pitch = Math.cos(b.ph) * 0.35;
          fa = w * 0.9;
          ha = -w * 1.0;
        }
        if (d < 60) put(kind, b.x, W.anyHeight(b.x, b.z) + lift, b.z, b.s * b.k, b.yaw, pitch, 0, 1, fa, ha, b.head, 0, col);
      }
      if (!live) {
        on = false;
        t = rnd(26, 12);
      }
    };
  };

  // ---- 街の猫とにわとり: 猫は座って眺め、主人公が立ち止まると寄ってくる。にわとりは踏まれそうになると羽をばたつかせて逃げる ----
  const yard = (kind, n) => {
    const cat = kind === 'cat';
    const L = [];
    const bag = TINT[kind].slice().sort(() => Math.random() - 0.5);
    for (let i = 0; i < n; i++) L.push({ on: false, x: 0, z: 0, yaw: rnd(TAU), dir: 0, v: 0, st: 0, wait: rnd(5, 1), ph: rnd(TAU), head: 0, s: (cat ? 0.5 : 0.4) * rnd(1.06, 0.92), col: bag[i % bag.length], peck: 0, fear: 0 });
    let home = null;
    let still = 0;
    let lx = hx;
    let lz = hz;
    const walk = (x, z) => openAt(x, z) && W.anyHeight(x, z) > W.waterY + 0.05;
    const seat = (x, z) => walk(x, z) && lowAt(x, z) && walk(x + 0.7, z) && walk(x - 0.7, z);
    return dt => {
      still = Math.hypot(hx - lx, hz - lz) < 0.02 ? still + dt : 0;
      lx = hx;
      lz = hz;
      if (!cat && day() < 0.3) return;
      for (const b of L) {
        const d = far2(b.x, b.z);
        if (!b.on || (d > 34 && !sees(b.x, 0.5, b.z, 1))) {
          if (!cat && home && far2(home[0], home[1]) < 30) b.on = walk((b.x = home[0] + rnd(2, -2)), (b.z = home[1] + rnd(2, -2)));
          else {
            const q = spotNear(5, 17, seat, false);
            if (!q) continue;
            home = q;
            b.on = true;
            b.x = q[0];
            b.z = q[1];
          }
          continue;
        }
        b.wait -= dt;
        let want = 0;
        const scare = d < (cat ? 0.9 + noisy * 2.5 : 1.5 + noisy * 2);
        if (scare && b.fear <= 0) {
          b.fear = cat ? 1.3 : 0.8;
          b.dir = Math.atan2(b.z - hz, b.x - hx) + rnd(0.7, -0.7);
        }
        if (b.fear > 0) {
          b.fear -= dt;
          b.st = 1;
          b.wait = 0.4;
          want = cat ? 3.6 : 2.7;
        } else if (cat && still > 1.4 && d < 6.5 && d > 1.75) {
          b.st = 1;
          b.wait = 0.2;
          b.dir = Math.atan2(hz - b.z, hx - b.x);
          want = 1.0;
        } else if (b.st === 1 && b.wait > 0) want = cat ? 0.75 : 0.45;
        else if (b.wait <= 0) {
          b.st = b.st ? 0 : 1;
          b.wait = b.st ? rnd(3.2, 1) : cat ? rnd(13, 5) : rnd(3.5, 0.8);
          b.dir = !cat && home && Math.hypot(b.x - home[0], b.z - home[1]) > 3 ? Math.atan2(home[1] - b.z, home[0] - b.x) : b.yaw + rnd(1.6, -1.6);
        }
        if (want) {
          let to = null;
          for (const o of [0, 0.6, -0.6, 1.3, -1.3, 2.2, -2.2]) {
            if (walk(b.x + Math.cos(b.dir + o) * 0.75, b.z + Math.sin(b.dir + o) * 0.75)) {
              to = b.dir + o;
              break;
            }
          }
          if (to === null) want = 0;
          else b.yaw += wrap(to - b.yaw) * Math.min(1, dt * (b.fear > 0 ? 12 : 4));
        } else if (cat && d < 7) b.yaw += clamp(wrap(Math.atan2(hz - b.z, hx - b.x) - b.yaw), -1, 1) * Math.min(1, dt * 1.5); // 座ったまま、こちらへ向き直る
        b.v += (want - b.v) * Math.min(1, dt * 7);
        b.x += Math.cos(b.yaw) * b.v * dt;
        b.z += Math.sin(b.yaw) * b.v * dt;
        const go = ss(0.08, 0.4, b.v);
        b.ph += dt * (cat ? 3 + b.v * 7 : 4 + b.v * 11) * go;
        const w = Math.sin(b.ph) * go;
        const y = W.anyHeight(b.x, b.z);
        if (cat) {
          if (go > 0.15) put('cat', b.x, y + Math.abs(w) * 0.02 * b.v, b.z, b.s, b.yaw, 0, 0, 1, w * 0.55, -w * 0.55, Math.sin(b.ph * 0.5) * 0.06, 0, b.col);
          else put('sit', b.x, y, b.z, b.s, b.yaw, 0, 0, 1, 0.13, 0, Math.sin(clock * 0.5 + b.s * 90) > 0.75 ? -0.35 : 0.04, clock * 1.6 + b.s * 40, b.col);
        } else {
          if (!want && b.peck <= 0 && Math.random() < dt * 1.3) b.peck = 1;
          b.peck = Math.max(0, b.peck - dt * 1.1);
          const pk = go < 0.3 ? Math.abs(Math.sin(b.peck * Math.PI * 2)) : 0;
          const f = b.fear > 0 ? 1 : 0;
          put('hen', b.x, y + f * Math.abs(w) * 0.1, b.z, b.s, b.yaw, -pk * 0.35, 0, f, Math.sin(clock * 34) * 0.9 * f + w * 0.6 * (1 - f), f ? Math.cos(clock * 34) * 0.4 : -w * 0.6, -pk * 1.15 + Math.max(0, w) * -0.16, 0, b.col);
        }
      }
    };
  };

  // ---- 蟹: 砂の上を横に走る ----
  const crabs = n => {
    const L = [];
    for (let i = 0; i < n; i++) L.push({ on: false, x: 0, z: 0, yaw: 0, v: 0, wait: rnd(3), s: rnd(0.26, 0.18), ph: rnd(TAU) });
    return dt => {
      for (const b of L) {
        if (!b.on || far2(b.x, b.z) > 26) {
          const q = nearIn(sand, 3, 22);
          b.on = !!q;
          if (!q) continue;
          b.x = q[0];
          b.z = q[1];
          b.yaw = rnd(TAU);
        }
        const fear = far2(b.x, b.z) < 2.6;
        b.wait -= dt;
        if (fear) {
          b.dir = Math.atan2(b.z - hz, b.x - hx);
          b.go = 0.5;
        } else if (b.wait < 0) {
          b.wait = rnd(5, 1.5);
          b.dir = rnd(TAU);
          b.go = rnd(0.7, 0.2);
        }
        b.go = Math.max(0, (b.go || 0) - dt);
        const v = b.go > 0 ? (fear ? 2.6 : 0.7) : 0;
        if (v) {
          b.yaw += wrap(b.dir + Math.PI / 2 - b.yaw) * Math.min(1, dt * 10);
          const x = b.x + Math.cos(b.dir) * v * dt;
          const z = b.z + Math.sin(b.dir) * v * dt;
          if (openAt(x, z) && W.heightAt(x, z) > W.waterY - 0.02) {
            b.x = x;
            b.z = z;
          }
          b.ph += dt * 26;
        }
        put('crab', b.x, W.heightAt(b.x, b.z), b.z, b.s, b.yaw, 0, 0, 1, Math.sin(b.ph) * 0.3, Math.cos(b.ph) * 0.3, 0, 0, [1, 1, 1]);
      }
    };
  };

  // ---- 海の底: くらげと、ひとかたまりで向きを変える魚の群れ ----
  const jellies = n => {
    const L = [];
    for (let i = 0; i < n; i++) {
      let x = 0;
      let z = 0;
      do {
        x = rnd(W.w);
        z = rnd(W.d);
      } while (far2(x, z) < 9);
      L.push({ x, z, h: rnd(8.5, 3), s: i < 3 ? rnd(1.5, 1) : rnd(0.62, 0.26), ph: rnd(TAU), col: pick(TINT.jelly), a: rnd(TAU) });
    }
    return dt => {
      for (const b of L) {
        b.ph += dt * (2.1 - Math.min(1, b.s) * 0.9);
        const u = Math.max(0, Math.cos(b.ph));
        b.a += dt * 0.05;
        b.x += Math.cos(b.a) * dt * 0.22;
        b.z += Math.sin(b.a) * dt * 0.22;
        b.h += (u * 0.5 - 0.165) * dt * 0.8;
        b.h += (clamp(b.h, 2.4 + b.s, 9) - b.h) * dt;
        // 主人公とカメラのまわりには寄らない
        const d = far2(b.x, b.z);
        if (d < 7 + b.s * 2) {
          b.x += ((b.x - hx) / (d + 0.01)) * dt * 1.6;
          b.z += ((b.z - hz) / (d + 0.01)) * dt * 1.6;
        }
        if (b.x < -4 || b.x > W.w + 4 || b.z < -4 || b.z > W.d + 4) b.a = Math.atan2(W.d / 2 - b.z, W.w / 2 - b.x);
        put('jelly', b.x, W.anyHeight(b.x, b.z) + b.h, b.z, b.s, 0, Math.sin(b.a * 7) * 0.12, Math.cos(b.a * 5) * 0.12, 1, 0, 0, 0, b.ph, b.col);
      }
    };
  };
  const school = n => {
    const L = [];
    for (let i = 0; i < n; i++) {
      const a = rnd(TAU);
      const r = Math.sqrt(Math.random());
      L.push({ ox: Math.cos(a) * r * 2.6, oy: rnd(0.9, -0.9), oz: Math.sin(a) * r * 1.5, lag: rnd(0.35), ph: rnd(TAU), s: rnd(0.34, 0.22) });
    }
    const col = pick(TINT.deep);
    let t = rnd(TAU);
    let part = 0;
    return dt => {
      t += dt * 0.16;
      const at = q => {
        const r = 9.5 + 3.5 * Math.sin(q * 1.7);
        return [mix(hx, W.w / 2, 0.35) + Math.cos(q) * r, 2.6 + 1.3 * Math.sin(q * 2.3), mix(hz, W.d / 2, 0.35) + Math.sin(q) * r];
      };
      const c0 = at(t);
      part += ((far2(c0[0], c0[2]) < 4 ? 1 : 0) - part) * Math.min(1, dt * 3);
      for (const b of L) {
        const q = t - b.lag * 0.3;
        const c = at(q);
        const e = at(q + 0.02);
        const yaw = Math.atan2(e[2] - c[2], e[0] - c[0]);
        const w = (1 + part * 1.3) * (1 + 0.15 * Math.sin(clock * 0.8 + b.ph));
        const f = b.ox * w + Math.sin(clock * 0.5 + b.ph) * 0.3;
        const s = b.oz * w;
        const x = c[0] + Math.cos(yaw) * f - Math.sin(yaw) * s;
        const z = c[2] + Math.sin(yaw) * f + Math.cos(yaw) * s;
        put('fish', x, W.anyHeight(x, z) + Math.max(0.5, c[1] + b.oy * w), z, b.s, yaw, (e[1] - c[1]) * 2, 0.35 * Math.sin(clock + b.ph), 1, 0.2, 0, 0, clock * 9 + b.ph, col);
      }
    };
  };

  const MAKE = {
    birds: (n, bio) => Array.from({ length: n }, () => flock({ shape: bio === 'beach' ? 'gull' : 'bird' })),
    sky: n => [skyFlock(n)],
    gulls: n => [gulls(n)],
    fly: (n, bio) => [flies(n, bio)],
    dragon: n => (shore.length ? [dragons(n)] : []),
    fish: (n, bio) => (deep.length > 5 ? [fishes(n, bio)] : []),
    frog: n => (shore.length ? [frogs(n)] : []),
    hare: (n, bio) => [herd('hare', n, bio)],
    deer: (n, bio) => [herd('deer', n, bio)],
    cat: n => [yard('cat', n)],
    hen: n => [yard('hen', n)],
    crab: n => (sand.length ? [crabs(n)] : []),
    jelly: n => [jellies(n)],
    school: n => [school(n)],
  };

  const layer = {
    name: 'life',
    order: 44,
    init() {
      const names = Object.keys(SHAPES);
      const P = [];
      const Nn = [];
      const C = [];
      const B = [];
      const I = [];
      const part = {};
      for (const k of names) {
        const S = new Shape();
        SHAPES[k](S);
        const o = P.length / 3;
        part[k] = [I.length, S.i.length];
        for (const i of S.i) I.push(i + o);
        for (const v of S.p) P.push(v);
        for (const v of S.n) Nn.push(v);
        for (const v of S.c) C.push(v);
        for (const v of S.b) B.push(v);
      }
      const attributes = {
        aPos: { data: new Float32Array(P), size: 3 },
        aNrm: { data: new Float32Array(Nn), size: 3 },
        aCol: { data: new Float32Array(C), size: 4 },
        aBone: { data: new Float32Array(B), size: 4 },
      };
      const index = new Uint16Array(I);
      mesh = X.mesh({ attributes, index });
      slots = {};
      for (const k of names) {
        const buf = new Float32Array(MAX * 16);
        const inst = { iA: { data: buf, size: 4, stride: 64, dynamic: true } };
        ['iB', 'iC', 'iD'].forEach((q, j) => {
          inst[q] = { from: 'iA', data: null, size: 4, stride: 64, offset: 16 * (j + 1), type: X.gl.FLOAT };
        });
        slots[k] = { n: 0, buf, first: part[k][0], count: part[k][1], mesh: X.mesh({ share: mesh, attributes, index, instances: inst, instanceCount: 0 }) };
      }
      progM = X.program('life', VS, FS);
      progD = X.program('life-depth', VS, 'void main(){}', { DEPTH: 1 });
    },
    build(zone) {
      packs = [];
      shore = [];
      deep = [];
      sand = [];
      clock = 0;
      const p = G.player;
      hx = p.x / 20;
      hz = p.y / 20;
      if (!zone.underwater) {
        for (let z = 0.8; z < W.d; z += 0.8) {
          for (let x = 0.8; x < W.w; x += 0.8) {
            if (inWater(x, z)) {
              if (inWater(x + 0.6, z) && inWater(x - 0.6, z) && inWater(x, z + 0.6) && inWater(x, z - 0.6)) deep.push([x, z]);
            } else if (openAt(x, z)) {
              const w = W.sample('water', x, z);
              if (w > 0.12 && w < 0.5) shore.push([x, z]);
              if (W.tileAt(x, z) === 's' && W.heightAt(x, z) > W.waterY) sand.push([x, z]);
            }
          }
        }
      }
      lamps = X.lamps.filter(l => !l.on && l.y - W.anyHeight(l.x, l.z) > 1.9).map(l => [l.x, l.z, l.y]);
      const bio = zone.biome;
      const L = { ...(LAND[bio] || {}), ...(ZONE[G.world.zoneId] || {}) };
      for (const k of Object.keys(L)) if (L[k] > 0) packs.push(...MAKE[k](L[k], bio));
    },
    update(dt) {
      if (!packs || !slots) return;
      const p = G.player;
      hx = p.x / 20;
      hz = p.y / 20;
      clock += dt;
      noisy = p.attackT > 0 || p.dodgeT > 0 ? 1 : Math.max(0, noisy - dt);
      for (const k in slots) slots[k].n = 0;
      if (X.quality.rung >= 9) return; // 一番軽い段では出さない
      for (const f of packs) f(Math.min(dt, 0.1));
      for (const k in slots) if (slots[k].n) slots[k].mesh.update('iA', slots[k].buf, slots[k].n * 16);
    },
    shadow() {
      if (!slots) return;
      const gl = X.gl;
      let any = false;
      for (const k of ['bird', 'hare', 'deer', 'gull', 'cat', 'sit', 'hen']) {
        const s = slots[k];
        if (!s.n) continue;
        if (!any) {
          gl.disable(gl.CULL_FACE);
          progD.use();
        }
        any = true;
        s.mesh.draw(s.n, s.first, s.count);
      }
    },
    draw() {
      if (!slots) return;
      const gl = X.gl;
      let any = false;
      for (const k in slots) {
        const s = slots[k];
        if (!s.n) continue;
        if (!any) {
          gl.disable(gl.CULL_FACE);
          progM.use();
        }
        any = true;
        s.mesh.draw(s.n, s.first, s.count);
      }
    },
    // 試験と調べもの用
    count: () => Object.fromEntries(Object.keys(slots || {}).map(k => [k, slots[k].n])),
    slots: () => slots,
    put,
  };
  X.life = layer;
  X.layer(layer);
})();
