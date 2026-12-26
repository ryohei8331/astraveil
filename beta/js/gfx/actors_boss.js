'use strict';
// 主(ボス・一点物)に共通の体の約束。吠える・崩れる・傷つきの見た目を、登録済みの定義に後から重ねる。
// ゲームの値は js/game/boss.js が立てる: roarN/roarT(吠えた回数・残り秒) downN/downT(崩れた回数・残り秒) half(半分を切った) weak(残りわずか)。
// それぞれの体の動きは actors_great / actors_foes / actors_beasts のまま。ここは合図を動きに読みかえるだけ。
(function () {
  const G = (window.G = window.G || {});
  const X = (G.gfx = G.gfx || {});
  const D = X.actorDefs && X.actorDefs.enemy;
  if (!D) return;
  const T = 20;
  const { sin, cos, random, min, max, PI } = Math;
  const damp = (v, w, k, dt) => v + (w - v) * (1 - Math.exp(-k * dt));

  const at = [0, 0, 0];
  const headOf = I => {
    const M = I.model;
    const b = M.id.head !== undefined ? M.id.head : M.id.jawL !== undefined ? M.id.jawL : 0;
    at[0] = I.wp[b * 3];
    at[1] = I.wp[b * 3 + 1];
    at[2] = I.wp[b * 3 + 2];
    return at;
  };
  // 足もとの土けむりの輪(水の中では泡になる)
  const thump = (I, r, n) => {
    const e = X.fx;
    if (!e || !e.emit) return;
    const wet = !!(G.world.zone && G.world.zone.underwater);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2 + random() * 0.4;
      const v = r * (1.1 + random() * 1.3);
      const x = I.pos[0] + cos(a) * r * 0.6;
      const z = I.pos[2] + sin(a) * r * 0.6;
      if (wet) e.emit('bubble', x, I.pos[1] + 0.1, z, cos(a) * v * 0.6, 0.6 + random(), sin(a) * v * 0.6, 0.6, 0.85, 1, 0.08, 1.1);
      else e.emit('dust', x, I.pos[1] + 0.12, z, cos(a) * v, 0.5 + random() * 0.9, sin(a) * v, 0.5, 0.44, 0.35, 0.3 + r * 0.12, 0.8 + random() * 0.4);
    }
  };

  // id ごとの読みかえ。roar / down は (I, e, s, 秒)
  const human = {
    roar: (I, e, s, t) => I.anim.play('foe_roar', { dur: max(1.2, t), fade: 0.12 }),
    down: (I, e, s, t) => I.anim.play('foe_down', { dur: t, fade: 0.07 }),
    tired: (I, k) => (I.anim.crouch = k * 0.7),
  };
  const great = {
    roar: I => {
      if (!I.anim.playing('rise') && !I.anim.playing('roar')) I.anim.play('roar');
    },
    down: (I, e, s, t) => I.anim.play('down', { dur: t }),
    tired: (I, k) => (I.anim.tired = k),
  };
  const wolf = {
    roar: (I, e, s, t) => (s.cry = s.cryT = max(1.4, t)),
    down: I => I.anim.play('down', { hold: true, fade: 0.12 }),
    up: I => I.anim.stop(0.4),
  };
  const RULES = {
    orochi: great,
    sordrake: great,
    yoglim: great,
    fenreed: wolf,
    shadow_fenreed: wolf,
    lunahare: { roar: I => I.anim.play('windup', { dur: 1.3, fade: 0.2 }), down: null },
    mech_horse: { roar: I => I.anim.play('rear', { dur: 1.2 }), down: I => I.anim.play('down', { hold: true, fade: 0.15 }), up: I => I.anim.stop(0.4) },
    goblin_chief: human,
    lich_quartet: { ...human, roar: I => I.anim.play('lic_call', { fade: 0.15 }) },
    kagachimaru: { ...human, roar: (I, e, s, t) => I.anim.play('kgc_call', { dur: max(1.2, t * 0.85), fade: 0.18 }) },
    cantabile: { ...human, roar: (I, e, s, t) => I.anim.play('can_open', { dur: max(1.2, t), fade: 0.15 }) },
    kagami: { ...human, roar: (I, e, s, t) => I.anim.play('raise', { dur: max(1, t * 0.8), fade: 0.15 }) },
    archive: { ...human, roar: I => I.anim.play('arc_roll', { fade: 0.2 }) },
  };

  for (const id in RULES) {
    const d = D[id];
    if (!d || !d.update) continue;
    const o = RULES[id];
    // 書庫の主が再生した「記録」は、ひとまわり小さく、青緑に透けた残像にする
    const sc = d.scale;
    const ht = d.height;
    d.scale = e => (e.echo ? 0.62 : 1) * ((typeof sc === 'function' ? sc(e) : sc) || 1);
    if (ht) d.height = e => (e.echo ? 0.62 : 1) * (typeof ht === 'function' ? ht(e) : ht);
    const body = d.update;
    d.update = (I, e, s, dt, t) => {
      body(I, e, s, dt, t);
      if (e.kind !== 'enemy') return; // 仲間になった同じ体は対象外
      if (e.echo) {
        I.fade = 0.78;
        I.glow[0] = 0.08;
        I.glow[1] = 0.4;
        I.glow[2] = 0.38;
        I.glow[3] = 0.3;
      }
      const rn = e.roarN || 0;
      if (s.roarN === undefined) s.roarN = 0;
      if (rn > s.roarN) {
        s.roarN = rn;
        if (o.roar && !(e.downT > 0)) o.roar(I, e, s, e.roarT || 1.4);
      }
      const dn = e.downN || 0;
      if (dn > (s.downN || 0)) {
        s.downN = dn;
        s.fallen = true;
        s.thump = 0.24;
        if (o.down) o.down(I, e, s, e.downT || 2);
      } else if (s.fallen && !(e.downT > 0.12)) {
        s.fallen = false;
        if (o.up) o.up(I, e, s);
      }
      if (s.thump > 0) {
        s.thump -= dt;
        if (s.thump <= 0) thump(I, min(3, (d.hurtR && typeof d.hurtR === 'number' ? d.hurtR : 1.6) * 1.1), 16);
      }
      // 傷: 半分を切ると煤けて、残りわずかでは肩で息をし、頭から血煙と火花がこぼれる
      s.wound = damp(s.wound || 0, e.weak ? 1 : e.half ? 0.45 : 0, 1.6, dt);
      if (o.tired) {
        s.tire = damp(s.tire || 0, e.weak && !(e.downT > 0) ? 1 : 0, 2, dt);
        o.tired(I, s.tire);
      }
      if (e.echo) {
        I.over[0] = 0.1;
        I.over[1] = 0.62;
        I.over[2] = 0.6;
        I.over[3] = 0.16;
      } else if (s.wound > 0.02 && !(I.over[3] > 0.3)) {
        const k = 0.26 * s.wound;
        I.over[0] = 0.07;
        I.over[1] = 0.035;
        I.over[2] = 0.05;
        I.over[3] = k;
      }
      if (e.weak && X.fx && X.fx.emit && random() < 7 * dt) {
        const h = headOf(I);
        X.fx.emit('mist', h[0], h[1] - 0.1, h[2], sin(I.yaw) * 0.8, 0.15, cos(I.yaw) * 0.8, 0.85, 0.85, 0.9, 0.35, 0.9, 0, 0.5);
      }
    };
  }
  X.bossRules = RULES;
})();
