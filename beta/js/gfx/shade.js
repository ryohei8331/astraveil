'use strict';
// ASTRAVEIL フル3D: 共通シェーダ部品(光・霧・空・風・地面色)と、GPUで一度だけ焼く手続きテクスチャ。
// すべての材質は shade() と applyFog() を通す。これで画面の全部が同じ光の中に立つ。
(() => {
  const X = G.gfx,
    C = X.chunks;

  C.util = `
#define PI 3.14159265
float sat(float x){ return clamp(x,0.,1.); }
vec3 sat3(vec3 x){ return clamp(x,0.,1.); }
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash22(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float luma(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
`;

  // 風。gust() は草原を渡る風の波(0..1)。草・葉・遠景の草地が同じ波で光る
  C.wind = `
#include <util>
uniform sampler2D uNoise; // r:柔らかいfbm g:細かいfbm b:ウォーリー a:白色
float gust(vec2 xz){
  vec2 q = xz - uWind.xy*uWind.w;
  vec2 r = vec2(dot(q,uWind.xy)*1.7, dot(q,vec2(-uWind.y,uWind.x)));
  vec2 n = textureLod(uNoise, r/67., 0.).rg; // rとgは波の細かさが4倍ちがう。1回の参照で大小の波が取れる
  return smoothstep(.40,.72,n.x*.72+n.y*.34);
}
`;

  // 空の地の色。空・霧・映り込みが同じ関数を使うので地平線がつながる
  C.sky = `
vec3 skyBase(vec3 d){
  float y = max(d.y,0.);
  float hz = exp(-y*uHorizon.w), md = exp(-y*uSkyMid.w);
  vec3 c = mix(uZenith.rgb, uSkyMid.rgb, md);
  c = mix(c, uHorizon.rgb, hz);
  float s = max(dot(d,uSunDir.xyz),0.);
  float flatS = max(dot(normalize(vec3(d.x,0.,d.z)+1e-4), normalize(vec3(uSunDir.x,0.,uSunDir.z)+1e-4)),0.);
  c += uGlow.rgb*(pow(s,5.)*.22*(.35+.65*hz) + pow(s,24.)*.30 + hz*flatS*flatS*uGlow.w);
  return c;
}
`;

  C.shadow = `
uniform highp sampler2DShadow uShadowMap;
#ifndef SHADOW_TAPS
#define SHADOW_TAPS 9
#endif
float shadowAt(vec3 P, vec3 N){
  float dc = distance(P, uShadowC.xyz), f = smoothstep(uShadowP.z,uShadowP.w,dc);
  if(f>=1. || uKeyCol.w<=0.) return 1.;
  float nl = clamp(dot(N,uKeyDir.xyz),0.,1.);
  vec3 q = P + N*uShadowP.y*(1.2+2.6*(1.-nl)) + uKeyDir.xyz*uShadowP.y*1.5;
  vec4 s = uShadowVP*vec4(q,1.); vec3 c = s.xyz*.5+.5;
  if(c.z>=1.) return 1.;
  float r = 0.;
#ifdef VERTEX
  r = textureLod(uShadowMap, c, 0.);
#elif SHADOW_TAPS>=9
  // 5x5 相当のなめらかなPCF(9回の補間つき参照)
  vec2 sz = vec2(1./uShadowP.x), uv = c.xy*sz, b = floor(uv+.5), st = uv+.5-b; b = (b-.5)*uShadowP.x;
  vec3 wu = vec3(4.-3.*st.x, 7., 1.+3.*st.x), wv = vec3(4.-3.*st.y, 7., 1.+3.*st.y);
  vec3 u = vec3((3.-2.*st.x)/wu.x-2., (3.+st.x)/wu.y, st.x/wu.z+2.)*uShadowP.x;
  vec3 v = vec3((3.-2.*st.y)/wv.x-2., (3.+st.y)/wv.y, st.y/wv.z+2.)*uShadowP.x;
  r += wu.x*wv.x*textureLod(uShadowMap,vec3(b+vec2(u.x,v.x),c.z),0.);
  r += wu.y*wv.x*textureLod(uShadowMap,vec3(b+vec2(u.y,v.x),c.z),0.);
  r += wu.z*wv.x*textureLod(uShadowMap,vec3(b+vec2(u.z,v.x),c.z),0.);
  r += wu.x*wv.y*textureLod(uShadowMap,vec3(b+vec2(u.x,v.y),c.z),0.);
  r += wu.y*wv.y*textureLod(uShadowMap,vec3(b+vec2(u.y,v.y),c.z),0.);
  r += wu.z*wv.y*textureLod(uShadowMap,vec3(b+vec2(u.z,v.y),c.z),0.);
  r += wu.x*wv.z*textureLod(uShadowMap,vec3(b+vec2(u.x,v.z),c.z),0.);
  r += wu.y*wv.z*textureLod(uShadowMap,vec3(b+vec2(u.y,v.z),c.z),0.);
  r += wu.z*wv.z*textureLod(uShadowMap,vec3(b+vec2(u.z,v.z),c.z),0.);
  r /= 144.;
#else
  float o = uShadowP.x*1.1;
  r = .25*(textureLod(uShadowMap,c+vec3(-o,-o*.4,0.),0.)+textureLod(uShadowMap,c+vec3(o*.4,-o,0.),0.)
          +textureLod(uShadowMap,c+vec3(o,o*.4,0.),0.)+textureLod(uShadowMap,c+vec3(-o*.4,o,0.),0.));
#endif
  return mix(mix(1.,r,uKeyCol.w), 1., f);
}
`;

  // ---- 材質の光 ----
  C.lighting = `
#include <util>
#include <wind>
#include <sky>
#include <shadow>
#ifndef WARM
#define WARM .62 // 明暗の境目に差す暖色の強さ
#endif
struct Surface { vec3 albedo; vec3 normal; float ao; float gloss; float metal; float rim; float trans; vec3 emissive; };
Surface surface(vec3 albedo, vec3 normal){ return Surface(albedo, normal, 1., 0., 0., .25, 0., vec3(0.)); }

// 流れる雲の影: 広い景色に明暗のリズムを作る
float cloudShadow(vec2 xz){
  if(uMisc.w<0.){ // 海の底: 水面でゆれた光の網が降る
    // 2枚のゆれる模様の等しくなる所を結ぶと、細い網の目になる
    vec2 w=xz*.055; float a=textureLod(uNoise,w+uTime*.0075,0.).r, b=textureLod(uNoise,w.yx*1.13-uTime*.006+.4,0.).r, c=textureLod(uNoise,w*1.9-uTime*.009+.7,0.).r;
    float l=exp(-abs(a-b)*26.), l2=exp(-abs(b-c)*20.); return .62+1.5*l*l+.75*l2*l2*(.3+l)+.35*smoothstep(.4,.7,a);
  }
  if(uMisc.w>1.5){ // 広間: 高い窓の形に日が落ちる。床の外は薄暗い(窓の並びは vistas.js の光の柱と同じ式)
    vec2 l=vec2(.8815,.4722); float u=dot(xz,vec2(-l.y,l.x))/9.2, v=dot(xz,l); float c=floor(u); v=v/15.5+c*.37; vec2 f=vec2(fract(u)-.5,fract(v)-.5)*vec2(9.2,15.5);
    float k=fract(sin(c*12.9898+floor(v)*78.233)*43.7585), top=3.6-f.x*f.x*.62, e=min(1.75-abs(f.x),min(f.y+4.4,top-f.y));
    float bar=min(min(abs(f.x),abs(abs(f.x)-1.12)+.03),min(abs(f.y+.4),abs(f.y+2.6)));
    return .10+1.05*smoothstep(-.10,.22,e)*mix(.35,1.,smoothstep(.02,.16,bar))*step(.22,k)*(.55+.45*k);
  }
  float n = textureLod(uNoise, (xz - uWind.xy*uWind.w*.55)/310., 0.).r;
  return 1.-uMisc.w*smoothstep(.50,.66,n);
}
vec3 ambient(vec3 N){
  float u = N.y*.5+.5;
  vec3 a = mix(uAmbDn.rgb, uAmbMid.rgb, smoothstep(0.,.55,u));
  return mix(a, uAmbUp.rgb, smoothstep(.45,1.,u));
}
vec3 lampLight(vec3 P, vec3 N, float wrap){
  vec3 o = vec3(0.);
  for(int i=0;i<4;i++){
    vec3 d = uLampP[i].xyz-P; float r2 = dot(d,d), R = uLampP[i].w; if(R<=0.) continue;
    float a = sat(1.-r2/(R*R)); a *= a; a /= (1.+r2*.35);
    o += uLampC[i].rgb*a*sat((dot(N,d*inversesqrt(r2+1e-4))+wrap)/(1.+wrap));
  }
  return o;
}
// 上を向いた面に積もる雪。n はその場の細かなむら
vec3 snowOn(vec3 c, float up, float n){ float k=uAmbMid.w; return k<.01?c:mix(c,vec3(.44,.50,.60),k*smoothstep(.42,.86,up*.92+(n-.5)*.75)); }
// 置いてある灯り(lamplight.js が焼いた絵)。明るくなる向きを灯りのある方とみなす
uniform sampler2D uLampMap;
vec3 lampBaked(vec3 P, vec3 N, float wrap){
  float on = uAmbUp.w; if(on<.01) return vec3(0.);
  vec2 uv = (P.xz-uMap.xy)*uMap.zw; vec4 m = textureLod(uLampMap,uv,0.); float l = m.r+m.g+m.b; if(l<.02) return vec3(0.);
  vec2 e = uMap.zw*.9; vec2 g = vec2(dot(textureLod(uLampMap,uv+vec2(e.x,0.),0.).rgb,vec3(1.)),dot(textureLod(uLampMap,uv+vec2(0.,e.y),0.).rgb,vec3(1.)))-l;
  float h = m.a*16.-4.-P.y; vec3 d = vec3(g.x*22./(l+.3),clamp(h,-1.5,2.5)*.55+.25,g.y*22./(l+.3)); d *= inversesqrt(dot(d,d)+.05);
  return m.rgb*m.rgb*6.*on/(1.+h*h*.07)*sat((dot(N,d)+wrap)/(1.+wrap));
}
// sh: 影(1=日なた)。頂点で影を求めた材質はこちらを直接使う
vec3 shadeWith(Surface s, vec3 P, vec3 V, float sh){
  vec3 N = s.normal, L = uKeyDir.xyz;
  float nl = dot(N,L);
  // 二階調の柔らかい明暗。境目(ターミネータ)に暖色がにじむ
  float lit = mix(smoothstep(-.12,.62,nl), sat(nl), .45);
  float edge = lit*(1.-lit)*4.;
  vec3 key = uKeyCol.rgb*lit*sh;
  key *= mix(vec3(1.), vec3(1.26,.90,.66), edge*WARM*uKeyDir.w);
  float pen = sh*(1.-sh)*4.;
  key *= mix(vec3(1.), vec3(1.30,.90,.66), pen*WARM*uKeyDir.w);
  vec3 aoC = mix(vec3(s.ao), vec3(1.), sat3(s.albedo*(1.-s.ao)*1.7)); // くぼみにも地の色を残す
  vec3 amb = ambient(N)*aoC;
  // 地面からの照り返し
  amb += uKeyCol.rgb*uAmbDn.w*sat(.55-N.y*.6)*s.ao*(.35+.65*sh);
  vec3 dif = s.albedo*(1.-s.metal);
  vec3 c = dif*(key*mix(1.,s.ao,.35)+amb+(lampLight(P,N,.25)+lampBaked(P,N,.35))*s.ao);
  // 透過光(葉・草): 逆光で内側から光る
  float bl = pow(sat(dot(V,-L)),3.)*.9+.28*sat(.35-nl);
  c += dif*vec3(1.06,1.13,.64)*uKeyCol.rgb*sh*s.trans*bl;
  // 反射
  vec3 H = normalize(L+V); float nv = sat(dot(N,V)), nh = sat(dot(N,H));
  float fr = pow(1.-nv,5.);
  vec3 f0 = mix(vec3(.04), s.albedo, s.metal);
  float g = s.gloss;
  float pw = exp2(1.+9.*g);
  vec3 spec = uKeyCol.rgb*sh*sat(nl*4.)*pow(nh,pw)*(pw*.045+.08)*(f0+(1.-f0)*pow(1.-sat(dot(V,H)),5.))*smoothstep(0.,.25,g)*2.2;
  vec3 R = reflect(-V,N);
  vec3 env = mix(uAmbDn.rgb*.8, skyBase(normalize(vec3(R.x,abs(R.y)+.05,R.z)))*.9, smoothstep(-.25,.25,R.y));
  spec += env*(f0+(max(vec3(g),f0)-f0)*fr)*(s.metal*.9+.55*g*g)*s.ao;
  c += spec;
  // 輪郭の光: 空の色と主光源の回り込み
  float rm = pow(1.-nv,3.)*s.rim;
  c += rm*(uAmbUp.rgb*.55*sat(N.y*.5+.6)+uKeyCol.rgb*sh*sat(dot(-V,L)*.6+.5)*.30)*s.ao*mix(vec3(1.),s.albedo*2.5,.55);
  return c+s.emissive;
}
vec3 shade(Surface s, vec3 P, vec3 V){ return shadeWith(s,P,V, shadowAt(P,s.normal)*cloudShadow(P.xz)); }

vec3 fogColor(vec3 d){ return skyBase(normalize(vec3(d.x, max(d.y,0.)*.6+.012, d.z)))*uFogTint.rgb; }
// 空気遠近。青は先に散るので中景は青く、地平線は空へ溶ける
vec3 fogExt(vec3 P, out vec3 dir){
  vec3 v = P-uCamPos; float D = max(length(v),1e-3); dir = v/D;
  float t = uFog.y*v.y, h0 = exp(-uFog.y*(uCamPos.y-uFog.z));
  float I = max(D-6.,0.)*h0*(abs(t)>1e-3 ? (1.-exp(-t))/t : 1.);
  vec3 e = exp(-uFog.x*I*vec3(.72,1.,1.42));
  // 低い霧(朝もや)
  // 視線に沿って積もった量で決める。高さだけで切ると、遠い山に水平な線が出る
  float zt = clamp(.30*v.y,-5.,40.), mh = exp(-.30*max(uCamPos.y-uFog.z-.6+1.1*sin(dir.x*7.+dir.z*5.)*sin(dir.z*11.-dir.x*3.),0.));
  float m = uFogTint.w*(1.-exp(-D*.020*mh*(abs(zt)>1e-3 ? (1.-exp(-zt))/zt : 1.)));
  e *= 1.-sat(m);
  return max(e, vec3(1.-uFog.w));
}
vec3 applyFog(vec3 c, vec3 P){ vec3 d; vec3 e = fogExt(P,d); return c*e+fogColor(d)*(1.-e); }
`;

  // 背中が壁の時: カメラと主人公の間に立つ岩壁を、足もとの高さまで沈める(camera.js の cut)。
  // 地面と、その上に生える物が同じ式を使う。cutK は沈む度合い、cutY は沈めたあとの高さ
  C.cut = `
float cutK(vec2 xz){
  if(uCut.x<=0.) return 0.;
  vec2 a=uCamPos.xz, ab=uHero.xz-a; float L=max(length(ab),.2); ab/=L; vec2 q=xz-a; float t=dot(q,ab);
  return uCut.x*(1.-smoothstep(L+.15,L+.9,t))*(1.-smoothstep(uCut.y,uCut.y+.8,abs(q.x*ab.y-q.y*ab.x)-max(t,0.)*uCut.z));
}
// 下の 0.9m は残す。足もとまで沈めると、そこに見えない壁があるように感じる
float cutY(vec2 xz, float h){ float k=cutK(xz), d=h-uHero.y; return k>0.&&d>.9?mix(h,uHero.y+.9+(d-.9)*.04,k):h; }
`;

  // 主人公とカメラの間にあるものを網点で溶かす。溶かす画素で discard する
  C.dissolve = `
float foeMask(vec3 P){ // カメラと主の間。主に近いほど広く空ける
  vec3 a = uCamPos, ab = uFoe.xyz-a; float L = length(ab); ab /= L; float t = dot(P-a,ab); if(t>L-min(1.2,uFoe.w+.25)) return 1.;
  float r = uFoe.w*mix(.45,1.,sat(t/L)); return smoothstep(r*.9,r,length(P-a-ab*max(t,0.)));
}
float dissolveMask(vec3 P){ // 1=残す 0=消す
  vec3 a = uCamPos, b = uHero.xyz+vec3(0.,1.05,0.), ab = b-a; float L = length(ab); ab /= L;
  float t = dot(P-a,ab); if(t>L-.3 || uHero.w<=0.) return smoothstep(.45,.8,distance(P,a));
  float d = length(P-a-ab*max(t,0.));
  float r = uHero.w*mix(2.1,1.,smoothstep(.30,.72,t/L)); // カメラに近い物ほど画面を大きくふさぐので、手前は広く空ける
  return min(smoothstep(r*.90,r,d), smoothstep(.75,.95,distance(P,a))); // 網点の帯は細く。広い面が点々にならないように
}
// 退く物(家・岩・石垣・杭)も、下の 1m は残す。g: その場の地面の高さ。1=残す
float lowKeep(vec3 P, float g){ return 1.-smoothstep(.9,1.15,P.y-max(g,uHero.y)); }
void dissolveTop(vec3 P, float low){ float m = dissolveMask(P); if(uFoe.w>0.) m = min(m,foeMask(P)); m = max(m,low*smoothstep(.75,.95,distance(P,uCamPos))); if(m<1. && m<=ign(gl_FragCoord.xy)*.98+.02) discard; }
void dissolve(vec3 P){ float m = dissolveMask(P); if(uFoe.w>0.) m = min(m,foeMask(P)); if(m<1. && m<=ign(gl_FragCoord.xy)*.98+.02) discard; }
`;

  // ゾーンの地形マップと地面の大きな色むら。地面と草の葉が同じ式を使う
  C.ground = `
#include <cut>
uniform highp sampler2D uHeightMap; // r:高さ gb:法線xz a:遮蔽
uniform sampler2D uMatMap;   // r:土 g:岩 b:草の密度 a:砂
uniform sampler2D uMatMap2;  // r:草丈 g:木陰 b:乾き a:石畳
vec2 mapUV(vec2 xz){ return (xz-uMap.xy)*uMap.zw; }
float mapInside(vec2 uv){ vec2 e = min(uv,1.-uv); return smoothstep(0.,.04,min(e.x,e.y)); }
vec3 groundTint(vec2 xz, float dry){
  float a = textureLod(uNoise, xz/83., 0.).r, b = textureLod(uNoise, xz/19.+.21, 0.).g, c = textureLod(uNoise, xz/240.+.6, 0.).r;
  vec3 g = mix(uGrassA.rgb, uGrassB.rgb, smoothstep(.34,.66,a*.65+b*.38));
  g = mix(g, uGrassC.rgb, sat(smoothstep(.50,.74,c*.55+b*.5)*uGrassC.w + dry));
  // 湿った低みは青い緑、日当たりのよい所は黄みの緑
  float w = textureLod(uNoise, xz/47.+.83, 0.).r; g *= mix(vec3(.80,.98,1.10), vec3(1.10,1.02,.84), smoothstep(.36,.64,w));
  return g*(.80+.40*b);
}
`;

  C.output = `
// 出力はリニアHDR。半精度が使えない端末では圧縮して8bitへ入れる
vec4 encodeColor(vec3 c, float a){
#ifdef LDR
  return vec4(sqrt(c/(c+1.)), a);
#else
#ifdef FRAGMENT
  // 描画先は 11/11/10 ビットの浮動小数。丸めの段が空に縞を作らないよう、1目盛りより細かく散らす
  c *= 1.+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)*vec3(.0156,.0156,.0312);
#endif
  return vec4(min(c,vec3(60.)), a);
#endif
}
vec3 decodeColor(vec3 c){
#ifdef LDR
  c*=c; return c/max(1.-c,vec3(.004));
#else
  return c;
#endif
}
`;

  // ---- 手続きテクスチャ ----
  // uZ はいつも 0 の値。繰り返しの回数に足しておくと、GPU の翻訳係が繰り返しを平らに展開しなくなる
  // (展開させると、初めて開いた端末で1本の仕上げに5秒かかる)。描かれる絵は変わらない
  const TILE_NOISE = `
#include <util>
uniform int uZ;
float h1(vec2 p, float per){ p=mod(p,per); return hash12(p+.5); }
vec2 g2(vec2 p, float per){ p=mod(p,per); float a=hash12(p+17.3)*6.2831853; return vec2(cos(a),sin(a)); }
float pn(vec2 x, float per){ // 周期つき勾配ノイズ
  vec2 i=floor(x), f=fract(x), u=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(dot(g2(i,per),f), dot(g2(i+vec2(1,0),per),f-vec2(1,0)),u.x),
             mix(dot(g2(i+vec2(0,1),per),f-vec2(0,1)), dot(g2(i+vec2(1,1),per),f-vec2(1,1)),u.x),u.y)*1.5;
}
float fb(vec2 u, float per, int o){ float s=0.,a=.5; for(int i=0;i<o+uZ;i++){ s+=a*pn(u*per,per); per*=2.; a*=.5; } return s; }
// 最近点と二番目の距離、セル番号
vec4 wor(vec2 u, float per, float jit){
  vec2 x=u*per,i=floor(x),f=fract(x); float d1=9.,d2=9.; vec2 id=vec2(0.);
  for(int y=-1;y<=1+uZ;y++)for(int k=-1;k<=1+uZ;k++){ vec2 g=vec2(k,y), q=mod(i+g,per); vec2 o=.5+(hash22(q+3.7)-.5)*jit; vec2 r=g+o-f; float d=dot(r,r); if(d<d1){d2=d1;d1=d;id=q;} else if(d<d2)d2=d; }
  return vec4(sqrt(d1),sqrt(d2),id);
}
`;
  const FS_NOISE =
    TILE_NOISE +
    `
in vec2 vUV;
void main(){
  vec2 u=vUV;
  float r=.5+.72*fb(u,4.,6);
  float g=.5+.70*fb(u+.31,16.,4);
  vec4 w=wor(u,16.,1.);
  outColor=vec4(r,g,1.-w.x,hash12(floor(u*256.)+.5));
}`;
  // 材質の絵は2度に分けて焼く。1度目は高さ(16ビット)と色むら、2度目で隣との差から法線を作る。
  // 高さの式を3回並べて差を取るより、訳す量がずっと少ない
  X.TILE_OUT = `
void main(){ vec2 a=H(vUV); float h=clamp((a.x+1.)*.25,0.,1.)*65535.; outColor=vec4(floor(h/256.)/255.,mod(floor(h),256.)/255.,sat(a.y),1.); }`;
  const FS_TILE = `
uniform sampler2D uT; uniform float uStr;
float h(ivec2 c){ vec4 t=texelFetch(uT,c%textureSize(uT,0),0); return (t.r*65280.+t.g*255.)/65535.*4.-1.; }
void main(){
  ivec2 c=ivec2(gl_FragCoord.xy); float a=h(c); vec2 n=vec2(a-h(c+ivec2(1,0)),a-h(c+ivec2(0,1)))*uStr; n/=sqrt(1.+dot(n,n));
  outColor=vec4(n*.5+.5,clamp(a,0.,1.),texelFetch(uT,c,0).b);
}`;
  // prog: 高さの式(uLayer で種類を選ぶ)。tex(1辺 N の重ね絵)の各段へ、str の強さ(512 の時の値)で凹凸を焼く
  X.bakeTiles = function* (prog, tex, str, N = 512) {
    const gl = X.gl;
    const pt = X.ask(X.program('bake-tile', X.fsVS, FS_TILE));
    yield prog;
    yield pt;
    const fb = gl.createFramebuffer();
    const tmp = X.texture(null, { w: N, h: N, format: 'rgba8', filter: 'nearest' });
    for (let i = 0; i < str.length; i++) {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(0, 0, N, N);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tmp.h, 0);
      prog.use().set('uLayer', i);
      X.drawFS();
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex.h, 0, i);
      pt.use().set('uStr', (str[i] * N) / 512); // 粗い絵ほど隣との差が大きい
      pt.tex('uT', tmp);
      X.drawFS();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.depthMask(true);
      yield null;
    }
    tex.mip();
    tmp.dispose();
    gl.deleteFramebuffer(fb);
  };
  // 地面の近接ディテール 5種: rg=法線 b=高さ a=色むら
  const FS_DETAIL =
    TILE_NOISE +
    `
in vec2 vUV; uniform float uLayer;
float stones(vec2 u, float per, float jit, float sz, out float id){
  vec4 w=wor(u,per,jit); id=hash12(w.zw+1.3); float s=sz*(.35+.65*id); float e=w.x+.10*pn(u*per*3.,per*3.);
  float h=sat(1.-e/s); return id<.36?0.:sqrt(h)*s*1.2;
}
vec2 H(vec2 u){
  if(uLayer<.5){ // 土と小石
    float id1,id2,id3; float b=.5+.5*fb(u,6.,6);
    float a=stones(u+fb(u,5.,2)*.02,9.,.95,.40,id1), c=stones(u+.37,25.,1.,.44,id2)*.42, d=stones(u+.13,61.,1.,.5,id3)*.17; a*=step(.74,id1); c*=step(.60,id2);
    float s=max(a*.8,max(c,d)); float h=b*.52+.10*fb(u+.3,40.,3)+s*.62;
    float v=mix(.38+.36*fb(u+.7,9.,4), a>=max(c,d)?.35+.6*id1:(c>=d?.3+.65*id2:.3+.6*id3), step(.02,s));
    return vec2(h,v);
  }
  if(uLayer<1.5){ // 草むらの地肌: 寝た葉を重ねる
    float h=.30+.20*fb(u,8.,4)+.16*fb(u+.3,30.,4), v=.42+.22*fb(u+.6,14.,4);
    for(int l=0;l<4+uZ;l++){
      float per=26.+float(l)*11.; vec2 x=(u+float(l)*.137)*per, i=floor(x), f=fract(x);
      for(int y=-1;y<=1+uZ;y++)for(int k=-1;k<=1+uZ;k++){ vec2 g=vec2(k,y), q=mod(i+g,per); vec2 o=hash22(q+float(l)*31.); float an=hash12(q+9.1+float(l))*6.283;
        vec2 dr=vec2(cos(an),sin(an)), r=f-g-o; float t=clamp(dot(r,dr)+.34,0.,.72); vec2 p=r-dr*(t-.34); float w=.19*(1.-t/.80);
        float dd=length(p); float e=sat(1.-dd/w); float hh=(.30+.42*hash12(q+4.4))*(.6+.5*t)*(.55+.45*e)*step(.001,e);
        if(hh>h){h=mix(h,hh,.6); v=mix(v,.30+.5*hash12(q+7.7),.55);} }
    }
    return vec2(h,v);
  }
  if(uLayer<2.5){ // 岩: 割れた面を重ねた彫りと、細かい荒れ、まばらなひび
    vec2 q=u+vec2(fb(u,4.,4),fb(u+.4,4.,4))*.045; float h=0., am=1., v=0., per=4.;
    for(int o=0;o<3+uZ;o++){ vec2 x=q*per+float(o)*.37,i=floor(x),f=fract(x); float d1=9.,d2=9.; vec2 id=vec2(0.),r1=vec2(0.); for(int y=-1;y<=1+uZ;y++)for(int k=-1;k<=1+uZ;k++){ vec2 g=vec2(k,y),c=mod(i+g,per); vec2 r=g+.5+(hash22(c+3.7+float(o)*9.)-.5)*.95-f; float d=dot(r,r)*(.75+.5*hash12(c+8.)); if(d<d1){d2=d1;d1=d;id=c;r1=r;} else if(d<d2)d2=d; }
      vec2 tl=hash22(id+21.+float(o)*5.)*2.-1.; float pl=hash12(id+5.)*.55+dot(r1,tl)*.62; h+=am*pl*smoothstep(0.,.05,sqrt(d2)-sqrt(d1)+.03); if(o==0) v=hash12(id+2.); am*=.42; per*=2.6; per=floor(per); }
    vec4 w=wor(q+fb(u+.2,6.,3)*.05,3.,.9); float cr=smoothstep(.0,.05,w.y-w.x+.10*(hash12(w.zw)-.3)); h=.34+h*.36+.07*fb(u,30.,4); h*=.72+.28*cr;
    return vec2(h, .28+.26*v+.46*fb(u+.2,7.,5)+.12);
  }
  if(uLayer<3.5){ // 砂: 風紋
    float w=fb(u,3.,4); float r=.5+.5*sin((u.y*26.+w*3.2+.6*fb(u+.5,7.,2))*6.2831853); r=pow(r,1.4);
    return vec2(r*.42+.22*fb(u,24.,4)+.2, .5+.5*fb(u+.3,40.,3));
  }
  if(uLayer>4.5){ // 樹皮: 縦に裂けた板と細い筋
    vec2 q=u+vec2(fb(u,4.,4)*.05,fb(u+.5,5.,2)*.03); vec2 x=vec2(q.x*9.,q.y*3.),i=floor(x),f=fract(x); float d1=9.,d2=9.; vec2 id=vec2(0.);
    for(int y=-1;y<=1+uZ;y++)for(int k=-1;k<=1+uZ;k++){ vec2 g=vec2(k,y), c=mod(i+g,vec2(9.,3.)); vec2 r=g+hash22(c+3.7)-f; r.y*=.42; float d=dot(r,r); if(d<d1){d2=d1;d1=d;id=c;} else if(d<d2)d2=d; }
    float e=smoothstep(.0,.30,sqrt(d2)-sqrt(d1)); float fi=.5+.5*fb(vec2(u.x*1.,u.y*.25)+.2,32.,4); float h=e*(.50+.28*hash12(id))+.24*fi*e+.05; return vec2(h,.22+.35*hash12(id+4.)+.42*fi);
  }
  // 石畳: 不揃いの敷石
  vec2 q=u+vec2(fb(u,8.,2),fb(u+.5,8.,2))*.018; vec4 w=wor(q,7.,.62); float e=w.y-w.x; float id=hash12(w.zw+5.);
  float f=smoothstep(.015,.10,e+.02*fb(u+.1,24.,3)); float h=.12+f*(.38+.22*id)+.14*fb(u,16.,5)*f+.10*fb(u,40.,2)*(1.-f);
  return vec2(h, mix(.18+.2*fb(u,30.,2), .42+.42*id+.22*fb(u,12.,4), f));
}
` + X.TILE_OUT;
  // 雲用の3Dノイズ(64^3)。r:パーリン+ウォーリー g:細かいウォーリー
  const FS_N3 = `
#include <util>
in vec2 vUV; uniform float uSlice; uniform int uZ;
float h3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float wo(vec3 u,float per){ vec3 x=u*per,i=floor(x),f=fract(x); float d=9.; for(int z=-1;z<=1+uZ;z++)for(int y=-1;y<=1+uZ;y++)for(int k=-1;k<=1+uZ;k++){ vec3 g=vec3(k,y,z); vec3 r=g+h33(mod(i+g,per)+.7)-f; d=min(d,dot(r,r)); } return 1.-sqrt(d); }
float vn(vec3 u,float per){ vec3 x=u*per,i=floor(x),f=fract(x); f=f*f*(3.-2.*f);
  #define Q(a,b,c) h3(mod(i+vec3(a,b,c),per)+.3)
  return mix(mix(mix(Q(0,0,0),Q(1,0,0),f.x),mix(Q(0,1,0),Q(1,1,0),f.x),f.y),mix(mix(Q(0,0,1),Q(1,0,1),f.x),mix(Q(0,1,1),Q(1,1,1),f.x),f.y),f.z); }
void main(){
  vec3 u=vec3(vUV,uSlice);
  float p=vn(u,4.)*.5+vn(u,8.)*.27+vn(u,16.)*.15+vn(u,32.)*.08;
  float w=wo(u,4.)*.62+wo(u,8.)*.25+wo(u,16.)*.13;
  float pw=sat((p-(w-1.))/(2.-w)*.0+mix(p,w,.58));
  float d=wo(u,8.)*.60+wo(u,16.)*.28+wo(u,32.)*.12;
  outColor=vec4(pw,d,0.,1.);
}`;

  X.shared = {};
  // 共通テクスチャの焼き込み。1枚ずつ yield するので、題字の裏で少しずつ進められる
  X.bakeSteps = function* () {
    const gl = X.gl,
      S = X.shared,
      fb = gl.createFramebuffer();
    // yield をまたぐと他の人がGLの状態を変えているので、再開のたびに整える
    const begin = (size, tex, layer) => {
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      if (layer === undefined) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.h, 0);
      else gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex.h, 0, layer);
      gl.viewport(0, 0, size, size);
    };
    const end = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.depthMask(true);
    };
    const pn = X.program('bake-noise', X.fsVS, FS_NOISE),
      pd = X.program('bake-detail', X.fsVS, FS_DETAIL);
    X.program('bake-n3', X.fsVS, FS_N3);
    S.noise = X.texture(null, { w: 256, h: 256, format: 'rgba8', wrap: 'repeat', mips: true });
    const dn = X.phone ? 384 : 512; // 電話では、足もとの1点が画面の1点とほぼ同じ細かさ。512 は余りだった(3.5MB 減る)
    S.detail = X.texture(null, { w: dn, h: dn, d: 6, format: 'rgba8', wrap: 'repeat', mips: true, target: 'array', aniso: 4 });
    S.noise3 = X.texture(null, { w: 64, h: 64, d: 64, format: 'rg8', wrap: 'repeat', target: '3d' });
    yield pn;
    begin(256, S.noise);
    pn.use();
    X.drawFS();
    end();
    S.noise.mip();
    yield* X.bakeTiles(pd, S.detail, [20, 16, 40, 14, 20, 22], dn);
    gl.deleteFramebuffer(fb);
    S.cloudy = false;
  };
  // 雲のもとになる立体の雑音。雲を描くシェーダがそろった時に一度だけ焼く
  X.bakeClouds = () => {
    const gl = X.gl,
      S = X.shared;
    if (S.cloudy) return true;
    const p3 = X.program('bake-n3', X.fsVS, FS_N3);
    if (!p3.got) return false;
    p3.use();
    if (X.skip) return false; // 初めての描画の順番待ち
    const fb = gl.createFramebuffer();
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, 64, 64);
    for (let z = 0; z < 64; z++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, S.noise3.h, 0, z);
      p3.set('uSlice', (z + 0.5) / 64);
      X.drawFS();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.depthMask(true);
    return (S.cloudy = true);
  };
})();
