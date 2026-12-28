'use strict';
// メニューの中身: 持ち物・装備・能力・技・依頼・地図・仲間・設定
// 骨組み(枠・タブ・滑る一覧・説明の板)は menu_kit.js、地図は menu_map.js、店と掲示板は menu_shop.js
G.menus = (() => {
  const K = G.Kit, T = G.Theme, C = T.C;
  const S = { tab: 'items', cat: 'all', gift: null, slot: 'weapon', tryId: null, questTab: 'now', petTab: 'pets', petSel: 0, sysTab: 'save', sheet: null, metas: null, metasT: 0, spent: null };
  const EQUIP = ['weapon', 'armor', 'acc'];
  const GIFT = ['food', 'material', 'potion'];
  const P = K.P, text = K.text;

  const TABS = [
    ['items', '持ち物', 'bag'], ['equip', '装備', 'sword'], ['stats', '能力', 'person'], ['skills', 'スキル', 'magic'],
    ['quests', '依頼', 'quest'], ['map', '地図', 'map'], ['pets', '仲間', 'paw'], ['system', '設定', 'gear'],
  ];
  const TITLE = { items: '持ち物', equip: '装備', stats: '能力', skills: 'スキル', quests: '依頼', map: '地図', pets: '仲間', system: '設定' };
  const ALIAS = { friends: 'pets' };

  const reset = () => { S.sheet = null; S.metas = null; S.cat = 'all'; S.gift = null; S.slot = 'weapon'; S.tryId = null; S.questTab = 'now'; S.petTab = 'pets'; S.sysTab = 'save'; S.spent = null; };
  const setTab = tab => { // どのタブも最初の画面から始まる
    reset(); S.tab = ALIAS[tab] || tab; if (tab === 'friends') S.petTab = 'friends';
    K.S.scrolls = {}; if (S.tab === 'map') G.MapPage.open();
  };
  const open = () => {
    K.opened(); setTab('items'); G.game.pushMode('menu'); G.audio.sfx('open');
    if (G.ui.tutorNote) G.ui.tutorNote('menu');
  };
  const openTab = tab => { open(); setTab(tab); };
  const exit = () => {
    const m = G.game.mode;
    S.sheet = null; G.audio.sfx('ui');
    if (S.tab === 'map') G.MapPage.drop(); // 大きな絵は閉じたら手放す(また開けば描き直す)
    G.game.popMode(['menu', 'shop', 'board'].includes(m) ? m : undefined);
  };
  // ひとつ戻る(「戻る」・Esc・M)。説明を開いていれば一覧へ、一覧なら画面を閉じる。✕ はいつでも画面ごと閉じる(exit)
  const back = () => { S.sheet = S.sheet && S.sheet.back; if (S.sheet) S.sheet.t0 = K.S.now; G.audio.sfx('ui'); };
  const close = () => { if (S.sheet) back(); else if (S.gift) S.gift = null; else exit(); };
  // キーボードの左右でタブを移る(main.js が毎コマ呼ぶ)
  const update = () => {
    if (G.game.mode !== 'menu' || S.sheet) return;
    const d = (G.input.pressed('right') ? 1 : 0) - (G.input.pressed('left') ? 1 : 0);
    if (d) { const i = TABS.findIndex(t => t[0] === S.tab); setTab(TABS[(i + d + TABS.length) % TABS.length][0]); G.audio.sfx('ui'); }
  };

  // build() が説明の板の中身を返す。null なら(使い切った等)自動でひとつ戻る
  const openSheet = (build, back_ = null) => { S.sheet = { build, back: back_, t0: K.S.now }; G.audio.sfx('ui'); };
  const drawSheet = ctx => {
    while (S.sheet) {
      const d = S.sheet.build();
      if (d) {
        // できることを実行したら板を閉じる(stay は開いたまま)
        const acts = (d.acts || []).map(a => ({ kind: 'go', ...a, fn: () => { if (!a.stay) S.sheet = S.sheet && S.sheet.back; a.fn(); } }));
        K.sheet(ctx, { ...d, acts }, S.sheet.t0, back);
        return true;
      }
      S.sheet = S.sheet.back;
    }
    return false;
  };

  // ======== 品物の読み方 ========
  const STAT = { STR: '筋力', DEX: '器用', AGI: '敏捷', TEC: '技量', VIT: '耐久', LUC: '幸運' };
  const KIND = { weapon: '武器', armor: '防具', acc: '装飾', food: '食べ物', potion: '薬', scroll: 'スキル書', tome: '魔導書', material: '素材', key: '大事なもの' };
  const WTYPE = { sword: '剣', dual: '双刃', fist: '拳', spear: '槍', bow: '弓' };
  const st = n => `${G.U.fmt(n)} st`;
  const mods = it => Object.entries(it.mods || {}).map(([k, v]) => `${STAT[k] || k} ${v > 0 ? '+' : ''}${v}`);
  // その品物が何をしてくれるか、ひと目の1行
  const effect = it => {
    const out = [];
    if (it.atk) out.push(`攻撃 ${it.atk}`);
    if (it.defense) out.push(`防御 ${it.defense}`);
    if (it.hunger) out.push(`満腹度 +${it.hunger}`);
    if (it.hp) out.push(`体力 +${it.hp}`);
    if (it.mp) out.push(`魔力 +${it.mp}`);
    if (it.cure) out.push(it.cure === 'poison' ? '毒を治す' : '状態異常を治す');
    out.push(...(it.mods && Object.keys(it.mods).length === 6 ? [`全能力 +${it.mods.STR}`] : mods(it)));
    if (it.type === 'scroll' && G.DATA.skills[it.skillId]) out.push(`スキル「${G.DATA.skills[it.skillId].name}」を覚える`);
    if (it.type === 'tome') out.push(`${G.Magic.ELEMENTS[it.element].name}の魔法を覚える`);
    if (it.type === 'material') out.push(`ひとつ ${st(Math.floor(it.price / 2))} で売れる`);
    if (it.type === 'key') out.push('持っているだけでよい');
    return out.join('  ');
  };
  const learned = it => (it.type === 'scroll' && G.player.skillsKnown.includes(it.skillId)) || (it.type === 'tome' && G.player.elements.includes(it.element));
  // その品物にいちばん合う行動をひとつ。why があれば今はできない理由
  const deed = id => {
    const p = G.player, it = G.DATA.items[id];
    const heals = (it.hp && p.hp < p.hpMax) || (it.mp && p.mp < p.mpMax) || (it.cure && p.statusEf[it.cure]);
    if (it.type === 'food') return { label: '食べる', icon: 'food', why: p.hunger > 99 && !heals ? 'いまは満腹' : '' };
    if (it.type === 'potion') return { label: '飲む', icon: 'potion', why: heals ? '' : it.cure ? '毒はない' : it.hp ? '体力は満タン' : '魔力は満タン' };
    if (it.type === 'scroll' || it.type === 'tome') return { label: '読む', icon: it.type === 'tome' ? 'book' : 'scroll', why: learned(it) ? 'もう覚えている' : '' };
    if (EQUIP.includes(it.type)) return { label: '装備', icon: it.type };
    return null;
  };

  // ---- 装備の数字: いまの体と、付け替えたあとの体を比べる ----
  const derive = eq => {
    const p = G.player, q = Object.create(p, { equipment: { value: eq } }), s = q.stats;
    const w = eq.weapon && G.DATA.items[eq.weapon], prof = p.proficiency[w ? w.wtype : 'fist'] || 0;
    return {
      power: Math.round((w ? w.atk : 4) * (1 + s.STR * 0.022) * (0.7 + 0.45 * prof / 100) * 2),
      swing: Math.round(100 / G.Combat.swingMul(w)), def: q.armorTotal(), hp: q.hpMax, mp: q.mpMax, stm: q.stmMax,
      speed: Math.round(100 * (1 + s.AGI * 0.012)), crit: Math.round(5 + s.LUC * 0.2), critMul: Math.round((1.5 + s.DEX * 0.01) * 100) / 100,
    };
  };
  const NUMS = [['power', '攻撃'], ['swing', '手数', v => `${v}%`], ['def', '防御'], ['hp', '体力'], ['speed', '足の速さ', v => `${v}%`], ['crit', '会心率', v => `${v}%`], ['mp', '魔力'], ['stm', 'スタミナ'], ['critMul', '会心の重さ', v => `×${v}`]];
  // changed: 変わる所だけ。all: 決まった6つ+変わる所
  const compare = (slot, id, mode) => {
    const p = G.player, a = derive(p.equipment), b = derive({ ...p.equipment, [slot]: id });
    const round = v => Math.round(v * 100) / 100;
    const rows = NUMS.map(([k, label, f], i) => ({ label, a: a[k], b: b[k], f: v => (f || String)(round(v)), i, on: a[k] !== b[k] }));
    if (mode === 'changed') return rows.filter(r => r.on);
    const six = rows.slice(0, 6), extra = rows.slice(6).filter(r => r.on);
    for (const e of extra) { const j = six.map(r => r.on).lastIndexOf(false); if (j >= 0) six[j] = e; }
    return six;
  };
  const slotFor = it => {
    if (it.type !== 'acc') return it.type;
    const p = G.player, free = ['acc1', 'acc2'].filter(s => !p.curse.sealed.includes(s));
    return free.find(s => !p.equipment[s]) || free[0] || 'acc1';
  };
  const worth = it => { const m = Object.values(it.mods || {}).reduce((s, v) => s + v, 0); return it.type === 'weapon' ? it.atk / G.Combat.swingMul(it) + m * 0.5 : (it.defense || 0) + m; };
  // いま身に付けているものと比べた矢印 [上がる?, 差]
  const better = id => {
    const it = G.DATA.items[id];
    if (!EQUIP.includes(it.type)) return 0;
    const cur = G.DATA.items[G.player.equipment[slotFor(it)]];
    return Math.sign(worth(it) - (cur ? worth(cur) : 0));
  };
  const arrow = (ctx, x, y, up) => {
    ctx.beginPath();
    if (up > 0) { ctx.moveTo(x, y + 4); ctx.lineTo(x + 5, y - 4); ctx.lineTo(x + 10, y + 4); } else { ctx.moveTo(x, y - 4); ctx.lineTo(x + 5, y + 4); ctx.lineTo(x + 10, y - 4); }
    ctx.closePath(); ctx.fillStyle = up > 0 ? C.teal : C.coral; ctx.fill();
  };

  const nearNpc = () => (G.player ? G.world.near(G.player.x, G.player.y, 66, e => e.kind === 'npc' && !e.dead)[0] : null);
  // 説明文。数字は効き目の行に出ているので、文の中の「(満腹度+25)」や「HPを60回復する」は省く
  const about = it => (/^(HP|MP)を\d+回復する$/.test(it.desc) ? '' : it.desc.replace(/\([^)]*[+＋]\d[^)]*\)/g, ''));
  const itemLines = it => {
    const p = G.player, out = [{ t: about(it), color: C.dim }].filter(l => l.t);
    if (EQUIP.includes(it.type)) {
      if (it.reqSTR) { const have = p.stats.STR + p.level - 1, okay = have >= it.reqSTR; out.push({ t: okay ? `重さも扱える(必要な筋力 ${it.reqSTR})` : `重くて振りが遅くなる。「能力」で筋力を上げるとよい(必要 ${it.reqSTR}、いま ${have})`, color: okay ? C.dim : C.coral, icon: okay ? 'check' : 'warn' }); }
    } else if (it.type === 'food' || it.type === 'potion') {
      const now = [it.hp && `体力 ${Math.ceil(p.hp)}/${p.hpMax}`, it.mp && `魔力 ${Math.ceil(p.mp)}/${p.mpMax}`, it.hunger && `満腹度 ${Math.round(p.hunger)}/100`].filter(Boolean);
      if (now.length) out.push({ t: `いま  ${now.join('  ')}`, icon: 'heart' });
    } else if (it.type === 'scroll' && G.DATA.skills[it.skillId]) {
      out.push({ t: G.DATA.skills[it.skillId].desc });
      if (learned(it)) out.push({ t: 'このスキルはもう覚えている', color: C.teal, icon: 'check' });
    } else if (it.type === 'tome') {
      out.push({ t: G.Magic.ELEMENTS[it.element].desc });
      if (learned(it)) out.push({ t: 'この属性はもう覚えている', color: C.teal, icon: 'check' });
    }
    if (GIFT.includes(it.type)) out.push({ t: '人のそばでメニューを開くと贈れる。好物なら仲がぐっと深まる', icon: 'give', color: C.dim });
    return out;
  };
  const kindLine = it => `${KIND[it.type] || ''}${it.type === 'weapon' ? `(${WTYPE[it.wtype] || ''})` : ''}`;
  const heroView = eq => (x, y, w, h) => {
    K.body(null_, 'sheethero', x, y, w, h, { key: 'hero', e: { kind: 'player', equipment: eq }, floor: 0.8, yaw: 0.35, zoom: h < 200 ? 1.5 : 1.05, focus: h < 200 ? 0.62 : undefined, fight: true });
    K.turnHint(null_, x + w / 2, y + h - 8);
  };
  let null_ = null; // いま描いている紙(板の窓の中で使う)

  // 品物の説明。装備なら、身に付けた姿と変わる数字も見せる
  const itemCard = (id, o = {}) => {
    const it = G.DATA.items[id], eq = EQUIP.includes(it.type), slot = eq && slotFor(it), cur = eq && G.DATA.items[G.player.equipment[slot]];
    const same = eq && G.player.equipment[slot] === id;
    return {
      title: it.name, kind: kindLine(it), lead: [effect(it)],
      pic: (x, y, s) => K.itemPic(null_, id, x, y, s),
      view: eq && o.view !== false ? heroView({ ...G.player.equipment, [slot]: id }) : null,
      rows: eq && !same ? compare(slot, id, 'changed').slice(0, 6) : [],
      lines: [eq && !same && { t: cur ? `いまの${G.Items.slotName(slot)}「${cur.name}」と比べた数字` : `いま${G.Items.slotName(slot)}は空いている`, color: C.gold, icon: it.type }, ...itemLines(it)],
    };
  };
  const itemSheet = id => () => {
    const it = G.DATA.items[id], qty = G.Items.count(id);
    if (!it || !qty) return null;
    const acts = [], npc = G.Social.gift && GIFT.includes(it.type) && nearNpc(), d = deed(id);
    if (d) acts.push({ label: d.why || (EQUIP.includes(it.type) ? '装備する' : d.label), icon: d.icon, off: !!d.why, fn: () => useItem(id) });
    if (npc) acts.push({ label: '贈る', icon: 'give', kind: 'main', fn: () => G.Social.gift(npc, id) });
    if (it.type !== 'key' && it.price) acts.push({ label: '捨てる', icon: 'trash', kind: 'ghost', stay: true, fn: () => openSheet(discardSheet(id), S.sheet) });
    const c = itemCard(id);
    return { ...c, kind: `${c.kind}  持っている数 ${qty}`, acts };
  };
  const discardSheet = id => () => {
    const it = G.DATA.items[id], qty = G.Items.count(id);
    if (!qty) return null;
    const drop = n => () => { G.Items.remove(id, n); G.ui.toast(`${it.name}を${n}つ捨てた`); if (S.sheet && !G.Items.count(id)) S.sheet = null; };
    return {
      title: `${it.name}を捨てる`, pic: (x, y, s) => K.itemPic(null_, id, x, y, s),
      lines: [{ t: '捨てたものは戻らない。', color: C.coral, icon: 'warn' }, { t: `店で売れば、ひとつ ${st(Math.floor(it.price / 2))} になる。`, icon: 'coin' }, `いま${qty}つ持っている。`],
      acts: [{ label: '1つ捨てる', kind: 'danger', fn: drop(1) }, ...(qty > 1 ? [{ label: `全部捨てる(${qty})`, kind: 'danger', fn: drop(qty) }] : [])],
    };
  };
  const useItem = id => {
    const it = G.DATA.items[id];
    if (!G.Items.use(id)) return;
    if (it.type === 'scroll') {
      const at = G.player.hotbar.indexOf(it.skillId); // 空きがあれば、覚えた時に枠へ入っている
      K.party(id, G.DATA.skills[it.skillId].name, at >= 0 ? `新しいスキルを覚えた。枠${at + 1}に入れたので、すぐ使える` : '新しいスキルを覚えた。「スキル」で枠に入れると使える');
    }
    else if (it.type === 'tome') K.party(id, `${G.Magic.ELEMENTS[it.element].name}の魔法`, '新しい属性を覚えた');
  };

  // ======== 持ち物 ========
  const CATS = [['all', 'すべて', null], ['use', '食・薬', 'potion'], ['gear', '装備', 'sword'], ['book', '書', 'scroll'], ['etc', 'その他', 'material']];
  const GROUP = { food: 'use', potion: 'use', weapon: 'gear', armor: 'gear', acc: 'gear', scroll: 'book', tome: 'book', material: 'etc', key: 'etc' };
  const HEADS = { use: ['食べる・飲む', 'potion'], gear: ['身に付ける', 'armor'], book: ['読んで覚える', 'scroll'], etc: ['売る・贈る・取っておく', 'material'] };
  const itemRow = (ctx, id, x, y, w, h, o) => {
    const it = G.DATA.items[id], size = h - 14, act = o.act, aw = act ? act.w || 78 : 0;
    K.card(ctx, x, y, w, h, { fn: o.open, on: o.on });
    K.itemPic(ctx, id, x + 7, y + 7, size, { dim: o.dim });
    const tx = x + size + 18, tw = w - size - 26 - (aw ? aw + 10 : 0), f = T.font(15, 'bold');
    const q = o.qty > 1 ? `×${o.qty}` : '', qw = q ? T.width(ctx, q, T.font(13, 'bold')) + 6 : 0, up = o.up || 0;
    const nw = Math.min(tw - qw - (up ? 14 : 0), T.width(ctx, it.name, f));
    text(ctx, it.name, tx, y + h / 2 - 5, { size: 15, weight: 'bold', max: tw - qw - (up ? 14 : 0) });
    if (q) text(ctx, q, tx + nw + 6, y + h / 2 - 5, { size: 13, weight: 'bold', color: C.gold });
    if (up) arrow(ctx, tx + nw + qw + 5, y + h / 2 - 10, up);
    const ax = nw + qw + (up ? 24 : 8); // 名前の右の小さな札(入りきるときだけ)
    if (o.tag && ax + T.width(ctx, o.tag, T.font(11, 'bold')) <= tw) text(ctx, o.tag, tx + ax, y + h / 2 - 6, { size: 11, weight: 'bold', color: o.subColor || C.teal });
    const sub = o.sub || effect(it), sz = T.width(ctx, sub, T.font(12.5)) > tw ? 11 : 12.5;
    text(ctx, sub, tx, y + h / 2 + 16, { size: sz, color: o.subColor || C.teal, max: tw });
    if (act) K.btn(ctx, x + w - aw - 8, y + (h - 44) / 2, aw, 44, { size: 14, kind: 'go', ...act });
  };
  const drawItems = (ctx, y0) => {
    const p = G.player, npc = G.Social.gift && nearNpc();
    if (S.gift && (!npc || npc.id !== S.gift)) S.gift = null;
    let y = y0;
    const all = Object.keys(p.inventory).filter(id => G.DATA.items[id]);
    if (S.gift) {
      K.card(ctx, P.x, y, P.bw, 56, { line: 'rgba(232,196,106,.7)' });
      K.face(ctx, 'npc', npc.id, P.x + 6, y + 6, 44);
      text(ctx, `${T.plain ? T.plain(npc.def.name) : npc.def.name}に贈る`, P.x + 60, y + 25, { size: 15, weight: 'bold', color: C.gold, max: P.bw - 160 });
      text(ctx, '好物なら、仲がぐっと深まる', P.x + 60, y + 43, { size: 12, color: C.dim, max: P.bw - 160 });
      K.btn(ctx, P.x + P.bw - 92, y + 6, 84, 44, { label: 'やめる', kind: 'ghost', size: 14, fn: K.go(() => { S.gift = null; }) });
      y += 64;
    } else {
      const cw = P.wide ? Math.min(P.bw, 520) : P.bw;
      K.segs(ctx, P.x, y, cw, CATS, S.cat, id => { S.cat = id; K.S.scrolls = {}; G.audio.sfx('ui'); });
      y += K.TAP + 8;
    }
    const shown = all.filter(id => (S.gift ? GIFT.includes(G.DATA.items[id].type) : S.cat === 'all' || GROUP[G.DATA.items[id].type] === S.cat));
    const cols = P.wide ? 2 : 1, w = (P.bw - 8 * (cols - 1)) / cols, rh = P.wide ? 60 : 66;
    if (!shown.length) { empty(ctx, 'bag', all.length ? 'この種類の品物は持っていない' : 'まだ何も持っていない', '宝箱・店・倒した敵から手に入る', y); return; }
    K.scroll(ctx, 'items', P.x, y, P.bw, P.bottom - y, (sy, see) => {
      const grid = (ids, gy) => {
        ids.forEach((id, i) => {
          const x = P.x + (i % cols) * (w + 8), ry = gy + Math.floor(i / cols) * (rh + 7), it = G.DATA.items[id];
          if (!see(ry, rh)) return;
          if (S.gift) {
            const fav = G.Social.tier(S.gift) > 0 && G.Social.likes && G.Social.likes(S.gift, id);
            itemRow(ctx, id, x, ry, w, rh, { qty: p.inventory[id], sub: fav ? '好物！ とても喜ばれる' : it.type === 'food' ? '食べ物は喜ばれやすい' : effect(it) || about(it), subColor: fav ? C.gold : C.dim, open: () => openSheet(itemSheet(id)), act: { label: '贈る', icon: 'give', kind: 'main', w: 84, fn: () => G.Social.gift(npc, id) } });
            return;
          }
          const d = deed(id);
          itemRow(ctx, id, x, ry, w, rh, {
            qty: p.inventory[id], up: better(id), open: () => openSheet(itemSheet(id)), dim: false,
            sub: d && d.why ? `${effect(it)}` : null, act: d && (d.why ? { label: d.why, off: true, kind: 'ghost', size: 11, w: 96, weight: '' } : { label: d.label, icon: P.wide || w > 340 ? d.icon : null, w: w > 340 ? 92 : 78, fn: () => useItem(id) }),
          });
        });
        return gy + Math.ceil(ids.length / cols) * (rh + 7);
      };
      let gy = sy + 2;
      if (npc && !S.gift && (S.cat === 'all' || S.cat === 'use' || S.cat === 'etc') && all.some(id => GIFT.includes(G.DATA.items[id].type))) {
        const fn = K.go(() => { S.gift = npc.id; K.S.scrolls = {}; });
        K.card(ctx, P.x, gy, P.bw, 56, { line: 'rgba(232,196,106,.6)', fn });
        K.face(ctx, 'npc', npc.id, P.x + 6, gy + 6, 44);
        text(ctx, `${npc.def.name}がそばにいる`, P.x + 60, gy + 24, { size: 14, weight: 'bold', max: P.bw - 190 });
        text(ctx, '品物を贈ると仲が深まる', P.x + 60, gy + 42, { size: 12, color: C.dim, max: P.bw - 190 });
        K.btn(ctx, P.x + P.bw - 122, gy + 6, 114, 44, { label: '贈り物', icon: 'give', kind: 'main', size: 14, fn });
        gy += 66;
      }
      if (S.gift || S.cat !== 'all') return grid(sortItems(shown), gy);
      for (const g of ['use', 'gear', 'book', 'etc']) {
        const ids = sortItems(shown.filter(id => GROUP[G.DATA.items[id].type] === g));
        if (!ids.length) continue;
        gy = grid(ids, K.head(ctx, P.x, gy, P.bw, HEADS[g][0], { icon: HEADS[g][1] })) + 6;
      }
      return gy;
    });
  };
  const ORDER = ['potion', 'food', 'weapon', 'armor', 'acc', 'scroll', 'tome', 'material', 'key'];
  const sortItems = ids => ids.slice().sort((a, b) => {
    const A = G.DATA.items[a], B = G.DATA.items[b];
    return ORDER.indexOf(A.type) - ORDER.indexOf(B.type) || (learned(A) ? 1 : 0) - (learned(B) ? 1 : 0) || (EQUIP.includes(A.type) ? worth(B) - worth(A) : 0);
  });
  const empty = (ctx, icon, a, b, y = P.top) => {
    const cy = y + (P.bottom - y) * 0.38, cx = P.x + P.bw / 2;
    T.icon(ctx, icon, cx, cy - 26, 46, 'rgba(214,188,122,.7)');
    text(ctx, a, cx, cy + 20, { size: 15, weight: 'bold', align: 'center', shadow: 0.8 });
    let ly = cy + 44;
    for (const l of K.wrap(ctx, b, Math.min(P.bw - 30, 420), 13)) { text(ctx, l, cx, ly, { size: 13, color: C.dim, align: 'center', shadow: 0.8 }); ly += 21; }
    return ly;
  };

  // ======== 装備 ========
  const SLOTS = ['weapon', 'armor', 'acc1', 'acc2'];
  const drawEquip = (ctx, y0) => {
    const p = G.player, sealed = s => p.curse.sealed.includes(s);
    const type = S.slot.startsWith('acc') ? 'acc' : S.slot, cur = p.equipment[S.slot];
    if (S.tryId && !G.Items.count(S.tryId)) S.tryId = null;
    const eq = { ...p.equipment, [S.slot]: S.tryId || cur };
    const full = P.bottom - y0, stH = P.wide ? Math.min(full, Math.min(330, P.bw * 0.44) * 1.4) : K.clamp(full * 0.44, 168, 280), stW = P.wide ? Math.min(330, P.bw * 0.44) : P.bw;
    const ts = P.wide ? 56 : full < 440 ? 54 : 60, x0 = P.x;
    // 主人公
    K.body(ctx, 'hero', x0 + ts + 4, y0, stW - ts * 2 - 8, stH, { key: 'hero', e: { kind: 'player', equipment: eq }, floor: 1, yaw: 0.42, zoom: 1.04, fight: true });
    K.turnHint(ctx, x0 + stW / 2, y0 + stH - 6);
    SLOTS.forEach((slot, i) => {
      const right = i > 1, it = G.DATA.items[p.equipment[slot]], on = S.slot === slot, step = Math.min(ts + 26, (stH - 4) / 2);
      const x = right ? x0 + stW - ts : x0, y = y0 + 2 + (i % 2) * step;
      const fn = K.go(() => { S.slot = slot; S.tryId = null; K.S.scrolls = {}; });
      K.card(ctx, x, y, ts, ts, { fn, on, fill: 'rgba(12,18,32,.72)' });
      if (it) K.itemPic(ctx, it.id, x + 3, y + 3, ts - 6, { tile: false }); else T.icon(ctx, ['sword', 'armor', 'acc', 'acc'][i], x + ts / 2, y + ts / 2, 26, 'rgba(244,239,226,.32)');
      if (sealed(slot)) { T.round(ctx, x, y, ts, ts, 12); ctx.fillStyle = 'rgba(70,30,110,.55)'; ctx.fill(); T.icon(ctx, 'lock', x + ts / 2, y + ts / 2, 24, C.violet); }
      text(ctx, G.Items.slotName(slot), x + ts / 2, y + ts + 13, { size: 11, weight: on ? 'bold' : '', color: on ? C.gold : C.dim, align: 'center', shadow: 0.8 });
    });
    if (S.tryId) { const s = '試着中', w = T.width(ctx, s, T.font(12, 'bold')) + 20; T.panel(ctx, x0 + stW / 2 - w / 2, y0 + 2, w, 22, { r: 11, fill: 'rgba(20,60,60,.8)', line: C.teal }); text(ctx, s, x0 + stW / 2, y0 + 17, { size: 12, weight: 'bold', color: '#d9fff7', align: 'center' }); }
    // 数字
    const lx = P.wide ? x0 + stW + 14 : x0, lw = P.wide ? P.bw - stW - 14 : P.bw;
    let y = P.wide ? y0 : y0 + stH + 6;
    K.diffRows(ctx, compare(S.slot, S.tryId || cur || null, 'six'), lx, y, lw, 6, 44);
    y += 52;
    // 付け替える候補
    const own = Object.keys(p.inventory).filter(id => G.DATA.items[id] && G.DATA.items[id].type === type).sort((a, b) => worth(G.DATA.items[b]) - worth(G.DATA.items[a]));
    const w0 = G.DATA.items[eq.weapon], wt = w0 ? w0.wtype : 'fist';
    y = K.head(ctx, lx, y, lw, `${KIND[type]}を選ぶ`, { icon: type === 'weapon' ? 'sword' : type, right: type === 'weapon' ? `${WTYPE[wt]}の習熟 ${Math.floor(p.proficiency[wt] || 0)}` : '' }) + 2;
    if (sealed(S.slot)) { K.para(ctx, 'この枠は呪印に封じられていて、付け外しできない。代わりに足が速くなっている。', lx + 4, y + 14, lw - 8, { color: C.violet, shadow: 0.8 }); return; }
    K.scroll(ctx, 'equip', lx, y, lw, P.bottom - y, (sy, see) => {
      let ry = sy;
      const rh = 58, best = own.length && worth(G.DATA.items[own[0]]) > (cur ? worth(G.DATA.items[cur]) : 0) ? own[0] : null;
      if (cur) {
        if (see(ry, rh)) itemRow(ctx, cur, lx, ry, lw, rh, { on: !S.tryId, open: K.go(() => { S.tryId = null; }), act: { label: '外す', kind: 'ghost', w: 78, fn: () => { S.tryId = null; G.Items.unequip(S.slot); } }, tag: '装備中', sub: effect(G.DATA.items[cur]), subColor: C.gold });
        ry += rh + 7;
      }
      for (const id of own) {
        if (see(ry, rh)) {
          const it = G.DATA.items[id], up = Math.sign(worth(it) - (cur ? worth(G.DATA.items[cur]) : 0)), heavy = G.Combat.tooHeavy(it);
          itemRow(ctx, id, lx, ry, lw, rh, {
            on: S.tryId === id, up, qty: p.inventory[id], open: K.go(() => { S.tryId = S.tryId === id ? null : id; }),
            tag: heavy ? '重い' : id === best ? 'いちばん強い' : '', sub: effect(it), subColor: heavy ? '#ffb39e' : C.teal,
            act: { label: '装備', icon: lw > 340 ? 'check' : null, w: lw > 340 ? 92 : 78, fn: () => { G.Items.equip(id, S.slot); S.tryId = null; if (G.gfx && G.gfx.stage && K.live) G.gfx.stage.act('hero', type === 'weapon' ? 'draw' : 'nod'); } },
          });
        }
        ry += rh + 7;
      }
      if (!own.length) ry = K.para(ctx, `ほかの${KIND[type]}は持っていない。店・宝箱・依頼の報酬で手に入る。`, lx + 4, ry + 18, lw - 8, { color: C.dim, shadow: 0.8 });
      return ry;
    });
  };

  // ======== 能力 ========
  const STATS = [
    ['STR', '一撃と、重い武器を扱う力', () => '攻撃 +2.2%'], ['DEX', '会心と、背後への一撃が重い', () => '会心の重さ +0.01'],
    ['AGI', '足が速くなり、回避が楽になる', () => '速さ +1.2%'], ['TEC', '武器に早く慣れ、魔力が増える', () => '魔力 +3'],
    ['VIT', '体力が増え、受ける傷が浅くなる', () => '体力 +5'], ['LUC', '会心と、落とし物の幸運', () => '会心率 +0.2%'],
  ];
  const drawStats = (ctx, y0) => {
    const p = G.player, s = p.stats, So = G.Social, need = 20 + p.level * p.level * 8;
    const full = P.bottom - y0, bodyW = P.wide ? Math.min(230, P.bw * 0.3) : Math.min(150, P.bw * 0.4), bodyH = P.wide ? Math.min(full, bodyW * 2.1) : K.clamp(full * 0.38, 150, 220);
    K.body(ctx, 'hero', P.x, y0, bodyW, bodyH, { key: 'hero', e: { kind: 'player', equipment: p.equipment }, floor: 1, yaw: 0.3, zoom: 1 });
    K.turnHint(ctx, P.x + bodyW / 2, y0 + bodyH - 6);
    const ix = P.x + bodyW + 12, iw = P.bw - bodyW - 12, cw = iw;
    let y = y0 + 24;
    const room = cw - 64; // 長い名前は、入りきるまで字を小さくする
    let ns = 22;
    while (ns > 11 && T.spaced(ctx, p.name, T.font(ns, 'bold', 'mincho'), 1) > room) ns--;
    text(ctx, p.name, ix, y, { size: ns, weight: 'bold', face: 'mincho', spacing: 1, max: room + 1, shadow: 0.8 });
    text(ctx, `Lv.${p.level}`, ix + cw, y, { size: 17, weight: 'bold', color: C.gold, align: 'right', shadow: 0.8 });
    y += 20;
    text(ctx, `『${So.titleName()}』`, ix - 4, y, { size: 13, color: C.gold, max: cw, shadow: 0.8 });
    y += 12;
    const bars = [['体力', p.hp, p.hpMax, C.hp], ['魔力', p.mp, p.mpMax, C.mp], ['スタミナ', p.stm, p.stmMax, C.stm], ['次のLvまで', p.exp, need, C.exp]];
    const two = P.wide ? 2 : 1, bh = K.clamp((bodyH - 60) / 4, 23, 32), barW = (cw - 14 * (two - 1)) / two; // 横の画面では2列
    bars.forEach(([label, v, m, color], i) => {
      const by = y + Math.floor(i / two) * bh, bx = ix + (i % two) * (barW + 14);
      text(ctx, label, bx, by + 11, { size: 11, color: C.dim, shadow: 0.8 });
      text(ctx, i === 3 ? `あと ${G.U.fmt(Math.max(0, Math.ceil(m - v)))}` : `${Math.ceil(v)} / ${m}`, bx + barW, by + 11, { size: 12, weight: 'bold', align: 'right', shadow: 0.8 });
      T.bar(ctx, bx, by + 15, barW, 5, v / m, { color });
    });
    const sx = P.wide ? ix : P.x, sw = P.wide ? iw : P.bw, sy0 = P.wide ? y + bh * 2 + 6 : y0 + bodyH + 8;
    K.scroll(ctx, 'stats', sx, sy0, sw, P.bottom - sy0, (sy, see) => {
      let ry = K.head(ctx, sx, sy + 2, sw, p.statPoints ? `あと ${p.statPoints} ポイント、好きな能力に振れる` : '能力', { icon: 'star', color: p.statPoints ? C.teal : C.gold, right: p.statPoints ? '' : 'Lvが上がると3ポイント' });
      const cols = sw > 460 ? 2 : 1, w = (sw - 8 * (cols - 1)) / cols, rh = 54;
      STATS.forEach(([k, desc, gain], i) => {
        const x = sx + (i % cols) * (w + 8), yy = ry + Math.floor(i / cols) * (rh + 6), can = p.statPoints > 0;
        if (!see(yy, rh)) return;
        K.card(ctx, x, yy, w, rh);
        const glow = S.spent && S.spent.k === k ? 1 - T.ease((K.S.now - S.spent.t) / 0.7) : 0;
        if (glow > 0) { T.round(ctx, x, yy, w, rh, 12); ctx.fillStyle = `rgba(127,224,208,${0.35 * glow})`; ctx.fill(); }
        text(ctx, STAT[k], x + 12, yy + 23, { size: 15, weight: 'bold' });
        text(ctx, String(s[k]), x + 52, yy + 24, { size: 20, weight: 'bold', color: C.gold });
        const nw = T.width(ctx, String(s[k]), T.font(20, 'bold')), more = s[k] - p.base[k];
        if (more) text(ctx, `装備など ${more > 0 ? '+' : ''}${more}`, x + 60 + nw, yy + 23, { size: 11, color: more > 0 ? C.teal : C.coral });
        else if (can) text(ctx, gain(), x + 60 + nw, yy + 23, { size: 11, color: C.teal, max: w - nw - 120 });
        text(ctx, desc, x + 12, yy + 43, { size: 12, color: C.dim, max: w - (can ? 74 : 20) });
        if (can) K.btn(ctx, x + w - 54, yy + 5, 46, 44, { icon: 'plus', iconSize: 20, kind: 'go', pad: 4, fn: () => { p.base[k]++; p.statPoints--; S.spent = { k, t: K.S.now }; G.audio.sfx('level'); if (K.live) G.gfx.stage.act('hero', 'nod'); } });
      });
      ry += Math.ceil(6 / cols) * (rh + 6) + 8;
      ry = K.head(ctx, sx, ry, sw, '戦いの数字', { icon: 'attack' });
      const d = derive(p.equipment), cell = [['攻撃', d.power], ['手数', `${d.swing}%`], ['防御', d.def], ['足の速さ', `${d.speed}%`], ['会心率', `${d.crit}%`], ['会心の重さ', `×${d.critMul}`]].map(([label, v]) => ({ label, a: 0, b: 0, f: () => String(v) }));
      const cc = sw > 460 ? 6 : 3;
      K.diffRows(ctx, cell, sx, ry, sw, cc, 44); ry += Math.ceil(6 / cc) * 48 + 10;
      ry = K.head(ctx, sx, ry, sw, '武器の習熟', { icon: 'sword', right: '使うほど上がり、攻撃が強くなる' });
      Object.entries(p.proficiency).forEach(([k, v]) => {
        if (see(ry, 26)) {
          T.icon(ctx, T.has(k) ? k : 'sword', sx + 14, ry + 12, 18, C.dim);
          text(ctx, WTYPE[k] || k, sx + 30, ry + 17, { size: 13, shadow: 0.8 });
          T.bar(ctx, sx + 74, ry + 9, sw - 120, 6, v / 100, { color: C.blue });
          text(ctx, Math.floor(v), sx + sw - 6, ry + 17, { size: 13, weight: 'bold', align: 'right', shadow: 0.8 });
        }
        ry += 28;
      });
      ry = K.head(ctx, sx, ry + 8, sw, '名と縁', { icon: 'crown' });
      const clan = So.clan && So.CLANS[So.clan], names = { hp: '体力' };
      const grown = Object.entries(p.growthGained || {}).filter(([, v]) => v > 0).map(([k, v]) => `${STAT[k] || names[k] || k}+${v}`).join('  ');
      const info = [
        ['名声', `${So.fame}${So.infamy ? `  (悪名 ${So.infamy})` : ''}`, C.ivory], ['倒した敵', `${G.U.fmt(p.kills)}体`, C.ivory],
        ['クラン', clan ? `${So.clan}  ${clan.perk}` : '入っていない(各街にいる勧誘の人と話すと入れる)', clan ? C.violet : C.dim],
        p.curse.level && ['呪印', `Lv${p.curse.level}  ${p.curse.sealed.map(G.Items.slotName).join('・')}を封印  敏捷 +${p.curse.sealed.length * 15}%`, C.violet],
        grown && ['行動で育った', grown, C.teal],
      ].filter(Boolean);
      for (const [a, b, color] of info) {
        text(ctx, a, sx + 4, ry + 16, { size: 12, color: C.dim, shadow: 0.8 });
        const ls = K.wrap(ctx, b, sw - 104, 13);
        ls.forEach((l, i) => text(ctx, l, sx + 96, ry + 16 + i * 19, { size: 13, color, shadow: 0.8 }));
        ry += ls.length * 19 + 8;
      }
      return ry + 4;
    });
  };

  // ======== 技 ========
  const costText = sk => {
    const c = sk.cost || {};
    return [c.mp && `魔力 ${c.mp}`, c.stm && `スタミナ ${c.stm}`, c.hpPct && `体力の${c.hpPct}%`, sk.cd && `間隔 ${sk.cd}秒`].filter(Boolean).join('  ');
  };
  const setSlot = (i, id) => {
    const p = G.player;
    p.hotbar = p.hotbar.map((s, j) => j === i ? id : (s === id ? null : s)); // 同じスキルは1枠だけ
    G.audio.sfx('open');
    if (id) G.ui.toast(`枠${i + 1}に「${G.DATA.skills[id].name}」を入れた`);
  };
  const dropSlot = id => { G.player.hotbar = G.player.hotbar.map(s => s === id ? null : s); G.audio.sfx('ui'); };
  const skillDisc = (ctx, id, cx, cy, r, o = {}) => {
    const sk = G.DATA.skills[id];
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fillStyle = sk ? (sk.type === 'passive' ? 'rgba(60,80,70,.55)' : 'rgba(60,54,100,.55)') : 'rgba(12,18,32,.55)'; ctx.fill();
    ctx.strokeStyle = o.on ? C.gold : sk ? (sk.type === 'passive' ? C.teal : C.violet) : 'rgba(244,239,226,.3)'; ctx.lineWidth = o.on ? 2 : 1.4; ctx.stroke();
    if (sk) T.icon(ctx, K.skillIcon(id), cx, cy, r * 1.1, sk.unique ? C.gold : C.ivory); else T.icon(ctx, 'plus', cx, cy, r * 0.8, 'rgba(244,239,226,.45)');
  };
  const skillSheet = (id, swap) => () => {
    const sk = G.DATA.skills[id], hb = G.player.hotbar;
    if (!sk) return null;
    const cost = costText(sk);
    return {
      title: sk.name, kind: sk.unique ? '行動から生まれた、自分だけのスキル' : sk.type === 'passive' ? '身に付けておくスキル' : '発動するスキル',
      pic: (x, y, s) => skillDisc(null_, id, x + s / 2, y + s / 2, s / 2 - 2),
      lead: [sk.type === 'passive' ? '枠に入れておくだけで、いつも効く' : cost],
      lines: [sk.desc, swap ? { t: '4つの枠がいっぱい。どれと入れ替える?', color: C.gold, icon: 'refresh' } : null],
      acts: [0, 1, 2, 3].map(i => {
        const o = G.DATA.skills[hb[i]];
        return hb[i] === id ? { label: `枠${i + 1}から外す`, kind: 'danger', fn: () => dropSlot(id) }
          : { label: `枠${i + 1}へ`, sub: o ? o.name : '空き', kind: o ? 'plain' : 'go', fn: () => setSlot(i, id) };
      }),
    };
  };
  const drawSkills = (ctx, y0) => {
    const p = G.player, sw = P.bw / 4, r = P.wide ? 27 : 30, dh = r * 2 + 34, colW = P.wide ? 210 : 0;
    const x0 = P.x;
    // 使う枠(画面のボタンと同じ並び)
    [0, 1, 2, 3].forEach(i => {
      const id = p.hotbar[i], sk = G.DATA.skills[id], w = P.wide ? colW / 2 : sw;
      const cx = x0 + (P.wide ? (i % 2) : i) * w + w / 2, top = y0 + (P.wide ? Math.floor(i / 2) * Math.min(100, (P.bottom - y0 - 24) / 2) + 22 : 2);
      const bx = cx - w / 2 + 3, bw = w - 6, bh = dh;
      if (sk) K.card(ctx, bx, top, bw, bh, { fn: () => openSheet(skillSheet(id)) }); else K.card(ctx, bx, top, bw, bh, { fill: 'rgba(12,18,32,.42)', line: 'rgba(214,188,122,.14)' });
      skillDisc(ctx, id, cx, top + r + 8, r);
      ctx.beginPath(); ctx.arc(cx - r + 4, top + 14, 9, 0, 7); ctx.fillStyle = 'rgba(12,18,32,.95)'; ctx.fill(); ctx.strokeStyle = C.gold; ctx.lineWidth = 1; ctx.stroke();
      text(ctx, i + 1, cx - r + 4, top + 18, { size: 11, weight: 'bold', color: C.gold, align: 'center' });
      text(ctx, sk ? sk.name : '空き', cx, top + bh - 9, { size: 12, weight: sk ? 'bold' : '', color: sk ? C.ivory : C.dim, align: 'center', max: bw - 6 });
    });
    if (P.wide) text(ctx, '戦いで使う4つ', x0 + colW / 2, y0 + 14, { size: 12, color: C.dim, align: 'center', shadow: 0.8 });
    const lx = P.wide ? x0 + colW + 14 : x0, lw = P.wide ? P.bw - colW - 14 : P.bw;
    let y = K.head(ctx, lx, P.wide ? y0 : y0 + dh + 12, lw, '覚えたスキル', { icon: 'book', right: `${p.skillsKnown.length}` }) + 2;
    const known = p.skillsKnown.filter(id => G.DATA.skills[id]);
    if (!known.length) { empty(ctx, 'scroll', 'まだスキルを覚えていない', '店・宝箱・依頼の報酬の「スキル書」を読むと覚えられる', y); return; }
    K.scroll(ctx, 'skills', lx, y, lw, P.bottom - y, (sy, see) => {
      const rh = 64;
      known.forEach((id, i) => {
        const ry = sy + i * (rh + 7), sk = G.DATA.skills[id], at = p.hotbar.indexOf(id), tw = lw - 66 - 98;
        if (!see(ry, rh)) return;
        K.card(ctx, lx, ry, lw, rh, { on: at >= 0, fn: () => openSheet(skillSheet(id)) });
        skillDisc(ctx, id, lx + 33, ry + rh / 2, 23, { on: at >= 0 });
        text(ctx, sk.name, lx + 66, ry + 24, { size: 15, weight: 'bold', color: sk.unique ? C.gold : C.ivory, max: tw });
        K.wrap(ctx, sk.desc, tw, 11.5).slice(0, 2).forEach((l, j, a) => text(ctx, j === 1 && K.wrap(ctx, sk.desc, tw, 11.5).length > 2 ? l.slice(0, -1) + '…' : l, lx + 66, ry + 40 + j * 15, { size: 11.5, color: C.dim }));
        const free = p.hotbar.indexOf(null);
        K.btn(ctx, lx + lw - 94, ry + 10, 86, 44, at >= 0
          ? { label: '外す', kind: 'ghost', size: 14, fn: () => dropSlot(id) }
          : { label: '枠へ', icon: 'plus', kind: 'go', size: 14, fn: () => { if (free >= 0) setSlot(free, id); else openSheet(skillSheet(id, true)); } });
      });
      return sy + known.length * (rh + 7);
    });
  };

  // ======== 依頼 ========
  const questSheet = id => () => {
    const q = G.DATA.quests[id], a = G.quests.active[id];
    if (!q || !a) return null;
    const r = q.rewards || {}, gain = [r.exp && `経験 ${r.exp}`, r.stella && st(r.stella), ...(r.items || []).map(([i, n]) => `${(G.DATA.items[i] || {}).name}${n > 1 ? ` ×${n}` : ''}`)].filter(Boolean).join('  ');
    return {
      title: q.name, kind: `段階 ${a.stage + 1} / ${q.stages.length}`, acts: [{ label: '地図を見る', icon: 'map', kind: 'plain', fn: () => setTab('map') }],
      pic: (x, y, s) => { T.round(null_, x, y, s, s, 14); null_.fillStyle = 'rgba(232,196,106,.12)'; null_.fill(); T.icon(null_, 'quest', x + s / 2, y + s / 2, s * 0.6, C.gold); },
      lines: [{ t: q.stages[a.stage].text, weight: 'bold' }, a.n ? { t: `いま ${a.n}`, color: C.teal, icon: 'check' } : null, gain ? { t: `報酬  ${gain}`, icon: 'chest', color: C.gold } : null],
    };
  };
  const drawQuests = (ctx, y0) => {
    const seg = [['now', '目的', 'flag'], ['records', `六つの記録 ${G.Guide.recordCount()}/6`], ['done', '達成済み', 'check']];
    K.segs(ctx, P.x, y0, P.wide ? Math.min(P.bw, 520) : P.bw, seg, S.questTab, id => { S.questTab = id; K.S.scrolls = {}; G.audio.sfx('ui'); });
    const y = y0 + K.TAP + 8;
    K.scroll(ctx, 'quests' + S.questTab, P.x, y, P.bw, P.bottom - y, (sy, see) => {
      let ry = sy + 2;
      if (S.questTab === 'now') {
        const nx = G.Guide.next(), plain = T.plain || (s => s), room = P.bw - 32 - (P.wide ? 160 : 0), dl = K.wrap(ctx, plain(nx.detail), room, 14), tl = K.wrap(ctx, plain(nx.title), room, 18, 'bold', 'mincho');
        const nh = 40 + tl.length * 25 + dl.length * 22 + (nx.clear || P.wide ? 8 : 60);
        T.panel(ctx, P.x, ry, P.bw, nh, { r: 14, fill: 'rgba(40,34,20,.78)', line: 'rgba(232,196,106,.65)' });
        T.icon(ctx, 'next', P.x + 22, ry + 20, 15, C.gold);
        text(ctx, '次の目的', P.x + 36, ry + 25, { size: 12, weight: 'bold', color: C.gold, spacing: 1 });
        text(ctx, `物語 ${Math.min(nx.index + 1, nx.total)} / ${nx.total}`, P.x + P.bw - 14, ry + 25, { size: 12, color: C.dim, align: 'right' });
        tl.forEach((l, i) => text(ctx, l, P.x + 16, ry + 52 + i * 25, { size: 18, weight: 'bold', face: 'mincho' }));
        dl.forEach((l, i) => text(ctx, l, P.x + 16, ry + 52 + tl.length * 25 + i * 22, { size: 14, color: '#e3dfd2' }));
        if (!nx.clear) K.btn(ctx, P.x + P.bw - 158, ry + nh - 54, 146, 44, { label: nx.tab === 'equip' ? '装備を開く' : '地図で見る', icon: nx.tab === 'equip' ? 'sword' : 'map', kind: 'main', size: 14, fn: K.go(() => setTab(nx.tab)) });
        ry += nh + 14;
        const act = Object.keys(G.quests.active).filter(id => G.DATA.quests[id]);
        ry = K.head(ctx, P.x, ry, P.bw, act.length ? '受けている依頼' : '受けている依頼はない', { icon: 'quest', right: act.length ? String(act.length) : '' }) + 2;
        const cols = P.wide ? 2 : 1, w = (P.bw - 8 * (cols - 1)) / cols, rh = 60;
        act.forEach((id, i) => {
          const q = G.DATA.quests[id], a = G.quests.active[id], x = P.x + (i % cols) * (w + 8), yy = ry + Math.floor(i / cols) * (rh + 7);
          if (!see(yy, rh)) return;
          K.card(ctx, x, yy, w, rh, { fn: () => openSheet(questSheet(id)) });
          T.icon(ctx, 'quest', x + 24, yy + rh / 2, 24, q.ex ? C.violet : C.gold);
          text(ctx, q.name, x + 48, yy + 25, { size: 15, weight: 'bold', color: q.ex ? C.violet : C.ivory, max: w - 100 });
          text(ctx, q.stages[a.stage].text, x + 48, yy + 45, { size: 12, color: C.dim, max: w - 84 });
          if (a.n) text(ctx, a.n, x + w - 32, yy + 26, { size: 14, weight: 'bold', color: C.teal, align: 'right' });
          T.icon(ctx, 'right', x + w - 18, yy + rh / 2, 16, C.dim);
        });
        ry += Math.ceil(act.length / cols) * (rh + 7);
        if (!act.length) ry = K.para(ctx, '街の人の頭の上に金色のしるしが出ていたら、頼みごとがある。', P.x + 4, ry + 14, P.bw - 8, { color: C.dim, shadow: 0.8 });
      } else if (S.questTab === 'records') {
        const rs = G.Guide.records(), all = rs.every(r => r.ok), cols = P.wide ? 2 : 1, w = (P.bw - 8 * (cols - 1)) / cols;
        ry = K.para(ctx, G.quests.flags.archive_slain ? '六つの記録と、最後の星。すべて見届けた。記録域の「書架」で、いつでももう一度向き合える。' : all ? '六つそろった。新月の夜に、星鋼の遺構の最深部の床を調べよう。' : '六つそろえて、新月の夜に星鋼の遺構の最深部へ行くと、最後の扉が開く。', P.x + 4, ry + 14, P.bw - 8, { color: all ? C.gold : C.violet, shadow: 0.8 });
        rs.forEach((r, i) => {
          const x = P.x + (i % cols) * (w + 8), yy = ry + Math.floor(i / cols) * 71, how = T.plain ? T.plain(r.how) : r.how;
          if (!see(yy, 64)) return;
          K.card(ctx, x, yy, w, 64, { on: r.ok });
          T.icon(ctx, r.ok ? 'check' : r.locked ? 'lock' : 'box', x + 24, yy + 32, 24, r.ok ? C.gold : C.dim);
          text(ctx, r.name, x + 48, yy + 24, { size: 14, weight: 'bold', color: r.ok ? '#fff1cf' : C.ivory, max: w - 58 });
          K.wrap(ctx, r.ok ? '記録した' : how, w - 60, 12).slice(0, 2).forEach((l, k) => text(ctx, l, x + 48, yy + 42 + k * 15, { size: 12, color: C.dim }));
        });
        ry += Math.ceil(rs.length / cols) * 71;
      } else {
        const ids = Object.keys(G.quests.completed).filter(id => G.DATA.quests[id]);
        if (!ids.length) { empty(ctx, 'flag', 'まだない', '終えた依頼がここに並ぶ', y); return ry; }
        const cols = P.wide ? 2 : 1, w = (P.bw - 8 * (cols - 1)) / cols;
        ids.forEach((id, i) => {
          const x = P.x + (i % cols) * (w + 8), yy = ry + Math.floor(i / cols) * 46;
          if (!see(yy, 40)) return;
          K.card(ctx, x, yy, w, 40);
          T.icon(ctx, 'check', x + 20, yy + 20, 18, C.gold);
          text(ctx, G.DATA.quests[id].name, x + 38, yy + 25, { size: 14, color: G.DATA.quests[id].ex ? C.violet : C.ivory, max: w - 50 });
        });
        ry += Math.ceil(ids.length / cols) * 46;
      }
      return ry + 4;
    });
  };

  // ======== 仲間 ========
  const petDef = s => G.DATA.enemies[s.defId] || { name: '?' };
  const petOn = s => G.Pet.active.includes(G.Pet.list.indexOf(s));
  const petCarry = (s, out) => { // out を渡すと、その仲間と入れ替える
    const idx = G.Pet.list.indexOf(s), rest = G.Pet.active.filter(i => G.Pet.list[i] && G.Pet.list[i] !== out);
    if (rest.length >= G.Pet.MAX) { openSheet(swapSheet(s)); return; }
    G.Pet.setActive([...rest, idx]); G.Pet.sync(); G.audio.sfx('heal');
    G.ui.toast(out ? `『${out.nick}』と『${s.nick}』が交代した` : `『${s.nick}』がついてくる`);
  };
  const petRest = s => { G.Pet.setActive(G.Pet.active.filter(i => G.Pet.list[i] !== s)); G.Pet.sync(); G.audio.sfx('ui'); G.ui.toast(`『${s.nick}』は休んで待っている`); };
  const swapSheet = s => () => ({
    title: `『${s.nick}』を連れていく`, pic: (x, y, z) => K.face(null_, 'pet', s.defId, x, y, z),
    lines: [`一緒に歩けるのは${G.Pet.MAX}体まで。だれと交代する?`],
    acts: G.Pet.active.map(i => G.Pet.list[i]).filter(Boolean).map(o => ({ label: `${o.nick}と交代`, fn: () => petCarry(s, o) })),
  });
  const releaseSheet = s => () => !G.Pet.list.includes(s) ? null : ({
    title: `『${s.nick}』と別れる`, pic: (x, y, z) => K.face(null_, 'pet', s.defId, x, y, z),
    lines: [{ t: '別れた仲間は戻ってこない。', color: C.coral, icon: 'warn' }, `${petDef(s).name}の『${s.nick}』と、本当に別れる?`],
    acts: [{ label: '別れる', kind: 'danger', fn: () => { G.Pet.removeAt(G.Pet.list.indexOf(s)); G.Pet.sync(); S.petSel = 0; G.ui.toast(`『${s.nick}』は野に帰っていった`); } }],
  });
  const drawPets = (ctx, y0) => {
    const pets = G.Pet.list, p = G.player;
    K.segs(ctx, P.x, y0, P.wide ? Math.min(P.bw, 420) : P.bw, [['pets', `魔物の仲間 ${pets.length}/12`, 'paw'], ['friends', `フレンド ${p.friends.length}`, 'people']], S.petTab, id => { S.petTab = id; K.S.scrolls = {}; G.audio.sfx('ui'); });
    const y = y0 + K.TAP + 8;
    if (S.petTab === 'friends') { drawFriends(ctx, y); return; }
    if (!pets.length) {
      empty(ctx, 'paw', 'まだ仲間がいない', '敵の体力を4分の1まで減らし、そばで「餌をやる」を押すと食べ物をあげられる。気に入られると仲間になり、一緒に戦ってくれる。', y);
      return;
    }
    if (S.petSel >= pets.length) S.petSel = 0;
    const s = pets[S.petSel], def = petDef(s), on = petOn(s), full = P.bottom - y;
    const bodyW = P.wide ? Math.min(330, P.bw * 0.44) : P.bw, bodyH = P.wide ? Math.min(full - 58, bodyW * 1.4) : K.clamp(full * 0.42, 140, 250);
    K.body(ctx, 'pet', P.x, y, bodyW, bodyH, { key: 'pet' + s.defId, e: { kind: 'pet', defId: s.defId }, floor: 1, yaw: 0.5, zoom: 0.95 });
    text(ctx, s.nick, P.x + 6, y + 24, { size: 22, weight: 'bold', face: 'mincho', spacing: 1, shadow: 0.9 });
    text(ctx, def.name, P.x + 6, y + 44, { size: 12, color: C.dim, shadow: 0.9 });
    text(ctx, on ? 'いっしょに歩いている' : 'いまは休んでいる', P.x + 6, y + 62, { size: 12, weight: 'bold', color: on ? C.teal : C.dim, shadow: 0.9 });
    // 育ち具合: 次のレベルまでの線
    const ek = s.level >= 30 ? 1 : K.clamp((s.exp || 0) / G.Pet.need(s.level), 0, 1), ey = y + bodyH - 8;
    text(ctx, s.level >= 30 ? 'これ以上は育たない' : 'いっしょに敵を倒すと育つ', P.x + 6, ey - 7, { size: 11, color: C.dim, shadow: 0.9 });
    T.bar(ctx, P.x + 6, ey, bodyW - 12, 4, ek, { color: C.teal });
    [['Lv', s.level], ['体力', s.hpMax], ['攻撃', s.atk]].forEach(([a, b], i) => {
      text(ctx, a, P.x + bodyW - 62, y + 20 + i * 24, { size: 12, color: C.dim, align: 'right', shadow: 0.9 });
      text(ctx, b, P.x + bodyW - 6, y + 21 + i * 24, { size: 16, weight: 'bold', color: C.gold, align: 'right', shadow: 0.9 });
    });
    const by = y + bodyH + 4, half = (bodyW - 8) * 0.62;
    K.btn(ctx, P.x, by, half, 46, on ? { label: '休ませる', icon: 'moon', kind: 'plain', size: 15, fn: () => petRest(s) } : { label: '連れていく', icon: 'paw', kind: 'go', size: 15, fn: () => petCarry(s) });
    K.btn(ctx, P.x + half + 8, by, bodyW - half - 8, 46, { label: '別れる', kind: 'ghost', size: 14, fn: () => openSheet(releaseSheet(s)) });
    const lx = P.wide ? P.x + bodyW + 14 : P.x, lw = P.wide ? P.bw - bodyW - 14 : P.bw;
    let ly = P.wide ? y : by + 56;
    ly = K.head(ctx, lx, ly, lw, `一緒に歩けるのは${G.Pet.MAX}体まで`, { icon: 'people', right: `いま ${pets.filter(petOn).length}体` }) + 2;
    K.scroll(ctx, 'pets', lx, ly, lw, P.bottom - ly, (sy, see) => {
      const cols = Math.max(3, Math.floor(lw / 92)), w = (lw - 8 * (cols - 1)) / cols, rh = w * 0.72 + 38;
      pets.forEach((q, i) => {
        const x = lx + (i % cols) * (w + 8), ry = sy + 2 + Math.floor(i / cols) * (rh + 8);
        if (!see(ry, rh)) return;
        const walking = petOn(q), fs = w * 0.72;
        K.card(ctx, x, ry, w, rh, { on: i === S.petSel, fn: K.go(() => { S.petSel = i; }) });
        K.face(ctx, 'pet', q.defId, x + (w - fs) / 2, ry + 6, fs);
        text(ctx, q.nick, x + w / 2, ry + fs + 21, { size: 12, weight: 'bold', align: 'center', max: w - 8 });
        text(ctx, `${walking ? '同行中' : '休み'} Lv.${q.level}`, x + w / 2, ry + fs + 34, { size: 11, color: walking ? C.teal : C.dim, align: 'center' });
      });
      return sy + Math.ceil(pets.length / cols) * (rh + 8) + 2;
    });
  };
  const drawFriends = (ctx, y0) => {
    const p = G.player, touch = G.input.touchMode;
    let y = y0;
    const ls = K.wrap(ctx, `体力が20%を切ると、${touch ? '画面に出る「SOS」ボタン' : 'Hキーか「SOS」ボタン'}でフレンドが助けに来る。`, P.bw - 60, 13), h = 40 + ls.length * 19;
    K.card(ctx, P.x, y, P.bw, h);
    T.icon(ctx, 'sos', P.x + 26, y + h / 2, 28, p.sosCd > 0 ? C.dim : C.coral);
    text(ctx, p.sosCd > 0 ? `SOSは、あと${Math.ceil(p.sosCd)}秒で使える` : 'SOSはいつでも使える', P.x + 50, y + 24, { size: 14, weight: 'bold', color: p.sosCd > 0 ? C.dim : C.teal });
    ls.forEach((l, i) => text(ctx, l, P.x + 50, y + 44 + i * 19, { size: 13, color: C.dim }));
    y += h + 10;
    if (!p.friends.length) { empty(ctx, 'people', 'まだフレンドがいない', '街を歩いている冒険者と話すと、フレンドになれることがある', y); return; }
    const cols = P.wide ? 2 : 1, w = (P.bw - 8 * (cols - 1)) / cols, rh = 56;
    K.scroll(ctx, 'friends', P.x, y, P.bw, P.bottom - y, (sy, see) => {
      p.friends.forEach((f, i) => {
        const x = P.x + (i % cols) * (w + 8), ry = sy + 2 + Math.floor(i / cols) * (rh + 7);
        if (!see(ry, rh)) return;
        K.card(ctx, x, ry, w, rh);
        T.icon(ctx, 'person', x + 27, ry + rh / 2, 26, C.teal);
        text(ctx, f.name, x + 52, ry + 24, { size: 15, weight: 'bold', max: w - 64 });
        text(ctx, `${f.clan || 'クランなし'}  ${f.style || ''}`, x + 52, ry + 43, { size: 12, color: C.dim, max: w - 64 });
      });
      return sy + Math.ceil(p.friends.length / cols) * (rh + 7) + 2;
    });
  };

  // ======== 設定 ========
  const metas = () => { // 保存データの読み直しは重いので0.4秒ごと(確認画面のあとの保存も反映される)
    const now = performance.now();
    if (!S.metas || now - S.metasT > 400) { S.metas = [0, 1, 2].map(i => G.save.meta(i)); S.metasT = now; }
    return S.metas;
  };
  const slotSheet = i => () => {
    const m = metas()[i];
    return {
      title: `記録 ${i + 1}`, pic: (x, y, s) => { T.round(null_, x, y, s, s, 14); null_.fillStyle = 'rgba(127,224,208,.10)'; null_.fill(); T.icon(null_, 'save', x + s / 2, y + s / 2, s * 0.55, C.teal); },
      lead: [m ? `${m.name}  Lv.${m.level}` : 'まだ空いている'],
      lines: m ? [`${m.zone}  ${m.date}`, { t: '「読み込む」と、いまの場面を離れて、この記録の場面へ移る。', color: C.dim, icon: 'info' }] : [{ t: 'いまの冒険の控えを、ここに残せる。', color: C.dim }],
      acts: [{ label: m ? '上書き保存' : 'ここに保存', icon: 'save', fn: () => { G.save.askSave(i); S.metas = null; } }, ...(m ? [{ label: '読み込む', icon: 'import', kind: 'plain', fn: () => G.save.askLoad(i) }] : [])],
    };
  };
  const nameSheet = () => {
    const v = G.NameField.value;
    return {
      title: '名前を変える', lines: [`いまの名前は「${G.player.name}」。${G.NameField.MAX}文字まで。`],
      extra: { h: G.NameField.H, draw: (x, y, w) => G.NameField.at(null_, x, y, w) },
      acts: [{ label: 'この名前にする', icon: 'check', kind: 'main', off: !v, fn: () => { G.player.name = v; G.save.save('auto'); G.ui.toast(`これからは「${v}」と名乗る`); G.audio.sfx('quest'); } }],
    };
  };
  const homeSheet = () => ({
    title: 'タイトルへ戻る', pic: (x, y, s) => T.icon(null_, 'home', x + s / 2, y + s / 2, s * 0.6, C.gold),
    lines: ['いまの冒険を自動で保存してから、タイトル画面へ戻る。'],
    acts: [{ label: '保存して戻る', icon: 'home', kind: 'main', fn: G.save.goHome }],
  });
  const setView = v => {
    const st_ = G.settings;
    if (!G.R3D || !G.R3D.ok) { G.ui.toast('この端末では3D表示を使えない'); return; }
    if (v === '2d') st_.render3d = false;
    else { st_.render3d = true; if (G.R3D.setMode) G.R3D.setMode(v); }
    st_.save(); G.R3D.invalidate(); G.audio.sfx('ui');
    G.ui.toast(!st_.render3d ? '2D表示に切り替えた(いちばん軽い)' : G.R3D.full ? 'フル3D表示に切り替えた' : '軽量3D表示に切り替えた');
  };
  const drawSystem = (ctx, y0) => {
    K.segs(ctx, P.x, y0, P.wide ? Math.min(P.bw, 420) : P.bw, [['save', '記録', 'save'], ['config', '遊びやすさ', 'gear']], S.sysTab, id => { S.sysTab = id; K.S.scrolls = {}; G.audio.sfx('ui'); });
    const y = y0 + K.TAP + 8, st_ = G.settings;
    K.scroll(ctx, 'sys' + S.sysTab, P.x, y, P.bw, P.bottom - y, sy => {
      const cols = P.wide ? 2 : 1, w = (P.bw - 8 * (cols - 1)) / cols;
      let ry = sy + 2, i = 0;
      const cell = (h, draw) => { draw(P.x + (i % cols) * (w + 8), ry); if (++i % cols === 0) ry += h + 7; };
      const flush = h => { if (i % cols) ry += h + 7; i = 0; };
      if (S.sysTab === 'save') {
        ry = K.head(ctx, P.x, ry, P.bw, '控えを残す', { icon: 'save', right: '冒険はいつも自動で保存されている' }) + 2;
        const sc = P.wide ? 3 : 1, sw = (P.bw - 8 * (sc - 1)) / sc;
        metas().forEach((m, k) => {
          const x = P.x + (k % sc) * (sw + 8), yy = ry + Math.floor(k / sc) * 65;
          K.card(ctx, x, yy, sw, 58, { fn: () => openSheet(slotSheet(k)) });
          T.icon(ctx, 'save', x + 26, yy + 29, 24, m ? C.teal : C.dim);
          text(ctx, m ? `${m.name}  Lv.${m.level}` : `記録 ${k + 1}  空き`, x + 50, yy + 25, { size: 15, weight: 'bold', color: m ? C.ivory : C.dim, max: sw - 80 });
          text(ctx, m ? `記録 ${k + 1}  ${m.zone}  ${m.date}` : '押すとここに保存できる', x + 50, yy + 44, { size: 12, color: C.dim, max: sw - 80 });
          T.icon(ctx, 'right', x + sw - 18, yy + 29, 16, C.dim);
        });
        ry += Math.ceil(3 / sc) * 65 + 8;
        ry = K.head(ctx, P.x, ry, P.bw, 'ほかの端末へ移す', { icon: 'export' }) + 2;
        const bw = (P.bw - 8) / 2;
        K.btn(ctx, P.x, ry, bw, 48, { label: '書き出す', icon: 'export', size: 14, fn: () => G.save.exportJson() });
        K.btn(ctx, P.x + bw + 8, ry, bw, 48, { label: '取り込む', icon: 'import', size: 14, fn: () => G.save.importJson() });
        ry += 62;
        K.btn(ctx, P.x, ry, P.bw, 48, { label: 'タイトルへ戻る', icon: 'home', kind: 'ghost', size: 14, fn: () => openSheet(homeSheet) });
        return ry + 52;
      }
      const flip = (label, sub, on, fn) => cell(54, (x, yy) => K.toggle(ctx, x, yy, w, 54, label, on, fn, sub));
      const pick = (label, list, cur, fn) => cell(76, (x, yy) => { text(ctx, label, x + 4, yy + 16, { size: 13, color: C.dim, shadow: 0.8 }); K.segs(ctx, x, yy + 26, w, list, cur, fn, { size: 13 }); });
      flip('音', '音楽と効果音', G.audio.enabled, () => { G.audio.toggle(); });
      flip('道しるべ', '次の目的を画面に出す', st_.showGuide !== false, () => { st_.showGuide = st_.showGuide === false; st_.save(); G.audio.sfx('ui'); });
      flip('はじめの案内', '初めての場面で、操作を一言で教える', !G.player.tutorDone, () => { G.Hints.enable(!!G.player.tutorDone); G.audio.sfx('ui'); });
      flip('電池を長持ちさせる', '毎秒30コマで描く', !!st_.fps30, () => { st_.fps30 = !st_.fps30; st_.save(); G.audio.sfx('ui'); });
      flush(54);
      pick('視点', [['self', '自分で回す'], ['follow', 'ゆっくり ついてくる']], st_.cam === 'follow' ? 'follow' : 'self', v => { G.Gaze.choose(v); G.audio.sfx('ui'); });
      pick('会話の文字の速さ', [['slow', 'ゆっくり'], ['normal', 'ふつう'], ['fast', '速い'], ['now', '一度に']], st_.textSpeed || 'normal', v => { st_.textSpeed = v; st_.save(); G.audio.sfx('ui'); });
      const cur = st_.quality || 'auto', fps = G.game.fpsInfo ? G.game.fpsInfo() : null;
      pick(`画質${fps ? `(いま毎秒${fps.fps.toFixed(0)}コマ${fps.deg > 0 ? '・自動で軽くしている' : ''})` : ''}`, [['auto', '自動'], ['low', '軽い'], ['medium', '中'], ['high', '高い']], cur, q => {
        st_.applyPreset(q);
        if (G.game.freshQuality) G.game.freshQuality();
        if (G.game.reresize) G.game.reresize();
        G.audio.sfx('ui');
      });
      flush(76);
      pick('景色の描き方', [['full', 'フル3D'], ['lite', '軽い3D'], ['2d', '2D']], !(st_.render3d && G.R3D.ok) ? '2d' : G.R3D.full ? 'full' : 'lite', setView);
      if (cols === 1) flush(76);
      cell(cols > 1 ? 76 : 54, (x, yy) => K.toggle(ctx, x, yy + (cols > 1 ? 18 : 0), w, 54, '光のにじみ', st_.bloom !== false, () => { st_.bloom = st_.bloom === false; st_.save(); G.audio.sfx('ui'); }, 'まぶしい所をやわらかく光らせる'));
      flush(76);
      K.btn(ctx, P.x, ry + 2, P.bw, 48, { label: `名前を変える(いまは「${G.player.name}」)`, icon: 'person', size: 14, fn: () => { G.NameField.open(G.player.name); openSheet(nameSheet); } });
      ry += 56;
      const bw = (P.bw - 8) / 2;
      K.btn(ctx, P.x, ry + 2, bw, 48, { label: '遊び方', icon: 'book', size: 14, fn: () => G.ui.openManual() });
      K.btn(ctx, P.x + bw + 8, ry + 2, bw, 48, { label: 'お知らせ', icon: 'board', size: 14, fn: () => G.menus.openBoard('patch') });
      ry += 66;
      text(ctx, `ASTRAVEIL ver ${G.VERSION}`, P.x + P.bw / 2, ry + 8, { size: 12, color: C.dim, align: 'center', shadow: 0.8 });
      text(ctx, `遊んだ時間 ${Math.floor(G.player.playT / 3600)}時間${Math.floor(G.player.playT / 60) % 60}分  倒れた回数 ${G.player.deaths}`, P.x + P.bw / 2, ry + 27, { size: 12, color: C.dim, align: 'center', shadow: 0.8 });
      return ry + 38;
    });
  };

  // ======== 全体 ========
  const BODY = { items: drawItems, equip: drawEquip, stats: drawStats, skills: drawSkills, quests: drawQuests, map: (ctx, y) => G.MapPage.draw(ctx, y, openSheet, exit), pets: drawPets, system: drawSystem };
  const paper = ctx => { null_ = ctx; };
  const draw = (ctx, w, h) => {
    paper(ctx); K.begin(ctx, w, h);
    const dots = { stats: G.player.statPoints > 0 };
    K.tabs(ctx, TABS.map(t => [...t, dots[t[0]]]), S.tab, id => { setTab(id); G.audio.sfx('ui'); });
    if (!P.wide) K.title(ctx, TITLE[S.tab], { money: S.tab === 'items' || S.tab === 'equip' });
    const k = K.pageIn(S.tab);
    ctx.globalAlpha = P.k * k; const keep = P.k; P.k *= k;
    BODY[S.tab](ctx, P.top + 4 + Math.round((1 - k) * 8));
    P.k = keep; ctx.globalAlpha = P.k;
    drawSheet(ctx);
    K.closeBtn(ctx, exit);
    K.drawParty(ctx);
    K.toast(ctx); K.end(ctx);
  };

  return {
    open, openTab, setTab, close, exit, update, draw, pointer: K.pointer, wheel: K.wheel,
    openShop: d => G.ShopPage.open(d), drawShop: (...a) => G.ShopPage.draw(...a),
    openBoard: tab => G.BoardPage.open(tab), openManual: lines => G.BoardPage.manual(lines), drawBoard: (...a) => G.BoardPage.draw(...a),
    // ほかの画面(店・地図)が使う道具
    S, openSheet, drawSheet, paper, itemCard, itemRow, effect, compare, about, better, worth, slotFor, learned, sortItems, empty, st, EQUIP, KIND, STAT, WTYPE,
  };
})();
