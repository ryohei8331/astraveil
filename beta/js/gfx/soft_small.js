'use strict';
// ASTRAVEIL フル3D: 透ける体・炎・溶けた岩・薄い膜。普通のモデルの一部(グループ)だけを、ここの材質で描く。
//   jelly … 後ろの景色を屈折させ、厚みのぶんだけ色を吸わせる。光は体を通りぬけて反対側に集まる
//   melt  … 不透明。流れる溶岩
//   flame … 上へほどける炎(半透明)
//   veil  … ひれ・傘などの薄い膜(半透明)
// 使い方: G.gfx.soft.mark(I, { shell: 'jelly' }, { r: 0.42 }) を setup で1回。
// ここが使えない環境(確認ページや準備の失敗)では何もしないので、その部品は焼いた色のまま不透明で描かれる。
(function () {
  const G = (window.G = window.G || {});
  const gfx = (G.gfx = G.gfx || {});
  const SKIN_F = 768; // 骨64本ぶん(3072 バイト。256 の倍数なので区切って束ねられる)
  const MAXN = 24; // 1画面に同時に出る数の上限
  const BIND = 5;

  // ======== シェーダ ========
  const VS = `
#include <frame>
#include <lighting>
layout(location=0) in vec3 aPos; layout(location=1) in vec4 aNrm; layout(location=2) in vec4 aCol; layout(location=3) in vec4 aMat;
layout(location=5) in uvec4 aJoint; layout(location=6) in vec4 aWeight;
layout(std140) uniform SoftSkin { vec4 uB[192]; };
uniform vec4 uBound, uBody, uWave; uniform vec4 uPalS[16];
out vec3 vP; out vec3 vN; out vec3 vC; out vec4 vM; out float vSh; out vec3 vL;
void main(){
  vec4 mx=vec4(0.),my=mx,mz=mx;
  for(int i=0;i<4;i++){ int j=int(aJoint[i])*3; float w=aWeight[i]; mx+=uB[j]*w; my+=uB[j+1]*w; mz+=uB[j+2]*w; }
  vec3 q=aPos*uBound.w+uBound.xyz, na=aNrm.xyz; vec4 q1=vec4(q,1.); vec3 p=vec3(dot(mx,q1),dot(my,q1),dot(mz,q1)); vec3 n=normalize(vec3(dot(mx.xyz,na),dot(my.xyz,na),dot(mz.xyz,na)));
  vL=q;
#ifdef FLAME
  // 根もと(aMat.x=0)は動かず、先(1)ほど大きくゆらぐ
  float k=aMat.x, t=uTime*uWave.y; vec2 u=vec2(q.x*1.3+q.z*.9+uWave.w,q.y*.75-t*.55);
  float a=textureLod(uNoise,u*.55,0.).g-.5, b=textureLod(uNoise,u*.55+vec2(.37,.11),0.).g-.5;
  p+=vec3(a,b*.5,-a*.6+b)*uWave.x*k*k; p+=n*(a+b)*uWave.x*.35*k;
#else
  float s1=sin(q.x*13.+uTime*uWave.y+uWave.w)+sin(q.y*17.-uTime*uWave.y*1.3)+sin(q.z*15.+uTime*uWave.y*.8);
  p+=n*s1*uWave.x;
#endif
  vP=p; vN=n; int s=int(aCol.a*255.+.5); vC=(s==0?vec3(1.):uPalS[s].rgb)*aCol.rgb*aCol.rgb*2.; vM=aMat;
  vSh=shadowAt(uBody.xyz+uKeyDir.xyz*uBody.w*1.7,vec3(0.,1.,0.))*cloudShadow(uBody.xz);
  gl_Position=uViewProj*vec4(p,1.);
}`;
  const FS_HEAD = `
#include <frame>
#include <lighting>
#include <dissolve>
#include <output>
in vec3 vP; in vec3 vN; in vec3 vC; in vec4 vM; in float vSh; in vec3 vL;
uniform vec4 uBody, uFlash, uGlowS, uWave, uOpt; uniform float uFade, uDim, uNear; // uDim: 目が暗さに慣れたぶん、光る物を抑える
float viewZ(float d){ return uProj[3][2]/(d*2.-1.+uProj[2][2]); }
// 消えかけ・カメラに近すぎる・主人公を隠している分の薄さ(models.js の体と同じ決まり)
float keepOf(){
  float k=uFade;
  if(uNear>0.) k=min(k,smoothstep(.40,1.15,distance(vP,uCamPos)));
  if(uNear>1.5) k=min(k,dissolveMask(vP));
  return k;
}
vec3 finish(vec3 c, float nv){
  c=mix(c,uFlash.rgb,uFlash.a);
  c+=uGlowS.rgb*(uGlowS.a+pow(1.-nv,3.)*(1.-uGlowS.a));
  return applyFog(c,vP);
}`;
  // uOpt: x=濃さ y=内側からの光 z=泡の量
  const FS_JELLY =
    FS_HEAD +
    `
uniform sampler2D uSceneCol; uniform highp sampler2D uSceneDepth; uniform vec4 uBub[7]; uniform vec3 uCore;
void main(){
  float kp=keepOf(); if(kp<.02) discard;
  vec3 Vv=uCamPos-vP; float D=length(Vv); vec3 V=Vv/D, N=normalize(vN);
  float rip=textureLod(uNoise,vL.xy*.62+vL.z*.41+uTime*.02,0.).r-.5; N=normalize(N+rip*.22*vec3(1.,.4,-1.));
  float nv=sat(dot(N,V)), R=uBody.w; vec3 L=uKeyDir.xyz;
  vec2 uv=gl_FragCoord.xy*uRes.zw; float zw=viewZ(gl_FragCoord.z);
  // 屈折: 面の傾きを画面の向きに直して、後ろの景色をずらして読む
  vec3 X=vec3(uView[0].x,uView[1].x,uView[2].x), Y=vec3(uView[0].y,uView[1].y,uView[2].y); vec2 sl=vec2(dot(N,X),dot(N,Y));
  float ch=2.*R*nv+.05*R; // 通りぬける長さ(丸い体の弦)
  float px=uProj[1][1]*.5/zw; vec2 of=-sl*R*px*vec2(uRes.y*uRes.z,1.);
  // 中の物はわずかに、外の景色は大きくずれて見える。別々に読み、ずらした先が手前や中の物なら体の色で埋める
#ifdef STAGE
  float inside=0., th=ch; vec3 bg=vec3(0.);
#else
  vec2 u1=uv+of*.16, u2=uv+of*.55*(1.-nv*.5); float z1=viewZ(textureLod(uSceneDepth,u1,0.).r)-zw, z2=viewZ(textureLod(uSceneDepth,u2,0.).r)-zw;
  float inside=smoothstep(-.012,.012,z1)*(1.-smoothstep(ch*.86,ch*.98,z1)), ok2=smoothstep(ch*.55,ch*.75,z2), ok1=smoothstep(-.01,.02,z1);
  vec3 b1=decodeColor(textureLod(uSceneCol,u1,0.).rgb), b2=decodeColor(textureLod(uSceneCol,u2,0.).rgb);
#endif
  vec3 amb=ambient(N); vec3 fill=vC*(amb+uKeyCol.rgb*vSh*.3)*.8;
#ifndef STAGE
  vec3 bg=mix(mix(mix(fill,b1,ok1*.6),b2,ok2),b1,inside); float th=mix(min(ch,max(max(z1,z2),0.)),max(z1,0.),inside); th=mix(ch,th,max(ok2,inside));
#endif
  vec3 col=vC/max(max(vC.r,vC.g),max(vC.b,.02));
  vec3 ab=-log(clamp(col*.93+.02,.03,.97))*uOpt.x/R; vec3 tr=exp(-ab*(th+.10*R));
  // 体の中で散る光: 日の当たる側から入り、反対側の内面に集まる
  float nl=dot(N,L);
  float sc=1.-exp(-(th+.12*R)*1.35*uOpt.x/R*.55);
  float foc=pow(sat(-nl*.62+.42),2.2)*1.9+.22+.5*sat(nl), through=pow(sat(dot(V,-L)*.5+.5),4.);
  vec3 key=uKeyCol.rgb*vSh;
  vec3 body=vC*(amb*.80+key*(foc*.55+through*.55)+lampLight(vP,-N,.6)+lampLight(vP,N,.4))*sc;
  // 芯の明かりが体ににじむ
  vec3 c3=uCore-vP; float cd=length(c3-V*dot(c3,V)); body+=vec3(1.,.74,.34)*uOpt.y*uDim*(exp(-cd*cd/(R*R*.09))*.8+exp(-cd*cd/(R*R*.025))*.7);
  vec3 c=bg*mix(tr,tr*.5+.5*col,.25*(1.-inside))+body;
  // 泡: 視線と小さな球の交わりを直接解く
  float fogB=1.;
  for(int i=0;i<7;i++){ vec4 b=uBub[i]; if(b.w<=0.) continue; vec3 o=b.xyz-vP; float t=dot(o,-V); if(t<-b.w||t>ch) continue; vec3 q=o+V*t; float d=length(q)/b.w; if(d<1.){ float rim=smoothstep(.55,.98,d)*(1.-smoothstep(.96,1.,d)*.4); vec3 bn=normalize(-q/b.w+V*sqrt(1.-d*d)*1.); float hl=smoothstep(.90,.985,dot(bn,normalize(L+vec3(0.,.5,0.)))); float at=exp(-t*1.4*uOpt.x/R*.5); c=mix(c,c*(.80+.10*(1.-d))+(amb+key*.45)*(rim*.55*col+hl*1.1),at*.85); } }
  // 表面: 空の映り込み・鋭い照り・大きな窓明かり
  vec3 Rf=reflect(-V,N); float fr=.035+.965*pow(1.-nv,5.);
  vec3 sky=mix(uAmbDn.rgb,skyBase(normalize(vec3(Rf.x,abs(Rf.y)+.06,Rf.z))),smoothstep(-.2,.25,Rf.y));
  c=mix(c,sky,fr*.62);
  vec3 H=normalize(L+V); float nh=sat(dot(N,H)); c+=key*(pow(nh,700.)*8.+pow(nh,70.)*.16)*step(0.,nl+.05);
  vec3 W=normalize(vec3(.34,.86,.38)+X*.25); c+=uAmbUp.rgb*smoothstep(.86,.97,dot(Rf,W))*.34;
  // ふちは縁取りのように明るく透ける
  float ed=pow(1.-nv,2.4); c+=vC*(amb*.55+key*.45)*ed*.75;
  c+=vC*vM.w*4.;
  c=finish(c,nv);
  float al=smoothstep(.0,.16,nv+fwidth(nv)*.5)*kp;
#ifdef STAGE
  outColor=encodeColor(c*al*1.25,al*clamp(1.-dot(tr,vec3(.34)),mix(.45,.80,smoothstep(.2,.8,nv)),.92)); // 中の物は体の色ごしに、やわらかく見せる
#else
  outColor=encodeColor(mix(decodeColor(textureLod(uSceneCol,uv,0.).rgb),c,al),1.);
#endif
}`;
  // uOpt: x=明るさ y=流れの速さ z=黒い皮の量
  const FS_MELT =
    FS_HEAD +
    `
void main(){
  float kp=keepOf(); if(kp<1. && ign(gl_FragCoord.xy)>=kp) discard;
  vec3 V=normalize(uCamPos-vP), N=normalize(vN); float nv=sat(dot(N,V)), t=uTime*uOpt.y;
  vec3 w=abs(N); w/=w.x+w.y+w.z; vec2 f=vec2(0.,t*.05);
  #define TX(o,s) (textureLod(uNoise,(vL.zy+f*s)*o,0.)*w.x+textureLod(uNoise,(vL.xz+f.yx*s)*o,0.)*w.y+textureLod(uNoise,(vL.xy+f*s)*o,0.)*w.z)
  vec4 a=TX(.85,1.), b=TX(2.1,-1.6);
  float h=a.r*.55+b.g*.45, vein=smoothstep(.30,.72,a.b*.6+b.b*.55);
  float heat=sat(.30+(h-.5)*2.1+vein*.30-uOpt.z*.35+(vM.x-.5)*.55-(1.-nv)*.12);
  vec3 c=mix(vec3(.10,.010,.004),vec3(.95,.13,.012),smoothstep(.05,.42,heat)); c=mix(c,vec3(1.30,.42,.035),smoothstep(.38,.74,heat)); c=mix(c,vec3(1.6,1.05,.30),smoothstep(.76,1.05,heat));
  c*=uOpt.x*mix(.7,1.25,vM.x)*mix(1.,uDim,.8);
  c+=vC*ambient(N)*.05; vec3 H=normalize(uKeyDir.xyz+V); c+=uKeyCol.rgb*vSh*pow(sat(dot(N,H)),60.)*.35;
  outColor=encodeColor(finish(c,nv),1.);
}`;
  // vM.x=根もと0→先1  uOpt: x=明るさ y=濃さ z=ふちの色の強さ
  const FS_FLAME =
    FS_HEAD +
    `
uniform highp sampler2D uSceneDepth; uniform vec3 uHot;
void main(){
  vec3 V=normalize(uCamPos-vP), N=normalize(vN); float nv=abs(dot(N,V)), k=vM.x, t=uTime*uWave.y;
  // 縦に長い炎の筋を2枚、違う速さで昇らせる
  float an=vL.x*.44+vL.z*.36; vec2 u=vec2(an+uWave.w,vL.y*.50-t*.40);
  float n1=textureLod(uNoise,u*vec2(1.6,.8),0.).r, n2=textureLod(uNoise,u*vec2(3.1,1.5)-vec2(.2,t*.24),0.).g, n=n1*.55+n2*.50;
  float core=smoothstep(.0,.90,nv);
  float a=core*(1.05-k*1.05)+(n-.52)*(.9+1.5*k); a=smoothstep(.0,.70,a)*(1.-smoothstep(.88,1.,k));
#ifndef STAGE
  float zs=viewZ(textureLod(uSceneDepth,gl_FragCoord.xy*uRes.zw,0.).r), zw=viewZ(gl_FragCoord.z); a*=smoothstep(0.,.10,zs-zw);
#endif
  float heat=sat(core*(.86-k*.9)+(n-.52)*2.3);
  // 外は深い色、筋は明るく、芯だけが白に近い
  vec3 c=vC*(.30+1.0*smoothstep(.05,.70,heat)); c=mix(c,uHot,smoothstep(.55,1.15,heat)*.8); c*=uOpt.x*uDim; c+=vC*pow(1.-nv,2.)*uOpt.z*uDim;
  c=mix(c,uFlash.rgb*1.5*uDim,uFlash.a); vec3 fd; vec3 e=fogExt(vP,fd); c*=e;
  float kp=keepOf(); a*=kp*kp; float ex=uOpt.y;
  outColor=encodeColor(c*a,a*ex);
}`;
  // vM.x=膜の濃さ(骨のあたりが1)  uOpt: x=濃さの倍率 y=発光の倍率
  const FS_VEIL =
    FS_HEAD +
    `
void main(){
  float kp=keepOf(); if(kp<.02) discard;
  vec3 V=normalize(uCamPos-vP), N=normalize(vN); if(!gl_FrontFacing) N=-N; float nv=sat(dot(N,V));
  Surface s=surface(vC,N); s.gloss=.45; s.rim=1.; s.trans=.9; vec3 c=shadeWith(s,vP,V,vSh);
  c+=vC*uKeyCol.rgb*vSh*pow(sat(dot(V,-uKeyDir.xyz)*.5+.5),3.)*.9;
  c+=vC*vM.w*4.*uOpt.y; float a=sat(mix(.20,.97,vM.x)*uOpt.x+pow(1.-nv,3.)*.30)*kp;
  c=finish(c,nv); outColor=encodeColor(c*a,a);
}`;

  const KIND = {
    jelly: { fs: FS_JELLY, defs: {}, pass: 2, wave: [0.0022, 2.6], opt: [1.25, 0.55, 1, 0] },
    melt: { fs: FS_MELT, defs: {}, pass: 1, wave: [0.003, 1.6], opt: [1.0, 1, 0.3, 0] },
    flame: { fs: FS_FLAME, defs: { FLAME: 1 }, pass: 2, wave: [0.30, 1.4], opt: [1.7, 0.8, 0.5, 0], blend: 1 },
    veil: { fs: FS_VEIL, defs: {}, pass: 2, wave: [0, 1], opt: [1, 1, 0, 0], blend: 1, two: 1 },
  };
  const soft = (gfx.soft = { on: false, err: null, list: [], mark, KIND, stats: { calls: 0, tris: 0 } });
  soft.dim = 1;
  let shadowPass = false;
  let frame = 0;
  // ゼリーは画面の写し(屈折用)が要る。いちばん軽い画質では使わず、焼いた色の不透明な体で出す
  // シェーダを訳し終えるまでは、焼いた色のまま描いてもらう(姿が消えることはない)
  const own = {};
  const has = kind => (own[kind] || (own[kind] = gfx.program('soft-' + kind, VS, KIND[kind].fs, KIND[kind].defs))).linked;
  const usable = kind => soft.on && !(soft.low && kind === 'jelly') && has(kind);
  const data = new Float32Array(SKIN_F * MAXN);
  const buf = { gl: null, h: null };

  // 骨の行列を受け取るたびに控えを取り、その場で「つぶれ・伸び」も加える
  function record(I) {
    const S = I.softS;
    if (S.frame === frame || soft.list.length >= MAXN) return;
    S.frame = frame;
    S.slot = soft.list.length;
    soft.list.push(I);
  }
  // ---- 体全体の変形(つぶれ・伸び・傾き)と、骨ごとの縦横別の伸び縮み ----
  // I.squash = [sx, sy, sz, 前への傾き, 横への傾き]。足もと(I.pos)を中心に、体の向きに沿ってかける
  function deform(I, out, o) {
    const W = I.world;
    const nb = I.model.nb;
    const nu = I.nu;
    if (nu) {
      const R = I.model.rest;
      for (let n = 0; n < nu.length; n++) {
        const b = nu[n];
        const m = b.i * 12;
        const k = b.i * 3;
        for (let r = 0; r < 3; r++) {
          const p = m + r * 4;
          // 骨の付け根を動かさないように、平行移動を直す
          W[p + 3] += W[p] * R[k] * (1 - b.x) + W[p + 1] * R[k + 1] * (1 - b.y) + W[p + 2] * R[k + 2] * (1 - b.z);
          W[p] *= b.x;
          W[p + 1] *= b.y;
          W[p + 2] *= b.z;
        }
      }
    }
    const q = I.squash;
    if (q) {
      const c = Math.cos(I.yaw);
      const s = Math.sin(I.yaw);
      const sx = q[0];
      const sy = q[1];
      const sz = q[2];
      // A = R(yaw)·(伸縮+せん断)·R(-yaw)
      const a00 = c * c * sx + s * s * sz;
      const a02 = -c * s * sx + s * c * sz;
      const a22 = s * s * sx + c * c * sz;
      const a01 = c * q[4] + s * q[3];
      const a21 = -s * q[4] + c * q[3];
      const px = I.pos[0];
      const py = I.pos[1] - (I.lift || 0);
      const pz = I.pos[2];
      for (let i = 0; i < nb; i++) {
        const m = i * 12;
        for (let k = 0; k < 4; k++) {
          const e = k === 3 ? 1 : 0;
          const x = W[m + k] - px * e;
          const y = W[m + 4 + k] - py * e;
          const z = W[m + 8 + k] - pz * e;
          W[m + k] = a00 * x + a01 * y + a02 * z + px * e;
          W[m + 4 + k] = sy * y + py * e;
          W[m + 8 + k] = a02 * x + a21 * y + a22 * z + pz * e;
        }
      }
    }
    if (out) out.set(W, o);
  }
  // 描画係が matrices を呼ぶ所に割り込む(1体につき1回だけ仕込む)
  function hook(I) {
    if (I.softHook) return;
    I.softHook = true;
    const base = I.matrices;
    I.matrices = function (out, o) {
      base.call(this, null, 0);
      deform(this, out, o || 0);
      if (this.softS) record(this);
    };
  }
  soft.hook = hook;

  function mark(I, groups, o) {
    o = o || {};
    hook(I);
    const parts = [];
    for (const p of I.model.parts) {
      const k = groups[p.name];
      if (!k) continue;
      const K = KIND[k];
      parts.push({ part: p, kind: k, opt: Float32Array.from((o.opt && o.opt[p.name]) || K.opt), wave: new Float32Array([...((o.wave && o.wave[p.name]) || K.wave), 0, (I.uid || 1) * 1.7]) });
      // 影には写し、本描画ではこちらが受け持つ
      let forced = false;
      Object.defineProperty(I.hide, p.name, {
        configurable: true,
        enumerable: true,
        get: () => forced || (usable(k) && !shadowPass),
        set: v => {
          forced = !!v;
        },
      });
      parts[parts.length - 1].hidden = () => forced;
    }
    I.softS = {
      parts,
      frame: -1,
      slot: 0,
      r: o.r || 0.4,
      center: I.model.id[o.center] || 0,
      core: o.core && I.model.id[o.core] !== undefined ? I.model.id[o.core] : 0,
      body: new Float32Array(4),
      corePos: new Float32Array(3),
      hot: new Float32Array(o.hot || [1, 1, 1]),
      bub: new Float32Array(28),
      bubbles: o.bubbles || 0,
      jelly: parts.some(p => p.kind === 'jelly'),
    };
    return I.softS;
  }

  // 泡: 体の中をゆっくり昇っては底からまた湧く
  function bubbles(I, S, t) {
    const w = I.wp;
    const c = S.center * 3;
    const r = S.r * I.scale;
    for (let i = 0; i < 7; i++) {
      if (i >= S.bubbles) {
        S.bub[i * 4 + 3] = 0;
        continue;
      }
      const h = i * 0.618 + (I.uid || 0) * 0.37;
      const sp = 0.10 + 0.07 * ((i * 0.37) % 1);
      const u = (t * sp + h) % 1;
      const a = h * 6.283 * 3.7;
      const q = (0.22 + 0.42 * ((i * 0.53 + 0.2) % 1)) * (1 - 0.45 * u);
      S.bub[i * 4] = w[c] + (Math.sin(a) * q + 0.03 * Math.sin(t * 2.1 + i)) * r;
      S.bub[i * 4 + 1] = w[c + 1] + (-0.45 + 1.05 * u) * r;
      S.bub[i * 4 + 2] = w[c + 2] + (Math.cos(a) * q + 0.03 * Math.cos(t * 1.7 + i)) * r;
      S.bub[i * 4 + 3] = r * (0.045 + 0.055 * ((i * 0.71) % 1)) * Math.min(1, u * 8) * Math.min(1, (1 - u) * 6);
    }
  }

  function upload() {
    const gl = gfx.gl;
    // GL に聞く関数(isBuffer など)は毎コマ呼ばない。GPU の返事を待つ間、ゲームごと止まる
    if (buf.gl !== gl || buf.gen !== gfx.gen) {
      buf.gl = gl;
      buf.gen = gfx.gen;
      buf.h = gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER, buf.h);
      gl.bufferData(gl.UNIFORM_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    }
    const n = soft.list.length;
    for (let i = 0; i < n; i++) {
      const I = soft.list[i];
      const S = I.softS;
      data.set(I.world, i * SKIN_F);
      const c = S.center * 3;
      S.body[0] = I.wp[c];
      S.body[1] = I.wp[c + 1];
      S.body[2] = I.wp[c + 2];
      S.body[3] = S.r * I.scale;
      const k = S.core * 3;
      S.corePos[0] = I.wp[k];
      S.corePos[1] = I.wp[k + 1];
      S.corePos[2] = I.wp[k + 2];
      if (S.bubbles) bubbles(I, S, gfx.env ? gfx.env.t || 0 : 0);
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, buf.h);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, data, 0, n * SKIN_F);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);
  }
  const progs = {};
  let alone = false; // メニューの舞台で描いている間
  function program(kind) {
    const K = KIND[kind];
    const p = alone ? gfx.program('soft-' + kind + '-stage', VS, K.fs, { ...K.defs, STAGE: 1 }) : gfx.program('soft-' + kind, VS, K.fs, K.defs);
    p.use();
    const slot = alone ? kind + '-stage' : kind;
    if (!gfx.BLOCKS && progs[slot] !== p.h) {
      const gl = gfx.gl;
      const b = gl.getUniformBlockIndex(p.h, 'SoftSkin');
      if (b !== gl.INVALID_INDEX) gl.uniformBlockBinding(p.h, b, BIND);
      progs[slot] = p.h;
    }
    return p;
  }
  // 遠い順に描く(半透明どうしの重なりのため)
  const order = [];
  const far = (a, b) => b.softS.z - a.softS.z;
  function draw(passNo) {
    const L = soft.list;
    if (!L.length) return;
    const gl = gfx.gl;
    if (gfx.resetState) gfx.resetState();
    if (soft.up !== frame) {
      upload();
      soft.up = frame;
    }
    const cam = gfx.camera.pos;
    order.length = 0;
    for (let i = 0; i < L.length; i++) {
      const S = L[i].softS;
      S.z = Math.hypot(S.body[0] - cam[0], S.body[1] - cam[1], S.body[2] - cam[2]);
      order.push(L[i]);
    }
    order.sort(far);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    let cur = null;
    let P = null;
    for (let n = 0; n < order.length; n++) {
      const I = order[n];
      const S = I.softS;
      if (I.fade <= 0.01) continue;
      for (let j = 0; j < S.parts.length; j++) {
        const q = S.parts[j];
        const K = KIND[q.kind];
        if (K.pass !== passNo || !usable(q.kind) || q.hidden() || !q.part.vao) continue;
        if (cur !== q.kind) {
          cur = q.kind;
          P = program(cur);
          if (K.blend || alone) {
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
            gl.depthMask(false);
          } else {
            gl.disable(gl.BLEND);
            gl.depthMask(true);
          }
          if (K.two) gl.disable(gl.CULL_FACE);
          else gl.enable(gl.CULL_FACE);
          if (cur === 'jelly' && !alone) P.tex('uSceneCol', gfx.scene.copyTex);
        }
        gl.bindBufferRange(gl.UNIFORM_BUFFER, BIND, buf.h, S.slot * SKIN_F * 4, SKIN_F * 4);
        // 遠い体は簡略形で描く(models.js の選び方と同じ)
        const lo = q.part.lods;
        const g = (lo && ((I.lod > 1 && lo[1]) || (I.lod > 0 && (lo[0] || lo[1])))) || q.part;
        if (!g.vao) continue;
        P.set('uBound', g.bound);
        P.set('uBody', S.body);
        P.set('uWave', q.wave);
        P.set('uOpt', q.opt);
        P.set('uPalS', I.pal);
        P.set('uFlash', I.flash);
        P.set('uGlowS', I.glow);
        P.set('uFade', I.fade);
        P.set('uDim', soft.dim);
        P.set('uNear', I.near || 0);
        if (cur === 'jelly') {
          P.set('uBub', S.bub);
          P.set('uCore', S.corePos);
        }
        if (cur === 'flame') P.set('uHot', S.hot);
        gl.bindVertexArray(g.vao);
        gl.drawElements(gl.TRIANGLES, g.count, g.itype, 0);
        soft.stats.calls++;
        soft.stats.tris += g.count / 3;
        if (gfx.stats) {
          gfx.stats.calls++;
          gfx.stats.tris += g.count / 3;
        }
      }
    }
    gl.bindVertexArray(null);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, BIND, null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    if (gfx.resetState) gfx.resetState();
  }
  function safe(fn, a) {
    if (soft.err) return;
    try {
      fn(a);
    } catch (e) {
      // 失敗したら以後は使わず、焼いた色のまま描いてもらう
      soft.err = String((e && e.stack) || e).slice(0, 900);
      soft.on = false;
      console.warn('soft_small:', soft.err);
      if (gfx.resetState) gfx.resetState();
    }
  }
  // メニューの舞台(stage.js)で1体だけ描く。画面の写しも奥行きも無い所なので、透ける分はアルファで残す
  soft.solo = I => {
    if (!I.softS || !soft.on) return;
    const keep = soft.list.slice();
    const slot = I.softS.slot;
    soft.list.length = 0;
    soft.list.push(I);
    I.softS.slot = 0;
    soft.up = -1;
    alone = true;
    safe(draw, 1);
    safe(draw, 2);
    alone = false;
    soft.list.length = 0;
    soft.list.push(...keep);
    I.softS.slot = slot;
    soft.up = -1;
  };
  soft.casting = v => {
    shadowPass = v;
  };
  if (gfx.layer) {
    // 役者より先に呼ばれて、いま影を描いているのかどうかを覚える
    gfx.layer({
      name: 'soft-first',
      order: 1,
      update() {
        frame++;
        soft.list.length = 0;
        soft.stats.calls = soft.stats.tris = 0;
        soft.on = !soft.err;
        soft.low = !!gfx.quality && gfx.quality.level === 0;
        const ex = (gfx.env && gfx.env.exposure) || 1;
        soft.dim = Math.min(1.15, Math.pow(1 / Math.max(ex, 0.3), 0.9));
        shadowPass = false;
      },
      shadow() {
        shadowPass = true;
      },
      draw() {
        shadowPass = false;
      },
    });
    // 役者のあと。溶岩は不透明の中で、残りは半透明の番で描く(水面 60 のあと)
    const layer = {
      name: 'soft',
      order: 72,
      // シェーダーは題名画面の裏で並行してコンパイルさせておく(初めて出会った瞬間に止まらないように)
      init() {
        for (const k of Object.keys(KIND)) gfx.program('soft-' + k, VS, KIND[k].fs, KIND[k].defs);
      },
      draw() {
        safe(draw, 1);
      },
      transparent() {
        safe(draw, 2);
      },
    };
    Object.defineProperty(layer, 'needsColor', {
      get: () => usable('jelly') && soft.list.some(I => I.softS.jelly),
    });
    gfx.layer(layer);
  }
})();
