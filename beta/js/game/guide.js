'use strict';
// 案内役: 「次に何をすればいいか」「なぜ開かないか」を一か所で判定する。
// 門・出口・クエスト画面・HUDはすべてここを読む(文言の二重管理で嘘のヒントを出さないため)。
G.Guide = (() => {
  const F = () => G.quests.flags;
  const done = id => !!G.quests.completed[id];
  const act = id => G.quests.active[id];
  const has = id => G.Items.count(id) > 0;

  // ---- 六つの記録(アーカイヴ層の鍵) ----
  // need: 先に済ませること [済んだか, 短い名前]。足りない間は how の代わりに「先に: …」を出す(画面は1行しか出せない)
  const RECORDS = [
    { flag: 'fenreed_met', name: '宵闇のフェンリードと出会う', how: '新月か「3」のつく日の夜、アルバ平原に現れる', need: () => [[G.player.level >= 5, 'レベル5まで上げる']] },
    { flag: 'starsteel_open', name: '廟守のカガチマルを倒す', how: '星鋼の遺構の最深部(水晶巣崖の南口から)', need: () => [[F().orochi_dead, '跳ねる森のオロチを倒す']] },
    { flag: 'dragon_pact', name: '天冠のソルドレイクに認められる', how: 'ルナリアの光の橋 → 天冠の峰', need: () => [[F().starsteel_open, '廟守を倒す'], [F().lunaria_open, '遠環に月の道を開いてもらう']] },
    { flag: 'abyss_open', name: '深潭のヨグリムを倒す', how: 'クインシアの桟橋の光の渦 → 深潭', need: () => [[F().dragon_pact, '竜に認められる'], [done('q_abyss'), '漁師ヤンの依頼']] },
    { flag: 'attunement', name: '詠奏のカンタービレと奏でる', how: '夜、街の外の場所へ入ると現れる「♪」を調べる', need: () => [[F().fenreed_met, '狼の記録'], [F().starsteel_open, '廟守の記録'], [F().dragon_pact, '竜の記録']] },
    { flag: 'kagami_slain', name: '無貌のカガミを倒す', how: '街に入ると現れる「自分と同じ名前の人」と話す', need: () => [[F().attunement, 'カンタービレと奏でる']] },
  ];
  const records = () => RECORDS.map(r => {
    const ok = !!F()[r.flag], lack = ok ? [] : r.need().filter(n => !n[0]).map(n => n[1]);
    return { ...r, ok, locked: lack.length > 0, how: lack.length ? `先に: ${lack.join('・')}` : r.how };
  });
  const recordCount = () => records().filter(r => r.ok).length;

  // ---- 記録が増えたら、その場で知らせる(戦いの最中は待つ)。1つ目の時だけ、六つの記録とは何かを話す ----
  let had = null, hero = null, calm = 0, wait = 0;
  const watch = dt => {
    const p = G.player;
    if (!p) return;
    if (hero !== p) { hero = p; had = null; }
    const rs = records(), now = rs.filter(r => r.ok).map(r => r.flag);
    if (!had) { had = new Set(now); return; }
    const fresh = now.filter(f => !had.has(f));
    if (!fresh.length) return;
    // 襲われている最中も待つ(ずっと絡まれていても、20秒で知らせる)
    const mobbed = G.world.enemies().some(e => e.aggro && G.U.dist(e.x, e.y, p.x, p.y) < 300) && (wait += dt) < 20;
    const busy = G.game.mode !== 'play' || G.game.fadeDir !== 0 || G.world.bossActive || (G.Boss && G.Boss.scene) || p.dead || mobbed;
    calm = busy ? 0 : calm + dt;
    if (calm < 1.2) return;
    calm = wait = 0;
    had.add(fresh[0]);
    const r = rs.find(x => x.flag === fresh[0]), left = 6 - had.size;
    G.audio.sfx('quest');
    if (had.size === 1) {
      G.dialog.open('六つの記録  1/6', [
        `「${r.name}」が、旅の記録に刻まれた。`,
        'この世界の空には七つの凶星がある。そのうち六つと出会い、向き合うたびに、記録が一つずつ増えていく。',
        '六つそろえて新月の夜を迎えると、星鋼の遺構の最深部で、最後の扉が開く。\n残りと手がかりは、メニューの「依頼」→「六つの記録」で確かめられる。',
      ]);
    } else G.ui.banner(left ? `記録 ${had.size}/6 — ${r.name}` : '六つの記録がそろった — 新月の夜、遺構の最深部へ');
  };

  const isNewMoonNight = () => G.time.moonPhase() === 0 && G.time.isNight();
  const isFullMoonNight = () => G.time.isFullMoon() && G.time.isNight();

  // ---- 条件ごとの内訳: [達成済みか, 説明, 門の札に出す短い言い方] ----
  const CHECKS = {
    orochiDead: () => [[F().orochi_dead, '跳ねる森の主「暴食のオロチ」を倒す', 'オロチを倒すと通れる']],
    starsteel: () => [[F().starsteel_open, '星鋼の遺構で「廟守のカガチマル」を倒す', '廟守を倒すと通れる']],
    fullMoonNight: () => [[isFullMoonNight(), '満月の夜に来る(宿屋で「満月の夜まで」を選べる)', '満月の夜に開く']],
    lunaria: () => [
      [act('epic_lunahare') || done('epic_lunahare'), '満月の夜、武器を外して秘園の「遠環」と話す', '武器を外し「遠環」と話す'],
      [has('omega_core') || done('epic_lunahare'), '秘園の光る土をスコップで掘り「Ω機関」を見つける', '光る土を掘る'],
      [done('epic_lunahare'), '「Ω機関」を遠環に渡す', '「Ω機関」を遠環に渡す'],
    ],
    dragonGate: () => [
      [F().starsteel_open, '星鋼の遺構で「廟守のカガチマル」を倒す', '廟守を倒すと架かる'],
      [F().lunaria_open, '遠環に月の道を開いてもらう', '遠環に月の道を開いてもらう'],
    ],
    abyssGate: () => [
      [done('q_abyss'), 'クインシアの漁師ヤンの依頼「深き淵の御使い」を終える', '漁師ヤンの依頼を終える'],
      [F().dragon_pact, '天冠の峰で「ソルドレイク」に認められる', '天冠の竜に認められる'],
    ],
    archiveGate: () => [
      ...records().map(r => [r.ok, r.name, `六つの記録 ${recordCount()}/6・新月の夜`]),
      [isNewMoonNight(), '新月の夜に来る(宿屋で「新月の夜まで」を選べる)', '新月の夜に開く'],
    ],
  };
  const explain = cond => {
    const rows = CHECKS[cond] ? CHECKS[cond]() : [];
    if (!rows.length) return null;
    // 足りないものを先に。多いときは済んだものをまとめる(会話の板は小さい)
    const lack = rows.filter(r => !r[0]), past = rows.filter(r => r[0]);
    const list = lack.map(r => `□ ${r[1]}`);
    if (past.length && rows.length > 4) list.push(`■ ほか${past.length}つは済んでいる`);
    else list.push(...past.map(r => `■ ${r[1]}(済)`));
    return `開くには${rows.length > 1 ? ` あと${lack.length}つ` : ''}\n${list.join('\n')}`;
  };
  // 門や渦の札: 行き先と、閉じているなら「何が要るか」を遠くからでも読めるように
  const gate = p => {
    const zn = G.DATA.zones[p.to], open = !p.cond || !G.quests.conds[p.cond] || !!G.quests.conds[p.cond]();
    const name = p.name || (zn ? zn.name.split(' - ')[0] : '');
    if (open) return { open, name, text: name ? `${name}へ` : '出口' };
    const lack = (CHECKS[p.cond] ? CHECKS[p.cond]() : []).find(r => !r[0]);
    return { open, name, need: lack ? lack[2] : '', text: [name, lack && lack[2]].filter(Boolean).join(' — ') };
  };
  // 閉じた門・道を調べた/触れたときの説明(必ず何かを返す=無反応をなくす)
  const blocked = p => {
    G.audio.sfx('ui');
    const g = gate(p);
    G.dialog.open(g.name ? `${g.name}${p.type === 'portal' ? '' : 'への道'} — 閉じている` : '閉ざされた道', [explain(p.cond), p.msg || 'びくともしない…']);
  };

  // ---- 次の目的(物語の本筋を順番に1つだけ示す) ----
  const lunariaStep = () => {
    const q = act('epic_lunahare');
    if (q && q.stage >= 1) return ['秘園の遠環に「Ω機関」を渡す', '武器を外したまま話しかける。秘園へは満月の夜に、千枝の樹海の最北「月門」から入る。'];
    if (q && !has('shovel')) return ['スコップを手に入れる', 'アルバの街の雑貨屋で800ステラ。泥濘の沼野の宝箱からも手に入る。'];
    if (q) return ['秘園の光る土をスコップで掘る', '秘園の左下にある、光っている土の盛り上がりを調べる。'];
    if (G.world.zoneId === 'hisono') {
      return G.player.equipment.weapon
        ? ['武器を外す', '武器を持つ者の前に、この庭の主は姿を見せない。メニュー →「装備」→ 武器の「外す」。']
        : ['秘園の中央にいる「遠環」と話す', '武器を持たずに話しかける。'];
    }
    return [cond('fullMoonNight') ? '満月の夜に、樹海の「月門」をくぐる' : '宿屋で「満月の夜」を待ち、月門へ', 'ブレンザールの宿屋で「満月の夜まで」を選び、北の千枝の樹海のいちばん北へ。入ったら武器を外すこと。'];
  };
  const abyssStep = () => {
    const q = act('q_abyss');
    if (done('q_abyss')) return ['クインシアの桟橋から深潭へ潜る', '桟橋の先の光の渦を調べる。水中では白い泡で息を継ぎ、主「深潭のヨグリム」を倒す。'];
    if (!q) return ['クインシアの漁師ヤンと話す', 'テルツェの東、港湾都市クインシアの桟橋にいる。'];
    if (q.stage === 0) return [`共鳴水晶片を集めてヤンに渡す(${Math.min(3, G.Items.count('crystal_shard'))}/3)`, '水晶巣崖の蠍が落とす。'];
    return ['もう一度ヤンと話す', '預けた水晶を、海に沈めてもらう。クインシアの桟橋にいる。'];
  };
  // 月の道が開いた直後は素手のまま。竜に挑む前に、武器を持ち直すよう伝える
  const bareHanded = () => !G.player.equipment.weapon && Object.keys(G.player.inventory).some(id => (G.DATA.items[id] || {}).type === 'weapon');
  const dragonStep = () => bareHanded()
    ? ['武器を装備し直す', '素手のまま。「装備」で武器を持ったら、ソルドレイクに挑もう。ルナリアの中央にかかる光の橋を調べて天冠の峰へ。ルナリアへは「地図」からも行ける。', 'equip']
    : ['天冠の峰の「ソルドレイク」に挑む', 'ルナリアの中央にかかる光の橋を調べて天冠の峰へ。ルナリアへはメニューの「地図」からいつでも戻れる。'];
  // ミレイユの最初の依頼: 森の主に挑む前の、腕ならしと支度金
  const cullStep = () => {
    const q = act('q_goblin_cull');
    if (!q) return ['ミレイユから最初の依頼を受ける', 'アルバの街の広場、北西のギルド会館の前にいる。'];
    if (q.stage === 0) return [`アルバ平原でゴブリンを倒す(${q.n || 0}/5)`, 'アルバの街の東の門から平原へ出る。1体ずつ、道のそばで戦うと安全。'];
    return ['ミレイユに報告する', '報酬は600ステラとスキル書。アルバの街のギルド会館の前にいる。'];
  };
  const cullAt = () => { const q = act('q_goblin_cull'); return q && q.stage === 0 ? { zone: 'alba_field', enemy: 'goblin' } : { zone: 'alba_town', npc: 'mireille' }; };
  // 木剣のままなら、森へ行く前に鉄の剣をすすめる(買えるときだけ)
  const wpn = id => { const it = G.DATA.items[id]; return it && it.type === 'weapon' ? it.atk : 0; };
  const inBag = () => Object.keys(G.player.inventory).some(id => wpn(id) >= 9 && wpn(id) > wpn(G.player.equipment.weapon));
  const orochiStep = () => {
    if (inBag()) return ['新しい武器を装備する', 'メニュー →「装備」で武器を選び、「装備」を押す。'];
    if (wpn(G.player.equipment.weapon) < 9 && G.player.stella >= 900) return ['雑貨屋で「鉄の剣」を買う', 'アルバの街の北東、雑貨屋バルド。900ステラ。攻撃力が倍になる。残りで回復薬も。'];
    if (green()) return [`アルバ平原で腕を上げる(いま Lv${G.player.level})`, `森の主「暴食のオロチ」は手ごわい。目安はLv${LV.orochi}。平原のゴブリンや頭目を倒し、メニューの「能力」で強くなってから挑もう。もちろん、いますぐ森へ向かってもいい。`];
    return ['跳ねる森の主「暴食のオロチ」を倒す', OROCHI];
  };
  // 主に挑むのがまだ早い人には、先に腕を上げる場所を示す(森へ入ったら、もう引き止めない)
  const LV = { orochi: 5, kagachimaru: 9, sordrake: 13, yoglim: 15, archive: 18 };
  const green = () => G.player.level < LV.orochi - 1 && G.world.zoneId !== 'hane_forest';
  const orochiAt = () => inBag() ? null
    : wpn(G.player.equipment.weapon) < 9 && G.player.stella >= 900 ? { zone: 'alba_town', npc: 'alba_shop', item: 'iron_sword' } : green() ? { zone: 'alba_field', enemy: 'goblin' } : { zone: 'hane_forest', enemy: 'orochi' };
  const OROCHI = 'アルバの街 → 東のアルバ平原 → 東の跳ねる森。目安はLv5〜6。鉄の剣と回復薬を用意し、魔法(長押し)も使う。';
  const MOONGATE = { zone: 'jukai', to: 'hisono' };
  const lunariaAt = () => {
    const q = act('epic_lunahare'), here = G.world.zoneId === 'hisono';
    if (q && q.stage < 1 && !has('shovel')) return { zone: 'alba_town', npc: 'alba_shop', item: 'shovel' };
    if (!here) return moonAt();
    if (q && q.stage < 1) return { zone: 'hisono', flagId: 'dig_omega' };
    return !q && G.player.equipment.weapon ? null : { zone: 'hisono', npc: 'towa' };
  };
  const abyssAt = () => {
    const q = act('q_abyss');
    if (done('q_abyss')) return { zone: 'shintan', enemy: 'yoglim' };
    if (q && q.stage === 0 && G.Items.count('crystal_shard') < 3) return { zone: 'crystal_cliff', enemy: 'crystal_scorpion' };
    return { zone: 'quinsia', npc: 'yan_fisher' };
  };
  // ---- 夜や月を待つ時は、いちばん近い宿屋へ案内する(行っても閉じている場所へは案内しない) ----
  const INN = { alba_town: 'alba_inn', brenzal_town: 'brenzal_inn', terce_town: 'terce_inn', quinsia: 'quinsia_inn' };
  const WILD = ['alba_field', 'numano', 'hane_forest', 'jukai', 'crystal_cliff', 'ruins', 'lunaria', 'tenkan_peak'];
  const near = ids => { const z = G.world.zoneId; return ids.includes(z) ? z : reachable(z, id => ids.includes(id)).id; };
  const innAt = () => { const z = near(Object.keys(INN)); return z ? { zone: z, npc: INN[z] } : null; };
  const cond = id => !!G.quests.conds[id]();
  const shown = pick => { const e = G.world.entities.find(o => pick(o) && !o.dead); return e ? { zone: G.world.zoneId, x: e.x, y: e.y } : null; };
  const wolfAt = () => shown(o => o.defId === 'fenreed') || (G.player.level < 5 ? null : !cond('nightRare') ? innAt() : (z => z && { zone: z, enemy: 'fenreed' })(near(['alba_field', 'crystal_cliff'])));
  const moonAt = () => cond('fullMoonNight') ? MOONGATE : innAt();
  const songAt = () => {
    const m = shown(o => o.melody);
    if (m || !G.time.isNight()) return m || innAt();
    const z = near(WILD);
    return z && z !== G.world.zoneId ? { zone: z, x: 0, y: 0 } : null;
  };
  const twinAt = () => shown(o => o.doppel) || (INN[G.world.zoneId] ? null : innAt());
  // at: 目的の場所。{zone, npc | enemy | to(その行き先の渦や門) | flagId(掘る所) | cond | x,y}。決められないときは null
  const STEPS = [
    { ok: () => done('q_first_steps'), at: () => ({ zone: 'alba_town', npc: 'mireille' }), get: () => ['ギルド受付のミレイユと話す', 'アルバの街の広場、北西のギルド会館の前にいる。'] },
    { ok: () => done('q_goblin_cull') || F().orochi_dead, at: cullAt, get: cullStep },
    { ok: () => F().orochi_dead, at: orochiAt, get: orochiStep },
    { ok: () => F().starsteel_open || act('q_ruins_probe') || done('q_ruins_probe'), at: () => ({ zone: 'terce_town', npc: 'theo_scholar' }), get: () => ['テルツェの学者セオと話す', 'ブレンザールの東の水晶巣崖 → さらに東のテルツェの街。街の北西にいて、「廟守」の調査を頼んでくる。'] },
    { ok: () => F().starsteel_open, at: () => ({ zone: 'ruins', enemy: 'kagachimaru' }), get: () => ['星鋼の遺構の「廟守のカガチマル」を倒す', 'テルツェの西の水晶巣崖 → 南口から遺構へ → 光る床をたどった最深部。'] },
    { ok: () => F().fenreed_met, at: wolfAt, get: () => [cond('nightRare') || G.player.level < 5 ? '「宵闇のフェンリード」と出会う' : '宿屋で「新月の夜」を待ち、狼を探す', '黒狼フェンリードは、新月の夜か「3」のつく日の夜、アルバ平原か水晶巣崖に必ず現れる(Lv5から)。宿屋で「新月の夜まで」を選べる。倒さなくても、近づけば記録される。'] },
    { ok: () => F().lunaria_open, at: lunariaAt, get: lunariaStep },
    { ok: () => F().visited_lunaria || F().dragon_pact, at: () => G.world.zoneId === 'hisono' ? { zone: 'hisono', to: 'lunaria' } : moonAt(), get: () => G.world.zoneId === 'hisono'
      ? ['秘園の光の渦からルナリアへ入る', '秘園の右上にある光の渦を調べる。']
      : [cond('fullMoonNight') ? '満月の夜に、秘園からルナリアへ入る' : '宿屋で「満月の夜」を待ち、ルナリアへ', '樹海のいちばん北の「月門」から秘園へ入り、右上の光の渦を調べる。宿屋で「満月の夜まで」を選べる。'] },
    { ok: () => F().dragon_pact, at: () => bareHanded() ? null : ({ zone: 'tenkan_peak', enemy: 'sordrake' }), get: dragonStep },
    { ok: () => F().abyss_open, at: abyssAt, get: abyssStep },
    { ok: () => F().attunement, at: () => G.world.zoneId === 'kanade_arena' ? { zone: 'kanade_arena', enemy: 'cantabile' } : songAt(), get: () => G.world.zoneId === 'kanade_arena' ? ['「詠奏のカンタービレ」と奏でる', '二つの線が中央で重なる瞬間に当てた攻撃は、1.5倍になる。'] : [G.time.isNight() ? '夜に聞こえる旋律「♪」を調べる' : '宿屋で「次の夜」を待ち、街の外へ', '夜、街の外の場所へ入ると、すぐ近くに「♪」が現れる。見失ったら別の場所へ移ればまた現れる。宿屋で「次の夜まで」を選べる。'] },
    { ok: () => F().kagami_slain, at: () => G.world.zoneId === 'kagami_ma' ? { zone: 'kagami_ma', enemy: 'kagami' } : twinAt(), get: () => G.world.zoneId === 'kagami_ma' ? ['「無貌のカガミ」を倒す', '自分の得意な属性をまねてくる。三連の突進をかわしたあとが、攻める間。'] : ['「自分と同じ名前の人」に話しかける', 'どの街でも、入って少しすると近くに現れる。紫色の名前が目印。'] },
    { ok: () => F().archive_slain, at: () => G.world.zoneId === 'archive_layer' ? { zone: 'archive_layer', enemy: 'archive' } : cond('archiveGate') ? { zone: 'ruins', to: 'archive_layer' } : innAt(), get: () => G.world.zoneId === 'archive_layer'
      ? ['「終末のアーカイヴ」と向き合う', '記録域の中央で待っている。10秒ごとに自分の体力を巻き戻すので、短い間にまとめて削ること。']
      : [cond('archiveGate') ? '新月の夜に、遺構の廟の床を調べる' : '宿屋で「新月の夜」を待ち、遺構へ', '六つの記録がそろった。テルツェの宿屋で「新月の夜まで」を選び、星鋼の遺構の廟の床を調べる。'] },
  ];
  // 完結のあと: まだ見ていないものを、いくつか挙げる
  const rest = () => {
    const f = F(), Z = G.DATA.zones, list = [], chest = Object.keys(Z).reduce((n, z) => n + (Z[z].props || []).filter(p => p.type === 'chest' && !f[p.flagId]).length, 0);
    if (!f.fenreed_slain) list.push('宵闇のフェンリードと決着をつける');
    if (!G.Social.clan) list.push('クランに入る');
    if (chest) list.push(`開けていない宝箱(${chest})`);
    list.push('廟の床下の「書架」で、七つの星ともう一度戦う');
    return `\nまだできること: ${list.join('、')}。`;
  };
  // まだ受け取っていない報酬は、同じ街か、次の目的への道すじか、すぐ近く(2つ先の土地まで)にあれば、先に受け取りに行く
  const OWED = [
    { zone: 'alba_town', npc: 'mireille', ok: () => (act('q_goblin_cull') || {}).stage === 1, get: ['ミレイユに報告する', '報酬は600ステラとスキル書。アルバの街のギルド会館の前にいる。'] },
    { zone: 'brenzal_town', npc: 'rozzo', ok: () => F().orochi_dead && !done('q_orochi'), get: ['ロッツォにオロチ討伐を報告する', '報酬は1,500ステラと鉄の鎖帷子。ブレンザールのギルドの前にいる。'] },
    { zone: 'terce_town', npc: 'theo_scholar', ok: () => F().starsteel_open && !done('q_ruins_probe'), get: ['セオに廟守の討伐を報告する', '報酬は5,000ステラと雷の魔導書。テルツェの街の北西にいる。'] },
  ];
  const current = () => STEPS.find(x => !x.ok());
  const wants = () => { const s = current(), a = s && s.at && s.at(); return (a && a.item) || null; }; // いま買いに来た品
  for (const o of OWED) { const get = o.get; o.at = () => ({ zone: o.zone, npc: o.npc }); o.get = () => get; }
  const findOwed = () => {
    const here = G.world.zoneId, list = OWED.filter(o => o.ok());
    if (!list.length) return null;
    const same = list.find(o => o.zone === here);
    if (same) return same;
    const s = current(), a = s && s.at && s.at();
    if (a && a.zone === here) return null; // 目的がこの土地にあるなら、それを先に
    const way = a ? reachable(here, id => id === a.zone).way : [];
    const far = o => { const w = reachable(here, id => id === o.zone).way; return w.length && (way.includes(o.zone) || w.length <= 2) ? w.length : 99; };
    const best = list.map(o => [far(o), o]).sort((p, q) => p[0] - q[0])[0];
    return best[0] < 99 ? best[1] : null;
  };
  let due = null, dueAt = -1, dueKey = '';
  const owed = () => { // 道すじ探しは0.25秒ごと。受け取ったら、その場で次へ
    const t = G.player ? G.player.playT : 0, k = G.world.zoneId + OWED.map(o => +!!o.ok()).join('');
    if (k !== dueKey || Math.abs(t - dueAt) > 0.25) { dueKey = k; dueAt = t; due = findOwed(); }
    return due;
  };
  const next = () => {
    const s = current(), w = owed();
    if (!s) return { title: '七つの星をすべて見届けた', detail: `この世界の続きは、あなたの自由だ。${rest()}`, index: STEPS.length, total: STEPS.length, clear: true };
    const [title, detail, tab] = (w || s).get(), a = (w || s).at && (w || s).at();
    return { title, detail, index: STEPS.indexOf(s), total: STEPS.length, lv: a && LV[a.enemy], tab: tab || 'map' }; // tab: 目的のために開くページ
  };

  // ---- 目的の場所: いまの土地で「どこへ向かえばよいか」 ----
  const T = G.TILE;
  const open = x => !x.cond || !G.quests.conds[x.cond] || !!G.quests.conds[x.cond]();
  // 通れる道だけをたどって、目的の土地へ向かう最初の出口を返す
  const reachable = (from, hit) => {
    const Z = G.DATA.zones, seen = new Set([from]), q = [[from, null, []]];
    for (const [id, first, way] of q) { // way: 通る土地の並び
      const z = Z[id];
      if (!z) break; // 題字の丘など、一覧に無い土地
      for (const e of [...(z.exits || []), ...(z.props || []).filter(p => p.type === 'portal')]) {
        if (!open(e) || !Z[e.to] || seen.has(e.to)) continue;
        if (hit(e.to)) return { id: e.to, first: first || e, way: [...way, e.to] };
        seen.add(e.to); q.push([e.to, first || e, [...way, e.to]]);
      }
    }
    return { id: null, first: null, way: [] };
  };
  const route = (from, to) => reachable(from, id => id === to).first;
  const spot = { x: 0, y: 0, label: '', kind: '', e: null };
  const put = (kind, x, y, label, e = null) => { spot.kind = kind; spot.x = x; spot.y = y; spot.label = label; spot.e = e; return spot; };
  const nearest = list => { const p = G.player; let b = null, bd = 1e9; for (const e of list) { const d = G.U.dist(p.x, p.y, e.x, e.y) - (e === spot.e ? 60 : 0); if (d < bd) { bd = d; b = e; } } return b; };
  const locate = () => {
    const s = owed() || current(), a = s && s.at && s.at(), W = G.world;
    if (!a || !W.zone || !G.DATA.zones[W.zoneId]) return null; // 題字の丘など、一覧に無い土地
    if (a.zone !== W.zoneId) {
      const x = route(W.zoneId, a.zone);
      return x && put('exit', (x.x + (x.w || 1) / 2) * T, (x.y + (x.h || 1) / 2) * T, (G.DATA.zones[x.to] || {}).name || '');
    }
    if (a.x !== undefined) return put('spot', a.x, a.y, '');
    if (a.npc) { const e = W.entities.find(o => o.kind === 'npc' && o.id === a.npc); return e && put('npc', e.x, e.y, e.def.name, e); }
    if (a.enemy) {
      const e = nearest(W.entities.filter(o => o.kind === 'enemy' && o.defId === a.enemy && !o.dead)), name = (G.DATA.enemies[a.enemy] || {}).name || '';
      if (e) return put('enemy', e.x, e.y, name, e);
      const sp = (W.zone.spawns || []).find(o => o.enemy === a.enemy); // まだ現れていなければ、現れる場所
      return sp && put('enemy', (sp.area[0] + sp.area[2] / 2) * T, (sp.area[1] + sp.area[3] / 2) * T, name);
    }
    const pr = (W.zone.props || []).find(o => (a.to && o.to === a.to) || (a.flagId && o.flagId === a.flagId));
    return pr ? put('prop', (pr.x + 0.5) * T, (pr.y + 0.5) * T, pr.to ? (G.DATA.zones[pr.to] || {}).name || '' : '') : null;
  };
  let seenAt = -1, seenZone = '', seenP = null, now = null;
  // {x, y, label, kind: npc|enemy|exit|prop|spot, e} か null。0.25秒ごとに求め直す
  const target = () => {
    const t = G.player ? G.player.playT : 0;
    if (G.world.zoneId !== seenZone || G.player !== seenP || Math.abs(t - seenAt) > 0.25) {
      seenAt = t; seenZone = G.world.zoneId; seenP = G.player; now = G.player ? locate() : null;
    } else if (now && now.e) { now.x = now.e.x; now.y = now.e.y; }
    return now;
  };

  // 目的の土地の id(地図のしるし用)。決められないときは null
  const zone = () => { const s = owed() || current(), a = s && s.at && s.at(); return a ? a.zone : null; };

  // ---- 足もとの道しるべ: いまいる所から目的の場所まで、実際に歩ける道の、はじめの数歩 ----
  const TRAIL = 14, STEP8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], way = []; // way: [x, y, x, y, …]。使い回す
  let prev = new Int32Array(0), queue = new Int32Array(0), wayKey = '';
  const trail = () => {
    const t = target(), W = G.world, p = G.player;
    if (!t || p.airborne) { way.length = 0; wayKey = ''; return way; }
    const w = W.S.tw, h = W.S.th, sx = Math.floor(p.x / T), sy = Math.floor(p.y / T), tx = Math.floor(t.x / T), ty = Math.floor(t.y / T);
    const key = `${W.zoneId},${sx},${sy},${tx},${ty}`;
    if (key === wayKey) return way;
    wayKey = key; way.length = 0;
    if (prev.length < w * h) { prev = new Int32Array(w * h); queue = new Int32Array(w * h); }
    prev.fill(-1, 0, w * h);
    const free = (x, y) => { if (x < 0 || y < 0 || x >= w || y >= h) return false; const c = W.tile(x, y); return !W.isSolidFor(c, p) && c !== '_' && c !== 'l'; };
    // 目的地から逆にたどる
    let n = 0, found = false;
    for (const e of W.entities) if (e !== t.e && e.kind !== 'fake' && !e.dead && W.bodyOf(e)) { const x = Math.floor(e.x / T), y = Math.floor(e.y / T); if (x !== sx || y !== sy) prev[y * w + x] = -2; } // 人や看板はよけて通る
    prev[ty * w + tx] = ty * w + tx; queue[n++] = ty * w + tx;
    for (let i = 0; i < n && !found; i++) {
      const c = queue[i], x = c % w, y = (c - x) / w;
      for (const [dx, dy] of STEP8) {
        const nx = x + dx, ny = y + dy, m = ny * w + nx;
        if (!free(nx, ny) || prev[m] !== -1 || (dx && dy && (!free(nx, y) || !free(x, ny)))) continue;
        prev[m] = c; queue[n++] = m;
        if (nx === sx && ny === sy) { found = true; break; }
      }
    }
    if (!found) return way;
    for (let c = sy * w + sx, i = 0; i < TRAIL && prev[c] !== c; i++) { c = prev[c]; way.push(((c % w) + 0.5) * T, (Math.floor(c / w) + 0.5) * T); }
    // 升目の角を丸める
    for (let i = 2; i + 3 < way.length; i += 2) { way[i] = (way[i - 2] + way[i] * 2 + way[i + 2]) / 4; way[i + 1] = (way[i - 1] + way[i + 1] * 2 + way[i + 3]) / 4; }
    return way;
  };

  return { records, recordCount, explain, blocked, gate, watch, next, wants, target, zone, trail, route, isNewMoonNight, isFullMoonNight, CHECKS };
})();
