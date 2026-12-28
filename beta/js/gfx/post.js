'use strict';
// ASTRAVEIL フル3D: 画面全体の仕上げ。HDRのまま 光芒 → にじみ → 露出・階調 → 色味 → 周辺。
(() => {
  const X = G.gfx;
  let W = 0,
    H = 0,
    chain = [],
    shaft = null,
    shaft2 = null,
    pDown,
    pUp,
    pComp,
    pShaft,
    pBlur,
    fmt = 'rgba16f';
  const FS_DOWN = `
#include <output>
in vec2 vUV; uniform sampler2D uT; uniform vec4 uP; // xy テクセル z しきい値 w 初回
vec3 s(vec2 o){ vec3 c=textureLod(uT,vUV+o*uP.xy,0.).rgb; return uP.w>.5?decodeColor(c):c; }
void main(){
  vec3 a=s(vec2(0.)), b=s(vec2(-1.,-1.)),c=s(vec2(1.,-1.)),d=s(vec2(-1.,1.)),e=s(vec2(1.,1.));
  if(uP.w>.5){ // 火花のような一点を抑える
    vec4 l=1./(1.+vec4(dot(b,vec3(.33)),dot(c,vec3(.33)),dot(d,vec3(.33)),dot(e,vec3(.33)))); vec3 q=(b*l.x+c*l.y+d*l.z+e*l.w)/dot(l,vec4(1.));
    float m=max(q.r,max(q.g,q.b)); float k=max(m-uP.z,0.); k=min(k,m*.9)/max(m,1e-3); outColor=vec4(min(q*(k+.035),vec3(6.)),1.); return; }
  outColor=vec4(a*.5+(b+c+d+e)*.125,1.);
}`;
  const FS_UP = `
in vec2 vUV; uniform sampler2D uT; uniform vec4 uP;
void main(){ vec2 o=uP.xy; vec3 c=textureLod(uT,vUV,0.).rgb*4.;
  c+=(textureLod(uT,vUV+vec2(o.x,0.),0.).rgb+textureLod(uT,vUV-vec2(o.x,0.),0.).rgb+textureLod(uT,vUV+vec2(0.,o.y),0.).rgb+textureLod(uT,vUV-vec2(0.,o.y),0.).rgb)*2.;
  c+=textureLod(uT,vUV+o,0.).rgb+textureLod(uT,vUV-o,0.).rgb+textureLod(uT,vUV+vec2(o.x,-o.y),0.).rgb+textureLod(uT,vUV+vec2(-o.x,o.y),0.).rgb;
  outColor=vec4(c/16.*uP.z,1.); }`;
  // 光芒: 影地図の中を視線に沿って進み、日の当たる空気だけを光らせる(1/4解像度)
  const FS_SHAFT = `
#include <frame>
#include <util>
#include <sky>
#include <shadow>
in vec2 vUV; uniform highp sampler2D uSceneDepth; uniform float uAmt;
void main(){
  float z=textureLod(uSceneDepth,vUV,0.).r; vec4 w=uInvViewProj*vec4(vUV*2.-1.,z*2.-1.,1.); vec3 P=w.xyz/w.w, v=P-uCamPos; float D=length(v); vec3 d=v/D;
  const int N=14; float far=min(D,uShadowP.w*1.6); float ds=far/float(N), t=ds*ign(gl_FragCoord.xy), lit=0.,tot=0.;
  for(int i=0;i<N;i++){ vec3 p=uCamPos+d*t; vec4 s=uShadowVP*vec4(p,1.); vec3 c=s.xyz*.5+.5; float hh=exp(-max(p.y,0.)*.10);
    float in1=step(abs(s.x),.98)*step(abs(s.y),.98)*step(c.z,1.); lit+=mix(1.,textureLod(uShadowMap,c,0.),in1)*hh; tot+=1.; t+=ds; }
  float s=max(dot(d,uKeyDir.xyz),0.); float ph=.10+.55*pow(s,4.)+1.4*pow(s,28.);
  outColor=vec4(uKeyCol.rgb*(lit/tot)*ph*uAmt*(1.-exp(-far*.035)),1.);
}`;
  const FS_BLUR = `
#include <util>
in vec2 vUV; uniform sampler2D uT; uniform vec4 uP; uniform highp sampler2D uSceneDepth; 
float lz(vec2 u){ float z=textureLod(uSceneDepth,u,0.).r; return .1*2./(1.0002-z); }
void main(){ float z0=lz(vUV); vec3 c=vec3(0.); float w=0.; for(int y=-1;y<=2;y++)for(int x=-1;x<=2;x++){ vec2 u=vUV+(vec2(x,y)-.5)*uP.xy; float k=exp(-abs(lz(u)-z0)/(z0*.10+.05)); c+=textureLod(uT,u,0.).rgb*k; w+=k; } outColor=vec4(c/max(w,1e-3),1.); }`;
  const FS_COMP = `
#include <frame>
#include <util>
#include <output>
in vec2 vUV; uniform sampler2D uScene, uBloom, uShaft; uniform vec4 uP, uG; uniform vec3 uSh, uHi; // uP: bloom, shaft, 鮮鋭, 彩度
// GT系の階調曲線: 中間は素直に、肩だけ柔らかく
vec3 curve(vec3 x){ const float P=1.,a=1.,m=.24,l=.42,c=1.18,b=.0; float l0=((P-m)*l)/a,S0=m+l0,S1=m+a*l0,C2=(a*P)/(P-S1); 
  vec3 w0=1.-smoothstep(0.,m,x), w2=step(m+l0,x), w1=1.-w0-w2; vec3 T=m*pow(x/m,vec3(c))+b, S=P-(P-S1)*exp(-(C2*(x-S0)/P)), L=m+a*(x-m); return T*w0+L*w1+S*w2; }
vec3 smp(vec2 u){ return decodeColor(textureLod(uScene,u,0.).rgb); }
float tl(vec3 x){ float l=luma(x); return sqrt(l/(1.+l)); } // 目で見た明るさに近い目盛り
void main(){
  vec3 c=smp(vUV);
#ifdef FXAA
  // 輪郭のならし。明るさの差のある向きへ沿って混ぜ、行き過ぎた色(まわりの4点より明るい・暗い)は使わない
  { vec2 r=uRes.zw; vec3 p0=smp(vUV+vec2(-r.x,-r.y)),p1=smp(vUV+vec2(r.x,-r.y)),p2=smp(vUV+vec2(-r.x,r.y)),p3=smp(vUV+r);
    float m=tl(c),a=tl(p0),b=tl(p1),d=tl(p2),e=tl(p3), lo=min(m,min(min(a,b),min(d,e))), hi=max(m,max(max(a,b),max(d,e)));
    float l4=min(min(a,b),min(d,e)), h4=max(max(a,b),max(d,e)); if(m<l4||m>h4) c=mix(c,(p0+p1+p2+p3)*.25,.55*smoothstep(.0,.06,max(l4-m,m-h4))); // 1画素だけの点と細い線をやわらげる
    if(hi-lo>.045){ vec2 g=vec2(-((a+b)-(d+e)),(a+d)-(b+e)); g=clamp(g/(min(abs(g.x),abs(g.y))+max((a+b+d+e)*.03,.008)),-6.,6.)*r;
      vec3 A=.5*(smp(vUV+g*.1667)+smp(vUV-g*.1667)), B=A*.5+.25*(smp(vUV+g*.5)+smp(vUV-g*.5)); float lb=tl(B); c=lb<lo||lb>hi?A:B; } }
#else
  if(uP.z>0.){ vec2 r=uRes.zw; vec3 n=smp(vUV+vec2(r.x,0.)),s=smp(vUV-vec2(r.x,0.)),e=smp(vUV+vec2(0.,r.y)),w=smp(vUV-vec2(0.,r.y)); vec3 q=(n+s+e+w)*.25; vec3 sh=(c-q)*uP.z; c=max(c+clamp(sh,-c*.35,c*.35+.02),0.); }
#endif
  vec3 bl=textureLod(uBloom,vUV,0.).rgb;
  c+=textureLod(uShaft,vUV,0.).rgb*uP.y;
  c=c+bl*uP.x;
  c*=uMisc.z;
  vec2 q=vUV-.5; c*=1.-dot(q,q)*(.34+uG.y); // 周辺減光
  // 輝度と色で曲線を半分ずつ: 明るい色が白く飛びにくい
  float L=max(luma(c),1e-4); vec3 a=curve(c), b=c*(curve(vec3(L)).x/L); b=mix(b,vec3(luma(b)),smoothstep(.75,1.6,max(b.r,max(b.g,b.b)))*.6); c=mix(a,min(b,vec3(1.)),.38);
  L=luma(c); c=mix(vec3(L),c,uP.w*(1.+.10*(1.-L)));
  c*=mix(uSh,uHi,smoothstep(.05,.75,L));
  c=pow(max(c,0.),vec3(1./2.2));
  c=mix(c,c*c*(3.-2.*c),(uG.x-1.)*2.2+.10);
  c+=(hash12(gl_FragCoord.xy+fract(uTime)*61.)-.5)/255.;
  outColor=vec4(c,1.);
}`;
  const post = (X.post = {
    // msaa: この端末で使うほうの仕上げ。もう一方は手すきに訳す(段が変わった時に引っかからない)
    init(msaa = true) {
      const d = {};
      fmt = X.caps.floatRT ? 'r11g11b10f' : X.caps.half ? 'rgba16f' : 'rgba8';
      W = H = 0;
      chain = [];
      shaft = shaft2 = null;
      pDown = X.program('bloom-down', X.fsVS, FS_DOWN, d);
      pUp = X.program('bloom-up', X.fsVS, FS_UP);
      pShaft = X.program('shaft', X.fsVS, FS_SHAFT, { SHADOW_TAPS: 4 });
      pBlur = X.program('shaft-blur', X.fsVS, FS_BLUR);
      this.comp(!msaa);
      pComp.idle = true;
      this.comp(msaa);
      pComp.idle = false;
    },
    comp(msaa) {
      const d = {};
      if (!msaa) d.FXAA = 1;
      pComp = X.program('composite', X.fsVS, FS_COMP, d);
    },
    resize(w, h) {
      if (w === W && h === H) return;
      W = w;
      H = h;
      for (const t of chain) t.dispose();
      chain = [];
      if (shaft) {
        shaft.dispose();
        shaft2.dispose();
      }
      let a = w >> 1,
        b = h >> 1;
      for (let i = 0; i < 6 && Math.min(a, b) > 6; i++) {
        chain.push(X.target(a, b, { format: fmt }));
        a >>= 1;
        b >>= 1;
      }
      shaft = X.target(Math.max(1, w >> 2), Math.max(1, h >> 2), { format: fmt });
      shaft2 = X.target(Math.max(1, w >> 2), Math.max(1, h >> 2), { format: fmt });
    },
    // src: 解決済みHDR色, outW/outH: 画面の実画素
    // 全面を塗り替える描画先は、前の中身を読み戻させない
    fresh(t) {
      t.bind();
      X.gl.invalidateFramebuffer(X.gl.FRAMEBUFFER, [X.gl.COLOR_ATTACHMENT0]);
    },
    run(src, outW, outH, q) {
      const gl = X.gl,
        e = X.env;
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(false);
      const bloom = q.bloom && pDown.got && pUp.got; // まだ訳している途中なら、にじみ無しで始める
      if (bloom) {
        pDown.use();
        for (let i = 0; i < chain.length; i++) {
          const s = i ? chain[i - 1].tex : src;
          this.fresh(chain[i]);
          pDown.tex('uT', s);
          pDown.set('uP', 1 / s.w, 1 / s.hgt, 1.15 / Math.max(e.exposure, 0.5), i ? 0 : 1);
          X.drawFS();
        }
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        pUp.use();
        for (let i = chain.length - 1; i > 0; i--) {
          const s = chain[i].tex;
          chain[i - 1].bind();
          pUp.tex('uT', s);
          pUp.set('uP', 1.1 / s.w, 1.1 / s.hgt, 0.82, 0);
          X.drawFS();
        }
        gl.disable(gl.BLEND);
      } else {
        chain[0].bind();
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      const amt = q.shafts && pShaft.got && pBlur.got
        ? (e.closed ? 0.1 : 0.075 + 0.1 * e.cur.gw) *
          (1 + 2.2 * (e.cur.mist || 0)) *
          (1 - 0.7 * (e.grey || 0)) *
          (e.shaftK === undefined ? 1 : e.shaftK)
        : 0;
      if (amt > 0) {
        this.fresh(shaft);
        pShaft.use();
        pShaft.set('uAmt', amt);
        X.drawFS();
        this.fresh(shaft2);
        pBlur.use();
        pBlur.tex('uT', shaft.tex);
        pBlur.set('uP', 1 / shaft.w, 1 / shaft.h, 0, 0);
        X.drawFS();
      } else {
        shaft2.bind();
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      this.due = null;
      // 何拍に1枚の時は、画面に出す最後のひと塗りを、次の絵の直前の拍まで取っておく(pace.js の skip が show を呼ぶ)。
      // 仕事が1拍に間に合ったり間に合わなかったりしても、画面に出る間隔は、いつも同じになる
      const last = () => this.last(src, outW, outH, q, bloom, amt);
      if (X.pace && X.pace.hold) {
        this.due = last;
        gl.flush(); // 絵の仕事は、待たずに始めさせる
      } else last();
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
    },
    due: null,
    show() {
      const f = this.due;
      this.due = null;
      if (f && X.ok && !X.lost) {
        f();
        X.gl.depthMask(true);
        X.gl.enable(X.gl.DEPTH_TEST);
      }
    },
    // 画面に出す、最後のひと塗り
    last(src, outW, outH, q, bloom, amt) {
      const gl = X.gl,
        e = X.env;
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, outW, outH);
      pComp.use();
      pComp.tex('uScene', src);
      pComp.tex('uBloom', chain[0].tex);
      pComp.tex('uShaft', shaft2.tex);
      const fo = X.camera.focus || 0; // 見切り: まわりの色が引き、縁が暗くなる
      pComp.set('uP', bloom ? 0.16 : 0, amt > 0 ? 1 : 0, q.sharpen, e.cur.sat * (1 - 0.5 * fo));
      pComp.set('uG', e.cur.con, 0.9 * fo, 0, 0);
      pComp.set('uSh', e.cur.sh);
      pComp.set('uHi', e.cur.hi);
      X.drawFS();
    },
  });
})();
