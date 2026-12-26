'use strict';
// ASTRAVEIL フル3D: 環境(太陽・月・空・霧・露出・風)とゾーンごとの色。
// 時刻の鍵は手作り。値はリニア。G.time / G.weather / ゾーン属性だけを読む。
(() => {
  const X = G.gfx,
    L = X.lin;

  // ---- 時刻の鍵 ----
  // f:一日の割合 zen/mid/hor:空(上/中/地平) glow:太陽まわり gw:地平の明るみの広がり
  // key:主光源(太陽) up/am/dn:環境光 bnc:照り返し fog:濃さ mist:低い霧 exp:露出
  // sh/hi:影と光の色味(グレーディング) sat/con:彩度と階調
  const K = [
    {
      f: 0.0,
      zen: ['#1a2c5c', 0.2],
      mid: ['#24407a', 0.22],
      hor: ['#3a5a92', 0.24],
      hz: 7,
      glow: ['#000000', 0],
      gw: 0,
      key: ['#000000', 0],
      up: ['#3c5a9c', 0.62],
      am: ['#34508a', 0.54],
      dn: ['#26365a', 0.44],
      bnc: 0.04,
      fog: 0.0016,
      mist: 0.08,
      exp: 1.72,
      sh: [0.9, 0.97, 1.14],
      hi: [0.98, 1.0, 1.04],
      sat: 0.92,
      con: 1.0,
    },
    {
      f: 0.165,
      zen: ['#1c2f60', 0.24],
      mid: ['#30508a', 0.28],
      hor: ['#5c78a8', 0.34],
      hz: 7,
      glow: ['#c77f6a', 0.25],
      gw: 0.4,
      key: ['#000000', 0],
      up: ['#42609a', 0.62],
      am: ['#3f588c', 0.54],
      dn: ['#2c3a5a', 0.44],
      bnc: 0.04,
      fog: 0.0019,
      mist: 0.22,
      exp: 1.7,
      sh: [0.92, 0.97, 1.12],
      hi: [1.0, 0.99, 1.02],
      sat: 0.94,
      con: 1.0,
    },
    {
      f: 0.205,
      zen: ['#3f64a8', 0.52],
      mid: ['#8a9fc8', 0.62],
      hor: ['#f2b18c', 0.86],
      hz: 6,
      glow: ['#ff9a5a', 1.0],
      gw: 0.75,
      key: ['#ff9a62', 0.9],
      up: ['#7e98c8', 0.62],
      am: ['#93a0bd', 0.5],
      dn: ['#5f5c62', 0.34],
      bnc: 0.06,
      fog: 0.0018,
      mist: 0.42,
      exp: 1.18,
      sh: [0.94, 0.97, 1.1],
      hi: [1.05, 1.0, 0.95],
      sat: 1.0,
      con: 1.02,
    },
    {
      f: 0.245,
      zen: ['#4f82cc', 0.64],
      mid: ['#92b8e2', 0.74],
      hor: ['#ffd9b0', 0.94],
      hz: 6,
      glow: ['#ffb877', 1.0],
      gw: 0.5,
      key: ['#ffc48a', 2.5],
      up: ['#8fb2e0', 0.74],
      am: ['#a5b4c8', 0.56],
      dn: ['#77705f', 0.36],
      bnc: 0.09,
      fog: 0.001,
      mist: 0.3,
      exp: 1.04,
      sh: [0.95, 0.98, 1.09],
      hi: [1.04, 1.0, 0.95],
      sat: 1.04,
      con: 1.03,
    },
    {
      f: 0.31,
      zen: ['#3f7fd4', 0.66],
      mid: ['#7fb2e8', 0.8],
      hor: ['#dcebf2', 0.98],
      hz: 6.5,
      glow: ['#ffe0ac', 0.85],
      gw: 0.24,
      key: ['#ffe2b4', 3.3],
      up: ['#8cb6ea', 0.82],
      am: ['#a9bccd', 0.58],
      dn: ['#7e7a5e', 0.38],
      bnc: 0.1,
      fog: 0.00048,
      mist: 0.06,
      exp: 0.98,
      sh: [0.95, 0.985, 1.08],
      hi: [1.03, 1.0, 0.96],
      sat: 1.05,
      con: 1.04,
    },
    {
      f: 0.5,
      zen: ['#2f72d0', 0.66],
      mid: ['#6ba6e8', 0.82],
      hor: ['#cfe6f4', 1.0],
      hz: 7,
      glow: ['#fff0cc', 0.55],
      gw: 0.08,
      key: ['#fff2d8', 3.7],
      up: ['#86b4ee', 0.9],
      am: ['#a8c0d4', 0.62],
      dn: ['#86835f', 0.4],
      bnc: 0.11,
      fog: 0.0004,
      mist: 0,
      exp: 0.92,
      sh: [0.96, 0.99, 1.06],
      hi: [1.02, 1.0, 0.97],
      sat: 1.0,
      con: 1.04,
    },
    {
      f: 0.66,
      zen: ['#3677cc', 0.64],
      mid: ['#7bace0', 0.78],
      hor: ['#e2e6da', 0.98],
      hz: 6.5,
      glow: ['#ffdf9f', 0.85],
      gw: 0.22,
      key: ['#ffe0a8', 3.4],
      up: ['#88b0e2', 0.8],
      am: ['#adb9c4', 0.58],
      dn: ['#847a58', 0.39],
      bnc: 0.11,
      fog: 0.00048,
      mist: 0,
      exp: 0.96,
      sh: [0.95, 0.985, 1.08],
      hi: [1.04, 1.0, 0.94],
      sat: 1.05,
      con: 1.04,
    },
    {
      f: 0.735,
      zen: ['#4474b8', 0.56],
      mid: ['#a0b0c6', 0.7],
      hor: ['#ffcf92', 1.0],
      hz: 5.5,
      glow: ['#ffa850', 1.25],
      gw: 0.6,
      key: ['#ffb35e', 3.2],
      up: ['#8c9fc8', 0.64],
      am: ['#b0a49c', 0.52],
      dn: ['#85684a', 0.37],
      bnc: 0.12,
      fog: 0.001,
      mist: 0.05,
      exp: 1.02,
      sh: [0.95, 0.97, 1.1],
      hi: [1.07, 1.0, 0.9],
      sat: 1.07,
      con: 1.04,
    },
    {
      f: 0.782,
      zen: ['#4562a8', 0.48],
      mid: ['#a596b4', 0.6],
      hor: ['#ffa468', 0.96],
      hz: 5.6,
      glow: ['#ff7a3c', 1.15],
      gw: 0.7,
      key: ['#ff8a48', 2.2],
      up: ['#8490c4', 0.66],
      am: ['#a08ca6', 0.56],
      dn: ['#6b5658', 0.4],
      bnc: 0.09,
      fog: 0.001,
      mist: 0.05,
      exp: 1.36,
      sh: [0.94, 0.96, 1.13],
      hi: [1.07, 0.99, 0.93],
      sat: 1.06,
      con: 1.03,
    },
    {
      f: 0.822,
      zen: ['#2c4586', 0.4],
      mid: ['#5f689e', 0.46],
      hor: ['#d08a90', 0.56],
      hz: 6,
      glow: ['#e8705a', 0.55],
      gw: 0.8,
      key: ['#ff6a50', 0.0],
      up: ['#6078b8', 0.7],
      am: ['#64689c', 0.6],
      dn: ['#444462', 0.46],
      bnc: 0.05,
      fog: 0.0012,
      mist: 0.08,
      exp: 1.72,
      sh: [0.92, 0.95, 1.14],
      hi: [1.03, 0.98, 1.0],
      sat: 1.0,
      con: 1.0,
    },
    {
      f: 0.865,
      zen: ['#1c2f62', 0.24],
      mid: ['#2c467e', 0.26],
      hor: ['#54689c', 0.32],
      hz: 6,
      glow: ['#7a4a6a', 0.15],
      gw: 0.5,
      key: ['#000000', 0],
      up: ['#42609e', 0.64],
      am: ['#3b548c', 0.55],
      dn: ['#2a385a', 0.44],
      bnc: 0.04,
      fog: 0.0017,
      mist: 0.12,
      exp: 1.78,
      sh: [0.9, 0.96, 1.14],
      hi: [0.99, 1.0, 1.03],
      sat: 0.93,
      con: 1.0,
    },
    { f: 1.0 },
  ];
  K[K.length - 1] = { ...K[0], f: 1 };
  const SC = ['hz', 'gw', 'bnc', 'fog', 'mist', 'exp', 'sat', 'con'],
    VC = ['zen', 'mid', 'hor', 'glow', 'key', 'up', 'am', 'dn'],
    RC = ['sh', 'hi'];
  for (const k of K) {
    for (const n of VC) if (typeof k[n][0] === 'string') k[n] = L(k[n][0], k[n][1]);
  }

  const env = (X.env = {
    sunDir: new Float32Array([0, 1, 0]),
    moonDir: new Float32Array([0, 1, 0]),
    keyDir: new Float32Array([0, 1, 0]),
    keyCol: new Float32Array(3),
    cur: {},
    night: 0,
    day: 1,
    sunVis: 1,
    windPhase: 0,
    wind: [0.86, 0.5],
    windPow: 1,
    exposure: 1,
    cloudAmt: 0.5,
    wet: 0, // 地面の濡れ
    snow: 0, // 積もった雪
    bow: 0, // 虹
    fresh: true, // ゾーンに入った直後
    stars: 0,
    indoor: false,
    t: 0,
    moonLit: 0,
    tint: [1, 1, 1],
  });
  for (const n of VC) env.cur[n] = [0, 0, 0];
  for (const n of RC) env.cur[n] = [1, 1, 1];
  for (const n of SC) env.cur[n] = 0;

  const S = X.noise.smooth,
    clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const norm = o => {
    const l = 1 / Math.hypot(o[0], o[1], o[2]);
    o[0] *= l;
    o[1] *= l;
    o[2] *= l;
  };
  const mix3 = (o, c, t) => {
    for (let i = 0; i < 3; i++) o[i] += (c[i] - o[i]) * t;
  };
  const GREY = [0, 0, 0];

  env.update = dt => {
    const zone = G.world.zone,
      f = G.time.frac(),
      c = env.cur,
      F = X.frame;
    env.t += dt;
    let i = 0;
    while (i < K.length - 2 && K[i + 1].f <= f) i++;
    const a = K[i],
      b = K[i + 1];
    let t = clamp((f - a.f) / (b.f - a.f), 0, 1);
    t = t * t * (3 - 2 * t) * 0.5 + t * 0.5;
    for (const n of VC) for (let j = 0; j < 3; j++) c[n][j] = a[n][j] + (b[n][j] - a[n][j]) * t;
    for (const n of RC) for (let j = 0; j < 3; j++) c[n][j] = a[n][j] + (b[n][j] - a[n][j]) * t;
    for (const n of SC) c[n] = a[n] + (b[n] - a[n]) * t;

    // 太陽: 東から昇り北寄りを通って西へ沈む(北を向いて歩くと草が逆光に透ける)
    const st = (f - 0.198) / 0.604,
      sa = Math.PI * st;
    const s = env.sunDir;
    s[0] = Math.cos(sa);
    s[1] = Math.sin(sa) * 0.98;
    s[2] = -0.5;
    norm(s);
    // 月: 夜の間に東から西へ
    const mt = ((f - 0.8 + 1) % 1) / 0.4,
      ma = Math.PI * (0.1 + 0.8 * clamp(mt, 0, 1));
    const m = env.moonDir;
    m[0] = Math.cos(ma);
    m[1] = Math.sin(ma) * 0.74 + 0.05;
    m[2] = -0.62;
    // 月の郷では、低く大きな月が北の空に留まる
    const bio = X.biomeOf(zone),
      air = bio.air;
    if (bio.moon) {
      // moonAt: [方位(度), 高さ(度)]。夜のあいだに少しだけ動く
      const at = bio.moonAt || [-78, 17];
      const az = ((at[0] - Math.cos(ma) * 5) * Math.PI) / 180;
      m[0] = Math.cos(az);
      m[1] = Math.tan((at[1] * Math.PI) / 180);
      m[2] = Math.sin(az);
    }
    norm(m);
    env.moonSize = bio.moon || 1;
    const phase = G.time.moonPhase(),
      lit = 1 - Math.abs(phase - 4) / 4; // 0新月 1満月
    env.moonLit = lit;
    const dayAmt = S(0.196, 0.215, f) * (1 - S(0.79, 0.812, f));
    const nightAmt = f > 0.5 ? S(0.822, 0.86, f) : 1 - S(0.16, 0.196, f);
    env.day = dayAmt;
    env.night = f > 0.5 ? S(0.8, 0.86, f) : 1 - S(0.165, 0.215, f);
    const useSun = f > 0.197 && f < 0.815;
    env.keyDir.set(useSun ? s : m);
    if (!useSun && bio.moon) env.keyDir[1] = Math.max(env.keyDir[1], 0.42); // 低い月でも、影が地面を覆いつくさない高さから照らす
    if (env.keyDir[1] < 0.1) {
      env.keyDir[1] = 0.1;
      norm(env.keyDir);
    }
    const k = env.keyCol;
    if (useSun) {
      const g = dayAmt;
      k[0] = c.key[0] * g;
      k[1] = c.key[1] * g;
      k[2] = c.key[2] * g;
    } else {
      const p = (0.26 + 0.74 * Math.pow(lit, 1.3)) * nightAmt;
      k[0] = 0.4 * p;
      k[1] = 0.56 * p;
      k[2] = 0.86 * p;
    }
    // 満月は空気まで青く明るい。新月は星明かりだけ
    const nb = env.night * (1.14 + 0.16 * lit);
    if (env.night > 0)
      for (const n of ['zen', 'mid', 'hor', 'up', 'am', 'dn']) {
        const q = 1 + (nb - 1) * env.night;
        for (let j = 0; j < 3; j++) c[n][j] *= q;
      }
    // 日が低いと地面へ届く直射が減る。空の明るさで手前の草や道を起こす
    if (useSun) {
      const low = 1 - S(0.12, 0.5, env.keyDir[1]);
      for (const n of ['up', 'am', 'dn']) for (let j = 0; j < 3; j++) c[n][j] *= 1 + 0.42 * low;
    }
    env.sunVis = useSun ? dayAmt : 0;
    env.stars = env.night * (1 - 0.45 * lit);
    let shadow = 0.96,
      cloudSh = 0.42 * dayAmt,
      moonVis = env.night;
    env.cloudAmt = 0.38;
    env.grey = 0;

    // 天候
    if (bio.moon) moonVis = Math.max(moonVis, 0.42 * dayAmt); // 昼の月
    env.cloudAmt += air.cloud;
    let den = c.fog * air.den,
      mist = c.mist + air.mist * (1 - 0.35 * dayAmt),
      exp = c.exp * air.exp;
    if (air.glow !== undefined) c.gw *= air.glow; // 朝焼けが地平に沿って広がる幅
    for (let j = 0; j < 3; j++) {
      k[j] *= air.key[j];
      for (const n of ['up', 'am', 'dn']) c[n][j] *= air.amb[j];
      for (const n of ['zen', 'mid', 'hor']) c[n][j] *= air.sky[j];
    }
    const wt = G.weather ? G.weather.type : 'clear',
      wi = G.weather ? G.weather.intensity : 0;
    if (wi > 0.01 && wt !== 'clear') {
      const rain = wt === 'rain' ? wi : wt === 'snow' || wt === 'ash' ? wi * 0.7 : wt === 'fog' ? wi * 0.8 : wi * 0.5;
      env.grey = rain;
      env.cloudAmt = 0.5 + 0.5 * rain;
      const lm = ((c.hor[0] + c.hor[1] + c.hor[2]) / 3) * 0.72;
      GREY[0] = lm * 0.93;
      GREY[1] = lm * 1.0;
      GREY[2] = lm * 1.08;
      mix3(c.zen, GREY, 0.72 * rain);
      mix3(c.mid, GREY, 0.72 * rain);
      mix3(c.hor, GREY, 0.62 * rain);
      for (let j = 0; j < 3; j++) {
        k[j] *= 1 - 0.74 * rain;
        c.glow[j] *= 1 - 0.85 * rain;
      }
      const al = (c.up[0] + c.up[1] + c.up[2]) / 3;
      GREY[0] = al * 0.92;
      GREY[1] = al;
      GREY[2] = al * 1.1;
      mix3(c.up, GREY, 0.6 * rain);
      mix3(c.am, GREY, 0.5 * rain);
      den *= 1 + (wt === 'fog' ? 10 : 3.5) * wi;
      shadow *= 1 - 0.35 * rain;
      if (wt === 'fog') {
        // 霧の日は空も同じ色に沈み、日は白くにじんで、影はほとんど出ない
        mist = Math.max(mist, 0.62 * wi);
        shadow *= 1 - 0.7 * wi;
        for (let j = 0; j < 3; j++) GREY[j] = ((c.hor[0] + c.hor[1] + c.hor[2]) / 3) * 0.65 + c.hor[j] * 0.35;
        mix3(c.hor, GREY, 0.8 * wi);
        mix3(c.mid, c.hor, 0.88 * wi);
        mix3(c.zen, c.hor, 0.7 * wi);
        for (let j = 0; j < 3; j++) c.up[j] *= 1 + 0.35 * wi;
      }
      cloudSh *= 1 - rain;
      env.stars *= 1 - rain;
      moonVis *= 1 - 0.8 * rain;
      env.windPow = 1 + 0.5 * rain;
    } else env.windPow = 1;

    // 雨上がり: 地面はしばらく濡れて光り、日があれば虹がかかる。雪もゆっくり積もって、ゆっくり消える
    const rn = wt === 'rain' ? wi : 0;
    const sn = wt === 'snow' ? wi : 0;
    if (env.fresh) {
      env.fresh = false;
      env.wet = rn;
      env.snow = sn;
    }
    env.wet = Math.max(rn, env.wet - dt / 75);
    env.snow += (sn - env.snow) * Math.min(1, dt * (sn > env.snow ? 0.12 : 0.03));
    env.bow = S(0.12, 0.5, env.wet) * (1 - S(0.15, 0.6, rn)) * dayAmt * (zone && (zone.dark || zone.underwater) ? 0 : 1);
    const fl = G.weather ? G.weather.flash : 0;
    if (fl > 0) for (let j = 0; j < 3; j++) c.up[j] += fl * [1.5, 1.7, 2.2][j];
    // 地下・水中・屋内は空を持たない
    env.closed = !!(zone && (zone.dark || zone.underwater || zone.indoor));
    if (env.closed) {
      const und = zone.underwater,
        ind = zone.indoor;
      const P = und
        ? {
            sky: [0.02, 0.17, 0.3],
            hor: [0.008, 0.1, 0.19],
            key: [1.55, 2.0, 1.75],
            up: [0.2, 0.46, 0.58],
            am: [0.13, 0.27, 0.4],
            dn: [0.09, 0.14, 0.24],
            fog: 0.016,
            exp: 1.2,
          }
        : ind
          ? {
              sky: [0.1, 0.07, 0.05],
              hor: [0.16, 0.11, 0.07],
              key: [1.5, 1.2, 0.8],
              up: [0.42, 0.34, 0.26],
              am: [0.34, 0.27, 0.2],
              dn: [0.2, 0.15, 0.11],
              fog: 0.006,
              exp: 1.05,
            }
          : bio.floor === 'glass'
            ? {
                sky: [0.012, 0.014, 0.034],
                hor: [0.03, 0.07, 0.1],
                key: [0.72, 0.9, 1.15],
                up: [0.15, 0.2, 0.34],
                am: [0.1, 0.17, 0.27],
                dn: [0.05, 0.13, 0.15],
                fog: 0.006,
                exp: 1.3,
              }
            : {
                sky: [0.018, 0.04, 0.06],
                hor: [0.075, 0.1, 0.105],
                key: [4.9, 3.25, 1.75],
                up: [0.17, 0.27, 0.36],
                am: [0.12, 0.2, 0.26],
                dn: [0.1, 0.13, 0.14],
                fog: 0.012,
                exp: 1.25,
              };
      const hall = !und && !ind && bio.floor === 'tech'; // 高窓から夕日の差す広間
      env.keyDir[0] = und ? 0.22 : hall ? -0.56 : 0.36;
      env.keyDir[1] = hall ? 0.72 : 0.86;
      env.keyDir[2] = und ? -0.4 : hall ? -0.3 : -0.5;
      norm(env.keyDir);
      for (let j = 0; j < 3; j++) {
        c.zen[j] = P.sky[j];
        c.mid[j] = P.sky[j] * 1.4;
        c.hor[j] = P.hor[j];
        c.glow[j] = 0;
        k[j] = P.key[j];
        c.up[j] = P.up[j];
        c.am[j] = P.am[j];
        c.dn[j] = P.dn[j];
        c.sh[j] = [0.93, 0.99, 1.09][j];
        c.hi[j] = 1;
      }
      den = P.fog;
      exp = P.exp;
      mist = und || bio.floor ? 0 : 0.1;
      c.gw = 0;
      c.sat = 1.02;
      c.con = 1.02;
      cloudSh = und ? -1 : hall ? 2 : 0; // 負は「水の底」、2 は「高窓の広間」の印(shade.js の cloudShadow)
      env.stars = bio.floor === 'glass' ? 1.3 : 0;
      env.sunVis = 0;
      moonVis = 0;
      env.night = und ? 0.4 : 0.6;
      env.cloudAmt = 0;
      shadow = und ? 0.6 : 0.85;
    }
    env.moonVis = moonVis;
    env.exposure = exp;
    env.windPhase += dt * 5.2 * env.windPow;
    if (env.windPhase > 1e5) env.windPhase = 0;

    const D = F.data,
      O = F.off;
    F.set4('uKeyDir', env.keyDir[0], env.keyDir[1], env.keyDir[2], env.closed ? 0 : dayAmt);
    F.set4('uKeyCol', k[0], k[1], k[2], shadow);
    F.set4('uAmbMid', c.am[0], c.am[1], c.am[2], env.snow);
    F.set4('uAmbDn', c.dn[0], c.dn[1], c.dn[2], c.bnc);
    F.set4('uZenith', c.zen[0], c.zen[1], c.zen[2], 1);
    F.set4('uSkyMid', c.mid[0], c.mid[1], c.mid[2], 2.1);
    F.set4('uHorizon', c.hor[0], c.hor[1], c.hor[2], c.hz);
    F.set4('uGlow', c.glow[0], c.glow[1], c.glow[2], c.gw);
    F.set4('uSunDir', s[0], s[1], s[2], env.sunVis * (1 - 0.9 * env.grey));
    F.set4('uMoonDir', m[0], m[1], m[2], phase / 8);
    F.set4('uFog', den, zone && zone.underwater ? 0.0 : 0.0045, X.world ? X.world.fogBase : 0, 0.985);
    const ft = env.tint;
    F.set4('uFogTint', ft[0], ft[1], ft[2], mist);
    F.set4('uWind', env.wind[0], env.wind[1], env.windPow * (env.closed ? 0.35 : 1), env.windPhase);
    F.set4('uMisc', env.night, env.wet, exp, cloudSh);
    D[O.uCam + 3] = env.t;
    // 灯りの強さ(街灯などを置く人が参照)
    env.lampOn = clamp(Math.max(env.night, env.closed ? 1 : 0, env.grey * 0.5), 0, 1);
    F.set4('uAmbUp', c.up[0], c.up[1], c.up[2], env.lampOn);
  };
  // ゾーンが変わったときの固定色
  env.build = zone => {
    const b = X.biomeOf(zone),
      F = X.frame;
    env.tint = b.air.tint;
    env.fresh = true;
    env.shaftK = b.air.shaft;
    const v = (n, h, w) => {
      const c = L(h);
      F.set4(n, c[0], c[1], c[2], w);
    };
    v('uGrassA', b.a, b.dens);
    v('uGrassB', b.b, b.hgt);
    v('uGrassC', b.c, b.dry);
    v('uSoil', b.soil, 1);
    v('uRock', b.rock, 1);
  };
})();
