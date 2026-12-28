'use strict';
// ワールド: ゾーン(タイルマップ)管理・衝突・スポーン・描画
// タイル凡例:
//  . 草  , 濃草  = 道  s 砂  h 草むら(減速)  F 花  f 床  b 橋  r 遺構床  g 発光床
//  # 岩(壁)  T 樹  w 建物壁  c 水晶(壁)  * 瓦礫(壁)  ^ 崖(壁駆けで通行可)
//  ~ 水(反重力歩法/跳躍で通行可)  _ 奈落(落下ダメージ)  l 溶岩(接触ダメージ)
//  D 門(世界フラグで開放)  M 月門(満月の夜のみ)  (空白) 虚無
G.cam = { x: 0, y: 0 };

G.world = (() => {
  const T = G.TILE;
  const W = {
    zoneId: null, zone: null, grid: [], tw: 0, th: 0,
    entities: [], spawnRecs: [], animT: 0, bossActive: null,
    blockedExit: null,
  };
  const SOLID_ALL = new Set(['#', 'T', 'w', 'c', '*', ' ']);

  const tile = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= W.tw || ty >= W.th) return ' ';
    return W.grid[ty][tx];
  };

  const isSolidFor = (c, ent) => {
    if (SOLID_ALL.has(c)) return true;
    if (c === '^') return !(ent && ent.canClimb);
    if (c === '~') return !(ent && (ent.waterWalk || ent.airborne || ent.flying));
    // 敵は奈落に入らない。プレイヤーも落ちた直後(スティックを離すまで)は縁で止まる
    if (c === '_') return !!(ent && !ent.flying && (ent.kind !== 'player' || (ent.pitGuard && !ent.airborne)));
    if (c === 'D') return !(W.zone.gateFlag && G.quests && G.quests.flags[W.zone.gateFlag]);
    if (c === 'M') return !(G.time.isFullMoon() && G.time.isNight());
    return false;
  };
  const solidAtPx = (x, y, ent) => isSolidFor(tile(Math.floor(x / T), Math.floor(y / T)), ent);

  // 当たった升のふちへそろえる。升の途中から固い物(近づかない道の石垣)では、ふちが後ろにあるので、もどさずにその場で止める(もどすと、押している間ずっと前後にはねて酔う)
  const flush = (from, to, d) => ((to - from) * d < 0 && Math.abs(to - from) > 4 ? from : to);
  // 軸分離の衝突判定つき移動。戻り値: ぶつかったか
  const moveEntity = (e, dx, dy) => {
    // 強く弾かれた時など、一度に長く動くと壁を飛びこえてしまう。半マスより短く刻んで進める
    const far = Math.max(Math.abs(dx), Math.abs(dy));
    if (far > 14) {
      const n = Math.ceil(far / 14);
      let hit = false;
      for (let i = 0; i < n; i++) hit = moveEntity(e, dx / n, dy / n) || hit;
      return hit;
    }
    let blocked = false;
    const r = e.r * 0.8;
    if (dx !== 0) {
      const nx = e.x + dx, edge = nx + Math.sign(dx) * r;
      if (solidAtPx(edge, e.y - r, e) || solidAtPx(edge, e.y + r, e)) {
        e.x = flush(e.x, (Math.floor(edge / T) + (dx > 0 ? 0 : 1)) * T - Math.sign(dx) * (r + 0.01), dx);
        blocked = true;
      } else e.x = nx;
    }
    if (dy !== 0) {
      const ny = e.y + dy, edge = ny + Math.sign(dy) * r;
      if (solidAtPx(e.x - r, edge, e) || solidAtPx(e.x + r, edge, e)) {
        e.y = flush(e.y, (Math.floor(edge / T) + (dy > 0 ? 0 : 1)) * T - Math.sign(dy) * (r + 0.01), dy);
        blocked = true;
      } else e.y = ny;
    }
    return blocked;
  };

  const tileUnder = e => tile(Math.floor(e.x / T), Math.floor(e.y / T));

  const randOpenPos = (area) => { // area: [tx,ty,tw,th]
    for (let i = 0; i < 40; i++) {
      const tx = G.U.irnd(area[0], area[0] + area[2] - 1);
      const ty = G.U.irnd(area[1], area[1] + area[3] - 1);
      const c = tile(tx, ty);
      if (!isSolidFor(c, null) && c !== '_' && c !== 'l' && c !== '~') {
        return { x: (tx + 0.5) * T, y: (ty + 0.5) * T };
      }
    }
    return null;
  };
  const standable = (tx, ty) => { const c = tile(tx, ty); return !isSolidFor(c, null) && c !== '_' && c !== 'l' && c !== '~'; };
  // いちばん近い、立てるタイルの中心(奈落の上や壁の中で保存されたデータの復帰先)
  const nearestOpen = (x, y) => {
    if (standable(Math.floor(x / T), Math.floor(y / T))) return { x, y };
    let best = { x, y }, bd = Infinity;
    for (let ty = 0; ty < W.th; ty++) for (let tx = 0; tx < W.tw; tx++) {
      const cx = (tx + 0.5) * T, cy = (ty + 0.5) * T, d = G.U.dist(x, y, cx, cy);
      if (d < bd && standable(tx, ty)) { bd = d; best = { x: cx, y: cy }; }
    }
    return best;
  };
  // プレイヤーが歩いて min〜max マスで着ける場所を1つ選ぶ(出口と、ほかの「調べる」対象の上は避ける)。無ければ足元
  const reachablePos = (min, max) => {
    const s = G.player.lastSafe, sx = Math.floor(s.x / T), sy = Math.floor(s.y / T);
    const onExit = (x, y) => (W.zone.exits || []).some(e => x >= e.x && x < e.x + (e.w || 1) && y >= e.y && y < e.y + (e.h || 1));
    const seen = new Set([sx + ',' + sy]), q = [[sx, sy, 0]], hits = [], open = []; // open: 人混みから2マス以上離れた場所(優先)
    for (let i = 0; i < q.length; i++) {
      const [x, y, d] = q[i], pos = { x: (x + 0.5) * T, y: (y + 0.5) * T };
      if (d >= min) {
        const gap = Math.min(...W.entities.map(e => e.interact ? G.U.dist(e.x, e.y, pos.x, pos.y) : Infinity));
        if (gap >= T) hits.push(pos);
        if (gap >= T * 2) open.push(pos);
      }
      if (d < max) for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (seen.has(nx + ',' + ny) || !standable(nx, ny) || onExit(nx, ny)) continue;
        seen.add(nx + ',' + ny); q.push([nx, ny, d + 1]);
      }
    }
    return open.length ? G.U.choice(open) : hits.length ? G.U.choice(hits) : { x: s.x, y: s.y };
  };

  const condOk = name => !name || (G.quests && G.quests.conds[name] && G.quests.conds[name]());

  const load = (zoneId, px, py) => {
    const def = G.DATA.zones[zoneId];
    if (!def) { console.error('zone not found:', zoneId); return; }
    W.zoneId = zoneId; W.zone = def;
    if (G.quests) G.quests.flags['visited_' + zoneId] = true; // 地図の開拓記録
    if (G.weather) G.weather.onZoneChange();
    const maxW = Math.max(...def.map.map(r => r.length));
    W.grid = def.map.map(r => r.padEnd(maxW, ' '));
    W.th = W.grid.length; W.tw = maxW;
    W.entities = []; W.spawnRecs = []; W.bossActive = null; W.blockedExit = null;
    G.fx.clear();
    // スポーン記録
    for (const sp of (def.spawns || [])) {
      W.spawnRecs.push({ def: sp, alive: new Set(), timer: 0, spawned: 0 });
    }
    // NPC・プロップ
    for (const n of (def.npcs || [])) {
      const e = G.NPC.create(n);
      if (e) W.entities.push(e);
    }
    for (const p of (def.props || [])) {
      const e = G.NPC.createProp(p);
      if (e) W.entities.push(e);
    }
    // 偽プレイヤー(街の賑わい)
    if (def.town && G.DATA.flavor && G.NPC.createFake) {
      const want = def.fakePlayers !== undefined ? def.fakePlayers : 6;
      const n = want > 3 ? Math.max(3, want - 3) : want; // 町に暮らす人(下)のぶん、旅の人は控えめに
      for (let i = 0; i < n; i++) {
        // 持ち場のある人のすぐそばには立たせない(名札が重なり、だれに話しかけるのか分からなくなる)
        let pos = null;
        for (let k = 0; k < 6; k++) {
          pos = randOpenPos([1, 1, W.tw - 2, W.th - 2]);
          if (!pos || !W.entities.some(e => (e.kind === 'npc' || e.kind === 'fake') && Math.hypot(e.x - pos.x, e.y - pos.y) < T * 3)) break;
        }
        if (pos) W.entities.push(G.NPC.createFake(pos.x, pos.y));
      }
    }
    if (def.town && G.TownLife) W.entities.push(...G.TownLife.populate(zoneId)); // 子ども・掃除・荷運びなど、町の暮らし
    if (G.player) {
      G.player.x = px * T + T / 2; G.player.y = py * T + T / 2;
      G.player.airborne = false; G.player.pitGuard = false;
      G.player.lastSafe = nearestOpen(G.player.x, G.player.y); // 前のゾーンの座標へ戻されないように
      G.cam.x = G.player.x - innerWidth / 2; G.cam.y = G.player.y - innerHeight / 2;
    }
    G.audio.setMood(def.mood || 'field');
    if (G.ui) G.ui.banner(def.name);
    if (G.quests) G.quests.fire('enter', { zone: zoneId });
    if (G.Pet) G.Pet.summonAll(); // 仲間モンスターを一緒に連れて行く
  };

  const add = e => { W.entities.push(e); return e; };

  const spawnEnemy = (id, x, y, opt) => {
    const e = G.Enemy.create(id, x, y, opt);
    if (e) W.entities.push(e);
    return e;
  };

  const enemies = () => W.entities.filter(e => e.kind === 'enemy' && !e.dead);
  const near = (x, y, r, pred) =>
    W.entities.filter(e => !e.dead && (!pred || pred(e)) && G.U.dist(x, y, e.x, e.y) <= r);
  // 攻撃用: 3Dの大きな体は、その体の幅ぶん遠くから届く(3Dの体が無ければ near と同じ)
  const bodyR = e => G.gfx && G.gfx.actors ? Math.max(0, G.gfx.actors.hurtR(e) * 20 - 12) : 0;
  const hitNear = (x, y, r, pred) =>
    W.entities.filter(e => !e.dead && (!pred || pred(e)) && G.U.dist(x, y, e.x, e.y) <= r + bodyR(e));

  // 「調べる」対象。姿の見えない相手(canInteract=false)は候補に入れない
  const interactables = (x, y, r) => near(x, y, r, e => e.interact && (!e.canInteract || e.canInteract()));

  // 騒音(攻撃音・振動): 晶殻蠍の覚醒、周辺mobの警戒
  const notifyNoise = (x, y, r) => {
    for (const e of W.entities) {
      if (e.kind !== 'enemy' || e.dead) continue;
      if (G.U.dist(x, y, e.x, e.y) > r) continue;
      if (e.onNoise) e.onNoise(x, y);
    }
  };

  const dropPickup = (x, y, item, qty) => {
    add({
      kind: 'pickup', x: x + G.U.rnd(-8, 8), y: y + G.U.rnd(-8, 8), r: 6,
      item, qty: qty || 1, t: 0, dead: false,
      update(dt) {
        this.t += dt;
        const p = G.player;
        const d = G.U.dist(this.x, this.y, p.x, p.y);
        if (d < 90 + p.stats.LUC) { // LUCで吸引範囲拡大
          this.x += (p.x - this.x) * 6 * dt; this.y += (p.y - this.y) * 6 * dt;
        }
        if (d < 16) {
          this.dead = true;
          if (this.item === 'stella') {
            p.stella += this.qty; G.audio.sfx('coin');
            G.ui.gainMoney(this.qty);
          } else {
            G.Items.give(this.item, this.qty);
          }
        }
        if (this.t > 60) this.dead = true;
      },
      draw(ctx, cam) {
        const bob = Math.sin(this.t * 5) * 3;
        const px = this.x - cam.x, py = this.y - cam.y + bob;
        if (this.item === 'stella') {
          ctx.fillStyle = 'rgba(8,6,16,.28)'; ctx.beginPath(); ctx.ellipse(px, this.y - cam.y + 7, 5.5, 2.2, 0, 0, 7); ctx.fill();
          const w = 5.6 * Math.abs(Math.cos(this.t * 3)) + 0.9; // 回るコイン
          ctx.fillStyle = '#ffd23e'; ctx.strokeStyle = '#7a5208'; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.ellipse(px, py, w, 6, 0, 0, 7); ctx.fill(); ctx.stroke();
          ctx.strokeStyle = 'rgba(255,248,200,.9)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(px, py, w * 0.6, 3.8, 0, 2.6, 4.6); ctx.stroke();
        } else {
          ctx.fillStyle = 'rgba(8,6,16,.28)'; ctx.beginPath(); ctx.ellipse(px, this.y - cam.y + 8, 7, 2.6, 0, 0, 7); ctx.fill();
          ctx.fillStyle = 'rgba(255,240,180,.30)'; ctx.beginPath(); ctx.arc(px, py, 11 + Math.sin(this.t * 4), 0, 7); ctx.fill();
          G.Theme.icon(ctx, G.Theme.itemIcon(this.item), px, py, 17, '#fff');
        }
      },
    });
  };

  const onEnemyDeath = e => {
    for (const rec of W.spawnRecs) rec.alive.delete(e);
    if (W.bossActive === e) { W.bossActive = null; G.audio.setMood(W.zone.mood || 'field'); }
    // ドロップ
    const def = e.def;
    const luc = (1 + G.player.stats.LUC * 0.01) * (G.Social && G.Social.clan === '観察会アルカ' ? 1.25 : 1);
    if (def.stella) dropPickup(e.x, e.y, 'stella', Math.round(G.U.rnd(def.stella * 0.7, def.stella * 1.3)));
    for (const d of (def.drops || [])) {
      if (G.U.chance(Math.min(1, d.p * luc))) {
        dropPickup(e.x, e.y, d.item, d.qty || 1);
        if (d.p < 0.2 && G.Growth) G.Growth.note('lucky_drops'); // レア枠を引き当てた
      }
    }
    // 共通ドロップ: 低確率で小回復薬・食料(補給難対策)
    if (!def.boss && !def.unique) {
      if (G.U.chance(0.08 * luc)) dropPickup(e.x, e.y, 'potion_s', 1);
      if (G.U.chance(0.06 * luc)) dropPickup(e.x, e.y, 'bread', 1);
      // ピンチ時ボーナス: HPが30%以下なら回復薬確率2倍
      if (G.player.hp / G.player.hpMax < 0.3 && G.U.chance(0.10 * luc)) dropPickup(e.x, e.y, 'potion_s', 1);
    }
    G.player.gainExp(def.exp || 1);
    if (G.Growth) G.Growth.onKill(e);
    if (G.Pet) G.Pet.onKill(e);
    G.quests.fire('kill', { id: e.defId, e });
  };

  // 体どうしが重ならないように、そっと押し合う。軽い方が多く譲り、主人公は仲間には押されない
  const crowd = [];
  const yields = e => {
    if (e.kind === 'player') return 0.12;
    if (e.kind !== 'enemy') return 1;
    return e.def.boss || e.def.unique || e.isBoss || e.def.noKnockback ? 0 : e.r >= 12 ? 0.5 : 1;
  };
  // 主人公の歩き: 角に引っかかったら、すべって回り込む(木や柱の端に当たって止まらない)
  const SLIP = 15;
  const walk = (e, dx, dy) => {
    const x0 = e.x, y0 = e.y;
    if (!moveEntity(e, dx, dy)) return false;
    const r = e.r * 0.8, side = (fx, fy, ox, oy) => { // (fx,fy)=進む向き (ox,oy)=よける向き
      for (let s = 3; s <= SLIP; s += 3) {
        const cx = e.x + ox * s, cy = e.y + oy * s, ax = cx + fx * (r + 2), ay = cy + fy * (r + 2);
        if (solidAtPx(cx + ox * r, cy + oy * r, e)) return 99;
        if (!solidAtPx(ax + oy * r, ay + ox * r, e) && !solidAtPx(ax - oy * r, ay - ox * r, e)) return s;
      }
      return 99;
    };
    const mx = Math.abs(dx), my = Math.abs(dy), step = Math.hypot(dx, dy);
    if (mx > my * 1.4 && Math.abs(e.x - x0) < mx * 0.5) {
      const a = side(Math.sign(dx), 0, 0, -1), b = side(Math.sign(dx), 0, 0, 1);
      if (Math.min(a, b) < 99) moveEntity(e, 0, (a === b ? Math.sign(dy) || 1 : a < b ? -1 : 1) * Math.min(step * 0.85, Math.min(a, b)));
    } else if (my > mx * 1.4 && Math.abs(e.y - y0) < my * 0.5) {
      const a = side(0, Math.sign(dy), -1, 0), b = side(0, Math.sign(dy), 1, 0);
      if (Math.min(a, b) < 99) moveEntity(e, (a === b ? Math.sign(dx) || 1 : a < b ? -1 : 1) * Math.min(step * 0.85, Math.min(a, b)), 0);
    }
    return true;
  };

  // 人・看板・宝箱・大樹の幹は、升目ではなく丸い当たり。押し返すだけで道はふさがない
  const BODY = { npc: 9, fake: 7 }, THING = { sign: 5, board: 15, chest: 14, rest: 11 };
  const bodyOf = e => (e.kind === 'prop' ? THING[e.type] : BODY[e.kind]) || 0;
  const bump = (p, dt) => {
    const k = Math.min(1, dt * 14);
    const off = (x, y, r, e) => {
      const need = r + p.r * 0.8, dx = p.x - x, dy = p.y - y;
      if (Math.abs(dx) >= need || Math.abs(dy) >= need) return;
      const d = Math.hypot(dx, dy);
      if (d >= need) return;
      const nx = d < 0.5 ? 0 : dx / d, ny = d < 0.5 ? 1 : dy / d, m = (need - d) * k;
      if (e && e.kind === 'fake' && !e.friendDef) moveEntity(e, -nx * m, -ny * m); // 通りすがりの人は、向こうがよける
      else {
        // まっすぐ当たったら、近い側へ流して回り込ませる
        const ax = p.moveX || 0, ay = p.moveY || 0, into = -(ax * nx + ay * ny), t = (ax * -ny + ay * nx) >= -0.02 ? 1 : -1, w = into > 0.3 && p.walkT !== p.bumpT ? m * 1.1 * t : 0;
        moveEntity(p, nx * m - ny * w, ny * m + nx * w);
      }
    };
    for (const e of W.entities) {
      if (e.dead) continue;
      const r = bodyOf(e);
      if (r) off(e.x, e.y, r, e);
    }
    const tr = G.gfx && G.gfx.world && G.gfx.world.trunks;
    if (tr && G.R3D && G.R3D.active()) for (let i = 0; i < tr.length; i += 3) off(tr[i] * 20, tr[i + 1] * 20, tr[i + 2] * 20, null);
    p.bumpT = p.walkT; // 歩いていない間は流さない
  };

  const separate = dt => {
    const p = G.player;
    crowd.length = 0;
    if (p && !p.dead && !p.airborne && !(p.dodgeT > 0)) { crowd.push(p); bump(p, dt); }
    for (const e of W.entities) {
      if (e.dead || e.flying || e.burrowed || e.untargetable || e.dormant) continue; // 眠っている水晶は道をふさがない
      if ((e.kind === 'enemy' && !G.Enemy.peaceful(e)) || e.kind === 'ally' || (e.kind === 'pet' && e.hp > 0)) crowd.push(e);
    }
    const k = Math.min(1, dt * 13);
    for (let i = 0; i < crowd.length; i++) {
      const a = crowd[i], ga = a.kind === 'enemy' ? G.Enemy.gapOf(a) : 0;
      for (let j = i + 1; j < crowd.length; j++) {
        const b = crowd[j], foe = b.kind === 'enemy';
        // 触れれば当たる距離(半径の和+4)のすぐ内側まで。だから敵の攻撃の届き方は変わらない
        const need = a.r + b.r + (a === p ? 3 : 0) + (foe ? G.Enemy.gapOf(b) : 0) + ga;
        let dx = b.x - a.x, dy = b.y - a.y;
        if (Math.abs(dx) >= need || Math.abs(dy) >= need) continue;
        let d = Math.hypot(dx, dy);
        if (d >= need) continue;
        if (d < 0.5) { const t = i * 2.4 + j * 1.7; dx = Math.cos(t); dy = Math.sin(t); d = 1; }
        let wa = a === p && !foe ? 0 : yields(a), wb = yields(b);
        if (a === p && foe && wb === 0) wa = 1;
        const sum = wa + wb;
        if (sum <= 0) continue;
        const m = ((need - d) * k) / (d * sum);
        if (wb && moveEntity(b, dx * m * wb, dy * m * wb) && a === p && foe) wa = 1; // 壁ぎわの敵には、主人公が下がる
        if (wa) moveEntity(a, -dx * m * wa, -dy * m * wa);
      }
    }
  };

  // p のそばに、いま主が出る縄張りがあるか(d は縄張りの端からのマス数)
  const lairNear = (p, d = 9) => W.spawnRecs.some(({ def: q }) => q.boss && !(q.once && G.quests.flags[q.once]) && !(q.night && !G.time.isNight()) && condOk(q.cond)
    && Math.hypot(...[[p.x, 0], [p.y, 1]].map(([v, i]) => Math.max(0, q.area[i] - v / T, v / T - q.area[i] - q.area[i + 2]))) < d);

  const update = dt => {
    W.animT += dt;
    if (W.inkT > 0) W.inkT -= dt; // ヨグリムの墨
    if (G.BeatInfo) G.BeatInfo.active = false; // maestroが毎フレーム立て直す
    // スポーン
    for (const rec of W.spawnRecs) {
      const sp = rec.def;
      if (sp.once && G.quests.flags[sp.once]) continue;
      if (sp.night && !G.time.isNight()) continue;
      if (!condOk(sp.cond)) continue;
      // 群れスケーリング(頭数狩り): プレイヤーLvと救援NPC数で増員
      let want = sp.n;
      if (sp.scale) {
        const allies = W.entities.filter(e => e.kind === 'ally' && !e.dead).length;
        want = Math.min(sp.n + Math.floor(G.player.level / 4) + allies, sp.n * 2 + 2);
      }
      rec.timer -= dt;
      if (rec.alive.size < want && rec.timer <= 0) {
        if (sp.boss && rec.spawned > 0) continue; // ボスは1体のみ
        // 着いてすぐ襲われないように、最初の頭数はなるべく遠くへ置く
        let pos = randOpenPos(sp.area);
        const far = q => q ? G.U.dist(q.x, q.y, G.player.x, G.player.y) : 0;
        if (!sp.boss && rec.spawned < want) for (let i = 0; i < 5 && far(pos) < 340; i++) { const q = randOpenPos(sp.area); if (far(q) > far(pos)) pos = q; }
        const minDist = sp.boss ? 60 : 180; // 固定ボスは近くてもスポーン(縄張りの主)
        if (pos && G.U.dist(pos.x, pos.y, G.player.x, G.player.y) > minDist) {
          const e = spawnEnemy(sp.enemy, pos.x, pos.y, { spawnRec: rec, pack: rec });
          if (e) { rec.alive.add(e); rec.spawned++; }
          // ゾーン到着直後は素早く頭数を揃え、以後は本来のリスポーン間隔
          rec.timer = rec.spawned < want ? 0.6 : (sp.respawn || 20);
        } else rec.timer = 1.5;
      }
    }
    // エンティティ更新
    for (const e of W.entities) if (!e.dead && e.update) e.update(dt);
    separate(dt);
    for (let i = W.entities.length - 1; i >= 0; i--) {
      if (!W.entities[i].dead) continue;
      // 倒す以外の退場(仲間になった・立ち去った)でも出現枠を空ける。空けないと二度と湧かない
      for (const rec of W.spawnRecs) rec.alive.delete(W.entities[i]);
      W.entities.splice(i, 1);
    }
    // 出口判定
    const p = G.player;
    if (p && !p.dead && G.game.mode === 'play') {
      let touched = null;
      for (const ex of (W.zone.exits || [])) {
        const rx = ex.x * T, ry = ex.y * T, rw = (ex.w || 1) * T, rh = (ex.h || 1) * T;
        if (p.x > rx && p.x < rx + rw && p.y > ry && p.y < ry + rh) {
          touched = ex;
          if (ex.cond && !condOk(ex.cond)) {
            // 触れるたびに理由を説明する(離れるまでは繰り返さない)
            if (W.blockedExit !== ex) { W.blockedExit = ex; G.Guide.blocked(ex); }
            continue;
          }
          G.game.changeZone(ex.to, ex.tx, ex.ty);
          return;
        }
      }
      if (!touched) W.blockedExit = null;
      // 地形ダメージ
      const c = tileUnder(p);
      if (c === 'l' && !p.airborne && !p.lavaTick) {
        p.lavaTick = 0.5;
        G.Combat.hitPlayer(12 + G.player.level * 2, { type: 'fire', pure: true, label: '灼熱' });
      }
      if (p.lavaTick) { p.lavaTick -= dt; if (p.lavaTick <= 0) p.lavaTick = null; }
      if (c === '_' && !p.airborne) p.fallIntoPit();
    }
  };

  // ---- 描画 ----
  const PAL = {
    grass: { base: '#3f7a34', alt: '#376d2e', path: '#b39b6d', water: '#2b6b9e' },
    forest: { base: '#2c5c28', alt: '#254f22', path: '#8d7a55', water: '#1f5d8a' },
    swamp: { base: '#4a5c33', alt: '#3f4f2c', path: '#7a7050', water: '#4a6a52' },
    volcano: { base: '#4a3833', alt: '#41302c', path: '#6b5148', water: '#2b6b9e' },
    ruins: { base: '#37414e', alt: '#2f3844', path: '#556273', water: '#274a66' },
    town: { base: '#4f8a41', alt: '#467a39', path: '#c2a878', water: '#2b6b9e' },
    indoor: { base: '#6b5138', alt: '#61492f', path: '#7a5e42', water: '#2b6b9e' },
    cave: { base: '#3a3440', alt: '#332d38', path: '#584e60', water: '#1e3d5c' },
    moon: { base: '#5e6b8f', alt: '#525e80', path: '#9aa3c2', water: '#3b4a80' },
    beach: { base: '#c9b380', alt: '#bfa877', path: '#d8c390', water: '#2e86ab' },
    abyss: { base: '#1a2c40', alt: '#16263a', path: '#2c4560', water: '#0e1a2c' },
  };
  const drawTile = (ctx, c, px, py, tx, ty, pal) => {
    const h = G.U.hash2(tx, ty);
    switch (c) {
      case '.': case 'f': case 'r': case ',': {
        let col = c === ',' ? pal.alt : (c === 'f' ? '#a08b64' : (c === 'r' ? pal.base : (h > 0.5 ? pal.base : pal.alt)));
        ctx.fillStyle = col; ctx.fillRect(px, py, T, T);
        if (c === '.' && h > 0.82) { ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fillRect(px + h * 20, py + h * 14, 3, 3); }
        if (c === 'r' && h > 0.7) { ctx.strokeStyle = 'rgba(94,234,212,.14)'; ctx.strokeRect(px + 4, py + 4, T - 8, T - 8); }
        break;
      }
      case '=': ctx.fillStyle = pal.path; ctx.fillRect(px, py, T, T);
        if (h > 0.75) { ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.arc(px + h * 28, py + (1 - h) * 28, 2.5, 0, 7); ctx.fill(); }
        break;
      case 's': ctx.fillStyle = '#cdb787'; ctx.fillRect(px, py, T, T);
        if (h > 0.8) { ctx.fillStyle = 'rgba(0,0,0,.08)'; ctx.fillRect(px + h * 24, py + h * 20, 3, 2); }
        break;
      case 'h': ctx.fillStyle = pal.alt; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = 'rgba(20,60,20,.55)';
        for (let i = 0; i < 4; i++) {
          const gx = px + ((h * 97 + i * 41) % 26) + 3, gy = py + ((h * 61 + i * 27) % 24) + 4;
          ctx.fillRect(gx, gy, 2, 8);
        }
        break;
      case 'F': ctx.fillStyle = pal.base; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = ['#ff8fa3', '#ffd75e', '#c9a0ff', '#fff'][Math.floor(h * 4)];
        ctx.beginPath(); ctx.arc(px + 8 + h * 14, py + 8 + (1 - h) * 14, 3, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffd75e'; ctx.fillRect(px + 8 + h * 14 - 1, py + 8 + (1 - h) * 14 - 1, 2, 2);
        break;
      case '#': ctx.fillStyle = '#5d5d66'; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = '#6d6d78'; ctx.fillRect(px + 2, py + 2, T - 4, T - 10);
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(px, py + T - 6, T, 6);
        break;
      case '^': ctx.fillStyle = '#7a6a55'; ctx.fillRect(px, py, T, T);
        ctx.strokeStyle = 'rgba(0,0,0,.3)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(px + 4, py + 6 + h * 8); ctx.lineTo(px + T - 4, py + 2 + h * 12); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(px + 6, py + 20); ctx.lineTo(px + T - 6, py + 16 + h * 8); ctx.stroke();
        break;
      case 'T': {
        ctx.fillStyle = pal.alt; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = '#5a4632'; ctx.fillRect(px + T / 2 - 3, py + T / 2, 6, T / 2);
        const g = h > 0.5 ? '#2e6b28' : '#27541f';
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(px + T / 2, py + T / 2 - 4, 14 + h * 3, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.08)';
        ctx.beginPath(); ctx.arc(px + T / 2 - 4, py + T / 2 - 9, 5, 0, 7); ctx.fill();
        break;
      }
      case '~': {
        ctx.fillStyle = pal.water; ctx.fillRect(px, py, T, T);
        const ph = Math.sin(W.animT * 2 + tx * 1.3 + ty * 0.9);
        ctx.fillStyle = 'rgba(255,255,255,.10)';
        if (ph > 0.4) ctx.fillRect(px + 4 + ph * 6, py + 10 + h * 12, 12, 2);
        break;
      }
      case 'o': { // 気泡孔(深海の空気溜まり)
        ctx.fillStyle = pal.alt; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = '#2c4560'; ctx.beginPath(); ctx.arc(px + T / 2, py + T / 2, 9, 0, 7); ctx.fill();
        for (let i = 0; i < 3; i++) {
          const bp = (W.animT * 0.7 + h + i * 0.33) % 1;
          ctx.fillStyle = `rgba(207,232,255,${0.7 - bp * 0.6})`;
          ctx.beginPath(); ctx.arc(px + T / 2 + Math.sin(bp * 9 + i) * 5, py + T / 2 - bp * 26, 2.5 + i, 0, 7); ctx.fill();
        }
        break;
      }
      case '_': ctx.fillStyle = '#0a0a12'; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = 'rgba(255,255,255,.03)'; if (h > 0.9) ctx.fillRect(px + h * 28, py + h * 20, 2, 2);
        break;
      case 'l': {
        const f = 0.5 + 0.5 * Math.sin(W.animT * 3 + tx * 2.1 + ty * 1.7);
        ctx.fillStyle = `rgb(${200 + f * 55},${60 + f * 60},20)`; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = 'rgba(255,240,120,.5)';
        if (h > 0.6) ctx.fillRect(px + h * 20, py + (1 - h) * 20, 4 + f * 3, 3);
        break;
      }
      case 'c': ctx.fillStyle = '#2f3844'; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = `rgba(140,220,255,${0.75 + 0.2 * Math.sin(W.animT * 2 + h * 9)})`;
        ctx.beginPath();
        ctx.moveTo(px + T / 2, py + 3); ctx.lineTo(px + T - 5, py + T / 2 + 4);
        ctx.lineTo(px + T / 2, py + T - 2); ctx.lineTo(px + 5, py + T / 2 + 4);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(px + T / 2 - 1, py + 6, 2, 8);
        break;
      case 'w': {
        const wallAt = (i, j) => W.grid[j] && W.grid[j][i] === 'w', front = !wallAt(tx, ty + 1);
        if (front) { // 家の正面: 漆喰の壁と窓
          ctx.fillStyle = '#e2d5bb'; ctx.fillRect(px, py, T, T);
          ctx.fillStyle = '#6b4a30'; ctx.fillRect(px, py, T, 3); ctx.fillRect(px + 9, py + 9, 14, 13);
          ctx.fillStyle = G.time.isNight() ? '#ffd98a' : '#7fa6c0'; ctx.fillRect(px + 11, py + 11, 4.5, 9); ctx.fillRect(px + 16.5, py + 11, 4.5, 9);
          ctx.fillStyle = '#8f8a82'; ctx.fillRect(px, py + T - 5, T, 5);
        } else { // 屋根
          ctx.fillStyle = wallAt(tx, ty - 1) ? '#c0623c' : '#cf7046'; ctx.fillRect(px, py, T, T);
          ctx.fillStyle = 'rgba(70,20,10,.22)';
          for (let i = 0; i < 4; i++) { ctx.fillRect(px, py + i * 8 + 7, T, 1.5); for (let q = 0; q < 2; q++) ctx.fillRect(px + q * 16 + (i % 2 ? 4 : 12), py + i * 8, 1.5, 7); }
        }
        break;
      }
      case 'b': ctx.fillStyle = '#8a6a45'; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = 'rgba(0,0,0,.2)';
        for (let i = 1; i < 4; i++) ctx.fillRect(px, py + i * 8, T, 1.5);
        break;
      case '*': ctx.fillStyle = '#37414e'; ctx.fillRect(px, py, T, T);
        ctx.fillStyle = '#59677a';
        ctx.beginPath(); ctx.moveTo(px + 4, py + T - 4); ctx.lineTo(px + T / 2 + h * 6, py + 4 + h * 8);
        ctx.lineTo(px + T - 4, py + T - 4); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(94,234,212,.25)'; ctx.strokeRect(px + 8, py + T - 12, 8, 4);
        break;
      case 'g': {
        const f = 0.5 + 0.5 * Math.sin(W.animT * 2.5 + (tx + ty) * 0.8);
        ctx.fillStyle = '#252d3a'; ctx.fillRect(px, py, T, T);
        ctx.strokeStyle = `rgba(94,234,212,${0.25 + f * 0.4})`; ctx.lineWidth = 2;
        ctx.strokeRect(px + 5, py + 5, T - 10, T - 10);
        ctx.fillStyle = `rgba(94,234,212,${0.2 + f * 0.3})`; ctx.fillRect(px + T / 2 - 2, py + T / 2 - 2, 4, 4);
        break;
      }
      case 'D': {
        const open = W.zone.gateFlag && G.quests.flags[W.zone.gateFlag];
        ctx.fillStyle = open ? pal.base : '#20262e'; ctx.fillRect(px, py, T, T);
        if (!open) {
          ctx.fillStyle = '#4a5563'; ctx.fillRect(px + 2, py, T - 4, T);
          ctx.strokeStyle = '#94ecd8'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(px + T / 2, py + T / 2, 6, 0, 7); ctx.stroke();
          ctx.fillStyle = '#94ecd8'; ctx.fillRect(px + T / 2 - 1, py + T / 2, 2, 6);
        }
        break;
      }
      case 'M': {
        const open = G.time.isFullMoon() && G.time.isNight();
        ctx.fillStyle = open ? '#1a2340' : '#2a2f3a'; ctx.fillRect(px, py, T, T);
        ctx.strokeStyle = open ? `rgba(220,225,255,${0.6 + 0.4 * Math.sin(W.animT * 3)})` : 'rgba(160,160,180,.5)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px + T / 2, py + T / 2, 10, 0, 7); ctx.stroke();
        ctx.beginPath(); ctx.arc(px + T / 2 + 3, py + T / 2 - 2, 7, 0, 7); ctx.stroke();
        break;
      }
      default: ctx.fillStyle = '#05060a'; ctx.fillRect(px, py, T, T);
    }
  };

  const draw = (ctx, cam, vw, vh) => {
    const pal = PAL[W.zone.biome] || PAL.grass;
    // 画素の境目にそろえて(継ぎ目の線を出さない)、地図の外は端の地形を続けて描く
    const k = (ctx.canvas && ctx.canvas.width / vw) || 1, sx = Math.round(cam.x * k) / k, sy = Math.round(cam.y * k) / k;
    const x0 = Math.floor(cam.x / T), y0 = Math.floor(cam.y / T), x1 = Math.ceil((cam.x + vw) / T), y1 = Math.ceil((cam.y + vh) / T);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        drawTile(ctx, W.grid[G.U.clamp(ty, 0, W.th - 1)][G.U.clamp(tx, 0, W.tw - 1)], tx * T - sx, ty * T - sy, tx, ty, pal);
      }
    }
    // y座標ソートで前後関係
    const drawables = W.entities.filter(e => !e.dead && e.draw);
    if (G.player && !G.player.dead) drawables.push(G.player);
    drawables.sort((a, b) => (a.y + (a.zOrder || 0)) - (b.y + (b.zOrder || 0)));
    if (G.Labels) { G.Labels.begin(vw, vh); G.Labels.at(0, 0, 1, null); }
    for (const e of drawables) e.draw(ctx, cam);
    if (G.Labels) G.Labels.flush(ctx, vw, vh); // 名札は人物の後
  };

  return {
    get S() { return W; },
    get zone() { return W.zone; }, get zoneId() { return W.zoneId; },
    get entities() { return W.entities; },
    get pxW() { return W.tw * T; }, get pxH() { return W.th * T; },
    get animT() { return W.animT; },
    get bossActive() { return W.bossActive; }, set bossActive(e) { W.bossActive = e; },
    tile, isSolidFor, solidAtPx, moveEntity, walk, bodyOf, tileUnder, load, add, spawnEnemy,
    enemies, near, hitNear, bodyR, interactables, notifyNoise, dropPickup, onEnemyDeath, update, draw, randOpenPos, lairNear, nearestOpen, reachablePos,
  };
})();
