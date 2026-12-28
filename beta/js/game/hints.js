'use strict';
// 使い方の案内: 何かが初めて必要になったその時に、短い1行だけ出す。できたら消え、二度と出ない。
// できないままでも、同じ案内を見せるのは2回まで。敵が構えている間は、戦いの案内のほかは引っこめる。
// ここは「何を・いつ」を決める。見た目は ui.js の drawHint。
G.Hints = (() => {
  const S = { key: null, t: 0, done: 0, scan: 0, moved: 0, rest: 0, vis: 1 };
  const TIMES = 2; // 同じ案内を見せる回数の上限
  const T = () => G.input.touchMode;
  const full = () => !!(G.gfx && G.gfx.scene && G.gfx.scene.active && G.gfx.scene.active());
  const P = () => G.player;
  const know = k => !!(P().hints && P().hints[k]);

  // まわりの様子(0.2秒ごとに調べ直す)
  const V = { foe: null, foeD: 1e9, wind: false, weak: null, dig: null, fire: null, wounded: false };
  const look = () => {
    const p = P();
    V.foe = V.weak = V.dig = V.fire = null; V.foeD = 1e9; V.wind = false;
    for (const e of G.world.entities) {
      if (e.dead) continue;
      const d = G.U.dist(p.x, p.y, e.x, e.y);
      if (e.kind === 'enemy') {
        if (e.dormant || e.burrowed || e.untargetable || G.Enemy.peaceful(e)) continue;
        if (d < V.foeD) { V.foeD = d; V.foe = e; }
        if (d < 130 && e.state === 'windup') V.wind = true;
        if (d < 130 && G.Pet.canTame(e)) V.weak = e;
      } else if (e.type === 'dig' && d < 110 && e.canInteract()) V.dig = e;
      else if (e.type === 'rest' && d < 130) V.fire = e;
    }
  };
  const calm = () => V.foeD > 260;
  const hpK = () => P().hp / P().hpMax;
  const better = () => { // かばんに、いまより強い武器・防具がある
    const p = P(), I = G.DATA.items;
    return Object.keys(p.inventory).some(id => {
      const it = I[id];
      if (!it || !['weapon', 'armor', 'acc'].includes(it.type)) return false;
      if (it.type === 'acc') return !p.equipment.acc1 || !p.equipment.acc2;
      const cur = I[p.equipment[it.type]] || {};
      return it.type === 'weapon' ? it.atk > (cur.atk || 0) : it.defense > (cur.defense || 0);
    });
  };
  const book = () => Object.keys(P().inventory).some(id => { const it = G.DATA.items[id]; return it && ((it.type === 'scroll' && !P().skillsKnown.includes(it.skillId)) || (it.type === 'tome' && !P().elements.includes(it.element))); });

  // 上にあるものほど優先。show=出してよい時 / max=出しておく秒(読むだけの案内は、時間がたてば覚えたことにする)
  // fight=敵が構えている間も出す / tab=この案内が出ている時にメニューを押すと、じかに開く頁
  const LIST = [
    { key: 'move', btn: 'stick', touch: '画面の左側をなぞって歩く', pc: 'WASD で歩く', show: () => true },
    { key: 'heal', btn: 'heal', fight: true, touch: '緑の「薬」で体力を回復', pc: 'G で回復薬を飲む', show: () => G.Items.needHeal() && hpK() < 0.6 },
    { key: 'dodge', btn: 'dodge', fight: true, touch: '敵が構えたら「回避」', pc: '敵が構えたら K で回避', sub: 'かわした瞬間は傷を受けない', show: () => know('attack') && (V.wind || P().hurtT > 0) },
    { key: 'tame', btn: 'interact', touch: '弱った敵には「餌をやる」', pc: '弱った敵には E で餌をやる', sub: '食べてくれれば仲間になる', max: 9, show: () => !!V.weak && G.Pet.foodIds().length > 0 && know('attack') },
    { key: 'attack', btn: 'attack', fight: true, touch: '近づいて「攻撃」。続けて押すと3連撃', pc: '近づいて J か左クリック。続けて3連撃', show: () => V.foeD < 230 },
    { key: 'magic', btn: 'magic', touch: '「魔法」を長押しして、離すと炎', pc: 'L を長押しして、離すと炎', sub: '輪が内側に重なった時に離すと強い', max: 14, show: () => know('attack') && V.foeD < 260 && P().mp > 12 && P().kills > 0 },
    { key: 'talk', btn: 'interact', touch: '近づいて「話す」', pc: '近づいて E で話す', show: () => { const f = G.Focus.get(); return !!f && f.verb === '話す'; } },
    { key: 'look', touch: '右側をなぞると、まわりを見回せる', pc: '右ボタンを押したまま動かすと見回せる', max: 14, show: () => full() && know('move') && calm() },
    { key: 'goal', touch: '金色の光が、次に行く所', pc: '金色の光が、次に行く所', max: 7, show: () => full() && know('look') && calm() && !!G.Guide.target() },
    { key: 'dig', btn: 'interact', touch: '光る土は「掘る」と何か出てくる', pc: '光る土は E で掘れる', sub: '', max: 8, show: () => !!V.dig && G.Items.count('shovel') > 0 },
    { key: 'shovel', touch: '光る土を掘るにはスコップが要る', pc: '光る土を掘るにはスコップが要る', sub: 'アルバの街の雑貨屋にある', max: 7, show: () => !!V.dig && !G.Items.count('shovel') },
    { key: 'rest', btn: 'interact', touch: '焚き火で「休む」と全回復する', pc: '焚き火で E を押すと全回復する', max: 8, show: () => !!V.fire && calm() },
    { key: 'feed', btn: 'interact', touch: '傷ついた仲間に「餌をやる」と元気になる', pc: '傷ついた仲間に E で餌をやると元気になる', max: 10, show: () => { const f = G.Focus.get(); return !!f && f.e.kind === 'pet'; } },
    { key: 'eat', btn: 'menu', tab: 'items', touch: 'おなかが減った', pc: 'おなかが減った。M →「持ち物」で食べる', sub: 'メニューの「持ち物」で食べる', max: 10, show: () => P().hunger <= 30 && calm() && G.Pet.foodIds().length > 0 },
    { key: 'stats', btn: 'menu', tab: 'stats', touch: '「能力」で強くなれる', pc: 'M →「能力」で強くなれる', sub: 'メニューで強化ポイントを振る', max: 12, show: () => P().statPoints > 0 && calm() },
    { key: 'gear', btn: 'menu', tab: 'equip', touch: '強い装備を付けよう', pc: 'M →「装備」で付け替えられる', sub: 'メニューの「装備」で付け替える', max: 12, show: () => calm() && better() },
    { key: 'book', btn: 'menu', tab: 'items', touch: '本を読むと、技を覚える', pc: 'M →「持ち物」で本を読む', sub: 'メニューの「持ち物」から読む', max: 12, show: () => calm() && book() },
    { key: 'skill', btn: 'skill1', touch: '下の丸いボタンで大ジャンプ', pc: '1 キーで大ジャンプ', sub: '川や穴も飛び越えられる', max: 10, show: () => calm() && know('look') && !G.world.zone.town && P().kills > 0 },
    { key: 'night', touch: '夜は手ごわい敵が出る', pc: '夜は手ごわい敵が出る', sub: '街の宿屋なら、朝まで休める', max: 8, show: () => G.time.isNight() && calm() && !G.world.zone.town },
  ];
  const by = {};
  for (const h of LIST) by[h.key] = h;

  // できた(または読み終えた)
  const note = key => {
    const p = P();
    if (!p || p.tutorDone || !by[key]) return;
    p.hints = p.hints || {};
    if (p.hints[key]) return;
    p.hints[key] = 1;
    if (S.key === key) { S.done = 0.9; G.audio.sfx('ui'); }
    if (LIST.every(h => p.hints[h.key])) p.tutorDone = true;
  };
  const move = d => { S.moved += d; if (S.moved > 90) note('move'); };
  const start = () => { S.key = null; S.t = 0; S.done = 0; S.moved = 0; S.rest = 1; S.vis = 1; };
  // 引っこめる。きちんと見せた回数を数え、上限に届いたらもう出さない
  const leave = rest => {
    const h = P().hints;
    if (S.t > 2) {
      h['#' + S.key] = (h['#' + S.key] || 0) + 1;
      if (h['#' + S.key] >= TIMES) h[S.key] = 1;
    }
    S.key = null;
    S.rest = rest;
  };
  // ✕: いまの案内だけを閉じる(ほかの案内は、必要になった時に出る)
  const dismiss = () => {
    const p = P();
    if (!S.key || !p) return;
    p.hints = p.hints || {};
    p.hints[S.key] = 1;
    S.key = null;
    S.done = 0;
    S.rest = 1.5;
  };
  // 設定の「はじめの案内」。入れ直すと、はじめから出し直す
  const enable = on => {
    const p = P();
    if (!p) return;
    p.tutorDone = !on;
    if (on) { p.hints = {}; start(); }
  };

  const update = dt => {
    const p = P();
    if (!p || p.tutorDone || G.game.mode !== 'play' || p.dead) return;
    if ((G.R3D && G.R3D.busy) || G.Gaze.asking) return; // 視点を選ぶ札(gaze.js)が出ている間は待つ
    p.hints = p.hints || {};
    S.scan -= dt;
    if (S.scan <= 0) { S.scan = 0.2; look(); }
    if (S.done > 0) { S.done -= dt; if (S.done <= 0) { S.key = null; S.rest = 0.8; } return; }
    if (S.key && p.hints[S.key]) S.key = null; // 別の道で覚えた(別のキャラに替わった時も)
    const hush = V.wind && !(S.key && by[S.key].fight); // 敵が構えている間に、のんびりした案内を読ませない
    S.vis = hush ? Math.max(0, S.vis - dt / 0.15) : Math.min(1, S.vis + dt / 0.2);
    if (S.key) {
      const h = by[S.key];
      S.t += dt;
      if (h.max && S.t > h.max) { p.hints[S.key] = 1; S.key = null; S.rest = 2; return; } // 読むだけの案内は、時間で終わる
      if (S.t > 2.5 && !h.show()) { leave(0.5); return; }
      // 戦いの案内は、のんびりした案内に割り込む
      const n = LIST.find(x => !p.hints[x.key] && x.show());
      if (n && LIST.indexOf(n) < LIST.indexOf(h) && S.t > 1.2) { leave(0); S.key = n.key; S.t = 0; }
      return;
    }
    if ((S.rest -= dt) > 0) return;
    const n = LIST.find(x => !p.hints[x.key] && (!hush || x.fight) && x.show());
    if (n) { S.key = n.key; S.t = 0; }
  };

  // いま出す案内。{key, title, sub, btn, done, a}
  const out = { key: '', title: '', sub: '', btn: null, tab: null, done: false, a: 1 };
  const current = () => {
    if (!S.key || !P() || P().tutorDone || S.vis <= 0) return null;
    const h = by[S.key];
    out.tab = h.tab || null;
    out.key = h.key; out.title = T() ? h.touch : h.pc; out.sub = h.sub || ''; out.btn = h.btn || null;
    out.done = S.done > 0; out.a = (S.done > 0 ? Math.min(1, S.done / 0.35) : Math.min(1, S.t / 0.25)) * S.vis;
    return out;
  };

  return { start, note, move, update, current, dismiss, enable, know: k => !!P() && know(k), LIST };
})();
