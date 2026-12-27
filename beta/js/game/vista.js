'use strict';
// 題字の裏の、生きた景色: 夜明けの丘で、割れた大環の中から昇る日を前に立つ旅人。
// 遊びの状態には触れない。描く間だけ世界を借り、描き終えたら必ず元へ戻す。
// ここで描くうちに、シェーダ・主人公・草木の支度も済む(始めた時に待たせない)。
G.Vista = (() => {
  const T = 20; // 1m = 20px
  let X = null; // G.gfx(この後で読み込まれる)
  const SUN = -0.47; // 太陽の昇る方。大環はその真ん前に立つ
  // 題字のためだけの丘。東の縁の先で大地が落ち、大環までさえぎる物がない
  const MAP = [
    '..............................',
    '..T.......,,...........F......',
    '......,,......T...F...........',
    '.T..........,.......F.....h...',
    '..........F..........hh..F....',
    '....,,..........F...h......F..',
    '..T........T........F.....FF..',
    '........................FF....',
    '...F..........*.....====......',
    '.........F.......====......F..',
    '...T..........====.....F..hh..',
    '.....,,...=====.....FF...hh...',
    '......=====.......h......F....',
    '======.......F...hh...F.......',
    '..........,.....F.........,...',
    '...T...F........T.....h.......',
    '............F........hh...F...',
    '..T.....,...................F.',
    '.......T.......F.....,........',
    '..............................',
  ];
  const LOOK = {
    a: '#90a04a', b: '#5b7f3a', c: '#c2ab62', dry: 0.66, hgt: 1.0,
    trees: ['oak', 'maple', 'birch', 'oak'], edge: [], gap: 1,
    set: [['ring', 933, -442, 100, 22], ['town', 400, -30, 26], ['aqueduct', 260, -420]],
    far: { drop: 34, wide: 84, forest: 0.32, lake: [430, -190, 230, 120, -36], mount: 300, bias: [-0.5, -1, 0.85], peaks: [[1900, 900, 560, 800]] },
    air: { den: 0.1, mist: -0.3, exp: 0.95, glow: 0.32, sky: [0.62, 0.85, 1.22] }, // もやは薄く、空の上は青く
  };
  // 旅人の立つ所と、カメラの置き方(m)。side: 画面の中心を旅人から横へずらす量 aim: 見る先の高さ
  const cfg = {
    x: 42.6, z: 11.2, face: SUN - 0.1,
    dawn: 0.2205, // 1日の中の時刻。日が出てすぐ(太陽は東北東、高さ6度ほど)
    tall: { yaw: SUN + 0.02, back: 10.4, up: 1.62, side: 0.5, aim: 0.36, fov: 0.62 },
    wide: { yaw: SUN - 0.17, back: 7.8, up: 1.55, side: -2.1, aim: 0.5, fov: 0.5 },
  };
  let world = null; // 借りている間の世界
  let hero = null;
  let t = 0;
  let shown = 0; // 景色の濃さ 0..1
  let last = 0;
  let next = null; // 次に始まりそうな場所(先に取り寄せる)
  let used = false;
  let broken = false; // 描く途中で落ちたら、この回はもう使わない(題字は絵で出す)

  const can = () => !broken && !!((X = G.gfx) && X.ok && X.scene && G.settings.render3d && G.settings.gfx === 'full');
  const make = () => {
    X.zoneLooks.title = LOOK;
    const zone = { name: '', biome: 'grass', recipe: 'title', map: MAP, legend: {}, exits: [], spawns: [], npcs: [], props: [], gather: [] };
    world = {
      zoneId: 'title', zone, grid: MAP.slice(), th: MAP.length, tw: MAP[0].length,
      entities: [], spawnRecs: [], bossActive: null, blockedExit: null, inkT: 0,
    };
    const was = G.player;
    hero = G.Player.create('旅人');
    G.player = was;
    Object.assign(hero, { x: cfg.x * T, y: cfg.z * T, facing: cfg.face, moveX: 1, moveY: 0, vx: 0, vy: 0 });
  };
  // fn の間だけ、世界と主人公と時刻を題字用に差し替える
  const borrow = fn => {
    if (ahead) return ahead.borrow(fn);
    return lend(world, hero, 2, 720 * (1 + cfg.dawn), fn);
  };
  const lend = (world, hero, day, clockT, fn) => {
    const g = G.game, W = G.world.S, keep = { ...W }, p = G.player, stack = g.modeStack, clock = { ...G.time.S };
    Object.assign(W, world);
    G.player = hero;
    if (!ahead) hero.facing = cfg.face; // 土地に着いた時の向き直しに負けない
    g.modeStack = ['play'];
    G.time.S.day = day;
    G.time.S.t = clockT;
    try {
      return fn();
    } finally {
      world.animT = W.animT;
      for (const k in W) if (!(k in keep)) delete W[k];
      Object.assign(W, keep);
      G.player = p;
      g.modeStack = stack;
      Object.assign(G.time.S, clock);
    }
  };
  const pos = [0, 0, 0], target = [0, 0, 0];
  let lifted = 0, dt0 = 1;
  const frame = (w, h) => {
    const c = w > h ? cfg.wide : cfg.tall, W3 = X.world, built = !!W3.surf && !!W3.H, gy = built ? W3.standAt(cfg.x, cfg.z) : 0; // 地形ができるまでは高さが無い
    // ゆっくり弧を描いて回り込み、わずかに上下する
    const a = c.yaw + 0.07 * Math.sin(t * 0.06), sway = Math.sin(t * 0.083) * 0.12;
    // 続きからの行が増える分は、少し引いて低く構える(大環は動かさず、旅人だけが上へ寄る)。景色が出そろってから、ゆっくりと
    lifted += ((w > h ? 0 : api.lift) - lifted) * (shown >= 1 ? Math.min(1, dt0 * 1.6) : 0);
    const fx = Math.cos(a), fz = Math.sin(a), back = c.back + 1.5 * lifted + 0.6 * Math.sin(t * 0.04);
    pos[0] = cfg.x - fx * back - fz * c.side;
    pos[2] = cfg.z - fz * back + fx * c.side;
    pos[1] = Math.max(gy + c.up - 0.3 * lifted + sway, (built ? W3.anyHeight(pos[0], pos[2]) : 0) + 0.5);
    target[0] = pos[0] + fx * 10;
    target[2] = pos[2] + fz * 10;
    target[1] = pos[1] + c.aim - lifted * 0.13;
    X.camera.override = { pos, target, fov: c.fov };
  };

  // ---- 名前を書いている間の先回り ----
  // 新しく始める人が最初に立つ町を、名前を書いている裏で先に作っておく(画面には、題字の静止画が出たまま)。
  // 始めた時に同じ土地ならそのまま使う(scene.js の adopt)。作りかけでも、続きから進む
  let ahead = null;
  const START = { id: 'alba_town', x: 12, y: 14 }; // main.js の newGame と同じ所
  const prepare = on => {
    if (!on) {
      if (ahead) { ahead = null; since = 0; solid = false; X.scene.forget(); } // 「戻る」: 題字の丘を作り直す
      return;
    }
    // 遊んだあとに題字へ戻った時は、扉などの記録が残っているので先回りしない
    if (ahead || !used || Object.keys(G.quests.flags).length) return;
    const zone = G.DATA.zones[START.id], w = Math.max(...zone.map.map(r => r.length)), was = G.player;
    const W0 = {
      zoneId: START.id, zone, grid: zone.map.map(r => r.padEnd(w, ' ')), th: zone.map.length, tw: w,
      entities: [], spawnRecs: [], bossActive: null, blockedExit: null, inkT: 0,
    };
    const p = G.Player.create('旅人');
    G.player = was;
    Object.assign(p, { x: (START.x + 0.5) * 32, y: (START.y + 0.5) * 32 });
    ahead = { done: false, borrow: fn => lend(W0, p, 1, 720 * 0.3, fn) };
    shown = 0; since = 0; solid = false; next = START.id;
    X.scene.forget();
    if (X.actors && X.actors.modelsFor) X.models.need(X.actors.modelsFor(zone));
  };

  // 題字の画面から毎コマ呼ばれる。景色の濃さ(0 = まだ見せられない)を返す
  const draw = (ctx, w, h, dpr) => {
    if (!can()) return 0;
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    if (!used) { used = true; if (G.weather) G.weather.set('clear', true); if (G.fx) G.fx.clear(); }
    if (ahead && ahead.done) { X.scene.hide(); return 0; } // 作り終えたら、描かずに待つ
    t += dt;
    dt0 = shown > 0 ? dt : 1;
    try {
      if (!world) make();
      borrow(() => {
        G.world.S.animT = (G.world.S.animT || 0) + dt;
        if (!ahead) frame(w, h);
        X.scene.draw(ctx, w, h, dpr, { bare: true, budget: 14 });
      });
    } catch (e) {
      broken = true;
      console.error('題字の景色を止めた', e);
    } finally {
      X.camera.override = null;
    }
    if (broken) return (shown = 0);
    if (ahead) { if (!X.scene.busy) ahead.done = true; return 0; }
    const ready = X.ok && settled(now);
    shown = ready ? Math.min(1, shown + dt / 1.4) : 0;
    if (shown >= 1) preload();
    return shown;
  };
  // 草木も人も入った1枚が、本当に画面へ届いたか。届くまでは静止画のまま待つ(先に薄くすると、裏の黒が見える)
  let sync = null, solid = false, since = 0;
  const poll = () => {
    const gl = X && X.gl;
    if (!sync) return;
    if (!gl || X.lost || gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED || performance.now() - since > 6000) {
      if (gl && !X.lost) gl.deleteSync(sync);
      sync = null;
      solid = true;
    } else setTimeout(poll, 16);
  };
  const settled = now => {
    if (X.scene.busy) { since = 0; solid = false; return false; }
    if (solid) return true;
    if (!since) since = now;
    const gl = X.gl;
    if (!sync && (X.missing + X.lack === 0 || now - since > (X.missing ? 3000 : 1200))) {
      if (!gl || !gl.fenceSync) return (solid = true);
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      setTimeout(poll, 16);
    }
    return false;
  };
  // 次に始まる場所の人と物を、景色を見ている間に取り寄せておく
  const preload = () => {
    if (next !== null || !X.actors || !X.actors.modelsFor) return;
    const r = G.save.roster()[0]; // いちばん新しい記録の場所
    next = (r && Object.keys(G.DATA.zones).find(id => G.DATA.zones[id].name === r.zone)) || 'alba_town';
    X.models.need(X.actors.modelsFor(G.DATA.zones[next]));
  };
  // 遊びが始まる(または3Dを切った)。借り物の地形を忘れさせる
  const leave = () => {
    if (!used) return;
    used = false; shown = 0; since = 0; solid = false; lifted = 0; next = null; world = hero = null;
    G.Loading.soon();
    const same = ahead && G.world.zoneId === START.id;
    ahead = null;
    if (X && X.scene && X.scene.forget) same ? X.scene.adopt() : X.scene.forget();
  };
  const api = { draw, leave, can, cfg, prepare, lift: 0, get shown() { return shown; } };
  return api;
})();
