'use strict';
// 案内役: 「次に何をすればいいか」「なぜ開かないか」を一か所で判定する。
// 門・出口・クエスト画面・HUDはすべてここを読む(文言の二重管理で嘘のヒントを出さないため)。
G.Guide = (() => {
  const F = () => G.quests.flags;
  const done = id => !!G.quests.completed[id];
  const act = id => G.quests.active[id];
  const has = id => G.Items.count(id) > 0;

  // ---- 六つの記録(アーカイヴ層の鍵) ----
  const RECORDS = [
    { flag: 'fenreed_met', name: '宵闇のフェンリードと出会う', how: '新月の夜か「3」のつく日の夜、アルバ平原か水晶巣崖(Lv5から)' },
    { flag: 'starsteel_open', name: '廟守のカガチマルを倒す', how: '星鋼の遺構の最深部(水晶巣崖の南口から)' },
    { flag: 'dragon_pact', name: '天冠のソルドレイクに認められる', how: 'ルナリアの光の橋 → 天冠の峰' },
    { flag: 'abyss_open', name: '深潭のヨグリムを倒す', how: 'クインシアの桟橋 → 深潭' },
    { flag: 'attunement', name: '詠奏のカンタービレと奏でる', how: '夜に街の外を歩くと聞こえる旋律「♪」を調べる' },
    { flag: 'kagami_slain', name: '無貌のカガミを倒す', how: '街に現れる「自分と同じ名前の人」に話しかける' },
  ];
  const records = () => RECORDS.map(r => ({ ...r, ok: !!F()[r.flag] }));
  const recordCount = () => records().filter(r => r.ok).length;

  const isNewMoonNight = () => G.time.moonPhase() === 0 && G.time.isNight();
  const isFullMoonNight = () => G.time.isFullMoon() && G.time.isNight();

  // ---- 条件ごとの内訳: [達成済みか, 説明] ----
  const CHECKS = {
    orochiDead: () => [[F().orochi_dead, '跳ねる森の主「暴食のオロチ」を倒す']],
    starsteel: () => [[F().starsteel_open, '星鋼の遺構で「廟守のカガチマル」を倒す']],
    fullMoonNight: () => [[isFullMoonNight(), '満月の夜に来る(宿屋で「満月の夜まで」を選べる)']],
    lunaria: () => [
      [act('epic_lunahare') || done('epic_lunahare'), '満月の夜、武器を外して秘園の「遠環」と話す'],
      [has('omega_core') || done('epic_lunahare'), '秘園の光る土をスコップで掘り「Ω機関」を見つける'],
      [done('epic_lunahare'), '「Ω機関」を遠環に渡す'],
    ],
    dragonGate: () => [
      [F().starsteel_open, '星鋼の遺構で「廟守のカガチマル」を倒す'],
      [F().lunaria_open, '遠環に月の道を開いてもらう'],
    ],
    abyssGate: () => [
      [done('q_abyss'), 'クインシアの漁師ヤンの依頼「深き淵の御使い」を終える'],
      [F().dragon_pact, '天冠の峰で「ソルドレイク」に認められる'],
    ],
    archiveGate: () => [
      ...records().map(r => [r.ok, r.name]),
      [isNewMoonNight(), '新月の夜に来る(宿屋で「新月の夜まで」を選べる)'],
    ],
  };
  const explain = cond => {
    const rows = CHECKS[cond] ? CHECKS[cond]() : [];
    if (!rows.length) return null;
    return `開く条件(${rows.filter(r => r[0]).length}/${rows.length})\n` + rows.map(([ok, t]) => `${ok ? '✅' : '⬜'} ${t}`).join('\n');
  };
  // 閉じた門・道を調べた/触れたときの説明(必ず何かを返す=無反応をなくす)
  const blocked = ({ cond, msg }) => {
    G.audio.sfx('ui');
    G.dialog.open('閉ざされた道', [msg || 'びくともしない…', explain(cond)]);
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
        : ['秘園の中央にいる「遠環」と話す', '武器を持たず、満月の夜のうちに話しかける。'];
    }
    return ['満月の夜に、樹海の「月門」をくぐる', 'ブレンザールの宿屋で「満月の夜まで」を選び、北の千枝の樹海のいちばん北へ。入ったら武器を外すこと。'];
  };
  const abyssStep = () => {
    const q = act('q_abyss');
    if (done('q_abyss')) return ['クインシアの桟橋から深潭へ潜る', '桟橋の先の光の渦を調べる。水中では白い泡で息を継ぎ、主「深潭のヨグリム」を倒す。'];
    if (!q) return ['クインシアの漁師ヤンと話す', 'テルツェの東、港湾都市クインシアの桟橋にいる。'];
    if (q.stage === 0) return [`共鳴水晶片を集めてヤンに渡す(${Math.min(3, G.Items.count('crystal_shard'))}/3)`, '水晶巣崖の蠍が落とす。'];
    return ['もう一度ヤンと話す', '水晶を海に沈めてもらう。'];
  };
  const STEPS = [
    { ok: () => done('q_first_steps'), get: () => ['ギルド受付のミレイユと話す', 'アルバの街の広場、北西のギルド会館の前にいる。'] },
    { ok: () => F().orochi_dead, get: () => ['跳ねる森の主「暴食のオロチ」を倒す', 'アルバの街 → 東のアルバ平原 → 東の跳ねる森。厳しければ平原でレベルを上げ、雑貨屋で回復薬を買う。'] },
    { ok: () => F().starsteel_open, get: () => ['星鋼の遺構の「廟守のカガチマル」を倒す', 'ブレンザールの東の水晶巣崖 → 南口から遺構へ → 光る床をたどった最深部。'] },
    { ok: () => F().fenreed_met, get: () => ['「宵闇のフェンリード」と出会う', '新月の夜か「3」のつく日の夜、アルバ平原か水晶巣崖に必ず現れる(Lv5から)。倒さなくても、近づけば記録される。'] },
    { ok: () => F().lunaria_open, get: lunariaStep },
    { ok: () => F().dragon_pact, get: () => ['天冠の峰の「ソルドレイク」に挑む', 'ルナリアの中央にかかる光の橋を調べて天冠の峰へ。'] },
    { ok: () => F().abyss_open, get: abyssStep },
    { ok: () => F().attunement, get: () => ['夜に聞こえる旋律「♪」を調べる', '夜、街の外の場所へ入ると近くに「♪」が現れる(一晩に一度)。宿屋で「次の夜まで」を選ぶと早い。'] },
    { ok: () => F().kagami_slain, get: () => ['「自分と同じ名前の人」に話しかける', '街に入ると、ときどき紛れ込んでいる。いなければ街に入り直す。'] },
    { ok: () => F().archive_slain, get: () => ['新月の夜に、遺構の廟の床を調べる', '六つの記録がそろった。テルツェの宿屋で「新月の夜まで」を選び、星鋼の遺構の最深部へ。'] },
  ];
  const next = () => {
    const s = STEPS.find(x => !x.ok());
    if (!s) return { title: '七つの星をすべて見届けた', detail: 'この世界の続きは、あなたの自由だ。', index: STEPS.length, total: STEPS.length, clear: true };
    const [title, detail] = s.get();
    return { title, detail, index: STEPS.indexOf(s), total: STEPS.length };
  };

  return { records, recordCount, explain, blocked, next, isNewMoonNight, isFullMoonNight, CHECKS };
})();
