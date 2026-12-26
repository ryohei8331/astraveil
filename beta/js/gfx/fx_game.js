'use strict';
// ASTRAVEIL フル3D: ゲームの出来事を演出に写す係。
//
// ゲーム側(js/game, js/data)は今までどおり G.fx.burst / ring / flash と、draw() を持つ物(弾・範囲・沼)を出すだけでよい。
// ここが 3D 表示の間だけそれを受け取り、fx3d.js の粒・印・帯・立体で描き直す。3D が止まれば自動で元の2Dに戻る。
//   弾(proj / eproj)      … 属性と label から見た目を選ぶ
//   範囲(kind 'fx')        … 形の特徴から5種類を見分ける。見分けられないものは2Dのまま残す
//   沼(hazard)・写し身(decoy)・潜った敵・突進のためも扱う
// 印の半径と時間は、必ずゲームの当たり判定と同じ値を使う。
(() => {
  const X = G.gfx;
  const fx = X.fx;
  if (!fx) return;
  const W = X.world;
  const { emit, count, glow, mark, stamp, strand, ribbon, bolt, solid, rock, lamp, follow, M, R } = fx;
  const T = 20;
  const PI = Math.PI;
  const TAU = PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const live = () => fx.on;

  // 色は文字列のまま渡ってくるので、一度だけ変換して覚えておく
  const cols = new Map();
  const lin = hex => {
    let c = cols.get(hex);
    if (!c) {
      const h = /^#[0-9a-f]{3}$/i.test(hex) ? '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3] : hex;
      c = /^#[0-9a-f]{6}$/i.test(h) ? X.lin(h) : [0.8, 0.8, 0.8];
      cols.set(hex, c);
    }
    return c;
  };
  // 光らせる時の色: いちばん強い成分を1にそろえ、少し鮮やかにする
  const vivids = new Map();
  const vivid = hex => {
    let c = vivids.get(hex);
    if (!c) {
      const a = lin(hex);
      const m = Math.max(a[0], a[1], a[2], 0.01);
      c = [(a[0] / m) ** 1.25, (a[1] / m) ** 1.25, (a[2] / m) ** 1.25];
      vivids.set(hex, c);
    }
    return c;
  };

  // ---- 地面の色(土けむり・草の切れ端) ----
  const soil = new Float32Array(3);
  const grassC = [new Float32Array(3), new Float32Array(3)];
  let flowerC = null;
  const FLOWERS = [
    [0.86, 0.82, 0.74],
    [0.82, 0.32, 0.42],
    [0.86, 0.62, 0.16],
    [0.42, 0.4, 0.8],
  ];
  const landColors = () => {
    const b = W.bio || {};
    const s = X.lin(b.soil || '#857a68');
    const g1 = X.lin(b.a || '#7d9148');
    const g2 = X.lin(b.b || '#4d7039');
    for (let i = 0; i < 3; i++) {
      soil[i] = s[i] * 1.15;
      grassC[0][i] = g1[i] * 1.25;
      grassC[1][i] = g2[i] * 1.4;
    }
    flowerC = b.flowers > 0 ? FLOWERS : null;
  };
  // その場所の足もと: 0=土 1=砂 2=石 3=草 4=水 5=雪
  const footing = (x, z) => {
    if (G.world.zone && G.world.zone.underwater) return 1;
    const t = W.tileAt(x, z);
    if (W.standAt(x, z) > W.waterY + 0.12) {
      if (t === '~' || W.heightAt(x, z) < W.waterY + 0.03) return 2; // 桟橋や橋の上。下が水でも、足もとは乾いた板
    } else if (t === '~') return 4;
    if (W.sample('water', x, z) > 0.45 && W.heightAt(x, z) < W.waterY + 0.03) return 4;
    if (G.world.zone && G.world.zone.biome === 'moon') return 5;
    if (W.sample('slab', x, z) > 0.4) return 2;
    if (W.sample('sand', x, z) > 0.4) return 1;
    if (W.grassAt(x, z) > 0.35) return 3;
    return 0;
  };
  const dustCol = new Float32Array(3);
  const dustAt = (x, z) => {
    const f = footing(x, z);
    if (f === 1) {
      const s = X.lin((W.bio && W.bio.sand) || '#d9c698');
      dustCol[0] = s[0];
      dustCol[1] = s[1];
      dustCol[2] = s[2];
    } else if (f === 5) dustCol.fill(0.75);
    else if (f === 2) {
      dustCol[0] = 0.42;
      dustCol[1] = 0.39;
      dustCol[2] = 0.35;
    } else {
      dustCol[0] = soil[0] * 1.2 + 0.05;
      dustCol[1] = soil[1] * 1.2 + 0.05;
      dustCol[2] = soil[2] * 1.2 + 0.05;
    }
    return f;
  };

  // ======== 部品 ========
  // 土けむりの輪
  const dustRing = (x, z, r, n, speed, size, a = 1) => {
    dustAt(x, z);
    const y = W.standAt(x, z);
    n = count(n);
    for (let i = 0; i < n; i++) {
      const g = (i / n) * TAU + rnd(0, 0.5);
      const c = Math.cos(g);
      const s = Math.sin(g);
      const v = speed * rnd(0.6, 1.2);
      emit('dust', x + c * r, y + size * 0.3, z + s * r, c * v, rnd(0.2, 0.9), s * v, dustCol[0], dustCol[1], dustCol[2], size * rnd(0.7, 1.3), rnd(0.55, 1.0), 0, a);
    }
  };
  const puff = (x, y, z, size, n = 3, a = 1) => {
    dustAt(x, z);
    n = count(n);
    for (let i = 0; i < n; i++)
      emit('dust', x + rnd(-0.15, 0.15), y + size * 0.25, z + rnd(-0.15, 0.15), rnd(-0.7, 0.7), rnd(0.1, 0.6), rnd(-0.7, 0.7), dustCol[0], dustCol[1], dustCol[2], size * rnd(0.7, 1.2), rnd(0.4, 0.75), 0, a);
  };
  const sparks = (x, y, z, dx, dy, dz, n, speed, spread, r, g, b, size = 0.028, life = 0.34) => {
    n = count(n);
    for (let i = 0; i < n; i++) {
      const v = speed * rnd(0.35, 1.15);
      emit('spark', x, y, z, (dx + rnd(-spread, spread)) * v, (dy + rnd(-spread, spread)) * v, (dz + rnd(-spread, spread)) * v, r, g, b, size * rnd(0.7, 1.4), life * rnd(0.6, 1.4));
    }
  };
  // 四方へ飛ぶ種類の粒
  const spray = (kind, x, y, z, n, speed, up, r, g, b, size, life, vary = 0.25) => {
    n = count(n);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = speed * Math.sqrt(Math.random());
      const k = 1 + rnd(-vary, vary);
      emit(kind, x + Math.cos(a) * 0.1, y, z + Math.sin(a) * 0.1, Math.cos(a) * v, up * rnd(0.35, 1.1), Math.sin(a) * v, r * k, g * k, b * k, size * rnd(0.6, 1.35), life * rnd(0.65, 1.3));
    }
  };
  const splash = (x, y, z, k) => {
    spray('drop', x, y + 0.05, z, 14 * k, 1.6 + 1.2 * k, 3.4 + 1.2 * k, 0.55, 0.72, 0.8, 0.05, 0.6);
    spray('mist', x, y + 0.15, z, 4 * k, 0.9, 0.8, 0.75, 0.85, 0.9, 0.55 * Math.sqrt(k), 0.7);
    stamp(M.ripple, x, z, 0.9 + 0.7 * k, 0.9, 0.6, 0.8, 0.95, 0.9);
  };

  // ======== 当たった相手の手触り ========
  const FEEL = {
    slime: 'goo', magma_slime: 'magma', grudge_trent: 'wood', forest_stalker: 'wood', crystal_scorpion: 'crystal',
    rust_walker: 'metal', kagachimaru: 'metal', mech_horse: 'metal', archive: 'metal', night_wisp: 'spirit', sky_wisp: 'spirit',
    lich_quartet: 'bone', lich_clone: 'bone', shadow_fenreed: 'spirit', fenreed: 'spirit', yoglim: 'wet', yoglim_tentacle: 'wet', angler: 'wet',
    mudlurker: 'mud', deep_lurker: 'wet', kagami: 'crystal', maestro: 'metal',
  };
  const debris = (e, x, y, z, dx, dz, k) => {
    const c = lin((e.def && e.def.color) || '#8a7a6a');
    const f = FEEL[e.defId] || 'hide';
    const go = (kind, n, sp, up, r, g, b, size, life) => {
      n = count(n * k);
      for (let i = 0; i < n; i++)
        emit(kind, x, y, z, (dx + rnd(-0.8, 0.8)) * sp * rnd(0.4, 1.1), up * rnd(0.3, 1.1), (dz + rnd(-0.8, 0.8)) * sp * rnd(0.4, 1.1), r, g, b, size * rnd(0.6, 1.4), life * rnd(0.7, 1.3));
    };
    if (f === 'goo') go('drop', 9, 2.6, 2.6, c[0] * 1.2 + 0.08, c[1] * 1.2 + 0.08, c[2] * 1.2 + 0.08, 0.075, 0.55);
    else if (f === 'magma') go('ember', 9, 2.6, 2.4, 1.7, 0.5, 0.1, 0.09, 0.6);
    else if (f === 'wood') {
      go('chip', 7, 3, 2.4, 0.2, 0.13, 0.07, 0.06, 0.7);
      go('leaf', 6, 2.4, 1.8, grassC[1][0], grassC[1][1], grassC[1][2], 0.1, 1.3);
    } else if (f === 'crystal') go('shard', 9, 3.2, 2.6, 0.45, 0.75, 1.0, 0.09, 0.7);
    else if (f === 'metal') go('spark', 12, 6, 2.4, 1.7, 1.0, 0.4, 0.026, 0.5);
    else if (f === 'bone') go('chip', 8, 3, 2.4, 0.72, 0.68, 0.58, 0.055, 0.7);
    else if (f === 'spirit') go('shade', 4, 1.4, 0.8, c[0] * 0.7 + 0.02, c[1] * 0.7 + 0.02, c[2] * 0.7 + 0.04, 0.36, 0.5);
    else if (f === 'wet' || f === 'mud') {
      const m = f === 'mud';
      go('drop', 9, 2.6, 2.6, m ? 0.12 : 0.4, m ? 0.09 : 0.58, m ? 0.05 : 0.7, 0.06, 0.55);
    } else {
      go('chip', 4, 2.6, 2.2, c[0] * 0.8 + 0.05, c[1] * 0.8 + 0.05, c[2] * 0.8 + 0.05, 0.035, 0.5);
      go('dust', 2, 1.2, 0.6, c[0] * 0.5 + 0.2, c[1] * 0.5 + 0.2, c[2] * 0.5 + 0.2, 0.34, 0.45);
    }
  };

  // 一瞬の止め。続けざまの当たりで動きが鈍らないよう、間をあける
  let holdAt = -1;
  let wall = 0; // 止まらない時計
  const hold = t => {
    if (wall - holdAt < 0.13) return;
    holdAt = wall;
    G.fx.hitstop(t);
  };

  // 刃の速さの向き(帯の係が毎コマ更新する)。火花はこの向きへ流れる
  const swing = { x: 0, y: 0, z: 0, on: 0, h: 0 }; // 刃先の向きと、いまの高さ
  const ELEM = {
    fire: [1.8, 0.4, 0.08],
    aqua: [0.3, 0.85, 1.7],
    gale: [0.55, 1.45, 0.85],
    terra: [1.05, 0.58, 0.22],
    volt: [1.35, 1.4, 0.42],
  };
  const strike = (e, crit, o) => {
    const r = X.actors && X.actors.get(e);
    const p = G.player;
    // 火花は、ゲームの点ではなく、いま見えている体の上に出す
    const ex = r && r.I ? r.I.pos[0] : e.x / T;
    const ez = r && r.I ? r.I.pos[2] : e.y / T;
    let dx = ex - p.x / T;
    let dz = ez - p.y / T;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    const h = r ? r.height : 1.2;
    const gy = r ? r.y : W.standAt(ex, ez);
    const rad = Math.min(r ? r.radius : 0.5, 1.4);
    const x = ex - dx * rad * 0.75;
    const z = ez - dz * rad * 0.75;
    // 刃先が通った高さで、体の範囲に収まる所
    const y = !o.magic && swing.on > 0 ? clamp(swing.h * 0.6 + (gy + h * 0.55) * 0.4, gy + h * 0.35, gy + Math.min(h * 0.85, 1.9)) : gy + clamp(h * 0.55, 0.35, 1.3);
    const k = crit ? 1.5 : p.attackStep === 3 && !o.magic ? 1.22 : 1;
    if (o.magic) {
      const c = ELEM[o.element] || ELEM.aqua;
      emit('pop', x, y, z, 0, 0, 0, c[0] * 0.8, c[1] * 0.8, c[2] * 0.8, 0.55 * k, 0.14);
      emit('star', x, y, z, 0, 0, 0, c[0] * 0.8 + 0.2, c[1] * 0.8 + 0.2, c[2] * 0.8 + 0.2, 0.5 * k, 0.12);
      sparks(x, y, z, dx * 0.4, 0.4, dz * 0.4, 7 * k, 4.5, 0.7, c[0], c[1], c[2], 0.026, 0.3);
      debris(e, x, y, z, dx, dz, 0.6);
      return;
    }
    // 白く硬い星と、斬った向きの一筋。0.1秒ほど止まって見える
    const sx = swing.on > 0 ? swing.x : -dz;
    const sy = swing.on > 0 ? swing.y : 0.35;
    const sz = swing.on > 0 ? swing.z : dx;
    const w = crit ? 1.7 : 1.5;
    emit('star', x, y, z, 0, 0, 0, w * 0.8, crit ? 0.95 : 0.98, crit ? 0.25 : 0.55, crit ? 0.75 : 0.27 * k, crit ? 0.14 : 0.085);
    emit('pop', x, y, z, 0, 0, 0, 1.15, 0.62, 0.2, crit ? 0.9 : 0.32 * k, 0.12); // 大きく爆ぜるのは会心だけ。ふつうの一撃は相手の姿を隠さない
    emit('cut', x, y, z, sx * 0.4, sy * 0.4, sz * 0.4, 1.45, 1.25, 1.0, (crit ? 1.5 : 1.15) * k, crit ? 0.2 : 0.15);
    if (crit) {
      emit('cut', x, y, z, -sz * 0.3 + sx * 0.2, 0.32, sx * 0.3 + sz * 0.2, 1.7, 1.2, 0.4, 1.5 * k, 0.2, 0.02);
      stamp(M.wave, ex, ez, 1.8, 0.3, 1.3, 0.95, 0.3, 0.7);
    }
    sparks(x, y, z, dx * 0.55 + sx * 0.75, 0.25 + sy * 0.4, dz * 0.55 + sz * 0.75, (crit ? 22 : 14) * k, 8.5, 0.5, 1.8, crit ? 1.05 : 0.85, crit ? 0.28 : 0.3, 0.034, 0.36);
    debris(e, x, y, z, dx, dz, k);
    lamp(x, y + 0.2, z, 1.5, 1.05, 0.6, 3.2 * k, 0.13);
    hold(crit ? 0.075 : p.attackStep === 3 ? 0.06 : G.DATA.items[p.equipment.weapon] && G.DATA.items[p.equipment.weapon].big ? 0.055 : 0.036); // 大剣は一撃ごとに重く止まる
    if (X.camera.kick) X.camera.kick(sx * 0.5 + dx * 0.5, sy * 0.4, sz * 0.5 + dz * 0.5, crit ? 0.055 : p.attackStep === 3 ? 0.042 : 0.02);
  };

  // ======== 爆ぜる・砕ける ========
  const explode = (x, y, z, k, r = 1.7, g = 0.62, b = 0.14) => {
    emit('star', x, y, z, 0, 0, 0, r + 0.2, g + 0.6, b + 0.4, 1.7 * k, 0.15);
    emit('pop', x, y, z, 0, 0, 0, r, g, b, 2.1 * k, 0.24);
    let n = count(11 * k);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const u = rnd(-0.2, 1);
      const v = rnd(1.5, 4.2) * k;
      emit('fire', x, y, z, Math.cos(a) * v, u * v * 0.8 + 0.6, Math.sin(a) * v, r, g, b, rnd(0.6, 1.05) * k, rnd(0.42, 0.8));
    }
    n = count(4 * k);
    for (let i = 0; i < n; i++) emit('smoke', x + rnd(-0.4, 0.4) * k, y + rnd(0, 0.5), z + rnd(-0.4, 0.4) * k, rnd(-0.5, 0.5), rnd(0.5, 1.2), rnd(-0.5, 0.5), 0.1, 0.09, 0.085, 1.1 * k, rnd(0.9, 1.5), 0.12, 0.8);
    sparks(x, y, z, 0, 0.7, 0, 16 * k, 7 * Math.sqrt(k), 0.9, r, g * 1.3, b * 1.4, 0.03, 0.5);
    n = count(9 * k);
    for (let i = 0; i < n; i++) emit('ember', x, y, z, rnd(-2.4, 2.4) * k, rnd(0.8, 3), rnd(-2.4, 2.4) * k, r, g * 1.1, b, rnd(0.05, 0.1), rnd(0.7, 1.5));
    lamp(x, y + 0.5, z, r * 2, g * 2, b * 2, 8 * k, 0.45);
  };
  const crackle = (x, y, z, n, len, r = 1.4, g = 1.35, b = 0.75) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const u = rnd(-0.3, 0.9);
      bolt(x, y, z, x + Math.cos(a) * len, y + u * len * 0.7, z + Math.sin(a) * len, 0.045, len * 0.16, rnd(0.09, 0.18), r, g, b, 1, Math.random() * 0.05, 8);
    }
  };
  const quake = (x, z, r, k = 1) => {
    stamp(M.crack, x, z, r, 1.5, 0.5, 0.28, 0.08, 1, Math.random() * 6);
    dustRing(x, z, r * 0.35, 15 * k, r * 1.35, 0.95 * Math.sqrt(k), 1.1);
    const y = W.standAt(x, z);
    dustAt(x, z);
    const n = count(8 * k);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const v = rnd(1.4, 3.6);
      rock(x + Math.cos(a) * r * 0.3, y + 0.1, z + Math.sin(a) * r * 0.3, Math.cos(a) * v, rnd(2.6, 5.4), Math.sin(a) * v, rnd(0.05, 0.13), dustCol[0] * 0.75, dustCol[1] * 0.72, dustCol[2] * 0.7, rnd(0.9, 1.4));
    }
  };
  const skyBolt = (x, z) => {
    const y = W.standAt(x, z);
    const c = X.camera.pos;
    // 画面の上から落ちてくるよう、少しだけカメラから離れる側へ傾ける
    const a = Math.atan2(z - c[2], x - c[0]) + rnd(-0.7, 0.7);
    const tx = x + Math.cos(a) * 3.4;
    const tz = z + Math.sin(a) * 3.4;
    bolt(tx, y + 15, tz, x, y, z, 0.3, 0.95, 0.26, 1.35, 1.3, 0.85, 1.15);
    bolt(tx, y + 15, tz, x, y, z, 0.11, 1.3, 0.3, 1.2, 1.15, 0.9, 0.9, 0.03);
    for (let i = 0; i < 3; i++) {
      const u = rnd(0.25, 0.65);
      const bx = tx + (x - tx) * u;
      const by = y + 15 * (1 - u);
      const bz = tz + (z - tz) * u;
      const g = Math.random() * TAU;
      bolt(bx, by, bz, bx + Math.cos(g) * 2.6, by - rnd(2, 4), bz + Math.sin(g) * 2.6, 0.07, 0.5, 0.17, 1.2, 1.2, 0.85, 0.9, 0.01, 9);
    }
    emit('star', x, y + 0.5, z, 0, 0, 0, 1.6, 1.55, 1.1, 2.6, 0.2);
    emit('pop', x, y + 0.6, z, 0, 0, 0, 1.5, 1.4, 0.7, 3.4, 0.26);
    crackle(x, y + 0.15, z, 6, 2.1);
    sparks(x, y + 0.2, z, 0, 0.8, 0, 24, 8, 1, 1.7, 1.45, 0.6, 0.03, 0.5);
    stamp(M.scorch, x, z, 1.7, 5, 1.4, 1.1, 0.4, 0.9);
    stamp(M.wave, x, z, 3, 0.4, 1.5, 1.4, 0.6, 1);
    dustRing(x, z, 0.7, 12, 3.6, 0.8);
    spray('smoke', x, y + 0.3, z, 4, 0.5, 0.9, 0.16, 0.15, 0.14, 0.9, 1.2);
    lamp(x, y + 2, z, 3.4, 3.2, 2.1, 15, 0.5);
  };
  const galeBlast = (x, z, r) => {
    const y = W.standAt(x, z);
    // 地を這う風の輪を何本も、少しずつずらして走らせる
    for (let i = 0; i < 9; i++) gusts.push(x, y + 0.25 + 0.17 * i + Math.random() * 0.2, z, r * rnd(0.8, 1.05), Math.random() * TAU, rnd(1.9, 3.1), i * 0.012);
    stamp(M.wave, x, z, r, 0.42, 0.75, 1.3, 0.95, 0.9);
    dustRing(x, z, 0.9, 20, r * 1.7, 0.85, 0.9);
    cutGrass(x, z, 0, PI, r * 0.95, 34, true);
    if (W.forestAt && W.forestAt(x, z) > 0.2) spray('leaf', x, y + 0.6, z, 14, r * 1.6, 2.4, grassC[1][0], grassC[1][1], grassC[1][2], 0.11, 1.5);
  };
  // 風の弧: 数だけ持ち、毎コマ帯として描く
  const gusts = {
    N: 24,
    D: new Float32Array(24 * 8), // x y z 最終半径 角度 長さ 時刻 有効
    at: 0,
    push(x, y, z, r, a, len, wait) {
      const o = this.at * 8;
      this.at = (this.at + 1) % this.N;
      this.D[o] = x;
      this.D[o + 1] = y;
      this.D[o + 2] = z;
      this.D[o + 3] = r;
      this.D[o + 4] = a;
      this.D[o + 5] = len;
      this.D[o + 6] = -wait;
      this.D[o + 7] = 1;
    },
    draw(dt) {
      const D = this.D;
      const SEG = 12;
      for (let i = 0; i < this.N; i++) {
        const o = i * 8;
        if (!D[o + 7]) continue;
        D[o + 6] += dt;
        const t = D[o + 6];
        if (t < 0) continue;
        const u = t / 0.55;
        if (u >= 1) {
          D[o + 7] = 0;
          continue;
        }
        const e = 1 - (1 - u) ** 2.4;
        const r0 = 0.5 + (D[o + 3] - 0.5) * e;
        const a0 = D[o + 4] + e * 2.6;
        const al = Math.sin(Math.min(1, u * 3) * PI * 0.5) * (1 - u) ** 1.2;
        const wd = 0.05 + 0.2 * e;
        let px = 0;
        let pz = 0;
        for (let k = 0; k <= SEG; k++) {
          const v = k / SEG;
          const a = a0 + D[o + 5] * v;
          const r = r0 * (0.86 + 0.14 * v);
          const x = D[o] + Math.cos(a) * r;
          const z = D[o + 2] + Math.sin(a) * r;
          if (k) {
            const f0 = Math.sin(((k - 1) / SEG) * PI);
            const f1 = Math.sin(v * PI);
            strand(R.wind, px, D[o + 1], pz, x, D[o + 1], z, wd * f0 + 0.01, wd * f1 + 0.01, 0.4 + f0 * 0.6, 0.4 + f1 * 0.6, k + i * 5, k + 1 + i * 5, 0.75, 1.25, 1.0, al * 1.3);
          }
          px = x;
          pz = z;
        }
      }
    },
  };
  const heal = (x, z, r, big) => {
    const y = W.standAt(x, z);
    stamp(M.circle, x, z, r * 0.62, 1.15, 0.35, 1.25, 0.55, 1);
    const n = count(big ? 34 : 12);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const d = Math.sqrt(Math.random()) * r * 0.45;
      emit(i % 3 ? 'mote' : 'sparkle', x + Math.cos(a) * (d + 0.3), y + 0.1, z + Math.sin(a) * (d + 0.3), Math.cos(a + 1.6) * 0.6, rnd(1.2, 2.8), Math.sin(a + 1.6) * 0.6, 0.45, 1.5, 0.65, i % 3 ? rnd(0.1, 0.17) : rnd(0.2, 0.34), rnd(0.9, 1.6), i * 0.02);
    }
    lamp(x, y + 1, z, 0.4, 1.3, 0.6, 5, 0.9);
  };
  const levelUp = (x, z) => {
    const y = W.standAt(x, z);
    stamp(M.circle, x, z, 2.3, 1.6, 1.5, 1.05, 0.32, 1.1);
    stamp(M.wave, x, z, 3.5, 0.6, 1.4, 1.0, 0.35, 0.9);
    pillar.x = x;
    pillar.y = y;
    pillar.z = z;
    pillar.t = 0;
    const n = count(46);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU * 3;
      const d = rnd(0.45, 1.1);
      emit(i % 4 ? 'mote' : 'sparkle', x + Math.cos(a) * d, y + rnd(0, 0.5), z + Math.sin(a) * d, -Math.sin(a) * 1.3, rnd(1.6, 3.6), Math.cos(a) * 1.3, 1.5, 1.05, 0.35, i % 4 ? rnd(0.06, 0.13) : rnd(0.18, 0.34), rnd(0.9, 1.7), i * 0.012);
    }
    lamp(x, y + 1.2, z, 2.2, 1.5, 0.5, 8, 1.2);
  };
  // レベルアップの光の柱
  const pillar = { x: 0, y: 0, z: 0, t: 9 };
  const drawPillar = dt => {
    if (pillar.t > 1.2) return;
    pillar.t += dt;
    const u = pillar.t / 1.2;
    if (u >= 1) return;
    const a = Math.min(1, u * 8) * (1 - u) ** 1.4 * 1.7;
    const w = 0.75 * (0.5 + 0.5 * Math.min(1, u * 5)) * (1 - u * 0.4);
    const x = pillar.x;
    const y = pillar.y;
    const z = pillar.z;
    strand(R.trail, x, y, z, x, y + 1.6, z, w, w * 0.9, 0.9, 1, 0, 1, 1.4, 0.95, 0.3, a * 0.6);
    strand(R.trail, x, y + 1.6, z, x, y + 4.6, z, w * 0.9, w * 0.35, 1, 0.05, 1, 2, 1.4, 0.95, 0.3, a * 0.6);
  };
  // 魔物が倒れた時: 体の色の煙と、ほどけて昇る光
  const perish = (x, z, color, big) => {
    const y = W.standAt(x, z);
    const c = lin(color);
    const v = vivid(color);
    const k = big ? 2.1 : 1;
    emit('pop', x, y + 0.5 * k, z, 0, 0, 0, 1.2, 1.05, 0.85, 1.3 * k, 0.17);
    let n = count(7 * k);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      emit('shade', x + Math.cos(a) * 0.2 * k, y + rnd(0.15, 0.8) * k, z + Math.sin(a) * 0.2 * k, Math.cos(a) * rnd(0.6, 2) * k, rnd(0.2, 1.3), Math.sin(a) * rnd(0.6, 2) * k, c[0] * 0.45 + 0.03, c[1] * 0.45 + 0.03, c[2] * 0.45 + 0.04, rnd(0.45, 0.8) * k, rnd(0.45, 0.85), 0, 0.75);
    }
    n = count(15 * k);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const s = rnd(0.4, 2.4) * k;
      emit('mote', x, y + rnd(0.2, 1) * k, z, Math.cos(a) * s, rnd(0.6, 2.6), Math.sin(a) * s, v[0] * 0.8 + 0.25, v[1] * 0.8 + 0.25, v[2] * 0.8 + 0.25, rnd(0.05, 0.11) * Math.sqrt(k), rnd(0.7, 1.5), rnd(0, 0.2));
    }
    dustRing(x, z, 0.25 * k, 6 * k, 1.8 * k, 0.55, 0.8);
  };

  // ======== 草と花びらを刈る ========
  // facing から±half の扇の中で、草の生えている所だけ切れ端を飛ばす
  const cutGrass = (x, z, facing, half, reach, tries, blown) => {
    tries = count(tries * 1.3);
    for (let i = 0; i < tries; i++) {
      const a = facing + rnd(-half, half);
      const d = rnd(0.35, 1) * reach;
      const gx = x + Math.cos(a) * d;
      const gz = z + Math.sin(a) * d;
      if (W.grassAt(gx, gz) < 0.35) continue;
      const y = W.standAt(gx, gz);
      const c = grassC[Math.random() < 0.55 ? 0 : 1];
      const k = rnd(0.8, 1.35);
      const s = blown ? 3.4 : 1.5;
      const w = blown ? 0 : rnd(-1.6, 1.6);
      for (let j = 0; j < 2; j++)
        emit('blade', gx + rnd(-0.1, 0.1), y + rnd(0.12, 0.35), gz + rnd(-0.1, 0.1), Math.cos(a) * s * rnd(0.4, 1.2) - Math.sin(a) * w, rnd(1.4, 3.2), Math.sin(a) * s * rnd(0.4, 1.2) + Math.cos(a) * w, c[0] * k, c[1] * k, c[2] * k, rnd(0.13, 0.25), rnd(0.8, 1.5));
      if (flowerC && Math.random() < 0.16) {
        const f = flowerC[(Math.random() * flowerC.length) | 0];
        for (let j = 0; j < 3; j++) emit('petal', gx, y + 0.35, gz, Math.cos(a) * s * rnd(0.2, 0.9) + rnd(-0.6, 0.6), rnd(1, 2.4), Math.sin(a) * s * rnd(0.2, 0.9) + rnd(-0.6, 0.6), f[0], f[1], f[2], rnd(0.038, 0.06), rnd(1.4, 2.6));
      }
    }
  };

  // ======== G.fx の受け口 ========
  const orig = { burst: G.fx.burst, ring: G.fx.ring, ambient: G.fx.ambientUpdate };
  const hit = { e: null, o: null }; // playerHit の最中だけ入っている
  const NONE = {};

  const BURST = {
    '#ff6b6b': (x, y, z, n) => {
      // 主人公が傷を負う
      emit('pop', x, y, z, 0, 0, 0, 1.5, 0.22, 0.14, 1.2, 0.18);
      emit('star', x, y, z, 0, 0, 0, 1.6, 0.5, 0.35, 0.8, 0.14);
      sparks(x, y, z, 0, 0.3, 0, n * 1.4, 5, 0.9, 1.6, 0.3, 0.2, 0.026, 0.32);
      hold(0.05);
    },
    '#cfe8ff': (x, y, z, n, speed, o) => {
      if (o.up) return spray('bubble', x, y + 0.4, z, n * 2, 0.4, 0.9, 0.55, 0.75, 0.9, 0.09, 1.2);
      if (speed === 60) return; // 回避。体の動きに合わせて hero() が出す
      if (speed === 90) {
        // 写し身: 体が霧にほどける
        spray('haze', x, y - 0.2, z, 7, 1, 0.8, 0.4, 0.6, 0.85, 0.9, 0.8);
        spray('mote', x, y - 0.3, z, 16, 1.4, 1.4, 0.6, 0.95, 1.4, 0.07, 1);
        return;
      }
      const g = W.standAt(x, z);
      dustRing(x, z, 0.2, 9, 2.2, 0.55);
      stamp(M.wave, x, z, 1.5, 0.3, 0.55, 0.7, 0.85, 0.5);
      void g;
    },
    '#c9b787': (x, y, z) => {
      const f = footing(x, z);
      if (f === 4) return splash(x, W.waterY, z, 1.6);
      dustRing(x, z, 0.3, 11, 2.6, 0.6);
      stamp(M.wave, x, z, 1.6, 0.28, 0.5, 0.42, 0.3, 0.45);
      if (f === 3) cutGrass(x, z, 0, PI, 1, 8, true);
    },
    '#5a4a7a': (x, y, z, n) => {
      // 影の狼の一足: 闇が残る
      spray('shade', x, y - 0.1, z, n, 1.5, 0.8, 0.03, 0.02, 0.06, 0.8, 0.6);
      spray('ember', x, y, z, n * 0.6, 1.6, 0.8, 0.7, 0.3, 1.5, 0.05, 0.6);
    },
    '#ff8c42': (x, y, z, n) => explode(x, W.standAt(x, z) + 0.75, z, n >= 12 ? 1 : 0.62),
    '#d2a05e': (x, y, z) => {
      const g = W.standAt(x, z);
      for (let i = 0; i < 9; i++) rock(x, g + 0.7, z, rnd(-3, 3), rnd(1.5, 4.5), rnd(-3, 3), rnd(0.07, 0.17), 0.21, 0.165, 0.125, rnd(0.8, 1.3));
      emit('star', x, g + 0.8, z, 0, 0, 0, 1.3, 0.95, 0.5, 0.9, 0.12);
      spray('chip', x, g + 0.7, z, 12, 3.4, 3, 0.34, 0.25, 0.15, 0.05, 0.8);
      quake(x, z, 1.6, 0.8);
    },
    '#f5e663': (x, y, z, n) => {
      if (n >= 18) skyBolt(x, z);
      else crackle(x, y, z, 3, 0.8);
    },
    '#7ee0a3': (x, y, z, n) => {
      if (n === 8) return; // 植物槍。drawArea が根と土を出す
      spray('sparkle', x, y, z, n, 0.9, 1.1, 0.5, 1.3, 0.7, 0.16, 1);
    },
    '#ffd75e': (x, y, z, n) => {
      if (n >= 20) return; // 天冠の急降下。drawArea が受け持つ
      spray('sparkle', x, y, z, n, 1.2, 1.3, 1.5, 1.05, 0.35, 0.17, 1.1);
      spray('mote', x, y, z, n, 1.4, 1.4, 1.5, 1.0, 0.3, 0.06, 1);
    },
    '#4a6a8a': () => {}, // 触手。drawArea
    '#c9a0ff': (x, y, z, n, speed) => {
      if (speed === 150) return; // 拍の印。drawArea
      emit('pop', x, y, z, 0, 0, 0, 0.8, 0.45, 1.5, 1.2, 0.2);
      spray('mote', x, y, z, n * 1.5, 1.7, 1.6, 0.9, 0.5, 1.6, 0.08, 0.9);
    },
    '#ff4a4a': (x, y, z) => {
      emit('pop', x, y, z, 0, 0, 0, 1.7, 0.22, 0.12, 1.7, 0.25);
      spray('shade', x, y - 0.2, z, 6, 1.6, 1.2, 0.18, 0.01, 0.01, 0.7, 0.6);
      spray('ember', x, y, z, 22, 2.4, 2, 1.7, 0.2, 0.1, 0.07, 0.9);
      stamp(M.wave, x, z, 2.2, 0.35, 1.6, 0.25, 0.14, 0.9);
      lamp(x, y + 0.3, z, 2, 0.3, 0.2, 5, 0.4);
    },
    '#a3e07e': (x, y, z, n) => spray('bubble', x, y, z, n, 0.5, 0.7, 0.35, 0.8, 0.15, 0.07, 0.8),
    '#8cdcff': (x, y, z, n) => {
      spray('shard', x, y, z, n * 1.6, 3.2, 3, 0.45, 0.8, 1.1, 0.11, 0.8);
      emit('pop', x, y, z, 0, 0, 0, 0.5, 1, 1.5, 1.4, 0.2);
    },
    '#8fd0ff': (x, y, z, n) => spray('mote', x, y, z, n * 1.5, 1.4, 1.4, 0.5, 0.95, 1.6, 0.08, 1),
  };
  const dirt = (x, y, z, n) => {
    const g = W.standAt(x, z);
    spray('chip', x, g + 0.1, z, n * 1.2, 2, 3.2, soil[0] * 0.7, soil[1] * 0.6, soil[2] * 0.5, 0.055, 0.7);
    if (n > 5) {
      dustRing(x, z, 0.2, n * 0.7, 1.8, 0.6);
      for (let i = 0; i < n * 0.4; i++) rock(x, g + 0.1, z, rnd(-1.8, 1.8), rnd(2, 4), rnd(-1.8, 1.8), rnd(0.04, 0.09), soil[0] * 0.6, soil[1] * 0.55, soil[2] * 0.5, 1);
    }
  };
  BURST['#8a6a45'] = dirt;

  G.fx.burst = (x, y, color, n = 8, speed = 90, opt = NONE) => {
    if (!live()) return orig.burst(x, y, color, n, speed, opt);
    if (hit.e && speed === 110 && (color === '#ffd75e' || color === '#ff6b6b')) return strike(hit.e, color === '#ffd75e', hit.o);
    const wx = x / T;
    const wz = y / T;
    const wy = W.standAt(wx, wz) + 0.95;
    if (n === 1) return; // 詠唱中の粒。hero() が手もとへ集まる粒に描き直す
    if (n === 16 && speed === 150) return perish(wx, (y + 6) / T, color, false);
    if (n === 20 && speed === 150) return perish(wx, wz, '#5a4a7a', true);
    if (color === '#6b5b3a' && n === 3) return; // 潜った敵の土。burrow() が出す
    if (color === '#6b5b3a') return dirt(wx, wy, wz, n);
    const f = BURST[color];
    if (f) return f(wx, wy, wz, n, speed, opt);
    // 名前のない弾け: 色の光と火花だけ
    const c = vivid(color);
    emit('star', wx, wy, wz, 0, 0, 0, c[0] * 0.8 + 0.5, c[1] * 0.8 + 0.5, c[2] * 0.8 + 0.5, 0.35 + n * 0.03, 0.12);
    sparks(wx, wy, wz, 0, 0.35, 0, n * 1.2, speed / 20, 0.8, c[0] + 0.25, c[1] + 0.25, c[2] + 0.25);
  };
  G.fx.ring = (x, y, color, maxR = 40, life = 0.35) => {
    if (!live()) return orig.ring(x, y, color, maxR, life);
    const wx = x / T;
    const wz = y / T;
    if (color === '#a8f0c0') return galeBlast(wx, (y + 6) / T, 95 / T);
    if (color === '#ffd75e' && maxR === 70) return levelUp(wx, wz);
    if (color === '#7ee0a3') return heal(wx, wz, maxR / T, maxR >= 50);
    if (color === '#fff' && maxR === 30) return; // 敵の消滅。perish で足りる
    if (color === '#5eb9ff' && maxR === 200) return; // 渦潮。渦そのものを描く
    if (color === '#ffd75e' && maxR === 80) return; // 急降下
    if (color === '#f5e663') return;
    if (hit.e && color === '#9aa3b2') {
      // 物理が通らない: 刃がはじかれる
      const c = X.actors.get(hit.e);
      const hy = W.standAt(wx, wz) + (c ? c.height * 0.5 : 0.8);
      const dx = G.player.x / T - wx;
      const dz = G.player.y / T - wz;
      const l = 1 / (Math.hypot(dx, dz) || 1);
      sparks(wx + dx * l * 0.4, hy, wz + dz * l * 0.4, dx * l, 0.5, dz * l, 14, 5, 0.6, 1.0, 1.15, 1.4, 0.026, 0.35);
      emit('star', wx + dx * l * 0.4, hy, wz + dz * l * 0.4, 0, 0, 0, 0.9, 1.05, 1.3, 0.6, 0.12);
      hold(0.05);
      return;
    }
    const c = vivid(color);
    const pale = color === '#e8e8ff' || color === '#fff' ? 1.2 : 1.35;
    stamp(M.wave, wx, wz, (maxR / T) * 1.02, Math.max(0.3, life), c[0] * pale, c[1] * pale, c[2] * pale, 1);
    if (color === '#a3e07e') {
      // オロチの尾薙ぎ
      dustRing(wx, wz, 1.6, 26, 5.2, 1.05, 1.1);
      cutGrass(wx, wz, 0, PI, maxR / T, 30, true);
    } else if (color === '#a0dcff') {
      // 刹那: 時がゆるむ
      emit('pop', wx, W.standAt(wx, wz) + 1, wz, 0, 0, 0, 0.5, 0.95, 1.6, 3.4, 0.3);
      spray('mote', wx, W.standAt(wx, wz) + 0.8, wz, 22, 2.4, 1, 0.6, 1.0, 1.6, 0.06, 1.3);
      lamp(wx, W.standAt(wx, wz) + 1.2, wz, 0.6, 1.1, 1.8, 7, 0.5);
    } else if (color === '#c9a0ff') spray('mote', wx, W.standAt(wx, wz) + 0.2, wz, 14, 1, 1.4, 0.9, 0.6, 1.6, 0.07, 1.1);
    else if (color === '#8fd0ff' && maxR === 40) spray('haze', wx, W.standAt(wx, wz) + 0.5, wz, 6, 0.8, 0.4, 0.4, 0.6, 0.9, 0.9, 0.9);
    else if (color === '#6b5b3a') quake(wx, wz, 2.4, 1);
    else if (color === '#94ecd8') spray('data', wx, W.standAt(wx, wz) + 0.4, wz, 26, 2, 2.4, 0.5, 1.5, 1.3, 0.05, 1.1);
  };
  // 文字は2Dのまま。見切りと拍に乗った一撃にだけ、体のまわりの手ごたえを足す
  const float = G.fx.float;
  G.fx.float = (x, y, text, opt) => {
    float(x, y, text, opt);
    if (!live() || typeof text !== 'string') return;
    const wx = x / T;
    if (text === '見切り!') {
      const p = G.player;
      const px = p.x / T;
      const pz = p.y / T;
      const y1 = W.standAt(px, pz) + 0.9;
      stamp(M.wave, px, pz, 2.6, 0.4, 0.45, 1.3, 1.1, 1);
      emit('pop', px, y1, pz, 0, 0, 0, 0.35, 1.1, 0.95, 1.7, 0.2);
      spray('streak', px, y1, pz, 16, 5, 1.5, 0.5, 1.4, 1.2, 0.05, 0.35);
      spray('sparkle', px, y1, pz, 7, 2, 1.4, 0.6, 1.5, 1.3, 0.2, 0.7);
      hold(0.07);
    } else if (text === '♪ JUST!') {
      const wz = (y + 50) / T;
      const y1 = W.standAt(wx, wz) + 1;
      stamp(M.wave, wx, wz, 2, 0.35, 0.95, 0.6, 1.7, 1);
      spray('sparkle', wx, y1, wz, 9, 2.2, 2, 1.0, 0.65, 1.7, 0.24, 0.8);
    }
  };
  G.fx.ambientUpdate = dt => {
    if (live() && X.air && !X.air.off) return;
    orig.ambient(dt);
  };
  Object.defineProperty(X.scene, 'fxClaimed', { configurable: true, enumerable: true, get: live, set() {} });

  const playerHit = G.Combat.playerHit;
  G.Combat.playerHit = (e, o = {}) => {
    if (!live()) return playerHit(e, o);
    const was = hit.e;
    const wo = hit.o;
    hit.e = e;
    hit.o = o;
    try {
      return playerHit(e, o);
    } finally {
      hit.e = was;
      hit.o = wo;
    }
  };

  // ======== 弾 ========
  const LOOK = {
    茨の鎖: 'thorn', 樹霊の魔弾: 'orb', 骨の矢: 'arrow', 剣波: 'wave', ミサイル: 'missile', レーザー: 'laser',
    黄金の吐息: 'breath', 水弾: 'water', 写し撃ち: 'orb', 削除クエリ: 'data',
  };
  const lookOf = e => {
    if (e.label && LOOK[e.label]) return LOOK[e.label];
    if (e.kind === 'proj') {
      if (e.color === '#dfe6ee') return 'arrow';
      if (e.element === 'fire') return 'fire';
      if (e.element === 'aqua') return 'aqua';
      if (e.element === 'terra') return 'terra';
      if (e.element === 'volt') return 'volt';
    }
    return 'orb';
  };
  const SN = 14;
  const shots = [];
  for (let i = 0; i < 64; i++) shots.push({ e: null, look: '', y: 0, x: 0, z: 0, vx: 1, vz: 0, t: 0, n: 0, P: new Float32Array(SN * 3), spin: 0, seed: 0, acc: 0, zap: 0, side: 0 });
  const known = new WeakMap(); // 弾 → 記録
  const Q = new Float32Array(4);
  const Q2 = new Float32Array(4);
  // +Y を (dx,dy,dz) へ向ける四元数
  const aimQ = (q, dx, dy, dz) => {
    const w = 1 + dy;
    if (w < 1e-4) {
      q[0] = 1;
      q[1] = q[2] = q[3] = 0;
      return q;
    }
    const l = 1 / Math.sqrt(dz * dz + dx * dx + w * w);
    q[0] = dz * l;
    q[1] = 0;
    q[2] = -dx * l;
    q[3] = w * l;
    return q;
  };
  const spinQ = (q, ax, ay, az, a) => {
    const s = Math.sin(a / 2);
    q[0] = ax * s;
    q[1] = ay * s;
    q[2] = az * s;
    q[3] = Math.cos(a / 2);
    return q;
  };
  const tail = (s, w, r, g, b, a) => {
    for (let i = 0; i + 1 < s.n; i++) {
      const o = i * 3;
      const f0 = 1 - i / s.n;
      const f1 = 1 - (i + 1) / s.n;
      strand(R.trail, s.P[o], s.P[o + 1], s.P[o + 2], s.P[o + 3], s.P[o + 4], s.P[o + 5], w * (0.25 + 0.75 * f0), w * (0.25 + 0.75 * f1), f0, f1, i, i + 1, r, g, b, a);
    }
  };
  // 三日月の刃(水刃・剣波)。進む向きに直角へ張り、tilt で立てる
  const cA = new Float32Array(3);
  const cB = new Float32Array(3);
  const cC = new Float32Array(3);
  const cD = new Float32Array(3);
  const crescent = (x, y, z, dx, dz, rad, tilt, r, g, b, a, thick) => {
    const N = 9;
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    const put = (o, u, k) => {
      const an = (u - 0.5) * 2.5;
      const w = Math.sin(u * PI);
      const rr = rad * (1 - thick * w * (1 - k));
      const f = Math.cos(an) * rr - rad * 0.6;
      const s = Math.sin(an) * rr;
      o[0] = x + dx * f - dz * s * ct;
      o[1] = y + s * st;
      o[2] = z + dz * f + dx * s * ct;
    };
    for (let i = 0; i < N; i++) {
      put(cA, i / N, 0);
      put(cB, i / N, 1);
      put(cC, (i + 1) / N, 0);
      put(cD, (i + 1) / N, 1);
      ribbon(R.blade, cA, cB, cC, cD, 1, 1, i * 2, i * 2 + 2, r, g, b, a);
    }
  };
  const rate = (s, per, dt) => {
    s.acc += per * dt;
    const n = s.acc | 0;
    s.acc -= n;
    return n;
  };

  const SHOT = {
    fire(s, dt, x, y, z, dx, dz) {
      const f = 0.9 + 0.1 * Math.sin(s.t * 47);
      glow(0, x, y, z, 0.62 * f, 0, 1.6, 0.5, 0.1, 0.95);
      glow(0, x, y, z, 0.27, 0, 1.6, 1.2, 0.6, 1);
      tail(s, 0.2, 1.5, 0.45, 0.08, 0.7);
      for (let i = rate(s, 95 * fx.scale, dt); i > 0; i--) {
        const k = Math.random();
        if (k < 0.62) emit('fire', x + rnd(-0.08, 0.08), y + rnd(-0.08, 0.08), z + rnd(-0.08, 0.08), dx * 3.5 + rnd(-0.6, 0.6), rnd(-0.1, 0.9), dz * 3.5 + rnd(-0.6, 0.6), 1.7, 0.6, 0.13, rnd(0.26, 0.42), rnd(0.2, 0.36));
        else if (k < 0.9) emit('ember', x, y, z, dx * 3 + rnd(-1.2, 1.2), rnd(-0.4, 1.6), dz * 3 + rnd(-1.2, 1.2), 1.7, 0.7, 0.16, rnd(0.035, 0.07), rnd(0.4, 0.9));
        else emit('smoke', x - dx * 0.3, y, z - dz * 0.3, dx, 0.5, dz, 0.1, 0.09, 0.085, 0.45, 0.7, 0.1, 0.45);
      }
      follow(s, x, y + 0.2, z, 2.6, 1.15, 0.35, 6);
    },
    aqua(s, dt, x, y, z, dx, dz) {
      const w = Math.sin(s.t * 9 + s.seed * 6) * 0.5;
      crescent(x, y, z, dx, dz, 0.42, 0.45 + w * 0.3, 0.3, 0.85, 1.55, 1.7, 0.62);
      crescent(x - dx * 0.16, y, z - dz * 0.16, dx, dz, 0.3, 0.45 + w * 0.3, 0.6, 1.0, 1.2, 0.8, 0.6);
      glow(0, x - dx * 0.05, y, z - dz * 0.05, 0.4, 0, 0.12, 0.42, 0.95, 0.7);
      tail(s, 0.1, 0.2, 0.6, 1.2, 0.65);
      for (let i = rate(s, 44 * fx.scale, dt); i > 0; i--) emit('drop', x, y, z, dx * 4 + rnd(-0.7, 0.7), rnd(-0.2, 1.2), dz * 4 + rnd(-0.7, 0.7), 0.5, 0.72, 0.85, rnd(0.02, 0.045), rnd(0.3, 0.55));
      if (s.i % 3 === 0) follow('aqua', x, y + 0.2, z, 0.5, 1.2, 2.2, 4);
    },
    terra(s, dt, x, y, z, dx, dz) {
      spinQ(Q, -dz, 0, dx, -s.t * 9);
      Q[0] = dz * Math.sin(s.t * 4.5);
      Q[1] = 0;
      Q[2] = -dx * Math.sin(s.t * 4.5);
      Q[3] = Math.cos(s.t * 4.5);
      const k = Math.min(1, 0.4 + s.t * 6);
      solid(0, x, y, z, Q, 0.38 * k, 0.34 * k, 0.38 * k, 0.21, 0.165, 0.125, 0.16, 0.08, 0.02, 0.08, s.seed);
      for (let i = 0; i < 3; i++) {
        const a = s.t * 7 + (i * TAU) / 3;
        spinQ(Q2, 0.6, 0.6, 0.5, a * 1.7);
        const o = 0.5 + 0.06 * Math.sin(s.t * 13 + i);
        solid(0, x - dz * Math.cos(a) * o - dx * 0.25, y + Math.sin(a) * o, z + dx * Math.cos(a) * o - dz * 0.25, Q2, 0.09, 0.08, 0.1, 0.21, 0.165, 0.125, 0.05, 0.025, 0, 0.08, i);
      }
      for (let i = rate(s, 34 * fx.scale, dt); i > 0; i--) {
        if (Math.random() < 0.5) emit('dust', x - dx * 0.2, y + rnd(-0.2, 0.2), z - dz * 0.2, dx * 1.6, rnd(-0.3, 0.3), dz * 1.6, 0.42, 0.33, 0.23, rnd(0.4, 0.6), rnd(0.35, 0.6), 0, 0.9);
        else emit('chip', x, y, z, dx * 3 + rnd(-1, 1), rnd(0, 1.6), dz * 3 + rnd(-1, 1), 0.3, 0.22, 0.14, rnd(0.02, 0.045), 0.6);
      }
    },
    volt(s, dt, x, y, z, dx, dz) {
      glow(0, x, y, z, 0.7, 0, 0.95, 0.85, 0.25, 0.8);
      glow(4, x, y, z, 0.42, s.t * 31, 1.5, 1.45, 0.95, 1);
      s.zap -= dt;
      if (s.zap <= 0 && s.n > 1) {
        s.zap = 0.022;
        const o = Math.min(s.n - 1, 6) * 3;
        bolt(s.P[o], s.P[o + 1], s.P[o + 2], x + dx * 0.4, y, z + dz * 0.4, 0.1, 0.32, 0.13, 1.4, 1.3, 0.6, 1.1, 0, 14);
        if (Math.random() < 0.5) crackle(x, y, z, 1, 0.9);
      }
      follow(s, x, y + 0.3, z, 2.2, 2.0, 0.8, 7);
    },
    arrow(s, dt, x, y, z, dx, dz) {
      if (s.side) {
        if (s.t < 0.045) return; // 弓を離れるまでは、つがえた矢の側が見せている
        z += s.side * Math.max(0, 1 - s.t * 3);
      }
      aimQ(Q, dx, 0, dz);
      const bone = s.e.label === '骨の矢';
      const c = bone ? 0.62 : 0.3;
      // 敵の矢は、飛んでくるのが見えるよう大きめに
      const k = s.e.kind === 'eproj' ? 1.7 : 1;
      solid(1, x - dx * 0.55 * k, y, z - dz * 0.55 * k, Q, 0.016 * k, 1.05 * k, 0.016 * k, c, c * 0.86, c * 0.66, 0, 0, 0, 0.1, 1);
      solid(1, x + dx * 0.34 * k, y, z + dz * 0.34 * k, Q, 0.05 * k, 0.24 * k, 0.05 * k, bone ? 0.7 : 0.5, bone ? 0.66 : 0.54, bone ? 0.56 : 0.6, 0, 0, 0, 0.5, 2);
      // 矢羽
      glow(7, x - dx * 0.5 * k, y + 0.02, z - dz * 0.5 * k, 0.09 * k, 0.6, 0.6, 0.6, 0.62, 0.8, 0);
      if (k > 1) {
        tail(s, 0.1, 1.5, 0.75, 0.45, 0.9);
        glow(4, x + dx * 0.75, y, z + dz * 0.75, 0.34, s.t * 19, 1.5, 1.1, 0.8, 0.95);
      } else tail(s, 0.035, 0.75, 0.8, 0.9, 0.55);
      if (s.e.element === 'fire') {
        glow(0, x + dx * 0.4, y, z + dz * 0.4, 0.35, 0, 1.6, 0.5, 0.1, 0.9);
        for (let i = rate(s, 40 * fx.scale, dt); i > 0; i--) emit('fire', x + dx * 0.4, y, z + dz * 0.4, dx, 0.5, dz, 1.7, 0.6, 0.13, 0.2, 0.25);
      }
    },
    thorn(s, dt, x, y, z, dx, dz) {
      for (let i = 0; i < 3; i++) {
        const a = s.t * 10 + (i * TAU) / 3;
        const o = 0.19;
        const ox = -dz * Math.cos(a) * o;
        const oy = Math.sin(a) * o;
        const oz = dx * Math.cos(a) * o;
        const l = 1 / Math.hypot(dx + ox * 1.6, oy * 1.6, dz + oz * 1.6);
        aimQ(Q, (dx + ox * 1.6) * l, oy * 1.6 * l, (dz + oz * 1.6) * l);
        solid(1, x + ox - dx * 0.25, y + oy, z + oz - dz * 0.25, Q, 0.09, 1.0, 0.09, 0.1, 0.16, 0.05, 0.05, 0.2, 0.05, 0.2, i);
      }
      tail(s, 0.2, 0.35, 1.4, 0.5, 1);
      glow(0, x, y, z, 0.75, 0, 0.25, 1.2, 0.4, 0.8);
      glow(4, x + dx * 0.4, y, z + dz * 0.4, 0.4, s.t * 9, 0.8, 1.6, 0.7, 0.9);
      for (let i = rate(s, 22 * fx.scale, dt); i > 0; i--) emit('leaf', x, y, z, rnd(-0.6, 0.6), rnd(0, 1), rnd(-0.6, 0.6), 0.12, 0.28, 0.07, rnd(0.06, 0.1), 0.8);
    },
    wave(s, dt, x, y, z, dx, dz) {
      const k = Math.min(1, s.t * 8);
      const f = 0.92 + 0.08 * Math.sin(s.t * 60);
      crescent(x, y, z, dx, dz, 0.85 * k, 0.95, 0.45, 1.45, 1.25, 1.8 * f, 0.5);
      crescent(x - dx * 0.28, y, z - dz * 0.28, dx, dz, 0.78 * k, 0.95, 0.25, 0.9, 0.85, 0.7, 0.45);
      glow(0, x, y, z, 0.7, 0, 0.15, 0.6, 0.5, 0.6);
      for (let i = rate(s, 26 * fx.scale, dt); i > 0; i--) emit('ember', x + rnd(-0.4, 0.4), y + rnd(-0.6, 0.6), z + rnd(-0.4, 0.4), dx, 0.2, dz, 0.4, 1.4, 1.2, rnd(0.04, 0.07), 0.5);
      if (s.i === shotLead) follow('wave', x, y, z, 0.5, 1.6, 1.4, 5);
    },
    missile(s, dt, x, y, z, dx, dz) {
      aimQ(Q, dx, 0, dz);
      solid(1, x - dx * 0.16, y, z - dz * 0.16, Q, 0.13, 0.66, 0.13, 0.16, 0.18, 0.2, 0, 0, 0, 0.6, 3);
      tail(s, 0.16, 1.6, 0.55, 0.12, 0.9);
      const bx = x - dx * 0.24;
      const bz = z - dz * 0.24;
      glow(0, bx, y, bz, 0.8, 0, 1.6, 0.5, 0.1, 0.95);
      glow(0, bx, y, bz, 0.3, 0, 1.6, 1.3, 0.8, 1);
      for (let i = rate(s, 46 * fx.scale, dt); i > 0; i--) {
        if (Math.random() < 0.55) emit('smoke', bx, y, bz, -dx * 0.8, rnd(0, 0.4), -dz * 0.8, 0.3, 0.29, 0.28, rnd(0.35, 0.5), rnd(0.6, 1), 0, 0.8);
        else emit('ember', bx, y, bz, -dx * 2 + rnd(-0.5, 0.5), rnd(-0.3, 0.6), -dz * 2 + rnd(-0.5, 0.5), 1.7, 0.7, 0.15, 0.05, 0.4);
      }
    },
    laser(s, dt, x, y, z, dx, dz) {
      const o = Math.max(0, s.n - 1) * 3;
      strand(R.beam, s.P[o], s.P[o + 1], s.P[o + 2], x + dx * 0.8, y, z + dz * 0.8, 0.13, 0.13, 0.25, 1, 0, 4, 1.7, 0.16, 0.3, 1.3);
      glow(0, x, y, z, 0.8, 0, 1.6, 0.15, 0.25, 0.9);
      glow(4, x + dx * 0.5, y, z + dz * 0.5, 0.45, s.t * 23, 1.6, 0.7, 0.8, 1);
      follow(s, x, y, z, 2.4, 0.3, 0.5, 6);
    },
    breath(s, dt, x, y, z, dx, dz) {
      const k = 0.35 + Math.min(1, s.t * 2.2) * 0.5;
      glow(0, x, y, z, 0.8 * k + 0.1, 0, 1.2, 0.55, 0.08, 0.5);
      for (let i = rate(s, 40 * fx.scale, dt); i > 0; i--) {
        if (Math.random() < 0.7) emit('fire', x + rnd(-0.15, 0.15), y + rnd(-0.2, 0.2), z + rnd(-0.15, 0.15), dx * 6 + rnd(-0.9, 0.9), rnd(-0.2, 1), dz * 6 + rnd(-0.9, 0.9), 1.25, 0.66, 0.12, rnd(0.55, 0.95) * k, rnd(0.25, 0.42), 0, 0.85);
        else emit('ember', x, y, z, dx * 5 + rnd(-1.5, 1.5), rnd(-0.2, 1.8), dz * 5 + rnd(-1.5, 1.5), 1.7, 1.0, 0.25, rnd(0.04, 0.08), rnd(0.5, 0.9));
      }
      if (s.i === shotLead) follow('breath', x, y + 0.3, z, 2.8, 1.8, 0.6, 7);
    },
    water(s, dt, x, y, z, dx, dz) {
      const w = 0.32 + 0.025 * Math.sin(s.t * 21);
      glow(8, x, y, z, w * 1.05, 0.3 * Math.sin(s.t * 9), 0.25, 0.5, 0.75, 0.8, 0.15);
      glow(11, x, y, z, w * 1.25, s.t * 2, 0.45, 0.95, 1.4, 0.9, 0.7);
      glow(0, x, y, z, w * 2, 0, 0.08, 0.35, 0.85, 0.8);
      tail(s, 0.17, 0.12, 0.45, 0.95, 0.8);
      for (let i = rate(s, 30 * fx.scale, dt); i > 0; i--) emit(Math.random() < 0.5 ? 'bubble' : 'drop', x, y, z, dx * 1.5 + rnd(-0.6, 0.6), rnd(-0.2, 0.8), dz * 1.5 + rnd(-0.6, 0.6), 0.45, 0.7, 0.85, rnd(0.03, 0.06), 0.6);
    },
    data(s, dt, x, y, z, dx, dz) {
      const a = s.t * 5;
      spinQ(Q, 0.577, 0.577, 0.577, a);
      solid(0, x, y, z, Q, 0.17, 0.17, 0.17, 0.05, 0.12, 0.12, 0.35, 1.25, 1.05, 0.4, s.seed);
      glow(11, x, y, z, 0.36 + 0.04 * Math.sin(s.t * 20), a, 0.35, 1.3, 1.1, 0.8, 0.9);
      glow(0, x, y, z, 0.55, 0, 0.12, 0.65, 0.55, 0.8);
      for (let i = rate(s, 20 * fx.scale, dt); i > 0; i--) emit('data', x + rnd(-0.1, 0.1), y + rnd(-0.1, 0.1), z + rnd(-0.1, 0.1), dx * 0.8, 0, dz * 0.8, 0.45, 1.45, 1.25, rnd(0.03, 0.055), 0.6);
    },
    orb(s, dt, x, y, z, dx, dz) {
      const c = vivid(s.e.color);
      const f = 0.92 + 0.08 * Math.sin(s.t * 38);
      const k = 0.7 + s.e.r * 0.06;
      glow(0, x, y, z, 0.62 * k * f, 0, c[0] * 1.2, c[1] * 1.2, c[2] * 1.2, 0.95);
      glow(0, x, y, z, 0.24 * k, 0, 0.6 + c[0], 0.6 + c[1], 0.6 + c[2], 1);
      glow(11, x, y, z, 0.3 * k * (1 + 0.1 * Math.sin(s.t * 17)), s.t * 6, c[0], c[1], c[2], 0.9, 0.8);
      tail(s, 0.15 * k, c[0] * 1.1, c[1] * 1.1, c[2] * 1.1, 0.8);
      for (let i = rate(s, 30 * fx.scale, dt); i > 0; i--) emit('ember', x, y, z, dx * 1.5 + rnd(-0.7, 0.7), rnd(-0.4, 0.8), dz * 1.5 + rnd(-0.7, 0.7), c[0] * 1.3, c[1] * 1.3, c[2] * 1.3, rnd(0.03, 0.06), rnd(0.35, 0.7));
      if (s.i === shotLead) follow('orb', x, y + 0.2, z, c[0] * 1.8, c[1] * 1.8, c[2] * 1.8, 5);
    },
  };
  // 弾が消えた瞬間(当たった・壁・寿命)
  const END = {
    fire() {}, // onDie の burst が爆発を出す
    missile() {},
    terra() {},
    aqua(s, x, y, z) {
      spray('drop', x, y, z, 14, 2.4, 2.6, 0.5, 0.72, 0.85, 0.05, 0.5);
      spray('mist', x, y, z, 3, 0.8, 0.5, 0.75, 0.86, 0.92, 0.6, 0.6);
      emit('pop', x, y, z, 0, 0, 0, 0.2, 0.55, 1.1, 0.55, 0.14);
      stamp(M.ripple, x, z, 1.1, 0.7, 0.4, 0.8, 1.1, 0.8);
    },
    water(s, x, y, z) {
      END.aqua(s, x, y, z);
    },
    volt(s, x, y, z) {
      crackle(x, y, z, 4, 1);
      emit('pop', x, y, z, 0, 0, 0, 1.5, 1.4, 0.6, 1, 0.14);
    },
    arrow(s, x, y, z) {
      spray('chip', x, y, z, 5, 1.6, 1.6, 0.5, 0.44, 0.34, 0.03, 0.5);
      emit('star', x, y, z, 0, 0, 0, 1.2, 1.15, 1, 0.3, 0.1);
    },
    thorn(s, x, y, z) {
      spray('leaf', x, y, z, 8, 1.6, 1.6, 0.12, 0.28, 0.07, 0.09, 1);
      spray('chip', x, y, z, 6, 1.8, 1.8, 0.14, 0.12, 0.06, 0.05, 0.6);
    },
    wave(s, x, y, z) {
      emit('star', x, y, z, 0, 0, 0, 0.7, 1.5, 1.35, 0.8, 0.13);
      sparks(x, y, z, 0, 0.3, 0, 9, 4, 0.9, 0.5, 1.5, 1.3);
    },
    laser(s, x, y, z) {
      sparks(x, y, z, 0, 0.5, 0, 12, 5, 0.9, 1.7, 0.4, 0.4);
      emit('pop', x, y, z, 0, 0, 0, 1.6, 0.2, 0.3, 1, 0.15);
    },
    breath(s, x, y, z) {
      const n = count(4);
      for (let i = 0; i < n; i++) emit('fire', x, y, z, rnd(-1, 1), rnd(0.3, 1.3), rnd(-1, 1), 1.6, 0.95, 0.24, rnd(0.6, 0.9), rnd(0.3, 0.5));
    },
    data(s, x, y, z) {
      spray('data', x, y, z, 9, 1.6, 1.4, 0.45, 1.45, 1.25, 0.05, 0.6);
    },
    orb(s, x, y, z) {
      const c = vivid(s.color);
      emit('pop', x, y, z, 0, 0, 0, c[0] * 1.3, c[1] * 1.3, c[2] * 1.3, 0.9, 0.16);
      sparks(x, y, z, 0, 0.3, 0, 9, 3.6, 0.9, c[0] * 1.3 + 0.1, c[1] * 1.3 + 0.1, c[2] * 1.3 + 0.1);
    },
  };
  let shotLead = 0; // 大勢で撃たれた時、明かりを受け持つ1発
  const meet = e => {
    let s = known.get(e);
    if (s && s.e === e) return s;
    s = shots.find(q => !q.e);
    if (!s) return null;
    s.e = e;
    s.look = lookOf(e);
    s.color = e.color;
    s.t = 0;
    s.n = 0;
    s.acc = 0;
    s.zap = 0;
    s.seed = Math.random();
    s.x = e.x / T;
    s.z = e.y / T;
    const p = G.player;
    let y0 = 0.95;
    // 撃った者の高さから出る
    if (e.kind === 'eproj') {
      let bd = 45;
      for (const o of G.world.entities) {
        if (o.kind !== 'enemy' || o.dead) continue;
        const d = Math.hypot(o.x - e.x, o.y - e.y);
        if (d < bd) {
          bd = d;
          const r = X.actors.get(o);
          y0 = r ? clamp(r.height * 0.62 + r.hover, 0.5, 2.4) : 1;
        }
      }
    } else if (Math.hypot(p.x - e.x, p.y - e.y) < 30) y0 = 1.15;
    s.side = 0;
    if (s.look === 'arrow' && e.kind === 'proj') { // 弓の助っ人の矢は、弓を構えた高さから出る
      for (const o of G.world.entities) {
        if (o.kind !== 'ally' || Math.hypot(o.x - e.x, o.y - e.y) > 16) continue;
        y0 = 1.32;
        s.side = (o.y - e.y) / T; // 2Dの絵に合わせた撃ち出し位置のずれを、飛ぶ間に戻す
      }
    }
    s.lift = y0;
    s.y = W.standAt(s.x, s.z) + y0;
    known.set(e, s);
    return s;
  };
  const drawShots = dt => {
    for (const e of G.world.entities) if ((e.kind === 'proj' || e.kind === 'eproj') && !e.dead) meet(e);
    shotLead = -1;
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i];
      const e = s.e;
      if (!e) continue;
      s.i = i;
      if (e.dead) {
        const f = END[s.look];
        if (f) f(s, e.x / T, s.y, e.y / T);
        s.e = null;
        continue;
      }
      if (shotLead < 0) shotLead = i;
      const x = e.x / T;
      const z = e.y / T;
      const l = 1 / (Math.hypot(e.vx, e.vy) || 1);
      const dx = e.vx * l;
      const dz = e.vy * l;
      if (dt > 0) {
        s.t += dt;
        // 相手の胸の高さへ寄っていく
        s.lift += (0.92 - s.lift) * Math.min(1, dt * 2.4);
        const g = W.standAt(x, z) + s.lift;
        s.y += (g - s.y) * Math.min(1, dt * 14);
        s.P.copyWithin(3, 0, (SN - 1) * 3);
        s.P[0] = x;
        s.P[1] = s.y;
        s.P[2] = z;
        s.n = Math.min(s.look === 'laser' ? 9 : SN, s.n + 1);
      }
      if (!X.scene.passes.opaque.visible(x, s.y, z, 3)) continue;
      SHOT[s.look](s, dt, x, s.y, z, dx, dz);
      // 足もとの影: 空中のどこを飛んでいるかを読めるように
      if (e.kind === 'eproj') {
        const g = W.standAt(x, z);
        mark(M.shade, x, g, z, 0.5, 0, 0.7, 0, 0, 0, 0);
        // 飛んでいく先の地面に、短い光を先行させる(吐息は数が多いので出さない)
        if (s.look !== 'breath') mark(M.lane, x + dx * 1.15, g, z + dz * 1.15, 1.15, 0.62, (0.8 - 0.4 * (X.env.night || 0)) * Math.min(1, s.t * 7), Math.atan2(dz, dx), 1, 1, 1, s.seed, 0.2, 1);
      }
    }
  };

  // 敵の危険の印。カメラにも知らせて、円が画面に入るようにしてもらう
  const danger = (type, x, y, z, r, u, a, ang, seed, p0 = 0) => {
    mark(type, x, y, z, r, u, a, ang, 1, 1, 1, seed, p0);
    if (X.camera.alert) X.camera.alert(x, z, r);
  };

  // ======== 範囲攻撃 ========
  // ゲームの物に名前がないので、持っている値の組み合わせで見分ける。合わないものは0(2Dのまま)
  const AREA = { NONE: 0, SKY: 1, ROOT: 2, DIVE: 3, SLAM: 4, BEAT: 5 };
  const areas = new WeakMap();
  const classify = e => {
    if (e.area === 'slam') return AREA.SLAM;
    if (e.r === 0 && e.zOrder === 500) return AREA.SKY;
    if (e.zOrder === -5) return AREA.ROOT;
    if (e.zOrder === 400) return AREA.DIVE;
    if (e.zOrder !== undefined || e.r !== undefined) return AREA.NONE;
    if (e.dur > 0) return G.BeatInfo && G.BeatInfo.active ? AREA.BEAT : AREA.NONE;
    for (const o of G.world.entities) if (o.kind === 'enemy' && o.defId === 'yoglim_tentacle') return AREA.SLAM;
    return AREA.NONE;
  };
  const areaOf = e => {
    let a = areas.get(e);
    if (!a) {
      a = { type: classify(e), hit: false, seed: Math.random() * 10, ang: Math.random() * TAU };
      areas.set(e, a);
    }
    return a;
  };
  const drawArea = (e, dt) => {
    const a = areaOf(e);
    if (!a.type) return;
    const x = e.x / T;
    const z = e.y / T;
    const y = W.standAt(x, z);
    const first = e.hit && !a.hit;
    if (first) a.hit = true;
    switch (a.type) {
      case AREA.SKY: {
        const u = clamp(e.t / 0.5, 0, 1);
        if (!e.hit) {
          mark(M.aim, x, y, z, 55 / T, u, 1, a.ang + e.t, 1.35, 1.25, 0.45, a.seed);
          if (Math.random() < 40 * dt * fx.scale) {
            const g = Math.random() * TAU;
            const r = rnd(0.3, 2.4) * (1 - u * 0.7);
            emit('ember', x + Math.cos(g) * r, y + 0.1, z + Math.sin(g) * r, 0, rnd(1, 3), 0, 1.4, 1.3, 0.6, 0.05, 0.4);
          }
          if (Math.random() < 14 * dt) crackle(x + rnd(-0.8, 0.8), y + 0.1, z + rnd(-0.8, 0.8), 1, 0.6);
        }
        break;
      }
      case AREA.ROOT: {
        if (!e.hit) {
          danger(M.root, x, y, z, 26 / T, e.t / 0.28, 1, a.ang, a.seed);
          if (Math.random() < 60 * dt) emit('chip', x + rnd(-0.6, 0.6), y + 0.05, z + rnd(-0.6, 0.6), 0, rnd(1, 2.2), 0, soil[0] * 0.6, soil[1] * 0.5, soil[2] * 0.4, 0.035, 0.4);
          break;
        }
        const t = e.t - 0.28;
        const up = Math.min(1, t / 0.05);
        const k = (1 - (1 - up) ** 2) * (1 + 0.12 * Math.sin(Math.min(1, t / 0.12) * PI)) * (1 - clamp((t - 0.19) / 0.08, 0, 1));
        for (let i = 0; i < 7; i++) {
          const g = a.ang + i * 2.4;
          const r = i ? 0.28 + 0.11 * i : 0;
          const lean = i ? 0.42 : 0.05;
          const dx = Math.cos(g) * lean;
          const dz = Math.sin(g) * lean;
          const l = 1 / Math.hypot(dx, 1, dz);
          aimQ(Q, dx * l, l, dz * l);
          const h = (i ? 0.75 + 0.12 * (i % 3) : 1.75) * k;
          const w = i ? 0.1 : 0.19;
          if (h > 0.02) solid(1, x + Math.cos(g) * r, y - 0.08, z + Math.sin(g) * r, Q, w, h, w, 0.16, 0.115, 0.06, 0.01, 0.07, 0.015, 0.15, i + a.seed);
        }
        if (first) {
          dirt(x, y, z, 9);
          spray('leaf', x, y + 0.4, z, 9, 1.6, 2.4, 0.1, 0.26, 0.06, 0.1, 1.1);
          emit('pop', x, y + 0.4, z, 0, 0, 0, 0.4, 1.2, 0.4, 1.1, 0.14);
        }
        break;
      }
      case AREA.DIVE: {
        const u = clamp(e.t / 0.75, 0, 1);
        if (!e.hit) {
          danger(M.dive, x, y, z, 60 / T, u, 1, a.ang, a.seed);
          if (u > 0.55 && Math.random() < 50 * dt * fx.scale) {
            const g = Math.random() * TAU;
            dustAt(x, z);
            emit('dust', x + Math.cos(g) * 2.6, y + 0.15, z + Math.sin(g) * 2.6, Math.cos(g) * 2.4, 0.5, Math.sin(g) * 2.4, dustCol[0], dustCol[1], dustCol[2], 0.7, 0.6);
          }
        } else if (first) {
          quake(x, z, 3.6, 1.7);
          stamp(M.wave, x, z, 4.2, 0.5, 1.5, 1.05, 0.35, 1);
          emit('star', x, y + 0.6, z, 0, 0, 0, 1.7, 1.3, 0.6, 2.4, 0.18);
          emit('pop', x, y + 0.6, z, 0, 0, 0, 1.5, 1, 0.3, 3.2, 0.25);
          sparks(x, y + 0.2, z, 0, 0.7, 0, 26, 9, 1, 1.6, 1.1, 0.35, 0.032, 0.6);
          lamp(x, y + 1.2, z, 3, 2, 0.7, 10, 0.5);
        }
        break;
      }
      case AREA.SLAM: {
        const u = clamp(e.t / (e.wait || 0.55), 0, 1);
        const big = (e.rad || 42) / 42;
        const wet = G.world.zone && G.world.zone.underwater;
        if (!wet) { // 陸の一撃(アーカイヴの「全消去」): 光の柱が立って、升目ごと消える
          if (!e.hit) danger(M.danger, x, y, z, (e.rad || 42) / T, u, 1, 0, a.seed);
          else if (first) {
            stamp(M.wave, x, z, 2.7, 0.4, 0.35, 1.5, 1.25, 0.9);
            stamp(M.scorch, x, z, 1.7, 1.6, 0.2, 0.9, 0.8, 0.6);
            emit('pop', x, y + 0.5, z, 0, 0, 0, 0.45, 1.6, 1.35, 1.9, 0.18);
            spray('mote', x, y + 0.2, z, 9, 1.4, 4.2, 0.4, 1.5, 1.25, 0.08, 0.8);
          }
          break;
        }
        if (!e.hit) {
          danger(M.surge, x, y, z, (e.rad || 42) / T, u, 1, a.ang, a.seed);
          if (Math.random() < 30 * dt) emit('bubble', x + rnd(-1.6, 1.6), y + 0.1, z + rnd(-1.6, 1.6), 0, 0.8, 0, 0.5, 0.75, 0.9, 0.07, 0.8);
        } else if (first) {
          stamp(M.wave, x, z, 3 * big, 0.45, 0.4, 0.95, 1.5, 1);
          stamp(M.crack, x, z, 2 * big, 1.2, 0.1, 0.4, 0.7, 0.8, a.ang);
          spray('bubble', x, y + 0.3, z, 26, 2.6, 2.6, 0.55, 0.78, 0.9, 0.09, 1.1);
          dustRing(x, z, 0.6, 14, 3, 0.95, 1);
          emit('pop', x, y + 0.5, z, 0, 0, 0, 0.35, 0.9, 1.5, 2.2, 0.2);
        }
        break;
      }
      case AREA.BEAT: {
        const u = clamp(e.t / e.dur, 0, 1);
        if (!e.hit) {
          danger(M.beat, x, y, z, 40 / T, u, 0.3 + 0.5 * u * u, 0, a.seed, G.BeatInfo.phase); // まだ先の一粒は淡く。次に落ちる所が先に目に入る
          // 拍の頭ごとに、音の粒が跳ねる
          const b = Math.floor(e.t / (e.dur / 2) + 0.02);
          if (b !== a.beat) {
            a.beat = b;
            spray('mote', x, y + 0.1, z, 8, 1.2, 2, 0.9, 0.55, 1.6, 0.07, 0.6);
          }
        } else if (first) {
          a.boom = 0;
          stamp(M.wave, x, z, 2.9, 0.4, 0.95, 0.6, 1.7, 1);
          stamp(M.scorch, x, z, 1.4, 2.4, 0.8, 0.5, 1.6, 0.6);
          emit('star', x, y + 0.7, z, 0, 0, 0, 1.3, 0.95, 1.7, 1.8, 0.17);
          emit('pop', x, y + 0.7, z, 0, 0, 0, 0.9, 0.5, 1.6, 2.4, 0.22);
          spray('sparkle', x, y + 0.4, z, 14, 2.4, 3, 1.0, 0.65, 1.7, 0.2, 0.8);
          sparks(x, y + 0.2, z, 0, 0.9, 0, 14, 7, 0.8, 1.1, 0.7, 1.7);
          lamp(x, y + 1.2, z, 1.8, 1.1, 3, 8, 0.4);
        }
        if (e.hit) {
          // 音の柱が立ち上がって消える
          const v = clamp((e.t - e.dur) / 0.2, 0, 1);
          const w = 0.5 * (1 - v) + 0.05;
          strand(R.beam, x, y, z, x, y + 5 * Math.min(1, 0.4 + v * 2), z, w, w * 0.6, 1, 0.1, 0, 3, 1.0, 0.6, 1.7, 1.1 * (1 - v));
        }
        break;
      }
    }
  };
  const drawPool = (e, dt) => {
    const a = clamp(e.t * 2, 0, 1) * clamp(e.dur - e.t, 0, 1);
    const x = e.x / T;
    const z = e.y / T;
    const y = W.standAt(x, z);
    const s = areaOf(e);
    mark(M.poison, x, y, z, e.r / T / 0.93, 0, a, s.ang, 0.4, 0.9, 0.15, s.seed);
    if (Math.random() < 5 * dt * fx.scale * a) {
      const g = Math.random() * TAU;
      const r = Math.sqrt(Math.random()) * 1.2;
      if (Math.random() < 0.6) emit('bubble', x + Math.cos(g) * r, y + 0.05, z + Math.sin(g) * r, 0, 0.3, 0, 0.35, 0.75, 0.12, rnd(0.05, 0.1), rnd(0.6, 1.1));
      else emit('haze', x + Math.cos(g) * r, y + 0.2, z + Math.sin(g) * r, 0, 0.25, 0, 0.16, 0.3, 0.06, 0.9, 1.6, 0, 0.7);
    }
  };

  // ======== 敵の前ぶれと状態 ========
  const LUNGE = { packhound: 4.2, scorpion: 4.6, boss_snake: 4.5, wolf_unique: 5.2, shadow_wolf: 5.2, ghost_samurai: 4.4, dragon: 4, mirror: 4.6, rabbit_unique: 6.5 };
  const minds = new WeakMap();
  const mind = e => {
    let m = minds.get(e);
    if (!m) {
      m = { wind: 0, was: '', acc: 0, below: false, seed: Math.random() * 10 };
      minds.set(e, m);
    }
    return m;
  };
  // 「来るぞ」の合図: 頭のそばで赤い光が締まっていき、動き出す直前に白く光る。体が草や仲間に隠れていても気づける
  const tell = (e, x, z, dx, dz, u, strong) => {
    const r = X.actors.get(e);
    if (!r || r.def.quietWindup) return;
    const k = strong ? 1.5 : 1;
    const y = r.y + r.height * (strong ? 0.8 : 0.92);
    const o = r.radius * 0.7 + 0.1;
    const gx = x + dx * o;
    const gz = z + dz * o;
    const now = clamp((u - 0.62) / 0.3, 0, 1);
    glow(0, gx, y, gz, (0.42 + 0.2 * u) * k, 0, 1.3, 0.22, 0.08, 0.35 + 0.5 * u);
    glow(4, gx, y, gz, (0.16 + 0.12 * u + 0.5 * now * (1 - 0.35 * now)) * k, 0.4 + u * 1.2, 1.7, 0.5 + 0.9 * now, 0.25 + 0.9 * now, 0.6 + 0.4 * now);
  };
  // いま攻撃を押すと向かう相手の足もとに、細い輪を置く。届く間合いに入ると爪が締まって明るくなる
  const lock = { e: null, k: 0, near: 0, t: 0 };
  const target = dt => {
    const p = G.player;
    lock.t -= dt;
    if (lock.t <= 0) {
      lock.t = 0.08;
      const e = p.dead || G.game.mode !== 'play' ? null : p.attackT > 0 && p.aim && !p.aim.dead ? p.aim : (p.magicCharge && G.Magic.aimFoe(p)) || p.pickFoe();
      if (e !== lock.e) lock.k = 0;
      p.eye = lock.e = e;
    }
    const e = lock.e;
    if (!e || e.dead) return;
    const r = X.actors.get(e);
    if (!r) return;
    const w = G.Combat.playerAtk().weapon;
    const d = Math.hypot(e.x - p.x, e.y - p.y) - G.world.bodyR(e);
    lock.k = Math.min(1, lock.k + dt * 7);
    lock.near += ((d < ((w && w.reach) || 46) + 34 ? 1 : 0) - lock.near) * Math.min(1, dt * 10);
    const lx = r.I ? r.I.pos[0] : r.x;
    const lz = r.I ? r.I.pos[2] : r.z;
    const big = G.Boss.spec(e); // 主は見失わないので、体の芯を細く囲むだけ
    if (big) mark(M.lock, lx, r.ground, lz, big.core / T + 0.35, lock.near, 0.22 * lock.k, 0, 0.75, 1.15, 1.2, 0);
    else mark(M.lock, lx, r.ground, lz, clamp(r.radius * 0.8, 0.42, e.def.boss ? 2.6 : 0.8) + 0.24 + 0.35 * (1 - lock.k), lock.near, 0.8 * lock.k, 0, 0.75, 1.15, 1.2, 0);
  };
  const enemy = (e, dt) => {
    const p = G.player;
    const x = e.x / T;
    const z = e.y / T;
    const dh = Math.hypot(e.x - p.x, e.y - p.y);
    if (dh > 520) return;
    const m = mind(e);
    const y = W.standAt(x, z);
    // --- 突進のため: 進む先に矢羽の道 ---
    if (e.state === 'windup') {
      if (m.was !== 'windup') m.wind = Math.max(0.05, e.stateT + dt);
      const sp = e.speed * (e.slowT > 0 ? 0.5 : 1) * (e.enrage ? 1.4 : 1) * (LUNGE[e.def.ai] || 3.6);
      const great = G.Boss.spec(e); // 主は狙った所で踏みとどまる(boss.js)。体の芯の先から、届く所までを描く
      const half = (great ? G.Boss.touch(e) : e.r + p.r + 8) / T;
      const skip = great ? half * 0.55 : 0;
      const len = (great ? Math.min(sp * 0.28, Math.max(0, e.lungeGo)) : sp * 0.28) / T + half - skip;
      const u = clamp(1 - e.stateT / m.wind, 0, 1);
      const dx = Math.cos(e.lungeDir);
      const dz = Math.sin(e.lungeDir);
      const strong = e.def.boss || e.def.unique || e.isBoss;
      if (strong) mark(M.lane, x + dx * (skip + len / 2), y, z + dz * (skip + len / 2), len / 2, u * 1.02, 0.9 * Math.min(1, u * 5), e.lungeDir, 1, 1, 1, m.seed, (half * 0.85) / (len / 2));
      else mark(M.lane, x + (dx * len) / 2, y, z + (dz * len) / 2, len / 2, u, (0.85 - 0.5 * (X.env.night || 0)) * Math.min(1, u * 6), e.lungeDir, 1, 1, 1, m.seed, (half * 0.8) / (len / 2), 1);
      tell(e, x, z, dx, dz, u, strong);
      // 主人公に届く突進なら、道すじが見えるようカメラにも知らせる
      if (strong && dh / T < len + 1.5) X.camera.alert(x + (dx * len) / 2, z + (dz * len) / 2, Math.min(3, len * 0.5));
    }
    if (e.state === 'lunge' && m.was === 'windup') puff(x, y, z, 0.6, 5);
    m.was = e.state;
    // --- 潜っている敵: 盛り上がる土と、突き上げの円 ---
    if (e.burrowed) {
      const r = X.actors.get(e);
      if (!m.below) {
        m.below = true;
        m.acc = 0;
      }
      m.acc += dt * 26 * fx.scale;
      while (m.acc >= 1) {
        m.acc -= 1;
        const g = Math.random() * TAU;
        emit(Math.random() < 0.6 ? 'chip' : 'dust', x + Math.cos(g) * 0.4, y + 0.1, z + Math.sin(g) * 0.4, Math.cos(g) * 0.8, rnd(0.6, 2), Math.sin(g) * 0.8, soil[0] * 0.7, soil[1] * 0.6, soil[2] * 0.45, 0.07, 0.6);
      }
      if (!r) {
        for (let i = 0; i < 5; i++) {
          const g = i * 1.257 + 0.4;
          const o = i ? 0.34 : 0;
          spinQ(Q, 0.3, 0.9, 0.2, i * 1.3 + Math.sin(fx.time * 9 + i) * 0.12);
          solid(0, x + Math.cos(g) * o, y + 0.03 * Math.sin(fx.time * 21 + i * 2), z + Math.sin(g) * o, Q, 0.34, 0.24, 0.34, soil[0] * 0.55, soil[1] * 0.48, soil[2] * 0.38, 0, 0, 0, 0.05, i);
        }
      }
      if (e.burrowT < 0.9) danger(M.danger, x, y, z, 48 / T, 1 - e.burrowT / 0.9, 1, 0, m.seed);
    } else m.below = false;
    // --- オロチの尾薙ぎは予備動作がないので、直前だけ円を出す ---
    if (e.def.ai === 'boss_snake' && e.sweepCd > 0 && e.sweepCd < 0.7 && e.hp < e.hpMax * 0.6 && dh < 120)
      danger(M.danger, x, y, z, 105 / T, 1 - e.sweepCd / 0.7, Math.min(1, (0.7 - e.sweepCd) * 6), 0, m.seed);
    // --- 渦潮 ---
    if (e.pulling > 0) {
      const k = Math.min(1, (2.2 - e.pulling) * 4) * Math.min(1, e.pulling * 3);
      mark(M.whirl, x, y, z, 9, 0, 0.85 * k, 0, 0.3, 0.85, 1.35, m.seed);
      danger(M.danger, x, y, z, 55 / T, 0.7 - 0.2 * Math.abs(Math.sin(fx.time * 5)), 0.85 * k, 0, m.seed);
      if (Math.random() < 40 * dt * fx.scale) {
        const g = Math.random() * TAU;
        const r = rnd(4, 8.5);
        emit('bubble', x + Math.cos(g) * r, y + rnd(0.1, 1), z + Math.sin(g) * r, -Math.cos(g) * 4 - Math.sin(g) * 3, 0.3, -Math.sin(g) * 4 + Math.cos(g) * 3, 0.5, 0.75, 0.9, rnd(0.06, 0.12), 0.9);
      }
    }
    // --- 状態異常 ---
    if (dh > 420) return;
    const r = X.actors.get(e);
    const h = r ? r.height : 1.2;
    const w = r ? Math.min(r.radius, 1.6) : 0.5;
    if (e.burn && Math.random() < 26 * dt * fx.scale) {
      const g = Math.random() * TAU;
      emit('fire', x + Math.cos(g) * w * 0.6, y + rnd(0.2, 0.9) * h, z + Math.sin(g) * w * 0.6, 0, rnd(0.8, 1.8), 0, 1.7, 0.6, 0.13, rnd(0.24, 0.42), rnd(0.3, 0.5));
      if (Math.random() < 0.4) emit('ember', x, y + h * 0.7, z, rnd(-0.6, 0.6), rnd(0.8, 1.8), rnd(-0.6, 0.6), 1.7, 0.7, 0.16, 0.05, 0.9);
    }
    if (e.slowT > 0 && Math.random() < 9 * dt * fx.scale) {
      const g = Math.random() * TAU;
      if (Math.random() < 0.5) emit('drop', x + Math.cos(g) * w * 0.7, y + rnd(0.4, 0.9) * h, z + Math.sin(g) * w * 0.7, 0, 0, 0, 0.45, 0.7, 0.85, 0.03, 0.5);
      else emit('mist', x + Math.cos(g) * w, y + 0.15, z + Math.sin(g) * w, 0, 0.1, 0, 0.55, 0.75, 0.9, 0.6, 1, 0, 0.7);
    }
    const daze = Math.max(e.stunT || 0, e.downT || 0);
    if (daze > 0) { // 動けない間は、頭の上を三つの星が回る。残りわずかになると小さくなる
      const top = r && X.actors.headOf(r, HEAD);
      const k = Math.min(1, daze * 4) * clamp(0.7 + w * 0.35, 0.8, 1.7);
      const R = 0.3 * k + (top ? w * 0.12 : w * 0.3);
      const hx = top ? HEAD[0] : x;
      const hy = (top ? HEAD[1] + 0.12 + 0.17 * h * Math.min(1, 1.6 / h) : y + h) + 0.12 * k;
      const hz = top ? HEAD[2] : z;
      for (let i = 0; i < 3; i++) {
        const g = fx.time * 5.2 + (i * TAU) / 3;
        for (let j = 0; j < 2; j++) { // 星と、短い尾
          const q = g - j * 0.2;
          const f = 1 - j * 0.3;
          glow(j ? 0 : 10, hx + Math.cos(q) * R, hy + Math.sin(q) * 0.05 * k, hz + Math.sin(q) * R, (j ? 0.16 : 0.27) * k * f, 0, 1.7, 1.2 * f, 0.22 * f, j ? 0.6 * f : 1, j ? 1 : 0.4);
        }
      }
    }
    if (e.stunT > 0 && !(e.downT > 0) && Math.random() < 13 * dt) {
      const g = Math.random() * TAU;
      const a = y + rnd(0.3, 1) * h;
      bolt(x + Math.cos(g) * w * 0.8, a, z + Math.sin(g) * w * 0.8, x - Math.sin(g) * w * 0.8, a + rnd(-0.4, 0.4), z + Math.cos(g) * w * 0.8, 0.035, 0.16, 0.13, 1.4, 1.35, 0.7, 1, 0, 7);
    }
    if (e.guarded && Math.random() < 14 * dt * fx.scale) {
      const g = Math.random() * TAU;
      emit('mote', x + Math.cos(g) * (w + 0.4), y + 0.1, z + Math.sin(g) * (w + 0.4), -Math.sin(g) * 0.8, 1.4, Math.cos(g) * 0.8, 0.8, 0.45, 1.6, 0.07, 1.1);
    }
  };

  // ======== 刃の軌跡 ========
  const BN = 20;
  const LIFE = 0.17;
  const bandOf = () => ({ B: new Float32Array(BN * 3), E: new Float32Array(BN * 3), t: new Float32Array(BN), u: new Float32Array(BN), n: 0, mx: 0, my: 0, mz: 0, lx: 0, ly: 0, lz: 0, b: { p: new Float32Array(3), q: new Float32Array(4), s: 1 }, e: { p: new Float32Array(3), q: new Float32Array(4), s: 1 } });
  const bands = [bandOf(), bandOf()];
  const pivot = new Float32Array(3);
  const HEAD = new Float32Array(3);
  const tint = new Float32Array(3);
  const weaponTint = (e, s) => {
    const id = e.equipment && e.equipment.weapon;
    const has = b => e.buffs.some(q => q.id === b);
    if (has('oboro')) return tint.set([0.35, 0.8, 1.6]);
    if (has('bloodgear')) return tint.set([1.6, 0.3, 0.16]);
    if (has('setsuna')) return tint.set([0.45, 0.95, 1.6]);
    if (id === 'starsteel_blade') return tint.set([0.35, 1.3, 1.15]);
    if (id === 'gessen') return tint.set([0.8, 0.85, 1.5]);
    if (id === 'wooden_sword') return tint.set([0.95, 0.8, 0.55]);
    if (s.kind === 'fist') return tint.set([1.1, 0.95, 0.7]);
    return tint.set([0.85, 1.0, 1.2]);
  };
  const addNode = (k, b, e) => {
    if (k.n && Math.hypot(k.E[0] - e[0], k.E[1] - e[1], k.E[2] - e[2]) < 0.004) return;
    const d = k.n ? Math.hypot(k.E[0] - e[0], k.E[1] - e[1], k.E[2] - e[2]) : 0;
    k.B.copyWithin(3, 0, (BN - 1) * 3);
    k.E.copyWithin(3, 0, (BN - 1) * 3);
    k.t.copyWithin(1, 0, BN - 1);
    k.u.copyWithin(1, 0, BN - 1);
    for (let i = 0; i < 3; i++) {
      k.B[i] = b[i];
      k.E[i] = e[i];
    }
    k.t[0] = 0;
    k.u[0] = (k.n ? k.u[1] : 0) + d * 6;
    k.n = Math.min(BN, k.n + 1);
  };
  // 節 i→i+1 の間 v の点。軸(肩)まわりの向きをなめらかにつなぎ、長さは直線で混ぜるので、
  // コマが少なくても弧が角ばらない
  const arc = (P, n, i, v, o) => {
    const a = i > 0 ? i - 1 : i;
    const d = i + 2 < n ? i + 2 : i + 1;
    const v2 = v * v;
    const v3 = v2 * v;
    const w0 = (-v3 + 2 * v2 - v) / 2;
    const w1 = (3 * v3 - 5 * v2 + 2) / 2;
    const w2 = (-3 * v3 + 4 * v2 + v) / 2;
    const w3 = (v3 - v2) / 2;
    let l1 = 0;
    let l2 = 0;
    let l = 0;
    for (let c = 0; c < 3; c++) {
      const p1 = P[i * 3 + c] - pivot[c];
      const p2 = P[i * 3 + 3 + c] - pivot[c];
      l1 += p1 * p1;
      l2 += p2 * p2;
      o[c] = (P[a * 3 + c] - pivot[c]) * w0 + p1 * w1 + p2 * w2 + (P[d * 3 + c] - pivot[c]) * w3;
      l += o[c] * o[c];
    }
    const k = (Math.sqrt(l1) * (1 - v) + Math.sqrt(l2) * v) / (Math.sqrt(l) || 1);
    for (let c = 0; c < 3; c++) o[c] = pivot[c] + o[c] * (0.35 + 0.65 * k);
  };
  const rA = new Float32Array(3);
  const rB = new Float32Array(3);
  const rC = new Float32Array(3);
  const rD = new Float32Array(3);
  const drawBand = (k, dt, a) => {
    for (let i = 0; i < k.n; i++) k.t[i] += dt;
    while (k.n && k.t[k.n - 1] > LIFE) k.n--;
    const SUB = 5;
    for (let i = 0; i + 1 < k.n; i++) {
      arc(k.B, k.n, i, 0, rA);
      arc(k.E, k.n, i, 0, rB);
      for (let j = 1; j <= SUB; j++) {
        const v = j / SUB;
        arc(k.B, k.n, i, v, rC);
        arc(k.E, k.n, i, v, rD);
        const v0 = v - 1 / SUB;
        // 振り始めの端は、四角い切り口に見えないよう細く消す
        const e0 = Math.min(1, 0.15 + (k.n - 1 - i - v0) / 2.6);
        const e1 = Math.min(1, 0.15 + (k.n - 1 - i - v) / 2.6);
        const f0 = (1 - (k.t[i] * (1 - v0) + k.t[i + 1] * v0) / LIFE) * e0;
        const f1 = (1 - (k.t[i] * (1 - v) + k.t[i + 1] * v) / LIFE) * e1;
        ribbon(R.blade, rA, rB, rC, rD, Math.max(0, f0), Math.max(0, f1), k.u[i] + (k.u[i + 1] - k.u[i]) * v0, k.u[i] + (k.u[i + 1] - k.u[i]) * v, tint[0], tint[1], tint[2], a);
        rA.set(rC);
        rB.set(rD);
      }
    }
  };
  const last = new Float32Array(3);
  const blade = (p, r, dt) => {
    const s = r.s;
    const act = p.attackT > 0;
    const u = act ? clamp(1 - p.attackT / (p.attackDur || 0.3), 0, 1) : 1;
    pivot[0] = r.x;
    pivot[1] = r.y + 1.15;
    pivot[2] = r.z;
    weaponTint(p, s);
    swing.on -= dt;
    for (let i = 0; i < 2; i++) {
      const k = bands[i];
      const I = i ? s.w2 : s.w;
      if (act && I && s.drawn !== false && u > 0.1 && u < 0.76) {
        if (k.fresh !== p.attackStep + (p.attackDur || 0)) {
          k.fresh = p.attackStep + (p.attackDur || 0);
          k.n = 0;
        }
        if (s.kind === 'fist') {
          I.socket('tip', k.e);
          I.socket('base', k.b);
        } else {
          I.socket('base', k.b);
          I.socket('tip', k.e);
        }
        const b = k.b.p;
        const e = k.e.p;
        if (s.kind === 'spear' || s.kind === 'fist') {
          // 突き: 切っ先の通り道に細い帯
          for (let c = 0; c < 3; c++) b[c] = e[c];
          b[1] -= s.kind === 'fist' ? 0.09 : 0.045;
          e[1] += s.kind === 'fist' ? 0.09 : 0.045;
        } else {
          // 帯は刃の先半分。切っ先をわずかに越えて伸ばす
          for (let c = 0; c < 3; c++) {
            const d = e[c] - b[c];
            b[c] += d * 0.28;
            e[c] += d * 0.05;
          }
        }
        if (i === 0) {
          if (k.n) {
            const l = Math.hypot(e[0] - last[0], e[1] - last[1], e[2] - last[2]);
            if (l > 0.03) {
              swing.x = (e[0] - last[0]) / l;
              swing.y = (e[1] - last[1]) / l;
              swing.z = (e[2] - last[2]) / l;
              swing.on = 0.12;
              swing.h = (e[1] + last[1]) / 2;
            }
          }
          last.set(e);
        }
        // 振りかぶりから斬り下ろしへ返った所で、軌跡を新しく始める
        const mx = e[0] - k.lx;
        const my = e[1] - k.ly;
        const mz = e[2] - k.lz;
        if (k.n && mx * k.mx + my * k.my + mz * k.mz < 0) k.n = 0;
        k.mx = mx;
        k.my = my;
        k.mz = mz;
        k.lx = e[0];
        k.ly = e[1];
        k.lz = e[2];
        addNode(k, b, e);
      }
      drawBand(k, dt, s.kind === 'fist' ? 0.7 : p.attackStep === 3 ? 1.35 : 1.1);
    }
  };

  // ======== 主人公 ========
  const H = { hitDone: true, step: 0, dodge: 0, air: false, chargeT: 0, chargeEl: '', foot: [false, false], acc: 0, trailN: 0, D: new Float32Array(10 * 3), wet: 0, run: 0 };
  const hand = { p: new Float32Array(3), q: new Float32Array(4), s: 1 };
  const hero = (p, dt) => {
    const r = X.actors.get(p);
    const x = p.x / T;
    const z = p.y / T;
    const g = W.standAt(x, z);
    if (!r) return;
    const y = r.y;
    const cx = Math.cos(p.facing);
    const cz = Math.sin(p.facing);
    blade(p, r, dt);

    // --- 刃が届く瞬間: 草を薙ぎ、締めの一撃は地を打つ ---
    if (p.attackT > 0 && p.attackHitDone && !H.hitDone) {
      const wp = p.equipment.weapon ? G.DATA.items[p.equipment.weapon] : null;
      const reach = (((wp && wp.reach) || 46) + 14) / T;
      const k = r.s.kind;
      const thrust = k === 'spear' || k === 'fist';
      cutGrass(x, z, p.facing, thrust ? 0.35 : 1.15, reach, k === 'fist' ? 5 : p.attackStep === 3 ? 20 : 13, false);
      if (thrust) {
        const b = bands[0].e.p;
        emit('cut', b[0] - cx * 0.2, b[1], b[2] - cz * 0.2, cx * 0.4, 0, cz * 0.4, tint[0] * 1.2, tint[1] * 1.2, tint[2] * 1.2, k === 'spear' ? 1.5 : 0.7, 0.13);
      }
      if (p.attackStep === 3) {
        puff(x + cx * reach * 0.6, g, z + cz * reach * 0.6, 0.7, 6);
        if (k === 'great') {
          quake(x + cx * 1.6, z + cz * 1.6, 1.7, 0.7);
          stamp(M.wave, x + cx * 1.4, z + cz * 1.4, 2.4, 0.34, 0.8, 0.9, 1.1, 0.7);
        }
      } else if (footing(x + cx, z + cz) < 2) puff(x + cx * 1.3, g, z + cz * 1.3, 0.4, 2, 0.7);
    }
    H.hitDone = p.attackT > 0 ? p.attackHitDone : true;

    // --- 回避: 踏み切りの土と、体の後ろに残る風 ---
    if (p.dodgeT > 0) {
      const dx = Math.cos(p.dodgeDir);
      const dz = Math.sin(p.dodgeDir);
      if (H.dodge <= 0) {
        H.trailN = 0;
        dustAt(x, z);
        const n = count(8);
        for (let i = 0; i < n; i++) emit('dust', x - dx * 0.2, g + 0.12, z - dz * 0.2, -dx * rnd(1, 3.4) + rnd(-0.8, 0.8), rnd(0.2, 1), -dz * rnd(1, 3.4) + rnd(-0.8, 0.8), dustCol[0], dustCol[1], dustCol[2], rnd(0.4, 0.75), rnd(0.4, 0.75));
        stamp(M.wave, x, z, 1.2, 0.25, 0.5, 0.65, 0.8, 0.45);
        if (footing(x, z) === 4) splash(x, W.waterY, z, 1);
        cutGrass(x, z, p.dodgeDir + PI, 0.7, 1, 7, false);
      }
      if (Math.random() < 34 * dt) puff(x, g, z, 0.42, 1, 0.8);
      H.D.copyWithin(3, 0, 27);
      H.D[0] = x;
      H.D[1] = y + 0.72;
      H.D[2] = z;
      if (dt > 0) H.trailN = Math.min(10, H.trailN + 1);
      H.fade = 1;
    } else if (H.trailN) {
      H.fade -= dt * 5;
      if (H.fade <= 0) H.trailN = 0;
    }
    if (H.trailN > 1) {
      // 体の後ろに引く、細く薄い風の筋
      for (let j = 0; j < 4; j++) {
        const dy = -0.5 + j * 0.34 + 0.06 * Math.sin(j * 5);
        const w = 0.028 + 0.012 * (j % 2);
        for (let i = 1; i + 1 < H.trailN; i++) {
          const o = i * 3;
          const f0 = (1 - i / H.trailN) * H.fade;
          const f1 = (1 - (i + 1) / H.trailN) * H.fade;
          strand(R.trail, H.D[o], H.D[o + 1] + dy, H.D[o + 2], H.D[o + 3], H.D[o + 4] + dy, H.D[o + 5], w * (0.4 + f0), w * (0.4 + f1), f0, f1, i, i + 1, 0.6, 0.85, 1.05, 0.4);
        }
      }
    }
    H.dodge = p.dodgeT;

    // --- 足もと: 足が着いた瞬間を体の動きから拾う ---
    const A = r.I && r.I.anim;
    const grounded = !(p.airborne && p.jumpT > 0) && p.dodgeT <= 0;
    if (A && A.R && A.R.legL && grounded && dt > 0) {
      const wp = r.I.wp;
      for (let i = 0; i < 2; i++) {
        const c = (i ? A.R.legR : A.R.legL).c * 3;
        const fy = wp[c + 1] - r.ground;
        if (fy > 0.17) H.foot[i] = true;
        else if (H.foot[i] && fy < 0.125) {
          H.foot[i] = false;
          if (r.s.speed > 1) footfall(wp[c], wp[c + 2], r.s.speed, cx, cz);
        }
      }
    }
    // 水の中を歩く・立つ
    if (footing(x, z) === 4 && grounded) {
      H.wet -= dt;
      if (H.wet <= 0) {
        H.wet = r.s.speed > 1 ? 0.26 : 1.1;
        stamp(M.ripple, x, z, r.s.speed > 1 ? 1.1 : 0.9, 1, 0.6, 0.8, 0.95, 0.8);
      }
    }

    charge(p, r, x, y, z, g, dt);
    auras(p, r, x, y, z, g, dt);
  };
  const footfall = (x, z, speed, cx, cz) => {
    const f = dustAt(x, z);
    const g = W.standAt(x, z);
    const run = clamp(speed / 7, 0.3, 1.2);
    if (f === 4) {
      spray('drop', x, W.waterY + 0.05, z, 6 * run, 1.3, 2.2, 0.55, 0.72, 0.8, 0.035, 0.4);
      stamp(M.ripple, x, z, 0.75, 0.7, 0.6, 0.8, 0.95, 0.8);
      return;
    }
    if (f === 3) {
      if (Math.random() < 0.5 * run) cutGrass(x, z, 0, PI, 0.35, 2, false);
      if (Math.random() < 0.6) emit('dust', x, g + 0.08, z, -cx * 0.6, 0.35, -cz * 0.6, dustCol[0], dustCol[1], dustCol[2], 0.3 * run, 0.45, 0, 0.55);
      return;
    }
    if (f === 2) {
      if (Math.random() < 0.4) emit('dust', x, g + 0.06, z, -cx * 0.5, 0.25, -cz * 0.5, dustCol[0], dustCol[1], dustCol[2], 0.24, 0.4, 0, 0.5);
      return;
    }
    const n = f === 1 || f === 5 ? 3 : 2;
    for (let i = 0; i < n; i++) emit('dust', x + rnd(-0.06, 0.06), g + 0.08, z + rnd(-0.06, 0.06), -cx * rnd(0.4, 1.3) + rnd(-0.35, 0.35), rnd(0.25, 0.7), -cz * rnd(0.4, 1.3) + rnd(-0.35, 0.35), dustCol[0], dustCol[1], dustCol[2], rnd(0.26, 0.42) * run, rnd(0.4, 0.7), 0, 0.85);
    if (f === 1 || f === 5) spray('chip', x, g + 0.05, z, 2, 0.8, 1.2, dustCol[0], dustCol[1], dustCol[2], 0.018, 0.35);
  };

  // --- 詠唱: 地面の陣と、手もとへ集まる光。輪が重なった時が好機 ---
  const charge = (p, r, x, y, z, g, dt) => {
    const ch = p.magicCharge;
    if (r.I && r.I.socket) {
      if (r.I.model.sockets.handR) r.I.socket('handR', hand);
      else {
        hand.p[0] = x;
        hand.p[1] = y + 1;
        hand.p[2] = z;
      }
    }
    if (ch) {
      const c = ELEM[ch.el];
      const t = ch.t;
      const sweet = t >= 0.85 && t <= 1.25;
      const late = clamp((t - 1.25) / 1.1, 0, 1);
      const u = clamp(t / 0.85, 0, 1);
      const flick = late > 0 ? 1 - late * 0.45 * (0.5 + 0.5 * Math.sin(t * 40)) : 1;
      mark(M.sigil, x, g, z, 2.3, u, Math.min(1, t * 6) * flick, 0, c[0], c[1], c[2], 0, t, sweet ? 1 : 0);
      const n = (sweet ? 60 : 24 + 26 * u) * dt * fx.scale;
      H.acc += n;
      while (H.acc >= 1) {
        H.acc -= 1;
        const a = Math.random() * TAU;
        const d = rnd(0.7, 1.7);
        const px = hand.p[0] + Math.cos(a) * d;
        const py = hand.p[1] + rnd(-0.8, 0.7);
        const pz = hand.p[2] + Math.sin(a) * d;
        const L = rnd(0.3, 0.45);
        // 抵抗1.4の粒がちょうど手もとで消える速さ
        const k = 1.4 / (1 - Math.exp(-1.4 * L));
        const s = sweet ? 1 : 0;
        emit('mote', px, py, pz, (hand.p[0] - px) * k, (hand.p[1] - py) * k + 0.25, (hand.p[2] - pz) * k, c[0] * (1 - s * 0.3) + s * 0.6, c[1] * (1 - s * 0.3) + s * 0.4, c[2] * (1 - s * 0.5), rnd(0.05, 0.1), L);
      }
      const b = 0.22 + 0.3 * u + (sweet ? 0.1 : 0);
      glow(0, hand.p[0], hand.p[1], hand.p[2], b * flick, 0, c[0], c[1], c[2], 0.95);
      glow(0, hand.p[0], hand.p[1], hand.p[2], b * 0.4, 0, c[0] * 0.5 + 0.8, c[1] * 0.5 + 0.8, c[2] * 0.5 + 0.8, u);
      if (sweet) glow(10, hand.p[0], hand.p[1], hand.p[2], 0.5 + 0.08 * Math.sin(t * 30), t * 2, 1.6, 1.15, 0.4, 0.9);
      follow('charge', hand.p[0], hand.p[1] + 0.2, hand.p[2], c[0] * (0.5 + 1.2 * u), c[1] * (0.5 + 1.2 * u), c[2] * (0.5 + 1.2 * u), 4.5);
      if (sweet && !(H.chargeT >= 0.85)) {
        emit('star', hand.p[0], hand.p[1], hand.p[2], 0, 0, 0, 1.6, 1.2, 0.45, 0.8, 0.16);
        stamp(M.wave, x, z, 1.7, 0.3, 1.5, 1.05, 0.35, 0.8);
      }
      if (ch.el === 'volt' && Math.random() < (4 + 14 * u) * dt) crackle(hand.p[0], hand.p[1], hand.p[2], 1, 0.35 + 0.3 * u);
      H.chargeEl = ch.el;
      H.chargeT = t;
    } else if (H.chargeT > 0) {
      if (H.chargeT >= 0.12 && H.chargeT < 2.36) {
        // 放つ
        const c = ELEM[H.chargeEl];
        const k = 0.6 + 0.6 * clamp(H.chargeT, 0, 1);
        const hx = hand.p[0] + Math.cos(p.facing) * 0.2;
        const hz = hand.p[2] + Math.sin(p.facing) * 0.2;
        emit('pop', hx, hand.p[1], hz, 0, 0, 0, c[0], c[1], c[2], 1.5 * k, 0.2);
        emit('star', hx, hand.p[1], hz, 0, 0, 0, c[0] * 0.6 + 0.6, c[1] * 0.6 + 0.6, c[2] * 0.6 + 0.6, 0.85 * k, 0.14);
        sparks(hx, hand.p[1], hz, Math.cos(p.facing) * 0.7, 0.2, Math.sin(p.facing) * 0.7, 10, 5, 0.6, c[0], c[1], c[2]);
        lamp(hx, hand.p[1], hz, c[0] * 2, c[1] * 2, c[2] * 2, 6, 0.3);
      } else if (H.chargeT >= 2.36) spray('smoke', hand.p[0], hand.p[1], hand.p[2], 4, 0.6, 0.6, 0.25, 0.25, 0.27, 0.4, 0.7);
      H.chargeT = 0;
    }
  };

  // --- 強化・呪い・毒 ---
  const auras = (p, r, x, y, z, g, dt) => {
    const has = id => {
      for (const b of p.buffs) if (b.id === id) return b;
      return null;
    };
    const chance = per => Math.random() < per * dt * fx.scale;
    const at = (d, h) => {
      const a = Math.random() * TAU;
      hx = x + Math.cos(a) * d;
      hz = z + Math.sin(a) * d;
      hy = y + h;
    };
    let hx = 0;
    let hy = 0;
    let hz = 0;
    if (p.buffs.length) {
      const sh = has('terra_shield');
      if (sh) {
        const left = sh.t !== undefined ? clamp(sh.t * 2, 0, 1) : 1;
        for (let i = 0; i < 5; i++) {
          const a = fx.time * 1.9 + (i * TAU) / 5;
          const o = 0.82 + 0.05 * Math.sin(fx.time * 3 + i * 2);
          spinQ(Q, 0.5, 0.7, 0.51, a * 1.3 + i);
          const s = (0.095 + 0.025 * (i % 2)) * left;
          solid(0, x + Math.cos(a) * o, y + 0.85 + 0.22 * Math.sin(fx.time * 2.3 + i * 1.7), z + Math.sin(a) * o, Q, s, s * 0.85, s * 1.1, 0.19, 0.155, 0.12, 0.16, 0.085, 0.02, 0.08, i);
        }
        if (chance(7)) {
          at(0.8, 0.6);
          emit('dust', hx, hy, hz, 0, -0.2, 0, 0.42, 0.33, 0.23, 0.26, 0.6, 0, 0.6);
        }
      }
      if (has('bloodgear')) {
        if (chance(26)) {
          at(0.25, rnd(0.3, 1.5));
          emit('ember', hx, hy, hz, 0, rnd(0.6, 1.6), 0, 1.6, 0.2, 0.1, rnd(0.04, 0.08), rnd(0.4, 0.8));
        }
        if (chance(9)) {
          at(0.2, rnd(0.4, 1.4));
          emit('shade', hx, hy, hz, 0, 0.8, 0, 0.16, 0.012, 0.01, 0.4, 0.6, 0, 0.5);
        }
      }
      if (has('setsuna') && chance(18)) {
        at(0.6, rnd(0.2, 1.6));
        emit('mote', hx, hy, hz, 0, 0, 0, 0.5, 0.95, 1.6, rnd(0.04, 0.08), 0.8);
      }
      if (has('antigrav')) {
        mark(M.circle, x, g, z, 0.95, 0.3 + 0.08 * Math.sin(fx.time * 3), 0.55, fx.time * 0.8, 0.75, 0.5, 1.5, 0);
        if (chance(12)) {
          at(rnd(0.3, 0.8), 0.02);
          emit('mote', hx, g + 0.05, hz, 0, rnd(0.8, 1.6), 0, 0.85, 0.55, 1.6, 0.05, 0.9);
        }
      }
      if (has('oboro') && chance(16)) {
        at(0.35, rnd(0.3, 1.5));
        emit('haze', hx, hy, hz, 0, 0.2, 0, 0.32, 0.5, 0.85, 0.55, 0.7, 0, 0.8);
      }
      if (has('shirogane') && chance(18)) emit('sparkle', hand.p[0] + rnd(-0.15, 0.15), hand.p[1] + rnd(-0.15, 0.15), hand.p[2] + rnd(-0.15, 0.15), 0, 0.2, 0, 1.2, 1.2, 1.5, rnd(0.08, 0.16), 0.5);
      for (const b of p.buffs) if (b.id.startsWith('gen') && chance(8)) {
        at(0.35, rnd(0.2, 1.4));
        emit('mote', hx, hy, hz, 0, 0.7, 0, 0.8, 0.6, 1.5, 0.06, 0.8);
      }
    }
    if (p.stealthT > 0 && chance(6)) {
      at(0.45, rnd(0.05, 0.3)); // 足もとだけ。体は隠さない
      emit('haze', hx, hy, hz, 0, 0.05, 0, 0.45, 0.6, 0.75, 0.32, 0.6, 0, 0.4);
    }
    const st = p.statusEf;
    if (st.poison && chance(10)) {
      at(0.25, rnd(0.5, 1.5));
      emit('bubble', hx, hy, hz, 0, 0.3, 0, 0.35, 0.8, 0.12, rnd(0.04, 0.08), 0.8);
    }
    if (st.mud && chance(9)) {
      at(0.25, 0.3);
      emit('drop', hx, hy, hz, 0, 0.4, 0, 0.1, 0.075, 0.045, 0.04, 0.5);
    }
    if (st.bind) {
      // 拘束の蔦: 足もとで輪になって締める
      for (let i = 0; i < 20; i++) {
        const v = i / 20;
        const a = v * 15.7 + 0.12 * Math.sin(fx.time * 3 + i);
        const rr = 0.36 - 0.12 * v;
        aimQ(Q, -Math.sin(a), 0.16 + 0.5 * (i % 4 === 0), Math.cos(a));
        solid(1, x + Math.cos(a) * rr, g + 0.04 + v * 0.8, z + Math.sin(a) * rr, Q, 0.05 - 0.018 * v, 0.34 - 0.08 * v, 0.05 - 0.018 * v, 0.085, 0.13, 0.045, 0.01, 0.06, 0.012, 0.15, i);
      }
    }
    // 呪い: 黒い火が体のまわりを巡る
    const lv = p.curse ? p.curse.level : 0;
    for (let i = 0; i < Math.min(lv, 3); i++) {
      const a = fx.time * 1.5 + (i * TAU) / Math.min(lv, 3);
      const ox = x + Math.cos(a) * 0.62;
      const oz = z + Math.sin(a) * 0.62;
      const oy = y + 1.05 + 0.25 * Math.sin(fx.time * 1.9 + i * 2);
      glow(0, ox, oy, oz, 0.2, 0, 0.6, 0.18, 1.3, 0.9);
      if (chance(16)) emit('shade', ox, oy, oz, 0, 0.35, 0, 0.03, 0.01, 0.06, 0.22, 0.5, 0, 0.9);
    }
  };

  // ======== 写し身: 主人公と同じ体を、青く透かして立たせる ========
  const D = (X.actorDefs = X.actorDefs || { enemy: {}, npc: {} });
  if (!D.decoy)
    D.decoy = {
      model: 'hero',
      height: 1.74,
      foot: 0.42,
      hit: false,
      yaw: e => {
        if (e._yaw === undefined) e._yaw = PI / 2 - (G.player ? G.player.facing : 0);
        return e._yaw;
      },
      setup(I) {
        I.setPalette({ coat: 0x3b6ea5, coat2: 0x274c78, leather: 0x46688c, metal: 0xa8d4f0, scarf: 0x7ab8e0, trim: 0x9cd0f0, shirt: 0xb8d8f0, trousers: 0x2c4566 });
        I.fade = 0;
      },
      update(I, e, s, dt) {
        I.anim.idle = 'ready';
        I.fade = 0.62 * clamp(e.t * 5, 0, 1) * clamp((4 - e.t) * 3, 0, 1);
        const q = 0.75 + 0.25 * Math.sin(e.t * 6);
        I.glow[0] = 0.25 * q;
        I.glow[1] = 0.6 * q;
        I.glow[2] = 1.1 * q;
        I.glow[3] = 0.12;
        if (Math.random() < 9 * dt && fx.on) emit('mote', e.x / T + rnd(-0.3, 0.3), W.standAt(e.x / T, e.y / T) + rnd(0.1, 1.5), e.y / T + rnd(-0.3, 0.3), 0, 0.4, 0, 0.45, 0.9, 1.5, 0.06, 0.9);
      },
    };

  // ======== 毎コマ ========
  fx.subs.push((dt, real) => {
    wall += real;
    fx.scale = X.quality.level === 2 ? 1 : X.quality.level === 1 ? 0.7 : 0.42;
    const p = G.player;
    if (!p || !G.world.zone) return;
    if (!p.dead) hero(p, dt);
    target(dt);
    for (const e of G.world.entities) {
      if (e.dead) continue;
      if (e.kind === 'enemy') enemy(e, dt);
      else if (e.kind === 'fx') drawArea(e, dt);
      else if (e.kind === 'hazard') drawPool(e, dt);
    }
    drawShots(dt);
    gusts.draw(dt);
    drawPillar(dt);
  });
  X.layer({
    name: 'fx-game',
    order: 71,
    enter() {
      for (const s of shots) s.e = null;
      gusts.D.fill(0);
      for (const b of bands) b.n = 0;
      H.trailN = 0;
      H.chargeT = 0;
      pillar.t = 9;
      landColors();
    },
    claims(e) {
      if (!fx.on) return false;
      if (e.kind === 'proj' || e.kind === 'eproj') return !!known.get(e);
      if (e.kind === 'hazard') return true;
      if (e.kind === 'fx') return areaOf(e).type > 0;
      return false;
    },
  });
  // 担当どうしで使い回せる部品
  Object.assign(fx, { scale: 1, explode, quake, splash, dustRing, puff, sparks, spray, heal, crackle, skyBolt, cutGrass, crescent, footing, strike });
})();
