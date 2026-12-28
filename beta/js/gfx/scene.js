'use strict';
// ASTRAVEIL フル3D: 舞台監督。旧 G.R3D と同じ窓口を持ち、レイヤーを順に走らせる。
//
// 1フレーム: カメラ→環境→影→不透明(MSAA)→空→解決→水・半透明→仕上げ→2Dの重ね描き
//
// レイヤーに渡す pass:
//   {name:'shadow'|'opaque'|'transparent', cam:[x,y,z], fwd, hfov, viewProj, visible(x,y,z,r), q(品質), time, dt}
//   shadow では gl_Position = uShadowVP * world、それ以外は uViewProj * world(どちらもUBOにある)。
// 2Dで描かれている物を3Dで引き受けるとき: レイヤーに claims(e) を書くか、G.gfx.scene.claim(e => bool) を登録する。
//   true を返した物は2Dに出ない。
//
// 重い仕込みは2つの行列に分けて少しずつ進める。
//   1) 支度(warm): 共通テクスチャ・シェーダの仕上げ・各レイヤーの init。題字の裏で進め、間に合わなければ幕の裏で続ける
//   2) ゾーン作り(job): 地形マップと各レイヤーの prebuild / build。幕(黒)の裏で進める。幕の間 busy は true
(() => {
  const X = G.gfx,
    { m4 } = X,
    T = 20; // 1m = 20px
  let canvas = null,
    inited = false,
    W = 0,
    H = 0,
    zoneKey = null,
    forced = true,
    lastT = 0,
    lostT = 0,
    crash = 0, // 続けて失敗したコマの数
    failed = null;
  let shadow = null,
    msTarget = null,
    res = null,
    copyD = null,
    copyC = null,
    shSize = 0;
  const SV = m4.create(),
    SP = m4.create(),
    SVP = m4.create();
  const claims = [];
  // 品質の段。上から順に軽くなる。設定「高・中・低」は始まる段が違うだけで、stepDown() はどこからでも最後の段まで下りられる
  //  [最大画素数, 解像度の倍率, MSAA, 影の大きさ, 影の半径m, 草, 遠い草, 木, 水の映り込み, 光の筋, 発光のにじみ, 輪郭の強調, level]
  const LADDER = [
    [1.65e6, 2.0, 4, 2048, 30, 1.0, 1.0, 1.0, 1, 1, 1, 0.22, 2], // 0 高
    [1.4e6, 1.85, 4, 2048, 28, 0.86, 0.95, 0.94, 1, 1, 1, 0.22, 2],
    [1.22e6, 1.7, 4, 1536, 27, 0.74, 0.9, 0.89, 1, 1, 1, 0.22, 2],
    [1.08e6, 1.6, 4, 1536, 26, 0.65, 0.85, 0.85, 1, 1, 1, 0.22, 1], // 3 中
    [0.9e6, 1.45, 4, 1536, 24, 0.55, 0.78, 0.78, 1, 0, 1, 0.24, 1],
    [0.76e6, 1.32, 2, 1024, 23, 0.46, 0.7, 0.7, 0, 0, 1, 0.26, 1],
    // ここから下は、解像度を 45万画素より下げない(ぼやけと点々が目立つため)。草と遠くの木、影の順に手放す
    [0.62e6, 1.3, 2, 1024, 22, 0.36, 0.58, 0.6, 0, 0, 1, 0.12, 0], // 6 低
    [0.57e6, 1.25, 2, 1024, 20, 0.26, 0.46, 0.52, 0, 0, 1, 0.12, 0],
    [0.53e6, 1.22, 2, 768, 18, 0.17, 0.34, 0.44, 0, 0, 0, 0.12, 0],
    [0.5e6, 1.19, 2, 768, 16, 0.1, 0.22, 0.36, 0, 0, 0, 0.12, 0],
    [0.47e6, 1.17, 2, 512, 14, 0.05, 0.12, 0.29, 0, 0, 0, 0.12, 0],
    [0.45e6, 1.15, 2, 0, 14, 0.0, 0.06, 0.23, 0, 0, 0, 0.12, 0],
  ];
  const START = { low: 6, medium: 3, high: 0 }; // auto は無し
  const Q = {
    level: 2,
    scale: 2,
    maxPix: 1.65e6,
    shadow: 2048,
    shadowR: 30,
    grass: 1,
    grassFar: 1,
    msaa: 4,
    bloom: true,
    shafts: true,
    sharpen: 0.22,
    ssr: true,
    tree: 1,
    trim: 1, // 混み具合に合わせた、細かい形を使う距離の倍率(govern)
    reach: 1, // tree × trim
    step: 0, // 設定の段から何段下りたか
    rung: 0, // 上の表の何段目か
    from: null,
  };

  // ---- 視錐台 ----
  const mkPass = name => {
    const pl = new Float32Array(24);
    return {
      name,
      cam: X.camera.pos,
      fwd: X.camera.fwd,
      hfov: 1,
      viewProj: null,
      q: Q,
      time: 0,
      dt: 0,
      planes: pl,
      setPlanes(m) {
        const s = [
          [0, 1],
          [0, -1],
          [1, 1],
          [1, -1],
          [2, 1],
          [2, -1],
        ];
        for (let i = 0; i < 6; i++) {
          const r = s[i][0],
            g = s[i][1];
          const a = m[3] + g * m[r],
            b = m[7] + g * m[4 + r],
            c = m[11] + g * m[8 + r],
            d = m[15] + g * m[12 + r],
            l = 1 / Math.hypot(a, b, c);
          pl[i * 4] = a * l;
          pl[i * 4 + 1] = b * l;
          pl[i * 4 + 2] = c * l;
          pl[i * 4 + 3] = d * l;
        }
      },
      visible(x, y, z, r) {
        for (let i = 0; i < 24; i += 4) if (pl[i] * x + pl[i + 1] * y + pl[i + 2] * z + pl[i + 3] < -r) return false;
        return true;
      },
    };
  };
  const pShadow = mkPass('shadow'),
    pOpaque = mkPass('opaque'),
    pTrans = mkPass('transparent');

  // ---- 品質 ----
  X.quality = Q; // 読むだけ: rung(0=最高) level(2高 1中 0低) shadow など
  // 草木の量は、見えている間に急に変えない(毎秒2割ずつ寄せる)
  const ease = (now, want, k) => (k >= 1 ? want : now + clamp(want - now, -0.2 * k, 0.2 * k));
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  // dt: 前のコマからの秒。省くと、その場で切り替える(幕の裏)
  const applyQuality = dt => {
    const s = G.settings,
      k = dt === undefined ? 1 : dt,
      wide = window.innerWidth > window.innerHeight;
    if (Q.from !== s.quality) {
      // 設定が変わったら、その段から始め直す
      Q.from = s.quality;
      Q.step = 0;
    }
    // 自動の時の段は pace.js が決める。手で選んだ時は、その段を守る
    const first = START[s.quality] === undefined ? X.pace.rung : START[s.quality],
      r = LADDER[(Q.rung = Math.min(LADDER.length - 1, first + Q.step))];
    Q.maxPix = r[0];
    Q.scale = Math.min(window.devicePixelRatio || 1, r[1]);
    // 重ね描きの数(MSAA)が変わると、GPU は全部のシェーダを仕上げ直して数秒止まる。電話ではどの段でも2のまま動かさない
    Q.msaa = X.phone ? 2 : r[2];
    Q.shadow = s.shadows === false ? 0 : X.phone ? Math.min(r[3], 1600) : r[3];
    Q.shadowR = r[4];
    // 横長では葉が画面上で小さいので、本数を減らして幅で補う
    Q.grass = ease(Q.grass, r[5] * (wide ? 0.62 : 1), k);
    Q.grassFar = ease(Q.grassFar, r[6], k);
    Q.tree = ease(Q.tree, r[7] * (wide ? 0.68 : 1), k); // 横長では1m が縦長の半分ほどの点で写るので、細かい形は近くだけで足りる
    Q.ssr = !!r[8];
    Q.shafts = !!r[9] && s.shadows !== false;
    Q.bloom = !!r[10] && s.bloom !== false;
    Q.sharpen = r[11];
    Q.level = r[12];
    Q.reach = Q.tree * Q.trim;
    X.stats.step = Q.rung;
  };
  // 1コマの三角形と命令の数を、電話の持ち分に収める。人の多い街を見渡した時などに超えたら、細かい形を使う距離を少しずつ縮め、
  // 余裕ができたらゆっくり戻す
  const PART = [209000, 118]; // 上限(23万・130)まで、人が急に増えた時の余裕を残す
  let seen = 0, climb = 0; // 前のコマの混み具合と、その上がり方(ならした値)
  const govern = hid => {
    const now = Math.max(X.stats.tris / PART[0], X.stats.calls / PART[1]);
    climb = hid ? 0 : climb * 0.8 + Math.max(-0.03, Math.min(0.03, now - seen)) * 0.2; // 場面が切り替わった時の段差は数えない
    seen = now;
    const over = now + Math.max(0, climb) * 8; // 見回して混んでいく途中なら、8コマ先を見て早めに縮める(立ち止まっていれば、いまの値そのもの)
    if (over > 1 && hid) { // 幕の裏では一息に合わせる
      Q.trim = Math.max(0.5, Q.trim / Math.min(1.25, over + 0.03));
      Q.reach = Q.tree * Q.trim;
    } else if (over > 1) Q.trim = Math.max(0.5, Q.trim * (1 - Math.min(0.1, 0.01 + (over - 1) * 0.5)));
    else if (over < 0.88) Q.trim = Math.min(1, Q.trim + 0.003);
  };

  let colorFmt = null; // この端末で使えた色の形
  const buildTargets = (w, h) => {
    for (const t of [msTarget, res, copyD, copyC]) if (t) t.dispose();
    msTarget = res = copyD = copyC = null;
    // 1画素4バイトの浮動小数(r11g11b10f)で足りる。端末が受け付けなければ、次の形を試す
    let fmt = colorFmt || (X.caps.floatRT ? 'r11g11b10f' : X.caps.half ? 'rgba16f' : 'rgba8');
    for (;;) {
      res = X.target(w, h, { format: fmt, depth: 'tex' });
      if (res.ok || fmt === 'rgba8') break;
      res.dispose();
      fmt = fmt === 'r11g11b10f' ? 'rgba16f' : 'rgba8';
    }
    colorFmt = fmt;
    scene.msaa = Math.min(Q.msaa, X.caps.samples);
    if (scene.msaa > 1) {
      msTarget = X.target(w, h, { format: fmt, samples: scene.msaa });
      if (!msTarget.ok) {
        msTarget.dispose();
        msTarget = null;
        scene.msaa = 0;
      }
    }
    copyD = X.target(w, h, { format: null, depth: 'tex' });
    copyC = X.target(Math.max(1, w >> 1), Math.max(1, h >> 1), { format: fmt });
    if (!res.ok) throw new Error('gfx: 描画先を作れない ' + res.status);
    scene.copyTex = copyC.tex;
    scene.colorTex = res.tex;
    scene.depthTex = copyD.depthTex;
    X.post.comp(scene.msaa > 1);
    X.post.resize(w, h);
    W = w;
    H = h;
  };
  const buildShadow = n => {
    if (shadow) shadow.dispose();
    shadow = X.target(Math.max(n, 4), Math.max(n, 4), { format: null, depth: 'tex16', compare: true }); // 奥行き220mを16ビットで: 1目盛り 3.4mm
    shSize = n;
  };

  // ---- レイヤーの見張り: 例外を出したものだけを止める ----
  const layerFail = (L, where, e) => {
    L.off = true;
    L.fails = (L.fails || 0) + 1;
    X.stats.errors++;
    console.error(`gfx: レイヤー ${L.name} を止めた(${where})`, e);
    if (X.gl) {
      const gl = X.gl;
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(true);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.DEPTH_TEST);
      gl.bindVertexArray(null);
    }
    X.resetState();
    if (curTarget) curTarget.bind(); // 途中で描画先を変えたまま落ちた場合に戻す
  };
  let curTarget = null;
  const call = (L, k, a) => {
    if (L.off || !L[k]) return;
    try {
      L[k](a);
    } catch (e) {
      layerFail(L, k, e);
    }
  };
  const initLayer = (X.initLayer = L => {
    L.off = false;
    L.up = false;
    try {
      if (L.init) L.init();
      L.up = true;
    } catch (e) {
      layerFail(L, 'init', e);
    }
  });
  // build / prebuild は普通の関数でも、yield で休める function* でもよい
  X.steps = {}; // 仕込みにかかった時間(ミリ秒。待ち時間も含む)。計測用
  function* layerSteps(L, k, zone) {
    if (L.off || !L[k]) return;
    const t0 = performance.now();
    try {
      const r = L[k](zone);
      if (r && typeof r.next === 'function') yield* r;
    } catch (e) {
      layerFail(L, k, e);
    }
    X.steps[L.name + '.' + k] = Math.round(performance.now() - t0);
    yield null;
  }

  // ---- 小分けの仕事 ----
  // yield した値がプログラムなら、そのコンパイルが裏で済むまで次へ進まない。'wait' なら次のコマまで待つ
  let warm = null, // 支度の進み具合(null=済み)
    job = null, // ゾーン作りの進み具合
    held = null; // 待っているプログラム
  // 進み具合(0..1): 支度と地形は、前に数えた歩数に対する割合。人物は、頼んだ数のうち済んだ数
  let gone = 0,
    warmN = 90,
    jobN = 160;
  // シェーダは、並んだ列の長さがいちばん長かった時からどれだけ減ったか。戻ることの無いよう、いちばん進んだ値を返す
  const part = { warm: 0, job: 0, line: 0, far: 0 };
  const progress = () => {
    const w = warm ? Math.min(1, gone / warmN) : 1;
    const j = warm ? 0 : job ? Math.min(1, gone / jobN) : zoneKey ? 1 : 0;
    const m = X.actors && X.actors.share ? X.actors.share() : 1;
    const n = X.waiting;
    part.line = Math.max(part.line, n);
    const s = part.line ? 1 - n / part.line : 1;
    const v = part.warm
      ? w * 0.25 + j * 0.2 + s * 0.4 + (w < 1 || j < 0.5 ? 0 : m * 0.15)
      : j * 0.45 + s * 0.2 + (j < 0.5 ? 0 : m * 0.35);
    return (part.far = Math.max(part.far, v));
  };
  const advance = (gen, ms) => {
    const t0 = performance.now();
    for (;;) {
      if (held) {
        if (!held.bad && !held.linked && ms < 1e6) return false;
        held = null;
      }
      X.resetState();
      const r = gen.next();
      gone++;
      if (r.done) return true;
      if (r.value && r.value.name) held = X.ask(r.value, true);
      else if (r.value === 'wait' && ms < 1e6) return false;
      if (X.soft && X.quiet && ms < 1e6) return false;
      if (performance.now() - t0 >= ms) return false;
    }
  };
  function* warmSteps() {
    // 初期化とコンテキスト復帰の両方が通る唯一の道
    X.createShared();
    msTarget = res = copyD = copyC = shadow = null;
    colorFmt = null;
    W = H = shSize = 0;
    zoneKey = null;
    job = null;
    if (X.models) X.models.restore();
    yield null;
    // 焼き物のシェーダを先に渡しておき、訳してもらっている間に各レイヤーの支度を進める
    const bake = X.bakeSteps();
    const first = bake.next().value;
    X.hold = true;
    X.wide = X.WIDE;
    for (const p of X.programs) X.ask(p);
    X.pump(X.WIDE);
    applyQuality();
    X.post.init(Math.min(Q.msaa, X.caps.samples) > 1);
    yield null;
    for (const L of X.layers.slice()) {
      initLayer(L);
      X.pump(X.WIDE);
      yield null;
    }
    if (X.stage && X.stage.programs) X.stage.programs();
    for (const n of FIRST) for (const p of X.programs) if (p.name === n && !p.idle) X.ask(p);
    X.hold = false;
    yield first;
    yield* bake;
    X.wide = X.WIDE * 2; // 先に要る焼き物が済んだら、あとは広く並べる(世界の材料はどれも要るので、分け合っても遅れない)
    for (const L of X.layers.slice()) yield* layerSteps(L, 'prime');
    X.gl.enable(X.gl.DEPTH_TEST);
  }
  // 最初の村に要るシェーダ。題字の裏で、この順に訳しておく(載せ忘れても遅くなるだけで、壊れはしない)
  const FIRST =
    'bake-props bake-tile country-h country-m grass-map terrain model props sky composite country water plant-solid plant-leaf grass landmark rock model-shadow props-depth plant-depth landmark-depth terrain-depth rock-depth plant-bake impostor bake-n3 cloud-pano flower blob bloom-down bloom-up'.split(
      ' '
    );
  const runWarm = ms => {
    if (!warm || X.lost) return !warm;
    if (advance(warm, ms)) {
      warm = null;
      warmN = gone;
      X.stats.warmMs = Math.round(performance.now() - warmT0);
    }
    return !warm;
  };
  let warmT0 = 0;
  const startWarm = () => {
    warm = warmSteps();
    held = null;
    gone = 0;
    part.warm = 1;
    part.line = part.far = 0;
    warmT0 = performance.now();
    advance(warm, 0); // 最初の一歩(共通資源)だけはすぐ作る
  };

  const zoneKeyNow = () => {
    const w = G.world,
      z = w.zone;
    return (
      w.zoneId +
      '|' +
      (z.gateFlag ? !!G.quests.flags[z.gateFlag] : 0) +
      '|' +
      (w.S.grid.some && z.map.join('').includes('M') && G.time.isFullMoon() && G.time.isNight() ? 1 : 0)
    );
  };
  function* zoneSteps(z) {
    const t0 = performance.now();
    // 取り寄せに時間のかかるもの(人物のデータなど)を先に頼んでおく
    for (const L of X.layers) {
      if (L.off && (L.fails || 0) < 3) {
        if (L.up) L.off = false;
        else initLayer(L);
      }
      call(L, 'enter', z);
    }
    X.lamps.length = 0;
    X.env.build(z);
    yield null;
    yield* X.world.steps(z);
    X.steps.world = Math.round(performance.now() - t0);
    yield null;
    for (const L of X.layers) yield* layerSteps(L, 'prebuild', z);
    for (const L of X.layers) yield* layerSteps(L, 'build', z);
    X.stats.buildMs = Math.round(performance.now() - t0);
    X.gl.bindVertexArray(null);
    X.resetState();
  }

  // ---- 幕(仕込みの間かける黒)。場所の名と進み具合は loading.js が上に描く ----
  let veil = 0, // 濃さ 0..1
    veilT = 0, // かけ始めてからの秒
    veilMax = 0;
  let stale = 0; // 作り直しを待っている秒
  let staleCover = 0; // うち、知らせの幕が出てからの秒
  const drawVeil = (ctx, w, h, dpr) => {
    if (veil <= 0) return;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(4,6,10,${veil})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  };
  // 名札などの前に、まだ人物の用意が要るか(要るなら幕を上げない)。待つのは veilMax 秒まで
  const pending = () => {
    if (veilT > veilMax) return false;
    for (const L of X.layers) if (!L.off && L.pending && L.pending()) return true;
    return false;
  };

  // ---- 幕の裏の試し描き ----
  // 初めての描画はシェーダの最後の仕上げで引っかかるので、幕の裏で済ませる。ついでに重さを測り、段を決める
  // 要るシェーダがそろうまで、そろった物から描いていく。初めて描く時の引っかかりは1コマ 25ms ほどずつに分ける
  let gateN = 0,
    gateT = 0;
  let gateP = null;
  let mustWas = 0, // 前の試し描きで、無くてはならない物がいくつ欠けていたか
    back = 0; // そのために後回しにした物の数
  // 遊んでいる間に初めて描く物は、間を空けて1つずつ
  let gateF = 0;
  const slowGate = () => {
    if (X.stats.frames - gateF < 10) return false;
    gateF = X.stats.frames;
    return true;
  };
  const NEAR = /^(plant-leaf|grass)$/; // 足もとの草木。訳し終わっていれば、待つ時間を使い切っていても幕の裏で仕上げる
  let near = 0; // 仕上げを後回しにした草木の数
  const gate = p => {
    const veg = NEAR.test(p.name);
    if ((mustWas || (!X.soft && !veg && overdue())) && !X.CORE.test(p.name)) {
      back++; // 世界に見える物から仕上げる。待つ時間を使い切ったら、ほかは幕が上がってから1つずつ
      if (veg) near++;
      return false;
    }
    if (X.soft) return !gateN++; // 題字の間は1コマに1つだけ。次のコマまでの間は X.calm が空ける
    const now = performance.now();
    if (gateN++) {
      X.gl.getError(); // ここまでの描画が GPU に受け取られるのを待って、かかった時間を知る
      if (gateP) gateP.cost = Math.round(performance.now() - gateP.cost);
      gateP = null;
      if (performance.now() - gateT > 25) {
        if (veg) near++;
        return false;
      }
    } else gateT = now;
    gateP = p;
    p.cost = performance.now();
    return true;
  };
  // 幕を下ろしてからこれだけ(ms)待っても全部はそろわない時、世界に見える物だけで始める
  const PATIENCE = 4000,
    PATIENCE_NEXT = 2000;
  // 試し描きは隅の小さな所だけに描く。シェーダの仕上げは広さによらないので、塗る手間だけが減る
  let tiny = false;
  const area = n => (tiny ? Math.max(1, n >> 3) : n);
  let downT = 0, // 幕を下ろした時刻
    early = false; // そろう前に始めたか
  const overdue = () => performance.now() - downT > (scene.met ? PATIENCE_NEXT : PATIENCE);
  function* firstLook(w, h) {
    const t0 = performance.now();
    early = false;
    X.gate = gate;
    mustWas = 1;
    let done = 0; // 要る物がそろった時刻
    try {
      for (let had = -1; performance.now() - t0 < 40000; ) {
        const n = X.programs.reduce((s, p) => s + (p.ready ? 1 : 0), 0);
        const go = n !== had || gateN > 1 || (back && !mustWas);
        if (go) {
          had = n;
          gateN = back = near = 0;
          tiny = true;
          render3D(w, h, 0.016);
          tiny = false;
          mustWas = X.must;
        }
        if (pending()) {
          yield 'wait';
          continue;
        }
        if (!X.missing) {
          // あとからでもよい物も、すぐそろう分は待つ(2回目からの起動では、ここで全部そろう)
          if (!done) done = performance.now();
          if (!X.lack || performance.now() - done > 350) break;
        } else if (!X.must && !near && !X.soft && overdue()) {
          early = true;
          break;
        }
        yield 'wait';
      }
    } finally {
      tiny = false;
      X.gate = slowGate;
      shK = shLack ? 0 : 1;
      X.stats.lookMs = Math.round(performance.now() - t0);
    }
  }
  let tune = null,
    adopted = false, // 先に作っておいた土地で始める
    ahead = false,
    tickAt = -1e9;
  function* tuneSteps(w, h) {
    let tick = 0;
    if (performance.now() - tickAt > 600000) { // 遊んでいる間の変化は beat.js が見ている
      // 何もしない時の呼び出しを、半秒ほど数える(60, 80, 90, 120Hz と、省電力の 30)
      const a = [];
      for (let i = 0; i < 4; i++) yield 'wait'; // 重い仕事のすぐあとは、拍に乗っていない
      while (a.length < 25 && (a.length < 13 || a[a.length - 1] - a[0] < 400)) {
        a.push(X.callT || performance.now());
        yield 'wait';
      }
      tick = X.pace.tick(a);
      tickAt = performance.now();
    }
    yield* firstLook(w, h);
    // 欠けた絵や、シェーダの仕上げがまだ続いている最中に重さを測っても役に立たない。段は遊びながら決まる
    if (early || (ahead && !scene.met)) return;
    const gl = X.gl,
      px = new Uint8Array(4);
    let js = 0;
    // 2コマ続けて描いて平均を取る(待ち合わせそのものの時間を薄める)
    const shot = n => {
      const t = performance.now();
      for (let i = 0; i < n; i++) render3D(w, h, 0.016);
      js = (performance.now() - t) / n;
      govern(true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // GPU が終えるまで待つ
      return (performance.now() - t) / n;
    };
    for (let i = 0; i < 3; i++) {
      shot(1);
      yield 'wait';
      let ms = 1e9,
        own = 0;
      for (let j = 0; j < 2; j++) {
        const v = shot(2);
        if (v < ms) {
          ms = v;
          own = js;
        }
        yield 'wait';
        if (X.pace.fits(ms, tick, own)) break; // 今の段でよいと分かれば、もう一度は測らない
      }
      X.stats.tuneMs = Math.round(ms * 10) / 10;
      X.stats.tuneJs = Math.round(own * 10) / 10;
      const moved = X.pace.tune(ms, tick, own);
      applyQuality();
      if (!moved) break;
    }
  }

  // ---- 影の行列(注視の少し先を中心に、テクセル単位で吸着) ----
  const setShadow = sdt => {
    const c = X.camera,
      k = X.env.keyDir,
      R = Q.shadowR,
      p = G.player,
      F = X.frame,
      hx = p.x / T,
      hz = p.y / T;
    const fl = Math.hypot(c.fwd[0], c.fwd[2]) || 1,
      ah = R * 0.52;
    const o = c.override ? c.pos : null,
      bx = o ? o[0] : hx,
      bz = o ? o[2] : hz;
    let cx = bx + (c.fwd[0] / fl) * ah,
      cz = bz + (c.fwd[2] / fl) * ah,
      cy = X.world.anyHeight(cx, cz) * 0.5 + X.world.anyHeight(bx, bz) * 0.5;
    const eye = [cx + k[0] * 110, cy + k[1] * 110, cz + k[2] * 110],
      up = Math.abs(k[1]) > 0.97 ? [0, 0, 1] : [0, 1, 0];
    m4.lookAt(SV, eye, [cx, cy, cz], up);
    m4.ortho(SP, -R, R, -R, R, 10, 230);
    m4.mul(SVP, SP, SV);
    const n = Math.max(shSize, 4),
      sx = (SVP[12] * n) / 2,
      sy = (SVP[13] * n) / 2;
    SP[12] += ((Math.round(sx) - sx) * 2) / n;
    SP[13] += ((Math.round(sy) - sy) * 2) / n;
    m4.mul(SVP, SP, SV);
    F.set('uShadowVP', SVP);
    F.set4('uShadowP', 1 / n, (2 * R) / n, R * 0.74, R * 0.96);
    F.set4('uShadowC', cx, cy, cz, 0);
    shK = shLack ? 0 : Math.min(1, shK + sdt * 1.2);
    if (!Q.shadow) F.data[F.off.uKeyCol + 3] = 0;
    else F.data[F.off.uKeyCol + 3] *= shK;
  };

  X.lamps = []; // {x,y,z,rad,r,g,b,(on)}: 置いた人が足す。近い4つが使われる
  const pick = [];
  const foeAt = [0, 0, 0];
  let foeK = 0;
  let foeR = 1;
  const trod = []; // 草を踏んでいる物(近い順に7つまで)
  const GLIM = { x: 0, y: 0, z: 0, rad: 5.6, r: 0.62, g: 0.68, b: 0.86, _d: 0, _k: 0 };
  const setLocal = () => {
    const F = X.frame,
      p = G.player,
      hx = p.x / T,
      hz = p.y / T,
      W3 = X.world;
    let n = 0;
    const hy = (X.camera.heroY = W3.standAt(hx, hz));
    // 主の登場・最期の間は、主人公の代わりにその主役の手前をあける(岩も碑も水晶も)
    const star = X.camera.star;
    if (star) {
      const c = X.camera.pos;
      const l = Math.hypot(c[0] - star.x, c[2] - star.z) || 1;
      const k = Math.min(star.r + 0.5, l * 0.5) / l;
      F.set4('uHero', star.x + (c[0] - star.x) * k, star.y, star.z + (c[2] - star.z) * k, Math.max(0.85, Math.min(2.2, star.h * 0.5)));
    } else F.set4('uHero', hx, hy, hz, X.camera.override ? 0 : 0.85);
    F.set4('uCut', X.camera.override ? 0 : X.camera.cut || 0, star ? star.r + 1.6 : 1.3, Math.tan(X.camera.hfov / 2) * 1.05, star ? 1 : 0);
    // 戦っている主(登場・最期の場面ではその主役)との間の枝葉も退ける
    const sc = G.Boss && G.Boss.scene;
    const boss = sc ? sc.e : X.camera.onBoss ? G.world.bossActive : null;
    const br = boss && !X.camera.override ? X.actors.get(boss) || (sc ? X.actors.corpses.find(c => c.e === boss) : null) : null; // 倒れたあとの体も
    foeK += ((br && (sc || !boss.dead) && Math.hypot(br.x - hx, br.z - hz) < 24 ? 1 : 0) - foeK) * 0.08;
    if (br) {
      foeAt[0] = br.x;
      foeAt[1] = br.ground + br.hover + br.height * 0.55;
      foeAt[2] = br.z;
      foeR = Math.min(2.6, 0.7 + br.height * 0.32);
    }
    // 主がいなければ、狙っているふつうの敵との間を空ける(camera.js)
    const few = br || X.camera.override ? null : X.camera.foe;
    const fr = few && X.actors.get(few);
    if (fr && fr.I && foeK < 0.03) F.set4('uFoe', fr.I.pos[0], fr.ground + Math.min(fr.hover + fr.height * 0.55, 2.2), fr.I.pos[2], Math.min(1.5, 0.55 + fr.radius * 0.6) * X.camera.foeK);
    else F.set4('uFoe', foeAt[0], foeAt[1], foeAt[2], foeK > 0.03 ? foeR * foeK : 0);
    // 草を分ける所。敵のまわりは広く低く踏み倒して、小さな魔物も足もとまで見えるようにする。
    // 半径 0.9m 未満は「足が草を押す」だけ、それより大きいと「踏み倒した空き地」(grass.js)
    const cp = X.camera.pos;
    const fight = X.camera.fight || 0;
    F.set4('uPush', hx, hy, hz, 0.78 + 0.5 * fight, n++);
    if (sc && br) { // 場面の間は、カメラの足もとの草が主の足もとを隠さない
      const gx = br.x + (cp[0] - br.x) * 0.62;
      const gz = br.z + (cp[2] - br.z) * 0.62;
      F.set4('uPush', gx, W3.standAt(gx, gz), gz, 2.4, n++);
    }
    trod.length = 0;
    for (const e of G.world.entities) {
      if (e.dead || e.flying || !(e.kind === 'enemy' || e.kind === 'npc' || e.kind === 'ally' || e.kind === 'fake' || e.kind === 'folk' || e.kind === 'pet')) continue;
      const dx = e.x / T - hx;
      const dz = e.y / T - hz;
      const d = dx * dx + dz * dz;
      if (d > 324) continue;
      let i = trod.length;
      if (i >= 6) {
        if (d >= trod[5]._pushD) continue;
        i = 5;
      }
      e._pushD = d;
      for (; i > 0 && trod[i - 1]._pushD > d; i--) trod[i] = trod[i - 1];
      trod[i] = e;
    }
    for (const e of trod) {
      let x = e.x / T;
      let z = e.y / T;
      let r = Math.max(0.6, ((e.r || 10) / T) * 1.7);
      if (e.kind === 'enemy') {
        // カメラ側の草が体を隠すので、空き地を少し手前へ寄せる
        const l = Math.hypot(cp[0] - x, cp[2] - z) || 1;
        r = e === boss && br ? Math.min(3.4, br.radius * 0.8) : 1.12 + ((e.r || 10) / T) * 0.6;
        x += ((cp[0] - x) / l) * 0.38;
        z += ((cp[2] - z) / l) * 0.38;
      }
      F.set4('uPush', x, W3.standAt(x, z), z, r, n++);
    }
    for (; n < 8; n++) F.set4('uPush', 0, 0, 0, 0, n);
    pick.length = 0;
    const on = X.env.lampOn;
    for (const l of X.lamps) {
      if (l.baked) continue; // lamplight.js が絵に焼いた分
      const k = l.on ? l.on() : on;
      if (k <= 0.01) continue;
      l._d = Math.hypot(l.x - hx, l.z - hz) - (l.rad || 6) * 0.5;
      l._k = k;
      if (l._d < 40) pick.push(l);
    }
    pick.sort((a, b) => a._d - b._d);
    // 夜は、主人公の肩ごしに淡い光を添える。闇に溶けず、足もとの草も少し見える
    const dim = Math.max(0, Math.min(1, (X.env.night - 0.45) * 2.2)) * (X.env.closed ? 0.6 : 1);
    if (dim > 0.01 && !X.camera.override) {
      const f = X.camera.fwd;
      const l = Math.hypot(f[0], f[2]) || 1;
      GLIM.x = hx - (f[0] / l) * 1.5 + (f[2] / l) * 0.7;
      GLIM.y = hy + 2.5;
      GLIM.z = hz - (f[2] / l) * 1.5 - (f[0] / l) * 0.7;
      GLIM._d = 0;
      GLIM._k = dim;
      pick.splice(Math.min(3, pick.length), 0, GLIM);
    }
    for (let i = 0; i < 4; i++) {
      const l = pick[i];
      if (l) {
        const f = 1 - Math.max(0, Math.min(1, (l._d - 26) / 14));
        F.set4('uLampP', l.x, l.y, l.z, l.rad || 7, i);
        F.set4('uLampC', l.r * l._k * f, l.g * l._k * f, l.b * l._k * f, 0, i);
      } else {
        F.set4('uLampP', 0, 0, 0, 0, i);
        F.set4('uLampC', 0, 0, 0, 0, i);
      }
    }
  };
  const bindGlobals = () => {
    const gl = X.gl,
      S = X.shared,
      U = X.GLOBAL_TEX,
      b = (u, t) => {
        if (t) {
          gl.activeTexture(gl.TEXTURE0 + u);
          gl.bindTexture(t.target, t.h);
        }
      };
    b(U.uNoise, S.noise);
    b(U.uHeightMap, S.heightMap);
    b(U.uMatMap, S.matMap);
    b(U.uMatMap2, S.matMap2);
    b(U.uDetail, S.detail);
    b(U.uSkyMap, S.skyMap);
    b(U.uLampMap, S.lampMap);
    gl.activeTexture(gl.TEXTURE0);
  };
  const bindShadowTex = on => {
    const gl = X.gl;
    gl.activeTexture(gl.TEXTURE0 + X.GLOBAL_TEX.uShadowMap);
    gl.bindTexture(gl.TEXTURE_2D, on ? shadow.depthTex.h : null);
    gl.activeTexture(gl.TEXTURE0);
  };
  const bindDepthTex = on => {
    const gl = X.gl;
    gl.activeTexture(gl.TEXTURE0 + X.GLOBAL_TEX.uSceneDepth);
    gl.bindTexture(gl.TEXTURE_2D, on ? copyD.depthTex.h : null);
    gl.activeTexture(gl.TEXTURE0);
  };

  // 描画先の大きさを画面と品質に合わせる
  const fit = (w, h) => {
    let sc = Q.scale;
    const px = w * h * sc * sc;
    if (px > Q.maxPix) sc *= Math.sqrt(Q.maxPix / px);
    const gw = Math.max(2, Math.floor(w * sc)),
      gh = Math.max(2, Math.floor(h * sc));
    if (canvas.width !== gw || canvas.height !== gh) {
      canvas.width = gw;
      canvas.height = gh;
    }
    if (canvas._w !== w || canvas._h !== h) {
      canvas._w = w;
      canvas._h = h;
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
    }
    const wantMs = Math.min(Q.msaa, X.caps.samples);
    if (W !== gw || H !== gh || scene.msaaWant !== wantMs) {
      scene.msaaWant = wantMs;
      buildTargets(gw, gh);
    }
    if (shSize !== Q.shadow || !shadow) buildShadow(Q.shadow);
  };
  const DROP = [0x8ce0, 0x8d00], // COLOR_ATTACHMENT0, DEPTH_ATTACHMENT
    DROP_D = [0x8d00];
  const layerOf = n => X.layers.find(l => l.name === n);
  // 影を描くシェーダがそろうまでは影なしで始め、そろったら薄くにじませて出す
  let shK = 1,
    shLack = false;
  const render3D = (w, h, dt) => {
    X.passes = true;
    X.missing = X.lack = X.must = X.dark = 0;
    X.stats.frames = (X.stats.frames || 0) + 1;
    try {
      renderPasses(w, h, dt);
      if (veil <= 0) govern();
    } finally {
      X.passes = X.skip = false;
    }
  };
  const renderPasses = (w, h, dt) => {
    const gl = X.gl,
      now = performance.now();
    fit(w, h);
    const gw = W,
      gh = H;
    X.stats.tris = 0;
    X.stats.calls = 0;
    X.camera.update(dt, w, h);
    if (G.Boss) dt *= G.Boss.tempo; // 主が倒れた直後だけ、カメラのほかはゆっくり動く
    X.env.update(dt);
    setShadow(dt);
    setLocal();
    const F = X.frame,
      C = X.camera;
    F.set('uView', C.view);
    F.set('uProj', C.proj);
    F.set('uViewProj', C.viewProj);
    F.set('uInvViewProj', C.inv);
    F.data[F.off.uCam] = C.pos[0];
    F.data[F.off.uCam + 1] = C.pos[1];
    F.data[F.off.uCam + 2] = C.pos[2];
    F.set4('uRes', gw, gh, 1 / gw, 1 / gh);
    F.upload();
    for (const p of [pShadow, pOpaque, pTrans]) {
      p.dt = dt;
      p.time = X.env.t;
      p.hfov = C.hfov;
    }
    pShadow.viewProj = SVP;
    pShadow.setPlanes(SVP);
    pOpaque.viewProj = pTrans.viewProj = C.viewProj;
    pOpaque.setPlanes(C.viewProj);
    pTrans.setPlanes(C.viewProj);
    bindShadowTex(false);
    bindDepthTex(false);
    X.sky.prepare(dt);
    bindGlobals();
    curTarget = null;
    for (const L of X.layers) call(L, 'update', dt);
    // 影
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    curTarget = shadow;
    shadow.bind();
    if (tiny) gl.viewport(0, 0, area(shSize), area(shSize));
    gl.clear(gl.DEPTH_BUFFER_BIT);
    if (Q.shadow && X.env.keyCol[0] + X.env.keyCol[1] > 0.01) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.6, 3);
      for (const L of X.layers) call(L, 'shadow', pShadow);
      shLack = X.dark > 0;
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    bindShadowTex(true);
    // 不透明
    const main = msTarget || res,
      water = layerOf('water');
    curTarget = main;
    main.bind();
    if (tiny) gl.viewport(0, 0, area(W), area(H));
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const L of X.layers) call(L, 'draw', pOpaque);
    call(X.terrain, 'drawFar', pOpaque);
    call(X.water, 'drawFar', pOpaque);
    call(X.sky, 'drawSky', pOpaque);
    // 解決
    const D = gl.DEPTH_BUFFER_BIT,
      Cb = gl.COLOR_BUFFER_BIT;
    if (msTarget) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msTarget.fb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, res.fb);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, Cb | D, gl.NEAREST);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, DROP); // 使い終えた標本をメモリへ書き戻させない(熱と電池)
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, res.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copyD.fb);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, D, gl.NEAREST);
    if ((!(water && water.off) && X.water.visible(pTrans)) || wantColor(pTrans)) {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copyC.fb);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, copyC.w, copyC.h, Cb, gl.LINEAR);
    }
    curTarget = res;
    res.bind();
    if (tiny) gl.viewport(0, 0, area(W), area(H));
    bindDepthTex(true);
    bindGlobals();
    for (const L of X.layers) call(L, 'transparent', pTrans);
    gl.disable(gl.BLEND);
    res.bind();
    gl.invalidateFramebuffer(gl.FRAMEBUFFER, DROP_D);
    curTarget = null;
    X.post.run(res.tex, area(gw), area(gh), Q);
    X.stats.ms = X.stats.ms * 0.9 + (performance.now() - now) * 0.1;
  };
  // needsColor は真偽でも、(pass) => 真偽 でもよい
  const wantColor = p => {
    for (const L of X.layers) if (!L.off && L.needsColor && (typeof L.needsColor !== 'function' || L.needsColor(p))) return true;
    return false;
  };

  // ---- 投影 ----
  const project = (x, y, hm = 0) => {
    const c = X.camera,
      m = c.viewProj,
      px = x / T,
      pz = y / T,
      py = X.world.standAt(px, pz) + hm;
    const w = m[3] * px + m[7] * py + m[11] * pz + m[15];
    if (w <= 0.2) return null;
    const cx = (m[0] * px + m[4] * py + m[8] * pz + m[12]) / w,
      cy = (m[1] * px + m[5] * py + m[9] * pz + m[13]) / w;
    if (cx < -1.35 || cx > 1.35 || cy < -1.6 || cy > 1.6) return null;
    // scale は「ゲーム1px が画面で何CSSpxか」(旧レンダラーと同じ意味)。1m なら scale*20
    return { x: (cx * 0.5 + 0.5) * c.w, y: (0.5 - cy * 0.5) * c.h, scale: ((c.h / 2) * c.f) / w / T, depth: w };
  };

  // 2Dで描く相手の拡大率。名札や印の高さもこの値で決まる
  const spriteScale = (pr, e) => Math.min(pr.scale * 1.3 * (e && e.def && e.def.boss ? (e.def.unique ? 1.7 : 1.35) : 1), 7);
  // 3Dの体が引き受けている物か
  const claimed = e => {
    for (const L of X.layers) if (!L.off && L.claims && L.claims(e)) return true;
    for (let i = 0; i < claims.length; i++) if (claims[i](e)) return true;
    return false;
  };

  // 名札や吹き出しの文字は、相手が近くても読みやすい大きさのまま頭上に置く
  let labelK = 1;
  const steadyText = ctx => {
    if (ctx._steady) return;
    ctx._steady = true;
    for (const k of ['fillText', 'strokeText']) {
      const f = ctx[k];
      if (typeof f !== 'function') continue;
      ctx[k] = function (t, x, y, w) {
        if (labelK >= 1) return w === undefined ? f.call(ctx, t, x, y) : f.call(ctx, t, x, y, w);
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(labelK, labelK);
        if (w === undefined) f.call(ctx, t, 0, 0);
        else f.call(ctx, t, 0, 0, w);
        ctx.restore();
      };
    }
  };
  const byDepth = (a, b) => b.pr.depth - a.pr.depth;
  const overlay = (ctx, w, h, dpr) => {
    steadyText(ctx);
    if (G.Labels) G.Labels.begin(w, h);
    const list = scene._list || (scene._list = []);
    list.length = 0;
    const add = e => {
      if (claimed(e)) return;
      const pr = project(e.x, e.y);
      if (pr && pr.depth < 70) list.push({ e, pr });
    };
    for (const e of G.world.entities) if (!e.dead && e.draw) add(e);
    if (G.player && !G.player.dead) add(G.player);
    list.sort(byDepth);
    const hp = G.player && project(G.player.x, G.player.y),
      hd = hp ? hp.depth : 0;
    const nt = X.env.night;
    if (nt > 0.06) ctx.filter = `brightness(${(1 - nt * 0.35).toFixed(2)}) saturate(${(1 - nt * 0.2).toFixed(2)})`;
    for (const { e, pr } of list) {
      const s = spriteScale(pr, e);
      ctx.setTransform(s * dpr, 0, 0, s * dpr, pr.x * dpr, pr.y * dpr);
      labelK = Math.min(1, 1.25 / s);
      const block = e !== G.player && pr.depth < hd - 0.7;
      if (block) {
        ctx.save();
        ctx.globalAlpha = 0.35;
      } // 手前に来た相手で主人公を隠さない
      if (G.Labels) G.Labels.at(pr.x, pr.y, s, e);
      e.draw(ctx, { x: e.x, y: e.y });
      if (block) ctx.restore();
      labelK = 1;
    }
    ctx.filter = 'none';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const L of X.layers) {
      if (L.off || !L.overlay || (G.Boss && G.Boss.hush)) continue;
      ctx.save();
      try {
        L.overlay(ctx, project);
      } catch (e) {
        layerFail(L, 'overlay', e);
      }
      ctx.restore();
    }
    if (G.Labels) G.Labels.flush(ctx, w, h);
    if (!(G.Boss && G.Boss.hush)) G.fx.drawProjected(ctx, project, X.actors && X.actors.floatAt, scene.fxClaimed);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  // ---- 止まった時の逃げ道(判断は pace.js の Guard) ----
  let quit = false, // 軽い3Dへ退いた。設定で「フル3D」を選び直すまで戻らない
    seenT = performance.now(); // 画面が見え始めた時刻
  const LITE = '描画が何度も止まるので、軽い3Dに切り替えた。設定の「景色の描き方」で戻せる';
  const relief = how => {
    if (!how || how === 'again') return;
    const say = s => G.ui && G.ui.toast && G.ui.toast(s, { icon: 'info', dur: 6, key: 'gl' });
    if (how === 'down') {
      if (START[G.settings.quality] === undefined) X.pace.hurt(2);
      else Q.step += 2;
      say('描画が止まったので、少し軽くして続ける');
      return;
    }
    quit = true;
    X.ok = false;
    X.pace.live(false);
    canvas.style.display = 'none';
    canvas._on = false;
    G.R3D.invalidate();
    say(LITE);
  };

  const scene = (X.scene = {
    msaa: 4,
    quality: Q,
    claims,
    fxClaimed: false,
    claim(f) {
      if (!claims.includes(f)) claims.push(f);
      return () => {
        const i = claims.indexOf(f);
        if (i >= 0) claims.splice(i, 1);
      };
    },
    init() {
      if (inited) return X.ok;
      inited = true;
      try {
        canvas = document.createElement('canvas');
        canvas.id = 'gl3';
        canvas.style.cssText = 'position:fixed;left:0;top:0;z-index:0;display:none;';
        const gl = canvas.getContext('webgl2', {
          antialias: false,
          alpha: false,
          depth: false,
          stencil: false,
          // GPU が2つある Mac では内蔵のほうを使う(Radeon では絵ごと固まった記録があり、直ったと確かめられていない)
          powerPreference: /Mac/.test(navigator.platform || '') ? 'low-power' : 'high-performance',
          preserveDrawingBuffer: false,
        });
        if (!gl || !gl.createVertexArray || typeof gl.getParameter(gl.MAX_TEXTURE_SIZE) !== 'number') return false;
        const ui = document.getElementById('game');
        ui.style.position = 'relative';
        ui.style.zIndex = '1';
        document.body.insertBefore(canvas, ui);
        X.gl = gl;
        quit = X.pace.fell() >= 3;
        startWarm();
        X.ok = !quit;
        if (quit) {
          const tell = () => (G.game.mode === 'play' ? G.ui.toast(LITE, { icon: 'info', dur: 6, key: 'gl' }) : setTimeout(tell, 1500));
          setTimeout(tell, 3000);
        }
        const eye = () => {
          seenT = lastT = downT = performance.now();
          if (document.hidden) X.pace.live(false);
        };
        document.addEventListener('visibilitychange', eye);
        window.addEventListener('pagehide', () => X.pace.live(false));
        canvas.addEventListener('webglcontextlost', e => {
          e.preventDefault();
          X.lost = true;
          lostT = performance.now();
          relief(document.hidden ? 'again' : X.pace.guard.lost(lostT, lostT - seenT));
        });
        canvas.addEventListener('webglcontextrestored', () => {
          try {
            X.lost = false;
            veilT = 0;
            crash = 0;
            forced = true;
            startWarm();
            X.ok = !quit;
          } catch (err) {
            X.ok = false;
            console.error(err);
          }
        });
        return true;
      } catch (e) {
        failed = e;
        X.ok = false;
        if (X.gl) console.error(e);
        X.gl = null;
        if (canvas && canvas.remove) canvas.remove();
        return false;
      }
    },
    get ok() {
      return X.ok;
    },
    get error() {
      return failed;
    },
    active: () =>
      X.ok && G.settings.render3d && G.settings.gfx === 'full' && !!G.player && !!G.world.zone && G.game.modeStack[0] !== 'title',
    // o.bare: 名札や知らせを重ねない(題字の景色) / o.budget: 支度に使ってよい1コマの ms
    draw(ctx, w, h, dpr, o = {}) {
      let covered = false;
      const now = performance.now(),
        // 絵の時刻(beat.js)で進める。受け取った時刻のふらつきを、カメラや揺れる草に見せない
        dt = X.picDt >= 0 ? Math.min(0.1, X.picDt) : Math.min(0.05, Math.max(0, (now - lastT) / 1000));
      if (veil <= 0 && !o.bare) {
        // 初めてのシェーダの仕上げは、止まったうちに数えない
        if (now - lastT > 2000 && now - (X.newT || 0) > now - lastT + 500 && !X.waiting) relief(X.pace.guard.frame(now, now - lastT));
        downT = now;
        X.pace.live(!document.hidden);
      } else if (!o.bare) relief(X.pace.guard.veil(now - downT));
      else downT = now;
      lastT = now;
      if (!X.ok || !(w > 0 && h > 0)) return; // 大きさの決まらない頁では描かない。一コマでも通すと、カメラの割り算が壊れて、二度と戻らない
      if (X.lost) {
        // 復帰を待つ。長く戻らなければ軽量版で続ける(あとから戻れば自動でこちらへ帰る)
        veil = 1;
        veilT += dt;
        veilMax = 0;
        drawVeil(ctx, w, h, dpr);
        if (now - lostT > 6000) X.ok = false;
        return;
      }
      X.soft = !!o.bare;
      X.haste = !X.soft && veil >= 1;
      if (X.soft && X.calm) {
        X.feed();
        return drawVeil(ctx, w, h, dpr);
      }
      try {
        applyQuality(veil >= 1 ? undefined : dt);
        // 幕の裏では急いで、遊んでいる間は手すきに1本ずつ訳す
        X.pump(veil >= 1 ? X.wide : early ? X.WIDE : 1, veil <= 0);
        if (warm) {
          veil = 1;
          veilT += dt;
          if (!runWarm(o.budget || 48)) return drawVeil(ctx, w, h, dpr);
        }
        const key = zoneKeyNow();
        const same = !!zoneKey && key !== zoneKey && key.split('|')[0] === zoneKey.split('|')[0] && veil <= 0;
        // 同じ土地の作り直しは一息かかる。とどめの場面では止めず、知らせの幕が画面を覆ってから済ませる
        if (same && !forced) {
          stale += dt;
          if (G.game.mode === 'worldchange') staleCover += dt;
          else staleCover = 0;
        } else stale = staleCover = 0;
        if ((key !== zoneKey && !(same && !forced && ((G.Boss && G.Boss.scene) || (staleCover < 0.5 && stale < 4.5)))) || forced) {
          zoneKey = key;
          forced = false;
          if (!same) {
            tune = tuneSteps(w, h);
            downT = now;
          }
          job = zoneSteps(G.world.zone);
          if (!part.warm) part.line = part.far = 0;
          gone = 0;
          held = null;
          if (same) {
            // 同じゾーンの作り直し(満月で門が開くなど)は、幕をかけずに一息で済ませる
            advance(job, 1e9);
            job = null;
          } else {
            X.camera.reset();
            if (veil < 1) veilT = 0;
            veil = 1;
            veilMax = Math.max(veilMax, scene.met ? 1.3 : 4.5);
          }
        }
        if (adopted) {
          adopted = false;
          ahead = true;
          tune = tuneSteps(w, h);
        }
        if (veil >= 1) {
          veilT += dt;
          if (job && advance(job, o.budget || 40)) {
            job = null;
            jobN = Math.max(20, gone);
          }
          if (X.models) X.models.step(o.budget ? 8 : job ? 8 : 30);
          // 人物の体を待つ間も、もう置けた物から仕上げておく(firstLook が、待つ物の無くなるまで続ける)
          if (job || (!tune && pending())) return drawVeil(ctx, w, h, dpr);
          if (tune && !advance(tune, 0)) return drawVeil(ctx, w, h, dpr);
          tune = null;
          scene.met = true;
          part.warm = 0;
          veil = 0.999;
          veilMax = 0;
        } else if (X.models && X.models.busy) X.models.step(veil > 0 ? 6 : 2.5);
        // メニューを開いている間は、ぼかした1枚を敷いて世界を描かない(stage.js)
        covered = X.stage ? X.stage.begin(dt, w, h) : false;
        if (!covered) render3D(w, h, dt);
        if (X.stage) X.stage.draw(w, h, dt);
        crash = 0;
      } catch (e) {
        // 続けて失敗したら、遊べなくならないよう軽量版へ退く
        failed = e;
        X.stats.errors++;
        if (!crash) console.error(e);
        if (++crash >= 3) {
          X.ok = false;
          canvas.style.display = 'none';
          canvas._on = false;
          G.R3D.invalidate();
        }
        return;
      }
      if (canvas._on !== true) {
        canvas.style.display = 'block';
        canvas._on = true;
      }
      if (!o.bare && (!X.stage || X.stage.k <= 0) && G.game.mode !== 'ending') overlay(ctx, w, h, dpr); // 題字と終章では名札も数字も出さない
      if (veil > 0) {
        veil = Math.max(0, veil - dt * 3);
        drawVeil(ctx, w, h, dpr);
        if (veil <= 0) veilT = 0;
      }
    },
    // 題字などで3Dを出していない間。毎フレーム呼ばれるので、ここで支度を少しずつ進める
    hide() {
      if (canvas && canvas._on) {
        canvas.style.display = 'none';
        canvas._on = false;
      }
      if (!X.ok || X.lost || !G.settings.render3d || G.settings.gfx !== 'full') return;
      X.soft = true;
      if (X.calm) return X.feed();
      try {
        X.pump(warm ? X.wide : 2, !warm);
        if (warm) runWarm(9);
        else if (X.models) {
          for (const L of X.layers) call(L, 'idle');
          X.models.step(7);
        }
      } catch (e) {
        failed = e;
        X.ok = false;
        console.error(e);
      }
    },
    // 支度・ゾーン作り・復帰待ちの間。ゲームの側は時間を止めて待つ
    get busy() {
      return X.ok && (X.lost || veil >= 1);
    },
    // 支度を一息に終わらせる(計測・試験用)
    flushWarm: () => runWarm(1e9),
    claimed,
    // 支度がどこまで済んだか 0..1(読み込みの画面の線)
    get progress() {
      return progress();
    },
    invalidate() {
      forced = true;
    },
    // 名前を書いている裏で作っておいた土地(vista.js)で始める。土地は作り直さず、残りの仕上げだけを幕の裏で済ませる
    adopt() {
      if (!zoneKey || zoneKey !== zoneKeyNow()) return this.forget();
      veil = 1;
      veilT = 0;
      veilMax = scene.met ? 1.3 : 4.5;
      downT = performance.now() - 700; // 町を作る時間が要らないぶん、待つのも短くてよい
      X.camera.reset();
      if (X.world.ready) for (const L of X.layers) call(L, 'arrive', G.world.zone);
      adopted = true;
    },
    // いまの地形を忘れる。次に描く時、幕をかけて作り直す
    forget() {
      zoneKey = null;
      job = null;
      if (X.camera) X.camera.reset();
    },
    // 設定で選び直した。退いていても、もう一度試す
    retry() {
      quit = false;
      crash = 0;
      downT = performance.now();
      if (X.gl && !X.lost) X.ok = true;
    },
    // 1段軽くする。もう下が無ければ false
    stepDown() {
      if (Q.rung >= LADDER.length - 1) return false;
      if (START[G.settings.quality] === undefined) X.pace.core.rung++;
      else Q.step++;
      applyQuality();
      return true;
    },
    ladder: LADDER.length,
    groundAt: (x, y) => X.world.standAt(x / T, y / T), // m
    project,
    spriteScale(x, y, e) {
      const pr = project(x, y);
      if (!pr) return 1;
      // 3Dの体がある相手は、体の高さ(ゲームの px 換算)に合わせる
      const k = X.actors && e ? X.actors.labelScale(e, pr) : 0;
      return k || spriteScale(pr, e);
    },
    // 頭の少し上の画面位置。3Dの体が無ければ null
    headAt: e => (X.actors ? X.actors.headAt(e) : null),
    get reviving() {
      return !!X.lost;
    }, // 描画の作り直し待ち(失敗ではない)
    mouseWorld() {
      if (!X.ok || !G.input) return null;
      const c = X.camera,
        nx = (G.input.mouse.x / c.w) * 2 - 1,
        ny = 1 - (G.input.mouse.y / c.h) * 2,
        m = c.inv;
      const w = m[3] * nx + m[7] * ny + m[11] + m[15],
        dx = (m[0] * nx + m[4] * ny + m[8] + m[12]) / w - c.pos[0],
        dy = (m[1] * nx + m[5] * ny + m[9] + m[13]) / w - c.pos[1],
        dz = (m[2] * nx + m[6] * ny + m[10] + m[14]) / w - c.pos[2],
        l = 1 / Math.hypot(dx, dy, dz);
      if (dy * l > -0.004) return null;
      let t = (X.camera.heroY + 0.2 - c.pos[1]) / (dy * l);
      for (let i = 0; i < 4; i++) {
        const g = X.world.heightAt(c.pos[0] + dx * l * t, c.pos[2] + dz * l * t);
        t += ((g - (c.pos[1] + dy * l * t)) / (dy * l)) * 0.7;
      }
      return t > 0 && t < 400 ? { x: (c.pos[0] + dx * l * t) * T, y: (c.pos[2] + dz * l * t) * T } : null;
    },
    get canvas() {
      return canvas;
    },
    // メニューの舞台(stage.js)が、影の地図と共通の絵を借りる
    get shadowMap() {
      return shadow;
    },
    bindGlobals,
    bindShadow: bindShadowTex,
    passes: { shadow: pShadow, opaque: pOpaque }, // visible(x, y, z, r) で間引きの判定に使える
  });
  X.init = () => scene.init();

  // ---- G.R3D の差し替え: 設定とWebGL2の可否で フル / 軽量 を切り替える窓口 ----
  const lite = G.R3D;
  let liteInit = false;
  if (lite) {
    const full = () => G.settings && G.settings.gfx === 'full' && X.ok;
    const cur = () => {
      if (full()) return scene;
      if (!liteInit) {
        liteInit = true;
        lite.init();
      }
      return lite;
    };
    G.R3Dlite = lite;
    G.R3D = {
      init() {
        if (G.settings.gfx === 'full' && scene.init()) return true;
        liteInit = true;
        return lite.init();
      },
      active: () => cur().active(),
      draw: (a, b, c, d) => {
        const r = cur();
        if (r === scene) lite.hide();
        else scene.hide();
        r.draw(a, b, c, d);
      },
      hide() {
        scene.hide();
        lite.hide();
      },
      mouseWorld: () => cur().mouseWorld(),
      invalidate() {
        scene.invalidate();
        lite.invalidate();
      },
      // 世界フラグが立った。フル3Dは、形が変わる土地だけを draw の中で作り直す(幕をかけて黒くしない)
      flagged() {
        lite.invalidate();
      },
      groundAt: (x, y) => cur().groundAt(x, y),
      project: (x, y, h) => cur().project(x, y, h),
      spriteScale: (x, y, e) => cur().spriteScale(x, y, e),
      get reviving() {
        return !!cur().reviving;
      },
      get busy() {
        return !!(full() && scene.active() && scene.busy);
      },
      headAt: e => (full() ? scene.headAt(e) : null),
      get ok() {
        return full() || cur().ok;
      },
      get full() {
        return full();
      },
      setMode(m) {
        G.settings.gfx = m;
        if (m === 'full') {
          scene.init();
          scene.retry();
        }
        if (!full() && !liteInit) {
          liteInit = true;
          lite.init();
        }
        scene.invalidate();
        lite.invalidate();
      },
    };
  }
})();
