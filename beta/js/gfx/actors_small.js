'use strict';
// 小さく奇妙な魔物たちを、ゲームの状態(js/game/enemy.js)から 3D の動きへつなぐ。
// ゲームの値は読むだけ。長さは状態が始まった瞬間の e.stateT をそのまま使うので、当たる瞬間がずれない。
(function () {
  const G = (window.G = window.G || {});
  const gfx = (G.gfx = G.gfx || {});
  const D = (gfx.actorDefs = gfx.actorDefs || { enemy: {}, npc: {} });
  D.enemy = D.enemy || {};
  const S = gfx.small;
  if (!S) return;
  const look = new Float32Array(3); // 使い回しの入れ物(どの個体も、その場で読み切る)

  // ---- 共通: 追う・ためる・飛びかかる・立て直す ----
  function senses(I, e, s) {
    const a = I.anim;
    const p = G.player;
    if (e.aggro && p && !p.dead) {
      look[0] = p.x / 20;
      look[1] = I.pos[1] + 1.1;
      look[2] = p.y / 20;
      a.look = look;
    } else a.look = null;
    a.alertTo = e.aggro ? 1 : 0;
    a.stun = e.stunT > 0 ? 1 : 0;
    // 体力が減った瞬間 = 当たった瞬間
    if (s.hp !== undefined && e.hp < s.hp && !e.dead) {
      const big = Math.min(1.4, 0.55 + ((s.hp - e.hp) / (e.hpMax || 1)) * 3);
      const from = p ? Math.atan2(e.y - p.y, e.x - p.x) : (e.facing || 0) + Math.PI;
      a.hit(from, big);
    }
    s.hp = e.hp;
  }
  // ---- 体が主人公にめり込まないよう、見た目だけを少しずらす ----
  // ゲームの当たりは点と円なので、突進すると中心が主人公を通りぬける。
  // 真ん中を通るかわりに、主人公のまわりを回りこんで抜けたように見せる。
  // gap: 鼻先が触れる時の、中心から主人公までの間(m)  wide: 横に並ぶ時の間
  function fend(I, s, dt, gap, wide) {
    const p = G.player;
    let x = 0;
    let z = 0;
    if (p && !p.dead) {
      const dx = I.pos[0] - p.x / 20;
      const dz = I.pos[2] - p.y / 20;
      const d = Math.hypot(dx, dz);
      const fx = Math.sin(I.yaw);
      const fz = Math.cos(I.yaw);
      const lat = dx * fz - dz * fx; // 主人公から見て、進む向きのどちら側にいるか
      if (d >= gap || !s.lane) s.lane = Math.abs(lat) > 0.08 ? Math.sign(lat) : s.lane || (I.anim.seed > 0.5 ? 1 : -1);
      if (d < gap) {
        const k = 0.3 * (1 - d / gap) * s.lane;
        let ux = dx + fz * k;
        let uz = dz - fx * k;
        const n = Math.hypot(ux, uz) || 1;
        ux /= n;
        uz /= n;
        const g = wide + (gap - wide) * Math.abs(ux * fx + uz * fz);
        if (d < g) {
          x = ux * g - dx;
          z = uz * g - dz;
        }
      }
    }
    // 急に位置が変わっても跳ばないよう、ずれの変わる速さに上限をつける
    let ex = x - (s.fx || 0);
    let ez = z - (s.fz || 0);
    const e = Math.hypot(ex, ez);
    const m = 15 * dt;
    if (e > m) {
      ex *= m / e;
      ez *= m / e;
    }
    s.fx = (s.fx || 0) + ex;
    s.fz = (s.fz || 0) + ez;
    I.pos[0] += s.fx;
    I.pos[2] += s.fz;
  }
  function states(I, e, s) {
    if (e.state === s.st) return;
    const a = I.anim;
    if (e.state === 'windup' || e.state === 'lunge' || e.state === 'recover') a.play(e.state, { dur: Math.max(0.12, e.stateT || 0) });
    else if (s.st === 'windup' || s.st === 'lunge') a.stop();
    s.st = e.state;
  }
  const mob = gap => (I, e, s, dt) => {
    fend(I, s, dt, gap, gap);
    senses(I, e, s);
    states(I, e, s);
  };

  // ======== スライム ========
  const slimeSetup = I => {
    S.attach(I, 'blob', {});
    if (gfx.soft) gfx.soft.mark(I, { shell: 'jelly' }, { r: 0.42, center: 'body', core: 'core', bubbles: 6, opt: { shell: [0.86, 0.30, 1, 0] } });
  };
  D.enemy.slime = { model: 'slime', height: 0.95, turn: 9, setup: slimeSetup, update: mob(0.72), death: { dur: 1.0, fade: 0.5 } };

  // ======== 溶岩スライム: 重い。甲羅は怒ると開き、中の光が漏れる ========
  D.enemy.magma_slime = {
    model: 'magma_slime',
    height: 1.15,
    turn: 6,
    setup(I) {
      S.attach(I, 'blob', { heavy: 1, hop: 0.17, stride: 0.95, creep: 0.7, ring: 0.02, melt: 1 });
      if (gfx.soft) gfx.soft.mark(I, { melt: 'melt' }, { r: 0.55, center: 'body', opt: { melt: [1.0, 1, 0.3, 0] } });
    },
    update: mob(0.86),
    death: { dur: 1.1, fade: 0.6 },
  };

  // ---- 離れて撃つ相手: e.shootCd が 0 になると撃ち、また cd に戻る。その手前をためとして見せる ----
  function shooter(I, e, s, lead) {
    const a = I.anim;
    const cd = e.shootCd === undefined ? 9 : e.shootCd;
    if (s.cd !== undefined && cd > s.cd + 0.3) {
      a.play('shoot');
      s.shot = 0.35;
    }
    s.cd = cd;
    s.shot = Math.max(0, (s.shot || 0) - (s.dt || 0.016));
    a.chargeTo = e.aggro && cd < lead && !(e.stunT > 0) ? Math.min(1, 1 - Math.max(0, cd) / lead) : 0;
  }
  // ---- 体が放つ明かり。ゾーンを作り直すと G.gfx.lamps は空になるので、なければ入れ直す ----
  const lamps = [];
  function lampOf(I, s, r, g, b, rad) {
    const L = gfx.lamps;
    if (!L) return null;
    let l = s.lamp;
    if (!l) {
      l = lamps.find(q => q.free <= 0);
      if (!l) {
        l = { x: 0, y: 0, z: 0, rad: 3, r: 0, g: 0, b: 0, k: 0, free: 0, on: null };
        l.on = () => (l.free > 0 ? l.k : 0);
        lamps.push(l);
      }
      l.r = r;
      l.g = g;
      l.b = b;
      l.rad = rad;
      s.lamp = l;
    }
    l.free = 0.5;
    if (L.indexOf(l) < 0) L.push(l);
    return l;
  }
  if (gfx.layer)
    gfx.layer({
      name: 'small-lamps',
      order: 2,
      // 持ち主が動かなくなった明かりは、少しして消える
      update(dt) {
        for (const l of lamps) l.free -= dt;
      },
    });

  // ======== 鬼火と天の霊火 ========
  function wisp(o) {
    return {
      model: o.model,
      height: o.height,
      hover: 0.55,
      restY: 0.55, // 倒れて落ちるのは death の動きが受け持つ
      turn: 7,
      setup(I) {
        S.attach(I, 'wisp', { hover: 0.55, base: o.base, lids: o.lids });
        if (gfx.soft) gfx.soft.mark(I, { flame: 'flame' }, { r: 0.3, center: 'body', hot: o.hot, opt: { flame: [o.base, 0.8, 0.6, 0] } });
      },
      update(I, e, s, dt) {
        s.dt = dt;
        fend(I, s, dt, 0.8, 0.7);
        senses(I, e, s);
        states(I, e, s);
        shooter(I, e, s, 0.6);
        this.lit(I, s);
      },
      lit(I, s) {
        const l = lampOf(I, s, o.lamp[0], o.lamp[1], o.lamp[2], 4.6);
        if (!l) return;
        l.x = I.pos[0];
        l.y = I.pos[1] + 0.7;
        l.z = I.pos[2];
        l.k = (I.anim.light || 0) * 0.5;
      },
      death: { dur: 1.15, fade: 0.5 },
    };
  }
  D.enemy.night_wisp = wisp({ model: 'night_wisp', height: 2.0, base: 1.05, hot: [0.55, 0.85, 1.5], lamp: [0.35, 0.55, 1.6] });
  D.enemy.sky_wisp = wisp({ model: 'sky_wisp', height: 2.0, base: 0.62, hot: [1.5, 1.15, 0.66], lamp: [1.0, 0.85, 1.1], lids: true });

  // ======== 怨嗟の古木 ========
  // 攻撃は e.atkCd が巻き戻った瞬間に決まる。何を出したかは、そのとき世界に足されたもので見分ける
  function trentMove(e) {
    const L = G.world.entities;
    for (let i = L.length - 1; i >= 0 && i > L.length - 8; i--) {
      const q = L[i];
      if (q.kind !== 'eproj' || q.t > 0.1 || Math.abs(q.x - e.x) + Math.abs(q.y - e.y) > 60) continue;
      if (q.label === '茨の鎖') return 'whip';
      if (q.label === '樹霊の魔弾') return 'roar';
    }
    return 'slam';
  }
  D.enemy.grudge_trent = {
    model: 'grudge_trent',
    height: 3.0,
    turn: 2.6,
    hurtR: 0.95,
    foot: 0.8,
    setup(I) {
      S.attach(I, 'trent', {});
    },
    update(I, e, s, dt) {
      fend(I, s, dt, 1.15, 1.1);
      senses(I, e, s);
      const a = I.anim;
      const cd = e.atkCd === undefined ? 0 : e.atkCd;
      if (s.cd !== undefined && cd > s.cd + 0.4 && e.aggro) a.play(trentMove(e));
      s.cd = cd;
      a.chargeTo = e.aggro && cd > 0 && cd < 0.6 && !(e.stunT > 0) ? 1 - cd / 0.6 : 0;
    },
    onDeath(I, e, s) {
      const a = I.anim;
      a.chargeTo = 0;
      a.play('death', { hold: true });
      a.K.shed(a, I, 8, 1.8);
    },
    death: { dur: 1.9, fade: 0.8 },
  };

  // ======== 泥潜り ========
  // e.burrowed の間も 3D が受け持つ(burrow: true)。潜る 0.55 秒 → 地中を進む → 'recover' 0.8 秒で突き上げ
  D.enemy.mudlurker = {
    model: 'mudlurker',
    height: e => (e.burrowed ? 0.5 : 1.0),
    turn: 6,
    burrow: true,
    hurtR: 0.75,
    foot: 0.62,
    setup(I) {
      S.attach(I, 'mud', {});
    },
    update(I, e, s, dt) {
      if (!e.burrowed) fend(I, s, dt, 1.2, 0.85);
      senses(I, e, s);
      const a = I.anim;
      const was = !!s.under;
      s.under = !!e.burrowed;
      a.underTo = s.under ? 1 : 0;
      if (s.under && !was) {
        a.play('dive');
        a.K.spray(a, I, 5, 2.4);
      } else if (!s.under && was) {
        a.under = 0;
        a.play('burst', { dur: Math.max(0.5, e.stateT || 0.8), fade: 0 });
        a.K.spray(a, I, 6, 3.4);
        s.st = e.state; // この 'recover' は突き上げの続き
      } else if (!s.under) states(I, e, s);
    },
    onDeath(I) {
      const a = I.anim;
      a.underTo = a.under = 0;
      a.play('death', { hold: true });
    },
    death: { dur: 1.5, fade: 0.7 },
  };

  // ======== 森の射手 ========
  D.enemy.forest_stalker = {
    model: 'forest_stalker',
    height: 1.95,
    turn: 9,
    foot: 0.36,
    setup(I) {
      S.attach(I, 'archer', {});
    },
    update(I, e, s, dt) {
      s.dt = dt;
      fend(I, s, dt, 0.75, 0.65);
      senses(I, e, s);
      shooter(I, e, s, 0.85);
    },
    onDeath(I) {
      const a = I.anim;
      a.chargeTo = 0;
      a.play('death', { hold: true });
      a.K.shed(a, I, 5, 1.4);
    },
    death: { dur: 1.6, fade: 0.7 },
  };

  // ======== 深みの追跡者 ========
  D.enemy.deep_lurker = {
    model: 'deep_lurker',
    height: 0.95,
    hover: 0.5,
    restY: 0.5,
    turn: 7,
    foot: 0.6,
    hurtR: 0.8,
    setup(I) {
      S.attach(I, 'eel', { hover: 0.5 });
      if (gfx.soft) gfx.soft.mark(I, { veil: 'veil' }, { r: 0.5, center: 'base' });
    },
    update(I, e, s, dt) {
      // 鼻先は中心から 0.9m 前にある
      fend(I, s, dt, 1.25, 0.62);
      senses(I, e, s);
      states(I, e, s);
      this.lit(I, s);
    },
    lit(I, s) {
      const l = lampOf(I, s, 0.25, 0.62, 1.3, 3.6);
      if (!l) return;
      l.x = I.pos[0];
      l.y = I.pos[1] + 0.35;
      l.z = I.pos[2];
      l.k = (I.anim.light || 0) * 0.42;
    },
    death: { dur: 2.0, fade: 0.7 },
  };

  // ======== 灯籠持ち(チョウチン魚) ========
  D.enemy.angler = {
    model: 'angler',
    height: 1.35,
    hover: 0.35,
    restY: 0.35,
    turn: 6,
    foot: 0.5,
    setup(I) {
      S.attach(I, 'angler', { hover: 0.35 });
      if (gfx.soft) gfx.soft.mark(I, { belly: 'jelly', veil: 'veil' }, { r: 0.28, center: 'belly', core: 'core', bubbles: 4, opt: { belly: [0.75, 0.35, 1, 0] } });
    },
    update(I, e, s, dt) {
      s.dt = dt;
      fend(I, s, dt, 0.95, 0.75);
      senses(I, e, s);
      shooter(I, e, s, 0.75);
      this.lit(I, s);
    },
    lit(I, s) {
      const l = lampOf(I, s, 1.5, 1.05, 0.4, 4.4);
      if (!l) return;
      // 灯の位置から照らす。竿の動きに合わせて影のない光が揺れる
      const j = I.model.id.bulb * 3;
      const w = I.wp;
      l.x = w[j] || I.pos[0];
      l.y = w[j + 1] || I.pos[1] + 1;
      l.z = w[j + 2] || I.pos[2];
      l.k = Math.min(1.8, (I.anim.light || 0) * 0.55);
    },
    death: { dur: 1.9, fade: 0.7 },
  };

  // ======== 仲間(js/game/pet.js) ========
  // 仲間の攻撃は、e.atkCd が 0 になった瞬間に届き、0.9 へ戻る。そこから逆算して、lead 秒前に動き出す
  const REACH = 32 / 20; // 攻撃が届く距離(28px)より少し広め
  // [倍率, 動き, 動き出しの早さ(秒), ためて撃つか]
  const PETS = {
    slime: [0.78, 'bump', 0.24, 0],
    magma_slime: [0.72, 'bump', 0.24, 0],
    night_wisp: [0.72, 'shoot', 0, 1],
    sky_wisp: [0.72, 'shoot', 0, 1],
    grudge_trent: [0.52, 'slam', 0.18, 0],
    mudlurker: [0.7, 'swipe', 0.21, 0],
    forest_stalker: [0.76, 'shoot', 0, 1],
    deep_lurker: [0.7, 'bite', 0.26, 0],
    angler: [0.72, 'shoot', 0, 1],
  };
  const petLook = new Float32Array(3);
  function petUpdate(def, clip, lead, aims) {
    return (I, e, s, dt) => {
      const a = I.anim;
      const p = G.player;
      const down = e.hp <= 0;
      a.calm = 1;
      a.stun = 0;
      // 力尽きると倒れて見えなくなり、5秒で戻ってくる(その間 pet.js は何も描かない)
      if (down && !s.down) {
        a.chargeTo = 0;
        a.play('death', { hold: true });
        s.downT = 0;
      } else if (!down && s.down) {
        a.stop();
        a.play('happy');
      }
      s.down = down;
      if (down) {
        s.downT += dt;
        I.visible = s.downT < 1.9;
        I.fade = Math.min(1, Math.max(0, (1.9 - s.downT) / 0.5));
        return;
      }
      I.visible = true;
      I.fade = 1;
      if (s.hp !== undefined && e.hp < s.hp) a.hit((e.facing || 0) + Math.PI, 0.7);
      s.hp = e.hp;
      const t = e.target && !e.target.dead ? e.target : null;
      const o = t || p;
      petLook[0] = o.x / 20;
      petLook[1] = I.pos[1] + (t ? 0.8 : 1.5);
      petLook[2] = o.y / 20;
      a.look = petLook;
      a.alertTo = t ? 1 : 0;
      const near = t && Math.hypot(t.x - e.x, t.y - e.y) / 20 < REACH;
      const cd = e.atkCd;
      const hit = s.cd !== undefined && cd > s.cd + 0.4; // たった今、攻撃が届いた
      if (!hit && lead && near && !s.gone && cd <= lead) {
        a.play(clip);
        s.gone = 1;
      }
      if (hit) {
        if (!s.gone) a.play(clip);
        s.gone = 0;
      }
      if (!t) s.gone = 0;
      if (aims) a.chargeTo = near && cd < 0.5 ? Math.min(1, 1 - Math.max(0, cd) / 0.5) : 0;
      // 敵を倒した時と、ひまな時は、主人公を見上げて喜ぶ
      if (s.had && !t) s.joy = 0.5;
      s.had = !!t;
      if (!t) {
        s.joy = (s.joy === undefined ? 5 + a.seed * 6 : s.joy) - dt;
        if (s.joy <= 0 && a.speed < 0.6) {
          a.play('happy');
          s.joy = 9 + ((a.t * 7.7) % 9);
        }
      }
      s.cd = cd;
      if (def.lit) def.lit(I, s);
    };
  }
  const petDefs = {};
  for (const id of Object.keys(PETS)) {
    const d = D.enemy[id];
    const [scale, clip, lead, aims] = PETS[id];
    petDefs[id] = {
      model: d.model,
      scale,
      height: (typeof d.height === 'number' ? d.height : 1) * scale,
      hover: (d.hover || 0) * scale,
      restY: (d.restY || 0) * scale,
      turn: Math.max(8, d.turn || 8),
      foot: (d.foot || 0.4) * scale,
      setup: d.setup,
      update: petUpdate(d, clip, lead, aims),
      // 別れ・入れ替えで場から消える時は、倒れずに手を振って消える
      onDeath(I) {
        I.anim.play('happy');
      },
      death: { dur: 0.6, fade: 0.5 },
    };
  }
  const petBefore = D.pet;
  // 専用の動きが無い種類(小鬼など)は、敵の時と同じ体で連れて歩く
  D.pet = e => petDefs[e.defId] || (typeof petBefore === 'function' ? petBefore(e) : petBefore) || D.enemy[e.defId] || null;
})();
