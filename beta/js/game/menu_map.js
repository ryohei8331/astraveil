'use strict';
// 地図: 紺の紙に金の墨で描いた一枚絵。歩いた所だけ霧が晴れる。指で動かし、街を押すと旅立てる
// 絵は1枚の canvas に一度だけ描き、霧の晴れ方が変わったときだけ描き直す。地図を閉じたら手放す
G.MapPage = (() => {
  const K = G.Kit, T = G.Theme, C = T.C, P = K.P, text = K.text;
  const MW = 1000, MH = 720;
  // x, y = 絵の中の位置。town = 旅立ったときに立つマス。kind = 絵の種類
  const NODES = {
    alba_town: { x: 128, y: 424, town: [12, 14], name: 'アルバの街', kind: 'town', lv: '' },
    alba_field: { x: 246, y: 404, name: 'アルバ平原', kind: 'field', lv: 'Lv1〜' },
    numano: { x: 236, y: 566, name: '泥濘の沼野', kind: 'swamp', lv: 'Lv4〜' },
    hane_forest: { x: 372, y: 388, name: '跳ねる森', kind: 'forest', lv: 'Lv3〜' },
    brenzal_town: { x: 497, y: 408, town: [12, 8], name: 'ブレンザール', kind: 'town', lv: '' },
    jukai: { x: 470, y: 246, name: '千枝の樹海', kind: 'deep', lv: 'Lv7〜' },
    hisono: { x: 420, y: 112, name: '秘園', secret: true, kind: 'garden', lv: '' },
    lunaria: { x: 646, y: 92, town: [12, 10], name: 'ルナリア', secret: true, kind: 'moon', lv: '' },
    tenkan_peak: { x: 842, y: 112, name: '天冠の峰', secret: true, kind: 'peak', lv: 'Lv15〜' },
    crystal_cliff: { x: 630, y: 452, name: '水晶巣崖', kind: 'crystal', lv: 'Lv8〜' },
    ruins: { x: 612, y: 598, name: '星鋼の遺構', kind: 'ruins', lv: 'Lv10〜' },
    archive_layer: { x: 742, y: 650, name: 'アーカイヴ層', secret: true, kind: 'archive', lv: 'Lv20〜' },
    terce_town: { x: 752, y: 366, town: [12, 8], name: 'テルツェ', kind: 'town', lv: '' },
    quinsia: { x: 872, y: 446, town: [5, 8], name: 'クインシア', kind: 'port', lv: '' },
    shintan: { x: 916, y: 612, name: '深潭', secret: true, kind: 'sea', lv: 'Lv18〜' },
  };
  const LINKS = [
    ['alba_town', 'alba_field'], ['alba_field', 'numano'], ['alba_field', 'hane_forest'],
    ['hane_forest', 'brenzal_town'], ['brenzal_town', 'jukai'], ['jukai', 'hisono'],
    ['hisono', 'lunaria'], ['lunaria', 'tenkan_peak'], ['brenzal_town', 'crystal_cliff'],
    ['crystal_cliff', 'ruins'], ['ruins', 'archive_layer'], ['crystal_cliff', 'terce_town'],
    ['terce_town', 'quinsia'], ['quinsia', 'shintan'],
  ];
  const ABOUT = {
    town: '宿・店・人の集まる街', port: '海に向いた港の街', field: '風の渡る草原', swamp: '足をとられる泥の野', forest: '高く跳ねる獣の棲む森', deep: '日の差さない古い樹の海',
    garden: '満月の夜にだけ開く庭', moon: '月の光で編まれた郷', peak: '竜の座す、雲より高い峰', crystal: '蠍の巣食う水晶の崖', ruins: '星鋼紀の機械が眠る遺跡', archive: '世界の記録の、いちばん底', sea: '光の届かない海の底',
  };
  const S = { x: 0, y: 0, vx: 0, vy: 0, scale: 0, sheet: null, sig: '', cx: 0, cy: 0, fresh: true, shownAt: 0 };
  const flag = id => !!G.quests.flags['visited_' + id];
  const visited = id => flag(id) || G.world.zoneId === id;
  const beside = id => LINKS.some(([a, b]) => (a === id && visited(b)) || (b === id && visited(a)));
  // 地図に載せてよい場所(隠された場所は、たどり着くまで載らない)
  const known = id => visited(id) || (!NODES[id].secret && beside(id));
  const open = () => { S.fresh = true; };

  // ======== 絵 ========
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const between = (a, b) => a + rnd() * (b - a);
  // 海岸線。大陸ひとつ、月の郷の浮島、天冠の島、秘園の小島
  const LAND = [
    [[62, 452], [58, 392], [96, 340], [150, 318], [196, 300], [244, 306], [292, 270], [330, 226], [372, 176], [432, 160], [496, 154], [552, 178], [588, 226], [622, 268], [690, 272], [752, 268], [806, 292], [842, 340], [906, 372], [938, 424], [934, 474], [900, 500], [846, 512], [812, 548], [800, 604], [812, 660], [764, 694], [690, 692], [640, 676], [582, 672], [520, 650], [500, 596], [470, 548], [414, 520], [372, 548], [346, 604], [296, 646], [226, 650], [168, 622], [142, 566], [120, 520]],
    [[372, 116], [384, 84], [420, 68], [460, 80], [474, 112], [458, 138], [420, 146], [386, 138]],
    [[568, 104], [586, 60], [640, 40], [696, 50], [728, 88], [712, 124], [660, 140], [600, 134]],
    [[776, 130], [788, 84], [830, 52], [880, 60], [914, 104], [902, 148], [850, 166], [800, 160]],
  ];
  // 点の列を、少し震えたなめらかな輪にする
  const outline = pts => {
    const out = [], n = pts.length;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i + n - 1) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      for (let k = 0; k < 7; k++) {
        const t = k / 7, t2 = t * t, t3 = t2 * t;
        const f = j => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3);
        out.push([f(0) + between(-2.6, 2.6), f(1) + between(-2.6, 2.6)]);
      }
    }
    return out;
  };
  const trace = (c, pts) => { c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.closePath(); };
  const INK = 'rgba(232,206,140,';
  const line = (c, a, w = 1.2) => { c.strokeStyle = `${INK}${a})`; c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; };
  const path = (c, ...p) => { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); };

  const mountain = (c, x, y, s, a = 0.8, snow = false) => {
    const w = s * between(0.62, 0.78), l = s * between(-0.06, 0.06);
    c.beginPath(); c.moveTo(x - w, y); c.lineTo(x - w * 0.45, y - s * 0.55); c.lineTo(x + l, y - s); c.lineTo(x + w * 0.42, y - s * 0.5); c.lineTo(x + w, y); c.closePath();
    const g = c.createLinearGradient(x - w, 0, x + w, 0); g.addColorStop(0, 'rgba(86,104,140,.95)'); g.addColorStop(0.5, 'rgba(48,62,96,.95)'); g.addColorStop(1, 'rgba(22,32,58,.95)');
    c.fillStyle = g; c.fill(); line(c, a, 1.3); path(c, x - w, y, x - w * 0.45, y - s * 0.55, x + l, y - s, x + w * 0.42, y - s * 0.5, x + w, y);
    line(c, a * 0.55, 0.9);
    path(c, x + l, y - s, x + l + s * 0.05, y - s * 0.62, x + l - s * 0.04, y - s * 0.4, x + s * 0.06, y - s * 0.12);
    for (let i = 1; i < 5; i++) path(c, x + l + w * i * 0.13, y - s * (1 - i * 0.16), x + l + w * i * 0.2, y - s * (0.78 - i * 0.17));
    if (snow) { c.beginPath(); c.moveTo(x + l, y - s); c.lineTo(x - w * 0.24, y - s * 0.72); c.lineTo(x - w * 0.06, y - s * 0.76); c.lineTo(x + w * 0.05, y - s * 0.66); c.lineTo(x + w * 0.22, y - s * 0.74); c.closePath(); c.fillStyle = 'rgba(236,240,250,.85)'; c.fill(); }
  };
  const tree = (c, x, y, s, tint = '74,116,96') => {
    c.beginPath(); c.ellipse(x + s * 0.2, y + 1, s * 0.6, s * 0.14, 0, 0, 7); c.fillStyle = 'rgba(8,14,28,.45)'; c.fill();
    c.beginPath(); c.moveTo(x - s * 0.42, y - s * 0.15); c.quadraticCurveTo(x - s * 0.5, y - s * 0.9, x, y - s * 1.25); c.quadraticCurveTo(x + s * 0.5, y - s * 0.9, x + s * 0.42, y - s * 0.15); c.closePath();
    const g = c.createLinearGradient(x - s * 0.4, 0, x + s * 0.4, 0); g.addColorStop(0, `rgba(${tint},.95)`); g.addColorStop(1, 'rgba(26,44,54,.95)'); c.fillStyle = g; c.fill();
    line(c, 0.55, 0.9); c.stroke(); path(c, x, y - s * 0.7, x, y + s * 0.12);
  };
  const grass = (c, x, y, a = 0.4) => { line(c, a, 0.9); path(c, x - 3, y - 4, x - 1, y); path(c, x, y - 6, x, y); path(c, x + 3, y - 4, x + 1, y); };
  const house = (c, x, y, s, roof = '150,92,72') => {
    c.fillStyle = 'rgba(214,200,168,.95)'; c.fillRect(x - s * 0.5, y - s * 0.55, s, s * 0.55);
    c.fillStyle = 'rgba(40,46,66,.45)'; c.fillRect(x + s * 0.1, y - s * 0.55, s * 0.4, s * 0.55);
    c.beginPath(); c.moveTo(x - s * 0.64, y - s * 0.5); c.lineTo(x - s * 0.1, y - s * 1.05); c.lineTo(x + s * 0.64, y - s * 0.5); c.closePath(); c.fillStyle = `rgba(${roof},.98)`; c.fill();
    line(c, 0.75, 0.8); c.stroke(); c.fillStyle = 'rgba(255,214,120,.95)'; c.fillRect(x - s * 0.24, y - s * 0.36, s * 0.16, s * 0.2);
  };
  const tower = (c, x, y, s) => {
    c.fillStyle = 'rgba(200,190,166,.95)'; c.fillRect(x - s * 0.2, y - s * 1.3, s * 0.4, s * 1.3); c.fillStyle = 'rgba(40,46,66,.45)'; c.fillRect(x + s * 0.02, y - s * 1.3, s * 0.18, s * 1.3);
    c.beginPath(); c.moveTo(x - s * 0.32, y - s * 1.28); c.lineTo(x, y - s * 1.85); c.lineTo(x + s * 0.32, y - s * 1.28); c.closePath(); c.fillStyle = 'rgba(84,110,150,.98)'; c.fill(); line(c, 0.8, 0.8); c.stroke();
    path(c, x, y - s * 1.85, x, y - s * 2.1); c.fillStyle = 'rgba(232,120,96,.95)'; c.fillRect(x, y - s * 2.1, s * 0.3, s * 0.14);
  };
  const glow = (c, x, y, r, rgb, a) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); };
  const wave = (c, x, y, s, a = 0.3) => { line(c, a, 0.9); c.beginPath(); c.moveTo(x - s, y); c.quadraticCurveTo(x - s * 0.5, y - s * 0.5, x, y); c.quadraticCurveTo(x + s * 0.5, y - s * 0.5, x + s, y); c.stroke(); };

  const SCENE = {
    town: (c, x, y) => { glow(c, x, y - 8, 46, '255,206,120', 0.3); house(c, x - 20, y - 3, 15); house(c, x + 19, y - 5, 14, '120,86,96'); tower(c, x, y - 6, 15); house(c, x - 8, y + 7, 15, '164,112,70'); house(c, x + 11, y + 8, 13); line(c, 0.6, 1.1); c.beginPath(); c.ellipse(x, y + 4, 36, 12, 0, 0.1, Math.PI - 0.1); c.stroke(); },
    port: (c, x, y) => {
      SCENE.town(c, x - 6, y); line(c, 0.8, 1.2); path(c, x + 26, y + 10, x + 58, y + 18); for (let i = 0; i < 4; i++) path(c, x + 32 + i * 8, y + 11 + i * 2, x + 32 + i * 8, y + 17 + i * 2);
      const bx = x + 74, by = y + 26; c.beginPath(); c.moveTo(bx - 14, by - 4); c.quadraticCurveTo(bx, by + 8, bx + 15, by - 5); c.closePath(); c.fillStyle = 'rgba(120,84,60,.95)'; c.fill(); c.stroke();
      path(c, bx, by - 4, bx, by - 30); c.beginPath(); c.moveTo(bx + 1, by - 29); c.quadraticCurveTo(bx + 16, by - 18, bx + 1, by - 8); c.closePath(); c.fillStyle = 'rgba(240,232,208,.92)'; c.fill(); c.stroke();
    },
    field: (c, x, y) => { for (let i = 0; i < 26; i++) grass(c, x + between(-62, 60), y + between(-44, 54), between(0.25, 0.5)); for (const [a, b] of [[-46, -30], [48, 34], [-30, 48]]) tree(c, x + a, y + b, 13, '96,136,92'); },
    swamp: (c, x, y) => {
      for (let i = 0; i < 6; i++) { const a = x + between(-56, 56), b = y + between(-34, 40); c.beginPath(); c.ellipse(a, b, between(12, 22), between(4, 7), 0, 0, 7); c.fillStyle = 'rgba(20,48,66,.8)'; c.fill(); line(c, 0.4, 0.9); c.stroke(); }
      for (let i = 0; i < 16; i++) { const a = x + between(-62, 62), b = y + between(-38, 46); line(c, 0.5, 1); path(c, a, b, a + between(-2, 2), b - between(8, 14)); c.fillStyle = 'rgba(170,120,80,.9)'; c.fillRect(a - 1.4, b - 15, 2.8, 5); }
    },
    forest: (c, x, y) => { const t = []; for (let i = 0; i < 34; i++) t.push([x + between(-52, 50), y + between(-42, 50), between(12, 19)]); t.sort((a, b) => a[1] - b[1]).forEach(([a, b, s]) => tree(c, a, b, s)); },
    deep: (c, x, y) => { const t = []; for (let i = 0; i < 58; i++) t.push([x + between(-76, 80), y + between(-54, 56), between(15, 26)]); t.sort((a, b) => a[1] - b[1]).forEach(([a, b, s]) => tree(c, a, b, s, '46,96,92')); },
    garden: (c, x, y) => { glow(c, x, y, 54, '210,200,255', 0.45); c.beginPath(); c.ellipse(x, y + 4, 24, 9, 0, 0, 7); c.fillStyle = 'rgba(120,150,210,.6)'; c.fill(); line(c, 0.8, 1); c.stroke(); for (const [a, b] of [[-30, 2], [30, 0], [-18, -14], [18, -15], [0, 20]]) tree(c, x + a, y + b, 13, '130,130,190'); },
    moon: (c, x, y) => {
      glow(c, x, y - 10, 78, '214,214,255', 0.5);
      c.save(); c.beginPath(); c.arc(x, y - 24, 23, 0, 7); c.fillStyle = 'rgba(244,240,220,.95)'; c.fill(); c.beginPath(); c.arc(x + 10, y - 30, 20, 0, 7); c.fillStyle = 'rgba(66,76,116,1)'; c.fill(); c.restore();
      house(c, x - 24, y + 14, 14, '120,120,180'); house(c, x + 22, y + 13, 14, '130,110,170'); house(c, x, y + 20, 15, '110,120,180');
    },
    peak: (c, x, y) => { mountain(c, x - 34, y + 22, 58, 0.7, true); mountain(c, x + 36, y + 20, 52, 0.7, true); mountain(c, x, y + 32, 98, 0.95, true); line(c, 0.9, 1.4); c.beginPath(); c.moveTo(x - 16, y - 78); c.lineTo(x - 10, y - 66); c.lineTo(x, y - 82); c.lineTo(x + 10, y - 66); c.lineTo(x + 16, y - 78); c.stroke(); },
    crystal: (c, x, y) => {
      mountain(c, x - 40, y + 4, 34, 0.6); mountain(c, x + 44, y + 2, 38, 0.6); glow(c, x, y, 56, '150,190,255', 0.35);
      const gem = (a, b, s, r) => { c.save(); c.translate(a, b); c.rotate(r); c.beginPath(); c.moveTo(-s * 0.26, 0); c.lineTo(-s * 0.3, -s * 0.72); c.lineTo(0, -s); c.lineTo(s * 0.3, -s * 0.72); c.lineTo(s * 0.26, 0); c.closePath(); const g = c.createLinearGradient(-s * 0.3, 0, s * 0.3, 0); g.addColorStop(0, 'rgba(206,226,255,.95)'); g.addColorStop(1, 'rgba(92,110,190,.95)'); c.fillStyle = g; c.fill(); line(c, 0.6, 0.8); c.stroke(); path(c, 0, -s, -s * 0.04, 0); c.restore(); };
      [[-22, 16, 26, -0.3], [20, 18, 28, 0.32], [0, 14, 42, 0.02], [-10, 24, 24, -0.14], [12, 26, 22, 0.2]].forEach(q => gem(x + q[0], y + q[1], q[2], q[3]));
    },
    ruins: (c, x, y) => {
      glow(c, x, y, 48, '120,220,220', 0.25); line(c, 0.75, 1.3);
      for (const r of [30, 23]) { c.beginPath(); c.arc(x, y + 2, r, 0, 7); c.stroke(); }
      for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; path(c, x + Math.cos(a) * 30, y + 2 + Math.sin(a) * 30, x + Math.cos(a) * 35, y + 2 + Math.sin(a) * 35); }
      for (const [a, h] of [[-20, 30], [-7, 40], [7, 22], [20, 34]]) { c.fillStyle = 'rgba(150,160,180,.95)'; c.fillRect(x + a - 4, y + 16 - h, 8, h); c.fillStyle = 'rgba(40,50,76,.6)'; c.fillRect(x + a, y + 16 - h, 4, h); c.strokeRect(x + a - 4, y + 16 - h, 8, h); }
    },
    archive: (c, x, y) => { glow(c, x, y, 50, '170,140,255', 0.4); line(c, 0.85, 1.3); for (const r of [26, 18, 10]) { c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.stroke(); } },
    sea: (c, x, y) => {
      glow(c, x, y, 64, '20,30,70', 0.9); line(c, 0.75, 1.3); c.beginPath(); for (let t = 0; t < 16; t += 0.2) { const r = 4 + t * 2.4, a = x + Math.cos(t) * r, b = y + Math.sin(t) * r * 0.55; t ? c.lineTo(a, b) : c.moveTo(a, b); } c.stroke();
      for (const [a, s] of [[-34, 1], [30, -1], [-8, 1]]) { c.lineWidth = 4; c.strokeStyle = 'rgba(96,120,170,.95)'; c.beginPath(); c.moveTo(x + a, y + 14); c.bezierCurveTo(x + a - 8 * s, y - 14, x + a + 16 * s, y - 18, x + a + 6 * s, y - 36); c.stroke(); }
    },
  };

  let art = null;
  const paint = () => {
    const sig = Object.keys(NODES).map(id => (visited(id) ? 2 : known(id) ? 1 : 0)).join('');
    if (art && S.sig === sig) return art;
    const el = art || document.createElement('canvas'), q = 1.5;
    el.width = MW * q; el.height = MH * q;
    const c = el.getContext && el.getContext('2d');
    if (!c) return null;
    S.sig = sig; art = el; seed = 7;
    c.setTransform(q, 0, 0, q, 0, 0);
    // 海: 深い紺の紙。うっすら斑と、布目
    const sea = c.createRadialGradient(480, 340, 80, 480, 360, 720); sea.addColorStop(0, '#22365a'); sea.addColorStop(0.6, '#172744'); sea.addColorStop(1, '#0c1428');
    c.fillStyle = sea; c.fillRect(0, 0, MW, MH);
    for (let i = 0; i < 60; i++) glow(c, between(0, MW), between(0, MH), between(50, 150), i % 2 ? '70,104,150' : '8,14,32', between(0.03, 0.09));
    line(c, 0.05, 0.6); // 経線と緯線
    for (let i = 1; i < 10; i++) { path(c, i * 100, 0, i * 100, MH); if (i < 8) path(c, 0, i * 90, MW, i * 90); }
    const lands = LAND.map(outline);
    // 岸をなぞる水の筋
    [[34, 0.05], [24, 0.09], [15, 0.14], [7, 0.24]].forEach(([w, a]) => { c.strokeStyle = `rgba(150,190,220,${a})`; c.lineWidth = w; c.lineJoin = 'round'; for (const l of lands) { trace(c, l); c.stroke(); } c.strokeStyle = 'rgba(23,39,68,.9)'; c.lineWidth = w - 1.6; for (const l of lands) { trace(c, l); c.stroke(); } });
    for (let i = 0; i < 46; i++) { const x = between(20, 980), y = between(20, 700); wave(c, x, y, between(5, 9), between(0.12, 0.26)); }
    // 陸
    for (const l of lands) {
      trace(c, l); c.save(); c.clip();
      const g = c.createLinearGradient(0, 40, 0, 690); g.addColorStop(0, '#56688c'); g.addColorStop(0.42, '#4c6a70'); g.addColorStop(0.75, '#55694f'); g.addColorStop(1, '#4a5562');
      c.fillStyle = g; c.fillRect(0, 0, MW, MH);
      for (let i = 0; i < 130; i++) glow(c, between(40, 960), between(40, 700), between(20, 70), i % 3 ? '24,40,56' : '210,196,140', between(0.05, 0.14));
      // 場所ごとの地の色
      const ground = { field: '150,170,96', swamp: '70,72,90', forest: '64,116,84', deep: '30,74,80', crystal: '116,112,176', ruins: '104,116,140', town: '196,170,116', port: '196,176,130', garden: '140,140,210', moon: '150,156,226', peak: '196,206,226', archive: '110,90,170' };
      for (const id in NODES) { const n = NODES[id]; if (ground[n.kind]) glow(c, n.x, n.y, 118, ground[n.kind], 0.5); }
      c.restore();
      trace(c, l); c.strokeStyle = 'rgba(10,16,32,.8)'; c.lineWidth = 4.5; c.stroke(); line(c, 0.95, 1.7); c.stroke();
    }
    // 背骨の山なみ
    [[318, 300, 44], [352, 284, 52], [300, 318, 34], [386, 300, 38], [556, 318, 40], [588, 334, 52], [620, 330, 46], [652, 342, 34], [690, 316, 38], [560, 520, 36], [536, 548, 42], [700, 520, 40], [728, 506, 48], [756, 526, 36], [180, 356, 28], [160, 486, 26], [410, 470, 30], [436, 486, 36], [684, 590, 34], [866, 360, 30]].sort((a, b) => a[1] - b[1]).forEach(([x, y, s]) => mountain(c, x, y, s, 0.6, s > 50));
    // 道
    for (const [a, b] of LINKS) {
      const p = NODES[a], r = NODES[b], both = visited(a) && visited(b);
      if (!known(a) || !known(b)) continue;
      const mx = (p.x + r.x) / 2 + (p.y - r.y) * 0.12, my = (p.y + r.y) / 2 + (r.x - p.x) * 0.10;
      c.setLineDash(both ? [] : [5, 7]); c.beginPath(); c.moveTo(p.x, p.y); c.quadraticCurveTo(mx, my, r.x, r.y);
      c.strokeStyle = 'rgba(14,20,36,.7)'; c.lineWidth = 5; c.stroke(); c.strokeStyle = both ? 'rgba(244,220,160,.9)' : 'rgba(244,220,160,.45)'; c.lineWidth = both ? 2.2 : 1.6; c.stroke(); c.setLineDash([]);
    }
    for (const id in NODES) if (known(id)) SCENE[NODES[id].kind](c, NODES[id].x, NODES[id].y);
    // まだ見ぬ土地にかかる霧
    for (const id in NODES) {
      if (visited(id)) continue;
      const n = NODES[id], near = known(id);
      for (let i = 0; i < 34; i++) { const a = between(0, 6.28), d = Math.sqrt(rnd()) * (near ? 84 : 112); glow(c, n.x + Math.cos(a) * d, n.y + Math.sin(a) * d * 0.8, between(34, 66), i % 4 ? '34,46,74' : '92,108,142', near ? 0.24 : 0.44); }
    }
    for (const id in NODES) if (visited(id)) glow(c, NODES[id].x, NODES[id].y, 70, '255,240,200', 0.05);
    // 羅針盤と飾り枠
    const cx = 92, cy = 640;
    line(c, 0.75, 1); for (const r of [40, 36, 15]) { c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke(); }
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, L = i % 2 ? 27 : 48, w = i % 2 ? 0.16 : 0.13; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a + w * s * 2.4) * L * 0.3, cy + Math.sin(a + w * s * 2.4) * L * 0.3); c.lineTo(cx + Math.cos(a) * L, cy + Math.sin(a) * L); c.closePath(); c.fillStyle = s > 0 ? 'rgba(232,206,140,.95)' : 'rgba(60,52,40,.95)'; c.fill(); c.stroke(); } }
    T.text(c, '北', cx, cy - 54, { size: 14, weight: 'bold', face: 'mincho', align: 'center', color: '#f0dca8' });
    line(c, 0.55, 1.6); c.strokeRect(8, 8, MW - 16, MH - 16); line(c, 0.35, 0.8); c.strokeRect(14, 14, MW - 28, MH - 28);
    const v = c.createRadialGradient(500, 350, 330, 500, 360, 660); v.addColorStop(0, 'rgba(6,10,22,0)'); v.addColorStop(1, 'rgba(6,10,22,.62)'); c.fillStyle = v; c.fillRect(0, 0, MW, MH);
    return art;
  };
  const drop = () => { if (art) { art.width = art.height = 1; art = null; S.sig = ''; } };

  // ======== 画面 ========
  const goalZone = () => { const z = G.Guide.zone ? G.Guide.zone() : null; return NODES[z] ? z : null; };
  const zoneSheet = (id, exit) => () => {
    const n = NODES[id], vis = visited(id), here = G.world.zoneId === id, goal = goalZone() === id;
    const z = G.DATA.zones[id] || {}, foes = [...new Set((z.spawns || []).map(s => s.enemy))].filter(f => G.DATA.enemies[f]).slice(0, 5);
    const lines = [here && { t: 'いまいる場所', color: C.gold, icon: 'person' }, goal && { t: G.Guide.next().title, color: C.gold, icon: 'next' }];
    if (!vis) lines.push({ t: 'まだ訪れていない。となりの場所から歩いて行ける。', color: C.dim, icon: 'eye' });
    else if (n.town && !here) lines.push({ t: '一度訪れた街へは、いつでもすぐに旅立てる。', color: C.dim, icon: 'flag' });
    else if (!here) lines.push({ t: '街の外の場所へは、歩いて向かう。', color: C.dim, icon: 'info' });
    return {
      title: vis ? n.name : '???', kind: vis ? [ABOUT[n.kind], n.lv].filter(Boolean).join('  ') : '霧の向こう',
      pic: (x, y, s) => thumb(id, x, y, s, vis), lines,
      extra: vis && foes.length ? { h: 66, draw: (x, y, w) => { text(ctx_, '出会う魔物', x, y + 11, { size: 11, color: C.dim }); foes.forEach((f, i) => { if ((i + 1) * 52 <= w) K.face(ctx_, 'enemy', f, x + i * 52, y + 18, 46); }); } } : null,
      acts: n.town && vis && !here ? [{ label: '旅立つ', icon: 'flag', kind: 'main', fn: () => { exit(); G.game.changeZone(id, n.town[0], n.town[1]); } }] : [],
    };
  };
  let ctx_ = null;
  const thumb = (id, x, y, s, vis) => {
    const a = paint(), n = NODES[id], r = 52;
    ctx_.save(); T.round(ctx_, x, y, s, s, 14); ctx_.clip();
    if (a) { const q = a.width / MW; ctx_.drawImage(a, (n.x - r) * q, (n.y - r - 6) * q, r * 2 * q, r * 2 * q, x, y, s, s); }
    ctx_.restore(); T.round(ctx_, x, y, s, s, 14); ctx_.strokeStyle = C.line; ctx_.lineWidth = 1; ctx_.stroke();
  };
  const pin = (ctx, x, y, color, t) => { // 目的地のしるし
    const b = Math.sin(t * 3) * 3; ctx.save(); ctx.translate(x, y + b);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(9, -14); ctx.lineTo(0, -28); ctx.lineTo(-9, -14); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = 'rgba(20,14,4,.9)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -14, 3.2, 0, 7); ctx.fillStyle = 'rgba(30,20,6,.9)'; ctx.fill(); ctx.restore();
  };
  const draw = (ctx, y0, openSheet, exit) => {
    ctx_ = ctx;
    const towns = Object.keys(NODES).filter(id => NODES[id].town && visited(id) && G.world.zoneId !== id); // すぐに旅立てる街
    const cols = towns.length === 4 || towns.length === 2 ? 2 : 3, rows = P.wide ? 0 : Math.ceil(towns.length / cols), strip = rows ? 24 + rows * 52 : 0, side = P.wide && towns.length ? 140 : 0; // 縦の画面では地図の下、横の画面では地図の左に並べる
    const x = P.wide ? P.x : P.L, w = P.wide ? P.bw : P.R - P.L, y = y0, h = P.bottom - y0 - strip, t = K.S.now, a = paint();
    const scale = Math.max(w / MW, h / MH, P.wide ? 0.80 : 0.86), here = NODES[G.world.zoneId], goal = goalZone();
    const cx = q => K.clamp(q, w - MW * scale, side), cy = q => K.clamp(q, h - MH * scale, P.wide ? 56 : 0); // 横の画面では上のボタンの下から引き出せるだけ、余分に下げられる
    const center = n => { S.goX = cx((w + side) / 2 - n.x * scale); S.goY = cy(h / 2 - n.y * scale); };
    if (S.fresh || S.scale !== scale) {
      center(here || NODES[goal] || NODES.brenzal_town); S.x = S.goX; S.y = S.goY; S.goX = S.goY = null; S.scale = scale; S.fresh = false; S.vx = S.vy = 0;
    }
    // 指で動かす。はずみと、ボタンで呼んだときの滑り
    K.drag(x, y, w, h, (dx, dy, phase, v) => { S.goX = null; if (phase === 'move') { S.x += dx; S.y += dy; S.vx = S.vy = 0; } else { S.vx = v.vx; S.vy = v.vy; } });
    if (S.goX !== null && S.goX !== undefined) { const f = 1 - Math.exp(-K.S.dt * 9); S.x += (S.goX - S.x) * f; S.y += (S.goY - S.y) * f; if (Math.abs(S.goX - S.x) + Math.abs(S.goY - S.y) < 0.5) S.goX = null; }
    S.x = cx(S.x + S.vx * K.S.dt); S.y = cy(S.y + S.vy * K.S.dt); S.vx *= Math.exp(-K.S.dt * 3); S.vy *= Math.exp(-K.S.dt * 3);
    ctx.save(); T.round(ctx, x, y, w, h, P.wide ? 14 : 0); ctx.clip();
    if (a && S.y > 0) { ctx.fillStyle = '#14233f'; ctx.fillRect(x, y, w, S.y + 1); }
    if (a && S.x > 0) { ctx.fillStyle = '#14233f'; ctx.fillRect(x, y, S.x + 1, h); }
    if (a) ctx.drawImage(a, x + S.x, y + S.y, MW * scale, MH * scale); else { ctx.fillStyle = '#172744'; ctx.fillRect(x, y, w, h); }
    ctx.restore();
    T.round(ctx, x, y, w, h, P.wide ? 14 : 0); ctx.strokeStyle = 'rgba(232,196,106,.45)'; ctx.lineWidth = 1.2; ctx.stroke();
    // 地名と、押せる所
    const clip = { x, y, w, h };
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    const n0 = G.ui.clickables.length, tags = [];
    for (const id in NODES) {
      if (!known(id)) continue;
      const n = NODES[id], px = x + S.x + n.x * scale, py = y + S.y + n.y * scale, vis = visited(id), me = G.world.zoneId === id;
      if (px < x - 70 || px > x + w + 70 || py < y - 60 || py > y + h + 60) continue;
      const name = vis ? n.name : '???', town = !!n.town && vis, f = T.font(town ? 14 : 13, 'bold', 'mincho'), tw = T.width(ctx, name, f), bw = tw + (town ? 40 : 20), by = py + 24 * scale;
      if (me) { const r = 26 + Math.sin(t * 3) * 3; ctx.beginPath(); ctx.ellipse(px, py, r, r * 0.62, 0, 0, 7); ctx.strokeStyle = C.teal; ctx.lineWidth = 2.5; ctx.stroke(); ctx.beginPath(); ctx.ellipse(px, py, r + 8, (r + 8) * 0.62, 0, 0, 7); ctx.strokeStyle = 'rgba(127,224,208,.4)'; ctx.lineWidth = 1.4; ctx.stroke(); }
      const bh = 26, box = { x: px - bw / 2, y: by, w: bw, h: bh };
      T.panel(ctx, box.x, box.y, bw, bh, { r: 13, fill: me ? 'rgba(18,58,58,.92)' : town ? 'rgba(44,36,18,.92)' : 'rgba(12,18,32,.78)', line: me ? C.teal : town ? 'rgba(232,196,106,.85)' : vis ? 'rgba(214,188,122,.35)' : 'rgba(214,188,122,.18)' });
      if (town) T.icon(ctx, me ? 'person' : 'home', box.x + 16, by + 13, 15, me ? C.teal : C.gold);
      text(ctx, name, px + (town ? 9 : 0), by + 18, { size: town ? 14 : 13, weight: 'bold', face: 'mincho', align: 'center', color: me ? '#d9fff7' : town ? '#ffe9b4' : vis ? C.ivory : C.dim });
      // 絵も名札も押せる。隣の土地と重なる所では、名札の持ち主が勝つ(あとで足す)
      const go = () => openSheet(zoneSheet(id, exit)), hw = 52 * scale, top = py - 30 * scale;
      if (K.pressed(px - hw / 2, top, hw, by - top) || K.pressed(box.x - 4, by - 4, bw + 8, bh + 8)) { T.round(ctx, box.x, by, bw, bh, 13); ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fill(); }
      G.ui.addClick(px - hw / 2, top, hw, by - top, go);
      tags.push([box.x - 4, by - 4, bw + 8, bh + 8, go]);
      if (goal === id) pin(ctx, px, py - 34 * scale, C.gold, t);
    }
    tags.forEach(r => G.ui.addClick(...r));
    K.clipFrom(n0, clip); ctx.restore();
    // いまいる所と目的地へ飛ぶボタン
    const chips = [];
    if (goal && known(goal)) chips.push(['目的地', 'next', C.gold, NODES[goal]]);
    if (here) chips.push(['現在地', 'person', C.teal, here]);
    chips.forEach(([label, icon, color, n], i) => {
      const bw = 104, bx = (P.wide ? x + w - 8 : P.x + P.bw - K.TAP - 8) - bw - i * (bw + 6), by = P.wide ? y + 8 : P.head + 2; // 縦の画面では題の横
      K.btn(ctx, bx, by, bw, 44, { label, icon, size: 14, kind: 'plain', iconColor: color, fn: K.go(() => { center(n); }) });
    });
    const g = goal && known(goal) && NODES[goal];
    if (g) {
      const px = S.x + g.x * scale, py = S.y + g.y * scale;
      if (px < 14 || px > w - 14 || py < 14 || py > h - 14) {
        const ex = x + K.clamp(px, 24, w - 24), ey = y + K.clamp(py, P.wide ? 76 : 24, h - 24), r = Math.atan2(py + y - ey, px + x - ex);
        ctx.save(); ctx.translate(ex, ey); ctx.rotate(r); ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-7, -10); ctx.lineTo(-2, 0); ctx.lineTo(-7, 10); ctx.closePath(); ctx.fillStyle = C.gold; ctx.fill(); ctx.strokeStyle = 'rgba(20,14,4,.9)'; ctx.lineWidth = 1.5; ctx.stroke(); ctx.restore();
      }
    } else if (goal) hint(ctx, x, y, w, h, '目的地は、まだ霧の向こう');
    if (!towns.length) return;
    // 街の札。押すと、そこを見せてから旅立つかを聞く
    const tx = P.wide ? x + 8 : P.x, ty = P.wide ? y + 8 : y + h + 8, tw = P.wide ? 124 : (P.bw - 6 * (cols - 1)) / cols;
    if (P.wide) T.panel(ctx, tx - 4, ty - 4, tw + 8, 22 + towns.length * 48, { r: 12, fill: 'rgba(12,18,32,.72)', line: 'rgba(214,188,122,.3)' });
    text(ctx, 'すぐに旅立てる街', tx + 4, ty + 11, { size: 12, weight: 'bold', color: C.gold, shadow: 0.8 });
    towns.forEach((id, i) => {
      const bx = P.wide ? tx : tx + (i % cols) * (tw + 6), by = ty + 18 + (P.wide ? i * 48 : Math.floor(i / cols) * 52);
      K.btn(ctx, bx, by, tw, P.wide ? 44 : 46, { label: NODES[id].name, icon: 'flag', iconColor: C.gold, size: 13, pad: 6, kind: 'plain', fn: () => { center(NODES[id]); openSheet(zoneSheet(id, exit)); } });
    });
  };
  const hint = (ctx, x, y, w, h, s) => {
    const tw = T.width(ctx, s, T.font(12)) + 24; T.panel(ctx, x + w / 2 - tw / 2, y + h - 36, tw, 26, { r: 13 }); text(ctx, s, x + w / 2, y + h - 18, { size: 12, align: 'center', color: C.dim });
  };
  return { open, draw, drop, NODES, LINKS, visited, known };
})();
