'use strict';
// ASTRAVEIL フル3D: 街の設計。拠点ごとに建て方・色・暮らしの道具を変える。
//  アルバ=木組みと花の開拓村 / ブレンザール=石積みと鍛冶と魔術灯 / テルツェ=段破風と布屋根の商都
//  クインシア=白壁と青い扉の港町 / ルナリア=白木・丸窓・提灯の月兎の郷
// 歩けるタイルには物を置かない。建物は壁タイルの内側へ下げ、空いた縁に縁台や鉢を並べる。頭上に張り出すのは 2.3m より上だけ。
(() => {
  const X = G.gfx;
  const W = X.world;
  const N = X.noise;
  const P = X.props.parts;
  const { WOOD, STONE } = P;
  const TM = 1.6;
  const PI = Math.PI;
  const lerp = (a, b, t) => a + (b - a) * t;

  // ======== 家の骨組み ========
  const openings = (list, y0) => (list || []).map(q => ({
    x: q.x || 0,
    y: y0 + (q.y || 0),
    w: q.w,
    h: q.h,
    arch: q.arch,
    round: q.round,
    dp: q.dp,
    fill: (B, o, D) => {
      if (q.t === 'door') P.door(B, q.w, q.h, { ...q, dp: D });
      else if (q.t === 'win') P.window(B, q.w, q.h, { ...q, dp: D });
      else if (q.fill) q.fill(B, q, D);
    },
  }));
  // 木組み: 柱・胴差・筋交い。開口は避ける
  const framing = (B, w, y0, y1, list, hex, o = {}) => {
    const hw = w / 2;
    const xs = [-hw + 0.07, hw - 0.07];
    for (const q of list || []) {
      const e = q.w / 2 + 0.2;
      for (const s of [-1, 1]) {
        const x = (q.x || 0) + s * e;
        if (Math.abs(x) < hw - 0.35 && !xs.some(v => Math.abs(v - x) < 0.32) && !(list || []).some(r => r !== q && Math.abs(x - (r.x || 0)) < r.w / 2 + 0.1)) xs.push(x);
      }
    }
    xs.sort((a, b) => a - b);
    const fill = [];
    for (let i = 0; i < xs.length - 1; i++) {
      const g = xs[i + 1] - xs[i];
      const mid = (xs[i] + xs[i + 1]) / 2;
      const free = !(list || []).some(q => Math.abs(mid - (q.x || 0)) < q.w / 2 + 0.05);
      if (free && g > 1.5) fill.push(mid);
    }
    xs.push(...fill);
    xs.sort((a, b) => a - b);
    B.mat('timber', hex);
    for (const x of xs) B.box(x, y0, 0.03, Math.abs(x) > hw - 0.1 ? 0.2 : 0.14, y1 - y0, 0.1, 0.014);
    B.box(0, y0 - 0.02, 0.035, w + 0.06, 0.17, 0.12, 0.014);
    B.box(0, y1 - 0.18, 0.04, w + 0.06, 0.2, 0.14, 0.014);
    if (o.brace === false) return;
    for (let i = 0; i < xs.length - 1; i++) {
      const mid = (xs[i] + xs[i + 1]) / 2;
      const g = xs[i + 1] - xs[i];
      const free = !(list || []).some(q => Math.abs(mid - (q.x || 0)) < q.w / 2 + 0.05);
      if (!free || g < 0.5) continue;
      const s = (i + (o.flip || 0)) % 2 ? 1 : -1;
      B.beam([mid - (s * g) / 2, y0 + 0.12, 0.022], [mid + (s * g) / 2, y1 - 0.16, 0.022], 0.075, 0.13, 0.012);
    }
  };
  // 四方の壁を張る。o: 上の各コメント参照
  const house = (B, o) => {
    const { w, d } = o;
    const h1 = o.h1 || 2.6;
    const h2 = o.h2 || 0;
    const j = o.jetty || 0;
    const f0 = o.floor === undefined ? 0.28 : o.floor;
    const base = o.base || { mat: 'rubble', hex: STONE.warm };
    const roof = o.roof || {};
    const turn = !!o.turn; // 棟が前後に走る(正面が破風)
    const rh = roof.rise === undefined ? 2 : roof.rise;
    const yTop = f0 + h1 + h2;
    const sides = [
      ['front', 0, w, d / 2, turn],
      ['right', PI / 2, d, w / 2, !turn],
      ['back', PI, w, d / 2, turn],
      ['left', -PI / 2, d, w / 2, !turn],
    ];
    // 基礎
    if (base.mat) {
      B.mat(base.mat, base.hex, { par: base.par === undefined ? 0.6 : base.par });
      for (const [nm, yaw, L, D] of sides) {
        B.at(0, 0, 0, yaw, () => {
          const door = (o[nm] || []).filter(q => q.t === 'door' || q.gap);
          let x0 = -L / 2 - 0.1;
          const seg = (a, b) => {
            if (b - a > 0.05) B.box((a + b) / 2, -0.5, D + 0.0, b - a, 0.5 + f0 + (base.h || 0.16), 0.24, 0.035, 'x');
          };
          for (const q of door.sort((a, b) => a.x - b.x)) {
            seg(x0, (q.x || 0) - q.w / 2 - 0.14);
            x0 = (q.x || 0) + q.w / 2 + 0.14;
          }
          seg(x0, L / 2 + 0.1);
        });
      }
    }
    for (const [nm, yaw, L, D, gab] of sides) {
      const g1 = o.wall1;
      B.at(0, 0, 0, yaw, () => {
        B.move(0, 0, D);
        B.mat(g1.mat, g1.hex, { par: g1.par || 0 });
        const top = gab && roof.type !== 'hip' && !h2 && roof.type !== 'none' ? x => yTop + rh * (1 - Math.abs(x) / (L / 2)) : null;
        const l1 = openings(o[nm], f0);
        P.wall(B, -L / 2, L / 2, f0 - 0.3, f0 + h1, l1, top, o.dp);
        if (o.frame1) framing(B, L, f0 + 0.1, f0 + h1, o[nm], o.frame1, { flip: yaw ? 1 : 0, brace: o.brace1 });
      });
      if (!h2) continue;
      const g2 = o.wall2 || g1;
      const L2 = L + j * 2;
      B.at(0, 0, 0, yaw, () => {
        B.move(0, 0, D + j);
        B.mat(g2.mat, g2.hex, { par: g2.par || 0 });
        const top = gab && roof.type !== 'hip' && roof.type !== 'none' ? x => yTop + rh * (1 - Math.abs(x) / (L2 / 2)) : null;
        const l2 = openings(o[nm + '2'], f0 + h1);
        P.wall(B, -L2 / 2, L2 / 2, f0 + h1, yTop, l2, top, o.dp);
        if (o.frame2) framing(B, L2, f0 + h1, yTop, o[nm + '2'], o.frame2, { flip: yaw ? 0 : 1 });
        if (j > 0) {
          // 張り出しの下: 根太の木口が並ぶ
          B.mat('timber', o.frame2 || WOOD.dark);
          B.quad([-L2 / 2, f0 + h1, 0], [L2 / 2, f0 + h1, 0], [L2 / 2, f0 + h1, -j - 0.02], [-L2 / 2, f0 + h1, -j - 0.02], null, [0, -1, 0]);
          const n = Math.round(L2 / 0.5);
          B.mid(() => {
            for (let i = 0; i <= n; i++) B.box(lerp(-L2 / 2 + 0.08, L2 / 2 - 0.08, i / n), f0 + h1 - 0.17, -j / 2 + 0.05, 0.12, 0.17, j + 0.12, 0.012, 'z');
          });
        }
        if (top && o.frame2) {
          // 破風の木組み
          B.mat('timber', o.frame2);
          B.box(0, yTop, 0.035, 0.15, rh - 0.12, 0.09, 0.012);
          for (const s of [-1, 1]) B.beam([s * L2 * 0.26, yTop, 0.03], [s * 0.05, yTop + rh * 0.46, 0.03], 0.075, 0.12, 0.012);
        }
      });
    }
    if (roof.type === 'none') return { yTop };
    const rw = (turn ? d : w) + j * 2;
    const rd = (turn ? w : d) + j * 2;
    let r;
    B.at(0, 0, 0, turn ? PI / 2 : 0, () => {
      r = (roof.type === 'hip' ? P.hip : P.gable)(B, { barge: o.frame2 || o.frame1 || WOOD.dark, ...roof, w: rw, d: rd, y: yTop, rise: rh });
    });
    return { yTop, yr: r.yr };
  };

  // ======== 置き場所の決まり ========
  // 建物の区画: 左上タイルと大きさ、正面の向き。fn の中では原点=区画の中心、+Z=正面
  const lot = (api, name, tx, ty, tw, th, yaw, fn, seed = 1) => {
    const cx = (tx + tw / 2) * TM;
    const cz = (ty + th / 2) * TM;
    const y = W.heightAt(cx, cz);
    const B = api.cluster(name, seed);
    B.groundY = y;
    const wd = Math.abs(Math.sin(yaw)) > 0.5 ? [th * TM, tw * TM] : [tw * TM, th * TM];
    // 灯りや煙を、区画の座標で置けるようにする
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const wp = (x, yy, z) => [cx + x * c + z * s, y + yy, cz - x * s + z * c];
    const L = {
      B, w: wd[0], d: wd[1], wp,
      lamp(x, yy, z, rad = 6.5, col = [2.6, 1.45, 0.6], halo = 0.5) {
        const p = wp(x, yy, z);
        api.lamp(p[0], p[1], p[2], rad, col[0], col[1], col[2]);
        if (halo) api.halo(p[0], p[1], p[2], halo, col[0] * 0.55, col[1] * 0.55, col[2] * 0.55, 0.55);
      },
      smoke(x, yy, z, n, size, tint, a) {
        const p = wp(x, yy, z);
        api.smoke(p[0], p[1], p[2], n, size, tint, a);
      },
    };
    B.at(cx, y, cz, yaw, () => fn(L));
    // 窓と戸口からもれる灯り。夜、家の前の地面が温かく照らされる
    for (const k of [-0.27, 0.27]) {
      const p = wp(k * wd[0], 1.7, wd[1] / 2 + 0.9);
      api.lamp(p[0], p[1], p[2], 6, 1.7, 0.92, 0.36);
    }
    for (let j = 0; j < th; j++) {
      for (let i = 0; i < tw; i++) {
        W.occlude((tx + i + 0.5) * TM, (ty + j + 0.5) * TM, 1.6, 0.35);
        W.thin((tx + i + 0.5) * TM, (ty + j + 0.5) * TM, 1.0, 0.95);
      }
    }
    return L;
  };
  // 縁のタイル(歩けない所)に物を置く
  const spot = (api, B, x, z, yaw, fn, r = 0.6) => {
    B.at(x, W.heightAt(x, z), z, yaw, () => fn(B));
    if (r) {
      W.occlude(x, z, r * 1.6, 0.5);
      W.thin(x, z, r, 0.95);
    }
  };
  const lampAt = (api, B, x, z, yaw, style, o = {}) => {
    let q;
    spot(api, B, x, z, yaw, () => {
      q = P.lampPost(B, style, o);
    }, 0.4);
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const col = o.col || (style === 'arcane' ? [0.8, 1.7, 3.0] : style === 'moon' ? [2.4, 1.7, 1.0] : [2.6, 1.5, 0.65]);
    const px = x + q[0] * c + q[2] * s;
    const pz = z - q[0] * s + q[2] * c;
    const y = W.heightAt(x, z) + q[1];
    api.lamp(px, y, pz, 7.5, col[0], col[1], col[2]);
    api.halo(px, y, pz, 0.55, col[0] * 0.5, col[1] * 0.5, col[2] * 0.5, 0.6);
  };

  // ======================================================================
  // アルバ: 木組みと花の開拓村
  // ======================================================================
  const alba = {};
  alba.guild = L => {
    const { B } = L;
    const fr = '#7a5539';
    const win = (x, o) => ({ t: 'win', x, y: 0.85, w: 0.78, h: 0.95, frame: fr, shutter: '#3d8790', box: 'warm', ...o });
    B.save(() => {
      B.move(0, 0, -0.72);
      house(B, {
        w: 6.9, d: 3.0, h1: 2.5, h2: 1.75, jetty: 0.2, floor: 0.34,
        base: { mat: 'rubble', hex: '#a39580', h: 0.3 },
        wall1: { mat: 'plaster', hex: '#e6d3ae' }, wall2: { mat: 'plaster', hex: '#efe0c0' },
        frame1: fr, frame2: fr,
        front: [win(-2.45), { t: 'door', x: 0, w: 1.5, h: 2.05, double: true, color: '#3f7d88', frame: fr, arch: 0.5 }, win(2.45)],
        right: [win(0, { box: 'pink' })], left: [win(0, { box: 'pink' })], back: [win(-1.8), win(1.8)],
        front2: [win(-2.5, { y: 0.5, h: 0.85, box: 'pink' }), win(2.5, { y: 0.5, h: 0.85, box: 'pink' })],
        right2: [win(0, { y: 0.5, h: 0.85, box: 0 })], left2: [win(0, { y: 0.5, h: 0.85, box: 0 })], back2: [win(0, { y: 0.5, h: 0.85, box: 0 })],
        roof: { mat: 'shingle', hex: '#5d7f8c', rise: 2.0, over: 0.5, verge: 0.5, flare: 0.16, sag: 0.06, par: 0.75 },
      });
    });
    // 玄関の上に張り出す破風: 大きな紋章
    B.at(0, 0, 0.62, 0, () => {
      const y = 2.95;
      const top = x => y + 1.15 + 1.25 * (1 - Math.abs(x) / 1.55);
      B.mat('plaster', '#efe0c0');
      B.at(0, 0, 0.98, 0, () => P.wall(B, -1.55, 1.55, y, y + 1.15, [], top));
      for (const s of [-1, 1]) B.at(s * 1.55, 0, 0.1, (s * PI) / 2, () => P.wall(B, -0.9, 0.9, y, y + 1.15, []));
      B.mat('plank', fr);
      B.quad([-1.55, y, 0.98], [1.55, y, 0.98], [1.55, y, -0.8], [-1.55, y, -0.8], null, [0, -1, 0]);
      B.mat('timber', fr);
      for (const s of [-1, 1]) {
        B.box(s * 1.42, 0.28, 0.98, 0.2, y - 0.2, 0.2, 0.03);
        B.beam([s * 1.42, y - 0.62, 0.98], [s * 0.82, y - 0.05, 0.98], 0.12, 0.14, 0.02);
        B.box(s * 1.49, y, 1.0, 0.16, 1.15, 0.12, 0.014);
        B.beam([s * 1.42, y - 0.5, 0.98], [s * 1.42, y - 0.02, 0.3], 0.11, 0.12, 0.02);
        B.mat('ashlar', STONE.warm);
        B.box(s * 1.42, -0.1, 0.98, 0.36, 0.42, 0.36, 0.04);
        B.mat('timber', fr);
      }
      B.box(0, y - 0.1, 0.99, 3.3, 0.24, 0.2, 0.025);
      B.box(0, y + 1.05, 1.0, 3.2, 0.16, 0.14, 0.014);
      B.at(0, 0, 0.05, PI / 2, () => P.gable(B, { w: 1.86, d: 3.1, y: y + 1.15, rise: 1.25, over: 0.42, verge: 0.36, mat: 'shingle', hex: '#5d7f8c', flare: 0.1, par: 0.6, barge: fr, seg: 4 }));
      // 盾と剣の大紋章
      B.at(0, y + 0.86, 1.1, 0, () => P.emblem(B, 'guild', 0.92));
    });
    P.board(B, 0, 2.62, 1.76, 1.9, 0.42, 'guild', '#34707a');
    // 石段と縁台
    B.mat('ashlar', '#b3a68e', { par: 0.5 });
    B.box(0, -0.2, 1.15, 3.5, 0.34, 1.35, 0.04, 'x');
    B.box(0, -0.2, 1.98, 3.0, 0.24, 0.5, 0.04, 'x');
    // 旗
    P.banner(B, -1.98, 2.55, 1.24, 0.62, 1.75, '#2b7f8a', 'star');
    P.banner(B, 1.98, 2.55, 1.24, 0.62, 1.75, '#2b7f8a', 'star');
    // 武器立て・樽・依頼の貼り紙
    B.at(2.75, 0, 1.55, 0, () => {
      B.mat('timber', WOOD.mid);
      for (const s of [-1, 1]) B.box(s * 0.62, 0, 0, 0.09, 0.95, 0.09, 0.012);
      B.box(0, 0.78, 0, 1.3, 0.07, 0.14, 0.012);
      B.box(0, 0.2, 0.05, 1.3, 0.07, 0.2, 0.012);
      for (let i = 0; i < 4; i++) {
        const x = -0.42 + i * 0.28;
        if (i % 2) {
          B.mat('timber', WOOD.light);
          B.beam([x, 0.05, 0.12], [x + 0.04, 1.95, -0.06], 0.035, 0.035);
          B.mat('metal', '#c3cad2');
          B.at(x + 0.04, 1.92, -0.06, 0, () => B.lathe([[0.02, 0], [0.055, 0.08], [0, 0.34]], 4, { flat: true }));
        } else {
          B.mat('metal', '#c3cad2');
          B.at(x, 1.32, 0.02, 0, () => {
            B.rotZ(PI);
            B.rotX(0.06);
            B.extrude(P.shapes.sword(1.15), 0.03);
          });
        }
      }
    });
    P.barrel(B, -2.72, 1.72, 0.86, 0.3);
    P.barrel(B, -3.3, 1.56, 0.78, 0.28);
    P.pot(B, -2.15, 1.98, 0.17, '#a85c3c', 'sun');
    P.pot(B, 2.0, 2.0, 0.17, '#a85c3c', 'warm');
    P.chimney(B, 2.55, -1.3, 4.4, 7.2, 0.62, { hex: '#a39580' });
    P.woodpile(B, -3.62, -0.6, 1.7, 0.95, -PI / 2);
    L.smoke(2.55, 7.55, -1.3);
    P.lantern(B, -1.02, 2.62, 1.86, 1.05);
    P.lantern(B, 1.02, 2.62, 1.86, 1.05);
    L.lamp(0, 2.2, 2.2, 7.5);
  };
  alba.shop = L => {
    const { B } = L;
    const fr = '#80583a';
    const win = (x, o) => ({ t: 'win', x, y: 0.85, w: 0.76, h: 0.95, frame: fr, shutter: '#a8442e', box: 'sun', ...o });
    B.save(() => {
      B.move(0, 0, -0.6);
      house(B, {
        w: 6.6, d: 3.1, h1: 2.6, floor: 0.24,
        base: { mat: 'rubble', hex: '#a39580', h: 0.36 },
        wall1: { mat: 'plaster', hex: '#edd9b0' }, frame1: fr,
        front: [
          { x: -1.25, y: 0.62, w: 2.7, h: 1.55, dp: 0.7, fill: shopWindow(['potion', 'bread', 'cloth']) },
          { t: 'door', x: 1.35, w: 1.0, h: 2.05, color: '#a84a30', frame: fr, glass: true },
          win(2.62, { w: 0.62, box: 0 }),
        ],
        right: [win(0)], left: [win(0)], back: [win(-1.6), win(1.6)],
        roof: { mat: 'shingle', hex: '#a4593a', rise: 2.35, over: 0.6, verge: 0.5, flare: 0.2, sag: 0.09, par: 0.7 },
      });
      // 屋根窓
      dormer(B, -2.35, 3.7, 0.5, fr, '#a4593a', '#edd9b0');
      dormer(B, 1.5, 3.55, 0.72, fr, '#a4593a', '#edd9b0');
    });
    P.awning(B, -1.25, 2.62, 1.02, 3.2, 1.2, 0.42, ['#c8452e', '#f3e6c8'], { stripes: 9 });
    P.roofSign(B, -1.25, 3.2, 1.28, 'shop', { text: 'shop', w: 2.1, h: 1.05, hex: '#7a2f22', roof: '#a4593a' });
    P.hangSign(B, 3.32, 2.55, 0.55, PI / 2, 'shop', { L: 0.55, r: 0.34 });
    // 店先
    P.crate(B, -2.35, 1.72, 0.62, { goods: 'apple', yaw: 0.06 });
    P.crate(B, -1.62, 1.74, 0.56, { goods: 'cabbage', yaw: -0.05 });
    P.basket(B, -0.92, 1.78, 0.27, 'orange');
    P.sack(B, -0.3, 1.66, 0.34);
    P.sack(B, 0.28, 1.76, 0.29, '#c2ad84');
    P.barrel(B, 2.5, 1.6, 0.84, 0.3, { hex: '#7c5838' });
    B.at(2.5, 0.84, 1.6, 0, () => P.goods(B, 'apple', 0.2, 0.2));
    P.pot(B, 3.1, 1.75, 0.2, '#a85c3c', 'pink');
    P.jar(B, 2.02, 1.86, 0.5, '#8f5a3c');
    P.wheel(B, -3.52, 0.5, 0.35, 0.5, -PI / 2, 0.16);
    P.chimney(B, -2.2, -1.2, 3.4, 6.1, 0.58, { hex: '#a39580' });
    L.smoke(-2.2, 6.45, -1.2, 6, 0.36);
    P.lantern(B, 0.72, 2.5, 1.25, 1);
    L.lamp(0.4, 2.1, 1.8, 7);
  };
  // 奥に棚の見える売り台つきの窓
  const shopWindow = goods => (B, q, D) => {
    const w = q.w;
    const h = q.h;
    B.mat('plank', '#6b4d36');
    B.quad([-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0], null, [0, 0, 1]);
    B.mat('plank', WOOD.light);
    B.box(0, h * 0.5, 0.17, w, 0.045, 0.32, 0, 'x');
    B.box(0, -0.06, D / 2 + 0.12, w + 0.16, 0.08, D + 0.36, 0.015, 'x');
    goods.forEach((g, i) => {
      const x = lerp(-w / 2, w / 2, (i + 0.5) / goods.length);
      B.mid(() => B.at(x, h * 0.5 + 0.045, 0.17, 0, () => P.goods(B, g === 'bread' ? 'book' : 'potion', (w / goods.length) * 0.42, 0.1)));
      B.at(x, 0.02, D * 0.72, 0, () => P.goods(B, g, (w / goods.length) * 0.4, 0.2));
    });
    B.mat('timber', WOOD.dark);
    for (const s of [-1, 1]) B.box(s * (w / 2 + 0.02), -0.05, D + 0.02, 0.12, h + 0.12, 0.1, 0.014);
    B.box(0, h, D + 0.03, w + 0.3, 0.14, 0.12, 0.014);
  };
  const dormer = (B, x, y, z, fr, roofHex, wallHex, o = {}) => {
    B.at(x, y, z, 0, () => {
      const w = o.w || 1.1;
      B.mat('plaster', wallHex);
      B.at(0, 0, 0.55, 0, () => P.wall(B, -w / 2, w / 2, -0.4, 0.55, [{ x: 0, y: -0.12, w: 0.56, h: 0.6, fill: (b, q, D) => P.window(b, 0.56, 0.6, { frame: fr, dp: D, ny: 1 }) }], v => 0.55 + 0.5 * (1 - Math.abs(v) / (w / 2)), 0.1));
      for (const s of [-1, 1]) B.at((s * w) / 2, 0, -0.1, (s * PI) / 2, () => {
        B.mat('plaster', wallHex);
        P.wall(B, -0.65, 0.65, -0.6, 0.55);
      });
      B.at(0, 0, -0.1, PI / 2, () => P.gable(B, { w: 1.3, d: w, y: 0.55, rise: 0.5, over: 0.2, verge: 0.22, mat: o.mat || 'shingle', hex: roofHex, par: 0.6, barge: fr, seg: 3 }));
    });
  };
  // 宿は北の通りに面する。女将は東側に立つので、東の妻側にも戸口と看板
  alba.inn = L => {
    const { B } = L;
    const fr = '#7a5638';
    const win = (x, o) => ({ t: 'win', x, y: 0.8, w: 0.8, h: 0.95, frame: fr, shutter: '#4d7a45', box: 'pink', ...o });
    B.save(() => {
      B.move(-0.3, 0, -0.35);
      house(B, {
        w: 6.4, d: 3.4, h1: 2.45, floor: 0.26,
        base: { mat: 'rubble', hex: '#a8977c', h: 0.5 },
        wall1: { mat: 'plaster', hex: '#f0dcb4' }, frame1: fr,
        front: [win(-2.35), win(-0.95), { t: 'door', x: 0.55, w: 1.08, h: 1.98, color: '#4d6f3c', frame: fr, arch: 0.42 }, win(2.2)],
        left: [{ t: 'door', x: -0.55, w: 1.0, h: 1.95, color: '#4d6f3c', frame: fr, arch: 0.4 }, win(0.85, { w: 0.62 })],
        right: [win(0)], back: [win(-1.9), win(0), win(1.9)],
        roof: { mat: 'thatch', hex: '#b3925f', rise: 2.75, over: 0.72, verge: 0.55, flare: 0.1, belly: 0.16, sag: 0.1, par: 0.25 },
      });
      eyebrow(B, -1.6, 3.66, 1.12, fr);
      eyebrow(B, 1.0, 3.66, 1.12, fr);
    });
    // 大きな炉の煙突
    P.chimney(B, 2.72, -0.35, 0, 6.2, 0.95, { hex: '#a8977c' });
    L.smoke(2.72, 6.6, -0.35, 9, 0.52);
    P.roofSign(B, 0.25, 3.3, 1.62, 'inn', { text: 'inn', w: 2.0, h: 1.0, hex: '#355a3a', roof: '#8d7350' });
    B.at(-3.42, 0, 0.05, -PI / 2, () => P.hangSign(B, 0.25, 2.62, 0.05, 0, 'inn', { L: 0.6, r: 0.36 }));
    // 縁台・薪・鉢
    P.bench(B, -1.75, 1.78, 1.5);
    P.barrel(B, -2.95, 1.75, 0.84, 0.3);
    P.pot(B, -0.62, 1.86, 0.18, '#b5653f', 'warm');
    P.pot(B, 1.3, 1.86, 0.18, '#b5653f', 'pink');
    P.woodpile(B, 2.6, 1.72, 1.5, 0.9);
    P.lantern(B, -0.42, 2.3, 1.52, 1.05);
    L.lamp(0.2, 2.0, 1.9, 7.5);
    L.lamp(-3.6, 2.0, 0.5, 5.5);
  };
  // 茅の軒を持ち上げた丸い屋根窓
  const eyebrow = (B, x, y, z, fr) => {
    B.at(x, y, z, 0, () => {
      B.mat('plaster', '#f0dcb4');
      B.at(0, -0.3, 0.42, 0, () => P.wall(B, -0.62, 0.62, 0, 0.62, [{ x: 0, y: 0.1, w: 0.62, h: 0.5, fill: (b, q, D) => P.window(b, 0.62, 0.5, { frame: fr, dp: D, ny: 1 }) }], null, 0.08));
      B.mat('thatch', '#b3925f');
      const n = 8;
      const pt = (i, k) => {
        const t = (i / n) * PI;
        const c = Math.cos(t);
        return [-c * 0.98, 0.28 + Math.pow(Math.sin(t), 0.8) * 0.42 - (1 - Math.sin(t)) * 0.42, k ? 0.72 : -0.7];
      };
      for (let i = 0; i < n; i++) {
        const a = pt(i, 0);
        const b = pt(i + 1, 0);
        const c = pt(i + 1, 1);
        const d = pt(i, 1);
        B.quad(a, b, c, d, [i * 0.25, 0, i * 0.25 + 0.25, 0, i * 0.25 + 0.25, 1.4, i * 0.25, 1.4]);
        B.tone(0.7, () => B.quad(d, c, [c[0] * 0.86, c[1] - 0.16, c[2]], [d[0] * 0.86, d[1] - 0.16, d[2]]));
      }
    });
  };

  const DYE = ['#e9e2d0', '#5a86a8', '#c96a4a', '#d9b45a', '#e9e2d0', '#6d8f5a'];
  const albaTown = (zone, api) => {
    lot(api, 'alba-guild', 3, 3, 5, 3, 0, alba.guild, 1);
    lot(api, 'alba-shop', 16, 3, 5, 3, 0, alba.shop, 2);
    lot(api, 'alba-inn', 3, 11, 5, 3, PI, alba.inn, 3);
    // 村を囲む木の柵(縁のタイルの内側ぎりぎり)
    const T = TM;
    const in0 = 0.93 * T;
    const n1 = 24.07 * T - T;
    const runs = [
      [[in0, 7.6 * T], [in0, in0], [12 * T - 0.2, in0]],
      [[13 * T + 0.2, in0], [n1, in0], [n1, 6.2 * T]],
      [[n1, 10.8 * T], [n1, 15.07 * T], [13 * T + 0.2, 15.07 * T]],
      [[12 * T - 0.2, 15.07 * T], [in0, 15.07 * T], [in0, 9.4 * T]],
    ];
    runs.forEach((r, i) => {
      const F = api.cluster('alba-fence' + i, 20 + i);
      P.fence(F, r, (x, z) => W.heightAt(x, z), 'rail', '#8b7a62');
    });
    // 縁の置物: 荷車・干し物・街灯・花
    const S = api.cluster('alba-yard', 9);
    lampAt(api, S, 11.6 * T, 0.55 * T, 0, 'wood');
    lampAt(api, S, 0.55 * T, 9.3 * T, PI / 2, 'wood');
    lampAt(api, S, 23.45 * T, 11.6 * T, -PI / 2, 'wood');
    lampAt(api, S, 11.6 * T, 15.45 * T, PI, 'wood');
    spot(api, S, 8.6 * T, 0.45 * T, 0.1, B => P.laundry(B, 3.2, DYE), 0);
    spot(api, S, 14.6 * T, 0.42 * T, 1.9, B => P.cart(B, 0, 0, 0, 'cabbage'), 1);
    spot(api, S, 6.2 * T, 15.55 * T, PI, B => P.laundry(B, 2.8, DYE.slice(2)), 0);
    // 湧き水のほとりの井戸小屋と水車桶(池のタイルの上)
    const w = api.cluster('alba-spring', 11);
    const wy = W.heightAt(18.6 * T, 13.2 * T);
    w.groundY = wy;
    spring(api, w, 16, 11, 4, 3);
  };
  // 湧き水: 石の縁と、水の湧く井筒、花の植え込み
  const spring = (api, B, tx, ty, tw, th) => {
    const x0 = tx * TM;
    const z0 = ty * TM;
    const w = tw * TM;
    const d = th * TM;
    const gy = (x, z) => W.heightAt(x, z);
    // 中央の石の泉
    B.at(x0 + w / 2, W.waterY, z0 + d / 2, 0.3, () => {
      B.mat('ashlar', '#b3ab9c', { par: 0.8 });
      B.lathe([[0.95, -0.9], [0.95, 0.42], [1.02, 0.46], [1.02, 0.62], [0.8, 0.62], [0.78, 0.4], [0, 0.4]], 8, { flat: true });
      B.lathe([[0.3, 0.3], [0.24, 0.7], [0.2, 1.35], [0.34, 1.5], [0.62, 1.6], [0.66, 1.72], [0.52, 1.7], [0.2, 1.62], [0, 1.62]], 8, { flat: true });
      B.mat('metal', '#2f6470', { gloss: 0.95 });
      B.lathe([[0.79, 0.54], [0, 0.55]], 12);
      B.lathe([[0.54, 1.68], [0, 1.69]], 10);
      B.mat('rubble', '#a7a194', { par: 0.9 });
      B.ball(0, 1.86, 0, 0.17, 0.22, 0.17, 7, 0.3);
    });
    // 角の植え込みと水草の鉢は池の縁石の上に
    for (const [fx, fz, k] of [[0.08, 0.1, 'blue'], [0.92, 0.12, 'pink'], [0.9, 0.9, 'sun'], [0.1, 0.9, 'white']]) {
      const x = x0 + fx * w;
      const z = z0 + fz * d;
      B.at(x, Math.max(W.waterY - 0.05, gy(x, z) - 0.1), z, 0, () => {
        for (let i = 0; i < 4; i++) P.rock(B, Math.cos(i * 1.7) * 0.42, 0.05, Math.sin(i * 1.7) * 0.36, 0.3 + 0.1 * B.rnd(), '#a7a194', 0.75, 0.9);
        P.flowers(B, 0, 0.42, 0, 0.46, 0.3, 0.42, k, 40, 16, 0.06);
      });
    }
  };

  // ======== 石のアーチ門と遠くの家並み ========
  // 出口の両脇の壁タイルに柱を立て、頭上でつなぐ。x0,z0→x1,z1 は柱の中心
  const archGate = (api, name, a, b, o = {}) => {
    const B = api.cluster(name, o.seed || 40);
    const cx = (a[0] + b[0]) / 2;
    const cz = (a[1] + b[1]) / 2;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    const y = W.heightAt(cx, cz);
    B.groundY = y;
    const h = o.h || 2.9;
    const mat = o.mat || 'ashlar';
    const hex = o.hex || STONE.grey;
    B.at(cx, y, cz, yaw, () => {
      for (const s of [-1, 1]) {
        B.at((s * L) / 2, 0, 0, 0, () => {
          P.gatePillar(B, h, 1.05, mat, hex, o.cap);
          if (o.style === 'arcane') {
            B.mat('metal', '#b98d45');
            B.lathe([[0.2, h + 0.26], [0.26, h + 0.36], [0.12, h + 0.46]], 8);
            B.glow('gem', '#6fb4ff', 1);
            B.lathe([[0, h + 0.44], [0.17, h + 0.78], [0, h + 1.3]], 6, { flat: true });
          } else if (o.style === 'harbor') {
            B.mat('plaster', '#3b77a8', { gloss: 0.3 });
            B.at(0, h + 0.24, 0, 0, () => P.cone(B, 'tile', '#3f7fb3', 0.55, 0.6, { dome: true, seg: 12, rows: 5 }));
          } else {
            B.mat('ashlar', o.cap || hex);
            B.at(0, h + 0.26, 0, 0, () => P.cone(B, 'tile', o.roof || '#a9583a', 0.78, 0.7, { seg: 8, rows: 3 }));
          }
          P.lantern(B, -s * 0.72, h - 0.55, 0.3, 1.1, o.style === 'arcane' ? '#9fd0ff' : '#ffc878');
          B.mat('metal', '#50535a');
          B.beam([-s * 0.5, h - 0.53, 0.3], [-s * 0.8, h - 0.53, 0.3], 0.04, 0.04);
        });
      }
      // 迫石を並べたアーチ
      const r = L / 2 - 0.45;
      const rise = o.rise || 0.95;
      const n = 13;
      const pt = (t, k) => {
        const q = PI - t * PI;
        return [Math.cos(q) * (r + k), h - 0.35 + Math.sin(q) * (rise + k), 0];
      };
      B.mat(mat, hex, { par: 0.3 });
      for (let i = 0; i < n; i++) {
        const p = pt(i / n, 0.22);
        const q = pt((i + 1) / n, 0.22);
        B.tone(0.92 + 0.2 * B.rnd(), () => B.beam(p, q, 0.78, 0.46 + (i === 6 ? 0.16 : 0), 0.03));
      }
      // アーチの上の壁と笠石
      const top = h + rise + 0.55;
      B.mat(o.mat2 || mat, o.hex2 || hex, { par: 0.3 });
      for (const f of [-1, 1]) {
        for (let i = 0; i < n; i++) {
          const p = pt(i / n, 0.4);
          const q = pt((i + 1) / n, 0.4);
          B.quad([p[0], p[1], f * 0.3], [q[0], q[1], f * 0.3], [q[0], top, f * 0.3], [p[0], top, f * 0.3], null, [0, 0, f]);
        }
      }
      if (o.crenel) {
        B.box(0, top, 0, L - 0.9, 0.14, 0.78, 0.03, 'x');
        const m = Math.round(L / 0.8);
        for (let i = 0; i < m; i++) B.box(lerp(-L / 2 + 0.8, L / 2 - 0.8, i / (m - 1)), top + 0.14, 0, 0.42, 0.4, 0.7, 0.03);
      } else B.at(0, 0, 0, 0, () => P.gable(B, { w: L - 0.8, d: 0.72, y: top, rise: 0.36, over: 0.16, verge: 0.1, mat: 'tile', hex: o.roof || '#a9583a', seg: 6, barge: null }));
      for (const f of [-1, 1]) {
        B.at(0, top - 0.42, f * 0.36, f > 0 ? 0 : PI, () => P.emblem(B, o.emblem || 'guild', 0.42));
      }
    });
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const q of [-1, 1]) {
      const lx = q * (L / 2 - 0.72);
      const col = o.style === 'arcane' ? [0.7, 1.5, 2.8] : [2.6, 1.5, 0.65];
      api.lamp(cx + lx * c + 0.3 * s, y + h - 0.8, cz - lx * s + 0.3 * c, 6, col[0], col[1], col[2]);
      W.occlude(cx + (q * L * c) / 2, cz - (q * L * s) / 2, 1.3, 0.5);
    }
  };
  // 町の外に見える家並み。歩いて行けないので部品は少なめ、煙と窓の灯りだけ付ける
  const skyline = (api, name, list, st) => {
    const B = api.cluster(name, st.seed || 60);
    B.noShadow = true;
    B.noAO = true;
    for (const [x, z, w, d, h, yaw, k] of list) {
      const y = W.anyHeight(x, z);
      X.landmarks.push({ x, z, r: Math.max(w, d) * 0.75 + 1 });
      B.at(x, y - 0.3, z, yaw, () => {
        const c = st.walls[k % st.walls.length];
        const c2 = st.walls2 ? st.walls2[k % st.walls2.length] : c;
        const rf = st.roofs[k % st.roofs.length];
        const turn = !!st.turn && k % 2 === 0;
        const rise = (turn ? w : d) * (st.steep || 0.5);
        const hip = k % 3 === 2 && !st.steep;
        B.mat(st.mat, c, { par: 0.25 });
        B.box(0, -1.2, 0, w, h * 0.55 + 1.2, d);
        B.mat(st.mat2 || st.mat, c2);
        B.box(0, h * 0.55, 0, w + (st.jetty || 0), h * 0.45, d + (st.jetty || 0));
        B.mat('timber', st.frame);
        B.box(0, h * 0.55 - 0.08, 0, w + 0.14, 0.16, d + 0.14);
        const n = Math.max(2, Math.round(w / 1.9));
        for (const yy of [h * 0.55 - 1.55, h - 1.45]) {
          for (let i = 0; i < n; i++) {
            const q = lerp(-w / 2, w / 2, (i + 0.5) / n);
            B.at(q, yy, d / 2 + (st.jetty || 0) / 2 + 0.01, 0, () => {
              B.mat('timber', st.frame);
              B.box(0, -0.1, -0.02, 0.92, st.arch ? 0.1 : 1.22, 0.07);
              B.at(0, 0, 0.02, 0, () => P.window(B, 0.7, 1.0, { arch: st.arch ? 0.35 : 0, frame: st.frame, casing: false, nx: 0, ny: 0, dp: 0.03 }));
            });
          }
        }
        if (st.flat) {
          B.mat('plaster', c);
          B.box(0, h, 0, w + 0.14, 0.34, d + 0.14, 0.05);
          if (k % 3 === 0) B.at(0, h + 0.3, 0, 0, () => P.cone(B, 'tile', rf, Math.min(w, d) * 0.36, Math.min(w, d) * 0.38, { dome: true, seg: 14, rows: 6 }));
          return;
        }
        B.at(0, 0, 0, turn ? PI / 2 : 0, () => {
          const ww = turn ? d : w;
          const dd = turn ? w : d;
          const o = { w: ww, d: dd, y: h, rise, over: 0.4, verge: 0.3, mat: st.roof, hex: rf, seg: 4, rows: 8, barge: st.frame, par: 0.2 };
          if (hip) P.hip(B, o);
          else {
            P.gable(B, o);
            B.mat(st.mat2 || st.mat, c2);
            for (const s of [-1, 1]) {
              const i = [[-dd / 2, h - 0.02], [dd / 2, h - 0.02], [0, h + rise]].map(q => B.v((s * ww) / 2, q[1], q[0], s, 0, 0, q[0], q[1]));
              B.tri(i[0], i[1], i[2]);
              B.tri(i[0], i[2], i[1]);
            }
          }
        });
        P.chimney(B, w * 0.3, 0.2, h, h + rise + 0.7, 0.55, { mat: st.mat, hex: STONE.grey });
      });
      if (k % 2 === 0 && !st.flat) api.smoke(x + w * 0.3 * Math.cos(yaw), y + h + d * (st.steep || 0.5) + 0.9, z - w * 0.3 * Math.sin(yaw), 5, 0.5);
    }
  };

  // ======================================================================
  // ブレンザール: 石積み・鍛冶場・魔術の灯
  // ======================================================================
  const BZ = { wall: '#a3a5a8', wall2: '#b4b0a8', slate: '#5b6675', slate2: '#66606e', wood: '#6d5240', arc: '#6fb4ff' };
  const bw = (x, o) => ({ t: 'win', x, y: 0.95, w: 0.72, h: 1.15, arch: 0.36, frame: '#54443a', ny: 2, casingW: 0.13, ...o });
  // 角の隅石と控え壁
  const quoins = (B, w, d, y0, y1, hex) => {
    B.mat('ashlar', hex, { par: 0.35 });
    const n = Math.round((y1 - y0) / 0.42);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        for (let i = 0; i < n; i++) {
          const k = i % 2 ? 0.52 : 0.36;
          const q = i % 2 ? 0.36 : 0.52;
          B.only(sz < 0 ? 1 : 0, () => B.box(sx * (w / 2 - k / 2 + 0.05), y0 + i * 0.42, sz * (d / 2 - q / 2 + 0.05), k, 0.4, q, 0.03));
        }
      }
    }
  };
  const brenzal = {};
  brenzal.guild = L => {
    const { B } = L;
    B.save(() => {
      B.move(-0.5, 0, -0.55);
      house(B, {
        w: 5.9, d: 3.2, h1: 2.75, h2: 1.9, floor: 0.4,
        base: { mat: 'ashlar', hex: '#8d8f94', h: 0.35 },
        wall1: { mat: 'ashlar', hex: BZ.wall, par: 0.25 }, wall2: { mat: 'ashlar', hex: BZ.wall2, par: 0.2 },
        front: [bw(-1.95), { t: 'door', x: 0, w: 1.55, h: 2.25, arch: 0.72, double: true, stone: true, frame: '#c0bcb2', color: '#5b4a86', stepHex: '#9a9ca0' }, bw(1.95)],
        front2: [bw(-1.95, { y: 0.35, h: 1.1 }), bw(1.95, { y: 0.35, h: 1.1 })],
        right: [bw(0)], left: [bw(0)], back: [bw(-1.5), bw(1.5)], left2: [bw(0, { y: 0.35, h: 1.0 })], back2: [bw(0, { y: 0.35, h: 1.0 })],
        roof: { mat: 'shingle', hex: BZ.slate, rise: 2.5, over: 0.42, verge: 0.36, par: 0.35, barge: '#5a4a40', cap: '#7b8592' },
      });
      quoins(B, 5.9, 3.2, 0.5, 5.0, '#c3bfb4');
      // 胴の帯石
      B.mat('ashlar', '#c3bfb4');
      B.box(0, 3.1, 1.63, 6.05, 0.2, 0.14, 0.03, 'x');
      // 正面の紋章(石の円板)
      B.at(0, 4.02, 1.62, 0, () => {
        B.mat('ashlar', '#c8c4ba');
        B.extrude(P.shapes.disc(0.74, 22), 0.12);
        B.at(0, 0, 0.12, 0, () => P.emblem(B, 'guild', 0.6));
      });
    });
    P.board(B, -0.5, 2.95, 1.2, 1.7, 0.42, 'guild', '#4b3c74');
    // 角の円塔
    B.at(2.85, 0, 0.35, 0, () => {
      B.mat('ashlar', '#979a9f', { par: 0.35 });
      B.lathe([[1.22, -0.4], [1.2, 0.5], [1.06, 0.62], [1.04, 3.2], [1.14, 3.3], [1.14, 3.42], [1.04, 3.5], [1.04, 5.9], [1.26, 6.08], [1.26, 6.3]], 18, { uk: 1 });
      for (const [yy, a] of [[1.5, 0.1], [4.0, 0.35], [4.0, -1.2], [2.7, 1.25]]) {
        B.at(Math.sin(a) * 0.98, yy, Math.cos(a) * 0.98, a, () => P.window(B, 0.42, 1.0, { arch: 0.2, frame: '#54443a', nx: 0, ny: 2, dp: 0.02, casingW: 0.13 }));
      }
      B.at(0, 6.28, 0, 0, () => P.cone(B, 'shingle', BZ.slate2, 1.5, 2.5, { flare: 0.14, seg: 18, rows: 9 }));
      B.mat('metal', '#b98d45');
      B.lathe([[0.1, 8.7], [0.05, 8.85], [0.12, 9.0], [0.03, 9.14], [0.02, 9.9], [0, 9.92]], 8);
      B.mat('cloth', '#6b54a8', { flex: 0.01 });
      const q = B.v(0, 9.85, 0, 0, 0, 1, 0, 0);
      B.v(0, 9.45, 0, 0, 0, 1, 0, 0.4);
      B.flex = 0.7;
      B.v(0.95, 9.62, 0, 0, 0, 1, 0.9, 0.2);
      B.tri(q, q + 1, q + 2);
    });
    P.banner(B, -1.67, 4.78, 1.16, 0.5, 1.45, '#6b54a8', 'star');
    P.banner(B, 0.67, 4.78, 1.16, 0.5, 1.45, '#6b54a8', 'star');
    for (const s of [-1, 1]) arcTorch(B, L, -0.5 + s * 1.12, 2.15, 1.18);
    B.mat('ashlar', '#9a9ca0', { par: 0.4 });
    B.box(-0.5, -0.2, 1.72, 2.9, 0.3, 0.9, 0.04, 'x');
    P.bench(B, -2.85, 1.55, 1.3, 0, '#7a6250');
    P.crate(B, -3.55, 0.6, 0.6);
    P.barrel(B, -3.55, 1.35, 0.84, 0.29);
    P.pot(B, 1.25, 1.75, 0.18, '#7b8592', 'blue');
    P.chimney(B, -2.4, -1.2, 5, 7.9, 0.66, { mat: 'ashlar', hex: '#9a9ca0' });
    L.smoke(-2.4, 8.2, -1.2);
    L.lamp(-0.5, 2.3, 2.0, 7.5, [1.4, 1.7, 2.6], 0);
  };
  // 魔術灯の壁付け: 真鍮の腕に浮く青い石
  const arcTorch = (B, L, x, y, z, hex = BZ.arc) => {
    B.at(x, y, z, 0, () => {
      B.mat('metal', '#b98d45');
      B.box(0, -0.2, 0, 0.12, 0.4, 0.05, 0.01);
      B.tube([[0, -0.1, 0.02], [0, -0.16, 0.16], [0, -0.05, 0.26]], 0.024, 5);
      B.lathe([[0.02, -0.02], [0.09, 0.02]], 6);
      B.at(0, 0, 0.27, 0, () => {
        B.lathe([[0.03, -0.06], [0.1, 0.0], [0.11, 0.05]], 7);
        B.glow('gem', hex, 1);
        B.lathe([[0, 0.05], [0.075, 0.18], [0, 0.42]], 6, { flat: true });
      });
    });
    if (L) L.lamp(x, y + 0.2, z + 0.3, 5, [0.8, 1.6, 2.9], 0.34);
  };
  P.arcTorch = arcTorch;
  brenzal.smith = L => {
    const { B } = L;
    B.save(() => {
      B.move(0, 0, -0.5);
      house(B, {
        w: 6.9, d: 3.3, h1: 2.85, floor: 0.12,
        base: { mat: 'ashlar', hex: '#85878c', h: 0.3 },
        wall1: { mat: 'ashlar', hex: '#a09c96', par: 0.2 },
        front: [
          { gap: 1, x: -1.35, y: 0, w: 3.6, h: 2.35, arch: 0.6, dp: 2.3, fill: forgeBay(L) },
          { t: 'door', x: 1.75, w: 1.05, h: 2.1, color: '#7a4a34', stone: true, frame: '#b8b2a6', arch: 0.42, stepHex: '#9a9ca0' },
          bw(2.88, { w: 0.5 }),
        ],
        right: [bw(0)], left: [], back: [bw(1.6)],
        roof: { mat: 'shingle', hex: BZ.slate2, rise: 2.0, over: 0.5, verge: 0.4, par: 0.3, barge: '#5a4a40', cap: '#7b8592', sag: 0.04 },
      });
      quoins(B, 6.9, 3.3, 0.4, 2.8, '#c3bfb4');
    });
    // 炉の大煙突
    B.at(-2.0, 0, -1.55, 0, () => {
      B.mat('brick', '#96614c', { par: 0.15 });
      B.box(0, 2.6, 0, 1.5, 1.5, 1.2, 0.05);
      B.lathe([[0.86, 4.1], [0.62, 5.0], [0.56, 6.9], [0.7, 7.0], [0.7, 7.25], [0.5, 7.25], [0.46, 6.9]], 4, { flat: true, a0: PI / 4, a1: PI / 4 + PI * 2 });
      B.mat('metal', '#50535a', { par: 0.7 });
      for (const y of [4.6, 5.8]) B.lathe([[0.72 - (y - 4.6) * 0.04, y], [0.72 - (y - 4.6) * 0.04, y + 0.1]], 4, { flat: true, a0: PI / 4, a1: PI / 4 + PI * 2 });
    });
    L.smoke(-2.0, 7.4, -1.55, 10, 0.6, [0.42, 0.4, 0.4], 0.62);
    P.roofSign(B, 1.7, 3.45, 1.34, 'smith', { text: 'smith', w: 2.1, h: 1.05, hex: '#3f3a44', roof: BZ.slate2, frame: '#6d5240' });
    // 店先: 水桶・石炭・砥石・武器立て
    P.trough(B, -3.2, 1.75, 1.05, 0, true);
    P.crate(B, 0.68, 1.75, 0.66, { h: 0.48, goods: 'coal' });
    P.crate(B, 3.35, 1.6, 0.6, { h: 0.55, goods: 'ore' });
    B.at(2.75, 0, 1.78, 0, () => {
      B.mat('timber', BZ.wood);
      for (const s of [-1, 1]) B.box(s * 0.26, 0, 0, 0.08, 0.72, 0.3, 0.012);
      B.mat('ashlar', '#b9ad98');
      B.save(() => {
        B.move(0, 0.68, 0);
        B.rotZ(PI / 2);
        B.lathe([[0, -0.08], [0.3, -0.08], [0.3, 0.08], [0, 0.08]], 14);
      });
    });
    L.lamp(1.75, 2.1, 1.9, 5.5, [2.2, 1.3, 0.6], 0);
    arcTorch(B, L, 1.02, 2.1, 1.2);
  };
  // 鍛冶場の中: 赤く燃える炉、金床、ふいご、壁の工具
  const forgeBay = L => (B, q, D) => {
    const w = q.w;
    const h = q.h;
    B.mat('brick', '#7d5445');
    B.quad([-w / 2, 0, 0.02], [w / 2, 0, 0.02], [w / 2, h, 0.02], [-w / 2, h, 0.02], null, [0, 0, 1]);
    B.mat('ashlar', '#6e6c6c');
    B.quad([-w / 2, 0.02, 0], [w / 2, 0.02, 0], [w / 2, 0.02, D], [-w / 2, 0.02, D], null, [0, 1, 0]);
    // 炉
    B.at(-0.72, 0, 0.55, 0, () => {
      B.mat('ashlar', '#8a8078');
      B.box(0, 0, 0, 1.5, 0.82, 1.0, 0.04);
      B.mat('brick', '#96614c');
      B.box(-0.66, 0.82, 0, 0.22, 0.9, 1.0, 0.02);
      B.box(0.66, 0.82, 0, 0.22, 0.9, 1.0, 0.02);
      B.box(0, 1.6, 0.02, 1.6, 0.8, 1.02, 0.03);
      B.glow('ember', '#ff8a30', 1);
      B.box(0, 0.82, 0.04, 1.1, 0.07, 0.86);
      // 奥の壁: 火床に近いほど赤く焼けて見える
      ['#c8481a', '#7a2408', '#3a1206', '#1c0c08'].forEach((hex, i) => {
        B.glow('ember', hex, 0.55 - i * 0.15);
        B.quad([-0.55, 0.86 + i * 0.19, -0.44], [0.55, 0.86 + i * 0.19, -0.44], [0.55, 1.05 + i * 0.19, -0.44], [-0.55, 1.05 + i * 0.19, -0.44]);
      });
      B.mat('rubble', '#2a2624');
      for (let i = 0; i < 7; i++) B.ball(-0.42 + i * 0.14, 0.9, 0.14 * Math.sin(i * 2.3), 0.09, 0.06, 0.08, 5, 0.3);
    });
    B.mat('metal', '#ff9a50');
    B.glow('ember', '#ffb060', 1);
    B.beam([-0.5, 0.94, 0.8], [-0.35, 0.94, 1.35], 0.06, 0.03);
    P.anvil(B, 0.5, 1.35, 0.2);
    // ふいご
    B.at(0.62, 0.55, 0.42, 0, () => {
      B.mat('plank', '#7a5238');
      B.box(0, 0, 0, 0.62, 0.06, 0.6, 0.01);
      B.mat('cloth', '#5a3a2a');
      B.lathe([[0.3, 0.06], [0.25, 0.16], [0.32, 0.24], [0.26, 0.34], [0.3, 0.42]], 10);
      B.mat('plank', '#7a5238');
      B.box(0, 0.42, 0, 0.62, 0.06, 0.6, 0.01);
      B.box(0, -0.55, 0, 0.5, 0.55, 0.5, 0.02);
    });
    // 壁の工具
    B.mat('timber', WOOD.dark);
    B.box(1.18, 1.75, 0.06, 0.95, 0.08, 0.06);
    for (let i = 0; i < 4; i++) {
      B.mat('metal', '#8a8f98', { par: 0.3 });
      B.at(0.82 + i * 0.24, 1.5, 0.1, 0, () => {
        B.rotZ(i % 2 ? 0 : PI);
        B.extrude(i % 2 ? P.shapes.hammer(0.55) : P.shapes.sword(0.75), 0.04);
      });
    }
    const y0 = 0.12;
    L.lamp(-2.05, y0 + 1.25, -0.55, 6.5, [3.6, 1.35, 0.35], 0);
    const p = L.wp(-2.07, y0 + 0.88, -0.5);
    X.props.api.fire(p[0], p[1], p[2], 0.42);
  };
  brenzal.inn = L => {
    const { B } = L;
    const fr = '#5f4636';
    const uw = (x, o) => ({ t: 'win', x, y: 0.5, w: 0.8, h: 0.95, frame: fr, shutter: '#6a5a9a', box: 'blue', ...o });
    B.save(() => {
      B.move(-0.2, 0, -0.45);
      house(B, {
        w: 6.6, d: 3.2, h1: 2.6, h2: 1.75, jetty: 0.26, floor: 0.3,
        base: { mat: 'ashlar', hex: '#85878c', h: 0.3 },
        wall1: { mat: 'ashlar', hex: BZ.wall, par: 0.25 }, wall2: { mat: 'plaster', hex: '#d9d2c4' }, frame2: fr,
        front: [bw(-2.3), { t: 'door', x: -0.5, w: 1.15, h: 2.1, arch: 0.5, stone: true, frame: '#c0bcb2', color: '#4d6a8a', stepHex: '#9a9ca0' }, bw(1.2), bw(2.5, { w: 0.56 })],
        left: [{ t: 'door', x: -0.4, w: 1.0, h: 2.05, arch: 0.42, stone: true, frame: '#c0bcb2', color: '#4d6a8a', stepHex: '#9a9ca0' }],
        right: [bw(0)], back: [bw(-1.6), bw(1.6)],
        front2: [uw(-2.2), uw(0), uw(2.2)], left2: [uw(0)], right2: [uw(0)], back2: [uw(0, { box: 0 })],
        roof: { mat: 'shingle', hex: BZ.slate, rise: 2.2, over: 0.5, verge: 0.42, flare: 0.12, par: 0.35, barge: fr, cap: '#7b8592', sag: 0.05 },
      });
      quoins(B, 6.6, 3.2, 0.45, 2.7, '#c3bfb4');
    });
    P.hangSign(B, 0.42, 2.85, 1.42, 0, 'inn', { L: 0.62, r: 0.38 });
    P.board(B, -0.7, 2.86, 1.5, 1.35, 0.4, 'inn', '#3e5878');
    B.at(-3.52, 0, 0, -PI / 2, () => P.hangSign(B, 0.55, 2.55, 0.0, 0, 'inn', { L: 0.42, r: 0.3 }));
    arcTorch(B, L, 0.32, 2.0, 1.2);
    arcTorch(B, L, -1.75, 2.0, 1.2);
    P.bench(B, 1.5, 1.72, 1.5, 0, '#7a6250');
    P.barrel(B, 2.75, 1.66, 0.86, 0.3);
    P.barrel(B, 3.35, 1.45, 0.86, 0.3);
    P.pot(B, 0.42, 1.8, 0.18, '#7b8592', 'blue');
    P.pot(B, -1.75, 1.8, 0.18, '#7b8592', 'white');
    P.woodpile(B, -2.95, 1.7, 1.2, 0.8);
    P.chimney(B, 2.4, -1.0, 4.4, 7.7, 0.7, { mat: 'ashlar', hex: '#9a9ca0' });
    L.smoke(2.4, 8.05, -1.0, 8, 0.46);
    L.lamp(-3.8, 2.0, 0.3, 5, [1.4, 1.7, 2.6], 0);
  };
  // 魔術師の塔: 円塔と小屋。塔の上に青い石が浮く
  brenzal.mage = L => {
    const { B } = L;
    const wood = '#5b4a6a';
    B.at(1.35, 0, -0.35, 0, () => {
      house(B, {
        w: 3.2, d: 2.9, h1: 2.5, floor: 0.26,
        base: { mat: 'ashlar', hex: '#7d8590', h: 0.3 }, wall1: { mat: 'rubble', hex: '#a7a9b4', par: 0.4 },
        front: [{ t: 'win', x: 0.15, y: 0.85, w: 1.0, h: 1.0, round: true, frame: wood, nx: 1, ny: 1 }], right: [{ t: 'win', x: 0, y: 0.9, w: 0.7, h: 1.0, arch: 0.35, frame: wood }], back: [],
        roof: { mat: 'shingle', hex: '#5a5f96', rise: 1.9, over: 0.45, verge: 0.4, flare: 0.16, par: 0.4, barge: wood, sag: 0.05 },
      });
      P.chimney(B, 0.95, -0.7, 2.9, 5.4, 0.5, { hex: '#a7a9b4' });
    });
    L.smoke(2.3, 5.75, -1.05, 6, 0.36, [0.55, 0.5, 0.75], 0.5);
    B.at(-1.1, 0, 0.1, 0, () => {
      const r = 1.5;
      B.mat('rubble', '#a7a9b4', { par: 0.45 });
      B.lathe([[r + 0.24, -0.4], [r + 0.2, 0.45], [r + 0.02, 0.6], [r - 0.06, 3.1], [r + 0.06, 3.2], [r + 0.06, 3.36], [r - 0.08, 3.42], [r - 0.14, 5.9], [r + 0.22, 6.2], [r + 0.22, 6.42], [0.2, 6.42]], 22);
      B.at(0, 6.4, 0, 0, () => P.cone(B, 'shingle', '#4f569c', 1.95, 3.0, { flare: 0.16, seg: 20, rows: 11 }));
      // 扉(北西寄り=魔術師の立つ側)と丸窓
      B.at(Math.sin(-0.62) * (r - 0.12), 0.26, Math.cos(-0.62) * (r - 0.12), -0.62, () => P.door(B, 0.98, 2.0, { arch: 0.49, stone: true, frame: '#c4c4d0', color: '#6a4f9c', dp: 0.18, stepHex: '#9aa0aa' }));
      for (const [a, y, s] of [[0.55, 1.75, 0.8], [0.1, 4.05, 0.95], [-1.45, 4.3, 0.75], [1.5, 4.2, 0.75]]) {
        const q = y > 3 ? r - 0.1 : r - 0.03;
        B.at(Math.sin(a) * q, y, Math.cos(a) * q, a, () => P.window(B, s, s, { round: true, frame: wood, nx: 1, ny: 1, dp: 0.03, tint: '#cfd8ff' }));
      }
      // 頂の飾り: 真鍮の輪と浮く石
      B.mat('metal', '#b98d45');
      B.lathe([[0.1, 9.35], [0.16, 9.45], [0.04, 9.6]], 8);
      for (let k = 0; k < 2; k++) {
        const pts = [];
        for (let i = 0; i <= 20; i++) {
          const t = (i / 20) * PI * 2;
          const u = Math.cos(t) * 0.55;
          pts.push(k ? [u * 0.5, 10.25 + Math.sin(t) * 0.55, u * 0.86] : [u, 10.25 + Math.sin(t) * 0.2, Math.sin(t) * 0.52]);
        }
        B.tube(pts, 0.028, 5);
      }
      B.glow('gem', '#86c4ff', 1);
      B.lathe([[0, 9.85], [0.26, 10.22], [0, 10.75]], 6, { flat: true });
      // 塔をめぐる文様
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * PI * 2 + 0.25;
        B.at(Math.sin(a) * (r + 0.075), 3.28, Math.cos(a) * (r + 0.075), a, () => B.decal('rune' + (i % 3), 0, 0, 0.01, 0.3, 0.3, '#7ac0ff', { rune: true, par: 0.5 }));
      }
    });
    L.lamp(-1.1, 10.2, 0.1, 9, [1.0, 1.9, 3.4], 1.5);
    P.hangSign(B, 0.75, 2.72, 1.12, 0, 'mage', { L: 0.75, r: 0.38, board: '#3a3458' });
    // 光る茸の鉢と本の山
    for (const [x, z, s] of [[0.55, 1.75, 1], [2.75, 1.5, 0.8], [2.35, 1.72, 0.6]]) {
      B.at(x, 0, z, 0, () => {
        B.scale(s);
        P.pot(B, 0, 0, 0.22, '#5d5a80', null);
        for (let i = 0; i < 5; i++) {
          const a = i * 2.4;
          const px = Math.cos(a) * 0.12;
          const pz = Math.sin(a) * 0.12;
          const hh = 0.18 + 0.12 * (i % 3);
          B.mat('plaster', '#d8d4e8');
          B.cyl(px, 0.32, pz, 0.022, 0.018, hh, 5);
          B.glow('gem', i % 2 ? '#8fb8ff' : '#c49aff', 0.9);
          B.at(px, 0.32 + hh, pz, 0, () => B.lathe([[0.09, 0], [0.075, 0.045], [0, 0.075]], 8));
        }
      });
    }
    P.crate(B, 1.45, 1.6, 0.55, { goods: 'potion' });
    arcTorch(B, L, 0.35, 2.05, 1.12, '#b58cff');
    L.lamp(-2.3, 2.0, 1.3, 6, [1.3, 1.2, 2.8], 0);
  };
  const brenzalTown = (zone, api) => {
    lot(api, 'bz-guild', 3, 3, 5, 3, 0, brenzal.guild, 1);
    lot(api, 'bz-smith', 16, 3, 5, 3, 0, brenzal.smith, 2);
    lot(api, 'bz-inn', 3, 11, 5, 3, PI, brenzal.inn, 3);
    lot(api, 'bz-mage', 17, 11, 4, 3, PI, brenzal.mage, 4);
    const T = TM;
    const st = { style: 'arcane', crenel: true, hex: '#9a9ca0', cap: '#c3bfb4', h: 2.9 };
    archGate(api, 'bz-gateW', [0.45 * T, 6.55 * T], [0.45 * T, 10.45 * T], { ...st, seed: 41 });
    archGate(api, 'bz-gateE', [23.55 * T, 10.45 * T], [23.55 * T, 6.55 * T], { ...st, seed: 42 });
    archGate(api, 'bz-gateN', [10.55 * T, 0.45 * T], [14.45 * T, 0.45 * T], { ...st, seed: 43 });
    const S = api.cluster('bz-lamps', 9);
    for (const [x, z] of [[8.15, 6.15], [15.85, 6.15], [8.2, 10.85], [16.85, 10.85]]) lampAt(api, S, x * T, (z - (z > 8 ? -0.35 : 0.35)) * T, 0, 'arcane');
    skyline(api, 'bz-back', [
      [5, -4.5, 6, 5, 6.2, 0.1, 0], [27, -4.8, 7, 5, 5.6, -0.15, 1], [38, -3.5, 6, 5, 7.0, -0.3, 2], [43, 7, 5, 6, 6.4, -1.4, 3], [-5, 6, 5, 6, 6.6, 1.5, 2], [44, 21, 5, 6, 6.0, -1.7, 0],
    ], { mat: 'ashlar', mat2: 'ashlar', walls: ['#9a9ca0', '#a8a49a', '#8f959e'], roof: 'shingle', roofs: ['#5b6675', '#66606e', '#4f5a68'], frame: '#54443a', arch: true, steep: 0.62, seed: 61 });
  };

  // ======================================================================
  // テルツェ: 段破風の煉瓦と色壁、布屋根の商都
  // ======================================================================
  const terce = {};
  const tw = (x, o) => ({ t: 'win', x, y: 0.85, w: 0.76, h: 1.15, frame: '#efe6d2', ny: 2, ...o });
  // 段々の破風: 幅 w の壁の上に段を積む
  const stepGable = (B, w, y, n, stepH, z, mat, hex, cap) => {
    for (let i = 0; i < n; i++) {
      const ww = w * (1 - i / n);
      B.mat(mat, hex, { par: 0.1 });
      B.box(0, y + i * stepH, z, ww, stepH + 0.01, 0.34);
      B.mat('ashlar', cap);
      for (const s of [-1, 1]) B.box(s * (ww / 2 - (w / n / 2) * 0.5), y + (i + 1) * stepH, z, (w / n / 2) * 1.12, 0.11, 0.46, 0.02);
    }
    B.box(0, y + n * stepH, z, (w / n) * 1.05, 0.13, 0.5, 0.025);
  };
  terce.library = L => {
    const { B } = L;
    const br = '#b06a52';
    B.save(() => {
      B.move(0, 0, -0.5);
      house(B, {
        w: 6.6, d: 3.3, h1: 2.9, h2: 2.0, floor: 0.42,
        base: { mat: 'ashlar', hex: '#b9ab92', h: 0.3 },
        wall1: { mat: 'brick', hex: br }, wall2: { mat: 'brick', hex: br },
        front: [tw(-2.4, { h: 1.6, arch: 0.38, y: 0.7 }), tw(-1.35, { h: 1.6, arch: 0.38, y: 0.7 }), { t: 'door', x: 0, w: 1.4, h: 2.35, arch: 0.7, double: true, stone: true, frame: '#d8cdb4', color: '#3e6a58', stepHex: '#b9ab92' }, tw(1.35, { h: 1.6, arch: 0.38, y: 0.7 }), tw(2.4, { h: 1.6, arch: 0.38, y: 0.7 })],
        front2: [tw(-2.45, { y: 0.4, h: 1.2 }), tw(2.45, { y: 0.4, h: 1.2 })],
        right: [tw(0, { h: 1.5, arch: 0.38 })], left: [tw(0, { h: 1.5, arch: 0.38 })], right2: [tw(0, { y: 0.4 })], left2: [tw(0, { y: 0.4 })], back: [tw(-1.5), tw(1.5)], back2: [tw(0, { y: 0.4 })],
        roof: { mat: 'tile', hex: '#b9603f', rise: 1.9, over: 0.26, verge: 0.1, par: 0.12, barge: '#8a5a40' },
      });
      // 中央の段破風と大きな丸窓
      const y = 5.32;
      B.mat('ashlar', '#d8cdb4');
      B.box(0, 3.2, 1.84, 3.6, 0.14, 0.46, 0.03, 'x');
      for (const x of [-1.45, 1.45]) B.box(x, 2.9, 1.8, 0.26, 0.32, 0.34, 0.04);
      B.at(0, 0, 2.0, 0, () => {
        B.mat('brick', br);
        P.wall(B, -1.7, 1.7, 3.3, y, [{ x: 0, y: 3.62, w: 1.5, h: 1.5, round: true, fill: (b, q, D) => P.window(b, 1.5, 1.5, { round: true, frame: '#efe6d2', nx: 3, ny: 3, dp: D, lit: 0.9 }) }], null, 0.2);
        for (const s of [-1, 1]) B.at(s * 1.7, 0, -0.17, (s * PI) / 2, () => P.wall(B, -0.17, 0.17, 3.3, y));
        stepGable(B, 3.4, y, 4, 0.46, -0.17, 'brick', br, '#d8cdb4');
        B.at(0, y + 0.72, 0.06, 0, () => P.emblem(B, 'book', 0.55));
      });
      B.mat('ashlar', '#d8cdb4');
      B.box(0, 3.24, 1.72, 6.75, 0.2, 0.2, 0.03, 'x');
      quoins(B, 6.6, 3.3, 0.5, 5.2, '#d8cdb4');
    });
    P.board(B, 0, 3.0, 1.62, 1.9, 0.44, 'book', '#2f5648');
    // 本を並べた台と地球儀
    B.at(2.35, 0, 1.72, 0, () => {
      P.table(B, 0, 0, 1.5, 0.6, 0.78, WOOD.mid);
      B.at(0, 0.78, 0.08, 0, () => P.goods(B, 'book', 0.62, 0.1));
      B.at(-0.3, 0.78, 0.2, 0.2, () => B.at(0, 0, 0, 0, () => {
        B.rotX(-PI / 2 + 0.25);
        B.decal('book2', 0, 0.16, 0.03, 0.44, 0.34, '#e9dcb8');
      }));
    });
    P.bench(B, -2.4, 1.75, 1.5, 0, WOOD.mid);
    P.pot(B, -1.22, 1.72, 0.22, '#b5653f', 'white');
    P.pot(B, 1.22, 1.72, 0.22, '#b5653f', 'white');
    P.lantern(B, -1.0, 2.5, 1.5, 1);
    P.lantern(B, 1.0, 2.5, 1.5, 1);
    L.lamp(0, 2.2, 2.1, 7.5);
  };
  terce.store = L => {
    const { B } = L;
    const pl = '#e3b45f';
    B.save(() => {
      B.move(0, 0, -0.55);
      house(B, {
        w: 7.0, d: 3.2, h1: 2.85, h2: 1.75, floor: 0.2,
        base: { mat: 'ashlar', hex: '#b9ab92', h: 0.22 },
        wall1: { mat: 'plaster', hex: pl }, wall2: { mat: 'plaster', hex: pl },
        front: [
          { gap: 1, x: -2.2, y: 0.55, w: 1.9, h: 1.85, arch: 0.6, dp: 0.8, fill: shopWindow(['orange', 'apple']) },
          { t: 'door', x: 0, w: 1.3, h: 2.3, arch: 0.65, double: true, glass: true, stone: true, frame: '#e8dcc2', color: '#356a7a', stepHex: '#b9ab92' },
          { gap: 1, x: 2.2, y: 0.55, w: 1.9, h: 1.85, arch: 0.6, dp: 0.8, fill: shopWindow(['cloth', 'potion']) },
        ],
        front2: [tw(-2.4, { y: 0.35, shutter: '#4a8a78', box: 'warm' }), tw(-0.8, { y: 0.35, shutter: '#4a8a78', box: 'sun' }), tw(0.8, { y: 0.35, shutter: '#4a8a78', box: 'sun' }), tw(2.4, { y: 0.35, shutter: '#4a8a78', box: 'warm' })],
        right: [tw(0, { shutter: '#4a8a78' })], left: [tw(0, { shutter: '#4a8a78' })], right2: [tw(0, { y: 0.35, shutter: '#4a8a78' })], left2: [tw(0, { y: 0.35, shutter: '#4a8a78' })], back: [tw(0)], back2: [tw(-1.5, { y: 0.35 }), tw(1.5, { y: 0.35 })],
        roof: { type: 'hip', mat: 'tile', hex: '#c4683f', rise: 1.7, over: 0.5, steep: 0.8, flare: 0.12, par: 0.1 },
      });
      B.mat('ashlar', '#e8dcc2');
      B.box(0, 3.0, 1.62, 7.1, 0.18, 0.12, 0.03, 'x');
      quoins(B, 7.0, 3.2, 0.42, 4.75, '#e8dcc2');
    });
    P.awning(B, -2.2, 2.92, 1.06, 2.3, 1.15, 0.4, ['#2f7f8c', '#f4ead0'], { stripes: 7 });
    P.awning(B, 2.2, 2.92, 1.06, 2.3, 1.15, 0.4, ['#d8903a', '#f4ead0'], { stripes: 7 });
    P.roofSign(B, 0, 5.05, 1.32, 'shop', { text: 'shop', w: 2.3, h: 1.1, hex: '#2c6070', roof: '#c4683f', frame: '#8a6445' });
    P.crate(B, -2.95, 1.72, 0.62, { goods: 'cabbage' });
    P.crate(B, -2.25, 1.74, 0.58, { goods: 'orange' });
    P.basket(B, -1.55, 1.78, 0.28, 'bread');
    P.sack(B, 1.45, 1.72, 0.34);
    P.barrel(B, 2.15, 1.7, 0.82, 0.29);
    B.at(2.15, 0.82, 1.7, 0, () => P.goods(B, 'apple', 0.19, 0.19));
    P.crate(B, 2.9, 1.7, 0.64, { goods: 'cloth', h: 0.5 });
    P.jar(B, 3.45, 1.6, 0.62, '#a96b45');
    P.jar(B, 3.5, 1.05, 0.5, '#c08a55');
    P.lantern(B, -0.86, 2.6, 1.4, 1);
    P.lantern(B, 0.86, 2.6, 1.4, 1);
    P.hangSign(B, 3.52, 2.9, 0.3, PI / 2, 'shop', { L: 0.45, r: 0.32 });
    L.lamp(0, 2.3, 2.0, 7.5);
  };
  terce.inn = L => {
    const { B } = L;
    const pl = '#d98f78';
    const fr = '#7a5638';
    B.save(() => {
      B.move(-0.25, 0, -0.5);
      house(B, {
        w: 6.7, d: 3.2, h1: 2.7, h2: 1.95, floor: 0.24,
        base: { mat: 'ashlar', hex: '#b9ab92', h: 0.3 },
        wall1: { mat: 'brick', hex: '#b9775c' }, wall2: { mat: 'plaster', hex: pl },
        front: [tw(-2.4, { arch: 0.38 }), tw(-1.2, { arch: 0.38 }), { t: 'door', x: 0.35, w: 1.2, h: 2.15, arch: 0.55, stone: true, frame: '#e8dcc2', color: '#8a3f3a', stepHex: '#b9ab92' }, tw(2.1, { arch: 0.38, w: 1.0 })],
        left: [{ t: 'door', x: -0.4, w: 1.0, h: 2.05, arch: 0.45, stone: true, frame: '#e8dcc2', color: '#8a3f3a', stepHex: '#b9ab92' }],
        front2: [tw(-2.5, { y: 0.35, shutter: '#4f6f9a' }), { t: 'door', x: 0.0, y: 0.05, w: 1.3, h: 1.75, color: '#4f6f9a', glass: true, double: true, step: 0, frame: '#efe6d2' }, tw(2.5, { y: 0.35, shutter: '#4f6f9a' })],
        right: [tw(0)], back: [tw(0)], left2: [tw(0, { y: 0.35, shutter: '#4f6f9a', box: 'pink' })], right2: [tw(0, { y: 0.35, shutter: '#4f6f9a' })], back2: [tw(-1.5, { y: 0.35 }), tw(1.5, { y: 0.35 })],
        roof: { mat: 'tile', hex: '#a9583a', rise: 1.8, over: 0.5, verge: 0.35, par: 0.12, barge: fr },
      });
      quoins(B, 6.7, 3.2, 0.5, 4.8, '#e8dcc2');
      // バルコニー
      B.at(0, 2.86, 1.95, 0, () => {
        B.mat('plank', WOOD.mid);
        B.box(0, 0, 0, 3.6, 0.12, 0.8, 0.02, 'x');
        B.mat('timber', fr);
        for (const s of [-1, 0, 1]) B.beam([s * 1.6, -0.62, -0.38], [s * 1.6, 0, 0.3], 0.11, 0.12, 0.015);
        B.mat('metal', '#50535a', { par: 0.3 });
        for (let i = 0; i <= 16; i++) B.only(i % 4 ? 1 : 0, () => B.box(lerp(-1.75, 1.75, i / 16), 0.12, 0.36, 0.03, 0.72, 0.03));
        B.box(0, 0.82, 0.36, 3.6, 0.05, 0.07, 0.01);
        for (const s of [-1, 1]) B.box(s * 1.76, 0.82, 0, 0.06, 0.05, 0.76);
        for (const s of [-1, 1]) B.mid(() => { for (let i = 0; i < 4; i++) B.box(s * 1.76, 0.12, -0.3 + i * 0.2, 0.03, 0.72, 0.03); });
        B.at(-1.0, 0.72, 0.44, 0, () => P.flowerBox(B, 1.3, 'pink'));
        B.at(1.0, 0.72, 0.44, 0, () => P.flowerBox(B, 1.3, 'warm'));
      });
    });
    P.board(B, 1.95, 3.05, 1.18, 1.5, 0.5, 'inn', '#7a322e');
    P.hangSign(B, 3.0, 3.0, 1.12, 0, 'inn', { L: 0.8, r: 0.42 });
    B.at(-3.62, 0, 0, -PI / 2, () => P.hangSign(B, 0.5, 2.6, 0.0, 0, 'inn', { L: 0.36, r: 0.28 }));
    // 樽の卓と腰掛け
    P.barrel(B, -2.2, 1.72, 0.78, 0.32);
    for (const s of [-1, 1]) B.at(-2.2 + s * 0.68, 0, 1.76, 0, () => {
      B.mat('timber', WOOD.mid);
      B.lathe([[0.17, 0], [0.13, 0.24], [0.17, 0.44], [0, 0.445]], 9);
    });
    P.bottle(B, -2.26, 0.78, 1.7, '#7a2f3a', 1.2);
    P.pot(B, -0.72, 1.76, 0.2, '#b5653f', 'pink');
    P.pot(B, 1.2, 1.76, 0.2, '#b5653f', 'warm');
    P.barrel(B, 2.7, 1.62, 0.86, 0.3);
    P.barrel(B, 3.3, 1.5, 0.86, 0.3);
    P.lantern(B, -0.75, 2.62, 1.5, 1);
    P.chimney(B, 2.6, -1.0, 4.8, 7.4, 0.6, { mat: 'brick', hex: '#a9654e' });
    L.smoke(2.6, 7.75, -1.0, 7, 0.4);
    L.lamp(0.2, 2.1, 1.9, 7.5);
    L.lamp(-3.8, 2.0, 0.3, 5);
  };
  const FLAGS = ['#d8453a', '#f0c04a', '#2f8c9a', '#f4ead0', '#7a9a3a', '#d8783a'];
  const terceTown = (zone, api) => {
    lot(api, 'tc-library', 3, 3, 5, 3, 0, terce.library, 1);
    lot(api, 'tc-store', 16, 3, 5, 3, 0, terce.store, 2);
    lot(api, 'tc-inn', 3, 11, 5, 3, PI, terce.inn, 3);
    const T = TM;
    const st = { hex: '#c9b99a', cap: '#e8dcc2', mat2: 'brick', hex2: '#b9775c', roof: '#c4683f', h: 2.9, emblem: 'shop' };
    archGate(api, 'tc-gateW', [0.45 * T, 6.55 * T], [0.45 * T, 10.45 * T], { ...st, seed: 41 });
    archGate(api, 'tc-gateE', [23.55 * T, 10.45 * T], [23.55 * T, 6.55 * T], { ...st, seed: 42 });
    const S = api.cluster('tc-street', 9);
    for (const [x, z] of [[8.12, 5.85], [15.88, 5.85], [8.15, 11.15]]) lampAt(api, S, x * T, z * T, 0, 'iron');
    // 頭上の連なる旗(いちばん低い所でも 3.4m)
    const y = W.heightAt(12 * T, 7 * T);
    P.bunting(S, [8.1 * T, y + 4.9, 5.5 * T], [15.9 * T, y + 4.9, 5.5 * T], 0.32, FLAGS);
    P.bunting(S, [8.1 * T, y + 4.6, 5.7 * T], [8.0 * T, y + 4.4, 11.3 * T], 0.28, FLAGS);
    P.bunting(S, [8.0 * T, y + 4.4, 11.3 * T], [15.9 * T, y + 4.7, 5.7 * T], 0.36, FLAGS);
    skyline(api, 'tc-back', [
      [6, -4.6, 5.5, 5, 6.6, 0.05, 0], [13, -5, 5, 5, 7.6, -0.05, 1], [20, -4.6, 5.5, 5, 7.0, 0.1, 2], [27.5, -5, 5.5, 5, 7.8, 0, 3], [35, -4.4, 5, 5, 6.6, -0.1, 4],
      [-4.8, 5, 5, 5, 6.8, 1.5, 1], [-5, 21, 5, 5, 6.4, 1.6, 2], [43.6, 4.6, 5, 5, 7.0, -1.5, 3], [43.4, 21, 5, 5, 6.4, -1.6, 4],
    ], { mat: 'plaster', walls: ['#e3b45f', '#d98f78', '#b8c49a', '#e8d9b8', '#b9775c'], roof: 'tile', roofs: ['#c4683f', '#a9583a', '#b9603f'], frame: '#efe6d2', turn: true, steep: 0.56, seed: 62 });
  };

  // ======================================================================
  // クインシア: 白壁・青い扉・桟橋と灯台の港町
  // ======================================================================
  const QW = '#f2efe6';
  const QB = '#3f7fb3';
  const qw = (x, o) => ({ t: 'win', x, y: 0.95, w: 0.7, h: 1.05, arch: 0.35, frame: '#4d8bbb', shutter: QB, dp: 0.22, casing: false, ...o });
  // 白い箱の家。角を丸め、屋上に低い手すり壁
  const cube = (B, w, d, h, o = {}) => {
    house(B, { w, d, h1: h, floor: 0.2, base: { mat: 'plaster', hex: '#d8d3c6', h: 0.1, par: 0 }, wall1: { mat: 'plaster', hex: QW }, roof: { type: 'none' }, dp: 0.22, ...o });
    B.mat('plaster', QW);
    const y = (o.floor === undefined ? 0.2 : o.floor) + h;
    for (const s of [-1, 1]) {
      B.box(0, y - 0.02, s * (d / 2 - 0.1), w + 0.06, 0.42, 0.26, 0.09, 'x');
      B.box(s * (w / 2 - 0.1), y - 0.02, 0, 0.26, 0.42, d - 0.3, 0.09, 'z');
    }
    B.mat('ashlar', '#cbb89a');
    B.quad([-w / 2, y + 0.05, d / 2], [w / 2, y + 0.05, d / 2], [w / 2, y + 0.05, -d / 2], [-w / 2, y + 0.05, -d / 2], null, [0, 1, 0]);
    return y;
  };
  const quinsia = {};
  quinsia.inn = L => {
    const { B } = L;
    B.save(() => {
      B.move(-0.6, 0, -0.55);
      cube(B, 5.6, 3.2, 2.75, {
        front: [qw(-2.0), { t: 'door', x: -0.4, w: 1.3, h: 2.2, arch: 0.65, double: true, color: QB, stone: true, frame: '#fbf8f0', stepHex: '#d8cbb2' }, qw(1.35, { box: 'vine' })],
        left: [qw(0)], back: [qw(-1), qw(1)],
      });
      // 二階と青い丸屋根
      B.at(-0.9, 2.95, -0.15, 0, () => {
        cube(B, 3.4, 2.7, 2.2, { floor: 0, base: { mat: null }, front: [{ t: 'door', x: 0.7, y: 0.02, w: 0.95, h: 1.8, arch: 0.45, color: QB, step: 0, frame: '#fbf8f0' }, qw(-0.8, { y: 0.6, h: 0.95 })], left: [qw(0, { y: 0.6, h: 0.95 })], right: [qw(0, { y: 0.6, h: 0.95 })], back: [qw(0, { y: 0.6, h: 0.95 })] });
        B.mat('plaster', QW);
        B.lathe([[1.2, 2.3], [1.2, 2.72]], 18);
        B.at(0, 2.7, 0, 0, () => P.cone(B, 'tile', QB, 1.22, 1.15, { dome: true, seg: 20, rows: 9 }));
        B.mat('metal', '#d8b25a');
        B.lathe([[0.1, 3.82], [0.05, 3.95], [0.09, 4.05], [0.02, 4.15], [0.015, 4.7], [0, 4.72]], 8);
        B.at(0, 4.45, 0, 0, () => B.extrude(P.shapes.fish(0.7), 0.04));
      });
      // 屋上の日よけ棚とぶどうの蔓
      B.at(1.7, 2.98, 0.1, 0, () => {
        B.mat('timber', '#c9b08a');
        for (const a of [-1, 1]) for (const b of [-1, 1]) B.box(a * 0.85, 0, b * 1.0, 0.09, 1.95, 0.09, 0.012);
        for (const b of [-1, 1]) B.beam([-1.05, 1.98, b * 1.0], [1.05, 1.98, b * 1.0], 0.09, 0.1, 0.012);
        for (let i = 0; i < 6; i++) B.beam([lerp(-0.9, 0.9, i / 5), 2.06, -1.25], [lerp(-0.9, 0.9, i / 5), 2.06, 1.25], 0.055, 0.07);
        B.mid(() => { for (let i = 0; i < 6; i++) P.flowers(B, lerp(-0.8, 0.8, i / 5), 2.12, 0.9 * Math.sin(i * 2.1), 0.4, 0.14, 0.4, 'vine', 14, 7, 0.05); });
        P.table(B, 0, 0.1, 0.8, 0.6, 0.7, '#c9b08a');
      });
    });
    // 外階段
    B.mat('plaster', QW);
    for (let i = 0; i < 9; i++) B.box(3.05, -0.1, 1.35 - i * 0.28, 1.0, 0.42 + i * 0.31, 0.3, 0.03, 'x');
    P.pot(B, 3.05, 1.86, 0.2, '#c06a42', 'vine');
    P.ivy(B, -3.0, 0.4, 0.9, 2.7, 1.12, 'vine');
    P.board(B, -1.0, 2.82, 1.14, 1.9, 0.46, 'port', '#2f6390');
    P.hangSign(B, 0.62, 2.72, 1.06, 0, 'port', { L: 0.85, r: 0.42, board: '#2f6390' });
    P.bench(B, 0.9, 1.72, 1.3, 0, '#5b93bd');
    P.pot(B, -2.1, 1.72, 0.24, '#c06a42', 'white');
    P.pot(B, 0.02, 1.78, 0.2, '#c06a42', 'vine');
    P.barrel(B, 2.1, 1.75, 0.84, 0.29, { hex: '#8a7258' });
    P.ropeCoil(B, 2.1, 0.84, 1.75, 0.2);
    P.lantern(B, -1.95, 2.4, 1.3, 1.05, '#ffd89a', 'brass');
    L.lamp(-1.0, 2.2, 2.0, 7.5);
  };
  quinsia.shop = L => {
    const { B } = L;
    B.save(() => {
      B.move(0.1, 0, -0.55);
      cube(B, 6.8, 3.2, 2.9, {
        front: [
          { gap: 1, x: -1.75, y: 0.6, w: 2.4, h: 1.85, arch: 0.7, dp: 0.75, fill: shopWindow(['fish', 'orange', 'potion']) },
          { t: 'door', x: 0.75, w: 1.15, h: 2.2, arch: 0.57, color: QB, stone: true, frame: '#fbf8f0', stepHex: '#d8cbb2' },
          qw(2.45, { box: 'vine' }),
        ],
        right: [qw(0)], left: [qw(0)], back: [qw(-1.5), qw(1.5)],
      });
      B.at(2.0, 3.1, -0.3, 0, () => {
        cube(B, 2.5, 2.3, 1.95, { floor: 0, base: { mat: null }, front: [qw(0, { y: 0.55, h: 0.95, box: 'vine' })], right: [qw(0, { y: 0.55, h: 0.95 })], left: [qw(0, { y: 0.55, h: 0.95 })] });
        B.mat('plaster', QW);
        B.at(0, 1.95, 0, 0, () => P.hip(B, { w: 2.5, d: 2.3, y: 0.1, rise: 0.85, over: 0.22, mat: 'tile', hex: '#d98a5c', steep: 1 }));
      });
      // 屋上の物干し
      B.at(-1.7, 3.12, -0.5, 0.1, () => P.laundry(B, 2.6, ['#f2efe6', '#5b93bd', '#f2efe6', '#e8a03c']));
    });
    P.awning(B, -1.65, 2.86, 1.1, 2.9, 1.15, 0.36, ['#3f7fb3', '#f6f2e6'], { stripes: 9 });
    P.roofSign(B, -1.65, 3.6, 0.92, 'fish', { text: 'shop', w: 2.2, h: 1.0, hex: '#2f6390', roof: '#d98a5c', frame: '#a08565' });
    P.crate(B, -2.6, 1.74, 0.62, { goods: 'fish', h: 0.5 });
    P.crate(B, -1.9, 1.76, 0.58, { goods: 'fish', h: 0.42 });
    P.basket(B, -1.22, 1.78, 0.28, 'orange');
    P.jar(B, -0.52, 1.74, 0.66, '#c98a5a');
    P.jar(B, -0.12, 1.84, 0.5, '#b5703f');
    P.barrel(B, 2.35, 1.74, 0.84, 0.3, { hex: '#8a7258' });
    P.pot(B, 3.05, 1.74, 0.22, '#c06a42', 'vine');
    P.pot(B, 1.72, 1.8, 0.18, '#c06a42', 'white');
    P.lantern(B, 1.72, 2.35, 1.3, 1.05, '#ffd89a', 'brass');
    P.hangSign(B, 3.52, 2.8, 0.2, PI / 2, 'shop', { L: 0.42, r: 0.32, board: '#2f6390' });
    L.lamp(0.6, 2.2, 2.0, 7);
  };
  // 灯台: 岩の土台に白と青の帯。夜は光の腕が回る
  const lighthouse = B => {
    for (let i = 0; i < 11; i++) {
      const a = i * 0.62;
      P.rock(B, Math.cos(a) * (1.7 + 0.5 * B.rnd()), -0.5 + 0.35 * B.rnd(), Math.sin(a) * (1.7 + 0.5 * B.rnd()), 0.9 + 0.5 * B.rnd(), '#8f8a82', 0.75, 0.5);
    }
    B.mat('ashlar', '#d8d3c6', { par: 0.4 });
    B.lathe([[1.95, -1.2], [1.9, 0.7], [2.0, 0.76], [2.0, 0.95], [0, 0.95]], 16);
    const r = y => 1.42 - (y - 0.95) * 0.062;
    const band = [[0.95, 3.1, QW], [3.1, 5.0, QB], [5.0, 6.9, QW], [6.9, 8.4, QB]];
    for (const [a, b, c] of band) {
      B.mat('plaster', c, { gloss: 0.12 });
      B.lathe([[r(a), a], [r((a + b) / 2), (a + b) / 2], [r(b), b]], 20);
    }
    B.at(0, 0.95, r(0.95) - 0.06, 0, () => P.door(B, 0.9, 1.9, { arch: 0.45, stone: true, frame: '#e8e2d4', color: '#8a5a3a', dp: 0.12, step: 0.05 }));
    for (const [a, y] of [[0.5, 3.9], [-0.7, 5.7], [2.6, 3.9], [3.6, 5.7]]) B.at(Math.sin(a) * (r(y) - 0.03), y, Math.cos(a) * (r(y) - 0.03), a, () => P.window(B, 0.42, 0.7, { arch: 0.2, frame: '#efe6d2', dp: 0.03, nx: 0, ny: 1 }));
    B.mat('ashlar', '#d8d3c6');
    B.lathe([[r(8.4), 8.3], [1.35, 8.55], [1.4, 8.62], [1.4, 8.76], [0, 8.76]], 18);
    B.mat('metal', '#50535a', { par: 0.3 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * PI * 2;
      B.box(Math.cos(a) * 1.3, 8.76, Math.sin(a) * 1.3, 0.04, 0.72, 0.04);
    }
    const ring = y => {
      const p = [];
      for (let i = 0; i <= 18; i++) p.push([Math.cos((i / 18) * PI * 2) * 1.3, y, Math.sin((i / 18) * PI * 2) * 1.3]);
      B.tube(p, 0.028, 5);
    };
    ring(9.46);
    ring(9.12);
    B.glow('lamp', '#ffe9b0', 1);
    B.lathe([[0.7, 8.8], [0.78, 9.4], [0.7, 10.0]], 12);
    B.mat('metal', '#50535a');
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * PI * 2;
      B.beam([Math.cos(a) * 0.76, 8.76, Math.sin(a) * 0.76], [Math.cos(a) * 0.76, 10.02, Math.sin(a) * 0.76], 0.05, 0.05);
    }
    B.at(0, 10.0, 0, 0, () => P.cone(B, 'metal', QB, 1.1, 0.95, { dome: true, seg: 16, rows: 5 }));
    B.mat('metal', '#d8b25a');
    B.lathe([[0.09, 10.9], [0.12, 11.05], [0.03, 11.18], [0.02, 11.8], [0, 11.82]], 8);
  };
  const quinsiaTown = (zone, api) => {
    lot(api, 'qs-inn', 3, 3, 5, 3, 0, quinsia.inn, 1);
    lot(api, 'qs-shop', 14, 3, 5, 3, 0, quinsia.shop, 2);
    const T = TM;
    archGate(api, 'qs-gateW', [0.45 * T, 6.55 * T], [0.45 * T, 10.45 * T], { style: 'harbor', mat: 'plaster', hex: QW, cap: '#d8cbb2', roof: '#d98a5c', h: 2.9, emblem: 'port', seed: 41 });
    const wy = W.waterY;
    const LH = api.cluster('qs-light', 12);
    const lx = 26.2 * T;
    const lz = 14.4 * T;
    LH.groundY = wy;
    LH.at(lx, wy + 0.1, lz, -0.6, lighthouse);
    api.lamp(lx, wy + 9.5, lz, 16, 3.2, 2.3, 1.1);
    api.halo(lx, wy + 9.5, lz, 2.6, 2.2, 1.6, 0.8, 0.7);
    // 波止場: 浜の際の海タイルに杭と板を渡し、網・樽・木箱を置く
    const Q = api.cluster('qs-quay', 13);
    Q.groundY = wy;
    const deck = (x0, x1, z0, z1) => {
      const y = 0.06;
      Q.mat('plank', '#a08a70', { par: 0.15 });
      const n = Math.round((x1 - x0) / 0.3);
      for (let i = 0; i < n; i++) {
        const a = lerp(x0, x1, i / n);
        Q.box(a + 0.14, y - 0.03 + 0.015 * Q.rnd(), (z0 + z1) / 2, 0.27, 0.07, z1 - z0 + 0.1 * Q.rnd(), 0, 'z');
      }
      Q.mat('timber', '#7d6a55', { par: 0.4 });
      for (let i = 0; i <= Math.round((x1 - x0) / 1.8); i++) {
        const a = lerp(x0 + 0.1, x1 - 0.1, i / Math.round((x1 - x0) / 1.8));
        Q.cyl(a, wy - 0.9, z1 - 0.06, 0.12, 0.11, 1.5 + (i % 2 ? 0.42 : 0), 8);
      }
    };
    const zq = 12 * T + 0.12;
    deck(1.3 * T, 8.6 * T, zq, zq + 1.25);
    deck(11.4 * T, 19.6 * T, zq, zq + 1.25);
    const on = (x, z, yaw, fn) => Q.at(x, 0.1, z, yaw, () => fn(Q));
    on(3.2 * T, zq + 0.62, 0.05, B => P.netRack(B, 2.6));
    on(5.6 * T, zq + 0.7, 0, B => {
      P.crate(B, 0, 0, 0.62, { goods: 'fish', h: 0.5 });
      P.crate(B, 0.72, 0.05, 0.6);
      P.crate(B, 0.7, 0.03, 0.46, { y: 0.6, yaw: 0.3 });
      P.barrel(B, -0.75, 0.05, 0.84, 0.29, { hex: '#8a7258' });
      P.ropeCoil(B, 1.45, 0, 0.1, 0.24);
    });
    on(12.8 * T, zq + 0.65, 0, B => {
      P.barrel(B, 0, 0, 0.84, 0.29, { hex: '#8a7258' });
      P.barrel(B, 0.62, 0.06, 0.84, 0.29, { hex: '#7a6a58' });
      P.basket(B, 1.2, 0.05, 0.3, 'fish');
      P.basket(B, -0.6, 0.1, 0.27, 'fish');
    });
    on(16.6 * T, zq + 0.62, -0.06, B => P.netRack(B, 2.3));
    on(18.6 * T, zq + 0.6, 0, B => {
      P.crate(B, 0, 0, 0.66);
      P.sack(B, 0.7, 0.02, 0.32);
      P.ropeCoil(B, 0, 0.66, 0, 0.2);
    });
    lampAt(api, Q, 8.45 * T, zq + 0.35, 0, 'harbor');
    lampAt(api, Q, 11.6 * T, zq + 0.35, 0, 'harbor');
    // 店の横の街灯
    const S = api.cluster('qs-lamps', 14);
    for (const [x, z] of [[8.1, 5.8], [13.92, 5.8]]) lampAt(api, S, x * T, z * T, 0, 'harbor');
    P.bunting(S, [8.05 * T, 4.4, 5.3 * T], [13.95 * T, 4.4, 5.3 * T], 0.3, ['#3f7fb3', '#f6f2e6', '#e8a03c', '#f6f2e6']);
    // 泊まる舟(波に揺れる)
    const boats = [['boatA', 18.55 * T, 14.1 * T, 0.12, 0], ['boatB', 23.3 * T, 13.2 * T, 2.95, 1.7], ['boatC', 8.0 * T, 14.9 * T, 1.4, 3.1], ['boatA', 14.0 * T, 15.6 * T, -1.2, 4.4]];
    api.updaters.push(() => {
      const t = X.env.t || 0;
      for (const [k, x, z, yaw, ph] of boats) X.props.stamp(k, x, wy - 0.2 + 0.05 * Math.sin(t * 1.1 + ph), z, yaw + 0.03 * Math.sin(t * 0.5 + ph), 1, 0.03 * Math.sin(t * 0.9 + ph * 2), 0.045 * Math.sin(t * 1.3 + ph));
    });
    skyline(api, 'qs-back', [
      [4, -4, 5, 5, 4.6, 0.05, 0], [10.4, -5.4, 4.6, 4.6, 6.2, 0, 1], [17, -4.6, 5, 5, 5.0, 0.08, 2], [24, -5.2, 5, 5, 6.6, 0, 3], [31, -4.2, 5, 5, 4.8, -0.1, 4], [38, -5, 5, 5, 6.0, 0, 6], [44.6, -4, 5, 5, 4.6, -0.2, 5], [14, -11, 5, 5, 8.0, 0, 3], [28, -11.5, 5, 5, 8.6, 0, 0],
    ], { mat: 'plaster', walls: [QW, '#efe6d2', QW, '#e9dcc4'], roof: 'tile', roofs: [QB, '#4d8bbb'], frame: '#4d8bbb', arch: true, flat: true, seed: 63 });
  };
  X.props.kit('boatA', B => P.boat(B, 4.2, '#3f7fb3', '#f2efe6', { oars: true }));
  X.props.kit('boatB', B => P.boat(B, 5.6, '#e9e2d2', '#c4553a', { mast: 4.4, sail: '#efe0c0' }));
  X.props.kit('boatC', B => P.boat(B, 3.6, '#c97a45', '#4a6a4a', { oars: true }));

  // ======================================================================
  // ルナリア: 白木・丸窓・提灯の月兎の郷
  // ======================================================================
  const LU = { white: '#e9e3da', plaster: '#f3efe9', roof: '#625f92', wood: '#5a4a6c', gold: '#d8b25a' };
  const rw = (x, o) => ({ t: 'win', x, y: 0.85, w: 1.1, h: 1.1, round: true, frame: LU.wood, nx: 3, ny: 3, tint: '#fff0d8', dp: 0.14, ...o });
  // 反りのある瓦屋根と、棟の月飾り
  const moonRoof = (B, w, d, y, rise, o = {}) => {
    const r = P.gable(B, { w, d, y, rise, over: 0.78, verge: 0.6, mat: 'tile', hex: LU.roof, flare: 0.62, belly: -0.2, barge: LU.white, cap: '#8f8bb8', sag: -0.1, par: 0.12, under: LU.white, ...o });
    B.mat('metal', LU.gold, { gloss: 0.55 });
    for (const s of [-1, 1]) {
      B.at(s * (r.L - 0.16), r.yr, 0, 0, () => {
        B.lathe([[0.1, 0], [0.07, 0.14], [0.1, 0.2], [0.03, 0.26]], 8);
        B.move(0, 0.52, -0.04);
        B.rotZ(PI / 2 - s * 0.18);
        B.extrude(P.shapes.moon(0.3), 0.08);
      });
    }
    return r;
  };
  const lunaria = {};
  lunaria.shop = L => {
    const { B } = L;
    B.mat('ashlar', '#b9b6c4', { par: 0.4 });
    B.box(0, -0.3, -0.2, 7.3, 0.55, 4.3, 0.05, 'x');
    B.save(() => {
      B.move(0, 0.2, -0.55);
      house(B, {
        w: 6.4, d: 3.1, h1: 2.65, floor: 0.3, base: { mat: 'plank', hex: LU.wood, h: 0.05 },
        wall1: { mat: 'plaster', hex: LU.plaster }, frame1: LU.white, brace1: false,
        front: [rw(-2.25), { gap: 1, x: 0, y: 0, w: 2.3, h: 2.15, dp: 0.75, fill: lunaCounter }, rw(2.25)],
        right: [rw(0, { w: 1.2, h: 1.2 })], left: [rw(0, { w: 1.2, h: 1.2 })], back: [rw(-1.6), rw(1.6)],
        roof: { type: 'none' },
      });
      moonRoof(B, 6.4, 3.1, 2.95, 1.75);
      for (const s of [-1, 1]) B.at(s * 3.2, 0, 0, (s * PI) / 2, () => {
        B.mat('plaster', LU.plaster);
        P.wall(B, -1.55, 1.55, 2.94, 2.95, [], x => 2.95 + 1.7 * (1 - Math.abs(x) / 1.55) - 0.2 * Math.sin((1 - Math.abs(x) / 1.55) * PI));
      });
      // 小さな二階の月見櫓
      B.at(0, 4.7, 0, 0, () => {
        B.mat('plaster', LU.plaster);
        B.box(0, -1.2, 0, 2.5, 1.22, 1.9);
        house(B, { w: 2.5, d: 1.9, h1: 1.35, floor: 0, base: { mat: null }, wall1: { mat: 'plaster', hex: LU.plaster }, frame1: LU.white, brace1: false, front: [rw(0, { y: 0.22, w: 0.9, h: 0.9 })], right: [rw(0, { y: 0.25, w: 0.75, h: 0.75 })], left: [rw(0, { y: 0.25, w: 0.75, h: 0.75 })], back: [], roof: { type: 'none' } });
        moonRoof(B, 2.5, 1.9, 1.35, 1.05, { over: 0.55, verge: 0.45, flare: 0.42, seg: 4 });
        for (const s of [-1, 1]) B.at(s * 1.25, 0, 0, (s * PI) / 2, () => {
          B.mat('plaster', LU.plaster);
          P.wall(B, -0.95, 0.95, 1.34, 1.35, [], x => 1.35 + 0.95 * (1 - Math.abs(x) / 0.95));
        });
      });
    });
    // 縁側と手すり、軒の提灯
    B.mat('plank', '#cdbfa8');
    B.box(0, 0.2, 1.45, 7.0, 0.2, 0.95, 0.025, 'x');
    B.mat('ashlar', '#b9b6c4', { par: 0.4 });
    B.box(0, -0.1, 2.12, 2.4, 0.3, 0.4, 0.04, 'x');
    B.mat('timber', LU.white);
    for (const x of [-3.35, -1.3, 1.3, 3.35]) B.box(x, 0.4, 1.8, 0.13, 2.55, 0.13, 0.02);
    B.box(0, 2.78, 1.8, 6.95, 0.16, 0.14, 0.02, 'x');
    for (const s of [-1, 1]) for (const y of [0.72, 1.05]) B.beam([s * 1.32, y, 1.82], [s * 3.33, y, 1.82], 0.06, 0.07, 0.01);
    for (const x of [-2.75, -1.9, 1.9, 2.75]) P.paperLamp(B, x, 2.74, 1.8, 0.17);
    for (const x of [-0.75, 0.75]) P.paperLamp(B, x, 2.78, 1.8, 0.22, '#ffcf96');
    // のれん
    for (let i = 0; i < 4; i++) P.banner(B, -0.84 + i * 0.56, 2.42, 0.98, 0.5, 0.62, '#4d4a8a', i === 1 ? 'moon' : null, { pole: LU.wood });
    // 月と兎の看板
    P.roofSign(B, 0, 3.42, 1.72, 'moon', { text: 'shop', w: 2.0, h: 0.86, hex: '#3f3b72', roof: LU.roof, frame: LU.white });
    // 臼と杵・団子台
    B.at(-2.9, 0.4, 1.45, 0, () => mochi(B));
    B.at(2.75, 0.4, 1.42, 0, () => {
      P.table(B, 0, 0, 0.75, 0.5, 0.42, LU.white);
      B.at(0, 0.42, 0, 0, () => {
        B.mat('plaster', '#fbf8f0', { gloss: 0.35 });
        for (const [x, y, z] of [[-0.13, 0.08, 0.08], [0, 0.08, 0.08], [0.13, 0.08, 0.08], [-0.13, 0.08, -0.06], [0, 0.08, -0.06], [0.13, 0.08, -0.06], [-0.07, 0.2, 0.01], [0.07, 0.2, 0.01], [0, 0.31, 0.01]]) B.ball(x, y, z, 0.075, 0.07, 0.075, 7);
      });
      susuki(B, 0.62, 0.0, 0.1, 7);
    });
    L.lamp(0, 2.3, 2.1, 8, [2.5, 1.7, 0.95], 0);
    for (const x of [-2.4, 2.4]) L.lamp(x, 2.4, 2.0, 5, [2.2, 1.5, 0.85], 0.8);
  };
  const lunaCounter = (B, q, D) => {
    const w = q.w;
    const h = q.h;
    B.mat('plank', '#8f7f9a');
    B.quad([-w / 2, 0, 0], [w / 2, 0, 0], [w / 2, h, 0], [-w / 2, h, 0], null, [0, 0, 1]);
    B.mat('plank', '#cdbfa8');
    for (const y of [1.15, 1.6]) B.box(0, y, 0.16, w, 0.04, 0.3, 0, 'x');
    B.at(0, 1.19, 0.16, 0, () => P.goods(B, 'potion', w * 0.42, 0.1));
    B.at(0, 1.64, 0.16, 0, () => P.goods(B, 'cloth', w * 0.42, 0.13));
    B.box(0, 0.12, D - 0.1, w, 0.75, 0.4, 0.02, 'x');
    B.at(-0.5, 0.88, D - 0.1, 0, () => P.goods(B, 'mochi', 0.26, 0.14));
    B.at(0.5, 0.88, D - 0.1, 0, () => P.goods(B, 'mochi', 0.26, 0.14));
  };
  // 臼と杵
  const mochi = B => {
    B.mat('timber', '#b98f62');
    B.lathe([[0.3, 0], [0.26, 0.2], [0.34, 0.52], [0.36, 0.58], [0.28, 0.58], [0.2, 0.46], [0, 0.44]], 12);
    B.mat('plaster', '#fbf8f0', { gloss: 0.35 });
    B.ball(0, 0.5, 0, 0.21, 0.1, 0.21, 9, 0.1);
    B.mat('timber', '#d8c09a');
    B.beam([0.05, 0.62, 0.02], [0.62, 1.12, 0.16], 0.05, 0.05, 0.01);
    B.beam([-0.02, 0.42, 0.03], [0.12, 0.95, 0.03], 0.15, 0.15, 0.02);
  };
  // 薄の穂
  const susuki = (B, x, y, z, n = 9) => {
    B.at(x, y, z, 0, () => {
      B.mat('plaster', '#8f8bb8', { gloss: 0.3 });
      B.lathe([[0.09, 0], [0.13, 0.12], [0.07, 0.3], [0.09, 0.34]], 9);
      for (let i = 0; i < n; i++) {
        const a = i * 2.4;
        const l = 0.75 + 0.35 * B.rnd();
        const c = Math.cos(a) * 0.3;
        const s = Math.sin(a) * 0.3;
        B.mat('leaf', '#a8a86a', { kind: 5, flex: 0.1 });
        B.tube([[0, 0.3, 0], [c * 0.4, 0.3 + l * 0.6, s * 0.4], [c, 0.3 + l * 0.95, s]], 0.008, 3);
        B.mat('leaf', '#efe2c4', { kind: 5, flex: 0.4 });
        B.tube([[c, 0.3 + l * 0.95, s], [c * 1.35, 0.3 + l * 1.12, s * 1.35], [c * 1.9, 0.3 + l * 1.1, s * 1.9]], t => 0.032 * (1 - t * 0.8), 4);
      }
    });
  };
  // 兎の塚家: 草の丘に丸い扉
  const burrow = (B, s, hue) => {
    B.scale(s);
    B.mat('leaf', '#5f7f56', { kind: 0 });
    B.kind = 0;
    B.ball(0, 0.1, -0.6, 2.5, 1.95, 2.2, 16, 0.12);
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7;
      B.leaves(Math.cos(a) * 1.9, 0.9 + 0.7 * Math.sin(i * 1.7), -0.6 + Math.sin(a) * 1.5, 0.7, 0.4, 0.6, 16, 0.16, ['#6f9a62', '#5a8458', '#87ad70']);
    }
    B.at(0, 0, 1.42, 0, () => {
      B.mat('plaster', LU.plaster);
      P.wall(B, -1.2, 1.2, 0, 1.95, [{ x: 0, y: 0.1, w: 1.35, h: 1.35, round: true, fill: (b, q, D) => {
        b.mat('plank', hue);
        b.at(0, 0.675, 0.02, 0, () => b.extrude(P.shapes.disc(0.675, 20), 0.05));
        b.mat('metal', LU.gold);
        b.ball(0.4, 0.68, 0.08, 0.045, 0.045, 0.04, 6);
        b.at(0, 0.92, 0.06, 0, () => b.extrude(P.shapes.moon(0.17), 0.04));
      } }], x => 1.95 + 0.42 * Math.sqrt(Math.max(0, 1 - Math.pow(x / 1.2, 2))));
      B.mat('timber', LU.white);
      const p = [];
      for (let i = 0; i <= 12; i++) {
        const t = PI - (i / 12) * PI;
        p.push([Math.cos(t) * 1.26, 1.9 + Math.sin(t) * 0.5, 0.05]);
      }
      B.tube([[-1.26, 0, 0.05], ...p, [1.26, 0, 0.05]], 0.09, 6);
      P.paperLamp(B, 0.98, 1.95, 0.35, 0.16);
      B.mat('ashlar', '#b9b6c4');
      B.box(0, -0.12, 0.45, 1.7, 0.2, 0.7, 0.04, 'x');
    });
    P.chimney(B, -0.9, -0.9, 1.2, 2.5, 0.4, { hex: '#b9b6c4' });
  };
  const lunariaTown = (zone, api) => {
    lot(api, 'lu-shop', 17, 3, 5, 3, 0, lunaria.shop, 1);
    const T = TM;
    // 池の月見台: 白木の床と丸い格子の衝立
    const V = api.cluster('lu-stage', 5);
    const px = 6 * T;
    const pz = 5.5 * T;
    V.groundY = W.waterY;
    V.at(px, W.waterY, pz, 0, B => {
      B.mat('timber', LU.wood);
      for (const a of [-1, 1]) for (const b of [-1, 1]) B.cyl(a * 1.35, -0.9, b * 1.0, 0.13, 0.13, 1.35, 8);
      B.mat('plank', '#d8ccb8');
      B.box(0, 0.44, 0, 3.2, 0.12, 2.5, 0.02, 'x');
      B.mat('timber', LU.white);
      for (const a of [-1, 1]) for (const b of [-1, 1]) B.box(a * 1.35, 0.55, b * 1.0, 0.13, 2.25, 0.13, 0.02);
      for (const a of [-1, 1]) B.beam([a * 1.36, 0.98, -1], [a * 1.36, 0.98, 1], 0.07, 0.07, 0.01);
      // 丸窓の衝立
      B.at(0, 0.55, -1.0, 0, () => {
        B.mat('plaster', LU.plaster);
        P.wall(B, -1.3, 1.3, 0, 2.2, [{ x: 0, y: 0.3, w: 1.6, h: 1.6, round: true, dp: 0.08 }], null, 0.08);
        const pts = [];
        for (let i = 0; i <= 22; i++) pts.push([Math.cos((i / 22) * PI * 2) * 0.82, 1.1 + Math.sin((i / 22) * PI * 2) * 0.82, 0.02]);
        B.mat('timber', LU.wood);
        B.tube(pts, 0.05, 6);
      });
      moonRoof(B, 2.9, 2.3, 2.75, 1.05, { over: 0.55, verge: 0.45, flare: 0.46, seg: 5 });
      for (const a of [-1, 1]) P.paperLamp(B, a * 1.35, 2.72, 1.12, 0.17);
      B.at(-0.6, 0.56, 0.3, 0, () => {
        P.table(B, 0, 0, 0.7, 0.45, 0.3, LU.wood);
        B.at(0, 0.3, 0, 0, () => P.goods(B, 'mochi', 0.2, 0.12));
      });
      susuki(B, 0.95, 0.56, 0.75, 9);
    });
    api.lamp(px, W.waterY + 2.2, pz + 1, 7, 2.3, 1.6, 0.9);
    // 街道に沿う提灯の列(縁の木のタイル)
    const S = api.cluster('lu-lamps', 9);
    const posts = [[3.5, 0.62], [8.5, 0.62], [13.5, 0.62], [22.8, 0.62], [25.4, 6.5], [25.4, 12.5], [18.5, 17.4], [7.5, 17.4], [0.6, 12.5], [0.6, 6.5]];
    posts.forEach(([x, z], i) => lampAt(api, S, x * T, z * T, z < 1 ? 0 : z > 17 ? PI : x < 1 ? PI / 2 : -PI / 2, 'moon'));
    // 提灯の綱
    for (const [a, b] of [[[8.5, 0.62], [13.5, 0.62]], [[3.5, 0.62], [8.5, 0.62]]]) {
      const A = [a[0] * T, W.heightAt(a[0] * T, a[1] * T) + 2.36, a[1] * T];
      const C = [b[0] * T, W.heightAt(b[0] * T, b[1] * T) + 2.36, b[1] * T];
      const pts = [];
      for (let i = 0; i <= 10; i++) pts.push([lerp(A[0], C[0], i / 10), lerp(A[1], C[1], i / 10) - 0.4 * 4 * (i / 10) * (1 - i / 10), A[2]]);
      S.mat('cloth', '#4a3b58');
      S.tube(pts, 0.012, 4);
      for (const i of [2, 5, 8]) P.paperLamp(S, pts[i][0], pts[i][1], pts[i][2], 0.13, ['#ffe2b0', '#ffc8d8', '#d8dcff'][i % 3]);
    }
    // 兎の塚家(木立の向こう)
    const H = api.cluster('lu-burrows', 12);
    H.noShadow = true;
    for (const [x, z, yaw, s, c] of [[14.5, -3.6, 0.1, 1.15, '#7a4a8a'], [23, -4.2, -0.15, 1.3, '#4a6a9a'], [-3.8, 8, 1.5, 1.2, '#a85a5a'], [45.2, 13.5, -1.6, 1.25, '#4a8a7a'], [45.5, 22, -1.7, 1.1, '#7a4a8a'], [13, 32.4, 3.0, 1.2, '#a8784a'], [26, 32.6, 3.2, 1.15, '#4a6a9a']]) {
      X.landmarks.push({ x, z, r: 4.2 });
      const y = W.anyHeight(x, z);
      H.at(x, y - 0.15, z, yaw, B => burrow(B, s, c));
      api.smoke(x - 0.9 * s * Math.cos(yaw), y + 2.9 * s, z, 4, 0.3, [0.7, 0.68, 0.8]);
    }
  };

  const TOWNS = { alba_town: albaTown, brenzal_town: brenzalTown, terce_town: terceTown, quinsia: quinsiaTown, lunaria: lunariaTown };
  X.props.towns = { TOWNS, archGate, house, lot, spot, lampAt, dormer, shopWindow, spring, framing, openings };
  X.props.site((zone, api) => {
    const f = TOWNS[G.world.zoneId];
    if (f) f(zone, api);
  });
})();
