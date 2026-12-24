'use strict';
// HUD・偽グローバルチャット・バナー・トースト・世界変化演出・タッチUI
G.ui = (() => {
  const S = {
    banners: [], toasts: [], chatLog: [], chatT: 6,
    worldChangeData: null, exFlash: 0, sosVisible: false,
    clickables: [], tutor: null, lagHp: null, prompt: null, worldChangeNext: [],
    hudRects: [], // 直前に描いたHUDの場所 [x,y,w,h]。名札と吹き出しがここを避ける
  };

  // ---- 段階式チュートリアル(実際に操作できたら次へ) ----
  const TUTOR_STEPS = [
    { key: 'move', text: '移動: WASD / 矢印キー', touch: '移動: 画面の左側をドラッグ', sub: 'まずは街を歩いてみよう' },
    { key: 'attack', text: '攻撃: J か 左クリック', touch: '攻撃: 赤いボタン', sub: '近くの敵へ自動で向き直る。連打で3段コンボ' },
    { key: 'dodge', text: '回避: K か Shift', touch: '回避: 水色のボタン', sub: '出始めは無敵。敵の攻撃に合わせると「見切り」' },
    { key: 'skill', text: 'スキル: 1 キー', touch: 'スキル: 画面下の丸いボタン', sub: 'まずは天狗跳び(大ジャンプ)を試そう' },
    { key: 'magic', text: '魔法: L 長押し → 離す', touch: '魔法: 紫のボタンを長押し → 離す', sub: 'リングが内側の輪に重なった瞬間がベスト' },
    { key: 'talk', text: '会話: E', touch: '会話: 近づいて金色のボタン', sub: '「!」の付いた受付ミレイユと話そう' },
    { key: 'menu', text: 'メニュー: M', touch: 'メニュー: 右上の ☰', sub: 'アイテム・装備・能力強化・セーブはここから' },
  ];
  const tutorStart = () => { S.tutor = { i: 0, moveAcc: 0 }; };
  const tutorNote = key => {
    if (!S.tutor || !G.player || G.player.tutorDone) return;
    const st = TUTOR_STEPS[S.tutor.i];
    if (!st || st.key !== key) return;
    S.tutor.i++;
    G.audio.sfx('quest');
    if (S.tutor.i >= TUTOR_STEPS.length) {
      G.player.tutorDone = true;
      S.tutor = null;
      banner('チュートリアル完了 — 開拓の全てはあなたの手に');
    }
  };
  const tutorMove = d => {
    if (!S.tutor) return;
    S.tutor.moveAcc += d;
    if (S.tutor.moveAcc > 130) tutorNote('move');
  };

  // ---- テキスト折返し ----
  const NO_HEAD = '、。,.)」』】!?!?ー…・';  // 行頭に置かない文字
  const wrapLines = (ctx, text, maxW) => {
    const out = []; let line = '';
    for (const ch of String(text)) {
      if (ch === '\n') { out.push(line); line = ''; continue; }
      if (line && ctx.measureText(line + ch).width > maxW && !NO_HEAD.includes(ch)) { out.push(line); line = ch; }
      else line += ch;
    }
    if (line || !out.length) out.push(line);
    return out;
  };
  const wrapText = (ctx, text, x, y, maxW, lh) => {
    const ls = wrapLines(ctx, text, maxW);
    ls.forEach((l, i) => ctx.fillText(l, x, y + i * lh));
    return y + ls.length * lh;
  };

  // ---- 通知系 ----
  const banner = text => S.banners.push({ text, t: 0, dur: 3, ex: false });
  const exBanner = text => { S.banners.push({ text, t: 0, dur: 5, ex: true }); S.exFlash = 1; G.audio.sfx('quest'); };
  const toast = text => { if (S.toasts.length > 4) S.toasts.shift(); S.toasts.push({ text, t: 0, dur: 3.2 }); };
  const chat = text => {
    S.chatLog.push({ text, t: 0 });
    if (S.chatLog.length > 6) S.chatLog.shift();
  };
  const worldChange = (title, lines) => {
    // 表示中にもう一つ起きたら、上書きせず順番に見せる
    if (S.worldChangeData && G.game.modeStack.includes('worldchange')) { S.worldChangeNext.push([title, lines]); return; }
    S.worldChangeData = { title, lines, t: 0 };
    G.game.pushMode('worldchange');
    G.audio.sfx('quest'); G.fx.shake(4);
  };
  const sosHint = () => { S.sosVisible = true; };

  // 画面のその位置に、いま話せる相手の体があるか
  const promptAt = (x, y) => {
    const m = S.prompt;
    return m && !m.e.dead && Math.abs(x - m.x) <= m.half && y >= m.top && y <= m.bottom ? m.e : null;
  };

  // ---- クリック(メニュー/オーバーレイ用) ----
  const beginClicks = () => { S.clickables = []; };
  const addClick = (x, y, w, h, fn) => S.clickables.push({ x, y, w, h, fn });
  const handleTap = (x, y) => {
    // 世界変化オーバーレイ: どこでもタップで閉じる
    // (とどめの連打で読む前に消えないよう、出てすぐのタップは受け流す)
    if (G.game.mode === 'worldchange') {
      if (!S.worldChangeData || S.worldChangeData.t > WC_HOLD) dismissWorldChange();
      return true;
    }
    if (G.game.mode === 'dialog') {
      if (G.dialog.handleTap && G.dialog.handleTap(x, y)) return true; // 選択肢が消費
      G.dialog.advance(); return true;
    }
    // 後に描いた(=上に見えている)ボタンを優先
    for (let i = S.clickables.length - 1; i >= 0; i--) {
      const c = S.clickables[i];
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) { c.fn(); return true; }
    }
    return ['menu', 'shop', 'board', 'title', 'dead', 'namein'].includes(G.game.mode);
  };
  const WC_HOLD = 1.2;
  const dismissWorldChange = () => {
    S.worldChangeData = null;
    G.game.popMode('worldchange');
    if (S.worldChangeNext.length) worldChange(...S.worldChangeNext.shift());
  };

  // ---- 更新 ----
  const update = dt => {
    const inMenu = ['menu', 'shop', 'board'].includes(G.game.mode); // 大見出しはメニューの裏に隠れるので、閉じてから見せる
    for (const arr of inMenu ? [S.toasts] : [S.banners, S.toasts]) {
      for (let i = arr.length - 1; i >= 0; i--) { arr[i].t += dt; if (arr[i].t > arr[i].dur) arr.splice(i, 1); }
    }
    for (const c of S.chatLog) c.t += dt;
    if (S.worldChangeData) S.worldChangeData.t += dt;
    if (S.exFlash > 0) S.exFlash -= dt * 0.5;
    if (G.player && G.player.hp / G.player.hpMax >= 0.2) S.sosVisible = false;
    // 偽グローバルチャット自動生成
    S.chatT -= dt;
    if (S.chatT <= 0 && G.DATA.flavor && G.game.mode === 'play') {
      S.chatT = G.U.rnd(5, 14);
      // 名声の噂・クラン内会話が混ざる(社会システム)
      const soc = G.Social && G.U.chance(0.35) ? G.Social.tickerLine() : null;
      if (soc) chat(soc);
      else {
        const fl = G.DATA.flavor;
        const name = G.U.choice(fl.playerNames);
        const tag = G.U.chance(0.4) ? G.U.choice(Object.values(fl.clanTags)) : '';
        chat(`${tag}${name}: ${G.U.choice(fl.chatLines).replace('{name}', G.U.choice(fl.playerNames))}`);
      }
    }
  };

  // ---- バー描画ヘルパー ----
  const bar = (ctx, x, y, w, h, ratio, fg, bg = 'rgba(0,0,0,.55)') => {
    ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
    const fw = w * G.U.clamp(ratio, 0, 1);
    ctx.fillStyle = fg; ctx.fillRect(x, y, fw, h);
    ctx.fillStyle = 'rgba(255,255,255,.30)'; ctx.fillRect(x, y, fw, Math.max(1, h * 0.22)); // 上面のつや
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  };

  // お知らせの短い文。up=true なら y を下端にして上へ積む(メニューの上に重ねるとき)
  const drawToasts = (ctx, cx, y, maxW, up) => {
    ctx.font = '12px "Hiragino Kaku Gothic ProN", sans-serif';
    for (const t of up ? S.toasts.slice(-2).reverse() : S.toasts.slice(-3)) {
      const a = t.t < 0.2 ? t.t / 0.2 : t.t > t.dur - 0.4 ? (t.dur - t.t) / 0.4 : 1;
      const tl = wrapLines(ctx, t.text, Math.min(maxW - 24, 440));
      const tw = Math.max(...tl.map(l => ctx.measureText(l).width)) + 24, th = tl.length * 17 + 10;
      if (up) y -= th;
      ctx.globalAlpha = G.U.clamp(a, 0, 1) * 0.97;
      ctx.fillStyle = up ? 'rgba(24,34,54,.98)' : 'rgba(12,16,26,.85)';
      ctx.beginPath(); ctx.roundRect(cx - tw / 2, y, tw, th, 8); ctx.fill();
      if (up) { ctx.strokeStyle = 'rgba(255,215,94,.6)'; ctx.lineWidth = 1; ctx.stroke(); }
      ctx.fillStyle = '#eef2f8'; ctx.textAlign = 'center';
      tl.forEach((l, k) => ctx.fillText(l, cx, y + 18 + k * 17));
      ctx.textAlign = 'left'; ctx.globalAlpha = 1;
      y += up ? -5 : th + 5;
    }
  };

  // ---- HUD描画 ----
  const draw = (ctx, w, h) => {
    const p = G.player;
    if (!p) return;
    ctx.save();
    // ヨグリムの墨: 視界を奪う
    if (G.world.S && G.world.S.inkT > 0) {
      let px = p.x - G.cam.x, py = p.y - G.cam.y;
      if (G.R3D && G.R3D.active()) {
        const pr = G.R3D.project(p.x, p.y);
        if (pr) { px = pr.x; py = pr.y; }
      }
      const a = Math.min(0.94, G.world.S.inkT * 0.5 + 0.3);
      ctx.save(); ctx.translate(px, py); ctx.globalAlpha = a;
      ctx.fillStyle = G.Sprite.memoGrad('ink', () => {
        const grad = ctx.createRadialGradient(0, 0, 60, 0, 0, 190);
        grad.addColorStop(0, 'rgba(2,4,10,0)'); grad.addColorStop(1, 'rgba(2,4,10,1)');
        return grad;
      });
      ctx.fillRect(-px, -py, w, h); ctx.restore();
    }
    ctx.font = '11px "Hiragino Kaku Gothic ProN", sans-serif';

    // ノッチや角丸を避けた内側(L,T,R)に置く。安全域は input.layout が測ったもの
    const touch = G.input.touchMode, si = G.input.insets, L = si.left, T = si.top, R = w - si.right;
    const tb = a => G.input.touchButtons.find(b => b.action === a);

    const bx = L + 64, bw = Math.min(200, w > h ? (R - L) * 0.28 : w * 0.34); // 自分のゲージの左端と幅
    // 背景の木や名札に文字が埋もれないよう、左上と右上に薄い下敷きを敷く
    ctx.fillStyle = 'rgba(8,12,22,.45)';
    ctx.beginPath(); ctx.roundRect(L + 4, T - 12, bw + 76, p.buffs.length || p.curse.level > 0 || p.statusEf.poison || p.statusEf.bind ? 110 : 92, 12); ctx.fill();
    ctx.beginPath(); ctx.roundRect(R - 140, T - 12, 152, touch ? 72 : 74, 12); ctx.fill();

    // 左上: ポートレート+HP/MP/STM/満腹(HPはダメージの残像つき)
    S.hudRects.length = 0;
    S.hudRects.push([L, 0, bx + bw + 30 - L, T + 78], [R - 116, 0, 116, T + 60]);
    {
      const cx2 = L + 34, cy3 = T + 38;
      ctx.fillStyle = 'rgba(10,14,24,.8)';
      ctx.beginPath(); ctx.arc(cx2, cy3, 23, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,215,94,.65)'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx2, cy3, 20, 0, 7); ctx.stroke();
      // 顔(プレイヤーのミニポートレート)
      ctx.fillStyle = '#f2cfa5';
      ctx.beginPath(); ctx.arc(cx2, cy3 + 2, 12, 0, 7); ctx.fill();
      ctx.fillStyle = '#4a3830';
      ctx.beginPath(); ctx.arc(cx2, cy3 - 1, 11.5, Math.PI * 0.88, Math.PI * 2.12); ctx.closePath(); ctx.fill();
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(cx2 + i * 4.5, cy3 - 8);
        ctx.lineTo(cx2 + i * 4.5 + 1.5, cy3 - 13 - (i % 2 ? 2.5 : 0.5));
        ctx.lineTo(cx2 + i * 4.5 + 3, cy3 - 8);
        ctx.fill();
      }
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#fdfdfa';
        ctx.beginPath(); ctx.ellipse(cx2 + s * 4.5, cy3 + 3, 2.4, 3, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#3a5a7a';
        ctx.beginPath(); ctx.ellipse(cx2 + s * 4.5, cy3 + 3.4, 1.5, 2.2, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#1c1822';
        ctx.beginPath(); ctx.ellipse(cx2 + s * 4.5, cy3 + 3.6, 0.8, 1.3, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.beginPath(); ctx.arc(cx2 + s * 4.5 - 0.6, cy3 + 2.4, 0.6, 0, 7); ctx.fill();
      }
      // レベルバッジ
      ctx.fillStyle = '#1a2030';
      ctx.beginPath(); ctx.arc(cx2 + 16, cy3 + 16, 10, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,215,94,.8)'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#ffd75e'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(p.level, cx2 + 16, cy3 + 19.5); ctx.textAlign = 'left';
    }
    ctx.fillStyle = '#eef2f8'; ctx.font = 'bold 11px "Hiragino Kaku Gothic ProN", sans-serif';
    ctx.fillText(p.name + (G.Social && G.Social.fameTier() > 0 ? ` 『${G.Social.titleName()}』` : ''), bx, T + 11);
    if (S.lagHp === null || S.lagHp < p.hp) S.lagHp = p.hp;
    S.lagHp += (p.hp - S.lagHp) * 0.045;
    const hy = T + 14;
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(bx, hy, bw, 14);
    ctx.fillStyle = 'rgba(255,150,120,.55)';
    ctx.fillRect(bx, hy, bw * G.U.clamp(S.lagHp / p.hpMax, 0, 1), 14);
    const hpc = p.hp / p.hpMax < 0.25 ? ['#ff7a6a', '#c03030'] : ['#f08080', '#c04040'];
    ctx.fillStyle = G.Sprite.memoGrad('hp' + hpc[0] + hy, () => {
      const hpg = ctx.createLinearGradient(0, hy, 0, hy + 14);
      hpg.addColorStop(0, hpc[0]); hpg.addColorStop(1, hpc[1]);
      return hpg;
    });
    const hpw = bw * G.U.clamp(p.hp / p.hpMax, 0, 1);
    ctx.fillRect(bx, hy, hpw, 14);
    ctx.fillStyle = 'rgba(255,255,255,.32)'; ctx.fillRect(bx, hy, hpw, 3); // つや
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, hy + 0.5, bw - 1, 13);
    ctx.fillStyle = '#fff'; ctx.font = '11px "Hiragino Kaku Gothic ProN", sans-serif';
    ctx.fillText(`HP ${Math.ceil(p.hp)}/${p.hpMax}`, bx + 5, hy + 11);
    bar(ctx, bx, T + 30, bw * 0.85, 10, p.mp / p.mpMax, '#5e8fd0');
    ctx.fillStyle = '#e4eeff'; ctx.font = '9px sans-serif'; ctx.fillText(`MP ${Math.ceil(p.mp)}`, bx + 5, T + 38.5);
    bar(ctx, bx, T + 42, bw * 0.75, 10, p.stm / p.stmMax, p.hunger <= 20 ? '#8a8a4a' : '#6fbf5e');
    ctx.fillStyle = '#eaffdf'; ctx.fillText(`STM ${Math.ceil(p.stm)}`, bx + 5, T + 50.5);
    // 満腹度
    ctx.font = '11px sans-serif';
    ctx.fillText('🍖', bx + bw * 0.75 + 8, T + 51);
    ctx.fillStyle = p.hunger <= 20 ? '#ff6b6b' : '#e8d8a0';
    ctx.fillText(`${Math.round(p.hunger)}`, bx + bw * 0.75 + 24, T + 51);
    // レベル・EXP
    ctx.fillStyle = '#ffd75e'; ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`Lv.${p.level}`, bx, T + 67);
    const need = 20 + p.level * p.level * 8;
    bar(ctx, bx + 38, T + 58, bw - 38, 5, p.exp / need, '#c8a832');
    if (p.statPoints > 0) {
      ctx.fillStyle = '#7ee0a3'; ctx.font = '10px sans-serif';
      ctx.fillText(`強化ポイント+${p.statPoints} (${touch ? '☰' : 'M'})`, bx + 38, T + 74);
    }
    // バフ・呪印・状態異常(1列に並べる)
    let ix = bx;
    ctx.font = '13px sans-serif'; ctx.fillStyle = '#fff';
    for (const b of p.buffs) {
      const sk = G.DATA.skills[b.id];
      ctx.fillText(sk ? sk.icon : '✦', ix, T + 91);
      ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.fillRect(ix, T + 94, 14 * (b.t / b.dur), 2);
      ctx.fillStyle = '#fff';
      ix += 20;
    }
    if (p.curse.level > 0) {
      ctx.fillStyle = '#c9a0ff';
      ctx.fillText('呪', ix, T + 91);
      ctx.font = '8px sans-serif'; ctx.fillText('×' + p.curse.level, ix + 13, T + 91);
      ix += 28;
    }
    ctx.font = 'bold 12px sans-serif';
    if (p.statusEf.poison) { ctx.fillStyle = '#a3e07e'; ctx.fillText('毒', ix, T + 91); ix += 18; }
    if (p.statusEf.bind) { ctx.fillStyle = '#7ee0a3'; ctx.fillText('縛', ix, T + 91); ix += 18; }

    // 右上: 時刻・月齢・日数・所持金(タッチではメニューボタンの左に置く)
    ctx.textAlign = 'right';
    ctx.fillStyle = '#eef2f8'; ctx.font = '12px sans-serif';
    const moonIcons = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
    ctx.fillText(`${moonIcons[G.time.moonPhase()]} ${G.time.clock()}  ${G.time.S.day}日目`, R - 14, T + 24);
    if (G.time.isNight()) {
      ctx.fillStyle = '#dce1ff'; ctx.font = '10px sans-serif';
      ctx.fillText(`${G.time.moonName()}の夜`, R - 14, T + 38);
    }
    const mb = touch && tb('menu');
    ctx.fillStyle = '#ffd75e'; ctx.font = 'bold 12px sans-serif';
    ctx.fillText(`${G.U.fmt(p.stella)} st`, mb ? mb.x - mb.r - 8 : R - 14, T + 54);
    ctx.textAlign = 'left';

    // 中央の列: ボス → 酸素/拍 → SOS → 通知 の順に上から場所を割り当て、自分のHPや右上のボタンに重ねない
    const play = G.game.mode === 'play';
    const ib = touch && tb('interact');
    let cl = Math.max(bx + bw + 22, w / 2 - 230), cr = Math.min(R - 150, w / 2 + 230), midY = T + 14;
    if (cr - cl < 200) { cl = L + 8; cr = R - 8; midY = Math.max(T + 112, mb ? mb.y + mb.r + 16 : 0); } // 縦画面: 左上・右上のかたまりの下
    const cxm = (cl + cr) / 2, cwm = cr - cl, noteW = ib ? Math.min(cwm, w > h ? (ib.x - ib.r - 8 - cxm) * 2 : cwm) : cwm; // noteW=調べるボタンに重ならない通知の幅
    const tutorOn = !!(S.tutor && !p.tutorDone && TUTOR_STEPS[S.tutor.i]);
    let flowY = midY; // 通知を出し始める高さ

    // 酸素ゲージ(深海)
    if (p.oxygen !== undefined) {
      const maxO2 = 45 + p.stats.VIT * 1.5;
      const ratio = p.oxygen / maxO2;
      bar(ctx, cxm - 90, midY + 60, 180, 10, ratio, ratio < 0.3 ? '#ff6b6b' : '#5eb9ff');
      ctx.fillStyle = ratio < 0.3 ? '#ff8b8b' : '#cfe8ff'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`酸素 ${Math.ceil(p.oxygen)}秒${ratio < 0.3 ? ' — 気泡孔へ!' : ''}`, cxm, midY + 55);
      ctx.textAlign = 'left';
      flowY = midY + 78;
    }
    // 拍メーター(リズム戦闘)
    if (G.BeatInfo && G.BeatInfo.active) {
      const bw2 = 160, bx2 = cxm - bw2 / 2, by3 = midY + 60;
      ctx.fillStyle = 'rgba(20,10,30,.7)'; ctx.fillRect(bx2, by3, bw2, 14);
      const ph = G.BeatInfo.phase;
      const just = ph < 0.14 || ph > 0.86;
      ctx.fillStyle = just ? '#c9a0ff' : 'rgba(201,160,255,.4)';
      const px2 = bx2 + bw2 / 2 + Math.sin(ph * Math.PI * 2) * (bw2 / 2 - 8) * (ph < 0.5 ? 1 : -1) * 0;
      // 中央がJUST。左右から中央へ収束するマーカー
      const t2 = ph < 0.5 ? ph * 2 : (1 - ph) * 2;
      ctx.fillRect(bx2 + (bw2 / 2 - 4) * t2, by3 + 2, 4, 10);
      ctx.fillRect(bx2 + bw2 - 4 - (bw2 / 2 - 4) * t2, by3 + 2, 4, 10);
      ctx.fillStyle = just ? '#fff' : 'rgba(255,255,255,.5)';
      ctx.fillRect(bx2 + bw2 / 2 - 2, by3, 4, 14);
      ctx.font = '9px sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = '#c9a0ff'; ctx.fillText('♪ 拍に合わせろ', cxm, by3 - 3);
      ctx.textAlign = 'left';
      flowY = by3 + 22;
    }
    // ボスバー
    const boss = G.world.bossActive;
    if (boss && !boss.dead) {
      const bbw = Math.min(cwm - (cwm > 330 ? 40 : 0), 460);
      S.hudRects.push([cxm - bbw / 2, midY - 14, bbw, 62]);
      ctx.fillStyle = boss.def.unique ? '#c9a0ff' : '#ffd0d0';
      ctx.font = 'bold 13px "Hiragino Kaku Gothic ProN", sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.6)';
      const bossName = boss.def.title ? `${boss.def.title} ${boss.def.name}` : boss.def.name;
      ctx.strokeText(bossName, cxm, midY + 18); ctx.fillText(bossName, cxm, midY + 18);
      ctx.textAlign = 'left';
      bar(ctx, cxm - bbw / 2, midY + 24, bbw, 10, boss.hp / boss.hpMax, boss.def.unique ? '#a05ee0' : '#d04a4a');
      flowY = Math.max(flowY, midY + 44);
    }

    // チュートリアルカード
    if (play && tutorOn) {
      const st = TUTOR_STEPS[S.tutor.i], cw = Math.min(cwm, 380), cx = cxm - cw / 2, cy = midY, F = '"Hiragino Kaku Gothic ProN", sans-serif';
      ctx.fillStyle = 'rgba(10,14,24,.88)';
      ctx.beginPath(); ctx.roundRect(cx, cy, cw, 94, 10); ctx.fill();
      ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#ffd75e'; ctx.font = `bold 10px ${F}`;
      ctx.fillText(`はじめの一歩 ${S.tutor.i + 1}/${TUTOR_STEPS.length}`, cx + 12, cy + 17);
      const head = touch && st.touch ? st.touch : st.text;
      ctx.fillStyle = '#fff'; ctx.font = `bold 15px ${F}`;
      if (ctx.measureText(head).width > cw - 24) ctx.font = `bold 12px ${F}`;
      ctx.fillText(head, cx + 12, cy + 38);
      ctx.fillStyle = '#b4bdcb'; ctx.font = `11px ${F}`;
      wrapLines(ctx, st.sub, cw - 112).slice(0, 2).forEach((l, i) => ctx.fillText(l, cx + 12, cy + 60 + i * 16));
      const kx = cx + cw - 88, ky = cy + 47;
      ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.beginPath(); ctx.roundRect(kx, ky, 80, 40, 8); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#c8d0dc'; ctx.font = `12px ${F}`; ctx.textAlign = 'center';
      ctx.fillText('スキップ', kx + 40, ky + 24); ctx.textAlign = 'left';
      addClick(kx, ky, 80, 40, () => { p.tutorDone = true; S.tutor = null; toast('ガイドを閉じた(操作方法はメニュー→システム→設定)'); });
      flowY = Math.max(flowY, cy + 102);
    }

    // 左の列: 次の目的(タップでクエスト画面)。ボス戦・チュートリアル中・大見出しの表示中は出さない
    const leftY = T + (h > 500 ? 106 : 100);
    let chipEnd = leftY;
    if (play && G.settings.showGuide !== false && !tutorOn && !(boss && !boss.dead) && !S.banners.length && p.oxygen === undefined) {
      const nx = G.Guide.next();
      const ow = Math.min(w * 0.62, 300, cl > L + 100 ? cl - L - 22 : w);
      ctx.font = 'bold 11px "Hiragino Kaku Gothic ProN", sans-serif';
      const ol = wrapLines(ctx, nx.title, ow - 34), oh = Math.max(40, ol.length * 15 + 12), ty0 = leftY + (oh - ol.length * 15) / 2 + 11;
      ctx.fillStyle = 'rgba(10,14,24,.62)';
      ctx.beginPath(); ctx.roundRect(L + 10, leftY, ow, oh, 8); ctx.fill();
      ctx.strokeStyle = 'rgba(255,215,94,.35)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = '#ffd75e'; ctx.fillText('▶', L + 18, leftY + oh / 2 + 4);
      ctx.fillStyle = '#eef2f8'; ol.forEach((l, k) => ctx.fillText(l, L + 34, ty0 + k * 15));
      addClick(L + 10, leftY, ow, oh, () => G.menus.openTab('quests'));
      chipEnd = leftY + oh;
      S.hudRects.push([L + 10, leftY, ow, oh]);
      if (cl < L + 100) flowY = Math.max(flowY, chipEnd + 6);
    }

    // SOSボタン(出ているときだけ反応する。位置は他の表示の有無で動かさない)
    if (S.sosVisible && p.sosCd <= 0 && p.friends.length) {
      const sw = 160, sh = 44, sx3 = cxm - sw / 2, sy3 = midY + (tutorOn ? 102 : 84);
      const pulse = 0.8 + 0.18 * Math.sin(Date.now() / 180);
      ctx.fillStyle = `rgba(200,40,40,${pulse})`;
      ctx.beginPath(); ctx.roundRect(sx3, sy3, sw, sh, 10); ctx.fill();
      ctx.strokeStyle = '#ffb0b0'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(touch ? 'SOS発信' : 'SOS発信 (H)', cxm, sy3 + 28); ctx.textAlign = 'left';
      if (play) addClick(sx3, sy3, sw, sh, () => G.game.trySOS());
      flowY = Math.max(flowY, sy3 + sh + 8);
    }

    // ホットバー + 属性玉
    const hbY = h - 54;
    const slotW = 40;
    const hbX = w / 2 - slotW * 2 - 30;
    if (!G.input.touchMode) {
      for (let i = 0; i < 4; i++) {
        const x = hbX + i * (slotW + 6);
        ctx.fillStyle = 'rgba(12,16,26,.8)';
        ctx.beginPath(); ctx.roundRect(x, hbY, slotW, slotW, 6); ctx.fill();
        const id = p.hotbar[i];
        if (id) {
          const sk = G.DATA.skills[id];
          ctx.font = '19px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText(sk.icon, x + slotW / 2, hbY + 27);
          const cd = p.cooldowns[id];
          if (cd > 0) {
            ctx.fillStyle = 'rgba(0,0,0,.65)';
            ctx.beginPath(); ctx.roundRect(x, hbY, slotW, slotW * G.U.clamp(cd / (sk.cd || 1), 0, 1), 6); ctx.fill();
            ctx.fillStyle = '#fff'; ctx.font = '11px sans-serif';
            ctx.fillText(Math.ceil(cd), x + slotW / 2, hbY + 25);
          }
          if (sk.type === 'passive') {
            ctx.fillStyle = '#7ee0a3'; ctx.font = '8px sans-serif';
            ctx.fillText('常時', x + slotW / 2, hbY + slotW - 3);
          }
        }
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = '9px sans-serif';
        ctx.fillText(String(i + 1), x + 3, hbY + 10);
        ctx.strokeStyle = 'rgba(148,236,216,.35)'; ctx.strokeRect(x + 0.5, hbY + 0.5, slotW - 1, slotW - 1);
      }
    }
    // 属性玉(タッチでは属性ボタンが兼ねる: drawTouch)
    if (!touch) {
      const el = G.Magic.ELEMENTS[p.element];
      const ex2 = hbX + 4 * (slotW + 6) + 16, ey2 = hbY + 20;
      ctx.fillStyle = el.color;
      ctx.beginPath(); ctx.arc(ex2, ey2, 11, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(el.name, ex2, ey2 + 3.5);
      ctx.font = '8px sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.6)';
      ctx.fillText('U切替 / L長押し', ex2, ey2 + 24);
      ctx.textAlign = 'left';
    }

    // 偽グローバルチャット(左)。箱の幅で折り返し、行数を絞る。横画面のスマホでは「次の目的」の下に置く
    {
      ctx.font = '10px "Hiragino Kaku Gothic ProN", sans-serif';
      const low = h < 500, maxRows = low ? 3 : touch ? 4 : 6;
      const boxW = low ? Math.min(280, cl > L + 100 ? cl - L - 22 : w * 0.6) : Math.min(w * 0.6, 460);
      const rows = [];
      for (let i = S.chatLog.length - 1; i >= 0 && rows.length < maxRows; i--) {
        const c = S.chatLog[i], alpha = G.U.clamp(1 - Math.max(0, c.t - 14) / 4, 0, 1) * 0.9;
        if (alpha <= 0) continue;
        if (c.w !== boxW) { c.w = boxW; c.ls = wrapLines(ctx, c.text, boxW - 10); if (c.ls.length > 2) c.ls = [c.ls[0], c.ls[1].slice(0, -1) + '…']; }
        if (rows.length + c.ls.length > maxRows) break;
        rows.unshift(...c.ls.map(t => ({ t, alpha, sys: c.text.startsWith('[SYSTEM]') })));
      }
      const chB = low ? chipEnd + 12 + rows.length * 15 : touch ? ib.y - ib.r - 12 : h - 120;
      if (touch && !low) { // 縦画面では中央の通知や「移動」の案内に重なる分を出さない
        const bn = flowY + S.banners.length * 42, nt = Math.min(3, S.toasts.length), noteEnd = nt ? Math.max(h * 0.30, bn) + nt * 32 : bn;
        while (rows.length && (tutorOn || chB - rows.length * 15 < noteEnd)) rows.shift();
      }
      if (rows.length) S.hudRects.push([L + 10, chB - rows.length * 15 + 2, boxW, rows.length * 15 + 4]);
      rows.forEach((c, i) => {
        const y = chB - (rows.length - 1 - i) * 15;
        ctx.fillStyle = `rgba(10,14,22,${c.alpha * 0.6})`;
        ctx.fillRect(L + 10, y - 11, Math.min(ctx.measureText(c.t).width + 8, boxW), 15);
        ctx.fillStyle = c.sys ? `rgba(255,215,94,${c.alpha})` : `rgba(200,216,235,${c.alpha})`;
        ctx.fillText(c.t, L + 14, y);
      });
    }

    // インタラクトのマーカー(頭上▼)とヒント
    S.prompt = null;
    if (G.game.mode === 'play') {
      const cand = G.world.interactables(p.x, p.y, 150);
      if (cand.length) {
        cand.sort((a, b) => G.U.dist(p.x, p.y, a.x, a.y) - G.U.dist(p.x, p.y, b.x, b.y));
        const e = cand[0];
        const inRange = G.U.dist(p.x, p.y, e.x, e.y) <= 66;
        let mx, my, fy, ms = 1;
        if (G.R3D && G.R3D.active()) {
          const pr = G.Labels.headOf(e); // 名札と同じ基準で頭上に置く
          if (pr) { mx = pr.x; my = pr.y; ms = pr.s; fy = G.R3D.project(e.x, e.y).y; }
        } else { const pr = G.Labels.headOf(e); mx = pr.x; my = pr.y; fy = e.y - G.cam.y; }
        if (mx !== undefined) {
          const bob = Math.sin(Date.now() / 180) * 4;
          if (!G.Labels.questers.has(e)) { // 「!」が出ている相手には重ねない
            ctx.fillStyle = inRange ? '#ffd75e' : 'rgba(255,215,94,.55)';
            ctx.beginPath();
            ctx.moveTo(mx - 7 * ms, my - 10 * ms + bob);
            ctx.lineTo(mx + 7 * ms, my - 10 * ms + bob);
            ctx.lineTo(mx, my + bob);
            ctx.closePath(); ctx.fill();
            ctx.strokeStyle = 'rgba(20,16,24,.6)'; ctx.lineWidth = 1.5; ctx.stroke();
          }
          if (inRange) { // 押せるボタンとして描く(揺らさない)。見た目と反応する範囲は同じ
            const verb = ['npc', 'fake'].includes(e.kind) ? '話す' : '調べる';
            const text = G.input.touchMode ? verb : `E: ${verb}`;
            ctx.font = 'bold 14px "Hiragino Kaku Gothic ProN", sans-serif'; ctx.textAlign = 'center';
            const pw = Math.max(64, ctx.measureText(text).width + 32), ph = G.input.touchMode ? 40 : 30;
            const cx = G.U.clamp(mx, pw / 2 + 6, w - pw / 2 - 6), cy = Math.max(ph / 2 + 6, my - 10 * ms - 9 - ph / 2);
            ctx.fillStyle = 'rgba(52,38,12,.92)';
            ctx.beginPath(); ctx.roundRect(cx - pw / 2, cy - ph / 2, pw, ph, ph / 2); ctx.fill();
            ctx.strokeStyle = '#ffd75e'; ctx.lineWidth = 2; ctx.stroke();
            ctx.fillStyle = '#ffe9a8'; ctx.fillText(text, cx, cy + 5);
            ctx.textAlign = 'left';
            addClick(cx - pw / 2, cy - ph / 2, pw, ph, () => G.game.interactWith(e));
            // 相手の体(足元から印まで)。タップの判定に使う
            S.prompt = { e, x: mx, half: 22 * ms, top: cy, bottom: fy + 16 * ms };
          }
        }
      }
      // キー凡例(PC・右下。設定でOFF可)
      if (!G.input.touchMode && G.settings.showGuide !== false) {
        ctx.fillStyle = 'rgba(10,14,24,.55)';
        ctx.beginPath(); ctx.roundRect(w - 248, h - 44, 240, 36, 6); ctx.fill();
        ctx.font = '10px sans-serif'; ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(220,230,245,.85)';
        ctx.fillText('J:攻撃  K:回避  L長押し:魔法  U:属性  E:調べる', w - 16, h - 30);
        ctx.fillText('1-4:スキル  M:メニュー(地図/セーブ)  H:SOS', w - 16, h - 16);
        ctx.textAlign = 'left';
      }
      // 「?」ボタン: タッチモードだとメニューボタン(☰)と重なるので、PC時のみ表示
      // (タッチではメニュー→システム→操作マニュアルから呼べる)
      if (!G.input.touchMode) {
        const qx = w - 26, qy = 78;
        ctx.fillStyle = 'rgba(12,16,26,.75)';
        ctx.beginPath(); ctx.arc(qx, qy, 13, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(148,236,216,.6)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#94ecd8'; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('?', qx, qy + 5); ctx.textAlign = 'left';
        if (G.game.mode === 'play') addClick(qx - 16, qy - 16, 32, 32, () => G.ui.openManual());
      }
      // ホットバー・属性玉もクリックで使える(直感操作)
      if (G.game.mode === 'play' && !G.input.touchMode) {
        const hbY2 = h - 54, slotW2 = 40, hbX2 = w / 2 - slotW2 * 2 - 30;
        for (let i = 0; i < 4; i++) {
          const sx2 = hbX2 + i * (slotW2 + 6);
          addClick(sx2, hbY2, slotW2, slotW2, () => G.Skills.use(p, i));
        }
        addClick(hbX2 + 4 * (slotW2 + 6) + 2, hbY2 + 6, 28, 28, () => G.Magic.cycleElement(p));
      }
    }

    // タッチコントロール
    if (G.input.touchMode && G.game.mode === 'play') drawTouch(ctx, w, h);

    // ビネット(画面端をそっと締める)
    ctx.fillStyle = G.Sprite.memoGrad(`vig${w}x${h}`, () => {
      const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,8,18,.32)');
      return vg;
    });
    ctx.fillRect(0, 0, w, h);
    // 画面フラッシュ(クリティカル・落雷)
    const fl = G.fx.flashInfo;
    if (fl.a > 0) {
      ctx.globalAlpha = fl.a; ctx.fillStyle = fl.color;
      ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
    }
    // バナー(中央の列の幅で折り返す)
    let by2 = flowY + 22;
    for (const b of S.banners) {
      const a = b.t < 0.3 ? b.t / 0.3 : b.t > b.dur - 0.5 ? (b.dur - b.t) / 0.5 : 1;
      ctx.globalAlpha = G.U.clamp(a, 0, 1);
      ctx.font = `bold ${b.ex ? 17 : 16}px "Hiragino Kaku Gothic ProN", sans-serif`;
      ctx.textAlign = 'center';
      const bl = wrapLines(ctx, b.text, noteW - (b.ex ? 44 : 16));
      if (b.ex) {
        by2 += 14;
        const tw = Math.max(...bl.map(l => ctx.measureText(l).width)) + 36, bh = bl.length * 24 + 12;
        ctx.fillStyle = 'rgba(30,10,50,.85)';
        ctx.fillRect(cxm - tw / 2, by2 - 24, tw, bh);
        ctx.strokeStyle = '#c9a0ff'; ctx.lineWidth = 1.5;
        ctx.strokeRect(cxm - tw / 2, by2 - 24, tw, bh);
        ctx.fillStyle = '#c9a0ff'; ctx.font = 'bold 10px sans-serif';
        ctx.fillText('UNIQUE SCENARIO EX', cxm, by2 - 28);
        ctx.font = 'bold 17px "Hiragino Kaku Gothic ProN", sans-serif';
      }
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.fillStyle = b.ex ? '#e8d8ff' : '#ffd75e';
      for (const l of bl) { if (!b.ex) ctx.strokeText(l, cxm, by2); ctx.fillText(l, cxm, by2); by2 += 24; }
      ctx.textAlign = 'left'; ctx.globalAlpha = 1;
      by2 += b.ex ? 18 : 10;
    }
    // トースト(メニュー中はメニュー側が手前に描く)
    if (!['menu', 'shop', 'board'].includes(G.game.mode)) drawToasts(ctx, cxm, Math.max(h * 0.30, S.banners.length ? by2 - 12 : flowY), noteW - 16);
    ctx.restore();
  };

  // ボタン色: 攻撃=赤 / 回避=水色 / 魔法=紫 / 調べる=金 / スキル=青 / メニュー=灰
  const BTN_COLOR = {
    attack: { fill: '#e04a4a', ring: '#ffb0b0', label: '攻撃' },
    dodge: { fill: '#3aa0d0', ring: '#a0e0f8', label: '回避' },
    magic: { fill: '#8060c8', ring: '#c8b0f0', label: '魔法' },
    interact: { fill: '#c89838', ring: '#ffe0a0', label: '調べる' },
    menu: { fill: '#4a5568', ring: '#c8d0dc', label: 'メニュー' },
    skill1: { fill: '#3a5c78', ring: '#a0c0d8', label: '1' },
    skill2: { fill: '#3a5c78', ring: '#a0c0d8', label: '2' },
    skill3: { fill: '#3a5c78', ring: '#a0c0d8', label: '3' },
    skill4: { fill: '#3a5c78', ring: '#a0c0d8', label: '4' },
  };
  const drawTouch = (ctx, w, h) => {
    ctx.save();
    // 左半分「移動」ヒント(初回のみ薄く、スティック未使用時)
    const st = G.input.stick;
    if (!st && G.player && !G.player.tutorDone) {
      const cx = w * 0.20, cy = h * 0.65;
      ctx.fillStyle = 'rgba(255,255,255,.06)';
      ctx.beginPath(); ctx.arc(cx, cy, 70, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, 60, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = 'bold 14px "Hiragino Kaku Gothic ProN", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('◀ 移動 ▶', cx, cy - 4);
      ctx.font = '10px sans-serif';
      ctx.fillText('左側をドラッグ', cx, cy + 14);
      ctx.textAlign = 'left';
    }
    // スティック
    if (st) {
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(st.ox, st.oy, 44, 0, 7); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      const dx = G.U.clamp(st.x - st.ox, -44, 44), dy = G.U.clamp(st.y - st.oy, -44, 44);
      ctx.beginPath(); ctx.arc(st.ox + dx, st.oy + dy, 22, 0, 7); ctx.fill();
    }
    // ボタン(はっきり見える色付き)
    const p = G.player;
    for (const b of G.input.touchButtons) {
      if (b.off) continue;
      const el = b.action === 'element' && G.Magic.ELEMENTS[p.element];
      const c = el ? { fill: el.color, ring: '#ffffff', label: '属性' } : BTN_COLOR[b.action] || { fill: '#4a5568', ring: '#c8d0dc', label: b.label };
      const pressed = G.input.held(b.action) || (b.heldId !== undefined);
      // 影(接地感)
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.beginPath(); ctx.arc(b.x + 2, b.y + 3, b.r, 0, 7); ctx.fill();
      // 本体(グラデーション)
      const bright = pressed ? 1.2 : 1;
      ctx.save(); ctx.translate(b.x, b.y);
      ctx.fillStyle = G.Sprite.memoGrad(`btn${c.fill}${b.r}_${bright}`, () => {
        const grad = ctx.createRadialGradient(-b.r * 0.35, -b.r * 0.4, 1, 0, 0, b.r);
        grad.addColorStop(0, shadeCol(c.fill, 0.32 * bright)); grad.addColorStop(1, shadeCol(c.fill, -0.10 / bright));
        return grad;
      });
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, 7); ctx.fill(); ctx.restore();
      // 外周ハイライト
      ctx.strokeStyle = pressed ? '#ffffff' : c.ring; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.stroke();
      // アイコン+ラベル
      if (b.action.startsWith('skill')) {
        const idx = +b.action.slice(5) - 1;
        const id = p.hotbar[idx];
        ctx.textAlign = 'center';
        if (id) {
          const sk = G.DATA.skills[id];
          ctx.font = `${b.r * 0.9}px sans-serif`;
          ctx.fillStyle = '#fff';
          ctx.fillText(sk.icon, b.x, b.y + b.r * 0.32);
          const cd = p.cooldowns[id];
          if (cd > 0) {
            ctx.fillStyle = 'rgba(0,0,0,.65)';
            ctx.beginPath(); ctx.arc(b.x, b.y, b.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (cd / (sk.cd || 1))); ctx.lineTo(b.x, b.y); ctx.fill();
            ctx.fillStyle = '#fff'; ctx.font = 'bold 13px sans-serif';
            ctx.fillText(Math.ceil(cd), b.x, b.y + 4);
          }
        } else {
          ctx.font = 'bold 14px sans-serif';
          ctx.fillStyle = 'rgba(255,255,255,.55)';
          ctx.fillText(c.label, b.x, b.y + 5);
          ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.font = '8px sans-serif';
          ctx.fillText('(空)', b.x, b.y + b.r * 0.75);
        }
      } else {
        ctx.textAlign = 'center';
        // 大きな絵文字/シンボル
        ctx.font = `bold ${b.r * 0.85}px sans-serif`;
        ctx.fillStyle = '#fff';
        // strokeで縁取り(視認性)
        ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,.55)';
        ctx.strokeText(el ? el.name : b.label, b.x, b.y + b.r * 0.28);
        ctx.fillText(el ? el.name : b.label, b.x, b.y + b.r * 0.28);
        // 下に日本語ラベル
        ctx.font = 'bold 10px "Hiragino Kaku Gothic ProN", sans-serif';
        ctx.strokeText(c.label, b.x, b.y + b.r + 12);
        ctx.fillText(c.label, b.x, b.y + b.r + 12);
      }
      ctx.textAlign = 'left';
    }
    ctx.restore();
  };
  const shadeCol = (hex, f) => {
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
    else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
    return `rgb(${Math.min(255, r) | 0},${Math.min(255, g) | 0},${Math.min(255, b) | 0})`;
  };

  // 世界変化オーバーレイ
  const drawWorldChange = (ctx, w, h) => {
    const d = S.worldChangeData;
    if (!d) return;
    ctx.fillStyle = `rgba(4,6,14,${Math.min(0.88, d.t * 2)})`;
    ctx.fillRect(0, 0, w, h);
    if (d.t < 0.4) return;
    // 本文の行数から全体の高さを出し、低い画面でも「続行」が文章に重ならず画面内に収まるよう置く
    ctx.font = '14px "Hiragino Kaku Gothic ProN", sans-serif';
    const paras = d.lines.map(line => wrapLines(ctx, line, w - 48));
    const bodyH = paras.reduce((n, ls) => n + ls.length * 22 + 6, 0);
    const top = Math.max(26, Math.min(h * 0.3, (h - (90 + bodyH + 44)) / 2));
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94ecd8'; ctx.font = '11px sans-serif';
    ctx.fillText('— WORLD FLAG UPDATED —', w / 2, top);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 30px "Hiragino Mincho ProN", serif';
    ctx.fillText(d.title, w / 2, top + 46);
    ctx.font = '14px "Hiragino Kaku Gothic ProN", sans-serif';
    ctx.fillStyle = '#c8d8eb';
    let y = top + 90;
    for (const ls of paras) {
      for (const l of ls) { ctx.fillText(l, w / 2, y); y += 22; }
      y += 6;
    }
    if (d.t > WC_HOLD) { // 押しても閉じないうちは「続行」を見せない
      ctx.fillStyle = `rgba(255,255,255,${0.6 + 0.3 * Math.sin(Date.now() / 300)})`;
      ctx.font = 'bold 13px "Hiragino Kaku Gothic ProN", sans-serif';
      ctx.fillText(G.input.touchMode ? 'タップで続行' : 'クリックか E キーで続行', w / 2, Math.min(h - 16, Math.max(h * 0.78, y + 20)));
    }
    ctx.textAlign = 'left';
  };

  return {
    banner, exBanner, toast, chat, worldChange, dismissWorldChange, sosHint,
    update, draw, drawWorldChange, drawToasts, wrapText, wrapLines, bar,
    beginClicks, addClick, handleTap, promptAt,
    tutorStart, tutorNote, tutorMove,
    openManual: () => G.menus.openManual(G.input.touchMode ? [
      '【移動】画面の左側をドラッグ。',
      '【攻撃】赤いボタン。近くの敵に自動で向き直る。連打で3段コンボ。右側の何もない所をタップしても攻撃できる。',
      '【回避】水色のボタン。出始めに無敵時間があり、敵の攻撃に重ねると「見切り」。',
      '【魔法】紫のボタンを長押しでチャージ、離して発動。内側の輪に重なった瞬間がベスト。',
      '【属性】魔導書で2つ以上の属性を覚えると、紫のボタンの上に丸い属性ボタンが出る。押すたびに切り替わる。',
      '【スキル】画面下の1〜4の丸いボタン。メニュー→スキルで入れ替える。',
      '【調べる・話す】金色のボタン。頭上に▼が出ている相手が対象。',
      '【仲間】弱らせた敵のそばで調べると、食べ物をあげて仲間にできる。メニュー→仲間で交代や別れができる。',
      '【メニュー】右上の ☰。地図から発見済みの街へ移動できる。左上の「次の目的」を押すとクエスト画面が開く。',
      '【夜と月】夜や満月・新月を待つときは宿屋へ。泊まる時刻を選べる。',
      '【SOS】HP20%以下で画面上部に出る赤いボタン。フレンドが駆けつける。',
    ] : [
      '【移動】WASD / 矢印キー。',
      '【攻撃】J か 左クリック。近くの敵に自動で向き直る。連打で3段コンボ、振り中に押すと次を予約。',
      '【回避】K / Shift。出始めに無敵時間。敵の攻撃に重ねると「見切り」。',
      '【魔法】L 長押しでチャージ、離して発動。内側の輪に重なった瞬間がベスト。Uで属性切替。',
      '【スキル】1〜4。メニュー→スキルで入れ替える。',
      '【調べる・話す】E。頭上に▼が出ている相手が対象。',
      '【仲間】弱らせた敵のそばで調べると、食べ物をあげて仲間にできる。メニュー→仲間で交代や別れができる。',
      '【メニュー】M で開閉(Escでも閉じる)。地図から発見済みの街へ移動できる。',
      '【夜と月】夜や満月・新月を待つときは宿屋へ。泊まる時刻を選べる。',
      '【SOS】HP20%以下で H。フレンドが駆けつけて共闘してくれる。',
    ]),
    get chatLog() { return S.chatLog; },
    get hudRects() { return S.hudRects; },
    get clickables() { return S.clickables; }, // いま押せる範囲(テストが読む)
  };
})();
