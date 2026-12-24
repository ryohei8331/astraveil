'use strict';
// ボス登場カットイン: レターボックス+特大ポートレート+名前の劇的演出(非ブロッキング)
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

  const draw = (ctx, w, h) => {
    if (!S) return;
    const def = S.def, t = S.t, p = t / S.dur;
    // イーズ: 0→0.12 入場、0.85→1.0 退場
    const inA = G.U.clamp(t / 0.35, 0, 1);
    const outA = G.U.clamp((S.dur - t) / 0.4, 0, 1);
    const a = Math.min(inA, outA);
    const uni = def.unique;

    // レターボックス(上下の黒帯)
    const barH = h * 0.17 * a;
    ctx.fillStyle = 'rgba(6,6,12,.92)';
    ctx.fillRect(0, 0, w, barH);
    ctx.fillRect(0, h - barH, w, barH);
    // 帯の縁の光ライン
    ctx.fillStyle = uni ? 'rgba(201,160,255,.8)' : 'rgba(255,120,120,.8)';
    ctx.fillRect(0, barH - 2, w, 2); ctx.fillRect(0, h - barH, w, 2);

    // 中央の帯(ポートレート台)
    const bandY = h * 0.5;
    const bandH = 150 * a;
    const bandGrad = ctx.createLinearGradient(0, bandY - bandH / 2, 0, bandY + bandH / 2);
    bandGrad.addColorStop(0, 'rgba(8,8,16,0)');
    bandGrad.addColorStop(0.5, uni ? 'rgba(28,12,44,.82)' : 'rgba(34,10,14,.82)');
    bandGrad.addColorStop(1, 'rgba(8,8,16,0)');
    ctx.globalAlpha = a; ctx.fillStyle = bandGrad;
    ctx.fillRect(0, bandY - bandH / 2, w, bandH);
    ctx.globalAlpha = 1;

    // ポートレート(左からスライドイン)
    const px = w * 0.24 - (1 - inA) * 80;
    ctx.globalAlpha = a;
    portrait(ctx, px, bandY, 58, def, t);
    ctx.globalAlpha = 1;

    // 斬撃状の閃光ライン
    if (t < 0.5) {
      const fa = 1 - t / 0.5;
      ctx.strokeStyle = `rgba(255,255,255,${fa})`; ctx.lineWidth = 3 * fa;
      ctx.beginPath(); ctx.moveTo(0, bandY - 60); ctx.lineTo(w, bandY + 40); ctx.stroke();
    }

    // 名前・称号
    ctx.textAlign = 'left';
    const tx = w * 0.36 + (1 - inA) * 40;
    ctx.globalAlpha = a;
    if (def.title) {
      ctx.fillStyle = uni ? '#c9a0ff' : '#ff9d9d';
      ctx.font = 'bold 15px "Hiragino Kaku Gothic ProN", sans-serif';
      ctx.fillText(def.title === '七凶星' ? '── 七 凶 星 ──' : def.title, tx, bandY - 18);
    }
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.min(46, Math.max(26, w * 0.052), (w - w * 0.36 - 14) / def.name.length)}px "Hiragino Mincho ProN", serif`; // 長い名前も画面に収める
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    ctx.strokeText(def.name, tx, bandY + 20);
    const ng = ctx.createLinearGradient(tx, bandY, tx + 300, bandY);
    ng.addColorStop(0, '#fff'); ng.addColorStop(1, uni ? '#c9a0ff' : '#ff9d9d');
    ctx.fillStyle = ng;
    ctx.fillText(def.name, tx, bandY + 20);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  };

  return { show, update, draw, get active() { return !!S; } };
})();
