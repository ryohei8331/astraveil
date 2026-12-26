'use strict';
// アイテム: 所持・使用・装備(STR装備制限、呪印スロット封印対応)
G.Items = (() => {
  const give = (id, qty = 1) => {
    const p = G.player, it = G.DATA.items[id];
    if (!it) { console.error('item not found:', id); return; }
    p.inventory[id] = (p.inventory[id] || 0) + qty;
    G.ui.gain(id, qty);
    G.audio.sfx('coin');
    G.quests.fire('item', { id, qty });
  };
  const remove = (id, qty = 1) => {
    const p = G.player;
    if (!p.inventory[id]) return false;
    p.inventory[id] -= qty;
    if (p.inventory[id] <= 0) delete p.inventory[id];
    return true;
  };
  const count = id => (G.player.inventory[id] || 0);

  const use = id => {
    const p = G.player, it = G.DATA.items[id];
    if (!it || !count(id)) return false;
    if (it.type === 'food') {
      remove(id);
      p.hunger = Math.min(100, p.hunger + (it.hunger || 20));
      if (it.hp) p.hp = Math.min(p.hpMax, p.hp + it.hp);
      if (it.mp) p.mp = Math.min(p.mpMax, p.mp + it.mp);
      G.audio.sfx('eat');
      p.act = 'eat'; // 3Dの体に仕草をさせる合図(js/gfx/actors_player.js が受け取って消す)
      if (G.Growth) G.Growth.note('eats');
      G.ui.toast(`${it.name}を食べた(満腹度+${it.hunger || 20})`);
      return true;
    }
    if (it.type === 'potion') {
      // 何も変わらないときは使わない(飲んで消えるだけ、を防ぐ)
      if (!(it.hp && p.hp < p.hpMax) && !(it.mp && p.mp < p.mpMax) && !(it.cure && p.statusEf[it.cure])) {
        G.ui.toast(`いまは${it.name}を使う必要がない`); return false;
      }
      const cured = it.cure && p.statusEf[it.cure];
      remove(id);
      if (it.hp) { p.hp = Math.min(p.hpMax, p.hp + it.hp); G.fx.float(p.x, p.y - 30, `+${it.hp}`, { color: '#7ee0a3', size: 15 }); }
      if (it.mp) { p.mp = Math.min(p.mpMax, p.mp + it.mp); G.fx.float(p.x, p.y - 44, `+${it.mp}MP`, { color: '#8fd0ff', size: 13 }); }
      if (cured) { delete p.statusEf[it.cure]; G.ui.toast('状態異常が治った'); }
      G.audio.sfx('heal');
      p.act = 'drink';
      return true;
    }
    if (it.type === 'scroll') {
      if (G.Skills.learn(it.skillId)) { remove(id); return true; }
      return false;
    }
    if (it.type === 'tome') {
      if (p.elements.includes(it.element)) { G.ui.toast('この属性はもう習得している'); return false; }
      remove(id);
      p.elements.push(it.element);
      p.element = it.element;
      const el = G.Magic.ELEMENTS[it.element];
      G.ui.banner(`魔力適性を開眼: ${el.name}属性`);
      G.audio.sfx('quest');
      return true;
    }
    if (it.type === 'weapon' || it.type === 'armor' || it.type === 'acc') return equip(id);
    G.ui.toast('ここでは使えない');
    return false;
  };

  // 戦いの最中に、メニューを開かずに飲む。足りない分にいちばん合う薬を選ぶ
  const HEALS = ['potion_s', 'potion_m', 'meat_skewer'];
  const healItem = () => {
    const p = G.player;
    if (!p) return null;
    const lack = p.hpMax - p.hp, have = HEALS.filter(id => count(id) > 0);
    if (!have.length) return null;
    return have.find(id => G.DATA.items[id].hp >= lack) || have.reduce((a, b) => G.DATA.items[b].hp > G.DATA.items[a].hp ? b : a);
  };
  const needHeal = () => { const p = G.player; return !!p && !p.dead && p.hp < p.hpMax * 0.7 && !!healItem(); };
  let healedAt = -9;
  const quickHeal = () => {
    const p = G.player, id = healItem();
    if (Math.abs(p.playT - healedAt) < 0.5) return false; // 二度押しで2本飲まない
    if (!id || p.hp >= p.hpMax) { G.ui.toast(id ? '体力は満ちている' : '回復薬がない(街の雑貨屋で買える)'); return false; }
    healedAt = p.playT;
    if (G.Hints) G.Hints.note('heal');
    return use(id);
  };

  const slotOf = it => it.type === 'weapon' ? 'weapon' : it.type === 'armor' ? 'armor' : null;

  // want: 入れたい枠(装飾の1か2を選ぶとき)
  const equip = (id, want) => {
    const p = G.player, it = G.DATA.items[id];
    if (!it) return false;
    let slot = slotOf(it) || (['acc1', 'acc2'].includes(want) ? want : null);
    if (!slot) { // アクセサリは空きへ
      const open = ['acc1', 'acc2'].filter(s => !p.curse.sealed.includes(s)); // 呪印で封じられた枠は候補にしない
      slot = open.find(s => !p.equipment[s]) || open[0] || 'acc1';
    }
    if (p.curse.sealed.includes(slot)) {
      G.ui.toast(`呪印がスロット【${slotName(slot)}】を封じている…!`);
      G.audio.sfx('curse');
      return false;
    }
    const prev = p.equipment[slot];
    if (prev) p.inventory[prev] = (p.inventory[prev] || 0) + 1;
    p.equipment[slot] = id;
    remove(id);
    G.audio.sfx('open');
    G.ui.toast(`${it.name}を装備した`);
    // STR不足でも装備は可能だが振り遅れる(仕様: STRは重量武器の扱いに関与)
    if (G.Combat.tooHeavy(it)) G.ui.toast(`重すぎる…振りが遅くなる(目安の筋力 ${it.reqSTR})`);
    G.quests.fire('equip', { id, slot });
    return true;
  };

  const unequip = slot => {
    const p = G.player;
    const id = p.equipment[slot];
    if (!id) return;
    if (p.curse.sealed.includes(slot)) { G.ui.toast('呪印で封じられている'); return; }
    p.equipment[slot] = null;
    p.inventory[id] = (p.inventory[id] || 0) + 1;
    G.audio.sfx('ui');
  };

  const slotName = s => ({ weapon: '武器', armor: '防具', acc1: '装飾1', acc2: '装飾2' }[s] || s);

  return { give, remove, count, use, equip, unequip, slotName, healItem, needHeal, quickHeal };
})();
