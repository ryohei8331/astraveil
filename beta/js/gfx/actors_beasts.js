'use strict';
// 四つ足と獣の見た目の登録: パックハウンド・熾火の猟犬・フェンリード・影狼・月兎シラハ・晶殻蠍・機馬キリュウ。
// 手なずけた仲間(pet)も同じ体を使う。ゲームの値(e.state, e.stateT, e.hp, e.missileCd …)は読むだけで、書き換えない。
// 動きの中身は anim_beasts.js、煙と光は fx_beasts.js。
(function () {
  const G = (window.G = window.G || {});
  const X = (G.gfx = G.gfx || {});
  const A = X.anim;
  const B = X.beasts;
  if (!A || !B) return;
  const D = (X.actorDefs = X.actorDefs || { enemy: {}, npc: {} });
  D.enemy = D.enemy || {};
  const { sin, cos, abs, min, max, pow, PI, random, atan2, hypot, exp } = Math;
  const { clamp, smooth, damp } = A.util;
  const T = 20; // 1m = 20px
  const wrap = a => atan2(sin(a), cos(a));
  const rnd = (a, b) => a + (b - a) * random();
  const none = { on: false, put() {}, lamp: () => null };
  const fx = X.beastFx || none;

  // 近くにいる時だけ煙や光を出す
  const near = I => {
    const c = X.camera && X.camera.pos;
    if (!c) return true;
    const x = I.pos[0] - c[0];
    const z = I.pos[2] - c[2];
    const q = X.quality ? X.quality.level : 2;
    return x * x + z * z < (q === 0 ? 144 : 676);
  };
  // 1秒に rate 個の割合で出す
  const tick = (s, key, rate, dt) => {
    s[key] = (s[key] || 0) + rate * dt;
    const k = s[key] | 0;
    s[key] -= k;
    return min(k, 6);
  };
  // 骨の世界位置
  const at = [0, 0, 0];
  const bone = (I, name) => {
    const i = I.model.id[name] * 3;
    at[0] = I.wp[i];
    at[1] = I.wp[i + 1];
    at[2] = I.wp[i + 2];
    return at;
  };
  const sk = { p: new Float32Array(3), q: new Float32Array(4), s: 1 };
  // 暗い所では露出が上がって光る物が強く写る。そのぶんを割り引く倍率(昼 1 → 夜 0.3 前後)
  const dim = () => {
    const x = X.env && X.env.exposure;
    return x ? min(1.15, pow(1 / max(x, 0.3), 0.9)) : 1;
  };
  // 配色スロットの明るさを、元の色から倍率で変える(目・炎・水晶・動力の脈打ち)
  const pulse = (I, slot, k) => {
    const j = I.model.slots[slot] * 4;
    const b = I.base0 || (I.base0 = I.pal.slice());
    k *= 0.3 + 0.7 * dim();
    I.pal[j] = b[j] * k;
    I.pal[j + 1] = b[j + 1] * k;
    I.pal[j + 2] = b[j + 2] * k;
  };
  const rim = (I, r, g, b, a) => {
    const k = dim();
    I.glow[0] = r * k;
    I.glow[1] = g * k;
    I.glow[2] = b * k;
    I.glow[3] = a || 0;
  };
  // 攻撃の前ぶれに、縁がだんだん熱を持つ(土台の自動の縁光は夜に強すぎるので quietWindup で切り、こちらで付ける)
  const warn = (I, e, s, dt) => {
    s.heat = e.state === 'windup' ? min(1, (s.heat || 0) + dt * 3.2) : max(0, (s.heat || 0) - dt * 6);
    rim(I, 1.15 * s.heat, 0.34 * s.heat, 0.1 * s.heat, 0);
  };
  const dust = (I, n, r, up, size) => {
    if (!near(I)) return;
    for (let i = 0; i < n; i++) {
      const a = random() * PI * 2;
      const v = rnd(0.4, 1) * r;
      fx.put(3, I.pos[0] + cos(a) * r * 0.25, I.pos[1] + 0.08, I.pos[2] + sin(a) * r * 0.25, cos(a) * v * 2, rnd(0.2, 1) * up, sin(a) * v * 2, size * rnd(0.6, 1.1), size * 1.3, rnd(0.45, 0.9), 0.5, 0.42, 0.32, 0.3);
    }
  };

  // ======== 共通: 相手・視線・進む向き ========
  function senses(I, e, s, dt) {
    const a = I.anim;
    const foe = e.target && !e.target.dead ? e.target : G.player;
    s.dt = dt;
    s.foe = foe;
    if (foe) {
      s.tx = foe.x / T;
      s.tz = foe.y / T;
      s.d = hypot(s.tx - I.pos[0], s.tz - I.pos[2]);
    } else s.d = 99;
    const v = s.eye || (s.eye = new Float32Array(3));
    if (foe && (e.aggro || s.d < 9) && s.d > 0.5) {
      v[0] = s.tx;
      v[1] = I.pos[1] + (foe === G.player ? 1.35 : 0.6);
      v[2] = s.tz;
      a.look = v;
    } else a.look = null;
    // 進む向きと体の向きのずれ(横歩き・後ずさり)
    const vx = I.pos[0] - (s.lx === undefined ? I.pos[0] : s.lx);
    const vz = I.pos[2] - (s.lz === undefined ? I.pos[2] : s.lz);
    s.lx = I.pos[0];
    s.lz = I.pos[2];
    const m = hypot(vx, vz);
    s.jump = m > 2.4 && s.age > 0.1; // 瞬間移動した
    if (dt > 0 && !s.jump) {
      const k = 1 - exp(-12 * dt);
      s.vx = (s.vx || 0) + (vx / dt - (s.vx || 0)) * k;
      s.vz = (s.vz || 0) + (vz / dt - (s.vz || 0)) * k;
    }
    let dr = 0;
    if (hypot(s.vx || 0, s.vz || 0) > 0.5) {
      dr = wrap(atan2(s.vx, s.vz) - I.yaw);
      if (cos(dr) < -0.35) dr = wrap(dr + PI); // 後ずさりは足の送りが逆になるだけ
    }
    a.drift = damp(a.drift || 0, dr, 8, dt || 0.016);
  }

  // e.state の変わり目で動きを切り替える。長さはゲームが実際に使う残り時間(e.stateT)
  function states(I, e, s) {
    const a = I.anim;
    const st = e.state;
    const T0 = max(0.12, e.stateT || 0);
    if (st !== s.st) {
      s.was = s.st;
      s.st = st;
      s.edge = true;
      if (st === 'windup') a.play('windup', { dur: T0, hold: true, fade: 0.06 });
      else if (st === 'lunge') a.play('lunge', { dur: T0, hold: true, fade: 0.03 });
      else if (st === 'recover') a.play('recover', { dur: T0, fade: 0.04 });
      else if (s.was === 'windup' || s.was === 'lunge') a.stop(0.15);
    } else s.edge = false;
    // ふれた時の噛みつき(contact が contactCd を入れ直す)
    const cd = e.contactCd || 0;
    s.bit = cd > (s.cd || 0) + 0.2 && st !== 'lunge' && st !== 'windup';
    s.cd = cd;
    if (s.bit) a.snap = 1;
    else if (a.snap > 0) a.snap = max(0, a.snap - s.dt / 0.42);
    // 大きな一撃はのけぞり、痺れはふらつき
    s.ouch = max(0, (s.ouch || 0) - s.dt);
    const busy = st === 'windup' || st === 'lunge';
    if (e.stunT > 0.05) {
      if (!s.dizzy) {
        s.dizzy = true;
        if (a.stun !== undefined) a.stun = 1;
        else a.play('stagger', { hold: true, fade: 0.1 });
      }
    } else if (s.dizzy) {
      s.dizzy = false;
      if (a.stun !== undefined) a.stun = 0;
      else a.stop(0.2);
    } else if (s.struck > 0.85 && !busy && s.ouch <= 0 && st !== 'recover') {
      a.play('hurt', { fade: 0.03 });
      s.ouch = 0.7;
    }
  }

  // 遠吠え・うなり(歩きながら重ねる)
  function voice(I, s, dt) {
    const a = I.anim;
    if (s.cry > 0) {
      s.cry -= dt;
      const u = 1 - s.cry / s.cryT;
      a.howl = smooth(0, 0.22, u) * smooth(1, 0.72, u);
    } else a.howl = 0;
  }
  const howl = (s, t) => {
    s.cry = s.cryT = t;
  };

  // 仲間(pet)には state がない。atkCd が入れ直された時に噛みつき、力尽きている間は伏せる
  const PET_DOG = { sit: true, bite: 'bite', biteT: 0.55 };
  const PET_STING = { sit: false, bite: 'bite', biteT: 0.6 };
  const PET_HORSE = { sit: false, bite: 'rear', biteT: 0.75 };
  // 前のコマの位置と今の位置を結ぶ光の筋。速くても、コマが落ちても途切れない
  function trail(s, p, at, size, life, r, g, b, a) {
    const q = s.trail || (s.trail = [NaN, 0, 0, NaN, 0, 0]);
    const x = (p[0] - q[at]) / 2;
    const y = (p[1] - q[at + 1]) / 2;
    const z = (p[2] - q[at + 2]) / 2;
    const d = x * x + y * y + z * z;
    if (d < 2.2 && d > 1e-6) fx.put(4, p[0] - x, p[1] - y, p[2] - z, x, y, z, size, -size * 2.5, life, r, g, b, a); // 影渡り(瞬間移動)はつながない
    q[at] = p[0];
    q[at + 1] = p[1];
    q[at + 2] = p[2];
  }
  function petStates(I, e, s, dt, o) {
    const a = I.anim;
    const cd = e.atkCd || 0;
    if (e.hp > 0 && cd > (s.cd === undefined ? 9 : s.cd) + 0.3) a.play(o.bite || 'bite', { dur: o.biteT || 0.5, fade: 0.04 });
    s.cd = cd;
    const down = e.hp <= 0;
    if (down !== !!s.down) {
      s.down = down;
      if (down) a.play('down', { hold: true, fade: 0.25 });
      else a.stop(0.3);
    }
    I.fade = damp(I.fade, down ? 0.45 : s.fade0 || 1, 6, dt);
    s.still = s.speed < 0.15 && !e.target && !down ? (s.still || 0) + dt : 0;
    if (o.sit) {
      if (s.still > 2.2 && !s.sat) {
        s.sat = true;
        a.play('sit', { hold: true, fade: 0.4 });
      } else if (s.sat && s.still === 0) {
        s.sat = false;
        if (!down) a.stop(0.22);
      }
    }
  }

  // ======== 猟犬 ========
  const COATS = [
    {}, // 焼いたままの灰褐色
    { fur: 0x5a5450, dark: 0x25211f, pale: 0x9a9184 }, // 灰
    { fur: 0x7a6446, dark: 0x382a20, pale: 0xb9a07a }, // 砂
    { fur: 0x4c4038, dark: 0x1e1917, pale: 0x8a7862 }, // こげ茶
  ];
  const pick = (e, n) => abs(((e.x * 7.3 + e.y * 13.7) | 0) + ((e.home && e.home.x) | 0)) % n;

  function hound(o) {
    return {
      model: 'hound',
      palette: o.palette || (e => COATS[pick(e, 4)]),
      scale: e => (e.kind === 'pet' ? 0.8 : 1) * (o.scale || 1),
      height: 1.15,
      turn: 9,
      quietWindup: true,
      freeze: false,
      setup(I, e, s) {
        B.attach(I, 'wolf');
        I.hide.crest = !e.isLeader;
        I.hide.ember = !o.ember;
        s.sc = I.scale;
      },
      update(I, e, s, dt, t) {
        const a = I.anim;
        const pet = e.kind === 'pet';
        senses(I, e, s, dt);
        if (pet) petStates(I, e, s, dt, PET_DOG);
        else {
          states(I, e, s);
          warn(I, e, s, dt);
          // 群れの長: ひとまわり大きく、冠毛を立て、見つけた時に吠えて知らせる
          I.hide.crest = !e.isLeader;
          // 長には土台が金の縁光を足す。夜は毛の色が飛ぶので、そのぶん引いておく
          if (e.isLeader) {
            const q = (0.75 + 0.25 * sin(t * 2.4)) * min(0, dim() - 1);
            I.glow[0] += 0.55 * q;
            I.glow[1] += 0.36 * q;
            I.glow[2] += 0.08 * q;
          }
          I.scale = damp(I.scale, s.sc * (e.isLeader ? 1.2 : 1), 3, dt);
          if (e.aggro && !s.angry) {
            s.angry = true;
            if (e.isLeader) howl(s, 1.3);
            else a.snap = 1;
          }
          voice(I, s, dt);
        }
        // 輪を描いて回る間と身構えは低く。長を失った群れは腰が引ける
        const ring = e.state === 'chase' && e.aggro && s.d < 6.4;
        const st = pet ? 0 : ring ? 1 : e.aggro ? 0.3 : 0;
        a.stalk = damp(a.stalk || 0, e.morale === 'broken' ? st * 0.5 : st, 5, dt);
        if (s.edge && e.state === 'recover') dust(I, 7, 0.8, 0.9, 0.24);
        if (o.ember) embers(I, e, s, dt, t);
      },
      onDeath(I, e, s) {
        fallen(I, e, s, { dur: 1.15 });
      },
      dying(I, e, s, dt) {
        if (o.ember) {
          pulse(I, 'ember', max(0.12, 1 - s.gone * 0.8));
          s.gone += dt;
          smoke(I, s, dt, 9, SPINE, 0.09, 0.08, 0.08, 0.3);
        }
        thud(I, s, dt, 0.62, 0.9);
      },
      death: { dur: 1.8, fade: 0.6 },
    };
  }
  // 倒れる。体の重さで地面に落ちた瞬間に土けむり
  function fallen(I, e, s, o) {
    s.gone = 0;
    s.fallT = 0;
    I.anim.stalk = I.anim.howl = I.anim.snap = I.anim.drift = 0;
    I.anim.play('death', { hold: true, fade: 0.06, dur: o.dur });
  }
  function thud(I, s, dt, when, r) {
    const was = s.fallT;
    s.fallT += dt;
    if (was < when && s.fallT >= when) dust(I, 12, r, 1.1, 0.3 * r);
  }
  const SPINE = ['neck', 'chest', 'spine', 'hips', 'tail2'];
  function smoke(I, s, dt, rate, from, r, g, b, size) {
    if (!near(I)) return;
    for (let k = tick(s, 'sm', rate, dt); k > 0; k--) {
      const p = bone(I, from[(random() * from.length) | 0]);
      const w = size * 0.7;
      fx.put(0, p[0] + rnd(-w, w), p[1] + rnd(-0.4, 0.9) * w, p[2] + rnd(-w, w), rnd(-0.25, 0.25) + (s.vx || 0) * 0.12, rnd(0.25, 0.8), rnd(-0.25, 0.25) + (s.vz || 0) * 0.12, size * rnd(0.6, 1), size * 0.9, rnd(0.6, 1.2), r, g, b, 0.5);
    }
  }
  // 熾火: 背の炎が息をし、火の粉が舞い、足もとを照らす
  function embers(I, e, s, dt, t) {
    const hot = e.state === 'windup' ? 1.9 : e.state === 'lunge' ? 2.4 : 1;
    s.hot = damp(s.hot || 1, hot, 8, dt);
    const f = 0.8 + 0.14 * sin(t * 9.1 + (e.x || 0)) + 0.12 * sin(t * 23.7) + 0.08 * sin(t * 41.3);
    pulse(I, 'ember', f * s.hot);
    pulse(I, 'eyes', 0.8 + 0.35 * s.hot);
    pulse(I, 'scar', f * s.hot);
    if (!near(I)) return;
    const l = fx.lamp(s, 2.6, 0.95, 0.22, 3.4);
    if (l) {
      const p = bone(I, 'spine');
      l.x = p[0];
      l.y = p[1] + 0.35;
      l.z = p[2];
      l.k = f * s.hot * 0.8 * I.fade;
    }
    for (let k = tick(s, 'em', (7 + s.speed * 2.2) * s.hot, dt); k > 0; k--) {
      const p = bone(I, SPINE[(random() * 5) | 0]);
      fx.put(2, p[0] + rnd(-0.12, 0.12), p[1] + rnd(0.02, 0.2), p[2] + rnd(-0.12, 0.12), rnd(-0.6, 0.6) + (s.vx || 0) * 0.25, rnd(1.1, 2.6), rnd(-0.6, 0.6) + (s.vz || 0) * 0.25, rnd(0.006, 0.013), 0, rnd(0.4, 0.95), 5, rnd(1.1, 2), 0.25, 1);
    }
    smoke(I, s, dt, 2.5, SPINE, 0.06, 0.045, 0.045, 0.2);
  }
  D.enemy.packhound = hound({});
  D.enemy.ember_hound = hound({
    ember: true,
    palette: { fur: '#46261c', dark: '#191314', pale: '#7e4326', eyes: '#ff9a30', scar: '#ff8a30', claw: '#120e0e', nose: '#0c0a0a', ember: '#ff6a14' },
  });

  // ======== 宵闇のフェンリードと、その影 ========
  const VIO = [0.040, 0.022, 0.078]; // 煙の色
  const MANE = ['neck', 'chest', 'maneB', 'maneC', 'spine', 'hips', 'tail3', 'handL', 'handR', 'footL', 'footR'];
  // 影に溶ける・影から出る時の煙
  function burst(I, x, y, z, n, sz) {
    if (!near(I)) return;
    const k = I.scale * 0.5;
    for (let i = 0; i < n; i++) {
      const a = random() * PI * 2;
      const v = rnd(0.3, 1.7) * k;
      const g = i % 3 === 0;
      fx.put(0, x + cos(a) * 0.5 * k, y + rnd(0.1, 1.5) * k, z + sin(a) * 0.5 * k, cos(a) * v, rnd(0, 1.2) * k, sin(a) * v, sz * rnd(0.6, 1.2), sz * 1.2, rnd(0.45, 0.95), g ? 0.075 : 0.012, g ? 0.035 : 0.009, g ? 0.16 : 0.022, 0.62);
    }
  }
  function wolfking(o) {
    const S = o.scale;
    return {
      model: 'fenreed',
      palette: o.palette,
      scale: e => S * (e.kind === 'pet' ? 0.62 : 1),
      height: S * 1.12,
      hurtR: o.hurtR,
      foot: 0.75 * S * 0.8,
      turn: o.turn,
      quietWindup: true,
      freeze: false,
      setup(I, e, s) {
        B.attach(I, 'dire');
        s.fade0 = o.fade;
        I.fade = o.fade;
        s.hot = 1;
      },
      update(I, e, s, dt, t) {
        const a = I.anim;
        const pet = e.kind === 'pet';
        senses(I, e, s, dt);
        if (s.jump) {
          // 影渡り: 消えた所と現れた所に影が噴き、低い姿勢から踏み出す
          burst(I, s.ox, s.oy, s.oz, 16, 0.62 * S * 0.5);
          burst(I, I.pos[0], I.pos[1], I.pos[2], 14, 0.55 * S * 0.5);
          s.veil = 1;
          if (e.state !== 'windup' && e.state !== 'lunge') a.play('emerge', { dur: 0.42, fade: 0 });
        }
        s.ox = I.pos[0];
        s.oy = I.pos[1];
        s.oz = I.pos[2];
        s.veil = max(0, (s.veil || 0) - dt / 0.3);
        if (pet) petStates(I, e, s, dt, PET_DOG);
        else {
          states(I, e, s);
          if (e.fightStarted && !s.angry) {
            s.angry = true;
            howl(s, 2.1);
          }
          if (e.judged && !s.judged) {
            s.judged = true;
            howl(s, 1.7);
          }
          voice(I, s, dt);
        }
        const st = pet ? 0 : e.aggro ? (s.d < 7.5 ? 0.85 : 0.25) : 0;
        a.stalk = damp(a.stalk || 0, st, 4, dt);
        // 攻撃の前ぶれは、目と裂け目の光で見せる
        const hot = e.state === 'windup' ? 2.6 : e.state === 'lunge' ? 3 : s.cry > 0 ? 2 : 1;
        s.hot = damp(s.hot, hot, 9, dt);
        const f = 0.85 + 0.15 * sin(t * 2.3);
        pulse(I, 'rift', f * s.hot);
        pulse(I, 'eyes', 0.75 + 0.5 * s.hot);
        const g = (o.rim + (s.hot - 1) * 0.13) * (0.85 + 0.15 * sin(t * 3.1));
        rim(I, 0.62 * g, 0.26 * g, 1.35 * g, 0);
        if (!pet || e.hp > 0) I.fade = clamp((o.fade + o.wave * sin(t * 2.2) - 0.75 * s.veil) * (pet && s.down ? 0.5 : 1), 0.12, 1);
        smoke(I, s, dt, o.smoke * (1 + min(2.5, s.speed * 0.28) + (s.hot - 1)), MANE, VIO[0] * o.dark, VIO[1] * o.dark, VIO[2] * o.dark, 0.34 * S * 0.5);
        if (near(I)) {
          if (e.state === 'lunge') {
            for (let k = tick(s, 'tr', 46, dt); k > 0; k--) {
              const p = bone(I, MANE[(random() * MANE.length) | 0]);
              fx.put(0, p[0], p[1], p[2], rnd(-0.4, 0.4), rnd(0, 0.6), rnd(-0.4, 0.4), 0.42 * S * 0.5, 0.5, rnd(0.3, 0.6), 0.04, 0.02, 0.09, 0.6);
            }
          }
          // 目の残光
          if (s.speed > 3.5 || s.hot > 1.4) {
            trail(s, bone(I, 'eyeL'), 0, 0.03 * S * 0.5, 0.26, 1.5, 0.65, 3.4, 0.75);
            trail(s, bone(I, 'eyeR'), 3, 0.03 * S * 0.5, 0.26, 1.5, 0.65, 3.4, 0.75);
          } else s.trail = null;
          if (o.lamp) {
            const l = fx.lamp(s, 0.55, 0.28, 1.25, 4.5);
            if (l) {
              const p = bone(I, 'chest');
              l.x = p[0];
              l.y = p[1] + 0.2;
              l.z = p[2];
              l.k = (0.35 + 0.4 * (s.hot - 1)) * I.fade;
            }
          }
        }
        if (s.edge && e.state === 'recover') dust(I, 14, 1.3 * S * 0.5, 1.4, 0.42 * S * 0.5);
      },
      onDeath(I, e, s) {
        s.flee = e.hp > 0; // 倒されたのではなく、闇へ退いた
        s.gone = 0;
        s.fallT = 0;
        if (s.flee) {
          I.anim.stop(0.2);
          I.anim.stalk = 1;
          I.anim.howl = 0;
          I.anim.play('windup', { dur: 0.9, hold: true, fade: 0.25 });
        } else fallen(I, e, s, { dur: 1.7 });
      },
      dying(I, e, s, dt) {
        s.gone += dt;
        const k = s.flee ? smooth(0.15, 1.0, s.gone) : smooth(1.7, 2.7, s.gone);
        I.fade *= 1 - k;
        pulse(I, 'rift', s.flee ? 1.6 : max(0.1, 1 - s.gone * 0.5));
        pulse(I, 'eyes', s.flee ? 2 : max(0.05, 1 - s.gone * 0.7));
        if (!s.flee) thud(I, s, dt, 0.95, 1.5 * S * 0.5);
        if (k < 0.97) smoke(I, s, dt, (s.flee ? 60 : 14 + 60 * smooth(1.2, 1.9, s.gone)) * o.smokeEnd, MANE, 0.022, 0.013, 0.042, 0.5 * S * 0.5);
      },
      death: { dur: 2.3, fade: 0.6 },
    };
  }
  D.enemy.fenreed = wolfking({ scale: 2.0, hurtR: 1.5, turn: 6.5, fade: 1, wave: 0, rim: 0.16, smoke: 9, dark: 1, smokeEnd: 1, lamp: true });
  D.enemy.shadow_fenreed = wolfking({
    scale: 1.42,
    hurtR: 1.05,
    turn: 8,
    fade: 0.7,
    wave: 0.07,
    rim: 0.75,
    smoke: 15,
    dark: 0.55,
    smokeEnd: 0.8,
    palette: { fur: '#0d0b14', dark: '#07060b', pale: '#17122a', eyes: '#d8b0ff', rift: '#a060ff', night: '#5a34b8', claw: '#0a0810', nose: '#050408' },
  });

  // ======== 月兎のシラハ ========
  // 背に浮く三日月の刃を、体の姿勢が決まったあとに動かす
  const mq = new Float32Array(4);
  const mq2 = new Float32Array(4);
  function moonBlade(I, dt) {
    const s = I.hareS;
    if (!s) return;
    const t = I.anim.time;
    s.spin += dt * s.spinV;
    A.util.qeuler(mq, 0, 0, 0, s.spin);
    A.util.qeuler(mq2, 0, 14 * sin(t * 0.8) * (1 - s.edge3), -8 * s.edge3, 0);
    A.util.qmul(mq, 0, mq2, 0, mq, 0);
    B.leaf(I, I.model.id.moon, mq, 0, 0.035 * sin(t * 1.7) + 0.05 * s.edge3, -0.06 * s.edge3 + 0.5 * s.throw3);
  }
  D.enemy.lunahare = {
    model: 'lunahare',
    scale: 1.2,
    height: 1.2,
    hurtR: 0.7,
    foot: 0.5,
    turn: e => (e.hostile ? 14 : 6),
    freeze: false,
    quietWindup: true,
    // 話しかけられる相手のうちは facing が更新されないので、跳ねていく向き・近くの人のほうを向く
    yaw: (e, s) => (e.hostile ? PI / 2 - (e.facing || 0) : s.yaw3 || 0),
    setup(I, e, s) {
      B.attach(I, 'hare');
      s.yaw3 = random() * PI * 2;
      s.spin = 0;
      s.spinV = 14;
      s.edge3 = 0;
      s.throw3 = 0;
      I.hareS = s;
      B.after(I, moonBlade);
    },
    update(I, e, s, dt, t) {
      const a = I.anim;
      senses(I, e, s, dt);
      states(I, e, s);
      if (!e.hostile) {
        const v = hypot(s.vx || 0, s.vz || 0);
        if (v > 0.5) s.yaw3 = atan2(s.vx, s.vz);
        else if (s.d < 5) s.yaw3 = atan2(s.tx - I.pos[0], s.tz - I.pos[2]);
        a.drift = 0;
      }
      a.stalk = damp(a.stalk || 0, e.hostile ? 1 : 0, 5, dt);
      const w = e.state === 'windup' ? 1 : e.state === 'lunge' ? 1.6 : 0;
      s.edge3 = damp(s.edge3, e.hostile ? 0.6 + w * 0.4 : 0, 7, dt);
      s.throw3 = damp(s.throw3, e.state === 'lunge' ? 1 : 0, 16, dt);
      s.spinV = damp(s.spinV, e.state === 'lunge' ? 2600 : e.state === 'windup' ? 1100 : e.hostile ? 150 : 14, 9, dt);
      s.hot = damp(s.hot || 1, 1 + w * 1.6, 9, dt);
      if (I.model.slots.moon !== undefined) pulse(I, 'moon', s.hot * (0.92 + 0.08 * sin(t * 2.1)));
      const g = 0.16 + 0.5 * (s.hot - 1);
      rim(I, 0.5 * g, 0.72 * g, 1.25 * g, 0);
      if (!near(I)) return;
      I.socket('moon', sk);
      const l = fx.lamp(s, 0.75, 1.0, 1.6, 3.6);
      if (l) {
        l.x = sk.p[0];
        l.y = sk.p[1];
        l.z = sk.p[2];
        l.k = 0.5 * s.hot * I.fade;
      }
      const run = min(1, s.speed / 6);
      for (let k = tick(s, 'mt', 2.5 + run * 16 + (s.hot - 1) * 26, dt); k > 0; k--) {
        fx.put(1, sk.p[0] + rnd(-0.22, 0.22), sk.p[1] + rnd(-0.22, 0.22), sk.p[2] + rnd(-0.22, 0.22), rnd(-0.2, 0.2), rnd(-0.1, 0.35), rnd(-0.2, 0.2), rnd(0.015, 0.035), -0.015, rnd(0.5, 1.1), 1.5, 2.1, 3.4, 0.85);
      }
      if (e.state === 'lunge') {
        // 三日月の残光。刃先は速く回りすぎて筋が折れ線になるので、体の通り道に引く
        trail(s, bone(I, 'chest'), 0, 0.13, 0.3, 0.55, 0.8, 1.7, 0.3);
        trail(s, bone(I, 'chest'), 3, 0.028, 0.24, 0.9, 1.15, 2, 0.75);
      } else s.trail = null;
      if (s.edge && e.state === 'recover') dust(I, 8, 0.8, 0.9, 0.22);
    },
    onDeath(I, e, s) {
      s.gone = 0;
      I.anim.drift = I.anim.snap = 0;
      I.anim.play('death', { hold: true, fade: 0.08, dur: 1.0 });
    },
    // 膝を折り、頭を垂れ、下から順に光の粒へほどける
    dying(I, e, s, dt) {
      s.gone += dt;
      const k = smooth(0.8, 2.3, s.gone);
      I.fade *= 1 - k;
      const g = 0.4 + 2.2 * smooth(0.5, 1.6, s.gone);
      rim(I, 0.55 * g, 0.75 * g, 1.2 * g, 0.10 * smooth(0.6, 1.8, s.gone));
      s.spinV = damp(s.spinV, 20, 3, dt);
      if (!near(I) || k > 0.97) return;
      const names = s.names || (s.names = Object.keys(I.model.id));
      for (let j = tick(s, 'lt', 10 + 90 * smooth(0.5, 1.5, s.gone), dt); j > 0; j--) {
        const p = bone(I, names[(random() * names.length) | 0]);
        fx.put(1, p[0] + rnd(-0.12, 0.12), p[1] + rnd(-0.08, 0.16), p[2] + rnd(-0.12, 0.12), rnd(-0.15, 0.15), rnd(0.35, 1.1), rnd(-0.15, 0.15), rnd(0.02, 0.05), -0.015, rnd(0.8, 1.7), 1.7, 2.1, 3, 0.95);
      }
    },
    death: { dur: 2.4, fade: 0.3 },
  };

  // ======== 晶殻蠍 ========
  const SHARD = ['abd', 'abd2', 'tail4', 'body'];
  const scorpion = {
    model: 'crystal_scorpion',
    scale: e => (e.kind === 'pet' ? 0.75 : 1.15),
    height: 1.2,
    hurtR: 0.8,
    foot: 0.75,
    turn: 7,
    quietWindup: true,
    dormant: true,
    freeze: false,
    hover: (e, s) => s.sunk || 0,
    setup(I, e, s) {
      B.scorpion(I);
      s.sleep = !!e.dormant;
      s.sunk = s.sleep ? -0.24 : 0;
      s.hot = 1;
      if (s.sleep) I.anim.play('dormant', { hold: true, fade: 0 });
    },
    update(I, e, s, dt, t) {
      const a = I.anim;
      const pet = e.kind === 'pet';
      senses(I, e, s, dt);
      if (s.sleep) {
        // 眠っている間は水晶の群れにしか見えない。ゆっくり瞬く
        pulse(I, 'crystal', 0.9 + 0.12 * sin(t * 1.1 + e.x));
        pulse(I, 'eyes', 0.04);
        // 殻も水晶の色に曇らせて、ただの晶洞に見せる
        I.over[0] = 0.2;
        I.over[1] = 0.42;
        I.over[2] = 0.55;
        I.over[3] = 0.5;
        if (e.dormant) return;
        s.sleep = false;
        s.st = e.state;
        a.play('awaken', { dur: 0.75, fade: 0 });
        s.hot = 3.2;
        s.rise = 0.75;
        dust(I, 12, 1.0, 1.3, 0.3);
        if (near(I)) {
          for (let i = 0; i < 16; i++) {
            const p = bone(I, SHARD[i & 3]);
            fx.put(2, p[0], p[1] + 0.1, p[2], rnd(-2, 2), rnd(1.2, 3.6), rnd(-2, 2), 0.022, 0, rnd(0.4, 0.8), 1.4, 2.6, 4, 0.9);
          }
        }
      }
      s.sunk = damp(s.sunk, 0, 7, dt);
      if (s.sunk > -0.004) s.sunk = 0;
      s.rise = max(0, (s.rise || 0) - dt);
      I.over[3] = max(0, I.over[3] - dt * 1.4);
      if (pet) petStates(I, e, s, dt, PET_STING);
      else if (s.rise <= 0 || e.state !== 'chase') states(I, e, s);
      if (s.struck && G.player) a.hit(atan2(G.player.x - e.x, G.player.y - e.y), s.struck);
      a.alertTo = !pet && e.aggro && s.d < 7 ? 1 : 0;
      if (s.bit && !a.act) a.play('bite', { dur: 0.45 });
      const hot = e.state === 'windup' ? 2.2 : e.state === 'lunge' ? 2.6 : 1;
      s.hot = damp(s.hot, hot, 6, dt);
      warn(I, e, s, dt);
      pulse(I, 'crystal', s.hot * (0.95 + 0.07 * sin(t * 2.2 + e.x)));
      pulse(I, 'eyes', 0.8 + 0.4 * s.hot);
      if (!near(I)) return;
      // 毒針に光が集まる
      if (e.state === 'windup' || e.state === 'lunge') {
        I.socket('sting', sk);
        for (let k = tick(s, 'st', 40, dt); k > 0; k--) fx.put(1, sk.p[0] + rnd(-0.03, 0.03), sk.p[1] + rnd(-0.03, 0.03), sk.p[2] + rnd(-0.03, 0.03), rnd(-0.2, 0.2), rnd(-0.1, 0.3), rnd(-0.2, 0.2), 0.05, -0.08, 0.3, 0.8, 2, 3.2, 0.8);
      }
      if (s.edge && e.state === 'recover') dust(I, 8, 0.8, 1, 0.24);
    },
    onDeath(I, e, s) {
      s.gone = 0;
      s.fallT = 0;
      I.anim.stun = 0;
      I.anim.play('death', { hold: true, fade: 0.05, dur: 1.0 });
    },
    dying(I, e, s, dt) {
      s.gone += dt;
      pulse(I, 'crystal', max(0.25, 1.6 - s.gone));
      pulse(I, 'eyes', max(0.02, 0.8 - s.gone));
      thud(I, s, dt, 0.7, 0.9);
    },
    death: { dur: 1.7, fade: 0.6 },
  };
  D.enemy.crystal_scorpion = scorpion;

  // ======== 機馬キリュウ ========
  const HOOVES = ['pawL', 'pawR', 'toeL', 'toeR'];
  const TRUNK = ['spine', 'hips', 'chest'];
  // 肩のミサイル筒: 発射の前に開く
  function pods(I) {
    const s = I.horseS;
    if (!s) return;
    const k = s.open || 0;
    const id = I.model.id;
    A.util.qeuler(mq, 0, 0, -34 * k - 10 * (s.kick || 0), 0);
    B.leaf(I, id.podL, mq, 0.05 * k, 0.09 * k, 0);
    B.leaf(I, id.podR, mq, -0.05 * k, 0.09 * k, 0);
  }
  const horse = {
    model: 'mech_horse',
    scale: e => (e.kind === 'pet' ? 0.72 : 1.05),
    height: 2.4,
    hurtR: 1.2,
    foot: 1.05,
    turn: 5.5,
    freeze: false,
    setup(I, e, s) {
      B.attach(I, 'horse');
      I.horseS = s;
      s.hot = 1;
      s.hoof = 0;
      s.open = 0;
      s.kick = 0;
      s.aim = 0;
      s.mc = e.missileCd;
      s.lc = e.laserCd;
      B.after(I, pods);
    },
    update(I, e, s, dt, t) {
      const a = I.anim;
      const pet = e.kind === 'pet';
      senses(I, e, s, dt);
      if (pet) petStates(I, e, s, dt, PET_HORSE);
      else {
        states(I, e, s);
        // 初めて主人公を見つけた時は棒立ちで威嚇
        if (e.aggro && !s.angry) {
          s.angry = true;
          if (s.speed < 2) a.play('rear', { dur: 1.1 });
        }
        // ミサイル: missileCd が 0 になると撃ち、入れ直される
        const mc = e.missileCd === undefined ? 9 : e.missileCd;
        const fire = s.mc !== undefined && mc > s.mc + 0.8;
        s.mc = mc;
        if (fire) s.hold = 0.35;
        s.hold = max(0, (s.hold || 0) - dt);
        s.open = damp(s.open, mc < 0.7 || s.hold > 0 ? 1 : 0, mc < 0.7 ? 9 : 5, dt);
        s.kick = max(0, s.kick - dt * 5);
        if (fire) {
          s.kick = 1;
          if (near(I)) {
            for (let i = 0; i < 14; i++) {
              I.socket(i & 1 ? 'podL' : 'podR', sk);
              fx.put(i < 8 ? 3 : 2, sk.p[0], sk.p[1] + 0.1, sk.p[2], rnd(-1.6, 1.6), rnd(0.6, 2.6), rnd(-1.6, 1.6), i < 8 ? 0.22 : 0.018, i < 8 ? 0.5 : 0, rnd(0.35, 0.8), i < 8 ? 0.8 : 5, i < 8 ? 0.8 : 2.4, i < 8 ? 0.85 : 0.5, i < 8 ? 0.45 : 1);
            }
          }
        }
        // 角からの光線: 首を下げて主人公に狙いをつけ、角に光を集める
        const lc = e.laserCd === undefined ? 9 : e.laserCd;
        const zap = s.lc !== undefined && lc > s.lc + 0.8;
        s.lc = lc;
        if (zap) s.recoil = 0.3;
        s.recoil = max(0, (s.recoil || 0) - dt);
        s.aim = damp(s.aim, lc < 0.9 || s.recoil > 0 ? 1 : 0, 8, dt);
        a.aim = s.aim;
        a.aimYaw = (wrap(atan2(s.tx - I.pos[0], s.tz - I.pos[2]) - I.yaw) * 180) / PI;
        if (near(I) && s.aim > 0.15) {
          I.socket('horn', sk);
          const c = clamp(1 - lc / 0.9, 0, 1);
          for (let k = tick(s, 'hn', 60, dt); k > 0; k--) fx.put(1, sk.p[0], sk.p[1], sk.p[2], rnd(-0.1, 0.1), rnd(-0.1, 0.1), rnd(-0.1, 0.1), 0.05 + 0.10 * c, 0, 0.1, 3.4, 0.5, 0.9, 0.5);
          if (zap) for (let i = 0; i < 12; i++) fx.put(2, sk.p[0], sk.p[1], sk.p[2], rnd(-3, 3), rnd(-1, 3), rnd(-3, 3), 0.011, 0, rnd(0.2, 0.45), 6, 1, 1.6, 1);
        }
      }
      // 動力の脈: 走るほど速く明るく、傷つくとちらつく
      const hurt = s.hpFrac < 0.4 ? (sin(t * 37) * sin(t * 23.1) > 0.25 ? 0.45 : 1) : 1;
      s.hot = damp(s.hot, 1 + s.aim * 1.1 + s.open * 0.7, 7, dt);
      pulse(I, 'energy', s.hot * hurt * (0.9 + 0.16 * sin(t * (2 + s.speed * 0.9))));
      if (!near(I)) return;
      const l = fx.lamp(s, 0.35, 1.25, 1.35, 4.5);
      if (l) {
        const p = bone(I, 'chest');
        l.x = p[0];
        l.y = p[1];
        l.z = p[2];
        l.k = 0.6 * s.hot * hurt * I.fade;
      }
      if (s.speed > 3) {
        // ひづめの土けむりと火花、背の排気
        for (let k = tick(s, 'du', s.speed * 2.4, dt); k > 0; k--) {
          const p = bone(I, HOOVES[(random() * 4) | 0]);
          if (p[1] - I.pos[1] < 0.24) {
            fx.put(3, p[0], I.pos[1] + 0.06, p[2], rnd(-0.6, 0.6) + s.vx * 0.12, rnd(0.3, 1), rnd(-0.6, 0.6) + s.vz * 0.12, 0.17, 0.6, rnd(0.4, 0.8), 0.5, 0.43, 0.33, 0.32);
            if (random() < 0.35) fx.put(2, p[0], I.pos[1] + 0.05, p[2], rnd(-1, 1) - s.vx * 0.15, rnd(0.5, 1.8), rnd(-1, 1) - s.vz * 0.15, 0.014, 0, 0.3, 4, 2.6, 1, 0.9);
          }
        }
      }
      if (s.speed > 3 || s.hpFrac < 0.4) {
        for (let k = tick(s, 'ex', 5 + (s.hpFrac < 0.4 ? 9 : 0), dt); k > 0; k--) {
          I.socket('back', sk);
          const q = s.hpFrac < 0.4 ? 0.12 : 0.75;
          fx.put(s.hpFrac < 0.4 ? 0 : 3, sk.p[0] + rnd(-0.1, 0.1), sk.p[1], sk.p[2], rnd(-0.2, 0.2), rnd(0.5, 1.1), rnd(-0.2, 0.2), 0.13, 0.4, rnd(0.5, 0.9), q, q, q * 1.05, 0.3);
        }
      }
    },
    onDeath(I, e, s) {
      s.open = 0;
      I.anim.aim = 0;
      fallen(I, e, s, { dur: 1.55 });
    },
    dying(I, e, s, dt, t) {
      s.gone += dt;
      s.kick = 0;
      const k = max(0, 1 - s.gone / 1.9);
      pulse(I, 'energy', k * (sin(t * 31) * sin(t * 17) > 0 ? 1.4 : 0.3));
      pulse(I, 'eyes', k);
      thud(I, s, dt, 1.15, 1.5);
      if (!near(I)) return;
      for (let j = tick(s, 'sp', s.gone < 2 ? 34 : 6, dt); j > 0; j--) {
        const p = bone(I, TRUNK[(random() * 3) | 0]);
        fx.put(2, p[0], p[1], p[2], rnd(-2, 2), rnd(0.4, 2.8), rnd(-2, 2), 0.016, 0, rnd(0.25, 0.55), 1.6, 4, 4.4, 1);
      }
      smoke(I, s, dt, 10, TRUNK, 0.07, 0.07, 0.075, 0.42);
    },
    death: { dur: 2.6, fade: 0.8 },
  };
  D.enemy.mech_horse = horse;

  // ======== 仲間(pet) ========
  // 種類ごとに同じ見た目を小さくして使う。知らない種類は、先に登録された人へ渡す
  const mine = { packhound: 1, ember_hound: 1, shadow_fenreed: 1, crystal_scorpion: 1, mech_horse: 1 };
  const before = D.pet;
  D.pet = e => (mine[e.defId] ? D.enemy[e.defId] : typeof before === 'function' ? before(e) : before || null);
})();
