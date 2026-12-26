'use strict';
// ASTRAVEIL フル3D: 置いてある灯りを1枚の絵に焼いて、夜の地面・壁・草・人をまとめて照らす。
// 動かない灯り(X.lamps のうち on を持たない物)は、近い4つの枠を使わず、いくつ置いても同じ軽さになる。
// 絵は近景マップと同じ範囲。rgb=光の色(平方根) a=灯りの高さ。読む式は shade.js の lampBaked。
(() => {
  const X = G.gfx;
  const W = X.world;
  let tex = null;
  let none = null;
  const layer = {
    name: 'lamplight',
    order: 95,
    init() {
      tex = null;
      none = X.texture(new Uint8Array(4), { w: 1, h: 1, format: 'rgba8' });
      X.shared.lampMap = none;
    },
    build() {
      if (tex) tex.dispose();
      tex = null;
      X.shared.lampMap = none;
      const L = X.lamps.filter(l => !l.on);
      if (!L.length) return;
      const nx = W.nx;
      const nz = W.nz;
      const R = W.R;
      const C = new Float32Array(nx * nz * 3);
      const H = new Float32Array(nx * nz * 2);
      const solid = (x, z) => W.tileAt(x, z) === 'w';
      for (const l of L) {
        l.baked = true;
        const rad = (l.rad || 7) * 1.12;
        const i0 = Math.max(0, Math.floor((l.x - rad - W.ox) / R));
        const i1 = Math.min(nx - 1, Math.ceil((l.x + rad - W.ox) / R));
        const j0 = Math.max(0, Math.floor((l.z - rad - W.oz) / R));
        const j1 = Math.min(nz - 1, Math.ceil((l.z + rad - W.oz) / R));
        const lift = Math.max(0.5, l.y - W.anyHeight(l.x, l.z));
        const inside = solid(l.x, l.z);
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const x = W.ox + i * R;
            const z = W.oz + j * R;
            const dx = x - l.x;
            const dz = z - l.z;
            const r2 = dx * dx + dz * dz;
            if (r2 >= rad * rad) continue;
            // 家の裏へは回り込まない
            if (!inside && (solid(l.x + dx * 0.4, l.z + dz * 0.4) || solid(l.x + dx * 0.75, l.z + dz * 0.75))) continue;
            let a = 1 - r2 / (rad * rad);
            a = (a * a) / (1 + (r2 + lift * lift * 0.35) * 0.2);
            const o = j * nx + i;
            C[o * 3] += l.r * a;
            C[o * 3 + 1] += l.g * a;
            C[o * 3 + 2] += l.b * a;
            const w = (l.r + l.g + l.b) * a;
            H[o * 2] += w * l.y;
            H[o * 2 + 1] += w;
          }
        }
      }
      const D = new Uint8Array(nx * nz * 4);
      for (let o = 0; o < nx * nz; o++) {
        for (let k = 0; k < 3; k++) D[o * 4 + k] = Math.min(255, Math.sqrt(C[o * 3 + k] / 6) * 255);
        const y = H[o * 2 + 1] > 1e-5 ? H[o * 2] / H[o * 2 + 1] : 2;
        D[o * 4 + 3] = Math.max(0, Math.min(255, ((y + 4) / 16) * 255));
      }
      tex = X.texture(D, { w: nx, h: nz, format: 'rgba8' });
      X.shared.lampMap = tex;
    },
  };
  X.layer(layer);
})();
