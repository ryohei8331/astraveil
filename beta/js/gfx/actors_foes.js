'use strict';
// 人型の敵と頭目の登録: 小鬼・頭領・奏でる骸(と三体の分身)・錆の徘徊者・カガチマル・カンタービレ・カガミ・アーカイヴ。
// ゲームの値(e.state, e.stateT, e.waveCd, e.beatCount …)は読むだけで、書き換えない。
// 動きの中身は anim_foes.js、刃の帯は fx_foes.js、煙と火の粉は fx_beasts.js(あれば)。
(function () {
  const G = (window.G = window.G || {});
  const X = (G.gfx = G.gfx || {});
  const A = X.anim;
  const F = X.foeAnim;
  if (!A || !F) return;
  const D = (X.actorDefs = X.actorDefs || { enemy: {}, npc: {} });
  D.enemy = D.enemy || {};
  const { clamp, lerp, smooth, damp, qeuler } = A.util;
  const { sin, cos, abs, min, max, PI, random, hypot, floor } = Math;
  const T = 20; // 1m = 20px
  const STRIKE = 0.28; // chaseAndLunge の踏みこみの長さ(秒)

  // ======== 共通の小道具 ========
  const fx = () => X.beastFx;
  const near = I => {
    const c = X.camera && X.camera.pos;
    if (!c) return true;
    const x = I.pos[0] - c[0];
    const z = I.pos[2] - c[2];
    return x * x + z * z < (X.quality && X.quality.level === 0 ? 144 : 625);
  };
  const sk = { p: new Float32Array(3), q: new Float32Array(4), s: 1 };
  // 足もとの土けむり。dx,dz=体から前へのずれ(m)
  const dust = (I, n, r, up, size, ahead) => {
    const f = fx();
    if (!f || !near(I)) return;
    const a0 = ahead || 0;
    const x = I.pos[0] + sin(I.yaw) * a0;
    const z = I.pos[2] + cos(I.yaw) * a0;
    for (let i = 0; i < n; i++) {
      const a = random() * PI * 2;
      const v = (0.4 + 0.6 * random()) * r;
      f.put(3, x + cos(a) * r * 0.25, I.pos[1] + 0.08, z + sin(a) * r * 0.25, cos(a) * v * 2, (0.2 + 0.8 * random()) * up, sin(a) * v * 2, size * (0.6 + 0.5 * random()), size * 1.3, 0.45 + 0.45 * random(), 0.55, 0.47, 0.36, 0.42);
    }
  };
  // 体の受け口から粒を出す。kind 0=煙 1=光 2=火花
  const spew = (I, name, kind, n, spread, up, size, life, r, g, b, a) => {
    const f = fx();
    if (!f || !near(I)) return;
    I.socket(name, sk);
    for (let i = 0; i < n; i++) {
      const c = random() * PI * 2;
      const v = random() * spread;
      f.put(kind, sk.p[0] + cos(c) * v * 0.2, sk.p[1], sk.p[2] + sin(c) * v * 0.2, cos(c) * v, up * (0.5 + random()), sin(c) * v, size * (0.7 + 0.6 * random()), kind === 0 ? size * 1.6 : 0, life * (0.6 + 0.8 * random()), r, g, b, a);
    }
  };
  const tick = (s, key, rate, dt) => {
    s[key] = (s[key] || 0) + rate * dt;
    const k = s[key] | 0;
    s[key] -= k;
    return min(k, 4);
  };
  // 配色スロットを、元の色からの倍率で明滅させる
  const pulse = (I, slot, k) => {
    const j = I.model.slots[slot] * 4;
    const b = I.base0 || (I.base0 = I.pal.slice());
    I.pal[j] = b[j] * k;
    I.pal[j + 1] = b[j + 1] * k;
    I.pal[j + 2] = b[j + 2] * k;
  };
  // 体の色を r,g,b へ k だけ寄せ、縁を同じ色で光らせる。土台が毎コマ戻すので、update の中で呼ぶ
  const tint = (I, r, g, b, k, rim) => {
    I.over[0] = r;
    I.over[1] = g;
    I.over[2] = b;
    I.over[3] = k;
    I.glow[0] = r * rim * 2.4;
    I.glow[1] = g * rim * 2.4;
    I.glow[2] = b * rim * 2.4;
  };
  // 相手のほうへ目を向ける
  const eyeOn = (I, e, s) => {
    const p = e.target && !e.target.dead ? e.target : G.player;
    if (!p || !(e.aggro || s.near)) {
      I.anim.look = null;
      s.d = 99;
      return;
    }
    const L = s.look || (s.look = [0, 0, 0]);
    L[0] = p.x / T;
    L[2] = p.y / T;
    L[1] = I.pos[1] + 1.4;
    s.d = hypot(L[0] - I.pos[0], L[2] - I.pos[2]);
    I.anim.look = L;
  };
  const styled = (I, o) => {
    I.anim.style = Object.assign({}, I.model.meta.style, o);
  };
  // 予備動作 → 一撃 → 隙。状態が変わった瞬間に、残り時間ぴったりの長さで再生する。変わった時だけその名を返す
  const phases = (I, e, s, tell, strike, recover) => {
    if (e.state === s.st) return '';
    const was = s.st;
    s.st = e.state;
    const a = I.anim;
    if (e.state === 'windup') a.play(tell, { dur: max(0.1, e.stateT), hold: true, fade: 0.1 });
    else if (e.state === 'lunge') a.play(strike, { dur: max(0.1, e.stateT), hold: true, fade: 0.03 });
    else if (e.state === 'recover') a.play(recover, { dur: max(0.15, e.stateT), fade: 0.03 });
    else if (was === 'windup' || was === 'lunge') a.stop(0.2);
    return e.state;
  };
  const busy = e => e.state === 'windup' || e.state === 'lunge' || e.state === 'recover';
  // 0.28 秒の踏みこみの中での進み(0..1)。踏みこみ以外は -1
  const lungeAt = e => (e.state === 'lunge' ? clamp(1 - e.stateT / STRIKE, 0, 1) : -1);
  // 足が地面を打つ瞬間に true(歩みの位相が半周を越えた時)
  const footfall = (I, s) => {
    const h = floor(I.anim.phase * 2 + 0.5);
    if (h === s.foot) return false;
    s.foot = h;
    return s.speed > 0.6;
  };

  // ======== 小鬼と頭領 ========
  const goblin = big => ({
    model: big ? 'goblin_chief' : 'goblin',
    scale: big ? 1.36 : e => 1.08 + 0.12 * ((((e.id || 0) * 7919 + floor((e.homeX || e.x || 0) * 3.7)) % 10) / 10),
    height: big ? 2.55 : 1.5,
    hurtR: big ? 0.85 : 0.5,
    turn: big ? 7 : 12,
    death: { dur: big ? 2.1 : 1.3, fade: 0.5 },
    setup(I, e, s) {
      styled(I, { carry: big ? F.chief : F.goblin });
      I.anim.idle = big ? 'chf_idle' : 'gob_idle';
      s.st = e.state;
      s.ag = !!e.aggro;
      s.wait = 2 + random() * 5;
    },
    update(I, e, s, dt) {
      eyeOn(I, e, s);
      const a = I.anim;
      const ag = !!e.aggro;
      if (ag !== s.ag) {
        s.ag = ag;
        if (!big) a.idle = ag ? 'gob_ready' : 'gob_idle';
        if (ag && !busy(e) && s.speed < 1.2) a.play(big ? 'kgc_call' : 'gob_spot', { fade: 0.08 });
      }
      const ph = phases(I, e, s, big ? 'chf_tell' : 'gob_tell', big ? 'chf_strike' : 'gob_strike', big ? 'chf_recover' : 'gob_recover');
      const u = lungeAt(e);
      if (u >= 0.2 && X.foeFx) X.foeFx.slash(s, I, 1.5, 1.25, 0.9);
      if (ph === 'windup') dust(I, big ? 4 : 2, 0.4, 0.5, 0.14);
      else if (ph === 'recover') dust(I, big ? 12 : 5, big ? 1.3 : 0.6, big ? 1.6 : 0.9, big ? 0.34 : 0.2, big ? 1.1 : 0.7);
      if (big && footfall(I, s)) dust(I, 2, 0.5, 0.4, 0.18);
    },
    onDeath(I) {
      I.anim.play(big ? 'death' : 'down', { hold: true, fade: 0.06, rate: big ? 0.95 : 1.15 });
    },
  });
  D.enemy.goblin = goblin(false);
  D.enemy.goblin_chief = goblin(true);

  // ======== 奏でる骸 ========
  // 組(I.hide): pipes 背の管 / violin / sword 細剣(弓) / bow 竪琴の弓 / staff 音叉の杖
  const GEAR = ['pipes', 'violin', 'sword', 'bow', 'staff'];
  const wear = (I, list) => {
    for (const g of GEAR) I.hide[g] = !list.includes(g);
  };
  const soul = (I, e, s, dt, t, k) => {
    // 胸の魂の火: 拍動し、斬りこむ時に燃え上がる
    s.heat = damp(s.heat || 0, busy(e) ? 1 : 0, 9, dt);
    pulse(I, 'soul', k * (0.85 + 0.25 * sin(t * 3.1 + (s.seed || 0)) + 0.9 * s.heat));
    pulse(I, 'eyes', k * (0.9 + 0.7 * s.heat));
  };
  D.enemy.lich_quartet = {
    model: 'lich',
    scale: 1.26,
    height: 2.75,
    hurtR: 0.8,
    turn: 7,
    death: { dur: 1.9, fade: 0.7 },
    setup(I, e, s) {
      wear(I, ['pipes', 'violin', 'sword']);
      s.play = { carry: F.lichPlay };
      s.guard = { carry: F.lichGuard };
      Object.assign(s.play, I.model.meta.style, { carry: F.lichPlay });
      Object.assign(s.guard, I.model.meta.style, { carry: F.lichGuard });
      I.anim.style = s.play;
      I.anim.idle = 'lic_play';
      s.ag = !!e.aggro;
      s.st = e.state;
      s.fight = false;
      s.seed = random() * 9;
    },
    update(I, e, s, dt, t) {
      eyeOn(I, e, s);
      F.setClock(t + s.seed);
      const a = I.anim;
      if (e.aggro && !s.ag) a.play('lic_call', { fade: 0.15 }); // 分身を呼ぶ一音
      s.ag = !!e.aggro;
      // 分身が守っている間は弾き続け、守りが消えたら剣を取る
      const fight = !!e.aggro && !e.guarded && s.age > 0.5;
      if (fight !== s.fight) {
        s.fight = fight;
        a.style = fight ? s.guard : s.play;
        a.idle = fight ? 'lic_guard' : 'lic_play';
      }
      const ph = phases(I, e, s, 'lic_tell', 'lic_strike', 'lic_recover');
      if (lungeAt(e) >= 0 && X.foeFx) X.foeFx.slash(s, I, 1.1, 0.75, 1.9);
      if (ph === 'lunge') dust(I, 5, 0.7, 0.6, 0.2);
      if (tick(s, 'nt', e.aggro ? 5 : 2.2, dt)) spew(I, 'chest', 1, 1, 0.5, 0.5, 0.05, 1.3, 0.75, 0.45, 1.5, 0.8);
      soul(I, e, s, dt, t, 1);
    },
    dying(I, e, s) {
      s.out = (s.out || 0) + 0.016;
      pulse(I, 'soul', max(0, 1.6 - s.out * 1.4));
      pulse(I, 'eyes', max(0, 1.2 - s.out * 1.2));
    },
    onDeath(I) {
      I.anim.play('lic_death', { hold: true, fade: 0.06 });
      spew(I, 'chest', 1, 14, 1.6, 1.4, 0.09, 1.1, 0.8, 0.5, 1.6, 0.9);
    },
  };
  const ROLE = {
    sword: { gear: ['sword', 'violin'], idle: 'lic_guard', carry: F.lichGuard, eyes: 0xe6c8ff },
    bow: { gear: ['bow'], idle: 'lic_bow', carry: F.lichBow, eyes: 0xa8d4ff },
    staff: { gear: ['staff'], idle: 'lic_staff', carry: F.lichStaff, eyes: 0xb8ffd4 },
  };
  D.enemy.lich_clone = {
    model: 'lich',
    scale: 1.0,
    height: 2.15,
    hurtR: 0.55,
    turn: 9,
    death: { dur: 0.7, fade: 0.6 },
    setup(I, e, s) {
      const r = ROLE[e.cloneRole] || ROLE.sword;
      s.role = e.cloneRole || 'sword';
      wear(I, r.gear);
      I.setPalette({ soul: r.eyes, eyes: r.eyes });
      styled(I, { carry: r.carry });
      I.anim.idle = r.idle;
      s.st = e.state;
      s.seed = random() * 9;
      s.cd = 0;
    },
    update(I, e, s, dt, t) {
      eyeOn(I, e, s);
      F.setClock(t + s.seed);
      const a = I.anim;
      if (s.role === 'bow') {
        // 弓: 次の矢まで 0.75 秒を切ったら引き絞り、放った瞬間に離す
        const cd = e.shootCd || 0;
        if (cd > s.cd + 0.5) {
          a.play('lic_loose', { fade: 0.02 });
          s.draw = null;
        } else if (!s.draw && cd < 0.75 && cd > 0 && s.d < 14) s.draw = a.play('lic_draw', { hold: true, fade: 0.12 });
        if (s.draw) s.draw.at = clamp(1 - cd / 0.75, 0, 1);
        s.cd = cd;
      } else if (s.role === 'staff') {
        const cd = e.healCd || 0;
        if (cd > s.cd + 0.5) {
          s.lift = null;
          a.stop(0.4);
          spew(I, 'staff', 1, 9, 1.0, 0.9, 0.08, 0.9, 0.5, 1.5, 0.95, 0.9);
        } else if (!s.lift && cd < 0.9 && cd > 0) s.lift = a.play('lic_heal', { dur: 0.9, hold: true, fade: 0.12 });
        s.cd = cd;
        pulse(I, 'heal', 0.8 + (s.lift ? 1.6 * (1 - clamp(cd / 0.9, 0, 1)) : 0.2 * sin(t * 4)));
      } else {
        phases(I, e, s, 'lic_tell', 'lic_strike', 'lic_recover');
        if (lungeAt(e) >= 0 && X.foeFx) X.foeFx.slash(s, I, 0.9, 0.6, 1.8);
      }
      // 幻なので紫に沈み、縁が光る(半透明は網点が目立つので使わない)
      tint(I, 0.2, 0.12, 0.6, 0.32, 0.4 + 0.12 * sin(t * 2.3 + s.seed));
      soul(I, e, s, dt, t, 0.9);
    },
    onDeath(I) {
      I.anim.play('lic_death', { hold: true, fade: 0.06, rate: 1.5 });
      spew(I, 'chest', 1, 8, 1.4, 1.2, 0.08, 0.8, 0.7, 0.5, 1.6, 0.9);
    },
  };

  // ======== 錆の徘徊者 ========
  D.enemy.rust_walker = {
    model: 'rust_walker',
    scale: 1.14,
    height: 2.45,
    hurtR: 0.75,
    turn: 4,
    death: { dur: 2.3, fade: 0.7 },
    setup(I, e, s) {
      styled(I, { carry: F.rust });
      I.anim.idle = 'rst_idle';
      s.st = e.state;
      s.seed = random() * 20;
      s.power = 1;
    },
    update(I, e, s, dt, t) {
      eyeOn(I, e, s);
      const ph = phases(I, e, s, 'rst_tell', 'rst_strike', 'rst_recover');
      if (ph === 'windup') spew(I, 'stack', 0, 6, 0.5, 1.6, 0.16, 0.8, 0.42, 0.42, 0.42, 0.5); // 蒸気を噴く
      if (ph === 'recover') {
        dust(I, 12, 1.2, 1.4, 0.32, 0.95);
        spew(I, 'handR', 2, 8, 2.6, 2.2, 0.02, 0.45, 3.2, 1.5, 0.4, 1);
      }
      if (footfall(I, s)) dust(I, 3, 0.5, 0.4, 0.2);
      if (tick(s, 'st0', e.aggro ? 5 : 1.5, dt)) spew(I, 'stack', 0, 1, 0.15, 0.7, 0.10, 1.2, 0.36, 0.36, 0.37, 0.32);
      // 目と炉の光: 休んでいる時は時々またたき、敵を見つけると強くなる
      const flick = sin(t * 1.9 + s.seed) > 0.93 ? 0.35 + 0.4 * abs(sin(t * 38)) : 1;
      s.power = damp(s.power, e.state === 'windup' ? 2.1 : e.aggro ? 1.3 : 0.75, 8, dt);
      pulse(I, 'glow', s.power * (e.aggro ? 1 : flick));
    },
    onDeath(I, e, s) {
      I.anim.play('rst_death', { hold: true, fade: 0.08 });
      s.off = 0;
      spew(I, 'core', 2, 12, 3, 2.4, 0.025, 0.6, 0.8, 2.6, 2.2, 1);
    },
    dying(I, e, s, dt, t) {
      s.off += dt;
      pulse(I, 'glow', max(0, 1.3 - s.off * 0.9) * (s.off < 1.2 && sin(t * 41) > 0.2 ? 0.3 : 1));
      if (s.off > 0.75 && !s.fell) {
        s.fell = true;
        dust(I, 9, 1.1, 0.9, 0.3);
      }
    },
  };

  // ======== 廟守のカガチマル ========
  const bare = (I, on) => {
    I.hide.sheathed = on;
    I.hide.drawn = !on;
  };
  D.enemy.kagachimaru = {
    model: 'kagachimaru',
    scale: e => (e.def && e.def.boss === false ? 1.3 : 1.5), // アーカイヴが再生した残響は一回り小さい
    height: e => (e.def && e.def.boss === false ? 2.85 : 3.3),
    hurtR: 1.0,
    turn: e => (e.state === 'windup' ? 14 : 6),
    quietWindup: false,
    death: { dur: 2.7, fade: 1.2 },
    setup(I, e, s) {
      bare(I, false);
      styled(I, { carry: F.samurai });
      I.anim.idle = e.aggro ? 'kgc_iai' : 'kgc_watch';
      s.ag = !!e.aggro;
      s.st = e.state;
      s.cd = e.waveCd || 3;
      s.horse = !!e.horseSummoned;
      s.echo = !!(e.def && e.def.boss === false);
      s.sheathe = 0;
      s.flame = 1;
    },
    update(I, e, s, dt, t) {
      s.near = true; // 気づく前から、面だけは相手を追う
      eyeOn(I, e, s);
      const a = I.anim;
      if (e.aggro && !s.ag) {
        a.idle = 'kgc_iai';
        a.play('kgc_iai', { hold: true, fade: 0.6 });
        a.layers[a.layers.length - 1].end = true;
      }
      s.ag = !!e.aggro;
      const ph = phases(I, e, s, 'kgc_tell', 'kgc_strike', 'kgc_recover');
      if (ph === 'windup') {
        // 波の構えの途中で踏みこみに変わることがある。鞘に戻してから抜く
        bare(I, false);
        s.wave = 0;
        s.sheathe = 0;
      } else if (ph === 'lunge') {
        bare(I, true);
        dust(I, 9, 1.0, 0.8, 0.28);
      } else if (ph === 'recover') s.sheathe = 0.55 * 0.8; // 納刀の瞬間(anim_foes.js の kgc_recover と同じ割合)
      const u = lungeAt(e); // 抜き切ってから、振り抜くまで
      if (u > 0.22 && u < 0.8 && X.foeFx) X.foeFx.slash(s, I, 0.7, 2.0, 1.75);

      // 五つの剣波。間合いの数え(waveCd)が 0.62 秒を切ったら抜いて振りかぶり、0 で薙ぐ
      const cd = e.waveCd === undefined ? 3 : e.waveCd;
      if (e.aggro && !busy(e)) {
        if (!s.wave && cd < 0.62 && cd > 0.12) {
          s.wave = 1;
          s.sheathe = 0;
          bare(I, true);
          a.play('kgc_wave_tell', { dur: max(0.25, cd), hold: true, fade: 0.1 });
        }
        if (cd > s.cd + 0.5) {
          s.wave = 0;
          bare(I, true);
          a.play('kgc_wave', { fade: 0.03 });
          s.sheathe = 0.76;
          s.cut = 0.22;
          dust(I, 10, 1.4, 0.9, 0.3, 0.8);
        }
      } else if (s.wave && cd > s.cd + 0.5) s.wave = 0;
      s.cd = cd;
      if (s.cut > 0) {
        s.cut -= dt;
        if (X.foeFx) X.foeFx.slash(s, I, 0.7, 2.0, 1.75);
      }
      if (s.sheathe > 0) {
        s.sheathe -= dt;
        if (s.sheathe <= 0) bare(I, false);
      }
      if (e.horseSummoned && !s.horse) {
        s.horse = true;
        if (!busy(e) && !s.wave) a.play('kgc_call', { fade: 0.12 });
        spew(I, 'head', 1, 12, 1.6, 1.8, 0.1, 1.2, 0.5, 2.0, 1.7, 0.9);
      }
      // 青緑の炎
      s.flame = damp(s.flame, e.state === 'windup' || s.wave ? 1.9 : e.aggro ? 1.15 : 0.8, 7, dt);
      const f = s.flame * (0.88 + 0.12 * sin(t * 9.1) + 0.08 * sin(t * 23));
      pulse(I, 'fire', f);
      if (tick(s, 'em', 4 * s.flame, dt)) spew(I, random() < 0.5 ? 'head' : 'chest', 1, 1, 0.9, 0.9, 0.045, 1.0, 0.4, 1.7, 1.45, 0.9);
      I.glow[0] = 0.04 * f;
      I.glow[1] = 0.17 * f;
      I.glow[2] = 0.155 * f;
      if (s.echo) tint(I, 0.08, 0.42, 0.4, 0.4, 0.35); // 再生された記録は、色が抜けて光の像になる
      const l = fx() && fx().lamp ? fx().lamp(s, 0.35, 1.5, 1.3, 5.5) : null;
      if (l) {
        l.x = I.pos[0];
        l.y = I.pos[1] + 2;
        l.z = I.pos[2];
        l.k = f * 0.8;
      }
      if (footfall(I, s)) dust(I, 2, 0.5, 0.3, 0.2);
    },
    onDeath(I, e, s) {
      bare(I, true);
      I.anim.play('kgc_death', { hold: true, fade: 0.08 });
      s.off = 0;
    },
    dying(I, e, s, dt) {
      s.off += dt;
      const k = smooth(1.2, 2.6, s.off); // 炎に還っていく
      I.glow[0] = 0.3 * k;
      I.glow[1] = 2.2 * k;
      I.glow[2] = 1.9 * k;
      I.glow[3] = 0.12 * k;
      if (tick(s, 'em', 10 + 30 * k, dt)) spew(I, 'chest', 1, 2, 1.4, 1.5, 0.06, 1.1, 0.4, 1.9, 1.6, 0.9);
    },
  };

  // ======== 詠奏のカンタービレ ========
  const q = new Float32Array(4);
  const spin = (I, name, yaw, pit, rol) => {
    const i = I.model.id[name] * 4;
    qeuler(q, 0, yaw, pit, rol);
    I.q[i] = q[0];
    I.q[i + 1] = q[1];
    I.q[i + 2] = q[2];
    I.q[i + 3] = q[3];
  };
  D.enemy.cantabile = {
    model: 'cantabile',
    scale: 1.36,
    height: 2.85,
    hurtR: 0.9,
    turn: 6,
    death: { dur: 3.0, fade: 1.2 },
    setup(I, e, s) {
      const an = I.anim;
      styled(I, { carry: F.maestro(an) });
      an.beat = 0;
      s.ag = !!e.aggro;
      an.idle = s.ag ? 'can_conduct' : 'can_wait';
      s.orb = 0;
      s.kick = 0;
      s.bc = e.beatCount || 0;
      // 五線の輪は、姿勢が決まったあと骨で回す
      I.after = () => {
        if (s.gone) return;
        spin(I, 'orbit', s.orb, 3 * sin(s.orb * 0.02), 0);
      };
    },
    update(I, e, s, dt, t) {
      s.near = true;
      eyeOn(I, e, s);
      const an = I.anim;
      if (e.aggro && !s.ag) {
        an.idle = 'can_conduct';
        an.play('can_open', { fade: 0.15 });
      }
      s.ag = !!e.aggro;
      const spb = 60 / ((G.BeatInfo && G.BeatInfo.bpm) || 100);
      an.beat = e.aggro ? (e.beatCount || 0) + clamp((e.beatT || 0) / spb, 0, 0.999) : t / spb;
      const bc = e.beatCount || 0;
      if (bc !== s.bc) {
        s.bc = bc;
        s.kick = bc % 4 === 0 ? 1 : 0.45; // 強拍で輪と帯が跳ねる
        if (bc % 4 === 0) {
          spew(I, 'tip', 1, 10, 2.2, 1.2, 0.07, 0.7, 1.5, 1.1, 1.9, 1);
          dust(I, 6, 1.1, 0.6, 0.22);
        } else if (bc % 4 === 2) spew(I, 'handL', 1, 7, 1.6, 0.8, 0.06, 0.6, 1.1, 0.7, 1.8, 1);
      }
      s.kick *= Math.exp(-5 * dt);
      s.orb += dt * (14 + 190 * s.kick);
      if (s.orb > 360) s.orb -= 360;
      const k = 0.85 + 0.9 * s.kick;
      pulse(I, 'glow', k);
      pulse(I, 'stave', k);
      if (e.aggro && X.foeFx && an.beat % 4 > 3.62) X.foeFx.slash(s, I, 1.5, 1.0, 1.9); // 四拍目の終わり、振り下ろす棒の軌跡
      if (tick(s, 'nt', 3, dt)) spew(I, 'chest', 1, 1, 1.2, 0.6, 0.045, 1.4, 1.2, 0.8, 1.8, 0.8);
    },
    onDeath(I, e, s) {
      I.anim.play('can_death', { hold: true, fade: 0.1 });
      s.off = 0;
    },
    dying(I, e, s, dt) {
      s.off += dt;
      s.orb += dt * 40 * max(0, 1 - s.off / 2.4);
      const k = max(0, 1 - s.off / 2.6);
      pulse(I, 'glow', k);
      pulse(I, 'stave', k);
      if (tick(s, 'nt', 12 * smooth(1.4, 2.6, s.off), dt)) spew(I, 'chest', 1, 2, 1.5, 1.2, 0.06, 1.2, 1.3, 0.9, 1.9, 0.9);
    },
  };

  // ======== 無貌のカガミ ========
  // 主人公と同じ骨格なので、主人公の三連撃をそのまま写す。進み具合を直接動かし、当たる瞬間を合わせる
  const COPY = [
    ['slash1', 0.0, 0.2, 0.42, 0.62],
    ['slash2', 0.02, 0.165, 0.4, 0.6],
    ['slash3', 0.06, 0.3, 0.5, 0.86],
  ];
  D.enemy.kagami = {
    model: 'kagami',
    scale: 1.04,
    height: 1.95,
    hurtR: 0.6,
    turn: 13,
    death: { dur: 2.0, fade: 0.8 },
    setup(I, e, s) {
      I.anim.armed = true;
      I.anim.idle = 'ready';
      s.st = e.state;
      s.n = 0;
      s.cd = e.spellCd || 3;
      s.dodge = 0;
      s.sh = 0;
      s.burst = 0;
      s.halo = 0;
      // 割れた鏡の破片: 背の輪はゆっくり回り、小片は漂う。斬りこむ時は外へ弾ける
      const M = I.model;
      const pend = [];
      for (const n of ['sh1', 'sh2', 'sh3']) if (M.id[n] !== undefined) pend.push(n);
      I.after = () => {
        if (s.gone) return;
        const h = s.halo;
        spin(I, 'halo', 9 * sin(h * 0.7), 6 * sin(h * 0.5), (h * 9) % 360);
        const b = s.burst;
        const j = M.id.halo * 3;
        I.t[j + 2] = -0.10 * b;
        I.t[j + 1] = 0.02 * sin(h * 1.3);
        for (let i = 0; i < pend.length; i++) {
          const k = M.id[pend[i]] * 3;
          spin(I, pend[i], 40 * sin(h * 0.6 + i * 2), 30 * sin(h * 0.8 + i), (h * (20 + i * 7)) % 360);
          I.t[k] = 0.05 * sin(h * 0.9 + i * 2.1);
          I.t[k + 1] = 0.06 * sin(h * 1.2 + i) - s.drop;
          I.t[k + 2] = 0.05 * sin(h + i);
        }
        I.t[j + 1] -= s.drop;
      };
      s.drop = 0;
    },
    update(I, e, s, dt) {
      eyeOn(I, e, s);
      const a = I.anim;
      s.halo += dt * (e.state === 'windup' ? 5 : 1);
      s.burst = damp(s.burst, e.state === 'lunge' ? 1 : 0, 10, dt);
      if (e.state !== s.st) {
        const was = s.st;
        s.st = e.state;
        s.t0 = max(0.1, e.stateT);
        if (e.state === 'windup') {
          s.n = (s.n + 1) % 3;
          s.cut = a.play(COPY[s.n][0], { hold: true, fade: 0.08 });
          s.spell = null;
          dust(I, 2, 0.4, 0.4, 0.14);
        } else if (e.state === 'lunge') dust(I, 5, 0.7, 0.6, 0.2);
        else if (e.state !== 'recover' && was !== 'chase') {
          a.stop(0.14);
          s.cut = null;
        }
      }
      if (s.cut) {
        const c = COPY[s.n];
        const u = clamp(1 - e.stateT / s.t0, 0, 1);
        const at = e.state === 'windup' ? lerp(c[1], c[2], smooth(0, 1, u)) : e.state === 'lunge' ? lerp(c[2], c[3], u) : e.state === 'recover' ? lerp(c[3], c[4], u) : c[4];
        s.cut.at = at / s.cut.c.dur;
      }
      if (e.state === 'lunge' && X.foeFx) X.foeFx.slash(s, I, 1.3, 1.4, 1.9);
      // 三つの写し撃ち: 0.5 秒前から左手にためる
      const cd = e.spellCd === undefined ? 3 : e.spellCd;
      if (!busy(e)) {
        if (!s.spell && cd < 0.5 && cd > 0.06) s.spell = a.play('charge', { hold: true, fade: 0.16 });
        if (cd > s.cd + 0.5) {
          a.play('cast', { fade: 0.04, from: 0.24 });
          s.spell = null;
        }
        // 主人公が転がると、同じように転がる
        const p = G.player;
        const roll = p && p.dodgeT > 0;
        if (roll && !s.roll && !s.spell && s.speed > 0.8) a.play('dodge', { fade: 0.05 });
        s.roll = roll;
      }
      if (s.spell && tick(s, 'sp', 30, dt)) spew(I, 'handL', 1, 1, 0.5, 0.4, 0.06, 0.35, 1.2, 1.0, 2.0, 1);
      s.cd = cd;
      // 明るい草原でも銀が背景に溶けないよう、地を藍に沈めて縁だけ光らせる
      I.over[0] = 0.035;
      I.over[1] = 0.05;
      I.over[2] = 0.16;
      I.over[3] = 0.34;
      I.glow[0] = 0.22;
      I.glow[1] = 0.26;
      I.glow[2] = 0.55;
    },
    onDeath(I, e, s) {
      I.anim.play('death', { hold: true, fade: 0.08 });
      s.fallV = 0;
      spew(I, 'chest', 2, 22, 3.4, 2.6, 0.03, 0.8, 1.6, 1.7, 2.4, 1);
    },
    dying(I, e, s, dt) {
      s.fallV += 7 * dt;
      s.drop = min(1.25, s.drop + s.fallV * dt); // 破片が支えを失って落ちる
      s.halo += dt * 0.4;
    },
  };

  // ======== 終末のアーカイヴ ========
  const RB = [
    [0, 0],
    [0.42, 0.25],
    [-0.3, -0.45],
  ];
  // 輪それぞれの面の法線まわりに回す四元数
  const AX = RB.map(([a, b]) => {
    const z = cos(a);
    return [z * sin(b), -sin(a), z * cos(b)];
  });
  const about = (I, name, ax, deg) => {
    const i = I.model.id[name] * 4;
    const h = (deg * PI) / 360;
    const sn = sin(h);
    I.q[i] = ax[0] * sn;
    I.q[i + 1] = ax[1] * sn;
    I.q[i + 2] = ax[2] * sn;
    I.q[i + 3] = cos(h);
  };
  // 残響で呼ばれる頭目はゾーンの出現表に無い。出番の少し前に体を取り寄せ、2Dの絵が一瞬出るのを防ぐ
  const early = id => {
    const d = D.enemy[id];
    if (d && typeof d.model === 'string') X.models.need([d.model]);
  };
  D.enemy.archive = {
    model: 'archive',
    scale: 2.05,
    height: 4.9,
    hurtR: 1.35,
    turn: 3,
    hover: (e, s, t) => 0.38 + 0.12 * sin(t * 0.9) + (s.lift || 0) * 0.5,
    death: { dur: 3.6, fade: 1.4 },
    setup(I, e, s) {
      const an = I.anim;
      const M = I.model;
      an.set = F.floatSet;
      an.idle = 'arc_idle';
      s.ag = !!e.aggro;
      s.shoot = e.shootCd || 2;
      s.patch = e.patchCd || 8;
      s.roll = e.rollT || 10;
      s.ring = 0;
      s.vel = 1; // 輪の回る速さ(負=巻き戻し)
      s.page = 0;
      s.out = 0; // 頁の広がり
      s.open = 1; // 書の開き 1=開 0=閉
      s.drop = 0;
      s.lift = 0;
      const off = M.off;
      const pg = [1, 2, 3, 4, 5, 6].map(i => M.id['pg' + i]);
      I.after = () => {
        if (s.gone) return;
        for (let i = 0; i < 3; i++) {
          const n = 'ring' + 'ABC'[i];
          about(I, n, AX[i], s.ring * (i === 1 ? -0.7 : i === 2 ? 0.5 : 1));
          I.t[M.id[n] * 3 + 1] = -s.drop * (0.5 + 0.2 * i);
        }
        // 頁は体のまわりを巡り、弾幕の前に寄って、放つと同時に外へ開く
        for (let i = 0; i < pg.length; i++) {
          const b = pg[i];
          const a = (s.page * PI) / 180;
          const k = 1 + s.out;
          const x = off[b * 3];
          const z = off[b * 3 + 2];
          const c = cos(a);
          const n = sin(a);
          I.t[b * 3] = (x * c + z * n) * k - x;
          I.t[b * 3 + 2] = (z * c - x * n) * k - z;
          I.t[b * 3 + 1] = 0.05 * sin(s.page * 0.05 + i * 1.9) + s.out * 0.12 - s.drop * (0.6 + 0.09 * i);
          spin(I, 'pg' + (i + 1), s.page, 10 * sin(s.page * 0.04 + i) + s.drop * 80, 0);
        }
        const w = (1 - s.open) * 84;
        spin(I, 'tomeL', -w, 0, 0);
        spin(I, 'tomeR', w, 0, 0);
        I.t[M.id.tome * 3 + 1] = 0.018 * sin(s.page * 0.06) - s.drop * 0.55;
      };
    },
    update(I, e, s, dt, t) {
      s.near = true;
      eyeOn(I, e, s);
      const an = I.anim;
      const sh = e.shootCd === undefined ? 2 : e.shootCd;
      const pa = e.patchCd === undefined ? 8 : e.patchCd;
      const ro = e.rollT === undefined ? 10 : e.rollT;
      const life = e.hpMax ? e.hp / e.hpMax : 1;
      if (life < 0.8 && !s.pre1) {
        s.pre1 = true;
        early('orochi');
      }
      if (life < 0.5 && !s.pre2) {
        s.pre2 = true;
        early('kagachimaru');
      }
      let vel = 1;
      let out = 0.03 * sin(t * 0.7);
      let open = 1;
      if (e.aggro) {
        // 優先: 巻き戻し > 封じ > 弾幕。ほかの大きな動きの最中は、弾幕は頁の動きだけで見せる
        if (!s.big && ro < 0.95 && ro > 0.1) {
          s.big = 'roll';
          s.bigT = 2.2;
          an.play('arc_roll', { fade: 0.15 });
        } else if (!s.big && pa < 0.9 && pa > 0.1) {
          s.big = 'seal';
          s.bigT = 9;
          an.play('arc_seal_tell', { dur: pa, hold: true, fade: 0.12 });
        }
        if (s.big === 'seal' && pa > s.patch + 1) {
          an.play('arc_seal', { fade: 0.03 });
          s.bigT = 0.8;
          s.shut = 0.55;
          spew(I, 'tome', 1, 14, 2.2, 1.2, 0.1, 0.7, 0.7, 1.9, 1.6, 1);
        }
        if (ro > s.roll + 1) spew(I, 'ring', 1, 18, 3.5, 1.5, 0.12, 1.0, 0.7, 2.0, 1.7, 1);
        if (!s.big && !s.aim && sh < 0.6 && sh > 0.1) s.aim = an.play('arc_ring_tell', { dur: sh, hold: true, fade: 0.12 });
        if (sh > s.shoot + 0.5) {
          if (!s.big) an.play('arc_ring', { fade: 0.03 });
          s.aim = null;
          s.flare = 1;
        }
        if (s.big) {
          s.bigT -= dt;
          if (s.big === 'roll') {
            vel = -9;
            out = 0.25;
          }
          if (s.bigT <= 0) s.big = null;
        }
        if (sh < 0.6) {
          vel += 5 * (1 - sh / 0.6);
          out -= 0.22 * (1 - sh / 0.6);
        }
      }
      if (s.shut > 0) {
        s.shut -= dt;
        open = 0;
      }
      s.flare = (s.flare || 0) * Math.exp(-4.5 * dt);
      s.vel = damp(s.vel, vel, 5, dt);
      s.out = damp(s.out, out + 0.45 * s.flare, 11, dt);
      s.open = damp(s.open, open, open ? 6 : 26, dt);
      s.lift = damp(s.lift, s.big === 'roll' ? 1 : 0, 3, dt);
      s.ring = (s.ring + s.vel * 16 * dt) % 3600;
      s.page = (s.page + (s.vel * 7 + 4) * dt) % 3600;
      s.shoot = sh;
      s.patch = pa;
      s.roll = ro;
      pulse(I, 'glow', 0.85 + 0.15 * sin(t * 2.1) + 0.9 * s.flare + (s.big ? 0.5 : 0));
      if (tick(s, 'em', 3, dt)) spew(I, 'ring', 1, 1, 2.4, 0.4, 0.05, 1.6, 0.6, 1.6, 1.4, 0.8);
    },
    onDeath(I, e, s) {
      I.anim.play('arc_death', { hold: true, fade: 0.12 });
      s.off = 0;
    },
    dying(I, e, s, dt) {
      s.off += dt;
      s.vel = damp(s.vel, 0, 1.6, dt);
      s.ring += s.vel * 16 * dt;
      s.page += 4 * dt;
      s.out = damp(s.out, 0.5, 1.2, dt);
      s.drop = 0.55 * smooth(0.6, 2.4, s.off) ** 2;
      pulse(I, 'glow', max(0.05, 1 - s.off / 3));
      if (tick(s, 'em', 14, dt)) spew(I, 'ring', 1, 1, 2.6, 0.9, 0.08, 1.4, 0.6, 1.8, 1.5, 0.9);
    },
  };
})();
