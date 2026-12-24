'use strict';
// 会話ボックス(タイプライター式)+ 選択肢。文章量と画面サイズに合わせて高さが決まる
G.dialog = (() => {
  const FONT = '"Hiragino Kaku Gothic ProN", sans-serif';
  let cur = null; // {speaker, lines, idx, charT, onEnd, choices?, sel}
  let choiceRects = [];
  const open = (speaker, lines, onEnd) => {
    cur = { speaker, lines: lines.filter(Boolean), idx: 0, charT: 0, onEnd };
    G.game.pushMode('dialog');
  };
  // choices: [{label, sub?, fn, cancel?}]
  const openChoice = (speaker, lines, choices) => {
    cur = { speaker, lines: lines.filter(Boolean), idx: 0, charT: 0, choices, sel: 0 };
    G.game.pushMode('dialog');
  };
  const finish = cb => {
    cur = null; choiceRects = [];
    G.game.popMode('dialog');
    if (cb) cb();
  };
  const lastLine = () => cur.idx >= cur.lines.length - 1;
  const typed = () => cur.charT >= cur.lines[cur.idx].length;
  const choosing = () => !!(cur && cur.choices && lastLine() && typed());
  const advance = () => {
    if (!cur) return;
    if (!typed()) { cur.charT = cur.lines[cur.idx].length; return; } // 全文表示
    if (cur.choices && lastLine()) return; // 選択待ち
    G.audio.sfx('ui');
    if (lastLine()) { finish(cur.onEnd); return; }
    cur.idx++; cur.charT = 0;
  };
  const commit = i => {
    if (!choosing()) return;
    const c = cur.choices[i === undefined ? cur.sel : i];
    G.audio.sfx('ui');
    finish(c && c.fn);
  };
  const hitChoice = (x, y) => choiceRects.findIndex(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  const update = dt => {
    if (!cur) return;
    cur.charT += dt * 40;
    if (choosing()) {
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
  // タップ: 選択肢を押したらその場で決定。選択肢の外は何もしない(誤決定防止)
  const handleTap = (x, y) => {
    if (!choosing()) return false;
    const i = hitChoice(x, y);
    if (i >= 0) commit(i);
    return true;
  };
  const draw = (ctx, w, h) => {
    if (!cur) return;
    const si = G.input.safe ? G.input.safe() : { top: 0, bottom: 0, left: 0, right: 0 };
    const line = cur.lines[cur.idx];
    const isChoice = choosing();
    const bw = Math.min(w - si.left - si.right - 24, 620);
    ctx.font = `14px ${FONT}`;
    const rows = G.ui.wrapLines(ctx, line, bw - 32).length;
    const textH = 36 + rows * 20;
    const n = cur.choices ? cur.choices.length : 0;
    const maxH = h - si.top - si.bottom - 16;
    // 縦に収まらない横画面では2列にする
    const cols = isChoice && textH + n * 50 + 12 > maxH ? 2 : 1;
    const chRows = Math.ceil(n / cols);
    const rowH = isChoice ? Math.min(50, Math.max(34, (maxH - textH - 12) / chRows)) : 0;
    const bh = isChoice ? textH + chRows * rowH + 12 : Math.max(104, textH + 24);
    const bx = si.left + (w - si.left - si.right - bw) / 2;
    const by = Math.max(si.top + 8, h - si.bottom - bh - (h > 500 ? 28 : 8));
    ctx.fillStyle = 'rgba(12,16,26,.95)';
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(148,236,216,.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#94ecd8';
    ctx.font = `bold 13px ${FONT}`;
    ctx.fillText(cur.speaker, bx + 16, by + 22);
    ctx.fillStyle = '#eef2f8';
    ctx.font = `14px ${FONT}`;
    G.ui.wrapText(ctx, line.slice(0, Math.floor(cur.charT)), bx + 16, by + 44, bw - 32, 20);
    choiceRects = [];
    if (isChoice) {
      const gap = 8, cw = (bw - 28 - gap * (cols - 1)) / cols;
      cur.choices.forEach((c, i) => {
        const cx = bx + 14 + (i % cols) * (cw + gap), cy = by + textH + Math.floor(i / cols) * rowH, chh = rowH - 6;
        const sel = i === cur.sel && !G.input.touchMode;
        ctx.fillStyle = sel ? 'rgba(212,175,55,.30)' : (c.cancel ? 'rgba(255,255,255,.04)' : 'rgba(148,236,216,.12)');
        ctx.beginPath(); ctx.roundRect(cx, cy, cw, chh, 8); ctx.fill();
        ctx.strokeStyle = sel ? '#d4af37' : 'rgba(148,236,216,.28)'; ctx.lineWidth = sel ? 1.5 : 1; ctx.stroke();
        ctx.fillStyle = c.cancel ? '#aeb8c8' : '#eef2f8';
        ctx.font = `bold 14px ${FONT}`;
        ctx.fillText(c.label, cx + 12, cy + chh / 2 + (c.sub && cols === 2 ? -2 : 5));
        if (c.sub) {
          ctx.fillStyle = '#ffd75e'; ctx.font = `11px ${FONT}`;
          if (cols === 2) ctx.fillText(c.sub, cx + 12, cy + chh / 2 + 13);
          else { ctx.textAlign = 'right'; ctx.fillText(c.sub, cx + cw - 12, cy + chh / 2 + 4); ctx.textAlign = 'left'; }
        }
        choiceRects.push({ x: cx, y: cy, w: cw, h: chh });
      });
      return;
    }
    if (typed()) { // 続きインジケータ
      ctx.fillStyle = `rgba(148,236,216,${0.5 + 0.5 * Math.sin(Date.now() / 250)})`;
      ctx.beginPath();
      ctx.moveTo(bx + bw - 22, by + bh - 16); ctx.lineTo(bx + bw - 12, by + bh - 16); ctx.lineTo(bx + bw - 17, by + bh - 9);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.font = '10px sans-serif';
    ctx.fillText(`${cur.idx + 1}/${cur.lines.length}${G.input.touchMode ? '  タップで次へ' : ''}`, bx + 16, by + bh - 10);
  };
  return { open, openChoice, advance, update, draw, handleTap, get choosing() { return choosing(); }, get choiceRects() { return choiceRects; }, get active() { return !!cur; } };
})();
