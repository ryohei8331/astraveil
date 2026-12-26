'use strict';
// けものたちの動き。狼(wolf)・大狼(dire)・月兎(hare)・機馬(horse)は anim.js の四つ足の解き方に乗せ、
// 蠍(scorpion)だけは骨組みが違うので、下に専用の動かし役を持つ。
//
// 制御値の単位は「腰の高さ0.70mの獣」を基準にした m と度。FL/FR=後ろ足、HL/HR=前足。
// actors_beasts.js から次の値を受け取る(どれも無ければ 0 とみなす):
//   an.stalk 0..1 低く構えて忍ぶ / an.drift 進む向きと体の向きのずれ(rad) / an.snap 1→0 噛みつき / an.howl 0..1 遠吠え / an.aim 0..1 角を構える
(function () {
  const G = (window.G = window.G || {});
  const gfx = (G.gfx = G.gfx || {});
  const A = gfx.anim;
  if (!A) return;
  const { clip, clips, CH, clipSets, track, evalT } = A;
  const { lerp, smooth, clamp, damp, qmul, qrot, qeuler, D } = A.util;
  const { sin, cos, abs, pow, sqrt, PI, atan2, hypot } = Math;
  const TAU = PI * 2;
  const curve = (x, y) => {
    const t = track(x.map((v, i) => [v, y[i]]));
    return v => evalT(t, v);
  };
  const frac = q => ((q % 1) + 1) % 1;
  const env = (t, a, b, c, d) => smooth(a, b, t) * smooth(d, c, t); // a→b で上がり c→d で下がる

  // ======== 四つ足の歩き・走り ========
  // 1本の足。p: その足の位相, S: 歩幅, du: 着いている割合
  function step(C, base, toe, blade, p, S, du, lift, g, fore, o) {
    const a = S * du * (fore ? lerp(0.52, 0.6, g) : lerp(0.5, 0.55, g));
    const strike = (fore ? 4 : 10) * o.foot;
    const kick = (fore ? lerp(52, 96, g) : lerp(34, 66, g)) * o.foot;
    const off = (fore ? 26 : 38) * o.foot;
    let y = 0;
    let z;
    let pit;
    if (p < du) {
      const q = p / du;
      z = a - S * p;
      pit = lerp(strike, 0, smooth(0, 0.3, q)) - off * smooth(0.55, 1, q);
    } else {
      const q = (p - du) / (1 - du);
      const b = a - S * du;
      const m = -S * (1 - du) * 0.5;
      const s2 = q * q;
      const s3 = s2 * q;
      z = (2 * s3 - 3 * s2 + 1) * b + (s3 - 2 * s2 + q) * m + (3 * s2 - 2 * s3) * a + (s3 - s2) * m * 0.8;
      y = lift * pow(sin(PI * pow(q, 0.8)), 1.2);
      pit = q < 0.4 ? lerp(-off, -kick, smooth(0, 0.3, q)) : lerp(-kick, strike, smooth(0.4, 0.92, q));
    }
    z = clamp(z, -o.reach, o.reach);
    C[base] = o.narrow * (0.4 + 0.6 * g);
    C[base + 1] = y;
    C[base + 2] = z;
    C[base + 3] = pit;
    C[base + 4] = 2;
    C[toe] = -clamp(pit, -60, 0) * 0.55 * (p < du ? -1 : 0.6);
    if (blade >= 0) C[blade] = -z * o.blade; // 肩甲骨が足に合わせて前後へ滑る
    return z;
  }
  // 進む向きと体の向きがずれているとき(獲物を見たまま横へ回る): 体は進む側へひねり、足は残りの角度へ運び、首で相手を見続ける
  function sidle(C, an) {
    const d = an.drift || 0;
    if (abs(d) < 0.04) return;
    const by = clamp(d * 0.62, -1.05, 1.05);
    const r = d - by;
    const c = cos(r);
    const s = sin(r);
    C[CH.bYaw] += by / D;
    C[CH.sYaw] -= by / D * 0.12;
    C[CH.cYaw] -= by / D * 0.2;
    C[CH.nYaw] -= by / D * 0.68;
    for (let i = 0; i < 4; i++) {
      const f = FEET[i];
      const sd = i & 1 ? -1 : 1;
      const z = C[f + 2];
      C[f] += z * s * sd * 0.62;
      C[f + 2] = z * c;
    }
  }
  const FEET = [CH.FLx, CH.FRx, CH.HLx, CH.HRx];

  // 走りながら・立ちながら重ねる小さな動き
  function extras(C, an) {
    const t = an.time;
    const st = an.stalk || 0;
    if (st > 0) {
      C[CH.hy] -= 0.055 * st;
      C[CH.cPit] += 7 * st;
      C[CH.sPit] += 3 * st;
      C[CH.nPit] += 8 * st;
      C[CH.ear] = lerp(C[CH.ear], -30, st);
      C[CH.jaw] += (6 + 2.5 * sin(t * 5.3) + 0.8 * sin(t * 47)) * st;
      C[CH.tP] = lerp(C[CH.tP], -24, st * 0.7);
      C[CH.tY] += 6 * sin(t * 4.6) * st;
    }
    const sn = an.snap || 0; // 1 → 0
    if (sn > 0) {
      const u = 1 - sn;
      const reach = env(u, 0, 0.3, 0.45, 1);
      C[CH.nPit] += -14 * env(u, 0, 0.18, 0.25, 0.45) + 16 * env(u, 0.28, 0.45, 0.55, 1);
      C[CH.cPit] += 9 * reach;
      C[CH.hz] += 0.07 * reach;
      C[CH.jaw] += 38 * env(u, 0, 0.2, 0.32, 0.42);
      C[CH.nRol] += 16 * env(u, 0.35, 0.5, 0.6, 0.95) * (an.seed > 50 ? 1 : -1);
    }
    const hw = an.howl || 0;
    if (hw > 0) {
      C[CH.nPit] -= 58 * hw;
      C[CH.cPit] -= 8 * hw;
      C[CH.jaw] += 22 * hw + 2 * hw * sin(t * 22);
      C[CH.ear] = lerp(C[CH.ear], -34, hw);
    }
    const am = an.aim || 0;
    if (am > 0) {
      C[CH.nPit] += 30 * am;
      C[CH.nYaw] += clamp(an.aimYaw || 0, -70, 70) * am;
      C[CH.cPit] += 4 * am;
    }
  }

  // K: 速さごとの表, o: 体つきの違い
  function gait(K, o) {
    return {
      stride: v => K.stride(clamp(v * o.vs, 0.4, o.top)),
      fn(C, ph, an) {
        const v = clamp(an.speed * o.vs, 0.4, o.top);
        const S = K.stride(v);
        const du = K.duty(v);
        const lift = K.lift(v);
        const g = smooth(o.run[0], o.run[1], v);
        const w = 1 - g;
        const t = TAU * ph;
        const zl = step(C, CH.FLx, CH.TL, -1, frac(ph), S, du, lift, g, false, o);
        const zr = step(C, CH.FRx, CH.TR, -1, frac(ph - K.rh(v)), S, du, lift, g, false, o);
        step(C, CH.HLx, CH.UL, CH.JL, frac(ph - K.lf(v)), S, du, lift, g, true, o);
        step(C, CH.HRx, CH.UR, CH.JR, frac(ph - K.rf(v)), S, du, lift, g, true, o);
        const fl = K.flex(v) * o.flex;
        const f = cos(t - 0.55);
        C[CH.hy] = K.low(v) + K.bob(v) * o.bob * (g * cos(t - 3.3) - w * cos(2 * t));
        C[CH.hz] = 0.02 * g * sin(t);
        C[CH.hPit] = -fl * 0.9 * f - 2 * g;
        C[CH.sPit] = fl * 0.95 * f;
        C[CH.cPit] = fl * 0.55 * cos(t - 0.9) + 1.6 * w * cos(2 * t + 0.6);
        // 歩きでは腰と肩が逆へ振れ、体重が左右へ移る
        C[CH.hYaw] = w * (4 * sin(t) + 6 * (zl - zr));
        C[CH.sYaw] = -5 * w * sin(t);
        C[CH.cYaw] = -3 * w * sin(t);
        C[CH.hx] = 0.014 * w * sin(t + 0.6);
        C[CH.hRol] = o.roll * w * cos(t);
        C[CH.sRol] = -o.roll * 1.35 * w * cos(t);
        C[CH.cRol] = -o.roll * 0.4 * w * cos(t - 0.5) + 2.5 * g * sin(t);
        C[CH.nPit] = lerp(o.head[0], o.head[1], g) - (C[CH.hPit] + C[CH.sPit] + C[CH.cPit]) * 0.9 + o.nod * w * cos(2 * t - 0.7) + o.nod * 1.4 * g * cos(t - 1.2);
        C[CH.nYaw] = 4 * w * sin(t);
        C[CH.tP] = lerp(o.tail[0], o.tail[1], g) + 9 * g * sin(t);
        C[CH.tY] = 10 * w * sin(t - 0.6);
        C[CH.tC] = lerp(-3, 2, g);
        C[CH.ear] = -22 * g * o.ears;
        C[CH.jaw] = 9 * g * (0.6 + 0.4 * sin(t)) * o.pant;
        sidle(C, an);
        extras(C, an);
      },
    };
  }
  const V = [0.5, 1.3, 2.6, 4.2, 6.5, 9];
  const RUN = {
    stride: curve(V, [0.62, 0.95, 1.35, 1.95, 2.75, 3.4]),
    duty: curve(V, [0.68, 0.62, 0.48, 0.38, 0.3, 0.25]),
    lift: curve(V, [0.05, 0.08, 0.13, 0.17, 0.22, 0.25]),
    rh: curve(V, [0.5, 0.5, 0.5, 0.36, 0.14, 0.11]),
    lf: curve(V, [0.25, 0.27, 0.48, 0.52, 0.48, 0.46]),
    rf: curve(V, [0.75, 0.78, 0.98, 0.84, 0.62, 0.57]),
    flex: curve(V, [0, 0.5, 1.5, 9, 17, 21]),
    bob: curve(V, [0.004, 0.008, 0.018, 0.035, 0.05, 0.055]),
    low: curve(V, [-0.012, -0.018, -0.025, -0.045, -0.065, -0.08]),
  };
  const WOLF = { vs: 1, top: 9.5, run: [3, 6], foot: 1, narrow: -0.03, blade: 34, reach: 0.62, flex: 1, bob: 1.15, roll: 3.4, head: [11, 27], nod: 3, tail: [-10, -34], ears: 1, pant: 1 };
  const wolfMove = gait(RUN, WOLF);
  // 大狼: 体が大きいので、同じ速さでもゆったり大股で駆ける
  const direMove = gait(RUN, { ...WOLF, vs: 1.36, bob: 1.35, roll: 4.4, nod: 4, head: [15, 30], blade: 40 });

  // ---- 立ち姿 ----
  function put(C, o) {
    for (const k in o) C[CH[k]] = o[k];
  }
  const feet = (C, a, b, c, d) => {
    C[CH.FLz] = a;
    C[CH.FRz] = b;
    C[CH.HLz] = c;
    C[CH.HRz] = d;
  };
  function wolfIdle(C, t, an) {
    const s = an.seed || 0;
    const st = an.stalk || 0;
    const b = sin(t * (2.2 + st) + s);
    const w = sin(t * 0.45 + s);
    const tw = pow(Math.max(0, sin(t * 0.9 + s * 3)), 40);
    const q = sin(t * 0.31 + s);
    const lk = (q < 0 ? -1 : 1) * smooth(0.2, 0.7, abs(q)) * (1 - st);
    const sniff = smooth(0.55, 0.8, sin(t * 0.23 + s * 2)) * (1 - st); // ときどき地面を嗅ぐ
    C[CH.hx] = 0.014 * w;
    C[CH.hRol] = 1.6 * w;
    C[CH.hy] = -0.02 - 0.005 * b - 0.03 * sniff;
    C[CH.sPit] = 1.1 * b + 3 * sniff;
    C[CH.cPit] = -1.1 * b + 12 * sniff;
    C[CH.cYaw] = 3 * lk;
    C[CH.nYaw] = 20 * lk + 6 * sniff * sin(t * 1.4);
    C[CH.nPit] = 5 + 1.8 * b + 38 * sniff + 2 * sniff * sin(t * 9);
    C[CH.nRol] = 3 * lk;
    C[CH.tY] = 8 * sin(t * 1.7 + s);
    C[CH.tP] = 2 * b;
    C[CH.tC] = -2;
    C[CH.ear] = -30 * tw;
    C[CH.jaw] = 1.5 + 1.4 * b;
    feet(C, 0.05, -0.07, -0.02, 0.05);
    C[CH.FRp] = -6;
    C[CH.FLx] = C[CH.FRx] = 0.012;
    C[CH.HLx] = C[CH.HRx] = 0.012;
    if (st > 0) {
      // 身構え: 肩を落とし、前足を開いて踏ん張る
      C[CH.hz] = -0.05 * st;
      C[CH.HLz] += 0.07 * st;
      C[CH.HLx] += 0.03 * st;
      C[CH.HRx] += 0.03 * st;
      C[CH.nYaw] += 3 * st * sin(t * 1.1);
    }
    extras(C, an);
  }

  const REST = { h: [0, -0.02, 0], hr: [0, 0, 0], s: [0, 0, 0], c: [0, 0, 0], n: [0, 5, 0], tP: 0, tC: -2, tY: 0, ear: 0, jaw: 1, JL: 0, JR: 0, TL: 0, TR: 0, FL: [0.012, 0, 0.05, 0, 0], FR: [0.012, 0, -0.07, -6, 0], HL: [0.012, 0, -0.02, 0, 0], HR: [0.012, 0, 0.05, 0, 0] };
  // 沈みきった「ため」。飛びかかりの出だしと同じ形にして、つなぎ目を消す
  const COIL = { h: [0, -0.2, -0.19], hr: [0, -8, 0], s: [0, 9, 0], c: [0, 15, 0], n: [0, -20, 0], tP: -30, tC: 5, ear: -38, jaw: 13, JL: -14, JR: -16, FL: [0.03, 0, 0.0, -8, 0], FR: [0.03, 0, -0.12, -16, 0], HL: [0.05, 0, 0.08, 0, 0], HR: [0.05, 0, 0.15, 0, 0] };
  const BEAST = ['wolf', 'dire'];
  const both = (name, o, keys) => BEAST.forEach(k => clip(k + ':' + name, o, keys));

  // うなって沈む(攻撃の前ぶれ)
  both('windup', { dur: 1, hold: true, out: 0.05 }, [
    [0, REST],
    [0.16, { h: [0, 0.01, 0.03], n: [0, -8, 0], ear: -10, jaw: 4, HL: [0.02, 0.03, 0.04, -10, 0] }],
    [0.52, COIL],
    [0.78, { ...COIL, h: [0, -0.215, -0.205], jaw: 17, n: [2, -18, 3] }],
    [0.9, { ...COIL, h: [0, -0.225, -0.225], jaw: 15, n: [-2, -19, -2] }],
    [1, { ...COIL, h: [0, -0.215, -0.17], hr: [0, -12, 0], jaw: 20 }],
  ]);
  // 飛びかかり: 後ろ足で蹴り、伸びきって、着く直前に顎を閉じる
  both('lunge', { dur: 1, hold: true, fade: 0.03, out: 0.05 }, [
    [0, { ...COIL, hr: [0, -12, 0], off: [0, 0, 0], h: [0, -0.2, -0.12] }],
    [0.18, { h: [0, -0.03, 0.08], hr: [0, -13, 0], s: [0, -5, 0], c: [0, -3, 0], n: [4, 4, 6], off: [0, 0.04, 0], tP: 8, tC: 2, ear: -40, jaw: 34, FL: [0.02, 0, -0.16, -44, 0], FR: [0.02, 0, -0.24, -48, 0], TL: 18, TR: 20, HL: [0.0, 0.2, 0.34, -40, 0], HR: [0.0, 0.17, 0.4, -32, 0], JL: -18, JR: -20 }],
    [0.5, { h: [0, 0.02, 0.1], hr: [0, -2, 0], s: [0, 2, 0], c: [0, 3, 0], n: [6, 2, 12], off: [0, 0.2, 0], tP: 16, jaw: 46, FL: [0.0, 0.12, -0.42, -76, 0], FR: [0.0, 0.16, -0.36, -80, 0], TL: 26, TR: 26, HL: [0.0, 0.1, 0.52, -8, 0], HR: [0.0, 0.06, 0.56, -4, 0], JL: -20, JR: -20 }],
    [0.76, { h: [0, -0.01, 0.13], hr: [0, 10, 0], s: [0, 5, 0], c: [0, 7, 0], n: [2, 10, 8], off: [0, 0.14, 0], tP: 26, jaw: 44, FL: [0.0, 0.18, -0.2, -60, 0], FR: [0.0, 0.2, -0.1, -58, 0], HL: [0.02, 0.0, 0.48, 6, 0], HR: [0.02, 0.0, 0.44, 4, 0] }],
    [0.88, { n: [-12, 20, -14], jaw: 1, off: [0, 0.05, 0], hr: [0, 11, 0] }],
    [1, { h: [0, -0.1, 0.1], hr: [0, 9, 0], s: [0, 6, 0], c: [0, 13, 0], n: [-8, 14, -10], off: [0, 0, 0], tP: 30, tC: 4, jaw: 0, FL: [0.02, 0.14, 0.16, -24, 0], FR: [0.02, 0.12, 0.24, -18, 0], TL: 4, TR: 4, HL: [0.03, 0, 0.3, 0, 0], HR: [0.03, 0, 0.24, 0, 0], JL: -8, JR: -6 }],
  ]);
  // 着地してすべり、踏ん張って体を起こす(反撃のすき)
  both('recover', { dur: 1, out: 0.16 }, [
    [0, { h: [0, -0.1, 0.1], hr: [0, 9, 0], s: [0, 6, 0], c: [0, 13, 0], n: [-8, 14, -10], tP: 30, tC: 4, jaw: 0, ear: -36, FL: [0.02, 0.14, 0.16, -24, 0], FR: [0.02, 0.12, 0.24, -18, 0], TL: 4, TR: 4, HL: [0.03, 0, 0.3, 0, 0], HR: [0.03, 0, 0.24, 0, 0], JL: -8, JR: -6 }],
    [0.2, { h: [0.02, -0.21, 0.04], hr: [9, 4, 5], s: [4, 6, 3], c: [3, 12, 2], n: [12, 6, 8], tP: 12, FL: [0.04, 0, 0.27, 0, 0], FR: [0.05, 0, 0.12, 0, 0], HL: [0.06, 0, 0.34, 6, 0], HR: [0.06, 0, 0.24, 4, 0], JL: -12, JR: -8 }],
    [0.48, { h: [0.015, -0.13, -0.03], hr: [4, 2, 2], s: [2, 3, 1], c: [2, 7, 0], n: [-14, 12, -12], jaw: 9, tP: -8, ear: -20, FL: [0.02, 0, 0.18, 0, 0], FR: [0.03, 0, 0.0, 0, 0], HL: [0.03, 0, 0.12, 0, 0], HR: [0.03, 0.02, 0.1, -8, 0] }],
    [0.64, { n: [12, 9, 10], jaw: 6 }],
    [0.8, { h: [0, -0.05, -0.01], n: [-4, 7, -3], jaw: 5 }],
    [1, REST],
  ]);
  // その場での噛みつき(連れているときの攻撃にも使う)
  both('bite', { dur: 1, out: 0.16, hit: 0.46 }, [
    [0, REST],
    [0.26, { ...COIL, h: [0, -0.13, -0.15], jaw: 8 }],
    [0.38, { h: [0, -0.03, 0.14], hr: [0, -9, 0], s: [0, -4, 0], c: [0, -2, 0], n: [6, 2, 10], tP: 18, tC: 0, jaw: 42, FL: [0.02, 0, -0.02, -26, 0], FR: [0.02, 0, -0.14, -34, 0], TL: 14, TR: 18, HL: [0.0, 0.17, 0.28, -40, 0], HR: [0.0, 0.14, 0.32, -34, 0], JL: -16, JR: -16 }],
    [0.46, { h: [0, 0.01, 0.3], hr: [0, -5, 0], c: [0, 6, 0], n: [6, 12, 14], tP: 26, jaw: 38, FL: [0.02, 0, 0.0, -46, 0], FR: [0.02, 0, -0.12, -52, 0], HL: [0, 0.12, 0.5, -14, 0], HR: [0, 0.08, 0.52, -10, 0] }],
    [0.52, { h: [0, -0.05, 0.33], hr: [0, 3, 0], c: [0, 9, 0], n: [-14, 20, -18], jaw: 0, HL: [0.02, 0, 0.48, 4, 0], HR: [0.02, 0, 0.44, 0, 0] }],
    [0.62, { h: [0, -0.08, 0.28], hr: [4, 3, 0], c: [4, 8, 0], n: [20, 14, 18], jaw: 1, FL: [0.02, 0.04, 0.26, -10, 0], FR: [0.02, 0.04, 0.06, -36, 0], TL: 0, TR: 8, HL: [0.03, 0, 0.4, 0, 0], HR: [0.03, 0, 0.38, 0, 0] }],
    [0.74, { h: [0, -0.06, 0.2], n: [-10, 8, -8], tP: -6, FR: [0.02, 0, 0.1, 0, 0], HR: [0.02, 0.03, 0.26, -10, 0] }],
    [1, REST],
  ]);
  both('hurt', { dur: 0.42, fade: 0.04, out: 0.16 }, [
    [0, REST],
    [0.07, { h: [0.03, -0.06, -0.12], hr: [10, 7, 9], s: [10, -10, 10], c: [14, -13, 8], n: [30, -28, 26], tP: 12, tC: 8, tY: -24, ear: -40, jaw: 30, FL: [0.02, 0, 0.0, 0, 0], FR: [0.03, 0.05, -0.16, -20, 0], HL: [0.02, 0.1, -0.06, -40, 0], HR: [0.04, 0.02, -0.03, -14, 0] }],
    [0.17, { h: [0.045, -0.14, -0.17], hr: [8, 4, 6], s: [7, 4, 6], c: [8, 7, 4], n: [14, 14, 10], tP: 26, tC: 6, jaw: 14, FL: [0.04, 0, -0.08, -8, 0], FR: [0.05, 0, -0.24, -10, 0], HL: [0.04, 0, -0.1, 0, 0], HR: [0.05, 0, -0.14, -4, 0] }],
    [0.42, { ...REST, h: [0, -0.04, -0.05], HL: [0.012, 0, -0.07, 0, 0], HR: [0.012, 0, -0.02, 0, 0] }],
  ]);
  // ふらつき(痺れ・体勢崩し)
  for (const k of BEAST) {
    clip(k + ':stagger', { dur: 2.4, loop: true, hold: true, fade: 0.12, out: 0.25 }, null);
    clips[k + ':stagger'].fn = (C, t) => {
      const a = t / 2.4 * TAU;
      put(C, { hy: -0.13 - 0.02 * sin(2 * a), hx: 0.05 * sin(a), hRol: 7 * sin(a), hPit: 2, sRol: -4 * sin(a - 0.4), sPit: 4, cPit: 12 + 3 * sin(2 * a), cRol: 5 * sin(a - 0.8), nPit: 30 + 5 * sin(2 * a + 1), nYaw: 14 * sin(a - 1), nRol: 16 * sin(a - 1.2), tP: 26, tC: 6, tY: 9 * sin(a), ear: -40, jaw: 16 + 4 * sin(2 * a), lid: 0.5 });
      put(C, { FLx: 0.07, FRx: 0.06, HLx: 0.09, HRx: 0.08, FLz: 0.02, FRz: -0.1, HLz: 0.08, HRz: 0.0 });
    };
  }
  both('howl', { dur: 2.2, fade: 0.2, out: 0.35 }, [
    [0, REST],
    [0.4, { h: [0, -0.1, -0.07], hr: [0, 3, 0], s: [0, 6, 0], c: [0, 9, 0], n: [0, 34, 0], jaw: 1, tP: -22, ear: -30 }],
    [0.82, { h: [0, -0.05, -0.06], hr: [0, -7, 0], s: [0, -7, 0], c: [0, -13, 0], n: [4, -60, 0], jaw: 18, ear: -32, tP: 10, HL: [0.02, 0, 0.05, 0, 0], HR: [0.02, 0, 0.02, 0, 0] }],
    [1.6, { h: [0, -0.045, -0.06], c: [0, -14, 0], n: [-5, -65, 0], jaw: 23 }],
    [2.2, REST],
  ]);
  // 影から踏み出す(瞬間移動の出口): 低く伸びた姿から駆け出しの形へ
  both('emerge', { dur: 1, fade: 0, out: 0.14 }, [
    [0, { h: [0, -0.3, 0.05], hr: [0, 4, 0], s: [0, 4, 0], c: [0, 8, 0], n: [0, 4, 0], jaw: 24, ear: -40, tP: 24, FL: [0.02, 0, -0.38, -50, 0], FR: [0.02, 0, -0.28, -44, 0], HL: [0.02, 0.05, 0.42, -6, 0], HR: [0.02, 0.0, 0.3, 0, 0] }],
    [0.5, { h: [0, -0.12, 0.06], hr: [0, 8, 0], c: [0, 9, 0], n: [0, -6, 0], jaw: 10, tP: 8, FL: [0.02, 0.1, 0.1, -20, 0], FR: [0.02, 0.06, 0.2, -10, 0], HL: [0.03, 0, 0.2, 0, 0], HR: [0.03, 0, 0.1, 0, 0] }],
    [1, REST],
  ]);
  // 倒れる: 前脚から崩れ、横へ落ち、尾と頭が遅れて着く
  both('death', { dur: 1.25, hold: true, fade: 0.05, out: 0.3 }, [
    [0, { ...REST, b: [0, 0, 0], off: [0, 0, 0], bPy: 0.05, lid: 0 }],
    [0.16, { h: [-0.03, -0.1, -0.05], hr: [-6, 6, -6], s: [-6, -8, -4], c: [-8, -10, 0], n: [-20, -26, -12], jaw: 26, tP: 14, FL: [0.02, 0, 0.0, -8, 0], FR: [0.02, 0.0, -0.08, -14, 0], HL: [0.0, 0, 0.1, 0, 0], HR: [0.0, 0.05, 0.04, -30, 0] }],
    [0.46, { h: [-0.02, -0.38, 0.0], hr: [-4, 12, -14], s: [-6, 6, -10], c: [-10, 8, -6], n: [-18, 14, -10], jaw: 10, tP: 10, ear: -30, FL: [0.02, 0, 0.12, -10, 0], FR: [-0.02, 0.0, 0.1, -20, 0], HL: [0, 0.02, 0.0, -60, 0], HR: [0.0, 0.02, -0.06, -66, 0], b: [0, 0, -16] }],
    [0.76, { h: [0, -0.1, 0], hr: [0, 0, 0], s: [-3, 5, 0], c: [-6, 5, 0], n: [8, 6, 10], jaw: 14, tP: 6, tC: 4, FL: [-0.02, 0.1, 0.18, -40, 0], FR: [0, 0.03, 0.1, -30, 0], HL: [-0.02, 0.1, 0.1, -60, 0], HR: [0, 0.02, 0.02, -50, 0], b: [0, 0, -88], off: [-0.3, 0.085, 0] }],
    [0.92, { b: [0, 0, -92], off: [-0.3, 0.09, 0], n: [-10, 30, 2], jaw: 7, tP: 32, FL: [-0.02, 0.07, 0.16, -46, 0] }],
    [1.25, { b: [0, 0, -90], off: [-0.3, 0.08, 0], h: [0, -0.1, 0], hr: [0, 0, 0], s: [-3, 5, 0], c: [-6, 5, 0], n: [-10, 30, 2], jaw: 8, lid: 1, tP: 30, tC: 6, FL: [-0.02, 0.07, 0.16, -46, 0], FR: [0, 0.03, 0.1, -30, 0], HL: [-0.02, 0.08, 0.1, -60, 0], HR: [0, 0.02, 0.02, -50, 0] }],
  ]);
  // 仲間になった犬: おすわり / 力尽きて伏せる
  const SIT = { h: [0, -0.4, -0.02], hr: [0, -42, 0], s: [0, 8, 0], c: [0, 4, 0], n: [0, 28, 0], FL: [0.05, -0.1, 0.24, 44, 6], FR: [0.05, -0.1, 0.24, 44, 6], HL: [0, 0, -0.06, 0, 0], HR: [0, 0, -0.04, 0, 0], JL: 8, JR: 8 };
  const LIE = { h: [0, -0.5, 0], hr: [0, 0, 5], s: [0, 2, 0], c: [0, 4, 0], n: [6, 20, 4], tP: 24, tY: 18, ear: -12, jaw: 2, lid: 0.8, FL: [0.08, 0, 0.18, 30, 0], FR: [0.04, 0, 0.2, 30, 0], HL: [0.03, -0.08, 0.32, 60, 0], HR: [0.03, -0.08, 0.28, 60, 0] };
  both('sit', { dur: 6, loop: true, hold: true, fade: 0.35, out: 0.25 }, [
    [0, { ...SIT, tP: 14, tY: -12, ear: 0, jaw: 9 }],
    [1.5, { ...SIT, n: [14, 24, 6], tP: 14, tY: 14, ear: -4, jaw: 12 }],
    [3, { ...SIT, tP: 14, tY: -14, ear: 0, jaw: 9 }],
    [4.5, { ...SIT, n: [-12, 26, -5], tP: 14, tY: 14, ear: -12, jaw: 11 }],
    [6, { ...SIT, tP: 14, tY: -12, ear: 0, jaw: 9 }],
  ]);
  both('down', { dur: 4, loop: true, hold: true, fade: 0.3, out: 0.3 }, [[0, LIE], [2, { ...LIE, h: [0, -0.492, 0], n: [6, 22, 4] }], [4, LIE]]);

  clip('wolf:idle', wolfIdle);
  clip('dire:idle', (C, t, an) => {
    wolfIdle(C, t * 0.72, an);
    C[CH.hx] *= 1.6;
    C[CH.hRol] *= 1.7;
    C[CH.nPit] += 6;
    C[CH.cPit] += 3;
  });
  for (const k of BEAST) clips[k + ':idle'].dur = 9999;
  clipSets.wolf = { idle: 'wolf:idle', move: wolfMove, gaits: { walk: 1.2, trot: 2.8, run: 5.5 } };
  clipSets.dire = { idle: 'dire:idle', move: direMove, gaits: { walk: 1, trot: 2, run: 4 } };

  // ======== 月兎: 跳ねて進む ========
  // 前足が順に着き、体を丸めて後ろ足がその前へ出て、両足で蹴って浮く
  const HV = [0.6, 2, 4.7, 8, 12, 16];
  const HARE = {
    stride: curve(HV, [0.8, 1.5, 2.5, 3.9, 5.4, 6.4]),
    duty: curve(HV, [0.52, 0.4, 0.28, 0.2, 0.15, 0.13]),
    lift: curve(HV, [0.08, 0.14, 0.22, 0.28, 0.32, 0.34]),
    air: curve(HV, [0.05, 0.1, 0.17, 0.24, 0.3, 0.32]),
    flex: curve(HV, [7, 13, 20, 27, 31, 32]),
  };
  const HO = { foot: 0.9, narrow: 0, blade: 30, reach: 0.72 };
  const hareMove = {
    stride: v => HARE.stride(clamp(v * 1.56, 0.6, 16)),
    fn(C, ph, an) {
      const v = clamp(an.speed * 1.56, 0.6, 16);
      const S = HARE.stride(v);
      const du = HARE.duty(v);
      const l = HARE.lift(v);
      const g = smooth(2, 8, v);
      const t = TAU * ph;
      step(C, CH.FLx, CH.TL, -1, frac(ph), S, du, l * 1.1, g, false, HO);
      step(C, CH.FRx, CH.TR, -1, frac(ph - 0.035), S, du, l * 1.1, g, false, HO);
      step(C, CH.HLx, CH.UL, CH.JL, frac(ph - 0.56), S, du * 0.8, l, g, true, HO);
      step(C, CH.HRx, CH.UR, CH.JR, frac(ph - 0.68), S, du * 0.8, l, g, true, HO);
      // 後ろ足で蹴ったあと(位相 du〜0.56)に大きく浮く
      const f = frac((ph - du * 0.75) / 1);
      const air = f < 0.42 ? sin(f / 0.42 * PI) : 0;
      const fl = HARE.flex(v);
      const q = cos(t - 0.35); // 1=丸まる -1=伸びる
      C[CH.by] = HARE.air(v) * air;
      C[CH.hy] = -0.05 - 0.05 * g + 0.03 * q;
      C[CH.hPit] = -fl * 0.55 * q + 10 * sin(t - 0.7);
      C[CH.sPit] = fl * 1.0 * q;
      C[CH.cPit] = fl * 0.55 * q - 12 * sin(t - 0.7) * 0.6;
      C[CH.nPit] = lerp(4, 18, g) - (C[CH.hPit] + C[CH.sPit] + C[CH.cPit]) * 0.85;
      C[CH.ear] = -14 - 48 * g + 9 * sin(t - 1.4);
      C[CH.tP] = 14 * sin(t);
      C[CH.jaw] = 0;
      sidle(C, an);
      extrasHare(C, an);
    },
  };
  function extrasHare(C, an) {
    const h = an.stalk || 0; // 敵対: 低く、耳を伏せ、相手から目を離さない
    if (h > 0) {
      C[CH.hy] -= 0.07 * h;
      C[CH.cPit] += 5 * h;
      C[CH.ear] = lerp(C[CH.ear], -54, 0.75 * h);
    }
    const sn = an.snap || 0;
    if (sn > 0) {
      const u = 1 - sn;
      C[CH.cPit] += 12 * env(u, 0, 0.3, 0.4, 1);
      C[CH.nRol] += 14 * env(u, 0, 0.3, 0.5, 1);
    }
  }
  clip('hare:idle', (C, t, an) => {
    const s = an.seed || 0;
    const h = an.stalk || 0;
    const b = sin(t * 2.9 + s);
    const nose = sin(t * 23) * (0.5 + 0.5 * sin(t * 1.3 + s));
    const up = smooth(0.1, 0.5, sin(t * 0.37 + s)) * (1 - h); // ときどき立ち上がって耳を澄ます
    const q = sin(t * 0.53 + s * 2);
    const lk = (q < 0 ? -1 : 1) * smooth(0.25, 0.6, abs(q));
    C[CH.hy] = -0.19 + 0.02 * up - 0.004 * b;
    C[CH.hz] = -0.04 * up;
    C[CH.hPit] = -13 - 34 * up;
    C[CH.sPit] = 13 - 12 * up + 1.2 * b;
    C[CH.cPit] = 2 - 6 * up - 1.2 * b;
    C[CH.nPit] = 6 + 44 * up + 1.4 * nose;
    C[CH.nYaw] = (13 * lk + 5 * q) * (1 - h * 0.7);
    C[CH.nRol] = 4 * lk;
    C[CH.ear] = -10 + 8 * up - 26 * pow(Math.max(0, sin(t * 1.1 + s * 3)), 30);
    C[CH.tP] = 4 * b;
    C[CH.FLz] = 0.2;
    C[CH.FRz] = 0.17;
    C[CH.HLz] = -0.02 + 0.02 * up;
    C[CH.HRz] = 0.03;
    C[CH.HLy] = 0.3 * up;
    C[CH.HRy] = 0.26 * up;
    C[CH.HLp] = -60 * up;
    C[CH.HRp] = -66 * up;
    extrasHare(C, an);
  });
  clips['hare:idle'].dur = 9999;
  const HREST = { h: [0, -0.19, 0], hr: [0, -13, 0], s: [0, 13, 0], c: [0, 4, 0], n: [0, 6, 0], ear: -30, tP: 0, FL: [0, 0, 0.2, 0, 0], FR: [0, 0, 0.17, 0, 0], HL: [0, 0, -0.02, 0, 0], HR: [0, 0, 0.03, 0, 0], TL: 0, TR: 0, JL: 0, JR: 0 };
  const HCOIL = { h: [0, -0.24, -0.16], hr: [0, -14, 0], s: [0, 16, 0], c: [0, 14, 0], n: [0, -14, 0], ear: -58, tP: -20, FL: [0.03, 0, 0.12, 0, 0], FR: [0.03, 0, 0.08, 0, 0], HL: [0.03, 0, 0.12, 0, 0], HR: [0.03, 0, 0.18, 0, 0] };
  clip('hare:windup', { dur: 1, hold: true, out: 0.05 }, [[0, HREST], [0.4, HCOIL], [0.85, { ...HCOIL, h: [0, -0.255, -0.19] }], [1, { ...HCOIL, h: [0, -0.22, -0.12], hr: [0, -18, 0] }]]);
  clip('hare:lunge', { dur: 1, hold: true, fade: 0.03, out: 0.06 }, [
    [0, { ...HCOIL, off: [0, 0, 0], b: [0, 0, 0], bPy: 0.75 }],
    [0.16, { h: [0, 0.04, 0.08], hr: [0, -16, 0], s: [0, -14, 0], c: [0, -8, 0], n: [0, 20, 0], ear: -70, off: [0, 0.3, 0], FL: [0, 0, -0.3, -60, 0], FR: [0, 0, -0.34, -62, 0], TL: 20, TR: 20, HL: [0, 0.2, 0.3, -40, 0], HR: [0, 0.2, 0.34, -40, 0] }],
    [0.5, { h: [0, 0.06, 0.1], hr: [0, 0, 0], s: [0, -8, 0], c: [0, -4, 0], n: [0, 10, 0], off: [0, 0.75, 0], b: [0, 0, 180], FL: [0, 0.1, -0.5, -80, 0], FR: [0, 0.12, -0.46, -80, 0], HL: [0, 0.16, 0.5, -20, 0], HR: [0, 0.14, 0.52, -20, 0] }],
    [0.84, { h: [0, 0, 0.08], hr: [0, 10, 0], s: [0, 14, 0], c: [0, 10, 0], n: [0, -10, 0], off: [0, 0.2, 0], b: [0, 0, 360], FL: [0, 0.18, 0.1, -20, 0], FR: [0, 0.18, 0.14, -20, 0], HL: [0, 0, 0.4, 0, 0], HR: [0, 0, 0.3, 0, 0] }],
    [1, { h: [0, -0.18, 0.04], hr: [0, 6, 0], s: [0, 18, 0], c: [0, 12, 0], n: [0, -14, 0], off: [0, 0, 0], b: [0, 0, 360], FL: [0.02, 0, 0.34, 0, 0], FR: [0.02, 0, 0.28, 0, 0], HL: [0.03, 0, 0.26, 0, 0], HR: [0.03, 0, 0.16, 0, 0] }],
  ]);
  clip('hare:recover', { dur: 1, out: 0.12 }, [
    [0, { h: [0, -0.18, 0.04], hr: [0, 6, 0], s: [0, 18, 0], c: [0, 12, 0], n: [0, -14, 0], ear: -50, FL: [0.02, 0, 0.34, 0, 0], FR: [0.02, 0, 0.28, 0, 0], HL: [0.03, 0, 0.26, 0, 0], HR: [0.03, 0, 0.16, 0, 0] }],
    [0.35, { h: [0.02, -0.24, -0.02], hr: [16, -4, 6], s: [10, 12, 4], c: [10, 8, 4], n: [-30, -6, -8], FL: [0.06, 0, 0.26, 0, 0], FR: [0.06, 0, 0.1, 0, 0], HL: [0.06, 0, 0.14, 0, 0], HR: [0.06, 0, 0.06, 0, 0] }],
    [1, HREST],
  ]);
  clip('hare:hurt', { dur: 0.34, fade: 0.03, out: 0.12 }, [[0, HREST], [0.06, { h: [0.04, 0.02, -0.14], hr: [14, 10, 12], s: [10, -16, 10], c: [12, -14, 8], n: [26, -24, 22], ear: 10, HL: [0.02, 0.16, 0.04, -40, 0], HR: [0.02, 0.1, 0.02, -30, 0] }], [0.16, { h: [0.04, -0.2, -0.12], hr: [6, -6, 4], s: [5, 14, 4], c: [6, 10, 2], n: [10, -6, 8], ear: -66, HL: [0.04, 0, -0.04, 0, 0], HR: [0.04, 0, -0.06, 0, 0] }], [0.34, HREST]]);
  clip('hare:stagger', { dur: 2, loop: true, hold: true, fade: 0.1, out: 0.2 }, null);
  clips['hare:stagger'].fn = (C, t) => {
    const a = t * PI;
    put(C, { hy: -0.22, hx: 0.05 * sin(a), hPit: -8, sPit: 16, cPit: 16, cRol: 8 * sin(a - 0.6), nPit: 24 + 5 * sin(2 * a), nRol: 18 * sin(a - 1), nYaw: 12 * sin(a - 0.6), ear: -20 + 30 * sin(a - 1.4), FLz: 0.12, FRz: 0.06, HLz: 0.1, HRz: 0.02, FLx: 0.05, FRx: 0.05, HLx: 0.07, HRx: 0.07, lid: 0.5 });
  };
  // 倒れるのではなく、膝を折って頭を垂れる。そのまま光になる(actors_beasts.js)
  clip('hare:death', { dur: 1.1, hold: true, fade: 0.08 }, [
    [0, HREST],
    [0.18, { h: [0, 0.02, -0.12], hr: [0, 4, 6], s: [0, -14, 4], c: [0, -14, 6], n: [6, -34, 12], ear: 6, HL: [0, 0.14, 0.08, -40, 0] }],
    [0.6, { h: [0, -0.3, -0.04], hr: [0, -16, 2], s: [0, 12, 0], c: [0, 20, 0], n: [0, 22, 0], ear: -26, FL: [0.04, 0, 0.16, 0, 0], FR: [0.04, 0, 0.14, 0, 0], HL: [0, 0, 0.02, -50, 0], HR: [0, 0, -0.02, -56, 0] }],
    [1.1, { h: [0, -0.33, -0.04], hr: [0, -18, 0], s: [0, 13, 0], c: [0, 23, 0], n: [0, 34, 0], ear: -44, lid: 1, FL: [0.04, 0, 0.16, 0, 0], FR: [0.04, 0, 0.14, 0, 0], HL: [0, 0, 0.02, -50, 0], HR: [0, 0, -0.02, -56, 0] }],
  ]);
  clipSets.hare = { idle: 'hare:idle', move: hareMove, gaits: { walk: 1, trot: 3, run: 7.5 } };

  // ======== 機馬 ========
  const horseMove = gait({ ...RUN, lift: curve(V, [0.06, 0.09, 0.16, 0.2, 0.24, 0.26]) }, { vs: 0.73, top: 9.5, run: [2.8, 4.6], foot: 0.75, narrow: -0.012, blade: 22, reach: 0.6, flex: 0.42, bob: 1.5, roll: 2, head: [2, 16], nod: 5, tail: [4, -46], ears: 0.6, pant: 0 });
  clip('horse:idle', (C, t, an) => {
    const s = an.seed || 0;
    const b = sin(t * 1.6 + s);
    const w = sin(t * 0.37 + s);
    const q = smooth(0.62, 0.8, sin(t * 0.55 + s * 2)); // 前掻き
    const p = frac(t * 1.1);
    C[CH.hx] = 0.016 * w;
    C[CH.hRol] = 1.6 * w;
    C[CH.hy] = -0.012 - 0.003 * b;
    C[CH.cPit] = -0.7 * b;
    C[CH.nPit] = 3 + 2 * b + 9 * q;
    C[CH.nYaw] = 9 * sin(t * 0.61 + s);
    C[CH.ear] = 16 * sin(t * 2.1 + s) * (sin(t * 0.8 + s) > 0.3 ? 1 : 0.2);
    C[CH.tP] = 2 * b;
    C[CH.tY] = 12 * sin(t * 1.2 + s);
    C[CH.FLz] = 0.03;
    C[CH.FRz] = -0.06;
    C[CH.FRp] = -10 * smooth(0.2, 0.6, w);
    C[CH.HLz] = -0.01;
    C[CH.HRz] = 0.02 + q * (0.16 * cos(p * TAU));
    C[CH.HRy] = q * 0.12 * Math.max(0, sin(p * TAU));
    C[CH.HRp] = -34 * q * Math.max(0, sin(p * TAU));
    extras(C, an);
  });
  clips['horse:idle'].dur = 9999;
  const MREST = { h: [0, -0.012, 0], hr: [0, 0, 0], s: [0, 0, 0], c: [0, 0, 0], n: [0, 3, 0], ear: 0, jaw: 0, tP: 0, tC: 0, JL: 0, JR: 0, FL: [0, 0, 0.03, 0, 0], FR: [0, 0, -0.06, 0, 0], HL: [0, 0, -0.01, 0, 0], HR: [0, 0, 0.02, 0, 0] };
  // 棒立ち: 後ろ脚で立ち上がり、前脚で宙を掻いて打ち下ろす
  clip('horse:rear', { dur: 1.3, fade: 0.12, out: 0.2, hit: 1.0 }, [
    [0, MREST],
    [0.22, { h: [0, -0.16, -0.1], hr: [0, -2, 0], c: [0, 6, 0], n: [0, 22, 0], FL: [0, 0, 0.12, 0, 0], FR: [0, 0, 0.06, 0, 0] }],
    [0.55, { h: [0, -0.02, 0.02], hr: [0, -46, 0], s: [0, -5, 0], c: [0, -4, 0], n: [0, 26, 0], jaw: 18, ear: -30, tP: 30, HL: [0, 0.72, 0.1, -80, 0], HR: [0, 0.62, 0.2, -60, 0], JL: -14, JR: -18 }],
    [0.72, { hr: [0, -49, 0], n: [0, 18, 0], jaw: 24, HL: [0, 0.62, 0.24, -50, 0], HR: [0, 0.76, 0.1, -84, 0] }],
    [0.9, { hr: [0, -36, 0], h: [0, -0.02, 0.06], HL: [0, 0.66, 0.2, -60, 0], HR: [0, 0.5, 0.26, -30, 0] }],
    [1.02, { h: [0, -0.1, 0.02], hr: [0, 4, 0], c: [0, 7, 0], n: [0, -4, 0], jaw: 4, tP: 0, HL: [0.02, 0, 0.12, 0, 0], HR: [0.02, 0, 0.08, 0, 0], JL: 0, JR: 0 }],
    [1.3, MREST],
  ]);
  clip('horse:hurt', { dur: 0.4, fade: 0.04, out: 0.15 }, [[0, MREST], [0.08, { h: [0.03, -0.04, -0.06], hr: [5, 4, 5], s: [4, -5, 5], c: [6, -6, 5], n: [18, -16, 14], jaw: 16, ear: -30, HL: [0, 0.12, 0.04, -40, 0] }], [0.2, { h: [0.03, -0.08, -0.06], n: [8, 12, 6], HL: [0.02, 0, -0.04, 0, 0] }], [0.4, MREST]]);
  clip('horse:stagger', { dur: 2.6, loop: true, hold: true, fade: 0.15, out: 0.3 }, null);
  clips['horse:stagger'].fn = (C, t) => {
    const a = t / 2.6 * TAU;
    const j = sin(t * 41) * 0.8;
    put(C, { hy: -0.08, hx: 0.04 * sin(a), hRol: 5 * sin(a), cPit: 5 + j, cRol: 4 * sin(a - 0.7), nPit: 34 + 6 * sin(2 * a) + j * 2, nYaw: 9 * sin(a - 0.8), nRol: 12 * sin(a - 1) + j, jaw: 10, ear: -30, FLx: 0.05, FRx: 0.05, HLx: 0.07, HRx: 0.07, FLz: 0.06, FRz: -0.08, HLz: 0.08, HRz: -0.02, tP: -8 });
  };
  clip('horse:death', { dur: 1.7, hold: true, fade: 0.06 }, [
    [0, { ...MREST, b: [0, 0, 0], off: [0, 0, 0], bPy: 0.05 }],
    [0.2, { h: [0, -0.05, -0.02], c: [0, -7, 4], n: [10, -26, 14], jaw: 26, HL: [0, 0.1, 0.1, -40, 0] }],
    [0.6, { h: [0, -0.12, 0.05], hr: [0, 20, 0], s: [0, 4, 0], c: [0, 4, 0], n: [6, 18, 10], jaw: 12, HL: [0.02, 0.04, -0.3, -86, 0], HR: [0.02, 0.03, -0.34, -88, 0], b: [0, 0, -4] }],
    [0.95, { h: [0, -0.36, 0.05], hr: [0, 8, -8], n: [-6, 30, 6], FL: [0.02, 0, 0.3, 0, 0], FR: [0.02, 0, 0.24, 0, 0], b: [0, 0, -22] }],
    [1.3, { h: [0, -0.12, 0], hr: [0, 0, 0], s: [0, 3, 0], c: [0, 3, 0], n: [-4, 12, 6], jaw: 6, FL: [-0.02, 0.1, 0.1, -30, 0], FR: [0, 0.02, 0.02, -20, 0], HL: [-0.02, 0.12, 0.08, -70, 0], HR: [0, 0.02, 0.0, -60, 0], b: [0, 0, -88], off: [-0.4, 0.1, 0] }],
    [1.42, { b: [0, 0, -86], off: [-0.4, 0.115, 0], n: [-10, 22, 4] }],
    [1.7, { b: [0, 0, -89], off: [-0.4, 0.1, 0], n: [-10, 24, 3], jaw: 7 }],
  ]);
  clip('horse:down', { dur: 4, loop: true, hold: true, fade: 0.3 }, [[0, { ...MREST, h: [0, -0.5, 0], n: [0, 34, 0], FL: [0.04, 0, 0.26, 20, 0], FR: [0.04, 0, 0.22, 20, 0], HL: [0, 0.06, -0.1, -90, 0], HR: [0, 0.06, -0.14, -90, 0] }]]);
  clipSets.horse = { idle: 'horse:idle', move: horseMove, gaits: { walk: 1.6, trot: 4, run: 8 } };

  // 取り付け。馬の前脚は「ひざ」が前へ折れるので、曲がる向きを変える
  function attach(I, kind) {
    I.model.meta.rig = kind;
    const R = A.rigOf(I.model);
    R.kind = kind;
    if (kind === 'horse') R.foreL.back = R.foreR.back = false;
    const an = I.anim instanceof A.Anim && I.anim.R === R && I.anim.set === clipSets[kind] ? I.anim : null;
    if (an) return an;
    A.attach(I);
    return I.anim;
  }

  // ======== 蠍 ========
  // 脚は足先の位置から逆算し、尾と鋏は「形」の表を混ぜて動かす。anim.js の Anim と同じ窓口(play/stop/playing/hit/look)を持つ。
  const POSE = {
    // [body: 上下, 前後, 前傾, 傾き] [tail: 7節の曲げ] [tw: 尾の左右] [鋏L/R: 腕の開き, 上げ, ひじ, 手首の上下, 開き]
    ready: { b: [0, 0, 0, 0], t: [0, 0, 0, 0, 0, 0, 0], c: [0, 0, 0, 0, 12] },
    dormant: { b: [-0.185, 0, 4, 0], t: [20, 22, 18, 12, 6, 0, 0], c: [-34, -22, -46, 12, 0], fold: 1 },
    guard: { b: [-0.02, 0, -6, 0], t: [4, 2, -2, -4, -4, 0, 0], c: [12, 18, -10, -6, 24] },
    windup: { b: [-0.07, -0.13, -13, 0], t: [-24, -14, -4, 6, 10, 12, 10], c: [26, 26, -14, -10, 34] },
    strike: { b: [-0.02, 0.16, 12, 0], t: [36, 34, 18, -4, -14, -14, -10], c: [-10, -4, 26, 0, 0] },
    spent: { b: [-0.09, 0.06, 8, 0], t: [28, 26, 14, -2, -8, -10, -4], c: [10, -10, 10, 4, 12] },
    hurt: { b: [-0.06, -0.1, -12, 9], t: [-16, -10, -4, 4, 6, 8, 8], c: [-18, 14, -30, 0, 4] },
    dead: { b: [-0.17, 0, 3, 8], t: [30, 34, 26, 14, 6, 0, -4], c: [24, -8, 6, 4, 18], curl: 1 },
  };
  const SEQ = {
    windup: { dur: 0.45, hold: true, k: [[0, 'guard'], [0.45, 'windup'], [0.85, 'windup'], [1, 'windup']] },
    lunge: { dur: 0.28, hold: true, k: [[0, 'windup'], [0.4, 'strike'], [1, 'strike']] },
    recover: { dur: 0.55, k: [[0, 'strike'], [0.25, 'spent'], [0.55, 'spent'], [1, 'ready']] },
    awaken: { dur: 0.9, k: [[0, 'dormant'], [0.12, 'dormant'], [0.42, 'windup'], [0.72, 'guard'], [1, 'ready']] },
    bite: { dur: 0.6, k: [[0, 'ready'], [0.25, 'windup'], [0.48, 'strike'], [0.65, 'strike'], [1, 'ready']] },
    hurt: { dur: 0.36, k: [[0, 'ready'], [0.2, 'hurt'], [0.5, 'hurt'], [1, 'ready']] },
    death: { dur: 1.1, hold: true, k: [[0, 'hurt'], [0.25, 'hurt'], [0.75, 'dead'], [1, 'dead']] },
    dormant: { dur: 1, hold: true, k: [[0, 'dormant'], [1, 'dormant']] },
    down: { dur: 1, hold: true, k: [[0, 'dormant'], [1, 'dormant']] },
  };
  const PN = 19; // body4 + tail7 + claw5 + fold + curl + 予備1
  const flat = {};
  for (const n in POSE) {
    const p = POSE[n];
    flat[n] = Float32Array.from([...p.b, ...p.t, ...p.c, p.fold || 0, p.curl || 0, 0]);
  }
  const q0 = new Float32Array(4);
  const q1 = new Float32Array(4);
  const q2 = new Float32Array(4);
  const v0 = [0, 0, 0];
  const v1 = [0, 0, 0];
  class Scorpion {
    constructor(I) {
      this.I = I;
      const M = I.model;
      const id = n => M.id[n];
      const r = n => {
        const i = id(n) * 3;
        return [M.rest[i], M.rest[i + 1], M.rest[i + 2]];
      };
      this.body = id('body');
      this.abd = id('abd');
      this.abd2 = id('abd2');
      this.tail = [1, 2, 3, 4, 5, 6, 7].map(i => id('tail' + i));
      this.jaw = [id('jawL'), id('jawR')];
      this.claw = ['L', 'R'].map((s, k) => ({ a: id('pa' + s), f: id('pf' + s), h: id('ph' + s), k: id('pk' + s), s: k ? -1 : 1 }));
      // 脚: 付け根から見た平面の2本の骨として解く
      this.legs = [];
      const tips = M.meta.legs;
      ['L', 'R'].forEach((s, k) => {
        for (let i = 0; i < 4; i++) {
          const n = s + (i + 1);
          const H = r('la' + n);
          const K = r('lb' + n);
          const F = tips[k * 4 + i][3];
          const d = [F[0] - H[0], 0, F[2] - H[2]];
          const reach = hypot(d[0], d[2]);
          const u = [K[0] - H[0], K[1] - H[1], K[2] - H[2]];
          const w = [F[0] - K[0], F[1] - K[1], F[2] - K[2]];
          const L = {
            a: id('la' + n), b: id('lb' + n), c: id('lc' + n), H, F: F.slice(), la: hypot(...u), lb: hypot(...w), s: k ? -1 : 1, i,
            pa: atan2(u[1], hypot(u[0], u[2])), pb: atan2(w[1], hypot(w[0], w[2])), yaw: atan2(d[0], d[2]), reach,
            // 交互に4本ずつ運ぶ
            ph: (i + k) % 2 ? 0.5 : 0, foot: [0, 0, 0], set: false, from: [0, 0, 0], sw: 1,
          };
          this.legs.push(L);
        }
      });
      this.P = Float32Array.from(flat.ready);
      this.Q = new Float32Array(PN);
      this.time = Math.random() * 10;
      this.seed = Math.random() * 100;
      this.phase = 0;
      this.speed = 0;
      this.lx = I.pos[0];
      this.lz = I.pos[2];
      this.vx = 0;
      this.vz = 0;
      this.act = null;
      this.w = 0;
      this.alert = 0;
      this.alertTo = 0;
      this.stun = 0;
      this.hv = 0;
      this.hp = 0;
      this.hr = 0;
      this.tv = 0;
      this.ta = 0;
      this.lyaw = I.yaw;
      this.look = null;
      this.lk = 0;
      this.layers = [];
      this.ground = null;
      this.forced = null;
      I.anim = this;
    }
    list() {
      return Object.keys(SEQ);
    }
    play(n, o = {}) {
      const c = SEQ[n];
      if (!c) return null;
      this.Q.set(this.P); // いまの形から滑らかに入る
      this.act = { n, c, t: 0, dur: o.dur || c.dur, hold: o.hold === undefined ? !!c.hold : o.hold, fade: o.fade === undefined ? 0.07 : o.fade, el: 0, at: null };
      return this.act;
    }
    stop() {
      this.Q.set(this.P);
      this.act = null;
      this.back = 0.2;
    }
    playing(n) {
      return !!this.act && this.act.n === n;
    }
    demo(n) {
      this.forced = n === 'walk' ? 1.4 : n === 'run' ? 4 : null;
      if (!this.forced) this.play(n);
    }
    hit(angle, power = 1) {
      const a = angle - this.I.yaw;
      this.hv += -cos(a) * 7 * power;
      this.hr += sin(a) * 7 * power;
    }
    update(dt) {
      const I = this.I;
      const Q = I.q;
      const T = I.t;
      const P = this.P;
      this.time += dt;
      const t = this.time;
      // --- 速さ ---
      let dx = I.pos[0] - this.lx;
      let dz = I.pos[2] - this.lz;
      this.lx = I.pos[0];
      this.lz = I.pos[2];
      if (hypot(dx, dz) > 3) {
        dx = dz = 0;
        for (const L of this.legs) L.set = false;
      }
      if (this.forced) {
        dx = sin(I.yaw) * this.forced * dt;
        dz = cos(I.yaw) * this.forced * dt;
      }
      const sc = I.scale;
      if (dt > 0) {
        this.vx = damp(this.vx, dx / dt / sc, 14, dt);
        this.vz = damp(this.vz, dz / dt / sc, 14, dt);
      }
      const v = (this.speed = hypot(this.vx, this.vz));
      let dy = I.yaw - this.lyaw;
      this.lyaw = I.yaw;
      dy = atan2(sin(dy), cos(dy));
      const turn = dt > 0 ? clamp(dy / dt, -6, 6) : 0;
      // --- 形 ---
      this.alert = damp(this.alert, this.alertTo, 5, dt);
      const A0 = flat.ready;
      const G0 = flat.guard;
      const B = this.act;
      if (B) {
        B.el += dt;
        if (B.at !== null) B.t = clamp(B.at, 0, 1);
        else B.t += dt / B.dur;
        const u = Math.min(1, B.t);
        const k = B.c.k;
        let i = 0;
        while (i < k.length - 2 && u > k[i + 1][0]) i++;
        const a = flat[k[i][1]];
        const b = flat[k[i + 1][1]];
        const q = smooth(k[i][0], k[i + 1][0], u);
        const f = B.fade > 0 ? smooth(0, B.fade, B.el) : 1;
        for (let j = 0; j < PN; j++) P[j] = lerp(this.Q[j], lerp(a[j], b[j], q), f);
        if (B.t >= 1 && !B.hold) this.stop();
      } else {
        this.back = Math.max(0, (this.back || 0) - dt);
        for (let j = 0; j < PN; j++) P[j] = damp(P[j], lerp(A0[j], G0[j], this.alert), 11, dt);
      }
      const fold = P[16];
      const curl = P[17];
      const live = (1 - fold) * (1 - curl);
      // 眠っている間は脚と尾を縮めて水晶の下へ隠す。起きる時に伸びて出てくる
      I.bs[this.tail[0]] = lerp(1, 0.32, fold);
      for (let i = 0; i < 8; i++) I.bs[this.legs[i].a] = lerp(1, 0.3, fold);
      // --- のけぞり・ふらつき ---
      this.hv += (-190 * this.hp - 15 * this.hv) * Math.min(dt, 0.03);
      this.hp += this.hv * Math.min(dt, 0.03) * 12;
      this.hr *= Math.exp(-7 * dt);
      const dz2 = this.stun ? 1 : 0;
      this.dz = damp(this.dz || 0, dz2, 6, dt);
      const wob = this.dz * sin(t * 3.4);
      Q.fill(0);
      T.fill(0);
      for (let i = 3; i < Q.length; i += 4) Q[i] = 1;
      const br = sin(t * 2.1 + this.seed);
      const bob = 0.012 * smooth(0.2, 2, v) * sin(this.phase * TAU * 2);
      const cy = P[0] + 0.006 * br * live + bob - 0.06 * this.dz;
      const bi = this.body * 3;
      T[bi] = 0.03 * wob;
      T[bi + 1] = cy;
      T[bi + 2] = P[1];
      const pit = P[2] + this.hp * 0.8 + 2 * smooth(1, 5, v);
      const rol = P[3] + this.hr * 1.2 + 6 * wob + 2.2 * live * smooth(0.2, 2, v) * sin(this.phase * TAU);
      qeuler(Q, this.body * 4, clamp(turn * 1.5, -6, 6), pit, rol);
      qeuler(Q, this.abd * 4, -clamp(turn * 3, -14, 14), -2 + 1.5 * br * live + 4 * fold, 0);
      qeuler(Q, this.abd2 * 4, -clamp(turn * 3, -14, 14), -2 + 1.5 * br * live + 6 * fold, 0);
      // --- 尾: 曲げ+左右のゆらぎ+振り遅れ ---
      this.tv += (-60 * (this.ta - clamp(-turn * 5, -26, 26)) - 9 * this.tv) * Math.min(dt, 0.03);
      this.ta += this.tv * Math.min(dt, 0.03);
      for (let i = 0; i < 7; i++) {
        const sw = live * (3.2 * sin(t * 1.35 + this.seed - i * 0.55) + (this.alert > 0.5 ? 2.5 * sin(t * 3.1 - i * 0.7) : 0));
        qeuler(Q, this.tail[i] * 4, 0, P[4 + i] + live * 1.6 * sin(t * 1.9 - i * 0.6 + this.seed) + this.dz * 7, sw + this.ta * 0.22);
      }
      // --- 鋏 ---
      for (let k = 0; k < 2; k++) {
        const c = this.claw[k];
        const s = c.s;
        const n = live * sin(t * 1.5 + this.seed + k * 2.1);
        const step = live * 5 * smooth(0.2, 2, v) * sin(this.phase * TAU + k * PI);
        const o = P[11] + 3 * n;
        qeuler(Q, c.a * 4, s * o, -P[12] - 2 * n - step, 0);
        qeuler(Q, c.f * 4, s * P[13], -2 * n + 6 * this.dz, 0);
        qeuler(Q, c.h * 4, -s * 4 * n, -P[14], s * 6 * n);
        // かちかち鳴らす
        const snap = live * this.alert * pow(Math.max(0, sin(t * 2.3 + k * 2.6 + this.seed)), 24) * 18;
        qeuler(Q, c.k * 4, s * Math.max(0, P[15] * (1 + 0.15 * n) - snap), 0, 0);
      }
      const ch = 9 * live * sin(t * 6 + this.seed) * (0.4 + this.alert);
      qeuler(Q, this.jaw[0] * 4, ch, 0, 0);
      qeuler(Q, this.jaw[1] * 4, -ch, 0, 0);
      this.feet(dt, v, live, fold, curl);
      I.pose();
    }
    // 足先は地面に残り、体が進んだぶんだけ遅れてから、弧を描いて次の場所へ運ぶ
    feet(dt, v, live, fold, curl) {
      const I = this.I;
      const sc = I.scale;
      const cyw = cos(I.yaw);
      const syw = sin(I.yaw);
      const S = clamp(0.24 + v * 0.085, 0.24, 0.5); // 1歩で体が進む長さ
      this.phase = frac(this.phase + (v * dt) / (S * 2) + live * dt * Math.min(0.5, abs(this.I.yaw - (this.py || this.I.yaw)) * 6));
      this.py = this.I.yaw;
      const lvx = (this.vx * cyw - this.vz * syw) || 0; // 体から見た速さ
      const lvz = (this.vx * syw + this.vz * cyw) || 0;
      const B = I.t;
      const b3 = this.body * 3;
      const M = I.model;
      const bx = M.rest[b3] + B[b3];
      const by = M.rest[b3 + 1] + B[b3 + 1];
      const bz = M.rest[b3 + 2] + B[b3 + 2];
      const bq = I.q;
      const bj = this.body * 4;
      const mv = smooth(0.08, 0.5, v);
      for (let n = 0; n < this.legs.length; n++) {
        const L = this.legs[n];
        const p = frac(this.phase + L.ph + 0.06 * L.i);
        // 着地 0→0.55 は後ろへ流れ、残りで前へ振り出す
        let q;
        let up = 0;
        if (p < 0.55) q = 0.5 - p / 0.55;
        else {
          const u = (p - 0.55) / 0.45;
          q = -0.5 + smooth(0, 1, u);
          up = sin(u * PI);
        }
        const k = (S * 1.1) / Math.max(0.3, v);
        let fx = L.F[0] + lvx * k * q * mv;
        let fz = L.F[2] + lvz * k * q * mv;
        let fy = L.F[1] + up * (0.07 + 0.02 * v) * mv;
        // 眠り: 脚を体の下へたたむ。死: 内側へ丸まる
        const tuck = Math.max(fold * 0.62, curl * 0.5);
        fx = lerp(fx, L.H[0] + (L.F[0] - L.H[0]) * 0.25, tuck);
        fz = lerp(fz, L.H[2] + (L.F[2] - L.H[2]) * 0.25, tuck);
        fy += curl * (0.05 + 0.03 * ((L.i * 7) % 3));
        // 足もとの地面
        if (this.ground && live > 0.5) {
          const wx = I.pos[0] + (fx * cyw + fz * syw) * sc;
          const wz = I.pos[2] + (-fx * syw + fz * cyw) * sc;
          fy += clamp((this.ground(wx, wz) - I.pos[1]) / sc, -0.25, 0.25);
        }
        // 体の傾きを打ち消して、体の骨から見た目標へ
        v0[0] = fx - bx;
        v0[1] = fy - by;
        v0[2] = fz - bz;
        q0[0] = -bq[bj];
        q0[1] = -bq[bj + 1];
        q0[2] = -bq[bj + 2];
        q0[3] = bq[bj + 3];
        qrot(v1, 0, q0, 0, v0[0], v0[1], v0[2]);
        const hx = v1[0] - (L.H[0] - M.rest[b3]);
        const hy = v1[1] - (L.H[1] - M.rest[b3 + 1]);
        const hz = v1[2] - (L.H[2] - M.rest[b3 + 2]);
        const yaw = atan2(hx, hz);
        const r = hypot(hx, hz);
        const d = clamp(sqrt(r * r + hy * hy), abs(L.la - L.lb) * 1.03, (L.la + L.lb) * 0.997);
        const el = atan2(hy, r);
        const ca = clamp((L.la * L.la + d * d - L.lb * L.lb) / (2 * L.la * d), -1, 1);
        const ua = el + Math.acos(ca); // 腿の仰角(ひざは必ず上へ)
        const kx = L.la * cos(ua);
        const ky = L.la * sin(ua);
        const ub = atan2(d * sin(el) - ky, d * cos(el) - kx);
        let dyaw = yaw - L.yaw;
        dyaw = atan2(sin(dyaw), cos(dyaw));
        // 骨の回転: まず縦の面で起こし、それから水平に回す
        this.plane(q1, L.yaw, ua - L.pa);
        qeuler(q2, 0, dyaw / D, 0, 0);
        qmul(bq, L.a * 4, q2, 0, q1, 0);
        this.plane(q1, L.yaw, ub - ua - (L.pb - L.pa));
        bq[L.b * 4] = q1[0];
        bq[L.b * 4 + 1] = q1[1];
        bq[L.b * 4 + 2] = q1[2];
        bq[L.b * 4 + 3] = q1[3];
        this.plane(q1, L.yaw, -0.25 * up * mv + 0.9 * curl + 0.5 * fold);
        bq[L.c * 4] = q1[0];
        bq[L.c * 4 + 1] = q1[1];
        bq[L.c * 4 + 2] = q1[2];
        bq[L.c * 4 + 3] = q1[3];
      }
    }
    // 向き yaw の縦の面の中で、角 a だけ起こす回転
    plane(o, yaw, a) {
      const s = sin(a / 2);
      // 軸 = 進む向き × 上 …(cos yaw, 0, -sin yaw) の逆まわり
      o[0] = -cos(yaw) * s;
      o[1] = 0;
      o[2] = sin(yaw) * s;
      o[3] = cos(a / 2);
      return o;
    }
  }

  // ---- 骨1本だけを、体の姿勢を決めたあとに動かす(浮く月・ミサイル筒など、子を持たない骨) ----
  // q: 骨の向き(親から見た), x,y,z: 位置のずれ
  function leaf(I, i, q, x, y, z) {
    const M = I.model;
    const p = M.parent[i];
    const i3 = i * 3;
    const i4 = i * 4;
    const s = I.ws[p];
    qrot(v0, 0, I.wq, p * 4, (M.off[i3] + x) * s, (M.off[i3 + 1] + y) * s, (M.off[i3 + 2] + z) * s);
    I.wp[i3] = I.wp[p * 3] + v0[0];
    I.wp[i3 + 1] = I.wp[p * 3 + 1] + v0[1];
    I.wp[i3 + 2] = I.wp[p * 3 + 2] + v0[2];
    qmul(I.wq, i4, I.wq, p * 4, q, 0);
    I.q[i4] = q[0];
    I.q[i4 + 1] = q[1];
    I.q[i4 + 2] = q[2];
    I.q[i4 + 3] = q[3];
  }
  // 体の姿勢が決まった直後に fn(I, dt) を呼ぶ
  function after(I, fn) {
    const an = I.anim;
    const up = an.update;
    an.update = dt => {
      up.call(an, dt);
      fn(I, dt);
    };
  }

  gfx.beasts = { attach, Scorpion, leaf, after, scorpion: I => new Scorpion(I), POSE, SEQ };
})();
