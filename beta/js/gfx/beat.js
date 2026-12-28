'use strict';
// 拍: 画面が呼びに来る間隔を計り、絵の時刻を、その拍にそろえて進める。画面を使わない計算だけなので、そのまま試験できる(tests/calm.js)
//
//  ・呼び出しの時刻は、機械の都合で前後にふらつく(WebKit は 1ms きざみで、±2ms)。そのまま使うと、同じ速さで歩いても絵は震える。
//    画面に出るのは必ず拍の上なので、前の絵から何拍たったかを数え、その拍数ぶんだけ、ちょうど進める
//  ・仕事が長引いた絵のすぐあとの呼び出しは、拍の上に来ない(終わったとたんに呼ばれる)。k 拍に1枚と決めた時は、
//    その呼び出しでは描かず、次の拍まで待つ
//  ・呼び出しが拍に乗っていない時(知らない画面、混んだ機械)は、受け取った時刻をそのまま使う。間隔がそろってさえいれば、動きもそろう
(() => {
  const X = G.gfx;
  const T60 = 1000 / 60;
  const KNOWN = [1000 / 30, 20, T60, 1000 / 75, 12.5, 1000 / 90, 1000 / 120]; // よくある画面。80, 90, 120 と、省電力の 30
  const median = a => {
    const s = a.slice().sort((x, y) => x - y);
    return s.length ? s[s.length >> 1] : 0;
  };
  const snap = b => {
    for (const k of KNOWN) if (Math.abs(b - k) < k * 0.035) return k;
    return b;
  };
  class Beat {
    constructor() {
      this.b = T60; // 1拍(ms)
      this.k = 1; // 何拍に1枚描くか
      this.idle = 0; // 何もしていない時に計った拍(札に書く)
      this.n = 1; // 今の絵は、前の絵から何拍め
      this.slip = false; // 前の絵が、拍に少し間に合わなかったか(呼び出しが拍より遅れて来た。拍の数では見えない)
      this.miss = 0; // 拍からのずれの平均(拍を1として)。0.25 なら、まるで乗っていない
      this.at = -1; // 今の絵の、拍の上の時刻
      this.pic = -1; // 今の絵の時刻(世界は、この時刻の姿で描く)
      this.last = -1; // 前の呼び出し
      this.gaps = [];
      this.up = 0;
    }
    // 何も描いていない時の呼び出しの列から、拍を求める
    measure(t) {
      const g = [];
      for (let i = 1; i < t.length; i++) g.push(t[i] - t[i - 1]);
      const m = median(g);
      if (!(m > 3 && m < 60)) return 0;
      let sum = 0;
      let n = 0;
      for (const v of g) {
        const q = Math.round(v / m);
        if (q < 1 || q > 4 || Math.abs(v / m - q) > 0.3) continue;
        sum += v;
        n += q;
      }
      this.idle = snap(n ? sum / n : m);
      this.set(this.idle);
      return this.idle;
    }
    set(b) {
      this.b = b;
      this.gaps.length = 0;
      this.up = 0;
      this.miss = Math.min(this.miss, 0.1);
    }
    // 遊んでいる間も、拍が変わっていないかを見る(省電力の切りかえ、120Hz の画面の速さがわり)。変わったら true
    //  light: 今の絵の仕事は軽い(呼び出しの遅れは、絵のせいではない)
    watch(gap, light) {
      if (!(gap > 2 && gap < 120)) return false;
      const g = this.gaps;
      g.push(gap);
      if (g.length < 90) return false;
      let to = 0;
      for (const c of KNOWN) {
        if (c === 20) continue; // 20ms おきの呼び出しは、50Hz の画面より、20ms かかる絵のほうがずっと多い
        let ok = 0;
        let sum = 0;
        let n = 0;
        for (const v of g) {
          const q = Math.round(v / c);
          if (q < 1 || Math.abs(v - q * c) > 2.2) continue;
          ok++;
          sum += v;
          n += q;
        }
        if (ok > g.length * 0.86 && Math.abs(sum / n - c) < c * 0.03) {
          to = c;
          break;
        }
      }
      g.length = 0;
      if (!to || Math.abs(to - this.b) < this.b * 0.05) {
        this.up = 0;
        return false;
      }
      // 遅くなったと決めるのは、続けて見えてから。毎秒30回には、決めつけない(絵が重いだけかもしれない。2拍に1枚なら、どちらでもそろう)
      if (to > this.b && (!light || to > 21 || ++this.up < 2)) return false;
      this.set(to);
      return true;
    }
    // この呼び出しで描くのは、まだ早いか
    early(now) {
      if (this.k < 2 || this.at < 0 || now < this.at - 100) return false;
      return now < this.at + this.k * this.b - Math.min(5, this.b * 0.4);
    }
    // 次の絵の、1つ前の拍か(取っておいた絵を、画面に出す時)
    eve(now) {
      return now >= this.at + (this.k - 1) * this.b - Math.min(5, this.b * 0.4);
    }
    // 描く。前の絵から進める時間(ms)を返す
    take(now) {
      const d = now - this.at;
      this.slip = false;
      if (this.at < 0 || d > 260 || d < -this.b) {
        // 初めて、または長く止まっていた
        const s = this.pic < 0 ? this.k * this.b : Math.max(1, Math.min(250, now - this.pic));
        this.at = this.pic = now;
        this.n = Math.max(1, Math.round(s / this.b));
        return s;
      }
      if (d < this.b * 0.6) {
        // 決めた拍より、ずっと早い。拍を見誤っている: 時刻のまま進める
        this.miss = Math.min(1, this.miss + 0.05);
        const s = Math.max(0.5, now - this.pic);
        this.at = now;
        this.pic += s;
        this.n = 1;
        return s;
      }
      this.n = Math.max(1, Math.round(d / this.b));
      const e = d - this.n * this.b;
      this.slip = e > 5; // 呼び出しのふらつき(±2ms ほど)は、数えない
      this.at += this.n * this.b + e * 0.05;
      this.miss += (Math.abs(e) / this.b - this.miss) * 0.04;
      const u = Math.max(0, Math.min(1, (this.miss - 0.17) / 0.06)); // 拍に乗っていないほど、受け取った時刻に寄せる
      const p = this.at + (now - this.at) * u;
      const s = Math.max(0.5, p - this.pic);
      this.pic += s;
      return s;
    }
    // 拍にかまわず、時刻のまま進める(幕の裏)
    raw(now) {
      const s = this.pic < 0 ? this.b : Math.max(0, now - this.pic);
      this.at = this.pic = now;
      this.n = 1;
      this.slip = false;
      return s;
    }
  }
  X.Beat = Beat;

  // ---- 刻みの間をうめる ----
  // 世界は 1/60 秒ずつ進む。絵の時刻は、その刻みの上にあるとは限らないので、前の刻みと今の刻みの間の姿で描く。
  //  keep(): 1刻み進める直前に呼ぶ / show(a): 描く前に、間の姿へ置く(a: 0 前の刻み .. 1 今の刻み) / back(): 描いたあと、元へもどす
  // 場所は、体・投げた物・頭の上の数字・縄のはし・のび・すべる地面。時計(しぐさの進み)は、ちょうど1刻みぶん動いた時だけ、つなぐ
  // 動く物を新しく作ったら: G.world.entities に入っていれば、何もしなくてよい。入れない物は X.blend.more へ { of: () => 物, keys: ['x', …], far: これより動いたら飛んだと見なす }
  const FAR = 30; // 1刻みでこれより(px)動いたら、瞬間移動。間は描かない
  const TICK = 1 / 60 + 1e-6;
  const CLOCKS = ['t', 'stateT', 'stunT', 'downT', 'jumpT', 'attackT', 'dodgeT', 'staggerT', 'modeT', 'hurtT', 'focusT', 'rollT', 'burrowT', 'stealthT', 'roarT', 'poseT', 'phaseT', 'bubbleT', 'beatT', 'actT'];
  let mark = 0;
  let moved = 0; // 間へ置いた数の数
  const undo = []; // [物, 名, もとの値, …]
  const put = (o, k, v) => {
    undo[moved++] = o;
    undo[moved++] = k;
    undo[moved++] = o[k];
    o[k] = v;
  };
  const each = f => {
    if (G.player) f(G.player);
    for (const e of G.world.entities) f(e);
    if (G.fx && G.fx.moving) for (const l of G.fx.moving) for (const e of l) f(e);
    if (G.cam) f(G.cam);
  };
  const keepOne = e => {
    e._bx = e.x;
    e._by = e.y;
    e._bn = mark;
    const c = e._bc || (e._bc = new Float64Array(CLOCKS.length));
    for (let i = 0; i < CLOCKS.length; i++) c[i] = e[CLOCKS[i]]; // 無い時計は NaN になり、下で「動いていない」と同じに扱われる
  };
  let part = 1;
  const showOne = e => {
    if (e._bn !== mark) return;
    const dx = e.x - e._bx;
    const dy = e.y - e._by;
    if ((dx || dy) && Math.abs(dx) + Math.abs(dy) <= FAR) {
      put(e, 'x', e._bx + dx * part);
      put(e, 'y', e._by + dy * part);
    }
    const c = e._bc;
    for (let i = 0; i < CLOCKS.length; i++) {
      const k = CLOCKS[i];
      const d = e[k] - c[i];
      if (d && Math.abs(d) <= TICK) put(e, k, c[i] + d * part);
    }
  };
  X.blend = {
    FAR,
    CLOCKS,
    more: [
      { of: () => G.world.S, keys: ['animT'], far: TICK },
    ],
    keep() {
      mark++;
      each(keepOne);
      for (const m of this.more) {
        const o = m.of();
        m.o = o;
        if (!o) continue;
        m.was = m.keys.map(k => o[k]);
        if (m.same) m.fix = m.same.map(k => o[k]);
      }
    },
    show(a) {
      if (X.camera && X.camera.fresh) return; // 絵を切りかえる時は、今の姿だけを見せる
      part = a;
      each(showOne);
      for (const m of this.more) {
        const o = m.of();
        if (!o || o !== m.o || (m.fix && m.same.some((k, i) => o[k] !== m.fix[i]))) continue;
        let n = 0;
        for (let i = 0; i < m.keys.length; i++) {
          const d = o[m.keys[i]] - m.was[i];
          if (d && Math.abs(d) <= m.far) {
            put(o, m.keys[i], m.was[i] + d * a);
            n++;
          }
        }
        if (n && m.after) m.after();
      }
    },
    back() {
      while (moved > 0) {
        moved -= 3;
        undo[moved][undo[moved + 1]] = undo[moved + 2];
        undo[moved] = null;
      }
    },
  };
})();
