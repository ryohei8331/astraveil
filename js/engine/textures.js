'use strict';
// プロシージャルテクスチャ工房: 起動時にマテリアル詳細(ディテールマップ)を描き上げ、
// WebGLアトラスとして全ポリゴンに貼る。値は「明度の肌合い」(平均~0.84)で、
// シェーダ側で頂点色(ライティング済みの色)に乗算される。
G.Tex = (() => {
  const CELL = 64; // 描き手が使う座標の1マス
  const COLS = 4, ROWS = 8, PX = 128, GUT = 8; // 1マス128px(外周8pxは継ぎ目隠しの折り返し)。4x8 = 32マテリアル / 512x1024
  let canvas = null, ok = false;

  // セル内ローカル乱数(決定論)
  let seed = 1;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const R = (a, b) => a + rnd() * (b - a);

  const gray = v => `rgb(${(v * 255) | 0},${(v * 255) | 0},${(v * 255) | 0})`;

  const MATS = {};
  const build = () => {
    try {
      canvas = document.createElement('canvas');
      canvas.width = PX * COLS; canvas.height = PX * ROWS;
      const x = canvas.getContext('2d');
      if (!x || !x.fillRect) return false;

      let idx = 0, wrap = 0;
      // 上下左右にずらして9回描き、端をはみ出した模様を反対側へ回す(隣のタイルと継ぎ目なくつながる)
      const cell = (name, painter, tile = true) => {
        const cx = (idx % COLS) * PX, cy = Math.floor(idx / COLS) * PX, k = (PX - GUT * 2) / CELL;
        MATS[name] = idx;
        x.save();
        x.beginPath(); x.rect(cx, cy, PX, PX); x.clip();
        for (wrap = 0; wrap < (tile ? 9 : 1); wrap++) {
          const o = [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]][wrap];
          x.setTransform(k, 0, 0, k, cx + GUT + o[0] * CELL * k, cy + GUT + o[1] * CELL * k);
          seed = 1000 + idx * 777;
          painter(x);
        }
        x.restore();
        idx++;
      };
      const speckle = (x2, n, lo, hi, s = 1) => {
        for (let i = 0; i < n * 1.3; i++) {
          const c = R(lo, hi), a = R(-5, CELL + 5), b = R(-5, CELL + 5);
          if (wrap) continue;
          x2.fillStyle = gray(c); x2.fillRect(a, b, s * 0.8, s * 0.8);
        }
      };
      const base = (x2, v) => { if (!wrap) { x2.fillStyle = gray(v); x2.fillRect(-9, -9, CELL + 18, CELL + 18); } };

      // 0: フラット(フォールバック)
      cell('flat', x2 => { base(x2, 0.84); speckle(x2, 120, 0.80, 0.88); });

      // 1: 草A(葉先の流れ)
      cell('grassA', x2 => {
        base(x2, 0.82);
        speckle(x2, 500, 0.74, 0.92);
        x2.lineWidth = 1;
        for (let i = 0; i < 90; i++) {
          const gx = R(0, CELL), gy = R(0, CELL), h = R(3, 7), lean = R(-2, 2);
          x2.strokeStyle = gray(R(0.86, 1.02));
          x2.beginPath(); x2.moveTo(gx, gy); x2.quadraticCurveTo(gx + lean, gy - h * 0.6, gx + lean * 1.6, gy - h); x2.stroke();
          x2.strokeStyle = gray(R(0.66, 0.76));
          x2.beginPath(); x2.moveTo(gx + 1, gy); x2.lineTo(gx + 1 + lean, gy - h * 0.5); x2.stroke();
        }
      });

      // 2: 草B(密・葉群。樹冠にも使う)
      cell('grassB', x2 => {
        base(x2, 0.80);
        for (let i = 0; i < 240; i++) {
          x2.fillStyle = gray(R(0.68, 1.04));
          const gx = R(0, CELL), gy = R(0, CELL), r2 = R(1, 3);
          x2.beginPath(); x2.ellipse(gx, gy, r2, r2 * 0.6, R(0, 3), 0, 7); x2.fill();
        }
        speckle(x2, 200, 0.62, 0.74);
      });

      // 3: 土の道(踏み跡・小石)
      cell('dirt', x2 => {
        base(x2, 0.86);
        speckle(x2, 700, 0.78, 0.94);
        for (let i = 0; i < 26; i++) { // 小石
          x2.fillStyle = gray(R(0.7, 1.0));
          const gx = R(2, CELL - 2), gy = R(2, CELL - 2), r2 = R(1, 2.6);
          x2.beginPath(); x2.ellipse(gx, gy, r2, r2 * 0.75, R(0, 3), 0, 7); x2.fill();
          x2.fillStyle = gray(0.66);
          x2.beginPath(); x2.ellipse(gx + 0.6, gy + 0.7, r2 * 0.8, r2 * 0.5, 0, 0, 7); x2.fill();
        }
        x2.strokeStyle = gray(0.74); x2.lineWidth = 1.5; // 轍
        x2.beginPath(); x2.moveTo(0, R(8, 20)); x2.quadraticCurveTo(CELL / 2, R(10, 26), CELL, R(8, 22)); x2.stroke();
        x2.beginPath(); x2.moveTo(0, R(40, 56)); x2.quadraticCurveTo(CELL / 2, R(38, 56), CELL, R(42, 58)); x2.stroke();
      });

      // 4: 砂(風紋)
      cell('sand', x2 => {
        base(x2, 0.88);
        speckle(x2, 800, 0.82, 0.95);
        x2.lineWidth = 1;
        for (let i = 0; i < 8; i++) {
          const gy = i * 8 + R(0, 5);
          x2.strokeStyle = gray(R(0.78, 0.84));
          x2.beginPath(); x2.moveTo(0, gy);
          for (let gx = 0; gx <= CELL; gx += 8) x2.lineTo(gx, gy + Math.sin(gx * 0.4 + i) * 2);
          x2.stroke();
        }
      });

      // 5: 岩石(大小の面が重なり、上の縁が明るい)
      cell('rock', x2 => {
        base(x2, 0.78);
        for (let i = 0; i < 26; i++) { // 面
          const gx = R(0, CELL), gy = R(0, CELL), s2 = R(7, 15), v = R(0.70, 0.90), n = 5 + Math.floor(R(0, 2)), a0 = R(0, 6), pts = [];
          for (let k = 0; k < n; k++) { const a = a0 + k / n * 6.2832, q = s2 * R(0.75, 1.1); pts.push([gx + Math.cos(a) * q, gy + Math.sin(a) * q * 0.78]); }
          const poly = (dx, dy, c) => { x2.fillStyle = gray(c); x2.beginPath(); pts.forEach(([a, b], k) => k ? x2.lineTo(a + dx, b + dy) : x2.moveTo(a + dx, b + dy)); x2.closePath(); x2.fill(); };
          poly(0.7, 1.2, v * 0.74); poly(-0.3, -0.8, Math.min(1, v * 1.14)); poly(0, 0, v);
        }
        x2.strokeStyle = gray(0.54); x2.lineWidth = 0.9; x2.lineJoin = 'round'; // 短い亀裂
        for (let i = 0; i < 5; i++) {
          let gx = R(0, CELL), gy = R(0, CELL), a = R(0, 6.28);
          x2.beginPath(); x2.moveTo(gx, gy);
          for (let k = 0; k < 4; k++) { a += R(-0.8, 0.8); gx += Math.cos(a) * R(3, 6); gy += Math.sin(a) * R(3, 6); x2.lineTo(gx, gy); }
          x2.stroke();
        }
        speckle(x2, 260, 0.68, 0.94);
      });

      // 6: 漆喰+木骨の壁(家の側面)
      cell('plaster', x2 => {
        base(x2, 0.95);
        speckle(x2, 500, 0.88, 1.0);
        x2.fillStyle = gray(0.55); // 梁
        x2.fillRect(0, 0, CELL, 5); x2.fillRect(0, CELL - 5, CELL, 5);
        x2.fillRect(0, 0, 5, CELL); x2.fillRect(CELL - 5, 0, 5, CELL);
        x2.fillRect(CELL / 2 - 2.5, 0, 5, CELL);
        x2.save(); x2.translate(CELL * 0.25, CELL / 2); x2.rotate(0.6); x2.fillRect(-2, -CELL, 4, CELL * 2); x2.restore();
        x2.save(); x2.translate(CELL * 0.75, CELL / 2); x2.rotate(-0.6); x2.fillRect(-2, -CELL, 4, CELL * 2); x2.restore();
        x2.strokeStyle = gray(0.8); x2.lineWidth = 1; // 汚れ
        for (let i = 0; i < 10; i++) { x2.beginPath(); x2.moveTo(R(6, CELL - 6), R(6, 20)); x2.lineTo(R(6, CELL - 6), R(30, CELL - 6)); x2.stroke(); }
      });

      // 7: 屋根瓦(重なる列)
      cell('shingle', x2 => {
        base(x2, 0.8);
        for (let row = 0; row < 5; row++) {
          const gy = row * 13;
          const off = row % 2 ? 8 : 0;
          for (let gx = -16; gx < CELL + 8; gx += 16) {
            x2.fillStyle = gray(R(0.76, 0.94));
            x2.beginPath(); x2.roundRect(gx + off, gy, 15, 14, 4); x2.fill();
            x2.fillStyle = gray(0.6);
            x2.fillRect(gx + off, gy + 11, 15, 3);
          }
        }
        speckle(x2, 160, 0.7, 0.9);
      });

      // 8: 木板(節と木目)
      cell('plank', x2 => {
        base(x2, 0.86);
        for (let row = 0; row < 4; row++) {
          const gy = row * 16;
          x2.strokeStyle = gray(0.62); x2.lineWidth = 2;
          x2.beginPath(); x2.moveTo(0, gy); x2.lineTo(CELL, gy); x2.stroke();
          x2.strokeStyle = gray(R(0.72, 0.8)); x2.lineWidth = 1;
          for (let i = 0; i < 4; i++) {
            const ly = gy + R(3, 13);
            x2.beginPath(); x2.moveTo(0, ly); x2.quadraticCurveTo(CELL / 2, ly + R(-2, 2), CELL, ly); x2.stroke();
          }
          if (rnd() > 0.4) { // 節
            const nx = R(8, CELL - 8), ny = gy + 8;
            x2.strokeStyle = gray(0.6);
            x2.beginPath(); x2.ellipse(nx, ny, 3.5, 2.4, 0, 0, 7); x2.stroke();
            x2.beginPath(); x2.ellipse(nx, ny, 1.6, 1.1, 0, 0, 7); x2.stroke();
          }
        }
      });

      // 9: 水面コースティクス(光の網)
      cell('water', x2 => {
        base(x2, 0.85);
        x2.lineWidth = 1.6;
        for (let i = 0; i < 16; i++) {
          x2.strokeStyle = gray(R(0.92, 1.08));
          x2.beginPath();
          const gy = R(0, CELL);
          x2.moveTo(0, gy);
          for (let gx = 0; gx <= CELL; gx += 6) x2.lineTo(gx, gy + Math.sin(gx * 0.3 + i * 2) * R(2, 5));
          x2.stroke();
        }
        speckle(x2, 140, 0.78, 0.9);
      });

      // 10: 草むら(密な茂み)
      cell('bush', x2 => {
        base(x2, 0.74);
        x2.lineWidth = 1.4;
        for (let i = 0; i < 120; i++) {
          const gx = R(0, CELL), gy = R(4, CELL), h = R(6, 13), lean = R(-3, 3);
          x2.strokeStyle = gray(R(0.6, 1.0));
          x2.beginPath(); x2.moveTo(gx, gy); x2.quadraticCurveTo(gx + lean, gy - h * 0.7, gx + lean * 1.8, gy - h); x2.stroke();
        }
      });

      // 11: 遺構の床(石畳+微かな紋)
      cell('ruinfloor', x2 => {
        base(x2, 0.82);
        x2.strokeStyle = gray(0.62); x2.lineWidth = 1.6;
        for (let gy = 0; gy <= CELL; gy += 21) { x2.beginPath(); x2.moveTo(0, gy); x2.lineTo(CELL, gy); x2.stroke(); }
        for (let row = 0; row < 3; row++) {
          const off = row % 2 ? 11 : 0;
          for (let gx = off; gx <= CELL; gx += 22) {
            x2.beginPath(); x2.moveTo(gx, row * 21); x2.lineTo(gx, row * 21 + 21); x2.stroke();
          }
        }
        x2.strokeStyle = gray(1.0); // 微かな回路紋
        x2.lineWidth = 1;
        x2.beginPath(); x2.moveTo(6, 10); x2.lineTo(26, 10); x2.lineTo(26, 31); x2.lineTo(52, 31); x2.stroke();
        x2.beginPath(); x2.arc(52, 31, 2.4, 0, 7); x2.stroke();
        speckle(x2, 260, 0.72, 0.9);
      });

      // 12: 発光グリッド床
      cell('techfloor', x2 => {
        base(x2, 0.72);
        x2.strokeStyle = gray(1.12); x2.lineWidth = 1.4;
        x2.strokeRect(7, 7, CELL - 14, CELL - 14);
        x2.strokeRect(15, 15, CELL - 30, CELL - 30);
        x2.fillStyle = gray(1.25);
        x2.fillRect(CELL / 2 - 2, CELL / 2 - 2, 4, 4);
        for (const [gx, gy] of [[7, 7], [CELL - 7, 7], [7, CELL - 7], [CELL - 7, CELL - 7]]) {
          x2.fillRect(gx - 1.5, gy - 1.5, 3, 3);
        }
        speckle(x2, 120, 0.66, 0.8);
      });

      // 13: 水晶ファセット
      cell('crystal', x2 => {
        base(x2, 0.9);
        for (let i = 0; i < 9; i++) {
          x2.fillStyle = gray(R(0.82, 1.15));
          const gx = R(0, CELL), gy = R(0, CELL), s2 = R(8, 20);
          x2.beginPath();
          x2.moveTo(gx, gy - s2 / 2); x2.lineTo(gx + s2 / 3, gy); x2.lineTo(gx, gy + s2 / 2); x2.lineTo(gx - s2 / 3, gy);
          x2.closePath(); x2.fill();
        }
        x2.strokeStyle = gray(1.2); x2.lineWidth = 1;
        for (let i = 0; i < 6; i++) { x2.beginPath(); x2.moveTo(R(0, CELL), R(0, CELL)); x2.lineTo(R(0, CELL), R(0, CELL)); x2.stroke(); }
      });

      // 14: 月の花畑(花弁の散り)
      cell('moonfield', x2 => {
        base(x2, 0.84);
        speckle(x2, 350, 0.78, 0.92);
        for (let i = 0; i < 40; i++) {
          x2.fillStyle = gray(R(0.95, 1.12));
          const gx = R(0, CELL), gy = R(0, CELL);
          x2.beginPath(); x2.ellipse(gx, gy, 2.2, 1.2, R(0, 3), 0, 7); x2.fill();
        }
        for (let i = 0; i < 12; i++) {
          x2.fillStyle = gray(1.08);
          const gx = R(4, CELL - 4), gy = R(4, CELL - 4);
          for (let k = 0; k < 5; k++) {
            const a = k * 1.256;
            x2.beginPath(); x2.ellipse(gx + Math.cos(a) * 2.6, gy + Math.sin(a) * 2.6, 1.8, 1.0, a, 0, 7); x2.fill();
          }
        }
      });

      // 15: 溶岩の殻(黒い殻に走る光)
      cell('lava', x2 => {
        base(x2, 0.66);
        for (let i = 0; i < 12; i++) {
          x2.fillStyle = gray(R(0.5, 0.66));
          const gx = R(-6, CELL), gy = R(-6, CELL), s2 = R(12, 26);
          x2.beginPath();
          x2.moveTo(gx, gy); x2.lineTo(gx + s2, gy + R(-5, 5)); x2.lineTo(gx + s2 - R(0, 8), gy + s2); x2.closePath(); x2.fill();
        }
        x2.strokeStyle = gray(1.5); x2.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
          x2.beginPath(); x2.moveTo(R(0, CELL), R(0, CELL));
          for (let k = 0; k < 3; k++) x2.lineTo(R(0, CELL), R(0, CELL));
          x2.stroke();
        }
      });

      // 16: 葉むら(樹冠)
      cell('leaf', x2 => {
        base(x2, 0.66);
        for (let i = 0; i < 170; i++) {
          const gx = R(0, CELL), gy = R(0, CELL), r2 = R(2.2, 4.4), a = R(0, 3), v = R(0.7, 1.05);
          x2.fillStyle = gray(v * 0.72); x2.beginPath(); x2.ellipse(gx, gy + 1.2, r2, r2 * 0.6, a, 0, 7); x2.fill();
          x2.fillStyle = gray(v); x2.beginPath(); x2.ellipse(gx, gy, r2, r2 * 0.6, a, 0, 7); x2.fill();
        }
      });

      // 17: 樹皮
      cell('bark', x2 => {
        base(x2, 0.8);
        for (let i = 0; i < 26; i++) {
          const gx = R(0, CELL); x2.strokeStyle = gray(R(0.55, 0.98)); x2.lineWidth = R(1, 3);
          x2.beginPath(); x2.moveTo(gx, -4); x2.quadraticCurveTo(gx + R(-5, 5), CELL / 2, gx, CELL + 4); x2.stroke();
        }
      });

      // 18: 玉石の道
      cell('cobble', x2 => {
        base(x2, 0.58);
        for (let row = 0; row < 5; row++) for (let k = 0; k < 5; k++) {
          const gx = k * 12.8 + (row % 2 ? 6.4 : 0) + R(-0.8, 0.8), gy = row * 12.8 + R(-0.8, 0.8), v = R(0.78, 1.0), rw = R(10.4, 11.8), rh = R(10.2, 11.6);
          x2.fillStyle = gray(v * 0.80); x2.beginPath(); x2.roundRect(gx + 0.8, gy + 0.8, rw, rh, 4.2); x2.fill();
          x2.fillStyle = gray(v); x2.beginPath(); x2.roundRect(gx + 0.6, gy + 0.4, rw - 0.8, rh - 1.4, 4); x2.fill();
          x2.fillStyle = gray(Math.min(1, v * 1.08)); x2.beginPath(); x2.roundRect(gx + 2, gy + 1.4, rw - 5, rh - 6.5, 3); x2.fill();
        }
        speckle(x2, 260, 0.62, 0.95);
      });

      // 19: 大判の敷石
      cell('pave', x2 => {
        base(x2, 0.64);
        for (const [gx, gy, rw, rh] of [[0, 0, 36, 20], [36, 0, 28, 32], [0, 20, 20, 44], [20, 32, 44, 18], [20, 20, 16, 12], [20, 50, 26, 14], [46, 50, 18, 14]]) {
          const v = R(0.82, 0.98);
          x2.fillStyle = gray(v); x2.beginPath(); x2.roundRect(gx + 0.8, gy + 0.8, rw - 1.6, rh - 1.6, 1.6); x2.fill();
          x2.fillStyle = gray(Math.min(1, v * 1.05)); x2.fillRect(gx + 1.6, gy + 1.4, rw - 3.4, 1.2);
          x2.fillStyle = gray(v * 0.86); x2.fillRect(gx + 1.6, gy + rh - 2.6, rw - 3.4, 1.2);
        }
        speckle(x2, 420, 0.78, 0.98);
      });

      // 20: 石積みの壁
      cell('brick', x2 => {
        base(x2, 0.52);
        for (let row = 0; row < 5; row++) for (let k = 0; k < 4; k++) {
          const gx = k * 16 + (row % 2 ? 8 : 0), gy = row * 12.8, v = R(0.76, 0.98);
          x2.fillStyle = gray(v); x2.beginPath(); x2.roundRect(gx + 0.7, gy + 0.7, 14.6, 11.4, 1.8); x2.fill();
          x2.fillStyle = gray(Math.min(1, v * 1.10)); x2.fillRect(gx + 1.8, gy + 1.2, 12.4, 1.5);
          x2.fillStyle = gray(v * 0.82); x2.fillRect(gx + 1.8, gy + 10, 12.4, 1.6);
        }
        speckle(x2, 300, 0.66, 0.9);
      });

      // 21: 登れる崖(張り出した岩棚が段々に続く)
      cell('strata', x2 => {
        base(x2, 0.70);
        for (let i = 0; i < 2; i++) for (let k = 0; k < 3; k++) { // 不揃いな岩のかたまりを積む
          const w = R(20, 27), h = R(26, 31), gy = i * CELL / 2 + R(-2, 2), gx = k * CELL / 3 + i * 11 + R(-3, 3), v = R(0.74, 0.94), q = R(-3, 3);
          const rock = (dx, dy, c, hh) => { x2.fillStyle = gray(c); x2.beginPath(); x2.moveTo(gx + dx + 3, gy + dy + q); x2.lineTo(gx + w - 4 + dx, gy + dy - q * 0.6); x2.lineTo(gx + w + dx, gy + dy + hh * 0.5); x2.lineTo(gx + w - 3 + dx, gy + hh + dy); x2.lineTo(gx + 2 + dx, gy + hh + dy - 1.5); x2.lineTo(gx - 1 + dx, gy + dy + hh * 0.42); x2.closePath(); x2.fill(); };
          rock(1, 4, 0.44, h); rock(0, 0, v, h); rock(0.4, 0, Math.min(1, v * 1.17), 6);
        }
        speckle(x2, 240, 0.62, 0.92);
      });

      // 22: 破風(妻壁。木骨は縦一本だけ)
      cell('gable', x2 => {
        base(x2, 0.95); speckle(x2, 420, 0.88, 1.0);
        if (!wrap) { x2.fillStyle = gray(0.5); x2.fillRect(CELL / 2 - 2, 0, 4, CELL); x2.fillRect(-9, CELL - 6, CELL + 18, 9); x2.fillRect(8, CELL * 0.62, CELL - 16, 3.4); }
      }, false);

      ok = true;
      return true;
    } catch (e) { ok = false; return false; }
  };

  // UV矩形(折り返しの内側)
  const uv = name => {
    const i = MATS[name] !== undefined ? MATS[name] : 0, w = PX * COLS, h = PX * ROWS;
    const x0 = (i % COLS) * PX + GUT, y0 = Math.floor(i / COLS) * PX + GUT, s = PX - GUT * 2;
    return [x0 / w, y0 / h, (x0 + s) / w, (y0 + s) / h];
  };

  return { build, uv, get canvas() { return canvas; }, get ok() { return ok; }, MATS };
})();
