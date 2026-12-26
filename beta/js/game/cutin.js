'use strict';
// ボスの名乗り: 出会った時に名前を大きく出す(遊びは止めない)
G.cutin = (() => {
  let S = null; // {def, t, dur}
  const DUR = 3.2;

  const show = def => {
    if (!def) return;
    S = { def, t: 0, dur: DUR };
    G.fx.flash(def.unique ? '#c9a0ff' : '#ffd0d0', 0.5);
    G.fx.shake(6);
    G.audio.sfx(def.unique ? 'howl' : 'roar');
  };

  const update = dt => { if (S) { S.t += dt; if (S.t >= S.dur) S = null; } };

  // ボスの巨大ポートレート(種別ごとに手続き描画)
  const portrait = (ctx, cx, cy, R, def, t) => {
    ctx.save();
    ctx.translate(cx, cy);
    // 背後の禍々しいオーラ
    ctx.globalCompositeOperation = 'lighter';
    const ag = ctx.createRadialGradient(0, 0, R * 0.3, 0, 0, R * 1.6);
    ag.addColorStop(0, def.unique ? 'rgba(160,80,220,.5)' : 'rgba(200,60,60,.45)');
    ag.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = ag;
    ctx.beginPath(); ctx.arc(0, 0, R * 1.6, 0, 7); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    // 戦場と同じ姿を大きく描く(登場演出と本体の見た目を一致させる)
    if (def.shape === 'mirror') { // 無貌のカガミ: プレイヤーの写し身
      ctx.translate(0, R * 1.05); ctx.scale(R / 17, R / 17);
      const look = G.Sprite.playerLook(G.player);
      G.Sprite.humanoid(ctx, { x: 0, y: 0, t, facing: 0.6, body: '#6a7490', skin: '#d8dce8', hair: '#8a94b8', hairStyle: 2, armor: look.armor, weapon: look.weapon });
    } else {
      const e = { def, defId: def.id, r: R * 0.52, x: 0, y: 0, facing: 0.35, aggro: true, state: 'idle', spawnT: t, trail: [] };
      if (def.shape === 'snake') for (let i = 0; i < 26; i++) e.trail.push({ x: -Math.sin(i * 0.3 + t) * R * (0.35 + i * 0.02) - i * R * 0.03, y: i * R * 0.035 });
      ctx.translate(0, R * 0.5);
      G.Enemy.paintShape(ctx, e);
    }
    ctx.restore();
  };

  // 名乗り: 名前が左の字から順に浮かび、下の線が真ん中から伸びる。操作ボタンは隠さない
  const NAME_Y = { tall: 0.60, wide: 0.70 };
  const draw = (ctx, w, h) => {
    if (!S) return;
    const T = G.Theme, def = S.def, t = S.t;
    const a = Math.min(G.U.clamp(t / 0.3, 0, 1), G.U.clamp((S.dur - t) / 0.5, 0, 1));
    const hue = def.unique ? '#d3b4ff' : '#ff9a80', wide = w > h;
    // 3Dではカメラが本物のボスを映すので、肖像は出さない
    const live = !!(G.gfx && G.gfx.scene && G.gfx.scene.active());
    ctx.save();
    // 上下をゆるく暗くして、目を真ん中へ寄せる
    const shade = (y0, y1, k) => {
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, `rgba(4,6,14,${k})`); g.addColorStop(1, 'rgba(4,6,14,0)');
      ctx.fillStyle = g; ctx.fillRect(0, Math.min(y0, y1), w, Math.abs(y1 - y0));
    };
    ctx.globalAlpha = a;
    shade(0, h * 0.26, 0.7); shade(h, h * 0.76, 0.42);
    // 名前の大きさ: 字間も入れて画面に収める
    const n = [...def.name].length, room = Math.min(w - 48, wide ? 460 : 560);
    const size = Math.min(wide ? 34 : 38, room / (n * 1.13)), gap = size * 0.13 * (1.5 - 0.5 * T.ease(t / 1.4));
    const cx = w / 2, y = h * (wide ? NAME_Y.wide : NAME_Y.tall), tw = n * size + (n - 1) * gap;
    // 字の後ろだけを暗くする
    ctx.save(); ctx.translate(cx, y - size * 0.35); ctx.scale(1, 0.3);
    const R = Math.max(150, tw * 0.72), g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
    g.addColorStop(0, 'rgba(6,8,18,.78)'); g.addColorStop(0.6, 'rgba(6,8,18,.45)'); g.addColorStop(1, 'rgba(6,8,18,0)');
    ctx.fillStyle = g; ctx.fillRect(-R, -R, R * 2, R * 2); ctx.restore();
    if (!live) portrait(ctx, cx, y - size - 92, 50, def, t);
    // 肩書き
    ctx.globalAlpha = a * T.ease((t - 0.1) / 0.3);
    if (def.title) T.text(ctx, def.title, cx, y - size - 6, { size: 13, weight: 'bold', align: 'center', color: hue, spacing: 5 });
    // 名前: 1字ずつ
    [...def.name].forEach((c, i) => {
      const k = T.ease((t - 0.18 - i * 0.05) / 0.35);
      if (k <= 0) return;
      ctx.globalAlpha = a * k;
      T.text(ctx, c, cx - tw / 2 + i * (size + gap) + size / 2, y + (1 - k) * 9, { size, weight: 'bold', face: 'mincho', align: 'center', color: '#fff6e2' });
    });
    // 線とひし形
    const L = (tw / 2 + 22) * T.ease((t - 0.2) / 0.6), ly = y + size * 0.42;
    ctx.globalAlpha = a;
    if (L > 0) {
      const lg = ctx.createLinearGradient(cx - L, 0, cx + L, 0);
      lg.addColorStop(0, 'rgba(232,196,106,0)'); lg.addColorStop(0.5, hue); lg.addColorStop(1, 'rgba(232,196,106,0)');
      ctx.fillStyle = lg; ctx.fillRect(cx - L, ly, L * 2, 1.5);
      ctx.translate(cx, ly + 0.75); ctx.rotate(Math.PI / 4); ctx.fillStyle = hue; ctx.fillRect(-3.5, -3.5, 7, 7);
    }
    ctx.restore();
  };

  return { show, update, draw, get active() { return !!S; } };
})();
