'use strict';
// 獣たちがまとう煙・火の粉・月の光・土けむり。全部を1回の描画にまとめ、数は上限で頭打ちにする。
//   G.gfx.beastFx.put(種類, x,y,z, vx,vy,vz, 大きさ, 広がり, 寿命, r,g,b, 濃さ)
//     種類 0=煙(自分の色のまま) 1=光の玉 2=火花(飛ぶ向きへ伸びる) 3=土けむり(まわりの明るさを受ける)
//          4=光の筋の1節(動かない。x,y,z が中点、vx,vy,vz が中点から端まで、大きさが幅の半分)
//   G.gfx.beastFx.lamp(持ち主の記録 s, r,g,b, 半径) … 体が放つ明かり。毎フレーム呼んでいる間だけ灯る
// 描画の土台が無い所(確認ページなど)では何もしない。
(function () {
  const G = (window.G = window.G || {});
  const X = (G.gfx = G.gfx || {});
  const MAX = 260;
  const F = 16; // x y z vx vy vz age life size grow r g b a kind seed
  const P = new Float32Array(MAX * F);
  let n = 0;
  let turn = 0;

  const put = (kind, x, y, z, vx, vy, vz, size, grow, life, r, g, b, a) => {
    let i;
    if (n < MAX) i = n++;
    else {
      // いっぱいなら古い順に上書き
      turn = (turn + 1) % MAX;
      i = turn;
    }
    const o = i * F;
    P[o] = x;
    P[o + 1] = y;
    P[o + 2] = z;
    P[o + 3] = vx;
    P[o + 4] = vy;
    P[o + 5] = vz;
    P[o + 6] = 0;
    P[o + 7] = life;
    P[o + 8] = size;
    P[o + 9] = grow;
    P[o + 10] = r;
    P[o + 11] = g;
    P[o + 12] = b;
    P[o + 13] = a;
    P[o + 14] = kind;
    P[o + 15] = Math.random();
  };

  // ---- 明かり ----
  const lamps = [];
  const lamp = (s, r, g, b, rad) => {
    const L = X.lamps;
    if (!L) return null;
    let l = s.lamp;
    if (!l) {
      l = lamps.find(q => q.free <= 0);
      if (!l) {
        l = { x: 0, y: 0, z: 0, rad: 3, r: 0, g: 0, b: 0, k: 0, free: 0, on: null };
        l.on = () => (l.free > 0 ? l.k : 0);
        lamps.push(l);
      }
      s.lamp = l;
    }
    l.r = r;
    l.g = g;
    l.b = b;
    l.rad = rad;
    l.free = 0.4;
    if (L.indexOf(l) < 0) L.push(l); // ゾーンの作り直しで空になるので入れ直す
    return l;
  };

  X.beastFx = { on: false, put, lamp, count: () => n };
  if (!X.layer) return;

  const VS = `
#include <frame>
#include <lighting>
in vec2 aPos; in vec4 iP; in vec4 iC; in vec4 iV; in vec4 iK; // iP 位置,大きさ  iC 色,濃さ  iV 速さ(伸び)  iK 種類,種,年齢
out vec2 vC; out vec4 vK; out vec3 vP; out vec3 vL; out vec3 vS;
void main(){
  vec3 R=vec3(uView[0].x,uView[1].x,uView[2].x), U=vec3(uView[0].y,uView[1].y,uView[2].y), p=iP.xyz; float s=iP.w;
  if(iK.x>3.5){ vec3 w=normalize(cross(iV.xyz,uCamPos-p)+vec3(0.,1e-5,0.)); p+=w*aPos.x*s+iV.xyz*aPos.y; }
  else if(iK.x>1.5&&iK.x<2.5){ float l=length(iV.xyz)+1e-4; vec3 d=iV.xyz/l, w=normalize(cross(d,uCamPos-p)+vec3(0.,1e-4,0.)); p+=w*aPos.x*s+d*aPos.y*(s+min(l*.022,.09)); }
  else { float a=iK.y*6.28+iK.z*(iK.y-.5)*1.6, c=cos(a), q=sin(a); vec2 e=vec2(aPos.x*c-aPos.y*q,aPos.x*q+aPos.y*c); p+=(R*e.x+U*e.y)*s; }
  vL=iK.x>2.5&&iK.x<3.5 ? (ambient(vec3(0.,1.,0.))*.62+uKeyCol.rgb*.42*cloudShadow(p.xz)) : vec3(1.);
  vC=aPos; vK=iC; vP=p; vS=iK.xyz; gl_Position=uViewProj*vec4(p,1.);
}`;
  const FS = `
#include <frame>
#include <lighting>
#include <output>
in vec2 vC; in vec4 vK; in vec3 vP; in vec3 vL; in vec3 vS; uniform highp sampler2D uSceneDepth; uniform float uDim;
float viewZ(float d){ return uProj[3][2]/(d*2.-1.+uProj[2][2]); }
void main(){
  float d=vS.x>3.5?vC.x*vC.x:dot(vC,vC); if(d>1.) discard; float e=1.-d;
  float soft=clamp((viewZ(textureLod(uSceneDepth,gl_FragCoord.xy*uRes.zw,0.).r)-viewZ(gl_FragCoord.z))/.18,0.,1.);
  vec3 fd; float fog=fogExt(vP,fd).g;
  if(vS.x<.5||(vS.x>2.5&&vS.x<3.5)){
    // 煙: ちぎれた雲の形
    vec4 t=textureLod(uNoise,vC*.17+vS.y*vec2(3.1,7.7)+vS.z*vec2(.05,.03),0.);
    float a=smoothstep(.05,.85,e*1.15+(t.r-.5)*1.5+(t.g-.5)*.5-.22)*vK.a*soft*fog;
    vec3 c=vK.rgb*vL*(.70+.6*t.r+.25*vC.y)*(vS.x<.5?uDim:1.);
    outColor=encodeColor(c*a,a); return;
  }
  float a=vS.x<1.5||vS.x>3.5 ? e*e*.55+pow(e,12.)*2. : pow(1.-vC.x*vC.x,2.)*(1.-abs(vC.y))*1.6;
  outColor=encodeColor(vK.rgb*a*vK.a*soft*fog*uDim,0.);
}`;
  const iP = new Float32Array(MAX * 4);
  const iC = new Float32Array(MAX * 4);
  const iV = new Float32Array(MAX * 4);
  const iK = new Float32Array(MAX * 4);
  let prog = null;
  let mesh = null;
  X.layer({
    name: 'beast-fx',
    order: 46,
    init() {
      prog = X.program('beastfx', VS, FS);
      mesh = X.mesh({
        attributes: { aPos: { data: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), size: 2 } },
        index: new Uint16Array([0, 1, 2, 0, 2, 3]),
        instances: {
          iP: { data: iP, size: 4, dynamic: true },
          iC: { data: iC, size: 4, dynamic: true },
          iV: { data: iV, size: 4, dynamic: true },
          iK: { data: iK, size: 4, dynamic: true },
        },
      });
      X.beastFx.on = true;
    },
    enter() {
      n = 0;
    },
    update(dt) {
      for (let i = 0; i < lamps.length; i++) lamps[i].free -= dt;
      for (let i = 0; i < n; ) {
        const o = i * F;
        P[o + 6] += dt;
        if (P[o + 6] >= P[o + 7]) {
          n--;
          if (i < n) P.copyWithin(o, n * F, n * F + F);
          continue;
        }
        const k = P[o + 14];
        P[o + 8] += P[o + 9] * dt;
        if (k === 4) {
          i++;
          continue;
        }
        const drag = Math.exp(-(k === 2 ? 1.6 : k === 1 ? 1.2 : 2.6) * dt);
        P[o + 3] *= drag;
        P[o + 4] = P[o + 4] * drag - (k === 2 ? 3.2 : k === 3 ? -0.15 : -0.35) * dt;
        P[o + 5] *= drag;
        P[o] += P[o + 3] * dt;
        P[o + 1] += P[o + 4] * dt;
        P[o + 2] += P[o + 5] * dt;
        i++;
      }
    },
    transparent() {
      if ((!n || !prog.linked) && !prog.cold) return;
      for (let i = 0; i < n; i++) {
        const o = i * F;
        const j = i * 4;
        const u = P[o + 6] / P[o + 7];
        const k = P[o + 14];
        // 出はじめは素早く濃く、あとはゆっくり薄れる
        const a = P[o + 13] * (k === 4 ? 1 : Math.min(1, u * (k === 0 || k === 3 ? 7 : 12))) * (1 - u) * (k === 2 ? 1.4 : 1.15);
        iP[j] = P[o];
        iP[j + 1] = P[o + 1];
        iP[j + 2] = P[o + 2];
        iP[j + 3] = Math.max(0.001, P[o + 8]);
        iC[j] = P[o + 10];
        iC[j + 1] = P[o + 11];
        iC[j + 2] = P[o + 12];
        iC[j + 3] = Math.min(1, a);
        iV[j] = P[o + 3];
        iV[j + 1] = P[o + 4];
        iV[j + 2] = P[o + 5];
        iK[j] = k;
        iK[j + 1] = P[o + 15];
        iK[j + 2] = P[o + 6];
      }
      const gl = X.gl;
      mesh.update('iP', iP, n * 4);
      mesh.update('iC', iC, n * 4);
      mesh.update('iV', iV, n * 4);
      mesh.update('iK', iK, n * 4);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      prog.use();
      // 暗い所では露出が上がるので、光る粒はそのぶん抑える
      const ex = X.env && X.env.exposure ? X.env.exposure : 1;
      prog.set('uDim', Math.min(1.15, Math.pow(1 / Math.max(ex, 0.3), 0.9)));
      mesh.draw(n || 1);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    },
  });
})();
