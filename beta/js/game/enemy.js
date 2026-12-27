'use strict';
// エネミー: 自律AIアーキタイプ群(仕様書6.2)
//  mob / packhound(統率連携) / burrower(潜行) / trent(物理無効) / scorpion(擬態・振動感知)
//  lich(分身) / boss_snake(毒沼) / wolf_unique(呪印) / shadow_wolf / ghost_samurai(世界フラグ) / mech_horse / rabbit_unique
G.Enemy = (() => {

  // ---- 共通ヘルパー ----
  const pickTarget = e => {
    // ヘイト: 写し身(デコイ)優先。プレイヤーがステルス中なら見失う
    const decoys = G.world.entities.filter(x => x.kind === 'decoy' && !x.dead);
    if (decoys.length && G.U.dist(e.x, e.y, decoys[0].x, decoys[0].y) < 300) return decoys[0];
    if (G.player.stealthT > 0) return null;
    return G.player.dead ? null : G.player;
  };
  const seek = (e, tx, ty, spd, dt) => {
    let a = G.U.angTo(e.x, e.y, tx, ty);
    e.facing = a;
    const now = G.world.animT, left = (e.roundT || 0) - now;
    const round = left > 0 && left < 1;
    if (round) a += e.roundS * 1.35;
    const x0 = e.x, y0 = e.y;
    const hit = G.world.moveEntity(e, Math.cos(a) * spd * dt, Math.sin(a) * spd * dt);
    // 木や岩に突き当たって進めない: 空いている側へ回りこむ(立ち止まったままにしない)
    if (hit && !big(e) && Math.hypot(e.x - x0, e.y - y0) < spd * dt * 0.4) {
      if (round) { if (left < 0.4) { e.roundS = -e.roundS; e.roundT = now + 0.6; } }
      else {
        const free = q => { const d = e.r + 14; return G.world.solidAtPx(e.x + Math.cos(a + q) * d, e.y + Math.sin(a + q) * d, e) ? 0 : 1; };
        const l = free(-1.35), r = free(1.35);
        // 続けて突き当たったら、さっきと同じ側へ回りつづける(行ったり来たりしない)
        e.roundS = left > -1 && e.roundS ? e.roundS : l !== r ? (l ? -1 : 1) : G.U.chance(0.5) ? 1 : -1;
        e.roundT = now + 0.6;
      }
    }
    return hit;
  };
  // ---- 主の回り道 ----
  // 主の体は大きく、上の手さぐりでは木立を抜けられない。足が止まったら、地図の上に道を引いて歩く。
  // 道の無い所(水の向こうなど)にいる相手には、3秒たつごとに足もとを撃つ(hurl)。安全な場所から一方的には倒されない
  const lineFree = (e, x1, y1, r) => { // 体の幅ごと、まっすぐ歩けるか
    const d = G.U.dist(e.x, e.y, x1, y1) || 1, nx = -(y1 - e.y) / d * r, ny = (x1 - e.x) / d * r;
    for (let s = 8; s < d; s += 10) for (let o = -1; o < 2; o++) if (G.world.solidAtPx(e.x + (x1 - e.x) * s / d + nx * o, e.y + (y1 - e.y) * s / d + ny * o, e)) return false;
    return true;
  };
  const wayRound = (e, tx, ty) => {
    const S = G.TILE, W = G.world, w = W.S.tw, h = W.S.th, at = (x, y) => y * w + x;
    const open = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !W.isSolidFor(W.tile(x, y), e) && W.tile(x, y) !== 'l';
    const airy = (x, y) => { for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) if (!open(x + i, y + j)) return false; return true; };
    const sx = Math.floor(e.x / S), sy = Math.floor(e.y / S);
    // 広々した升は1歩、木のきわの升は3歩ぶんに数え、できるだけ木立の広い所を通る
    const cost = new Float32Array(w * h).fill(1e9), from = new Int32Array(w * h).fill(-1), q = [[], [], [], []];
    cost[at(sx, sy)] = 0; q[0].push([sx, sy]);
    for (let c = 0, idle = 0; idle < 4; c++) {
      const list = q[c % 4]; q[c % 4] = [];
      idle = list.length ? 0 : idle + 1;
      for (const [x, y] of list) {
        if (cost[at(x, y)] !== c) continue;
        const px = (x + 0.5) * S, py = (y + 0.5) * S;
        if (G.U.dist(px, py, tx, ty) < 74 && lineFree({ x: px, y: py, kind: 'enemy', flying: e.flying }, tx, ty, 5)) {
          const way = [];
          for (let k = at(x, y); k >= 0 && k !== at(sx, sy); k = from[k]) way.unshift({ x: (k % w + 0.5) * S, y: (Math.floor(k / w) + 0.5) * S });
          return way;
        }
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (!open(nx, ny)) continue;
          const n = c + (airy(nx, ny) ? 1 : 3);
          if (n < cost[at(nx, ny)]) { cost[at(nx, ny)] = n; from[at(nx, ny)] = at(x, y); q[n % 4].push([nx, ny]); }
        }
      }
    }
    return null;
  };
  const trek = (e, t, spd, dt) => { // 道をたどって動いたら true
    if (!(great(e) || big(e)) || e.flying) return false;
    const now = G.world.animT, K = e.trek && now >= e.trek.at && now - e.trek.at < 1.2 ? e.trek : (e.trek = { at: now, x: e.x, y: e.y, held: 0, way: null, i: 0, tx: 0, ty: 0 });
    if (now - K.at > 0.4) { // 足が止まっていないか
      const slow = G.U.dist(e.x, e.y, K.x, K.y) < spd * (now - K.at) * 0.35;
      K.at = now; K.x = e.x; K.y = e.y;
      if (slow || (K.way && G.U.dist(K.tx, K.ty, t.x, t.y) > 60)) { K.way = wayRound(e, t.x, t.y); K.i = 0; K.tx = t.x; K.ty = t.y; }
      K.held = slow ? K.held + 0.4 : 0;
      if (K.held > 2.7) { K.held = -0.4; hurl(e, t); }
      if (K.way && !slow && lineFree(e, t.x, t.y, e.r)) K.way = null;
    }
    while (K.way && K.way[K.i] && G.U.dist(e.x, e.y, K.way[K.i].x, K.way[K.i].y) < 12) K.i++;
    const g = K.way && K.way[K.i];
    if (!g) { K.way = null; return false; }
    e.trekT = now; // 狭い所へ入った。しばらくは、木から離れようとして押し戻されない(boss.js の roomy)
    e.facing = G.U.angTo(e.x, e.y, g.x, g.y);
    G.world.moveEntity(e, Math.cos(e.facing) * spd * dt, Math.sin(e.facing) * spd * dt);
    return true;
  };
  // 届かない相手の足もとを撃つ。吠えてから、印の中で爆ぜる
  const hurl = (e, t) => {
    const x = t.x, y = t.y, WAIT = 1.2, R = 50;
    if (G.Boss) G.Boss.roar(e, 0.7);
    G.audio.sfx('roar');
    G.world.add({
      kind: 'fx', x, y, t: 0, dead: false, threat: true, area: 'slam', wait: WAIT, rad: R,
      update(dt) {
        if (e.dead || (e.downT > 0 && !this.hit)) { this.dead = true; return; }
        this.t += dt;
        if (this.t >= WAIT && !this.hit) {
          this.hit = true;
          G.fx.shake(6); G.fx.burst(x, y, e.def.color || '#9aa3b2', 16, 150); G.audio.sfx('thunder');
          const p = G.player;
          if (!p.dead && G.U.dist(x, y, p.x, p.y) < R) G.Combat.hitPlayer(e.atk, { from: e.def.name, label: e.def.ai === 'boss_snake' ? '毒の吐きつけ' : '地を裂く一撃', aoe: true });
          if (e.def.ai === 'boss_snake') spawnPoisonPool(x, y, e.atk * 0.25);
        }
        if (this.t > WAIT + 0.25) this.dead = true;
      },
      draw(ctx, cam) {
        ctx.strokeStyle = `rgba(255,140,110,${0.5 + this.t * 0.4})`; ctx.lineWidth = 3;
        for (const r of [R, R * Math.min(1, this.t / WAIT)]) { ctx.beginPath(); ctx.arc(x - cam.x, y - cam.y, r, 0, 7); ctx.stroke(); }
      },
    });
  };
  // 手を出すまで戦わない相手(月兎・調停者)。仲間モンスターや救援フレンドは勝手に襲わない
  const peaceful = e => (e.def.ai === 'rabbit_unique' || e.def.ai === 'dragon') && !e.hostile;
  const effSpeed = e => e.speed * (e.slowT > 0 ? 0.5 : 1) * (e.enrage ? 1.4 : 1) * (e.weak ? 0.8 : 1); // 残りわずかの主は足取りが重い
  // 体の長い魔物は、中心どうしが離れていても鼻先が触れている。そのぶんの余白(px)
  const GAP = { wolf: 7, scorpion: 6, snake: 5 };
  const gapOf = e => e.def.boss || e.def.unique ? 0 : e.def.gap !== undefined ? e.def.gap : GAP[e.def.shape] || (e.defId === 'mudlurker' ? 5 : 0);
  const big = e => !!(e.def.boss || e.def.unique || e.isBoss);
  // 予備動作が重ならないよう、少しずつずらして動き出す(群れの全員が同時に飛びかからない)
  const tellGap = e => {
    if (big(e)) return true;
    const now = G.world.animT;
    if (tellAt > now + 1) tellAt = -9; // ゾーンを移って時計が戻った
    if (now - tellAt < 0.34 && (e.waitT = (e.waitT || 0) + 1 / 60) < 0.8) return false;
    tellAt = now; e.waitT = 0;
    return true;
  };
  let tellAt = -9;
  const contact = (e, mult = 1, label) => {
    const p = G.player;
    if (e.contactCd > 0) return;
    // ペット/仲間NPCとの接触も判定(ペットが盾になる)
    const petHit = G.world.entities.find(pt => (pt.kind === 'pet' || pt.kind === 'ally') && !pt.dead && pt.hp > 0
      && G.U.dist(e.x, e.y, pt.x, pt.y) < e.r + pt.r + 3);
    if (petHit) {
      e.contactCd = 0.6;
      const dmg = Math.round(e.atk * mult * 0.7);
      if (petHit.onHit) petHit.onHit(dmg); else petHit.hp -= dmg;
      G.fx.float(petHit.x, petHit.y - 20, dmg, { color: '#ffb0b0', size: 12 });
      G.fx.burst(petHit.x, petHit.y - 6, '#ff8080', 5, 90);
      return;
    }
    if (p.dead) return;
    if (G.U.dist(e.x, e.y, p.x, p.y) < e.r + p.r + 4) {
      // ふつうの敵は、触れた瞬間には傷を負わせない。押しつけ続けられたときだけ(合図のない傷をなくす)
      if (!big(e)) {
        if (G.world.animT - (e.touchAt || -9) > 0.1) e.touchFrom = G.world.animT;
        e.touchAt = G.world.animT;
        if (e.touchAt - e.touchFrom < 0.4) return;
      }
      e.contactCd = 0.8;
      G.Combat.hitPlayer(e.atk * mult, { from: e.def.name, label: label || e.def.name });
    }
  };
  const startLunge = (e, windup) => {
    e.state = 'windup'; e.stateT = windup !== undefined ? windup : (e.def.windup || 0.55);
    const t = e.target;
    if (t) { e.lungeDir = G.U.angTo(e.x, e.y, t.x, t.y); e.lungeGo = G.U.dist(e.x, e.y, t.x, t.y); }
  };
  const great = e => !!(G.Boss && G.Boss.spec(e)); // 主・一点物(boss.js の表にある相手)
  const groupAlert = e => {
    for (const o of G.world.near(e.x, e.y, 160, x => x.kind === 'enemy' && x.defId === e.defId && !x.aggro)) {
      o.aggro = true; o.target = e.target;
    }
  };

  // 汎用: 接近 → 予備動作 → 突進 のステートマシン本体
  const chaseAndLunge = (e, dt, opt = {}) => {
    const t = e.target;
    if (!t) { e.state = 'idle'; e.aggro = false; return; }
    switch (e.state) {
      case 'chase': {
        const d = G.U.dist(e.x, e.y, t.x, t.y);
        const range = opt.lungeRange || 60;
        const wait = e.graceT > 0 || e.restT > 0; // 主は一手ごとに間を置く(boss.js)
        if (d > range) { if (!trek(e, t, effSpeed(e), dt)) seek(e, t.x, t.y, effSpeed(e), dt); }
        else if (!opt.noLunge && !wait && (!e.pack || packMayAttack(e)) && tellGap(e)) startLunge(e, opt.windup);
        else if (wait && great(e)) { // 間合いを保って、にらみながら回りこむ
          const a = G.U.angTo(t.x, t.y, e.x, e.y) + (e.strafeDir || 1) * 0.5;
          const rr = Math.min(range * 0.85, Math.max(d, G.Boss.touch(e) + 14));
          seek(e, t.x + Math.cos(a) * rr, t.y + Math.sin(a) * rr, effSpeed(e) * (opt.prowl || 0.45), dt);
          e.facing = G.U.angTo(e.x, e.y, t.x, t.y);
        } else if (!opt.strafe) e.facing = G.U.angTo(e.x, e.y, t.x, t.y);
        else { // 包囲行動: 対象の周囲を旋回
          const a = G.U.angTo(t.x, t.y, e.x, e.y) + (e.strafeDir || 1) * 0.9 * dt;
          const rr = range * 0.95;
          seek(e, t.x + Math.cos(a) * rr, t.y + Math.sin(a) * rr, effSpeed(e) * 0.8, dt);
          e.facing = G.U.angTo(e.x, e.y, t.x, t.y);
        }
        contact(e, 0.5);
        break;
      }
      case 'windup':
        e.stateT -= dt;
        // 主は溜めの前半だけ狙いを追い、後半は向きを決める(そこから横へ避ければ当たらない)
        if (great(e) && e.stateT > (opt.windup || 0.45) * 0.45) {
          e.lungeDir += G.U.clamp(G.U.angDiff(e.lungeDir, G.U.angTo(e.x, e.y, t.x, t.y)), -3.2 * dt, 3.2 * dt);
          e.lungeGo = G.U.dist(e.x, e.y, t.x, t.y);
        }
        e.facing = e.lungeDir;
        if (e.stateT <= 0) { e.state = 'lunge'; e.stateT = opt.lungeDur || 0.28; e.lungeHit = false; }
        break;
      case 'lunge': {
        e.stateT -= dt;
        const spd = effSpeed(e) * (opt.lungeSpd || 3.6);
        const p = G.player, boss = great(e), d = G.U.dist(e.x, e.y, p.x, p.y);
        // 正面から来る長い体は、鼻先が届いた所で当たる
        const nose = Math.abs(G.U.angDiff(e.lungeDir, G.U.angTo(e.x, e.y, p.x, p.y))) < 0.7 ? gapOf(e) : 0;
        // 主は狙った所で踏みとどまる(通り抜けて背後へ消えない)
        const go = boss ? (e.lungeHit ? 0 : Math.min(spd * dt, Math.max(0, e.lungeGo))) : spd * dt;
        if (boss) e.lungeGo -= go;
        if (go > 0 && G.world.moveEntity(e, Math.cos(e.lungeDir) * go, Math.sin(e.lungeDir) * go)) e.balkOn = true;
        if (!e.lungeHit && !p.dead && d < (boss ? G.Boss.touch(e) : e.r + p.r + 8 + nose)) {
          e.lungeHit = true;
          const hit = G.Combat.hitPlayer(e.atk * (opt.lungeMult || 1), { from: e.def.name, status: opt.status, by: e });
          if (hit && boss) G.Boss.shove(e.lungeDir, 46);
          else if (hit && !big(e)) { // 体に当たって止まり、軽く跳ね返る。通り抜けない
            e.state = 'recover'; e.stateT = (opt.recover || 0.55) + Math.max(0, e.stateT);
            e.kbx = -Math.cos(e.lungeDir) * 70; e.kby = -Math.sin(e.lungeDir) * 70;
            break;
          }
        }
        if (e.stateT <= 0) {
          e.combo = (e.combo || 0) + 1;
          if (opt.combo && e.combo < opt.combo && !e.weak && G.U.dist(e.x, e.y, t.x, t.y) < (opt.lungeRange || 60) * 1.3) { // 連撃の途中は間を置かない
            startLunge(e, opt.comboWindup || 0.34);
            break;
          }
          // 主の飛びかかりが、木や岩に二度つづけて阻まれた: その陰にいる相手の足もとを撃つ
          if (great(e)) { e.balk = e.balkOn && !e.lungeHit ? (e.balk || 0) + 1 : 0; if (e.balk > 1) { e.balk = 0; hurl(e, t); } }
          e.balkOn = false;
          e.combo = 0;
          e.state = 'recover'; e.stateT = (opt.recover || 0.55) * (e.weak ? 1.3 : 1);
          if (great(e)) e.restT = e.stateT + (opt.rest || 0) * (e.enrage ? 0.6 : 1); // 間を数えるのは主だけ(boss.js の tend)。ふつうの敵に渡すと、二度と手を出さなくなる
        }
        break;
      }
      case 'recover':
        e.stateT -= dt;
        if (e.stateT <= 0) e.state = 'chase';
        break;
      default: e.state = 'chase';
    }
  };

  const idleWander = (e, dt) => {
    e.wanderT -= dt;
    if (e.wanderT <= 0) {
      e.wanderT = G.U.rnd(1.5, 4);
      e.wanderDir = G.U.chance(0.6) ? null : G.U.rnd(Math.PI * 2);
    }
    if (e.wanderDir !== null && e.wanderDir !== undefined) {
      // 巣から離れすぎない
      if (G.U.dist(e.x, e.y, e.home.x, e.home.y) > 140) e.wanderDir = G.U.angTo(e.x, e.y, e.home.x, e.home.y);
      e.facing = e.wanderDir;
      G.world.moveEntity(e, Math.cos(e.wanderDir) * e.speed * 0.4 * dt, Math.sin(e.wanderDir) * e.speed * 0.4 * dt);
    }
    // 索敵
    const t = pickTarget(e);
    if (t) {
      const sight = (e.def.sight || 170) * (G.time.isNight() && e.def.nocturnal ? 1.5 : 1);
      if (G.U.dist(e.x, e.y, t.x, t.y) < sight) {
        e.aggro = true; e.target = t; e.state = 'chase';
        if (e.def.ai === 'mob') groupAlert(e); // 集団警戒(仕様: ゴブリン)
        if (e.def.roar) G.audio.sfx(e.def.roar);
      }
    }
  };

  // ---- 頭数狩り(パックハウンド): 統率個体と連携波状攻撃 ----
  const packMayAttack = e => {
    const rec = e.pack;
    if (!rec) return true;
    const alive = [...rec.alive].filter(x => !x.dead);
    const leader = alive.find(x => x.isLeader);
    if (!leader) return true; // 統率役を失うと烏合の衆(いつでも自由攻撃だが弱体)
    // 波状攻撃: パック内で順番に突進(正確な連動)
    rec.waveT = rec.waveT || 0;
    const idx = alive.indexOf(e);
    const slot = Math.floor(rec.waveT / 1.1) % alive.length;
    return idx === slot;
  };

  // 画面に映っているか。遠隔攻撃は、見えている敵だけが撃つ(画面の外から撃たれないように)
  const onScreen = e => {
    const w = G.game.vw, h = G.game.vh, m = 14;
    if (G.R3D && G.R3D.active()) { const q = G.R3D.project(e.x, e.y); return !q || (q.x > m && q.x < w - m && q.y > m && q.y < h - m); }
    const x = e.x - G.cam.x, y = e.y - G.cam.y;
    return x > m && x < w - m && y > m && y < h - m;
  };

  const AIS = {
    mob(e, dt) {
      if (!e.aggro) { idleWander(e, dt); return; }
      e.target = pickTarget(e) || e.target;
      if (!e.target || (e.target.kind === 'player' && G.player.stealthT > 0)) { e.aggro = false; e.state = 'idle'; return; }
      // 遠隔型
      if (e.def.ranged) {
        const t = e.target, d = G.U.dist(e.x, e.y, t.x, t.y);
        e.shootCd = (e.shootCd || 0) - dt;
        const seen = onScreen(e);
        if (d > 240 || !seen) seek(e, t.x, t.y, effSpeed(e), dt); // 映っていなければ姿を見せに来る
        else if (d < 120) seek(e, e.x * 2 - t.x, e.y * 2 - t.y, effSpeed(e) * 0.8, dt); // 距離をとる
        if (d < 260 && seen && e.shootCd <= 0) {
          e.shootCd = e.def.ranged.cd || 2.2;
          const a = G.U.angTo(e.x, e.y, t.x, t.y);
          G.Magic.spawnProj({
            side: 'enemy', x: e.x, y: e.y - 6, vx: Math.cos(a) * 180, vy: Math.sin(a) * 180,
            r: 5, dmg: e.atk, color: e.def.projColor || '#c9a0ff', life: 2.2, label: e.def.name,
          });
        }
        e.facing = G.U.angTo(e.x, e.y, e.target.x, e.target.y);
        return;
      }
      chaseAndLunge(e, dt, great(e) ? { windup: 0.62, recover: 0.95, rest: 0.5 } : undefined);
    },

    packhound(e, dt) {
      if (e.pack) {
        e.pack.waveT = (e.pack.waveT || 0) + dt / Math.max(1, [...e.pack.alive].filter(x => !x.dead).length) * [...e.pack.alive].filter(x => !x.dead).length;
        // 統率役の指名
        const alive = [...e.pack.alive].filter(x => !x.dead);
        if (alive.length && !alive.some(x => x.isLeader)) {
          alive[0].isLeader = true;
          alive.forEach(x => { if (x !== alive[0]) x.morale = 'broken'; });
          if (alive[0] !== e || alive.length > 1) {
            // 統率崩壊: 被ダメ+30%
            for (const x of alive) if (!x.isLeader) x.vulnerable = 1.3;
          }
        }
      }
      if (!e.aggro) { idleWander(e, dt); if (e.aggro) groupAlert(e); return; }
      e.target = pickTarget(e) || e.target;
      if (!e.target) { e.aggro = false; return; }
      chaseAndLunge(e, dt, { strafe: true, lungeRange: 90, lungeSpd: 4.2, recover: e.morale === 'broken' ? 1.0 : 0.4 });
    },

    burrower(e, dt) {
      if (e.burrowed) {
        e.burrowT -= dt;
        e.untargetable = true;
        const p = G.player;
        // 地中から追尾+沼全体を振動させ足止め(仕様)
        seek(e, p.x, p.y, effSpeed(e) * 1.3, dt);
        if (G.U.dist(e.x, e.y, p.x, p.y) < 120) p.applyStatus({ type: 'mud', dur: 0.3 });
        if (G.U.chance(0.15)) G.fx.burst(e.x, e.y, '#6b5b3a', 3, 40);
        if (e.burrowT <= 0) {
          // 突き上げ
          e.burrowed = false; e.untargetable = false;
          G.fx.shake(5); G.fx.ring(e.x, e.y, '#6b5b3a', 50, 0.4); G.audio.sfx('roar');
          if (G.U.dist(e.x, e.y, p.x, p.y) < 48) {
            G.Combat.hitPlayer(e.atk * 1.6, { from: e.def.name, label: '突き上げ' });
          }
          e.state = 'recover'; e.stateT = 0.8;
        }
        return;
      }
      if (!e.aggro) { idleWander(e, dt); return; }
      // HP一定以下で潜行(仕様)
      if (e.hp < e.hpMax * 0.4 && (e.burrowCd || 0) <= 0) {
        e.burrowed = true; e.burrowT = 2.5; e.burrowCd = 8;
        G.fx.burst(e.x, e.y, '#6b5b3a', 14, 100);
        G.fx.float(e.x, e.y - 20, '潜行!', { color: '#c9b787', size: 12 });
        return;
      }
      e.burrowCd = (e.burrowCd || 0) - dt;
      e.target = pickTarget(e) || e.target;
      if (!e.target) { e.aggro = false; return; }
      chaseAndLunge(e, dt, { lungeRange: 55 });
    },

    trent(e, dt) {
      if (!e.aggro) { idleWander(e, dt); return; }
      const t = e.target = pickTarget(e) || e.target;
      if (!t) { e.aggro = false; return; }
      e.facing = G.U.angTo(e.x, e.y, t.x, t.y);
      const d = G.U.dist(e.x, e.y, t.x, t.y);
      const seen = onScreen(e);
      if (d > 200 || !seen) seek(e, t.x, t.y, effSpeed(e), dt);
      e.atkCd = (e.atkCd || 0) - dt;
      if (e.atkCd <= 0 && d < 260 && seen) {
        e.atkCd = G.U.rnd(1.6, 2.6);
        const roll = Math.random();
        if (roll < 0.5) {
          // ノーモーション植物槍: 対象の足元から極短予兆で串刺し
          const tx = t.x, ty = t.y;
          G.world.add({
            kind: 'fx', x: tx, y: ty, t: 0, dead: false, zOrder: -5,
            update(dtt) {
              this.t += dtt;
              if (this.t >= 0.28 && !this.hit) {
                this.hit = true;
                const p = G.player;
                if (G.U.dist(tx, ty, p.x, p.y) < 26) G.Combat.hitPlayer(e.atk, { from: e.def.name, label: '植物槍' });
                G.fx.burst(tx, ty, '#7ee0a3', 8, 90);
              }
              if (this.t > 0.55) this.dead = true;
            },
            draw(ctx, cam) {
              const px = tx - cam.x, py = ty - cam.y;
              if (this.t < 0.28) {
                ctx.strokeStyle = 'rgba(126,224,163,.7)'; ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(px, py, 24 * (1 - this.t / 0.28), 0, 7); ctx.stroke();
              } else {
                ctx.fillStyle = '#3f7a34';
                ctx.beginPath(); ctx.moveTo(px - 8, py + 6); ctx.lineTo(px, py - 34); ctx.lineTo(px + 8, py + 6); ctx.fill();
              }
            },
          });
        } else if (roll < 0.8) {
          // 拘束の蔦
          const a = G.U.angTo(e.x, e.y, t.x, t.y);
          G.Magic.spawnProj({
            side: 'enemy', x: e.x, y: e.y - 8, vx: Math.cos(a) * 150, vy: Math.sin(a) * 150,
            r: 6, dmg: e.atk * 0.4, color: '#7ee0a3', life: 2.4, label: '茨の鎖',
            status: { type: 'bind', dur: 1.3 },
          });
        } else {
          // 複数属性の魔法弾
          for (let i = -1; i <= 1; i++) {
            const a = G.U.angTo(e.x, e.y, t.x, t.y) + i * 0.3;
            G.Magic.spawnProj({
              side: 'enemy', x: e.x, y: e.y - 8, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190,
              r: 5, dmg: e.atk * 0.6, color: ['#ff8c42', '#5eb9ff', '#f5e663'][i + 1], life: 2, label: '樹霊の魔弾',
            });
          }
        }
      }
    },

    scorpion(e, dt) {
      if (e.dormant) return; // 描画は水晶擬態。onNoiseで覚醒
      if (!e.aggro) { idleWander(e, dt); return; }
      e.target = pickTarget(e) || e.target;
      if (!e.target) { e.aggro = false; return; }
      chaseAndLunge(e, dt, { strafe: true, lungeRange: 70, lungeSpd: 4.6, lungeMult: 1.2 });
    },

    lich(e, dt) {
      if (e.aggro && !e.clonesSpawned) {
        e.clonesSpawned = true;
        // 分身生成: それぞれ異なる武器・役割(仕様)
        const roles = ['sword', 'bow', 'staff'];
        for (let i = 0; i < roles.length; i++) {
          const a = Math.PI * 2 * i / roles.length;
          const c = create('lich_clone', e.x + Math.cos(a) * 40, e.y + Math.sin(a) * 40, {});
          if (c) { c.cloneRole = roles[i]; c.master = e; G.world.add(c); }
        }
        G.audio.sfx('roar');
        G.ui.toast('骸が分かたれた——それぞれ得物が違う!');
      }
      AIS.mob(e, dt);
      // 分身が生きている間は本体が半減バリア
      const clones = G.world.entities.filter(x => x.master === e && !x.dead);
      e.guarded = clones.length > 0;
    },

    lich_clone(e, dt) {
      if (!e.aggro) { e.aggro = true; e.target = pickTarget(e); }
      const t = e.target = pickTarget(e) || e.target;
      if (!t) return;
      if (e.cloneRole === 'staff') {
        // 回復役: 仲間を癒やす。最優先討伐対象
        e.healCd = (e.healCd || 0) - dt;
        const allies = G.world.near(e.x, e.y, 220, x => x.kind === 'enemy' && !x.dead && x !== e && x.hp < x.hpMax);
        if (allies.length && e.healCd <= 0) {
          e.healCd = 3;
          const a = allies[0];
          a.hp = Math.min(a.hpMax, a.hp + 18);
          G.fx.float(a.x, a.y - 30, '+18', { color: '#7ee0a3', size: 13 });
          G.fx.ring(a.x, a.y, '#7ee0a3', 30, 0.4);
        }
        const d = G.U.dist(e.x, e.y, t.x, t.y);
        if (d < 160) seek(e, e.x * 2 - t.x, e.y * 2 - t.y, effSpeed(e), dt);
      } else if (e.cloneRole === 'bow') {
        AIS.mob(e, dt); // def.rangedを持たせる代わりに手動射撃
        e.shootCd = (e.shootCd || 0) - dt;
        const d = G.U.dist(e.x, e.y, t.x, t.y);
        if (d < 280 && e.shootCd <= 0 && onScreen(e)) {
          e.shootCd = 1.8;
          const a = G.U.angTo(e.x, e.y, t.x, t.y);
          G.Magic.spawnProj({ side: 'enemy', x: e.x, y: e.y - 6, vx: Math.cos(a) * 260, vy: Math.sin(a) * 260, r: 4, dmg: e.atk, color: '#dfe6ee', life: 1.6, label: '骨の矢' });
        }
      } else {
        chaseAndLunge(e, dt, { lungeRange: 65, lungeSpd: 4 });
      }
    },

    boss_snake(e, dt) {
      if (!e.aggro) { idleWander(e, dt); if (e.aggro) bossStart(e); return; }
      const t = e.target = pickTarget(e) || e.target;
      if (!t) return;
      // 蛇体トレイル
      e.trail = e.trail || [];
      e.trail.unshift({ x: e.x, y: e.y });
      if (e.trail.length > 26) e.trail.pop();
      const ratio = e.hp / e.hpMax;
      if (ratio < 0.3) e.enrage = true;
      // 毒沼(尾部から持続ダメージ地帯/仕様)
      e.poisonCd = (e.poisonCd || 2) - dt;
      if (e.poisonCd <= 0 && ratio < 0.75) {
        e.poisonCd = e.enrage ? 2.2 : 3.5;
        const tail = e.trail[e.trail.length - 1] || e;
        spawnPoisonPool(tail.x, tail.y, e.atk * 0.25);
      }
      // 尾薙ぎ(近距離全周)。足もとの円と、立てて震わせる尾で必ず1秒前に知らせる(円は fx_game.js、尾は actors_great.js)。
      // 離れている間は数えずに待ち、近づいたとたんに薙がない
      const close = G.U.dist(e.x, e.y, t.x, t.y) < 90 && ratio < 0.6;
      e.sweepCd = (e.sweepCd || 6) - dt;
      if (!e.sweepOn && e.sweepCd < 1.05 && (!close || e.state !== 'chase')) e.sweepCd = 1.05;
      e.sweepOn = e.sweepCd < 1;
      if (e.sweepCd <= 0) {
        e.sweepCd = 7; e.sweepOn = false;
        G.fx.ring(e.x, e.y, '#a3e07e', 100, 0.5); G.fx.shake(6); G.audio.sfx('roar');
        const p = G.player;
        if (G.U.dist(e.x, e.y, p.x, p.y) < 105) {
          G.Combat.hitPlayer(e.atk * 1.3, { from: e.def.name, label: '尾薙ぎ', aoe: true });
          const a = G.U.angTo(e.x, e.y, p.x, p.y);
          // ノックバックは反重力歩法で無効
          if (!p.hasBuff('antigrav')) G.Boss.shove(a, 70);
        }
        return;
      }
      if (e.sweepOn) return; // 尾を立てている間は、その場にとどまる(飛びかかりと重ねない)
      chaseAndLunge(e, dt, { lungeRange: 110, lungeSpd: 4.5, lungeMult: 1.4, windup: 0.8, recover: 1.05, rest: 0.6, status: G.U.chance(0.4) ? { type: 'poison', dur: 5, dps: 4 } : null });
    },

    wolf_unique(e, dt) { // 宵闇のフェンリード
      if (!e.fightStarted) {
        const p = G.player;
        if (G.U.dist(e.x, e.y, p.x, p.y) < 240) {
          e.fightStarted = true; e.aggro = true; e.target = p;
          e.dodgeBase = p.dodgeCount;
          bossStart(e);
          if (!e.def.shadow) G.quests.flags.fenreed_met = true; // 七凶星遭遇の記録
          G.audio.sfx('howl');
          G.ui.toast('黒い狼がこちらを見ている——夜気が凍る');
        } else { idleWander(e, dt); return; }
      }
      const p = G.player;
      // 昼になったら消える(神出鬼没)
      if (!G.time.isNight() && !e.record) { e.escape('朝日とともに黒狼は消えた'); return; }
      // HP35%で値踏み: 1戦に1度だけ呪印の判定(仕様: 特定パフォーマンスでマーキング)。
      // 初めて追い詰めた時は撃退の報酬を残して離脱し、再戦では退かずに決着まで戦う
      if (e.hp < e.hpMax * 0.35 && !e.def.shadow && !e.record && !e.judged) {
        e.judged = true;
        const dodges = p.dodgeCount - e.dodgeBase;
        if (dodges >= 6) G.quests.applyCurse();
        if (!G.quests.flags.fenreed_repelled) {
          G.quests.flags.fenreed_repelled = true;
          G.ui.chat('[SYSTEM] 撃退報酬: 1,500ステラ / 宵闇の毛皮 — 次に会うとき、黒狼はもう退かないでしょう');
          p.stella += 1500; p.gainExp(400); G.Items.give('wolf_shadowfur', 1);
          G.game.autosave();
          e.escape('黒狼は闇に溶けた……値踏みするような眼だけを残して', '宵闇のフェンリードを撃退した!');
          return;
        }
        G.ui.toast('黒狼が低く唸る——今度は、退かない');
        G.audio.sfx('howl');
      }
      // 高速戦闘: 瞬間移動的なステップ + 三連撃。初めての夜は「値踏み」: 二連撃まで・溜めは長く・牙は浅い(退けたあとの再戦から本気)
      const test = !e.def.shadow && !e.record && !G.quests.flags.fenreed_repelled;
      e.stepCd = (e.stepCd || 0) - dt;
      if (e.stepCd <= 0 && G.U.dist(e.x, e.y, p.x, p.y) > 130) {
        e.stepCd = test ? 3 : 2.2;
        // 影のように跳ぶ。降りる所は、体がおさまる地面だけ(崖や木の中へ入ると出られなくなる)
        const a = G.U.angTo(e.x, e.y, p.x, p.y), roomAt = (x, y) => [-1, 1].every(i => [-1, 1].every(j => !G.world.solidAtPx(x + i * e.r, y + j * e.r, e)));
        const go = [90, 120, 60, 40].find(l => roomAt(e.x + Math.cos(a) * l, e.y + Math.sin(a) * l));
        if (go) {
          G.fx.burst(e.x, e.y, '#5a4a7a', 10, 90);
          e.x += Math.cos(a) * go; e.y += Math.sin(a) * go;
          e.trek = null;
          G.fx.burst(e.x, e.y, '#5a4a7a', 10, 90);
        }
      }
      if (test) chaseAndLunge(e, dt, { lungeRange: 95, lungeSpd: 4.9, windup: 0.72, combo: 2, comboWindup: 0.58, recover: 1.15, rest: 0.8, prowl: 0.6, lungeMult: 0.9 });
      else chaseAndLunge(e, dt, { lungeRange: 95, lungeSpd: 5.2, windup: 0.55, combo: e.def.shadow ? 2 : 3, comboWindup: 0.4, recover: 1.0, rest: 0.7, prowl: 0.7, lungeMult: 1.15 });
    },

    ghost_samurai(e, dt) { // 廟守のカガチマル
      if (!e.started) { // 遠くから先に撃たれた時も、必ずここから始まる
        const p = G.player;
        if (G.U.dist(e.x, e.y, p.x, p.y) < 200 || e.aggro) {
          e.started = e.aggro = true; e.target = p; bossStart(e);
          G.ui.toast('「——星鋼ノ廟ニ、生者ハ入ルベカラズ」');
          G.audio.sfx('roar');
        }
        return;
      }
      const t = e.target = pickTarget(e) || e.target;
      if (!t) return;
      const ratio = e.hp / e.hpMax;
      // フェーズ3: 機馬召喚(物質格納亜空間より/仕様の騏驎相当)
      if (ratio < 0.4 && !e.horseSummoned) {
        e.horseSummoned = true;
        G.ui.toast('亜空間が裂け、機馬が疾駆する!');
        G.audio.sfx('warp'); G.fx.shake(8);
        const h = create('mech_horse', e.x + 60, e.y, {});
        if (h) {
          h.aggro = true; h.target = G.player; h.rider = e;
          if (e.echo) { h.echo = true; h.hp = h.hpMax = Math.round(h.hpMax * 0.25); } // 記録から出た馬も、記録のうち
          G.world.add(h);
        }
      }
      // 剣波(扇状ボレー)
      e.waveCd = (e.waveCd || 3) - dt;
      if (e.waveCd <= 0) {
        e.waveCd = ratio < 0.6 ? 2.4 : 3.6;
        const a0 = G.U.angTo(e.x, e.y, t.x, t.y);
        for (let i = -2; i <= 2; i++) {
          G.Magic.spawnProj({
            side: 'enemy', x: e.x, y: e.y - 8, vx: Math.cos(a0 + i * 0.22) * 230, vy: Math.sin(a0 + i * 0.22) * 230,
            r: 6, dmg: e.atk * 0.7, color: '#94ecd8', life: 1.8, label: '剣波',
          });
        }
        G.audio.sfx('magic');
      }
      chaseAndLunge(e, dt, { lungeRange: 80, lungeSpd: 4.4, windup: 0.68, recover: 0.95, rest: 0.6, lungeMult: 1.5 });
    },

    mech_horse(e, dt) { // 機馬: ミサイル・レーザー乱射(仕様)
      const t = e.target = pickTarget(e) || e.target || G.player;
      if (!t) return;
      // 直線疾駆
      e.gallopT = (e.gallopT || 0) - dt;
      if (e.gallopT <= 0) {
        e.gallopT = G.U.rnd(1.8, 2.6);
        e.gallopDir = G.U.angTo(e.x, e.y, t.x, t.y) + G.U.rnd(-0.5, 0.5);
      }
      if (G.world.moveEntity(e, Math.cos(e.gallopDir) * effSpeed(e) * dt, Math.sin(e.gallopDir) * effSpeed(e) * dt)) {
        e.gallopDir += Math.PI * G.U.rnd(0.6, 1.4);
      }
      e.facing = e.gallopDir;
      contact(e, 0.8, '轢過');
      // ミサイル(緩追尾)
      e.missileCd = (e.missileCd || 2) - dt;
      if (e.missileCd <= 0) {
        e.missileCd = 2.8;
        for (let i = 0; i < 3; i++) {
          const a = G.U.rnd(Math.PI * 2);
          G.Magic.spawnProj({
            side: 'enemy', x: e.x, y: e.y - 10, vx: Math.cos(a) * 140, vy: Math.sin(a) * 140,
            r: 5, dmg: e.atk * 0.8, color: '#ff8c42', life: 2.6, label: 'ミサイル',
            onDie(px, py) { G.fx.burst(px, py, '#ff8c42', 8, 100); },
          });
        }
      }
      // レーザー(高速貫通)
      e.laserCd = (e.laserCd || 4) - dt;
      if (e.laserCd <= 0) {
        e.laserCd = 4.5;
        const a = G.U.angTo(e.x, e.y, t.x, t.y);
        G.Magic.spawnProj({
          side: 'enemy', x: e.x, y: e.y - 10, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520,
          r: 4, dmg: e.atk * 1.2, color: '#ff4a6b', life: 1.0, pierce: true, label: 'レーザー',
        });
        G.audio.sfx('thunder');
      }
    },

    rabbit_unique(e, dt) { // 月兎: 高知性。手を出さなければ話せる
      if (!e.hostile) {
        e.hopT = (e.hopT || 0) - dt;
        if (e.hopT <= 0) { e.hopT = G.U.rnd(1, 3); e.wanderDir = G.U.rnd(Math.PI * 2); }
        if (G.U.chance(0.4)) G.world.moveEntity(e, Math.cos(e.wanderDir) * 60 * dt, Math.sin(e.wanderDir) * 60 * dt);
        return;
      }
      // 敵対時: 恐るべき速度の斬撃
      const p = e.target = G.player;
      // 斬られ続けない: 間近で剣を振られると、横へ跳んで間合いを外し、すぐ斬り返す
      if (e.leapT > 0) {
        e.leapT -= dt;
        G.world.moveEntity(e, Math.cos(e.leapA) * 470 * dt, Math.sin(e.leapA) * 470 * dt);
        e.facing = G.U.angTo(e.x, e.y, p.x, p.y);
        if (e.leapT <= 0) { e.state = 'chase'; e.stateT = 0; e.combo = 0; e.restT = 0; }
        return;
      }
      e.leapCd = (e.leapCd === undefined ? 1.5 : e.leapCd) - dt;
      if (e.leapCd <= 0 && p.attackT > 0 && !(e.graceT > 0) && (e.state === 'chase' || e.state === 'recover') && G.U.dist(e.x, e.y, p.x, p.y) < 85) {
        const back = G.U.angTo(p.x, p.y, e.x, e.y);
        const s = G.U.chance(0.5) ? 1 : -1;
        const free = a => !G.world.solidAtPx(e.x + Math.cos(a) * 90, e.y + Math.sin(a) * 90, e);
        e.leapA = [back + s * 1.1, back - s * 1.1, back].find(free);
        if (e.leapA !== undefined) {
          e.leapT = 0.26; e.leapCd = e.hp < e.hpMax * 0.5 ? 2.2 : 3.2;
          G.fx.burst(e.x, e.y, '#e8e8ff', 8, 120); G.audio.sfx('dodge');
          return;
        }
      }
      chaseAndLunge(e, dt, { lungeRange: 120, lungeSpd: 6.5, windup: 0.42, combo: 2, comboWindup: 0.3, recover: 0.75, rest: 0.4, prowl: 0.8, lungeMult: 1.6 });
    },
  };
  AIS.shadow_wolf = AIS.wolf_unique; // 影も同じ挙動(弱体・呪印強化は死亡処理側)

  const bossStart = e => {
    if (!(G.Boss && G.Boss.rival(e))) G.world.bossActive = e; // 呼び出された残響などに、戦っている主の名の帯を渡さない
    G.audio.setMood('boss');
    if (G.Boss) G.Boss.meet(e); // 登場の場面
  };

  const spawnPoisonPool = (x, y, dps) => {
    G.world.add({
      kind: 'hazard', x, y, r: 30, t: 0, dur: 7, dead: false, zOrder: -10,
      update(dt) {
        this.t += dt;
        if (this.t > this.dur) { this.dead = true; return; }
        const p = G.player;
        this.tick = (this.tick || 0) - dt;
        if (!p.dead && this.tick <= 0 && G.U.dist(this.x, this.y, p.x, p.y) < this.r && !p.airborne) {
          this.tick = 0.8;
          G.Combat.hitPlayer(dps, { pure: true, label: '毒沼' });
          p.applyStatus({ type: 'poison', dur: 3, dps: 3 });
        }
      },
      draw(ctx, cam) {
        const a = Math.min(1, this.t * 2) * Math.min(1, (this.dur - this.t));
        ctx.fillStyle = `rgba(130,190,90,${0.35 * a})`;
        ctx.beginPath(); ctx.arc(this.x - cam.x, this.y - cam.y, this.r, 0, 7); ctx.fill();
        ctx.fillStyle = `rgba(163,224,126,${0.5 * a})`;
        for (let i = 0; i < 3; i++) {
          const bx = this.x + Math.sin(this.t * 2 + i * 2.1) * this.r * 0.5;
          const by = this.y + Math.cos(this.t * 1.7 + i * 1.3) * this.r * 0.4;
          ctx.beginPath(); ctx.arc(bx - cam.x, by - cam.y, 3, 0, 7); ctx.fill();
        }
      },
    });
  };

  // ---- 生成 ----
  const create = (defId, x, y, opt = {}) => {
    const def = G.DATA.enemies[defId];
    if (!def) { console.error('enemy def not found:', defId); return null; }
    const e = {
      kind: 'enemy', defId, def, x, y, r: def.r || 10,
      hp: def.hp, hpMax: def.hp, atk: def.atk || 8, speed: def.speed || 70,
      facing: G.U.rnd(Math.PI * 2), state: 'idle', stateT: 0,
      aggro: false, target: null, dead: false,
      home: { x, y }, wanderT: 0, wanderDir: null,
      kbx: 0, kby: 0, contactCd: 0, stunT: 0, slowT: 0, burn: null,
      dormant: def.ai === 'scorpion', untargetable: false,
      pack: def.ai === 'packhound' ? opt.pack : null,
      wild: !!opt.spawnRec, // 土地に湧いた物(呼び出された物ではない)
      strafeDir: G.U.chance(0.5) ? 1 : -1,
      spawnT: 0,
      onNoise(nx, ny) {
        if (this.dormant) { // 振動感知で集団覚醒(仕様: 晶殻蠍)
          this.dormant = false; this.aggro = true; this.target = G.player; this.state = 'chase';
          G.fx.burst(this.x, this.y, '#8cdcff', 10, 110);
          if (!G.Enemy._scorpToast) { G.Enemy._scorpToast = true; G.ui.toast('水晶が…動いた!? 振動で目を覚ましたようだ'); }
        } else if (!this.aggro && this.def.ai !== 'rabbit_unique' && G.U.dist(nx, ny, this.x, this.y) < 200) {
          const t = pickTarget(this);
          if (t) { this.aggro = true; this.target = t; this.state = 'chase'; }
        }
      },
      onHit(o) {
        this.calmT = 0;
        if (this.dormant) this.onNoise(this.x, this.y);
        if (this.def.ai === 'rabbit_unique' && !this.hostile) {
          this.hostile = true;
          G.ui.toast('月兎の眼が細まる——それは、やってはいけないことだった');
          bossStart(this);
        }
        if (this.def.ai === 'dragon' && !this.hostile) {
          this.hostile = true; this.aggro = true; this.target = G.player;
          G.ui.toast('「——良イ。選ンダノハ汝ダ。ナラバ調停者トシテ、全力デ応エヨウ」');
          G.audio.sfx('roar'); G.fx.shake(9);
          bossStart(this);
        }
        if (this.guarded && o && !o.critLock) this.hp += Math.min(this.hpMax - this.hp, 0); // 表示用のみ
      },
      escape(msg, title) {
        const go = () => this.vanish(msg, title);
        if (!G.Boss || !G.Boss.leave(this, go)) go(); // 主は、去る姿を見せてから
      },
      vanish(msg, title) {
        this.dead = true;
        for (const rec of G.world.S.spawnRecs) rec.alive.delete(this);
        if (G.world.bossActive === this) { G.world.bossActive = null; G.audio.setMood(G.world.zone.mood || 'field'); }
        G.fx.burst(this.x, this.y, '#5a4a7a', 20, 150);
        if (title) G.ui.banner(title);
        if (msg) G.ui.toast(msg);
        G.quests.fire('escape', { id: this.defId });
      },
      die() {
        this.dead = true;
        G.audio.sfx('die');
        G.fx.burst(this.x, this.y - 6, this.def.color || '#ff6b6b', 16, 150);
        G.fx.ring(this.x, this.y, '#fff', 30, 0.3);
        G.player.kills++;
        // 報酬を渡し終えてから世界フラグを立てて保存する(逆だと、直後に閉じた人は一点物を二度と取れない)
        const big = this.def.boss || this.def.unique || this.def.deathFlag;
        G.world.onEnemyDeath(this);
        if (big) G.game.claimLoot();
        if (G.Boss) G.Boss.fall(this); // 最期の場面
        if (big) { // 主が斃れたら、呼び出された者も撃たれた弾も消える(勝ったあとに傷を負わない)
          const p = G.player;
          for (const x of G.world.entities) if (x.kind === 'hazard' || x.threat) x.dead = true; // 毒の沼と、これから落ちる一撃も
          p.statusEf = {};
          p.invulnT = Math.max(p.invulnT || 0, 1.5);
          const mine = x => x && (x === this || x.master === this || x.rider === this);
          for (const x of G.world.entities) if (!x.dead && x !== this && (mine(x.master) || mine(x.rider) || x.kind === 'eproj')) { x.dead = true; G.fx.burst(x.x, x.y - 6, x.color || (x.def && x.def.color) || '#94ecd8', 8, 90); }
        }
        if (this.def.deathFlag && G.R3D && G.R3D.full) G.ui.holdWorldChange(3.3); // 倒れる姿を見せてから知らせる
        if (this.def.deathFlag) G.quests.setWorldFlag(this.def.deathFlag);
        if (big) G.game.autosave();
      },
      update(dt) {
        this.spawnT += dt;
        if (this.stunImm > 0) this.stunImm -= dt;
        if (G.Boss) {
          G.Boss.tend(this, dt);
          if (this.stunT <= 0 && (G.Boss.held(this, dt) || G.Boss.shoo(this, dt))) return;
        }
        if (this.stunT > 0) { this.stunT -= dt; return; }
        if (this.calmT > 0) { this.calmT -= dt; return; } // 餌を食べて、おとなしくしている(仲間にする途中)
        if (this.slowT > 0) this.slowT -= dt;
        if (this.contactCd > 0) this.contactCd -= dt;
        if (this.flinchT > 0) this.flinchT -= dt;
        // 延焼
        if (this.burn) {
          this.burn.t -= dt; this.burn.acc = (this.burn.acc || 0) + dt;
          if (this.burn.acc >= 0.8) {
            this.burn.acc -= 0.8;
            this.hp -= this.burn.dps;
            G.fx.float(this.x, this.y - 20, Math.round(this.burn.dps), { color: '#ff8c42', size: 11 });
            if (this.hp <= 0 && !this.dead) { this.die(); return; }
          }
          if (this.burn.t <= 0) this.burn = null;
        }
        // ノックバック減衰
        if (this.kbx || this.kby) {
          if (!this.def.noKnockback) G.world.moveEntity(this, this.kbx * dt, this.kby * dt);
          this.kbx *= Math.pow(0.001, dt); this.kby *= Math.pow(0.001, dt);
          if (Math.abs(this.kbx) < 4 && Math.abs(this.kby) < 4) { this.kbx = 0; this.kby = 0; }
        }
        // 斬られてひるんでいる間は足が止まる。振りかぶった後は止まらない(とどめの一撃だけが崩せる: Combat)
        if (this.flinchT > 0 && this.state !== 'windup' && this.state !== 'lunge') return;
        const fn = AIS[this.def.ai || 'mob'];
        if (fn) fn(this, dt);
      },
      draw(ctx, cam) { drawEnemy(ctx, cam, this); },
    };
    // 被ダメ増加(統率崩壊)フック: Combat側でe.vulnerable参照するため保持
    return e;
  };

  // ---- 描画 ----
  // 体は「陰影と輪郭のついた球」と、輪郭線つきの面で組む。原点=敵の位置、S=半径、足元はおよそ y=+S*0.7
  const INK = 'rgba(20,14,26,.74)';
  const SP = G.Sprite;
  const poly = (ctx, pts, fill, lw = 1.5) => {
    ctx.beginPath(); pts.forEach(([a, b], i) => i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill(); if (lw) { ctx.lineJoin = 'round'; ctx.lineWidth = lw; ctx.strokeStyle = INK; ctx.stroke(); }
  };
  // 縦のぼかし塗り(色と高さごとに一度だけ作る)
  const vgrad = (ctx, hex, y0, y1, hi = 0.28, lo = -0.32) => SP.memoGrad(`v${hex}${y0 | 0}_${y1 | 0}`, () => {
    const g = ctx.createLinearGradient(0, y0 | 0, 0, y1 | 0); g.addColorStop(0, SP.shade(hex, hi)); g.addColorStop(0.55, SP.shade(hex, 0)); g.addColorStop(1, SP.shade(hex, lo)); return g;
  });
  const limb = (ctx, pts, w, hex, f = 0) => { // 縁取りのある手足
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); pts.forEach(([a, b], i) => i ? ctx.lineTo(a, b) : ctx.moveTo(a, b));
    ctx.lineWidth = w + 2.4; ctx.strokeStyle = INK; ctx.stroke(); ctx.lineWidth = w; ctx.strokeStyle = SP.shade(hex, f); ctx.stroke();
  };
  const eyeGlow = (ctx, x, y, r, hex) => { // 光る眼: 淡い光+芯
    ctx.globalAlpha *= 0.38; ctx.fillStyle = hex; ctx.beginPath(); ctx.arc(x, y, r * 2.1, 0, 7); ctx.fill(); ctx.globalAlpha /= 0.38;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.42, 0, 7); ctx.fill();
  };
  const cuteEyes = (ctx, x, y, gap, r, hex, fx, fy, angry) => { // 白目+瞳。怒ると眉が寄る
    for (const s of [-1, 1]) {
      const ex = x + fx * r * 0.9 + s * gap, ey = y + fy * r * 0.5;
      ctx.fillStyle = '#fffdf4'; ctx.beginPath(); ctx.ellipse(ex, ey, r, r * 1.18, 0, 0, 7); ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = INK; ctx.stroke();
      ctx.fillStyle = hex; ctx.beginPath(); ctx.arc(ex + fx * r * 0.32, ey + fy * r * 0.3, r * 0.62, 0, 7); ctx.fill();
      ctx.fillStyle = '#1a1420'; ctx.beginPath(); ctx.arc(ex + fx * r * 0.36, ey + fy * r * 0.34, r * 0.34, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(ex + fx * r * 0.2 - r * 0.25, ey - r * 0.35, r * 0.24, 0, 7); ctx.fill();
      if (angry) { ctx.lineWidth = 1.8; ctx.strokeStyle = 'rgba(24,16,28,.9)'; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(ex + s * r * 1.2, ey - r * 1.7); ctx.lineTo(ex - s * r * 0.9, ey - r * 0.95); ctx.stroke(); }
    }
  };
  const aura = (ctx, S, rgb, t) => { // 七凶星: 足元から立ちのぼる気
    for (let i = 0; i < 6; i++) {
      const f = (t * 0.7 + i / 6) % 1, a = i * 2.4;
      ctx.fillStyle = `rgba(${rgb},${0.34 * (1 - f)})`;
      const x = Math.cos(a) * S * 1.25, y = S * 0.5 + Math.sin(a) * S * 0.35 - f * S * 2.6, w = S * 0.26 * (1 - f * 0.6);
      ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x, y - w * 4.5, x + Math.sin(t * 4 + i) * 3, y - w * 5); ctx.quadraticCurveTo(x + w * 0.6, y - w * 2, x + w, y); ctx.closePath(); ctx.fill();
    }
  };

  // C(hex): 攻撃の溜め中は白く光らせる / fx,fy: 向き / m: 左右の向き
  const PAINT = {
    wolf(ctx, e, S, C, t, fx, fy, m) {
      const col = C(e.def.color || '#8a6a4a'), run = e.aggro && (e.state === 'chase' || e.state === 'lunge');
      const g = run ? Math.sin(t * 18 + e.x * 0.1) : Math.sin(t * 2 + e.x * 0.1) * 0.15, by = -S * 0.75 + Math.abs(g) * -1.6;
      if (e.def.unique) aura(ctx, S, '150,90,230', t);
      ctx.scale(m, 1);
      const leg = (x, p, dk) => limb(ctx, [[x, by + S * 0.3], [x + p * S * 0.34 + S * 0.05, by + S * 0.95], [x + p * S * 0.55, S * 0.62]], S * 0.26, col, dk ? -0.38 : -0.08);
      leg(-S * 0.72, -g, 1); leg(S * 0.58, g, 1);
      // 尾
      const sw = Math.sin(t * (run ? 12 : 3)) * S * 0.18;
      ctx.beginPath(); ctx.moveTo(-S * 1.0, by - S * 0.2); ctx.quadraticCurveTo(-S * 1.7, by - S * 0.9 + sw, -S * 2.25, by - S * 0.55 + sw); ctx.quadraticCurveTo(-S * 1.7, by + S * 0.05 + sw, -S * 0.95, by + S * 0.25); ctx.closePath();
      ctx.fillStyle = vgrad(ctx, col, by - S, by + S * 0.4); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.stroke();
      SP.ball(ctx, -S * 0.55, by, S * 0.78, S * 0.68, col); SP.ball(ctx, S * 0.32, by - S * 0.08, S * 0.86, S * 0.76, col);
      leg(-S * 0.42, g, 0); leg(S * 0.85, -g, 0);
      // 首の毛並み
      poly(ctx, [[S * 0.1, by - S * 0.72], [S * 0.62, by - S * 1.22], [S * 1.25, by - S * 0.95], [S * 1.18, by + S * 0.12], [S * 0.86, by + S * 0.02], [S * 0.74, by + S * 0.42], [S * 0.5, by + S * 0.1], [S * 0.28, by + S * 0.3], [S * 0.2, by - S * 0.1]], vgrad(ctx, col, by - S * 1.2, by + S * 0.4, 0.34, -0.2));
      const hx = S * 1.2, hy = by - S * 0.78;
      poly(ctx, [[hx - S * 0.42, hy - S * 0.36], [hx - S * 0.36, hy - S * 1.06], [hx + S * 0.04, hy - S * 0.42]], SP.shade(col, -0.2));
      SP.ball(ctx, hx, hy, S * 0.56, S * 0.52, col);
      poly(ctx, [[hx + S * 0.28, hy - S * 0.2], [hx + S * 0.98, hy + S * 0.08], [hx + S * 0.92, hy + S * 0.3], [hx + S * 0.2, hy + S * 0.42]], vgrad(ctx, col, hy - S * 0.3, hy + S * 0.5, 0.42, -0.05));
      ctx.fillStyle = '#1a1218'; ctx.beginPath(); ctx.arc(hx + S * 0.95, hy + S * 0.1, S * 0.12, 0, 7); ctx.fill();
      if (e.aggro) poly(ctx, [[hx + S * 0.5, hy + S * 0.32], [hx + S * 0.6, hy + S * 0.56], [hx + S * 0.7, hy + S * 0.3]], '#fffaf0', 0.8); // 牙
      poly(ctx, [[hx - S * 0.12, hy - S * 0.38], [hx + S * 0.06, hy - S * 1.1], [hx + S * 0.34, hy - S * 0.3]], vgrad(ctx, col, hy - S, hy));
      eyeGlow(ctx, hx + S * 0.24, hy - S * 0.08, S * 0.13 + 0.4, e.def.eyeColor || '#ffd75e');
    },
    snake(ctx, e, S, C, t, fx, fy, m) {
      const col = C(e.def.color || '#6a8a3a'), dark = C(e.def.ai === 'boss_snake' ? '#56742e' : e.def.color || '#56742e');
      if (e.def.ai === 'tentacle') { // 海面から突き出す触手
        for (let i = 7; i >= 0; i--) { const k = 7 - i, q = k / 7, x = Math.sin(t * 2 + q * 3 + e.x) * q * S * 0.9, y = S * 0.4 - q * S * 3.1, r = S * (0.78 - q * 0.5);
          SP.ball(ctx, x, y, r, r * 0.94, col); if (k > 0 && k < 7) for (const s of [-1, 1]) { ctx.fillStyle = 'rgba(190,220,255,.75)'; ctx.beginPath(); ctx.ellipse(x + s * r * 0.35, y + r * 0.25, r * 0.17, r * 0.22, 0, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(20,30,60,.6)'; ctx.beginPath(); ctx.arc(x + s * r * 0.35, y + r * 0.27, r * 0.08, 0, 7); ctx.fill(); } }
        return;
      }
      const boss = !!e.def.boss;
      const N = boss ? 26 : 18, gap = S * (boss ? 0.15 : 0.17), cut = boss && e.kind !== 'enemy'; // 登場演出は決めたとぐろの形で描く
      if (!cut && !e.body) { const sd = fx < 0 ? 1 : -1; e.body = Array.from({ length: N }, (_, i) => ({ x: e.x + sd * i * gap * 0.92, y: e.y + (1 - Math.cos(i * 0.42)) * S * 0.34 })); }
      const tr = cut ? e.trail || [] : e.body, n = tr.length;
      if (!cut) { // 這った跡を体がたどる(止まっていても胴体は残る)
        const d = Math.hypot(e.x - tr[0].x, e.y - tr[0].y);
        if (d > gap) { tr.unshift({ x: e.x, y: e.y }); if (tr.length > N) tr.pop(); }
      }
      for (let i = n - 1; i >= 0; i -= 2) { // 尾から頭へ
        const sg = tr[i], x = sg.x - e.x, y = sg.y - e.y - S * 0.3, q = 1 - i / Math.max(1, n), r = S * (0.30 + 0.62 * Math.sqrt(q));
        ctx.fillStyle = 'rgba(0,0,0,.20)'; ctx.beginPath(); ctx.ellipse(x, y + r * 0.85, r * 0.95, r * 0.4, 0, 0, 7); ctx.fill();
        SP.ball(ctx, x, y, r, r * 0.9, i % 4 < 2 ? col : dark);
        poly(ctx, [[x - r * 0.42, y - r * 0.42], [x, y - r * 0.82], [x + r * 0.42, y - r * 0.42], [x, y - r * 0.05]], boss ? '#d8b84a' : 'rgba(240,230,160,.55)', 0.8);
        if (boss && i % 4 < 2 && q > 0.25) poly(ctx, [[x - r * 0.18, y - r * 0.78], [x + r * 0.05, y - r * 1.32], [x + r * 0.24, y - r * 0.76]], '#e8dcb0', 1);
      }
      const hy = -S * 0.55, o = S * 0.5;
      SP.ball(ctx, 0, hy, S * 1.08, S * 0.98, col);
      if (boss) for (const s of [-1, 1]) poly(ctx, [[s * S * 0.42, hy - S * 0.62], [s * S * 1.05, hy - S * 1.55], [s * S * 0.86, hy - S * 0.45]], vgrad(ctx, '#efe2b8', hy - S * 1.5, hy - S * 0.4), 1.4); // 角
      const nx = fx * o, ny = hy + S * 0.22 + fy * o * 0.6;
      if (Math.sin(t * 5) > 0.2) { // 舌
        const lx = nx + fx * S * 1.2, ly = ny + S * 0.2 + fy * S * 0.7; ctx.strokeStyle = '#ff5a6a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(nx + fx * S * 0.5, ny + S * 0.15); ctx.lineTo(lx, ly); ctx.lineTo(lx + 4, ly + 4); ctx.moveTo(lx, ly); ctx.lineTo(lx - 4 * m, ly + 5); ctx.stroke();
      }
      if (fy > -0.5) {
        SP.ball(ctx, nx, ny, S * 0.72, S * 0.52, C(boss ? '#8aa850' : e.def.color || '#6a8a3a')); // 鼻先
        ctx.fillStyle = INK; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(nx + s * S * 0.2, ny - S * 0.12, S * 0.07, 0, 7); ctx.fill(); }
        ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.beginPath(); ctx.moveTo(nx - S * 0.5, ny + S * 0.12); ctx.quadraticCurveTo(nx, ny + S * 0.42, nx + S * 0.5, ny + S * 0.12); ctx.stroke();
        for (const s of [-1, 1]) poly(ctx, [[nx + s * S * 0.34 - S * 0.09, ny + S * 0.2], [nx + s * S * 0.34, ny + S * 0.55], [nx + s * S * 0.34 + S * 0.09, ny + S * 0.2]], '#fffaf0', 0.9);
        for (const s of [-1, 1]) { const x = fx * S * 0.3 + s * S * 0.44, y = hy - S * 0.22; // 縦長の瞳
          ctx.fillStyle = '#ffd23e'; ctx.beginPath(); ctx.ellipse(x, y, S * 0.21, S * 0.25, s * 0.25, 0, 7); ctx.fill(); ctx.lineWidth = 1.3; ctx.strokeStyle = INK; ctx.stroke();
          ctx.fillStyle = '#2a0c0c'; ctx.beginPath(); ctx.ellipse(x + fx * S * 0.05, y, S * 0.055, S * 0.19, 0, 0, 7); ctx.fill();
          ctx.lineWidth = S * 0.12; ctx.strokeStyle = SP.shade(col, -0.5); ctx.beginPath(); ctx.moveTo(x + s * S * 0.26, y - S * 0.34); ctx.lineTo(x - s * S * 0.2, y - S * 0.2); ctx.stroke(); }
      }
    },
    scorpion(ctx, e, S, C, t, fx, fy, m) {
      const col = C(e.def.color || '#5a7a9a'), w = e.aggro ? Math.sin(t * 16) : 0;
      ctx.scale(m, 1);
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) limb(ctx, [[-S * 0.5 + i * S * 0.45, 0], [-S * 0.7 + i * S * 0.5 + w * s * (i % 2 ? 1.5 : -1.5), s < 0 ? -S * 0.5 : S * 0.35], [-S * 0.8 + i * S * 0.55, s < 0 ? -S * 0.1 : S * 0.78]], S * 0.13, col);
      for (let i = 0; i < 6; i++) { const q = i / 5, a = q * 2.3; SP.ball(ctx, -S * 0.9 - Math.sin(a) * S * 0.75, -S * 0.3 - (1 - Math.cos(a)) * S * 1.15, S * (0.36 - q * 0.14), S * (0.34 - q * 0.13), col); } // 尾
      const tx = -S * 0.9 - Math.sin(2.3) * S * 0.75, ty = -S * 0.3 - (1 - Math.cos(2.3)) * S * 1.15;
      poly(ctx, [[tx - S * 0.2, ty - S * 0.1], [tx + S * 0.72, ty + S * 0.1 + Math.sin(t * 5) * 2], [tx + S * 0.02, ty - S * 0.42]], '#a8ecff', 1.2);
      SP.ball(ctx, -S * 0.45, -S * 0.25, S * 0.72, S * 0.55, col); SP.ball(ctx, S * 0.3, -S * 0.25, S * 0.78, S * 0.6, col);
      for (const [x, h, k] of [[-S * 0.62, 0.9, 0.24], [-S * 0.12, 1.35, 0.3], [S * 0.36, 0.95, 0.24]]) { poly(ctx, [[x - S * k, -S * 0.48], [x - S * 0.06, -S * (0.5 + h)], [x + S * k, -S * 0.46]], vgrad(ctx, '#8ce0ff', -S * 1.9, -S * 0.4, 0.55, -0.25), 1.2); ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.beginPath(); ctx.moveTo(x - S * k * 0.6, -S * 0.52); ctx.lineTo(x - S * 0.06, -S * (0.45 + h)); ctx.lineTo(x - S * 0.02, -S * 0.52); ctx.fill(); }
      for (const s of [-1, 1]) { const y = s < 0 ? -S * 0.55 : S * 0.25, cx = S * 1.45 + Math.sin(t * 3 + s) * 1.4; limb(ctx, [[S * 0.7, -S * 0.15], [S * 1.1, y]], S * 0.18, col); SP.ball(ctx, cx, y, S * 0.36, S * 0.28, col);
        poly(ctx, [[cx + S * 0.12, y - S * 0.2], [cx + S * 0.66, y - S * 0.26], [cx + S * 0.3, y]], SP.shade(col, 0.2), 1.1); poly(ctx, [[cx + S * 0.12, y + S * 0.2], [cx + S * 0.62, y + S * 0.18], [cx + S * 0.3, y + S * 0.02]], SP.shade(col, 0.05), 1.1); }
      for (const y of [-0.42, -0.14]) eyeGlow(ctx, S * 0.86, y * S, S * 0.09 + 0.4, '#ff6a5a');
    },
    tree(ctx, e, S, C, t) {
      const bark = C('#6b4c32'), leaf = C(e.def.color || '#4a6a3a'), sw = Math.sin(t * 1.6) * S * 0.08;
      for (const s of [-1, 1]) { limb(ctx, [[s * S * 0.2, S * 0.3], [s * S * 0.62, S * 0.5], [s * S * 0.95, S * 0.72]], S * 0.24, bark); limb(ctx, [[s * S * 0.35, -S * 0.75], [s * S * 0.95, -S * 1.0 + sw * s], [s * S * 1.2, -S * 0.55 + sw * s]], S * 0.2, bark);
        for (const a of [-0.5, 0.1, 0.7]) limb(ctx, [[s * S * 1.2, -S * 0.55 + sw * s], [s * S * (1.2 + Math.cos(a) * 0.32), -S * 0.55 + sw * s + Math.sin(a) * S * 0.42]], S * 0.09, bark); }
      poly(ctx, [[-S * 0.48, S * 0.62], [-S * 0.4, -S * 0.4], [-S * 0.52, -S * 1.5], [S * 0.52, -S * 1.5], [S * 0.38, -S * 0.4], [S * 0.5, S * 0.62]], vgrad(ctx, bark, -S * 1.5, S * 0.6, 0.12, -0.38), 1.6);
      ctx.strokeStyle = 'rgba(30,16,8,.4)'; ctx.lineWidth = 1.2; for (const x of [-0.26, 0.24]) { ctx.beginPath(); ctx.moveTo(x * S, -S * 0.1); ctx.quadraticCurveTo(x * S * 0.7, S * 0.2, x * S * 1.2, S * 0.55); ctx.stroke(); }
      for (const [x, y, r] of [[-0.78, -1.75, 0.62], [0.78, -1.75, 0.62], [-0.36, -2.25, 0.66], [0.42, -2.2, 0.62], [0, -1.72, 0.74]]) SP.ball(ctx, x * S + sw, y * S, r * S, r * S * 0.86, leaf);
      // 怨嗟の貌
      ctx.fillStyle = '#1c0e08'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * S * 0.21, -S * 0.72, S * 0.17, S * 0.2, s * 0.35, 0, 7); ctx.fill(); }
      for (const s of [-1, 1]) eyeGlow(ctx, s * S * 0.2, -S * 0.7, S * 0.08 + 0.5, '#ffc23e');
      ctx.fillStyle = '#1c0e08'; ctx.beginPath(); ctx.moveTo(-S * 0.3, -S * 0.32); ctx.lineTo(-S * 0.12, -S * 0.42); ctx.lineTo(0, -S * 0.3); ctx.lineTo(S * 0.14, -S * 0.42); ctx.lineTo(S * 0.3, -S * 0.3); ctx.quadraticCurveTo(0, S * 0.14, -S * 0.3, -S * 0.32); ctx.fill();
    },
    ghost(ctx, e, S, C, t, fx, fy, m) { // 亡霊の鎧武者
      const arm = C('#39495e'), trim = C('#c8a04a'), wisp = '#5fd8c8', bob = Math.sin(t * 2.4) * 2, ey = e.def.eyeColor || '#94ecd8';
      aura(ctx, S * 0.95, '90,220,200', t);
      ctx.translate(0, bob);
      for (let i = 0; i < 5; i++) { const x = (i - 2) * S * 0.3, l = S * (0.75 + 0.2 * Math.sin(t * 5 + i * 1.7)); ctx.fillStyle = `rgba(110,226,208,${0.55 - Math.abs(i - 2) * 0.1})`; ctx.beginPath(); ctx.moveTo(x - S * 0.24, -S * 0.25); ctx.quadraticCurveTo(x - S * 0.1, l * 0.5, x + Math.sin(t * 4 + i) * 3, l); ctx.quadraticCurveTo(x + S * 0.16, l * 0.4, x + S * 0.24, -S * 0.25); ctx.fill(); }
      const sx = m, ka = Math.atan2(fy, Math.abs(fx)), sway = Math.sin(t * 2) * 0.06;
      for (let k = -2; k <= 2; k++) poly(ctx, [[k * S * 0.3 - S * 0.17, -S * 0.62], [k * S * 0.3 + S * 0.17, -S * 0.62], [k * S * 0.36 + S * 0.2, S * 0.02], [k * S * 0.36 - S * 0.2, S * 0.02]], vgrad(ctx, arm, -S * 0.7, S * 0.1), 1.2); // 草摺
      poly(ctx, [[-S * 0.62, -S * 1.42], [S * 0.62, -S * 1.42], [S * 0.72, -S * 0.52], [-S * 0.72, -S * 0.52]], vgrad(ctx, arm, -S * 1.45, -S * 0.5, 0.34, -0.3), 1.6);
      ctx.fillStyle = trim; for (const y of [-1.12, -0.84, -0.58]) ctx.fillRect(-S * 0.62, y * S, S * 1.24, 1.8);
      for (const s of [-1, 1]) { poly(ctx, [[s * S * 0.55, -S * 1.5], [s * S * 1.2, -S * 1.28], [s * S * 1.26, -S * 0.66], [s * S * 0.62, -S * 0.78]], vgrad(ctx, arm, -S * 1.5, -S * 0.6, 0.4, -0.25), 1.5); ctx.strokeStyle = trim; ctx.lineWidth = 1.5; for (const k of [0.35, 0.7]) { ctx.beginPath(); ctx.moveTo(s * S * 0.58, -S * (1.5 - k * 0.72)); ctx.lineTo(s * S * 1.23, -S * (1.28 - k * 0.6)); ctx.stroke(); } }
      // 刀
      ctx.save(); ctx.scale(sx, 1); ctx.translate(S * 0.95, -S * 0.62); ctx.rotate(ka - 0.35 + sway);
      poly(ctx, [[0, -2.2], [S * 1.7, -3.4], [S * 2.05, -5.4], [S * 1.75, 0.2], [0, 1.6]], vgrad(ctx, '#dfeef4', -5, 2, 0.5, -0.2), 1.2); ctx.fillStyle = 'rgba(120,236,216,.55)'; ctx.fillRect(2, -0.4, S * 1.6, 1.1);
      ctx.fillStyle = trim; ctx.fillRect(-1.5, -4.5, 3, 8); limb(ctx, [[-2, 0], [-S * 0.55, 1]], 2.6, '#5a2430'); ctx.restore();
      SP.ball(ctx, sx * S * 0.9, -S * 0.6, S * 0.22, S * 0.2, arm);
      // 兜と面頬
      const hy = -S * 1.72; poly(ctx, [[-S * 0.42, hy - S * 0.02], [S * 0.42, hy - S * 0.02], [S * 0.36, hy + S * 0.42], [0, hy + S * 0.6], [-S * 0.36, hy + S * 0.42]], C('#1c2230'), 1.4);
      ctx.strokeStyle = 'rgba(160,190,200,.6)'; ctx.lineWidth = 1.1; for (const k of [-0.18, 0, 0.18]) { ctx.beginPath(); ctx.moveTo(k * S, hy + S * 0.32); ctx.lineTo(k * S * 0.8, hy + S * 0.5); ctx.stroke(); }
      for (const s of [-1, 1]) eyeGlow(ctx, s * S * 0.17 + fx * 1.6, hy + S * 0.15, S * 0.075 + 0.6, ey);
      poly(ctx, [[-S * 0.92, hy + S * 0.34], [-S * 0.56, hy - S * 0.2], [S * 0.56, hy - S * 0.2], [S * 0.92, hy + S * 0.34], [S * 0.5, hy + S * 0.05], [-S * 0.5, hy + S * 0.05]], vgrad(ctx, arm, hy - S * 0.3, hy + S * 0.4), 1.4);
      ctx.beginPath(); ctx.arc(0, hy - S * 0.02, S * 0.56, Math.PI, 0); ctx.closePath(); ctx.fillStyle = vgrad(ctx, arm, hy - S * 0.6, hy, 0.45, -0.2); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-S * 0.72, hy - S * 0.78); ctx.quadraticCurveTo(0, hy + S * 0.36, S * 0.72, hy - S * 0.78); ctx.quadraticCurveTo(0, hy - S * 0.02, -S * 0.72, hy - S * 0.78); ctx.fillStyle = C('#f0cc58'); ctx.fill(); ctx.lineWidth = 1.2; ctx.stroke(); // 三日月の前立て
    },
    lich(ctx, e, S, C, t, fx, fy, m) {
      const id = e.defId, boss = !!e.def.boss, robe = C(e.def.color || '#4a3860'), eye = e.def.eyeColor || '#b88cff', bob = Math.sin(t * 2.2 + e.x) * 1.6;
      const conductor = id === 'cantabile', archive = id === 'archive', golem = id === 'rust_walker';
      if (e.def.unique) aura(ctx, S, archive ? '90,220,210' : '180,110,240', t);
      ctx.translate(0, bob);
      if (archive) for (let i = 0; i < 6; i++) { // 周囲を巡る記録の頁
        const a = t * 0.9 + i * 1.047, x = Math.cos(a) * S * 1.75, y = -S * 0.95 + Math.sin(a) * S * 0.55; ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(a * 2) * 0.35); ctx.globalAlpha *= Math.sin(a) < 0 ? 0.45 : 0.95; ctx.fillStyle = '#d8fff6'; ctx.fillRect(-S * 0.17, -S * 0.22, S * 0.34, S * 0.44); ctx.fillStyle = 'rgba(30,110,110,.75)'; for (let k = 0; k < 3; k++) ctx.fillRect(-S * 0.12, -S * 0.15 + k * S * 0.12, S * 0.24, 1.2); ctx.restore(); }
      // 裾の裂けた衣
      const hem = []; for (let i = 0; i <= 8; i++) hem.push([S * 0.86 - i * S * 0.215, S * (0.62 + (i % 2 ? -0.16 : 0.06)) + Math.sin(t * 3 + i) * 1.2]);
      ctx.beginPath(); ctx.moveTo(-S * 0.42, -S * 1.2); ctx.quadraticCurveTo(-S * 0.62, -S * 0.4, -S * 0.86, hem[8][1]); for (let i = 7; i >= 0; i--) ctx.lineTo(hem[i][0], hem[i][1]); ctx.quadraticCurveTo(S * 0.62, -S * 0.4, S * 0.42, -S * 1.2); ctx.closePath();
      ctx.fillStyle = vgrad(ctx, robe, -S * 1.25, S * 0.7, 0.26, -0.45); ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = INK; ctx.stroke();
      ctx.strokeStyle = conductor || archive ? (archive ? '#7fe8d8' : '#e8c860') : 'rgba(255,255,255,.16)'; ctx.lineWidth = conductor || archive ? 1.8 : 1.2; ctx.beginPath(); ctx.moveTo(-S * 0.1, -S * 1.1); ctx.quadraticCurveTo(-S * 0.16, -S * 0.2, -S * 0.24, S * 0.52); ctx.moveTo(S * 0.1, -S * 1.1); ctx.quadraticCurveTo(S * 0.16, -S * 0.2, S * 0.24, S * 0.52); ctx.stroke();
      // 腕と得物
      const bone = golem ? C('#9a7a5c') : C('#e6dfd0'), beat = conductor ? Math.sin(t * 5.2) : Math.sin(t * 1.8) * 0.25, hx = m * S * 0.98, hy = -S * 0.72 - beat * S * 0.3;
      limb(ctx, [[-m * S * 0.36, -S * 0.98], [-m * S * 0.78, -S * 0.62], [-m * S * 0.86, -S * 0.36 + beat * 2]], S * 0.26, robe); SP.ball(ctx, -m * S * 0.88, -S * 0.3 + beat * 2, S * 0.15, S * 0.15, bone);
      const role = e.cloneRole || (e.def.ai === 'lich' ? 'sword' : conductor ? 'baton' : archive ? 'book' : 'none');
      ctx.lineCap = 'round';
      if (role === 'bow') { ctx.lineWidth = 3.6; ctx.strokeStyle = INK; ctx.beginPath(); ctx.arc(hx - m * 3, hy, S * 0.78, m > 0 ? -1.2 : Math.PI - 1.2, m > 0 ? 1.2 : Math.PI + 1.2); ctx.stroke(); ctx.lineWidth = 2; ctx.strokeStyle = '#d8c080'; ctx.stroke(); }
      if (role === 'staff') { limb(ctx, [[hx, S * 0.5], [hx, -S * 1.7]], 2.4, '#8a6a45'); eyeGlow(ctx, hx, -S * 1.85, S * 0.22, '#7ee0a3'); }
      if (role === 'sword') { ctx.save(); ctx.translate(hx, hy); ctx.scale(m, 1); ctx.rotate(-0.85); poly(ctx, [[0, -2], [S * 1.35, -1.5], [S * 1.6, 0], [S * 1.35, 1.6], [0, 2]], vgrad(ctx, '#dfe6ee', -2, 2, 0.4, -0.25), 1.2); ctx.fillStyle = '#c8a040'; ctx.fillRect(-1, -4.5, 2.6, 9); ctx.restore(); }
      if (role === 'baton') { limb(ctx, [[hx, hy], [hx + m * S * 0.75, hy - S * 0.55]], 1.6, '#fff4d8'); ctx.font = `bold ${S * 0.72 | 0}px serif`; ctx.textAlign = 'center'; for (let i = 0; i < 4; i++) { const a = t * 1.3 + i * 1.57; ctx.fillStyle = `rgba(226,190,255,${0.6 + 0.4 * Math.sin(a)})`; ctx.fillText(i % 2 ? '♪' : '♫', Math.cos(a) * S * 1.75, -S * 1.1 + Math.sin(a) * S * 0.5); } ctx.textAlign = 'left'; }
      if (role === 'book') { poly(ctx, [[hx - S * 0.4, hy - S * 0.2], [hx, hy - S * 0.05], [hx + S * 0.4, hy - S * 0.2], [hx + S * 0.4, hy + S * 0.22], [hx, hy + S * 0.38], [hx - S * 0.4, hy + S * 0.22]], '#eafff8', 1.4); ctx.strokeStyle = 'rgba(30,110,110,.7)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(hx, hy - S * 0.05); ctx.lineTo(hx, hy + S * 0.38); ctx.stroke(); }
      limb(ctx, [[m * S * 0.36, -S * 0.98], [m * S * 0.74, -S * 0.72], [hx, hy]], S * 0.26, robe); SP.ball(ctx, hx, hy, S * 0.16, S * 0.16, bone);
      // 頭
      const y = -S * 1.52;
      if (!conductor) { ctx.beginPath(); ctx.moveTo(-S * 0.66, y + S * 0.62); ctx.quadraticCurveTo(-S * 0.78, y - S * 0.62, 0, y - S * 0.86); ctx.quadraticCurveTo(S * 0.78, y - S * 0.62, S * 0.66, y + S * 0.62); ctx.closePath(); ctx.fillStyle = vgrad(ctx, robe, y - S * 0.8, y + S * 0.6, 0.3, -0.4); ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = INK; ctx.stroke(); ctx.fillStyle = 'rgba(10,6,18,.85)'; ctx.beginPath(); ctx.ellipse(fx * 1.2, y + S * 0.06, S * 0.48, S * 0.55, 0, 0, 7); ctx.fill(); }
      const X = fx * 1.8;
      if (golem) { poly(ctx, [[X - S * 0.38, y - S * 0.32], [X + S * 0.38, y - S * 0.32], [X + S * 0.32, y + S * 0.4], [X - S * 0.32, y + S * 0.4]], vgrad(ctx, bone, y - S * 0.3, y + S * 0.4), 1.4); ctx.fillStyle = '#1a1418'; ctx.fillRect(X - S * 0.28, y - S * 0.12, S * 0.56, S * 0.22); eyeGlow(ctx, X + Math.sin(t * 1.5) * S * 0.14, y, S * 0.1, eye); }
      else if (archive) { eyeGlow(ctx, X, y + S * 0.04, S * 0.26, eye); ctx.strokeStyle = 'rgba(190,255,244,.8)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.ellipse(X, y + S * 0.04, S * 0.4, S * 0.4, 0, t, t + 4.4); ctx.stroke(); }
      else {
        SP.ball(ctx, X, y, S * 0.44, S * 0.44, bone); SP.ball(ctx, X, y + S * 0.32, S * 0.26, S * 0.2, bone);
        ctx.fillStyle = '#17101e'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(X + s * S * 0.18, y + S * 0.02, S * 0.13, S * 0.16, s * 0.2, 0, 7); ctx.fill(); } ctx.fillRect(X - 0.8, y + S * 0.18, 1.6, S * 0.1); ctx.fillRect(X - S * 0.15, y + S * 0.36, S * 0.3, 1);
        for (const s of [-1, 1]) eyeGlow(ctx, X + s * S * 0.18, y + S * 0.02, S * 0.06 + 0.4, eye);
        if (conductor) { // つば広の帽子と羽根
          ctx.beginPath(); ctx.ellipse(X, y - S * 0.32, S * 0.78, S * 0.2, -0.08, 0, 7); ctx.fillStyle = SP.shade(robe, -0.2); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.stroke();
          poly(ctx, [[X - S * 0.42, y - S * 0.36], [X - S * 0.36, y - S * 0.98], [X + S * 0.38, y - S * 1.02], [X + S * 0.42, y - S * 0.36]], vgrad(ctx, robe, y - S, y - S * 0.3), 1.5); ctx.fillStyle = '#e8c860'; ctx.fillRect(X - S * 0.4, y - S * 0.52, S * 0.8, S * 0.13);
          ctx.beginPath(); ctx.moveTo(X + S * 0.3, y - S * 0.5); ctx.quadraticCurveTo(X + S * 0.55, y - S * 1.7, X + S * 1.15, y - S * 1.45 + beat * 2); ctx.quadraticCurveTo(X + S * 0.8, y - S * 1.0, X + S * 0.3, y - S * 0.5); ctx.fillStyle = '#f4e8ff'; ctx.fill(); ctx.lineWidth = 1.2; ctx.stroke();
        }
      }
    },
    rabbit(ctx, e, S, C, t, fx, fy, m) { // 月兎
      const fur = C(e.def.color || '#e8e8f0'), hop = e.aggro ? -Math.abs(Math.sin(t * 7)) * 4 : Math.sin(t * 2) * 0.6;
      if (e.def.unique) { ctx.globalAlpha *= 0.85; ctx.strokeStyle = '#fff2c0'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, -S * 1.25, S * 1.75, 0.7, Math.PI * 1.65); ctx.stroke(); ctx.globalAlpha /= 0.85; }
      ctx.translate(0, hop); ctx.scale(m, 1);
      SP.ball(ctx, -S * 0.86, -S * 0.1, S * 0.3, S * 0.3, fur); SP.ball(ctx, 0, -S * 0.32, S * 0.92, S * 0.82, fur);
      for (const x of [-0.35, 0.5]) SP.ball(ctx, x * S, S * 0.44, S * 0.36, S * 0.2, fur);
      const y = -S * 1.38;
      for (const [x, r] of [[-0.3, -0.22], [0.28, 0.12]]) { ctx.save(); ctx.translate(x * S, y - S * 0.4); ctx.rotate(r + Math.sin(t * 2.5 + x) * 0.06); ctx.beginPath(); ctx.ellipse(0, -S * 0.72, S * 0.24, S * 0.84, 0, 0, 7); ctx.fillStyle = vgrad(ctx, fur, -S * 1.5, 0, 0.3, -0.18); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.stroke(); ctx.beginPath(); ctx.ellipse(0, -S * 0.64, S * 0.11, S * 0.6, 0, 0, 7); ctx.fillStyle = 'rgba(255,170,190,.75)'; ctx.fill(); ctx.restore(); }
      SP.ball(ctx, S * 0.05, y, S * 0.72, S * 0.64, fur);
      for (const x of [-0.2, 0.42]) { ctx.fillStyle = e.hostile ? '#ff2a4e' : '#d8486a'; ctx.beginPath(); ctx.ellipse(x * S, y - S * 0.02, S * 0.13, S * 0.18, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x * S - S * 0.04, y - S * 0.1, S * 0.05, 0, 7); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,140,160,.45)'; for (const x of [-0.4, 0.6]) { ctx.beginPath(); ctx.ellipse(x * S, y + S * 0.2, S * 0.13, S * 0.08, 0, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#c86a80'; ctx.beginPath(); ctx.arc(S * 0.12, y + S * 0.15, S * 0.07, 0, 7); ctx.fill();
      poly(ctx, [[-S * 0.52, -S * 0.86], [S * 0.62, -S * 0.86], [S * 0.5, -S * 0.62], [-S * 0.42, -S * 0.62]], C('#4a62b8'), 1.2); poly(ctx, [[-S * 0.42, -S * 0.72], [-S * 1.25, -S * 0.5 + Math.sin(t * 4) * 3], [-S * 1.05, -S * 0.18 + Math.sin(t * 4) * 3], [-S * 0.3, -S * 0.52]], C('#5a74cc'), 1.2); // 襟巻き
    },
    dragon(ctx, e, S, C, t, fx, fy, m) {
      const gold = C('#dcb440'), deep = C('#a87a24'), belly = C('#fff0c0'), fly = e.flying ? -26 : 0, flap = Math.sin(t * (e.flying ? 12 : 2.4)) * (e.flying ? S * 0.55 : S * 0.14);
      ctx.translate(0, fly); ctx.scale(m, 1);
      const wing = s => { const rx = -S * 0.2, ry = -S * 1.1, k = s < 0 ? 0.82 : 1, X = q => rx - q * S * k * (s < 0 ? 0.75 : 1), Y = q => ry - q * S * k; // 翼(骨と膜)
        ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(X(0.7), Y(1.55) - flap); ctx.quadraticCurveTo(X(1.2), Y(1.15) - flap * 0.7, X(2.35), Y(1.35) - flap * 0.9); ctx.quadraticCurveTo(X(1.7), Y(0.65) - flap * 0.4, X(2.0), Y(0.35) - flap * 0.3); ctx.quadraticCurveTo(X(1.35), Y(0.2), X(1.35), Y(-0.3)); ctx.quadraticCurveTo(X(0.8), Y(-0.15), rx, ry + S * 0.45); ctx.closePath();
        ctx.fillStyle = vgrad(ctx, s < 0 ? deep : gold, -S * 2.8, -S * 0.5, 0.42, -0.4); ctx.fill(); ctx.lineWidth = 1.8; ctx.strokeStyle = INK; ctx.stroke();
        ctx.strokeStyle = 'rgba(90,50,10,.55)'; ctx.lineWidth = 1.8; for (const [a, b, f] of [[2.35, 1.35, 0.9], [2.0, 0.35, 0.3], [1.35, -0.3, 0]]) { ctx.beginPath(); ctx.moveTo(X(0.7), Y(1.55) - flap); ctx.quadraticCurveTo(X((0.7 + a) / 2), Y((1.55 + b) / 2 + 0.12) - flap * 0.8, X(a), Y(b) - flap * f); ctx.stroke(); } };
      wing(-1);
      for (let i = 7; i >= 0; i--) { const q = i / 7, x = -S * 0.5 - q * S * 1.75, y = -S * 0.1 + Math.sin(t * 2 + i * 0.8) * S * 0.16 + q * S * 0.42, r = S * (0.62 - q * 0.46); SP.ball(ctx, x, y, r, r * 0.92, i % 2 ? gold : deep); if (i % 2 === 0 && i < 7) poly(ctx, [[x - r * 0.3, y - r * 0.75], [x - r * 0.1, y - r * 1.4], [x + r * 0.35, y - r * 0.72]], C('#fff0b8'), 1); } // 尾
      for (const x of [-0.42, 0.42]) { limb(ctx, [[x * S, -S * 0.1], [x * S + S * 0.1, S * 0.5]], S * 0.28, deep); for (const k of [-1, 0, 1]) { ctx.fillStyle = '#fff6dc'; ctx.beginPath(); ctx.arc(x * S + S * 0.12 + k * S * 0.13, S * 0.62, S * 0.08, 0, 7); ctx.fill(); } }
      SP.ball(ctx, 0, -S * 0.55, S * 0.95, S * 0.86, gold);
      for (let k = 0; k < 4; k++) { ctx.fillStyle = SP.shade(belly, -k * 0.05); ctx.beginPath(); ctx.ellipse(S * 0.36, -S * 0.92 + k * S * 0.27, S * (0.34 + k * 0.03), S * 0.17, 0, 0, 7); ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(130,80,20,.45)'; ctx.stroke(); }
      wing(1);
      for (let i = 0; i < 4; i++) { const q = i / 3; SP.ball(ctx, S * (0.42 + q * 0.42), -S * (1.05 + q * 0.75), S * (0.46 - q * 0.1), S * (0.44 - q * 0.08), i % 2 ? deep : gold); } // 首
      const hx = S * 1.02, hy = -S * 1.98 + Math.sin(t * 2) * 1.2;
      for (const [o, l] of [[-0.28, 0], [-0.05, 0.12]]) poly(ctx, [[hx + o * S, hy - S * 0.26], [hx + (o - 0.62) * S, hy - S * (0.95 + l)], [hx + (o + 0.22) * S, hy - S * 0.34]], vgrad(ctx, '#fff2cc', hy - S, hy - S * 0.3, 0.3, -0.3), 1.3);
      SP.ball(ctx, hx, hy, S * 0.5, S * 0.44, gold);
      poly(ctx, [[hx + S * 0.22, hy - S * 0.24], [hx + S * 1.0, hy + S * 0.02], [hx + S * 1.02, hy + S * 0.22], [hx + S * 0.2, hy + S * 0.36]], vgrad(ctx, gold, hy - S * 0.3, hy + S * 0.4, 0.4, -0.25), 1.5);
      ctx.fillStyle = '#5a3408'; ctx.beginPath(); ctx.arc(hx + S * 0.88, hy + S * 0.04, S * 0.06, 0, 7); ctx.fill(); ctx.lineWidth = 1.3; ctx.strokeStyle = INK; ctx.beginPath(); ctx.moveTo(hx + S * 1.0, hy + S * 0.18); ctx.lineTo(hx + S * 0.34, hy + S * 0.2); ctx.stroke();
      ctx.strokeStyle = C('#fff0b8'); ctx.lineWidth = 1.6; for (const k of [0, 1]) { ctx.beginPath(); ctx.moveTo(hx + S * 0.82, hy + S * 0.14); ctx.quadraticCurveTo(hx + S * 1.3, hy + S * (0.5 + k * 0.2), hx + S * (1.05 - k * 0.2), hy + S * (0.95 + k * 0.1) + Math.sin(t * 3 + k) * 3); ctx.stroke(); }
      eyeGlow(ctx, hx + S * 0.2, hy - S * 0.08, S * 0.12, e.hostile ? '#ff4a3a' : '#8ff0ff');
      ctx.strokeStyle = `rgba(255,226,120,${0.7 + 0.25 * Math.sin(t * 3)})`; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.ellipse(hx - S * 0.1, hy - S * 1.12, S * 0.62, S * 0.2, 0, 0, 7); ctx.stroke(); // 天冠
    },
    horse(ctx, e, S, C, t, fx, fy, m) { // 機馬
      const steel = C('#7d8ca0'), dark = C(e.def.color || '#4a5563'), en = '#94ecd8', g = e.aggro ? t * 14 : t * 2, a = e.aggro ? 1 : 0.12, by = -S * 0.95;
      ctx.scale(m, 1);
      const leg = (x, p, c) => { const k = Math.sin(g + p) * a; limb(ctx, [[x, by + S * 0.3], [x + k * S * 0.35, by + S * 0.95], [x + k * S * 0.6 - S * 0.05, S * 0.6]], S * 0.2, c); SP.ball(ctx, x + k * S * 0.35, by + S * 0.95, S * 0.15, S * 0.15, steel); };
      leg(-S * 0.85, 0.6, dark); leg(S * 0.55, 2.4, dark);
      ctx.beginPath(); for (let i = 0; i <= 4; i++) { const w = Math.sin(t * 8 - i) * 2.5; ctx.lineTo(-S * 1.15 - i * S * 0.3, by - S * 0.3 + i * i * S * 0.07 + w); } ctx.strokeStyle = 'rgba(148,236,216,.75)'; ctx.lineWidth = S * 0.24; ctx.lineCap = 'round'; ctx.stroke(); // 光の尾
      SP.ball(ctx, -S * 0.62, by, S * 0.72, S * 0.62, dark); SP.ball(ctx, S * 0.5, by, S * 0.74, S * 0.64, dark);
      poly(ctx, [[-S * 0.75, by - S * 0.58], [S * 0.7, by - S * 0.6], [S * 0.86, by + S * 0.05], [S * 0.1, by + S * 0.3], [-S * 0.8, by + S * 0.05]], vgrad(ctx, steel, by - S * 0.6, by + S * 0.3), 1.5);
      ctx.strokeStyle = `rgba(148,236,216,${0.65 + 0.35 * Math.sin(t * 6)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-S * 0.7, by - S * 0.2); ctx.lineTo(-S * 0.1, by - S * 0.2); ctx.lineTo(S * 0.1, by); ctx.lineTo(S * 0.72, by); ctx.stroke();
      leg(-S * 0.55, 2.6, steel); leg(S * 0.85, 0.2, steel);
      const hx = S * 1.55, hy = by - S * 1.15;
      for (let i = 0; i < 5; i++) { const q = i / 4, x = S * (0.55 + q * 0.62), y = by - S * (0.5 + q * 0.95), w = Math.sin(t * 9 + i) * 2; poly(ctx, [[x, y], [x - S * 0.62 + w, y - S * 0.22], [x - S * 0.06, y + S * 0.3]], 'rgba(148,236,216,.72)', 0); } // 光のたてがみ
      poly(ctx, [[S * 0.42, by - S * 0.42], [S * 1.12, by - S * 1.42], [S * 1.62, by - S * 1.05], [S * 1.05, by + S * 0.12]], vgrad(ctx, dark, by - S * 1.4, by), 1.6);
      poly(ctx, [[hx - S * 0.4, hy - S * 0.42], [hx + S * 0.14, hy - S * 0.36], [hx + S * 0.78, hy + S * 0.28], [hx + S * 0.6, hy + S * 0.56], [hx - S * 0.2, hy + S * 0.22]], vgrad(ctx, steel, hy - S * 0.4, hy + S * 0.5), 1.6);
      poly(ctx, [[hx - S * 0.3, hy - S * 0.36], [hx - S * 0.26, hy - S * 0.86], [hx - S * 0.02, hy - S * 0.38]], steel, 1.3); poly(ctx, [[hx + S * 0.02, hy - S * 0.34], [hx + S * 0.5, hy - S * 1.15], [hx + S * 0.22, hy - S * 0.24]], en, 1.2);
      eyeGlow(ctx, hx + S * 0.12, hy - S * 0.06, S * 0.12, '#ff4a6b');
    },
    // ---- 丸い体の仲間(種類ごとに姿を変える) ----
    slime(ctx, e, S, C, t, fx, fy) {
      const col = C(e.def.color || '#6ec8e0'), sq = 1 + Math.sin((e.spawnT || e.t || 0) * 4.2) * 0.07 - (e.state === 'windup' ? 0.18 : 0) + (e.state === 'lunge' ? 0.14 : 0), w = S * 1.12 * (2 - sq), h = S * 1.75 * sq, y0 = S * 0.62;
      ctx.beginPath(); ctx.moveTo(0, y0 - h); ctx.bezierCurveTo(w * 0.55, y0 - h * 0.92, w * 1.08, y0 - h * 0.42, w, y0 - h * 0.14); ctx.quadraticCurveTo(w * 0.86, y0 + 1, 0, y0 + 1); ctx.quadraticCurveTo(-w * 0.86, y0 + 1, -w, y0 - h * 0.14); ctx.bezierCurveTo(-w * 1.08, y0 - h * 0.42, -w * 0.55, y0 - h * 0.92, 0, y0 - h); ctx.closePath();
      ctx.fillStyle = vgrad(ctx, col, -S * 1.2, S * 0.7, 0.5, -0.28); ctx.fill(); ctx.lineWidth = 1.7; ctx.strokeStyle = INK; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.beginPath(); ctx.ellipse(0, y0 - h * 0.12, w * 0.66, h * 0.08, 0, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.beginPath(); ctx.ellipse(-w * 0.42, y0 - h * 0.66, w * 0.15, h * 0.12, -0.6, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(-w * 0.18, y0 - h * 0.82, w * 0.06, 0, 7); ctx.fill();
      cuteEyes(ctx, 0, y0 - h * 0.40, S * 0.42, S * 0.24, e.def.eyeColor === '#333' ? '#2a4a5c' : '#5a2414', fx, fy, e.aggro);
      ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(30,20,40,.75)'; ctx.beginPath(); ctx.arc(fx * S * 0.25, y0 - h * 0.24, S * 0.15, 0.2, 2.9); ctx.stroke();
    },
    goblin(ctx, e, S, C, t, fx, fy, m) {
      const skin = C(e.def.color || '#7a9a4a'), cloth = C(e.def.horns ? '#7a3a34' : '#8a6238'), chief = !!e.def.horns, mv = e.state === 'chase' || e.state === 'lunge' ? Math.sin(t * 13 + e.x) : Math.sin(t * 2 + e.x) * 0.15, up = e.state === 'windup' ? -1.5 : e.state === 'lunge' ? 0.6 : -0.75 + mv * 0.12;
      for (const s of [-1, 1]) { limb(ctx, [[s * S * 0.32, S * 0.1], [s * S * 0.36 + mv * s * 2, S * 0.5]], S * 0.26, skin); SP.ball(ctx, s * S * 0.4 + mv * s * 2.4, S * 0.62, S * 0.26, S * 0.17, C('#4a3426')); }
      limb(ctx, [[-m * S * 0.5, -S * 0.42], [-m * S * 0.82, -S * 0.05 + mv]], S * 0.22, skin);
      poly(ctx, [[-S * 0.52, -S * 0.62], [S * 0.52, -S * 0.62], [S * 0.66, S * 0.18], [S * 0.34, S * 0.34], [S * 0.12, S * 0.2], [-S * 0.12, S * 0.36], [-S * 0.36, S * 0.2], [-S * 0.66, S * 0.26]], vgrad(ctx, cloth, -S * 0.7, S * 0.4), 1.5);
      ctx.fillStyle = C('#4a3018'); ctx.fillRect(-S * 0.58, -S * 0.16, S * 1.16, S * 0.16); ctx.fillStyle = C('#e0b84c'); ctx.fillRect(-S * 0.13, -S * 0.18, S * 0.26, S * 0.2);
      const y = -S * 1.12;
      for (const s of [-1, 1]) { poly(ctx, [[s * S * 0.5, y - S * 0.16], [s * S * 1.36, y - S * 0.46], [s * S * 0.62, y + S * 0.26]], vgrad(ctx, skin, y - S * 0.4, y + S * 0.3), 1.4); ctx.fillStyle = 'rgba(200,90,90,.45)'; ctx.beginPath(); ctx.moveTo(s * S * 0.62, y - S * 0.1); ctx.lineTo(s * S * 1.1, y - S * 0.34); ctx.lineTo(s * S * 0.68, y + S * 0.12); ctx.fill(); }
      SP.ball(ctx, 0, y, S * 0.74, S * 0.66, skin);
      if (chief) { for (const s of [-1, 1]) poly(ctx, [[s * S * 0.26, y - S * 0.56], [s * S * 0.66, y - S * 1.15], [s * S * 0.56, y - S * 0.34]], vgrad(ctx, '#f4ecd8', y - S * 1.1, y - S * 0.3), 1.3); ctx.strokeStyle = '#d04a3a'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(-S * 0.3, y + S * 0.12); ctx.lineTo(-S * 0.5, y + S * 0.28); ctx.moveTo(S * 0.3, y + S * 0.12); ctx.lineTo(S * 0.5, y + S * 0.28); ctx.stroke(); }
      else poly(ctx, [[-S * 0.66, y - S * 0.2], [-S * 0.36, y - S * 0.74], [S * 0.36, y - S * 0.74], [S * 0.66, y - S * 0.2], [0, y - S * 0.36]], vgrad(ctx, cloth, y - S * 0.8, y - S * 0.1), 1.4); // 頭巾
      cuteEyes(ctx, 0, y + S * 0.02, S * 0.28, S * 0.18, e.def.eyeColor || '#ffd75e', fx, fy, e.aggro);
      SP.ball(ctx, fx * S * 0.34, y + S * 0.24, S * 0.17, S * 0.14, skin);
      ctx.fillStyle = '#fffaf0'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(fx * S * 0.2 + s * S * 0.16 - 1.4, y + S * 0.42); ctx.lineTo(fx * S * 0.2 + s * S * 0.16, y + S * 0.24); ctx.lineTo(fx * S * 0.2 + s * S * 0.16 + 1.4, y + S * 0.42); ctx.fill(); }
      ctx.save(); ctx.translate(m * S * 0.62, -S * 0.34); ctx.scale(m, 1); ctx.rotate(up); // 棍棒
      poly(ctx, [[0, -1.6], [S * 0.8, -S * 0.18], [S * 1.34, -S * 0.27], [S * 1.42, S * 0.2], [S * 0.8, S * 0.2], [0, 1.6]], vgrad(ctx, '#8a6038', -S * 0.3, S * 0.3), 1.5); ctx.fillStyle = '#d8d0c0'; for (const [a, b] of [[1.0, -0.22], [1.3, 0], [1.05, 0.2]]) { ctx.beginPath(); ctx.arc(a * S, b * S, 1.4, 0, 7); ctx.fill(); } ctx.restore();
      SP.ball(ctx, m * S * 0.66, -S * 0.34, S * 0.19, S * 0.18, skin);
    },
    wisp(ctx, e, S, C, t, fx, fy) { // 宙に浮く火の玉
      const col = C(e.def.color || '#8fa0e0'), b = -S * 0.8 + Math.sin(t * 2.6 + e.x) * 3;
      ctx.translate(0, b);
      ctx.save(); ctx.globalAlpha *= 0.5; ctx.fillStyle = SP.memoGrad('wg' + col + S, () => { const g = ctx.createRadialGradient(0, 0, S * 0.4, 0, 0, S * 2.3); g.addColorStop(0, SP.shade(col, 0.2)); g.addColorStop(1, 'rgba(120,140,240,0)'); return g; }); ctx.beginPath(); ctx.arc(0, 0, S * 2.3, 0, 7); ctx.fill(); ctx.restore();
      for (const [k, c] of [[1, SP.shade(col, -0.05)], [0.72, SP.shade(col, 0.45)]]) { const w = Math.sin(t * 8 + k * 3) * S * 0.18, r = S * k; ctx.beginPath(); ctx.moveTo(w * 2, -r * 2.15); ctx.quadraticCurveTo(r * 0.5 + w, -r * 1.2, r, 0); ctx.arc(0, 0, r, 0, Math.PI); ctx.quadraticCurveTo(-r * 0.62 + w, -r * 0.95, w * 2, -r * 2.15); ctx.fillStyle = c; ctx.fill(); if (k === 1) { ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(50,50,110,.55)'; ctx.stroke(); } }
      ctx.fillStyle = '#20204a'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(fx * S * 0.2 + s * S * 0.27, fy * S * 0.12, S * 0.11, S * 0.18, 0, 0, 7); ctx.fill(); }
      if (e.aggro) { ctx.beginPath(); ctx.ellipse(fx * S * 0.2, S * 0.36, S * 0.13, S * 0.1, 0, 0, 7); ctx.fill(); }
    },
    stalker(ctx, e, S, C, t, fx, fy, m) { // 頭巾の狙撃手
      const cl = C(e.def.color || '#3a5c34'), eye = e.def.eyeColor || '#7ee0a3', pull = e.state === 'windup' ? 1 : 0.4;
      for (const s of [-1, 1]) SP.ball(ctx, s * S * 0.34, S * 0.6, S * 0.24, S * 0.16, C('#3a2c22'));
      ctx.beginPath(); ctx.moveTo(-S * 0.5, -S * 0.9); ctx.quadraticCurveTo(-S * 0.9, S * 0.1, -S * 0.8, S * 0.5); ctx.lineTo(-S * 0.35, S * 0.36); ctx.lineTo(0, S * 0.56); ctx.lineTo(S * 0.38, S * 0.36); ctx.lineTo(S * 0.8, S * 0.5); ctx.quadraticCurveTo(S * 0.9, S * 0.1, S * 0.5, -S * 0.9); ctx.closePath(); ctx.fillStyle = vgrad(ctx, cl, -S, S * 0.6); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = INK; ctx.stroke();
      const y = -S * 1.15; ctx.beginPath(); ctx.moveTo(-S * 0.72, y + S * 0.48); ctx.quadraticCurveTo(-S * 0.82, y - S * 0.5, -m * S * 0.2, y - S * 0.95); ctx.quadraticCurveTo(S * 0.86, y - S * 0.44, S * 0.72, y + S * 0.48); ctx.quadraticCurveTo(0, y + S * 0.72, -S * 0.72, y + S * 0.48); ctx.fillStyle = vgrad(ctx, cl, y - S, y + S * 0.6, 0.36, -0.2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(10,14,12,.9)'; ctx.beginPath(); ctx.ellipse(fx * S * 0.16, y + S * 0.08, S * 0.46, S * 0.42, 0, 0, 7); ctx.fill(); for (const s of [-1, 1]) eyeGlow(ctx, fx * S * 0.24 + s * S * 0.19, y + S * 0.06, S * 0.09 + 0.3, eye);
      poly(ctx, [[-m * S * 0.3, y - S * 0.8], [-m * S * 0.95, y - S * 1.15], [-m * S * 0.6, y - S * 0.55]], C('#7ab04a'), 1.1);
      ctx.save(); ctx.translate(S * 0.62 * fx + m * S * 0.3, -S * 0.3); ctx.rotate(Math.atan2(fy, fx)); ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(0, 0, S * 0.92, -1.15, 1.15); ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.stroke(); ctx.lineWidth = 2.2; ctx.strokeStyle = '#b08850'; ctx.stroke();
      const bx = Math.cos(1.15) * S * 0.92, by = Math.sin(1.15) * S * 0.92; ctx.lineWidth = 1; ctx.strokeStyle = '#f4f0e0'; ctx.beginPath(); ctx.moveTo(bx, -by); ctx.lineTo(bx - pull * S * 0.5, 0); ctx.lineTo(bx, by); ctx.stroke(); ctx.lineWidth = 1.8; ctx.strokeStyle = '#d8c8a0'; ctx.beginPath(); ctx.moveTo(bx - pull * S * 0.5, 0); ctx.lineTo(S * 1.12, 0); ctx.stroke(); poly(ctx, [[S * 1.05, -2.4], [S * 1.42, 0], [S * 1.05, 2.4]], '#dfe6ee', 1); ctx.restore();
    },
    lurker(ctx, e, S, C, t, fx, fy) { // 泥をまとった塊
      const col = C(e.def.color || '#6b5b3a'), sea = G.world.zone && G.world.zone.underwater;
      for (const [x, y, r] of [[-0.72, 0.05, 0.5], [0.74, 0.08, 0.48], [0, -0.32, 0.98], [-0.34, -0.92, 0.42], [0.4, -0.86, 0.38]]) SP.ball(ctx, x * S, y * S + Math.sin(t * 2.4 + x * 4) * 1.2, r * S, r * S * 0.92, col);
      if (sea) for (const s of [-1, 1]) poly(ctx, [[s * S * 0.7, -S * 0.5], [s * S * 1.5, -S * 0.9 + Math.sin(t * 5) * 3], [s * S * 1.35, -S * 0.1], [s * S * 0.8, 0]], vgrad(ctx, col, -S, 0, 0.4, -0.2), 1.3);
      else { ctx.strokeStyle = '#8aa050'; ctx.lineWidth = 2; ctx.lineCap = 'round'; for (const [x, k] of [[-0.3, -2], [0.05, 1], [0.36, 2]]) { ctx.beginPath(); ctx.moveTo(x * S, -S * 1.15); ctx.quadraticCurveTo(x * S + k, -S * 1.5, x * S + k * 2.4 + Math.sin(t * 3 + x) * 2, -S * 1.72); ctx.stroke(); } }
      ctx.fillStyle = '#17100c'; ctx.beginPath(); ctx.ellipse(fx * S * 0.2, -S * 0.02, S * 0.52, S * (e.aggro ? 0.3 : 0.15), 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#f4ead0'; for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(fx * S * 0.2 + i * S * 0.18 - 2, -S * (e.aggro ? 0.27 : 0.14)); ctx.lineTo(fx * S * 0.2 + i * S * 0.18, -S * 0.02); ctx.lineTo(fx * S * 0.2 + i * S * 0.18 + 2, -S * (e.aggro ? 0.27 : 0.14)); ctx.fill(); }
      for (const s of [-1, 1]) eyeGlow(ctx, fx * S * 0.24 + s * S * 0.36, -S * 0.5, S * 0.13, e.def.eyeColor || '#c8e6b0');
    },
    angler(ctx, e, S, C, t, fx, fy, m) { // 提灯魚
      const col = C('#28506e'), sw = Math.sin(t * 6), lit = 0.7 + 0.3 * Math.sin(t * 4);
      ctx.translate(0, -S * 0.5 + Math.sin(t * 2 + e.x) * 2); ctx.scale(m, 1);
      poly(ctx, [[-S * 0.8, 0], [-S * 1.65, -S * 0.55 + sw * 3], [-S * 1.4, 0], [-S * 1.65, S * 0.55 + sw * 3]], vgrad(ctx, col, -S * 0.6, S * 0.6), 1.4); poly(ctx, [[-S * 0.35, -S * 0.72], [-S * 0.2, -S * 1.35], [S * 0.35, -S * 0.78]], vgrad(ctx, col, -S * 1.3, -S * 0.6), 1.3);
      SP.ball(ctx, 0, 0, S * 1.05, S * 0.92, col); poly(ctx, [[-S * 0.3, S * 0.1], [-S * 0.75, S * 0.5 + sw * 2], [-S * 0.12, S * 0.4]], SP.shade(col, 0.2), 1.2);
      ctx.fillStyle = '#120a14'; ctx.beginPath(); ctx.moveTo(S * 0.16, S * 0.12); ctx.quadraticCurveTo(S * 0.75, -S * 0.16, S * 1.08, -S * 0.02); ctx.quadraticCurveTo(S * 0.95, S * 0.62, S * 0.3, S * 0.56); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f6f0dc'; for (let i = 0; i < 4; i++) { const x = S * (0.34 + i * 0.2); ctx.beginPath(); ctx.moveTo(x - 2, S * 0.02); ctx.lineTo(x, S * 0.28); ctx.lineTo(x + 2, S * 0.0); ctx.fill(); ctx.beginPath(); ctx.moveTo(x - 2, S * 0.52); ctx.lineTo(x, S * 0.3); ctx.lineTo(x + 2, S * 0.5); ctx.fill(); }
      eyeGlow(ctx, S * 0.42, -S * 0.36, S * 0.14, '#ff9a4a');
      ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(S * 0.2, -S * 0.85); ctx.quadraticCurveTo(S * 0.7, -S * 1.8, S * 1.4, -S * 1.15); ctx.stroke(); ctx.globalAlpha *= lit; eyeGlow(ctx, S * 1.42, -S * 1.05, S * 0.26, e.def.eyeColor || '#ffd75e'); ctx.globalAlpha /= lit;
    },
    kraken(ctx, e, S, C, t, fx, fy) { // 深潭の主
      const col = C(e.def.color || '#2c3e5c'), hi = C('#4a6c98');
      aura(ctx, S, '70,150,240', t);
      for (let k = 0; k < 8; k++) { const a = (k / 7 - 0.5) * 2.7, s = Math.sin(a), z = Math.cos(a); for (let i = 5; i >= 0; i--) { const q = i / 5, x = s * S * (0.55 + q * 1.15) + Math.sin(t * 2.2 + k + q * 3) * S * 0.12 * q, y = S * 0.15 + z * S * 0.22 + q * S * 0.42 - Math.sin(q * 3.1) * S * 0.16, r = S * (0.27 - q * 0.19); SP.ball(ctx, x, y, r, r * 0.9, k % 2 ? col : hi); } }
      for (const s of [-1, 1]) poly(ctx, [[s * S * 0.55, -S * 1.6], [s * S * 1.3, -S * 1.75 + Math.sin(t * 2.4) * 3], [s * S * 0.85, -S * 0.95]], vgrad(ctx, hi, -S * 1.8, -S * 0.9), 1.6); // ひれ
      ctx.beginPath(); ctx.moveTo(0, -S * 2.3); ctx.bezierCurveTo(S * 0.85, -S * 1.8, S * 1.02, -S * 0.7, S * 0.82, S * 0.05); ctx.quadraticCurveTo(0, S * 0.5, -S * 0.82, S * 0.05); ctx.bezierCurveTo(-S * 1.02, -S * 0.7, -S * 0.85, -S * 1.8, 0, -S * 2.3); ctx.closePath(); ctx.fillStyle = vgrad(ctx, col, -S * 2.3, S * 0.4, 0.4, -0.42); ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = INK; ctx.stroke();
      for (const [x, y, r] of [[-0.35, -1.5, 0.12], [0.3, -1.65, 0.09], [0.42, -1.2, 0.13], [-0.12, -1.85, 0.08]]) { ctx.fillStyle = `rgba(110,200,255,${0.4 + 0.35 * Math.sin(t * 2 + x * 9)})`; ctx.beginPath(); ctx.arc(x * S, y * S, r * S, 0, 7); ctx.fill(); }
      for (const s of [-1, 1]) { const x = s * S * 0.4 + fx * S * 0.12, y = -S * 0.52 + fy * S * 0.05; ctx.fillStyle = '#eaf6ff'; ctx.beginPath(); ctx.ellipse(x, y, S * 0.25, S * 0.2, s * 0.3, 0, 7); ctx.fill(); ctx.lineWidth = 1.5; ctx.stroke(); eyeGlow(ctx, x + fx * S * 0.05, y, S * 0.115, e.def.eyeColor || '#5eb9ff'); ctx.lineWidth = S * 0.1; ctx.strokeStyle = SP.shade(col, -0.45); ctx.beginPath(); ctx.moveTo(x + s * S * 0.28, y - S * 0.3); ctx.lineTo(x - s * S * 0.22, y - S * 0.14); ctx.stroke(); ctx.strokeStyle = INK; }
    },
  };
  const BLOB_LOOK = { slime: 'slime', magma_slime: 'slime', goblin: 'goblin', goblin_chief: 'goblin', night_wisp: 'wisp', sky_wisp: 'wisp', forest_stalker: 'stalker', mudlurker: 'lurker', deep_lurker: 'lurker', angler: 'angler', yoglim: 'kraken' };
  // 姿だけを描く(戦場の敵・仲間にした魔物・登場カットインで共用)
  const paintShape = (ctx, e, col0) => {
    const sh = e.def.shape && e.def.shape !== 'blob' ? e.def.shape : BLOB_LOOK[e.defId || e.def.id];
    const flash = e.state === 'windup' && Math.sin(G.world.animT * 30) > 0;
    const f = e.facing || 0, fx = Math.cos(f), fy = Math.sin(f);
    (PAINT[sh] || PAINT.slime)(ctx, e, e.r, hex => flash ? '#ffffff' : hex, G.world.animT || 0, fx, fy, fx >= 0 ? 1 : -1);
  };
  const nearestTame = () => {
    const p = G.player;
    let best = null, bd = 90;
    for (const o of G.world.entities) {
      if (o.kind !== 'enemy' || o.dead) continue;
      const d = G.U.dist(o.x, o.y, p.x, p.y);
      if (d < bd && G.Pet.canTame(o)) { bd = d; best = o; }
    }
    return best;
  };
  const drawEnemy = (ctx, cam, e) => {
    const px = e.x - cam.x, py = e.y - cam.y, S = e.r;
    ctx.save();
    ctx.translate(px, py);
    if (e.burrowed) { // 地中: 盛り上がった土が進む
      for (const [x, y, r] of [[-9, 2, 6], [8, 3, 6], [0, -1, 8.5]]) SP.ball(ctx, x, y + Math.sin(G.world.animT * 20 + x) * 1.2, r, r * 0.6, '#7a6844');
      ctx.restore(); return;
    }
    ctx.fillStyle = 'rgba(8,6,16,.30)';
    ctx.beginPath(); ctx.ellipse(0, S * 0.68, S * 1.02, S * 0.36, 0, 0, 7); ctx.fill();
    if (e.dormant && e.def.ai === 'scorpion') { // 水晶擬態
      for (const [x, k, h] of [[-0.55, 0.34, 1.1], [0.5, 0.36, 1.25], [0, 0.46, 1.9]]) {
        poly(ctx, [[(x - k) * S, S * 0.5], [(x - k * 0.7) * S, -S * h * 0.6], [x * S, -S * h], [(x + k * 0.7) * S, -S * h * 0.6], [(x + k) * S, S * 0.5]], vgrad(ctx, '#7fd4f8', -S * 1.9, S * 0.5, 0.55, -0.35), 1.4);
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.moveTo((x - k * 0.55) * S, S * 0.3); ctx.lineTo((x - k * 0.45) * S, -S * h * 0.55); ctx.lineTo(x * S, -S * h * 0.92); ctx.lineTo((x - k * 0.1) * S, S * 0.4); ctx.fill();
      }
      ctx.restore(); return;
    }
    ctx.save(); paintShape(ctx, e); ctx.restore();
    if (e.isLeader) poly(ctx, [[-6, -S * 2.0], [-7, -S * 2.0 - 8], [-3, -S * 2.0 - 4], [0, -S * 2.0 - 10], [3, -S * 2.0 - 4], [7, -S * 2.0 - 8], [6, -S * 2.0]], '#ffd23e', 1.3); // 統率個体の王冠
    // 延焼・鈍足の印
    const top = -S * 2 - 6;
    if (e.burn) for (let i = 0; i < 3; i++) { const q = (G.world.animT * 1.6 + i / 3) % 1; ctx.fillStyle = `rgba(255,${120 + i * 40},50,${0.9 * (1 - q)})`; ctx.beginPath(); ctx.arc((i - 1) * S * 0.5, -S * 0.4 - q * S * 1.6, 3.2 * (1 - q * 0.6), 0, 7); ctx.fill(); }
    if (e.slowT > 0) { ctx.fillStyle = 'rgba(120,205,255,.85)'; for (const x of [-5, 0, 5]) { ctx.beginPath(); ctx.moveTo(x - 2, top + 3); ctx.lineTo(x + 2, top + 3); ctx.lineTo(x, top + 8); ctx.fill(); } }
    ctx.restore();
    // 弱った敵には餌をやれる印。「調べる」が届くいちばん近い1体だけに出す(群れの頭上を文字で埋めない)
    if (G.Pet && G.Pet.canTame(e) && nearestTame() === e) G.Labels.add(ctx, px, py + top - 8, { text: e.calmT > 0 ? 'おとなしくしている' : '弱っている', icon: 'give', color: '#ffe07a', pri: 92 });
    // HPバー
    if (e.aggro && e.hp < e.hpMax && !e.def.boss && G.world.bossActive !== e) G.Labels.add(ctx, px, py + top - 1, { bar: e.hp / e.hpMax, w: 26, h: 5, color: e.def.unique ? '#a988ec' : '#ff7a5c', pri: 95 });
  };

  // データファイルから新AIアーキタイプを追加できるように公開
  return {
    create, spawnPoisonPool, AIS, bossStart, peaceful, paintShape, gapOf, big,
    helpers: { pickTarget, seek, effSpeed, contact, startLunge, chaseAndLunge, idleWander },
  };
})();
