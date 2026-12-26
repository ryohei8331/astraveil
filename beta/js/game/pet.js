'use strict';
// モンスター仲間(テイム)システム
// 弱った敵(HP25%以下)に食料を差し出すと、確率で仲間になる。
// 仲間は連れ歩けて、近くの敵を自動で攻撃してくれる。上限3体、セーブに永続化。
G.Pet = (() => {
  const MAX = 3;
  const S = { list: [], active: [] }; // list: 手持ち、active: 現在連れているindex

  const foodIds = () => ['bread', 'meat_skewer', 'ration', 'moon_dango']
    .filter(id => G.Items.count(id) > 0);

  // 弱った敵の頭上に「食べさせられる」印を出すか(UI/enemyから参照)
  // 主(ボス)と、その体の一部や呼び出された物(data の part)は、餌では動かない。記録から出た影(echo)も同じ
  const wild = def => !!def && !def.boss && !def.unique && !def.part;
  const canTame = e => e.kind === 'enemy' && !e.dead && wild(e.def) && !e.master && !e.rider && !e.echo && e.hp / e.hpMax <= 0.25;

  const tryTame = (enemy, foodId) => {
    if (!canTame(enemy)) { G.ui.toast('もっと弱らせないと食べてくれない'); return false; }
    if (!G.Items.count(foodId)) return false;
    if (S.list.length >= 12) { G.ui.toast('もう新しい仲間は覚えきれない(12体上限)'); return false; }
    G.Items.remove(foodId, 1);
    G.audio.sfx('eat');
    G.fx.burst(enemy.x, enemy.y - 12, '#ffd75e', 12, 100);
    // 成功率: 基本30% + LUC*0.8% + 好物ボーナス
    const like = LIKES[enemy.defId] || [];
    const bonus = like.includes(foodId) ? 0.35 : 0;
    const rate = Math.min(0.95, 0.30 + G.player.stats.LUC * 0.008 + bonus + (enemy.fedN || 0) * 0.2);
    if (Math.random() > rate) {
      // すぐには逃げない。しばらくおとなしくしているので、続けてあげられる(あげるほど、なつきやすい)
      enemy.fedN = (enemy.fedN || 0) + 1;
      enemy.calmT = 8;
      enemy.aggro = false;
      enemy.state = 'idle';
      enemy.stateT = 0;
      enemy.kbx = enemy.kby = 0;
      G.ui.toast(foodIds().length ? `${enemy.def.name}は食べた。もう少しで心を開きそうだ。続けてあげてみよう` : `${enemy.def.name}は食べた。もう少しだったが、食べ物が尽きた`, { icon: 'paw' });
      return false;
    }
    // 成功
    const nick = randomNick(enemy.def);
    const spec = {
      defId: enemy.defId, nick, level: 1, exp: 0,
      hp: enemy.hpMax, hpMax: enemy.hpMax,
      atk: enemy.def.atk || 8,
    };
    S.list.push(spec);
    const joins = S.active.length < MAX; // いっぱいなら、休んで待つ
    if (joins) S.active.push(S.list.length - 1);
    enemy.dead = true;
    G.fx.ring(enemy.x, enemy.y, '#ffd75e', 60, 0.7);
    G.audio.sfx('quest');
    G.ui.notice({ kind: 'ex', eyebrow: `${enemy.def.name}が仲間になった`, title: `『${nick}』`, sub: joins ? 'いっしょに歩き、戦ってくれる' : `連れて歩けるのは${MAX}体まで。休んで待っている(メニューの「仲間」で交代)`, dur: joins ? 3.4 : 5 });
    G.quests.fire('tame', { id: enemy.defId });
    if (joins) spawnActivePet(spec);
    return true;
  };

  // 仲間は、いっしょに敵を倒すか、餌をもらうと育つ
  const need = lv => 3 + lv * 3;
  const grow = (pet, n) => {
    const s = pet.spec;
    s.exp = (s.exp || 0) + n;
    while (s.level < 30 && s.exp >= need(s.level)) {
      s.exp -= need(s.level); s.level++;
      s.hpMax = Math.round(s.hpMax * 1.08 + 3); s.hp = s.hpMax; s.atk = Math.round((s.atk * 1.06 + 0.6) * 10) / 10;
      pet.hpMax = s.hpMax; pet.hp = s.hpMax; pet.atk = s.atk;
      G.fx.ring(pet.x, pet.y, '#7ee0a3', 44, 0.6); G.audio.sfx('quest');
      G.ui.toast(`『${s.nick}』がレベル${s.level}になった`);
    }
  };
  // 敵が倒れた時: いっしょにいた仲間は、誰がとどめを刺しても育つ
  const onKill = foe => {
    for (const e of G.world.entities) if (e.kind === 'pet' && !e.dead && e.hp > 0 && G.U.dist(e.x, e.y, foe.x, foe.y) < 420) grow(e, foe.def.boss || foe.def.unique ? 8 : 1);
  };
  // 傷ついた仲間に食べ物をあげる: 全回復。好物ならよく育つ
  const hungry = e => e.kind === 'pet' && !e.dead && e.hp > 0 && e.hp < e.hpMax * 0.7;
  const feed = (pet, foodId) => {
    if (!G.Items.remove(foodId, 1)) return false;
    const like = (LIKES[pet.defId] || []).includes(foodId);
    pet.hp = pet.hpMax; pet.fedT = 1.2;
    G.audio.sfx('eat'); G.fx.burst(pet.x, pet.y - 12, '#ffd75e', 12, 100);
    G.ui.toast(like ? `『${pet.spec.nick}』は大喜びで食べた。元気いっぱいになった` : `『${pet.spec.nick}』はよく食べて、元気になった`);
    grow(pet, like ? 3 : 1);
    return true;
  };

  const LIKES = {
    slime: ['bread'], goblin: ['meat_skewer'], goblin_chief: ['meat_skewer'],
    packhound: ['meat_skewer', 'ration'], ember_hound: ['meat_skewer'],
    forest_stalker: ['moon_dango'], bog_serpent: ['meat_skewer'],
    magma_slime: ['bread'], crystal_scorpion: ['ration'], rust_walker: ['ration'],
    night_wisp: ['moon_dango'], mudlurker: ['ration'],
  };

  const NICK_PARTS = {
    pre: ['ちび', '小さな', 'ふわり', 'ぽむ', 'ころ', 'ぷに', 'もふ', 'ちゅる', 'こま', 'るる', 'たま', 'ぽち', 'みけ', 'しろ', 'くろ', 'あお', 'もも'],
    post: ['丸', '太', '助', '子', '介', 'ちゃん', '坊', '姫'],
  };
  const randomNick = def => G.U.choice(NICK_PARTS.pre) + G.U.choice(NICK_PARTS.post);

  const spawnActivePet = spec => {
    const p = G.player;
    G.world.add(makePetEntity(spec, p.x + G.U.rnd(-30, 30), p.y + G.U.rnd(-30, 30)));
  };

  const summonAll = () => {
    const p = G.player;
    for (const idx of S.active) {
      const spec = S.list[idx];
      if (!spec) continue;
      const already = G.world.entities.find(e => e.kind === 'pet' && e.spec === spec);
      if (already) continue;
      G.world.add(makePetEntity(spec, p.x + G.U.rnd(-30, 30), p.y + G.U.rnd(-30, 30)));
    }
  };
  // 連れている顔ぶれ(active)に場の仲間を合わせる。メニューの「仲間」で入れ替えた・別れた直後に呼ぶ
  const sync = () => {
    const on = S.active.map(i => S.list[i]).filter(Boolean);
    for (const e of G.world.entities) if (e.kind === 'pet' && !on.includes(e.spec)) e.dead = true;
    for (const spec of on) if (!G.world.entities.some(e => e.kind === 'pet' && !e.dead && e.spec === spec)) spawnActivePet(spec);
  };
  const dismissAll = () => {
    for (const e of G.world.entities) if (e.kind === 'pet') e.dead = true;
  };

  const makePetEntity = (spec, x, y) => {
    const def = G.DATA.enemies[spec.defId] || { name: '?', color: '#8a8a8a', shape: 'blob', r: 10 };
    return {
      kind: 'pet', defId: spec.defId, spec, x, y, r: def.r || 10, hp: spec.hp, hpMax: spec.hpMax,
      atk: spec.atk, dead: false, t: 0, atkCd: 0, facing: 0, target: null, respawnT: 0,
      def, // 敵の描画コードに流用するため
      update(dt) {
        this.t += dt;
        this.atkCd -= dt;
        if (this.hp <= 0) { // 一時ダウン: 5秒で復活
          this.respawnT = (this.respawnT || 5) - dt;
          if (this.respawnT <= 0) {
            this.hp = Math.round(this.hpMax * 0.6); this.respawnT = 0;
            const p = G.player;
            this.x = p.x + G.U.rnd(-30, 30); this.y = p.y + G.U.rnd(-30, 30);
            G.fx.ring(this.x, this.y, '#ffd75e', 30, 0.4);
          }
          return;
        }
        const p = G.player;
        // 近い敵を探す
        const foes = G.world.enemies();
        const spare = S.list.length < 12 && foodIds().length > 0;
        this.target = null; let best = 240;
        for (const f of foes) {
          if (f.untargetable || f.dormant || f.calmT > 0 || G.Enemy.peaceful(f)) continue;
          // 主人のすぐそばで弱った相手は、餌をあげる間(6秒)だけ待つ。その後はふつうに倒す
          if (spare && canTame(f) && G.U.dist(p.x, p.y, f.x, f.y) < 140 && (f.spareT = (f.spareT || 0) + dt) < 6) continue;
          const d = G.U.dist(this.x, this.y, f.x, f.y);
          if (d < best) { best = d; this.target = f; }
        }
        if (this.target) {
          const t = this.target, d = G.U.dist(this.x, this.y, t.x, t.y);
          const a = G.U.angTo(this.x, this.y, t.x, t.y);
          this.facing = a;
          if (d > 28) {
            const spd = (this.def.speed || 70) * 1.15;
            G.world.moveEntity(this, Math.cos(a) * spd * dt, Math.sin(a) * spd * dt);
          } else if (this.atkCd <= 0) {
            this.atkCd = 0.9;
            const dmg = Math.round(this.atk * (0.9 + this.spec.level * 0.08));
            t.hp -= dmg;
            G.fx.float(t.x, t.y - 22, dmg, { color: '#ffd0a0', size: 12 });
            G.fx.burst(t.x, t.y - 6, '#ffd0a0', 5, 80);
            t.aggro = true; if (!t.target) t.target = this;
            if (t.hp <= 0 && !t.dead) t.die();
          }
        } else {
          const d = G.U.dist(this.x, this.y, p.x, p.y);
          if (d > 90) {
            const a = G.U.angTo(this.x, this.y, p.x, p.y);
            this.facing = a;
            const x0 = this.x, y0 = this.y, spd = Math.max(130, d * 0.9); // 離れるほど急いで追いつく
            G.world.walk(this, Math.cos(a) * spd * dt, Math.sin(a) * spd * dt);
            this.lostT = Math.hypot(this.x - x0, this.y - y0) < spd * dt * 0.3 ? (this.lostT || 0) + dt : 0;
            if (d > 460 || this.lostT > 1.6) { // 壁や川の向こうに取り残されたら、そばへ戻る
              const q = G.world.nearestOpen(p.x - Math.cos(p.facing) * 34, p.y - Math.sin(p.facing) * 34);
              this.x = q.x; this.y = q.y; this.lostT = 0;
              G.fx.ring(q.x, q.y, '#7ee0a3', 26, 0.35);
            }
          }
        }
      },
      onHit(dmg) {
        this.hp -= dmg;
        if (this.hp <= 0) { this.hp = 0; this.respawnT = 5; G.fx.burst(this.x, this.y, '#8a5a5a', 12, 100); }
      },
      draw(ctx, cam) {
        if (this.hp <= 0) return; // ダウン中は非表示
        const px = this.x - cam.x, py = this.y - cam.y;
        ctx.save();
        // 味方の印: 足元の緑の輪
        ctx.fillStyle = 'rgba(8,6,16,.28)';
        ctx.beginPath(); ctx.ellipse(px, py + this.r * 0.52, this.r * 0.9, this.r * 0.32, 0, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(126,234,166,.75)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.ellipse(px, py + this.r * 0.52, this.r * 1.05, this.r * 0.4, 0, 0, 7); ctx.stroke();
        // 野生の時と同じ姿で、ひと回り小さく
        ctx.translate(px, py); ctx.scale(0.78, 0.78);
        G.Enemy.paintShape(ctx, this);
        ctx.restore();
        // 名前+HP
        G.Labels.add(ctx, px, py - this.r * 1.7 - 8, { text: this.spec.nick, color: '#9cf0bc', size: 10, pri: 40 });
        G.Labels.add(ctx, px, py - this.r * 1.7 - 5, { bar: this.hp / this.hpMax, w: 22, h: 3, color: '#7ee0a3', pri: 41 });
      },
    };
  };

  const load = d => {
    if (!d) return;
    // 主の触手などを仲間にできた頃の記録: その分だけ帰して、残りの仲間と同行の番号はそのまま引き継ぐ
    const all = (d.list || []).filter(s => s && s.defId), def = s => G.DATA.enemies[s.defId], gone = all.filter(s => def(s) && !wild(def(s)));
    S.list = all.filter(s => !gone.includes(s));
    S.active = (d.active || []).map(i => S.list.indexOf((d.list || [])[i])).filter((i, n, a) => i >= 0 && a.indexOf(i) === n);
    for (const s of gone) G.game.defer(1.5, () => G.ui.toast(`『${s.nick}』(${def(s).name})は、主のもとへ帰っていった`, { icon: 'paw' })); // 幕が上がってから知らせる
  };
  const save = () => ({ list: S.list, active: S.active });
  const reset = () => { S.list = []; S.active = []; };

  return {
    tryTame, canTame, wild, feed, hungry, onKill, need, likes: (e, foodId) => (LIKES[e.defId] || []).includes(foodId), summonAll, dismissAll, sync, foodIds, MAX,
    get list() { return S.list; }, get active() { return S.active; },
    save, load, reset,
    setActive(indices) { S.active = indices.slice(0, MAX); },
    removeAt(i) { S.list.splice(i, 1); S.active = S.active.filter(x => x !== i).map(x => x > i ? x - 1 : x); },
  };
})();
