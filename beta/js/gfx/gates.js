'use strict';
// ASTRAVEIL フル3D: 出口の門。出口ひとつに門ひとつ。行き先に合わせて形が決まる。
//   alba   花で飾った木の門          root  苔むした根のアーチ     stone 岩の一枚石を渡した峠口
//   swamp  流木と綱の門              star  星鋼の枠                arch  街の石アーチ(本体は props_town.js)
// どの門にも、内側から読める行き先の名札を下げる。
// 門はカメラが外へ出ると消える(props.js の gate)。着いた直後の眺めを門がふさがない。
(() => {
  const X = G.gfx;
  const W = X.world;
  const PR = X.props;
  const P = PR.parts;
  const T = 1.6;
  const PI = Math.PI;
  const WOOD = P.WOOD;
  const STONE = P.STONE;

  // ---- 部品 ----
  // 角ばった岩の柱。段ごとに半径をゆらし、面を割る
  const crag = (B, x, y, z, rx, rz, h, o = {}) => {
    const n = o.seg || 7;
    const m = o.rows || 6;
    const R = B.rnd;
    const off = Array.from({ length: n }, () => 0.82 + 0.36 * R());
    const ring = [];
    for (let j = 0; j <= m; j++) {
      const t = j / m;
      const taper = (1 - 0.34 * t) * (j === m ? 0.72 : 1) * (0.92 + 0.16 * R());
      const row = [];
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.3 * (R() - 0.5)) / n) * PI * 2;
        const k = off[i] * taper * (0.93 + 0.14 * R());
        row.push([x + Math.cos(a) * rx * k + (o.lean || 0) * t * t * h, y + h * t + (j && j < m ? (R() - 0.5) * 0.12 * h : j ? (R() - 0.5) * 0.1 : 0), z + Math.sin(a) * rz * k]);
      }
      ring.push(row);
    }
    for (let j = 0; j < m; j++) {
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n;
        B.tone(0.88 + 0.24 * R(), () => B.quad(ring[j][k], ring[j][i], ring[j + 1][i], ring[j + 1][k]));
      }
    }
    const top = ring[m];
    const c = top.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n, s[2] + p[2] / n], [0, 0.08, 0]);
    for (let i = 0; i < n; i++) B.quad(top[(i + 1) % n], top[i], c, c);
  };
  // 名札: 綱で下げた板。内側(+Z)から読める
  const plate = (B, to, y, o = {}) => {
    const w = o.w || 2.3;
    const h = w * 0.25;
    const top = o.top || y + 0.6;
    B.mat('cloth', o.rope || '#6f5a3e');
    for (const s of [-1, 1]) B.cyl(s * w * 0.38, y + h / 2, 0, 0.018, 0.018, Math.max(0.05, top - y - h / 2), 5, false);
    B.mat(o.mat || 'plank', o.hex || '#4d2f1d', { par: 0 });
    B.box(0, y - h / 2 - 0.05, 0, w + 0.16, h + 0.1, 0.09, 0.02, 'x');
    B.mat(o.mat === 'metal' ? 'metal' : 'timber', o.edge || '#b98d45');
    for (const s of [-1, 1]) {
      B.box(0, y + s * (h / 2 + 0.04) - 0.03, 0.01, w + 0.22, 0.06, 0.11, 0.01);
      B.box(s * (w / 2 + 0.08), y - h / 2 - 0.05, 0.01, 0.06, h + 0.1, 0.11, 0.01);
    }
    B.decal('to:' + to, 0, y, 0.053, w, h, o.hex || '#4d2f1d', { layer: o.mat });
  };
  const light = (api, B, at, x, y, z, hex = '#ffc878', col = [2.6, 1.5, 0.62]) => {
    P.lantern(B, x, y, z, 1.15, hex);
    const q = at(x, y - 0.35, z);
    api.halo(q[0], q[1], q[2], 0.55, col[0] * 0.5, col[1] * 0.5, col[2] * 0.5, 0.55);
    return q;
  };

  // ---- 門 ----
  // w: 柱の中心から中心まで。+Z が土地の内側
  const GATES = {
    alba(api, B, w, at) {
      const s2 = w / 2;
      for (const s of [-1, 1]) {
        B.at(s * s2, 0, 0, 0, () => {
          B.mat('rubble', STONE.warm, { par: 0.7 });
          B.box(0, -0.3, 0, 0.75, 1.0, 0.75, 0.06);
          B.mat('timber', WOOD.mid);
          B.box(0, 0.6, 0, 0.3, 3.1, 0.3, 0.04);
          P.flowers(B, 0, 0.85, 0, 0.42, 0.24, 0.42, 'warm', 40, 18, 0.055);
        });
      }
      B.mat('timber', WOOD.mid);
      B.beam([-s2 - 0.4, 3.62, 0], [s2 + 0.4, 3.62, 0], 0.26, 0.28, 0.04);
      B.beam([-s2, 3.17, 0], [s2, 3.17, 0], 0.16, 0.18, 0.025);
      for (const s of [-1, 1]) B.beam([s * s2, 2.4, 0], [s * (s2 - 0.75), 3.12, 0], 0.13, 0.15, 0.02);
      P.gable(B, { w: w + 0.7, d: 0.75, y: 3.82, rise: 0.42, over: 0.2, verge: 0.2, mat: 'shingle', hex: '#7c5a44', par: 0.8, seg: 7 });
      for (let i = 0; i < 9; i++) P.flowers(B, ((i - 4) / 4.4) * s2, 3.62, 0.17, 0.34, 0.15, 0.16, i % 2 ? 'pink' : 'warm', 14, 7, 0.055);
      const q = [-1, 1].map(s => light(api, B, at, s * (s2 - 0.62), 3.1, 0.05));
      api.lamp((q[0][0] + q[1][0]) / 2, q[0][1], (q[0][2] + q[1][2]) / 2, 7, 2.6, 1.5, 0.6);
      return { y: 2.72, top: 3.14 };
    },
    root(api, B, w, at, zone) {
      const moon = zone.biome === 'moon';
      const deep = G.world.zoneId === 'jukai';
      const bark = moon ? '#a59db4' : deep ? '#5d5140' : '#6d543a';
      const LEAF = moon ? ['#b9c8ea', '#8fa6d0', '#d8d4f4'] : deep ? ['#4d7a4a', '#33613f', '#6b9a58'] : ['#6f9a3a', '#4c7a2c', '#8db24a'];
      const R = w / 2;
      const H = 3.75;
      const R0 = B.rnd;
      // 中心の弧: 足もとはまっすぐ、上で大きく曲がって向こうへ渡る
      const arc = (s, t) => {
        const a = t * PI * 0.64;
        const c = Math.cos(a);
        return [s * Math.sign(c) * Math.pow(Math.abs(c), 0.62) * R, Math.pow(Math.sin(a), 0.72) * H, 0];
      };
      B.mat('timber', bark, { par: 0.75 });
      B.ms = 0.35;
      for (const s of [-1, 1]) {
        for (let k = 0; k < 4; k++) {
          const ph = (k / 4) * PI * 2 + (s > 0 ? 0.6 : 0);
          const end = 1 - 0.13 * k;
          const pts = [];
          const n = 15;
          for (let i = 0; i <= n; i++) {
            const t = (i / n) * end;
            const c = arc(s, t);
            const g = (0.52 * Math.pow(1 - t, 3) + 0.21) * (1 - 0.35 * t);
            const q = ph + t * 7.5;
            pts.push([c[0] + Math.cos(q) * g, c[1] - 0.35 * Math.pow(1 - t, 8) + Math.sin(q) * g * 0.25 * t, Math.sin(q) * g]);
          }
          B.only(k > 2 ? 1 : 0, () => B.tone(0.82 + 0.1 * k, () => B.tube(pts, t => 0.27 * Math.pow(1 - t, 0.8) + 0.055 - 0.02 * k * t, k > 1 ? 6 : 7)));
        }
        // 地を這う根
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * PI * 1.5 - 0.8 + (s > 0 ? 0 : PI) + 0.3 * R0();
          const L = 0.95 + 0.5 * R0();
          const cx = Math.cos(a);
          const cz = Math.sin(a);
          B.tube([[s * R, 0.55, 0], [s * R + cx * 0.42, 0.24, cz * 0.42], [s * R + cx * L * 0.75, 0.04, cz * L * 0.75], [s * R + cx * L * 1.15, -0.2, cz * L * 1.15]], t => 0.2 - 0.12 * t, 6);
        }
      }
      // 苔と葉、垂れる蔓
      for (let i = 0; i < 9; i++) {
        const x = ((i - 4) / 4) * R * 0.94;
        const y = H * Math.pow(Math.max(0.05, 1 - Math.pow(Math.abs(x / R), 2.6)), 0.5);
        B.leaves(x, y + 0.14, 0, 0.5, 0.2, 0.36, 40, 0.115, LEAF, 0.9);
      }
      B.mid(() => {
        for (let i = 0; i < 11; i++) {
          const x = ((i - 5) / 5) * R * 0.82 + 0.2 * (R0() - 0.5);
          if (Math.abs(x) < 1.35) continue;
          const y = H * Math.pow(1 - Math.pow(Math.abs(x / R), 2.6), 0.5) - 0.1;
          const L = 0.5 + 0.9 * R0();
          const z = 0.25 * (R0() - 0.5);
          for (let j = 0; j < 5; j++) B.leaves(x + 0.05 * Math.sin(j), y - (L * j) / 5, z, 0.09, 0.14, 0.09, 7, 0.075, LEAF, 0.1);
          if (moon || i % 3 === 0) B.bloom(x, y - L, z + 0.06, 0.07, moon ? '#e6e2ff' : '#ffd6e6', 0, 0, 1);
        }
        for (const s of [-1, 1]) B.leaves(s * R, 0.35, 0.35, 0.55, 0.28, 0.4, 34, 0.12, LEAF, 0.6);
      });
      const warm = moon ? ['#d9d2ff', [1.6, 1.5, 2.6]] : ['#ffc878', [2.6, 1.5, 0.62]];
      const q = [-1, 1].map(s => light(api, B, at, s * (R - 0.72), 2.75, 0.16, warm[0], warm[1]));
      api.lamp((q[0][0] + q[1][0]) / 2, q[0][1], (q[0][2] + q[1][2]) / 2, 7, ...warm[1]);
      return { y: 2.85, top: H - 0.1, hex: moon ? '#5b5378' : '#46301c', edge: moon ? '#c9c2e6' : '#a08050', rope: moon ? '#a59db4' : '#5a4a30' };
    },
    stone(api, B, w, at) {
      const R = w / 2;
      B.mat('rubble', '#8f8a9a', { par: 0.55 });
      B.ms = 0.12; // 目地を大きく引き延ばして、積み石ではなく岩の割れ目に見せる
      crag(B, -R - 0.15, -0.5, 0, 1.0, 0.85, 4.4, { lean: 0.05 });
      crag(B, R + 0.2, -0.5, 0.1, 1.05, 0.9, 4.0, { lean: -0.045 });
      crag(B, -R - 0.9, -0.4, 0.7, 0.7, 0.6, 1.9);
      crag(B, R + 1.0, -0.4, 0.6, 0.75, 0.7, 2.3);
      B.at(-R - 1.0, 4.0, 0, 0, () => {
        B.rotZ(-PI / 2 - 0.045);
        crag(B, 0, 0, 0, 0.52, 0.78, w + 2.0, { seg: 6, rows: 7 });
      });
      for (const [x, y, z, h, r, l, c] of [[-R + 0.72, 0, 0.55, 0.95, 0.15, -0.25, '#6fd8ff'], [-R + 0.45, 0, 0.8, 0.55, 0.1, -0.5, '#9a86ff'], [R - 0.6, 0, 0.75, 0.75, 0.13, 0.3, '#9a86ff'], [R + 0.2, 3.9, 0.55, 0.7, 0.12, 0.2, '#6fd8ff'], [-R + 0.1, 3.6, 0.6, 0.5, 0.09, -0.3, '#6fd8ff']])
        B.at(x, y, z, 0, () => {
          B.rotZ(l);
          B.glow('gem', c, 0.8);
          B.lathe([[r * 0.7, -0.15], [r, h * 0.2], [r * 0.9, h * 0.72], [0, h]], 6, { flat: true });
        });
      const q = [-1, 1].map(s => light(api, B, at, s * (R - 0.98), 3.25, 0.42));
      B.mat('metal', '#50535a');
      for (const s of [-1, 1]) B.beam([s * (R - 0.4), 3.3, 0.3], [s * (R - 1.05), 3.3, 0.42], 0.045, 0.045);
      api.lamp((q[0][0] + q[1][0]) / 2, q[0][1], (q[0][2] + q[1][2]) / 2, 7, 2.6, 1.5, 0.62);
      return { y: 3.0, top: 3.75, hex: '#4a3a34' };
    },
    swamp(api, B, w, at) {
      const R = w / 2;
      B.mat('timber', '#7b7059', { par: 0.8 });
      B.ms = 0.4;
      const pole = (x0, z0, x1, z1, h, r) => {
        const pts = [];
        for (let i = 0; i <= 7; i++) {
          const t = i / 7;
          pts.push([x0 + (x1 - x0) * t + 0.12 * Math.sin(t * 7 + x0), -0.4 + (h + 0.4) * t, z0 + (z1 - z0) * t + 0.08 * Math.sin(t * 5 + z0 * 3)]);
        }
        B.tube(pts, t => r * (1 - 0.42 * t), 7);
      };
      for (const s of [-1, 1]) {
        pole(s * (R + 0.35), -0.25, s * (R - 0.25), 0.1, 4.2, 0.2);
        pole(s * (R - 0.15), 0.3, s * (R + 0.35), -0.1, 3.9, 0.16);
        pole(s * (R + 0.9), 0.1, s * (R - 0.1), 0, 2.6, 0.12);
      }
      const bar = (y0, y1, r, z) => {
        const pts = [];
        for (let i = 0; i <= 9; i++) {
          const t = i / 9;
          pts.push([(t * 2 - 1) * (R + 0.75), y0 + (y1 - y0) * t + 0.12 * Math.sin(t * 8), z + 0.06 * Math.sin(t * 6)]);
        }
        B.tube(pts, t => r * (0.8 + 0.4 * Math.sin(t * PI)), 7);
      };
      bar(3.5, 3.7, 0.14, 0.05);
      bar(3.2, 3.05, 0.09, -0.05);
      // 綱の巻き目と、綱に下げた布と葦の束
      B.mat('cloth', '#b7a472');
      for (const s of [-1, 1]) for (let i = 0; i < 4; i++) B.lathe([[0.27, 3.2 + i * 0.09], [0.31, 3.245 + i * 0.09], [0.27, 3.29 + i * 0.09]].map(p => [p[0], p[1]]), 8);
      for (const [x, c, L] of [[-R + 0.75, '#8a7a4a', 0.75], [-1.75, '#6d8f6a', 0.55], [1.8, '#8a7a4a', 0.6], [R - 0.7, '#6d8f6a', 0.8]]) {
        B.mat('cloth', c, { flex: 0.4 });
        B.quad([x - 0.13, 3.2 - L, 0.02], [x + 0.13, 3.2 - L * 0.86, 0.02], [x + 0.15, 3.2, 0.02], [x - 0.15, 3.2, 0.02], null, [0, 0, 1]);
      }
      B.mid(() => {
        for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
          const x = s * (R + 0.2 + 0.7 * (B.rnd() - 0.5));
          const z = 0.55 * (B.rnd() - 0.2);
          B.leaves(x, 0.7, z, 0.06, 0.7, 0.06, 7, 0.28, ['#8b9043', '#6f7a38', '#a8924f'], 0);
        }
      });
      const q = [-1, 1].map(s => light(api, B, at, s * (R - 0.62), 3.05, 0.2, '#ffd890', [2.4, 1.7, 0.6]));
      api.lamp((q[0][0] + q[1][0]) / 2, q[0][1], (q[0][2] + q[1][2]) / 2, 7, 2.4, 1.6, 0.6);
      return { y: 2.72, top: 3.2, hex: '#4f4028', edge: '#8a7a4a', rope: '#b7a472' };
    },
    star(api, B, w, at) {
      const R = w / 2;
      for (const s of [-1, 1]) {
        B.mat('metal', '#7d8b98', { gloss: 0.7, par: 0.35 });
        B.box(s * (R + 0.1), -0.5, 0, 0.95, 1.1, 1.0, 0.08);
        B.beam([s * (R + 0.1), 0.5, 0], [s * (R - 0.12), 3.1, 0], 0.62, 0.72, 0.07);
        B.beam([s * (R - 0.12), 3.05, 0], [s * (R - 1.15), 4.15, 0], 0.55, 0.66, 0.07);
        B.mat('metal', '#5f6973', { gloss: 0.6 });
        B.beam([s * (R + 0.55), 0.4, 0], [s * (R + 0.28), 3.9, 0], 0.16, 0.42, 0.03);
        B.glow('gem', '#46f0e4', 1);
        B.beam([s * (R - 0.23), 0.75, 0.3], [s * (R - 0.42), 2.95, 0.3], 0.05, 0.16);
        B.beam([s * (R - 0.42), 3.0, 0.3], [s * (R - 1.25), 3.86, 0.3], 0.05, 0.16);
      }
      B.mat('metal', '#7d8b98', { gloss: 0.7, par: 0.35 });
      B.beam([-R + 1.0, 4.18, 0], [R - 1.0, 4.18, 0], 0.5, 0.66, 0.07);
      B.mat('metal', '#b98d45', { gloss: 0.7 });
      B.at(0, 4.2, 0.34, 0, () => P.emblem(B, 'star', 0.42));
      const q = at(0, 3.0, 0.8);
      api.lamp(q[0], q[1], q[2], 7, 0.5, 1.7, 1.7, () => 1);
      return { y: 3.25, top: 3.95, hex: '#26323c', edge: '#7d8b98', rope: '#5f6973', mat: 'metal' };
    },
  };

  // 閉じている出口: 口をふさぐもの
  const closed = (B, e, w) => {
    const R = w / 2 - 0.4;
    if (e.to === 'quinsia') {
      // 崩れた街道: 岩と折れた敷石、通せんぼの木組み
      for (let i = 0; i < 9; i++) {
        const x = ((i - 4) / 4) * R;
        B.mat('rubble', i % 2 ? '#b8ab94' : '#a3967f', { par: 0.4 });
        B.ms = 0.4;
        crag(B, x + 0.4 * (B.rnd() - 0.5), -0.35, -0.7 - 0.9 * B.rnd(), 0.6 + 0.35 * B.rnd(), 0.55 + 0.3 * B.rnd(), 0.9 + 1.1 * B.rnd(), { seg: 6, rows: 3, lean: 0.3 * (B.rnd() - 0.5) });
      }
      for (const s of [-1, 1]) {
        B.at(s * R * 0.48, 0, 0.35, s * 0.1, () => {
          B.mat('timber', WOOD.light);
          for (const q of [-1, 1]) {
            B.beam([q * 0.75, -0.05, 0.28], [q * 0.75, 1.0, -0.02], 0.09, 0.09, 0.01);
            B.beam([q * 0.75, -0.05, -0.32], [q * 0.75, 1.0, 0.02], 0.09, 0.09, 0.01);
          }
          B.mat('plank', '#d8b04a');
          B.box(0, 0.78, 0.03, 1.8, 0.2, 0.05, 0.01, 'x');
          B.mat('plank', '#c9573a');
          B.box(0, 0.44, 0.13, 1.8, 0.17, 0.05, 0.01, 'x');
        });
      }
      return;
    }
    // 森の主の気配: 黒い茨が口を編みふさぐ
    B.mat('timber', '#3a2b3f', { par: 0 });
    B.ms = 0.5;
    for (let i = 0; i < 9; i++) {
      const s = i % 2 ? 1 : -1;
      const y0 = -0.3 + 0.2 * B.rnd();
      const y1 = 0.6 + 2.2 * B.rnd();
      const x0 = -s * R * (0.55 + 0.5 * B.rnd());
      const x1 = s * R * (0.7 + 0.35 * B.rnd());
      const pts = [];
      for (let j = 0; j <= 9; j++) {
        const t = j / 9;
        pts.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + Math.sin(t * PI) * (0.6 + 0.7 * B.rnd() * 0.4), -0.5 + 0.35 * Math.sin(t * 6 + i)]);
      }
      B.tube(pts, t => 0.15 * (1 - 0.7 * t), 6);
      B.mid(() => {
        for (let j = 1; j < 9; j++) {
          const p = pts[j];
          B.tube([p, [p[0] + 0.08 * s, p[1] + 0.2, p[2] + 0.1]], 0.04, 4, 0.004);
        }
      });
      B.keep(() => {
        B.glow('gem', '#a060ff', 0.7);
        const p = pts[4 + (i % 3)];
        B.lathe([[0, p[1] - 0.09], [0.06, p[1]], [0, p[1] + 0.09]].map(v => [v[0], v[1]]), 5);
      });
    }
  };

  // 行き先と土地から門の形を決める
  const styleOf = (zone, zid, e) => {
    if (zone.town) return zid === 'alba_town' ? 'alba' : 'arch';
    if (e.to === 'alba_town') return 'alba';
    if (e.to === 'ruins' || zid === 'ruins') return 'star';
    if (e.to === 'numano' || zid === 'numano') return 'swamp';
    if (e.to === 'brenzal_town' && zid === 'hane_forest') return 'root';
    if (zone.biome === 'cave') return 'stone';
    return 'root';
  };
  const ARCH = {
    brenzal_town: { y: 2.62, top: 3.1, hex: '#3a3f4a', edge: '#b98d45' },
    terce_town: { y: 2.62, top: 3.1, hex: '#54331f' },
    quinsia: { y: 2.62, top: 3.1, hex: '#24527a', edge: '#e6dcc4' },
  };
  // 名札の画面での四角 [左, 上, 右, 下]。到着の題字(ui.js)が、重ならない所を探すのに使う
  const plates = [];
  const FAR = 22; // これより遠い名札は小さくて読めないので、数えない(m)
  X.plateRects = out => {
    const C = X.camera;
    const m = C.viewProj;
    const now = performance.now();
    for (const q of plates) {
      if ((C.pos[0] - q.gate.x) * q.gate.dx + (C.pos[2] - q.gate.z) * q.gate.dz > 1.4) continue; // カメラが外にいて、門ごと消えている(口のすぐ外なら、じきに現れるので数えておく)
      if (Math.hypot(C.pos[0] - q.x, C.pos[2] - q.z) > FAR) continue;
      let x0 = 1e9;
      let y0 = 1e9;
      let x1 = -1e9;
      let y1 = -1e9;
      for (let i = 0; i < 4; i++) {
        const a = i & 1 ? q.w : -q.w;
        const x = q.x + q.ax * a;
        const y = q.y + (i & 2 ? q.h : -q.h);
        const z = q.z + q.az * a;
        const w = m[3] * x + m[7] * y + m[11] * z + m[15];
        if (w < 0.3) continue;
        const sx = (((m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * 0.5 + 0.5) * C.w;
        const sy = (0.5 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * 0.5) * C.h;
        x0 = Math.min(x0, sx);
        x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy);
        y1 = Math.max(y1, sy);
      }
      // 見回している間は、すぐ先(0.25秒)に来る所までふくめる
      const was = q.was;
      const s = was ? (now - was[4]) / 1000 : 0;
      const go = i => (s > 0.004 && s < 0.2 ? Math.max(-90, Math.min(90, (([x0, y0, x1, y1][i] - was[i]) / s) * 0.25)) : 0);
      const r = [x0 + Math.min(0, go(0)), y0 + Math.min(0, go(1)), x1 + Math.max(0, go(2)), y1 + Math.max(0, go(3))];
      r.plate = [x0, y0, x1, y1];
      q.was = [x0, y0, x1, y1, now];
      if (r[2] > 0 && r[0] < C.w && r[3] > 0 && r[1] < C.h) out.push(r);
    }
    return out;
  };
  PR.site((zone, api) => {
    const g = G.world.S;
    const zid = G.world.zoneId;
    plates.length = 0;
    for (const e of zone.exits || []) {
      const dx = e.x <= 0 && e.h >= e.w ? -1 : e.x + e.w >= g.tw && e.h >= e.w ? 1 : 0;
      const dz = dx ? 0 : e.y <= 0 ? -1 : 1;
      if (G.world.tile(e.x + (dx ? 0 : 1), e.y + (dx ? 1 : 0)) === 'M') continue;
      // 門の面は出口のマスの外寄り。柱は隣の塞がったマスに立つ
      const x = (e.x + e.w / 2) * T + dx * 0.35;
      const z = (e.y + e.h / 2) * T + dz * 0.35;
      const w = (dx ? e.h : e.w) * T + 1.15;
      const y = W.heightAt(x, z);
      const yaw = Math.atan2(-dx, -dz);
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const plane = { x: x + dx * 0.4, z: z + dz * 0.4, dx, dz };
      const st = styleOf(zone, zid, e);
      const B = api.cluster('gate-' + st, e.x * 5 + e.y + 3);
      B.groundY = y;
      B.gate = plane;
      const at = (a, b, d) => [x + a * c + d * s, y + b, z - a * s + d * c];
      let q;
      B.at(x, y, z, yaw, () => {
        const open = !e.cond || (G.quests.conds[e.cond] ? !!G.quests.conds[e.cond]() : true);
        // 同じ行き先の渦や扉がすぐ手前に立つ口(月の門)には、門も名札も重ねない。閉じている間の茨だけ
        if ((zone.props || []).some(p => p.type === 'portal' && p.to === e.to)) {
          if (!open) closed(B, e, w);
          return;
        }
        q = st === 'arch' ? { ...ARCH[zid], w: 2.1 } : GATES[st](api, B, w, at, zone);
        B.at(0, 0, st === 'arch' ? 0.1 : 0.12, 0, () => plate(B, e.to, q.y, q));
        const wide = q.w || 2.3;
        plates.push({ x, y: y + q.y, z, ax: c, az: -s, w: wide / 2 + 0.12, h: wide / 8 + 0.12, gate: plane });
        if (!open) closed(B, e, w);
      });
      if (st !== 'arch') {
        for (const k of [-1, 1]) {
          const p = at((k * w) / 2, 0, 0);
          W.occlude(p[0], p[2], 1.4, 0.5);
          W.thin(p[0], p[2], 1.1, 0.8);
        }
      } else for (const b of api.list) if (/gate[WENS]$/.test(b.name || '') && b.count && Math.hypot(b.pos[0] - x, b.pos[2] - z) < 8) b.gate = plane;
    }
  });
})();
