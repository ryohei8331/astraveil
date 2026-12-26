'use strict';
// 景色の上に浮かぶ文字: 名札・依頼の印・細い体力・吹き出し・ダメージの数字。
// 人物をすべて描き終えてから、画面の座標でまとめて置く。大事な順に場所を取り、重なる物は出さない。
// 主人公の上半身・HUD・操作ボタンの場所は、はじめから空けておく。
G.Labels = (() => {
  const T = G.Theme, C = T.C;
  let on = false, vw = 0, vh = 0, ox = 0, oy = 0, sc = 1, ent = null, last = 0, dt = 0.016;
  const queue = [], placed = [], questers = new Set(); // questers: いま依頼の印が出ている相手
  const shown = new WeakMap(); // 相手ごとの、いまの濃さ {n: 名札, b: 吹き出し, at: 最後に見えた時刻}
  let hero = null; // 主人公の上半身 [左, 上, 右, 下]
  const begin = (w, h) => { on = true; vw = w; vh = h; queue.length = 0; ox = 0; oy = 0; sc = 1; ent = null; };
  // これから描く人物の足元の画面位置と倍率
  const at = (x, y, s, e) => { ox = x; oy = y; sc = s; ent = e; };
  // 3Dの体の頭上に置くひとまとまり。2Dの絵の高さで決めた位置を、一番下の文字が頭のすぐ上(y)に来るようずらす。
  // 文字の間隔は変えないので、近くでも遠くでも同じ大きさで読める
  let from = 0, headY = 0, headA = 1;
  const atHead = (x, y, e, alpha) => { ox = x; oy = 0; sc = 1; ent = e; from = queue.length; headY = y; headA = alpha; };
  const edge = o => o.bar !== undefined ? [o.y, o.y + (o.h || 4)] : o.quest ? [o.y - 24, o.y + 1] : [o.y - (o.size || 11), o.y];
  // まとまりの一番上に足す(群れの長の印など)
  const addAbove = (ctx, o) => {
    let top = 0;
    for (let i = from; i < queue.length; i++) if (!queue[i].bubble) top = Math.min(top || 1e9, edge(queue[i])[0]);
    queue.push({ ...o, x: ox, y: top - 3, s: 1, e: ent });
  };
  // 並べ終わり。文字の列の高さ(px)を返す
  const endHead = () => {
    let low = -1e9, top = 1e9;
    for (let i = from; i < queue.length; i++) { if (queue[i].bubble) continue; const [a, b] = edge(queue[i]); if (b > low) low = b; if (a < top) top = a; }
    if (low === -1e9) for (let i = from; i < queue.length; i++) low = Math.max(low, queue[i].y); // 吹き出しだけの時
    for (let i = from; i < queue.length; i++) { const o = queue[i]; o.y += headY - low; o.head = true; if (headA < 1) o.a = (o.a === undefined ? 1 : o.a) * headA; }
    return top < 1e9 ? low - top : 0;
  };
  // 吹き出しの折り方は、ほかの文と同じ(行頭に「。」を置かず、文節で折る)。同じ台詞は毎コマ測り直さない
  const folds = new Map();
  // 読点や句点で、2行にきれいに分かれるならそこで折る
  const half = (ctx, text, max) => {
    let best = null, gap = 1e9;
    if (ctx.measureText(text).width <= max) return null;
    for (let i = 1; i < text.length - 1; i++) {
      if (!'、。!?'.includes(text[i]) || '、。!?」』)'.includes(text[i + 1])) continue;
      const a = ctx.measureText(text.slice(0, i + 1)).width, b = ctx.measureText(text.slice(i + 1)).width;
      if (Math.max(a, b) > max || Math.abs(a - b) >= gap || Math.min(a, b) < 40) continue;
      gap = Math.abs(a - b);
      best = [text.slice(0, i + 1), text.slice(i + 1)];
    }
    return best;
  };
  const wrap = (ctx, font, text, max, lim) => {
    const key = `${Math.round(max)}|${text}`;
    let ls = folds.get(key);
    if (ls) return ls;
    if (folds.size > 80) folds.clear();
    ctx.font = font;
    ls = half(ctx, text, lim) || G.ui.wrapLines(ctx, text, max);
    for (let m = max + 12; m <= lim && ls[ls.length - 1].length < 3; m += 12) ls = G.ui.wrapLines(ctx, text, m); // 最後の行を1〜2文字だけにしない
    folds.set(key, ls);
    return ls;
  };
  // o: { text, color, size, pri(大きいほど優先), must(必ず出す), a(濃さ), icon(左の絵), hearts(親しさ) } / { quest } / { bar, w, color } / { bubble }
  // px,py はその人物のdrawが使っている座標のまま渡せる
  const add = (ctx, px, py, o) => {
    if (o.text !== undefined) { // 文言に混ざった絵文字は線画に替える
      const clean = T.plain(o.text).trim();
      if (clean !== o.text) o = { ...o, text: clean, icon: o.icon || T.glyphOf([...o.text][0]) };
      if (!clean && !o.icon) return;
    }
    if (!on) { on = true; vw = 9999; vh = 9999; ox = oy = 0; sc = 1; ent = null; queue.length = 0; queue.push({ ...o, x: px, y: py }); flush(ctx, vw, vh, true); return; }
    queue.push({ ...o, x: ox + px * sc, y: oy + py * sc, s: sc, e: ent });
  };
  const hit = (x, y, w, h) => placed.some(r => x < r[0] + r[2] && x + w > r[0] && y < r[1] + r[3] && y + h > r[1]);
  const onHero = (x, y, w, h) => hero && x < hero[2] && x + w > hero[0] && y < hero[3] && y + h > hero[1];

  // 主人公との距離(m)で濃さを決める: 名前は近くの人だけ。依頼の印は遠くからも見える
  const metres = o => o.e && G.player ? G.U.dist(o.e.x, o.e.y, G.player.x, G.player.y) / 20 : 0;
  const nearK = o => o.must || !o.e || o.e.kind !== 'npc' ? 1 : G.U.clamp((15 - metres(o)) / 4, 0, 1);

  const flush = (ctx, w, h, bare) => {
    if (!on) return;
    on = false;
    if (['dead', 'dialog', 'worldchange', 'ending'].includes(G.game.mode)) return; // 倒れた画面・会話・世界変化の間は、名札も吹き出しも出さない
    placed.length = 0; questers.clear(); hero = null;
    const now = performance.now(); dt = Math.min(0.1, (now - last) / 1000 || 0.016); last = now;
    const fight = !bare && G.ui.fighting;
    ctx.save(); ctx.textAlign = 'center';
    if (!bare) { // HUDと、次の目的・操作ボタンの場所は空けておく
      placed.push(...G.ui.hudRects);
      if (G.ui.noticeBox) placed.push(G.ui.noticeBox);
      if (G.ui.goalBox) placed.push(G.ui.goalBox);
      if (G.input.touchMode) for (const b of G.input.touchButtons) placed.push([b.x - b.r, b.y - b.r, b.r * 2, b.r * 2]);
      const p = G.player;
      if (p && G.game.mode === 'play') {
        const f = G.ui.focus(ctx, w, h); // 「話す」「調べる」の案内が出る場所
        if (f) placed.push(f.inRange ? [f.x - 4, f.y - 4, f.w + 8, f.h + 8] : [f.mx - 10, f.my - 18, 20, 20]);
        if (f && f.inRange && f.name) { // 札のすぐ上の名前
          const nw = Math.min(190, T.width(ctx, f.name, T.font(12, 'bold'))) + 8;
          placed.push([f.x + f.w / 2 - nw / 2, f.y - 22, nw, 20]);
        }
        const m = headOf(p), s = G.R3D && G.R3D.active() ? G.R3D.spriteScale(p.x, p.y, p) : 1;
        if (m) hero = [m.x - 13 * s, m.y + 13 - 4 * s, m.x + 13 * s, m.y + 15 + 40 * s];
      }
    }
    // 前のコマに出ていた物を少しだけ優先し、入れ替わりでちらつかせない
    const rank = o => (o.pri || 0) + (o.e && shown.get(o.e) && now - shown.get(o.e).at < 120 ? 4 : 0) - (o.e && !o.must && !o.quest ? Math.min(8, metres(o) * 0.4) : 0);
    for (const o of queue) o.rank = rank(o);
    queue.sort((a, b) => b.rank - a.rank || b.y - a.y);
    let room = w > h ? 4 : 5; // 同時に出す名前の数
    let folk = 2; // そのうち、居合わせた人は近い順に2人まで
    const hushed = bare ? 0 : G.ui.noticeK; // 大きな題字が出ている間は、名前も話し声も引っこめる(読む物を一度に1つに)
    const target = !bare && G.ui.focus(ctx, w, h); // 案内の札が名前も兼ねるので、その相手の名札と印は出さない
    const boss = !bare && G.world.bossActive, duel = boss && !boss.dead; // 主との戦いに、居合わせた人の名は出さない
    for (const o of queue) {
      if (duel && o.e && o.e.kind === 'npc') continue;
      if (target && target.name && !o.bubble && (o.e ? o.e === target.e : o.text === target.name)) { // 2D表示では相手(e)が付かないので、名前で見分ける
        if (o.quest) questers.add(o.e);
        continue;
      }
      let base = (o.a === undefined ? 1 : o.a) * (bare ? 1 : o.quest || o.bar !== undefined ? 1 : nearK(o));
      if (!o.quest && o.bar === undefined && !(o.must && o.e && o.e.kind === 'enemy')) base *= 1 - hushed;
      if (base <= 0.02) continue;
      ctx.globalAlpha = base;
      if (o.bar !== undefined) { // 体力などの細い棒
        const bw = Math.max(30, Math.min(52, o.w * (o.s || 1))), bh = Math.min(4, o.h || 4);
        let x = o.x - bw / 2, y = o.y;
        if (!bare) for (let k = 0; k < 3 && hit(x, y - 1, bw, bh + 2); k++) y -= bh + 4;
        T.bar(ctx, x, y, bw, bh, o.bar, { color: o.color });
        if (!bare) placed.push([x - 1, y - 1, bw + 2, bh + 2]);
        continue;
      }
      if (o.quest) { // 依頼あり: 金色の菱形に「!」
        const y = o.y - 12 + Math.sin((G.world.animT || 0) * 3) * 1.5;
        if (hit(o.x - 11, y - 11, 22, 22)) ctx.globalAlpha = 0.25; // HUDの文字の下では薄く
        ctx.fillStyle = 'rgba(6,9,18,.42)'; ctx.beginPath(); ctx.moveTo(o.x, y - 13); ctx.lineTo(o.x + 12, y + 1); ctx.lineTo(o.x, y + 15); ctx.lineTo(o.x - 12, y + 1); ctx.closePath(); ctx.fill();
        ctx.fillStyle = C.gold; ctx.beginPath(); ctx.moveTo(o.x, y - 11); ctx.lineTo(o.x + 10, y); ctx.lineTo(o.x, y + 11); ctx.lineTo(o.x - 10, y); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2a1c06'; ctx.fillRect(o.x - 1.2, y - 5.5, 2.4, 6.5); ctx.fillRect(o.x - 1.2, y + 2.8, 2.4, 2.4);
        placed.push([o.x - 12, y - 13, 24, 27]); if (o.e) questers.add(o.e);
        continue;
      }
      const st = o.e ? shown.get(o.e) || (shown.set(o.e, { n: 0, b: 0, at: 0 }), shown.get(o.e)) : null;
      if (o.bubble) { // 吹き出し: 長い台詞は折り返し、画面の外へはみ出さない。戦いの最中は出さない
        if (fight) continue;
        const font = T.font(12), full = T.width(ctx, o.bubble, font), lim = Math.min(176, vw - 40); // 2行目が1文字だけ、にならない幅で折る
        const ls = wrap(ctx, font, o.bubble, full <= lim ? lim : Math.min(lim, full / Math.ceil(full / lim) + 14), lim), bw = Math.max(...ls.map(l => T.width(ctx, l, font))) + 18, bh = ls.length * 16 + 9;
        if (o.x < -20 || o.x > vw + 20) continue;
        // 頭上 → 左右へずらす → 少し上 → 顔の横 → 足元、の順に空いた所へ。主人公・目印・大事な名札は隠さない
        const hits = (q, y2) => hit(q - bw / 2, y2, bw, bh + 6) || onHero(q - bw / 2, y2, bw, bh);
        const sd = bw / 2 - 12, side = bw / 2 + 15 * (o.s || 1), lim2 = q => G.U.clamp(q, bw / 2 + 6, Math.max(bw / 2 + 6, vw - bw / 2 - 6)), put = k => k > 10 ? [lim2(o.x + [0, sd, -sd][k - 11]), o.y + 56 * (o.s || 1)] : k > 8 ? [o.x + (k > 9 ? -side : side), o.y + 12 * (o.s || 1) - bh / 2] : [lim2(o.x + [0, sd, -sd][k % 3]), o.y - bh - 6 - (k / 3 | 0) * 19];
        let k = o.e && o.e.bubbleAt || 0, x, y; [x, y] = put(k); // 前のコマと同じ所を先に試し、ちらつかせない
        if (!bare && (y <= 3 || hits(x, y))) { for (k = 0; k < 14; k++) { [x, y] = put(k); if (!hits(x, y) && y > 3 && x - bw / 2 > 3 && x + bw / 2 < vw - 3) break; } if (k > 13) continue; }
        if (o.e) o.e.bubbleAt = k;
        const tx = G.U.clamp(o.x, x - bw / 2 + 10, x + bw / 2 - 10);
        ctx.fillStyle = 'rgba(12,18,32,.72)';
        ctx.beginPath(); ctx.roundRect(x - bw / 2, y, bw, bh, 9); ctx.fill();
        ctx.beginPath();
        if (k > 10) { ctx.moveTo(tx - 5, y); ctx.lineTo(tx + 5, y); ctx.lineTo(tx, y - 5.5); }
        else if (k > 8) { const ex = k > 9 ? x + bw / 2 : x - bw / 2, d = k > 9 ? 6 : -6, cy = y + bh / 2; ctx.moveTo(ex, cy - 5); ctx.lineTo(ex, cy + 5); ctx.lineTo(ex + d, cy); } // 横に出す時は話し手の方へ
        else { ctx.moveTo(tx - 5, y + bh); ctx.lineTo(tx + 5, y + bh); ctx.lineTo(tx, y + bh + 5.5); }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = C.ivory; ctx.font = font; ls.forEach((l, i) => ctx.fillText(l, x, y + 16.5 + i * 16));
        placed.push([x - bw / 2, y, bw, bh + 5]);
        continue;
      }
      const size = Math.max(11, o.size || 11), font = T.font(size, 'bold');
      const iw = o.icon ? size + 5 : 0, hw = o.hearts ? o.hearts * 9 + 5 : 0, tw = T.width(ctx, o.text, font) + iw + hw;
      const paint = (x, y) => {
        if (o.icon) T.icon(ctx, o.icon, x - tw / 2 + size / 2 + 1, y - size * 0.36, size + 4, o.color || C.ivory, { shadow: 1, w: 1.4 });
        T.text(ctx, o.text, x - tw / 2 + iw, y, { size, weight: 'bold', color: o.color || C.ivory });
        for (let i = 0; i < (o.hearts || 0); i++) T.icon(ctx, 'heart', x + tw / 2 - hw + 9 + i * 9, y - size * 0.36, 9, '#ff9db0', { shadow: 1 });
        ctx.textAlign = 'center';
      };
      if (bare) { paint(o.x, o.y); continue; }
      if (fight && !o.must && o.pri < 90 && (!o.e || o.e.kind !== 'enemy')) continue; // 戦いの最中は人の名前を引っこめる
      if (o.x < -tw / 2 || o.x > vw + tw / 2 || o.y < 0 || o.y > vh + 20) continue;
      if (!o.must && room <= 0) continue;
      const person = o.e && (o.e.kind === 'npc' || o.e.kind === 'fake' || o.e.kind === 'folk') && !o.must;
      if (person && folk <= 0) continue;
      const x = tw + 8 > vw ? o.x : G.U.clamp(o.x, Math.min(tw / 2 + 4, o.x + 24), Math.max(vw - tw / 2 - 4, o.x - 24));
      const cut = 1 - Math.max(0, 4 - (x - tw / 2), x + tw / 2 - (vw - 4)) / 14; // 画面の端で切れる名前は、薄くして消す
      if (cut <= 0) continue;
      let y = o.y, ok = false; // 空いている所を探す: 頭上 → 少し上 → 足元の下
      for (const dy of o.head ? [0, -size - 3, -size * 2 - 6] : [0, -size - 3, 36 * (o.s || 1) + size + 5, -size * 2 - 6]) {
        if (!hit(x - tw / 2 - 1, o.y + dy - size, tw + 2, size + 3) && !onHero(x - tw / 2, o.y + dy - size, tw, size)) { y = o.y + dy; ok = true; break; }
      }
      if (!ok && (!o.must || onHero(x - tw / 2, y - size, tw, size))) continue;
      if (st) { st.n = now - st.at > 250 ? dt / 0.2 : Math.min(1, st.n + dt / 0.2); st.at = now; ctx.globalAlpha = base * Math.min(1, st.n); }
      ctx.globalAlpha *= Math.min(1, cut);
      paint(x, y); room--;
      if (person) folk--;
      placed.push([x - tw / 2 - 1, y - size, tw + 2, size + 3]);
    }
    ctx.restore(); ctx.globalAlpha = 1; ctx.textAlign = 'left';
    queue.length = 0;
  };

  // ---- ダメージなどの浮かぶ数字。出た瞬間に空いている段を選び、消えるまで動かさない ----
  const live = [];
  // 主の体力の帯や左上の状態に掛かる数字は、そのすぐ下に置く
  const under = (x, y, w, h) => {
    for (const r of G.ui.hudRects) if (r.solid && x + w / 2 > r[0] && x - w / 2 < r[0] + r[2] && y - h < r[1] + r[3] && y > r[1] - 4) y = r[1] + r[3] + h + 2;
    return y;
  };
  const pop = f => f.t < 0.1 ? 0.6 + f.t / 0.1 * 0.6 : Math.max(1, 1.2 - (f.t - 0.1) * 1.4);
  const floats = (ctx, list, place) => {
    live.length = 0;
    for (const f of list) {
      const pr = place(f);
      if (!pr) continue;
      const txt = f.plain || (f.plain = T.plain(f.text).trim()), size = Math.max(11, Math.min(34, f.size * Math.min(pr.scale || 1, 1.6))), font = T.font(Math.round(size), 'bold');
      const w = T.width(ctx, txt, font), h = size;
      if (f.slot === undefined) { // 主人公の体と、いま見えている数字を避ける
        const free = (dx, dy) => { const x = pr.x + dx - w / 2 - 2, y = under(pr.x + dx, Math.max(size + 4, pr.y + dy), w, h) - h; return !live.some(r => x < r[2] && x + w + 4 > r[0] && y < r[3] && y + h > r[1]) && !(f.life < 3 && onHero(x, y, w, h) && w < 60); };
        const s = size * 1.05, side = w / 2 + 16;
        const tries = [[0, 0], [side, -s * 0.3], [-side, -s * 0.3], [0, -s], [side, -s * 1.3], [-side, -s * 1.3], [0, -s * 2], [side * 1.6, -s * 0.6], [-side * 1.6, -s * 0.6], [0, -s * 3], [side * 1.6, s * 0.8], [-side * 1.6, s * 0.8], [side, s * 1.8], [-side, s * 1.8]]; // 背の高い主では、上がつかえたら脇と下へ
        f.slot = tries.find(q => free(q[0], q[1])) || [0, -s * 3.6];
      }
      const x = G.U.clamp(pr.x + f.slot[0], w / 2 + 4, Math.max(w / 2 + 4, (vw || 9999) - w / 2 - 4)), y = under(x, Math.max(size + 4, pr.y + f.slot[1]), w, h);
      live.push([x - w / 2 - 2, y - h, x + w / 2 + 2, y]);
      const k = pop(f), a = f.t < f.life - 0.25 ? 1 : Math.max(0, (f.life - f.t) / 0.25);
      ctx.save();
      ctx.globalAlpha = a; ctx.translate(x, y - h * 0.4); if (k !== 1) ctx.scale(k, k);
      ctx.font = font; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
      if (f.stroke) { ctx.lineWidth = Math.max(2.6, size * 0.17); ctx.strokeStyle = 'rgba(8,10,20,.72)'; ctx.strokeText(txt, 0, h * 0.4 + 0.6); }
      ctx.fillStyle = f.color; ctx.fillText(txt, 0, h * 0.4);
      ctx.restore();
    }
    ctx.globalAlpha = 1; ctx.textAlign = 'left';
  };

  // 調べられる相手の頭上の位置(画面座標)。名前の少し上に印を出す
  // 物の高さ(m)。印は、描かれている物のすぐ上に出す(遠くの空に浮かせない)
  const TOP = { dig: 0.75, chest: 1.15, sign: 1.85, board: 2.6, rest: 1.75, portal: 2.9, melody: 2, grave: 1.3 };
  const headOf = e => {
    const up = e.kind === 'prop' ? 34 : 40;
    const h3 = G.R3D && G.R3D.active() && G.R3D.headAt && G.R3D.headAt(e); // 3Dの体があれば、その頭の上
    if (h3) return h3;
    if (e.kind === 'prop' && G.R3D && G.R3D.active() && G.R3D.full) { const pr = G.R3D.project(e.x, e.y, TOP[e.type] || 1.3); return pr && { x: pr.x, y: pr.y - 4, s: 1.2 }; }
    if (G.R3D && G.R3D.active()) { const pr = G.R3D.project(e.x, e.y); return pr && { x: pr.x, y: pr.y - up * G.R3D.spriteScale(e.x, e.y, e) - 15, s: 1.2 }; }
    return { x: e.x - G.cam.x, y: e.y - G.cam.y - up - 15, s: 1 };
  };
  return { begin, at, atHead, endHead, addAbove, add, flush, floats, headOf, questers, get hero() { return hero; } };
})();
