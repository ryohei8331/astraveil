'use strict';
// 店・掲示板・遊び方。骨組みは menu_kit.js、品物の読み方は menus.js と同じものを使う
G.ShopPage = (() => {
  const K = G.Kit, T = G.Theme, C = T.C, P = K.P, text = K.text, M = G.menus, st = M.st;
  const S = { def: null, mode: 'buy', n: 1, id: null, aim: 0 };
  const STACK = ['food', 'potion', 'material'];

  const open = def => { S.def = def; S.mode = 'buy'; S.aim = 3; M.S.sheet = null; K.opened(); G.game.pushMode('shop'); G.audio.sfx('open'); };
  const off = () => 1 - (G.Social ? G.Social.discount(S.def.id) : 1);
  const price = it => Math.round(it.price * (G.Social ? G.Social.discount(S.def.id) : 1));
  const half = it => Math.floor(it.price / 2);
  const stock = () => (S.def.shop || []).filter(id => { const it = G.DATA.items[id]; return it && (!it.reqFlag || G.quests.flags[it.reqFlag]); });
  const sellable = () => M.sortItems(Object.keys(G.player.inventory).filter(id => { const it = G.DATA.items[id]; return it && it.type !== 'key' && it.price; }));

  const buy = (id, n) => {
    const p = G.player, it = G.DATA.items[id], cost = price(it) * n;
    if (p.stella < cost) { G.ui.toast(`お金が足りない(あと ${st(cost - p.stella)})`); return false; }
    p.stella -= cost;
    G.Items.give(id, n);
    if (G.Social) for (let i = 0; i < n; i++) G.Social.onBuy(S.def.id);
    G.audio.sfx('coin');
    if (STACK.includes(it.type)) G.ui.toast(`${it.name}を${n > 1 ? `${n}つ` : ''}買った(持っている数 ${G.Items.count(id)})`);
    else K.party(id, it.name, '手に入れた');
    return true;
  };
  // 一覧の「買う」。装備なら、買ったその場で身につけるかを聞く
  const quick = id => () => {
    if (!buy(id, 1) || !M.EQUIP.includes(G.DATA.items[id].type) || !(M.better(id) > 0)) return;
    S.n = 1;
    M.openSheet(buySheet(id));
  };
  const sell = (id, n) => {
    const it = G.DATA.items[id], got = half(it) * n;
    if (!G.Items.remove(id, n)) return;
    G.player.stella += got;
    G.audio.sfx('coin');
    G.ui.toast(`${it.name}を${n > 1 ? `${n}つ` : ''}売った(+${st(got)})`);
  };

  let ctx_ = null;
  // 数を決める − 3 ＋ と合計
  const stepper = (max, unit, all) => ({
    h: 52, draw: (x, y, w, h, tight) => {
      const b = 48, set = v => K.go(() => { S.n = K.clamp(v, 1, max); });
      S.n = K.clamp(S.n, 1, Math.max(1, max));
      K.btn(ctx_, x, y, b, b, { icon: 'minus', iconSize: 18, pad: 4, kind: 'plain', off: S.n <= 1, fn: set(S.n - 1) });
      text(ctx_, String(S.n), x + b + 27, y + 32, { size: 22, weight: 'bold', align: 'center' });
      K.btn(ctx_, x + b + 54, y, b, b, { icon: 'plus', iconSize: 18, pad: 4, kind: 'plain', off: S.n >= max, fn: set(S.n + 1) });
      const ax = x + b * 2 + 62, aw = Math.min(72, w - (ax - x) - (tight ? 0 : 92));
      if (aw >= 52) K.btn(ctx_, ax, y, aw, b, { label: all ? 'ぜんぶ' : '+5', size: 13, pad: 6, kind: 'plain', off: S.n >= max, fn: set(all ? max : S.n + 5) });
      if (tight) return; // 合計は、となりの「買う」に出ている
      text(ctx_, '合計', x + w, y + 14, { size: 11, color: C.dim, align: 'right' });
      text(ctx_, st(unit * S.n), x + w, y + 36, { size: 17, weight: 'bold', color: C.gold, align: 'right' });
    },
  });
  const buySheet = id => () => {
    const p = G.player, it = G.DATA.items[id], pr = price(it), known = M.learned(it), many = STACK.includes(it.type), have = G.Items.count(id), gear = M.EQUIP.includes(it.type);
    const n = many ? S.n : 1, poor = p.stella < pr * n, max = many ? Math.max(1, Math.min(99, Math.floor(p.stella / pr))) : 1;
    const worn = Object.values(p.equipment).includes(id);
    const c = M.itemCard(id);
    const acts = [];
    if (known) acts.push({ label: 'もう覚えている', off: true, fn: () => { } });
    else {
      if (gear && have) acts.push({ label: 'いま装備する', icon: it.type, fn: () => { G.Items.equip(id); } });
      if (!(have && ['weapon', 'armor'].includes(it.type))) acts.push({ label: poor ? `あと ${st(pr * n - p.stella)} 足りない` : `買う  ${st(pr * n)}`, icon: poor ? 'lock' : 'coin', kind: gear && have ? 'plain' : 'main', off: poor, stay: gear, fn: () => { buy(id, n); S.n = 1; } });
    }
    return {
      ...c, kind: `${c.kind}  ${worn ? 'いま装備している' : have ? `持っている数 ${have}` : 'まだ持っていない'}`, acts,
      lines: [gear && have && !worn ? { t: '手に入れた。身につけると、すぐ力になる。', icon: 'check', color: C.teal, weight: 'bold' } : { t: `値段 ${st(pr)}   所持金 ${st(p.stella)}`, icon: 'coin', color: poor ? C.coral : C.gold, weight: 'bold' }, ...c.lines],
      extra: many && !known ? stepper(max, pr) : null,
    };
  };
  const sellSheet = id => () => {
    const it = G.DATA.items[id], qty = G.Items.count(id);
    if (!qty) return null;
    const c = M.itemCard(id, { view: false });
    return {
      ...c, rows: [], kind: `${c.kind}  持っている数 ${qty}`,
      lines: [{ t: `ひとつ ${st(half(it))} で売れる`, icon: 'coin', color: C.gold, weight: 'bold' }, { t: M.about(it), color: C.dim }],
      extra: qty > 1 ? stepper(qty, half(it), true) : null,
      acts: [{ label: `売る  ${st(half(it) * (qty > 1 ? S.n : 1))}`, icon: 'coin', kind: 'main', fn: () => { sell(id, qty > 1 ? S.n : 1); S.n = 1; } }],
    };
  };
  const show = build => K.go(() => { S.n = 1; M.openSheet(build); }, null);

  const draw = (ctx, w, h) => {
    ctx_ = ctx; M.paper(ctx); K.begin(ctx, w, h);
    const def = S.def, p = G.player, cut = Math.round(off() * 100), name = T.plain ? T.plain(def.name) : def.name;
    const face = (x, y, s) => K.face(ctx, 'npc', def.id, x, y, s);
    const seg = [['buy', '買う', 'shop'], ['sell', '売る', 'coin']], pick = m => { S.mode = m; K.S.scrolls = {}; G.audio.sfx('ui'); };
    let y = P.top + 4;
    if (P.wide) {
      K.title(ctx, name, { size: 17, face, sub: `所持金 ${st(p.stella)}${cut ? `  仲良し割引 ${cut}%` : ''}` });
      K.segs(ctx, P.x + P.bw - K.TAP - 12 - 230, P.head + 2, 230, seg, S.mode, pick);
    } else {
      K.title(ctx, name, { size: 17, face, sub: cut ? `仲良し割引 ${cut}%` : S.mode === 'buy' ? 'いらっしゃい' : '何を売ってくれる?', money: true });
      K.segs(ctx, P.x, y, P.bw, seg, S.mode, pick);
      y += K.TAP + 8;
    }
    const k = K.pageIn('shop' + S.mode), keep = P.k; P.k *= k; ctx.globalAlpha = P.k; y += Math.round((1 - k) * 8);
    const cols = P.wide ? 2 : 1, cw = (P.bw - 8 * (cols - 1)) / cols, rh = 66, list = S.mode === 'buy' ? stock() : sellable(), want = S.mode === 'buy' && G.Guide.wants ? G.Guide.wants() : null, wi = list.indexOf(want);
    // 目的の品が下に隠れていたら、開いた時に見える所まで送る
    const aim = S.aim > 0 && wi >= 0 ? { to: Math.floor(wi / cols) * (rh + 7) - (P.bottom - y - rh) / 2 } : {};
    S.aim--;
    if (!list.length) M.empty(ctx, 'bag', S.mode === 'buy' ? 'いまは品切れ' : '売れるものがない', S.mode === 'buy' ? 'また来てみよう' : '倒した敵の落とし物や、使わなくなった装備を売れる', y);
    else K.scroll(ctx, 'shop' + S.mode, P.x, y, P.bw, P.bottom - y, (sy, see) => {
      list.forEach((id, i) => {
        const x = P.x + (i % cols) * (cw + 8), ry = sy + 2 + Math.floor(i / cols) * (rh + 7), it = G.DATA.items[id], have = G.Items.count(id);
        if (!see(ry, rh)) return;
        if (S.mode === 'sell') {
          M.itemRow(ctx, id, x, ry, cw, rh, { qty: have, open: show(sellSheet(id)), sub: M.about(it) || M.effect(it), subColor: C.dim, act: { label: '売る', sub: st(half(it)), subColor: C.gold, w: 88, kind: 'main', fn: () => sell(id, 1) } });
          return;
        }
        const pr = price(it), poor = p.stella < pr, known = M.learned(it), worn = Object.values(p.equipment).includes(id);
        M.itemRow(ctx, id, x, ry, cw, rh, {
          qty: have, up: worn || known ? 0 : M.better(id), open: show(buySheet(id)), dim: known, tag: worn ? '装備中' : '', on: id === want, sub: id === want ? `${M.effect(it)}  次の目的` : M.effect(it), subColor: worn ? C.gold : C.teal,
          act: known ? { label: '修得済み', size: 12, w: 88, off: true, kind: 'ghost' }
            : poor ? { label: st(pr), sub: `あと ${G.U.fmt(pr - p.stella)}`, size: 13, w: 88, kind: 'danger', fn: show(buySheet(id)) }
              : { label: '買う', sub: st(pr), subColor: C.gold, w: 88, fn: quick(id) },
        });
      });
      return sy + Math.ceil(list.length / cols) * (rh + 7) + 2;
    }, aim);
    P.k = keep; ctx.globalAlpha = P.k;
    M.drawSheet(ctx);
    K.closeBtn(ctx, M.exit);
    K.drawParty(ctx); K.toast(ctx); K.end(ctx);
  };
  return { open, draw, S };
})();

// ======== 掲示板(街の投稿とお知らせ)と遊び方 ========
G.BoardPage = (() => {
  const K = G.Kit, T = G.Theme, C = T.C, P = K.P, text = K.text, M = G.menus;
  const S = { tab: 'posts', lines: null };
  const enter = () => { M.S.sheet = null; K.opened(); G.game.pushMode('board'); G.audio.sfx('open'); };
  const open = tab => { S.tab = tab === 'patch' ? 'patch' : 'posts'; S.lines = null; enter(); };
  // lines: '【見出し】本文' の配列
  const manual = lines => { S.lines = lines; enter(); };
  const plain = s => (T.plain ? T.plain(s) : s);
  const ICON = [['移動', 'finger'], ['見回す', 'eye'], ['目で追う', 'eye'], ['攻撃', 'attack'], ['回避', 'dodge'], ['魔法', 'magic'], ['属性', 'fire'], ['スキル', 'star'], ['調べる', 'interact'], ['視点', 'camera'], ['カメラ', 'camera'], ['仲間', 'paw'], ['メニュー', 'menu'], ['夜と月', 'moon'], ['回復', 'potion'], ['SOS', 'sos']];
  const TAG = { 攻略Wiki: C.teal, 都市伝説: C.violet, クラン募集: C.gold, 緊急: C.coral };

  // 札: 見出し(色つきの札+題)と本文。高さを返す
  const note = (ctx, b, x, y, w, see) => {
    const tx = x + (b.icon ? 56 : 16), tw = x + w - 14 - tx, head = K.wrap(ctx, b.head, tw, 15, 'bold'), body = b.body.map(t => K.wrap(ctx, t, tw - (b.dot ? 14 : 0), 13.5));
    const lines = body.reduce((a, l) => a + l.length, 0), h = 18 + (b.tag ? 22 : 0) + head.length * 21 + lines * 21 + (b.dot ? body.length * 3 : 0) + 8;
    if (!see(y, h)) return h;
    K.card(ctx, x, y, w, h);
    if (b.icon) T.icon(ctx, b.icon, x + 29, y + Math.min(34, h / 2), 28, C.gold);
    let ty = y + 26;
    if (b.tag) { text(ctx, b.tag, tx, ty - 2, { size: 11, weight: 'bold', color: b.color || C.gold, spacing: 1 }); if (b.right) text(ctx, b.right, x + w - 14, ty - 2, { size: 11, color: C.dim, align: 'right' }); ty += 21; }
    for (const l of head) { text(ctx, l, tx, ty, { size: 15, weight: 'bold', color: b.icon ? C.gold : C.ivory }); ty += 21; }
    for (const ls of body) {
      if (b.dot) { ctx.beginPath(); ctx.arc(tx + 4, ty - 4, 2, 0, 7); ctx.fillStyle = C.gold; ctx.fill(); }
      for (const l of ls) { text(ctx, l, tx + (b.dot ? 14 : 0), ty, { size: 13.5, color: '#d9d6ca' }); ty += 21; }
      if (b.dot) ty += 3;
    }
    return h;
  };
  const draw = (ctx, w, h) => {
    const fl = G.DATA.flavor || { bulletinPosts: [], patchNotes: [] };
    M.paper(ctx); K.begin(ctx, w, h);
    let y = P.top + 4, blocks, key;
    if (S.lines) {
      K.title(ctx, '遊び方'); key = 'manual';
      blocks = S.lines.map(l => { const m = /^【(.+?)】([\s\S]*)$/.exec(l), head = m ? m[1] : ''; const ic = ICON.find(q => head.includes(q[0])); return { head, body: [plain(m ? m[2] : l)], icon: ic ? ic[1] : 'info' }; });
    } else {
      const seg = [['posts', '街の投稿', 'talk'], ['patch', 'お知らせ', 'board']], pick = t => { S.tab = t; K.S.scrolls = {}; G.audio.sfx('ui'); };
      K.title(ctx, P.wide ? '掲示板' : '冒険者掲示板');
      if (P.wide) K.segs(ctx, P.x + P.bw - K.TAP - 12 - 280, P.head + 2, 280, seg, S.tab, pick); else { K.segs(ctx, P.x, y, P.bw, seg, S.tab, pick); y += K.TAP + 8; }
      key = S.tab;
      blocks = S.tab === 'posts'
        ? fl.bulletinPosts.map(q => { const m = /^【(.+?)】\s*([\s\S]*)$/.exec(q.title); return { tag: m ? m[1] : '街の声', color: TAG[m && m[1]], head: plain(m ? m[2] : q.title), body: [plain(q.body)] }; })
        : fl.patchNotes.map(q => ({ tag: `ver ${q.version}`, right: q.date, head: q.title, body: q.items.map(plain), dot: true }));
    }
    const k = K.pageIn('board' + key), keep = P.k; P.k *= k; ctx.globalAlpha = P.k; y += Math.round((1 - k) * 8);
    const cols = P.wide ? 2 : 1, cw = (P.bw - 10 * (cols - 1)) / cols;
    K.scroll(ctx, 'board' + key, P.x, y, P.bw, P.bottom - y, (sy, see) => {
      const ends = Array(cols).fill(sy + 2);
      blocks.forEach(b => { const c = ends.indexOf(Math.min(...ends)); ends[c] += note(ctx, b, P.x + c * (cw + 10), ends[c], cw, see) + 9; });
      return Math.max(...ends);
    });
    P.k = keep; ctx.globalAlpha = P.k;
    K.closeBtn(ctx, M.exit);
    K.toast(ctx); K.end(ctx);
  };
  return { open, manual, draw, S };
})();
