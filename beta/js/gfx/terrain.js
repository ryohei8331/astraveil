'use strict';
// ASTRAVEIL フル3D: 地形の描画。近景は高さテクスチャを読む格子(3段階LOD)、遠景は同心の帯メッシュ。
(() => {
  const X = G.gfx,
    W = X.world,
    N = X.noise;
  let grids = null,
    texH = null,
    texA = null,
    texB = null,
    chunks = [],
    prog = null,
    progD = null,
    instBuf = [];
  const CH = 8,
    LODN = [20, 10, 4];

  const VS = `
#include <frame>
#include <util>
#include <cut>
uniform highp sampler2D uHeightMap;
in vec3 aPos; in vec4 iA; // iA: 原点xz, 大きさ
out vec3 vP; out vec3 vN;
void main(){
  vec2 xz=iA.xy+aPos.xz*iA.z; vec2 uv=(xz-uMap.xy)*uMap.zw;
  float h=textureLod(uHeightMap,uv,0.).r; vP=vec3(xz.x,h-aPos.y,xz.y); vN=vec3(0.,1.,0.);
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(vP,1.);
#else
  vP.y=cutY(xz,h)-aPos.y;
  gl_Position=uViewProj*vec4(vP,1.);
#endif
}`;

  const FS = `
#include <frame>
#include <lighting>
#include <ground>
#include <output>
uniform highp sampler2DArray uDetail; uniform float uWaterY; uniform sampler2D uTintMap;
in vec3 vP; in vec3 vN;
vec3 dn(vec4 t){ return vec3(t.xy*2.-1.,0.); }
void main(){
  vec3 V=normalize(uCamPos-vP); float dist=distance(uCamPos,vP);
  float nearK=1.-smoothstep(18.,60.,dist);
  vec2 uv=mapUV(vP.xz); vec4 hm=texture(uHeightMap,uv), m=texture(uMatMap,uv), m2=texture(uMatMap2,uv);
  vec3 Ng=normalize(vec3(hm.g,sqrt(max(1.-hm.g*hm.g-hm.b*hm.b,.01)),hm.b)); float ao=hm.a;
  // 切り立った面は必ず岩に(地図の解像度より急な崖でも草が貼り付かない)
  vec3 gn=normalize(cross(dFdx(vP),dFdy(vP))); if(dot(gn,V)<0.) gn=-gn; float st=smoothstep(.62,.38,abs(gn.y)); m.g=max(m.g,st); m2.a*=1.-st; m.a*=1.-st; Ng=normalize(mix(Ng,gn,st*.6));
  // 沈めた岩壁は、図の上では崖でも目の前では平ら。実際の面で貼らないと模様が長く伸び、すそに隠れていた道の図も出てしまう
  if(uCut.x>0.){ float low=uCut.x*smoothstep(.06,.30,hm.r-vP.y); Ng=normalize(mix(Ng,gn,low)); m.g=max(m.g,low*smoothstep(.05,.3,m2.a+m.a)); m2.a*=1.-low; m.a*=1.-low; }
  vec3 P=vP; float n1=texture(uNoise,P.xz/6.3).g;
  // ---- 草の地肌 ----
  vec4 tm=texture(uTintMap,uv); vec3 gt=tm.rgb*tm.rgb*1.6;
  float g=gust(P.xz);
  vec4 dG=texture(uDetail,vec3(P.xz*.62,1.));
  vec3 cG=gt*mix(.80,(.46+.62*dG.a)*(.55+.55*dG.b),nearK*.9);
  cG*=1.+.16*(g-.35)*(1.-nearK*.6);
  // 葉の足元は光が届かない: 近くでは根の暗さに合わせ、遠くでは葉の平均色へ
  cG*=mix(vec3(1.),vec3(.50,.56,.50),smoothstep(.15,.65,m.b)*(1.-smoothstep(12.,46.,dist)));
  // ---- 土と小石 ----
  vec4 dS=texture(uDetail,vec3(P.xz*.44,0.)), dS2=texture(uDetail,vec3(P.zx*.13+.3,0.));
  float peb=smoothstep(.50,.66,dS.b);
  vec3 cS=uSoil.rgb*(.52+.50*dS.a+.55*(dS2.a-.4))*mix(vec3(1.),vec3(.80,.78,.76),smoothstep(.45,.62,texture(uNoise,P.xz/4.1).g)*.6);
  cS=mix(cS, mix(uRock.rgb,uSoil.rgb,.35)*(.62+.75*dS.a), peb*.75);
  // ---- 岩(二面投影)。貼る向きは実際の面で決める(図の法線だと崖で伸びる) ----
  vec3 an=abs(normalize(mix(Ng,gn,st))); vec4 dR; vec3 rn=vec3(0.);
  float steep=smoothstep(.55,.80,an.y);
  vec4 rS=(an.x>an.z)?texture(uDetail,vec3(P.zy*.16,2.)):texture(uDetail,vec3(P.xy*.16,2.));
  vec4 rT=texture(uDetail,vec3(P.xz*.16,2.)); dR=mix(rS,rT,steep);
  vec2 rq=dR.xy*2.-1.; rn=mix((an.x>an.z)?vec3(0.,rq.y,rq.x):vec3(rq.x,rq.y,0.), vec3(rq.x,0.,rq.y), steep);
  vec4 rF=(steep>.5)?texture(uDetail,vec3(P.xz*.61,2.)):(an.x>an.z)?texture(uDetail,vec3(P.zy*.61,2.)):texture(uDetail,vec3(P.xy*.61,2.)); float fk=(1.-smoothstep(10.,30.,dist)); vec2 rf=(rF.xy*2.-1.)*fk*.5; rn+=mix((an.x>an.z)?vec3(0.,rf.y,rf.x):vec3(rf.x,rf.y,0.),vec3(rf.x,0.,rf.y),steep);
  float strata=texture(uNoise,vec2(P.y*.09+n1*.05,P.x*.004+P.z*.003)).g;
  vec3 cR=uRock.rgb*(.42+.62*dR.a+.42*(strata-.5))*(.56+.62*dR.b)*mix(1.,.74+.58*rF.b,fk);
  cR=mix(cR,cR*vec3(1.12,.98,.82),smoothstep(.4,.7,texture(uNoise,P.xz/31.+P.y*.02).r)*.6);
  // 地層: 崖の面だけ、段ごとに色が変わり、段の下が影になって上の角が光る
  float ly=P.y*.92+texture(uNoise,P.xz/46.).r*3.4+(n1-.5)*.16+(dR.b-.5)*.22, lf=fract(ly), wl=1.-steep, lc=(1.-smoothstep(0.,.16,lf))*wl;
  cR*=mix(1.,.80+.42*hash12(vec2(floor(ly),3.)),wl)*(1.-.46*lc)*(1.+.24*smoothstep(.74,.97,lf)*wl); rn.y+=(smoothstep(.70,.95,lf)*.8-lc*.7)*wl;
  // ---- 砂・石畳 ----
  vec4 dD=texture(uDetail,vec3(P.xz*.30,3.)); vec3 cD=mix(uSoil.rgb*(uMisc.w<0.?.62:1.05),uMisc.w<0.?vec3(.19,.23,.20):vec3(.58,.455,.285),.6)*(.60+.50*dD.a)*(.86+.28*n1);
  vec4 dL=texture(uDetail,vec3(P.xz*.37,4.)); vec3 cL=mix(uRock.rgb,uSoil.rgb,.42)*(.36+.78*dL.a)*(.72+.5*texture(uNoise,P.xz/3.7).g); cL=mix(cL,gt*.55,(1.-smoothstep(.20,.34,dL.b))*smoothstep(.42,.60,n1+.1)*uGrassA.w*.85);
  // ---- 高さで競わせる混合: 小石は草の隙間から、草は石の縁からのぞく ----
  float wS=smoothstep(-.14,.14, m.r-.5+(dS.b-dG.b)*.42+(n1-.5)*.34);
  float wR=smoothstep(-.12,.12, m.g-.5+(dR.b-.4)*.50+(n1-.5)*.22);
  float wD=smoothstep(-.16,.16, m.a-.5+(n1-.5)*.5);
  float wL=smoothstep(-.10,.10, m2.a-.5+(dL.b-.35)*.55);
  vec3 c=cG; float hgt=dG.b*.6; vec3 dnm=dn(dG).xzy*.55; float gl=.05, tr=.32;
  c=mix(c,cS,wS); hgt=mix(hgt,dS.b,wS); dnm=mix(dnm,dn(dS).xzy*.80,wS); tr*=1.-wS;
  c=mix(c,cD,wD); hgt=mix(hgt,dD.b,wD); dnm=mix(dnm,dn(dD).xzy*.5,wD); tr*=1.-wD;
  c=mix(c,cL,wL); hgt=mix(hgt,dL.b,wL); dnm=mix(dnm,dn(dL).xzy*.95,wL); gl=mix(gl,.22,wL); tr*=1.-wL;
  c=mix(c,cR,wR); hgt=mix(hgt,dR.b,wR); dnm=mix(dnm,rn*1.05,wR); gl=mix(gl,.16,wR); tr*=1.-wR;
  // 日陰の斜面と岩の上に苔
  float moss=wR*smoothstep(.35,.85,Ng.y+(n1-.5)*.6)*uGrassA.w*.75; c=mix(c,gt*.62*(.6+.7*dR.b),moss);
  // 水際は濡れて暗く照る
  float wet=(1.-smoothstep(uWaterY+.02,uWaterY+.24+n1*.12,P.y))*step(.01,uWaterY+1.)*step(-6.,P.y); 
  wet=max(wet,uMisc.y*.7); c*=mix(vec3(1.),vec3(.52,.50,.50),wet*(1.-tr*1.5)); gl=mix(gl,.62,wet*.8);
  // 水たまり: 道の低い所が空を映す
  float pud=0.; if(uMisc.y>.02){ float pn=texture(uNoise,P.xz/8.7+.17).r*.55+n1*.45; pud=smoothstep(.0,.35,uMisc.y)*smoothstep(.535,.575,pn-(hgt-.4)*.09+(uMisc.y-1.)*.05)*max(max(wS,wL),wD)*(1.-wR)*smoothstep(.90,.975,Ng.y); c*=1.-.55*pud; }
  c=mix(c,snowOn(c,Ng.y,n1+(hgt-.5)*.3),1.-.35*max(wS,wL)); if(uAmbMid.w>.01) gl*=1.-.6*uAmbMid.w;
  // 奈落は底へ向かって闇に沈む
  float deep=smoothstep(-1.,-11.,P.y)*step(-60.,-P.y+0.)*smoothstep(.2,.6,m.g); c*=1.-.93*deep; ao*=1.-.9*deep;
  vec3 Nn=normalize(Ng+dnm*mix(.25,1.,1.-smoothstep(10.,50.,dist)));
  if(pud>.01){ vec2 rp=texture(uNoise,P.xz*.9+uTime*vec2(.031,.023)).gb-.5; Nn=normalize(mix(Nn,vec3(rp.x*.07,1.,rp.y*.07),pud)); }
  Surface s=surface(c,Nn);
  s.ao=ao*mix(1.,.45+.62*hgt,.85*max(nearK,.35)); s.gloss=gl; s.rim=.12; s.trans=tr*.55;
  if(pud>.01){ float nv=max(dot(Nn,V),0.); vec3 R=reflect(-V,Nn); s.gloss=mix(s.gloss,.9,pud); s.emissive=skyBase(normalize(vec3(R.x,abs(R.y)+.03,R.z)))*pud*(.05+.85*pow(1.-nv,3.))*mix(.55,1.,ao); }
  vec3 col=shade(s,P,V);
  // 地面を這う近景の照りをほんの少し
  outColor=encodeColor(applyFog(col,P),1.);
}`;

  // ---- 特別な床 ----
  // FLOOR 1:星鋼の板(光る 'g' が回路でつながる) 2:星の海をのぞく黒い硝子 3:音盤のような石の輪 4:水鏡の下の白い石
  const FS_FLOOR = `
#include <frame>
#include <lighting>
#include <ground>
#include <output>
uniform highp sampler2DArray uDetail; uniform vec4 uMid; // 中心xz, 半径
in vec3 vP; in vec3 vN;
float gAt(vec2 c){ return step(.5,textureLod(uMatMap,mapUV((c+.5)*1.6),0.).a); }
// 光るタイルを線でつなぐ。返り値: x=線 y=まわりのにじみ
vec2 circuit(vec2 t){
  vec2 c=floor(t), f=fract(t)-.5; if(gAt(c)<.5) return vec2(0.);
  float w=max(fwidth(t.x),fwidth(t.y)), d=abs(length(f)-.19), hx=abs(abs(f.y)-.055), hy=abs(abs(f.x)-.055);
  if(abs(f.x)>.185&&gAt(c+vec2(sign(f.x),0.))>.5) d=min(d,hx);
  if(abs(f.y)>.185&&gAt(c+vec2(0.,sign(f.y)))>.5) d=min(d,hy);
  d=min(d,max(length(f)-.05,0.));
  return vec2(smoothstep(.016+w,.006,d)*min(1.,.03/max(w,.03)+.25),exp(-d*d*90.));
}
void main(){
  vec3 V=normalize(uCamPos-vP), P=vP; float dist=distance(uCamPos,P); vec2 uv=mapUV(P.xz); float ao=texture(uHeightMap,uv).a, nk=1.-smoothstep(14.,46.,dist);
  vec3 N=vec3(0.,1.,0.), em=vec3(0.), c; float gl=.4, me=0.; float px=max(fwidth(P.x),fwidth(P.z));
  float n0=texture(uNoise,P.xz/23.).r, n1=texture(uNoise,P.xz/5.1).g, n2=texture(uNoise,P.xz/1.3).b;
  vec3 teal=vec3(.16,.92,.86);
#if FLOOR==1
  vec2 b=P.xz/3.2; b.x+=.5*mod(floor(b.y),2.); vec2 id=floor(b), f=fract(b); float h=hash12(id+3.); vec2 e=(.5-abs(f-.5))*3.2; float ed=min(e.x,e.y);
  vec2 dr=e.x<e.y?vec2(sign(f.x-.5),0.):vec2(0.,sign(f.y-.5));
  float seam=1.-smoothstep(.02,.05+px,ed), bev=(1.-smoothstep(.05,.13,ed))*(1.-seam);
  float ins=h>.55?abs(ed-.42)-.012:9.; float gro=1.-smoothstep(0.,.018+px,ins);
  float rv=h>.55?length(e-vec2(.24)):9.; float riv=1.-smoothstep(.035,.05+px,rv);
  // 磨いた黒い石の板。縁に沿って真鍮の筋を象嵌し、ところどころ割れて、目地から錆と苔がにじむ
  vec4 d=texture(uDetail,vec3(P.xz*.21,2.)); float h2=fract(h*7.31), wear=smoothstep(.42,.70,n0*.6+n1*.5), old=smoothstep(.55,.05,ed)*wear;
  float crk=1.; if(h2>.62){ vec2 q=P.xz*.9+id*3.1; vec2 g=floor(q), r=fract(q); float m1=9., m2=9.; for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++){ vec2 o=vec2(float(i),float(j)); vec2 w=o+hash22(g+o)-r; float q2=dot(w,w); if(q2<m1){ m2=m1; m1=q2; } else m2=min(m2,q2); } crk=smoothstep(.0,.05+px,sqrt(m2)-sqrt(m1)); }
  c=mix(vec3(.050,.064,.078),vec3(.105,.122,.135),h)*(.72+.5*d.a)*(.86+.28*n1); c=mix(c,vec3(.17,.105,.065)*(.6+.7*n2),old*.65); c*=1.-.72*seam; c*=.35+.65*crk; c=mix(c,vec3(.62,.42,.19)*(.7+.5*n2),gro*(1.-wear*.6)); c=mix(c,vec3(.5,.36,.18),riv);
  N=normalize(vec3(dr.x,0.,dr.y)*bev*.7+vec3(d.x*2.-1.,0.,d.y*2.-1.)*(.07+.16*wear)*nk+vec3((h-.5)*.03,1.,(h2-.5)*.03));
  gl=mix(.70,.46,wear)*(1.-seam)*crk; me=max(.10,max(gro,riv)*.8*(1.-wear*.6));
  float dust=smoothstep(.52,.92,n1*.3+n0*.6+(1.-ao)*.75); c=mix(c,mix(vec3(.16,.15,.125),vec3(.075,.105,.045),smoothstep(.35,.7,n1))*(.75+.4*n2),dust*.7); gl*=1.-.7*dust; me*=1.-dust;
  vec2 k=circuit(P.xz/1.6); float pu=.42+.9*pow(.5+.5*sin((P.x*.8+P.z)*.42-uTime*1.5),5.); em=teal*(k.x*2.1+k.y*.10)*pu*(1.-.5*dust); c*=1.-.6*k.x; ao*=1.-.5*seam;
#elif FLOOR==2
  // 硝子の奥の星々: 深さの違う三枚を視線でずらす
  vec2 vo=V.xz/max(V.y,.18); c=vec3(.006,.009,.018); vec3 st=vec3(0.);
  for(int l=0;l<3;l++){ float dp=2.+float(l)*5.; vec2 q=(P.xz-vo*dp)*(1.15-.22*float(l)); vec2 g=floor(q), f=fract(q); float h=hash12(g+float(l)*41.); vec2 o=.2+.6*hash22(g+7.); float r=length(f-o)/(1.+dp*px*.5);
    st+=step(.62,h)*mix(vec3(.55,.80,1.),vec3(1.,.86,.62),fract(h*13.))*(exp(-r*r*420.)*2.4+exp(-r*r*40.)*.07)*(.7+.3*sin(uTime*(1.+2.*fract(h*7.))+h*60.))*(1.-.25*float(l)); }
  vec2 nq=(P.xz-vo*11.)/61.; float neb=smoothstep(.40,.78,texture(uNoise,nq+uTime*.0009).r*.7+texture(uNoise,nq*2.7).g*.4); st+=mix(vec3(.03,.10,.20),vec3(.20,.08,.24),texture(uNoise,nq*.7+.4).r)*neb*.85;
  vec2 t=P.xz/1.6, f=abs(fract(t)-.5); float gd=smoothstep(.492-px,.499,max(f.x,f.y)); vec2 k=circuit(t);
  em=st*(1.-.6*k.y)+vec3(.95,.74,.40)*(k.x*1.7+k.y*.06)*(.55+.45*sin(uTime*.8+P.x*.3+P.z*.2))+vec3(.12,.26,.36)*gd*.55; gl=.9; ao=mix(ao,1.,.4);
#elif FLOOR==3
  vec2 q=P.xz-uMid.xy; float r=length(q), an=atan(q.y,q.x)*.15915494+.5; float w=1.6, ri=floor(r/w), rf=fract(r/w); float sg=max(6.,floor(ri*6.+6.)); float a=an*sg+hash12(vec2(ri,3.)); float ai=floor(a), af=fract(a);
  float ew=min(rf,1.-rf)*w, ea=min(af,1.-af)*6.2831853*max(r,.5)/sg, ed=min(ew,ea), seam=1.-smoothstep(.012,.03+px,ed), h=hash12(vec2(ai,ri)+5.);
  vec2 ro=q/max(r,.01); vec4 d=texture(uDetail,vec3(P.xz*.33,4.));
  c=mix(uRock.rgb,uSoil.rgb,h*.8)*(.62+.5*h)*(.85+.3*n1); c*=mix(1.,.62,step(.5,fract(ri*.5))*.55); c*=1.-.6*seam;
  float gv=sin(r*42.)*smoothstep(.02,.004,px)*step(.5,fract(ri*.5)); // 音盤の溝
  N=normalize(vec3(ro.x,0.,ro.y)*gv*.16+vec3(0.,1.,0.)+vec3(d.x*2.-1.,0.,d.y*2.-1.)*.08*nk); gl=.72; me=.12;
  // 光の五線と、その上をめぐる音符
  float sr=r-uMid.z*.62, li=9.; for(int i=0;i<5;i++) li=min(li,abs(sr-float(i)*.42)); float five=smoothstep(.018+px,.006,li)*step(-.1,sr)*step(sr,1.8);
  float nt=0.; for(int i=0;i<9;i++){ float fi=float(i), aa=(fi*.698+uTime*(.05+.012*mod(fi,3.)))+.3*fi, rr=uMid.z*.62+.21*floor(hash12(vec2(fi,2.))*9.); vec2 v=q-vec2(cos(aa),sin(aa))*rr; vec2 tn=vec2(-sin(aa),cos(aa)); v=vec2(dot(v,tn)*.72,dot(v,vec2(cos(aa),sin(aa)))); nt=max(nt,smoothstep(.17,.13,length(v))+.35*exp(-dot(v,v)*9.)); }
  float wave=exp(-pow(fract(r/uMid.z*.5-uTime*.12)-.5,2.)*90.);
  em=vec3(1.,.70,.32)*(five*(.7+1.4*wave)+nt*1.5)+vec3(1.,.66,.30)*seam*(.05+wave*.45*step(.5,fract(ri*.5+.5)));
#else
  vec2 q=P.xz-uMid.xy; float r=length(q); vec2 t=P.xz/3.2, f=abs(fract(t)-.5); float ed=.5-max(f.x,f.y), h=hash12(floor(t)); vec4 d=texture(uDetail,vec3(P.xz*.12,2.));
  float vein=smoothstep(.06,.0,abs(texture(uNoise,P.xz/17.+n1*.05).r-.5)); c=mix(vec3(.040,.056,.120),vec3(.066,.082,.165),h)*(.8+.3*d.a); c=mix(c,vec3(.16,.24,.42),vein*.6); c*=1.-.55*smoothstep(.012+px*.4,.004,ed);
  float rg=min(abs(r-uMid.z*.55),abs(r-uMid.z*.60)); c=mix(c,vec3(.72,.58,.34),smoothstep(.09+px,.06,rg)); gl=.5; em=vec3(1.,.80,.46)*smoothstep(.03+px,.01,abs(r-uMid.z*.575))*1.4;
#endif
  Surface s=surface(c,N); s.ao=ao; s.gloss=gl; s.metal=me; s.rim=.1; s.emissive=em;
  outColor=encodeColor(applyFog(shade(s,P,V),P),1.);
}`;
  const FLOORS = { tech: 1, glass: 2, rings: 3, mirror: 4 };
  let progF = null;
  // 床の土地へ入るときに待たせないよう、歩いているあいだに一つずつ先に訳しておく
  let warm = null;

  // 草の図を焼く: 大きな色むらと株のかたまりは動かないので、毎頂点で計算せず一度だけ焼く
  const FS_BAKE = `
#include <frame>
#include <util>
uniform sampler2D uNoise;
#include <ground>
in vec2 vUV; layout(location=1) out vec4 outB;
void main(){
  vec2 xz=vUV/uMap.zw+uMap.xy; vec4 m=textureLod(uMatMap,vUV,0.), m2=textureLod(uMatMap2,vUV,0.), hm=textureLod(uHeightMap,vUV,0.);
  float cl=textureLod(uNoise,xz/2.7,0.).g, cl2=textureLod(uNoise,xz/9.1+.5,0.).b;
  outColor=vec4(sqrt(clamp(groundTint(xz,m2.b*.8)/1.6,0.,1.)),cl);
  outB=vec4(m.b*mapInside(vUV)*step(dot(hm.gb,hm.gb),.42),m2.r*(.36+1.22*smoothstep(.25,.75,cl))/1.6,m2.b,cl2);
}`;
  let progB = null;
  let bk = null;
  const bakeGrass = () => {
    const gl = X.gl;
    const w = Math.min(2048, W.nx * 2);
    const h = Math.min(2048, W.nz * 2);
    if (bk) {
      bk.a.dispose();
      bk.b.dispose();
      gl.deleteFramebuffer(bk.fb);
    }
    bk = {
      a: X.texture(null, { w, h, format: 'rgba8' }),
      b: X.texture(null, { w, h, format: 'rgba8' }),
      fb: gl.createFramebuffer(),
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, bk.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, bk.a.h, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, bk.b.h, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    const b = (u, t) => {
      gl.activeTexture(gl.TEXTURE0 + u);
      gl.bindTexture(t.target, t.h);
    };
    b(X.GLOBAL_TEX.uHeightMap, texH);
    b(X.GLOBAL_TEX.uMatMap, texA);
    b(X.GLOBAL_TEX.uMatMap2, texB);
    b(X.GLOBAL_TEX.uNoise, X.shared.noise);
    X.frame.upload();
    progB.use();
    X.drawFS();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    X.shared.tintMap = bk.a;
    X.shared.grassMap = bk.b;
    X.resetState();
  };

  const layer = {
    name: 'terrain',
    order: 10,
    init() {
      warm = null;
      const gl = X.gl;
      progD = X.program('terrain-depth', VS, 'void main(){}', { DEPTH: 1 });
      prog = X.program('terrain', VS, FS);
      progB = X.program('grass-map', X.fsVS, FS_BAKE);
      bk = null;
      grids = LODN.map(n => {
        const v = [],
          ix = [],
          q = n + 3; // 周囲にスカート
        for (let j = 0; j < q; j++)
          for (let i = 0; i < q; i++) {
            const a = Math.min(Math.max(i - 1, 0), n) / n,
              b = Math.min(Math.max(j - 1, 0), n) / n,
              sk = i === 0 || j === 0 || i === q - 1 || j === q - 1 ? 0.6 : 0;
            v.push(a, sk, b);
          }
        for (let j = 0; j < q - 1; j++)
          for (let i = 0; i < q - 1; i++) {
            const o = j * q + i;
            ix.push(o, o + q, o + 1, o + 1, o + q, o + q + 1);
          }
        const inst = new Float32Array(256 * 4);
        return {
          mesh: X.mesh({
            attributes: { aPos: { data: new Float32Array(v), size: 3 } },
            index: new Uint16Array(ix),
            instances: { iA: { data: inst, size: 4, dynamic: true } },
          }),
          inst,
          n: 0,
        };
      });
    },
    *build() {
      progF = W.bio.floor ? X.program('floor', VS, FS_FLOOR, { FLOOR: FLOORS[W.bio.floor] }) : null;
      if (progF) yield progF;
      const gl = X.gl,
        n = W.nx * W.nz,
        h = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        h[i * 4] = W.H[i];
        h[i * 4 + 1] = W.NX[i];
        h[i * 4 + 2] = W.NZ[i];
        h[i * 4 + 3] = W.AO[i];
        W.M2[i * 4 + 1] = W.AO[i] * 255;
      }
      for (const t of [texH, texA, texB]) if (t) t.dispose();
      texH = X.texture(h, { w: W.nx, h: W.nz, format: 'rgba16f_f' });
      texA = X.texture(W.M1, { w: W.nx, h: W.nz, format: 'rgba8' });
      texB = X.texture(W.M2, { w: W.nx, h: W.nz, format: 'rgba8' });
      X.shared.heightMap = texH;
      X.shared.matMap = texA;
      X.shared.matMap2 = texB;
      yield progB;
      bakeGrass();
      // 近景の区画
      chunks = [];
      const x1 = W.ox + (W.nx - 1) * W.R,
        z1 = W.oz + (W.nz - 1) * W.R;
      for (let z = W.oz; z < z1 - 0.01; z += CH)
        for (let x = W.ox; x < x1 - 0.01; x += CH) {
          // いちばん細かい格子の高さと、粗い格子で描いた時のずれ(m)
          const S = LODN[0] + 1,
            q = new Float32Array(S * S);
          let lo = 1e9,
            hi = -1e9,
            steep = 0; // いちばん急な坂(高さ/横)
          for (let j = 0; j < S; j++)
            for (let i = 0; i < S; i++) {
              const v = (q[j * S + i] = W.heightAt(x + (i * CH) / (S - 1), z + (j * CH) / (S - 1)));
              lo = Math.min(lo, v);
              hi = Math.max(hi, v);
              if (i && j) steep = Math.max(steep, (Math.hypot(v - q[j * S + i - 1], v - q[j * S - S + i]) * (S - 1)) / CH);
            }
          const off = LODN.map(n => {
            const st = (S - 1) / n;
            let e = 0;
            if (st > 1)
              for (let j = 0; j < S; j++)
                for (let i = 0; i < S; i++) {
                  const i0 = Math.min(n - 1, Math.floor(i / st)) * st,
                    j0 = Math.min(n - 1, Math.floor(j / st)) * st,
                    a = (i - i0) / st,
                    b = (j - j0) / st,
                    A = q[j0 * S + i0],
                    B = q[j0 * S + i0 + st],
                    C = q[(j0 + st) * S + i0],
                    D = q[(j0 + st) * S + i0 + st];
                  // 三角形の割り方は格子の index と同じ(右上と左下を結ぶ)
                  e = Math.max(e, Math.abs((a + b <= 1 ? A + (B - A) * a + (C - A) * b : D + (C - D) * (1 - a) + (B - D) * (1 - b)) - q[j * S + i]));
                }
            return e;
          });
          // 水ぎわは、高さのわずかなずれでも岸の線が動く
          if (W.D.water && lo < W.waterY + 0.4 && hi > W.waterY - 0.4) for (let l = 1; l < 3; l++) off[l] *= 6;
          chunks.push({
            off,
            steep,
            x,
            z,
            cx: x + CH / 2,
            cy: (lo + hi) / 2,
            cz: z + CH / 2,
            r: Math.hypot(CH * 0.75, (hi - lo) / 2 + 1),
            hi,
            d: 0,
          });
        }
      X.country.buildMesh(W.ox, W.oz, x1, z1, W.heightAt);
    },
    shadow(pass) {
      // 地面が地面に影を落とすのは、光の傾きより急な坂だけ
      const k = X.env.keyDir,
        tan = Math.max(0.3, (0.7 * k[1]) / Math.max(0.05, Math.hypot(k[0], k[2]))),
        g = grids[1];
      g.n = 0;
      for (const c of chunks)
        if (c.steep > tan && c.hi > 1.5 && g.n < 60 && pass.visible(c.cx, c.cy, c.cz, c.r)) {
          const o = g.n++ * 4;
          g.inst[o] = c.x;
          g.inst[o + 1] = c.z;
          g.inst[o + 2] = CH;
          g.inst[o + 3] = 0;
        }
      if (!g.n) return;
      X.gl.disable(X.gl.CULL_FACE);
      progD.use();
      g.mesh.update('iA', g.inst, g.n * 4);
      g.mesh.draw(g.n);
    },
    draw(pass) {
      const gl = X.gl,
        cam = pass.cam;
      if (!warm) {
        warm = { t: 0, list: [] };
        for (const k in FLOORS) warm.list.push(() => X.program('floor', VS, FS_FLOOR, { FLOOR: FLOORS[k] }));
        if (X.water.warm) warm.list.push(...X.water.warm);
      } else if (warm.list.length && ++warm.t % 70 === 0) warm.list.shift()();
      gl.enable(gl.CULL_FACE);
      const dot = (2 * Math.tan(X.camera.fov / 2)) / X.scene.canvas.height; // 1m 先での、画面の1点の幅(m)
      for (const g of grids) g.n = 0;
      for (const c of chunks) {
        if (!pass.visible(c.cx, c.cy, c.cz, c.r)) continue;
        const d = Math.hypot(c.cx - cam[0], c.cz - cam[2]),
          far = d < 17 || (c.hi > 1.6 && d < 34) ? 0 : d < 48 ? 1 : 2,
          slip = 1.6 * Math.max(1.5, d - CH * 0.71) * dot, // 高さのずれが画面の 1.6 点に収まるなら、近くても粗い格子で足りる
          lod = Math.max(far, c.off[2] < slip ? 2 : c.off[1] < slip ? 1 : 0),
          g = grids[lod],
          o = g.n++ * 4;
        g.inst[o] = c.x;
        g.inst[o + 1] = c.z;
        g.inst[o + 2] = CH;
        g.inst[o + 3] = 0;
      }
      const p = progF || prog;
      p.use();
      if (progF) p.set('uMid', W.w / 2, W.d / 2, Math.min(W.w, W.d) / 2, 0);
      else {
        p.tex('uTintMap', X.shared.tintMap);
        p.set('uWaterY', W.D.water ? W.waterY : -99);
      }
      for (const g of grids)
        if (g.n) {
          g.mesh.update('iA', g.inst, g.n * 4);
          g.mesh.draw(g.n);
        }
      gl.disable(gl.CULL_FACE);
    },
    // 遠くの国(country.js)。scene.js は「地形の遠景」としてここを呼ぶ
    drawFar(pass) {
      X.country.draw(pass);
    },
  };
  X.terrain = layer;
  X.layer(layer);
})();
