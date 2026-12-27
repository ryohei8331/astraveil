'use strict';
// ASTRAVEIL フル3D: 空。雲は体積をレイマーチして全天パノラマへ少しずつ焼き(毎フレーム細い帯だけ)、
// 表示は安い1枚の参照で済ませる。水面の映り込みも同じパノラマを読む。
(() => {
  const X = G.gfx;
  let PW = 2560, // 絵の大きさと、1コマに焼く帯の幅(256コマで一回り)
    PH = 352,
    STRIP = 10;
  let fb = null,
    tex = [],
    cur = 0, // 焼いている最中の絵。もう1枚(1-cur)は一回り前に焼き上がった絵
    col = 0, // この回に焼いた幅。真西から右と左へ交互に広げ、真東で出会う
    valid = false,
    late = false,
    lastDir = [0, 0, 0],
    lastAmt = -1,
    seen = 1, // 雲の出そろい(遅れて来た時に、にじむように現れる)
    progC = null,
    progS = null,
    cloudT = 0,
    passT = 0,
    passDir = new Float32Array(3),
    from = [0, 0, 0, 0], // この回を始めた時の光の向きと雲の量
    passAmt = 0.5;

  // パノラマの座標: 高さは地平線ほど細かく
  X.chunks.skymap = `
uniform sampler2D uSkyMap;
vec2 skyUV(vec3 d){ return vec2(atan(d.z,d.x)*.15915494+.5, sqrt(clamp(d.y,0.,1.))); }
// 雲の色。r:主光源の散乱 g:空からの散乱 b:距離 a:不透明度
vec3 cloudColor(vec4 cl, vec3 d, vec3 base){
  float s = dot(d,uKeyDir.xyz);
  float ph = .62+.55*pow(max(s,0.),6.)+1.5*pow(max(s,0.),42.)*(1.-cl.a*.75);
  ph = min(ph, mix(1.05, 9., uKeyDir.w)); // 夜: 月のそばの雲が白く飛ばないように
  vec3 key = (uKeyCol.rgb*mix(1.6,.40,uKeyDir.w) + uGlow.rgb*.50*smoothstep(-.4,.9,dot(d,uSunDir.xyz)))*(uKeyDir.w>0.?1.:1.0);
  vec3 c = key*cl.r*ph*1.0 + mix(uSkyMid.rgb,uAmbUp.rgb,.45)*cl.g*.92 + uHorizon.rgb*.12;
  return mix(base, c, exp(-cl.b*2.0));
}
vec3 skyFull(vec3 d){
  vec3 b = skyBase(d); vec4 cl = textureLod(uSkyMap, skyUV(d), 0.);
  return mix(b, cloudColor(cl,d,b), cl.a);
}
`;

  const FS_CLOUD = `
#include <frame>
#include <util>
in vec2 vUV; uniform highp sampler3D uN3; uniform sampler2D uNoise; uniform vec3 uL; uniform float uT, uAmt;
const float H0=1000., H1=3400.;
float cover(vec2 p){
  float a=textureLod(uNoise,p/47000.+.13,0.).r, b=textureLod(uNoise,p/15000.+.41,0.).r;
  return a*.46+b*.54;
}
float covAt(vec2 q, float dist){
  float c=cover(q); float th=mix(.60,.36,uAmt)+.035*smoothstep(9000.,24000.,dist)*(1.-uAmt);
  return smoothstep(th,th+mix(.12,.22,uAmt),c);
}
float dens(vec3 p, float cv, float lod){
  float hf=(p.y-H0)/(H1-H0); if(hf<0.||hf>1.||cv<=.001) return 0.;
  // 底は平ら、頂はもくもくと。雲量の多い所ほど高く育つ
  float top=mix(.10,.95,cv*cv); float prof=smoothstep(0.,.05,hf)*(1.-smoothstep(top*.35,top,hf));
  float cp=cv*prof; if(cp<=.01) return 0.;
  vec3 s=vec3(p.x+uT,p.y*1.1,p.z+uT*.55);
  float n=sat((textureLod(uN3,s/4300.,0.).r-.34)*2.2);
  float d=sat((n-(1.-cp))/cp); d=max(d,sat(cp*1.7-.9)*.8); if(d<=0.) return 0.;
  float e=textureLod(uN3,s/1250.,0.).g; d-=(1.-e)*.62*(1.-d*.55);
  if(lod<.5&&d>0.&&d<.6){ float e2=textureLod(uN3,s/390.,0.).g; d-=(1.-e2)*.22*(1.-d); }
  return sat(d*3.2);
}
void main(){
  float az=(vUV.x-.5)*6.2831853, y=max(vUV.y*vUV.y,.0010); float c=sqrt(1.-y*y); vec3 d=vec3(cos(az)*c,y,sin(az)*c);
  // 地球の丸みで地平線の雲は沈む
  const float RE=1100000.; float b=RE*y; 
  float t0=sqrt(b*b+2.*RE*H0)-b, t1=sqrt(b*b+2.*RE*H1)-b;
  float len=min(t1-t0,26000.); float ds=max(len/90.,38.);
  float t=t0+ds*.5*hash12(gl_FragCoord.xy);
  float T=1.; vec2 S=vec2(0.); float dist=0., wsum=0.;
  for(int i=0;i<120;i++){
    if(t>t0+len) break;
    vec3 p=d*t; p.y+=t*t*(1.-y*y)/(2.*RE); vec2 w=vec2(uT,uT*.55);
    float cv=covAt(p.xz+w,t); if(cv<=.001){ t+=ds*1.6; continue; }
    float dn=dens(p,cv,0.), st=ds*.8;
    if(dn>.004){
      float od=0., ls=80.; vec3 q=p; for(int k=0;k<5;k++){ q+=uL*ls; od+=dens(q,cv,1.)*ls; ls*=1.7; }
      float a=1.-exp(-dn*.014*st);
      float beer=exp(-od*.0040)*.70+exp(-od*.0008)*.36; float powd=1.-exp(-dn*6.-od*.012)*.40;
      float hf=(p.y-H0)/(H1-H0);
      S+=T*a*vec2(beer*powd, .64+.60*sqrt(sat(hf*1.7)));
      dist+=T*a*t; wsum+=T*a; T*=1.-a; if(T<.012) break;
    }
    t+=st;
  }
  float al=1.-T; dist=wsum>0.?dist/wsum:t0;
  if(al>.001) S/=al;
  outColor=vec4(S.x*.8, S.y*.8, sat(dist/60000.), al);
}`;

  const FS_SKY = `
#include <frame>
#include <util>
#include <sky>
#include <skymap>
#include <output>
in vec3 vD; uniform sampler2D uNoise; uniform sampler2D uSkyNew; uniform vec4 uSky; uniform float uMoonR,uSeen; uniform vec2 uBow; // uSky.x 焼いた所まで(西0 東1) uBow 虹の濃さ, 中心の向き
// // x:混ぜ y:星 z:月の見え w:雲あり
vec3 stars(vec3 d){
  vec2 p=d.xz/(1.+max(d.y,0.))*95.; vec3 o=vec3(0.);
  for(int l=0;l<2;l++){ vec2 g=floor(p),f=fract(p); float h=hash12(g+float(l)*57.); vec2 c=.2+.6*hash22(g+9.); float r=distance(f,c);
    float m=step(l==0?.90:.72,h)*(l==0?1.:.32); float b=pow(fract(h*91.7),5.)*2.6+.35; float tw=.75+.25*sin(uTime*(1.5+3.*fract(h*37.))+h*70.);
    o+=m*b*tw*exp(-r*r*(l==0?190.:120.))*mix(vec3(1.,.82,.66),vec3(.70,.84,1.),fract(h*13.3)); p=p*2.3+13.; }
  // 天の川
  vec3 ax=normalize(vec3(.55,.42,.72)); float bd=dot(d,ax); float n=textureLod(uNoise,d.xz*.42+d.y*.3,0.).r, n2=textureLod(uNoise,d.xz*1.3+.4,0.).g;
  float mw=exp(-bd*bd*20.)*smoothstep(.20,.80,n*.65+n2*.45), co=exp(-bd*bd*110.); float du=exp(-bd*bd*150.)*smoothstep(.45,.68,n2*.6+n*.45);
  o+=(mw*mix(vec3(.12,.16,.32),vec3(.34,.22,.30),smoothstep(.4,.8,n))+co*vec3(.20,.17,.20)*smoothstep(.3,.7,n2))*(1.-.80*du);
  return o;
}
void main(){
  vec3 d=normalize(vD); vec3 c=skyBase(d); float up=smoothstep(-.02,.06,d.y);
  if(uSky.y>.01) c+=stars(d)*uSky.y*smoothstep(.0,.22,d.y)*.85;
  // 太陽
  float sd=dot(d,uSunDir.xyz); 
  if(uSunDir.w>.01){ float r=acos(clamp(sd,-1.,1.)); float disc=smoothstep(.026,.0215,r); vec3 sc=uKeyCol.rgb/max(max(uKeyCol.r,uKeyCol.g),.01);
    c+=(sc*disc*13.+uGlow.rgb*exp(-r*r*900.)*1.2+uGlow.rgb*exp(-r*11.)*.55)*uSunDir.w*smoothstep(-.03,.01,d.y); }
  // 月(月齢どおりに欠ける)
  if(uSky.z>.01){ vec3 m=uMoonDir.xyz; vec3 rx=normalize(cross(vec3(0.,1.,0.),m)), ry=cross(m,rx); float R=.036*uMoonR; vec2 q=vec2(dot(d,rx),dot(d,ry))/R; float r2=dot(q,q); float md=dot(d,m);
    float a=uMoonDir.w*6.2831853, full=.5-.5*cos(a);
    if(md>0.&&r2<1.){ float z=sqrt(1.-r2); vec3 n=vec3(-q.x,q.y,z); vec3 L=vec3(sin(a),0.,-cos(a)); float li=smoothstep(-.04,.22,dot(n,L));
      float cr=textureLod(uNoise,q*.16+.3,0.).r*.7+textureLod(uNoise,q*.42+.7,0.).b*.3; float ed=smoothstep(1.,.90,r2);
      vec3 mc=mix(vec3(.78,.84,.98),vec3(1.,.98,.92),li)*mix(.62+.62*smoothstep(.35,.70,cr),.34+.92*smoothstep(.33,.72,cr),step(1.5,uMoonR)); c=mix(c,mc*(li*2.3/(.4+.6*uMoonR*uMoonR*(uMoonR>1.5?.72:.6))+.035),ed*uSky.z*(li*.92+.35)); }
    c+=vec3(.42,.56,.92)*uSky.z*full/(.3+.7*uMoonR)*(exp(-max(r2-1.,0.)*.10)*.20+exp(-sqrt(r2)*.28)*.16); }
  // 雨上がりの虹。日の反対側に、内から紫・青・緑・黄・赤と、外側に淡い二本目
  if(uBow.x>.01&&d.y>-.02){ vec3 m=normalize(vec3(cos(uBow.y),-.16,sin(uBow.y))); float an=acos(clamp(dot(d,m),-1.,1.)); float t=(an-.62)/.055, u=(.80-an)/.075;
    vec3 rb=vec3(smoothstep(.35,.80,t)*smoothstep(1.15,.85,t)+.35*smoothstep(-.05,.10,t)*smoothstep(.28,.12,t),smoothstep(.22,.55,t)*smoothstep(.92,.62,t),smoothstep(-.05,.18,t)*smoothstep(.62,.30,t));
    vec3 r2=vec3(smoothstep(.35,.80,u)*smoothstep(1.15,.85,u),smoothstep(.22,.55,u)*smoothstep(.92,.62,u),smoothstep(-.05,.18,u)*smoothstep(.62,.30,u));
    float lift=dot(uHorizon.rgb,vec3(.33)); c+=(rb*1.05+r2*.28+smoothstep(.62,.45,an)*.045)*lift*uBow.x*smoothstep(-.02,.10,d.y); }
  // 高い巻雲(薄いすじ)
  if(d.y>.02&&uSky.w>.01){ vec2 p=d.xz/(d.y+.12); vec2 w=vec2(textureLod(uNoise,p*.05+.2,0.).r,textureLod(uNoise,p*.05+.6,0.).r)-.5; p+=w*1.6; p+=uWind.xy*uWind.w*.0009;
    float s=textureLod(uNoise,vec2(p.x*.028+p.y*.07,p.y*.012-p.x*.02),0.).r, s2=textureLod(uNoise,vec2(p.x*.16+p.y*.30,p.y*.04-p.x*.07),0.).g;
    float ci=smoothstep(.50,.80,s*.72+s2*.34)*smoothstep(.03,.30,d.y)*.42*uSky.w; c=mix(c,mix(uSkyMid.rgb,uHorizon.rgb,.55)*1.12+(uKeyCol.rgb*.10+uGlow.rgb*.22*pow(max(sd,0.),3.)),ci); }
  // 雲。読み出し時に細かいノイズで縁を荒らし、低解像度を隠す
  if(uSky.w>.01&&d.y>-.01){
    vec2 uv=skyUV(d), k=vec2(uv.x,d.y*.15915494); // 一周で 15回・44回とちょうど繰り返し、真西で継ぎ目を作らない
    vec2 j=vec2(textureLod(uNoise,k*15.,0.).g,textureLod(uNoise,k*15.+.5,0.).g)-.5, j2=vec2(textureLod(uNoise,k*44.,0.).g,textureLod(uNoise,k*44.+.5,0.).g)-.5;
    vec2 am=j*.020+j2*.0075; uv+=am*vec2(.159,.5/max(uv.y,.12))*smoothstep(.02,.12,uv.y); uv.y=max(uv.y,.0015);
    // 2枚を焼きながら混ぜる。書いたばかりの所は重みが 0 なので、焼いている端は見えず、どの向きも同じ時刻の雲になる
    float at=abs(1.-2.*fract(uv.x+.5)); vec4 cl=mix(textureLod(uSkyMap,uv,0.),textureLod(uSkyNew,uv,0.),abs(at-uSky.x)); cl.a*=uSeen;
    float a=smoothstep(.04,.80,cl.a); a=mix(cl.a,a,.7);
    if(uMoonR>1.5&&uSky.z>.5) a*=mix(.12,1.,smoothstep(1.3,3.2,length(d-uMoonDir.xyz)/(.036*uMoonR))); // 大きな月は、雲がよけて通る
    c=mix(c,cloudColor(cl,d,c),a*smoothstep(-.005,.02,d.y));
  }
  // 霧の濃い日は、空も同じ霧の色に沈める(下だけ白い帯になるのを防ぐ)
  float fv=smoothstep(.0055,.013,uFog.x); if(fv>0.) c=mix(c,skyBase(normalize(vec3(d.x,max(d.y,0.)*.6+.012,d.z)))*uFogTint.rgb,fv*(.99-.06*max(d.y,0.)));
  outColor=encodeColor(c,1.);
}`;
  const VS_SKY = `
#include <frame>
out vec3 vD; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1., gl_VertexID==2?3.:-1.); gl_Position=vec4(p,1.,1.); vec4 w=uInvViewProj*vec4(p,1.,1.); vD=w.xyz/w.w-uCamPos; }`;

  const drawStrip = (i, x, w) => {
    const gl = X.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex[i].h, 0);
    gl.viewport(0, 0, PW, PH);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, 0, w, PH);
    progC.use();
    progC.tex('uN3', X.shared.noise3);
    progC.tex('uNoise', X.shared.noise);
    progC.set('uL', passDir);
    progC.set('uT', passT);
    progC.set('uAmt', passAmt);
    X.drawFS();
    gl.disable(gl.SCISSOR_TEST);
  };
  const layer = {
    name: 'sky',
    order: 50,
    init() {
      const gl = X.gl;
      fb = gl.createFramebuffer();
      // 電話では一回り小さくする。縁は表示の時に細かく荒らすので、粗さは見えない
      [PW, PH, STRIP] = X.phone ? [2048, 320, 8] : [2560, 352, 10];
      tex = [0, 1].map(() => X.texture(null, { w: PW, h: PH, format: 'rgba8', wrap: 'repeat', wrapT: 'clamp' }));
      progC = X.program('cloud-pano', X.fsVS, FS_CLOUD);
      progS = X.program('sky', VS_SKY, FS_SKY);
      valid = late = false;
      cur = 0;
      col = 0;
      X.shared.skyMap = tex[0];
    },
    // GPUの準備(フレームの先頭で呼ぶ)。水面の映り込みは、焼き上がっている tex[1-cur] を読む
    prepare(dt) {
      const e = X.env;
      X.shared.skyMap = tex[1 - cur];
      if (e.closed) return;
      if (!progC.got || !X.bakeClouds()) {
        late = true; // シェーダを訳している途中。雲の無い空から始める
        return;
      }
      cloudT = e.windPhase * 9 + 4200;
      const L = e.keyDir,
        jump =
          Math.abs(L[0] - lastDir[0]) + Math.abs(L[1] - lastDir[1]) + Math.abs(L[2] - lastDir[2]) > 0.16 ||
          Math.abs(e.cloudAmt - lastAmt) > 0.2 ||
          Math.abs(cloudT - passT) > 9000;
      const gl = X.gl;
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(false);
      passT = cloudT;
      passDir.set(L);
      if (passDir[1] < 0.12) passDir[1] = 0.12;
      passAmt = e.cloudAmt;
      const note = () => {
        from = [L[0], L[1], L[2], passAmt];
        col = 0;
      };
      if (!valid || jump) {
        drawStrip(cur, 0, PW);
        if (!X.skip) {
          // もう1枚も同じ絵にそろえる
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, tex[1 - cur].h);
          gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, PW, PH);
          lastDir = [L[0], L[1], L[2]];
          lastAmt = passAmt;
          valid = true;
          seen = late ? 0 : 1;
          late = false;
          note();
        }
      } else {
        const n = col / STRIP,
          at = (n >> 1) * STRIP;
        drawStrip(cur, n & 1 ? PW - at - STRIP : at, STRIP);
        if (!X.skip) col += STRIP; // 描けなかった帯は、次のコマでもう一度
        seen = Math.min(1, seen + dt / 4);
        if (col >= PW) {
          cur = 1 - cur;
          lastDir = from.slice(0, 3);
          lastAmt = from[3];
          note();
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.depthMask(true);
      gl.enable(gl.DEPTH_TEST);
      X.shared.skyMap = tex[1 - cur];
    },
    drawSky(pass) {
      const gl = X.gl,
        e = X.env;
      gl.depthMask(false);
      gl.depthFunc(gl.LEQUAL);
      progS.use();
      progS.tex('uSkyNew', tex[cur]);
      progS.set('uSeen', seen);
      progS.set('uMoonR', e.moonSize || 1);
      const sd = e.sunDir;
      progS.set('uBow', e.closed ? 0 : e.bow || 0, Math.atan2(-sd[2], -sd[0]));
      progS.set('uSky', col / PW, e.stars || 0, e.moonVis || 0, e.closed ? 0 : 1);
      X.drawFS();
      gl.depthMask(true);
    },
    dispose() {},
  };
  X.sky = layer;
  X.layer(layer);
})();
