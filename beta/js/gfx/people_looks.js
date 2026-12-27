'use strict';
// 町の人・勧誘担当・旅の開拓者の「着こなし帳」。js/gfx/wardrobe.js がこれを読んで1人ずつ体を組み立てる。
//   parts … js/models/folk.js の組の名前(顔 faceA 若い男 / B 壮年の男 / E 老人 / F 若い女 / G 年かさの女、髪 h_*、ひげ b_*、服、小物)
//   body / face … 体格と顔だち(省いた値は標準。意味は wardrobe.js の BODY / FACE)
//   slots … 組ごとの色の付け替え {組: {元の番号: 使う番号}}
//   grow {組: m} 突き抜けるときに少しふくらませる / fit {組: 比} 腰まわりを細く合わせる / tuck 帽子の中へ収める髪の高さ(mm)
//   pal … 色。番号: 1肌 2髪 3布 4布2 5革 6金具 7差し色 8目 9生成り 10縁 11脚 12靴底 13鋼 14毛皮 15眉
(() => {
  const W = G.gfx.wardrobe;
  if (!W) return;
  // 布の色は、明るい日の下で鮮やかになりすぎないよう少しくすませる
  const dull = (h, k) => {
    const c = [16, 8, 0].map(s => (h >> s) & 255);
    const g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    return c.reduce((o, v, i) => o | (Math.round(v + (g - v) * k) << (16 - i * 8)), 0);
  };
  W.dull = dull;
  // 白い布や髪は、日なたで飛んで形が読めなくならないように、いちばん明るい所を抑える
  const calm = h => {
    const m = Math.max(...[16, 8, 0].map(s => (h >> s) & 255));
    return m > 200 ? shade(h, 200 / m) : h;
  };
  // 肌: 日なたで白く飛ばないよう少し抑え、黄みを引く(夕日や灯りの下で橙一色にならないように)。桃色へは寄せない(日かげで藤色に見える)。tan=日に焼けた人はほぼそのまま
  const skin = (h, tan = 0) => { // tan 0〜1
    const c = [16, 8, 0].map(s => (h >> s) & 255), g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, k = 0.34 - 0.19 * tan;
    return shade(c.reduce((o, v, i) => o | (Math.min(255, Math.round((v + (g - v) * k) * (1 + [0.015, 0.005, -0.005][i] * (1 - tan)))) << (16 - i * 8)), 0), 0.90);
  };
  W.skin = skin;
  // 体つきの仕上げ。焼いてある体は肩が張り、頭が小さいので、全員をなで肩・細めの胸・少し大きめの頭へ寄せる(子どもは別の体格)
  const figure = b => {
    if (b.nl !== undefined) return b;
    const w = b.bu !== undefined;
    const o = { ...b };
    const k = (n, v) => (o[n] = (b[n] === undefined ? 1 : b[n]) * v);
    k('sh', w ? 0.86 : 0.90);
    k('ch', w ? 0.91 : 0.94);
    k('wa', w ? 0.90 : 0.97);
    k('ar', w ? 0.95 : 0.92);
    k('nk', 0.95);
    k('hd', w ? 1.085 : 1.06);
    if (b.sl === undefined) o.sl = w ? 0.034 : 0.032;
    return o;
  };
  const add = (name, r) => {
    r.body = figure(r.body || {});
    const B = r.body;
    r.style = { hw: 0.158 * ((B.wa || 1) * 0.55 + (B.hi || 1) * 0.45) + (B.be || 0) * 0.35, ...r.style }; // 腰の幅の半分(腰に手を当てる位置)
    r.pal = { 15: W.brow(r.pal[2]), ...r.pal };
    for (const k of [3, 4, 7, 11]) if (r.pal[k] !== undefined) r.pal[k] = dull(r.pal[k], 0.24);
    if (r.pal[3] === undefined) r.pal[3] = r.pal[9] === undefined ? 0xe0d8c6 : r.pal[9];
    if (r.pal[1] !== undefined) r.pal[1] = skin(r.pal[1], r.tan);
    for (const k of [2, 3, 4, 7, 9, 14, 15]) if (r.pal[k] !== undefined) r.pal[k] = calm(r.pal[k]);
    W.define(name, r);
  };
  const shade = (h, k) => [16, 8, 0].reduce((o, s) => o | (Math.min(255, Math.round(((h >> s) & 255) * k)) << s), 0);

  // よく使う体格
  const WOMAN = { sh: 0.86, ch: 0.89, wa: 0.84, hi: 1.02, bu: 0.024, ar: 0.80, le: 0.92, ha: 0.88, ft: 0.90, nk: 0.82, lg: 0.985, hd: 0.985 };
  const SLIM = { sh: 0.93, ch: 0.93, wa: 0.92, hi: 0.94, ar: 0.88, le: 0.92, nk: 0.89 };
  const BIG = { sh: 1.15, ch: 1.13, wa: 1.10, hi: 1.05, ar: 1.24, le: 1.10, ha: 1.10, ft: 1.06, nk: 1.02, hd: 0.99 };
  const STOUT = { sh: 1.05, ch: 1.12, wa: 1.20, hi: 1.12, be: 0.075, ar: 1.12, le: 1.08, ha: 1.04, nk: 1.03, hd: 1.02, lg: 0.96 };

  // ======== アルバの町 ========
  // ギルド受付 ミレイユ: 葡萄色の胴着に金の記章。きっちり結った金髪
  add('mireille', {
    parts: ['faceF', 'h_pony', 'shirt', 'slvL', 'hands', 'vest', 'kerchief', 'badge', 'skirt', 'belt', 'shoes'],
    body: { ...WOMAN },
    face: { w: 1.01, l: 0.965, eye: 1.1, browA: 0.5, brow: 0.6, browT: 0.85, tilt: 0.2, chinW: -0.04, smile: 2.0, noseW: -0.14, mid: -1.6, mouth: 1.09, nose: -1.2, cheek: 1.5, chin: -1 },
    pal: { 1: 0xf0c4a4, 2: 0xc8a060, 4: 0x8a4a5c, 7: 0x2f5a78, 8: 0x4f8a5a, 10: 0xc9a25c, 11: 0x3d3440, 9: 0xf0e8da },
    scale: 0.965,
  });
  // 雑貨屋 バルド: 恰幅のよい店主。禿げ頭に見事なひげ、革の前掛け
  add('alba_shop', {
    parts: ['faceB', 'h_bald', 'b_full', 'shirt', 'slvS', 'hands', 'apronL', 'trousers', 'boots'],
    body: { ...STOUT, be: 0.095 },
    face: { w: 1.08, l: 0.97, cheek: 5, nose: 2, noseW: 0.2, browT: 1.2, browA: 0.8, jaw: 0.06, mid: 1, tilt: -0.4, smile: 0.8 },
    slots: { shirt: { 3: 4 }, slvS: { 3: 4 } },
    tan: 0.6,
    pal: { 1: 0xe2ac88, 2: 0x3a2c22, 4: 0x6f7a48, 5: 0x6f4a30, 8: 0x6b4a2c, 11: 0x4d4436 },
    scale: 1.0,
  });
  // 宿屋の女将 モナ: 前掛けと丸いまげ。よく働くお母さん
  add('alba_inn', {
    parts: ['faceG', 'h_topbun', 'shirt', 'slvS', 'hands', 'bodice', 'skirt', 'apronW', 'necklace', 'shoes'],
    body: { ...WOMAN, sh: 0.94, ch: 1.02, wa: 1.04, hi: 1.14, bu: 0.036, be: 0.018, ar: 0.95, nk: 0.95 },
    face: { w: 1.05, l: 0.985, cheek: 4.5, eye: 1.0, smile: 2.0, browA: 0.6, noseW: 0, mouth: 1.07, tilt: -0.8, browT: 1.15, jaw: 0.04, mid: 0 },
    pal: { 1: 0xe9b795, 2: 0x6e5540, 4: 0x9a6238, 7: 0xc2563c, 8: 0x8f5f34, 11: 0x6b4034, 9: 0xf2e9d6, 10: 0xd0a868 },
    scale: 0.955,
  });
  // 長老 グレン: 白いひげの物知り。夜色の長衣と肩掛け
  add('alba_elder', {
    parts: ['faceE', 'h_elder', 'b_long', 'robe', 'hands', 'mantle', 'shoes'],
    body: { sh: 0.93, ch: 0.94, wa: 1.0, hi: 0.95, ar: 0.86, nk: 0.92, lg: 0.94, hd: 1.03 },
    face: { nose: 3, noseL: 2.5, browT: 1.5, browA: 0.4, eye: 1.16, smile: 2.2 },
    tan: 0.6,
    pal: { 1: 0xdcae8e, 2: 0xd4d2cc, 3: 0x5a5a70, 4: 0x3c4a66, 8: 0x6d7f8c, 10: 0xb99a5a, 15: 0xd0cec8 },
    scale: 0.965,
    style: { bow: 1, arm: 0.7 },
  });
  // 観察会アルカ 勧誘担当: 野山を歩く装い。お下げに花、記録の巻物を詰めた鞄
  add('recruit_arca', {
    parts: ['faceF', 'h_braids', 'flower', 'shirt', 'slvL', 'hands', 'tunic', 'belt', 'satchel', 'trousers', 'boots'],
    body: { ...WOMAN, bu: 0.018, le: 0.98 },
    face: { browA: 0.8, w: 1.045, l: 0.95, cheek: 3, eye: 1.06, nose: -1.8, noseW: -0.08, chin: -2, brow: 0.8, browT: 1.1, smile: 2.2, tilt: 0.2, mouth: 1.08, eyeX: -1 },
    pal: { 1: 0xe8b892, 2: 0x7c5a3e, 4: 0x5a8058, 7: 0xf0c24c, 8: 0x4c7f52, 10: 0xd8c690, 11: 0x6a5b45, 5: 0x7a5434 },
    scale: 0.945,
  });

  // ======== ブレンツァル ========
  // ギルド受付 ロッツォ: 同じ組合の制服を着崩した、斜に構えた男
  add('rozzo', {
    parts: ['faceB', 'h_neat', 'b_goatee', 'shirt', 'slvL', 'hands', 'vest', 'kerchief', 'badge', 'belt', 'trousers', 'shoes'],
    body: { ...SLIM, sh: 1.0 },
    face: { w: 0.94, l: 1.01, browA: -1.2, jaw: -0.12, chinW: -0.14, chin: 1, nose: 2, mouth: 1.05, tilt: 1.2, smile: 0.8 },
    tan: 0.6,
    pal: { 1: 0xdca27c, 2: 0x2c2a2c, 4: 0x3a5c6a, 7: 0x8a3a3a, 8: 0x7a5a34, 10: 0xc9a25c, 11: 0x2f3038, 9: 0xe8e0d0 },
    scale: 1.045,
  });
  // 鍛冶屋 ドマ: 炉の前の大男。厚い革の前掛けと腕当て
  add('doma_smith', {
    parts: ['faceB', 'h_crop', 'b_full', 'headband', 'shirt', 'slvS', 'hands', 'apronL', 'bracer', 'trousers', 'boots'],
    body: { ...BIG, sh: 1.2, ar: 1.34, ch: 1.18 },
    face: { w: 1.09, l: 0.97, jaw: 0.06, chinW: 0.04, browT: 1.5, browA: -1.5, brow: -1.2, nose: 1.5, noseW: 0.25, eye: 0.95, mid: 1.5, tilt: -0.8 },
    slots: { shirt: { 3: 4 }, slvS: { 3: 4 }, headband: { 7: 9 } },
    tan: 1,
    pal: { 1: 0xc98a64, 2: 0x2c2a2a, 4: 0x7d4434, 5: 0x4c3426, 8: 0x4a3524, 9: 0xd8c8ac, 11: 0x3a3630 },
    scale: 1.10,
  });
  // 宿屋の親父 ゴフ: 口ひげの、ぶっきらぼうだが情に厚い親父
  add('brenzal_inn', {
    parts: ['faceB', 'h_bald', 'b_stache', 'shirt', 'slvS', 'hands', 'vest', 'apronW', 'trousers', 'shoes'],
    body: { ...STOUT, be: 0.055, wa: 1.12, lg: 0.94 },
    face: { w: 1.05, cheek: 3, nose: 2.5, noseW: 0.2, noseL: 1.5, browT: 1.2, chin: -1.5, mid: 2, tilt: -0.6, browA: 0.8, smile: 2.0 },
    fit: { apronW: 0.975 },
    tan: 0.6,
    pal: { 1: 0xdda382, 2: 0x6a5744, 4: 0x6a5444, 8: 0x54606a, 9: 0xe8ddc6, 10: 0x9c7a4c, 11: 0x4a4038, 7: 0x8a4a34 },
    scale: 0.965,
  });
  // 魔導士 リリカ: 深い菫の長衣と、つばの広い帽子
  add('brenzal_mage', {
    parts: ['faceF', 'h_mage', 'witchhat', 'robe', 'hands', 'mantle', 'sash', 'shoes'],
    body: { ...WOMAN, bu: 0.022 },
    face: { w: 0.985, l: 0.95, eye: 1.12, chin: -1, chinW: -0.10, nose: -2.2, mouth: 1.01, smile: 1.8, browA: -0.3, browT: 0.85, tilt: 1.0, noseW: -0.14, mid: -1.6, cheek: 2.5 },
    tuck: 74,
    pal: { 1: 0xf8cba8, 2: 0xd6c4e4, 3: 0x6e5488, 4: 0x44325e, 7: 0xd0a450, 8: 0x8a5ac8, 10: 0xcfae68, 15: 0x9a86b0 },
    scale: 0.95,
  });
  // 黒鉄剣盟 勧誘担当: 黒鉄の胸当てと暗紅の外套
  add('recruit_kurogane', {
    parts: ['faceB', 'h_crop', 'b_short', 'shirt', 'slvL', 'hands', 'plate', 'pauld', 'bracer', 'cape', 'belt', 'trousers', 'boots'],
    body: { ...BIG, ar: 1.12 },
    face: { w: 0.95, l: 1.02, jaw: -0.06, cheek: 0, browA: -2.4, brow: -0.8, browT: 1.1, eye: 0.98, chin: 2, nose: 3, noseW: -0.08, noseL: 1, tilt: 2, chinW: -0.1 },
    slots: { shirt: { 3: 11 }, slvL: { 3: 11, 9: 11 } },
    tan: 1,
    pal: { 1: 0xd29c78, 2: 0x2e2c2e, 5: 0x3a2f2a, 6: 0xb9a06a, 7: 0x5a1f28, 8: 0x5a4632, 10: 0xa88c56, 11: 0x2f2e34, 13: 0x55524e },
    scale: 1.07,
  });
  // 修羅衆 勧誘担当: 逆立つ黒髪に鉢巻き、暗い紅の胴衣
  add('recruit_shura', {
    parts: ['faceA', 'h_spiky', 'headband', 'shirt', 'slvL', 'hands', 'tunic', 'bracer', 'sash', 'trousers', 'boots'],
    body: { sh: 1.08, ch: 1.05, wa: 0.96, ar: 1.18, le: 1.05, nk: 0.97 },
    face: { w: 1.0, l: 0.98, browA: -3, brow: -1, browT: 1.3, eye: 0.96, jaw: 0.0, mouth: 1.05, nose: 0.5, tilt: 2, chinW: -0.05, smile: 0.6 },
    slots: { shirt: { 3: 11 }, slvL: { 3: 11 }, headband: { 7: 9 } },
    tan: 1,
    pal: { 1: 0xd39a72, 2: 0x211c1f, 4: 0x6e2834, 5: 0x3f2c24, 7: 0xc28a3a, 8: 0xb0522c, 9: 0xe4dccb, 10: 0xb98d4a, 11: 0x2a282e },
    scale: 1.02,
  });

  // ======== テルツェ ========
  // 書見のロータス セオ: 眼鏡の学者。藍の長外套
  add('theo_scholar', {
    parts: ['faceA', 'h_curls', 'glasses', 'shirt', 'slvL', 'hands', 'coat', 'scarf', 'trousers', 'shoes'],
    body: { ...SLIM, sh: 0.9 },
    face: { w: 0.95, l: 1.03, nose: 2, noseL: 0.8, browA: 0.6, browT: 0.85, jaw: -0.05, chinW: -0.06, mouth: 0.95, tilt: 0, eye: 1.05, smile: 0.6 },
    slots: { scarf: { 7: 9 } },
    pal: { 1: 0xecc0a0, 2: 0x7c7b83, 4: 0x3d5078, 6: 0xc9b072, 8: 0x5a7fae, 9: 0xe3dccb, 10: 0xa8b4cc, 11: 0x3c3a42 },
    scale: 1.02,
  });
  // 万屋 ガンテ: 何でも売る世慣れた大旦那。飾り帯と首飾り
  add('gante_shop', {
    parts: ['faceB', 'h_tied', 'b_stache', 'shirt', 'slvL', 'hands', 'vest', 'sash', 'necklace', 'trousers', 'boots'],
    body: { ...BIG, be: 0.05, wa: 1.14, ar: 1.08 },
    face: { w: 1.01, l: 1.02, smile: 2, mouth: 1.1, nose: 1, noseL: 1, browA: 1, cheek: 2, tilt: 1, jaw: -0.05, chinW: -0.04 },
    grow: { h_tied: 0.005 },
    tan: 1,
    pal: { 1: 0xd8a076, 2: 0x3f3026, 4: 0x8a7434, 7: 0x9c3f2c, 8: 0x6a4f2a, 6: 0xd2a546, 9: 0xe9dfc8, 10: 0xd9b25c, 11: 0x4c3c30 },
    scale: 1.03,
  });
  // 宿屋の若旦那 ピノ: 巻き毛の若者。袖まくりに前掛け
  add('terce_inn', {
    parts: ['faceA', 'h_messy', 'shirt', 'slvS', 'hands', 'vest', 'apronW', 'trousers', 'shoes'],
    body: { ...SLIM, sh: 0.94, ar: 0.82, lg: 0.98, hd: 0.99 },
    face: { w: 1.0, l: 0.99, eye: 1.02, nose: 0, noseW: 0, chin: -0.5, smile: 1.4, cheek: 1.5, browA: 0.4, brow: 0.2, tilt: -0.8, browT: 1.1, jaw: 0.02 },
    fit: { apronW: 0.975 },
    pal: { 1: 0xf0c09a, 2: 0x7a5636, 4: 0x54708a, 8: 0x6a8a4a, 9: 0xf0e8d8, 10: 0xc0a878, 11: 0x54483c, 7: 0xc08a3c },
    scale: 0.955,
  });
  // 銀狼旅団 勧誘担当: 毛皮の襟と、うしろで束ねた銀髪
  add('recruit_ginro', {
    parts: ['faceA', 'h_tied', 'shirt', 'slvL', 'hands', 'tunic', 'fur', 'bracer', 'belt', 'pouch', 'trousers', 'boots'],
    body: { sh: 1.03, ch: 1.0, wa: 0.94, ar: 1.02, nk: 0.93 },
    face: { w: 0.965, l: 1.0, jaw: -0.05, chin: 0.5, eye: 0.96, browA: -1.4, browT: 0.85, nose: 0.6, mid: -1, tilt: 2.2, chinW: -0.05, smile: 0.6 },
    slots: { shirt: { 3: 11 }, slvL: { 3: 11, 9: 11 } },
    pal: { 1: 0xe6b490, 2: 0xd2d8e6, 4: 0x7e8ba6, 5: 0x4d4038, 8: 0x7fb0c8, 10: 0xd8dee8, 11: 0x3a3e4a, 14: 0xe4e2dc, 15: 0x9aa0ae },
    scale: 1.05,
  });
  // 書見のロータス 勧誘担当: 蓮色の帯を掛けた女学士
  add('recruit_shoken', {
    parts: ['faceG', 'h_chignon', 'glasses', 'robe', 'hands', 'stole', 'sash', 'shoes'],
    body: { ...WOMAN, bu: 0.018, lg: 1.0 },
    face: { w: 0.98, l: 1.01, eye: 1.05, browA: -0.4, brow: 0.4, browT: 1.0, chinW: -0.06, nose: -0.4, mouth: 1.03, smile: 1.6, tilt: 1, noseW: -0.12, jaw: 0.02 },
    pal: { 1: 0xe6bb9c, 2: 0x83828a, 3: 0x43587e, 7: 0xd08a9c, 6: 0xd0b26c, 8: 0x4d6a92, 10: 0xd8c48c },
    scale: 0.98,
  });

  // ======== 港町クインシア ========
  // 漁師 ヤン: 日に焼けた口の悪い漁師。すげの笠
  add('yan_fisher', {
    parts: ['faceB', 'h_crop', 'strawhat', 'b_goatee', 'shirt', 'slvS', 'hands', 'tunic', 'belt', 'pouch', 'trousers', 'boots'],
    body: { ...SLIM, sh: 1.02, ar: 1.04 },
    face: { w: 0.95, l: 1.01, cheek: 0, chinW: -0.12, nose: 3, browT: 1.2, browA: -0.4, tilt: 0.8, jaw: -0.07, smile: 1.0 },
    tuck: 70,
    slots: { strawhat: { 9: 14 } },
    tan: 1,
    pal: { 1: 0xc08660, 2: 0x262224, 4: 0x33596e, 7: 0x8a7a4a, 8: 0x3f3426, 9: 0xcfc7b2, 10: 0x9fb0ae, 11: 0x5c564a, 14: 0xc8ab76, 5: 0x5c4230 },
    scale: 1.01,
  });
  // 港の商人 マリカ: 赤褐色の波打つ髪、旅商いの外套と飾り帯
  add('quinsia_shop', {
    parts: ['faceF', 'h_wavy', 'shirt', 'slvL', 'hands', 'bodice', 'skirt', 'sash', 'necklace', 'pouch', 'shoes'],
    body: { ...WOMAN, bu: 0.030, hi: 1.06, lg: 1.0 },
    face: { w: 1.01, l: 0.985, jaw: 0.0, browA: -0.2, brow: 0.8, mouth: 1.13, smile: 2.2, nose: -0.6, cheek: 1.5, tilt: 1, eye: 1.07, noseW: -0.12, mid: -1.2 },
    pal: { 1: 0xd9a47c, 2: 0x7c3f2c, 4: 0xa4683a, 7: 0x1f7f84, 6: 0xd8a944, 8: 0x4a7f6a, 9: 0xf2e8d4, 10: 0xd8b064, 11: 0x74402e },
    scale: 0.99,
  });
  // 船宿の主 ロロ: 元船乗りの大男。頭巾と口ひげ
  add('quinsia_inn', {
    tuck: 46,
    parts: ['faceB', 'h_bald', 'bandana', 'b_full', 'shirt', 'slvS', 'hands', 'vest', 'apronW', 'trousers', 'boots'],
    body: { ...BIG, be: 0.085, wa: 1.22, hi: 1.10, ar: 1.22, lg: 0.97 },
    face: { w: 1.08, cheek: 4, nose: 2, noseW: 0.22, smile: 1.6, browA: 1.5, jaw: 0.02, tilt: -0.6 },
    fit: { apronW: 0.975 },
    tan: 1,
    pal: { 1: 0xc98e68, 2: 0x332c2a, 4: 0x3f6f6c, 7: 0xb23c34, 8: 0x4a5c5a, 9: 0xeee4cf, 10: 0xd2b070, 11: 0x434048 },
    scale: 1.075,
  });
  // 聖環騎士団 勧誘担当: 白銀の胸当てと白い外套の女騎士
  add('recruit_seikan', {
    parts: ['faceF', 'h_lob', 'shirt', 'slvL', 'hands', 'plate', 'pauld', 'bracer', 'cape', 'belt', 'trousers', 'boots'],
    body: { ...WOMAN, sh: 0.93, ch: 0.94, bu: 0.012, ar: 0.92, lg: 1.0 },
    face: { w: 0.975, l: 0.97, jaw: -0.02, browA: -0.2, browT: 0.9, nose: -0.8, mouth: 1.0, smile: 1.8, tilt: 0.8, eye: 1.07, noseW: -0.16, mid: -1.8, brow: 0.5, cheek: 1, chinW: -0.05 },
    pal: { 1: 0xf0c6a6, 2: 0xe0cb90, 5: 0x8a6a48, 6: 0xe0b858, 7: 0x8f97b4, 8: 0x4a78b4, 9: 0xdcdae0, 10: 0xd9b45a, 11: 0x5a627c, 13: 0xc9ced8 },
    scale: 1.01,
  });

  // ======== 月の道 ========
  // 遠環(とわ): 白い髪と白い衣。この世の人ではないような静けさ
  add('towa', {
    parts: ['faceF', 'h_long', 'robe', 'hands', 'sash', 'shoes'],
    body: { ...WOMAN, sh: 0.82, ch: 0.85, wa: 0.80, hi: 0.95, bu: 0.016, ar: 0.74, lg: 1.02, ha: 0.86 },
    face: { w: 0.95, l: 0.985, eye: 1.07, nose: -1.6, chinW: -0.10, mouth: 1.0, browA: 0.2, browT: 0.75, tilt: -0.4, noseW: -0.16, mid: -1.4, smile: 1.4, eyeX: -0.8 },
    pal: { 1: 0xfae4de, 2: 0xf2f2fc, 3: 0xf0f0f6, 4: 0xe0e2f2, 5: 0xd6d4e4, 7: 0xaab4e0, 8: 0x8a94e0, 10: 0xb8bfe2, 15: 0xb9b6c6 },
    scale: 0.985,
  });
  // 郷長 ハクレン: 月兎の長。背が高く、年の分からない顔
  const HAKUREN = {
    parts: ['faceA', 'h_silk', 'ears', 'robe', 'hands', 'stole', 'sash', 'shoes'],
    body: { ...SLIM, sh: 0.98, lg: 1.05, hd: 0.98 },
    face: { w: 0.94, l: 1.03, browA: 1, browT: 0.95, nose: 1.4, chin: 1.5, jaw: 0, tilt: 1.4 },
    
    pal: { 1: 0xf2d6c6, 2: 0xf0f0fa, 3: 0xdcdcec, 4: 0x5a6396, 5: 0x8a86a4, 7: 0x4a5490, 8: 0xc06a72, 10: 0xd2c48e, 15: 0xbcb8c8 },
    scale: 1.075,
  };
  add('hakuren', HAKUREN);
  // 月兎の商人 ツキヨ: 耳の長い、愛想のよい売り子
  add('lunaria_shop', {
    parts: ['faceF', 'h_bob', 'ears', 'shirt', 'slvL', 'hands', 'bodice', 'skirt', 'sash', 'pouch', 'shoes'],
    body: { ...WOMAN, sh: 0.84, lg: 0.96, hd: 1.03 },
    face: { browA: 0.6, w: 1.04, l: 1.0, eye: 1.04, nose: 0.6, chin: -2.5, cheek: 3, mouth: 1.06, smile: 1.0, brow: 0.8, browT: 0.85, tilt: -1, noseW: -0.14 },
    pal: { 1: 0xf6d6c8, 2: 0xecebf8, 4: 0x8088c0, 5: 0x9a8aa0, 7: 0xe6b7c4, 8: 0xc05a78, 9: 0xf4f2fa, 10: 0xe2d29a, 11: 0xb4b8da, 15: 0xb8b2c4 },
    scale: 0.90,
  });

  // ======== 旅の開拓者(ほかのプレイヤー・助っ人)========
  // 色は名前ごとに変える。look は組み合わせだけ
  add('adv_sword_m', {
    parts: ['faceA', 'h_neat', 'shirt', 'slvL', 'hands', 'tunic', 'bracer', 'belt', 'pouch', 'scarf', 'trousers', 'boots'],
    body: { sh: 1.02 }, face: { browA: -1 }, pal: { 2: 0x6e5540 }, scale: 1.02,
  });
  add('adv_sword_f', {
    parts: ['faceF', 'h_messy', 'shirt', 'slvL', 'hands', 'tunic', 'pauld', 'bracer', 'belt', 'trousers', 'boots'],
    body: { ...WOMAN, le: 0.98 }, face: { browA: -1, eye: 1.08, noseW: -0.08, mouth: 1.08, smile: 0.3 }, pal: { 2: 0x6e5540 }, scale: 0.98,
  });
  add('adv_knight', {
    parts: ['faceB', 'h_neat', 'shirt', 'slvL', 'hands', 'plate', 'pauld', 'bracer', 'belt', 'cape', 'trousers', 'boots'],
    body: { sh: 1.08, ch: 1.05, ar: 1.1 }, face: { jaw: 0.05 }, pal: { 2: 0x6e5540 }, scale: 1.05,
  });
  add('adv_mage_f', {
    parts: ['faceF', 'h_long', 'robe', 'hands', 'mantle', 'sash', 'shoes'],
    body: { ...WOMAN }, face: { eye: 1.08, noseW: -0.08, mouth: 1.08, smile: 0.3 }, pal: { 2: 0x6e5540, 3: 0xe2dccd }, scale: 0.97,
  });
  add('adv_mage_m', {
    parts: ['faceA', 'h_messy', 'shirt', 'slvL', 'hands', 'coat', 'belt', 'satchel', 'trousers', 'boots'],
    body: { ...SLIM }, face: { w: 0.97, browA: 1 }, pal: { 2: 0x6e5540 }, scale: 1.0,
  });
  add('adv_bow_f', {
    parts: ['faceF', 'h_braids', 'shirt', 'slvS', 'hands', 'tunic', 'bracer', 'belt', 'quiver', 'trousers', 'boots'],
    body: { ...WOMAN, le: 0.98 }, face: { eye: 1.08, w: 1.02, noseW: -0.08, mouth: 1.08, smile: 0.3 }, pal: { 2: 0x6e5540 }, scale: 0.955,
  });
  add('adv_bow_m', {
    parts: ['faceA', 'h_tied', 'shirt', 'slvL', 'hands', 'vest', 'mantle', 'bracer', 'belt', 'quiver', 'trousers', 'boots'],
    body: { ...SLIM, sh: 0.98 }, face: { w: 0.96 }, grow: { mantle: 0.008 }, pal: { 2: 0x6e5540 }, scale: 1.01,
  });
  add('adv_spear_m', {
    parts: ['faceB', 'h_crop', 'headband', 'shirt', 'slvS', 'hands', 'tunic', 'pauld', 'bracer', 'sash', 'trousers', 'boots'],
    body: { ...BIG, ar: 1.12, wa: 1.0 }, face: { jaw: 0.08, browT: 1.2 }, pal: { 2: 0x3a2c22 }, scale: 1.05,
  });
  add('adv_dual_f', {
    parts: ['faceF', 'h_bob', 'shirt', 'slvS', 'hands', 'vest', 'scarf', 'bracer', 'belt', 'pouch', 'trousers', 'boots'],
    body: { ...WOMAN, le: 0.96 }, face: { browA: -1.5, w: 0.98, eye: 1.08, noseW: -0.08, mouth: 1.08, smile: 0.3 }, pal: { 2: 0x3a2c22 }, scale: 0.965,
  });
  add('adv_fist_m', {
    parts: ['faceA', 'h_spiky', 'shirt', 'slvS', 'hands', 'vest', 'bracer', 'sash', 'trousers', 'shoes'],
    body: { sh: 1.08, ch: 1.04, ar: 1.18, wa: 0.96 }, face: { browA: -2, browT: 1.2 }, pal: { 2: 0x6e5540 }, scale: 1.01,
  });
  add('adv_plain_m', {
    parts: ['faceA', 'h_curls', 'shirt', 'slvL', 'hands', 'vest', 'satchel', 'belt', 'trousers', 'shoes'],
    body: { ...SLIM }, face: { eye: 1.04, nose: -1 }, pal: { 2: 0x6e5540 }, scale: 0.98,
  });
  add('adv_plain_f', {
    parts: ['faceF', 'h_bun', 'shirt', 'slvL', 'hands', 'bodice', 'skirt', 'belt', 'mantle', 'shoes'],
    body: { ...WOMAN }, face: { eye: 1.08, smile: 1.2, noseW: -0.08, mouth: 1.08 }, pal: { 2: 0x6e5540 }, scale: 0.96,
  });

  // ======== 町に暮らす人(js/game/townlife.js)========
  add('town_f', {
    parts: ['faceG', 'h_bun', 'shirt', 'slvS', 'hands', 'bodice', 'skirt', 'apronW', 'shoes'],
    body: { ...WOMAN, wa: 0.94, hi: 1.08 }, face: { cheek: 3, smile: 2.0, browA: 1, eye: 0.99, mouth: 1.07, l: 1.0, browT: 1.1 },
    pal: { 1: 0xe6b490, 2: 0x7a5a3c, 4: 0x4e6a72, 7: 0xb4553f, 8: 0x5a6a4a, 9: 0xeee4d0, 10: 0xc0a878, 11: 0x6a5a4c }, scale: 0.95,
  });
  add('town_m', {
    parts: ['faceB', 'h_crop', 'shirt', 'slvS', 'hands', 'vest', 'sash', 'trousers', 'boots'],
    body: { ...BIG, sh: 1.08, ar: 1.16, wa: 1.0 }, face: { cheek: 2, smile: 1.4, browA: 1.5, nose: 2 },
    tan: 1,
    pal: { 1: 0xd09e7c, 2: 0x5a4030, 4: 0x6e6448, 7: 0x9c4a3a, 8: 0x5a4632, 9: 0xd9ceb6, 10: 0x8a744e, 11: 0x4c463e }, scale: 1.01,
  });
  add('town_old', {
    parts: ['faceE', 'h_elder', 'b_full', 'shirt', 'slvL', 'hands', 'tunic', 'mantle', 'belt', 'trousers', 'shoes'],
    body: { ...SLIM, wa: 1.0, sh: 0.95 }, face: { nose: 2, noseL: 2, browT: 1.3, browA: 2, smile: 1.5 },
    pal: { 1: 0xd8a884, 2: 0xc6c2ba, 4: 0x6a5c48, 7: 0x7a3f34, 8: 0x6a7a80, 10: 0xa08a5a, 11: 0x4a443c, 15: 0xc0bcb4 }, scale: 0.98,
  });
  // 町ごとに別の人が暮らす。2 ブレンツァル(鉱山の町) 3 テルツェ(学者の町) 4 クインシア(港)
  add('town_f2', {
    parts: ['faceF', 'h_tied', 'shirt', 'slvS', 'hands', 'bodice', 'skirt', 'apronW', 'shoes'],
    body: { ...WOMAN }, face: { w: 1.03, l: 1.0, jaw: 0.05, nose: 1, browT: 1.15, browA: -0.6, mouth: 1.11, smile: 0.8, tilt: 0.6, eye: 1.06, noseW: -0.06 },
    pal: { 1: 0xe2ac88, 2: 0x3c2c26, 4: 0x7a4a3c, 7: 0x5a6a72, 8: 0x5a4632, 9: 0xe6dcc8, 10: 0xa88c5c, 11: 0x4e463e }, scale: 0.965,
  });
  add('town_f3', {
    parts: ['faceF', 'h_wavy', 'shirt', 'slvS', 'hands', 'bodice', 'skirt', 'apronW', 'shoes'],
    body: { ...WOMAN }, face: { w: 0.96, l: 1.0, eye: 1.09, nose: 0.6, browA: 1.2, browT: 0.85, mouth: 1.02, chinW: -0.06, tilt: -0.8, noseW: -0.08, smile: 0.3 },
    pal: { 1: 0xeec2a2, 2: 0x9a7448, 4: 0x5a5a86, 7: 0xc8a050, 8: 0x4a6a86, 9: 0xeee6d4, 10: 0xb8a878, 11: 0x56506a }, scale: 0.95,
  });
  add('town_f4', {
    parts: ['faceG', 'h_braids', 'shirt', 'slvS', 'hands', 'bodice', 'skirt', 'apronW', 'shoes'],
    body: { ...WOMAN, wa: 0.98, hi: 1.10 }, face: { w: 1.05, l: 1.0, cheek: 2, noseW: 0.04, mouth: 1.08, smile: 2.0, browA: 0.6, tilt: -0.4, eye: 0.99, browT: 1.15, jaw: 0.05, mid: 0.8 },
    pal: { 1: 0xecbc96, 2: 0x4a3228, 4: 0x3f7a7c, 7: 0xd07a48, 8: 0x4a5a3c, 9: 0xf0e6cf, 10: 0xc8ac74, 11: 0x7a5a48 }, scale: 0.945,
  });
  add('town_m2', {
    parts: ['faceB', 'h_neat', 'b_full', 'shirt', 'slvS', 'hands', 'vest', 'sash', 'trousers', 'boots'],
    body: { ...BIG, sh: 1.10, ar: 1.22, wa: 1.06 }, face: { w: 1.07, l: 0.96, jaw: 0.03, noseW: 0.14, mid: 1.5, browT: 1.35, browA: 0.2, tilt: -1, smile: 1.0, nose: 2 },
    pal: { 1: 0xd8a080, 2: 0x7a4a2c, 4: 0x5c5450, 7: 0x8a5a34, 8: 0x4a5a5c, 9: 0xcfc4ae, 10: 0x7c6a4c, 11: 0x443e3a }, scale: 0.98,
  });
  add('town_m3', {
    parts: ['faceA', 'h_messy', 'shirt', 'slvS', 'hands', 'vest', 'sash', 'trousers', 'boots'],
    body: { sh: 1.0, ar: 1.02 }, face: { w: 1.0, l: 1.0, nose: 1, jaw: 0.05, chin: 1, browA: 0.8, browT: 1.1, mouth: 1.06, smile: 1.4, tilt: 0.4 },
    pal: { 1: 0xe4b08a, 2: 0x5a3a28, 4: 0x4c5c7c, 7: 0xc09040, 8: 0x4a7a5a, 9: 0xe0d6c0, 10: 0x9a8a5c, 11: 0x484450 }, scale: 1.0,
  });
  add('town_m4', {
    parts: ['faceB', 'h_tied', 'shirt', 'slvS', 'hands', 'vest', 'sash', 'trousers', 'boots'],
    body: { ...BIG, sh: 1.06, ar: 1.18, wa: 0.96 }, face: { w: 0.95, l: 1.04, cheek: -2, nose: 3, noseL: 1, chin: 2, browA: -1.5, smile: 1, tilt: 1.6 },
    tan: 1,
    pal: { 1: 0xb98566, 2: 0x2c2624, 4: 0x35606c, 7: 0xc0503c, 8: 0x3f3a30, 9: 0xe6dcc4, 10: 0x9fa8a0, 11: 0x4a4a4c }, scale: 1.03,
  });
  add('town_old2', {
    parts: ['faceE', 'h_bald', 'b_long', 'shirt', 'slvL', 'hands', 'tunic', 'mantle', 'belt', 'trousers', 'shoes'],
    body: { ...SLIM, wa: 1.04, sh: 1.0 }, face: { w: 1.06, l: 0.98, noseW: 0.16, nose: 1, browT: 1.5, browA: -0.6, jaw: 0.05 },
    pal: { 1: 0xcf9c7c, 2: 0xa8a29a, 4: 0x5a4a48, 7: 0x6a5a3c, 8: 0x5a6a5c, 10: 0x8c7a54, 11: 0x443e38, 15: 0xa09a92 }, scale: 0.97,
  });
  add('town_old3', {
    parts: ['faceE', 'h_elder', 'b_stache', 'shirt', 'slvL', 'hands', 'tunic', 'mantle', 'belt', 'trousers', 'shoes'],
    body: { ...SLIM, wa: 0.98, sh: 0.93 }, face: { w: 0.94, l: 1.03, nose: 3, noseL: 1, browT: 1.1, browA: 1.2, chinW: -0.06, smile: 1.8 },
    pal: { 1: 0xe0b498, 2: 0xdcdad6, 4: 0x4a5472, 7: 0x8a6a34, 8: 0x5a7a96, 10: 0xb0a070, 11: 0x44424a, 15: 0xcac8c4 }, scale: 0.985,
  });
  add('hare_f', {
    parts: ['faceG', 'h_bun', 'ears', 'robe', 'hands', 'apronW', 'sash', 'shoes'],
    body: { ...WOMAN, wa: 0.92 }, face: { smile: 1.6, eye: 1.05, cheek: 2 },
    fit: { apronW: 0.975 },
    pal: { 1: 0xf2d2c2, 2: 0xe8e6f2, 3: 0x7c84b4, 4: 0x5a6396, 7: 0xd8a0b0, 8: 0xb85a70, 9: 0xe8e6ee, 10: 0xd2c48e, 15: 0xb8b4c4 }, scale: 0.94,
  });

  // ======== 子ども ========
  const CHILD = { sh: 0.80, ch: 0.88, wa: 0.98, hi: 0.94, ar: 0.86, le: 0.92, lg: 0.84, hd: 1.36, ha: 0.98, ft: 1.04, nk: 0.78, nl: 0.036 };
  const KID = { smile: 2.6, browA: -1, browT: 1.15 };
  const BOY = { w: 1.03, l: 1.02, browT: 1.45, jaw: 0.06, nose: 0.8, smile: 2.4, browA: -1, eye: 0.97 };
  add('child_boy', {
    parts: ['faceC', 'h_messy', 'shirt', 'slvS', 'hands', 'vest', 'trousers', 'shoes'],
    body: CHILD, face: BOY,
    pal: { 1: 0xf8c69e, 2: 0x7a5434, 4: 0x6a8a5a, 11: 0x5a4c3c, 8: 0x5a7a4a }, scale: 0.74,
  });
  add('child_girl', {
    parts: ['faceC', 'h_braids', 'shirt', 'slvS', 'hands', 'bodice', 'skirt', 'flower', 'shoes'],
    body: CHILD, face: KID, grow: { h_braids: 0.004 },
    pal: { 1: 0xfaccaa, 2: 0xb08048, 4: 0xb05a4a, 7: 0xf0d060, 11: 0xc88a5a, 8: 0x4a7a9a }, scale: 0.72,
  });
  add('child_hare', {
    parts: ['faceC', 'h_messy', 'ears', 'shirt', 'slvS', 'hands', 'vest', 'sash', 'trousers', 'shoes'],
    body: CHILD, face: BOY,
    pal: { 1: 0xf6d8ca, 2: 0xe6e4f0, 4: 0x6a74a8, 7: 0xd2c48e, 8: 0xb84a5e, 9: 0xf0eef6, 10: 0xd2c48e, 11: 0x565a80, 15: 0xb8b4c4 }, scale: 0.72,
  });
  add('child_hare2', {
    parts: ['faceC', 'h_bob', 'ears', 'shirt', 'slvS', 'hands', 'bodice', 'skirt', 'sash', 'shoes'],
    body: CHILD, face: KID,
    pal: { 1: 0xf6d8ca, 2: 0xf0eef8, 4: 0xb08aa8, 7: 0xe6b7c4, 8: 0xb84a5e, 9: 0xf0eef6, 10: 0xe2d29a, 11: 0x8a90bc, 15: 0xb8b4c4 }, scale: 0.69,
  });
})();
