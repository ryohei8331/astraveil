'use strict';
// 町の人の仕草。上半身だけを重ね、足は立ち姿(呼吸と重心の移し替え)のままにする。書き方は anim_human.js と同じ。
//   くり返す仕草: job_hips 腰に手 / job_wipe 手をふく / job_ledger 帳面を付ける / job_read 本を読む / job_fish 釣り /
//                 job_hammer 槌をかつぐ / job_staff 杖をつく / job_clasp 前で手を重ねる / job_behind 後ろ手 / job_hilt 剣の柄に手 /
//                 job_strap 鞄のひもを握る
//                 job_sweep 掃く / job_broom ほうきを持って歩く / job_haul 荷を抱える / warm 腰かけて火に当たる /
//                 job_arms 腕組み / job_talk 話す(空いている手だけで身ぶりをする)
//   1回の仕草:   hi_nod 会釈 / hi_wave 手を振る / hi_bow お辞儀 / hi_salute 胸に拳 / hi_beckon 手招き /
//                 beard ひげをなでる / wipebrow 汗をぬぐう / look あたりを見る / shoot 弓を射る
// 1回の仕草と job_talk は、an.style.job の構えの上に重ねる。道具を持つ手は動かさない(an.style.busy = 'L' 'R' 'LR')。
// an.style.belly(m): 腹の出た人は、体の前の手をそのぶん前へ出す
(() => {
  const A = G.gfx && G.gfx.anim;
  if (!A) return;
  const { clip, clips, CH } = A;
  const { smooth, lerp } = A.util;
  const sin = Math.sin;
  const set = (C, o) => {
    for (const k in o) C[CH[k]] = o[k];
  };
  // 手の向き: b = 親指の向き, e = 指の向き(anim_human.js と同じ約束)。手のひらは右手なら b×e、左手なら e×b の側を向く
  const qt = new Float32Array(4);
  const ori = (C, S, bx, by, bz, ex, ey, ez, w) => {
    const lb = Math.hypot(bx, by, bz);
    bx /= lb;
    by /= lb;
    bz /= lb;
    const d = bx * ex + by * ey + bz * ez;
    ex -= d * bx;
    ey -= d * by;
    ez -= d * bz;
    const le = Math.hypot(ex, ey, ez) || 1;
    ex /= le;
    ey /= le;
    ez /= le;
    A.util.qbasis(qt, 0, bx, by, bz, ex, ey, ez, by * ez - bz * ey, bz * ex - bx * ez, bx * ey - by * ex);
    const i = S === 'L' ? CH.oLx : CH.oRx;
    for (let k = 0; k < 4; k++) C[i + k] = qt[k];
    C[S === 'L' ? CH.gL : CH.gR] = w === undefined ? 1 : w;
  };
  // 手首の置き場所
  const hand = (C, S, x, y, z, p, f) => {
    const L = S === 'L';
    C[L ? CH.iL : CH.iR] = 1;
    C[L ? CH.tLx : CH.tRx] = x;
    C[L ? CH.tLy : CH.tRy] = y;
    C[L ? CH.tLz : CH.tRz] = z;
    C[L ? CH.pL : CH.pR] = p;
    C[L ? CH.fL : CH.fR] = f;
  };
  const stand = (C, an) => clips.idle.fn(C, an.time, an);
  // 腹の出ぐあい。y(m)の高さでどれだけ前へ出るか
  const out = (an, y) => {
    const b = (an.style && an.style.belly) || 0;
    if (!b) return 0;
    const u = (y - 1.0) / 0.15;
    return b * (y > 1 ? Math.exp(-u * u) : 1);
  };
  // 腰骨の上に手のひらを当て、親指は後ろ、指は前へ回す。幅は服の上から測った体の幅に合わせる
  const onHip = (C, an, S, y) => {
    const m = S === 'L' ? 1 : -1;
    const w = ((an.style && an.style.hw) || 0.16) + 0.050;
    hand(C, S, m * w, y + br(an), -0.030 + out(an, y) * 0.2, 62, 0.42);
    ori(C, S, -m * 0.28, 0.86, 0.10, -m * 0.42, -0.24, 0.88);
  };
  const isBusy = (an, side) => !!(an.style && an.style.busy && an.style.busy.includes(side));
  const loop = (name, fn) => {
    clip(name, { dur: 60, loop: true, hold: true, mask: 'upper', out: 0.4 }, null);
    clips[name].fn = (C, t, an) => {
      stand(C, an);
      fn(C, an.time, an);
    };
  };
  const br = an => sin(an.time * 1.65 + an.seed) * 0.004;
  // 周期 T のうち、a から b の間だけ 1 になるなめらかな窓
  const win = (t, T, a, b, r) => {
    const u = ((t % T) + T) % T;
    return smooth(a, a + r, u) * (1 - smooth(b - r, b, u));
  };

  loop('job_hips', (C, t, an) => {
    const w = sin(t * 0.5 + an.seed) * 3;
    onHip(C, an, 'L', 1.01);
    onHip(C, an, 'R', 1.01);
    set(C, { cPit: -2, sPit: -1, nYaw: w, nPit: 1, kLu: 3, kRu: 3 });
  });

  loop('job_wipe', (C, t, an) => {
    const k = win(t + an.seed, 9, 0, 6.2, 0.6); // 6秒ふいて、少し休む
    const a = sin(t * 5.2) * k;
    const b = sin(t * 5.2 + 1.2) * k;
    const z = 0.215 + out(an, 1.06);
    hand(C, 'L', 0.040 + 0.012 * a, 1.055 - 0.012 * b + br(an), z + 0.02, 16, 0.62);
    hand(C, 'R', -0.045 - 0.020 * a, 1.070 + 0.018 * b + br(an), z + 0.045, 18, 0.55);
    ori(C, 'L', -0.15, 0.80, 0.45, -0.85, 0.05, 0.45);
    ori(C, 'R', 0.05, 0.75, -0.55, 0.90, -0.10, 0.25);
    set(C, { sPit: 3, cPit: 4, nPit: 4 + 7 * k, nYaw: -3 + 2 * a, nRol: 2 });
  });

  loop('job_ledger', (C, t, an) => {
    const u = t + an.seed;
    const k = win(u, 11, 0, 7.4, 0.7); // 書く → 顔を上げる
    const line = ((u * 0.55) % 1) * k;
    const jig = sin(u * 21) * 0.0035 * k;
    const z = 0.235 + out(an, 1.13) * 0.8;
    hand(C, 'L', 0.115, 1.130 + br(an), z - 0.01, 8, 0.30);
    ori(C, 'L', 0.90, 0.15, 0.10, -0.55, 0.10, 0.85);
    hand(C, 'R', lerp(-0.170, -0.040 + 0.060 * line, k), lerp(1.13, 1.215, k) + jig + br(an), lerp(0.25, z + 0.075, k) + jig, 22, 0.72);
    ori(C, 'R', -0.10, 0.80, 0.45, 0.72, -0.42, 0.55);
    set(C, { cPit: 3, sPit: 2, nPit: 3 + 15 * k, nYaw: 2 + (line - 0.5) * 4 * k, eyeY: -0.3 * k });
  });

  loop('job_read', (C, t, an) => {
    const u = t + an.seed;
    const z = 0.255 + out(an, 1.16) * 0.8;
    const turn = win(u, 8.5, 6.0, 7.4, 0.45); // ときどきページをめくる
    const s = ((u * 0.42) % 1) - 0.5;
    hand(C, 'L', 0.070, 1.165 + br(an), z, 10, 0.32);
    ori(C, 'L', 0.92, 0.10, 0.10, -0.25, 0.42, 0.87);
    hand(C, 'R', lerp(-0.055, 0.015 - 0.10 * smooth(6.5, 7.2, ((u % 8.5) + 8.5) % 8.5), turn), lerp(1.130, 1.285, turn) + br(an), lerp(z - 0.035, z + 0.085, turn), 14, lerp(0.35, 0.25, turn));
    ori(C, 'R', lerp(-0.95, -0.35, turn), lerp(0.10, 0.75, turn), 0.15, lerp(0.35, 0.80, turn), lerp(0.30, -0.35, turn), 0.75);
    set(C, { cPit: 4, sPit: 2, nPit: 17, nYaw: 4 * s, nRol: 1.5, eyeY: -0.35, eyeX: 0.25 * s });
  });

  loop('job_fish', (C, t, an) => {
    const u = t + an.seed;
    const bite = win(u, 13, 10.6, 12.2, 0.18); // 当たりが来てあおる
    const w = sin(u * 0.9);
    hand(C, 'R', -0.110, 1.075 + 0.05 * bite + 0.006 * w, 0.300 + out(an, 1.03) - 0.05 * bite, 14, 1);
    hand(C, 'L', -0.010, 0.945 + 0.05 * bite + 0.006 * w, 0.235 + out(an, 1.03) - 0.03 * bite, -18, 0.95);
    const up = 0.62 + 0.35 * bite + 0.02 * w;
    ori(C, 'R', 0.10, up, 0.80, 0.30, -0.70, 0.55);
    ori(C, 'L', 0.10, up, 0.80, -0.80, -0.35, 0.30);
    set(C, { cPit: 2 - 6 * bite, sPit: 2 - 5 * bite, nPit: 9, nYaw: 4 + 5 * sin(u * 0.31), cYaw: 4 });
  });

  loop('job_hammer', (C, t, an) => {
    const w = sin(t * 0.7 + an.seed);
    hand(C, 'R', -0.250, 1.235 + 0.008 * w + br(an), 0.150, 30, 1);
    ori(C, 'R', -0.02, 0.62, -0.78, 0.25, 0.76, 0.60);
    onHip(C, an, 'L', 1.0);
    set(C, { cPit: -3, cRol: -2, sPit: 0, nYaw: 5 + 3 * w, nPit: 2, kRu: 5 });
  });

  loop('job_staff', (C, t, an) => {
    const s = sin(t * 0.6 + an.seed);
    hand(C, 'R', -0.285, 1.030, 0.215, 14, 1);
    ori(C, 'R', 0.02 + 0.01 * s, 1, 0.02, 0.25, 0, 0.97);
    hand(C, 'L', 0.060, 1.010 + br(an), -0.165, 0, 0.5);
    ori(C, 'L', -0.60, 0.75, -0.10, -0.80, -0.55, -0.15);
    set(C, { sPit: 6, cPit: 9, nPit: -6 + s, nYaw: 4 * s, cYaw: -4 });
  });

  loop('job_clasp', (C, t, an) => { // 右手の甲に左手を重ねる
    const z = 0.165 + out(an, 0.98);
    hand(C, 'R', -0.080, 0.965 + br(an), z, 4, 0.45);
    ori(C, 'R', 0.55, 0.8, 0.2, 0.75, -0.60, 0.10);
    hand(C, 'L', 0.062, 0.985 + br(an), z + 0.040, 4, 0.55);
    ori(C, 'L', -0.55, 0.8, 0.2, -0.78, -0.58, 0.0);
    set(C, { cPit: 0, sPit: 1, nPit: 3 + sin(t * 0.7) * 1.5, nYaw: 4 * sin(t * 0.33 + an.seed), nRol: 2 * sin(t * 0.21) });
  });

  loop('job_arms', (C, t, an) => { // 右手は左のわきの下へ差し込み、左手は右の二の腕をつかむ。ひじは体の前(回し+180)
    const z = 0.105 + out(an, 1.13) * 1.15;
    hand(C, 'R', 0.055, 1.110 + br(an), z + 0.035, 176, 0.6);
    ori(C, 'R', 0.10, 0.92, 0.10, 0.88, 0.15, -0.45);
    hand(C, 'L', -0.110, 1.165 + br(an), z + 0.090, 170, 0.8);
    ori(C, 'L', 0.20, 0.90, 0.10, -0.72, 0.38, -0.55);
    set(C, { cPit: -3, sPit: -1, nPit: 2 + sin(t * 0.5), nYaw: 7 * sin(t * 0.31 + an.seed), nRol: 1.5 * sin(t * 0.23), kLf: 4, kRf: 4 });
  });

  loop('job_behind', (C, t, an) => {
    hand(C, 'L', 0.055, 1.000 + br(an), -0.170, 6, 0.45);
    hand(C, 'R', -0.050, 0.985 + br(an), -0.195, 6, 0.45);
    ori(C, 'L', -0.45, 0.85, -0.10, -0.85, -0.45, -0.10);
    ori(C, 'R', 0.45, 0.85, -0.10, 0.85, -0.45, -0.10);
    set(C, { cPit: -4, sPit: -1, nPit: 2, nYaw: 6 * sin(t * 0.36 + an.seed), kLf: -6, kRf: -6 });
  });

  loop('job_hilt', (C, t, an) => { // 左腰の柄に手を添えた、気をつけの立ち姿
    hand(C, 'L', 0.205, 1.045 + br(an), 0.120, 24, 0.75);
    ori(C, 'L', -0.45, 0.30, 0.80, -0.35, -0.85, 0.20);
    onHip(C, an, 'R', 1.0);
    set(C, { cPit: -4, sPit: -1, nPit: 2, nYaw: 5 * sin(t * 0.36 + an.seed) });
  });

  loop('job_strap', (C, t, an) => {
    hand(C, 'L', 0.075, 1.300 + br(an), 0.150, 6, 0.85);
    ori(C, 'L', -0.40, 0.85, 0.10, -0.80, -0.35, 0.10);
    set(C, { cPit: -1, nPit: 1, nYaw: 9 * sin(t * 0.42 + an.seed), nRol: 3 * sin(t * 0.3) });
  });

  // ======== 町の暮らし ========
  // ほうき: 右手が上、左手が下。柄は手から前の地面へ斜めに伸びる(柄の長さは握りから 1.24m)
  const BROOM = 1.24;
  loop('job_sweep', (C, t, an) => {
    const u = t + an.seed;
    const w = sin(u * 2.3);
    const lift = Math.max(0, -Math.cos(u * 2.3)) * 0.03; // 戻す時は少し浮かせる
    const gx = -0.02 + 0.20 * w; // 穂の先
    const gz = 0.62;
    const x = -0.075 - 0.030 * w;
    const y = 1.165 + 0.3 * lift + br(an);
    const z = 0.205;
    let dx = x - gx;
    let dy = y - 0.03 - lift;
    let dz = z - gz;
    const l = Math.hypot(dx, dy, dz);
    dx /= l;
    dy /= l;
    dz /= l;
    // 握りから先の長さが足りない分は、手を柄の向きへずらして合わせる
    const s = BROOM - l;
    hand(C, 'R', x + dx * s, y + dy * s, z + dz * s, 34, 0.95);
    ori(C, 'R', dx, dy, dz, 0.75, 0.0, 0.55);
    const k = s - 0.34;
    hand(C, 'L', x + dx * k + 0.035, y + dy * k, z + dz * k - 0.01, 16, 0.95);
    ori(C, 'L', dx, dy, dz, -0.75, 0.0, 0.55);
    set(C, { sPit: 7, cPit: 7, nPit: 12, cYaw: 7 * w, sYaw: 4 * w, nYaw: -6 * w });
  });
  // ほうきを立てて持って歩く
  loop('job_broom', (C, t, an) => {
    hand(C, 'R', -0.235, 1.275, 0.170, 26, 1);
    ori(C, 'R', 0.05, 1, -0.10, 0.45, 0, 0.90);
    C[CH.iL] = 0;
  });
  // 体の前に荷を抱える
  loop('job_haul', (C, t, an) => {
    for (const S of ['L', 'R']) {
      const d = S === 'L' ? 1 : -1;
      hand(C, S, d * 0.212, 1.005, 0.330, 14, 0.22);
      ori(C, S, d * 0.10, 0.80, -0.45, d * -0.10, 0.45, 0.88);
    }
    set(C, { sPit: -5, cPit: -5, nPit: 4, nYaw: 7 * sin(t * 0.7 + an.seed) });
  });
  // 焚き火に手をかざす(腰かけたまま)
  loop('warm', (C, t, an) => {
    clips.sit.fn(C, t, an);
    const k = win(t + an.seed, 14, 0, 9, 0.8);
    const r = sin(t * 2.1) * 0.012;
    for (const S of ['L', 'R']) {
      const d = S === 'L' ? 1 : -1;
      hand(C, S, d * lerp(0.155, 0.095, k), lerp(0.600, 0.735, k) + d * r * k, lerp(0.150, 0.330, k), 6, lerp(0.42, 0.10, k));
      ori(C, S, d * -0.80, 0.50, 0.10, 0.0, 0.28, 0.95, k);
    }
    set(C, { sPit: 12, cPit: 10, nPit: -4 + 6 * k, nYaw: 9 * sin(t * 0.3 + an.seed) });
  });
  clips.warm.mask = undefined;

  // ======== 仕事の構えに重ねる仕草 ========
  const pose = (C, an) => {
    const j = an.style && an.style.job;
    if (j && clips[j]) clips[j].fn(C, an.time, an);
    else stand(C, an);
  };
  // 片手だけを k の強さで動かす。構えの手がすでに置き場所を持っていれば、そこから移す
  const reach = (C, S, k, x, y, z, p, f) => {
    const L = S === 'L';
    const i = L ? CH.iL : CH.iR;
    const was = C[i];
    const m = was > 0.5 ? k : 1;
    if (was <= 0.5) C[i] = k;
    const put = (c, v) => {
      C[c] = lerp(C[c], v, m);
    };
    put(L ? CH.tLx : CH.tRx, x);
    put(L ? CH.tLy : CH.tRy, y);
    put(L ? CH.tLz : CH.tRz, z);
    put(L ? CH.pL : CH.pR, p);
    C[L ? CH.fL : CH.fR] = lerp(C[L ? CH.fL : CH.fR], f, k);
  };
  const add = (C, o, k) => {
    for (const n in o) C[CH[n]] += o[n] * k;
  };
  const free = an => (!isBusy(an, 'R') ? 'R' : !isBusy(an, 'L') ? 'L' : '');

  clip('job_talk', { dur: 60, loop: true, hold: true, mask: 'upper', out: 0.4 }, null);
  clips.job_talk.fn = (C, t, an) => {
    pose(C, an);
    const u = an.time + an.seed;
    // 手を胸の前へ出して、手のひらを返しながら話す。左右は別々の間合いで
    if (!isBusy(an, 'R')) {
      const k = win(u, 6.4, 0.0, 4.2, 0.7);
      reach(C, 'R', k, -0.215 - 0.030 * sin(u * 1.9), 1.125 + 0.035 * sin(u * 2.7), 0.265 + out(an, 1.12) + 0.03 * sin(u * 2.1), 22, 0.22);
      if (k > 0.02) ori(C, 'R', -0.75, 0.55 + 0.3 * sin(u * 2.3), 0.0, 0.30, 0.10, 0.95, Math.max(k, C[CH.gR]));
    }
    if (!isBusy(an, 'L')) {
      const k = win(u + 2.6, 7.8, 0.0, 3.4, 0.7);
      reach(C, 'L', k, 0.215 + 0.030 * sin(u * 1.7), 1.110 + 0.035 * sin(u * 2.5 + 1), 0.255 + out(an, 1.11), 22, 0.24);
      if (k > 0.02) ori(C, 'L', 0.75, 0.55 + 0.3 * sin(u * 2.1), 0.0, -0.30, 0.10, 0.95, Math.max(k, C[CH.gL]));
    }
    // 話の区切りでうなずき、ときどき首をかしげる
    C[CH.nPit] = 2 + 3.5 * sin(u * 3.3) * win(u, 3.1, 0, 1.7, 0.3) + 1.5 * sin(u * 1.1);
    C[CH.nYaw] = 5 * sin(u * 0.8);
    C[CH.nRol] = 4 * sin(u * 0.57 + 1);
    C[CH.browUp] = 0.35 * win(u, 4.3, 0.3, 1.4, 0.3);
  };

  const once = (name, dur, fn) => {
    clip(name, { dur, mask: 'upper', out: 0.35 }, null);
    clips[name].fn = (C, t, an) => {
      pose(C, an);
      fn(C, t, an, smooth(0, 0.45, t) * (1 - smooth(dur - 0.55, dur, t)));
    };
  };
  once('hi_nod', 1.5, (C, t, an, k) => {
    add(C, { nPit: 13, cPit: 3 }, k * Math.max(0, sin(t * 4.4)));
  });
  once('hi_wave', 2.3, (C, t, an, k) => {
    const S = free(an);
    if (!S) return add(C, { nPit: 12 }, k * Math.max(0, sin(t * 4.2)));
    const d = S === 'L' ? 1 : -1;
    const w = sin((t - 0.35) * 9.5) * smooth(0.3, 0.6, t);
    reach(C, S, k, d * (0.300 + 0.035 * w), 1.500, 0.180, 34, 0.12);
    ori(C, S, -d * 0.96, 0.22 * w * d * -1, 0.10, -d * 0.24 * w * -1, 0.96, 0.08, k);
    add(C, { nRol: -d * 5, cRol: -d * 2, nPit: -2 }, k);
  });
  once('hi_bow', 1.9, (C, t, an, k) => {
    add(C, { sPit: 13, cPit: 13, nPit: 12 }, k);
  });
  once('hi_salute', 2.3, (C, t, an, k) => { // 右の拳を胸へ
    reach(C, 'R', k, 0.040, 1.250, 0.190, 26, 1);
    ori(C, 'R', 0.05, 0.95, 0.10, 0.95, -0.05, -0.20, k);
    add(C, { cPit: 3, nPit: 10 }, k);
  });
  once('hi_beckon', 2.1, (C, t, an, k) => { // 手のひらを下にした手招き
    const S = free(an) || 'R';
    const d = S === 'L' ? 1 : -1;
    const w = 0.5 + 0.5 * sin(Math.max(0, t - 0.3) * 9);
    reach(C, S, k, d * 0.265, 1.340 + 0.012 * w, 0.300, 20, 0.15 + 0.35 * w);
    ori(C, S, -d * 0.85, 0.35, 0.10, 0.10, -0.15 - 0.55 * w, 0.95, k);
    add(C, { nPit: 3, cYaw: 4, nRol: -4 }, k);
  });
  once('beard', 3.6, (C, t, an, k) => { // 空いている左手で、あごひげを上から下へなでる
    const s = Math.pow(sin(t * 2.6) * 0.5 + 0.5, 1.4);
    reach(C, 'L', k, 0.045, 1.330 - 0.085 * s, 0.235 + 0.012 * s, 12, 0.45);
    ori(C, 'L', -0.55, 0.65, -0.45, -0.75, 0.55, 0.0, k);
    add(C, { nPit: 5, nYaw: -4, nRol: 3 }, k);
  });
  once('wipebrow', 2.6, (C, t, an, k) => { // 左の手の甲でひたいをぬぐう
    const s = smooth(0.7, 1.6, t);
    reach(C, 'L', k, lerp(-0.035, 0.110, s), 1.585, 0.190, 40, 0.5);
    ori(C, 'L', -0.15, 0.55, -0.70, -0.95, 0.20, 0.05, k);
    add(C, { nPit: 7, cPit: 2, nYaw: 6 * (s - 0.5) }, k);
  });
  once('look', 4.2, (C, t, an, k) => {
    add(C, { nYaw: 34, cYaw: 9, nPit: -3 }, k * sin(t * 1.55));
  });

  // 子どもの仕草。両手を上げて跳ねる / おなかを押さえて笑う
  clip('kid_cheer', { dur: 1.5, mask: undefined, out: 0.25 }, null);
  clips.kid_cheer.fn = (C, t, an) => {
    stand(C, an);
    const k = smooth(0, 0.18, t) * (1 - smooth(1.2, 1.5, t));
    const h = Math.max(0, sin(t * 10.5)) * k;
    set(C, { hy: -0.05 * k + 0.13 * h, FLy: 0.12 * h, FRy: 0.12 * h, nPit: -10 * k, cPit: -6 * k, jaw: 7 * k });
    for (const S of ['L', 'R']) {
      const d = S === 'L' ? 1 : -1;
      hand(C, S, d * lerp(0.23, 0.27, k), lerp(0.90, 1.70, k) + 0.04 * h, lerp(0.05, 0.10, k), 30, 0.8 * k + 0.2);
      if (k > 0.02) ori(C, S, -d * 0.8, 0.0, 0.3, 0, 1, 0.1, k);
    }
  };
  once('kid_laugh', 1.6, (C, t, an, k) => {
    const w = sin(t * 17) * k;
    hand(C, 'L', 0.04, 1.02, 0.150, 20, 0.5);
    hand(C, 'R', -0.05, 1.05, 0.160, 20, 0.5);
    C[CH.iL] = C[CH.iR] = k;
    add(C, { sPit: 12, cPit: 10 + 2 * w, nPit: -6 + 3 * w }, k);
    C[CH.jaw] = 8 * k;
    C[CH.lid] = 0.7 * k;
  });

  // ======== 弓 ========
  // 左手に弓を立て、右手で引き絞って放つ。hit で矢が離れる
  const BOW = { p: [0.10, 1.36, 0.56], b: [0.10, 0.98, 0.10], e: [-0.55, 0.10, 0.82], sw: 12, f: 0.95 };
  clip('shoot', { dur: 0.95, out: 0.2, hit: 0.56 }, [
    [0.0, { h: [0, -0.05, 0], hr: [-50, 2, 0], s: [-4, 2, 0], c: [-4, 0, 0], n: [56, -2, 0], L: { p: [0.18, 1.16, 0.40], b: [0.45, 0.85, 0.20], e: [-0.40, 0.0, 0.90], sw: 20, f: 0.95 }, R: { p: [-0.10, 1.12, 0.30], b: [0.1, 0.8, -0.3], e: [0.6, -0.2, 0.7], sw: 24, f: 0.6 }, FL: [0.02, 0, 0.20, 0, 4], FR: [0.05, 0, -0.20, 0, 60] }],
    [0.18, { h: [0, -0.07, 0.02], hr: [-60, 1, 0], s: [-6, 0, 0], c: [-8, -2, 0], n: [72, -2, 0], L: BOW, R: { p: [-0.02, 1.35, 0.42], b: [0.05, 0.92, -0.2], e: [0.35, 0.1, 0.93], sw: 4, f: 0.85 } }],
    [0.46, { h: [0, -0.08, -0.01], hr: [-66, 0, 0], s: [-9, -2, 0], c: [-13, -4, 0], n: [86, -2, 0], L: { ...BOW, p: [0.09, 1.375, 0.60] }, R: { p: [-0.13, 1.415, 0.05], b: [0.05, 0.92, -0.25], e: [0.35, 0.1, 0.93], sw: -14, f: 0.9 } }],
    [0.56, { h: [0, -0.08, -0.01], hr: [-66, 0, 0], s: [-9, -2, 0], c: [-13, -4, 0], n: [86, -2, 0], L: { ...BOW, p: [0.09, 1.375, 0.61] }, R: { p: [-0.14, 1.415, 0.03], b: [0.05, 0.92, -0.25], e: [0.35, 0.1, 0.93], sw: -16, f: 0.9 } }],
    [0.63, { h: [0, -0.075, 0.0], hr: [-66, 0, 0], s: [-11, -3, 0], c: [-16, -6, 0], n: [90, -1, 0], L: { ...BOW, p: [0.10, 1.355, 0.62] }, R: { p: [-0.24, 1.40, -0.10], b: [0.2, 0.92, -0.1], e: [0.1, 0.3, 0.95], sw: -12, f: 0.2 } }],
    [0.95, { h: [0, -0.05, 0], hr: [-50, 2, 0], s: [-4, 2, 0], c: [-4, 0, 0], n: [56, -2, 0], L: { p: [0.18, 1.16, 0.40], b: [0.45, 0.85, 0.20], e: [-0.40, 0.0, 0.90], sw: 20, f: 0.95 }, R: { p: [-0.18, 1.05, 0.20], b: [0.1, 0.8, -0.3], e: [0.4, -0.5, 0.7], sw: 24, f: 0.4 }, FL: [0.02, 0, 0.20, 0, 4], FR: [0.05, 0, -0.20, 0, 60] }],
  ]);
  clip('ready_bow', (C, t, an) => {
    const b = sin(t * 2 + an.seed);
    stand(C, an);
    set(C, { hx: 0, hy: -0.050 - 0.005 * b, hz: 0, hYaw: -46, hPit: 3, sPit: 3 + b, cPit: 1, nYaw: 44, nPit: -4, FLx: 0.02, FLz: 0.19, FLw: 4, FRx: 0.05, FRz: -0.19, FRw: 54 });
    hand(C, 'L', 0.200, 1.080 + 0.005 * b, 0.330, 20, 0.95);
    ori(C, 'L', 0.55, 0.75, 0.25, -0.40, 0.0, 0.90);
    hand(C, 'R', -0.140, 1.050 + 0.005 * b, 0.240, 24, 0.45);
    ori(C, 'R', 0.10, 0.80, -0.30, 0.60, -0.20, 0.70);
  });
  clips.ready_bow.dur = 9999;
})();
