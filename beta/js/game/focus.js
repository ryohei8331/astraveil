'use strict';
// 「調べる」の相手: いまボタンを押したら何が起きるかを、ここ一か所で決める。
// 頭上の吹き出し・調べるボタンの文字・実際の動作はすべてここを読む(見えている印と動作を食い違わせないため)。
G.Focus = (() => {
  const REACH = 66;  // 手が届く距離
  const SIGHT = 150; // ここまで近づくと、相手の頭上に小さな印が出る
  const VERB = { sign: '読む', board: '読む', rest: '休む', melody: '聴く', grave: '見る' };
  const QUIET = { board: 1, grave: 1, dig: 1, rest: 1, melody: 1 }; // 主と戦っている間は手を出せない物(立て札だけは、戦い方が書いてあるので読める)
  const flag = id => !!G.quests.flags[id];

  // その相手に何ができるか(短い動詞)
  const verbOf = e => {
    if (e.kind === 'npc' || e.kind === 'fake') return '話す';
    if (e.type === 'chest') return '開ける';
    if (e.type === 'dig') return G.Items.count('shovel') ? '掘る' : '調べる';
    if (e.type === 'portal') return !e.locked || !e.locked() ? '入る' : '調べる';
    return e.verb || VERB[e.type] || '調べる';
  };

  let last = null; // 直前の相手。近い2つの間で印がちらつかないよう、少しだけひいきする
  // 並べる順: 近いほど先。向いている方の相手と、用事のある相手を優先する
  const score = (p, e) => {
    const d = G.U.dist(p.x, p.y, e.x, e.y), front = d > 1 ? Math.cos(G.U.angDiff(p.facing, G.U.angTo(p.x, p.y, e.x, e.y))) : 1;
    let s = d - front * 9 - (e === last ? 8 : 0);
    if (e.kind === 'fake') s += e.friendDef ? 8 : 26; // 通りすがりの人が、店の人の前に割り込まない
    return s;
  };
  const pick = (p, list) => {
    let best = null, bs = Infinity;
    for (const e of list) { const s = score(p, e); if (s < bs) { bs = s; best = e; } }
    return best;
  };

  // 弱った敵: 食べ物を持っていれば、餌をやる相手になる
  const tameable = p => {
    if (!G.Pet) return null;
    const weak = G.world.near(p.x, p.y, REACH, G.Pet.canTame);
    return weak.length ? pick(p, weak) : null;
  };

  // 主と戦っている間は、墓や焚き火や閉じた門に印を出さない(主の顔に印が重なり、ボタンも紛らわしい)
  const dueling = p => {
    const b = G.world.bossActive;
    return !!(b && !b.dead && G.U.dist(p.x, p.y, b.x, b.y) < 420);
  };
  const quiet = e => QUIET[e.type] || e.kind === 'npc' || (e.type === 'portal' && e.locked && e.locked());

  // いまの相手。無ければ null。near=手が届く(ボタンが効く)
  const get = () => {
    const p = G.player;
    if (!p || p.dead || G.game.mode !== 'play') return null;
    const weak = tameable(p);
    if (weak && G.Pet.foodIds().length) return { e: weak, verb: '餌をやる', near: true, tame: true };
    const duel = dueling(p);
    const pal = G.Pet ? G.world.near(p.x, p.y, 56, G.Pet.hungry) : null;
    const list = G.world.interactables(p.x, p.y, SIGHT).filter(e => !duel || !quiet(e));
    const hand = pick(p, list.filter(e => G.U.dist(p.x, p.y, e.x, e.y) <= REACH));
    if (hand) { last = hand; return { e: hand, verb: verbOf(hand), near: true }; }
    if (weak) return { e: weak, verb: '餌をやる', near: true, tame: true };
    if (pal && pal.length && G.Pet.foodIds().length) return { e: pick(p, pal), verb: '餌をやる', near: true, tame: true }; // 傷ついた仲間
    const far = pick(p, list);
    last = far;
    return far && { e: far, verb: verbOf(far), near: false };
  };

  const feed = target => {
    if (target.kind === 'pet') {
      G.dialog.openChoice(target.spec.nick, ['傷ついている。食べ物をあげると、すっかり元気になる。'], [
        ...G.Pet.foodIds().map(id => ({ label: `${G.DATA.items[id].name}をあげる`, sub: `${G.Pet.likes(target, id) ? '好物! ・ ' : ''}所持 ${G.Items.count(id)}`, fn: () => G.Pet.feed(target, id) })),
        { label: 'やめる', cancel: true, fn: () => { } },
      ]);
      return;
    }
    const name = target.def.name, foods = G.Pet.foodIds();
    if (!foods.length) { G.ui.toast(`${name}は弱っている。食べ物(黒パンなど)があれば仲間にできる`); return; }
    G.dialog.openChoice(name, [target.fedN ? '食べ終えて、まだこちらを見ている。もう一度あげれば、心を開いてくれそうだ。' : '弱って、こちらを見ている。食べ物をあげれば仲間になるかもしれない。'], [
      ...foods.map(id => ({ label: `${G.DATA.items[id].name}をあげる`, sub: `${G.Pet.likes(target, id) ? '好物! ・ ' : ''}所持 ${G.Items.count(id)}`, fn: () => G.Pet.tryTame(target, id) })),
      { label: 'やめる', cancel: true, fn: () => { } },
    ]);
  };

  // その相手に働きかける(ボタン・吹き出し・体への直接タップの共通の入口)
  const use = (e, tame) => {
    const p = G.player;
    if (!e || e.dead) return;
    if (G.U.dist(p.x, p.y, e.x, e.y) > 4) p.facing = G.U.angTo(p.x, p.y, e.x, e.y); // 相手の方を向く
    if (tame) { if (G.Hints) G.Hints.note(e.kind === 'pet' ? 'feed' : 'tame'); feed(e); return; }
    if (G.Hints) G.Hints.note(e.kind === 'npc' || e.kind === 'fake' ? 'talk' : e.type);
    if (e.kind === 'prop') p.act = e.type === 'dig' ? 'dig' : 'touch'; // 3Dの体に仕草をさせる合図
    e.interact(p);
  };

  // 手の届く所にあるのに、主が見ているので手を出せない物
  const barred = () => {
    const p = G.player;
    return dueling(p) && G.world.interactables(p.x, p.y, REACH).some(quiet);
  };
  // 画面のボタンを出してよいか。'go'=押せば何かできる / 'wait'=物はあるが、いまは無理 / ''=近くに何もない(ボタンを隠す)
  const memo = { key: '', v: '' };
  const button = () => {
    const p = G.player;
    if (!p || p.dead) return '';
    if (G.game.mode !== 'play') return memo.v;
    const key = `${p.playT}|${p.x | 0}|${p.y | 0}|${G.world.entities.length}`;
    if (memo.key !== key) {
      const f = get();
      memo.key = key;
      memo.v = f && f.near ? 'go' : barred() ? 'wait' : '';
    }
    return memo.v;
  };

  let missT = -9;
  const act = () => {
    const f = get();
    if (f && f.near) { use(f.e, f.tame); return true; }
    // 何もない所で押しても、黙っていない
    if (G.player.playT - missT > 2.5) {
      missT = G.player.playT;
      G.ui.toast(barred() ? '主がこちらを見ている。いまは手を出せない' : f ? 'もう少し近づくと届く' : '近くに調べるものはない');
    }
    return false;
  };

  return { get, use, act, button, verbOf, REACH, SIGHT, flag };
})();
