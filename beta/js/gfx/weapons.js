'use strict';
// 武器の見た目の表と、弓のしなり。形は js/models/weapon_*.js(作り方は tools/models/weapon_*.js)。
// どの武器も 原点=利き手の握り、+Y=先、+Z=刃(指先)側で、剣と同じく G.gfx.anim.hold(人, 武器, 'R' | 'L') で握れる。
//
//   const L = G.gfx.weapons.of('twin_fangs');       // { model, two, palette, shine }
//   const w = G.gfx.models.instance(L.model);       // two なら同じ物をもう1つ作って 'L' に持たせる
//   G.gfx.weapons.bend(bow, 0.8);                   // 弓を8割引く。弦と羽が一緒に動く(毎コマ呼んでよい)
//   G.gfx.weapons.nock(bow, arrow);                 // 矢をつがえる。離すときは bow.detach(arrow)
(() => {
  const X = (G.gfx = G.gfx || {});

  // ======== どの武器にどの形を使うか ========
  const KIND = {
    sword: { model: 'sword' },
    dual: { model: 'weapon_dual', two: true },
    fist: { model: 'weapon_gauntlet', two: true },
    spear: { model: 'weapon_spear' },
    bow: { model: 'weapon_bow', left: true },
    staff: { model: 'weapon_staff' },
  };
  const ITEM = {
    wooden_sword: { model: 'weapon_sword_wood' },
    steel_sword: { model: 'weapon_great' },
    starsteel_blade: { model: 'weapon_sword_star', shine: [0.12, 0.7, 0.6] },
    // 月剪は双牙と同じ形を、月の銀と金で
    gessen: { model: 'weapon_dual', two: true, palette: { steel: 0xdfe4ff, metal: 0xd9c27a, leather: 0x2a2f55 }, shine: [0.45, 0.5, 0.9] },
  };
  const NONE = { model: null };
  const cache = {};
  const of = id => {
    if (!id) return NONE;
    if (cache[id]) return cache[id];
    const it = G.DATA && G.DATA.items && G.DATA.items[id];
    const base = (it && KIND[it.wtype]) || (it ? KIND.sword : NONE);
    const r = { two: false, left: false, palette: null, shine: null, ...base, ...(ITEM[id] || {}) };
    if (it) cache[id] = r;
    return r;
  };

  // ======== 弓のしなり ========
  // 数値は tools/models/weapon_bow.js の骨と同じ。弦の長さは変わらないので、羽の先の位置から弦のつがえ所が決まる
  const LIMB = [0.125, 0.012];
  const ARM1 = [0.315, -0.042]; // limb → tip
  const ARM2 = [0.228, -0.088]; // tip → 弦のかけ口
  const REST_Z = -0.118;
  const HALF = 0.668;
  const PULL = 0.44; // いっぱいに引いた長さ(m)
  const TIP_K = 1.35; // 羽の先は根もとより大きくしなる
  // 根もとの角度 a のとき、弦のつがえ所が下がる量
  const pullOf = a => {
    const b = a * (1 + TIP_K);
    const y = LIMB[0] + ARM1[0] * Math.cos(a) + ARM1[1] * Math.sin(a) + ARM2[0] * Math.cos(b) + ARM2[1] * Math.sin(b);
    const z = LIMB[1] - ARM1[0] * Math.sin(a) + ARM1[1] * Math.cos(a) - ARM2[0] * Math.sin(b) + ARM2[1] * Math.cos(b);
    return REST_Z - (z - Math.sqrt(Math.max(0, HALF * HALF - y * y)));
  };
  const turn = (q, i, a) => {
    q[i * 4] = Math.sin(a / 2);
    q[i * 4 + 1] = 0;
    q[i * 4 + 2] = 0;
    q[i * 4 + 3] = Math.cos(a / 2);
  };
  const bend = (I, k) => {
    const id = I.model.id;
    if (id.nock === undefined) return;
    const want = Math.max(0, Math.min(1, k)) * PULL;
    let lo = 0;
    let hi = 0.6;
    for (let i = 0; i < 14; i++) {
      const m = (lo + hi) / 2;
      if (pullOf(m) < want) lo = m;
      else hi = m;
    }
    const a = want > 0 ? lo : 0;
    turn(I.q, id.limbU, -a);
    turn(I.q, id.tipU, -a * TIP_K);
    turn(I.q, id.strU, a * (1 + TIP_K)); // 弦の向きは羽と一緒に回さない
    turn(I.q, id.limbL, a);
    turn(I.q, id.tipL, a * TIP_K);
    turn(I.q, id.strL, -a * (1 + TIP_K));
    I.t[id.nock * 3 + 2] = -want;
  };
  const S45 = Math.SQRT1_2;
  const ALONG = new Float32Array([S45, 0, 0, S45]); // 矢の +Y を弓の +Z へ
  const nock = (bow, arrow) => {
    if (arrow.owner) arrow.owner.detach(arrow);
    return bow.attach(arrow, 'nock', { rot: ALONG });
  };
  X.weapons = { of, bend, nock, KIND, ITEM };
})();
