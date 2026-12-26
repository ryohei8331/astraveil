'use strict';
// 会話: 画面の下に低いガラスの板。名前は板の上の縁に、選択肢は大きなボタンで下に並ぶ
// カメラは話し手の顔を画面の上のほうに写すので、板は画面の下半分から出ない。長い文は自動で次の板に送る
G.dialog = (() => {
  const T = G.Theme, C = T.C;
  const SPEED = { slow: 22, normal: 44, fast: 100, now: 1e6 };
  const GUARD = 0.18; // 選択肢が出た直後の、読み進める連打を決定にしない
  let cur = null; // {speaker, lines, idx, charT, hold, onEnd, choices?, sel, t0, seenT}
  let choiceRects = [], press = null, rows_ = 0;
  // 絵文字は使わない。頭の印だけ線画に置き換える
  const MARK = { '✅': ['check', C.teal], '⬜': ['box', C.dim] };
  const strip = s => String(s).replace(/(?![★☆♪♫✅])[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]\s?/gu, '');
  const begin = (speaker, lines, more) => {
    cur = { speaker: strip(speaker), lines: lines.filter(Boolean).map(strip), idx: 0, charT: 0, hold: 0, t: 0, seenT: 0, sel: 0, ...more };
    press = null; choiceRects = [];
    G.game.pushMode('dialog');
  };
  const open = (speaker, lines, onEnd) => begin(speaker, lines, { onEnd });
  // choices: [{label, sub?, icon?, item?, fn, cancel?, danger?}]
  const openChoice = (speaker, lines, choices) => begin(speaker, lines, { choices: choices.map(c => ({ ...c, label: strip(c.label), sub: c.sub && strip(c.sub) })) });
  const finish = cb => {
    const then = cur.then;
    cur = null; choiceRects = []; press = null;
    G.game.popMode('dialog');
    if (then) then();
    if (cb) cb();
  };
  // いまの会話が終わった直後(onEnd より先)に一度だけ呼ぶ
  const after = fn => { if (cur) cur.then = fn; else fn(); };
  const lastLine = () => cur.idx >= cur.lines.length - 1;
  const typed = () => cur.charT >= cur.lines[cur.idx].length;
  const choosing = () => !!(cur && cur.choices && lastLine() && typed());
  const advance = () => {
    if (!cur) return;
    if (!typed()) { cur.charT = cur.lines[cur.idx].length; return; } // 全文表示
    if (cur.choices && lastLine()) return; // 選択待ち
    G.audio.sfx('ui');
    if (lastLine()) { finish(cur.onEnd); return; }
    cur.idx++; cur.charT = 0; cur.hold = 0;
  };
  const commit = i => {
    if (!choosing()) return;
    const c = cur.choices[i === undefined ? cur.sel : i];
    G.audio.sfx('ui');
    finish(c && c.fn);
  };
  const hitChoice = (x, y) => choiceRects.findIndex(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  const type = dt => { // 句読点でひと息おきながら文字を送る
    const line = cur.lines[cur.idx], sp = SPEED[(G.settings && G.settings.textSpeed) || 'normal'] || SPEED.normal;
    if (sp > 1e5) { cur.charT = line.length; return; }
    if (cur.hold > 0) { cur.hold -= dt; return; }
    const a = Math.floor(cur.charT); cur.charT += dt * sp;
    for (let i = a; i < Math.min(line.length - 1, Math.floor(cur.charT)); i++) {
      const w = '。！？!?…—'.includes(line[i]) ? 6 : '、,'.includes(line[i]) ? 2.5 : 0;
      if (w && !'。！？!?…—」』)'.includes(line[i + 1])) { cur.charT = i + 1; cur.hold = w / sp; break; }
    }
  };
  const update = dt => {
    if (!cur) return;
    cur.t += dt;
    if (!typed()) type(dt);
    if (choosing()) {
      cur.seenT += dt;
      const n = cur.choices.length;
      if (G.input.pressed('up') || G.input.pressed('left')) { cur.sel = (cur.sel + n - 1) % n; G.audio.sfx('ui'); }
      if (G.input.pressed('down') || G.input.pressed('right')) { cur.sel = (cur.sel + 1) % n; G.audio.sfx('ui'); }
      // マウスは動かしたときだけ選択を移す(置きっぱなしのカーソルがキー操作を邪魔しない)
      const m = G.input.mouse;
      if (!G.input.touchMode && (m.x !== cur.mx || m.y !== cur.my)) {
        const first = cur.mx === undefined;
        cur.mx = m.x; cur.my = m.y;
        const i = hitChoice(m.x, m.y);
        if (i >= 0 && !first) cur.sel = i;
      }
      if (G.input.pressed('menu')) { const c = cur.choices.findIndex(x => x.cancel); if (c >= 0) { commit(c); return; } }
      if (G.input.pressed('interact') || G.input.pressed('attack')) commit();
      return;
    }
    if (G.input.pressed('interact') || G.input.pressed('attack')) advance();
  };
  // 指: 触れたら光り、同じ選択肢の上で離したら決まる。選択肢の外は何もしない(誤決定防止)
  const pointer = (type_, id, x, y) => {
    if (!cur) return false;
    if (type_ === 'down') { press = { id, who: cur, idx: cur.idx, pick: choosing(), i: choosing() && cur.seenT >= GUARD ? hitChoice(x, y) : -1 }; return true; }
    if (!press || press.id !== id) return false;
    if (type_ === 'move') { if (press.i >= 0 && hitChoice(x, y) !== press.i) press.i = -1; return true; }
    const q = press; press = null;
    if (type_ === 'cancel' || q.who !== cur) return true;
    if (q.pick) { if (q.i >= 0) commit(q.i); } else advance();
    return true;
  };
  // その場で決める呼び口(試験や、指の動きを渡さない所から)
  const handleTap = (x, y) => {
    if (!choosing()) return false;
    const i = hitChoice(x, y);
    if (i >= 0) commit(i);
    return true;
  };

  const SIZE = 16, LH = 26;
  // 板に入りきらない文は、いまの行を2つに割って次へ送る
  const split = (ctx, max, limit) => {
    const line = cur.lines[cur.idx], ls = G.ui.wrapLines(ctx, line, max);
    if (ls.length <= limit) return ls;
    let pos = 0;
    for (let i = 0; i < limit; i++) { pos += ls[i].length; if (line[pos] === '\n') pos++; }
    cur.lines.splice(cur.idx, 1, line.slice(0, pos).replace(/\n$/, ''), line.slice(pos));
    return ls.slice(0, limit);
  };
  const draw = (ctx, w, h) => {
    if (!cur) return;
    const si = G.input.insets || { top: 0, bottom: 0, left: 0, right: 0 }, aw = w - si.left - si.right;
    const wide = h < 440, bw = Math.min(aw - 16, 640), bx = si.left + (aw - bw) / 2, pad = 18, tw = bw - pad * 2;
    const n = cur.choices ? cur.choices.length : 0, k = T.ease(cur.t / 0.2), slide = (1 - k) * 12;
    ctx.save(); ctx.globalAlpha = k;
    ctx.font = T.font(SIZE);
    // 選択肢の並べ方: 縦の画面は1列、5つ以上なら2列。横の画面は顔を隠さないよう低く、3列まで
    const cols = n ? (wide ? (n < 3 || n === 4 ? Math.min(2, n) : 3) : n > 4 ? 2 : 1) : 1, gap = 8, chH = wide ? 46 : 50;
    const chRows = Math.ceil(n / cols), listH = n ? chRows * (chH + gap) + 6 : 0;
    const room = h - si.top - si.bottom - 20, limit = Math.max(2, Math.min(wide ? 3 : 6, Math.floor(((n ? room - listH : room * 0.46) - 44) / LH)));
    const ls = split(ctx, tw, limit), isChoice = choosing();
    // 高さは、この会話でいちばん長い行に合わせて動かさない
    if (cur.sig !== bw + '|' + cur.lines.length) { cur.sig = bw + '|' + cur.lines.length; rows_ = Math.min(limit, Math.max(...cur.lines.map(l => G.ui.wrapLines(ctx, l, tw).length))); }
    const rows = Math.max(ls.length, rows_, n ? 1 : 2), textH = 26 + rows * LH + (n ? 6 : 14);
    const grow = n ? T.ease(cur.seenT / 0.16) : 0, bh = textH + (isChoice ? listH + 4 : 0);
    const by = h - si.bottom - (wide ? 8 : 12) - bh + slide;
    // 板: 縁の金の線は上だけ濃く
    T.panel(ctx, bx, by, bw, bh, { r: 16, fill: 'rgba(10,15,28,.86)', line: 'rgba(214,188,122,.40)' });
    // 名札
    if (cur.speaker) {
      const f = T.font(15, 'bold', 'mincho'), nw = Math.min(tw, T.spaced(ctx, cur.speaker, f, 1) + 30);
      T.panel(ctx, bx + 14, by - 16, nw, 31, { r: 10, fill: 'rgba(30,28,30,.97)', line: 'rgba(232,196,106,.75)' });
      T.text(ctx, cur.speaker, bx + 29, by + 5, { size: 15, weight: 'bold', face: 'mincho', spacing: 1, color: '#ffe9b4', shadow: 0 });
    }
    // 本文
    let left = Math.floor(cur.charT), y = by + 26 + 16;
    const line = cur.lines[cur.idx]; let pos = 0;
    for (const l of ls) {
      const shown = l.slice(0, Math.max(0, left - pos)), m = MARK[[...l][0]];
      pos += l.length; if (line[pos] === '\n') pos++;
      if (m && shown) { T.icon(ctx, m[0], bx + pad + 9, y - 6, 17, m[1]); T.text(ctx, shown.slice([...l][0].length).trim(), bx + pad + 26, y, { size: 15, shadow: 0, color: m[0] === 'check' ? C.teal : C.ivory }); }
      else if (shown) T.text(ctx, shown, bx + pad, y, { size: SIZE, shadow: 0 });
      y += LH;
    }
    choiceRects = [];
    if (isChoice) {
      const cw = (bw - 28 - gap * (cols - 1)) / cols, y0 = by + textH + 2;
      cur.choices.forEach((c, i) => {
        const odd = i === n - 1 && cols === 2 && n % 2 === 1; // 余った最後の1つは横いっぱい
        const x = bx + 14 + (i % cols) * (cw + gap), cy = y0 + Math.floor(i / cols) * (chH + gap), ww = odd ? cw * 2 + gap : cw;
        const sel = i === cur.sel && !G.input.touchMode, dn = press && press.i === i;
        ctx.globalAlpha = k * T.ease((cur.seenT - i * 0.03) / 0.16 + 0.05);
        const kind = c.cancel ? 'ghost' : c.danger ? 'danger' : 'plain';
        T.button(ctx, x, cy, ww, chH, { kind, on: sel, pressed: dn, r: 12, lw: sel ? 1.8 : 1.2 });
        const iw = c.icon || c.item ? 34 : 0, col = c.cancel ? C.dim : C.ivory, tx = x + 14 + iw, two = c.sub && (cols > 1 || T.width(ctx, c.label, T.font(15, 'bold')) + T.width(ctx, c.sub, T.font(12)) + iw + 48 > ww);
        if (c.item && G.Kit) G.Kit.itemPic(ctx, c.item, x + 8, cy + (chH - 36) / 2, 36, { tile: false }); else if (c.icon) T.icon(ctx, c.icon, x + 25, cy + chH / 2, 21, c.danger ? C.coral : c.cancel ? C.dim : C.gold);
        if (c.cancel && !c.icon) T.text(ctx, c.label, x + ww / 2, cy + chH / 2 + 5, { size: 15, weight: 'bold', align: 'center', color: col, shadow: 0, max: ww - 20 });
        else T.text(ctx, c.label, tx, cy + chH / 2 + (two ? -3 : 5), { size: cols > 1 ? 14 : 15, weight: 'bold', color: col, shadow: 0, max: ww - 26 - iw });
        if (c.sub) {
          const sr = ww - 20 - iw, small = T.width(ctx, c.sub, T.font(12)) > sr;
          T.text(ctx, c.sub, two ? tx : x + ww - 14, cy + chH / 2 + (two ? 14 : 5), { size: small ? 11 : 12, color: C.gold, align: two ? 'left' : 'right', shadow: 0, max: sr });
        }
        choiceRects.push({ x, y: cy, w: ww, h: chH });
      });
      ctx.globalAlpha = k * grow;
    } else {
      if (typed()) { // 続きのしるし
        const b = Math.sin(cur.t * 5) * 2, cx = bx + bw - 24, cy = by + bh - 16 + b;
        ctx.beginPath(); ctx.moveTo(cx - 6, cy - 4); ctx.lineTo(cx + 6, cy - 4); ctx.lineTo(cx, cy + 4); ctx.closePath(); ctx.fillStyle = C.gold; ctx.fill();
      }
      if (cur.lines.length > 1 && cur.lines.length < 14) cur.lines.forEach((_, i) => { ctx.beginPath(); ctx.arc(bx + pad + 3 + i * 10, by + bh - 13, i === cur.idx ? 2.6 : 1.8, 0, 7); ctx.fillStyle = i <= cur.idx ? C.gold : 'rgba(244,239,226,.3)'; ctx.fill(); });
    }
    ctx.restore();
  };
  return { open, openChoice, after, advance, update, draw, pointer, handleTap, get speaker() { return cur ? cur.speaker : ''; }, get full() { return !cur || typed(); },
    // いま送っている文字(句読点で息をついている間と、出し終えたあとは空)。口の動きに使う
    get saying() { return !cur || typed() || cur.hold > 0 ? '' : cur.lines[cur.idx][Math.floor(cur.charT)] || ''; }, get choosing() { return choosing(); }, get choiceRects() { return choiceRects; }, get active() { return !!cur; } };
})();
