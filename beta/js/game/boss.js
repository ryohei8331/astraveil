'use strict';
// 主(ボス・一点物)との戦いの運び。敵それぞれの考え方は enemy.js / expansion*.js、体の動きは actors_*.js に任せ、
// ここは「登場の場面・よろめき・傷つきの段階・最期の場面・雑魚払い・体の重なり」だけを受け持つ。
//
//   登場 … 世界を止め(誰も殴れない)、主の体と名を見せてから手もとへ返す。二度目からは短い。触れば飛ばせる
//   よろめき … 削った量がたまると崩れ落ちる。その間は与えるダメージが増える(頭側から殴ると早くたまる)
//   段階 … 半分を切ると吠え、残りわずかになると足取りが重くなる
//   最期 … 世界を止めて倒れる姿を見せ、そのあとで知らせと報酬。退く相手(黒狼)は、跳びすさって闇へ溶ける
G.Boss = (() => {
  const { clamp, dist, angTo, angDiff } = G.U;
  const full = () => !!(G.R3D && G.R3D.full && G.R3D.active && G.R3D.active());

  // need=崩れるまでの量(最大HPに対する割合) down=崩れている秒 core=体の芯の半径(px) weak=残りわずかの境 half=半分を切って吠える秒
  // duel=気づいた時に一騎打ちとして始める meet=この距離で始める lite=何度も出会う相手なので、場面は初めての時だけ
  const BASE = { need: 0.15, down: 2.4, core: 24, weak: 0.2, half: 1.5 };
  const GREAT = {
    orochi: { need: 0.15, down: 2.6, core: 50, duel: true }, // 先に斬りつけた時も、名のりから始まる
    sordrake: { need: 0.11, down: 3.0, core: 74 },
    yoglim: { need: 0.16, down: 2.6, core: 66 },
    kagachimaru: { need: 0.14, down: 2.4, core: 26 },
    mech_horse: { need: 0.32, down: 2.2, core: 28 },
    fenreed: { need: 0.13, down: 2.2, core: 48, slim: true },
    shadow_fenreed: { need: 0.24, down: 2.0, core: 36, slim: true, lite: true },
    lich_quartet: { need: 0.24, down: 2.2, core: 22, duel: true, lite: true },
    goblin_chief: { need: 0.36, down: 2.0, core: 20, duel: true, lite: true },
    lunahare: { need: 0.26, down: 1.5, core: 18, half: 0.9 },
    cantabile: { need: 0.11, down: 2.4, core: 24 },
    kagami: { need: 0.12, down: 2.0, core: 20, meet: 250 },
    archive: { need: 0.11, down: 2.4, core: 34 },
  };
  for (const id in GREAT) GREAT[id] = { ...BASE, ...GREAT[id] };
  const spec = e => (e && e.kind === 'enemy' && GREAT[e.defId]) || null;

  // ======== 場面(登場・最期) ========
  let S = null; // {kind:'intro'|'death'|'leave', e, t, dur, short, world}
  const INTRO = 3.0;
  const AGAIN = 1.5;
  const DEATH = 3.1;
  const TAIL = 0.55; // 場面の終わりに、カメラが手もとへ戻る秒
  const seenKey = e => 'met_' + e.defId;

  const drop = () => { // 途中で打ち切られても、去る相手はきちんと去る
    const was = S;
    S = null;
    if (was && was.kind === 'leave' && !was.gone) was.after();
  };
  const begin = (kind, e, dur, short) => {
    S = { kind, e, t: 0, dur, short: !!short, world: G.world.entities };
    G.input.releaseAll && kind === 'death' && G.input.releaseAll();
  };
  // 敵の弾と、これから落ちる印を片づける(場面の間に止まったまま浮かせない)
  const clearShots = () => {
    for (const x of G.world.entities) if (x.kind === 'eproj' || x.threat) x.dead = true;
  };

  // いま戦っている別の主(近くにいる時だけ)
  const rival = e => {
    const b = G.world.bossActive;
    return b && b !== e && !b.dead && b.engaged && dist(b.x, b.y, G.player.x, G.player.y) < 700 ? b : null;
  };
  // 主は、別の主との戦いの間と、土地に着いてすぐの間は名のりを上げない。手を出されたら別
  const SETTLE = 3;
  let land = null; // 今いる土地(entities の並びは土地ごとに作り直される)
  let landT = 9;
  const waits = e => !e.engaged && !e.echo && !e.master && !e.rider && e.hp >= e.hpMax && (!!rival(e) || landT < SETTLE);

  // 主が主人公に気づいた。enemy.js の bossStart から呼ばれる
  const meet = e => {
    e.engaged = true;
    if (e.sinceFall === undefined) e.sinceFall = 2.5;
    if (e._met) return;
    e._met = true;
    const flags = G.quests.flags;
    const again = !!flags[seenKey(e)];
    flags[seenKey(e)] = true;
    roar(e, full() ? 1.9 : 0.6);
    e.graceT = 0.7; // 手もとへ返してから、最初の一手までの間
    e.facing = angTo(e.x, e.y, G.player.x, G.player.y);
    if (!spec(e)) return;
    if (again && spec(e).lite) return;
    e._staged = true;
    if (!full()) { G.cutin.show(e.def); return; } // 2D は従来の肖像
    if (rival(e)) { e._staged = true; return; } // 別の主と戦っている最中に、場面で割りこまない
    begin('intro', e, again ? AGAIN : INTRO, again);
    const p = G.player;
    if (!p.dead) p.facing = angTo(p.x, p.y, e.x, e.y);
    G.audio.sfx(e.def.unique ? 'howl' : 'roar');
    clearShots();
  };

  // 倒れた。enemy.js の die から呼ばれる
  const fall = e => {
    if (!full() || !spec(e) || G.player.dead) return;
    if (!e._staged) return; // 登場の場面を見せた相手だけ(呼び出された残響や、二度目からの小物は普通に倒れる)
    clearShots();
    for (const x of G.world.entities) if (x.kind === 'enemy' && x.master === e && !x.dead) { x.dead = true; G.fx.burst(x.x, x.y, x.def.color || '#9aa3b2', 12, 120); }
    if (G.world.S.inkT > 0) G.world.S.inkT = 0.4; // 墨は晴れる
    for (const x of G.world.entities) if (x.kind === 'enemy' && x.echo && x !== e && !x.dead) { x.dead = true; G.fx.burst(x.x, x.y - 10, '#94ecd8', 16, 120); } // 再生されていた記録も、本体とともに消える
    for (const x of G.world.entities) if (x.kind === 'enemy' && x.rider === e && !x.dead) x.die(); // 主を失った機馬も、ともに止まる(報酬は倒したのと同じ)
    begin('death', e, DEATH, false);
    G.fx.shake(9);
    G.fx.flash('#fff6e0', 0.12);
    const p = G.player;
    p.facing = angTo(p.x, p.y, e.x, e.y);
  };

  // 去っていく(値踏みを終えた黒狼・夜明け)。跳びすさって、ひと声のあとに闇へ溶ける。after=世界から消す始末
  const LEAVE = 3.0;
  const GONE = 1.75;
  const leave = (e, after) => {
    if (!full() || !spec(e) || !e._staged || G.player.dead || S) return false;
    clearShots();
    e.downT = e.stunT = 0;
    e.state = 'chase';
    begin('leave', e, LEAVE, false);
    S.after = after;
    const p = G.player;
    S.a = dist(e.x, e.y, p.x, p.y) > 1 ? angTo(p.x, p.y, e.x, e.y) : e.facing + Math.PI;
    e.facing = S.a + Math.PI;
    p.facing = S.a;
    return true;
  };
  const leaving = (e, dt) => {
    if (S.t < 0.5) { const v = 210 * Math.sin((S.t / 0.5) * Math.PI) * dt; G.world.moveEntity(e, Math.cos(S.a) * v, Math.sin(S.a) * v); }
    if (!S.quake && S.t > 0.6) { S.quake = true; roar(e, 1.2); G.audio.sfx('howl'); G.fx.shake(5); }
    if (!S.gone && S.t > GONE) { S.gone = true; S.after(); }
  };

  // 毎コマ。場面の間は true を返し、main.js は世界を進めない
  const update = dt => {
    if (!S) return false;
    if (S.world !== G.world.entities || G.player.dead) { drop(); return false; } // 別の土地へ移った
    S.t += dt;
    const e = S.e;
    if (e.roarT > 0) e.roarT -= dt;
    // 触れば飛ばせる(とどめの連打で飛ばないよう、最期は長めに受け流す)
    const wait = S.kind === 'death' ? 1.2 : 0.6;
    const tap = ['attack', 'interact', 'dodge', 'magic', 'menu'].some(a => G.input.pressed(a));
    if (tap && S.t > wait && S.t < S.dur - TAIL) S.t = S.dur - TAIL;
    if (S.kind === 'leave') leaving(e, dt);
    if (S.kind === 'death' && S.t > 0.5 && S.t < 1.1) { // 残心: 主人公は間合いを取り、倒れる体の前をあける
      const p = G.player;
      if (S.t - dt <= 0.5) { p.attackT = 0; p.attackQueued = false; }
      const a = angTo(e.x, e.y, p.x, p.y);
      const v = Math.max(0, core(spec(e), e) + 34 - dist(e.x, e.y, p.x, p.y)) * 5 * dt;
      if (v > 0) nudge(Math.cos(a) * v, Math.sin(a) * v);
    }
    if (S.kind === 'intro' && S.t < 0.7) { // 岩に頭を埋めたまま名のらない。カメラが寄る間に、ひらけた所へ出る
      roomy(e, spec(e), dt * 1.7, 2.1);
      e.facing = angTo(e.x, e.y, G.player.x, G.player.y);
    }
    if (S.kind === 'intro' && !S.quake && S.t > 0.55) { // 吠え声が地を揺らす
      S.quake = true;
      G.fx.shake(S.short ? 5 : 8);
      G.fx.ring(e.x, e.y, e.def.unique ? '#c9a0ff' : '#ffd9a0', 90, 0.7);
      if (!S.short) G.audio.sfx('roar');
    }
    if (S.t >= S.dur) {
      if (S.kind === 'intro' && e.graceT < 0.7) e.graceT = 0.7;
      drop();
      return false;
    }
    return true;
  };

  // ======== 吠える・崩れる ========
  function roar(e, t) {
    e.roarT = t;
    e.roarN = (e.roarN || 0) + 1; // 体の側は、この数が増えた時に吠える
  }
  const canFall = e => !e.untargetable && !e.flying && !e.burrowed && !e.dormant && !(e.roarT > 0);
  const topple = e => {
    const q = spec(e);
    e.poise = 0;
    e.falls = (e.falls || 0) + 1;
    e.sinceFall = 6;
    e.stunT = e.downT = q.down;
    e.downN = (e.downN || 0) + 1;
    e.state = 'chase';
    e.stateT = 0;
    e.combo = 0;
    if (e.sweepOn) { e.sweepOn = false; e.sweepCd = 2.5; } // 立てかけた尾も下ろす
    G.fx.hitstop(0.1);
    G.fx.shake(8);
    G.fx.ring(e.x, e.y, '#ffe2a0', 70, 0.5);
    G.fx.float(e.x, e.y - 46, '崩れた!', { color: '#ffe2a0', size: 17 });
    G.audio.sfx('crit');
  };

  // 主のコマごとの始末。enemy.js の update の頭から呼ばれる(痺れて動けない間も進む)
  const tend = (e, dt) => {
    const q = spec(e);
    if (!q || e.dead) return;
    const p = G.player;
    const lost = (e.hpSeen === undefined ? e.hp : e.hpSeen) - e.hp;
    e.hpSeen = e.hp;
    if (!e.engaged && !p.dead && !waits(e) && ((q.duel && e.aggro) || (q.meet && dist(e.x, e.y, p.x, p.y) < q.meet))) { e.aggro = true; e.target = p; G.Enemy.bossStart(e); }
    if (e.graceT > 0) e.graceT -= dt;
    if (e.restT > 0) e.restT -= dt;
    const r = e.hp / e.hpMax;
    if (e.defId === 'fenreed' && !e.judged && r < 0.35) { e.downT = e.stunT = 0; e.poise = 0; } // 値踏みの一幕(enemy.js)を、倒れたまま飛ばさない
    if (e.engaged && !(e.downT > 0) && e.sinceFall > 0) e.sinceFall -= dt;
    if (e.downT > 0) {
      e.downT -= dt;
      if (e.downT <= 0) { e.downT = 0; e.graceT = Math.max(e.graceT || 0, 0.55); } // 起き上がりの間は手を出さない
      e.poise = 0;
    } else {
      if (lost > 0) {
        // 頭の側から殴った分は重く効く
        const front = Math.abs(angDiff(e.facing || 0, angTo(e.x, e.y, p.x, p.y))) < 0.9;
        e.poise = (e.poise || 0) + Math.min(lost, e.hpMax * 0.06) * (front ? 1.35 : 1);
      } else if (e.poise > 0) e.poise = Math.max(0, e.poise - e.hpMax * 0.006 * dt);
      // 崩すたびに、次は少し崩れにくくなる。続けざまには崩れない(主にも必ず手番がある)
      if (e.poise >= e.hpMax * q.need * (1 + 0.22 * (e.falls || 0)) && !(e.sinceFall > 0) && canFall(e)) topple(e);
    }
    // 半分を切った時に一度だけ吠える
    if (r < 0.36 && !e.half) e.half = true; // 一気に削られた時は、次の段の出来事を待たせない
    if (e.engaged && r < 0.5 && !e.half && canFall(e) && !(e.downT > 0) && (e.state === 'chase' || e.state === 'idle')) {
      e.half = true;
      roar(e, q.half);
      e.graceT = q.half + 0.2;
      G.fx.shake(7);
      G.fx.ring(e.x, e.y, '#ff9d70', 110, 0.6);
      G.audio.sfx(e.def.unique ? 'howl' : 'roar');
    }
    e.weak = r < q.weak;
    // 離れて長く経ったら戦いの印(棒・曲)を下ろし、近づいたら戻す
    if (e.engaged) {
      const d = dist(e.x, e.y, p.x, p.y);
      if (G.world.bossActive === e) {
        e.awayT = d > 700 ? (e.awayT || 0) + dt : 0;
        if (e.awayT > 5) { G.world.bossActive = null; G.audio.setMood(G.world.zone.mood || 'field'); }
      } else if (!G.world.bossActive && d < 420 && (e.def.boss || e.def.unique || e._met)) {
        e.awayT = 0;
        G.world.bossActive = e;
        G.audio.setMood('boss');
      }
    }
    if (e.engaged && !(e.state === 'chase' && G.world.animT - e.trekT < 2.5)) roomy(e, q, dt); // 木立を抜ける道の途中では、押し戻さない
    part(e, q, dt);
  };
  // 吠えている間は、考えも足も止める
  const held = (e, dt) => {
    if (!(e.roarT > 0)) return false;
    e.roarT -= dt;
    return true;
  };

  // ======== 体の重なり ========
  const core = (q, e) => (full() ? q.core * (e.echo ? 0.65 : 1) : Math.min(q.core, 24)); // 2Dの絵は体が小さい。再生された残像も小さい
  // 主の都合で主人公を動かす時は、奈落や溶岩へは落とさない(縁で止める)
  const nudge = (dx, dy) => {
    const p = G.player;
    const T = G.TILE;
    const lava = (x, y) => G.world.tile(Math.floor(x / T), Math.floor(y / T)) === 'l';
    if (lava(p.x + dx * 2, p.y + dy * 2) && !lava(p.x, p.y)) return;
    const g = p.pitGuard;
    p.pitGuard = true;
    G.world.moveEntity(p, dx, dy);
    p.pitGuard = g;
  };
  // 主の芯に主人公が入り込んだら、なめらかに外へ押し出す(転がり抜けている間と跳んでいる間は通す)
  const part = (e, q, dt) => {
    const p = G.player;
    if (!full()) return; // 体の大きさが見える3Dの時だけ
    if (p.dead || p.airborne || p.dodgeT > 0 || e.flying || e.burrowed || e.dormant) return;
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    const d = Math.hypot(dx, dy);
    const need = core(q, e) + p.r * 0.6;
    if (d >= need) return;
    const a = d > 1 ? Math.atan2(dy, dx) : (e.facing || 0);
    const v = Math.min(need - d, 210 * dt);
    nudge(Math.cos(a) * v, Math.sin(a) * v);
  };
  // 長い体が岩や木や壁にめり込まないよう、芯のまわりに何かあれば、ひらけた方へずれる
  const roomy = (e, q, dt, wide = 1.2) => {
    if (!full() || e.flying || e.burrowed || e.dormant) return;
    const R = q.core * wide;
    let ax = 0;
    let ay = 0;
    for (let k = 0; k < 8; k++) {
      const c = Math.cos(k * 0.7854);
      const s = Math.sin(k * 0.7854);
      if (G.world.solidAtPx(e.x + c * R, e.y + s * R, e)) { ax -= c; ay -= s; }
    }
    const l = Math.hypot(ax, ay);
    if (l > 0.3) G.world.moveEntity(e, (ax / l) * 95 * dt, (ay / l) * 95 * dt);
  };
  // 突進がこの距離まで来たら当たる
  const touch = e => { const q = spec(e); return q ? Math.max(e.r + G.player.r + 8, core(q, e) + G.player.r + 4) : e.r + G.player.r + 8; };

  // 大きな一撃は主人公を押しやる(反重力歩法では動かない)
  let push = null;
  const shove = (a, px) => {
    const p = G.player;
    if (p.dead || p.hasBuff('antigrav')) return;
    push = { a, v: px / 0.11, t: 0.24 };
  };
  const tick = dt => { // 世界が進んだコマの終わりに
    if (land !== G.world.entities) { land = G.world.entities; landT = 0; }
    landT += dt;
    if (!push) return;
    const p = G.player;
    push.t -= dt;
    if (push.t <= 0 || p.dead || p.dodgeT > 0) { push = null; return; }
    const v = push.v * (push.t / 0.24) * dt;
    nudge(Math.cos(push.a) * v, Math.sin(push.a) * v);
  };

  // ======== 雑魚払い ========
  // 主との一騎打ちに、通りすがりの魔物を割り込ませない。気圧されて離れていく
  const shoo = (e, dt) => {
    if (spec(e) && land === G.world.entities && waits(e)) { e.aggro = false; e.state = 'idle'; e.target = null; return true; }
    const b = G.world.bossActive;
    if (!b || b.dead || b === e || !e.wild || e.def.boss || e.def.unique || spec(e)) return false;
    const p = G.player;
    const db = dist(e.x, e.y, b.x, b.y);
    const dp = dist(e.x, e.y, p.x, p.y);
    if (db > 620 && dp > 420) return false;
    e.aggro = false;
    e.state = 'idle';
    e.target = null;
    if (Math.min(db, dp) < 400) {
      const a = db < dp ? angTo(b.x, b.y, e.x, e.y) : angTo(p.x, p.y, e.x, e.y);
      e.facing = a;
      G.world.moveEntity(e, Math.cos(a) * e.speed * 1.15 * dt, Math.sin(a) * e.speed * 1.15 * dt);
    }
    return true;
  };

  // ======== 名と幕(3Dの登場) ========
  const F = '"Hiragino Mincho ProN", "Yu Mincho", serif';
  const draw = (ctx, w, h) => {
    if (!S) return;
    const inA = clamp(S.t / 0.3, 0, 1);
    const outA = clamp((S.dur - S.t) / 0.45, 0, 1);
    const a = Math.min(inA, outA);
    const tall = h > w;
    // 上下の幕は、縁をぼかした藍
    const bar = h * (tall ? 0.085 : 0.1) * a;
    ctx.fillStyle = 'rgba(7,10,22,.94)';
    ctx.fillRect(0, 0, w, bar);
    ctx.fillRect(0, h - bar, w, bar);
    if (S.kind !== 'intro') return;
    const def = S.e.def;
    const t0 = S.short ? 0.2 : 0.75; // 吠えてから名を出す
    const na = clamp((S.t - t0) / 0.35, 0, 1) * outA;
    if (na <= 0) return;
    const cx = w / 2;
    const y = h * (tall ? 0.795 : 0.8);
    const size = Math.min(tall ? 36 : 40, (w - 48) / Math.max(4, def.name.length));
    ctx.save();
    ctx.globalAlpha = na;
    const g = ctx.createLinearGradient(0, y - size * 2.6, 0, h);
    g.addColorStop(0, 'rgba(7,10,22,0)');
    g.addColorStop(0.55, 'rgba(7,10,22,.62)');
    g.addColorStop(1, 'rgba(7,10,22,.94)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y - size * 2.6, w, h - y + size * 2.6);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4ecd8';
    ctx.font = `600 ${size}px ${F}`;
    const spread = 1 + 0.03 * clamp((S.t - t0) / 2, 0, 1); // 名がごくゆっくり広がる
    ctx.translate(cx, y);
    ctx.scale(spread, spread);
    ctx.fillText(def.name, 0, 0);
    ctx.scale(1 / spread, 1 / spread);
    const lw = Math.min(w * 0.62, 340) * clamp((S.t - t0) / 0.6, 0, 1);
    const lg = ctx.createLinearGradient(-lw / 2, 0, lw / 2, 0);
    lg.addColorStop(0, 'rgba(217,184,113,0)');
    lg.addColorStop(0.5, 'rgba(217,184,113,.95)');
    lg.addColorStop(1, 'rgba(217,184,113,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(-lw / 2, size * 0.42, lw, 1.2);
    if (def.title) {
      ctx.fillStyle = '#d9b871';
      ctx.font = `600 13px ${F}`;
      ctx.fillText([...def.title].join(' '), 0, -size * 1.12);
    }
    ctx.restore();
    ctx.textAlign = 'left';
  };

  return {
    meet, fall, leave, rival, waits, face: F, slim: e => { const q = spec(e); return !!q && (q.slim || q.core < 30); }, update, tend, held, shoo, tick, shove, touch, spec, roar, topple, draw, reset() { drop(); push = null; },
    // 場面の間だけ {kind,e,t,dur,short}。camera.js と画面が読む
    get scene() { return S; },
    // 画面の部品(体力・ボタン・知らせ)を隠している間
    get hush() { return !!S && S.t > 0.06 && S.t < S.dur - 0.2; },
    // 体の動きの速さ。最期の一撃のあとだけ、時がゆっくり流れる
    get tempo() {
      if (!S || S.kind !== 'death') return 1;
      const t = S.t;
      return t < 0.55 ? 0.3 : t < 1 ? 0.3 + (0.7 * (t - 0.55)) / 0.45 : 1;
    },
  };
})();
