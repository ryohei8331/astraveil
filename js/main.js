'use strict';
// メイン: ブート・状態機械・固定タイムステップループ・描画合成
G.VERSION = '3.0.0';

// 恒久設定(セーブとは別枠)
G.settings = (() => {
  let s = { render3d: true, showGuide: true, bloom: true, shadows: true, quality: 'auto', maxDpr: 1.25, sound: true };
  try { Object.assign(s, JSON.parse(localStorage.getItem('astraveil_settings') || '{}')); } catch (e) { }
  s.save = () => {
    try {
      localStorage.setItem('astraveil_settings', JSON.stringify({
        render3d: s.render3d, showGuide: s.showGuide, bloom: s.bloom, shadows: s.shadows,
        quality: s.quality, maxDpr: s.maxDpr, sound: s.sound,
      }));
    } catch (e) { }
  };
  // 品質プリセット(手動選択で auto を上書き)
  s.applyPreset = q => {
    if (q === 'low') { s.bloom = false; s.shadows = false; s.maxDpr = 1; }
    else if (q === 'medium') { s.bloom = false; s.shadows = true; s.maxDpr = 1.25; }
    else if (q === 'high') { s.bloom = true; s.shadows = true; s.maxDpr = 1.5; }
    s.quality = q; s.save();
    if (G.R3D) G.R3D.invalidate();
  };
  G.audio.setEnabled(s.sound !== false); // 前回の消音を引き継ぐ
  return s;
})();

G.game = {
  modeStack: ['title'],
  timeScale: 1,
  vw: 0, vh: 0,
  respawnPoint: { zone: 'alba_town', tx: 12, ty: 12 },
  deathCause: null, deathMsg: null,
  fade: 0, fadeDir: 0, pendingZone: null,
  autosaveT: 0,

  // 例外の記録: 1フレームの失敗でゲーム全体を止めず、同じ内容は一度だけログに出す
  errorCount: 0, errorSeen: new Set(),
  reportError(e) {
    this.errorCount++;
    const key = String((e && e.message) || e);
    if (this.errorSeen.has(key)) return;
    this.errorSeen.add(key);
    console.error(e);
  },

  // シミュレーション時刻ベースの遅延実行(実時間setTimeoutはレースの温床なので使わない)
  timers: [],
  defer(sec, fn) { this.timers.push({ t: sec, fn }); },
  tickTimers(dt) {
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const tm = this.timers[i];
      tm.t -= dt;
      if (tm.t <= 0) { this.timers.splice(i, 1); try { tm.fn(); } catch (e) { this.reportError(e); } }
    }
  },

  get mode() { return this.modeStack[this.modeStack.length - 1]; },
  pushMode(m) { this.modeStack.push(m); },
  // m指定時は「そのモード」だけを取り除く(ダイアログ中に世界変化が積まれる等、
  // 入れ子順が入れ替わってもスタックが壊れないように)
  popMode(m) {
    if (this.modeStack.length <= 1) return;
    if (m) {
      const i = this.modeStack.lastIndexOf(m);
      if (i > 0) this.modeStack.splice(i, 1);
    } else this.modeStack.pop();
  },

  // ---- 自動保存 ----
  playing() { return !!G.player && !G.player.dead && this.modeStack[0] === 'play' && !!G.world.zoneId; },
  autosave() { this.autosaveT = 0; return this.playing() && G.save.save('auto'); },
  // 地面に残った戦利品を手元へ(地面の物は保存されないので、保存の前に拾い切る)
  collectDrops() {
    const got = {};
    if (!G.player || this.modeStack[0] !== 'play') return got; // 相討ちで倒れていても報酬は渡す
    for (const e of G.world.entities) {
      if (e.kind !== 'pickup' || e.dead) continue;
      e.dead = true; got[e.item] = (got[e.item] || 0) + e.qty;
    }
    for (const id in got) {
      if (id === 'stella') G.player.stella += got[id];
      else G.Items.give(id, got[id]);
    }
    return got;
  },
  // 強敵の報酬: その場で受け取る。何を得たかは演出が閉じてから知らせる(deferはプレイ中だけ進む)
  claimLoot() {
    const list = Object.entries(this.collectDrops()).map(([id, n]) => id === 'stella' ? `${G.U.fmt(n)}ステラ`
      : `${G.DATA.items[id].icon || ''}${G.DATA.items[id].name}${n > 1 ? ` ×${n}` : ''}`);
    if (list.length) this.defer(0.3, () => { G.ui.toast(`戦利品: ${list.join('、')}`); G.ui.chat(`[SYSTEM] 戦利品: ${list.join('、')}`); });
  },

  newGame(name) {
    // 新キャラは専用スロットに保存(既存キャラを上書きしない)
    if (G.save.newCharKey) G.save.newCharKey();
    // 新キャラ用の初期化(Social/Quests/Timeを白紙に)
    if (G.Social && G.Social.reset) G.Social.reset();
    if (G.quests && G.quests.reset) G.quests.reset();
    if (G.time && G.time.reset) G.time.reset();
    if (G.Pet && G.Pet.reset) G.Pet.reset();
    if (G.SkillForge) G.SkillForge.reset();
    const p = G.Player.create(name);
    G.Items.give('bread', 3);
    G.Items.give('potion_s', 2);
    p.inventory = { bread: 3, potion_s: 2 }; // giveのトースト整理後に確定
    this.respawnPoint = { zone: 'alba_town', tx: 12, ty: 14 };
    this.modeStack = ['play'];
    this.timeScale = 1;
    G.world.load('alba_town', 12, 14);
    G.ui.tutorStart();
    G.ui.chat(`[SYSTEM] ようこそ「ヴェイルノート」へ。開拓者 ${p.name} の記録を開始します`);
    this.defer(0.6, () => {
      G.dialog.open('？？？', [
        `${p.name}、聞こえるか。ここが「アストラヴェイル」——星鋼紀が崩壊して千年後の世界だ。`,
        'まずは広場のギルド受付ミレイユに話を聞くといい。それと、掲示板は読んでおけ。攻略情報から都市伝説まで何でも書いてある。',
        '……ああ、そうだ。このゲーム、攻略サイトに載っていないことが本当に多い。「妙なこと」を試した奴だけが辿り着ける場所がある、とだけ言っておく。',
      ], () => G.quests.start('q_first_steps'));
    });
  },

  changeZone(to, tx, ty) {
    if (this.pendingZone) return;
    this.pendingZone = { to, tx, ty };
    this.fadeDir = 1;
    G.audio.sfx('step');
  },

  onPlayerDeath(cause) {
    const p = G.player;
    p.dead = true; p.deaths++;
    if (G.Social) G.Social.addFame(-2);
    this.deathCause = cause;
    this.deathMsg = G.DATA.flavor ? G.U.choice(G.DATA.flavor.deathMessages) : null;
    G.audio.sfx('die');
    G.fx.shake(9);
    G.ui.chat(`[SYSTEM] ${p.name} が ${cause} に倒されました`);
    this.pushMode('dead');
  },

  respawn() {
    const p = G.player;
    const penalty = Math.floor(p.stella * 0.1);
    p.stella -= penalty;
    if (penalty > 0) G.ui.toast(`デスペナルティ: -${G.U.fmt(penalty)} ステラ`);
    p.dead = false;
    p.hp = Math.round(p.hpMax * 0.6); p.mp = p.mpMax; p.stm = p.stmMax;
    p.statusEf = {}; p.buffs = []; this.timeScale = 1;
    this.popMode();
    const r = this.respawnPoint;
    G.world.load(r.zone, r.tx, r.ty);
    G.save.save('auto');
  },

  interactWith(e) {
    if (G.ui.tutorNote && e.kind === 'npc') G.ui.tutorNote('talk');
    e.interact(G.player);
  },
  // 指の下にいる話し相手。頭上に印が出ていて手の届く相手だけ、敵が近くにいないときだけ
  talkTarget(sx, sy) {
    if (this.mode !== 'play' || !G.player || G.player.dead) return null;
    if (G.world.near(G.player.x, G.player.y, 130, e => e.kind === 'enemy').length) return null;
    return G.ui.promptAt(sx, sy);
  },

  // 世界内クリック: カーソル直下のNPC/宝箱/看板をそのまま調べる(直感操作)
  clickWorld(sx, sy) {
    if (this.mode !== 'play' || !G.player || G.player.dead) return false;
    const marked = this.talkTarget(sx, sy); // 頭や名前をクリックしても届くように
    if (marked) { this.interactWith(marked); return true; }
    let wx, wy;
    if (G.R3D && G.R3D.active()) {
      const mw = G.R3D.mouseWorld();
      if (!mw) return false;
      wx = mw.x; wy = mw.y;
    } else { wx = G.cam.x + sx; wy = G.cam.y + sy; }
    const cands = G.world.interactables(wx, wy, 36);
    if (!cands.length) return false;
    cands.sort((a, b) => G.U.dist(wx, wy, a.x, a.y) - G.U.dist(wx, wy, b.x, b.y));
    const e = cands[0];
    const p = G.player;
    if (G.U.dist(p.x, p.y, e.x, e.y) > 90) {
      G.ui.toast('少し遠い——近づいてからもう一度');
      return true; // 攻撃の暴発は防ぐ
    }
    this.interactWith(e);
    return true;
  },

  trySOS() {
    const p = G.player;
    if (p.hp / p.hpMax >= 0.2) { G.ui.toast('SOSはHP20%以下の窮地でのみ発信できる'); return; }
    if (!p.friends.length) { G.ui.toast('フレンドがいない…街で仲間を作っておくべきだった'); return; }
    if (p.sosCd > 0) { G.ui.toast(`SOSは再発信まであと${Math.ceil(p.sosCd)}秒`); return; }
    p.sosCd = G.Social && G.Social.clan === '聖環騎士団' ? 90 : 180; // 聖環: 祈りは届く
    G.quests.fire('sos', {});
    G.audio.sfx('sos');
    G.ui.banner('SOS発信——フレンドに正確な座標が共有された');
    const n = Math.min(2, p.friends.length);
    const picks = [...p.friends].sort(() => Math.random() - 0.5).slice(0, n);
    picks.forEach((f, i) => {
      this.defer(0.8 + i * 0.7, () => {
        if (G.game.mode !== 'play') return;
        const ally = G.NPC.createAlly(f);
        G.world.add(ally);
        G.fx.burst(ally.x, ally.y, '#8fd0ff', 16, 130);
        G.audio.sfx('warp');
        G.ui.chat(`${f.name}: ${f.greeting}`);
      });
    });
  },
};

// ---- ブート ----
(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let dpr = 1, sizeKey = '';

  const resize = () => {
    const cap = (G.settings && G.settings.maxDpr) || 1.25;
    dpr = Math.min(window.devicePixelRatio || 1, cap);
    // iOS: visualViewport の方がアドレスバー伸縮まで正確
    const vv = window.visualViewport;
    G.game.vw = Math.floor(vv ? vv.width : window.innerWidth);
    G.game.vh = Math.floor(vv ? vv.height : window.innerHeight);
    G.input.layout(G.game.vw, G.game.vh); // セーフエリアだけ変わることもあるので毎回
    const key = `${G.game.vw}x${G.game.vh}@${dpr}`;
    if (key === sizeKey) return; // 大きさが同じならキャンバスを作り直さない(代入だけで画面が消える)
    sizeKey = key;
    canvas.width = G.game.vw * dpr; canvas.height = G.game.vh * dpr;
    canvas.style.width = G.game.vw + 'px'; canvas.style.height = G.game.vh + 'px';
  };
  G.game.reresize = resize;
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', resize);
    window.visualViewport.addEventListener('scroll', resize);
  }
  // iOSアドレスバーの遅延伸縮に追従(初回2秒間、200ms毎に再測定)
  { let n = 0; const iv = setInterval(() => { resize(); if (++n > 10) clearInterval(iv); }, 200); }
  resize();
  G.input.init(canvas);
  if (G.R3D) G.R3D.init(); // WebGL不可なら自動で2D続行
  G.save.rescue();

  // iOSは裏に回ったページを予告なく捨てる。画面が隠れる瞬間に必ず保存する
  const onHide = () => { G.input.releaseAll(); G.game.collectDrops(); G.game.autosave(); };
  if (document.addEventListener) document.addEventListener('visibilitychange', () => { if (document.hidden) onHide(); else G.audio.resume(); });
  window.addEventListener('pagehide', onHide);

  const STEP = 1 / 60;
  let last = performance.now(), acc = 0, prevMode = '';

  const update = dt => {
    const g = G.game;
    G.ui.update(dt);
    if (G.cutin) G.cutin.update(dt);
    G.fx.update(dt); // freezeタイマー自体もここで進むため常に呼ぶ

    // フェード遷移
    if (g.fadeDir === 1) {
      g.fade = Math.min(1, g.fade + dt * 3.2);
      if (g.fade >= 1 && g.pendingZone) {
        const pz = g.pendingZone; g.pendingZone = null;
        G.world.load(pz.to, pz.tx, pz.ty);
        if (G.world.zone.town) g.respawnPoint = { zone: G.world.zoneId, tx: pz.tx, ty: pz.ty };
        G.save.save('auto');
        g.fadeDir = -1;
      }
    } else if (g.fadeDir === -1) {
      g.fade = Math.max(0, g.fade - dt * 2.6);
      if (g.fade <= 0) g.fadeDir = 0;
    }

    // 自動保存: メニューや演出を開いたままでも進める。店とメニューは閉じた直後にも保存
    if (g.playing()) {
      g.autosaveT += dt;
      if (g.autosaveT > 25 || (g.mode === 'play' && ['menu', 'shop'].includes(prevMode))) g.autosave();
    }
    prevMode = g.mode;

    // メニュー系はEsc/Mでも閉じる・死亡画面はキーで復帰(操作感)
    if (['menu', 'shop', 'board'].includes(g.mode) && G.input.pressed('menu')) { G.menus.close(); return; }
    if (g.mode === 'dead' && (G.input.pressed('interact') || G.input.pressed('attack'))) { g.respawn(); return; }
    if (g.mode === 'worldchange' && ['interact', 'attack', 'menu'].some(a => G.input.pressed(a))) { G.ui.handleTap(0, 0); return; }
    if (g.mode === 'dialog') { G.dialog.update(dt); return; }
    if (g.mode !== 'play' || G.fx.freeze) return;

    // 3D初期化失敗を黙って握りつぶさない(2Dに落ちたら必ず知らせる)
    if (!g._r3dWarned && G.settings.render3d && G.R3D && !G.R3D.ok && !G.R3D.reviving) { // 復帰待ちの間は知らせない
      g._r3dWarned = true;
      G.ui.toast('HD-3D描画の初期化に失敗したため2D表示で継続します(報告歓迎)');
      G.ui.chat('[SYSTEM] 描画: 2Dフォールバック中');
    }
    const wdt = dt * g.timeScale;
    g.tickTimers(wdt);
    G.time.update(wdt);
    G.world.update(wdt);
    G.fx.ambientUpdate(wdt); // 環境パーティクル(蛍・花びら・泡…)
    if (G.weather) G.weather.update(wdt);
    if (G.player && !G.player.dead) G.player.update(wdt);
    if (G.input.pressed('menu')) G.menus.open();

    // カメラ追従
    if (G.player) {
      const tx = G.player.x - g.vw / 2, ty = G.player.y - g.vh / 2;
      G.cam.x += (tx - G.cam.x) * Math.min(1, dt * 7);
      G.cam.y += (ty - G.cam.y) * Math.min(1, dt * 7);
      const maxX = G.world.pxW - g.vw, maxY = G.world.pxH - g.vh;
      G.cam.x = maxX < 0 ? maxX / 2 : G.U.clamp(G.cam.x, 0, maxX);
      G.cam.y = maxY < 0 ? maxY / 2 : G.U.clamp(G.cam.y, 0, maxY);
    }
  };

  const render = () => {
    const g = G.game, w = g.vw, h = g.vh;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    G.ui.beginClicks();

    if (g.mode === 'title' || (g.modeStack[0] === 'title' && ['board', 'menu', 'dialog'].includes(g.mode))) {
      if (G.R3D) G.R3D.hide();
      ctx.fillStyle = '#05060a'; ctx.fillRect(0, 0, w, h);
      G.title.draw(ctx, w, h);
    } else if (G.player && G.world.zone) {
      if (G.R3D && G.R3D.active()) {
        // 3D: 地形はWebGL、キャラ/FX/UIは透明な2Dキャンバスに重ね描き
        ctx.clearRect(0, 0, w, h);
        G.R3D.draw(ctx, w, h, dpr);
      } else {
        if (G.R3D) G.R3D.hide();
        ctx.fillStyle = '#05060a'; ctx.fillRect(0, 0, w, h);
        const shake = G.fx.shakeOffset;
        const cam = { x: G.cam.x + shake.x, y: G.cam.y + shake.y };
        G.world.draw(ctx, cam, w, h);
        G.fx.draw(ctx, cam);
        // 昼夜・ダンジョンの闇(2Dモードのみ。3Dはフォグと空色で表現)
        const zone = G.world.zone;
        const dark = zone.dark ? 0.72 : (zone.indoor ? 0 : G.time.darkness());
        if (dark > 0.01) {
          const px = G.player.x - cam.x, py = G.player.y - cam.y;
          const moon = G.time.isFullMoon() && !zone.dark ? '20,24,52' : '8,10,22', r = zone.dark ? 220 : 420;
          ctx.save(); ctx.translate(px, py); ctx.globalAlpha = dark;
          ctx.fillStyle = G.Sprite.memoGrad('dark' + moon + r, () => {
            const grad = ctx.createRadialGradient(0, 0, 60, 0, 0, r);
            grad.addColorStop(0, `rgba(${moon},0)`); grad.addColorStop(1, `rgba(${moon},1)`);
            return grad;
          });
          ctx.fillRect(-px, -py, w, h); ctx.restore();
        }
      }
      if (G.weather) G.weather.draw(ctx, w, h); // 天候(HUDの下)
      G.ui.draw(ctx, w, h);
    } else {
      ctx.fillStyle = '#05060a'; ctx.fillRect(0, 0, w, h);
    }

    // モードオーバーレイ
    switch (g.mode) {
      case 'menu': G.menus.draw(ctx, w, h); break;
      case 'shop': G.menus.drawShop(ctx, w, h); break;
      case 'board': G.menus.drawBoard(ctx, w, h); break;
      case 'dialog': G.dialog.draw(ctx, w, h); break;
      case 'dead': G.title.drawDead(ctx, w, h); break;
      case 'worldchange': G.ui.drawWorldChange(ctx, w, h); break;
    }

    // ボス登場カットイン(最前面)
    if (G.cutin && G.cutin.active) G.cutin.draw(ctx, w, h);

    // フェード
    if (g.fade > 0) { ctx.fillStyle = `rgba(4,6,10,${g.fade})`; ctx.fillRect(0, 0, w, h); }
  };

  // 自動品質デグレード: 平均フレームが重い→段階的に機能を落とす
  let ftAvg = 16.7, degStage = 0, degCooldown = 3;
  const loop = now => {
    requestAnimationFrame(loop); // 先に次のフレームを予約する(途中で何が起きてもループは続く)
    const raw = (now - last) / 1000;
    acc += Math.min(0.25, raw); last = now;
    ftAvg = ftAvg * 0.92 + raw * 1000 * 0.08;
    while (acc >= STEP) {
      acc -= STEP;
      try { update(STEP); } catch (e) { G.game.reportError(e); }
      G.input.endFrame();
    }
    try { render(); } catch (e) {
      G.game.reportError(e);
      // 途中で止まった描画の状態(透明度・合成方法)を次のフレームに残さない
      for (let i = 0; i < 16; i++) ctx.restore();
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.textAlign = 'left';
    }
    // auto品質: 平均FPS<28で1段階ずつ落とす(3秒クールダウン)
    if (G.settings.quality === 'auto' && G.R3D && G.R3D.ok && G.game.mode === 'play') {
      degCooldown -= raw;
      if (ftAvg > 36 && degCooldown <= 0 && degStage < 3) {
        degStage++; degCooldown = 3;
        if (degStage === 1) { G.settings.bloom = false; G.ui && G.ui.toast('ブルーム自動OFF(軽量化)'); }
        else if (degStage === 2) { G.settings.maxDpr = 1.0; G.game.reresize && G.game.reresize(); G.ui && G.ui.toast('描画解像度を下げました'); }
        else if (degStage === 3) { G.settings.shadows = false; G.ui && G.ui.toast('影を自動OFF(最軽量)'); }
        G.settings.save(); if (G.R3D) G.R3D.invalidate();
      }
    }
  };
  G.game.fpsInfo = () => ({ avgMs: ftAvg, fps: 1000 / ftAvg, deg: degStage });
  requestAnimationFrame(loop);
})();
