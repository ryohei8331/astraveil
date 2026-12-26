'use strict';
// ASTRAVEIL フル3D: メニューの舞台。同じ描画の窓の中で、次の3つを受け持つ。
//  1) 世界を裏に残す: 開いた瞬間のコマを1枚だけぼかして取っておき、暗くして敷く。開いている間は世界を描かない(電池が長持ちする)
//  2) 体を立たせる:   show('hero', {x, y, w, h, kind, e}) を毎コマ呼ぶと、その四角の中に生きた3Dの体が立つ。turn() で回る
//  3) 品物の絵:       picture('item', id) が、3Dの形を写した小さな絵(canvas)を返す。初回は null で、数コマあとに届く
// メニュー(js/game/menus.js)は2Dの紙の上に枠と文字だけを描き、体の立つ所は塗らずに空けておく。
(() => {
  const X = G.gfx;
  const { m4 } = X;
  const PI = Math.PI;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const COVER = new Set(['menu', 'shop', 'board']); // 世界をぼかして敷く画面

  // ======== シェーダ ========
  // 画面の仕上げ(post.js)と同じ階調の曲線
  const CURVE = `
#include <util>
#include <output>
vec3 curve(vec3 x){ const float P=1.,a=1.,m=.24,l=.42,c=1.18; float l0=((P-m)*l)/a,S0=m+l0,S1=m+a*l0,C2=(a*P)/(P-S1);
  vec3 w0=1.-smoothstep(0.,m,x), w2=step(m+l0,x), w1=1.-w0-w2; vec3 T=m*pow(x/m,vec3(c)), S=P-(P-S1)*exp(-(C2*(x-S0)/P)), L=m+a*(x-m); return T*w0+L*w1+S*w2; }
vec3 grade(vec3 c, float ex, float sat_){ c*=ex; float L=max(luma(c),1e-4); vec3 a=curve(c), b=c*(curve(vec3(L)).x/L); c=mix(a,min(b,vec3(1.)),.38); L=luma(c); c=mix(vec3(L),c,sat_); return pow(max(c,0.),vec3(1./2.2)); }
`;
  const FS_COLD = `${CURVE}
in vec2 vUV; uniform sampler2D uT; uniform vec4 uP; // xy テクセル z 露出
void main(){ vec3 c=vec3(0.); for(int y=0;y<2;y++)for(int x=0;x<2;x++) c+=min(decodeColor(textureLod(uT,vUV+(vec2(x,y)*2.-1.)*uP.xy,0.).rgb),vec3(3.)); outColor=vec4(grade(c*.25,uP.z,1.05),1.); }`;
  const FS_SOFT = `
in vec2 vUV; uniform sampler2D uT; uniform vec4 uP;
void main(){ vec3 c=textureLod(uT,vUV,0.).rgb*.2270; vec2 a=uP.xy*1.3846, b=uP.xy*3.2308;
  c+=(textureLod(uT,vUV+a,0.).rgb+textureLod(uT,vUV-a,0.).rgb)*.3162+(textureLod(uT,vUV+b,0.).rgb+textureLod(uT,vUV-b,0.).rgb)*.0703; outColor=vec4(c,1.); }`;
  // 裏の世界: 紺に寄せて沈め、四隅を落とす
  const FS_BACK = `
#include <util>
in vec2 vUV; uniform sampler2D uT; uniform vec4 uP; // x 濃さ y 暗さ
void main(){ vec3 c=textureLod(uT,vUV,0.).rgb; float L=luma(c); c=mix(c,vec3(L)*vec3(.78,.94,1.22),.38)*uP.y; vec2 q=vUV-vec2(.5,.56); c*=1.-dot(q,q)*.9; c+=vec3(.012,.020,.042);
  c+=(hash12(gl_FragCoord.xy)-.5)/255.; outColor=vec4(c*uP.x,uP.x); }`;
  // 体の絵を画面へ。アルファは掛けてある
  const FS_PUT = `${CURVE}
in vec2 vUV; uniform sampler2D uT; uniform vec4 uP; // x 濃さ y 露出 z 彩度
void main(){ vec4 t=textureLod(uT,vUV,0.); if(t.a<.002){ outColor=vec4(0.); return; } vec3 c=grade(decodeColor(t.rgb/t.a),uP.y,uP.z); outColor=vec4(c,1.)*t.a*uP.x; }`;
  // 体のある標本のアルファを1にそろえる
  const FS_FULL = `
void main(){ outColor=vec4(1.); }`;
  // 足もと: 影と、床に彫った光の輪
  const VS_FLOOR = `
#include <frame>
uniform vec4 uR; out vec3 vP; out vec2 vQ;
void main(){ vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vQ=q; vP=vec3(q.x*uR.x,uR.y,q.y*uR.x); gl_Position=uViewProj*vec4(vP,1.); }`;
  const FS_FLOOR = `
#include <frame>
#include <lighting>
#include <output>
in vec3 vP; in vec2 vQ; uniform vec4 uR; // x 半径 z 輪の濃さ w 体の太さ
void main(){
  float r=length(vQ); if(r>1.) discard; float edge=smoothstep(1.,.62,r);
  float sh=1.-shadowAt(vP,vec3(0.,1.,0.)); float near=exp(-pow(length(vP.xz)/max(uR.w,.1),2.)*1.4);
  float a=max(sh*.62,near*.58)*edge;
  float w=fwidth(r)*1.2; float ang=atan(vQ.y,vQ.x);
  float ring=smoothstep(w+.004,0.,abs(r-.70))+.55*smoothstep(w+.002,0.,abs(r-.74));
  float tick=smoothstep(w+.010,0.,abs(r-.79)-.018)*smoothstep(.93,.97,cos(ang*24.+uTime*.12*24.*0.05));
  float star=smoothstep(.0,.9,pow(abs(cos(ang*2.)),24.))*smoothstep(.70,.40,r)*smoothstep(.05,.30,r)*.35;
  float lit=(ring+tick*.8+star)*uR.z*(1.-a*.8); vec3 c=vec3(.95,.74,.36)*lit*.55+vec3(.10,.22,.26)*smoothstep(.95,.0,r)*.16*uR.z;
  outColor=vec4(encodeColor(c,1.).rgb*step(1e-5,c.r),clamp(a+lit*.32,0.,1.)); }`;

  // ======== 状態 ========
  const st = {
    k: 0, // 裏の世界の濃さ 0..1
    t: 0,
    sig: '',
    dirty: true,
    gen: -1,
    cold: null, // [1/4, 1/8, 1/8]
    ms: null, // 体を描く先(MSAA)
    flat: null, // その解決先
    pms: null, // 絵を写す先
    pflat: null,
    p8: null,
    idle: 0, // 絵の仕事が無い時間
    frame: 0,
  };
  const PIC = 288; // 写す大きさ
  const OUT = 132; // 配る絵の大きさ
  const views = new Map(); // id → 今コマの注文
  const bodies = new Map(); // key → 体
  const pics = new Map(); // 'item:bread' → { cv, state }
  const queue = [];

  const drop = k => {
    if (st[k]) for (const t of [].concat(st[k])) if (t.gen === X.gen) t.dispose();
    st[k] = null;
  };
  // 描画の窓が作り直されたら、GPUの控えを捨てる
  const fresh = () => {
    if (st.gen === X.gen) return;
    st.gen = X.gen;
    st.sick = false;
    st.cold = st.ms = st.flat = st.pms = st.pflat = st.p8 = null;
    for (const q of queue) q.job = null;
    st.dirty = true;
    st.act = st.rest = 0;
  };
  const fmt = () => (X.caps.half ? 'rgba16f' : 'rgba8');
  const pair = (a, b, w, h) => {
    // 今の大きさに合う描画先を用意する(大きくなる時だけ作り直す)
    if (st[a] && st[a].w === w && st[a].h === h) return true;
    drop(a);
    drop(b);
    // 標本の数を世界とそろえる(違うと、同じシェーダでも GPU がもう一度仕上げ直して 1〜2 秒止まる)
    const n = Math.min(X.quality.msaa > 1 ? X.quality.msaa : 4, X.caps.samples);
    st[a] = X.target(w, h, n > 1 ? { format: fmt(), samples: n } : { format: fmt(), depth: true });
    st[b] = n > 1 ? X.target(w, h, { format: fmt() }) : null;
    return st[a].ok;
  };

  // ======== 舞台の光 ========
  const save = new Float32Array(X.frame.data.length);
  const V = m4.create();
  const Pm = m4.create();
  const VP = m4.create();
  const INV = m4.create();
  const SV = m4.create();
  const SP = m4.create();
  const SVP = m4.create();
  const KEY = (() => {
    const v = [-0.52, 0.74, 0.62];
    const l = Math.hypot(...v);
    return v.map(a => a / l);
  })();
  const lights = night => {
    const F = X.frame;
    const S = F.set4;
    const k = night ? 0.9 : 1;
    S('uKeyDir', KEY[0], KEY[1], KEY[2], 0.55);
    S('uKeyCol', 2.5 * k, 2.26 * k, 1.92 * k, 0.86);
    S('uAmbUp', 0.62, 0.72, 0.88, 0);
    S('uAmbMid', 0.4, 0.45, 0.55, 0);
    S('uAmbDn', 0.24, 0.21, 0.19, 0.08);
    S('uZenith', 0.34, 0.5, 0.82, 0);
    S('uSkyMid', 0.62, 0.78, 1.0, 1.6);
    S('uHorizon', 1.05, 0.98, 0.86, 5);
    S('uGlow', 0.9, 0.7, 0.42, 0.1);
    S('uSunDir', KEY[0], KEY[1], KEY[2], 1);
    S('uFog', 0, 0, 0, 0);
    S('uFogTint', 0, 0, 0, 0);
    S('uWind', 1, 0, 0, st.t * 0.4);
    S('uMisc', 0, 0, 1, 0);
    S('uHero', 0, -100, 0, 0);
    S('uFoe', 0, -100, 0, 0);
    S('uCut', 0, 0, 0, 0);
    for (let i = 0; i < 4; i++) {
      S('uLampP', 0, 0, 0, 0, i);
      S('uLampC', 0, 0, 0, 0, i);
    }
  };
  // 後ろの両側から縁を起こす灯り。size は体の大きさ(m)
  const rims = (size, y) => {
    const S = X.frame.set4;
    const q = size * size;
    S('uLampP', -size * 1.1, y + size * 0.9, -size * 1.0, size * 4, 0);
    S('uLampC', 1.0 * (1 + q * 0.5), 2.6 * (1 + q * 0.5), 2.7 * (1 + q * 0.5), 0, 0);
    S('uLampP', size * 1.2, y + size * 0.5, -size * 0.9, size * 4, 1);
    S('uLampC', 2.9 * (1 + q * 0.5), 2.0 * (1 + q * 0.5), 1.0 * (1 + q * 0.5), 0, 1);
  };
  // カメラ。c: 注視点, r: 収めたい半幅・半高, tilt: 見下ろす角
  const lens = (c, hw, hh, dep, aspect, tilt, tw, th) => {
    const F = X.frame;
    const f = Math.tan(0.19);
    const d = Math.max(hh / f, hw / (f * aspect)) + dep;
    const eye = [c[0], c[1] + Math.sin(tilt) * d, c[2] + Math.cos(tilt) * d];
    m4.lookAt(V, eye, c, [0, 1, 0]);
    m4.perspective(Pm, 0.38, aspect, Math.max(0.05, d - dep * 3 - hh * 3), d + dep * 3 + hh * 3);
    m4.mul(VP, Pm, V);
    F.data[F.off.uCam] = eye[0];
    F.data[F.off.uCam + 1] = eye[1];
    F.data[F.off.uCam + 2] = eye[2];
    F.data[F.off.uCam + 3] = st.t;
    F.set4('uRes', tw, th, 1 / tw, 1 / th);
  };
  const sendCam = () => {
    const F = X.frame;
    F.set('uView', V);
    F.set('uProj', Pm);
    F.set('uViewProj', VP);
    m4.invert(INV, VP);
    F.set('uInvViewProj', INV);
    F.upload();
  };
  // 影: 世界の影地図を借りて、体だけを写す
  const cast = (c, R, draw) => {
    const gl = X.gl;
    const sm = X.scene.shadowMap;
    const F = X.frame;
    X.scene.bindShadow(false);
    if (!sm || sm.w < 64) {
      F.data[F.off.uKeyCol + 3] = 0;
      F.upload();
      X.scene.bindShadow(true);
      return;
    }
    const n = sm.w;
    m4.lookAt(SV, [c[0] + KEY[0] * R * 4, c[1] + KEY[1] * R * 4, c[2] + KEY[2] * R * 4], c, [0, 1, 0]);
    m4.ortho(SP, -R, R, -R, R, R * 1.5, R * 7);
    m4.mul(SVP, SP, SV);
    F.set('uShadowVP', SVP);
    F.set4('uShadowP', 1 / n, (2 * R) / n, R * 20, R * 30);
    F.set4('uShadowC', c[0], c[1], c[2], 0);
    F.upload();
    sm.bind();
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.6, 3);
    draw();
    gl.disable(gl.POLYGON_OFFSET_FILL);
    X.scene.bindShadow(true);
  };
  const resolve = (a, b) => {
    const gl = X.gl;
    if (!b) return a;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.fb);
    gl.blitFramebuffer(0, 0, a.w, a.h, 0, 0, a.w, a.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return b;
  };
  const clear = T => {
    const gl = X.gl;
    T.bind();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  };

  // ======== 体 ========
  const DOLL = () => ({
    kind: 'pet', x: 0, y: 0, vx: 0, vy: 0, hp: 1, hpMax: 1, r: 10, t: 0, facing: PI / 2, state: 'idle', stage: true,
    attackT: 0, dodgeT: 0, jumpT: 0, hurtT: 0, staggerT: 0, stealthT: 0, stunT: 0, slowT: 0,
    equipment: {}, cooldowns: {}, buffs: [], statusEf: {}, curse: null, dead: false, airborne: false,
  });
  const val = (v, e, s, t) => (typeof v === 'function' ? v(e, s, t) : v);
  const defOf = e => {
    const D = X.actorDefs;
    let d;
    if (e.kind === 'player') d = D.player;
    else if (e.kind === 'enemy') d = D.enemy[e.defId] || D.enemy._default;
    else if (e.kind === 'npc') d = D.npc[e.id] || D.npc._default;
    else d = D[e.kind];
    return (typeof d === 'function' ? d(e) : d) || null;
  };
  const makeBody = o => {
    const e = Object.assign(DOLL(), o.e);
    const b = { e, src: o.e, def: null, names: [], I: null, s: { speed: 0, age: 0, hpFrac: 1 }, yaw: o.yaw === undefined ? 0.4 : o.yaw, spin: 0, seen: st.frame, bad: false, box: null, age: 0 };
    try {
      b.def = defOf(e);
      if (b.def) {
        const m = val(b.def.model, e);
        const p = val(b.def.props, e) || [];
        b.names = (m ? [m] : []).concat(p);
      }
    } catch (err) {
      b.def = null;
    }
    if (!b.def || !b.names.length) b.bad = true;
    return b;
  };
  const wake = b => {
    // モデルがそろったら体を作る
    if (b.I || b.bad) return !!b.I;
    let ok = true;
    b.names.forEach((n, i) => {
      if (X.models.ready(n)) return;
      const s = X.models.state(n);
      if (s === 'idle') X.models.need(n, true);
      if (s === 'fail') {
        if (!i && X.models.away(n)) ok = false; // 電波が切れているだけ。裏で頼み直しているので待つ
        else if (!i) b.bad = true;
        return;
      }
      ok = false;
    });
    if (!ok || b.bad) return false;
    try {
      const { def, e, s } = b;
      const I = X.models.instance(b.names[0], { scale: val(def.scale, e) || 1, palette: val(def.palette, e), idle: def.idle, style: def.style });
      if (!I) throw new Error('モデルがない');
      b.I = I;
      b.h = val(def.height, e) || I.model.height * I.scale;
      I.near = 0;
      I.place(0, 0, 0, b.yaw);
      if (def.setup) def.setup(I, e, s);
      if (I.anim) I.anim.ground = null;
      I.fade = 1;
      I.update(0.001);
      return true;
    } catch (err) {
      console.warn('stage: 体を作れない', err);
      b.bad = true;
      b.I = null;
      return false;
    }
  };
  const measure = (b, out) => {
    // 骨の位置から差し渡しを測る(肉の厚みは高さから見積もる)
    const w = b.I.wp;
    let r = 0;
    let lo = 1e9;
    let hi = -1e9;
    for (let i = 0; i < w.length; i += 3) {
      r = Math.max(r, Math.hypot(w[i], w[i + 2]));
      lo = Math.min(lo, w[i + 1]);
      hi = Math.max(hi, w[i + 1]);
    }
    const pad = Math.max(0.04, (hi - lo) * 0.08);
    out.r = r + pad;
    out.lo = Math.min(0, lo - pad);
    out.hi = Math.max(hi + pad, b.def.height ? b.h : hi + pad);
    return out;
  };
  const FRONT = new Float32Array([0, 1.6, 6]); // 舞台のカメラのあたり
  const moveBody = (b, dt) => {
    const { I, e, def, s } = b;
    b.age += dt;
    b.yaw += b.spin * dt;
    b.spin *= Math.exp(-3.2 * dt);
    if (Math.abs(b.spin) < 0.02) b.spin = 0;
    s.age += dt;
    I.pos[0] = I.pos[2] = 0;
    const hov = def.hover ? val(def.hover, e, s, st.t) || 0 : 0;
    I.pos[1] = hov;
    b.hov = hov;
    I.yaw = b.yaw;
    I.glow.fill(0);
    I.over.fill(0);
    I.flash[3] = 0;
    I.fade = 1;
    if (I.anim) {
      I.anim.ground = null;
      I.anim.still = false;
      I.anim.look = null;
      I.anim.gaze = null;
    }
    if (I.model.face) {
      // 顔の陰をやわらげる灯りを、正面の少し横へ。こちらを向いている間は、見ている人と目が合う
      const y = I.wp[I.model.id.head * 3 + 1] + 0.1;
      I.lamp.set([0.75, y + 0.25, 1.35, 3, 0.95, 0.88, 0.8]);
      if (Math.abs(Math.atan2(Math.sin(b.yaw), Math.cos(b.yaw))) < 1.25 && y > 0.4) {
        FRONT[1] = y + 0.1;
        I.anim.gaze = FRONT;
      }
    }
    if (def.update && !b.mute) {
      try {
        def.update(I, e, s, dt, st.t);
      } catch (err) {
        b.mute = true; // 動きの係が、ここに無い物を探した。立ち姿だけにする
      }
    }
    I.lod = 0;
    I.near = 0;
    I.fill = 0.05;
    I.update(dt);
    if (!b.box || b.age < 0.6) {
      const m = measure(b, b.tmp || (b.tmp = {}));
      if (!b.box) b.box = { ...m };
      else {
        b.box.r = Math.max(b.box.r, m.r);
        b.box.lo = Math.min(b.box.lo, m.lo);
        b.box.hi = Math.max(b.box.hi, m.hi);
      }
    }
  };
  const one = [];
  let pFloor = null;
  const floor = (R, y, ring, body) => {
    const gl = X.gl;
    pFloor = X.program('stage-floor', VS_FLOOR, FS_FLOOR);
    pFloor.use();
    pFloor.set('uR', R, y, ring, body);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    X.drawStrip(4);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  };
  // 髪の縁は「割合」をアルファに書く(alpha to coverage)ので、そのままでは画面へ重ねる時に透けて白っぽくなる。
  // 奥行きが書かれた標本だけを選んで、アルファを1にする
  const fill = () => {
    const gl = X.gl;
    X.program('stage-full', X.fsVS, FS_FULL).use();
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.GREATER);
    gl.depthMask(false);
    gl.depthRange(1, 1);
    gl.colorMask(false, false, false, true);
    X.drawFS();
    gl.colorMask(true, true, true, true);
    gl.depthRange(0, 1);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
  };
  // 体を描く。ゼリーや炎のような透ける部分(soft_small.js)は、不透明の後に重ねる
  const solid = list => {
    X.models.draw('main', list);
    fill();
    if (X.soft && X.soft.solo) for (const I of list) X.soft.solo(I);
  };
  const shadowOf = list => {
    if (X.soft && X.soft.casting) X.soft.casting(true);
    X.models.draw('shadow', list);
    if (X.soft && X.soft.casting) X.soft.casting(false);
  };
  const paintBody = (v, b, dt, scale) => {
    const gl = X.gl;
    moveBody(b, dt);
    const { I, box } = b;
    const H = b.def === X.actorDefs.player ? 1.86 : box.hi - box.lo;
    const tw = Math.max(16, Math.round(v.w * scale));
    const th = Math.max(16, Math.round(v.h * scale));
    if (!pair('ms', 'flat', tw, th)) return null;
    // 注文の寄り(zoom)と高さ(focus 0..1)へなめらかに寄せる
    const e1 = b.zoom === undefined ? 1 : 1 - Math.exp(-7 * dt);
    b.zoom = (b.zoom === undefined ? v.zoom : b.zoom) + (v.zoom - (b.zoom === undefined ? v.zoom : b.zoom)) * e1;
    b.focus = (b.focus === undefined ? v.focus : b.focus) + (v.focus - (b.focus === undefined ? v.focus : b.focus)) * e1;
    const low = Math.min(0, box.lo);
    const c = [0, low + H * b.focus, 0];
    const hero = b.def === X.actorDefs.player;
    const hw = hero ? 0.5 : box.r;
    const hh = (H * 0.5 * 1.16) / b.zoom;
    lights(false);
    rims(Math.max(0.5, H * 0.75), c[1]);
    lens(c, (hw * 1.12) / b.zoom, hh, box.r, tw / th, v.tilt, tw, th);
    sendCam();
    one[0] = I;
    X.models.prepare(one);
    X.scene.bindGlobals();
    cast([0, low + H * 0.45, 0], Math.max(H * 0.62, box.r * 1.15) + 0.1, () => shadowOf(one));
    clear(st.ms);
    X.resetState();
    if (v.floor) floor(Math.max(H * 0.42, box.r * 1.28), low, v.floor, hero ? 0.34 : Math.max(0.2, box.r * 0.62));
    solid(one);
    return resolve(st.ms, st.flat);
  };

  // ======== 品物の絵 ========
  const bbox = (px, n) => {
    let x0 = n;
    let y0 = n;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (px[(y * n + x) * 4 + 3] > 10) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1];
  };
  const buf = new Uint8Array(PIC * PIC * 4);
  // 写した絵をGPUから受け取る。描き終わるのを待たず、できあがった頃に取りに行く(待つと画面が引っかかる)
  const order = (tex, ex) => {
    const gl = X.gl;
    if (!st.p8) st.p8 = X.target(PIC, PIC, { format: 'rgba8' });
    st.p8.bind();
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    const p = X.program('stage-put', X.fsVS, FS_PUT).use();
    p.tex('uT', tex);
    p.set('uP', 1, ex, 1.08, 0);
    X.drawFS();
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, b);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, buf.length, gl.STREAM_READ);
    gl.readPixels(0, 0, PIC, PIC, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    return { b, f, t: st.t };
  };
  // 届いていれば画素を、まだなら null を返す
  const receive = r => {
    const gl = X.gl;
    if (st.t - r.t < 2 && r.f && gl.getSyncParameter(r.f, gl.SYNC_STATUS) !== gl.SIGNALED) return null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, r.b);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, buf);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(r.b);
    if (r.f) gl.deleteSync(r.f);
    return buf;
  };
  // 1枚ぶんを描く。C があれば、その分だけ寄せる
  const press = (job, C) => {
    job.aim();
    if (C) {
      const keep = m4.create();
      keep.set(VP);
      m4.mul(VP, C, keep);
    }
    clear(st.pms);
    sendCam();
    X.scene.bindGlobals();
    X.scene.bindShadow(true);
    X.resetState();
    job.draw();
    job.wait = order(resolve(st.pms, st.pflat).tex || st.pms.tex, job.ex);
    job.pass++;
  };
  // 1回目に写った位置から、縦横いっぱいに収まる寄せ方を決める
  const closer = (px, human) => {
    const b = bbox(px, PIC);
    if (!b) return null;
    if (human) { // 人は頭のてっぺんを上の縁に合わせ、頭の真ん中を中央へ
      let sum = 0;
      let n = 0;
      for (let y = Math.max(0, b[3] - (PIC >> 2)); y < b[3]; y++) for (let x = 0; x < PIC; x++) if (px[(y * PIC + x) * 4 + 3] > 10) {
        sum += x;
        n++;
      }
      const s = 1.45;
      const C = m4.create();
      C[0] = C[5] = s;
      C[12] = -((sum / Math.max(1, n) / PIC) * 2 - 1) * s;
      C[13] = 0.9 - ((b[3] / PIC) * 2 - 1) * s;
      return C;
    }
    const cx = ((b[0] + b[2]) / PIC) - 1;
    const cy = ((b[1] + b[3]) / PIC) - 1;
    const s = (2 * 0.95) / (Math.max(b[2] - b[0], b[3] - b[1], 4) / PIC) / 2;
    const C = m4.create();
    C[0] = C[5] = s;
    C[12] = -cx * s;
    C[13] = -cy * s;
    return C;
  };
  const develop = px => {
    // 上下を返し、掛けてあるアルファを外して canvas へ
    const a = document.createElement('canvas');
    a.width = a.height = PIC;
    const g = a.getContext('2d');
    const im = g.createImageData(PIC, PIC);
    const d = im.data;
    for (let y = 0; y < PIC; y++) for (let x = 0, i = (PIC - 1 - y) * PIC * 4, o = y * PIC * 4; x < PIC; x++, i += 4, o += 4) {
      const q = px[i + 3];
      if (!q) continue;
      const k = 255 / q;
      d[o] = px[i] * k;
      d[o + 1] = px[i + 1] * k;
      d[o + 2] = px[i + 2] * k;
      d[o + 3] = q;
    }
    g.putImageData(im, 0, 0);
    const c = document.createElement('canvas');
    c.width = c.height = OUT;
    const h = c.getContext('2d');
    h.imageSmoothingQuality = 'high';
    h.drawImage(a, 0, 0, OUT, OUT);
    return c;
  };
  const HI = 60; // 品物は空中で撮る(地面の土はねや苔が付かないように)
  const shootShape = sh => {
    const pr = X.props;
    const B = new pr.Builder();
    sh.build(B);
    B.bakeAO(-9);
    for (let i = 0; i < B.count; i++) B.pos[i * 3 + 1] += HI;
    const { desc } = pr.pack([B]);
    const mesh = X.mesh(desc);
    const c = [0, HI, 0];
    // 回す代わりに、光ごとカメラを回す
    const F = X.frame;
    const ca = Math.cos(-sh.turn);
    const sa = Math.sin(-sh.turn);
    const spin = v => [v[0] * ca + v[2] * sa, v[1], -v[0] * sa + v[2] * ca];
    const k0 = KEY.slice();
    const k = spin(k0);
    const aim = () => {
      lights(false);
      for (let i = 0; i < 3; i++) KEY[i] = k[i];
      F.set4('uKeyDir', KEY[0], KEY[1], KEY[2], 0.4);
      F.set4('uSunDir', KEY[0], KEY[1], KEY[2], 1);
      const f = Math.tan(0.19);
      const d = 1.6 / f;
      const dir = spin([0, Math.sin(sh.tilt), Math.cos(sh.tilt)]);
      const eye = [dir[0] * d, HI + dir[1] * d, dir[2] * d];
      m4.lookAt(V, eye, c, [0, 1, 0]);
      m4.perspective(Pm, 0.38, 1, d - 4, d + 4);
      m4.mul(VP, Pm, V);
      for (let i = 0; i < 3; i++) F.data[F.off.uCam + i] = eye[i];
      F.set4('uRes', PIC, PIC, 1 / PIC, 1 / PIC);
      const r0 = spin([-2.4, 1.8, -2.2]);
      const r1 = spin([2.6, 0.8, -2.0]);
      F.set4('uLampP', r0[0], HI + r0[1], r0[2], 8, 0);
      F.set4('uLampC', 3.4, 5.4, 6.4, 0, 0);
      F.set4('uLampP', r1[0], HI + r1[1], r1[2], 8, 1);
      F.set4('uLampC', 6.4, 4.8, 2.8, 0, 1);
      cast(c, 1.75, () => pr.drawOne(mesh, true));
      for (let i = 0; i < 3; i++) KEY[i] = k0[i];
    };
    return { aim, draw: () => pr.drawOne(mesh), ex: 1.12, end: () => mesh.dispose() };
  };
  // 武器: 刃を右上へ向けて置く
  const shootWeapon = id => {
    const L = X.weapons.of(id);
    const it = G.DATA.items[id];
    const list = [];
    const n = L.two ? 2 : 1;
    let R = it.wtype === 'fist' ? 0.2 : 0.3;
    for (let i = 0; i < n; i++) {
      const I = X.models.instance(L.model, { anim: false });
      if (L.palette) I.setPalette(L.palette);
      I.yaw = PI / 2 - 0.35;
      I.pitch = (it.wtype === 'fist' ? 0.25 : 0.8) * (i ? -1 : 1);
      if (it.wtype === 'fist') {
        I.yaw = i ? 0.9 : -0.5;
        I.pos[0] = i ? 0.062 : -0.062;
        I.pos[1] = i ? -0.035 : 0.035;
      }
      I.pos[2] = i ? -0.05 : 0.02;
      I.pose();
      for (const p of I.model.parts) R = Math.max(R, Math.hypot(...p.center) + p.scale);
      if (L.shine) I.glow.set([L.shine[0], L.shine[1], L.shine[2], 0.2]);
      list.push(I);
    }
    const aim = () => {
      lights(false);
      rims(R, 0);
      lens([0, 0, 0], R, R, R, 1, 0.1, PIC, PIC);
      X.models.prepare(list);
      cast([0, 0, 0], R * 1.05, () => shadowOf(list));
    };
    return { aim, draw: () => solid(list), ex: 1.2 };
  };
  // 胸から上の姿
  const shootBust = b => {
    b.yaw = 0.42;
    for (let i = 0; i < 3; i++) moveBody(b, 0.05);
    const H = b.box.hi - b.box.lo;
    const human = b.e.kind === 'npc' || b.e.kind === 'player';
    const mine = [b.I];
    const c = human ? [0, b.box.lo + H * 0.865, 0] : [0, b.box.lo + H * 0.5, 0];
    const hh = human ? H * 0.175 : Math.max(H * 0.56, b.box.r * 0.9);
    const aim = () => {
      lights(false);
      rims(Math.max(0.4, H * 0.7), c[1]);
      lens(c, hh, hh, b.box.r, 1, 0.06, PIC, PIC);
      X.models.prepare(mine);
      cast(c, Math.max(H * 0.6, b.box.r) + 0.1, () => shadowOf(mine));
    };
    return { aim, draw: () => solid(mine), ex: 1.1, human };
  };
  // 撮る用意。まだ材料が無ければ null
  const setUp = q => {
    if (q.kind === 'item') {
      const it = G.DATA.items[q.id];
      if (it && it.type === 'weapon' && X.weapons) {
        const m = X.weapons.of(q.id).model;
        if (!X.models.ready(m)) {
          if (X.models.state(m) === 'idle') X.models.need(m, true);
          if (X.models.state(m) !== 'fail') return null;
          throw new Error('武器の形が無い');
        }
        return shootWeapon(q.id);
      }
      const S = X.itemShapes || {};
      const sh = S[q.id] || S['_' + (it ? it.type : q.id)] || S._material;
      return sh && X.props.isReady() ? shootShape(sh) : null;
    }
    if (!q.body) q.body = makeBody({ e: q.e });
    if (!wake(q.body)) {
      if (q.body.bad) throw new Error('体が無い');
      return null;
    }
    return shootBust(q.body);
  };
  // 絵の注文を1つ進める。GPUに描かせたら true
  const advance = q => {
    let j = q.job;
    if (!j) {
      j = setUp(q);
      if (!j) {
        q.tryAt = st.t + 0.12;
        return false;
      }
      q.job = j;
      j.pass = 0;
      press(j, null);
      return true;
    }
    const px = receive(j.wait);
    if (!px) return false;
    j.wait = null;
    if (j.pass === 1) {
      const C = closer(px, j.human);
      if (!C) throw new Error('写らない');
      press(j, C);
      return true;
    }
    if (j.end) j.end();
    q.cv = develop(px);
    q.at = performance.now();
    q.job = q.body = null;
    return false;
  };
  const FLY = 3; // 同時に進める枚数
  const work = () => {
    if (!queue.length) return;
    st.idle = 0;
    if (st.k > 0 && st.k < 1) return; // 開け閉めの動きのあいだは休む
    if (!pair('pms', 'pflat', PIC, PIC)) return;
    save.set(X.frame.data);
    let drew = 0;
    let fly = 0;
    for (const q of queue.slice()) {
      if (fly >= FLY || drew >= 1) break;
      if (!q.job && q.tryAt > st.t) continue;
      try {
        if (advance(q)) drew++;
      } catch (err) {
        console.warn('stage: 絵を作れない', q.kind, q.id, err && err.message);
        if (q.job && q.job.end) q.job.end();
        q.job = null;
        q.bad = true;
      }
      if (q.job) fly++;
      if (q.cv || q.bad) queue.splice(queue.indexOf(q), 1);
    }
    X.frame.data.set(save);
    if (drew) X.frame.upload();
    X.resetState();
  };

  // ======== 裏の世界 ========
  const capture = () => {
    const src = X.scene.colorTex;
    const gl = X.gl;
    if (!src || src.dead) return;
    const w = Math.max(8, src.w >> 2);
    const h = Math.max(8, src.hgt >> 2);
    if (!st.cold || st.cold[0].w !== w || st.cold[0].h !== h) {
      drop('cold');
      st.cold = [X.target(w, h), X.target(Math.max(4, w >> 1), Math.max(4, h >> 1)), X.target(Math.max(4, w >> 1), Math.max(4, h >> 1))];
    }
    const [a, b, c] = st.cold;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    a.bind();
    let p = X.program('stage-cold', X.fsVS, FS_COLD).use();
    p.tex('uT', src);
    p.set('uP', 1 / src.w, 1 / src.hgt, X.env.exposure || 1, 0);
    X.drawFS();
    p = X.program('stage-soft', X.fsVS, FS_SOFT).use();
    const pass = (from, to, x, y) => {
      to.bind();
      p.tex('uT', from.tex);
      p.set('uP', x / from.w, y / from.h, 0, 0);
      X.drawFS();
    };
    pass(a, b, 1.6, 0);
    pass(b, c, 0, 1);
    pass(c, b, 1, 0);
    pass(b, c, 0, 0.8);
    st.dirty = false;
  };

  // ======== 下げいこ ========
  // 初めて使うシェーダは GPU での仕上げに時間がかかる。会話中や立ち止まっている間に、小さく一度ずつ描いておき、
  // 初めてメニューを開いた時に固まらないようにする
  const small = { x: 0, y: 0, w: 48, h: 64, zoom: 1, focus: 0.5, tilt: 0.1, floor: 1, alpha: 0 };
  const ACTS = [
    () => {
      const e = G.player;
      const b = makeBody({ e: { kind: 'player', equipment: e.equipment, look: e.look, r: e.r, name: e.name } });
      if (!wake(b)) return b.bad;
      save.set(X.frame.data);
      paintBody(small, b, 0.016, 1);
      X.frame.data.set(save);
      X.frame.upload();
      X.resetState();
      return true;
    },
    () => {
      capture();
      X.resetState();
      return true;
    },
    () => {
      const gl = X.gl;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, 4, 4);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const [n, fs] of [['stage-back', FS_BACK], ['stage-put', FS_PUT], ['stage-full', FS_FULL]]) {
        const p = X.program(n, X.fsVS, fs).use();
        p.tex('uT', st.cold[2].tex);
        p.set('uP', 0, 1, 1, 0);
        X.drawFS();
      }
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.viewport(0, 0, X.scene.canvas.width, X.scene.canvas.height);
      X.resetState();
      return true;
    },
  ];
  const NEED = ['stage-floor', 'stage-put', 'stage-full', 'stage-cold', 'stage-soft', 'stage-back'];
  // 要るシェーダがそろったか。まだなら待たせず、開いている画面は紺の幕と2Dの絵のままにする(menu_kit.js)
  const have = first => {
    if (st.have === X.gen) return true;
    let ok = true;
    for (const p of X.programs) {
      if (!NEED.includes(p.name)) continue;
      if (p.bad) return !(st.sick = true); // この端末では舞台を出せない。2Dの絵で通す
      if (p.got) continue;
      if (first) X.ask(p, true);
      ok = false;
    }
    if (ok) st.have = X.gen;
    return ok;
  };
  const rehearse = dt => {
    const p = G.player;
    if (st.act >= ACTS.length || !p) return;
    const still = G.game.mode === 'dialog' || (G.game.mode === 'play' && !G.ui.fighting && Math.hypot(p.vx || 0, p.vy || 0) < 4);
    st.rest = still && !X.scene.busy && !X.quiet ? st.rest + dt : 0;
    if (st.rest < 0.5) return;
    st.rest = 0;
    if (!have(false)) return;
    try {
      if (ACTS[st.act]()) st.act++;
    } catch (err) {
      console.warn('stage: 下げいこ', err);
      st.act = ACTS.length;
    }
    if (st.act >= ACTS.length) {
      drop('ms');
      drop('flat');
      drop('cold');
    }
  };

  const sigOf = (w, h) => {
    const s = G.settings;
    return `${w}|${h}|${s.quality}|${s.bloom}|${s.shadows}|${G.world.zoneId}`;
  };
  const stage = (X.stage = {
    // 手すきのうちに訳しておいてもらう(初めてメニューを開いた時に止まらないように)
    programs() {
      X.program('stage-floor', VS_FLOOR, FS_FLOOR);
      X.program('stage-put', X.fsVS, FS_PUT);
      X.program('stage-full', X.fsVS, FS_FULL);
      X.program('stage-cold', X.fsVS, FS_COLD);
      X.program('stage-soft', X.fsVS, FS_SOFT);
      X.program('stage-back', X.fsVS, FS_BACK);
    },
    // メニューが開いていて、裏を任せられるか
    get on() {
      return !!X.scene && X.scene.active() && !X.scene.busy && st.k > 0;
    },
    get k() {
      return st.k;
    },
    get acts() {
      return st.act; // 下げいこの進み具合(計測用)
    },
    // 景色はフル3Dで、舞台の用意だけがまだか。この間に平たい絵を出すと、別のゲームのように見える(menu_kit.js は光の柱で待つ)
    get coming() {
      return !!X.scene && X.scene.active() && !st.sick;
    },
    // 店の人や装備の話が始まったら、メニューを開く前に舞台のシェーダを頼んでおく
    warm() {
      if (!X.waiting && X.scene && X.scene.active() && !st.sick) have(true);
    },
    // コマの初め。true を返したら、世界は描かなくてよい
    begin(dt, w, h) {
      fresh();
      st.frame++;
      st.t += dt;
      if (G.game.mode === 'dialog') stage.warm();
      const open = COVER.has(G.game.mode) && have(true);
      const s = sigOf(w, h);
      if (open && (st.k <= 0 || st.sig !== s)) {
        st.sig = s;
        st.dirty = true;
      }
      st.k = clamp(st.k + (open ? dt / 0.16 : -dt / 0.14), 0, 1);
      if (st.k <= 0 && !(st.act > 0 && st.act < ACTS.length)) {
        if (st.ms) {
          drop('ms');
          drop('flat');
        }
        if (st.cold) drop('cold');
      }
      if (!queue.length && st.pms && (st.idle += dt) > 1.5) {
        drop('pms');
        drop('pflat');
        drop('p8');
      }
      const covered = st.k >= 1 && !st.dirty;
      if (covered) X.stats.calls = X.stats.tris = 0; // 世界を描かないコマの数え直し
      return covered;
    },
    draw(w, h, dt) {
      work();
      if (st.k <= 0) {
        views.clear();
        if (!queue.length) rehearse(dt);
        return;
      }
      const gl = X.gl;
      const cv = X.scene.canvas;
      const cw = cv.width;
      const ch = cv.height;
      const kx = cw / w;
      if (st.dirty) capture();
      const ease = st.k * st.k * (3 - 2 * st.k);
      save.set(X.frame.data);
      // 体を先に描いておき、最後に重ねる
      const put = [];
      for (const [id, v] of views) {
        if (v.seen < st.frame - 1) {
          views.delete(id);
          continue;
        }
        const b = v.body;
        if (!wake(b)) continue;
        const sc = Math.min(kx, X.quality.level === 2 ? 2 : 1.5);
        const T = paintBody(v, b, dt, sc);
        if (T) put.push([v, T]);
      }
      X.frame.data.set(save);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, cw, ch);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (st.cold) {
        const p = X.program('stage-back', X.fsVS, FS_BACK).use();
        p.tex('uT', st.cold[2].tex);
        p.set('uP', ease, 0.62, 0, 0);
        X.drawFS();
      }
      for (const [v, T] of put) {
        const x = Math.round(v.x * kx);
        const y = Math.round((h - v.y - v.h) * (ch / h));
        gl.viewport(x, y, Math.round(v.w * kx), Math.round(v.h * (ch / h)));
        const p = X.program('stage-put', X.fsVS, FS_PUT).use();
        p.tex('uT', T.tex);
        v.body.in = Math.min(1, (v.body.in || 0) + dt * 5);
        p.set('uP', ease * v.body.in * v.alpha, 1.12, 1.06, 0);
        X.drawFS();
        v.shown = st.frame;
      }
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
      gl.viewport(0, 0, cw, ch);
      X.resetState();
      for (const [k, b] of bodies) if (b.seen < st.frame - 600) bodies.delete(k);
    },
    // 体を1つ立たせる。o: { x, y, w, h, key, e, yaw, zoom, focus, tilt, floor, alpha }
    //   e は { kind:'player'|'pet'|'npc'|'enemy', … }。返り値: 前のコマに姿が出たか(出ていなければ代わりの絵を描く)
    show(id, o) {
      if (!stage.on) return false;
      let b = bodies.get(o.key);
      if (!b) bodies.set(o.key, (b = makeBody(o)));
      Object.assign(b.e, o.e);
      b.seen = st.frame;
      let v = views.get(id);
      if (!v) views.set(id, (v = { shown: -9 }));
      if (v.body !== b) v.shown = -9;
      v.body = b;
      v.seen = st.frame;
      v.x = o.x;
      v.y = o.y;
      v.w = o.w;
      v.h = o.h;
      v.zoom = o.zoom || 1;
      v.focus = o.focus === undefined ? 0.5 : o.focus;
      v.tilt = o.tilt === undefined ? 0.1 : o.tilt;
      v.floor = o.floor === undefined ? 1 : o.floor;
      v.alpha = o.alpha === undefined ? 1 : o.alpha;
      if (o.fight !== undefined && b.I) b.s.fight = o.fight ? 3 : 0; // 武器を抜いて見せる
      return v.shown >= st.frame - 2;
    },
    failed(id) {
      const v = views.get(id);
      return !!v && v.body.bad;
    },
    // 指で回す。dx は動いた px、v は離した時の速さ
    turn(id, dx, v) {
      const w = views.get(id);
      if (!w) return;
      if (dx) w.body.yaw += dx * 0.012;
      w.body.spin = v ? clamp(v * 0.012, -9, 9) : 0;
    },
    act(id, clip, o) {
      const v = views.get(id);
      const a = v && v.body.I && v.body.I.anim;
      if (a && a.play) a.play(clip, o || { fade: 0.1 });
    },
    // 小さな絵。まだ無ければ null(注文は通っている)。kind: 'item' | 'npc' | 'pet' | 'enemy' | 'player'
    picture(kind, id, e) {
      const key = kind + ':' + id;
      let q = pics.get(key);
      if (!q) {
        if (!X.scene || !X.scene.active() || !X.models) return null;
        q = { kind, id, e: e || null, cv: null, bad: false, tryAt: 0, at: 0 };
        pics.set(key, q);
        queue.push(q);
      }
      return q.cv;
    },
    // 絵が届いてからの秒(ふわりと出すため)
    since(kind, id) {
      const q = pics.get(kind + ':' + id);
      return q && q.cv ? (performance.now() - q.at) / 1000 : 0;
    },
    forget(kind, id) {
      pics.delete(kind + ':' + id);
    },
    get waiting() {
      return queue.length;
    },
    bodies,
  });
})();
