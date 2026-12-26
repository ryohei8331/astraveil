'use strict';
// ASTRAVEIL フル3D: 空気と天気。蛍・花粉・花びら・火の粉・海の雪・データの粒、雨・雪・灰・霧の塊・雨の波紋。
//
// 粒はどれも「カメラのまわりの箱」に敷き詰め、位置は番号と時刻だけからGPUが求める。JS は毎コマ数個の数を渡すだけ。
// 種類は土地(zone.biome)と昼夜と天気から決める。増やしたい時は LAND に1行足す。
(() => {
  const X = G.gfx;
  const fx = X.fx;
  if (!fx) return;
  const W = X.world;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // 粒の仕様
  //  cell 絵(fx3d.js の番号) / n 数 / box 幅・高さ(m) / vel 流れる速さ / size 大きさ(m) / col 色 / a 濃さ
  //  low 地面からの高さに敷く(箱の高さが高さの上限) / sway 揺れ / lit 光を受ける割合 / wind 風に乗る割合
  //  blink 明滅 / flip ひらひら回る / streak 流れる向きへ伸ばす長さ(m) / sun 日なたでだけ光る
  const S = o => ({ cell: 0, n: 100, box: [18, 8], vel: [0, 0, 0], size: 0.02, col: [1, 1, 1], a: 1, low: 0, sway: 0.4, lit: 0, wind: 0, blink: 0, flip: 0, streak: 0, sun: 0, k: () => 1, ...o });
  const day = () => 1 - X.env.night;
  const night = () => clamp((X.env.night - 0.35) * 1.6, 0, 1);
  const calm = () => 1 - (X.env.grey || 0);
  const POLLEN = S({ n: 210, box: [17, 6], vel: [0, 0.05, 0], size: 0.024, col: [1.35, 1.22, 0.85], a: 1, sway: 0.5, wind: 0.22, sun: 1, k: () => day() * calm() });
  const FIREFLY = S({ n: 110, box: [26, 2.6], low: 1, size: 0.095, col: [0.95, 1.45, 0.3], a: 1, sway: 1.5, blink: 1, k: () => night() * calm() });
  // 風に乗る綿毛。大きめなので、明るい昼でも見える
  const FLUFF = S({ cell: 12, n: 34, box: [19, 6], vel: [0.15, 0.03, 0.05], size: 0.03, col: [1.0, 0.97, 0.9], a: 0.6, sway: 0.9, lit: 1, wind: 0.75, k: () => clamp(day() * 1.4 - 0.2, 0, 1) * calm() });
  const LAND = {
    grass: [POLLEN, FIREFLY, FLUFF],
    town: [{ ...POLLEN, n: 90 }, { ...FIREFLY, n: 44 }],
    forest: [
      { ...POLLEN, n: 260, box: [16, 7], size: 0.026 },
      { ...FIREFLY, n: 150 },
      S({ cell: 6, n: 26, box: [22, 9], vel: [0.1, -0.55, 0.05], size: 0.075, col: [0.34, 0.36, 0.08], sway: 1.3, lit: 1, wind: 0.5, flip: 1 }),
    ],
    swamp: [
      S({ n: 120, box: [15, 3], low: 1, size: 0.013, col: [0.75, 0.85, 0.45], a: 0.7, sway: 1.1, sun: 0.4, k: () => day() }),
      { ...FIREFLY, n: 150, col: [0.55, 1.35, 0.5] },
    ],
    volcano: [
      S({ n: 150, box: [20, 9], vel: [0.25, 1.15, 0.1], size: 0.036, col: [1.7, 0.55, 0.1], sway: 1.1, wind: 0.3, blink: 0.35 }),
      S({ cell: 12, n: 70, box: [20, 9], vel: [0.1, -0.35, 0], size: 0.035, col: [0.16, 0.145, 0.14], a: 0.9, sway: 0.9, lit: 1, wind: 0.4 }),
    ],
    ruins: [
      S({ cell: 14, n: 80, box: [20, 7], vel: [0, 0.32, 0], size: 0.026, col: [0.35, 1.35, 1.15], sway: 0.1, blink: 0.5 }),
      S({ n: 90, box: [14, 5], vel: [0, -0.04, 0], size: 0.012, col: [0.6, 0.75, 0.8], a: 0.6, sway: 0.3, sun: 0.7 }),
    ],
    cave: [
      S({ n: 110, box: [15, 6], vel: [0, -0.05, 0], size: 0.013, col: [0.6, 0.8, 1.0], a: 0.75, sway: 0.35, sun: 0.7 }),
      S({ cell: 10, n: 30, box: [24, 5], low: 1, size: 0.09, col: [0.4, 0.9, 1.4], a: 0.9, sway: 0.05, blink: 1 }),
    ],
    moon: [
      S({ cell: 5, n: 84, box: [21, 9], vel: [0.25, -0.5, 0.1], size: 0.05, col: [0.82, 0.86, 1.0], sway: 1.4, lit: 0.75, wind: 0.6, flip: 1 }),
      S({ cell: 10, n: 40, box: [26, 7], size: 0.075, col: [0.7, 0.85, 1.5], a: 0.8, sway: 0.15, blink: 1 }),
    ],
    beach: [S({ n: 70, box: [18, 5], vel: [0.2, 0.02, 0], size: 0.015, col: [1, 0.95, 0.8], a: 0.7, sway: 0.4, wind: 0.5, sun: 1, k: () => day() * calm() })],
    abyss: [
      S({ cell: 12, n: 420, box: [17, 9], vel: [0.06, -0.13, 0.04], size: 0.026, col: [0.6, 0.85, 0.95], a: 0.75, sway: 0.5, lit: 0.45 }),
      S({ cell: 11, n: 34, box: [22, 9], vel: [0, 0.75, 0], size: 0.05, col: [0.5, 0.95, 1.3], a: 0.8, sway: 0.8, lit: 0.3 }),
    ],
    indoor: [S({ n: 60, box: [10, 4], vel: [0, -0.03, 0], size: 0.011, col: [1, 0.85, 0.6], a: 0.6, sway: 0.3, sun: 0.7 })],
  };
  const RAIN = S({ cell: 3, n: 1150, box: [15, 9], vel: [0, -13, 0], size: 0.0105, col: [1.25, 1.4, 1.6], a: 0.62, sway: 0, lit: 0.93, wind: 1.5, streak: 0.55 });
  const SNOW = S({ cell: 12, n: 620, box: [16, 8], vel: [0, -0.95, 0], size: 0.032, col: [0.95, 0.97, 1.0], a: 0.95, sway: 1.1, lit: 0.85, wind: 0.7 });
  const ASH = S({ cell: 14, n: 300, box: [17, 8], vel: [0, -0.7, 0], size: 0.026, col: [0.13, 0.12, 0.115], a: 0.95, sway: 1.3, lit: 1, wind: 0.6, flip: 1 });

  const VS = `
#define SHADOW_TAPS 4
#include <frame>
#include <lighting>
#include <ground>
uniform vec4 uA,uB,uC,uD,uE; // A:幅,高さ,大きさ,絵  B:速さ,揺れ  C:色,濃さ  D:低さ,光,風,明滅  E:回転,筋,日なた,時刻
uniform float uEx; out vec4 vT; out vec4 vC; out float vA;
void main(){
  float id=float(gl_InstanceID); vec2 h1=hash22(vec2(id*.731+.13,id*.317+1.7)), h2=hash22(vec2(id*.519+7.1,id*.223+3.3)); float t=uE.w;
  vec3 box=vec3(uA.x,uA.y,uA.x); vec3 h=vec3(h1.x,h2.x,h1.y); float sp=.75+.5*h2.y;
  vec3 vel=uB.xyz*sp; vel.xz+=uWind.xy*uWind.z*uD.z;
  vec3 sw=vec3(sin(t*(.5+h2.y)+h1.x*40.),.5*sin(t*(.7+h1.y)+h2.x*30.),cos(t*(.45+h1.x)+h2.y*50.))*uB.w*.45;
  vec3 c=uCamPos-vec3(uView[0].z,0.,uView[2].z)*uA.x*.30; // 箱は視線の先へ寄せる
  vec3 rel; rel.xz=(fract(h.xz+(vel.xz*t-c.xz)/box.xz)-.5)*box.xz; vec3 p; p.xz=c.xz+rel.xz+sw.xz; float gy=textureLod(uHeightMap,mapUV(p.xz),0.).r; float edge;
  if(uD.x>.5){ float y=fract(h.y+vel.y*t/box.y); p.y=gy+.25+y*y*box.y+sw.y*.6; edge=1.; }
  else { rel.y=(fract(h.y+(vel.y*t-c.y)/box.y)-.5)*box.y; p.y=c.y+rel.y+sw.y+uA.y*.12; edge=smoothstep(.5,.40,abs(rel.y)/box.y); edge*=step(gy,p.y); }
  edge*=smoothstep(.5,.36,max(abs(rel.x),abs(rel.z))/uA.x);
  vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vec3 Rr=vec3(uView[0].x,uView[1].x,uView[2].x),U=vec3(uView[0].y,uView[1].y,uView[2].y);
  float D=distance(p,uCamPos), px=D*2.*uRes.w/uProj[1][1]; float s=uA.z*(.65+.7*h1.y); float s2=max(s,px*.75); float a=uC.a*edge*smoothstep(.7,2.2,D)*min(1.,s*s/(s2*s2)*1.6);
  vec3 A=Rr,B=U; vec2 z=vec2(s2);
  if(uE.y>0.){ vec3 d=normalize(vel); vec3 w=cross(d,uCamPos-p); A=normalize(w); B=-d; z.y=uE.y*(.6+.8*h2.y); a=uC.a*edge*smoothstep(.4,1.6,D)*min(1.,s/s2); }
  else if(uE.x>.5){ float a1=h1.x*6.28+t*(1.4+h2.x*2.), a2=h2.y*17.+t*(1.1+h1.y); vec3 ax=vec3(cos(a1),sin(a1)*.6,sin(a1*.7)); A=normalize(ax); B=normalize(cross(A,vec3(sin(a2),cos(a2),.3))); }
  if(uD.w>0.){ float b=.5+.5*sin(t*(1.1+1.6*h1.x)+h2.x*60.); b=mix(1.,smoothstep(.35,.95,b),uD.w); a*=b; }
  if(a<.004){ gl_Position=vec4(2.,2.,2.,1.); vT=vC=vec4(0.); vA=0.; return; }
  p+=A*q.x*z.x+B*q.y*z.y; gl_Position=uViewProj*vec4(p,1.);
  vec3 up=vec3(0.,1.,0.); float sh=uE.z>0.||uD.y>0.?shadowAt(p,up)*cloudShadow(p.xz):1.; if(uE.z>0.) a*=mix(1.,.16+.84*sh*min(1.,dot(uKeyCol.rgb,vec3(.33))*.8),uE.z);
  vec3 li=ambient(up)*.7+ambient(vec3(0.))*.4+uKeyCol.rgb*sh*.55+lampLight(p,up,1.2);
  vec3 col=mix(uC.rgb*uEx,uC.rgb*(li+.03*uEx),uD.y); vec3 fd,fe=fogExt(p,fd); col=uD.y>.5?col*fe+fogColor(fd)*(1.-fe):col*fe.g;
  float cell=uA.w; vT=vec4((vec2(mod(cell,4.),floor(cell*.25))+(q*.5+.5)*.97+.015)*.25,s2,0.); vC=vec4(col,a); vA=uD.y>.3?1.:0.;
}`;
  const FS = `
#include <frame>
#include <output>
uniform sampler2D uAtlas; uniform highp sampler2D uSceneDepth; in vec4 vT; in vec4 vC; in float vA;
void main(){ vec4 t=texture(uAtlas,vT.xy); float a=t.a*vC.a; if(a<.004) discard; outColor=encodeColor(vC.rgb*(.65+.5*t.b)*a,a*vA); }`;

  // 雨粒が地面で弾ける輪と、小さな王冠
  const VS_SP = `
#include <frame>
#include <lighting>
#include <ground>
uniform vec4 uA; uniform float uEx; out vec4 vT; out vec4 vC;
void main(){
  float id=float(gl_InstanceID); float t=uA.x, per=.42+.25*hash12(vec2(id,3.1)); float n=t/per+hash12(vec2(id,9.7))*7.; float u=fract(n), k=floor(n);
  vec2 h=hash22(vec2(id*.37+k*.113,k*.57+id*.071)); vec3 f=normalize(vec3(-uView[0].z,0.,-uView[2].z)); vec2 c=uCamPos.xz+f.xz*5.5;
  vec2 xz=c+(h-.5)*vec2(17.); float gy=textureLod(uHeightMap,mapUV(xz),0.).r; bool wet=gy<uA.z; if(wet) gy=uA.z;
  vec4 m2=texture(uMatMap,mapUV(xz)); float grass=wet?0.:m2.b;
  vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vec3 p; float crown=step(.5,fract(id*.5)); float D=distance(vec3(xz.x,gy,xz.y),uCamPos);
  if(crown>.5){ vec3 Rr=vec3(uView[0].x,uView[1].x,uView[2].x); float s=.030+.045*u; p=vec3(xz.x,gy+.02+s*1.2,xz.y)+Rr*q.x*s*1.4+vec3(0.,q.y*s*1.2,0.); }
  else { float s=(wet?.20:.085)*(.35+u); vec3 N=wet?vec3(0.,1.,0.):texture(uHeightMap,mapUV(xz)).gbb; vec2 g=wet?vec2(0.):N.xy*0.; p=vec3(xz.x+q.x*s,gy+.02,xz.y+q.y*s); }
  float a=uA.y*(1.-u)*(1.-smoothstep(.25,.6,grass)*.9)*smoothstep(12.,5.,D)*smoothstep(.6,1.5,D);
  if(a<.01){ gl_Position=vec4(2.,2.,2.,1.); vT=vC=vec4(0.); return; }
  gl_Position=uViewProj*vec4(p,1.); vec3 li=ambient(vec3(0.,1.,0.))*1.25+uKeyCol.rgb*.3; vT=vec4(q,u,crown); vC=vec4(li*vec3(.80,.88,.95),a);
}`;
  const FS_SP = `
#include <frame>
#include <output>
in vec4 vT; in vec4 vC;
void main(){ float r=length(vT.xy),a; if(vT.w>.5){ float x=abs(vT.x),y=vT.y*.5+.5; float arc=1.-smoothstep(.0,.20,abs(x-(.25+.55*y))); a=arc*(1.-y)*.9+smoothstep(.16,.0,length(vec2(x-.8*vT.z,y-.75*(1.-vT.z)-.1)))*.8; } else a=smoothstep(.55,.85,r)*(1.-smoothstep(.85,1.,r)); a*=vC.a; if(a<.01) discard; outColor=encodeColor(vC.rgb*a,a*.5); }`;

  // 霧の塊: 大きく柔らかい雲を低く流す。地形との境目は奥行きで溶かす
  const VS_F = `
#define SHADOW_TAPS 4
#include <frame>
#include <lighting>
#include <ground>
uniform vec4 uA; out vec4 vT; out vec4 vC; out float vS;
void main(){
  float id=float(gl_InstanceID); vec2 h=hash22(vec2(id*3.1+.7,id*1.7+2.2)),h2=hash22(vec2(id*5.3,id*.9+4.)); float B=44.; vec2 c=uCamPos.xz-vec2(uView[0].z,uView[2].z)*13.;
  vec2 rel=(fract(h+(uWind.xy*uA.x*(.25+.25*h2.x)-c)/B)-.5)*B; vec2 xz=c+rel; float gy=max(textureLod(uHeightMap,mapUV(xz),0.).r,uA.w); float s=4.2+3.8*h2.y;
  vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vec3 Rr=vec3(uView[0].x,uView[1].x,uView[2].x); vec3 p=vec3(xz.x,gy+s*.20,xz.y); float D=distance(p,uCamPos);
  p+=Rr*q.x*s+vec3(0.,1.,0.)*q.y*s*.40; float a=uA.y*smoothstep(.5,.38,max(abs(rel.x),abs(rel.y))/B)*smoothstep(3.5,9.,D);
  gl_Position=uViewProj*vec4(p,1.); vec3 up=vec3(0.,1.,0.); vec3 fd,fe=fogExt(p,fd); vec3 col=(ambient(up)*.85+uKeyCol.rgb*.30*shadowAt(p,up)+lampLight(p,up,1.)*.6)*vec3(.80,.86,.92); col=mix(col,fogColor(fd),.35); col=col*fe+fogColor(fd)*(1.-fe);
  vT=vec4(q,h*7.); vC=vec4(col,a); vS=s;
}`;
  const FS_F = `
#include <frame>
#include <output>
uniform sampler2D uNoise; uniform highp sampler2D uSceneDepth; uniform vec4 uA; in vec4 vT; in vec4 vC; in float vS;
float viewZ(float d){ return uProj[3][2]/(d*2.-1.+uProj[2][2]); }
void main(){ float r=dot(vT.xy*vec2(1.,1.08),vT.xy*vec2(1.,1.08)); if(r>1.) discard; vec2 u=vT.xy*vec2(.10,.05)+vT.zw; float n=textureLod(uNoise,u+vec2(uA.x*.006,0.),0.).r*.62+textureLod(uNoise,u*2.7-vec2(uA.x*.011,uA.x*.004),0.).g*.42;
  float a=(1.-r)*(1.-r)*smoothstep(.34,.74,n)*vC.a; a*=clamp((viewZ(textureLod(uSceneDepth,gl_FragCoord.xy*uRes.zw,0.).r)-viewZ(gl_FragCoord.z))/1.8,0.,1.); if(a<.004) discard; outColor=encodeColor(vC.rgb*a,a); }`;

  let pA = null;
  let pS = null;
  let pF = null;
  let quad = null;
  let list = [];
  let zone = null;
  let time = 0;
  let flash = 0;
  let struck = 0;
  const wet = { rain: 0, fog: 0 };

  // 雷: 空の遠くに稲妻を走らせる
  const farBolt = () => {
    const c = X.camera;
    const a = c.yaw + (Math.random() - 0.5) * c.hfov * 1.1;
    const d = 95 + Math.random() * 60;
    const x = c.pos[0] + Math.cos(a) * d;
    const z = c.pos[2] + Math.sin(a) * d;
    const y0 = 62;
    const b = fx.bolt(x + (Math.random() - 0.5) * 30, y0, z, x, 2, z, 0.75, 5, 0.34, 3.2, 3.2, 3.6, 2);
    if (!b) return;
    for (let i = 0; i < 2; i++) {
      const k = 6 + ((Math.random() * 6) | 0);
      const o = k * 3;
      fx.bolt(b.P[o], b.P[o + 1], b.P[o + 2], b.P[o] + (Math.random() - 0.5) * 34, b.P[o + 1] - 18 - Math.random() * 12, b.P[o + 2], 0.4, 3, 0.28, 2.6, 2.6, 3.1, 1.5, 0.02, 10);
    }
  };

  const drawSpec = (s, k) => {
    const q = fx.scale;
    const n = Math.max(1, Math.round(s.n * q));
    pA.set('uA', s.box[0], s.box[1], s.size, s.cell);
    pA.set('uB', s.vel[0], s.vel[1], s.vel[2], s.sway);
    pA.set('uC', s.col[0], s.col[1], s.col[2], s.a * k);
    pA.set('uD', s.low, s.lit, s.wind, s.blink);
    pA.set('uE', s.flip, s.streak, s.sun, time);
    quad.draw(n);
  };

  const layer = {
    name: 'air',
    order: 74,
    init() {
      pA = X.program('air', VS, FS);
      pS = X.program('air-splash', VS_SP, FS_SP);
      pF = X.program('air-fog', VS_F, FS_F);
      quad = X.mesh({ mode: X.gl.TRIANGLE_STRIP, count: 4 });
    },
    enter(z) {
      zone = z;
      const b = z.underwater ? 'abyss' : z.indoor ? 'indoor' : z.biome;
      list = LAND[b] || LAND.grass;
    },
    update(dt) {
      time += fx.on ? fx.dt : dt;
      const w = G.weather;
      const type = w ? w.type : 'clear';
      const k = w ? w.intensity : 0;
      wet.rain = type === 'rain' ? k : 0;
      wet.fog = type === 'fog' ? k : 0;
      const f = w && w.flash > 0 ? w.flash : 0;
      if (f > flash + 0.05 && fx.on) {
        farBolt();
        struck = 1;
      }
      flash = f;
      struck = Math.max(0, struck - dt * 3.2);
    },
    transparent() {
      if (!zone || !fx.atlas() || !fx.on) return;
      const gl = X.gl;
      const w = G.weather;
      const type = w ? w.type : 'clear';
      const k = w ? w.intensity : 0;
      const ex = 1 / Math.max(0.35, X.env.exposure || 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      // 霧の塊(天気の霧・沼・朝もや)
      const mist = X.env.closed ? 0 : Math.max(wet.fog * 0.85, zone.biome === 'swamp' ? 0.34 : 0, clamp((X.env.cur.mist || 0) * 1.2, 0, 0.32) * (zone.biome === 'beach' ? 0.4 : 1));
      if (mist > 0.03 && X.quality.level > 0) {
        pF.use();
        pF.set('uA', time, mist, 0, W.waterY);
        quad.draw(X.quality.level === 2 ? 15 : 8);
      }
      pA.use();
      pA.tex('uAtlas', fx.atlas());
      pA.set('uEx', ex);
      for (const s of list) {
        const a = s.k();
        if (a > 0.02) drawSpec(s, a);
      }
      if (k > 0.03) {
        const s = type === 'rain' ? RAIN : type === 'snow' ? SNOW : type === 'ash' ? ASH : null;
        if (s) drawSpec(s, Math.min(1, k * 1.2));
        if (type === 'rain') {
          pS.use();
          pS.set('uA', time, k, W.waterY, 0);
          pS.set('uEx', ex);
          quad.draw(Math.round(230 * fx.scale));
        }
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    },
    // 稲光だけは画面全体をうっすら白くする(目に痛くない濃さに抑える)
    overlay(ctx) {
      if (struck <= 0 || !fx.on) return;
      const a = 0.17 * struck * struck * (0.6 + 0.4 * Math.sin(struck * 26));
      if (a < 0.01) return;
      ctx.fillStyle = 'rgba(214,226,255,1)';
      ctx.globalAlpha = a;
      ctx.fillRect(0, 0, X.camera.w, X.camera.h);
      ctx.globalAlpha = 1;
    },
  };
  X.layer(layer);
  X.air = layer;

  // 2Dの雨・雪・霧は、3Dの天気が出ている間は描かない
  if (G.weather) {
    const draw2 = G.weather.draw;
    G.weather.draw = (ctx, w, h) => {
      if (fx.on && !layer.off) return;
      draw2(ctx, w, h);
    };
  }
})();
