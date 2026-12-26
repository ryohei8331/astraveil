'use strict';
// ASTRAVEIL フル3D: 水面。解決済みの色と深度を読み、屈折・吸収・画面空間反射・岸の泡を1枚で描く。
(() => {
  const X = G.gfx,
    W = X.world;
  let mesh = null,
    far = null,
    prog = null,
    progFar = null,
    bounds = null;
  const VS = `
#include <frame>
in vec3 aPos; out vec3 vP;
void main(){ vP=aPos;
  gl_Position=uViewProj*vec4(vP,1.); }`;
  const FS = `
#include <frame>
#include <lighting>
#include <skymap>
#include <ground>
#include <output>
in vec3 vP; uniform sampler2D uSceneCol; uniform highp sampler2D uSceneDepth; uniform vec3 uDeep, uShallow; uniform float uSSR;
float viewZ(float d){ return uProj[3][2]/(d*2.-1.+uProj[2][2]); }
vec3 waveN(vec2 p, float k, float px){ // px: 画素が覆う水面の幅(m)。細かい波は遠くでならす
  vec3 L=max(log2(px*256.*vec3(.115,.31,.83)),0.);
  vec2 w=uWind.xy; float t=uTime;
  float h0=textureLod(uNoise,p*.115-w*t*.020,L.x).r+textureLod(uNoise,p*.31+w.yx*t*.026,L.y).g*.5+textureLod(uNoise,p*.83-w*t*.055,L.z).g*.24;
  float hx=textureLod(uNoise,(p+vec2(.10,0.))*.115-w*t*.020,L.x).r+textureLod(uNoise,(p+vec2(.10,0.))*.31+w.yx*t*.026,L.y).g*.5+textureLod(uNoise,(p+vec2(.10,0.))*.83-w*t*.055,L.z).g*.24;
  float hz=textureLod(uNoise,(p+vec2(0.,.10))*.115-w*t*.020,L.x).r+textureLod(uNoise,(p+vec2(0.,.10))*.31+w.yx*t*.026,L.y).g*.5+textureLod(uNoise,(p+vec2(0.,.10))*.83-w*t*.055,L.z).g*.24;
  return normalize(vec3((h0-hx)*k,1.,(h0-hz)*k));
}
void main(){
  vec3 V=uCamPos-vP; float D=length(V); V/=D;
#ifdef FAR
  if(vP.x>uMap.x&&vP.z>uMap.y&&vP.x<uMap.x+1./uMap.z&&vP.z<uMap.y+1./uMap.w && uWaterIn<.5) discard;
  float sm=clamp(60./D,.0,1.); vec3 N=waveN(vP.xz*.35,.9*sm+.03,D*.0004/max(V.y,.08)); float fr=.03+.97*pow(1.-max(dot(N,V),0.),5.);
  vec3 R=reflect(-V,N); R.y=abs(R.y)+.02; vec3 c=mix(uDeep*(ambient(vec3(0.,1.,0.))+uKeyCol.rgb*.5),skyFull(normalize(R)),clamp(fr,0.,.92));
  vec3 H=normalize(V+uKeyDir.xyz); float sp=pow(max(dot(N,H),0.),mix(240.,900.,sm))*26.; c+=uKeyCol.rgb*sp*.5;
  outColor=encodeColor(applyFog(c,vP),1.);
#elif defined(MIRROR)
  // 床に張った水鏡(1)と磨いた硝子(2): 波はほとんど無く、立つものを逆さに映す
  vec2 uv=gl_FragCoord.xy*uRes.zw; vec3 bot=decodeColor(textureLod(uSceneCol,uv,0.).rgb); float zs=viewZ(textureLod(uSceneDepth,uv,0.).r), zw=viewZ(gl_FragCoord.z); if(zs<zw) discard;
  vec3 N=vec3(0.,1.,0.);
  #if MIRROR==1
  N=mix(N,waveN(vP.xz*.6,.16,D*.0009/max(V.y,.10)),smoothstep(40.,6.,D));
  for(int i=0;i<4;i++){ vec4 u=uPush[i]; if(u.w<=0.) continue; vec2 q=vP.xz-u.xz; float l=length(q); N.xz+=q/(l+.05)*sin(l*9.-uTime*7.)*.045*exp(-l*1.5); } N=normalize(N);
  #endif
  vec3 R=reflect(-V,N); R.y=max(R.y,.02); R=normalize(R); vec3 ref=MIRROR==1?skyFull(R):skyBase(R)*.3; ref*=min(1.,(MIRROR==1?1.25:.32)/max(max(ref.r,ref.g),max(ref.b,.001))); // 映った太陽のにじみで、上に立つ者が白く消えないように
  if(uSSR>.5){ float st=.22,tt=.12,hit=0.; vec2 hu=vec2(0.);
    for(int i=0;i<20;i++){ vec4 q=uViewProj*vec4(vP+R*tt,1.); if(q.w<.05)break; vec2 su=q.xy/q.w*.5+.5; if(su.x<0.||su.x>1.||su.y>1.||su.y<0.)break; float df=q.w-viewZ(textureLod(uSceneDepth,su,0.).r);
      if(df>0.&&df<st*1.6+.35){ float lo=tt-st,hi=tt; for(int k=0;k<4;k++){ float mi=(lo+hi)*.5; vec4 w=uViewProj*vec4(vP+R*mi,1.); vec2 mu=w.xy/w.w*.5+.5; if(w.w>viewZ(textureLod(uSceneDepth,mu,0.).r)) hi=mi; else lo=mi; su=mu; }
        hu=su; vec2 ed=smoothstep(vec2(0.),vec2(.10),su)*smoothstep(vec2(0.),vec2(.06),1.-su); hit=ed.x*ed.y; break; }
      tt+=st; st*=1.30; }
    if(hit>0.) ref=mix(ref,decodeColor(textureLod(uSceneCol,hu,0.).rgb),hit); }
  float fr=pow(1.-max(dot(N,V),0.),5.); float k=MIRROR==1?mix(.46,.90,smoothstep(0.,.60,fr+.22*(1.-V.y))):mix(.10,.80,fr);
  vec3 c=bot*(MIRROR==1?mix(1.,.55,k):1.-.6*k)+ref*k*(MIRROR==1?vec3(.72,.80,.98):vec3(.8,.9,1.));
  if(MIRROR==1){ vec3 H=normalize(V+uKeyDir.xyz); c+=uKeyCol.rgb*pow(max(dot(N,H),0.),900.)*2.2; }
  outColor=encodeColor(c,1.);
#else
  vec2 uv=gl_FragCoord.xy*uRes.zw; float zs=viewZ(textureLod(uSceneDepth,uv,0.).r), zw=viewZ(gl_FragCoord.z);
  float px=D*.0009/max(V.y,.10); vec3 N=waveN(vP.xz,.80*mix(1.,.45,smoothstep(5.,34.,D)),px);
  float th=max(zs-zw,0.);
  // 屈折: 揺らいだ先が手前の物なら揺らさない
  vec2 ru=uv+N.xz*vec2(.055,.075)*min(th,1.)*clamp(4./zw,0.2,1.); float z2=viewZ(textureLod(uSceneDepth,ru,0.).r); if(z2<zw){ru=uv;z2=zs;} 
  vec3 bot=decodeColor(textureLod(uSceneCol,ru,0.).rgb); float tz=max(z2-zw,0.)*D/max(zw,.01); float dep=tz*max(V.y,.12);
  float ht=vP.y-textureLod(uHeightMap,mapUV(vP.xz),0.).r;
  float ab=min(tz*1.1,8.); vec3 tr=exp(-ab*vec3(.95,.34,.38));
  float sh=shadowAt(vP,vec3(0.,1.,0.))*cloudShadow(vP.xz);
  vec3 lit=ambient(vec3(0.,1.,0.))+uKeyCol.rgb*sh*(.35+.4*uKeyDir.y);
  // 水底にゆれる光の網
  float ca=textureLod(uNoise,vP.xz*.42+uTime*.021,0.).b, cb=textureLod(uNoise,vP.zx*.42-uTime*.018+.4,0.).b; float cau=pow(max(min(ca,cb),0.),3.)*3.2*exp(-dep*1.2)*sh;
  vec3 body=bot*tr*(1.+cau*.9*uKeyDir.w)+mix(uShallow,uDeep,smoothstep(.1,2.4,ab))*lit*(1.-tr);
  // 反射: 画面空間を走査し、外れたら空
  vec3 Rn=normalize(mix(vec3(0.,1.,0.),N,mix(.20,.62,smoothstep(3.,20.,D)))); /* 足もとでは波の傾きを弱め、映る影を折れ線に刻まない */ vec3 R=reflect(-V,Rn); R.y=max(R.y,.015); R=normalize(R);
  vec3 ref=skyFull(R); 
  if(uSSR>.5){ vec4 a=uViewProj*vec4(vP,1.); vec3 e=vP+R*.0; float st=.35, tt=.25; float hit=0.; vec2 hu=vec2(0.);
    for(int i=0;i<18;i++){ vec3 p=vP+R*tt; vec4 q=uViewProj*vec4(p,1.); if(q.w<.05)break; vec2 su=q.xy/q.w*.5+.5; if(su.x<0.||su.x>1.||su.y>1.||su.y<0.)break; float zz=viewZ(textureLod(uSceneDepth,su,0.).r); float df=q.w-zz;
      if(df>0.&&df<st*1.6+.35){ float lo=tt-st,hi=tt; for(int k=0;k<4;k++){ float mi=(lo+hi)*.5; vec4 w=uViewProj*vec4(vP+R*mi,1.); vec2 mu=w.xy/w.w*.5+.5; if(w.w>viewZ(textureLod(uSceneDepth,mu,0.).r)) hi=mi; else lo=mi; su=mu; }
        hu=su; vec2 ed=smoothstep(vec2(0.),vec2(.08),su)*smoothstep(vec2(0.),vec2(.06),1.-su); hit=ed.x*ed.y; break; }
      tt+=st; st*=1.32; }
    if(hit>0.) ref=mix(ref,decodeColor(textureLod(uSceneCol,hu,0.).rgb),hit); }
  float fr=.025+.975*pow(1.-max(dot(Rn,V),0.),5.);
  vec3 c=mix(body,ref,clamp(fr*1.12+.04,0.,1.));
  vec3 H=normalize(V+uKeyDir.xyz); vec3 Ns=waveN(vP.xz*1.7+3.,2.1,px*1.7); float nr=smoothstep(26.,4.,D); float sp=pow(max(dot(normalize(N+Ns*.6),H),0.),mix(160.,420.,nr)); c+=uKeyCol.rgb*min(sp*mix(7.,20.,nr)*mix(1.,.10,uMisc.x),mix(20.,1.6,uMisc.x))*sh*step(.02,uKeyDir.y); // 月の照り返しは穏やかに
  // 岸の泡と濡れ際
  float fn=textureLod(uNoise,vP.xz*.55+uTime*.012,0.).g*.6+textureLod(uNoise,vP.xz*1.7-uTime*.02,0.).b*.45; float edge=smoothstep(.17,.0,ht+(fn-.5)*.16+.018*sin(uTime*1.1+fn*9.)); c=mix(c,(lit)*vec3(.80,.86,.86),edge*smoothstep(.44,.66,fn)*.32);
  float alp=smoothstep(.0,.05,th);
  outColor=encodeColor(mix(bot,applyFog(c,vP),alp),1.);
#endif
}`;
  // 睡蓮の葉と花(湿地)。水面に浮かぶ円盤を1つの網にまとめる
  const VS_L = `
#include <frame>
#include <lighting>
in vec3 aPos; in vec4 aNrm; in vec4 iA; in vec4 iB; out vec3 vP; out vec3 vN; out vec4 vC;
void main(){ float c=iB.x,s=iB.y; vec3 p=aPos*iA.w*(aNrm.w>.5?iB.w:1.); p=vec3(p.x*c+p.z*s,p.y,-p.x*s+p.z*c); vP=vec3(iA.x,iA.z,iA.y)+p; vP.y+=.012*sin(uTime*.9+iA.x*3.+iA.y*2.); vN=vec3(aNrm.x*c+aNrm.z*s,aNrm.y,-aNrm.x*s+aNrm.z*c); vC=vec4(length(aPos.xz),aNrm.w,iB.z,1.); gl_Position=uViewProj*vec4(vP,1.); }`;
  const FS_L = `
#include <frame>
#include <lighting>
#include <output>
in vec3 vP; in vec3 vN; in vec4 vC;
void main(){ vec3 N=normalize(vN), V=normalize(uCamPos-vP); if(dot(N,V)<0.) N=-N; vec3 c=vC.y>.5?mix(vec3(.95,.62,.10),mix(vec3(.94,.80,.86),vec3(.96,.93,.88),vC.z),smoothstep(.05,.20,vC.x)):mix(vec3(.10,.17,.05),vec3(.24,.27,.08),vC.z)*(.75+.5*vC.x);
  Surface s=surface(c,N); s.trans=vC.y*.5; s.gloss=.35*(1.-vC.y); outColor=encodeColor(applyFog(shade(s,vP,V),vP),1.); }`;
  const lilyShape = () => {
    const p = [];
    const n = [];
    const ix = [];
    const v = (x, y, z, a, b, c, f) => {
      p.push(x, y, z);
      n.push(a, b, c, f);
      return p.length / 3 - 1;
    };
    // 切れ込みのある葉
    const o = v(0, 0.012, 0, 0, 1, 0, 0);
    let q = null;
    for (let i = 0; i <= 13; i++) {
      const a = 0.24 + (i / 13) * 5.8;
      const e = v(
        Math.cos(a) * 0.5,
        0.02 + 0.012 * Math.sin(a * 5),
        Math.sin(a) * 0.5,
        Math.cos(a) * 0.12,
        1,
        Math.sin(a) * 0.12,
        0
      );
      if (q !== null) ix.push(o, e, q);
      q = e;
    }
    // 花弁を三重に
    for (let r = 0; r < 3; r++) {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * 6.283 + r * 0.4;
        const L = 0.3 - r * 0.07;
        const up = 0.35 + r * 0.45;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const w = 0.075;
        const nn = [-c * up, 0.8, -s * up];
        const A = v(c * 0.02, 0.05, s * 0.02, ...nn, 1);
        const B = v(c * L * 0.55 - s * w, 0.05 + L * up * 0.5, s * L * 0.55 + c * w, ...nn, 1);
        const C = v(c * L * 0.55 + s * w, 0.05 + L * up * 0.5, s * L * 0.55 - c * w, ...nn, 1);
        const D = v(c * L, 0.05 + L * up, s * L, ...nn, 1);
        ix.push(A, B, C, C, B, D);
      }
    }
    return { pos: new Float32Array(p), nrm: new Float32Array(n), index: new Uint16Array(ix) };
  };
  let lily = null;
  let progL = null;
  let progM = null;

  const layer = {
    // 水鏡の床のための先訳し(terrain.js が暇なときに一つずつ呼ぶ)
    warm: [1, 2].map(k => () => X.program('floor-mirror', VS, FS, { MIRROR: k })),
    name: 'water',
    order: 60,
    init() {
      prog = X.program('water', VS, FS);
      progFar = X.program('water-far', VS, FS.replace('uniform float uSSR;', 'uniform float uSSR, uWaterIn;'), { FAR: 1 });
      mesh = far = lily = null;
    },
    build(zone) {
      if (mesh) {
        mesh.dispose();
        mesh = null;
      }
      if (far) {
        far.dispose();
        far = null;
      }
      if (lily) {
        lily.mesh.dispose();
        lily = null;
      }
      bounds = null;
      const fl = W.bio.floor;
      progM = fl === 'mirror' || fl === 'glass' ? X.program('floor-mirror', VS, FS, { MIRROR: fl === 'mirror' ? 1 : 2 }) : null;
      if (progM) {
        const e = fl === 'mirror' ? 26 : 14,
          x0 = -e,
          x1 = W.w + e,
          z0 = -e,
          z1 = W.d + e,
          y = 0.012;
        mesh = X.mesh({
          attributes: { aPos: { data: new Float32Array([x0, y, z0, x1, y, z0, x0, y, z1, x1, y, z1]), size: 3 } },
          index: new Uint16Array([0, 2, 1, 1, 2, 3]),
        });
        bounds = { x: W.w / 2, z: W.d / 2, r: 60 };
      }
      const g = G.world.S,
        T = W.TM,
        set = new Set(),
        v = [],
        ix = [];
      if (W.D.water) {
        const ext = W.bio.sur === 'sea' ? 17 : 0;
        for (let z = -ext; z < g.th + ext; z++)
          for (let x = -ext; x < g.tw + ext; x++)
            if (W.sample('water', (x + 0.5) * T, (z + 0.5) * T) > 0.04 || G.world.tile(x, z) === '~')
              for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) set.add(x + a + ',' + (z + b));
        let x0 = 1e9,
          x1 = -1e9,
          z0 = 1e9,
          z1 = -1e9;
        for (const k of set) {
          const [x, z] = k.split(',').map(Number),
            o = v.length / 3,
            X0 = x * T,
            Z0 = z * T;
          v.push(X0, W.waterY, Z0, X0 + T, W.waterY, Z0, X0, W.waterY, Z0 + T, X0 + T, W.waterY, Z0 + T);
          ix.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
          x0 = Math.min(x0, X0);
          x1 = Math.max(x1, X0 + T);
          z0 = Math.min(z0, Z0);
          z1 = Math.max(z1, Z0 + T);
        }
        if (v.length) {
          mesh = X.mesh({ attributes: { aPos: { data: new Float32Array(v), size: 3 } }, index: new Uint32Array(ix) });
          bounds = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 };
        }
      }
      if (W.farWater !== null) {
        const y = W.farWater,
          s = 3600,
          cx = W.w / 2,
          cz = W.d / 2,
          n = 24,
          p = [],
          q = [];
        for (let j = 0; j <= n; j++)
          for (let i = 0; i <= n; i++) {
            const f = t => {
              t = (t / n) * 2 - 1;
              return Math.sign(t) * Math.pow(Math.abs(t), 2.2) * s;
            };
            p.push(cx + f(i), y, cz + f(j));
          }
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++) {
            const o = j * (n + 1) + i;
            q.push(o, o + n + 1, o + 1, o + 1, o + n + 1, o + n + 2);
          }
        far = X.mesh({ attributes: { aPos: { data: new Float32Array(p), size: 3 } }, index: new Uint16Array(q) });
      }
      const sea = W.bio.sur === 'sea';
      const wc =
        W.bio.water || (zone.biome === 'moon' ? ['#3a5486', '#8fb4d8'] : sea ? ['#0c5676', '#3fb3b4'] : ['#1c4a4a', '#4a7a66']);
      layer.deep = X.lin(wc[0]);
      layer.shallow = X.lin(wc[1]);
      if (W.bio.lily && W.D.water) {
        const r = X.noise.rng(g.tw * 7 + g.th),
          a = [];
        for (let i = 0; i < 1500; i++) {
          const x = r() * W.w,
            z = r() * W.d,
            q = W.sample('water', x, z);
          if (q < 0.6 || X.noise.perlin(x / 4 + 3, z / 4) < 0.02) continue;
          const an = r() * 6.283;
          a.push(x, z, W.waterY, 0.5 + 0.7 * r(), Math.cos(an), Math.sin(an), r(), r() < 0.14 ? 1 : 0);
        }
        if (a.length) {
          const q = lilyShape();
          progL = X.program('lily', VS_L, FS_L, { SHADOW_TAPS: 4 });
          lily = X.scatter(new Float32Array(a), 8, 8, 420);
          lily.mesh = X.mesh({
            attributes: { aPos: { data: q.pos, size: 3 }, aNrm: { data: q.nrm, size: 4 } },
            index: q.index,
            instances: {
              iA: { data: new Float32Array(lily.cap * 8), size: 4, stride: 32, dynamic: true },
              iB: { from: 'iA', data: null, size: 4, stride: 32, offset: 16, type: 5126 },
            },
            instanceCount: 0,
          });
        }
      }
    },
    draw(pass) {
      if (!lily) return;
      const n = lily.gather(pass, 42 * pass.q.reach, 0.5);
      if (!n) return;
      X.gl.disable(X.gl.CULL_FACE);
      progL.use();
      lily.mesh.update('iA', lily.out, n * 8);
      lily.mesh.draw(n);
    },
    visible(pass) {
      return !!(mesh && bounds && pass.visible(bounds.x, W.waterY, bounds.z, bounds.r));
    },
    // 沖の水は不透明として地形と一緒に描く(深度つき)
    drawFar() {
      if (!far || X.env.closed) return;
      progFar.use();
      progFar.set('uDeep', layer.deep);
      progFar.set('uShallow', layer.shallow);
      progFar.set('uWaterIn', 0);
      far.draw();
    },
    transparent(pass) {
      if (!this.visible(pass)) return;
      const gl = X.gl;
      gl.disable(gl.BLEND);
      gl.depthMask(false);
      const p = progM || prog;
      p.use();
      p.tex('uSceneCol', X.scene.copyTex);
      p.set('uDeep', layer.deep);
      p.set('uShallow', layer.shallow);
      p.set('uSSR', pass.q.ssr ? 1 : 0);
      mesh.draw();
      gl.depthMask(true);
    },
  };
  X.water = layer;
  X.layer(layer);
})();
