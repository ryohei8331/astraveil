'use strict';
// メニュー群: 全画面メニュー・ショップ・掲示板(パッチノート)・操作マニュアル
// 画面の決まり(どの画面でも同じ):
//   ✕ はいつも右上の同じ位置 / 一覧は入る行数を実際の余白から数え、あふれたら下の大きなページ送り
//   品物・スキル・仲間などは押すと「説明+できること+戻る」の画面(sheet)が開く
//   見えているボタンの形がそのまま反応する範囲。短い辺でも40px以上、重ねない
G.menus = (() => {
  const S = {
    tab: 'items', questTab: 'now', sysTab: 'save', page: 0, shopNpc: null, shopMode: 'buy',
    boardTab: 'posts', manual: null, sheet: null, metas: null, metasT: 0,
  };
  const EQUIP = ['weapon', 'armor', 'acc'];
  const USABLE = ['food', 'potion', 'scroll', 'tome', ...EQUIP];
  const GIFT = ['food', 'material', 'potion'];

  const reset = () => { S.page = 0; S.sheet = null; S.metas = null; };
  const setTab = tab => { S.tab = tab; S.questTab = 'now'; S.sysTab = 'save'; reset(); }; // どのタブも最初の画面から始まる
  const open = () => {
    setTab('items'); G.game.pushMode('menu'); G.audio.sfx('open');
    if (G.ui.tutorNote) G.ui.tutorNote('menu');
  };
  const exit = () => {
    const m = G.game.mode;
    S.sheet = null;
    G.game.popMode(['menu', 'shop', 'board'].includes(m) ? m : undefined);
  };
  // ひとつ戻る(「戻る」・Esc・M)。説明を開いていれば一覧へ、一覧なら画面を閉じる。✕ はいつでも画面ごと閉じる(exit)
  const close = () => {
    if (S.sheet) { S.sheet = S.sheet.back; G.audio.sfx('ui'); return; }
    exit();
  };
  const openShop = npcDef => { S.shopNpc = npcDef; S.shopMode = 'buy'; reset(); G.game.pushMode('shop'); G.audio.sfx('open'); };
  const openTab = tab => { open(); S.tab = tab; };
  const openBoard = () => { S.boardTab = 'posts'; S.manual = null; reset(); G.game.pushMode('board'); };
  // lines: '【見出し】本文' の配列
  const openManual = lines => { S.manual = lines; reset(); G.game.pushMode('board'); G.audio.sfx('open'); };

  // ---- 描画部品 ----
  const F = '"Hiragino Kaku Gothic ProN", sans-serif';
  const GREEN = '#7ee0a3', GOLD = '#ffd75e', RED = '#ff9d9d', DIM = '#a8b2c2';
  const TAP = 40, FOOT = 50; // 押せるものの最小の高さ / ページ送りの帯
  const memo = new Map();
  const cached = (key, make) => {
    if (memo.size > 600) memo.clear();
    if (!memo.has(key)) memo.set(key, make());
    return memo.get(key);
  };
  const fit = (ctx, text, max) => cached(`f${ctx.font}|${max | 0}|${text}`, () => {
    if (ctx.measureText(text).width <= max) return text;
    const ch = [...text];
    while (ch.length && ctx.measureText(ch.join('') + '…').width > max) ch.pop();
    return ch.join('') + '…';
  });
  const font = (ctx, size, bold) => { ctx.font = `${bold ? 'bold ' : ''}${size}px ${F}`; };
  // 1行の文字。max を渡すと幅に収まるよう末尾を「…」にする
  const txt = (ctx, text, x, y, o = {}) => {
    font(ctx, o.size || 12, o.bold);
    ctx.fillStyle = o.color || '#eef2f8'; ctx.textAlign = o.align || 'left';
    ctx.fillText(o.max ? fit(ctx, String(text), o.max) : String(text), x, y);
    ctx.textAlign = 'left';
  };
  const wrap = (ctx, text, max, size, bold) => {
    font(ctx, size, bold);
    return cached(`w${ctx.font}|${max | 0}|${text}`, () => G.ui.wrapLines(ctx, text, max));
  };
  // 折り返す文章。次の行の y を返す
  const para = (ctx, text, x, y, max, o = {}) => {
    const size = o.size || 12, lh = o.lh || Math.round(size * 1.45);
    for (const l of wrap(ctx, text, max, size, o.bold)) { txt(ctx, l, x, y, { ...o, size }); y += lh; }
    return y;
  };
  const card = (ctx, x, y, w, h, fill = 'rgba(255,255,255,.05)', line) => {
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
    if (line) { ctx.strokeStyle = line; ctx.lineWidth = 1; ctx.stroke(); }
  };
  const btn = (ctx, x, y, w, h, label, fn, opt = {}) => {
    const mx = G.input.mouse.x, my = G.input.mouse.y;
    const hov = fn && !G.input.touchMode && mx >= x && mx <= x + w && my >= y && my <= y + h;
    ctx.fillStyle = hov ? 'rgba(148,236,216,.38)'
      : opt.active ? 'rgba(148,236,216,.25)'
        : (opt.danger ? 'rgba(200,60,60,.25)' : 'rgba(255,255,255,.07)');
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
    ctx.strokeStyle = hov || opt.active ? '#94ecd8' : opt.danger ? 'rgba(255,150,150,.55)' : 'rgba(255,255,255,.25)';
    ctx.lineWidth = hov ? 1.6 : 1; ctx.stroke();
    if (label) txt(ctx, label, x + w / 2, y + h / 2 + (opt.size || 13) * 0.36, { size: opt.size || 13, bold: opt.bold, color: opt.color, align: 'center', max: w - 6 });
    if (fn) G.ui.addClick(x, y, w, h, fn);
  };
  // 外枠と寸法。全画面で共通なので ✕ の位置も共通になる
  const panel = (ctx, w, h) => {
    G.ui.beginClicks(); // 下に隠れた画面(タイトルなど)のボタンは反応させない
    const si = G.input.insets, aw = w - si.left - si.right, ah = h - si.top - si.bottom;
    ctx.fillStyle = 'rgba(4,6,14,.82)'; ctx.fillRect(0, 0, w, h);
    const pw = Math.min(aw - 16, 740), ph = Math.min(ah - 16, 640);
    const px = si.left + (aw - pw) / 2, py = si.top + (ah - ph) / 2;
    ctx.fillStyle = 'rgba(14,18,30,.97)';
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(148,236,216,.4)'; ctx.lineWidth = 1.5; ctx.stroke();
    if (!G.input.touchMode && py + ph + 14 < h) {
      txt(ctx, 'クリックで選択 ・ Esc / M で戻る', px + pw / 2, py + ph + 14, { size: 10, color: 'rgba(200,216,235,.55)', align: 'center' });
    }
    const wide = pw > 560, cols = wide ? 10 : 5, cw = (pw - 16 - 4 * (cols - 1)) / cols;
    const P = { px, py, pw, ph, wide, cols, cw, bx: px + 8, bw: pw - 16, bottom: py + ph - 8 };
    P.cellX = i => px + 8 + i * (cw + 4);
    P.top = py + (wide ? 60 : 104); // 見出しとタブの下
    return P;
  };
  const closeBtn = (ctx, P) => btn(ctx, P.cellX(P.cols - 1), P.py + 8, P.cw, TAP, P.cw >= 62 ? '✕ 閉じる' : '✕', exit, { danger: true, bold: true, size: P.cw >= 62 ? 12 : 18 });
  // 店・掲示板の見出し+2つのタブ+✕
  const header = (ctx, P, title, sub, tabs) => {
    const right = P.wide && tabs ? P.cellX(5) : P.cellX(P.cols - 1);
    txt(ctx, title, P.px + 16, P.py + (sub ? 25 : 34), { size: 15, bold: true, color: '#94ecd8', max: right - P.px - 26 });
    if (sub) txt(ctx, sub, P.px + 16, P.py + 44, { size: 12, bold: true, color: '#ffd75e', max: right - P.px - 26 });
    if (tabs) tabs.forEach(([label, on, fn], i) => {
      const w = P.wide ? P.cw * 2 + 4 : (P.pw - 20) / 2;
      const x = P.wide ? P.cellX(5 + i * 2) : P.px + 8 + i * (w + 4);
      btn(ctx, x, P.py + (P.wide ? 8 : 54), w, TAP, label, () => { fn(); reset(); G.audio.sfx('ui'); }, { active: on, bold: on });
    });
    closeBtn(ctx, P);
  };
  const subTabs = (ctx, P, tabs, cur, pick) => {
    const w = (P.bw - 6 * (tabs.length - 1)) / tabs.length;
    tabs.forEach(([id, label], i) => btn(ctx, P.bx + i * (w + 6), P.top, w, TAP, label, () => { pick(id); reset(); G.audio.sfx('ui'); }, { active: cur === id, bold: cur === id }));
    return P.top + TAP + 10;
  };
  const pager = (ctx, P, pages) => {
    const y = P.bottom - 44, w = Math.min(120, P.bw * 0.32);
    const go = d => () => { S.page = (S.page + pages + d) % pages; G.audio.sfx('ui'); };
    btn(ctx, P.bx, y, w, 44, '◀ 前', go(-1), { bold: true, size: 14 });
    btn(ctx, P.bx + P.bw - w, y, w, 44, '次 ▶', go(1), { bold: true, size: 14 });
    txt(ctx, `${S.page + 1} / ${pages}`, P.bx + P.bw / 2, y + 27, { size: 14, bold: true, color: '#ffd75e', align: 'center' });
  };
  // 一覧。row(要素, x, y, 幅, 高さ) を入る分だけ描き、あふれたらページ送りを出す
  const list = (ctx, P, y0, arr, rowH, row, cols = P.wide ? 2 : 1) => {
    const rows = end => Math.max(1, Math.floor((end - y0 + 6) / rowH)) * cols;
    let per = rows(P.bottom);
    if (arr.length > per) per = rows(P.bottom - FOOT);
    const pages = Math.max(1, Math.ceil(arr.length / per)), w = (P.bw - 8 * (cols - 1)) / cols;
    if (S.page >= pages) S.page = pages - 1;
    arr.slice(S.page * per, S.page * per + per).forEach((v, i) => row(v, P.bx + (i % cols) * (w + 8), y0 + Math.floor(i / cols) * rowH, w, rowH - 6));
    if (pages > 1) pager(ctx, P, pages);
  };
  // 仲間の小さな顔(場に出ている姿と同じ色)
  const petFace = (ctx, x, y, r, def) => {
    ctx.fillStyle = def.color || '#8ac0e0'; ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.45, r * 0.45, r * 0.28, -0.5, 0, 7); ctx.fill();
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x + s * r * 0.38, y, r * 0.24, 0, 7); ctx.fill();
      ctx.fillStyle = '#1c1822'; ctx.beginPath(); ctx.arc(x + s * r * 0.38, y + 0.5, r * 0.14, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = GREEN; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y + r * 0.15, r * 0.8, 0.5, Math.PI - 0.5); ctx.stroke(); // 首輪
  };
  // 一覧の1行: 左の大きな面=説明を開く、右=すぐ実行するボタン(あれば)
  const row = (ctx, x, y, w, h, o) => {
    const aw = o.act ? 76 : 0, bw = w - (aw ? aw + 6 : 0), tx = x + (o.icon || o.face ? 44 : 14);
    if (o.open) btn(ctx, x, y, bw, h, '', o.open, { active: o.active });
    else card(ctx, x, y, bw, h, o.fill);
    if (o.icon) { ctx.fillStyle = '#fff'; ctx.font = '22px sans-serif'; ctx.fillText(o.icon, x + 10, y + h / 2 + 8); }
    if (o.face) petFace(ctx, x + 23, y + h / 2, 12, o.face);
    let right = x + bw - 10;
    if (o.right) { txt(ctx, o.right, right, y + 20, { size: 12, bold: true, color: o.rightColor || '#ffd75e', align: 'right' }); right -= ctx.measureText(o.right).width + 8; }
    txt(ctx, o.title, tx, y + 20, { size: 14, bold: true, color: o.color, max: right - tx });
    if (o.sub) txt(ctx, o.sub, tx, y + h - 11, { size: 11, color: o.subColor || '#a8b2c2', max: x + bw - 10 - tx });
    if (o.act) btn(ctx, x + w - aw, y, aw, h, o.act, o.fn, { active: o.on !== false, bold: true, size: 14 });
  };

  // ---- 説明画面(sheet): 説明 → できること → 戻る ----
  // build() が { icon, title, lines, acts } を返す。null なら(使い切った等)自動で一覧へ戻る
  const openSheet = (build, back = null) => { S.sheet = { build, back }; G.audio.sfx('ui'); };
  const drawSheet = (ctx, P, sh) => {
    txt(ctx, sh.title, P.px + 16, P.py + 35, { size: 17, bold: true, color: '#ffd75e', max: P.cellX(P.cols - 1) - P.px - 26 });
    closeBtn(ctx, P);
    const run = a => () => { S.sheet = S.sheet && S.sheet.back; a.fn(); };
    const H = 46, g = 8, n = sh.acts.length;
    let top;
    if (P.wide) { // 横一列。戻るはいつも右下
      const w = Math.min(190, (P.bw - g * n) / (n + 1)), x = i => P.bx + P.bw - (n + 1 - i) * w - (n - i) * g;
      top = P.bottom - H;
      sh.acts.forEach((a, i) => btn(ctx, x(i), top, w, H, a.label, run(a), { active: !a.danger, danger: a.danger, bold: true, size: 14 }));
      btn(ctx, x(n), top, w, H, '戻る', close, { size: 14 });
    } else { // 2列+いちばん下に戻る
      const rows = Math.ceil(n / 2), w = (P.bw - g) / 2;
      top = P.bottom - H - rows * (H + g);
      sh.acts.forEach((a, i) => {
        const full = i === n - 1 && n % 2 === 1;
        btn(ctx, P.bx + (i % 2) * (w + g), top + Math.floor(i / 2) * (H + g), full ? P.bw : w, H, a.label, run(a), { active: !a.danger, danger: a.danger, bold: true, size: 14 });
      });
      btn(ctx, P.bx, P.bottom - H, P.bw, H, '戻る', close, { size: 14 });
    }
    P.acts = top;
    // 左に大きな絵、右に文章
    card(ctx, P.bx + 4, P.py + 62, 60, 60, 'rgba(255,255,255,.06)', 'rgba(255,215,94,.35)');
    if (sh.face) petFace(ctx, P.bx + 34, P.py + 92, 21, sh.face);
    else { ctx.fillStyle = '#fff'; ctx.font = '36px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(sh.icon || '📦', P.bx + 34, P.py + 105); ctx.textAlign = 'left'; }
    const tx = P.bx + 78;
    const rowsAt = size => sh.lines.filter(Boolean).map(l => typeof l === 'string' ? { t: l } : l).map(l => ({ ...l, ls: wrap(ctx, l.t, P.bw - 82, size, l.bold) }));
    const y0 = P.py + 76, avail = top - 12 - y0;
    let size = 14, rs = rowsAt(size);
    const need = () => rs.reduce((a, r) => a + r.ls.length * size * 1.5 + 6, 0);
    while (need() > avail && size > 10) rs = rowsAt(--size);
    let y = y0;
    for (const r of rs) { for (const l of r.ls) { txt(ctx, l, tx, y, { size, bold: r.bold, color: r.color || '#d8e0ec' }); y += size * 1.5; } y += 6; }
  };
  // 説明画面が開いていれば描いて true
  const sheet = (ctx, P) => {
    while (S.sheet) {
      const sh = S.sheet.build();
      if (sh) { drawSheet(ctx, P, sh); return true; }
      S.sheet = S.sheet.back;
    }
    return false;
  };
  // 通知はページ送りや「できること」のボタンの上に出す(ボタンの文字を隠さない)
  const toasts = (ctx, P) => G.ui.drawToasts(ctx, P.px + P.pw / 2, (P.acts || P.bottom - FOOT) - 6, P.pw - 32, true);

  // ---- 品物の説明 ----
  const effects = it => {
    const out = [];
    if (it.atk) out.push(`攻撃力+${it.atk}`);
    if (it.defense) out.push(`防御+${it.defense}`);
    if (it.hunger) out.push(`満腹度+${it.hunger}`);
    if (it.hp) out.push(`HP回復+${it.hp}`);
    if (it.mp) out.push(`MP回復+${it.mp}`);
    if (it.mods) for (const k in it.mods) out.push(`${k}+${it.mods[k]}`);
    return out.join(' / ');
  };
  const itemLines = it => {
    const p = G.player, ef = effects(it), out = [it.desc, ef && { t: `効果: ${ef}`, color: GREEN }];
    if (EQUIP.includes(it.type)) {
      const slots = it.type === 'acc' ? ['acc1', 'acc2'] : [it.type];
      for (const s of slots) {
        const cur = G.DATA.items[p.equipment[s]];
        out.push({ t: `いまの${G.Items.slotName(s)}: ${cur ? `${cur.name}(${effects(cur)})` : 'なし'}`, color: DIM });
      }
      if (it.reqSTR) out.push({ t: `推奨STR ${it.reqSTR}(いま ${p.stats.STR})。足りないと振りが重くなる`, color: p.stats.STR < it.reqSTR ? RED : DIM });
    } else if (it.type === 'food' || it.type === 'potion') {
      out.push({ t: `いま: HP ${Math.ceil(p.hp)}/${p.hpMax} ・ MP ${Math.ceil(p.mp)}/${p.mpMax}`, color: DIM }, { t: `いまの満腹度: ${Math.round(p.hunger)}`, color: DIM });
    } else if (it.type === 'scroll' && G.DATA.skills[it.skillId]) {
      out.push({ t: G.DATA.skills[it.skillId].desc, color: DIM });
      if (p.skillsKnown.includes(it.skillId)) out.push({ t: 'このスキルはもう修得している', color: GREEN });
    } else if (it.type === 'tome') {
      out.push({ t: G.Magic.ELEMENTS[it.element].desc, color: DIM });
      if (p.elements.includes(it.element)) out.push({ t: 'この属性はもう習得している', color: GREEN });
    } else if (it.type === 'material') out.push({ t: '店で売れる。人に贈ると喜ばれることもある', color: DIM });
    else if (it.type === 'key') out.push({ t: '大事なもの。持っているだけで効き目がある', color: DIM });
    return out;
  };
  const learned = it => (it.type === 'scroll' && G.player.skillsKnown.includes(it.skillId)) || (it.type === 'tome' && G.player.elements.includes(it.element));
  const nearNpc = () => G.world.near(G.player.x, G.player.y, 66, e => e.kind === 'npc' && !e.dead)[0];
  const itemSheet = id => () => {
    const it = G.DATA.items[id], qty = G.Items.count(id);
    if (!it || !qty) return null;
    const acts = [], npc = G.Social.gift && GIFT.includes(it.type) && nearNpc();
    if (USABLE.includes(it.type) && !learned(it)) acts.push({ label: EQUIP.includes(it.type) ? '装備する' : '使う', fn: () => G.Items.use(id) });
    if (npc) acts.push({ label: '贈る', fn: () => G.Social.gift(npc, id) });
    if (it.type !== 'key' && it.price) acts.push({ label: '捨てる', danger: true, fn: () => openSheet(discardSheet(id), { build: itemSheet(id), back: null }) });
    return {
      icon: it.icon, title: `${it.name} ×${qty}`, acts,
      lines: [...itemLines(it), npc && { t: `目の前の${npc.def.name}に贈れる(好物なら好感度が大きく上がる)`, color: GREEN }],
    };
  };
  const discardSheet = id => () => {
    const it = G.DATA.items[id], qty = G.Items.count(id);
    if (!qty) return null;
    const drop = n => () => { G.Items.remove(id, n); G.ui.toast(`${it.name}を${n}つ捨てた`); };
    return {
      icon: it.icon, title: `${it.name}を捨てる`,
      lines: [{ t: '捨てたものは戻らない。', color: RED }, `店で売れば1つ${G.U.fmt(Math.floor(it.price / 2))}ステラになる。`, `いま${qty}つ持っている。`],
      acts: [{ label: '1つ捨てる', danger: true, fn: drop(1) }, ...(qty > 1 ? [{ label: `全部捨てる(${qty})`, danger: true, fn: drop(qty) }] : [])],
    };
  };
  const equipSheet = slot => () => {
    const it = G.DATA.items[G.player.equipment[slot]];
    if (!it) return null;
    const sealed = G.player.curse.sealed.includes(slot), ef = effects(it);
    return {
      icon: it.icon, title: it.name,
      lines: [it.desc, ef && { t: `効果: ${ef}`, color: GREEN }, sealed ? { t: '呪印に封じられていて外せない', color: '#c9a0ff' } : { t: '付け替えるときは「アイテム」で別の装備を選ぶ', color: DIM }],
      acts: sealed ? [] : [{ label: '外す', fn: () => G.Items.unequip(slot) }],
    };
  };

  // ---- スキルの説明とセット ----
  const setSlot = (i, id) => {
    const p = G.player;
    p.hotbar = p.hotbar.map((s, j) => j === i ? id : (s === id ? null : s)); // 同じスキルは1枠だけ
    G.audio.sfx('open');
    if (id) G.ui.toast(`スロット${i + 1}に「${G.DATA.skills[id].name}」をセットした`);
  };
  const skillSheet = id => () => {
    const sk = G.DATA.skills[id], hb = G.player.hotbar;
    if (!sk) return null;
    const c = sk.cost || {}, cost = [c.mp && `MP ${c.mp}`, c.stm && `スタミナ ${c.stm}`, c.hpPct && `HPの${c.hpPct}%`, sk.cd && `再使用 ${sk.cd}秒`].filter(Boolean).join(' / ');
    return {
      icon: sk.icon, title: sk.name,
      lines: [sk.desc, cost && { t: `消費: ${cost}`, color: DIM },
        { t: sk.type === 'passive' ? 'パッシブ: スロットに入れておくだけで効く' : 'アクティブ: スロットの丸いボタンで発動', color: GREEN }],
      acts: [0, 1, 2, 3].map(i => hb[i] === id
        ? { label: `${i + 1}から外す`, danger: true, fn: () => { G.player.hotbar[i] = null; G.audio.sfx('ui'); } }
        : { label: `${i + 1}にセット${G.DATA.skills[hb[i]] ? `(いま${G.DATA.skills[hb[i]].icon})` : ''}`, fn: () => setSlot(i, id) }),
    };
  };

  // ---- 仲間モンスター ----
  const petDef = s => G.DATA.enemies[s.defId] || { name: '?' };
  const petName = s => petDef(s).name;
  const petOn = s => G.Pet.active.includes(G.Pet.list.indexOf(s));
  const petCarry = (s, out) => { // out を渡すと、その仲間と入れ替える
    const idx = G.Pet.list.indexOf(s), rest = G.Pet.active.filter(i => G.Pet.list[i] && G.Pet.list[i] !== out);
    if (rest.length >= G.Pet.MAX) { openSheet(swapSheet(s)); return; }
    G.Pet.setActive([...rest, idx]); G.Pet.sync();
    G.ui.toast(out ? `『${out.nick}』と『${s.nick}』が交代した` : `『${s.nick}』がついてくる`);
  };
  const petRest = s => { G.Pet.setActive(G.Pet.active.filter(i => G.Pet.list[i] !== s)); G.Pet.sync(); G.ui.toast(`『${s.nick}』は休んで待っている`); };
  const swapSheet = s => () => ({
    face: petDef(s), title: `『${s.nick}』を連れていく`,
    lines: [`一緒に歩けるのは${G.Pet.MAX}体まで。だれと交代する?`],
    acts: G.Pet.active.map(i => G.Pet.list[i]).filter(Boolean).map(o => ({ label: `${o.nick}と交代`, fn: () => petCarry(s, o) })),
  });
  const petSheet = s => () => {
    if (!G.Pet.list.includes(s)) return null;
    const on = petOn(s), me = { build: petSheet(s), back: null };
    return {
      face: petDef(s), title: `『${s.nick}』`,
      lines: [petName(s), `Lv.${s.level} ・ HP ${s.hpMax} ・ 攻撃 ${s.atk}`, { t: on ? 'いま一緒に歩いている' : '休んで待っている', color: on ? GREEN : DIM }],
      acts: [on ? { label: '休ませる', fn: () => petRest(s) } : { label: '連れていく', fn: () => petCarry(s) },
        { label: '別れる', danger: true, fn: () => openSheet(releaseSheet(s), me) }],
    };
  };
  const releaseSheet = s => () => !G.Pet.list.includes(s) ? null : ({
    face: petDef(s), title: `『${s.nick}』と別れる`,
    lines: [{ t: '別れた仲間は戻ってこない。', color: RED }, `${petName(s)}の『${s.nick}』と本当に別れる?`],
    acts: [{ label: '別れる', danger: true, fn: () => { G.Pet.removeAt(G.Pet.list.indexOf(s)); G.Pet.sync(); G.ui.toast(`『${s.nick}』は野に帰っていった`); } }],
  });

  // ---- クエスト・セーブの説明 ----
  const questSheet = id => () => {
    const q = G.DATA.quests[id], a = G.quests.active[id];
    if (!q || !a) return null;
    return { icon: '📋', title: q.name, acts: [], lines: [q.stages[a.stage].text, a.n ? { t: `いま ${a.n}`, color: GREEN } : null, { t: `段階 ${a.stage + 1} / ${q.stages.length}`, color: DIM }] };
  };
  const metas = () => { // 保存データの読み直しは重いので0.4秒ごと(確認画面のあとの保存も反映される)
    const now = performance.now();
    if (!S.metas || now - S.metasT > 400) { S.metas = [0, 1, 2].map(i => G.save.meta(i)); S.metasT = now; }
    return S.metas;
  };
  const slotSheet = i => () => {
    const m = metas()[i];
    return {
      icon: '💾', title: `スロット${i + 1}`,
      lines: m ? [`${m.name} Lv.${m.level}`, `${m.zone}(${m.date})`, { t: '「読み込む」と、いまの場面を離れてこの記録の場面へ移る。', color: DIM }] : ['まだ何も保存されていない。'],
      acts: [{ label: m ? '上書き保存' : 'ここに保存', fn: () => { G.save.askSave(i); S.metas = null; } },
        ...(m ? [{ label: '読み込む', fn: () => G.save.askLoad(i) }] : [])],
    };
  };

  // ---- メインメニュー ----
  const TABS = [
    ['items', 'アイテム'], ['equip', '装備'], ['stats', 'ステータス'], ['skills', 'スキル'],
    ['quests', 'クエスト'], ['map', '地図'], ['pets', '仲間'], ['friends', 'フレンド'], ['system', 'システム'],
  ];

  // ---- ワールドマップ(発見したゾーンが地図に増える+街へ旅立てる) ----
  // x,y=横長の画面 / tx,ty=縦長の画面での位置(0〜1)。街のボタンどうし・地名が重ならない配置
  const MAP_NODES = {
    alba_town: { x: 0.10, y: 0.50, tx: 0.16, ty: 1.00, town: [12, 14], name: 'アルバの街' },
    alba_field: { x: 0.26, y: 0.50, tx: 0.52, ty: 1.00, name: 'アルバ平原' },
    numano: { x: 0.26, y: 0.75, tx: 0.86, ty: 1.00, name: '泥濘の沼野' },
    hane_forest: { x: 0.41, y: 0.50, tx: 0.52, ty: 0.833, name: '跳ねる森' },
    brenzal_town: { x: 0.56, y: 0.50, tx: 0.52, ty: 0.667, town: [12, 8], name: 'ブレンザール' },
    jukai: { x: 0.56, y: 0.25, tx: 0.16, ty: 0.667, name: '千枝の樹海' },
    hisono: { x: 0.56, y: 0.00, tx: 0.16, ty: 0.50, name: '秘園', secret: true },
    lunaria: { x: 0.73, y: 0.00, tx: 0.16, ty: 0.333, town: [12, 10], name: 'ルナリア', secret: true },
    tenkan_peak: { x: 0.91, y: 0.00, tx: 0.16, ty: 0.167, name: '天冠の峰', secret: true },
    crystal_cliff: { x: 0.72, y: 0.50, tx: 0.52, ty: 0.50, name: '水晶巣崖' },
    ruins: { x: 0.72, y: 0.75, tx: 0.86, ty: 0.50, name: '星鋼の遺構' },
    archive_layer: { x: 0.72, y: 1.00, tx: 0.86, ty: 0.333, name: 'アーカイヴ層', secret: true },
    terce_town: { x: 0.89, y: 0.32, tx: 0.52, ty: 0.333, town: [12, 8], name: 'テルツェ' },
    quinsia: { x: 0.89, y: 0.67, tx: 0.52, ty: 0.167, town: [5, 8], name: 'クインシア' },
    shintan: { x: 0.89, y: 1.00, tx: 0.52, ty: 0.00, name: '深潭', secret: true },
  };
  const MAP_LINKS = [
    ['alba_town', 'alba_field'], ['alba_field', 'numano'], ['alba_field', 'hane_forest'],
    ['hane_forest', 'brenzal_town'], ['brenzal_town', 'jukai'], ['jukai', 'hisono'],
    ['hisono', 'lunaria'], ['lunaria', 'tenkan_peak'], ['brenzal_town', 'crystal_cliff'],
    ['crystal_cliff', 'ruins'], ['ruins', 'archive_layer'], ['crystal_cliff', 'terce_town'],
    ['terce_town', 'quinsia'], ['quinsia', 'shintan'],
  ];
  const visited = id => !!G.quests.flags['visited_' + id];
  const travelSheet = id => () => {
    const nd = MAP_NODES[id];
    return {
      icon: '🏘', title: nd.name, lines: [`${nd.name}へ旅立つ?`, { t: '一度訪れた街へは、いつでもすぐに移動できる。', color: DIM }],
      acts: [{ label: '旅立つ', fn: () => { exit(); G.game.changeZone(id, nd.town[0], nd.town[1]); } }],
    };
  };

  const drawItems = (ctx, P) => {
    const p = G.player, npc = nearNpc();
    txt(ctx, `所持金: ${G.U.fmt(p.stella)} ステラ`, P.bx + 4, P.top + 12, { size: 13, bold: true, color: GOLD });
    let y = P.top + 24;
    if (npc) {
      const t = `目の前に${npc.def.name}。品物を開くと「贈る」が選べる`;
      if (P.wide) txt(ctx, t, P.bx + 210, P.top + 12, { size: 11, color: GREEN, max: P.bw - 214 });
      else { txt(ctx, t, P.bx + 4, P.top + 30, { size: 11, color: GREEN, max: P.bw - 8 }); y += 18; }
    }
    const entries = Object.entries(p.inventory).filter(([id]) => G.DATA.items[id]);
    if (!entries.length) txt(ctx, '(何も持っていない)', P.bx + 8, y + 20, { color: DIM });
    list(ctx, P, y, entries, 58, ([id, qty], x, ry, w, h) => {
      const it = G.DATA.items[id], can = USABLE.includes(it.type) && !learned(it);
      row(ctx, x, ry, w, h, {
        icon: it.icon || '📦', title: `${it.name} ×${qty}`, sub: it.desc, open: () => openSheet(itemSheet(id)),
        act: can ? (EQUIP.includes(it.type) ? '装備' : '使う') : null, fn: () => G.Items.use(id),
      });
    });
  };

  const drawEquip = (ctx, P) => {
    const p = G.player, cols = P.wide ? 2 : 1, w = (P.bw - 8 * (cols - 1)) / cols;
    ['weapon', 'armor', 'acc1', 'acc2'].forEach((slot, i) => {
      const it = G.DATA.items[p.equipment[slot]], sealed = p.curse.sealed.includes(slot);
      row(ctx, P.bx + (i % cols) * (w + 8), P.top + Math.floor(i / cols) * 58, w, 52, {
        icon: it && it.icon, title: `${G.Items.slotName(slot)}: ${it ? it.name : 'なし'}`, color: sealed ? '#c9a0ff' : it ? '#eef2f8' : DIM,
        sub: sealed ? '呪印に封じられている' : it ? effects(it) : '「アイテム」で装備を選ぶとここに入る',
        open: it && (() => openSheet(equipSheet(slot))), fill: sealed ? 'rgba(160,80,220,.15)' : undefined,
        act: it && !sealed ? '外す' : null, on: false, fn: () => G.Items.unequip(slot),
      });
    });
    let y = P.top + (4 / cols) * 58 + 14;
    txt(ctx, '武器習熟(TECで成長が加速)', P.bx + 4, y, { size: 12, bold: true, color: '#94ecd8' });
    y += 10;
    const names = { sword: '剣', dual: '双刃', fist: '拳', spear: '槍', bow: '弓' };
    Object.entries(p.proficiency).forEach(([k, v], i) => {
      const x = P.bx + 4 + (i % cols) * (w + 8), ry = y + Math.floor(i / cols) * 22, bw = w - 90;
      txt(ctx, names[k] || k, x, ry + 13, { color: '#c8d8eb' });
      G.ui.bar(ctx, x + 36, ry + 4, bw, 10, v / 100, '#5e8fd0');
      txt(ctx, Math.floor(v), x + 44 + bw, ry + 13, { size: 11, color: DIM });
    });
  };

  const drawStats = (ctx, P) => {
    const p = G.player, st = p.stats, cols = P.wide ? 2 : 1, w = (P.bw - 8 * (cols - 1)) / cols;
    const pts = `ステータスポイント: ${p.statPoints}`;
    txt(ctx, pts, P.bx + P.bw - 4, P.top + 12, { size: 12, bold: true, color: p.statPoints > 0 ? GREEN : DIM, align: 'right' });
    const ptsW = ctx.measureText(pts).width;
    txt(ctx, `${p.name}  Lv.${p.level}`, P.bx + 4, P.top + 12, { size: 14, bold: true, max: P.bw - ptsW - 24 });
    const rows = [
      ['STR', '筋力: 物理攻撃・重い武器の扱い'], ['DEX', '器用: 急所率・クリ倍率'],
      ['AGI', '敏捷: 移動速度・回避の無敵時間'], ['TEC', '技量: 武器習熟の速さ・MPと回復量'],
      ['VIT', '耐久: 防御・HP・透過ダメージ軽減'], ['LUC', '幸運: クリ率・ドロップ率'],
    ];
    rows.forEach(([k, desc], i) => {
      const x = P.bx + (i % cols) * (w + 8), y = P.top + 22 + Math.floor(i / cols) * 46, can = p.statPoints > 0;
      card(ctx, x, y, w - (can ? 58 : 0), 42);
      txt(ctx, k, x + 10, y + 18, { size: 14, bold: true, color: '#94ecd8' });
      txt(ctx, st[k], x + 50, y + 18, { size: 14, bold: true });
      if (st[k] !== p.base[k]) txt(ctx, `(基礎${p.base[k]})`, x + 78, y + 18, { size: 11, color: GREEN });
      txt(ctx, desc, x + 10, y + 34, { size: 11, color: DIM, max: w - (can ? 78 : 20) });
      if (can) btn(ctx, x + w - 52, y, 52, 42, '+', () => { p.base[k]++; p.statPoints--; G.audio.sfx('level'); }, { active: true, bold: true, size: 20 });
    });
    const So = G.Social, clan = So && So.clan && So.CLANS[So.clan];
    const gline = Object.entries(p.growthGained || {}).filter(([, v]) => v > 0).map(([k, v]) => `${k}+${v}`).join(' ');
    const info = [
      [`クリ率 ${(5 + st.LUC * 0.2).toFixed(1)}% / クリ倍率 ×${(1.5 + st.DEX * 0.01).toFixed(2)} / 討伐数 ${p.kills}`, DIM],
      [`呪印: ${p.curse.level ? `Lv${p.curse.level}(${p.curse.sealed.map(G.Items.slotName).join('・')}封印 / AGI+${p.curse.sealed.length * 15}%)` : 'なし'}`, p.curse.level ? '#c9a0ff' : DIM],
      So && [`称号: 『${So.titleName()}』 名声 ${So.fame}${So.infamy ? ` / 悪名 ${So.infamy}` : ''}`, GOLD],
      So && [`クラン: ${clan ? `${So.clan}(${clan.perk})` : '無所属(各街の勧誘担当へ)'}`, '#e0c8f0'],
      gline && [`行動で育った分: ${gline}`, GREEN],
    ].filter(Boolean).flatMap(([t, color]) => wrap(ctx, t, P.bw - 8, 11).map(l => [l, color]));
    const y = P.top + 22 + (6 / cols) * 46 + 14, lh = Math.min(17, (P.bottom - y) / Math.max(1, info.length - 1));
    info.forEach(([t, color], i) => txt(ctx, t, P.bx + 4, y + i * lh, { size: 11, color }));
  };

  const drawSkills = (ctx, P) => {
    const p = G.player, sw = (P.bw - 18) / 4;
    txt(ctx, `修得スキル ${p.skillsKnown.length}個。押すと説明が出て、4つの枠にセットできる`, P.bx + 4, P.top + 12, { size: 11, color: DIM, max: P.bw - 8 });
    for (let i = 0; i < 4; i++) {
      const x = P.bx + i * (sw + 6), y = P.top + 20, sk = G.DATA.skills[p.hotbar[i]];
      if (sk) btn(ctx, x, y, sw, 46, '', () => openSheet(skillSheet(sk.id || p.hotbar[i])), { active: true });
      else card(ctx, x, y, sw, 46, 'rgba(255,255,255,.03)', 'rgba(255,255,255,.15)');
      txt(ctx, i + 1, x + 6, y + 14, { size: 10, bold: true, color: GOLD });
      if (sk) { ctx.fillStyle = '#fff'; ctx.font = '19px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(sk.icon, x + sw / 2, y + 24); ctx.textAlign = 'left'; }
      txt(ctx, sk ? sk.name : '空き', x + sw / 2, y + (sk ? 39 : 28), { size: 10, color: sk ? '#eef2f8' : DIM, align: 'center', max: sw - 8 });
    }
    const known = p.skillsKnown.filter(id => G.DATA.skills[id]), y = P.top + 76;
    if (!known.length) para(ctx, 'まだスキルを覚えていない。店・宝箱・クエスト報酬の「スキル書」を使うと覚えられる。', P.bx + 4, y + 16, P.bw - 8, { color: DIM });
    list(ctx, P, y, known, 58, (id, x, ry, w, h) => {
      const sk = G.DATA.skills[id], at = p.hotbar.indexOf(id);
      row(ctx, x, ry, w, h, { icon: sk.icon, title: sk.name, sub: sk.desc, right: at >= 0 ? `枠${at + 1}` : sk.type === 'passive' ? 'パッシブ' : '', rightColor: at >= 0 ? GREEN : DIM, open: () => openSheet(skillSheet(id)), active: at >= 0 });
    });
  };

  const drawQuests = (ctx, P) => {
    const y0 = subTabs(ctx, P, [['now', '次の目的'], ['records', `六つの記録 ${G.Guide.recordCount()}/6`], ['done', '達成済み']], S.questTab, id => { S.questTab = id; });
    if (S.questTab === 'now') {
      const nx = G.Guide.next(), dl = wrap(ctx, nx.detail, P.bw - 24, 12), nh = 34 + dl.length * 17;
      card(ctx, P.bx, y0, P.bw, nh, 'rgba(255,215,94,.10)', 'rgba(255,215,94,.5)');
      txt(ctx, nx.title, P.bx + 12, y0 + 21, { size: 14, bold: true, color: GOLD, max: P.bw - 24 });
      dl.forEach((l, i) => txt(ctx, l, P.bx + 12, y0 + 41 + i * 17, { color: '#d8e0ec' }));
      const act = Object.keys(G.quests.active).filter(id => G.DATA.quests[id]), ly = y0 + nh + 16;
      txt(ctx, act.length ? '受注中のクエスト' : '受注中のクエストはない', P.bx + 4, ly, { size: 12, bold: true, color: '#94ecd8' });
      list(ctx, P, ly + 8, act, 52, (id, x, y, w, h) => {
        const q = G.DATA.quests[id], a = G.quests.active[id];
        row(ctx, x, y, w, h, { title: q.name, color: q.ex ? '#d9bcff' : undefined, sub: q.stages[a.stage].text, right: a.n ? String(a.n) : '', open: () => openSheet(questSheet(id)) });
      });
    } else if (S.questTab === 'records') {
      const rs = G.Guide.records(), all = rs.every(r => r.ok), cols = P.wide ? 2 : 1, n = Math.ceil(rs.length / cols);
      const note = wrap(ctx, all ? '六つそろった。新月の夜に、星鋼の遺構の最深部の床を調べよう。' : '六つそろえて新月の夜に星鋼の遺構の最深部へ行くと、最後の扉が開く。', P.bw - 8, 11);
      const rowH = Math.min(58, (P.bottom - y0 - note.length * 16 - 6) / n), w = (P.bw - 8 * (cols - 1)) / cols;
      rs.forEach((r, i) => {
        const x = P.bx + (i % cols) * (w + 8), y = y0 + Math.floor(i / cols) * rowH;
        card(ctx, x, y, w, rowH - 5, r.ok ? 'rgba(126,224,163,.12)' : undefined);
        txt(ctx, `${r.ok ? '✅' : '⬜'} ${r.name}`, x + 8, y + 16, { size: 12, bold: true, color: r.ok ? GREEN : undefined, max: w - 16 });
        wrap(ctx, r.ok ? '記録済み' : r.how, w - 40, 11).slice(0, 2).forEach((l, k) => txt(ctx, l, x + 28, y + 31 + k * 14, { size: 11, color: DIM }));
      });
      note.forEach((l, i) => txt(ctx, l, P.bx + 4, y0 + n * rowH + 14 + i * 16, { size: 11, color: all ? GOLD : '#c9a0ff' }));
    } else {
      const ids = Object.keys(G.quests.completed).filter(id => G.DATA.quests[id]);
      if (!ids.length) txt(ctx, 'まだない', P.bx + 8, y0 + 16, { color: DIM });
      list(ctx, P, y0, ids, 28, (id, x, y, w) => txt(ctx, `✔ ${G.DATA.quests[id].name}`, x + 6, y + 16, { size: 13, color: G.DATA.quests[id].ex ? '#d9bcff' : '#c8d8eb', max: w - 12 }));
    }
  };

  const drawMap = (ctx, P) => {
    const help = wrap(ctx, '街の名前のボタンを押すと、その街へすぐ移動できる。金色の点がいまいる場所。隠された場所は、たどり着くまで地図に載らない。', P.bw - 8, 11);
    const x0 = P.bx, y0 = P.top, mw = P.bw, mh = P.bottom - y0 - help.length * 15 - 6;
    card(ctx, x0, y0, mw, mh, 'rgba(20,28,44,.9)', 'rgba(148,236,216,.25)');
    txt(ctx, '開拓者の世界図(歩いた場所だけが描かれる)', x0 + 10, y0 + 16, { size: 10, color: 'rgba(148,236,216,.6)', max: mw - 20 });
    const tw = 94, th = TAP, top = y0 + 24 + th / 2, uh = mh - 24 - th - 6;
    const at = id => { const n = MAP_NODES[id]; return P.wide ? { x: x0 + n.x * mw, y: top + n.y * uh } : { x: x0 + n.tx * mw, y: top + n.ty * uh }; };
    ctx.lineWidth = 2;
    for (const [a, b] of MAP_LINKS) {
      if (!visited(a) && !visited(b)) continue;
      const pa = at(a), pb = at(b), both = visited(a) && visited(b);
      ctx.strokeStyle = both ? 'rgba(200,216,235,.5)' : 'rgba(200,216,235,.15)';
      ctx.setLineDash(both ? [] : [4, 5]);
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const id in MAP_NODES) {
      const nd = MAP_NODES[id], vis = visited(id), here = G.world.zoneId === id, c = at(id);
      if (!vis && (nd.secret || !MAP_LINKS.some(([a, b]) => (a === id && visited(b)) || (b === id && visited(a))))) continue;
      if (nd.town && vis && !here) {
        ctx.fillStyle = '#141c2c'; ctx.beginPath(); ctx.roundRect(c.x - tw / 2, c.y - th / 2, tw, th, 8); ctx.fill(); // 道の線を隠す
        btn(ctx, c.x - tw / 2, c.y - th / 2, tw, th, `🏘 ${nd.name}`, () => openSheet(travelSheet(id)), { active: true, bold: true, size: 11 });
        continue;
      }
      ctx.fillStyle = here ? GOLD : vis ? '#94ecd8' : 'rgba(154,163,178,.6)';
      ctx.beginPath(); ctx.arc(c.x, c.y, here ? 7 : 5, 0, 7); ctx.fill();
      if (here) { ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c.x, c.y, 11 + Math.sin(Date.now() / 200) * 2, 0, 7); ctx.stroke(); }
      font(ctx, here ? 11 : 10, here); ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = '#111a29';
      ctx.strokeText(vis ? nd.name : '???', c.x, c.y - (here ? 16 : 10));
      txt(ctx, vis ? nd.name : '???', c.x, c.y - (here ? 16 : 10), { size: here ? 11 : 10, bold: here, color: here ? GOLD : vis ? '#c8d8eb' : 'rgba(154,163,178,.7)', align: 'center' });
    }
    help.forEach((l, i) => txt(ctx, l, P.bx + 4, y0 + mh + 16 + i * 15, { size: 11, color: DIM }));
  };

  const drawPets = (ctx, P) => {
    const pets = G.Pet.list;
    txt(ctx, `同行 ${pets.filter(petOn).length}/${G.Pet.MAX} ・ 仲間 ${pets.length}/12`, P.bx + 4, P.top + 12, { size: 13, bold: true, color: GOLD });
    const y = para(ctx, pets.length ? '同行中の仲間は一緒に戦う。12体になると新しい仲間は増やせない。' : '弱らせた敵(HPが4分の1以下)のそばで調べると、食べ物をあげて仲間にできることがある。', P.bx + 4, P.top + 30, P.bw - 8, { size: 11, color: DIM });
    list(ctx, P, y - 4, pets, 58, (s, x, ry, w, h) => {
      const on = petOn(s);
      row(ctx, x, ry, w, h, {
        face: petDef(s), title: `『${s.nick}』${petName(s)}`, right: on ? '同行中' : '休憩中', rightColor: on ? GREEN : DIM,
        sub: `Lv.${s.level} ・ HP ${s.hpMax} ・ 攻撃 ${s.atk}`, active: on, open: () => openSheet(petSheet(s)),
        act: on ? '休ませる' : '連れる', on: !on, fn: () => on ? petRest(s) : petCarry(s),
      });
    });
  };

  const drawFriends = (ctx, P) => {
    const p = G.player, touch = G.input.touchMode;
    let y = para(ctx, `HPが20%以下になると${touch ? '画面上に出る「SOS発信」ボタン' : 'Hキーか「SOS発信」ボタン'}で、フレンドが助けに来る。街で「+」が付いた冒険者と話すと増える。`, P.bx + 4, P.top + 12, P.bw - 8, { size: 11, color: DIM });
    txt(ctx, p.sosCd > 0 ? `SOS: あと${Math.ceil(p.sosCd)}秒で使える` : 'SOS: 使える', P.bx + 4, y + 2, { size: 12, bold: true, color: p.sosCd > 0 ? RED : GREEN });
    y += 12;
    if (!p.friends.length) txt(ctx, '(まだフレンドがいない)', P.bx + 8, y + 20, { color: DIM });
    list(ctx, P, y, p.friends, 50, (f, x, ry, w, h) => row(ctx, x, ry, w, h, { title: f.name, color: GREEN, sub: `${f.clan || '無所属'} / ${f.style}` }));
  };

  const drawSystem = (ctx, P) => {
    const y0 = subTabs(ctx, P, [['save', 'セーブ'], ['config', '設定']], S.sysTab, id => { S.sysTab = id; });
    const cols = P.wide ? 4 : 2, w = (P.bw - 8 * (cols - 1)) / cols;
    // ボタンを左上から順に流し込む。次の行の y を返す
    const flowBtns = (y, items) => {
      items.forEach(([label, fn, opt], i) => btn(ctx, P.bx + (i % cols) * (w + 8), y + Math.floor(i / cols) * 48, w, 42, label, fn, opt));
      return y + Math.ceil(items.length / cols) * 48;
    };
    if (S.sysTab === 'save') {
      txt(ctx, '自動で保存されている。スロットは手動の控え', P.bx + 4, y0 + 10, { size: 11, color: DIM, max: P.bw - 8 });
      const sc = P.wide ? 3 : 1, sw = (P.bw - 8 * (sc - 1)) / sc;
      metas().forEach((m, i) => row(ctx, P.bx + (i % sc) * (sw + 8), y0 + 18 + Math.floor(i / sc) * 54, sw, 48, { icon: '💾', title: m ? `${i + 1}  ${m.name} Lv.${m.level}` : `${i + 1}  空き`, color: m ? undefined : DIM, sub: m ? `${m.zone}(${m.date})` : '押すとここに保存できる', open: () => openSheet(slotSheet(i)) }));
      flowBtns(y0 + 18 + (3 / sc) * 54 + 6, [
        ['書き出し(JSON)', () => G.save.exportJson()],
        ['読み込み(JSON)', () => G.save.importJson()],
        ['タイトルへ戻る', () => { G.save.save('auto'); location.reload(); }, { danger: true }],
      ]);
      return;
    }
    const st = G.settings, onoff = v => v ? 'ON' : 'OFF';
    let y = flowBtns(y0, [
      [`音: ${onoff(G.audio.enabled)}`, () => G.audio.toggle(), { active: G.audio.enabled }],
      [`次の目的の案内: ${onoff(st.showGuide !== false)}`, () => { st.showGuide = st.showGuide === false; st.save(); }, { active: st.showGuide !== false }],
      [`描画: ${st.render3d && G.R3D.ok ? 'HD-3D' : '2D'}`, () => {
        if (!G.R3D.ok) { G.ui.toast('この端末では3D表示を使えない'); return; }
        st.render3d = !st.render3d; st.save(); G.R3D.invalidate();
        G.ui.toast(st.render3d ? '3D表示に切り替えた' : '2D表示に切り替えた(軽い)');
      }, { active: st.render3d && G.R3D.ok }],
      [`光のにじみ: ${onoff(st.bloom !== false)}`, () => { st.bloom = st.bloom === false; st.save(); G.ui.toast(st.bloom ? '光のにじみを表示する' : '光のにじみを消した(軽い)'); }, { active: st.bloom !== false }],
      ['操作マニュアル', () => G.ui.openManual()],
    ]);
    const cur = st.quality || 'auto', fps = G.game.fpsInfo ? G.game.fpsInfo() : null;
    txt(ctx, `画質${fps ? `(いま ${fps.fps.toFixed(0)}FPS${fps.deg > 0 ? '・自動で軽量化中' : ''})` : ''}`, P.bx + 4, y + 12, { size: 12, bold: true, color: '#94ecd8' });
    const qw = (P.bw - 24) / 4;
    [['low', '低(軽い)'], ['medium', '中'], ['high', '高'], ['auto', '自動']].forEach(([q, label], i) => btn(ctx, P.bx + i * (qw + 8), y + 20, qw, 42, label, () => {
      if (q === 'auto') { st.quality = 'auto'; st.save(); G.ui.toast('画質: 自動(重いときだけ軽くする)'); }
      else st.applyPreset(q);
      if (G.game.reresize) G.game.reresize();
    }, { active: cur === q }));
    para(ctx, `ASTRAVEIL ver ${G.VERSION} — プレイ時間 ${Math.floor(G.player.playT / 60)}分 / 死亡 ${G.player.deaths}回`, P.bx + 4, y + 80, P.bw - 8, { size: 11, color: 'rgba(168,178,194,.7)' });
  };

  const BODY = { items: drawItems, equip: drawEquip, stats: drawStats, skills: drawSkills, quests: drawQuests, map: drawMap, pets: drawPets, friends: drawFriends, system: drawSystem };
  const draw = (ctx, w, h) => {
    const P = panel(ctx, w, h);
    if (!sheet(ctx, P)) {
      TABS.forEach(([id, label], i) => {
        const r = P.wide || i < 4 ? 0 : 1, c = r ? i - 4 : i;
        btn(ctx, P.cellX(c), P.py + 8 + r * (TAP + 6), P.cw, TAP, label, () => { setTab(id); G.audio.sfx('ui'); },
          { active: S.tab === id, bold: S.tab === id, size: Math.min(12, (P.cw - 6) / label.length) });
      });
      closeBtn(ctx, P);
      BODY[S.tab](ctx, P);
    }
    toasts(ctx, P);
  };

  // ---- ショップ ----
  const price = it => Math.round(it.price * (G.Social ? G.Social.discount(S.shopNpc.id) : 1));
  const sellable = () => Object.entries(G.player.inventory).filter(([id]) => { const it = G.DATA.items[id]; return it && it.type !== 'key' && it.price; });
  const buy = (id, n) => {
    const p = G.player, it = G.DATA.items[id], cost = price(it) * n;
    if (p.stella < cost) { G.ui.toast(`ステラが足りない(あと${G.U.fmt(cost - p.stella)})`); return; }
    p.stella -= cost;
    G.Items.give(id, n);
    if (G.Social) for (let i = 0; i < n; i++) G.Social.onBuy(S.shopNpc.id);
    G.audio.sfx('coin');
    G.ui.toast(`${it.name}を${n > 1 ? `${n}つ` : ''}買った(所持 ${G.Items.count(id)})`);
  };
  const sell = (id, n) => {
    const it = G.DATA.items[id], got = Math.floor(it.price / 2) * n;
    if (!G.Items.remove(id, n)) return;
    G.player.stella += got;
    G.audio.sfx('coin');
    G.ui.toast(`${it.name}を${n > 1 ? `${n}つ` : ''}売った(+${G.U.fmt(got)} st)`);
  };
  const buySheet = id => () => {
    const it = G.DATA.items[id], pr = price(it), poor = G.player.stella < pr;
    const acts = learned(it) ? [] : [{ label: `買う(${G.U.fmt(pr)} st)`, fn: () => buy(id, 1) }];
    if (['food', 'potion'].includes(it.type)) acts.push({ label: `5つ買う(${G.U.fmt(pr * 5)} st)`, fn: () => buy(id, 5) });
    return {
      icon: it.icon, title: it.name, acts,
      lines: [...itemLines(it), { t: `値段 ${G.U.fmt(pr)} st ・ 所持金 ${G.U.fmt(G.player.stella)} st`, color: poor ? RED : GOLD }, { t: G.Items.count(id) ? `いま${G.Items.count(id)}つ持っている` : 'まだ持っていない', color: DIM }],
    };
  };
  const sellSheet = id => () => {
    const it = G.DATA.items[id], qty = G.Items.count(id), sp = Math.floor(it.price / 2);
    if (!qty) return null;
    return {
      icon: it.icon, title: `${it.name} ×${qty}`,
      lines: [...itemLines(it), { t: `1つ ${G.U.fmt(sp)} st で売れる`, color: GOLD }],
      acts: [{ label: `1つ売る(${G.U.fmt(sp)} st)`, fn: () => sell(id, 1) }, ...(qty > 1 ? [{ label: `全部売る(${G.U.fmt(sp * qty)} st)`, fn: () => sell(id, qty) }] : [])],
    };
  };
  const drawShop = (ctx, w, h) => {
    const p = G.player, def = S.shopNpc, P = panel(ctx, w, h);
    if (!sheet(ctx, P)) {
      const mode = m => () => { S.shopMode = m; };
      header(ctx, P, `${def.name} の店`, `所持金 ${G.U.fmt(p.stella)} st`, [['買う', S.shopMode === 'buy', mode('buy')], ['売る', S.shopMode === 'sell', mode('sell')]]);
      if (S.shopMode === 'buy') {
        const stock = (def.shop || []).filter(id => { const it = G.DATA.items[id]; return it && (!it.reqFlag || G.quests.flags[it.reqFlag]); });
        list(ctx, P, P.top, stock, 58, (id, x, y, rw, rh) => {
          const it = G.DATA.items[id], pr = price(it), poor = p.stella < pr, known = learned(it);
          row(ctx, x, y, rw, rh, {
            icon: it.icon || '📦', title: it.name, sub: it.desc, right: known ? '修得済み' : `${G.U.fmt(pr)} st`, rightColor: known ? GREEN : poor ? '#ff6b6b' : GOLD,
            open: () => openSheet(buySheet(id)), act: known ? null : '買う', on: !poor, fn: () => buy(id, 1),
          });
        });
      } else {
        const arr = sellable();
        if (!arr.length) txt(ctx, '(売れるものがない)', P.bx + 8, P.top + 24, { color: DIM });
        list(ctx, P, P.top, arr, 58, ([id, qty], x, y, rw, rh) => {
          const it = G.DATA.items[id];
          row(ctx, x, y, rw, rh, { icon: it.icon || '📦', title: `${it.name} ×${qty}`, sub: it.desc, right: `${G.U.fmt(Math.floor(it.price / 2))} st`, open: () => openSheet(sellSheet(id)), act: '売る', fn: () => sell(id, 1) });
        });
      }
    }
    toasts(ctx, P);
  };

  // ---- 掲示板(投稿+パッチノート)と操作マニュアル: 長い文章は画面の高さごとにページへ分ける ----
  const flow = (ctx, key, blocks, maxW, maxH) => cached(`p${key}|${maxW | 0}|${maxH | 0}`, () => {
    const pages = [[]]; let used = 0;
    const next = () => { pages.push([]); used = 0; };
    for (const b of blocks) {
      const rows = wrap(ctx, b.head, maxW, 14, true).map(t => ({ t, h: 22, size: 14, bold: true, color: b.color }));
      for (const body of b.body) for (const t of wrap(ctx, body, maxW - 6, 13)) rows.push({ t, h: 19, size: 13, color: '#d0dcea', dx: 6 });
      if (used && used + rows.reduce((a, r) => a + r.h, 0) > maxH) next();
      for (const r of rows) { if (used + r.h > maxH) next(); used += r.h; pages[pages.length - 1].push({ ...r, y: used - 6 }); }
      used += 12;
    }
    return pages;
  });
  const drawBoard = (ctx, w, h) => {
    const fl = G.DATA.flavor || { bulletinPosts: [], patchNotes: [] }, P = panel(ctx, w, h);
    let key, blocks;
    if (S.manual) {
      header(ctx, P, '操作マニュアル');
      P.top = P.py + 62;
      key = 'manual' + S.manual.length + S.manual[0];
      blocks = S.manual.map(l => { const m = /^【(.+?)】([\s\S]*)$/.exec(l); return { head: m ? m[1] : '', body: [m ? m[2] : l], color: GOLD }; });
    } else {
      const tab = t => () => { S.boardTab = t; };
      header(ctx, P, '冒険者掲示板', null, [['街の投稿', S.boardTab === 'posts', tab('posts')], ['運営パッチノート', S.boardTab === 'patch', tab('patch')]]);
      key = S.boardTab;
      blocks = S.boardTab === 'posts'
        ? fl.bulletinPosts.map(q => ({ head: '📌 ' + q.title, body: [q.body], color: '#e8d8a0' }))
        : fl.patchNotes.map(q => ({ head: `ver ${q.version}(${q.date}) ${q.title}`, body: q.items.map(i => '・' + i), color: '#94ecd8' }));
    }
    const pages = flow(ctx, key, blocks, P.bw - 8, P.bottom - FOOT - P.top - 4);
    if (S.page >= pages.length) S.page = pages.length - 1;
    for (const r of pages[S.page]) txt(ctx, r.t, P.bx + 4 + (r.dx || 0), P.top + r.y, r);
    if (pages.length > 1) pager(ctx, P, pages.length);
    toasts(ctx, P);
  };

  return { open, openTab, close, openShop, openBoard, openManual, draw, drawShop, drawBoard };
})();
