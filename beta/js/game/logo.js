'use strict';
// 題字「ASTRAVEIL」: 字の形をすべてここで描く(フォントに頼らないので、どの端末でも同じ)。
// 中央の A を割れた大環が囲み、横棒の代わりに星がひとつ光る。
G.Logo = (() => {
  const HAIR = 4.4, STEM = 14.5; // 細い線と太い線(字の高さ 100 に対して)
  const poly = pts => 'M' + pts.map(p => p.map(v => Math.round(v * 100) / 100).join(' ')).join('L') + 'Z';
  // 縦の太い棒と、上下の薄い受け(ひげ)。lt, rt, lb, rb: 左右へ張り出す長さ
  const stem = (x, lt, rt, lb, rb) => {
    const r = x + STEM;
    return `M${x - lt} 0H${r + rt}V2.6Q${r + 1.5} 4 ${r} 11V89Q${r + 1.5} 96 ${r + rb} 97.4V100H${x - lb}V97.4Q${x - 1.5} 96 ${x} 89V11Q${x - 1.5} 4 ${x - lt} 2.6Z`;
  };
  const foot = (x, a, b, y) => y ? `M${x - a} 100H${x + b}V97.4Q${x + 4} 96.5 ${x + 1} 91H${x - 1}Q${x - 4} 96.5 ${x - a} 97.4Z` : `M${x - a} 0H${x + b}V2.6Q${x + 4} 3.5 ${x + 1} 9H${x - 1}Q${x - 4} 3.5 ${x - a} 2.6Z`;
  // 曲線に沿って、太さを変えながら引く
  const pen = (curves, w0, w1, pow) => {
    const P = [];
    for (const c of curves) for (let i = P.length ? 1 : 0; i <= 14; i++) {
      const t = i / 14, u = 1 - t, q = k => u * u * u * c[0][k] + 3 * u * u * t * c[1][k] + 3 * u * t * t * c[2][k] + t * t * t * c[3][k];
      P.push([q(0), q(1)]);
    }
    const L = [], R = [];
    P.forEach((p, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const w = (w0 + (w1 - w0) * Math.pow(Math.sin(Math.PI * i / (P.length - 1)), pow)) / 2, nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d;
      L.push([p[0] + nx * w, p[1] + ny * w]); R.unshift([p[0] - nx * w, p[1] - ny * w]);
    });
    return poly([...L, ...R]);
  };
  const A = [92, [poly([[42, 0], [47, 9], [14.5, 97], [9.5, 97]]), poly([[40, 0], [50, 0], [88, 97], [72, 97]]), foot(12, 13, 13, 1), foot(79, 16, 17, 1)]];
  const GLYPH = {
    A,
    S: [64, [pen([[[53, 25], [51, 9], [42, 2.2], [31.5, 2.2]], [[31.5, 2.2], [18, 2.2], [10.5, 12], [10.5, 24]], [[10.5, 24], [10.5, 39], [22, 45], [32, 50.5]], [[32, 50.5], [44, 57], [54.5, 63], [54.5, 76.5]], [[54.5, 76.5], [54.5, 89], [44, 97.8], [31, 97.8]], [[31, 97.8], [19, 97.8], [9.5, 90], [8, 73]]], HAIR, 16, 2.4), poly([[51.6, 3], [54.6, 3], [55, 26], [52, 26]]), poly([[6, 72], [9, 72], [9.4, 97], [6.4, 97]])]],
    T: [80, [`M3 0H77V25H75.2Q73.5 6.5 58 4.4H22Q6.5 6.5 4.8 25H3Z`, `M${40 - STEM / 2} 3H${40 + STEM / 2}V89Q${40 + STEM / 2 + 1.5} 96 58 97.4V100H22V97.4Q${40 - STEM / 2 - 1.5} 96 ${40 - STEM / 2} 89Z`]],
    R: [86, [stem(12, 9, 0, 9, 9), pen([[[20, 2.2], [27, 2.2], [32, 2.2], [38, 2.2]], [[38, 2.2], [55, 2.2], [61, 13], [61, 26]], [[61, 26], [61, 40], [54, 50.5], [38, 50.5]], [[38, 50.5], [32, 50.5], [28, 50.5], [22, 50.5]]], HAIR, 17, 1.7), 'M38 50.5H52Q66 82 74 90Q80 96.5 88 97.4V100H73Q62 92 52 72Q45 58 38 50.5Z']],
    V: [88, [poly([[9, 3], [25, 3], [51, 82], [46, 100]]), poly([[73.5, 3], [78.5, 3], [47.5, 100], [44.5, 93]]), foot(17, 16, 17, 0), foot(76, 13, 13, 0)]],
    E: [72, [stem(12, 9, 0, 9, 0), 'M24 0H64V22H62.2Q60.5 6 46 4.4H24Z', 'M24 47.4H42Q50 46.5 51 37H52.8V62H51Q50 52.5 42 51.8H24Z', 'M24 95.6H46Q63 94 66 74H67.8L66.6 100H24Z']],
    I: [38, [stem(11.75, 9, 9, 9, 9)]],
    L: [68, [stem(12, 9, 9, 9, 0), 'M24 95.6H42Q59 94 62 72H63.8L62.6 100H24Z']],
  };
  const WORD = 'ASTRAVEIL', GAP = 13;
  let total = -GAP, mid = 0;
  for (let i = 0; i < WORD.length; i++) { const w = GLYPH[WORD[i]][0]; if (i === 4) mid = total + GAP + w / 2; total += w + GAP; }
  const RING = 86; // 大環の半径
  const cache = new Map();
  const star = (ctx, x, y, r) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, q = i % 2 ? r * 0.17 : i % 4 ? r * 0.78 : r; ctx[i ? 'lineTo' : 'moveTo'](x + Math.sin(a) * q, y - Math.cos(a) * q); }
    ctx.closePath(); ctx.fill();
  };
  const ring = ctx => {
    const arcs = [[-2.56, -0.62], [-0.42, 0.32], [0.46, 2.72], [2.86, 3.52]];
    for (const [w, c] of [[7, 'rgba(8,12,26,.30)'], [2.6, 'rgba(240,214,150,.95)']]) {
      ctx.lineWidth = w; ctx.strokeStyle = c;
      for (const [a, b] of arcs) { ctx.beginPath(); ctx.arc(mid, 50, RING, a, b); ctx.stroke(); }
    }
    ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(240,214,150,.55)';
    for (const [a, b] of arcs) { ctx.beginPath(); ctx.arc(mid, 50, RING - 7, a + 0.05, b - 0.05); ctx.stroke(); }
    ctx.fillStyle = 'rgba(240,214,150,.9)'; // 欠けた所に散るかけら
    for (const [a, r, s] of [[-0.52, 87, 2.6], [-0.56, 94, 1.7], [-0.47, 96, 1.3], [0.39, 88, 2.2], [0.41, 95, 1.4], [2.79, 87, 2], [-2.62, 90, 1.8], [-2.68, 97, 1.3]]) {
      const x = mid + Math.cos(a) * r, y = 50 + Math.sin(a) * r;
      ctx.beginPath(); ctx.moveTo(x, y - s * 1.6); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s * 1.6); ctx.lineTo(x - s, y); ctx.fill();
    }
  };
  // 1度だけ描いて取っておく
  const sheet = (w, dpr) => {
    const key = `${Math.round(w)}@${dpr}`;
    if (cache.has(key)) return cache.get(key);
    const k = w / total, pad = 44 * k, cv = document.createElement('canvas'), h = (RING * 2 + 24) * k;
    cv.width = Math.ceil((w + pad * 2) * dpr); cv.height = Math.ceil(h * dpr);
    const c = cv.getContext && cv.getContext('2d');
    if (!c || typeof Path2D === 'undefined') { cache.set(key, null); return null; }
    c.setTransform(k * dpr, 0, 0, k * dpr, pad * dpr, (RING - 50 + 12) * k * dpr);
    ring(c);
    const g = c.createLinearGradient(0, 0, 0, 100);
    g.addColorStop(0, '#fffdf6'); g.addColorStop(0.44, '#fbeccb'); g.addColorStop(0.52, '#e9c47c'); g.addColorStop(0.62, '#f8e6bd'); g.addColorStop(1, '#d9ab5e');
    const all = [];
    let x = 0;
    for (const ch of WORD) { all.push([x, GLYPH[ch][1].map(d => new Path2D(d))]); x += GLYPH[ch][0] + GAP; }
    const each = f => { for (const [ox, ps] of all) { c.save(); c.translate(ox, 0); for (const p of ps) f(p); c.restore(); } };
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(20,14,30,.10)'; c.lineWidth = 15; each(p => c.stroke(p));
    c.strokeStyle = 'rgba(20,14,30,.36)'; c.lineWidth = 5.4; each(p => c.stroke(p));
    c.fillStyle = g; each(p => c.fill(p));
    c.fillStyle = '#fff6da'; star(c, mid - 2, 65, 12);
    const out = { cv, w: w + pad * 2, h, pad, cx: pad + mid * k, cy: (RING - 50 + 12 + 65) * k, k };
    if (cache.size > 3) cache.clear();
    cache.set(key, out);
    return out;
  };
  // 中心 cx、字の下端 base に、幅 w で描く。t: 星のまたたき
  const draw = (ctx, cx, base, w, dpr, t) => {
    const s = sheet(w, dpr);
    if (!s) { G.Theme.text(ctx, WORD, cx, base, { size: Math.round(w * 0.13), weight: 'bold', face: 'mincho', align: 'center', spacing: w * 0.012 }); return; }
    const x = cx - s.w / 2, y = base - (RING + 50 + 12) * s.k;
    ctx.drawImage(s.cv, x, y, s.w, s.h);
    const tw = Math.pow(Math.max(0, Math.sin(t * 0.9)), 6); // ときどき光る
    ctx.save(); ctx.globalAlpha *= 0.35 + 0.65 * tw; ctx.fillStyle = '#ffffff';
    star(ctx, x + s.cx - 2 * s.k, y + s.cy, (13 + 13 * tw) * s.k);
    ctx.restore();
  };
  const height = w => w / total * (RING + 50 + 12); // 上端から字の下端まで
  return { draw, height, WORD };
})();
