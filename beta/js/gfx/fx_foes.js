'use strict';
// 人型の敵の刃が残す光の帯。刃の根もとと切っ先の軌跡を帯にして、全員ぶんを1回で描く。
//   G.gfx.foeFx.slash(s, I, r,g,b) … 振っている間、毎コマ呼ぶ(s=持ち主の記録。帯はそこに覚える)
// 土けむり・火の粉・明かりは獣担当の fx_beasts.js(G.gfx.beastFx)を借りる。無ければ出ないだけで、動きには影響しない。
(function () {
  const G = (window.G = window.G || {});
  const X = (G.gfx = G.gfx || {});
  const N = 18; // 1本の帯の節の数
  const LIFE = 0.13; // 節が消えるまでの秒
  const bands = []; // {P: 節(根もと xyz, 先 xyz, 年齢), n, r,g,b, idle}
  const SUB = 4; // 速い振りは1コマで大きく回るので、節の間を曲線でつなぐ
  const MAXI = 400;
  const iA = new Float32Array(MAXI * 4);
  const iB = new Float32Array(MAXI * 4);
  const iC = new Float32Array(MAXI * 4);
  const iD = new Float32Array(MAXI * 4);
  const iE = new Float32Array(MAXI * 4);

  const take = () => {
    for (const b of bands) if (b.idle > LIFE * 2) return b;
    if (bands.length >= 8) return bands[0];
    const b = { P: new Float32Array(N * 7), n: 0, r: 1, g: 1, b: 1, idle: 9, a: { p: new Float32Array(3), q: new Float32Array(4), s: 1 }, t: { p: new Float32Array(3), q: new Float32Array(4), s: 1 } };
    bands.push(b);
    return b;
  };
  const slash = (s, I, r, g, b) => {
    let k = s.band;
    if (!k || k.owner !== I) {
      k = s.band = take();
      k.owner = I;
      k.n = 0;
    }
    if (k.idle > 0.06) k.n = 0; // 間があいたら新しい帯
    I.socket('base', k.a);
    I.socket('tip', k.t);
    k.P.copyWithin(7, 0, (N - 1) * 7);
    k.P[0] = k.a.p[0];
    k.P[1] = k.a.p[1];
    k.P[2] = k.a.p[2];
    k.P[3] = k.t.p[0];
    k.P[4] = k.t.p[1];
    k.P[5] = k.t.p[2];
    k.P[6] = 0;
    k.n = Math.min(N, k.n + 1);
    k.r = r;
    k.g = g;
    k.b = b;
    k.idle = 0;
  };
  // 節 i と i+1 の間 u の位置(Catmull-Rom)。p=根もと, q=先, p[3]=新しさ
  const at = (b, i, u, p, q, j) => {
    const P = b.P;
    const o1 = i * 7;
    const o2 = o1 + 7;
    const o0 = i > 0 ? o1 - 7 : o1;
    const o3 = i + 2 < b.n ? o2 + 7 : o2;
    const u2 = u * u;
    const u3 = u2 * u;
    const w0 = (-u3 + 2 * u2 - u) / 2;
    const w1 = (3 * u3 - 5 * u2 + 2) / 2;
    const w2 = (-3 * u3 + 4 * u2 + u) / 2;
    const w3 = (u3 - u2) / 2;
    for (let c = 0; c < 3; c++) {
      p[j + c] = P[o0 + c] * w0 + P[o1 + c] * w1 + P[o2 + c] * w2 + P[o3 + c] * w3;
      q[j + c] = P[o0 + 3 + c] * w0 + P[o1 + 3 + c] * w1 + P[o2 + 3 + c] * w2 + P[o3 + 3 + c] * w3;
    }
    p[j + 3] = Math.max(0, 1 - (P[o1 + 6] * (1 - u) + P[o2 + 6] * u) / LIFE);
  };
  X.foeFx = { slash, bands };
  if (!X.layer) return;

  const VS = `
#include <frame>
in vec2 aPos; in vec4 iA; in vec4 iB; in vec4 iC; in vec4 iD; in vec4 iE; // 根もと+新しさ, 先, 次の根もと+新しさ, 次の先, 色
out vec3 vK; out vec3 vC; out vec3 vP;
void main(){
  vec3 a=mix(iA.xyz,iC.xyz,aPos.x), b=mix(iB.xyz,iD.xyz,aPos.x);
  float f=mix(iA.w,iC.w,aPos.x);
  vec3 p=mix(a,b,aPos.y); vK=vec3(aPos.y,f,0.); vC=iE.rgb; vP=p;
  gl_Position=uViewProj*vec4(p,1.);
}`;
  const FS = `
#include <frame>
#include <lighting>
#include <output>
in vec3 vK; in vec3 vC; in vec3 vP;
void main(){
  float u=vK.x;
  float body=smoothstep(.40,.92,u)*(1.-smoothstep(.97,1.,u))*(.72+.28*sin(u*71.)*sin(u*31.+1.7)); // 刃が切り裂いた空気の筋
  float line=smoothstep(.88,.95,u)*(1.-smoothstep(.96,1.,u)); // 切っ先の細い光
  float a=vK.y*sqrt(vK.y); vec3 d; float fog=fogExt(vP,d).g;
  outColor=encodeColor(vC*(body*.16+line*.75)*a*fog, body*a*.05);
}`;
  let prog = null;
  let mesh = null;
  X.layer({
    name: 'foe-fx',
    order: 47,
    init() {
      prog = X.program('foefx', VS, FS);
      mesh = X.mesh({
        attributes: { aPos: { data: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), size: 2 } },
        index: new Uint16Array([0, 1, 2, 0, 2, 3]),
        instances: {
          iA: { data: iA, size: 4, dynamic: true },
          iB: { data: iB, size: 4, dynamic: true },
          iC: { data: iC, size: 4, dynamic: true },
          iD: { data: iD, size: 4, dynamic: true },
          iE: { data: iE, size: 4, dynamic: true },
        },
      });
    },
    enter() {
      for (const b of bands) {
        b.n = 0;
        b.owner = null;
      }
    },
    update(dt) {
      for (const b of bands) {
        b.idle += dt;
        for (let i = 0; i < b.n; i++) b.P[i * 7 + 6] += dt;
        while (b.n > 0 && b.P[(b.n - 1) * 7 + 6] > LIFE) b.n--;
      }
    },
    transparent() {
      let n = 0;
      for (const b of bands) {
        for (let i = 0; i + 1 < b.n; i++) {
          for (let k = 0; k < SUB && n < MAXI; k++) {
            at(b, i, k / SUB, iA, iB, n * 4);
            at(b, i, (k + 1) / SUB, iC, iD, n * 4);
            iE[n * 4] = b.r;
            iE[n * 4 + 1] = b.g;
            iE[n * 4 + 2] = b.b;
            n++;
          }
        }
      }
      if ((!n || !prog.linked) && !prog.cold) return;
      const gl = X.gl;
      mesh.update('iA', iA, n * 4);
      mesh.update('iB', iB, n * 4);
      mesh.update('iC', iC, n * 4);
      mesh.update('iD', iD, n * 4);
      mesh.update('iE', iE, n * 4);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      prog.use();
      mesh.draw(n || 1);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    },
  });
})();
