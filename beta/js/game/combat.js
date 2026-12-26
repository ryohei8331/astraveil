'use strict';
// 戦闘計算: 仕様書準拠のダメージ式
//  - クリ率: 5% + LUC*0.2% (+背面: 10% + DEX*0.4%)
//  - クリ倍率: 1.5 + DEX*1%
//  - 敵防御: dmg * 100/(100+def)
//  - プレイヤー被弾: 防具軽減 + VITが低いと「透過ダメージ」(防具を素通りする内部衝撃)
G.Combat = (() => {
  const playerAtk = () => {
    const p = G.player;
    const w = p.equipment.weapon ? G.DATA.items[p.equipment.weapon] : null;
    const base = w ? w.atk : 4; // 素手=4
    const wtype = w ? w.wtype : 'fist';
    const prof = p.proficiency[wtype] || 0;
    // 習熟 0→100 で 0.7倍→1.15倍(TECは習熟の伸びに効く: player側)
    const profMul = 0.7 + 0.45 * (prof / 100);
    return { base, wtype, profMul, weapon: w };
  };

  // 振りの速さ: 双刃と拳は手数で押す。STRの足りない重い武器は振り遅れる(レベルでも慣れる)
  const SWING = { dual: 0.72, fist: 0.8 };
  const BIG = { swing: 1.35, dmg: 1.35 }; // 大剣: 一振りは遅いが、そのぶん一撃が重い。小さい敵は毎回足が止まる
  const tooHeavy = w => !!(w && w.reqSTR && G.player.stats.STR + G.player.level - 1 < w.reqSTR);
  const swingMul = w => (w && w.big ? BIG.swing : SWING[w ? w.wtype : 'fist'] || 1) * (tooHeavy(w) ? 1.25 : 1);

  // 押しのける力: 大剣は重く、双刃は軽い
  const PUSH = { great: 1.35, spear: 1.05, sword: 1, fist: 0.95, dual: 0.75 };

  // プレイヤー → 敵
  // 守られている主・空にいる竜を斬った時: 黙って素通りさせず、通らないことと、そのわけを知らせる
  const blocked = e => {
    if (e.burrowed || G.world.animT - (e._noT === undefined ? -9 : e._noT) < 0.45 && G.world.animT >= e._noT) return;
    e._noT = G.world.animT;
    const arms = (e.tents || []).filter(x => !x.dead).length;
    G.fx.float(e.x, e.y - 30, e.flying ? '届かない' : '効かない', { color: '#b9c4d6', size: 15 });
    if (e.flying) return;
    G.fx.ring(e.x, e.y, '#b9c4d6', 30, 0.22);
    G.audio.sfx('step');
    if (arms && !e._armHint) { e._armHint = true; G.ui.toast('触手が本体を守っている——先に、まわりの触手を断て'); }
  };
  const playerHit = (e, opt = {}) => {
    const p = G.player;
    if (e.dead) return 0;
    if (e.untargetable) { blocked(e); return 0; }
    const s = p.stats;
    const { base, wtype, profMul, weapon } = playerAtk();
    const big = !!(weapon && weapon.big);

    // 物理無効(執念の樹霊など)
    if (e.def.physImmune && !opt.magic) {
      G.fx.float(e.x, e.y - 24, '無効', { color: '#9aa3b2', size: 14 });
      G.fx.ring(e.x, e.y, '#9aa3b2', 26, 0.25);
      if (!e._physHint) { e._physHint = true; G.ui.toast('物理攻撃が通らない…魔法なら?'); }
      return 0;
    }

    let dmg;
    if (opt.useLUC || (p.hasBuff('shirogane') && !opt.magic)) {
      // 銀の御手: 参照ステータスをLUCに置換。分散が非常に大きい
      dmg = base * (1 + s.LUC * 0.035) * G.U.rnd(0.3, 2.2);
    } else if (opt.magic) {
      dmg = opt.raw;
    } else {
      dmg = base * (1 + s.STR * 0.022) * profMul;
    }
    dmg *= (opt.mult || 1);
    if (big && !opt.magic) dmg *= BIG.dmg;

    // 点穿: 同一対象への連続ヒットで累積ボーナス
    if (!opt.magic && G.Skills.equippedPassive('tensen')) {
      if (p.tensen.target === e) p.tensen.stacks = Math.min(8, p.tensen.stacks + 1);
      else p.tensen = { target: e, stacks: 0 };
      dmg *= 1 + p.tensen.stacks * 0.12;
      if (p.tensen.stacks >= 3) G.fx.float(e.x, e.y - 36, `点穿×${p.tensen.stacks}`, { color: '#ffb86b', size: 11 });
    }
    // 血装駆動
    if (p.hasBuff('bloodgear') && !opt.magic) dmg *= 1.4;
    // 修羅衆: 業を力に
    if (G.Social && G.Social.clan === '修羅衆' && p.curse.level > 0) dmg *= 1.15;
    // 固有スキル(生成)の乗算群
    const painB = p.buffs.find(b => b.id === 'gen_pain');
    if (painB) dmg *= painB.painMul;
    const ctrB = p.buffs.find(b => b.id === 'gencounter');
    if (ctrB && !opt.magic) {
      dmg *= 1 + ctrB.m / 100;
      p.buffs.splice(p.buffs.indexOf(ctrB), 1);
      G.fx.float(e.x, e.y - 48, '返し技!', { color: '#c9a0ff', size: 13 });
    }
    for (const hid of new Set(p.hotbar)) { // 同じスキルを複数枠に入れても1回だけ
      const sk = hid && G.DATA.skills[hid];
      if (!sk || !sk.unique) continue;
      if (sk.gen === 'hunger' && p.hunger <= 25 && !opt.magic) dmg *= 1 + sk.params.m1 / 100;
      if (sk.slayerOf === e.defId) dmg *= 1 + sk.m1 / 100;
    }

    // クリティカル(朧の多段はopt.critLockで初撃の判定を流用)
    let crit = false;
    if (opt.critLock !== undefined) crit = opt.critLock;
    else {
      const behind = Math.abs(G.U.angDiff(e.facing || 0, G.U.angTo(e.x, e.y, p.x, p.y))) > Math.PI * 0.6;
      const cp = 0.05 + s.LUC * 0.002 + (behind ? 0.10 + s.DEX * 0.004 : 0);
      crit = G.U.chance(cp);
    }
    if (crit) dmg *= 1.5 + s.DEX * 0.01;
    if (G.Growth && !opt.magic) { G.Growth.note('melee_hits'); if (crit) G.Growth.note('crits'); }

    // 敵防御・耐性
    dmg *= 100 / (100 + (e.def.def || 0));
    if (e.vulnerable) dmg *= e.vulnerable;      // 統率崩壊(頭数狩り)の動揺
    if (e.downT > 0) dmg *= 1.2;                // 崩れた主は隙だらけ(boss.js)
    if (e.guarded) dmg *= 0.5;                  // 分身が生きている間の骸のバリア
    if (opt.element) {
      if ((e.def.weak || []).includes(opt.element)) { dmg *= 1.6; G.fx.float(e.x, e.y - 38, '弱点!', { color: '#ffd75e', size: 12 }); }
      if ((e.def.resist || []).includes(opt.element)) dmg *= 0.5;
    }
    // リズム戦闘(詠奏のカンタービレ): 拍に乗った攻撃は1.5倍
    if (G.BeatInfo && G.BeatInfo.active && !opt.magic) {
      const ph = G.BeatInfo.phase;
      if (ph < 0.14 || ph > 0.86) {
        dmg *= 1.5;
        G.fx.float(e.x, e.y - 50, '♪ JUST!', { color: '#c9a0ff', size: 14 });
        G.audio.sfx('crit');
      }
    }
    dmg = Math.max(1, Math.round(dmg * G.U.rnd(0.92, 1.08)));

    e.hp -= dmg;
    e.aggro = true; e.target = p;
    if (e.onHit) e.onHit(opt);
    G.fx.float(e.x, e.y - 26, dmg, {
      color: crit ? '#ffd75e' : (opt.magic ? '#8fd0ff' : '#fff'),
      size: crit ? 21 : 15,
    });
    G.fx.burst(e.x, e.y - 8, crit ? '#ffd75e' : '#ff6b6b', crit ? 12 : 6, 110);
    G.audio.sfx(crit ? 'crit' : 'hit');
    if (crit) { G.fx.hitstop(0.07); G.fx.shake(3); G.fx.flash('#fff3d0', 0.07); }
    // ノックバック
    if (!e.def.noKnockback && !opt.magic) {
      const a = G.U.angTo(p.x, p.y, e.x, e.y);
      const fin = p.attackStep === 3, heavy = e.r >= 12 || G.Enemy.big(e);
      const k = 140 * (big ? PUSH.great : PUSH[wtype] || 1) * (fin ? 1.6 : wtype === 'fist' || wtype === 'dual' ? 0.6 : 0.8) * (heavy ? 0.5 : 1);
      e.kbx = Math.cos(a) * k; e.kby = Math.sin(a) * k;
      // ひるみ: 小さい敵は一撃ごとに足が止まる。3段目は、振りかぶった相手まで崩す。大きい敵は軽い攻撃ではひるまない
      if (!G.Enemy.big(e)) {
        e.flinchT = Math.max(e.flinchT || 0, fin ? (heavy ? 0.16 : 0.34) : heavy ? (big ? 0.12 : 0) : big ? 0.24 : 0.13);
        if (fin && !heavy && (e.state === 'windup' || e.state === 'lunge')) { e.state = 'recover'; e.stateT = 0.45; }
      }
    }
    // 攻撃音 → 晶殻蠍などの振動感知
    G.world.notifyNoise(e.x, e.y, 150);
    if (e.hp <= 0 && !e.dead) e.die();
    return dmg;
  };

  // 見切り。ごほうび: まわりがゆっくりになり、使ったスタミナが戻る。すぐ反撃できる
  const perfect = (p, foe) => {
    if (p.sawDodge === p.dodgeCount) return; // 1回の回避で1度だけ
    p.sawDodge = p.dodgeCount;
    G.fx.float(p.x, p.y - 34, '見切り!', { color: '#8ff5e0', size: 20 });
    if (G.Growth) G.Growth.note('perfect_dodges');
    const csk = p.hotbar.map(id => id && G.DATA.skills[id]).find(sk => sk && sk.gen === 'counter');
    if (csk) p.addBuff('gencounter', 2, { m: csk.params.m1 });
    p.focusT = FOCUS;
    p.counter = foe || null; // この間に攻撃を押すと、かわした相手へ一気に踏みこむ(Player.tryAttack)
    p.stm = Math.min(p.stmMax, p.stm + 13);
  };
  // 回避を始めた瞬間に、当たる寸前の攻撃があったか。体が重ならなくても、引きつけてかわせば見切りにする
  const narrow = p => {
    for (const e of G.world.entities) {
      if (e.dead) continue;
      const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
      if (e.kind === 'enemy') {
        if (d > 95 || !((e.state === 'lunge' && !e.lungeHit) || (e.state === 'windup' && e.stateT < 0.1))) continue;
        if (Math.abs(G.U.angDiff(e.lungeDir || 0, Math.atan2(dy, dx))) < 0.5) return e;
      } else if (e.kind === 'eproj' && d < 58) {
        const v = Math.hypot(e.vx, e.vy) || 1;
        if ((dx * e.vx + dy * e.vy) / (v * (d || 1)) > 0.86) return e;
      }
    }
    return null;
  };

  // 敵 → プレイヤー。体に届いたら true(かわされた・無敵なら false)
  const hitPlayer = (raw, opt = {}) => {
    const p = G.player;
    if (p.dead || G.game.mode !== 'play') return false;
    // 地形ダメージ(pure)は回避無敵・ステルスを貫通する
    if ((p.invulnT > 0 || p.stealthT > 0) && !opt.pure) {
      // 回避無敵中に攻撃を受け流した = 見切り(完全回避)
      if (p.invulnT > 0 && p.dodgeT > 0) {
        perfect(p, opt.by);
      }
      return false;
    }
    if (p.airborne && !opt.pure) { // 天狗跳び中は無敵(仕様)。尾薙ぎや急降下も跳び越えられる
      G.fx.float(p.x, p.y - 30, '回避', { color: '#7ee0a3', size: 12 });
      return false;
    }
    const s = p.stats;
    const armor = p.armorTotal();
    const cut = 100 / (100 + armor * 3);
    // 透過ダメージ: 防具が止めた分の一部が体に届く。VITが高いほど減り、40でなくなる
    const through = (1 - cut) * Math.max(0, 0.5 - s.VIT * 0.0125);
    let dmg = raw * (cut + through);
    const penetrated = !opt.pure && through >= 0.1; // 無視できない量のときだけ知らせる
    if (opt.pure) dmg = raw; // 地形ダメージ等は軽減不可
    dmg = Math.max(1, Math.round(dmg * G.U.rnd(0.9, 1.1)));

    p.hp -= dmg;
    if (G.Growth) G.Growth.note('dmg_taken', dmg);
    p.tensen = { target: null, stacks: 0 }; // 被弾で点穿リセット
    p.invulnT = Math.max(p.invulnT, 0.5);
    p.hurtT = 0.25;
    G.fx.float(p.x, p.y - 30, dmg, { color: penetrated ? '#c9a0ff' : '#ff6b6b', size: 17 });
    if (penetrated) G.fx.float(p.x, p.y - 46, '透過!', { color: '#c9a0ff', size: 11 });
    G.fx.burst(p.x, p.y - 8, '#ff6b6b', 8, 120);
    G.fx.shake(5); G.audio.sfx('hurt');
    if (opt.status) p.applyStatus(opt.status);
    if (p.hp <= 0) { p.hp = 0; G.game.onPlayerDeath(opt.label || opt.from || '???'); }
    else if (p.hp / p.hpMax < 0.2) G.ui.sosHint();
    return true;
  };

  // 見切りのあと、世界の流れがどれだけ遅いか(1=ふつう)。主人公だけはふだんの速さで動ける
  const FOCUS = 0.7;
  const worldRate = () => {
    const p = G.player, f = p ? p.focusT || 0 : 0;
    if (!(f > 0) || p.dead) return 1;
    return f < 0.2 ? 1 - 0.75 * (f / 0.2) : 0.25;
  };

  return { playerHit, hitPlayer, playerAtk, tooHeavy, swingMul, worldRate, perfect, narrow, FOCUS };
})();
