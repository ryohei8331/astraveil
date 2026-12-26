'use strict';
// NPC・プロップ(看板/宝箱/発掘/掲示板)・偽プレイヤー・救援フレンド
G.NPC = (() => {

  // 名札は人物の後にまとめて描く(G.Labels)。priは重なった時に残す優先度
  const nameplate = (ctx, px, py, text, color = '#fff', opt = {}) => G.Labels.add(ctx, px, py, { text, color, pri: 50, ...opt });

  const drawHuman = (ctx, px, py, opt = {}) => {
    G.Sprite.humanoid(ctx, {
      x: px, y: py + 8,
      t: opt.t !== undefined ? opt.t : (Date.now() / 1000) % 3600,
      moving: !!opt.moving,
      facing: opt.facing !== undefined ? opt.facing : Math.PI / 2, // 既定は正面(南向き)
      body: opt.body || '#7a5c3a', skin: opt.skin, hair: opt.hair,
      hairStyle: opt.hairStyle || 0,
      weapon: opt.weapon || 'none',
      cape: opt.cape || null,
    });
  };
  const hairOf = id => { // idから決定的に髪型を選ぶ
    let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return Math.abs(h) % 4;
  };

  // ---- 一般NPC ----
  const create = n => {
    const def = G.DATA.npcs[n.id];
    if (!def) { console.error('npc not found:', n.id); return null; }
    return {
      kind: 'npc', id: n.id, def, x: n.x * G.TILE + 16, y: n.y * G.TILE + 16, r: 10,
      dead: false, t: G.U.rnd(10), home: null,
      update(dt) {
        this.t += dt;
        if (def.wander && G.U.chance(0.004)) {
          const a = G.U.rnd(Math.PI * 2);
          G.world.moveEntity(this, Math.cos(a) * 12, Math.sin(a) * 12);
        }
      },
      canInteract: () => !def.visibleCond || !!G.quests.conds[def.visibleCond](),
      interact(p) {
        if (!this.canInteract()) return;
        G.audio.sfx('ui');
        // 好感度: 挨拶や呪印への反応(会話の前に一言)
        if (G.Social) {
          const st = G.DATA.socialText;
          const t = G.Social.tier(this.id);
          if (st && p.curse.level > 0 && G.U.chance(0.3)) {
            G.ui.toast(`${def.name}「${G.U.choice(st.cursedReactions)}」`);
          } else if (st && t >= 1 && G.U.chance(0.35)) {
            const g = G.U.choice(st.greetings['t' + t]).replace(/\{player\}/g, p.name);
            G.ui.toast(`${def.name}「${g}」`);
          }
          G.Social.onTalk(this.id);
        }
        if (def.onTalk) def.onTalk(this, p);
        else if (def.lines) G.dialog.open(def.name, typeof def.lines === 'function' ? def.lines(p) : def.lines);
        // 依頼の達成や報酬は、話を聞き終えてから(最初の一言の前に「達成」が出ないように)
        const told = () => {
          const n = G.quests.steps;
          G.quests.fire('talk', { id: this.id });
          // いまの話で依頼が進み、同じ人にまだ用事があれば、続けて話す(もう一度話しかけさせない)
          if (G.quests.steps !== n && def.more && def.more()) G.game.defer(0.35, () => { if (G.game.mode === 'play' && !p.dead && def.more()) def.onTalk(this, p); });
        };
        if (G.game.mode === 'dialog') G.dialog.after(told); else told();
      },
      draw(ctx, cam) {
        if (def.visibleCond && !G.quests.conds[def.visibleCond]()) return;
        const px = this.x - cam.x, py = this.y - cam.y;
        drawHuman(ctx, px, py, { ...(def.look || {}), t: this.t, hairStyle: hairOf(this.id) });
        const hearts = G.Social ? G.Social.tier(this.id) : 0;
        // クエストマーカー(通常クエストのみ。EXは絶対に出さない/仕様)
        const quest = !!(def.questMark && def.questMark());
        nameplate(ctx, px, py - 35, def.name, def.nameColor || G.Theme.C.ivory, { icon: G.Theme.glyphOf(def.emblem), hearts, ...(quest ? { size: 13, pri: 90 } : { size: 12, pri: 80 }) });
        if (quest) G.Labels.add(ctx, px, py - 45, { quest: true, pri: 100 });
      },
    };
  };

  // 置物の部品: 影・縁取りのある木・きらめき
  const propShadow = (ctx, x, y, rx, ry) => { ctx.fillStyle = 'rgba(10,8,16,.32)'; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.fill(); };
  const wood = (ctx, x, y, w, h, col) => {
    ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x, y, w, h, 1.6); ctx.fill();
    ctx.fillStyle = 'rgba(255,240,210,.25)'; ctx.fillRect(x + 0.8, y + 0.8, w - 1.6, Math.min(2, h * 0.18));
    ctx.fillStyle = 'rgba(30,14,6,.24)'; ctx.fillRect(x + 0.8, y + h - Math.min(3, h * 0.25), w - 1.6, Math.min(2.4, h * 0.2));
    ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(24,14,10,.72)'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 1.6); ctx.stroke();
  };
  const sparkle = (ctx, x, y, t) => {
    const k = Math.max(0, Math.sin(t * 2.6)), r = 5 * k; if (r < 0.4) return;
    ctx.fillStyle = 'rgba(255,246,196,.95)'; ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * 0.785, q = i % 2 ? r * 0.25 : r; ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q, y + Math.sin(a) * q); }
    ctx.closePath(); ctx.fill();
  };

  // ---- プロップ ----
  const createProp = p => {
    const base = {
      kind: 'prop', type: p.type, x: p.x * G.TILE + 16, y: p.y * G.TILE + 16, r: 12, dead: false, t: 0,
      update(dt) { this.t += dt; },
    };
    if (p.type === 'sign') return { ...base, canInteract: p.when, interact() { G.audio.sfx('ui'); if (p.use) { p.use(); return; } const t = typeof p.text === 'function' ? p.text() : p.text; G.dialog.open('立て看板', Array.isArray(t) ? t : [t]); },
      draw(ctx, cam) {
        const px = this.x - cam.x, py = this.y - cam.y;
        propShadow(ctx, px, py + 5, 10, 3.6);
        wood(ctx, px - 2.4, py - 12, 4.8, 17, '#6b4c30');
        wood(ctx, px - 14, py - 27, 28, 16, '#a87c4c');
        ctx.fillStyle = 'rgba(60,34,14,.62)'; ctx.fillRect(px - 10, py - 23, 20, 1.8); ctx.fillRect(px - 10, py - 19.4, 15, 1.8); ctx.fillRect(px - 10, py - 15.8, 18, 1.8);
        ctx.fillStyle = '#e8d8a8'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(px + s * 11.6, py - 24.4, 0.9, 0, 7); ctx.fill(); }
      } };
    if (p.type === 'chest') return { ...base,
      opened: () => !!G.quests.flags[p.flagId],
      canInteract: () => !G.quests.flags[p.flagId], // 空の箱には印を出さない
      interact() {
        if (this.opened()) { G.ui.toast('空っぽだ'); return; }
        G.quests.flags[p.flagId] = true;
        G.audio.sfx('open');
        for (const [id, qty] of p.items) G.Items.give(id, qty);
        if (p.stella) { G.player.stella += p.stella; G.fx.float(this.x, this.y - 20, `+${G.U.fmt(p.stella)} st`, { color: '#ffd75e' }); }
      },
      draw(ctx, cam) {
        const px = this.x - cam.x, py = this.y - cam.y;
        const open = this.opened();
        propShadow(ctx, px, py + 6, 16, 5);
        const ol = 'rgba(24,14,10,.75)', gold = open ? '#9a8a5c' : '#f0c040';
        if (open) { // 開いた蓋を奥に立てる
          ctx.fillStyle = '#5c3a20'; ctx.beginPath(); ctx.roundRect(px - 13, py - 20, 26, 12, [6, 6, 1, 1]); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = ol; ctx.stroke();
          ctx.fillStyle = '#1c120c'; ctx.fillRect(px - 11, py - 10, 22, 5);
        }
        wood(ctx, px - 13, py - 7, 26, 13, '#a0683a');
        if (!open) { // 丸い蓋
          ctx.fillStyle = G.Sprite.memoGrad('chestlid', () => { const g = ctx.createLinearGradient(0, -18, 0, -6); g.addColorStop(0, '#d0905a'); g.addColorStop(1, '#8a5630'); return g; });
          ctx.save(); ctx.translate(px, py); ctx.beginPath(); ctx.roundRect(-14, -18, 28, 12, [8, 8, 2, 2]); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = ol; ctx.stroke(); ctx.restore();
        }
        ctx.fillStyle = gold; const ty = open ? -7 : -18, bh = open ? 13 : 24;
        for (const s of [-1, 1]) ctx.fillRect(px + s * 9 - 1.5, py + ty + 1, 3, bh - 1.6);
        ctx.beginPath(); ctx.roundRect(px - 3.4, py - 9, 6.8, 8, 1.6); ctx.fill(); ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = '#3a2410'; ctx.beginPath(); ctx.arc(px, py - 5.6, 1.3, 0, 7); ctx.fill();
        if (!open) sparkle(ctx, px + 9, py - 20, this.t);
      } };
    if (p.type === 'dig') return { ...base,
      cond: p.cond,
      canInteract: () => !G.quests.flags[p.flagId] && (!p.cond || !!G.quests.conds[p.cond]()), // 掘り返した跡には印を出さない
      interact() {
        if (!this.canInteract()) return;
        if (!G.Items.count('shovel')) { G.ui.toast('スコップが要る…アルバの街「雑貨屋バルド」で800ステラで買える'); return; }
        G.audio.sfx('dig'); G.fx.burst(this.x, this.y, '#8a6a45', 14, 90); G.fx.shake(2);
        if (G.Growth) G.Growth.note('digs');
        G.quests.flags[p.flagId] = true;
        G.Items.give(p.item, 1);
        G.quests.fire('dig', { id: p.flagId, item: p.item });
      },
      draw(ctx, cam) {
        if (this.cond && !G.quests.conds[this.cond]()) return;
        const px = this.x - cam.x, py = this.y - cam.y;
        if (G.quests.flags[p.flagId]) {
          ctx.fillStyle = 'rgba(60,45,30,.7)'; ctx.beginPath(); ctx.ellipse(px, py, 12, 6, 0, 0, 7); ctx.fill();
          return;
        }
        // 掘れそうな土(明るくハイライト+ゆらぎ)
        const glow = 0.5 + 0.5 * Math.sin(this.t * 3);
        ctx.fillStyle = `rgba(255,215,120,${0.15 + glow * 0.25})`;
        ctx.beginPath(); ctx.ellipse(px, py, 16, 8, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#7a6547';
        ctx.beginPath(); ctx.ellipse(px, py, 11, 5.5, 0, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.15)';
        ctx.beginPath(); ctx.ellipse(px - 2, py - 1.5, 5, 2.5, 0, 0, 7); ctx.fill();
        // 案内(スコップの有無で文言変化)
        const has = G.Items.count('shovel') > 0;
        G.Labels.add(ctx, px, py - 14, { text: has ? '光る土' : 'スコップが要る', icon: 'shovel', color: has ? '#ffd75e' : '#d8c8a8', pri: 70 });
      } };
    if (p.type === 'board') return { ...base, r: 14,
      interact() { G.audio.sfx('open'); G.menus.openBoard(); },
      draw(ctx, cam) {
        const px = this.x - cam.x, py = this.y - cam.y;
        propShadow(ctx, px, py + 4, 20, 5);
        wood(ctx, px - 17, py - 30, 4, 35, '#6b4c30'); wood(ctx, px + 13, py - 30, 4, 35, '#6b4c30');
        wood(ctx, px - 19, py - 32, 38, 24, '#b08656');
        for (const [x, y, w, h, c, r] of [[-15, -28, 11, 9, '#f6eeda', -0.05], [-1.5, -29, 9, 7, '#efe0b8', 0.06], [9.5, -28, 6, 10, '#f6eeda', 0.02], [-13, -17.5, 9, 7, '#e8c8b0', 0.05], [0, -20, 8, 9, '#f6eeda', -0.04]]) {
          ctx.save(); ctx.translate(px + x + w / 2, py + y + h / 2); ctx.rotate(r);
          ctx.fillStyle = 'rgba(40,20,8,.35)'; ctx.fillRect(-w / 2 + 0.8, -h / 2 + 1, w, h); ctx.fillStyle = c; ctx.fillRect(-w / 2, -h / 2, w, h);
          ctx.fillStyle = 'rgba(70,50,30,.5)'; for (let k = 2.4; k < h - 1; k += 2) ctx.fillRect(-w / 2 + 1.2, -h / 2 + k, w - 2.6, 0.8);
          ctx.fillStyle = '#d04a3a'; ctx.beginPath(); ctx.arc(0, -h / 2 + 0.8, 1, 0, 7); ctx.fill(); ctx.restore();
        }
        ctx.fillStyle = '#8a4a34'; ctx.beginPath(); ctx.moveTo(px - 22, py - 31); ctx.lineTo(px - 18, py - 38); ctx.lineTo(px + 18, py - 38); ctx.lineTo(px + 22, py - 31); ctx.closePath(); ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(24,14,10,.7)'; ctx.stroke();
        nameplate(ctx, px, py - 43, '掲示板', '#ffe9a8', { pri: 72 });
      } };
    if (p.type === 'rest') return { ...base, r: 16, restCd: 0,
      update(dt) { this.t += dt; if (this.restCd > 0) this.restCd -= dt; },
      interact() {
        const pl = G.player;
        if (this.restCd > 0) { G.ui.toast(`まだ疲れが取れない…(${Math.ceil(this.restCd)}秒後)`); return; }
        if (G.world.bossActive) { G.ui.toast('戦闘中は休憩できない'); return; }
        pl.hp = pl.hpMax; pl.mp = pl.mpMax; pl.stm = pl.stmMax;
        pl.statusEf = {};
        this.restCd = 20;
        G.audio.sfx('heal');
        G.fx.ring(pl.x, pl.y, '#7ee0a3', 60, 0.6);
        G.ui.toast('焚き火で休んだ。傷も疲れも、すっかり取れた');
      },
      drawGlow(ctx, cam) { // 炎(夜の色を重ねた後にも描く)
        const px = this.x - cam.x, py = this.y - cam.y;
        const flame = (k, w, h, col) => {
          const sw = Math.sin(this.t * 9 + k) * w * 0.28, hh = h * (0.88 + 0.12 * Math.sin(this.t * 13 + k * 2));
          ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(px - w, py - 2);
          ctx.quadraticCurveTo(px - w * 1.15, py - hh * 0.5, px + sw, py - hh); ctx.quadraticCurveTo(px + w * 1.15, py - hh * 0.5, px + w, py - 2);
          ctx.quadraticCurveTo(px, py + 3, px - w, py - 2); ctx.fill();
        };
        flame(0, 8.5, 27, '#f0641e'); flame(1.4, 6, 20, '#ffab2e'); flame(2.6, 3.2, 12, '#fff0a0');
      },
      draw(ctx, cam) {
        const px = this.x - cam.x, py = this.y - cam.y;
        // 焚き火: 石の輪+組んだ薪+揺れる炎
        propShadow(ctx, px, py + 2, 18, 8);
        const stoneAt = a => G.Sprite.ball(ctx, px + Math.cos(a) * 13, py + Math.sin(a) * 6.5, 4.2, 3.4, '#8a8078');
        for (let a = 3.5; a < 6.2; a += 0.66) stoneAt(a);
        ctx.lineCap = 'round';
        for (const [x0, y0, x1, y1] of [[-10, 3, 6, -4], [10, 3, -6, -4], [-3, 5, 3, -5]]) {
          ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(24,14,10,.8)'; ctx.beginPath(); ctx.moveTo(px + x0, py + y0); ctx.lineTo(px + x1, py + y1); ctx.stroke();
          ctx.lineWidth = 3.2; ctx.strokeStyle = '#7a4c2c'; ctx.stroke();
        }
        this.drawGlow(ctx, cam);
        for (let a = 0.35; a < 3.1; a += 0.62) stoneAt(a);
        // 案内
        G.Labels.add(ctx, px, py - 32, { text: '焚き火で休む', icon: 'rest', color: '#9cf0bc', pri: 72 });
      } };
    if (p.type === 'portal') return { ...base, r: 18,
      locked: () => !!p.cond && !G.quests.conds[p.cond](),
      interact() {
        if (p.cond && !G.quests.conds[p.cond]()) { G.Guide.blocked(p); return; }
        G.audio.sfx('warp');
        G.game.changeZone(p.to, p.tx, p.ty);
      },
      drawGlow(ctx, cam) {
        if (p.cond && !G.quests.conds[p.cond]()) return;
        const px = this.x - cam.x, py = this.y - cam.y;
        for (let k = 0; k < 3; k++) { // 吸い込まれる渦
          const f = (this.t * 0.5 + k / 3) % 1, a0 = this.t * 2.4 + k * 2.1;
          ctx.strokeStyle = `rgba(214,255,246,${0.85 * f})`; ctx.lineWidth = 2.2;
          ctx.beginPath(); ctx.ellipse(px, py - 16, 13 * (1 - f) + 1, 21 * (1 - f) + 1, 0, a0, a0 + 3.6); ctx.stroke();
        }
      },
      draw(ctx, cam) {
        const px = this.x - cam.x, py = this.y - cam.y;
        const on = !p.cond || G.quests.conds[p.cond]();
        // 大きな渦巻き+光る柱で「ここが出口」を強調
        ctx.save();
        if (on) {
          // 発光の柱
          ctx.save(); ctx.translate(px, py - 20); ctx.globalAlpha = 0.55 + 0.25 * Math.sin(this.t * 3);
          ctx.fillStyle = G.Sprite.memoGrad('portal', () => { const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 44); g.addColorStop(0, 'rgba(148,236,216,1)'); g.addColorStop(0.4, 'rgba(110,220,220,.38)'); g.addColorStop(1, 'rgba(110,220,220,0)'); return g; });
          ctx.beginPath(); ctx.arc(0, 0, 44, 0, 7); ctx.fill(); ctx.restore();
        }
        // 渦本体
        ctx.strokeStyle = on ? `rgba(148,236,216,${0.75 + 0.25 * Math.sin(this.t * 3)})` : 'rgba(120,120,140,.5)';
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.ellipse(px, py - 16, 15, 24, 0, 0, 7); ctx.fillStyle = on ? 'rgba(20,70,90,.62)' : 'rgba(30,32,48,.55)'; ctx.fill(); ctx.stroke();
        if (on) this.drawGlow(ctx, cam);
        ctx.strokeStyle = on ? 'rgba(148,236,216,.5)' : 'rgba(120,120,140,.4)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(px, py + 8, 17, 5, 0, 0, 7); ctx.stroke();
        // ラベル: どこへ・入れるか
        ctx.restore();
        // 閉じた門の但し書きは、主と戦っている間は出さない
        if (on || !G.world.bossActive) G.Labels.add(ctx, px, py - 44, { text: G.Guide.gate(p).text, icon: on ? 'portal' : 'lock', color: on ? '#a8f4e2' : '#f0cfa0', size: 12, pri: 85, must: true });
      } };
    return null;
  };

  // ---- 偽プレイヤー(街の賑わい+フレンド候補) ----
  const createFake = (x, y) => {
    const fl = G.DATA.flavor;
    let friendDef = null;
    // まだフレンドでない候補を20%で混ぜる
    if (G.U.chance(0.2)) {
      const cands = fl.friendCandidates.filter(c => !G.player.friends.some(f => f.name === c.name));
      if (cands.length) friendDef = G.U.choice(cands);
    }
    const name = friendDef ? friendDef.name : G.U.choice(fl.playerNames);
    const clan = friendDef ? friendDef.clan : (G.U.chance(0.45) ? G.U.choice(Object.keys(fl.clanTags)) : null);
    const bodyCol = G.U.choice(['#3b6ea5', '#6e3ba5', '#a53b6e', '#3ba56e', '#a5773b', '#4a4a5a']);
    return {
      kind: 'fake', x, y, r: 10, dead: false, t: G.U.rnd(10),
      name, clan, friendDef, bubble: null, bubbleT: 0, wanderDir: null, wanderT: G.U.rnd(0, 4), facing: G.U.rnd(Math.PI * 2),
      gearLook: G.U.choice(['sword', 'sword', 'none', 'staff', 'bow', 'spear', 'dual']),
      update(dt) {
        this.t += dt;
        G.TownLife.stroll(this, dt); // 行き先を決めて歩き、ときどき立ち話をする
        this.wanderDir = this.goal ? this.facing : null; // 歩いている向き(2Dの絵が読む)
        if (this.bubbleT > 0) this.bubbleT -= dt;
        else if (G.U.chance(this.mate ? 0.0045 : 0.0012) && !(this.mate && this.mate.bubbleT > 0)) { // 立ち話では、かわるがわる話す
          this.bubble = G.U.choice(fl.chatLines).replace('{name}', G.U.choice(fl.playerNames));
          this.bubbleT = Math.max(4, this.bubble.length * 0.17); // 長い話は、読み終えるまで出しておく
        }
      },
      interact(p) {
        G.audio.sfx('ui');
        if (this.friendDef && !p.friends.some(f => f.name === this.name)) {
          const fd = this.friendDef;
          G.dialog.open(`${this.clan ? fl.clanTags[this.clan] : ''}${this.name}`, [
            `お、あんた${p.name}だろ?最近よく名前を聞くよ。`,
            `おれは${fd.style}の${fd.name}。よかったらフレンド登録しないか?`,
            `窮地の時はSOSを飛ばしてくれ。座標が分かれば最短で駆けつける(それがこのゲームの救難信号システムだ)。`,
          ], () => {
            p.friends.push({ ...fd });
            G.audio.sfx('quest');
            G.ui.banner(`フレンド登録: ${fd.name}(SOS救援が呼べる)`);
          });
        } else {
          G.dialog.open(this.name, [G.U.choice(fl.chatLines).replace('{name}', G.U.choice(fl.playerNames))]);
        }
      },
      draw(ctx, cam) {
        const px = this.x - cam.x, py = this.y - cam.y;
        drawHuman(ctx, px, py, {
          body: bodyCol, hair: hairOf(this.name) % 2 ? '#3a2c22' : '#6e5540',
          t: this.t, hairStyle: hairOf(this.name),
          moving: this.wanderDir !== null && this.wanderDir !== undefined,
          facing: this.facing,
          weapon: this.gearLook,
        });
        const tag = this.clan ? G.DATA.flavor.clanTags[this.clan] : '';
        // 名札は近くの人だけ(画面が名前で埋まらないように)。フレンドになれる人は少し遠くからも分かる
        const cand = !!this.friendDef && !G.player.friends.some(f => f.name === this.name);
        const near = 1 - G.U.clamp((G.U.dist(this.x, this.y, G.player.x, G.player.y) - (cand ? 190 : 80)) / 24, 0, 1);
        if (near > 0) nameplate(ctx, px, py - 35, (cand ? '＋ ' : '') + `${tag}${this.name}`, cand ? '#8ff0b4' : '#b8d4f6', { pri: cand ? 60 : 20, a: near });
        if (this.bubbleT > 0 && this.bubble) G.Labels.add(ctx, px, py - (near > 0 ? 47 : 36), { bubble: this.bubble, pri: 68, a: Math.min(1, this.bubbleT * 3) });
      },
    };
  };

  // ---- SOS救援フレンド(共闘NPC) ----
  const createAlly = friend => {
    const p = G.player;
    const e = {
      kind: 'ally', x: p.x + G.U.rnd(-30, 30), y: p.y + G.U.rnd(-30, 30), r: 10,
      dead: false, t: 0, life: 30, name: friend.name, style: friend.style,
      atkCd: 0, target: null,
      update(dt) {
        this.t += dt; this.atkCd -= dt;
        if (this.t > this.life) {
          this.dead = true;
          G.ui.chat(`${this.name}: ${friend.farewell}`);
          G.fx.burst(this.x, this.y, '#8fd0ff', 12, 100);
          return;
        }
        const foes = G.world.enemies();
        this.target = null;
        let best = 240;
        for (const f of foes) {
          if (f.untargetable || f.dormant || G.Enemy.peaceful(f)) continue;
          const d = G.U.dist(this.x, this.y, f.x, f.y);
          if (d < best) { best = d; this.target = f; }
        }
        if (this.target) {
          const t = this.target, d = G.U.dist(this.x, this.y, t.x, t.y);
          const range = this.style === '魔法使い' || this.style === '弓使い' ? 170 : 30;
          if (d > range) {
            const a = G.U.angTo(this.x, this.y, t.x, t.y);
            this.facing = a;
            G.world.moveEntity(this, Math.cos(a) * 130 * dt, Math.sin(a) * 130 * dt);
          } else if (this.atkCd <= 0) {
            this.atkCd = this.style === '格闘家' ? 0.5 : 1.1;
            const dmg = 8 + G.player.level * 2;
            if (range > 100) {
              const a = G.U.angTo(this.x, this.y, t.x, t.y);
              G.Magic.spawnProj({
                x: this.x, y: this.y - 6, vx: Math.cos(a) * 260, vy: Math.sin(a) * 260,
                r: 4, dmg, element: this.style === '魔法使い' ? 'fire' : null,
                color: this.style === '魔法使い' ? '#ff8c42' : '#dfe6ee', life: 1.5,
              });
            } else {
              t.hp -= dmg;
              G.fx.float(t.x, t.y - 24, dmg, { color: '#a8c8f0', size: 13 });
              G.fx.burst(t.x, t.y - 6, '#a8c8f0', 5, 90);
              t.aggro = true; t.target = t.target || this;
              if (t.hp <= 0 && !t.dead) t.die();
            }
          }
        } else {
          const d = G.U.dist(this.x, this.y, p.x, p.y);
          if (d > 60) {
            const a = G.U.angTo(this.x, this.y, p.x, p.y);
            G.world.moveEntity(this, Math.cos(a) * 120 * dt, Math.sin(a) * 120 * dt);
          }
        }
      },
      draw(ctx, cam) {
        const px = this.x - cam.x, py = this.y - cam.y;
        drawHuman(ctx, px, py, {
          body: '#2e8a6e', t: this.t, moving: !!this.target, hairStyle: hairOf(this.name),
          facing: this.facing !== undefined ? this.facing : Math.PI / 2,
          weapon: { '剣士': 'sword', '魔法使い': 'staff', '格闘家': 'fist', '弓使い': 'bow' }[this.style] || 'sword',
        });
        const fl = G.DATA.flavor;
        nameplate(ctx, px, py - 39, `${friend.clan ? fl.clanTags[friend.clan] || '' : ''}${this.name}`, '#8ff0b4', { pri: 65 });
        // 残り時間ゲージ
        G.Labels.add(ctx, px, py - 37, { bar: 1 - this.t / this.life, w: 24, h: 3, color: '#7ee0a3', pri: 66 });
      },
    };
    return e;
  };

  return { create, createProp, createFake, createAlly, drawHuman };
})();
