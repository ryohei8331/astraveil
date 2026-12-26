'use strict';
// ASTRAVEIL フル3D: 調べられる物・落とし物・特別なタイル(橋・水晶・星鋼の門・月の門)。
// ゲーム側の物(G.world.entities の prop / pickup)と地図の升目を読むだけで、状態は一切書き換えない。
//   動かない体   … ゾーンを組み立てる時にまとめて焼く(X.props.site)
//   動く体と印   … 型(X.props.kit)を毎フレーム置く(X.props.stamp)
// 名札は 2D の絵と同じ言葉・同じ優先度で出す。
(() => {
  const X = G.gfx;
  const PR = X.props;
  if (!PR || !PR.parts) return;
  const P = PR.parts;
  const W = X.world;
  const { WOOD, STONE, shapes } = P;
  const T = 1.6; // 升目の大きさ(m)
  const PI = Math.PI;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t);

  // ======== 物の見分け ========
  const zoneOf = () => G.DATA.zones[G.world.zoneId] || {};
  const info = new WeakMap();
  const infoOf = e => {
    let p = info.get(e);
    if (p !== undefined) return p;
    p = null;
    if (e.melody) p = { type: 'melody' };
    else {
      for (const q of zoneOf().props || []) {
        if (q.x * 32 + 16 === e.x && q.y * 32 + 16 === e.y && (!e.type || e.type === q.type)) {
          p = q;
          break;
        }
      }
      if (!p && e.type) p = { type: e.type };
    }
    info.set(e, p);
    return p;
  };
  const flag = id => !!(id && G.quests.flags[id]);
  const met = c => !c || !G.quests.conds[c] || !!G.quests.conds[c]();
  const moonOpen = () => G.time.isFullMoon() && G.time.isNight();
  const tileAt = (x, y) => (((zoneOf().map || [])[y] || '')[x] || ' ');

  // ======== 立て札・石板 ========
  const plankSign = (B, w, h, y, z, hex, rot) => {
    B.at(0, y, z, 0, () => {
      if (rot) B.rotZ(rot);
      B.mat('plank', hex);
      B.box(0, 0, 0, w, h, 0.06, 0.012, 'x');
    });
  };
  // 書き物の板: 屋根つきの一枚板に、墨の行と結んだ布
  const signWood = (B, o = {}) => {
    B.mat('rubble', STONE.warm, { par: 0.7 });
    B.lathe([[0.2, -0.12], [0.18, 0.1], [0.1, 0.17], [0, 0.18]], 8);
    B.mat('timber', o.post || WOOD.mid);
    B.box(0, 0, 0, 0.11, 1.66, 0.11, 0.02);
    plankSign(B, 1.02, 0.62, 0.86, 0.09, o.board || '#c09a68', -0.02);
    B.at(0, 0.86, 0.09, 0, () => {
      B.rotZ(-0.02);
      B.decal('ledger', 0, 0.31, 0.034, 0.9, 0.52, o.board || '#c09a68', { par: 1 });
      B.mat('timber', o.post || WOOD.dark);
      for (const s of [-1, 1]) B.box(s * 0.5, -0.03, 0.01, 0.07, 0.68, 0.09, 0.012);
      B.near(() => {
        B.mat('metal', '#50535a', { par: 0.4 });
        for (const s of [-1, 1]) for (const y of [0.08, 0.5]) B.ball(s * 0.5, y, 0.06, 0.018, 0.018, 0.014, 5);
      });
    });
    P.gable(B, { w: 1.1, d: 0.14, y: 1.6, rise: 0.1, over: 0.1, verge: 0.05, mat: 'shingle', hex: o.roof || '#7c5a44', barge: o.post || WOOD.dark, seg: 3, rows: 3, par: 0.6 });
    if (o.arrow) {
      // 行き先の矢羽根
      B.at(0, 0.5, 0.08, 0, () => {
        B.rotZ(0.05);
        B.mat('plank', '#a87c4c');
        B.extrude([[-0.46, 0], [0.34, 0], [0.5, 0.1], [0.34, 0.2], [-0.46, 0.2], [-0.4, 0.1]], 0.045);
      });
    }
    if (o.ribbon) {
      B.mat('cloth', o.ribbon, { flex: 0.5 });
      B.quad([0.06, 1.42, 0.02], [0.06, 1.3, 0.02], [0.44, 1.2, 0.02], [0.44, 1.34, 0.02], null, [0, 0, 1]);
    }
    P.flowers(B, 0.2, 0.04, 0.12, 0.3, 0.14, 0.2, o.flowers || 'white', 6, 4, 0.05);
  };
  // 白木の丸札(月兎の郷)
  const signMoon = B => {
    B.mat('ashlar', '#b9b6c4', { par: 0.4 });
    B.lathe([[0.22, -0.12], [0.2, 0.08], [0.12, 0.14], [0, 0.15]], 9);
    B.mat('timber', '#efe9df');
    B.box(0, 0, 0, 0.1, 1.55, 0.1, 0.02);
    B.at(0, 1.12, 0.09, 0, () => {
      B.mat('plank', '#e9dcc4');
      B.extrude(shapes.disc(0.42, 20), 0.06);
      B.decal('text', 0, -0.02, 0.034, 0.52, 0.5, '#e9dcc4', { par: 0 });
      const pts = [];
      for (let i = 0; i <= 20; i++) pts.push([Math.cos((i / 20) * PI * 2) * 0.43, Math.sin((i / 20) * PI * 2) * 0.43, 0]);
      B.mat('timber', '#5a4a6c');
      B.tube(pts, 0.035, 6);
      for (let i = 0; i < 4; i++) B.box(0, -0.2 + i * 0.13, 0.03, 0.4 - 0.1 * (i % 2), 0.025, 0.012);
      B.mat('metal', '#d8b25a', { gloss: 0.5 });
      B.at(0, 0.5, 0, 0, () => {
        B.rotZ(PI / 2);
        B.extrude(shapes.moon(0.13), 0.05);
      });
    });
    B.mat('timber', '#efe9df');
    B.beam([0, 1.46, 0], [0.42, 1.52, 0.02], 0.05, 0.05, 0.01);
    P.paperLamp(B, 0.38, 1.5, 0.02, 0.1);
  };
  // 光る文字の石板。hue は文字の色
  const slab = (B, hue, o = {}) => {
    const c = o.stone || '#8f959e';
    B.mat('ashlar', c, { par: o.moss === undefined ? 0.6 : o.moss });
    B.box(0, -0.2, 0, 1.15, 0.36, 0.55, 0.05);
    B.at(0, 0.14, 0, 0, () => {
      B.rotX(-0.08);
      const h = o.h || 1.25;
      const pts = [[-0.42, 0], [0.42, 0], [0.44, h * 0.82], [0.3, h * 0.97], [0.05, h], [-0.28, h * 0.93], [-0.45, h * 0.76]];
      B.extrude(pts, 0.2, 0.03);
      B.decal(o.mark || 'moonmark', 0, h * 0.7, 0.112, 0.44, 0.44, hue, { rune: true, par: 1 });
      B.decal('text', 0, h * 0.3, 0.112, 0.6, 0.55, hue, { rune: true, par: 0.7 });
    });
    P.rock(B, 0.6, 0.02, 0.1, 0.18, c);
    P.rock(B, -0.62, 0, -0.08, 0.24, c);
    if (!o.dry) B.leaves(-0.5, 0.18, 0.18, 0.24, 0.14, 0.14, 12, 0.09, ['#5f8a4a', '#7fa85a', '#4a7040']);
  };
  // 星鋼紀の表示盤: 黒鋼の台と、宙に光る面
  const console_ = (B, hue = '#6fe6ff') => {
    B.mat('metal', '#3d4757', { gloss: 0.55, par: 0.25 });
    B.lathe([[0.42, -0.1], [0.4, 0.08], [0.3, 0.12], [0.2, 0.2], [0.13, 0.8], [0.2, 0.95]], 6, { flat: true });
    B.glow('gem', hue, 0.8);
    B.lathe([[0.31, 0.125], [0.22, 0.2]], 6, { flat: true });
    B.at(0, 0.98, 0.02, 0, () => {
      B.rotX(-0.55);
      B.mat('metal', '#566277', { gloss: 0.6 });
      B.box(0, -0.03, -0.03, 0.98, 0.66, 0.08, 0.02);
      B.mat('metal', '#141b26', { gloss: 0.9 });
      B.box(0, 0.02, 0.0, 0.88, 0.56, 0.05);
      B.decal('text', 0.08, 0.3, 0.032, 0.66, 0.5, hue, { rune: true, par: 1 });
      B.decal('starmark', -0.34, 0.45, 0.033, 0.2, 0.2, '#ffb060', { rune: true, par: 1 });
    });
  };
  // 六つの記録の碑: 六角の柱に、六つの印の輪
  const records = B => {
    B.mat('ashlar', '#6f7884', { par: 0.25 });
    B.lathe([[1.02, -0.12], [1.0, 0.07], [0.84, 0.1], [0.82, 0.2], [0, 0.2]], 6, { flat: true });
    B.mat('metal', '#46526a', { gloss: 0.5, par: 0.35 });
    B.at(0, 0.18, 0, 0, () => {
      B.extrude([[-0.58, 0], [0.58, 0], [0.66, 0.3], [0.66, 1.75], [0.36, 2.12], [-0.36, 2.12], [-0.66, 1.75], [-0.66, 0.3]], 0.3, 0.05);
      for (const s of [0, PI]) {
        B.at(0, 0, 0, s, () => {
          B.decal('six', 0, 1.36, 0.165, 1.02, 1.02, '#7fe8ff', { rune: true, par: 1 });
          B.decal('text', 0, 0.5, 0.165, 0.78, 0.48, '#7fe8ff', { rune: true, par: 0.6 });
        });
      }
      B.glow('gem', '#7fe8ff', 0.9);
      for (const s of [-1, 1]) B.box(s * 0.72, 0.42, 0, 0.05, 1.2, 0.12);
    });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2 + PI / 6;
      B.mat('metal', '#5b6a84', { gloss: 0.5, par: 0.3 });
      B.at(Math.cos(a) * 0.78, 0.08, Math.sin(a) * 0.78, -a, () => B.lathe([[0.09, 0], [0.08, 0.2], [0.05, 0.24], [0, 0.24]], 6, { flat: true }));
    }
  };
  const board = B => {
    for (const s of [-1, 1]) {
      B.mat('rubble', STONE.warm, { par: 0.7 });
      B.lathe([[0.2, -0.1], [0.18, 0.12], [0, 0.16]], 8);
      B.mat('timber', WOOD.mid);
      B.box(s * 0.92, -0.1, 0, 0.13, 2.05, 0.13, 0.022);
      B.beam([s * 0.92, 0.5, 0.05], [s * 0.92, 0.02, 0.42], 0.08, 0.08, 0.012);
    }
    B.mat('plank', '#b08656');
    B.box(0, 0.72, 0, 1.76, 1.08, 0.06, 0, 'x');
    B.mat('timber', WOOD.dark);
    B.box(0, 0.66, 0.02, 1.8, 0.08, 0.12, 0.015, 'x');
    B.box(0, 1.76, 0.02, 1.8, 0.08, 0.12, 0.015, 'x');
    // 貼り紙: 少しずつ傾き、端がめくれる
    const notes = [[-0.6, 1.46, 0.42, 0.38, 'paperA', -0.05], [-0.12, 1.48, 0.36, 0.34, 'paperB', 0.06], [0.36, 1.42, 0.34, 0.46, 'paperC', 0.02], [0.7, 1.5, 0.24, 0.3, 'paperA', -0.07], [-0.55, 1.0, 0.36, 0.32, 'paperC', 0.05], [-0.08, 0.98, 0.34, 0.4, 'paperA', -0.04], [0.46, 0.94, 0.44, 0.34, 'paperB', 0.03]];
    notes.forEach(([x, y, w, h, k, r], i) => {
      B.at(x, y, 0.045 + 0.004 * i, 0, () => {
        B.rotZ(r);
        B.decal(k, 0, 0, 0, w, h, '#f3e8cb', { layer: 'plaster', flex: 0 });
        B.mat('metal', i % 2 ? '#c8402e' : '#d8a63a', { gloss: 0.4 });
        B.ball(0, h / 2 - 0.03, 0.012, 0.022, 0.022, 0.018, 6);
      });
    });
    P.gable(B, { w: 1.95, d: 0.36, y: 1.98, rise: 0.3, over: 0.22, verge: 0.12, mat: 'shingle', hex: '#8a4a34', barge: WOOD.dark, seg: 5, rows: 4, par: 0.5 });
    B.at(0, 1.98, 0.3, 0, () => {
      B.mat('plank', '#5b3a28');
      B.box(0, -0.12, 0, 0.62, 0.28, 0.05, 0.012, 'x');
      B.decal('notice', 0, 0.02, 0.03, 0.42, 0.42, '#5b3a28');
    });
    P.flowers(B, -0.92, 0.05, 0.16, 0.34, 0.16, 0.24, 'warm', 8, 5, 0.05);
    P.flowers(B, 0.95, 0.05, 0.14, 0.34, 0.16, 0.24, 'white', 8, 5, 0.05);
  };
  // 休憩所: 石で囲んだ焚き火、三脚の鍋、腰かけ丸太と敷物
  const camp = B => {
    B.mat('rubble', '#3a332c', { par: 0 });
    B.lathe([[0.62, 0.0], [0.5, 0.05], [0.2, 0.09], [0, 0.1]], 12);
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * PI * 2;
      P.rock(B, Math.cos(a) * 0.62, 0.06, Math.sin(a) * 0.62, 0.15 + 0.05 * B.rnd(), i % 3 ? '#8f887c' : '#a39a88', 0.8, 0.35);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2 + 0.3;
      B.mat('timber', i % 2 ? '#4a3222' : '#6b4a32');
      B.tube([[Math.cos(a) * 0.46, 0.08, Math.sin(a) * 0.46], [Math.cos(a) * 0.05, 0.42, Math.sin(a) * 0.05]], 0.052, 6);
    }
    B.glow('ember', '#ff8a30', 1);
    B.ball(0, 0.08, 0, 0.3, 0.07, 0.3, 9, 0.3);
    // 三脚と鍋
    B.mat('timber', WOOD.mid);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2 + 0.6;
      B.tube([[Math.cos(a) * 0.86, 0, Math.sin(a) * 0.86], [Math.cos(a) * -0.05, 1.42, Math.sin(a) * -0.05]], 0.032, 5);
    }
    B.mat('metal', '#50535a', { par: 0.3 });
    B.cyl(0, 0.92, 0, 0.012, 0.012, 0.42, 4, false);
    B.mat('metal', '#3f434b', { gloss: 0.5, par: 0.3 });
    B.lathe([[0, 0.6], [0.14, 0.62], [0.2, 0.72], [0.19, 0.84], [0.215, 0.87], [0.19, 0.88], [0.17, 0.8], [0, 0.79]], 12);
    B.mat('plaster', '#c98a4a', { gloss: 0.3 });
    B.quad([-0.12, 0.83, 0.12], [0.12, 0.83, 0.12], [0.12, 0.83, -0.12], [-0.12, 0.83, -0.12], null, [0, 1, 0]);
  };
  // 丸太の腰かけは通り抜けの邪魔にならない細さで、火の奥に一本
  const logSeat = B => {
    B.mat('timber', '#7d5a3e', { par: 0.6 });
    B.at(0, 0.2, 0, 0, () => {
      B.rotZ(PI / 2);
      B.lathe([[0, -0.68], [0.18, -0.68], [0.19, 0], [0.17, 0.68], [0, 0.68]], 10);
    });
    B.mat('cloth', '#3f7d88');
    B.at(-0.15, 0.385, 0, 0, () => B.box(0, 0, 0, 0.6, 0.025, 0.36));
    B.box(-0.15, 0.2, 0.19, 0.6, 0.19, 0.02);
  };

  // 迫石ひとつ: 中心まわりの角度 a0..a1、内外の半径 r0..r1 のくさび形
  const wedge = (B, r0, r1, a0, a1, d, bev = 0.03) => {
    const am = (a0 + a1) / 2;
    const pt = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
    B.extrude([pt(r0, a0), pt(r1, a0), pt(r1 * 1.012, am), pt(r1, a1), pt(r0, a1), pt(r0, am)], d, bev);
  };

  // ======== 転移の輪 ========
  const RING = {
    stone: { a: '#a39a88', b: '#8f887c', moss: 0.6, metal: '#b58d4c', glow: [0.35, 1.0, 0.86] },
    moon: { a: '#e2dfe8', b: '#c3bfd4', moss: 0.15, metal: '#d8b25a', glow: [0.72, 0.62, 1.15] },
    abyss: { a: '#5a7884', b: '#48626e', moss: 0.5, metal: '#8fb0a8', glow: [0.3, 0.8, 1.25] },
    steel: { a: '#5b6a84', b: '#46526a', moss: 0, metal: '#c98a4a', glow: [0.4, 0.95, 1.2] },
  };
  const RY = 1.3; // 輪の中心の高さ
  const ring = (B, st) => {
    B.mat('ashlar', st.b, { par: st.moss });
    B.lathe([[1.42, -0.2], [1.4, 0.05], [1.3, 0.07], [0, 0.075]], 20);
    B.mat('metal', st.metal, { gloss: 0.4 });
    B.lathe([[1.16, 0.076], [1.12, 0.088], [1.06, 0.088], [1.02, 0.076]], 24);
    B.at(0, RY, -0.12, 0, () => {
      const n = 14;
      for (let i = 0; i < n; i++) {
        const key = i % 7 === 3;
        B.mat('ashlar', i % 2 ? st.a : st.b, { par: st.moss });
        B.tone(0.92 + 0.16 * B.rnd(), () => wedge(B, 1.0, key ? 1.42 : 1.32, (i / n) * PI * 2 + 0.008, ((i + 1) / n) * PI * 2 - 0.008, key ? 0.42 : 0.34));
      }
      const pts = [];
      for (let i = 0; i <= 28; i++) pts.push([Math.cos((i / 28) * PI * 2) * 0.99, Math.sin((i / 28) * PI * 2) * 0.99, 0]);
      B.mat('metal', st.metal, { gloss: 0.45 });
      B.tube(pts, 0.035, 6);
    });
    // 根もとの支え石
    for (const s of [-1, 1]) {
      B.mat('ashlar', st.b, { par: st.moss });
      B.box(s * 0.92, 0, -0.12, 0.5, 0.42, 0.56, 0.05);
      if (st.moss > 0.3) P.rock(B, s * 1.3, 0.04, 0.2, 0.2, st.a);
    }
    if (st.moss > 0.3) B.leaves(-1.12, 0.85, 0.05, 0.2, 0.6, 0.16, 26, 0.09, ['#5f8a4a', '#7fa85a', '#4a7040']);
  };
  // 床の封印(遺構の下の層へ)
  const floorSeal = B => {
    B.mat('metal', '#46526a', { gloss: 0.5, par: 0.25 });
    B.lathe([[1.62, -0.1], [1.6, 0.03], [1.5, 0.05], [1.36, 0.05], [1.34, 0.02], [0, 0.02]], 6, { flat: true });
    B.mat('metal', '#c98a4a', { gloss: 0.5 });
    B.lathe([[1.3, 0.021], [1.26, 0.05], [1.18, 0.05], [1.14, 0.021]], 24);
    B.at(0, 0.03, 0, 0, () => {
      B.rotX(-PI / 2);
      B.decal('six', 0, 0, 0.012, 1.7, 1.7, '#5d86a8', { rune: true, par: 0.35 });
    });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      B.mat('metal', '#5b6a84', { gloss: 0.5 });
      B.at(Math.cos(a) * 1.44, 0.03, Math.sin(a) * 1.44, -a, () => B.box(0, 0, 0, 0.16, 0.05, 0.3, 0.012));
    }
  };
  // 渦の膜(半径1の円板)。中心で uv=0
  PR.kit('_veil', B => {
    B.glow('veil', '#ffffff', 1);
    B.ms = 1;
    const c = B.v(0, 0, 0, 0, 0, 1, 0, 0);
    const n = 28;
    for (let i = 0; i < n; i++) B.v(Math.cos((i / n) * PI * 2), Math.sin((i / n) * PI * 2), 0, 0, 0, 1, Math.cos((i / n) * PI * 2), Math.sin((i / n) * PI * 2));
    for (let i = 0; i < n; i++) B.tri(c, c + 1 + i, c + 1 + ((i + 1) % n));
  });
  // 輪に刻まれた文字。道がひらいている間だけ灯る
  PR.kit('_ringrune', B => {
    for (const s of [0, PI]) {
      B.at(0, 0, 0, s, () => {
        for (let i = 0; i < 14; i++) {
          const a = ((i + 0.5) / 14) * PI * 2;
          B.at(Math.cos(a) * 1.16, Math.sin(a) * 1.16, 0, 0, () => {
            B.rotZ(a - PI / 2);
            B.decal('rune' + (i % 3), 0, 0, i % 7 === 3 ? 0.228 : 0.188, 0.24, 0.24, '#ffffff', { rune: true, par: 1 });
          });
        }
      });
    }
  });
  PR.kit('_lock', B => {
    for (const s of [0, PI]) B.at(0, 0, 0, s, () => B.decal('lock', 0, 0, 0.02, 0.62, 0.62, '#ffffff', { rune: true, par: 1 }));
  });

  // ======== 宝箱 ========
  const CW = 0.98;
  const CD = 0.62;
  const chestBox = B => {
    B.mat('plank', '#a0683a');
    const h = 0.42;
    const w = CW / 2;
    const d = CD / 2;
    B.box(0, 0.03, d - 0.03, CW, h - 0.03, 0.06, 0.01, 'x');
    B.box(0, 0.03, -d + 0.03, CW, h - 0.03, 0.06, 0.01, 'x');
    for (const s of [-1, 1]) B.box(s * (w - 0.03), 0.03, 0, 0.06, h - 0.03, CD - 0.1, 0.01, 'z');
    B.mat('cloth', '#6b2432');
    B.box(0, 0.1, 0, CW - 0.12, 0.06, CD - 0.12);
    B.mat('metal', '#c99a4a', { gloss: 0.5, par: 0.15 });
    for (const s of [-1, 1]) {
      B.box(s * 0.3, 0.0, d + 0.005, 0.085, h, 0.022, 0.006);
      for (const z of [-1, 1]) B.box(s * (w - 0.035), 0, z * (d - 0.035), 0.1, h + 0.005, 0.1, 0.012);
    }
    B.box(0, h - 0.055, d + 0.004, CW + 0.02, 0.05, 0.02, 0.005);
    B.box(0, 0.02, d + 0.004, CW + 0.02, 0.05, 0.02, 0.005);
    for (const s of [-1, 1]) B.at(s * (w + 0.012), 0.24, 0, 0, () => B.tube([[0, 0.04, -0.09], [s * 0.05, 0, -0.07], [s * 0.05, 0, 0.07], [0, 0.04, 0.09]], 0.014, 5));
  };
  const chestLid = B => {
    // 原点は奥の蝶番
    const r = CD / 2;
    const w = CW / 2;
    const arc = (k, x) => {
      const p = [];
      for (let i = 0; i <= 8; i++) {
        const t = (i / 8) * PI;
        p.push([x, Math.sin(t) * k * 0.86, r - Math.cos(t) * k]);
      }
      return p;
    };
    const strip = (k, x0, x1) => {
      const a = arc(k, x0);
      const b = arc(k, x1);
      for (let i = 0; i < 8; i++) {
        const t = ((i + 0.5) / 8) * PI;
        B.quad(a[i], b[i], b[i + 1], a[i + 1], [x0, i * 0.12, x1, i * 0.12, x1, i * 0.12 + 0.12, x0, i * 0.12 + 0.12], [0, Math.sin(t), -Math.cos(t)]);
      }
    };
    B.mat('plank', '#b0743f');
    strip(r, -w, w);
    for (const s of [-1, 1]) {
      const c = B.v(s * w, 0, r, s, 0, 0, 0, 0);
      const id = arc(r, s * w).map(q => B.v(q[0], q[1], q[2], s, 0, 0, q[2], q[1]));
      for (let i = 0; i < 8; i++) B.tri(c, id[i], id[i + 1]);
    }
    B.mat('cloth', '#4a1822');
    strip(r - 0.03, -w + 0.02, w - 0.02);
    B.mat('metal', '#c99a4a', { gloss: 0.5, par: 0.15 });
    for (const s of [-1, 1]) {
      strip(r + 0.018, s * 0.3 - 0.043, s * 0.3 + 0.043);
      strip(r + 0.014, s * (w - 0.03) - 0.045, s * (w - 0.03) + 0.045);
    }
    B.box(0, 0, CD + 0.004, CW + 0.02, 0.05, 0.022, 0.005);
    // 錠前
    B.mat('metal', '#e0b456', { gloss: 0.6 });
    B.at(0, -0.12, CD + 0.03, 0, () => {
      B.box(0, 0, 0, 0.17, 0.2, 0.04, 0.012);
      B.mat('metal', '#2a2018');
      B.box(0, 0.05, 0.022, 0.03, 0.08, 0.004);
      B.ball(0, 0.13, 0.02, 0.026, 0.026, 0.006, 7);
    });
  };
  PR.kit('chest', chestBox);
  PR.kit('chestlid', chestLid);

  // ======== 掘る所 ========
  const EARTH = '#7a5d42';
  PR.kit('_dig', B => {
    // 盛り上がった新しい土と、割れ目、半ば埋まった木札
    B.mat('rubble', EARTH, { par: 0 });
    B.ms = 0.6;
    B.ball(0, -0.05, 0, 0.62, 0.22, 0.52, 12, 0.16);
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4;
      const r = 0.42 + 0.26 * B.rnd();
      B.mat('rubble', i % 3 ? '#8a6a4c' : '#66503a', { par: 0 });
      B.ball(Math.cos(a) * r, 0.05, Math.sin(a) * r * 0.85, 0.08 + 0.05 * B.rnd(), 0.06, 0.08, 6, 0.3);
    }
    B.mat('timber', '#a87c4c');
    B.at(0.12, 0.08, -0.05, 0.4, () => {
      B.rotZ(-0.16);
      B.box(0, 0, 0, 0.055, 0.62, 0.05, 0.008);
      B.at(0, 0.44, 0.03, 0, () => {
        B.rotZ(PI / 4);
        B.box(0, -0.17, 0, 0.06, 0.34, 0.03, 0.006);
        B.rotZ(PI / 2);
        B.box(0, -0.17, 0, 0.06, 0.34, 0.03, 0.006);
      });
    });
  });
  PR.kit('_dug', B => {
    B.mat('rubble', '#2e241b', { par: 0 });
    B.lathe([[0.42, 0.075], [0.3, 0.02], [0, 0.012]], 12);
    B.mat('rubble', EARTH, { par: 0 });
    B.ms = 0.6;
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * PI * 2;
      B.ball(Math.cos(a) * 0.5, 0.02, Math.sin(a) * 0.44, 0.17 + 0.05 * B.rnd(), 0.11 + 0.04 * B.rnd(), 0.16, 7, 0.25);
    }
    B.ball(0.68, 0.06, -0.3, 0.34, 0.24, 0.28, 9, 0.2);
  });

  // ======== 旋律 ========
  PR.kit('_note', B => {
    B.glow('gem', '#c9a0ff', 1);
    for (const x of [-0.17, 0.2]) {
      B.at(x, x > 0 ? 0.03 : 0, 0, 0, () => {
        B.rotZ(0.4);
        B.ball(0, 0, 0, 0.135, 0.095, 0.075, 12);
      });
      B.box(x + 0.11, x > 0 ? 0.05 : 0.02, 0, 0.035, 0.6, 0.035, 0.006);
    }
    B.beam([-0.075, 0.6, 0], [0.325, 0.64, 0], 0.05, 0.1, 0.01);
    B.beam([-0.075, 0.44, 0], [0.325, 0.48, 0], 0.045, 0.06, 0.01);
  });

  // ======== 落とし物(種類が形で分かる) ========
  const gold = B => B.mat('metal', '#e8bc4e', { gloss: 0.7 });
  PR.kit('drop_stella', B => {
    // 星を打ち出した金貨
    B.at(0, 0, 0, 0, () => {
      gold(B);
      B.extrude(shapes.disc(0.17, 18), 0.036);
      B.mat('metal', '#fff0b0', { gloss: 0.8 });
      B.extrude(shapes.star(0.115, 4, 0.42), 0.052);
      const pts = [];
      for (let i = 0; i <= 18; i++) pts.push([Math.cos((i / 18) * PI * 2) * 0.165, Math.sin((i / 18) * PI * 2) * 0.165, 0]);
      gold(B);
      B.tube(pts, 0.022, 5);
    });
  });
  PR.kit('drop_weapon', B => {
    B.save(() => {
      B.rotZ(-0.7);
      B.move(0, -0.42, 0);
      B.mat('metal', '#cfd6de', { gloss: 0.8 });
      B.extrude([[-0.045, 0.24], [0.045, 0.24], [0.05, 0.78], [0, 0.92], [-0.05, 0.78]], 0.022, 0.008);
      gold(B);
      B.box(0, 0.19, 0, 0.24, 0.05, 0.06, 0.012);
      B.ball(0, 0, 0, 0.038, 0.038, 0.038, 7);
      B.mat('cloth', '#5a3a2a');
      B.cyl(0, 0.02, 0, 0.022, 0.022, 0.18, 7);
    });
  });
  PR.kit('drop_armor', B => {
    B.mat('metal', '#8f9db0', { gloss: 0.6 });
    B.extrude([[-0.13, -0.24], [0.13, -0.24], [0.19, -0.06], [0.24, 0.1], [0.16, 0.24], [0.07, 0.17], [-0.07, 0.17], [-0.16, 0.24], [-0.24, 0.1], [-0.19, -0.06]], 0.15, 0.035);
    gold(B);
    B.extrude(shapes.star(0.085, 4, 0.4), 0.175);
    B.box(0, -0.2, 0, 0.29, 0.045, 0.165, 0.012);
  });
  PR.kit('drop_acc', B => {
    gold(B);
    const pts = [];
    for (let i = 0; i <= 20; i++) pts.push([Math.cos((i / 20) * PI * 2) * 0.13, Math.sin((i / 20) * PI * 2) * 0.13, 0]);
    B.tube(pts, 0.024, 7);
    B.lathe([[0.03, 0.13], [0.07, 0.17], [0.075, 0.2]], 8);
    B.glow('gem', '#ff6f9a', 1);
    B.lathe([[0.066, 0.19], [0.08, 0.225], [0.045, 0.27], [0, 0.275]], 6, { flat: true });
  });
  PR.kit('drop_food', B => {
    // 骨つき肉
    B.mat('plaster', '#b5673a', { gloss: 0.35 });
    B.save(() => {
      B.rotZ(-0.6);
      B.ball(0, 0.06, 0, 0.15, 0.19, 0.14, 12, 0.06);
      B.mat('plaster', '#f0e4cc', { gloss: 0.2 });
      B.cyl(0, -0.26, 0, 0.032, 0.036, 0.2, 7);
      for (const s of [-1, 1]) B.ball(s * 0.03, -0.27, 0, 0.042, 0.038, 0.036, 7);
    });
  });
  PR.kit('drop_potion', B => {
    B.glow('gem', '#ff5f72', 1);
    B.lathe([[0, -0.2], [0.1, -0.19], [0.145, -0.1], [0.13, 0.0], [0.05, 0.075]], 12);
    B.mat('metal', '#cfe4ee', { gloss: 0.9 });
    B.lathe([[0.05, 0.075], [0.045, 0.15], [0.062, 0.165]], 10);
    B.mat('timber', '#b98f62');
    B.cyl(0, 0.15, 0, 0.042, 0.05, 0.07, 8);
    B.mat('plaster', '#f3e8cb');
    B.lathe([[0.149, -0.13], [0.146, -0.05]], 12);
  });
  PR.kit('drop_scroll', B => {
    B.save(() => {
      B.rotZ(0.9);
      B.mat('plaster', '#efe0b8');
      B.lathe([[0, -0.2], [0.075, -0.2], [0.075, 0.2], [0, 0.2]], 12);
      B.mat('timber', '#7a3b2a');
      for (const s of [-1, 1]) B.lathe([[0.03, s * 0.2], [0.045, s * 0.23], [0.03, s * 0.27], [0, s * 0.275]], 8);
      B.mat('cloth', '#b8323a');
      B.lathe([[0.079, -0.03], [0.079, 0.03]], 12);
      B.glow('gem', '#ffc86a', 1);
      B.ball(0, 0, 0.082, 0.03, 0.03, 0.014, 8);
    });
  });
  PR.kit('drop_tome', B => {
    B.save(() => {
      B.rotX(-0.15);
      B.mat('cloth', '#4b3c8a');
      B.box(0, -0.2, 0.05, 0.32, 0.4, 0.022, 0.006);
      B.box(0, -0.2, -0.05, 0.32, 0.4, 0.022, 0.006);
      B.box(-0.155, -0.2, 0, 0.022, 0.4, 0.1, 0.006);
      B.mat('plaster', '#f3e8cb');
      B.box(0.008, -0.185, 0, 0.29, 0.37, 0.078);
      gold(B);
      for (const x of [-1, 1]) for (const y of [-1, 1]) B.box(x * 0.13, y * 0.175 - 0.025, 0.062, 0.06, 0.05, 0.008);
      B.at(0, 0, 0.066, 0, () => B.extrude(shapes.star(0.08, 6, 0.45), 0.012));
    });
  });
  PR.kit('drop_key', B => {
    gold(B);
    B.save(() => {
      B.rotZ(0.6);
      const pts = [];
      for (let i = 0; i <= 14; i++) pts.push([Math.cos((i / 14) * PI * 2) * 0.09, 0.18 + Math.sin((i / 14) * PI * 2) * 0.09, 0]);
      B.tube(pts, 0.024, 6);
      B.cyl(0, -0.24, 0, 0.022, 0.022, 0.34, 7);
      B.box(0.055, -0.23, 0, 0.1, 0.045, 0.026);
      B.box(0.045, -0.14, 0, 0.075, 0.04, 0.026);
      B.glow('gem', '#6fe6ff', 1);
      B.ball(0, 0.18, 0, 0.042, 0.042, 0.026, 8);
    });
  });
  PR.kit('drop_material', B => {
    // 口をしばった素材袋から、鉱石と葉がのぞく
    P.sack(B, 0, 0, 0.2, '#c9a26a');
    B.glow('gem', '#7fd8c8', 0.8);
    B.at(0.05, 0.27, 0.02, 0, () => {
      B.rotZ(-0.3);
      B.lathe([[0.03, 0], [0.05, 0.06], [0, 0.17]], 5, { flat: true });
    });
    B.leaves(-0.06, 0.32, 0.02, 0.07, 0.06, 0.05, 6, 0.08, ['#6fa84a', '#8fc05a']);
  });
  const DROP = { weapon: 'drop_weapon', armor: 'drop_armor', acc: 'drop_acc', food: 'drop_food', potion: 'drop_potion', scroll: 'drop_scroll', tome: 'drop_tome', key: 'drop_key', material: 'drop_material' };
  const DROPC = {
    drop_stella: [1.0, 0.75, 0.25], drop_weapon: [0.6, 0.8, 1.1], drop_armor: [0.6, 0.8, 1.1], drop_acc: [1.1, 0.5, 0.75], drop_food: [1.0, 0.6, 0.3],
    drop_potion: [1.1, 0.4, 0.45], drop_scroll: [1.0, 0.75, 0.4], drop_tome: [0.7, 0.55, 1.2], drop_key: [1.0, 0.85, 0.4], drop_material: [0.45, 0.95, 0.75],
  };

  // ======== これから使う物の体(type を書けば出る): 墓・仕掛け・釣り場・草・鉱石 ========
  // 仲間の首布: 主人公の襟巻きと同じ緑青。半径1mで作り、体の太さに合わせて縮めて置く
  PR.kit('petscarf', B => {
    B.mat('cloth', '#2fa79c');
    B.lathe([[0.98, -0.13], [1.07, -0.09], [1.1, 0], [1.05, 0.09], [0.96, 0.13]], 18);
    B.mat('cloth', '#1f8a84');
    B.lathe([[0.97, -0.24], [1.03, -0.21], [1.05, -0.14], [1.0, -0.1]], 18);
    B.mat('cloth', '#e0b65a');
    B.lathe([[1.075, -0.075], [1.1, -0.055], [1.095, -0.03]], 18);
    // 結び目と、垂れる二本の端
    B.mat('cloth', '#37b8aa');
    B.ball(0.5, -0.05, 0.98, 0.17, 0.14, 0.12, 6);
    B.at(0.5, -0.1, 1.04, 0.42, () => {
      B.extrude([[-0.08, 0], [0.06, 0], [0.04, -0.62], [-0.07, -0.54], [-0.18, -0.6]], 0.05);
      B.extrude([[0, 0], [0.1, 0.02], [0.4, -0.44], [0.27, -0.44], [0.24, -0.52]], 0.05);
    });
  });

  PR.kit('grave', B => {
    B.mat('ashlar', '#9aa09a', { par: 0.8 });
    B.box(0, -0.15, 0, 0.9, 0.3, 0.42, 0.04);
    B.at(0, 0.13, 0, 0, () => {
      B.rotZ(0.03);
      B.rotX(-0.05);
      const p = [[-0.3, 0], [0.3, 0], [0.3, 0.6]];
      for (let i = 1; i < 8; i++) p.push([Math.cos((i / 8) * PI) * 0.3, 0.6 + Math.sin((i / 8) * PI) * 0.26]);
      p.push([-0.3, 0.6]);
      B.extrude(p, 0.16, 0.025);
      B.mat('ashlar', '#70766f');
      B.box(0, 0.34, 0.075, 0.05, 0.36, 0.02);
      B.box(0, 0.54, 0.075, 0.24, 0.05, 0.02);
    });
    P.flowers(B, 0.18, 0.13, 0.26, 0.34, 0.16, 0.16, 'white', 8, 6, 0.05);
  });
  PR.kit('switch', B => {
    B.mat('ashlar', '#8f959e', { par: 0.4 });
    B.lathe([[0.36, -0.1], [0.34, 0.3], [0.26, 0.36], [0.26, 0.48], [0, 0.48]], 8, { flat: true });
    B.mat('metal', '#b58d4c', { gloss: 0.4, par: 0.2 });
    for (const s of [-1, 1]) B.box(s * 0.07, 0.46, 0, 0.035, 0.14, 0.32, 0.01);
  });
  PR.kit('lever', B => {
    B.mat('metal', '#50535a', { gloss: 0.5, par: 0.3 });
    B.cyl(0, 0, 0, 0.028, 0.022, 0.62, 7);
    B.glow('gem', '#ffffff', 0.6);
    B.ball(0, 0.68, 0, 0.075, 0.075, 0.075, 9);
  });
  PR.kit('fishing', B => {
    // 岸の杭と竿立て、浮き桶
    B.mat('timber', WOOD.mid);
    B.box(0, -0.3, 0, 0.1, 1.05, 0.1, 0.015);
    B.tube([[0.04, 0.55, 0], [0.12, 1.5, 0.4], [0.3, 2.0, 1.1]], t => 0.026 * (1 - t * 0.7), 5);
    B.mat('cloth', '#efe9df');
    B.tube([[0.3, 2.0, 1.1], [0.32, 1.0, 1.35], [0.32, 0.0, 1.4]], 0.004, 3);
    B.mat('plaster', '#d8453a', { gloss: 0.4 });
    B.ball(0.32, 0.02, 1.4, 0.05, 0.06, 0.05, 8);
    P.basket(B, -0.34, 0.05, 0.22, 'fish');
  });
  PR.kit('herb', B => {
    // 薬草: 株から四方へ弓なりに伸びる細長い葉。中央の茎に、かすかに光る花の穂
    B.leaves(0, 0.05, 0, 0.12, 0.03, 0.12, 4, 0.07, ['#3f7238', '#4d8a40']); // 葉の質感をここで選んでおく
    const blade = (a, len, rise, w, hex) => {
      const c = Math.cos(a);
      const q = Math.sin(a);
      const n = 6;
      const base = X.lin(hex);
      const rows = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const r = len * Math.sin(t * 1.35) * 0.95;
        const y = 0.02 + rise * Math.sin(t * PI * 0.72) * 1.05;
        const h = w * Math.sin(Math.min(1, 0.12 + t * 1.02) * PI * 0.96) * (1 - 0.25 * t);
        rows.push([c * r, y, q * r, h]);
      }
      const k = 0.55;
      rows.forEach((o, i) => {
        const sh = 0.42 + 0.62 * (i / n);
        B.c = [base[0] * sh, base[1] * sh, base[2] * sh];
        // 葉脈の溝: 中央が低く、両側が上がる
        const l = [o[0] - q * o[3], o[1] + o[3] * k, o[2] + c * o[3]];
        const r = [o[0] + q * o[3], o[1] + o[3] * k, o[2] - c * o[3]];
        const ids = [B.v(l[0], l[1], l[2], q * 0.5, 0.86, -c * 0.5, 0, i / n), B.v(o[0], o[1], o[2], 0, 1, 0, 0.5, i / n), B.v(r[0], r[1], r[2], -q * 0.5, 0.86, c * 0.5, 1, i / n)];
        if (i) {
          const p = ids[0] - 3;
          B.tri(p, p + 1, p + 4);
          B.tri(p, p + 4, p + 3);
          B.tri(p + 1, p + 2, p + 5);
          B.tri(p + 1, p + 5, p + 4);
        }
      });
    };
    for (let i = 0; i < 9; i++) blade(i * 0.7 + 0.2, 0.36 + 0.07 * Math.sin(i * 2.7), 0.2 + 0.05 * Math.sin(i * 1.9), 0.05, i % 2 ? '#5f9a48' : '#4b8440');
    for (let i = 0; i < 7; i++) blade(i * 0.9 + 0.5, 0.2 + 0.04 * Math.sin(i * 3.1), 0.31, 0.042, i % 2 ? '#86b85a' : '#6fa850');
    B.mat('timber', '#6d9a52', { par: 0 });
    for (const [x, z, h] of [[0, 0, 0.62], [0.05, 0.05, 0.5], [-0.06, 0.03, 0.54]]) {
      B.tube([[x * 0.3, 0.1, z * 0.3], [x * 0.8, h * 0.6, z * 0.8], [x * 1.6, h, z * 1.6]], 0.009, 4);
    }
    for (const [x, z, h] of [[0, 0, 0.62], [0.05, 0.05, 0.5], [-0.06, 0.03, 0.54]]) {
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const a = i * 2.4 + h * 9;
        const r = 0.034 * (1 - t * 0.6);
        const y = h - 0.16 + t * 0.19;
        B.bloom(x * (0.9 + t * 0.7) + Math.cos(a) * r, y, z * (0.9 + t * 0.7) + Math.sin(a) * r, 0.045 * (1 - t * 0.45), i % 3 ? '#cfe6ff' : '#9fc4ff', Math.cos(a), 0.5, Math.sin(a));
      }
    }
  });
  PR.kit('ore', B => {
    P.rock(B, 0, 0.14, 0, 0.42, '#7d7a78', 0.75, 0.2);
    P.rock(B, 0.34, 0.06, 0.16, 0.24, '#8a8682', 0.75, 0.2);
    B.glow('gem', '#7fc8ff', 0.9);
    for (const [x, y, z, r, a] of [[0.02, 0.36, 0.14, 0.09, 0.2], [-0.18, 0.28, 0.2, 0.07, -0.5], [0.22, 0.26, 0.24, 0.07, 0.6]]) B.at(x, y, z, 0, () => {
      B.rotZ(-a);
      B.rotX(0.35);
      B.lathe([[r * 0.8, -0.1], [r, 0.08], [0, 0.26]], 6, { flat: true });
    });
  });
  PR.kit('orespent', B => {
    P.rock(B, 0, 0.1, 0, 0.36, '#7d7a78', 0.6, 0.3);
    P.rock(B, 0.32, 0.04, 0.14, 0.2, '#8a8682', 0.7, 0.3);
    P.rock(B, -0.28, 0.02, 0.2, 0.14, '#8a8682', 0.7, 0.3);
  });

  // ======== 門の扉 ========
  const GH = 3.0;
  PR.kit('stardoor', B => {
    // 幅1.6mの星鋼の板。溝に光が走る
    B.mat('metal', '#4d5b75', { gloss: 0.6, par: 0.15 });
    B.box(0, 0, 0, T, GH, 0.24);
    for (const f of [0, PI]) {
      B.at(0, 0, 0, f, () => {
        B.mat('metal', '#66768f', { gloss: 0.6, par: 0.12 });
        B.extrude([[-0.7, 0.16], [0.7, 0.16], [0.7, 1.1], [0.42, 1.4], [-0.42, 1.4], [-0.7, 1.1]], 0.34, 0.03);
        B.extrude([[-0.42, 1.6], [0.42, 1.6], [0.7, 1.9], [0.7, 2.84], [-0.7, 2.84], [-0.7, 1.9]], 0.34, 0.03);
        B.mat('metal', '#c98a4a', { gloss: 0.5, par: 0.2 });
        for (const y of [0.32, 2.62]) for (const s of [-1, 1]) B.ball(s * 0.56, y, 0.17, 0.045, 0.045, 0.03, 7);
      });
    }
  });
  PR.kit('_starseam', B => {
    // 扉の紋(色はその時の状態)
    for (const f of [0, PI]) {
      B.at(0, 0, 0, f, () => {
        B.decal('starmark', 0, 1.5, 0.2, 0.62, 0.62, '#ffffff', { rune: true, par: 1 });
        // 板のあいだを走る光の溝(元の色は暗く、色かけだけで光る)
        B.glow('gem', '#0a0d12', 0);
        for (const s of [-1, 1]) {
          B.beam([s * 0.75, 0.12, 0.125], [s * 0.75, 1.12, 0.125], 0.02, 0.05);
          B.beam([s * 0.75, 1.12, 0.125], [s * 0.4, 1.5, 0.125], 0.02, 0.05);
          B.beam([s * 0.75, 1.9, 0.125], [s * 0.4, 1.5, 0.125], 0.02, 0.05);
          B.beam([s * 0.75, 1.9, 0.125], [s * 0.75, 2.92, 0.125], 0.02, 0.05);
        }
      });
    }
  });
  const leaf = side => B => {
    // 月の門の片扉。原点は蝶番、扉は side の向きへ伸びる
    const R = 1.03;
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const t = -PI / 2 + (i / 14) * PI;
      pts.push([Math.cos(t) * R, Math.sin(t) * R]);
    }
    const mir = q => (side > 0 ? q.map(p => [R - p[0], p[1]]).reverse() : q.map(p => [p[0] - R, p[1]]));
    B.mat('plank', '#e6e0ea');
    B.extrude(mir(pts), 0.12, 0.02);
    B.mat('metal', '#d8b25a', { gloss: 0.5 });
    const rim = mir(pts).map(p => [p[0], p[1], 0]);
    B.tube(rim, 0.04, 6);
    // 欠けと満ちの月が、閉じると一つの円になる
    const half = [];
    for (let i = 0; i <= 10; i++) {
      const t = -PI / 2 + (i / 10) * PI;
      half.push([Math.cos(t) * 0.46, Math.sin(t) * 0.46]);
    }
    B.extrude(mir(half.map(p => [p[0], p[1]])), 0.17);
    B.mat('timber', '#c3bfd4');
    for (const y of [-0.62, 0.62]) B.box((side * R) / 2 + side * 0.08, y - 0.04, 0, R * 0.62, 0.08, 0.16, 0.012);
    for (const f of [0, PI]) B.at(side * R * 0.34, 0, 0, f, () => B.decal('rune1', 0, 0, 0.088, 0.3, 0.3, '#b9a6ff', { rune: true, par: 0.7 }));
  };
  PR.kit('moonleafL', leaf(1));
  PR.kit('moonleafR', leaf(-1));

  // ======== 水晶 ========
  const CR = {
    cave: [['#7fd8ff', '#5aa8ff', '#b48cff'], '#6d6a72'],
    moon: [['#c9b8ff', '#9fd0ff', '#ffc8ea'], '#a9a6b8'],
    abyss: [['#4fe0d0', '#3fa8ff', '#8f7cff'], '#3f5560'],
    forest: [['#a99cf0', '#8fc4f0', '#c0b0ff'], '#a9a6b8'],
  };
  const shard = (B, x, y, z, h, r, lean, az, hex, par) => {
    B.at(x, y, z, az, () => {
      B.rotX(lean);
      B.glow('gem', hex, par);
      B.lathe([[r * 0.7, -0.15], [r, h * 0.18], [r * 0.9, h * 0.72], [0, h]], 6, { flat: true });
    });
  };
  const crystals = (B, x, z, pal, big, small) => {
    const y = W.heightAt(x, z);
    const [cols, rock] = pal;
    const r0 = B.rnd();
    const jx = (B.rnd() - 0.5) * 0.4;
    const jz = (B.rnd() - 0.5) * 0.4;
    const n = 4 + Math.floor(B.rnd() * 3);
    const main = cols[Math.floor(r0 * cols.length)];
    shard(B, x + jx, y - 0.05, z + jz, big * (0.85 + 0.4 * B.rnd()), big * 0.15, 0.1 * (B.rnd() - 0.5), B.rnd() * 6, main, 0.75);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2 + r0 * 6;
      const h = big * (0.28 + 0.42 * B.rnd());
      B.only(i < 2 ? 0 : 1, () => shard(B, x + jx + Math.sin(a) * big * 0.16, y - 0.04, z + jz + Math.cos(a) * big * 0.16, h, big * (0.07 + 0.05 * B.rnd()), 0.35 + 0.4 * B.rnd(), a, i % 3 ? main : cols[(i + 1) % cols.length], 0.7));
    }
    if (!small) {
      B.mid(() => {
        for (let i = 0; i < 4; i++) {
          const a = i * 1.7 + r0 * 5;
          P.rock(B, x + jx + Math.cos(a) * 0.42, y, z + jz + Math.sin(a) * 0.42, 0.16 + 0.1 * B.rnd(), rock, 0.7, 0.2);
        }
      });
    }
    return [x + jx, y, z + jz, main];
  };

  const chimes = (B, x, z, tx, ty, tw, th) => {
    const side = tx === 0 || tx === tw - 1; // 縦に走る辺か
    const y = W.heightAt(x, z);
    const yaw = side ? Math.PI / 2 : 0;
    B.at(x, y, z, yaw, () => {
      B.mat('timber', '#3a2624', { par: 0.3 });
      B.box(0, 0.16, 0, 1.6, 0.36, 0.7, 0.05);
      B.mat('metal', '#eab088');
      B.box(0, 0.36, 0, 1.6, 0.06, 0.76, 0.01);
    });
    for (let i = 0; i < 4; i++) {
      const o = (i - 1.5) * 0.4;
      const s = (side ? ty * 1.6 + o : tx * 1.6 + o) * 0.55;
      const h = 0.75 + 0.55 * (0.5 + 0.5 * Math.sin(s)) + 0.12 * (i & 1);
      B.at(x + (side ? 0 : o), y + 0.36, z + (side ? o : 0), 0, () => {
        B.mat('metal', i === 2 ? '#f6e6d2' : '#eab088');
        B.lathe([[0.05, 0], [0.12, 0.1], [0.12, h], [0.145, h + 0.02], [0.145, h + 0.08], [0.09, h + 0.08], [0.09, h - 0.12]], 9);
      });
    }
  };

  // ======== ゾーンの組み立て ========
  const gates = new Map(); // ゾーン → 門の開き具合(旗が立つと地形ごと作り直されるので、ここに残す)
  let site = null; // いまのゾーンの門の並び
  let lastZone = '';
  const col3 = hex => X.lin(hex);
  const signStyle = (zone, p) => {
    if (zone.biome === 'ruins') return (p.x === 15 && p.y === 21) || p.use ? 'records' : 'console';
    if (zone.biome === 'abyss') return 'abyss';
    if (zone.id === 'jukai' && p.y === 5) return 'moonslab';
    if (zone.biome === 'moon') return 'moon';
    return 'wood';
  };
  const portalStyle = zone => (zone.biome === 'moon' ? 'moon' : zone.biome === 'abyss' ? 'abyss' : zone.biome === 'ruins' || zone.biome === 'archive' || G.world.zoneId === 'archive_layer' ? 'steel' : 'stone');
  const onMoonGate = p => tileAt(p.x, p.y) === 'M';
  const onFloor = p => G.world.zoneId === 'ruins' && p.to === 'archive_layer';

  PR.site((zone, api) => {
    const zid = G.world.zoneId;
    const map = zone.map || [];
    const th = map.length;
    const tw = (map[0] || '').length;
    // fresh: 別のゾーンから来た。門はすぐその時の状態に置く(その場で旗が立った時は、動くところを見せる)
    site = { star: [], moon: null, fresh: lastZone !== zid };
    lastZone = zid;
    // ---- 調べられる物 ----
    for (const p of zone.props || []) {
      const x = (p.x + 0.5) * T;
      const z = (p.y + 0.5) * T;
      const y = W.heightAt(x, z);
      const put = (r, fn) => {
        const B = api.cluster('ent-' + p.type, p.x * 31 + p.y);
        if (p.type === 'portal' && !onFloor(p)) B.ring = { x, y, z, r: 1.35 };
        else if (p.type === 'board' || p.type === 'sign') B.ring = { x, y, z, r: p.type === 'board' ? 1.05 : 0.55 }; // 丸い穴を空けず、まるごと退く
        B.groundY = y;
        B.at(x, y, z, 0, () => fn(B));
        W.occlude(x, z, r * 1.7, 0.45);
        for (let i = 0; i < 2; i++) W.thin(x, z, r * 1.5, 0.92);
        W.thin(x, z + r * 1.2, r * 1.4, 0.6);
      };
      if (p.type === 'sign') {
        const st = signStyle({ ...zone, id: zid }, p);
        if (st === 'wood') put(0.55, B => signWood(B, { arrow: !!zone.town || p.y < 4, roof: zid === 'quinsia' ? '#3f7fb3' : zid === 'terce_town' ? '#c4683f' : undefined, post: zid === 'quinsia' ? '#a08565' : undefined }));
        else if (st === 'moon') {
          put(0.5, signMoon);
          api.lamp(x + 0.38, y + 1.35, z, 3.5, 1.6, 1.1, 0.6);
        } else if (st === 'moonslab') put(0.7, B => slab(B, '#c4b4ff'));
        else if (st === 'abyss') put(0.7, B => slab(B, '#5fe8e0', { stone: '#5a7884', mark: 'starmark', dry: true }));
        else if (st === 'records') {
          put(1.1, records);
          api.lamp(x, y + 1.6, z + 0.9, 5, 0.5, 1.4, 1.8, () => 1);
        } else {
          put(0.5, B => console_(B));
          api.lamp(x, y + 1.3, z + 0.4, 4, 0.4, 1.2, 1.6, () => 1);
        }
      } else if (p.type === 'board') {
        put(1.0, board);
        api.lamp(x, y + 2.1, z + 0.8, 4.5, 1.6, 0.95, 0.45);
      } else if (p.type === 'rest') {
        put(0.9, camp);
        const B = api.cluster('ent-seat', 3);
        // 丸太は火の奥、空いている側に
        B.groundY = y;
        B.at(x, y, z - 1.35, 0.12, () => logSeat(B));
        W.occlude(x, z - 1.35, 0.9, 0.45);
        api.lamp(x, y + 0.9, z, 8, 4.4, 1.9, 0.55, () => fireOf(x, z));
      } else if (p.type === 'portal') {
        if (onMoonGate(p)) continue;
        const st = RING[portalStyle(zone)];
        if (onFloor(p)) put(1.5, floorSeal);
        else put(1.25, B => ring(B, st));
        api.lamp(x, y + 1.4, z + 0.5, 6.5, st.glow[0] * 2, st.glow[1] * 2, st.glow[2] * 2, () => (met(p.cond) ? 1 : 0));
      } else if (p.type === 'chest' || p.type === 'dig') {
        W.occlude(x, z, 0.95, 0.5);
        for (let i = 0; i < 2; i++) W.thin(x, z, 1.7, 0.95);
        W.thin(x, z + 1.0, 1.3, 0.7); // 手前の草は低くして、背の高い沼地でも見つけられるように
      }
    }
    // ---- 水晶(近い物どうしをひとかたまりに) ----
    const cp = CR[zone.biome] || CR.cave;
    const blocks = new Map();
    let nc = 0;
    for (let ty = 0; ty < th; ty++) {
      for (let tx = 0; tx < tw; tx++) {
        const c = map[ty][tx];
        const x = (tx + 0.5) * T;
        const z = (ty + 0.5) * T;
        if (c === 'c') {
          const gate = tileAt(tx - 1, ty) === 'M' || tileAt(tx + 1, ty) === 'M';
          if (gate) continue;
          const wall = tx === 0 || ty === 0 || tx === tw - 1 || ty === th - 1; // 闘技場の囲い
          const pc = wall ? 4 : 8; // 囲いは細かく分け、カメラの手前に来た一角だけを消せるようにする
          const k = Math.floor(tx / pc) + ',' + Math.floor(ty / pc);
          let B = blocks.get(k);
          if (!B) {
            B = api.cluster('crystal ' + k, tx * 7 + ty * 13);
            B.fence = wall;
            blocks.set(k, B);
          }
          if (wall && zid === 'kanade_arena') { // 音の大伽藍の囲い: 真鍮の管が波を描いて並ぶ
            chimes(B, x, z, tx, ty, tw, th);
            W.occlude(x, z, 1.1, 0.5);
            continue;
          }
          const q = crystals(B, x, z, cp, (wall ? 1.9 : 1.05) * (0.7 + 0.75 * B.rnd()), wall);
          const l = col3(q[3]);
          if (nc++ % (wall ? 4 : 1) === 0) api.lamp(q[0], q[1] + 0.9, q[2], 5, 0.25 + l[0] * 1.5, 0.25 + l[1] * 1.5, 0.25 + l[2] * 1.5, () => 0.55 + 0.45 * X.env.lampOn);
          W.occlude(x, z, 1.1, 0.5);
          W.thin(x, z, 0.9, 0.95);
        } else if (c === 'o') {
          // 気泡孔: 穴のある岩の筒
          const B = api.cluster('vent', tx + ty * 40);
          const y = W.heightAt(x, z);
          B.at(x, y, z, 0, () => {
            B.mat('rubble', '#4a5f68', { par: 0.3 });
            B.ms = 0.45;
            B.lathe([[0.62, -0.1], [0.5, 0.14], [0.3, 0.42], [0.24, 0.46], [0.16, 0.4], [0.14, 0.1]], 11);
            for (let i = 0; i < 6; i++) P.rock(B, Math.cos(i) * 0.6, 0.03, Math.sin(i) * 0.6, 0.13 + 0.08 * B.rnd(), '#4a5f68', 0.7, 0.3);
          });
          api.lamp(x, y + 0.5, z, 4, 0.3, 1, 1.1, () => 1);
          for (let i = 0; i < 6; i++) PR.fx('mote', x, y + 0.4, z, 0.05 + 0.02 * (i % 3), 2.6, i / 6, 2.4, 1.2, 2.2, 2.4, 0.9);
        } else if (c === 'D') site.star.push([tx, ty]);
        else if (c === 'M') site.moon = [tx, ty];
      }
    }
    bridges(api, map, tw, th);
    if (site.star.length) starGate(api, zid);
    if (site.moon) moonGate(api);
  });

  // ---- 橋と桟橋 ----
  const bridges = (api, map, tw, th) => {
    const seen = new Set();
    const is = (x, y) => (map[y] || '')[x] === 'b';
    const wet = (x, y) => '~_'.includes((map[y] || '')[x] || ' ');
    for (let ty = 0; ty < th; ty++) {
      for (let tx = 0; tx < tw; tx++) {
        if (!is(tx, ty) || seen.has(ty * 999 + tx)) continue;
        let x1 = tx;
        let y1 = ty;
        while (is(x1 + 1, ty)) x1++;
        while (is(tx, y1 + 1)) y1++;
        for (let b = ty; b <= y1; b++) for (let a = tx; a <= x1; a++) seen.add(b * 999 + a);
        const nx = x1 - tx + 1;
        const ny = y1 - ty + 1;
        const vert = ny >= nx;
        const B = api.cluster('bridge', tx * 3 + ty * 7);
        const L = (vert ? ny : nx) * T + 0.5; // 両端は岸へ少しかぶせる
        const w = (vert ? nx : ny) * T;
        const wy = W.waterY;
        B.groundY = wy;
        const endWet = vert ? wet(tx, y1 + 1) || y1 + 1 >= th - 1 : wet(x1 + 1, ty); // 先が水なら桟橋
        B.at(((tx + x1 + 1) / 2) * T, 0, ((ty + y1 + 1) / 2) * T, vert ? 0 : PI / 2, () => {
          const y = 0.09;
          // 桁と杭
          B.mat('timber', '#6b533d', { par: 0.5 });
          for (const s of [-0.38, 0.38]) B.box(s * w, y - 0.24, 0, 0.14, 0.16, L, 0);
          const n = Math.round(L / 0.24);
          for (let i = 0; i < n; i++) {
            const z = lerp(-L / 2, L / 2, (i + 0.5) / n);
            B.mat('plank', i % 5 === 2 ? '#8f7350' : '#a5865f', { par: 0.3 });
            B.at((B.rnd() - 0.5) * 0.06, 0, z, (B.rnd() - 0.5) * 0.05, () => B.tone(0.85 + 0.3 * B.rnd(), () => B.box(0, y - 0.075 + 0.018 * B.rnd(), 0, w + 0.06 + 0.12 * B.rnd(), 0.065, (L / n) * 0.92, 0.008, 'x')));
          }
          const m = Math.max(2, Math.round(L / 2.3));
          for (const s of [-1, 1]) {
            const tops = [];
            for (let i = 0; i <= m; i++) {
              const z = lerp(-L / 2 + 0.12, L / 2 - 0.12, i / m);
              const h = 1.0 + 0.08 * B.rnd();
              B.mat('timber', '#7a6048', { par: 0.45 });
              B.cyl(s * (w / 2 + 0.02), wy - 1.0, z, 0.085, 0.075, h - wy + 1.0 + y, 8);
              B.mat('cloth', '#d8c49a');
              B.at(s * (w / 2 + 0.02), y + h - 0.2, z, 0, () => B.lathe([[0.092, 0], [0.104, 0.03], [0.092, 0.06], [0.104, 0.09], [0.09, 0.12]], 8));
              tops.push([s * (w / 2 + 0.02), y + h - 0.14, z]);
            }
            B.mat('cloth', '#c9b08a');
            for (let i = 0; i < m; i++) {
              for (const dy of [0, -0.42]) {
                const pts = [];
                for (let k = 0; k <= 6; k++) {
                  const t = k / 6;
                  pts.push([tops[i][0], lerp(tops[i][1], tops[i + 1][1], t) + dy - 0.14 * 4 * t * (1 - t), lerp(tops[i][2], tops[i + 1][2], t)]);
                }
                B.only(dy ? 1 : 0, () => B.tube(pts, 0.022, 5));
              }
            }
          }
          if (endWet) {
            // 桟橋の先: 灯りと係留の綱
            B.at(-w / 2 + 0.1, y, L / 2 - 0.35, 0, () => P.lampPost(B, 'harbor', {}));
            P.ropeCoil(B, w / 2 - 0.35, y, L / 2 - 0.45, 0.22);
          }
        });
        if (endWet) {
          const lx = (vert ? tx : x1 + 1) * T + 0.1;
          const lz = (vert ? y1 + 1 : ty) * T - 0.1;
          api.lamp(lx, 2.1, lz, 7, 2.6, 1.6, 0.7);
          api.halo(lx, 2.2, lz, 0.5, 1.2, 0.75, 0.35, 0.6);
        }
      }
    }
  };

  // ---- 星鋼の門: 二本の柱と梁。扉は一枚ずつ床へ沈む ----
  const starGate = (api, zid) => {
    const s = site.star;
    const a = s[0];
    const b = s[s.length - 1];
    const vert = a[0] === b[0];
    const n = s.length;
    const cx = ((a[0] + b[0] + 1) / 2) * T;
    const cz = ((a[1] + b[1] + 1) / 2) * T;
    const y = W.heightAt(cx, cz);
    site.gate = { cx, cz, y, yaw: vert ? PI / 2 : 0, n, vert };
    const open = flag(zoneOf().gateFlag);
    if (site.fresh) gates.set(zid, open ? 1 : 0);
    const L = n * T;
    const B = api.cluster('stargate', 5);
    B.groundY = y;
    B.at(cx, y, cz, vert ? PI / 2 : 0, () => {
      for (const q of [-1, 1]) {
        B.at(q * (L / 2 + 0.42), 0, 0, 0, () => {
          B.mat('metal', '#46526a', { gloss: 0.5, par: 0.25 });
          B.box(0, -0.4, 0, 1.0, 0.75, 1.3, 0.06);
          B.extrude([[-0.4, 0.3], [0.4, 0.3], [0.32, 3.9], [0.1, 4.4], [-0.1, 4.4], [-0.32, 3.9]], 0.95, 0.05);
          B.glow('gem', '#6fe6ff', 0.85);
          for (const f of [-1, 1]) B.box(0, 0.6, f * 0.49, 0.07, 3.0, 0.03);
          B.at(0, 4.4, 0, 0, () => B.lathe([[0, 0], [0.16, 0.26], [0, 0.72]], 6, { flat: true }));
        });
      }
      B.mat('metal', '#5b6a84', { gloss: 0.5, par: 0.25 });
      B.box(0, 3.06, 0, L + 0.2, 0.5, 0.72, 0.05, 'x');
      B.mat('metal', '#46526a', { gloss: 0.5, par: 0.3 });
      for (let i = 0; i <= n; i++) B.box(lerp(-L / 2, L / 2, i / n), 3.0, 0, 0.2, 0.68, 0.86, 0.03);
      B.mat('metal', '#c98a4a', { gloss: 0.5, par: 0.3 });
      B.box(0, 3.56, 0, L + 0.3, 0.09, 0.8, 0.02, 'x');
      B.box(0, -0.05, 0, L, 0.075, 0.52, 0.01, 'x');
      for (const f of [0, PI]) B.at(0, 3.3, 0, f, () => {
        for (let i = 0; i < n; i++) B.decal('rune' + (i % 3), lerp(-L / 2, L / 2, (i + 0.5) / n), 0, 0.375, 0.36, 0.36, '#6fe6ff', { rune: true, par: 0.9 });
      });
    });
    W.occlude(cx, cz, 2.2, 0.4);
    const c = Math.cos(vert ? PI / 2 : 0);
    const sn = Math.sin(vert ? PI / 2 : 0);
    for (const q of [-1, 1]) api.lamp(cx + q * (L / 2 + 0.42) * c, y + 3.2, cz - q * (L / 2 + 0.42) * sn, 7, 0.5, 1.5, 2.0, () => 1);
  };
  // ---- 月の門: 白い石の円窓。満月の夜だけ両開きの扉がひらく ----
  const MY = 1.42;
  const moonGate = api => {
    const [tx, ty] = site.moon;
    const x = (tx + 0.5) * T;
    const z = (ty + 0.5) * T;
    const y = W.heightAt(x, z);
    site.mg = { x, y, z };
    const B = api.cluster('moongate', 6);
    B.groundY = y;
    B.at(x, y, z, 0, () => {
      B.mat('ashlar', '#d6d3de', { par: 0.35 });
      B.box(0, -0.3, 0, 4.4, 0.46, 1.5, 0.05, 'x');
      B.box(0, -0.3, 0.75, 2.2, 0.38, 0.6, 0.05, 'x');
      const n = 18;
      for (let i = 0; i < n; i++) {
        B.mat('ashlar', i % 2 ? '#e8e5ee' : '#d0ccda', { par: 0.3 });
        B.at(0, MY, 0, 0, () => wedge(B, 1.08, i % 9 === 4 ? 1.68 : 1.58, (i / n) * PI * 2 + 0.006, ((i + 1) / n) * PI * 2 - 0.006, i % 9 === 4 ? 0.72 : 0.6, 0.035));
      }
      const pts = [];
      for (let i = 0; i <= 30; i++) pts.push([Math.cos((i / 30) * PI * 2) * 1.075, MY + Math.sin((i / 30) * PI * 2) * 1.075, 0]);
      B.mat('metal', '#d8b25a', { gloss: 0.5 });
      B.tube(pts, 0.05, 6);
      // 両脇の柱と、いただきの三日月
      for (const s of [-1, 1]) {
        B.mat('ashlar', '#e2dfe8', { par: 0.35 });
        B.at(s * 1.86, 0, 0, 0, () => {
          B.lathe([[0.3, 0.1], [0.28, 0.4], [0.2, 0.48], [0.18, 2.7], [0.28, 2.82], [0.28, 2.96], [0, 3.0]], 10);
          B.glow('lamp', '#e6dcff', 1);
          B.ball(0, 3.2, 0, 0.19, 0.19, 0.19, 10);
        });
        crystals(B, x * 0 + s * 2.35, 0.35, CR.forest, 0.9, true);
      }
      B.mat('metal', '#e8cf86', { gloss: 0.6 });
      B.at(0, MY + 1.98, 0, 0, () => {
        B.rotZ(PI / 2);
        B.extrude(shapes.moon(0.42), 0.12);
      });
      B.leaves(-1.4, 0.7, 0.36, 0.4, 0.55, 0.16, 34, 0.1, ['#5f8a4a', '#7fa85a', '#4a7040']);
    });
    W.occlude(x, z, 2.8, 0.5);
    W.thin(x, z, 1.6, 0.9);
    for (const s of [-1, 1]) api.lamp(x + s * 1.86, y + 3.2, z, 7, 1.7, 1.5, 2.4);
    if (site.fresh) gates.set('moon', moonOpen() ? 1 : 0);
  };
  // ======== 毎フレーム ========
  const state = new WeakMap(); // 物 → { k: 開き具合など }
  const stateOf = e => {
    let s = state.get(e);
    if (!s) {
      const p = infoOf(e);
      s = { k: p && p.type === 'chest' && flag(p.flagId) ? 1 : 0, first: true, burst: 9 };
      state.set(e, s);
    }
    return s;
  };
  let fires = [];
  // 焚き火の勢い: 休んだ直後は小さくなり、次に休める頃に戻る
  const fireOf = (x, z) => {
    for (const e of fires) if (Math.abs(e.x / 20 - x) < 0.1 && Math.abs(e.y / 20 - z) < 0.1) return fireK(e);
    return 1;
  };
  const fireK = e => (e.restCd > 0 ? 0.35 + 0.65 * clamp(1 - e.restCd / 20, 0, 1) : 1) * (0.9 + 0.1 * Math.sin((X.env.t || 0) * 11) * Math.sin((X.env.t || 0) * 7.3));
  const seen = [];
  const BODY = { sign: 1, board: 1, chest: 1, dig: 1, rest: 1, portal: 1, melody: 1, grave: 1, switch: 1, fishing: 1, herb: 1, ore: 1 };
  PR.claims = e => {
    if (e.kind === 'pickup') return true;
    if (e.kind !== 'prop') return false;
    const p = infoOf(e);
    return !!p && !!BODY[p.type];
  };
  const tint = [0, 0, 0];
  const glint = (x, y, z, r, t0, c = 1) => {
    // 調べられる印: ゆっくり立ちのぼる金の粒
    for (let i = 0; i < 3; i++) PR.fx('mote', x + Math.cos(i * 2.1 + t0) * r, y, z + Math.sin(i * 2.1 + t0) * r, 0.035, 0.5, i / 3 + t0 * 0.1, 2.6, 2.6 * c, 1.9 * c, 0.8 * c, 0.9);
  };
  const vis = { x: 0, z: 0 };
  const ringAt = { x: 0, z: 0, r: 1.35 };
  let near = false; // いま見ている物が主人公のそばにあるか
  const act = {
    sign(e, p, x, y, z) {
      if (near) glint(x, y + 0.7, z + 0.15, 0.45, p.x || 0);
    },
    board(e, p, x, y, z) {
      if (near) glint(x, y + 1.0, z + 0.2, 0.8, 1);
    },
    chest(e, p, x, y, z, dt, t) {
      const s = stateOf(e);
      const open = e.opened ? e.opened() : flag(p.flagId);
      if (open && s.k < 1) {
        if (s.k === 0) s.burst = 0;
        s.k = Math.min(1, s.k + dt / 0.55);
      } else if (!open) s.k = 0;
      const o = open ? 1 - Math.pow(1 - s.k, 3) * (1 - 0.35 * Math.sin(s.k * 9)) : 0;
      const S = 1.12;
      const yaw = 0.18;
      PR.stamp('chest', x, y, z, yaw, S);
      PR.stamp('chestlid', x - Math.sin(yaw) * (CD / 2) * S, y + 0.42 * S, z - Math.cos(yaw) * (CD / 2) * S, yaw, S, -1.95 * o);
      if (!open) glint(x, y + 0.45, z, 0.42, 2);
      else if (s.burst < 1.6) {
        // 開いた瞬間だけ、中から光がこぼれる
        s.burst += dt;
        const a = Math.max(0, 1 - s.burst / 1.6);
        PR.fx('halo', x, y + 0.55, z, 0.9 + 0.7 * s.burst, 1, 0, 1, 2.4 * a, 1.7 * a, 0.7 * a, 0.9);
        for (let i = 0; i < 10; i++) PR.fx('spark', x, y + 0.45, z, 0.03, 0.9, i / 10, 1.3, 4 * a, 2.6 * a, 0.9 * a, 1);
      }
    },
    dig(e, p, x, y, z) {
      if (p.cond && !met(p.cond)) return;
      if (flag(p.flagId)) PR.stamp('_dug', x, y, z, p.x * 1.3, 1.05);
      else {
        PR.stamp('_dig', x, y, z, p.x * 0.7 - 5, 1.05);
        glint(x, y + 0.2, z, 0.5, 3, 1.2);
      }
    },
    rest(e, p, x, y, z) {
      fires.push(e);
      const k = fireK(e);
      const s = 0.52 * (0.45 + 0.55 * k);
      PR.fx('flame', x, y + 0.12, z, s, 1, 0.1, 1, 1, 1, 1, 0.95);
      PR.fx('flame', x + 0.12, y + 0.1, z + 0.07, s * 0.74, 1, 0.47, 1, 1, 0.85, 0.7, 0.9);
      PR.fx('flame', x - 0.13, y + 0.1, z - 0.05, s * 0.68, 1, 0.81, 1, 1, 0.85, 0.7, 0.9);
      for (let i = 0; i < 6; i++) PR.fx('spark', x, y + 0.4, z, 0.024, 0.6, i / 6, 2.4, 5 * k, 1.8 * k, 0.4 * k, 1);
      for (let i = 0; i < 5; i++) PR.fx('smoke', x, y + 0.9, z, 0.3, 0.55, i / 5, 5, 0.6, 0.58, 0.58, 0.28);
      if (!(e.restCd > 0) && near) glint(x, y + 0.5, z, 0.9, 4);
    },
    portal(e, p, x, y, z, dt, t) {
      const open = met(p.cond);
      if (site && site.moon && onMoonGate(p)) return;
      const c = RING[portalStyle(zoneOf())].glow;
      const s = stateOf(e);
      if (s.first) s.k = open ? 1 : 0;
      s.first = false;
      s.k = clamp(s.k + (open ? dt : -dt) / 1.2, 0, 1);
      const k = ease(s.k);
      tint[0] = c[0];
      tint[1] = c[1];
      tint[2] = c[2];
      if (onFloor(p)) {
        if (k > 0.02) PR.stamp('_veil', x, y + 0.055, z, 0, 1.1 * k, -PI / 2, 0, tint);
      } else {
        ringAt.x = x;
        ringAt.z = z;
        const see = 1 - PR.goneRing(ringAt, X.camera.pos);
        if (see < 0.02) return;
        tint[0] *= see;
        tint[1] *= see;
        tint[2] *= see;
        if (k > 0.02) {
          PR.stamp('_veil', x, y + RY, z - 0.12, 0, 0.98 * k * see, 0, 0, tint);
          if (see > 0.95) PR.stamp('_ringrune', x, y + RY, z - 0.12, 0, 1, 0, 0, tint);
        } else {
          tint[0] = 0.9;
          tint[1] = 0.5;
          tint[2] = 0.25;
          PR.stamp('_lock', x, y + RY, z - 0.05, 0, 1, 0, 0, tint);
        }
      }
      if (k > 0.5) for (let i = 0; i < 8; i++) PR.fx('mote', x + Math.cos(i * 0.785) * 0.8, y + (onFloor(p) ? 0.1 : 0.5 + 0.2 * (i % 4)), z + 0.1 + Math.sin(i * 2.3) * 0.35, 0.045, 0.9, i / 8, 2.4, c[0] * 2.4, c[1] * 2.4, c[2] * 2.4, 0.9);
    },
    melody(e, p, x, y, z, dt, t) {
      PR.stamp('_note', x, y + 1.05 + 0.1 * Math.sin(e.t * 2), z, Math.sin(e.t * 0.9) * 0.7, 1.15);
      PR.fx('halo', x, y + 1.3, z, 1.0, 1, 0, 1, 0.75, 0.5, 1.1, 0.55 + 0.15 * Math.sin(e.t * 4));
      for (let i = 0; i < 8; i++) PR.fx('mote', x + Math.cos(i * 0.785 + e.t * 0.6) * 0.6, y + 0.6 + 0.15 * (i % 3), z + Math.sin(i * 0.785 + e.t * 0.6) * 0.6, 0.04, 0.7, i / 8, 2.6, 1.9, 1.3, 2.8, 0.9);
    },
    grave(e, p, x, y, z) {
      PR.stamp('grave', x, y, z, 0.1);
      if (near) glint(x, y + 0.5, z + 0.2, 0.4, 5);
    },
    switch(e, p, x, y, z, dt) {
      const on = !!(e.on || flag(p.flagId));
      const s = stateOf(e);
      s.k = clamp(s.k + (on ? dt : -dt) / 0.35, 0, 1);
      PR.stamp('switch', x, y, z, 0);
      tint[0] = on ? 0.3 : 1.2;
      tint[1] = on ? 1.2 : 0.35;
      tint[2] = on ? 1.0 : 0.25;
      PR.stamp('lever', x, y + 0.5, z, 0, 1, lerp(-0.7, 0.7, ease(s.k)), 0, tint);
    },
    fishing(e, p, x, y, z) {
      PR.stamp('fishing', x, y, z, e.yaw || 0);
      if (near) glint(x, y + 0.6, z, 0.5, 6);
    },
    herb(e, p, x, y, z) {
      if (e.taken || flag(p.flagId)) return;
      PR.stamp('herb', x, y, z, x * 3);
      glint(x, y + 0.3, z, 0.25, 7);
    },
    ore(e, p, x, y, z) {
      const done = e.taken || flag(p.flagId);
      PR.stamp(done ? 'orespent' : 'ore', x, y, z, x * 3);
      if (!done) glint(x, y + 0.4, z, 0.3, 8);
    },
  };
  const pickup = (e, x, y, z) => {
    const it = G.DATA.items[e.item];
    const k = e.item === 'stella' ? 'drop_stella' : DROP[it && it.type] || 'drop_material';
    const c = DROPC[k];
    const pop = Math.min(1, e.t / 0.25); // 出てきた瞬間は小さく跳ねる
    const h = 0.5 + 0.07 * Math.sin(e.t * 3) + 0.5 * Math.sin(pop * PI) * (1 - pop * 0.3);
    const blink = e.t > 52 && Math.sin(e.t * 14) < -0.2; // 消える前の合図
    if (!blink) PR.stamp(k, x, y + h - (k === 'drop_material' ? 0.2 : 0), z, e.t * (k === 'drop_stella' ? 3 : 1.5), (k === 'drop_stella' ? 1.05 : 1.35) * (0.4 + 0.6 * pop));
    PR.fx('halo', x, y + h, z, 0.46, 1, 0, 1, c[0] * 0.8, c[1] * 0.8, c[2] * 0.8, 0.5);
    PR.fx('mote', x, y + 0.3, z, 0.03, 0.7, e.t * 0.0 + ((x * 7.1) % 1), 1.8, c[0] * 2.2, c[1] * 2.2, c[2] * 2.2, 0.9);
  };
  const doors = dt => {
    if (!site) return;
    const g = site.gate;
    if (g) {
      const zid = G.world.zoneId;
      const open = flag(zoneOf().gateFlag);
      let k = gates.get(zid) || 0;
      const was = k;
      k = clamp(k + (open ? dt : -dt) / 3.4, 0, 1);
      gates.set(zid, k);
      const c = Math.cos(g.yaw);
      const s = Math.sin(g.yaw);
      for (let i = 0; i < g.n; i++) {
        const u = (i + 0.5 - g.n / 2) * T;
        // 中央から外へ、順に沈む
        const q = ease(clamp(k * 1.7 - (Math.abs(i + 0.5 - g.n / 2) / g.n) * 1.2, 0, 1));
        const x = g.cx + u * c;
        const z = g.cz - u * s;
        const y = g.y - q * (GH + 0.05);
        if (q < 0.995) {
          PR.stamp('stardoor', x, y, z, g.yaw);
          tint[0] = open ? 0.3 : 1.7;
          tint[1] = open ? 1.2 : 0.3;
          tint[2] = open ? 1.5 : 0.1;
          PR.stamp('_starseam', x, y, z, g.yaw, 1, 0, 0, tint);
          if (was !== k) for (let j = 0; j < 2; j++) PR.fx('smoke', x + (j - 0.5) * 0.8 * c, g.y + 0.05, z - (j - 0.5) * 0.8 * s, 0.4, 0.3, (i * 0.37 + j * 0.5) % 1, 1.6, 0.55, 0.53, 0.52, 0.5);
        }
      }
    }
    const m = site.mg;
    if (m) {
      const open = moonOpen();
      const k = clamp((gates.get('moon') || 0) + (open ? dt : -dt) / 2.6, 0, 1);
      gates.set('moon', k);
      const a = ease(k) * 1.85;
      PR.stamp('moonleafL', m.x - 1.03, m.y + MY, m.z, -a);
      PR.stamp('moonleafR', m.x + 1.03, m.y + MY, m.z, a);
      if (k > 0.05) {
        tint[0] = 0.72 * k;
        tint[1] = 0.62 * k;
        tint[2] = 1.15 * k;
        PR.stamp('_veil', m.x, m.y + MY, m.z - 0.06, 0, 1.03, 0, 0, tint);
        for (let i = 0; i < 10; i++) PR.fx('mote', m.x + Math.cos(i * 0.63) * 0.9, m.y + 0.5 + 0.2 * (i % 5), m.z + 0.3 + Math.sin(i * 2.3) * 0.4, 0.045, 0.8, i / 10, 2.8, 1.8 * k, 1.5 * k, 2.9 * k, 0.9);
      }
    }
  };
  // 首布を巻く骨と、体の太さ(m)・骨からの高さ・前へのずれ・首の倒れ。野にいる同じ種類と、ひと目で見分けがつくように
  const NECK = {
    slime: ['body', 0.325, 0.05, 0],
    magma_slime: ['body', 0.35, 0.12, 0],
    night_wisp: ['head', 0.12, -0.1, -0.04],
    sky_wisp: ['head', 0.12, -0.12, 0],
    grudge_trent: ['tr2', 0.2, 0.28, 0],
    mudlurker: ['head', 0.24, 0.02, -0.12, 0.9],
    forest_stalker: ['neck', 0.13, 0, 0],
    deep_lurker: ['head', 0.17, 0, -0.2, 1.1],
    angler: ['base', 0.27, -0.02, -0.08, 1.2],
    crystal_scorpion: ['base', 0.17, 0.0, 0.16, 1.1],
    goblin: ['neck', 0.13, -0.05, 0],
    rust_walker: ['neck', 0.36, 0.04, 0],
    bog_serpent: ['head', 0.15, 0, -0.16, 1.1],
    mech_horse: ['neck', 0.2, 0.05, 0.02, 0.75],
    shadow_fenreed: ['neck', 0.13, 0, 0.02, 0.7],
  };
  const NECK0 = ['neck', 0.17, 0, 0.02, 0.7]; // 犬の体
  const scarves = () => {
    for (const e of G.world.entities) {
      if (e.kind !== 'pet' || e.dead || e.hp <= 0) continue;
      const r = X.actors && X.actors.get(e);
      const I = r && r.I;
      if (!I || !I.visible || !I.wp || !I.model || I.fade < 0.6) continue;
      const n = NECK[e.defId] || NECK0;
      const id = I.model.id;
      const b = id[n[0]] !== undefined ? id[n[0]] : id.chest !== undefined ? id.chest : id.body;
      if (b === undefined) continue;
      const y = I.wp[b * 3 + 1];
      if (!(y === y)) continue;
      PR.stamp('petscarf', I.wp[b * 3] + Math.sin(I.yaw) * n[3], y + n[2], I.wp[b * 3 + 2] + Math.cos(I.yaw) * n[3], I.yaw, n[1], n[4] || 0);
    }
  };
  PR.tickers = PR.tickers || [];
  PR.tickers.push(scarves);
  PR.tickers.push(dt => {
    const t = X.env.t || 0;
    const p0 = G.player;
    seen.length = 0;
    fires.length = 0;
    doors(dt);
    if (!p0) return;
    vis.x = p0.x / 20;
    vis.z = p0.y / 20;
    for (const e of G.world.entities) {
      if (e.dead || (e.kind !== 'prop' && e.kind !== 'pickup')) continue;
      const x = e.x / 20;
      const z = e.y / 20;
      const d = Math.hypot(x - vis.x, z - vis.z);
      if (d > 46) continue;
      const y = W.standAt ? W.standAt(x, z) : W.heightAt(x, z);
      if (e.kind === 'pickup') {
        pickup(e, x, y, z);
        continue;
      }
      const p = infoOf(e);
      if (!p || !BODY[p.type]) continue;
      near = d < 6;
      act[p.type](e, p, x, W.heightAt(x, z), z, dt, t);
      seen.push(e);
    }
  });

  // ======== 名札(2D の絵と同じ文言) ========
  const LH = { dig: 1.15, board: 2.55, rest: 1.75, portal: 2.85, melody: 2.0 };
  const lab = { text: '', color: '', size: 11, pri: 0, must: false, a: 1 };
  PR.labels = (ctx, project) => {
    if (!G.Labels) return;
    const duel = G.world.bossActive && !G.world.bossActive.dead;
    for (const e of seen) {
      if (e.dead) continue;
      const p = infoOf(e);
      const h = LH[p.type];
      if (!h) continue;
      if (duel && p.type !== 'portal' && p.type !== 'melody') continue; // 主と戦う間は、掲示板や焚き火を呼ばわらない
      const q = project(e.x, e.y, h);
      if (!q || q.depth > 34) continue;
      lab.must = false;
      lab.size = 11;
      lab.icon = null;
      if (p.type === 'dig') {
        if ((p.cond && !met(p.cond)) || flag(p.flagId)) continue;
        const has = G.Items.count('shovel') > 0;
        lab.text = has ? '光る土' : 'スコップが要る';
        lab.icon = 'shovel';
        lab.color = has ? '#ffd75e' : '#d8c8a8';
        lab.pri = 70;
      } else if (p.type === 'board') {
        lab.text = '掲示板';
        lab.icon = 'board';
        lab.color = '#ffe9a8';
        lab.pri = 72;
      } else if (p.type === 'rest') {
        lab.text = '焚き火で休む';
        lab.icon = 'rest';
        lab.color = '#9cf0bc';
        lab.pri = 72;
      } else if (p.type === 'portal') {
        const g = G.Guide.gate(p);
        if (duel && (!g.open || Math.hypot(e.x - G.player.x, e.y - G.player.y) > 110)) continue; // 主と戦う間は、門の名は目の前まで来た時だけ(閉じた門は出さない)
        lab.text = g.text;
        lab.color = g.open ? '#a8f4e2' : '#f0cfa0';
        lab.icon = g.open ? 'portal' : 'lock';
        lab.size = 12;
        lab.pri = 85;
        lab.must = true;
      } else {
        lab.text = '旋律を追う';
        lab.icon = 'note';
        lab.color = '#dcc0ff';
        lab.size = 12;
        lab.pri = 84;
        lab.must = true;
      }
      lab.a = clamp((34 - q.depth) / 6, 0, 1);
      if (G.Labels.at) G.Labels.at(0, 0, 1, e);
      G.Labels.add(ctx, q.x, q.y, { ...lab });
    }
  };
})();
