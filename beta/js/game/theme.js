'use strict';
// 画面の見た目の土台: 色・文字・板・ボタン・細い棒・線画のアイコン。HUD もメニューも、ここの部品だけで組む。
//   T.C.gold など            色
//   T.font(14, 'bold')       読む文字(角ゴ) / T.font(24, 'bold', 'mincho') 題字
//   T.text(ctx, 文, x, y, { size, color, weight, face, align, shadow, max, spacing, alpha }) → 幅
//   T.panel(ctx, x, y, w, h, { r, fill, line })          濃紺のガラス板
//   T.button(ctx, x, y, w, h, { label, icon, sub, kind, on, off, size, align, fn })  描いた形そのままが押せる範囲(fn を渡すと登録までする)
//   T.disc(ctx, x, y, r, { icon, color, pressed, cd, lit, off })  丸ボタン
//   T.bar(ctx, x, y, w, h, 割合, { color, to, lag })     細い棒
//   T.icon(ctx, 名前, x, y, 大きさ, 色, { w: 線の太さ })  x, y は中心。名前の一覧は T.names
//   T.moon(ctx, 月齢0-7, x, y, r)                        月の満ち欠け
//   T.addIcons({ 名前: [['s', 'M…'], …] })               絵を足す('s' 線 / 'f' 塗り / 'd' 薄い塗り。24×24 のマス)
G.Theme = (() => {
  const C = {
    ivory: '#f4efe2', dim: '#b9b7ad', faint: '#85877f',
    gold: '#e8c46a', goldSoft: 'rgba(232,196,106,.35)', goldDeep: '#8f7436',
    teal: '#7fe0d0', tealDeep: '#2f7f78',
    coral: '#ff7a5c', coralDeep: '#a8402c',
    violet: '#c4a4ff', blue: '#8fc4ff', green: '#8fdc9c',
    navy: '#0c1220', glass: 'rgba(12,18,32,.74)', glassSoft: 'rgba(12,18,32,.46)', glassDeep: 'rgba(8,12,22,.90)',
    line: 'rgba(214,188,122,.35)', hair: 'rgba(244,239,226,.16)', veil: 'rgba(6,9,18,.62)',
    hp: '#7fd69a', mp: '#7db4f2', stm: '#e2cf86', exp: '#e8c46a',
    fire: '#ff8c42', aqua: '#5eb9ff', gale: '#a8f0c0', terra: '#d2a05e', volt: '#f5e663',
  };
  const FACE = {
    gothic: '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif',
    mincho: '"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif',
  };
  const fonts = new Map();
  const font = (size, weight = '', face = 'gothic') => {
    const k = size + weight + face;
    let f = fonts.get(k);
    if (!f) fonts.set(k, f = `${weight ? weight + ' ' : ''}${size}px ${FACE[face] || face}`);
    return f;
  };

  // ---- 動き: 出るとき・消えるとき。0→1 ----
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const ease = t => { t = clamp01(t); return 1 - (1 - t) ** 3; };
  // 経過 t 秒、全体 dur 秒の知らせの濃さ
  const inOut = (t, dur, a = 0.2, b = 0.35) => Math.min(ease(t / a), clamp01((dur - t) / b));

  // ---- 文字 ----
  const widths = new Map();
  const width = (ctx, str, f) => {
    const k = f + '|' + str;
    let w = widths.get(k);
    if (w === undefined) {
      if (ctx.font !== f) ctx.font = f;
      w = ctx.measureText(str).width || 0;
      if (widths.size > 1500) widths.clear();
      widths.set(k, w);
    }
    return w;
  };
  // 幅に収まらない文は末尾を…にする
  const fit = (ctx, str, max, f) => {
    f = f || ctx.font;
    str = String(str);
    if (width(ctx, str, f) <= max) return str;
    while (str && width(ctx, str + '…', f) > max) str = str.slice(0, -1);
    return str + '…';
  };
  const spaced = (ctx, str, f, sp) => {
    let w = 0;
    for (const ch of str) w += width(ctx, ch, f) + sp;
    return w - sp;
  };
  // 影は、濃さの違う縁取りを2度重ねて作る(ぼかしは Safari で重い)
  const inkRow = (ctx, str, x, y, color, shadow) => {
    if (shadow) {
      ctx.lineJoin = 'round';
      ctx.strokeStyle = `rgba(6,9,18,${0.2 * shadow})`; ctx.lineWidth = 5;
      ctx.strokeText(str, x, y + 0.5);
      ctx.strokeStyle = `rgba(6,9,18,${0.5 * shadow})`; ctx.lineWidth = 2.4;
      ctx.strokeText(str, x, y + 0.5);
    }
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  };
  const text = (ctx, str, x, y, o = {}) => {
    const f = font(o.size || 13, o.weight || '', o.face || 'gothic'), sp = o.spacing || 0, sh = o.shadow === undefined ? 1 : +o.shadow;
    str = String(str);
    if (o.max) str = fit(ctx, str, o.max, f);
    const w = sp ? spaced(ctx, str, f, sp) : width(ctx, str, f);
    const a = ctx.globalAlpha;
    if (o.alpha !== undefined) ctx.globalAlpha = a * o.alpha;
    ctx.font = f;
    if (sp) {
      ctx.textAlign = 'left';
      let cx = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
      if ('letterSpacing' in ctx) { // 字間をそのまま扱えるブラウザでは1度で描く
        ctx.letterSpacing = `${sp}px`;
        inkRow(ctx, str, cx, y, o.color || C.ivory, sh);
        ctx.letterSpacing = '0px';
      } else for (const ch of str) { inkRow(ctx, ch, cx, y, o.color || C.ivory, sh); cx += width(ctx, ch, f) + sp; }
    } else {
      ctx.textAlign = o.align || 'left';
      inkRow(ctx, str, x, y, o.color || C.ivory, sh);
    }
    ctx.textAlign = 'left';
    ctx.globalAlpha = a;
    return w;
  };

  // ---- 板 ----
  const round = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); };
  const panel = (ctx, x, y, w, h, o = {}) => {
    round(ctx, x, y, w, h, o.r === undefined ? 12 : o.r);
    ctx.fillStyle = o.fill || C.glass; ctx.fill();
    if (o.line !== null) { ctx.strokeStyle = o.line || C.line; ctx.lineWidth = o.lw || 1; ctx.stroke(); }
  };
  // 左右へ消えていく細い線
  const rule = (ctx, cx, y, w, color = C.gold, a = 0.7) => {
    const g = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
    g.addColorStop(0, 'rgba(232,196,106,0)'); g.addColorStop(0.5, color); g.addColorStop(1, 'rgba(232,196,106,0)');
    const o = ctx.globalAlpha;
    ctx.globalAlpha = o * a; ctx.fillStyle = g; ctx.fillRect(cx - w / 2, y - 0.5, w, 1); ctx.globalAlpha = o;
  };

  // ---- 棒 ----
  const mix = (a, b, t) => {
    const p = parseInt(a.slice(1), 16), q = parseInt(b.slice(1), 16), m = s => Math.round(((p >> s) & 255) * (1 - t) + ((q >> s) & 255) * t);
    return `rgb(${m(16)},${m(8)},${m(0)})`;
  };
  const hpColor = k => k > 0.55 ? C.hp : k > 0.28 ? mix('#f0b45e', C.hp, (k - 0.28) / 0.27) : mix(C.coral, '#f0b45e', clamp01((k - 0.12) / 0.16));
  const bar = (ctx, x, y, w, h, ratio, o = {}) => {
    const r = h / 2, k = clamp01(ratio || 0);
    round(ctx, x - 1, y - 1, w + 2, h + 2, r + 1);
    ctx.fillStyle = o.back || 'rgba(8,12,22,.55)'; ctx.fill();
    if (o.lag > k) { round(ctx, x, y, Math.max(h, w * clamp01(o.lag)), h, r); ctx.fillStyle = 'rgba(255,236,200,.55)'; ctx.fill(); }
    if (k > 0) {
      round(ctx, x, y, Math.max(h, w * k), h, r); ctx.fillStyle = o.color || C.gold; ctx.fill();
      if (h >= 5) { round(ctx, x + 1, y + 0.8, Math.max(h, w * k) - 2, h * 0.3, r); ctx.fillStyle = 'rgba(255,255,255,.26)'; ctx.fill(); }
    }
  };

  // ---- アイコン(24×24 のマスに描いた線画) ----
  const IC = {
    // 操作
    attack: [['d', 'M20.5 3.5 19.6 8.2 10 17.8 6.2 14 15.8 4.4z'], ['s', 'M20.5 3.5 19.6 8.2 10 17.8 6.2 14 15.8 4.4z M17.2 6.8 8.7 15.3 M4.3 13.3l6.4 6.4 M6.8 17.2 3.5 20.5']],
    dodge: [['s', 'M12.5 5.5 19 12l-6.5 6.5 M7 5.5 13.5 12 7 18.5'], ['s', 'M2.5 9h2.5 M2 12h4 M2.5 15h2.5', 0.6]],
    magic: [['d', 'M11 3.5c.7 5.3 3.2 7.8 8.5 8.5-5.3.7-7.8 3.2-8.5 8.5-.7-5.3-3.2-7.8-8.5-8.5 5.3-.7 7.8-3.2 8.5-8.5z'], ['s', 'M11 3.5c.7 5.3 3.2 7.8 8.5 8.5-5.3.7-7.8 3.2-8.5 8.5-.7-5.3-3.2-7.8-8.5-8.5 5.3-.7 7.8-3.2 8.5-8.5z'], ['f', 'M19.3 2.5c.25 1.9 1 2.7 2.9 2.9-1.9.2-2.650 1-2.9 2.9-.25-1.9-1-2.7-2.9-2.9 1.9-.2 2.650-1 2.9-2.9z']],
    interact: [['d', 'M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0z'], ['s', 'M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0z M15 15l5.5 5.5'], ['s', 'M7.5 10.5a3 3 0 0 1 3-3', 0.6]],
    talk: [['d', 'M5.5 4.5h13a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H12l-4.5 4v-4h-2A2.5 2.5 0 0 1 3 13.5V7a2.5 2.5 0 0 1 2.5-2.5z'], ['s', 'M5.5 4.5h13a2.5 2.5 0 0 1 2.5 2.5v6.5a2.5 2.5 0 0 1-2.5 2.5H12l-4.5 4v-4h-2A2.5 2.5 0 0 1 3 13.5V7a2.5 2.5 0 0 1 2.5-2.5z'], ['f', 'M9 10.3a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0z M13.2 10.3a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0z M17.4 10.3a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0z']],
    menu: [['s', 'M4.5 7h15 M4.5 12h15 M4.5 17h9.5']],
    finger: [['d', 'M9.5 13V4.7a1.7 1.7 0 0 1 3.4 0v6.3l4.7 1c1.5.3 2.3 1.5 2.1 3l-.6 4a3 3 0 0 1-3 2.6h-3.9a3.6 3.6 0 0 1-2.9-1.4l-3.9-5.1c-.6-.8-.5-1.8.2-2.4.7-.6 1.7-.5 2.4.2z'], ['s', 'M9.5 13V4.7a1.7 1.7 0 0 1 3.4 0v6.3l4.7 1c1.5.3 2.3 1.5 2.1 3l-.6 4a3 3 0 0 1-3 2.6h-3.9a3.6 3.6 0 0 1-2.9-1.4l-3.9-5.1c-.6-.8-.5-1.8.2-2.4.7-.6 1.7-.5 2.4.2z']],
    hand: [['s', 'M7.5 12.5V6.7a1.4 1.4 0 0 1 2.8 0v4 M10.3 10.7V4.9a1.4 1.4 0 0 1 2.8 0v5.8 M13.1 10.7V6.2a1.4 1.4 0 0 1 2.8 0v5.3 M15.9 11.5V8.4a1.4 1.4 0 0 1 2.8 0v6.6c0 3.3-2.2 5.7-5.5 5.7-2.7 0-4.3-1.2-5.5-3.3l-3-5c-.4-.7-.2-1.5.4-1.9.7-.4 1.4-.2 1.9.4l1.5 1.9']],
    give: [['s', 'M3 14.5c2-1.8 4-2 6-.8l3 1.3c1.6.7 1.3 2.5-.5 2.5H9 M11.5 17.3l7-3.3c1.7-.7 3 .9 1.7 2.2l-5 4c-1 .7-2 .9-3.2.6l-5-1.3H3'], ['f', 'M12 11.5c-3-2-4-3.4-4-5a2.2 2.2 0 0 1 4-1.3 2.2 2.2 0 0 1 4 1.3c0 1.6-1 3-4 5z']],
    // 属性
    fire: [['d', 'M12.5 2.5c.4 3.7 5.5 5.7 5.5 11a6 6 0 0 1-12 0c0-2.5 1.3-4 2.4-5.3.3 1.3.9 2.1 1.9 2.5-.3-3 .4-6 2.2-8.2z'], ['s', 'M12.5 2.5c.4 3.7 5.5 5.7 5.5 11a6 6 0 0 1-12 0c0-2.5 1.3-4 2.4-5.3.3 1.3.9 2.1 1.9 2.5-.3-3 .4-6 2.2-8.2z M12 19.5a2.5 2.5 0 0 1-2.5-2.6c0-1.5 1.6-2.2 2.5-3.7.9 1.5 2.5 2.2 2.5 3.7a2.5 2.5 0 0 1-2.5 2.6z']],
    aqua: [['d', 'M12 3c3.2 4.3 6 7.3 6 11.2a6 6 0 0 1-12 0C6 10.3 8.8 7.3 12 3z'], ['s', 'M12 3c3.2 4.3 6 7.3 6 11.2a6 6 0 0 1-12 0C6 10.3 8.8 7.3 12 3z M9 14.5a3.2 3.2 0 0 0 2.7 3.1']],
    gale: [['s', 'M3 9h10.3a2.8 2.8 0 1 0-2.7-3.6 M3 13h14.5a2.8 2.8 0 1 1-2.7 3.6 M5 17h5.5a2 2 0 1 1-1.9 2.6']],
    terra: [['d', 'M2.5 19.5 9 7.5l3.2 5 2.8-4 6.5 11z'], ['s', 'M2.5 19.5 9 7.5l3.2 5 2.8-4 6.5 11z M9 7.5l-1.2 5.5 2.5 2.5 M15 8.5l-.5 4.5 2 2.5']],
    volt: [['d', 'M13.8 2.5 5 13.5h5.5L9.2 21.5 19 10h-6z'], ['s', 'M13.8 2.5 5 13.5h5.5L9.2 21.5 19 10h-6z']],
    // 武器・持ち物の種類
    sword: [['d', 'M20.5 3.5 19.6 8.2 10 17.8 6.2 14 15.8 4.4z'], ['s', 'M20.5 3.5 19.6 8.2 10 17.8 6.2 14 15.8 4.4z M4.3 13.3l6.4 6.4 M6.8 17.2 3.5 20.5']],
    dual: [['s', 'M20.5 3.5l-1 4.2L9.3 17.9l-3.2-3.2L16.3 4.5z M4.8 13.7l5.5 5.5 M6.5 17.5l-3 3 M3.5 3.5l1 4.2 4.2 4.2 M3.5 3.5l4.2 1 4.2 4.2 M15.3 12.3l2.6 2.6-3.2 3.2-2.3-2.3 M19.2 13.7l-5.5 5.5 M17.5 17.5l3 3']],
    spear: [['d', 'M20.8 3.2c.3 3.4-.8 5.7-3.3 7.5l-4.2-4.2c1.8-2.5 4.1-3.6 7.5-3.3z'], ['s', 'M20.8 3.2c.3 3.4-.8 5.7-3.3 7.5l-4.2-4.2c1.8-2.5 4.1-3.6 7.5-3.3z M15.4 8.6 3.5 20.5 M11.5 8.8l3.7 3.7']],
    fist: [['d', 'M6 10.5a2 2 0 0 1 2-2h9a2.5 2.5 0 0 1 2.5 2.5v2.5a5 5 0 0 1-5 5H9.5a3.5 3.5 0 0 1-3.5-3.5z'], ['s', 'M6 10.5V8a1.7 1.7 0 0 1 3.3 0 1.7 1.7 0 0 1 3.4 0 1.7 1.7 0 0 1 3.4 0 1.7 1.7 0 0 1 3.4.5v5a5 5 0 0 1-5 5H9.5A3.5 3.5 0 0 1 6 15z M9.3 8v2.5 M12.7 8v2.5 M16.1 8v2.5 M6 12.5h5a1.5 1.5 0 0 1 0 3H9.5 M8 18.5v2.5h7.5v-2.5']],
    weapon: 'sword', armor: [['d', 'M8 3.5 3.5 6v5.5L6.5 12v8.5h11V12l3-.5V6L16 3.5c-.6 2-2 3-4 3s-3.4-1-4-3z'], ['s', 'M8 3.5 3.5 6v5.5L6.5 12v8.5h11V12l3-.5V6L16 3.5c-.6 2-2 3-4 3s-3.4-1-4-3z M12 6.5v14 M6.5 15.5h11']],
    acc: [['d', 'M8.8 3.5h6.4l2.3 3L12 11.3 6.5 6.5z'], ['s', 'M8.8 3.5h6.4l2.3 3L12 11.3 6.5 6.5z M9.3 9.3a6 6 0 1 0 5.4 0']],
    potion: [['d', 'M7.8 14h8.4l1.8 3a3 3 0 0 1-2.6 4.5H8.6A3 3 0 0 1 6 17z'], ['s', 'M9.5 3h5 M10.5 3v5.5L6 17a3 3 0 0 0 2.6 4.5h6.8A3 3 0 0 0 18 17l-4.5-8.5V3 M7.8 14h8.4']],
    food: [['d', 'M14 3.5a6.3 6.3 0 0 1 6.5 6.5c0 4-4 7-7.5 7-1.5 0-2.8-.4-3.7-1.3C8.4 14.8 8 13.5 8 12c0-3.5 2-8.5 6-8.5z'], ['s', 'M14 3.5a6.3 6.3 0 0 1 6.5 6.5c0 4-4 7-7.5 7-1.5 0-2.8-.4-3.7-1.3C8.4 14.8 8 13.5 8 12c0-3.5 2-8.5 6-8.5z M9.3 14.7l-3 3 M6.3 17.7a1.7 1.7 0 1 0-2.6 1.6 1.8 1.8 0 0 0 1 1 1.7 1.7 0 1 0 1.6-2.6z M12 7.5c-.8.9-1.2 2-1.2 3.2']],
    material: [['d', 'M12 3l7.5 4.5v9L12 21l-7.5-4.5v-9z'], ['s', 'M12 3l7.5 4.5v9L12 21l-7.5-4.5v-9z M4.5 7.5 12 12l7.5-4.5 M12 12v9']],
    book: [['d', 'M4.5 5.5a2.5 2.5 0 0 1 2.5-2.5h12.5v14H7a2.5 2.5 0 0 0-2.5 2.5z'], ['s', 'M4.5 19.5V5.5A2.5 2.5 0 0 1 7 3h12.5v14H7a2.5 2.5 0 0 0 0 5h12.5v-5 M9 7.5h6.5']],
    scroll: [['s', 'M8 3.5h10.5a2 2 0 0 1 2 2V8H16 M16 5.5V18a2.5 2.5 0 0 1-2.5 2.5h-8A2.5 2.5 0 0 1 3 18v-1.5h8V18a2.5 2.5 0 0 0 2.5 2.5 M8 3.5a2 2 0 0 0-2 2v11 M18.5 3.5a2.5 2.5 0 0 0-2.5 2.5 M9 8h4 M9 11.5h4']],
    key: [['d', 'M11.5 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0z'], ['s', 'M11.5 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M10.4 10.4l10 10 M15.5 15.5l2.3-2.3 M18.3 18.3l2.2-2.2']],
    gem: [['d', 'M7.5 4.5h9L21 10l-9 10.5L3 10z'], ['s', 'M7.5 4.5h9L21 10l-9 10.5L3 10z M3 10h18 M8.5 10 12 20.5 15.5 10 M7.5 4.5l1 5.5L12 4.5l3.5 5.5 1-5.5']],
    shovel: [['d', 'M12 8.5l3.5 3.5-5.5 5.5c-1.5 1.5-4 2.5-6.5 2.5 0-2.5 1-5 2.5-6.5z'], ['s', 'M12 8.5l3.5 3.5-5.5 5.5c-1.5 1.5-4 2.5-6.5 2.5 0-2.5 1-5 2.5-6.5z M13.7 10.3l5.3-5.3 M16.8 2.8l4.4 4.4']],
    bag: [['d', 'M5 9.5h14l1.2 9.5a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2z'], ['s', 'M5 9.5h14l1.2 9.5a2 2 0 0 1-2 2H5.8a2 2 0 0 1-2-2z M8.5 12V7a3.5 3.5 0 0 1 7 0v5']],
    chest: [['d', 'M3.5 11h17v8.5h-17z'], ['s', 'M3.5 11V8.5a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4V11z M3.5 11h17v8.5h-17z M10 11v3h4v-3']],
    // 場所
    gate: [['d', 'M5 21V10a7 7 0 0 1 14 0v11h-3.5V10.5a3.5 3.5 0 0 0-7 0V21z'], ['s', 'M5 21V10a7 7 0 0 1 14 0v11 M8.5 21V10.5a3.5 3.5 0 0 1 7 0V21 M2.5 21h19']],
    inn: [['s', 'M3 5.5v14 M3 16h18v3.5 M21 16v-2.5a3 3 0 0 0-3-3h-7.5V16'], ['d', 'M10.5 10.5H18a3 3 0 0 1 3 3V16H10.5z'], ['s', 'M8.5 12a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0z']],
    shop: [['d', 'M5 3.5h14L21 9a2.9 2.9 0 0 1-6 0 3 3 0 0 1-6 0 2.9 2.9 0 0 1-6 0z'], ['s', 'M5 3.5h14L21 9a2.9 2.9 0 0 1-6 0 3 3 0 0 1-6 0 2.9 2.9 0 0 1-6 0z M5 13v7.5h14V13 M9.5 20.5v-5h5v5']],
    forge: [['d', 'M7 6h14c0 3.2-2 5-5 5.5V15l2.5 2v2.5H7.5V17l2.5-2v-3.5C6.8 11.5 3.5 10.5 3 7.5h4z'], ['s', 'M7 6h14c0 3.2-2 5-5 5.5V15l2.5 2v2.5H7.5V17l2.5-2v-3.5C6.8 11.5 3.5 10.5 3 7.5h4z']],
    board: [['d', 'M3.5 4.5h17v11h-17z'], ['s', 'M3.5 4.5h17v11h-17z M7 8.2h10 M7 11.7h6.5 M7.5 15.5v5 M16.5 15.5v5']],
    home: [['d', 'M5.5 10.5 12 4.5l6.5 6V20h-13z'], ['s', 'M3 12.5l9-8.5 9 8.5 M5.5 10.5V20h13v-9.5 M10 20v-5.5h4V20']],
    portal: [['s', 'M12 12a1.5 1.5 0 0 1 1.5-1.5c2 0 3 1.7 2.6 3.5-.5 2.2-2.7 3.5-5 3-3-.6-4.6-3.4-3.9-6.3.8-3.3 4-5.2 7.3-4.5 4 .9 6.2 4.8 5.3 8.7']],
    rest: [['d', 'M12 6.5c.3 2.5 3.5 3.8 3.5 7.2a3.5 3.5 0 0 1-7 0c0-1.7.8-2.5 1.5-3.4.2.8.6 1.3 1.2 1.5-.2-2 .1-3.9.8-5.3z'], ['s', 'M12 5.5c.3 2.7 3.8 4 3.8 7.7a3.8 3.8 0 0 1-7.6 0c0-1.7.8-2.7 1.5-3.5.2.9.7 1.4 1.3 1.7-.2-2.1.1-4.3 1-5.9z M4 21l16-4 M4 17l16 4']],
    map: [['d', 'M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z'], ['s', 'M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z M9 4v13.5 M15 6.5V20']],
    compass: [['s', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z'], ['d', 'M16 8l-2.5 5.5L8 16l2.5-5.5z'], ['s', 'M16 8l-2.5 5.5L8 16l2.5-5.5z']],
    flag: [['d', 'M6 4.5c4-2 7 2 12.5 0v8.5c-5.5 2-8.5-2-12.5 0z'], ['s', 'M6 21V3.5 M6 4.5c4-2 7 2 12.5 0v8.5c-5.5 2-8.5-2-12.5 0']],
    // しるし
    quest: [['d', 'M12 2.5 21 12l-9 9.5L3 12z'], ['s', 'M12 2.5 21 12l-9 9.5L3 12z M12 7.5v5.7'], ['f', 'M13.2 16.3a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0z']],
    next: [['f', 'M12 3.5 19.5 12 12 20.5 4.5 12z'], ['s', 'M12 .9 22 12 12 23.1 2 12z', 0.55]],
    skull: [['d', 'M12 3a8.3 8.3 0 0 0-8.3 8.3c0 2.5 1.2 4.5 3.3 5.7v3.5h10V17c2.1-1.2 3.3-3.2 3.3-5.7A8.3 8.3 0 0 0 12 3z'], ['s', 'M12 3a8.3 8.3 0 0 0-8.3 8.3c0 2.5 1.2 4.5 3.3 5.7v3.5h10V17c2.1-1.2 3.3-3.2 3.3-5.7A8.3 8.3 0 0 0 12 3z M10.3 20.5V18 M13.7 20.5V18'], ['f', 'M10.5 11.7a1.9 1.9 0 1 1-3.8 0 1.9 1.9 0 0 1 3.8 0z M17.3 11.7a1.9 1.9 0 1 1-3.8 0 1.9 1.9 0 0 1 3.8 0z M12 13.5l1 2h-2z']],
    crown: [['d', 'M4.8 16 3 7l5.2 3.8L12 4.5l3.8 6.3L21 7l-1.8 9z'], ['s', 'M4.8 16 3 7l5.2 3.8L12 4.5l3.8 6.3L21 7l-1.8 9z M5 19.5h14']],
    lock: [['d', 'M5.5 10.5h13v10h-13z'], ['s', 'M5.5 10.5h13v10h-13z M8.3 10.5V7.7a3.7 3.7 0 0 1 7.4 0v2.8 M12 14v3']],
    unlock: [['d', 'M5.5 10.5h13v10h-13z'], ['s', 'M5.5 10.5h13v10h-13z M8.3 10.5V6.7a3.7 3.7 0 0 1 7.2-1.2 M12 14v3']],
    check: [['s', 'M4.5 12.5l5 5L19.5 7']],
    box: [['s', 'M7 4.5h10a2.5 2.5 0 0 1 2.5 2.5v10a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 17V7A2.5 2.5 0 0 1 7 4.5z']],
    boxon: [['d', 'M7 4.5h10a2.5 2.5 0 0 1 2.5 2.5v10a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 17V7A2.5 2.5 0 0 1 7 4.5z'], ['s', 'M7 4.5h10a2.5 2.5 0 0 1 2.5 2.5v10a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 17V7A2.5 2.5 0 0 1 7 4.5z M8 12.2l3 3 5.2-6']],
    close: [['s', 'M6 6l12 12 M18 6 6 18']], plus: [['s', 'M12 5v14 M5 12h14']], minus: [['s', 'M5 12h14']],
    left: [['s', 'M14.5 5.5 8 12l6.5 6.5']], right: [['s', 'M9.5 5.5 16 12l-6.5 6.5']], up: [['s', 'M5.5 14.5 12 8l6.5 6.5']], down: [['s', 'M5.5 9.5 12 16l6.5-6.5']],
    star: [['d', 'M12 2.5l2.3 7.2 7.2 2.3-7.2 2.3L12 21.5l-2.3-7.2L2.5 12l7.2-2.3z'], ['s', 'M12 2.5l2.3 7.2 7.2 2.3-7.2 2.3L12 21.5l-2.3-7.2L2.5 12l7.2-2.3z']],
    heart: [['d', 'M12 20.5C5 15.8 3.2 12.5 3.2 9A4.6 4.6 0 0 1 12 7.2 4.6 4.6 0 0 1 20.8 9c0 3.5-1.8 6.8-8.8 11.5z'], ['s', 'M12 20.5C5 15.8 3.2 12.5 3.2 9A4.6 4.6 0 0 1 12 7.2 4.6 4.6 0 0 1 20.8 9c0 3.5-1.8 6.8-8.8 11.5z']],
    shield: [['d', 'M12 2.8l8 2.7v6c0 4.7-3.2 8-8 9.8-4.8-1.8-8-5.1-8-9.8v-6z'], ['s', 'M12 2.8l8 2.7v6c0 4.7-3.2 8-8 9.8-4.8-1.8-8-5.1-8-9.8v-6z M12 6.5v11']],
    clock: [['d', 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z'], ['s', 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z M12 7v5l3.5 2.2']],
    coin: [['d', 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z'], ['s', 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z'], ['f', 'M12 6.5c.4 3.6 1.9 5.1 5.5 5.5-3.6.4-5.1 1.9-5.5 5.5-.4-3.6-1.9-5.1-5.5-5.5 3.6-.4 5.1-1.9 5.5-5.5z']],
    moon: [['d', 'M20 14.5A8.7 8.7 0 0 1 9.5 4 8.7 8.7 0 1 0 20 14.5z'], ['s', 'M20 14.5A8.7 8.7 0 0 1 9.5 4 8.7 8.7 0 1 0 20 14.5z']],
    sun: [['d', 'M16.2 12a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 0 1 8.4 0z'], ['s', 'M16.2 12a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 0 1 8.4 0z M12 2.5v2.3 M12 19.2v2.3 M2.5 12h2.3 M19.2 12h2.3 M5.3 5.3l1.6 1.6 M17.1 17.1l1.6 1.6 M18.7 5.3l-1.6 1.6 M6.9 17.1l-1.6 1.6']],
    note: [['s', 'M9 17.5V6l10-2v11.5'], ['f', 'M9 17.5a2.7 2.3 0 1 1-5.4 0 2.7 2.3 0 0 1 5.4 0z M19 15.5a2.7 2.3 0 1 1-5.4 0 2.7 2.3 0 0 1 5.4 0z']],
    paw: [['f', 'M12 11.5c2.5 0 5 3 5 5.5 0 1.7-1.2 2.5-2.5 2.5-1 0-1.7-.4-2.5-.4s-1.5.4-2.5.4C8.2 19.5 7 18.7 7 17c0-2.5 2.5-5.5 5-5.5z M7.3 11.3c0 1.3-.8 2.2-1.8 2.2s-1.9-1-1.9-2.3S4.4 9 5.4 9s1.9 1 1.9 2.3z M20.4 11.2c0 1.3-.9 2.3-1.9 2.3s-1.8-.9-1.8-2.2S17.6 9 18.6 9s1.8.9 1.8 2.2z M11 7c0 1.5-.8 2.5-1.8 2.5S7.3 8.5 7.3 7s.9-2.5 1.9-2.5S11 5.5 11 7z M16.7 7c0 1.5-.9 2.5-1.9 2.5S13 8.5 13 7s.8-2.5 1.8-2.5 1.9 1 1.9 2.5z']],
    leaf: [['d', 'M5 18.5C4 10 9.5 4.3 20.5 4c.3 11-5.5 16-14.5 15z'], ['s', 'M5 18.5C4 10 9.5 4.3 20.5 4c.3 11-5.5 16-14.5 15 M3.5 21c2.5-5.5 6-9 11-11.5']],
    people: [['d', 'M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z M2.5 20c0-3.7 2.7-6 6.5-6s6.5 2.3 6.5 6z'], ['s', 'M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z M2.5 20c0-3.7 2.7-6 6.5-6s6.5 2.3 6.5 6 M15.5 4.7a3.5 3.5 0 0 1 0 6.6 M17.5 14.3c2.5.6 4 2.7 4 5.7']],
    person: [['d', 'M16 7.7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4.5 20.5c0-4 3-6.5 7.5-6.5s7.5 2.5 7.5 6.5z'], ['s', 'M16 7.7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4.5 20.5c0-4 3-6.5 7.5-6.5s7.5 2.5 7.5 6.5']],
    save: [['d', 'M5 4h11l4 4v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z'], ['s', 'M5 4h11l4 4v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M8 4v4.5h7V4 M7.5 20v-6.5h9V20']],
    sound: [['d', 'M3.5 9.5h4L12 5.5v13l-4.5-4h-4z'], ['s', 'M3.5 9.5h4L12 5.5v13l-4.5-4h-4z M15.5 9a4.3 4.3 0 0 1 0 6 M18.3 6.2a8.2 8.2 0 0 1 0 11.6']],
    mute: [['d', 'M3.5 9.5h4L12 5.5v13l-4.5-4h-4z'], ['s', 'M3.5 9.5h4L12 5.5v13l-4.5-4h-4z M16 9.5l5 5 M21 9.5l-5 5']],
    eye: [['s', 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z'], ['f', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z']],
    trash: [['s', 'M4 6.5h16 M9 6.5V4h6v2.5 M6 6.5l1 14h10l1-14 M10 10.5v6 M14 10.5v6']],
    export: [['s', 'M12 15.5V3.5 M7.5 8 12 3.5 16.5 8 M4 14.5v6h16v-6']], import: [['s', 'M12 3.5v12 M7.5 11l4.5 4.5 4.5-4.5 M4 14.5v6h16v-6']],
    refresh: [['s', 'M19.5 12a7.5 7.5 0 1 1-2.3-5.4 M19.7 3.5v4.3h-4.3']],
    info: [['s', 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z M12 11v5.5'], ['f', 'M13.2 7.8a1.2 1.2 0 1 1-2.4 0 1.2 1.2 0 0 1 2.4 0z']],
    warn: [['d', 'M12 3.5 21.5 20h-19z'], ['s', 'M12 3.5 21.5 20h-19z M12 9.5v5'], ['f', 'M13.1 17.2a1.1 1.1 0 1 1-2.2 0 1.1 1.1 0 0 1 2.2 0z']],
    sos: [['s', 'M12 21.5v-8 M9 21.5h6'], ['f', 'M12 4.5c.4 2.6 1.5 3.7 4 4-2.5.4-3.6 1.5-4 4-.4-2.5-1.5-3.6-4-4 2.5-.3 3.6-1.4 4-4z'], ['s', 'M4 8.5h1.5 M18.5 8.5H20 M6.3 2.8l1.1 1.1 M17.7 2.8l-1.1 1.1']],
    camera: [['s', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M3 12c1.5-4 5-6.5 9-6.5 M21 12c-1.5 4-5 6.5-9 6.5 M9.5 3l2.7 2.5L9.7 8.2 M14.5 21l-2.7-2.5 2.5-2.7']],
    // 状態
    poison: [['d', 'M12 3c3.2 4.3 6 7.3 6 11.2a6 6 0 0 1-12 0C6 10.3 8.8 7.3 12 3z'], ['s', 'M12 3c3.2 4.3 6 7.3 6 11.2a6 6 0 0 1-12 0C6 10.3 8.8 7.3 12 3z'], ['f', 'M11 13a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 0 1 2.6 0z M15.6 13a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 0 1 2.6 0z M10 16.5h4v1h-4z']],
    bind: [['s', 'M10 14 14 10 M8.5 11.5l-3 3a3.5 3.5 0 0 0 5 5l3-3 M15.5 12.5l3-3a3.5 3.5 0 0 0-5-5l-3 3']],
    curse: [['s', 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z M7 5 5.5 2.8 M12 3.5V1.2 M17 5l1.5-2.2 M12 18v4 M8 17.5 7 20.5 M16 17.5l1 3'], ['f', 'M12 8.5c1.3 1 1.8 2.2 1.8 3.5s-.5 2.5-1.8 3.5c-1.3-1-1.8-2.2-1.8-3.5s.5-2.5 1.8-3.5z']],
    chill: [['s', 'M12 2.5v19 M3.8 7.2l16.4 9.6 M20.2 7.2 3.8 16.8 M9.5 4.5 12 7l2.5-2.5 M9.5 19.5 12 17l2.5 2.5']],
    stun: [['s', 'M21 13c0 2.5-4 4.5-9 4.5S3 15.5 3 13s4-4.5 9-4.5 9 2 9 4.5z'], ['f', 'M7 5.5l.7 1.8 1.8.7-1.8.7L7 10.5l-.7-1.8L4.5 8l1.8-.7z M17 5l.7 1.8 1.8.7-1.8.7L17 10l-.7-1.8-1.8-.7 1.8-.7z M12 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z']],
    buff: [['s', 'M6 12.5 12 6.5l6 6 M6 18.5l6-6 6 6']],
    bubble: [['s', 'M17 14a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z M20.5 6.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z M9 14a2.5 2.5 0 0 1 2.5-2.5']],
    jump: [['s', 'M12 15.5v-12 M7 8.5l5-5 5 5 M4 20.5c2-2.5 5-3.5 8-3.5s6 1 8 3.5']],
    fang: [['d', 'M4 5c5 2.5 11 2.5 16 0-.5 7-3 12.5-5 14.5-.5-4-1.5-6.5-3-6.5s-2.5 2.5-3 6.5C7 17.5 4.5 12 4 5z'], ['s', 'M4 5c5 2.5 11 2.5 16 0-.5 7-3 12.5-5 14.5-.5-4-1.5-6.5-3-6.5s-2.5 2.5-3 6.5C7 17.5 4.5 12 4 5z']],
    // 技(スキル id と同じ名前)
    tengu: [['d', 'M4 20C5 11 10.5 4.5 20.5 3.5 20 10 17 13 13.5 14.5l1.5 1C12 18.5 8 19.5 4 20z'], ['s', 'M4 20C5 11 10.5 4.5 20.5 3.5 20 10 17 13 13.5 14.5l1.5 1C12 18.5 8 19.5 4 20z M3 21.5 14.5 9.5 M9.5 14.7l-.3-4']],
    oboro: [['s', 'M4 15.5C8.5 14 12.5 10 14 4.5 M7 18.5c5.5-1.5 9.5-5.5 11-11 M11 20.5c4.5-1.3 7.7-4.5 9.3-9.5'], ['s', 'M3 11c2.5-.8 4.7-2.7 5.7-5.5', 0.5]],
    tensen: [['s', 'M19.5 12a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0z M12 2.5v4 M12 17.5v4 M2.5 12h4 M17.5 12h4'], ['f', 'M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z']],
    inertia: [['s', 'M3 18.5c5 1 9.5-.5 11.5-4.5 1.3-2.7 3-4.5 6-5 M17 5.5l3.7 3.3-2.7 4.2 M3 13.5c2.5.3 4.5-.3 6-2 M3 9h3.5']],
    setsuna: [['d', 'M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z'], ['s', 'M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z M12 9v3l2 1.5 M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z']],
    shirogane: [['d', 'M7.5 12.5V6.7a1.4 1.4 0 0 1 2.8 0V4.9a1.4 1.4 0 0 1 2.8 0v1.3a1.4 1.4 0 0 1 2.8 0v2.2a1.4 1.4 0 0 1 2.8 0v6.6c0 3.3-2.2 5.7-5.5 5.7-2.7 0-4.3-1.2-5.5-3.3l-3-5 2.3-1.5z'], ['s', 'M7.5 12.5V6.7a1.4 1.4 0 0 1 2.8 0v4 M10.3 10.7V4.9a1.4 1.4 0 0 1 2.8 0v5.8 M13.1 10.7V6.2a1.4 1.4 0 0 1 2.8 0v5.3 M15.9 11.5V8.4a1.4 1.4 0 0 1 2.8 0v6.6c0 3.3-2.2 5.7-5.5 5.7-2.7 0-4.3-1.2-5.5-3.3l-3-5c-.4-.7-.2-1.5.4-1.9.7-.4 1.4-.2 1.9.4l1.5 1.9']],
    kabegake: [['d', 'M14 21.5V2.5h7v19z'], ['s', 'M14 21.5V2.5 M14 7h4 M16.5 12H21 M14 17h4 M10.5 12.5v-8 M6.5 8l4-4 3 3 M10.5 16.5v1.5 M10.5 21v.5']],
    airrise: [['s', 'M4 20h5 M9.5 15h5 M15 10h5 M12 9V3 M8.8 6 12 2.8 15.2 6']],
    bloodgear: [['d', 'M12 2.5c3.6 4.7 6.5 7.8 6.5 11.8a6.5 6.5 0 0 1-13 0c0-4 2.9-7.1 6.5-11.8z'], ['s', 'M12 2.5c3.6 4.7 6.5 7.8 6.5 11.8a6.5 6.5 0 0 1-13 0c0-4 2.9-7.1 6.5-11.8z M9 16.5l3-3 3 3 M9 12.8l3-3 3 3']],
    utsushimi: [['d', 'M10.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z M1.5 20c0-4 2-6.5 5.5-6.5s5.5 2.5 5.5 6.5z'], ['s', 'M10.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z M1.5 20c0-4 2-6.5 5.5-6.5s5.5 2.5 5.5 6.5'], ['s', 'M14.5 4.5a3.5 3.5 0 1 1 0 6 M15 13.8c4.5-1.3 7.5 1.7 7.5 6.2 M15.5 20h.1 M19 20h.1', 0.55]],
    antigrav: [['s', 'M3 18.5c1.5-1.5 3-1.5 4.5 0s3 1.5 4.5 0 3-1.5 4.5 0 3 1.5 4.5 0 M12 14.5v-11 M8 7.5l4-4 4 4 M5.5 14v-3 M18.5 14v-3']],
    // 固有スキル(型ごと)
    aerial: [['s', 'M19.5 4.5 11 13 M20.5 11l-5 5 M13 3.5l-5 5'], ['d', 'M12.5 16a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0z'], ['s', 'M12.5 16a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0z']],
    mirror: [['d', 'M18 9.5a6 6.5 0 1 1-12 0 6 6.5 0 0 1 12 0z'], ['s', 'M18 9.5a6 6.5 0 1 1-12 0 6 6.5 0 0 1 12 0z M12 16v5.5 M9 21.5h6 M9 9.5c0-1.8 1-3.2 2.5-3.5']],
    bowl: [['d', 'M3 11.5h18a9 8.5 0 0 1-18 0z'], ['s', 'M3 11.5h18a9 8.5 0 0 1-18 0z M9 8c-1-1.5 1-2.5 0-4 M14.5 8c-1-1.5 1-2.5 0-4']],
    candle: [['d', 'M8.5 11h7v10h-7z'], ['s', 'M8.5 11h7v10h-7z M12 11V9 M12 2.5c1.7 2 2.3 3 2.3 4.2a2.3 2.3 0 0 1-4.6 0c0-1.2.6-2.2 2.3-4.2z']],
    bandage: [['s', 'M5 14 14 5a3.5 3.5 0 0 1 5 5l-9 9a3.5 3.5 0 0 1-5-5z M8.5 10.5l5 5 M11 8l5 5']],
    run: [['f', 'M17.5 4.7a2 2 0 1 1-4 0 2 2 0 0 1 4 0z'], ['s', 'M6 10l4-2.5 3.5 1-2.5 5 3.5 2.5-1.5 5 M11 13.5 8.5 17H4.5 M13.5 8.5l2.5 3h3.5']],
  };
  { // 歯車は計算で
    let d = '';
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, p = (r, b) => `${(12 + Math.cos(a + b) * r).toFixed(2)} ${(12 + Math.sin(a + b) * r).toFixed(2)}`;
      d += `${i ? 'L' : 'M'}${p(6.8, -0.3)}L${p(9.4, -0.17)}L${p(9.4, 0.17)}L${p(6.8, 0.3)}`;
    }
    IC.gear = [['d', d + 'z'], ['s', d + 'z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z']];
  }
  const hasPath = typeof Path2D !== 'undefined';
  const paths = new Map();
  const partsOf = name => {
    let p = paths.get(name);
    if (p) return p;
    let src = IC[name];
    while (typeof src === 'string') src = IC[src];
    if (!src) return null;
    paths.set(name, p = src.map(([k, d, a]) => ({ k, p: hasPath ? new Path2D(d) : null, a: a || (k === 'd' ? 0.24 : 1) })));
    return p;
  };
  // x, y は中心、size は一辺の px
  const icon = (ctx, name, x, y, size = 20, color = C.ivory, o = {}) => {
    const ps = partsOf(name);
    if (!ps) return false;
    const s = size / 24, a = ctx.globalAlpha;
    ctx.save();
    ctx.translate(x - size / 2, y - size / 2); ctx.scale(s, s);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.lineWidth = o.w ? o.w / s : Math.max(1.6, 1.35 / s);
    if (o.shadow) { // 明るい景色の上に直に置くとき
      ctx.strokeStyle = `rgba(6,9,18,${0.5 * o.shadow})`;
      const lw = ctx.lineWidth; ctx.lineWidth = lw + 2.4 / s;
      for (const q of ps) if (q.k !== 'd') { if (q.p) ctx.stroke(q.p); }
      ctx.lineWidth = lw;
    }
    ctx.strokeStyle = ctx.fillStyle = color;
    for (const q of ps) {
      ctx.globalAlpha = a * q.a;
      if (!q.p) { ctx.beginPath(); ctx.arc(12, 12, 9, 0, 7); ctx.stroke(); break; } // Path2D の無い環境(試験)では丸だけ
      if (q.k === 's') ctx.stroke(q.p); else ctx.fill(q.p);
    }
    ctx.restore();
    return true;
  };
  const addIcons = o => { for (const k in o) { IC[k] = o[k]; paths.delete(k); } };

  // 月の満ち欠け。0=新月, 4=満月。暗い側もうっすら見せる
  const moon = (ctx, phase, x, y, r, color = '#eef0ff') => {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 7);
    ctx.fillStyle = 'rgba(16,22,40,.75)'; ctx.fill();
    ctx.strokeStyle = 'rgba(226,230,250,.5)'; ctx.lineWidth = Math.max(0.8, r * 0.12); ctx.stroke();
    const p = ((phase % 8) + 8) % 8;
    if (p) {
      const k = Math.cos(p * Math.PI / 4); // 1=新月 … -1=満月
      if (p > 4) ctx.scale(-1, 1); // 欠けていく月は左が光る
      ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
      ctx.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0);
      ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    }
    ctx.restore();
  };

  // ---- ボタン ----
  // kind: 'main'(主役・金) / 'go'(自分の行動・青緑) / 'danger' / 'ghost'(枠だけ) / 既定(落ち着いた板)
  const KIND = {
    main: ['rgba(232,196,106,.20)', 'rgba(232,196,106,.75)', '#ffe9b4'],
    go: ['rgba(127,224,208,.16)', 'rgba(127,224,208,.65)', '#d9fff7'],
    danger: ['rgba(255,122,92,.16)', 'rgba(255,122,92,.60)', '#ffd9ce'],
    ghost: ['rgba(12,18,32,.20)', 'rgba(244,239,226,.24)', C.ivory],
    plain: ['rgba(20,28,46,.66)', 'rgba(214,188,122,.32)', C.ivory],
  };
  const button = (ctx, x, y, w, h, o = {}) => {
    const k = KIND[o.on ? 'main' : o.kind] || KIND.plain, r = o.r === undefined ? Math.min(12, h / 2) : o.r;
    const a = ctx.globalAlpha;
    if (o.off) ctx.globalAlpha = a * 0.42;
    if (o.back !== false && k !== KIND.plain) { round(ctx, x, y, w, h, r); ctx.fillStyle = 'rgba(12,18,32,.62)'; ctx.fill(); } // 景色の上でも読めるように
    round(ctx, x, y, w, h, r);
    ctx.fillStyle = k[0]; ctx.fill();
    ctx.strokeStyle = k[1]; ctx.lineWidth = o.lw || 1.2; ctx.stroke();
    if (o.pressed) { ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fill(); }
    const size = o.size || 14, col = o.color || k[2], f = font(size, o.weight === undefined ? 'bold' : o.weight, o.face || 'gothic');
    const isz = o.icon ? o.iconSize || size + 5 : 0, left = o.align === 'left', pad = o.pad || 14;
    const label = o.label === undefined ? '' : fit(ctx, o.label, w - pad * 2 + 8 - (isz ? isz + 7 : 0), f);
    const lw = label ? width(ctx, label, f) : 0, total = lw + (isz ? isz + (label ? 7 : 0) : 0);
    let tx = left ? x + pad : x + (w - total) / 2;
    const cy = y + h / 2 - (o.sub ? 8 : 0);
    if (isz) { icon(ctx, o.icon, tx + isz / 2, left && o.sub ? y + h / 2 : cy, isz, o.iconColor || col); tx += isz + 7; }
    if (label) { ctx.font = f; ctx.textAlign = 'left'; ctx.fillStyle = col; ctx.fillText(label, tx, cy + size * 0.36); }
    if (o.sub) {
      const sf = font(11), st = fit(ctx, o.sub, w - pad * 2 + 8 - (left && isz ? isz + 7 : 0), sf);
      ctx.font = sf; ctx.fillStyle = o.subColor || C.dim; ctx.textAlign = left ? 'left' : 'center';
      ctx.fillText(st, left ? tx : x + w / 2, cy + size * 0.36 + 17);
    }
    ctx.textAlign = 'left'; ctx.globalAlpha = a;
    if (o.fn && !o.off) G.ui.addClick(x, y, w, h, o.fn, r);
  };
  // 丸ボタン: 暗いガラスの円盤に、その行動の色の輪。r がそのまま押せる半径
  const disc = (ctx, x, y, r, o = {}) => {
    const col = o.color || C.ivory, a = ctx.globalAlpha, press = o.pressed ? 1 : 0;
    if (o.off) ctx.globalAlpha = a * 0.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7);
    ctx.fillStyle = o.lit ? 'rgba(38,34,22,.66)' : 'rgba(12,18,32,.50)'; ctx.fill();
    if (press || o.lit) { ctx.globalAlpha = a * (press ? 0.38 : 0.16 + 0.08 * (o.pulse || 0)); ctx.fillStyle = col; ctx.fill(); ctx.globalAlpha = o.off ? a * 0.5 : a; }
    const lw = o.lw || Math.max(1.6, r * 0.055);
    ctx.beginPath(); ctx.arc(x, y, r - lw / 2, 0, 7); // 輪の外側がちょうど押せる端
    ctx.lineWidth = lw; ctx.strokeStyle = press ? '#ffffff' : col;
    const ra = ctx.globalAlpha; ctx.globalAlpha = ra * (press || o.lit ? 1 : 0.82); ctx.stroke(); ctx.globalAlpha = ra;
    ctx.beginPath(); ctx.arc(x, y, r - lw - 1.6, 0, 7); ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(244,239,226,.14)'; ctx.stroke();
    if (o.icon) icon(ctx, o.icon, x, y + (o.dy || 0), o.iconSize || r * 0.98, o.iconColor || (press ? '#ffffff' : C.ivory), { w: Math.max(1.5, r * 0.052) });
    if (o.cd > 0) { // 待ち時間: 残りの分だけ暗くし、輪で示す
      const e = -Math.PI / 2 + Math.PI * 2 * clamp01(o.cd);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, r - lw, -Math.PI / 2, e); ctx.closePath(); ctx.fillStyle = 'rgba(6,9,18,.62)'; ctx.fill();
    }
    ctx.globalAlpha = a;
  };

  // 体が届くのを待つ光: 足もと(cx, by)の輪と、背たけ tall に立ちのぼる淡い光。r は幅のもと
  const pillar = (ctx, cx, by, r, tall, k, t) => {
    const a = ctx.globalAlpha, p = 0.82 + 0.18 * Math.sin(t * 2.6);
    ctx.save(); ctx.globalAlpha = a * ease(k);
    ctx.beginPath(); ctx.ellipse(cx, by, r * 0.27, r * 0.062, 0, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.34)'; ctx.fill();
    ctx.strokeStyle = 'rgba(214,188,122,.55)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.translate(cx, by); ctx.scale(r * 0.2 / tall, 1);
    const g = ctx.createRadialGradient(0, -tall * 0.48, 0, 0, -tall * 0.48, tall * 0.56);
    g.addColorStop(0, `rgba(150,226,214,${0.34 * p})`); g.addColorStop(0.45, `rgba(127,224,208,${0.15 * p})`); g.addColorStop(1, 'rgba(127,224,208,0)');
    ctx.fillStyle = g; ctx.fillRect(-tall, -tall * 1.05, tall * 2, tall * 1.1);
    ctx.restore();
    for (let i = 0; i < 9; i++) { // 昇る光の粒
      const u = (t * (0.16 + 0.03 * (i % 4)) + i * 0.377) % 1;
      ctx.globalAlpha = a * k * Math.sin(u * Math.PI) * 0.8;
      ctx.beginPath(); ctx.arc(cx + Math.sin(i * 2.4 + u * 3) * r * 0.1, by - u * tall, 1.1 + 0.5 * (i % 3), 0, 7); ctx.fillStyle = '#c9fff2'; ctx.fill();
    }
    ctx.globalAlpha = a;
  };

  // 品物の種類・属性・武器の種類から絵の名前を選ぶ(個別の絵が登録されていればそれを使う)
  const itemIcon = id => {
    if (IC[id]) return id;
    const it = (G.DATA.items || {})[id] || {};
    if (it.type === 'weapon') return IC[it.wtype] ? it.wtype : 'sword';
    return IC[it.type] ? it.type : 'material';
  };

  // データに書かれた絵文字を、いちばん近い線画の名前にする(固有スキルなど、id で引けないもの用)
  const EMO = {
    '☄': 'aerial', '🪞': 'mirror', '🍽': 'bowl', '🕯': 'candle', '🌒': 'moon', '🍂': 'leaf', '💠': 'gem', '🩹': 'bandage', '🏃': 'run', '🗡': 'sword',
    '⚔': 'dual', '🔪': 'dual', '🔱': 'spear', '🥊': 'fist', '🌙': 'moon', '👕': 'armor', '🦺': 'armor', '🛡': 'shield', '🍞': 'food', '🍖': 'food', '🍡': 'food', '🥫': 'food',
    '📋': 'quest', '🛒': 'shop', '⚒': 'forge', '🔮': 'magic', '📖': 'book', '🎣': 'aqua', '🚩': 'flag', '🛏': 'inn', '🌇': 'sun', '🌕': 'moon', '🌑': 'moon', '🌀': 'portal', '🔒': 'lock',
    '⛏': 'shovel', '🔍': 'interact', '♪': 'note', '📜': 'scroll', '💾': 'save', '🗺': 'map', '🎒': 'bag', '⚙': 'gear', '👥': 'people', '🐾': 'paw', '♥': 'heart', '♛': 'crown', '👑': 'crown',
  };
  const glyphOf = str => EMO[String(str || '').replace(/\uFE0F/g, '')] || null;
  // 絵文字を取りのぞいた文(古い文言に混ざっているもの用)
  const PICT = /(?:[\u{1F000}-\u{1FAFF}\u{2600}-\u{2604}\u{2607}-\u{265F}\u{2670}-\u{26FF}\u{2700}-\u{2712}\u{2728}\u{2744}-\u{27BF}\u{2B50}\u{231A}\u{231B}\u{23E9}-\u{23FF}][\uFE0F\u200D]*)+ ?/gu;
  const plain = str => String(str).replace(PICT, '').replace(/\uFE0F/g, '');
  const skillIcon = id => IC[id] ? id : glyphOf(((G.DATA.skills || {})[id] || {}).icon) || 'star';

  return {
    C, FACE, font, text, width, fit, spaced, panel, rule, bar, button, disc, icon, moon, addIcons, itemIcon, skillIcon, glyphOf, plain, round, mix, hpColor, ease, inOut, pillar,
    has: n => !!IC[n], get names() { return Object.keys(IC); },
  };
})();
