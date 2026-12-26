'use strict';
// 終章: 終末のアーカイヴが閉じたあと、歩いてきた土地を順に映して旅を振り返る。最後はアルバの街の朝に戻り、そのまま続きを遊べる。
// 途中で閉じても旗 ending_due が残るので、次に開いた時に頭から見られる。もう一度見るときはアーカイヴ層の書架から。
G.Ending = (() => {
  const T = 1.6; // 1マス(m)
  // 1場面: 土地・主人公の立ち位置(マス)・向き(度: 0東 90南)・時刻(0..1)・カメラの出発点と到着点(主人公から m: 横x, 高さ, 縦z)・見る先
  const SHOTS = [
    { zone: 'alba_field', at: [7, 13], face: 0, f: 0.262, from: [-5.2, 1.5, 2.2], to: [-3.4, 2.6, 0.8], look: [5, 1.5, -0.6], text: ['はじまりは、木の剣と、黒パンが三つ。'] },
    { zone: 'crystal_cliff', at: [28, 23], face: 205, f: 0.42, from: [5.6, 1.3, 1.6], to: [5.0, 2.0, 2.2], look: [-2.7, 1.2, -2.2], text: ['眠る水晶を起こさぬように、', '息をひそめて歩いた道。'] },
    { zone: 'lunaria', at: [9, 12], face: -71, f: 0.9, moon: true, from: [-1.0, 0.9, 4.4], to: [-2.4, 1.3, 5.4], look: [2.4, 2.9, -6], text: ['満ちた月の庭で、', '刃を置くことを知った。'] },
    { zone: 'tenkan_peak', at: [14, 19], face: -90, f: 0.36, from: [3.4, 3.6, 5.4], to: [-1.6, 2.2, 5.8], look: [0, 1.8, -5], text: ['空にいちばん近い場所で、', '竜に、選んだわけを問われた。'] },
    { zone: 'quinsia', at: [21, 14], face: -120, f: 0.735, from: [0.8, 1.4, 4.6], to: [2.4, 2.6, 4.6], look: [-3.4, 1.6, -5], text: ['海の底の声を聴いて、', 'また、陸へ帰ってきた。'] },
    { zone: 'alba_town', at: [12, 13], face: -90, f: 0.3, from: [0.6, 1.5, 4.2], to: [0.4, 3.3, 7.6], look: [0, 1.7, -5], end: true, text: ['そして、いつもの朝が来る。'] },
  ];
  const IN = 1.1, OUT = 0.8, HOLD = 6.2, DARK = 1.1;
  let S = null; // { i, phase: 'dark'|'show'|'out', t, k(幕の濃さ), t0(元の時刻) }
  const ready = () => !(G.R3D && G.R3D.busy);
  const C = () => G.gfx && G.gfx.camera;
  const setTime = (day, f) => { G.time.S.day = day; G.time.S.t = (day - 1) * G.time.DAY_LEN + G.time.DAY_LEN * f; };

  const place = s => {
    let day = S.day;
    if (s.moon) while ((((day - 1) % 8) + 8) % 8 !== 4) day++;
    setTime(day, s.f);
    G.world.load(s.zone, s.at[0], s.at[1]);
    G.world.S.spawnRecs.length = 0; // 振り返りの間は、誰も襲ってこない
    if (G.weather && G.weather.set) G.weather.set('clear', true);
    const p = G.player;
    p.facing = s.face * Math.PI / 180; p.vx = p.vy = 0;
    G.game.timers.length = 0; // 土地に入った時の知らせは鳴らさない
  };
  const start = () => {
    if (S) return;
    S = { i: -1, phase: 'out', t: 0, k: 0, day: G.time.S.day + 1, clock: 0 };
    G.input.releaseAll();
    G.game.pushMode('ending');
  };
  // 最後の札が出たら、見届けたことを記録する(札の上で閉じても、頭からにはならない)
  const settle = () => {
    delete G.quests.flags.ending_due;
    G.quests.flags.ending_seen = true;
    G.game.respawnPoint = { zone: 'alba_town', tx: 12, ty: 14 };
    G.game.autosave();
  };
  const finish = () => {
    S = null;
    if (C()) C().override = null;
    settle();
    G.game.popMode('ending');
    // 出した敵のいない土地のままにしない
    G.world.load('alba_town', 12, 13);
    G.player.facing = -Math.PI / 2;
    G.game.autosave();
  };
  // 次の場面へ
  const turn = () => {
    S.i++; S.phase = 'dark'; S.t = 0; S.k = 1;
    place(SHOTS[S.i]);
  };
  const leave = () => { if (S.phase === 'show') { S.phase = 'out'; S.t = 0; } };
  const last = () => S && S.i === SHOTS.length - 1;
  // 指でもキーでも: 出てすぐの一押しは受け流し、あとは次の場面へ
  const tap = () => {
    if (!S || S.phase !== 'show' || S.t < 1.4) return;
    if (last() && S.t < 4) { S.t = 4; return; }
    G.audio.sfx('ui');
    leave();
  };

  const e3 = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const aim = () => {
    const c = C();
    if (!c || !S || S.i < 0 || !(G.R3D && G.R3D.active() && G.R3D.full)) return;
    const s = SHOTS[S.i], W = G.gfx.world, p = G.player, x = p.x / 20, z = p.y / 20;
    const y = W.standAt ? W.standAt(x, z) : 0, span = s.end ? 14 : HOLD + IN;
    const k = e3(S.phase === 'dark' ? 0 : S.clock / span);
    const wide = c.aspect > 1 ? 1 : 1.12; // 縦画面では少し引く
    const pos = [0, 1, 2].map(i => s.from[i] + (s.to[i] - s.from[i]) * k);
    pos[0] = pos[0] * wide + x; pos[2] = pos[2] * wide + z; pos[1] += y;
    pos[1] = Math.max(pos[1], W.anyHeight(pos[0], pos[2]) + 0.6);
    c.override = { pos, target: [x + s.look[0], y + s.look[1], z + s.look[2]] };
  };

  const update = dt => {
    if (!S) return;
    S.t += dt;
    if (['interact', 'attack', 'menu'].some(a => G.input.pressed(a))) tap();
    if (S.phase === 'out') {
      S.k = Math.min(1, S.k + dt / OUT);
      S.clock += dt;
      if (S.k >= 1) { if (last()) { finish(); return; } turn(); }
    } else if (S.phase === 'dark') {
      S.clock = 0;
      if (!ready()) S.t = Math.min(S.t, DARK - 0.7); // 景色の支度ができてから言葉を出す。真っ暗な中に字だけを待たせない
      if (S.t >= DARK) { S.phase = 'show'; S.t = 0; }
    } else {
      S.k = Math.max(0, S.k - dt / IN);
      S.clock += dt;
      if (last() && S.t > 3.2 && G.quests.flags.ending_due) settle();
      if (!last() && S.t > HOLD) leave();
    }
    aim();
    if (S && ready()) { G.world.update(dt); G.fx.ambientUpdate(dt); }
  };

  // アーカイヴを倒した知らせを読み終えて、ひと息ついたら始まる
  let calm = 0;
  const watch = dt => {
    if (!G.quests.flags.ending_due || S) { calm = 0; return; }
    calm = G.game.mode === 'play' && !G.ui.worldChangeWaiting && !(G.Boss && G.Boss.scene) && G.game.fadeDir === 0 && G.player && !G.player.dead && ready() ? calm + dt : 0;
    if (calm > 1.8) { calm = 0; start(); }
  };

  const hours = sec => { const m = Math.floor(sec / 60); return m >= 60 ? `${Math.floor(m / 60)}時間${m % 60}分` : `${m}分`; };
  const stats = () => {
    const p = G.player, f = G.quests.flags, Z = Object.keys(G.DATA.zones);
    const rows = [['開拓者', `${p.name}  Lv.${p.level}`], ['旅した時間', hours(p.playT || 0)], ['歩いた土地', `${Z.filter(z => f['visited_' + z]).length} / ${Z.length}`], ['討った魔物', `${G.U.fmt(p.kills || 0)}体`], ['倒れた数', `${p.deaths || 0}回`]];
    const pets = G.Pet ? G.Pet.active.map(i => (G.Pet.list[i] || {}).nick).filter(Boolean) : [];
    if (pets.length) rows.push(['連れ', pets.join('、')]);
    if (G.Social.clan) rows.push(['所属', G.Social.clan]);
    return rows;
  };

  const draw = (ctx, w, h) => {
    if (!S) return;
    const Th = G.Theme, s = SHOTS[Math.max(0, S.i)], wide = w > h;
    const top = Math.round(h * (wide ? 0.08 : 0.1)), bar = Math.round(h * (wide ? 0.23 : 0.2)); // 言葉は、下の黒い帯の中に置く(人や景色に重ねない)
    const open = Math.min(1, S.i < 0 ? S.k : 1);
    ctx.save();
    // 幕
    if (S.k > 0) { ctx.fillStyle = `rgba(5,7,13,${S.k})`; ctx.fillRect(0, 0, w, h); }
    ctx.fillStyle = 'rgb(5,7,13)'; ctx.fillRect(0, 0, w, top * open); ctx.fillRect(0, h - bar * open, w, bar * open);
    if (S.i >= 0) {
      const size = wide ? 19 : Math.min(21, Math.round(w / 19)), lh = size * (wide ? 1.45 : 1.7), y0 = h - bar * (wide ? 0.62 : 0.58) + (wide ? 9 : 0) - (s.text.length - 1) * lh / 2;
      const vis = S.phase === 'dark' ? Math.max(0, Math.min(1, (S.t - DARK + 0.7) / 0.7)) : S.phase === 'show' ? 1 : 1 - S.k;
      const gone = s.end ? Math.max(0, Math.min(1, (S.t - 2.6) / 1)) : 0; // 最後の場面は、言葉が題字に替わる
      const a = S.phase === 'show' && s.end ? vis * (1 - gone) : vis;
      if (a > 0.01) s.text.forEach((line, i) => Th.text(ctx, line, w / 2, y0 + i * lh, { size, face: 'mincho', weight: '600', color: Th.C.ivory, align: 'center', alpha: a, shadow: true }));
      if (s.end && S.phase !== 'dark') card(ctx, w, h, S.phase === 'show' ? Math.max(0, Math.min(1, (S.t - 3.2) / 1.2)) : 1 - S.k, wide, top, bar);
      else if (S.phase === 'show' && S.t > 2.2) Th.text(ctx, G.input.touchMode ? 'タップで次へ' : '決定で次へ', wide ? w - 24 : w / 2, h - (wide ? 16 : bar * 0.14), { size: 11, color: Th.C.dim, align: wide ? 'right' : 'center', alpha: Math.min(1, S.t - 2.2) * 0.8 });
    }
    ctx.restore();
  };
  // 終わりの札: 題字・旅の記録・続きへ
  const card = (ctx, w, h, a, wide, top, bar) => {
    if (a <= 0.01) return;
    const Th = G.Theme, rows = stats(), rh = wide ? 21 : 27, two = wide;
    const n = two ? Math.ceil(rows.length / 2) : rows.length, cw = Math.min(w - 40, two ? 560 : 330);
    const ch = (wide ? 104 : 150) + n * rh + (wide ? 58 : 92), x = (w - cw) / 2, y = Math.max(8, top + (h - top - bar - ch) / 2); // 上下の黒い帯のあいだの真ん中
    ctx.save(); ctx.globalAlpha = a;
    Th.panel(ctx, x, y, cw, ch, { r: 14 });
    Th.text(ctx, 'ASTRAVEIL', w / 2, y + (wide ? 40 : 54), { size: wide ? 26 : 30, weight: '700', face: 'mincho', color: Th.C.gold, align: 'center', spacing: 5 });
    Th.text(ctx, '七つの星を、すべて見届けた', w / 2, y + (wide ? 66 : 86), { size: 14, face: 'mincho', color: Th.C.ivory, align: 'center' });
    ctx.fillStyle = Th.C.line; ctx.fillRect(x + 24, y + (wide ? 80 : 106), cw - 48, 1);
    const y0 = y + (wide ? 102 : 134);
    rows.forEach(([k, v], i) => {
      const col = two ? Math.floor(i / n) : 0, bw = two ? (cw - 72) / 2 : cw - 48, bx = x + 24 + col * (bw + 24), by = y0 + (i % n) * rh;
      Th.text(ctx, k, bx, by, { size: 13, color: Th.C.dim });
      Th.text(ctx, v, bx + bw, by, { size: 13, weight: '600', color: Th.C.ivory, align: 'right', max: bw - 84 });
    });
    const by = y + ch - (wide ? 40 : 52);
    Th.text(ctx, 'この世界の続きは、あなたの自由だ。', w / 2, by, { size: 14, face: 'mincho', color: Th.C.ivory, align: 'center' });
    Th.text(ctx, G.input.touchMode ? 'タップで、朝の街へ' : '決定で、朝の街へ', w / 2, y + ch - (wide ? 16 : 22), { size: 12, color: Th.C.gold, align: 'center', alpha: 0.65 + 0.35 * Math.sin(S.clock * 2.4) });
    ctx.restore();
  };

  // 指のタップは、終章の間はすべてここへ
  const tapUI = G.ui.handleTap;
  G.ui.handleTap = (x, y) => S ? (tap(), true) : tapUI(x, y);

  const jump = i => { if (S) { S.i = i - 1; turn(); } }; // 試し見用
  return { start, update, watch, draw, tap, jump, SHOTS, get active() { return !!S; } };
})();
