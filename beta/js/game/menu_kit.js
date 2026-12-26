'use strict';
// メニューの骨組み。どの画面も同じ決まりで動く:
//   ✕ はいつも右上の同じ位置 / 縦の画面はタブが下、横の画面はタブが上
//   一覧は指で滑る(はずみつき)。8px 動いたら「押す」ではなく「滑らせる」とみなす
//   描いた形がそのまま押せる範囲。滑る一覧からはみ出した部分は押せない
//   裏の世界と3Dの体は js/gfx/stage.js が描く。使えない端末(軽量3D・2D・タイトル)では紺の幕と2Dの絵にする
G.Kit = (() => {
  const T = G.Theme, C = T.C;
  const TAP = 44;
  const S = { t0: 0, now: 0, dt: 0, press: null, scrolls: {}, scrollers: [], drags: [], hits: 0, page: '', pageT: 0, clip: null, party: null, mode: '' };
  const P = {};
  const stage = () => (G.gfx && G.gfx.stage) || null;
  const live = () => { const s = stage(); return !!(s && s.on); };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // ---- 文字の小道具 ----
  const memo = new Map();
  const cached = (key, make) => {
    if (memo.size > 900) memo.clear();
    let v = memo.get(key);
    if (v === undefined) memo.set(key, v = make());
    return v;
  };
  const wrap = (ctx, str, max, size = 13, weight = '', face = 'gothic') => cached(`${size}${weight}${face}|${max | 0}|${str}`, () => {
    ctx.font = T.font(size, weight, face);
    return G.ui.wrapLines(ctx, str, max);
  });
  // 折り返す文章。次の行の基線の y を返す
  const para = (ctx, str, x, y, max, o = {}) => {
    const size = o.size || 13, lh = o.lh || Math.round(size * 1.55);
    for (const l of wrap(ctx, str, max, size, o.weight || '', o.face)) { T.text(ctx, l, x, y, { shadow: 0, ...o, size }); y += lh; }
    return y;
  };
  const text = (ctx, str, x, y, o = {}) => T.text(ctx, str, x, y, o.shadow === undefined ? { ...o, shadow: 0 } : o);

  // ---- 1コマの始まり ----
  const begin = (ctx, w, h) => {
    const t = performance.now() / 1000;
    S.dt = clamp(t - S.now, 0, 0.05); S.now = t;
    if (S.mode !== G.game.mode) { S.mode = G.game.mode; S.press = null; }
    G.ui.beginClicks(); // 下に隠れた画面(タイトルなど)のボタンは反応させない
    S.scrollers.length = 0; S.drags.length = 0;
    const si = G.input.insets, wide = w - si.left - si.right >= 560;
    const aw = w - si.left - si.right, pw = Math.min(aw, wide ? 1000 : 560);
    P.w = w; P.h = h; P.wide = wide;
    P.L = si.left; P.R = w - si.right; P.T = si.top; P.B = h - si.bottom;
    P.x = Math.round(si.left + (aw - pw) / 2) + 10; P.bw = pw - 20;
    P.head = si.top + 4; P.top = P.head + 50; P.bottom = P.B - 8;
    P.k = T.ease((t - S.t0) / 0.2); P.slide = Math.round((1 - P.k) * 10);
    P.glass = live() && !(G.game.modeStack && G.game.modeStack[0] === 'title');
    if (P.glass) {
      // 上下を少し沈めて、見出しとタブを読みやすくする
      const g = G.Sprite.memoGrad(`kit${h}`, () => {
        const q = ctx.createLinearGradient(0, 0, 0, h);
        q.addColorStop(0, 'rgba(6,9,18,.62)'); q.addColorStop(0.16, 'rgba(6,9,18,.10)');
        q.addColorStop(0.8, 'rgba(6,9,18,.10)'); q.addColorStop(1, 'rgba(6,9,18,.66)');
        return q;
      });
      ctx.globalAlpha = P.k; ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    } else {
      ctx.globalAlpha = P.k;
      ctx.fillStyle = 'rgba(9,13,25,.90)'; ctx.fillRect(0, 0, w, h);
    }
    ctx.globalAlpha = P.k;
    return P;
  };
  const end = ctx => { ctx.globalAlpha = 1; };
  const opened = () => { S.t0 = performance.now() / 1000; S.scrolls = {}; S.press = null; S.page = ''; S.party = null; S.waits = {}; };
  // 画面(タブ)が替わるたびに、中身を少し下から現す。0→1
  const pageIn = id => {
    if (S.page !== id) { S.page = id; S.pageT = S.now; }
    return T.ease((S.now - S.pageT) / 0.18);
  };

  // ---- 指 ----
  const inRect = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  const topHit = (list, x, y) => { for (let i = list.length - 1; i >= 0; i--) if (inRect(list[i], x, y)) return list[i]; return null; };
  const OWN = ['menu', 'shop', 'board'];
  const pointer = (type, id, x, y) => {
    const p = S.press;
    if (!OWN.includes(G.game.mode)) { if (p) S.press = null; return !!p && p.id === id; }
    if (type === 'down') {
      if (p) return true; // 2本目の指は受け流す
      const sc = topHit(S.scrollers, x, y), hit = topHit(G.ui.clickables, x, y);
      const caught = !!sc && Math.abs(sc.st.v) > 80; // 滑っている一覧に触れたら、まず止める
      if (sc) sc.st.v = 0;
      S.press = { id, x0: x, y0: y, x, y, t: S.now, hit: caught ? null : hit, sc, drag: topHit(S.drags, x, y), moved: false, vx: 0, vy: 0, at: performance.now(), mode: G.game.mode };
      return true;
    }
    if (!p || p.id !== id) return false;
    const now = performance.now(), ms = Math.max(1, now - p.at);
    if (type === 'move') {
      const dx = x - p.x, dy = y - p.y;
      if (!p.moved && Math.hypot(x - p.x0, y - p.y0) > 8) { p.moved = true; p.hit = null; p.x = x; p.y = y; p.at = now; return true; }
      p.x = x; p.y = y; p.at = now;
      if (!p.moved) return true;
      const f = Math.min(1, ms / 50);
      p.vx += (dx / ms * 1000 - p.vx) * Math.max(0.25, f); p.vy += (dy / ms * 1000 - p.vy) * Math.max(0.25, f);
      if (p.drag) { p.drag.fn(dx, dy, 'move', p); return true; }
      if (p.sc) {
        const st = p.sc.st, out = st.off < 0 || st.off > st.max;
        st.off -= dy * (out ? 0.4 : 1);
      }
      return true;
    }
    S.press = null;
    if (type === 'cancel' || p.mode !== G.game.mode) return true;
    if (p.moved) {
      const still = now - p.at > 80;
      if (p.drag) p.drag.fn(0, 0, 'up', { vx: still ? 0 : p.vx, vy: still ? 0 : p.vy });
      else if (p.sc) p.sc.st.v = still ? 0 : clamp(-p.vy, -3200, 3200);
      return true;
    }
    if (p.hit && inRect(p.hit, x, y)) p.hit.fn();
    return true;
  };
  const wheel = (x, y, d) => {
    if (!OWN.includes(G.game.mode)) return false;
    const sc = topHit(S.scrollers, x, y) || S.scrollers[S.scrollers.length - 1];
    if (sc) { sc.st.v = 0; sc.st.off = clamp(sc.st.off + d, 0, sc.st.max); }
    return true;
  };
  // いま指で押さえている四角か
  const pressed = (x, y, w, h) => {
    const c = S.press && S.press.hit, q = c && (c.full || c);
    return !!q && Math.abs(q.x - x) + Math.abs(q.w - w) + Math.abs(q.h - h) < 3 && Math.abs(q.y - y) < 3 && inRect(c, S.press.x, S.press.y);
  };
  const hover = (x, y, w, h) => {
    const m = G.input.mouse;
    return !G.input.touchMode && m.x >= x && m.x <= x + w && m.y >= y && m.y <= y + h && (!S.clip || inRect(S.clip, m.x, m.y));
  };
  const drag = (x, y, w, h, fn) => S.drags.push({ x, y, w, h, fn });

  // n 番目から後に登録した押せる範囲を、見えている四角の中だけに切り詰める
  const clipFrom = (n, r) => {
    const list = G.ui.clickables;
    for (let i = list.length - 1; i >= n; i--) {
      const c = list[i], x0 = Math.max(c.x, r.x), y0 = Math.max(c.y, r.y), x1 = Math.min(c.x + c.w, r.x + r.w), y1 = Math.min(c.y + c.h, r.y + r.h);
      if (x1 - x0 < 10 || y1 - y0 < 10) { list.splice(i, 1); continue; }
      if (y1 - y0 < c.h || x1 - x0 < c.w) { c.full = { x: c.x, y: c.y, w: c.w, h: c.h }; c.x = x0; c.y = y0; c.w = x1 - x0; c.h = y1 - y0; }
    }
  };

  // ---- 滑る一覧 ----
  // draw(y0, see) は中身を y0 から描き、終わりの y を返す。see(y, h) が偽の行は描かなくてよい
  const scroll = (ctx, id, x, y, w, h, draw, o = {}) => {
    const st = S.scrolls[id] || (S.scrolls[id] = { off: 0, v: 0, max: 0, seen: S.now });
    const held = S.press && S.press.sc && S.press.sc.st === st;
    const keys = (G.input.held('down') ? 1 : 0) - (G.input.held('up') ? 1 : 0);
    if (keys && !S.scrollers.length) st.v = keys * 520;
    if (!held) {
      if (st.v) { st.off += st.v * S.dt; st.v *= Math.exp(-S.dt * (st.off < 0 || st.off > st.max ? 16 : 2.6)); if (Math.abs(st.v) < 6) st.v = 0; }
      const goal = clamp(st.off, 0, st.max);
      if (goal !== st.off) { st.off += (goal - st.off) * (1 - Math.exp(-S.dt * 16)); if (Math.abs(goal - st.off) < 0.4) st.off = goal; }
    }
    if (o.to !== undefined) st.off = clamp(o.to, 0, st.max);
    const off = Math.round(st.off * 2) / 2, clip = { x, y, w, h };
    const keep = S.clip;
    S.clip = clip;
    const n0 = G.ui.clickables.length;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    const bottom = draw(y - off, (ry, rh) => ry + rh > y && ry < y + h);
    st.max = Math.max(0, Math.round(bottom - (y - off) - h));
    if (P.glass && st.max && !o.hard) { // 続きがある側を、すっと溶かす
      ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = 1;
      const edge = (y0, y1, a) => {
        const g = ctx.createLinearGradient(0, y0, 0, y1);
        g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(x, Math.min(y0, y1), w, Math.abs(y1 - y0));
      };
      if (off > 1) edge(y, y + 18, clamp(off / 24, 0, 1));
      if (off < st.max - 1) edge(y + h, y + h - 24, clamp((st.max - off) / 24, 0, 1));
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
    S.clip = keep; clipFrom(n0, clip);
    ctx.globalAlpha = P.k;
    if (st.max) {
      const bh = Math.max(28, h * h / (h + st.max)), by = y + (h - bh) * clamp(off / st.max, 0, 1);
      const busy = held || Math.abs(st.v) > 20 || S.now - st.seen < 1.2;
      if (held || Math.abs(st.v) > 20) st.seen = S.now - 0.6;
      ctx.globalAlpha = P.k * (busy ? 0.75 : 0.3);
      T.round(ctx, x + w + 2, by, 3, bh, 1.5); ctx.fillStyle = C.gold; ctx.fill();
      ctx.globalAlpha = P.k;
    } else if (st.off && !held) st.off = 0;
    S.scrollers.push({ ...clip, st });
    return st;
  };

  // ---- 部品 ----
  const btn = (ctx, x, y, w, h, o) => {
    // 幅が足りなければ、先に印をやめ、次に字を小さくする(「食…」のように切らない)
    if (o.label) {
      const room = w - 2 * (o.pad || 10), lw = s => T.width(ctx, o.label, T.font(s, 'bold')), size = o.size || 15;
      if (lw(size) + (o.icon ? 28 : 0) > room) o = { ...o, icon: undefined, size: lw(size) > room ? Math.max(12, Math.floor(size * room / lw(size))) : size };
    }
    T.button(ctx, x, y, w, h, { ...o, pressed: !!o.fn && pressed(x, y, w, h) });
    if (o.fn && !o.off && hover(x, y, w, h)) { T.round(ctx, x, y, w, h, o.r === undefined ? Math.min(12, h / 2) : o.r); ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.fill(); }
  };
  // 押せる板。中にボタンを重ねてよい(上のボタンが優先)
  const card = (ctx, x, y, w, h, o = {}) => {
    const dn = o.fn && pressed(x, y, w, h);
    T.panel(ctx, x, y, w, h, { r: o.r || 12, fill: o.on ? 'rgba(38,36,30,.80)' : o.fill, line: o.on ? 'rgba(232,196,106,.80)' : o.line === undefined ? 'rgba(214,188,122,.22)' : o.line });
    if (dn || (o.fn && hover(x, y, w, h))) { ctx.fillStyle = `rgba(255,255,255,${dn ? 0.1 : 0.05})`; ctx.fill(); }
    if (o.fn) G.ui.addClick(x, y, w, h, o.fn);
  };
  const go = (fn, sfx = 'ui') => () => { if (sfx) G.audio.sfx(sfx); fn(); };

  const closeBtn = (ctx, fn) => {
    const x = P.x + P.bw - TAP, y = P.head + 2;
    T.panel(ctx, x, y, TAP, TAP, { r: 12, fill: pressed(x, y, TAP, TAP) ? 'rgba(60,54,40,.85)' : 'rgba(12,18,32,.66)', line: 'rgba(232,196,106,.55)' });
    T.icon(ctx, 'close', x + TAP / 2, y + TAP / 2, 22, C.ivory);
    P.closeAt = { x, y };
    G.ui.addClick(x, y, TAP, TAP, fn);
  };
  const stella = (ctx, x, y) => { // 右端 x にそろえて所持金を書く
    const w = T.width(ctx, G.U.fmt(G.player.stella), T.font(15, 'bold'));
    text(ctx, G.U.fmt(G.player.stella), x, y, { size: 15, weight: 'bold', color: C.gold, align: 'right', shadow: 0.8 });
    T.icon(ctx, 'coin', x - w - 13, y - 5, 17, C.gold);
    return w + 26;
  };
  // 見出し。縦の画面では飾り書体の題、右にお金(money)、✕
  const title = (ctx, name, o = {}) => {
    const y = P.head + 31, right = P.x + P.bw - TAP - 12, mw = o.money ? stella(ctx, right, P.head + 30) + 12 : 0;
    let x = P.x + 4;
    if (o.face) { o.face(x, P.head + 2, 44); x += 54; }
    text(ctx, name, x, o.sub ? y - 6 : y, { size: o.size || 20, weight: 'bold', face: 'mincho', spacing: o.sub ? 1 : 3, shadow: 0.8, color: C.ivory });
    if (o.sub) text(ctx, o.sub, x, y + 13, { size: 12, color: C.dim, shadow: 0.8, max: right - mw - x });
  };
  // 主なタブ。縦=下の帯、横=上の1列。tabs: [[id, 名前, 絵, 印]]
  const tabs = (ctx, list, cur, pick) => {
    const n = list.length;
    if (P.wide) {
      const w = (P.bw - TAP - 10) / n, y = P.head + 2;
      list.forEach(([id, label, icon, dot], i) => {
        const x = P.x + i * w, on = id === cur, bw = w - 4;
        T.panel(ctx, x, y, bw, TAP, { r: 11, fill: on ? 'rgba(74,62,34,.80)' : pressed(x, y, bw, TAP) ? 'rgba(50,56,74,.85)' : 'rgba(12,18,32,.58)', line: on ? 'rgba(232,196,106,.85)' : 'rgba(214,188,122,.18)' });
        const size = bw > 70 ? 13 : 12, lw = T.width(ctx, label, T.font(size, on ? 'bold' : '')), both = bw > lw + 34;
        const x0 = x + (bw - lw - (both ? 24 : 0)) / 2;
        if (both) T.icon(ctx, icon, x0 + 9, y + TAP / 2, 18, on ? C.gold : C.dim);
        text(ctx, label, x0 + (both ? 24 : 0), y + TAP / 2 + 5, { size, weight: on ? 'bold' : '', color: on ? '#fff1cf' : C.ivory });
        if (dot) mark(ctx, x + bw - 8, y + 8);
        G.ui.addClick(x, y, bw, TAP, () => pick(id));
      });
      return;
    }
    const h = 54, y = P.B - h - 2, w = (P.R - P.L - 8) / n;
    P.bottom = y - 8;
    T.panel(ctx, P.L + 4, y, P.R - P.L - 8, h, { r: 14, fill: 'rgba(10,15,28,.86)', line: 'rgba(214,188,122,.30)' });
    list.forEach(([id, label, icon, dot], i) => {
      const x = P.L + 4 + i * w, on = id === cur, cx = x + w / 2;
      if (on || pressed(x, y, w, h)) {
        T.round(ctx, x + 2, y + 3, w - 4, h - 6, 11); ctx.fillStyle = on ? 'rgba(232,196,106,.17)' : 'rgba(255,255,255,.08)'; ctx.fill();
      }
      T.icon(ctx, icon, cx, y + 19, 21, on ? C.gold : C.dim);
      text(ctx, label, cx, y + 44, { size: 11, weight: on ? 'bold' : '', color: on ? '#fff1cf' : C.dim, align: 'center', max: w - 2 });
      if (dot) mark(ctx, cx + 13, y + 10);
      G.ui.addClick(x, y, w, h, () => pick(id));
    });
  };
  const mark = (ctx, x, y) => { ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fillStyle = C.teal; ctx.fill(); ctx.strokeStyle = 'rgba(8,12,22,.9)'; ctx.lineWidth = 1.5; ctx.stroke(); };
  // 小さな切り替え(1つを選ぶ)。list: [[id, 名前, 絵?]]
  const segs = (ctx, x, y, w, list, cur, pick, o = {}) => {
    const h = o.h || TAP, n = list.length, cw = w / n;
    T.panel(ctx, x, y, w, h, { r: 12, fill: 'rgba(10,15,28,.66)', line: 'rgba(214,188,122,.24)' });
    list.forEach(([id, label, icon], i) => {
      const cx = x + i * cw, on = id === cur;
      if (on || pressed(cx, y, cw, h)) { T.round(ctx, cx + 2, y + 2, cw - 4, h - 4, 10); ctx.fillStyle = on ? 'rgba(232,196,106,.22)' : 'rgba(255,255,255,.08)'; ctx.fill(); if (on) { ctx.strokeStyle = 'rgba(232,196,106,.7)'; ctx.lineWidth = 1; ctx.stroke(); } }
      const size = o.size || 13, f = T.font(size, on ? 'bold' : ''), lw = T.width(ctx, label, f), iw = icon && cw > lw + 34 ? 22 : 0;
      const x0 = cx + (cw - Math.min(cw - 8, lw + iw)) / 2;
      if (iw) T.icon(ctx, icon, x0 + 8, y + h / 2, 17, on ? C.gold : C.dim);
      text(ctx, label, x0 + iw, y + h / 2 + size * 0.36, { size, weight: on ? 'bold' : '', color: on ? '#fff1cf' : C.dim, max: cw - 8 - iw });
      G.ui.addClick(cx, y, cw, h, () => pick(id));
    });
    return y + h;
  };
  // 区切りの見出し
  const head = (ctx, x, y, w, label, o = {}) => {
    if (o.icon) T.icon(ctx, o.icon, x + 9, y + 9, 17, o.color || C.gold);
    const lw = text(ctx, label, x + (o.icon ? 24 : 2), y + 14, { size: 13, weight: 'bold', color: o.color || C.gold, spacing: 1, shadow: 0.8 });
    const x0 = x + (o.icon ? 24 : 2) + lw + 10, x1 = x + w - (o.right ? T.width(ctx, o.right, T.font(12)) + 12 : 0);
    if (x1 > x0) { ctx.fillStyle = 'rgba(214,188,122,.28)'; ctx.fillRect(x0, y + 9, x1 - x0, 1); }
    if (o.right) text(ctx, o.right, x + w - 2, y + 14, { size: 12, color: C.dim, align: 'right', shadow: 0.8 });
    return y + 24;
  };
  const toggle = (ctx, x, y, w, h, label, on, fn, sub) => {
    card(ctx, x, y, w, h, { fn });
    text(ctx, label, x + 14, y + (sub ? h / 2 - 3 : h / 2 + 5), { size: 14, max: w - 80 });
    if (sub) text(ctx, sub, x + 14, y + h / 2 + 14, { size: 11, color: C.dim, max: w - 80 });
    const sw = 42, sh = 24, sx = x + w - sw - 12, sy = y + (h - sh) / 2;
    T.round(ctx, sx, sy, sw, sh, 12); ctx.fillStyle = on ? 'rgba(127,224,208,.55)' : 'rgba(244,239,226,.14)'; ctx.fill();
    ctx.strokeStyle = on ? C.teal : 'rgba(244,239,226,.35)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.arc(on ? sx + sw - 12 : sx + 12, sy + 12, 8.5, 0, 7); ctx.fillStyle = on ? '#f4fffc' : '#a9a89f'; ctx.fill();
  };

  // ---- 絵 ----
  const TINT = { weapon: '120,140,170', armor: '120,130,160', acc: '150,120,170', food: '170,120,70', potion: '90,150,140', scroll: '170,140,90', tome: '100,110,180', material: '110,130,110', key: '190,150,70' };
  // 品物の絵。3Dの形を写した絵が届くまで(届かない端末では、ずっと)線画を出す
  const itemPic = (ctx, id, x, y, size, o = {}) => {
    const it = G.DATA.items[id] || {}, st = stage(), tint = TINT[it.type] || '120,130,150';
    if (o.tile !== false) {
      T.round(ctx, x, y, size, size, Math.min(12, size * 0.2));
      ctx.fillStyle = `rgba(${tint},.20)`; ctx.fill();
      ctx.strokeStyle = o.on ? C.gold : `rgba(${tint},.42)`; ctx.lineWidth = o.on ? 1.6 : 1; ctx.stroke();
    }
    const pic = st && st.picture && st.picture('item', id), a = ctx.globalAlpha;
    const f = pic ? clamp(st.since('item', id) / 0.25, 0, 1) : 0;
    if (f < 1) { ctx.globalAlpha = a * (1 - f) * (o.dim ? 0.4 : 0.85); T.icon(ctx, T.itemIcon(id), x + size / 2, y + size / 2, size * 0.56, `rgb(${tint.split(',').map(v => Math.min(255, +v + 70)).join(',')})`); }
    if (f > 0) { ctx.globalAlpha = a * f * (o.dim ? 0.4 : 1); ctx.drawImage(pic, x + size * 0.04, y + size * 0.04, size * 0.92, size * 0.92); }
    ctx.globalAlpha = a;
    const sk = it.type === 'scroll' && it.skillId;
    if (sk && size >= 44) { // どの技の書か、角の印で分かるように
      const r = size * 0.2, cx = x + size - r - 1, cy = y + size - r - 1;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fillStyle = 'rgba(10,15,28,.92)'; ctx.fill(); ctx.strokeStyle = C.gold; ctx.lineWidth = 1; ctx.stroke();
      T.icon(ctx, skillIcon(sk), cx, cy, r * 1.35, C.gold);
    }
  };
  const skillIcon = id => T.skillIcon ? T.skillIcon(id) : T.has(id) ? id : 'star';
  // 顔の絵(人・仲間・敵)
  const face = (ctx, kind, id, x, y, size, o = {}) => {
    const st = stage(), a = ctx.globalAlpha;
    T.round(ctx, x, y, size, size, Math.min(12, size * 0.24)); ctx.fillStyle = 'rgba(90,110,140,.24)'; ctx.fill();
    const pic = st && st.picture && st.picture(kind, id, kind === 'npc' ? { kind, id } : { kind, defId: id }), f = pic ? clamp(st.since(kind, id) / 0.25, 0, 1) : 0;
    if (f < 1) {
      ctx.globalAlpha = a * (1 - f);
      const def = kind === 'npc' ? null : G.DATA.enemies[id];
      if (st && st.picture) T.icon(ctx, kind === 'npc' ? 'person' : 'paw', x + size / 2, y + size / 2, size * 0.46, 'rgba(185,183,173,.5)'); // 絵が届くまで
      else if (def && def.color) {
        const r = size * 0.27, cx = x + size / 2, cy = y + size / 2;
        ctx.fillStyle = def.color; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
        for (const s of [-1, 1]) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx + s * r * 0.38, cy, r * 0.24, 0, 7); ctx.fill(); ctx.fillStyle = '#1c1822'; ctx.beginPath(); ctx.arc(cx + s * r * 0.38, cy, r * 0.13, 0, 7); ctx.fill(); }
      } else T.icon(ctx, 'person', x + size / 2, y + size / 2, size * 0.6, C.dim);
    }
    if (f > 0) {
      ctx.globalAlpha = a * f; ctx.save();
      T.round(ctx, x, y, size, size, Math.min(12, size * 0.24)); ctx.clip();
      ctx.drawImage(pic, x, y, size, size); ctx.restore();
    }
    ctx.globalAlpha = a;
    T.round(ctx, x, y, size, size, Math.min(12, size * 0.24)); ctx.strokeStyle = o.on ? C.gold : 'rgba(214,188,122,.4)'; ctx.lineWidth = o.on ? 1.6 : 1; ctx.stroke();
  };

  // 3Dの体が届くまでの舞台: 足もとの輪と、人の背たけに立ちのぼる淡い光。届いたら、体と入れ替わりに消える
  // (フル3Dの画面では、平たい2Dの絵を代わりに出さない)
  const waitFor = (ctx, id, x, y, w, h, ok) => {
    const q = S.waits || (S.waits = {}), was = q[id];
    if (ok && !was) return;
    const k = q[id] = clamp((was || 0) + (ok ? -S.dt / 0.25 : S.dt / 0.3), 0, 1);
    if (k <= 0) { delete q[id]; return; }
    T.pillar(ctx, x + w / 2, y + h * 0.86, Math.min(w, h), h * 0.66, k, S.now);
  };

  // ---- 3Dの体 ----
  // 四角の中に体を立たせ、指で回せるようにする。3Dの舞台がない端末では2Dの絵を大きく描く
  const body = (ctx, id, x, y, w, h, o) => {
    const st = stage();
    if (P.glass) {
      const ok = st.show(id, { ...o, x, y, w, h, alpha: P.k * (o.alpha === undefined ? 1 : o.alpha) });
      if (!o.fixed) drag(x, y, w, h, (dx, dy, phase, v) => { S.turned = true; if (phase === 'move') st.turn(id, dx, 0); else st.turn(id, 0, v.vx); });
      if (ok || !(st.failed && st.failed(id))) { waitFor(ctx, id, x, y, w, h, ok); return ok; }
    } else if (st && st.coming && !(G.game.modeStack && G.game.modeStack[0] === 'title')) { waitFor(ctx, id, x, y, w, h, false); return false; }
    const cx = x + w / 2, by = y + h * 0.86, e = o.e;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(cx, by, Math.min(w, h) * 0.26, Math.min(w, h) * 0.06, 0, 0, 7); ctx.fillStyle = 'rgba(0,0,0,.4)'; ctx.fill();
    ctx.translate(cx, by);
    if (e.kind === 'player' && G.Sprite.playerLook) {
      const s = h / 62, look = G.Sprite.playerLook({ ...G.player, equipment: e.equipment, stats: G.player.stats });
      ctx.scale(s, s); G.Sprite.humanoid(ctx, { x: 0, y: 0, t: S.now, facing: 0.6, ...look });
    } else if (e.kind === 'pet' || e.kind === 'enemy') {
      const def = G.DATA.enemies[e.defId], s = h / 90;
      ctx.scale(s, s); ctx.translate(0, -16);
      if (def) G.Enemy.paintShape(ctx, { def, defId: e.defId, r: Math.min(26, def.r || 16), x: 0, y: 0, facing: 0.35, aggro: false, state: 'idle', spawnT: S.now, trail: [] });
    } else if (e.kind === 'npc') {
      const def = G.DATA.npcs[e.id], s = h / 62;
      ctx.scale(s, s); G.Sprite.humanoid(ctx, { x: 0, y: 0, t: S.now, facing: 0.6, ...(def && def.look) });
    }
    ctx.restore();
    return true;
  };
  const turnHint = (ctx, cx, y) => {
    if (S.turned || !P.glass) return;
    T.icon(ctx, 'camera', cx - 34, y - 4, 15, C.dim);
    text(ctx, 'なぞって回す', cx - 23, y, { size: 11, color: C.dim, shadow: 0.8 });
  };

  // ---- 説明の板(sheet) ----
  // d: {pic|face|view, title, kind, lines, rows, acts} を下(横の画面では右)からせり上げる。back=ひとつ戻る
  const sheet = (ctx, d, t0, back) => {
    const k = T.ease((S.now - t0) / 0.2), a = P.k;
    G.ui.beginClicks(); S.scrollers.length = 0; S.drags.length = 0;
    ctx.globalAlpha = a * k; ctx.fillStyle = 'rgba(5,8,17,.66)'; ctx.fillRect(0, 0, P.w, P.h);
    ctx.globalAlpha = a;
    G.ui.addClick(0, P.top, P.w, P.B - P.top, back); // 板の外を押しても戻る
    P.veil = true;
    const acts = d.acts || [], pad = 14, gap = 8, BH = 48;
    const w = P.wide ? Math.min(P.bw, 720) : P.bw, x = P.x + (P.bw - w) / 2;
    const side = P.wide ? (d.view ? 210 : 108) : 0; // 横の画面では左に絵の列
    const pic = P.wide ? 96 : 84, view = d.view && !P.wide ? clamp(P.h * 0.26, 130, 190) : 0;
    const tx = P.wide ? x + pad + side + 12 : x + pad, tw = x + w - pad - tx;
    // 高さを先に数える
    const nameX = P.wide || d.view ? tx : tx + pic + 12, nameW = x + w - pad - nameX;
    const names = wrap(ctx, d.title, nameW, 19, 'bold', 'mincho');
    let hh = names.length * 26 + (d.kind ? 20 : 0);
    const lead = (d.lead || []).filter(Boolean).map(l => typeof l === 'string' ? { t: l, color: C.teal } : l).map(l => ({ ...l, ls: wrap(ctx, l.t, nameW, 15, 'bold') }));
    for (const l of lead) hh += l.ls.length * 22;
    const topH = Math.max(P.wide || d.view ? 0 : pic, hh);
    const lines = (d.lines || []).filter(Boolean).map(l => typeof l === 'string' ? { t: l } : l).map(l => ({ ...l, ls: wrap(ctx, l.t, tw - (l.icon ? 24 : 0), 13, l.weight) }));
    const linesH = lines.reduce((s, l) => s + l.ls.length * 20 + 5, 0), rowsH = d.rows && d.rows.length ? Math.ceil(d.rows.length / (P.wide ? 3 : 3)) * 50 + 6 : 0;
    const beside = !!d.extra && P.wide && w >= 640; // 横の画面では、数を選ぶ所をボタンと同じ段に置く
    const extraH = d.extra && !beside ? d.extra.h + 8 : 0;
    const n = acts.length + 1, big = acts.length % 2 === 1 || P.wide;
    const actRows = P.wide ? 1 : Math.ceil(acts.length / 2) + 1, actsH = actRows * (BH + gap) - gap;
    let h = pad + topH + 10 + view + linesH + rowsH + extraH + 6 + actsH + pad;
    const maxH = P.B - 6 - P.top, free = Math.max(40, maxH - (h - linesH));
    const short = h > maxH;
    if (short) h = maxH;
    if (P.wide) h = Math.max(h, Math.min(maxH, d.view ? 270 : 190));
    const y = Math.round((P.wide ? P.top + (maxH - h) / 2 : P.B - 6 - h) + (1 - k) * 26);
    ctx.globalAlpha = a * k;
    T.panel(ctx, x, y, w, h, { r: 16, fill: 'rgba(13,19,35,.95)', line: 'rgba(232,196,106,.45)' });
    G.ui.addClick(x, y, w, h, () => { }); // 板の上は、何もない所を押しても閉じない
    // 絵
    if (d.view) {
      const v = P.wide ? { x: x + pad, y: y + pad, w: side, h: h - pad * 2 } : { x: x + pad, y: y + pad + topH + 6, w: w - pad * 2, h: view - 6 };
      window_(ctx, v.x, v.y, v.w, v.h);
      d.view(v.x, v.y, v.w, v.h);
    } else if (d.pic) d.pic(P.wide ? x + pad + 6 : x + pad, y + pad, pic);
    let cy = y + pad + 20;
    for (const l of names) { text(ctx, l, nameX, cy, { size: 19, weight: 'bold', face: 'mincho', color: C.ivory }); cy += 26; }
    if (d.kind) { text(ctx, d.kind, nameX, cy - 4, { size: 12, color: C.dim, max: nameW }); cy += 20; }
    for (const l of lead) for (const s of l.ls) { text(ctx, s, nameX, cy, { size: 15, weight: 'bold', color: l.color }); cy += 22; }
    cy = y + pad + topH + 10 + view;
    if (rowsH) { diffRows(ctx, d.rows, tx, cy, tw); cy += rowsH; }
    const drawLines = y0 => {
      let ly = y0 + 14;
      for (const l of lines) {
        if (l.icon) T.icon(ctx, l.icon, tx + 8, ly - 5, 16, l.color || C.dim);
        for (const s of l.ls) { text(ctx, s, tx + (l.icon ? 24 : 0), ly, { size: 13, weight: l.weight, color: l.color || C.ivory }); ly += 20; }
        ly += 5;
      }
      return ly - 14;
    };
    if (short) { scroll(ctx, 'sheet', tx - 2, cy, tw + 4, free, drawLines, { hard: true }); ctx.globalAlpha = a * k; cy += free;
      const sc = S.scrolls.sheet; // 続きがあることを、下の端を溶かして見せる
      if (sc.off < sc.max - 1) {
        const g = ctx.createLinearGradient(0, cy - 22, 0, cy);
        g.addColorStop(0, 'rgba(13,19,35,0)'); g.addColorStop(1, 'rgba(13,19,35,.96)');
        ctx.fillStyle = g; ctx.fillRect(tx - 2, cy - 22, tw + 2, 22);
      }
    } else { drawLines(cy); cy += linesH; }
    if (d.extra && !beside) { d.extra.draw(tx, cy + 4, tw, d.extra.h); cy += extraH; }
    // できること。いちばん右下(縦ではいちばん下)がいつも「戻る」
    const put = (o, bx, by, bw) => btn(ctx, bx, by, bw, BH, { size: 15, r: 12, ...o });
    const by = y + h - pad - actsH;
    if (P.wide) {
      const bw = beside ? Math.min(150, (tw - 236) / n - gap) : Math.min(180, (tw - gap * (n - 1)) / n);
      if (beside) d.extra.draw(tx, by, tw - n * (bw + gap) - 4, BH, true);
      acts.forEach((o, i) => put(o, x + w - pad - (n - i) * bw - (n - 1 - i) * gap, by, bw));
      put({ label: '戻る', icon: 'left', kind: 'ghost', fn: back }, x + w - pad - bw, by, bw);
    } else {
      const bw = (tw - gap) / 2;
      acts.forEach((o, i) => { // 数が半端なら最初の1つ(主役)を横いっぱいに
        const j = big ? i + 1 : i, full = big && i === 0;
        put(o, full ? tx : tx + (j % 2) * (bw + gap), by + Math.floor(j / 2) * (BH + gap), full ? tw : bw);
      });
      put({ label: '戻る', icon: 'left', kind: 'ghost', fn: back }, tx, by + (actRows - 1) * (BH + gap), tw);
    }
    ctx.globalAlpha = a;
  };
  // 紙に窓を開ける(下の3Dの体を見せる)
  const window_ = (ctx, x, y, w, h) => {
    if (P.glass) {
      const a = ctx.globalAlpha;
      ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = 1; T.round(ctx, x, y, w, h, 12); ctx.fillStyle = '#000'; ctx.fill();
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = a;
    }
    T.round(ctx, x, y, w, h, 12); ctx.fillStyle = 'rgba(14,22,40,.42)'; ctx.fill(); ctx.strokeStyle = 'rgba(214,188,122,.3)'; ctx.lineWidth = 1; ctx.stroke();
  };
  // 前→後の数字。rows: [{label, a, b, unit}] 3列で並べる
  const diffRows = (ctx, rows, x, y, w, cols = 3, rh = 46) => {
    const cw = (w - 6 * (cols - 1)) / cols;
    rows.forEach((r, i) => cell(ctx, r, x + (i % cols) * (cw + 6), y + Math.floor(i / cols) * (rh + 4), cw, rh));
  };
  const cell = (ctx, r, x, y, w, h) => {
    const d = r.b - r.a, up = d > 0, col = d ? (up ? C.teal : C.coral) : C.ivory;
    T.round(ctx, x, y, w, h, 9); ctx.fillStyle = d ? (up ? 'rgba(127,224,208,.12)' : 'rgba(255,122,92,.12)') : 'rgba(12,18,32,.60)'; ctx.fill();
    text(ctx, r.label, x + w / 2, y + 14, { size: 11, color: C.dim, align: 'center', max: w - 4 });
    const show = v => (r.f ? r.f(v) : String(v)), num = show(r.b);
    if (!d) { text(ctx, num, x + w / 2, y + h - 11, { size: T.width(ctx, num, T.font(17, 'bold')) > w - 6 ? 14 : 17, weight: 'bold', color: col, align: 'center', max: w - 4 }); return; }
    const df = show(Math.abs(d)).replace(/[%×]/g, ''), dw = T.width(ctx, df, T.font(11, 'bold')) + 13;
    let size = 17, nw = T.width(ctx, num, T.font(size, 'bold'));
    while (nw + dw > w - 6 && size > 12) nw = T.width(ctx, num, T.font(--size, 'bold'));
    const x0 = x + (w - nw - dw) / 2;
    text(ctx, num, x0, y + h - 11, { size, weight: 'bold', color: col });
    const ax = x0 + nw + 7, ay = y + h - 16;
    ctx.beginPath();
    if (up) { ctx.moveTo(ax - 4, ay + 3); ctx.lineTo(ax, ay - 4); ctx.lineTo(ax + 4, ay + 3); } else { ctx.moveTo(ax - 4, ay - 3); ctx.lineTo(ax, ay + 4); ctx.lineTo(ax + 4, ay - 3); }
    ctx.closePath(); ctx.fillStyle = col; ctx.fill();
    text(ctx, df, ax + 6, y + h - 12, { size: 11, weight: 'bold', color: col });
  };

  // ---- 知らせ ----
  // 縦の画面では題の上、横の画面では下に重ねる(ボタンを隠さない)
  const toast = ctx => {
    const t = (G.ui.toasts || []).filter(q => !q.key).pop(); // 手に入れた品の知らせは、お祝いと一覧の数で分かる
    if (!t || S.party) return;
    const str = T.plain ? T.plain(t.text) : t.text, max = P.wide ? Math.min(440, P.bw - 40) : P.bw - TAP - 34;
    const ls = wrap(ctx, str, max, 13, 'bold').slice(0, 2), tw = Math.max(...ls.map(l => T.width(ctx, l, T.font(13, 'bold')))), bh = ls.length * 18 + 12, bw = Math.min(max, tw) + 28;
    const x = P.wide ? P.w / 2 - bw / 2 : P.x, y = P.wide ? P.B - bh - 8 : P.head + 24 - bh / 2, k = T.inOut(t.t, t.dur, 0.18, 0.3);
    ctx.globalAlpha = k;
    T.panel(ctx, x, y + (P.wide ? 1 : -1) * (1 - k) * 8, bw, bh, { r: 11, fill: 'rgba(22,28,44,.97)', line: 'rgba(232,196,106,.7)' });
    ls.forEach((l, i) => text(ctx, l, x + 14, y + 20 + i * 18, { size: 13, weight: 'bold', color: '#fff4d8' }));
    ctx.globalAlpha = P.k;
  };
  // ---- お祝い: 手に入れた品物を真ん中で見せる(押せば消える。操作は止めない) ----
  const party = (id, line, sub) => { S.party = { id, line, sub, t0: performance.now() / 1000 }; };
  const drawParty = ctx => {
    const q = S.party; if (!q) return;
    const t = S.now - q.t0, D = 1.5;
    if (t > D) { S.party = null; return; }
    const k = T.inOut(t, D, 0.16, 0.35), cx = P.w / 2, cy = P.top + (P.bottom - P.top) * (P.wide ? 0.46 : 0.36), s = P.wide ? 88 : 112;
    const pop = 1 + 0.28 * Math.exp(-t * 7) * Math.cos(t * 15) * (t < 0.6 ? 1 : 0);
    ctx.save(); ctx.globalAlpha = k;
    const g = ctx.createRadialGradient(cx, cy + 12, s * 0.9, cx, cy + 12, s * 2.4); // 後ろの頁はほとんど沈めて、品物と文字だけを見せる
    g.addColorStop(0, 'rgba(8,12,22,.96)'); g.addColorStop(0.6, 'rgba(8,12,22,.86)'); g.addColorStop(1, 'rgba(8,12,22,.62)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, P.w, P.h);
    ctx.translate(cx, cy);
    ctx.save(); ctx.rotate(t * 0.35); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 12; i++) { // 光の筋
      ctx.rotate(Math.PI / 6);
      const len = s * (i % 2 ? 1.15 : 0.92) * T.ease(t / 0.3), lg = ctx.createLinearGradient(0, 0, 0, -len);
      lg.addColorStop(0, 'rgba(232,196,106,.30)'); lg.addColorStop(1, 'rgba(232,196,106,0)');
      ctx.fillStyle = lg; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-7, -len); ctx.lineTo(7, -len); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    const r = s * (0.5 + T.ease(t / 0.45) * 0.55);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.strokeStyle = `rgba(255,236,190,${0.7 * (1 - T.ease(t / 0.6))})`; ctx.lineWidth = 3; ctx.stroke();
    ctx.scale(pop, pop); itemPic(ctx, q.id, -s / 2, -s / 2, s, { tile: false });
    ctx.restore(); ctx.save(); ctx.globalAlpha = k;
    text(ctx, q.line, cx, cy + s * 0.5 + 26, { size: 18, weight: 'bold', face: 'mincho', spacing: 1, align: 'center', color: '#ffe9b4', shadow: 1 });
    if (q.sub) text(ctx, q.sub, cx, cy + s * 0.5 + 47, { size: 13, align: 'center', color: C.ivory, shadow: 1 });
    ctx.restore(); ctx.globalAlpha = P.k;
  };

  return {
    S, P, TAP, C, begin, end, opened, pageIn, pointer, wheel, pressed, hover, drag, scroll, clipFrom, wrap, para, text, btn, card, go, closeBtn, stella, title, tabs, segs, head, toggle, mark,
    itemPic, skillIcon, face, body, turnHint, sheet, window: window_, diffRows, cell, toast, party, drawParty, cached, clamp,
    get live() { return live(); },
  };
})();
