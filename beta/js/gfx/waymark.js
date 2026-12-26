'use strict';
// 次の目的地の光: G.Guide.target() の場所に、遠くからでも見える細い金色の光を立てる。
// 近づくと光は薄れ、足もとの輪だけが残る(人や敵の姿を隠さない)。木や家の向こうでも、うっすら透けて見える。
// 着いた時・目的が変わった時・立ち止まった時は、歩ける道にそって光の粒が並び、行き先へ流れる。
(() => {
  const X = G.gfx;
  const VS = `
#include <frame>
in vec3 aPos; // x: 左右 y: 上下 z: 種類(0 光の柱 1 足もとの輪 2 昇る粒)
uniform vec4 uAt; uniform vec4 uLook; // uAt: 位置と濃さ uLook: 柱の高さ, 太さ, 輪の濃さ, 遠さ
out vec3 vT; out float vD;
void main(){
  vec3 p=uAt.xyz; vec3 R=normalize(vec3(uView[0][0],0.,uView[2][0])); vT=aPos;
  if(aPos.z<.5){ p+=R*aPos.x*uLook.y; p.y+=aPos.y*uLook.x; }
  else if(aPos.z<1.5){ p.x+=aPos.x*1.15; p.z+=aPos.y*1.15; p.y+=.07; }
  else { float id=floor(aPos.z-2.+.01), a=fract(uTime*.22+id*.137); vec2 q=vec2(aPos.x,aPos.y); float an=id*2.4+uTime*.3;
    vec3 U=vec3(uView[0][1],uView[1][1],uView[2][1]); p+=vec3(cos(an)*.55,.1+a*2.6,sin(an)*.55)+(R*q.x+U*q.y)*(.035+.0016*uLook.w); vT.z=2.; vT.x=q.x; vT.y=q.y; vD=0.; gl_Position=uViewProj*vec4(p,1.); vT.z=2.+sin(a*3.1416)*.9; return; }
  vD=distance(p,uCamPos); gl_Position=uViewProj*vec4(p,1.);
}`;
  const FS = `
#include <frame>
#include <util>
#include <output>
uniform vec4 uAt; uniform vec4 uLook; uniform vec3 uCol;
in vec3 vT; in float vD;
void main(){
  float a;
  if(vT.z<.5){ float x=abs(vT.x), y=vT.y; float core=exp(-x*x*26.), soft=exp(-x*x*5.);
    float fade=smoothstep(1.,.25,y)*smoothstep(0.,.03,y+.012); a=(core*.75+soft*.28)*fade*(.88+.12*sin(uTime*1.7+y*9.))*uAt.w*(1.-smoothstep(.75,1.,x)); }
  else if(vT.z<1.5){ float r=length(vT.xy); float w=fract(uTime*.35); a=(exp(-pow((r-.62)*13.,2.))*.7+exp(-pow((r-.25-.6*w)*16.,2.))*.5*(1.-w)+.10*smoothstep(.62,.2,r))*uLook.z*smoothstep(1.,.86,r); }
  else { float r=length(vT.xy); a=max(0.,1.-r); a*=a*(vT.z-2.)*uLook.z*1.3; }
  if(a<.003) discard;
  outColor=vec4(encodeColor(uCol,1.).rgb*a,a*.3);
}`;
  // 道しるべの粒
  const VT = `
#include <frame>
in vec3 aPos;
uniform vec4 uTr[14]; uniform vec2 uK; // uK: 濃さ, 粒の数
out vec2 vQ; out float vA;
void main(){
  int i=int(aPos.z+.5); vec4 t=uTr[i]; float f=float(i);
  float wave=pow(max(0.,1.-abs(fract(uTime*.42)*(uK.y+5.)-2.-f)/2.6),1.5);
  vA=uK.x*(.5+1.1*wave)*smoothstep(0.,1.6,f+.35)*smoothstep(uK.y,uK.y-3.5,f)*step(f,uK.y-.5);
  vec3 R=vec3(uView[0][0],uView[1][0],uView[2][0]),U=vec3(uView[0][1],uView[1][1],uView[2][1]);
  vec3 p=t.xyz+vec3(0.,.42+.07*sin(uTime*2.1+f*1.3),0.); vQ=aPos.xy;
  gl_Position=uViewProj*vec4(p+(R*aPos.x+U*aPos.y)*(.27+.12*wave),1.);
}`;
  const FT = `
#include <frame>
#include <util>
#include <output>
uniform vec3 uCol; in vec2 vQ; in float vA;
void main(){ float r=length(vQ); float a=(exp(-r*r*34.)*1.2+exp(-r*r*6.)*.32)*smoothstep(1.,.7,r)*vA; if(a<.004) discard; outColor=vec4(encodeColor(uCol*1.5,1.).rgb*a,a*.25); }`;
  let prog = null;
  let pT = null;
  let dots = null;
  const tr = new Float32Array(14 * 4);
  let nT = 0; // 粒の数
  let kT = 0; // 粒の濃さ
  let fresh = 0; // 着いた時・目的が変わった時に、しばらく出す
  let still = 0;
  let ox = 0;
  let oy = 0;
  let mesh = null;
  const at = new Float32Array(4);
  const look = new Float32Array(4);
  const GOLD = [1.75, 1.18, 0.42];
  const FOE = [1.9, 0.72, 0.36];
  let k = 0; // 出ている度合い
  let px = 1e9;
  let pz = 1e9;
  let foe = false;
  let on = false;
  const trail = (dt, t, p) => {
    if (!p) return;
    still = Math.hypot(p.x - ox, p.y - oy) > 1.5 ? 0 : still + dt;
    ox = p.x;
    oy = p.y;
    if (G.game.mode === 'play') fresh -= dt;
    const far = t && Math.hypot(t.x - p.x, t.y - p.y) > 130;
    const want = far && G.game.mode === 'play' && !(p.hurtT > 0) && !(p.attackT > 0) && (fresh > 0 || still > 2.5);
    kT = Math.min(1, Math.max(0, kT + (want ? dt * 1.4 : -dt * 1.8)));
    if (kT <= 0 || !t) return;
    const w = G.Guide.trail();
    nT = Math.min(14, w.length >> 1);
    for (let i = 0; i < nT; i++) {
      const x = w[i * 2] / 20;
      const z = w[i * 2 + 1] / 20;
      tr[i * 4] = x;
      tr[i * 4 + 1] = X.world.standAt(x, z);
      tr[i * 4 + 2] = z;
    }
  };
  const layer = {
    name: 'waymark',
    order: 72,
    init() {
      mesh = null;
      dots = null;
      prog = X.program('waymark', VS, FS);
      pT = X.program('waytrail', VT, FT);
    },
    make() {
      const P = [];
      const quad = (z, y0) => {
        for (const [x, y] of [[-1, y0], [1, y0], [1, 1], [-1, y0], [1, 1], [-1, 1]]) P.push(x, y, z);
      };
      quad(0, 0);
      quad(1, -1);
      for (let i = 0; i < 7; i++) quad(2 + i, -1);
      mesh = X.mesh({ attributes: { aPos: { data: new Float32Array(P), size: 3 } } });
      P.length = 0;
      for (let i = 0; i < 14; i++) quad(i, -1);
      dots = X.mesh({ attributes: { aPos: { data: new Float32Array(P), size: 3 } } });
    },
    enter() {
      k = 0;
      px = 1e9;
      kT = 0;
      nT = 0;
      fresh = 9;
    },
    update(dt) {
      const p = G.player;
      const boss = G.world.bossActive;
      const film = (G.cutin && G.cutin.active) || (G.Ending && G.Ending.active) || G.game.mode === 'dialog'; // 主の登場と決着の場面、終章、会話(光の柱が顔にかかる)では消しておく
      const t = G.settings.showGuide !== false && p && !p.dead && !film && !(boss && !boss.dead) ? G.Guide.target() : null;
      on = false;
      const x = t ? t.x / 20 : px;
      const z = t ? t.y / 20 : pz;
      // 相手が変わったら、いちど消えてから次の場所に立つ
      const jump = t && Math.hypot(x - px, z - pz) > 3;
      if (!t || (jump && k > 0.02)) k = Math.max(0, k - dt * 2.5);
      else {
        if (jump) {
          foe = t.kind === 'enemy';
          fresh = Math.max(fresh, 7);
        }
        px = x;
        pz = z;
        k = Math.min(1, k + dt * 1.2);
      }
      trail(dt, t, p);
      if (k <= 0 || px > 1e8) return;
      const d = Math.hypot(px - p.x / 20, pz - p.y / 20);
      const W = X.world;
      at[0] = px;
      at[1] = W.standAt(px, pz);
      at[2] = pz;
      const near = Math.min(1, Math.max(0, (d - 4.5) / 5)); // 近いほど柱は薄い
      const day = 1 - 0.55 * (X.env.night || 0);
      at[3] = k * near * (0.55 + 0.45 * day);
      look[0] = 15 + d * 0.12;
      look[1] = 0.5 + d * 0.011;
      look[2] = k * Math.min(1, 0.25 + near) * day;
      look[3] = d;
      on = true;
    },
    transparent() {
      const dot = kT > 0.01 && nT > 1;
      if (!on && !dot) return;
      if (!mesh) layer.make();
      const gl = X.gl;
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      if (dot) {
        pT.use();
        pT.set('uTr', tr);
        pT.set('uK', kT, nT);
        pT.set('uCol', GOLD);
        dots.draw();
      }
      if (on) {
        prog.use();
        prog.set('uLook', look);
        prog.set('uCol', foe ? FOE : GOLD);
        prog.set('uAt', at);
        mesh.draw();
        // 木や家の向こうにある分は、うっすらと
        gl.depthFunc(gl.GREATER);
        const a3 = at[3];
        const l2 = look[2];
        at[3] = a3 * 0.42;
        look[2] = l2 * 0.2;
        prog.set('uAt', at);
        prog.set('uLook', look);
        mesh.draw();
        at[3] = a3;
        look[2] = l2;
        gl.depthFunc(gl.LEQUAL);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    },
  };
  layer.at = at;
  layer.look = look;
  layer.is = () => on;
  X.waymark = layer;
  X.layer(layer);
})();
