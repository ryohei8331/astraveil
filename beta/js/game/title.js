'use strict';
// タイトル: 生きた景色の上に題字と少しの行だけ。名前の記入、接続の演出、クレジットと、倒れた時の画面。
// 景色は vista.js(3D)。使えない時は、同じ景色の静止画(title_still.js)。
G.title = (() => {
  const T = G.Theme, C = T.C;
  const S = { step: 'main', page: 0, t: 0, tip: null, connecting: 0, pendingName: '', stepT: 0, was: '', deadT: 0 };

  const CONNECT = 1; // 接続の演出(秒)
  const COVER = 0.35; // うち、画面を覆うまで

  const btn = (ctx, x, y, w, h, label, fn, o = {}) => T.button(ctx, x, y, w, h, { label, fn, kind: 'ghost', size: 14, r: Math.min(12, h / 2), ...o });

  const startNewGame = name => {
    S.step = 'connecting'; S.connecting = 0; S.tick = performance.now();
    S.pendingName = name || G.save.NAMELESS; // 名前は、あとからメニューの「設定」で変えられる
    S.tip = G.Loading.tip(1);
    G.audio.sfx('warp');
  };
  const askName = () => { G.NameField.open(); S.step = 'name'; G.audio.sfx('ui'); };

  // ---- 3Dの支度が済むまでの(使えない時はずっとの)絵 ----
  // 同じ景色を先に撮っておいた1枚(title_still.js)。3Dが届くと、絵がそのまま動き出したように見える
  const stills = {};
  const still = (ctx, w, h) => {
    const k = w > h ? 'wide' : 'tall', src = G.titleStill && G.titleStill[k];
    ctx.fillStyle = G.Sprite.memoGrad(`title-dark-${h}`, () => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#3c3a5c'); g.addColorStop(0.5, '#8a6a78'); g.addColorStop(1, '#1c2418'); return g; });
    ctx.fillRect(0, 0, w, h);
    if (!src || typeof Image === 'undefined') return;
    let q = stills[k];
    if (!q) { q = stills[k] = { im: new Image(), t: 0 }; q.im.src = src; }
    if (!q.im.complete || !q.im.naturalWidth) return;
    // 画角を上下に少し広く撮ってある。3Dのカメラと同じ大きさに重なるように置く
    const H = h * G.titleStill.over, iw = q.im.naturalWidth, ih = q.im.naturalHeight, s = Math.max(H / ih, w / iw);
    q.t = Math.min(1, q.t + (G.game.frameDt || 1 / 60) / 0.35);
    const A0 = ctx.globalAlpha;
    ctx.globalAlpha = A0 * q.t;
    ctx.drawImage(q.im, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
    ctx.globalAlpha = A0;
  };

  // 題字の周りだけを沈める
  const veil = (ctx, w, h, wide, deep) => {
    if (deep) { ctx.fillStyle = `rgba(8,12,24,${0.66 * T.ease(S.stepT / 0.25)})`; ctx.fillRect(0, 0, w, h); return; }
    if (wide) {
      ctx.fillStyle = G.Sprite.memoGrad(`titleL${w}`, () => { const g = ctx.createLinearGradient(0, 0, w * 0.62, 0); g.addColorStop(0, 'rgba(8,12,26,.62)'); g.addColorStop(0.6, 'rgba(8,12,26,.34)'); g.addColorStop(1, 'rgba(8,12,26,0)'); return g; });
      ctx.fillRect(0, 0, w * 0.62, h);
    } else {
      ctx.fillStyle = G.Sprite.memoGrad(`titleT${h}`, () => { const g = ctx.createLinearGradient(0, 0, 0, h * 0.44); g.addColorStop(0, 'rgba(8,12,26,.56)'); g.addColorStop(0.55, 'rgba(8,12,26,.30)'); g.addColorStop(1, 'rgba(8,12,26,0)'); return g; });
      ctx.fillRect(0, 0, w, h * 0.44);
      ctx.fillStyle = G.Sprite.memoGrad(`titleB${h}`, () => { const g = ctx.createLinearGradient(0, h * 0.6, 0, h); g.addColorStop(0, 'rgba(8,12,26,0)'); g.addColorStop(1, 'rgba(8,12,26,.72)'); return g; });
      ctx.fillRect(0, h * 0.6, w, h * 0.4);
    }
  };
  const heading = (ctx, text, cx, y, w = 390) => { let size = 19; while (size > 13 && T.spaced(ctx, text, T.font(size, 'bold', 'mincho'), 4) > w - 44) size--; T.text(ctx, text, cx, y, { size, weight: 'bold', face: 'mincho', align: 'center', spacing: 4 }); T.rule(ctx, cx, y + 13, 180); };
  const go = step => () => { S.step = step; S.page = 0; G.audio.sfx('ui'); };

  // 記録の一覧。読むのに時間がかかるので、0.5秒ごとに読み直す
  let list = [], listT = 0;
  const heroes = () => {
    if (S.t >= listT || S.t < listT - 1) { list = G.save.roster(); listT = S.t + 0.5; }
    return list;
  };

  // ---- 最初の画面 ----
  const drawMain = (ctx, w, h, wide, dpr) => {
    const si = G.input.safe(), roster = heroes(), has = roster.length > 0;
    G.Vista.lift = has ? 1 : 0; // ボタンが1段増える分、景色を持ち上げる
    const mw = wide ? Math.min(330, w * 0.44) : Math.min(360, w - 40), mx = wide ? si.left + 34 : (w - mw) / 2, cx = mx + mw / 2;
    // 題字
    const lw = wide ? mw - 10 : Math.min(330, w - 56), base = wide ? Math.max(si.top + 10 + G.Logo.height(lw), h * 0.345) : Math.max(si.top + 34 + G.Logo.height(lw), h * 0.185);
    const a = T.ease((S.t - 0.2) / 1.2), A0 = ctx.globalAlpha;
    ctx.globalAlpha = A0 * a;
    if (!wide) T.text(ctx, '星鋼紀の崩壊より、千年', cx, base - G.Logo.height(lw) - 8, { size: 12, align: 'center', spacing: 4, face: 'mincho', color: '#eadfc2' });
    G.Logo.draw(ctx, cx, base, lw, dpr, S.t);
    T.text(ctx, 'アストラヴェイル・オンライン', cx, base + 27, { size: 13, weight: 'bold', align: 'center', spacing: 3.4, face: 'mincho', color: '#f0e8d4' });
    if (!G.save.available()) T.text(ctx, 'いまは保存できない。これからの記録は残らない', cx, base + 47, { size: 12, weight: 'bold', align: 'center', color: C.coral });
    ctx.globalAlpha = A0;
    // 行: 一番使う物を大きく、残りは横に並べる
    const rows = [];
    if (has) {
      rows.push([48, [[`続きから`, () => G.save.load(roster[0].key), { kind: 'main', size: 15, sub: `${roster[0].name}  Lv.${roster[0].level}` }]]]);
      rows.push([44, [['新しいキャラ', askName, {}], ['キャラクター選択', go('chars'), {}]]]);
    } else rows.push([50, [['はじめから', askName, { kind: 'main', size: 16 }]]]);
    rows.push([44, [['操作方法', () => G.ui.openManual(), { size: 13 }], ['パッチノート', () => G.menus.openBoard('patch'), { size: 13 }], ['クレジット', go('credits'), { size: 13 }]]]);
    const gap = 8, foot = Math.max(si.bottom, 8) + (wide ? 20 : 30);
    let y = h - foot - rows.reduce((n, r) => n + r[0] + gap, -gap);
    for (const [rh, items] of rows) {
      const bw = (mw - gap * (items.length - 1)) / items.length;
      items.forEach(([label, fn, o], i) => btn(ctx, mx + i * (bw + gap), y, bw, rh, label, fn, { pad: 8, ...o }));
      y += rh + gap;
    }
    const note = 'ひとりで遊ぶ作品。オンラインの要素はすべて演出です。';
    T.text(ctx, note, cx, h - Math.max(si.bottom, 8) - (wide ? 2 : 8), { size: 11, align: 'center', color: 'rgba(230,226,212,.78)', max: mw + 20 });
    T.text(ctx, `ver ${G.VERSION}`, w - si.right - 12, si.top + 20, { size: 11, align: 'right', color: 'rgba(230,226,212,.62)' });
  };

  const draw = (ctx, w, h, seen = 0) => {
    const rdt = G.game.frameDt || 1 / 60;
    S.t += rdt;
    if (S.was !== S.step) { S.was = S.step; S.stepT = 0; }
    S.stepT += rdt;
    const dpr = Math.min(2, window.devicePixelRatio || 1), wide = w > h && h < 560;
    if (seen < 1) { ctx.globalAlpha = 1 - T.ease(seen); still(ctx, w, h); ctx.globalAlpha = 1; }
    if (S.step === 'connecting') { connecting(ctx, w, h, rdt); return; }
    const over = G.game.mode; // 上に開いている画面
    if (G.Vista.prepare) G.Vista.prepare(S.step === 'name');
    veil(ctx, w, h, wide, S.step !== 'main' || over !== 'title');
    if (over === 'menu' || over === 'board') return; // 遊び方やお知らせの後ろには、景色だけ
    if (S.step === 'main') { drawMain(ctx, w, h, wide, dpr); return; }

    // 下の段(戻るなど)は画面の下端に固定し、残りの高さに中身を収める
    const si = G.input.safe(), topY = si.top + 8, footY = h - Math.max(si.bottom, 14) - 44;
    const bw = Math.min(340, w - 40), bx = w / 2 - bw / 2;
    const back = () => btn(ctx, bx, footY, bw, 44, '戻る', go('main'), { kind: 'plain' });
    if (S.step === 'name') {
      // 文字盤は下半分をおおうので、欄とボタンは上に寄せる
      const F = G.NameField, y0 = wide ? topY + 58 : Math.max(topY + 96, h * 0.24), name = F.value;
      heading(ctx, '開拓者の名前', w / 2, y0 - 30);
      F.at(ctx, bx, y0, bw);
      // 横に並べる時は、10文字の名前がそのまま入る幅を「はじめる」に渡す
      const by = y0 + F.H + 14, row = wide ? Math.min(520, w - si.left - si.right - 24) : bw, rx = w / 2 - row / 2, main = wide ? Math.round((row - 8) * 0.6) : bw;
      btn(ctx, rx, by, main, 50, name ? `「${name}」ではじめる` : 'この名前ではじめる', name ? () => startNewGame(name) : null, { kind: 'main', size: 15, pad: 10, off: !name });
      btn(ctx, wide ? rx + main + 8 : rx, wide ? by : by + 58, wide ? row - main - 8 : bw, 50, '名前はあとで決める', () => startNewGame(''), { kind: 'plain', size: 14, pad: 10 });
      T.text(ctx, `${F.MAX}文字まで。あとからメニューの「設定」で変えられる`, w / 2, by + (wide ? 72 : 130), { size: 12, align: 'center', color: C.dim, max: w - 24 });
      back();
    }
    if (S.step === 'chars') {
      const roster = heroes();
      const cols = w >= 700 && roster.length > 1 ? 2 : 1, cardW = Math.min(cols === 2 ? 760 : 560, w - si.left - si.right - 24), cx = w / 2 - cardW / 2;
      const roomy = cardW >= 520, listY = topY + 66, listEnd = roomy ? footY - 6 : footY - 56; // 狭い画面では読み込みボタンを1段上へ
      const cardH = 66, per = cols * Math.max(1, Math.floor((listEnd - listY) / (cardH + 7)));
      const pages = Math.max(1, Math.ceil(roster.length / per));
      S.page = Math.min(S.page, pages - 1);
      heading(ctx, 'キャラクター選択' + (pages > 1 ? ` ${S.page + 1}/${pages}` : ''), w / 2, topY + 26);
      if (pages > 1) {
        const turn = d => () => { S.page = (S.page + pages + d) % pages; G.audio.sfx('ui'); };
        btn(ctx, cx, topY, 52, 44, '◀', turn(-1), { kind: 'plain', size: 15 });
        btn(ctx, cx + cardW - 52, topY, 52, 44, '▶', turn(1), { kind: 'plain', size: 15 });
      }
      T.text(ctx, 'このブラウザの中だけに保存される', w / 2, topY + 58, { size: 11, align: 'center', color: C.dim });
      roster.slice(S.page * per, (S.page + 1) * per).forEach((m, i) => {
        const one = (cardW - 10 * (cols - 1)) / cols, tw = one - 84 - 28;
        const rx = cx + (i % cols) * (one + 10), ry = listY + Math.floor(i / cols) * (cardH + 7);
        btn(ctx, rx, ry, one - 84, cardH, '', () => G.save.load(m.key), { kind: 'plain' });
        T.text(ctx, `${m.name}  Lv.${m.level}${m.clan ? '  ' + m.clan : ''}`, rx + 14, ry + 23, { size: 15, weight: 'bold', max: tw, shadow: 0 });
        T.text(ctx, `${m.zone} / 討伐 ${m.kills} / 名声 ${m.fame} / ${m.playMin}分`, rx + 14, ry + 41, { size: 11, color: C.dim, max: tw, shadow: 0 });
        T.text(ctx, `前回: ${m.date}`, rx + 14, ry + 56, { size: 11, color: C.dim, max: tw, shadow: 0 });
        btn(ctx, rx + one - 76, ry + 10, 76, 46, '削除', () => G.dialog.openChoice('キャラクターの削除', [
          `「${m.name} Lv.${m.level}」を削除する? 元には戻せない。`,
        ], [{ label: 'やめる', cancel: true }, { label: '削除する', fn: () => { G.save.removeChar(m.key); listT = 0; } }]), { kind: 'danger', size: 13 });
      });
      if (over === 'dialog') return; // 削除の確認が下に出ている間、下の段は引っこめる
      const n = roomy ? 3 : 2, fw = (cardW - 8 * (n - 1)) / n;
      btn(ctx, cx, footY, fw, 44, '戻る', go('main'), { kind: 'plain' });
      btn(ctx, cx + fw + 8, footY, fw, 44, '新しいキャラ', askName, { kind: 'main' });
      if (roomy) btn(ctx, cx + (fw + 8) * 2, footY, fw, 44, 'ファイルから追加', () => G.save.importJson(), { kind: 'plain', size: 13 });
      else btn(ctx, cx, footY - 52, cardW, 44, 'ファイルから追加(書き出したデータ)', () => G.save.importJson(), { kind: 'plain', size: 13 });
    }
    if (S.step === 'credits') {
      const credits = [
        ['創設プランナー', '東雲創一郎', '胃痛と戦いながら世界を設計'],
        ['リードシステムエンジニア', '氷渡律', '物理法則の番人'],
        ['グラフィックディレクター', '岩戸境', '千年後の空の色を決めた人'],
        ['運営プロデューサー', '宮薙美影', '2,800万人の眠りを守る'],
      ];
      const lh = Math.min(62, (footY - topY - 100) / 4), y0 = Math.max(topY + 74, (footY - credits.length * lh) / 2 + 10);
      heading(ctx, 'ASTRAVEIL ONLINE 開発チーム', w / 2, y0 - 44, w);
      credits.forEach(([job, name, note], i) => {
        const y = y0 + i * lh;
        T.text(ctx, job, w / 2, y, { size: 11, align: 'center', color: C.gold });
        T.text(ctx, lh < 50 ? `${name}  ${note}` : name, w / 2, y + 20, { size: lh < 50 ? 13 : 16, weight: 'bold', face: 'mincho', align: 'center', max: w - 30 });
        if (lh >= 50) T.text(ctx, note, w / 2, y + 36, { size: 11, align: 'center', color: C.dim });
      });
      T.text(ctx, 'そして——このゲームを「攻略」しようとする、あなたに。', w / 2, Math.min(footY - 14, y0 + 4 * lh + 14), { size: 12, align: 'center', max: w - 20 });
      back();
    }
  };

  // 接続の演出。終わったらそのまま読み込みの画面へ続く
  const connecting = (ctx, w, h, rdt) => {
    // 初めての支度で画面が止まることがあるので、実際に過ぎた時間で進める
    const now = performance.now();
    S.connecting = Math.min(CONNECT, S.connecting + Math.max(rdt, (now - S.tick) / 1000));
    S.tick = now;
    G.Loading.paint(ctx, w, h, { a: T.ease(S.connecting / COVER), zone: 'alba_town', k: S.connecting / CONNECT * 0.3, tip: S.tip, note: G.Loading.GREET[0] });
    if (S.connecting < COVER + 0.05) return;
    // 画面が覆われたら、もう始めてしまう。接続の言葉は、読み込みの画面が続きを出す(支度は、そのぶん早く済む)
    S.step = 'main';
    G.Loading.hand(S.connecting / CONNECT * 0.3, S.tip, CONNECT - S.connecting); // 線は戻さずに、読み込みへ引き継ぐ
    G.game.newGame(S.pendingName);
  };

  // ---- 倒れた時 ----
  const drawDead = (ctx, w, h) => {
    const p = G.player;
    S.deadT += G.game.frameDt || 1 / 60;
    const t = S.deadT, a = T.ease((t - 0.25) / 0.7), b = T.ease((t - 0.8) / 0.5), cx = w / 2;
    ctx.fillStyle = `rgba(12,6,12,${0.72 * T.ease(t / 0.8)})`; ctx.fillRect(0, 0, w, h);
    const y = h * (h < 430 ? 0.24 : 0.25) + (1 - a) * 10, A0 = ctx.globalAlpha;
    ctx.globalAlpha = A0 * a;
    T.text(ctx, 'あなたは倒れた', cx, y, { size: Math.min(34, w * 0.075), weight: 'bold', face: 'mincho', align: 'center', spacing: 6, color: '#f6dcd2' });
    T.rule(ctx, cx, y + 18, 240 * a, C.coral, 0.9);
    T.text(ctx, `${G.game.deathCause || '???'} に倒された`, cx, y + 46, { size: 13, weight: 'bold', align: 'center', color: '#e9b9aa', max: w - 40 });
    if (G.game.deathMsg) { ctx.font = T.font(13); G.ui.wrapLines(ctx, T.plain(G.game.deathMsg), Math.min(w - 56, 420)).slice(0, 2).forEach((l, i) => T.text(ctx, l, cx, y + 74 + i * 20, { size: 13, align: 'center', color: '#d6d0c6' })); }
    ctx.globalAlpha = A0 * b;
    const bw = Math.min(280, w - 80), lost = Math.floor((p.stella || 0) * 0.1);
    btn(ctx, cx - bw / 2, h * (h < 430 ? 0.7 : 0.79), bw, 54, '拠点で目を覚ます', b > 0.3 ? () => G.game.respawn() : null, { kind: 'main', size: 15, sub: `所持金の1割(${G.U.fmt(lost)}ステラ)を失う` });
    ctx.globalAlpha = A0;
  };

  return { draw, drawDead, get S() { return S; } };
})();
