'use strict';
// モデルの読み込み・骨の計算・GPU スキニング・配色・取り付け位置・遠くの簡略形。
// データは js/models/*.js (G.models[名前])。動きは anim.js、光の計算は G.gfx.chunks の lighting が受け持つ。
//
// 読み込みの流れ: need(['hound']) → <script> で1個ずつ取り寄せ → step(ms) が展開・簡略化・GPUへの転送を小分けに進める → ready
//   file:// でも動くよう fetch は使わない。step は scene が毎フレーム呼ぶ。
//   instance() はデータさえ読み込み済みなら、その場で展開して使える(確認ページ用)。
(function () {
  const G = (window.G = window.G || {}),
    gfx = (G.gfx = G.gfx || {});
  G.models = G.models || {};
  const SLOT_F = 896; // 1体ぶん 3584 バイト(256 の倍数なので区切って束ねられる)
  const BIND = 3; // Skin ブロックの番号
  const now = () => performance.now();

  // ---- 展開(raw deflate)。DecompressionStream の無い iOS でも同期で動くように自前 ----
  function b64(s) {
    const t = atob(s),
      a = new Uint8Array(t.length);
    for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i);
    return a;
  }
  const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258],
    LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0],
    DB = [
      1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193,
      12289, 16385, 24577,
    ],
    DE = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  // yield した所で休める。1回に約48KBずつ展開する
  function* inflateSteps(src, out) {
    let ip = 0,
      op = 0,
      bb = 0,
      bn = 0;
    const bits = n => {
      while (bn < n) {
        bb |= src[ip++] << bn;
        bn += 8;
      }
      const v = bb & ((1 << n) - 1);
      bb >>>= n;
      bn -= n;
      return v;
    };
    const tree = L => {
      let mx = 0;
      for (const l of L) if (l > mx) mx = l;
      const cnt = new Uint16Array(17),
        nx = new Uint16Array(17),
        tb = new Uint16Array(1 << mx);
      for (const l of L) cnt[l]++;
      cnt[0] = 0;
      for (let i = 1, c = 0; i <= 16; i++) {
        c = (c + cnt[i - 1]) << 1;
        nx[i] = c;
      }
      for (let s = 0; s < L.length; s++) {
        const l = L[s];
        if (!l) continue;
        let c = nx[l]++,
          r = 0;
        for (let i = 0; i < l; i++) {
          r = (r << 1) | (c & 1);
          c >>= 1;
        }
        for (let i = r; i < 1 << mx; i += 1 << l) tb[i] = (s << 4) | l;
      }
      return [tb, mx];
    };
    const sym = ([tb, mx]) => {
      while (bn < mx) {
        bb |= (src[ip++] || 0) << bn;
        bn += 8;
      }
      const e = tb[bb & ((1 << mx) - 1)],
        l = e & 15;
      bb >>>= l;
      bn -= l;
      return e >> 4;
    };
    let fixL, fixD;
    for (let last = 0; !last; ) {
      last = bits(1);
      const ty = bits(2);
      if (ty === 0) {
        bb = 0;
        bn = 0;
        const n = src[ip] | (src[ip + 1] << 8);
        ip += 4;
        out.set(src.subarray(ip, ip + n), op);
        ip += n;
        op += n;
        continue;
      }
      let lt, dt;
      if (ty === 1) {
        if (!fixL) {
          const a = [];
          for (let i = 0; i < 288; i++) a.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8);
          fixL = tree(a);
          fixD = tree(new Array(30).fill(5));
        }
        lt = fixL;
        dt = fixD;
      } else {
        const hl = bits(5) + 257,
          hd = bits(5) + 1,
          hc = bits(4) + 4,
          cl = new Array(19).fill(0),
          O = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
        for (let i = 0; i < hc; i++) cl[O[i]] = bits(3);
        const ct = tree(cl),
          L = [];
        while (L.length < hl + hd) {
          const s = sym(ct);
          if (s < 16) L.push(s);
          else {
            const v = s === 16 ? L[L.length - 1] : 0,
              n = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
            for (let i = 0; i < n; i++) L.push(v);
          }
        }
        lt = tree(L.slice(0, hl));
        dt = tree(L.slice(hl));
      }
      // 中の繰り返しは普通の関数にして、generator の遅さを避ける
      const run = stop => {
        while (op < stop) {
          const s = sym(lt);
          if (s < 256) out[op++] = s;
          else if (s === 256) return true;
          else {
            const n = LB[s - 257] + bits(LE[s - 257]),
              d = sym(dt),
              D = DB[d] + bits(DE[d]);
            for (let i = 0; i < n; i++, op++) out[op] = out[op - D];
          }
        }
        return false;
      };
      while (!run(op + 49152)) yield null;
    }
    return out;
  }
  function* unpackSteps(p, o) {
    // バイト位置ごとの差分を元の並びへ戻す
    const n = p.verts,
      m = p.count,
      src = b64(p.data);
    yield null;
    const f = new Uint8Array(n * 32 + m * 3);
    yield* inflateSteps(src, f);
    yield null;
    const v = new Uint8Array(n * 32);
    for (let b = 0; b < 32; b++) {
      let a = 0;
      for (let i = 0, q = b * n; i < n; i++, q++) {
        a = (a + f[q]) & 255;
        v[i * 32 + b] = a;
      }
      if (b === 15) yield null;
    }
    const I = n * 32,
      ix = n > 65535 ? new Uint32Array(m) : new Uint16Array(m);
    let hw = 0;
    for (let i = 0; i < m; i++) {
      const d = ((f[I + i] | (f[I + m + i] << 8) | (f[I + 2 * m + i] << 16)) << 8) >> 8;
      ix[i] = hw - d;
      if (d === 0) hw++;
    }
    o.vbuf = v;
    o.ibuf = ix;
  }

  // ---- 遠くの簡略形 ----
  // 近い頂点を格子でまとめる。位置と骨の重みは格子ごとに1つ(同じ位置の頂点は必ず同じ所へ動くので、割れ目ができない)、
  // 法線・色・UV は向きと素材ごとに分けて残す。左右の手足は混ぜない(足を開いたときに膜が張らないように)。
  function simplify(p, cell, side) {
    const nv = p.vbuf.length / 32,
      B = p.vbuf,
      S = new Int16Array(B.buffer, B.byteOffset, nv * 16),
      U = new Uint16Array(B.buffer, B.byteOffset, nv * 16),
      N8 = new Int8Array(B.buffer, B.byteOffset, nv * 32),
      q = 32767 / p.scale / 1,
      cs = cell * q,
      pos = new Map(),
      att = new Map(),
      vp = new Int32Array(nv),
      va = new Int32Array(nv),
      sum = [],
      rep = [],
      aRep = [],
      aPos = [];
    for (let i = 0; i < nv; i++) {
      const h = i * 16,
        x = S[h],
        y = S[h + 1],
        z = S[h + 2],
        b = i * 32,
        kx = Math.floor((x + 32768) / cs),
        ky = Math.floor((y + 32768) / cs),
        kz = Math.floor((z + 32768) / cs),
        k = ((kx * 2048 + ky) * 2048 + kz) * 3 + side[B[b + 24]];
      let c = pos.get(k);
      if (c === undefined) {
        c = rep.length;
        pos.set(k, c);
        rep.push(i);
        sum.push(0, 0, 0, 0);
      }
      vp[i] = c;
      sum[c * 4] += x;
      sum[c * 4 + 1] += y;
      sum[c * 4 + 2] += z;
      sum[c * 4 + 3]++;
      const oct = (N8[b + 8] > 0 ? 1 : 0) | (N8[b + 9] > 0 ? 2 : 0) | (N8[b + 10] > 0 ? 4 : 0),
        ka = ((c * 8 + oct) * 16 + (B[b + 15] & 15)) * 1024 + (U[h + 10] >> 11) * 32 + (U[h + 11] >> 11);
      let a = att.get(ka);
      if (a === undefined) {
        a = aRep.length;
        att.set(ka, a);
        aRep.push(i);
        aPos.push(c);
      }
      va[i] = a;
    }
    const seen = new Set(),
      out = [],
      I = p.ibuf,
      M = rep.length + 1;
    for (let i = 0; i < I.length; i += 3) {
      const a = vp[I[i]],
        b = vp[I[i + 1]],
        c = vp[I[i + 2]];
      if (a === b || b === c || a === c) continue;
      const k = a < b && a < c ? (a * M + b) * M + c : b < c ? (b * M + c) * M + a : (c * M + a) * M + b;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(va[I[i]], va[I[i + 1]], va[I[i + 2]]);
    }
    const n = aRep.length,
      V = new Uint8Array(n * 32),
      W = new Int16Array(V.buffer);
    for (let i = 0; i < n; i++) {
      const s0 = aRep[i] * 32,
        c = aPos[i],
        s1 = rep[c] * 32,
        d = i * 32;
      for (let k = 0; k < 24; k++) V[d + k] = B[s0 + k];
      for (let k = 24; k < 32; k++) V[d + k] = B[s1 + k];
      for (let k = 0; k < 3; k++) W[i * 16 + k] = Math.round(sum[c * 4 + k] / sum[c * 4 + 3]);
    }
    return { vbuf: V, ibuf: n > 65535 ? new Uint32Array(out) : new Uint16Array(out), count: out.length, bound: p.bound };
  }
  const avgEdge = p => {
    const S = new Int16Array(p.vbuf.buffer, p.vbuf.byteOffset, p.vbuf.length / 2),
      n = p.ibuf.length / 3,
      st = Math.max(1, Math.floor(n / 700));
    let s = 0,
      k = 0;
    for (let i = 0; i < n; i += st) {
      const a = p.ibuf[i * 3] * 16,
        b = p.ibuf[i * 3 + 1] * 16;
      s += Math.hypot(S[a] - S[b], S[a + 1] - S[b + 1], S[a + 2] - S[b + 2]);
      k++;
    }
    return ((s / k) * p.scale) / 32767;
  };

  // ---- モデル(形は全員で共有) ----
  const cache = {},
    lin = v => Math.pow(v / 255, 2.2),
    hexLin = (h, o, i) => {
      if (typeof h === 'string') h = parseInt(h.replace('#', ''), 16);
      o[i] = lin((h >> 16) & 255);
      o[i + 1] = lin((h >> 8) & 255);
      o[i + 2] = lin(h & 255);
    };
  // 顔のある人(肌が1番の色で、目とまぶたの骨を持つ体)。肌と瞳の光・表情は、面の形ではなく骨の位置を頼りに置く
  function faceOf(M) {
    const { eyeL: l, eyeR: r, lidL, head: h } = M.id;
    if (M.slots.skin !== 1 || M.slots.eyes !== 8 || l === undefined || r === undefined || lidL === undefined || h === undefined) return null;
    const R = M.rest;
    return {
      head: h,
      at: [(R[l * 3] + R[r * 3]) / 2, R[l * 3 + 1], R[l * 3 + 2]], // 両目の真ん中
      half: (R[l * 3] - R[r * 3]) / 2, // 目の間の半分(m)。これを 31.5 とみなした目盛り(新しい顔の約1mm)で、口や耳の場所を決める
      iris: M.meta.irisR || 0, // 瞳の半径(その目盛り)。0 なら頂点から測る
    };
  }
  // 瞳の半径を、つやのいちばん強い頂点(8番の色)から測る
  function measureIris(M) {
    const F = M.face;
    if (!F || F.iris || !M.parts.length) return;
    let m = 0;
    for (const p of M.parts) {
      const B = p.vbuf;
      if (!B) continue;
      const S = new Int16Array(B.buffer, B.byteOffset, B.length >> 1);
      const k = p.scale / 32767;
      for (let i = 0; i < B.length; i += 32) {
        if (B[i + 15] !== 8 || B[i + 16] < 229 || B[i + 17] > 25) continue;
        const h = i >> 1;
        m = Math.max(m, Math.hypot(Math.abs(S[h] * k + p.center[0] - F.at[0]) - F.half, S[h + 1] * k + p.center[1] - F.at[1]));
      }
    }
    F.iris = m ? clamp1((m / F.half) * 31.5, 4, 13) : 6;
  }
  const clamp1 = (v, a, b) => (v < a ? a : v > b ? b : v);
  // 骨・配色などの見出しだけを作る(軽い)。形は cpuSteps で展開する
  function head(name) {
    if (cache[name]) return cache[name];
    const src = G.models[name];
    if (!src) return null;
    const nb = src.bones.length,
      M = {
        name,
        src,
        nb,
        height: src.height || 1,
        bones: src.bones,
        id: {},
        parent: new Int16Array(nb),
        rest: new Float32Array(nb * 3),
        off: new Float32Array(nb * 3),
        sockets: src.sockets || {},
        meta: src.meta || {},
        slots: src.slots || {},
        pal: new Float32Array(64).fill(1),
        parts: [],
        lods: 1,
        tex: null,
        tris: 0,
        cpu: false, // 展開済み
        up: false, // GPU にある
      };
    src.bones.forEach((b, i) => {
      M.id[b.name] = i;
      M.parent[i] = b.parent;
      for (let k = 0; k < 3; k++) {
        M.rest[i * 3 + k] = b.pos[k];
        M.off[i * 3 + k] = b.pos[k] - (b.parent >= 0 ? src.bones[b.parent].pos[k] : 0);
      }
    });
    (src.palette || []).forEach((h, i) => hexLin(h, M.pal, i * 4));
    M.face = faceOf(M);
    for (const p of src.parts) {
      M.parts.push({
        name: p.name,
        src: p,
        count: p.count,
        center: p.center,
        scale: p.scale,
        vbuf: null,
        ibuf: null,
        vao: null,
        bound: new Float32Array([p.center[0], p.center[1], p.center[2], p.scale]),
        lods: [null, null], // [中, 遠]。null なら1段近い形を使う
      });
      M.tris += p.count / 3;
    }
    return (cache[name] = M);
  }
  // 展開と簡略化。どこで止めてもよい
  function* cpuSteps(M) {
    const extra = M.src.lods || [],
      side = new Uint8Array(256);
    M.bones.forEach((b, i) => {
      side[i] = /L\d*$/.test(b.name) ? 1 : /R\d*$/.test(b.name) ? 2 : 0;
    });
    for (const p of M.parts) {
      if (!p.vbuf) yield* unpackSteps(p.src, p);
      yield null;
      for (let l = 0; l < 2; l++) {
        // 焼いた簡略形があればそれを、無ければその場で作る
        const e = extra[l] && extra[l].find(q => q.name === p.name);
        if (e) {
          const o = { count: e.count, vao: null, bound: new Float32Array([e.center[0], e.center[1], e.center[2], e.scale]) };
          yield* unpackSteps(e, o);
          p.lods[l] = o;
        } else if (p.count > 3000 && !(extra[l] && extra[l].length)) {
          const o = simplify(p, avgEdge(p) * (l ? 2.9 : 1.55), side);
          if (o.count < p.count * 0.8) p.lods[l] = o;
        }
        yield null;
      }
    }
    M.lodTris = [0, 1, 2].map(l => M.parts.reduce((n, p) => n + lodOf(p, l).count / 3, 0));
    M.cpu = true;
  }
  const lodOf = (p, l) => (l > 1 && p.lods[1]) || (l > 0 && (p.lods[0] || p.lods[1])) || p;
  const uploadPart = p => {
    const gl = gfx.gl;
    p.vao = gl.createVertexArray();
    gl.bindVertexArray(p.vao);
    p.vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, p.vb);
    gl.bufferData(gl.ARRAY_BUFFER, p.vbuf, gl.STATIC_DRAW);
    const A = (l, n, t, nz, o) => {
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, t, nz, 32, o);
    };
    A(0, 3, gl.SHORT, true, 0);
    A(1, 4, gl.BYTE, true, 8);
    A(2, 4, gl.UNSIGNED_BYTE, true, 12);
    A(3, 4, gl.UNSIGNED_BYTE, true, 16);
    A(4, 2, gl.UNSIGNED_SHORT, true, 20);
    gl.enableVertexAttribArray(5);
    gl.vertexAttribIPointer(5, 4, gl.UNSIGNED_BYTE, 32, 24);
    A(6, 4, gl.UNSIGNED_BYTE, true, 28);
    p.ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, p.ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.ibuf, gl.STATIC_DRAW);
    p.itype = p.ibuf instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    gl.bindVertexArray(null);
    if (gfx.resetState) gfx.resetState();
  };
  const dropPart = p => {
    const gl = gfx.gl;
    if (gl && p.vao) {
      gl.deleteVertexArray(p.vao);
      gl.deleteBuffer(p.vb);
      gl.deleteBuffer(p.ib);
    }
    p.vao = null;
  };
  // 画像の解読を先に始めておく。解読が済むまで転送を待つので、描画が止まらない
  const image = (M, k) => {
    let im = M['img_' + k];
    if (im) return im;
    im = M['img_' + k] = new Image();
    im.ok = false;
    im.onload = () => {
      if (!im.decode) im.ok = true;
      else
        im.decode().then(
          () => (im.ok = true),
          () => (im.ok = true)
        );
    };
    im.onerror = () => (im.bad = true);
    im.src = 'data:image/jpeg;base64,' + M.src.tex[k];
    return im;
  };
  // 電話では、主人公のほかの凹凸の絵を半分の大きさで持つ(1枚で 4MB まで減る)
  let small = null;
  const halve = im => {
    const w = im.naturalWidth >> 1,
      h = im.naturalHeight >> 1;
    if (!small) small = document.createElement('canvas');
    small.width = w;
    small.height = h;
    const c = small.getContext('2d', { alpha: false });
    if (!c) return im;
    c.drawImage(im, 0, 0, w, h);
    return small;
  };
  const coarse = (name, im) => gfx.phone && im.naturalWidth > 256 && !/^hero/.test(name);
  const uploadTex = im => {
    const gl = gfx.gl,
      h = gl.createTexture(),
      w = im.naturalWidth || im.width,
      hg = im.naturalHeight || im.height;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, h);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const ax = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ax) gl.texParameterf(gl.TEXTURE_2D, ax.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    const bytes = (w * hg * 16) / 3;
    if (gfx.memory) gfx.memory.add(bytes);
    return { h, target: gl.TEXTURE_2D, bytes };
  };
  // GPU へ送る。'wait'=解読待ち, 'frame'=このコマはここまで
  function* gpuSteps(M) {
    if (M.src.tex) {
      image(M, 'tint');
      image(M, 'normal');
    }
    while (!gfx.gl || gfx.lost) yield 'wait';
    for (const p of M.parts)
      for (const q of [p, ...p.lods])
        if (q && !q.vao) {
          uploadPart(q);
          yield null;
        }
    if (M.src.tex && !M.tex) {
      const T = {};
      for (const k of ['tint', 'normal']) {
        const im = image(M, k);
        while (!im.ok) {
          if (im.bad) throw new Error('models: ' + M.name + ' の画像を解読できない');
          yield 'wait';
        }
        T[k] = uploadTex(k === 'normal' && coarse(M.name, im) ? halve(im) : im);
        M['img_' + k] = null; // 解読した絵(1枚 4MB まで)は、送ったら手放す
        yield 'frame';
      }
      M.tex = T;
    }
    M.up = true;
  }
  // その場で展開して使えるようにする(確認ページ・急ぎの時)。画像は解読が済み次第
  function model(name) {
    const M = head(name);
    if (M && !M.cpu) for (const _ of cpuSteps(M)) void _;
    return M;
  }

  // ---- 取り寄せ ----
  const tag = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src || '' : '',
    ver = (/\?.*$/.exec(tag) || [''])[0],
    base = tag ? tag.replace(/[^/]*$/, '') + '../models/' : 'js/models/';
  const jobs = [], // 準備中。前から順に進める
    book = {}; // 名前 → {name, state:'load'|'prep'|'ready'|'fail', tries, promise}
  const settle = (e, ok) => {
    e.state = ok ? 'ready' : 'fail';
    const r = e.done;
    e.done = null;
    if (r) r(ok);
  };
  const fail = (e, why) => {
    // ファイルが無いだけ(まだ作られていないモデル)は注意にとどめる
    console[typeof why === 'string' ? 'warn' : 'error']('models: ' + e.name + ' を使えない(2D の絵で代用)', why);
    settle(e, false);
  };
  const prep = (e, front) => {
    e.state = 'prep';
    const M = head(e.name);
    if (!M) return fail(e, 'データが無い');
    const gen = (function* () {
      if (!M.cpu) yield* cpuSteps(M);
      yield* gpuSteps(M);
    })();
    const j = { e, M, gen };
    if (front) jobs.unshift(j);
    else jobs.push(j);
  };
  const coming = new Map(); // 名前 → 届いた時に呼ぶ関数の列。同じファイルを二重に取り寄せない
  const fetchFile = (name, done) => {
    const L = coming.get(name);
    if (L) return L.push(done);
    coming.set(name, [done]);
    const s = document.createElement('script');
    const end = ok => {
      const q = coming.get(name) || [];
      coming.delete(name);
      if (!ok && s.remove) s.remove();
      for (const f of q) f(ok);
    };
    s.async = true;
    s.src = base + name + '.js' + ver;
    s.onload = () => end(true);
    s.onerror = () => end(false);
    (document.head || document.body).appendChild(s);
  };
  const again = e => {
    if (e.state !== 'fail' || !e.away || book[e.name] !== e) return;
    clearTimeout(e.timer);
    load(e, true);
  };
  // 電波が戻ったら、間を待たずに頼み直す
  if (window.addEventListener)
    window.addEventListener('online', () => {
      for (const n in book) again(book[n]);
    });
  const load = (e, front) => {
    if (G.models[e.name]) return prep(e, front);
    e.state = 'load';
    e.tries++;
    fetchFile(e.name, ok => {
      if (ok) {
        e.away = 0;
        prep(e, front);
      } else if (e.tries < 3) setTimeout(() => load(e, front), 900 * e.tries);
      else {
        // 電波が切れている。待たせている人には先に返事をして、間をのばしながら裏で頼み続ける
        if (!e.away) fail(e, '読み込めない');
        e.state = 'fail';
        e.away = Math.min(60, e.away ? e.away * 2 : 5);
        e.timer = setTimeout(() => again(e), e.away * 1000);
      }
    });
  };

  // ---- シェーダ ----
  // #version・精度・出力変数 outColor は program() が前に付ける。uViewProj / uShadowVP / uCamPos は frame チャンクの値
  // uFx: [0] 色を塗りつぶす(rgb,強さ) [1] x=残す割合 y=カメラ近くの透かし(1) と主人公を隠す時の透かし(2) z=暗がりでの持ち上げ
  //      [2] 地の色への色かけ [3] 縁の光(rgb, 全体に足す割合)
  //      顔のある人だけ: [4] 頭の骨の番号, ほほえみ, 眉の上がり, 口の形(+横に引く -すぼめる)
  //      [5] 両目の真ん中(基準の姿勢, m)と目の間の半分。0 なら顔なし [6] 話し相手に添える光の色, 瞳の半径 [7] その光の場所と届く距離(m)
  const VS_COMMON = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aNrm;
layout(location=2) in vec4 aCol;
layout(location=3) in vec4 aMat;
layout(location=4) in vec2 aUv;
layout(location=5) in uvec4 aJoint;
layout(location=6) in vec4 aWeight;
layout(std140) uniform Skin { vec4 uBones[192]; vec4 uPal[16]; vec4 uFx[8]; };
uniform vec4 uBound;
vec4 mX, mY, mZ; // 骨を混ぜた3x4の行列(行ごと)
void skinM(){
  mX = mY = mZ = vec4(0.);
  for(int i=0;i<4;i++){
    int j = int(aJoint[i])*3;
    float w = aWeight[i];
    mX += uBones[j]*w; mY += uBones[j+1]*w; mZ += uBones[j+2]*w;
  }
}
vec3 atM(vec3 p){ vec4 v = vec4(p,1.); return vec3(dot(mX,v),dot(mY,v),dot(mZ,v)); }
vec3 dirM(vec3 n){ return vec3(dot(mX.xyz,n),dot(mY.xyz,n),dot(mZ.xyz,n)); }`;
  // いちばん強く当たっている光の向き(瞳の光の点に使う)
  const LIGHT_FROM = `
vec3 lightFrom(vec3 P, vec3 F){ // F: 顔の正面
  vec3 o = uKeyDir.xyz*min(1.,dot(uKeyCol.rgb,vec3(.33)))*smoothstep(-.3,.4,dot(uKeyDir.xyz,F)) + vec3(0.,.35,0.)+F*.25;
  if(uFx[7].w>0.) o += normalize(uFx[7].xyz-P)*.8;
  return normalize(o);
}`;
  const VS = `
#include <frame>
${VS_COMMON}
${LIGHT_FROM}
out vec4 vF; // 肌: x 耳の薄さ y 眉のある帯 / 目: xy 瞳の真ん中からのずれ z 光と反対の側 w 目の高さ(頭の向きで) 単位は head.js の目盛り(約1mm)
out vec2 vG; // 目: 光の点の場所
// 表情: 口の端・ほお・下まぶた・眉を、目からの位置だけを頼りに少し動かす
vec3 express(vec3 p, float k){
  vec4 e = uFx[4]; vec3 q = (p-uFx[5].xyz)*k; float a = abs(q.x), f = smoothstep(-34.,-4.,q.z); if(f<=0.) return p;
  float c = exp(-((a-21.)*(a-21.)+(q.y+63.)*(q.y+63.))/150.), b = exp(-(a-42.)*(a-42.)/300.-(q.y+32.)*(q.y+32.)/220.),
    u = exp(-(a-31.5)*(a-31.5)/230.-(q.y+9.)*(q.y+9.)/20.), w = exp(-(a-31.)*(a-31.)/620.-(q.y-22.)*(q.y-22.)/90.), l = exp(-a*a/420.-(q.y+63.)*(q.y+63.)/150.);
  vec3 d = vec3(1.0*c*e.y+(e.w>0.?1.4:2.0)*c*e.w, (2.6*c+1.6*b+.9*u)*e.y+2.4*w*e.z, 1.1*b*e.y-.5*c*e.y+1.3*l*max(-e.w,0.)); // 笑みは小さく。口の端を頬まで引かない
  d.x *= q.x<0.?-1.:1.; return p+d*f/k;
}
out vec3 vPos; out vec3 vNrm; out vec2 vUv; out vec4 vTint; out vec4 vMat; out float vAo; out float vTr; out vec4 vHair; // vHair: 髪の帯の流れの向き(w=1 が帯。tools/kit/strips.js)
uniform float uLift; // 遠い形では、崩れたまぶたの肌が瞳をふさぐので、瞳だけ少し手前に描く(m)
uniform float uTexOn; // 1=色と凹凸の絵を持つ体 0=頂点の色だけの体
void main(){
  skinM();
  vec3 p = aPos*uBound.w+uBound.xyz;
  int s = int(aCol.a*255.+.5); bool strip = s>15; s &= 15;
  bool ball = !strip&&uFx[5].w>0.&&aMat.x>.7&&aMat.y<.1&&s!=1; float mm = 31.5/max(uFx[5].w,1e-4);
  if(ball) p.z -= min(uFx[1].w*1.6,1.)*5.5/mm; // 閉じたまぶたから、目の玉のふくらみが突き出ないように引っ込める
  if(uFx[5].w>0.&&!ball&&dot(abs(uFx[4].yzw),vec3(1.))>.004) p = express(p,mm);
  vPos = atM(p);
  vNrm = dirM(aNrm.xyz);
  vHair = strip ? vec4(dirM(aCol.rgb*2.-1.),1.) : vec4(0.);
  vTr = strip?0.:s==1?.35:s==7?.25:s==2?.15:0.; // 光の透け方。1:肌 7:布 2:髪
  vF = vec4(0.); vG = vec2(0.);
  if(ball){ // 目: 目の玉の骨から見た位置と、光の向き
    vTr = 3.; vec3 c = uFx[5].xyz; c.x += p.x>c.x?uFx[5].w:-uFx[5].w; vec3 q = (p-c)*mm, X = normalize(vec3(mX.x,mY.x,mZ.x)), Y = normalize(vec3(mX.y,mY.y,mZ.y)), Z = normalize(vec3(mX.z,mY.z,mZ.z));
    vec3 L = lightFrom(vPos,Z), H = normalize(L+normalize(uCamPos-vPos)); float R = uFx[6].w; vec2 g = vec2(dot(H,X),dot(H,Y))*R*1.1; g.y = max(g.y,R*.16); vG = g*min(1.,R*.46/max(length(g),1e-3));
    int h = int(uFx[4].x)*3; vec3 up = normalize(vec3(uBones[h].y,uBones[h+1].y,uBones[h+2].y)); 
    vF = vec4(q.xy, -(q.x*dot(L,X)+q.y*dot(L,Y))/R, dot(vPos-atM(c),up)*mm/length(vec3(mX.y,mY.y,mZ.y)));
  } else if(s==1&&uFx[5].w>0.){ vTr = 2.; vec3 q = (p-uFx[5].xyz)*mm; vF.x = smoothstep(70.,80.,abs(q.x))*smoothstep(-44.,-30.,q.y)*smoothstep(32.,20.,q.y); vF.y = smoothstep(8.,13.,q.y)*smoothstep(44.,38.,q.y)*smoothstep(-34.,-28.,q.z); vF.z = smoothstep(-3.,1.,q.y)*smoothstep(15.,10.,q.y)*smoothstep(-34.,-28.,q.z)*smoothstep(10.,14.,abs(q.x)); }
  vec3 t = aCol.rgb*aCol.rgb*2.;
  vTint = vec4(s==0?vec3(1.):uPal[s].rgb, 1.);
  if(uTexOn<.5&&!strip) vTint.rgb *= t;
  vMat = aMat; vAo = aNrm.w; vUv = aUv;
  gl_Position = uViewProj*vec4(vPos,1.);
  if(uLift>0.&&aMat.x>.9&&aMat.y<.1){ vec4 q = uViewProj*vec4(vPos+normalize(uCamPos-vPos)*uLift,1.); gl_Position.z = q.z/q.w*gl_Position.w; }
}`;
  // ---- 生きた肌と目 ----
  const FLESH = `
vec3 pale(vec3 c, float k){ return mix(c,vec3(luma(c)),k); }
vec3 calm(vec3 c){ return pale(c,.30+.38*(1.-min(c.r,min(c.g,c.b))/max(max(c.r,max(c.g,c.b)),1e-3))); } // 色の濃い光ほど白へ寄せる
// 白飛び止め: 日なたの肌や白い布は、日の強さ3倍×地の色0.6 で階調の肩の先(1.5以上)まで出て、赤と緑が続けて頭打ちになり黄色から白へ変わる。
// 露出こみでいちばん明るい色が .6 を越えた分を、色合いを保ったまま対数で畳む(強いほど少しだけ金色がかった白へ)。明暗の差は残る
vec3 tame(vec3 c){ float m = max(c.r,max(c.g,c.b))*max(uMisc.z,.5); if(m<.6) return c; float k = (.6+.25*log(1.+(m-.6)*4.))/m; return mix(c,max(c.r,max(c.g,c.b))*vec3(1.,.88,.62),(1.-k)*.3)*k; }
// 会話の相手の顔へ、斜め前からそっと添える光。胸より下へは届かない
vec3 talkLamp(vec3 P, out vec3 D){
  vec3 d = uFx[7].xyz-P; float R = uFx[7].w, r2 = dot(d,d); D = d*inversesqrt(r2+1e-4); if(R<=0.) return vec3(0.);
  float a = sat(1.-r2/(R*R)); return uFx[6].rgb*a*a;
}
// 肌: 光は皮の下で広がる。赤ほど遠くまで回るので、陰の境目が赤くにじむ
vec3 wrapRed(vec3 N, vec3 S, vec3 L){ vec3 w = vec3(.52,.30,.22), n = vec3(dot(S,L),dot(S,L)*.6+dot(N,L)*.4,dot(N,L)); n = sat3((n+w)/(1.+w)); return n*sqrt(n); }
vec3 skin(Surface s, vec3 P, vec3 V, vec3 G, float sh, float ear){
  vec3 N = s.normal, L = uKeyDir.xyz, S = normalize(N+G), D;
  vec3 K = calm(uKeyCol.rgb)*.50, T = talkLamp(P,D); // 目は色つきの光に慣れる。肌の色が日や月の色に負けないよう、光の色を弱める
  vec3 key = K*wrapRed(N,S,L)*mix(vec3(sh),vec3(sqrt(sh)),vec3(.6,.12,0.));
  vec3 A = calm(ambient(S))*vec3(1.34,1.14,.99)+calm(uKeyCol.rgb)*uAmbDn.w*sat(.55-S.y*.6)*(.35+.65*sh)*.8;
  vec3 ao = pow(vec3(max(s.ao,.02)),vec3(.62,.86,.96)); // くぼみは赤く沈む
  vec3 lamp = pale(lampLight(P,S,.5)+lampBaked(P,S,.55),.3)*.75;
  float day = luma(key+lamp)*max(uMisc.z,.5); vec3 tk = T*wrapRed(N,S,D)/(1.+2.2*day);
  vec3 c = s.albedo*(key*mix(vec3(1.),ao,.4)+A*ao+lamp*ao+tk*mix(vec3(1.),ao,.6));
  c += s.albedo*vec3(1.,.34,.20)*K*sh*ear*.8*sat(dot(V,-L)*.7+.3)*sat(.5-dot(N,L)); // 日に透ける耳
  // つや: 広く静かな光と、少しだけ締まった光。濡れた所(つや .5 以上)は強く
  float wet = smoothstep(.45,.7,s.gloss), nh = sat(dot(N,normalize(L+V))), nt = sat(dot(N,normalize(D+V))), nv = max(abs(dot(normalize(N*.25+G*.75),V)),.22); // 縁の光は細かい凹凸で決めない。面の端の1画素だけ光るのも止める(まぶたや小鼻に白い点が出る)
  c += K*sh*sat(dot(N,L)*1.6)*(pow(nh,8.)*.060+pow(nh,30.)*(.15+.35*wet))*s.ao + tk*(pow(nt,8.)*.050+pow(nt,30.)*(.15+.35*wet))*s.ao;
  float fr = pow(1.-nv,4.); c += pale(ambient(normalize(N+vec3(0.,.4,0.))),.35)*fr*.16*s.ao*sat(N.y*.5+.7);
  c += K*sh*fr*.22*sat(dot(-V,L)*.6+.45)*mix(vec3(1.),s.albedo*2.,.6); // 逆光の縁
  return c+s.emissive;
}
// 目: 上まぶたの影、瞳のふちの暗い輪、奥行き、光の来る方へ動くひとつの光の点、下のうるみ。夜に光って見えないよう、まわりの明るさに合わせる
vec3 eyeball(Surface s, vec3 P, vec3 V, vec3 G, float sh, vec4 e, vec2 g, bool iris, float far){
  float R = uFx[6].w, r = length(e.xy), lid = smoothstep(-2.5,6.,e.w); vec3 D, T = talkLamp(P,D), K = calm(uKeyCol.rgb)*.46, a = s.albedo;
  if(iris){
    float q = r/R; a = (pale(a,.10)+.012)*(1.-.40*smoothstep(.78,1.,q))*mix(1.,.60,lid*.8); // 影の中でも、瞳の色が黒くつぶれないように
    a *= .84+(.95*max(e.z,0.)+.55*smoothstep(.25,-.75,e.w/R))*smoothstep(.34,.60,q)*smoothstep(1.02,.80,q); // 光は瞳を通って、反対の側と底を明るくする
  } else {
    a = min(a,vec3(1.))*vec3(1.02,.99,.97)*mix(vec3(1.),vec3(.60,.53,.54),lid*.75)*(1.-.22*exp(-max(r-R,0.)*1.1));
    a *= mix(vec3(1.),vec3(.90,.74,.71),smoothstep(R+3.,R+9.,abs(e.x))*.6); // 目じり・目がしらの赤み。黒いくさびに見えるほど暗くしない
  }
  a *= mix(1.,iris?.90:1.12,far)*(1.-.80*far*smoothstep(1.2,4.2,e.w)); // 小さく写る時は、上まぶたのきわを太く暗く
  float ao = mix(1.,s.ao,.55);
  vec3 B = K*sh*sat((dot(G,uKeyDir.xyz)+.5)/1.5)+calm(ambient(G))*.85+pale(lampLight(P,G,.5)+lampBaked(P,G,.55),.3)*.6; B += T*sat((dot(G,D)+.5)/1.5)/(1.+2.2*luma(K)*sh);
  vec3 c = a*B*ao;
  float ex = max(uMisc.z,.5), lm = sat(luma(B)*ex*1.25);
  vec2 d = (e.xy-g)*vec2(1.,1.12); float dot1 = smoothstep(R*.27,R*.10,length(d));
  c += mix(vec3(1.),pale(B,.4)/max(luma(B),1e-3),.5)*(dot1*.80*lm+(iris?.05:.13)*smoothstep(-2.5,-5.5,e.w)*lm)/ex*mix(1.,ao,.5);
  return c+s.emissive;
}`;
  const FS = `
#include <frame>
#include <lighting>
#include <dissolve>
#include <output>
layout(std140) uniform Skin { vec4 uBones[192]; vec4 uPal[16]; vec4 uFx[8]; };
in vec3 vPos; in vec3 vNrm; in vec2 vUv; in vec4 vTint; in vec4 vMat; in float vAo; in float vTr; in vec4 vF; in vec2 vG; in vec4 vHair;
uniform sampler2D uTint; uniform sampler2D uNormal; uniform float uAtc, uTexOn;
float grain(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); } // 確認ページの共通部品には ign が無い
${FLESH}
// 髪の帯。g=毛の高さ(0は毛の無い所) id=毛ごとの個性 side=毛の丸みの傾き
float lobe(vec3 T, vec3 H, float e){ float d = dot(T,H); return pow(max(0.,1.-d*d),e); } // 流れと直角にのびるつや
vec3 hairShade(Surface s, vec3 V, float g, float id, float side, float dip){
  vec3 T = normalize(vHair.xyz), G0 = s.normal, S = normalize(cross(T,G0)); float in0 = smoothstep(-.25,.15,dot(G0,V)); // 裏から見える帯は暗く
  s.normal = normalize(G0+S*side*.75);
  s.albedo = mix(vec3(luma(s.albedo)),s.albedo,.86)*4.*vMat.y*vMat.y*mix(.86,1.08,g)*mix(.60,1.04,smoothstep(.60,.96,dip))*mix(.45,1.,in0); // 毛のすき間の暗さは陰の絵から。抜く縁(g の低い所)は暗くしない
  s.ao *= mix(.55,1.,in0); s.gloss = 0.; s.metal = 0.; s.rim = .22; s.emissive = s.albedo*uAmbUp.rgb*uFx[1].z;
  float sh = mix(.22,1.,shadowAt(vPos,G0))*cloudShadow(vPos.xz), j = (id-.5)*.5+(vMat.z-.5)*.22;
  vec3 c = shadeWith(s,vPos,V,sh*.72), L = uKeyDir.xyz, H = normalize(L+V), U = normalize(V+vec3(0.,1.15,0.));
  float nl = clamp(dot(G0,L)*1.4+.35,0.,1.), k = s.ao*smoothstep(.45,.95,g)*in0*vMat.x*2.5;
  vec3 hue = s.albedo/(max(s.albedo.r,max(s.albedo.g,s.albedo.b))+.02);
  float air = luma(uAmbUp.rgb)+1e-3;
  float pale = smoothstep(.55,.85,min(hue.r,min(hue.g,hue.b)))*smoothstep(.10,.30,luma(s.albedo)); // 白い髪は、当たる光の色がそのまま見えて生成り色や青い髪になりやすいので、強めに抜く
  vec3 soft = mix(uAmbUp.rgb,ambient(G0),pale); // 白い髪は、その面が受けている光の色そのもので割る(空の色だけで割ると、昼は黄みが、夜は青みが残る)
  c /= mix(vec3(1.),soft/(luma(soft)+1e-3),(.5+.22*pale)*(1.-sh*nl)); // 日陰でも空の青で髪の色が変わらないように
  c /= mix(vec3(1.),uKeyCol.rgb/(dot(uKeyCol.rgb,vec3(.3,.59,.11))+1e-3),(.4+.45*pale)*sh*nl); // 夕日で髪が橙一色にならないよう、日の色を少し弱める
  vec3 T1 = normalize(T+G0*(.10+j)), T2 = normalize(T-G0*(.16-j));
  c += uKeyCol.rgb*sh*nl*k*(mix(vec3(1.),hue,.45)*lobe(T1,H,70.)*.20+hue*lobe(T2,H,9.)*.10*(.4+sqrt(s.albedo)));
  c += mix(vec3(air),uAmbUp.rgb,.25)*k*mix(vec3(1.),hue,.85)*lobe(T1,U,18.)*.15*clamp(G0.y+.7,0.,1.); // 空の映りこみ。日陰でも頭に輪のつやが出る
  c += uKeyCol.rgb*sh*hue*sqrt(s.albedo)*pow(clamp(dot(V,-L),0.,1.),4.)*pow(1.-abs(dot(G0,V)),2.)*.8; // 逆光で縁がすける
  vec3 D, K = talkLamp(vPos,D); // 会話の相手に添える光
  c += K*s.ao*(s.albedo*clamp(dot(G0,D)*.75+.35,0.,1.)+hue*lobe(T1,normalize(D+V),30.)*k*.06)/(1.+1.6*luma(uKeyCol.rgb)*nl*max(uMisc.z,.5));
  return c;
}
void main(){
  // 消えかけ・カメラに近すぎる・主人公を隠している、を網点で抜く
  float keep = uFx[1].x;
  if(uFx[1].y>0.) keep = min(keep, smoothstep(.40,1.15,distance(vPos,uCamPos)-uCut.w*1.2)); // 主の場面では、鼻先の主人公の剣も消す
  if(uFx[1].y>1.5&&uCut.w<.5) keep = min(keep, max(dissolveMask(vPos), .40*smoothstep(1.3,2.6,distance(vPos,uCamPos)))); // 主の頭が主人公の前に来ても、どちらも見えるように
  float cov = 1.;
  if(keep<1.){
    // MSAA があれば、画素の中の標本を割合ぶんだけ塗って(alpha to coverage)網目を目立たせない
    float n = grain(gl_FragCoord.xy);
    if(uAtc>0.){ cov = clamp(keep+(n-.5)*.26,0.,1.); if(cov<.06) discard; }
    else if(keep<=n) discard;
  }
  vec3 N = normalize(vNrm), V = normalize(uCamPos-vPos);
  float hw = 1.;
  vec3 tint = vec3(1.); vec4 hg = vec4(.8,.5,0.,1.); float ao = vAo;
  if(uTexOn>.5){
  vec4 tn = texture(uTint,vUv), nm = texture(uNormal,vUv); hw = max(fwidth(tn.g),.05);
  tint = tn.rgb*tn.rgb*2.; ao = nm.b;
  if(vHair.w>.5){ hg = vec4(tn.g,(tn.r-tn.b)*3.75+.5,nm.r*2.-1.,nm.b); ao *= vAo; }
  vec2 d = nm.rg*2.-1.; d -= sign(d)*min(abs(d),vec2(.008));
  // 接線は画面の微分から作る(頂点に持たなくてよい)
  vec3 dx = dFdx(vPos), dy = dFdy(vPos); vec2 ux = dFdx(vUv), uy = dFdy(vUv);
  float det = ux.x*uy.y-ux.y*uy.x;
  vec3 T = (dx*uy.y-dy*ux.y)*sign(det), B = (dy*ux.x-dx*uy.x)*sign(det);
  T -= N*dot(N,T); B -= N*dot(N,B);
  float lt = dot(T,T), lb = dot(B,B);
  if(lt>1e-20&&lb>1e-20){ float z = sqrt(max(.04,1.-dot(d,d))); N = normalize(T*(d.x/sqrt(lt))+B*(d.y/sqrt(lb))+N*z); }
  }
  Surface s;
  s.albedo = vTint.rgb*tint; s.normal = N; s.ao = ao; s.gloss = vMat.x; s.metal = vMat.y; s.rim = vMat.z;
  bool flesh = vTr>1.5&&vTr<2.5, ball = vTr>2.5; // 顔のある人の肌と目
  float far = smoothstep(1.7,3.6,min(length(dFdx(vPos)),length(dFdy(vPos)))*1e3); // 1画素が何mmか。装備の画面や5m先では、まゆ・まつ毛・瞳を濃くして、目が読めるようにする
  if(flesh&&vF.z>0.){ float w = max(sat(uFx[1].w),far), k = smoothstep(mix(.80,.94,far),mix(.58,.62,far),luma(tint)); s.albedo *= 1.-vF.z*w*.88*k; } // 目を閉じると、まつ毛の生えぎわの影が太く見える(閉じた目が消えて見えないように)
  if(flesh&&vF.y>0.) s.albedo = mix(s.albedo,uPal[15].rgb,smoothstep(mix(.62,.92,far),mix(.12,.50,far),luma(tint))*vF.y); // 眉は絵では黒いしるし。色は配色の15番(人ごとの眉の色)
  s.trans = vTr>1.5?0.:vTr;
  s.emissive = s.albedo*vMat.w*4.;
  bool eye = !ball&&vMat.x>.9&&vMat.y<.1;
  if(eye){ s.ao = max(s.ao,.72); s.gloss = .55; }
  s.albedo = mix(s.albedo,uFx[2].rgb,uFx[2].a);
  s.emissive += s.albedo*uAmbUp.rgb*uFx[1].z; // 主役は暗がりでも沈ませない
  if(vHair.w>.5){ // 毛の無い所を抜く。MSAA があれば標本ごとに抜けて縁がなめらか
    s.normal = normalize(vNrm); s.albedo = mix(vTint.rgb,uFx[2].rgb,uFx[2].a);
    cov *= clamp((hg.x-.27-vMat.w*.75)/max(hw,.2+.5*vMat.w)+.5,0.,1.); // 生え際(vMat.w)はゆるやかに薄くなる
    cov *= clamp(.036/(length(vec2(dFdx(vUv.x),dFdy(vUv.x)))+1e-6),0.,1.); // 1.5画素より細く見える帯は薄くする(点々に切れて見えないように)
    if(cov<(uAtc>0.?.08:.5)) discard;
  }
  vec3 G = normalize(vNrm), c;
  if(flesh||ball){ float sh = shadowAt(vPos,G)*cloudShadow(vPos.xz); c = flesh?skin(s,vPos,V,G,sh,vF.x):eyeball(s,vPos,V,G,sh,vF,vG,vMat.x>.9,far); }
  else if(vHair.w>.5) c = hairShade(s,V,hg.x,hg.y,hg.z,hg.w);
  else { vec3 D, T = talkLamp(vPos,D); c = shade(s,vPos,V)+T*s.albedo*(1.-.7*s.metal)*s.ao*sat((dot(N,D)+.35)/1.35)/(1.+1.6*luma(uKeyCol.rgb)*sat(dot(N,uKeyDir.xyz)+.3)*max(uMisc.z,.5)); }
  c = mix(tame(c-s.emissive),c-s.emissive,s.metal*.8)+s.emissive;
  if(vHair.w<.5&&!ball&&!flesh&&vMat.x>.7&&vMat.y<.1){ // 瞳と濡れた所の映り込み
    vec3 R = normalize(cross(vec3(0.,1.,0.),V)), U = cross(V,R), G0 = normalize(vNrm);
    float k = smoothstep(.973,.990,dot(G0,normalize(V+U*.30-R*.20)))*(eye?1.:.35);
    float k2 = smoothstep(.985,.996,dot(G0,normalize(V-U*.26+R*.17)))*(eye?.35:0.);
    c += vec3(1.,.98,.95)*(k*.95+k2)*(.35+.65*s.ao);
  }
  c = mix(c,uFx[0].rgb,uFx[0].a);
  // 輪郭の光は、毛や鱗の細かい凹凸でちらつかないよう、なめらかな面の向きで決める
  float fr = pow(1.-max(0.,dot(normalize(mix(normalize(vNrm),N,.25)),V)),3.);
  c += uFx[3].rgb*(uFx[3].a+fr*(1.-uFx[3].a));
  outColor = encodeColor(applyFog(c,vPos),cov);
}`;
  const VS_SH = `
#include <frame>
${VS_COMMON}
void main(){
  skinM(); vec3 p = atM(aPos*uBound.w+uBound.xyz);
  gl_Position = uShadowVP*vec4(p,1.);
}`;
  const FS_SH = 'void main(){}';

  // ---- 個体 ----
  // 骨の行列の置き場。足りなくなったら倍に広げる
  const ubo = { gl: null, buf: null, data: new Float32Array(SLOT_F * 32), bytes: 0 };
  let uid = 0;
  class Instance {
    constructor(M, o) {
      this.model = M;
      this.uid = ++uid;
      const nb = M.nb;
      this.pos = new Float32Array(3);
      this.yaw = 0;
      this.pitch = 0;
      this.roll = 0;
      this.scale = o.scale || 1;
      this.visible = true;
      this.castShadow = true;
      this.q = new Float32Array(nb * 4);
      this.t = new Float32Array(nb * 3);
      this.bs = new Float32Array(nb).fill(1);
      this.world = new Float32Array(nb * 12);
      this.wq = new Float32Array(nb * 4);
      this.wp = new Float32Array(nb * 3);
      this.ws = new Float32Array(nb).fill(1);
      this.rq = new Float32Array([0, 0, 0, 1]);
      this.pal = new Float32Array(M.pal);
      this.flash = new Float32Array(4);
      this.over = new Float32Array(4);
      this.glow = new Float32Array(4);
      this.fade = 1;
      this.hide = {};
      this.near = 0; // 1=カメラに近い所を透かす 2=主人公を隠している所も透かす
      this.fill = 0; // 暗がりで持ち上げる量(主人公用)
      this.mood = new Float32Array(3); // 表情: ほほえみ 0..1, 眉の上がり -1..1, 口の形(+横に引く -すぼめる)。
      this.shut = 0; // まぶたの閉じ具合 0..1。どちらも anim.js が毎コマ決める
      this.lamp = new Float32Array(7); // 会話で添える光: 場所, 届く距離(0=なし), 色
      this.lod = 0; // 0=近 1=中 2=遠
      this.shadowLod = -1; // 影だけ別の形にするとき
      this.kids = [];
      this.owner = null;
      this.slot = -1;
      this.anim = null;
      this.reset();
      if (o.palette) this.setPalette(o.palette);
    }
    reset() {
      this.q.fill(0);
      this.t.fill(0);
      for (let i = 3; i < this.q.length; i += 4) this.q[i] = 1;
    }
    // 配色の差し替え。{hair:0x.., coat:'#..'} または スロット番号→色
    setPalette(p) {
      for (const k in p) {
        const i = k in this.model.slots ? this.model.slots[k] : +k;
        if (i >= 0 && i < 16) hexLin(p[k], this.pal, i * 4);
      }
      return this;
    }
    bone(n) {
      return this.model.id[n];
    }
    // 部品の出し入れ
    show(part, on) {
      this.hide[part] = !on;
      return this;
    }
    // 置き場所と向きをまとめて決める
    place(x, y, z, yaw) {
      this.pos[0] = x;
      this.pos[1] = y;
      this.pos[2] = z;
      if (yaw !== undefined) this.yaw = yaw;
      return this;
    }
    // 骨のローカル姿勢 → 世界座標
    pose() {
      const M = this.model,
        P = M.parent,
        off = M.off,
        q = this.q,
        t = this.t,
        wq = this.wq,
        wp = this.wp,
        ws = this.ws,
        s0 = this.scale,
        rq = this.rq;
      const cy = Math.cos(this.yaw / 2),
        sy = Math.sin(this.yaw / 2),
        cp = Math.cos(this.pitch / 2),
        sp = Math.sin(this.pitch / 2),
        cr = Math.cos(this.roll / 2),
        sr = Math.sin(this.roll / 2); // yaw→pitch→roll
      const ax = cy * sp,
        ay = sy * cp,
        az = -sy * sp,
        aw = cy * cp;
      if (!this.owner) {
        rq[0] = ax * cr + ay * sr;
        rq[1] = ay * cr - ax * sr;
        rq[2] = az * cr + aw * sr;
        rq[3] = aw * cr - az * sr;
      }
      for (let i = 0, n = M.nb; i < n; i++) {
        const p = P[i],
          i4 = i * 4,
          i3 = i * 3;
        let ox = off[i3] + t[i3],
          oy = off[i3 + 1] + t[i3 + 1],
          oz = off[i3 + 2] + t[i3 + 2],
          bx,
          by,
          bz,
          bw,
          px,
          py,
          pz,
          s;
        if (p < 0) {
          bx = rq[0];
          by = rq[1];
          bz = rq[2];
          bw = rq[3];
          px = this.pos[0];
          py = this.pos[1];
          pz = this.pos[2];
          s = s0;
        } else {
          const j = p * 4,
            k = p * 3;
          bx = wq[j];
          by = wq[j + 1];
          bz = wq[j + 2];
          bw = wq[j + 3];
          px = wp[k];
          py = wp[k + 1];
          pz = wp[k + 2];
          s = ws[p];
        }
        ox *= s;
        oy *= s;
        oz *= s;
        const tx = 2 * (by * oz - bz * oy),
          ty = 2 * (bz * ox - bx * oz),
          tz = 2 * (bx * oy - by * ox);
        wp[i3] = px + ox + bw * tx + by * tz - bz * ty;
        wp[i3 + 1] = py + oy + bw * ty + bz * tx - bx * tz;
        wp[i3 + 2] = pz + oz + bw * tz + bx * ty - by * tx;
        const x = q[i4],
          y = q[i4 + 1],
          z = q[i4 + 2],
          w = q[i4 + 3];
        wq[i4] = bw * x + bx * w + by * z - bz * y;
        wq[i4 + 1] = bw * y - bx * z + by * w + bz * x;
        wq[i4 + 2] = bw * z + bx * y - by * x + bz * w;
        wq[i4 + 3] = bw * w - bx * x - by * y - bz * z;
        ws[i] = s * this.bs[i];
      }
    }
    // 世界姿勢 → スキニング行列(3x4, 行優先)
    matrices(out, o) {
      const M = this.model,
        wq = this.wq,
        wp = this.wp,
        R = M.rest,
        W = this.world;
      for (let i = 0, n = M.nb; i < n; i++) {
        const j = i * 4,
          k = i * 3,
          m = i * 12,
          x = wq[j],
          y = wq[j + 1],
          z = wq[j + 2],
          w = wq[j + 3],
          s = this.ws[i],
          xx = 2 * x * x,
          yy = 2 * y * y,
          zz = 2 * z * z,
          xy = 2 * x * y,
          xz = 2 * x * z,
          yz = 2 * y * z,
          wx = 2 * w * x,
          wy = 2 * w * y,
          wz = 2 * w * z;
        W[m] = (1 - yy - zz) * s;
        W[m + 1] = (xy - wz) * s;
        W[m + 2] = (xz + wy) * s;
        W[m + 4] = (xy + wz) * s;
        W[m + 5] = (1 - xx - zz) * s;
        W[m + 6] = (yz - wx) * s;
        W[m + 8] = (xz - wy) * s;
        W[m + 9] = (yz + wx) * s;
        W[m + 10] = (1 - xx - yy) * s;
        const a = R[k],
          b = R[k + 1],
          c = R[k + 2];
        for (let r = 0; r < 3; r++)
          W[m + r * 4 + 3] = wp[k + r] - (W[m + r * 4] * a + W[m + r * 4 + 1] * b + W[m + r * 4 + 2] * c);
      }
      if (out) out.set(W, o);
    }
    // 取り付け位置の世界姿勢 {p:[3], q:[4], s}
    socket(name, r) {
      const S = this.model.sockets[name],
        i = this.model.id[S ? S.bone : name];
      r = r || { p: new Float32Array(3), q: new Float32Array(4), s: 1 };
      const j = i * 4,
        k = i * 3,
        q = this.wq,
        s = this.ws[i],
        x = q[j],
        y = q[j + 1],
        z = q[j + 2],
        w = q[j + 3];
      let a = 0,
        b = 0,
        c = 0;
      if (S) {
        a = (S.pos[0] - this.model.rest[k]) * s;
        b = (S.pos[1] - this.model.rest[k + 1]) * s;
        c = (S.pos[2] - this.model.rest[k + 2]) * s;
      }
      const tx = 2 * (y * c - z * b),
        ty = 2 * (z * a - x * c),
        tz = 2 * (x * b - y * a);
      r.p[0] = this.wp[k] + a + w * tx + y * tz - z * ty;
      r.p[1] = this.wp[k + 1] + b + w * ty + z * tx - x * tz;
      r.p[2] = this.wp[k + 2] + c + w * tz + x * ty - y * tx;
      r.q[0] = x;
      r.q[1] = y;
      r.q[2] = z;
      r.q[3] = w;
      r.s = s;
      return r;
    }
    // 同じものを 4x4 行列(列優先)で。効果や灯りを付ける側はこちらが楽
    socketMatrix(name, m) {
      const r = (this._sr = this.socket(name, this._sr)),
        [x, y, z, w] = r.q,
        s = r.s;
      m = m || new Float32Array(16);
      m[0] = (1 - 2 * (y * y + z * z)) * s;
      m[1] = 2 * (x * y + w * z) * s;
      m[2] = 2 * (x * z - w * y) * s;
      m[3] = 0;
      m[4] = 2 * (x * y - w * z) * s;
      m[5] = (1 - 2 * (x * x + z * z)) * s;
      m[6] = 2 * (y * z + w * x) * s;
      m[7] = 0;
      m[8] = 2 * (x * z + w * y) * s;
      m[9] = 2 * (y * z - w * x) * s;
      m[10] = (1 - 2 * (x * x + y * y)) * s;
      m[11] = 0;
      m[12] = r.p[0];
      m[13] = r.p[1];
      m[14] = r.p[2];
      m[15] = 1;
      return m;
    }
    // 剣・鞘などを持たせる。rot は取り付け先の骨から見た向き(クォータニオン)
    attach(child, socket, o) {
      o = o || {};
      child.owner = this;
      child.at = { socket, rot: o.rot || [0, 0, 0, 1], off: o.off || [0, 0, 0], r: null };
      this.kids.push(child);
      return child;
    }
    detach(child) {
      const i = this.kids.indexOf(child);
      if (i >= 0) this.kids.splice(i, 1);
      child.owner = null;
    }
    update(dt) {
      if (this.anim) this.anim.update(dt);
      else this.pose();
      if (this.after) this.after(dt);
      this.sync(dt);
    }
    sync(dt) {
      for (const c of this.kids) {
        const a = c.at,
          r = (a.r = this.socket(a.socket, a.r)),
          q = r.q,
          b = a.rot,
          o = a.off;
        c.rq[0] = q[3] * b[0] + q[0] * b[3] + q[1] * b[2] - q[2] * b[1];
        c.rq[1] = q[3] * b[1] - q[0] * b[2] + q[1] * b[3] + q[2] * b[0];
        c.rq[2] = q[3] * b[2] + q[0] * b[1] - q[1] * b[0] + q[2] * b[3];
        c.rq[3] = q[3] * b[3] - q[0] * b[0] - q[1] * b[1] - q[2] * b[2];
        const x = q[0],
          y = q[1],
          z = q[2],
          w = q[3],
          tx = 2 * (y * o[2] - z * o[1]),
          ty = 2 * (z * o[0] - x * o[2]),
          tz = 2 * (x * o[1] - y * o[0]);
        c.pos[0] = r.p[0] + (o[0] + w * tx + y * tz - z * ty) * r.s;
        c.pos[1] = r.p[1] + (o[1] + w * ty + z * tx - x * tz) * r.s;
        c.pos[2] = r.p[2] + (o[2] + w * tz + x * ty - y * tx) * r.s;
        if (c.anim) c.anim.update(dt);
        else c.pose();
        c.sync(dt);
      }
    }
    draw(pass) {
      api.draw(pass, [this]);
    }
  }

  // ---- 描画。1フレームに prepare(全個体) → draw('shadow') → draw('main') の順で呼ぶ ----
  const list = [];
  const push = I => {
    if (!I.visible) return;
    list.push(I);
    for (const c of I.kids) push(c);
  };
  const collect = a => {
    list.length = 0;
    for (let i = 0; i < a.length; i++) push(a[i]);
    return list;
  };
  const PROG = {
    main: ['model', VS, FS, {}],
    shadow: ['model-shadow', VS_SH, FS_SH, { DEPTH: 1 }],
  };
  const bound = {}; // ブロック番号を結び終えたプログラム(GPUの控え)
  const prog = k => {
    const P = gfx.program(...PROG[k]);
    P.use();
    if (gfx.skip) return P;
    if (!gfx.BLOCKS && bound[k] !== P.h) {
      const gl = gfx.gl,
        b = gl.getUniformBlockIndex(P.h, 'Skin');
      if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(P.h, b, BIND);
      bound[k] = P.h;
    }
    return P;
  };
  const api = {
    cache,
    model,
    head,
    Instance,
    hexLin,
    lodOf,
    has: n => !!G.models[n],
    // o: {scale, palette, anim:false で動きを付けない, armed, idle, style}
    instance(name, o) {
      const M = model(name);
      if (!M) return null;
      o = o || {};
      const I = new Instance(M, o);
      if (o.anim !== false && gfx.anim && gfx.anim.attach) gfx.anim.attach(I, o);
      I.pose(); // 置いた直後から socket() が使えるように
      return I;
    },

    // ---- 取り寄せ ----
    // 名前(配列でも可)を頼む。全部そろうと、使えるかどうかの配列で解決する約束を返す(失敗しても例外にはしない)
    need(names, front) {
      const all = (Array.isArray(names) ? names : [names]).map(n => {
        let e = book[n];
        if (!e) e = book[n] = { name: n, state: 'idle', tries: 0, done: null, promise: null };
        if (e.state === 'idle') {
          e.promise = new Promise(r => (e.done = r));
          load(e, front);
        }
        return e.promise;
      });
      return Promise.all(all);
    },
    // ファイルだけ先に受け取っておく(展開も GPU へ送るのもしない)。隣の土地へ入る前に呼ぶ
    ahead(names) {
      for (const n of names) if (!G.models[n] && !book[n]) fetchFile(n, () => {});
    },
    // 'idle' | 'load' | 'prep' | 'ready' | 'fail'
    state: n => (book[n] ? book[n].state : 'idle'),
    // 電波待ち(まだ届く見込みがある)
    away: n => !!(book[n] && book[n].away),
    ready: n => {
      const M = cache[n];
      return !!(M && M.up);
    },
    // 失敗したものを、次に頼まれた時にもう一度だけ試せるようにする(ゾーンの移動時に呼ぶ)
    forgive() {
      for (const n in book)
        if (book[n].away) again(book[n]);
        else if (book[n].state === 'fail') book[n] = { name: n, state: 'idle', tries: 2, done: null, promise: null };
    },
    get busy() {
      return jobs.length;
    },
    // 展開と転送を ms ミリ秒ぶんだけ進める
    step(ms) {
      const t0 = now();
      for (let i = 0; i < jobs.length; ) {
        const j = jobs[i];
        let r;
        try {
          r = j.gen.next();
        } catch (err) {
          jobs.splice(i, 1);
          fail(j.e, err);
          continue;
        }
        if (r.done) {
          jobs.splice(i, 1);
          settle(j.e, true);
          continue;
        }
        if (r.value === 'wait') {
          i++;
          continue;
        }
        if (r.value === 'frame' || now() - t0 > ms) return true;
      }
      return false;
    },
    // keep(Set)に無いモデルの GPU 資源と展開済みの配列を手放す。元データ(文字列)は残るので、次は取り寄せずに済む
    release(keep) {
      let n = 0;
      for (const k in cache) {
        const M = cache[k];
        if (!M.up || keep.has(k)) continue;
        for (const p of M.parts) {
          for (const q of [p, ...p.lods])
            if (q) {
              dropPart(q);
              q.vbuf = q.ibuf = null;
            }
          p.lods[0] = p.lods[1] = null;
        }
        if (M.tex) {
          for (const t of [M.tex.tint, M.tex.normal]) {
            gfx.gl.deleteTexture(t.h);
            if (gfx.memory) gfx.memory.add(-t.bytes);
          }
          M.tex = null;
        }
        M.img_tint = M.img_normal = null;
        M.cpu = M.up = false;
        delete book[k];
        n++;
      }
      return n;
    },
    get loaded() {
      let n = 0;
      for (const k in cache) if (cache[k].up) n++;
      return n;
    },

    // ---- 描画 ----
    programs: () => ['main', 'shadow'].map(k => gfx.program(...PROG[k])),
    prepare(insts) {
      // 骨の行列と配色をまとめて1回で送る
      const gl = gfx.gl,
        L = collect(insts);
      if (L.length * SLOT_F > ubo.data.length)
        ubo.data = new Float32Array(SLOT_F * Math.max(L.length, (ubo.data.length / SLOT_F) * 2));
      if (ubo.gl !== gl || ubo.bytes < ubo.data.byteLength) {
        if (ubo.gl === gl && ubo.buf) gl.deleteBuffer(ubo.buf);
        ubo.gl = gl;
        ubo.buf = gl.createBuffer();
        ubo.bytes = ubo.data.byteLength;
        gl.bindBuffer(gl.UNIFORM_BUFFER, ubo.buf);
        gl.bufferData(gl.UNIFORM_BUFFER, ubo.bytes, gl.DYNAMIC_DRAW);
      }
      const D = ubo.data;
      for (let i = 0; i < L.length; i++) {
        const I = L[i],
          w = I.owner,
          M = I.model,
          o = i * SLOT_F;
        I.slot = i;
        if (M.face && !M.face.iris) measureIris(M);
        if (!M.up) {
          // 確認ページや急ぎの時: その場で送る。画像は解読が済むまで無地で描く
          if (!M.now) M.now = gpuSteps(M);
          for (;;) {
            const r = M.now.next();
            if (r.done) M.now = null;
            if (r.done || r.value === 'wait') break;
          }
        }
        I.matrices(D, o);
        D.set(I.pal, o + 768);
        // 持ち物は持ち主の透け具合・被弾の光を受け継ぐ(鞘に入った剣のように、何段でも)
        const wo = w ? w.slot * SLOT_F : -1;
        const wf = wo >= 0 && D[wo + 835] > I.flash[3];
        if (wf) for (let k = 832; k < 836; k++) D[o + k] = D[wo + k];
        else D.set(I.flash, o + 832);
        D[o + 836] = wo >= 0 ? Math.min(I.fade, D[wo + 836]) : I.fade;
        D[o + 837] = wo >= 0 ? D[wo + 837] : I.near;
        D[o + 838] = wo >= 0 ? D[wo + 838] : I.fill;
        D[o + 839] = w ? w.shut : I.shut;
        D.set(I.over, o + 840);
        D.set(w && w.glow[0] + w.glow[1] + w.glow[2] > I.glow[0] + I.glow[1] + I.glow[2] ? w.glow : I.glow, o + 844);
        const F = M.face,
          l = w ? w.lamp : I.lamp;
        if (w) I.lamp.set(l);
        if (F) {
          D[o + 848] = F.head;
          D.set(I.mood, o + 849);
          D.set(F.at, o + 852);
          D[o + 855] = F.half;
        } else D.fill(0, o + 848, o + 856);
        D[o + 856] = l[4];
        D[o + 857] = l[5];
        D[o + 858] = l[6];
        D[o + 859] = F ? F.iris || 6 : 0;
        D[o + 860] = l[0];
        D[o + 861] = l[1];
        D[o + 862] = l[2];
        D[o + 863] = l[3];
        if (w) {
          I.lod = w.lod;
          I.shadowLod = w.shadowLod;
        }
      }
      gl.bindBuffer(gl.UNIFORM_BUFFER, ubo.buf);
      if (L.length) gl.bufferSubData(gl.UNIFORM_BUFFER, 0, D, 0, L.length * SLOT_F);
      gl.bindBuffer(gl.UNIFORM_BUFFER, null);
      return L.length;
    },
    draw(pass, insts) {
      const gl = gfx.gl,
        L = collect(insts),
        sh = pass === 'shadow';
      if (!L.length) return;
      if (gfx.resetState) gfx.resetState();
      let cur = null,
        P = null,
        tex = null;
      const atc = !sh && gfx.scene && gfx.scene.msaa > 1 ? 1 : 0;
      if (atc) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      for (let i = 0; i < L.length; i++) {
        const I = L[i],
          M = I.model;
        if (I.slot < 0 || !M.parts[0].vao) continue;
        if (sh && (!I.castShadow || I.fade < 0.3)) continue;
        if (sh && I.owner && I.owner.lod > 0) continue; // 離れた人の持ち物の影は省く
        if (I.fade <= 0.01) continue;
        const k = sh ? 'shadow' : 'main';
        if (k !== cur) {
          P = prog(k);
          cur = k;
          tex = null;
          if (!sh) P.set('uAtc', atc);
        }
        if (gfx.skip) continue; // シェーダを訳している途中
        gl.bindBufferRange(gl.UNIFORM_BUFFER, BIND, ubo.buf, I.slot * SLOT_F * 4, SLOT_F * 4);
        if (!sh && tex !== (M.tex || 0)) {
          tex = M.tex || 0;
          P.set('uTexOn', tex ? 1 : 0);
          if (tex) {
            P.tex('uTint', tex.tint);
            P.tex('uNormal', tex.normal);
          }
        }
        const lod = sh && I.shadowLod >= 0 ? I.shadowLod : I.lod;
        if (!sh) P.set('uLift', lod ? 0.007 : 0);
        for (let n = 0; n < M.parts.length; n++) {
          const p = M.parts[n];
          if (I.hide[p.name]) continue;
          const q = lodOf(p, lod);
          if (!q.vao) continue;
          P.set('uBound', q.bound);
          gl.bindVertexArray(q.vao);
          gl.drawElements(gl.TRIANGLES, q.count, q.itype, 0);
          if (gfx.stats) {
            gfx.stats.calls++;
            gfx.stats.tris += q.count / 3;
          }
        }
      }
      // ほかのレイヤーは「裏面も描く」前提なので戻しておく
      gl.disable(gl.CULL_FACE);
      if (atc) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE0);
      if (gfx.resetState) gfx.resetState();
    },
    // webglcontextrestored のあとに1回呼ぶ。gl は同じオブジェクトのままなので、GPU 側の控えを捨てて送り直しを予約する
    restore() {
      for (const n in cache) {
        const M = cache[n];
        for (const p of M.parts) for (const q of [p, ...p.lods]) if (q) q.vao = null;
        M.tex = null;
        M.now = null;
        const was = M.up;
        M.up = false;
        const e = book[n];
        if (was && e && e.state === 'ready') {
          e.promise = new Promise(r => (e.done = r));
          prep(e);
        }
      }
      for (const k in bound) delete bound[k];
      ubo.gl = null;
    },
  };
  gfx.models = api;
})();
