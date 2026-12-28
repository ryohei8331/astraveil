'use strict';
// ASTRAVEIL フル3D: 速さの番人。画質の段(scene.js の LADDER)と、画面の何拍ごとに1枚描くかを決める。
//
// 考え方
//  ・目に見えるのは「最高の速さ」より「間隔のそろい方」。ふぞろいな間隔は、酔いのもとになる(持ち主の声: 「なんかめっちゃ酔うな」)。
//    60回に届かない端末では、30回(120Hz の画面なら40回も)にそろえて描く。まぜこぜには、決してしない
//  ・間隔がそろわない時は、絵のこまかさのほうを下げる。拍を数えて、のびた絵の割合で見張る(beat.js)
//  ・段を決める材料は2つ。コマの間隔(遅れたか)と、1コマの仕事の長さ(描き始めてから GPU が終えるまで)
//    間隔だけで決めると、省電力モードの iPhone(もともと毎秒30回しか呼ばれない)で、際限なく絵を落としてしまう
//  ・下げるのは早く、上げるのは慎重に。上げて失敗した段は、しばらく試さない
//  ・ゾーンに入る幕の裏で実際に数コマ描いて測る(scene.js)。だから見えている間に段が変わることは少ない
//  ・余力を3割ほど残す。熱で遅くなった時に、すぐ乱れないため
//  ・決まった段は端末に覚えておき、次の起動はそこから始める。変わったことは知らせない
//
// 計算だけの部分(Pace)は画面なしで試験できる: tests/pace.js
(() => {
  const X = G.gfx;
  const T60 = 1000 / 60;
  const T30 = 1000 / 30;
  // 段ごとの重さの見込み(0段目を1とする)。測っていない段の重さを推し量るのに使う
  const COST = [1, 0.88, 0.78, 0.68, 0.58, 0.46, 0.36, 0.32, 0.28, 0.25, 0.22, 0.19];
  const LAST = COST.length - 1;
  const GOOD60 = 4; // ここより粗い段でないと毎秒60回に届かないなら、30回にそろえて絵を保つ
  const ROOM = 0.72; // 1コマの持ち時間のうち、使ってよい割合
  // 拍をまたいで描く時(30回など)は、もっと残す。仕事が1拍をこえると次の呼び出しが拍から外れ、少しの揺れで絵が1拍のびる
  const roomOf = g => (g < 20 ? ROOM : g < 28 ? 0.64 : 0.56);
  const ROOM_SAVE = 0.5; // 省電力(30回固定)を選んだ時
  const WIN = 30; // 判断の区切り(コマ)

  // 拍 b の画面で、選んでよい間隔(ms)。速い順。いちばん遅いのは毎秒30回前後
  const levels = b => {
    const o = [];
    for (let k = 1; k * b < 41; k++) if (k * b > 10.5) o.push(k * b);
    return o.length ? o : [b];
  };
  const ODD = 0.035; // のびた絵がこの割合をこえたら、そろっていないと見なす

  const quant = (a, q) => {
    a.sort((x, y) => x - y);
    return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))] : 0;
  };

  class Pace {
    constructor(saved) {
      this.rung = 3;
      this.goal = T60; // 描く間隔の目標
      this.tick = T60; // 画面が呼びに来る間隔。省電力モードでは 33ms
      this.save = false; // 設定の「30fpsで節約」
      this.known = false; // この端末で一度でも測ったか
      this.block = new Float64Array(LAST + 1); // 上げて失敗した段を、いつまで試さないか(ms)
      this.fails = 0;
      this.now = 0;
      this.calm = 0; // 余力のある状態が続いた ms
      this.bad = 0; // 遅れた区切りの連続
      this.fresh = 0; // ゾーンに入ってからの ms(初めのうちは早く下げる)
      this.stuck = 0; // 0.4秒を超えるコマの連続
      this.rose = -1; // 直前に上げた時刻
      this.dt = [];
      this.works = [];
      this.jss = [];
      this.odd = []; // 区切りごとの、のびた絵の数(新しい順に4つ)
      this.light = 0; // 仕事は軽いのに遅れる区切りの連続
      this.trial = null; // そろえるために段を下げ始めた所 {rung, share}
      this.holdT = 0; // この時刻までは、のびた絵があっても段を触らない
      this.oddWas = 1;
      this.floor = 0; // これより速い間隔では、そろわなかった
      this.floorT = 0;
      this.floorN = 0;
      this.think = false; // 拍が変わったので、次の区切りで選びなおす
      this.slept = false; // 呼び出しが30回になったので、30回にそろえた
      this.w = 0; // いちばん新しい、1コマの仕事(札に書く)
      this.wjs = 0;
      if (saved && saved.r >= 0 && saved.r <= LAST) {
        this.rung = saved.r | 0;
        this.goal = saved.g === 30 ? T30 : T60;
        this.known = true;
      }
    }
    // 仕事の長さ w(ms, 今の段で測った値)から、いちばん良い組み合わせを選ぶ。
    // js はそのうち計算の分。段を下げても減らないので、分けて考える
    best(w, js = 0, at = this.rung) {
      const unit = Math.max(w - js, w * 0.3) / COST[at];
      const need = (budget, room) => {
        const left = Math.max(budget * room - js, budget * 0.25);
        for (let r = 0; r <= LAST; r++) if (unit * COST[r] <= left) return r;
        return LAST;
      };
      const L = levels(this.tick);
      const slow = L[L.length - 1];
      if (this.save) return { rung: need(slow, ROOM_SAVE), goal: slow };
      // 速い間隔から順に、絵がひどく粗くならずに間に合うものを選ぶ。ゾーンごとに行き来しないよう、今いる側をひいきする
      for (let i = 0; i < L.length - 1; i++) {
        if (L[i] < this.floor - 1 && this.now < this.floorT) continue; // そろわなかった間隔へは、しばらく戻らない
        const a = need(L[i], roomOf(L[i]));
        if (a <= (!this.known ? GOOD60 : this.goal < L[i] + 1 ? GOOD60 + 1 : GOOD60 - 1)) return { rung: a, goal: L[i] };
      }
      return { rung: need(slow, roomOf(slow)), goal: slow };
    }
    // この重さなら、今の段と間隔のままでよいか(何も変えずに答える)
    fits(w, tick, js = 0) {
      if (!this.known || (tick > 0 && Math.abs(tick - this.tick) > 6)) return false;
      const b = this.best(w, js);
      return b.rung === this.rung && b.goal === this.goal;
    }
    // 何拍に1枚か
    get k() {
      return Math.max(1, Math.round(this.goal / this.tick));
    }
    // 画面の拍が分かった(変わった)。今の間隔にいちばん近い、その画面の間隔へ移る。変わったら true
    beatIs(b) {
      if (!(b > 3) || Math.abs(b - this.tick) < 0.05) return false;
      const faster = b < this.tick - 2;
      const was = this.goal;
      this.tick = b;
      const L = levels(b);
      this.goal = this.save ? L[L.length - 1] : L.find(g => g > was - 3) || L[L.length - 1];
      if (faster) this.think = true;
      this.clear();
      return true;
    }
    // 休ませた呼び出しが、また拍どおりに来るようになった(省電力モードが終わった)。次の区切りで選びなおす
    awake() {
      if (!this.slept) return;
      this.slept = false;
      this.think = true;
    }
    // 次に遅い間隔。もう無ければ 0
    slower() {
      return levels(this.tick).find(g => g > this.goal + 2) || 0;
    }
    // この重さなら、今の段と間隔のままでよいか(何も変えずに答える)
    fits(w, tick, js = 0) {
      if (!this.known || (tick > 0 && Math.abs(tick - this.tick) > 6)) return false;
      const b = this.best(w, js);
      return b.rung === this.rung && b.goal === this.goal;
    }
    // 幕の裏で測った結果を受け取る。段を変えたら true
    tune(w, tick, js = 0) {
      if (tick > 0) this.tick = tick;
      const b = this.best(w, js);
      // 試して失敗した段へは戻らない
      while (b.rung < LAST && this.block[b.rung] > this.now) b.rung++;
      // 上げる時は一度に2段まで(幕の裏の値は軽めに出ることがある)
      if (this.known && b.rung < this.rung - 2 && b.goal <= this.goal) b.rung = this.rung - 2;
      const moved = b.rung !== this.rung || b.goal !== this.goal;
      this.rung = b.rung;
      this.goal = b.goal;
      this.known = true;
      this.clear();
      this.fresh = 0;
      return moved;
    }
    clear() {
      this.dt.length = 0;
      this.works.length = 0;
      this.jss.length = 0;
      this.bad = 0;
      this.calm = 0;
      this.odd.length = 0;
      this.off = 0;
    }
    work(w, js = 0) {
      if (!(w > 0 && w < 1000)) return;
      this.works.push(w);
      this.jss.push(js);
    }
    // 遊んでいる間の1コマ。d は前のコマからの ms、n は前のコマから何拍か。段か間隔を変えたら true
    frame(d, auto = true, n = Math.max(1, Math.round(d / this.tick))) {
      this.now += d;
      if (d > 400) {
        this.clear(); // 裏に回っていた・大きな引っかかり: 判断の材料にしない
        // ただし続けて起きるなら、引っかかりではなく重すぎる
        if (d > 3000 || !auto || ++this.stuck < 4) return false;
        return this.hurt(3);
      }
      this.stuck = 0;
      this.fresh += d;
      this.dt.push(d);
      if (n > this.k) this.off = (this.off || 0) + 1;
      if (this.dt.length < WIN) return false;
      const span = this.dt.reduce((s, v) => s + v, 0);
      const mid = quant(this.dt.slice(), 0.5);
      const low = quant(this.dt.slice(), 0.15);
      let late = 0;
      for (const v of this.dt) if (v > this.goal * 1.45) late++;
      late /= this.dt.length;
      const w = this.works.length ? quant(this.works, 0.5) : -1;
      const js = this.jss.length ? quant(this.jss, 0.5) : 0;
      this.dt.length = 0;
      this.works.length = 0;
      this.jss.length = 0;
      this.odd.unshift(this.off || 0);
      this.off = 0;
      if (this.odd.length > 4) this.odd.length = 4;
      if (w > 0) {
        this.w = w;
        this.wjs = js;
      }
      if (this.think && w > 0) {
        this.think = false;
        if (!this.save) {
          const b = this.best(w, js);
          if (auto) this.rung = Math.max(this.rung, b.rung);
          this.goal = b.goal;
          this.clear();
          return true;
        }
      }

      // 画面のほうが 30回/秒でしか呼びに来ない(省電力モード)。仕事は間に合っているので、絵は落とさない
      if (this.goal < 20 && low > 29 && mid < 37 && w > 0 && w < T60 * 0.95) {
        // 拍は変えない: 仕事の長さを見誤っているだけの電話でも、「2拍に1枚」なら必ずそろう
        this.goal = this.slower() || this.goal;
        this.slept = true;
        this.clear();
        return true;
      }
      // 省電力モードが終わった: 間隔の短いコマが混じり始める
      if (this.tick > 28 && low < 22) {
        this.tick = T60;
        if (w > 0 && !this.save) {
          const b = this.best(w, js);
          if (auto) this.rung = Math.max(this.rung, b.rung);
          this.goal = b.goal;
        }
        return auto;
      }

      if (late > 0.18 || mid > this.goal * 1.25) {
        this.calm = 0;
        this.bad++;
        if (!auto) return this.bad >= 3 && this.ease(); // 手で選んだ画質は変えない。間隔だけを、そろうところまで落とす
        // 仕事が軽いのに遅れるのは、絵のせいではない(他のアプリ、読み込みの展開など)
        // ただし続くなら、まぜこぜのまま放っておかず、1つ遅い間隔にそろえる(絵はそのまま)
        if (w > 0 && w < this.goal * 0.55) {
          const g = ++this.light >= 3 && !this.save ? this.slower() : 0;
          if (!g) return false;
          this.goal = g;
          this.light = 0;
          this.clear();
          return true;
        }
        this.light = 0;
        const hasty = this.fresh < 9000;
        if (this.bad < (hasty ? 1 : 3)) return false;
        this.bad = 0;
        if (this.rose >= 0 && this.now - this.rose < 20000) {
          // 上げたばかりの段が重すぎた
          this.block[this.rung] = this.now + 120000 * Math.pow(2, Math.min(4, this.fails++));
          this.rose = -1;
        }
        const was = this.rung;
        const g = this.goal;
        const b = w > 0 ? this.best(Math.max(w, this.goal * roomOf(this.goal) * 1.12), js) : { rung: this.rung + 1, goal: this.goal };
        this.goal = Math.max(this.goal, b.goal);
        // 60 → 30 に移る時は、浮いた時間のぶん絵を戻してよい
        this.rung = this.goal > g ? Math.min(was, Math.max(b.rung, was - 3)) : Math.min(LAST, Math.max(was + 1, Math.min(b.rung, was + 3)));
        this.odd.length = 0;
        return this.rung !== was || this.goal !== g;
      }
      this.bad = 0;
      this.light = 0;
      if (!auto) return this.odd.length >= 4 && this.odd.reduce((a, v) => a + v, 0) / (4 * WIN) > ODD && this.ease();
      // 大きくは遅れないが、ときどき絵がのびる: 段を下げてそろえる。いちばん速い間隔で段が粗くなるくらいなら、遅い間隔へ
      if (this.odd.length >= 4) {
        const share = this.odd.reduce((a, v) => a + v, 0) / (4 * WIN);
        if (share > ODD) {
          this.odd.length = 0;
          this.calm = 0;
          if (this.rose >= 0 && this.now - this.rose < 20000) {
            this.block[this.rung] = this.now + 120000 * Math.pow(2, Math.min(4, this.fails++));
            this.rose = -1;
          }
          // 1段下げても同じようにのびるなら、重さではなく、間に合わせる余りの問題
          const g = this.save ? 0 : this.slower();
          if (g && (this.rung >= GOOD60 || share > this.oddWas * 0.6 || (w > 0 && w < this.goal * 0.4))) {
            this.goal = this.floor = g;
            this.floorT = this.now + 180000 * Math.pow(2, Math.min(3, this.floorN++));
            this.trial = null;
            this.oddWas = 1;
            return true;
          }
          // 2段下げても良くならないなら、絵の重さのせいではない(他のアプリ、新しい土地の支度)。元の段に戻して、しばらくは触らない
          if (this.now < this.holdT || this.rung >= LAST || (w > 0 && w < this.goal * 0.25)) return false;
          const t = this.trial;
          if (t && share > t.share * 0.6 && this.rung - t.rung >= 2) {
            this.rung = t.rung;
            this.trial = null;
            this.holdT = this.now + 120000;
            return true;
          }
          if (!t || share <= t.share * 0.6) this.trial = { rung: this.rung, share };
          this.oddWas = share;
          this.rung++;
          return true;
        }
      }
      if (w <= 0 || this.rung === 0) return false;
      // 余力が続いたら1段だけ上げる
      const up = this.rung - 1;
      const room = this.save ? ROOM_SAVE : this.k > 1 || this.tick < 28 ? roomOf(this.goal) : ROOM;
      const even = this.odd.length >= 4 && this.odd.reduce((a, v) => a + v, 0) <= WIN * 4 * 0.02;
      if (even && js + ((w - js) / COST[this.rung]) * COST[up] < this.goal * room * 0.85 && this.block[up] <= this.now) this.calm += span;
      else this.calm = Math.max(0, this.calm - span);
      if (this.calm < 25000) return false;
      this.calm = 0;
      this.rung = up;
      this.rose = this.now;
      return true;
    }
    // 1つ遅い間隔へ移る。もう無ければ false
    ease() {
      const g = this.save ? 0 : this.slower();
      if (!g) return false;
      this.goal = g;
      this.clear();
      return true;
    }
    // 重すぎて止まった。n段下げて、しばらくは戻らない
    hurt(n) {
      const was = this.rung;
      this.rung = Math.min(LAST, was + n);
      for (let r = 0; r < this.rung; r++) this.block[r] = Math.max(this.block[r], this.now + 600000);
      this.stuck = 0;
      this.clear();
      return this.rung !== was;
    }
    // 設定の「30fpsで節約」が変わった
    saving(on) {
      if (this.save === on) return;
      this.save = on;
      const L = levels(this.tick);
      this.goal = on ? L[L.length - 1] : L[0];
      this.clear();
      this.fresh = 0;
    }
    pack() {
      return { r: this.rung, g: this.goal > 20 ? 30 : 60 };
    }
  }

  // ---- 見張り ----
  // GPU が止まって描画の窓を取り上げられた時に、どうするかを決める。
  // 'again' 作り直すだけ / 'down' 軽くして続ける / 'lite' 軽い3Dへ退く
  class Guard {
    constructor() {
      this.hits = []; // 止まった時刻
      this.slow = []; // 2秒を超えて止まったコマの時刻
    }
    hit(now) {
      this.hits = this.hits.filter(t => now - t < 600000);
      this.hits.push(now);
      return this.hits.length >= 4 ? 'lite' : 'down';
    }
    // 窓を取り上げられた。seen = 画面が見えていた ms。裏から戻ってすぐなら、よくあることなので気にしない
    lost(now, seen) {
      return seen < 10000 ? 'again' : this.hit(now);
    }
    // 遊んでいる間の1コマ。d = 前のコマからの ms。1分に2度、2秒を超えて止まったら数える
    frame(now, d) {
      if (d < 2000 || d > 60000) return null;
      this.slow = this.slow.filter(t => now - t < 60000);
      this.slow.push(now);
      if (this.slow.length < 2) return null;
      this.slow = [];
      return this.hit(now);
    }
    // 幕が下りたままの ms
    veil(ms) {
      return ms > 60000 ? 'lite' : null;
    }
  }

  // ---- 端末につなぐ部分 ----
  const KEY = 'beta_astraveil_pace';
  const VER = 3; // 段の中身を大きく変えたら上げる(覚えた値を捨てる)
  const id = () => `${VER}/${Math.min(screen.width, screen.height)}x${Math.max(screen.width, screen.height)}@${window.devicePixelRatio || 1}`;
  const load = () => {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || 'null');
      return o && o.id === id() ? o : null;
    } catch (e) {
      return null;
    }
  };
  let core = null;
  let kept = '';
  const get = () => core || (core = new Pace(load())); // 置き場を禁じた Safari は localStorage という名を見るだけで例外になるので、load の中でだけ触る
  const keep = () => {
    const s = JSON.stringify({ id: id(), ...core.pack() });
    if (s === kept) return;
    kept = s;
    try {
      localStorage.setItem(KEY, s);
    } catch (e) {} // 保存できない端末では毎回測る
  };

  const beat = new X.Beat();
  let lastCall = -1; // 前の呼び出しの時刻
  let veiled = true;
  let between = 4; // 絵と絵の間に、休む呼び出しが来ているか(来ないのに取っておくと、丸1枚遅れて出る)
  let gaps1 = false;
  let spare = 0; // 省電力と見てから、休ませた呼び出しの数
  let n = 0;
  let sync = null; // 終わりを待っている目印
  let syncT = 0;
  let syncRung = 0;
  let syncJs = 0;
  const auto = () => (G.settings.quality || 'auto') === 'auto';
  const poll = () => {
    const gl = X.gl;
    if (!sync) return;
    if (!gl || X.lost || sync.gen !== X.gen || X.quiet) {
      sync = null;
      return;
    }
    const t = performance.now() - syncT;
    if (gl.getSyncParameter(sync.h, gl.SYNC_STATUS) === gl.SIGNALED || t > 200) {
      gl.deleteSync(sync.h);
      sync = null;
      if (syncRung === core.rung) core.work(t, syncJs);
    } else setTimeout(poll, 2);
  };

  // 3Dを描いている印。隠れる時・閉じる時に消すので、次の起動で残っていたら、描いている最中にページごと落ちている
  const MARK = 'beta_astraveil_gl';
  const mark = n => {
    try {
      if (n) localStorage.setItem(MARK, String(n));
      else localStorage.removeItem(MARK);
    } catch (e) {} // 保存できない端末では見張らない
  };
  let fell = -1; // 続けて落ちた回数
  let live = false;
  let liveT = 0;

  X.pace = {
    Pace,
    Guard,
    guard: new Guard(),
    // 起動の時に1度。続けて落ちた回数を返し、そのぶん軽い段から始める
    fell() {
      if (fell >= 0) return fell;
      fell = 0;
      try {
        fell = +localStorage.getItem(MARK) || 0;
      } catch (e) {}
      if (fell) this.hurt(2);
      mark(0);
      return fell;
    },
    // 世界が見えている間は on。1分もてば、続けて落ちた数は忘れる
    live(on) {
      const t = performance.now();
      if (on === live) {
        if (on && fell > 0 && t - liveT > 60000) mark((fell = 0) + 1);
        return;
      }
      live = on;
      liveT = t;
      mark(on ? this.fell() + 1 : 0);
    },
    hurt(n) {
      get().hurt(n);
      keep();
    },
    COST,
    get core() {
      return get();
    },
    levels,
    // 自動の時の段
    get rung() {
      return get().rung;
    },
    get goal() {
      return get().goal;
    },
    beat,
    d: T60, // 今の絵で、世界を進める時間(ms)。skip() が false を返すたびに決まる
    // 今回の呼び出しで描くのを休むか。描く時は、進める時間を d に置く
    skip(now) {
      const c = get();
      const gap = now - lastCall;
      lastCall = now;
      if (!G.R3D || !G.R3D.full || G.R3D.busy || veiled) {
        // 幕の裏と、軽い3Dでは、呼ばれるたびに描く
        veiled = !!(G.R3D && G.R3D.busy);
        if (X.post) X.post.due = null;
        this.d = beat.raw(now);
        return false;
      }
      if (beat.watch(gap, c.w > 0 && c.w < 14)) c.beatIs(beat.b);
      if (Math.abs(c.tick - beat.b) > 0.05) beat.set(c.tick);
      beat.k = c.k;
      if (beat.early(now)) {
        gaps1 = true;
        if (X.post && X.post.due && beat.eve(now)) this.show();
        if (c.slept && ++spare > 60) c.awake();
        return true;
      }
      if (beat.n >= c.k && gap > beat.b * 1.5) spare = 0;
      if (X.post && X.post.due) this.show(); // 出しそびれた絵。抜かさず、先に出す
      between = gaps1 ? Math.min(6, between + 1) : Math.max(0, between - 2);
      gaps1 = false;
      this.d = beat.take(now);
      return false;
    },
    // 画面に出すのを、次の絵の直前の拍まで待つか。main.js が、描く直前に1度だけ plan() で決める(絵の途中で変わらないように)
    hold: false,
    plan() {
      const m = G.game.mode;
      return (this.hold = !!core && core.k > 1 && between > 1 && !veiled && !G.R3D.busy && !X.noHold && G.game.modeStack[0] === 'play' && (m === 'play' || m === 'dialog') && !(X.stage && X.stage.k > 0));
    },
    flip: null, // 取っておいた文字と印を、絵と同時に出す(main.js)
    show() {
      X.post.show();
      if (this.flip) this.flip();
    },
    // 幕の裏で、何も描かない呼び出しの時刻の列から、画面の拍を決める。拍(ms)を返す
    tick(times) {
      const b = beat.measure(times);
      if (b) get().beatIs(b);
      return b;
    },
    // 描き終えた直後に呼ぶ。t0 = 描き始めた時刻、d = 前のコマからの ms
    frame(t0, d) {
      const c = get();
      c.saving(!!G.settings.fps30);
      if (c.frame(d, auto(), beat.n + (beat.slip ? 1 : 0))) keep();
      if (++n % 9 || sync || !X.gl || !X.gl.fenceSync || X.lost || X.quiet) return;
      const h = X.gl.fenceSync(X.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!h) return;
      X.gl.flush();
      sync = { h, gen: X.gen };
      syncT = t0;
      syncJs = performance.now() - t0;
      syncRung = c.rung;
      setTimeout(poll, 2);
    },
    // 幕の裏の計測。w = 1コマの ms、tick = 何もしない時の呼び出し間隔
    tune(w, tick, js) {
      const c = get();
      c.save = !!G.settings.fps30;
      if (!auto()) {
        // 手で選んだ画質は変えず、描く間隔だけを合わせる
        const r = c.rung;
        if (tick > 0) c.tick = tick;
        const L = levels(c.tick);
        c.goal = c.save ? L[L.length - 1] : L.find(g => w < g * 0.92) || L[L.length - 1];
        c.rung = r;
        c.clear();
        return false;
      }
      const m = c.tune(w, tick, js);
      keep();
      return m;
    },
    fits(w, tick, js) {
      const c = get();
      if (auto()) return c.fits(w, tick, js);
      const L = levels(c.tick);
      return c.known && !(tick > 0 && Math.abs(tick - c.tick) > 6) && c.goal === (c.save ? L[L.length - 1] : L.find(g => w < g * 0.92) || L[L.length - 1]);
    },
    clear() {
      get().clear();
    },
  };
})();
