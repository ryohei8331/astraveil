'use strict';
// スキル: 物理演算の一時書き換え(仕様書4章)。アクティブ+パッシブ
G.Skills = (() => {
  const D = G.DATA.skills;
  const def = (id, o) => { D[id] = { id, ...o }; };

  def('tengu', {
    name: '天狗跳び', icon: '🪶', type: 'active', cost: { stm: 15 }, cd: 4,
    desc: '高く跳び、水や奈落を飛び越える。空中では攻撃が当たらない。',
    use(p) {
      const ax = G.input.axis();
      p.jumpDir = (ax.x || ax.y) ? Math.atan2(ax.y, ax.x) : p.facing;
      p.jumpT = 0.55; p.airborne = true;
      if (G.Growth) G.Growth.note('jumps');
      G.audio.sfx('dodge'); G.fx.burst(p.x, p.y + 6, '#cfe8ff', 6, 80);
      return true;
    },
  });
  def('oboro', {
    name: '三連閃・朧', icon: '🌀', type: 'active', cost: { stm: 22 }, cd: 12,
    desc: '6秒間、武器の攻撃が3回ずつ当たる。一撃目が会心なら、残りも会心になる。',
    use(p) { p.addBuff('oboro', 6); G.fx.ring(p.x, p.y, '#8fd0ff', 40, 0.4); return true; },
  });
  def('tensen', {
    name: '点穿', icon: '🎯', type: 'passive',
    desc: '枠に入れておくと、同じ敵に続けて当てるたび威力+12%(8回まで)。攻撃を受けるか、相手を変えると元に戻る。',
  });
  def('inertia', {
    name: '慣性駆動', icon: '🛞', type: 'passive',
    desc: '枠に入れておくと、回避が長い滑走になる。滑りながら曲がれるが、急に曲がると転ぶ。',
  });
  def('setsuna', {
    name: '刹那の瞳', icon: '👁', type: 'active', cost: { mp: 20, stm: 10 }, cd: 30,
    desc: 'まわりの時間が遅くなり、自分だけほぼいつもの速さで動ける。',
    use(p) {
      G.game.timeScale = 0.35;
      p.addBuff('setsuna', 2.5 + p.stats.TEC * 0.03);
      G.audio.sfx('warp'); G.fx.ring(p.x, p.y, '#a0dcff', 90, 0.7);
      return true;
    },
  });
  def('shirogane', {
    name: '銀の御手', icon: '🤍', type: 'active', cost: { stm: 10 }, cd: 15,
    desc: '8秒間、筋力の代わりに幸運で殴る。幸運が高いほど強い。結果は運次第。',
    use(p) { p.addBuff('shirogane', 8); G.fx.ring(p.x, p.y, '#e8e8ff', 36, 0.4); return true; },
  });
  def('kabegake', {
    name: '壁駆け', icon: '🧗', type: 'passive',
    desc: '枠に入れておくと、茶色の崖を駆け登れる。登るあいだスタミナが減る。',
  });
  def('airrise', {
    name: '空蹴り', icon: '🦶', type: 'passive',
    desc: '枠に入れておくと、落ちる途中で空を蹴り、落ちた時の痛みが減る。',
  });
  def('bloodgear', {
    name: '血装駆動', icon: '🩸', type: 'active', cost: { hpPct: 15 }, cd: 25,
    desc: 'いまの体力の15%と引きかえに、10秒間、筋力+50%、敏捷+30%、攻撃1.4倍。',
    use(p) {
      p.addBuff('bloodgear', 10);
      G.fx.burst(p.x, p.y - 8, '#ff4a4a', 16, 140); G.audio.sfx('roar');
      return true;
    },
  });
  def('utsushimi', {
    name: '写し身', icon: '👥', type: 'active', cost: { mp: 15 }, cd: 20,
    desc: '敵が狙う幻を残し、自分は3秒間見えなくなる。',
    use(p) {
      const decoy = {
        kind: 'decoy', x: p.x, y: p.y, r: 10, t: 0, dead: false, hp: 1,
        update(dt) { this.t += dt; if (this.t > 4) this.dead = true; },
        draw(ctx, cam) {
          const px = this.x - cam.x, py = this.y - cam.y;
          ctx.save(); ctx.globalAlpha = 0.55 + 0.2 * Math.sin(this.t * 6);
          ctx.fillStyle = '#3b6ea5'; ctx.beginPath(); ctx.arc(px, py - 4, 8, 0, 7); ctx.fill();
          ctx.fillStyle = '#f2cfa5'; ctx.beginPath(); ctx.arc(px, py - 14, 6.5, 0, 7); ctx.fill();
          ctx.strokeStyle = 'rgba(160,220,255,.6)'; ctx.beginPath(); ctx.arc(px, py - 8, 14, 0, 7); ctx.stroke();
          ctx.restore();
        },
      };
      G.world.add(decoy);
      // ヘイト譲渡: 現在プレイヤーを狙う敵をすべて幻影へ
      for (const e of G.world.enemies()) if (e.target === p) e.target = decoy;
      p.stealthT = 3;
      G.audio.sfx('warp'); G.fx.burst(p.x, p.y - 8, '#cfe8ff', 10, 90);
      return true;
    },
  });
  def('antigrav', {
    name: '反重力歩法', icon: '🌊', type: 'active', cost: { mp: 12 }, cd: 18,
    desc: '8秒間、水の上を歩ける。攻撃を受けても吹き飛ばない。',
    use(p) { p.addBuff('antigrav', 8); G.fx.ring(p.x, p.y + 6, '#c9a0ff', 30, 0.5); return true; },
  });

  // 覚えたのに、どの枠にも入れていない技があるか
  const spare = p => p.skillsKnown.some(id => D[id] && !p.hotbar.includes(id));
  // 画面のボタンに出す枠の番号。押して使う技だけを並べ、空きの枠は入れられる技がある時に1つだけ添える
  const shown = () => {
    const p = G.player, out = [];
    if (!p) return out;
    for (let i = 0; i < 4; i++) { const sk = D[p.hotbar[i]]; if (sk && sk.type !== 'passive') out.push(i); }
    const free = [0, 1, 2, 3].find(i => !D[p.hotbar[i]]);
    if (free !== undefined && spare(p)) out.push(free);
    return out;
  };
  const passives = () => (G.player ? G.player.hotbar.filter(id => D[id] && D[id].type === 'passive') : []);

  const use = (p, slot) => {
    const id = p.hotbar[slot];
    if (!id) { // 空きの枠: 入れられる技があれば、選ぶ頁を開く
      if (spare(p)) G.menus.openTab('skills');
      return;
    }
    const sk = D[id];
    if (!sk) return;
    if (sk.type === 'passive') { G.ui.toast(`「${sk.name}」は、枠に入れておくだけで効いている`); return; }
    if (p.cooldowns[id] > 0) { G.fx.float(p.x, p.y - 34, 'クールダウン中', { color: '#9aa3b2', size: 11 }); return; }
    const c = { ...sk.cost };
    if (p.hasBuff('gen_sprint')) c.stm = 0; // 固有: 韋駄天系の最中は消費なし
    const hpCost = c.hpPct ? Math.max(1, Math.round(p.hp * c.hpPct / 100)) : 0; // 「現在HPの○%」
    if (c.stm && p.stm < c.stm) { G.fx.float(p.x, p.y - 34, 'スタミナが足りない', { color: '#9aa3b2', size: 11 }); return; }
    if (c.mp && p.mp < c.mp) { G.fx.float(p.x, p.y - 34, '魔力が足りない', { color: '#9aa3b2', size: 11 }); return; }
    if (hpCost && p.hp <= hpCost) { G.fx.float(p.x, p.y - 34, '体力が足りない', { color: '#ff6b6b', size: 11 }); return; }
    if (sk.use(p)) {
      if (G.ui.tutorNote) G.ui.tutorNote('skill');
      if (c.stm) { p.stm -= c.stm; p.stmDelay = 0.6; }
      if (c.mp) p.mp -= c.mp;
      if (hpCost) p.hp -= hpCost;
      p.cooldowns[id] = sk.cd || 1;
      G.fx.float(p.x, p.y - 40, sk.name, { color: '#8fd0ff', size: 12 });
    }
  };

  const equippedPassive = id => G.player && G.player.hotbar.includes(id);

  const learn = id => {
    const p = G.player;
    if (p.skillsKnown.includes(id)) { G.ui.toast('習得済みのスキルだ'); return false; }
    if (p.skillsKnown.length >= p.maxSkills) {
      G.ui.toast(`これ以上覚えられない(上限${p.maxSkills}: 技量を上げれば増える)`);
      return false;
    }
    p.skillsKnown.push(id);
    const empty = p.hotbar.indexOf(null);
    if (empty >= 0) p.hotbar[empty] = id;
    G.audio.sfx('quest');
    G.ui.notice({ eyebrow: 'スキル習得', title: D[id].name, sub: D[id].type === 'passive' ? '身につけているだけで効く技' : empty >= 0 ? '画面の下の丸いボタンで使える' : 'メニューの「スキル」で枠に入れると使える' });
    return true;
  };

  return { defs: D, use, equippedPassive, learn, shown, passives };
})();
