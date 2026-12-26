'use strict';
// ASTRAVEIL フル3D: 三人称カメラ。主人公の背後上方。歩くとゆっくり背後へ回り、指でなぞると回せる。
// yaw はゲーム角(カメラの前方向 = (cos yaw, 0, sin yaw))。北向きは -PI/2。スティックの向きは yaw を基準に決まるので、
// 演出(到着・ボス登場・会話・揺れ)は yaw を変えず、最後に位置と向きだけを混ぜる。
//
//   ふだん      … 低めで地平線と空を見せる。走ると少し引いて画角が広がる
//   戦い        … 高めから見下ろし、斜め後ろへゆっくり回って、相手を主人公の体の陰から出す。
//                 近くの敵が全員入る距離まで引き、見る先を敵の側へ少し寄せる
//   ボス        … 主人公の足もとからボスの頭までが収まる距離を毎コマ求める
//   危険の印    … fx_game.js が alert() で知らせる。その円が入るまで引いて見下ろす
(() => {
  const X = G.gfx;
  const { m4, v3 } = X;
  const PI = Math.PI;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ease = t => t * t * (3 - 2 * t);
  const C = (X.camera = {
    pos: new Float32Array(3),
    target: new Float32Array(3),
    fwd: new Float32Array([0, 0, -1]),
    yaw: -PI / 2,
    pitch: 0.3,
    fov: 0.9,
    hfov: 1,
    view: m4.create(),
    proj: m4.create(),
    viewProj: m4.create(),
    inv: m4.create(),
    dist: 5.2,
    near: 0.12,
    far: 4200,
    w: 1,
    h: 1,
    f: 1,
    aspect: 1,
    override: null, // 演出・撮影用: {pos,target,fov}
  });
  // 端末で「視差効果を減らす」を選んでいる人には、揺れと寄り引きの演出を出さない
  const calmQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const still = () => !!(calmQuery && calmQuery.matches);

  let idle = 9; // 最後に指で回してからの秒
  let dist = 5.2;
  let slide = 0;
  let zoom = 1;
  let first = true;
  let lx = 0;
  let lz = 0;
  let ty = 0; // 注視する地面の高さ(なめらかに追う)
  let fx = 0;
  let fz = 0;
  let yawV = 0; // 自動で回る速さ
  let glide = 0; // 指を離したあとの惰性
  let glideP = 0;
  let run = 0;
  let fightK = 0;
  let fightT = 0;
  let bossK = 0;
  let alertK = 0;
  let alertR = 0;
  let alertT = 0;
  let lastR = 0;
  let sitK = 0; // 状況に合わせた見下ろしの効き
  let sit = 0.3;
  let wantD = 5;
  let look = 0.2; // 見る向きの下がり
  let lift = 0;
  let climb = 0; // 背後が壁の時に、上へ逃げる角度(ごく浅く)
  let cut = 0; // 背後の壁を消している度合い(0..1)。岩壁は沈み(shade.js の cut)、家や門は薄れて消える(inWay)
  let cutOn = false;
  let cutT = 0;
  let arrive = 1;
  let focus = 0; // 見切りの寄り
  let loose = 0; // 回避の間、カメラが遅れてよい度合い

  // 右側をなぞる(CSSピクセル)
  C.drag = (dx, dy) => {
    const k = 3.4 / Math.max(320, Math.min(C.cssW || 400, 900));
    C.yaw += dx * k;
    C.pitch = clamp(C.pitch + dy * k * 0.7, -0.12, 0.95);
    glide = glide * 0.5 + dx * k * 30;
    glideP = glideP * 0.5 + dy * k * 0.7 * 30;
    yawV = 0;
    idle = 0;
  };
  Object.defineProperty(C, 'idle', { get: () => idle }); // 最後に指で回してからの秒
  Object.defineProperty(C, 'cut', { get: () => cut });
  // 目と主人公の胸を結ぶ線が、この箱(中心と半分の大きさ、m)を横切るか
  // 場面の間は、主人公の代わりにその主役を見る(C.star)。主との戦いでは、主との間もあける
  C.star = null; // {x, y, z, h 背丈, r 体の半幅}
  C.inWay = (x, y, z, hx, hy, hz) => {
    if (C.override || !G.player) return false;
    const s = C.star;
    if (s) return cross(s.x, s.y + s.h * 0.75, s.z, s.r, x, y, z, hx, hy, hz) || cross(s.x, s.y + s.h * 0.3, s.z, s.r, x, y, z, hx, hy, hz);
    const px = G.player.x / 20;
    const pz = G.player.y / 20;
    // 2本目は、目の少し下から足もとへ。画面の下半分をふさぐ門の上端なども見つける
    if (cross(px, C.heroY + 1.05, pz, 0.35, x, y, z, hx, hy, hz) || cross(px, C.heroY + 0.1, pz, 0.35, x, y + 0.9, z, hx, hy, hz, 0.9)) return true;
    const b = duel;
    return !!b && hy > 0.8 && cross(b.x, b.ground + b.height * 0.55, b.z, Math.min(b.radius, 1.6), x, y, z, hx, hy, hz);
  };
  let duel = null; // 戦っている主の体
  Object.defineProperty(C, 'clash', { get: () => !!(duel || C.star) });
  const cross = (tx, ty1, tz, r, x, y, z, hx, hy, hz, low = 0, e = C.pos) => {
    const d0 = tx - e[0];
    const d1 = ty1 + low - e[1];
    const d2 = tz - e[2];
    const L = Math.hypot(d0, d1, d2) || 1;
    let a = 0;
    let b = 1 - r / L;
    for (let i = 0; i < 3; i++) {
      const d = i ? (i > 1 ? d2 : d1) : d0;
      const c = (i ? (i > 1 ? z : y) : x) - e[i];
      const h = Math.max(0.05, (i ? (i > 1 ? hz : hy) : hx) - 0.05);
      if (Math.abs(d) < 1e-4) {
        if (Math.abs(c) > h) return false;
        continue;
      }
      const u = (c - h) / d;
      const v = (c + h) / d;
      a = Math.max(a, Math.min(u, v));
      b = Math.min(b, Math.max(u, v));
    }
    return a < b;
  };
  // 目から主人公の足首までの間に、岩壁の上端がかぶっているか
  const veiled = (e, x, y, z, from = 0.35) => {
    const W = X.world;
    const L = Math.hypot(x - e[0], z - e[2]);
    for (let t = from; t < L - 0.2; t += 0.3) {
      const k = t / L;
      if (W.anyHeight(x + (e[0] - x) * k, z + (e[2] - z) * k) > y + 0.15 + (e[1] - y - 0.15) * k) return true;
    }
    return false;
  };
  C.zoomBy = d => {
    zoom = clamp(zoom * (1 + d), 0.6, 1.6);
  };
  C.snapBehind = a => {
    C.yaw = a;
    idle = 9;
    first = true;
  };
  // 着いたばかりで、まだ1コマも映していない
  Object.defineProperty(C, 'fresh', { get: () => first });
  // 戦っている度合い(草の分け方などが読む)
  Object.defineProperty(C, 'fight', { get: () => fightK });
  Object.defineProperty(C, 'foe', { get: () => foe }); // 気にかけている相手と、その効き(手前の物を溶かす: scene.js)
  Object.defineProperty(C, 'foeK', { get: () => foeK });
  Object.defineProperty(C, 'focus', { get: () => focus }); // 見切りの間 1(post.js が色を引く)
  C.reset = () => {
    first = true;
    idle = 9;
    C.yaw = -PI / 2;
    C.pitch = 0.27;
    glide = glideP = yawV = 0;
    fightK = bossK = alertK = sitK = cut = 0;
    cutOn = false;
    arrive = still() ? 1 : 0;
  };
  // 危険の印がここにある(m)。毎コマ呼ばれる間だけ、円が見えるように引く
  C.alert = (x, z, r) => {
    const d = Math.hypot(x - fx, z - fz);
    if (d > r + 7) return;
    alertT = 0.25;
    alertR = Math.max(alertR, Math.min(r + d * 0.5, 6));
  };
  const wrap = a => {
    while (a > PI) a -= PI * 2;
    while (a < -PI) a += PI * 2;
    return a;
  };

  // ======== 揺れ: 乱数の跳びではなく、なめらかな波を短く。強さは2乗で効かせる ========
  let trauma = 0;
  let clock = 0;
  const kv = new Float32Array(3); // 当たりの衝撃(ばね)
  const ko = new Float32Array(3);
  if (G.fx && G.fx.shake) {
    const shake = G.fx.shake;
    G.fx.shake = m => {
      shake(m);
      if (!still()) trauma = Math.max(trauma, clamp(0.24 + m * 0.072, 0, 0.95));
    };
  }
  // 斬った向きへ、ごく短く押される
  C.kick = (x, y, z, amount) => {
    if (still()) return;
    const k = amount * 30;
    kv[0] += x * k;
    kv[1] += y * k;
    kv[2] += z * k;
  };
  const wave = (t, a) => Math.sin(t * 31 + a) * 0.6 + Math.sin(t * 53.7 + a * 2.3) * 0.4;

  // ======== 遮るもの ========
  // 視線を遮る固い物(崖・家)。木は葉も幹も網点で透けるので、ここには入れない
  const SOLID = { w: 4.6, D: 5, M: 5 };
  const VAULT = 3.5; // 遺構の小部屋の隔壁('*')
  const blockAt = (x, y, z) => {
    const W = X.world;
    const g = W.anyHeight(x, z);
    if (y < g + 0.28) return true;
    if (x < 0 || z < 0 || x > W.w || z > W.d) return false;
    const c = W.tileAt(x, z);
    const b = c === '*' ? (G.world.zoneId === 'ruins' ? VAULT : 0) : SOLID[c];
    return !!b && y < g + b;
  };
  // 注視点から後ろへ、何mまで空いているか
  const reach = (t, dx, dy, dz, want) => {
    const st = 0.22;
    for (let s = 0.7; s <= want + 0.25; s += st) if (blockAt(t[0] + dx * s, t[1] + dy * s, t[2] + dz * s)) return Math.max(1.35, s - 0.38);
    return want;
  };

  // 向き a を見て立つ時、背後に何mの空きがあるか(壁と、木の幹・縁の森)。着いた時の向き選びに使う
  const spot = v3.create();
  C.room = (x, z, a) => {
    const W = X.world;
    const want = 5.2;
    v3.set(spot, x, W.standAt(x, z) + 1.4, z);
    const cx = -Math.cos(a);
    const cz = -Math.sin(a);
    const d = reach(spot, cx * 0.96, 0.28, cz * 0.96, want);
    const woods = W.bio && W.bio.edge && W.bio.edge.length && !W.bio.floor;
    for (let s = 0.8; s < d; s += 0.4) {
      const px = x + cx * s;
      const pz = z + cz * s;
      if (px < 0 || pz < 0 || px > W.w || pz > W.d) {
        if (woods) return s;
        break;
      }
      for (const o of [-0.8, 0, 0.8]) if (W.tileAt(px - cz * o, pz + cx * o) === 'T') return s;
    }
    return d;
  };

  // 崖の岩はマスの外へ半mほど張り出す。視線のすぐ脇に壁があれば、反対側へ寄って避ける(-1..1)
  const lean = (t, dx, dy, dz, d) => {
    const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l;
    const nz = dx / l;
    let v = 0;
    for (let i = 1; i <= 4; i++) {
      const s = 0.6 + (d - 0.6) * (i / 4);
      const x = t[0] + dx * s;
      const y = t[1] + dy * s;
      const z = t[2] + dz * s;
      for (let o = 0.5; o < 1.2; o += 0.5) {
        if (blockAt(x + nx * o, y, z + nz * o)) v -= 0.3;
        if (blockAt(x - nx * o, y, z - nz * o)) v += 0.3;
      }
    }
    return clamp(v, -1, 1);
  };

  // しだれ柳は葉が地面まで垂れるので、葉の幕ごしに見ると主人公が隠れる。幕の中にいる間は間近まで寄る
  const VEIL = 3.3;
  const VEIL_DIST = 4.6;
  const veilAt = (x, z) => {
    const W = X.world;
    const T = 1.6;
    const i0 = Math.floor(x / T);
    const j0 = Math.floor(z / T);
    let k = 0;
    for (let j = j0 - 2; j <= j0 + 2; j++)
      for (let i = i0 - 2; i <= i0 + 2; i++) {
        if (W.tileAt((i + 0.5) * T, (j + 0.5) * T) !== 'T') continue;
        const d = Math.hypot((i + 0.5) * T - x, (j + 0.5) * T - z);
        k = Math.max(k, clamp((VEIL - d) / 0.9, 0, 1));
      }
    return k;
  };
  const outOfVeil = (t, dx, dz, want) => {
    const b = X.world.bio;
    if (!b || !b.trees || !b.trees.includes('willow')) return want;
    const k = Math.max(veilAt(t[0], t[2]), veilAt(t[0] + dx * want * 0.5, t[2] + dz * want * 0.5), veilAt(t[0] + dx * want, t[2] + dz * want));
    return Math.min(want, want + (VEIL_DIST - want) * k);
  };

  // ======== 会話: 主人公の肩越しに相手の顔を見る位置へ、なめらかに寄る ========
  const shot = () => ({ who: null, k: 0, t: 0, eye: v3.create(), aim: v3.create(), fov: 0.7 });
  const dlg = shot();
  // 主人公の肩越し(back m 後ろ、wide m 横)で、相手の aimY の高さを見る。空いている側の肩を選ぶ
  // side: 見せたい側(+1 相手の左手側 / -1 右手側)。0 なら今のカメラに近い側
  const shoulder = (S, p, x1, y1, z1, back, wide, high, side = 0) => {
    const W = X.world;
    const x0 = p.x / 20;
    const z0 = p.y / 20;
    const y0 = W.standAt(x0, z0);
    let dx = x1 - x0;
    let dz = z1 - z0;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    // 左右どちらの肩が空いているか。今のカメラに近い側を先に試す
    const near = side || Math.sign((C.pos[0] - x0) * -dz + (C.pos[2] - z0) * dx) || 1;
    let best = -1;
    for (let i = 0; i < 6; i++) {
      const s = i < 3 ? near : -near;
      const f = 1 - (i % 3) * 0.25;
      const ex = x0 - dx * back * f - dz * wide * s;
      const ez = z0 - dz * back * f + dx * wide * s;
      const ey = Math.max(y0 + high, W.anyHeight(ex, ez) + 0.5);
      let ok = true;
      for (let t = 0; t <= 1 && ok; t += 0.125) if (blockAt(ex + (x1 - ex) * t * 0.8, ey + (y1 - ey) * t * 0.8, ez + (z1 - ez) * t * 0.8)) ok = false;
      const sc = (ok ? 2 : 0) + f + (s === near ? (side ? 0.6 : 0.1) : 0);
      if (sc <= best) continue;
      best = sc;
      v3.set(S.eye, ex, ey, ez);
    }
    return best >= 2;
  };
  // 相手の顔の場所。腰の曲がった人・背の低い人もいるので、頭の骨から取る。turn: これから主人公へ向き直る分を見こむ
  const faceP = v3.create();
  const faceOf = (r, p) => {
    const I = r.I;
    const M = I.model;
    const b = M && M.id ? M.id.head : undefined;
    if (b === undefined || !I.wp || !M.id.eyeL) return v3.set(faceP, r.x, r.y + r.height * 0.9, r.z);
    const x = I.wp[b * 3] - r.x;
    const z = I.wp[b * 3 + 2] - r.z;
    const lean = Math.min(0.5, Math.hypot(x, z));
    const dx = p.x / 20 - r.x;
    const dz = p.y / 20 - r.z;
    const l = Math.hypot(dx, dz) || 1;
    return v3.set(faceP, r.x + (dx / l) * lean, I.wp[b * 3 + 1] + 0.07 * (I.scale || 1), r.z + (dz / l) * lean);
  };
  const setTalk = (r, p) => {
    const portrait = C.aspect < 1;
    const h = faceOf(r, p);
    const gap = Math.hypot(h[0] - p.x / 20, h[2] - p.y / 20);
    // 相手の胸から上を大きく。主人公は横へ外し、横長の画面でだけ肩が端に入る。杖やほうきを持つ手の側からは撮らない
    shoulder(dlg, p, h[0], h[1], h[2], clamp(1.72 - gap, -0.35, 0.75), portrait ? 1.0 : 1.12, 1.5, r.s && r.s.hand === 'R' ? 1 : r.s && r.s.hand === 'L' ? -1 : 0);
    dlg.fov = portrait ? 0.7 : 0.6;
    aimTalk(h, 1);
  };
  // 下は会話の枠が隠すので、顔を画面の上から3割(横長は4割)の高さに置く。体が動いても顔が外れないよう、ゆっくり追う
  const aimTalk = (h, k) => {
    const portrait = C.aspect < 1;
    const D = Math.hypot(dlg.eye[0] - h[0], dlg.eye[2] - h[2]);
    // 段の上に立つ人を見上げる時も同じ高さに来るよう、角度で測る
    const y = dlg.eye[1] + D * Math.tan(Math.atan((h[1] - dlg.eye[1]) / D) - Math.atan(Math.tan(dlg.fov / 2) * (portrait ? 0.33 : 0.24)));
    dlg.aim[0] += (h[0] - dlg.aim[0]) * k;
    dlg.aim[2] += (h[2] - dlg.aim[2]) * k;
    dlg.ay = k < 1 ? dlg.ay + (y - dlg.ay) * k : y;
    dlg.aim[1] = dlg.ay;
  };
  // 立て札・掲示板・墓を読む時: 主人公の肩ごしに、読んでいる物を正面に入れる
  const READ = { sign: 1.15, board: 1.5, grave: 0.8 };
  let readOf = null;
  let readK = false; // この会話で探し終えたか
  const findRead = p => {
    let best = null;
    let bd = 3.2 * 20;
    for (const e of G.world.entities) {
      if (e.dead || !READ[e.type] || e.kind === 'enemy') continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  };
  const setRead = (e, p) => {
    const x = e.x / 20;
    const z = e.y / 20;
    const y = X.world.standAt(x, z) + READ[e.type];
    shoulder(dlg, p, x, y, z, 1.7, 0.8, 1.75);
    dlg.fov = C.aspect < 1 ? 0.86 : 0.66;
    const D = Math.hypot(dlg.eye[0] - x, dlg.eye[2] - z);
    v3.set(dlg.aim, x, y - D * Math.tan(dlg.fov / 2) * 0.3, z);
    dlg.ay = dlg.aim[1];
  };
  const eye = v3.create();
  const aim = v3.create();
  // 今の構図から S の構図へ k だけ寄せる。見る先は10m先の点どうしで混ぜると、向きが途中で跳ばない
  const blend = (S, k, fov) => {
    const ax = S.aim[0] - S.eye[0];
    const ay = S.aim[1] - S.eye[1];
    const az = S.aim[2] - S.eye[2];
    const l = 10 / (Math.hypot(ax, ay, az) || 1);
    const vx = aim[0] - eye[0];
    const vy = aim[1] - eye[1];
    const vz = aim[2] - eye[2];
    for (let i = 0; i < 3; i++) eye[i] += (S.eye[i] - eye[i]) * k;
    aim[0] = eye[0] + vx + (ax * l - vx) * k;
    aim[1] = eye[1] + vy + (ay * l - vy) * k;
    aim[2] = eye[2] + vz + (az * l - vz) * k;
    return fov + (S.fov - fov) * k;
  };
  const talk = (dt, p, fov) => {
    const who = X.actors && X.actors.talkWith;
    const r = who && X.actors.get(who);
    // 別の人が話し出したら、その人の構図へ切り替える
    // 同じ人でも、主人公の立つ所が変わっていれば撮り直す(前の会話の場所から撮ると、背中や他人が映る)
    if (r && (dlg.who !== who || Math.hypot(p.x / 20 - dlg.px, p.y / 20 - dlg.pz) > 0.6)) {
      dlg.who = who;
      dlg.px = p.x / 20;
      dlg.pz = p.y / 20;
      setTalk(r, p);
    } else if (r) aimTalk(faceOf(r, p), 1 - Math.exp(-1.6 * dt));
    const on = !r && G.dialog && G.dialog.active && G.game.mode === 'dialog';
    if (!on) readK = false;
    else if (!readK) {
      readK = true;
      readOf = /看板|掲示|墓|碑|立て札/.test(G.dialog.speaker) ? findRead(p) : null;
      if (readOf) {
        dlg.who = readOf;
        setRead(readOf, p);
      }
    }
    const hold = r || (on && readOf);
    if (!hold && dlg.k < 0.01) dlg.who = null;
    dlg.k = clamp(dlg.k + (hold ? dt * 1.7 : -dt * 2.4), 0, 1);
    // 選択肢が並ぶ間は、板が下の6割を覆う。顔がその上に出るまで、見る先を下げる
    const low = G.dialog && G.dialog.choosing ? 1 : 0;
    dlg.low = (dlg.low || 0) + (low - (dlg.low || 0)) * Math.min(1, dt * 5);
    if (dlg.who) dlg.aim[1] = dlg.ay - (C.aspect < 1 ? 0.07 : 0.115) * dlg.low * Math.hypot(dlg.aim[0] - dlg.eye[0], dlg.aim[2] - dlg.eye[2]);
    return dlg.k ? blend(dlg, ease(dlg.k), fov) : fov;
  };

  // ======== 主の登場と最期(G.Boss.scene) ========
  // 主の斜め前の低い所から、体が収まる距離で見上げる。壁と木をよけて場所を選び、終わりに手もとへ戻る
  const stage = shot();
  const headP = v3.create();
  let stageOf = null; // 今映している場面
  let stageR = null;
  let stA = 0; // 主から見たカメラの方角
  let stTurn = 0; // 場面の間に回りこむ角度
  let stD = 5;
  let stY = 0;
  let stZ = 0; // 目を置く高さ
  let stO = 0; // 見る先の横のずれ(長い体の中ほどへ)
  let stTop = -1; // 体のてっぺん(足もとから)
  let stH = 0; // 主人公を半分だけ切らないための横のずれ
  let seeFor = null;
  let seeYaw = 0;
  const SIDES = [0.5, -0.5, 0.8, -0.8, 0.25, -0.25, 1.15, -1.15, 0, 1.6, -1.6];
  const SIDES_END = SIDES.concat(2.2, -2.2, 2.6, -2.6, 2.9, -2.9); // 最期は、倒れる体ごしに主人公を見る向きも試す
  let stHide = 0; // 登場の場面で、主人公を画面から外す
  Object.defineProperty(C, 'hideHero', { get: () => stHide * stage.k }); // actors.js が読む
  const setStage = (S, p) => {
    const W = X.world;
    const e = S.e;
    const r = X.actors && X.actors.get(e);
    if (!r) return false;
    stageR = r;
    const portrait = C.aspect < 1;
    const H = Math.max(0.95, r.height);
    const x1 = e.x / 20;
    const z1 = e.y / 20;
    const g1 = r.ground;
    stage.fov = portrait ? 0.92 : 0.7;
    const tv = Math.tan(stage.fov / 2);
    const wide = Math.max(H * 0.42, Math.min(r.radius * 0.62, H * 0.95));
    let D = Math.max((H * 0.5) / (tv * (portrait ? 0.5 : 0.62)), wide / (tv * C.aspect * 0.86));
    if (S.kind !== 'intro') D = Math.max(D * 1.12, 4.2); // 主人公も入る広さ
    D = clamp(D, 2.1, 15) + Math.min(r.radius, H) * 0.3;
    const a0 = Math.atan2(p.y / 20 - z1, p.x / 20 - x1);
    const near = Math.sign(Math.sin(Math.atan2(C.pos[2] - z1, C.pos[0] - x1) - a0)) || 1;
    let best = -1e9;
    const sides = S.kind === 'intro' ? SIDES : SIDES_END;
    const small = S.kind === 'intro' && H < 1.3; // 兎ほどの主は、地面すれすれから仰ぐ
    // 最期の場面の主人公は、少し下がって立つ(boss.js の残心)。下がったあとの場所で測る
    const back = S.kind === 'death' ? Math.max(0, (((S.e.radius || 14) + 34) / 20 - Math.hypot(p.x / 20 - x1, p.y / 20 - z1)) * 0.8) : 0;
    const px = p.x / 20 + Math.cos(a0) * back;
    const pz = p.y / 20 + Math.sin(a0) * back;
    stHide = 0;
    // 駆けてきた体は、骨の位置がまだ少し後ろに残っている。根もとのずれを引いて測る
    const w0 = r.I && r.I.wp;
    const late = w0 && Math.hypot(w0[0] - x1, w0[2] - z1) > 0.7;
    const bx = late ? w0[0] : x1;
    const bz = late ? w0[2] : z1;
    for (let i = 0; i < sides.length; i++)
      for (let u = 0; u < 8; u++) {
        const q = u & 3;
        const up = u > 3 ? 1 : 0; // 手前の岩ごしになる所では、高い所から見下ろす
        const a = a0 + sides[i] * near;
        const d = D * (1 - q * 0.2);
        let sc = -i * 0.35 - q * 1.6 - up * 2.4;
        const ex = x1 + Math.cos(a) * d;
        const ez = z1 + Math.sin(a) * d;
        const ey = Math.max(g1 + (small ? 0.5 : clamp(H * 0.3, 0.6, 1.5)) + up * (0.8 + d * 0.32), W.anyHeight(ex, ez) + (small ? 0.3 : 0.45));
        // 回りこむ先まで含めて、目のまわりに岩や壁が無いこと
        const tn = Math.sign(sides[i] * near) * 0.14;
        for (let o = -1; o <= 1; o++) {
          const b = a + o * tn * 1.0;
          const bx = x1 + Math.cos(b) * d;
          const bz = z1 + Math.sin(b) * d;
          if (blockAt(bx, ey, bz)) sc -= 6;
          for (let v = 0; v < 6; v++) if (blockAt(bx + Math.cos(v * 1.047) * 0.95, ey - 0.1, bz + Math.sin(v * 1.047) * 0.95)) sc -= 1.1;
        }
        // 主人公の背中が鼻先をふさがない
        const hx = px - ex;
        const hz = pz - ez;
        const hd = Math.hypot(hx, hz);
        const ha = Math.abs(wrap(Math.atan2(hz, hx) - Math.atan2(z1 - ez, x1 - ex)));
        if (hd < 3) sc -= (3 - hd) * 3.2;
        if (hd < d && ha < 0.3) sc -= (0.3 - ha) * 14;
        // 最期は、主人公が画面の縁で切れない。入るなら丸ごと、入らないなら外へ
        if (S.kind === 'death' && hd > 0.5) {
          const edge = ha < 1.4 ? (Math.tan(ha) + 0.5 / hd) / (tv * C.aspect) : 9; // 体の外側が画面のどこか(1=縁)
          const inner = ha < 1.4 ? (Math.tan(ha) - 0.5 / hd) / (tv * C.aspect) : 9;
          if (edge < 0.96) sc += hd > d ? 2.2 : 0.8;
          else if (inner < 1.05) sc -= 7;
          const over = ((g1 + 1.9 - ey) / hd - (g1 + H * 0.5 - ey) / d) / tv; // 頭が上の幕に隠れるか
          if (inner < 1.05 && over > 0.74) sc -= 2 + Math.min(6, (over - 0.74) * 12);
        }
        for (let t = 0; t < 0.92; t += 0.1) {
          const x = ex + (x1 - ex) * t;
          const z = ez + (z1 - ez) * t;
          const yy = ey + (g1 + H * 0.55 - ey) * t;
          const o = 0.95 / d;
          if (blockAt(x, yy, z)) sc -= 3;
          if (blockAt(x, ey + (g1 + Math.max(H * 0.12, 0.36) - ey) * t, z)) sc -= 1.2; // 足もとまで見える
          if (blockAt(x - (z1 - ez) * o, yy, z + (x1 - ex) * o)) sc -= 0.8;
          if (blockAt(x + (z1 - ez) * o, yy, z - (x1 - ex) * o)) sc -= 0.8;
          const c = W.tileAt(x, z);
          if (c === 'T') sc -= 5 + 3 * (1 - t); // 主のすぐ手前の幹は、体をまるごと隠す
          else if (W.tileAt(x - (z1 - ez) * o * 0.55, z + (x1 - ex) * o * 0.55) === 'T' || W.tileAt(x + (z1 - ez) * o * 0.55, z - (x1 - ex) * o * 0.55) === 'T') sc -= 2.2;
          else if (t < 0.55 && (W.tileAt(x - (z1 - ez) * o, z + (x1 - ex) * o) === 'T' || W.tileAt(x + (z1 - ez) * o, z - (x1 - ex) * o) === 'T')) sc -= 1.6 * (1 - t); // 太い幹が画面を割らないように
        }
        // 長い体が画面の横からはみ出さない。はみ出すなら頭を優先して、見る先をずらす
        const wp = r.I && r.I.wp;
        let lo = 0;
        let hi = 0;
        let off = 0;
        if (wp) {
          const rx = -Math.sin(a);
          const rz = Math.cos(a);
          for (let i = 3; i < wp.length; i += 3) {
            const v = (wp[i] - bx) * rx + (wp[i + 2] - bz) * rz;
            if (Math.abs(v) > 9) continue; // まだ置かれていない骨
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
          const room = Math.tan(stage.fov / 2) * C.aspect * d * 0.84;
          const half = (hi - lo) / 2;
          off = (hi + lo) / 2;
          if (X.actors.headOf(r, headP)) {
            const v = (headP[0] - bx) * rx + (headP[2] - bz) * rz;
            off = clamp(off, v - room * 0.6, v + room * 0.6);
          }
          sc -= Math.max(0, half - room) * 3.2;
        }
        if (sc <= best) continue;
        best = sc;
        stA = a;
        stO = off;
        stTurn = Math.sign(sides[i] * near) * (S.kind === 'death' ? 0.1 : 0.2);
        stHide = S.kind === 'intro' && hd < d + 1.2 && ha < Math.atan(tv * C.aspect) + 0.5 / Math.max(0.6, hd) + 0.1 ? 1 : 0;
        stD = d;
        stZ = ey;
      }
    stY = g1 + H * 0.5;
    return true;
  };
  const present = (dt, p, fov) => {
    const S = G.Boss && G.Boss.scene;
    C.star = null;
    if (!S || still()) {
      stageOf = null;
      stHide = 0;
      return fov;
    }
    if (stageOf !== S) {
      stageOf = S;
      stageR = null;
      stTop = -1;
      stH = 0;
    }
    if (!stageR && !setStage(S, p)) return fov;
    const r = stageR;
    const u = clamp(S.t / S.dur, 0, 1);
    const g = r.ground;
    // 頭の動きを半ばだけ追う(伸び上がれば見上げ、倒れれば沈む)
    let want = g + r.height * 0.5 + r.hover * 0.8;
    let tall = 0; // 伸び上がった頭の高さ
    if (X.actors.headOf(r, headP)) {
      want = g + Math.max(r.height * 0.22, (want - g) * 0.45 + (headP[1] - g) * (S.kind === 'death' ? 0.45 : 0.4));
      tall = headP[1] - g + (C.aspect < 1 ? 0.35 : 0.6) * Math.min(2, r.height * 0.4);
    }
    stY += (want - stY) * Math.min(1, dt * 3);
    // 角や翼も入れた体のてっぺん。上下の幕と名の帯の間に、足もとからここまでを収める(岩が背中にあっても下がる)
    let top = Math.max(tall, r.height * 0.9);
    const wp = r.I && r.I.wp;
    if (wp) for (let i = 0; i < wp.length; i += 3) if (Math.hypot(wp[i] - r.x, wp[i + 2] - r.z) < 7 && wp[i + 1] - g < 12) top = Math.max(top, wp[i + 1] - g + 0.12 * Math.min(3, r.height));
    stTop = stTop < 0 ? top : stTop + (top - stTop) * Math.min(1, dt * (top > stTop ? 7 : 2));
    const intro = S.kind === 'intro';
    const nt = C.aspect < 1 ? 0.78 : 0.74; // 幕のすぐ下(画面の中心からの割合)
    const nb = intro ? (C.aspect < 1 ? -0.34 : -0.52) : -0.68;
    const fits = Math.min(14, stTop / (Math.tan(stage.fov / 2) * (nt - nb)) + Math.min(1.2, r.radius * 0.3)) / 0.95;
    if (fits > stD) stD += (fits - stD) * Math.min(1, dt * 7);
    const a = stA + stTurn * (0.7 - u * 1.4);
    const d = stD * (S.kind === 'death' ? 0.94 + 0.1 * u : 1.1 - 0.16 * ease(u));
    const tv = Math.tan(stage.fov / 2);
    const portrait = C.aspect < 1;
    {
      // 頭も胴も横へはみ出させない。場面の間も、なめらかに追う
      const room = tv * C.aspect * d * 0.84;
      const v = tall ? (r.x - headP[0]) * Math.sin(a) + (headP[2] - r.z) * Math.cos(a) : 0;
      const near1 = Math.max(room * 0.25, Math.min(room * 0.6, room - 0.22 * r.height - 0.45)); // 鼻先と角のぶん
      let to = clamp(stO, -room * 0.75, room * 0.75);
      if (Math.abs(v) < 9) to = clamp(to, v - near1, v + near1);
      stO += (to - stO) * Math.min(1, dt * 6);
    }
    v3.set(stage.eye, r.x + Math.cos(a) * d, stZ, r.z + Math.sin(a) * d);
    // 目の前の岩は沈める(消しきるまでは、その上へ逃げておく)
    const g2 = X.world.anyHeight(stage.eye[0], stage.eye[2]);
    cutOn = true;
    cutT = 0.35;
    stage.eye[1] = Math.max(stZ, g2 + (Math.min(g2, g + 0.1) - g2) * cut + 0.4);
    // 主人公は、入れるなら体ごと入れ、入らないなら端に半分だけ残さない
    {
      const hx = p.x / 20 - stage.eye[0];
      const hz = p.y / 20 - stage.eye[2];
      const dh = -(hx * Math.cos(a) + hz * Math.sin(a));
      if (dh > 0.8) {
        const wd = tv * C.aspect;
        const n = ((hz * Math.cos(a) - hx * Math.sin(a)) / dh - stO / d) / wd;
        const nw = 0.55 / (dh * wd);
        const q = Math.abs(n);
        let to = 0;
        if (q < 1 + nw && q > 1 - nw) to = q + nw - 0.97 < 0.4 ? q + nw - 0.97 : q - nw - 1.03;
        stH += (Math.sign(n) * to * wd * d - stH) * Math.min(1, dt * 4);
      }
    }
    // 名の帯が下に出るので、体は画面の中ほどより上へ
    let aimY = stY - (intro ? (portrait ? 0.2 : 0.14) : 0.05) * tv * d;
    aimY = Math.max(aimY, stage.eye[1] + d * Math.tan(Math.atan2(g + stTop - stage.eye[1], d) - Math.atan(nt * tv)));
    v3.set(stage.aim, r.x - Math.sin(a) * (stO + stH), aimY, r.z + Math.cos(a) * (stO + stH));
    stage.k = Math.min(clamp(S.t / 0.42, 0, 1), clamp((S.dur - S.t) / 0.55, 0, 1));
    if (stage.k > 0.4) C.star = { x: r.x, y: g, z: r.z, h: Math.max(0.8, r.height + r.hover), r: Math.min(r.radius, 1.6) };
    return blend(stage, ease(stage.k), fov);
  };

  // 場面が終わったあとに主を見る向き。主人公からも主からも、間に岩や碑が立たない角度を選ぶ
  const freeYaw = (px, py, pz, boss) => {
    const bx = boss.x / 20;
    const bz = boss.y / 20;
    const a0 = Math.atan2(bz - pz, bx - px);
    const list = X.props && X.props.stats.list ? X.props.stats.list() : [];
    const e = [0, 0, 0];
    let best = 1e9;
    let to = a0;
    for (const o of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1]) {
      const a = a0 + o;
      v3.set(e, px - Math.cos(a) * 5.6, py + 3, pz - Math.sin(a) * 5.6);
      let c = Math.abs(o) * 1.4;
      for (let t = 0.05; t < 0.95; t += 0.06) {
        const x = e[0] + (bx - e[0]) * t;
        const z = e[2] + (bz - e[2]) * t;
        const y = e[1] + (py + 1.1 - e[1]) * t;
        if (blockAt(x, y, z)) c += 0.6;
        if (X.world.tileAt(x, z) === 'T') c += 0.8;
        if (blockAt(e[0] + (px - e[0]) * t, e[1] + (py + 1 - e[1]) * t, e[2] + (pz - e[2]) * t)) c += 0.35;
      }
      for (const q of list)
        if (q.half[1] > 0.6 && q.r < 12 && Math.hypot(q.c[0] - px, q.c[2] - pz) < 14 && cross(bx, py + 1, bz, 0.8, q.c[0], q.c[1], q.c[2], q.half[0] + 0.3, q.half[1], q.half[2] + 0.3, 0, e)) c += 2.2;
      if (c < best) {
        best = c;
        to = a;
      }
    }
    return to;
  };

  // ======== 戦い: 相手と主人公を並べて見せる ========
  // 気にかける相手は、いま狙っている敵。いなければ、向かってくる中でいちばん近い敵。ころころ変えない
  const FOE_R = 190; // この距離(px)までの相手
  const PACK = 5;
  const pack = []; // 近くの、こちらに気づいている敵(近い順)
  let foe = null;
  let foeK = 0;
  let foeHold = 0; // 相手を替えるまで待つ秒
  let side = 0; // 相手を主人公の右(1)と左(-1)のどちらに見せているか
  let gx = 0; // 見る先のずれ(m)
  let gz = 0;
  const watchFoe = (dt, p) => {
    pack.length = 0;
    foeHold -= dt;
    let bd = FOE_R;
    let best = null;
    if (!p.dead)
      for (const e of G.world.entities) {
        if (e.kind !== 'enemy' || e.dead || e.burrowed || !e.aggro) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d > FOE_R) continue;
        e._cam = d;
        let i = Math.min(pack.length, PACK);
        for (; i > 0 && pack[i - 1]._cam > d; i--) if (i < PACK) pack[i] = pack[i - 1];
        if (i < PACK) pack[i] = e;
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
    const aimed = p.aim && !p.aim.dead && !p.aim.burrowed && p.playT - (p.aimAt || -9) < 2 && Math.hypot(p.aim.x - p.x, p.aim.y - p.y) < FOE_R * 1.2 ? p.aim : null;
    if (aimed) best = aimed;
    if (foe && (foe.dead || foe.burrowed || !best || Math.hypot(foe.x - p.x, foe.y - p.y) > FOE_R * 1.2)) {
      foe = null;
      foeHold = Math.min(foeHold, 0.25);
    }
    if (best && best !== foe && foeHold <= 0) {
      foe = best;
      foeHold = 0.9;
      foeK = Math.min(foeK, 0.25);
    }
    foeK = foe ? Math.min(1, foeK + dt * 1.8) : Math.max(0, foeK - dt * 2);
    return foe;
  };

  // 主を映すのは、主と戦っている間だけ。ほかの相手へ斬りかかっている間は、その相手を映す(主も近ければ pack として入る)。
  // 主の触手・分身・機馬は主のうち。何度も出会う小さな主(頭目など)は、近くへ来るまで追わない
  let otherT = 0; // 主のほかの相手と戦っている残り秒
  let onBoss = false;
  Object.defineProperty(C, 'onBoss', { get: () => onBoss });
  C.framesBoss = (dt, p, boss, seen) => {
    const kin = e => e === boss || e.master === boss || e.rider === boss;
    otherT = boss && seen && seen === p.aim && !kin(seen) ? 1.6 : Math.max(0, otherT - dt);
    if (!boss || boss.dead || p.dead) return (onBoss = false);
    const spec = G.Boss && G.Boss.spec(boss);
    const d = Math.hypot(boss.x - p.x, boss.y - p.y);
    const mine = !!seen && kin(seen);
    return (onBoss = d < 500 && (mine || (otherT <= 0 && d < (spec && spec.lite ? (onBoss ? 300 : 250) : 500))));
  };

  // ======== 主人公の足もとから相手の頭までを収める距離と向き ========
  // 角度は下向きが正。上は体力の帯、下はボタンに隠れるので、その分だけ内側で考える
  const FIT = { d: 6, look: 0.3 };
  let fitH = 2; // 収めたい高さ(なめらかに追う)
  const fit = (D, H, pitch, th, base, most, half, portrait, wide = 0) => { // wide: 横に収めたい幅の半分(m)
    const top = half * (portrait ? 0.6 : 0.66);
    const low = half * (portrait ? 0.46 : 0.64);
    const cp = Math.cos(pitch);
    const sn = Math.sin(pitch);
    let d = base;
    let a = 0;
    let b = 0;
    for (; d < most; d += 0.4) {
      const yc = th + d * sn;
      a = Math.atan2(yc - H, d * cp + D);
      b = Math.atan2(yc, d * cp);
      if (b - a <= top + low && d + D >= wide / (Math.tan(half) * C.aspect * 0.9)) break;
    }
    FIT.d = d;
    // 足もとが切れないことを優先し、残りで頭を入れる
    FIT.look = Math.max(b - low, Math.min(pitch * (portrait ? 0.88 : 0.72), a + top));
    return FIT;
  };

  const dir = v3.create();
  const up = [0, 1, 0];
  C.update = (dt, w, h) => {
    const p = G.player;
    const W = X.world;
    C.cssW = w;
    C.w = w;
    C.h = h;
    C.aspect = w / h;
    clock += dt;
    const portrait = C.aspect < 1;
    const px = p.x / 20;
    const pz = p.y / 20;
    const mvx = px - lx;
    const mvz = pz - lz;
    const sp = dt > 0 ? Math.hypot(mvx, mvz) / dt : 0;
    lx = px;
    lz = pz;
    if (sp > 60) first = true; // 瞬間移動
    idle += dt;

    // --- 主人公を、わずかに遅れて追う ---
    // 跳躍: 体の高さの半分ほどだけ追う(体が画面の中で跳ねて見えるように)
    const body = X.actors && X.actors.get(p);
    const hop = body ? body.hover * 0.55 : p.airborne ? Math.sin(clamp(1 - p.jumpT / 0.55, 0, 1) * PI) * 0.7 : 0;
    const gy = W.standAt(px, pz) + hop;
    if (first) {
      ty = gy;
      fx = px;
      fz = pz;
      yawV = 0;
      lift = 0;
    } else {
      ty += (gy - ty) * Math.min(1, dt * 7);
      // 戦いの回避では体だけが画面の中を滑り、相手は写ったままにする(カメラはあとから追いつく)
      const slip = p.dodgeT > 0 && fightK > 0.3 && !still() ? 1 : 0;
      loose += (slip - loose) * Math.min(1, dt * (slip ? 24 : 3.2));
      const k = Math.min(1, dt * (11 - 7.5 * loose));
      fx += (px - fx) * k;
      fz += (pz - fz) * k;
      const lag = Math.hypot(px - fx, pz - fz);
      const most = clamp(dist * (0.15 + 0.07 * loose), 0.15, 0.85 + 0.45 * loose); // 寄っている時に遅れると、画面からはみ出す
      if (lag > most) {
        fx = px + ((fx - px) * most) / lag;
        fz = pz + ((fz - pz) * most) / lag;
      }
    }
    run += ((sp > 5.2 && sp < 40 ? 1 : 0) - run) * Math.min(1, dt * 2.2);

    // --- いまの状況 ---
    const boss = G.world.bossActive;
    fightT -= dt;
    const seen = watchFoe(dt, p);
    const bossOn = C.framesBoss(dt, p, boss, seen);
    if (seen) fightT = 1.4;
    alertT -= dt;
    if (alertT <= 0) alertR = 0;
    bossK += ((bossOn ? 1 : 0) - bossK) * Math.min(1, dt * 1.6);
    fightK += ((fightT > 0 || seen ? 1 : 0) - fightK) * Math.min(1, dt * (fightT > 0 || seen ? 2 : 0.7));
    alertK += ((alertT > 0 ? 1 : 0) - alertK) * Math.min(1, dt * (alertT > 0 ? 3.2 : 0.9));
    const inside = !!(G.world.zone && G.world.zone.indoor);

    duel = bossOn && !boss.burrowed && X.actors ? X.actors.get(boss) : null;

    // --- 自動で向きを直す(指で回した直後は触らない) ---
    let turn = 0; // 望む回る速さ
    const staged = !!(G.Boss && G.Boss.scene);
    const slim = bossOn && G.Boss && G.Boss.slim(boss); // 人ほどの大きさの主は、真後ろから見ると主人公に隠れる
    if (staged && boss) {
      // 登場の場面の裏で、手もとのカメラを主の方へ向けておく
      if (seeFor !== G.Boss.scene && G.Boss.scene.t > 0.75) {
        seeFor = G.Boss.scene;
        seeYaw = freeYaw(px, ty, pz, boss);
      }
      const e = wrap((seeFor === G.Boss.scene ? seeYaw : Math.atan2(boss.y - p.y, boss.x - p.x)) - C.yaw);
      if (slim) side = portrait ? -1 : 1; // 縦持ちは右手にボタンが並ぶので、主を左に見せる
      turn = clamp((e - (slim ? side * 0.26 : 0)) * 4, -5, 5);
    } else if (slim) {
      if (idle > 0.8) {
        const ex = (boss.x - p.x) / 20;
        const ez = (boss.y - p.y) / 20;
        const D = Math.max(0.6, Math.hypot(ex, ez));
        const e = wrap(Math.atan2(ez, ex) - C.yaw);
        const most = clamp(Math.asin(Math.min(1, ((portrait ? 0.2 : 0.42) * (dist + D)) / D)), 0.3, 0.95);
        const least = Math.min(Math.asin(Math.min(0.62, 1.05 / D)), most - 0.12);
        if (portrait) {
          if (side < 0 ? e > 0.9 && e < 2.4 : e < 0.45 || !side) side = -side || -1; // 右はボタンの下になるので、左に見せ続ける
        } else if (!side || (e * side < -0.24 && Math.abs(e) < 2.4)) side = Math.sign(e) || 1;
        const s = e * side;
        const over = s > most ? s - most : s < least ? s - least : 0;
        const close = D < 3;
        // 間近では振り回さない。画面から出た時だけ、少し速く追う
        const lost = clamp((s - C.hfov * 0.42) * 2.5, 0, 1);
        turn = side * Math.sign(over) * Math.min(over > 0 ? (close ? 1 + 1.2 * lost : 2.4) : (close ? 0.7 : 1) + (portrait && s < 0 ? 0.9 : 0), Math.abs(over) * (2.6 + 3 * lost));
      }
    } else if (bossOn && Math.hypot(boss.x - p.x, boss.y - p.y) < 60) {
      // 体が重なるほど近い間は振り回さない。背中側へ回られた時だけ、ゆっくり向き直る
      // 長い体は芯より頭が大事なので、芯と頭の中ほどを見る
      let bx = boss.x / 20;
      let bz = boss.y / 20;
      const r = X.actors && X.actors.get(boss);
      if (r && X.actors.headOf(r, headP)) {
        bx = (bx + headP[0]) / 2;
        bz = (bz + headP[2]) / 2;
      }
      const D = Math.hypot(bx - px, bz - pz);
      const e = wrap(Math.atan2(bz - pz, bx - px) - C.yaw);
      const over = Math.abs(e) - (D < 1 ? 1.1 : portrait ? 0.5 : 0.75);
      if (over > 0 && idle > 0.8) turn = Math.sign(e) * Math.min(1.2, over * 2);
    } else if (bossOn && idle > 0.8) {
      const D = Math.hypot(boss.x - p.x, boss.y - p.y) / 20;
      const e = wrap(Math.atan2(boss.y - p.y, boss.x - p.x) - C.yaw);
      // 画面の中央から外れてよい角度。遠いほど狭い
      const free = clamp(((portrait ? 0.1 : 0.2) * (dist + D)) / Math.max(D, 0.8), 0.1, 0.6);
      const over = Math.abs(e) - free;
      if (over > 0) turn = Math.sign(e) * Math.min(2.4, over * 3);
    } else if (seen && idle > 0.9) {
      const ex = (seen.x - p.x) / 20;
      const ez = (seen.y - p.y) / 20;
      const D = Math.max(0.6, Math.hypot(ex, ez));
      const e = wrap(Math.atan2(ez, ex) - C.yaw);
      // 相手を体ひとつぶん横に出す角度。近いほど大きく振る。画面の横からはみ出すほどには振らない
      const most = clamp(Math.asin(Math.min(1, ((portrait ? 0.24 - 0.09 * clamp((D - 3) / 4, 0, 1) : 0.5) * (dist + D)) / D)), portrait ? 0.24 : 0.32, 0.95);
      const least = Math.min(Math.asin(Math.min(0.62, 0.95 / D)), most - 0.12);
      if (!side || (e * side < -0.24 && Math.abs(e) < 2.4)) side = Math.sign(e) || 1;
      const s = e * side;
      const over = s > most ? s - most : s < least ? s - least : 0;
      // 逃げている間は向けない(スティックの向きが勝手に曲がってしまうため)。歩いている間は半分の速さで
      const flee = sp > 2 && !(p.dodgeT > 0) && mvx * ex + mvz * ez < 0;
      // 横へかわして相手が画面から出た時だけ、少し速く追う
      const lost = clamp((s - C.hfov * 0.42) * 2.5, 0, 1);
      if (!flee) turn = side * Math.sign(over) * Math.min(over > 0 ? 1.4 + 1.1 * lost : 0.8, Math.abs(over) * (2.4 + 4 * lost)) * Math.max(foeK, lost) * (sp > 2 && !lost ? 0.55 : 1);
    } else if (idle > 1.1 && sp > 1.2 && sp < 40) {
      const e = wrap(Math.atan2(mvz, mvx) - C.yaw);
      turn = Math.sign(e) * Math.sin(Math.min(Math.abs(e), PI)) * ease(clamp((idle - 1.1) / 1.2, 0, 1)) * 1.15;
    }
    yawV += (turn - yawV) * Math.min(1, dt * 7);
    if (idle > 0 && idle < 0.5) {
      // 指を離したあとの惰性
      C.yaw += glide * dt * 0.5;
      C.pitch = clamp(C.pitch + glideP * dt * 0.5, -0.12, 0.95);
    }
    glide *= Math.exp(-11 * dt);
    glideP *= Math.exp(-11 * dt);
    C.yaw = wrap(C.yaw + yawV * dt);
    if (idle > 2.5 && sp > 1.2) C.pitch += ((inside ? 0.4 : portrait ? 0.2 : 0.19) - C.pitch) * Math.min(1, dt * 0.5);

    // --- 見下ろす角度: 戦いでは高く。指で決めた角度がもっと高ければ、それを尊重する ---
    const beat = G.BeatInfo && G.BeatInfo.active && bossOn;
    let goal = 0;
    if (fightK > 0.02 || seen) goal = portrait ? 0.5 : 0.42;
    if (bossOn) goal = portrait ? 0.4 : 0.34;
    if (alertT > 0) goal = Math.max(goal, (portrait ? 0.46 : 0.42) + 0.035 * alertR);
    if (beat) goal = 0.6;
    const wantK = goal && idle > 1.2 ? 1 : idle < 0.2 ? sitK : 0;
    if (goal) sit += (goal - sit) * Math.min(1, dt * 2.4);
    sitK += (wantK - sitK) * Math.min(1, dt * (wantK > sitK ? 1.9 : 0.75));
    const pitch0 = C.pitch + Math.max(0, sit - C.pitch) * sitK;

    // --- 距離と画角 ---
    // ふだんは目を低く、画角を広く。戦いとボスでは高く
    const calm = (1 - fightK) * (1 - bossK) * (inside ? 0 : 1);
    const th = (portrait ? 1.45 : 1.42) + 0.12 * bossK - 0.14 * calm;
    // 見切り: ひと息だけ寄って、すぐ戻る
    focus += ((p.focusT > 0.15 ? 1 : 0) - focus) * Math.min(1, dt * (p.focusT > 0.15 ? 14 : 5));
    const vf = (portrait ? 1.08 : 0.9) + (0.055 * run + 0.045 * calm) * (1 - bossK) - (still() ? 0 : 0.07 * focus);
    let d1 = inside ? 4.4 : portrait ? 5.4 : 5.1;
    d1 *= 1 + 0.07 * run + 0.06 * fightK + 0.028 * alertK * alertR;
    // 縦持ちは下の3割がボタンなので、主人公をその上に置く
    // 危険の円が横にはみ出すなら、入るまで引く
    const seeR = alertK * (Math.min(alertR || lastR, 3.4) / (Math.tan(vf / 2) * C.aspect)) * 0.96;
    if (alertR) lastR = alertR;
    d1 = Math.max(d1, Math.min(seeR, 9.4));
    let look1 = pitch0 > 0 ? pitch0 * (portrait ? 0.84 : 0.64 + 0.1 * sitK) : pitch0;
    // --- 近くの敵が全員入るまで引き、見る先を敵の側へ寄せる(ボス戦は下の fit が受け持つ) ---
    let wx = 0;
    let wz = 0;
    if (!bossOn && pack.length && !inside) {
      const c0 = Math.cos(C.yaw);
      const s0 = Math.sin(C.yaw);
      let tw = 0;
      for (const e of pack) {
        const w0 = (e === seen ? 2.2 : 1) / (1 + (e._cam / 90) ** 2);
        wx += (e.x / 20 - px) * w0;
        wz += (e.y / 20 - pz) * w0;
        tw += w0;
      }
      wx *= 0.42 / tw;
      wz *= 0.42 / tw;
      const l = Math.hypot(wx, wz);
      const cap = portrait ? 1.1 : 1.5;
      if (l > cap) {
        wx *= cap / l;
        wz *= cap / l;
      }
      const half = Math.tan(vf / 2) * C.aspect * (portrait ? 0.8 : 0.66);
      const far1 = portrait ? 8.6 : 7.6;
      for (const e of pack) {
        if (e._cam > 130 && e !== seen) continue;
        const ax = e.x / 20 - px - wx;
        const az = e.y / 20 - pz - wz;
        const a1 = ax * c0 + az * s0; // 奥行き
        const b1 = Math.abs(az * c0 - ax * s0) + 0.35; // 横のずれ
        d1 = Math.max(d1, Math.min(far1, Math.max(b1 / half - a1, 3.1 - a1)));
      }
      // 主人公の足もとが、ボタンにかからない高さに来る向き
      const feet = Math.atan2(th + d1 * Math.sin(pitch0), d1 * Math.cos(pitch0));
      const low = Math.atan(Math.tan(vf / 2) * (portrait ? 0.42 : 0.5));
      look1 += (Math.max(look1, feet - low) - look1) * fightK;
    }
    const gk = first ? 1 : Math.min(1, dt * (pack.length ? 2.6 : 1.6));
    gx += (wx - gx) * gk;
    gz += (wz - gz) * gk;
    if (bossOn) {
      const r = body && X.actors.get(boss);
      const D = Math.hypot(boss.x - p.x, boss.y - p.y) / 20;
      let tall = clamp(r ? r.height + r.hover + r.ground - ty : boss.r / 8, 1, 6.5);
      // 首を伸び上げた時は、その頭が入るまで引く
      if (r && X.actors.headOf(r, headP)) tall = clamp(Math.max(tall * 0.85, headP[1] - ty + 0.55), 1, 7.5);
      fitH = first ? tall : fitH + (tall - fitH) * Math.min(1, dt * (tall > fitH ? 4 : 1.2));
      const H = fitH;
      // 縦の画面で山のような主と向き合う時は、体の幅まで入るように、もう一段引く
      const q = portrait && G.Boss && G.Boss.spec(boss);
      const girth = q && q.core > 60 ? q.core / 20 + 1.2 : 0;
      const e = wrap(Math.atan2(boss.y - p.y, boss.x - p.x) - C.yaw);
      fit(D * (girth ? Math.max(0, Math.cos(e)) : 1), H, pitch0, th, clamp(d1, 6.2, 10), girth ? 12.8 : portrait ? 11 : 10.6, vf / 2, portrait, girth && girth + D * Math.min(1, Math.abs(Math.sin(e))) * 0.7);
      d1 = FIT.d;
      look1 = FIT.look;
    }
    if (first) {
      wantD = d1;
      look = look1;
    } else {
      wantD += (d1 - wantD) * Math.min(1, dt * (d1 > wantD ? (alertT > 0 ? 4 : 1.7 + 1.6 * fightK) : 1.7 - 0.6 * fightK));
      look += (look1 - look) * Math.min(1, dt * (idle < 0.3 ? 14 : 4));
    }

    // --- 新しい土地に着いた時: 高く遠い所から、ひと息で背後へ降りてくる ---
    let far = 0;
    if (arrive < 1) {
      arrive = Math.min(1, arrive + dt / (sp > 1.2 || idle < 0.2 || p.attackT > 0 ? 0.7 : 2.3));
      far = 1 - ease(ease(arrive) * 0.5 + arrive * 0.5);
    }
    const yaw = C.yaw + 0.42 * far;
    const base = pitch0 + (portrait ? 0.34 : 0.28) * far;
    const want = wantD * zoom * (1 + 0.95 * far);

    // --- 崖や家にぶつかる前に、なめらかに寄る ---
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    // 相手へ寄せるずれと遅れを足しても、主人公が画面の横からはみ出さないように止める
    // 壁ぎわで寄っている間は、ずらすと主人公が足もとへ落ちるので、ずれも縮める
    const lag1 = clamp((dist - 2.4) / 2.6, 0.1, 1);
    const ox = fx + gx * lag1 - px;
    const oz = fz + gz * lag1 - pz;
    const lat = oz * cy - ox * sy;
    // 縦持ちの右下にはボタンが並ぶ。右へかわした主人公が、その下へ潜りこまないように止める
    const most1 = dist * (portrait ? (lat < 0 ? 0.085 : 0.165) : 0.3);
    const over1 = Math.abs(lat) > most1 ? lat - Math.sign(lat) * most1 : 0;
    v3.set(C.target, px + ox + sy * over1, ty + th, pz + oz - cy * over1);
    // 背後に壁: まず寄る。least より寄ると体と敵が画面に収まらないので、そこからは浅く持ち上げ、
    // それでも足りなければ壁のほうを消して、離れたまま写す(真上から見下ろさない)
    const least = Math.min(want, (inside ? 2.8 : 3.3) + 0.9 * fightK + 1.6 * bossK);
    const room = least;
    let goalC = 0;
    let got = reach(C.target, -cy * Math.cos(base), Math.sin(base), -sy * Math.cos(base), want);
    if (got < room)
      for (let a = 0.13; a < 0.27 && base + a < 1.1; a += 0.13) {
        const q = Math.cos(base + a);
        const f = reach(C.target, -cy * q, Math.sin(base + a), -sy * q, room);
        if (f > got + 0.2) {
          got = f;
          goalC = a;
        }
        if (f >= room) break;
      }
    climb = first ? goalC : climb + (goalC - climb) * Math.min(1, dt * (goalC > climb ? 6 : 2.2));
    const pitch = base + climb;
    const cp = Math.cos(pitch);
    const sn = Math.sin(pitch);
    v3.set(dir, -cy * cp, sn, -sy * cp);
    const open = reach(C.target, dir[0], dir[1], dir[2], want);
    if (!C.star && (open < least - 0.05 || (!first && veiled(C.pos, px, ty, pz)))) {
      cutOn = true;
      cutT = 0.35;
    } else if (open > Math.min(want, least + 0.5) - 0.02 && (cutT -= dt) <= 0) cutOn = false;
    cut = first ? +cutOn : clamp(cut + (cutOn ? dt * 5 : -dt * 3), 0, 1);
    const free = cutOn ? Math.max(open, least) : open;
    // 左右へ少し振った先が塞がっていたら、当たる前から少しずつ寄せておく
    let soft = free;
    if (free >= want - 0.01)
      for (let s = -1; s <= 1; s += 2) {
        const c1 = Math.cos(yaw + s * 0.3);
        const s1 = Math.sin(yaw + s * 0.3);
        const f = reach(C.target, -c1 * cp, sn, -s1 * cp, want);
        soft = Math.min(soft, want + (f - want) * 0.4);
      }
    soft = Math.min(soft, outOfVeil(C.target, dir[0], dir[2], free));
    if (first) dist = soft;
    else if (dist > free) dist += (free - dist) * Math.min(1, dt * 15);
    else dist += (soft - dist) * Math.min(1, dt * (soft < dist ? 4 : 2.4));
    C.dist = dist;
    v3.mad(eye, C.target, dir, dist);
    const goalS = lean(C.target, dir[0], dir[1], dir[2], dist) * Math.min(0.95, dist * 0.24) * (1 - cut);
    slide = first ? goalS : slide + (goalS - slide) * Math.min(1, dt * 4.5);
    const dl = Math.hypot(dir[0], dir[2]) || 1;
    const nx = -dir[2] / dl;
    const nz = dir[0] / dl;
    eye[0] += nx * slide;
    eye[2] += nz * slide;
    const veer = slide / Math.max(1.4, dist * dl);
    // 地面へ潜らない。持ち上げは素早く、下ろすのはゆっくり
    const g1 = W.anyHeight(eye[0], eye[2]);
    const need = Math.max(0, g1 + (Math.min(g1, ty + 0.1) - g1) * cut + 0.42 - eye[1]);
    lift = first ? need : lift + (need - lift) * Math.min(1, dt * (need > lift ? 16 : 3));
    eye[1] += Math.max(lift, need * 0.7);

    // 見る向き: 実際の目の高さから求め直す(持ち上がっても主人公が画面から落ちない)
    const real = Math.atan2(eye[1] - C.target[1], Math.hypot(eye[0] - C.target[0], eye[2] - C.target[2]) || 0.01);
    let down = look + (base - pitch0) * 0.72 + climb * 0.95 + (real - pitch) * 0.8;
    // 主人公の足もとが、下のボタンと技の枠にかからない高さに来るまで見下ろす。戦いの間はさらに上へ
    const feet1 = Math.atan2(eye[1] - ty, Math.max(0.6, (px - eye[0]) * cy + (pz - eye[2]) * sy));
    const low1 = (portrait ? 0.46 - 0.03 * fightK : 0.62 - 0.1 * fightK * (1 - bossK)) * Math.tan(vf / 2);
    down = Math.max(down, Math.min(feet1 - Math.atan(low1), down + 0.5));
    const q = Math.cos(down);
    aim[0] = eye[0] + (cy - nx * veer) * q * 10;
    aim[1] = eye[1] - Math.sin(down) * 10;
    aim[2] = eye[2] + (sy - nz * veer) * q * 10;
    let fov = vf;
    fov = present(dt, p, fov);
    fov = talk(dt, p, fov);

    // --- 揺れと衝撃 ---
    trauma = Math.max(0, trauma - dt * 2.3);
    const step = Math.min(dt, 0.033);
    for (let i = 0; i < 3; i++) {
      kv[i] += (-420 * ko[i] - 27 * kv[i]) * step;
      ko[i] += kv[i] * step;
    }
    const sh = trauma * trauma * (1 - 0.8 * dlg.k);
    const sx = wave(clock, 0) * sh;
    const sv = wave(clock, 2.1) * sh;
    eye[0] += ko[0] - sy * sx * 0.035;
    eye[1] += ko[1] + sv * 0.03;
    eye[2] += ko[2] + cy * sx * 0.035;
    aim[0] += ko[0] * 0.4 - sy * sx * 0.11;
    aim[1] += ko[1] * 0.4 + sv * 0.1;
    aim[2] += ko[2] * 0.4 + cy * sx * 0.11;

    v3.copy(C.pos, eye);
    let tx = aim;
    if (C.override) {
      v3.copy(C.pos, C.override.pos);
      tx = C.override.target;
      v3.copy(C.target, tx);
      fov = C.override.fov || vf;
    }
    first = false;
    C.fov = fov;
    C.f = 1 / Math.tan(fov / 2);
    C.hfov = 2 * Math.atan(Math.tan(fov / 2) * C.aspect);
    m4.lookAt(C.view, C.pos, tx, up);
    m4.perspective(C.proj, fov, C.aspect, C.near, C.far);
    m4.mul(C.viewProj, C.proj, C.view);
    m4.invert(C.inv, C.viewProj);
    C.fwd[0] = -C.view[2];
    C.fwd[1] = -C.view[6];
    C.fwd[2] = -C.view[10];
  };
})();
