'use strict';
// 場所の支度を待つ間の画面: 場所の名、伝承の一文か旅の心得、本当に進む細い線。
// 支度がすぐ済む時は出さない(ただの短い暗転になる)。
G.Loading = (() => {
  const T = G.Theme, C = T.C;
  const S = { k: 0, a: 0, wait: 0, hold: 0, quick: false, tip: null, zone: '', from: 0, t: 0, asTip: false, greet: 0 };
  const GREET = ['ワールドサーバーに接続中', 'アバターを構築中']; // はじめて入る時の言葉
  const LATE = 0.3; // これより短い支度では、何も出さない(秒)

  // 旅の心得を1つ選ぶ。Lv5までは、すぐ役に立つことだけ
  const tip = (lv = G.player ? G.player.level : 1) => { const f = G.DATA.flavor; return f ? G.U.choice(lv < 5 ? f.startTips : f.loadingTips) : null; };

  // o: { a: 濃さ, zone, k: 0..1, tip, note }
  const paint = (ctx, w, h, o) => {
    if (o.a <= 0) return;
    const A0 = ctx.globalAlpha, lore = (G.DATA.lore && G.DATA.lore[o.zone]) || ['', (G.DATA.zones[o.zone] || {}).name || '', ''], wide = w > h, cx = w / 2, si = G.input.safe();
    ctx.globalAlpha = A0 * o.a;
    ctx.fillStyle = G.Sprite.memoGrad(`load${w}x${h}`, () => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0a1020'); g.addColorStop(0.55, '#121c33'); g.addColorStop(1, '#0a0f1c'); return g; });
    ctx.fillRect(0, 0, w, h);
    const y = h * (wide ? 0.43 : 0.4), R = Math.min(w, h) * (wide ? 0.34 : 0.37);
    // 題字の後ろに、割れた大環がごくゆっくり回る
    ctx.save(); ctx.translate(cx, y - 8); ctx.rotate(S.t * 0.045);
    for (const [r, lw, c] of [[R, 1.5, 'rgba(232,196,106,.30)'], [R - 7, 0.8, 'rgba(232,196,106,.16)']]) for (const [a, b] of [[0.2, 1.9], [2.05, 3.9], [4.2, 5.95]]) { ctx.beginPath(); ctx.arc(0, 0, r, a, b); ctx.lineWidth = lw; ctx.strokeStyle = c; ctx.stroke(); }
    ctx.fillStyle = 'rgba(232,196,106,.5)';
    for (const [a, r, s] of [[1.97, 0, 2.2], [4.02, 4, 2.6], [4.1, -5, 1.6], [6.08, 2, 1.8]]) { const x = Math.cos(a) * (R + r), q = Math.sin(a) * (R + r); ctx.beginPath(); ctx.moveTo(x, q - s * 1.5); ctx.lineTo(x + s, q); ctx.lineTo(x, q + s * 1.5); ctx.lineTo(x - s, q); ctx.fill(); }
    ctx.restore();
    if (lore[0]) T.text(ctx, lore[0], cx, y - 34, { size: 12, weight: 'bold', align: 'center', spacing: 4, color: C.gold, shadow: 0 });
    let size = 32; while (size > 18 && T.spaced(ctx, lore[1], T.font(size, 'bold', 'mincho'), 6) > w - 50) size--;
    T.text(ctx, lore[1], cx, y + 6, { size, weight: 'bold', face: 'mincho', align: 'center', spacing: 6, shadow: 0 });
    // 進み具合
    const lw = Math.min(260, w * 0.62), k = G.U.clamp(o.k, 0, 1), ly = y + 34;
    ctx.fillStyle = 'rgba(244,239,226,.14)'; ctx.fillRect(cx - lw / 2, ly, lw, 1.5);
    ctx.fillStyle = C.gold; ctx.fillRect(cx - lw / 2, ly - 0.25, lw * k, 2);
    ctx.beginPath(); ctx.arc(cx - lw / 2 + lw * k, ly + 0.75, 3, 0, 7); ctx.fillStyle = '#fff3d0'; ctx.fill();
    if (o.note) T.text(ctx, o.note, cx, ly + 24, { size: 11, align: 'center', color: C.dim, shadow: 0 });
    // 下に一文
    const line = o.tip || lore[2];
    if (line) {
      const mw = Math.min(w - 56, 400), F = T.font(13);
      ctx.font = F;
      const ls = G.ui.wrapLines(ctx, T.plain(line), mw).slice(0, 3);
      let ty = h - Math.max(si.bottom, 10) - (wide ? 26 : h * 0.12) - (ls.length - 1) * 21;
      if (o.tip) T.text(ctx, '旅の心得', cx, ty - 23, { size: 11, weight: 'bold', align: 'center', spacing: 3, color: C.teal, shadow: 0 });
      for (const l of ls) { T.text(ctx, l, cx, ty, { size: 13, align: 'center', color: '#d9d5c8', shadow: 0 }); ty += 21; }
    }
    ctx.globalAlpha = A0;
  };

  // この土地の主の名と、ふだんの書体に無い記号を、幕の裏で一度測っておく。初めて使う字は、代わりの書体を探すのに 0.1 秒ほど止まる
  let read = '';
  const letters = ctx => {
    const z = G.world.zone;
    if (!z || read === G.world.zoneId) return;
    read = G.world.zoneId;
    const f0 = ctx.font;
    for (const f of [T.font(11), T.font(12, 'bold'), T.font(16, 'bold')]) { ctx.font = f; ctx.measureText('第0♛♪♫★☆→'); }
    for (const s of z.spawns || []) {
      const d = G.DATA.enemies[s.enemy];
      if (!d || !(d.boss || d.title)) continue;
      for (const f of [`600 36px ${G.Boss ? G.Boss.face : 'serif'}`, T.font(34, 'bold', 'mincho'), T.font(13, 'bold')]) { ctx.font = f; ctx.measureText(d.name + (d.title || '')); }
    }
    ctx.font = f0;
  };

  // 接続の演出から引き継ぐ
  const hand = (k, tip, greet = 0) => { S.from = S.k = k; S.a = 1; S.wait = 9; S.hold = 0.5; S.tip = tip; S.zone = 'alba_town'; S.greet = greet; };
  // 題字から記録の続きへ。支度が長いと分かっているので、待たずに出す
  const soon = () => { S.quick = true; };
  // 遊んでいる間、毎コマ。支度中なら幕の上に描く
  const draw = (ctx, w, h, dt) => {
    const work = !!(G.R3D && G.R3D.busy);
    const mine = G.game.modeStack[0] !== 'title' && G.game.mode !== 'ending'; // 題字と終章は、自分の幕を持つ
    if (work) S.hold = 0;
    const busy = (work && mine) || S.hold > 0;
    S.hold = Math.max(0, S.hold - dt); // 引き継いだ直後、支度が始まるまでの一瞬
    S.t += dt;
    S.greet -= dt;
    if (busy) {
      if (S.wait === 0 || S.zone !== G.world.zoneId) {
        S.zone = G.world.zoneId;
        if (S.wait === 0) { S.k = S.from = 0; S.asTip = !S.asTip; S.tip = S.asTip ? tip() : null; } // 伝承と心得を交互に
      }
      S.wait += dt;
      if (S.a > 0.9 || S.wait > 0.5) letters(ctx);
      const p = (G.gfx && G.gfx.scene && G.gfx.scene.progress) || 0;
      S.k = Math.max(S.k, Math.min(S.k + dt * 1.6, S.from + (1 - S.from) * p)); // 戻らず、跳ばず
      if (S.wait > LATE || S.quick) S.a = Math.min(1, S.a + dt / 0.2);
    } else {
      S.wait = 0; S.from = 0; S.quick = false;
      if (S.a > 0) S.k = Math.min(1, S.k + dt * 3);
      S.a = Math.max(0, S.a - dt / 0.35);
    }
    if (S.a > 0) paint(ctx, w, h, { a: T.ease(S.a), zone: S.zone, k: S.k, tip: S.tip, note: S.greet > 0.5 ? GREET[0] : S.greet > 0 ? GREET[1] : S.wait > 8 && S.wait < 90 ? '初めての支度には、少し時間がかかります' : '' });
  };
  return { paint, draw, hand, soon, tip, GREET, get shown() { return S.a; } };
})();
