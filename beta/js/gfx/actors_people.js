'use strict';
// 町の人(npc)・旅の開拓者(fake)・助っ人(ally)の 3D の体と仕草。
//   体 … 着せ替え人形 js/models/folk.js を、people_looks.js の着こなし帳どおりに wardrobe.js が組み立てる
//   仕草 … anim_people.js。仕事の構えをくり返し、ときどき別の仕草をはさみ、主人公が近づくと挨拶する
// 主人公のほうを見る・話している間に口を動かす・体を向けるのは actors.js が受け持つ。
(() => {
  const X = G.gfx;
  const D = (X.actorDefs = X.actorDefs || { enemy: {}, npc: {} });
  D.npc = D.npc || {};
  const W = X.wardrobe;
  if (!W || !X.anim) return;
  const A = X.anim;
  const T = 20;

  // ======== 道具と武器 ========
  // folk_kit から1つだけ見せて手に持たせる
  const GROUPS = ['book', 'ledger', 'quill', 'rag', 'hammer', 'cane', 'rod', 'wand', 'broom', 'crate', 'fruit', 'ore', 'fish', 'toy'];
  const kit = name => {
    const k = X.models.instance('folk_kit');
    if (!k) return null;
    for (const g of GROUPS) k.hide[g] = Array.isArray(name) ? !name.includes(g) : g !== name;
    if (name !== 'rod' && k.anim) k.anim = null; // ばねが要るのは釣り糸だけ
    return k;
  };
  const tool = (I, name, side) => {
    const k = kit(name);
    return k && A.hold(I, k, side);
  };
  const HIP = { rot: A.euler(8, 34, 9), off: [0.03, 0.012, 0.045] };
  const HIPC = { rot: A.euler(8, 10, 9), off: [0.03, 0.012, 0.045] }; // 外套の人は立てて差す(鞘が布を突き抜けない)
  const IN = { off: [0, 0.074, 0], rot: [0, 0, 1, 0] };
  const BACK = { rot: A.euler(0, 4, 152), off: [-0.13, -0.1, -0.07] };
  const BACK2 = { rot: A.euler(0, 4, -152), off: [0.13, -0.1, -0.09] };
  const UP = { rot: A.euler(0, 4, -26), off: [-0.06, 0.02, -0.075] }; // 長い柄の物は、先を上にして背負う
  const GEAR = {
    sword: { model: 'sword', idle: 'ready', armed: true, cuts: ['slash1', 'slash2', 'slash3'] },
    dual: { model: 'weapon_dual', two: true, idle: 'ready_dual', cuts: ['dual1', 'dual2', 'dual3'] },
    spear: { model: 'weapon_spear', up: true, idle: 'ready_spear', cuts: ['spear1', 'spear2', 'spear3'] },
    staff: { model: 'weapon_staff', up: true, idle: 'ready', armed: true, cuts: ['cast'] },
    bow: { model: 'weapon_bow', side: 'L', idle: 'ready_bow', cuts: ['shoot'] },
    fist: { model: 'weapon_gauntlet', two: true, idle: 'ready_fist', cuts: ['punch1', 'punch2', 'punch3'] },
  };
  const capeOf = look => { const L = W.list[look]; return !!(L && L.parts && L.parts.includes('cape')); };
  const drop = w => {
    if (w && w.owner) w.owner.detach(w);
  };
  // 武器を身に付ける。専用のモデルが無ければ、杖は folk_kit の物、弓は持たず、ほかは剣で代える
  const gear = (I, s, kind, pal) => {
    const g = GEAR[kind];
    s.g = g || null;
    if (!g) return;
    let name = g.model;
    if (!X.models.ready(name)) {
      name = kind === 'staff' ? 'folk_kit' : 'sword';
      if (kind === 'bow' || kind === 'fist' || !X.models.ready(name)) return;
    }
    s.w = name === 'folk_kit' ? kit('wand') : X.models.instance(name);
    if (g.two) s.w2 = X.models.instance(name);
    if (name === 'sword') {
      if (g.two) s.w.scale = s.w2.scale = 0.68;
      else if (X.models.ready('scabbard')) s.sheath = I.attach(X.models.instance('scabbard'), 'hip', s.caped ? HIPC : HIP);
      if (pal) s.w.setPalette(pal);
    }
    if (pal && s.sheath) s.sheath.setPalette(pal);
    if (kind === 'bow' && X.models.ready('weapon_arrow')) s.arrow = X.models.instance('weapon_arrow'); // つがえる矢
    arm(I, s, false);
  };
  // 抜く・しまう
  const arm = (I, s, on) => {
    const { g, w, w2 } = s;
    s.drawn = on;
    if (!g) return;
    if (w) {
      if (on || g === GEAR.fist) {
        A.hold(I, w, g.side || 'R');
        if (w2) A.hold(I, w2, 'L');
      } else {
        drop(w);
        if (s.sheath) s.sheath.attach(w, 'mouth', IN);
        else I.attach(w, 'back', g.up ? UP : BACK);
        if (w2) {
          drop(w2);
          I.attach(w2, 'back', BACK2);
        }
      }
    }
    I.anim.armed = !!(on && g.armed && w);
    I.anim.idle = on ? g.idle : 'idle';
  };

  // 桟橋や橋の板の上に立たせる。standAt が板の高さを返すなら 0 になる
  const DECK = 0.09;
  const onDeck = e => {
    if (X.world.tileAt(e.x / T, e.y / T) !== 'b') return 0;
    const y = X.world.standAt(e.x / T, e.y / T);
    return y < DECK - 0.05 ? DECK - y : 0;
  };

  // ======== 町の人 ========
  const busy = a => { // 何かの仕草が続いているか
    const L = a.layers;
    for (let i = 0; i < L.length; i++) if (!L[i].end) return true;
    return false;
  };
  // o: look 着こなし, job くり返す仕草, extra ときどきする仕草, greet 近づいた時の挨拶, tools [[道具, 手]],
  //    sword 腰の剣の色, busy 身ぶりに使えない手, belly 腹の出, aura 縁の光, water 水のほうを向く
  const npc = (id, o, into = D.npc) => {
    const look = o.look || id;
    const props = [];
    if (o.tools) props.push('folk_kit');
    if (o.sword) props.push('sword', 'scabbard');
    const job = o.job || 'idle';
    // 道具や柄を握っていて、身ぶりに使えない手
    const held = o.busy !== undefined ? o.busy : (o.tools || []).map(t => t[1]).join('') + (o.sword ? 'L' : '');
    into[id] = {
      look,
      model: 'folk',
      props,
      height: W.heightOf(look) + (o.top || 0.06),
      foot: 0.36,
      hover: onDeck,
      turn: 4.5,
      rest: 0.35,
      face: o.water ? false : undefined,
      yaw: o.water
        ? (e, s) => {
            if (s.water === undefined) s.water = towardWater(e);
            return s.talking ? Math.atan2(G.player.x - e.x, G.player.y - e.y) : s.water;
          }
        : undefined,
      setup(I, e, s) {
        W.dress(I, look, { style: { ...(W.list[look].style || {}), belly: o.belly || 0, job, busy: held } });
        s.wait = 6 + Math.random() * 10;
        s.greet = 0;
        s.vis = 1;
        if (o.tools)
          for (const [n, side] of o.tools) {
            tool(I, n, side);
            if (n === 'cane' || n === 'wand' || n === 'broom') s.hand = side; // 顔の高さまで来る道具。会話のカメラは反対の側から撮る
          }
        const { smile = 0.6 } = W.list[look].face || {};
        I.anim.warm = Math.max(0.12, Math.min(0.8, 0.22 + 0.2 * smile)); // 人あたり(ほほえみの深さ)
        s.caped = capeOf(look);
        if (o.sword) gear(I, s, 'sword', o.sword);
        if (job !== 'idle') I.anim.play(job, { fade: 0 });
      },
      update(I, e, s, dt, t) {
        const a = I.anim;
        const c = e.def && e.def.visibleCond;
        if (c) { // 条件が合う時だけ姿を見せる人は、ふっと現れて、ふっと消える
          const on = s.talking || G.quests.conds[c]() ? 1 : 0;
          s.vis += (on - s.vis) * (1 - Math.exp(-(s.age < 0.2 ? 60 : s.talking ? 9 : 2.2) * dt));
          I.fade = s.vis > 0.98 ? 1 : s.vis; // 1 に届かないままだと、いつまでも網点が残る
          I.visible = s.vis > 0.03;
        }
        if (o.aura) {
          const k = 0.75 + 0.25 * Math.sin(t * 1.3);
          I.glow[0] = o.aura[0] * k;
          I.glow[1] = o.aura[1] * k;
          I.glow[2] = o.aura[2] * k;
          I.glow[3] = 0.04;
        }
        if (s.talking) {
          if (!a.playing('job_talk')) a.play('job_talk', { fade: 0.35 });
          s.wait = 5;
          s.was = true;
          return;
        }
        if (s.was) {
          s.was = false;
          if (job !== 'idle') a.play(job, { fade: 0.45 });
          else a.stop(0.45);
        }
        s.greet -= dt;
        s.wait -= dt;
        const p = G.player;
        const near = Math.abs(p.x - e.x) + Math.abs(p.y - e.y) < 5.5 * T;
        if (near && !s.near && s.greet <= 0 && s.age > 0.8 && o.greet && !s.talking) {
          a.play(o.greet, { fade: 0.3 });
          a.greeting = 2.2;
          s.greet = 40;
          s.wait = 9;
        }
        s.near = near;
        if (s.wait <= 0) {
          s.wait = 9 + Math.random() * 12;
          if (o.extra && !s.talking) {
            const x = o.extra[(Math.random() * o.extra.length) | 0];
            const l = a.play(x, { fade: 0.4, hold: false });
            if (l && l.c.loop) s.stop = 4.5; // くり返す仕草は途中で切り上げる
          }
        }
        if (s.stop > 0) {
          s.stop -= dt;
          if (s.stop <= 0) a.stop(0.45);
        }
        if (job !== 'idle' && !busy(a)) a.play(job, { fade: 0.45 });
      },
    };
  };
  // いちばん近い水辺の向き。見つからなければ手前(南)
  const towardWater = e => {
    if (!X.world.sample) return 0;
    for (let d = 1; d <= 9; d++)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        if (X.world.sample('water', e.x / T + Math.sin(a) * d, e.y / T + Math.cos(a) * d) > 0.7) return a;
      }
    return 0;
  };

  // アルバ
  npc('mireille', { job: 'job_ledger', tools: [['ledger', 'L'], ['quill', 'R']], extra: ['look'], greet: 'hi_bow' });
  npc('alba_shop', { job: 'job_hips', belly: 0.09, extra: ['job_arms', 'look', 'beard'], greet: 'hi_beckon' });
  npc('alba_inn', { job: 'job_wipe', tools: [['rag', 'L']], belly: 0.02, extra: ['look'], greet: 'hi_wave' });
  npc('alba_elder', { job: 'job_staff', tools: [['cane', 'R']], extra: ['beard', 'look'], greet: 'hi_nod' });
  npc('recruit_arca', { job: 'job_strap', busy: 'L', extra: ['look', 'lookout'], greet: 'hi_wave' });
  // ブレンツァル
  npc('rozzo', { job: 'job_arms', extra: ['think', 'look', 'job_hips'], greet: 'hi_nod' });
  npc('doma_smith', { job: 'job_hammer', tools: [['hammer', 'R']], extra: ['wipebrow', 'look'], greet: 'hi_nod' });
  npc('brenzal_inn', { job: 'job_wipe', tools: [['rag', 'L']], belly: 0.055, extra: ['look'], greet: 'hi_nod' });
  npc('brenzal_mage', { job: 'job_staff', tools: [['wand', 'R']], extra: ['look'], greet: 'hi_nod', top: 0.2 });
  npc('recruit_kurogane', { job: 'job_hilt', sword: { steel: 0x6a6e78, metal: 0x8c7a54, leather: 0x2c2426 }, extra: ['look'], greet: 'hi_salute' });
  npc('recruit_shura', { job: 'job_arms', extra: ['stretch', 'job_hips', 'look'], greet: 'hi_nod' });
  // テルツェ
  npc('theo_scholar', { job: 'job_read', tools: [['book', 'L']], extra: ['look'], greet: 'hi_nod' });
  npc('gante_shop', { job: 'job_hips', belly: 0.05, extra: ['job_arms', 'think', 'look'], greet: 'hi_beckon' });
  npc('terce_inn', { job: 'job_clasp', extra: ['stretch', 'job_hips', 'look'], greet: 'hi_bow' });
  npc('recruit_ginro', { job: 'job_hilt', sword: { steel: 0xcfd6e2, metal: 0xaab4c4, leather: 0x4a4650 }, extra: ['look'], greet: 'hi_wave' });
  npc('recruit_shoken', { job: 'job_read', tools: [['book', 'L']], extra: ['look'], greet: 'hi_bow' });
  // クインシア
  npc('yan_fisher', { job: 'job_fish', busy: 'LR', tools: [['rod', 'R']], greet: 'hi_nod', top: 0.12, water: true });
  npc('quinsia_shop', { job: 'job_ledger', tools: [['ledger', 'L'], ['quill', 'R']], extra: ['look'], greet: 'hi_nod' });
  npc('quinsia_inn', { job: 'job_arms', belly: 0.08, extra: ['job_hips', 'stretch', 'look'], greet: 'hi_wave' });
  npc('recruit_seikan', { job: 'job_hilt', sword: { steel: 0xd6dce6, metal: 0xd9b45a, leather: 0xe4e0d8 }, extra: ['look'], greet: 'hi_salute' });
  // 月の道
  npc('towa', { job: 'job_clasp', aura: [0.16, 0.19, 0.34] });
  npc('hakuren', { job: 'job_clasp', greet: 'hi_bow', top: 0.34, aura: [0.05, 0.06, 0.1] });
  npc('hakuren_visitor', { look: 'hakuren', job: 'job_clasp', greet: 'hi_bow', top: 0.34, aura: [0.05, 0.06, 0.1] });
  npc('lunaria_shop', { job: 'job_clasp', extra: ['look', 'job_hips'], greet: 'hi_wave', top: 0.3 });
  // 定義に無い人(あとから足された NPC)は、名前から着こなしを選んで立たせる
  D.npc._default = e => stranger(e);

  // ======== 旅の開拓者 ========
  const hash = n => {
    let h = 7;
    for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) | 0;
    return Math.abs(h ^ (h >> 9));
  };
  const LOOKS = {
    sword: ['adv_sword_m', 'adv_sword_f', 'adv_knight'],
    staff: ['adv_mage_f', 'adv_mage_m'],
    bow: ['adv_bow_f', 'adv_bow_m'],
    spear: ['adv_spear_m', 'adv_sword_f'],
    dual: ['adv_dual_f', 'adv_sword_m'],
    fist: ['adv_fist_m'],
    none: ['adv_plain_m', 'adv_plain_f', 'adv_fist_m'],
  };
  const CLOTH = [0x3b6ea5, 0x6e3ba5, 0xa53b6e, 0x3ba56e, 0xa5773b, 0x4a4a5a, 0x8a4434, 0x2f6a6e].map(c => W.dull(c, 0.38));
  const HAIR = [0x3a2c22, 0x6e5540, 0x8a5a34, 0xb8925a, 0x2a2628, 0x7c3f2c, 0x9a9aa6, 0x5a3c4c];
  const SKIN = [0xf0c4a4, 0xe6b490, 0xd9a47c, 0xc08660].map((c, i) => W.skin(c, i > 2));
  const ACC = [0x9c4a3a, 0x2f6a6a, 0xb08a3e, 0x4e4a78, 0xc8c0b0, 0x5c6440].map(c => W.dull(c, 0.15));
  // 所属クランの色を上着に使う
  const CLAN = {
    '黒鉄剣盟': { 4: 0x4a4a54, 13: 0x5c5a58, 7: 0x5a1f28, 10: 0xa88c56 },
    '銀狼旅団': { 4: 0x7e8ba6, 7: 0xc8d0de, 10: 0xd8dee8 },
    '修羅衆': { 4: 0x6e2834, 7: 0xc28a3a, 11: 0x2a282e },
    '聖環騎士団': { 4: 0xc4c6d8, 7: 0xdedff0, 10: 0xd9b45a },
    '書見のロータス': { 4: 0x43587e, 7: 0xd08a9c, 10: 0xd8c48c },
    '観察会アルカ': { 4: 0x5a8058, 7: 0xf0c24c, 10: 0xd8c690 },
  };
  // 名のあるフレンド。呼ぶと助けに来るので、ひと目で分かる姿にする
  const FRIEND = {
    '紅蓮のイズナ': ['adv_sword_f', { 2: 0x9c3426, 4: 0x8a2e2a, 7: 0xe0a040, 1: 0xecbc98, 13: 0xb8bcc6 }],
    'エルミア': ['adv_mage_f', { 2: 0xb4c0d6, 3: 0xe2dccd, 4: 0x43587e, 7: 0xd08a9c, 1: 0xf4d0ba, 8: 0x5a80b0 }],
    'ガロウ': ['adv_knight', { 2: 0x2e2a2c, 13: 0x55524e, 7: 0x5a1f28, 1: 0xd29c78, 11: 0x2f2e34, 3: 0x3a383e }],
    '月見リン': ['adv_bow_f', { 2: 0x2c2a3c, 4: 0x4a5684, 7: 0xe8d27a, 1: 0xf0c8ac, 8: 0x7a72c0 }],
    '鉄拳のダン': ['adv_fist_m', { 2: 0x2a2220, 4: 0x6e2834, 7: 0xc28a3a, 1: 0xc98a64, 11: 0x2a282e }],
    '白花のセレン': ['adv_mage_f', { 2: 0xe6dcc0, 3: 0xf0eef0, 4: 0xd4d6e6, 7: 0xd9b45a, 10: 0xd9b45a, 1: 0xf6d6c4, 8: 0x6a9a7a }],
    '岩戸のゴンザ': ['adv_spear_m', { 2: 0x4a3626, 4: 0x5a7650, 7: 0xb8803c, 1: 0xb87e58, 11: 0x584a3a }],
    '灰音': ['adv_dual_f', { 2: 0x9c9ca4, 4: 0x54565e, 7: 0x7e8490, 1: 0xecc8b4, 8: 0x8a929c, 11: 0x34343a }],
    '小春': ['adv_bow_f', { 2: 0x8a5a44, 4: 0xb0707c, 7: 0xf0e2c0, 10: 0xe8d8b0, 1: 0xf4c8ac, 8: 0x7a5a34 }],
    '隻眼のバルド': ['adv_knight', { 2: 0x6c6660, 13: 0x6a6460, 7: 0x3a3a44, 1: 0xc68e6a, 11: 0x3a3430 }],
  };
  const lookOf = (name, kind) => {
    const f = FRIEND[name];
    if (f) return f[0];
    const L = LOOKS[kind] || LOOKS.none;
    return L[hash(name) % L.length];
  };
  const paint = (I, name, clan, robe) => {
    const h = hash(name);
    const hair = HAIR[(h >> 3) % HAIR.length];
    const cloth = CLOTH[(h >> 6) % CLOTH.length];
    I.setPalette({ 1: SKIN[(h >> 9) % SKIN.length], 2: hair, 15: W.brow(hair), 4: cloth, 7: ACC[(h >> 12) % ACC.length], 11: [0x4a4038, 0x3a3c46, 0x5c5240, 0x2f2e34][(h >> 5) % 4], 8: [0x4a7a6a, 0x5a4632, 0x4a6a9a, 0x7a5a34][(h >> 7) % 4] });
    if (robe) I.setPalette({ 3: W.dull(cloth, 0.1), 4: 0x3c3a48 });
    if (clan && CLAN[clan]) I.setPalette(CLAN[clan]);
    const f = FRIEND[name];
    if (f) {
      I.setPalette(f[1]);
      I.setPalette({ 15: W.brow(f[1][2]) });
    }
  };
  const heightBy = e => W.heightOf(lookOf(e.name, e.kind === 'ally' ? STYLE[e.style] || 'sword' : e.gearLook)) + 0.06;
  const gearProps = k => (GEAR[k] ? (k === 'sword' ? ['sword', 'scabbard'] : [GEAR[k].model, k === 'staff' ? 'folk_kit' : k === 'bow' ? 'weapon_arrow' : 'sword']) : []);

  const FAKE = {
    model: 'folk',
    props: e => gearProps(e.gearLook),
    height: heightBy,
    foot: 0.36,
    hover: onDeck,
    turn: 7,
    rest: 0.3,
    setup(I, e, s) {
      const look = lookOf(e.name, e.gearLook);
      W.dress(I, look);
      paint(I, e.name, e.clan, look === 'adv_mage_f');
      s.caped = capeOf(look);
      gear(I, s, e.gearLook);
      s.wait = 3 + Math.random() * 6;
      s.stop = 0;
      s.job = ['idle', 'job_arms', 'job_hips', 'look', 'job_behind'][hash(e.name) % 5];
    },
    update(I, e, s, dt) {
      const a = I.anim;
      if (s.talking) {
        if (!a.playing('job_talk')) a.play('job_talk', { fade: 0.3 });
        s.was = true;
        return;
      }
      if (s.was) {
        s.was = false;
        a.stop(0.4);
      }
      if (e.mate && s.stop <= 0 && !busy(a)) { // 立ち話: 話し手は手ぶり、聞き手はうなずく
        s.beat = (s.beat || 0) - dt;
        if (s.beat < 0) {
          s.beat = 1.5 + Math.random() * 2.5;
          const r = Math.random();
          a.play(r < 0.45 ? 'job_talk' : r < 0.85 ? 'hi_nod' : 'think', { fade: 0.35, hold: false });
          s.stop = r < 0.45 ? 2.8 : 1.6;
          return;
        }
      }
      if (e.bubble && e.bubbleT > 0 && s.said !== e.bubble) { // ふきだしが出たら手ぶりを付ける
        s.said = e.bubble;
        a.play(hash(e.bubble) % 2 ? 'hi_wave' : 'job_talk', { fade: 0.3, hold: false });
        s.stop = 2.6;
      }
      if (s.stop > 0) {
        s.stop -= dt;
        if (s.stop <= 0) a.stop(0.4);
        return;
      }
      if (s.speed > 0.35) { // 歩き出したら仕草をやめる
        if (busy(a)) a.stop(0.3);
        s.wait = 1.2;
        return;
      }
      s.wait -= dt;
      if (s.wait > 0 || busy(a)) return;
      s.wait = 6 + Math.random() * 6;
      const r = Math.random();
      if (r < 0.55 && s.job !== 'idle') a.play(s.job, { fade: 0.4 });
      else {
        a.play(r < 0.75 ? 'think' : r < 0.9 ? 'lookout' : 'stretch', { fade: 0.4, hold: false });
        s.stop = 4;
      }
    },
  };
  // 主人公と同じ名前の「だれか」。体も装いも主人公そのまま
  // 主人公がいま着ている物をそのまま着て立つ。色だけが抜けて、鏡の裏から来たように見える
  const PALE = [0.42, 0.4, 0.52];
  const pale = (I, k) => {
    if (!I) return;
    I.over[0] = PALE[0];
    I.over[1] = PALE[1];
    I.over[2] = PALE[2];
    I.over[3] = k;
  };
  const DOPPEL = {
    model: 'hero',
    props: () => X.hero.models(G.player && G.player.equipment).slice(1),
    height: 1.74,
    foot: 0.42,
    turn: 6,
    setup(I, e, s) {
      I.gear = s;
      s.drawn = false;
      X.hero.dress(I, G.player.equipment);
      const r = X.actors && X.actors.get(G.player);
      if (r && r.I.model === I.model) I.pal.set(r.I.pal);
    },
    update(I, e, s, dt, t) {
      const k = 0.5 + 0.5 * Math.sin(t * 7) * Math.sin(t * 2.3);
      I.fade = 1;
      I.glow[0] = 0.12 + 0.08 * k;
      I.glow[1] = 0.08;
      I.glow[2] = 0.2 + 0.1 * k;
      I.glow[3] = 0.02;
      const r = X.actors.get(G.player); // 主人公が動くと、少し遅れて同じ構えをとる
      const on = !!(r && r.s.drawn);
      if (on !== s.drawn) {
        s.lag = (s.lag || 0) + dt;
        if (s.lag > 0.5) {
          s.lag = 0;
          s.drawn = on;
        }
      }
      X.hero.dress(I, G.player.equipment);
      const q = 0.5 + 0.06 * k;
      pale(I, q);
      pale(s.w, q);
      pale(s.w2, q);
      pale(s.sheath, q);
      pale(s.wear, q);
      pale(s.trinket, q);
    },
  };
  D.fake = e => (e.doppel ? DOPPEL : FAKE);

  // ======== 町に暮らす人(js/game/townlife.js)========
  // e.act: idle / run / walk / sweep / haul / sit / drill / puff / cheer / laugh / chat / gaze / watch
  const CARGO = { apple: ['fruit', 0xb8402e], orange: ['fruit', 0xd8892c], ore: ['ore'], fish: ['fish'] };
  const HOLD = { off: [0, -0.135, 0.515] }; // 背の留め具から見た、抱えた荷の場所
  const ACT = { sweep: 'job_sweep', haul: 'job_haul', sit: 'warm', chat: 'job_talk', watch: 'job_clasp', puff: 'wipebrow', cheer: 'kid_cheer', laugh: 'kid_laugh' };
  const DRILL = ['slash1', 'slash2', 'slash3'];
  // 子どもの服は、町ごとに色を変える
  const KIDS = {
    child_boy: [{ 4: 0x6a8a5a, 11: 0x5a4c3c, 2: 0x7a5434 }, { 4: 0x9a4a3c, 11: 0x3f4250, 2: 0x3a2c22 }, { 4: 0x4c6a94, 11: 0x6a5a44, 2: 0xb08048 }, { 4: 0x3f7f86, 11: 0xb09a72, 2: 0x5a3a28, 1: 0xd09a70 }],
    child_girl: [{ 4: 0xb05a4a, 11: 0xc88a5a, 2: 0xb08048 }, { 4: 0x6a5a94, 11: 0x8a6a7a, 2: 0x4a342a }, { 4: 0xc08a3a, 11: 0x7a5a48, 2: 0x8a4a34 }, { 4: 0x3f6f9a, 11: 0xd8cdb4, 2: 0x3a2c24, 1: 0xd8a47c }],
  };
  const TOWN_NO = { alba_town: 0, brenzal_town: 1, terce_town: 2, quinsia: 3 };
  const FOLK = {
    model: 'folk',
    props: () => ['folk_kit'],
    height: e => W.heightOf(e.look) + 0.05,
    foot: 0.32,
    hover: e => (e.role === 'sit' ? -0.035 : onDeck(e)),
    turn: e => (e.role === 'tag' ? 11 : 6),
    rest: 0.35,
    setup(I, e, s) {
      W.dress(I, e.look);
      const c = KIDS[e.look];
      if (c) {
        const p = { ...c[TOWN_NO[G.world.zoneId] || 0] };
        p[4] = W.dull(p[4], 0.2);
        p[11] = W.dull(p[11], 0.2);
        p[15] = p[2];
        I.setPalette(p);
      }
      s.vis = e.away ? 0 : 1;
      s.act = '';
      if (e.role === 'sweep') tool(I, 'broom', 'R');
      if (e.role === 'drill' && e.team.kids[0] === e) s.toy = tool(I, 'toy', 'R');
      if (e.role === 'carry') {
        const [g, hex] = CARGO[e.cargo] || CARGO.apple;
        s.box = kit(['crate', g]);
        if (s.box) {
          if (hex) s.box.setPalette({ 8: hex });
          I.attach(s.box, 'back', HOLD);
        }
      }
    },
    update(I, e, s, dt) {
      const a = I.anim;
      s.vis += ((e.away ? 0 : 1) - s.vis) * (1 - Math.exp(-2.5 * dt)); // 夕暮れに家へ帰り、朝にまた出てくる
      I.fade = s.vis > 0.98 ? 1 : s.vis; // 1 に届かないままだと、いつまでも網点が残る
      I.visible = s.vis > 0.03;
      if (!I.visible) return;
      if (e.act !== s.act) {
        const was = s.act;
        s.act = e.act;
        s.n = 0;
        s.wait = 0.3;
        const c = e.act === 'walk' && e.role === 'sweep' ? 'job_broom' : ACT[e.act];
        if (c) a.play(c, { fade: was ? 0.3 : 0 });
        else if (e.act !== 'drill') a.stop(0.25);
      }
      if (e.act === 'drill') { // 三つ振って、息をつく
        s.wait -= dt;
        if (s.wait <= 0) {
          const c = A.clips[DRILL[s.n % 3]];
          a.play(c.name, { fade: 0.08, dur: c.dur * 1.25 });
          s.wait = c.dur * 1.25 * 0.8 + (s.n % 3 === 2 ? 1.1 : 0);
          s.n++;
        }
      } else if (e.act === 'cheer' && !busy(a)) a.play('kid_cheer', { fade: 0.2 });
      else if (e.act === 'puff' && !busy(a)) a.play('wipebrow', { fade: 0.3 });
      else if (e.act === 'gaze') { // こちらを見て、いちど手を振る
        s.wait -= dt;
        if (s.wait < 0 && !s.n) {
          s.n = 1;
          a.play('hi_wave', { fade: 0.25 });
        }
      }
    },
  };
  D.folk = FOLK;

  // ======== 助っ人 ========
  const STYLE = { '剣士': 'sword', '魔法使い': 'staff', '格闘家': 'fist', '弓使い': 'bow' };
  D.ally = {
    model: 'folk',
    props: e => gearProps(STYLE[e.style] || 'sword'),
    height: heightBy,
    foot: 0.36,
    hover: onDeck,
    turn: 12,
    // 射撃・詠唱・打ち合いの間は敵のほうを向く
    yaw(e, s) {
      const t = e.target;
      if (t) s.yaw = Math.atan2(t.x - e.x, t.y - e.y);
      else if (s.speed > 0.4 && e.x !== s.lx) s.yaw = Math.atan2(e.x - s.lx, e.y - s.ly);
      s.lx = e.x;
      s.ly = e.y;
      return s.yaw === undefined ? 0 : s.yaw;
    },
    setup(I, e, s) {
      s.kind = STYLE[e.style] || 'sword';
      const look = lookOf(e.name, s.kind);
      W.dress(I, look);
      paint(I, e.name, e.clan, look === 'adv_mage_f');
      s.caped = capeOf(look);
      gear(I, s, s.kind);
      s.combo = 0;
      s.calm = 9;
      s.pull = s.bent = 0;
      s.cd = e.atkCd;
    },
    update(I, e, s, dt) {
      const a = I.anim;
      const g = s.g;
      const t = e.target;
      s.calm = t ? 0 : s.calm + dt;
      if (t && !s.drawn) arm(I, s, true);
      else if (!t && s.drawn && s.calm > 2.5) arm(I, s, false);
      if (!t || !g) return;
      // 次の一撃は atkCd が 0 になった時に出る。振りの当たる瞬間がそこへ来るように、少し前から動き始める
      const c = A.clips[g.cuts[s.combo % g.cuts.length]];
      const gap = e.style === '格闘家' ? 0.5 : 1.1;
      const rate = Math.min(1, (gap * 0.92) / c.dur);
      const lead = c.hit * rate;
      const reach = s.kind === 'staff' || s.kind === 'bow' ? 175 : 40;
      if (s.swing) {
        if (e.atkCd > s.cd) s.swing = false; // 放った
        else if (s.kind === 'bow') s.pull = 1 - clamp01(e.atkCd / (0.34 * rate));
      } else if (e.atkCd <= lead && Math.hypot(t.x - e.x, t.y - e.y) < reach) {
        s.lay = a.play(c.name, { fade: 0.06, dur: c.dur * rate, from: clampF((lead - Math.max(0, e.atkCd)) / rate / c.dur - 0.02) });
        s.combo++;
        s.swing = true;
      }
      if (s.lay) s.lay.low = s.speed > 1.2 ? 0.15 : 1; // 踏み込みながらでも足は走らせておく
      if (s.kind === 'bow' && s.w && X.weapons && X.weapons.bend) { // 弦を引き、放した瞬間に戻す
        if (!s.swing) s.pull = 0;
        if (s.pull !== s.bent) X.weapons.bend(s.w, s.pull);
        s.bent = s.pull;
        if (s.arrow) { // 矢は引き始めにつがえ、放した瞬間に弓から離れる(飛ぶ矢は fx_game.js)
          const on = s.swing && s.pull > 0.04;
          if (on && !s.arrow.owner) X.weapons.nock(s.w, s.arrow);
          else if (!on && s.arrow.owner) drop(s.arrow);
        }
      }
      s.cd = e.atkCd;
    },
  };
  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
  const clampF = v => (v < 0 ? 0 : v > 0.35 ? 0.35 : v);

  // ======== 知らない NPC ========
  const others = {};
  const stranger = e => {
    const h = hash(e.id || 'x') % 4;
    if (!others[h]) {
      npc(h, { look: ['adv_plain_m', 'adv_plain_f', 'adv_sword_m', 'adv_mage_m'][h], job: ['job_arms', 'job_clasp', 'job_behind', 'job_hips'][h], greet: 'hi_nod', extra: ['look', 'think'] }, others);
    }
    return others[h];
  };

  // ======== 先回りの組み立て ========
  // ゾーンに入る幕の裏で、そこにいる人の体を1人ずつ組み立てておく。間に合わなければ描画の合間に続ける
  const queue = [];
  const want = n => {
    if (W.list[n] && !W.made[n] && !queue.includes(n)) queue.push(n);
  };
  X.layer({
    name: 'people',
    order: 39,
    enter() {
      queue.length = 0;
      for (const e of G.world.entities) {
        if (e.kind === 'npc') {
          const d = D.npc[e.id] || stranger(e);
          if (d && d.look) want(d.look);
        } else if (e.kind === 'fake' && !e.doppel) want(lookOf(e.name, e.gearLook));
        else if (e.kind === 'folk') want(e.look);
      }
      for (const f of (G.player && G.player.friends) || []) want(lookOf(f.name, STYLE[f.style] || 'sword')); // 呼べばすぐ駆けつける人
    },
    pending: () => queue.length > 0 && X.models.state('folk') !== 'fail' && W.ahead(queue, 14),
    update() {
      if (queue.length) W.ahead(queue, 2);
    },
  });
})();
