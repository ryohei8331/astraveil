'use strict';
// 町の暮らし: 店の人のほかに町にいる、子ども・掃除をする人・荷を運ぶ人・腰かけて休む人。
// 話しかける相手ではないので「調べる」の印は出ない。近づくとこちらを見て、ひとこと言うことがある。
// 旅の開拓者(npc.js の createFake)の歩き方と立ち話も、ここで受け持つ。
// 体と仕草は js/gfx/actors_people.js の D.folk が e.act を読んで決める。
G.TownLife = (() => {
  const T = G.TILE;
  const { rnd, chance, choice } = G.U;
  const px = q => ({ x: q[0] * T, y: q[1] * T });

  // ======== 町ごとの顔ぶれ ========
  // 場所はタイルの番号(小数で中ほども指せる)
  //   tag 鬼ごっこ: at 遊び場の中心, r 広さ(タイル) / sweep 掃除: 回る場所 / carry 荷運び: 通る道 / sit 焚き火の丸太 / drill 木剣の稽古と見物
  const CAST = {
    alba_town: [
      { role: 'tag', look: ['child_boy', 'child_girl'], at: [10.1, 10.3], r: 1.9 },
      { role: 'sweep', look: 'town_f', path: [[3.7, 10.1], [5.3, 9.9], [6.9, 10.1]] },
      { role: 'carry', look: 'town_m', cargo: 'apple', path: [[15.5, 6.5], [15.3, 8.8], [9.4, 8.6], [8.7, 6.7]] },
      { role: 'sit', look: 'town_old', at: [15.52, 11.66] },
    ],
    brenzal_town: [
      { role: 'drill', look: ['child_boy', 'child_girl'], at: [9.9, 10.4] },
      { role: 'carry', look: 'town_m2', cargo: 'ore', path: [[8.9, 5.0], [9.2, 8.5], [15.4, 8.8], [15.7, 6.6]] },
      { role: 'sweep', look: 'town_f2', path: [[3.7, 10.1], [5.3, 9.9], [6.9, 10.1]] },
      { role: 'sit', look: 'town_old2', at: [14.5, 12.66] },
    ],
    terce_town: [
      { role: 'tag', look: ['child_girl', 'child_boy'], at: [9.7, 10.4], r: 1.9 },
      { role: 'carry', look: 'town_m3', cargo: 'orange', path: [[15.4, 6.6], [15.3, 8.8], [9.4, 8.6], [8.9, 6.7]] },
      { role: 'sweep', look: 'town_f3', path: [[15.6, 10.3], [17.6, 10.6], [19.4, 10.3]] },
      { role: 'sit', look: 'town_old3', at: [14.5, 12.66] },
    ],
    quinsia: [
      { role: 'tag', look: ['child_boy', 'child_girl'], at: [7.6, 10.1], r: 1.6 },
      { role: 'carry', look: 'town_m4', cargo: 'fish', path: [[21.4, 12.4], [20.8, 10.2], [17.4, 8.7], [17.6, 6.8]] },
      { role: 'sweep', look: 'town_f4', path: [[7.4, 6.8], [8.8, 5.9], [8.9, 7.2]] },
      { role: 'sit', look: 'town_old', at: [14.5, 9.66] },
    ],
    lunaria: [
      { role: 'tag', look: ['child_hare', 'child_hare2'], at: [9.4, 11.9], r: 1.8 },
      { role: 'sweep', look: 'hare_f', path: [[15.2, 10.6], [17.0, 10.9], [18.8, 10.6]] },
    ],
  };
  const SAY = {
    child: ['わっ、開拓者さんだ!', 'その剣、本物?', 'つぎは負けないぞー!', '森のぬし、見たことある?', 'ねえねえ、強いの?', 'いっしょにあそぶ?'],
    hare: ['にんげんだ! ほんもの?', '耳、さわっちゃだめだよ', '月がきれいな晩は、はねたくなるの', 'おそとの話、聞かせて!'],
    sweep: ['おや、おでかけかい。気をつけてね', '落ち葉がなくならないねえ', '足もと、ほこりが立つよ。ごめんね'],
    carry: ['おっと、通るよ!', 'ふう、重い重い', 'いい品が入ってるよ、店で見てってくれ'],
    sit: ['火のそばはいいもんじゃ', 'わしも昔は、あの丘の向こうまで行ったもんだ', '若いの、休める時に休んでおけ'],
  };

  // ======== 歩く ========
  // 進んだら false、着いたか、つかえてあきらめたら true
  const walk = (e, x, y, v, dt) => {
    const dx = x - e.x;
    const dy = y - e.y;
    const d = Math.hypot(dx, dy);
    if (d < 3) {
      e.jam = 0;
      return true;
    }
    const s = Math.min(d, v * dt);
    const ox = e.x;
    const oy = e.y;
    e.facing = Math.atan2(dy, dx);
    G.world.moveEntity(e, (dx / d) * s, (dy / d) * s);
    e.jam = Math.hypot(e.x - ox, e.y - oy) < s * 0.3 ? (e.jam || 0) + dt : 0;
    if (e.jam < 0.7) return false;
    e.jam = 0;
    return true;
  };
  // 主人公が歩いてぶつかりそうなら、横へよける
  const giveWay = (e, dt) => {
    const p = G.player;
    if (!p) return false;
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d > 20 || d < 0.01) return false;
    const mx = p.x - (e.hx === undefined ? p.x : e.hx);
    const my = p.y - (e.hy === undefined ? p.y : e.hy);
    e.hx = p.x;
    e.hy = p.y;
    let ax = dx / d;
    let ay = dy / d;
    const m = Math.hypot(mx, my);
    if (m > 0.05 && m < 12) { // 進む向きの、近いほうの横へ
      const side = mx * dy - my * dx >= 0 ? 1 : -1;
      ax += (-my / m) * side * 1.6;
      ay += (mx / m) * side * 1.6;
    }
    const l = Math.hypot(ax, ay) || 1;
    const s = (20 - d) * 7 * dt;
    G.world.moveEntity(e, (ax / l) * s, (ay / l) * s);
    return true;
  };
  const hasTalk = o => o.kind === 'npc' || (o.kind === 'prop' && !!o.interact);
  // まっすぐ歩いて行けるか。店の人・看板・焚き火のそばは通らない
  const clear = (e, x, y) => {
    const dx = x - e.x;
    const dy = y - e.y;
    const d = Math.hypot(dx, dy);
    const n = Math.ceil(d / 9);
    for (let i = 1; i <= n; i++) {
      const qx = e.x + (dx * i) / n;
      const qy = e.y + (dy * i) / n;
      for (const [ox, oy] of [[12, 0], [-12, 0], [0, 12], [0, -12]]) if (G.world.solidAtPx(qx + ox, qy + oy, e)) return false;
      const c = G.world.tile(Math.floor(qx / T), Math.floor(qy / T));
      if (c === '~' || c === '_' || c === 'l') return false;
    }
    for (const o of G.world.entities) {
      if (o === e || o.dead || (o.kind !== 'npc' && o.kind !== 'prop')) continue;
      const u = d ? Math.max(0, Math.min(1, ((o.x - e.x) * dx + (o.y - e.y) * dy) / (d * d))) : 0;
      if (Math.hypot(e.x + dx * u - o.x, e.y + dy * u - o.y) < 30) return false;
      if (hasTalk(o) && Math.hypot(x - o.x, y - o.y) < 72) return false; // 立ち止まるのは、話しかける相手から離れた所
    }
    return true;
  };

  // ======== 旅の開拓者の歩き方 ========
  // 行き先を決めて歩き、着いたら立ち止まる。ひまな人どうしが近くにいれば、向かい合って立ち話をする
  const near = [];
  const stroll = (e, dt) => {
    const m = e.mate;
    if (m) {
      e.mateT -= dt;
      e.facing = G.U.angTo(e.x, e.y, m.x, m.y);
      if (e.mateT > 0 && !m.dead && m.mate === e && G.U.dist(e.x, e.y, m.x, m.y) < 80) return;
      e.mate = null;
      if (m.mate === e) {
        m.mate = null;
        m.wanderT = rnd(1, 4);
      }
      e.wanderT = rnd(1, 5);
      return;
    }
    // 主人公がそばに来たら、少しのあいだ立ち止まる(話しかけやすいように)
    const pd = G.player ? G.U.dist(e.x, e.y, G.player.x, G.player.y) : 1e9;
    if (pd > 90) e.heed = 4;
    else if (e.goal && pd < 46 && e.heed > 0) {
      e.heed -= dt;
      e.facing = G.U.angTo(e.x, e.y, G.player.x, G.player.y);
      giveWay(e, dt);
      return;
    }
    if (e.goal) {
      if (!walk(e, e.goal.x, e.goal.y, 32, dt)) return;
      const o = e.goal.meet;
      e.goal = null;
      e.wanderT = rnd(4, 11);
      if (o && !o.dead && !o.goal && !o.mate && G.U.dist(e.x, e.y, o.x, o.y) < 60) {
        e.mate = o;
        o.mate = e;
        e.mateT = o.mateT = rnd(9, 20);
      }
      return;
    }
    e.wanderT -= dt;
    if (giveWay(e, dt)) return;
    // 店の人・看板・門の前に立ちふさがらない(話したい相手の代わりに、この人へ話しかけてしまう)
    e.yieldT = (e.yieldT || 0) - dt;
    if (e.yieldT <= 0) {
      e.yieldT = 0.4;
      const o = G.world.near(e.x, e.y, 70, q => q !== e && hasTalk(q))[0];
      if (o) {
        const a = G.U.angTo(o.x, o.y, e.x, e.y) + rnd(-0.7, 0.7);
        const d = 76 - G.U.dist(o.x, o.y, e.x, e.y);
        e.goal = { x: e.x + Math.cos(a) * d, y: e.y + Math.sin(a) * d };
        return;
      }
    }
    if (e.wanderT > 0) return;
    e.wanderT = rnd(2, 5);
    near.length = 0;
    for (const o of G.world.entities) if (o !== e && o.kind === 'fake' && !o.dead && !o.doppel && !o.goal && !o.mate && G.U.dist(o.x, o.y, e.x, e.y) < 260) near.push(o);
    if (near.length && chance(0.5)) {
      const o = choice(near);
      const a = G.U.angTo(o.x, o.y, e.x, e.y) + rnd(-0.6, 0.6);
      const g = { x: o.x + Math.cos(a) * 24, y: o.y + Math.sin(a) * 24, meet: o };
      if (clear(e, g.x, g.y)) {
        e.goal = g;
        return;
      }
    }
    const S = G.world.S;
    for (let i = 0; i < 10; i++) {
      const tx = Math.floor(rnd(1, S.tw - 1));
      const ty = Math.floor(rnd(1, S.th - 1));
      if (G.world.tile(tx, ty) !== '=' && i < 6) continue; // なるべく道の上へ
      const x = (tx + rnd(0.25, 0.75)) * T;
      const y = (ty + rnd(0.25, 0.75)) * T;
      const d = G.U.dist(x, y, e.x, e.y);
      if (d < 70 || d > 340 || !clear(e, x, y)) continue;
      e.goal = { x, y };
      return;
    }
  };

  // ======== 町に暮らす人 ========
  const say = (e, text, sec = 3.2) => {
    e.bubble = text;
    e.bubbleT = sec;
  };
  // 夜と雨の間、子どもと外仕事の人は家にいる。主との戦いの間は、みんな隠れる
  const home = e => {
    const w = G.weather ? G.weather.type : 'clear';
    if (G.world.S.bossActive) return true;
    if (e.role === 'sit') return false;
    const hare = e.look.startsWith('child_hare') || e.look === 'hare_f'; // 月の兎は夜に起きている
    return (!hare && G.time.isNight()) || w === 'rain';
  };
  const ROLE = {
    // 鬼ごっこ。片方の子がまとめて2人ぶんを進める
    tag(e, dt) {
      const g = e.team;
      if (g.kids[0] !== e) return;
      const c = g.kids[g.it]; // 鬼
      const r = g.kids[1 - g.it];
      g.t -= dt;
      if (g.mode === 'run') {
        const gap = G.U.dist(c.x, c.y, r.x, r.y);
        if (gap < 15 && g.t < 0) {
          g.mode = 'caught';
          g.t = 1.5;
          g.n++;
          c.act = 'cheer';
          r.act = 'laugh';
          c.facing = G.U.angTo(c.x, c.y, r.x, r.y);
          r.facing = G.U.angTo(r.x, r.y, c.x, c.y);
          return;
        }
        c.act = r.act = 'run';
        walk(c, r.x, r.y, 63 + 8 * Math.sin(g.t * 1.3), dt);
        if (!r.goal || gap < 26 || walk(r, r.goal.x, r.goal.y, 62, dt)) {
          if (!r.goal || (r.pickT = (r.pickT || 0) - dt) <= 0) {
            r.goal = flee(g, c, r);
            r.pickT = 0.35;
          }
          if (gap < 26) walk(r, r.goal.x, r.goal.y, 62, dt);
        }
        return;
      }
      if (g.mode === 'caught') {
        if (g.t > 0) return;
        g.it = 1 - g.it;
        g.kids.forEach(k => (k.goal = null));
        if (g.n >= 3) {
          g.n = 0;
          g.mode = 'rest';
          g.t = rnd(8, 15);
        } else {
          g.mode = 'run';
          g.t = 0.9;
        }
        return;
      }
      // ひと休み。真ん中に集まって、おしゃべりする
      const p = G.player;
      let there = 0;
      g.kids.forEach((k, i) => {
        if (walk(k, g.x + (i ? 13 : -13), g.y, 40, dt)) {
          there++;
          const o = g.kids[1 - i];
          const close = G.U.dist(k.x, k.y, p.x, p.y) < 84;
          k.act = close ? 'gaze' : (g.t + i * 2) % 4 < 2 ? 'chat' : 'idle';
          k.facing = close ? G.U.angTo(k.x, k.y, p.x, p.y) : G.U.angTo(k.x, k.y, o.x, o.y);
        } else k.act = 'run';
      });
      if (there === 2 && g.t < 0) {
        g.mode = 'run';
        g.t = 1.1;
        g.kids.forEach(k => (k.goal = null));
      }
    },
    // 木剣の稽古(1人目)と、それを見る子(2人目)
    drill(e) {
      const g = e.team;
      const p = G.player;
      const close = G.U.dist(e.x, e.y, p.x, p.y) < 70;
      const o = g.kids[g.kids[0] === e ? 1 : 0];
      if (g.kids[0] === e) {
        e.act = close ? 'gaze' : e.t % 13 < 9 ? 'drill' : 'puff';
        e.facing = close ? G.U.angTo(e.x, e.y, p.x, p.y) : 0.25;
      } else {
        e.act = close ? 'gaze' : e.t % 13 > 9 ? 'cheer' : 'watch';
        e.facing = G.U.angTo(e.x, e.y, close ? p.x : o.x, close ? p.y : o.y);
      }
    },
    sweep(e, dt) {
      if (e.goal) {
        e.act = 'walk';
        if (!walk(e, e.goal.x, e.goal.y, 22, dt)) return;
        e.goal = null;
        e.wait = rnd(9, 16);
        e.base = rnd(-0.6, 0.6) + Math.PI / 2;
      }
      e.act = 'sweep';
      e.facing = e.base + 0.5 * Math.sin(e.t * 0.35);
      e.wait -= dt;
      if (e.wait > 0) return;
      e.i = (e.i + 1) % e.path.length;
      e.goal = px(e.path[e.i]);
    },
    // 荷を抱えて、道の端から端へ。着いたらひと息ついて引き返す
    carry(e, dt) {
      e.act = 'haul';
      if (e.wait > 0) {
        e.wait -= dt;
        return;
      }
      const q = px(e.path[e.i]);
      if (!walk(e, q.x, q.y, 25, dt)) return;
      if (e.i === (e.dir > 0 ? e.path.length - 1 : 0)) {
        e.dir = -e.dir;
        e.wait = rnd(3, 7);
      }
      e.i += e.dir;
    },
    sit(e) {
      e.act = 'sit';
    },
  };
  // 鬼から遠く、遊び場の中で、主人公の陰にもなる所へ逃げる
  const flee = (g, c, r) => {
    let best = null;
    let bs = -1e9;
    const p = G.player;
    for (let i = 0; i < 11; i++) {
      const a = (i / 10) * Math.PI * 2 + g.n;
      let x = g.x + Math.cos(a) * g.r * (0.55 + 0.45 * ((i * 7) % 3) / 2);
      let y = g.y + Math.sin(a) * g.r * (0.55 + 0.45 * ((i * 7) % 3) / 2);
      if (i === 10) {
        const d = G.U.dist(p.x, p.y, g.x, g.y);
        if (d > g.r * 1.5) break;
        const b = G.U.angTo(c.x, c.y, p.x, p.y);
        x = p.x + Math.cos(b) * 26;
        y = p.y + Math.sin(b) * 26;
      }
      if (G.world.solidAtPx(x, y, r)) continue;
      const turn = Math.cos(G.U.angTo(r.x, r.y, x, y) - G.U.angTo(c.x, c.y, r.x, r.y));
      const s = G.U.dist(c.x, c.y, x, y) + 26 * turn + rnd(0, 18) + (i === 10 ? 20 : 0);
      if (s > bs) {
        bs = s;
        best = { x, y };
      }
    }
    return best || { x: g.x, y: g.y };
  };

  const VOICE = { tag: 'child', drill: 'child', sweep: 'sweep', carry: 'carry', sit: 'sit' };
  const create = (q, look, at, more) => ({
    kind: 'folk', role: q.role, look, cargo: q.cargo, path: q.path, x: at.x, y: at.y, r: 7, dead: false,
    t: rnd(0, 10), facing: Math.PI / 2, act: 'idle', away: false, bubble: null, bubbleT: 0, hush: rnd(0, 6),
    i: 0, dir: 1, wait: 0, base: Math.PI / 2, goal: null, ...more,
    update(dt) {
      this.t += dt;
      this.bubbleT -= dt;
      this.hush -= dt;
      this.away = home(this);
      if (this.away) return;
      ROLE[this.role](this, dt);
      if (this.act !== 'sit' && this.act !== 'run') giveWay(this, dt);
      const p = G.player;
      if (this.hush <= 0 && G.U.dist(this.x, this.y, p.x, p.y) < 62) {
        this.hush = rnd(26, 50);
        say(this, choice(SAY[look.startsWith('child_hare') ? 'hare' : VOICE[this.role]]));
        if (this.team) for (const k of this.team.kids) if (k !== this) k.hush = Math.max(k.hush, 5);
      }
    },
    draw(ctx, cam) {
      if (this.away) return;
      const x = this.x - cam.x;
      const y = this.y - cam.y;
      const kid = look.startsWith('child');
      ctx.save();
      ctx.translate(x, y + 8);
      if (kid) ctx.scale(0.76, 0.76);
      G.NPC.drawHuman(ctx, 0, -8, { body: kid ? '#6a8a5a' : '#8a6a4c', hair: '#6e5540', t: this.t, facing: this.facing, moving: this.act === 'run' || this.act === 'walk' || this.act === 'haul' });
      ctx.restore();
      if (this.bubbleT > 0 && this.bubble) G.Labels.add(ctx, x, y - (kid ? 30 : 38), { bubble: this.bubble, pri: 58, a: Math.min(1, this.bubbleT * 3) });
    },
  });
  // その町の顔ぶれを作る(world.js の load が呼ぶ)
  const populate = zoneId => {
    const out = [];
    for (const q of CAST[zoneId] || []) {
      if (q.role === 'tag' || q.role === 'drill') {
        const c = px(q.at);
        const g = { kids: [], it: 0, mode: 'run', t: 1, n: 0, x: c.x, y: c.y, r: (q.r || 1) * T };
        q.look.forEach((l, i) => g.kids.push(create(q, l, { x: c.x + (i ? 26 : -22), y: c.y + (i ? 14 : 0) }, { team: g })));
        out.push(...g.kids);
      } else out.push(create(q, q.look, px(q.at || q.path[0]), {}));
    }
    return out;
  };
  return { populate, stroll, giveWay, CAST };
})();
