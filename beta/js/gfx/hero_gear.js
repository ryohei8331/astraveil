'use strict';
// 主人公の装備の見た目: 防具(着替えの部品)・装飾品・武器(手/腰/背)。
// ゲーム中(actors_player.js)と、装備画面の回して見る主人公の両方が使う。
//
//   G.gfx.hero.dress(I, { weapon, armor, acc1, acc2 }, { drawn: false });  // I は 'hero' の個体。何度呼んでもよい
//
// 防具は体(hero)と同じ骨を持つ別モデル hero_<名前>。体の「外套」の組を隠して重ねる。
// 取り寄せが済むまでは、青い外套の色を変えて代える。
(() => {
  const X = G.gfx;
  const A = X.anim;

  // ======== 防具 ========
  const BASE = {
    coat: 0x33496c,
    coat2: 0x223149,
    leather: 0x664730,
    metal: 0xb58d4c,
    scarf: 0x35807c,
    trim: 0xb18c4e,
    shirt: 0xd8cebb,
    trousers: 0x37322d,
    lining: 0xa88f66,
  };
  const LOOK = {
    // 防具なし: 生成りの旅着だけ。肩当ても荷もない
    none: { pal: { ...BASE, coat: 0xb9a988, coat2: 0x8f8062, trim: 0x8a7550, scarf: 0x6d7a70 }, hide: ['gear'] },
    cloth_tunic: { pal: BASE, hide: [] },
    leather_armor: {
      pal: { ...BASE, coat: 0x54453a, coat2: 0x382c25, leather: 0x4f3524, trim: 0x86704e, scarf: 0x8a4a30, trousers: 0x3d3a30 },
      hide: ['coat', 'gear'],
      front: 0.012, // 胸飾りを前へ出す量(m)
      belt: 0.014, // 腰のお守りを前へ出す量(m)
      model: 'hero_leather',
    },
    iron_mail: {
      pal: { ...BASE, coat: 0x5c646e, coat2: 0x353b44, leather: 0x4a3a30, metal: 0xb4bcc6, trim: 0x9aa4b0, scarf: 0x8c3a34, trousers: 0x2f3036 },
      hide: ['coat', 'gear'],
      front: 0.030,
      belt: 0.024,
      model: 'hero_iron',
    },
    starsteel_mail: {
      pal: { ...BASE, coat: 0x202b4c, coat2: 0x10182e, leather: 0x2b2f45, metal: 0xb8efe6, trim: 0x7fdccb, scarf: 0xd6dcf2, trousers: 0x23273a },
      hide: ['coat', 'gear', 'scarf'],
      front: 0.030,
      belt: 0.024,
      model: 'hero_star',
    },
  };
  const lookOf = id => (id ? LOOK[id] || LOOK.cloth_tunic : LOOK.none);
  const PARTS = ['coat', 'gear', 'scarf'];

  // 着替えの部品の動かし役: 同じ名前の骨は体から写し、自分だけの骨(外套など)は揺らす
  const follow = w => {
    let map = null;
    let from = null;
    let own = null;
    A.dangle(w);
    const sp = w.anim.sp;
    let time = Math.random() * 9;
    const base = {
      sp,
      update(dt) {
        const I = w.owner;
        if (!I) return;
        if (from !== I.model) {
          from = I.model;
          map = new Int16Array(w.model.nb).fill(-1);
          for (const n in w.model.id) if (n in I.model.id) map[w.model.id[n]] = I.model.id[n];
          own = [];
          for (let i = 0; i < map.length; i++) if (map[i] < 0) own.push(i);
          if (sp) sp.list = sp.list.filter(b => map[b.i] < 0); // 体と同じ骨は体の側で揺れている
        }
        w.scale = I.scale;
        for (let i = 0; i < map.length; i++) {
          const j = map[i];
          if (j < 0) continue;
          for (let k = 0; k < 4; k++) w.wq[i * 4 + k] = I.wq[j * 4 + k];
          for (let k = 0; k < 3; k++) w.wp[i * 3 + k] = I.wp[j * 3 + k];
          w.ws[i] = I.ws[j];
        }
        for (let n = 0; n < own.length; n++) rest(w, own[n]);
        time += dt;
        if (sp && !(I.anim && I.anim.still)) {
          X.anim.readWind(sp.wind);
          sp.step(w, dt, time);
        }
      },
      hit() {},
      play: () => null,
      stop() {},
      playing: () => false,
      list: () => [],
    };
    w.anim = base;
    return w;
  };
  // 自分だけの骨は、親について行く
  const rest = (w, i) => {
    const M = w.model;
    const p = M.parent[i];
    const q = w.wq;
    const x = q[p * 4];
    const y = q[p * 4 + 1];
    const z = q[p * 4 + 2];
    const v = q[p * 4 + 3];
    const s = w.ws[p];
    const a = M.off[i * 3] * s;
    const b = M.off[i * 3 + 1] * s;
    const c = M.off[i * 3 + 2] * s;
    const tx = 2 * (y * c - z * b);
    const ty = 2 * (z * a - x * c);
    const tz = 2 * (x * b - y * a);
    w.wp[i * 3] = w.wp[p * 3] + a + v * tx + y * tz - z * ty;
    w.wp[i * 3 + 1] = w.wp[p * 3 + 1] + b + v * ty + z * tx - x * tz;
    w.wp[i * 3 + 2] = w.wp[p * 3 + 2] + c + v * tz + x * ty - y * tx;
    q[i * 4] = x;
    q[i * 4 + 1] = y;
    q[i * 4 + 2] = z;
    q[i * 4 + 3] = v;
    w.ws[i] = s;
    if (w.nudge && w.nudge[i]) { // 鎧の厚みのぶん、体の前へ
      const n = w.nudge[i] * s;
      w.wp[i * 3] += 2 * (x * z + v * y) * n;
      w.wp[i * 3 + 1] += 2 * (y * z - v * x) * n;
      w.wp[i * 3 + 2] += (1 - 2 * (x * x + y * y)) * n;
    }
  };
  const drop = w => {
    if (w && w.owner) w.owner.detach(w);
  };
  // モデルが使えるか。まだなら取り寄せを頼む
  const have = n => {
    if (X.models.ready(n)) return true;
    if (X.models.state(n) === 'idle') X.models.need(n);
    return false;
  };

  const wear = (I, s, armor) => {
    const L = lookOf(armor);
    const model = L.model && have(L.model) ? L.model : null;
    const key = (armor || 'none') + '/' + model;
    if (key === s.wearKey) return;
    s.wearKey = key;
    drop(s.wear);
    s.wear = null;
    I.setPalette(L.pal);
    const hide = L.model && !model ? [] : L.hide;
    for (const p of PARTS) I.show(p, !hide.includes(p));
    if (model) {
      s.wear = follow(X.models.instance(model));
      I.attach(s.wear, 'head');
    }
    s.placeKey = ''; // 腰の位置が変わるので武器を付け直す
  };

  // ======== 装飾品 ========
  // 小さなモデル1つに全部入っていて、着けた物だけ見せる
  const TRINKET = ['luck_charm', 'agi_anklet', 'tec_gloves', 'vit_ring', 'str_band', 'moon_pendant'];
  const trinkets = (I, s, a, b, L) => {
    const on = TRINKET.filter(n => n === a || n === b);
    if (!on.length) {
      if (s.trinket) {
        drop(s.trinket);
        s.trinket = null;
        s.trinketKey = '';
      }
      return;
    }
    if (!have('hero_trinkets')) return;
    const key = on.join() + s.wearKey;
    if (key === s.trinketKey) return;
    s.trinketKey = key;
    if (!s.trinket) {
      s.trinket = follow(X.models.instance('hero_trinkets'));
      I.attach(s.trinket, 'head');
    }
    for (const n of TRINKET) s.trinket.show(n, on.includes(n));
    const id = s.trinket.model.id;
    s.trinket.nudge = { [id.pend0]: L.front || 0, [id.charm0]: L.belt || 0 };
  };

  // ======== 武器 ========
  const kindOf = it => {
    if (!it) return 'fist';
    if (it.wtype === 'sword') return (it.reqSTR || 0) >= 15 && !/^starsteel/.test(it.id || '') ? 'great' : 'sword';
    return ['dual', 'spear', 'fist'].includes(it.wtype) ? it.wtype : 'sword';
  };
  // 刃の軸(Y)まわりに90度。平たい面を背中へ向ける
  const flat = q => {
    const k = Math.SQRT1_2;
    return [q[0] * k - q[2] * k, q[1] * k + q[3] * k, q[2] * k + q[0] * k, q[3] * k - q[1] * k];
  };
  // 納める場所。hip=左腰の鞘, back=右肩から左腰へ背負う
  const HIP = { rot: A.euler(8, 34, 9), off: [0.03, 0.012, 0.045] };
  const IN = { off: [0, 0.074, 0], rot: [0, 0, 1, 0] };
  const BACK_S = { rot: flat(A.euler(0, 7, 30)), off: [-0.13, 0.115, -0.03] }; // 背の鞘
  const BACK_G = { rot: flat(A.euler(0, -7, -149)), off: [-0.155, 0.19, -0.035] }; // 大剣は鞘なしで掛ける
  const BACK_LONG = { rot: A.euler(0, 4, -24), off: [0.1, -0.3, -0.09] }; // 槍は穂先を上に
  // 二刀は腰の後ろで交差させ、柄を左右へ出す
  const DUAL_R = { rot: [-0.5691, -0.4197, 0.5691, -0.4197], off: [-0.36, 0.045, -0.15] };
  const DUAL_L = { rot: [0.5691, -0.4197, 0.5691, 0.4197], off: [0.03, 0.045, -0.165] };
  const SHEATH = {
    wooden_sword: { back: true, pal: { sheath: 0x5b3b26, metal: 0x4a3222, leather: 0x4a3222 } },
    iron_sword: {},
    starsteel_blade: { pal: { sheath: 0x1b2342, metal: 0xb8efe6, leather: 0x2b2f45 } },
  };
  const place = (I, s) => {
    const { w, w2, sheath, kind } = s;
    if (!w) return;
    const out = s.drawn || kind === 'fist';
    if (sheath && !sheath.owner) I.attach(sheath, s.back ? 'back' : 'hip', s.back ? BACK_S : HIP);
    w.show('sling', !out);
    if (out) {
      A.hold(I, w, 'R');
      if (w2) A.hold(I, w2, 'L');
    } else {
      drop(w);
      if (sheath) sheath.attach(w, 'mouth', IN);
      else if (w2) {
        drop(w2);
        I.attach(w, 'hip', DUAL_R);
        I.attach(w2, 'hip', DUAL_L);
      } else I.attach(w, 'back', kind === 'spear' ? BACK_LONG : BACK_G);
    }
    if (I.anim) I.anim.armed = out && kind !== 'spear' && kind !== 'fist';
  };
  // 装備が変わった時、または専用のモデルが届いた時に作り直す
  const arm = (I, s, id) => {
    const it = id ? G.DATA.items[id] : null;
    const kind = kindOf(it);
    const L = X.weapons.of(it ? id : null);
    let name = null;
    if (L.model && have(L.model)) name = L.model;
    if (it && !name && have('sword')) name = 'sword';
    if (it && !name) return;
    const sh = (it && SHEATH[id]) || null;
    const sheath = sh && have('scabbard');
    const key = [id, name, sheath].join();
    if (key !== s.weaponKey) {
      s.weaponKey = key;
      s.placeKey = '';
      drop(s.w);
      drop(s.w2);
      drop(s.sheath);
      s.w = s.w2 = s.sheath = null;
      s.kind = kind;
      s.back = kind === 'great' || !!(sh && sh.back);
      s.shine = L.shine;
      if (name) {
        s.w = X.models.instance(name);
        if (L.two) s.w2 = X.models.instance(name);
        if (sheath) {
          s.sheath = X.models.instance('scabbard');
          if (sh.pal) s.sheath.setPalette(sh.pal);
        }
        if (L.palette && name === L.model) for (const w of [s.w, s.w2]) if (w) w.setPalette(L.palette);
      }
    }
    const pk = s.weaponKey + (s.drawn ? '1' : '0');
    if (pk !== s.placeKey) {
      s.placeKey = pk;
      place(I, s);
    }
  };

  const dress = (I, eq, o) => {
    const s = I.gear || (I.gear = { drawn: false });
    if (o && o.drawn !== undefined) s.drawn = o.drawn;
    wear(I, s, eq.armor);
    trinkets(I, s, eq.acc1, eq.acc2, lookOf(eq.armor));
    arm(I, s, eq.weapon);
    // 刃の光(装備画面用。ゲーム中は actors_player.js が振りに合わせて決める)
    return s;
  };
  // いまの装備に要るモデルの名前。先に取り寄せておく時に使う
  const models = eq => {
    const out = ['hero'];
    if (!eq) return out; // 題名の画面ではまだ主人公がいない
    const L = lookOf(eq.armor);
    if (L.model) out.push(L.model);
    if (eq.weapon) {
      const w = X.weapons.of(eq.weapon).model;
      if (w) out.push(w);
      if (SHEATH[eq.weapon]) out.push('scabbard');
    }
    if (eq.acc1 || eq.acc2) out.push('hero_trinkets');
    return out;
  };
  X.hero = { dress, models, kindOf, lookOf };
})();
