'use strict';
// セーブ・キャラ切替・タイトル・タッチ操作の再発防止テスト。起動し直しも含めて、実際のタップで確かめる
// 実行: node tests/session.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let seed = 7;
Math.random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const noop = () => { };
const ROOT = process.env.ASTRA_ROOT || path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"?]+)[^"]*"><\/script>/g)].map(m => new vm.Script(fs.readFileSync(path.join(ROOT, m[1]), 'utf8'), { filename: m[1] }));

let fails = 0;
const ok = (c, label) => { if (c) console.log('  ok:', label); else { fails++; console.log('  NG:', label); } };
const section = (title, fn) => {
  console.log(`== ${title} ==`);
  const t0 = Date.now();
  try { fn(); } catch (e) { fails++; console.log('  NG: 途中で止まった', String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); }
  if (process.env.TIMES) console.log('  ', Date.now() - t0, 'ms');
};

const PRE = 'astraveil_v1_';
const disk = (init = {}) => ({ map: new Map(Object.entries(init)), full: false, blocked: false });
const listener = () => { const l = {}; return { on: (t, f) => (l[t] = l[t] || []).push(f), fire: (t, e) => (l[t] || []).forEach(f => f(e)) }; };

// ページを1回開く。store を渡し直せば「閉じて開き直した」ことになる
const boot = (store, o = {}) => {
  const texts = [], cv = listener(), win = listener(), doc = listener();
  const st = { now: 1000, raf: null, resets: 0, inputs: [], blobs: [], audio: { state: 'running', resumes: 0 }, prompt: { value: '', ms: 900 }, vw: o.w || 390, vh: o.h || 664 };
  const c2d = new Proxy({ textAlign: 'left' }, {
    get(t, p) {
      if (p === 'measureText') return s => ({ width: [...String(s)].reduce((n, c) => n + (c.charCodeAt(0) < 256 ? 6 : 11), 0) });
      if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
      if (p === 'fillText') return (s, x, y) => texts.push({ s: String(s), x, y, center: t.textAlign === 'center' });
      if (p === 'textAlign') return t.textAlign;
      return typeof p === 'string' ? noop : undefined;
    }, set(t, p, v) { if (p === 'textAlign') t.textAlign = v; return true; },
  });
  let cw = 1;
  const canvas = { get width() { return cw; }, set width(v) { cw = v; st.resets++; }, height: 1, style: {}, getContext: k => k === '2d' ? c2d : null, addEventListener: cv.on, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  const guard = () => { if (store.blocked) throw new Error('SecurityError'); };
  const node = () => new Proxy(function () { }, { get: (t, p) => p === Symbol.toPrimitive ? () => 0 : p === 'length' ? 0 : node(), set: () => true, apply: () => node() });
  const w = {
    console: { log: noop, warn: noop, error: noop }, performance: { now: () => st.now }, innerWidth: st.vw, innerHeight: st.vh, devicePixelRatio: 2,
    document: { hidden: false, getElementById: () => canvas, addEventListener: doc.on, createElement: t => { const e = { style: {}, click: noop, getContext: () => c2d }; if (t === 'input') st.inputs.push(e); return e; } },
    addEventListener: win.on, setTimeout: noop, clearTimeout: noop, setInterval: noop, clearInterval: noop, location: { reload: noop },
    localStorage: {
      getItem: k => { guard(); return store.map.has(k) ? store.map.get(k) : null; },
      setItem: (k, v) => { guard(); if (store.full) throw new Error('QuotaExceededError'); store.map.set(k, String(v)); },
      removeItem: k => { guard(); store.map.delete(k); }, key: i => { guard(); return [...store.map.keys()][i]; }, get length() { guard(); return store.map.size; },
    },
    requestAnimationFrame: f => { st.raf = f; }, confirm: () => true, prompt: () => { st.now += st.prompt.ms; return st.prompt.value; },
    Blob: function (p) { st.blobs.push(p.join('')); }, URL: { createObjectURL: () => 'blob:', revokeObjectURL: noop }, FileReader: function () { this.readAsText = f => { this.result = f; this.onload(); }; },
    AudioContext: function () {
      return new Proxy({}, { get: (t, p) => p === 'state' ? st.audio.state : p === 'resume' ? () => { st.audio.resumes++; } : ['currentTime', 'sampleRate'].includes(p) ? 1 : p === 'createBuffer' ? () => ({ getChannelData: () => [] }) : node(), set: () => true });
    },
    Math,
  };
  w.window = w; w.globalThis = w;
  vm.createContext(w);
  for (const s of scripts) s.runInContext(w);
  const G = w.G;
  const frames = n => { for (let i = 0; i < n; i++) { st.now += 1000 / 60; texts.length = 0; st.raf(st.now); } };
  const wait = sec => { for (let i = 0; i < sec * 20; i++) { st.now += 50; texts.length = 0; st.raf(st.now); } };
  const touch = (type, x, y, id = 1, left = []) => cv.fire(type, { type, preventDefault: noop, changedTouches: [{ identifier: id, clientX: x, clientY: y }], touches: type === 'touchend' || type === 'touchcancel' ? left : [{ identifier: id }] });
  const tap = (x, y) => { touch('touchstart', x, y); frames(2); touch('touchend', x, y); frames(2); };
  const inside = t => t.x >= 0 && t.x <= st.vw && t.y >= 6 && t.y <= st.vh - 2;
  const find = (s, nth = 0) => { const same = texts.filter(t => t.s === s); return (same.length ? same : texts.filter(t => t.s.includes(s)))[nth]; };
  // 画面に見えている文字をタップする(画面の外にあれば押せない)
  const tapText = (s, nth) => { frames(1); const t = find(s, nth); if (!t || !inside(t)) return false; tap(t.x + (t.center ? 0 : 6), t.y - 4); return true; };
  const talkOut = () => { for (let i = 0; i < 80 && G.game.mode === 'dialog' && !G.dialog.choosing; i++) tap(st.vw / 2, 40); };
  const g = {
    G, st, win, doc, store, frames, wait, touch, tap, tapText, find, inside, talkOut, texts,
    btn: a => G.input.touchButtons.find(b => b.action === a),
    chars: () => [...store.map.keys()].filter(k => k.startsWith(PRE + 'char_')).map(k => ({ k, d: JSON.parse(store.map.get(k)) })),
    char: name => g.chars().filter(c => c.d.player.name === name),
    slot: i => JSON.parse(store.map.get(PRE + i) || 'null'),
    // システム画面でスロットの行を押し、開いた札のボタンを押す(実際の操作どおり)
    slotTap: (i, load) => { g.wait(0.5); const t = texts.find(t => t.s.startsWith(`${i + 1}  `)); if (!t) return false; tap(t.x + 6, t.y - 4); return load ? tapText('読み込む') : tapText('ここに保存') || tapText('上書き保存'); },
    system: () => { while (G.game.mode !== 'play') G.game.popMode(G.game.mode); G.menus.openTab('system'); frames(2); },
    start: name => { G.game.newGame(name); G.game.timers.length = 0; G.player.tutorDone = true; frames(3); talkOut(); return G.player; },
    hide: () => { w.document.hidden = true; doc.fire('visibilitychange', {}); w.document.hidden = false; },
  };
  frames(2);
  return g;
};
const put = (store, k, d) => store.map.set(PRE + k, JSON.stringify(d));
// 実際のゲームに書かせた昔の形式の記録(持ち主・数値の時刻なし)
const oldSave = (name, tweak) => {
  const s = disk(), g = boot(s); g.start(name); g.wait(30);
  const d = g.chars()[0].d; delete d.charKey; delete d.ts; tweak(d); return d;
};

section('スロットをロードしても、遊んでいた別のキャラは消えない', () => {
  for (const slot of [0, 1, 2]) {
    const s = disk(); let g = boot(s);
    g.start('アオイ').stella = 111; g.system(); g.slotTap(slot);
    g.G.player.stella = 222; g.G.game.modeStack = ['play']; g.wait(30);
    g = boot(s); g.start('ベニ').stella = 777; g.wait(30);
    g.system(); g.slotTap(slot, true); g.talkOut(); g.tapText('この時点に戻す') || g.tapText('読み込む');
    ok(g.G.player.name === 'アオイ' && g.G.player.stella === 111 && g.G.game.mode === 'play', `スロット${slot + 1}: 保存した時点のアオイで再開する`);
    const before = s.map.get(PRE + slot);
    g.G.player.stella = 333; g.wait(30);
    ok(g.char('ベニ').length === 1 && g.char('ベニ')[0].d.player.stella === 777, `スロット${slot + 1}: ベニは最後の状態のまま残る`);
    ok(g.char('アオイ').length === 1 && g.char('アオイ')[0].d.player.stella === 333, `スロット${slot + 1}: 続きはアオイの記録に自動保存される(増えも消えもしない)`);
    ok(s.map.get(PRE + slot) === before, `スロット${slot + 1}: 控えは自動保存で書き換わらない`);
  }
});

section('持ち主の記録がない昔のスロット', () => {
  const past = oldSave('アオイ', d => { d.player.playT = 1000; d.player.stella = 50; });
  const s = disk(); put(s, 'char_a', { ...past, player: { ...past.player, playT: 5000, stella: 900 } }); put(s, 1, past);
  let g = boot(s); g.start('ベニ'); g.G.save.load(1); g.wait(30);
  ok(g.char('アオイ').length === 1 && g.char('アオイ')[0].k === PRE + 'char_a' && g.char('ベニ').length === 1, '同じ冒険の続きなら、元のキャラに戻る');
  const other = oldSave('アオイ', d => { d.player.playT = 100; d.player.kills = 80; });
  const s2 = disk(); put(s2, 'char_a', { ...past, player: { ...past.player, playT: 5000, kills: 3, stella: 900 } }); put(s2, 1, other);
  g = boot(s2); g.start('ベニ'); g.G.save.load(1); g.wait(30); g.G.save.load(1); g.wait(30);
  ok(JSON.parse(s2.map.get(PRE + 'char_a')).player.stella === 900, '同じ名前の別の冒険は上書きしない');
  ok(g.char('アオイ').length === 2, '何度ロードしてもキャラは増殖しない');
});

section('スロットに取り残された続きを起動時に戻す', () => {
  const now = oldSave('アオイ', d => { d.player.playT = 600; d.player.stella = 10; });
  const s = disk(); put(s, 'char_a', now); put(s, 2, { ...now, player: { ...now.player, playT: 9000, level: 14, stella: 4000 } });
  let g = boot(s); const n = g.char('アオイ');
  ok(n.length === 2 && n.some(c => c.d.player.stella === 4000) && n.some(c => c.d.player.stella === 10), '進んだ記録も元の記録も一覧にある');
  ok(g.G.game.mode === 'dialog', '戻したことを知らせる'); g.talkOut();
  g = boot(s); ok(g.char('アオイ').length === 2 && g.G.game.mode === 'title', '二度目の起動では何もしない');
  const s2 = disk(); put(s2, 'char_a', { ...now, player: { ...now.player, playT: 9000 } }); put(s2, 1, now);
  g = boot(s2); ok(g.char('アオイ').length === 1 && g.G.game.mode === 'title', 'ふつうの控えはそのまま');
});

section('スロットの上書きは確認してから', () => {
  const s = disk(), g = boot(s); g.start('アオイ').stella = 1; g.system(); g.slotTap(0);
  ok(g.slot(0) && g.slot(0).player.stella === 1, '空きスロットにはすぐ保存できる');
  g.G.player.stella = 2; g.system(); g.slotTap(0); g.talkOut(); g.tapText('やめる'); ok(g.slot(0).player.stella === 1, 'やめると控えは変わらない');
  g.system(); g.slotTap(0); g.talkOut(); g.tapText('上書きする'); ok(g.slot(0).player.stella === 2, '選べば上書きされる');
});

section('空き容量がないとき', () => {
  const s = disk(); let g = boot(s); g.start('アオイ'); g.system(); g.slotTap(0);
  g = boot(s); g.start('ベニ'); g.wait(30); s.full = true; const before = JSON.stringify([...s.map]);
  g.system(); g.slotTap(1); g.frames(5);
  ok(!g.find('に保存した') && g.G.game.mode === 'dialog', '手動保存の失敗を成功と言わない'); g.talkOut();
  g.system(); g.slotTap(0, true); g.talkOut(); g.tapText('この時点に戻す') || g.tapText('読み込む');
  ok(g.G.player.name === 'ベニ' && JSON.stringify([...s.map]) === before, 'いまのキャラを保存できないなら切り替えない');
});

section('localStorage が使えないブラウザでも遊べる', () => {
  const s = disk(); s.blocked = true; const g = boot(s); g.frames(30);
  ok(g.texts.some(t => t.s.includes('保存できない') && g.inside(t)), 'タイトルで保存できないことを知らせる');
  g.start('アオイ'); g.wait(30); ok(g.G.player.name === 'アオイ' && g.G.game.mode === 'play', '自動保存の時刻を過ぎても動き続ける');
});

section('壊れた記録', () => {
  const s = disk({ [PRE + 'char_x']: '{"player":', [PRE + '1']: '{}' }), g = boot(s);
  g.start('アオイ').stella = 5; g.G.save.load(1); g.talkOut();
  ok(g.G.player.name === 'アオイ' && g.G.player.stella === 5 && g.G.game.modeStack[0] === 'play', '読めない控えを選んでも、いまの冒険は続く');
});

section('書き出しと読み込み', () => {
  const s = disk(), g = boot(s); g.start('アオイ').stella = 4321; g.G.save.exportJson(); const file = g.st.blobs[0];
  g.G.player.stella = 5000; g.G.save.importJson(); const inp = g.st.inputs.pop(); inp.files = ['こわれた']; inp.onchange(); g.talkOut();
  ok(g.G.player.stella === 5000 && g.chars().length <= 1, '違うファイルを選んでも何も起きない');
  inp.files = [file]; inp.onchange(); g.wait(30);
  ok(g.G.player.stella === 4321 && g.char('アオイ').length === 2 && g.char('アオイ').some(c => c.d.player.stella === 5000), '別のキャラとして追加され、元のキャラも最新のまま残る');
});

section('閉じる直前まで保存されている', () => {
  const s = disk(), g = boot(s); g.start('アオイ'); g.G.player.stella = 55; g.hide();
  ok(g.char('アオイ').length === 1 && g.char('アオイ')[0].d.player.stella === 55, '画面が隠れた瞬間に保存');
  g.G.player.stella = 66; g.win.fire('pagehide', {}); ok(g.char('アオイ')[0].d.player.stella === 66, 'ページを離れる瞬間に保存');
  g.G.player.stella = 77; g.G.menus.openTab('items'); g.wait(30); ok(g.char('アオイ')[0].d.player.stella === 77, 'メニューを開いたままでも自動保存');
  g.G.player.stella = 88; g.tapText('✕ 閉じる'); g.frames(3); ok(g.G.game.mode === 'play' && g.char('アオイ')[0].d.player.stella === 88, 'メニューを閉じた直後にも保存');
  g.G.player.dead = true; g.G.player.stella = 1; g.hide(); ok(g.char('アオイ')[0].d.player.stella === 88, '倒れている間は保存しない');
});

section('強敵を倒した直後に閉じても、報酬も結果も残る', () => {
  const s = disk(), g = boot(s); g.start('アオイ'); g.G.world.load('ruins', 16, 10);
  const boss = g.G.world.spawnEnemy('kagachimaru', g.G.player.x + 120, g.G.player.y), inv = JSON.stringify(g.G.player.inventory);
  for (let i = 0; i < 500 && !boss.dead; i++) g.G.Combat.playerHit(boss, { mult: 80 });
  const d = g.char('アオイ')[0] && g.char('アオイ')[0].d;
  ok(!!d && d.quests.flags.starsteel_open, '強敵を倒した瞬間に保存');
  const sure = g.G.DATA.enemies.kagachimaru.drops.filter(x => x.p >= 1).map(x => x.item);
  ok(!!d && sure.length > 0 && sure.every(i => i === 'stella' || d.player.inventory[i] > (JSON.parse(inv)[i] || 0)), `一点物も一緒に保存される(${sure})`);
  ok(!g.G.world.entities.some(e => e.kind === 'pickup' && !e.dead), '報酬が地面に取り残されない');
  const g2 = boot(disk()); g2.start('アオイ'); g2.G.world.load('ruins', 16, 10); const b2 = g2.G.world.spawnEnemy('kagachimaru', g2.G.player.x + 120, g2.G.player.y);
  g2.G.player.dead = true; b2.hp = 0; b2.die(); ok(g2.G.player.inventory.scroll_setsuna > 0, '相討ちで倒れても報酬は受け取れる');
});

section('導入の会話の途中で閉じても、最初の依頼が受けられる', () => {
  const s = disk(); let g = boot(s); g.G.game.newGame('アオイ'); g.frames(60);
  ok(g.G.game.mode === 'dialog', '導入の会話が出ている'); g.hide();
  g = boot(s); g.tapText('続きから'); g.frames(5); ok(!!g.G.quests.active.q_first_steps, '再開すると依頼が進行中');
});

section('触っている最中に画面の大きさが変わっても、押しっぱなしにならない', () => {
  const g = boot(disk()); g.start('アオイ'); const L = g.btn('magic');
  g.touch('touchstart', L.x, L.y); g.frames(2); ok(g.G.input.held('magic'), '押している');
  const n = g.st.resets; g.win.fire('resize', {}); ok(g.st.resets === n, '大きさが同じなら画面を作り直さない');
  g.touch('touchend', L.x, L.y); ok(!g.G.input.held('magic'), '指を離せば必ず止まる');
  const A = g.btn('attack'); g.touch('touchstart', A.x, A.y, 5); g.touch('touchend', 9, 9, 6, []); ok(!g.G.input.held('attack'), '離した通知が欠けても、全部の指が離れたら止まる');
});

section('ヒットストップ中に押したボタンも効く', () => {
  const g = boot(disk()); g.start('アオイ'); g.G.fx.hitstop(0.1); g.frames(1); const M = g.btn('menu');
  g.touch('touchstart', M.x, M.y); g.frames(1); g.touch('touchend', M.x, M.y); g.frames(20); ok(g.G.game.mode === 'menu', '動き出した直後にメニューが開く');
});

section('世界の変化を知らせる画面', () => {
  const g = boot(disk(), { w: 750, h: 342 }); g.start('アオイ');
  g.G.ui.worldChange('一つ目', ['変化その一', '変化その二', '変化その三']); g.G.ui.worldChange('二つ目', ['変化']); g.frames(10); g.tap(300, 200); g.frames(20);
  ok(g.G.game.mode === 'worldchange' && !!g.find('一つ目'), '連打の続きで読む前に消えない'); ok(!g.find('続行'), '押しても効かないうちは「続行」を出さない');
  g.frames(60); const go = g.find('続行'), last = g.find('変化その三'); ok(go && g.inside(go) && go.y > last.y + 10, '低い画面でも「続行」が文章の下に見える');
  g.tap(300, 200); g.frames(90); ok(!!g.find('二つ目'), '二つ続いたら順番に見せる'); g.tap(300, 200); ok(g.G.game.mode === 'play', '最後まで読めば戻る');
  g.G.ui.worldChange('三つ目', ['変化']); g.frames(90); g.win.fire('keydown', { code: 'KeyE', key: 'e', preventDefault: noop }); g.frames(2); ok(g.G.game.mode === 'play', 'キーボードでも閉じる');
});

section('タイトル: どの画面からも戻れて、全員を選べる', () => {
  const base = oldSave('誰か', noop);
  for (const [w, h] of [[390, 664], [750, 342], [375, 548]]) for (const n of [0, 2, 5, 7]) {
    const s = disk(); for (let i = 0; i < n; i++) put(s, 'char_' + i, { ...base, date: `2026/7/${9 + i} 1:02:03`, player: { ...base.player, name: `仲間${i}` } });
    const at = `${w}x${h} ${n}人`; const g = boot(s, { w, h }); let good = true;
    for (const t of n ? ['続きから', 'キャラクター選択', '新しいキャラ', '操作方法', 'パッチノート', 'クレジット'] : ['はじめから', '操作方法', 'パッチノート', 'クレジット']) good = good && !!g.find(t) && g.inside(g.find(t));
    ok(good, `${at}: 最初の画面のボタンが全部見える`);
    if (n) ok(g.find('続きから').s.includes(`仲間${n - 1}`), `${at}: 「続きから」は一番新しいキャラ`);
    for (const t of [n ? '新しいキャラ' : 'はじめから', 'クレジット', ...(n ? ['キャラクター選択'] : [])]) { const went = g.tapText(t); ok(went && !!g.find('戻る') && g.tapText('戻る') && !!g.find('クレジット') && !g.find('開発チーム'), `${at}: ${t} から戻れる`); g.G.title.S.step = 'main'; }
    if (n) { g.tapText('キャラクター選択'); const seen = new Set(); for (let p = 0; p < 8; p++) { g.frames(1); for (const t of g.texts) { const m = /^仲間\d/.exec(t.s); if (m && g.inside(t)) seen.add(m[0]); } g.tapText('▶'); } ok(seen.size === n, `${at}: 全員を選べる(${seen.size}人)`); ok(!g.find('ASTRAVEIL'), `${at}: 見出しがロゴに重ならない`); }
  }
});

section('名前の入力をやめたら始まらない', () => {
  let g = boot(disk()); g.st.prompt = { value: null, ms: 900 }; g.tapText('はじめから'); g.tapText('ヴェイルノート'); g.frames(200); ok(!g.G.player, 'キャンセルでキャラは作られない');
  g = boot(disk()); g.st.prompt = { value: null, ms: 0 }; g.tapText('はじめから'); g.tapText('ヴェイルノート'); g.frames(200); ok(!!g.G.player, '入力欄を出せないブラウザでも始められる');
});

section('相手や「話す」を直接タップして話せる', () => {
  const near = () => { const g = boot(disk()); g.start('アオイ'); g.G.world.load('alba_town', 12, 14); const n = g.G.world.entities.find(e => e.kind === 'npc' && e.id === 'mireille');
    g.G.world.S.entities = g.G.world.entities.filter(e => e === n || (e.kind !== 'npc' && e.kind !== 'fake')); n.wander = 0; g.G.player.x = n.x + 30; g.G.player.y = n.y + 20; g.G.player.vx = g.G.player.vy = 0; g.frames(40); return { g, n, sx: n.x - g.G.cam.x, sy: n.y - g.G.cam.y }; };
  let t = near(); ok(t.g.tapText('話す') && t.g.G.game.mode === 'dialog', '「話す」の表示を押すと会話が始まる');
  t = near(); t.g.tap(t.sx, t.sy - 14); ok(t.g.G.game.mode === 'dialog', '相手の体を押すと会話が始まる');
  t = near(); t.g.touch('touchstart', t.sx, t.sy - 14); t.g.touch('touchmove', t.sx + 40, t.sy - 14); t.g.frames(3); t.g.touch('touchend', t.sx + 40, t.sy - 14); t.g.frames(2); ok(t.g.G.game.mode === 'play', '相手の上から指を滑らせたときは話しかけない');
  t = near(); t.g.G.world.spawnEnemy('packhound', t.g.G.player.x + 60, t.g.G.player.y); t.g.touch('touchstart', t.sx, t.sy - 14); t.g.touch('touchend', t.sx, t.sy - 14); ok(t.g.G.game.mode === 'play', '敵が近いときは体を押しても会話にならない');
});

section('音の設定と復帰', () => {
  const s = disk(); let g = boot(s); g.start('アオイ'); g.system(); g.tapText('設定'); g.tapText('音: ON'); ok(!g.G.audio.enabled, '消音できる');
  g = boot(s); ok(!g.G.audio.enabled, '開き直しても消音のまま'); g.start('アオイ'); g.system(); g.tapText('設定'); g.tapText('音: OFF'); g.st.audio.state = 'interrupted'; g.st.audio.resumes = 0; g.tap(200, 5); ok(g.st.audio.resumes > 0, '着信などで止まった音が、触れば戻る');
});

console.log(fails ? `\n失敗 ${fails}件` : '\nすべて成功');
process.exit(fails ? 1 : 0);
