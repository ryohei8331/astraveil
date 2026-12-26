'use strict';
// 主人公の体: ゲームの状態(攻撃・回避・跳躍・詠唱・被弾…)を動きに写す。
// 攻撃は js/game/player.js の判定(振り始めから 40% の瞬間)に刃が相手を通るよう、進み具合で直接動かす。
(() => {
  const X = G.gfx;
  const A = X.anim;
  const D = (X.actorDefs = X.actorDefs || { enemy: {}, npc: {} });
  const PI = Math.PI;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const wrap = a => {
    while (a > PI) a -= PI * 2;
    while (a < -PI) a += PI * 2;
    return a;
  };

  // ======== 武器の種類ごとの構えと三連撃 ========
  // cuts: [動き, 振り始めの秒, 当たる秒, 振り終わりの秒](動きの中の時刻)。
  // 2打目以降は前の振り終わりから続くので、振り始めを少し進めた所から入る
  const KIND = {
    sword: {
      idle: 'ready',
      cuts: [
        ['slash1', 0.07, 0.275, 0.47],
        ['slash2', 0.06, 0.267, 0.45],
        ['slash3', 0.12, 0.382, 0.6],
      ],
    },
    // 重い大剣の締めは、体ごと一回転する横薙ぎ
    great: {
      idle: 'ready_great',
      cuts: [
        ['great1', 0.03, 0.33, 0.56],
        ['great2', 0.04, 0.33, 0.56],
        ['heavy', 0.34, 0.57, 0.84],
      ],
    },
    dual: {
      idle: 'ready_dual',
      cuts: [
        ['dual1', 0.03, 0.18, 0.32],
        ['dual2', 0.03, 0.17, 0.32],
        ['dual3', 0.08, 0.31, 0.5],
      ],
    },
    spear: {
      idle: 'ready_spear',
      cuts: [
        ['spear1', 0.05, 0.235, 0.42],
        ['spear2', 0.06, 0.27, 0.48],
        ['spear3', 0.12, 0.38, 0.62],
      ],
    },
    fist: {
      idle: 'ready_fist',
      cuts: [
        ['punch1', 0.02, 0.13, 0.26],
        ['punch2', 0.02, 0.15, 0.3],
        ['punch3', 0.08, 0.27, 0.48],
      ],
    },
  };
  // 踏みこみで体が前へ出る長さ(m)と、前かがみの効き
  const REACH = { fist: [0.42, 0.24], dual: [0.24, 0.24], sword: [0.18, 0.2], great: [0.2, 0.22], spear: [0.16, 0.34] };
  const ease = t => t * t * (3 - 2 * t);
  // ======== 動きの切り替え ========
  // 1つの状態につき1回だけ始め、進み具合はゲームの残り時間から毎コマ決める
  const begin = (s, a, name, o) => {
    s.lay = a.play(name, o);
    if (s.lay) s.lay.low = 1;
    return s.lay;
  };
  // 終わらせる。動き出したらすぐ足を渡す
  const finish = (l, out) => {
    if (!l || l.end) return;
    l.end = true;
    if (out) l.out = out;
  };
  const foeNear = (e, r) => {
    let best = null;
    let bd = r * 20;
    for (const o of G.world.entities) {
      if (o.kind !== 'enemy' || o.dead || o.untargetable || o.dormant || o.burrowed) continue;
      const d = Math.hypot(o.x - e.x, o.y - e.y);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  };
  const eye = new Float32Array(3);
  const lookAt = (a, o, up) => {
    const r = X.actors.get(o);
    eye[0] = o.x / 20;
    eye[2] = o.y / 20;
    eye[1] = r ? r.y + r.height * up : X.world.standAt(eye[0], eye[2]) + 1.3 * up;
    a.look = eye;
  };

  // 立ち止まった時の仕草。ひと回りするまで同じ物は出さず、続けて同じ物も出さない
  const REST = ['hip', 'lookout', 'glove', 'arms', 'shoulder', 'stretch'];
  const nextRest = s => {
    if (!s.bag || !s.bag.length) {
      s.bag = REST.filter(n => n !== s.lastRest);
      for (let i = s.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const q = s.bag[i];
        s.bag[i] = s.bag[j];
        s.bag[j] = q;
      }
    }
    return (s.lastRest = s.bag.pop());
  };
  // 遊ぶ人が何かに触れているか(歩く・押す・カメラを回す)。その間は仕草を始めない
  const KEYS = ['attack', 'dodge', 'jump', 'interact', 'skill1', 'skill2', 'skill3', 'skill4', 'magic', 'heal', 'element', 'sos', 'left', 'right', 'up', 'down', 'camL', 'camR'];
  const touching = () => {
    const IN = G.input;
    if (!IN) return false;
    if (IN.stick || (X.camera && X.camera.idle < 0.6)) return true;
    for (let i = 0; i < KEYS.length; i++) if (IN.held(KEYS[i])) return true;
    return false;
  };
  D.player = {
    model: 'hero',
    props: e => X.hero.models(e.equipment).slice(1),
    height: 1.74,
    foot: 0.42,
    hit: false, // 被弾の動きは下で自分で付ける
    freeze: false,
    turn: (e, s) => (e.attackT > 0 || e.dodgeT > 0 || e.jumpT > 0 ? 34 : s.partner ? 7 : 15),
    // 向く先(体の yaw)
    yaw(e, s) {
      if (s.partner && !s.partner.dead) return Math.atan2(s.partner.x - e.x, s.partner.y - e.y);
      const f = e.dodgeT > 0 ? e.dodgeDir : e.jumpT > 0 && e.airborne ? e.jumpDir : e.facing;
      return PI / 2 - f;
    },
    // 跳躍の高さ(m)。カメラも同じ値を使う
    hover(e, s) {
      if (!e.airborne || !(e.jumpT > 0)) {
        s.hop = 0;
        return 0;
      }
      if (!s.hop) s.hop = Math.max(0.1, e.jumpT);
      s.hop = Math.max(s.hop, e.jumpT);
      return Math.sin(clamp(1 - e.jumpT / s.hop, 0, 1) * PI) * 1.25;
    },
    setup(I, e, s) {
      I.gear = s; // 装備の見た目(hero_gear.js)の控えは、この記録と共用する
      s.kind = 'sword';
      s.drawn = false;
      s.fight = 0;
      s.wait = 0;
      s.low = 1;
      s.cool = new Set(Object.keys(e.cooldowns || {}));
      I.fill = 0.2;
      X.hero.dress(I, e.equipment);
    },
    update(I, e, s, dt, t) {
      const a = I.anim;
      const play = G.game.mode === 'play';
      const moving = s.speed > 0.9;

      // --- 装備 ---
      X.hero.dress(I, e.equipment);
      const K = KIND[s.kind];

      // --- 倒れる・立ち直る ---
      if (e.dead || G.game.mode === 'dead') {
        if (!s.down) {
          s.down = true;
          s.act = '';
          a.look = null;
          a.stop(0.1);
          a.play('death', { hold: true, fade: 0.08 });
        }
        I.fade = 1;
        I.glow.fill(0);
        return;
      }
      if (s.down) {
        s.down = false;
        a.stop(0.01);
        if (a.sp) a.sp.reset();
      }

      // --- 戦いの構え ---
      s.partner = G.game.mode === 'dialog' ? X.actors.talkWith : null;
      const foe = play ? foeNear(e, 11) : null;
      const hunted =
        foe &&
        (foe.state === 'chase' || foe.state === 'windup' || foe.state === 'lunge' || foe.state === 'recover' || foe.isBoss);
      if (hunted || e.attackT > 0 || e.hurtT > 0) s.fight = Math.max(s.fight, e.attackT > 0 ? 4 : 3);
      else s.fight = Math.max(0, s.fight - dt);
      const town = G.world.zone && G.world.zone.town && !foe;
      const want = s.fight > 0 && !s.partner && !(town && s.fight < 2);

      // ======== 状態の優先順: よろけ > 跳躍 > 回避 > 攻撃 > 詠唱 > 仕草 ========
      let act = '';
      if (e.staggerT > 0) act = 'stagger';
      else if (e.airborne && e.jumpT > 0) act = 'jump';
      else if (e.dodgeT > 0) act = e.driftSteer ? 'slide' : 'dodge';
      else if (e.attackT > 0) act = 'attack';
      else if (e.magicCharge) act = 'charge';
      const from = s.act;
      const L = s.lay;

      if (act !== from || (act === 'attack' && e.attackT > s.lastT + 0.001) || (act === 'dodge' && e.dodgeT > s.lastT + 0.001)) {
        // --- 前の状態を離れる ---
        if (from === 'jump' && act !== 'jump') {
          finish(L, 0.06);
          if (act === '') {
            const l = a.play('land', { fade: 0.04, rate: moving ? 1.7 : 1 });
            if (l) l.low = moving ? 0.35 : 1;
          }
        } else if (from === 'charge' && act !== 'charge') {
          finish(L, 0.12);
          // 溜めが続いていて放した時だけ「放つ」。乱れた時は構えを解くだけ
          if (act === '' && s.chargeT >= 0.12 && s.chargeT < 2.36) {
            const l = a.play('cast', { fade: 0.05, from: 0.17 });
            if (l) s.free = l;
          }
        } else if (from === 'slide') finish(L, 0.16);
        else if ((from === 'attack' || from === 'dodge') && L) L.at = null; // 残りは普通の速さで流す
        // --- 次の状態へ入る ---
        if (act === 'attack') {
          const step = clamp(e.attackStep || 1, 1, 3) - 1;
          const [name, a0] = K.cuts[step];
          s.cut = K.cuts[step];
          const l = begin(s, a, name, { fade: 0.045, hold: true, out: 0.18 });
          l.at = a0 / l.c.dur;
          s.wait = 0;
          if (!s.drawn) {
            s.drawn = true;
            X.hero.dress(I, e.equipment);
          }
        } else if (act === 'dodge') {
          s.roll = Math.max(0.05, e.dodgeT);
          const l = begin(s, a, 'dodge', { fade: 0.04, hold: true, out: 0.16 });
          l.at = 0.06 / l.c.dur;
        } else if (act === 'slide') begin(s, a, 'slide', { fade: 0.07 });
        else if (act === 'jump') {
          const l = begin(s, a, 'jump', { fade: 0.05, hold: true, out: 0.12 });
          l.at = 0.1 / l.c.dur;
        } else if (act === 'charge') begin(s, a, 'charge', { fade: 0.14 });
        else if (act === 'stagger') begin(s, a, 'stumble', { fade: 0.06, dur: Math.max(0.4, e.staggerT + 0.12) });
        s.act = act;
      }

      // --- 進み具合 ---
      const l = s.lay;
      if (l && !l.end) {
        if (act === 'attack') {
          const p = clamp(1 - e.attackT / (e.attackDur || 0.3), 0, 1);
          const [, t0, t1, t2] = s.cut;
          l.at = (p < 0.4 ? lerp(t0, t1, p / 0.4) : lerp(t1, t2, (p - 0.4) / 0.6)) / l.c.dur;
        } else if (act === 'dodge') l.at = lerp(0.06, 0.43, 1 - clamp(e.dodgeT / s.roll, 0, 1)) / l.c.dur;
        else if (act === 'jump') l.at = lerp(0.1, 0.5, 1 - clamp(e.jumpT / (s.hop || 0.55), 0, 1)) / l.c.dur;
        else if (l.at === null && !act && l.t >= l.c.dur * 0.97) finish(l);
      }
      // --- 踏みこみ: 当たる瞬間へ向けて体ごと前へ乗り、低い相手には前かがみで刃先を届かせる ---
      let push = 0;
      let bow = 0;
      if (act === 'attack') {
        const p = clamp(1 - e.attackT / (e.attackDur || 0.3), 0, 1);
        const k = p < 0.4 ? ease(p / 0.4) : 1 - ease(clamp((p - 0.55) / 0.45, 0, 1));
        const [ahead, lean] = REACH[s.kind] || REACH.sword;
        const o = e.aim && !e.aim.dead ? X.actors.get(e.aim) : null;
        push = ahead * k;
        bow = lean * 0.4 * k;
        if (o && o.I) {
          const d = Math.hypot(o.I.pos[0] - I.pos[0], o.I.pos[2] - I.pos[2]);
          push = Math.min(push, Math.max(0, d - o.radius - 0.42) * k);
          const mid = o.y + Math.min(o.height * 0.6, 1.5) - I.pos[1];
          bow = clamp((1.18 - mid) / Math.max(1.1, d), -0.06, 0.3) * lean * 3.4 * k;
        }
      }
      s.push = (s.push || 0) + (push - (s.push || 0)) * (1 - Math.exp(-30 * dt));
      s.bow = (s.bow || 0) + (bow - (s.bow || 0)) * (1 - Math.exp(-26 * dt));
      I.pos[0] += Math.sin(I.yaw) * s.push;
      I.pos[2] += Math.cos(I.yaw) * s.push;
      I.pitch = clamp(s.bow, -0.1, 0.32);
      // 歩きながらの動作は上半身だけに寄せ、足は地面を踏ませる
      const soft = act === 'attack' || act === 'charge' || !act;
      s.low += ((soft && moving ? 0.12 : 1) - s.low) * (1 - Math.exp(-14 * dt));
      if (l && soft) l.low = s.low;
      if (s.free) {
        s.free.low = s.low;
        if (s.free.end) s.free = null;
      }
      // 振り終わりに走り出したら、余韻を早めに切り上げる
      if (!act && moving && l && !l.end && l.t > l.c.dur * 0.55) finish(l, 0.16);
      s.lastT = act === 'attack' ? e.attackT : act === 'dodge' ? e.dodgeT : 0;
      s.chargeT = e.magicCharge ? e.magicCharge.t : 0;

      // --- 被弾: 相手の側からのけぞる ---
      if (s.struck > 0) {
        const o = foe || foeNear(e, 30);
        const from2 = o ? Math.atan2(o.x - e.x, o.y - e.y) : I.yaw;
        a.hit(from2, 0.7 + s.struck * 0.6);
        if (!act || act === 'charge') {
          const h = a.play('hurt', { fade: 0.03 });
          if (h) h.low = moving ? 0.25 : 1;
        }
        s.wait = 0;
      }

      // --- 仕草(食べる・飲む・掘る・触れる)と技 ---
      if (e.act) {
        const name = e.act;
        e.act = null;
        if (!act && !s.partner && A.clips[name]) {
          a.play(name, { fade: 0.12 });
          s.wait = -2;
        }
      }
      for (const id in e.cooldowns)
        if (!s.cool.has(id)) {
          s.cool.add(id);
          if (!act && id !== 'tengu') {
            const r = a.play('raise', { fade: 0.06 });
            if (r) r.low = moving ? 0.12 : 1;
          }
        }
      for (const id of s.cool) if (!(id in e.cooldowns)) s.cool.delete(id);

      // --- 抜く・納める ---
      if (s.swap) {
        s.swap.t += dt;
        if (s.swap.t >= s.swap.at) {
          s.drawn = s.swap.to;
          s.swap = null;
          X.hero.dress(I, e.equipment);
        }
      } else if (want !== s.drawn && !act && (want || !moving || s.fight <= 0)) {
        if (s.w && s.kind !== 'fist') {
          const back = s.back || !s.sheath ? '_back' : '';
          const r = a.play((want ? 'draw' : 'sheathe') + back, { fade: 0.1, rate: want ? 1.25 : 1 });
          s.swap = { t: 0, at: want ? 0.14 : 0.5, to: want, r };
        } else {
          s.drawn = want;
          X.hero.dress(I, e.equipment);
        }
      }
      if (s.swap && act) s.swap = null; // 途中で動いたら、納めるのをやめる
      a.idle = s.drawn && s.fight > 0 ? K.idle : 'idle';

      // --- しゃがみ・透け(隠れ身) ---
      const sneak = e.stealthT > 0 ? 1 : 0;
      a.crouch += (sneak * (act === 'jump' || act === 'dodge' ? 0 : 1) - a.crouch) * (1 - Math.exp(-9 * dt));
      I.fade += ((sneak ? 0.72 : 1) - I.fade) * (1 - Math.exp(-8 * dt));

      // --- 視線 ---
      if (s.partner) lookAt(a, s.partner, 0.88);
      else if (foe && s.fight > 0) lookAt(a, foe, 0.7);
      else a.look = null;

      // --- 会話中の相づち・長く立ち止まった時の仕草 ---
      if (s.partner) {
        s.nod = (s.nod || 2.5) - dt;
        if (s.nod < 0) {
          s.nod = 5 + Math.random() * 5;
          a.play('nod', { fade: 0.2 });
        }
        s.wait = 0;
      } else if (act || moving || s.fight > 0 || !play || touching()) {
        if (s.rest && !s.rest.end) finish(s.rest, 0.2);
        s.rest = null;
        s.wait = Math.min(s.wait, 0);
      } else {
        s.wait += dt;
        if (s.wait > 11) {
          s.wait = -4 - Math.random() * 6;
          s.rest = a.play(nextRest(s), { fade: 0.4, hold: false });
        }
      }

      // --- 強化・呪い・状態異常の色 ---
      const g = I.glow;
      const has = id => e.buffs.some(b => b.id === id);
      let r = 0;
      let gg = 0;
      let b = 0;
      if (e.buffs.length) {
        const q = 0.75 + 0.25 * Math.sin(t * 7);
        if (has('bloodgear')) {
          r += 1.5 * q;
          gg += 0.16;
          b += 0.12;
        }
        if (has('setsuna')) {
          r += 0.25;
          gg += 0.7 * q;
          b += 1.1 * q;
        }
        if (has('antigrav')) {
          r += 0.6 * q;
          gg += 0.3;
          b += 1.0 * q;
        }
        if (has('terra_shield')) {
          r += 0.75 * q;
          gg += 0.48 * q;
          b += 0.16;
        }
        if (has('shirogane')) {
          r += 0.7;
          gg += 0.7;
          b += 0.85;
        }
      }
      if (e.curse && e.curse.level > 0) {
        const q = 0.5 + 0.5 * Math.sin(t * 3.1);
        r += 0.45 * q * e.curse.level;
        b += 0.8 * q * e.curse.level;
      }
      if (e.magicCharge) {
        // 詠唱: 属性の色が体を下から照らす代わりに、縁へ乗せる
        const c = G.Magic.ELEMENTS[e.magicCharge.el].color;
        const k = clamp(e.magicCharge.t / 0.9, 0, 1) * (0.8 + 0.2 * Math.sin(t * 18));
        const lin = X.lin(c);
        r += lin[0] * 1.6 * k;
        gg += lin[1] * 1.6 * k;
        b += lin[2] * 1.6 * k;
      }
      const e1 = 1 - Math.exp(-10 * dt);
      g[0] += (r - g[0]) * e1;
      g[1] += (gg - g[1]) * e1;
      g[2] += (b - g[2]) * e1;
      const o = I.over;
      const st = e.statusEf;
      if (st.poison) o.set([0.3, 0.5, 0.16, 0.13]); // 体じゅうを緑に塗ると彫像に見える。気配だけ
      else if (st.mud) o.set([0.2, 0.13, 0.07, 0.5]);
      else o[3] = 0;
      // 刃の光: 振っている間だけ強く
      if (s.w) {
        const sw = act === 'attack' ? 1 : 0;
        const w = s.w.glow;
        const c = s.shine;
        const ob = has('oboro');
        w[0] = (c ? c[0] : 0) * (0.5 + sw) + (ob ? 0.2 : 0);
        w[1] = (c ? c[1] : 0) * (0.5 + sw) + (ob ? 0.6 : 0);
        w[2] = (c ? c[2] : 0) * (0.5 + sw) + (ob ? 1.0 : 0);
        w[3] = c || ob ? 0.25 : 0;
        if (s.w2) s.w2.glow.set(w);
      }
      // 暗い所ほど持ち上げて、主役の姿を見失わせない
      I.fill = 0.16 + 0.74 * Math.sqrt(X.env.night || 0);
    },
  };
  // 毎コマ使う道具(ほかの係からも読める)
  D.player.KIND = KIND;
  void wrap;
})();
