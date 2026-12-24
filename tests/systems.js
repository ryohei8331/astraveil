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

section('スキルと装備の説明どおりの効果がある', () => {
  seed(11); let p = fresh(); p = arena();
  // 韋駄天系: 3秒間スタミナ消費なし
  G.SkillForge.forge('marathon'); p.hotbar = ['gen_marathon', 'tengu', null, null];
  p.stm = 60; p.hunger = 10; // 満腹度20以下なら自然回復しないので、消費だけを見られる
  push('skill1'); push('attack'); frames(40); push('dodge'); frames(30); push('skill2'); frames(20);
  ok(p.stm === 60, `韋駄天系の最中は攻撃・回避・跳躍でスタミナが減らない(60→${p.stm})`);
  frames(60 * 3); p.cooldowns = {}; push('attack');
  ok(p.stm === 55, `効果が切れたら減る(60→${p.stm})`);
  // 武器ごとの振りの速さ(1秒あたりの攻撃回数を実際に数える)
  const swings = (id, str, lv) => {
    arena(); p.level = lv || 1; p.base.STR = str; p.hunger = 100; p.equipment.weapon = null; p.inventory[id] = 1; G.Items.equip(id);
    for (const k in p.proficiency) p.proficiency[k] = 0;
    const e = target(30); let n = 0; const hit = G.Combat.playerHit; G.Combat.playerHit = (...a) => { n++; return hit(...a); };
    for (let i = 0; i < 300; i++) { p.stm = p.stmMax; push('attack'); }
    G.Combat.playerHit = hit; e.dead = true; return n;
  };
  const sword = swings('wooden_sword', 5), twin = swings('twin_fangs', 5), fist = swings('battle_gauntlet', 5);
  ok(twin > sword * 1.25 && fist > sword * 1.12, `双牙・闘拳鍔は剣より手数が多い(剣${sword} 双牙${twin} 拳${fist})`);
  const n0 = toasts.length, slow = swings('steel_sword', 5), warned = toasts.slice(n0).some(s => /重すぎる/.test(s));
  const n1 = toasts.length, fine = swings('steel_sword', 15), quiet = !toasts.slice(n1).some(s => /重すぎる/.test(s));
  ok(warned && slow < fine * 0.87, `STR不足の大剣は警告どおり振りが遅い(不足${slow} 十分${fine})`);
  ok(quiet && fine === sword, 'STRが足りていれば警告も出ず、ふつうに振れる');
  // 透過ダメージ
  const take = (armor, vit) => {
    arena(); p.level = 1; p.base.VIT = vit; p.equipment.armor = armor; let s = 0;
    for (let i = 0; i < 400; i++) { p.hp = p.hpMax; p.invulnT = 0; const h = p.hp; G.Combat.hitPlayer(40); s += h - p.hp; }
    return s / 400;
  };
  const shown = () => { let c = 0; const f = G.fx.float; G.fx.float = (x, y, t, o) => { if (t === '透過!') c++; f(x, y, t, o); }; return () => { G.fx.float = f; return c; }; };
  let end = shown(); const weak = take('starsteel_mail', 1), cW = end(); end = shown(); const tough = take('starsteel_mail', 40), cT = end();
  ok(weak > tough * 1.2 && cW > 0 && cT === 0, `VITが低いと重い防具でも透過ダメージを受ける(VIT低 ${weak.toFixed(1)} / 高 ${tough.toFixed(1)})`);
  const early = take('cloth_tunic', 5);
  ok(early < 40 * 0.98, `序盤の布の胴衣がかえって損にならない(40→${early.toFixed(1)})`);
  // 血装駆動: 「現在HPの15%」
  arena(); p.hotbar = ['bloodgear', null, null, null]; p.hunger = 10; p.hp = Math.round(p.hpMax * 0.4); const h0 = p.hp;
  G.world.S.zone = { ...G.world.zone, town: false }; push('skill1');
  ok(p.hasBuff('bloodgear') && h0 - p.hp === Math.round(h0 * 0.15), `血装駆動は現在HPの15%を使う(${h0}→${p.hp})`);
  // 天狗跳び: 「空中は無敵」(大蛇の尾薙ぎも)
  arena(); p.hotbar = ['tengu', null, null, null]; push('skill1'); const h1 = p.hp;
  G.Combat.hitPlayer(30, { label: '尾薙ぎ', aoe: true }); ok(p.airborne && p.hp === h1, '天狗跳びの最中は尾薙ぎも当たらない');
  // 存在しない「スキル上限」を約束しない
  G.menus.openTab('stats'); const st = texts().map(t => t.s).join(' '); clear();
  const promised = [...Object.values(G.DATA.items), ...Object.values(G.DATA.skills)].filter(x => /上限/.test(x.desc)).map(x => x.name);
  ok(!/スキル上限/.test(st) && !promised.length, `「スキル上限」の説明が残っていない ${promised.join()}`);
});

ok(G.game.errorCount === injected, `ゲームループ内の例外なし(想定外 ${G.game.errorCount - injected}件)`);
if (G.game.errorCount !== injected) console.log(logged.slice(0, 5).join('\n'));
console.log(fails ? `\n❌ 失敗 ${fails}件` : '\n✅ 全テスト合格');
process.exit(fails ? 1 : 0);
