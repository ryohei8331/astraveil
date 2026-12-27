'use strict';
// ASTRAVEIL フル3D: 草の海。葉は1枚ずつの幾何形状。1区画ぶんの葉を1つの網にまとめ、区画を実体(インスタンス)として並べる。
// 色・密度・丈は、ゾーンを作るときに焼いた2枚の図(terrain.js の tintMap / grassMap)から頂点シェーダが読む。
// 遠いほど本数を減らして幅を太らせるので、切り替わりが見えない。
(() => {
  const X = G.gfx;
  const W = X.world;
  const N = X.noise;
  // size:区画m seg:節 n:葉の数 near..far:距離 keep:遠い端での残存率 w:幅 cut:これより遠い区画は節を減らす
  const LODS = [
    { size: 4, seg: 3, n: 1600, near: 2.5, far: 12.5, keep: 0.24, w: 1.36, cut: 3.2 },
    { size: 8, seg: 2, n: 1100, near: 12.5, far: 32, keep: 0.22, w: 3.7, cut: 14 },
    { size: 16, seg: 1, n: 860, near: 32, far: 72, keep: 0.05, w: 9, cut: 0 },
  ];
  const MAXP = 64;
  let dens = null;
  let prog = null;

  const VS = `
#include <frame>
#include <lighting>
#include <ground>
in vec4 iA; // 区画内xz, 向き, 乱数(葉ごと)
in vec4 iB; // 原点xz, 大きさ, 反転番号(区画ごと)
uniform vec4 uLod;   // 近, 遠, 遠での残存率, 幅
uniform float uTotal;
uniform sampler2D uTintMap, uGrassMap;
out vec3 vC; out vec2 vS;
uniform float uSeg; // 節の数。2以上の葉だけが足に踏まれて倒れる
void main(){
  int SEG=int(uSeg+.5), VPB=SEG*2+1, id=gl_VertexID/VPB, vi=gl_VertexID-id*VPB;
  vec2 q=iA.xy; int fl=int(iB.w); if((fl&1)==1) q.x=1.-q.x; if((fl&2)==2) q.y=1.-q.y; if((fl&4)==4) q=q.yx;
  vec2 xz=iB.xy+q*iB.z, uv=mapUV(xz);
  // 丈の低い草は、5〜7枚ずつの株に寄せる。均等にまくと、短い葉が1枚ずつ立って破片に見える
  float low=1.-smoothstep(.16,.34,textureLod(uGrassMap,uv,0.).g); vec2 ct=vec2(0.); float tuft=0.;
  if(low>.01){ vec2 cg=xz*2.5, ci=floor(cg); ct=(ci+.22+.56*hash22(ci+3.1))/2.5; vec2 off=xz-ct; tuft=low*(1.-smoothstep(9.,20.,distance(xz,uCamPos.xz))); xz=mix(xz,ct+off*.24,tuft); uv=mapUV(xz); }
  vec4 m=textureLod(uGrassMap,uv,0.); // r:密度 g:丈 b:枯れ a:大きな株むら
  float r1=iA.w, r2=fract(iA.w*61.7+iA.z*7.), r3=fract(iA.w*173.3+.31), r4=fract(iA.z*91.1+iA.w*3.);
  float d2=distance(xz,uCamPos.xz), dk=clamp((d2-uLod.x)/(uLod.y-uLod.x),0.,1.);
  float keep=mix(1.,uLod.z,sqrt(dk)), rank=float(id)/uTotal;
  float grow=smoothstep(keep,keep*.80,rank)*step(r2*.92+.05,m.r);
  if(grow<=.01){ gl_Position=vec4(0.,0.,-3.,1.); vC=vec3(0.); vS=vec2(0.); return; }
  vec4 tc=textureLod(uTintMap,uv,0.), hm=textureLod(uHeightMap,uv,0.); float cl=tc.a, cl2=m.a;
  float wk=uLod.w*pow(1./max(keep,.05),.72);
  bool tip=vi==SEG*2; float t=tip?1.:float(vi/2)/float(SEG), side=tip?0.:float(vi&1)*2.-1.;
  float h=(m.g*1.6*(.60+.60*r3)+.05)*mix(.50,1.,smoothstep(.10,.75,m.r))*grow;
  bool seed=r4<.045 && m.g>.24; if(seed) h*=1.40;
  float a=iA.z*6.2831853; a=mix(a,(cl+cl2)*9.,.42*(1.-tuft));
  if(tuft>0.){ float ch=hash12(floor(ct*2.5)+7.7); h*=mix(1.,.80+.75*ch,tuft)*mix(1.,1.-1.6*min(distance(xz,ct)*2.5*.62,.45),tuft); grow*=mix(1.,step(.12,ch),tuft); h*=step(.01,grow); a=mix(a,atan(xz.y-ct.y,xz.x-ct.x)+(r2-.5)*1.4,tuft); }
  vec2 dir=vec2(cos(a),sin(a)), pr=vec2(-dir.y,dir.x);
  float g=gust(xz), ph=r1*40.+xz.x*.7;
  vec2 B=dir*(.18+.62*r2*r2) + uWind.xy*uWind.z*(.05+.52*g) + (uWind.xy+pr*.5)*sin(uTime*(3.4+1.8*r3)+ph)*(.05+.13*g)*uWind.z;
  float py=cutY(xz,hm.r);
  if(SEG>1) for(int i=0;i<8;i++){ vec4 p=uPush[i]; if(p.w<=0.) continue; vec2 v=xz-p.xz; float l=length(v); float st=smoothstep(.85,1.2,p.w), k=(1.-smoothstep(p.w*mix(.25,.50,st),p.w*(1.+.12*st*(r3-.5)),l))*step(abs(p.y-py),1.2); B+=v/(l+.05)*k*2.3; h*=1.-mix(.42,.78,st)*k; }
  if(uFoe.w>0.) h*=smoothstep(.6,2.8,d2); // 主の場面の低いカメラの鼻先を、葉がふさがない
  float ml=length(B), s=ml/sqrt(1.+ml*ml); vec2 bd=B/(ml+1e-4);
  float hz=h*s*t*t, vt=h*t*(1.-.46*s*s*t);
  // 横向きの葉も細く消えないようカメラへ少し回す
  vec2 vv=(uCamPos.xz-xz)/max(d2,.01); vec2 pv=vec2(-vv.y,vv.x); pv*=sign(dot(pv,pr)+1e-4); pr=normalize(mix(pr,pv,.42+.45*smoothstep(4.,24.,d2)));
  float wd=min(.0092*(.70+.6*r1)*wk*mix(1.,.66,tuft),h*mix(.30,.13,tuft));
  float prof=seed?(t<.60?.40:.95*(1.-smoothstep(.80,1.,t)*.7)):mix(.72,1.,smoothstep(0.,.28,t))*(1.-t*t*.92);
  wd*=prof;
  vec3 P=vec3(xz.x,py-.02,xz.y)+vec3(bd.x*hz,vt,bd.y*hz)+vec3(pr.x,0.,pr.y)*side*wd;
  // 法線: 丸めた葉の面 → 遠いほど地面の法線へ
  vec3 T=normalize(vec3(bd.x*2.*s*t,1.-.92*s*s*t,bd.y*2.*s*t)); vec3 pp=vec3(pr.x,0.,pr.y); vec3 n=normalize(cross(pp,T)); vec3 V=normalize(uCamPos-P); if(dot(n,V)<0.) n=-n;
  vec3 Ng=normalize(vec3(hm.g,1.,hm.b)); float up=mix(.58,.90,smoothstep(3.,30.,d2)); n=normalize(mix(normalize(n+pp*side*.45),Ng,up)+vec3(bd.x,0.,bd.y)*s*.22);
  // 色: 根は深く、先は明るく。株ごとの色むらと枯れ葉
  vec3 c=tc.rgb*tc.rgb*1.6;
  c*=(.74+.40*r3)*mix(.84,1.12,cl); c=mix(c,c*vec3(.72,1.02,1.10),smoothstep(.55,.85,cl2)*.55);
  vec3 straw=uGrassC.rgb*1.06; float st=step(fract(r1*331.),.05+.30*m.b); c=mix(c,straw,st*.70);
  float far=smoothstep(8.,42.,d2);
  vec3 root=c*vec3(.30,.38,.31), tipc=c*vec3(1.20,1.16,.96); if(seed&&t>.6) tipc=mix(tipc,straw*vec3(1.12,1.,.86),.8);
  if(uAmbMid.w>.01) tipc=mix(tipc,vec3(.62,.69,.80),uAmbMid.w*(.35+.45*r2));
  vec3 al=mix(root,tipc,mix(pow(t,.85),.55+.35*t,far*.75));
  float sh=shadowAt(vec3(xz.x,py+vt*.8+.06,xz.y),vec3(0.,1.,0.))*cloudShadow(xz);
  float ao=hm.a*mix(mix(.34,1.,smoothstep(0.,.75,t)),.82+.18*t,far*.7), trans=.95*t*(1.-.35*far);
  // 草に要る光だけを計算する(shadeWith の反射を省いた形)
  vec3 L=uKeyDir.xyz; float nl=dot(n,L), lit=mix(smoothstep(-.12,.62,nl),sat(nl),.45), edge=lit*(1.-lit)*4., pen=sh*(1.-sh)*4.;
  vec3 key=uKeyCol.rgb*lit*sh*mix(vec3(1.),vec3(1.28,.90,.66),(edge*.5+pen*.4)*uKeyDir.w);
  vec3 col=al*(key*mix(1.,ao,.35)+ambient(n)*mix(vec3(ao),vec3(1.),sat3(al*(1.-ao)*1.7)));
  col+=al*vec3(1.06,1.13,.64)*uKeyCol.rgb*sh*trans*(pow(sat(dot(V,-L)),3.)*.9+.28*sat(.35-nl));
  if(uLampP[0].w>0.) col+=al*lampLight(P,n,.25)*ao;
  col+=al*lampBaked(P,n,.6)*ao;
  // 風が渡るときの銀色の照り
  vec3 Hh=normalize(L+V); float gl=pow(sat(dot(normalize(n+vec3(bd.x,0.,bd.y)*.35),Hh)),14.);
  col+=uKeyCol.rgb*sh*gl*t*(.05+.16*g)*vec3(.95,1.,.75)*(.4+.6*c/max(luma(c),.02)*.12);
  col*=1.+.22*(g-.3)*t;
  vC=applyFog(col,P); vS=vec2(side,t);
  gl_Position=uViewProj*vec4(P,1.);
}`;
  const FS = `
#include <frame>
#include <util>
#include <output>
in vec3 vC; in vec2 vS;
void main(){ float r=1.-.20*smoothstep(.55,.0,abs(vS.x))*(1.-vS.y); outColor=encodeColor(vC*r,1.); }`;

  // ---- 視界の区画だけを集める散布インスタンス(花・小石・茂みなど共用) ----
  // items: Float32Array(1個 stride 個の数値。先頭2つがワールドx,z)。cell(m)ごとに並べ替えて持つ
  X.scatter = (items, stride, cell, max) => {
    const n = items.length / stride,
      map = new Map();
    for (let i = 0; i < n; i++) {
      const k = Math.floor(items[i * stride] / cell) + ',' + Math.floor(items[i * stride + 1] / cell);
      let a = map.get(k);
      if (!a) map.set(k, (a = []));
      a.push(i);
    }
    const data = new Float32Array(items.length),
      cs = [];
    let o = 0;
    for (const a of map.values()) {
      const s = o;
      let x = 0,
        z = 0;
      for (const i of a) {
        data.set(items.subarray(i * stride, (i + 1) * stride), o * stride);
        x += items[i * stride];
        z += items[i * stride + 1];
        o++;
      }
      x /= a.length;
      z /= a.length;
      let r = 0;
      for (const i of a) r = Math.max(r, Math.hypot(items[i * stride] - x, items[i * stride + 1] - z));
      cs.push({ s, n: a.length, x, z, y: W.anyHeight(x, z), r: r + 1.5 });
    }
    const cap = Math.min(n, max || n),
      out = new Float32Array(Math.max(1, cap) * stride);
    return {
      out,
      stride,
      count: n,
      cap: Math.max(1, cap),
      gather(pass, dMax, pad = 0, dMin = 0, exact = false) {
        // exact: 区画の中心だけで距離を決める(LODの重複を防ぐ) // 近い区画から詰める必要はない。上限で打ち切る
        let k = 0;
        const cam = pass.cam;
        for (const c of cs) {
          const d = Math.hypot(c.x - cam[0], c.z - cam[2]);
          if (exact ? d > dMax || d <= dMin : d - c.r > dMax || d + c.r < dMin) continue;
          if (!pass.visible(c.x, c.y + pad * 0.5, c.z, c.r + pad)) continue;
          const m = Math.min(c.n, cap - k);
          if (m <= 0) break;
          out.set(data.subarray(c.s * stride, (c.s + m) * stride), k * stride);
          k += m;
        }
        return k;
      },
    };
  };

  const layer = {
    name: 'grass',
    order: 30,
    init() {
      prog = X.program('grass', VS, FS);
      for (const L of LODS) {
        const r = N.rng(77 + L.size);
        // 格子ジッターで偏りのない散らし方をし、順位(先頭ほど遠くまで残る)は混ぜる
        const g = Math.ceil(Math.sqrt(L.n));
        const pts = [];
        for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) pts.push([(i + r()) / g, (j + r()) / g]);
        for (let i = pts.length - 1; i > 0; i--) {
          const j = Math.floor(r() * (i + 1));
          const t = pts[i];
          pts[i] = pts[j];
          pts[j] = t;
        }
        const rnd = pts.slice(0, L.n).map(p => [p[0] * 65535, p[1] * 65535, r() * 65535, r() * 65535]);
        // 葉を並べた網。先頭から k 枚ぶんの index だけ描けば順位の低い葉を省ける
        const blade = seg => {
          const vpb = seg * 2 + 1;
          const tri = seg * 2 - 1;
          const a = new Uint16Array(L.n * vpb * 4);
          const ix = new Uint16Array(L.n * tri * 3);
          let o = 0;
          for (let b = 0; b < L.n; b++) {
            const v = b * vpb;
            for (let k = 0; k < vpb; k++) a.set(rnd[b], (v + k) * 4);
            for (let s = 0; s < seg - 1; s++) {
              const e = v + s * 2;
              ix.set([e, e + 1, e + 2, e + 2, e + 1, e + 3], o);
              o += 6;
            }
            const e = v + (seg - 1) * 2;
            ix.set([e, e + 1, e + 2], o);
            o += 3;
          }
          const inst = new Float32Array(MAXP * 4);
          const mesh = X.mesh({
            attributes: { iA: { data: a, size: 4, norm: true } },
            index: ix,
            instances: { iB: { data: inst, size: 4, dynamic: true } },
            instanceCount: 0,
          });
          return {
            L,
            mesh,
            inst,
            tri,
            n: 0,
            keep: 0,
            seg,
          };
        };
        // 足で踏む範囲 / 近い区画 / 遠い区画。それぞれ1回の描画にまとめる
        L.sets = (L.seg === 3 ? [3, 2] : L.seg === 2 ? [2, 1] : [1, 1]).map(blade);
      }
    },
    build() {
      // 4m格子で草の有無を集計(空の区画は描かない)
      const w = Math.ceil(((W.nx - 1) * W.R) / 4);
      const h = Math.ceil(((W.nz - 1) * W.R) / 4);
      dens = { w, h, d: new Uint8Array(w * h), y: new Float32Array(w * h) };
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          let m = 0;
          let y = 0;
          let c = 0;
          for (let b = 0; b <= 10; b++) {
            for (let a = 0; a <= 10; a++) {
              const u = i * 10 + a;
              const v = j * 10 + b;
              if (u >= W.nx || v >= W.nz) continue;
              const o = v * W.nx + u;
              m = Math.max(m, W.M1[o * 4 + 2]);
              y += W.H[o];
              c++;
            }
          }
          dens.d[j * w + i] = m > 14 ? 1 : 0;
          dens.y[j * w + i] = c ? y / c : 0;
        }
      }
    },
    draw(pass) {
      const gl = X.gl;
      const cam = pass.cam;
      // 街は家と人で、森は樹で混むので、葉の数を減らして幅で補う
      // 画が持ち分を超えている間(trim)も、同じやり方で少し引く
      const q = pass.q.grass * (W.zone && W.zone.town ? 0.58 : W.zone && W.zone.biome === 'forest' ? 0.8 : 1) * (0.6 + 0.4 * pass.q.trim);
      if (q <= 0 || W.bio.dens <= 0) return;
      const { w, h, d, y } = dens;
      for (const L of LODS) {
        for (const s of L.sets) {
          s.n = 0;
          s.keep = 0;
        }
      }
      const reach = Math.min(1, pass.q.grassFar);
      const fine = X.camera.aspect > 1 ? 0.55 : 1; // 横長では1m が半分ほどの点で写るので、曲がる葉もその分だけ近くまで
      const emit = (li, i, j) => {
        // i,j は4m格子
        const L = LODS[li];
        const x = W.ox + i * 4;
        const z = W.oz + j * 4;
        const c = L.size / 2;
        // 区画でいちばん近い点の残存率まで本数を絞る
        const dx = Math.max(Math.abs(cam[0] - x - c) - c, 0);
        const dz = Math.max(Math.abs(cam[2] - z - c) - c, 0);
        const dn = Math.hypot(dx, dz);
        const k = Math.min(1, Math.max(0, (dn - L.near) / (L.far - L.near)));
        const s = L.sets[li === 2 ? (dn > 46 ? 1 : 0) : dn > L.cut * fine ? 1 : 0];
        if (s.n >= MAXP) return;
        s.keep = Math.max(s.keep, 1 + (L.keep - 1) * Math.sqrt(k));
        s.inst.set([x, z, L.size, (i * 7 + j * 13) & 7], s.n * 4);
        s.n++;
      };
      const any = (i, j, k) => {
        for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) if (i + a < w && j + b < h && d[(j + b) * w + i + a]) return true;
        return false;
      };
      const yAt = (i, j) => y[Math.min(j, h - 1) * w + Math.min(i, w - 1)];
      for (let j = 0; j < h; j += 4) {
        for (let i = 0; i < w; i += 4) {
          const cx = W.ox + i * 4 + 8;
          const cz = W.oz + j * 4 + 8;
          const D = Math.hypot(cx - cam[0], cz - cam[2]);
          if (D > 80 * reach || !pass.visible(cx, yAt(i + 2, j + 2) + 0.3, cz, 12.5)) continue;
          if (D > 36) {
            if (any(i, j, 4)) emit(2, i, j);
            continue;
          }
          for (let b = 0; b < 4; b += 2) {
            for (let a = 0; a < 4; a += 2) {
              const x8 = i + a;
              const z8 = j + b;
              if (x8 >= w || z8 >= h) continue;
              const ex = W.ox + x8 * 4 + 4;
              const ez = W.oz + z8 * 4 + 4;
              if (Math.hypot(ex - cam[0], ez - cam[2]) > 13) {
                if (any(x8, z8, 2) && pass.visible(ex, yAt(x8 + 1, z8 + 1) + 0.3, ez, 6.4)) emit(1, x8, z8);
                continue;
              }
              for (let f = 0; f < 2; f++) {
                for (let e = 0; e < 2; e++) {
                  const x4 = x8 + e;
                  const z4 = z8 + f;
                  if (x4 >= w || z4 >= h || !d[z4 * w + x4]) continue;
                  if (pass.visible(W.ox + x4 * 4 + 2, yAt(x4, z4) + 0.3, W.oz + z4 * 4 + 2, 3.1)) emit(0, x4, z4);
                }
              }
            }
          }
        }
      }
      gl.disable(gl.CULL_FACE);
      const wide = q < 1 ? Math.pow(1 / q, 0.6) : 1;
      prog.use();
      prog.tex('uTintMap', X.shared.tintMap);
      prog.tex('uGrassMap', X.shared.grassMap);
      for (const L of LODS) {
        for (const s of L.sets) {
          if (!s.n) continue;
          prog.set('uSeg', s.seg);
          prog.set('uLod', L.near, L.far, L.keep, L.w * wide);
          prog.set('uTotal', L.n * q);
          s.mesh.update('iB', s.inst, s.n * 4);
          s.mesh.draw(s.n, 0, Math.max(1, Math.min(L.n, Math.floor(L.n * q * s.keep))) * s.tri * 3);
        }
      }
    },
  };
  X.grass = layer;
  X.layer(layer);
})();
