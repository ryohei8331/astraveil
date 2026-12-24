'use strict';
// 入力: キーボード・マウス・タッチ(バーチャルスティック+ボタン)を「アクション」に正規化
G.input = (() => {
  const KEYMAP = {
    KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
    KeyJ: 'attack', KeyK: 'dodge', ShiftLeft: 'dodge', ShiftRight: 'dodge',
    KeyL: 'magic', KeyE: 'interact', Space: 'interact',
    KeyM: 'menu', Escape: 'menu', KeyU: 'element', KeyH: 'sos',
    Digit1: 'skill1', Digit2: 'skill2', Digit3: 'skill3', Digit4: 'skill4',
  };
  const held = {}, pressedNow = new Set();
  const mouse = { x: 0, y: 0, down: false };
  // スマホは最初のタップ前からタッチ操作UIを出す
  let touchMode = !!(window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches), canvasEl = null, W = 0, H = 0;
  let stick = null; // {id, ox, oy, x, y}
  let touchButtons = []; // {action,x,y,r,label,heldId}

  const press = a => { if (!held[a]) pressedNow.add(a); held[a] = true; };
  const release = a => { held[a] = false; };
  // 指が触れるたびに必ず1回の入力にする(指を離した通知が届かないことがあり、押しっぱなし扱いだと次の1回が消える)
  const tapPress = a => { held[a] = false; press(a); };

  // iOS Safari の safe-area を「実測」する: 隠しdivを作り env() を calc に解決させて読む
  // (getComputedStyle('--sat') は env(...) を未解決の文字列で返す→NaNになるバグ回避)
  let _safeProbe = null;
  const safeInsets = () => {
    try {
      if (!_safeProbe) {
        _safeProbe = document.createElement('div');
        _safeProbe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;left:0;top:0;width:0;height:0;' +
          'padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);' +
          'padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right);';
        document.body.appendChild(_safeProbe);
      }
      const cs = getComputedStyle(_safeProbe);
      return {
        top: parseFloat(cs.paddingTop) || 0,
        bottom: parseFloat(cs.paddingBottom) || 0,
        left: parseFloat(cs.paddingLeft) || 0,
        right: parseFloat(cs.paddingRight) || 0,
      };
    } catch (e) { return { top: 0, bottom: 0, left: 0, right: 0 }; }
  };

  let insets = { top: 0, bottom: 0, left: 0, right: 0 }; // 直近の配置で測った安全域(HUDやメニューが毎フレーム読む)
  const layout = (w, h) => {
    W = w; H = h;
    const s = Math.min(w, h) / 420;
    const si = insets = safeInsets();
    // safe-area分だけ内側にオフセットして、ホームバーやノッチに絶対にかからないようにする
    const R = w - si.right, L = si.left, B = h - si.bottom, T = si.top;
    // 右下に大きな攻撃ボタン、その周りにサブボタン(半径どうしが決して重ならない距離を確保)
    const bx = R - 66 * s, by = B - 78 * s;
    const holding = {}; // 押している最中に画面の大きさが変わっても、指とボタンの対応を失わない
    for (const b of touchButtons) holding[b.action] = b.heldId;
    // 十分な離間: 各ボタンの中心距離が両者の半径の和より大きいこと。小さいボタンも直径40px以上
    const small = Math.max(20, 22 * s), gap = Math.max(52 * s, small * 2 + 6), sy = B - Math.max(30 * s, small + 2);
    // スキル4が攻撃ボタンに触れない位置から左へ並べる
    const sx = Math.min(w * 0.36, bx - Math.sqrt(Math.max(0, (44 * s + small + 3) ** 2 - (by - sy) ** 2)) - gap * 3);
    touchButtons = [
      { action: 'attack', x: bx, y: by, r: 44 * s, label: '⚔' },
      { action: 'dodge', x: bx - 96 * s, y: by - 32 * s, r: 30 * s, label: '💨' }, // attack左(スキル列の上)
      { action: 'magic', x: bx - 20 * s, y: by - 92 * s, r: 30 * s, label: '✨' }, // attack上
      { action: 'interact', x: bx - 108 * s, y: by - 114 * s, r: 28 * s, label: '🔍' }, // magic左
      // 属性切替(魔法の上)。属性を2つ以上覚えるまでは見せず、反応もしない
      { action: 'element', x: bx - 20 * s, y: by - 134 * s - small - 14, r: small, label: '属性', get off() { return !(G.player && G.player.elements.length > 1); } },
      // スキル1-4: 画面下中央に並べる(safe-area 上)
      { action: 'skill1', x: sx, y: sy, r: small, label: '1' },
      { action: 'skill2', x: sx + gap, y: sy, r: small, label: '2' },
      { action: 'skill3', x: sx + gap * 2, y: sy, r: small, label: '3' },
      { action: 'skill4', x: sx + gap * 3, y: sy, r: small, label: '4' },
      { action: 'menu', x: R - Math.max(30 * s, small + 6), y: T + 82 * s, r: small, label: '☰' },
    ];
    for (const b of touchButtons) b.heldId = holding[b.action];
  };

  // 厳密判定: 見た目通り半径以内かつ最も近いボタンだけを返す(拡大判定はしない=誤タップ根絶)
  const findBtn = (x, y) => {
    let best = null, bestD = Infinity;
    for (const b of touchButtons) {
      if (b.off) continue; // いまは出していないボタン
      const d = G.U.dist(x, y, b.x, b.y);
      if (d <= b.r && d < bestD) { bestD = d; best = b; }
    }
    return best;
  };

  // 素タップ(ボタン外)攻撃のtouchIdを追跡し、その指を離したときだけ解放
  const tapAttackIds = new Set();
  // 相手を直接タップした指: {id, x, y, t, stick}。動かさずに離したら話しかける
  let talkTap = null;
  const releaseTouches = () => {
    for (const b of touchButtons) if (b.heldId !== undefined) { release(b.action); b.heldId = undefined; }
    if (tapAttackIds.size) { tapAttackIds.clear(); release('attack'); }
    stick = null; talkTap = null;
  };
  const releaseAll = () => { releaseTouches(); for (const a in held) held[a] = false; mouse.down = false; };

  const init = canvas => {
    canvasEl = canvas;
    const KEYFALLBACK = { w: 'up', s: 'down', a: 'left', d: 'right', j: 'attack', k: 'dodge', l: 'magic', e: 'interact', m: 'menu', u: 'element', h: 'sos', ' ': 'interact', '1': 'skill1', '2': 'skill2', '3': 'skill3', '4': 'skill4' };
    const actOf = e => KEYMAP[e.code] || KEYFALLBACK[(e.key || '').toLowerCase()];
    window.addEventListener('keydown', e => {
      const a = actOf(e);
      if (a) { press(a); if (e.code === 'Space' || (e.code || '').startsWith('Arrow')) e.preventDefault(); }
      G.audio.ensure();
    });
    window.addEventListener('keyup', e => { const a = actOf(e); if (a) release(a); });
    canvas.addEventListener('mousemove', e => {
      const r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top;
    });
    canvas.addEventListener('mousedown', e => {
      G.audio.ensure();
      if (e.button !== 0) return;
      const r = canvas.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      mouse.x = x; mouse.y = y;
      if (G.ui && G.ui.handleTap && G.ui.handleTap(x, y)) return; // UIが消費
      if (G.game && G.game.clickWorld && G.game.clickWorld(x, y)) return; // NPC等を直接クリック
      press('attack'); mouse.down = true;
    });
    window.addEventListener('mouseup', () => { release('attack'); mouse.down = false; });
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    const tpos = t => {
      const r = canvas.getBoundingClientRect();
      return { x: t.clientX - r.left, y: t.clientY - r.top };
    };
    canvas.addEventListener('touchstart', e => {
      e.preventDefault(); touchMode = true; G.audio.ensure();
      for (const t of e.changedTouches) {
        const p = tpos(t);
        mouse.x = p.x; mouse.y = p.y; // 共通ポインタ位置(ダイアログ選択肢等が読む)
        // 操作ボタンは一番上に描かれているので、プレイ中は最優先(下に重なった表示に横取りさせない)
        const b = G.game.mode === 'play' ? findBtn(p.x, p.y) : null;
        if (!b && G.ui && G.ui.handleTap && G.ui.handleTap(p.x, p.y)) continue;
        const talk = !b && !talkTap && G.game.talkTarget && G.game.talkTarget(p.x, p.y);
        if (b) { tapPress(b.action); b.heldId = t.identifier; }
        else if (p.x < W * 0.42 && !stick) {
          // 左側=バーチャルスティック(移動)。相手の上から歩き出すこともあるので、話すかは指を離すときに決める
          stick = { id: t.identifier, ox: p.x, oy: p.y, x: p.x, y: p.y };
          if (talk) talkTap = { id: t.identifier, x: p.x, y: p.y, t: performance.now(), stick: true };
        } else if (talk) {
          talkTap = { id: t.identifier, x: p.x, y: p.y, t: performance.now(), stick: false };
        } else {
          // 右側の何もない場所=攻撃(あなたの要望どおり)
          tapPress('attack');
          tapAttackIds.add(t.identifier);
        }
      }
    }, { passive: false });
    canvas.addEventListener('touchmove', e => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        const p = tpos(t);
        if (stick && t.identifier === stick.id) { stick.x = p.x; stick.y = p.y; }
        if (talkTap && t.identifier === talkTap.id && G.U.dist(p.x, p.y, talkTap.x, talkTap.y) > 10) talkTap = null; // 動いた指はタップではない
      }
    }, { passive: false });
    const endTouch = e => {
      G.audio.ensure(); // iOSは指を離した瞬間でないと音を始められないことがある
      for (const t of e.changedTouches) {
        if (talkTap && t.identifier === talkTap.id) {
          const tap = talkTap; talkTap = null;
          // 左側では短いタップだけ(親指を置いただけで話しかけない)
          const quick = !tap.stick || performance.now() - tap.t < 300;
          if (e.type !== 'touchcancel' && quick) {
            const who = G.game.talkTarget(tap.x, tap.y);
            if (who) G.game.interactWith(who);
          }
        }
        if (stick && t.identifier === stick.id) { stick = null; continue; }
        // このタッチがどのボタンだったかを厳密に判定して、そのボタンだけ解放
        let handled = false;
        for (const b of touchButtons) {
          if (b.heldId === t.identifier) { release(b.action); b.heldId = undefined; handled = true; break; }
        }
        if (handled) continue;
        if (tapAttackIds.has(t.identifier)) {
          tapAttackIds.delete(t.identifier);
          if (tapAttackIds.size === 0) release('attack'); // 全ての素タップが離れて初めて解放
        }
      }
      if (e.touches && !e.touches.length) releaseTouches(); // 全部の指が離れたら、取りこぼしも含めて解放
    };
    canvas.addEventListener('touchend', endTouch);
    canvas.addEventListener('touchcancel', endTouch);
  };

  const axis = () => {
    let x = 0, y = 0;
    if (held.left) x -= 1; if (held.right) x += 1;
    if (held.up) y -= 1; if (held.down) y += 1;
    if (stick) {
      const dx = stick.x - stick.ox, dy = stick.y - stick.oy;
      const d = Math.hypot(dx, dy);
      if (d > 8) { x = dx / Math.max(d, 40) * Math.min(d / 40, 1); y = dy / Math.max(d, 40) * Math.min(d / 40, 1); }
    }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    return { x, y };
  };

  const pressed = a => { const has = pressedNow.has(a); if (has) pressedNow.delete(a); return has; };
  const heldQ = a => !!held[a];
  // ヒットストップで止まっている間に押されたボタンは、動き出すまで取っておく
  const endFrame = () => { if (!(G.game.mode === 'play' && G.fx.freeze)) pressedNow.clear(); };

  return {
    init, layout, releaseAll, safe: safeInsets, axis, pressed, held: heldQ, endFrame, mouse,
    get touchMode() { return touchMode; }, get stick() { return stick; },
    get touchButtons() { return touchButtons; }, get insets() { return insets; },
  };
})();
