'use strict';
// 進行不能の再発防止テスト: 条件の定義漏れ・無反応の「調べる」・月夜スキップ・案内文・歩いて行けない場所を検証。
// 最後に、案内(次の目的)の言うとおりにキー操作だけで最初から完結まで遊べることを通しで確かめる
// 実行: node tests/guide.js(ASTRA_ROOT で別の作業コピーも指定できる)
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
const handlers = {}; global.addEventListener = (t, f) => { (handlers[t] = handlers[t] || []).push(f); };
global.confirm = () => true;
global.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k), key: i => [...store.keys()][i], get length() { return store.size; } };
global.requestAnimationFrame = cb => { raf = cb; };
global.location = { reload: noop };
let now = 1000; performance.now = () => now; // 実時間に左右されず、毎回同じ結果にする
const ROOT = process.env.ASTRA_ROOT || path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
for (const m of html.matchAll(/<script src="([^"?]+)[^"]*"><\/script>/g)) vm.runInThisContext(fs.readFileSync(path.join(ROOT, m[1]), 'utf8'), { filename: m[1] });

let fails = 0;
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

// ---- 地形の到達判定: 実際の当たり判定(isSolidFor)で、出口には入らず歩ける範囲を塗る ----
const TL = G.TILE, WALK = 66; // WALK: 「調べる」が届く距離(player.tryInteract)
const inRect = (e, x, y) => x >= e.x && x < e.x + (e.w || 1) && y >= e.y && y < e.y + (e.h || 1);
const flood = (sx, sy) => {
  const S = G.world.S, exits = S.zone.exits || [], key = (x, y) => y * S.tw + x;
  const free = (x, y) => { const c = G.world.tile(x, y); return !G.world.isSolidFor(c, G.player) && c !== '_' && c !== 'l'; };
  const prev = new Map(), q = [];
  if (free(sx, sy)) { prev.set(key(sx, sy), null); q.push([sx, sy]); }
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    if (exits.some(e => inRect(e, x, y)) && i > 0) continue; // 出口に触れたら別の場所へ行ってしまう
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (!prev.has(key(nx, ny)) && free(nx, ny)) { prev.set(key(nx, ny), [x, y]); q.push([nx, ny]); }
  }
  const stand = q.filter(([x, y]) => !exits.some(e => inRect(e, x, y)));
  return { has: (x, y) => prev.has(key(x, y)), prev: (x, y) => prev.get(key(x, y)), tiles: q, stand };
};
// その相手が「いちばん近い調べる対象」になる立ち位置(街の人は動くので数えない)
const standFor = (fl, ent) => {
  const others = G.world.interactables(0, 0, 1e9).filter(o => o.kind !== 'fake' && o !== ent);
  let best = null, bd = 1e9;
  for (const [tx, ty] of fl.stand) for (const [ox, oy] of [[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7]]) {
    const x = (tx + 0.5) * TL + ox, y = (ty + 0.5) * TL + oy, d = G.U.dist(x, y, ent.x, ent.y);
    if (d <= WALK && d < bd && !others.some(o => G.U.dist(x, y, o.x, o.y) < d)) { bd = d; best = { tx, ty, x, y }; }
  }
  return best;
};

console.log('== どの到着地点からも、出口・人・看板・宝箱・発掘地点・渦へ歩いて行ける ==');
const arrivals = {};
const arrive = (z, x, y, from) => { (arrivals[z] = arrivals[z] || []).push([+x, +y, from]); };
for (const [id, z] of Object.entries(G.DATA.zones)) for (const e of [...(z.exits || []), ...(z.props || []).filter(p => p.type === 'portal')]) arrive(e.to, e.tx, e.ty, id);
const srcOf = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const mapTowns = [...srcOf('js/game/menus.js').matchAll(/(\w+): \{ x: [\d.]+, y: [\d.]+, tx: [\d.]+, ty: [\d.]+, town: \[(\d+), (\d+)\]/g)];
ok(mapTowns.length >= 5, `地図の移動先を読み取れる(${mapTowns.length}か所)`);
for (const [, z, x, y] of mapTowns) arrive(z, x, y, '地図');
for (const f of fs.readdirSync(path.join(ROOT, 'js/data'))) for (const [, z, x, y] of srcOf('js/data/' + f).matchAll(/changeZone\('(\w+)', (\d+), (\d+)\)/g)) arrive(z, x, y, 'イベント');
arrive('alba_town', 12, 14, '開始地点');
const allOpen = { orochi_dead: true, starsteel_open: true, fenreed_met: true, lunaria_open: true, dragon_pact: true, abyss_open: true, attunement: true };
const vault = p => p.flagId === 'chest_ru1'; // 廟守を倒すまで開かない宝物庫の中(下で別に確かめる)
for (const [label, fl, day] of [['冒険のはじめ', {}, 2], ['門がすべて開いた後', allOpen, 5]]) {
  let n = 0;
  for (const id of Object.keys(G.DATA.zones)) {
    if (!arrivals[id]) { ok(false, `${label}: ${id} へ行く道が1本もない`); continue; }
    for (const [ax, ay, from] of arrivals[id]) {
      G.quests.reset(); Object.assign(G.quests.flags, fl); G.quests.active.epic_lunahare = { stage: 0 };
      G.player.equipment.weapon = null; G.player.hotbar = [null, null, null, null];
      setTime(day, 0.9); G.world.load(id, ax, ay); G.game.timers.length = 0;
      const where = `${label}: ${from}→${id}(${ax},${ay})`, z = G.world.zone, f = flood(ax, ay);
      if (!f.tiles.length) { ok(false, `${where} 到着地点が壁か奈落の上`); continue; }
      let out = 0;
      for (const e of z.exits || []) { const r = f.tiles.some(([x, y]) => inRect(e, x, y)); if (!r) ok(false, `${where} から ${e.to} への出口に着けない`); else if (!e.cond || e.cond === 'always') out++; n++; }
      for (const e of G.world.interactables(0, 0, 1e9)) {
        if (e.kind === 'fake') continue;
        const def = (z.props || []).find(p => p.x * TL + 16 === e.x && p.y * TL + 16 === e.y) || {};
        const r = standFor(f, e); n++;
        if (def.type === 'portal' && r && (!def.cond || def.cond === 'always')) out++;
        if (!r && !(vault(def) && !fl.starsteel_open)) ok(false, `${where} から ${e.id || def.type}(${Math.floor(e.x / TL)},${Math.floor(e.y / TL)}) を調べられる場所に立てない`);
      }
      if (!out) ok(false, `${where} から、いつでも通れる出口が1つもない`);
      clear();
    }
  }
  ok(n > 100, `${label}: ${n}組を確認`);
}
G.quests.reset(); G.world.load('ruins', 16, 1);
const chestRu = () => G.world.S.entities.find(e => e.opened && !e.dead);
ok(!standFor(flood(16, 1), chestRu()), '遺構の宝物庫は、廟守が生きている間は横からも入れない');
G.quests.flags.starsteel_open = true;
ok(!!standFor(flood(16, 1), chestRu()), '廟守を倒した後は、門から宝物庫に入れる');

// ================= 通しプレイ: 案内の言うとおりに動けば、必ず次へ進む =================
console.log('== 案内どおりにキー操作だけで、最初から完結まで進める ==');
for (const o of [G.ui, G.world, G.fx, G.weather, G.menus]) if (o) o.draw = noop; // 描画は省いて速くする
const KEY = { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS' };
const key = (code, down) => { for (const f of handlers[down ? 'keydown' : 'keyup'] || []) f({ code, key: '', preventDefault: noop }); };
let heldDirs = '';
const steer = dirs => { const s = dirs.join(); if (s === heldDirs) return; heldDirs = s; for (const d in KEY) key(KEY[d], dirs.includes(d)); };
const press = code => { key(code, true); frames(1); key(code, false); frames(1); };
const pass = () => { // 会話・世界変化・決着の演出を、押せるキーで閉じる
  let n = 0;
  while (G.game.mode !== 'play' && n++ < 400) {
    if (G.game.mode === 'dialog') { if (G.dialog.choosing) return; press('KeyE'); }
    else if (G.game.mode === 'worldchange') { frames(100); G.ui.handleTap(195, 330); frames(2); if (G.game.mode === 'worldchange') G.ui.dismissWorldChange(); }
    else return;
  }
};
const at2 = () => [Math.floor(G.player.x / TL), Math.floor(G.player.y / TL)];
// 目標タイルまで歩く。場所が変わったら 'zone'
const walk = (gx, gy) => {
  const z0 = G.world.zoneId; let guard = 0;
  while (guard++ < 6000) {
    if (G.world.zoneId !== z0) { steer([]); return 'zone'; }
    if (G.game.mode !== 'play') { steer([]); pass(); }
    if (G.game.pendingZone) { steer([]); frames(1); continue; }
    const [cx, cy] = at2(), f = flood(cx, cy);
    if (!f.has(gx, gy)) { steer([]); return false; }
    let nx = gx, ny = gy; for (let p = f.prev(nx, ny); p && !(p[0] === cx && p[1] === cy); p = f.prev(nx, ny)) [nx, ny] = p;
    const wx = (nx + 0.5) * TL - G.player.x, wy = (ny + 0.5) * TL - G.player.y;
    if (cx === gx && cy === gy && Math.abs(wx) < 5 && Math.abs(wy) < 5) { steer([]); return true; }
    // 角で壁に引っかからないよう、先に進む軸と直角のずれを直す
    const side = nx !== cx ? (cy + 0.5) * TL - G.player.y : (cx + 0.5) * TL - G.player.x, dirs = [];
    if (nx !== cx || (cx === gx && cy === gy && Math.abs(wx) >= 5)) dirs.push(wx > 0 ? 'right' : 'left'); else dirs.push(wy > 0 ? 'down' : 'up');
    if (Math.abs(side) > 3) dirs.push(nx !== cx ? (side > 0 ? 'down' : 'up') : (side > 0 ? 'right' : 'left'));
    steer(dirs); frames(2);
  }
  steer([]); return false;
};
const settle = () => { let n = 0; do { frames(1); if (G.game.mode !== 'play') pass(); } while ((G.game.pendingZone || G.game.fade > 0) && n++ < 300); };
// 相手のそばまで歩いて「調べる」を押す。ほかの人が近くに立っていたら少し待つ
const use = pred => {
  for (let t = 0; t < 40; t++) {
    const e = G.world.S.entities.find(x => !x.dead && x.interact && pred(x)); if (!e) return false;
    const s = standFor(flood(...at2()), e); if (!s) return false;
    if (walk(s.tx, s.ty) !== true) return false;
    const near = G.world.interactables(G.player.x, G.player.y, WALK).sort((a, b) => G.U.dist(G.player.x, G.player.y, a.x, a.y) - G.U.dist(G.player.x, G.player.y, b.x, b.y))[0];
    if (near === e) { press('KeyE'); return true; }
    frames(30);
  }
  return false;
};
const talk = id => { const r = use(e => e.kind === 'npc' && e.id === id); pass(); frames(40); pass(); return r; };
const portalTo = to => { const p = (G.world.zone.props || []).find(q => q.type === 'portal' && q.to === to); if (!p) return false; const r = use(e => e.x === p.x * TL + 16 && e.y === p.y * TL + 16); settle(); return r; };
// 出口と渦をたどって別の場所へ(地図の移動は使わない)。閉じた道は通らない
const travel = to => {
  let hops = 0;
  while (G.world.zoneId !== to && hops++ < 14) {
    const open = e => !e.cond || G.quests.conds[e.cond]();
    const links = id => { const z = G.DATA.zones[id]; return [...(z.exits || []), ...(z.props || []).filter(p => p.type === 'portal')].filter(open); };
    const from = new Map([[G.world.zoneId, null]]), q = [G.world.zoneId];
    for (let i = 0; i < q.length && !from.has(to); i++) for (const e of links(q[i])) if (!from.has(e.to)) { from.set(e.to, q[i]); q.push(e.to); }
    if (!from.has(to)) return `${G.world.zoneId}→${to} の道がない`;
    let hop = to; while (from.get(hop) !== G.world.zoneId) hop = from.get(hop);
    const z0 = G.world.zoneId, ex = (G.world.zone.exits || []).find(e => e.to === hop && open(e));
    if (ex) { const f = flood(...at2()), t = f.tiles.find(([x, y]) => inRect(ex, x, y)); if (!t) return `${z0}の${hop}への出口に着けない`; walk(...t); settle(); }
    else if (!portalTo(hop)) return `${z0}の${hop}への渦を調べられない`;
    if (G.world.zoneId === z0) return `${z0}から${hop}へ出られない`;
  }
  return G.world.zoneId === to ? true : '着かない';
};
const inn = (id, word) => { // 宿屋で、書いてある選択肢を選ぶ
  G.player.stella += 1000; use(e => e.id === id); let n = 0; while (!G.dialog.choosing && n++ < 60) press('KeyE');
  let hit = false;
  for (let i = 0; i < 6 && !hit; i++) { const c = G.dialog.choiceRects[i]; if (!c) break; hit = i === ['朝', '夕方', '次の夜', '満月', '新月'].indexOf(word); if (hit) G.ui.handleTap(c.x + 5, c.y + 5); }
  pass(); frames(2); return hit;
};
const foe = id => G.world.enemies().find(e => e.defId === id);
const waitFoe = id => { let n = 0; while (!foe(id) && n++ < 900) { frames(1); if (G.game.mode !== 'play') pass(); } return foe(id); };
const approach = e => { const f = flood(...at2()); let best = null, bd = 1e9; for (const [x, y] of f.stand) { const d = G.U.dist((x + 0.5) * TL, (y + 0.5) * TL, e.x, e.y); if (d < bd) { bd = d; best = [x, y]; } } return best && walk(...best) === true && bd < 200; };
const slay = id => { // 近づいて、当たり判定の本体(playerHit)で倒す。強さの検証はここではしない
  let e = waitFoe(id); if (!e || !approach(e)) return false; frames(30); pass();
  for (let i = 0; i < 3000 && e && !e.dead; i++) {
    const guard = G.world.enemies().filter(x => x.master === e);
    for (const t of guard.length ? guard : [e]) G.Combat.playerHit(t, { mult: 30 });
    frames(3); if (G.game.mode !== 'play' && !G.world.enemies().includes(e)) break; if (G.game.mode !== 'play') pass();
  }
  frames(20); pass(); frames(200); pass(); return !!(e && e.dead);
};
const hitPlayer0 = G.Combat.hitPlayer; G.Combat.hitPlayer = noop; // 道中で倒れない(道順の検証なので)
G.game.newGame('旅人'); frames(60); pass(); frames(10); G.player.tutorDone = true;
const guideLog = [];
const step = (want, act) => { // 案内にwantの語があり、actをすると案内が次へ変わる
  const n = G.Guide.next(), text = n.title + n.detail;
  ok(want.every(w => text.includes(w)), `案内「${n.title}」に ${want.join('・')} が出ている`);
  const r = act(); pass(); frames(5); const m = G.Guide.next();
  ok(m.title !== n.title && r !== false, `言われたとおりにすると進む →「${m.title}」${typeof r === 'string' ? '(' + r + ')' : ''}`);
  guideLog.push(m.title);
};
const go = z => { const r = travel(z); if (r !== true) { ok(false, `${z} まで歩いて行けない: ${r}`); return false; } return true; };
step(['ミレイユ', 'アルバの街'], () => talk('mireille'));
ok(G.DATA.npcs.alba_shop.shop.includes('iron_sword') && G.DATA.npcs.alba_shop.shop.includes('potion_s'), '案内にある鉄の剣と回復薬は、本当に雑貨屋で売っている');
step(['オロチ', '跳ねる森', '鉄の剣'], () => go('hane_forest') && slay('orochi'));
go('numano'); ok(use(e => e.opened) && G.Items.count('shovel') > 0, '沼野の宝箱からスコップが手に入る(案内のとおり)');
step(['セオ', 'テルツェ'], () => go('terce_town') && talk('theo_scholar'));
step(['カガチマル', '水晶巣崖', '遺構'], () => go('ruins') && slay('kagachimaru'));
ok(go('terce_town') && talk('theo_scholar') && G.quests.completed.q_ruins_probe, '遺構から歩いて戻り、セオに報告して調査依頼が終わる');
step(['フェンリード', '新月', '水晶巣崖'], () => inn('terce_inn', '新月') && go('crystal_cliff') && !!waitFoe('fenreed') && approach(foe('fenreed')));
step(['満月', '月門'], () => go('brenzal_town') && inn('brenzal_inn', '満月') && go('jukai') && portalTo('hisono'));
step(['武器を外す'], () => { G.Items.unequip('weapon'); });
step(['遠環', '中央'], () => talk('towa'));
step(['スコップで掘る', '左下'], () => use(e => e.cond === 'exRabbitActive'));
step(['Ω機関', '遠環'], () => talk('towa'));
step(['光の渦', '右上', 'ルナリア'], () => portalTo('lunaria'));
step(['武器を装備'], () => { G.Items.equip('gessen'); });
step(['光の橋', 'ソルドレイク'], () => portalTo('tenkan_peak') && slay('sordrake'));
step(['ヤン', 'クインシア'], () => go('quinsia') && talk('yan_fisher'));
step(['共鳴水晶片', '蠍'], () => {
  if (!go('crystal_cliff')) return false;
  for (let i = 0; i < 40 && G.Items.count('crystal_shard') < 3; i++) { const e = waitFoe('crystal_scorpion'); if (!e || !approach(e)) { frames(60); continue; } while (!e.dead) G.Combat.playerHit(e, { mult: 30 }); frames(90); }
  return go('quinsia') && talk('yan_fisher');
});
step(['もう一度ヤン'], () => talk('yan_fisher'));
step(['桟橋', '深潭'], () => portalTo('shintan') && slay('yoglim'));
step(['♪', '夜'], () => go('quinsia') && inn('quinsia_inn', '次の夜') && go('terce_town') && go('crystal_cliff') && (frames(150), use(e => e.melody)) && (settle(), slay('cantabile')));
step(['同じ名前の人', '街'], () => go('alba_town') && (frames(220), use(e => e.doppel)) && (pass(), settle(), slay('kagami')));
step(['新月', '遺構の廟の床'], () => go('terce_town') && inn('terce_inn', '新月') && go('ruins') && portalTo('archive_layer') && slay('archive'));
ok(G.Guide.next().clear === true && G.Guide.recordCount() === 6, '六つの記録がそろい、完結の案内になる');
ok(new Set(guideLog).size === guideLog.length, '同じ案内に戻らない');
G.Combat.hitPlayer = hitPlayer0;

ok(G.game.errorCount === 0, `ゲームループ内の例外なし(${G.game.errorCount}件)`);
console.log(fails ? `\n❌ 失敗 ${fails}件` : '\n✅ 全テスト合格');
process.exit(fails ? 1 : 0);
