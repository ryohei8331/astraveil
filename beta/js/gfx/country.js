'use strict';
// ASTRAVEIL フル3D: 遠くの国。小さな地図のまわりに、谷・湖・森・町の畑・雪山まで続く半径 3.9km の風景を作る。
// 地形は「角度 × 距離(対数)」の極座標テクスチャに GPU で焼き(1枚目=高さ、2枚目=法線と材質)、CPU にも読み戻す。
// 描く網(メッシュ)と、樹や目印を置くときの高さ(C.heightAt)は同じ頂点を使うので、樹が宙に浮かない。
(() => {
  const X = G.gfx;
  const R0 = 10;
  const R1 = 3950;
  const LN = Math.log(R1 / R0);
  const TW = 2048;
  const TH = 512;
  const HMIN = -260;
  const HRANGE = 1700;
  // 内帯(角 256)と外帯(角 768)。距離の刻みは等比
  const SEG0 = 256;
  const SEG1 = 768;
  const IN = { st: 2.2, g: 1.11, n: 25 };
  const OUT = { g: 1.09, n: 29 };
  const SEC = 16;
  const PI2 = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const C = (X.country = { ready: false, cx: 0, cz: 0, lakeY: -9999 });

  X.chunks.country = `
uniform vec4 uCtr; // 中心xz, 湖面, 雪線
const float CR0=${R0}.0, CLN=${LN.toFixed(6)}, CHM=${HMIN}.0, CHR=${HRANGE}.0;
vec2 polPos(vec2 u){ float a=(u.x-.5)*6.2831853, r=CR0*exp(u.y*CLN); return uCtr.xy+vec2(cos(a),sin(a))*r; }
float unpH(vec4 t){ return (floor(t.r*255.+.5)*256.+floor(t.g*255.+.5))/65535.*CHR+CHM; }
`;

  // ---- 1枚目: 高さ ----
  const FS_H = `
#include <util>
#include <country>
in vec2 vUV;
uniform vec4 uRect,uP0,uP1,uP2,uLake,uP3; uniform vec4 uPeak[2]; uniform float uSeed; uniform int uZ; // uZ: いつも0(shade.js の TILE_NOISE を参照)
// uRect: 地図の幅,奥行 / uP0: 落差,幅,小丘,大丘 / uP1: 山の高さ,始まり,終わり / uP2: 山の向きxz,偏り / uLake: 中心xz,半径 / uP3: 段丘,海
vec3 nd(vec2 p){ vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.); float a=hash12(i+uSeed),b=hash12(i+uSeed+vec2(1,0)),c=hash12(i+uSeed+vec2(0,1)),d=hash12(i+uSeed+vec2(1,1)); return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y,du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx)); }
vec2 rm(vec2 p){ return vec2(1.6*p.x-1.2*p.y,1.2*p.x+1.6*p.y); } // 回して広げる
float fb(vec2 p,int o){ float s=0.,a=.5; for(int i=0;i<o+uZ;i++){ s+=nd(p).x*a; a*=.5; p=rm(p)+3.1; } return s; }
// 傾きがきつい所ほど細かい凹凸を抑える雑音。雨に削られた谷と尾根になる
float ero(vec2 p,int o){ float a=0.,b=1.; vec2 d=vec2(0.); for(int i=0;i<o+uZ;i++){ vec3 n=nd(p); d+=n.yz; a+=b*n.x/(1.+dot(d,d)); b*=.5; p=rm(p); } return a; }
float rdg(vec2 p,int o){ float s=0.,a=.55,w=1.; for(int i=0;i<o+uZ;i++){ float n=1.-abs(nd(p).x*2.-1.); n*=n*w; s+=n*a; w=sat(n*1.7); a*=.5; p=rm(p)+1.7; } return s; }
void main(){
  vec2 p=polPos(vUV); float d=length(max(max(-p,p-uRect.xy),0.)), r=length(p-uCtr.xy);
  float y=-uP0.x*smoothstep(1.5,uP0.y,d);
  float a=smoothstep(14.,150.,d);
  y+=(fb(p*.0072,5)-.47)*2.*uP0.z*a*(.6+.4*smoothstep(100.,400.,d))+(fb(p*.031,3)-.44)*3.4*smoothstep(8.,40.,d)*min(uP0.z*.1,1.);
  float big=smoothstep(170.,900.,d); if(big>0.) y+=(ero(p*.0021+4.,7)-.42)*uP0.w*2.*big;
  vec2 dir=normalize(p-uCtr.xy+1e-3);
  float side=.42+.58*smoothstep(-.35,.75,dot(dir,normalize(uP2.xy+1e-4))*uP2.z*2.+(fb(dir*2.1+7.,3)-.47)*2.4);
  float mt=smoothstep(uP1.y,uP1.z,r);
  if(mt>0.&&uP1.x>0.){ float e=ero(p*.00105+uSeed*.13,8), q=rdg(p*.00072+1.3,6); y+=mt*uP1.x*side*(.10+.80*pow(sat(e*.78),1.35)+.72*q*q); }
  for(int i=0;i<2+uZ;i++){ vec4 k=uPeak[i]; if(k.w<=0.) continue; float q=distance(p,uCtr.xy+k.xy)/k.w; if(q<1.) y+=k.z*pow(1.-q,1.5)*(.62+.72*rdg(p*.0024+9.,6)); }
  if(uP3.x>0.){ // 段丘: 崖と棚が交互に重なる
    float st=26., w=(fb(p*.006+3.,4)-.47)*22.; float q=(y+w)/st, f=fract(q); y=mix(y,(floor(q)+smoothstep(.55,.95,f)*.86+f*.14)*st-w,uP3.x*smoothstep(26.,90.,d)*smoothstep(.36,.56,fb(p*.0043+11.,3))); }
  if(uLake.z>0.){ vec2 q=(p-uCtr.xy-uLake.xy)/uLake.zw; float l=smoothstep(1.35,.75,length(q)+(fb(p*.012,4)-.47)*.9)*smoothstep(12.,45.,d); y=mix(y,uCtr.z-5.,l); }
  if(uP3.y>.5){ float so=smoothstep(-30.,20.,p.y-(uCtr.y+6.)); y=mix(y+8.*smoothstep(3.,60.,d),-7.*smoothstep(0.,26.,d)-9.*smoothstep(40.,300.,d),so); }
  float q=floor(sat((y-CHM)/CHR)*65535.+.5); outColor=vec4(floor(q/256.)/255.,mod(q,256.)/255.,0.,1.);
}`;
  // ---- 2枚目: 法線xz と 森・道・湖・くぼみ ----
  const FS_M = `
#include <util>
#include <country>
in vec2 vUV; uniform sampler2D uH; uniform vec4 uRect,uP1,uMix; uniform vec4 uRoads[4]; uniform float uSeed;
layout(location=1) out vec4 oM;
float H(ivec2 c){ c.x=(c.x+${TW})%${TW}; c.y=clamp(c.y,0,${TH - 1}); return unpH(texelFetch(uH,c,0)); }
float vn(vec2 p){ vec2 i=floor(p),f=p-i; f=f*f*(3.-2.*f); return mix(mix(hash12(i+uSeed),hash12(i+uSeed+vec2(1,0)),f.x),mix(hash12(i+uSeed+vec2(0,1)),hash12(i+uSeed+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ return vn(p)*.5+vn(p*2.03+3.1)*.27+vn(p*4.1+1.7)*.15+vn(p*8.3+5.)*.08; }
float road(vec2 p){ float m=1e3; for(int i=0;i<4;i++){ vec4 r=uRoads[i]; if(r.w<0.) continue; vec2 d=vec2(cos(r.z),sin(r.z)), q=p-r.xy; float t=dot(q,d),l=dot(q,vec2(-d.y,d.x)); if(t<0.) continue; float me=11.*sin(t*.019+r.w)*smoothstep(24.,90.,t); m=min(m,abs(l-me)-1.2-smoothstep(0.,60.,t)*.8+max(0.,t-900.)*.2); } return m; }
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy); vec2 p=polPos(vUV), q=p-uCtr.xy; float r=length(q); vec2 er=q/r, et=vec2(-er.y,er.x);
  float da=6.2831853/${TW}.*r, dr=CLN/${TH}.*r; int ka=int(clamp(ceil(dr/da*.5),1.,4.));
  float y=H(c), gt=(H(c+ivec2(ka,0))-H(c-ivec2(ka,0)))/(2.*da*float(ka)), gr=(H(c+ivec2(0,1))-H(c-ivec2(0,1)))/(2.*dr);
  vec2 g=et*gt+er*gr; float lk=step(y,uCtr.z); if(lk>.5) g=vec2(0.); vec3 n=normalize(vec3(-g.x,1.,-g.y));
  float av=(H(c+ivec2(ka*7,0))+H(c-ivec2(ka*7,0))+H(c+ivec2(0,7))+H(c-ivec2(0,7)))*.25; float cav=sat(.62+(y-av)/(dr*7.)*.55);
  float d=length(max(max(-p,p-uRect.xy),0.)), rd=road(p);
  float f=fb(p*.0055+9.)*.64+fb(p*.022+2.)*.36; float lim=.63-uMix.x*.34;
  float fo=smoothstep(lim,lim+.07,f)*smoothstep(.46,.32,1.-n.y)*smoothstep(3.,10.,rd)*(1.-lk)*smoothstep(uCtr.w*1.05,uCtr.w*.70,y)*smoothstep(uCtr.z+.5,uCtr.z+4.,y)*step(.001,uMix.x);
  vec4 m=vec4(fo,1.-smoothstep(-.4,1.1,rd+(vn(p*.7)-.5)*1.4),lk,cav); vec4 h=vec4(hash12(gl_FragCoord.xy+.5),hash12(gl_FragCoord.xy+37.5),.5,hash12(gl_FragCoord.xy+91.5));
  outColor=vec4(n.x*.5+.5,n.z*.5+.5,0.,1.); oM=floor(clamp(m,0.,1.)*15.+mix(vec4(.02),vec4(.98),h))/15.;
}`;

  const VS = `
#include <frame>
#include <cut>
in vec3 aPos; in vec2 aUV; out vec3 vP; out vec2 vT;
void main(){ vP=vec3(aPos.x,cutY(aPos.xz,aPos.y),aPos.z); vT=aUV; gl_Position=uViewProj*vec4(vP,1.); }`;
  const FS = `
#include <frame>
#include <lighting>
#include <ground>
#include <skymap>
#include <output>
#include <country>
in vec3 vP; in vec2 vT; uniform sampler2D uCN,uCM; uniform vec3 uRockC;
void main(){
  vec2 p=vP.xz; vec4 m=texture(uCM,vT); vec3 N; N.xz=texture(uCN,vT).rg*2.-1.; N.y=sqrt(max(1.-dot(N.xz,N.xz),.02)); N=normalize(N);
  vec3 V=uCamPos-vP; float D=length(V); V/=D; float sh=cloudShadow(p); vec3 c;
  if(m.b>.5){ // 湖: 空を映し、岸に近いほど暗い森の影
    vec2 w=(textureLod(uNoise,p*.022+uTime*.006,0.).rg+textureLod(uNoise,p*.061-uTime*.009,0.).gr-1.)*.20*(1.-smoothstep(200.,1200.,D)*.8);
    vec3 n=normalize(vec3(w.x,1.,w.y)), R=reflect(-V,n); R.y=abs(R.y)+.01; float fr=.04+.96*pow(1.-sat(dot(n,V)),5.);
    vec3 deep=vec3(.012,.070,.090)*(uAmbUp.rgb+uKeyCol.rgb*.35); vec3 rf=skyFull(normalize(R))*mix(.55,1.,smoothstep(.02,.16,R.y)); c=mix(deep,rf,fr*.92+.04);
    float gl=pow(sat(dot(normalize(R),uKeyDir.xyz)),420.); c+=uKeyCol.rgb*gl*5.*sh; outColor=encodeColor(applyFog(c,vP),1.); return; }
  vec4 n0=texture(uNoise,p*.0042), n1=texture(uNoise,p*.027), n2=texture(uNoise,p*.16);
  vec3 g=groundTint(p,0.); g=mix(g,uGrassC.rgb*.96,smoothstep(.42,.74,n0.r*.6+n1.g*.4)*.36)*(.86+.28*n1.r)*(.90+.20*n2.b);
  // 人の住む国の畑: 平らな谷にだけ、うっすらと色分け
  vec2 fq=p/72.+vec2(n0.r,n0.g)*1.2, fi=floor(fq); float fh=hash12(fi+3.), fm=step(.70,fh)*(1.-m.r)*smoothstep(.985,.996,N.y)*smoothstep(140.,260.,D)*smoothstep(.0,.05,min(fract(fq.x),fract(fq.y)))*uGrassA.w;
  g=mix(g,mix(vec3(.42,.35,.15),vec3(.23,.30,.11),fract(fh*17.))*(.9+.2*n1.g),fm*.42);
  g=mix(g,uGrassB.rgb*vec3(.66,.84,.80)*(.8+.4*n1.r),smoothstep(30.,190.,vP.y-uCtr.z+(n0.g-.5)*90.)*.8); // 高い所の草は暗く青く
  float slope=1.-N.y, rk=smoothstep(.24,.40,slope+(n1.r-.5)*.13+(1.-m.a)*.08);
  float st=texture(uNoise,vec2(vP.y*.021+n1.r*.25,p.x*.0011+p.y*.0013)).r, st2=texture(uNoise,vec2(p.x+p.y,vP.y*2.2)*.021).g;
  vec3 rock=mix(vec3(.150,.145,.150),vec3(.38,.345,.31),smoothstep(.30,.72,st*.6+n1.r*.4))*uRockC*(.72+.56*st2);
  float hi=smoothstep(uCtr.w*.45,uCtr.w*.95,vP.y+(n0.g-.5)*150.); vec3 al=mix(g,mix(uGrassC.rgb*.62,rock,.55),hi*.75); al=mix(al,rock,rk);
  // 森: 近くは樹の絵が立つので下地は暗く、遠くは樹冠のこぶを陰影で
  float far=smoothstep(330.,640.,D); vec3 fc=uGrassB.rgb*mix(.30,.62,n0.r)*mix(vec3(1.),vec3(.86,1.,.94),far);
  vec4 cr=texture(uNoise,p*.0135), cx=texture(uNoise,(p+vec2(1.7,0.))*.0135), cz=texture(uNoise,(p+vec2(0.,1.7))*.0135);
  float fe=smoothstep(.25,.75,m.r+(n2.r-.5)*.4); fc*=mix(.55,1.25,smoothstep(.15,.75,cr.b)); al=mix(al,fc,fe*mix(.86,1.,far));
  N=normalize(N+vec3(cx.b-cr.b,0.,cz.b-cr.b)*-2.6*fe*far*(1.-smoothstep(1300.,3000.,D)*.6)+vec3(n1.r-.5,0.,n2.r-.5)*(1.-fe)*(.25+.55*rk)*(1.-smoothstep(300.,1400.,D)*.6));
  float sn=smoothstep(uCtr.w,uCtr.w*1.42,vP.y+(n0.r-.5)*230.+(n1.g-.5)*70.)*smoothstep(.62,.36,slope+(n1.r-.5)*.2); al=mix(al,vec3(.80,.85,.93),sn);
  al=mix(al,uSoil.rgb*(.80+.4*n2.r),m.g*.85);
  al=snowOn(al,N.y,m.a); Surface s=surface(al,N); s.ao=mix(.42,1.08,m.a)*mix(1.,.72,fe*(1.-far)); s.rim=0.;
  outColor=encodeColor(applyFog(shadeWith(s,vP,V,sh),vP),1.);
}`;

  let texA = null;
  let texN = null;
  let texM = null;
  let fbo = [];
  let gen = -1;
  let pxA = null;
  let pxM = null;
  let mesh = null;
  let sec = [];
  let hv = null; // 頂点の高さ(内帯→外帯)
  let rect = [0, 0, 1, 1];
  const v0 = []; // 帯ごとの頂点の始まり

  // ---- 読み戻したテクスチャ ----
  const rowOf = r => clamp((Math.log(Math.max(r, 1) / R0) / LN) * TH - 0.5, 0, TH - 1.001);
  C.texH = (x, z) => {
    const dx = x - C.cx;
    const dz = z - C.cz;
    const fu = ((Math.atan2(dz, dx) / PI2 + 0.5) * TW - 0.5 + TW) % TW;
    const fv = rowOf(Math.hypot(dx, dz));
    const i = Math.floor(fu);
    const j = Math.floor(fv);
    const a = fu - i;
    const b = fv - j;
    const i1 = (i + 1) % TW;
    const at = (q, w) => {
      const o = (w * TW + q) * 4;
      return pxA[o] * 256 + pxA[o + 1];
    };
    const h = (at(i, j) * (1 - a) + at(i1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i1, j + 1) * a) * b;
    return (h / 65535) * HRANGE + HMIN;
  };
  C.forest = (x, z) => {
    if (!pxM) return 0;
    const dx = x - C.cx;
    const dz = z - C.cz;
    const i = Math.floor((Math.atan2(dz, dx) / PI2 + 0.5) * TW) % TW;
    return pxM[(Math.round(rowOf(Math.hypot(dx, dz))) * TW + i) * 4] / 255;
  };
  // 近景の四角の縁までの距離(中心から角度の向きへ)
  const edgeT = (c, s) =>
    Math.min(Math.abs(c) > 1e-6 ? rect[2] / Math.abs(c) : 1e9, Math.abs(s) > 1e-6 ? rect[3] / Math.abs(s) : 1e9);
  const q0 = (IN.st * (Math.pow(IN.g, IN.n) - 1)) / (IN.g - 1);
  const st1 = IN.st * Math.pow(IN.g, IN.n);
  const ringIn = j => (IN.st * (Math.pow(IN.g, j) - 1)) / (IN.g - 1);
  const ringOut = j => q0 + (st1 * (Math.pow(OUT.g, j) - 1)) / (OUT.g - 1);
  // 描かれている網そのものの高さ
  C.heightAt = (x, z) => {
    if (!C.ready) return 0;
    const dx = x - C.cx;
    const dz = z - C.cz;
    const r = Math.hypot(dx, dz) || 1e-6;
    const q = r - edgeT(dx / r, dz / r);
    if (q <= 0 || !hv) return C.texH(x, z);
    const inn = q < q0;
    const S = inn ? SEG0 : SEG1;
    const fj = inn
      ? Math.log(1 + (q * (IN.g - 1)) / IN.st) / Math.log(IN.g)
      : Math.log(1 + ((q - q0) * (OUT.g - 1)) / st1) / Math.log(OUT.g);
    const n = inn ? IN.n : OUT.n;
    const j = Math.min(n - 1, Math.floor(fj));
    // 等比の刻みの中では、距離で直線補間する
    const rj = inn ? ringIn(j) : ringOut(j);
    const rk = inn ? ringIn(j + 1) : ringOut(j + 1);
    const b = clamp((q - rj) / (rk - rj), 0, 1);
    const fu = (Math.atan2(dz, dx) / PI2 + 0.5) * S;
    const i = Math.min(S - 1, Math.floor(fu));
    const a = fu - i;
    const o = v0[inn ? 0 : 1] + j * (S + 1) + i;
    const h00 = hv[o];
    const h10 = hv[o + 1];
    const h01 = hv[o + S + 1];
    const h11 = hv[o + S + 2];
    return a + b <= 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b);
  };

  // ---- 焼き込み。X.world.steps の最初に呼ばれる ----
  C.steps = function* (zone, bio, w, d) {
    const gl = X.gl;
    const F = bio.far;
    C.ready = false;
    hv = null;
    C.cx = w / 2;
    C.cz = d / 2;
    if (bio.sur === 'none') return;
    if (gen !== X.gen) {
      gen = X.gen;
      const o = { w: TW, h: TH, format: 'rgba8' };
      // 法線は8ビットずつの2つだけ、濃さは4ビットずつの4つ(荒らしてから丸めるので段は見えない)。合わせて 5.3MB
      texN = X.texture(null, { ...o, format: 'rg8', wrap: 'repeat', wrapT: 'clamp', mips: true });
      texM = X.texture(null, { ...o, format: 'rgba4', wrap: 'repeat', wrapT: 'clamp', mips: true });
      fbo = [gl.createFramebuffer(), gl.createFramebuffer()];
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[1]);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texN.h, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, texM.h, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    const pH = X.program('country-h', X.fsVS, FS_H);
    const pM = X.program('country-m', X.fsVS, FS_M);
    yield pH;
    yield pM;
    const L = F.lake;
    let seed = 7;
    for (const ch of bio.id || 'x') seed = (seed * 31 + ch.charCodeAt(0)) % 997;
    seed = (seed % 60) + 0.5;
    C.lakeY = L ? L[4] : -9999;
    C.ctr = [C.cx, C.cz, C.lakeY, F.snow];
    const roads = new Float32Array(16).fill(-1);
    (zone.exits || []).slice(0, 4).forEach((e, i) => {
      const T = 1.6;
      const W = Math.round(w / T);
      const ex = (e.x + e.w / 2) * T;
      const ez = (e.y + e.h / 2) * T;
      const a = e.x <= 0 && e.h > e.w ? Math.PI : e.x >= W - 1 ? 0 : e.y <= 0 ? -Math.PI / 2 : Math.PI / 2;
      roads.set([ex, ez, a, i * 1.7 + 0.3], i * 4);
    });
    const pk = new Float32Array(8);
    F.peaks.slice(0, 2).forEach((p, i) => pk.set([p[0], p[1], p[2], p[3]], i * 4));
    const prep = f => {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[f]);
      gl.viewport(0, 0, TW, TH);
    };
    const done = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.depthMask(true);
    };
    // 高さの下書きは焼く間だけ持つ(4MB)
    if (texA) texA.dispose(); // 題字の景色を作る途中で始めると、前の下書きが残っている
    texA = X.texture(null, { w: TW, h: TH, format: 'rgba8', filter: 'nearest' });
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[0]);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texA.h, 0);
    prep(0);
    pH.use();
    pH.set('uCtr', C.ctr)
      .set('uRect', [w, d, 0, 0])
      .set('uP0', [F.drop, F.wide, F.hill, F.big])
      .set('uP1', [F.mount, F.at[0], F.at[1], 0]);
    pH.set('uP2', [F.bias[0], F.bias[1], F.bias[2], 0])
      .set('uP3', [F.terr, F.sea ? 1 : 0, 0, 0])
      .set('uPeak', pk)
      .set('uSeed', seed);
    pH.set('uLake', L ? [L[0], L[1], L[2], L[3]] : [0, 0, 0, 1]);
    X.drawFS();
    done();
    prep(1);
    pM.use();
    pM.tex('uH', texA);
    pM.set('uCtr', C.ctr).set('uRect', [w, d, 0, 0]).set('uMix', [F.forest, 0, 0, 0]).set('uRoads', roads).set('uSeed', seed);
    X.drawFS();
    done();
    texN.mip();
    texM.mip();
    yield null;
    pxA = pxA || new Uint8Array(TW * TH * 4);
    pxM = pxM || new Uint8Array(TW * TH * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[0]);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, TW, TH, gl.RGBA, gl.UNSIGNED_BYTE, pxA);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[1]);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(0, 0, TW, TH, gl.RGBA, gl.UNSIGNED_BYTE, pxM);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    texA.dispose();
    texA = null;
    C.ready = true;
  };

  // ---- 網。近景の高さが決まったあとに作る(いちばん内側の輪は近景の縁に合わせる) ----
  C.buildMesh = (ox, oz, x1, z1, heightAt) => {
    if (mesh) mesh.dispose();
    mesh = null;
    hv = null;
    if (!C.ready) return;
    rect = [ox, oz, (x1 - ox) / 2, (z1 - oz) / 2];
    const nv = (SEG0 + 1) * (IN.n + 1) + (SEG1 + 1) * (OUT.n + 1);
    const pos = new Float32Array(nv * 3);
    const uv = new Float32Array(nv * 2);
    const h = new Float32Array(nv);
    let o = 0;
    for (let b = 0; b < 2; b++) {
      v0[b] = o;
      const S = b ? SEG1 : SEG0;
      const n = b ? OUT.n : IN.n;
      const co = new Float32Array(S + 1);
      const si = new Float32Array(S + 1);
      const te = new Float32Array(S + 1);
      for (let i = 0; i <= S; i++) {
        const a = (i / S - 0.5) * PI2;
        co[i] = Math.cos(a);
        si[i] = Math.sin(a);
        te[i] = edgeT(co[i], si[i]);
      }
      for (let j = 0; j <= n; j++) {
        const q = b ? ringOut(j) : ringIn(j);
        for (let i = 0; i <= S; i++, o++) {
          const r = te[i] + q;
          const x = C.cx + co[i] * r;
          const z = C.cz + si[i] * r;
          let y;
          if (b && j === 0) {
            // 内帯の縁の辺の上に載せて、すき間を作らない
            const k = Math.floor(i / 3);
            const f = i / 3 - k;
            const p = v0[0] + IN.n * (SEG0 + 1) + k;
            y = f ? h[p] + (h[p + 1] - h[p]) * f : h[p];
          } else y = !b && j === 0 ? heightAt(x, z) - 0.02 : Math.max(C.texH(x, z), C.lakeY);
          h[o] = y;
          pos[o * 3] = x;
          pos[o * 3 + 1] = y;
          pos[o * 3 + 2] = z;
          uv[o * 2] = i / S;
          uv[o * 2 + 1] = Math.log(Math.max(r, 1) / R0) / LN;
        }
      }
    }
    const ix = new Uint32Array((SEG0 * IN.n + SEG1 * OUT.n) * 6);
    let k = 0;
    sec = [];
    for (let s = 0; s < SEC; s++) {
      const start = k;
      for (let b = 0; b < 2; b++) {
        const S = b ? SEG1 : SEG0;
        const n = b ? OUT.n : IN.n;
        const per = S / SEC;
        // 手前から並べ、隠れる画素を早く捨てる
        for (let j = 0; j < n; j++) {
          for (let i = s * per; i < (s + 1) * per; i++) {
            const a = v0[b] + j * (S + 1) + i;
            const c = a + S + 1;
            ix[k++] = a;
            ix[k++] = a + 1;
            ix[k++] = c;
            ix[k++] = a + 1;
            ix[k++] = c + 1;
            ix[k++] = c;
          }
        }
      }
      const am = ((s + 0.5) / SEC - 0.5) * PI2;
      sec.push({ start, count: k - start, c: Math.cos(am), s: Math.sin(am) });
    }
    hv = h;
    mesh = X.mesh({ attributes: { aPos: { data: pos, size: 3 }, aUV: { data: uv, size: 2 } }, index: ix });
  };
  // ---- 雲の海 ----
  const VS_S = `
#include <frame>
#include <util>
in vec3 aPos; out vec3 vP; uniform float uY; uniform highp sampler2D uNoise;
float sea(vec2 p){ float r=length(p); vec2 q=p+vec2(uTime*1.1,uTime*.5); return (textureLod(uNoise,q*.00135,0.).r-.5)*mix(26.,90.,smoothstep(100.,1500.,r))+textureLod(uNoise,q*.0036+.3,0.).b*mix(9.,26.,smoothstep(60.,900.,r)); }
void main(){ vP=vec3(aPos.x,uY+sea(aPos.xz),aPos.z); gl_Position=uViewProj*vec4(vP,1.); }`;
  const FS_S = `
precision highp sampler2D;
#include <frame>
#include <lighting>
#include <skymap>
#include <output>
in vec3 vP;
void main(){
  vec2 q=vP.xz+vec2(uTime*1.1,uTime*.5); vec3 V=uCamPos-vP; float D=length(V); V/=D; float nr=1.-smoothstep(300.,1600.,D);
  vec4 a=texture(uNoise,q*.0036+.3), b=texture(uNoise,q*.0125-uTime*.0006), e=texture(uNoise,q*.041+uTime*.0011);
  vec3 g=normalize(cross(dFdy(vP),dFdx(vP))); g*=sign(g.y+1e-5); vec3 N=normalize(vec3(g.x,g.y*.7+.35,g.z)+vec3(b.r-.5,0.,b.g-.5)*1.5*nr+vec3(e.r-.5,0.,e.g-.5)*.7*nr);
  float puff=a.b*.5+b.b*.35+e.b*.15, lit=smoothstep(-.35,.75,dot(N,uKeyDir.xyz)); float bk=pow(sat(dot(-V,uKeyDir.xyz)),6.);
  vec3 lo=uAmbMid.rgb*.62+uAmbUp.rgb*.34, hi=uKeyCol.rgb*.27+uAmbUp.rgb*.46; vec3 c=mix(lo,hi,lit*(.45+.75*puff))+uKeyCol.rgb*bk*.16*puff;
  outColor=encodeColor(applyFog(c,vP),1.);
}`;
  let sea = null;
  const seaMesh = () => {
    const S = 112;
    const R = 40;
    const pos = new Float32Array((S + 1) * (R + 1) * 3);
    const ix = new Uint16Array(S * R * 6);
    let o = 0;
    let k = 0;
    for (let j = 0; j <= R; j++) {
      const r = 8 * Math.pow(3700 / 8, j / R);
      for (let i = 0; i <= S; i++, o += 3) {
        const a = (i / S) * PI2;
        pos[o] = C.cx + Math.cos(a) * r;
        pos[o + 2] = C.cz + Math.sin(a) * r;
        if (j === R || i === S) continue;
        const p = j * (S + 1) + i;
        for (const q of [p, p + 1, p + S + 1, p + 1, p + S + 2, p + S + 1]) ix[k++] = q;
      }
    }
    return X.mesh({ attributes: { aPos: { data: pos, size: 3 } }, index: ix });
  };
  C.draw = pass => {
    if (!mesh) return;
    const gl = X.gl;
    const p = X.program('country', VS, FS, { WARM: '.24' });
    p.use();
    p.tex('uCN', texN);
    p.tex('uCM', texM);
    p.set('uCtr', C.ctr);
    p.set('uRockC', X.world.bio.far.rock);
    gl.disable(gl.CULL_FACE);
    const f = pass.fwd;
    const hl = Math.hypot(f[0], f[2]) || 1;
    const cosH = Math.cos(Math.min(1.5, pass.hfov / 2 + 0.3));
    let run = -1;
    let end = 0;
    const flush = () => {
      if (run >= 0) mesh.draw(undefined, run, end - run);
      run = -1;
    };
    for (const s of sec) {
      if ((s.c * f[0] + s.s * f[2]) / hl > cosH) {
        if (run < 0) run = s.start;
        end = s.start + s.count;
      } else flush();
    }
    flush();
    if (X.world.cloudY === null) return;
    if (!sea || sea.dead || sea.cx !== C.cx || sea.cz !== C.cz) {
      if (sea) sea.dispose();
      sea = seaMesh();
      sea.cx = C.cx;
      sea.cz = C.cz;
    }
    const ps = X.program('cloud-sea', VS_S, FS_S);
    ps.use();
    ps.set('uY', X.world.cloudY);
    sea.draw();
  };
  X.layer({
    name: 'country',
    order: 9,
    init() {
      mesh = null;
      sea = null;
      gen = -1;
      X.program('cloud-sea', VS_S, FS_S);
      X.program('country-h', X.fsVS, FS_H);
      X.program('country-m', X.fsVS, FS_M);
      X.program('country', VS, FS, { WARM: '.24' });
    },
  });
})();
