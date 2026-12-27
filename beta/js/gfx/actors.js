'use strict';
// ASTRAVEIL フル3D: 人物・魔物・置物の登録簿と動かし役。
//
// ゲームの物(G.world.entities と G.player)を、登録された定義(G.gfx.actorDefs)に従って 3D の体へつなぐ。
//   定義の書き方は docs/SPEC3D_2.md「Actor definitions」。各担当は js/gfx/actors_<担当>.js に書き、このファイルは触らない。
// ここが受け持つこと:
//   モデルの取り寄せと手放し / 置き場所・向き・速さ・地面の高さ / 被弾の光・凍え・燃えなどの状態 / 倒れたあとの体 /
//   遠くの簡略形と間引き / 影と足もとの接地影 / 名札・体力の棒・ダメージの数字の高さ
// 3D の体が無い間(取り寄せ中・失敗・定義なし)は claims が false を返すので、従来の2Dの絵がそのまま出る。
(() => {
  const X = G.gfx;
  const W = X.world;
  const T = 20; // 1m = 20px
  const PI = Math.PI;
  const D = (X.actorDefs = X.actorDefs || {});
  D.enemy = D.enemy || {};
  D.npc = D.npc || {};

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const wrap = a => {
    while (a > PI) a -= PI * 2;
    while (a < -PI) a += PI * 2;
    return a;
  };
  const val = (v, e, s, t) => (typeof v === 'function' ? v(e, s, t) : v);

  // ======== 記録 ========
  const recs = new Map(); // 物 → 記録
  const corpses = []; // 倒れたあとの体・消えていく体
  const shown = []; // このコマに見えている個体(I)
  const cast = []; // このコマに影を落とす個体
  let seen = 0; // 前のコマで画面に入っていた体の数
  let seeing = 0;
  let frame = 0;
  let time = 0;
  let hx = 0; // 主人公の位置(m)
  let hz = 0;
  let hy = 0;
  let talkWith = null; // 会話の相手

  const defOf = e => {
    let d;
    if (e === G.player) d = D.player;
    else if (e.kind === 'enemy') d = D.enemy[e.defId || (e.def && e.def.id)] || D.enemy._default;
    else if (e.kind === 'npc') d = D.npc[e.id] || D.npc._default;
    else d = D[e.kind]; // fake / ally / pet / prop / pickup / decoy …
    return (typeof d === 'function' ? d(e) : d) || null;
  };
  const report = (name, where, err) => {
    X.stats.errors++;
    console.error(`actors: ${name} の ${where} で例外。2D の絵に戻す`, err);
  };
  const nameOf = e => (e === G.player ? 'player' : `${e.kind}:${e.defId || e.id || e.type || ''}`);
  const silent = new Set(); // 定義の関数そのものが例外を出す物。報告は1回だけ
  const broken = new Set(); // 例外を出した定義。以後はその定義の物をすべて2Dで出す

  const modelsOf = (def, e) => {
    const m = val(def.model, e);
    const p = val(def.props, e);
    const out = m ? [m] : [];
    if (p) for (const n of p) out.push(n);
    return out;
  };

  const make = e => {
    let def = null;
    let models = null;
    try {
      def = defOf(e);
      if (def && broken.has(def)) def = null;
      if (def) models = modelsOf(def, e);
    } catch (err) {
      def = null;
      const n = nameOf(e);
      if (!silent.has(n)) {
        silent.add(n);
        report(n, '定義', err);
      }
    }
    const r = {
      e,
      def,
      I: null,
      s: { speed: 0, age: 0, hpFrac: 1 },
      on: false, // 3D の体が出ているか
      seen: frame,
      x: e.x / T,
      z: e.y / T,
      y: 0,
      ground: 0,
      hover: 0,
      height: 1.6,
      radius: 0.5,
      yaw: 0,
      yawSet: false,
      dir: null, // 向きを持たない物が最後に進んだ向き
      hp: e.hp,
      flash: 0,
      hot: 0,
      wake: 0.45, // 輪郭の光の強さ(気づいた敵は1へ)
      fill: 0, // 定義が決めた、暗がりでの持ち上げ
      fadeIn: 0,
      fade: 1, // 定義が決めた濃さ
      veil: 1, // カメラの邪魔になる時の薄れ
      dist: 0,
      lod: 0,
      acc: 0, // ためている経過時間
      skip: 0,
      vis: false,
      px: 0,
      py: 0,
      pz: 0,
      glow: new Float32Array(4), // 定義が決めた縁の光・色かけ(状態の色を足す前)
      over: new Float32Array(4),
      tall: 0, // 頭上の文字の列の高さ(px)
      dead: 0, // 倒れてからの秒。0 = 生きている
      leave: 0,
      models,
    };
    if (def && r.models.length) X.models.need(r.models);
    recs.set(e, r);
    return r;
  };
  const usable = r => {
    if (!r.def || broken.has(r.def) || !r.models.length) return false;
    for (let i = 0; i < r.models.length; i++) {
      if (X.models.ready(r.models[i])) continue;
      if (i > 0 && X.models.state(r.models[i]) === 'fail') continue; // 持ち物が無いだけなら体は出す
      return false;
    }
    return true;
  };

  // 体を作る。setup が例外を出したら、その定義は使わない
  const spawn = r => {
    const { e, def, s } = r;
    try {
      const pal = val(def.palette, e);
      const I = X.models.instance(r.models[0], { scale: val(def.scale, e) || 1, palette: pal, idle: def.idle, style: def.style });
      if (!I) throw new Error('モデルがない: ' + r.models[0]);
      r.I = I;
      r.height = val(def.height, e) || I.model.height * I.scale;
      r.y = r.ground = W.standAt(r.x, r.z);
      // 敵は、主人公の前に来ても消さない(どこにいるか分からなくなる)。画面を塞ぐほど大きい相手だけ透かす
      I.near = e === G.player || (e.kind === 'enemy' && r.height < 1.75) || e.kind === 'npc' || e.kind === 'fake' ? 1 : 2;
      I.place(r.x, r.y, r.z, yawOf(r, 0));
      r.yaw = I.yaw;
      if (I.anim) I.anim.ground = ground;
      if (def.setup) def.setup(I, e, s);
      I.pose();
      r.fade = I.fade;
      r.fill = I.fill;
      r.on = true;
      r.fadeIn = X.scene.busy ? 1 : 0;
      r.px = r.x;
      r.pz = r.z;
      r.py = r.y;
      const hr = val(def.hurtR, e);
      r.radius = def.foot || Math.max(0.3, hr ? hr * 0.8 : ((e.r || 10) / T) * 0.85);
    } catch (err) {
      broken.add(def);
      report(nameOf(e), 'setup', err);
      r.I = null;
      r.on = false;
    }
  };
  const ground = (x, z) => W.standAt(x, z);

  // ---- 向き ----
  const yawOf = (r, moved) => {
    const e = r.e;
    let f = e.facing;
    if (r.def.yaw !== undefined) return val(r.def.yaw, e, r.s, time);
    if (f === undefined) {
      if (moved > 0.25 && r.dir !== null) f = r.dir;
      else if (r.home === undefined)
        f = PI / 2; // 向きの無い物は南(手前)を向く
      else f = r.home;
      r.home = f;
    }
    return PI / 2 - f;
  };

  // ======== 状態の色 ========
  // 縁の光(glow)と地の色かけ(over)。定義が付けた色はそのまま残し、その上に重ねる
  const status = (r, I, dt) => {
    const e = r.e;
    const f = I.flash;
    if (r.flash > 0) {
      r.flash = Math.max(0, r.flash - dt * 6.5);
      const k = Math.min(1, r.flash);
      if (e === G.player) {
        f[0] = 0.95;
        f[1] = 0.1;
        f[2] = 0.06;
        f[3] = 0.3 * k * k;
      } else {
        // 白く塗りつぶすと形が消えるので、陰影が残る濃さに止める
        f[0] = 2.2;
        f[1] = 1.7;
        f[2] = 1.25;
        f[3] = (r.height > 1.9 || (G.Boss && G.Boss.spec(e)) ? 0.018 : 0.13) * k * k; // 大きな体は画面を覆うので、ごく薄く(黒い体が灰色に見えないように)
      }
    } else f[3] = 0;
    let gr = 0;
    let gg = 0;
    let gb = 0;
    if (r.flash > 0.5 && e !== G.player) { // 当たった瞬間の数コマは、体を塗りつぶさず輪郭だけを光らせる
      const q = (r.flash - 0.5) * 2;
      gr += 1.35 * q;
      gg += 1.05 * q;
      gb += 0.75 * q;
    }
    if (e.burn || (e.statusEf && e.statusEf.burn)) {
      const q = 0.8 + 0.35 * Math.sin(time * 17) * Math.sin(time * 11.3);
      gr += 1.5 * q;
      gg += 0.42 * q;
      gb += 0.06 * q;
    }
    if (e.stunT > 0 && !(e.downT > 0)) {
      const q = 0.55 + 0.45 * Math.sin(time * 26);
      gr += 0.7 * q;
      gg += 0.65 * q;
      gb += 0.15 * q;
    }
    if (e.isLeader) {
      const q = 0.75 + 0.25 * Math.sin(time * 2.4);
      gr += 0.62 * q;
      gg += 0.4 * q;
      gb += 0.09 * q;
    }
    if (e.enrage) {
      gr += 0.8;
      gg += 0.09;
      gb += 0.05;
    }
    if (e.kind === 'enemy' && e.state === 'windup' && !r.def.quietWindup) {
      // 攻撃の前ぶれ。2Dの点滅の代わりに、縁がだんだん明るくなる
      r.hot = Math.min(1, r.hot + dt * 3.2);
    } else r.hot = Math.max(0, r.hot - dt * 6);
    if (r.hot > 0) {
      gr += 0.95 * r.hot;
      gg += 0.27 * r.hot;
      gb += 0.08 * r.hot;
    }
    if (e.kind === 'enemy') {
      // 草むらや夜の闇に溶けないよう、近くの敵の輪郭を細く照らす。気づいて向かってくる相手ほどはっきり
      const nt = X.env.night || 0;
      const k = clamp((17 - r.dist) / 7, 0, 1);
      r.wake += ((e.aggro ? 1 : 0.45) - r.wake) * Math.min(1, dt * 3);
      const a = k * r.wake;
      gr += a * (0.34 - 0.2 * nt);
      gg += a * (0.31 - 0.08 * nt);
      gb += a * (0.24 + 0.16 * nt);
      I.fill = Math.max(r.fill, 0.1 + 0.55 * nt * k);
    }
    // 隠れている間も、自分の居場所は縁の光でわかる
    if (e === G.player && e.stealthT > 0) {
      const a = Math.min(1, e.stealthT * 3);
      gr += 0.3 * a;
      gg += 0.75 * a;
      gb += 1.3 * a;
    }
    if (e === G.player && e.focusT > 0) {
      const a = Math.min(1, e.focusT * 4);
      gr += 0.12 * a;
      gg += 0.85 * a;
      gb += 0.8 * a;
    }
    if (e === G.player && X.env.night > 0.05) {
      // 夜の主人公も、背景から輪郭が浮くように
      const a = X.env.night * (0.45 + 0.55 * (X.camera.fight || 0));
      gr += 0.1 * a;
      gg += 0.17 * a;
      gb += 0.3 * a;
    }
    const g = I.glow;
    g[0] = r.glow[0] + gr;
    g[1] = r.glow[1] + gg;
    g[2] = r.glow[2] + gb;
    g[3] = Math.max(r.glow[3], r.hot > 0 || e.burn || e.stunT > 0 || e.enrage ? 0.03 : 0);
    const o = I.over;
    o.set(r.over);
    if (e.slowT > 0 && o[3] < 0.55) {
      // 凍え・鈍足
      o[0] = 0.32;
      o[1] = 0.62;
      o[2] = 0.95;
      o[3] = 0.55;
    }
  };

  const person = e => e.kind === 'npc' || e.kind === 'fake' || e.kind === 'folk' || e.kind === 'ally';
  // ======== 1体ぶんの更新 ========
  const cam = X.camera.pos;
  const step = (r, dt, q) => {
    const { e, def, I, s } = r;
    // --- 位置と速さ ---
    const nx = e.x / T;
    const nz = e.y / T;
    let mx = nx - r.x;
    let mz = nz - r.z;
    let d = Math.hypot(mx, mz);
    if (d > 3) {
      // 瞬間移動
      d = mx = mz = 0;
      r.ground = W.standAt(nx, nz);
      r.yawSet = false;
    }
    r.x = nx;
    r.z = nz;
    if (d > 0.002) r.dir = Math.atan2(mz, mx);
    if (dt > 0) s.speed += (d / dt - s.speed) * (1 - Math.exp(-14 * dt));
    s.age += dt;
    s.hpFrac = e.hpMax ? clamp(e.hp / e.hpMax, 0, 1) : 1;
    const gy = W.standAt(nx, nz);
    r.ground += (gy - r.ground) * (r.yawSet ? 1 - Math.exp(-16 * dt) : 1);
    const hov = def.hover ? val(def.hover, e, s, time) || 0 : 0;
    r.hover = hov;
    r.y = r.ground + hov;
    // --- 向き ---
    const want = yawOf(r, s.speed);
    if (!r.yawSet) {
      r.yaw = want;
      r.yawSet = true;
    } else {
      const turn = def.turn === undefined ? 10 : val(def.turn, e, s, time);
      const dy = wrap(want - r.yaw);
      r.yaw = wrap(r.yaw + clamp(dy * (1 - Math.exp(-turn * 1.4 * dt)), -turn * dt, turn * dt));
    }
    // --- 体力が減った = 当たった ---
    if (e.hp !== undefined) {
      const drop = r.hp - e.hp;
      if (drop > 0 && (e !== G.player || e.hurtT > 0)) {
        const tick = e.burn && drop <= e.burn.dps * 1.3; // 延焼の細かい減り
        r.flash = Math.max(r.flash, tick ? 0.35 : 1);
        s.struck = tick ? 0 : clamp(0.55 + (drop / (e.hpMax || 100)) * 3, 0.55, 1.6);
        if (!tick && def.hit !== false && I.anim instanceof X.anim.Anim && e !== G.player) {
          const p = G.player;
          I.anim.hit(Math.atan2(p.x - e.x, p.y - e.y), s.struck);
        }
        if (!tick && e.kind === 'enemy') rock(r, G.player, G.player.attackStep === 3 ? 1.5 : 1);
      } else s.struck = 0;
      r.hp = e.hp;
    }
    // --- 見えるか・どれだけ細かく ---
    const cx = nx - cam[0];
    const cy = r.y + r.height * 0.5 - cam[1];
    const cz = nz - cam[2];
    const dist = (r.dist = Math.sqrt(cx * cx + cy * cy + cz * cz));
    const rad = Math.max(r.height * 0.75, r.radius * 1.8) + 0.3;
    const P = X.scene.passes;
    r.vis = P.opaque.visible(nx, r.y + r.height * 0.5, nz, rad);
    if (r.vis) seeing++;
    const far = dist / Math.max(0.7, r.height / 1.7);
    const k = (q.level === 2 ? 1 : q.level === 1 ? 0.8 : 0.55) * q.trim * (X.camera.aspect > 1 ? 0.8 : 1);
    const hero = e === G.player;
    if (hero) r.lod = q.rung >= 8 ? 1 : 0;
    else if (e === talkWith) r.lod = 0; // 顔を大きく写すので、いちばん細かい形で
    else {
      // 境目で行ったり来たりしないよう、近い形へ戻る時だけ余裕を持たせる
      // 人が多く見えている所(街)ほど、細かい形は近くの人だけにする
      const m = far > 4.5 ? clamp(1.25 - seen * 0.065, 0.5, 1) : 1;
      // 町の人は服の三角形が多いので、いちばん細かい形は話す距離だけ。次の形も半分以上を残してあり、境目は見えない
      const a = (person(e) ? 3.4 : e.master ? 3.5 : 10) * k * m; // 主が分けた体は数が多いので、中くらいの形で
      const b = (person(e) ? 17 : 24) * k * m;
      if (r.lod === 0) r.lod = far > b ? 2 : far > a ? 1 : 0;
      else if (r.lod === 1) r.lod = far > b ? 2 : far < a * 0.88 ? 0 : 1;
      else r.lod = far < a * 0.88 ? 0 : far < b * 0.9 ? 1 : 2;
    }
    const sh = q.shadow && far < (hero ? 99 : (person(e) ? [7, 10, 13][q.level] : [9, 18, 24][q.level]) * q.trim) && P.shadow.visible(nx, r.y + r.height * 0.5, nz, rad);
    // --- 姿勢 ---
    I.pos[0] = nx;
    I.pos[1] = r.y;
    I.pos[2] = nz;
    I.yaw = r.yaw;
    I.fade = r.fade;
    I.glow.set(r.glow);
    I.over.set(r.over);
    if (I.anim) {
      I.anim.ground = r.lod < 2 && !hov && !e.airborne ? ground : null;
      I.anim.still = r.lod === 2;
    }
    if (e.kind === 'npc' || e.kind === 'fake' || e.kind === 'folk') face(r, dt);
    if (def.update) def.update(I, e, s, dt, time);
    r.fade = I.fade;
    r.glow.set(I.glow);
    r.over.set(I.over);
    status(r, I, dt);
    if (r.lean) sway(r, I, dt);
    r.fadeIn = Math.min(1, r.fadeIn + dt * 4);
    if (e.kind === 'npc' || e.kind === 'fake' || e.kind === 'folk') {
      r.veil += (inWay(nx, nz, r.y, r.height, e) - r.veil) * Math.min(1, dt * (e === talkWith ? 30 : 11));
      if (r.veil > 0.96) r.veil = 1; // 戻りきる手前で、体に細かい点々が残らないように
    } else if (e.kind === 'enemy' && r.height < 3 && !e.def.boss && !e.def.unique) {
      // 手前の小さな魔物が画面をふさいだら、うっすら透かす(狙っている相手はそのまま)
      const clear = e === X.camera.foe || inWay(nx, nz, r.y, r.height, e) === 1;
      r.veil += ((clear ? 1 : 0.3) - r.veil) * Math.min(1, dt * 11);
    }
    I.fade = r.fade * r.fadeIn * r.veil;
    if (e === G.player && X.camera.hideHero > 0) I.fade *= 1 - X.camera.hideHero; // 小さな主の登場では、主人公を画面から外す
    I.lod = r.lod;
    I.shadowLod = e.kind === 'enemy' && r.lod === 0 ? 1 : 2; // 影は粗い形で足りる
    if (person(e) && I.kids.length) trifles(I, dist);
    // 痺れて動けない間は、ほとんど固まる
    pose(r, I, e.stunT > 0 && !(e.downT > 0) && def.freeze !== false ? dt * 0.12 : dt, sh);
    if (r.vis && I.visible) shown.push(I);
    if (sh && I.visible && I.castShadow) cast.push(I);
  };
  // 遠くの人の手の小物(帳面・羽ペン・布)は、画面で7点より小さくなったら省く。細長い鞘は14点から。1つごとに命令が1回要る。
  // 人で混み合う画(trim が縮んだ時)では、もう少し近くから省く
  const trifles = (I, dist) => {
    const px = X.scene.canvas.height / (2 * Math.tan(X.camera.fov / 2)) / Math.max(1, dist);
    const least = 7 / Math.max(0.5, X.quality.trim);
    for (const k of I.kids) {
      const slim = k.model.name === 'scabbard' ? 2 : 1;
      if (slim < 2 && k.model.name !== 'folk_kit') continue;
      if (k.span === undefined) {
        k.span = 0;
        for (const p of k.model.parts) if (!k.hide[p.name] && p.bound) k.span = Math.max(k.span, p.bound[3] * 2);
      }
      k.visible = !k.span || k.span * px > least * slim * (k.visible ? 1 : 1.15);
    }
  };
  // 人がカメラと主人公の間に立ったら、頭だけ欠けた姿にせず、体ごと透かす(0=じゃま 1=じゃまでない)
  const inWay = (x, z, y, h, e) => {
    const c = X.camera.pos;
    const p = G.player;
    if (!p) return 1;
    // レンズのすぐ前は、横に外れていても画面をふさぐ。話している相手だけは消さない
    const near = Math.hypot(x - c[0], z - c[2]);
    if (near < (X.camera.override ? 1.1 : 2.5) && e !== talkWith && y + h > c[1] - 1.2) return 0;
    if (X.camera.override) return 1;
    const hx = p.x / T;
    const hz = p.y / T;
    const a = hx - c[0];
    const b = hz - c[2];
    const L = Math.hypot(a, b) || 1;
    const t = ((x - c[0]) * a + (z - c[2]) * b) / L;
    if (t > L - 0.45 || t < -0.6) return 1;
    const d = Math.abs((x - c[0]) * b - (z - c[2]) * a) / L;
    const ray = c[1] + (W.standAt(hx, hz) + 1 - c[1]) * clamp(t / L, 0, 1);
    return d < 0.62 && y + h > ray - 0.45 ? 0 : 1;
  };
  // ======== 打たれた体の傾き ========
  // 殴られた側から体ごと倒れかけて、ばねで戻る。小さい敵は大きく、重い敵はわずかに、ボスは動かない
  const rock = (r, from, k) => {
    const e = r.e;
    if (e.def.boss || e.def.unique || e.isBoss || r.height > 3.2) return;
    const heavy = e.def.noKnockback ? 0.3 : e.r >= 12 ? 0.5 : 1;
    const dx = e.x - from.x;
    const dz = e.y - from.y;
    const d = Math.hypot(dx, dz) || 1;
    const L = r.lean || (r.lean = { x: 0, z: 0, vx: 0, vz: 0, jolt: 0 });
    const a = heavy * k;
    // 当たった瞬間の静止にも傾きが写るよう、最初のひと押しはその場で入れる
    L.x += (dx / d) * 0.13 * a;
    L.z += (dz / d) * 0.13 * a;
    L.vx += (dx / d) * 4.2 * a;
    L.vz += (dz / d) * 4.2 * a;
    L.jolt = 0.05 * Math.min(1.3, a);
  };
  let beat = 0;
  const sway = (r, I, dt) => {
    const L = r.lean;
    if (dt > 0) {
      const h = Math.min(dt, 0.033);
      L.vx += (-230 * L.x - 17 * L.vx) * h;
      L.vz += (-230 * L.z - 17 * L.vz) * h;
      L.x += L.vx * h;
      L.z += L.vz * h;
      L.jolt = 0;
    } else if (L.jolt) {
      // 静止の間は、細かく震えて力がこもっているように見せる
      const q = ++beat & 1 ? L.jolt : -L.jolt;
      const n = Math.hypot(L.x, L.z) || 1;
      I.pos[0] += (-L.z / n) * q;
      I.pos[2] += (L.x / n) * q;
    }
    const m = Math.hypot(L.x, L.z);
    const c = m > 0.42 ? 0.42 / m : 1;
    const sn = Math.sin(I.yaw);
    const cs = Math.cos(I.yaw);
    I.pitch = (L.x * sn + L.z * cs) * c;
    I.roll = -(L.x * cs - L.z * sn) * c;
  };
  // 遠い・見えていない体は毎コマ動かさない。飛ばしたコマは位置だけずらす
  const pose = (r, I, dt, sh) => {
    r.acc = Math.min(0.12, r.acc + dt);
    const far = r.dist > 28;
    const n = !r.vis ? (sh ? 3 : 8) : far ? clamp(Math.round(1 / (r.def.rest || 0.35)), 1, 5) : r.lod ? 2 : 1;
    if (++r.skip < n && r.posed) {
      const x = I.pos[0] - r.px;
      const y = I.pos[1] - r.py;
      const z = I.pos[2] - r.pz;
      if (x || y || z) shift(I, x, y, z);
    } else {
      r.skip = 0;
      r.posed = true;
      I.update(r.acc);
      r.acc = 0;
    }
    r.px = I.pos[0];
    r.py = I.pos[1];
    r.pz = I.pos[2];
  };
  const shift = (I, x, y, z) => {
    const w = I.wp;
    for (let i = 0; i < w.length; i += 3) {
      w[i] += x;
      w[i + 1] += y;
      w[i + 2] += z;
    }
    for (let i = 0; i < I.kids.length; i++) shift(I.kids[i], x, y, z);
  };
  // 町の人は、近くに来た主人公のほうを見る。話しかけられたら体ごと向く
  const eye = new Float32Array(3);
  const gaze = new Float32Array(3);
  // 会話の相手に添える光: 顔の斜め前の上、カメラの側。日が当たっている側に合わせて左右を決め、会話の間は動かさない。
  // 場面の明るさに合わせた強さにして、昼は陰を起こすだけ、夜は顔の形が読めるだけにとどめる
  const talkLight = (r, dt, on) => {
    const { I, s } = r;
    const k = (s.litK = clamp((s.litK || 0) + (on ? dt * 1.6 : -dt * 2.2), 0, 1));
    const L = I.lamp;
    if (k <= 0) {
      L[3] = 0;
      return;
    }
    const E = X.env;
    const b = I.model.id.head;
    const c = X.camera.pos;
    const o = I.wp;
    let i = b * 3;
    let fx = c[0] - o[i];
    let fz = c[2] - o[i + 2];
    const l = Math.hypot(fx, fz) || 1;
    fx /= l;
    fz /= l;
    if (on && !s.litS) {
      const v = E.keyDir[0] * fz - E.keyDir[2] * fx; // カメラから見て、日が右から来るか左から来るか
      s.litS = Math.abs(v) > 0.12 ? Math.sign(v) : 1;
    } else if (!on && k < 0.05) s.litS = 0;
    const q = s.litS || 1;
    L[0] = o[i] + (fx * 0.95 + fz * 0.85 * q) * 1.0;
    L[1] = o[i + 1] + 0.1 * I.scale + 0.75;
    L[2] = o[i + 2] + (fz * 0.95 - fx * 0.85 * q) * 1.0;
    L[3] = 2.7;
    const ex = Math.max(0.5, E.exposure || 1);
    const n = E.night || 0;
    const a = ((k * k * (3 - 2 * k)) / ex) * (2.6 - 1.15 * n);
    L[4] = a * (1.02 + 0.12 * n); // ほんのり暖かい白。夜は灯りの色
    L[5] = a * 0.94;
    L[6] = a * (0.86 - 0.16 * n);
  };
  const face = (r, dt) => {
    const a = r.I.anim;
    const { e, s, def } = r;
    const x = hx - r.x;
    const z = hz - r.z;
    const d = Math.hypot(x, z);
    const talk = talkWith === e;
    s.talking = talk;
    if (def.face !== false) {
      s.turned =
        (s.turned || 0) +
        ((talk || (d < 2.6 && s.speed < 0.3) ? 1 : 0) - (s.turned || 0)) * (1 - Math.exp(-(talk ? 6 : 2.5) * dt));
      // 話す時は、真後ろから声をかけられても体ごと向き直る。通りすがりには、無理のない所まで
      const most = 2.4 + 0.75 * (s.full = clamp((s.full || 0) + (talk ? dt * 3 : -dt * 1.5), 0, 1));
      let to = wrap(Math.atan2(x, z) - r.yaw);
      if (s.side && Math.abs(to) > 2.6 && Math.sign(to) !== s.side) to += s.side * PI * 2; // 真後ろで、右回りと左回りを行き来しない
      s.side = Math.sign(to);
      if (s.turned > 0.01) r.I.yaw = r.yaw + clamp(to, -most, most) * s.turned * (talk ? 1 : 0.6);
    }
    if (r.I.model.face) talkLight(r, dt, talk);
    if (!a || !(a instanceof X.anim.Anim)) return;
    if (d < 5.5 && def.look !== false) {
      eye[0] = hx;
      eye[1] = hy + 1.52;
      eye[2] = hz;
      a.look = eye;
      if (talk) {
        // 目は主人公とカメラの間を見る。遊んでいる人と目が合う
        const c = X.camera.pos;
        eye[0] += (c[0] - hx) * 0.88; // 顔ごと向けて、横目でにらんで見えないように
        eye[2] += (c[2] - hz) * 0.88;
        gaze[0] = hx + (c[0] - hx) * 0.96;
        gaze[1] = eye[1] + (c[1] - eye[1]) * 0.96;
        gaze[2] = hz + (c[2] - hz) * 0.96;
      }
    } else a.look = null;
    a.gaze = talk && a.look ? gaze : null;
    a.talking = talk && speaking;
    a.saying = a.talking ? G.dialog.saying : '';
  };
  let speaking = false;

  // ======== 倒れたあと・去ったあと ========
  const fall = r => {
    // 倒れる動きへ
    const { I, e, def, s } = r;
    r.dead = 0.0001;
    I.flash[3] = 0;
    // とどめ: 斬られた向きへ飛ばされて倒れる
    if (e.kind === 'enemy' && !e.def.boss && !e.def.unique && !e.isBoss && r.height < 2.6 && !def.stay) {
      const p = G.player;
      const x = e.x - p.x;
      const z = e.y - p.y;
      const l = Math.hypot(x, z) || 1;
      const v = l > 140 ? 0 : (e.r >= 12 ? 1.8 : 3.6) * (p.attackStep === 3 && p.attackT > 0 ? 1.4 : 1);
      r.kx = (x / l) * v;
      r.kz = (z / l) * v;
      r.hop = e.r >= 12 || r.hover > 0.1 ? 0 : 0.22;
    }
    if (I.anim) I.anim.look = null;
    try {
      if (def.onDeath) def.onDeath(I, e, s);
      else if (I.anim && I.anim.play) I.anim.play('death', { hold: true, fade: 0.08 });
    } catch (err) {
      report(nameOf(e), 'onDeath', err);
      r.leave = 0.0001;
    }
    corpses.push(r);
  };
  const corpseStep = (r, dt, q) => {
    const { I, def } = r;
    const dd = def.death || {};
    const dur = dd.dur === undefined ? 1.4 : dd.dur;
    const fd = dd.fade === undefined ? 0.5 : dd.fade;
    let k;
    if (r.leave) {
      r.leave += dt;
      k = 1 - r.leave / 0.3;
    } else {
      r.dead += dt;
      k = 1 - (r.dead - dur) / fd;
    }
    if (k <= 0) return false;
    I.fade = r.fade * Math.min(1, k) * r.fadeIn;
    // 浮いていたものは地面へ落ちる
    if (r.hover > 0.01 && !r.leave) {
      r.fallV = (r.fallV || 0) + 9 * dt;
      r.hover = Math.max(def.restY || 0, r.hover - r.fallV * dt);
    }
    if (r.kx || r.kz) {
      const q = Math.exp(-5 * dt);
      const x = r.kx * dt;
      const z = r.kz * dt;
      if (G.world.solidAtPx((r.x + x * 3) * T, (r.z + z * 3) * T)) r.kx = r.kz = 0;
      else {
        r.x += x;
        r.z += z;
        I.pos[0] += x;
        I.pos[2] += z;
        r.kx *= q;
        r.kz *= q;
      }
    }
    if (r.lean) sway(r, I, dt);
    r.ground = W.standAt(r.x, r.z);
    r.y = r.ground + r.hover + (r.hop ? r.hop * Math.sin(Math.min(1, r.dead / 0.3) * PI) : 0);
    I.pos[1] = r.y;
    I.glow[0] *= 0.9;
    I.glow[1] *= 0.9;
    I.glow[2] *= 0.9;
    if (def.dying) def.dying(I, r.e, r.s, dt, time);
    const P = X.scene.passes;
    const rad = r.height * 1.2 + r.radius;
    r.vis = P.opaque.visible(r.x, r.y + 0.4, r.z, rad);
    I.lod = r.lod;
    r.acc = 0;
    I.update(dt);
    if (r.vis) shown.push(I);
    if (q.shadow && r.dist < 24 && k > 0.5) cast.push(I);
    return true;
  };

  // ======== 接地影 ========
  let blob = null;
  let pBlob = null;
  const BMAX = 96;
  const bA = new Float32Array(BMAX * 4); // xyz, 半径
  const bB = new Float32Array(BMAX * 4); // 法線xz, 濃さ, 前後の伸び
  const VS_B = `
#include <frame>
in vec2 aPos; in vec4 iA; in vec4 iB;
out vec2 vQ; out float vK; out vec3 vP;
void main(){
  vec3 n = vec3(iB.x, sqrt(max(.05,1.-dot(iB.xy,iB.xy))), iB.y);
  vec2 q = aPos*iA.w;
  vec3 p = iA.xyz+vec3(q.x, -(n.x*q.x+n.z*q.y)/n.y+.05, q.y);
  vQ = aPos; vK = iB.z; vP = p;
  gl_Position = uViewProj*vec4(p,1.);
}`;
  const FS_B = `
#include <frame>
#include <lighting>
in vec2 vQ; in float vK; in vec3 vP;
void main(){
  float d = dot(vQ,vQ); if(d>1.) discard;
  float a = 1.-d; a = a*mix(a,1.,.45)*vK;
  vec3 e; vec3 dir; e = fogExt(vP,dir);
  outColor = vec4(mix(vec3(1.), vec3(.05,.055,.085), a*e.g), 1.);
}`;
  let nB = 0;
  const nor = new Float32Array(3);
  const addBlob = (r, I) => {
    if (nB >= BMAX || !I.visible || r.def.blob === false) return;
    const up = r.hover + (r.e.airborne ? 0.4 : 0);
    const sun = !!X.quality.shadow; // 影を描かない画質では、この丸い影だけが足を地に着ける。大きく濃くする
    const k = I.fade * (sun ? 0.5 : 0.95) * clamp(1 - up / 5, 0.15, 1);
    W.normalAt(nor, r.x, r.z);
    const o = nB * 4;
    bA[o] = r.x;
    bA[o + 1] = r.ground;
    bA[o + 2] = r.z;
    bA[o + 3] = r.radius * (sun ? 1.6 : 2.5) * (1 + up * 0.18);
    bB[o] = nor[0];
    bB[o + 1] = nor[2];
    bB[o + 2] = k;
    bB[o + 3] = 0;
    nB++;
  };

  // ======== 会話の相手 ========
  let heard = null; // いま話している人の名札
  const findPartner = () => {
    const g = G.dialog;
    if (!g || !g.active || G.game.mode !== 'dialog') return (heard = null);
    const sp = g.speaker || '';
    if (talkWith && !talkWith.dead && sp === heard) return talkWith;
    heard = sp; // 続けて別の人が話し出したら、その人を探し直す。名前の合う人がいなければ、今の相手のまま
    const p = G.player;
    let best = null;
    let bd = 1e9;
    for (const e of G.world.entities) {
      if (e.dead || !(e.kind === 'npc' || e.kind === 'fake' || e.kind === 'pet' || (e.kind === 'enemy' && G.Pet && G.Pet.canTame(e)))) continue; // 弱った敵: 餌をやる相手
      const nm = (e.spec && e.spec.nick) || (e.def && e.def.name) || e.name || '';
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < 130 && nm && sp.includes(nm) && d < bd) {
        bd = d;
        best = e;
      }
    }
    return best || (talkWith && !talkWith.dead ? talkWith : null);
  };

  // ======== モデルの取り寄せ ========
  // 題字の裏など、主人公がまだいない時も答える(装備の無い姿とみなす)
  const nobody = { equip: {}, inventory: {}, friends: [] };
  const heroModels = () => {
    if (!D.player) return [];
    try {
      return modelsOf(D.player, G.player || nobody);
    } catch (err) {
      return ['hero'];
    }
  };
  let wanted = []; // このゾーンで要るもの
  let lastZone = null;
  let lastEnts = null;
  const wish = (set, def, e) => {
    try {
      if (typeof def === 'function') def = def(e);
      if (def && !broken.has(def)) for (const n of modelsOf(def, e || {})) set.add(n);
    } catch (err) {
      /* 仮の物(まだ湧いていない敵など)では決められない定義。実物が出たときに取り寄せる */
    }
  };
  // その場所に決まって居る人と敵のモデル(題字の裏で先に取り寄せる時にも使う)
  // もう倒した主や、今は出る条件のそろわない敵の体は、GPU に置かない(1体で 7MB)。late があれば、そちらへ分ける
  const later = s => {
    if (s.once && G.quests.flags[s.once]) return true;
    const c = s.cond && G.quests.conds[s.cond];
    if (!c) return false;
    const S = G.time.S;
    const t = S.t;
    try {
      if (c()) return false;
      S.t = t + 40; // 夜に出る主は、日の暮れる40秒前から用意しておく
      return !c();
    } catch (err) {
      return true; // 主人公がまだいない
    } finally {
      S.t = t;
    }
  };
  const modelsFor = (zone, late) => {
    const set = new Set();
    for (const s of zone.spawns || [])
      if (later(s)) {
        if (late && !(s.once && G.quests.flags[s.once])) late.push(s);
      } else wish(set, D.enemy[s.enemy] || D.enemy._default, { def: G.DATA.enemies[s.enemy] || {}, defId: s.enemy, kind: 'enemy' });
    for (const n of zone.npcs || []) wish(set, D.npc[n.id] || D.npc._default, { def: G.DATA.npcs[n.id] || {}, id: n.id, kind: 'npc' });
    for (const n of zone.models || []) set.add(n); // ゾーンのデータに直接書いてもよい
    return [...set];
  };
  const enter = zone => {
    // 前のゾーンの体を片づける。同じゾーンの作り直し(世界フラグの更新)では、今いる体も倒れている途中の体も残す
    const same = zone === lastZone && G.world.entities === lastEnts;
    lastZone = zone;
    lastEnts = G.world.entities;
    if (!same) {
      for (const [e, r] of recs) if (e !== G.player) recs.delete(e);
      corpses.length = 0;
    }
    talkWith = null;
    late.length = 0;
    const set = new Set([...heroModels(), ...modelsFor(zone, late)]);
    for (const e of G.world.entities) wish(set, defOf, e);
    for (const r of corpses) for (const n of r.models || []) set.add(n);
    X.models.forgive();
    X.models.release(set);
    wanted = [...set];
    X.models.need(heroModels(), true);
    X.models.need(wanted);
    for (const s of late) X.models.ahead(foeModels(s)); // ファイルだけは受け取っておく
  };
  // 夜になるなどして条件がそろったら、姿を見せる前に用意する
  const late = [];
  const foeModels = s => {
    const set = new Set();
    wish(set, D.enemy[s.enemy] || D.enemy._default, { def: G.DATA.enemies[s.enemy] || {}, defId: s.enemy, kind: 'enemy' });
    return [...set];
  };
  const turnUp = () => {
    for (let i = late.length - 1; i >= 0; i--)
      if (!later(late[i])) {
        X.models.need(foeModels(late[i]), true);
        late.splice(i, 1);
      }
  };
  // 出口に近づいたら(16m)、その先の土地の体のファイルを受け取っておく。通信の待ちを幕の裏に持ちこまない
  const told = new Set();
  const lookAhead = p => {
    for (const x of (W.zone && W.zone.exits) || lastZone.exits || []) {
      if (told.has(x.to) || Math.hypot((x.x + (x.w || 1) / 2) * 32 - p.x, (x.y + (x.h || 1) / 2) * 32 - p.y) > 320) continue;
      told.add(x.to);
      const z = G.DATA.zones[x.to];
      if (z) X.models.ahead(modelsFor(z));
    }
  };
  const waiting = n => {
    const s = X.models.state(n);
    return s === 'load' || s === 'prep';
  };

  // ======== 頭上の文字 ========
  // 2D の draw は名札などを G.Labels へ足す役目も持つ。絵は要らないので、何も描かない筆を渡して呼ぶ
  let ink = null;
  const inkFor = ctx => {
    if (ink) return ink;
    ink = {};
    const no = () => {};
    const own = typeof CanvasRenderingContext2D !== 'undefined' ? CanvasRenderingContext2D.prototype : {};
    for (const k of Object.getOwnPropertyNames(own)) {
      const p = Object.getOwnPropertyDescriptor(own, k);
      ink[k] = typeof p.value === 'function' ? no : null;
    }
    // 色の控え(memoGrad など)に残るものは本物を返す
    for (const k of [
      'createLinearGradient',
      'createRadialGradient',
      'createConicGradient',
      'createPattern',
      'measureText',
      'getTransform',
    ])
      if (typeof ctx[k] === 'function') ink[k] = (...a) => ctx[k](...a);
    ink.canvas = ctx.canvas;
    return ink;
  };
  const org = { x: 0, y: 0 };
  const head = (r, project) => {
    const p = project(r.e.x, r.e.y, r.y - W.standAt(r.x, r.z) + r.height);
    return p;
  };

  const has = e => {
    const r = recs.get(e);
    return r && r.on ? r : null;
  };
  // 取り寄せ中の体: 平たい絵は出さず、人の形に立ちのぼる光と名前だけ見せて待つ。電波が切れている間も同じ。届けばそのまま体になる
  const coming = e => {
    const r = recs.get(e);
    if (!r || r.on || !r.def || broken.has(r.def) || !r.models.length) return false;
    for (const n of r.models) if (waiting(n) || X.models.state(n) === 'idle' || X.models.away(n)) return true;
    return false;
  };
  // 光の柱。主に胸の高さを濃く、敵は赤みを帯びる
  const wisp = (e, r, dt) => {
    if (!X.fx || !X.fx.on) return;
    const foe = e.kind === 'enemy';
    const big = foe ? Math.max(0.5, (e.r || 10) / T) : 0.4;
    const tall = (foe && e.def && e.def.boss ? 2.6 : 1.5) * (0.6 + big * 0.7);
    for (let n = Math.min(6, (foe ? 130 : 80) * dt + Math.random()) | 0; n > 0; n--) {
      const a = Math.random() * PI * 2;
      const h = Math.random();
      const d = big * (0.35 + 0.65 * Math.sin(h * PI)) * Math.sqrt(Math.random());
      const x = r.x + Math.cos(a) * d;
      const z = r.z + Math.sin(a) * d;
      X.fx.emit('mote', x, r.y + 0.1 + h * tall, z, 0, 0.35, 0, foe ? 3.4 : 1.4, foe ? 1.4 : 2.4, foe ? 0.7 : 3.0, 0.07 + 0.06 * big, 0.7);
    }
    // 芯の明るみ
    if (Math.random() < 9 * dt) X.fx.emit('mote', r.x, r.y + tall * (0.3 + 0.4 * Math.random()), r.z, 0, 0.1, 0, foe ? 1.5 : 0.6, foe ? 0.6 : 1.1, foe ? 0.3 : 1.4, 0.45 + 0.5 * big, 1.1, 0, 0.5);
  };
  const claims = e => {
    const r = has(e);
    if (!r) return coming(e);
    // 地中と擬態は、定義が自分で面倒を見ると言わない限り従来の絵に任せる
    if (e.burrowed && !r.def.burrow) return false;
    if (e.dormant && e.def && e.def.ai === 'scorpion' && !r.def.dormant) return false;
    return true;
  };

  const layer = {
    name: 'actors',
    order: 40,
    claims,
    init() {
      X.models.programs();
      pBlob = X.program('blob', VS_B, FS_B);
      blob = X.mesh({
        attributes: { aPos: { data: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), size: 2 } },
        index: new Uint16Array([0, 2, 1, 0, 3, 2]),
        instances: { iA: { data: bA, size: 4, dynamic: true }, iB: { data: bB, size: 4, dynamic: true } },
      });
    },
    enter,
    pending() {
      for (let i = 0; i < wanted.length; i++) if (waiting(wanted[i])) return true;
      return false;
    },
    idle() {
      const h = heroModels();
      for (let i = 0; i < h.length; i++) if (X.models.state(h[i]) === 'idle') X.models.need(h, true);
    },
    update(dt) {
      frame++;
      time += dt;
      shown.length = 0;
      cast.length = 0;
      seen = seeing;
      seeing = 0;
      nB = 0;
      const p = G.player;
      const q = X.quality;
      hx = p.x / T;
      hz = p.y / T;
      hy = W.standAt(hx, hz);
      if (frame % 40 === 0 && lastZone) lookAhead(p);
      if (late.length && frame % 30 === 0) turnUp();
      talkWith = findPartner();
      speaking = !!(talkWith && !G.dialog.full);
      if (p) one(p, dt, q);
      const L = G.world.entities;
      for (let i = 0; i < L.length; i++) if (L[i] !== p) one(L[i], dt, q);
      // いなくなった物
      for (const [e, r] of recs) {
        if (r.seen === frame) continue;
        recs.delete(e);
        if (!r.on) continue;
        if (e.dead && e.kind === 'enemy') fall(r);
        else {
          r.leave = 0.0001;
          corpses.push(r);
        }
      }
      let n = 0;
      for (let i = 0; i < corpses.length; i++) {
        const r = corpses[i];
        let live = false;
        try {
          live = corpseStep(r, dt * G.Combat.worldRate(), q);
        } catch (err) {
          report(nameOf(r.e), 'dying', err);
        }
        if (live) {
          addBlob(r, r.I);
          corpses[n++] = r;
        }
      }
      corpses.length = n;
      // 見えている物と影だけの物を1回で送る
      batch.length = 0;
      for (let i = 0; i < shown.length; i++) batch.push(shown[i]);
      for (let i = 0; i < cast.length; i++) if (!batch.includes(cast[i])) batch.push(cast[i]);
      if (batch.length) X.models.prepare(batch);
      X.stats.actors = shown.length;
      X.stats.models = X.models.loaded;
      X.resetState();
    },
    shadow() {
      if (cast.length) X.models.draw('shadow', cast);
    },
    draw() {
      if (shown.length) X.models.draw('main', shown);
      if (!nB) return;
      const gl = X.gl;
      blob.update('iA', bA, nB * 4);
      blob.update('iB', bB, nB * 4);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.DST_COLOR, gl.ZERO);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      // 石畳や桟橋は地面の高さより少し盛り上がっているので、手前へ寄せて埋もれないようにする
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-3, -60);
      pBlob.use();
      blob.draw(nB);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    },
    overlay(ctx, project) {
      if (!G.Labels) return;
      const c = inkFor(ctx);
      const p = G.player;
      for (const [e, r] of recs) {
        if (e === p || !e.draw || e.dead || !claims(e)) continue;
        if (r.dist > 34 || (r.on ? !r.I.visible : !(r.wait > 0.8))) continue;
        const h = head(r, project);
        if (!h) continue;
        org.x = e.x;
        org.y = e.y;
        G.Labels.atHead(h.x, h.y - 5, e, clamp((34 - r.dist) / 6, 0, 1));
        try {
          e.draw(c, org);
          if (e.isLeader) G.Labels.addAbove(c, { text: '♛', color: '#ffd23e', size: 16, pri: 94, must: true });
        } catch (err) {
          /* 名札だけの失敗は体に影響させない */
        }
        r.tall = G.Labels.endHead() || 0;
      }
      // 自分の体がまだ届かない間は、居場所が分かるように光の柱を立てる(平たい絵は出さない)
      const mine = recs.get(p);
      if (mine && !mine.on && mine.wait > 0.1 && coming(p)) {
        const o = project(p.x, p.y);
        if (o) G.Theme.pillar(ctx, o.x, o.y, o.scale * 58, o.scale * 34, clamp(mine.wait * 2, 0, 1), time);
      }
      // 主人公に付く2Dの効果(詠唱の輪)
      const r = has(p);
      if (r && p.magicCharge && !X.scene.fxClaimed) {
        const o = project(p.x, p.y, 0.95);
        if (o) {
          const s = Math.min(o.scale * 1.3, 6);
          ctx.translate(o.x, o.y);
          ctx.scale(s, s);
          ctx.translate(-p.x, -(p.y - 6));
          G.Magic.drawCharge(ctx, p.x, p.y - 6, p);
        }
      }
    },
  };
  const batch = [];
  // 物ひとつ: 記録を作り、体があれば動かす
  const one = (e, dt, q) => {
    if (e.dead && e !== G.player) return;
    let r = recs.get(e);
    if (!r) {
      if (!e.kind || (!e.draw && e !== G.player)) return;
      r = make(e);
    }
    r.seen = frame;
    if (!r.def) return;
    if (!r.on) {
      if (Math.abs(e.x / T - hx) > 60 || Math.abs(e.y / T - hz) > 60) return;
      if (!usable(r)) {
        r.wait = (r.wait || 0) + dt;
        if (dt > 0 && coming(e)) {
          r.x = e.x / T;
          r.z = e.y / T;
          r.y = r.ground = W.standAt(r.x, r.z);
          r.dist = Math.hypot(r.x - hx, r.z - hz);
          wisp(e, r, dt);
        }
        return;
      }
      spawn(r);
      if (!r.on) return;
    }
    try {
      step(r, e === G.player ? dt : dt * G.Combat.worldRate(), q); // 見切りの間、ゆっくりなのは主人公以外
    } catch (err) {
      // この定義は以後使わない。すでに出ている同じ定義の体も2Dに戻す
      broken.add(r.def);
      report(nameOf(e), 'update', err);
      for (const o of recs.values()) if (o.def === r.def) o.on = false;
      const i = shown.indexOf(r.I);
      if (i >= 0) shown.splice(i, 1);
      const j = cast.indexOf(r.I);
      if (j >= 0) cast.splice(j, 1);
      return;
    }
    if (r.vis && claims(e)) addBlob(r, r.I);
    if (!claims(e)) {
      // 地中など、2D に任せている間は体を出さない
      const i = shown.indexOf(r.I);
      if (i >= 0) shown.splice(i, 1);
      const j = cast.indexOf(r.I);
      if (j >= 0) cast.splice(j, 1);
    }
  };

  // ======== ほかの係から使う窓口 ========
  X.actors = {
    defs: D,
    layer,
    // 物 → { I, s, def, y, height, … }。3D の体が出ていなければ null
    get: has,
    records: recs,
    // 倒れて消えるまでの体
    corpses,
    get talkWith() {
      return talkWith;
    },
    modelsOf,
    modelsFor,
    // このゾーンで頼んだモデルのうち、済んだ割合
    share() {
      let n = 0;
      for (const m of wanted) if (!waiting(m)) n++;
      return wanted.length ? n / wanted.length : 1;
    },
    defOf,
    // プレイヤーの攻撃が体に届く半径(m)。3D の体が無ければ 0
    hurtR(e) {
      const r = has(e);
      if (!r || !X.scene.active() || r.def.hurtR === undefined) return 0;
      return val(r.def.hurtR, e, r.s, time) || 0;
    },
    // 頭の骨の世界位置(m)。r は get() の返り値か、倒れたあとの体の記録。頭の骨が無ければ false
    headOf(r, out) {
      const I = r && r.I;
      const M = I && I.model;
      if (!M || !I.wp || !M.id) return false;
      const b = M.id.head !== undefined ? M.id.head : M.id.jawL !== undefined ? M.id.jawL : M.id.neck;
      if (b === undefined) return false;
      out[0] = I.wp[b * 3];
      out[1] = I.wp[b * 3 + 1];
      out[2] = I.wp[b * 3 + 2];
      return out[1] === out[1];
    },
    // 頭上の文字の列のすぐ上の画面位置(調べる印の基準)
    headAt(e) {
      const r = has(e);
      if (!r || !X.scene.active()) return null;
      const h = head(r, X.scene.project);
      return h && { x: h.x, y: h.y - 9 - (r.tall || 0), s: 1.2, tall: r.tall || 0 }; // 名札や依頼の印のすぐ上
    },
    // 2D の絵の倍率に代わる値。体の高さが 40px 相当に見えるように返す
    labelScale(e, pr) {
      const r = has(e);
      return r ? (pr.scale * T * r.height) / 40 : 0;
    },
    // 浮かぶ数字の位置。相手の体の高さから昇り、遠くても近くても同じ大きさで読める
    floatAt(f) {
      if (f.ref === undefined) {
        f.ref = null;
        f.y0 = f.y;
        let bd = 1e9;
        const at = e => {
          const r = has(e);
          if (!r) return;
          const dx = Math.abs(e.x - f.x);
          const dy = e.y - f.y;
          if (dx > 26 || dy < -8 || dy > 80 || dx >= bd) return;
          bd = dx;
          f.ref = r;
        };
        for (const e of G.world.entities) at(e);
        for (const c of corpses) {
          // 倒した一撃の数字は、もう倒れ始めた体から出る
          const dx = Math.abs(c.e.x - f.x);
          if (dx < 26 && dx < bd && c.e.y - f.y > -8 && c.e.y - f.y < 80) {
            bd = dx;
            f.ref = c;
          }
        }
        at(G.player);
        const r = f.ref;
        if (r) {
          f.dx = f.x - r.e.x;
          f.lift = Math.min(0.9, r.height * 0.5) + r.height * 0.45;
          // 数字は左右へ交互に弾け、言葉は頭の上に積む。どちらも、まだ消えていない文字の場所は使わない
          f.num = /^\d+$/.test(f.text);
          const S = f.num ? (r.nums = r.nums || [0, 0, 0, 0, 0, 0]) : (r.rows = r.rows || [0, 0, 0, 0, 0]);
          let k = 0;
          for (let i = 0; i < S.length; i++) {
            if (S[i] <= time) {
              k = i;
              break;
            }
            if (S[i] < S[k]) k = i;
          }
          S[k] = time + (f.num ? 0.62 : f.life);
          f.row = k;
        }
      }
      const r = f.ref;
      if (!r) return null;
      const q = 1 - Math.exp(-(f.num ? 7 : 3.2) * f.t);
      const p = X.scene.project(r.x * T, r.z * T, r.hover + f.lift + (f.num ? 0.32 : 0.55) * q);
      if (!p) return false;
      p.scale = clamp(1.5 - p.depth * 0.012, 1.05, 1.5);
      if (f.num) {
        // 主人公の傷は左、相手の傷は右から出す(重なって読めなくなるのを防ぐ)
        const side = (f.row % 2 ? -1 : 1) * (r.e === G.player ? -1 : 1);
        p.x += side * (9 + 15 * q + 9 * (f.row >> 1)) * p.scale;
        p.y -= ((f.row >> 1) * 15 - 5 * (f.row % 2)) * p.scale;
        p.y += 26 * Math.max(0, f.t - 0.45) ** 2 * p.scale;
      } else {
        // 拾った物や経験値は控えめに、体の脇へ
        if (r.e === G.player && f.text[0] !== '見') {
          p.scale *= 0.82;
          p.y += 6;
        }
        p.x += f.dx * 0.5;
        p.y -= (r.e === G.player ? 6 : 26) + f.row * 16 * p.scale;
      }
      return p;
    },
  };
  X.layer(layer);
})();
