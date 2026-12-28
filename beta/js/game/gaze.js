'use strict';
// G.Gaze: 視点を、だれが回すか。ふだんは指だけ(gfx/camera.js)。頼まれた時だけ、カメラがゆっくり回る。その頼み方が、ここにある
//   ・大物との戦いの間だけ、体力の帯の下に「目で追う」が出る。触れると、相手が画面の外へ出そうになった時だけ、ゆっくり向き直る。もう一度で、やめる
//     向かってくる敵の体に、剣の届かない所から触れても、始まる(近い間は、いままでどおり攻撃)。小さな相手には、頭の上に目のしるしが付き、触れるとやめる
//     相手が画面の外にいる間は、その側の縁に矢じりが出る。それに触れても同じ
//   ・はじめて歩いた時に一度だけ、「自分で回す」と「ゆっくり ついてくる」を選ぶ札が出る(選ばなければ「自分で回す」)。あとは設定から変えられる
G.Gaze = (() => {
  const T = G.Theme, C = T.C;
  const cam = () => (G.gfx && G.gfx.ok && G.gfx.scene && G.gfx.scene.active() ? G.gfx.camera : null);
  let far = 0; // はじめてからの、歩いた長さ(m)
  let card = 0; // 札を出してからの秒
  let at = null; // 前の絵の、主人公の足もと
  let edge = 0; // 縁の矢じりの濃さ(右 1 … 左 -1)
  let side = 1;

  // 戦っている大物。倒れた後は、いない
  const beast = () => { const e = G.world.bossActive; return e && !e.dead && !G.player.dead ? e : null; };
  const free = () => G.game.mode === 'play' && !(G.Boss && G.Boss.hush);
  const toggle = e => { const c = cam(); if (!c || !e) return; c.lockOn(c.lock === e ? null : e); G.audio.sfx('ui'); };
  const choose = v => { G.settings.cam = v; G.settings.camAsked = true; G.settings.save(); card = 0; };

  // 指の下にいる、剣の届かない所の敵
  const size = e => { const r = G.gfx.actors && G.gfx.actors.get && G.gfx.actors.get(e); return { h: (r && r.height) || (e.r || 12) / 10, r: Math.max((r && r.radius) || 0, (e.r || 12) / 20) }; };
  const REACH = 4; // m。これより近い相手の体に触れたら、攻撃
  const at_ = (x, y) => {
    const c = cam(), p = G.player;
    if (!c || !p || !free()) return null;
    let best = null, bd = 1e9;
    for (const e of G.world.entities) {
      if (e.kind !== 'enemy' || e.dead || e.burrowed || !(e.aggro || e === beast())) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y) / 20, b = size(e);
      if (d - b.r < REACH || d > c.LOCK.far || d > bd) continue;
      const q = G.R3D.project(e.x, e.y, b.h / 2); if (!q) continue;
      const m = q.scale * 20;
      if (Math.abs(x - q.x) < Math.max(22, b.r * 1.2 * m) && Math.abs(y - q.y) < Math.max(22, b.h * 0.55 * m)) { best = e; bd = d; }
    }
    return best;
  };
  const tap = (x, y) => { const e = at_(x, y), c = cam(); if (!e || c.lock === e) return false; toggle(e); return true; };

  const drawLock = (ctx, w, h, c, e, dt) => {
    const on = c.lock === e, S = G.ui.S || {}, touch = G.input.touchMode;
    // 帯のすぐ下。帯が画面の上に無い時(題字の間など)は出さない
    const bar = e === beast() && G.ui.hudRects.find(r => r.boss);
    if (bar) {
      const label = on ? '目で追っている' : '目で追う', bw = on ? 132 : 104, x = bar[0] + bar[2] - bw, y = bar[1] + bar[3] + 5;
      T.button(ctx, x, y, bw, 36, { label, icon: 'eye', kind: 'go', on, size: 13, iconSize: 17, pad: 10, r: 18 });
      G.ui.addClick(x - 4, y - 4, bw + 8, 44, () => toggle(e), 20); // 押せる所は、高さ 44
      if (!touch) T.text(ctx, 'F', x - 12, y + 23, { size: 11, weight: 'bold', align: 'center', color: C.dim });
    }
    const g = c.gaze(e);
    if (e !== beast()) { // 小さな相手: 頭の上の、目のしるし
      const q = Math.abs(g.a) < 1 && Math.abs(g.e) < 1.4 && G.R3D.project(e.x, e.y, size(e).h + 0.45);
      if (q) { T.disc(ctx, q.x, q.y - 14, 13, { icon: 'eye', iconSize: 14, color: C.gold, lit: true }); G.ui.addClick(q.x - 22, q.y - 36, 44, 44, () => toggle(e), 22); }
    }
    // 画面の外にいる側の、縁の矢じり
    const out = Math.abs(g.a) > 1.04 || Math.abs(g.e) > 1.9;
    if (out && edge < 0.05) side = Math.sign(g.e) || 1;
    edge = Math.max(0, Math.min(1, edge + (out && Math.sign(g.e) === side ? dt : -dt) * 5));
    if (edge > 0) {
      const si = G.input.insets, x = side > 0 ? w - si.right - 26 : si.left + 26, y = h * (w > h ? 0.36 : 0.4), a = ctx.globalAlpha;
      ctx.globalAlpha = a * edge;
      T.disc(ctx, x, y, 21, { icon: 'eye', iconSize: 19, color: on ? C.gold : C.teal, lit: on });
      ctx.beginPath(); ctx.moveTo(x + side * 25, y - 6); ctx.lineTo(x + side * 32 - side * 7 + side * 6, y); ctx.lineTo(x + side * 25, y + 6); ctx.closePath();
      ctx.fillStyle = on ? C.gold : C.teal; ctx.fill();
      ctx.globalAlpha = a;
      G.ui.addClick(x - 23, y - 23, 46, 46, () => toggle(e), 23);
    }
  };

  const drawCard = (ctx, w, h) => {
    const wide = w > h, cw = Math.min(330, w - 32), ch = 116, x = w / 2 - cw / 2, y = Math.max(G.input.insets.top + (wide ? 58 : 150), h * (wide ? 0.16 : 0.2)), bw = (cw - 36) / 2, a = ctx.globalAlpha;
    ctx.globalAlpha = a * Math.min(1, card * 3, (14 - card) * 2);
    T.panel(ctx, x, y, cw, ch);
    T.text(ctx, G.input.touchMode ? '画面の右側をなぞると、まわりを見回せる' : '右ボタンを押したまま動かすと、見回せる', w / 2, y + 28, { size: 14, weight: 'bold', align: 'center', max: cw - 20 });
    T.text(ctx, 'あとで、メニューの設定から変えられる', w / 2, y + 48, { size: 11, align: 'center', color: C.dim });
    const cur = G.settings.cam === 'follow' ? 'follow' : 'self';
    [['self', '自分で回す'], ['follow', 'ゆっくり ついてくる']].forEach(([v, label], i) => T.button(ctx, x + 12 + i * (bw + 12), y + 60, bw, 44, { label, kind: 'go', on: v === cur, size: 13, pad: 8 }));
    [['self'], ['follow']].forEach(([v], i) => G.ui.addClick(x + 12 + i * (bw + 12), y + 60, bw, 44, () => { choose(v); G.audio.sfx('ui'); }, 12));
    ctx.globalAlpha = a;
  };

  return {
    // main.js の描く番から、ui の上に。dt は、いまの絵の秒
    draw(ctx, w, h, dt) {
      const c = cam(), p = G.player;
      if (!c || !p) return;
      const e = beast() || c.lock;
      if (e && free()) {
        drawLock(ctx, w, h, c, e, dt);
      } else edge = 0;
      if (G.settings.camAsked) return;
      const go = at ? Math.hypot(p.x - at.x, p.y - at.y) / 20 : 0;
      at = { x: p.x, y: p.y };
      const calm = free() && !e && !G.ui.fighting && !G.Hints.current() && !(G.ui.noticeK > 0.1);
      if (go < 1 && free()) far += go; // 場所を移った分は、数えない
      if (card > 0 ? free() : calm && far > 12) {
        card += dt;
        if (card > 14) choose(G.settings.cam); else drawCard(ctx, w, h);
      }
    },
    beast, toggle, choose, tap,
    get asking() { return card > 0; },
  };
})();
