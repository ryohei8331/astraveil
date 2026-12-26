'use strict';
// ASTRAVEIL フル3D: 足を止める眺め。その場所でしか見られない大きな物と、荒れた所を覆う緑。
//   ruins: 広間の宙に吊られて回り続ける星の時計、南の壁の向こうから見下ろす巨像、西の大きな丸窓、東の壁の歯車、
//          星の炉、落ちた巨像の首、参道の列柱、壁の向こうへ続く大伽藍、壁を這う蔦
(() => {
  const X = G.gfx;
  const PR = X.props;
  if (!PR || !PR.parts) return;
  const P = PR.parts;
  const W = X.world;
  const TM = W.TM;
  const PI = Math.PI;
  const STEEL = '#66748a';
  const DARK = '#3d4757';
  const BRASS = '#b98b4c';
  const TEAL = '#58e6d2';
  const LEAF = ['#476b34', '#38592c', '#5c8040', '#4d7238'];

  // ======== 星の時計 ========
  // 半径1の輪。外の輪ほど太い
  const hoop = (B, w, d, n, hex) => {
    B.mat('metal', hex, { gloss: 0.5, par: 0.2 });
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * PI * 2 + 0.012;
      const a1 = ((i + 1) / n) * PI * 2 - 0.012;
      const am = (a0 + a1) / 2;
      const r1 = i % 4 ? 1 : 1.035;
      const pt = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
      B.tone(i % 2 ? 0.9 : 1.08, () => B.extrude([pt(1 - w, a0), pt(r1, a0), pt(r1 * 1.01, am), pt(r1, a1), pt(1 - w, a1), pt(1 - w, am)], i % 4 ? d : d * 1.35, 0.008));
    }
    const pts = [];
    for (let i = 0; i <= 40; i++) pts.push([Math.cos((i / 40) * PI * 2) * (1 - w), Math.sin((i / 40) * PI * 2) * (1 - w), 0]);
    B.glow('gem', TEAL, 1);
    B.tube(pts, 0.011, 4);
  };
  PR.kit('orr_a', B => {
    hoop(B, 0.09, 0.13, 28, STEEL);
    B.mat('metal', BRASS, { gloss: 0.6 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * PI * 2;
      B.at(Math.cos(a) * 1.05, Math.sin(a) * 1.05, 0, 0, () => {
        B.rotZ(a - PI / 2);
        B.box(0, 0, 0, i % 3 ? 0.03 : 0.06, i % 3 ? 0.08 : 0.17, 0.04, 0.006);
      });
    }
  });
  PR.kit('orr_b', B => {
    hoop(B, 0.07, 0.09, 20, BRASS);
    for (const [a, r, h] of [[0.4, 0.13, '#8f6a5a'], [2.3, 0.09, '#7fa8b8'], [4.4, 0.17, '#a08cb8']]) {
      B.mat('ashlar', h, { gloss: 0.35 });
      B.ball(Math.cos(a) * 0.965, Math.sin(a) * 0.965, 0, r, r, r, 12);
    }
  });
  PR.kit('orr_c', B => {
    hoop(B, 0.1, 0.12, 16, STEEL);
    B.mat('metal', BRASS, { gloss: 0.6 });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2;
      B.beam([Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0], [Math.cos(a) * 0.93, Math.sin(a) * 0.93, 0], 0.04, 0.04);
    }
  });
  PR.kit('_orr_core', B => {
    B.glow('gem', '#c8fff4', 1);
    B.lathe([[0, -1], [0.62, -0.32], [0.72, 0], [0.62, 0.32], [0, 1]], 6, { flat: true });
  });

  let orr = null;
  PR.tickers = PR.tickers || [];
  PR.tickers.push(() => {
    if (!orr || G.world.zoneId !== 'ruins') return;
    const t = X.frame ? X.scene.time || performance.now() / 1000 : 0;
    const { x, y, z } = orr;
    const k = 0.5 + 0.5 * Math.sin(t * 0.7);
    PR.stamp('orr_a', x, y, z, 0.35 + t * 0.05, 3.9, 0.18, t * 0.03);
    PR.stamp('orr_b', x, y, z, -t * 0.11, 2.95, 1.05 + 0.1 * Math.sin(t * 0.13), t * 0.09);
    PR.stamp('orr_c', x, y, z, t * 0.21, 1.95, 0.6 + t * 0.07, -t * 0.12);
    PR.stamp('_orr_core', x, y, z, t * 0.4, 0.66 + 0.03 * k, 0, 0, [0.5 + 0.4 * k, 1.4 + 0.7 * k, 1.3 + 0.6 * k]);
  });

  // ======== 巨像 ========
  // 南の壁の向こうに膝をつき、壁の縁へ両手をかけて広間をのぞきこむ。背に割れた輪を負う
  const colossus = B => {
    const steel = (hex, ms = 0.16) => {
      B.mat('metal', hex, { gloss: 0.35, par: 0.35 });
      B.ms = ms;
    };
    B.at(0, 0, 0, 0, () => {
      steel(STEEL);
      // 胴と胸
      B.at(0, 0, -1.2, 0, () => {
        B.rotX(0.14);
        B.extrude([[-4.2, 3], [4.2, 3], [5.6, 11], [6.3, 14.2], [3.4, 16.4], [-3.4, 16.4], [-6.3, 14.2], [-5.6, 11]], 4.6, 0.35);
        steel(DARK);
        B.box(0, 5, 2.35, 3.4, 8.2, 0.5, 0.15);
        for (const s of [-1, 1]) B.at(s * 3.2, 9.4, 2.35, 0, () => B.box(0, 0, 0, 2.2, 3.6, 0.5, 0.2));
        B.glow('gem', TEAL, 1);
        B.at(0, 11.4, 2.72, 0, () => {
          B.rotX(PI / 2);
          B.lathe([[1.05, 0], [0.92, 0.2], [0, 0.24]], 6, { flat: true });
        });
        steel(BRASS);
        B.at(0, 11.4, 2.62, 0, () => {
          B.rotX(PI / 2);
          B.lathe([[1.5, 0], [1.45, 0.3], [1.15, 0.34], [1.05, 0]], 12);
        });
      });
      // 頭: 縦に割れたかぶと。目は片方だけ灯る
      B.at(0, 17.0, 1.6, 0, () => {
        B.rotX(0.32);
        steel(DARK);
        B.lathe([[1.3, -1.6], [1.2, 0.2]], 10);
        steel(STEEL);
        B.lathe([[1.75, 0], [2.2, 0.8], [2.35, 2.2], [2.0, 3.5], [1.1, 4.5], [0, 4.9]], 10, { flat: true });
        steel('#4a5668');
        B.box(0, 0.2, 1.75, 0.5, 4.2, 0.9, 0.12);
        for (const s of [-1, 1]) {
          B.box(s * 1.15, 1.15, 1.7, 1.7, 0.5, 0.6, 0.1);
          B.box(s * 1.1, 2.35, 1.75, 1.7, 0.4, 0.75, 0.1);
          B.at(s * 2.25, 2.4, -0.1, 0, () => {
            B.rotZ(-s * 0.35);
            steel(BRASS);
            B.box(0, 0, 0, 0.42, 3.6, 0.9, 0.12);
            steel('#4a5668');
          });
        }
        B.glow('gem', TEAL, 1);
        B.box(1.1, 1.78, 1.92, 1.15, 0.42, 0.3);
        B.glow('gem', '#24504c', 1);
        B.box(-1.1, 1.78, 1.92, 1.15, 0.42, 0.3);
      });
      // 肩と腕。手は壁の縁にかかる
      for (const s of [-1, 1]) {
        steel(STEEL);
        B.ball(s * 7.3, 13.9, -0.6, 2.5, 2.3, 2.4, 9);
        steel(BRASS);
        B.at(s * 7.3, 13.9, -0.6, 0, () => {
          B.rotZ(-s * 0.5);
          B.lathe([[2.62, 0.4], [2.72, 0.7], [2.5, 1.0]], 12);
        });
        steel(DARK);
        B.beam([s * 7.8, 12.8, -0.4], [s * 9.5, 10.0, 0.4], 2.0, 2.1, 0.3);
        steel(STEEL);
        const hy = s > 0 ? 11.9 : 10.7; // その手がかかる壁の高さ(landmarks.js の hall)に合わせる
        B.beam([s * 9.5, 10.5, 0.2], [s * 8.6, hy + 0.1, 6.0], 2.3, 2.2, 0.35);
        B.at(s * 8.6, hy, 6.4, 0, () => {
          steel(DARK);
          B.box(0, -0.4, 0.2, 2.9, 1.0, 2.2, 0.25);
          for (let i = 0; i < 4; i++) {
            const fx = (i - 1.5) * 0.76;
            steel(i % 2 ? '#5b687c' : STEEL);
            const r = 1.85 - Math.abs(i - 1.5) * 0.18;
            B.beam([fx, 0.3, 1.0], [fx, 0.42, r], 0.7, 0.66, 0.12);
            steel('#4a5668');
            B.ball(fx, 0.3, r, 0.38, 0.36, 0.38, 7);
            steel(i % 2 ? '#5b687c' : STEEL);
            B.beam([fx, 0.34, r + 0.05], [fx, -0.75, r + 0.42], 0.64, 0.6, 0.12);
            B.beam([fx, -0.6, r + 0.38], [fx * 0.96, -1.65, r + 0.2], 0.5, 0.46, 0.1);
          }
        });
      }
      // 背の割れた輪
      B.at(0, 17.5, -3.6, 0, () => {
        for (let i = 0; i < 26; i++) {
          if (i > 15 && i < 20) continue;
          const a0 = -0.55 + (i / 26) * PI * 2;
          const a1 = a0 + (PI * 2) / 26 - 0.03;
          const pt = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
          steel(i % 2 ? STEEL : '#58657a');
          B.extrude([pt(7.6, a0), pt(8.9, a0), pt(8.9, a1), pt(7.6, a1)], 1.0, 0.08);
          if (i % 3 === 0) {
            B.glow('gem', TEAL, 1);
            const am = (a0 + a1) / 2;
            B.at(Math.cos(am) * 8.25, Math.sin(am) * 8.25, 0.56, 0, () => {
              B.rotZ(am);
              B.box(0, -0.6, 0, 0.16, 1.2, 0.1);
            });
          }
        }
      });
      // 肩から垂れる蔦
      for (const [x, y, w, h] of [[-6.8, 12.6, 2.6, 4.2], [4.4, 14.8, 2.2, 3.0], [8.4, 11.2, 1.6, 3.0]])
        for (let i = 0; i < 9; i++) B.leaves(x + (B.rnd() - 0.5) * w, y - B.rnd() * h, 2.0, 0.5, 0.9, 0.25, 14, 0.34, LEAF, 0.1);
    });
  };

  // ======== 壁を覆う緑 ========
  // 壁の上から垂れる蔦。x,y は壁の面、z は手前
  const drape = (B, w, top, n) => {
    for (let i = 0; i < n; i++) {
      const x = (B.rnd() - 0.5) * w;
      const L = (0.35 + 0.65 * B.rnd()) * top * (1 - Math.abs(x / w) * 0.7);
      const k = Math.max(2, Math.round(L / 0.55));
      for (let j = 0; j < k; j++) {
        const y = top - (j / k) * L;
        B.leaves(x + Math.sin(j * 1.3 + i) * 0.12, y, 0.12, 0.24 * (1 - (j / k) * 0.5), 0.36, 0.1, 11, 0.125, LEAF, 0.15);
      }
    }
  };
  const tuft = (B, n = 5) => {
    for (let i = 0; i < n; i++) {
      const x = (B.rnd() - 0.5) * 2.6;
      const s = 0.6 + 0.6 * B.rnd();
      B.leaves(x, 0.22 * s, 0.35 + B.rnd() * 0.5, 0.42 * s, 0.34 * s, 0.34 * s, 24, 0.15 * s, LEAF, 0.6);
    }
    B.mid(() => {
      for (let i = 0; i < 7; i++) B.bloom((B.rnd() - 0.5) * 2.4, 0.3 + B.rnd() * 0.3, 0.7 + B.rnd() * 0.3, 0.06, i % 2 ? '#e8f4ff' : '#a8d8f0');
    });
  };
  // ======== 歯車 ========
  // 半径1。歯の数を半径に比べて決めるので、大小がかみ合う
  const cog = (B, teeth, spokes) => {
    const da = (PI * 2) / teeth;
    const pt = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
    const k = 14 / teeth; // 歯の大きさは、どの歯車でも同じ
    B.ms = 0.5;
    for (let i = 0; i < teeth; i++) {
      const a = i * da;
      B.mat('metal', i % 7 === 3 ? '#4f5c70' : STEEL, { gloss: 0.5, par: 0.35 });
      B.tone(0.88 + 0.24 * B.rnd(), () => B.extrude([pt(1 - 0.34 * k, a), pt(1 - 0.13 * k, a), pt(1 - 0.11 * k, a + da * 0.16), pt(1.06, a + da * 0.32), pt(1.06, a + da * 0.62), pt(1 - 0.11 * k, a + da * 0.78), pt(1 - 0.13 * k, a + da), pt(1 - 0.34 * k, a + da)], 0.2 * k, 0.012));
    }
    const hoopz = (r0, r1, d, hex, n) => {
      B.mat('metal', hex, { gloss: 0.65, par: 0.2 });
      for (let i = 0; i < n; i++) {
        const a = (i / n) * PI * 2;
        const b = ((i + 1) / n) * PI * 2;
        B.extrude([pt(r0, a), pt(r1, a), pt(r1, b), pt(r0, b)], d, 0.006);
      }
    };
    hoopz(1 - 0.44 * k, 1 - 0.33 * k, 0.27 * k, BRASS, 24);
    hoopz(0.15, 0.27, 0.4 * k, BRASS, 14);
    hoopz(0.04, 0.17, 0.52 * k, DARK, 10);
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * PI * 2;
      B.mat('metal', '#59667b', { gloss: 0.45, par: 0.3 });
      B.at(0, 0, 0, 0, () => {
        B.rotZ(a);
        const r = 1 - 0.42 * k;
        B.extrude([[0.24, -0.1], [0.45, -0.055], [r, -0.1], [r, 0.1], [0.45, 0.055], [0.24, 0.1]], 0.13 * k, 0.012);
        B.glow('gem', TEAL, 1);
        B.box(0.52, -0.008, 0.075 * k, 0.3, 0.016, 0.02);
        B.near(() => {
          B.mat('metal', BRASS, { gloss: 0.6 });
          for (const x of [0.34, r - 0.06]) B.ball(x, 0, 0.075 * k, 0.026, 0.026, 0.02, 6);
        });
      });
    }
    B.glow('gem', '#ffc066', 1);
    B.at(0, 0, 0.27 * k, 0, () => {
      B.rotX(PI / 2);
      B.lathe([[0.1, 0], [0.07, 0.03], [0, 0.035]], 10);
    });
  };
  PR.kit('cogL', B => cog(B, 28, 7));
  PR.kit('cogS', B => cog(B, 14, 5));
  let cogs = null; // [型, x, y, z, 大きさ, 回る速さ, ずれ]
  let forge = null;
  PR.tickers.push(() => {
    if (!orr || G.world.zoneId !== 'ruins') return;
    const t = performance.now() / 1000;
    for (const [n, x, y, z, r, w, a] of cogs) PR.stamp(n, x, y, z, -PI / 2, r, 0, t * w + a);
    const { x, z } = forge;
    const k = 0.5 + 0.5 * Math.sin(t * 1.3);
    PR.stamp('orr_b', x, 4.4, z, t * 0.16, 1.95, PI / 2 + 0.1 * Math.sin(t * 0.5), 0);
    PR.stamp('orr_c', x, 6.7, z, -t * 0.22, 1.7, PI / 2 + 0.12 * Math.sin(t * 0.4 + 1), 0);
    PR.stamp('_orr_core', x, 5.5, z, t * 0.5, 0.95 + 0.05 * k, 0, 0, [3.4 + 1.2 * k, 1.5 + 0.5 * k, 0.4]);
    for (let i = 0; i < 6; i++) PR.fx('spark', x, 6.2, z, 0.035, 0.8, i / 6, 2.4, 3.4, 1.7, 0.5, 0.9);
  });

  // ======== 参道の列柱 ======== h: 高さ broken: 折れているか
  const pillar = (B, h, broken) => {
    B.ms = 0.3;
    B.mat('ashlar', '#66737f', { par: 0.45 });
    B.box(0, -0.1, 0, 1.56, 0.62, 1.56, 0.07);
    B.mat('ashlar', '#74818c', { par: 0.35 });
    B.lathe([[0.74, 0.5], [0.72, 0.66], [0.58, 0.78], [0.54, 0.95]], 14);
    const top = broken ? h : h - 0.9;
    for (let y = 0.95, i = 0; y < top - 0.05; i++) {
      const y1 = Math.min(top, y + 1.35);
      B.tone(0.9 + 0.2 * B.rnd(), () => B.lathe([[0.53, y], [0.55, y + 0.05], [0.53, y1 - 0.05], [0.51, y1]], 12, { flat: true }));
      y = y1;
    }
    B.mat('metal', BRASS, { gloss: 0.55, par: 0.35 });
    B.lathe([[0.55, 1.5], [0.63, 1.54], [0.63, 1.72], [0.55, 1.76]], 14);
    B.glow('gem', TEAL, 1);
    for (const a of [0, PI]) B.at(0, 0, 0, a, () => B.box(0, 2.0, 0.53, 0.05, Math.min(3.4, top - 3), 0.04));
    if (broken) {
      B.mat('ashlar', '#7d8993', { par: 0.3 });
      for (let i = 0; i < 6; i++) B.at(Math.cos(i * 1.05) * 0.3, h - 0.1, Math.sin(i * 1.05) * 0.3, i, () => B.box(0, 0, 0, 0.36, 0.12 + 0.5 * B.rnd(), 0.3, 0.05));
      return;
    }
    B.mat('metal', BRASS, { gloss: 0.55, par: 0.35 });
    B.lathe([[0.52, top - 0.2], [0.62, top - 0.12], [0.62, top], [0.54, top + 0.04]], 14);
    B.mat('ashlar', '#74818c', { par: 0.2 });
    B.lathe([[0.54, top], [0.66, top + 0.3], [0.98, top + 0.62]], 8);
    B.box(0, top + 0.6, 0, 1.6, 0.34, 1.6, 0.05);
  };
  // 左右の柱をつなぐ、尖った迫持。gap: 抜け落ちた所(0..1 の範囲)
  const arch = (B, w, y, rise, gap) => {
    const n = 18;
    const at = k => {
      const u = (k / n) * 2 - 1;
      return [u * (w / 2), y + rise * (1 - Math.pow(Math.abs(u), 1.7))];
    };
    B.ms = 0.3;
    for (let k = 0; k < n; k++) {
      const m = (k + 0.5) / n;
      if (gap && m > gap[0] && m < gap[1]) continue;
      const a = at(k);
      const b = at(k + 1);
      B.mat('ashlar', k % 2 ? '#6d7a86' : '#7a8792', { par: 0.25 });
      B.beam([a[0], a[1], 0], [b[0], b[1], 0], 0.72, 0.9, 0.06);
      B.glow('gem', TEAL, 1);
      B.beam([a[0], a[1] - 0.38, 0], [b[0], b[1] - 0.38, 0], 0.05, 0.12);
    }
    if (!gap) {
      B.mat('metal', BRASS, { gloss: 0.6, par: 0.3 });
      B.at(0, y + rise, 0.0, 0, () => B.box(0, -0.62, 0, 0.8, 1.1, 1.1, 0.12));
    } else {
      // 折れ口から垂れる蔦と導線
      for (const g of gap) {
        const p = at(g * n);
        for (let i = 0; i < 4; i++) for (let j = 0; j < 5 + i; j++) B.leaves(p[0] + (i - 1.5) * 0.16, p[1] - 0.3 - j * 0.42, (i % 2) * 0.2, 0.2, 0.34, 0.2, 9, 0.14, LEAF, 0.15);
      }
    }
  };

  // ======== 西の丸窓 ======== 半径1の輪・十二の花弁。奥から夕日が差す
  const rose = (B, R) => {
    const pt = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
    const seg = (r0, r1, n, d, m) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * PI * 2;
        const b = ((i + 1) / n) * PI * 2;
        m(i);
        B.extrude([pt(r0, a), pt(r1, a), pt(r1, b), pt(r0, b)], d, 0.03);
      }
    };
    B.ms = 0.25;
    seg(R * 0.98, R * 1.17, 32, 1.1, i => B.mat('ashlar', i % 2 ? '#6d7a86' : '#7d8a94', { par: 0.35 }));
    seg(R * 0.93, R * 0.985, 32, 0.8, () => B.mat('metal', BRASS, { gloss: 0.6, par: 0.2 }));
    seg(R * 0.3, R * 0.36, 20, 0.5, () => B.mat('metal', BRASS, { gloss: 0.6, par: 0.2 }));
    B.mat('metal', '#3a4454', { gloss: 0.4, par: 0.2 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * PI * 2;
      B.beam([...pt(R * 0.34, a), 0], [...pt(R * 0.95, a), 0], 0.17, 0.4, 0.03);
      const q = [];
      for (let j = 0; j <= 8; j++) q.push([...pt(R * (0.74 + 0.17 * Math.sin((j / 8) * PI)), a + ((j / 8) * PI) / 6), 0]);
      B.tube(q, 0.07, 5);
    }
    // 色硝子。いくつかは抜け落ちて、空の明るさがそのまま見える
    const GL = ['#ff9a3c', '#ffb75a', '#e8683a', '#ffc97a', '#f08a4a', '#58b8b0'];
    for (let i = 0; i < 12; i++)
      for (const [r0, r1, o] of [[0.36, 0.72, 0], [0.72, 0.94, 3]]) {
        const a = (i / 12) * PI * 2 + 0.012;
        const b = ((i + 1) / 12) * PI * 2 - 0.012;
        const gone = (i * 5 + o) % 11 === 3;
        B.glow('gem', gone ? '#fff1d0' : GL[(i * 2 + o) % 6], gone ? 1.6 : 0.75);
        B.extrude([pt(R * r0, a), pt(R * r1, a), pt(R * r1, (a + b) / 2), pt(R * r1, b), pt(R * r0, b)], 0.05);
      }
    B.glow('gem', '#ffdf9a', 1.3);
    B.at(0, 0, 0, 0, () => {
      B.rotX(PI / 2);
      B.lathe([[R * 0.3, 0], [R * 0.2, 0.08], [0, 0.1]], 16);
    });
  };

  // ======== 星の炉 ========
  const furnace = B => {
    B.ms = 0.3;
    B.mat('ashlar', '#5d6a76', { par: 0.5 });
    B.lathe([[2.35, -0.1], [2.35, 0.5], [2.1, 0.62], [2.1, 1.0], [1.7, 1.15]], 12, { flat: true });
    B.mat('metal', DARK, { gloss: 0.5, par: 0.3 });
    B.lathe([[1.62, 1.1], [1.5, 1.5], [1.15, 1.9], [1.1, 2.7], [1.35, 3.1], [0.9, 3.4], [0, 3.45]], 14);
    B.lathe([[0, 7.75], [0.9, 7.8], [1.35, 8.1], [1.1, 8.6], [1.0, 11.5], [1.4, 12.2], [1.4, 13]], 14);
    B.mat('metal', BRASS, { gloss: 0.6, par: 0.25 });
    for (const [r, y] of [[1.4, 1.72], [1.24, 2.3], [1.42, 3.0], [1.42, 8.02], [1.16, 9.2], [1.1, 10.6]]) B.lathe([[r - 0.08, y - 0.1], [r + 0.04, y - 0.06], [r + 0.04, y + 0.06], [r - 0.08, y + 0.1]], 16);
    for (let i = 0; i < 6; i++)
      B.at(0, 0, 0, (i / 6) * PI * 2, () => {
        // 炉心を抱く爪と、足もとの火口
        B.mat('metal', STEEL, { gloss: 0.5, par: 0.35 });
        B.beam([0, 3.0, 1.2], [0, 4.6, 1.95], 0.22, 0.36, 0.05);
        B.beam([0, 4.5, 1.93], [0, 6.6, 1.93], 0.2, 0.32, 0.05);
        B.beam([0, 6.5, 1.95], [0, 8.15, 1.2], 0.22, 0.36, 0.05);
        B.mat('metal', '#46536a', { gloss: 0.4, par: 0.3 });
        B.box(0, 0.55, 1.86, 0.9, 0.62, 0.5, 0.08);
        B.glow('gem', '#ff9a45', 1.3);
        B.box(0, 0.7, 2.1, 0.55, 0.26, 0.06);
        if (i % 2) {
          B.mat('metal', BRASS, { gloss: 0.6, par: 0.35 });
          B.tube([[0.5, 0.5, 2.0], [0.56, 1.7, 1.9], [0.5, 2.6, 1.45], [0.4, 3.1, 1.1]], 0.1, 7);
        }
      });
  };

  // ======== 落ちた巨像の首 ======== 横倒しで、三分の一が床に沈む
  const fallen = B => {
    const steel = (hex, ms = 0.35) => {
      B.mat('plaster', hex, { gloss: 0.15, par: 0.5 });
      B.ms = ms;
    };
    B.at(0, 1.05, 0, 0.5, () => {
      B.rotZ(0.95);
      B.rotX(-0.5);
      B.at(0, -2.0, 0, 0, () => {
        steel('#7d8991');
        B.lathe([[1.0, -0.9], [1.3, 0.2]], 12);
        steel('#98a3aa');
        B.lathe([[1.55, 0], [2.0, 0.7], [2.18, 1.7], [2.1, 2.8], [1.65, 3.7], [0.9, 4.25], [0, 4.45]], 14);
        // 顔: 眉・鼻・唇・閉じかけた目
        steel('#a4aeb4');
        B.at(0, 0, 0, 0, () => {
          B.extrude([[-1.25, 2.5], [1.25, 2.5], [1.35, 2.75], [0.6, 2.98], [0, 2.8], [-0.6, 2.98], [-1.35, 2.75]], 4.5, 0.08);
          B.beam([0, 2.65, 2.02], [0, 1.45, 2.42], 0.42, 0.4, 0.08);
          B.box(0, 0.78, 1.72, 0.95, 0.2, 0.5, 0.07);
          B.box(0, 0.5, 1.66, 0.8, 0.2, 0.5, 0.07);
          B.box(0, 0.0, 1.45, 1.1, 0.36, 0.6, 0.12);
        });
        for (const s of [-1, 1]) B.box(s * 0.82, 1.05, 1.62, 0.7, 0.9, 0.5, 0.16);
        B.glow('gem', '#0a1416', 1);
        for (const s of [-1, 1]) B.box(s * 0.78, 1.95, 1.86, 0.92, 0.42, 0.44, 0.04);
        B.glow('gem', TEAL, 1);
        B.box(-0.78, 2.04, 2.06, 0.62, 0.14, 0.08);
        // 冠の輪
        B.mat('metal', BRASS, { gloss: 0.5, par: 0.45 });
        B.lathe([[2.12, 2.95], [2.26, 3.0], [2.2, 3.35], [2.0, 3.4]], 16);
        for (let i = 0; i < 9; i++) B.at(0, 3.2, 0, -1.6 + i * 0.4, () => B.box(0, 0, 2.12, 0.2, i % 2 ? 0.75 : 1.15, 0.12, 0.04));
      });
    });
    P.rock(B, 2.0, 0.05, 1.2, 0.5, '#6d7984', 0.8, 0.5);
    P.rock(B, -1.9, 0.05, 1.7, 0.42, '#616d78', 0.8, 0.5);
    P.rock(B, 1.2, 0.02, -2.0, 0.6, '#6d7984', 0.8, 0.5);
    for (let i = 0; i < 26; i++) {
      const a = B.rnd() * PI * 2;
      const r = 1.6 + 0.8 * B.rnd();
      B.leaves(Math.cos(a) * r, 0.12 + 0.1 * B.rnd(), Math.sin(a) * r, 0.36, 0.2, 0.36, 16, 0.13, LEAF, 0.5);
    }
    for (let i = 0; i < 16; i++) B.leaves(-1.6 + 3 * B.rnd(), 2.1 + 0.7 * B.rnd(), -1.2 + 1.6 * B.rnd(), 0.5, 0.2, 0.45, 18, 0.12, LEAF, 0.35);
    B.mid(() => {
      for (let i = 0; i < 16; i++) B.bloom(-2.2 + 4.4 * B.rnd(), 0.3 + 0.2 * B.rnd(), 1.4 + 0.9 * B.rnd(), 0.07, i % 2 ? '#e8f4ff' : '#a8d8f0');
    });
  };

  // ======== 倒れた柱 ======== x の向きに長さ 7.6m
  const toppled = B => {
    B.at(0, 0.62, 0, 0, () => {
      B.rotZ(-PI / 2 + 0.015);
      let y = -3.7;
      for (let i = 0; i < 5; i++) {
        const L = [1.7, 1.35, 1.6, 0.9, 1.25][i];
        B.at((i % 2) * 0.05, y, (i - 2) * 0.05, i * 0.7, () => {
          B.mat('ashlar', i % 2 ? '#6d7a86' : '#7a8792', { par: 0.55 });
          B.ms = 0.3;
          B.lathe([[0, 0.02], [0.6, 0], [0.66, 0.05], [0.64, L - 0.06], [0.58, L], [0, L - 0.02]], 12, { flat: true });
        });
        y += L + 0.12;
      }
      B.mat('metal', BRASS, { gloss: 0.5, par: 0.45 });
      B.lathe([[0.66, -3.3], [0.74, -3.25], [0.74, -3.0], [0.66, -2.95]], 14);
    });
    for (let i = 0; i < 9; i++) P.rock(B, -3.6 + 7.4 * B.rnd(), 0, (B.rnd() < 0.5 ? -1 : 1) * (0.6 + 0.2 * B.rnd()), 0.16 + 0.2 * B.rnd(), i % 2 ? '#6d7984' : '#5d6873', 0.8, 0.5);
    for (let i = 0; i < 14; i++) B.leaves(-3.4 + 7 * B.rnd(), 0.1 + (i % 3 ? 0 : 1.15), (B.rnd() - 0.5) * 1.5, 0.4, 0.2, 0.3, 16, 0.12, LEAF, 0.4);
  };

  // ======== 浮き上がった床板 ========
  const heave = (B, n, w) => {
    for (let i = 0; i < n; i++)
      B.at((B.rnd() - 0.5) * w, -0.02 + 0.05 * B.rnd(), (B.rnd() - 0.5) * 1.4, B.rnd() * 6, () => {
        B.rotX((B.rnd() - 0.5) * 0.34);
        B.rotZ((B.rnd() - 0.5) * 0.3);
        B.mat('ashlar', i % 2 ? '#66747f' : '#74828c', { par: 0.3 });
        const s = 0.55 + 0.6 * B.rnd();
        B.rotX(-PI / 2); // 割れた板: 不ぞろいな多角形を寝かせる
        const q = [];
        for (let j = 0; j < 6; j++) {
          const a = (j / 6) * PI * 2;
          const r = s * (0.62 + 0.5 * B.rnd());
          q.push([Math.cos(a) * r, Math.sin(a) * r * 0.8]);
        }
        B.extrude(q, 0.13, 0.02);
      });
    for (let i = 0; i < n * 2; i++) P.rock(B, (B.rnd() - 0.5) * w * 1.2, 0, (B.rnd() - 0.5) * 2, 0.08 + 0.14 * B.rnd(), '#66727d', 0.8, 0.4);
  };

  // ======== 壁の向こうの大伽藍 ======== 霧に沈む柱の列と、灯の残る高窓
  const beyond = (B, len) => {
    B.noAO = true;
    B.ms = 0.1;
    const n = Math.round(len / 8.5);
    const H = 25;
    for (let i = 0; i <= n; i++) {
      const x = (i / n - 0.5) * len;
      const low = (i * 7 + 3) % 5 === 0;
      B.mat('ashlar', i % 2 ? '#56636e' : '#616e79');
      B.at(x, 0, -8.5, 0, () => {
        B.box(0, -1, 0, 3.6, 3, 3.6, 0.3);
        B.lathe([[1.5, 2], [1.3, 3], [1.2, low ? 15 : H - 2], [1.5, low ? 15.2 : H - 1], [2.1, low ? 15.3 : H]], 9, { flat: true });
      });
      if (i < n && !low && ((i + 1) * 7 + 3) % 5) {
        const w = len / n;
        for (let k = 0; k < 8; k++) {
          const p = q => {
            const u = (q / 8) * 2 - 1;
            return [x + w / 2 + (u * w) / 2, H - 1 + 5 * (1 - Math.pow(Math.abs(u), 1.8)), -8.5];
          };
          B.beam(p(k), p(k + 1), 1.2, 1.5);
        }
      }
      if (i < n) {
        // 奥の壁と、尖った高窓。灯は半分ほど残る
        const cx = x + len / n / 2;
        B.mat('ashlar', '#3e4a56');
        B.box(cx, -2, -17, len / n, 30, 1);
        const lit = (i * 3 + 1) % 4;
        B.glow('gem', lit === 0 ? '#5c4a35' : lit === 1 ? '#c98544' : '#8a5f38', lit === 0 ? 0.35 : 0.8);
        for (const o of [-1.5, 1.5]) B.at(cx + o, 8.5, -16.4, 0, () => B.extrude([[-1.05, 0], [1.05, 0], [1.05, 9.5], [0.6, 11], [0, 11.9], [-0.6, 11], [-1.05, 9.5]], 0.1));
        B.mat('metal', '#2c3541');
        for (const o of [-1.5, 1.5]) {
          B.box(cx + o, 8.5, -16.3, 0.14, 11.5, 0.12);
          for (const y of [11.4, 14.4, 17.4]) B.box(cx + o, y, -16.3, 2.1, 0.14, 0.12);
        }
      }
    }
  };

  PR.site((zone, api) => {
    orr = null;
    if (G.world.zoneId !== 'ruins') return;
    const cx = 16.5 * TM;
    const cz = 21.4 * TM;
    orr = { x: cx, y: 7.6, z: cz };
    api.lamp(cx, 6, cz, 13, 0.35, 1.0, 0.92);
    api.halo(cx, 7.6, cz, 1.7, 0.1, 0.42, 0.38, 0.5, 1);
    // 巨像
    const B = api.cluster('vista-colossus', 5);
    B.noAO = true;
    B.noShadow = true;
    B.at(cx, -3.6, W.d + 5.6, PI, () => colossus(B));
    api.halo(cx - 1.1, 15.2, W.d + 1.6, 1.3, 0.12, 0.5, 0.44, 0.6, 1);
    // 参道の列柱と迫持(地図の '*' と同じ所。js/data/zones.js)
    [[4, 0], [8, [0.42, 0.7]], [15, 0]].forEach(([tz, gap], i) => {
      const C = api.cluster('vista-arch' + i, 60 + i);
      const z = (tz + 0.5) * TM;
      C.at(11.5 * TM, 0, z, 0, () => pillar(C, 7.4, false));
      C.at(21.5 * TM, 0, z, 0, () => pillar(C, i === 1 ? 7.4 : 7.4, false));
      C.at(16.5 * TM, 0, z, 0, () => arch(C, 16, 7.3, 3.6, gap));
    });
    // 西の丸窓。発光通路はここへ向かって延びる
    const wz = 12.5 * TM;
    const R0 = api.cluster('vista-rose', 71);
    R0.noShadow = true;
    R0.at(1.5, 8.3, wz, PI / 2, () => rose(R0, 4.3));
    api.halo(2.6, 8.3, wz, 4.6, 0.42, 0.21, 0.08, 0.55, 1);
    api.lamp(3.4, 6.5, wz, 15, 1.5, 0.78, 0.32);
    // 東の壁の歯車
    const ex = W.w - 1.75;
    cogs = [
      ['cogL', ex, 5.6, 14.6, 4.0, 0.1, 0],
      ['cogS', ex, 8.5, 9.6, 2.0, -0.2, 0.11],
      ['cogS', ex + 0.1, 4.2, 20.2, 2.0, -0.2, 0.3],
      ['cogL', ex + 0.5, 13.2, 17.4, 4.0, -0.1, 0.05],
    ];
    const C1 = api.cluster('vista-cogs', 72);
    C1.at(W.w - 1.2, 0, 14.6, -PI / 2, () => {
      C1.mat('metal', DARK, { gloss: 0.4, par: 0.4 });
      for (const [x, y, r] of [[0, 5.6, 0.9], [-5, 8.5, 0.6], [5.6, 4.2, 0.6]]) {
        C1.box(x, 0, 0, r * 1.3, y + r, 0.4, 0.08);
        C1.at(x, y, 0.1, 0, () => {
          C1.rotX(PI / 2);
          C1.lathe([[r, 0], [r, 0.25], [r * 0.5, 0.3]], 14);
        });
      }
      C1.mat('metal', BRASS, { gloss: 0.6, par: 0.4 });
      for (const [y, d] of [[0.7, 0.3], [1.15, 0.24], [1.5, 0.18]]) C1.beam([-8.2, y, 0.35], [8, y, 0.35], d, d, 0.05);
      for (let i = 0; i < 7; i++) C1.box(-7.4 + i * 2.4, 0.4, 0.35, 0.18, 1.4, 0.5, 0.04);
    });
    api.lamp(W.w - 3.2, 5.6, 14.6, 9, 0.9, 0.55, 0.25);
    // 星の炉
    const fx = 26.5 * TM;
    const fz = 6.5 * TM;
    forge = { x: fx, z: fz };
    const F0 = api.cluster('vista-forge', 73);
    F0.at(fx, 0, fz, 0.3, () => furnace(F0));
    api.lamp(fx, 5.5, fz, 14, 2.6, 1.25, 0.42);
    api.lamp(fx, 1.2, fz + 2.8, 5, 1.4, 0.6, 0.2);
    api.halo(fx, 5.5, fz, 3.0, 0.6, 0.27, 0.08, 0.6, 1);
    // 落ちた首と、倒れた柱
    const H0 = api.cluster('vista-head', 74);
    H0.at(5.5 * TM, 0, 6.5 * TM, 0.6, () => fallen(H0));
    const T0 = api.cluster('vista-toppled', 75);
    T0.at(6.5 * TM, 0, 17.5 * TM, 0, () => toppled(T0));
    // 浮き上がった床板。通り道と廟は避ける
    [[8.4, 3.2], [9, 8.6], [29.6, 4.2], [23.6, 9.2], [2.6, 14.4], [9.6, 15.2], [23.4, 20.6], [3.2, 22.4], [30, 13.6]].forEach(([tx, tz], i) => {
      const C = api.cluster('vista-heave' + i, 80 + i);
      C.at(tx * TM, 0, tz * TM, i * 0.9, () => heave(C, 4, 2.6));
    });
    // 壁の向こう
    [[W.w / 2, 0, 0, W.w + 26], [0, W.d / 2, PI / 2, W.d + 26], [W.w, W.d / 2, -PI / 2, W.d + 26], [W.w / 2, W.d + 6, PI, W.w + 26]].forEach(([x, z, yaw, len], i) => {
      const C = api.cluster('vista-beyond' + i, 90 + i);
      C.noShadow = true;
      C.at(x, 0, z, yaw, () => beyond(C, len));
    });
    // 壁の緑。[x, z, 向き, 幅, 高さ]
    const L = [
      [5, 1.35, 0, 4.2, 6.5], [24.5, 1.35, 0, 3.4, 5.4], [30, 1.35, 0, 3.6, 7],
      [1.35, 7, PI / 2, 4.4, 6.4], [1.35, 16, PI / 2, 3.2, 5], [1.35, 21.5, PI / 2, 4.2, 6.8],
      [32.65, 5, -PI / 2, 4.2, 6.2], [32.65, 12.5, -PI / 2, 3.6, 5.6],
      [4.5, 24.65, PI, 4, 5.6], [10.5, 24.65, PI, 3.4, 6.6], [21.5, 24.65, PI, 3.2, 5.2],
    ];
    L.forEach(([tx, tz, yaw, w, h], i) => {
      const C = api.cluster('vista-green' + i, 20 + i);
      const x = tx < 2 ? 1.2 : tx > 32 ? W.w - 1.2 : tx * TM;
      const z = tz < 2 ? 1.2 : tz > 24 ? W.d - 1.2 : tz * TM;
      C.noShadow = true;
      C.at(x, 0, z, yaw, () => {
        drape(C, w, h, Math.round(w * 3.2));
        tuft(C, 5);
        if (i % 3 === 1) C.at(1.7, 1.0, 0.45, 0, () => {
          C.rotX(-0.28);
          C.scale(1.15);
          cog(C, 14, 5);
        });
        if (i % 3 === 0) {
          P.rock(C, -1.7, 0.05, 0.5, 0.42, '#5d6873', 0.75, 0.6);
          P.rock(C, -1.15, 0.0, 0.75, 0.24, '#67727c', 0.8, 0.6);
        }
      });
    });
  });
})();
