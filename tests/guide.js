'use strict';
// 進行不能の再発防止テスト: 条件の定義漏れ・無反応の「調べる」・月夜スキップ・案内文を検証
// 実行: node tests/guide.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let seed = 42;
Math.random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const noop = () => { };
const ctxProxy = new Proxy({}, {
  get(t, p) {
    if (p === 'measureText') return s => ({ width: String(s).length * 12 });
    if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop: noop });
    return typeof p === 'string' ? noop : undefined;
  }, set() { return true; },
});
const canvas = { width: 1, height: 1, style: {}, getContext: () => ctxProxy, addEventListener: noop, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
const store = new Map(); let raf = null;
global.window = global; global.innerWidth = 390; global.innerHeight = 664; global.devicePixelRatio = 2;
global.document = { getElementById: () => canvas, hidden: false, createElement: () => ({ click: noop, style: {} }) };
global.addEventListener = noop;
global.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k), key: i => [...store.keys()][i], get length() { return store.size; } };
global.requestAnimationFrame = cb => { raf = cb; };
global.location = { reload: noop };
const ROOT = process.env.ASTRA_ROOT || path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
for (const m of html.matchAll(/<script src="([^"?]+)[^"]*"><\/script>/g)) vm.runInThisContext(fs.readFileSync(path.join(ROOT, m[1]), 'utf8'), { filename: m[1] });

let fails = 0, now = performance.now();
const ok = (c, label) => { if (c) console.log('  ok:', label); else { fails++; console.log('  NG:', label); } };
const frames = n => { for (let i = 0; i < n; i++) { now += 1000 / 60; raf(now); } };
const T = G.time, D = T.DAY_LEN;
const setTime = (day, f) => { T.S.day = day; T.S.t = (day - 1) * D + D * f; };
const clear = () => { let n = 0; while (G.game.mode !== 'play' && n++ < 80) G.game.mode === 'dialog' && !G.dialog.choosing ? G.dialog.advance() : G.game.popMode(G.game.mode); };
G.game.newGame('試験'); G.game.timers.length = 0; frames(3); clear();

console.log('== 参照している条件はすべて定義されている ==');
const used = new Set();
for (const z of Object.values(G.DATA.zones)) for (const k of ['spawns', 'props', 'exits']) for (const e of z[k] || []) if (e.cond) used.add(e.cond);
for (const n of Object.values(G.DATA.npcs)) if (n.visibleCond) used.add(n.visibleCond);
for (const c of used) ok(typeof G.quests.conds[c] === 'function', `条件 ${c}`);
console.log('== 参照先のゾーン・NPC・敵・アイテムが実在する ==');
const bad = [];
for (const [id, z] of Object.entries(G.DATA.zones)) {
  for (const e of [...(z.exits || []), ...(z.props || []).filter(p => p.type === 'portal')]) if (!G.DATA.zones[e.to]) bad.push(`${id}→${e.to}`);
  for (const n of z.npcs || []) if (!G.DATA.npcs[n.id]) bad.push(`${id}:npc ${n.id}`);
  for (const s of z.spawns || []) if (!G.DATA.enemies[s.enemy]) bad.push(`${id}:enemy ${s.enemy}`);
  for (const p of z.props || []) { if (p.item && !G.DATA.items[p.item]) bad.push(`${id}:item ${p.item}`); for (const [i] of p.items || []) if (!G.DATA.items[i]) bad.push(`${id}:item ${i}`); }
}
for (const [id, e] of Object.entries(G.DATA.enemies)) for (const d of e.drops || []) if (!G.DATA.items[d.item]) bad.push(`drop ${id}:${d.item}`);
for (const [id, n] of Object.entries(G.DATA.npcs)) for (const i of n.shop || []) if (!G.DATA.items[i]) bad.push(`shop ${id}:${i}`);
ok(!bad.length, '参照切れなし ' + bad.join(', '));

console.log('== 条件つきの道は、閉じているとき必ず説明が出る ==');
for (const [id, z] of Object.entries(G.DATA.zones)) for (const e of [...(z.exits || []), ...(z.props || []).filter(p => p.type === 'portal')]) {
  if (!e.cond || e.cond === 'always') continue;
  ok(G.Guide.CHECKS[e.cond] && /⬜/.test(G.Guide.explain(e.cond)), `${id}→${e.to}(${e.cond})に未達の条件が表示される`);
}

console.log('== 「調べる」が出る相手は、必ず反応する ==');
const probe = label => {
  for (const e of G.world.interactables(0, 0, 1e9)) {
    const before = { mode: G.game.mode, z: G.game.pendingZone, toast: 0 };
    let toasted = 0; const t0 = G.ui.toast; G.ui.toast = x => { toasted++; t0(x); };
    const fx = [G.fx.ring, G.fx.float]; let fxn = 0; G.fx.ring = (...a) => { fxn++; fx[0](...a); }; G.fx.float = (...a) => { fxn++; fx[1](...a); };
    const inv = JSON.stringify(G.player.inventory);
    e.interact(G.player);
    G.ui.toast = t0; [G.fx.ring, G.fx.float] = fx;
    const reacted = G.game.mode !== before.mode || G.game.pendingZone !== before.z || toasted || fxn || inv !== JSON.stringify(G.player.inventory);
    if (!reacted) ok(false, `${label}: ${e.kind} ${e.id || e.name || ''} が無反応`);
    clear(); G.game.pendingZone = null; G.game.fadeDir = 0; G.game.timers.length = 0;
  }
};
const flagsets = [{}, { starsteel_open: true, lunaria_open: true, dragon_pact: true, abyss_open: true, attunement: true, orochi_dead: true }];
for (const armed of [true, false]) for (const fl of flagsets) for (const id of Object.keys(G.DATA.zones)) {
  Object.assign(G.quests.flags, fl); G.player.equipment.weapon = armed ? 'wooden_sword' : null;
  setTime(5, 0.9); G.world.load(id, 3, 3); probe(`${id}${armed ? '(武器あり)' : '(素手)'}`); clear();
}
ok(true, `全${Object.keys(G.DATA.zones).length}ゾーン×4状態を確認`);
G.player.equipment.weapon = 'wooden_sword'; G.world.load('hisono', 9, 12);
ok(!G.world.interactables(0, 0, 1e9).some(e => e.id === 'towa'), '武器を持つと遠環は「調べる」対象にならない');
G.player.equipment.weapon = null;
ok(G.world.interactables(0, 0, 1e9).some(e => e.id === 'towa'), '素手なら遠環と話せる');

console.log('== 月夜へのスキップ ==');
let ng = 0;
for (const ph of [0, 4]) for (let day = 1; day <= 16; day++) for (let f = 0.01; f < 1; f += 0.03) {
  setTime(day, f); T.advanceToMoonNight(ph);
  if (T.moonPhase() !== ph || !T.isNight()) ng++;
}
ok(ng === 0, `どの時刻から選んでも正しい月夜になる(失敗${ng})`);
setTime(1, 0.5); T.advanceToMoonNight(0);
let sec = 0; while (T.isNight() && T.moonPhase() === 0 && sec < 1000) { T.update(1); sec++; }
ok(sec >= 180, `新月の夜は日付をまたいで続く(${sec}秒)`);

console.log('== 宿屋の選択肢 ==');
const mona = () => { G.world.load('alba_town', 5, 11); const n = G.world.S.entities.find(e => e.id === 'alba_inn'); n.interact(G.player); let g = 0; while (!G.dialog.choosing && g++ < 9) G.dialog.advance(); frames(1); };
G.player.stella = 1000; G.player.hp = 5; setTime(2, 0.5); mona();
ok(G.dialog.choosing && G.dialog.choiceRects.length === 6, '選択肢が6つ出る');
const r = G.dialog.choiceRects;
ok(r.every(q => q.x >= 0 && q.y >= 0 && q.x + q.w <= G.game.vw && q.y + q.h <= G.game.vh), '選択肢がすべて画面内にある');
G.ui.handleTap(r[4].x + 5, r[4].y + 5);
ok(T.moonPhase() === 0 && T.isNight() && G.player.hp === G.player.hpMax && G.player.stella < 1000, '「新月の夜まで」をタップ→新月の夜・全回復・支払い');
clear(); const st = G.player.stella; mona(); G.ui.handleTap(G.dialog.choiceRects[4].x + 5, G.dialog.choiceRects[4].y + 5);
ok(G.player.stella === st, 'すでに新月の夜なら料金を取らない');
clear(); G.player.stella = 0; const t1 = T.S.t; mona(); G.ui.handleTap(G.dialog.choiceRects[0].x + 5, G.dialog.choiceRects[0].y + 5);
ok(T.S.t === t1, '所持金が足りなければ時間は進まない'); clear();

console.log('== 実際に遊ぶ順で「六つの記録」の1つ目が取れる ==');
G.quests.reset(); G.player.level = 10; setTime(9, 0.86); G.world.load('alba_field', 2, 13); G.player.hp = 1e6;
frames(120);
const wolf = G.world.S.entities.find(e => e.defId === 'fenreed');
ok(!!wolf, '新月の夜、アルバ平原にフェンリードが現れる');
if (wolf) { G.player.x = wolf.x + 60; G.player.y = wolf.y; frames(20); ok(!!G.quests.flags.fenreed_met, '近づくと記録される'); }
clear(); ok(G.Guide.recordCount() === 1, '記録 1/6');

console.log('== 次の目的は最後まで途切れない ==');
G.quests.reset(); G.world.load('alba_town', 12, 12);
const seen = [];
const at = (label, fn) => { fn && fn(); const n = G.Guide.next(); seen.push(n.title); ok(!!n.title && !!n.detail, `${label}: ${n.title}`); };
at('開始'); at('登録後', () => { G.quests.completed.q_first_steps = true; }); at('オロチ後', () => { G.quests.flags.orochi_dead = true; });
at('廟守後', () => { G.quests.flags.starsteel_open = true; }); at('狼後', () => { G.quests.flags.fenreed_met = true; });
at('遠環受注', () => { G.quests.active.epic_lunahare = { stage: 0 }; }); at('遠環達成', () => { delete G.quests.active.epic_lunahare; G.quests.completed.epic_lunahare = true; G.quests.flags.lunaria_open = true; });
at('竜後', () => { G.quests.flags.dragon_pact = true; }); at('ヤン後', () => { G.quests.completed.q_abyss = true; }); at('深潭後', () => { G.quests.flags.abyss_open = true; });
at('調律後', () => { G.quests.flags.attunement = true; }); at('カガミ後', () => { G.quests.flags.kagami_slain = true; }); at('完結', () => { G.quests.flags.archive_slain = true; });
ok(new Set(seen).size === seen.length, '進むたびに目的が更新される');

ok(G.game.errorCount === 0, `ゲームループ内の例外なし(${G.game.errorCount}件)`);
console.log(fails ? `\n❌ 失敗 ${fails}件` : '\n✅ 全テスト合格');
process.exit(fails ? 1 : 0);
