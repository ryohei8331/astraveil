'use strict';
// 景色の上に重ねる表示: 自分の状態・時刻・次の目的・知らせ・操作ボタン・はじめの案内・世界変化の画面。
// 箱で囲まず、細い線と影のある文字だけで置く。画面の中央は空けておく。
// 押せる物は「描いた形 = 反応する範囲」。丸ボタンは input.js の touchButtons、ほかは addClick で同じ寸法を渡す。
G.ui = (() => {
  const T = G.Theme, C = T.C;
  const S = {
    banners: [], toasts: [], chatLog: [], chatT: 6,
    worldChangeData: null, exFlash: 0, sosVisible: false,
    clickables: [], lagHp: null, prompt: null, worldChangeNext: [],
    hudRects: [], // 直前に描いたHUDの場所 [x,y,w,h]。名札と吹き出しがここを避ける
    frame: 0, // 描いた回数(同じコマの中で計算を使い回す)
    hud: 1, // HUDの濃さ。会話や演出の間は消える
    fightT: 0, scanT: 0, // 戦いの最中か
    goal: null, goalT: 0, goalText: '', goalNew: 0, // 次の目的
    chipA: 0, money: null, moneyAdd: 0, moneyT: 0, time: 0,
  };

  // ---- 使い方の案内(何を・いつは hints.js。ここは見せ方だけ) ----
  const tutorStart = () => G.Hints.start();
  const tutorNote = key => G.Hints.note(key);
  const tutorMove = d => G.Hints.move(d);
  const hint = () => G.Hints.current();
  const full3d = () => !!(G.gfx && G.gfx.ok && G.gfx.scene && G.gfx.scene.active());

  // ---- テキスト折返し ----
  const NO_HEAD = '、。,.)」』】!?!?ー…・';  // 行頭に置かない文字
  const SMALL = 'っゃゅょぁぃぅぇぉッャュョァィゥェォん'; // 前の字から離さない
  const KANA = /[ぁ-ん]/, WORD = /[A-Za-z0-9]/, KATA = /[ァ-ヴー]/;
  // 折る場所: 句読点のあと → かなから漢字・カタカナへ移る所(文節の頭) → 助詞のあと。無ければ端で折る
  const breakAt = (s, next) => {
    const t = s + next;
    let best = s.length - (SMALL.includes(next) && s.length > 2 ? 1 : 0), top = -2;
    for (let i = s.length; i >= Math.max(3, s.length - 7); i--) {
      const a = t[i - 1], b = t[i];
      if (NO_HEAD.includes(b) || SMALL.includes(b)) continue;
      const polite = 'おご'.includes(b) && KANA.test(a) && i + 1 < t.length && !KANA.test(t[i + 1]); // 「お願い」「ご飯」は離さない
      const k = '、。!?!?」』… '.includes(a) ? 4 : (KANA.test(a) && !KANA.test(b) && !'おご'.includes(a)) || polite || a === 'を' ? 3 : a === 'て' && t[i - 2] === 'っ' ? 2 : 'はがにでとも'.includes(a) && KANA.test(b) ? 1 : (WORD.test(a) && WORD.test(b)) || (KATA.test(a) && KATA.test(b)) ? -1 : 0;
      if (k > top) { top = k; best = i; }
    }
    return best;
  };
  const folded = new Map(); // 折った結果の控え。知らせや話し声は、同じ文を毎コマ折り直していた
  const wrapLines = (ctx, text, maxW) => {
    const key = ctx.font + '|' + Math.round(maxW * 2) + '|' + text, got = folded.get(key);
    if (got) return got.slice(); // 呼ぶ側が書き換えてもよいように写しを返す
    const out = fold(ctx, text, maxW);
    if (folded.size > 400) folded.clear();
    folded.set(key, out.slice());
    return out;
  };
  const fold = (ctx, text, maxW) => {
    const out = []; let line = '';
    for (const ch of String(text)) {
      if (ch === '\n') { out.push(line); line = ''; continue; }
      if (line && ctx.measureText(line + ch).width > maxW && !NO_HEAD.includes(ch)) { const k = breakAt(line, ch); out.push(line.slice(0, k)); line = line.slice(k) + ch; }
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
  // 大きな知らせは1つずつ、順番に。「A: B」の形なら A を小見出しにする
  const notice = o => {
    if (S.banners.some(b => b.title === o.title && b.eyebrow === o.eyebrow)) return;
    if (o.kind === 'zone') S.banners = S.banners.filter(b => b.kind === 'ex'); // 通り過ぎた場所の名や、前の土地で待っていた知らせは出さない
    S.banners.push({ t: 0, dur: 2.8, kind: '', eyebrow: '', sub: '', ...o });
    if (S.banners.length > 5) S.banners.splice(1, 1);
  };
  const split = text => { const m = /^([^:：『「]{2,14})[:：]\s*(.+)$/.exec(text); return m ? [m[1], m[2]] : ['', text]; };
  const banner = text => {
    text = T.plain(text);
    const z = G.world && G.world.zone, lore = z && G.DATA.lore && G.DATA.lore[G.world.zoneId];
    if (z && text === z.name) { notice({ kind: 'zone', eyebrow: lore ? lore[0] : '', title: lore ? lore[1] : text, sub: lore ? lore[2] : '', dur: 3.6 }); return; }
    const lv = /^レベルアップ! ?Lv\.(\d+)(?:[((](.+)[))])?$/.exec(text);
    if (lv) { notice({ kind: 'level', eyebrow: 'レベルアップ', title: `Lv ${lv[1]}`, sub: lv[2] || '', dur: 2.6 }); return; }
    const [eyebrow, title] = split(text);
    notice({ kind: /依頼/.test(eyebrow) ? 'quest' : '', eyebrow, title });
  };
  const exBanner = text => {
    const [eyebrow, title] = split(T.plain(text));
    notice({ kind: 'ex', eyebrow: eyebrow || '特別な出来事', title, dur: 4.2 }); S.exFlash = 1; G.audio.sfx('quest');
  };
  // 小さな知らせ。文頭の品物は線画を添える
  const itemAt = text => { for (const id in G.DATA.items) { const it = G.DATA.items[id]; if (it.icon && text.startsWith(it.icon + it.name)) return id; } return null; };
  const toast = (text, opt = {}) => {
    text = String(text);
    const id = opt.item || itemAt(text), icon = opt.icon || (id ? T.itemIcon(id) : T.glyphOf([...text][0]));
    const t = { text: T.plain(text).trim(), icon, t: 0, dur: opt.dur || 3.2, key: opt.key, n: opt.n || 0 };
    if (S.toasts.some(q => q.text === t.text && q.t < 1)) return;
    if (S.toasts.length > 4) S.toasts.shift();
    S.toasts.push(t);
  };
  // 手に入れた品: 同じ物が続いたら数をまとめる
  const gain = (id, qty = 1) => {
    const it = G.DATA.items[id]; if (!it) return;
    const same = S.toasts.find(q => q.key === id && q.t < 2.2);
    if (same) { same.n += qty; same.t = Math.min(same.t, 0.3); same.text = `${it.name} ×${same.n}`; return; }
    toast(qty > 1 ? `${it.name} ×${qty}` : it.name, { item: id, key: id, n: qty, dur: 2.6 });
  };
  const gainMoney = n => { S.moneyAdd = S.moneyT > 0 ? S.moneyAdd + n : n; S.moneyT = 1.8; };
  const chat = text => {
    S.chatLog.push({ text: T.plain(text), t: 0 });
    if (S.chatLog.length > 6) S.chatLog.shift();
  };
  // 大物が倒れる場面を見せ終えるまで、世界変化の知らせを待たせる(秒)
  const holdWorldChange = sec => { S.worldChangeHold = Math.max(S.worldChangeHold || 0, sec); };
  const resetWorldChange = () => { S.worldChangeData = null; S.worldChangeNext = []; S.worldChangeHold = 0; S.banners = []; S.toasts = []; S.money = null; S.goalText = ''; S.lagHp = null; }; // 別の記録を始めるとき
  const worldChange = (title, lines) => {
    if (S.worldChangeHold > 0) { S.worldChangeNext.push([title, lines]); return; }
    // 表示中にもう一つ起きたら、上書きせず順番に見せる
    if (S.worldChangeData && G.game.modeStack.includes('worldchange')) { S.worldChangeNext.push([title, lines]); return; }
    S.worldChangeData = { title, lines, t: 0 };
    G.game.pushMode('worldchange');
    G.audio.sfx('quest');
  };
  const sosHint = () => { S.sosVisible = true; };

  // 画面のその位置に、いま話せる相手の体があるか
  const promptAt = (x, y) => {
    const m = S.prompt;
    return m && !m.e.dead && Math.abs(x - m.x) <= m.half && y >= m.top && y <= m.bottom ? m.e : null;
  };

  // ---- 押せる場所。r は角の丸み(描いた形の外は反応しない) ----
  const beginClicks = () => { S.clickables = []; S.frame++; };
  const addClick = (x, y, w, h, fn, r = 0) => S.clickables.push({ x, y, w, h, fn, r: Math.min(r, w / 2, h / 2) });
  const inShape = (c, x, y) => {
    if (x < c.x || x > c.x + c.w || y < c.y || y > c.y + c.h) return false;
    const dx = Math.max(c.x + c.r - x, x - (c.x + c.w - c.r), 0), dy = Math.max(c.y + c.r - y, y - (c.y + c.h - c.r), 0);
    return !c.r || dx * dx + dy * dy <= c.r * c.r;
  };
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
      if (inShape(c, x, y)) { c.fn(); return true; }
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
  const toward = (v, to, step) => v < to ? Math.min(to, v + step) : Math.max(to, v - step);
  const update = dt => {
    const play = G.game.mode === 'play', busy = !!(G.R3D && G.R3D.busy) || G.game.fade > 0.5;
    S.time += dt;
    S.hud = toward(S.hud, play && !(G.cutin && G.cutin.active) ? 1 : 0, dt / 0.18);
    if (!busy) {
      for (let i = S.toasts.length - 1; i >= 0; i--) { S.toasts[i].t += dt; if (S.toasts[i].t > S.toasts[i].dur) S.toasts.splice(i, 1); }
      // 大見出しは1つずつ。メニューや会話の裏では進めず、戻ってから見せる
      if (play && S.banners.length && !(G.Loading && G.Loading.shown > 0.2)) { const b = S.banners[0]; // 読み込みの画面も場所の名を出すので、下がるまで重ねない
        if (b.hid) { b.late = (b.late || 0) + dt; if (b.late > 0.5) b.sub = ''; /* 狭い画面では、添え書きを外して名だけを出す */ if (b.late > 3) b.t = 99; } else b.t += dt; if (b.t > (S.banners.length > 2 ? Math.min(b.dur, 1.9) : b.dur)) S.banners.shift(); }
    }
    for (const c of S.chatLog) c.t += dt;
    if (S.moneyT > 0) S.moneyT -= dt;
    if (!S.banners.length) G.Hints.update(dt); // 大きな知らせと重ねない
    if (S.worldChangeData) S.worldChangeData.t += dt;
    if (S.worldChangeHold > 0) S.worldChangeHold -= dt;
    else if (S.worldChangeNext.length && !S.worldChangeData && G.game.mode === 'play' && G.game.fadeDir === 0) worldChange(...S.worldChangeNext.shift());
    if (S.exFlash > 0) S.exFlash -= dt * 0.5;
    const p = G.player;
    if (p) S.sosVisible = p.hp > 0 && p.hp / p.hpMax < 0.2; // 窮地なら、続きから始めた直後でも出す
    if (p) { if (S.lagHp === null || S.lagHp < p.hp) S.lagHp = p.hp; S.lagHp += (p.hp - S.lagHp) * Math.min(1, dt * 2.8); }
    // 戦いの最中か・次の目的はどこか(毎コマは調べない)
    if (S.fightT > 0) S.fightT -= dt;
    S.scanT -= dt;
    if (play && p && G.world.zone && S.scanT <= 0) {
      S.scanT = 0.25;
      if (G.world.entities.some(e => e.kind === 'enemy' && !e.dead && e.aggro && G.U.dist(e.x, e.y, p.x, p.y) < 320)) S.fightT = 2.2;
      S.goal = G.Guide.target();
      S.next = G.Guide.next();
      if (S.next && S.next.title !== S.goalText) { S.goalNew = S.goalText ? 4 : 0; S.goalText = S.next.title; }
    }
    if (S.goalNew > 0) S.goalNew -= dt;
    // 偽グローバルチャット自動生成
    S.chatT -= dt;
    if (S.chatT <= 0 && G.DATA.flavor && G.game.mode === 'play') {
      S.chatT = G.U.rnd(12, 26);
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

  // 細い棒(ほかの画面からも使う)
  const bar = (ctx, x, y, w, h, ratio, fg) => T.bar(ctx, x, y, w, h, ratio, { color: fg });

  // 左から消えていく薄い影。文字の下に敷いて読みやすくする(箱に見せない)
  const shade = (ctx, x, y, w, h, a, col = '8,12,22') => {
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.55, `rgba(${col},${a * 0.7})`); g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  };
  // お知らせの短い文。up=true なら y を下端にして上へ積む(メニューの上に重ねるとき)
  const drawToasts = (ctx, cx, y, maxW, up) => {
    const F = T.font(13, 'bold');
    for (const t of S.toasts.slice(-2).reverse()) {
      const a = T.inOut(t.t, t.dur), iw = t.icon ? 24 : 0;
      ctx.font = F;
      const tl = wrapLines(ctx, t.text, Math.min(maxW - 28 - iw, 440));
      const tw = Math.max(...tl.map(l => T.width(ctx, l, F))) + 28 + iw, th = tl.length * 18 + 14;
      if (up) y -= th;
      ctx.globalAlpha = a;
      T.panel(ctx, cx - tw / 2, y + (1 - a) * 8, tw, th, { r: 10, fill: C.glassDeep });
      if (t.icon) T.icon(ctx, t.icon, cx - tw / 2 + 21, y + th / 2 + (1 - a) * 8, 19, C.gold);
      tl.forEach((l, k) => T.text(ctx, l, cx - tw / 2 + 14 + iw, y + 20.5 + k * 18 + (1 - a) * 8, { size: 13, weight: 'bold', shadow: 0 }));
      ctx.globalAlpha = 1;
      y += up ? -6 : th + 6;
    }
  };

  // ---- いま手の届く相手: 何ができるかを一言と絵で。世界の中の案内と「調べる」ボタンが同じものを見せる ----
  const VERB_ICON = { 話す: 'talk', 読む: 'scroll', 開ける: 'chest', 掘る: 'shovel', 休む: 'rest', 入る: 'portal', 見る: 'eye', 聴く: 'note', 餌をやる: 'give' };
  let fMemo = null, fFrame = -1;
  // → { e, icon, verb, inRange, mx,my(頭上), x,y,w,h(案内の形), foot } / null
  const focus = (ctx, w, h) => {
    if (fFrame === S.frame) return fMemo;
    fFrame = S.frame; fMemo = null;
    const got = G.Focus.get();
    if (!got) return null;
    const { e, verb, near: inRange, tame } = got, icon = e.type === 'board' ? 'board' : VERB_ICON[verb] || 'interact';
    const name = inRange && ['npc', 'fake'].includes(e.kind) ? T.plain((e.def && e.def.name) || e.name || '') : ''; // 札のすぐ上に添える名前
    fMemo = { e, icon, verb, name, inRange, tame: !!tame, x: 0, y: 0, w: 0, h: 0, mx: -99, my: -99, foot: 0, s: 1, seen: false };
    const m = G.Labels.headOf(e);
    if (!m) return fMemo;
    const q = G.R3D && G.R3D.active() ? G.R3D.project(e.x, e.y) : null;
    const touch = G.input.touchMode, ph = touch ? 44 : 34, pw = T.width(ctx, verb, T.font(14, 'bold')) + (touch ? 50 : 72);
    let x = G.U.clamp(m.x, pw / 2 + 8, w - pw / 2 - 8) - pw / 2, y = Math.max(8, m.y + (name ? m.tall || 0 : 0) - ph - 6);
    const up = name ? 20 : 0, side = name ? Math.max(0, T.width(ctx, name, T.font(12, 'bold')) - pw) / 2 : 0; // 名前のぶん
    for (const r of S.hudRects) if (x - side < r[0] + r[2] && x + pw + side > r[0] && y - up < r[1] + r[3] && y + ph > r[1]) y = r[1] + r[3] + 4 + up; // 自分の状態や目的の下へ
    for (let again = touch, n = 0; again && n < 5; n++) { // 操作ボタンの上には置かない(よけた先に別のボタンがあれば、もう一度)
      again = false;
      for (const b of G.input.touchButtons) {
        if (b.off || Math.hypot(b.x - G.U.clamp(b.x, x, x + pw), b.y - G.U.clamp(b.y, y, y + ph)) >= b.r + 4) continue;
        y = b.y - b.r - ph - 6;
        again = true;
      }
      const q = S.hintBox; // はじめの案内と、その ✕ も避ける
      if (q && S.frame - q.at < 3 && x < q.x + q.w + 4 && x + pw > q.x - 4 && y < q.y + q.h + 4 && y + ph > q.y - 4) {
        y = q.y - ph - 6;
        again = true;
      }
    }
    Object.assign(fMemo, { x, y, w: pw, h: ph, mx: m.x, my: m.y, s: m.s || 1, foot: q ? q.y : m.y + 60 * (m.s || 1), seen: m.x > -30 && m.x < w + 30 && m.y > -60 && m.y < h + 20 });
    return fMemo;
  };
  const drawFocus = (ctx, w, h) => {
    S.prompt = null;
    const f = focus(ctx, w, h);
    if (!f || !f.seen) return;
    if (!f.inRange) { // まだ遠い: 頭上に小さな印だけ
      if (!G.Labels.questers.has(f.e)) speck(ctx, f.mx, f.my - 4);
      return;
    }
    if (!f.tame) S.prompt = { e: f.e, x: f.mx, half: 22 * f.s, top: f.y, bottom: f.foot + 16 * f.s }; // 相手の体(足元から案内まで)。タップの判定に使う
    if (G.input.touchMode && ((f.tame && f.e.kind === 'enemy') || (f.e.type === 'sign' && G.world.bossActive))) return; // 戦いの最中は、体を札で隠さない(右のボタンに出ている)
    const nb = S.noticeWas; // 題字に重なる札は、題字が消えてから出す(スマホでは右のボタンがもう光っている)
    if (nb && G.input.touchMode && f.x < nb[0] + nb[2] + 6 && f.x + f.w > nb[0] - 6 && f.y - 20 < nb[1] + nb[3] + 6 && f.y + f.h > nb[1] - 6) return;
    T.button(ctx, f.x, f.y, f.w, f.h, { label: f.verb, icon: f.icon, kind: 'main', r: f.h / 2, size: 14, iconSize: 20, pad: 12, align: G.input.touchMode ? undefined : 'left', fn: () => G.Focus.use(f.e, f.tame) });
    if (!G.input.touchMode) T.text(ctx, 'E', f.x + f.w - 18, f.y + f.h / 2 + 4.5, { size: 12, weight: 'bold', align: 'center', color: C.gold });
    if (f.name) { // 長い名前も、画面の端で切らない
      const half = Math.min(190, T.width(ctx, f.name, T.font(12, 'bold'))) / 2 + 8;
      T.text(ctx, f.name, G.U.clamp(f.x + f.w / 2, half, w - half), f.y - 7, { size: 12, weight: 'bold', align: 'center', max: 190 });
    }
  };
  // 調べられる物のありか: 小さな白い点と、ゆっくり広がる輪(金の菱形は、次の目的だけに使う)
  const speck = (ctx, x, y) => {
    const k = (S.time * 0.45) % 1;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 7);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(6,9,18,.4)';
    ctx.stroke();
    ctx.fillStyle = C.ivory;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 4 + k * 7, 0, 7);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(244,239,226,${0.55 * (1 - k)})`;
    ctx.stroke();
  };
  // 小さな菱形
  const mark = (ctx, x, y, r, color) => {
    ctx.beginPath(); ctx.moveTo(x, y - r * 1.25); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r * 1.25); ctx.lineTo(x - r, y); ctx.closePath();
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(6,9,18,.45)'; ctx.stroke(); ctx.fillStyle = color; ctx.fill();
  };

  // ---- 目的地のしるし: 見えていればその上に、見えていなければ画面の縁に矢印 ----
  const drawGoal = (ctx, w, h, A) => {
    const g = S.goal, p = G.player;
    S.goalBox = null;
    if (!g) return;
    const gx = g.e && !g.e.dead ? g.e.x : g.x, gy = g.e && !g.e.dead ? g.e.y : g.y, d = G.U.dist(gx, gy, p.x, p.y) / 20;
    const f = focus(ctx, w, h);
    if (d < 4 || (f && f.inRange && f.e === g.e)) return;
    const free = { x0: A.L + 16, x1: A.R - 16, y0: A.freeTop, y1: A.freeBottom };
    const c = full3d() ? G.gfx.camera : null;
    const pr = G.R3D && G.R3D.active() ? G.R3D.project(gx, gy, 2.6) : { x: gx - G.cam.x, y: gy - G.cam.y - 60 };
    const label = `${Math.round(d)}m`;
    const under = (x, y) => { const q = S.noticeWas; return q && x > q[0] - 34 && x < q[0] + q[2] + 34 && y > q[1] - 16 && y < q[1] + q[3] + 16; }; // 題字に重なる時は、題字が消えるまで出さない
    if (pr && under(pr.x, pr.y + 8)) return;
    if (pr && pr.x > free.x0 && pr.x < free.x1 && pr.y > free.y0 && pr.y < free.y1) {
      const quester = g.e && G.Labels.questers.has(g.e); // 依頼の印が出ている相手には、距離だけ添える
      if (!quester) {
        mark(ctx, pr.x, pr.y, 6, C.gold);
        S.goalBox = [pr.x - 19, pr.y - 10, 38, 33]; // 名札はここを避ける
      }
      if ((!quester || d > 15) && !S.hudRects.some(r => pr.x + 16 > r[0] && pr.x - 16 < r[0] + r[2] && pr.y + 22 > r[1] && pr.y + 6 < r[1] + r[3])) T.text(ctx, label, pr.x, pr.y + 19, { size: 11, weight: 'bold', align: 'center', color: '#f3dfa8' });
      return;
    }
    // 画面での向き。フル3Dはカメラの前が上
    const a = Math.atan2(gy - p.y, gx - p.x) - (c ? c.yaw : -Math.PI / 2), sx = Math.sin(a), sy = -Math.cos(a);
    const cx = (free.x0 + free.x1) / 2, cy = (free.y0 + free.y1) / 2, k = Math.min((free.x1 - cx) / Math.max(1e-3, Math.abs(sx)), (free.y1 - cy) / Math.max(1e-3, Math.abs(sy)));
    let x = cx + sx * k, y = cy + sy * k;
    // 目的が後ろにあると、矢じりと距離が主人公の体に重なる。その時は、画面の横の縁へ寄せる
    const m0 = place(p.x, p.y, 0), m1 = place(p.x, p.y, 1.9);
    if (m0 && m1 && Math.abs(x - m0.x) < 74 && y > m1.y - 24 && y < m0.y + 34) x = sx >= 0 ? free.x1 : free.x0;
    for (const b of G.input.touchMode ? G.input.touchButtons : []) if (!b.off && Math.hypot(x - b.x, y - b.y) < b.r + 20) y = b.y - b.r - 22;
    for (const r of S.hudRects) if (x + 18 > r[0] && x - 18 < r[0] + r[2] && y + 14 > r[1] && y - 14 < r[1] + r[3]) x = r[0] + r[2] + 24; // 目的の札や知らせには重ねず、その右へ
    if (under(x, y) || x > free.x1) return;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(Math.atan2(sy, sx));
    const o = Math.sin(S.time * 3.2) * 1.6;
    ctx.beginPath(); ctx.moveTo(11 + o, 0); ctx.lineTo(-6 + o, -8.5); ctx.lineTo(-1.5 + o, 0); ctx.lineTo(-6 + o, 8.5); ctx.closePath();
    ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(6,9,18,.5)'; ctx.stroke(); ctx.fillStyle = C.gold; ctx.fill();
    ctx.restore();
    T.text(ctx, label, x - sx * 21, y - sy * 21 + 4, { size: 11, weight: 'bold', align: 'center', color: '#f3dfa8' });
  };

  // ---- 見えない所からの攻撃: 溜めに入った敵が画面の外やボタンの下にいる時、主人公のまわりに矢じりを出して向きを知らせる ----
  const place = (x, y, up) => G.R3D && G.R3D.active() ? G.R3D.project(x, y, up) : { x: x - G.cam.x, y: y - G.cam.y - up * 14 };
  const drawPeril = (ctx, w, h) => {
    const p = G.player, c = full3d() ? G.gfx.camera : null;
    let me = null, n = 0;
    for (const e of G.world.entities) {
      if (e.kind !== 'enemy' || e.dead || e.state !== 'windup' || G.U.dist(e.x, e.y, p.x, p.y) > 260) continue;
      const q = place(e.x, e.y, 0.7);
      const seen = q && q.x > 14 && q.x < w - 14 && q.y > 30 && q.y < h - 8 && !(G.input.touchMode && G.input.touchButtons.some(b => !b.off && Math.hypot(q.x - b.x, q.y - b.y) < b.r * 0.75));
      if (seen) continue;
      if (!me && !(me = place(p.x, p.y, 0.9))) return;
      const a = Math.atan2(e.y - p.y, e.x - p.x) - (c ? c.yaw : -Math.PI / 2), k = G.U.clamp(1 - (e.stateT || 0) / 0.6, 0, 1);
      const R = (w > h ? 58 : 64) - 8 * k;
      ctx.save();
      ctx.translate(me.x + Math.sin(a) * R, me.y - Math.cos(a) * R * 0.86); ctx.rotate(a - Math.PI / 2);
      ctx.globalAlpha *= 0.55 + 0.45 * k;
      ctx.beginPath(); ctx.moveTo(17, 0); ctx.lineTo(-8, -9.5); ctx.lineTo(-2.5, 0); ctx.lineTo(-8, 9.5); ctx.closePath();
      ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(20,6,2,.6)'; ctx.stroke(); ctx.fillStyle = k > 0.75 ? '#ffd9b0' : '#ff7b3a'; ctx.fill();
      ctx.restore();
      if (++n > 3) break;
    }
  };

  // ---- HUD ----
  const draw = (ctx, w, h) => {
    const p = G.player;
    if (!p || ['menu', 'shop', 'board'].includes(G.game.mode)) return; // メニューの間は出さない(世界の代わりにぼかした絵が敷かれる)
    ctx.save();
    // ヨグリムの墨: 視界を奪う
    if (G.world.S && G.world.S.inkT > 0) {
      let px = p.x - G.cam.x, py = p.y - G.cam.y;
      if (G.R3D && G.R3D.active()) {
        const pr = G.R3D.project(p.x, p.y);
        if (pr) { px = pr.x; py = pr.y; }
      }
      const a = Math.min(0.86, G.world.S.inkT * 0.5 + 0.3); // 主の影と攻撃の印は、うっすら分かるまでにとどめる
      ctx.save(); ctx.translate(px, py); ctx.globalAlpha = a;
      ctx.fillStyle = G.Sprite.memoGrad('ink', () => {
        const grad = ctx.createRadialGradient(0, 0, 80, 0, 0, 290);
        grad.addColorStop(0, 'rgba(2,4,10,0)'); grad.addColorStop(1, 'rgba(2,4,10,1)');
        return grad;
      });
      ctx.fillRect(-px, -py, w, h); ctx.restore();
    }
    S.hudRects.length = 0; S.prompt = null; S.noticeWas = S.noticeBox; S.noticeBox = null; S.noticeK = 0;
    // 画面フラッシュ(クリティカル・落雷)
    const fl = G.fx.flashInfo;
    if (fl.a > 0) { ctx.globalAlpha = fl.a; ctx.fillStyle = fl.color; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1; }
    const hpk = p.hp / p.hpMax, play = G.game.mode === 'play';
    if (hpk < 0.28 && !p.dead && play) { // 危ない: 縁が脈打つ
      ctx.globalAlpha = (0.28 - hpk) / 0.28 * 0.5 + 0.22 + 0.12 * Math.sin(S.time * 5);
      ctx.fillStyle = G.Sprite.memoGrad(`low${w}x${h}`, () => {
        const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.hypot(w, h) * 0.56);
        g.addColorStop(0, 'rgba(190,40,24,0)'); g.addColorStop(1, 'rgba(190,40,24,.85)');
        return g;
      });
      ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1;
    }
    if (S.hud > 0) { ctx.globalAlpha = S.hud; drawHud(ctx, w, h, p, play); ctx.globalAlpha = 1; }
    else if (!['menu', 'shop', 'board', 'worldchange', 'dead'].includes(G.game.mode)) drawToasts(ctx, w / 2, G.input.insets.top + 14, w - 32); // 会話の間の知らせは上に
    ctx.restore();
  };

  // 案内の高さ: 上の札が引っこんだ時に、飛ばずにすべって動く
  const glide = y => (S.hintY = S.hintY == null || Math.abs(S.hintY - y) < 0.5 ? y : S.hintY + (y - S.hintY) * 0.18);

  const drawHud = (ctx, w, h, p, play) => {
    // ノッチや角丸を避けた内側。安全域は input.layout が測ったもの
    const touch = G.input.touchMode, si = G.input.insets, wide = w > h, A0 = S.hud;
    const L = si.left + 14, top = si.top, R = w - si.right - 14;
    const tb = a => G.input.touchButtons.find(b => b.action === a), mb = touch && tb('menu'), ib = touch && tb('interact');
    const boss = G.world.bossActive && !G.world.bossActive.dead ? G.world.bossActive : null;
    const step = play ? hint() : null;

    // 上と下の縁をそっと沈める(明るい空や草の上でも文字が読める)
    ctx.fillStyle = G.Sprite.memoGrad(`vigT${h}`, () => { const g = ctx.createLinearGradient(0, 0, 0, 118); g.addColorStop(0, 'rgba(8,12,24,.42)'); g.addColorStop(1, 'rgba(8,12,24,0)'); return g; });
    ctx.fillRect(0, 0, w, 118);
    ctx.fillStyle = G.Sprite.memoGrad(`vigB${h}`, () => { const g = ctx.createLinearGradient(0, h - 120, 0, h); g.addColorStop(0, 'rgba(8,12,24,0)'); g.addColorStop(1, 'rgba(8,12,24,.30)'); return g; });
    ctx.fillRect(0, h - 120, w, 120);

    // ---- 左上: レベルの輪(経験値が一周する)と、体力・魔力・スタミナ ----
    const lx = L + 16, ly = top + 27, bx = L + 42, bw = wide ? Math.min(170, (R - L) * 0.24) : Math.min(150, w * 0.35);
    ctx.beginPath(); ctx.arc(lx, ly, 15, 0, 7); ctx.fillStyle = 'rgba(8,12,22,.42)'; ctx.fill();
    ctx.lineWidth = 2.2; ctx.strokeStyle = 'rgba(244,239,226,.20)'; ctx.stroke();
    const need = 20 + p.level * p.level * 8;
    if (p.exp > 0) { ctx.beginPath(); ctx.arc(lx, ly, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.exp / need)); ctx.strokeStyle = C.gold; ctx.stroke(); }
    T.text(ctx, p.level, lx, ly + 5.5, { size: p.level > 99 ? 12 : 15, weight: 'bold', face: 'mincho', align: 'center' });
    const hy = top + 16, hpk = p.hp / p.hpMax, hurt = S.lagHp > p.hp + 0.5;
    T.bar(ctx, bx, hy, bw, 7, hpk, { color: T.hpColor(hpk), lag: S.lagHp / p.hpMax });
    T.text(ctx, Math.ceil(p.hp), bx + bw + 8, hy + 8.5, { size: 13, weight: 'bold', color: hpk < 0.28 ? C.coral : hurt ? '#ffd9b0' : C.ivory });
    T.bar(ctx, bx, hy + 13, bw * 0.86, 4, p.mp / p.mpMax, { color: C.mp });
    ctx.globalAlpha = A0 * (p.stm >= p.stmMax - 0.5 ? 0.55 : 1); // 満タンのスタミナは控えめに
    T.bar(ctx, bx, hy + 21, bw * 0.72, 4, p.stm / p.stmMax, { color: p.hunger <= 20 ? '#a59a6a' : C.stm });
    ctx.globalAlpha = A0;
    if (p.hunger <= 50) { // 空腹は、気にした方がよい時だけ
      const c = p.hunger <= 20 ? C.coral : '#e6cf9a';
      T.icon(ctx, 'food', bx + bw * 0.86 + 14, hy + 20, 15, c, { shadow: 1 }); T.text(ctx, Math.round(p.hunger), bx + bw * 0.86 + 24, hy + 24.5, { size: 11, weight: 'bold', color: c });
    }
    let y = top + 50;
    // 効いている技・状態の異常
    let ix = bx + 7, some = false;
    const chip = (icon, color, k, n) => {
      some = true;
      ctx.beginPath(); ctx.arc(ix, y + 5, 10, 0, 7); ctx.fillStyle = 'rgba(8,12,22,.45)'; ctx.fill();
      if (k !== undefined) { ctx.beginPath(); ctx.arc(ix, y + 5, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * G.U.clamp(k, 0, 1)); ctx.lineWidth = 1.6; ctx.strokeStyle = color; ctx.stroke(); }
      T.icon(ctx, icon, ix, y + 5, 14, color, { w: 1.3 });
      if (n) T.text(ctx, n, ix + 9, y + 13, { size: 11, weight: 'bold', align: 'center' });
      ix += 25;
    };
    for (const b of p.buffs) chip(T.skillIcon(b.id), C.teal, b.t / b.dur);
    if (p.curse.level > 0) chip('curse', C.violet, undefined, p.curse.level);
    if (p.statusEf.poison) chip('poison', '#a3e07e');
    if (p.statusEf.bind) chip('bind', '#e8b48a');
    if (some) y += 26;
    if (p.oxygen !== undefined) { // 海の底: 息の残り
      const k = p.oxygen / (45 + p.stats.VIT * 1.5), c = k < 0.3 ? C.coral : '#8fd8ff';
      T.icon(ctx, 'bubble', lx, y + 7, 18, c, { shadow: 1 });
      T.bar(ctx, bx, y + 1, bw, 5, k, { color: c });
      T.text(ctx, `酸素 ${Math.ceil(p.oxygen)}秒${k < 0.3 ? ' 白い泡へ急いで' : ''}`, bx, y + 21, { size: 12, weight: 'bold', color: k < 0.3 ? '#ffd2c4' : C.ivory });
      y += 32;
    }
    S.hudRects.push(Object.assign([L, top, bx + bw + 34 - L, y - top - 2], { solid: true }));

    // ---- 右上: 時刻と月、所持金(縦画面は2段、横画面は1列) ----
    const ph = G.time.moonPhase(), cw = T.text(ctx, G.time.clock(), R, top + 24, { size: 13, weight: 'bold', align: 'right' });
    T.moon(ctx, ph, R - cw - 13, top + 19.5, 6);
    let nw = 0; // 満月と新月の夜だけ、名を添える
    if (G.time.isNight() && (ph === 0 || ph === 4)) nw = 8 + T.text(ctx, G.time.moonName(), R - cw - 25, top + 24, { size: 11, weight: 'bold', align: 'right', color: '#dfe4ff' });
    if (S.money === null) S.money = p.stella;
    S.money = Math.abs(p.stella - S.money) < 1 ? p.stella : S.money + (p.stella - S.money) * 0.14; // 数字は流れるように変わる
    const mx = wide ? R - cw - 36 - nw : R, myy = wide ? top + 24 : top + 43;
    const mw = T.text(ctx, G.U.fmt(Math.round(S.money)), mx, myy, { size: 13, weight: 'bold', align: 'right', color: '#f0d58e' });
    T.icon(ctx, 'coin', mx - mw - 12, myy - 4.5, 15, C.gold, { shadow: 1 });
    if (S.moneyT > 0 && S.moneyAdd > 0) T.text(ctx, `+${G.U.fmt(S.moneyAdd)}`, wide ? mx : mx - mw - 24, wide ? myy + 17 : myy, { size: 12, weight: 'bold', align: 'right', color: '#fff0c0', alpha: Math.min(1, S.moneyT * 2) });
    const rl = Math.min(R - cw - 24 - nw, mx - mw - 22); S.hudRects.push([rl, top, w - rl, wide ? 32 : 50]);

    // ---- 左の列: 次の目的(押すとクエスト画面)。戦い・案内・深海では引っこめる ----
    const zoneTitle = S.banners.length > 0 && wide;
    const chipOn = play && !boss && S.fightT <= 0 && p.oxygen === undefined && !zoneTitle && G.settings.showGuide !== false && S.next;
    S.chipA = chipOn ? Math.min(1, S.chipA + 0.08) : boss ? 0 : Math.max(0, S.chipA - 0.12); // 主の名の帯と同じ場所なので、すぐ下げる
    if (S.chipA > 0 && S.next) {
      const g = S.goal, far = g ? Math.round(G.U.dist(g.x, g.y, p.x, p.y) / 20) : 0;
      const sub = S.next.clear ? '' : g ? `${g.kind === 'exit' && g.label ? `${g.label.split(' - ')[0]}へ ` : ''}${far}m` : 'くわしくは押して確認';
      const lv = S.next.lv ? `目安 Lv${S.next.lv}` : '', low = S.next.lv > p.level, sw = T.width(ctx, sub, T.font(11));
      const maxW = wide ? Math.min(270, w * 0.36) : w * 0.68, tw0 = T.width(ctx, S.next.title, T.font(13, 'bold')), size = tw0 > maxW - 52 ? 12 : 13;
      const tw = Math.min(maxW - 52, T.width(ctx, S.next.title, T.font(size, 'bold')));
      const cw2 = Math.max(tw, sw + (lv ? T.width(ctx, lv, T.font(11, 'bold')) + 12 : 0)) + 52, ch = 44, cy = y + 4, k = S.chipA;
      ctx.globalAlpha = A0 * k;
      const hot = S.goalNew > 0 ? 0.5 + 0.5 * Math.sin(S.time * 5) : 0;
      T.panel(ctx, L - 4, cy, cw2, ch, { r: 12, fill: 'rgba(12,18,32,.34)', line: hot ? `rgba(232,196,106,${0.35 + hot * 0.5})` : 'rgba(214,188,122,.26)' });
      T.icon(ctx, 'next', L + 13, cy + ch / 2, 15, C.gold);
      T.text(ctx, S.next.title, L + 28, cy + (sub ? 18.5 : 27), { size, weight: 'bold', max: maxW - 50 });
      if (sub) T.text(ctx, sub, L + 28, cy + 34.5, { size: 11, color: '#d9c891' });
      if (lv) T.text(ctx, lv, L + 28 + sw + 12, cy + 34.5, { size: 11, weight: 'bold', color: low ? '#ff9d80' : '#d9c891' });
      ctx.globalAlpha = A0;
      if (chipOn) { addClick(L - 4, cy, cw2, ch, () => G.menus.openTab('quests'), 12); S.hudRects.push([L - 4, cy, cw2, ch]); }
      if (chipOn) y = cy + ch;
    }

    // ---- 中央の上: ボス → 拍 → SOS ----
    const cx = w / 2;
    let my = wide ? Math.max(top + 54, boss ? y + 14 : 0) : y + 14, bx0 = 0, sosEnd = 0; // 酸素などの帯があれば、その下
    if (boss) {
      // 横画面: 体力の数字と所持金のあいだ、いちばん上の縁に置く(下げると、剣の間合いで主の頭に掛かる)
      const g0 = bx + bw + 14 + T.width(ctx, Math.ceil(p.hpMax), T.font(13, 'bold')) + 12, g1 = rl - 12, high = wide && g1 - g0 > 190;
      const bbw = high ? Math.min(g1 - g0, 420) : wide ? Math.min(R - L - 56, 420) : (mb ? mb.x - mb.r - 12 : R) - L, uni = boss.def.unique; // 縦画面はメニューの左に収める
      if (high) my = top + 9;
      bx0 = high ? G.U.clamp(cx, g0 + bbw / 2, g1 - bbw / 2) : wide ? cx : L + bbw / 2;
      S.bossLag = S.bossRef === boss ? S.bossLag + (boss.hp / boss.hpMax - S.bossLag) * 0.05 : boss.hp / boss.hpMax; S.bossRef = boss;
      if (boss.def.title) T.text(ctx, boss.def.title, bx0 - bbw / 2, my + 8, { size: 11, weight: 'bold', color: uni ? '#d9c6ff' : '#f0b9a8' });
      // 名は真ん中に。帯が短い時は、肩書きの右へ寄せて名を切らない
      const tw1 = boss.def.title ? T.width(ctx, boss.def.title, T.font(11, 'bold')) + 10 : 0, room = bbw - tw1;
      let ns = 16; while (ns > 12 && T.spaced(ctx, boss.def.name, T.font(ns, 'bold', 'mincho'), 2) > room) ns--;
      const nw1 = Math.min(room, T.spaced(ctx, boss.def.name, T.font(ns, 'bold', 'mincho'), 2));
      T.text(ctx, boss.def.name, Math.max(bx0, bx0 - bbw / 2 + tw1 + nw1 / 2), my + 10, { size: ns, weight: 'bold', face: 'mincho', align: 'center', spacing: 2, max: room + 2 });
      T.bar(ctx, bx0 - bbw / 2, my + 17, bbw, 6, boss.hp / boss.hpMax, { color: boss.untargetable ? '#77819a' : uni ? '#a988ec' : '#e0644a', lag: S.bossLag });
      S.hudRects.push(Object.assign([bx0 - bbw / 2, my - 8, bbw, 34], { solid: true, boss: true })); // 数字もここを避ける
      const arms = boss.untargetable && boss.tents ? boss.tents.filter(x => !x.dead).length : 0;
      if (arms) { // 触手が残る間は、本体に傷を負わせられない
        T.icon(ctx, 'lock', bx0 - 38, my + 33, 14, C.ivory, { shadow: 1 });
        T.text(ctx, `触手 あと${arms}本`, bx0 - 28, my + 37.5, { size: 12, weight: 'bold', color: C.ivory });
        S.hudRects.push(Object.assign([bx0 - 50, my + 24, 110, 18], { solid: true })); // 「効かない」などを、この行に重ねない
        my += 16;
      }
      my += 34;
    }
    if (G.BeatInfo && G.BeatInfo.active) { // 拍: 左右から寄ってくる線が、中央で重なる瞬間
      const ph2 = G.BeatInfo.phase, just = ph2 < 0.14 || ph2 > 0.86, t2 = ph2 < 0.5 ? ph2 * 2 : (1 - ph2) * 2, half = 84;
      T.rule(ctx, cx, my + 22, half * 2.4, just ? '#ffffff' : C.violet, just ? 1 : 0.6);
      for (const s of [-1, 1]) { ctx.fillStyle = just ? '#ffffff' : C.violet; ctx.fillRect(cx + s * (6 + half * t2) - 1.5, my + 14, 3, 16); }
      ctx.beginPath(); ctx.arc(cx, my + 22, just ? 7 : 4.5, 0, 7); ctx.fillStyle = just ? '#ffffff' : 'rgba(196,164,255,.8)'; ctx.fill();
      T.text(ctx, '拍に合わせて', cx, my + 7, { size: 11, weight: 'bold', align: 'center', color: '#e0d2ff' });
      my += 38;
    }
    if (S.sosVisible && p.sosCd <= 0 && p.friends.length && play) {
      const sw = 176, sh = 46, sy = Math.max(my + 4, wide ? 0 : top + 100);
      T.button(ctx, cx - sw / 2, sy, sw, sh, { label: touch ? 'SOSを送る' : 'SOSを送る  H', icon: 'sos', kind: 'danger', r: sh / 2, size: 15, lw: 1.6 + 0.6 * Math.sin(S.time * 6), fn: () => G.game.trySOS() });
      S.hudRects.push([cx - sw / 2, sy, sw, sh]);
      my = sy + sh + 6;
      if (!wide) sosEnd = my;
    }

    // ---- 小さな知らせと、世界の話し声(左の列。主人公には重ねない) ----
    let ty = Math.max(y + 10, boss ? my + 6 : 0, sosEnd); // 横画面でも、主の体力の帯に重ねない
    // はじめの案内: 目的の札の下に、札と同じ左ぞろえで置く。戦うボタンから遠く、主人公にも重ならない
    S.hintA = toward(S.hintA || 0, step && !S.banners.length ? 1 : 0, 0.1);
    if (step) S.hintWas = { ...step };
    if (S.hintA > 0 && S.hintWas && play) ty = drawHint(ctx, w, h, S.hintWas, { L, R, top, wide, y: glide(ty), live: !!step && !S.banners.length });
    else S.hintY = null;
    const colW = wide ? Math.min(270, w * 0.36) : w * 0.7;
    const list = S.toasts.slice(-3), F13 = T.font(13, 'bold');
    S.colR = 0; // 知らせの右端
    for (const t of list) {
      const a = T.inOut(t.t, t.dur), iw = t.icon ? 25 : 0, dx = (1 - T.ease(t.t / 0.22)) * -10;
      ctx.font = F13;
      const tl = wrapLines(ctx, t.text, colW - 24 - iw).slice(0, 3), th = tl.length * 17 + 10, tw = Math.max(...tl.map(l => T.width(ctx, l, F13))) + iw + 40;
      ctx.globalAlpha = A0 * a;
      shade(ctx, L - 14, ty, tw + 24, th, 0.62);
      if (t.icon) T.icon(ctx, t.icon, L + 9 + dx, ty + th / 2, 18, t.key ? C.teal : C.gold);
      tl.forEach((l, k) => T.text(ctx, l, L + iw + dx, ty + 17 + k * 17, { size: 13, weight: 'bold', shadow: 0.7 }));
      ctx.globalAlpha = A0;
      S.hudRects.push([L, ty, tw, th]);
      S.colR = Math.max(S.colR, L + tw);
      ty += th + 4;
    }
    if (!list.length && !boss && !step && S.fightT <= 0 && !S.banners.length && S.chatLog.length) { // 話し声は最新の1つだけ、しばらくで消える
      const f = focus(ctx, w, h), busy = f && f.inRange && f.x - 40 < L + colW && f.x + f.w + 40 > L && f.y - 22 < ty + 34 && f.y + f.h > ty; // 話せる相手の札と重なる時は、話し声の方が引く
      const c = S.chatLog[S.chatLog.length - 1], a = busy ? 0 : Math.min(T.ease(c.t / 0.25), G.U.clamp((9 - c.t) / 1.5, 0, 1));
      if (a > 0) {
        const F = T.font(12); ctx.font = F;
        const cl = wrapLines(ctx, c.text.replace('[SYSTEM] ', ''), colW - 10); if (cl.length > 2) cl[1] = cl[1].slice(0, -1) + '…';
        ctx.globalAlpha = A0 * a * 0.92;
        cl.slice(0, 2).forEach((l, i) => T.text(ctx, l, L, ty + 11 + i * 16, { size: 12, color: c.text.startsWith('[SYSTEM]') ? '#ecd9a4' : '#dcdccf' }));
        ctx.globalAlpha = A0;
        S.hudRects.push([L, ty - 2, colW, Math.min(2, cl.length) * 16 + 2]);
        ty += Math.min(2, cl.length) * 16;
      }
    }

    S.colEnd = ty;
    // ---- 世界の中の案内 ----
    const cluster = ib ? Math.min(ib.x - ib.r, tb('dodge').x - tb('dodge').r) : w;
    const A = { L: si.left, R: wide && touch ? cluster - 4 : w - si.right, freeTop: wide ? top + 74 : Math.max(top + 128, h * 0.21, ty + 34), freeBottom: wide ? h * 0.74 : h * 0.62 };
    if (play && !boss && S.fightT <= 0 && G.settings.showGuide !== false) drawGoal(ctx, w, h, A);
    if (play) drawFocus(ctx, w, h);
    if (play && !p.dead) drawPeril(ctx, w, h);

    if (play && !touch) drawKeys(ctx, w, h, p);
    if (play && touch) drawTouch(ctx, w, h, p);
    drawNotice(ctx, w, h, top, wide);
  };

  // ---- 題字の置き場所: いつもの所が門の名札・立て札・左の知らせ・主人公に掛かる時は、いちばん近い空いた所へよける ----
  const inWay = [];
  const obstacles = (w, h) => {
    inWay.length = 0;
    for (const r of S.hudRects) inWay.push([r[0], r[1], r[0] + r[2], r[1] + r[3]]);
    if (G.input.touchMode) for (const b of G.input.touchButtons) if (!b.off) inWay.push([b.x - b.r, b.y - b.r, b.x + b.r, b.y + b.r]);
    if (G.Labels.hero) inWay.push(G.Labels.hero);
    if (!full3d()) return;
    if (G.gfx.plateRects) G.gfx.plateRects(inWay);
    for (const e of G.world.entities) {
      if (e.kind !== 'prop' || e.dead || (e.type !== 'sign' && e.type !== 'board') || G.U.dist(e.x, e.y, G.player.x, G.player.y) > 260) continue;
      const q = G.R3D.project(e.x, e.y, e.type === 'board' ? 1.6 : 1.45), m = q ? q.scale * 20 : 0; // m: 1m が画面で何pxか
      if (q) inWay.push([q.x - m * (e.type === 'board' ? 1 : 0.6), q.y - m * 0.55, q.x + m * (e.type === 'board' ? 1 : 0.6), q.y + m * 0.45]);
    }
  };
  // b: 知らせ x,y: いつもの所(中央, 上端) half: 幅の半分 tall: 高さ。b.dx b.dy にずらす量を入れ、置けなければ false
  const settle = (b, x, y, half, tall, w, h) => {
    obstacles(w, h);
    const free = (dx, dy, m) => !inWay.some(r => x + dx + half + m > r[0] && x + dx - half - m < r[2] && y + dy + tall + m > r[1] && y + dy - m < r[3]);
    if (b.dx !== undefined && free(b.dx, b.dy, 7)) return true; // 名札は画面の上を動くので、触れる前によけ始める
    const side = Math.max(0, Math.floor((w / 2 - half - 10) / 8)), down = Math.floor((h * 0.3) / 8);
    let best = 1e9, X = 0, Y = 0;
    for (const m of [18, 8]) { // まわりに広く空く所を先に探す
      for (let j = 0; j <= down; j++) for (let i = -side; i <= side; i++) {
        const cost = Math.abs(i) + j * 1.3;
        if (cost < best && free(i * 8, j * 8, m)) { best = cost; X = i * 8; Y = j * 8; }
      }
      if (best < 1e9) break;
    }
    if (best === 1e9) return false;
    b.dx = X; b.dy = Y;
    return true;
  };

  // ---- 大きな知らせ: 場所の名・レベル・クエスト。細い線と明朝の題字だけ ----
  const drawNotice = (ctx, w, h, top, wide) => {
    const b = S.banners[0];
    if (!b || S.worldChangeData) return;
    if (b.kind === 'zone' && G.ui.fighting && b.t > 0.6) b.t = Math.max(b.t, b.dur - 0.5); // 戦いが始まったら、場所の名は早めに引く
    if (b.kind === 'zone' && G.world.bossActive && !G.world.bossActive.dead) { S.banners.shift(); return; } // 大物を前に、場所の名は出さない
    const dur = S.banners.length > 2 ? Math.min(b.dur, 1.9) : b.dur, a = T.inOut(b.t, dur, 0.45, 0.5), rise = (1 - T.ease(b.t / 0.5)) * 10;
    if (a <= 0) return;
    const boss = G.world.bossActive && !G.world.bossActive.dead, zone = b.kind === 'zone', ex = b.kind === 'ex';
    const maxW = Math.min(wide ? w * 0.5 : w - 36, 460), col = ex ? '#e3d4ff' : C.ivory, line = ex ? C.violet : C.gold;
    let size = zone ? 28 : ex ? 20 : 21; const sp = zone ? 6 : 2.5;
    while (size > 16 && T.spaced(ctx, b.title, T.font(size, 'bold', 'mincho'), sp) > maxW) size--;
    ctx.font = T.font(size, 'bold', 'mincho');
    const lines = T.spaced(ctx, b.title, ctx.font, sp) > maxW ? wrapLines(ctx, b.title, maxW * 0.86).slice(0, 2) : [b.title];
    // 縦画面の添え書きは、道の両わきの門札や立て札に掛からない幅で折り返す
    const subs = !b.sub ? [] : wide || T.width(ctx, b.sub, T.font(12)) <= 264 ? [b.sub] : (ctx.font = T.font(12), wrapLines(ctx, b.sub, Math.max(150, T.width(ctx, b.sub, ctx.font) * 0.56)));
    ctx.font = T.font(size, 'bold', 'mincho');
    const half = Math.max(...lines.map(l => T.spaced(ctx, l, ctx.font, sp)), ...subs.map(l => T.width(ctx, l, T.font(12)))) / 2;
    b.y = Math.max(b.y || 0, top + (boss ? wide ? 128 : 170 : wide ? 78 : 150), h * (wide ? 0.25 : 0.235));
    const over = size + (b.eyebrow ? 20 : 2), bh = (b.eyebrow ? 22 : 0) + lines.length * (size + 8) + (b.sub ? 13 + 17 * subs.length : 10), fits = settle(b, w / 2, b.y - over, half, bh + 2, w, h);
    if (!fits && !zone) b.dx = b.dy = 0; // 大事な知らせは、空きが無くても出す
    b.hid = !fits && zone; // 場所の名は、空くまで待つ(update)
    const g = b.gx === undefined ? 1 : Math.min(1, (G.game.frameDt || 1 / 60) * 13); // よけた先へ、すべって動く
    b.gx = (b.gx || 0) + ((b.dx || 0) - (b.gx || 0)) * g; b.gy = (b.gy || 0) + ((b.dy || 0) - (b.gy || 0)) * g;
    const cx = w / 2 + b.gx;
    let y = b.y + b.gy + rise;
    const A0 = ctx.globalAlpha;
    const box = [cx - half - 8, y - over, half * 2 + 16, bh + 6], f = focus(ctx, w, h);
    if (a > 0.3 && !b.hid) S.noticeBox = box; // 名札はここを避ける
    S.noticeK = b.hid ? 0 : a;
    const on = inWay.some(r => r.plate && r.plate[0] < box[0] + box[2] - 6 && r.plate[2] > box[0] + 6 && r.plate[1] < box[1] + box[3] && r.plate[3] > box[1]); // よけきる前に名札が来たら、その間は出さない
    // 重なる札は、題字が消えるまで待つ(drawFocus)。ボタンの出ないパソコンでは、題字の方が引く
    const cover = !G.input.touchMode && f && f.inRange && f.seen && f.x < box[0] + box[2] && f.x + f.w > box[0] && f.y - 20 < box[1] + box[3] && f.y + f.h > box[1];
    b.k = on ? 0 : toward(b.k === undefined ? (b.hid ? 0 : 1) : b.k, b.hid ? 0 : cover ? 0.12 : 1, b.hid ? 0.2 : 0.06);
    ctx.globalAlpha = A0 * a * b.k;
    ctx.save(); // 文字の後ろだけ、ふんわり沈める
    ctx.translate(cx, y - size * 0.4 + bh * 0.25); ctx.scale(maxW * 0.62, bh * 0.9);
    ctx.fillStyle = G.Sprite.memoGrad('noticeShade', () => { const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, 'rgba(6,9,18,.46)'); g.addColorStop(0.55, 'rgba(6,9,18,.22)'); g.addColorStop(1, 'rgba(6,9,18,0)'); return g; });
    ctx.fillRect(-1, -1, 2, 2); ctx.restore();
    if (b.eyebrow) { T.text(ctx, b.eyebrow, cx, y - size - 7, { size: 12, weight: 'bold', align: 'center', spacing: 3, color: ex ? C.violet : C.gold }); }
    for (const l of lines) { T.text(ctx, l, cx, y, { size, weight: 'bold', face: 'mincho', align: 'center', spacing: sp, color: col }); y += size + 8; }
    T.rule(ctx, cx, y - size + 6, (zone ? 220 : 150) * T.ease(b.t / 0.8), line, 0.85);
    subs.forEach((l, i) => T.text(ctx, l, cx, y - size + 28 + i * 17, { size: 12, align: 'center', color: '#e3dfd2', max: w - 28 }));
    ctx.globalAlpha = A0;
  };

  // ---- 操作ボタン(スマホ) ----
  const BTN = {
    attack: { color: C.coral, label: '攻撃' }, dodge: { icon: 'dodge', color: C.teal, label: '回避' }, magic: { icon: 'magic', color: C.violet, label: '魔法' },
    interact: { icon: 'interact', color: '#a89a72', label: '調べる' }, heal: { icon: 'potion', color: C.green || '#8fdc9c', label: '薬' }, menu: { icon: 'menu', color: '#cfcabb', label: 'メニュー' },
  };
  const canPay = (p, sk) => { const c = sk.cost || {}; return !(c.stm && p.stm < c.stm && !p.hasBuff('gen_sprint')) && !(c.mp && p.mp < c.mp); };
  const inLabel = (ctx, s, x, y, color) => T.text(ctx, s, x, y, { size: 11, weight: 'bold', align: 'center', color: color || C.ivory, shadow: 0.6 });
  const drawTouch = (ctx, w, h, p) => {
    const st = G.input.stick;
    if (st) { // 親指の下の輪
      const dx = st.x - st.ox, dy = st.y - st.oy, d = Math.hypot(dx, dy), k = d > 44 ? 44 / d : 1;
      ctx.beginPath(); ctx.arc(st.ox, st.oy, 46, 0, 7); ctx.fillStyle = 'rgba(12,18,32,.20)'; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(244,239,226,.42)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(st.ox + dx * k, st.oy + dy * k, 20, 0, 7); ctx.fillStyle = 'rgba(244,239,226,.34)'; ctx.fill();
      ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(244,239,226,.75)'; ctx.stroke();
    }
    const f = focus(ctx, w, h), weapon = p.equipment.weapon && G.DATA.items[p.equipment.weapon];
    for (const b of G.input.touchButtons) {
      if (b.off) continue;
      const pressed = !!G.input.held(b.action) || b.heldId !== undefined, r = b.r;
      if (b.action.startsWith('skill')) {
        const id = p.hotbar[+b.action.slice(5) - 1], sk = id && G.DATA.skills[id], cd = id ? p.cooldowns[id] : 0;
        if (!sk) { T.disc(ctx, b.x, b.y, r, { icon: 'plus', iconSize: 14, iconColor: 'rgba(244,239,226,.55)', color: 'rgba(200,210,225,.45)', pressed }); continue; }
        T.disc(ctx, b.x, b.y, r, { icon: T.skillIcon(id), iconSize: r * 1.12, iconColor: cd > 0 ? 'rgba(244,239,226,.28)' : undefined, color: sk.type === 'passive' ? 'rgba(143,220,156,.75)' : C.blue, pressed, cd: cd > 0 ? cd / (sk.cd || 1) : 0, off: sk.type !== 'passive' && !(cd > 0) && !canPay(p, sk) });
        if (cd > 0) T.text(ctx, Math.ceil(cd), b.x, b.y + 5, { size: 14, weight: 'bold', align: 'center' });
        continue;
      }
      if (b.action === 'element') {
        const el = G.Magic.ELEMENTS[p.element];
        T.disc(ctx, b.x, b.y, r, { icon: p.element, iconSize: r * 0.95, dy: -r * 0.24, color: el.color, iconColor: el.color, pressed });
        inLabel(ctx, el.name, b.x, b.y + r * 0.72);
        continue;
      }
      const o = { ...BTN[b.action] };
      if (b.action === 'attack') o.icon = weapon && T.has(weapon.wtype) ? weapon.wtype : p.equipment.weapon ? 'sword' : 'fist';
      if (b.action === 'magic') { o.color = (G.Magic.ELEMENTS[p.element] || {}).color || o.color; o.off = !p.magicCharge && p.mp < ((G.Magic.ELEMENTS[p.element] || {}).cost || 0); }
      if (b.action === 'interact' && !(f && f.inRange)) o.off = true; // 物はあるが、主が見ているので手を出せない
      if (b.action === 'interact' && f && f.inRange) { o.icon = f.icon; o.label = f.verb; o.color = C.gold; o.lit = true; o.pulse = 0.5 + 0.5 * Math.sin(S.time * 3.4); o.iconColor = '#ffe9b4'; }
      if (b.action === 'menu') { // 能力を伸ばせる時は、肩に数の印を添える(名前は変えない)
        T.disc(ctx, b.x, b.y, r, { ...o, iconSize: r * 1.05, pressed });
        T.text(ctx, o.label, b.x, b.y + r + 13, { size: 11, weight: 'bold', align: 'center' });
        if (p.statPoints > 0) badge(ctx, b.x - r * 0.74, b.y - r * 0.74, `+${p.statPoints}`);
        continue;
      }
      T.disc(ctx, b.x, b.y, r, { ...o, iconSize: r * (b.action === 'attack' ? 0.92 : 0.86), dy: -r * 0.2, pressed });
      inLabel(ctx, o.label, b.x, b.y + r * 0.62, o.lit ? '#ffe9b4' : o.off ? C.dim : undefined);
    }
    // 枠に入れておくだけで効く技: 押す物ではないので、ボタンの列の左に小さな印だけ
    const row = G.input.touchButtons.find(b => b.action === 'skill1');
    G.Skills.passives().forEach((id, i) => {
      const x = G.input.touchButtons.sx - row.r - 16 - i * 25;
      ctx.beginPath();
      ctx.arc(x, row.y, 10, 0, 7);
      ctx.fillStyle = 'rgba(8,12,22,.42)';
      ctx.fill();
      T.icon(ctx, T.skillIcon(id), x, row.y, 14, '#a9dcb4', { w: 1.3 });
    });
  };
  // 丸の肩に付ける小さな数
  const badge = (ctx, x, y, s) => {
    const w = Math.max(20, T.width(ctx, s, T.font(11, 'bold')) + 10);
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 9, w, 18, 9);
    ctx.fillStyle = C.teal;
    ctx.fill();
    T.text(ctx, s, x, y + 4, { size: 11, weight: 'bold', align: 'center', color: '#0c2a2c', shadow: 0 });
  };

  // ---- パソコン: 技の枠と属性、キーの案内 ----
  const drawKeys = (ctx, w, h, p) => {
    const r = 22, y = h - 40, x0 = w / 2 - 2.2 * 52;
    const slot = (x, key, o, fn) => {
      T.disc(ctx, x, y, r, o); addClick(x - r, y - r, r * 2, r * 2, fn, r);
      T.text(ctx, key, x + 17, y - 14, { size: 11, weight: 'bold', align: 'center', color: C.dim });
    };
    for (let i = 0; i < 4; i++) {
      const id = p.hotbar[i], sk = id && G.DATA.skills[id], cd = id ? p.cooldowns[id] : 0;
      slot(x0 + i * 52, i + 1, sk ? { icon: T.skillIcon(id), iconSize: 24, color: sk.type === 'passive' ? 'rgba(143,220,156,.75)' : C.blue, cd: cd > 0 ? cd / (sk.cd || 1) : 0, off: sk.type !== 'passive' && !(cd > 0) && !canPay(p, sk) } : { color: 'rgba(200,210,225,.45)' }, () => G.Skills.use(p, i));
      if (cd > 0) T.text(ctx, Math.ceil(cd), x0 + i * 52, y + 5, { size: 14, weight: 'bold', align: 'center' });
    }
    const el = G.Magic.ELEMENTS[p.element];
    slot(x0 + 4 * 52 + 14, 'U', { icon: p.element, iconSize: 22, color: el.color, iconColor: el.color }, () => G.Magic.cycleElement(p));
    T.disc(ctx, w - 36, 84, 18, { icon: 'info', iconSize: 20, color: C.dim }); addClick(w - 54, 66, 36, 36, () => G.ui.openManual(), 18);
    if (G.settings.showGuide !== false && w >= 860) { // 細い窓ではスキルの枠に重なるので出さない
      T.text(ctx, 'J 攻撃   K 回避   L 長押し 魔法   E 調べる', w - 16, h - 32, { size: 11, align: 'right', color: C.dim });
      T.text(ctx, '1-4 スキル   M メニュー   右ドラッグ 見回す', w - 16, h - 15, { size: 11, align: 'right', color: C.dim });
    }
  };

  // ---- はじめの案内の絵: 本物のボタンを囲む輪、なぞる指、短いひとこと。どのボタンも隠さない ----
  const ring = (ctx, x, y, r, hold) => {
    for (let i = 0; i < 2; i++) {
      const k = (S.time * 0.7 + i * 0.5) % 1;
      ctx.beginPath(); ctx.arc(x, y, r + 4 + k * 14, 0, 7);
      ctx.lineWidth = 2.4 * (1 - k) + 0.6; ctx.strokeStyle = `rgba(127,224,208,${0.75 * (1 - k)})`; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x, y, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (hold ? Math.min(1, (S.time % 2.2) / 1.5) : 1));
    ctx.lineWidth = 2.4; ctx.strokeStyle = C.teal; ctx.stroke();
  };
  // なぞる指: (x0,y0) から dx,dy だけ動いて、離れて、くり返す
  const ghost = (ctx, x0, y0, path) => {
    const t = (S.time % 2.4) / 2.4, k = T.ease(G.U.clamp((t - 0.12) / 0.6, 0, 1)), a = t < 0.12 ? t / 0.12 : t > 0.82 ? (1 - t) / 0.18 : 1, [dx, dy] = path(k), A0 = ctx.globalAlpha;
    ctx.globalAlpha = A0 * a;
    ctx.beginPath(); ctx.arc(x0, y0, 30, 0, 7); ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(127,224,208,.65)'; ctx.stroke();
    ctx.beginPath(); for (let i = 0; i <= 12; i++) { const [ax, ay] = path(k * i / 12); ctx[i ? 'lineTo' : 'moveTo'](x0 + ax, y0 + ay); }
    ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(127,224,208,.8)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(x0 + dx, y0 + dy, 11, 0, 7); ctx.fillStyle = 'rgba(127,224,208,.35)'; ctx.fill();
    T.icon(ctx, 'finger', x0 + dx + 5, y0 + dy + 15, 36, '#f4fffb', { shadow: 1, w: 1.8 });
    ctx.globalAlpha = A0;
  };
  // はじめの案内の札: 左に話題のボタンと同じ絵、右端の ✕ でこの案内だけを閉じる。置いた場所の下端を返す
  // g: {L, R, top, wide, y(上端), live(いま有効か。消えていく間は押せない)}
  const HINT_ICON = { stick: 'finger', heal: 'potion', dodge: 'dodge', magic: 'magic', interact: 'interact', menu: 'menu' };
  const drawHint = (ctx, w, h, o, g) => {
    const touch = G.input.touchMode, A0 = ctx.globalAlpha, tb = a => G.input.touchButtons.find(q => q.action === a);
    const b = touch && o.btn ? tb(o.btn) : null, mn = tb('menu'), F = T.font(13, 'bold'), F2 = T.font(11), CL = 44, IW = 26;
    ctx.globalAlpha = A0 * o.a * S.hintA;
    // ✕ の中心は、メニューの丸からも 60px 以上はなす
    const room = !touch ? 440 : g.wide ? 270 : Math.min(262, mn.x - mn.r - 60 - 26 - g.L);
    ctx.font = F;
    const ls = wrapLines(ctx, o.title, room - 24 - IW);
    ctx.font = F2;
    const sub = o.sub ? wrapLines(ctx, o.sub, room - 24 - IW) : [];
    const cw = Math.max(...ls.map(l => T.width(ctx, l, F)), ...sub.map(l => T.width(ctx, l, F2))) + 24 + IW, ch = Math.max(44, ls.length * 18 + sub.length * 15 + 14);
    const x = touch ? g.L - 4 : w / 2 - cw / 2 - CL / 2, y = touch ? g.y : h - 112 - ch;
    if (touch && !o.done && g.live) {
      if (o.btn === 'stick' && !G.input.stick) ghost(ctx, w * (g.wide ? 0.14 : 0.24), h * (g.wide ? 0.66 : 0.62), k => [k * 16 * Math.sin(k * 2), -54 * k]);
      if (o.key === 'look') ghost(ctx, w * (g.wide ? 0.68 : 0.80), h * (g.wide ? 0.36 : 0.42), k => [-70 * k, 0]);
      if (b && !b.off) ring(ctx, b.x, b.y, b.r, o.key === 'magic');
    }
    const lineC = o.done ? 'rgba(127,224,208,.9)' : 'rgba(127,224,208,.42)';
    T.panel(ctx, x, y, cw, ch, { r: 12, fill: 'rgba(12,24,34,.62)', line: lineC });
    const weapon = G.DATA.items[G.player.equipment.weapon], skill = G.player.hotbar[0];
    const icon = o.btn === 'attack' ? (weapon && T.has(weapon.wtype) ? weapon.wtype : weapon ? 'sword' : 'fist') : o.btn === 'skill1' && skill ? T.skillIcon(skill) : o.key === 'goal' ? 'next' : o.key === 'look' ? 'finger' : HINT_ICON[o.btn] || 'info';
    T.icon(ctx, icon, x + 11 + IW / 2 - 4, y + ch / 2, 19, C.teal, { w: 1.6 });
    let ty = y + (ch - ls.length * 18 - sub.length * 15) / 2 + 13.5;
    for (const l of ls) { T.text(ctx, l, x + 13 + IW, ty, { size: 13, weight: 'bold', shadow: 0.5, color: o.done ? C.teal : C.ivory }); ty += 18; }
    for (const l of sub) { T.text(ctx, l, x + 13 + IW, ty - 1, { size: 11, shadow: 0.4, color: '#cfd6d2' }); ty += 15; }
    S.hudRects.push([x, y, cw + CL + 4, ch]);
    S.hintBox = { x, y, w: cw + CL + 4, h: ch, at: S.frame };
    const kx = x + cw + 4 + 22, ky = y + ch / 2;
    T.disc(ctx, kx, ky, 22, { icon: 'close', iconSize: 15, iconColor: '#d6dcd8', color: 'rgba(127,224,208,.42)' });
    if (g.live) addClick(kx - 22, ky - 22, 44, 44, closeHint, 22);
    ctx.globalAlpha = A0;
    return touch ? y + ch + 6 : g.y;
  };
  const closeHint = () => {
    G.Hints.dismiss();
    G.audio.sfx('ui');
    if (S.hintTold) return;
    S.hintTold = true; // 全部をやめる道は、一度だけ伝える
    toast('ほかの案内もやめるには、メニューの「設定」で', { icon: 'info' });
  };

  // ---- 世界変化: 景色を沈めて、題字と数行だけ ----
  const drawWorldChange = (ctx, w, h) => {
    const d = S.worldChangeData;
    if (!d) return;
    ctx.fillStyle = `rgba(6,9,18,${Math.min(0.8, d.t * 1.6)})`;
    ctx.fillRect(0, 0, w, h);
    if (d.t < 0.4) return;
    // 本文の行数から全体の高さを出し、低い画面でも「続ける」が文章に重ならず画面内に収まるよう置く
    const a = T.ease((d.t - 0.4) / 0.5), maxW = Math.min(w - 48, 520);
    ctx.font = T.font(14);
    const paras = d.lines.map(line => wrapLines(ctx, T.plain(line), maxW));
    const bodyH = paras.reduce((n, ls) => n + ls.length * 23 + 7, 0);
    const top = Math.max(30, Math.min(h * 0.3, (h - (96 + bodyH + 44)) / 2)) + (1 - a) * 10;
    ctx.globalAlpha = a;
    T.text(ctx, '世界が変わった', w / 2, top, { size: 12, weight: 'bold', align: 'center', spacing: 5, color: C.gold });
    let size = 30; while (size > 18 && T.spaced(ctx, d.title, T.font(size, 'bold', 'mincho'), 4) > w - 40) size--;
    T.text(ctx, d.title, w / 2, top + 46, { size, weight: 'bold', face: 'mincho', align: 'center', spacing: 4 });
    T.rule(ctx, w / 2, top + 62, 240 * T.ease((d.t - 0.4) / 0.9), C.gold, 0.85);
    let y = top + 94;
    for (const ls of paras) {
      for (const l of ls) { T.text(ctx, l, w / 2, y, { size: 14, align: 'center', color: '#dcd9cd' }); y += 23; }
      y += 7;
    }
    if (d.t > WC_HOLD) { // 押しても閉じないうちは「続ける」を見せない
      ctx.globalAlpha = 0.65 + 0.3 * Math.sin(S.time * 3);
      T.text(ctx, G.input.touchMode ? '画面を押して続ける' : 'クリックか E で続ける', w / 2, Math.min(h - 16, Math.max(h * 0.78, y + 20)), { size: 13, weight: 'bold', align: 'center' });
    }
    ctx.globalAlpha = 1;
  };

  // 戦いのさなかの記録を読み込んだ直後。触れるまで世界は止まっている
  const restNote = (ctx, w, h) => {
    const bw = Math.min(300, w - 40), x = w / 2 - bw / 2, y = h * 0.36;
    ctx.fillStyle = 'rgba(8,12,24,.34)'; ctx.fillRect(0, 0, w, h);
    T.panel(ctx, x, y, bw, 74);
    T.text(ctx, '戦いの途中', w / 2, y + 30, { size: 17, weight: 'bold', face: 'mincho', align: 'center', color: C.gold });
    T.text(ctx, G.input.touchMode ? '画面に触れると、動き出す' : 'どれかのキーを押すと、動き出す', w / 2, y + 54, { size: 13, align: 'center' });
  };

  return {
    restNote,
    get worldChangeWaiting() { return S.worldChangeNext.length > 0; }, // 倒れる場面が終わるのを待っている知らせがある
    banner, exBanner, notice, toast, gain, gainMoney, chat, worldChange, holdWorldChange, resetWorldChange, dismissWorldChange, sosHint,
    update, draw, drawWorldChange, drawToasts, wrapText, wrapLines, bar,
    beginClicks, addClick, inShape, handleTap, promptAt, focus,
    tutorStart, tutorNote, tutorMove,
    openManual: () => G.menus.openManual(G.input.touchMode ? [
      '【移動】画面の左側をなぞる。',
      '【見回す】画面の右側をなぞる。指を離すと、その向きのまま止まる。勝手についてきてほしい時は、設定の「視点」で「ゆっくり ついてくる」。',
      '【目で追う】大物との戦いで、体力の帯の下に出る。押すと、相手が画面の外へ出そうな時に、ゆっくり向き直る。離れた敵の体に触れても、始まる。',
      '【攻撃】右下の「攻撃」。近くの敵に自動で向き直る。続けて押すと3連撃。右側の何もない所を短く押しても攻撃できる。',
      '【回避】「回避」。出始めは攻撃が当たらない。敵の攻撃に重ねると「見切り」。',
      '【魔法】「魔法」を長く押して、離すと放つ。輪が内側の線に重なった瞬間がいちばん強い。',
      '【属性】魔導書で2つ以上の属性を覚えると、「魔法」の上に属性のボタンが出る。押すたびに切り替わる。',
      '【スキル】覚えたスキルは、画面下に丸いボタンで並ぶ。メニューの「スキル」で入れ替える。',
      '【調べる・話す】人や物に近づくと、右側に金色のボタンが出る。相手の頭の上の札を押してもよい。',
      '【次の目的】左上の札に行き先と距離が出る。金色の矢印と菱形がその方角。札を押すとメニューの「依頼」が開く。',
      '【仲間】弱らせた敵のそばで「餌をやる」を押すと、食べ物で仲間にできる。交代や別れはメニューの「仲間」。',
      '【メニュー】右上の丸。地図から、行ったことのある街へ移動できる。',
      '【夜と月】夜や満月・新月を待つときは宿屋へ。泊まる時刻を選べる。',
      '【SOS】体力が2割を切ると、画面の上に出る。フレンドが駆けつける。',
    ] : [
      '【移動】WASD / 矢印キー。',
      '【見回す】右ボタンを押したまま動かす。Q と R でも回る。勝手についてきてほしい時は、設定の「視点」で「ゆっくり ついてくる」。',
      '【目で追う】大物との戦いで F。相手が画面の外へ出そうな時に、ゆっくり向き直る。',
      '【攻撃】J か 左クリック。近くの敵に自動で向き直る。続けると3連撃、振っている間に押すと次を予約。',
      '【回避】K / Shift。出始めは攻撃が当たらない。敵の攻撃に重ねると「見切り」。',
      '【魔法】L を長く押して、離すと放つ。輪が内側の線に重なった瞬間がいちばん強い。Uで属性切替。',
      '【スキル】1〜4。メニューの「スキル」で入れ替える。',
      '【調べる・話す】E。頭の上に印が出ている相手が対象。',
      '【次の目的】左上の札に行き先と距離が出る。金色の矢印と菱形がその方角。',
      '【仲間】弱らせた敵のそばで調べると、食べ物で仲間にできる。交代や別れはメニューの「仲間」。',
      '【メニュー】M で開閉(Escでも閉じる)。地図から、行ったことのある街へ移動できる。',
      '【夜と月】夜や満月・新月を待つときは宿屋へ。泊まる時刻を選べる。',
      '【SOS】体力が2割を切ったら H。フレンドが駆けつけて、いっしょに戦ってくれる。',
    ]),
    get chatLog() { return S.chatLog; },
    get hudRects() { return S.hudRects; },
    get toasts() { return S.toasts; },
    get noticeBox() { return S.noticeBox; },
    get goalBox() { return S.goalBox; },
    get noticeK() { return S.noticeK || 0; }, // 大きな題字の濃さ
    get fighting() { return S.fightT > 0; },
    get clickables() { return S.clickables; }, // いま押せる範囲(テストが読む)
  };
})();
