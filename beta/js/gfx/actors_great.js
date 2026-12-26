'use strict';
// 大型の敵(オロチ・沼蛇・ソルドレイク・ヨグリムと触手)を、ゲームの状態から 3D の動きへつなぐ。
// ゲームの値は読むだけ。当たる瞬間がずれないよう、長さは状態が始まった瞬間の e.stateT を使い、
// 状態の無い攻撃(尾薙ぎ・吐息・急降下・渦・触手の叩きつけ)は、待ち時間の数字が巻き戻った瞬間で見分ける。
(function () {
  const G = window.G = window.G || {};
  const gfx = G.gfx = G.gfx || {};
  gfx.actorDefs = gfx.actorDefs || { enemy: {}, npc: {} };
  const D = gfx.actorDefs.enemy = gfx.actorDefs.enemy || {};
  const M = 20; // 1m = 20px
  const look = new Float32Array(3); // 使い回し。動きの側はその場で読み切る

  function watch(I, h) {
    const p = G.player;
    if (!p || p.dead) {
      I.anim.look = null;
      return;
    }
    look[0] = p.x / M;
    look[1] = (I.anim.ground ? I.anim.ground(look[0], p.y / M) : I.pos[1]) + (h || 1.3);
    look[2] = p.y / M;
    I.anim.look = look;
  }
  // 刃の届く半径(m)。座標は頭の下の一点だけなので、胴や尾のそばに立った時は、そこまでの長さを返す。
  // world.js は「武器の長さ + 12px を引いた hurtR」で判定する。だから、体の表面までのすき間だけが武器の長さと比べられる
  const reach = base => (e, s) => {
    const p = G.player;
    if (!s || !s.I || !p) return base; // 体を作る途中では s がまだ渡らない
    const gap = s.I.anim.gapTo(p.x / M, p.y / M, s.I.anim.hb, s.I.anim.hr);
    return gap > 2.6 ? base : Math.max(base, Math.hypot(p.x - e.x, p.y - e.y) / M - gap + 0.6);
  };
  // 体力が減った瞬間に、叩かれた側から身を震わせる(強さは actors.js の s.struck)
  function struck(I, e, s) {
    let k = s.struck;
    if (k === undefined) {
      k = s.hp0 !== undefined && e.hp < s.hp0 ? 0.8 : 0;
      s.hp0 = e.hp;
    }
    if (!k || e.dead || !G.player) return;
    I.anim.hit(Math.atan2(e.y - G.player.y, e.x - G.player.x), k);
  }
  // 予備動作 → 突進 → 隙。長さは状態の頭の stateT
  function lunges(I, e, s) {
    const a = I.anim;
    if (e.state === s.st) return;
    if (e.state === 'windup' || e.state === 'lunge' || e.state === 'recover') a.play(e.state, { dur: Math.max(0.12, e.stateT || 0) });
    else if (s.st === 'windup' || s.st === 'lunge') a.stop();
    s.st = e.state;
  }
  // 予備動作の縁の光。actors.js の既定は大きな体には強すぎるので、自分で弱めに付ける
  function heat(I, e, s, dt) {
    s.hot = e.state === 'windup' && !e.dead ? Math.min(1, (s.hot || 0) + dt * 3.2) : Math.max(0, (s.hot || 0) - dt * 6);
    I.glow[0] = 0.75 * s.hot;
    I.glow[1] = 0.22 * s.hot;
    I.glow[2] = 0.06 * s.hot;
  }
  const busy = a => a.act && (a.act.name === 'windup' || a.act.name === 'lunge' || a.act.name === 'roar');
  // 痺れている間はうなだれる
  function stunned(I, e, s) {
    const on = e.stunT > 0;
    if (on && !s.stun) I.anim.play('stun', { dur: Math.max(0.3, e.stunT) });
    else if (!on && s.stun && I.anim.playing('stun')) I.anim.stop();
    s.stun = on;
    return on;
  }

  // ======== 暴食のオロチ(boss_snake) ========
  D.orochi = {
    model: 'orochi',
    scale: 4,
    height: 2.7,
    // 胴の半径は約 0.9m、鎌首は前へ 1m ほど出る。敵の座標は首の下
    hurtR: reach(1.9),
    quietWindup: true,
    foot: 4.5, // 体が長いので、画面の外と判断する範囲を広く取る
    blob: false,
    turn: 14,
    freeze: false,
    death: { dur: 3.6, fade: 0.9 },
    setup(I, e, s) {
      s.I = I;
      s.sw = e.sweepCd;
    },
    update(I, e, s, dt) {
      const a = I.anim;
      const ratio = e.hpMax ? e.hp / e.hpMax : 1;
      heat(I, e, s, dt);
      a.mood = e.aggro ? 'fight' : 'calm';
      if (e.aggro) watch(I);
      else a.look = null;
      struck(I, e, s);
      if (stunned(I, e, s)) return;
      // 目を覚ました: 伸び上がって吠える(登場の演出の間)
      if (e.aggro && !s.met) {
        s.met = true;
        a.play('roar');
        s.st = e.state;
      }
      // 尾薙ぎ: 6〜7秒ごと。0 になる手前で尾を立てて震わせ、数字が巻き戻った瞬間に振る
      const cd = e.sweepCd;
      if (cd !== undefined && ratio < 0.6) {
        const p = G.player;
        const near = p && Math.hypot(p.x - e.x, p.y - e.y) < 115;
        if (s.sw !== undefined && cd > s.sw + 2) a.sweep();
        else if (cd < 0.55 && near && !busy(a) && !a.playing('tell') && !a.playing('sweep')) a.play('tell', { dur: 0.7 });
      }
      s.sw = cd;
      lunges(I, e, s);
    },
  };

  // ======== 沼蛇 ========
  D.bog_serpent = {
    model: 'bog_serpent',
    scale: 1.12,
    height: 0.95,
    hurtR: reach(0.9),
    foot: 1.3,
    blob: false,
    turn: 12,
    freeze: false,
    death: { dur: 1.5, fade: 0.5 },
    setup(I, e, s) {
      s.I = I;
    },
    onDeath(I) {
      I.anim.play('death', { dur: 1.5, hold: true });
    },
    update(I, e, s, dt) {
      const a = I.anim;
      a.mood = e.aggro ? 'fight' : 'calm';
      if (e.aggro) watch(I, 1.1);
      else a.look = null;
      struck(I, e, s);
      if (stunned(I, e, s)) return;
      lunges(I, e, s);
    },
  };
  // ======== 天冠のソルドレイク(dragon) ========
  D.sordrake = {
    model: 'sordrake',
    scale: 4,
    height: 4.6,
    hurtR: reach(2.3), // 敵の座標は首の真下・前足の前。頭と前足と胸に届く
    quietWindup: true,
    foot: 7,
    blob: false,
    turn: 40, // 向きの遅れは動きの側で作る(巨体は急に回らない)
    freeze: false,
    death: { dur: 4.4, fade: 1.0 },
    setup(I, e, s) {
      s.I = I;
      I.anim.mode = 'rest';
    },
    update(I, e, s, dt) {
      const a = I.anim;
      heat(I, e, s, dt);
      watch(I);
      struck(I, e, s);
      if (!e.hostile) { // 調停者は座って見下ろすだけ
        a.mode = 'rest';
        return;
      }
      if (!s.met) { // 裁定の始まり: 立ち上がり、翼を広げて吠える
        s.met = true;
        a.mode = 'ground';
        a.play('roar');
        s.st = e.state;
      }
      if (e.phase === 'fly') {
        if (s.ph !== 'fly') a.play('takeoff');
        a.mode = 'fly';
      } else if (e.phase === 'dive') {
        a.mode = 'fly';
        // 急降下の始まり: 残り回数が減った瞬間の主人公の位置が、降りてくる場所
        if (e.diveCount !== s.dive && e.phaseT > 0.5) a.dive(G.player.x / M, G.player.y / M, 1.1);
      } else {
        if (s.ph === 'dive') a.land();
        a.mode = 'ground';
        // 敵の座標が主人公を通り越すと、ゲームの向きは真後ろになる。体は背を向けず、主人公を見たまま跳び退く
        const p = G.player;
        if (p && !p.dead) {
          const to = Math.atan2(p.x / M - a.px, p.y / M - a.pz);
          const d = I.yaw - to;
          if (Math.cos(d) < -0.17) I.yaw = to;
        }
      }
      s.dive = e.phase === 'dive' ? e.diveCount : -1;
      s.ph = e.phase;
      if (a.mode !== 'ground') {
        s.st = e.state;
        s.br = e.breathCd;
        return;
      }
      if (stunned(I, e, s)) return;
      // 吐息: 数字が巻き戻った瞬間に放つ。その手前 0.8 秒は首を引いて溜める
      const cd = e.breathCd;
      if (cd !== undefined) {
        if (s.br !== undefined && cd > s.br + 1) {
          if (!busy(a)) a.play('breath');
        } else if (cd < 0.8 && !busy(a) && !a.playing('tell') && !a.playing('recover')) a.play('tell', { dur: Math.max(0.25, cd + 0.1) });
      }
      s.br = cd;
      lunges(I, e, s);
    },
  };

  // ======== 深潭のヨグリム(kraken) ========
  D.yoglim = {
    model: 'yoglim',
    scale: 4,
    height: 5.6,
    hurtR: 2.7, // 胴の半径。触手が残る間はそもそも狙えない
    foot: 4.5,
    blob: false,
    turn: 40,
    freeze: false,
    death: { dur: 3.6, fade: 0.4 },
    update(I, e, s, dt) {
      const a = I.anim;
      if (!e.awake) {
        a.mode = 'sleep';
        a.look = null;
        return;
      }
      watch(I);
      // 主人公のいる方へ、ゆっくり体ごと向き直る
      const p = G.player;
      if (p) I.yaw = Math.PI / 2 - (a.playing('bite') ? e.biteA : Math.atan2(p.y - e.y, p.x - e.x));
      if (!s.met) {
        s.met = true;
        a.play('rise');
      }
      const n = e.tents ? e.tents.length : 0;
      const open = !e.untargetable;
      if (s.n !== undefined && n > s.n) a.play('roar'); // 触手が生え直した
      s.n = n;
      a.mode = open ? 'open' : 'guard';
      struck(I, e, s);
      if (e.pulling > 0 && !(s.pull > 0)) a.play('pull', { dur: e.pulling });
      else if (e.pullCd < 0.6 && !a.act) a.play('tell');
      s.pull = e.pulling;
      if (s.ink !== undefined && e.inkCd > s.ink + 3 && !a.playing('pull')) a.play('ink');
      s.ink = e.inkCd;
      const bn = e.biteN || 0;
      if (bn > (s.bite || 0) && !(e.downT > 0)) a.play('bite', { dur: 2.3 });
      s.bite = bn;
    },
  };

  // ======== ヨグリムの触手(tentacle) ========
  D.yoglim_tentacle = {
    model: 'yoglim_tentacle',
    scale: 4,
    height: 4.6,
    hurtR: 1.15,
    foot: 2.6,
    blob: false,
    turn: 20,
    freeze: false,
    death: { dur: 1.7, fade: 0.35 },
    update(I, e, s, dt) {
      const a = I.anim;
      const p = G.player;
      watch(I);
      struck(I, e, s);
      if (!p) return;
      const cd = e.slamCd;
      if (cd !== undefined) {
        if (s.cd !== undefined && cd > s.cd + 1) {
          // 近ければ叩きつけ(0.55 秒後に主人公のいた場所へ落ちる)、遠ければ水の弾
          if (Math.hypot(p.x - e.x, p.y - e.y) < 120) a.slam(p.x / M, p.y / M);
          else a.play('shot');
        } else if (cd < 0.5 && !a.act) a.play('tell', { dur: Math.max(0.2, cd + 0.08) });
      }
      s.cd = cd;
    },
  };
})();
