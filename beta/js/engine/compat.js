'use strict';
// 古い Safari(iOS 15)に無い物を補う。ほかのどのファイルよりも先に読む。
(() => {
  // 角の丸い四角(Safari 16 から)。半径は数か、[左上, 右上, 右下, 左下] の配列(1〜4個)
  const roundRect = function (x, y, w, h, radii) {
    let r = Array.isArray(radii) ? radii.map(v => (typeof v === 'object' && v ? v.x : +v) || 0) : [(typeof radii === 'object' && radii ? radii.x : +radii) || 0];
    if (r.length === 1) r = [r[0], r[0], r[0], r[0]];
    else if (r.length === 2) r = [r[0], r[1], r[0], r[1]];
    else if (r.length === 3) r = [r[0], r[1], r[2], r[1]];
    // 幅や高さが負なら、向きを直して描く
    if (w < 0) { x += w; w = -w; r = [r[1], r[0], r[3], r[2]]; }
    if (h < 0) { y += h; h = -h; r = [r[3], r[2], r[1], r[0]]; }
    // 隣り合う丸みが辺より長ければ、全部を同じ割合で縮める
    const k = Math.min(1, w / Math.max(1e-6, r[0] + r[1], r[3] + r[2]), h / Math.max(1e-6, r[0] + r[3], r[1] + r[2]));
    const [a, b, c, d] = r.map(v => Math.max(0, v) * k);
    this.moveTo(x + a, y);
    this.lineTo(x + w - b, y);
    this.arcTo(x + w, y, x + w, y + b, b);
    this.lineTo(x + w, y + h - c);
    this.arcTo(x + w, y + h, x + w - c, y + h, c);
    this.lineTo(x + d, y + h);
    this.arcTo(x, y + h, x, y + h - d, d);
    this.lineTo(x, y + a);
    this.arcTo(x, y, x + a, y, a);
    this.closePath();
    this.moveTo(x, y);
  };
  for (const n of ['CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D', 'Path2D']) {
    const C = window[n];
    if (C && C.prototype && !C.prototype.roundRect) C.prototype.roundRect = roundRect;
  }
})();
