'use strict';
// ASTRAVEIL フル3D: 建物の部材と家財道具。どれも「足もとが原点・正面が +Z」で、Builder に部品を足していく。
// 街の設計(props_town.js)と調べられる物(actors_props.js)が共通で使う。
(() => {
  const X = G.gfx;
  const { K } = X.props;
  const N = X.noise;
  const PI = Math.PI;
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const P = (X.props.parts = {});

  const WOOD = (P.WOOD = { dark: '#775539', mid: '#8a6445', light: '#ad8559', grey: '#8f8472', red: '#7d4530', white: '#e2dccd' });
  const STONE = (P.STONE = { warm: '#a99b84', grey: '#8d8c88', dark: '#64656a', pale: '#c9c1ae', blue: '#7b8592' });
  const IRON = '#50535a';
  const BRASS = '#b98d45';

  // ======== 平たい図形(看板の飾り) ========
  const arc = (cx, cy, r, a0, a1, n) => {
    const o = [];
    for (let i = 0; i <= n; i++) {
      const a = lerp(a0, a1, i / n);
      o.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    return o;
  };
  const shapes = (P.shapes = {
    // 角度は2つの円がちょうど交わる所(ずらすと先端で輪郭が交差し、面が欠ける)
    moon: r => [...arc(0, 0, r, 0.828, PI * 2 - 0.828, 22), ...arc(r * 0.42, 0, r * 0.78, PI * 2 - 1.236, 1.236, 18).slice(1, -1)],
    shield: r => [[-r * 0.8, r], [0, r * 0.86], [r * 0.8, r], [r * 0.84, r * 0.1], [r * 0.55, -r * 0.62], [0, -r * 1.1], [-r * 0.55, -r * 0.62], [-r * 0.84, r * 0.1]],
    star: (r, n = 8, k = 0.42) => {
      const o = [];
      for (let i = 0; i < n * 2; i++) {
        const a = (i / (n * 2)) * PI * 2 + PI / 2;
        const q = i % 2 ? r * k : i % 4 ? r * 0.72 : r;
        o.push([Math.cos(a) * q, Math.sin(a) * q]);
      }
      return o;
    },
    sword: L => [[-0.035, 0], [0.035, 0], [0.035, 0.2], [0.13, 0.2], [0.13, 0.26], [0.055, 0.26], [0.05, L - 0.12], [0, L], [-0.05, L - 0.12], [-0.055, 0.26], [-0.13, 0.26], [-0.13, 0.2], [-0.035, 0.2]],
    hammer: s => [[-0.035 * s, -0.5 * s], [0.035 * s, -0.5 * s], [0.04 * s, 0.2 * s], [0.24 * s, 0.2 * s], [0.26 * s, 0.24 * s], [0.26 * s, 0.44 * s], [-0.18 * s, 0.44 * s], [-0.3 * s, 0.32 * s], [-0.18 * s, 0.2 * s], [-0.04 * s, 0.2 * s]],
    anvil: s => [[-0.26 * s, 0], [0.26 * s, 0], [0.22 * s, 0.1 * s], [0.1 * s, 0.16 * s], [0.1 * s, 0.28 * s], [0.3 * s, 0.34 * s], [0.3 * s, 0.5 * s], [-0.3 * s, 0.5 * s], [-0.56 * s, 0.46 * s], [-0.3 * s, 0.34 * s], [-0.1 * s, 0.28 * s], [-0.1 * s, 0.16 * s], [-0.22 * s, 0.1 * s]],
    bag: s => [[-0.1 * s, 0.5 * s], [-0.16 * s, 0.62 * s], [0, 0.56 * s], [0.16 * s, 0.62 * s], [0.1 * s, 0.5 * s], [0.12 * s, 0.4 * s], [0.34 * s, 0.14 * s], [0.4 * s, -0.12 * s], [0.28 * s, -0.36 * s], [0, -0.42 * s], [-0.28 * s, -0.36 * s], [-0.4 * s, -0.12 * s], [-0.34 * s, 0.14 * s], [-0.12 * s, 0.4 * s]],
    fish: s => [[-0.5 * s, 0], [-0.3 * s, 0.2 * s], [0, 0.26 * s], [0.26 * s, 0.1 * s], [0.52 * s, 0.26 * s], [0.44 * s, 0], [0.52 * s, -0.26 * s], [0.26 * s, -0.1 * s], [0, -0.22 * s], [-0.3 * s, -0.16 * s]],
    anchor: s => [[-0.05 * s, 0.42 * s], [0.05 * s, 0.42 * s], [0.05 * s, 0.3 * s], [0.24 * s, 0.3 * s], [0.24 * s, 0.2 * s], [0.05 * s, 0.2 * s], [0.05 * s, -0.36 * s], [0.26 * s, -0.24 * s], [0.34 * s, -0.04 * s], [0.44 * s, -0.24 * s], [0.24 * s, -0.46 * s], [0, -0.54 * s], [-0.24 * s, -0.46 * s], [-0.44 * s, -0.24 * s], [-0.34 * s, -0.04 * s], [-0.26 * s, -0.24 * s], [-0.05 * s, -0.36 * s], [-0.05 * s, 0.2 * s], [-0.24 * s, 0.2 * s], [-0.24 * s, 0.3 * s], [-0.05 * s, 0.3 * s]],
    rabbit: s => [[-0.26 * s, -0.3 * s], [0.26 * s, -0.3 * s], [0.34 * s, -0.08 * s], [0.24 * s, 0.14 * s], [0.26 * s, 0.5 * s], [0.18 * s, 0.62 * s], [0.08 * s, 0.5 * s], [0.06 * s, 0.2 * s], [-0.06 * s, 0.2 * s], [-0.08 * s, 0.5 * s], [-0.18 * s, 0.62 * s], [-0.26 * s, 0.5 * s], [-0.24 * s, 0.14 * s], [-0.34 * s, -0.08 * s]],
    disc: (r, n = 18) => arc(0, 0, r, 0, PI * 2 * (1 - 1 / n), n - 1),
  });

  // ======== 壁と開口 ========
  // open: [{x,y,w,h, arch:円弧の高さ, round:丸窓, fill(B,o)}]。x は中心、y は下端。壁面は z=0、奥行きは dp
  P.wall = (B, x0, x1, y0, y1, open = [], top, dp = 0.16) => {
    const xs = [x0, x1];
    const ys = [y0, y1];
    for (const o of open) {
      xs.push(o.x - o.w / 2, o.x + o.w / 2);
      ys.push(o.y, o.y + o.h);
    }
    if (top) xs.push(0);
    const fine = (a, lo, hi) => {
      const s = [...new Set(a.map(v => Math.round(clamp(v, lo, hi) * 1e4) / 1e4))].sort((p, q) => p - q);
      const o = [s[0]];
      for (let i = 1; i < s.length; i++) {
        const n = Math.ceil((s[i] - s[i - 1]) / 0.85);
        for (let k = 1; k <= n; k++) o.push(lerp(s[i - 1], s[i], k / n));
      }
      return o;
    };
    const X1 = fine(xs, x0, x1);
    const Y1 = fine(ys, y0, y1);
    const ou = B.rnd() * 6;
    const ov = B.rnd() * 6;
    const uv = (xa, ya, xb, yb) => [ou + xa, ov - ya, ou + xb, ov - ya, ou + xb, ov - yb, ou + xa, ov - yb];
    const inside = (x, y) => open.some(o => Math.abs(x - o.x) < o.w / 2 - 1e-3 && y > o.y + 1e-3 && y < o.y + o.h - 1e-3);
    for (let i = 0; i < X1.length - 1; i++) {
      for (let j = 0; j < Y1.length - 1; j++) {
        if (inside((X1[i] + X1[i + 1]) / 2, (Y1[j] + Y1[j + 1]) / 2)) continue;
        B.quad([X1[i], Y1[j], 0], [X1[i + 1], Y1[j], 0], [X1[i + 1], Y1[j + 1], 0], [X1[i], Y1[j + 1], 0], uv(X1[i], Y1[j], X1[i + 1], Y1[j + 1]), [0, 0, 1]);
      }
      if (top) {
        const a = X1[i];
        const b = X1[i + 1];
        const n = 3;
        for (let k = 0; k < n; k++) {
          const f = (x, t) => lerp(y1, Math.max(y1, top(x)), t);
          const A = [a, f(a, k / n), 0];
          const E = [b, f(b, k / n), 0];
          const C = [b, f(b, (k + 1) / n), 0];
          const D = [a, f(a, (k + 1) / n), 0];
          B.quad(A, E, C, D, [ou + a, ov - A[1], ou + b, ov - E[1], ou + b, ov - C[1], ou + a, ov - D[1]], [0, 0, 1]);
        }
      }
    }
    for (const o of open) {
      const a = o.x - o.w / 2;
      const b = o.x + o.w / 2;
      const c = o.y;
      const d = o.y + o.h;
      const ed = [];
      if (o.round) {
        const r = o.w / 2;
        for (let i = 0; i <= 20; i++) {
          const t = (i / 20) * PI * 2;
          ed.push([o.x + Math.cos(t) * r, c + r + Math.sin(t) * r]);
        }
        const cn = [[b, d], [a, d], [a, c], [b, c]];
        for (let q = 0; q < 4; q++) {
          for (let i = 0; i < 5; i++) {
            const p = ed[q * 5 + i];
            const r2 = ed[q * 5 + i + 1];
            B.quad([cn[q][0], cn[q][1], 0], [p[0], p[1], 0], [r2[0], r2[1], 0], [cn[q][0], cn[q][1], 0], [ou + cn[q][0], ov - cn[q][1], ou + p[0], ov - p[1], ou + r2[0], ov - r2[1], ou + cn[q][0], ov - cn[q][1]], [0, 0, 1]);
          }
        }
      } else {
        ed.push([b, d - (o.arch || 0)], [b, c], [a, c], [a, d - (o.arch || 0)]);
        if (o.arch) {
          const pts = [];
          for (let i = 0; i <= 10; i++) {
            const t = PI - (i / 10) * PI;
            pts.push([o.x + (Math.cos(t) * o.w) / 2, d - o.arch + Math.sin(t) * o.arch]);
          }
          for (let i = 0; i < 10; i++) {
            const q = i < 5 ? [a, d] : [b, d];
            const p = pts[i];
            const r2 = pts[i + 1];
            B.quad([q[0], q[1], 0], [p[0], p[1], 0], [r2[0], r2[1], 0], [q[0], q[1], 0], [ou + q[0], ov - q[1], ou + p[0], ov - p[1], ou + r2[0], ov - r2[1], ou + q[0], ov - q[1]], [0, 0, 1]);
          }
          B.quad([a, d, 0], [pts[5][0], pts[5][1], 0], [b, d, 0], [a, d, 0], null, [0, 0, 1]);
          ed.push(...pts.slice(1));
        } else ed.push([b, d]);
      }
      const D = o.dp || dp;
      for (let i = 0; i < ed.length - 1; i++) B.quad([ed[i][0], ed[i][1], 0], [ed[i + 1][0], ed[i + 1][1], 0], [ed[i + 1][0], ed[i + 1][1], -D], [ed[i][0], ed[i][1], -D]);
      if (o.fill) B.keep(() => B.at(o.x, o.y, -D, 0, () => o.fill(B, o, D)));
    }
  };

  // ======== 窓 ========
  // w,h は開口の大きさ。o: {frame, lit, nx, ny, shutter, box, sill, arch, round, dp, casing}
  P.window = (B, w, h, o = {}) => {
    const dp = o.dp || 0.16;
    const fr = o.frame || WOOD.dark;
    B.glow('glass', o.tint || '#ffffff', o.lit === undefined ? 0.4 + 0.6 * B.rnd() : o.lit);
    if (o.round || o.arch) {
      // 丸窓・アーチ窓のガラスは枠の形に切る(塔の曲面で角がはみ出さないように)
      const ol = [];
      if (o.round) for (let i = 0; i < 20; i++) ol.push([Math.cos((i / 20) * PI * 2) * (w / 2), h / 2 + Math.sin((i / 20) * PI * 2) * (h / 2)]);
      else {
        ol.push([-w / 2, 0], [w / 2, 0]);
        for (let i = 0; i <= 10; i++) ol.push([Math.cos((i / 10) * PI) * (w / 2), h - o.arch + Math.sin((i / 10) * PI) * o.arch]);
      }
      const c = B.v(0, h / 2, 0.02, 0, 0, 1, 0, (0.5 * h) / w);
      const id = ol.map(q => B.v(q[0], q[1], 0.02, 0, 0, 1, q[0] / w, q[1] / w));
      for (let i = 0; i < id.length; i++) B.tri(c, id[i], id[(i + 1) % id.length]);
    } else B.quad([-w / 2, 0, 0.02], [w / 2, 0, 0.02], [w / 2, h, 0.02], [-w / 2, h, 0.02], [-0.5, 0, 0.5, 0, 0.5, h / w, -0.5, h / w], [0, 0, 1]);
    const nx = o.nx === undefined ? 1 : o.nx;
    const ny = o.ny === undefined ? 2 : o.ny;
    B.mat('timber', fr);
    B.mid(() => {
      const chord = t => (o.round ? Math.sqrt(Math.max(0, 1 - t * t)) : 1);
      for (let i = 1; i <= nx; i++) {
        const t = (2 * i) / (nx + 1) - 1;
        const k = chord(t);
        const top = o.arch ? h - o.arch + o.arch * Math.sqrt(Math.max(0, 1 - t * t)) : h * (0.5 + 0.5 * k);
        const bot = h * (0.5 - 0.5 * k) * (o.round ? 1 : 0);
        B.box((t * w) / 2, bot, 0.045, 0.035, top - bot, 0.04);
      }
      for (let i = 1; i <= ny; i++) {
        const y = (h * i) / (ny + 1);
        const k = o.round ? chord((2 * i) / (ny + 1) - 1) : o.arch && y > h - o.arch ? Math.sqrt(Math.max(0, 1 - Math.pow((y - h + o.arch) / o.arch, 2))) : 1;
        B.box(0, y - 0.017, 0.045, w * k, 0.034, 0.045);
      }
    });
    if (o.round) {
      const r = w / 2 + 0.035;
      const pts = [];
      for (let i = 0; i <= 20; i++) pts.push([Math.cos((i / 20) * PI * 2) * r, h / 2 + Math.sin((i / 20) * PI * 2) * r, dp + 0.02]);
      B.tube(pts, 0.05, 6);
      return;
    }
    if (o.casing !== false) {
      const c = o.casingW || 0.085;
      if (o.arch) {
        const pts = [[-w / 2 - c / 2, 0, dp + 0.02], [-w / 2 - c / 2, h - o.arch, dp + 0.02]];
        for (let i = 1; i < 10; i++) {
          const t = PI - (i / 10) * PI;
          pts.push([Math.cos(t) * (w / 2 + c / 2), h - o.arch + Math.sin(t) * (o.arch + c / 2), dp + 0.02]);
        }
        pts.push([w / 2 + c / 2, h - o.arch, dp + 0.02], [w / 2 + c / 2, 0, dp + 0.02]);
        B.tube(pts, c * 0.62, 5);
      } else {
        for (const s of [-1, 1]) B.box(s * (w / 2 + c / 2), -0.02, dp + 0.012, c, h + 0.04, 0.05);
        B.box(0, h, dp + 0.02, w + c * 2 + 0.06, c * 1.15, 0.075);
      }
    }
    B.box(0, -0.075, dp + 0.045, w + 0.26, 0.075, 0.16, 0.012);
    if (o.shutter) P.shutters(B, w, h, dp, o.shutter, o.arch);
    if (o.box) B.at(0, -0.1, dp + 0.16, 0, () => P.flowerBox(B, w + 0.12, o.box));
  };
  P.shutters = (B, w, h, dp, hex) => {
    const sw = w / 2 + 0.02;
    for (const s of [-1, 1]) {
      B.at(s * (w / 2 + 0.1), 0, dp + 0.03, 0, () => {
        B.rotY(s * -0.10);
        B.mat('plank', hex);
        B.box((s * sw) / 2, -0.01, 0, sw, h + 0.02, 0.035, 0, 'y');
        B.mid(() => {
          B.mat('timber', hex);
          B.tone(0.78, () => {
            for (const y of [0.16, 0.80]) B.box((s * sw) / 2, h * y, 0.03, sw * 0.94, 0.07, 0.03);
          });
        });
        B.near(() => {
          B.mat('metal', IRON, { par: 0.6 });
          for (const y of [0.18, 0.82]) B.box(s * 0.06, h * y, 0.05, 0.16, 0.035, 0.014);
        });
      });
    }
  };
  const FLOWERS = {
    warm: ['#ff6a4a', '#ffc23e', '#ff8a5c', '#fff0d0'],
    pink: ['#ff8fb8', '#ffd0e0', '#e85a8c', '#ffffff'],
    blue: ['#7f9cff', '#c4b0ff', '#ffffff', '#5a78e0'],
    white: ['#ffffff', '#fff3cf', '#e6ecff'],
    sun: ['#ffd23c', '#ffb02a', '#fff0a8'],
    vine: ['#e0489a', '#ff7ac0', '#c22f7c'],
  };
  const LEAF = ['#4f7a2e', '#6a963c', '#3d6428', '#7da548'];
  P.flowers = (B, x, y, z, rx, ry, rz, kind, nl = 26, nf = 12, r = 0.045) => {
    B.mid(() => B.leaves(x, y, z, rx, ry, rz, nl, 0.075, LEAF));
    B.near(() => B.leaves(x, y, z, rx * 1.05, ry * 1.08, rz * 1.05, Math.round(nl * 1.3), 0.055, LEAF));
    const F = FLOWERS[kind] || FLOWERS.warm;
    const put = n => {
      for (let i = 0; i < n; i++) {
        const a = B.rnd() * PI * 2;
        const h = 0.1 + 0.9 * B.rnd();
        const c = Math.sqrt(1 - h * h * 0.8);
        const d = [Math.cos(a) * c, h, Math.sin(a) * c];
        B.bloom(x + d[0] * rx * 1.1, y + d[1] * ry * 1.12, z + d[2] * rz * 1.12, r * (0.75 + 0.6 * B.rnd()), F[Math.floor(B.rnd() * F.length)], d[0], d[1] + 0.5, d[2] + 0.2);
      }
    };
    B.mid(() => put(Math.ceil(nf * 0.6)));
    B.near(() => put(Math.ceil(nf * 0.7)));
  };
  P.flowerBox = (B, w, kind = 'warm') => {
    B.mat('plank', WOOD.mid);
    B.box(0, -0.2, 0, w, 0.2, 0.2, 0.012);
    const n = Math.max(2, Math.round(w / 0.32));
    for (let i = 0; i < n; i++) P.flowers(B, lerp(-w / 2 + 0.14, w / 2 - 0.14, i / (n - 1)), 0.05, 0.02, 0.2, 0.15, 0.16, kind, 16, 8, 0.045);
    B.mid(() => {
      for (let i = 0; i < 3; i++) B.leaves(lerp(-w / 2 + 0.1, w / 2 - 0.1, (i + 0.5) / 3), -0.12, 0.12, 0.1, 0.14, 0.05, 8, 0.07, LEAF);
    });
  };

  // ======== 扉 ========
  // o: {color, arch, frame, step, glass, double, open}
  P.door = (B, w, h, o = {}) => {
    const dp = o.dp || 0.18;
    const col = o.color || WOOD.red;
    const leaf = (x, ww, s) => {
      B.at(x, 0, 0.03, 0, () => {
        const top = o.arch || 0;
        B.mat('plank', col);
        if (top) {
          const pts = [[-ww / 2, 0], [ww / 2, 0]];
          for (let i = 0; i <= 8; i++) {
            const q = lerp(ww / 2, -ww / 2, i / 8) + x;
            pts.push([q - x, h - top + Math.sqrt(Math.max(0, 1 - Math.pow(q / (w / 2), 2))) * top]);
          }
          const f = pts.filter((p, i) => i < 2 || i === 2 || Math.abs(p[1] - pts[i - 1][1]) + Math.abs(p[0] - pts[i - 1][0]) > 0.01);
          // 板目を縦にするため UV を入れ替えて押し出す
          B.save(() => {
            const v = B.v;
            B.v = function (px, py, pz, a, b, c, u, t) {
              return v.call(this, px, py, pz, a, b, c, t, u);
            };
            B.extrude(f, 0.06);
            delete B.v;
          });
        } else B.box(0, 0, 0, ww, h, 0.06, 0, 'y');
        B.mid(() => {
          B.mat('metal', IRON, { par: 0.6 });
          for (const y of [0.17, 0.72]) {
            B.box(-s * ww * 0.12, h * y, 0.04, ww * 0.72, 0.06, 0.02);
            B.near(() => {
              for (const q of [-0.3, 0, 0.26]) B.ball(-s * ww * 0.12 + q * ww, h * y + 0.03, 0.055, 0.018, 0.018, 0.014, 5);
            });
          }
          B.mat('metal', BRASS);
          B.ball(s * ww * 0.36, h * 0.46, 0.07, 0.035, 0.035, 0.03, 6);
        });
        if (o.glass) {
          B.glow('glass', '#ffffff', 0.9);
          B.quad([-ww * 0.24, h * 0.55, 0.034], [ww * 0.24, h * 0.55, 0.034], [ww * 0.24, h * 0.8, 0.034], [-ww * 0.24, h * 0.8, 0.034], [-0.5, 0, 0.5, 0, 0.5, 0.8, -0.5, 0.8], [0, 0, 1]);
          B.mat('timber', col);
          B.mid(() => {
            B.box(0, h * 0.55, 0.045, 0.03, h * 0.25, 0.03);
            B.box(0, h * 0.67, 0.045, ww * 0.5, 0.03, 0.03);
          });
        }
      });
    };
    if (o.double) {
      leaf(-w / 4, w / 2 - 0.01, 1);
      leaf(w / 4, w / 2 - 0.01, -1);
    } else leaf(0, w, 1);
    // 額縁
    B.mat(o.stone ? 'ashlar' : 'timber', o.frame || WOOD.dark);
    const c = o.stone ? 0.2 : 0.12;
    if (o.arch) {
      const n = o.stone ? 9 : 12;
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const t = PI - (i / n) * PI;
        pts.push([Math.cos(t) * (w / 2 + c / 2), h - o.arch + Math.sin(t) * (o.arch + c / 2), dp + 0.02]);
      }
      for (let i = 0; i < n; i++) B.beam(pts[i], pts[i + 1], 0.10, c * (o.stone ? 1 + 0.12 * (i % 2) : 1), o.stone ? 0.015 : 0);
      for (const s of [-1, 1]) B.box(s * (w / 2 + c / 2), 0, dp + 0.02, c, h - o.arch, 0.10, 0.012);
    } else {
      for (const s of [-1, 1]) B.box(s * (w / 2 + c / 2), 0, dp + 0.02, c, h, 0.10, 0.012);
      B.box(0, h, dp + 0.03, w + c * 2 + 0.1, c * 1.2, 0.13, 0.015);
    }
    // 踏み石
    if (o.step !== 0) {
      B.mat('ashlar', o.stepHex || STONE.warm, { par: 0.5 });
      B.box(0, -(o.step || 0.2), dp + 0.28, w + 0.5, o.step || 0.2, 0.62, 0.03);
    }
  };

  // ======== 屋根 ========
  // +Z を向いた片流れの1面。Pf(t)->[z,y] は棟から軒への線、ex(t) は半分の長さ
  // rowM: 1段の長さ(素材の目に合わせる)
  const ROW = { tile: 2 / 6, shingle: 2 / 7, thatch: 2 / 3, metal: 0.8, plank: 0.25, ashlar: 0.417 };
  P.slope = (B, mat, o) => {
    const { Pf, ex, seg = 8 } = o;
    const th = o.th === undefined ? 0.05 : o.th;
    const sag = o.sag || 0;
    const M = 24;
    let len = 0;
    let q = Pf(0);
    const cum = [0];
    for (let i = 1; i <= M; i++) {
      const p = Pf(i / M);
      len += Math.hypot(p[0] - q[0], p[1] - q[1]);
      cum.push(len);
      q = p;
    }
    const at = l => {
      let i = 0;
      while (i < M - 1 && cum[i + 1] < l) i++;
      return clamp((i + (l - cum[i]) / Math.max(1e-6, cum[i + 1] - cum[i])) / M, 0, 1);
    };
    const rm = ROW[mat] || 0.3;
    const rows = o.rows || Math.max(3, Math.round(len / rm));
    const ou = Math.floor(B.rnd() * 5);
    const wob = [];
    for (let i = 0; i <= rows; i++) wob.push(Array.from({ length: seg + 1 }, () => [(B.rnd() - 0.5) * (o.jit || 0.03), (B.rnd() - 0.5) * (o.jit || 0.03)]));
    const pt = (i, k, lift) => {
      const t = at((i / rows) * len + (i > 0 && i < rows ? wob[i][k][1] : i === rows ? wob[i][k][1] * 1.4 : 0));
      const p = Pf(t);
      const p2 = Pf(Math.min(1, t + 0.02));
      const p1 = Pf(Math.max(0, t - 0.02));
      let nz = -(p2[1] - p1[1]);
      let ny = p2[0] - p1[0];
      const l = Math.hypot(nz, ny) || 1;
      nz /= l;
      ny /= l;
      const f = (k / seg) * 2 - 1;
      const L = lift + wob[i][k][0] * 0.6;
      return [f * ex(t), p[1] + ny * L - sag * (1 - f * f), p[0] + nz * L];
    };
    const uvM = rm; // テクスチャの段と実際の段を合わせる
    for (let i = 0; i < rows; i++) {
      for (let k = 0; k < seg; k++) {
        const a = pt(i, k, 0);
        const b = pt(i, k + 1, 0);
        const c = pt(i + 1, k + 1, th);
        const d = pt(i + 1, k, th);
        const v0 = i * uvM;
        const v1 = (i + 0.985) * uvM;
        B.quad(a, b, c, d, [ou + a[0], v0, ou + b[0], v0, ou + c[0], v1, ou + d[0], v1]);
        const last = i === rows - 1;
        const dark = mat === 'thatch' ? (last ? 0.78 : 1) : 0.62;
        const eave = o.eave || th * 1.2;
        const c2 = pt(i + 1, k + 1, last ? -eave : -0.005);
        const d2 = pt(i + 1, k, last ? -eave : -0.005);
        B.only(last ? 0 : 1, () => B.tone(dark, () => B.quad(d, c, c2, d2, [ou + d[0], v1, ou + c[0], v1, ou + c[0], v1 + 0.02, ou + d[0], v1 + 0.02])));
      }
    }
  };
  // 屋根の断面: 棟の高さ rise、壁の奥行き hz、軒の出 over、軒先の反り flare
  P.profile = (y, hz, rise, over, flare = 0, belly = 0) => t => {
    const k = (hz + over) / hz;
    const s = t * k;
    return [t * (hz + over), y + rise - rise * s + flare * Math.pow(t, 5) + belly * Math.sin(Math.min(1, s) * PI)];
  };
  // 切妻。X 方向に棟が走る。o: {w,d,y,rise,over,verge,mat,hex,flare,belly,sag,par,barge,cap,seg}
  P.gable = (B, o) => {
    const hz = o.d / 2;
    const L = o.w / 2 + (o.verge === undefined ? 0.45 : o.verge);
    const Pf = P.profile(o.y, hz, o.rise, o.over === undefined ? 0.55 : o.over, o.flare || 0, o.belly || 0);
    const m = o.mat || 'shingle';
    const th = m === 'thatch' ? 0.025 : m === 'tile' ? 0.055 : 0.045;
    const lift = m === 'thatch' ? 0.24 : 0.09;
    for (const yaw of [0, PI]) {
      B.at(0, lift, 0, yaw, () => {
        B.mat(m, o.hex, { par: o.par || 0 });
        P.slope(B, m, { rows: o.rows, Pf, ex: () => L, seg: o.seg || Math.max(5, Math.round(o.w * 1.15)), th, sag: o.sag || 0, jit: m === 'thatch' ? 0.05 : 0.03, eave: m === 'thatch' ? 0.3 : 0 });
      });
      // 軒裏と垂木
      B.at(0, 0, 0, yaw, () => {
        B.mat('plank', o.under || WOOD.dark);
        const sg = x => (o.sag || 0) * (1 - (x / L) * (x / L));
        const n = 5;
        for (let i = 0; i < n; i++) {
          const a = Pf(i / n);
          const b = Pf((i + 1) / n);
          if (i < n - 2) {
            const v = L - o.w / 2 + 0.05;
            for (const s of [-1, 1]) B.quad([s * (L - v), a[1] + 0.02, a[0]], [s * (L - 0.04), a[1] + 0.02, a[0]], [s * (L - 0.04), b[1] + 0.02, b[0]], [s * (L - v), b[1] + 0.02, b[0]]);
            continue;
          }
          const e = L - 0.04;
          for (let k = 0; k < 4; k++) {
            const p = lerp(-e, e, k / 4);
            const q = lerp(-e, e, (k + 1) / 4);
            B.quad([p, a[1] + 0.02 - sg(p), a[0]], [q, a[1] + 0.02 - sg(q), a[0]], [q, b[1] + 0.02 - sg(q), b[0]], [p, b[1] + 0.02 - sg(p), b[0]]);
          }
        }
        B.near(() => {
          B.mat('timber', o.barge || WOOD.dark);
          const c = Math.round((L * 2) / 0.62);
          for (let i = 0; i <= c; i++) {
            const x = lerp(-L + 0.1, L - 0.1, i / c);
            const a = Pf(0.74);
            const b = Pf(0.985);
            B.beam([x, a[1] - 0.10 - sg(x), a[0]], [x, b[1] - 0.05 - sg(x), b[0]], 0.08, 0.11);
          }
        });
      });
      // 破風板
      if (o.barge !== null) {
        B.at(0, 0, 0, yaw, () => {
          B.mat('timber', o.barge || WOOD.dark);
          const k = 4;
          for (const s of [-1, 1]) {
            for (let i = 0; i < k; i++) {
              const a = Pf(i / k);
              const b = Pf((i + 1) / k);
              B.beam([s * (L - 0.02), a[1] + lift - 0.08, a[0]], [s * (L - 0.02), b[1] + lift - 0.08, b[0]], 0.065, m === 'thatch' ? 0.3 : 0.22, 0.012);
            }
          }
        });
      }
    }
    // 棟
    const yr = Pf(0)[1] + lift;
    if (m === 'thatch') {
      B.mat('thatch', o.hex);
      B.tone(0.8, () => {
        const pts = [];
        for (let i = 0; i <= 10; i++) pts.push([lerp(-L - 0.06, L + 0.06, i / 10), yr + 0.02 - (o.sag || 0) * (1 - Math.pow(i / 5 - 1, 2)), 0]);
        B.tube(pts, 0.2, 8);
      });
      B.mat('timber', WOOD.dark);
      B.mid(() => {
        for (let i = 0; i <= 5; i++) {
          const x = lerp(-L + 0.3, L - 0.3, i / 5);
          for (const s of [-1, 1]) B.beam([x + 0.05, yr + 0.3, s * -0.1], [x - 0.05, yr - 0.14, s * 0.42], 0.055, 0.055);
        }
      });
    } else {
      B.mat(m === 'tile' ? 'tile' : 'timber', o.cap || (m === 'tile' ? o.hex : o.barge) || WOOD.dark);
      const n = Math.round((L * 2) / 0.42);
      for (let i = 0; i < n; i++) {
        const x0 = lerp(-L - 0.04, L + 0.04, i / n);
        const x1 = lerp(-L - 0.04, L + 0.04, (i + 1) / n);
        const y = x => yr + 0.02 - (o.sag || 0) * (1 - Math.pow(x / L, 2));
        B.tone(0.9 + 0.25 * B.rnd(), () => B.beam([x0 - 0.03, y(x0) + 0.012 * (i % 2), 0], [x1, y(x1) + 0.012 * (i % 2), 0], 0.24, 0.13, 0.04));
      }
    }
    return { yr, L, Pf };
  };
  // 寄棟
  P.hip = (B, o) => {
    const hz = o.d / 2;
    const hx = o.w / 2;
    const ov = o.over === undefined ? 0.5 : o.over;
    const rg = Math.max(0, hx - hz * (o.steep || 1));
    const m = o.mat || 'tile';
    const lift = 0.08;
    const A = P.profile(o.y, hz, o.rise, ov, o.flare || 0, o.belly || 0);
    const E = t => {
      const p = A(t);
      return [rg + (hx + ov - rg) * t, p[1]];
    };
    for (let q = 0; q < 4; q++) {
      B.at(0, lift, 0, (q * PI) / 2, () => {
        B.mat(m, o.hex, { par: o.par || 0 });
        P.slope(B, m, q % 2 ? { Pf: E, ex: t => (hz + ov) * t, seg: 6 } : { Pf: A, ex: t => rg + (hx + ov - rg) * t, seg: 9 });
        B.mat('plank', o.under || WOOD.dark);
        const w2 = q % 2 ? hz : hx;
        const d2 = q % 2 ? hx : hz;
        B.quad([-w2, o.y - 0.02, d2 - 0.02], [w2, o.y - 0.02, d2 - 0.02], [w2 + ov, A(1)[1] - 0.05, d2 + ov], [-w2 - ov, A(1)[1] - 0.05, d2 + ov]);
      });
    }
    // 隅棟と大棟
    B.mat(m === 'tile' ? 'tile' : 'timber', o.cap || o.hex);
    B.tone(0.88, () => {
      if (rg > 0.05) B.beam([-rg, A(0)[1] + lift + 0.04, 0], [rg, A(0)[1] + lift + 0.04, 0], 0.22, 0.14, 0.04);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          for (let i = 0; i < 5; i++) {
            const a = A(i / 5);
            const b = A((i + 1) / 5);
            const e0 = E(i / 5)[0];
            const e1 = E((i + 1) / 5)[0];
            B.beam([sx * e0, a[1] + lift + 0.05, sz * a[0]], [sx * e1, b[1] + lift + 0.05, sz * b[0]], 0.17, 0.12, 0.035);
          }
        }
      }
    });
    return { yr: A(0)[1] + lift, rg };
  };
  // とんがり屋根・丸屋根
  P.cone = (B, mat, hex, r, h, o = {}) => {
    const rows = o.rows || Math.max(5, Math.round(Math.hypot(r, h) / (ROW[mat] || 0.33)));
    const seg = o.seg || 16;
    const f = o.dome ? t => [r * Math.sin((t * PI) / 2), h * Math.cos((t * PI) / 2)] : t => [r * (t + (o.flare || 0) * (Math.pow(t, 6) - t * 0.0)), h * (1 - t)];
    B.mat(mat, hex, { par: o.par || 0 });
    const rm = ROW[mat] || 0.33;
    for (let i = 0; i < rows; i++) {
      const a = f(i / rows);
      const b = f((i + 1) / rows);
      const l = o.dome ? 0.012 : 0.035;
      for (let k = 0; k < seg; k++) {
        const p = (q, j, e) => [Math.cos((j / seg) * PI * 2) * (q[0] + e), q[1] + e * 0.4, Math.sin((j / seg) * PI * 2) * (q[0] + e)];
        const u0 = (k / seg) * Math.round(PI * 2 * r * 0.5) * 2;
        const u1 = ((k + 1) / seg) * Math.round(PI * 2 * r * 0.5) * 2;
        const A = p(a, k, 0);
        const C = p(a, k + 1, 0);
        const D = p(b, k + 1, l);
        const E = p(b, k, l);
        const nn = o.dome ? (q, w) => [q[0] / r, (q[1] * r) / h / h, q[2] / r] : null;
        if (nn) {
          const i0 = B.v(...A, ...nn(A), u0, i * rm);
          B.v(...C, ...nn(C), u1, i * rm);
          B.v(...D, ...nn(D), u1, (i + 0.985) * rm);
          B.v(...E, ...nn(E), u0, (i + 0.985) * rm);
          B.tri(i0, i0 + 1, i0 + 2);
          B.tri(i0, i0 + 2, i0 + 3);
        } else B.quad(A, C, D, E, [u0, i * rm, u1, i * rm, u1, (i + 0.985) * rm, u0, (i + 0.985) * rm]);
        if (!o.dome) B.only(1, () => B.tone(0.6, () => B.quad(E, D, p(b, k + 1, 0), p(b, k, 0))));
      }
    }
  };

  // ======== 煙突・看板・灯り ========
  P.chimney = (B, x, z, y0, y1, s = 0.62, o = {}) => {
    B.at(x, 0, z, 0, () => {
      B.mat(o.mat || 'rubble', o.hex || STONE.warm, { par: 0.4 });
      B.box(0, y0, 0, s, y1 - y0, s, 0.02);
      B.box(0, y1, 0, s + 0.14, 0.12, s + 0.14, 0.03);
      B.mat('tile', o.pot || '#9a5a3e');
      B.cyl(0, y1 + 0.12, 0, 0.14, 0.11, 0.26, 8, false);
      B.mat('plaster', '#0c0a09');
      B.cyl(0, y1 + 0.12, 0, 0.1, 0.1, 0.18, 8);
    });
  };
  // 吊り灯籠。y は吊り元
  P.lantern = (B, x, y, z, s = 1, hex = '#ffc878', style = 'iron') => {
    B.at(x, y, z, 0, () => {
      B.scale(s);
      B.mat('metal', style === 'brass' ? BRASS : IRON);
      B.mid(() => B.cyl(0, -0.12, 0, 0.012, 0.012, 0.12, 4, false));
      B.lathe([[0.02, -0.12], [0.05, -0.15], [0.13, -0.2], [0.13, -0.215]], 6, { flat: true });
      B.lathe([[0.0, -0.47], [0.08, -0.465], [0.11, -0.44], [0.11, -0.425]], 6, { flat: true });
      B.mid(() => {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * PI * 2;
          B.beam([Math.cos(a) * 0.1, -0.43, Math.sin(a) * 0.1], [Math.cos(a) * 0.115, -0.21, Math.sin(a) * 0.115], 0.016, 0.016);
        }
      });
      B.glow('lamp', hex, 1);
      B.lathe([[0.088, -0.425], [0.1, -0.215]], 6, { flat: true });
    });
  };
  // 紙の提灯(月兎の郷)
  P.paperLamp = (B, x, y, z, r = 0.17, hex = '#ffe2b0', mark = true) => {
    B.at(x, y, z, 0, () => {
      B.glow('lamp', hex, 1);
      const prof = [];
      for (let i = 0; i <= 8; i++) {
        const t = (i / 8) * PI;
        prof.push([r * (0.42 + 0.58 * Math.pow(Math.sin(t), 0.7)) * (i % 2 ? 0.97 : 1.02), -r * 2.5 + (i / 8) * r * 2.3]);
      }
      B.lathe(prof, 10);
      B.mat('timber', '#2c2230');
      B.cyl(0, -r * 0.22, 0, r * 0.5, r * 0.5, 0.05, 8);
      B.cyl(0, -r * 2.62, 0, r * 0.46, r * 0.46, 0.05, 8);
      B.mid(() => {
        B.cyl(0, -r * 0.2, 0, 0.01, 0.01, r * 0.25, 4, false);
        B.mat('cloth', '#b8433a', { flex: 0.12 });
        B.cyl(0, -r * 2.62 - 0.22, 0, 0.012, 0.022, 0.22, 5, false);
      });
    });
  };
  // 店の看板: 壁から突き出た腕に、形のある板を下げる。side=+1 で右へ張り出す(壁は x=0)
  P.hangSign = (B, x, y, z, yaw, kind, o = {}) => {
    B.at(x, y, z, yaw, () => {
      const L = o.L || 0.95;
      B.mat('metal', IRON, { par: 0.6 });
      B.box(0, -0.18, 0.02, 0.1, 0.5, 0.04);
      B.beam([0, 0.2, 0], [0, 0.2, L + 0.12], 0.045, 0.045);
      B.mid(() => {
        const pts = [];
        for (let i = 0; i <= 10; i++) {
          const t = i / 10;
          pts.push([0, -0.12 + 0.3 * t + 0.1 * Math.sin(t * PI), 0.02 + 0.52 * t]);
        }
        B.tube(pts, 0.016, 5);
        const c = [];
        for (let i = 0; i <= 12; i++) {
          const a = i * 0.62;
          c.push([0, 0.2 + 0.075 - 0.075 * Math.cos(a) * (1 - i / 16), L + 0.12 + 0.09 * Math.sin(a) * (1 - i / 16)]);
        }
        B.tube(c, 0.014, 5);
        for (const q of [0.28, 0.72]) B.cyl(0, 0.02, L * q + 0.12, 0.01, 0.01, 0.18, 4, false);
      });
      B.at(0, -0.4, L * 0.5 + 0.12, PI / 2, () => {
        const r = o.r || 0.42;
        B.mat('plank', o.board || '#5d3a26');
        B.extrude(shapes.disc(r, 20), 0.07);
        B.mat('metal', BRASS);
        const ring = [];
        for (let i = 0; i <= 20; i++) ring.push([Math.cos((i / 20) * PI * 2) * r, Math.sin((i / 20) * PI * 2) * r, 0]);
        B.tube(ring, 0.032, 6);
        B.save(() => P.emblem(B, kind, r * 0.92));
      });
    });
  };
  // 紋章: 両面に浮き出る立体の絵。XY 平面
  P.emblem = (B, kind, s) => {
    const gold = '#e0b456';
    const d = 0.15;
    if (kind === 'inn') {
      B.mat('metal', gold, { gloss: 0.5 });
      B.at(-s * 0.06, s * 0.1, 0, 0, () => B.extrude(shapes.moon(s * 0.62), d));
      B.at(s * 0.42, s * 0.44, 0, 0, () => B.extrude(shapes.star(s * 0.26, 4, 0.4), d));
      B.mat('timber', '#efe3c6');
      B.box(s * 0.06, -s * 0.74, 0, s * 1.2, s * 0.15, d);
      B.box(-s * 0.54, -s * 0.92, 0, s * 0.11, s * 0.6, d);
      B.box(s * 0.62, -s * 0.92, 0, s * 0.11, s * 0.42, d);
      B.ball(-s * 0.3, -s * 0.5, 0, s * 0.2, s * 0.12, d * 0.5, 8);
    } else if (kind === 'shop') {
      B.mat('cloth', '#d9a04a', { gloss: 0.1 });
      B.at(0, -s * 0.04, 0, 0, () => B.extrude(shapes.bag(s * 1.25), d));
      B.mat('timber', '#6b2f22');
      B.at(0, -s * 0.12, 0, 0, () => B.extrude(shapes.star(s * 0.3, 4, 0.45), d + 0.03));
      B.box(0, s * 0.48, 0, s * 0.34, s * 0.09, d + 0.03);
    } else if (kind === 'guild') {
      B.mat('metal', '#dfe3e6', { gloss: 0.45 });
      for (const r of [-1, 1]) {
        B.save(() => {
          B.rotZ(r * 0.82);
          B.move(0, -s * 1.12, 0);
          B.scale(s * 1.95);
          B.extrude(shapes.sword(1.15), 0.1 / s);
        });
      }
      B.mat('plank', '#2a6a72');
      B.extrude(shapes.shield(s * 0.5), d + 0.05);
      B.mat('metal', gold, { gloss: 0.5 });
      B.extrude(shapes.star(s * 0.34, 4, 0.4), d + 0.09);
    } else if (kind === 'smith') {
      B.mat('metal', '#a9afb8', { gloss: 0.6 });
      B.at(0, -s * 0.72, 0, 0, () => B.extrude(shapes.anvil(s * 1.3), d));
      B.mat('metal', '#d98b3c', { gloss: 0.5 });
      B.at(s * 0.1, s * 0.38, 0, 0, () => {
        B.rotZ(-0.7);
        B.extrude(shapes.hammer(s * 0.95), d + 0.03);
      });
    } else if (kind === 'mage') {
      B.mat('metal', gold, { gloss: 0.6 });
      B.extrude(shapes.star(s * 0.86, 8, 0.4), d * 0.7);
      B.glow('gem', '#7ab8ff', 1);
      B.ball(0, 0, 0, s * 0.3, s * 0.3, 0.13, 10);
    } else if (kind === 'book') {
      B.mat('plank', '#8c2f2a');
      B.box(0, -s * 0.5, 0, s * 1.36, s * 0.92, d * 0.6);
      B.mat('plaster', '#f3e8cb');
      for (const q of [-1, 1]) B.at(q * s * 0.32, -s * 0.44, 0, 0, () => B.box(0, 0, 0, s * 0.56, s * 0.8, d));
      B.mat('metal', gold);
      B.box(0, -s * 0.55, 0, s * 0.07, s * 1.02, d + 0.04);
    } else if (kind === 'port') {
      B.mat('metal', '#e8eef2', { gloss: 0.4 });
      B.extrude(shapes.anchor(s * 1.45), d);
    } else if (kind === 'fish') {
      B.mat('plaster', '#eef4f8');
      B.extrude(shapes.fish(s * 1.35), d);
      B.mat('plaster', '#1d4468');
      B.ball(-s * 0.42, s * 0.06, 0, s * 0.06, s * 0.06, d * 0.62, 6);
    } else if (kind === 'moon') {
      B.mat('metal', '#f4dc92', { gloss: 0.5 });
      B.extrude(shapes.moon(s * 0.86), d);
      B.mat('plaster', '#fbf6ee');
      B.at(s * 0.2, -s * 0.02, 0, 0, () => B.extrude(shapes.rabbit(s * 0.62), d + 0.03));
    }
  };
  // 屋根の正面や壁に付ける横長の看板
  P.board = (B, x, y, z, w, h, text, hex = '#54331f') => {
    B.at(x, y, z, 0, () => {
      B.mat('plank', hex);
      B.box(0, -h / 2, 0, w, h, 0.07, 0.014);
      B.mat('timber', BRASS);
      for (const s of [-1, 1]) {
        B.box(0, s * (h / 2) - 0.03, 0.012, w + 0.05, 0.06, 0.09, 0.01);
        B.box(s * (w / 2), -h / 2, 0.012, 0.06, h, 0.09, 0.01);
      }
      B.decal(text, 0, 0, 0.041, h * 0.98, h * 0.98, hex);
    });
  };
  // 屋根の上に立てる看板。正面から店の種類が分かる
  P.roofSign = (B, x, y, z, kind, o = {}) => {
    const w = o.w || 1.5;
    const h = o.h || 1.0;
    B.at(x, y, z, 0, () => {
      B.mat('timber', o.frame || WOOD.dark);
      for (const s of [-1, 1]) {
        B.box(s * (w / 2), -0.7, 0, 0.12, h + 0.86, 0.12, 0.018);
        B.beam([s * (w / 2), 0.3, -0.04], [s * (w / 2), -0.2, -0.75], 0.07, 0.07);
      }
      B.box(0, -0.04, 0, w + 0.2, 0.12, 0.14, 0.018);
      B.box(0, h - 0.02, 0, w + 0.2, 0.12, 0.14, 0.018);
      B.mat('plank', o.hex || '#5b3a28');
      B.box(0, 0.04, -0.01, w - 0.06, h - 0.02, 0.07, 0, 'x');
      const tx = o.text ? w * 0.24 : 0;
      B.at(-tx, h / 2 + 0.01, 0.06, 0, () => P.emblem(B, kind, h * 0.44));
      if (o.text) B.decal(o.text, tx, h / 2, 0.034, h * 0.8, h * 0.8, o.hex || '#5b3a28');
      P.gable(B, { w: w + 0.1, d: 0.34, y: h + 0.12, rise: 0.2, over: 0.16, verge: 0.16, mat: 'shingle', hex: o.roof || '#7c5a44', barge: o.frame || WOOD.dark, seg: 3, par: 0.5 });
    });
  };
  // 街灯。style: wood|iron|arcane|harbor|moon。戻り値は灯りの高さ
  P.lampPost = (B, style = 'wood', o = {}) => {
    if (style === 'wood') {
      B.mat('rubble', STONE.warm, { par: 0.7 });
      B.lathe([[0.2, -0.1], [0.19, 0.16], [0.13, 0.24], [0, 0.25]], 8);
      B.mat('timber', WOOD.mid);
      B.box(0, 0.1, 0, 0.13, 2.5, 0.13, 0.025);
      B.beam([0, 2.42, -0.12], [0, 2.42, 0.56], 0.09, 0.09, 0.015);
      B.beam([0, 2.06, 0.04], [0, 2.4, 0.4], 0.07, 0.07);
      B.mat('shingle', '#6a5a48');
      B.box(0, 2.6, 0, 0.24, 0.05, 0.24, 0.02);
      P.lantern(B, 0, 2.4, 0.46, 1);
      return [0, 2.08, 0.46];
    }
    if (style === 'iron') {
      B.mat('ashlar', STONE.grey);
      B.box(0, -0.1, 0, 0.42, 0.34, 0.42, 0.04);
      B.mat('metal', IRON, { par: 0.6 });
      B.lathe([[0.11, 0.24], [0.08, 0.34], [0.05, 0.42], [0.042, 2.3], [0.07, 2.34], [0.05, 2.4]], 8);
      for (const s of [-1, 1]) {
        B.mat('metal', IRON, { par: 0.6 });
        const pts = [];
        for (let i = 0; i <= 8; i++) pts.push([s * 0.4 * Math.sin((i / 8) * PI * 0.5), 2.2 + 0.32 * Math.sin((i / 8) * PI * 0.8), 0]);
        B.tube(pts, 0.022, 5);
        P.lantern(B, s * 0.4, 2.4, 0, 1.1, o.hex || '#ffc878', 'brass');
      }
      return [0, 2.1, 0];
    }
    if (style === 'arcane') {
      B.mat('ashlar', STONE.blue);
      B.lathe([[0.3, -0.1], [0.3, 0.12], [0.22, 0.2], [0.17, 0.3], [0.13, 1.5], [0.2, 1.62], [0.22, 1.74], [0, 1.76]], 6, { flat: true });
      B.mat('metal', BRASS);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        B.tube([[c * 0.14, 1.74, s * 0.14], [c * 0.26, 1.98, s * 0.26], [c * 0.22, 2.3, s * 0.22], [c * 0.08, 2.52, s * 0.08]], 0.022, 5);
      }
      B.lathe([[0.0, 2.5], [0.1, 2.52], [0.03, 2.62], [0, 2.8]], 6);
      B.glow('gem', o.hex || '#6fb4ff', 1);
      B.lathe([[0, 1.84], [0.12, 2.06], [0.1, 2.22], [0, 2.46]], 6, { flat: true });
      return [0, 2.12, 0];
    }
    if (style === 'harbor') {
      B.mat('plaster', '#e9e6dc');
      B.lathe([[0.24, -0.1], [0.24, 0.2], [0.17, 0.28], [0.14, 0.5]], 8);
      B.mat('timber', '#2f5f86');
      B.cyl(0, 0.45, 0, 0.075, 0.06, 2.0, 8);
      B.mat('metal', BRASS);
      B.lathe([[0.03, 2.42], [0.15, 2.46], [0.15, 2.49], [0.04, 2.5]], 8);
      B.lathe([[0.16, 2.78], [0.1, 2.88], [0.03, 2.94], [0, 3.02]], 8);
      B.glow('lamp', '#ffe0a0', 1);
      B.lathe([[0.11, 2.5], [0.13, 2.64], [0.11, 2.79]], 8);
      return [0, 2.65, 0];
    }
    // 月兎の郷: 白木の柱に提灯
    B.mat('ashlar', '#b9b6c4');
    B.box(0, -0.1, 0, 0.34, 0.24, 0.34, 0.03);
    B.mat('timber', '#e6dfd4');
    B.box(0, 0.12, 0, 0.12, 2.3, 0.12, 0.02);
    B.mat('timber', '#4a3b58');
    B.beam([0, 2.3, -0.2], [0, 2.38, 0.56], 0.08, 0.08, 0.015);
    B.mat('shingle', '#5b5878');
    B.at(0, 2.42, 0.16, 0, () => {
      B.quad([-0.22, 0, -0.46], [0.22, 0, -0.46], [0, 0.16, -0.46], [0, 0.16, -0.46]);
      for (const s of [-1, 1]) B.quad([s * 0.24, -0.02, -0.5], [s * 0.24, 0.0, 0.52], [0, 0.17, 0.52], [0, 0.15, -0.5]);
    });
    P.paperLamp(B, 0, 2.32, 0.4, 0.17);
    return [0, 2.0, 0.4];
  };

  // ======== 布もの ========
  // 日よけ。壁の y から手前へ d 下がる。cols: 縞の色
  P.awning = (B, x, y, z, w, d, drop, cols, o = {}) => {
    B.at(x, y, z, 0, () => {
      const n = o.stripes || Math.max(4, Math.round(w / 0.36));
      for (let i = 0; i < n; i++) {
        const a = lerp(-w / 2, w / 2, i / n);
        const b = lerp(-w / 2, w / 2, (i + 1) / n);
        B.mat('cloth', cols[i % cols.length]);
        const f = t => [0.0 + d * t, -drop * t - 0.12 * Math.sin(t * PI) * (o.sag === undefined ? 1 : o.sag)];
        for (let k = 0; k < 4; k++) {
          const p = f(k / 4);
          const q = f((k + 1) / 4);
          B.quad([a, p[1], p[0]], [b, p[1], p[0]], [b, q[1], q[0]], [a, q[1], q[0]]);
        }
        // 前垂れ(先が丸い)
        const e = f(1);
        const m = (a + b) / 2;
        const h = o.skirt === undefined ? 0.24 : o.skirt;
        B.flex = 0.10;
        B.kind = K.cloth;
        const i0 = B.v(a, e[1], e[0], 0, 0.1, 1, 0, 0);
        B.v(b, e[1], e[0], 0, 0.1, 1, b - a, 0);
        B.v(b, e[1] - h * 0.72, e[0] + 0.02, 0, 0.1, 1, b - a, h);
        B.v(m, e[1] - h, e[0] + 0.03, 0, 0.1, 1, (b - a) / 2, h);
        B.v(a, e[1] - h * 0.72, e[0] + 0.02, 0, 0.1, 1, 0, h);
        B.tri(i0, i0 + 1, i0 + 2);
        B.tri(i0, i0 + 2, i0 + 3);
        B.tri(i0, i0 + 3, i0 + 4);
      }
      B.mat('timber', WOOD.dark);
      B.beam([-w / 2 - 0.04, -drop - 0.02, d - 0.02], [w / 2 + 0.04, -drop - 0.02, d - 0.02], 0.05, 0.05);
      for (const s of [-1, 1]) {
        if (o.posts) B.box(s * (w / 2 - 0.04), -y + (o.ground || 0), d - 0.03, 0.09, y - drop, 0.09, 0.012);
        else B.beam([s * (w / 2 - 0.02), -drop - 0.55, 0.02], [s * (w / 2 - 0.02), -drop - 0.03, d - 0.04], 0.045, 0.045);
      }
    });
  };
  // 縦の旗。上端 y
  P.banner = (B, x, y, z, w, h, hex, mark, o = {}) => {
    B.at(x, y, z, o.yaw || 0, () => {
      B.mat('timber', o.pole || WOOD.dark);
      B.beam([-w / 2 - 0.08, 0, 0.02], [w / 2 + 0.08, 0, 0.02], 0.05, 0.05);
      const seg = 6;
      B.mat('cloth', hex, { flex: 0.01 });
      let prev = null;
      for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        B.flex = 0.02 + 0.32 * t * t;
        const e = i === seg ? 1 : 0;
        const r = [-1, 0, 1].map(s => B.v((s * w) / 2, -t * h - (s === 0 && e ? 0 : e * -0.0) + (e && s ? w * 0.28 : 0), 0.05, 0, 0, 1, s * 0.5 * w, t * h));
        if (prev) {
          B.tri(prev[0], prev[1], r[1]);
          B.tri(prev[0], r[1], r[0]);
          B.tri(prev[1], prev[2], r[2]);
          B.tri(prev[1], r[2], r[1]);
        }
        prev = r;
      }
      if (mark) {
        const [u0, v0, u1, v1] = X.props.decalUV(mark);
        const s = w * 0.42;
        const cy = -h * 0.42;
        B.layer = X.props.MAT.cloth;
        B.kind = K.decal;
        B.par = 1;
        B.ms = 1;
        const q = (px, py, u, v) => {
          B.flex = 0;
          return B.v(px, py, 0.07, 0, 0, 1, u, v);
        };
        const a = q(-s, cy - s, u0, v1);
        q(s, cy - s, u1, v1);
        q(s, cy + s, u1, v0);
        q(-s, cy + s, u0, v0);
        B.tri(a, a + 1, a + 2);
        B.tri(a, a + 2, a + 3);
      }
    });
  };
  // 三角旗を連ねた綱。頭上を渡す
  P.bunting = (B, a, b, sag, cols) => {
    const L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.round(L / 0.42);
    const pt = t => [lerp(a[0], b[0], t), lerp(a[1], b[1], t) - sag * 4 * t * (1 - t), lerp(a[2], b[2], t)];
    B.mat('cloth', '#7a6a52');
    const pts = [];
    for (let i = 0; i <= 12; i++) pts.push(pt(i / 12));
    B.tube(pts, 0.014, 4);
    for (let i = 0; i < n; i++) {
      const p = pt((i + 0.12) / n);
      const q = pt((i + 0.88) / n);
      const m = pt((i + 0.5) / n);
      B.mat('cloth', cols[i % cols.length], { flex: 0.01 });
      const nx = (b[2] - a[2]) / L;
      const nz = -(b[0] - a[0]) / L;
      const o = B.v(p[0], p[1], p[2], nx, 0, nz, 0, 0);
      B.v(q[0], q[1], q[2], nx, 0, nz, 0.3, 0);
      B.flex = 0.35;
      B.v(m[0], m[1] - 0.36, m[2], nx, 0, nz, 0.15, 0.3);
      B.tri(o, o + 1, o + 2);
    }
  };
  // 物干し
  P.laundry = (B, L, cols) => {
    B.mat('timber', WOOD.light);
    for (const s of [-1, 1]) {
      B.cyl((s * L) / 2, 0, 0, 0.045, 0.035, 2.0, 6);
      B.beam([(s * L) / 2, 1.94, -0.2], [(s * L) / 2, 1.94, 0.2], 0.05, 0.05);
    }
    const y = t => 1.92 - 0.14 * 4 * t * (1 - t);
    B.mat('cloth', '#c9bfa6');
    const pts = [];
    for (let i = 0; i <= 8; i++) pts.push([lerp(-L / 2, L / 2, i / 8), y(i / 8), 0]);
    B.tube(pts, 0.012, 4);
    let x = -L / 2 + 0.2;
    let k = 0;
    while (x < L / 2 - 0.4) {
      const w = 0.38 + 0.3 * B.rnd();
      const h = 0.55 + 0.5 * B.rnd();
      B.mat('cloth', cols[k % cols.length], { flex: 0.01 });
      let prev = null;
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        B.flex = 0.02 + 0.4 * t * t;
        const r = [0, 0.5, 1].map(s => B.v(x + w * s, y((x + w * s + L / 2) / L) - t * h, 0.03 * Math.sin(s * 9 + t * 3), 0, 0, 1, s * w, t * h));
        if (prev) {
          for (let j = 0; j < 2; j++) {
            B.tri(prev[j], prev[j + 1], r[j + 1]);
            B.tri(prev[j], r[j + 1], r[j]);
          }
        }
        prev = r;
      }
      x += w + 0.12;
      k++;
    }
  };

  // ======== 家財道具 ========
  P.barrel = (B, x, z, h = 0.86, r = 0.31, o = {}) => {
    B.at(x, o.y || 0, z, B.rnd() * 6, () => {
      if (o.tilt) B.rotX(o.tilt);
      B.mat('plank', o.hex || WOOD.mid);
      const v = B.v;
      B.v = function (px, py, pz, a, b, c, u, t) {
        return v.call(this, px, py, pz, a, b, c, t, u);
      };
      B.lathe([[r * 0.8, 0], [r * 0.95, h * 0.25], [r, h * 0.5], [r * 0.95, h * 0.75], [r * 0.8, h]], 12);
      delete B.v;
      B.tone(0.8, () => B.lathe([[r * 0.74, h - 0.04], [0, h - 0.035]], 12));
      B.mat('metal', IRON, { par: 0.6 });
      for (const t of [0.1, 0.3, 0.7, 0.9]) {
        const q = r * (0.8 + 0.2 * Math.sin(t * PI)) + 0.012;
        B.only(t === 0.1 || t === 0.9 ? 0 : 1, () => B.lathe([[q, h * t - 0.025], [q, h * t + 0.025]], 12));
      }
      if (o.water) {
        B.mat('metal', '#33505c', { gloss: 0.9 });
        B.lathe([[r * 0.78, h - 0.09], [0, h - 0.09]], 10);
      }
    });
  };
  P.crate = (B, x, z, s = 0.62, o = {}) => {
    B.at(x, o.y || 0, z, o.yaw || 0, () => {
      const h = o.h || s;
      const d = o.d || s;
      B.mat('plank', o.hex || WOOD.light);
      B.box(0, 0.02, 0, s - 0.05, h - 0.04, d - 0.05, 0, 'x');
      B.tone(0.8, () => {
        for (const a of [-1, 1]) {
          for (const b of [-1, 1]) {
            B.box((a * (s - 0.06)) / 2, 0, (b * (d - 0.06)) / 2, 0.075, h, 0.075, 0.01);
            B.mid(() => {
              B.box(0, b > 0 ? h - 0.075 : 0, (a * (d - 0.02)) / 2, s - 0.1, 0.075, 0.03);
              B.box((a * (s - 0.02)) / 2, b > 0 ? h - 0.075 : 0, 0, 0.03, 0.075, d - 0.1);
            });
          }
        }
        B.near(() => {
          for (const a of [-1, 1]) B.beam([-s * 0.36, 0.08, (a * (d - 0.01)) / 2], [s * 0.36, h - 0.08, (a * (d - 0.01)) / 2], 0.02, 0.07);
        });
      });
      if (o.goods) B.at(0, h - 0.02, 0, 0, () => P.goods(B, o.goods, s * 0.4, d * 0.4));
    });
  };
  // かごや台に山と積んだ品
  P.goods = (B, kind, rx, rz) => {
    const put = (n, r, cols, mat, jy = 1, seg = 6) => {
      for (let i = 0; i < n; i++) {
        const a = i * 2.4;
        const q = Math.sqrt((i + 0.4) / n);
        const x = Math.cos(a) * q * rx;
        const z = Math.sin(a) * q * rz;
        B.mat(mat || 'plaster', cols[i % cols.length], { gloss: 0.35 });
        B.ball(x, r * 0.6 + (1 - q) * r * 1.8, z, r, r * jy, r, seg, 0.12);
      }
    };
    if (kind === 'apple') put(12, 0.075, ['#c2392b', '#d8622e', '#b5302a', '#d9a23c']);
    else if (kind === 'orange') put(11, 0.08, ['#ee8f2a', '#f2a63c', '#e07c1f']);
    else if (kind === 'cabbage') put(6, 0.13, ['#8fb557', '#a6c66c', '#76a048'], 'leaf', 0.85);
    else if (kind === 'bread') {
      for (let i = 0; i < 7; i++) {
        B.mat('plaster', ['#c98d4a', '#b8773a', '#dba662'][i % 3], { gloss: 0.15 });
        B.at((B.rnd() - 0.5) * rx * 1.4, 0.05 + 0.05 * (i % 3), (B.rnd() - 0.5) * rz * 1.4, B.rnd() * 3, () => B.ball(0, 0, 0, 0.17, 0.065, 0.075, 7, 0.1));
      }
    } else if (kind === 'fish') {
      for (let i = 0; i < 7; i++) {
        B.mat('metal', ['#9fb4c4', '#c4d0d8', '#7f9cb4'][i % 3], { gloss: 0.7 });
        B.at(lerp(-rx, rx, (i + 0.5) / 7), 0.04 + 0.03 * (i % 2), (B.rnd() - 0.5) * 0.06, PI / 2 + (B.rnd() - 0.5) * 0.4, () => {
          B.ball(0, 0, 0, 0.17, 0.04, 0.06, 7);
          B.quad([0.15, 0, 0], [0.25, 0.02, 0.07], [0.22, 0.02, 0], [0.25, 0.02, -0.07]);
        });
      }
    } else if (kind === 'potion') {
      for (let i = 0; i < 6; i++) {
        const x = lerp(-rx, rx, (i + 0.5) / 6);
        const z = (i % 2 ? 0.4 : -0.35) * rz;
        P.bottle(B, x, 0, z, ['#e0523c', '#3c8ce0', '#57b84a', '#b566e0'][i % 4], 0.8 + 0.3 * B.rnd());
      }
    } else if (kind === 'cloth') {
      for (let i = 0; i < 5; i++) {
        B.mat('cloth', ['#a83c4a', '#3c6fa8', '#d8a83c', '#4a8a6a', '#7a4a9a'][i]);
        B.at(lerp(-rx, rx, (i + 0.5) / 5), 0.075, 0, 0, () => {
          B.rotX(PI / 2);
          B.cyl(0, -rz * 0.9, 0, 0.075, 0.075, rz * 1.8, 8);
        });
      }
    } else if (kind === 'ore') put(9, 0.09, ['#6a6f78', '#8c6a4a', '#5a6470'], 'rubble', 0.8, 5);
    else if (kind === 'coal') put(12, 0.08, ['#1d1c1f', '#2a282c'], 'rubble', 0.8, 5);
    else if (kind === 'mochi') put(9, 0.075, ['#fbf6ee', '#f3e2e8', '#e8f0dc'], 'plaster', 0.75, 7);
    else if (kind === 'book') {
      let x = -rx;
      let i = 0;
      while (x < rx) {
        const w = 0.04 + 0.035 * B.rnd();
        const h = 0.2 + 0.1 * B.rnd();
        B.mat('cloth', ['#7a2f2a', '#2f4f7a', '#4a6a3a', '#8a6a2a', '#5a3a6a'][i++ % 5]);
        B.box(x + w / 2, 0, 0, w * 0.92, h, 0.16);
        x += w;
      }
    }
  };
  P.bottle = (B, x, y, z, hex, s = 1) => {
    B.at(x, y, z, 0, () => {
      B.scale(s);
      B.glow('gem', hex, 0.35);
      B.lathe([[0.05, 0], [0.065, 0.02], [0.065, 0.1], [0.028, 0.15], [0.026, 0.2]], 7);
      B.mat('timber', '#a98456');
      B.cyl(0, 0.195, 0, 0.024, 0.02, 0.035, 6);
    });
  };
  P.basket = (B, x, z, r = 0.28, goods = 'apple', y = 0) => {
    B.at(x, y, z, 0, () => {
      B.mat('thatch', '#b98f55');
      B.lathe([[r * 0.72, 0], [r * 0.95, 0.12], [r, 0.24], [r * 1.05, 0.25], [r * 1.02, 0.28], [r * 0.9, 0.26], [r * 0.6, 0.14], [0, 0.13]], 10);
      B.at(0, 0.16, 0, 0, () => P.goods(B, goods, r * 0.66, r * 0.66));
    });
  };
  P.sack = (B, x, z, s = 0.36, hex = '#b7a27c', o = {}) => {
    B.at(x, o.y || 0, z, B.rnd() * 6, () => {
      B.mat('cloth', hex, { gloss: 0.02 });
      B.ball(0, s * 0.74, 0, s * 0.82, s * 0.86, s * 0.7, 9, 0.18);
      B.lathe([[s * 0.34, s * 1.42], [s * 0.16, s * 1.56], [s * 0.3, s * 1.78], [0, s * 1.7]], 7);
      B.mat('timber', '#6a4a2a');
      B.mid(() => B.lathe([[s * 0.2, s * 1.52], [s * 0.2, s * 1.6]], 7));
    });
  };
  P.pot = (B, x, z, r = 0.2, hex = '#b5653f', plant = 'warm', o = {}) => {
    B.at(x, o.y || 0, z, 0, () => {
      B.mat('plaster', hex, { gloss: 0.18 });
      B.lathe([[r * 0.62, 0], [r * 0.95, r * 0.9], [r * 0.9, r * 1.45], [r * 1.08, r * 1.55], [r * 1.04, r * 1.72], [r * 0.86, r * 1.66], [r * 0.8, r * 1.5], [0, r * 1.5]], 10);
      if (plant) P.flowers(B, 0, r * 2.15, 0, r * 1.25, r * 1.1, r * 1.25, plant, o.nl || 30, o.nf || 11, 0.05);
    });
  };
  P.jar = (B, x, z, h = 0.6, hex = '#a96b45') => {
    B.at(x, 0, z, 0, () => {
      const r = h * 0.36;
      B.mat('plaster', hex, { gloss: 0.3 });
      B.lathe([[r * 0.55, 0], [r * 0.95, h * 0.25], [r, h * 0.5], [r * 0.7, h * 0.78], [r * 0.45, h * 0.86], [r * 0.6, h * 0.98], [r * 0.5, h], [r * 0.3, h * 0.9]], 11);
    });
  };
  P.bench = (B, x, z, w = 1.4, yaw = 0, hex = WOOD.mid) => {
    B.at(x, 0, z, yaw, () => {
      B.mat('timber', hex);
      for (const s of [-1, 1]) B.box((s * (w - 0.3)) / 2, 0, 0, 0.09, 0.4, 0.34, 0.012);
      B.mat('plank', hex);
      for (const s of [-1, 1]) B.box(0, 0.4, s * 0.1, w, 0.055, 0.18, 0.012);
    });
  };
  P.table = (B, x, z, w, d, h, hex = WOOD.mid) => {
    B.at(x, 0, z, 0, () => {
      B.mat('timber', hex);
      for (const a of [-1, 1]) for (const b of [-1, 1]) B.box(a * (w / 2 - 0.07), 0, b * (d / 2 - 0.07), 0.08, h - 0.05, 0.08, 0.01);
      B.mat('plank', hex);
      B.box(0, h - 0.06, 0, w, 0.06, d, 0.014, 'x');
    });
  };
  P.wheel = (B, x, y, z, r, yaw = 0, roll = 0, hex = WOOD.mid) => {
    B.at(x, y, z, yaw, () => {
      B.rotX(roll);
      B.mat('timber', hex);
      const n = 14;
      const pts = [];
      for (let i = 0; i <= n; i++) pts.push([Math.cos((i / n) * PI * 2) * r, Math.sin((i / n) * PI * 2) * r, 0]);
      for (let i = 0; i < n; i++) B.beam(pts[i], pts[i + 1], 0.09, 0.085);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * PI * 2 + 0.2;
        B.beam([0, 0, 0], [Math.cos(a) * r, Math.sin(a) * r, 0], 0.045, 0.05);
      }
      B.mat('metal', IRON, { par: 0.6 });
      B.save(() => {
        B.rotX(PI / 2);
        B.cyl(0, -0.1, 0, 0.075, 0.075, 0.2, 8);
        B.lathe([[r + 0.048, -0.045], [r + 0.048, 0.045]], n);
      });
    });
  };
  P.cart = (B, x, z, yaw, goods = 'apple', cols) => {
    B.at(x, 0, z, yaw, () => {
      B.mat('plank', WOOD.light);
      B.box(0, 0.62, 0, 1.0, 0.07, 1.7, 0.01, 'z');
      for (const s of [-1, 1]) B.box(s * 0.5, 0.66, 0, 0.05, 0.3, 1.7, 0.01, 'z');
      B.box(0, 0.66, -0.84, 1.0, 0.34, 0.05, 0.01, 'x');
      B.mat('timber', WOOD.dark);
      for (const s of [-1, 1]) B.beam([s * 0.42, 0.58, -0.8], [s * 0.36, 0.36, 1.9], 0.08, 0.08, 0.012);
      B.beam([-0.4, 0.38, 1.82], [0.4, 0.38, 1.82], 0.06, 0.06);
      B.beam([-0.6, 0.48, -0.2], [0.6, 0.48, -0.2], 0.07, 0.07);
      for (const s of [-1, 1]) P.wheel(B, s * 0.64, 0.48, -0.2, 0.46, PI / 2);
      if (goods) {
        P.sack(B, -0.2, -0.45, 0.3, '#b7a27c', { y: 0.69 });
        B.at(0.2, 0.69, -0.42, 0, () => P.crate(B, 0, 0, 0.42, { goods }));
        P.basket(B, -0.16, 0.3, 0.26, goods, 0.69);
        P.basket(B, 0.24, 0.24, 0.2, 'bread', 0.69);
      }
      if (cols) P.awning(B, 0, 2.1, -0.75, 1.3, 1.5, 0.12, cols, { posts: true });
    });
  };
  P.woodpile = (B, x, z, w = 1.4, h = 0.8, yaw = 0) => {
    B.at(x, 0, z, yaw, () => {
      const r = 0.085;
      const rows = Math.round(h / (r * 1.75));
      for (let j = 0; j < rows; j++) {
        const n = Math.floor(w / (r * 2.05)) - (j % 2);
        for (let i = 0; i < n; i++) {
          const px = -w / 2 + r + i * r * 2.05 + (j % 2) * r;
          const q = r * (0.82 + 0.24 * B.rnd());
          B.at(px, r + j * r * 1.75, 0, 0, () => {
            B.rotX(PI / 2);
            B.mat('timber', '#5a4632');
            B.lathe([[q, -0.24], [q, 0.24 + 0.03 * B.rnd()]], 7);
            B.mat('plaster', ['#c9a272', '#b98f5e', '#d6b485'][i % 3]);
            B.lathe([[q, 0.25], [0, 0.255]], 7);
          });
        }
      }
      B.mat('timber', WOOD.dark);
      for (const s of [-1, 1]) B.box(s * (w / 2 + 0.05), 0, 0, 0.09, h + 0.18, 0.09, 0.01);
    });
  };
  P.ladder = (B, x, y, z, L, lean = 0.22, yaw = 0) => {
    B.at(x, y, z, yaw, () => {
      B.rotX(-lean);
      B.mat('timber', WOOD.light);
      for (const s of [-1, 1]) B.box(s * 0.2, 0, 0, 0.055, L, 0.05);
      B.mid(() => {
        for (let i = 1; i < L / 0.3; i++) B.box(0, i * 0.3, 0, 0.4, 0.04, 0.035);
      });
    });
  };
  P.trough = (B, x, z, w = 1.2, yaw = 0, stone = false) => {
    B.at(x, 0, z, yaw, () => {
      B.mat(stone ? 'ashlar' : 'plank', stone ? STONE.grey : WOOD.mid, { par: stone ? 0.6 : 0 });
      B.box(0, 0.08, 0.2, w, 0.4, 0.07, 0.012, 'x');
      B.box(0, 0.08, -0.2, w, 0.4, 0.07, 0.012, 'x');
      for (const s of [-1, 1]) B.box((s * w) / 2, 0.08, 0, 0.07, 0.4, 0.46, 0.012);
      B.box(0, 0, 0, w, 0.12, 0.36);
      B.mat('metal', '#2d4a55', { gloss: 0.95 });
      B.quad([-w / 2, 0.4, 0.2], [w / 2, 0.4, 0.2], [w / 2, 0.4, -0.2], [-w / 2, 0.4, -0.2]);
    });
  };
  P.ropeCoil = (B, x, y, z, r = 0.2) => {
    B.mat('cloth', '#c2a878');
    B.at(x, y, z, 0, () => {
      const pts = [];
      for (let i = 0; i <= 34; i++) pts.push([Math.cos(i * 0.55) * r * (1 - 0.004 * i), 0.03 + i * 0.0045, Math.sin(i * 0.55) * r * (1 - 0.004 * i)]);
      B.tube(pts, 0.026, 5);
    });
  };
  // 井戸。屋根つき
  P.well = (B, hex = STONE.warm, roof = '#7b4a34') => {
    B.mat('rubble', hex, { par: 0.8 });
    B.lathe([[0.86, -0.3], [0.84, 0.62], [0.9, 0.64], [0.9, 0.78], [0.62, 0.78], [0.6, 0.2], [0, 0.2]], 14);
    B.mat('metal', '#22414f', { gloss: 0.95 });
    B.lathe([[0.6, 0.34], [0, 0.34]], 12);
    B.mat('timber', WOOD.dark);
    for (const s of [-1, 1]) {
      B.box(s * 0.74, 0.7, 0, 0.13, 1.6, 0.13, 0.02);
      B.beam([s * 0.74, 1.7, 0], [s * 0.74, 2.22, 0.5], 0.08, 0.08);
      B.beam([s * 0.74, 1.7, 0], [s * 0.74, 2.22, -0.5], 0.08, 0.08);
    }
    B.at(0, 1.72, 0, 0, () => {
      B.rotZ(PI / 2);
      B.mat('timber', WOOD.mid);
      B.cyl(0, -0.72, 0, 0.08, 0.08, 1.44, 8);
      B.mat('cloth', '#c2a878');
      B.cyl(0, -0.22, 0, 0.115, 0.115, 0.44, 9);
    });
    B.mat('cloth', '#c2a878');
    B.cyl(0.1, 1.12, 0.1, 0.014, 0.014, 0.6, 4, false);
    B.mat('metal', IRON, { par: 0.6 });
    B.tube([[0.74, 1.72, 0], [0.98, 1.72, 0], [0.98, 1.44, 0], [1.14, 1.44, 0]], 0.022, 5);
    P.barrel(B, 0.1, 0.1, 0.3, 0.15, { y: 0.82, water: true });
    P.gable(B, { w: 1.5, d: 1.1, y: 2.2, rise: 0.55, over: 0.24, verge: 0.18, mat: 'shingle', hex: roof, par: 0.7, seg: 5 });
  };
  // 露店。w 幅。goods: 左から並べる品
  P.stall = (B, w, cols, goods, o = {}) => {
    const h = 0.86;
    B.mat('plank', o.hex || WOOD.mid);
    B.box(0, h - 0.06, 0, w, 0.06, 0.82, 0.014, 'x');
    B.box(0, 0.06, 0.36, w - 0.1, h - 0.12, 0.05, 0, 'x');
    for (const s of [-1, 1]) B.box(s * (w / 2 - 0.06), 0.06, 0, 0.05, h - 0.12, 0.72, 0, 'z');
    B.mat('timber', WOOD.dark);
    for (const s of [-1, 1]) {
      B.box(s * (w / 2 - 0.02), 0, 0.4, 0.09, 2.05, 0.09, 0.014);
      B.box(s * (w / 2 - 0.02), 0, -0.4, 0.09, 2.45, 0.09, 0.014);
    }
    P.awning(B, 0, 2.45, -0.46, w + 0.34, 1.35, 0.5, cols, { sag: 0.7, brace: false });
    const n = goods.length;
    goods.forEach((g, i) => {
      const x = lerp(-w / 2, w / 2, (i + 0.5) / n);
      B.at(x, h, 0.05, 0, () => {
        B.rotX(0.22);
        B.mat('plank', WOOD.light);
        const q = w / n - 0.1;
        B.box(0, 0, 0, q, 0.05, 0.62, 0, 'x');
        for (const s of [-1, 1]) {
          B.box(0, 0.04, s * 0.3, q, 0.08, 0.025);
          B.box((s * q) / 2, 0.04, 0, 0.025, 0.08, 0.62);
        }
        B.at(0, 0.05, 0, 0, () => P.goods(B, g, q * 0.4, 0.24));
      });
    });
    P.lantern(B, w / 2 - 0.25, 2.0, 0.72, 0.8);
  };
  // 柵: 点列に沿って杭と横木。style: rail|picket|rope
  P.fence = (B, pts, gy, style = 'rail', hex = WOOD.grey) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(L / 1.75));
      for (let k = 0; k <= n; k++) {
        if (k === 0 && i > 0) continue;
        const x = lerp(a[0], b[0], k / n);
        const z = lerp(a[1], b[1], k / n);
        const y = gy(x, z);
        B.mat('timber', hex, { par: 0.5 });
        const h = 1.02 + 0.1 * (B.rnd() - 0.5);
        B.at(x, y, z, B.rnd() * 0.5, () => {
          B.rotX((B.rnd() - 0.5) * 0.09);
          B.box(0, -0.2, 0, 0.13, h + 0.2, 0.12, 0.025);
          if (style === 'white') B.at(0, h, 0, 0, () => B.lathe([[0.05, 0], [0.085, 0.05], [0, 0.17]], 6));
        });
        if (k === n) continue;
        const x1 = lerp(a[0], b[0], (k + 1) / n);
        const z1 = lerp(a[1], b[1], (k + 1) / n);
        const y1 = gy(x1, z1);
        for (const q of [0.42, 0.82]) {
          const j = () => (B.rnd() - 0.5) * 0.07;
          B.beam([x, y + q + j(), z], [x1, y1 + q + j(), z1], 0.055, 0.115, 0.018);
        }
      }
    }
  };
  // 生け垣(箱形に刈り込む)
  P.hedge = (B, x, z, w, h, d, yaw = 0, fl) => {
    B.at(x, 0, z, yaw, () => {
      B.mat('leaf', '#44692c', { kind: 0 });
      B.kind = 0;
      B.box(0, 0, 0, w * 0.9, h * 0.92, d * 0.82, 0.08);
      const n = Math.max(1, Math.round(w / 0.7));
      for (let i = 0; i < n; i++) {
        const px = lerp(-w / 2, w / 2, (i + 0.5) / n);
        B.leaves(px, h * 0.56, 0, (w / n) * 0.62, h * 0.52, d * 0.6, 34, 0.1, LEAF);
        if (fl) P.flowers(B, px, h * 0.66, 0, (w / n) * 0.62, h * 0.5, d * 0.62, fl, 4, 7, 0.055);
      }
    });
  };
  // 壁を這う蔦。x,y 平面に葉を散らす
  P.ivy = (B, x, y, w, h, z = 0.06, fl) => {
    B.mid(() => {
      const n = Math.round(w * h * 42);
      for (let i = 0; i < n / 14; i++) {
        const px = x + (B.rnd() - 0.5) * w;
        const t = B.rnd();
        const py = y + h * (1 - t * t);
        B.leaves(px, py, z, 0.24, 0.24, 0.07, 14, 0.085, LEAF, 0.1);
        if (fl && B.rnd() < 0.8) for (let k = 0; k < 3; k++) B.bloom(px + (B.rnd() - 0.5) * 0.4, py + (B.rnd() - 0.5) * 0.4, z + 0.08, 0.05, FLOWERS[fl][k % 3], 0, 0.4, 1);
      }
    });
  };
  P.rock = (B, x, y, z, r, hex = STONE.warm, sq = 0.7, par = 0.6) => {
    B.mat('rubble', hex, { par });
    B.ms = 0.45;
    B.ball(x, y, z, r, r * sq, r * 0.9, 9, 0.34);
  };
  P.anvil = (B, x, z, yaw) => {
    B.at(x, 0, z, yaw, () => {
      B.mat('timber', WOOD.dark);
      B.lathe([[0.27, 0], [0.24, 0.44], [0, 0.445]], 9);
      B.mat('metal', '#4a4e57', { gloss: 0.7 });
      B.at(0, 0.44, 0, 0, () => B.extrude(shapes.anvil(0.82), 0.19));
    });
  };
  // 小舟。長さ L。+Z が舳先
  P.boat = (B, L, hex, trim, o = {}) => {
    const n = 10;
    const m = 6;
    const hull = (t, s) => {
      const k = Math.sin(Math.pow(t, 0.72) * PI) * 0.94 + 0.06 * (1 - t);
      const w = L * 0.17 * Math.pow(Math.max(k, 0), 0.7);
      const a = s * PI;
      const y0 = 0.52 + 0.42 * Math.pow(Math.abs(t * 2 - 1), 2.4) * (t > 0.5 ? 1.15 : 0.7);
      const c = -Math.cos(a);
      const d = Math.pow(Math.sin(a), 0.62);
      return [c * w, y0 - d * (y0 - 0.02 + 0.0 * t), lerp(-L / 2, L / 2, t) + (t - 0.5) * 0.24 * (1 - d)];
    };
    for (const [k, inn] of [[1, 0], [0.94, 1]]) {
      B.mat('plank', inn ? WOOD.light : hex);
      const id = [];
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j <= m; j++) {
          const p = hull(i / n, j / m);
          const q = hull(Math.min(1, i / n + 0.02), j / m);
          const p0 = hull(Math.max(0, i / n - 0.02), j / m);
          const r = hull(i / n, Math.min(1, j / m + 0.02));
          const r0 = hull(i / n, Math.max(0, j / m - 0.02));
          const u = [q[0] - p0[0], q[1] - p0[1], q[2] - p0[2]];
          const v = [r[0] - r0[0], r[1] - r0[1], r[2] - r0[2]];
          const nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          id.push(B.v(p[0] * k, p[1] * (inn ? 0.9 : 1) + (inn ? 0.075 : 0), p[2] * k, ...(nn.some(e => Math.abs(e) > 1e-9) ? nn.map(e => (inn ? -e : e)) : [0, 1, 0]), (i / n) * L, (j / m) * 1.3));
        }
      }
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < m; j++) {
          const a = i * (m + 1) + j;
          B.tri(id[a], id[a + 1], id[a + m + 2]);
          B.tri(id[a], id[a + m + 2], id[a + m + 1]);
        }
      }
    }
    for (const s of [0, 1]) {
      B.mat('timber', trim);
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const p = hull(i / n, s);
        pts.push([p[0] * 0.98, p[1] + 0.015, p[2]]);
      }
      B.tube(pts, 0.045, 5);
    }
    B.mat('plank', WOOD.mid);
    for (const t of [0.3, 0.52, 0.72]) {
      const p = hull(t, 0.12);
      B.box(0, 0.4, lerp(-L / 2, L / 2, t), Math.abs(p[0]) * 2.0, 0.045, 0.24, 0.01, 'x');
    }
    if (o.oars) {
      B.mat('timber', WOOD.light);
      for (const s of [-1, 1]) {
        B.beam([s * 0.18, 0.47, -L * 0.34], [s * 0.26, 0.56, L * 0.26], 0.04, 0.04);
        B.box(s * 0.265, 0.5, L * 0.3, 0.03, 0.13, 0.42, 0.01);
      }
    }
    if (o.mast) {
      B.mat('timber', WOOD.mid);
      B.cyl(0, 0.1, L * 0.1, 0.07, 0.045, o.mast, 7);
      B.beam([-0.05, o.mast * 0.36, L * 0.1], [-0.05, o.mast * 0.42, -L * 0.42], 0.06, 0.06);
      // 巻いた帆
      B.mat('cloth', o.sail || '#efe6d0');
      const pts = [];
      for (let i = 0; i <= 8; i++) pts.push([-0.05, lerp(o.mast * 0.36, o.mast * 0.42, i / 8) + 0.13, lerp(L * 0.06, -L * 0.4, i / 8)]);
      B.tube(pts, t => 0.10 + 0.05 * Math.sin(t * PI) + 0.018 * Math.sin(t * 22), 7);
      B.mat('cloth', '#c2a878');
      for (const q of [L * 0.5, -L * 0.48]) B.beam([0, o.mast + 0.05, L * 0.1], [0, 0.85, q], 0.016, 0.016);
      B.mat('cloth', trim, { flex: 0.3 });
      const a = B.v(0, o.mast + 0.08, L * 0.1, 1, 0, 0, 0, 0);
      B.v(0, o.mast - 0.14, L * 0.1, 1, 0, 0, 0, 0.2);
      B.flex = 0.9;
      B.v(0, o.mast - 0.02, L * 0.1 - 0.5, 1, 0, 0, 0.5, 0.1);
      B.tri(a, a + 1, a + 2);
    }
  };
  // 網干し
  P.netRack = (B, w = 2.2) => {
    B.mat('timber', WOOD.grey);
    for (const s of [-1, 1]) {
      B.beam([(s * w) / 2, 0, 0.32], [(s * w) / 2, 1.75, 0], 0.07, 0.07);
      B.beam([(s * w) / 2, 0, -0.32], [(s * w) / 2, 1.75, 0], 0.07, 0.07);
    }
    B.beam([-w / 2 - 0.15, 1.72, 0], [w / 2 + 0.15, 1.72, 0], 0.07, 0.07);
    B.mat('cloth', '#8fa39a');
    const f = (s, t) => {
      const sag = 0.18 * Math.sin(s * PI * 3) * t;
      return [lerp(-w / 2 + 0.1, w / 2 - 0.1, s), 1.74 - t * (1.0 + sag), 0.05 + 0.34 * t * t + 0.06 * Math.sin(s * 11) * t];
    };
    const n = 13;
    for (let i = 0; i <= n; i++) {
      B.only(i % 2 ? 1 : 0, () => {
        for (let j = 0; j < 4; j++) B.beam(f(i / n, j / 4), f(i / n, (j + 1) / 4), 0.013, 0.013);
      });
    }
    B.mid(() => {
      for (let j = 1; j <= 7; j++) for (let i = 0; i < n; i++) B.beam(f(i / n, j / 7), f((i + 1) / n, j / 7), 0.013, 0.013);
    });
    for (let i = 0; i <= 6; i++) {
      const p = f(i / 6, 1);
      B.mat('plaster', i % 2 ? '#e8a03c' : '#d9d4c4');
      B.ball(p[0], p[1] - 0.03, p[2], 0.06, 0.06, 0.06, 6);
    }
  };
  // 石の門柱(街の出入り口)
  P.gatePillar = (B, h, s, mat, hex, cap) => {
    B.mat(mat, hex, { par: 0.45 });
    B.box(0, -0.4, 0, s + 0.18, 0.75, s + 0.18, 0.05);
    B.box(0, 0.35, 0, s, h - 0.35, s, 0.035);
    B.mat('ashlar', cap || hex, { par: 0.3 });
    B.box(0, h, 0, s + 0.2, 0.14, s + 0.2, 0.04);
    B.box(0, h + 0.14, 0, s + 0.04, 0.12, s + 0.04, 0.04);
  };
})();
