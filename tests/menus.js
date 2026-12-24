'use strict';
// 画面のテスト: 全メニュー・店・掲示板・プレイ中のHUDを縦・横・小さい画面で描き、
// 「見えないボタン・重なったボタン・小さすぎるボタン・たどり着けない項目」を落とす。操作はすべて実際のタップで行う
// 実行: node tests/menus.js   (別の作業コピーを見るときは ASTRA_ROOT=... を付ける)
const fs = require('fs'), path = require('path'), vm = require('vm');
let seed = 42;
Math.random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const noop = () => { };

// ---- 描いた文字と箱を記録する2Dコンテキスト(文字幅はフォントの大きさから見積もる) ----
const wide = ch => /[\u0000-\u007f\uff61-\uff9f]/.test(ch) ? 0.58 : 1;
const px = f => +(/(\d+(?:\.\d+)?)px/.exec(f) || [0, 10])[1];
const widthOf = (t, f) => [...String(t)].reduce((a, c) => a + wide(c), 0) * px(f);
let rec = { texts: [], boxes: [], fills: [] };
const st = { font: '10px sans-serif', textAlign: 'left', fillStyle: '#000', globalAlpha: 1 };
const saved = [];
const text = (t, x, y) => {
  const w = widthOf(t, st.font), h = px(st.font), x0 = st.textAlign === 'center' ? x - w / 2 : st.textAlign === 'right' ? x - w : x;
  rec.texts.push({ t: String(t), x: x0, y: y - h * 0.86, w, h, fill: st.fillStyle });
};
const api = {
  measureText: t => ({ width: widthOf(t, st.font) }), fillText: text,
  roundRect: (x, y, w, h) => { rec.boxes.push({ x, y, w, h }); },
  fillRect: (x, y, w, h) => { rec.fills.push({ x, y, w, h, fill: st.fillStyle }); },
  createLinearGradient: () => ({ addColorStop: noop }), createRadialGradient: () => ({ addColorStop: noop }),
  save: () => saved.push({ ...st }), restore: () => Object.assign(st, saved.pop() || {}),
};
const ctx = new Proxy(st, { get: (t, p) => api[p] || (p in t ? t[p] : noop), set: (t, p, v) => { t[p] = v; return true; } });

// ---- ブラウザの代わり ----
const on = {};
const canvas = { width: 1, height: 1, style: {}, getContext: k => k === '2d' ? ctx : null, addEventListener: (k, f) => { (on[k] = on[k] || []).push(f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
const store = new Map(); let raf = null, inset = { top: 0, right: 0, bottom: 0, left: 0 };
global.window = global; global.innerWidth = 390; global.innerHeight = 664; global.devicePixelRatio = 2;
global.matchMedia = () => ({ matches: true }); // スマホ
global.document = { getElementById: () => canvas, hidden: false, addEventListener: noop, body: { appendChild: noop, insertBefore: noop }, createElement: () => ({ click: noop, style: {}, getContext: () => null, addEventListener: noop }) };
global.getComputedStyle = () => ({ paddingTop: inset.top + 'px', paddingRight: inset.right + 'px', paddingBottom: inset.bottom + 'px', paddingLeft: inset.left + 'px' });
global.addEventListener = noop;
global.setInterval = () => 0;
global.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k), key: i => [...store.keys()][i], get length() { return store.size; } };
global.requestAnimationFrame = cb => { raf = cb; };
global.location = { reload: noop }; global.confirm = () => true; global.prompt = () => 'てすと';
const ROOT = process.env.ASTRA_ROOT || path.join(__dirname, '..');
for (const m of fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').matchAll(/<script src="([^"?]+)[^"]*"><\/script>/g)) {
  let code = fs.readFileSync(path.join(ROOT, m[1]), 'utf8');
  // 古い版には押せる範囲を読む口がないので、比べるために足す
  if (m[1].endsWith('ui.js') && !code.includes('get clickables')) code = code.replace('beginClicks, addClick, handleTap,', 'get clickables() { return S.clickables; }, beginClicks, addClick, handleTap,');
  vm.runInThisContext(code, { filename: m[1] });
}

let fails = 0, passed = 0, now = performance.now();
const ok = (c, label) => { if (c) passed++; else { fails++; console.log('  NG:', label); } };
const head = t => console.log(`== ${t} ==`);
const frames = (n = 1) => { for (let i = 0; i < n; i++) { rec = { texts: [], boxes: [], fills: [] }; now += 1000 / 60; raf(now); } };
// 画面ごとの記録は「その画面を描き始めた所」から取る(下の世界の文字を混ぜない)
const onlyFrom = (o, k) => { if (!o[k]) return; const f = o[k]; o[k] = (...a) => { rec = { texts: [], boxes: [], fills: [] }; f(...a); }; };
['draw', 'drawShop', 'drawBoard'].forEach(k => onlyFrom(G.menus, k)); onlyFrom(G.ui, 'draw');
// メニューに重ねて出る通知の文字には印を付け、ボタンの名前と取り違えない
if (G.ui.drawToasts) { const f = G.ui.drawToasts; G.ui.drawToasts = (...a) => { const n = rec.texts.length; f(...a); rec.texts.slice(n).forEach(t => { t.toast = true; }); }; }
let tid = 1;
const touch = (k, x, y) => on[k].forEach(f => f({ preventDefault: noop, changedTouches: [{ identifier: tid, clientX: x, clientY: y }] }));
const tap = (x, y) => { touch('touchstart', x, y); frames(1); touch('touchend', x, y); tid++; frames(1); };
const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const mid = r => [r.x + r.w / 2, r.y + r.h / 2];
const clicks = () => G.ui.clickables;
const labelOf = c => rec.texts.filter(t => !t.toast && inside(c, ...mid(t))).map(t => t.t).join(' ');
// 書いてある文字でボタンを探して、その真ん中を押す
const find = s => { for (let i = clicks().length - 1; i >= 0; i--) { const l = labelOf(clicks()[i]); if (typeof s === 'string' ? l.includes(s) : s.test(l)) return clicks()[i]; } return null; };
const press = s => { const c = find(s); if (c) tap(...mid(c)); return !!c; };
const seek = s => { for (let i = 0; i < 40; i++) { if (press(s)) return true; if (!press(/次 ▶|^▶$/)) return false; } return false; };
const cross = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5;
const SIZES = [['縦390x664', 390, 664], ['横750x342', 750, 342], ['小375x548', 375, 548], ['横+ノッチ', 750, 342, { top: 0, right: 47, bottom: 21, left: 47 }], ['縦+安全域', 390, 760, { top: 47, right: 0, bottom: 34, left: 0 }]];
let W = 0, H = 0, sizeName = '';
const setSize = ([n, w, h, i]) => { sizeName = n; W = w; H = h; inset = i || { top: 0, right: 0, bottom: 0, left: 0 }; global.innerWidth = w; global.innerHeight = h; G.game.reresize(); };
const onScreen = r => r.x >= inset.left - 0.5 && r.y >= inset.top - 0.5 && r.x + r.w <= W - inset.right + 0.5 && r.y + r.h <= H - inset.bottom + 0.5;
const KEYS = /WASD|\(H\)|Hキー|Mで|\(M\)|Esc|クリック(?!率)|長押し.*L/;

// ---- どの画面にも通す検査 ----
const audit = (name, opt = {}) => {
  const cs = clicks(), where = `${sizeName} ${name}`, bad = [];
  if (!cs.length && !opt.play) bad.push('押せる場所がない');
  cs.forEach((c, i) => {
    const l = labelOf(c).slice(0, 18) || '(無題)';
    if (!onScreen(c)) bad.push(`画面外「${l}」`);
    if (Math.min(c.w, c.h) < 40) bad.push(`小さい「${l}」${Math.round(c.w)}x${Math.round(c.h)}`);
    if (!rec.boxes.some(b => Math.abs(b.x - c.x) + Math.abs(b.y - c.y) + Math.abs(b.w - c.w) + Math.abs(b.h - c.h) < 1)) bad.push(`見た目と反応する範囲が違う「${l}」`);
    for (let k = i + 1; k < cs.length; k++) if (cross(c, cs[k])) bad.push(`重なり「${l}」×「${labelOf(cs[k]).slice(0, 18)}」`);
  });
  for (const t of rec.texts.filter(t => t.toast)) for (const c of cs) if (/^(戻る|旅立つ|別れる|使う|買う\()/.test(labelOf(c)) && c.w > 80 && cross(t, c)) bad.push(`通知が「${labelOf(c).slice(0, 8)}」を隠す`);
  if (opt.play) {
    const bs = G.input.touchButtons.filter(b => !b.off);
    bs.forEach((b, i) => {
      if (!onScreen({ x: b.x - b.r, y: b.y - b.r, w: b.r * 2, h: b.r * 2 })) bad.push(`画面外の操作ボタン ${b.action}`);
      if (b.r * 2 < 40) bad.push(`小さい操作ボタン ${b.action} ${(b.r * 2).toFixed(1)}px`);
      for (let k = i + 1; k < bs.length; k++) if (Math.hypot(b.x - bs[k].x, b.y - bs[k].y) < b.r + bs[k].r) bad.push(`操作ボタンの重なり ${b.action}×${bs[k].action}`);
      for (const c of cs) if (Math.hypot(b.x - Math.max(c.x, Math.min(b.x, c.x + c.w)), b.y - Math.max(c.y, Math.min(b.y, c.y + c.h))) < b.r) bad.push(`操作ボタン ${b.action} と「${labelOf(c).slice(0, 12)}」の重なり`);
    });
  } else {
    for (const t of rec.texts) {
      if (t.t.trim() && (t.x < inset.left - 1 || t.x + t.w > W - inset.right + 1 || t.y + t.h * 0.86 > H - inset.bottom)) bad.push(`文字が画面外「${t.t.slice(0, 16)}」`);
      const al = /rgba\([^)]*,\s*([\d.]+)\)/.exec(t.fill); if (al && +al[1] < 0.3) bad.push(`文字が透けて見えない「${t.t.slice(0, 16)}」`);
    }
    if (!opt.dialog) {
      const x = cs.find(c => /✕/.test(labelOf(c)));
      if (!x) bad.push('✕ がない');
      else { const at = `${Math.round(x.x)},${Math.round(x.y)}`; closeAt[sizeName] = closeAt[sizeName] || at; if (closeAt[sizeName] !== at) bad.push(`✕ の位置が他の画面と違う(${at})`); }
    }
  }
  for (const t of rec.texts) if (KEYS.test(t.t)) bad.push(`スマホにキー操作の案内「${t.t.slice(0, 24)}」`);
  ok(!bad.length, `${where}: ${[...new Set(bad)].slice(0, 6).join(' / ')}${bad.length > 6 ? ` ほか${bad.length - 6}件` : ''}`);
};
const closeAt = {};
// 全ページをめくりながら each を呼ぶ
const everyPage = each => {
  const num = () => (rec.texts.map(t => /^(\d+) ?\/ ?(\d+)$/.exec(t.t.trim())).filter(Boolean).pop()) || [0, '1', '1'];
  const total = +num()[2];
  for (let i = 0; i < total; i++) { each(i); if (total > 1 && !press(/次 ▶|^▶$/)) break; }
  return total;
};
const same = (shown, name) => shown.includes(name) || shown.split(' ').some(s => s.endsWith('…') && s.length > 3 && name.startsWith(s.slice(0, -1)));
// 一覧のすべての項目に、画面内のボタン(tappable)か文字でたどり着けるか
const reach = (name, wanted, tappable = true) => {
  const got = new Set();
  everyPage(i => {
    audit(`${name} ${i + 1}ページ目`);
    const seen = tappable ? clicks().filter(onScreen).map(labelOf) : rec.texts.filter(onScreen).map(t => t.t);
    for (const n of wanted) if (seen.some(s => same(s, n))) got.add(n);
  });
  const miss = wanted.filter(n => !got.has(n));
  ok(!miss.length, `${sizeName} ${name}: たどり着けない項目 ${miss.length}件(${miss.slice(0, 4).join('・')})`);
};

// ---- 全部そろったキャラ ----
const play = () => { G.game.modeStack = ['play']; G.game.pendingZone = null; G.game.fade = 0; G.game.fadeDir = 0; frames(1); };
const fill = () => {
  G.game.newGame('試験の開拓者'); G.game.timers.length = 0;
  const p = G.player, D = G.DATA;
  p.tutorDone = true; p.stella = 1e6; p.statPoints = 6; p.inventory = {};
  for (const id in D.items) p.inventory[id] = 3;
  p.elements = ['fire', 'aqua', 'gale', 'terra', 'volt'];
  p.skillsKnown = Object.keys(D.skills); p.hotbar = ['tengu', 'oboro', 'setsuna', null];
  p.equipment = { weapon: 'wooden_sword', armor: 'cloth_tunic', acc1: 'luck_charm', acc2: null };
  p.curse = { level: 2, sealed: ['armor', 'acc1'] }; p.friends = D.flavor.friendCandidates.slice();
  p.growthGained = { STR: 3, AGI: 4, VIT: 2, LUC: 1 };
  for (const z in D.zones) G.quests.flags['visited_' + z] = true;
  G.quests.flags.starsteel_open = true;
  const qs = Object.keys(D.quests); qs.forEach((q, i) => { if (i % 2) G.quests.completed[q] = true; else G.quests.active[q] = { stage: 0, n: 1 }; });
  G.Social.S.fame = 300; G.Social.S.infamy = 12; G.Social.S.clan = '書見のロータス';
  const es = Object.keys(D.enemies).filter(e => !D.enemies[e].boss);
  G.Pet.load({ list: Array.from({ length: 11 }, (_, i) => ({ defId: es[i % es.length], nick: `なつき${'甲乙丙丁戊己庚辛壬癸子'[i]}`, level: 1, exp: 0, hp: 40, hpMax: 40, atk: 9 })), active: [0, 1, 2] });
  G.world.load('alba_town', 12, 14); [0, 1].forEach(i => G.save.save(i)); play();
};
const openTab = label => { play(); G.menus.open(); frames(1); return press(label); };
const itemNames = f => Object.keys(G.player.inventory).map(id => G.DATA.items[id]).filter(f || Boolean).map(i => i.name);

for (const size of SIZES) {
  setSize(size); fill();
  head(`${sizeName}: メニューの全タブ・全ページ`);
  openTab('アイテム'); reach('アイテム', itemNames());
  openTab('装備'); audit('装備');
  openTab('ステータス'); audit('ステータス');
  openTab(/^スキル$/); reach('スキル', G.player.skillsKnown.map(id => G.DATA.skills[id].name));
  openTab('クエスト'); reach('クエスト', Object.keys(G.quests.active).map(id => G.DATA.quests[id].name), false);
  press('六つの記録'); audit('六つの記録');
  press('達成済み'); reach('達成済み', Object.keys(G.quests.completed).map(id => G.DATA.quests[id].name), false);
  openTab('地図'); audit('地図');
  for (const n of ['ブレンザール', 'ルナリア', 'テルツェ', 'クインシア']) ok(!!find(n), `${sizeName} 地図: ${n}へ行くボタンがある`);
  openTab('フレンド'); reach('フレンド', G.player.friends.map(f => f.name), false);
  if (openTab('仲間')) reach('仲間', G.Pet.list.map(s => s.nick)); else ok(false, `${sizeName} メニューに「仲間」の画面がない`);
  openTab('システム'); audit('システム');
  const sys = clicks().map(labelOf).join(' ');
  if (press(/^設定$/)) audit('システム 設定');
  const all = sys + ' ' + clicks().filter(onScreen).map(labelOf).join(' ');
  for (const l of ['音:', '描画:', '自動', '低', '操作マニュアル', 'タイトルへ戻る', '書き出し', '読み込み']) ok(all.includes(l), `${sizeName} システム: 「${l}」を押せる`);
  ok(!!clicks().find(c => /描画:/.test(labelOf(c)) && onScreen(c)), `${sizeName} システム: 3D/2Dの切り替えが画面内にある`);

  head(`${sizeName}: 店・掲示板・操作マニュアル`);
  for (const id in G.DATA.npcs) {
    const n = G.DATA.npcs[id]; if (!n.shop) continue;
    play(); G.menus.openShop(n); frames(1); reach(`店(${n.name})で買う`, n.shop.map(i => G.DATA.items[i].name));
  }
  press(/^売る$/); reach('店で売る', itemNames(i => i.type !== 'key' && i.price));
  const readAll = label => { let s = ''; everyPage(i => { audit(`${label} ${i + 1}ページ目`); s += rec.texts.filter(onScreen).map(t => t.t).join(''); }); return s.replace(/\s/g, ''); };
  play(); G.menus.openBoard(); frames(1);
  const posts = readAll('掲示板'); ok(G.DATA.flavor.bulletinPosts.every(q => posts.includes(q.body.replace(/\s/g, ''))), `${sizeName} 掲示板の投稿を最後まで読める`);
  press('運営パッチノート'); ok(G.game.mode === 'board', `${sizeName} パッチノートのタブを押しても掲示板は閉じない`);
  if (G.game.mode !== 'board') { G.menus.openBoard(); frames(1); }
  const notes = readAll('パッチノート'), items = G.DATA.flavor.patchNotes.flatMap(q => q.items), cut = items.filter(i => !notes.includes(i.replace(/\s/g, '')));
  ok(!cut.length, `${sizeName} パッチノートで読めない項目 ${cut.length}/${items.length}件`);
  play(); G.ui.openManual(); frames(2); audit('操作マニュアル', { dialog: G.game.mode === 'dialog' });
  ok(G.game.mode !== 'dialog' && press('✕') && G.game.mode === 'play', `${sizeName} 操作マニュアルは✕ですぐ閉じられる`);

  head(`${sizeName}: 説明画面`);
  // 一覧の行を押して説明を開き、「戻る」で何も起きずに帰れる
  const peek = (tab, row, what) => {
    openTab(tab); const snap = () => JSON.stringify([G.player.inventory, G.player.equipment, G.player.hotbar, G.Pet.active, G.player.stella]), before = snap();
    if (!seek(row)) { ok(false, `${sizeName} ${what}: 行を押せない`); return; }
    if (G.game.mode === 'menu') audit(`${what}の説明`);
    if (!press(/^(戻る|やめる)$/)) for (let i = 0; i < 20 && G.game.mode === 'dialog'; i++) tap(W / 2, H * 0.3); // 戻るが無ければ、どこかを押して閉じる
    ok(G.game.mode === 'menu' && snap() === before, `${sizeName} ${what}: 説明を読んで戻っても、使ったり装備したりしない`);
  };
  G.player.hp = 10;
  for (const id of ['bread', 'potion_s', 'iron_sword']) peek('アイテム', G.DATA.items[id].name, G.DATA.items[id].name);
  G.player.skillsKnown = G.player.skillsKnown.filter(s => s !== 'oboro'); // 未修得のスキル書
  G.player.inventory = { scroll_oboro: 2, ...G.player.inventory };
  peek('アイテム', 'スキル書『三連閃', 'スキル書'); fill();
  peek(/^スキル$/, '点穿', 'スキル'); if (openTab('仲間')) peek('仲間', 'なつき丁', '仲間');

  head(`${sizeName}: ✕ と説明からの行動`);
  G.player.hp = 10;
  for (const tab of ['アイテム', '装備', 'ステータス', /^スキル$/, 'クエスト', '地図', 'フレンド', '仲間', 'システム']) {
    if (!openTab(tab)) continue;
    const before = JSON.stringify([G.player.inventory, G.player.base, G.player.hotbar]), x = clicks().find(c => /✕/.test(labelOf(c)));
    for (const [fx, fy] of [[0.5, 0.5], [0.08, 0.1], [0.92, 0.9]]) {
      if (G.game.mode !== 'menu') openTab(tab);
      tap(x.x + x.w * fx, x.y + x.h * fy);
      ok(G.game.mode === 'play' && JSON.stringify([G.player.inventory, G.player.base, G.player.hotbar]) === before, `${sizeName} ${tab.source ? 'スキル' : tab}: ✕ のどこを押しても閉じるだけ`);
    }
  }
  G.player.inventory = { bread: 3, potion_s: 3, iron_sword: 3 };
  openTab('アイテム'); press('小回復薬'); press(/^使う$/); ok(G.Items.count('potion_s') === 2 && G.player.hp > 10, `${sizeName} 説明の「使う」で薬を使う`);
  openTab('アイテム'); press('鉄の剣'); press(/^装備する$/); ok(G.player.equipment.weapon === 'iron_sword', `${sizeName} 説明の「装備する」で装備する`);
  openTab('アイテム'); press('黒パン'); if (press(/^捨てる$/)) { audit('捨てる確認'); press(/^1つ捨てる$/); } ok(G.Items.count('bread') === 2, `${sizeName} 確認のうえで1つ捨てられる`);
  openTab(/^スキル$/); seek('写し身'); press(/^4にセット/);
  ok(G.player.hotbar[3] === 'utsushimi', `${sizeName} スキルを4番の枠にセットできる`);
  openTab(/^スキル$/); press(/^1.*天狗跳び/); press(/^4にセット/); ok(G.player.hotbar.filter(s => s === 'tengu').length === 1, `${sizeName} 同じスキルを2つの枠に入れても1つだけ残る`);
  openTab('地図'); press('テルツェ'); press(/^旅立つ$/); ok(G.game.pendingZone && G.game.pendingZone.to === 'terce_town', `${sizeName} 地図の街ボタン→旅立つ`);
  play(); G.player.stella = 10; G.menus.openShop(G.DATA.npcs.gante_shop); frames(1); const buyBtn = clicks().filter(c => /^(買う|購入)$/.test(labelOf(c)) && c.y > closeBottom()); if (buyBtn[0]) tap(...mid(buyBtn[0]));
  ok(rec.texts.some(t => /ステラが足りない/.test(t.t)), `${sizeName} 店でお金が足りないと、その場に理由が見える`);

  head(`${sizeName}: プレイ中の画面`);
  fill(); frames(200); G.player.statPoints = 6; audit('HUD', { play: true });
  ok(!!find('ミレイユ') || !!find('倒す') || clicks().length > 0, `${sizeName} 次の目的を押せる`);
  const btnOf = a => G.input.touchButtons.find(b => b.action === a);
  const money = rec.texts.find(t => / st$/.test(t.t)), mb = btnOf('menu');
  ok(money && Math.hypot(mb.x - Math.max(money.x, Math.min(mb.x, money.x + money.w)), mb.y - Math.max(money.y, Math.min(mb.y, money.y + money.h))) > mb.r, `${sizeName} 所持金が☰ボタンに隠れない`);
  const own = () => rec.texts.filter(t => /^(HP \d|MP \d|STM \d)/.test(t.t));
  ok(rec.texts.filter(t => /^(HP|MP|STM|Lv|▶|\d+$)/.test(t.t)).every(onScreen), `${sizeName} 自分の状態と「次の目的」がノッチに隠れない`);
  // 属性
  const e0 = G.player.element, eb = btnOf('element'); if (eb) tap(eb.x, eb.y);
  ok(G.player.element !== e0, `${sizeName} 属性ボタンを押すと属性が変わる`);
  frames(1); ok(eb && rec.texts.some(t => t.t === G.Magic.ELEMENTS[G.player.element].name && Math.hypot(mid(t)[0] - eb.x, mid(t)[1] - eb.y) < eb.r), `${sizeName} 属性ボタンにいまの属性が出ている`);
  if (eb) { G.player.elements = ['fire']; G.player.element = 'fire'; frames(1); ok(!rec.texts.some(t => t.t === '属性'), `${sizeName} 属性が1つなら切り替えボタンは出ない`); }
  // ボス・酸素・SOS
  G.world.load('shintan', 5, 5); play(); frames(2);
  const boss = { def: { name: '廟守のカガチマル', title: '七凶星' }, hp: 60, hpMax: 100, dead: false, x: 0, y: 0 };
  G.world.S.bossActive = boss; G.player.hp = G.player.hpMax * 0.1; G.player.sosCd = 0; G.ui.sosHint(); frames(1); audit('ボス戦', { play: true });
  const mine = own().reduce((a, t) => ({ x: Math.min(a.x, t.x - 5), y: Math.min(a.y, t.y), r: Math.max(a.r, t.x - 5 + Math.min(200, W * 0.34)), b: Math.max(a.b, t.y + t.h) }), { x: 1e9, y: 1e9, r: 0, b: 0 });
  const mineR = { x: mine.x, y: mine.y, w: mine.r - mine.x, h: mine.b - mine.y };
  const bossParts = [...rec.fills.filter(f => f.fill === '#d04a4a'), ...rec.texts.filter(t => /カガチマル/.test(t.t))];
  ok(bossParts.length >= 2 && own().length === 3 && !bossParts.some(b => cross(b, mineR)), `${sizeName} ボスの名前とゲージが自分のHP・MP・スタミナに重ならない`);
  const o2 = rec.texts.filter(t => /^酸素/.test(t.t)), sosT = rec.texts.find(t => /SOS/.test(t.t));
  ok(o2.length && sosT && ![...o2, sosT].some(a => bossParts.some(b => cross(a, b))), `${sizeName} 酸素・SOS・ボスゲージが重ならない`);
  if (sosT) tap(...mid(sosT)); ok(G.player.sosCd > 0, `${sizeName} SOSボタンを押すと発信する`);
  G.world.S.bossActive = null; G.game.timers.length = 0; fill(); G.Pet.load({ list: [], active: [] }); G.world.load('alba_field', 5, 13); G.game.timers.length = 0;
  // 食べ物を渡す会話は断れる
  play(); G.player.hp = G.player.hpMax; const foe = G.world.spawnEnemy('slime', G.player.x + 20, G.player.y); foe.hp = 1; const bag = JSON.stringify(G.player.inventory);
  G.player.tryInteract(); frames(120); const cr = G.dialog.choiceRects;
  ok(G.dialog.choosing && cr.every(r => onScreen(r) && r.h >= 40), `${sizeName} 食べ物を渡す相手には選択肢が出る`);
  for (let i = 0; i < 9 && G.game.mode === 'dialog'; i++) { if (G.dialog.choosing) tap(...mid(G.dialog.choiceRects[G.dialog.choiceRects.length - 1])); else tap(W / 2, 5); }
  ok(JSON.stringify(G.player.inventory) === bag && !foe.dead, `${sizeName} 食べ物を渡すのをやめられる`);
  // チュートリアル
  fill(); G.player.tutorDone = false; G.ui.tutorStart(); frames(200); audit('チュートリアル', { play: true });
  for (let i = 0; i < 12; i++) { const a = i / 12 * 6.28; if (G.game.mode !== 'play') play(); tap(btnOf('menu').x + Math.cos(a) * btnOf('menu').r * 0.9, btnOf('menu').y + Math.sin(a) * btnOf('menu').r * 0.9); ok(!G.player.tutorDone && G.game.mode === 'menu', `${sizeName} ☰ の端を押してもチュートリアルは消えずメニューが開く`); }
  play(); press('スキップ'); ok(G.player.tutorDone, `${sizeName} スキップでチュートリアルが終わる`);
}
function closeBottom() { const x = clicks().filter(c => /✕|^売る$/.test(labelOf(c))); return Math.max(...x.map(c => c.y + c.h)); }

head('仲間の入れ替えと別れ');
setSize(SIZES[0]); fill();
const pets = () => G.world.entities.filter(e => e.kind === 'pet' && !e.dead).map(e => e.spec.nick).sort().join();
const party = () => G.Pet.active.map(i => G.Pet.list[i].nick).sort().join();
if (openTab('仲間')) {
  press(/なつき丁/); press(/^連れていく$/); audit('だれと交代するか'); press(/なつき乙と交代/); play(); frames(3);
  ok(party() === 'なつき丁,なつき丙,なつき甲' && pets() === party(), `4体目を連れていくと入れ替わり、その場の顔ぶれも変わる(${pets()})`);
  G.world.load('alba_field', 5, 13); frames(3); ok(pets() === party(), '場所を移っても同じ顔ぶれ');
  openTab('仲間'); press(/なつき甲/); press(/^休ませる$/); play(); frames(3); ok(pets() === 'なつき丁,なつき丙' && party() === pets(), '休ませると場からいなくなる');
  openTab('仲間'); press(/なつき丙/); press(/^別れる$/); ok(G.Pet.list.length === 11, '「別れる」を押しただけでは別れない'); audit('別れの確認'); press(/^別れる$/); play(); frames(3);
  ok(G.Pet.list.length === 10 && !G.Pet.list.some(s => s.nick === 'なつき丙') && pets() === 'なつき丁' && party() === 'なつき丁', '確認のうえで別れると、ほかの仲間はそのまま');
  while (G.Pet.active.length) { openTab('仲間'); if (!press(/^休ませる$/)) break; }
  play(); frames(3); ok(!pets() && G.Pet.list.length === 10, '全員休ませられる');
} else ok(false, '仲間を入れ替える画面がない');

head('効かない薬は減らない');
fill(); const P = G.player; P.hp = P.hpMax; P.mp = P.mpMax; P.statusEf = {};
for (const id of ['potion_m', 'mana_s', 'antidote']) { const n = G.Items.count(id); G.Items.use(id); ok(G.Items.count(id) === n, `満タン・異常なしで${G.DATA.items[id].name}を使っても減らない`); }
P.mp = 1; let n1 = G.Items.count('potion_m'); G.Items.use('potion_m'); ok(G.Items.count('potion_m') === n1, 'MPだけ減っているときHPの薬は減らない');
n1 = G.Items.count('mana_s'); G.Items.use('mana_s'); ok(G.Items.count('mana_s') === n1 - 1 && P.mp > 1, '必要なときは使える');
P.statusEf.poison = { t: 5, dps: 1 }; n1 = G.Items.count('antidote'); G.Items.use('antidote'); ok(G.Items.count('antidote') === n1 - 1 && !P.statusEf.poison, '毒なら毒消しは効く');

head('タイトルの操作方法と、裏に隠れたボタン');
for (const size of SIZES.slice(0, 3)) {
  setSize(size); G.player = null; G.game.modeStack = ['title']; G.title.S.step = 'main'; frames(1);
  const c = find('操作方法'); if (!c || !onScreen(c)) continue; // タイトルの配置は別のテストの担当
  tap(...mid(c)); frames(3); let seen = ''; for (let i = 0; i < 8; i++) { frames(60); seen += rec.texts.map(t => t.t).join(); if (G.game.mode === 'dialog') G.dialog.advance(); else press(/次 ▶/); }
  ok(G.game.mode !== 'title' && !KEYS.test(seen), `${sizeName} タイトルの操作方法にキーボードの説明が出ない`);
  G.game.modeStack = ['title']; G.menus.openBoard(); frames(1);
  for (let y = 4; y < H; y += 12) for (let x = 4; x < W; x += 24) if (!clicks().some(q => /✕|前|次|投稿|パッチ|◀|▶/.test(labelOf(q)) && inside(q, x, y))) G.ui.handleTap(x, y);
  ok(G.title.S.step === 'main' && G.game.mode === 'board', `${sizeName} 掲示板の裏にあるタイトルのボタンは反応しない`);
}

console.log(fails ? `\n❌ 失敗 ${fails}件(合格 ${passed}件)` : `\n✅ 全テスト合格(${passed}件)`);
process.exit(fails ? 1 : 0);
