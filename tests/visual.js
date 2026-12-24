'use strict';
// 見た目と描画の再発防止テスト: 3D表示の復帰・家の裏の人物・見える広さ・霧と夜の明るさ・名札の重なり・描画の無駄
// 実行: node tests/visual.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let seed = 42;
Math.random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const noop = () => { };
const VW = 390, VH = 664;

// ---- 2Dキャンバスの代役: 変形を追いながら「何をどこに描いたか」を残す ----
const make2D = cv => {
  const log = [], C = { grad: 0, filter: 0, ops: new Set() };
  let m = [1, 0, 0, 1, 0, 0], st = [], P = [], sub = null;
  const V = { globalCompositeOperation: 'source-over', globalAlpha: 1, font: '10px x', textAlign: 'left', fillStyle: '#000' };
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const at = (x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const pt = (x, y) => { if (!sub) P.push(sub = []); sub.push(at(x, y)); };
  const put = (k, ps, extra) => log.push({ k, ps, op: V.globalCompositeOperation, a: V.globalAlpha, c: V.fillStyle, ...extra });
  const ell = (x, y, rx, ry, r, a0, a1) => { const n = 14; a1 = Math.min(a1, a0 + 6.2831); for (let i = 0; i <= n; i++) { const t = a0 + (a1 - a0) * i / n, u = Math.cos(t) * rx, v = Math.sin(t) * ry; pt(x + u * Math.cos(r) - v * Math.sin(r), y + u * Math.sin(r) + v * Math.cos(r)); } };
  const F = {
    save() { st.push([m, { ...V }]); }, restore() { const q = st.pop(); if (q) { m = q[0]; Object.assign(V, q[1]); } },
    translate(x, y) { m = mul(m, [1, 0, 0, 1, x, y]); }, scale(x, y) { m = mul(m, [x, 0, 0, y, 0, 0]); },
    rotate(a) { m = mul(m, [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]); },
    transform(...a) { m = mul(m, a); }, setTransform(...a) { m = a.length === 6 ? a : [1, 0, 0, 1, 0, 0]; }, resetTransform() { m = [1, 0, 0, 1, 0, 0]; },
    beginPath() { P = []; sub = null; }, moveTo(x, y) { sub = null; pt(x, y); }, lineTo: pt, closePath() { if (sub && sub.length) { const s = sub[0]; sub.push(s); sub = null; } },
    quadraticCurveTo(cx, cy, x, y) { const a = sub ? sub[sub.length - 1] : at(cx, cy), c = at(cx, cy), b = at(x, y); if (!sub) P.push(sub = []); for (let i = 1; i < 7; i++) { const t = i / 6, u = 1 - t; sub.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]); } }, bezierCurveTo(a, b, c, d, x, y) { pt(a, b); pt(c, d); pt(x, y); },
    arc(x, y, r, a0, a1) { ell(x, y, r, r, 0, a0, a1); }, ellipse(x, y, rx, ry, r, a0, a1) { ell(x, y, rx, ry, r, a0, a1); },
    rect(x, y, w, h) { sub = null; pt(x, y); pt(x + w, y); pt(x + w, y + h); pt(x, y + h); sub = null; }, roundRect(x, y, w, h) { F.rect(x, y, w, h); },
    fill() { put('fill', P.map(s => s.slice())); }, fillRect(x, y, w, h) { put('fill', [[at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)]]); },
    stroke() { put('stroke', P.map(s => s.slice()), { c: V.strokeStyle }); },
    drawImage(im, x, y, w = 10, h = 10) { put('fill', [[at(x, y), at(x + w, y), at(x + w, y + h), at(x, y + h)]], { im: 1 }); },
    measureText: s => ({ width: String(s).length * (parseFloat((/([\d.]+)px/.exec(V.font) || [0, 10])[1])) }),
    fillText(s, x, y) { const z = parseFloat((/([\d.]+)px/.exec(V.font) || [0, 10])[1]), w = String(s).length * z, x0 = V.textAlign === 'center' ? x - w / 2 : V.textAlign === 'right' ? x - w : x; put('text', [[at(x0, y - z), at(x0 + w, y)]], { s: String(s), z: z * Math.abs(m[3]) }); },
    createRadialGradient() { C.grad++; const g = { stops: [], addColorStop(p, c) { g.stops.push(c); } }; return g; }, createLinearGradient() { return F.createRadialGradient(); }, createPattern: () => ({}),
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    getTransform: () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }), isPointInPath: () => false,
  };
  const ctx = new Proxy({}, {
    get: (t, p) => p === 'canvas' ? cv : p in F ? F[p] : p in V ? V[p] : (typeof p === 'string' ? noop : undefined),
    set(t, p, v) { if (p === 'filter' && v && v !== 'none') C.filter++; if (p === 'globalCompositeOperation') C.ops.add(v); V[p] = v; return true; },
  });
  return { ctx, log, C, cur: () => m };
};
// ---- WebGLの代役: 呼び出し・送った頂点・有効な設定を残す ----
const makeGL = () => {
  const R = { calls: {}, buf: [], uni: {}, on: {}, fbo: null, draws: [], alive: true }; let id = 0, prog = null;
  const gl = new Proxy({}, {
    get(t, p) {
      if (typeof p !== 'string') return undefined;
      if (/^[A-Z0-9_]+$/.test(p)) return p;
      return (...a) => {
        if (p === 'isContextLost') return !R.alive;
        if (!R.alive) return /^get/.test(p) ? null : undefined; // 取り上げられている間は何をしても無視される
        R.calls[p] = (R.calls[p] || 0) + 1;
        if (p === 'bufferData' && a[1] && a[1].length > 100) R.buf.push(a[1]);
        if (p === 'enable') R.on[a[0]] = true;
        if (p === 'disable') R.on[a[0]] = false;
        if (p === 'bindFramebuffer') R.fbo = a[1];
        if (p === 'useProgram') prog = a[0];
        if (p === 'getUniformLocation') return { id: ++id, name: a[1], prog: a[0] };
        if (p === 'getAttribLocation') return 0;
        if (/^uniform[1-4]f/.test(p) && a[0]) R.uni[a[0].name] = /fv$/.test(p) ? Array.from(a[1]) : a.slice(1);
        if (p === 'drawArrays') R.draws.push({ n: a[2], fbo: !!R.fbo, blend: !!R.on.BLEND, prog });
        if (/^create/.test(p)) return { id: ++id };
        if (/Parameter$/.test(p)) return p === 'getParameter' ? 4096 : true;
        if (p === 'getShaderInfoLog' || p === 'getProgramInfoLog') return '';
        if (p === 'checkFramebufferStatus') return 'FRAMEBUFFER_COMPLETE';
        if (p === 'getExtension') return {};
        if (p === 'getContextAttributes') return {};
        return undefined;
      };
    },
  });
  return { gl, R };
};
const canvases = [];
const mkCanvas = () => {
  const cv = { width: VW, height: VH, style: {}, on: {}, click: noop, remove: noop, getBoundingClientRect: () => ({ left: 0, top: 0, width: VW, height: VH }) };
  cv.addEventListener = (k, f) => { (cv.on[k] = cv.on[k] || []).push(f); }; cv.removeEventListener = noop;
  cv.getContext = k => k === 'webgl' ? (cv.g = cv.g || makeGL()).gl : (cv.d = cv.d || make2D(cv)).ctx;
  canvases.push(cv); return cv;
};
const main = mkCanvas(), store = new Map(); let raf = null, timers = [];
const body = { kids: [], insertBefore(c) { body.kids.push(c); c.parentNode = body; }, appendChild(c) { body.kids.push(c); c.parentNode = body; }, removeChild(c) { body.kids = body.kids.filter(q => q !== c); c.parentNode = null; } };
global.window = global; global.innerWidth = VW; global.innerHeight = VH; global.devicePixelRatio = 1;
global.document = { getElementById: () => main, hidden: false, createElement: () => mkCanvas(), body, addEventListener: noop };
global.addEventListener = noop; global.matchMedia = () => ({ matches: true, addEventListener: noop }); // スマホで触っている状態
global.localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k), key: i => [...store.keys()][i], get length() { return store.size; } };
global.requestAnimationFrame = cb => { raf = cb; };
global.setTimeout = (f, ms) => { timers.push(f); return timers.length; }; global.clearTimeout = noop;
global.location = { reload: noop };
const ROOT = process.env.ASTRA_ROOT || path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
for (const m of html.matchAll(/<script src="([^"?]+)[^"]*"><\/script>/g)) vm.runInThisContext(fs.readFileSync(path.join(ROOT, m[1]), 'utf8'), { filename: m[1] });

let fails = 0, now = performance.now();
const ok = (c, label) => { if (c) console.log('  ok:', label); else { fails++; console.log('  NG:', label); } };
const attempt = (label, f) => { try { f(); } catch (e) { fails++; console.log('  NG:', label, '途中で止まった', String(e.stack || e).split('\n').slice(0, 3).join(' | ')); } };
const frames = n => { for (let i = 0; i < n; i++) { now += 1000 / 60; raf(now); } };
const T = G.TILE, D = G.time.DAY_LEN, L = () => main.d.log;
const setTime = (day, f) => { G.time.S.day = day; G.time.S.t = (day - 1) * D + D * f; };
const clear = () => { let n = 0; while (G.game.mode !== 'play' && n++ < 80) G.game.mode === 'dialog' && !G.dialog.choosing ? G.dialog.advance() : G.game.popMode(G.game.mode); };
const glc = () => body.kids[body.kids.length - 1], rec = () => glc().g.R;
G.settings.render3d = true; G.settings.bloom = true; G.settings.shadows = true;
G.game.newGame('試験'); G.game.timers.length = 0; frames(3); clear();
const quiet = () => { G.weather.set('clear', true); G.player.hp = 1e6; G.game.timers.length = 0; };
const go = (z, x, y, day, f) => { clear(); setTime(day, f); G.world.load(z, x, y); quiet(); G.cam.x = G.player.x - G.game.vw / 2; frames(2); clear(); };
const shot = () => { L().length = 0; main.d.C.ops.clear(); raf(now += 1000 / 60); return L().slice(); };
const inside = (ps, x, y) => { let w = 0; for (const s of ps) for (let i = 0; i < s.length; i++) { const a = s[i], b = s[(i + 1) % s.length]; if ((a[1] <= y) !== (b[1] <= y)) { const X = a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]); if (X > x) w += b[1] > a[1] ? 1 : -1; } } return w !== 0; };
const box = ps => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const s of ps) for (const [x, y] of s) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; };
// 送られた頂点から位置だけを取り出す(1頂点24バイトの形と、浮動小数12個の形の両方を読む)
const meshOf = bufs => { const out = []; for (const b of bufs) { const f = b instanceof Float32Array ? b : new Float32Array(b.buffer, b.byteOffset, b.byteLength >> 2), st = b instanceof Float32Array ? 12 : 6; for (let i = 0; i + 2 < f.length; i += st) out.push([f[i], f[i + 1], f[i + 2]]); } return out; };
ok(G.R3D && G.R3D.active(), '3D表示が動いている(代役の描画装置)');

console.log('== 家の裏にいる人は、家に隠れる ==');
attempt('遮蔽', () => {
  // 街の家(つながった壁)のすぐ北に人を立たせ、その人の体が隠れる(消される)か、名札は隠れないか
  go('alba_town', 12, 9, 4, 0.5);
  const W = G.world.S, wall = (x, y) => W.grid[y] && W.grid[y][x] === 'w';
  let spot = null;
  for (let y = 2; y < W.grid.length && !spot; y++) for (let x = 1; x < W.grid[0].length - 1 && !spot; x++) if (wall(x, y) && !wall(x, y - 1) && wall(x + 1, y) && wall(x - 1, y) && wall(x, y + 1) && !'#Tw~'.includes(W.grid[y - 1][x])) spot = [x, y];
  ok(!!spot, `裏に回れる家がある ${spot}`);
  const p = G.player; p.x = spot[0] * T + 16; p.y = (spot[1] + 4) * T; frames(40);
  const npc = W.entities.find(e => e.kind === 'npc'); npc.x = spot[0] * T + 16; npc.y = spot[1] * T - 6;
  const mx = npc.x, my = npc.y; frames(1); npc.x = mx; npc.y = my;
  const log = shot(), pr = G.R3D.project(npc.x, npc.y), er = [];
  log.forEach((o, i) => { if (o.op === 'destination-out' && o.k === 'fill' && inside(o.ps, pr.x, pr.y - 8)) er.push(i); });
  ok(er.length > 0, '家の形で、人物の体が消される');
  const li = log.map((o, i) => o.k === 'text' && o.s === npc.name || o.k === 'text' && npc.def && o.s.includes(npc.def.name || '?') ? i : -1).filter(i => i >= 0);
  ok(!li.length || er.every(i => i < li[li.length - 1]), '名札は最後に描かれ、家に消されない');
  const hid = [];
  for (const [id, z] of Object.entries(G.DATA.zones)) for (const n of z.npcs || []) { const x = Math.floor(n.x), y = Math.floor(n.y), g = z.map; if (g && [1, 2].some(d => (g[y + d] || '')[x] === 'w') && 'w'.includes((g[y + 2] || ' ')[x] || ' ')) hid.push(`${id}:${n.id}`); }
  ok(!hid.length, '話しかける相手は家の裏に立っていない ' + hid.join(', '));
});

console.log('== 縦画面で見える広さ ==');
attempt('広さ', () => {
  go('alba_field', 19, 12, 4, 0.5); frames(60);
  const p = G.player; let r = 0, l = 0;
  while (r < 400 && G.R3D.project(p.x + r + 2, p.y).x <= G.game.vw) r += 2;
  while (l < 400 && G.R3D.project(p.x - l - 2, p.y).x >= 0) l += 2;
  ok(r >= 150 && l >= 150, `左右それぞれ150以上見える(左${l}・右${r})`);
  // 弓の敵は、画面の外から射ってこない
  const id = Object.keys(G.DATA.enemies).find(k => G.DATA.enemies[k].ranged && (G.DATA.enemies[k].ai || 'mob') === 'mob');
  G.world.entities.forEach(e => { if (e.kind === 'enemy') e.dead = true; }); frames(2);
  const e = G.Enemy.create(id, p.x + 215, p.y); G.world.entities.push(e); e.aggro = true; e.target = p;
  let off = 0, seen = 0, shots = 0; const sp = G.Magic.spawnProj; G.Magic.spawnProj = o => { if (o.side === 'enemy' && o.label === e.def.name) { shots++; if (!on()) off++; } return sp(o); };
  const on = () => { const q = G.R3D.project(e.x, e.y); return q.x >= 0 && q.x <= G.game.vw && q.y >= 0 && q.y <= G.game.vh; };
  for (let i = 0; i < 900 && !e.dead; i++) { frames(1); p.hp = 1e6; if (on()) seen++; }
  G.Magic.spawnProj = sp;
  ok(off === 0 && seen > 0 && shots > 0, `離れて撃つ敵は、画面に入ってから撃つ(${shots}発のうち画面外から${off}発)`);
});

console.log('== 地図の外にも景色が続き、出口は道のまま ==');
attempt('外側', () => {
  for (const z of ['alba_town', 'alba_field', 'hane_forest', 'ruins', 'quinsia']) {
    go(z, 12, 9, 4, 0.5); const rr = rec(); rr.buf.length = 0; G.world.load(z === 'alba_town' ? 'alba_field' : 'alba_town', 12, 9); frames(1); rr.buf.length = 0; go(z, 12, 9, 4, 0.5);
    const M = meshOf(rr.buf), tw = G.world.S.grid[0].length * T, th = G.world.S.grid.length * T; let a = 0, b = 0, c = 0, d = 0;
    for (const [x, , zz] of M) { a = Math.min(a, x); b = Math.max(b, x - tw); c = Math.min(c, zz); d = Math.max(d, zz - th); }
    ok(-a > 150 && b > 150 && -c > 400 && d > 60, `${z}: 四方に景色が続く(西${Math.round(-a)} 東${Math.round(b)} 北${Math.round(-c)} 南${Math.round(d)})`);
    for (const ex of (G.world.zone.exits || []).filter(q => q.x === 0 || q.y === 0 || q.x + (q.w || 1) >= tw / T || q.y + (q.h || 1) >= th / T)) {
      const w = ex.w || 1, h = ex.h || 1, hor = w === 1 && (ex.x === 0 || ex.x === tw / T - 1), cx = (ex.x + w / 2) * T, cy = (ex.y + h / 2) * T;
      const bad = M.filter(([x, y, zz]) => y > 14 && (hor ? Math.abs(zz - cy) < 8 && (ex.x === 0 ? x < -2 && x > -120 : x > tw + 2 && x < tw + 120) : Math.abs(x - cx) < 8 && (ex.y === 0 ? zz < -2 && zz > -120 : zz > th + 2 && zz < th + 60)));
      if (bad.length) ok(false, `${z}→${ex.to}: 出口の先がふさがって見える(${bad.length})`);
    }
  }
});

attempt('道の縁', () => {
  G.world.load('alba_town', 12, 9); frames(2); const rr = rec(); rr.buf.length = 0; go('alba_field', 19, 12, 4, 0.5);
  const g = G.world.S.grid, M = new Map(); let bad = 0, n = 0;
  for (const [x, y, z] of meshOf(rr.buf)) { if (x % 8 || z % T || x < 0 || z <= 0) continue; const i = Math.floor(x / T), j = z / T; if (!g[j] || g[j - 1][i] !== '=' || g[j][i] === '=' || '#T'.includes(g[j][i])) continue; const k = x + ',' + z; if (!M.has(k)) M.set(k, []); M.get(k).push(y); }
  for (const v of M.values()) { const lo = Math.min(...v); n++; if (Math.max(...v.filter(y => y < lo + 1)) - lo > 0.2) bad++; }
  ok(n > 10 && bad === 0, `道の南の縁に、浮いて線に見える段差がない(${bad}/${n}か所)`);
});

console.log('== 霧と夜の明るさ ==');
attempt('明るさ', () => {
  const lum = v => v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11;
  for (const [z, name] of [['ruins', '星鋼の遺構'], ['shintan', '深海'], ['kagami_ma', '鏡の間'], ['jukai', '樹海']]) {
    go(z, 12, 12, 4, 0.5); frames(30); const u = rec().uni, e = u.uEye, p = G.player;
    const dep = Math.hypot(e[0] - p.x, e[1], e[2] - p.y), fog = 1 - Math.exp(-u.uFogDen[0] * Math.max(0, dep - (u.uFogNear ? u.uFogNear[0] : 0)) * 0.0016);
    ok(fog < 0.1, `${name}: 主人公の足元に霧がかからない(${Math.round(fog * 100)}%)`);
  }
  const light = (z, day, f) => { go(z, 12, 12, day, f); frames(30); const u = rec().uni, s = u.uSunDir, k = Math.max(0, s[1] / Math.hypot(...s)); return lum(u.uSkyC.map((v, i) => (v + u.uSunCol[i] * k) * (u.uTint ? u.uTint[i] : 1))); };
  const noon = light('alba_field', 4, 0.5), nm = light('alba_field', 1, 0.95), hm = light('alba_field', 3, 0.95);
  ok(nm > 0.36, `新月の夜でも地面が見える(明るさ${nm.toFixed(2)})`);
  ok(hm < noon * 0.8, `それでも昼よりはっきり暗い(夜${hm.toFixed(2)} 昼${noon.toFixed(2)})`);
});

console.log('== 影の下ごしらえ・描画の無駄 ==');
attempt('描画', () => {
  go('alba_town', 12, 9, 4, 0.45); const r = rec(); frames(3);
  r.draws.length = 0; G.world.load('alba_field', 19, 12); quiet(); frames(2); G.world.load('alba_town', 12, 9); quiet(); frames(3);
  const big = r.draws.filter(d => d.fbo && d.n > 600);
  ok(big.length > 0 && big.every(d => !d.blend), `影を描く時は色を混ぜない(${big.length}回中${big.filter(d => d.blend).length}回混ぜた)`);
  frames(3); const c0 = { ...r.calls }; frames(10);
  const look = (r.calls.getUniformLocation || 0) + (r.calls.getAttribLocation || 0) - (c0.getUniformLocation || 0) - (c0.getAttribLocation || 0);
  ok(look === 0, `毎フレーム、装置へ番号を聞き直さない(10フレームで${look}回)`);
  frames(3); r.buf.length = 0; for (let i = 0; i < 40; i++) { setTime(4, i / 40); frames(1); clear(); }
  const re = r.buf.filter(b => b.length > 20000).length;
  ok(re <= 1, `一日のあいだに地形を作り直さない(${re}回)`);
});
attempt('グラデーション', () => {
  for (const [z, x, y, f, name] of [['ruins', 14, 12, 0.5, '遺構'], ['alba_town', 12, 9, 0.93, '夜の街'], ['shintan', 12, 12, 0.5, '深海']]) {
    go(z, x, y, 4, f); frames(40); clear(); const c = main.d.C; c.grad = 0; c.filter = 0; frames(20); clear();
    ok(c.grad / 20 <= 6, `${name}: 光の下絵を使い回す(1フレーム${(c.grad / 20).toFixed(1)}枚)`);
    ok(c.filter === 0, `${name}: Safariで効かない効果(filter)に頼らない`);
  }
});

console.log('== 名札・印・吹き出しが重ならない ==');
attempt('名札', () => {
  for (const [z, x, y] of [['alba_town', 12, 9], ['alba_town', 16, 10], ['brenzal_town', 12, 9], ['quinsia', 12, 9], ['terce_town', 12, 9]]) {
    if (!G.DATA.zones[z]) continue; go(z, x, y, 4, 0.5); let hits = 0, over = 0, max = 0, ex = '';
    const names = new Set(); for (const e of G.world.entities) { for (const s of [e.name, e.def && e.def.name, e.def && e.def.label]) if (s && s.length > 1) names.add(s); }
    for (let k = 0; k < 6; k++) {
      frames(25); clear(); const tx = shot().filter(o => o.k === 'text' && [...names].some(n => o.s.includes(n))).map(o => ({ s: o.s, z: o.z, b: box(o.ps) }));
      for (let i = 0; i < tx.length; i++) {
        max = Math.max(max, tx[i].z); const A = tx[i].b;
        for (let j = i + 1; j < tx.length; j++) { const B = tx[j].b; if (tx[i].s !== tx[j].s && A[0] < B[2] - 2 && B[0] < A[2] - 2 && A[1] < B[3] - 2 && B[1] < A[3] - 2) { hits++; ex = `${tx[i].s} と ${tx[j].s}`; } }
        for (const q of G.input.touchButtons) if (A[0] < q.x + q.r * 0.7 && A[2] > q.x - q.r * 0.7 && A[1] < q.y + q.r * 0.7 && A[3] > q.y - q.r * 0.7) over++;
      }
    }
    ok(hits === 0, `${z}(${x},${y}): 名札どうしが重ならない(${hits}) ${ex}`);
    ok(over === 0 && max <= 15, `${z}(${x},${y}): 操作ボタンに重ならず、大きすぎない(重なり${over}・最大${max.toFixed(0)}px)`);
  }
});
attempt('吹き出し', () => {
  go('alba_town', 12, 9, 4, 0.5); frames(30);
  const p = G.player, w = G.world.entities.find(e => 'bubbleT' in e); w.x = p.x + 6; w.y = p.y + 34;
  const px = p.x, py = p.y; let hid = 0, seen = 0;
  for (const oy of [34, 20, -70]) for (let i = 0; i < 12; i++) {
    w.x = px - 30 + i * 9; w.y = py + oy; w.bubble = 'フェンリードの影を倒したら呪印が上書き'; w.bubbleT = 4; const log = shot(), s = G.R3D.project(p.x, p.y);
    const say = log.filter(o => o.k === 'text' && w.bubble && w.bubble.includes(o.s) && o.s.length > 3); if (!say.length) continue;
    seen++; const k = G.R3D.spriteScale ? G.R3D.spriteScale(p.x, p.y, p) : 1.8, hx = s.x, hy = s.y - 24 * k;
    if (say.some(o => { const b = box(o.ps); return b[0] < hx && b[2] > hx && b[1] < hy + 6 && b[3] > hy - 6; })) hid++;
  }
  ok(hid === 0 && seen > 0, `吹き出しが主人公の顔を隠さない(${hid}/${seen})`);
});

console.log('== 人物の絵 ==');
attempt('人物', () => {
  go('alba_town', 12, 9, 4, 0.5); shot();
  ok(!main.d.C.ops.has('multiply'), '白いふちの出る重ね方(multiply)を使わない');
  // 髪型ごとに、頭の上半分が髪でおおわれ(はげて見えない)、目は髪で隠れない
  const warm = c => { const h = /^#(..)(..)(..)$/.exec(c), r = /rgba?\(([\d.]+), *([\d.]+), *([\d.]+)(?:, *([\d.]+))?/.exec(c); const v = h ? h.slice(1, 4).map(q => parseInt(q, 16)) : r ? r.slice(1, 4).map(Number) : null; return !v || (r && r[4] !== undefined && +r[4] < 0.9) ? null : v; };
  for (const st of [0, 1, 2, 3]) {
    const cv = mkCanvas(), x = cv.getContext('2d');
    G.Sprite.humanoid(x, { x: 100, y: 100, t: 0, facing: Math.PI / 2, body: '#208020', skin: '#ffd0a0', hair: '#2030c0', hairStyle: st, weapon: 'none', noShadow: true });
    const fills = cv.d.log.filter(o => o.k === 'fill' && o.a > 0.9 && !/destination|atop|multiply|lighter/.test(o.op)).map(o => ({ ps: o.ps, v: warm(typeof o.c === 'string' ? o.c : (o.c.stops || [])[0] || '') })).filter(o => o.v);
    const top = (px, py) => { let v = null; for (const f of fills) if (inside(f.ps, px, py)) v = f.v; return !v ? '.' : v[2] > v[0] + 30 ? 'h' : v[0] > 200 && v[2] < v[0] - 40 ? 's' : 'o'; };
    const face = fills.filter(f => f.v[0] > 200 && f.v[2] < f.v[0] - 40).map(f => box(f.ps)).sort((a, b) => (b[2] - b[0]) * (b[3] - b[1]) - (a[2] - a[0]) * (a[3] - a[1]))[0];
    let bald = 0, low = 0, lowHair = 0, cross = 0; const cx = (face[0] + face[2]) / 2, H = face[3] - face[1], W2 = (face[2] - face[0]) / 2;
    for (let a = -0.6; a <= 0.61; a += 0.1) { for (const q of [0.05, 0.1]) if (top(cx + a * W2, face[1] + H * q) === 's') bald++; for (const q of [0.62, 0.7, 0.78]) { low++; if (top(cx + a * 0.6 * W2, face[1] + H * q) === 'h') lowHair++; } }
    const sd = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    for (const f of fills) if (f.v[2] > f.v[0] + 30) for (const g of f.ps) for (let i = 0; i < g.length; i++) for (let k = i + 2; k < g.length; k++) { if (!i && k === g.length - 1) continue; const A = g[i], B = g[(i + 1) % g.length], C2 = g[k], E = g[(k + 1) % g.length]; if (sd(A, B, C2) * sd(A, B, E) < -1e-6 && sd(C2, E, A) * sd(C2, E, B) < -1e-6) cross++; }
    ok(bald < 6 && !cross && lowHair < low * 0.1, `髪型${st}: 頭のてっぺんに地肌が出ず、線が交差せず、顔が隠れない(地肌${bald}・交差${cross}・顔にかかる髪${lowHair}/${low})`);
  }
});
attempt('大蛇', () => {
  go('alba_field', 19, 12, 4, 0.5); const e = G.Enemy.create('orochi', G.player.x, G.player.y - 90); e.aggro = true; e._cutinShown = true; e.trail = []; for (let i = 0; i < 40; i++) e.trail.push({ x: e.x, y: e.y });
  const cv = mkCanvas(); cv.getContext('2d'); e.draw(cv.d.ctx, { x: e.x - 200, y: e.y - 200 });
  const B = box(cv.d.log.filter(o => o.k === 'fill').flatMap(o => o.ps));
  ok(B[2] - B[0] > e.r * 3.6, `立ち止まっていても胴体が見える(幅${Math.round(B[2] - B[0])} / 頭の半径${e.r})`);
});

console.log('== 3Dが使えない時の表示 ==');
attempt('2D表示', () => {
  G.settings.render3d = false; go('alba_town', 12, 3, 4, 0.5); frames(30); const log = shot();
  ok(!G.R3D.active(), '3Dを切ると平面の表示になる');
  const col = (x, y) => { let c = null; for (const o of log) if (o.k === 'fill' && inside(o.ps, x, y)) c = o.c; return c; };
  const base = log.filter(o => o.k === 'fill' && inside(o.ps, 200, 90) && box(o.ps)[2] - box(o.ps)[0] < 60);
  ok(base.length > 0, `地図の外側も端の地形が続く(${col(200, 90)})`);
  G.settings.render3d = true; frames(2);
});

console.log('== 3D表示を取り上げられても、自動で元に戻る ==');
attempt('復帰', () => {
  go('alba_town', 12, 9, 4, 0.5);
  const toast = []; const t0 = G.ui.toast; G.ui.toast = s => { toast.push(s); t0(s); };
  for (let k = 0; k < 3; k++) {
    const cv = glc(), r = cv.g.R; let kept = false; timers = []; r.alive = false; r.buf.length = 0; // 送った頂点も画像も全部消える
    for (const f of cv.on.webglcontextlost || []) f({ target: cv, preventDefault() { kept = true; } });
    frames(5); const tiles = shot().filter(o => o.k === 'fill').length;
    ok(G.R3D.active() ? glc() !== cv : tiles > 100, `${k + 1}回目: 失っている間も景色が見える`);
    for (let i = 0; i < 6; i++) { const q = timers; timers = []; for (const f of q) f(); if (i === 1 && kept && !r.alive) { r.alive = true; for (const f of cv.on.webglcontextrestored || []) f({ target: cv }); } frames(2); }
    const n0 = rec().draws.length; frames(3);
    ok(G.R3D.active() && rec().draws.length > n0 && rec().buf.length > 0, `${k + 1}回目: 立体の景色がまた描かれる`);
  }
  ok(G.settings.render3d === true, '3D表示の設定は変わらない');
  ok(!toast.some(s => /3D|WebGL|簡易/.test(s)), '「3Dが使えない」とは知らせない'); G.ui.toast = t0;
});

console.log(fails ? `\n失敗 ${fails} 件` : '\n見た目のテストは全て成功');
process.exit(fails ? 1 : 0);
