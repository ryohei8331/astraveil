'use strict';
// セーブ: 複数キャラクター対応 + 手動スロット + JSONエクスポート/インポート
// キャラごとに astraveil_v1_char_<id> に保存。同じ端末で複数人/複数キャラが独立して遊べる。
// 手動スロット(astraveil_v1_0〜2)は「ある時点の控え」。自動保存先(activeKey)には絶対にしない。
G.save = (() => {
  const PREFIX = 'beta_astraveil_v1_';
  const KEY = s => PREFIX + s;
  let activeKey = 'auto'; // 現在プレイ中キャラのキー(旧仕様互換で'auto'既定)
  const isSlot = k => typeof k === 'number';
  const isChar = k => k === 'auto' || (typeof k === 'string' && k.startsWith('char_'));
  const keyOf = slot => (slot === undefined || slot === 'auto') ? activeKey : slot;

  // localStorage はプライベートブラウズや容量不足で例外を投げる。受け止めるのはここだけ
  let usable = null;
  const store = {
    get(k) { try { return localStorage.getItem(KEY(k)); } catch (e) { return null; } },
    set(k, v) {
      try { localStorage.setItem(KEY(k), v); usable = true; } catch (e) { usable = false; console.warn('save failed', e); }
      return usable;
    },
    del(k) { try { localStorage.removeItem(KEY(k)); } catch (e) { } usable = null; },
    chars() {
      const out = [];
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith(PREFIX) && isChar(key.slice(PREFIX.length))) out.push(key.slice(PREFIX.length));
        }
      } catch (e) { }
      return out;
    },
  };
  // この端末で保存できるか(タイトルで先に知らせるため)
  const available = () => {
    if (usable === null) {
      try { localStorage.setItem('beta_astraveil_probe', '1'); localStorage.removeItem('beta_astraveil_probe'); usable = true; } catch (e) { usable = false; }
    }
    return usable;
  };
  // 名前を決めずに始めた人の名。会話では「開拓者○○さん」と呼ばれるので、肩書きの入っていた昔の名は短い名に読み替える
  const NAMELESS = 'ナナシ', OLD_NAMELESS = 'ナナシの開拓者';
  const parse = raw => {
    try {
      const d = JSON.parse(raw);
      if (!d || !d.player) return null;
      if (d.player.name === OLD_NAMELESS) d.player.name = NAMELESS;
      return d;
    } catch (e) { return null; }
  };
  const read = k => parse(store.get(k));
  const tell = text => G.dialog.open('セーブデータ', [text]);
  // 昔の記録には数値の時刻がないので、日付の文字を読み取って補う(文字のまま比べると 9日 が 24日 より新しくなる)
  const tsOf = d => d.ts || Date.parse(d.date) || 0;

  // 同じ記録を2つの画面(タブ)で開くと、古いほうの自動保存が新しい冒険を消してしまう。
  // この画面が最後に読み書きした時刻と、置いてある記録の時刻が違えば、別の画面が書いた物とみなして保存を止める
  let seen = { key: '', ts: 0 }, elsewhere = false;
  const stamp = k => { const raw = store.get(k), m = raw && /"ts":([\d.]+)/.exec(raw); return m ? +m[1] : raw ? 0 : null; }; // 記録が無ければ null
  const own = k => { seen = { key: k, ts: stamp(k) }; elsewhere = false; };
  const peek = () => {
    if (!G.player || seen.key !== activeKey) return elsewhere;
    const t = stamp(activeKey);
    if (t !== null && t !== seen.ts) elsewhere = true;
    return elsewhere;
  };
  const askElsewhere = () => G.dialog.openChoice('別の画面で遊んでいます', [
    'このキャラの冒険は、別の画面(タブ)で先へ進んでいる。この画面では、もう保存しない。',
  ], [
    { label: '新しいほうを読み込む', fn: () => load(activeKey) },
    { label: 'この画面の冒険を残す', sub: '別の画面で進めた分は消える', danger: true, fn: () => { own(activeKey); save('auto'); } },
  ]);

  const serialize = () => {
    const p = G.player, W = G.world;
    // 穴や水の上(跳躍中など)で保存すると、読み込んだ瞬間に落ちる。直前の足場を記録する
    let at = p;
    if (p.airborne || '_~'.includes(W.tileUnder(p))) {
      const c = W.tileUnder(p.lastSafe);
      if (!W.isSolidFor(c, p) && c !== '_') at = p.lastSafe;
    }
    return {
      version: 1, date: new Date().toLocaleString('ja-JP'), ts: Date.now(),
      player: {
        name: p.name, x: at.x, y: at.y, level: p.level, exp: p.exp, statPoints: p.statPoints,
        base: p.base, hp: p.hp, mp: p.mp, stm: p.stm, hunger: p.hunger, stella: p.stella,
        inventory: p.inventory, equipment: p.equipment,
        skillsKnown: p.skillsKnown, hotbar: p.hotbar, proficiency: p.proficiency,
        element: p.element, elements: p.elements, friends: p.friends, curse: p.curse,
        kills: p.kills, deaths: p.deaths, playT: p.playT,
        growth: p.growth || {}, growthMi: p.growthMi || {}, growthGained: p.growthGained || {},
        customSkills: p.customSkills || [], tutorDone: !!p.tutorDone, hints: p.hints || {},
      },
      social: G.Social ? G.Social.save() : null,
      pet: G.Pet ? G.Pet.save() : null,
      zone: G.world.zoneId,
      respawn: G.game.respawnPoint,
      quests: G.quests.save(),
      time: G.time.save(),
    };
  };

  // 保存できたら true。手動スロットには持ち主のキャラを書き添える(ロード後の自動保存先になる)
  let warnedAt = 0;
  const save = slot => {
    if (!G.player || !G.world.zoneId) return false;
    const k = keyOf(slot);
    if (!isSlot(k) && peek()) return false; // 別の画面の記録を上書きしない(知らせは main.js から)
    const d = serialize();
    if (isSlot(k)) d.charKey = activeKey;
    const ok = store.set(k, JSON.stringify(d));
    if (ok && !isSlot(k)) seen = { key: k, ts: d.ts };
    if (ok) warnedAt = 0;
    else if (!isSlot(k) && Date.now() - warnedAt > 180000) { // 黙って失敗しない(ただし繰り返しすぎない)
      warnedAt = Date.now();
      G.ui.toast('自動保存できなかった。端末の空き容量か、プライベートブラウズの設定を確認してほしい。メニューの「書き出し」で控えは残せる');
    }
    return ok;
  };

  const meta = slot => {
    const k = keyOf(slot);
    try {
      const d = read(k);
      if (!d) return null;
      const zone = G.DATA.zones[d.zone];
      return {
        key: k, name: d.player.name, level: d.player.level,
        zone: zone ? zone.name : d.zone, date: d.date, ts: tsOf(d),
        kills: d.player.kills || 0, playMin: Math.floor((d.player.playT || 0) / 60),
        fame: d.social ? (d.social.fame || 0) : 0, clan: d.social ? d.social.clan : null,
      };
    } catch (e) { return null; }
  };

  // 全キャラクター一覧(新しい順)
  const roster = () => store.chars().map(meta).filter(Boolean).sort((a, b) => b.ts - a.ts);

  const applyData = (d, key) => {
    activeKey = key; own(key);
    // 前のキャラの状態を引き継がない
    G.game.timers.length = 0;
    G.game.pendingZone = null; G.game.fade = 0; G.game.fadeDir = 0; G.game.autosaveT = 0;
    if (G.Social && G.Social.reset) G.Social.reset();
    G.quests.reset(); G.time.reset();
    const p = G.Player.create(d.player.name);
    Object.assign(p, d.player);
    if (G.SkillForge) G.SkillForge.restore(p);
    if (G.Social && d.social) G.Social.load(d.social);
    if (G.Pet) { G.Pet.reset(); if (d.pet) G.Pet.load(d.pet); }
    G.quests.load(d.quests);
    G.time.load(d.time);
    G.game.respawnPoint = d.respawn;
    G.game.modeStack = ['play'];
    G.ui.resetWorldChange();
    G.game.timeScale = 1;
    G.world.load(d.zone, Math.floor(d.player.x / G.TILE), Math.floor(d.player.y / G.TILE));
    p.x = d.player.x; p.y = d.player.y;
    const W = G.world, T = G.TILE, bad = (tx, ty) => { const c = W.tile(tx, ty); return W.isSolidFor(c, p) || c === '_'; };
    if (bad(Math.floor(p.x / T), Math.floor(p.y / T))) { // 壁や穴の中で保存されていたら、いちばん近い足場へ
      let bd = Infinity;
      for (let ty = 0; ty < W.S.th; ty++) for (let tx = 0; tx < W.S.tw; tx++) {
        const x = (tx + 0.5) * T, y = (ty + 0.5) * T, q = G.U.dist(d.player.x, d.player.y, x, y);
        if (q < bd && !bad(tx, ty)) { bd = q; p.x = x; p.y = y; }
      }
    }
    p.lastSafe = { x: p.x, y: p.y };
    G.game.restIfHot(); // 戦いのさなかの記録なら、触れるまで待つ
    G.ui.chat(`[SYSTEM] おかえりなさい、${p.name}さん(前回: ${d.date})`);
    // 導入の会話の途中で閉じた人は最初の依頼を受けておらず、受付に話しても進まない
    if (!G.quests.completed.q_first_steps) G.quests.start('q_first_steps');
  };

  // キャラの切り替え。別のキャラへ移るときは、いまのキャラを先に保存する
  const switchTo = (d, key) => {
    if (G.game.playing() && key !== activeKey && !save('auto')) {
      tell(`いまの${G.player.name}を保存できないので、読み込みをやめた。`);
      return false;
    }
    if (!G.DATA.zones[d.zone]) { d.zone = 'alba_town'; d.player.x = d.player.y = 12.5 * G.TILE; }
    try { applyData(d, key); return true; }
    catch (e) { // 中途半端な状態のまま自動保存させない
      console.error('load failed', e);
      G.player = null; G.game.modeStack = ['title'];
      tell('データが壊れていて、読み込めなかった。');
      return false;
    }
  };

  // ---- 手動スロットの持ち主 ----
  // 昔のスロットには持ち主の記録がない。a が b の過去と言えるかを、減ることのない記録だけで比べる
  const isPast = (a, b) => {
    const qa = a.quests || {}, qb = b.quests || {};
    return ['playT', 'kills', 'deaths', 'level'].every(k => (a.player[k] || 0) <= (b.player[k] || 0))
      && Object.keys(qa.completed || {}).every(k => k in (qb.completed || {}))
      && Object.keys(qa.flags || {}).every(k => k in (qb.flags || {}));
  };
  const namesakes = d => store.chars().filter(k => { const c = read(k); return c && c.player.name === d.player.name; });
  // 同じ名前のキャラが1人だけいて、同じ冒険の続きと言えるときだけ持ち主とみなす(同名の別人を上書きしない)
  const guessOwner = d => {
    const same = namesakes(d), c = same.length === 1 && read(same[0]);
    return c && (isPast(d, c) || isPast(c, d)) ? same[0] : null;
  };
  const ownerOf = d => isChar(d.charKey) ? d.charKey : guessOwner(d);

  // asNew: 持ち主が推測のとき、上書きせず別のキャラとして読み込む
  const load = (slot, asNew) => {
    const k = keyOf(slot), raw = store.get(k), d = parse(raw);
    if (!d) { tell(raw ? 'データが壊れていて、読み込めなかった。' : 'セーブデータがない。'); return false; }
    if (!isSlot(k)) return switchTo(d, k);
    const key = (!asNew && ownerOf(d)) || makeKey();
    if (d.charKey !== key) { d.charKey = key; store.set(k, JSON.stringify(d)); } // 次に読み込むとき増殖しないように
    return switchTo(d, key);
  };

  const label = m => `「${m.name} Lv.${m.level}」`;
  // メニューの「ロード」: 何が起きるかを伝えてから
  const askLoad = slot => {
    const d = read(slot), m = meta(slot);
    if (!d) { load(slot); return; }
    const owner = ownerOf(d), om = owner && meta(owner), mine = owner === activeKey;
    const now = om && mine ? { ...om, level: G.player.level } : om;
    const text = [`記録${slot + 1}の${label(m)}(${m.zone}・${m.date})を読み込む?`];
    if (now) text.push(`${mine ? 'いまの' : '一覧の'}${label(now)}は、この時点に戻る。`);
    if (!mine) text.push(`いまの${label(G.player)}は、保存してから切り替える。`);
    const go = asNew => () => load(slot, asNew);
    const choices = [{ label: now ? 'この時点に戻す' : '読み込む', fn: go(false) }];
    if (now && !d.charKey) choices.push({ label: '別のキャラとして読み込む', fn: go(true) });
    G.dialog.openChoice('ロード', [text.join('\n')], [...choices, { label: 'やめる', cancel: true }]);
  };
  // メニューの「保存」: 空きスロットならすぐ保存、使用中なら確認
  const askSave = slot => {
    const m = meta(slot);
    const run = () => {
      if (save(slot)) G.ui.toast(`記録${slot + 1}に保存した`);
      else tell('保存できなかった。端末の空き容量か、プライベートブラウズの設定を確認してほしい。');
    };
    if (!m) { run(); return; }
    G.dialog.openChoice('保存', [
      `記録${slot + 1}には${label(m)}(${m.zone}・${m.date})が入っている。\nいまの${label(G.player)}で上書きする?`,
    ], [{ label: '上書きする', fn: run }, { label: 'やめる', cancel: true }]);
  };

  // 以前はスロット2・3をロードすると、その後の自動保存が一覧に出ないスロットへ書かれていた。
  // 取り残された続きを、起動時に一度だけキャラとして一覧へ戻す(元のデータは消さない)
  const rescue = () => {
    const found = [];
    for (const slot of [1, 2]) {
      const d = read(slot);
      if (!d || d.charKey) continue;
      const same = namesakes(d).filter(k => isPast(read(k), d)); // 一覧のキャラが、このスロットの過去と言えるときだけ
      const best = Math.max(...same.map(k => read(k).player.playT || 0));
      if (!same.length || (d.player.playT || 0) < best + 120) continue;
      d.charKey = makeKey();
      const raw = JSON.stringify(d);
      if (!store.set(d.charKey, raw)) continue; // 空きがなければ次の起動でもう一度
      store.set(slot, raw);
      found.push(`記録${slot + 1}に${label(d.player)}の続きが残っていたので、キャラクター一覧に戻した。`);
    }
    if (found.length) G.dialog.open('記録の復旧', [found.join('\n') + '\n「キャラクター選択」から続きを遊べる。']);
    return found.length;
  };

  const makeKey = () => 'char_' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
  const newCharKey = () => { activeKey = makeKey(); own(activeKey); return activeKey; };
  const setActive = k => { activeKey = k; };
  const removeChar = key => store.del(key);
  const activeKeyOf = () => activeKey;

  // タイトルへ戻る(ページを開き直す)。保存できない時は、黙って冒険を捨てずに、どうするかを聞く
  const goHome = () => {
    if (save('auto')) { location.reload(); return; }
    if (elsewhere) { askElsewhere(); return; }
    G.dialog.openChoice('保存できなかった', [
      '端末の空き容量か、プライベートブラウズの設定のために、いまの冒険を保存できない。\nこのまま戻ると、前に保存した所からの続きになる。',
    ], [
      { label: 'ファイルに書き出す', sub: '後でタイトルの「ファイルから追加」で戻せる', fn: exportJson },
      { label: '保存せずに戻る', danger: true, fn: () => location.reload() },
      { label: 'やめる', cancel: true },
    ]);
  };

  const exportJson = () => {
    if (!G.player) return;
    const blob = new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `astraveil_${G.player.name}_Lv${G.player.level}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000); // Safariは保存し終える前に消すと空になる
    G.ui.toast('セーブデータを書き出した');
  };

  const importJson = () => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        const d = parse(r.result);
        if (!d || !d.zone || typeof d.player.name !== 'string' || !Number.isFinite(d.player.x) || !Number.isFinite(d.player.y)) {
          tell('このファイルは読み込めない。書き出したセーブデータ(JSON)を選んでほしい。');
          return;
        }
        delete d.charKey;
        const k = makeKey();
        if (!store.set(k, JSON.stringify(d))) { tell('空き容量が足りず、キャラを追加できなかった。'); return; }
        if (switchTo(d, k)) G.ui.toast('セーブデータを読み込んだ(新しいキャラとして追加)');
      };
      r.readAsText(f);
    };
    inp.click();
  };

  return {
    NAMELESS, peek, askElsewhere, goHome, get elsewhere() { return elsewhere; },
    save, load, askSave, askLoad, rescue, available, meta, roster, newCharKey, setActive, removeChar, activeKeyOf, exportJson, importJson,
  };
})();
