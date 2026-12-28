'use strict';
// ASTRAVEIL フル3D: 樹木・茂み・下草・花・岩の配置と描画。
// 近い樹は枝と葉札の実体、中くらいは札を減らした実体、遠い樹は起動時に焼いた4方向の絵(法線つき)で描く。
// 描く順は「幹と樹冠の芯(不透明)→ 葉の札」。芯が奥の札を隠すので、葉の重ね塗りが半分になる。
(() => {
  const X = G.gfx;
  const W = X.world;
  const N = X.noise;
  const TG = X.treegen;
  const S = N.smooth;
  let CC = 256;
  const COLS = 4;
  const ROWS = 6;
  const GUT = 0.035; // 焼き絵のマスの余白。隣のマスがにじんで出る線を防ぐ
  const CAP = 200; // 1種1段階あたりの実体の上限
  const ICAP = 1300; // 焼き絵の上限
  let atlas = null;
  let imp = null;
  let impMesh = null;
  let impBuf = null;
  let impDim = new Float32Array(ROWS * 4);
  let farSets = [];
  let progLeaf = null;
  let progSolid = null;
  let progD = null;
  let progB = null;
  let impRows = null; // 焼くのを待っている樹種
  let progI = null;
  let progR = null;
  let progRD = null;
  let rkAll = null; // 岩の形
  let rkTab = null; // それを入れた表
  let rkMesh = null;
  let progF = null;
  let geo = new Map();
  let kinds = [];
  let rocks = [];
  let flowers = [];

  const VS = `
#include <frame>
#include <wind>
#include <cut>
in vec3 aPos; in vec4 aNrm; in vec2 aUV; in vec4 aCol; in vec4 aCtr; in vec4 iA; in vec4 iB; // iA: x,z,y,大きさ iB: cos,sin,色,位相
out vec3 vP; out vec4 vN; out vec2 vT; out vec4 vC; out vec2 vI; out float vB; uniform float uTrunk;
#ifdef BAKE
uniform vec4 uBakeVP[4];
#endif
void main(){
  float c=iB.x,s=iB.y; vec3 p=aPos*iA.w; p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c); vec3 n=vec3(aNrm.x*c+aNrm.z*s,aNrm.y,-aNrm.x*s+aNrm.z*c);
  vec3 P=vec3(iA.x,iA.z,iA.y)+p; float wood=step(.75,aCol.a), gone=0.;
  vC=aCol;
#ifndef BAKE
#ifndef DEPTH
  float by=iA.z; if(uCut.x>0.){ by=cutY(iA.xy,iA.z); P.y+=by-iA.z; }
  // 細い幹がカメラと主人公の間に来たら、点々の穴を空けず、幹も枝も、下の 1m を残して細らせて消す(画素を捨てるのでなく、頂点を根もとへ集める)。
  // 退かなくてよい幹は vC.a=2 にして、画素ごとの溶かしから外す。
  // ここを flat の変数と画素側の入れ子の discard で書いていた間、AMD の GPU が幹の描画から戻らず固まった(tests/shaders.js が見張る)
  if(wood>.5&&uTrunk>0.){ float R=uTrunk*iA.w; vec2 b2=uHero.xz-uCamPos.xz, q2=iA.xy-uCamPos.xz; float L2=max(length(b2),.01); b2/=L2; float t2=dot(q2,b2);
    float kp=smoothstep(R+1.25,R+1.6,length(q2)), wd=uFoe.w>0.?.45:.10; if(uHero.w>0.&&t2<L2-.2) kp=min(kp,smoothstep(R+wd,R+wd+.2,length(q2-b2*clamp(t2,0.,L2))));
    if(uFoe.w>0.){ vec2 f2=uFoe.xz-uCamPos.xz; float Lf=max(length(f2),.01); f2/=Lf; float tf=dot(q2,f2); if(tf<Lf-R-.5) kp=min(kp,smoothstep(R+.12,R+.3,length(q2-f2*max(tf,0.)))); } // 戦いの間は、相手との間の幹も
    // 下の 1m は、切り株のように残す(見えない壁にしない)。その上の輪は切り口のふちへ、もっと上は切り口のふたへ集める
    if(kp<1.){ float hi=smoothstep(.75,1.,p.y), ol=max(length(P.xz-iA.xy),.001); vec2 st=iA.xy+(P.xz-iA.xy)*(min(ol,R*.85)/ol*(1.-step(2.6,p.y)));
      P.xz=mix(P.xz,mix(st,P.xz,kp),hi); P.y=mix(P.y,mix(min(P.y,by+1.),P.y,smoothstep(0.,.35,kp)),hi); }
    if(aCol.a>.9&&(kp<1.||(length(aPos.xz)<=uTrunk*2.2+.25&&aPos.y<=uTrunk*14.+2.))) vC.a=2.; }
  // カメラのそばと、カメラと主人公の間にある葉は、中心へ縮めて消す
  if(aCtr.w>.5){ vec3 q=aCtr.xyz*iA.w; q=vec3(iA.x,by,iA.y)+vec3(q.x*c+q.z*s,q.y,-q.x*s+q.z*c); vec3 a=uCamPos, ab=uHero.xyz+vec3(0.,1.05,0.)-a; float L=length(ab); ab/=L; float t=clamp(dot(q-a,ab),0.,L-.4), r=.9+.55*iA.w*step(.4,aCol.a);
    float k=smoothstep(1.5,4.2,distance(q,a))*mix(1.,smoothstep(r*.75,r*1.7,length(q-a-ab*t)),step(.01,uHero.w));
    if(uFoe.w>0.){ ab=uFoe.xyz-a; L=length(ab); ab/=L; t=clamp(dot(q-a,ab),0.,L); r=uFoe.w*mix(.5,1.,t/L)+.3*iA.w*step(.4,aCol.a); k*=mix(smoothstep(r*.75,r*1.6,length(q-a-ab*t)),1.,smoothstep(L+.3,L+1.2,dot(q-a,ab))); } // 主との間も、主の頭が枝葉に埋まる所も空ける
    P=q+(P-q)*k; }
#endif
  float g=gust(iA.xy+p.xz*.6), ph=iB.w*6.2831853;
  float sw=aCol.b*uWind.z*iA.w;
  P.xz+=uWind.xy*sw*(.06+.42*g+.09*sin(uTime*1.15+ph)); P.y-=sw*sw*.02;
  float fl=(1.-step(.4,aCol.a))*uWind.z; P+=(n*.7+vec3(uWind.x,0.,uWind.y)*.5)*sin(uTime*(2.6+2.4*aCol.g)+aCol.g*51.+dot(aPos,vec3(3.1,2.3,2.7)))*.034*(.30+1.1*g)*fl;
#endif
  vP=P; vN=vec4(n,aNrm.w); vT=aUV; vI=iB.zw; vB=aPos.y*iA.w;
#ifdef BAKE
  gl_Position=uBakeVP*vec4(P,1.);
#elif defined(DEPTH)
  gl_Position=uShadowVP*vec4(P,1.);
#else
  gl_Position=gone>.5?vec4(2.,2.,2.,1.):uViewProj*vec4(P,1.);
#endif
}`;
  // uKind: 0ふつう 1白樺 2竹 3珊瑚
  const FS_COMMON = `
uniform sampler2D uLeaf; uniform highp sampler2DArray uDetail; uniform vec3 uLA,uLB,uBark,uBloom; uniform float uKind,uFlat,uGlowK;
in vec3 vP; in vec4 vN; in vec2 vT; in vec4 vC; in vec2 vI; in float vB;
vec3 leafTone(float hue){ return mix(uLB,uLA,clamp(hue+(vI.x-.5)*.45,0.,1.)); }
void leafAlbedo(out vec3 al, out float a, out float lum){
  vec4 t=texture(uLeaf,vT); a=t.a; lum=t.r;
#ifndef BAKE
  // 針葉樹の枝は近くで絵が伸びてのっぺりするので、小枝の並びに沿って同じ絵を12分の1の細かさで重ねる
  if(vT.x>.75&&vT.y<.25){ vec2 l=(vT-vec2(.75,0.))*4., gx=dFdx(l), gy=dFdy(l); float nr=smoothstep(1.7,.6,sqrt(max(dot(gx,gx),dot(gy,gy)))*256.);
    if(nr>.01){ float sd=sign(l.x-.5), y0=sd>0.?.9336:.8789; vec2 q=vec2(abs(l.x-.5),y0-l.y), w=vec2(q.x*.637-q.y*.771,q.x*.771+q.y*.637)/.0814;
      vec2 f=vec2(fract(w.x+.5),1.-fract(w.y*.9)); vec4 u=textureGrad(uLeaf,vec2(.75,0.)+(f*.94+.03)*.25,gx*2.6,gy*2.6);
      float stem=smoothstep(.022,.008,q.x); a=mix(a,max(smoothstep(.12,.5,a)*u.a,stem*a),nr); lum=mix(lum,clamp(lum*(.42+1.25*u.r),0.,1.),nr*(1.-stem)); t.g=mix(t.g,t.g*.7+u.g*.35,nr); } }
#endif
  al=leafTone(t.g*1.15-.34+vC.r*.40-.10)*(.30+1.42*lum)*(.86+.28*vC.r);
  al=mix(al,uBloom*(.45+.62*t.r),smoothstep(.62,.88,t.b));
}
void solidAlbedo(out vec3 al, out float lum, out float em, inout vec3 N){
  em=0.;
  if(vC.a<.65){ // 樹冠の芯: 奥の葉の暗がり
    float q=texture(uNoise,vP.xz*.55+vP.y*.61).b; lum=.4; al=leafTone(.24+vC.r*.4)*(.32+.56*q); N=normalize(N+vec3(q-.5,0.,.5-q)*.8); return; }
  if(vC.a<.9){ lum=.6; al=mix(uBloom*.34,uBloom,vC.r); em=uGlowK*(.25+.9*vC.r); return; }
  vec4 d=texture(uDetail,vec3(vT*vec2(.34,.42),5.)); float k=d.b; lum=k;
  al=uBark*(.46+.72*k)*(.72+.50*d.a);
  if(uKind>2.5){ al=mix(mix(uBark,uLB,step(.66,vI.x)),mix(uLA,uLA.bgr,step(.66,vI.x)),smoothstep(.45,1.,vC.r+(d.a-.5)*.3))*(.7+.5*k); N=normalize(N+vec3(d.xy*2.-1.,0.)*.4); return; }
  if(uKind>1.5){ float r=abs(fract(vT.y*3.6+vC.r)-.5); al=mix(uBark*(.72+.4*vC.r),uBark*vec3(.45,.5,.4),smoothstep(.455,.49,r)); al*=.9+.2*d.a; al=mix(al,vec3(.82,.84,.72)*.6,smoothstep(.40,.44,r)*(1.-smoothstep(.45,.47,r))); return; }
  if(uKind>.5){ float b=texture(uNoise,vec2(vT.x*.05+.2,vT.y*.42)).g, b2=texture(uNoise,vec2(vT.x*.16,vT.y*1.5)).g; float m=smoothstep(.57,.66,b*.6+b2*.42); al=mix(uBark*(.86+.2*d.a),vec3(.045,.038,.034),m*.92); }
  al=mix(al,uLB*.62*(.5+.9*k),smoothstep(.50,.70,texture(uNoise,vP.xz*.35+vP.y*.17).g+.20*N.y)*exp(-max(vP.y-iY,0.)*.45)*.8);
  // 根元: 土の湿りで暗く沈み、草とこけがぎざぎざに這い上がる
  float gn=texture(uNoise,vP.xz*1.7+vP.y*.8).g*.6+texture(uNoise,vec2(vT.x*2.3,vT.y*.3)).b*.4, rise=.10+.55*smoothstep(.35,.75,gn);
  al*=mix(.42,1.,smoothstep(-.02,.42+.3*gn,vB)); al=mix(al,uGrassB.rgb*(.34+.5*k),(1.-smoothstep(rise*.55,rise,vB))*.86);
  vec3 sd=normalize(cross(vec3(0.,1.,0.),N)+1e-4); N=normalize(N+sd*(d.x*2.-1.)*1.1+vec3(0.,1.,0.)*(d.y*2.-1.)*.6);
}
`;
  const FS_LEAF =
    `
#include <frame>
#include <lighting>
#include <output>
#define iY uHero.y
` +
    FS_COMMON +
    `
void main(){
  float a,lum; vec3 al; leafAlbedo(al,a,lum);
  vec3 gn=normalize(cross(dFdx(vP),dFdy(vP))), V=normalize(uCamPos-vP); a*=mix(smoothstep(.10,.36,abs(dot(gn,V))),1.,uFlat); // 真横を向いた札は消す
  float w=max(fwidth(a),.0001); a=clamp((a-.46)/w+.5,0.,1.); if(a<.06) discard;
  vec3 N=normalize(vN.xyz); N=normalize(N+(lum-.45)*.55*normalize(cross(N,vec3(.3,.2,.9))));
  al=mix(al,snowOn(al,N.y*1.05,lum),.8); Surface s=surface(al,N); s.ao=min(vN.w*mix(.72,1.12,lum),1.); s.trans=.9; s.rim=.28; s.gloss=.20;
  // 葉は光を通すので、樹冠の中の影は真っ暗にならない
  float sh=mix(.20,1.,shadowAt(vP,N))*cloudShadow(vP.xz);
  outColor=encodeColor(applyFog(shadeWith(s,vP,V,sh),vP),a);
}`;
  const FS_SOLID =
    `
#include <frame>
#include <lighting>
#include <dissolve>
#include <output>
#define iY uHero.y
` +
    FS_COMMON +
    `
void main(){
  // 残す割合を1つにまとめ、捨てるのは1か所だけにする
  float dc=distance(vP,uCamPos), gk=step(.01,uGlowK)*1.7, kp=uFoe.w>0.?foeMask(vP):1.;
  if(vC.a<.65) kp*=smoothstep(5.,10.,dc); // 近くでは芯の角ばりが見えるので、葉だけにする
  else if(vC.a<1.5) kp=min(kp,min(dissolveMask(vP),smoothstep(1.7+gk,2.3+gk,dc))); // カメラの鼻先の枝は葉と同じ距離で消す
  if(kp<=ign(gl_FragCoord.xy)*.98+.01) discard;
  vec3 N=normalize(vN.xyz), V=normalize(uCamPos-vP), al; float lum,em; solidAlbedo(al,lum,em,N); float co=1.-step(.65,vC.a);
  al=snowOn(al,N.y,lum); Surface s=surface(al,N); s.ao=min(vN.w*mix(1.,.9,co),1.); s.trans=co*.5; s.rim=.15; s.gloss=.05; s.emissive=uBloom*em*(.35+1.4*uMisc.x+.5*(1.-uKeyDir.w));
  float sh=shadowAt(vP,N); sh=mix(sh,mix(.15,1.,sh),co);
  outColor=encodeColor(applyFog(shadeWith(s,vP,V,sh*cloudShadow(vP.xz)),vP),1.);
}`;
  const FS_D = `
in vec2 vT; in vec4 vC; uniform sampler2D uLeaf;
void main(){ if(vC.a<.25&&texture(uLeaf,vT).a<.42) discard; }`;
  const FS_B =
    `
#include <frame>
#include <wind>
#define iY 0.
layout(location=1) out vec4 outN;
` +
    FS_COMMON +
    `
void main(){ vec3 N=normalize(vN.xyz); float a=1.,lum,em=0.; vec3 al; if(vC.a>.25) solidAlbedo(al,lum,em,N); else leafAlbedo(al,a,lum); if(a<.4) discard;
  outColor=vec4(sqrt(clamp(al,0.,1.)),1.); outN=vec4(N*.5+.5,vN.w*(vC.a>.25?1.:mix(.75,1.1,lum))); }`;

  // ---- 遠景の樹(焼いた絵)。全種を1回で描く。iB.w=絵の行 ----
  const VS_I = `
#include <frame>
#include <util>
in vec4 iA; in vec4 iB; uniform vec4 uDim[${ROWS}]; // 半幅, 高さ
out vec3 vP; out vec2 vT; out vec4 vR; out float vG;
void main(){
  vec4 dm=uDim[int(iB.w+.5)];
  vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1); vec3 b=vec3(iA.x,iA.z,iA.y); vec2 tc=normalize(uCamPos.xz-b.xz); vec2 r=vec2(tc.y,-tc.x);
  vec2 o=vec2(tc.x*iB.x-tc.y*iB.y, tc.x*iB.y+tc.y*iB.x); float an=atan(o.x,o.y); float k=mod(floor(an/1.5707963+.5)+4.,4.);
  vec3 P=b+vec3(r.x,0.,r.y)*(q.x-.5)*2.*dm.x*iA.w; P.y+=(q.y*(dm.y+.3)-.3)*iA.w;
  vP=P; vT=(vec2(k,iB.w)+mix(vec2(${GUT}),vec2(${1 - GUT}),q))/vec2(4.,${ROWS}.); vR=iB; vG=q.y; gl_Position=uViewProj*vec4(P,1.);
}`;
  const FS_I = `
#include <frame>
#include <lighting>
#include <output>
uniform sampler2D uImpA,uImpN; in vec3 vP; in vec2 vT; in vec4 vR; in float vG;
void main(){
  vec4 t=texture(uImpA,vT); float w=max(fwidth(t.a),.0001); float a=clamp((t.a-.36)/w+.5,0.,1.); if(a<.06) discard;
  vec4 nn=texture(uImpN,vT); vec3 al=t.rgb/max(t.a,.25); al*=al; al*=mix(vec3(.78,.90,.86),vec3(1.18,1.06,.84),vR.z); vec3 n=normalize(nn.xyz/max(t.a,.25)*2.-1.); n=vec3(n.x*vR.x+n.z*vR.y,n.y,-n.x*vR.y+n.z*vR.x);
  Surface s=surface(al,normalize(n)); s.ao=clamp(nn.a/max(t.a,.25),0.,1.)*mix(.62,1.,smoothstep(0.,.45,vG)); s.trans=.55; s.rim=.2;
  vec3 V=normalize(uCamPos-vP); vec3 c=shadeWith(s,vP,V,cloudShadow(vP.xz)*mix(.55,1.,smoothstep(.0,.6,vG)));
  outColor=encodeColor(applyFog(c,vP),a);
}`;

  // ---- 岩 ----
  const PEB = 13; // 形の表の中の、小石の番目(岩と同じ形を、土の色で塗る)
  const VS_R = `
#include <frame>
#include <util>
#include <cut>
in vec4 iA; in vec4 iB; out vec3 vP; out vec4 vN; out vec3 vL; out vec3 vI; uniform highp sampler2D uRocks; // 1つの形=2行(位置と陰, 向き)、横に頂点
void main(){ int k=int(iB.z); vec4 aPos=texelFetch(uRocks,ivec2(gl_VertexID,k*2),0), aNrm=vec4(texelFetch(uRocks,ivec2(gl_VertexID,k*2+1),0).xyz,aPos.w); vec3 p=aPos.xyz*iA.w; float c=iB.x,s=iB.y; p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c); vN=vec4(aNrm.x*c+aNrm.z*s,aNrm.y,-aNrm.x*s+aNrm.z*c,aNrm.w); vP=vec3(iA.x,iA.z,iA.y)+p; vL=p; vI=vec3(fract(iB.z)*1.01,iB.w,step(${PEB}.,iB.z));
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(vP,1.);
#else
  float ck=cutK(iA.xy); vP.y+=(cutY(iA.xy,iA.z)-iA.z)-ck*step(uHero.y+.9,iA.z)*iA.w*1.8; // 沈めた壁の上の岩は、床の下まで沈める。足もとの岩は、そのまま
  // 視線をふさぐ岩は、1m の高さまで低くなる(消えて、見えない壁にならないように)
  if(uHero.w>0.){ vec2 b2=uHero.xz-uCamPos.xz, q2=iA.xy-uCamPos.xz; float L2=max(length(b2),.01), R=iA.w*.8, top=max(iA.z,uHero.y)+.9; b2/=L2; float t2=dot(q2,b2);
    float kp=t2<L2?smoothstep(R+.1,R+.8,length(q2-b2*max(t2,0.))):1.; if(vP.y>top) vP.y=mix(top+(vP.y-top)*.05,vP.y,kp); }
  gl_Position=uViewProj*vec4(vP,1.);
#endif
}`;
  const FS_R = `
#include <frame>
#include <lighting>
#include <ground>
#include <dissolve>
#include <output>
uniform highp sampler2DArray uDetail; uniform vec4 uVein; uniform vec3 uVeinB; in vec3 vP; in vec4 vN; in vec3 vL; in vec3 vI;
void main(){
  dissolveTop(vP,lowKeep(vP,textureLod(uHeightMap,mapUV(vP.xz),0.).r)); float peb=vI.z;
  vec3 N=normalize(vN.xyz), V=normalize(uCamPos-vP), q=vP+vI.y*7.; float sc=.24, nk=1.-smoothstep(9.,26.,distance(vP,uCamPos));
  // 三面投影。面の向きでなめらかに混ぜる
  vec3 w=pow(abs(N),vec3(5.)); w/=w.x+w.y+w.z;
  vec4 dx=texture(uDetail,vec3(q.zy*sc,2.)), dy=texture(uDetail,vec3(q.xz*sc,2.)), dz=texture(uDetail,vec3(q.xy*sc,2.)); vec4 d=dx*w.x+dy*w.y+dz*w.z;
  vec3 e=vec3(0.,dx.y*2.-1.,dx.x*2.-1.)*w.x+vec3(dy.x*2.-1.,0.,dy.y*2.-1.)*w.y+vec3(dz.x*2.-1.,dz.y*2.-1.,0.)*w.z; float fb=1.;
  if(nk>.01){ bool ax=w.x>w.z; vec4 f=w.y>.5?texture(uDetail,vec3(q.xz*sc*3.9,2.)):ax?texture(uDetail,vec3(q.zy*sc*3.9,2.)):texture(uDetail,vec3(q.xy*sc*3.9,2.)); vec2 g=(f.xy*2.-1.)*nk*.55; e+=w.y>.5?vec3(g.x,0.,g.y):ax?vec3(0.,g.y,g.x):vec3(g.x,g.y,0.); fb=mix(1.,.74+.56*f.b,nk); }
  N=normalize(N+e*.62);
  float st=texture(uNoise,vec2(vP.y*.11+vI.y,vP.x*.006+vP.z*.005)).g;
  vec3 base=mix(uRock.rgb,uSoil.rgb*.9,peb*.7); vec3 c=base*(.52+.70*d.a)*(.62+.56*d.b)*fb*(.78+.44*st)*mix(vec3(.90,.96,1.05),vec3(1.10,1.0,.88),vI.x);
  float n=texture(uNoise,vP.xz*.55+vP.y*.3).g; float mo=smoothstep(.46,.84,N.y*.8+(n-.5)*1.1+.08)*uGrassA.w*(1.-peb); vec3 gt=groundTint(vP.xz,0.); c=mix(c,gt*(.42+.65*d.b),mo*.82);
  float gr=vP.y-textureLod(uHeightMap,mapUV(vP.xz),0.).r, ct=mapInside(mapUV(vP.xz));
  c=snowOn(c,N.y,d.b); Surface s=surface(c,N); s.ao=vN.w*mix(.78,1.,d.b)*mix(1.,smoothstep(-.12,.38,gr)*.5+.5,ct); s.gloss=.14*(1.-mo); s.rim=.2;
  if(uVein.a>.5&&peb<.5){ // 鉱脈: 割れ目の奥でともる光
    vec2 vq=vec2(dot(vP,vec3(.71,.12,.43)),vP.y*.8+dot(vP,vec3(.21,.0,-.35)))*.085+vI.y; float v0=texture(uNoise,vq).r*.72+texture(uNoise,vq*1.7+.2).g*.28, v1=texture(uNoise,vq*.55+.4).r; float ve=smoothstep(.007,.0015,abs(v0-.5))*smoothstep(.50,.58,v1)*(1.-mo), ha=smoothstep(.04,.0,abs(v0-.5))*smoothstep(.50,.60,v1)*(1.-mo);
    vec3 hc=mix(uVein.rgb,uVeinB,smoothstep(.45,.55,texture(uNoise,vP.xz*.013).r)); s.emissive=hc*(ve*(1.1+1.7*uMisc.x)+ha*(.05+.20*uMisc.x))*(.75+.25*sin(uTime*.9+vI.y*40.+vP.y)); s.albedo=mix(s.albedo,hc*.6,ve); }
  outColor=encodeColor(applyFog(shade(s,vP,V),vP),1.);
}`;

  // ---- 花 ----
  const VS_F = `
#include <frame>
#include <lighting>
#include <ground>
in vec3 aPos; in vec4 aNrm; in vec2 aUV; in vec4 iA; in vec4 iB; in vec4 iC; // iB: cos,sin,マス,位相 iC: 花色,茎の高さ
out vec2 vT; out vec4 vC; out vec3 vK; out vec3 vE; out vec3 vFg;
void main(){
  float hd=aNrm.w; vec3 p=aPos; float d2=distance(iA.xy,uCamPos.xz); float gk=smoothstep(34.,26.,d2)*smoothstep(1.2,2.6,d2)*iA.w;
  float h=iC.w; p.xz*=mix(1.,gk*(1.+smoothstep(8.,30.,d2)*.7),hd); p.y=hd>.5?h*gk+p.y*gk:p.y*h*gk;
  p=vec3(p.x*iB.x+p.z*iB.y,p.y,-p.x*iB.y+p.z*iB.x);
  float g=gust(iA.xy), t=clamp(p.y/max(h,.01),0.,1.5); vec3 P=vec3(iA.x,cutY(iA.xy,iA.z),iA.y)+p; P.xz+=uWind.xy*uWind.z*t*t*h*(.10+.48*g)+vec2(sin(uTime*2.6+iB.w*40.),cos(uTime*2.1+iB.w*33.))*.022*t;
  if(d2<9.) for(int i=0;i<4;i++){ vec4 u=uPush[i]; if(u.w<=0.) continue; vec2 v=P.xz-u.xz; float l=length(v); P.xz+=v/(l+.05)*(1.-smoothstep(u.w*.2,u.w,l))*t*h*.8; }
  vec3 n=normalize(vec3(aNrm.x*iB.x+aNrm.z*iB.y,aNrm.y,-aNrm.x*iB.y+aNrm.z*iB.x)*.5+vec3(0.,.8,0.)); vec3 V=normalize(uCamPos-P);
  float sh=shadowAt(P+vec3(0.,.05,0.),vec3(0.,1.,0.))*cloudShadow(P.xz); Surface s=surface(vec3(1.),n); s.trans=.55; s.ao=mix(.45,1.,min(t,1.)); s.rim=0.; vK=shadeWith(s,P,V,sh);
  vec3 dr; vE=fogExt(P,dr); vFg=fogColor(dr); vC=vec4(hd>.5?iC.rgb:uGrassB.rgb*.8,hd);
  vec2 cell=vec2(mod(iB.z,4.),floor(iB.z/4.)); vT=(cell+mix(vec2(.01),vec2(.99),aUV))*.25; gl_Position=uViewProj*vec4(P,1.);
}`;
  const FS_F = `
#include <frame>
#include <util>
#include <output>
uniform sampler2D uLeaf; uniform float uFG; in vec2 vT; in vec4 vC; in vec3 vK; in vec3 vE; in vec3 vFg;
void main(){ vec3 c=vC.rgb; float a=1.; if(vC.a>.5){ vec4 t=texture(uLeaf,vT); float w=max(fwidth(t.a),.0001); a=clamp((t.a-.45)/w+.5,0.,1.); if(a<.06) discard;
    vec3 q=t.rgb*t.rgb; float ye=smoothstep(.12,.30,t.r-t.b), gr=smoothstep(.05,.14,t.g-t.r); c=mix(c*q,q,max(ye,gr)); }
  outColor=encodeColor(c*(vK+uFG*step(.5,vC.a))*vE+vFg*(1.-vE),a); }`;

  // ---- 種ごとの形(一度作ったら使い回す) ----
  const inst = cap => ({
    iA: { data: new Float32Array(cap * 8), size: 4, stride: 32, dynamic: true },
    iB: { from: 'iA', data: null, size: 4, stride: 32, offset: 16, type: 5126 },
  });
  const shapeOf = (name, v, lod) => {
    const k = name + v + '/' + lod;
    let g = geo.get(k);
    if (g) return g;
    const s = TG.make(name, v * 3 + 1 + name.length, lod);
    g = { s, name, n: 0, sn: 0, near: 1e9, pick: [], buf: new Float32Array(CAP * 8) };
    g.mesh = X.mesh({
      attributes: {
        aPos: { data: s.pos, size: 3 },
        aNrm: { data: s.nrm, size: 4, norm: true },
        aUV: { data: s.uv, size: 2 },
        aCol: { data: s.col, size: 4, norm: true },
        aCtr: { data: s.ctr, size: 4 },
      },
      index: s.index,
      instances: inst(CAP),
      instanceCount: 0,
    });
    geo.set(k, g);
    return g;
  };
  // 花の色: 0白 1青白 2淡い藤 3桃 4紫の香草 5銀の穂 6茸の光
  const BLOOM = [
    [1, 1, 1],
    [0.7, 0.77, 1.0],
    [0.78, 0.74, 1.0],
    [1.0, 0.62, 0.7],
    [0.5, 0.33, 0.86],
    [0.95, 0.88, 0.74],
    [0.18, 0.86, 0.78],
  ];
  const colOf = s => {
    const lf = W.bio.leaf[s.name];
    if (s._bio !== W.bio) {
      s._bio = W.bio;
      s._c = {
        a: X.lin(lf ? lf[0] : s.leafA),
        b: X.lin(lf ? lf[1] : s.leafB),
        k: X.lin(s.bark),
        m: BLOOM[s.bloom] || BLOOM[0],
        w: s.name === 'birch' ? 1 : s.birch || 0,
        f: s.flatCards ? 1 : 0,
        g: s.glow || 0,
      };
    }
    return s._c;
  };
  // 目の高さの幹の半径。大木(0.7m より太い)と幹のない物は 0
  const trunkOf = s => {
    const L = [];
    for (let i = 0; i < s.col.length; i += 4) {
      const y = s.pos[(i / 4) * 3 + 1];
      if (s.col[i + 3] > 240 && y > 0.6 && y < 2.4) L.push(Math.hypot(s.pos[(i / 4) * 3], s.pos[(i / 4) * 3 + 2]));
    }
    if (L.length < 6) return 0;
    L.sort((a, b) => a - b);
    const r = L[L.length >> 1];
    return r > 0.7 ? 0 : r;
  };
  const useSpecies = (p, s) => {
    const c = colOf(s);
    p.set('uLA', c.a);
    p.set('uLB', c.b);
    p.set('uBark', c.k);
    p.set('uBloom', c.m);
    p.set('uKind', c.w);
    p.set('uFlat', c.f);
    p.set('uGlowK', c.g);
    p.set('uTrunk', s.trunkR === undefined ? (s.trunkR = trunkOf(s)) : s.trunkR);
  };

  // 個体数と、互いに空ける距離(m)
  const TREES = {
    oak: 3,
    maple: 2,
    birch: 2,
    giant: 2,
    blossom: 2,
    moon: 2,
    olive: 2,
    dead: 2,
    willow: 2,
    pine: 3,
    cedar: 2,
    cypress: 2,
    palm: 3,
    bamboo: 2,
    kelp: 2,
    coral: 3,
  };
  const ROOM = {
    oak: 3.3,
    maple: 2.9,
    giant: 6.4,
    cedar: 3.4,
    willow: 3.4,
    bamboo: 2.0,
    cypress: 1.5,
    palm: 2.4,
    birch: 2.0,
    pine: 2.3,
    coral: 2.6,
    kelp: 1.8,
  };
  const LODK = { giant: 1.45, cedar: 1.35, kelp: 0.65, coral: 0.55 }; // 大木は遠くまで実体で描く
  const isTree = n => TREES[n] !== undefined;
  const hasLod = n => isTree(n) || n.startsWith('bush') || n === 'pampas' || n === 'shroom' || n === 'coralb';

  const layer = {
    name: 'foliage',
    order: 20,
    init() {
      geo = new Map();
      kinds = [];
      imp = null;
      CC = X.phone ? 192 : 256;
      if (!layer.cv) layer.cv = TG.atlas();
      atlas = TG.uploadAtlas(layer.cv);
      progLeaf = X.program('plant-leaf', VS, FS_LEAF, { SHADOW_TAPS: 4 });
      progSolid = X.program('plant-solid', VS, FS_SOLID, { SHADOW_TAPS: 4 });
      progD = X.program('plant-depth', VS, FS_D, { DEPTH: 1 });
      progB = X.program('plant-bake', VS, FS_B, { BAKE: 1 });
      progI = X.program('impostor', VS_I, FS_I);
      progR = X.program('rock', VS_R, FS_R, { SHADOW_TAPS: 4 });
      progRD = X.program('rock-depth', VS_R, 'void main(){}', { DEPTH: 1 });
      progF = X.program('flower', VS_F, FS_F);
      // 花の形: 0=上向きの一輪 1=立った穂
      const fl = q => {
        const p = [];
        const n = [];
        const u = [];
        const ix = [];
        const U = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ];
        const quad = (a, nn) => {
          const o = p.length / 3;
          for (let i = 0; i < 4; i++) {
            p.push(...a[i]);
            n.push(...nn);
            u.push(...U[i]);
          }
          ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
        };
        for (const a of [0, 1.57]) {
          const c = Math.cos(a) * 0.007;
          const s = Math.sin(a) * 0.007;
          quad(
            [
              [-c, 0, -s],
              [c, 0, s],
              [c * 0.6, 1, s * 0.6],
              [-c * 0.6, 1, -s * 0.6],
            ],
            [0, 0.8, 0.3, 0]
          );
        }
        if (q === 0) {
          const r = 0.5;
          quad(
            [
              [-r, 0.1, -r * 0.92],
              [r, 0.1, -r * 0.92],
              [r, -0.16, r * 0.92],
              [-r, -0.16, r * 0.92],
            ],
            [0, 0.9, 0.35, 1]
          );
        } else {
          for (const a of [0.3, 1.87]) {
            const c = Math.cos(a) * 0.5;
            const s = Math.sin(a) * 0.5;
            quad(
              [
                [-c, 0.62, -s],
                [c, 0.62, s],
                [c, -0.42, s],
                [-c, -0.42, -s],
              ],
              [s, 0.5, c, 1]
            );
          }
        }
        return {
          pos: new Float32Array(p),
          nrm: new Int8Array(n.map(v => v * 127)),
          uv: new Float32Array(u),
          index: new Uint16Array(ix),
        };
      };
      layer.fl = [fl(0), fl(1)];
      // 岩: 0-2 大岩 3-4 小岩 5 平石 / 壁は近・中・遠
      layer.rk = [
        [1, 2, 0.86],
        [2, 2, 0.74],
        [3, 2, 0.98],
        [4, 1, 0.66],
        [5, 1, 0.6],
        [6, 2, 0.36],
      ].map(([s, q, f]) => TG.rock(s, q, f));
      layer.rkL = [
        [1, 0.86],
        [2, 0.74],
        [3, 0.98],
      ].map(([s, f]) => TG.rock(s, 1, f));
      layer.rkW = [2, 1].map(q => [7, 8].map(s => TG.rock(s, q, 1.16)));
      // 頂点の並びは割った回数が同じならどの形も同じなので、形を表に入れて選べば、細かい形と粗い形の2回の命令で描ける
      const all = [...layer.rk, ...layer.rkL, ...layer.rkW[0], ...layer.rkW[1], layer.rk[4]];
      const tw = Math.max(...all.map(g => g.pos.length / 3));
      const T = new Float32Array(tw * all.length * 8);
      all.forEach((g, i) => {
        for (let k = 0; k < g.pos.length / 3; k++)
          for (let a = 0; a < 3; a++) {
            T[(i * 2 * tw + k) * 4 + a] = g.pos[k * 3 + a];
            T[(i * 2 * tw + tw + k) * 4 + a] = g.nrm[k * 4 + a] / 127;
            T[(i * 2 * tw + k) * 4 + 3] = g.nrm[k * 4 + 3] / 127;
          }
      });
      rkAll = all;
      rkTab = X.texture(T, { w: tw, h: all.length * 2, format: 'rgba16f_f', filter: 'nearest' });
      rkMesh = null;
    },

    // ---- 配置 ----
    *prebuild(zone) {
      const g = G.world.S;
      const bio = W.bio;
      const T = W.TM;
      const H = G.U.hash2;
      const rnd = N.rng(g.tw * 131 + g.th * 17 + zone.name.length * 7 + 3);
      const put = new Map(); // 種/個体 → 数値列
      const add = (name, v, x, z, sc, tint) => {
        const k = name + '/' + v;
        let a = put.get(k);
        if (!a) put.set(k, (a = []));
        const an = rnd() * 6.283;
        a.push(x, z, W.anyHeight(x, z) - 0.04 * sc, sc, Math.cos(an), Math.sin(an), tint === undefined ? rnd() : tint, rnd());
      };
      const tileAt = (x, z) => G.world.tile(Math.floor(x / T), Math.floor(z / T));
      const isWall = (x, z) => '#^_w~ *'.includes(tileAt(x, z) || ' ');
      const wallR = [[], []];
      const addWall = (x, y, z, sc, an) => {
        // 歩ける所へは 0.2m より出さない: 押し戻し、狭ければ縮める
        for (let it = 0; it < 3; it++) {
          let mx = 0;
          let mz = 0;
          let hit = 0;
          const R = sc * 0.92 - 0.2;
          if (R <= 0.1) break;
          for (let k = 0; k < 8; k++) {
            const c = Math.cos(k * 0.7854);
            const d = Math.sin(k * 0.7854);
            if (!isWall(x + c * R, z + d * R)) {
              mx -= c;
              mz -= d;
              hit++;
            }
          }
          if (!hit) break;
          const l = Math.hypot(mx, mz);
          if (l > 0.5) {
            x += (mx / l) * 0.26;
            z += (mz / l) * 0.26;
          } else sc *= 0.72;
          if (it === 2 && hit > 2) sc *= 0.8;
        }
        wallR[(rnd() * 2) | 0].push(x, z, y, sc, Math.cos(an), Math.sin(an), rnd(), rnd());
      };
      const rock = [[], [], [], [], [], []];
      const addRock = (v, x, z, sc, sink = 0.28) => {
        const an = rnd() * 6.283;
        rock[v].push(x, z, W.anyHeight(x, z) - sc * sink * 0.5 + sc * 0.26, sc, Math.cos(an), Math.sin(an), rnd(), rnd());
        if (sc > 0.4) W.occlude(x, z, sc * 1.35, 0.4);
      };
      const big = q => (q * 3) | 0;
      const small = q => 3 + ((q * 2) | 0);
      const of = (L, q) => L[Math.floor(q * L.length) % L.length];
      const pickB = q => of(bio.bush, q);
      const tall = []; // 立っている樹
      W.trunks = []; // 大樹の幹の丸い当たり [x, z, 半径, …](world.js の bump が読む)
      const room = (n, x, z, sc) => {
        const r = (ROOM[n] || 2.6) * sc;
        for (const t of tall) if (Math.hypot(t[0] - x, t[1] - z) < (r + t[2]) * 0.72) return false;
        return true;
      };
      const tree = (n, x, z, sc, tint) => {
        add(n, Math.floor(rnd() * TREES[n]), x, z, sc, tint);
        tall.push([x, z, (ROOM[n] || 2.6) * sc]);
        if (n === 'giant') W.trunks.push(x, z, 1.18 * sc);
        if (W.inMap(x, z)) {
          const wide = n === 'giant' ? 5.2 : n === 'cypress' || n === 'palm' || n === 'bamboo' ? 1.6 : 2.9;
          W.occlude(x, z, wide * sc, 0.5);
          W.occlude(x, z, (n === 'giant' ? 2.4 : 0.95) * sc, 0.5);
          W.thin(x, z, (n === 'giant' ? 1.9 : 0.85) * sc, 0.8);
        }
      };
      const bush = (n, x, z, sc) => {
        add(n, Math.floor(rnd() * 2), x, z, sc);
        W.occlude(x, z, 1.15 * sc, 0.55);
      };
      const closed = !!(zone.dark || zone.underwater || zone.indoor);
      const exits = (zone.exits || []).map(e => [(e.x + e.w / 2) * T, (e.y + e.h / 2) * T]);
      const nearExit = (x, z, r) => exits.some(e => Math.hypot(e[0] - x, e[1] - z) < r);
      // 門の口と、着いた時のカメラの前をふさがない(pad: 物の張り出し)
      const atMouth = (x, z, pad, back = 2.4) => W.mouthGap(x, z, back, 9) < pad;
      const edgeT = (x, y) => x === 0 || y === 0 || x === g.tw - 1 || y === g.th - 1;

      // ひときわ大きな一本(街の象徴)。到着地から見える縁に立てる
      if (bio.star) {
        const v = bio.view || [12, 12, -90];
        const a = (v[2] * Math.PI) / 180;
        const px = (v[0] + 0.5) * T + Math.cos(a) * 20 - Math.sin(a) * -4.6;
        const pz = (v[1] + 0.5) * T + Math.sin(a) * 20 + Math.cos(a) * -4.6;
        let best = null;
        let bd = 1e9;
        for (let y = 0; y < g.th; y++) {
          for (let x = 0; x < g.tw; x++) {
            const d = Math.hypot((x + 0.5) * T - px, (y + 0.5) * T - pz);
            if (g.grid[y][x] === 'T' && d < bd) {
              bd = d;
              best = [x, y];
            }
          }
        }
        if (best) tree(bio.star, (best[0] + 0.5) * T, (best[1] + 0.5) * T, 1.3, 0.6);
      }
      // 縁の1マス: 樹・若木・茂み・露頭を混ぜ、gap の分だけ向こうの景色を見せる
      const border = (x, y, px, pz, h, h2) => {
        const ox = x === 0 ? -1 : x === g.tw - 1 ? 1 : 0;
        const oz = y === 0 ? -1 : y === g.th - 1 ? 1 : 0;
        const kind = N.perlin(x * 0.27 + 5, y * 0.27 + 9) + 0.25 * N.perlin(x * 0.9, y * 0.9 + 3); // 数マスごとに顔ぶれが変わる
        const jx = (rnd() - 0.5) * 0.8;
        const jz = (rnd() - 0.5) * 0.8;
        const n = of(bio.edge.length ? bio.edge : bio.trees, H(x + 11, y + 3));
        const sc = 0.76 + 0.62 * h;
        const out = n === 'giant' ? 2.2 : 0.55;
        const tx = px + ox * out + jx;
        const tz = pz + oz * out + jz;
        // 旅の始まりに立つ所のまわりは、最初に見回した時に幹がレンズをふさがないよう、低い茂みだけにする
        if (zone.town && Math.hypot(px - 12.5 * T, pz - 14.5 * T) < 9 && G.world.zoneId === 'alba_town') {
          bush(pickB(h2), px + ox * 0.4 + jx, pz + oz * 0.4 + jz, 0.5 + 0.25 * rnd());
          return;
        }
        const open = N.perlin(x * 0.19 + 21, y * 0.19 + 2) * 1.3 + 0.5; // ひらけた区間をまとめて作る
        if (
          bio.edge.length &&
          open > bio.gap * 0.82 &&
          h2 > bio.gap * 0.5 &&
          room(n, tx, tz, sc) &&
          !nearExit(tx, tz, n === 'giant' ? 5.5 : 2.6) &&
          !atMouth(tx, tz, (ROOM[n] || 2.6) * sc * 0.62 + 0.9)
        ) {
          tree(n, tx, tz, sc, h);
          bush(pickB(h2), px - ox * 0.15 + jx, pz - oz * 0.15 + jz, 0.55 + 0.3 * rnd());
          return;
        }
        if (atMouth(px, pz, 1.4)) {
          // 門の脇: 低い石と草だけ
          addRock(small(rnd()), px + jx, pz + jz, 0.3 + 0.25 * rnd(), 0.4);
          return;
        }
        if (kind > 0.14) {
          // 岩の露頭
          addRock(big(rnd()), px + ox * 0.3 + jx, pz + oz * 0.3 + jz, 0.8 + 0.7 * h2, 0.6);
          addRock(
            small(rnd()),
            px - ox * 0.3 + (rnd() - 0.5) * 1.5,
            pz - oz * 0.3 + (rnd() - 0.5) * 1.3,
            0.3 + 0.35 * rnd(),
            0.5
          );
          if (h > 0.4) bush(pickB(h2), px + jx * 1.6, pz + jz * 1.6, 0.5 + 0.25 * rnd());
          return;
        }
        const cl = 0.5 + 1.1 * N.perlin(x * 0.71 + 11, y * 0.71 + 4) + 0.35 * (rnd() - 0.5);
        bush(pickB(h), px + ox * 0.4 + jx, pz + oz * 0.4 + jz, 0.55 + 0.7 * clamp01(cl));
        bush(pickB(h2), px + ox * (1.4 + rnd()) - jx * 1.4, pz + oz * (1.4 + rnd()) - jz * 1.4, 0.42 + 0.45 * rnd());
        if (h > 0.72) addRock(small(rnd()), px - ox * 0.4 + jx, pz - oz * 0.4 + jz, 0.25 + 0.3 * rnd(), 0.5);
      };
      const N4 = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      const hedge = bio.wallH < 2 && bio.wallH > 0 && !bio.floor && !closed; // 街の縁: 低い石の土手に植え込みと並木
      for (let y = 0; y < g.th; y++) {
        if (y % 6 === 5) yield null;
        for (let x = 0; x < g.tw; x++) {
          const c = g.grid[y][x];
          const h = H(x, y);
          const h2 = H(x * 3 + 7, y * 5 + 1);
          const px = (x + 0.5) * T;
          const pz = (y + 0.5) * T;
          const e = edgeT(x, y);
          if (c === 'T' && bio.floor) continue;
          if (c === 'T' && !e) {
            let n = of(bio.trees, h);
            let sc = (n === 'giant' ? 0.72 : 0.82) + 0.4 * h2;
            if (!room(n, px, pz, sc)) {
              n = of(bio.trees.filter(q => q !== 'giant').concat('birch'), h2);
              if (closed) n = bio.trees[0];
              sc = 0.6 + 0.4 * h2;
            }
            if (nearExit(px, pz, 6.5)) sc *= n === 'dead' || n === 'willow' ? 0.5 : 0.8; // 出口の前は見通しを残す
            tree(n, px, pz, sc, h2);
            for (let i = 0; i < 2; i++) {
              const a = h * 6.283 + i * 2.6;
              if (rnd() < 0.7) bush(pickB(rnd()), px + Math.cos(a) * 0.85, pz + Math.sin(a) * 0.85, 0.42 + 0.22 * rnd());
            }
            if (rnd() < 0.5) addRock(small(rnd()), px + rnd() - 0.5, pz + rnd() - 0.5, 0.22 + 0.2 * rnd());
          } else if (c === 'T') border(x, y, px, pz, h, h2);
          else if (c === '#' && !bio.floor) {
            if (hedge && e) {
              border(x, y, px, pz, h, h2);
              if (atMouth(px, pz, 1.4)) continue;
              for (const [a, b] of N4) {
                const q = G.world.tile(x + a, y + b);
                if (q && !'# ~'.includes(q))
                  for (let i = 0; i < 2; i++)
                    addRock(
                      i ? small(rnd()) : big(rnd()),
                      px + a * 0.62 + b * (rnd() - 0.5) * 1.5,
                      pz + b * 0.62 + a * (rnd() - 0.5) * 1.5,
                      i ? 0.24 + 0.2 * rnd() : 0.36 + 0.22 * rnd(),
                      0.5
                    );
              }
              continue;
            }
            // 岩壁の裾と上に岩塊
            if (atMouth(px, pz, 1.7)) {
              addRock(small(rnd()), px, pz, 0.4 + 0.3 * rnd(), 0.5);
              continue;
            }
            if (h > 0.55) addRock(big(rnd()), px + (rnd() - 0.5) * 0.6, pz + (rnd() - 0.5) * 0.6, 0.8 + 0.8 * h2, 1.1);
            for (const [a, b] of N4) {
              const q = G.world.tile(x + a, y + b);
              if (q && !'# ~'.includes(q) && H(x * 7 + a, y * 9 + b) > 0.35)
                addRock(
                  small(rnd()),
                  px + a * 0.85 + (rnd() - 0.5) * 0.8,
                  pz + b * 0.85 + (rnd() - 0.5) * 0.8,
                  0.3 + 0.4 * rnd(),
                  0.6
                );
            }
            if (h2 > 0.7 && (bio.dens > 0.2 || closed)) bush(pickB(h), px, pz, 0.7 + 0.3 * rnd());
            const n = of(bio.edge.length ? bio.edge : bio.trees, h);
            if (bio.sur === 'seabed' && e) {
              if (room(n, px, pz, 0.7)) tree(n, px, pz, 0.7 + 0.5 * h2);
            } else if (h2 < 0.22 * (1.3 - bio.gap) && bio.edge.length && room(n, px, pz, 0.8) && !nearExit(px, pz, 4))
              tree(n, px, pz, 0.6 + 0.4 * h);
          } else if (c === '*' && !bio.floor)
            for (let i = 0; i < 2; i++)
              addRock(big(rnd()), px + (rnd() - 0.5) * 0.9, pz + (rnd() - 0.5) * 0.9, 0.55 + 0.5 * rnd(), 0.4);
          else if (c === '^') {
            for (const [a, b] of N4)
              if (G.world.tile(x + a, y + b) !== '^' && H(x * 5 + a, y * 3 + b * 7) > 0.3)
                addRock(
                  big(rnd()),
                  px + a * 0.62 + (rnd() - 0.5) * 0.5,
                  pz + b * 0.62 + (rnd() - 0.5) * 0.5,
                  0.5 + 0.5 * rnd(),
                  1.5 + rnd() * 1.4
                );
            if (h > 0.86 && bio.dens > 0.2) bush(pickB(h2), px, pz, 0.5 + 0.3 * h2);
          } else if (c === '_') {
            // 奈落のふち: 欠けた岩が並び、どこから先が無いのかを見せる
            for (const [a, b] of N4) {
              const q = G.world.tile(x + a, y + b);
              if (!q || q === '_') continue;
              const n = q === '=' ? 0 : 1 + (h > 0.5 ? 1 : 0);
              for (let i = 0; i < n; i++) {
                const t = rnd() - 0.5;
                addRock(big(rnd()), px + a * 0.72 + b * t * 1.4, pz + b * 0.72 + a * t * 1.4, 0.26 + 0.3 * rnd(), 1.1);
              }
            }
          } else if (c === 'h' && bio.dens > 0.1) {
            if (h > 0.55)
              add(bio.bush.includes('pampas') ? 'pampas' : 'reed', 0, px + rnd() - 0.5, pz + rnd() - 0.5, 0.8 + 0.3 * rnd());
          } else if ((c === '.' || c === ',') && !bio.floor) {
            if (h > 0.965) addRock(5, px, pz, 0.42 + 0.3 * h2, 0.7); // 平たい石(歩ける高さ)
            if (h2 > 0.9 && bio.dens > 0.2)
              add(rnd() < 0.6 ? 'weed' : 'fern', 0, px + rnd() - 0.5, pz + rnd() - 0.5, 0.45 + 0.3 * rnd());
            if (bio.deco && h < bio.deco)
              for (let i = 0; i < 2; i++) bush(pickB(rnd()), px + rnd() - 0.5, pz + rnd() - 0.5, 0.45 + 0.45 * rnd());
            if (closed && h > 0.9) bush(pickB(h2), px, pz, 0.35 + 0.3 * rnd());
          }
          // 水辺: 葦と濡れた石
          if (c === '~') {
            for (const [a, b] of N4) {
              const q = G.world.tile(x + a, y + b);
              if (!q || '~bw='.includes(q)) continue;
              const ex = px + a * 0.8;
              const ez = pz + b * 0.8;
              if (rnd() < 0.62 && bio.sur !== 'sea')
                for (let i = 0; i < 3; i++)
                  add(
                    'reed',
                    (rnd() * 2) | 0,
                    ex + (rnd() - 0.5) * 1.5 - a * 0.25,
                    ez + (rnd() - 0.5) * 1.5 - b * 0.25,
                    0.62 + 0.45 * rnd()
                  );
              if (rnd() < 0.6)
                for (let i = 0; i < 3; i++)
                  addRock(small(rnd()), ex + (rnd() - 0.5) * 1.7, ez + (rnd() - 0.5) * 1.7, 0.14 + 0.3 * rnd() * rnd(), 0.5);
            }
          }
        }
      }
      yield null;
      // 岩壁: 壁や崖の縁に沿って大きな岩を積み、押し出しただけの面を隠す
      const solid = c => c === '#' || c === '^';
      if (!bio.floor) {
        for (let y = 0; y < g.th; y++) {
          for (let x = 0; x < g.tw; x++) {
            const c = g.grid[y][x];
            if (!solid(c) || (hedge && edgeT(x, y))) continue;
            const px = (x + 0.5) * T;
            const pz = (y + 0.5) * T;
            if (atMouth(px, pz, 1.7)) continue;
            const top = c === '^' ? 2.5 : edgeT(x, y) ? W.rim : bio.wallH;
            for (const [a, b] of N4) {
              const q = G.world.tile(x + a, y + b);
              if (q === undefined || solid(q) || q === ' ' || x + a < 0 || y + b < 0 || x + a >= g.tw || y + b >= g.th) continue;
              const by = Math.min(0, W.heightAt(px + a * T * 0.75, pz + b * T * 0.75));
              const yb = by < -1 ? -0.4 : by;
              const an = Math.atan2(a, b);
              for (let i = 0; i < 2; i++) {
                const t = (i - 0.5) * 0.9 + (rnd() - 0.5) * 0.35;
                const bg = rnd() < 0.45;
                const o = bg ? 0.1 - 0.1 * rnd() : 0.34 - 0.1 * rnd();
                addWall(
                  px + a * o * T + b * t,
                  yb + (bg ? 0.5 : 0.02) + 0.25 * rnd(),
                  pz + b * o * T + a * t,
                  (bg ? 1.1 + 0.4 * rnd() : 0.42 + 0.36 * rnd()) * Math.min(1, 0.45 + top * 0.2),
                  an + (rnd() - 0.5) * 0.9
                );
              }
              if (top > 1.8) {
                const t = (rnd() - 0.5) * 0.9;
                const o = -0.1 - 0.16 * rnd();
                addWall(
                  px + a * o * T + b * t,
                  yb + top * 0.5 + 0.4 * rnd(),
                  pz + b * o * T + a * t,
                  1.15 + 0.5 * rnd(),
                  an + (rnd() - 0.5) * 0.8
                );
              }
              if (rnd() < 0.4) {
                const t = rnd() - 0.5;
                const o = -0.28 - 0.2 * rnd();
                addWall(
                  px + a * o * T + b * t,
                  yb + top * 0.74 + 0.2 * rnd(),
                  pz + b * o * T + a * t,
                  Math.min(1.5, top * 0.42) * (0.75 + 0.4 * rnd()),
                  an + (rnd() - 0.5)
                );
              }
            }
          }
        }
      }
      // 小石: 道端に半ば埋める
      const peb = [];
      const nP = bio.floor ? 0 : Math.min(1100, (g.tw * g.th) | 0);
      for (let i = 0; i < nP; i++) {
        const x = rnd() * W.w;
        const z = rnd() * W.d;
        const p = W.sample('path', x, z);
        const k = p > 0.12 && p < 0.62 ? 0.8 : W.sample('pathW', x, z) > 0.02 ? 0.2 : 0.05;
        if (rnd() > k || W.sample('water', x, z) > 0.45 || W.sample('house', x, z) > 0.1 || W.sample('pit', x, z) > 0.2) continue;
        const an = rnd() * 6.283;
        const s = 0.035 + 0.1 * Math.pow(rnd(), 2.6);
        peb.push(x, z, W.heightAt(x, z) - s * 0.08, s, Math.cos(an), Math.sin(an), rnd(), rnd());
      }
      yield null;
      // ゾーンの外: 近い林から遠い森へ
      const farP = [new Map(), new Map()];
      const cx = W.w / 2;
      const cz = W.d / 2;
      const clear = (x, z) => !(X.landmarks || []).some(L => Math.hypot(x - L.x, z - L.z) < L.r);
      const polar = d => {
        const an = rnd() * 6.283;
        const c = Math.cos(an);
        const s = Math.sin(an);
        const t = Math.min(W.w / 2 / Math.max(1e-4, Math.abs(c)), W.d / 2 / Math.max(1e-4, Math.abs(s)));
        return [cx + c * (t + d), cz + s * (t + d)];
      };
      if (X.country.ready && !closed && bio.farT.length) {
        const dense = bio.sur === 'forest';
        for (let ring = 0; ring < 3; ring++) {
          const R0 = [3.2, 34, 150][ring];
          const R1 = [34, 150, 560][ring];
          const M = [dense ? 420 : 240, 2300, 6200][ring];
          for (let i = 0; i < M; i++) {
            if (i % 1500 === 1499) yield null;
            const [x, z] = polar(R0 + (R1 - R0) * Math.sqrt(rnd()));
            const f = W.forestAt(x, z) + (ring === 0 ? (dense ? 0.5 : 0.16) : 0);
            if (f < 0.5 * (0.35 + 1.1 * rnd()) || !clear(x, z)) continue;
            const y = W.anyHeight(x, z);
            if (y < X.country.lakeY + 1 || (bio.far.sea && z > cz + W.d * 0.3)) continue;
            if (W.inMap(x, z) && (W.sample('path', x, z) > 0.02 || W.sample('water', x, z) > 0.05)) continue;
            if (
              Math.abs(W.anyHeight(x + 3, z) - W.anyHeight(x - 3, z)) + Math.abs(W.anyHeight(x, z + 3) - W.anyHeight(x, z - 3)) >
              7
            )
              continue;
            const hi = S(14, 70, y);
            const near = ring === 0;
            let n = of(near ? bio.edge.concat(bio.farT) : bio.farT, rnd());
            if (rnd() < hi && bio.farT.includes('pine')) n = 'pine';
            const sc = (0.8 + 0.6 * rnd()) * (ring === 2 ? 1.2 : 1);
            if (near) {
              if (nearExit(x, z, 6) || atMouth(x, z, (ROOM[n] || 2.6) * sc + 1.5) || !room(n, x, z, sc)) continue;
              tree(n, x, z, sc);
              if (rnd() < 0.5) bush(pickB(rnd()), x + 3.2 * (rnd() - 0.5), z + 3.2 * (rnd() - 0.5), 0.8 + 0.4 * rnd());
            } else {
              const k = n + '/' + Math.min((rnd() * TREES[n]) | 0, 1);
              const m = farP[ring - 1];
              let a = m.get(k);
              if (!a) m.set(k, (a = []));
              const yw = rnd() * 6.283;
              a.push(x, z, y - 0.25 * sc, sc, Math.cos(yw), Math.sin(yw), rnd(), 0);
            }
          }
        }
      }
      if (!bio.floor && bio.sur !== 'none') {
        // 外の草地にも岩と茂みを点々と
        for (let i = 0; i < 90; i++) {
          const [x, z] = polar(3 + 24 * rnd());
          if (W.sample('path', x, z) > 0.02 || W.sample('water', x, z) > 0.02 || atMouth(x, z, 3)) continue;
          if (rnd() < 0.38) addRock(big(rnd()), x, z, 0.4 + 1.1 * rnd() * rnd(), 0.6);
          else if (closed && rnd() < 0.7) tree(of(bio.edge, rnd()), x, z, 0.8 + 0.6 * rnd());
          else if (bio.dens > 0.2) bush(pickB(rnd()), x, z, 0.7 + 0.5 * rnd());
        }
      }
      layer.data = { put, wallR, rock, peb, farP, F: bio.flowers > 0 ? layer.plantFlowers(g, rnd) : [[], []] };
    },
    // 花: ノイズの帯で群れ咲く
    plantFlowers(g, rnd) {
      const bio = W.bio;
      const T = W.TM;
      const F = [[], []];
      const COL = {
        daisy: ['#ffffff', '#fff6e2'],
        butter: ['#ffd84a', '#ffe27a'],
        poppy: ['#ff5a3c', '#ff7a4a'],
        blue: ['#6f86ff', '#8d7bff'],
        pink: ['#ff9ec4', '#ffc0dc'],
        moon: ['#dfe6ff', '#b9c6ff'],
        sage: ['#8a6fd0', '#b57ad0'],
        heath: ['#d77aa8', '#c990c8'],
      };
      const put = (x, z, boost) => {
        if (W.grassAt(x, z) < 0.3) return;
        const a = N.fbm(x / 9 + 5, z / 9 + 2, 2);
        const b = N.perlin(x / 23 + 9, z / 23);
        const c = N.perlin(x / 3.1, z / 3.1);
        if (rnd() > boost + S(0.06, 0.42, a + 0.35 * c) * 0.85 * bio.flowers) return;
        const L = bio.bloom;
        let t = L[Math.floor(clamp01(b * 0.95 + 0.5) * 0.999 * L.length)];
        if (rnd() < 0.12) t = L[(rnd() * L.length) | 0];
        const sage = t === 'sage' || t === 'heath';
        const sp = sage || t === 'blue' || t === 'pink' || (t === 'moon' && rnd() < 0.35);
        // 穂の花は、ひと所にまとまって咲く。まばらに1本ずつ立てない
        if (sp && rnd() > S(-0.02, 0.2, c) + boost * 0.4) return;
        const cell = sage ? 15 : sp ? 14 : t === 'daisy' || t === 'moon' ? 12 : 13;
        const ca = X.lin(COL[t][0]);
        const cb = X.lin(COL[t][1]);
        const cm = rnd();
        const cl = 0.72 + 0.4 * rnd(); // 咲き始めと盛りで、色の濃さが違う
        const col = [0, 1, 2].map(j => (ca[j] + (cb[j] - ca[j]) * cm) * cl);
        const an = rnd() * 6.283;
        const i =
          Math.min(W.nz - 1, Math.max(0, Math.round((z - W.oz) / W.R))) * W.nx +
          Math.min(W.nx - 1, Math.max(0, Math.round((x - W.ox) / W.R)));
        const gh = W.M2[i * 4] / 255;
        const sz = sp ? 0.26 + 0.26 * rnd() * rnd() + 0.08 * rnd() : t === 'butter' ? 0.075 + 0.03 * rnd() : 0.11 + 0.05 * rnd();
        F[sp ? 1 : 0].push(
          x,
          z,
          W.anyHeight(x, z),
          sz,
          Math.cos(an),
          Math.sin(an),
          cell,
          rnd(),
          col[0],
          col[1],
          col[2],
          sp ? sz * 0.4 : Math.max(0.12, gh * 0.84 + 0.05 + 0.08 * rnd())
        );
      };
      for (let y = 0; y < g.th; y++) {
        for (let x = 0; x < g.tw; x++) {
          const c = g.grid[y][x];
          const f = c === 'F';
          const n = f ? 56 : c === '.' || c === ',' ? 12 : 0;
          for (let i = 0; i < n; i++) {
            const k = f ? 1.58 : 0.8;
            put((x + 0.5 + (rnd() + rnd() - 1) * k) * T, (y + 0.5 + (rnd() + rnd() - 1) * k) * T, f ? 0.85 : 0);
          }
        }
      }
      for (let i = 0; i < 2400; i++) {
        const x = -14 + rnd() * (W.w + 28);
        const z = -14 + rnd() * (W.d + 28);
        if (x > 0 && z > 0 && x < W.w && z < W.d) continue;
        put(x, z, 0.02);
      }
      return F;
    },
    *build() {
      const D = layer.data;
      kinds = [];
      for (const [k, a] of D.put) {
        const [name, vs] = k.split('/');
        const v = +vs;
        const lod = hasLod(name);
        const q = { name, v, a: new Float32Array(a), n: a.length / 8, tree: isTree(name), row: -1, k: LODK[name] || 1 };
        q.g0 = shapeOf(name, v, 0);
        if (lod) {
          q.g1 = shapeOf(name, v, 1);
          q.g2 = shapeOf(name, v, 2);
        }
        kinds.push(q);
        yield null;
      }
      // 焼き絵: この土地の樹種。行が足りないときは同じ種の別の個体で代える
      const want = [];
      for (const q of kinds.filter(o => o.tree).sort((a, b) => b.n - a.n)) want.push(q.name + '/' + q.v);
      for (const m of D.farP) for (const k of m.keys()) if (!want.includes(k)) want.unshift(k);
      const rows = [];
      const seen = new Set();
      for (const k of want) {
        const n = k.split('/')[0];
        if (rows.length < ROWS && !seen.has(n)) {
          seen.add(n);
          rows.push(k);
        }
      }
      for (const k of want) if (rows.length < ROWS && !rows.includes(k)) rows.push(k);
      const rowOf = k => {
        const i = rows.indexOf(k);
        return i >= 0 ? i : rows.findIndex(r => r.split('/')[0] === k.split('/')[0]);
      };
      for (const k of rows) shapeOf(k.split('/')[0], +k.split('/')[1], 0);
      impRows = rows;
      if (progB.ready) this.bake();
      yield null;
      for (const q of kinds) if (q.tree) q.row = rowOf(q.name + '/' + q.v);
      farSets = D.farP.map((m, i) => {
        const all = [];
        for (const [k, a] of m) {
          const r = rowOf(k);
          if (r < 0) continue;
          for (let j = 7; j < a.length; j += 8) a[j] = r;
          for (const v of a) all.push(v);
        }
        const sc = X.scatter(new Float32Array(all), 8, i ? 60 : 24, i ? 760 : 260);
        sc.max = i ? 780 : 260;
        return sc;
      });
      // 岩
      for (const s of flowers) s.mesh.dispose();
      flowers = [];
      rocks = [];
      if (!rkMesh || rkMesh[0].dead) {
        const make = (g, cap) => {
          const m = X.mesh({ count: g.index.length, index: g.index, instances: inst(cap), instanceCount: 0 });
          m.buf = new Float32Array(cap * 8);
          return m;
        };
        rkMesh = [make(layer.rk[0], 480), make(layer.rk[3], 1800), make(layer.rk[3], 480)]; // 細かい形・粗い形・影
      }
      // shape: 形の番目
      const rk = (shape, arr, cap, max, sh, min = 0) => {
        if (!arr.length) return;
        const a = new Float32Array(arr);
        for (let i = 6; i < a.length; i += 8) a[i] = shape + a[i] * 0.99;
        const sc = X.scatter(a, 8, 8, cap);
        sc.fine = rkAll[shape].index.length === layer.rk[0].index.length ? 0 : 1;
        sc.sh = sh;
        sc.max = max;
        sc.min = min;
        rocks.push(sc);
      };
      D.rock.forEach((a, i) => {
        if (i > 2) return rk(i, a, 160, 34, false);
        rk(i, a, 50, 13, false, 0.001);
        rk(6 + i, a, 160, 80, true, 13);
      });
      rk(PEB, D.peb, 260, 11, false);
      D.wallR.forEach((a, i) => {
        rk(9 + i, a, 60, 11, false, 0.001);
        rk(11 + i, a, 330, 70, false, 11);
      });
      yield null;
      D.F.forEach((a, i) => {
        if (!a.length) return;
        const g = layer.fl[i];
        const sc = X.scatter(new Float32Array(a), 12, 6, 1300);
        sc.mesh = X.mesh({
          attributes: {
            aPos: { data: g.pos, size: 3 },
            aNrm: { data: g.nrm, size: 4, norm: true },
            aUV: { data: g.uv, size: 2 },
          },
          index: g.index,
          instances: {
            iA: { data: new Float32Array(sc.cap * 12), size: 4, stride: 48, dynamic: true },
            iB: { from: 'iA', data: null, size: 4, stride: 48, offset: 16, type: 5126 },
            iC: { from: 'iA', data: null, size: 4, stride: 48, offset: 32, type: 5126 },
          },
          instanceCount: 0,
        });
        flowers.push(sc);
      });
      if (!impMesh || impMesh.dead) {
        impBuf = new Float32Array(ICAP * 8);
        impMesh = X.mesh({ count: 6, index: new Uint16Array([0, 1, 2, 2, 1, 3]), instances: inst(ICAP), instanceCount: 0 });
      }
      layer.data = null;
    },
    // 遠い木の絵がまだなら、シェーダがそろった所で焼く(それまで遠い木は出ない)
    update() {
      if (impRows && progB.got) this.bake();
    },
    bake() {
      const gl = X.gl;
      const rows = impRows;
      progB.use();
      if (X.skip) return; // 初めての描画の順番待ち
      impRows = null;
      const w = CC * COLS;
      const h = CC * ROWS;
      if (!imp) {
        const k = X.phone ? 1 : 0; // 電話では、遠い樹の凹凸の絵を半分の大きさで持つ(3MB 減る)
        imp = {
          a: X.texture(null, { w, h, format: 'rgba8', mips: true }),
          n: X.texture(null, { w: w >> k, h: h >> k, format: 'rgba8', mips: true }),
          fb: gl.createFramebuffer(),
          to: gl.createFramebuffer(),
        };
        gl.bindFramebuffer(gl.FRAMEBUFFER, imp.to);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, imp.n.h, 0);
      }
      const full = X.texture(null, { w, h, format: 'rgba8' }); // 焼く間だけ
      gl.bindFramebuffer(gl.FRAMEBUFFER, imp.fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, imp.a.h, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, full.h, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      // 奥行きは焼く間だけ持つ
      const rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      progB.use();
      progB.tex('uLeaf', atlas);
      const b = (u, t) => {
        gl.activeTexture(gl.TEXTURE0 + u);
        gl.bindTexture(t.target, t.h);
      };
      b(X.GLOBAL_TEX.uDetail, X.shared.detail);
      b(X.GLOBAL_TEX.uNoise, X.shared.noise);
      const V = X.m4.create();
      const P = X.m4.create();
      const M = X.m4.create();
      const one = new Float32Array([0, 0, 0, 1, 1, 0, 0.5, 0]);
      const ex = 1 / (1 - 2 * GUT);
      rows.forEach((k, row) => {
        const [n, v] = k.split('/');
        const g = shapeOf(n, +v, 0);
        const r = g.s.radius * 1.04;
        const hh = g.s.height * 1.03;
        impDim.set([r, hh, 0, 0], row * 4);
        useSpecies(progB, g.s);
        g.mesh.update('iA', one);
        const my = (hh - 0.3) / 2;
        const ry = ((hh + 0.3) / 2) * ex;
        for (let c = 0; c < COLS; c++) {
          const a = (c * Math.PI) / 2;
          const d = 60;
          const el = 0.1;
          gl.viewport(c * CC, row * CC, CC, CC);
          X.m4.lookAt(V, [Math.sin(a) * d, d * el, Math.cos(a) * d], [0, 0, 0], [0, 1, 0]);
          X.m4.ortho(P, -r * ex, r * ex, my - ry, my + ry, 1, 140);
          X.m4.mul(M, P, V);
          progB.set('uBakeVP', M);
          g.mesh.draw(1);
        }
      });
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, imp.to);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, imp.n.w, imp.n.hgt, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, imp.fb);
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, null, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      full.dispose();
      gl.deleteRenderbuffer(rb);
      imp.a.mip();
      imp.n.mip();
    },

    // 近い樹を実体・簡略・絵に振り分ける
    classify(pass) {
      const cam = pass.cam;
      const tq = pass.q.reach;
      let ni = 0;
      for (const g of geo.values()) {
        g.pick.length = 0;
        g.near = 1e9;
      }
      const wood = W.zone && W.zone.biome === 'forest' ? 0.8 : 1; // 森は幹と幹が重なるので、細かい形は近くだけ
      for (const q of kinds) {
        const a = q.a;
        const R = q.g0.s.radius;
        const HH = q.g0.s.height * 0.5;
        const D0 = 13 * tq * q.k * wood;
        const D1 = 33 * tq * q.k * wood;
        const DM = q.tree ? 1e9 : Math.max((q.name === 'coralb' ? 30 : q.g1 ? 42 : 24) * tq, q.g1 ? 20 : 12); // 混んでも、目の前の茂みは消さない
        for (let i = 0; i < q.n; i++) {
          const o = i * 8;
          const x = a[o];
          const z = a[o + 1];
          const s = a[o + 3];
          const d = Math.hypot(x - cam[0], z - cam[2]);
          if (d > DM || !pass.visible(x, a[o + 2] + HH * s, z, Math.max(R, HH) * s * 1.15)) continue;
          const g = q.tree ? (d < D0 ? q.g0 : d < D1 ? q.g1 : null) : q.g1 && d > 8 * tq ? q.g1 : q.g0;
          if (g) {
            g.pick.push([d, a, o]);
            if (d < g.near) g.near = d;
          } else if (q.row >= 0 && ni < ICAP) {
            for (let j = 0; j < 7; j++) impBuf[ni * 8 + j] = a[o + j];
            impBuf[ni * 8 + 7] = q.row;
            ni++;
          }
        }
      }
      // 手前から描いて、隠れる葉を早く捨てる
      const list = [];
      for (const g of geo.values()) {
        const n = (g.n = Math.min(g.pick.length, CAP));
        if (!n) continue;
        g.pick.sort((p, q) => p[0] - q[0]);
        for (let i = 0; i < n; i++) {
          const [, a, o] = g.pick[i];
          for (let j = 0; j < 8; j++) g.buf[i * 8 + j] = a[o + j];
        }
        list.push(g);
      }
      list.sort((p, q) => p.near - q.near);
      return [list, ni];
    },
    // 岩をまとめて1回で描く。pick(群れ) が r.out に入れた数を返す
    rocks(k, pick) {
      const m = rkMesh && rkMesh[k];
      if (!m) return;
      let n = 0;
      for (const r of rocks) {
        const c = Math.min(pick(r), m.buf.length / 8 - n);
        if (c <= 0) continue;
        m.buf.set(r.out.subarray(0, c * 8), n * 8);
        n += c;
      }
      if (!n) return;
      m.update('iA', m.buf, n * 8);
      m.draw(n);
    },
    shadow(pass) {
      const F = X.frame;
      const sc = F.off.uShadowC;
      const k = X.env.keyDir;
      const sl = Math.min(6, Math.hypot(k[0], k[2]) / Math.max(k[1], 0.1));
      const SR = pass.q.shadowR;
      const gl = X.gl;
      const cam = pass.cam;
      for (const g of geo.values()) g.sn = 0;
      for (const q of kinds) {
        if (!q.g2) continue;
        const a = q.a;
        const R = q.g0.s.radius;
        const HH = q.g0.s.height * 0.5;
        const dm = (q.tree ? (q.name === 'kelp' || q.name === 'coral' ? 14 : W.zone && W.zone.biome === 'forest' ? 34 : 54) : 15) * pass.q.reach;
        const g = q.g2;
        for (let i = 0; i < q.n; i++) {
          const o = i * 8;
          const x = a[o];
          const z = a[o + 1];
          const s = a[o + 3];
          if (Math.abs(x - cam[0]) > dm || Math.abs(z - cam[2]) > dm) continue;
          if (!pass.visible(x, a[o + 2] + HH * s, z, Math.max(R, HH) * s)) continue;
          // 影が画面の範囲へ届かない樹は描かない
          if (Math.hypot(x - F.data[sc], z - F.data[sc + 2]) > SR + HH * 2 * s * sl + R * s) continue;
          if (g.sn >= CAP) break;
          for (let j = 0; j < 8; j++) g.buf[g.sn * 8 + j] = a[o + j];
          g.sn++;
        }
      }
      gl.disable(gl.CULL_FACE);
      progD.use();
      progD.tex('uLeaf', atlas);
      for (const g of geo.values()) {
        if (!g.sn) continue;
        g.mesh.update('iA', g.buf, g.sn * 8);
        g.mesh.draw(g.sn);
      }
      progRD.use();
      progRD.tex('uRocks', rkTab);
      this.rocks(2, r => (r.sh ? r.gather(pass, 40, 1.5) : 0));
    },
    draw(pass) {
      const gl = X.gl;
      const atc = X.scene.msaa > 1;
      const [list, near] = this.classify(pass);
      let ni = near;
      gl.disable(gl.CULL_FACE);
      progSolid.use();
      progSolid.tex('uLeaf', atlas);
      for (const g of list) {
        g.mesh.update('iA', g.buf, g.n * 8);
        if (!g.s.solid) continue;
        useSpecies(progSolid, g.s);
        g.mesh.draw(g.n, 0, g.s.solid);
      }
      gl.enable(gl.CULL_FACE);
      progR.use();
      const vn = W.bio.vein;
      const va = vn ? X.lin(vn[0]) : [0, 0, 0];
      progR.set('uVein', va[0], va[1], va[2], vn ? 1 : 0);
      progR.set('uVeinB', vn ? X.lin(vn[1]) : [0, 0, 0]);
      progR.tex('uRocks', rkTab);
      for (const f of [0, 1])
        this.rocks(f, r => (r.fine !== f ? 0 : r.min ? r.gather(pass, r.max, 1.5, r.min < 0.01 ? -1 : r.min, true) : r.gather(pass, r.max * pass.q.reach, 1)));
      gl.disable(gl.CULL_FACE);
      if (atc) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      progLeaf.use();
      progLeaf.tex('uLeaf', atlas);
      for (const g of list) {
        const m = g.s.index.length - g.s.solid;
        if (!m) continue;
        useSpecies(progLeaf, g.s);
        g.mesh.draw(g.n, g.s.solid, m);
      }
      if (flowers.length) {
        progF.use();
        progF.tex('uLeaf', atlas);
        progF.set('uFG', (W.bio.glow || 0) * (0.12 + X.env.night));
        for (const f of flowers) {
          const n = f.gather(pass, Math.max(18, 33 * pass.q.reach), 1);
          if (!n) continue;
          f.mesh.update('iA', f.out, n * 12);
          f.mesh.draw(n);
        }
      }
      for (const s of farSets) {
        const n = Math.min(s.gather(pass, s.max, 9), ICAP - ni);
        if (n <= 0) continue;
        impBuf.set(s.out.subarray(0, n * 8), ni * 8);
        ni += n;
      }
      if (ni && imp && !impRows) {
        progI.use();
        progI.tex('uImpA', imp.a);
        progI.tex('uImpN', imp.n);
        progI.set('uDim', impDim);
        impMesh.update('iA', impBuf, ni * 8);
        impMesh.draw(ni);
      }
      if (atc) gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    },
    get atlas() {
      return atlas;
    },
  };
  const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
  X.foliage = layer;
  X.layer(layer);
})();
