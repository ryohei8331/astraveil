'use strict';
// タイトル: 偽MMOロビー(サーバー選択・接続演出・クレジット)+ 死亡画面
G.title = (() => {
  const S = { step: 'main', page: 0, t: 0, stars: null, tip: null, connecting: 0, pendingName: '' };

  const SERVERS = [
    { name: 'アステリア', pop: '混雑', ping: 8, note: '最初期からの老舗ワールド' },
    { name: 'ヴェイルノート', pop: '快適', ping: 12, note: '新規開拓者に推奨', rec: true },
    { name: 'フロンティアEX', pop: '普通', ping: 23, note: '上級者向け・経済成熟' },
  ];

  const ensureStars = (w, h) => {
    if (S.stars) return;
    S.stars = [];
    for (let i = 0; i < 120; i++) {
      S.stars.push({ x: Math.random() * w, y: Math.random() * h * 0.7, r: Math.random() * 1.6 + 0.3, tw: Math.random() * 6 });
    }
  };

  const btn = (ctx, x, y, w, h, label, fn, opt = {}) => {
    ctx.fillStyle = opt.rec ? 'rgba(148,236,216,.16)' : 'rgba(255,255,255,.08)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
    ctx.strokeStyle = opt.rec ? '#94ecd8' : 'rgba(255,255,255,.3)'; ctx.lineWidth = 1.5; ctx.stroke();
    if (label) {
      ctx.fillStyle = '#eef2f8';
      ctx.font = `${opt.bold ? 'bold ' : ''}${opt.size || 15}px "Hiragino Kaku Gothic ProN", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(label, x + w / 2, y + h / 2 + (opt.size || 15) * 0.36);
      ctx.textAlign = 'left';
    }
    if (fn) G.ui.addClick(x, y, w, h, fn);
  };

  const startNewGame = () => {
    const asked = performance.now();
    const raw = window.prompt('開拓者の名前を入力(キャラクターメイク)', '');
    // キャンセルなら始めない。ただし入力欄を出せないアプリ内ブラウザは即座に null を返すので、名無しで始める
    if (raw === null && performance.now() - asked > 50) return;
    const name = (raw || '').trim().slice(0, 10);
    S.step = 'connecting'; S.connecting = 0;
    S.pendingName = name || 'ナナシの開拓者';
    S.tip = G.DATA.flavor ? G.U.choice(G.DATA.flavor.loadingTips) : null;
    G.audio.sfx('warp');
  };

  // 幅に収まらない文は末尾を…にする
  const fit = (ctx, text, max) => {
    if (ctx.measureText(text).width <= max) return text;
    while (text && ctx.measureText(text + '…').width > max) text = text.slice(0, -1);
    return text + '…';
  };
  const heading = (ctx, text, w, y) => {
    ctx.fillStyle = '#eef2f8'; ctx.font = 'bold 16px "Hiragino Kaku Gothic ProN", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(text, w / 2, y);
    ctx.textAlign = 'left';
  };

  const drawLogo = (ctx, w, h) => {
    const size = Math.min(58, w * 0.09);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94ecd8'; ctx.font = '13px sans-serif';
    ctx.fillText('— 星鋼紀崩壊より、千年 —', w / 2, Math.min(h * 0.2, h * 0.3 - size - 4));
    ctx.font = `bold ${size}px "Hiragino Mincho ProN", serif`;
    ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.strokeText('ASTRAVEIL', w / 2, h * 0.3);
    const lg = ctx.createLinearGradient(w / 2 - 150, 0, w / 2 + 150, 0);
    lg.addColorStop(0, '#8fd0ff'); lg.addColorStop(0.5, '#eef2f8'); lg.addColorStop(1, '#94ecd8');
    ctx.fillStyle = lg;
    ctx.fillText('ASTRAVEIL', w / 2, h * 0.3);
    ctx.fillStyle = '#c8d8eb'; ctx.font = '15px "Hiragino Kaku Gothic ProN", sans-serif';
    ctx.fillText('アストラヴェイル・オンライン', w / 2, h * 0.3 + 30);
    if (G.save.available()) {
      ctx.fillStyle = 'rgba(200,216,235,.55)'; ctx.font = '10px sans-serif';
      ctx.fillText(`ver ${G.VERSION} / 現在 27,841,206 人の開拓者が接続中`, w / 2, h * 0.3 + 50);
    } else {
      ctx.fillStyle = '#ffb35e'; ctx.font = 'bold 12px "Hiragino Kaku Gothic ProN", sans-serif';
      ctx.fillText('いまは保存できない。これからの記録は残らない', w / 2, h * 0.3 + 50);
    }
    ctx.textAlign = 'left';
  };

  const draw = (ctx, w, h) => {
    const now = performance.now();
    const rdt = S._last ? Math.min(0.25, (now - S._last) / 1000) : 1 / 60;
    S._last = now;
    S.t += rdt;
    ensureStars(w, h);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#060a18'); grad.addColorStop(0.7, '#0d1430'); grad.addColorStop(1, '#1a1430');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
    for (const st of S.stars) {
      ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.5 * Math.abs(Math.sin(S.t + st.tw))})`;
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, 7); ctx.fill();
    }
    const front = ['main', 'connecting'].includes(S.step);
    if (front) { // 月は題字の上に。一覧の画面では文字やボタンに重なるので出さない
      const mr = Math.min(42, h * 0.1), mx = w * 0.84, my = mr + 14;
      ctx.fillStyle = '#dce1ff';
      ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(180,190,230,.5)';
      ctx.beginPath(); ctx.arc(mx - mr * 0.28, my - mr * 0.19, mr * 0.19, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(mx + mr * 0.33, my + mr * 0.28, mr * 0.12, 0, 7); ctx.fill();
    }
    ctx.fillStyle = '#05070f';
    ctx.beginPath(); ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 20) ctx.lineTo(x, h * 0.82 + Math.sin(x * 0.01 + 2) * 24 - G.U.hash2(x, 1) * 30);
    ctx.lineTo(w, h); ctx.fill();
    ctx.fillStyle = '#070a14';
    ctx.fillRect(w * 0.15, h * 0.5, 18, h * 0.4);
    ctx.fillRect(w * 0.15 - 8, h * 0.55, 34, 8);
    ctx.fillStyle = `rgba(148,236,216,${0.3 + 0.2 * Math.sin(S.t * 2)})`;
    ctx.fillRect(w * 0.15 + 7, h * 0.52, 4, 4);

    if (front) drawLogo(ctx, w, h);
    else { ctx.fillStyle = 'rgba(8,12,28,.6)'; ctx.fillRect(0, 0, w, h); } // 星と景色を沈めて文字を読みやすく

    // 下の段(戻るなど)は画面の下端に固定し、残りの高さに中身を収める
    const si = G.input.safe(), topY = si.top + 8, footY = h - Math.max(si.bottom, 24) - 44;
    const bw = Math.min(300, w - 60), bx = w / 2 - bw / 2;
    const back = () => btn(ctx, bx, footY, bw, 44, '戻る', () => { S.step = 'main'; G.audio.sfx('ui'); }, { size: 14 });
    if (S.step === 'main') {
      const roster = G.save.roster();
      const hasAny = roster.length > 0, go = step => () => { S.step = step; S.page = 0; G.audio.sfx('ui'); };
      const list = [];
      if (hasAny) {
        list.push([`続きから(${roster[0].name} Lv.${roster[0].level})`, () => G.save.load(roster[0].key), { rec: true, bold: true, size: 14 }]);
        list.push([`キャラクター選択(${roster.length})`, go('chars'), { size: 13 }]);
      }
      list.push([hasAny ? '新しいキャラで始める' : 'はじめから', go('server'), { rec: !hasAny, bold: true, size: 14 }]);
      list.push(['操作方法', () => G.ui.openManual(), { size: 13 }]);
      list.push(['パッチノート / お知らせ', () => G.menus.openBoard(), { size: 13 }]);
      list.push(['クレジット', go('credits'), { size: 13 }]);
      // 低い横画面では2列
      const cols = h < 430 && w > 560 ? 2 : 1, top = h * (cols === 2 ? 0.49 : 0.44);
      const step = Math.min(56, (h - Math.max(si.bottom, 22) - top) / Math.ceil(list.length / cols));
      const bh = Math.min(46, step - 8), left = w / 2 - (bw * cols + 12 * (cols - 1)) / 2;
      list.forEach(([label, fn, opt], i) => btn(ctx, left + (i % cols) * (bw + 12), top + Math.floor(i / cols) * step, bw, bh, label, fn, opt));
    }
    if (S.step === 'server') {
      const y0 = Math.max(topY + 34, (footY - SERVERS.length * 56) / 2);
      heading(ctx, '接続ワールドを選択', w, y0 - 14);
      SERVERS.forEach((sv, i) => {
        const y = y0 + i * 56;
        btn(ctx, bx, y, bw, 48, '', startNewGame, { rec: sv.rec });
        ctx.fillStyle = '#eef2f8'; ctx.font = 'bold 14px "Hiragino Kaku Gothic ProN", sans-serif';
        ctx.fillText(sv.name + (sv.rec ? ' ★推奨' : ''), bx + 14, y + 20);
        ctx.fillStyle = '#9aa3b2'; ctx.font = '10px sans-serif';
        ctx.fillText(`${sv.note} / 負荷:${sv.pop} / ping ${sv.ping}ms`, bx + 14, y + 37);
      });
      back();
    }
    if (S.step === 'chars') {
      const roster = G.save.roster();
      const cols = w >= 700 && roster.length > 1 ? 2 : 1, cardW = Math.min(cols === 2 ? 760 : 560, w - si.left - si.right - 24), cx = w / 2 - cardW / 2;
      const wide = cardW >= 520, listY = topY + 62, listEnd = wide ? footY - 6 : footY - 50; // 狭い画面では読み込みボタンを1段上へ
      const cardH = 62, per = cols * Math.max(1, Math.floor((listEnd - listY) / (cardH + 6)));
      const pages = Math.max(1, Math.ceil(roster.length / per));
      S.page = Math.min(S.page, pages - 1);
      heading(ctx, 'キャラクター選択' + (pages > 1 ? `  ${S.page + 1} / ${pages}` : ''), w, topY + 26);
      if (pages > 1) {
        const turn = d => () => { S.page = (S.page + pages + d) % pages; G.audio.sfx('ui'); };
        btn(ctx, cx, topY, 64, 42, '◀', turn(-1), { size: 16 });
        btn(ctx, cx + cardW - 64, topY, 64, 42, '▶', turn(1), { size: 16 });
      }
      ctx.fillStyle = 'rgba(200,216,235,.7)'; ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('このブラウザの中だけに保存される', w / 2, topY + 55);
      ctx.textAlign = 'left';
      roster.slice(S.page * per, (S.page + 1) * per).forEach((m, i) => {
        const one = (cardW - 10 * (cols - 1)) / cols, tw = one - 84 - 28;
        const rx = cx + (i % cols) * (one + 10), ry = listY + Math.floor(i / cols) * (cardH + 6);
        btn(ctx, rx, ry, one - 84, cardH, '', () => G.save.load(m.key));
        ctx.fillStyle = '#eef2f8'; ctx.font = 'bold 14px "Hiragino Kaku Gothic ProN", sans-serif';
        ctx.fillText(fit(ctx, `${m.name}  Lv.${m.level}${m.clan ? '  ' + m.clan : ''}`, tw), rx + 14, ry + 21);
        ctx.fillStyle = '#b4bdcc'; ctx.font = '11px sans-serif';
        ctx.fillText(fit(ctx, `${m.zone} / 討伐 ${m.kills} / 名声 ${m.fame} / ${m.playMin}分`, tw), rx + 14, ry + 38);
        ctx.fillText(fit(ctx, `前回: ${m.date}`, tw), rx + 14, ry + 53);
        btn(ctx, rx + one - 78, ry + 8, 78, 46, '削除', () => G.dialog.openChoice('キャラクターの削除', [
          `「${m.name} Lv.${m.level}」を削除する? 元には戻せない。`,
        ], [{ label: 'やめる', cancel: true }, { label: '削除する', fn: () => G.save.removeChar(m.key) }]), { size: 12 });
      });
      const n = wide ? 3 : 2, fw = (cardW - 8 * (n - 1)) / n;
      btn(ctx, cx, footY, fw, 44, '戻る', () => { S.step = 'main'; G.audio.sfx('ui'); }, { size: 14 });
      btn(ctx, cx + fw + 8, footY, fw, 44, '＋ 新しいキャラ', () => { S.step = 'server'; G.audio.sfx('ui'); }, { rec: true, size: 14 });
      if (wide) btn(ctx, cx + (fw + 8) * 2, footY, fw, 44, 'ファイルから追加', () => G.save.importJson(), { size: 13 });
      else btn(ctx, cx, footY - 46, cardW, 40, 'ファイルから追加(書き出したデータ)', () => G.save.importJson(), { size: 12 });
    }
    if (S.step === 'credits') {
      const credits = [
        '創設プランナー: 東雲創一郎(胃痛と戦いながら世界を設計)',
        'リードシステムエンジニア: 氷渡律(物理法則の番人)',
        'グラフィックディレクター: 岩戸境(千年後の空の色を決めた人)',
        '運営プロデューサー: 宮薙美影(2,800万人の眠りを守る)',
        '',
        'そして——このゲームを「攻略」しようとする、あなたに。',
      ];
      const y0 = Math.max(topY + 60, (footY - credits.length * 22) / 2);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#94ecd8'; ctx.font = 'bold 14px sans-serif';
      ctx.fillText('ASTRAVEIL ONLINE 開発チーム', w / 2, y0 - 28);
      ctx.fillStyle = '#c8d8eb'; ctx.font = '12px "Hiragino Kaku Gothic ProN", sans-serif';
      credits.forEach((c, i) => ctx.fillText(fit(ctx, c, w - 16), w / 2, y0 + i * 22));
      ctx.textAlign = 'left';
      back();
    }
    if (S.step === 'connecting') {
      S.connecting += rdt;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#94ecd8'; ctx.font = '13px sans-serif';
      const phases = ['ワールドサーバーに接続中', '地形データを同期中', 'アバターを構築中', '物理演算を較正中'];
      const ph = phases[Math.min(phases.length - 1, Math.floor(S.connecting / 0.6))];
      ctx.fillText(ph + '.'.repeat(1 + Math.floor(S.connecting * 3) % 3), w / 2, h * 0.5);
      G.ui.bar(ctx, w / 2 - 120, h * 0.53, 240, 8, Math.min(1, S.connecting / 2.2), '#94ecd8');
      if (S.tip) {
        ctx.fillStyle = '#9aa3b2'; ctx.font = '11px "Hiragino Kaku Gothic ProN", sans-serif';
        ctx.textAlign = 'left';
        G.ui.wrapText(ctx, 'TIPS: ' + S.tip, w / 2 - Math.min(240, w * 0.4), h * 0.62, Math.min(480, w * 0.8), 16);
      }
      ctx.textAlign = 'left';
      if (S.connecting >= 2.2) {
        S.step = 'main';
        G.game.newGame(S.pendingName);
      }
    }
    ctx.fillStyle = 'rgba(154,163,178,.5)'; ctx.font = '9px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('これはシングルプレイのオマージュ作品です。オンライン要素はすべて演出です。', w / 2, h - 10);
    ctx.textAlign = 'left';
  };

  // ---- 死亡画面 ----
  const drawDead = (ctx, w, h) => {
    ctx.fillStyle = 'rgba(10,4,8,.82)'; ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c0303a'; ctx.font = `bold ${Math.min(46, w * 0.08)}px "Hiragino Mincho ProN", serif`;
    ctx.fillText('あなたは倒れた', w / 2, h * 0.36);
    ctx.fillStyle = '#9aa3b2'; ctx.font = '13px "Hiragino Kaku Gothic ProN", sans-serif';
    ctx.fillText(`死因: ${G.game.deathCause || '???'}`, w / 2, h * 0.43);
    if (G.game.deathMsg) {
      ctx.fillStyle = '#c8d8eb'; ctx.font = '12px "Hiragino Kaku Gothic ProN", sans-serif';
      ctx.fillText(G.game.deathMsg.slice(0, 42), w / 2, h * 0.52);
    }
    ctx.textAlign = 'left';
    const bw = Math.min(280, w - 80);
    btn(ctx, w / 2 - bw / 2, h * 0.62, bw, 44, '拠点でリスポーン(所持金-10%)', () => G.game.respawn(), { rec: true, size: 13 });
  };

  return { draw, drawDead, get S() { return S; } };
})();
