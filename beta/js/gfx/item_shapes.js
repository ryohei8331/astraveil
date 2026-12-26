'use strict';
// 持ち物の形。メニューの絵(js/gfx/stage.js)が、使う時に一度だけ組み立てて小さな絵に写す。
//   X.itemShapes[品物の id] = { build(B), turn, tilt }   B は props.js の Builder
// どれも原点を中心に差し渡しおよそ2m、正面は +Z。大きく作るのは、素材の木目や織り目がちょうどよく見えるから。
// 武器は手に持つモデルをそのまま写すので、ここには無い。
(() => {
  const X = G.gfx;
  const PI = Math.PI;
  const S = (X.itemShapes = {});
  const P = X.props.parts;
  const { shapes, WOOD } = P;

  // ======== よく使う部品 ========
  const gold = (B, hex = '#e8bc4e') => B.mat('metal', hex, { gloss: 0.75 });
  const steel = (B, hex = '#aeb8c4') => B.mat('metal', hex, { gloss: 0.7 });
  const loop = (r, n = 28, a0 = 0, a1 = PI * 2, k = 1) => {
    const o = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      o.push([Math.cos(a) * r, Math.sin(a) * r * k, 0]);
    }
    return o;
  };
  // なめらかな曲線(制御点の間を補う)
  const curve = (pts, n = 24) => {
    const o = [];
    const m = pts.length - 1;
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * m;
      const j = Math.min(m - 1, Math.floor(u));
      const t = u - j;
      const a = pts[Math.max(0, j - 1)];
      const b = pts[j];
      const c = pts[j + 1];
      const d = pts[Math.min(m, j + 2)];
      o.push(b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)));
    }
    return o;
  };
  const closed = (pts, n = 40) => {
    // 閉じた輪郭をなめらかにする(押し出しの形に使う)
    const m = pts.length;
    const o = [];
    for (let i = 0; i < n; i++) {
      const u = (i / n) * m;
      const j = Math.floor(u);
      const t = u - j;
      const q = k => pts[(j + k + m) % m];
      const [a, b, c, d] = [q(-1), q(0), q(1), q(2)];
      o.push(b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)));
    }
    return o;
  };
  const mirror = pts => pts.concat(pts.slice().reverse().map(p => [-p[0], p[1]]));
  const add = (id, build, o) => {
    S[id] = { build, turn: 0.45, tilt: 0.3, ...o };
  };

  // ======== 食べ物 ========
  add('bread', B => {
    B.mat('plaster', '#7a4a26', { gloss: 0.22 });
    B.ball(0, 0, 0, 1.02, 0.56, 0.66, 26, 0.05);
    B.mat('plaster', '#d9a766', { gloss: 0.08 });
    for (const x of [-0.52, -0.05, 0.42]) {
      const w = Math.sqrt(1 - (x / 1.02) ** 2);
      B.tube(curve([[x - 0.12, 0.2 * w, 0.62 * w], [x + 0.02, 0.5 * w, 0.32 * w], [x + 0.16, 0.555 * w, -0.1 * w], [x + 0.24, 0.42 * w, -0.44 * w]], 14), t => 0.075 * Math.sin(PI * Math.min(1, Math.max(0.05, t))), 8);
    }
  }, { turn: 0.5, tilt: 0.55 });
  add('meat_skewer', B => {
    B.save(() => {
      B.rotZ(-0.72);
      B.mat('timber', '#c89a5e');
      B.cyl(0, -1.35, 0, 0.045, 0.03, 2.7, 8);
      const meat = ['#8c3f1e', '#a5521f', '#7b3418', '#9a4a22'];
      for (let i = 0; i < 4; i++) {
        B.mat('plaster', meat[i], { gloss: 0.62 });
        B.ball(0.02 * (i % 2 ? 1 : -1), -0.42 + i * 0.4, 0, 0.36, 0.24, 0.3, 14, 0.22);
        B.mat('plaster', '#e0a25a', { gloss: 0.7 });
        B.ball(0.1, -0.33 + i * 0.4, 0.17, 0.12, 0.05, 0.1, 8, 0.3);
      }
    });
  }, { turn: 0.25, tilt: 0.12 });
  add('ration', B => {
    steel(B, '#b9bfc4');
    B.lathe([[0, -0.8], [0.74, -0.8], [0.8, -0.74], [0.76, -0.68], [0.76, 0.66], [0.8, 0.72], [0.74, 0.78], [0.68, 0.72], [0, 0.72]], 32);
    B.mat('cloth', '#b0632d');
    B.lathe([[0.775, -0.5], [0.775, 0.48]], 32);
    B.mat('plaster', '#f0dfb4');
    B.lathe([[0.785, -0.2], [0.785, 0.2]], 32);
    gold(B);
    B.at(0, 0, 0.79, 0, () => B.extrude(shapes.star(0.26, 4, 0.42), 0.05));
    steel(B, '#dfe5ea');
    B.at(0, 0.76, 0, 0, () => {
      B.rotX(-PI / 2);
      B.tube(loop(0.2, 18), 0.035, 6);
    });
  }, { turn: 0.0, tilt: 0.42 });
  add('moon_dango', B => {
    B.mat('plank', '#e6d3ae');
    B.box(0, -0.98, 0, 0.92, 0.4, 0.92, 0.03);
    B.box(0, -0.6, 0, 1.6, 0.1, 1.6, 0.03);
    for (const [w, x, z] of [[1.6, 0, 0.77], [1.6, 0, -0.77]]) B.box(x, -0.52, z, w, 0.14, 0.06, 0.015);
    for (const x of [0.77, -0.77]) B.box(x, -0.52, 0, 0.06, 0.14, 1.6, 0.015);
    B.mat('plaster', '#fbf6ea', { gloss: 0.42 });
    const r = 0.29;
    for (const x of [-0.5, 0, 0.5]) for (const z of [-0.5, 0, 0.5]) B.ball(x, -0.24, z, r, r * 0.92, r, 16);
    for (const x of [-0.26, 0.26]) for (const z of [-0.26, 0.26]) B.ball(x, 0.16, z, r, r * 0.92, r, 16);
    B.mat('plaster', '#f4cf6a', { gloss: 0.5 });
    B.ball(0, 0.55, 0, r, r * 0.94, r, 18);
  }, { turn: 0.55, tilt: 0.42 });

  // ======== 薬 ========
  const bottle = (B, prof, liquid, level, o = {}) => {
    // 中身(光る液)と、口・栓・首輪
    B.glow('gem', liquid, o.par || 0.9);
    const body = prof.filter(p => p[1] <= level);
    B.lathe([...body, [0, level + 0.02]], 26);
    B.mat('metal', '#d6ecf4', { gloss: 0.95 });
    B.lathe(prof.filter(p => p[1] >= level - 0.001), 26);
    const [r, y] = prof[prof.length - 1];
    B.lathe([[r, y], [r + 0.07, y + 0.03], [r + 0.07, y + 0.1], [r, y + 0.13]], 22);
    B.mat('timber', '#b98a58');
    B.lathe([[r * 0.9, y + 0.05], [r * 1.02, y + 0.36], [r * 0.86, y + 0.42], [0, y + 0.42]], 14);
  };
  add('potion_s', B => {
    bottle(B, [[0, -0.86], [0.4, -0.86], [0.64, -0.7], [0.74, -0.42], [0.68, -0.1], [0.46, 0.14], [0.24, 0.27], [0.2, 0.36], [0.2, 0.56]], '#ff4a5e', 0.14);
    B.mat('cloth', '#e9dcc0');
    B.tube(loop(0.235, 20).map(p => [p[0], 0.4 + 0.015 * Math.sin(p[0] * 9), p[1]]), 0.035, 6);
    B.at(0.16, 0.2, 0.3, 0.3, () => {
      B.rotX(0.5);
      B.box(0, -0.3, 0, 0.24, 0.32, 0.02, 0.008);
    });
  }, { turn: 0.1, tilt: 0.2 });
  add('potion_m', B => {
    bottle(B, [[0, -0.92], [0.78, -0.92], [0.88, -0.82], [0.86, -0.7], [0.4, 0.2], [0.28, 0.36], [0.24, 0.46], [0.24, 0.62]], '#ff3f36', 0.0, { par: 1 });
    gold(B);
    B.lathe([[0.9, -0.84], [0.92, -0.76], [0.86, -0.66], [0.8, -0.6]], 28);
    B.lathe([[0.27, 0.42], [0.31, 0.47], [0.27, 0.54]], 22);
    B.at(0, -0.36, 0.66, 0, () => {
      B.rotX(-0.46);
      B.extrude([[-0.07, -0.2], [0.07, -0.2], [0.07, -0.07], [0.2, -0.07], [0.2, 0.07], [0.07, 0.07], [0.07, 0.2], [-0.07, 0.2], [-0.07, 0.07], [-0.2, 0.07], [-0.2, -0.07], [-0.07, -0.07]], 0.06, 0.015);
    });
  }, { turn: 0.1, tilt: 0.2 });
  add('mana_s', B => {
    bottle(B, [[0, -0.92], [0.42, -0.92], [0.5, -0.84], [0.5, 0.2], [0.44, 0.34], [0.3, 0.44], [0.27, 0.6]], '#3f8dff', 0.2, { par: 1 });
    B.mat('metal', '#c9d4e2', { gloss: 0.8 });
    for (const y of [-0.76, 0.12]) B.lathe([[0.52, y], [0.55, y + 0.05], [0.52, y + 0.1]], 26);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2 + 0.5;
      B.box(Math.sin(a) * 0.53, -0.68, Math.cos(a) * 0.53, 0.05, 0.82, 0.05, 0.01);
    }
  }, { turn: 0.1, tilt: 0.2 });
  add('antidote', B => {
    B.mat('plaster', '#e9e4d6', { gloss: 0.5 });
    B.lathe([[0, -0.5], [0.42, -0.5], [0.52, -0.42], [0.98, -0.14], [1.04, -0.06], [0.94, -0.08], [0.5, -0.32], [0, -0.36]], 30);
    B.mat('plaster', '#56a03e', { gloss: 0.45 });
    for (const [x, y, z, r] of [[-0.3, -0.06, 0.18, 0.27], [0.26, -0.06, 0.3, 0.26], [0.04, -0.06, -0.3, 0.27], [0.0, 0.32, 0.06, 0.27]]) B.ball(x, y, z, r, r * 0.94, r, 14);
    B.leaves(0.62, 0.12, -0.2, 0.2, 0.16, 0.2, 7, 0.32, ['#4d8a40', '#6fa850']);
  }, { turn: 0.3, tilt: 0.6 });

  // ======== 巻物と魔導書 ========
  // 色は技ごとに変える
  const SCROLL = {
    scroll_oboro: ['#6d3fa8', '#b98aff'], scroll_tensen: ['#b03a2c', '#ff8a5c'], scroll_inertia: ['#1f7f92', '#6fe0ee'],
    scroll_setsuna: ['#274a9c', '#8fb4ff'], scroll_shirogane: ['#8d97a6', '#eef4ff'], scroll_kabegake: ['#6b7a2a', '#c8dc62'],
    scroll_airrise: ['#2f8a68', '#86f0c0'], scroll_bloodgear: ['#8f1626', '#ff4c5a'], scroll_utsushimi: ['#3d3a66', '#a6a0ff'],
    scroll_antigrav: ['#5b2a7c', '#e58cff'],
  };
  const scroll = (cloth, light) => B => {
    B.save(() => {
      B.rotZ(0.62);
      B.mat('plaster', '#eddcb0', { gloss: 0.12 });
      B.lathe([[0, -0.86], [0.34, -0.86], [0.36, -0.8], [0.36, 0.8], [0.34, 0.86], [0, 0.86]], 26);
      B.box(0.2, -0.8, 0.3, 0.42, 1.6, 0.025, 0.006); // 巻きの端
      B.mat('timber', '#5d2f20', { gloss: 0.4 });
      for (const s of [-1, 1]) {
        const e = [[0.36, 0.86], [0.4, 0.9], [0.36, 0.97], [0.16, 1.0], [0.15, 1.1], [0.2, 1.17], [0.15, 1.25], [0, 1.27]];
        B.save(() => {
          if (s < 0) B.rotX(PI);
          B.lathe(e, 20);
        });
      }
      B.mat('cloth', cloth);
      B.lathe([[0.375, -0.2], [0.385, -0.16], [0.385, 0.16], [0.375, 0.2]], 26);
      gold(B);
      B.at(0, 0, 0.38, 0, () => {
        B.extrude(shapes.disc(0.25, 22), 0.07, 0.015);
        B.glow('gem', light, 1);
        B.ball(0, 0, 0.03, 0.17, 0.17, 0.08, 16);
      });
    });
  };
  for (const id in SCROLL) add(id, scroll(...SCROLL[id]), { turn: 0.12, tilt: 0.12 });
  add('_scroll', scroll('#a8323a', '#ffc86a'), { turn: 0.12, tilt: 0.12 });

  const TOME = { tome_aqua: ['#1f4f8f', '#5ab4ff'], tome_gale: ['#1f6b4a', '#7df0b0'], tome_terra: ['#7a4a1e', '#ffb35a'], tome_volt: ['#5a4a12', '#ffe45a'] };
  const EMBLEM = {
    tome_aqua: () => closed([[0, 0.34], [0.14, 0.08], [0.22, -0.1], [0.14, -0.28], [0, -0.33], [-0.14, -0.28], [-0.22, -0.1], [-0.14, 0.08]], 30),
    tome_gale: () => shapes.moon(0.28),
    tome_terra: () => [[-0.3, -0.24], [0.3, -0.24], [0.1, 0.24], [0, 0.1], [-0.1, 0.3]],
    tome_volt: () => [[0.1, 0.36], [-0.2, -0.04], [-0.02, -0.04], [-0.1, -0.36], [0.2, 0.06], [0.02, 0.06]],
  };
  const tome = (cloth, light, emblem) => B => {
    B.mat('cloth', cloth);
    B.box(0, -1, 0.22, 1.5, 2, 0.1, 0.03);
    B.box(0, -1, -0.22, 1.5, 2, 0.1, 0.03);
    B.save(() => {
      B.move(-0.72, 0, 0);
      B.lathe([[0.27, -1], [0.27, 1]], 14, { a0: PI / 2, a1: PI * 1.5 });
    });
    B.mat('plaster', '#f1e5c6');
    B.box(0.02, -0.93, 0, 1.36, 1.86, 0.36);
    gold(B);
    for (const x of [-1, 1]) for (const y of [-1, 1]) B.at(x * 0.6, y * 0.85, 0.27, 0, () => {
      B.extrude([[0.17 * x, 0.17 * y], [-0.2 * x, 0.17 * y], [0.17 * x, -0.2 * y]], 0.06, 0.012);
    });
    for (const y of [-0.62, 0.62]) B.save(() => {
      B.move(-0.72, y, 0);
      B.lathe([[0.29, -0.05], [0.31, 0], [0.29, 0.05]], 14, { a0: PI / 2, a1: PI * 1.5 });
    });
    B.at(0.05, 0, 0.29, 0, () => {
      B.tube(loop(0.46, 30), 0.035, 8);
      B.glow('gem', light, 1);
      B.extrude(emblem(), 0.08, 0.02);
    });
  };
  for (const id in TOME) add(id, tome(TOME[id][0], TOME[id][1], EMBLEM[id]), { turn: 0.42, tilt: 0.18 });

  // ======== 防具 ========
  // 前から見た胴の輪郭(右半分)。押し出しの角を丸めて、着る物らしい厚みを出す
  const bodice = [[0.2, 0.86], [0.42, 0.92], [0.72, 0.74], [0.6, 0.3], [0.56, -0.1], [0.64, -0.62], [0.7, -0.98], [0, -1.02]];
  const garment = (B, half, d, mat) => {
    mat();
    const neck = [[-0.2, 0.86], [-0.1, 0.72], [0, 0.68], [0.1, 0.72]];
    const pts = [...half, ...half.slice(0, -1).reverse().map(p => [-p[0], p[1]]), ...neck.slice(1)];
    B.extrude(pts, d, 0.12);
  };
  const sleeves = (B, len, r0, r1, mat, drop = 0.9) => {
    mat();
    for (const s of [-1, 1]) B.tube(curve([[s * 0.55, 0.68, 0], [s * 0.86, 0.5, 0], [s * (0.92 + len * 0.18), 0.5 - len * drop, 0.05]], 12), t => r0 + (r1 - r0) * t, 14);
  };
  const belt = (B, y, w, hex, buckle) => {
    B.mat('cloth', hex);
    B.box(0, y, 0, w, 0.17, 0.62, 0.05);
    gold(B, buckle || '#d6b05a');
    B.at(0, y + 0.085, 0.33, 0, () => B.tube([[-0.12, -0.1, 0], [0.12, -0.1, 0], [0.12, 0.1, 0], [-0.12, 0.1, 0], [-0.12, -0.1, 0]], 0.03, 6));
  };
  add('cloth_tunic', B => {
    const c = () => B.mat('cloth', '#5d7f9a');
    sleeves(B, 0.9, 0.26, 0.24, c);
    garment(B, bodice, 0.56, c);
    B.mat('cloth', '#e4d8be');
    B.tube([[-0.21, 0.88, 0.2], [-0.1, 0.72, 0.29], [0, 0.4, 0.3], [0.1, 0.72, 0.29], [0.21, 0.88, 0.2]], 0.045, 8);
    for (const y of [0.52, 0.62]) B.tube([[-0.07, y, 0.31], [0.07, y + 0.05, 0.31]], 0.018, 5);
    belt(B, -0.2, 1.24, '#6b4a2e');
  }, { turn: 0.4, tilt: 0.12 });
  add('leather_armor', B => {
    const c = () => B.mat('cloth', '#e0d3b8');
    sleeves(B, 0.7, 0.23, 0.22, c);
    garment(B, bodice, 0.58, () => B.mat('timber', '#7a4a2a', { gloss: 0.4 }));
    B.mat('timber', '#5c351d', { gloss: 0.45 });
    B.extrude([[-0.46, 0.5], [-0.3, 0.7], [-0.16, 0.6], [0, 0.52], [0.16, 0.6], [0.3, 0.7], [0.46, 0.5], [0.42, -0.02], [0, -0.14], [-0.42, -0.02]], 0.72, 0.04);
    for (const s of [-1, 1]) B.save(() => {
      B.move(s * 0.76, 0.62, 0);
      B.rotZ(-s * 0.5);
      B.ball(0, 0, 0, 0.32, 0.2, 0.36, 16);
    });
    gold(B, '#cdb279');
    for (const x of [-0.34, 0.34]) for (const y of [0.42, 0.2, -0.0]) B.ball(x, y, 0.365, 0.035, 0.035, 0.025, 8);
    belt(B, -0.3, 1.26, '#3c2415');
    B.mat('timber', '#6a4024', { gloss: 0.4 });
    for (let i = -2; i <= 2; i++) B.at(i * 0.25, -0.98, 0.3, 0, () => B.box(0, 0, 0, 0.21, 0.64, 0.05, 0.02));
  }, { turn: 0.4, tilt: 0.12 });
  add('iron_mail', B => {
    const mail = () => B.mat('metal', '#8d97a3', { gloss: 0.5 });
    sleeves(B, 1.0, 0.27, 0.25, mail);
    garment(B, bodice, 0.6, mail);
    // 鎖の輪の段
    B.mat('metal', '#c2cbd4', { gloss: 0.7 });
    for (let r = 0; r < 7; r++) {
      const y = 0.5 - r * 0.22;
      for (let i = -4; i <= 4; i++) {
        const x = i * 0.125 + (r % 2 ? 0.06 : 0);
        if (Math.abs(x) > 0.52) continue;
        B.at(x, y, 0.305, 0, () => B.tube(loop(0.055, 8), 0.014, 4));
      }
    }
    steel(B, '#b4bec9');
    for (const s of [-1, 1]) B.save(() => {
      B.move(s * 0.78, 0.64, 0);
      B.rotZ(-s * 0.55);
      B.ball(0, 0, 0, 0.36, 0.24, 0.4, 18);
      B.ball(s * 0.06, -0.12, 0, 0.34, 0.2, 0.38, 18);
    });
    B.lathe([[0.3, 0.7], [0.32, 0.82], [0.27, 0.92]], 22);
    belt(B, -0.28, 1.28, '#3a2a20', '#c9d2db');
  }, { turn: 0.4, tilt: 0.12 });
  add('starsteel_mail', B => {
    const cloth = () => B.mat('cloth', '#232b4a');
    sleeves(B, 0.9, 0.22, 0.2, cloth);
    garment(B, bodice, 0.5, cloth);
    steel(B, '#c9e6ea');
    B.extrude(mirror([[0, 0.5], [0.2, 0.66], [0.4, 0.62], [0.54, 0.3], [0.44, -0.08], [0, -0.26]]).filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]).slice(0, -1), 0.74, 0.08);
    for (const s of [-1, 1]) B.save(() => {
      B.move(s * 0.8, 0.66, 0);
      B.rotZ(-s * 0.5);
      B.ball(0, 0, 0, 0.42, 0.24, 0.44, 20);
      B.glow('gem', '#5ff0dc', 1);
      B.tube(loop(0.4, 24).map(p => [p[0], -0.02, p[1] * 1.06]), 0.025, 6);
    });
    for (const [x, w] of [[-0.44, 0.3], [0, 0.4], [0.44, 0.3]]) {
      steel(B, '#a9c4d6');
      B.at(x, -0.98, 0.27, 0, () => B.extrude([[-w / 2, 0.62], [w / 2, 0.62], [w / 2, 0.16], [0, 0], [-w / 2, 0.16]], 0.1, 0.03));
    }
    B.glow('gem', '#5ff0dc', 1);
    B.at(0, 0.22, 0.38, 0, () => B.extrude(shapes.star(0.18, 4, 0.36), 0.07, 0.015));
    B.tube([[-0.44, 0.02, 0.36], [0, -0.14, 0.4], [0.44, 0.02, 0.36]], 0.022, 6);
    steel(B, '#e6f6f6');
    B.lathe([[0.27, 0.7], [0.3, 0.86], [0.38, 1.0]], 22);
  }, { turn: 0.4, tilt: 0.12 });

  // ======== 装飾 ========
  add('luck_charm', B => {
    // 布のお守り袋。口を紐でしぼり、四つ葉を縫い取る
    B.mat('cloth', '#2f7d4d');
    B.extrude([[-0.62, -0.92], [0.62, -0.92], [0.66, 0.36], [0.42, 0.74], [-0.42, 0.74], [-0.66, 0.36]], 0.3, 0.08);
    B.mat('cloth', '#e9dcb4');
    B.extrude([[-0.44, 0.52], [0.44, 0.52], [0.44, 0.62], [-0.44, 0.62]], 0.36, 0.02);
    B.tube(curve([[-0.1, 0.6, 0.2], [-0.42, 1.02, 0.1], [0, 1.34, 0], [0.42, 1.02, 0.1], [0.1, 0.6, 0.2]], 26), 0.045, 8);
    for (const s of [-1, 1]) {
      B.tube(curve([[0, 0.58, 0.2], [s * 0.24, 0.7, 0.24], [s * 0.3, 0.5, 0.24], [0, 0.56, 0.22]], 14), 0.04, 6);
      B.tube(curve([[0, 0.56, 0.2], [s * 0.1, 0.3, 0.22], [s * 0.16, 0.06, 0.2]], 8), 0.035, 6);
    }
    gold(B, '#f0cd62');
    for (let i = 0; i < 4; i++) B.at(0, -0.34, 0.17, 0, () => {
      B.rotZ(i * (PI / 2) + PI / 4);
      B.move(0, 0.2, 0);
      B.extrude(closed([[0, -0.18], [0.17, 0], [0.13, 0.17], [0, 0.1], [-0.13, 0.17], [-0.17, 0]], 22), 0.06, 0.015);
    });
  }, { turn: 0.32, tilt: 0.1 });
  add('agi_anklet', B => {
    B.save(() => {
      B.rotX(0.62);
      B.mat('timber', '#6a4327', { gloss: 0.4 });
      B.lathe([[0.72, -0.18], [0.79, -0.14], [0.79, 0.14], [0.72, 0.18]], 34);
      gold(B);
      for (const y of [-0.17, 0.17]) B.tube(loop(0.775, 34).map(p => [p[0], y, p[1]]), 0.045, 7);
      for (const s of [-1, 1]) B.at(s * 0.8, 0.02, 0, 0, () => {
        B.mat('plaster', '#f2f6f8', { gloss: 0.3 });
        for (let i = 0; i < 4; i++) B.save(() => {
          B.rotZ(-s * (0.15 + i * 0.3));
          B.move(s * 0.02, 0.08, 0);
          B.extrude([[-0.07, 0], [0.09, 0], [0.13 * s + 0.02, 0.5 - i * 0.06], [0.02 * s, 0.66 - i * 0.09], [-0.08, 0.4 - i * 0.05]], 0.05, 0.012);
        });
      });
      B.glow('gem', '#7df0d0', 1);
      B.ball(0, 0, 0.8, 0.13, 0.13, 0.08, 14);
    });
  }, { turn: 0.1, tilt: 0.1 });
  add('tec_gloves', B => {
    const hand = closed([[-0.42, -0.5], [0.4, -0.5], [0.46, 0.02], [0.8, 0.3], [0.74, 0.5], [0.5, 0.42], [0.36, 0.3], [0.38, 0.86], [0.24, 0.94], [0.17, 0.5], [0.12, 1.06], [-0.03, 1.08], [-0.06, 0.52], [-0.14, 1.0], [-0.28, 0.96], [-0.26, 0.46], [-0.36, 0.8], [-0.5, 0.72], [-0.48, 0.2]], 76);
    B.mat('timber', '#8a5a34', { gloss: 0.38 });
    B.extrude(hand, 0.32, 0.1);
    B.mat('cloth', '#2c4a6e');
    B.lathe([[0.46, -0.98], [0.5, -0.9], [0.43, -0.5], [0.4, -0.42]], 26);
    gold(B);
    B.lathe([[0.51, -0.98], [0.54, -0.92], [0.51, -0.86]], 26);
    B.at(-0.02, 0.04, 0.17, 0, () => {
      B.extrude(shapes.star(0.2, 4, 0.4), 0.06, 0.014);
      B.glow('gem', '#ffd36a', 1);
      B.ball(0, 0, 0.03, 0.075, 0.075, 0.05, 10);
    });
  }, { turn: 0.3, tilt: 0.1 });
  const finger = (B, metal, gem, cut) => {
    gold(B, metal);
    B.save(() => {
      B.move(0, -0.3, 0);
      B.tube(loop(0.62, 40), t => 0.1 + 0.05 * Math.cos((t - 0.25) * PI * 2), 12);
    });
    B.lathe([[0.16, 0.32], [0.3, 0.44], [0.34, 0.54]], 16);
    for (let i = 0; i < 4; i++) {
      const a = i * (PI / 2) + PI / 4;
      B.tube([[Math.cos(a) * 0.32, 0.46, Math.sin(a) * 0.32], [Math.cos(a) * 0.33, 0.66, Math.sin(a) * 0.33], [Math.cos(a) * 0.24, 0.76, Math.sin(a) * 0.24]], 0.035, 6);
    }
    B.glow('gem', gem, 1);
    B.lathe(cut || [[0.12, 0.46], [0.33, 0.62], [0.26, 0.8], [0.13, 0.86], [0, 0.86]], 8, { flat: true });
  };
  add('vit_ring', B => finger(B, '#d8dee6', '#4a90e8'), { turn: 0.5, tilt: 0.24 });
  add('str_band', B => {
    B.save(() => {
      B.rotX(0.55);
      B.mat('metal', '#9a5a34', { gloss: 0.6 });
      B.lathe([[0.74, -0.42], [0.86, -0.36], [0.82, 0], [0.86, 0.36], [0.74, 0.42]], 36);
      B.lathe([[0.7, 0.42], [0.66, 0], [0.7, -0.42]], 36);
      gold(B);
      for (const y of [-0.38, 0.38]) B.tube(loop(0.83, 36).map(p => [p[0], y, p[1]]), 0.055, 8);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * PI * 2 + PI / 2;
        B.save(() => {
          B.move(Math.cos(a) * 0.82, 0, Math.sin(a) * 0.82);
          B.ball(0, 0, 0, 0.09, 0.09, 0.09, 10);
        });
      }
      B.glow('gem', '#ff5a3c', 1);
      B.ball(0, 0, 0.84, 0.19, 0.19, 0.1, 16);
    });
  }, { turn: 0.0, tilt: 0.12 });
  const chain = (B, w, y0, y1, hex) => {
    gold(B, hex);
    B.tube(curve([[-0.06, y0, 0], [-w * 0.7, y0 + (y1 - y0) * 0.4, 0], [-w * 0.8, y1 - 0.1, 0], [0, y1, 0], [w * 0.8, y1 - 0.1, 0], [w * 0.7, y0 + (y1 - y0) * 0.4, 0], [0.06, y0, 0]], 40), 0.032, 6);
  };
  add('moon_pendant', B => {
    chain(B, 0.8, 0.36, 1.2, '#cfd6e6');
    B.save(() => {
      B.move(0, -0.42, 0);
      B.rotZ(0.6);
      B.mat('metal', '#eef0ff', { gloss: 0.9 });
      B.extrude(shapes.moon(0.7), 0.2, 0.05);
      B.glow('gem', '#a9b8ff', 1);
      B.ball(0.3, 0, 0, 0.2, 0.2, 0.14, 16);
    });
    B.tube(loop(0.09, 14).map(p => [p[0], p[1] + 0.32, 0]), 0.03, 6);
  }, { turn: 0.22, tilt: 0.06 });
  add('dragon_crown_shard', B => {
    gold(B, '#f2c24a');
    const n = 14;
    const pt = i => -1.15 + (2.3 * i) / n;
    for (let i = 0; i < n; i++) {
      const a = pt(i);
      const m = (a + pt(i + 1)) / 2;
      B.save(() => {
        B.rotY(m);
        B.box(0, -0.62, 0.95, 0.19, 0.36, 0.1, 0.02);
        if (i % 3 === 1) {
          B.move(0, -0.26, 0.95);
          B.extrude([[-0.2, 0], [0.2, 0], [0.09, 0.42], [0, 0.95 - Math.abs(m) * 0.2], [-0.09, 0.42]], 0.1, 0.025);
          B.glow('gem', i === 7 ? '#ff5a4a' : '#ffd27a', 1);
          B.ball(0, 0.16, 0.06, 0.09, 0.11, 0.06, 10);
          gold(B, '#f2c24a');
        }
      });
    }
  }, { turn: 0.25, tilt: 0.3 });
  add('abyss_eye', B => {
    B.mat('plaster', '#1d2b45', { gloss: 0.8 });
    B.ball(0, 0, 0, 0.95, 0.95, 0.95, 30);
    B.glow('gem', '#2fd8e8', 1);
    B.ball(0, 0, 0.44, 0.62, 0.62, 0.56, 26);
    B.mat('metal', '#04060c', { gloss: 0.95 });
    B.ball(0, 0, 0.62, 0.17, 0.44, 0.42, 20);
    B.mat('cloth', '#5b2a4a');
    for (const [a, b] of [[0.6, 0.2], [2.2, -0.3], [3.9, 0.1], [5.2, -0.2]]) B.tube(curve([[Math.cos(a) * 0.72, Math.sin(a) * 0.72, 0.66], [Math.cos(a + b) * 0.92, Math.sin(a + b) * 0.92, 0.26], [Math.cos(a) * 0.95, Math.sin(a) * 0.95, -0.2]], 10), t => 0.02 + 0.03 * t, 5);
  }, { turn: 0.35, tilt: 0.12 });
  add('metronome_heart', B => {
    B.glow('gem', '#ff5570', 1);
    B.extrude(closed([[0, -0.72], [0.42, -0.3], [0.62, 0.12], [0.5, 0.46], [0.22, 0.5], [0, 0.28], [-0.22, 0.5], [-0.5, 0.46], [-0.62, 0.12], [-0.42, -0.3]], 44), 0.5, 0.14);
    gold(B, '#c99a4a');
    B.tube(loop(0.92, 36), 0.05, 8);
    B.save(() => {
      B.rotY(PI / 2);
      B.tube(loop(0.92, 36), 0.05, 8);
    });
    for (const y of [-0.92, 0.92]) B.ball(0, y, 0, 0.13, 0.13, 0.13, 12);
    steel(B, '#e9edf2');
    B.beam([0, -0.5, 0.36], [0.34, 0.66, 0.36], 0.05, 0.05, 0.01);
    gold(B);
    B.ball(0.22, 0.26, 0.38, 0.11, 0.11, 0.09, 12);
  }, { turn: 0.35, tilt: 0.12 });
  add('kagami_shard', B => {
    B.mat('metal', '#dfe9f2', { gloss: 1 });
    B.extrude([[-0.36, -1.02], [0.12, -0.7], [0.6, -0.2], [0.46, 0.3], [0.7, 0.72], [0.1, 1.05], [-0.3, 0.7], [-0.62, 0.3], [-0.5, -0.3]], 0.12, 0.05);
    B.glow('gem', '#b9d2ff', 0.7);
    B.extrude([[-0.2, -0.7], [0.06, -0.5], [0.4, -0.1], [0.28, 0.24], [0.06, 0.1], [-0.3, 0.1]], 0.15, 0.02);
  }, { turn: 0.5, tilt: 0.1 });
  add('admin_key', B => {
    B.save(() => {
      B.rotZ(0.6);
      gold(B, '#d9e2ea');
      B.cyl(0, -1.05, 0, 0.09, 0.09, 1.3, 14);
      for (const [y, w] of [[-1.0, 0.42], [-0.72, 0.3], [-0.5, 0.36]]) B.box(0.06 + w / 2, y, 0, w, 0.13, 0.12, 0.02);
      gold(B);
      B.at(0, 0.62, 0, 0, () => {
        B.tube(loop(0.44, 32), 0.085, 10);
        for (let i = 0; i < 6; i++) B.at(Math.cos((i / 6) * PI * 2) * 0.44, Math.sin((i / 6) * PI * 2) * 0.44, 0, 0, () => B.ball(0, 0, 0, 0.13, 0.13, 0.13, 10));
        B.glow('gem', '#62e6ff', 1);
        B.extrude(shapes.star(0.3, 6, 0.42), 0.12, 0.03);
      });
      gold(B);
      B.lathe([[0.09, 0.02], [0.18, 0.08], [0.16, 0.16], [0.09, 0.2]], 16);
    });
  }, { turn: 0.2, tilt: 0.08 });

  // ======== 素材 ========
  add('goblin_fang', B => {
    B.mat('plaster', '#f0e6cc', { gloss: 0.6 });
    B.tube(curve([[-0.62, -0.5, 0], [-0.1, -0.62, 0], [0.46, -0.24, 0], [0.72, 0.52, 0], [0.74, 0.86, 0]], 26), t => 0.36 * (1 - t) ** 0.8 + 0.012, 18);
    B.mat('plaster', '#8c4a3c', { gloss: 0.4 });
    B.ball(-0.66, -0.48, 0, 0.26, 0.4, 0.38, 16, 0.25);
    B.mat('plaster', '#cdb98e', { gloss: 0.5 });
    B.ball(-0.42, -0.56, 0, 0.2, 0.36, 0.36, 16, 0.1);
  }, { turn: 0.2, tilt: 0.15 });
  add('slime_gel', B => {
    B.glow('gem', '#54c8f0', 0.75);
    B.ball(0, -0.2, 0, 0.98, 0.62, 0.86, 28, 0.14);
    B.ball(0.62, -0.5, 0.52, 0.32, 0.22, 0.3, 14, 0.1);
    B.ball(-0.18, 0.28, 0.12, 0.42, 0.36, 0.4, 18, 0.08);
    B.mat('metal', '#f4fcff', { gloss: 1 });
    B.ball(-0.36, 0.32, 0.52, 0.12, 0.07, 0.05, 10);
    B.ball(0.3, 0.06, 0.74, 0.07, 0.05, 0.04, 8);
  }, { turn: 0.3, tilt: 0.3 });
  const pelt = (fur, belly, glow) => B => {
    const o = closed([[0, 1.02], [0.26, 0.82], [0.72, 0.86], [0.82, 0.62], [0.5, 0.36], [0.5, -0.24], [0.84, -0.52], [0.72, -0.76], [0.3, -0.62], [0.08, -0.98], [-0.08, -0.98], [-0.3, -0.62], [-0.72, -0.76], [-0.84, -0.52], [-0.5, -0.24], [-0.5, 0.36], [-0.82, 0.62], [-0.72, 0.86], [-0.26, 0.82]], 76);
    B.mat('thatch', fur, { gloss: 0.15 });
    B.extrude(o, 0.2, 0.08);
    B.mat('thatch', belly, { gloss: 0.1 });
    B.extrude(o.map(p => [p[0] * 0.55, p[1] * 0.68]), 0.3, 0.1);
    if (glow) {
      B.glow('gem', glow, 1);
      for (const [x, y] of [[-0.2, 0.3], [0.16, 0.05], [-0.06, -0.3]]) B.at(x, y, 0.17, 0, () => B.extrude(shapes.star(0.07, 4, 0.36), 0.03));
    }
  };
  add('hound_pelt', pelt('#8a5f3a', '#c79a68'), { turn: 0.3, tilt: 0.2 });
  add('wolf_shadowfur', pelt('#2b2c40', '#50537a', '#c9d2ff'), { turn: 0.3, tilt: 0.2 });
  add('mud_shell', B => {
    B.mat('rubble', '#7d6447', { gloss: 0.3 });
    B.lathe([[0.98, -0.5], [1.02, -0.4], [0.9, -0.06], [0.62, 0.26], [0.3, 0.42], [0, 0.46]], 30);
    B.mat('plaster', '#5b4630', { gloss: 0.35 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      B.tube(curve([[c * 0.2, 0.46, s * 0.2], [c * 0.62, 0.31, s * 0.62], [c * 0.93, -0.04, s * 0.93], [c * 1.04, -0.42, s * 1.04]], 12), 0.055, 7);
    }
    B.tube(loop(1.02, 34).map(p => [p[0], -0.45, p[1]]), 0.09, 8);
    B.mat('plaster', '#a08055', { gloss: 0.3 });
    B.lathe([[0.24, 0.4], [0.26, 0.47], [0.12, 0.56], [0, 0.57]], 7, { flat: true });
  }, { turn: 0.3, tilt: 0.42 });
  add('snake_venom', B => {
    B.glow('gem', '#9be84a', 1);
    B.ball(0, -0.34, 0, 0.62, 0.6, 0.56, 24, 0.12);
    B.mat('plaster', '#7a3f6a', { gloss: 0.7 });
    B.lathe([[0.48, -0.02], [0.4, 0.18], [0.22, 0.34], [0.17, 0.5]], 20);
    B.tube(curve([[0, 0.44, 0], [0.04, 0.74, 0], [0.3, 0.92, 0.06], [0.56, 0.78, 0.1]], 18), t => 0.16 * (1 - t * 0.55), 12);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2 + 0.3;
      B.tube(curve([[Math.cos(a) * 0.42, 0.06, Math.sin(a) * 0.4], [Math.cos(a) * 0.63, -0.3, Math.sin(a) * 0.58], [Math.cos(a) * 0.4, -0.78, Math.sin(a) * 0.36]], 10), t => 0.05 * (1 - t) + 0.008, 6);
    }
  }, { turn: 0.2, tilt: 0.18 });
  const spike = (B, x, y, z, h, r, lx, lz, hex, par = 1) => {
    B.save(() => {
      B.move(x, y, z);
      B.rotZ(lx);
      B.rotX(lz);
      B.glow('gem', hex, par);
      B.lathe([[r * 0.7, 0], [r, h * 0.22], [r * 0.9, h * 0.72], [0, h]], 6, { flat: true });
    });
  };
  add('crystal_shard', B => {
    spike(B, 0, -0.85, 0, 1.9, 0.34, 0.05, 0.06, '#7fd0ff');
    spike(B, -0.24, -0.8, 0.1, 1.2, 0.24, -0.5, 0.2, '#a98cff');
    spike(B, 0.28, -0.8, 0.06, 1.35, 0.26, 0.48, 0.15, '#8fe6ff');
    spike(B, 0.06, -0.8, 0.26, 0.85, 0.2, 0.12, 0.72, '#c6a6ff');
  }, { turn: 0.3, tilt: 0.16 });
  add('ghost_ash', B => {
    B.mat('plaster', '#4b4f63', { gloss: 0.55 });
    B.lathe([[0, -0.9], [0.4, -0.9], [0.46, -0.82], [0.36, -0.74], [0.72, -0.3], [0.78, 0.06], [0.56, 0.4], [0.42, 0.52], [0.52, 0.66], [0.44, 0.66], [0.34, 0.54], [0, 0.54]], 30);
    B.mat('plaster', '#dfe3ea');
    B.ball(0, 0.52, 0, 0.4, 0.2, 0.4, 18, 0.25);
    gold(B, '#aeb6d2');
    B.lathe([[0.775, -0.1], [0.81, -0.04], [0.8, 0.04]], 30);
    B.glow('gem', '#a8c6ff', 1);
    B.ball(0.06, 0.88, 0.05, 0.1, 0.15, 0.1, 10);
    B.ball(-0.18, 1.08, 0, 0.06, 0.1, 0.06, 8);
    B.at(0, -0.02, 0.8, 0, () => B.extrude(shapes.moon(0.17), 0.05, 0.01));
  }, { turn: 0.1, tilt: 0.24 });
  add('starsteel_scrap', B => {
    steel(B, '#8fa3b3');
    const teeth = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 13) * PI * 2 + 0.4;
      for (const [d, r] of [[0, 0.72], [0.12, 0.94], [0.28, 0.94], [0.4, 0.72]]) teeth.push([Math.cos(a + d * 0.9) * r, Math.sin(a + d * 0.9) * r]);
    }
    const n = teeth.length;
    for (let i = n - 1; i >= 0; i -= 3) {
      const l = Math.hypot(teeth[i][0], teeth[i][1]);
      teeth.push([(teeth[i][0] / l) * 0.4, (teeth[i][1] / l) * 0.4]);
    }
    B.extrude(teeth, 0.26, 0.05);
    B.glow('gem', '#5ff0dc', 1);
    B.tube(loop(0.57, 26, 0.5, 5.0).map(p => [p[0], p[1], 0.13]), 0.035, 6);
    steel(B, '#c3d0da');
    B.save(() => {
      B.move(0.5, -0.62, 0.2);
      B.rotZ(0.5);
      B.box(0, -0.1, 0, 0.7, 0.16, 0.14, 0.03);
    });
  }, { turn: 0.45, tilt: 0.2 });
  add('moon_grass', B => {
    const leaf = (a, len, hex) => {
      B.mat('leaf', hex, { gloss: 0.2, par: 0 });
      const c = Math.cos(a);
      const s = Math.sin(a);
      B.save(() => {
        B.move(0, -0.95, 0);
        B.rotY(a);
        B.grid([-0.16, 0, 0], [0.16, 0, 0], [0.04, len, 0.5], [-0.04, len, 0.5], 4, 9, (p, u, v) => {
          const w = Math.sin(PI * Math.min(1, v * 0.92 + 0.08)) * 0.2 + 0.01;
          return [(u - 0.5) * 2 * w, len * Math.sin(v * 1.35) * 0.95, len * 0.6 * v * v + 0.12 * Math.abs(u - 0.5)];
        });
      });
      void c;
      void s;
    };
    for (let i = 0; i < 7; i++) leaf((i / 7) * PI * 2, 1.05 + 0.2 * Math.sin(i * 2.3), i % 2 ? '#4f9a72' : '#3c7f66');
    B.mat('timber', '#6fae84');
    B.tube(curve([[0, -0.95, 0], [0.05, -0.1, 0.04], [-0.02, 0.5, 0.1]], 12), 0.035, 7);
    B.glow('gem', '#cfd8ff', 1);
    for (let k = 0; k < 2; k++) for (let i = 0; i < 6; i++) B.save(() => {
      B.move(-0.02, 0.52, 0.1);
      B.rotY((i / 6) * PI * 2 + k * 0.5);
      B.rotX(0.5 + k * 0.55);
      B.extrude([[0, 0], [0.13, 0.26], [0.07, 0.5], [0, 0.6], [-0.07, 0.5], [-0.13, 0.26]], 0.035);
    });
    B.glow('gem', '#ffe9a0', 1);
    B.ball(-0.02, 0.6, 0.12, 0.1, 0.1, 0.1, 10);
  }, { turn: 0.2, tilt: 0.24 });
  add('dragon_scale', B => {
    gold(B, '#f0b93a');
    B.extrude(closed([[0, -1.02], [0.5, -0.5], [0.72, 0.1], [0.56, 0.7], [0, 0.95], [-0.56, 0.7], [-0.72, 0.1], [-0.5, -0.5]], 44), 0.22, 0.09);
    gold(B, '#ffd97a');
    for (let i = 0; i < 3; i++) B.tube(curve([[-0.5 + i * 0.13, 0.52 - i * 0.12, 0.13], [0, 0.16 - i * 0.28, 0.17], [0.5 - i * 0.13, 0.52 - i * 0.12, 0.13]], 14), 0.03, 6);
    B.glow('gem', '#ff9a3c', 0.9);
    B.extrude(closed([[0, -0.72], [0.12, -0.3], [0, 0.6], [-0.12, -0.3]], 20), 0.28, 0.03);
  }, { turn: 0.45, tilt: 0.12 });
  add('abyss_pearl', B => {
    B.mat('plaster', '#cbb9d6', { gloss: 0.7 });
    for (const s of [0, 1]) B.save(() => {
      B.move(0, -0.42, -0.1);
      if (s) B.rotX(-1.25);
      B.lathe([[0, -0.3], [0.5, -0.22], [0.86, 0.0], [0.98, 0.18], [0.92, 0.16], [0.5, -0.1], [0, -0.16]], 28);
    });
    B.mat('metal', '#23293f', { gloss: 1 });
    B.ball(0, -0.1, 0.12, 0.44, 0.44, 0.44, 26);
    B.glow('gem', '#6a8cff', 0.8);
    B.tube(loop(0.45, 26).map(p => [p[0], p[1] * 0.2 - 0.1, 0.12 + p[1] * 0.96]), 0.018, 5);
  }, { turn: 0.25, tilt: 0.36 });
  add('score_fragment', B => {
    B.mat('plaster', '#f0e3c0', { gloss: 0.05 });
    B.extrude([[-0.72, -0.86], [-0.3, -0.98], [0.1, -0.84], [0.46, -0.94], [0.7, -0.7], [0.62, -0.1], [0.74, 0.4], [0.58, 0.9], [-0.66, 0.96], [-0.74, 0.2]], 0.05, 0.015);
    B.mat('plaster', '#4a3524');
    for (const y0 of [0.52, -0.12, -0.68]) for (let i = 0; i < 4; i++) B.box(0, y0 + i * 0.085, 0.032, 1.14, 0.014, 0.01);
    for (const [x, y] of [[-0.4, 0.58], [-0.1, 0.72], [0.24, 0.62], [-0.3, 0.02], [0.1, -0.06], [0.4, 0.1], [-0.12, -0.54]]) {
      B.ball(x, y, 0.04, 0.075, 0.055, 0.03, 10);
      B.box(x + 0.065, y, 0.035, 0.022, 0.32, 0.016);
    }
    B.glow('gem', '#ffd070', 1);
    B.ball(0.42, 0.72, 0.05, 0.08, 0.06, 0.03, 10);
  }, { turn: 0.4, tilt: 0.14 });

  // ======== 大事な物 ========
  add('shovel', B => {
    B.save(() => {
      B.rotZ(-0.68);
      B.mat('timber', WOOD.light);
      B.cyl(0, -0.3, 0, 0.065, 0.06, 1.35, 12);
      B.mat('timber', '#6d452a');
      B.tube([[-0.24, 1.18, 0], [0.24, 1.18, 0]], 0.06, 10);
      B.tube(curve([[-0.22, 1.18, 0], [-0.2, 1.05, 0], [0, 0.94, 0], [0.2, 1.05, 0], [0.22, 1.18, 0]], 16), 0.04, 8);
      steel(B, '#98a3ae');
      B.extrude(closed([[-0.36, -0.36], [0, -0.34], [0.36, -0.36], [0.38, -0.8], [0.2, -1.16], [0, -1.3], [-0.2, -1.16], [-0.38, -0.8]], 40), 0.09, 0.03);
      steel(B, '#c3ccd4');
      B.lathe([[0.1, -0.74], [0.11, -0.1], [0.08, -0.06]], 12);
    });
  }, { turn: 0.3, tilt: 0.1 });
  add('omega_core', B => {
    B.glow('gem', '#4fe8ff', 1);
    B.ball(0, 0, 0, 0.42, 0.42, 0.42, 26);
    steel(B, '#c2cede');
    for (const [rx, rz, r] of [[0.3, 0.2, 0.92], [1.2, 0.5, 0.78], [0.5, 1.4, 0.64]]) B.save(() => {
      B.rotZ(rz);
      B.rotX(rx);
      B.tube(loop(r, 40), 0.055, 8);
      gold(B);
      for (let i = 0; i < 3; i++) B.ball(Math.cos(i * 2.1) * r, Math.sin(i * 2.1) * r, 0, 0.09, 0.09, 0.09, 10);
      steel(B, '#c2cede');
    });
  }, { turn: 0.3, tilt: 0.16 });
  add('guild_pass', B => {
    B.mat('timber', '#7a4d2c', { gloss: 0.4 });
    B.extrude([[-0.98, -0.62], [0.98, -0.62], [0.98, 0.62], [-0.98, 0.62]], 0.1, 0.04);
    B.mat('plaster', '#f0e4c4');
    B.box(0.0, -0.5, 0.05, 1.72, 1.0, 0.04, 0.01);
    B.mat('plaster', '#5a4632');
    for (const [y, w] of [[0.26, 0.86], [0.08, 0.7], [-0.1, 0.8], [-0.28, 0.5]]) B.box(-0.68 + w / 2 + 0.62, y, 0.085, w, 0.045, 0.012);
    gold(B);
    B.at(-0.5, 0.04, 0.09, 0, () => B.extrude(shapes.shield(0.3), 0.07, 0.02));
    B.glow('gem', '#6fe0d0', 1);
    B.at(-0.5, 0.04, 0.13, 0, () => B.extrude(shapes.star(0.16, 4, 0.4), 0.04));
    B.mat('plaster', '#b8332a', { gloss: 0.5 });
    B.at(0.66, -0.32, 0.09, 0, () => B.extrude(shapes.disc(0.17, 16), 0.07, 0.02));
  }, { turn: 0.35, tilt: 0.2 });

  // ======== お金と、形を決めていない物 ========
  add('_stella', B => {
    const coin = (x, y, z, rx, rz) => B.save(() => {
      B.move(x, y, z);
      B.rotZ(rz);
      B.rotX(rx);
      gold(B);
      B.extrude(shapes.disc(0.6, 30), 0.13, 0.03);
      gold(B, '#fff0b0');
      B.extrude(shapes.star(0.38, 4, 0.42), 0.18, 0.02);
    });
    coin(-0.34, -0.3, -0.2, 0.2, 0.2);
    coin(0.36, 0.1, 0.1, -0.1, -0.3);
  }, { turn: 0.3, tilt: 0.12 });
  const any = {
    material: B => {
      P.sack(B, 0, -0.9, 1, '#c9a26a');
    },
    acc: B => finger(B, '#e8bc4e', '#ff6f9a'),
    key: S.admin_key.build,
    food: S.bread.build,
    potion: S.potion_s.build,
    armor: S.leather_armor.build,
    scroll: S._scroll.build,
    tome: S.tome_aqua.build,
  };
  for (const k in any) add('_' + k, any[k]);
})();
