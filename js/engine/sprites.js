'use strict';
// スプライトレンダラー: 輪郭線+2トーン陰影+アニメーション付きのちびキャラ描画
// プレイヤー/NPC/偽プレイヤー/救援フレンド全員がここを通る
G.Sprite = (() => {
  const OUTLINE = 'rgba(18,14,24,.6)';

  // 色操作: f>0で白へ、f<0で黒へ混ぜる
  const shadeMemo = new Map(); // 同じ色の計算と文字列づくりを毎フレーム繰り返さない
  const shade = (hex, f) => {
    const key = hex + f, hit = shadeMemo.get(key);
    if (hit) return hit;
    const n = parseInt(hex.slice(1), 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
    else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
    const out = `rgb(${r | 0},${g | 0},${b | 0})`;
    if (shadeMemo.size > 3000) shadeMemo.clear();
    shadeMemo.set(key, out);
    return out;
  };
  // グラデーションは原点基準で一度だけ作り、平行移動して使い回す
  const gradMemo = new Map();
  const memoGrad = (key, make) => {
    let g = gradMemo.get(key);
    if (!g) { if (gradMemo.size > 600) gradMemo.clear(); gradMemo.set(key, g = make()); }
    return g;
  };
  // 陰影と輪郭のついた球(色ごとに一度だけ描いた絵を伸縮して使う)。敵の体の部品
  const ballMemo = new Map();
  const ball = (ctx, x, y, rx, ry, hex, rot = 0) => {
    let c = ballMemo.get(hex);
    if (!c) {
      if (ballMemo.size > 120) ballMemo.clear();
      c = document.createElement('canvas'); c.width = c.height = 96;
      const q = c.getContext && c.getContext('2d');
      if (!q) { // 小さなキャンバスを作れない環境では、輪郭つきの平塗りで代える
        ctx.fillStyle = shade(hex, 0); ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, 7); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(20,14,26,.72)'; ctx.stroke();
        return;
      }
      const g = q.createRadialGradient(37, 32, 3, 48, 47, 42);
      g.addColorStop(0, shade(hex, 0.42)); g.addColorStop(0.38, shade(hex, 0.10)); g.addColorStop(0.78, shade(hex, -0.20)); g.addColorStop(1, shade(hex, -0.42));
      q.fillStyle = g; q.beginPath(); q.arc(48, 48, 41, 0, 7); q.fill();
      q.lineWidth = 5; q.strokeStyle = 'rgba(20,14,26,.72)'; q.stroke();
      q.strokeStyle = 'rgba(190,215,255,.22)'; q.lineWidth = 4; q.beginPath(); q.arc(48, 48, 35, 0.5, 1.9); q.stroke(); // 下からの照り返し
      ballMemo.set(hex, c);
    }
    if (rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.drawImage(c, -rx * 1.14, -ry * 1.14, rx * 2.28, ry * 2.28); ctx.restore(); }
    else ctx.drawImage(c, x - rx * 1.14, y - ry * 1.14, rx * 2.28, ry * 2.28);
  };

  const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
  const fillOut = (ctx, lw = 1.2) => { ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = OUTLINE; ctx.stroke(); };

  const ARMOR_LOOK = {
    cloth_tunic: {},
    leather_armor: { tint: '#7a5c3a' },
    iron_mail: { tint: '#8a94a8', pauldron: true },
    starsteel_mail: { tint: '#5e8fd0', pauldron: true, glow: '#94ecd8' },
  };

  // 武器描画(手の位置から角度angへ)
  const weaponDraw = (ctx, kind, hx, hy, ang, glow) => {
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(ang);
    ctx.lineCap = 'round';
    switch (kind) {
      case 'sword':
        ctx.strokeStyle = OUTLINE; ctx.lineWidth = 4.6;
        ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(17, 0); ctx.stroke();
        ctx.strokeStyle = glow || '#dfe6ee'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(17, 0); ctx.stroke();
        ctx.strokeStyle = '#8a6a45'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(-1, 0); ctx.lineTo(3, 0); ctx.stroke();
        ctx.strokeStyle = '#c8a832'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(3.5, -2.6); ctx.lineTo(3.5, 2.6); ctx.stroke();
        break;
      case 'dual':
        for (const s of [0, 1]) {
          ctx.save(); ctx.rotate(s ? 0.5 : -0.1);
          ctx.strokeStyle = OUTLINE; ctx.lineWidth = 3.6;
          ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(12, 0); ctx.stroke();
          ctx.strokeStyle = glow || '#e8eef8'; ctx.lineWidth = 1.8;
          ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(12, 0); ctx.stroke();
          ctx.restore();
        }
        break;
      case 'spear':
        ctx.strokeStyle = OUTLINE; ctx.lineWidth = 3.6;
        ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(20, 0); ctx.stroke();
        ctx.strokeStyle = '#8a6a45'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(15, 0); ctx.stroke();
        ctx.fillStyle = glow || '#dfe6ee';
        ctx.beginPath(); ctx.moveTo(14, -2.6); ctx.lineTo(21, 0); ctx.lineTo(14, 2.6); ctx.closePath(); fillOut(ctx, 1);
        break;
      case 'bow':
        ctx.strokeStyle = '#8a6a45'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.arc(6, 0, 8, -1.15, 1.15); ctx.stroke();
        ctx.strokeStyle = 'rgba(240,240,240,.8)'; ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(6 + Math.cos(-1.15) * 8, Math.sin(-1.15) * 8);
        ctx.lineTo(6 + Math.cos(1.15) * 8, Math.sin(1.15) * 8);
        ctx.stroke();
        break;
      case 'staff':
        ctx.strokeStyle = OUTLINE; ctx.lineWidth = 3.4;
        ctx.beginPath(); ctx.moveTo(-2, 2); ctx.lineTo(14, -6); ctx.stroke();
        ctx.strokeStyle = '#8a6a45'; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.moveTo(-2, 2); ctx.lineTo(14, -6); ctx.stroke();
        ctx.fillStyle = glow || '#7ee0a3';
        ctx.beginPath(); ctx.arc(15, -7, 3, 0, 7); fillOut(ctx, 1);
        break;
      case 'fist':
        ctx.fillStyle = '#c8a060';
        rr(ctx, 8, -3, 6, 6, 2); fillOut(ctx, 1);
        break;
    }
    ctx.restore();
  };

  // ---- ちびヒューマノイド本体 ----
  // 髪型の輪郭。点は [x,y]=直線 / [cx,cy,x,y]=曲線。横顔(side)は右向きで描き、左向きは反転する
  // back: 頭より奥に描く後ろ髪 / front: 正面の前髪 / side: 横顔 / rear: 後ろ姿
  const CAP = [[-9.7, -30.5, -7.9, -34], [-4.6, -38.4, 0.4, -38.1], [5.6, -38.2, 8.1, -33.6], [9.6, -30, 8, -24.2]];
  const HAIR = [
    { // 0: ショート(流した前髪)
      front: [[-8, -24.2], ...CAP, [6.7, -28.8], [6, -31.8, 3.6, -33.4], [2.6, -30.4, -1.6, -30.2], [-0.6, -31.2], [-3.4, -29.6, -6.6, -29.2]],
      side: [[7.7, -30.2], [8.4, -36.2, 2, -38], [-6.4, -38.8, -9, -31.6], [-10, -26, -7.2, -21.4], [-4.6, -22.6], [-3.4, -25.6], [-0.9, -24], [-0.4, -29], [1.6, -31.6], [3.2, -30.2, 4.4, -32], [6, -30.2, 7.7, -30.2]],
      rear: [[-8, -25], ...CAP, [7, -21.4], [4.4, -20.4], [2.4, -21.8], [0, -19.8], [-2.4, -21.8], [-4.4, -20.4], [-7, -21.4]],
    },
    { // 1: ロング
      back: [[-8.4, -30], [-10.4, -21, -9.4, -13.6], [-6.4, -12.4, -4.6, -15.4], [-5, -21], [5, -21], [4.6, -15.4], [6.4, -12.4, 9.4, -13.6], [10.4, -21, 8.4, -30]],
      front: [[-8.2, -21.6], ...CAP, [8.2, -21.6], [6.6, -24, 6.7, -29], [5.2, -30.8], [3.6, -29.8], [1.8, -31.2], [0, -29.8], [-1.8, -31.2], [-3.6, -29.8], [-5.2, -30.8], [-6.7, -29], [-6.6, -24, -8.2, -21.6]],
      side: [[7.6, -30], [8.4, -36.2, 2, -38], [-6.4, -38.8, -9, -31.6], [-11.4, -22, -9.6, -12.6], [-6, -11.2, -3, -13.4], [-1.6, -17, -2.6, -20.6], [-0.4, -19.6, 0.6, -21], [-0.6, -25, 0.4, -29.4], [2, -31.4], [3.6, -30], [5.4, -31.2]],
      rear: [[-8.6, -26], ...CAP, [10.4, -19, 9, -12.8], [6.6, -11.4], [4.4, -12.6], [2.2, -11], [0, -12.4], [-2.2, -11], [-4.4, -12.6], [-6.6, -11.4], [-9, -12.8], [-10.4, -19, -8.6, -26]],
    },
    { // 2: ツンツン(生え際→毛先を一筆でつなぎ、線を交差させない)
      front: [[-7.6, -27], [-9.4, -33], [-6.4, -33.5], [-6.6, -38.5], [-2.6, -36.4], [-0.6, -41], [2, -36.6], [6.2, -39], [6.2, -33.8], [9.2, -32.6], [7.6, -27], [5, -30.4], [2.6, -27.8], [0, -31], [-2.6, -27.8], [-5, -30.4]],
      side: [[7.7, -29.4], [9.4, -34], [5.8, -35], [7, -39.4], [2.2, -37.4], [-0.6, -41.4], [-3.4, -37.4], [-8.4, -39], [-7.8, -34], [-11.4, -32], [-8.6, -28.6], [-10.2, -23.6], [-6, -24], [-4.4, -21.4], [-3, -25.6], [-0.9, -24], [-0.2, -29], [2, -31.4], [4, -29.4], [5.6, -31.6]],
      rear: [[-7.8, -25], [-10.4, -31.5], [-7, -32.5], [-7, -38], [-2.8, -36], [-0.4, -41], [2.2, -36.2], [6.6, -38.6], [6.8, -33], [10.2, -31], [7.8, -25], [6, -20.6], [3, -22.6], [0, -19.6], [-3, -22.6], [-6, -20.6]],
    },
    { // 3: おだんご(真ん中分け)
      bun: [[0, -39.6], [-6.6, -37.2], [0, -36.4]],
      front: [[-8, -24.2], ...CAP, [6.8, -28.8], [5.4, -32.2, 0.6, -34], [-5, -32.4, -6.8, -28.8]],
      side: [[7.4, -31], [8, -36.4, 2, -38], [-6.4, -38.8, -8.9, -31.6], [-9.6, -26, -6.6, -22.4], [-4, -23.4, -3.2, -25.4], [-1.4, -22.6], [-0.4, -28.6], [2.6, -32.6, 7.4, -31]],
      rear: [[-8, -25], ...CAP, [6.6, -20.6, 0, -20.4], [-6.6, -20.6, -8, -25]],
    },
  ];
  const trace = (ctx, pts) => {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) { const q = pts[i]; if (!i) ctx.moveTo(q[0], q[1]); else if (q.length === 4) ctx.quadraticCurveTo(q[0], q[1], q[2], q[3]); else ctx.lineTo(q[0], q[1]); }
    ctx.closePath();
  };

  // o: {x,y(足元), t, moving, facing, body, skin, hair, hairStyle, armor, weapon,
  //     attackT(0..1), chargeCol, trailCol, weaponGlow, cape, hurt, alpha, noShadow}
  const humanoid = (ctx, o) => {
    const t = o.t || 0;
    const skin = o.skin || '#f2cfa5';
    const hairC = o.hair || '#3a2c22';
    const look = ARMOR_LOOK[o.armor] || {};
    const body = look.tint || o.body || '#3b6ea5';
    const fx2 = Math.cos(o.facing || 0), fy2 = Math.sin(o.facing || 0);
    const walk = o.moving ? Math.sin(t * 11) : 0;
    const bob = o.moving ? Math.abs(Math.cos(t * 11)) * 1.6 : Math.sin(t * 2.2) * 0.7;
    ctx.save();
    if (o.alpha !== undefined) ctx.globalAlpha *= o.alpha;

    if (!o.noShadow) {
      ctx.fillStyle = 'rgba(10,8,16,.35)';
      ctx.beginPath(); ctx.ellipse(o.x, o.y, 9, 3.6, 0, 0, 7); ctx.fill();
    }
    ctx.translate(o.x, o.y - bob); // 以降は足元を原点として描く
    const X = 0, gy = 0;

    // マント(名声の証。歩くとなびく)
    if (o.cape) {
      const sway = Math.sin(t * (o.moving ? 9 : 2)) * (o.moving ? 4 : 1.5);
      ctx.fillStyle = o.cape;
      ctx.beginPath();
      ctx.moveTo(X - 5, gy - 22);
      ctx.quadraticCurveTo(X - 9 - sway - fx2 * 4, gy - 10, X - 6 - sway - fx2 * 6, gy - 1);
      ctx.lineTo(X + 6 - sway * 0.5 - fx2 * 6, gy - 1);
      ctx.quadraticCurveTo(X + 9 - sway * 0.5 - fx2 * 4, gy - 10, X + 5, gy - 22);
      ctx.closePath(); fillOut(ctx, 1.2);
    }

    const back = fy2 < -0.45; // 後ろ姿
    const pants = shade(body, -0.42);
    const bootC = '#4a3428';
    // 脚+ブーツ(歩行サイクル)
    for (const s of [-1, 1]) {
      const lift = s * walk * 3.2;
      const ly = gy - 9 + Math.min(0, -lift * 0.4), lh = 7 + lift * 0.4;
      ctx.fillStyle = pants;
      rr(ctx, X + s * 3 - 2.2, ly, 4.4, lh, 2); fillOut(ctx, 1.1);
      // ブーツ
      ctx.fillStyle = bootC;
      rr(ctx, X + s * 3 - 2.6, ly + lh - 1, 5, 3.4, 1.6); fillOut(ctx, 1.1);
      ctx.fillStyle = shade(bootC, 0.18);
      ctx.fillRect(X + s * 3 - 2.4, ly + lh - 0.6, 4.6, 1);
    }
    // 胴体(チュニック: 縦グラデ+裾のタバード)
    ctx.fillStyle = memoGrad('b' + body, () => {
      const g = ctx.createLinearGradient(0, -22, 0, -6);
      g.addColorStop(0, shade(body, 0.20)); g.addColorStop(0.55, body); g.addColorStop(1, shade(body, -0.24));
      return g;
    });
    rr(ctx, X - 6.5, gy - 22, 13, 15, 4.5);
    fillOut(ctx, 1.4);
    // タバード(前垂れ)
    ctx.fillStyle = shade(body, 0.06);
    ctx.beginPath();
    ctx.moveTo(X - 3.5, gy - 14); ctx.lineTo(X + 3.5, gy - 14);
    ctx.lineTo(X + 3, gy - 5); ctx.lineTo(X, gy - 3); ctx.lineTo(X - 3, gy - 5);
    ctx.closePath(); fillOut(ctx, 1);
    // 襟元のV
    if (!back) {
      ctx.strokeStyle = shade(body, -0.4); ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(X - 3.5, gy - 21.5); ctx.lineTo(X, gy - 17); ctx.lineTo(X + 3.5, gy - 21.5); ctx.stroke();
      ctx.fillStyle = shade(skin, -0.02); // 胸元
      ctx.beginPath(); ctx.moveTo(X - 2.6, gy - 21); ctx.lineTo(X, gy - 17.6); ctx.lineTo(X + 2.6, gy - 21); ctx.closePath(); ctx.fill();
    }
    // ベルト+金具
    ctx.fillStyle = '#5a4028';
    ctx.fillRect(X - 6.5, gy - 12, 13, 3);
    ctx.fillStyle = '#e8c860';
    rr(ctx, X - 2, gy - 12.2, 4, 3.4, 1); ctx.fill();
    ctx.fillStyle = '#8a6a20'; ctx.fillRect(X - 0.6, gy - 11.4, 1.2, 1.8);
    if (look.pauldron) {
      ctx.fillStyle = shade(look.tint || body, 0.28);
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(X + s * 6.8, gy - 20, 3.8, 0, 7); fillOut(ctx, 1.1); }
      ctx.fillStyle = shade(look.tint || body, 0.5);
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(X + s * 6.8 - 1, gy - 21, 1.2, 0, 7); ctx.fill(); }
    }
    if (look.glow) {
      const ga = ctx.globalAlpha;
      ctx.strokeStyle = look.glow; ctx.globalAlpha = ga * 0.6;
      ctx.lineWidth = 1; rr(ctx, X - 6.5, gy - 22, 13, 15, 4.5); ctx.stroke();
      ctx.globalAlpha = ga;
    }

    // 腕+武器
    const swinging = o.attackT !== undefined && o.attackT !== null;
    const armSwing = o.moving ? -walk * 0.5 : Math.sin(t * 2.2) * 0.06;
    // 後ろ腕
    const as = Math.cos((o.facing || 0) + 0.5) >= 0 ? 1 : -1; // 武器を持つ側(腕が胴を横切らないように)
    const offX = -as * 6 - Math.sin(armSwing) * 4;
    ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-as * 6, gy - 19); ctx.lineTo(offX, gy - 12.5);
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = shade(skin, -0.12); ctx.lineWidth = 3.2; ctx.stroke();
    // 前腕(武器持ち)の角度
    let wAng = (o.facing || 0) + 0.5;
    if (swinging) {
      const prog = G.U.clamp(o.attackT, 0, 1);
      wAng = (o.facing || 0) - 1.7 + prog * 3.1;
      // 斬撃の三日月トレイル(加算合成)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = memoGrad('t' + o.trailCol, () => {
        const g = ctx.createRadialGradient(0, -12, 6, 0, -12, 26);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.75, o.trailCol || 'rgba(170,215,255,.30)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        return g;
      });
      ctx.beginPath();
      ctx.arc(X, gy - 12, 26, (o.facing || 0) - 1.7, wAng);
      ctx.arc(X, gy - 12, 9, wAng, (o.facing || 0) - 1.7, true);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    } else if (o.chargeCol) {
      wAng = (o.facing || 0) - 0.9 + Math.sin(t * 6) * 0.08;
    }
    const hx = X + Math.cos(wAng) * 6.5, hy = gy - 15 + Math.sin(wAng) * 5;
    if (o.weapon && o.weapon !== 'none') weaponDraw(ctx, o.weapon, hx, hy, wAng, o.weaponGlow);
    ctx.beginPath(); ctx.moveTo(as * 5.5, gy - 19); ctx.lineTo(hx, hy);
    ctx.strokeStyle = OUTLINE; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = skin; ctx.lineWidth = 3.2; ctx.stroke();
    // 手(小さな拳)
    ctx.fillStyle = shade(skin, 0.06);
    ctx.beginPath(); ctx.arc(hx, hy, 2.3, 0, 7); fillOut(ctx, 1);
    ctx.beginPath(); ctx.arc(offX, gy - 12.5, 2, 0, 7); fillOut(ctx, 1);

    // 首
    ctx.fillStyle = shade(skin, -0.14);
    ctx.fillRect(X - 2.2, gy - 23, 4.4, 3);
    // 向き: 横顔(プロフィール)判定
    const side = !back && Math.abs(fx2) > 0.5;
    const ss = fx2 >= 0 ? 1 : -1;
    const hair = HAIR[(o.hairStyle || 0) % HAIR.length];
    const hairGrad = memoGrad('h' + hairC, () => {
      const g = ctx.createLinearGradient(0, -39, 0, -19);
      g.addColorStop(0, shade(hairC, 0.26)); g.addColorStop(0.55, shade(hairC, 0.02)); g.addColorStop(1, shade(hairC, -0.22));
      return g;
    });
    if (hair.back && !side && !back) { ctx.fillStyle = shade(hairC, -0.2); trace(ctx, hair.back); fillOut(ctx, 1.2); } // 肩にかかる後ろ髪
    if (hair.bun) { const b = hair.bun[back ? 2 : side ? 1 : 0]; ctx.fillStyle = hairGrad; ctx.beginPath(); ctx.arc(b[0] * (side ? ss : 1), b[1], 3.7, 0, 7); fillOut(ctx, 1.2); }
    // 頭(球状グラデ)
    ctx.fillStyle = memoGrad('s' + skin, () => {
      const g = ctx.createRadialGradient(-2.5, -30, 1.5, 0, -27.5, 9);
      g.addColorStop(0, shade(skin, 0.16)); g.addColorStop(1, shade(skin, -0.08));
      return g;
    });
    ctx.beginPath(); ctx.arc(X, gy - 27.5, 7.6, 0, 7); fillOut(ctx, 1.4);
    if (side) { ctx.fillStyle = shade(skin, 0.05); ctx.beginPath(); ctx.arc(ss * 7.5, -26.1, 1.1, 0, 7); ctx.fill(); } // 鼻先(小さな丸み)
    // 耳(正面のみ両側。横顔は髪を描いた後に手前の耳)
    if (!back && !side) {
      ctx.fillStyle = shade(skin, -0.02);
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(X + s * 7.4, gy - 26.6, 1.4, 2.1, 0, 0, 7); fillOut(ctx, 1); }
    }
    // 髪
    ctx.fillStyle = hairGrad;
    if (side && ss < 0) { ctx.save(); ctx.scale(-1, 1); }
    trace(ctx, back ? hair.rear : side ? hair.side : hair.front); fillOut(ctx, 1.2);
    ctx.strokeStyle = shade(hairC, -0.38); ctx.lineWidth = 0.8; ctx.lineCap = 'round'; // 毛束の筋
    ctx.beginPath();
    if (back) { ctx.moveTo(-3.6, -31); ctx.quadraticCurveTo(-4.6, -26, -3.8, -22.6); ctx.moveTo(3.4, -31); ctx.quadraticCurveTo(4.6, -26, 3.8, -22.6); }
    else if (side) { ctx.moveTo(-3, -34); ctx.quadraticCurveTo(-6.4, -30, -6, -25); }
    else { ctx.moveTo(3.4, -36); ctx.quadraticCurveTo(5.6, -34.6, 6.2, -32); }
    ctx.stroke();
    if (side && !hair.back) { ctx.fillStyle = shade(skin, 0.02); ctx.beginPath(); ctx.ellipse(-1.9, -26.4, 1.4, 2, 0, 0, 7); fillOut(ctx, 0.9); }
    if (side && ss < 0) ctx.restore();
    // 髪のハイライト帯
    ctx.strokeStyle = shade(hairC, 0.42); ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(X - 1, gy - 30, 5.2, Math.PI * 1.05, Math.PI * 1.65); ctx.stroke();

    // 顔(向き+まばたき+ほお)—— 後ろ姿は描かない
    const blink = (t % 3.7) > 3.58;
    const ex = fx2 * 2.6, ey = fy2 * 1.4;
    if (back) { /* 後ろ姿: 顔なし */ }
    else {
    if (o.hurt) {
      ctx.strokeStyle = '#5c2430'; ctx.lineWidth = 1.4;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(X + ex + s * 3 - 1.4, gy - 28.6 + ey - 1.4); ctx.lineTo(X + ex + s * 3 + 1.4, gy - 28.6 + ey + 1.4);
        ctx.moveTo(X + ex + s * 3 + 1.4, gy - 28.6 + ey - 1.4); ctx.lineTo(X + ex + s * 3 - 1.4, gy - 28.6 + ey + 1.4);
        ctx.stroke();
      }
    } else if (blink) {
      ctx.strokeStyle = '#2c2430'; ctx.lineWidth = 1.2;
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(X + ex + s * 3 - 1.5, gy - 28 + ey); ctx.lineTo(X + ex + s * 3 + 1.5, gy - 28 + ey); ctx.stroke();
      }
    } else {
      const iris = o.eye || '#3a5a7a';
      // 横顔は近い側の1つだけ大きく、正面は両目
      const eyeXs = side ? [ss * 3.4] : [-3, 3];
      for (const dx of eyeXs) {
        const exx = side ? X + dx : X + ex + dx;
        const eyy = side ? gy - 28.2 : gy - 28.3 + ey;
        ctx.fillStyle = '#fdfdfa';
        ctx.beginPath(); ctx.ellipse(exx, eyy, side ? 2.2 : 1.9, 2.6, 0, 0, 7); ctx.fill();
        ctx.fillStyle = iris;
        ctx.beginPath(); ctx.ellipse(exx + (side ? ss * 0.6 : ex * 0.25), eyy + (side ? 0 : ey * 0.2), 1.35, 1.9, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#1c1822';
        ctx.beginPath(); ctx.ellipse(exx + (side ? ss * 0.7 : ex * 0.3), eyy + (side ? 0 : ey * 0.25), 0.7, 1.15, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.beginPath(); ctx.arc(exx - 0.5, eyy - 0.8, 0.55, 0, 7); ctx.fill();
        // まつげ
        ctx.strokeStyle = 'rgba(30,24,36,.55)'; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(exx - 1.9, eyy - 1.9); ctx.quadraticCurveTo(exx, eyy - 2.7, exx + 1.9, eyy - 1.9); ctx.stroke();
      }
      // 眉(凛々しさ)
      ctx.strokeStyle = shade(hairC, -0.1); ctx.lineWidth = 1;
      for (const dx of eyeXs) {
        const exx = side ? X + dx : X + ex + dx;
        const eyy = side ? gy - 31.4 : gy - 31.4 + ey;
        ctx.beginPath(); ctx.moveTo(exx - 1.8, eyy + 0.4); ctx.lineTo(exx + 1.8, eyy); ctx.stroke();
      }
      // ほお
      ctx.fillStyle = 'rgba(240,140,140,.28)';
      if (side) { ctx.beginPath(); ctx.ellipse(X + ss * 5.2, gy - 25.5, 1.7, 1.1, 0, 0, 7); ctx.fill(); }
      else for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(X + ex * 0.6 + s * 5, gy - 26 + ey * 0.5, 1.7, 1.1, 0, 0, 7); ctx.fill(); }
    }
    } // end 顔(!back)

    // ---- ライティング演出 ----
    // 乗算/加算合成は「スプライトだけが透明レイヤに乗る3Dモード」でのみ安全
    const litMode = G.R3D && G.R3D.active && G.R3D.active();
    if (litMode) {
      ctx.save();
      // 右下へ向けて体を落ち着かせ、左上に陽を受ける(どちらも描いた画素の上だけ。輪郭の外を汚さない)
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = memoGrad('core', () => {
        const g = ctx.createLinearGradient(-7, -34, 9, -2);
        g.addColorStop(0, 'rgba(20,24,60,0)'); g.addColorStop(0.5, 'rgba(20,24,60,.10)'); g.addColorStop(1, 'rgba(20,24,60,.38)');
        return g;
      });
      ctx.beginPath(); ctx.arc(X, gy - 28, 10, 0, 7); ctx.fill();
      rr(ctx, X - 7.4, gy - 22.5, 14.8, 26, 5); ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,200,.38)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(X, gy - 28.4, 7.6, Math.PI * 1.02, Math.PI * 1.42); ctx.stroke();
      ctx.restore();
    }

    // 詠唱チャージの粒子
    if (o.chargeCol) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = o.chargeCol;
      for (let i = 0; i < 3; i++) {
        const a = t * 3 + i * 2.1;
        ctx.globalAlpha *= 0.5;
        ctx.beginPath(); ctx.arc(hx + Math.cos(a) * 6, hy + Math.sin(a) * 6, 1.6, 0, 7); ctx.fill();
        ctx.globalAlpha /= 0.5;
      }
      ctx.restore();
    }
    ctx.restore();
  };

  // 装備品→見た目パラメータ(プレイヤー用)
  const playerLook = p => {
    const w = p.equipment.weapon ? G.DATA.items[p.equipment.weapon] : null;
    return {
      armor: p.equipment.armor || null,
      weapon: w ? w.wtype : 'none',
      weaponGlow: p.equipment.weapon === 'gessen' ? '#dce1ff'
        : p.equipment.weapon === 'starsteel_blade' ? '#94ecd8' : null,
      cape: G.Social && G.Social.fameTier() >= 3 ? (G.Social.fameTier() >= 4 ? '#c8a832' : '#5c3a6e') : null,
    };
  };

  return { humanoid, weaponDraw, shade, ball, memoGrad, playerLook, ARMOR_LOOK, OUTLINE };
})();

// 頭上の文字と目印: 人物をすべて描き終えてから、画面の座標でまとめて描く。
// 先に人物、後に文字なので、手前の人に名前が隠れない。重なる文字は大事な順に残す。
G.Labels = (() => {
  const FONT = '"Hiragino Kaku Gothic ProN", sans-serif';
  let on = false, vw = 0, vh = 0, ox = 0, oy = 0, sc = 1, ent = null;
  const queue = [], placed = [], widths = new Map();
  const begin = (w, h) => { on = true; vw = w; vh = h; queue.length = 0; ox = 0; oy = 0; sc = 1; ent = null; };
  // これから描く人物の足元の画面位置と倍率
  const at = (x, y, s, e) => { ox = x; oy = y; sc = s; ent = e; };
  const measure = (ctx, font, text) => {
    const k = font + text; let w = widths.get(k);
    if (w === undefined) { ctx.font = font; w = ctx.measureText(text).width || text.length * 10; if (widths.size > 800) widths.clear(); widths.set(k, w); }
    return w;
  };
  const wrap = (ctx, font, text, max) => {
    const out = []; let line = '';
    for (const ch of text) { if (line && measure(ctx, font, line + ch) > max) { out.push(line); line = ch; } else line += ch; }
    if (line) out.push(line);
    return out;
  };
  // o: { text, color, size, pri(大きいほど優先), must(必ず出す), a(濃さ) } / { quest } / { bar, w, color } / { bubble }
  // px,py はその人物のdrawが使っている座標のまま渡せる
  const add = (ctx, px, py, o) => {
    if (!on) { on = true; vw = 9999; vh = 9999; ox = oy = 0; sc = 1; ent = null; queue.length = 0; queue.push({ ...o, x: px, y: py }); flush(ctx, vw, vh, true); return; }
    queue.push({ ...o, x: ox + px * sc, y: oy + py * sc, s: sc, e: ent });
  };
  const hit = (x, y, w, h) => placed.some(r => x < r[0] + r[2] && x + w > r[0] && y < r[1] + r[3] && y + h > r[1]);
  const text = (ctx, o, x, y, font) => {
    ctx.font = font; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(12,12,22,.78)';
    ctx.strokeText(o.text, x, y); ctx.fillStyle = o.color || '#fff'; ctx.fillText(o.text, x, y);
  };
  const flush = (ctx, w, h, bare) => {
    if (!on) return;
    on = false;
    placed.length = 0;
    ctx.save(); ctx.textAlign = 'center';
    let hero = null; // 主人公の姿(吹き出しで隠さない)
    if (!bare) { // HUDと、次の目的・操作ボタンの場所は空けておく
      placed.push([0, 0, Math.min(w * 0.56, 230), 74], [w - 112, 0, 112, 60], [w - 62, 0, 62, 112]);
      if (G.settings.showGuide !== false && !G.world.bossActive) placed.push([10, h > 500 ? 106 : 80, Math.min(w * 0.62, 300), 28]);
      if (G.input.touchMode) for (const b of G.input.touchButtons) placed.push([b.x - b.r, b.y - b.r, b.r * 2, b.r * 2]);
      const p = G.player;
      if (p && G.game.mode === 'play') { // 「調べる」の案内が出る相手の頭上
        let near = null, nd = 1e9;
        for (const e of G.world.interactables(p.x, p.y, 150)) { const d = G.U.dist(p.x, p.y, e.x, e.y); if (d < nd) { nd = d; near = e; } }
        if (near) { const m = headOf(near); if (m) placed.push(nd <= 66 ? [m.x - 58, m.y - 36, 116, 36] : [m.x - 10, m.y - 16, 20, 21]); }
        const m = headOf(p), s = G.R3D && G.R3D.active() ? G.R3D.spriteScale(p.x, p.y, p) : 1;
        if (m) hero = [m.x - 12 * s, m.y + 15 - 4 * s, m.x + 12 * s, m.y + 15 + 40 * s];
      }
    }
    queue.sort((a, b) => (b.pri || 0) - (a.pri || 0) || b.y - a.y);
    for (const o of queue) {
      ctx.globalAlpha = o.a === undefined ? 1 : o.a;
      if (o.bar !== undefined) { // 体力などの細い棒
        const bw = Math.max(24, o.w * (o.s || 1)), bh = o.h || 4, x = o.x - bw / 2;
        ctx.fillStyle = 'rgba(10,10,20,.72)'; ctx.beginPath(); ctx.roundRect(x - 1, o.y - 1, bw + 2, bh + 2, 2.5); ctx.fill();
        ctx.fillStyle = o.color; ctx.beginPath(); ctx.roundRect(x, o.y, Math.max(0.5, bw * G.U.clamp(o.bar, 0, 1)), bh, 1.8); ctx.fill();
        continue;
      }
      if (o.quest) { // 依頼あり: 金色の丸に「!」
        const y = o.y - 13 + Math.sin((G.world.animT || 0) * 4) * 2.5;
        ctx.fillStyle = 'rgba(30,20,8,.55)'; ctx.beginPath(); ctx.arc(o.x, y + 1.5, 11.5, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffcf3e'; ctx.beginPath(); ctx.moveTo(o.x - 5, y + 8.5); ctx.lineTo(o.x + 5, y + 8.5); ctx.lineTo(o.x, y + 15); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.arc(o.x, y, 10.5, 0, 7); ctx.fill(); ctx.lineWidth = 1.6; ctx.strokeStyle = '#fff6d8'; ctx.stroke();
        ctx.fillStyle = '#5a3400'; ctx.font = `bold 15px ${FONT}`; ctx.fillText('!', o.x, y + 5.4);
        placed.push([o.x - 12, y - 12, 24, 28]);
        continue;
      }
      if (o.bubble) { // 吹き出し: 長い台詞は折り返し、画面の外へはみ出さない
        const font = `11px ${FONT}`, full = measure(ctx, font, o.bubble), lim = Math.min(168, vw - 40); // 2行目が1文字だけ、にならない幅で折る
        const ls = wrap(ctx, font, o.bubble, full <= lim ? lim : Math.min(lim, full / Math.ceil(full / lim) + 14)), bw = Math.max(...ls.map(l => measure(ctx, font, l))) + 16, bh = ls.length * 15 + 8;
        if (o.x < -20 || o.x > vw + 20) continue;
        // 頭上 → 左右へずらす → 少し上 → 顔の横 → 足元、の順に空いた所へ。主人公・目印・大事な名札は隠さない
        const chat = h - (G.input.touchMode ? 190 : 120), x0 = q => q - bw / 2; // 左下の会話ログの2行ぶんも空ける
        const hits = (q, y2) => hit(q - bw / 2, y2, bw, bh + 6) || (hero && q - bw / 2 < hero[2] && q + bw / 2 > hero[0] && y2 < hero[3] && y2 + bh > hero[1]) || (!bare && x0(q) < w * 0.62 && y2 < chat + 4 && y2 + bh > chat - 26);
        const sd = bw / 2 - 12, side = bw / 2 + 15 * (o.s || 1), lim2 = q => G.U.clamp(q, bw / 2 + 6, Math.max(bw / 2 + 6, vw - bw / 2 - 6)), put = k => k > 10 ? [lim2(o.x + [0, sd, -sd][k - 11]), o.y + 56 * (o.s || 1)] : k > 8 ? [o.x + (k > 9 ? -side : side), o.y + 12 * (o.s || 1) - bh / 2] : [lim2(o.x + [0, sd, -sd][k % 3]), o.y - bh - 6 - (k / 3 | 0) * 19];
        let k = o.e && o.e.bubbleAt || 0, x, y; [x, y] = put(k); // 前のコマと同じ所を先に試し、ちらつかせない
        if (!bare && hits(x, y)) { for (k = 0; k < 14; k++) { [x, y] = put(k); if (!hits(x, y) && x - bw / 2 > 3 && x + bw / 2 < vw - 3) break; } if (k > 13) continue; }
        if (o.e) o.e.bubbleAt = k;
        ctx.fillStyle = 'rgba(250,248,240,.95)'; ctx.strokeStyle = 'rgba(40,34,50,.55)'; ctx.lineWidth = 1.2;
        const tx = G.U.clamp(o.x, x - bw / 2 + 10, x + bw / 2 - 10);
        ctx.beginPath(); ctx.roundRect(x - bw / 2, y, bw, bh, 7); ctx.stroke(); ctx.fill();
        ctx.beginPath();
        if (k > 10) { ctx.moveTo(tx - 5, y + 0.5); ctx.lineTo(tx + 5, y + 0.5); ctx.lineTo(tx, y - 5.5); }
        else if (k > 8) { const ex = k > 9 ? x + bw / 2 : x - bw / 2, d = k > 9 ? 6 : -6, cy = y + bh / 2; ctx.moveTo(ex - d / 6, cy - 5); ctx.lineTo(ex - d / 6, cy + 5); ctx.lineTo(ex + d, cy); } // 横に出す時は話し手の方へ
        else { ctx.moveTo(tx - 5, y + bh - 0.5); ctx.lineTo(tx + 5, y + bh - 0.5); ctx.lineTo(tx, y + bh + 5.5); }
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#2c2838'; ctx.font = font; ls.forEach((l, i) => ctx.fillText(l, x, y + 15 + i * 15));
        placed.push([x - bw / 2, y, bw, bh + 5]);
        continue;
      }
      const size = o.size || 11, font = `bold ${size}px ${FONT}`, tw = measure(ctx, font, o.text);
      if (bare) { text(ctx, o, o.x, o.y, font); continue; }
      if (o.x < -tw / 2 || o.x > vw + tw / 2 || o.y < 0 || o.y > vh + 20) continue;
      const x = tw + 8 > vw ? o.x : G.U.clamp(o.x, Math.min(tw / 2 + 4, o.x + 24), Math.max(vw - tw / 2 - 4, o.x - 24));
      let y = o.y, ok = false; // 空いている所を探す: 頭上 → 少し上 → 足元の下
      for (const dy of [0, -size - 3, 36 * (o.s || 1) + size + 5, -size * 2 - 6]) if (!hit(x - tw / 2 - 1, o.y + dy - size, tw + 2, size + 3)) { y = o.y + dy; ok = true; break; }
      if (!ok && !o.must) continue;
      text(ctx, o, x, y, font);
      placed.push([x - tw / 2 - 1, y - size, tw + 2, size + 3]);
    }
    ctx.restore(); ctx.globalAlpha = 1; ctx.textAlign = 'left';
    queue.length = 0;
  };
  // 調べられる相手の頭上の位置(画面座標)。名前の少し上に印を出す
  const headOf = e => {
    const up = e.kind === 'prop' ? 34 : 40;
    if (G.R3D && G.R3D.active()) { const pr = G.R3D.project(e.x, e.y); return pr && { x: pr.x, y: pr.y - up * G.R3D.spriteScale(e.x, e.y, e) - 15, s: 1.2 }; }
    return { x: e.x - G.cam.x, y: e.y - G.cam.y - up - 15, s: 1 };
  };
  return { begin, at, add, flush, headOf };
})();
