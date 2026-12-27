'use strict';
// ASTRAVEIL フル3D: 土地の目印。biomes.js の set に書かれた組みを、手続きで1つの網に組み立てる。
//   遠い目印(far): 大環・街・水道橋・滝・海食柱・天文台など。影は落とさず、当たり判定もない
//   場内の目印(near): 遺構の広間・祭壇・音の柱・鏡など。影を落とし、カメラと主人公の間では網点で溶ける
// どちらも「まとまり」ごとに見えるかどうかを調べ、見えるものだけを描く。
// 出口の光の帳もここで置く(門そのものは gates.js)。
(() => {
  const X = G.gfx;
  const W = X.world;
  const N = X.noise;
  const PI = Math.PI;
  const T = 1.6;
  // 材質の番号(aCol.a に入れる)
  const M = {
    stone: 0,
    steel: 1,
    glow: 2,
    rock: 3,
    bone: 4,
    crystal: 5,
    fall: 6,
    window: 7,
    cloth: 8,
    mirror: 9,
    tablet: 10,
    gold: 11,
    plain: 12,
  };

  // ---- 組み立ての道具 ----
  // 書き込み先は2つ。b.near = 1 の間は「場内の網」、0 の間は「遠くの網」へ入る
  const store = () => ({ p: [], n: [], u: [], c: [], ix: [], groups: [], g: null });
  class Kit {
    constructor() {
      this.F = store();
      this.R = store();
      this.o = this.F;
      this.m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
      this.col = [0.5, 0.5, 0.5];
      this.k = 0;
      this.ph = 0; // 0より大きいとゆっくり浮き沈みする
    }
    set near(v) {
      this.endGroup();
      this.o = v ? this.R : this.F;
    }
    group() {
      this.endGroup();
      this.o.g = { start: this.o.ix.length, lo: [1e9, 1e9, 1e9], hi: [-1e9, -1e9, -1e9] };
      return this;
    }
    endGroup() {
      const o = this.o;
      const g = o.g;
      o.g = null;
      if (!g || o.ix.length === g.start) return;
      g.count = o.ix.length - g.start;
      g.x = (g.lo[0] + g.hi[0]) / 2;
      g.y = (g.lo[1] + g.hi[1]) / 2;
      g.z = (g.lo[2] + g.hi[2]) / 2;
      g.r = Math.hypot(g.hi[0] - g.lo[0], g.hi[1] - g.lo[1], g.hi[2] - g.lo[2]) / 2 + 0.6;
      o.groups.push(g);
    }
    // 置き場所。yaw→pitch→roll の順
    at(x, y, z, yaw = 0, pitch = 0, roll = 0, sc = 1) {
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const cx = Math.cos(pitch);
      const sx = Math.sin(pitch);
      const cz = Math.cos(roll);
      const sz = Math.sin(roll);
      this.m = [
        (cy * cz + sy * sx * sz) * sc,
        (-cy * sz + sy * sx * cz) * sc,
        sy * cx * sc,
        x,
        cx * sz * sc,
        cx * cz * sc,
        -sx * sc,
        y,
        (-sy * cz + cy * sx * sz) * sc,
        (sy * sz + cy * sx * cz) * sc,
        cy * cx * sc,
        z,
      ];
      return this;
    }
    mat(k, hex, l = 1) {
      this.k = k;
      this.col = X.lin(hex, l);
      return this;
    }
    v(p, n, u, v, ao = 1) {
      const m = this.m;
      const x = m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3];
      const y = m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7];
      const z = m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11];
      const a = m[0] * n[0] + m[1] * n[1] + m[2] * n[2];
      const b = m[4] * n[0] + m[5] * n[1] + m[6] * n[2];
      const c = m[8] * n[0] + m[9] * n[1] + m[10] * n[2];
      const l = 127 / (Math.hypot(a, b, c) || 1);
      this.o.p.push(x, y, z);
      this.o.n.push(a * l, b * l, c * l, ao * 127);
      this.o.u.push(u, v, this.ph);
      this.o.c.push(
        Math.min(255, Math.sqrt(this.col[0]) * 255),
        Math.min(255, Math.sqrt(this.col[1]) * 255),
        Math.min(255, Math.sqrt(this.col[2]) * 255),
        this.k * 16
      );
      const g = this.o.g;
      const q = [x, y, z];
      for (let i = 0; i < 3; i++) {
        if (q[i] < g.lo[i]) g.lo[i] = q[i];
        if (q[i] > g.hi[i]) g.hi[i] = q[i];
      }
      return this.o.p.length / 3 - 1;
    }
    quad(a, b, c, d, uv, ao = 1) {
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const L = Math.hypot(...e);
      const H = Math.hypot(...f);
      const t = uv || [
        [0, 0],
        [L, 0],
        [L, H],
        [0, H],
      ];
      const i = [a, b, c, d].map((p, k) => this.v(p, n, t[k][0], t[k][1], Array.isArray(ao) ? ao[k] : ao));
      this.o.ix.push(i[0], i[1], i[2], i[0], i[2], i[3]);
      return this;
    }
    // 箱。tp: 上面の縮み ch: 上辺の面取り
    box(x, y, z, hx, hy, hz, tp = 1, bottom = false) {
      const t = tp;
      const A = [x - hx, y - hy, z + hz];
      const B = [x + hx, y - hy, z + hz];
      const C = [x + hx, y - hy, z - hz];
      const D = [x - hx, y - hy, z - hz];
      const E = [x - hx * t, y + hy, z + hz * t];
      const F = [x + hx * t, y + hy, z + hz * t];
      const Gg = [x + hx * t, y + hy, z - hz * t];
      const H = [x - hx * t, y + hy, z - hz * t];
      this.quad(A, B, F, E);
      this.quad(B, C, Gg, F);
      this.quad(C, D, H, Gg);
      this.quad(D, A, E, H);
      this.quad(E, F, Gg, H);
      if (bottom) this.quad(D, C, B, A);
      return this;
    }
    // なめらかな面。f(u,v)→位置。法線は差分で求める
    grid(f, nu, nv, o = {}) {
      const P = [];
      for (let j = 0; j <= nv; j++) {
        P.push([]);
        for (let i = 0; i <= nu; i++) P[j].push(f(i / nu, j / nv));
      }
      const id = [];
      const s = o.uv || [1, 1];
      for (let j = 0; j <= nv; j++) {
        id.push([]);
        for (let i = 0; i <= nu; i++) {
          const i0 = i ? i - 1 : o.closed ? nu - 1 : 0;
          const i1 = i < nu ? i + 1 : o.closed ? 1 : nu;
          const a = P[j][i0];
          const b = P[j][i1];
          const c = P[Math.max(0, j - 1)][i];
          const d = P[Math.min(nv, j + 1)][i];
          const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
          const g = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
          let n = [g[1] * e[2] - g[2] * e[1], g[2] * e[0] - g[0] * e[2], g[0] * e[1] - g[1] * e[0]];
          const l = Math.hypot(...n);
          if (l < 1e-9) n = [0, 1, 0];
          else if (o.flip) n = n.map(q => -q);
          id[j].push(this.v(P[j][i], n, (i / nu) * s[0], (j / nv) * s[1], o.ao ? o.ao(i / nu, j / nv) : 1));
        }
      }
      for (let j = 0; j < nv; j++)
        for (let i = 0; i < nu; i++)
          this.o.ix.push(id[j][i], id[j][i + 1], id[j + 1][i], id[j + 1][i], id[j][i + 1], id[j + 1][i + 1]);
      return this;
    }
    lathe(prof, seg, o = {}) {
      const n = prof.length - 1;
      const w = o.wob;
      return this.grid(
        (u, v) => {
          const j = Math.round(v * n);
          const a = u * PI * 2;
          const r = prof[j][0] * (w ? w(a, prof[j][1], j) : 1);
          return [Math.cos(a) * r, prof[j][1], Math.sin(a) * r];
        },
        seg,
        n,
        { closed: true, ...o }
      );
    }
    tube(pts, rad, seg, o = {}) {
      const n = pts.length - 1;
      const fr = pts.map((p, i) => {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(n, i + 1)];
        const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const l = Math.hypot(...t) || 1;
        const q = t.map(e => e / l);
        const up = o.up || (Math.abs(q[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]);
        let x = [up[1] * q[2] - up[2] * q[1], up[2] * q[0] - up[0] * q[2], up[0] * q[1] - up[1] * q[0]];
        const lx = Math.hypot(...x) || 1;
        x = x.map(e => e / lx);
        return [x, [q[1] * x[2] - q[2] * x[1], q[2] * x[0] - q[0] * x[2], q[0] * x[1] - q[1] * x[0]]];
      });
      return this.grid(
        (u, v) => {
          const i = Math.round(v * n);
          const a = u * PI * 2;
          const r = (Array.isArray(rad) ? rad[i] : rad) * (o.wob ? o.wob(a, i) : 1);
          const c = Math.cos(a) * r * (o.sx || 1);
          const s = Math.sin(a) * r;
          return [0, 1, 2].map(k => pts[i][k] + fr[i][0][k] * c + fr[i][1][k] * s);
        },
        seg,
        n,
        { closed: true, uv: [o.us || 1, o.vs || n], ...o }
      );
    }
    // 四角い断面の弧(局所XY平面)。R:半径 w:幅(半径方向) d:厚み
    arc(R, w, d, a0, a1, n, o = {}) {
      const q = (a, r, z) => [Math.cos(a) * r, Math.sin(a) * r, z];
      const u = (o.us || 1) * R;
      for (let i = 0; i < n; i++) {
        const a = a0 + ((a1 - a0) * i) / n;
        const b = a0 + ((a1 - a0) * (i + 1)) / n;
        const r0 = R - w / 2;
        const r1 = R + w / 2;
        const z = d / 2;
        const t = (h, k) =>
          [
            [a * u, 0],
            [b * u, 0],
            [b * u, h],
            [a * u, h],
          ].map(e => (k ? [e[0], h - e[1]] : e));
        this.quad(q(a, r0, z), q(b, r0, z), q(b, r1, z), q(a, r1, z), t(w));
        this.quad(q(a, r1, -z), q(b, r1, -z), q(b, r0, -z), q(a, r0, -z), t(w, 1));
        this.quad(q(a, r1, z), q(b, r1, z), q(b, r1, -z), q(a, r1, -z), t(d));
        this.quad(q(a, r0, -z), q(b, r0, -z), q(b, r0, z), q(a, r0, z), t(d, 1), 0.7);
        if (i === 0) this.quad(q(a, r0, -z), q(a, r0, z), q(a, r1, z), q(a, r1, -z));
        if (i === n - 1) this.quad(q(b, r0, z), q(b, r0, -z), q(b, r1, -z), q(b, r1, z));
      }
      return this;
    }
    // 自然の岩の塔。h:高さ r:太さ cap:頂の平らさ
    spire(h, r, seed, o = {}) {
      const nv = o.nv || 11;
      return this.grid(
        (u, v) => {
          const a = u * PI * 2;
          const y = v * h - (o.root || 0);
          const t = N.perlin(Math.cos(a) * 1.3 + seed, Math.sin(a) * 1.3 + v * 1.4);
          const f = N.perlin(Math.cos(a) * 3.7 + seed * 2, Math.sin(a) * 3.7 + v * 5);
          const st = 1 + 0.1 * Math.sin(v * h * 0.55 + seed);
          const cap = v > 0.999 ? 0.0 : 1;
          const sh = Math.pow(1 - v * (1 - (o.top === undefined ? 0.2 : o.top)), o.pow || 1.1);
          const q = r * (sh * (1 + 0.42 * t + 0.18 * f) * st + (o.foot || 0.5) * Math.exp(-v * 9)) * cap;
          return [
            Math.cos(a) * q + (o.lean || 0) * v * v * h,
            y - (cap ? 0 : h * 0.012),
            Math.sin(a) * q + (o.leanz || 0) * v * v * h,
          ];
        },
        o.seg || 14,
        nv,
        { closed: true, uv: [6, h / 4] }
      );
    }
    // 六角の結晶
    // 地層の崖: 固い層が庇になって張り出し、柔らかい層がへこむ。縦の割れ目で角ばる
    cliff(h, r, seed, o = {}) {
      const rnd = N.rng(Math.round(seed * 977) >>> 0);
      const ring = []; // [高さ, 太さ]
      const K = o.layers || 6;
      let y = -(o.root || 0);
      const H = h - y;
      for (let k = 0; k < K; k++) {
        const dh = (H / K) * (0.45 + 1.1 * rnd()) * (k === K - 1 ? 0.6 : 1);
        const t = k / (K - 1);
        const base = (1 + (o.foot || 0.35) * (1 - t) ** 3) * (1 - (1 - (o.top || 0.6)) * t);
        const out = 0.05 + 0.13 * rnd();
        ring.push([y, base, -out * 0.8, k], [y + dh * 0.6, base, -out * 0.3, k], [y + dh * 0.72, base, out, k], [y + dh * 0.97, base, out * 0.7, k]);
        y += dh;
      }
      ring.push([y, ring[ring.length - 1][1] * 0.82, 0, K], [y + r * 0.05, 0.001, 0, K]);
      const n = ring.length - 1;
      return this.grid(
        (u, v) => {
          const a = u * PI * 2;
          const [y0, q0, eave, k] = ring[Math.round(v * n)];
          const c = Math.cos(a);
          const d = Math.sin(a);
          // 庇はぐるりと一周せず、所々で崩れ落ちている。層の境も水平ではない
          const q = q0 * (1 + eave * Math.min(1.5, Math.max(0, 0.55 + 2.2 * N.perlin(c * 1.7 + k * 3.3, d * 1.7 + seed))));
          const yy = y0 + r * 0.16 * N.perlin(c * 1.1 + seed + k * 0.7, d * 1.1);
          const big = N.perlin(c * 1.2 + seed, d * 1.2 + y0 / r / 3);
          const cut = Math.abs(N.perlin(c * 3.1 + seed * 2, d * 3.1 + y0 / r / 6)); // 縦の割れ目
          const w = r * q * (1 + 0.34 * big - 0.42 * Math.max(0, 0.2 - cut) * 3.4);
          return [c * w + (o.lean || 0) * yy, yy + 0.05 * r * N.perlin(c * 2 + 9, d * 2 + seed), d * w * (o.flat || 1)];
        },
        o.seg || 16,
        n,
        { closed: true, uv: [6, h / 4] }
      );
    }
    prism(h, r, o = {}) {
      const s = o.n || 6;
      const q = (i, y, k) => [Math.cos((i / s) * PI * 2) * r * k, y, Math.sin((i / s) * PI * 2) * r * k];
      const tip = [r * 0.25, h, r * 0.1];
      for (let i = 0; i < s; i++) {
        const sh = 0.72 + 0.12 * Math.sin(i * 2.4 + h);
        const s2 = 0.72 + 0.12 * Math.sin(((i + 1) % s) * 2.4 + h);
        this.quad(q(i + 1, -h * 0.08, 0.8), q(i, -h * 0.08, 0.8), q(i, h * sh, 1), q(i + 1, h * s2, 1), [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]);
        this.quad(q(i + 1, h * s2, 1), q(i, h * sh, 1), tip, tip, [
          [0, 1],
          [1, 1],
          [1, 1.4],
          [0, 1.4],
        ]);
      }
      return this;
    }
    data(o) {
      return {
        attributes: {
          aPos: { data: new Float32Array(o.p), size: 3 },
          aNrm: { data: new Int8Array(o.n), size: 4, norm: true },
          aUV: { data: new Float32Array(o.u), size: 3 },
          aCol: { data: new Uint8Array(o.c), size: 4, norm: true },
        },
        index: o.p.length / 3 > 65535 ? new Uint32Array(o.ix) : new Uint16Array(o.ix),
      };
    }
  }

  const VS = `
#include <frame>
in vec3 aPos; in vec4 aNrm; in vec3 aUV; in vec4 aCol; out vec3 vP; out vec4 vN; out vec3 vT; out vec4 vC;
void main(){ vP=aPos; if(aUV.z>0.) vP.y+=sin(uTime*.45+aUV.z*6.2831853)*min(aUV.z*floor(aUV.z)*.5+.35,3.); vN=aNrm; vT=aUV; vC=vec4(aCol.rgb*aCol.rgb,aCol.a*255./16.);
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(vP,1.);
#else
  gl_Position=uViewProj*vec4(vP,1.);
#endif
}`;
  const FS = `
#include <frame>
#include <lighting>
#include <ground>
#include <skymap>
#include <dissolve>
#include <output>
uniform highp sampler2DArray uDetail;
in vec3 vP; in vec4 vN; in vec3 vT; in vec4 vC;
uniform float uNear, uGone; // 1=歩いて行ける所 0=遠景(模様を大きく、影は雲だけ)
void main(){
  if(uGone>0.&&ign(gl_FragCoord.xy)<uGone) discard;
  // 遠景の物(鯨の骨・石の刃)のそばへも、土地の端ではカメラが届くので、near でなくても溶かす
  bool near=uNear>.5; dissolve(vP); float sc=near?1.:.28;
  int k=int(vC.a+.5); vec3 N=normalize(vN.xyz), V=normalize(uCamPos-vP); if(dot(N,V)<0.) N=-N; vec3 an=abs(N); float D=distance(uCamPos,vP);
  vec2 q=an.y>.6?vP.xz:an.x>an.z?vP.zy:vP.xy; vec3 qs=q.xyy;
  float a=texture(uNoise,q*sc/17.).r, b=texture(uNoise,q*sc/4.7).g, st=texture(uNoise,vec2(q.x*sc/5.,q.y*sc/42.)).g;
  vec3 c=vC.rgb, em=vec3(0.); float gl=.05, me=0., mo=0., tr=0., night=uMisc.x+.5*(1.-uKeyDir.w)*(1.-uMisc.x);
  vec4 d=texture(uDetail,vec3(q*sc*.33,2.));
  if(k==0){ // 積んだ石
    vec2 r=q*(near?1.:.55)*vec2(1.5,2.2); float rp=clamp((fwidth(r.x)+fwidth(r.y))*1.1-.15,0.,1.); r.x+=mod(floor(r.y),2.)*.5; vec2 f=fract(r); float e=mix(smoothstep(0.,.09,min(f.x,1.-f.x))*smoothstep(0.,.13,min(f.y,1.-f.y)),.8,rp), h=mix(hash12(floor(r)),.5,rp);
    c*=(.74+.36*h)*mix(.58,1.,e)*(.68+.36*d.b+.26*b); c*=mix(vec3(.74,.77,.80),vec3(1.),smoothstep(.36,.60,st)); mo=smoothstep(.48,.80,N.y*.7+(a-.5)*1.3+(b-.5)*.6+(1.-e)*.12);
    if(near) N=normalize(N+vec3(d.xy*2.-1.,0.).xzy*.25);
  } else if(k==1||k==11){ // 星鋼 / 金: 継ぎ目のある板
    vec2 f=abs(fract(vT.xy*sc*.8)-.5); float px=fwidth(vT.x*sc*.8)+fwidth(vT.y*sc*.8), seam=smoothstep(.47-px,.495,max(f.x,f.y))*(1.-min(px*2.,1.)), h=hash12(floor(vT.xy*sc*.8)+7.);
    c*=(.76+.38*h)*(1.-.6*seam)*(.80+.4*b); float ru=smoothstep(.58,.82,st*.6+a*.5)*(k==1?.42:.12); c=mix(c,vec3(.24,.19,.15)*(.7+.6*b),ru*.55); gl=mix(.52,.2,ru); me=.6*(1.-ru);
    if(!near) me*=.35;
    mo=k==1?smoothstep(.62,.86,N.y*.7+(a-.5)*1.4+(b-.5)*.5):0.;
    if(near&&k==1){ // 近くで見る壁: 板の縁の面取り、格子のはまった板、雨だれ、床ぎわの苔
      float e=.5-max(f.x,f.y), fk=1.-smoothstep(.02,.07,px), grl=step(.80,h)*smoothstep(.10,.13,e), bars=abs(fract(vT.y*sc*.8*9.)-.5);
      float hb=(smoothstep(.0,.05,e)*.05-grl*.05+grl*smoothstep(.2,.3,bars)*.03)*fk; vec3 sx=dFdx(vP), sy=dFdy(vP), r1=cross(sy,N), r2=cross(N,sx); float dt=dot(sx,r1);
      N=normalize(abs(dt)*N-sign(dt)*(dFdx(hb)*r1+dFdy(hb)*r2)+vec3(1e-6)); c*=1.-grl*(.45-.25*smoothstep(.2,.3,bars)*fk);
      float drip=smoothstep(.50,.74,texture(uNoise,vec2(q.x*.42,q.y*.022)).g)*(1.-an.y); c*=mix(vec3(1.),vec3(.62,.60,.56),drip*.8); gl*=1.-.4*drip;
      float low=(1.-smoothstep(.1,2.3,vP.y+(a-.5)*2.4))*(1.-an.y); low*=smoothstep(.30,.62,b*.7+a*.45); c=mix(c,vec3(.085,.115,.06)*(.45+1.*d.b),low*.7); gl*=1.-low*.8; me*=1.-low;
    }
  } else if(k==2){ float pu=.55+.45*sin(uTime*.8+vT.x*sc*.12); em=c*(.42+2.6*night)*pu; c*=.25; }
  else if(k==3){ // 自然の岩
    float ly=texture(uNoise,vec2(vP.y*sc*.055+b*.03,vP.x*.002)).g; c*=(.62+.6*ly)*(.58+.56*d.b)*(.8+.4*a); N=normalize(N+vec3(d.x*2.-1.,(d.y*2.-1.)*.4,d.x-d.y)*.55); mo=smoothstep(.42,.76,N.y*.85+(a-.5)*1.1+(b-.5)*.5); }
  else if(k==4){ float cr=smoothstep(.46,.60,st); c*=mix(.62,1.,cr)*(.72+.4*d.b)*(.85+.3*b); mo=smoothstep(.55,.85,N.y*.75+(a-.5)*1.2+(b-.5)*.5)*.8; tr=.15; }
  else if(k==5){ // 結晶
    // 面の向きで明るさが変わり、奥に割れ目の面が透け、空が映る
    vec3 fN=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(fN,V)<0.) fN=-fN; N=normalize(mix(N,fN,.85));
    float nv=max(dot(N,V),0.), fr=pow(1.-nv,3.); vec3 I=refract(-V,N,.68);
    float f1=abs(fract(dot(I,vec3(.83,.31,.46))*2.3+vP.y*sc*.030)-.5)*2., f2=abs(fract(dot(I,vec3(-.42,.52,.74))*3.1-vP.y*sc*.021+.3)-.5)*2.; float deep=f1*f1*.7+f2*f2*f2*.6, fa=texture(uNoise,vP.xz*sc*.02+vP.y*sc*.013).b;
    vec3 R=reflect(-V,N); vec3 sk=skyBase(normalize(vec3(R.x,abs(R.y)+.05,R.z))); vec3 c0=c; c=c0*c0*(.25+.9*deep)*(.6+.7*fa);
    em=c0*(.10+.42*deep*deep)*(.45+2.6*night)+sk*(.10+.80*fr)+c0*.45*exp(-max(vT.y,0.)*2.5)*night; gl=.9; tr=.5; }
  else if(k==6){ // 落ちる水
    vec2 u=vec2(vT.x,vT.y); float w=texture(uNoise,vec2(u.x*.9,u.y*.034+uTime*.055)).r*.6+texture(uNoise,vec2(u.x*2.1+.3,u.y*.060+uTime*.12)).g*.5; float al=smoothstep(.30,.66,w+.20-.62*pow(abs(u.x-.5)*2.,2.)); if(al<ign(gl_FragCoord.xy)) discard; c=mix(vec3(.24,.36,.42),vec3(.80,.87,.90),smoothstep(.42,.74,w)); tr=.4; }
  else if(k==7){ em=vec3(1.,.66,.28)*night*(2.2*(.6+.4*hash12(floor(vT.xy)+vP.xz))); c*=.25; gl=.7; }
  else if(k==8){ tr=1.; c*=.86+.2*b; }
  else if(k==9){ // 鏡
    vec3 R=reflect(-V,N); vec3 s=skyFull(normalize(vec3(R.x,abs(R.y)+.02,R.z))); float ed=min(min(vT.x,1.-vT.x),min(vT.y,1.-vT.y)); em=s*vec3(.82,.88,.98)*.9*mix(.6,1.,smoothstep(0.,.05,ed)); c*=.05; gl=.9; }
  else if(k==10){ // 記録の石板: 淡く光る文字の列
    vec2 u=(vT.xy-.5)*vec2(1.,1.65); if(u.y>.33&&length(u-vec2(0.,.33))>.5) discard; // 上が丸い石板
    float id=hash12(floor(vT.zz*977.)), row=floor(vT.y*17.), fy=fract(vT.y*17.), w=vT.x*(9.+4.*hash12(vec2(row,id))), wi=floor(w), h=hash12(vec2(wi,row)+id*31.);
    float ink=smoothstep(.10,.20,abs(fract(w)-.5)*-1.+.5)*step(.30,h)*smoothstep(.42,.30,abs(fy-.5)+.18*sin(w*19.+h*40.))*step(.13,vT.x)*step(vT.x,.87)*step(.08,vT.y)*step(vT.y,.60);
    vec2 q2=u-vec2(0.,.36); float rr=length(q2), se=smoothstep(.022,.0,abs(rr-.27))+smoothstep(.018,.0,abs(rr-.19))+smoothstep(.02,.0,abs(abs(q2.x)-abs(q2.y)*(.3+id)))*step(rr,.19); // 記録の印
    float ed=smoothstep(.02,.0,abs(abs(u.x)-.45))*step(u.y,.33); float rd=smoothstep(.0,.30,abs(fract(vT.y*.7-uTime*.045+id)-.5)); vec3 hue=mix(vec3(1.,.72,.36),vec3(.36,.82,.95),step(.5,id));
    em=hue*(ink*.75+se*1.3+ed*.35)*(1.9-1.4*rd)+hue*.035; c*=.6+.5*b; gl=.7; }
  else { c*=.82+.3*b; mo=0.; }
  mo*=uGrassA.w; vec3 g=k==1||k==0||k==3||k==4?groundTint(vP.xz,0.):c; c=mix(c,g*(.45+.6*d.b),clamp(mo,0.,1.)*.85);
  c=snowOn(c,N.y,d.b); Surface s=surface(c,N); s.ao=vN.w*mix(.8,1.,d.b); s.gloss=gl*(1.-mo); s.metal=me*(1.-mo); s.rim=.2; s.trans=tr; s.emissive=em;
  float sh=cloudShadow(vP.xz);
  if(near){ s.emissive+=c*vec3(.62,.72,1.)*night*.42*exp(-max(vP.y,0.)*.075); // 足元の灯の照り上げ。夜に黒い影絵にならないように
  sh*=shadowAt(vP,N); }
  vec3 o=shadeWith(s,vP,V,sh);
  outColor=encodeColor(applyFog(o,vP),1.);
}`;
  // 出口の帳: 道の先に立つ、下ほど明るいやわらかな光
  const VS_V = `
#include <frame>
in vec3 aPos; in vec4 aNrm; out vec3 vP; out vec4 vQ; // aNrm: 横(-1..1), 高さ(0..1), 色(2以上は光の柱で、2+幅), 位相
void main(){ vP=aPos; vQ=aNrm; if(aNrm.z>1.5){ vec3 d=normalize(uKeyDir.xyz*vec3(.75,1.,.75)+vec3(0.,.25,0.)); vP+=d*(aNrm.y*15.-.6)+normalize(cross(d,uCamPos-aPos))*aNrm.x*(aNrm.z-2.)*(1.-.25*aNrm.y); } gl_Position=uViewProj*vec4(vP,1.); }`;
  const FS_V = `
#include <frame>
#include <lighting>
#include <output>
uniform highp sampler2D uSceneDepth;
in vec3 vP; in vec4 vQ;
float lz(float z){ return .1*2./(1.0002-z); }
void main(){
  float back=lz(textureLod(uSceneDepth,gl_FragCoord.xy*uRes.zw,0.).r)-lz(gl_FragCoord.z), soft=smoothstep(0.,1.6,back); // 地面や幹に切り口を出さない
  if(vQ.z>1.5){ // 天井や梢の切れ目から落ちる光の柱
    float u=1.-vQ.x*vQ.x, m=texture(uNoise,vec2(vQ.x*.10+vQ.w*3.,uTime*.006+vQ.w)).r, d=texture(uNoise,vec2(vQ.x*.35+vQ.w,vQ.y*.45-uTime*.012)).g;
    float a=u*u*smoothstep(0.,.10,vQ.y)*pow(1.-vQ.y,.8)*smoothstep(.36,.66,m)*(.45+.8*d)*smoothstep(3.5,9.,distance(vP,uCamPos))*exp(-distance(vP,uCamPos)*.012);
    outColor=vec4((uKeyCol.rgb*.10+uAmbUp.rgb*.05)*a*soft,0.); return; }
  float n=texture(uNoise,vec2(vQ.x*.32+vQ.w,vQ.y*.10-uTime*.012)).r, n2=texture(uNoise,vec2(vQ.x*1.6+vQ.w,vQ.y*.30-uTime*.03)).g; float a=pow(1.-vQ.y,2.2)*(1.-pow(abs(vQ.x),2.2))*(.42+1.0*smoothstep(.35,.75,n*.6+n2*.5));
  vec3 c=vQ.z>.5?vec3(1.,.80,.46):vec3(.62,.42,1.)*.7; float k=mix(1.15,.24,uMisc.x); a*=smoothstep(5.,13.,distance(vP.xz,uHero.xz))*smoothstep(2.,8.,distance(vP,uCamPos))*(1.-smoothstep(70.,130.,distance(vP,uCamPos)));
  outColor=vec4(c*a*k*soft*(vQ.z>.5?.36:.42),0.);
}`;

  // ---- 目印の組み ----
  const C = {
    steel: '#8f979c',
    steelD: '#5f6973',
    stone: '#a89f8c',
    white: '#d6cdbb',
    teal: '#46f0e4',
    gold: '#d8b263',
    bone: '#cfc6ae',
  };
  const surf = (x, z) => W.anyHeight(x, z);
  const SET = {
    // 半ば埋もれた星鋼の大環。右上が欠け、かけらが宙に留まっている
    ring(b, [x, z, R, sink = 40]) {
      const y = surf(x, z) + R - sink * 1.6;
      const yaw = Math.atan2(-x + W.w / 2, -z + W.d / 2) + 0.42;
      const tilt = -0.16;
      const k = R / 92;
      const n = 84;
      const A0 = -PI / 2 + 0.05;
      const step = (PI * 2) / n;
      const gap = a => (a > 0.62 && a < 1.18) || (a > 2.72 && a < 2.86);
      b.group().at(x, y, z, yaw, tilt);
      for (let i = 0; i < n; i++) {
        const a = A0 + i * step;
        const m = (a + step / 2 + PI * 2) % (PI * 2);
        if (gap(m)) continue;
        const h = N.hash2(i, 7);
        const near = gap((m + step * 2.2) % (PI * 2)) || gap((m - step * 2.2 + PI * 2) % (PI * 2));
        const bare = near || h > 0.93;
        b.mat(M.steel, h > 0.5 ? '#c9cac2' : '#b0b4b0').arc(
          R,
          (bare ? 6 : 12.5) * k,
          (bare ? 6 : 10) * k,
          a,
          a + step * 0.985,
          1
        );
        if (bare) continue;
        b.mat(M.glow, C.teal).arc(R + 0.2 * k, 1.3 * k, 10.4 * k, a, a + step * 0.985, 1);
        if (i % 7 === 2) b.mat(M.steel, C.steelD).arc(R, 18 * k, 13 * k, a, a + step * 0.42, 1);
        if (i % 14 === 9) b.arc(R + 13 * k, 14 * k, 3 * k, a + step * 0.3, a + step * 0.62, 1);
      }
      // 宙に留まるかけら
      for (let i = 0; i < 9; i++) {
        const a = 0.66 + i * 0.058;
        const e = (N.hash2(i, 3) - 0.5) * 34 * k;
        b.ph = 6 + N.hash2(i, 5);
        b.at(x, y, z, yaw, tilt).mat(M.steel, C.steel);
        const m0 = b.m;
        const lx = Math.cos(a) * (R + e);
        const ly = Math.sin(a) * (R + e);
        const lz = (N.hash2(i, 9) - 0.5) * 22 * k;
        const wx = m0[0] * lx + m0[1] * ly + m0[2] * lz + m0[3];
        const wy = m0[4] * lx + m0[5] * ly + m0[6] * lz + m0[7];
        const wz = m0[8] * lx + m0[9] * ly + m0[10] * lz + m0[11];
        const s = (2.2 + 4.2 * N.hash2(i, 1)) * k;
        b.at(wx, wy, wz, i * 1.7, i * 0.9, i * 2.3).box(0, 0, 0, s * 1.6, s * 0.8, s, 0.8, true);
      }
      b.ph = 0;
      X.landmarks.push({ x, z, r: R * 0.55 });
    },
    // 遠くの街: 城壁と塔、寄り添う屋根。夜は窓に灯がともる
    town(b, [x, z, n]) {
      const r = N.rng(41);
      b.group();
      const roofs = ['#a8503a', '#8f4334', '#4f6478', '#b06a3e'];
      for (let i = 0; i < n; i++) {
        const a = i * 2.4;
        const d = 9 * Math.sqrt(i + 0.6) * (0.9 + 0.2 * r());
        const px = x + Math.cos(a) * d;
        const pz = z + Math.sin(a) * d * 0.8;
        const y = surf(px, pz);
        const hw = 3.2 + 1.6 * r();
        const hl = 4.4 + 2.2 * r();
        const h = 4.4 + 4 * r() + (i < 6 ? 3 : 0);
        b.at(px, y - 1.5, pz, a + r() * 0.6)
          .mat(M.plain, i % 3 ? '#e2d6c0' : '#cdbfa8')
          .box(0, h / 2, 0, hw, h / 2 + 0.6, hl);
        b.mat(M.window, '#6f7c88');
        for (const s of [-1, 1]) {
          for (let w = -1; w <= 1; w++) {
            const wx = s * (hw + 0.06);
            b.quad(
              [wx, h * 0.55, w * hl * 0.6 - 0.6],
              [wx, h * 0.55, w * hl * 0.6 + 0.6],
              [wx, h * 0.55 + 1.7, w * hl * 0.6 + 0.6],
              [wx, h * 0.55 + 1.7, w * hl * 0.6 - 0.6],
              [
                [w + i, s],
                [w + i + 0.9, s],
                [w + i + 0.9, s + 0.9],
                [w + i, s + 0.9],
              ]
            );
          }
        }
        b.mat(M.plain, roofs[(r() * 4) | 0]);
        const e = 0.8;
        const t = h + hw * 1.05;
        b.quad([-hw - e, h - 0.4, hl + e], [0, t, hl + e], [0, t, -hl - e], [-hw - e, h - 0.4, -hl - e]);
        b.quad([0, t, hl + e], [hw + e, h - 0.4, hl + e], [hw + e, h - 0.4, -hl - e], [0, t, -hl - e]);
        b.mat(M.plain, '#e2d6c0');
        for (const s of [-1, 1]) b.quad([-hw, h, s * hl], [hw, h, s * hl], [0, t - 0.4, s * hl], [0, t - 0.4, s * hl]);
      }
      const tower = (px, pz, h, q, roof) => {
        const y = surf(px, pz);
        b.at(px, y - 2, pz)
          .mat(M.stone, C.white)
          .lathe(
            [
              [q * 1.12, 0],
              [q, 5],
              [q * 0.94, h],
              [q * 1.2, h + 1],
              [q * 1.2, h + 3.4],
              [0.01, h + 3.4],
            ],
            12
          );
        b.mat(M.window, '#6f7c88');
        for (let i = 0; i < 4; i++) {
          const a = i * 1.57;
          b.at(px, y - 2, pz, a).quad(
            [-0.7, h * 0.72, q + 0.1],
            [0.7, h * 0.72, q + 0.1],
            [0.7, h * 0.72 + 2.6, q + 0.1],
            [-0.7, h * 0.72 + 2.6, q + 0.1],
            [
              [i, 0],
              [i + 0.9, 0],
              [i + 0.9, 0.9],
              [i, 0.9],
            ]
          );
        }
        b.at(px, y - 2, pz)
          .mat(M.plain, roof)
          .lathe(
            [
              [q * 1.35, h + 3.2],
              [q * 0.7, h + 3.2 + q * 1.6],
              [0.02, h + 3.2 + q * 3.4],
            ],
            12
          );
      };
      tower(x + 4, z - 6, 34, 4.6, '#3f5a78');
      tower(x - 22, z + 14, 19, 3.6, '#a8503a');
      tower(x + 30, z + 8, 17, 3.4, '#a8503a');
      X.landmarks.push({ x, z, r: 9 * Math.sqrt(n) + 8 });
    },
    // 崩れた水道橋と廃塔。橋は野を横切って塔へ届く
    aqueduct(b, [x, z]) {
      const r = N.rng(12);
      const gy = surf(x, z);
      const tw = (px, pz, q, h, brk) => {
        b.at(px, surf(px, pz) - 5, pz).mat(M.stone, C.stone);
        b.grid(
          (u, v) => {
            const a = u * PI * 2;
            const top = h * (1 - brk * Math.max(0, 0.6 * Math.sin(a + px) + 0.4 * Math.sin(a * 5 + pz)));
            const w = q * (1 - 0.14 * v + (v > 0.86 ? 0.1 : 0));
            return [Math.cos(a) * w, v * top, Math.sin(a) * w];
          },
          20,
          8,
          { closed: true }
        );
      };
      b.group();
      tw(x, z, 13, 68, 0.2);
      tw(x + 21, z - 12, 8, 40, 0.42);
      tw(x - 20, z + 9, 7, 30, 0.5);
      const al = Math.atan2(W.d / 2 - z, W.w / 2 - x) + 0.9;
      const dx = Math.cos(al);
      const dz = Math.sin(al);
      const span = 20;
      const deck = gy + 26;
      b.group();
      for (let i = 0; i < 13; i++) {
        const px = x + dx * (22 + i * span);
        const pz = z + dz * (22 + i * span);
        const y = surf(px, pz) - 4;
        const br = i === 6 || i === 9 ? 0.45 : i === 7 || i === 8 ? 0.72 : i > 11 ? 0.5 : 0;
        const top = Math.max(6, deck - y - 3 - br * 22);
        b.at(px, y, pz, -al)
          .mat(M.stone, C.stone)
          .box(2.5, top / 2, 0, 2.6, top / 2, 3.2, 0.92);
        if (br || i > 11 || i === 5) continue;
        const n = 8;
        for (let k = 0; k < n; k++) {
          const f = q => 5 + ((span - 5) * q) / n;
          const ar = q => {
            const e = (q / n) * 2 - 1;
            return deck - y - 13 + 10 * Math.sqrt(Math.max(0, 1 - e * e));
          };
          const a0 = f(k);
          const a1 = f(k + 1);
          const h0 = ar(k);
          const h1 = ar(k + 1);
          const t = deck - y;
          for (const s of [-1, 1]) b.quad([a0, h0, s * 2.8], [a1, h1, s * 2.8], [a1, t, s * 2.8], [a0, t, s * 2.8]);
          b.quad([a0, h0, -2.8], [a0, h0, 2.8], [a1, h1, 2.8], [a1, h1, -2.8], null, 0.5);
        }
        b.box(span / 2, deck - y + 0.6, 0, span / 2, 1.1, 3.5);
      }
      X.landmarks.push({ x, z, r: 32 });
    },
    // 泥から突き出た巨獣の肋骨
    ribs(b, [x, z, s, yaw]) {
      const y = Math.max(surf(x, z), W.waterY - 0.6);
      b.group()
        .at(x, y - 1.2 * s, z, yaw, 0, 0.06, s)
        .mat(M.bone, C.bone);
      for (let i = 0; i < 9; i++) {
        const t = i / 8;
        const zz = (t - 0.5) * 34;
        const h = 9.5 * Math.sin(0.5 + t * 2.2) * (i === 5 ? 0.55 : 1);
        for (const e of [-1, 1]) {
          const p = [];
          const m = i === 3 && e > 0 ? 5 : 10;
          for (let k = 0; k <= m; k++) {
            const a = (k / 10) * 2.55;
            p.push([
              e * Math.sin(a) * h * 0.72,
              h * 0.98 * Math.cos(a) * 0.62 + h * 0.62,
              zz + 1.6 * (k / 10) + Math.sin(k + i) * 0.1,
            ]);
          }
          b.tube(
            p,
            p.map((_, k) => 0.52 * (1 - 0.075 * k) + 0.05),
            8,
            { vs: 6 }
          );
        }
        b.box(0, h * 1.24, zz, 0.8, 0.9, 1.1, 0.7, true);
        b.box(0, h * 1.24 + 1.4, zz - 0.4, 0.22, 1.2, 0.5, 0.4);
      }
      X.landmarks.push({ x, z, r: 15 * s });
    },
    // 崖から落ちる滝
    falls(b, [x, z, s]) {
      const y = surf(x, z) - 12;
      const yaw = Math.atan2(W.w / 2 - x, W.d / 2 - z);
      const H = 96 * s;
      const cliff = (u, v) => {
        const a = (u - 0.5) * 2.5;
        const n1 = N.fbm(u * 5 + 3, v * 2.2, 3);
        const n2 = N.perlin(u * 19, v * 11);
        const ch = Math.exp(-Math.pow((u - 0.5) * 15, 2));
        const st = Math.floor(v * 7 + n1) / 7;
        const r = 74 * s + (n1 * 20 + n2 * 4 - st * 22 + ch * 10 + 20 * Math.pow(v, 8)) * s;
        return [
          Math.sin(a) * r * 1.2,
          v * H * (1 + 0.2 * N.perlin(u * 4 + 1, 2) * v - 0.05 * ch),
          Math.cos(a) * r * 0.55 - 60 * s - (v > 0.99 ? 50 * s : 0),
        ];
      };
      b.group()
        .at(x, y, z, yaw)
        .mat(M.rock, '#a56a4c')
        .grid(cliff, 60, 20, { uv: [20, 14] });
      b.mat(M.fall, '#ffffff');
      const sheet = (u0, w, top, fl) =>
        b.grid(
          (u, v) => {
            const q = cliff(u0, 0.9);
            const f = 1 - v;
            const wd = w * (1 + 0.5 * f);
            return [
              q[0] + (u - 0.5) * wd,
              H * top * (1 - f * f * 0.999) - (f < 0.12 ? 0 : 0),
              q[2] + (3 + 13 * Math.sqrt(f) + fl) * s,
            ];
          },
          6,
          12,
          { uv: [1, H / 9] }
        );
      sheet(0.5, 13 * s, 0.93, 2);
      sheet(0.36, 4 * s, 0.8, 4);
      sheet(0.61, 3 * s, 0.7, 4);
      X.landmarks.push({ x, z, r: 78 * s });
    },
    // 空へ伸びる結晶の尖塔
    spires(b, [x, z, s]) {
      const r = N.rng(Math.round(x * 3 + z) >>> 0);
      const cols = ['#5cc8f2', '#8f7bf0', '#58e0dc', '#a58cf5'];
      const eye = 6;
      let up = -1;
      for (let t = 0.2; t < 0.96; t += 0.04) up = Math.max(up, (surf(W.w / 2 + (x - W.w / 2) * t, W.d / 2 + (z - W.d / 2) * t) - eye) / t);
      const low = surf(x, z);
      const seat = Math.max(low + 6, Math.min(low + 90, eye + up + 8));
      b.group()
        .at(x, low - 6, z, 0)
        .mat(M.rock, '#77788c')
        .cliff(seat - low + 6, 44 * s, x * 0.01 + 3, { top: 0.86, foot: 0.7, seg: 22, layers: 6 });
      b.group();
      for (let i = 0; i < 17; i++) {
        const a = i * 2.4;
        const d = (i ? 8 + 34 * Math.sqrt(i / 17) : 0) * s;
        const px = x + Math.cos(a) * d;
        const pz = z + Math.sin(a) * d;
        const h = (i === 0 ? 150 : i < 5 ? 92 - i * 9 : 18 + 34 * r()) * s;
        b.at(px, (d < 34 * s ? seat : low) - 3, pz, r() * 6, Math.sin(a) * 0.2 * (i ? 1 : 0.3), -Math.cos(a) * 0.2 * (i ? 1 : 0.3));
        b.mat(M.crystal, cols[i % 4]).prism(h, h * (0.07 + 0.03 * r()));
      }
      // 台の腹からも突き出る。夜でも、岩から生えていると分かる
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4 + 0.7;
        const d = (39 + 5 * r()) * s;
        const h = (7 + 11 * r()) * s;
        b.at(x + Math.cos(a) * d, seat - 3 - 26 * s * r(), z + Math.sin(a) * d, r() * 6, Math.sin(a) * 0.9, -Math.cos(a) * 0.9);
        b.mat(M.crystal, cols[(i + 1) % 4]).prism(h, h * 0.13);
      }
      X.landmarks.push({ x, z, r: 46 * s });
    },
    // 丘の上の天文台
    observatory(b, [x, z, s]) {
      const y = surf(x, z) - 4;
      const yaw = Math.atan2(W.w / 2 - x, W.d / 2 - z);
      b.group()
        .at(x, y, z, yaw, 0, 0, s * 1.35)
        .mat(M.stone, C.white);
      b.lathe(
        [
          [30, 0],
          [30, 7],
          [27, 7],
          [27, 10],
          [24, 10],
          [24, 13],
          [0.1, 13],
        ],
        28
      );
      b.lathe(
        [
          [13, 13],
          [13, 30],
          [14.6, 30],
          [14.6, 32],
          [13.4, 32],
          [13.4, 34],
        ],
        28
      );
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * PI * 2;
        b.at(x + Math.cos(a) * 19 * s * 1.35, y + 13 * s * 1.35, z + Math.sin(a) * 19 * s * 1.35, 0, 0, 0, s * 1.35).lathe(
          [
            [1.4, 0],
            [1.4, 0.8],
            [1.0, 1],
            [0.9, 10],
            [1.4, 10.6],
            [1.4, 11.4],
          ],
          8
        );
      }
      b.at(x, y, z, yaw, 0, 0, s * 1.35).lathe(
        [
          [17, 24.2],
          [21.2, 24.2],
          [21.2, 26.4],
          [17, 26.4],
        ],
        28
      );
      const slit = u => Math.abs(((u + 0.25) % 1) - 0.5) < 0.045;
      b.mat(M.gold, '#c9a35a').grid(
        (u, v) => {
          const a = u * PI * 2;
          const e = (v * PI) / 2;
          const q = slit(u) && v > 0.12 ? 0.9 : 1;
          return [Math.cos(a) * Math.cos(e) * 13.6 * q, 34 + Math.sin(e) * 13.6 * q, Math.sin(a) * Math.cos(e) * 13.6 * q];
        },
        44,
        10,
        { closed: true, uv: [40, 14] }
      );
      // 開いた天窓と、その両側の軌条
      b.mat(M.plain, '#20262e').grid(
        (u, v) => {
          const a = PI / 2 + (u - 0.5) * 0.52;
          const e = 0.2 + v * 1.25;
          return [Math.cos(a) * Math.cos(e) * 13.75, 34 + Math.sin(e) * 13.75, Math.sin(a) * Math.cos(e) * 13.75];
        },
        2,
        8
      );
      const rail = [-1, 1].map(k => {
        const q = [];
        for (let i = 0; i <= 8; i++) {
          const e = 0.06 + (i / 8) * 1.4;
          const a = PI / 2 + k * 0.28;
          q.push([Math.cos(a) * Math.cos(e) * 14, 34 + Math.sin(e) * 14, Math.sin(a) * Math.cos(e) * 14]);
        }
        return q;
      });
      for (const q of rail) b.mat(M.gold, '#e0b660').tube(q, 0.42, 5);
      // 望遠鏡: 真鍮の帯を巻いた筒。天窓の縁から立つ二本の腕が抱える
      const TB = k => [0, 40 + 12 * k, 4 + 15 * k];
      const part = (k0, k1, r0, r1) => b.tube([TB(k0), TB((k0 + k1) / 2), TB(k1)], [r0, (r0 + r1) / 2, r1], 12);
      b.mat(M.steel, '#8d99a8');
      part(0, 0.62, 1.5, 1.6);
      part(0.62, 0.98, 1.95, 2.0);
      b.mat(M.gold, '#e0b660');
      for (const [k0, k1, r0] of [
        [0.28, 0.33, 1.85],
        [0.58, 0.65, 2.2],
        [0.94, 1.02, 2.35],
      ])
        part(k0, k1, r0, r0);
      b.mat(M.window, '#a8d0e8');
      part(1.0, 1.015, 1.9, 0.01);
      b.mat(M.steel, C.steel);
      for (const k of [-1, 1]) {
        b.tube([[k * 3.7, 39.5, 12.2], [k * 3.0, 43.5, 12.8], [k * 1.7, 46.6, 12.3]], [0.75, 0.6, 0.6], 6);
        b.box(k * 3.7, 39.4, 12.1, 0.9, 0.8, 0.9, 0.8);
      }
      b.tube([[-2.6, 46.4, 12.2], [0, 46.4, 12.2], [2.6, 46.4, 12.2]], 0.55, 8);
      b.mat(M.window, '#6f7c88');
      for (let i = 0; i < 7; i++)
        b.at(x, y, z, yaw + (i - 3) * 0.42, 0, 0, s * 1.35).quad(
          [-1, 17, 13.1],
          [1, 17, 13.1],
          [1, 23, 13.1],
          [-1, 23, 13.1],
          [
            [i, 0],
            [i + 0.9, 0],
            [i + 0.9, 0.9],
            [i, 0.9],
          ]
        );
      b.at(x, y, z, yaw, 0, 0, s * 1.35)
        .mat(M.stone, C.white)
        .lathe(
          [[0.1, 0]].concat([
            [5, 0],
            [4.6, 44],
            [5.8, 45],
            [5.8, 48],
            [0.1, 48],
          ]),
          12,
          { wob: () => 1 }
        );
      X.landmarks.push({ x, z, r: 34 * s });
    },
    // 海食柱
    stacks(b, [x, z, s]) {
      const L = [
        [0, 0, 74, 15, 0.42],
        [34, 16, 52, 11, 0.36],
        [-30, 26, 40, 13, 0.55],
        [58, -14, 30, 9, 0.5],
        [-58, 4, 60, 12, 0.3],
        [12, 44, 22, 8, 0.6],
        [150, 70, 88, 20, 0.45],
        [-150, 96, 58, 16, 0.4],
      ];
      L.forEach(([dx, dz, h, r, top], i) => {
        b.group()
          .at(x + dx * s, W.waterY - 6, z + dz * s, i * 1.3, 0, 0, s)
          .mat(M.rock, i % 2 ? '#c2b49a' : '#cfc2a8')
          .cliff(h * 0.86, r * 1.15, i * 3.7 + 1, { top: top + 0.25, foot: 0.4, seg: 16, layers: h > 50 ? 7 : 5, lean: 0.03 * ((i % 3) - 1), flat: 0.8 });
      });
    },
    // 帆影
    ships(b, [x, z, s]) {
      [
        [0, 0, 0.5, 1],
        [84, 60, 2.2, 1.2],
        [-96, 40, -0.7, 0.9],
      ].forEach(([dx, dz, yaw, k], i) => {
        b.group();
        b.ph = 0.2 + i * 0.27;
        b.at(x + dx, W.waterY - 0.4, z + dz, yaw, 0, 0.03, s * k).mat(M.plain, '#6b4630');
        const hull = (u, v) => {
          const t = u * 2 - 1;
          const w = 3.4 * Math.pow(1 - Math.pow(Math.abs(t), 2.6), 0.6);
          const a = (v - 0.5) * PI;
          return [
            t * 13 + (t > 0 ? 2.4 * Math.abs(Math.sin(a)) * t : 0),
            -1.6 * Math.cos(a) + 4.6 * Math.pow(Math.abs(Math.sin(a)), 1.2) + 1.5 * t * t,
            Math.sin(a) * w,
          ];
        };
        b.grid(hull, 18, 8)
          .mat(M.plain, '#8d6a48')
          .grid(
            (u, v) => {
              const e = hull(u, v < 0.5 ? 0 : 1);
              return [e[0], e[1] - 0.8, e[2] * (v === 0.5 ? 0 : 0.96)];
            },
            18,
            2
          );
        const mast = (px, h) => {
          b.mat(M.plain, '#5a3e2a').tube(
            [
              [px, 2, 0],
              [px, h, 0],
            ],
            [0.32, 0.18],
            6
          );
          for (const [y0, y1, w] of [
            [5.5, h * 0.6, 6.4],
            [h * 0.63, h * 0.92, 4.8],
          ]) {
            b.mat(M.cloth, '#f2e8d2').grid(
              (u, v) => {
                const t = u * 2 - 1;
                return [px + 0.4 + 2.3 * Math.sin(v * PI) * (1 - t * t * 0.4), y0 + (y1 - y0) * v, t * w * (1 - 0.18 * v)];
              },
              8,
              6
            );
          }
        };
        mast(3.4, 23);
        mast(-5, 19);
        b.mat(M.cloth, '#f2e8d2').quad([6, 5, 0], [17, 6.5, 0], [4, 17, 0], [4, 17, 0]);
        b.mat(M.cloth, ['#c2483a', '#3a78a8', '#d8a23e'][i]).quad(
          [3.4, 23, 0],
          [3.4, 24.4, 0],
          [-0.6, 24, 0.6],
          [-0.6, 23.2, 0.6]
        );
      });
      b.ph = 0;
    },
    // 海をまたぐ岩の門
    arch(b, [x, z, s]) {
      const p = [];
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * PI;
        p.push([Math.cos(a) * 34, Math.pow(Math.sin(a), 0.62) * 44 - 8, Math.sin(a * 3) * 2]);
      }
      const r = p.map((_, i) => 9 + 5 * Math.pow(Math.abs(i / 8 - 1), 2) + 2.5 * Math.sin(i * 1.9));
      b.group()
        .at(x, W.waterY - 2, z, Math.atan2(W.w / 2 - x, W.d / 2 - z) + 0.5, 0, 0, s)
        .mat(M.rock, '#cfc2a8')
        .tube(p, r, 14, {
          wob: (a, i) => 1 + 0.32 * N.perlin(a * 1.2 + i * 0.5, i * 0.45) + (Math.sin(a) > 0.6 ? 0.1 : 0),
          up: [0, 0, 1],
        });
      X.landmarks.push({ x, z, r: 50 * s });
    },
    // 頂を囲む冠: 外へ反った石の刃。金の帯と、割れ目にともる灯
    crown(b) {
      const cx = W.w / 2;
      const cz = W.d / 2;
      for (let i = 0; i < 17; i++) {
        const a = (i / 17) * PI * 2 + 0.185;
        const h1 = N.hash2(i, 4);
        const h2 = N.hash2(i, 11);
        const s = Math.sin(a);
        if (s > 0.8) continue; // 到着地の背中側はひらける
        const x = cx + Math.cos(a) * (W.w / 2 + 15 + 5 * h2);
        const z = cz + s * (W.d / 2 + 15 + 5 * h1);
        const y0 = Math.min(surf(x, z), -4) - 5;
        const broken = h1 < 0.3;
        const h = (broken ? 15 : 27 + 13 * h2) * (s < -0.75 ? 0.62 : 1) - y0 * 0.5;
        const w = 4.2 + 1.3 * h2;
        const yaw = Math.atan2(cx - x, cz - z);
        b.group()
          .at(x, y0, z, yaw, -0.13 - 0.05 * h1, (h2 - 0.5) * 0.12)
          .mat(M.stone, '#a59c93');
        // 三段に細る。段ごとに庇の石が張り出し、上に雪が残る
        const tier = (y0k, y1k, k, d) => {
          const c = ((y0k + y1k) / 2) * h;
          b.mat(M.stone, '#a59c93').box(0, c, 0, w * k, ((y1k - y0k) / 2) * h, d, 0.93);
          for (const e of [-1, 1]) b.box(e * w * k * 0.92, c - h * 0.012, 0.3, w * 0.13, ((y1k - y0k) / 2 - 0.012) * h, d + 0.12, 0.88);
          b.mat(M.stone, '#b9afa2').box(0, y1k * h, 0, w * k * 1.03, 0.34, d + 0.32, 0.94);
          b.mat(M.plain, '#e9eef5').box(0, y1k * h + 0.42, 0, w * k * 0.99, 0.12, d + 0.26, 0.9);
        };
        // 金の象嵌: 縦の筋と、環と放射の印
        const inlay = (y, r, z) => {
          b.mat(M.gold, C.gold);
          const q = [];
          for (let j = 0; j <= 14; j++) q.push([Math.cos((j / 14) * PI * 2) * r, y + Math.sin((j / 14) * PI * 2) * r, z]);
          b.tube(q, 0.13, 4);
          for (let j = 0; j < 8; j++) {
            const e = (j / 8) * PI * 2;
            b.tube([[Math.cos(e) * r * 0.35, y + Math.sin(e) * r * 0.35, z], [Math.cos(e) * r * 0.9, y + Math.sin(e) * r * 0.9, z]], 0.1, 3);
          }
        };
        tier(0, 0.36, 1, 1.8);
        tier(0.36, 0.62, 0.84, 1.55);
        inlay(h * 0.51, w * 0.42, 1.64);
        b.mat(M.gold, C.gold);
        for (const e of [-0.45, 0, 0.45]) b.box(e * w, h * 0.27, 1.76, 0.1, h * 0.08, 0.1, 1);
        if (broken) {
          // 折れ口: 高さの違う石が歯のように残る
          for (let j = 0; j < 6; j++) {
            const e = (j - 2.5) / 3;
            const hh = h * (0.015 + 0.09 * N.hash2(i * 7 + j, 3));
            b.mat(M.stone, j % 2 ? '#b1a79c' : '#978e86').box(e * w * 0.74, h * 0.62 + hh, (N.hash2(j, i) - 0.5) * 0.7, w * 0.14, hh, 1.1, 0.78);
          }
          continue;
        }
        tier(0.62, 0.78, 0.68, 1.3);
        // 二枚に割れた切っ先のあいだに灯
        for (const e of [-1, 1]) {
          b.mat(M.stone, '#b1a79c').box(e * w * 0.38, h * 0.87, 0, w * 0.22, h * 0.09, 1.1, 0.62);
          b.box(e * w * 0.34, h * 0.99, 0, w * 0.13, h * 0.035, 0.68, 0.2);
          b.mat(M.plain, '#e9eef5').box(e * w * 0.38, h * 0.962, 0, w * 0.14, 0.12, 0.74, 0.85);
          b.mat(M.gold, C.gold).box(e * w * 0.38, h * 0.84, 1.08, 0.12, h * 0.04, 0.1, 1);
        }
        b.mat(M.glow, '#ffd58a').box(0, h * 0.87, 0, 0.3, h * 0.075, 0.3, 0.1);
        b.box(0, h * 0.17, 1.86, 0.16, h * 0.12, 0.1, 0.8);
      }
    },
    // 祭壇の光背: 北の空に立つ二重の輪
    altar(b) {
      const x = 15 * T;
      const z = -3.2;
      b.near = 1;
      b.group()
        .at(x, 8.6, z)
        .mat(M.gold, C.gold)
        .arc(7.4, 0.7, 0.6, 0, PI * 2, 56, { us: 0.6 });
      b.mat(M.glow, '#ffd98a').arc(6.75, 0.14, 0.3, 0, PI * 2, 56);
      b.mat(M.gold, C.gold);
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * PI * 2;
        const L = i % 2 ? 1.5 : 3.1;
        b.at(x, 8.6, z, 0, 0, a).box(0, 8.0 + L / 2, 0, i % 2 ? 0.12 : 0.22, L / 2, 0.16, 0.15);
      }
      for (const s of [-1, 1]) {
        const px = x + s * 8.6;
        b.group()
          .at(px, surf(px, z) - 1, z)
          .mat(M.stone, '#b9b2ae')
          .box(0, 1.2, 0, 1.6, 1.6, 1.6, 0.92)
          .box(0, 7, 0, 1.0, 5, 1.0, 0.62);
        b.mat(M.glow, '#ffd98a').box(0, 13.1, 0, 0.42, 1.2, 0.42, 0.05);
      }
      b.near = 0;
    },
    // 横たわる鯨の骨
    whale(b, [x, z, s]) {
      const y = surf(x, z);
      b.group()
        .at(x, y - 1, z, 1.25, 0, 0.12, s)
        .mat(M.bone, '#d6d6c4');
      const sp = t => [Math.sin(t * 2.4) * 3, 4.6 + 2.6 * Math.sin(t * 2.6) - 4.4 * t * t, (t - 0.4) * 52];
      for (let i = 0; i < 30; i++) {
        const p = sp(i / 29);
        const k = 1.15 * (1 - 0.7 * (i / 29));
        b.box(p[0], p[1], p[2], k, k * 0.75, 0.62, 0.8, true).box(p[0], p[1] + k * 1.6, p[2], 0.16, k, 0.4, 0.5);
      }
      for (let i = 0; i < 11; i++) {
        const p = sp(0.1 + i * 0.035);
        const h = 5.4 * Math.sin(0.7 + i * 0.2);
        for (const e of [-1, 1]) {
          const q = [];
          for (let k = 0; k <= 9; k++) {
            const a = (k / 9) * 2.5;
            q.push([p[0] + e * Math.sin(a) * h * 0.85, p[1] - (1 - Math.cos(a)) * h * 0.72, p[2] + k * 0.22]);
          }
          b.tube(
            q,
            q.map((_, k) => 0.34 * (1 - 0.07 * k)),
            7,
            { vs: 5 }
          );
        }
      }
      // 頭骨: 長い上顎と、開いた下顎の二本
      const h0 = sp(0);
      b.grid(
        (u, v) => {
          const a = u * PI * 2;
          const w = 3.3 * Math.pow(1 - v, 0.55) + 0.35;
          return [h0[0] + Math.cos(a) * w, h0[1] + 0.4 + Math.sin(a) * w * 0.55 - v * v * 3, h0[2] - 0.5 - v * 13];
        },
        16,
        10,
        { closed: true }
      );
      for (const e of [-1, 1])
        b.tube(
          [
            [h0[0] + e * 2.8, 1.8, h0[2] - 1],
            [h0[0] + e * 3.6, 0.8, h0[2] - 7],
            [h0[0] + e * 1.2, 1.2, h0[2] - 14],
          ],
          [0.6, 0.55, 0.25],
          8
        );
      X.landmarks.push({ x, z, r: 14 * s });
    },
    // 熱い泉を噴く煙突岩
    vents(b) {
      const r = N.rng(9);
      for (let i = 0; i < 9; i++) {
        const a = i * 0.7 + 0.3;
        const x = W.w / 2 + Math.cos(a) * (W.w / 2 + 6 + 10 * r());
        const z = W.d / 2 + Math.sin(a) * (W.d / 2 + 6 + 10 * r());
        const h = 7 + 11 * r();
        b.group()
          .at(x, surf(x, z), z, r() * 6)
          .mat(M.rock, '#4e5a66')
          .spire(h, 1.7 + r(), i * 2.9, { top: 0.42, seg: 11, nv: 9, root: 0.6 });
        b.mat(M.glow, '#ff8a3c');
        for (let k = 0; k < 4; k++)
          b.at(x, surf(x, z), z, k * 1.6 + i).box(0, h * (0.3 + 0.17 * k), 1.35 - 0.16 * k, 0.05, h * 0.09, 0.5, 0.4);
        X.landmarks.push({ x, z, r: 4 });
      }
    },
    // 音の大伽藍: 北に音管の壁、まわりに音叉の柱、頭上に光の五線
    organ(b) {
      const cx = W.w / 2;
      const cz = W.d / 2;
      b.near = 1;
      const n = 41;
      for (let i = 0; i < n; i++) {
        b.group(); // 管ごと: カメラの前に来た1本だけを消せる
        if (i % 8 === 4 && i !== 20) continue; // 束のあいだに、向こうの空をのぞかせる
        const t = i / (n - 1);
        const a = -PI * 0.93 + t * PI * 0.86;
        const s = Math.abs(t - 0.5) * 2;
        const h = 12 + 19 * Math.pow(Math.abs(Math.cos(s * 4.2)), 1.3) * (1 - 0.35 * s) + 8 * (1 - s);
        const q = 0.52 + 0.2 * Math.cos(s * 4.2) ** 2;
        const x = cx + Math.cos(a) * 25;
        const z = cz + Math.sin(a) * 22;
        b.at(x, -4, z, -a - PI / 2)
          .mat(M.gold, i % 5 === 2 ? '#d9b7ff' : '#ffc4a0', 1.7)
          .lathe(
            [
              [q * 0.3, 0],
              [q, 5.4],
              [q, h + 4],
              [q * 1.16, h + 4.1],
              [q * 1.16, h + 4.6],
              [q * 0.8, h + 4.6],
            ],
            10,
            { uv: [3, h * 0.35] }
          );
        // 帯と歌口
        b.mat(M.gold, '#c98f3e');
        for (const y of [5.6, 9.4, h * 0.62 + 4]) b.lathe([[q, y], [q * 1.1, y + 0.1], [q * 1.1, y + 0.42], [q, y + 0.52]], 10);
        b.mat(M.plain, '#2a2438').box(0, 7.1, q * 0.9, q * 0.5, 0.55, 0.16, 0.8);
        b.mat(M.glow, '#ffdf9c').box(0, 6.5, q * 0.98, q * 0.56, 0.1, 0.16, 1);
      }
      for (let i = 0; i < 7; i++) {
        const a = 0.16 + (i / 6) * (PI - 0.32);
        const x = cx + Math.cos(a) * 23.5;
        const z = cz + Math.sin(a) * 21.5;
        const h = 9 + 4 * Math.sin(i * 1.3 + 1);
        b.group()
          .at(x, -1, z, -a + PI / 2)
          .mat(M.gold, '#c9b6ff');
        const p = [];
        for (let k = 0; k <= 8; k++) {
          const e = PI + (k / 8) * PI;
          p.push([Math.cos(e) * 1.15, 5 + Math.sin(e) * 1.15, 0]);
        }
        b.tube([[-1.15, 5 + h, 0]].concat(p, [[1.15, 5 + h, 0]]), 0.34, 8, { up: [0, 0, 1], vs: 8 }).tube(
          [
            [0, 0, 0],
            [0, 4, 0],
          ],
          [0.62, 0.32],
          8
        );
        b.mat(M.glow, '#ffcf8a')
          .box(-1.15, 5.3 + h, 0, 0.4, 0.3, 0.4)
          .box(1.15, 5.3 + h, 0, 0.4, 0.3, 0.4);
      }
      b.near = 0;
      b.group().at(0, 0, 0).mat(M.glow, '#ffb765');
      for (let i = 0; i < 5; i++) {
        const p = [];
        for (let k = 0; k <= 48; k++) {
          const t = k / 48;
          const a = -PI * 1.02 + t * PI * 1.04;
          p.push([cx + Math.cos(a) * 46, 27 + i * 2.1 + 6 * Math.sin(t * 7.5 + 0.6), cz + Math.sin(a) * 42]);
        }
        b.tube(p, 0.11, 4, { vs: 30 });
      }
      b.mat(M.glow, '#ffe2a6');
      for (let i = 0; i < 15; i++) {
        const t = (i + 0.5) / 15;
        const a = -PI * 1.02 + t * PI * 1.04;
        const l = [0, 2, 4, 3, 1, 2, 5, 6, 4, 2, 3, 1, 0, 2, 4][i];
        const y = 27 + l * 1.05 + 6 * Math.sin(t * 7.5 + 0.6);
        b.ph = 0.1 + t * 0.8;
        b.at(cx + Math.cos(a) * 46, y, cz + Math.sin(a) * 42, -a - PI / 2, 0, 0.35).lathe(
          [
            [0.01, -0.8],
            [1.0, -0.4],
            [1.2, 0],
            [1.0, 0.4],
            [0.01, 0.8],
          ],
          10
        );
        b.box(1.05, 2.6, 0, 0.1, 2.6, 0.1);
      }
      b.ph = 0;
    },
    // 宙に立つ鏡の板
    mirrors(b) {
      const cx = W.w / 2;
      const cz = W.d / 2;
      b.near = 1;
      for (let i = 0; i < 15; i++) {
        const a = -PI / 2 + ((i - 7) / 15) * PI * 2;
        const far = i % 2 ? 7 : 0;
        const x = cx + Math.cos(a) * (25 + far);
        const z = cz + Math.sin(a) * (24 + far);
        const h = i === 7 ? 11 : 6 + 3 * N.hash2(i, 2);
        const w = i === 7 ? 4.6 : 2.0 + 0.8 * N.hash2(i, 5);
        b.group();
        b.ph = 0.15 + 0.8 * N.hash2(i, 9);
        b.at(x, h + 1.6, z, Math.atan2(cx - x, cz - z) + (N.hash2(i, 6) - 0.5) * 0.3, (N.hash2(i, 8) - 0.5) * 0.12);
        const tp = i === 7 ? h * 0.3 : 0;
        b.mat(M.mirror, '#ffffff').quad(
          [-w, -h, 0.1],
          [w, -h, 0.1],
          [w, h, 0.1],
          [-w, h, 0.1],
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ]
        );
        b.quad(
          [w, -h, -0.1],
          [-w, -h, -0.1],
          [-w, h, -0.1],
          [w, h, -0.1],
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ]
        );
        b.mat(M.gold, C.gold);
        for (const s of [-1, 1])
          b.box(s * (w + 0.12), 0, 0, 0.16, h + 0.2, 0.2, 1, true).box(0, s * (h + 0.12), 0, w + 0.3, 0.16, 0.2, 1, true);
        if (tp) b.box(0, h + 1.6, 0, 1.7, 1.4, 0.14, 0.05);
        else b.box(0, h + 0.8, 0, 0.5, 0.6, 0.12, 0.05);
      }
      b.near = 0;
      // 砕けた鏡のかけらが高い所をただよう
      b.group();
      for (let i = 0; i < 46; i++) {
        const a = i * 2.4;
        const d = 30 + 30 * N.hash2(i, 1);
        b.ph = 1 + N.hash2(i, 3);
        const s = 0.5 + 1.8 * N.hash2(i, 4);
        b.at(cx + Math.cos(a) * d, 14 + 26 * N.hash2(i, 7), cz + Math.sin(a) * d, a * 3, i, i * 2)
          .mat(M.mirror, '#ffffff')
          .quad(
            [-s, -s * 0.8, 0],
            [s * 0.7, -s, 0],
            [s * 0.4, s * 1.4, 0],
            [-s * 0.6, s, 0],
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ]
          );
      }
      b.ph = 0;
    },
    // 埋もれた大広間: 列柱の壁、折れた梁、天井の裂け目
    hall(b) {
      const S = G.world.S;
      const Wd = W.w;
      const Dp = W.d;
      b.near = 1;
      const col = (x, z, h, yaw) => {
        b.at(x, 0, z, yaw)
          .mat(M.steel, '#6f7a84')
          .box(0, 0.5, 0, 1.25, 0.5, 1.25, 0.9)
          .lathe(
            [
              [0.95, 1],
              [0.8, 1.6],
              [0.74, h - 1],
              [1.1, h - 0.2],
              [1.25, h],
            ],
            8,
            { uv: [5, h] }
          );
        b.mat(M.glow, C.teal).box(0, h * 0.5, 0.78, 0.07, h * 0.34, 0.06);
      };
      const wall = (x, z, w, h, yaw, i) => {
        b.at(x, 0, z, yaw).mat(M.steel, i % 2 ? '#56616c' : '#626d77');
        const b0 = h * (0.72 + 0.28 * N.hash2(i, 3));
        const b1 = h * (0.72 + 0.28 * N.hash2(i + 1, 3));
        const m = h * (0.8 + 0.3 * N.hash2(i, 8));
        const F = [
          [-w, 0, 0.35],
          [0, 0, 0.35],
          [0, m, 0.35],
          [-w, b0, 0.35],
        ];
        const E = [
          [0, 0, 0.35],
          [w, 0, 0.35],
          [w, b1, 0.35],
          [0, m, 0.35],
        ];
        b.quad(...F, null, [0.5, 0.5, 1, 1]).quad(...E, null, [0.5, 0.5, 1, 1]);
        const k = p => [p[0], p[1], -0.35];
        b.quad(k(E[1]), k(E[0]), k(E[3]), k(E[2])).quad(k(F[1]), k(F[0]), k(F[3]), k(F[2]));
        b.quad(F[3], F[2], k(F[2]), k(F[3])).quad(E[3], E[2], k(E[2]), k(E[3]));
        // 腰板と、割れた窓から漏れる光
        b.mat(M.steel, '#48525c').box(0, 1.0, 0.42, w, 0.16, 0.12).box(0, 3.1, 0.42, w, 0.1, 0.1);
        if (N.hash2(i, 5) > 0.62)
          b.mat(M.glow, '#2faeb0')
            .box(-w * 0.4, 2.0, 0.4, 0.03, 0.7, 0.03)
            .box(0, 2.0, 0.4, 0.03, 0.7, 0.03)
            .box(w * 0.4, 2.0, 0.4, 0.03, 0.7, 0.03);
      };
      let i = 0;
      const H = k => 5 + 7.5 * Math.pow(N.hash2(k, 21), 1.2);
      for (let x = 2; x < S.tw - 1; x += 4) {
        const gate = x >= 13 && x <= 18;
        b.group();
        if (!gate) wall((x + 1.5) * T, 0.8, 2 * T, H(i), 0, i);
        b.group();
        wall((x + 1.5) * T, Dp - 0.8, 2 * T, H(i + 40), PI, i + 40);
        i++;
      }
      for (let z = 2; z < S.th - 1; z += 4) {
        b.group();
        wall(0.8, (z + 1) * T, 2 * T, H(i), PI / 2, i);
        b.group();
        wall(Wd - 0.8, (z + 1) * T, 2 * T, H(i + 40), -PI / 2, i + 40);
        i++;
      }
      // 列柱と、広間をまたぐ折れた梁
      for (let k = 0; k < 6; k++) {
        const x = (3.5 + k * 5.4) * T;
        b.group();
        col(x, 0.9, 14, 0);
        b.group();
        col(x, Dp - 0.9, 14, PI);
        const R = (Dp - 1.8) / 2;
        const br = [
          [0, PI],
          [0, 1.15],
          [1.9, PI],
          [0, PI],
          [0.0, 0.8],
          [2.1, PI],
        ][k];
        b.group()
          .at(x, 14, Dp / 2, PI / 2, 0, 0)
          .mat(M.steel, '#5b6670');
        const m0 = b.m.slice();
        // 楕円の梁: 高さを抑えるため縦に縮める
        for (const j of [1, 4, 5, 6, 9, 10]) if (j >= 4 && j <= 6) b.m[j] = m0[j] * 0.52;
        b.arc(R, 1.3, 1.1, br[0], br[1], Math.ceil((br[1] - br[0]) * 9));
        b.mat(M.glow, C.teal).arc(R - 0.66, 0.05, 0.3, br[0], br[1], Math.ceil((br[1] - br[0]) * 9));
        if (br[1] - br[0] < 3) {
          // 落ちた梁の切れ端が壁ぎわに
          const zz = br[0] > 0 ? 2.2 : Dp - 2.2;
          b.at(x + 1.6, 0.5, zz, 0.4 + k, 0.1, 0.25)
            .mat(M.steel, '#5b6670')
            .box(0, 0, 0, 1.8, 0.45, 0.5, 0.9);
        }
      }
      // 北の大扉の枠
      b.group()
        .at(16.5 * T, 0, 0.9)
        .mat(M.steel, '#7a858e')
        .box(-3.4, 5, 0, 0.8, 5, 0.8, 0.9)
        .box(3.4, 5, 0, 0.8, 5, 0.8, 0.9)
        .at(16.5 * T, 9.6, 0.9)
        .arc(3.4, 1.2, 1.4, 0, PI, 18);
      b.mat(M.glow, '#ffd98a').arc(2.72, 0.08, 1.0, 0, PI, 18);
      // 封じられた小部屋の壁
      const g = S.grid;
      for (let z = 1; z < S.th - 1; z++)
        for (let x = 1; x < S.tw - 1; x++)
          if (g[z][x] === '*' && x > 24 && z > 14) // 広間に立つ柱などは vistas.js が作る
            b.group().at((x + 0.5) * T, 0, (z + 0.5) * T)
              .mat(M.steel, (x + z) % 2 ? '#5d6873' : '#67727c')
              .box(0, 1.7, 0, T / 2, 1.7, T / 2, 1)
              .mat(M.glow, C.teal)
              .box(0, 2.6, 0, T / 2 + 0.02, 0.04, T / 2 + 0.02);
      b.near = 0;
    },
    // 世界の記録: 宙に浮かぶ石板の渦と、天をめぐる金の輪
    archive(b) {
      const cx = W.w / 2;
      const cz = W.d / 2;
      const r = N.rng(77);
      const n = 330;
      for (let i = 0; i < n; i++) {
        if (i % 66 === 0) b.group();
        const arm = i % 3;
        const t = i / n;
        const a = t * 15 + arm * 2.094 + (r() - 0.5) * 0.25;
        const d =
          Math.min(cx / Math.max(1e-3, Math.abs(Math.cos(a))), cz / Math.max(1e-3, Math.abs(Math.sin(a)))) +
          9 +
          24 * r() * r() +
          5 * Math.sin(t * 9 + arm);
        const y = -16 + 58 * t + (r() - 0.5) * 5;
        const x = cx + Math.cos(a) * d;
        const z = cz + Math.sin(a) * d;
        const w = 0.9 + 0.5 * r();
        const h = w * 1.65;
        b.ph = 0.05 + 0.9 * r();
        b.at(x, y, z, Math.atan2(cx - x, cz - z) + (r() - 0.5) * 0.7, (r() - 0.5) * 0.3, (r() - 0.5) * 0.2).mat(
          M.tablet,
          '#2b3350'
        );
        const uv = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ];
        b.quad([-w, -h, 0.1], [w, -h, 0.1], [w, h, 0.1], [-w, h, 0.1], uv);
        b.mat(M.gold, '#7d6a44').quad([w, -h, -0.1], [-w, -h, -0.1], [-w, h, -0.1], [w, h, -0.1], uv);
        for (const s of [-1, 1])
          b.quad([s * w, -h, 0.1], [s * w, -h, -0.1], [s * w, h, -0.1], [s * w, h, 0.1], uv).quad(
            [-w, s * h, 0.1],
            [w, s * h, 0.1],
            [w, s * h, -0.1],
            [-w, s * h, -0.1],
            uv
          );
      }
      b.ph = 0;
      const ring = (R, y, p, q, w) => {
        b.group()
          .at(cx, y, cz, q, PI / 2 + p)
          .mat(M.gold, C.gold)
          .arc(R, w, w * 0.7, 0, PI * 2, 72, { us: 0.4 });
        b.mat(M.glow, '#ffd98a').arc(R - w * 0.52, w * 0.1, w * 0.3, 0, PI * 2, 72);
      };
      ring(23, 22, 0.42, 0.3, 0.8);
      ring(17, 25, -0.5, 1.4, 0.55);
      ring(38, 12, 0.16, 2.2, 1.0);
      b.group()
        .at(cx, 30, cz)
        .mat(M.crystal, '#7fe6ea')
        .lathe(
          [
            [0.01, -4],
            [2.2, 0],
            [0.01, 5],
          ],
          6
        );
    },
  };

  // ---- 出口の光の帳と、場内の光の柱 ----
  let veilBuf = null;
  // 光の柱を、ひらけた歩ける所へ散らす
  const beams = V => {
    const n = W.bio.beam || 0;
    if (!n) return;
    const g = G.world.S;
    const r = N.rng(g.tw * 31 + g.th);
    const at = [];
    for (let k = 0; k < 900 && at.length < n; k++) {
      const x = (2 + r() * (g.tw - 4)) * T;
      const z = (2 + r() * (g.th - 4)) * T;
      if ('#Tw^_*c'.includes(W.tileAt(x, z)) || at.some(p => Math.hypot(p[0] - x, p[1] - z) < 5.5)) continue;
      at.push([x, z]);
      const y = W.heightAt(x, z);
      const w = 2.7 + 1.1 * r();
      const ph = r();
      for (const [u, v] of [
        [-1, 0],
        [1, 0],
        [1, 1],
        [-1, 0],
        [1, 1],
        [-1, 1],
      ])
        V.push(x, y, z, u, v, w, ph);
    }
  };
  const exits = (b, zone) => {
    const V = [];
    const g = G.world.S;
    b.near = 1;
    b.group();
    (zone.exits || []).forEach((e, i) => {
      const x = (e.x + e.w / 2) * T;
      const z = (e.y + e.h / 2) * T;
      const dx = e.x <= 0 && e.h >= e.w ? -1 : e.x + e.w >= g.tw && e.h >= e.w ? 1 : 0;
      const dz = dx ? 0 : e.y <= 0 ? -1 : 1;
      const wide = ((dx ? e.h : e.w) * T) / 2;
      const open = !e.cond || (G.quests.conds[e.cond] ? !!G.quests.conds[e.cond]() : true);
      // 光の帳: 外へ少しずつずらした三枚
      for (let k = 0; k < 3; k++) {
        const o = 1.1 + k * 1.5;
        const w = wide * (1 + k * 0.22);
        const hh = 5.2 + k * 1.6;
        const cx = x + dx * o;
        const cz = z + dz * o;
        const y = Math.min(W.anyHeight(cx, cz), 0.3) - 0.3;
        const m = 8;
        for (let q = 0; q < m; q++) {
          const p = (t, v) => {
            const u = (t / m) * 2 - 1;
            return [
              cx + (dz ? u * w : dx * u * u * 0.9),
              y + v * hh,
              cz + (dx ? u * w : dz * u * u * 0.9),
              u,
              v,
              open ? 1 : 0,
              i * 0.37 + k * 0.21,
            ];
          };
          V.push(...p(q, 0), ...p(q + 1, 0), ...p(q + 1, 1), ...p(q, 0), ...p(q + 1, 1), ...p(q, 1));
        }
      }
    });
    beams(V);
    b.near = 0;
    veilBuf = V.length ? new Float32Array(V) : null;
  };

  let prog = null;
  let progD = null;
  let progV = null;
  let far = null;
  let near = null;
  let veil = null;
  let todo = null;
  // 着いたときは、出口なら土地の内側へ、そうでなければ土地の中心へ向く
  const faceIn = zone => {
    const p = G.player;
    if (!p || !X.camera.fresh) return; // 同じ土地の作り直し(門が開いた時など)では、見ている向きを変えない
    const g = G.world.S;
    const tx = p.x / 32;
    const ty = p.y / 32;
    let a = null;
    let best = 4.5;
    for (const e of zone.exits || []) {
      const dx = Math.max(e.x - tx, tx - e.x - e.w, 0);
      const dy = Math.max(e.y - ty, ty - e.y - e.h, 0);
      const d = Math.hypot(dx, dy);
      if (d >= best) continue;
      best = d;
      if (e.h >= e.w && e.x <= 0) a = 0;
      else if (e.h >= e.w && e.x + e.w >= g.tw) a = PI;
      else a = e.y <= 0 ? PI / 2 : -PI / 2;
    }
    // 土地がいちばん美しく見える向き(biomes.js の look)。出口からの向きと大きく違わなければ、こちらを採る
    const look = W.bio.look === undefined ? null : (W.bio.look * PI) / 180;
    if (look !== null && (a === null || Math.cos(look - a) > 0.6)) a = look;
    if (a === null) {
      const cx = g.tw / 2 - tx;
      const cy = g.th / 2 - ty;
      a = Math.hypot(cx, cy) < 3 ? -PI / 2 : Math.atan2(cy, cx); // 中心のすぐそばなら北
    }
    // 背後が壁や茂みなら、そこから始めない(記録の読み込みでは、どこに立っているか分からない)
    let top = -1;
    let pick = a;
    for (const o of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, PI]) {
      const r = X.camera.room(p.x / 20, p.y / 20, a + o) - Math.abs(o) * 0.25;
      if (r > top + 0.01) {
        top = r;
        pick = a + o;
      }
      if (r > 4.4) break;
    }
    a = pick;
    X.camera.snapBehind(a);
    if (!(G.Ending && G.Ending.active)) p.facing = a; // 主人公も、見える景色のほうを向いて立つ
  };
  const layer = {
    name: 'landmarks',
    order: 5,
    arrive: faceIn, // 先に作ってあった土地へ立った時(scene.js の adopt)
    init() {
      prog = X.program('landmark', VS, FS, { SHADOW_TAPS: 4 });
      progD = X.program('landmark-depth', VS, 'void main(){}', { DEPTH: 1 });
      progV = X.program('exit-veil', VS_V, FS_V);
      far = near = veil = null;
    },
    *prebuild(zone) {
      X.landmarks = [];
      const b = new Kit();
      for (const s of W.bio.set) {
        if (SET[s[0]]) SET[s[0]](b, s.slice(1));
        yield null;
      }
      exits(b, zone);
      b.endGroup();
      todo = b;
    },
    build(zone) {
      faceIn(zone);
      for (const m of [far, near]) if (m) m.mesh.dispose();
      if (veil) veil.dispose();
      far = near = veil = null;
      const make = o => (o.ix.length ? { mesh: X.mesh(todo.data(o)), groups: o.groups } : null);
      far = make(todo.F);
      near = make(todo.R);
      todo = null;
      if (veilBuf) {
        const n = veilBuf.length / 7;
        const p = new Float32Array(n * 3);
        const q = new Float32Array(n * 4);
        for (let i = 0; i < n; i++) {
          p.set(veilBuf.subarray(i * 7, i * 7 + 3), i * 3);
          q.set(veilBuf.subarray(i * 7 + 3, i * 7 + 7), i * 4);
        }
        veil = X.mesh({ attributes: { aPos: { data: p, size: 3 }, aNrm: { data: q, size: 4 } }, count: n });
        veilBuf = null;
      }
    },
    // 見えるまとまりだけを、続いていれば1回にまとめて描く。カメラと主人公の間に立つまとまりは、丸ごと薄れて消える
    parts(pass, o, max = 1e9, p = null) {
      let s = -1;
      let e = 0;
      for (const g of o.groups) {
        let see =
          pass.visible(g.x, g.y, g.z, g.r) && (max > 1e8 || Math.hypot(g.x - pass.cam[0], g.z - pass.cam[2]) - g.r < max);
        if (p) {
          const want = g.r < 12 && see && X.camera.inWay(g.x, g.y, g.z, (g.hi[0] - g.lo[0]) / 2, (g.hi[1] - g.lo[1]) / 2, (g.hi[2] - g.lo[2]) / 2) ? 1 : 0;
          const k = (g.gone = Math.max(0, Math.min(1, (g.gone || 0) + (want ? pass.dt * 5 : -pass.dt * 4))));
          if (k > 0 && see) {
            see = false;
            if (k < 0.97) {
              p.set('uGone', k);
              o.mesh.draw(undefined, g.start, g.count);
              p.set('uGone', 0);
            }
          }
        }
        if (see && s >= 0 && g.start === e) e = g.start + g.count;
        else {
          if (s >= 0) o.mesh.draw(undefined, s, e - s);
          s = -1;
          if (see) {
            s = g.start;
            e = g.start + g.count;
          }
        }
      }
      if (s >= 0) o.mesh.draw(undefined, s, e - s);
    },
    shadow(pass) {
      if (!near) return;
      X.gl.disable(X.gl.CULL_FACE);
      progD.use();
      layer.parts(pass, near, 46);
    },
    draw(pass) {
      X.gl.disable(X.gl.CULL_FACE);
      if (near) {
        prog.use().set('uNear', 1);
        prog.set('uGone', 0);
        layer.parts(pass, near, 1e9, prog);
      }
      if (far) {
        prog.use().set('uNear', 0);
        prog.set('uGone', 0);
        layer.parts(pass, far);
      }
    },
    transparent(pass) {
      if (!veil) return;
      const gl = X.gl;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      progV.use();
      veil.draw();
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    },
  };
  X.landmarks = [];
  X.layer(layer);
})();
