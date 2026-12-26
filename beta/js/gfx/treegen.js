'use strict';
// ASTRAVEIL フル3D: 植物の形を作る(CPUのみ)。枝の骨格を育て、枝先に葉のかたまり(パフ)を付ける。
// 葉の法線はパフと樹冠の中心から外向きに作るので、葉の一枚一枚ではなく「量感」に光が当たる。
(() => {
  const X = G.gfx,
    N = X.noise,
    TG = (X.treegen = {});

  // ---- 葉のアトラス 4x4(1マス256px)。葉: R=明るさ G=黄み / 花: 実際の色 ----
  const CELL = 256;
  TG.cells = {
    oak: 0,
    maple: 1,
    birch: 2,
    pine: 3,
    willow: 4,
    fern: 5,
    bush: 6,
    bloom: 7,
    kelp: 8,
    weed: 9,
    bamboo: 10,
    reed: 11,
    daisy: 12,
    poppy: 13,
    lupin: 14,
    plume: 15,
  };
  TG.atlas = () => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = CELL * 4;
    const c = cv.getContext('2d', { willReadFrequently: true }),
      r = N.rng(9917);
    const R = (a, b) => a + (b - a) * r(),
      rgb = (l, h) => `rgb(${Math.max(0, Math.min(255, l)) | 0},${Math.max(0, Math.min(255, h)) | 0},120)`;
    const cell = (i, f) => {
      c.save();
      c.beginPath();
      c.rect((i % 4) * CELL, (i >> 2) * CELL, CELL, CELL);
      c.clip();
      c.translate((i % 4) * CELL + CELL / 2, (i >> 2) * CELL + CELL / 2);
      f();
      c.restore();
    };
    // 一枚の葉: 中央脈を境に明暗を分け、縁を少し暗く
    const leaf = (x, y, len, wid, an, l, h, lobe) => {
      c.save();
      c.translate(x, y);
      c.rotate(an);
      const half = s => {
        c.beginPath();
        c.moveTo(0, 0);
        if (lobe) {
          const n = 3;
          for (let i = 0; i < n; i++) {
            const a = ((i + 0.5) / n) * len * 0.92,
              b = ((i + 1) / n) * len * 0.92,
              w = wid * Math.sin(((i + 0.75) / n) * Math.PI * 0.9 + 0.15);
            c.quadraticCurveTo(a - len * 0.1, s * w * 1.25, a + len * 0.04, s * w * 1.05);
            c.quadraticCurveTo(b, s * w * 0.95, b, s * w * 0.52);
          }
          c.quadraticCurveTo(len, s * wid * 0.2, len, 0);
        } else c.bezierCurveTo(len * 0.25, s * wid * 1.05, len * 0.68, s * wid * 0.85, len, 0);
        c.closePath();
        c.fill();
      };
      c.fillStyle = rgb(l * 0.8, h);
      half(-1);
      c.fillStyle = rgb(l * 1.12, h + 16);
      half(1);
      c.strokeStyle = rgb(l * 1.32, h + 34);
      c.lineWidth = Math.max(0.8, wid * 0.13);
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(len * 0.9, 0);
      c.stroke();
      c.restore();
    };
    const twig = (n, len, l) => {
      c.strokeStyle = rgb(l, 90);
      c.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + R(-0.4, 0.4);
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(0, 0);
        c.quadraticCurveTo(
          Math.cos(a) * len * 0.5 + R(-8, 8),
          Math.sin(a) * len * 0.5 + R(-8, 8),
          Math.cos(a) * len,
          Math.sin(a) * len
        );
        c.stroke();
      }
    };
    // 葉のかたまり: 奥は暗く小さく、手前は明るく
    const cluster = (n, rad, lenA, lenB, asp, lobe, base = 128) => {
      twig(7, rad * 0.8, base * 0.45);
      for (let i = 0; i < n; i++) {
        const t = i / n,
          a = R(0, 6.283),
          q = Math.pow(r(), 0.62) * rad * (1.02 - 0.22 * t),
          x = Math.cos(a) * q,
          y = Math.sin(a) * q,
          len = R(lenA, lenB) * (1.06 - 0.18 * t);
        const an = a + R(-0.75, 0.75);
        const k = Math.max(0, Math.min(1, t * 0.8 + 0.35 * (q / rad) - 0.1 * Math.sin(a)));
        leaf(
          x - Math.cos(an) * len * 0.45,
          y - Math.sin(an) * len * 0.45,
          len,
          len * asp * R(0.85, 1.15),
          an,
          base * (0.42 + 0.78 * k) * R(0.88, 1.12),
          70 + 95 * k + R(-26, 26),
          lobe
        );
      }
    };
    cell(0, () => cluster(150, 114, 17, 25, 0.46, true));
    cell(1, () => {
      // 楓: 五つに裂けた葉
      twig(7, 90, 60);
      for (let i = 0; i < 74; i++) {
        const t = i / 74,
          a = R(0, 6.283),
          q = Math.pow(r(), 0.6) * 104 * (1.02 - 0.2 * t),
          x = Math.cos(a) * q,
          y = Math.sin(a) * q,
          L = R(19, 27),
          an = a + R(-0.9, 0.9),
          k = Math.max(0, Math.min(1, t * 0.8 + 0.32 * (q / 104)));
        const l = 128 * (0.42 + 0.8 * k) * R(0.86, 1.14),
          h = 70 + 100 * k + R(-34, 34);
        for (const [e, m] of [
          [-1.55, 0.55],
          [1.55, 0.55],
          [-0.82, 0.86],
          [0.82, 0.86],
          [0, 1.08],
        ])
          leaf(x, y, L * m, L * 0.24, an + e, l * (e < 0 ? 0.9 : 1.05), h, false);
      }
    });
    cell(2, () => cluster(170, 114, 13, 19, 0.46, false, 136));
    cell(3, () => {
      // 針葉の枝: 根元は下、先は上
      const spray = (x, y, an, len, l, nw) => {
        c.save();
        c.translate(x, y);
        c.rotate(an);
        c.strokeStyle = rgb(l * 0.45, 50);
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(len, 0);
        c.stroke();
        c.lineWidth = 2.3;
        for (let i = 0; i < len / 2.1; i++) {
          const u = i * 2.1,
            w = nw * (1 - 0.75 * Math.pow(u / len, 2.2)) * R(0.75, 1.15);
          for (const s of [-1, 1]) {
            c.strokeStyle = rgb(l * R(0.55, 1.3), 50 + (95 * u) / len + R(-20, 20));
            c.beginPath();
            c.moveTo(u, 0);
            c.lineTo(u + w * 0.75, s * w);
            c.stroke();
          }
        }
        c.restore();
      };
      // 小枝は 0.88rad・27px おきにそろえる(近くで見る時、シェーダがこの並びに合わせて細かい針葉を重ねる)
      spray(0, 126, -Math.PI / 2, 246, 92, 6);
      for (let i = 0; i < 9; i++) {
        const y = 104 - i * 27;
        const l = 124 * Math.pow(1 - i / 9.4, 0.72);
        for (const s of [-1, 1]) spray(0, y + s * 7, -Math.PI / 2 + s * 0.88, l * R(0.84, 1.1), 98 + i * 6, 8.6);
      }
    });
    cell(4, () => {
      for (let i = 0; i < 17; i++) {
        let x = -112 + i * 14 + R(-5, 5),
          y = -124;
        const len = R(170, 246),
          dr = R(-0.1, 0.1),
          l = R(88, 142);
        c.strokeStyle = rgb(l * 0.6, 100);
        c.lineWidth = 1.6;
        for (let k = 0; k < len; k += 10) {
          const nx = x + dr * 10 + Math.sin(k * 0.03 + i) * 0.8;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(nx, y + 10);
          c.stroke();
          x = nx;
          y += 10;
          for (const s of [-1, 1])
            leaf(
              x,
              y,
              21 * (1.1 - (k / len) * 0.5),
              3.6,
              Math.PI / 2 + s * R(0.25, 0.7),
              l * R(0.8, 1.2) + k * 0.1,
              120 + R(-30, 40),
              false
            );
        }
      }
    });
    cell(5, () => {
      // しだの葉一枚(下が根元)
      c.strokeStyle = rgb(100, 120);
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(0, 126);
      c.lineTo(0, -122);
      c.stroke();
      for (let i = 0; i < 24; i++) {
        const y = 112 - i * 9.8,
          w = 112 * Math.pow(Math.sin((1 - i / 25) * 1.75 + 0.12), 1.1) * (i < 3 ? 0.5 + i * 0.16 : 1);
        for (const s of [-1, 1]) {
          const a = -Math.PI / 2 + s * 1.18;
          for (let k = 0.08; k < 1; k += 0.085) {
            const u = k * w;
            leaf(Math.cos(a) * u, y + Math.sin(a) * u, 15 * (1.15 - k), 4.2, a + s * 0.5, 116 + k * 42, 100 + k * 60, false);
            leaf(Math.cos(a) * u, y + Math.sin(a) * u, 15 * (1.15 - k), 4.2, a - s * 0.5, 100 + k * 42, 90 + k * 60, false);
          }
        }
      }
    });
    cell(6, () => cluster(150, 114, 15, 23, 0.48, false, 126));
    cell(7, () => {
      cluster(70, 104, 17, 25, 0.42, false, 104);
      for (let i = 0; i < 128; i++) {
        const a = R(0, 6.283);
        const q = Math.sqrt(r()) * 106;
        const x = Math.cos(a) * q;
        const y = Math.sin(a) * q;
        const s = R(5.5, 9.5);
        const l = 0.72 + 0.28 * (i / 128);
        for (let k = 0; k < 5; k++) {
          const b = (k / 5) * 6.283 + a;
          c.fillStyle = `rgb(${(R(205, 255) * l) | 0},${(R(225, 255) * l) | 0},255)`;
          c.beginPath();
          c.ellipse(x + Math.cos(b) * s * 0.62, y + Math.sin(b) * s * 0.62, s * 0.62, s * 0.46, b, 0, 7);
          c.fill();
        }
        c.fillStyle = 'rgb(255,190,255)';
        c.beginPath();
        c.arc(x, y, s * 0.26, 0, 7);
        c.fill();
      }
    });
    cell(8, () => {
      // 昆布の葉: 縁の波打つ一枚の帯。根元は下
      const mid = t => Math.sin(t * 5.2) * 20;
      const wid = (t, s) =>
        58 * Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, t * 0.985 + 0.01), 0.62)), 0.7) * (1 + 0.13 * Math.sin(t * 31 + s));
      for (const s of [-1, 1]) {
        c.fillStyle = rgb(s < 0 ? 92 : 138, s < 0 ? 92 : 130);
        c.beginPath();
        c.moveTo(mid(0), 126);
        for (let k = 0; k <= 60; k++) c.lineTo(mid(k / 60) + s * wid(k / 60, s), 126 - (k / 60) * 250);
        for (let k = 60; k >= 0; k--) c.lineTo(mid(k / 60), 126 - (k / 60) * 250);
        c.fill();
      }
      for (let i = 0; i < 22; i++) {
        const t = 0.05 + i * 0.043;
        for (const s of [-1, 1]) {
          c.strokeStyle = rgb(R(120, 190), R(120, 190));
          c.lineWidth = R(2, 5);
          c.beginPath();
          c.moveTo(mid(t), 126 - t * 250);
          c.lineTo(mid(t + 0.05) + s * wid(t + 0.05, s) * 0.86, 126 - (t + 0.05) * 250);
          c.stroke();
        }
      }
      c.strokeStyle = rgb(196, 190);
      c.lineWidth = 6;
      c.beginPath();
      for (let k = 0; k <= 40; k++) c.lineTo(mid(k / 40), 126 - (k / 40) * 246);
      c.stroke();
    });
    cell(9, () => {
      leaf(0, 126, 250, 58, -Math.PI / 2, 122, 110, false);
      c.strokeStyle = rgb(165, 150);
      c.lineWidth = 3;
      for (let i = 1; i < 8; i++)
        for (const s of [-1, 1]) {
          const y = 120 - i * 28;
          c.beginPath();
          c.moveTo(0, y);
          c.quadraticCurveTo(s * 22, y - 18, s * 40 * Math.sin(((i + 0.6) / 8.5) * Math.PI), y - 26);
          c.stroke();
        }
    });
    cell(10, () => {
      // 竹の葉: 枝先から垂れる細い葉
      for (let i = 0; i < 7; i++) {
        const a = -2.75 + i * 0.4 + R(-0.12, 0.12);
        const L = R(70, 108);
        const x1 = Math.cos(a) * L;
        const y1 = -60 + Math.sin(a) * L * 0.5 + 40;
        c.strokeStyle = rgb(70, 110);
        c.lineWidth = 2.4;
        c.beginPath();
        c.moveTo(0, 30);
        c.quadraticCurveTo(x1 * 0.4, y1 - 10, x1, y1);
        c.stroke();
        for (let k = 0; k < 5; k++) {
          const u = 0.3 + k * 0.17;
          leaf(
            x1 * u,
            30 + (y1 - 30) * u - 14 * u * (1 - u),
            R(56, 82),
            R(6, 9),
            Math.PI / 2 - Math.sign(x1) * R(0.05, 0.75),
            R(82, 150),
            110 + R(-40, 60),
            false
          );
        }
      }
    });
    cell(11, () => {
      for (let i = 0; i < 15; i++) {
        const x0 = R(-70, 70),
          l = R(150, 246),
          bend = (x0 / 70) * R(10, 52),
          w = R(3.5, 6.5),
          lu = R(88, 145);
        c.fillStyle = rgb(lu, R(90, 170));
        c.beginPath();
        c.moveTo(x0 * 0.45 - w, 126);
        c.quadraticCurveTo(x0 * 0.6, 126 - l * 0.6, x0 + bend, 126 - l);
        c.quadraticCurveTo(x0 * 0.6 + w * 1.3, 126 - l * 0.55, x0 * 0.45 + w, 126);
        c.fill();
      }
    });
    // 花: 実色
    cell(12, () => {
      for (let k = 0; k < 17; k++) {
        const a = (k / 17) * 6.283;
        c.save();
        c.rotate(a);
        const g = c.createLinearGradient(30, 0, 118, 0);
        g.addColorStop(0, '#d9dce8');
        g.addColorStop(0.5, '#ffffff');
        g.addColorStop(1, '#f4f5ff');
        c.fillStyle = g;
        c.beginPath();
        c.ellipse(72, 0, 48, 15, 0, 0, 7);
        c.fill();
        c.strokeStyle = 'rgba(150,160,195,.45)';
        c.lineWidth = 2;
        c.stroke();
        c.restore();
      }
      const g = c.createRadialGradient(-8, -10, 4, 0, 0, 38);
      g.addColorStop(0, '#ffe27a');
      g.addColorStop(1, '#d98f16');
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, 36, 0, 7);
      c.fill();
    });
    cell(13, () => {
      for (let k = 0; k < 5; k++) {
        c.save();
        c.rotate((k / 5) * 6.283);
        const g = c.createRadialGradient(20, 0, 8, 62, 0, 74);
        g.addColorStop(0, '#c9c9c9');
        g.addColorStop(0.4, '#efefef');
        g.addColorStop(1, '#ffffff');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(0, 0);
        c.bezierCurveTo(38, -76, 116, -66, 116, -8);
        c.bezierCurveTo(122, 58, 44, 74, 0, 0);
        c.fill();
        c.strokeStyle = 'rgba(120,120,120,.4)';
        c.lineWidth = 2;
        c.stroke();
        c.restore();
      }
      c.fillStyle = '#e9c34a';
      c.beginPath();
      c.arc(0, 0, 18, 0, 7);
      c.fill();
    });
    // ルピナス: 輪生する小花を隙間をあけて積み、先はつぼみに
    cell(14, () => {
      // 上の6割が花穂、下は茎と手のひら形の葉
      c.strokeStyle = '#6f8f48';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(0, 127);
      c.quadraticCurveTo(-5, 40, 0, -112);
      c.stroke();
      for (const [lx, ly, len, l] of [
        [-54, 62, 34, 0.86],
        [50, 78, 36, 1],
        [-30, 98, 30, 1.1],
      ]) {
        c.strokeStyle = '#6f8f48';
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(0, 124);
        c.quadraticCurveTo(lx * 0.3, ly + 20, lx, ly);
        c.stroke();
        for (let k = 0; k < 7; k++) {
          const a = -Math.PI / 2 + (k - 3) * 0.62;
          c.save();
          c.translate(lx, ly);
          c.rotate(a);
          c.fillStyle = `rgb(${(88 * l * R(0.85, 1.1)) | 0},${(136 * l * R(0.9, 1.1)) | 0},${(62 * l) | 0})`;
          c.beginPath();
          c.ellipse(len * 0.52, 0, len * 0.5, 5.6, 0, 0, 7);
          c.fill();
          c.restore();
        }
      }
      for (let i = 0; i < 12; i++) {
        const f = i / 11,
          y = 32 - 146 * f,
          w = 27 * Math.pow(1 - f, 0.5) + 4,
          n = f > 0.82 ? 2 : f > 0.55 ? 4 : 5,
          s = 9.2 - 4.4 * f;
        for (let k = 0; k < n; k++) {
          const u = (k / (n - 1) - 0.5) * 2,
            x = u * w + R(-2, 2),
            yy = y + u * u * 9 + R(-2, 2),
            an = u * 0.9;
          c.save();
          c.translate(x, yy);
          c.rotate(an);
          const v = R(205, 255) * (1 - 0.22 * Math.abs(u));
          c.fillStyle = `rgb(${(v * 0.62) | 0},${(v * 0.62) | 0},${(v * 0.72) | 0})`;
          c.beginPath();
          c.ellipse(0, s * 0.45, s * 0.72, s * 0.62, 0, 0, 7);
          c.fill();
          c.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
          c.beginPath();
          c.ellipse(-s * 0.38, -s * 0.15, s * 0.52, s * 0.72, -0.4, 0, 7);
          c.ellipse(s * 0.38, -s * 0.15, s * 0.52, s * 0.72, 0.4, 0, 7);
          c.fill();
          if (f < 0.5) {
            c.fillStyle = 'rgb(255,252,245)';
            c.beginPath();
            c.arc(0, -s * 0.25, s * 0.2, 0, 7);
            c.fill();
          }
          c.restore();
        }
      }
    });
    cell(15, () => {
      // 薄と香草の穂: 青=255 は「花の色」の印
      c.lineCap = 'round';
      c.strokeStyle = 'rgb(120,140,120)';
      c.lineWidth = 3.5;
      c.beginPath();
      c.moveTo(-14, 127);
      c.quadraticCurveTo(-10, 10, 10, -112);
      c.stroke();
      for (let i = 0; i < 300; i++) {
        const t = Math.pow(r(), 0.85),
          y = 62 - 172 * t,
          x = -9 + 22 * t * t,
          w = 34 * Math.sin(Math.min(1, t * 1.25 + 0.16) * 2.75) + 5,
          a = R(-1, 1),
          v = R(150, 255) * (0.72 + 0.28 * t);
        c.strokeStyle = `rgba(${v | 0},${(v * 0.97) | 0},255,.92)`;
        c.lineWidth = R(1.6, 3.2);
        c.beginPath();
        c.moveTo(x, y + 8);
        c.quadraticCurveTo(x + a * w * 0.5, y - 8, x + a * w, y + R(-4, 14));
        c.stroke();
      }
    });
    return cv;
  };
  // アルファの被覆率を保ったミップを作る(遠くで葉が痩せて消えるのを防ぐ)
  TG.uploadAtlas = cv => {
    const gl = X.gl,
      S = cv.width;
    let d = cv.getContext('2d').getImageData(0, 0, S, S).data,
      src = new Uint8Array(d.buffer.slice(0));
    for (let i = 0; i < src.length; i += 4)
      if (src[i + 3] < 6) {
        src[i] = 100;
        src[i + 1] = 110;
        src[i + 2] = 120;
      }
    const lv = Math.log2(S) + 1,
      h = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, h);
    gl.texStorage2D(gl.TEXTURE_2D, lv, gl.RGBA8, S, S);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, src);
    const hist = new Uint32Array(256),
      cov = new Float32Array(16);
    const cs = S / 4;
    for (let k = 0; k < 16; k++) {
      let n = 0;
      const ox = (k % 4) * cs,
        oy = (k >> 2) * cs;
      for (let y = 0; y < cs; y += 2) for (let x = 0; x < cs; x += 2) if (src[((oy + y) * S + ox + x) * 4 + 3] > 127) n++;
      cov[k] = n / ((cs * cs) / 4);
    }
    let cur = src,
      s = S;
    for (let l = 1; l < lv; l++) {
      const n = s >> 1,
        o = new Uint8Array(n * n * 4);
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const a = (y * 2 * s + x * 2) * 4,
            b = a + 4,
            e = a + s * 4,
            f = e + 4,
            wa = cur[a + 3] + 1,
            wb = cur[b + 3] + 1,
            we = cur[e + 3] + 1,
            wf = cur[f + 3] + 1,
            w = wa + wb + we + wf,
            p = (y * n + x) * 4;
          for (let q = 0; q < 3; q++) o[p + q] = (cur[a + q] * wa + cur[b + q] * wb + cur[e + q] * we + cur[f + q] * wf) / w;
          o[p + 3] = (w - 4) / 4;
        }
      let up = o;
      const c2 = n / 4;
      if (c2 >= 4) {
        up = Uint8Array.from(o);
        for (let k = 0; k < 16; k++) {
          hist.fill(0);
          const ox = (k % 4) * c2,
            oy = (k >> 2) * c2;
          for (let y = 0; y < c2; y++) for (let x = 0; x < c2; x++) hist[o[((oy + y) * n + ox + x) * 4 + 3]]++;
          let need = cov[k] * c2 * c2,
            t = 255;
          while (t > 8 && need > 0) {
            need -= hist[t];
            t--;
          }
          const sc = Math.min(4, 128 / Math.max(t, 16));
          if (sc > 1.01)
            for (let y = 0; y < c2; y++)
              for (let x = 0; x < c2; x++) {
                const p = ((oy + y) * n + ox + x) * 4 + 3;
                up[p] = Math.min(255, o[p] * sc);
              }
        }
      }
      gl.texSubImage2D(gl.TEXTURE_2D, l, 0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, up);
      cur = o;
      s = n;
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (X.caps.anisoExt) gl.texParameterf(gl.TEXTURE_2D, X.caps.anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, 2);
    return {
      h,
      target: gl.TEXTURE_2D,
      w: S,
      hgt: S,
      dispose() {
        gl.deleteTexture(h);
      },
    };
  };

  // ---- 形の入れ物 ----
  // aNrm.w=遮蔽 / aCol: r=色むら g=揺れの位相 b=しなり(0..1) a=0:葉の札 .5:樹冠の芯 .8:光る部分 1:幹
  // aCtr: 札の中心と半径。カメラのそばでは札を中心へ縮めて消す(巨大な板に見えないように)
  // index は「幹と芯(不透明)」を先に、「葉の札」を後ろに並べる。solid が境目
  const PI = Math.PI;
  const GA = 2.39996;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const Shape = () => ({ p: [], n: [], u: [], c: [], q: [], ix: [], so: [] });
  const vtx = (s, x, y, z, nx, ny, nz, ao, u, v, c0, c1, c2, c3, cc) => {
    s.p.push(x, y, z);
    s.n.push(nx, ny, nz, ao);
    s.u.push(u, v);
    s.c.push(c0, c1, c2, c3);
    if (cc) s.q.push(cc[0], cc[1], cc[2], 1);
    else s.q.push(x, y, z, 0);
    return s.p.length / 3 - 1;
  };
  const nrm = v => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // 曲がった管(幹・枝)。kind: 1=幹 .8=光る部分
  const tube = (s, pts, rad, seg, sway, opt = {}) => {
    let up =
      Math.abs(nrm([pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]])[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const rows = [];
    let along = opt.v0 || 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const t = nrm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const x = nrm(cross(up, t));
      const y = cross(t, x);
      up = y;
      if (i) along += dist3(pts[i], pts[i - 1]);
      const row = [];
      for (let k = 0; k <= seg; k++) {
        const an = (k / seg) * PI * 2;
        const ca = Math.cos(an);
        const sa = Math.sin(an);
        let r = rad[i];
        if (opt.flare) {
          const f = Math.exp(-Math.max(pts[i][1], 0) * opt.flareK);
          r *= 1 + f * opt.flare * (1 + 0.55 * Math.cos(an * opt.lobes + 1) + 0.3 * Math.cos(an * 2 + 4));
        }
        const n = [x[0] * ca + y[0] * sa, x[1] * ca + y[1] * sa, x[2] * ca + y[2] * sa];
        const ao = opt.ao ? opt.ao(pts[i]) : 1;
        const u = (k / seg) * Math.max(1, Math.round(rad[0] * 9));
        row.push(
          vtx(
            s,
            pts[i][0] + n[0] * r,
            pts[i][1] + n[1] * r,
            pts[i][2] + n[2] * r,
            n[0],
            n[1],
            n[2],
            ao,
            u,
            along * 0.55,
            opt.tint === undefined ? 0.5 : opt.tint,
            opt.ph || 0,
            sway(pts[i]),
            opt.kind || 1
          )
        );
      }
      rows.push(row);
    }
    for (let i = 0; i < rows.length - 1; i++) {
      for (let k = 0; k < seg; k++) {
        const a = rows[i][k];
        const b = rows[i][k + 1];
        const c = rows[i + 1][k];
        const d = rows[i + 1][k + 1];
        s.so.push(a, c, b, b, c, d);
      }
    }
  };
  // 葉の札。c:中心 n:向き cell:絵 nf(p):量感のある法線
  const uvOf = i => {
    const e = 1.5 / 1024;
    return [(i % 4) / 4 + e, (i >> 2) / 4 + e, 1 / 4 - 2 * e];
  };
  const card = (s, c, n, w, h, cell, roll, nf, ao, tint, ph, sway, pivotY = 0.5) => {
    n = nrm(n);
    const x = nrm(cross(Math.abs(n[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0], n));
    const y = cross(n, x);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const X1 = [0, 1, 2].map(i => x[i] * cr + y[i] * sr);
    const Y1 = [0, 1, 2].map(i => y[i] * cr - x[i] * sr);
    const [u0, v0, du] = uvOf(cell);
    const id = [];
    const my = (0.5 - (1 - pivotY)) * h;
    const mid = [0, 1, 2].map(i => c[i] + Y1[i] * my);
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const fx = (a - 0.5) * w;
      const fy = (1 - b - (1 - pivotY)) * h;
      const p = [0, 1, 2].map(i => c[i] + X1[i] * fx + Y1[i] * fy);
      const q = nf ? nf(p) : n;
      id.push(
        vtx(
          s,
          p[0],
          p[1],
          p[2],
          q[0],
          q[1],
          q[2],
          typeof ao === 'function' ? ao(p) : ao,
          u0 + a * du,
          v0 + b * du,
          tint,
          ph,
          sway(p),
          0,
          mid
        )
      );
    }
    s.ix.push(id[0], id[2], id[1], id[0], id[3], id[2]);
  };
  // 樹冠の芯: 札の奥をふさぐ暗い塊。向こう側の札を隠すので描く量が減り、量感も出る
  const ICO = (() => {
    const t = (1 + Math.sqrt(5)) / 2;
    const V = [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ].map(nrm);
    const F = [
      [0, 11, 5],
      [0, 5, 1],
      [0, 1, 7],
      [0, 7, 10],
      [0, 10, 11],
      [1, 5, 9],
      [5, 11, 4],
      [11, 10, 2],
      [10, 7, 6],
      [7, 1, 8],
      [3, 9, 4],
      [3, 4, 2],
      [3, 2, 6],
      [3, 6, 8],
      [3, 8, 9],
      [4, 9, 5],
      [2, 4, 11],
      [6, 2, 10],
      [8, 6, 7],
      [9, 8, 1],
    ];
    return { V, F };
  })();
  const OCT = {
    V: [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ],
    F: [
      [2, 4, 0],
      [2, 0, 5],
      [2, 5, 1],
      [2, 1, 4],
      [3, 0, 4],
      [3, 5, 0],
      [3, 1, 5],
      [3, 4, 1],
    ],
  };
  // lod: いちばん粗い段だけ八面体で済ませる(中間の段で使うと、葉の間からひし形が見える)
  const core = (s, c, rx, ry, nf, ao, tint, ph, sway, lod = 0) => {
    const E = lod > 1 ? OCT : ICO;
    if (lod === 1) {
      rx *= 0.94;
      ry *= 0.94;
    }
    const id = E.V.map(v => {
      const p = [c[0] + v[0] * rx, c[1] + v[1] * ry, c[2] + v[2] * rx];
      const n = nf ? nf(p) : v;
      return vtx(s, p[0], p[1], p[2], n[0], n[1], n[2], ao(p), p[0] * 0.4, p[1] * 0.4, tint, ph, sway(c), 0.5, c);
    });
    for (const f of E.F) s.so.push(id[f[0]], id[f[1]], id[f[2]]);
  };
  const finish = (s, meta) => {
    const n = s.p.length / 3;
    const nr = new Int8Array(n * 4);
    const c = new Uint8Array(n * 4);
    let mx = 0;
    let my = 0;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 4; k++) {
        nr[i * 4 + k] = clamp(s.n[i * 4 + k] * 127, -127, 127);
        c[i * 4 + k] = clamp(s.c[i * 4 + k] * 255, 0, 255);
      }
      mx = Math.max(mx, Math.hypot(s.p[i * 3], s.p[i * 3 + 2]));
      my = Math.max(my, s.p[i * 3 + 1]);
    }
    const ix = s.so.concat(s.ix);
    return {
      pos: new Float32Array(s.p),
      nrm: nr,
      uv: new Float32Array(s.u),
      col: c,
      ctr: new Float32Array(s.q),
      index: n > 65535 ? new Uint32Array(ix) : new Uint16Array(ix),
      solid: s.so.length,
      radius: mx,
      height: my,
      ...meta,
    };
  };

  // ---- 広葉樹 ----
  // trunk:枝下の高さ r:幹の太さ limbs/limbL/spread:大枝 sub/subL:小枝 puff:葉のかたまりの半径 cards/size:札の数と大きさ
  // leader:主軸の伸び wob:くねり flat:樹冠の縦の比 along:幹に沿って枝を出す割合 col:[若葉,深い葉] strands:垂れ枝
  const SPEC = {
    oak: {
      trunk: 2.7,
      r: 0.38,
      limbs: 5,
      limbL: 2.6,
      spread: 1.0,
      sub: 3,
      subL: 1.4,
      puff: 1.18,
      cards: 30,
      size: 0.86,
      cells: [0],
      leader: 1.8,
      wob: 0.34,
      col: ['#93a94c', '#4c7038'],
      bark: '#8b7762',
      flat: 0.8,
    },
    maple: {
      trunk: 1.9,
      r: 0.27,
      limbs: 5,
      limbL: 2.0,
      spread: 1.05,
      sub: 3,
      subL: 1.1,
      puff: 0.92,
      cards: 26,
      size: 0.84,
      cells: [1],
      leader: 1.7,
      wob: 0.42,
      col: ['#d8923c', '#9c4a22'],
      bark: '#75665c',
      flat: 0.86,
    },
    birch: {
      trunk: 3.6,
      r: 0.16,
      limbs: 9,
      limbL: 1.35,
      spread: 0.7,
      sub: 2,
      subL: 0.75,
      puff: 0.7,
      cards: 17,
      size: 0.7,
      cells: [2],
      leader: 3.2,
      wob: 0.16,
      col: ['#b4bd5c', '#71934a'],
      bark: '#e3ded2',
      flat: 1.05,
      along: 0.62,
    },
    giant: {
      trunk: 6.2,
      r: 0.92,
      limbs: 6,
      limbL: 4.3,
      spread: 1.05,
      sub: 3,
      subL: 2.4,
      puff: 2.05,
      cards: 34,
      size: 1.35,
      cells: [0, 6],
      leader: 3.4,
      wob: 0.4,
      col: ['#8aa446', '#3f6b30'],
      bark: '#7d6d58',
      flat: 0.72,
      flare: 1.15,
      flareK: 0.75,
      moss: 1,
    },
    blossom: {
      trunk: 1.7,
      r: 0.26,
      limbs: 5,
      limbL: 2.2,
      spread: 1.18,
      sub: 3,
      subL: 1.25,
      puff: 0.98,
      cards: 26,
      size: 0.8,
      cells: [7],
      leader: 1.4,
      wob: 0.6,
      col: ['#c9b58e', '#8f8a5c'],
      bark: '#5d4c4a',
      flat: 0.66,
      bloom: 3,
    },
    moon: {
      trunk: 2.6,
      r: 0.3,
      limbs: 5,
      limbL: 2.5,
      spread: 1.1,
      sub: 3,
      subL: 1.35,
      puff: 1.05,
      cards: 26,
      size: 0.82,
      cells: [7, 7, 2],
      leader: 1.6,
      wob: 0.46,
      col: ['#9fb0dc', '#5f78b8'],
      bark: '#8f8ba6',
      flat: 0.66,
      bloom: 1,
    },
    olive: {
      trunk: 1.2,
      r: 0.3,
      limbs: 4,
      limbL: 1.5,
      spread: 1.0,
      sub: 3,
      subL: 0.95,
      puff: 0.76,
      cards: 22,
      size: 0.66,
      cells: [2],
      leader: 1.1,
      wob: 0.85,
      col: ['#b3ba94', '#6d7c5e'],
      bark: '#93877a',
      flat: 0.84,
    },
    dead: {
      trunk: 2.6,
      r: 0.29,
      limbs: 5,
      limbL: 2.4,
      spread: 0.85,
      sub: 3,
      subL: 1.4,
      puff: 0,
      cards: 0,
      size: 0,
      cells: [0],
      leader: 2.0,
      wob: 0.62,
      col: ['#7ea33c', '#4c7d2c'],
      bark: '#94897c',
      flat: 1,
    },
    willow: {
      trunk: 2.5,
      r: 0.44,
      limbs: 6,
      limbL: 2.6,
      spread: 1.0,
      sub: 2,
      subL: 1.6,
      puff: 0.95,
      cards: 10,
      size: 0.95,
      cells: [2],
      leader: 1.2,
      wob: 0.45,
      col: ['#a9b050', '#6d803a'],
      bark: '#6f6350',
      flat: 0.7,
      strands: 8,
    },
  };
  // 個体ごとの体つき: 横に広い老木 / 背の高い若木 / 片寄って段のある木
  const FORM = {
    oak: [
      {},
      { trunk: 3.3, leader: 3.4, limbs: 7, limbL: 1.9, spread: 0.78, r: 0.31, puff: 1.02, flat: 1.2, along: 0.52, cards: 26 },
      { trunk: 1.9, leader: 1.3, limbs: 6, limbL: 3.1, spread: 1.2, wob: 0.55, puff: 1.1, flat: 0.62, cards: 28, r: 0.46 },
    ],
    maple: [{}, { trunk: 2.4, leader: 2.4, limbL: 1.6, spread: 0.85, flat: 1.1, along: 0.45, limbs: 6 }],
    birch: [{}, { trunk: 3.0, leader: 2.3, limbs: 7, wob: 0.3, limbL: 1.5 }],
    giant: [{}, { trunk: 7.4, leader: 2.4, limbL: 5.0, wob: 0.6, r: 1.08 }],
  };
  TG.broadleaf = (name, seed, lod) => {
    const S = { ...SPEC[name], ...((FORM[name] || [])[Math.floor(seed / 3)] || {}) };
    const r = N.rng(seed * 131 + 7);
    const s = Shape();
    const R = (a, b) => a + (b - a) * r();
    const puffs = [];
    const H = S.trunk + S.leader + S.limbL * 0.7 + S.puff;
    const sw = p => clamp(p[1] / H, 0, 1) ** 1.6;
    const grow = (p, d, len, r0, r1, n, bend, trop) => {
      const pts = [p.slice()];
      const rs = [r0];
      let q = p.slice();
      let v = nrm(d);
      for (let i = 1; i <= n; i++) {
        v = nrm([v[0] + R(-bend, bend), v[1] + R(-bend, bend) * 0.6 + trop, v[2] + R(-bend, bend)]);
        q = [q[0] + (v[0] * len) / n, q[1] + (v[1] * len) / n, q[2] + (v[2] * len) / n];
        pts.push(q);
        rs.push(r0 + (r1 - r0) * Math.pow(i / n, 0.85));
      }
      return { pts, rs, dir: v, end: q };
    };
    const at = (b, t) => {
      const f = t * (b.pts.length - 1);
      const i = Math.min(b.pts.length - 2, Math.floor(f));
      const g = f - i;
      return {
        p: [0, 1, 2].map(k => b.pts[i][k] + (b.pts[i + 1][k] - b.pts[i][k]) * g),
        r: b.rs[i] + (b.rs[i + 1] - b.rs[i]) * g,
      };
    };
    const aoW = p => clamp(1.12 - Math.max(0, p[1] - S.trunk * 0.75) * (0.3 / Math.max(1, S.puff)), 0.42, 1);
    const seg = lod === 2 ? [4, 3, 0] : lod ? [6, 3, 0] : [S.r > 0.6 ? 14 : 9, 5, 4]; // lod2 は影専用
    const tr = grow(
      [0, -0.3, 0],
      [R(-0.12, 0.12), 1, R(-0.12, 0.12)],
      S.trunk + S.leader + 0.3,
      S.r,
      S.r * 0.24,
      lod === 2 ? 3 : lod ? 5 : 10,
      S.wob * 0.34,
      0.1
    );
    tube(s, tr.pts, tr.rs, seg[0], sw, {
      flare: S.flare || 0.62,
      flareK: S.flareK || 2.6,
      lobes: 3 + (seed % 3),
      ao: aoW,
      ph: 0.2,
    });
    if (S.puff) puffs.push({ c: tr.end, r: S.puff * 0.95 });
    const base = S.along ? S.trunk * (1 - S.along) + 0.6 : S.trunk;
    for (let i = 0; i < S.limbs; i++) {
      const u = i / Math.max(1, S.limbs - 1);
      const h = S.along ? base + (S.trunk + S.leader * 0.72 - base) * u : S.trunk * R(0.8, 1.02) + S.leader * 0.3 * u;
      const o = at(tr, Math.min(0.96, (h + 0.3) / (S.trunk + S.leader + 0.3)));
      const a = i * GA + seed + R(-0.35, 0.35);
      const el = S.along ? 0.55 + 0.25 * u : 0.42 + 0.34 * u + R(-0.1, 0.1);
      const L = S.limbL * (S.along ? 1 - 0.45 * u : 1 - 0.16 * u) * R(0.82, 1.18);
      const d = [Math.cos(a) * S.spread, el, Math.sin(a) * S.spread];
      const lb = grow(
        o.p,
        d,
        L,
        Math.min(o.r * 0.78, S.r * 0.56),
        S.r * 0.14,
        lod === 2 ? 2 : lod ? 3 : 5,
        S.wob * 0.5,
        name === 'willow' ? 0.02 : 0.09
      );
      if (lod < 2 || i < 4) tube(s, lb.pts, lb.rs, seg[1], sw, { ao: aoW, ph: u });
      if (S.puff) puffs.push({ c: lb.end, r: S.puff * R(0.88, 1.12) });
      for (let k = 0; k < S.sub; k++) {
        const f = 0.42 + (0.5 * (k + 0.5)) / S.sub;
        const q = at(lb, f);
        const b = a + (k % 2 ? 1 : -1) * R(0.65, 1.15);
        const sb = grow(
          q.p,
          [Math.cos(b) * 0.95, R(0.2, 0.85), Math.sin(b) * 0.95],
          S.subL * R(0.8, 1.2),
          q.r * 0.62,
          0.018,
          lod ? 1 : 3,
          S.wob * 0.6,
          0.06
        );
        if (seg[2]) tube(s, sb.pts, sb.rs, seg[2], sw, { ao: aoW, ph: f });
        if (S.puff) puffs.push({ c: sb.end, r: S.puff * R(0.7, 1.0) });
        else if (!lod) {
          for (let z = 0; z < 2; z++) {
            const w = at(sb, 0.5 + 0.4 * z);
            const tb = grow(
              w.p,
              [Math.cos(b + z * 2 - 1), R(0.1, 0.9), Math.sin(b + z * 2 - 1)],
              0.7,
              w.r * 0.7,
              0.008,
              2,
              0.4,
              0.05
            );
            tube(s, tb.pts, tb.rs, 3, sw, { ph: f });
          }
        }
      }
    }
    if (S.puff) crown(s, puffs, S, lod, r, sw);
    if (S.moss && lod === 0) {
      // 苔の房が大枝から垂れる
      for (const p of puffs.slice(1, 9)) {
        const a = R(0, 6.283);
        const L = R(1.2, 2.4);
        const x = p.c[0] * 0.55 + Math.cos(a) * 0.3;
        const z = p.c[2] * 0.55 + Math.sin(a) * 0.3;
        card(
          s,
          [x, p.c[1] - p.r * 0.35, z],
          [Math.cos(a), 0, Math.sin(a)],
          0.9,
          L,
          4,
          0,
          () => nrm([Math.cos(a), 0.5, Math.sin(a)]),
          0.5,
          r(),
          r(),
          v => 0.3 + 0.2 * (p.c[1] - v[1]),
          0
        );
      }
    }
    return finish(s, { name, leafA: S.col[0], leafB: S.col[1], bark: S.bark, bloom: S.bloom || 0 });
  };
  // 葉のかたまりの集まりに、芯と札を付ける
  const crown = (s, puffs, S, lod, r, sw) => {
    const R = (a, b) => a + (b - a) * r();
    const cc = [0, 0, 0];
    for (const p of puffs) for (let k = 0; k < 3; k++) cc[k] += p.c[k] / puffs.length;
    cc[1] -= S.puff * 0.25;
    const flat = S.flat;
    let cr = 0;
    for (const p of puffs) cr = Math.max(cr, Math.hypot(p.c[0] - cc[0], (p.c[1] - cc[1]) / flat, p.c[2] - cc[2]) + p.r * 0.8);
    const wil = !!S.strands;
    for (const p of puffs) {
      const n = Math.max(3, Math.round(S.cards * (lod === 2 ? 0.1 : lod ? 0.34 : 1)));
      const kz = lod === 2 ? 1.9 : lod ? 1.55 : 1;
      const ph0 = r();
      const t0 = r();
      const nf = v =>
        nrm([
          (v[0] - p.c[0]) / p.r + ((v[0] - cc[0]) / cr) * 0.85,
          (v[1] - p.c[1]) / p.r + ((v[1] - cc[1]) / cr) * 0.85 + 0.3,
          (v[2] - p.c[2]) / p.r + ((v[2] - cc[2]) / cr) * 0.85,
        ]);
      const ao = v => {
        const e = Math.hypot(v[0] - cc[0], (v[1] - cc[1]) / flat, v[2] - cc[2]) / cr;
        const lo = (v[1] - p.c[1]) / p.r;
        const hi = (v[1] - cc[1]) / (cr * flat);
        return clamp(0.26 + 0.64 * N.smooth(0.3, 1.0, e) + 0.17 * lo + 0.16 * hi, 0.24, 1);
      };
      if (!wil)
        core(s, [p.c[0], p.c[1] - p.r * 0.04, p.c[2]], p.r * 0.8, p.r * 0.7, nf, v => ao(v) * 0.7, t0 * 0.5, ph0, sw, lod);
      for (let i = 0; i < n; i++) {
        const y = 1 - ((i + 0.5) / n) * 1.78;
        const q = Math.sqrt(Math.max(0, 1 - y * y));
        const a = i * GA + ph0 * 6;
        const dr = [Math.cos(a) * q, y, Math.sin(a) * q];
        const rr = p.r * (lod ? 0.78 : R(0.74, 1.0));
        const c = [p.c[0] + dr[0] * rr, p.c[1] + dr[1] * rr * 0.86, p.c[2] + dr[2] * rr];
        // ほかのかたまりに埋もれた札は見えないので作らない
        if (puffs.some(o => o !== p && dist3(o.c, c) < o.r * 0.66)) continue;
        const face = [dr[0] + R(-0.5, 0.5), dr[1] + R(-0.35, 0.5), dr[2] + R(-0.5, 0.5)];
        const sz = S.size * kz * R(0.82, 1.2);
        card(s, c, face, sz, sz, S.cells[Math.floor(r() * S.cells.length)], R(0, 6.283), nf, ao, t0 * 0.55 + r() * 0.45, ph0, sw);
      }
      if (!wil) continue;
      for (let i = 0; i < S.strands * (lod ? 0.45 : 1); i++) {
        // 柳の垂れ枝
        const a = R(0, 6.283);
        const q = p.r * R(0.4, 1.1);
        const x = p.c[0] + Math.cos(a) * q;
        const z = p.c[2] + Math.sin(a) * q;
        const L = Math.min(p.c[1] - 0.5, R(1.8, 3.2));
        const nn = nrm([x - cc[0], 0.25, z - cc[2]]);
        card(
          s,
          [x, p.c[1] + 0.1, z],
          [Math.cos(a), 0, Math.sin(a)],
          R(0.8, 1.2) * (lod ? 1.5 : 1),
          L,
          4,
          0,
          () => nn,
          v => 0.55 + 0.4 * (1 - (p.c[1] - v[1]) / L),
          r(),
          r(),
          v => Math.min(1, 0.25 + (p.c[1] - v[1]) * 0.24),
          0
        );
      }
    }
  };
  // 糸杉: 炎のような細い柱
  TG.cypress = (name, seed, lod) => {
    const r = N.rng(seed * 71 + 5);
    const R = (a, b) => a + (b - a) * r();
    const s = Shape();
    const H = 7.4 + (seed % 4) * 0.8;
    const W = 0.86 + 0.12 * (seed % 3);
    const sw = p => clamp(p[1] / H, 0, 1) ** 2;
    const wid = t => W * Math.pow(Math.sin(Math.PI * Math.pow(clamp(t, 0, 1), 0.62)), 0.75) * (1 - 0.25 * t) + 0.03;
    tube(
      s,
      [
        [0, -0.25, 0],
        [0, 0.6, 0],
        [0, H * 0.8, 0],
      ],
      [0.2, 0.15, 0.03],
      5,
      sw,
      {}
    );
    const nf = v => nrm([v[0] * 1.6, 0.28 + 0.4 * (v[1] / H), v[2] * 1.6]);
    // 芯: 細長い塊を三つ重ねる
    for (const [t, h, k] of [
      [0.26, 0.27, 0.86],
      [0.52, 0.26, 0.84],
      [0.78, 0.2, 0.8],
    ])
      core(s, [0, 0.35 + t * (H - 0.4), 0], wid(t) * k, h * H, nf, () => 0.5, 0.15, 0.3, sw, 0);
    const n = lod === 2 ? 30 : lod ? 72 : 300;
    for (let i = 0; i < n; i++) {
      const t = Math.pow((i + 0.5) / n, 0.92);
      const a = i * GA;
      const w = wid(t) * R(0.74, 1.02);
      const c = [Math.cos(a) * w, 0.35 + t * (H - 0.45), Math.sin(a) * w];
      // 糸杉の葉は、炎のように上へ立つ細い房。針葉の枝の絵を立てて重ねる
      const sz = (lod === 2 ? 1.3 : lod ? 1.05 : R(0.52, 0.8)) * (1 - 0.38 * t);
      card(
        s,
        [c[0], c[1] + sz * 0.25, c[2]],
        [Math.cos(a) + R(-0.35, 0.35), R(0.05, 0.3), Math.sin(a) + R(-0.35, 0.35)],
        sz * (lod ? 0.85 : 0.58), // 細く引きのばすほど、小枝が炎のように立つ
        sz * 2.1,
        3,
        R(-0.16, 0.16),
        nf,
        0.5 + 0.45 * r(),
        r(),
        r(),
        sw
      );
    }
    return finish(s, { name, leafA: '#7f9a5c', leafB: '#3c5c40', bark: '#6b5a48', bloom: 0 });
  };
  // ---- 針葉樹。杉(cedar)は枝下の長い大木 ----
  const CONIFER = {
    pine: { H: 8.8, dH: 1.5, r: 0.27, y0: 0.11, L: 2.35, n: 150, fall: 0.3, a: '#6a8a52', b: '#365643', bark: '#6b5340' },
    cedar: { H: 17, dH: 2.2, r: 0.62, y0: 0.4, L: 3.7, n: 180, fall: 0.44, a: '#64886a', b: '#26493f', bark: '#6d5548', moss: 1 },
  };
  TG.pine = (name, seed, lod) => {
    const K = CONIFER[name];
    const r = N.rng(seed * 57 + 3);
    const R = (a, b) => a + (b - a) * r();
    const s = Shape();
    const H = K.H + (seed % 3) * K.dH * 0.5;
    const sw = p => clamp(p[1] / H, 0, 1) ** 1.8;
    const pts = [];
    const rs = [];
    const n = lod ? 5 : 9;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([Math.sin(t * 3 + seed) * 0.1 * t, -0.3 + t * (H + 0.1), Math.cos(t * 2.3 + seed) * 0.1 * t]);
      rs.push(K.r * (1 - t) + 0.018);
    }
    tube(s, pts, rs, lod ? 5 : K.r > 0.5 ? 12 : 8, sw, {
      flare: K.r > 0.5 ? 0.9 : 0.55,
      flareK: K.r > 0.5 ? 1.1 : 2.6,
      lobes: 4,
      ao: p => (p[1] < H * K.y0 ? 0.95 : 0.55),
    });
    // 芯: 枝の奥の暗がり
    const ph0 = r();
    const nc = 5;
    for (let i = 0; i < nc; i++) {
      const t = (i + 0.35) / nc;
      const y = H * (K.y0 + 0.05 + (0.84 - K.y0) * t);
      const q = K.L * 0.42 * Math.pow(1 - t, 0.85) + 0.1;
      core(s, [0, y, 0], q, ((H * (0.9 - K.y0)) / nc) * 0.62, null, () => 0.34, 0.2, ph0, sw, lod);
    }
    const nb = lod === 2 ? 28 : lod ? 54 : K.n;
    const [u0, v0, du] = uvOf(3);
    for (let i = 0; i < nb; i++) {
      const t = (i + 0.5) / nb;
      const y = H * (K.y0 + (0.985 - K.y0) * Math.pow(t, 0.86)) + R(-0.1, 0.1);
      const L = (K.L * Math.pow(1 - t, 0.78) + 0.34) * R(0.72, 1.18);
      const a = i * GA + R(-0.35, 0.35);
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const el = K.fall * t - K.fall * (1 - t) + R(-0.1, 0.1);
      const tint = r();
      const ph = r();
      const wd = (L * 0.72 + 0.34) * (lod ? 1.35 : 1);
      const ax = nrm([dx, el, dz]);
      const side = nrm(cross(ax, [0, 1, 0]));
      const nup = nrm(cross(side, ax));
      const cm = [ax[0] * L * 0.55, y + ax[1] * L * 0.55, ax[2] * L * 0.55];
      // 枝ごとに、尾根のように折れて垂れる二枚の札
      for (const sg of lod ? [0] : [-1, 1]) {
        const id = [];
        for (const [u, v] of sg === 0
          ? [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ]
          : sg < 0
            ? [
                [0, 0],
                [0.5, 0],
                [0.5, 1],
                [0, 1],
              ]
            : [
                [0.5, 0],
                [1, 0],
                [1, 1],
                [0.5, 1],
              ]) {
          const f = (u - 0.5) * wd;
          const al = (1 - v) * L * 1.06;
          const drop =
            -Math.abs(f) * (sg ? 0.8 : 0) - K.fall * 0.9 * (1 - v) * (1 - v) * L + (lod ? f * 0.55 * (i % 2 ? 1 : -1) : 0);
          const p = [
            ax[0] * al + side[0] * f + nup[0] * drop,
            y + ax[1] * al + side[1] * f + nup[1] * drop,
            ax[2] * al + side[2] * f + nup[2] * drop,
          ];
          const e = al / (L * 1.06);
          const q = nrm([
            (p[0] / K.L) * 1.6 + dx * 0.35,
            0.5 + 0.3 * t - (sg ? Math.abs(f) * 0.3 : 0),
            (p[2] / K.L) * 1.6 + dz * 0.35,
          ]);
          id.push(
            vtx(
              s,
              p[0],
              p[1],
              p[2],
              q[0],
              q[1],
              q[2],
              Math.min(1, 0.22 + 0.68 * Math.pow(e, 0.8) + 0.12 * t),
              u0 + u * du,
              v0 + v * du,
              tint,
              ph,
              Math.min(1, sw(p) + 0.2 * e),
              0,
              cm
            )
          );
        }
        s.ix.push(id[0], id[2], id[1], id[0], id[3], id[2]);
      }
      if (K.moss && !lod && i % 4 === 0 && t < 0.7) {
        const f = R(0.4, 0.9);
        card(
          s,
          [ax[0] * L * f, y + ax[1] * L * f - 0.2, ax[2] * L * f],
          [side[0], 0, side[2]],
          R(0.7, 1.1),
          R(1.4, 2.8),
          4,
          0,
          () => nrm([dx, 0.4, dz]),
          0.55,
          r(),
          r(),
          v => sw(v) + 0.1,
          0
        );
      }
    }
    for (let i = 0; i < 3; i++)
      card(
        s,
        [0, H + 0.15, 0],
        [Math.cos(i * 2.09), 0.1, Math.sin(i * 2.09)],
        0.7,
        1.3,
        3,
        0,
        v => nrm([v[0], 0.8, v[2]]),
        1,
        0.5,
        0.5,
        () => 1
      );
    return finish(s, { name, flatCards: 1, leafA: K.a, leafB: K.b, bark: K.bark, bloom: 0 });
  };
  // ---- 椰子 ----
  TG.palm = (name, seed, lod) => {
    const r = N.rng(seed * 43 + 9);
    const R = (a, b) => a + (b - a) * r();
    const s = Shape();
    const H = 5.6 + (seed % 5) * 0.55;
    const bend = R(0.7, 1.7);
    const an = R(0, 6.283);
    const sw = p => clamp(p[1] / H, 0, 1) ** 2;
    const pts = [];
    const rs = [];
    const n = lod ? 5 : 9;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const o = bend * t * t;
      pts.push([Math.cos(an) * o, -0.25 + t * (H + 0.25), Math.sin(an) * o]);
      rs.push(0.19 - 0.08 * t);
    }
    tube(s, pts, rs, lod ? 5 : 8, sw, { flare: 0.6, flareK: 2.2, lobes: 3 });
    const top = pts[n];
    for (let i = 0; i < 4; i++)
      core(
        s,
        [top[0] + Math.cos(i * 1.7) * 0.17, top[1] - 0.16, top[2] + Math.sin(i * 1.7) * 0.17],
        0.12,
        0.14,
        null,
        () => 0.7,
        0.9,
        0,
        sw
      );
    const [u0, v0, du] = uvOf(5);
    const nf = lod === 2 ? 8 : lod ? 11 : 16;
    for (let i = 0; i < nf; i++) {
      const a = i * GA;
      const lift = 1 - (i / nf) * 1.35;
      const L = R(2.4, 3.1);
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const m = lod ? 3 : 5;
      const ph = r();
      const ti = r();
      let prev = null;
      for (let k = 0; k <= m; k++) {
        const t = k / m;
        const out = L * t * (0.95 - 0.12 * t);
        const y = top[1] + L * (lift * 0.55 * t - 0.72 * t * t);
        const c = [top[0] + dx * out, y, top[2] + dz * out];
        const id = [];
        for (const e of [-1, 0, 1]) {
          const f = e * 0.46;
          const p = [c[0] - dz * f, y - Math.abs(e) * 0.2, c[2] + dx * f];
          id.push(
            vtx(
              s,
              p[0],
              p[1],
              p[2],
              dx * 0.35 - dz * e * 0.4,
              0.85,
              dz * 0.35 + dx * e * 0.4,
              0.55 + 0.45 * t,
              u0 + (e * 0.5 + 0.5) * du,
              v0 + (1 - t) * du,
              ti,
              ph,
              sw(top) * 0.5 + 0.5 * t,
              0,
              [top[0] + dx * L * 0.5, y, top[2] + dz * L * 0.5]
            )
          );
        }
        if (prev) for (const q of [0, 1]) s.ix.push(prev[q], prev[q + 1], id[q], id[q], prev[q + 1], id[q + 1]);
        prev = id;
      }
    }
    return finish(s, { name, flatCards: 1, leafA: '#9cb04e', leafB: '#54803c', bark: '#a08a6c', bloom: 0 });
  };
  // ---- 竹の株立ち ----
  TG.bamboo = (name, seed, lod) => {
    const r = N.rng(seed * 37 + 13);
    const R = (a, b) => a + (b - a) * r();
    const s = Shape();
    const nC = lod === 2 ? 4 : 7;
    for (let i = 0; i < nC; i++) {
      const a = i * GA;
      const d = 0.25 + 0.75 * Math.sqrt(i / nC);
      const H = R(7.2, 10.4);
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const b = R(0.5, 1.5);
      const ba = a + R(-0.6, 0.6);
      const sw = p => clamp(p[1] / H, 0, 1) ** 2;
      const at = t => [x + Math.cos(ba) * b * t ** 2.6, -0.2 + (H + 0.2) * t - 0.5 * b * t ** 5, z + Math.sin(ba) * b * t ** 2.6];
      const m = lod ? 4 : 7;
      const pts = [];
      const rs = [];
      for (let k = 0; k <= m; k++) {
        pts.push(at(k / m));
        rs.push(0.062 * (1 - 0.8 * (k / m)));
      }
      tube(s, pts, rs, lod ? 3 : 6, sw, { tint: r(), ph: r() });
      const nl = lod === 2 ? 5 : lod ? 9 : 20;
      for (let k = 0; k < nl; k++) {
        const t = 0.4 + (0.6 * (k + 0.5)) / nl;
        const p = at(t);
        const q = k * GA + i;
        const sz = R(0.9, 1.35) * (lod ? 1.4 : 1) * (1.15 - 0.35 * t);
        const c = [p[0] + Math.cos(q) * sz * 0.34, p[1] - 0.12, p[2] + Math.sin(q) * sz * 0.34];
        card(
          s,
          c,
          [Math.cos(q + 1.3), 0.25, Math.sin(q + 1.3)],
          sz,
          sz,
          10,
          R(-0.3, 0.3),
          v => nrm([(v[0] - p[0]) * 0.8 + v[0] * 0.4, 0.75, (v[2] - p[2]) * 0.8 + v[2] * 0.4]),
          0.55 + 0.45 * t,
          r(),
          r(),
          sw
        );
      }
    }
    return finish(s, { name, leafA: '#a9b45a', leafB: '#56773c', bark: '#8c9c55', birch: 2, bloom: 0 });
  };
  // ---- 茂み・下草 ----
  TG.bush = (name, seed, lod) => {
    const r = N.rng(seed * 91 + 11);
    const R = (a, b) => a + (b - a) * r();
    const s = Shape();
    const P = [];
    const k = 5 + (seed % 2);
    for (let i = 0; i < k; i++) {
      const a = (i / k) * 6.283 + R(-0.3, 0.3);
      const d = i === 0 ? 0 : R(0.38, 0.58);
      P.push({ c: [Math.cos(a) * d, R(0.4, 0.56) + (i === 0 ? 0.26 : 0), Math.sin(a) * d], r: R(0.44, 0.56) });
    }
    const fl = name === 'bushf';
    const mo = name === 'bushm';
    const sw = v => Math.max(0, v[1]) * 0.22;
    for (const p of P) {
      const n = lod === 2 ? 3 : lod ? 6 : 15;
      const ph = r();
      const t0 = r();
      const nf = v =>
        nrm([(v[0] - p.c[0]) / p.r + v[0] * 0.7, (v[1] - p.c[1]) / p.r + 0.55 + v[1] * 0.3, (v[2] - p.c[2]) / p.r + v[2] * 0.7]);
      const ao = v => clamp(0.1 + v[1] * 0.72 + (0.22 * (v[1] - p.c[1])) / p.r, 0.16, 1);
      core(s, p.c, p.r * 0.78, p.r * 0.76, nf, v => ao(v) * 0.7, t0 * 0.5, ph, sw, lod);
      for (let i = 0; i < n; i++) {
        const y = 1 - ((i + 0.5) / n) * 1.45;
        const q = Math.sqrt(Math.max(0, 1 - y * y));
        const a = i * GA + ph * 6;
        const d = [Math.cos(a) * q, y, Math.sin(a) * q];
        const rr = p.r * R(0.72, 1);
        const c = [p.c[0] + d[0] * rr, Math.max(0.1, p.c[1] + d[1] * rr * 0.9), p.c[2] + d[2] * rr];
        const sz = R(0.48, 0.66) * (lod === 2 ? 2 : lod ? 1.6 : 1);
        const ce = (fl && r() < 0.34) || (mo && r() < 0.5) ? 7 : 6;
        card(
          s,
          c,
          [d[0] + R(-0.5, 0.5), d[1] + R(-0.3, 0.5), d[2] + R(-0.5, 0.5)],
          sz,
          sz,
          ce,
          R(0, 6.283),
          nf,
          ao,
          t0 * 0.5 + r() * 0.5,
          ph,
          sw
        );
      }
    }
    return finish(s, {
      name,
      leafA: mo ? '#a8bfe0' : '#8aa24e',
      leafB: mo ? '#7088b8' : '#4b6d3b',
      bark: '#6b5340',
      bloom: mo ? 2 : fl ? 3 : 0,
    });
  };
  // 穂の群れ: 香草(bushl)と薄(pampas)
  TG.plumes = (name, seed, lod) => {
    const r = N.rng(seed * 29 + 3);
    const R = (a, b) => a + (b - a) * r();
    const s = Shape();
    const lav = name === 'bushl';
    const n = (lav ? 26 : 13) >> (lod ? 1 : 0);
    const H = lav ? 0.62 : 2.1;
    for (let i = 0; i < n; i++) {
      const a = i * GA;
      const d = (lav ? 0.62 : 0.34) * Math.sqrt((i + 0.5) / n);
      const h = H * R(0.78, 1.15);
      const tilt = d * (lav ? 0.55 : 0.9);
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const nn = nrm([x * 0.6, 0.9, z * 0.6]);
      card(
        s,
        [x, 0, z],
        [Math.cos(a + 1.2) * 0.9, tilt, Math.sin(a + 1.2) * 0.9],
        (lav ? 0.2 : 0.62) * R(0.8, 1.2) * (lod ? 1.5 : 1),
        h,
        15,
        0,
        () => nn,
        v => clamp(0.3 + (0.8 * v[1]) / H, 0, 1),
        r(),
        r(),
        v => (v[1] / H) ** 2 * (lav ? 0.12 : 0.4),
        1
      );
    }
    for (let i = 0; i < (lav ? 5 : 7); i++) {
      const a = i * 1.1;
      card(
        s,
        [Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1],
        [Math.cos(a), 0.05, Math.sin(a)],
        lav ? 1.0 : 1.5,
        lav ? 0.42 : 1.35,
        11,
        0,
        () => [Math.cos(a) * 0.3, 0.9, Math.sin(a) * 0.3],
        v => clamp(0.25 + v[1], 0, 1),
        r(),
        r(),
        v => v[1] * 0.15,
        1
      );
    }
    return finish(s, {
      name,
      flatCards: 1,
      leafA: lav ? '#96a070' : '#b9b47a',
      leafB: lav ? '#647552' : '#7d8a56',
      bark: '#6b5340',
      bloom: lav ? 4 : 5,
    });
  };
  // 茸: 傘の裏が淡く光る
  TG.shroom = (name, seed, lod) => {
    const r = N.rng(seed * 19 + 1);
    const s = Shape();
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = i * GA;
      const d = i ? 0.24 + 0.3 * r() : 0;
      const h = i ? 0.22 + 0.4 * r() : 0.95;
      const w = i ? 0.12 + 0.18 * r() : 0.52;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const lx = x * 0.25;
      const lz = z * 0.25;
      const no = () => 0;
      tube(
        s,
        [
          [x, -0.05, z],
          [x + lx * 0.4, h * 0.5, z + lz * 0.4],
          [x + lx, h, z + lz],
        ],
        [w * 0.2, w * 0.13, w * 0.12],
        lod ? 4 : 7,
        no,
        { ao: p => clamp(0.4 + p[1], 0, 1), tint: 0.9 }
      );
      const c = [x + lx, h, z + lz];
      const prof = [
        [0.12, -0.02],
        [0.98, -0.1],
        [1.0, 0.0],
        [0.8, 0.26],
        [0.42, 0.44],
        [0.02, 0.5],
      ];
      const seg = lod ? 7 : 12;
      const rows = prof.map(([q, y], k) =>
        Array.from({ length: seg + 1 }, (_, j) => {
          const t = (j / seg) * 6.283;
          const ny = k < 2 ? -0.9 : 0.3 + k * 0.14;
          return vtx(
            s,
            c[0] + Math.cos(t) * q * w,
            c[1] + y * w,
            c[2] + Math.sin(t) * q * w,
            Math.cos(t) * 0.7,
            ny,
            Math.sin(t) * 0.7,
            k < 2 ? 1 : 0.9,
            j / seg,
            k * 0.2,
            k < 2 ? 1 : 0.35,
            0,
            0,
            0.8
          );
        })
      );
      for (let k = 0; k < rows.length - 1; k++) {
        for (let j = 0; j < seg; j++)
          s.so.push(rows[k][j], rows[k + 1][j], rows[k][j + 1], rows[k][j + 1], rows[k + 1][j], rows[k + 1][j + 1]);
      }
    }
    return finish(s, { name, leafA: '#7f9a4c', leafB: '#4b6d3b', bark: '#c9d6c4', bloom: 6, glow: 1 });
  };
  // 珊瑚: 太い枝が扇や手のひらのように分かれる
  TG.coral = (name, seed, lod) => {
    const r = N.rng(seed * 23 + 17);
    const R = (a, b) => a + (b - a) * r();
    const s = Shape();
    const big = name === 'coral';
    const H = big ? 3.0 : 0.95;
    const no = () => 0.02;
    const fan = seed % 2;
    const pl = R(0, 3.14);
    const rec = (p, d, L, q, dep) => {
      const e = [p[0] + d[0] * L, p[1] + d[1] * L, p[2] + d[2] * L];
      const m = [(p[0] + e[0]) / 2 + R(-0.06, 0.06) * L, (p[1] + e[1]) / 2, (p[2] + e[2]) / 2 + R(-0.06, 0.06) * L];
      const last = dep >= (lod === 2 ? 2 : lod ? 3 : 4);
      tube(s, [p, m, e], [q, q * 0.86, last ? q * 0.62 : q * 0.78], lod ? 4 : dep ? 5 : 7, no, {
        ao: v => clamp(0.35 + (0.75 * v[1]) / H, 0, 1),
        tint: clamp(0.2 + (0.8 * e[1]) / H, 0, 1),
      });
      if (last) return;
      const k = dep ? 2 : 3 + (seed % 2);
      for (let i = 0; i < k; i++) {
        const a = fan ? pl + (i % 2 ? PI : 0) : R(0, 6.283);
        const w = R(0.35, 0.8);
        rec(e, nrm([d[0] + Math.cos(a) * w, d[1] * 0.9 + 0.25, d[2] + Math.sin(a) * w]), L * R(0.66, 0.86), q * 0.74, dep + 1);
      }
    };
    rec([0, -0.15, 0], [0, 1, 0], H * 0.3, H * 0.058, 0);
    return finish(s, { name, leafA: '#ffb27a', leafB: '#7a4bb0', bark: '#e8627e', birch: 3, bloom: 3 });
  };
  const fronds = (name, seed, cell, n, len, wid, arch, colA, colB) => {
    const r = N.rng(seed * 17 + 5);
    const R = (a, b) => a + (b - a) * r();
    const s = Shape();
    const [u0, v0, du] = uvOf(cell);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + R(-0.3, 0.3);
      const L = len * R(0.75, 1.15);
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const ar = arch * R(0.75, 1.25);
      const m = 4;
      const ph = r();
      const ti = r();
      let prev = null;
      const cc = [dx * L * 0.3, L * 0.35, dz * L * 0.3];
      for (let k = 0; k <= m; k++) {
        const t = k / m;
        const out = L * (0.18 * t + ar * t * t * 0.75);
        const y = L * (t * 0.95 - ar * 0.62 * t * t);
        const id = [];
        for (const e of [0, 1]) {
          const f = (e - 0.5) * wid * L;
          id.push(
            vtx(
              s,
              dx * out - dz * f,
              y,
              dz * out + dx * f,
              dx * -0.25 * (1 - t) + dx * 0.5 * t,
              0.9,
              dz * -0.25 * (1 - t) + dz * 0.5 * t,
              0.32 + 0.68 * t,
              u0 + e * du,
              v0 + (1 - t) * du,
              ti,
              ph,
              t * 0.35,
              0,
              cc
            )
          );
        }
        if (prev) s.ix.push(prev[0], prev[1], id[0], id[0], prev[1], id[1]);
        prev = id;
      }
    }
    return finish(s, { name, leafA: colA, leafB: colB, bark: '#6b5340', bloom: 0 });
  };
  TG.fern = (n, seed) => fronds('fern', seed, 5, 9, 1.05, 0.42, 0.72, '#8aaa48', '#4d7a34');
  TG.weed = (n, seed) => fronds('weed', seed, 9, 6, 0.42, 0.36, 0.85, '#86a548', '#567c34');
  TG.reed = (n, seed) => {
    const s = Shape();
    const r = N.rng(seed + 40);
    for (let i = 0; i < 4; i++) {
      const a = i * 0.785 + r() * 0.3;
      card(
        s,
        [Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12],
        [Math.cos(a), 0.02, Math.sin(a)],
        1.0,
        1.45,
        11,
        0,
        () => [Math.cos(a) * 0.3, 0.9, Math.sin(a) * 0.3],
        v => 0.3 + 0.7 * Math.min(1, v[1]),
        r(),
        r(),
        v => Math.max(0, v[1]) * 0.3,
        1
      );
    }
    return finish(s, { name: 'reed', leafA: '#8a9450', leafB: '#4f6a38', bark: '#6b5340', bloom: 0 });
  };
  TG.kelp = (name, seed, lod) => {
    const s = Shape();
    const r = N.rng(seed + 80);
    const R = (a, b) => a + (b - a) * r();
    const n = lod === 2 ? 4 : 7;
    for (let i = 0; i < n; i++) {
      const a = i * GA + r();
      const d = 0.25 + 0.75 * Math.sqrt(i / n);
      const H = R(5.5, 11.5);
      const ph = r() * 6;
      const at = t => [
        Math.cos(a) * d + Math.sin(t * 5 + ph) * 0.35 * t,
        H * t,
        Math.sin(a) * d + Math.cos(t * 4 + ph) * 0.35 * t,
      ];
      const sw = v => clamp(v[1] / 9, 0, 1) ** 1.5;
      const m = lod ? 5 : 9;
      const pts = [];
      for (let k = 0; k <= m; k++) pts.push(at(k / m));
      tube(
        s,
        pts,
        pts.map((_, k) => 0.05 * (1 - (0.7 * k) / m)),
        3,
        sw,
        { tint: 0.3 }
      );
      const nl = Math.round(H * (lod === 2 ? 0.6 : lod ? 1.2 : 2));
      for (let k = 0; k < nl; k++) {
        const t = 0.08 + (0.92 * (k + 0.5)) / nl;
        const p = at(t);
        const q = k * GA + ph;
        const L = R(1.7, 2.7) * (1.1 - 0.4 * t);
        const dx = Math.cos(q);
        const dz = Math.sin(q);
        // 茎から横へ流れて、先が上へ持ち上がる一枚の葉。二枚の札を継いで反らせる
        const w = L * (lod ? 0.4 : 0.32);
        card(
          s,
          [p[0] + dx * L * 0.3, p[1] + L * 0.3, p[2] + dz * L * 0.3],
          [dx * 0.8 - dz * 0.4, -0.7, dz * 0.8 + dx * 0.4],
          w,
          L,
          8,
          Math.PI,
          () => nrm([dx * 0.6, 0.75, dz * 0.6]),
          0.4 + 0.6 * t,
          r(),
          r(),
          v => sw(v) + 0.12
        );
      }
    }
    return finish(s, { name: 'kelp', leafA: '#c9a94a', leafB: '#5f6a34', bark: '#6b5f34', bloom: 0 });
  };
  const MAKE = {
    pine: TG.pine,
    cedar: TG.pine,
    palm: TG.palm,
    bamboo: TG.bamboo,
    cypress: TG.cypress,
    fern: TG.fern,
    kelp: TG.kelp,
    reed: TG.reed,
    weed: TG.weed,
    shroom: TG.shroom,
    coral: TG.coral,
    coralb: TG.coral,
    bushl: TG.plumes,
    pampas: TG.plumes,
  };
  TG.make = (name, seed, lod) => (MAKE[name] || (SPEC[name] ? TG.broadleaf : TG.bush))(name, seed, lod);

  // ---- 岩: 球を大きな割れ面で削り、地層の段を刻む。面の境目は丸める ----
  TG.rock = (seed, sub, flat = 0.72) => {
    const r = N.rng(seed * 733 + 1);
    let V = ICO.V.map(v => v.slice());
    let F = ICO.F;
    for (let q = 0; q < sub; q++) {
      const M = new Map();
      const mid = (a, b) => {
        const k = a < b ? a * 1e5 + b : b * 1e5 + a;
        let i = M.get(k);
        if (i === undefined) {
          i = V.length;
          V.push(nrm([V[a][0] + V[b][0], V[a][1] + V[b][1], V[a][2] + V[b][2]]));
          M.set(k, i);
        }
        return i;
      };
      const o = [];
      for (const [a, b, c] of F) {
        const x = mid(a, b);
        const y = mid(b, c);
        const z = mid(c, a);
        o.push([a, x, z], [b, y, x], [c, z, y], [x, y, z]);
      }
      F = o;
    }
    const cuts = [[nrm([0.14, 1, 0.08]), 0.56 + r() * 0.14]];
    const nc = 6 + (seed % 3);
    for (let i = 0; i < nc; i++) {
      const a = (i / nc) * 6.283 + r() * 0.7;
      cuts.push([nrm([Math.cos(a), r() * 1.1 - 0.3, Math.sin(a)]), 0.54 + r() * 0.3]);
    }
    cuts.push([[0, -1, 0], 0.55]);
    const sx = 1.02 + 0.3 * r();
    const sz = 0.78 + 0.22 * r();
    const tl = nrm([0.22 * (r() - 0.5), 1, 0.3 * (r() - 0.5)]); // 地層の傾き
    const K = 13;
    const P = V.map(v => {
      // 面どうしをなめらかな最小値でつなぐ
      let e = Math.exp(-K * 1.04);
      for (const [d, h] of cuts) {
        const q = v[0] * d[0] + v[1] * d[1] + v[2] * d[2];
        if (q > 0.05) e += Math.exp((-K * h) / q);
      }
      let k = -Math.log(e) / K;
      const ly = (v[0] * tl[0] + v[1] * tl[1] + v[2] * tl[2]) * k * 4.6 + seed;
      const f = ly - Math.floor(ly);
      k *= 1 + 0.055 * (N.smooth(0.05, 0.3, f) - N.smooth(0.72, 0.98, f)) * (0.4 + 0.9 * N.hash2(Math.floor(ly), seed));
      k *=
        1 +
        0.06 * N.perlin(v[0] * 2.1 + seed, v[1] * 2.6 + v[2] * 2.3) +
        0.03 * N.perlin(v[0] * 5.3 + v[1] * 3, v[2] * 5.1 + seed);
      return [v[0] * k * sx, v[1] * k * flat, v[2] * k * sz];
    });
    const NN = P.map(() => [0, 0, 0]);
    for (const [a, b, c] of F) {
      const u = [0, 1, 2].map(i => P[b][i] - P[a][i]);
      const w = [0, 1, 2].map(i => P[c][i] - P[a][i]);
      const n = cross(u, w);
      for (const i of [a, b, c]) for (let k = 0; k < 3; k++) NN[i][k] += n[k];
    }
    const nr = [];
    P.forEach((p, i) => {
      const n = nrm(NN[i]);
      nr.push(n[0] * 127, n[1] * 127, n[2] * 127, 127 * clamp(0.66 + p[1] * 0.6, 0.4, 1));
    });
    return { pos: new Float32Array(P.flat()), nrm: new Int8Array(nr), index: new Uint16Array(F.flat()) };
  };
})();
