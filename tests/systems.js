'use strict';
// スキル・魔法・戦闘効果・ゲームループの再発防止テスト(実際のタッチ入力とフレームループで動かす)
// 実行: node tests/systems.js   別の版を試す: ASTRA_ROOT=<フォルダ> node tests/systems.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let rs = 7;
const seed = n => { rs = n; };
Math.random = () => { rs |= 0; rs = rs + 0x6D2B79F5 | 0; let t = Math.imul(rs ^ rs >>> 15, 1 | rs); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const noop = () => { };
const drawn = []; let capture = false;
const ctxProxy = new Proxy({}, {
  get(t, p) {
    if (p === 'measureText') return s => ({ width: String(s).length * 11 });
    if (p === 'fillText') return (s, x, y) => { if (capture) drawn.push({ s: String(s), x, y }); };
    if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
    return typeof p === 'string' ? noop : undefined;
  }, set() { return true; },
});
const listeners = {};
const canvas = { width: 1, height: 1, style: {}, getContext: k => k === '2d' ? ctxProxy : null, addEventListener: (k, f) => { (listeners[k] = listeners[k] || []).push(f); }, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
const store = new Map(); let raf = null;
global.window = global; global.innerWidth = 390; global.innerHeight = 664; global.devicePixelRatio = 2;
global.document = { getElementById: () => canvas, hidden: false, createElement: () => ({ click: noop, style: {}, getContext: () => null, addEventListener: noop }) };
global.addEventListener = noop; global.confirm = () => true; global.prompt = () => '試験'; global.setInterval = () => 0;
global.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k), key: i => [...store.keys()][i], get length() { return store.size; } };
global.requestAnimationFrame = cb => { raf = cb; };
global.location = { reload: noop };
const logged = []; console.error = (...a) => { logged.push(a.map(x => x && x.stack || String(x)).join(' ')); };
const ROOT = process.env.ASTRA_ROOT || path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
for (const m of html.matchAll(/<script src="([^"?]+)[^"]*"><\/script>/g)) vm.runInThisContext(fs.readFileSync(path.join(ROOT, m[1]), 'utf8'), { filename: m[1] });

let fails = 0, now = performance.now(), stopped = null;
const ok = (c, label) => { if (c) console.log('  ok:', label); else { fails++; console.log('  NG:', label); } };
const section = (name, fn) => { console.log(`== ${name} ==`); try { fn(); } catch (e) { ok(false, `途中で例外: ${e.message}`); } revive(); };
// ブラウザと同じく「次のフレームが予約されなければ画面は止まったまま」を再現する
const frames = n => {
  for (let i = 0; i < n; i++) {
    now += 1000 / 60;
    const f = raf; raf = null;
    if (!f) return;
    lastLoop = f;
    try { f(now); } catch (e) { stopped = e; }
  }
};
let lastLoop = null;
const alive = () => !!raf;
const revive = () => { if (!raf) raf = lastLoop; stopped = null; }; // 次の検査を続けるため
let tid = 1;
const touch = (x, y) => {
  const ev = { preventDefault: noop, changedTouches: [{ identifier: tid++, clientX: x, clientY: y }] };
  for (const f of listeners.touchstart) f(ev);
  return () => { for (const f of listeners.touchend) f(ev); };
};
const btnPos = a => G.input.touchButtons.find(b => b.action === a);
const hold = a => { const b = btnPos(a); return touch(b.x, b.y); };
const push = a => { const up = hold(a); frames(2); up(); frames(1); };
const tap = (x, y) => { touch(x, y)(); frames(2); };
const texts = () => { drawn.length = 0; capture = true; frames(1); capture = false; return drawn.slice(); };
const clear = () => {
  let n = 0;
  while (G.game.mode !== 'play' && n++ < 200) {
    const m = G.game.mode;
    if (m === 'dialog') { if (G.dialog.choosing) G.game.popMode('dialog'); else G.dialog.advance(); }
    else if (m === 'worldchange') G.ui.dismissWorldChange();
    else G.game.popMode(m);
  }
};
if (G.cutin) G.cutin.show = noop;
const fresh = (name = '試験') => { G.game.newGame(name); G.game.timers.length = 0; frames(2); clear(); G.player.tutorDone = true; return G.player; };
const toasts = []; for (const k of ['toast', 'banner', 'exBanner']) { const o = G.ui[k]; G.ui[k] = s => { toasts.push(String(s)); o(s); }; }
// 何もない場所に立たせる
const arena = () => {
  const p = G.player;
  G.world.load('alba_town', 12, 8); G.world.S.entities.length = 0;
  p.facing = 0; p.buffs = []; p.cooldowns = {}; p.statusEf = {}; p.magicCharge = null; p.attackT = 0; p.dodgeT = 0; p.invulnT = 0;
  p.hp = p.hpMax; p.mp = p.mpMax; p.stm = p.stmMax; G.game.timers.length = 0; G.game.timeScale = 1;
  return p;
};
const target = (dx, dy = 0, id = 'rust_walker') => {
  const e = G.Enemy.create(id, G.player.x + dx, G.player.y + dy, {});
  e.def = { ...e.def, def: 0, resist: [], weak: [] }; e.hp = e.hpMax = 1e6; e.update = noop; e.facing = Math.PI;
  G.world.add(e); return e;
};
let injected = 0; // わざと起こした例外の数

section('魔法ボタンを押しっぱなしにしても画面が止まらない', () => {
  let p, bad = 0;
  for (let s = 1; s <= 12; s++) {
    seed(s); p = fresh(); p.mp = p.mpMax;
    const up = hold('magic'); frames(60 * 12); up();
    if (!alive()) bad++;
    revive(); G.game.modeStack = ['play'];
  }
  ok(bad === 0, `12秒の長押し×12回で止まった回数 ${bad}`);
  const t0 = G.player.playT; frames(30);
  ok(G.player.playT > t0, '離したあともゲームが進む');
  push('menu');
  ok(G.game.mode === 'menu', '離したあと ☰ でメニューが開く');
  clear();
});

section('1フレームの例外でゲーム全体が止まらない', () => {
  const p = fresh(); arena();
  const n0 = G.game.errorCount || 0;
  const bug = G.world.add({ kind: 'fx', x: p.x, y: p.y, dead: false, update() { this.dead = true; throw new Error('わざと: 更新'); } });
  frames(3);
  ok(alive() && bug.dead, '更新中の例外のあともループが続く');
  revive();
  const bug2 = G.world.add({ kind: 'fx', x: p.x, y: p.y, dead: false, draw() { this.dead = true; throw new Error('わざと: 描画'); } });
  frames(3);
  ok(alive() && bug2.dead, '描画中の例外のあともループが続く');
  revive();
  G.game.defer(0.01, () => { throw new Error('わざと: 遅延'); });
  frames(3);
  ok(alive() && G.game.errorCount === n0 + 3, `例外は数えられている(${G.game.errorCount - n0}件)`);
  injected = 3;
  const t0 = p.playT; frames(30);
  ok(p.playT > t0 + 0.4, 'その後もふつうに遊べる');
  ok(logged.filter(s => s.includes('わざと: 更新')).length === 1, '同じ例外のログは1回だけ');
});

section('食べ物をあげた魔物の枠が空き、また湧いてくる', () => {
  for (const [label, roll] of [['仲間になった', 0], ['立ち去った', 0.99]]) {
    seed(3); const p = fresh();
    G.world.load('alba_field', 2, 13); frames(60 * 20);
    const slimes = () => G.world.enemies().filter(e => e.defId === 'slime');
    const all = slimes(), n0 = all.length;
    for (const e of all) {
      p.hp = p.hpMax; p.inventory.meat_skewer = 1; e.update = noop; e.hp = 1; p.x = e.x + 20; p.y = e.y;
      push('interact');
      const r = Math.random; Math.random = () => roll; while (G.dialog.active) G.dialog.advance(); Math.random = r;
      frames(60);
    }
    ok(n0 >= 3 && all.every(e => e.dead) && G.Pet.list.length === (roll ? 0 : n0), `${label}: スライム${n0}体が退場`);
    G.Pet.reset(); for (const e of G.world.entities) if (e.kind === 'pet') e.dead = true; // 仲間が新しい敵を倒してしまわないように
    p.x = 2.5 * 32; p.y = 13.5 * 32;
    for (let i = 0; i < 90; i++) { p.hp = p.hpMax; frames(60); }
    ok(slimes().length === n0, `${label}: しばらくすると元の数に戻る(${slimes().length}/${n0})`);
  }
});

ok(G.game.errorCount === injected, `ゲームループ内の例外なし(想定外 ${G.game.errorCount - injected}件)`);
if (G.game.errorCount !== injected) console.log(logged.slice(0, 5).join('\n'));
console.log(fails ? `\n❌ 失敗 ${fails}件` : '\n✅ 全テスト合格');
process.exit(fails ? 1 : 0);
