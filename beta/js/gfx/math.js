'use strict';
// ASTRAVEIL フル3D: 数学(行列・ベクトル・四元数)とノイズ。
// 行列は列優先 Float32Array。すべての関数は第1引数 out に書き込み、割り当てをしない。
window.G = window.G || {};
G.gfx = G.gfx || {};
(() => {
  const m4 = {
    create: () => { const o = new Float32Array(16); o[0] = o[5] = o[10] = o[15] = 1; return o; },
    identity(o) { o.fill(0); o[0] = o[5] = o[10] = o[15] = 1; return o; },
    copy(o, a) { o.set(a); return o; },
    mul(o, a, b) {
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
        a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      for (let c = 0; c < 16; c += 4) {
        const x = b[c], y = b[c + 1], z = b[c + 2], w = b[c + 3];
        o[c] = a00 * x + a10 * y + a20 * z + a30 * w;
        o[c + 1] = a01 * x + a11 * y + a21 * z + a31 * w;
        o[c + 2] = a02 * x + a12 * y + a22 * z + a32 * w;
        o[c + 3] = a03 * x + a13 * y + a23 * z + a33 * w;
      }
      return o;
    },
    perspective(o, fovy, aspect, near, far) {
      const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
      o.fill(0); o[0] = f / aspect; o[5] = f; o[10] = (far + near) * nf; o[11] = -1; o[14] = 2 * far * near * nf;
      return o;
    },
    ortho(o, l, r, b, t, n, f) {
      o.fill(0);
      o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n);
      o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); o[15] = 1;
      return o;
    },
    lookAt(o, e, c, u) {
      let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2], l = 1 / (Math.hypot(zx, zy, zz) || 1);
      zx *= l; zy *= l; zz *= l;
      let xx = u[1] * zz - u[2] * zy, xy = u[2] * zx - u[0] * zz, xz = u[0] * zy - u[1] * zx;
      l = 1 / (Math.hypot(xx, xy, xz) || 1); xx *= l; xy *= l; xz *= l;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0; o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0;
      o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
      o[12] = -(xx * e[0] + xy * e[1] + xz * e[2]);
      o[13] = -(yx * e[0] + yy * e[1] + yz * e[2]);
      o[14] = -(zx * e[0] + zy * e[1] + zz * e[2]); o[15] = 1;
      return o;
    },
    invert(o, a) {
      const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7],
        a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
      const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10,
        b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12,
        b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30,
        b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
      let d = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
      if (!d) return null; d = 1 / d;
      o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d;
      o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
      o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d;
      o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
      o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d;
      o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
      o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d;
      o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
      return o;
    },
    // 位置+四元数+スケール(数値 or [x,y,z])
    compose(o, p, q, s) {
      const x = q[0], y = q[1], z = q[2], w = q[3], x2 = x + x, y2 = y + y, z2 = z + z;
      const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
      const sx = typeof s === 'number' ? s : (s ? s[0] : 1), sy = typeof s === 'number' ? s : (s ? s[1] : 1), sz = typeof s === 'number' ? s : (s ? s[2] : 1);
      o[0] = (1 - yy - zz) * sx; o[1] = (xy + wz) * sx; o[2] = (xz - wy) * sx; o[3] = 0;
      o[4] = (xy - wz) * sy; o[5] = (1 - xx - zz) * sy; o[6] = (yz + wx) * sy; o[7] = 0;
      o[8] = (xz + wy) * sz; o[9] = (yz - wx) * sz; o[10] = (1 - xx - yy) * sz; o[11] = 0;
      o[12] = p[0]; o[13] = p[1]; o[14] = p[2]; o[15] = 1;
      return o;
    },
    // Y軸回転+一様スケール+平行移動(樹や小物の配置に使う近道)
    placeY(o, x, y, z, yaw, s) {
      const c = Math.cos(yaw) * s, n = Math.sin(yaw) * s;
      o[0] = c; o[1] = 0; o[2] = -n; o[3] = 0; o[4] = 0; o[5] = s; o[6] = 0; o[7] = 0;
      o[8] = n; o[9] = 0; o[10] = c; o[11] = 0; o[12] = x; o[13] = y; o[14] = z; o[15] = 1;
      return o;
    },
    point(o, m, v) {
      const x = v[0], y = v[1], z = v[2];
      o[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
      o[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      o[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      return o;
    },
    dir(o, m, v) {
      const x = v[0], y = v[1], z = v[2];
      o[0] = m[0] * x + m[4] * y + m[8] * z; o[1] = m[1] * x + m[5] * y + m[9] * z; o[2] = m[2] * x + m[6] * y + m[10] * z;
      return o;
    },
  };
  const v3 = {
    create: (x = 0, y = 0, z = 0) => new Float32Array([x, y, z]),
    set(o, x, y, z) { o[0] = x; o[1] = y; o[2] = z; return o; },
    copy(o, a) { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; return o; },
    add(o, a, b) { o[0] = a[0] + b[0]; o[1] = a[1] + b[1]; o[2] = a[2] + b[2]; return o; },
    sub(o, a, b) { o[0] = a[0] - b[0]; o[1] = a[1] - b[1]; o[2] = a[2] - b[2]; return o; },
    scale(o, a, s) { o[0] = a[0] * s; o[1] = a[1] * s; o[2] = a[2] * s; return o; },
    mad(o, a, b, s) { o[0] = a[0] + b[0] * s; o[1] = a[1] + b[1] * s; o[2] = a[2] + b[2] * s; return o; },
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    len: a => Math.hypot(a[0], a[1], a[2]),
    cross(o, a, b) {
      const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
      o[0] = x; o[1] = y; o[2] = z; return o;
    },
    normalize(o, a) { const l = 1 / (Math.hypot(a[0], a[1], a[2]) || 1); o[0] = a[0] * l; o[1] = a[1] * l; o[2] = a[2] * l; return o; },
    lerp(o, a, b, t) { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; },
  };
  const quat = {
    create: () => new Float32Array([0, 0, 0, 1]),
    identity(o) { o[0] = o[1] = o[2] = 0; o[3] = 1; return o; },
    copy(o, a) { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; o[3] = a[3]; return o; },
    axis(o, x, y, z, a) { const s = Math.sin(a / 2); o[0] = x * s; o[1] = y * s; o[2] = z * s; o[3] = Math.cos(a / 2); return o; },
    // XYZ順のオイラー角
    euler(o, x, y, z) {
      const a = Math.sin(x / 2), d = Math.cos(x / 2), b = Math.sin(y / 2), e = Math.cos(y / 2), c = Math.sin(z / 2), f = Math.cos(z / 2);
      o[0] = a * e * f + d * b * c; o[1] = d * b * f - a * e * c; o[2] = d * e * c + a * b * f; o[3] = d * e * f - a * b * c; return o;
    },
    mul(o, a, b) {
      const ax = a[0], ay = a[1], az = a[2], aw = a[3], bx = b[0], by = b[1], bz = b[2], bw = b[3];
      o[0] = ax * bw + aw * bx + ay * bz - az * by; o[1] = ay * bw + aw * by + az * bx - ax * bz;
      o[2] = az * bw + aw * bz + ax * by - ay * bx; o[3] = aw * bw - ax * bx - ay * by - az * bz; return o;
    },
    slerp(o, a, b, t) {
      let bx = b[0], by = b[1], bz = b[2], bw = b[3];
      let c = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
      if (c < 0) { c = -c; bx = -bx; by = -by; bz = -bz; bw = -bw; }
      let s0 = 1 - t, s1 = t;
      if (c < 0.9995) { const w = Math.acos(c), s = Math.sin(w); s0 = Math.sin((1 - t) * w) / s; s1 = Math.sin(t * w) / s; }
      o[0] = s0 * a[0] + s1 * bx; o[1] = s0 * a[1] + s1 * by; o[2] = s0 * a[2] + s1 * bz; o[3] = s0 * a[3] + s1 * bw;
      const l = 1 / (Math.hypot(o[0], o[1], o[2], o[3]) || 1); o[0] *= l; o[1] *= l; o[2] *= l; o[3] *= l; return o;
    },
    rotate(o, q, v) {
      const x = q[0], y = q[1], z = q[2], w = q[3], vx = v[0], vy = v[1], vz = v[2];
      const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
      o[0] = vx + w * tx + y * tz - z * ty; o[1] = vy + w * ty + z * tx - x * tz; o[2] = vz + w * tz + x * ty - y * tx; return o;
    },
  };

  // ---- 決定的ノイズ(CPU側の地形と配置) ----
  const P = new Uint8Array(512), GX = new Float32Array(256), GY = new Float32Array(256), VAL = new Float32Array(256);
  {
    let s = 20260412; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const a = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    for (let i = 0; i < 512; i++) P[i] = a[i & 255];
    for (let i = 0; i < 256; i++) { const an = r() * Math.PI * 2; GX[i] = Math.cos(an); GY[i] = Math.sin(an); VAL[i] = r(); }
  }
  // 勾配ノイズ -1..1
  const perlin = (x, y) => {
    const xf = Math.floor(x), yf = Math.floor(y), X = xf & 255, Y = yf & 255;
    x -= xf; y -= yf;
    const u = x * x * x * (x * (x * 6 - 15) + 10), v = y * y * y * (y * (y * 6 - 15) + 10);
    const a = P[X] + Y, b = P[X + 1] + Y;
    const g0 = P[a], g1 = P[b], g2 = P[a + 1], g3 = P[b + 1];
    const n0 = GX[g0] * x + GY[g0] * y, n1 = GX[g1] * (x - 1) + GY[g1] * y;
    const n2 = GX[g2] * x + GY[g2] * (y - 1), n3 = GX[g3] * (x - 1) + GY[g3] * (y - 1);
    const p = n0 + (n1 - n0) * u, q = n2 + (n3 - n2) * u;
    return (p + (q - p) * v) * 1.5;
  };
  const fbm = (x, y, oct) => { let s = 0, a = 0.5, n = 0; for (let i = 0; i < oct; i++) { s += perlin(x, y) * a; n += a; a *= 0.5; const t = x * 1.62 + y * 1.18 + 7.3; y = y * 1.62 - x * 1.18 + 3.1; x = t; } return s / n; };
  // 稜線ノイズ 0..1(山脈)
  const ridged = (x, y, oct) => {
    let s = 0, a = 0.5, n = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let v = 1 - Math.abs(perlin(x, y)); v *= v; v *= w; w = Math.min(1, Math.max(0, v * 1.9));
      s += v * a; n += a; a *= 0.5;
      const t = x * 1.64 + y * 1.21 + 5.7; y = y * 1.64 - x * 1.21 + 9.2; x = t;
    }
    return s / n;
  };
  const hash2 = (x, y) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const rng = seed => { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  G.gfx.m4 = m4; G.gfx.v3 = v3; G.gfx.quat = quat;
  G.gfx.noise = { perlin, fbm, ridged, hash2, rng, smooth };
  const lin1 = v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  // '#rrggbb' → リニアRGB配列(倍率つき)
  G.gfx.lin = (hex, k = 1) => [lin1(parseInt(hex.slice(1, 3), 16) / 255) * k, lin1(parseInt(hex.slice(3, 5), 16) / 255) * k, lin1(parseInt(hex.slice(5, 7), 16) / 255) * k];
  G.gfx.lin1 = lin1;
})();
