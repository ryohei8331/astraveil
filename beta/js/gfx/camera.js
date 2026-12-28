'use strict';
// ASTRAVEIL フル3D: 三人称カメラ。主人公の背後上方。
//
// 酔わせない決まり(持ち主の声: 「なんかめっちゃ酔うな」。数は tests/calm.js が見張る):
//   ・歩いていても、戦っていても、頼まれていない動きはしない。回るのは指でなぞった時だけ。離したら、その場で止まる
//   ・速さで寄らない・引かない・画角を変えない。揺らさない。小さな起伏では持ち上がらない。地平線は水平のまま
//   ・C.mode = 'follow'(設定の「ゆっくり ついてくる」)を選んだ人だけ、同じ向きへしばらく歩き続けた時に、ごくゆっくり背後へ回る。
//     戦いで相手の印に触れた時(C.lock)だけ、その相手が画面の外へ出そうになると、ゆっくり向き直る(秒に 30 度まで)。
//     回っている間も、歩く向きは曲げない(bend: 親指を動かさなければ、まっすぐ進み続ける)
//   ・背中に坂があれば、寄るのではなく、ゆっくり少し高くする。崖は手前を沈め、家や木は薄れて退く
//   ・会話や場面の構図へは、混ぜずに切る(ほとんど同じ所の時だけ、寄せる)
//
// yaw はゲーム角(カメラの前方向 = (cos yaw, 0, sin yaw))。北向きは -PI/2。スティックの向きは yaw を基準に決まるので、
// 演出(ボス登場・会話・場面)は yaw を変えず、最後に位置と向きだけを替える。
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
  // 端末で「視差効果を減らす」を選んでいる人には、主の登場の構図を出さない
  const calmQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const still = () => !!(calmQuery && calmQuery.matches);

  let idle = 9; // 最後に指で回してからの秒
  let dist = 5.2;
  let zoom = 1;
  let first = true;
  let lx = 0;
  let lz = 0;
  let ty = 0; // 注視する地面の高さ(なめらかに追う)
  let fx = 0;
  let fz = 0;
  let swipeY = 0; // 指でなぞった、まだ回していない分(絵と絵の間に届く指の数のむらをならす。50ms ほどで追いつく)
  let swipeP = 0;
  let fightK = 0;
  let fightT = 0;
  let within = false; // 部屋の中の距離で映している
  let doorT = 0; // 部屋の出入りで切ってからの秒(戸口を行ったり来たりしても、ちらつかせない)
  let look = 0.2; // 見る向きの下がり
  let lift = 0;
  let climbV = 0;
  let climb = 0; // 背後が壁の時に、上へ逃げる角度(ごく浅く)
  let cut = 0; // 背後の壁を消している度合い(0..1)。岩壁は沈み(shade.js の cut)、家や門は薄れて消える(inWay)
  let cutOn = false;
  let cutT = 0;
  let focus = 0; // 見切りの間 1
  let loose = 0; // 回避の間、カメラが遅れてよい度合い

  // 右側をなぞる(CSSピクセル)
  C.drag = (dx, dy) => {
    const k = 2.6 / Math.max(390, Math.min(C.cssW || 400, 580)); // 縦持ちで1ポイント 0.38度、横持ちで 0.26度
    swipeY += dx * k;
    swipeP += dy * k * 0.6;
    idle = 0;
    ease0();
  };
  // ======== 自分で回った分の、歩く向き ======== 回す決まりは、下の turning
  const DEG = PI / 180;
  let steady = 0; // ほぼ同じ向きへ歩き続けている秒
  let ref = 0; // その向き
  let turnTo = 0; // 回っている向き(-1, 0, 1)
  let slow = 0; // 今の速さ(rad/秒)
  C.spun = { hand: 0, auto: 0 }; // 回った量(rad)。結果の札に書く
  const ease0 = () => {
    steady = turnTo = 0;
  };
  // 自動で回った分だけ、親指の向きを読みかえる。親指を「上」へ戻していくと、読みかえも消えていく
  const bend = { v: 0, at: 0, th: 0 };
  C.steer = (x, y) => {
    if (!x && !y) {
      bend.v = 0;
      return 0;
    }
    const a = Math.atan2(x, -y); // 上が 0、右が +
    if (Math.abs(wrap(a - bend.th)) > 0.09) bend.th = wrap(a - Math.sign(wrap(a - bend.th)) * 0.09); // 指のふるえは見ない
    if (!bend.v) return 0;
    const m = Math.abs(bend.th);
    if (m < 0.26) bend.v *= 0.9;
    if (Math.abs(bend.v) < 0.002) bend.v = 0;
    return bend.v * Math.min(1, m / Math.max(0.05, Math.abs(bend.at)));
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
    C.pitch = C.RIG.pitch;
    swipeY = swipeP = slow = 0;
    bend.v = 0;
    ease0();
    fightK = cut = 0;
    C.lockOn(null);
    cutOn = false;
  };
  const wrap = a => {
    while (a > PI) a -= PI * 2;
    while (a < -PI) a += PI * 2;
    return a;
  };

  // ======== 遮るもの ========
  // 会話と主の場面の、目の置き場所を選ぶ時に使う。視線を遮る固い物(崖・家)。木は葉も幹も網点で透けるので、ここには入れない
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

  // ======== 会話: 主人公の肩越しに相手の顔を見る位置へ切る ========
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
  // 今の構図から S へは、混ぜずに切るか。ほとんど同じ所(1m・7度)へだけ寄せる。それより遠くへ 0.7 秒で寄せると、いちばん酔う
  const apart = (S, fov) => {
    let n = 0;
    let a = 0;
    let b = 0;
    for (let i = 0; i < 3; i++) {
      const u = S.aim[i] - S.eye[i];
      const v = aim[i] - eye[i];
      n += u * v;
      a += u * u;
      b += v * v;
    }
    return Math.hypot(S.eye[0] - eye[0], S.eye[1] - eye[1], S.eye[2] - eye[2]) > 1 || Math.abs(S.fov - fov) > 0.02 || n < 0.9925 * Math.sqrt(a * b);
  };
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
    if (!!hold !== dlg.on) {
      dlg.on = !!hold;
      if (apart(dlg, fov)) dlg.k = hold ? 1 : 0;
    }
    dlg.k = clamp(dlg.k + (hold ? dt : -dt) / 0.7, 0, 1);
    // 選択肢が並ぶ間は、板が下の6割を覆う。顔がその上に出るまで、見る先を下げる
    const low = G.dialog && G.dialog.choosing ? 1 : 0;
    dlg.low = clamp(low, (dlg.low || 0) - dt, (dlg.low || 0) + dt); // 1秒かけて(秒に 7 度まで)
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
  let stD = 5;
  let stY = 0;
  let stZ = 0; // 目を置く高さ
  let stO = 0; // 見る先の横のずれ(長い体の中ほどへ)
  let stTop = -1; // 体のてっぺん(足もとから)
  let stH = 0; // 主人公を半分だけ切らないための横のずれ
  let seeFor = null;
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
        // 少し横まで含めて、目のまわりに岩や壁が無いこと
        for (let o = -1; o <= 1; o++) {
          const b = a + o * 0.14;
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
    const g = r.ground;
    // 頭の動きを半ばだけ追う(伸び上がれば見上げ、倒れれば沈む)
    let want = g + r.height * 0.5 + r.hover * 0.8;
    let tall = 0; // 伸び上がった頭の高さ
    if (X.actors.headOf(r, headP)) {
      want = g + Math.max(r.height * 0.22, (want - g) * 0.45 + (headP[1] - g) * (S.kind === 'death' ? 0.45 : 0.4));
      tall = headP[1] - g + (C.aspect < 1 ? 0.35 : 0.6) * Math.min(2, r.height * 0.4);
    }
    stY += clamp((want - stY) * Math.min(1, dt * 3), -0.5 * dt, 0.5 * dt);
    // 角や翼も入れた体のてっぺん。上下の幕と名の帯の間に、足もとからここまでを収める(岩が背中にあっても下がる)
    let top = Math.max(tall, r.height * 0.9);
    const wp = r.I && r.I.wp;
    if (wp) for (let i = 0; i < wp.length; i += 3) if (Math.hypot(wp[i] - r.x, wp[i + 2] - r.z) < 7 && wp[i + 1] - g < 12) top = Math.max(top, wp[i + 1] - g + 0.12 * Math.min(3, r.height));
    stTop = stTop < 0 ? top : stTop + clamp((top - stTop) * Math.min(1, dt * (top > stTop ? 7 : 2)), -0.5 * dt, 0.5 * dt);
    const intro = S.kind === 'intro';
    const nt = C.aspect < 1 ? 0.78 : 0.74; // 幕のすぐ下(画面の中心からの割合)
    const nb = intro ? (C.aspect < 1 ? -0.34 : -0.52) : -0.68;
    const fits = Math.min(14, stTop / (Math.tan(stage.fov / 2) * (nt - nb)) + Math.min(1.2, r.radius * 0.3)) / 0.95;
    if (fits > stD) stD = S.t < 0.1 ? fits : stD + Math.min((fits - stD) * Math.min(1, dt * 7), dt * 0.4);
    // 場面の間、カメラは回りこまない・寄らない。体が画面からはみ出す時だけ、ゆっくり追う
    const a = stA;
    const d = stD;
    const tv = Math.tan(stage.fov / 2);
    const portrait = C.aspect < 1;
    {
      // 頭も胴も横へはみ出させない。場面の間も、なめらかに追う
      const room = tv * C.aspect * d * 0.84;
      const v = tall ? (r.x - headP[0]) * Math.sin(a) + (headP[2] - r.z) * Math.cos(a) : 0;
      const near1 = Math.max(room * 0.25, Math.min(room * 0.6, room - 0.22 * r.height - 0.45)); // 鼻先と角のぶん
      let to = clamp(stO, -room * 0.75, room * 0.75);
      if (Math.abs(v) < 9) to = clamp(to, v - near1, v + near1);
      stO += clamp((to - stO) * Math.min(1, dt * 6), -dt, dt);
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
        stH += clamp((Math.sign(n) * to * wd * d - stH) * Math.min(1, dt * 4), -dt, dt);
      }
    }
    // 名の帯が下に出るので、体は画面の中ほどより上へ
    let aimY = stY - (intro ? (portrait ? 0.2 : 0.14) : 0.05) * tv * d;
    aimY = Math.max(aimY, stage.eye[1] + d * Math.tan(Math.atan2(g + stTop - stage.eye[1], d) - Math.atan(nt * tv)));
    v3.set(stage.aim, r.x - Math.sin(a) * (stO + stH), aimY, r.z + Math.cos(a) * (stO + stH));
    // 主の構図へは、混ぜずに切る。終われば、主を向いた手もとの構図へ切って返す
    stage.k = S.t < S.dur ? 1 : 0;
    if (seeFor !== S && S.t > 0.75) {
      seeFor = S;
      C.yaw = freeYaw(p.x / 20, ty, p.y / 20, S.e);
    }
    if (stage.k) C.star = { x: r.x, y: g, z: r.z, h: Math.max(0.8, r.height + r.hover), r: Math.min(r.radius, 1.6) };
    return stage.k ? blend(stage, 1, fov) : fov;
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

  // ======== 戦い: 気にかけている相手 ========
  // いま狙っている敵。いなければ、向かってくる中でいちばん近い敵。ころころ変えない。
  // カメラは、この相手へは勝手に向かない。手前の草や枝を退ける(scene.js)のと、目で追うしるし(game/gaze.js)に使う
  const FOE_R = 190; // この距離(px)までの相手
  let foe = null;
  let foeK = 0;
  let foeHold = 0; // 相手を替えるまで待つ秒
  const watchFoe = (dt, p) => {
    foeHold -= dt;
    let bd = FOE_R;
    let best = null;
    if (!p.dead)
      for (const e of G.world.entities) {
        if (e.kind !== 'enemy' || e.dead || e.burrowed || !e.aggro) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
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

  // 主と戦っている間か(手前の物を退ける相手を決める)。ほかの相手へ斬りかかっている間は、その相手。
  // 主の触手・分身・機馬は主のうち。何度も出会う小さな主(頭目など)は、近くへ来るまで数えない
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

  // ======== 自分で回る時(頼まれた時だけ) ========
  // 二つだけ: 設定の「ゆっくり ついてくる」(follow)と、戦いで相手の印に触れて始める「目で追う」(lock)。
  // どちらも、指でなぞっている間とそのあとしばらくは止まり、ずれが大きくなるまで動かず、ゆっくり速さを上げ、決まった速さをこえない
  Object.defineProperty(C, 'mode', { get: () => (G.settings && G.settings.cam === 'follow' ? 'follow' : 'self') }); // 'self' 自分で回す / 'follow' ゆっくりついてくる
  C.GENTLE = { wait: 2, dead: 30, stop: 8, max: 12, acc: 9 }; // 待つ秒、動き出す・やめるずれ(度)、いちばん速い時(度/秒)、速さの変わり方(度/秒/秒)
  C.LOCK = { wait: 1.6, dead: 0.62, stop: 0.3, max: 30, acc: 40, still: 15, near: 1.6, far: 32, rest: 0.35 }; // dead・stop: 画面の横幅の半分を1とした、相手の体の、中ほどのふちのずれ。near: これより近い間は、向きが定まらないので休む(m)。still: 「視差効果を減らす」の人の、いちばん速い時。far: これより遠い間は休む(m)。rest: 相手が目の前を横切る間は待ち、向きが落ち着いてこの秒たってから回り出す
  C.lock = null; // 目で追っている相手
  let bear = 0; // 前の絵で、相手のいた向き(大地の向き)
  let settle = 0; // その向きが、落ち着いてからの秒
  C.lockOn = e => {
    C.lock = e || null;
    turnTo = 0;
  };
  const gone = e => e.dead || (e !== G.world.bossActive && !e.aggro) || !G.world.entities.includes(e); // 倒れた、こちらを忘れた
  // 相手が、主人公から見てどの向きに(e)、画面の横のどこに(a: 画面の端が ±1)いるか。b: 体の半分の幅(同じ単位)
  C.gaze = (e, p = G.player) => {
    const x = (e.x - p.x) / 20;
    const z = (e.y - p.y) / 20;
    const D = Math.hypot(x, z);
    const q = wrap(Math.atan2(z, x) - C.yaw);
    const l = Math.max(1, dist + D * Math.cos(q));
    return { D, e: q, a: Math.atan2(D * Math.sin(q), dist + D * Math.cos(q)) / (C.hfov / 2), b: Math.atan2(((e.r || 10) / 20) * 1.3, l) / (C.hfov / 2) };
  };
  const turning = (dt, p, sp, vx, vz) => {
    let to = 0;
    let acc = C.GENTLE.acc;
    if (C.lock && (gone(C.lock) || p.dead)) C.lockOn(null);
    const s = C.lock && !C.lock.burrowed ? C.gaze(C.lock, p) : null;
    if (s && s.D < C.LOCK.far && s.D > C.LOCK.near) {
      const g = C.LOCK;
      const m = Math.abs(s.e);
      const half = Math.min(0.5, s.b * 0.6); // 大きな体は、半分ほど見えていればよい
      const b = s.e + C.yaw;
      settle = Math.abs(wrap(b - bear)) > 0.9 * dt ? 0 : settle + dt; // 秒に 50度より速く横切る間は、追わない
      bear = b;
      acc = g.acc;
      if (!turnTo && idle > g.wait && settle > g.rest && (Math.abs(s.a) > g.dead + half || m > 1.9)) turnTo = Math.sign(s.e) || 1;
      if (turnTo && ((Math.abs(s.a) < g.stop + half && m < 1) || (m < 2.4 && Math.sign(s.e) !== turnTo))) turnTo = 0;
      if (turnTo && idle > g.wait) to = turnTo * Math.min((still() ? g.still : g.max) * DEG, Math.max(3 * DEG, m * 0.6)); // 要る分だけ: ずれが 30 度なら、秒に 18 度
      steady = 0;
    } else if (C.mode === 'follow' && !C.lock && !foe && sp > 1.2 && sp < 40) {
      const g = C.GENTLE;
      const a = Math.atan2(vz, vx);
      if (Math.abs(wrap(a - ref)) > 0.42) {
        ref = a;
        steady = turnTo = 0;
      } else {
        ref = wrap(ref + wrap(a - ref) * Math.min(1, dt * 1.5));
        steady += dt;
      }
      const e = wrap(a - C.yaw);
      const m = Math.abs(e);
      if (!turnTo && steady > g.wait && idle > g.wait && m > g.dead * DEG) turnTo = Math.sign(e) || 1;
      if (turnTo && (m < g.stop * DEG || (m < 2.4 && Math.sign(e) !== turnTo))) turnTo = 0;
      if (turnTo) to = turnTo * Math.min(g.max * DEG, Math.max(2 * DEG, m * 0.45));
    } else ease0();
    const most = acc * DEG * dt * (idle < 0.3 || (!s && sp <= 1.2) ? 4 : 1); // 指でなぞった、立ち止まった: 早めにやめる
    slow += clamp(to - slow, -most, most);
    if (Math.abs(slow) < 1e-5) {
      slow = 0;
      return;
    }
    const d = slow * dt;
    C.yaw = wrap(C.yaw + d);
    C.spun.auto += Math.abs(d);
    if (sp > 0.5) {
      bend.v = clamp(bend.v * Math.min(1, Math.abs(bend.th) / Math.max(0.05, Math.abs(bend.at || bend.th))) + d, -PI, PI);
      bend.at = bend.th;
    }
  };

  // 動く相手(前の絵で p0、今 p1)を、速さ r で追う。絵の間隔が変わっても、遅れの幅は変わらない
  const chase = (f, p0, p1, r, dt) => {
    if (dt <= 0) return f;
    const l = (p1 - p0) / dt / r;
    return p1 - l + (f - p0 + l) * Math.exp(-r * dt);
  };
  C.RIG = { fov: 1.04, d: 7, fovL: 0.88, dL: 6.6, pitch: 0.34, room: 4.4 }; // ふだんの画角と距離(L は横持ち)、はじめの見下ろし。前より遠く狭くして、足もとの草が端を流れる速さを2割へらした。room: 部屋の中の距離。hunt: 大物との戦いの間だけ、足す距離
  const RIDGE = 0.44; // 背中の坂をよけて、高くしてよい角度。これより高い崖は、沈めて見せる
  const LOW = 1.4; // 目は、地面からこれより下げない(m)。麦の中へ沈まない
  let lgy = 0;
  let was = 0; // 前の絵で、坂や高さから決まった見る向き
  let nod = 0; // まだ追いついていない傾き
  const dir = v3.create();
  const up = [0, 1, 0];
  C.update = (dt, w, h) => {
    const p = G.player;
    const W = X.world;
    C.cssW = w;
    C.w = w;
    C.h = h;
    C.aspect = w / h;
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
    // 足もとの高さは、まわり4mをならして使う。小さなこぶや段や跳躍で、絵を持ち上げない
    const g0 = W.standAt(px, pz);
    let g3 = g0 * 2;
    for (let i = 0; i < 12; i++) {
      const a = (i * PI) / 6;
      const q = i & 1 ? 4 : 2;
      g3 += g0 + clamp(W.standAt(px + Math.cos(a) * q, pz + Math.sin(a) * q) - g0, -q, q);
    }
    const inside = !!(G.world.zone && G.world.zone.indoor);
    const gy = inside ? g0 : g3 / 14;
    if (first) {
      ty = gy;
      fx = px;
      fz = pz;
      lift = 0;
      loose = 0;
      climbV = 0;
    } else {
      ty = chase(ty, lgy, gy, 8, dt);
      // 回避では体だけが画面の中を滑り、カメラはあとから、ゆるやかに追いつく
      const slip = p.dodgeT > 0 ? 1 : 0;
      loose += (slip - loose) * Math.min(1, dt * (slip ? 24 : 3.2));
      const k = 12 - 8.5 * loose;
      fx = chase(fx, px - mvx, px, k, dt);
      fz = chase(fz, pz - mvz, pz, k, dt);
      const lag = Math.hypot(px - fx, pz - fz);
      const most = clamp(dist * (0.15 + 0.07 * loose), 0.15, 0.85 + 0.45 * loose); // 遅れすぎると、画面からはみ出す
      if (lag > most) {
        fx = px + ((fx - px) * most) / lag;
        fz = pz + ((fz - pz) * most) / lag;
      }
    }
    lgy = gy;

    // --- いまの状況 ---
    const boss = G.world.bossActive;
    const seen = watchFoe(dt, p);
    const bossOn = C.framesBoss(dt, p, boss, seen);
    fightT = seen ? 1.4 : fightT - dt;
    fightK += ((fightT > 0 ? 1 : 0) - fightK) * Math.min(1, dt * (fightT > 0 ? 2 : 0.7));
    duel = bossOn && !boss.burrowed && X.actors ? X.actors.get(boss) : null;
    focus += ((p.focusT > 0.15 ? 1 : 0) - focus) * Math.min(1, dt * (p.focusT > 0.15 ? 14 : 5)); // 見切り: まわりの色だけが引く(post.js)。寄らない

    // --- 向き: 指でなぞった分だけ。頼まれた時だけ、turning がゆっくり足す ---
    const k1 = 1 - Math.exp(-48 * dt);
    C.yaw = wrap(C.yaw + swipeY * k1);
    C.spun.hand += Math.abs(swipeY * k1);
    C.pitch = clamp(C.pitch + swipeP * k1, -0.12, 0.95);
    swipeY *= 1 - k1;
    swipeP *= 1 - k1;
    turning(dt, p, sp, mvx, mvz);

    // --- 距離と画角: いつも同じ。大物との戦いでも、引かない ---
    const th = portrait ? 1.31 : 1.28;
    const vf = portrait ? C.RIG.fov : C.RIG.fovL;
    doorT += dt;
    const door = inside !== within && doorT > 0.6; // 家へ入る・出る時は、寄るのではなく、切る
    if (door || first) {
      within = inside;
      doorT = 0;
    }
    const look1 = C.pitch > 0 ? C.pitch * (portrait ? 0.84 : 0.64) : C.pitch;
    look = first ? look1 : look + (look1 - look) * Math.min(1, dt * 14);
    const want = (within ? C.RIG.room : portrait ? C.RIG.d : C.RIG.dL) * zoom;
    dist = first || door ? want : dist + (want - dist) * Math.min(1, dt * 8);
    C.dist = dist;

    const base = Math.max(C.pitch, 0.03); // 見上げる時も、目は地面へ下げない。見る向きだけが上がる
    const cy = Math.cos(C.yaw);
    const sy = Math.sin(C.yaw);
    // 縦持ちの右下にはボタンが並ぶ。右へかわした主人公が、その下へ潜りこまないように止める
    const ox = fx - px;
    const oz = fz - pz;
    const lat = oz * cy - ox * sy;
    const most1 = dist * (portrait ? (lat < 0 ? 0.085 : 0.165) : 0.3);
    const over1 = Math.abs(lat) > most1 ? lat - Math.sign(lat) * most1 : 0;
    v3.set(C.target, px + ox + sy * over1, ty + th, pz + oz - cy * over1);

    // --- 背中に坂や崖: 寄らない。先の分まで見て、ゆっくり少し高くする。それより高い崖は、手前を沈める(shade.js の cut)。家や木は薄れて退く(inWay)
    let ridge = 0;
    if (!inside) {
      let up1 = -9;
      for (let s = 1.2; s < dist + 4; s += 0.7) {
        const y = W.anyHeight(C.target[0] - cy * s, C.target[2] - sy * s) + 0.35 + 0.1 * s;
        up1 = Math.max(up1, Math.atan2(y - C.target[1], s));
      }
      ridge = Math.max(0, up1 - base);
      if (ridge > RIDGE + 0.06 || (!first && !C.star && ridge > 0.1 && veiled(C.pos, px, ty, pz))) {
        cutOn = true;
        cutT = 0.6;
      } else if ((cutT -= dt) <= 0) cutOn = false;
      ridge = Math.min(ridge, RIDGE);
    } else cutOn = false;
    cut = first ? +cutOn : clamp(cut + (cutOn ? dt * 3 : -dt * 2), 0, 1);
    if (first) climb = ridge;
    else {
      const v = clamp((ridge - climb) * (ridge > climb ? 3 : 1.2), -0.1, 0.2);
      climbV += (v - climbV) * Math.min(1, dt * 4);
      climb = Math.max(0, climb + climbV * dt);
    }
    const pitch = base + climb;
    v3.set(dir, -cy * Math.cos(pitch), Math.sin(pitch), -sy * Math.cos(pitch));
    v3.mad(eye, C.target, dir, dist);
    // 地面へ潜らない。持ち上げも下ろすのも、なめらかに
    const g1 = W.anyHeight(eye[0], eye[2]);
    let g2 = g1; // まわり1.2mのいちばん高い所。先に気づいて、ゆっくり上がる
    if (!inside) for (let i = 0; i < 4; i++) g2 = Math.max(g2, W.anyHeight(eye[0] + (i < 2 ? i * 2.4 - 1.2 : 0), eye[2] + (i < 2 ? 0 : i * 2.4 - 6)));
    const over = g => Math.max(0, g + (Math.min(g, ty + 0.9) - g) * cut + (inside ? 0.42 : LOW) - eye[1]);
    const need = over(g2);
    lift = first ? need : lift + clamp((need - lift) * Math.min(1, dt * (need > lift ? 8 : 2.4)), -0.7 * dt, 0.9 * dt); // 速く上げると、見下ろす向きも速く変わって酔う
    eye[1] += inside ? Math.max(lift, need) : Math.max(lift, over(g1) - 0.06);

    // 見る向き: 実際の目の高さから求め直す(持ち上がっても主人公が画面から落ちない)
    const real = Math.atan2(eye[1] - C.target[1], Math.hypot(eye[0] - C.target[0], eye[2] - C.target[2]) || 0.01);
    let down = look + climb * 0.95 + (real - pitch) * 0.8;
    // 主人公の足もとが、下のボタンと技の枠にかからない高さに来るまで見下ろす
    // (歩き出しと止まりの、主人公の前後のずれは数えない。数えると、そのたびに絵がうなずく)
    const feet = Math.atan2(eye[1] - ty, Math.max(0.6, dist * Math.cos(pitch)));
    down = Math.max(down, Math.min(feet - Math.atan((portrait ? 0.46 : 0.62) * Math.tan(vf / 2)), down + 0.5));
    // 指のほかの訳(坂・持ち上がり)で傾くのは、秒に 6 度まで
    if (first) nod = 0;
    else if (idle > 0.3) nod += was - down;
    was = down;
    nod -= clamp(nod, -0.105 * dt, 0.105 * dt);
    nod = clamp(nod, -0.3, 0.3);
    down += nod;
    aim[0] = eye[0] + cy * Math.cos(down) * 10;
    aim[1] = eye[1] - Math.sin(down) * 10;
    aim[2] = eye[2] + sy * Math.cos(down) * 10;
    let fov = present(dt, p, vf);
    fov = talk(dt, p, fov);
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
