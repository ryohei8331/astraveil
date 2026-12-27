'use strict';
// ASTRAVEIL フル3D: WebGL2 の薄い土台(プログラム・メッシュ・ターゲット・テクスチャ・フレームUBO・レイヤー登録)
//
// 使い方の要点(props / actors / fx を書く人へ)
//  const p = G.gfx.program('name', vs, fs, {DEFINE:1});  p.use(); p.set('uFoo', v); p.tex('uMap', texture);
//  const m = G.gfx.mesh({ attributes:{ aPos:{data,size:3}, ... }, index, instances:{ iPos:{data,size:4} } }); m.draw(instanceCount?);
//  属性名とロケーションは ATTR の表で固定なので、VAO はどのプログラムとも組み合わせられる。
//  シェーダは #version を書かない。`#include <frame>` `#include <lighting>` などで共通部品を取り込む。
//  テクスチャユニット 0..6 は各マテリアルが自由に使える。7..15 は共通テクスチャ用に予約(下の GLOBAL_TEX)。
(() => {
  const X = G.gfx;
  X.gl = null;
  X.ok = false;
  X.lost = false;
  X.chunks = X.chunks || {};
  // tris/calls は直前の1コマ、ms はCPU時間のならし値、texMB は見積もり、models は actors.js が書く
  X.stats = { tris: 0, calls: 0, ms: 0, step: 0, texMB: 0, models: 0, actors: 0, errors: 0 };
  X.caps = { half: false, floatRT: false, linearFloat: true, samples: 0, aniso: 0, parallel: null };

  // ---- テクスチャの使用量の見積もり ----
  let texBytes = 0;
  X.memory = {
    add(bytes) {
      texBytes += bytes;
      X.stats.texMB = Math.round(texBytes / 104857.6) / 10;
    },
    reset() {
      texBytes = 0;
      X.stats.texMB = 0;
    },
  };

  const ATTR = {
    aPos: 0,
    aNrm: 1,
    aUV: 2,
    aCol: 3,
    aMat: 4,
    aJoints: 5,
    aWeights: 6,
    aTan: 7,
    iA: 8,
    iB: 9,
    iC: 10,
    iD: 11,
    iE: 12,
    iF: 13,
    aX: 14,
    aY: 15,
  };
  // 共通サンプラ → 固定ユニット(毎フレーム scene が一度だけ束ねる)
  const GLOBAL_TEX = {
    uShadowMap: 15,
    uSkyMap: 14,
    uNoise: 13,
    uHeightMap: 12,
    uMatMap: 11,
    uMatMap2: 10,
    uDetail: 9,
    uSceneDepth: 8,
    uLampMap: 7,
  };
  X.ATTR = ATTR;
  X.GLOBAL_TEX = GLOBAL_TEX;

  const programs = [],
    meshes = [],
    textures = [];
  const progByKey = new Map();
  let curProg = null,
    curVao = null;

  // 表にない属性名には、その場で空きスロットを割り当てる(シェーダとメッシュで同じ番号になる)。
  // 16個を使い切ったら名前どうしで共用し、1つのメッシュ・シェーダの中で重なった時だけ例外にする。
  const slotOf = (name, used) => {
    if (ATTR[name] !== undefined) return ATTR[name];
    const busy = new Set([...Object.values(ATTR), ...(used || [])]);
    let s = 15;
    while (s >= 0 && busy.has(s)) s--;
    if (s < 0) {
      s = 15;
      while (s >= 0 && used && used.has(s)) s--;
    }
    if (s < 0) throw new Error('gfx: 頂点属性が多すぎる: ' + name);
    return (ATTR[name] = s);
  };
  // 頂点シェーダの in 宣言を読む(layout(location=) 付きはそのまま尊重)
  const bindInputs = (gl, p) => {
    const used = new Map(),
      src = p.vsrc.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, ''),
      decl = [];
    for (const m of src.matchAll(
      /(layout\s*\([^)]*\)\s*)?\bin\s+(?:(?:highp|mediump|lowp)\s+)?(?:float|int|uint|[iu]?vec[234]|mat[234])\s+([\w\s,]+);/g
    ))
      if (!m[1]) for (const n of m[2].split(',')) decl.push(n.trim());
    for (const n of decl) if (ATTR[n] !== undefined) used.set(ATTR[n], n);
    for (const n of decl) if (ATTR[n] === undefined) used.set(slotOf(n, used), n);
    const seen = new Map();
    for (const n of decl) {
      const s = ATTR[n];
      if (seen.has(s) && seen.get(s) !== n && new RegExp('#\\s*if').test(src) === false)
        throw new Error(`gfx: ${p.name} の属性 ${seen.get(s)} と ${n} のスロットが重なった`);
      seen.set(s, n);
      gl.bindAttribLocation(p.h, s, n);
    }
  };

  const expand = (src, seen = new Set()) =>
    src.replace(/^[ \t]*#include <(\w+)>[^\n]*$/gm, (_, n) => {
      if (seen.has(n)) return '';
      seen.add(n);
      if (X.chunks[n] === undefined) throw new Error('gfx: シェーダ部品がない: ' + n);
      return expand(X.chunks[n], seen);
    });

  // シェーダの中に mat2・mat3・mat4 が1つでもあると、iPhone や Mac の翻訳係が行列の一式を読みこみ、
  // 頂点側と画素側のそれぞれで 0.06 秒ほど余計にかかる。だからフレームの行列は列4本で渡し、
  // 「uViewProj * vec4(...)」という書き方は、ここで M4(uViewProj, vec4(...)) に直す
  const noMat = src => {
    const re = /\b(uView|uProj|uViewProj|uInvViewProj|uShadowVP|uBakeVP)\s*\*\s*(?=[A-Za-z_])/g;
    let out = '',
      at = 0,
      m;
    while ((m = re.exec(src))) {
      let i = re.lastIndex;
      while (/\w/.test(src[i])) i++;
      if (src[i] === '(') {
        let d = 0;
        do {
          if (src[i] === '(') d++;
          else if (src[i] === ')') d--;
          i++;
        } while (d && i < src.length);
      }
      while (/[\w.]/.test(src[i])) i++;
      out += src.slice(at, m.index) + `M4(${m[1]},${src.slice(re.lastIndex, i)})`;
      at = re.lastIndex = i;
    }
    return out + src.slice(at);
  };
  X.noMat = noMat;

  const compile = p => {
    const gl = X.gl;
    const defs = Object.entries(p.defines)
      .filter(e => e[1] !== false && e[1] != null)
      .map(e => `#define ${e[0]} ${e[1] === true ? 1 : e[1]}`)
      .join('\n');
    const head =
      '#version 300 es\n' +
      (X.caps.half ? '' : '#define LDR 1\n') +
      'precision highp float;\nprecision highp int;\nprecision highp sampler2DShadow;\nprecision highp sampler2DArray;\nprecision highp sampler3D;\n' +
      defs +
      '\n';
    const mk = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    p.vsrc = head + '#define VERTEX 1\n' + noMat(expand(p.vs));
    p.fsrc = head + '#define FRAGMENT 1\nlayout(location=0) out vec4 outColor;\n' + noMat(expand(p.fs));
    p.h = gl.createProgram();
    p.sv = mk(gl.VERTEX_SHADER, p.vsrc);
    p.sf = mk(gl.FRAGMENT_SHADER, p.fsrc);
    gl.attachShader(p.h, p.sv);
    gl.attachShader(p.h, p.sf);
    bindInputs(gl, p);
    gl.linkProgram(p.h);
    p.ready = false;
    p.uni = null;
    p.sent = performance.now();
  };
  const finish = p => {
    const gl = X.gl;
    if (!gl.getProgramParameter(p.h, gl.LINK_STATUS) && !gl.isContextLost()) {
      const lv = gl.getShaderInfoLog(p.sv),
        lf = gl.getShaderInfoLog(p.sf);
      const which = lv ? p.vsrc : p.fsrc,
        log = lv || lf || gl.getProgramInfoLog(p.h) || '';
      const ln = (/ERROR: \d+:(\d+)/.exec(log) || [])[1];
      const ctx = ln
        ? which
            .split('\n')
            .slice(Math.max(0, ln - 3), +ln + 1)
            .join('\n')
        : '';
      throw new Error(`gfx: ${p.name} のシェーダが失敗: ${log.slice(0, 500)}\n${ctx}`);
    }
    gl.deleteShader(p.sv);
    gl.deleteShader(p.sf);
    p.sv = p.sf = null;
    p.uni = {};
    let unit = 0;
    const n = gl.getProgramParameter(p.h, gl.ACTIVE_UNIFORMS) || 0;
    gl.useProgram(p.h);
    curProg = p;
    for (let i = 0; i < n; i++) {
      const u = gl.getActiveUniform(p.h, i);
      if (!u) continue;
      const loc = gl.getUniformLocation(p.h, u.name);
      if (!loc) continue; // UBO内の変数
      const nm = u.name.replace(/\[0\]$/, '');
      const o = { loc, type: u.type, size: u.size, unit: -1 };
      switch (u.type) {
        case gl.SAMPLER_2D:
        case gl.SAMPLER_3D:
        case gl.SAMPLER_2D_SHADOW:
        case gl.SAMPLER_2D_ARRAY:
        case gl.SAMPLER_CUBE:
          o.unit = GLOBAL_TEX[nm] !== undefined ? GLOBAL_TEX[nm] : unit++;
          gl.uniform1i(loc, o.unit);
      }
      p.uni[nm] = o;
    }
    // 値の束の番号は、受け取りの時に結んでおく(遊んでいる間に尋ねると、画面ごと待たされる)
    for (const k in X.BLOCKS) {
      if (k !== 'Frame' && !new RegExp(`uniform ${k}\\b`).test(p.vsrc)) continue;
      const b = gl.getUniformBlockIndex(p.h, k);
      if (b !== gl.INVALID_INDEX && b < 1000) gl.uniformBlockBinding(p.h, b, X.BLOCKS[k]);
    }
    p.ready = true;
    p.fresh = true; // まだ一度も描いていない
    p.at = performance.now(); // 使えるようになった時刻(計測用)
  };

  // ---- 訳す順番 ----
  // シェーダは登録だけ先に済ませ、GPU へ渡して訳してもらうのは「今の画面が使うもの」から。
  // 初めて開いた端末では1本に 0.1〜0.6 秒かかり、しかも1列に並ぶ(2回目からはブラウザの控えで一瞬)。
  // X.passes が真の間(毎コマの描画の中)に、まだ訳し終えていないものを use() すると、待たずにその描画だけを飛ばす。
  // 描画の外(焼き物など)で use() すると、これまでどおり終わるまで待つ。
  const asked = []; // 頼まれた順
  const spare = []; // あとからでもよい物の列。asked が空いた時だけ進める
  const pend = p => !p.ready && !p.bad;
  X.passes = false;
  X.skip = false; // 今 use() 中のシェーダがまだ使えない(描画命令を捨てる)
  X.pumped = false; // 順番を回す人がいるか
  X.missing = 0; // このコマで飛ばした、要るシェーダの数(0 になるまで幕を上げない)
  X.lack = 0; // このコマで飛ばした、あとからでもよい物の数
  X.must = 0; // このコマで飛ばした、これが無いと世界に見えない物の数(幕を早めに上げる時でも、これだけは待つ)
  X.dark = 0; // このコマで飛ばした、大きな影の数(そろうまで影は落とさない)
  X.CASTS = /^(terrain|props|plant|rock|landmark)-depth$|^model-shadow$/; // 鳥や小物の影は待たない
  const skipped = p => {
    if (X.CASTS.test(p.name)) X.dark++;
    if (p.later) X.lack++;
    else {
      X.missing++;
      if (X.CORE.test(p.name)) X.must++;
    }
  };
  // 初めて使うシェーダは GPU の側で仕上げに 0.1〜0.6 秒かかり、その間に GPU へ何かを尋ねると、答えが返るまでゲームごと止まる。
  // だから初めて使ったあとの少しの間(quiet)は、何も尋ねない。題字の間(soft)は、描くことも頼まない(calm)
  X.BLOCKS = { Frame: 0, Skin: 3, SoftSkin: 5 };
  X.soft = false;
  X.hold = false; // 最初に要る物を頼み終えるまで、あとからでもよい物を始めない
  X.WIDE = 2; // 待たせている間に並べておく本数。4 にすると、先に要る焼き物が後の物と分け合って遅れた(WebKit で実測)
  X.wide = 2; // いまの本数(scene.js が決める)
  X.haste = false; // 幕の裏: 止まってもよいので、とにかく急ぐ
  let calmT = 0,
    calmMs = 220;
  const settle = () => {
    X.newT = performance.now();
    // 積み上げるのは題字の間だけ。幕の裏では gate が返事を待って進むので、積むと幕が上がった後も何十秒も影や光を受け取れない
    calmT = X.soft ? Math.max(X.newT, calmT) + calmMs : X.newT + Math.min(calmMs, 350);
  };
  Object.defineProperty(X, 'quiet', { get: () => calmT > 0 && performance.now() < calmT });
  Object.defineProperty(X, 'calm', {
    get() {
      if (!calmT) return false;
      const t = performance.now();
      if (t < calmT) return true;
      calmT = 0;
      X.gl.getError(); // まだ終わっていなければ、ここで少し止まる。その長さから、次に待つ時間を決める
      const d = performance.now() - t;
      calmMs = d > 25 ? Math.min(1500, calmMs + d) : d < 4 ? Math.max(40, calmMs * 0.85) : calmMs;
      return false;
    },
  });
  X.ask = (p, first) => {
    if (!pend(p) || p.h) return p;
    const q = p.later && !first ? spare : asked;
    const i = q.indexOf(p);
    if (i >= 0) {
      if (!first) return p;
      q.splice(i, 1);
    }
    if (first) q.unshift(p);
    else q.push(p);
    return p;
  };
  // 毎コマ呼ぶ。GPU の列に n 本まで並べておく。all: 頼まれていないものも手すきのうちに訳す
  X.pump = (n = 2, all = false) => {
    if (!X.gl || X.lost) return;
    X.pumped = true;
    let fly = 0;
    for (const p of programs) {
      if (!p.h || !pend(p)) continue;
      if (X.caps.parallel && !p.linked) {
        fly++;
        continue;
      }
      // 訳し終わった(または、終わったか尋ねられない端末なので待つしかない)。受け取りは1コマに1本
      try {
        finish(p);
      } catch (e) {
        p.bad = e;
        X.stats.errors++;
        console.error(e);
      }
      return;
    }
    while (fly < n) {
      let p = asked.shift();
      if (!p && fly < 2 && !X.hold) p = spare.shift(); // 要る物が訳されている間は、横から割り込まない
      if (!p && all) p = programs.find(q => !q.h && pend(q));
      if (!p) return;
      if (p.h || !pend(p)) continue;
      compile(p);
      fly++;
    }
  };
  // 題字の間、GPU に何も尋ねられない時(calm)のための送り方。終わったかは尋ねず、渡してからの時間で見当をつけて、列を空けない。
  // 受け取りは、尋ねてよくなってから pump がする
  X.feed = () => {
    if (!X.gl || X.lost || X.hold || !X.caps.parallel || !asked.length) return;
    const now = performance.now();
    let fly = 0,
      out = 0;
    for (const p of programs) {
      if (!p.h || !pend(p)) continue;
      out++;
      if (now - p.sent < 900) fly++;
    }
    if (fly >= X.wide || out >= 8) return;
    const p = asked.shift();
    if (!p.h && pend(p)) compile(p);
  };
  // まだ訳し終えていない、頼まれた本数(あとからでもよい物は数えない)
  Object.defineProperty(X, 'waiting', {
    get: () => {
      let n = asked.length;
      for (const p of programs) if (p.h && pend(p) && !p.later) n++;
      return n;
    },
  });

  class Program {
    constructor(name, vs, fs, defines) {
      this.name = name;
      this.vs = vs;
      this.fs = fs;
      this.defines = defines || {};
      this.h = null;
      this.ready = false;
      this.bad = null; // 訳せなかった時の例外
      this.fresh = true;
      this.later = false;
      this.idle = false; // 今は使わない変わり種。頼む列に載せず、手すきに訳す
    }
    get gl() {
      return X.gl;
    }
    // 訳し終わったか。まだ頼んでいなければ、頼んでから false。待たせずに調べられない端末では、渡したあとは常に true
    get linked() {
      if (this.ready) return true;
      if (!this.h) {
        if (X.pumped) {
          X.ask(this);
          return false;
        }
        compile(this); // 確認ページなど、順番を回す人がいない所
      }
      if (!X.caps.parallel) return true;
      if (X.quiet && !X.haste) return false;
      return !!X.gl.getProgramParameter(this.h, X.caps.parallel.COMPLETION_STATUS_KHR);
    }
    // 使えるが、まだ一度も描いていない。めったに出ない光は、この間に大きさ0の物を1つ描いて、本番の前に仕上げを済ませる
    get cold() {
      return this.ready && this.fresh;
    }
    // 待たずに使えるか(使えるなら受け取っておく)。描画の中で焼き物をする時は、先にこれで確かめる
    get got() {
      if (this.ready) return true;
      if (this.bad) throw this.bad;
      if (!this.linked) return false;
      finish(this);
      return true;
    }
    use() {
      X.skip = false;
      if (!this.ready) {
        if (this.bad) throw this.bad;
        if (X.passes && !this.got) {
          X.skip = true;
          curProg = null;
          skipped(this);
          return this;
        }
        if (!this.h) compile(this);
        if (!this.ready) finish(this);
      }
      if (this.fresh) {
        // 初めて描く時、GPU は最後の仕上げでまた引っかかる。幕の裏では1コマにまとめて起こさないよう分ける
        if (X.passes && X.gate && !X.gate(this)) {
          X.skip = true;
          curProg = null;
          skipped(this);
          return this;
        }
        this.fresh = false;
        settle();
      }
      if (curProg !== this) {
        X.gl.useProgram(this.h);
        curProg = this;
      }
      return this;
    }
    has(name) {
      if (!this.ready) {
        if (X.skip) return false;
        this.use();
      }
      return !!this.uni[name];
    }
    // 値の型はシェーダ側の宣言から決まる(float / vecN / matN / 配列)
    set(name, v, y, z, w) {
      if (X.skip) return this;
      const u = this.uni[name],
        gl = X.gl;
      if (!u) return this;
      switch (u.type) {
        case gl.FLOAT:
          if (u.size > 1) gl.uniform1fv(u.loc, v);
          else gl.uniform1f(u.loc, v);
          break;
        case gl.FLOAT_VEC2:
          if (y !== undefined) gl.uniform2f(u.loc, v, y);
          else gl.uniform2fv(u.loc, v);
          break;
        case gl.FLOAT_VEC3:
          if (y !== undefined) gl.uniform3f(u.loc, v, y, z);
          else gl.uniform3fv(u.loc, v);
          break;
        case gl.FLOAT_VEC4:
          if (y !== undefined) gl.uniform4f(u.loc, v, y, z, w);
          else gl.uniform4fv(u.loc, v);
          break;
        case gl.FLOAT_MAT4:
          gl.uniformMatrix4fv(u.loc, false, v);
          break;
        case gl.FLOAT_MAT3:
          gl.uniformMatrix3fv(u.loc, false, v);
          break;
        case gl.INT:
        case gl.BOOL:
          gl.uniform1i(u.loc, v ? +v : 0);
          break;
        default:
          this.tex(name, v);
      }
      return this;
    }
    tex(name, t) {
      if (X.skip) return this;
      const u = this.uni[name];
      if (!u || !t) return this;
      const gl = X.gl;
      gl.activeTexture(gl.TEXTURE0 + u.unit);
      gl.bindTexture(t.target || gl.TEXTURE_2D, t.h || t);
      return this;
    }
  }
  X.programs = programs;
  // 登録だけする。GPU で訳すのは、use() された時か、X.pump() の順番が来た時
  X.program = (name, vs, fs, defines) => {
    const key = name + JSON.stringify(defines || {});
    let p = progByKey.get(key);
    if (!p) {
      p = new Program(name, vs, fs, defines);
      p.later = X.LATER.test(name);
      progByKey.set(key, p);
      programs.push(p);
    }
    return p;
  };
  // 初めての端末で時間がかかりすぎる時は、これだけそろえば幕を上げる(草木・岩・碑は、訳し終えた順に加わる)
  X.CORE = /^(terrain|floor|water|props|model|sky|composite|country)/;
  // 無くても世界に入ってよいもの。影・雲・遠い木・粒の光は、あとからにじむように加わる
  X.LATER = /^(air|shaft|exit-veil|way|fx-|beastfx|foefx|soft-|stage-|flower|cloud-|bloom|water-far|props-fx|plant-bake|impostor|life|blob|bake-n3|model-shadow)|-depth$/;

  // ---- メッシュ(VAO) ----
  // share: 別のメッシュを渡すと頂点・索引バッファを共有し、インスタンスだけ独立に持つ
  const typeOf = (gl, a) =>
    a instanceof Float32Array
      ? gl.FLOAT
      : a instanceof Uint8Array
        ? gl.UNSIGNED_BYTE
        : a instanceof Int8Array
          ? gl.BYTE
          : a instanceof Uint16Array
            ? gl.UNSIGNED_SHORT
            : a instanceof Int16Array
              ? gl.SHORT
              : gl.UNSIGNED_INT;
  class Mesh {
    constructor(o) {
      this.o = o;
      this.build();
    }
    build() {
      const gl = X.gl,
        o = this.o;
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      curVao = null;
      this.bufs = {};
      const shared = new Map(),
        slots = new Map();
      const add = (name, a, div) => {
        let b = o.share && div === 0 ? o.share.bufs[name] : a.from ? this.bufs[a.from] : shared.get(a.data);
        if (!b) {
          b = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, b);
          gl.bufferData(gl.ARRAY_BUFFER, a.data, a.dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
          shared.set(a.data, b);
        } else gl.bindBuffer(gl.ARRAY_BUFFER, b);
        this.bufs[name] = b;
        const loc = a.loc !== undefined ? a.loc : slotOf(name, slots);
        if (slots.has(loc)) throw new Error(`gfx: メッシュの属性 ${slots.get(loc)} と ${name} のスロットが重なった`);
        slots.set(loc, name);
        const t = a.type || typeOf(gl, a.data),
          n = Math.ceil(a.size / 4);
        const bpe = { [gl.FLOAT]: 4, [gl.UNSIGNED_INT]: 4, [gl.UNSIGNED_SHORT]: 2, [gl.SHORT]: 2 }[t] || 1;
        for (let i = 0; i < n; i++) {
          // size 16 は mat4(4ロケーション連続)
          gl.enableVertexAttribArray(loc + i);
          const sz = n > 1 ? 4 : a.size,
            off = (a.offset || 0) + i * 4 * bpe,
            st = a.stride || (n > 1 ? a.size * bpe : 0);
          if (a.integer) gl.vertexAttribIPointer(loc + i, sz, t, st, off);
          else gl.vertexAttribPointer(loc + i, sz, t, !!a.norm, st, off);
          gl.vertexAttribDivisor(loc + i, div);
        }
      };
      for (const n in o.attributes || {}) add(n, o.attributes[n], 0);
      for (const n in o.instances || {}) add(n, o.instances[n], 1);
      if (o.index) {
        if (o.share) {
          this.ib = o.share.ib;
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib);
        } else {
          this.ib = gl.createBuffer();
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, o.index, gl.STATIC_DRAW);
        }
        this.itype = o.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        this.ibpe = o.index.BYTES_PER_ELEMENT;
      }
      gl.bindVertexArray(null);
      const f = o.attributes && Object.values(o.attributes)[0];
      this.count = o.count !== undefined ? o.count : o.index ? o.index.length : f ? f.data.length / f.size : 0;
      this.inst =
        o.instanceCount !== undefined
          ? o.instanceCount
          : o.instances
            ? (() => {
                const i = Object.values(o.instances)[0];
                return i.stride ? i.data.byteLength / i.stride : i.data.length / i.size;
              })()
            : 0;
      this.mode = o.mode === undefined ? gl.TRIANGLES : o.mode;
    }
    bind() {
      if (curVao !== this) {
        X.gl.bindVertexArray(this.vao);
        curVao = this;
      }
    }
    // 動的インスタンスの書き換え(count は要素数=配列の個数)
    update(name, data, count) {
      const gl = X.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufs[name]);
      if (count === undefined) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      else if (count > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count);
    }
    draw(instances, first = 0, count) {
      const gl = X.gl,
        n = count === undefined ? this.count : count,
        k = instances === undefined ? this.inst : instances;
      if (!n || (this.o.instances && !k) || X.skip) return;
      this.bind();
      if (this.ib) {
        if (k) gl.drawElementsInstanced(this.mode, n, this.itype, first * this.ibpe, k);
        else gl.drawElements(this.mode, n, this.itype, first * this.ibpe);
      } else if (k) gl.drawArraysInstanced(this.mode, first, n, k);
      else gl.drawArrays(this.mode, first, n);
      X.stats.calls++;
      X.stats.tris += (this.mode === gl.TRIANGLE_STRIP ? n - 2 : n / 3) * (k || 1);
    }
    dispose() {
      const gl = X.gl;
      if (!gl || this.dead) return;
      this.dead = true;
      gl.deleteVertexArray(this.vao);
      const own = this.o.share ? Object.keys(this.o.instances || {}) : Object.keys(this.bufs);
      for (const b of new Set(own.map(n => this.bufs[n]))) gl.deleteBuffer(b);
      if (this.ib && !this.o.share) gl.deleteBuffer(this.ib);
      const i = meshes.indexOf(this);
      if (i >= 0) meshes.splice(i, 1);
      curVao = null;
    }
  }
  X.mesh = o => {
    const m = new Mesh(o);
    meshes.push(m);
    return m;
  };

  // ---- テクスチャ ----
  const FMT = gl => ({
    rgba8: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    rgba4: [gl.RGBA4, gl.RGBA, gl.UNSIGNED_SHORT_4_4_4_4],
    rgb565: [gl.RGB565, gl.RGB, gl.UNSIGNED_SHORT_5_6_5],
    srgb8: [gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE],
    rg8: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE],
    r8: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
    rgb10a2: [gl.RGB10_A2, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV],
    rgba16f: [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT],
    rgba16f_f: [gl.RGBA16F, gl.RGBA, gl.FLOAT],
    r32f: [gl.R32F, gl.RED, gl.FLOAT],
    r11g11b10f: [gl.R11F_G11F_B10F, gl.RGB, gl.UNSIGNED_INT_10F_11F_11F_REV],
    d24: [gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT],
    d16: [gl.DEPTH_COMPONENT16, gl.DEPTH_COMPONENT, gl.UNSIGNED_SHORT],
  });
  const BPP = { rgba8: 4, rgba4: 2, rgb565: 2, srgb8: 4, rg8: 2, r8: 1, rgb10a2: 4, rgba16f: 8, rgba16f_f: 8, r32f: 4, r11g11b10f: 4, d24: 4, d16: 2 };
  // source: null(空) | TypedArray | canvas/image | {data} 。 opts {w,h,d,format,filter,wrap,mips,aniso,target:'2d'|'3d'|'array',compare}
  X.texture = (source, opts = {}) => {
    const gl = X.gl,
      f = FMT(gl)[opts.format || 'rgba8'];
    const target = opts.target === '3d' ? gl.TEXTURE_3D : opts.target === 'array' ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
    const t = {
      h: gl.createTexture(),
      target,
      w: opts.w || (source && source.width),
      hgt: opts.h || (source && source.height),
      d: opts.d || 1,
      opts,
    };
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(target, t.h);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const levels = opts.mips ? Math.floor(Math.log2(Math.max(t.w, t.hgt))) + 1 : 1;
    if (target === gl.TEXTURE_2D) {
      if (source && source.getContext) gl.texImage2D(target, 0, f[0], f[1], f[2], source);
      else if (source) {
        gl.texStorage2D(target, levels, f[0], t.w, t.hgt);
        gl.texSubImage2D(target, 0, 0, 0, t.w, t.hgt, f[1], f[2], source);
      } else gl.texStorage2D(target, levels, f[0], t.w, t.hgt);
    } else gl.texStorage3D(target, levels, f[0], t.w, t.hgt, t.d);
    const lin = opts.filter !== 'nearest';
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, opts.mips ? gl.LINEAR_MIPMAP_LINEAR : lin ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, lin ? gl.LINEAR : gl.NEAREST);
    const wr = opts.wrap === 'repeat' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wr);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, opts.wrapT === 'clamp' ? gl.CLAMP_TO_EDGE : wr);
    if (target === gl.TEXTURE_3D) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wr);
    if (opts.aniso && X.caps.anisoExt)
      gl.texParameterf(target, X.caps.anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(opts.aniso, X.caps.aniso));
    if (opts.compare) {
      gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
      gl.texParameteri(target, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    }
    if (opts.mips && source) gl.generateMipmap(target);
    t.mip = () => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(target, t.h);
      gl.generateMipmap(target);
    };
    t.bytes = t.w * t.hgt * t.d * BPP[opts.format || 'rgba8'] * (opts.mips ? 4 / 3 : 1);
    X.memory.add(t.bytes);
    t.dispose = () => {
      if (t.dead) return;
      t.dead = true;
      if (t.gen === X.gen) X.memory.add(-t.bytes);
      gl.deleteTexture(t.h);
    };
    t.gen = X.gen;
    return t;
  };

  // ---- 描画ターゲット ----
  const fine = new Set(); // 作れると分かった形
  // opts {format, depth:false|'rb'|'tex', samples, filter, compare(影用)}
  X.target = (w, h, opts = {}) => {
    const gl = X.gl,
      f = FMT(gl),
      dt = opts.depth === 'tex16' ? 'd16' : 'd24';
    const T = { w, h, fb: gl.createFramebuffer(), tex: null, depthTex: null, rbs: [], gen: X.gen, bytes: 0 };
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    const fmt = opts.format === undefined ? 'rgba8' : opts.format;
    if (opts.samples > 1) {
      // 形ごとに使える標本の数が違う端末がある
      const can = X.caps.can[fmt];
      const samples = Math.min(opts.samples, can && can.length ? can[0] : 0);
      const c = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, c);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f[fmt][0], w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
      T.rbs.push(c);
      const d = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, d);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
      T.rbs.push(d);
      T.bytes = w * h * samples * (BPP[fmt] + 4);
      X.memory.add(T.bytes);
    } else {
      if (fmt) {
        T.tex = X.texture(null, { w, h, format: fmt, filter: opts.filter });
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.tex.h, 0);
      }
      if (opts.depth === 'tex' || opts.depth === 'tex16') {
        T.depthTex = X.texture(null, { w, h, format: dt, filter: opts.compare ? 'linear' : 'nearest', compare: opts.compare });
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, T.depthTex.h, 0);
      } else if (opts.depth) {
        const d = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, d);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
        T.rbs.push(d);
      }
      if (!fmt) {
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
      }
    }
    // 作れるかを GPU に尋ねるのは、形ごとに初めの1回だけ(遊んでいる間に解像度の段が変わっても止まらない)
    const kind = [fmt, opts.depth, opts.samples, X.gen].join();
    T.status = fine.has(kind) ? gl.FRAMEBUFFER_COMPLETE : gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    T.ok = T.status === gl.FRAMEBUFFER_COMPLETE;
    if (T.ok) fine.add(kind);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    T.bind = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
      gl.viewport(0, 0, w, h);
    };
    T.dispose = () => {
      if (T.dead) return;
      T.dead = true;
      if (T.gen === X.gen) X.memory.add(-T.bytes);
      gl.deleteFramebuffer(T.fb);
      if (T.tex) T.tex.dispose();
      if (T.depthTex) T.depthTex.dispose();
      T.rbs.forEach(r => gl.deleteRenderbuffer(r));
    };
    return T;
  };

  // 全画面三角形
  let fsTri = null;
  X.fsVS =
    'out vec2 vUV; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); vUV=p*.5+.5; gl_Position=vec4(p,0.,1.); }';
  X.fsVSFar =
    'out vec2 vUV; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); vUV=p*.5+.5; gl_Position=vec4(p,1.,1.); }';
  X.drawFS = () => {
    if (X.skip) return;
    const gl = X.gl;
    if (!fsTri) fsTri = gl.createVertexArray();
    gl.bindVertexArray(fsTri);
    curVao = null;
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    X.stats.calls++;
    X.stats.tris++;
  };

  // 頂点の要らない板(番号だけで形を決めるシェーダ用)
  X.drawStrip = n => {
    if (X.skip) return;
    const gl = X.gl;
    if (!fsTri) fsTri = gl.createVertexArray();
    gl.bindVertexArray(fsTri);
    curVao = null;
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, n);
    X.stats.calls++;
    X.stats.tris += n - 2;
  };

  // ---- フレームUBO ----
  const FIELDS = [
    ['mat4', 'uView'],
    ['mat4', 'uProj'],
    ['mat4', 'uViewProj'],
    ['mat4', 'uInvViewProj'],
    ['mat4', 'uShadowVP'],
    ['vec4', 'uCam'], // xyz カメラ位置, w 時刻(秒)
    ['vec4', 'uKeyDir'], // xyz 主光源(太陽 or 月)への向き, w 1=昼 0=夜
    ['vec4', 'uKeyCol'], // rgb 主光源の色×強さ, w 影の濃さ
    ['vec4', 'uAmbUp'], // w 置いた灯りのともり具合0..1
    ['vec4', 'uAmbMid'], // w 積もった雪0..1
    ['vec4', 'uAmbDn'], // 環境光(上・横・下)
    ['vec4', 'uZenith'],
    ['vec4', 'uSkyMid'],
    ['vec4', 'uHorizon'],
    ['vec4', 'uGlow'], // 空の色。uGlow は太陽まわり
    ['vec4', 'uSunDir'], // xyz 見えている太陽の向き, w 見える度合い
    ['vec4', 'uMoonDir'], // xyz 月の向き, w 月齢0..1
    ['vec4', 'uFog'], // x 距離の濃さ, y 高さの減衰, z 基準高さ, w 上限
    ['vec4', 'uFogTint'], // rgb 霧の色かけ, w 低い霧の濃さ
    ['vec4', 'uWind'], // xy 風向(XZ), z 強さ, w 風の位相
    ['vec4', 'uShadowP'], // x テクセルuv, y テクセルm, z 薄れ始めm, w 消えるm
    ['vec4', 'uShadowC'], // xyz 影の中心
    ['vec4', 'uRes'], // 幅,高さ,1/幅,1/高さ(描画解像度)
    ['vec4', 'uHero'], // xyz 主人公の足元, w 透けの半径(NDC高さ比)
    ['vec4', 'uFoe'], // xyz 戦っている相手(主か、狙っている敵)の体の中ほど, w 手前の物を退ける半径(0=なし)
    ['vec4', 'uCut'], // x カメラの前の岩壁を沈める度合い, y 主人公のそばの半幅(m), z 手前への広がり, w 1=主の登場・最期の場面
    ['vec4', 'uMisc'], // x 夜0..1, y 濡れ, z 露出, w 雲影の濃さ
    ['vec4', 'uMap'], // 近景マップ: 原点x,z と 1/幅,1/奥行
    ['vec4', 'uGrassA'],
    ['vec4', 'uGrassB'],
    ['vec4', 'uGrassC'],
    ['vec4', 'uSoil'],
    ['vec4', 'uRock'], // ゾーンの地面色
    ['vec4[8]', 'uPush'], // 草を倒すもの xyz,半径
    ['vec4[4]', 'uLampP'], // 灯り xyz,半径
    ['vec4[4]', 'uLampC'], // 灯り rgb
  ];
  let off = 0,
    decl = 'layout(std140) uniform Frame {\n';
  const OFF = {};
  for (const [t, n] of FIELDS) {
    const m = /^(\w+)(?:\[(\d+)\])?$/.exec(t),
      k = +(m[2] || 1),
      sz = m[1] === 'mat4' ? 16 : 4;
    OFF[n] = off;
    off += sz * k;
    // 行列は列4本の vec4 として渡す。uView[0][1] のような読み方は行列と同じで、掛け算は noMat() が書き換える
    decl += `  highp vec4 ${n}${m[2] || sz > 4 ? `[${m[2] || 4}]` : ''};\n`;
  }
  X.chunks.frame =
    decl +
    '};\n#define uTime uCam.w\n#define uCamPos uCam.xyz\n' +
    'vec4 mulM(vec4 a, vec4 b, vec4 c, vec4 d, vec4 v){ return a*v.x+b*v.y+c*v.z+d*v.w; }\n#define M4(m,v) mulM(m[0],m[1],m[2],m[3],v)\n';
  const FD = new Float32Array(off);
  let ubo = null;
  X.frame = {
    data: FD,
    off: OFF,
    set(n, v, i = 0) {
      FD.set(v, OFF[n] + i * 4);
    },
    set4(n, a, b, c, d, i = 0) {
      const o = OFF[n] + i * 4;
      FD[o] = a;
      FD[o + 1] = b;
      FD[o + 2] = c;
      FD[o + 3] = d;
    },
    view(n, len = 4) {
      return FD.subarray(OFF[n], OFF[n] + len);
    },
    upload() {
      const gl = X.gl;
      gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, FD);
    },
  };

  // ---- レイヤー ----
  // {name, order, init(), prime(), enter(zone), prebuild(zone), build(zone), pending(), update(dt), shadow(pass), draw(pass), transparent(pass),
  //  overlay(ctx, project), claims(e), needsColor, idle()}
  // enter はゾーンに入った瞬間(取り寄せを頼む所)、pending が true の間は幕を上げない(1.3秒まで)、idle は題字の裏で毎フレーム。
  // init はコンテキスト復帰時にも呼ばれる(GPU資源をそこで作り直す)。どの関数も省略可。
  // init では X.program() で登録するだけにし、シェーダを使う焼き物は prime(init が全部済んだあと1回。function* で「yield シェーダ」と待てる)でする。
  // prebuild / build は function* にもできる。yield した所で1コマ休めるので、重い仕込みは小分けにする。
  // 例外を出したレイヤーは、そのレイヤーだけが止まる(L.off = true)。次のゾーンで3回まで試し直す。
  X.layers = [];
  X.layer = L => {
    const i = X.layers.findIndex(q => q.name === L.name);
    if (i >= 0) X.layers.splice(i, 1);
    X.layers.push(L);
    X.layers.sort((a, b) => (a.order || 0) - (b.order || 0));
    if (X.ok && X.initLayer) X.initLayer(L); // 起動後に足された場合
    return L;
  };

  // 状態キャッシュを捨てる(外でGLを直接触ったあとに呼ぶ)
  X.resetState = () => {
    X.skip = false;
    curProg = null;
    curVao = null;
  };

  // 共通GPU資源(コンテキスト復帰でも同じ道を通る)
  X.gen = 0; // GPU資源の世代。コンテキストが失われるたびに進む
  X.createShared = () => {
    const gl = X.gl;
    X.gen++;
    X.memory.reset();
    curProg = curVao = null;
    fsTri = null;
    meshes.length = 0;
    X.caps.floatRT = !!gl.getExtension('EXT_color_buffer_float');
    X.caps.half = X.caps.floatRT || !!gl.getExtension('EXT_color_buffer_half_float');
    X.caps.anisoExt = gl.getExtension('EXT_texture_filter_anisotropic');
    X.caps.aniso = X.caps.anisoExt ? gl.getParameter(X.caps.anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 0;
    X.caps.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
    // 小さな画面(電話)か。点が細かいので、輪郭のならしは2倍、細部の絵は小さめで見分けがつかない。メモリと熱が半分で済む
    X.phone = Math.min(window.innerWidth, window.innerHeight) < 500;
    // 形ごとに使える標本の数。遊んでいる間に尋ねると止まるので、ここで全部聞いておく
    X.caps.can = {};
    for (const k of ['rgba8', 'r11g11b10f', 'rgba16f']) X.caps.can[k] = gl.getInternalformatParameter(gl.RENDERBUFFER, FMT(gl)[k][0], gl.SAMPLES);
    X.caps.parallel = gl.getExtension('KHR_parallel_shader_compile');
    gl.getExtension('OES_texture_float_linear');
    ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, FD.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, ubo);
    asked.length = spare.length = 0;
    for (const p of programs) {
      p.h = p.bad = null;
      p.ready = false;
    }
    // 使う描画先の形を、小さな物で先に確かめておく。遊んでいる間に初めて尋ねると、そこで 0.2 秒ほど止まる
    const kinds = [{ format: 'rgba8' }, { format: null, depth: 'tex' }, { format: null, depth: 'tex16', compare: true }];
    for (const format of X.caps.floatRT ? ['r11g11b10f', 'rgba16f'] : X.caps.half ? ['rgba16f'] : ['rgba8']) {
      kinds.push({ format }, { format, depth: 'tex' }, { format, depth: true });
      for (const samples of X.phone ? [2] : [2, 4]) if (samples <= X.caps.samples) kinds.push({ format, samples });
    }
    for (const k of kinds) X.target(4, 4, k).dispose();
  };
})();
