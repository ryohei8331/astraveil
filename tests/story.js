'use strict';
// 物語の進行・呪印・ボスの決まりの再発防止テスト。遊ぶ人に見える結果(歩ける・倒れない・報酬が入る)で確かめる
// 実行: node tests/story.js(ASTRA_ROOT で別の作業コピー、STORY_SEED で別の乱数も指定できる)
const fs = require('fs'), path = require('path'), vm = require('vm');
let seed = +process.env.STORY_SEED || 7;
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
const handlers = {}; global.addEventListener = (t, f) => { (handlers[t] = handlers[t] || []).push(f); };
global.confirm = () => true;
global.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k), key: i => [...store.keys()][i], get length() { return store.size; } };
global.requestAnimationFrame = cb => { raf = cb; };
global.location = { reload: noop };
let now = 1000; performance.now = () => now;
const ROOT = process.env.ASTRA_ROOT || path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
for (const m of html.matchAll(/<script src="([^"?]+)[^"]*"><\/script>/g)) vm.runInThisContext(fs.readFileSync(path.join(ROOT, m[1]), 'utf8'), { filename: m[1] });
for (const o of [G.ui, G.world, G.fx, G.weather, G.menus]) if (o) o.draw = noop; // 描画は省いて速くする

// ---- 道具 ----
let fails = 0;
const ok = (c, label) => { if (c) console.log('  ok:', label); else { fails++; console.log('  NG:', label); } };
const section = (name, fn) => { console.log(`== ${name} ==`); try { fresh(); fn(); } catch (e) { ok(false, `途中で止まった: ${e.message}`); } finally { keys(); G.Combat.hitPlayer = hit0; } };
const TL = G.TILE, D = G.time.DAY_LEN, hit0 = G.Combat.hitPlayer;
const frames = n => { for (let i = 0; i < n; i++) { now += 1000 / 60; raf(now); } };
const secs = s => frames(Math.round(s * 60));
const KEY = { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS' }, down = new Set();
const send = (code, on) => { for (const f of handlers[on ? 'keydown' : 'keyup'] || []) f({ code, key: '', preventDefault: noop }); };
// 押しっぱなしにする方向をまるごと指定(引数なしで全部離す)
const keys = (...dirs) => { for (const d in KEY) if (dirs.includes(d) !== down.has(d)) { send(KEY[d], dirs.includes(d)); dirs.includes(d) ? down.add(d) : down.delete(d); } };
const pass = () => { // 会話と演出を最後まで見る
  for (let n = 0; G.game.mode !== 'play' && n < 200; n++) {
    if (G.game.mode === 'dialog') { if (G.dialog.choosing) return; G.dialog.advance(); }
    else if (G.game.mode === 'worldchange') { G.ui.dismissWorldChange(); frames(2); }
    else G.game.popMode(G.game.mode);
  }
};
const setTime = (day, f) => { G.time.S.day = day; G.time.S.t = (day - 1) * D + D * f; };
const night = (day = 2) => setTime(day, 0.9), noon = (day = 2) => setTime(day, 0.5);
const fresh = () => {
  while (G.game.modeStack && G.game.modeStack.length > 1) G.game.popMode(G.game.mode);
  G.game.newGame('試験'); G.game.timers.length = 0; frames(3); pass(); G.player.tutorDone = true; noon();
};
const enter = (z, x, y) => { G.world.load(z, x, y); pass(); };
const tile = () => [Math.floor(G.player.x / TL), Math.floor(G.player.y / TL)];
const talk = id => { const n = G.world.entities.find(e => e.kind === 'npc' && e.id === id); n.interact(G.player); pass(); secs(1); pass(); };
const spawn = (id, dx = 60) => { const e = G.world.spawnEnemy(id, G.player.x + dx, G.player.y); return e; };
const saveNow = () => { G.save.save('t'); return JSON.parse(localStorage.getItem('astraveil_v1_t')); };
const loadData = d => { localStorage.setItem('astraveil_v1_t', JSON.stringify(d)); G.save.load('t'); frames(5); };
// 出口に触れずに歩いて行ける範囲
const reach = () => {
  const ex = G.world.zone.exits || [], hit = (x, y) => ex.some(e => x >= e.x && x < e.x + (e.w || 1) && y >= e.y && y < e.y + (e.h || 1));
  const seen = new Set([tile().join()]), q = [tile()];
  for (let i = 0; i < q.length; i++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = q[i][0] + dx, y = q[i][1] + dy, c = G.world.tile(x, y);
    if (seen.has(x + ',' + y) || G.world.isSolidFor(c, { kind: 'player' }) || c === '_' || c === 'l' || hit(x, y)) continue;
    seen.add(x + ',' + y); q.push([x, y]);
  }
  return e => seen.has(Math.floor(e.x / TL) + ',' + Math.floor(e.y / TL));
};

section('入ってきた道をそのまま戻れる(上キーを押すだけ)', () => {
  for (const [from, x, y, to] of [['numano', 17, 1, 'alba_field'], ['ruins', 16, 1, 'crystal_cliff'], ['ruins', 16, 2, 'crystal_cliff']]) {
    G.Combat.hitPlayer = noop; enter(from, x, y); keys('up'); secs(3); keys(); secs(1);
    ok(G.world.zoneId === to, `${from}(${x},${y}) → ${to}(今: ${G.world.zoneId})`);
  }
});

section('天冠の峰: 着いた場所から、落ちずに登れる', () => {
  G.player.level = 12; G.player.hp = G.player.hpMax; enter('tenkan_peak', 14, 22); keys('up'); secs(6); keys();
  ok(tile()[1] < 18, `上キーだけで峰へ渡れる(y=${tile()[1]})`);
  ok(!(G.player.growth && G.player.growth.falls) && G.player.deaths === 0, '一度も落ちない'); // 霊燈に当てられることはあるので、HPではなく落下の回数を見る
});

section('奈落: 1回落ちても、押しっぱなしで続けて落ちない', () => {
  // 天冠の峰に着く頃のレベルで確かめる(26mの落下は1回126。Lv1なら1回でも倒れるのは設計どおり)
  G.player.level = 12; G.player.hp = G.player.hpMax; enter('tenkan_peak', 14, 22); const p = G.player, hp = p.hp, falls = () => (p.growth && p.growth.falls) || 0;
  keys('left'); secs(5);
  ok(p.deaths === 0 && !p.dead && p.hp > 0, `左へ5秒押し続けても倒れない(HP ${Math.round(p.hp)}/${Math.round(hp)})`);
  ok(falls() === 1, `落ちるのは1回だけ(${falls()}回)`);
  const c = G.world.tile(...tile()); ok(c !== '_', '足場の上に戻っている');
  const x0 = p.x; keys('right'); secs(0.6); ok(p.x > x0 + 20, `そのまま反対へ歩き出せる(${Math.round(p.x - x0)}px)`);
  keys(); frames(3); const n = falls(); p.hp = p.hpMax; keys('left'); secs(3); ok(falls() === n + 1, '一度離して踏み出せば、また落ちる(縁は壁にならない)');
  // 着いた直後に落ちても、前にいた場所の座標へ飛ばされない
  keys(); enter('alba_town', 12, 14); keys('down'); secs(0.3); keys(); enter('tenkan_peak', 14, 22); p.hp = p.hpMax;
  p.x = 3 * TL; p.y = 21 * TL; frames(3); ok(Math.hypot(tile()[0] - 14, tile()[1] - 22) < 3, `到着地点へ戻る(${tile()})`);
});

section('テルツェのセオ: 先に廟守を倒していても依頼が終わる', () => {
  enter('ruins', 16, 20); G.Combat.hitPlayer = noop; const k = spawn('kagachimaru'); while (!k.dead) G.Combat.playerHit(k, { mult: 50 }); secs(1); pass();
  enter('terce_town', 12, 8); const st = G.player.stella; talk('theo_scholar');
  ok(G.quests.completed.q_ruins_probe && G.player.stella > st, '話しかけるだけで達成になり、報酬が入る');
  const st2 = G.player.stella; talk('theo_scholar'); ok(G.player.stella === st2, '報酬は1度だけ');
});
section('セオ: 依頼を受けてから倒す、いつもの順でも終わる', () => {
  enter('terce_town', 12, 8); talk('theo_scholar'); ok(!!G.quests.active.q_ruins_probe, '依頼を受けられる');
  enter('ruins', 16, 20); G.Combat.hitPlayer = noop; const k = spawn('kagachimaru'); while (!k.dead) G.Combat.playerHit(k, { mult: 50 }); secs(1); pass();
  enter('terce_town', 12, 8); talk('theo_scholar'); ok(!!G.quests.completed.q_ruins_probe, '報告で達成');
});
section('セオ: 詰まったセーブは、読み込めば報告できる', () => {
  const d = saveNow(); d.quests.flags.starsteel_open = true; d.quests.active.q_ruins_probe = { stage: 0 }; d.zone = 'terce_town'; d.player.x = 12.5 * TL; d.player.y = 8.5 * TL;
  loadData(d); talk('theo_scholar'); ok(!!G.quests.completed.q_ruins_probe, '話しかけると達成になる');
});

const melodyReady = () => Object.assign(G.quests.flags, { fenreed_met: true, starsteel_open: true, dragon_pact: true });
const note = () => G.world.entities.filter(e => e.kind === 'prop' && !e.dead && e.interact && !(G.world.zone.props || []).some(p => p.x * TL + 16 === e.x && p.y * TL + 16 === e.y));
section('夜の旋律「♪」: いつも歩いて届く場所に現れる', () => {
  melodyReady(); G.Combat.hitPlayer = noop; let n = 0, far = 0, none = 0;
  const spots = [['alba_field', 1, 13], ['numano', 17, 1], ['hane_forest', 1, 13], ['jukai', 17, 24], ['crystal_cliff', 1, 13], ['ruins', 16, 1], ['tenkan_peak', 14, 22]];
  for (let i = 0; i < 12; i++) for (const [z, x, y] of spots) {
    if (!G.DATA.zones[z]) continue;
    G.quests.flags.melody_day = undefined; night(2 + i); enter(z, x, y); if (G.world.isSolidFor(G.world.tile(...tile()), G.player)) continue;
    const at = reach(); secs(2.2); const m = note(); n++; if (m.length !== 1) none++; else if (!at(m[0])) far++;
  }
  ok(n > 40 && !none, `必ず1つ現れる(${n}回中、出なかった${none}回)`); ok(!far, `歩いて届かない場所には出ない(${far}回)`);
});
section('夜の旋律: 見失っても、その夜のうちにまた会える', () => {
  melodyReady(); night(); G.Combat.hitPlayer = noop; enter('alba_field', 1, 13); secs(2.5); ok(note().length === 1, '1回目');
  enter('hane_forest', 1, 13); secs(2.5); ok(note().length === 1, '別の場所へ移ると、また現れる');
  enter('alba_field', 1, 13); secs(0.5); enter('alba_town', 12, 14); secs(3); ok(note().length === 0, 'すぐ街へ入ったとき、街の中には出ない');
  enter('alba_field', 1, 13); secs(0.5); enter('alba_town', 12, 14); enter('alba_field', 1, 13); secs(4); ok(note().length === 1, '素早く出入りしても2つにならない');
});

const doubles = () => G.world.entities.filter(e => e.doppel && !e.dead);
section('同じ名前の人: 街に入れば必ず現れる', () => {
  G.quests.flags.attunement = true; let miss = 0, far = 0;
  for (let i = 0; i < 16; i++) { enter(...(i % 2 ? ['terce_town', 12, 8] : ['alba_town', 12, 14])); const at = reach(); secs(3.2); const d = doubles(); if (d.length !== 1) miss++; else if (!at(d[0])) far++; }
  ok(!miss, `同じ日に16回入って、出なかったのは${miss}回`); ok(!far, `歩いて行けない場所は${far}回`);
  enter('alba_town', 12, 14); secs(1); enter('terce_town', 12, 8); enter('alba_town', 12, 14); secs(5); ok(doubles().length === 1, '素早く出入りしても2人にならない');
  enter('alba_town', 12, 14); secs(1); enter('alba_field', 1, 13); secs(4); ok(!doubles().length, '街の外には出ない');
});

section('遠環: 庭で夜が明けても、話せば物語が始まる', () => {
  setTime(6, 0.35); G.Items.unequip('weapon'); enter('hisono', 9, 13); talk('towa'); ok(!!G.quests.active.epic_lunahare, '朝でも『月兎抄』が始まる');
  fresh(); setTime(5, 0.9); enter('hisono', 9, 13); talk('towa'); ok(!G.quests.active.epic_lunahare, '武器を持っている間は始まらない');
});

section('月路開通のあと、案内はまずルナリアへの入り方を示す', () => {
  Object.assign(G.quests.flags, { orochi_dead: true, starsteel_open: true, fenreed_met: true, lunaria_open: true }); G.quests.completed.q_first_steps = true;
  enter('hisono', 9, 13); let g = G.Guide.next(); ok(/渦/.test(g.title + g.detail) && /ルナリア/.test(g.title), `秘園では: ${g.title}`);
  enter('alba_town', 12, 14); g = G.Guide.next(); ok(/月門/.test(g.detail) && /ルナリア/.test(g.title), `外では: ${g.title}`);
  G.Items.unequip('weapon'); enter('lunaria', 12, 10); g = G.Guide.next(); ok(/武器/.test(g.title) && /光の橋/.test(g.detail), `素手で着いたら: ${g.title}`);
});

section('呪印: 武器は決して封じられない', () => {
  let bad = 0, dup = 0;
  for (let i = 0; i < 40; i++) { G.player.curse = { level: 0, sealed: [] }; for (let k = 0; k < 4; k++) G.quests.applyCurse(); if (G.player.curse.sealed.includes('weapon')) bad++; if (new Set(G.player.curse.sealed).size !== 3) dup++; }
  ok(!bad, `最大まで刻まれても武器は使える(封じられた ${bad}/40)`); ok(!dup, '3段階で、武器以外の3枠が1つずつ封じられる');
  ok(/封印/.test(G.DATA.quests.curse_quest.stages[0].text), '依頼文に、封印が増えることが書いてある');
});
section('呪印: 武器を封じられたセーブは、読み込めば武器を持てる', () => {
  G.Items.give('wooden_sword', 1); G.Items.give('cloth_tunic', 1);
  const d = saveNow(); d.player.curse = { level: 2, sealed: ['acc1', 'weapon'] }; d.player.equipment.weapon = null; d.player.equipment.armor = 'cloth_tunic';
  loadData(d); const p = G.player; ok(G.Items.equip('wooden_sword') !== false && p.equipment.weapon === 'wooden_sword', '武器を装備できる');
  ok(p.curse.level === 2 && p.curse.sealed.length === 2, '呪印の段階と、封印の数はそのまま');
  ok(p.curse.sealed.every(s => !p.equipment[s]), '封じられた枠に装備が残っていない');
  const d3 = saveNow(); d3.player.curse = { level: 3, sealed: ['armor', 'weapon', 'acc1'] }; d3.player.equipment.acc2 = Object.keys(G.DATA.items).find(i => G.DATA.items[i].type === 'acc');
  const acc = d3.player.equipment.acc2, had = d3.player.inventory[acc] || 0; loadData(d3);
  ok(!G.player.equipment.acc2 && (G.player.inventory[acc] || 0) === had + 1, '移った先の装備は、失われず持ち物に戻る');
});
section('奈落の上で保存したデータは、近い足場から再開できる', () => {
  G.player.level = 12; enter('tenkan_peak', 14, 22); const d = saveNow(); d.player.hp = G.player.hpMax; d.player.x = 2.5 * TL; d.player.y = 21.5 * TL; loadData(d); secs(1);
  ok(!G.player.dead && !G.world.isSolidFor(G.world.tile(...tile()), null) && Math.hypot(tile()[0] - 2, tile()[1] - 21) < 5, `壁の中や遠くへ飛ばされない(${tile()})`);
});
section('装飾: 片方が封じられても、もう片方に着けられる', () => {
  const [a, b] = Object.keys(G.DATA.items).filter(i => G.DATA.items[i].type === 'acc' && !G.DATA.items[i].reqFlag);
  for (const [sealed, open] of [['acc1', 'acc2'], ['acc2', 'acc1']]) {
    const p = G.player; p.curse = { level: 1, sealed: [sealed] }; p.equipment.acc1 = p.equipment.acc2 = null; G.Items.give(a, 1); G.Items.give(b, 1);
    G.Items.equip(a); ok(p.equipment[open] === a && !p.equipment[sealed], `${sealed}が封印 → ${open}に着く`);
    G.Items.equip(b); ok(p.equipment[open] === b, 'もう一度着けると入れ替わる');
  }
});

section('仲間モンスターと救援フレンドは、戦う気のない相手を襲わない', () => {
  G.Combat.hitPlayer = noop;
  for (const [id, z, x, y] of [['lunahare', 'lunaria', 12, 10], ['sordrake', 'tenkan_peak', 14, 8]]) {
    enter(z, x, y); for (const e of G.world.enemies()) e.dead = true; const e = spawn(id, 40), hp = e.hp;
    G.Pet.load({ list: [{ defId: 'slime', nick: 'ぽち', level: 5, exp: 0, hp: 200, hpMax: 200, atk: 30 }], active: [0] }); G.Pet.summonAll();
    G.world.add(G.NPC.createAlly({ name: 'テスト友', style: '剣士', greeting: '', farewell: '' }));
    secs(6); ok(!e.dead && e.hp === hp && !e.hostile, `${G.DATA.enemies[id].name}: 6秒そばにいてもHPが減らない(${e.hp}/${hp})`);
    G.Combat.playerHit(e, { mult: 0.1 }); const h2 = e.hp; for (let k = 0; k < 40 && e.hp >= h2; k++) secs(1); /* 飛び回る相手に追いつくまで待つ */ ok(e.hp < h2, '自分が挑んだあとは、一緒に戦ってくれる'); e.dead = true; pass();
  }
});

section('六つの記録: 先に済ませることが分かる', () => {
  const how = f => G.Guide.records().find(r => r.flag === f).how;
  ok(/^先に/.test(how('attunement')) && /^先に/.test(how('kagami_slain')) && /^先に/.test(how('abyss_open')), '始めたばかりのときは「先に: …」と出る');
  Object.assign(G.quests.flags, { fenreed_met: true, starsteel_open: true }); ok(/竜/.test(how('attunement')) && !/狼|廟守/.test(how('attunement')), `足りないものだけ出る(${how('attunement')})`);
  G.quests.flags.dragon_pact = true; ok(/♪/.test(how('attunement')), 'そろうと、やり方に変わる');
  const long = []; const scan = () => { for (const r of G.Guide.records()) if (r.how.length > 28) long.push(r.how); }; scan(); fresh(); scan();
  ok(!long.length, `1行に収まる長さ ${long.join(' / ')}`);
});

section('看板と宝物庫', () => {
  const sign = () => { const s = G.world.entities.filter(e => e.kind === 'prop' && e.interact); let t = ''; const o = G.dialog.open; G.dialog.open = (n, l, f) => { t += l.join(''); o(n, l, f); }; for (const e of s) { e.interact(G.player); pass(); } G.dialog.open = o; return t; };
  enter('terce_town', 12, 8); ok(/崩落中/.test(sign()), '廟守が生きている間: 街道は崩落中');
  G.quests.flags.starsteel_open = true; enter('terce_town', 12, 8); const t = sign(); ok(/クインシア/.test(t) && !/崩落中/.test(t), '街道が通ったあとは、崩落中と書かれていない');
  delete G.quests.flags.starsteel_open; enter('ruins', 16, 20); const inVault = reach();
  ok(!inVault({ x: 29.5 * TL, y: 19.5 * TL }), '廟守を倒すまで、宝物庫には横からも入れない');
  const d = saveNow(); d.zone = 'ruins'; d.player.x = 29.5 * TL; d.player.y = 19.5 * TL; loadData(d); frames(5);
  ok(reach()({ x: 16.5 * TL, y: 2.5 * TL }), '中で保存していた人は、門の外に出してもらえる');
});

const wolfFight = dodges => { night(3); enter('alba_field', 8, 13); for (const e of G.world.enemies()) e.dead = true; const w = spawn('fenreed', 100); frames(5); G.player.dodgeCount += dodges; let n = 0; while (!w.dead && n++ < 400) { G.Combat.playerHit(w, { mult: 3 }); G.player.hp = G.player.hpMax; frames(4); } secs(1); pass(); return w; };
section('フェンリード: 撃退に報酬があり、再戦では倒せる', () => {
  G.player.level = 12; const p = G.player, st = p.stella; wolfFight(0);
  ok(!G.quests.flags.fenreed_slain && p.stella >= st + 1500 && G.Items.count('wolf_shadowfur') >= 1, '1度目: 逃げられるが、撃退の報酬が入る');
  ok(p.curse.level === 0, '6回かわしていなければ呪印は刻まれない');
  const st2 = p.stella; wolfFight(6); for (const d of G.world.entities.filter(e => e.kind === 'pickup')) { p.x = d.x; p.y = d.y; secs(0.3); }
  ok(!!G.quests.flags.fenreed_slain && p.stella > st2, '2度目: 最後まで戦って倒せる');
  ok(p.curse.level === 1, `再戦でも、呪印の判定は1戦に1度だけ(Lv${p.curse.level})`);
});

section('落雷: ボスを固めたままにはできない', () => {
  for (const [id, boss] of [['kagachimaru', true], ['slime', false]]) {
    enter('ruins', 16, 20); G.Combat.hitPlayer = noop; for (const e of G.world.enemies()) e.dead = true; const p = G.player, e = spawn(id, 80); e.hp = e.hpMax = 1e6; p.element = 'volt';
    let stun = 0, n = 0; for (let i = 0; i < 12; i++) { p.mp = p.mpMax; p.magicCharge = { t: 1.2, el: 'volt' }; G.Magic.release(p); for (let k = 0; k < 60; k++) { frames(1); n++; if (e.stunT > 0) stun++; } }
    const r = Math.round(stun / n * 100); ok(boss ? r > 2 && r < 25 : r > 60, `${G.DATA.enemies[id].name}: 1秒ごとに落とし続けて、動けない時間は${r}%`);
  }
});

section('後半のボスは、最初のボスより早く倒れない', () => {
  const hits = (id, w, lv) => { const p = G.player; p.level = lv; p.equipment.weapon = w; enter('ruins', 16, 20); G.Combat.hitPlayer = noop; const e = spawn(id, 60); e.hostile = true; let n = 0; while (e.hp > 0 && !e.dead && n < 3000) { const h = e.hp; G.Combat.playerHit(e, { mult: 1 }); if (e.hp >= h && n > 200) break; n++; } e.dead = true; pass(); return n; };
  const first = hits('orochi', 'iron_sword', 5);
  for (const [id, lv] of [['sordrake', 14], ['cantabile', 17], ['kagami', 18], ['archive', 20]]) { const n = hits(id, 'starsteel_blade', lv); ok(n >= first, `${G.DATA.enemies[id].name}: 星鋼の刃で${n}発(オロチは鉄の剣で${first}発)`); }
});
section('アーカイヴ: 10秒で420以上削れば、巻き戻されない', () => {
  G.Combat.hitPlayer = noop; enter('ruins', 16, 20); const e = spawn('archive', 60); G.player.hotbar = [null, null, null, null]; secs(0.5);
  const run = perSec => { const h0 = e.hp; for (let i = 0; i < 30; i++) { e.hp -= perSec; secs(1); G.player.x = e.x - 60; G.player.y = e.y; } return Math.round((h0 - e.hp) / (perSec * 30) * 100); };
  const strong = run(60), weak = run(20); ok(strong > 90, `毎秒60: 削った分の${strong}%が残る`); ok(weak < 60, `毎秒20: 多くは巻き戻される(残り${weak}%)`);
});

console.log(fails ? `\n❌ 失敗 ${fails}件` : '\n✅ 全テスト合格');
process.exit(fails ? 1 : 0);
