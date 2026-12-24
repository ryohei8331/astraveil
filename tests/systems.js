'use strict';
// スキル・魔法・戦闘効果・ゲームループの再発防止テスト(実際のタッチ入力とフレームループで動かす)
// 実行: node tests/systems.js   別の版を試す: ASTRA_ROOT=<フォルダ> node tests/systems.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let rs = 7;
const seed = n => { rs = n; };
Math.random = () => { rs |= 0; rs = rs + 0x6D2B79F5 | 0; let t = Math.imul(rs ^ rs >>> 15, 1 | rs); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const noop = () => { };
{ const t0 = performance.now(); performance.now = () => t0; } // 読み込みにかかった時間で結果が変わらないように
const drawn = []; let capture = false;
const broken = new Set(); // 画面に出てしまった壊れた文字(NaNなど)
const ctxProxy = new Proxy({}, {
  get(t, p) {
    if (p === 'measureText') return s => ({ width: String(s).length * 11 });
    if (p === 'fillText') return (s, x, y) => { if (/NaN|undefined|Infinity|\[object/.test(s)) broken.add(String(s)); if (capture) drawn.push({ s: String(s), x, y }); };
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

// 「食べ物をあげる?」に答える(選択肢が出る版では一番上を選ぶ)
const feed = () => {
  for (let i = 0; i < 60 && G.dialog.active; i++) {
    const c = G.dialog.choosing && G.dialog.choiceRects[0];
    if (c) tap(c.x + c.w / 2, c.y + c.h / 2); else { G.dialog.advance(); frames(1); }
  }
};

section('食べ物をあげた魔物の枠が空き、また湧いてくる', () => {
  for (const [label, roll] of [['仲間になった', 0], ['立ち去った', 0.99]]) {
    seed(3); const p = fresh();
    G.world.load('alba_field', 2, 13); frames(60 * 20);
    const slimes = () => G.world.enemies().filter(e => e.defId === 'slime');
    const all = slimes(), n0 = all.length;
    for (const e of all) {
      p.hp = p.hpMax; p.inventory.meat_skewer = 1; e.update = noop; e.hp = 1; p.x = e.x + 20; p.y = e.y;
      push('interact');
      const r = Math.random; Math.random = () => roll; feed(); Math.random = r;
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

// 会話を最後まで送る。通った台詞を返す
const talkOut = () => { const out = []; for (let i = 0; i < 200 && G.dialog.active; i++) { out.push(...texts().map(t => t.s)); push('interact'); } return out.join(''); };
const goNear = (zone, pred) => {
  G.world.load(zone, 2, 2); G.world.S.spawnRecs.length = 0; frames(1); clear();
  const e = G.world.entities.find(pred); G.player.x = e.x; G.player.y = e.y + 20; frames(1); return e;
};
const zoneOf = npc => Object.entries(G.DATA.zones).find(([, z]) => (z.npcs || []).some(n => (n.id || n) === npc))[0];

section('書見のロータスの依頼は、先に掘っていても達成できる', () => {
  const Q = G.quests, met = () => goNear(zoneOf('recruit_shoken'), e => e.id === 'recruit_shoken');
  const dig = (zone, flag) => { goNear(zone, e => e.kind === 'prop' && Math.abs(e.x - G.DATA.zones[zone].props.find(q => q.flagId === flag).x * 32 - 16) < 1 && e.interact); push('interact'); frames(2); };
  const join = () => { Q.completed.q_ruins_probe = true; G.Social.join('書見のロータス'); clear(); };
  // 入団前に沼の2箇所を掘り終えている
  seed(5); let p = fresh(); p.inventory.shovel = 1;
  dig('numano', 'dig_nm1'); dig('numano', 'dig_nm2');
  ok(Q.flags.dig_nm1 && Q.flags.dig_nm2, '沼の2箇所を掘った');
  ok((p.growthGained.LUC || 0) >= 1, `発掘の行動成長が起きる(LUC+${p.growthGained.LUC || 0})`);
  join(); const st0 = p.stella;
  met(); push('interact'); talkOut(); frames(5); clear();
  ok(Q.completed.cq_shoken && p.stella >= st0 + 1500, '受けたその場で達成になり、報酬が出る');
  // 旧版で受注したまま詰まっているセーブ: 話しかければ達成になる
  p = fresh(); p.inventory.shovel = 1; join(); Q.flags.dig_nm1 = Q.flags.dig_nm2 = true; Q.start('cq_shoken'); Q.active.cq_shoken.n = 1; clear();
  G.save.save('auto'); G.save.load('auto'); frames(2); clear();
  met(); push('interact'); talkOut(); frames(5); clear();
  ok(Q.completed.cq_shoken, '詰まっていたセーブも、もう一度話しかければ達成になる');
  // ふつうの順番: 受注してから2箇所掘る
  p = fresh(); p.inventory.shovel = 1; join();
  met(); push('interact'); talkOut(); clear();
  ok(Q.active.cq_shoken && !Q.completed.cq_shoken, '掘っていなければ、ふつうに受注する');
  dig('numano', 'dig_nm1'); const half = !Q.completed.cq_shoken; dig('numano', 'dig_nm2');
  ok(half && Q.completed.cq_shoken, '受注後に2箇所掘っても達成になる');
  clear();
});

section('同じスキルを複数の枠に入れられない', () => {
  seed(9); const p = fresh(); arena(); p.skillsKnown = ['tengu']; p.hotbar = [null, null, null, null];
  G.menus.openTab('skills'); frames(2);
  for (let i = 0; i < 4; i++) {
    const b = texts().find(t => t.s === 'セット');
    if (b) { // 「セット」→ スロット
      tap(b.x, b.y - 3);
      const slot = texts().find(t => t.s === String(i + 1) && t.y > 100 && t.y < 300); tap(slot.x + 18, slot.y + 12);
    } else { // 技名 → 「1にセット」
      const n = texts().filter(t => t.s.trim() === '天狗跳び').pop(); tap(n.x, n.y);
      const s = texts().find(t => t.s.startsWith(`${i + 1}にセット`)); tap(s.x, s.y);
    }
  }
  ok(p.hotbar.filter(id => id === 'tengu').length === 1 && p.hotbar[3] === 'tengu', `順に4枠へセットしても1つだけ [${p.hotbar.map(x => x || '-')}]`);
  clear();
  // 特効スキルの重ねがけ
  p.customSkills = [{ tpl: 'slayer', sub: 'rust_walker', name: '試験特効', params: { m1: 35 } }];
  p.skillsKnown = ['gen_slayer_rust_walker']; p.hotbar = ['gen_slayer_rust_walker', 'gen_slayer_rust_walker', 'gen_slayer_rust_walker', 'gen_slayer_rust_walker'];
  G.save.save('auto'); G.save.load('auto'); frames(2); clear();
  const q = G.player; ok(q.hotbar.filter(Boolean).length === 1, '重複したセーブは読み込みで1つに直る');
  const avg = bar => { arena(); q.hotbar = bar; const e = target(30); let s = 0; for (let i = 0; i < 600; i++) s += G.Combat.playerHit(e, {}) || 0; const d = (1e6 - e.hp) / 600; e.dead = true; return d; };
  const id = 'gen_slayer_rust_walker', one = avg([id, null, null, null]), four = avg([id, id, id, id]);
  ok(Math.abs(four / one - 1) < 0.15, `4枠に入れても威力は1枠と同じ(${one.toFixed(1)} / ${four.toFixed(1)})`);
});

section('銀の御手の最中も魔法は弱くならない', () => {
  seed(21); const p = fresh(); arena(); p.level = 20;
  const burn = buff => { arena(); p.element = 'fire'; if (buff) { p.hotbar = ['shirogane', null, null, null]; p.mp = p.mpMax; push('skill1'); } const on = p.hasBuff('shirogane');
    let s = 0; for (let i = 0; i < 25; i++) { const e = target(60); p.facing = 0; p.mp = p.mpMax; if (buff) p.addBuff('shirogane', 8); const up = hold('magic'); frames(60); up(); frames(40); s += 1e6 - e.hp; e.dead = true; } return { s, on }; };
  const a = burn(false), b = burn(true);
  ok(b.on && b.s > a.s * 0.9, `火の魔法の合計ダメージ 通常${Math.round(a.s)} / 銀の御手${Math.round(b.s)}`);
});

section('雷の固有スキルは目の前の敵に当たる', () => {
  seed(31); const p = fresh(); G.SkillForge.forge('elemsoul_volt'); const id = 'gen_elemsoul_volt';
  for (const d of [20, 40, 100, -100, -200]) {
    arena(); p.hotbar = [id, null, null, null]; p.mp = Math.max(30, p.mpMax); const e = target(d); push('skill1'); frames(60);
    ok(e.hp < 1e6, `${d < 0 ? '背後' : '正面'}${Math.abs(d)}pxの敵に落雷(${1e6 - Math.round(e.hp)}ダメージ)`);
  }
  arena(); p.hotbar = [id, null, null, null]; p.mp = Math.max(30, p.mpMax);
  const hidden = target(30); hidden.untargetable = true; const near = target(150); push('skill1'); frames(60);
  ok(near.hp < 1e6, '潜っている敵ではなく、当たる敵を狙う');
});

section('穴の上で保存しても、読み込みで落ちない', () => {
  const id = Object.keys(G.DATA.zones).find(k => G.DATA.zones[k].map.some(r => r.includes('_')) && (G.DATA.zones[k].fallHeight || 0) > 5);
  const map = G.DATA.zones[id].map; let from = null;
  for (let y = 0; y < map.length && !from; y++) for (let x = 2; x < map[y].length - 5; x++) if (map[y][x + 1] === '_' && map[y][x + 2] === '_' && !G.world.isSolidFor(map[y][x], null) && map[y][x] !== '_' && map[y][x] !== 'l') { from = [x, y]; break; }
  const p = fresh(); G.world.load(id, from[0], from[1]); G.world.S.spawnRecs.length = 0; G.world.S.entities.length = 0; clear();
  p.hotbar = ['tengu', null, null, null]; p.facing = 0; frames(2); const x0 = p.x, y0 = p.y;
  push('skill1'); let n = 0; while (G.world.tileUnder(p) !== '_' && n++ < 60) frames(1);
  ok(p.airborne && G.world.tileUnder(p) === '_', `${G.DATA.zones[id].name}: 跳躍中に穴の上`);
  p.hp = p.hpMax; G.save.save('auto'); G.save.load('auto'); const q = G.player, h = q.hp; q.invulnT = 0; frames(60); clear();
  ok(!q.dead && q.hp >= h && G.U.dist(q.x, q.y, x0, y0) < 40, `足場に戻って再開する(HP ${h}→${Math.round(q.hp)})`);
  // 旧版で壁の角(0,0)に飛ばされたセーブ
  for (const z of Object.keys(G.DATA.zones).filter(k => G.DATA.zones[k].map.some(r => r.includes('_')))) {
    fresh(); G.world.load(z, from[0], from[1]); G.player.x = G.player.y = 0; G.player.airborne = false; G.player.lastSafe = { x: 0, y: 0 }; G.player.hp = G.player.hpMax;
    G.save.save('auto'); G.save.load('auto'); const r = G.player; G.world.S.spawnRecs.length = 0; r.hotbar = [null, null, null, null];
    const c = G.world.tileUnder(r);
    // 狭い隙間に取り残されていないか(出口まで歩けるか、広い地面にいる)
    const W = G.world, T = 32, seen = new Set(), st = [[Math.floor(r.x / T), Math.floor(r.y / T)]]; let out = false;
    while (st.length) { const [x, y] = st.pop(), k = x + ',' + y; if (seen.has(k)) continue; seen.add(k); if ((W.zone.props || []).some(e => e.type === 'portal' && e.x === x && e.y === y) || (W.zone.exits || []).some(e => x >= e.x && x < e.x + (e.w || 1) && y >= e.y && y < e.y + (e.h || 1))) { out = true; break; } for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const t = W.tile(x + a, y + b); if (!W.isSolidFor(t, null) && t !== '_') st.push([x + a, y + b]); } }
    ok(!W.isSolidFor(c, null) && c !== '_' && (out || seen.size > 150), `${W.zone.name}: 壁の角にいたセーブも、ふつうに歩ける場所に戻る`);
  }
});

section('固有スキルが別のキャラと混ざらない', () => {
  seed(41); fresh('アリス'); G.SkillForge.forge('counter');
  G.player.customSkills[0].name = 'アリスの技'; G.player.customSkills[0].params.m1 = 178; G.save.save('auto'); const keyA = G.save.activeKeyOf();
  G.save.load(keyA); clear();
  ok(G.DATA.skills.gen_counter.name === 'アリスの技', 'アリスの固有スキル');
  fresh('ボブ'); ok(!G.DATA.skills.gen_counter, '新しいキャラには引き継がれない');
  G.SkillForge.forge('counter'); const mine = G.player.customSkills[0];
  ok(G.DATA.skills.gen_counter.name === mine.name && G.DATA.skills.gen_counter.params.m1 === mine.params.m1, `ボブの固有スキルは自分のもの(${mine.name} +${mine.params.m1}%)`);
  G.save.save('auto'); G.save.load(keyA); clear();
  G.menus.openTab('skills'); const t = texts().map(x => x.s).filter(x => !x.includes('固有スキル生成')).join(' '); clear();
  ok(t.includes('アリスの技') && !t.includes(mine.name), 'キャラを切り替えると、そのキャラの技名が出る');
});

section('MP切れの表示が重ならない', () => {
  const p = fresh(); arena(); let n = 0; const f = G.fx.float; G.fx.float = (x, y, s, o) => { if (/MPが尽き/.test(s)) n++; f(x, y, s, o); };
  const up = hold('magic'); for (let i = 0; i < 120; i++) { p.mp = 0; p.magicCharge = null; frames(1); } up(); G.fx.float = f;
  ok(n >= 1 && n <= 4, `2秒押しても表示は${n}回`);
});

section('全アイテム・全スキル・全ての敵で例外も壊れた数値も出ない', () => {
  // どこかの数値が壊れていれば、その場所を返す
  const sick = () => {
    const p = G.player, out = [];
    for (const k of ['x', 'y', 'hp', 'mp', 'stm', 'hunger', 'stella', 'exp', 'hpMax', 'mpMax', 'stmMax', 'facing']) if (!Number.isFinite(p[k])) out.push('p.' + k);
    for (const [k, v] of Object.entries(p.stats)) if (!Number.isFinite(v)) out.push('stats.' + k);
    for (const [k, v] of Object.entries(p.inventory)) if (!(v > 0)) out.push('持ち物 ' + k + '=' + v);
    for (const e of G.world.entities) for (const k of ['x', 'y', 'hp']) if (e[k] !== undefined && !Number.isFinite(e[k])) out.push(`${e.kind}:${e.defId || ''}.${k}`);
    if (!Number.isFinite(G.game.timeScale) || !Number.isFinite(G.cam.x + G.cam.y)) out.push('timeScale/cam');
    return out;
  };
  const bad = new Set(), n0 = G.game.errorCount, l0 = logged.length;
  const check = what => { const s = sick(); if (s.length) bad.add(what + ': ' + s.join()); if (!alive()) { bad.add(what + ': 画面が止まった'); revive(); } if (G.game.mode === 'dead') { G.player.dead = false; } G.game.modeStack = ['play']; };
  const strong = () => { const p = fresh(); p.level = 20; for (const k in p.base) p.base[k] = 25; return p; };
  seed(51);
  // アイテム: 満タン時と瀕死時に、使う・装備する
  let used = 0;
  for (const id of Object.keys(G.DATA.items)) for (const low of [false, true]) {
    const p = strong(); arena(); if (low) { p.hp = 1; p.mp = 0; p.hunger = 1; p.statusEf = { poison: { t: 5, dps: 3 }, bind: { t: 9 } }; }
    p.inventory[id] = 2; target(30);
    G.Items.use(id); push('attack'); frames(20); clear(); check('アイテム ' + id); used++;
  }
  // スキル: 敵がいる/いない/素手 で、2回ずつ
  for (const k of Object.keys(G.SkillForge.TEMPLATES)) { strong(); G.SkillForge.forge(k); }
  let cast = 0; const specs = Object.keys(G.SkillForge.TEMPLATES);
  for (const how of ['敵あり', '敵なし', '素手']) {
    const p = strong(); for (const k of specs) G.SkillForge.forge(k); G.SkillForge.forge('slayer', 'goblin');
    for (const id of Object.keys(G.DATA.skills)) {
      arena(); clear(); p.hotbar = [id, null, null, null]; if (how === '素手') p.equipment.weapon = null;
      if (how !== '敵なし') { target(30); target(90, 20); }
      push('skill1'); push('attack'); push('dodge'); frames(50); p.cooldowns = {}; p.mp = p.mpMax; push('skill1');
      G.Combat.hitPlayer(20); G.Combat.hitPlayer(20, { aoe: true, label: '試験' }); frames(70); clear(); check(`スキル ${id}(${how})`); cast++;
    }
  }
  // 魔法: 属性ごとに短い・ちょうど・長い
  for (const el of Object.keys(G.Magic.ELEMENTS)) for (const n of [2, 12, 60, 130, 200]) {
    const p = strong(); arena(); p.elements = [el]; p.element = el; target(60); target(-40); const up = hold('magic'); frames(n); up(); frames(60); clear(); check(`魔法 ${el} ${n}フレーム`);
  }
  // 全ての敵: 20秒いっしょに居て、殴る・魔法・スキルを混ぜる
  const foes = Object.keys(G.DATA.enemies);
  for (const id of foes) {
    const p = strong(); arena(); p.hotbar = ['tengu', 'gen_painflow', null, null]; G.SkillForge.forge('painflow');
    const e = G.world.spawnEnemy(id, p.x + 90, p.y, {});
    for (let i = 0; i < 40; i++) {
      p.hp = p.hpMax; p.stm = p.stmMax; p.mp = p.mpMax;
      if (i % 5 === 3) { const up = hold('magic'); frames(30); up(); } else push(['attack', 'dodge', 'attack', 'skill1', 'skill2'][i % 5]);
      frames(28); if (G.game.mode !== 'play') clear();
    }
    if (e && !e.dead) G.Combat.playerHit(e, { raw: 1e7, magic: true }); frames(30); clear(); check('敵 ' + id);
  }
  // メニューの全タブ
  for (const tab of ['items', 'equip', 'stats', 'skills', 'quests', 'map', 'friends', 'system']) { strong(); G.menus.openTab(tab); frames(3); check('メニュー ' + tab); }
  ok(!bad.size, `アイテム${used}回・スキル${cast}回・敵${foes.length}種で数値が壊れない ${[...bad].slice(0, 8).join(' / ')}`);
  ok(G.game.errorCount === n0, `例外 ${G.game.errorCount - n0}件 ${logged.slice(l0).map(s => s.split('\n').slice(0, 2).join(' ')).slice(0, 5).join(' / ')}`);
  ok(!broken.size, `画面に NaN や undefined が出ない ${[...broken].slice(0, 5).join(' / ')}`);
});

ok(G.game.errorCount === injected, `ゲームループ内の例外なし(想定外 ${G.game.errorCount - injected}件)`);
if (G.game.errorCount !== injected) console.log(logged.slice(0, 5).join('\n'));
console.log(fails ? `\n❌ 失敗 ${fails}件` : '\n✅ 全テスト合格');
process.exit(fails ? 1 : 0);
