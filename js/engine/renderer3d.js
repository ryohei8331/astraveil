'use strict';
// HD-2D風 3Dレンダラー(素のWebGL・依存ゼロ)
// 地形をボクセル押し出しで立体化し、キャラ・エフェクトは既存の2D描画コードを
// 透視投影した位置に奥行きソートで重ね描きする。設定で2D/3D切替可。
G.R3D = (() => {
  const T = G.TILE;
  let gl = null, glCanvas = null, prog = null, ok = false;
  let quadVbo = null, atlasTex = null;
  let zoneKey = null, vbo = null, vertCount = 0, castCount = 0; // castCount: 先頭から何頂点が影を落とすか
  let waterVbo = null, waterCount = 0, blobCount = 0;
  let cam = null;
  // ポストプロセス(ブルーム)
  let bloomOk = false, ppW = 0, ppH = 0;
  let brightProg = null, blurProg = null, addProg = null;
  let sceneTex = null, bloomA = null, bloomB = null;
  // シャドウマッピング
  let shadowOk = false, depthProg = null, shadowFbo = null, shadowTex = null, shadowRb = null;
  const SHADOW_SIZE = 1024; // 毎フレームではなく、動いた時だけ描き直す
  let lightVP = null;

  // ---- 最小限の行列演算 ----
  const M4 = {
    mul(a, b) {
      const o = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    },
    persp(fovY, aspect, near, far) {
      const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
      return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
    },
    ortho(l, r, b, t, near, far) {
      const lr = 1 / (l - r), bt = 1 / (b - t), nf = 1 / (near - far);
      return new Float32Array([
        -2 * lr, 0, 0, 0, 0, -2 * bt, 0, 0, 0, 0, 2 * nf, 0,
        (l + r) * lr, (t + b) * bt, (far + near) * nf, 1,
      ]);
    },
    lookAt(eye, ctr, up) {
      const zx = eye[0] - ctr[0], zy = eye[1] - ctr[1], zz = eye[2] - ctr[2];
      const zl = Math.hypot(zx, zy, zz); const z = [zx / zl, zy / zl, zz / zl];
      const xx = up[1] * z[2] - up[2] * z[1], xy = up[2] * z[0] - up[0] * z[2], xz = up[0] * z[1] - up[1] * z[0];
      const xl = Math.hypot(xx, xy, xz); const x = [xx / xl, xy / xl, xz / xl];
      const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
      return new Float32Array([
        x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
        -(x[0] * eye[0] + x[1] * eye[1] + x[2] * eye[2]),
        -(y[0] * eye[0] + y[1] * eye[1] + y[2] * eye[2]),
        -(z[0] * eye[0] + z[1] * eye[1] + z[2] * eye[2]), 1,
      ]);
    },
  };

  // ---- 材質番号(頂点の法線wに入れてシェーダへ渡す) ----
  // 4以下はテクスチャを貼る材質、5以上は貼らない材質
  const M = { SOLID: 0, LEAF: 1, WATER: 2, FRINGE: 3, LAVA: 4, PLAIN: 5, FOAM: 6, BLOB: 7, WINDOW: 8, GLOW: 9, CLOUD: 10 };
  const VSH = `
attribute vec3 aPos; attribute vec4 aCol; attribute vec2 aUV; attribute vec4 aNrm;
uniform mat4 uVP; uniform mat4 uLVP; uniform highp float uTime;
varying vec4 vCol; varying float vDepth; varying vec3 vW; varying vec2 vUV; varying vec4 vN; varying vec3 vS;
void main(){
  vec3 p = aPos;
  float m = floor(aNrm.w * 12.75 + 0.45);
  float a = aCol.a, glint = 0.0;
  if (m == 1.0) { // 草・葉: 風になびく(aCol.a = 揺れの重み)
    float w = sin(uTime * 1.6 + p.x * 0.021 + p.z * 0.017) + 0.45 * sin(uTime * 3.7 + p.x * 0.06 + p.z * 0.05);
    p.x += w * a * 2.6; p.z += w * a * 0.9;
    a = 1.0;
  } else if (m == 2.0 || m == 6.0) { // 水面: 波でうねる
    float w = sin(uTime * 2.1 + p.x * 0.085 + p.z * 0.06) + sin(uTime * 3.3 + p.z * 0.11);
    p.y += w * 0.7;
    glint = max(0.0, w) * 0.05;
  }
  gl_Position = uVP * vec4(p, 1.0);
  vW = p; vUV = aUV; vN = vec4(aNrm.xyz, m);
  vCol = vec4(aCol.rgb * 2.0 + glint, a);
  vDepth = gl_Position.w;
  vS = (uLVP * vec4(p, 1.0)).xyz * 0.5 + 0.5;
}`;
  const FSH = `
precision highp float;
varying vec4 vCol; varying float vDepth; varying vec3 vW; varying vec2 vUV; varying vec4 vN; varying vec3 vS;
uniform vec3 uFog; uniform float uFogDen; uniform float uFogNear; uniform highp float uTime; uniform float uCld;
uniform sampler2D uTex; uniform float uTexOn; uniform float uBumpOn;
uniform vec3 uSunDir, uSunCol, uSkyC, uGndC, uEye, uZenC, uHorC;
uniform sampler2D uShadow; uniform float uShadowOn;
uniform float uNight; uniform vec4 uLamp[4]; uniform vec3 uLampCol[4];
uniform vec2 uGrade;
float unpackD(vec4 c){ return dot(c, vec4(1.0, 1.0/255.0, 1.0/65025.0, 1.0/16581375.0)); }
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float vn(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i+vec2(1.,0.)), f.x), mix(h2(i+vec2(0.,1.)), h2(i+vec2(1.,1.)), f.x), f.y);
}
void main(){
  float m = floor(vN.w + 0.5);
  float al = 1.0;
  float fog = clamp(1.0 - exp(-uFogDen * max(0.0, vDepth - uFogNear) * 0.0016), 0.0, 1.0);
  if (m == 7.0) { // 接地影(影の計算をしない時だけ描く)
    gl_FragColor = vec4(0.015, 0.02, 0.06, vCol.a * smoothstep(1.0, 0.25, length(vUV * 2.0 - 1.0)) * (1.0 - fog));
    return;
  }
  // ---- アルベド(素の色 × 質感) + バンプ法線 ----
  vec3 c = vCol.rgb;
  vec3 N = normalize(vN.xyz);
  if (m < 4.5) {
    if (uTexOn > 0.5) {
      float det = texture2D(uTex, vUV).r;
      c *= 0.40 + det * 0.70;
      if (uBumpOn > 0.5 && m < 1.5) {
        float o = 1.0 / 512.0;
        float dU = texture2D(uTex, vUV + vec2(o, 0.0)).r - det;
        float dV = texture2D(uTex, vUV + vec2(0.0, o)).r - det;
        vec3 up2 = abs(N.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 T = normalize(cross(up2, N));
        N = normalize(N - (T * dU + cross(N, T) * dV) * 2.6);
      }
    }
    if ((m == 0.0 || m == 3.0) && vN.y > 0.8) c *= 0.88 + 0.24 * vn(vW.xz * 0.042); // 地面の大きなむら
    if (m == 3.0) al = smoothstep(0.34, 0.58, vCol.a + (vn(vW.xz * 0.13) * 0.62 + vn(vW.xz * 0.47) * 0.38 - 0.5) * 0.80) * smoothstep(0.02, 0.24, vCol.a); // 草が道へ食い込む不揃いな縁
  } else if (m == 5.0) {
    c *= 0.90 + vn((vW.xz + vW.y * 0.6) * 0.5) * 0.18;
  }
  // ---- 平行光(太陽/月)+影 ----
  float ndl = max(0.0, dot(N, uSunDir));
  vec3 sun = uSunCol * (ndl * 0.8 + smoothstep(0.0, 0.35, ndl) * 0.2);
  if (uShadowOn > 0.01 && ndl > 0.0 && vS.x > 0.003 && vS.x < 0.997 && vS.y > 0.003 && vS.y < 0.997) {
    float cur = vS.z - (0.0020 + 0.0060 * (1.0 - ndl));
    const float tx = 0.75 / ${SHADOW_SIZE}.0;
    float lit = step(cur, unpackD(texture2D(uShadow, vS.xy + vec2(tx, tx * 0.4))))
      + step(cur, unpackD(texture2D(uShadow, vS.xy + vec2(-tx * 0.4, tx))))
      + step(cur, unpackD(texture2D(uShadow, vS.xy + vec2(-tx, -tx * 0.4))))
      + step(cur, unpackD(texture2D(uShadow, vS.xy + vec2(tx * 0.4, -tx))));
    sun *= 1.0 - uShadowOn * (1.0 - lit * 0.25);
  }
  vec3 light = mix(uGndC, uSkyC, 0.5 + 0.5 * N.y) + sun;
  // ---- 灯り(街灯・窓・焚き火): 暗い時だけ計算する ----
  if (uNight > 0.0) {
    vec3 lp = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec3 L = uLamp[i].xyz - vW;
      float d = length(L), k = max(0.0, 1.0 - d / uLamp[i].w);
      lp += uLampCol[i] * (k * k * (0.45 + 0.55 * max(0.0, dot(N, L / max(d, 1.0)))));
    }
    light += lp * (1.0 - 0.58 * smoothstep(0.32, 0.80, dot(c, vec3(0.30, 0.59, 0.11)))); // 白い砂や石畳が灯りで白飛びしないように
  }
  vec3 V = normalize(uEye - vW);
  // 輪郭がふわっと光るリム
  light += uSkyC * (pow(1.0 - max(0.0, dot(N, V)), 4.0) * 0.45);
  vec3 lc = c * light;
  if (m == 2.0) { // ---- 水面: 波紋・空の映り込み・陽のきらめき ----
    vec3 wN = normalize(vec3(sin(vW.x * 0.10 + uTime * 1.6) * 0.12 + sin(vW.z * 0.23 + uTime * 0.9) * 0.08, 1.0, cos(vW.z * 0.12 + uTime * 1.3) * 0.14));
    float n1 = vn(vW.xz * 0.055 + vec2(uTime * 0.10, uTime * 0.07)), n2 = vn(vW.xz * 0.075 - vec2(uTime * 0.09, uTime * 0.12));
    float web = pow(1.0 - abs(n1 + n2 - 1.0), 14.0);
    float fres = 0.10 + 0.75 * pow(1.0 - max(0.0, dot(wN, V)), 2.2);
    lc = mix(lc, mix(uHorC, uZenC, 0.7), fres * 0.45);
    lc += (uSkyC * 0.30 + uSunCol * 0.10) * web;
    lc += uSunCol * (pow(max(0.0, dot(wN, normalize(uSunDir + V))), 80.0) * 1.3);
    al = vCol.a;
  } else if (m == 6.0) { // 岸の泡
    al = vCol.a * smoothstep(0.25, 0.6, vCol.a + 0.35 * sin(uTime * 1.3 + vW.x * 0.05 + vW.z * 0.04) * vn(vW.xz * 0.2));
  } else if (m == 8.0) { // 窓: 昼は硝子、夜は灯り
    lc = mix(lc, vec3(1.75, 1.12, 0.48), uNight);
  } else if (m == 9.0) { // 発光体(水晶・紋様・炎)
    lc = vCol.rgb * (0.60 + 0.45 * max(0.0, dot(N, normalize(vec3(-0.35, 0.8, 0.45))))) + vCol.rgb * uNight * 0.25;
  } else if (m == 10.0) { // 雲海
    float q = vn(vW.xz * 0.012 + vec2(uTime * 0.020, uTime * 0.006)) * 0.62 + vn(vW.xz * 0.035 - vec2(uTime * 0.030, 0.0)) * 0.38;
    lc = mix(uZenC * 0.75 + vCol.rgb * 0.18, uHorC * 0.55 + vCol.rgb * 0.62, smoothstep(0.30, 0.72, q));
  } else if (m == 4.0) {
    lc = vCol.rgb * (0.55 + 0.75 * vn(vW.xz * 0.06 + vec2(uTime * 0.12, uTime * 0.05)));
  }
  if (uCld > 0.01) { // ゆっくり流れる雲の影
    lc *= 1.0 - smoothstep(0.52, 0.80, vn(vW.xz * 0.011 + vec2(uTime * 0.016, uTime * 0.007))) * 0.22 * uCld;
  } else if (uCld < -0.01) { // 水底に揺れる光の網
    float w1 = vn(vW.xz * 0.062 + vec2(uTime * 0.13, uTime * 0.06)), w2 = vn(vW.xz * 0.071 - vec2(uTime * 0.08, uTime * 0.12));
    lc += vec3(0.05, 0.15, 0.17) * pow(1.0 - abs(w1 + w2 - 1.0), 9.0) * max(0.0, N.y);
  }
  // トーンマッピング → 霧 → 色の仕上げ(彩度・コントラスト)
  lc = lc / (lc + vec3(0.85)) * 1.85;
  lc = mix(lc, uFog, fog);
  lc = mix(vec3(dot(lc, vec3(0.213, 0.715, 0.072))), lc, uGrade.x);
  lc = (lc - 0.5) * uGrade.y + 0.5;
  gl_FragColor = vec4(lc, al);
}`;

  // uniform/attribute の場所はリンク後に一度だけ調べて覚える(毎フレームの文字列検索をなくす)
  let locs = new Map();
  const loc = (p, name, attr) => {
    let m = locs.get(p);
    if (!m) locs.set(p, m = new Map());
    if (!m.has(name)) m.set(name, attr ? gl.getAttribLocation(p, name) : gl.getUniformLocation(p, name));
    return m.get(name);
  };

  // ---- WebGLコンテキスト喪失(iOSはタブを裏に回したりメモリが減ると描画を取り上げる) ----
  // 失っている間は2D描画で続け、少し待って新しいキャンバスで作り直す
  let reviving = false, reviveN = 0;
  const onLost = e => {
    if (e.target !== glCanvas) return; // 作り直す前の古いキャンバスの通知は無視
    e.preventDefault();
    ok = false; reviving = true;
    glCanvas.style.display = 'none';
    if (G.player && !G.player.dead && G.save && G.game.modeStack[0] !== 'title') G.save.save('auto'); // 失う前触れなので進行を守る
    setTimeout(revive, 400);
  };
  const revive = () => {
    if (document.hidden) { setTimeout(revive, 700); return; } // 裏にいる間は作っても取り上げられる
    if (glCanvas && glCanvas.parentNode) glCanvas.parentNode.removeChild(glCanvas);
    glCanvas = null; gl = null;
    vbo = null; waterVbo = null; quadVbo = null; atlasTex = null; sceneTex = null; bloomA = null; bloomB = null;
    vertCount = 0; waterCount = 0; ppW = 0; ppH = 0; zoneKey = null; shadowKey = null;
    locs = new Map();
    if (init() || ++reviveN >= 6) { reviving = false; if (ok) reviveN = 0; }
    else setTimeout(revive, 1500);
  };

  const init = () => {
    try {
      glCanvas = document.createElement('canvas');
      glCanvas.id = 'gl';
      glCanvas.style.cssText = 'position:fixed;left:0;top:0;z-index:0;display:none;';
      const ui = document.getElementById('game');
      ui.style.position = 'relative'; ui.style.zIndex = '1';
      document.body.insertBefore(glCanvas, ui);
      glCanvas.addEventListener('webglcontextlost', onLost);
      gl = glCanvas.getContext('webgl', { antialias: true, alpha: false });
      if (!gl) return false;
      const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      const mkProg = (vs, fs, what) => {
        const p = gl.createProgram();
        gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
        gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(what + ' link failed');
        return p;
      };
      prog = mkProg(VSH, FSH, 'main');
      quadVbo = gl.createBuffer(); // 画面全体を覆う三角形(ブルーム用)
      gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      // ---- ポストプロセス(ブルーム)プログラム ----
      try {
        const VPP = `attribute vec2 aP; varying vec2 vUv; void main(){ vUv = aP*0.5+0.5; gl_Position = vec4(aP,0.0,1.0); }`;
        const FBRIGHT = `precision mediump float; varying vec2 vUv; uniform sampler2D uT; uniform float uThr;
          void main(){ vec3 c = texture2D(uT, vUv).rgb; float l = max(c.r, max(c.g, c.b)) * 0.5 + dot(c, vec3(0.299,0.587,0.114)) * 0.5;
            float k = max(0.0, l - uThr) / max(l, 0.001); gl_FragColor = vec4(c * k, 1.0); }`;
        const FBLUR = `precision mediump float; varying vec2 vUv; uniform sampler2D uT; uniform vec2 uDir;
          void main(){ vec3 s = texture2D(uT, vUv).rgb * 0.227;
            s += texture2D(uT, vUv + uDir*1.384).rgb * 0.316;
            s += texture2D(uT, vUv - uDir*1.384).rgb * 0.316;
            s += texture2D(uT, vUv + uDir*3.230).rgb * 0.070;
            s += texture2D(uT, vUv - uDir*3.230).rgb * 0.070;
            gl_FragColor = vec4(s, 1.0); }`;
        const FADD = `precision mediump float; varying vec2 vUv; uniform sampler2D uT; uniform float uAmt;
          void main(){ gl_FragColor = vec4(texture2D(uT, vUv).rgb * uAmt, 1.0); }`;
        brightProg = mkProg(VPP, FBRIGHT, 'pp'); blurProg = mkProg(VPP, FBLUR, 'pp'); addProg = mkProg(VPP, FADD, 'pp');
        bloomOk = true;
      } catch (e) { bloomOk = false; console.warn('bloom disabled', e); }

      // ---- シャドウマップ: 光源視点の深度を RGBA パックで描く ----
      try {
        const VDEP = `attribute vec3 aPos; uniform mat4 uLVP; varying float vD;
          void main(){ vec4 p = uLVP * vec4(aPos,1.0); gl_Position = p; vD = p.z/p.w*0.5+0.5; }`;
        const FDEP = `precision highp float; varying float vD;
          vec4 packD(float d){ vec4 e = fract(vec4(1.0,255.0,65025.0,16581375.0)*d);
            e -= e.yzww * vec4(1.0/255.0,1.0/255.0,1.0/255.0,0.0); return e; }
          void main(){ gl_FragColor = packD(vD); }`;
        depthProg = mkProg(VDEP, FDEP, 'depth');
        shadowTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, shadowTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SHADOW_SIZE, SHADOW_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        shadowFbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shadowTex, 0);
        shadowRb = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, shadowRb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, SHADOW_SIZE, SHADOW_SIZE);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, shadowRb);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        shadowOk = true;
      } catch (e) { shadowOk = false; console.warn('shadow disabled', e); }

      // テクスチャアトラス(プロシージャル生成)をGPUへ
      if (G.Tex && G.Tex.build && (G.Tex.ok || G.Tex.build()) && G.Tex.canvas) {
        atlasTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, atlasTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, G.Tex.canvas);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      ok = true;
      return true;
    } catch (e) { console.warn('R3D init failed → 2D継続', e); ok = false; return false; }
  };

  const active = () => ok && G.settings && G.settings.render3d && G.player && G.world.zone && G.game.modeStack[0] !== 'title';

  const hexRGB = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

  // ---- なだらかな地形起伏(見た目のみ。当たり判定は2Dのまま) ----
  let AMP = 0;
  let cornerBuf = null, cornerW = 0, cornerD = 0; // タイルの角の高さ(ゾーンを組む時に一度だけ計算)
  const smooth = t2 => t2 * t2 * (3 - 2 * t2);
  const vnoise = (x, z, k = 0) => { // 0..1 のなめらかなノイズ
    const xi = Math.floor(x), zi = Math.floor(z), fx = smooth(x - xi), fz = smooth(z - zi), h = G.U.hash2;
    return G.U.lerp(G.U.lerp(h(xi + k, zi), h(xi + 1 + k, zi), fx), G.U.lerp(h(xi + k, zi + 1), h(xi + 1 + k, zi + 1), fx), fz);
  };
  const FLATISH = new Set(['=', 'b', 'f', 'g', 'r', '~', 'o', 'l', '_', ' ', 'w', 'D', 'M']);
  const buildHeights = () => { // 道・水・建物に近いほど平らにして段差割れを防ぐ
    const S = G.world.S, W2 = S.tw + 1, D2 = S.th + 1;
    cornerW = W2; cornerD = D2; cornerBuf = new Float32Array(W2 * D2);
    const far = new Uint8Array(W2 * D2).fill(3);
    for (let j = 0; j < S.th; j++) for (let i = 0; i < S.tw; i++) if (FLATISH.has(S.grid[j][i])) {
      far[j * W2 + i] = far[j * W2 + i + 1] = far[(j + 1) * W2 + i] = far[(j + 1) * W2 + i + 1] = 0;
    }
    for (let pass = 1; pass < 3; pass++) for (let j = 0; j < D2; j++) for (let i = 0; i < W2; i++) {
      if (far[j * W2 + i] !== 3) continue;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const a = i + di, b = j + dj;
        if (a >= 0 && b >= 0 && a < W2 && b < D2 && far[b * W2 + a] === pass - 1) far[j * W2 + i] = pass;
      }
    }
    for (let j = 0; j < D2; j++) for (let i = 0; i < W2; i++) {
      cornerBuf[j * W2 + i] = (vnoise(i * 0.37, j * 0.37) - 0.5) * 2 * AMP * [0.12, 0.5, 0.9, 1][far[j * W2 + i]];
    }
  };
  const cornerH = (i, j) => cornerBuf ? cornerBuf[G.U.clamp(j, 0, cornerD - 1) * cornerW + G.U.clamp(i, 0, cornerW - 1)] : 0;
  const groundAt = (gx, gz) => { // エンティティ足元の高さ(コーナー高さの双線形)
    if (!AMP) return 0;
    const tx = gx / T, tz = gz / T;
    const xi = Math.floor(tx), zi = Math.floor(tz);
    const fx = tx - xi, fz = tz - zi;
    return G.U.lerp(G.U.lerp(cornerH(xi, zi), cornerH(xi + 1, zi), fx), G.U.lerp(cornerH(xi, zi + 1), cornerH(xi + 1, zi + 1), fx), fz);
  };
  let lampList = [];  // 灯り {x, y, h, c:[r,g,b], r}
  let occ = new Map(); // 背の高い物の外形 {z, p:[[x,高さ,z]...]}(裏にいる人物を隠す判定に使う)
  let meshN = 0;      // メッシュの通し番号(影の作り直し判定)

  // ---- 頂点の詰め込み(1頂点24バイト: 位置 float3 / 色 ubyte4 / UV ushort2 / 法線 byte3+材質番号) ----
  const STRIDE = 24;
  const mkBuf = () => ({ n: 0, cap: 0, f32: null, u8: null, u16: null, i8: null });
  const room = (b, k) => {
    if ((b.n + k) * STRIDE <= b.cap) return;
    const cap = Math.max(240000, b.cap * 2), ab = new ArrayBuffer(cap), old = b.u8;
    b.f32 = new Float32Array(ab); b.u8 = new Uint8Array(ab); b.u16 = new Uint16Array(ab); b.i8 = new Int8Array(ab); b.cap = cap;
    if (old) b.u8.set(old);
  };
  const c8 = v => v <= 0 ? 0 : v >= 2 ? 255 : v * 127.5;
  const put = (b, x, y, z, r, g, bl, a, u, v, nx, ny, nz, m) => {
    const o = b.n++ * STRIDE, f = o >> 2, s = o >> 1, l = 127 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    b.f32[f] = x; b.f32[f + 1] = y; b.f32[f + 2] = z;
    b.u8[o + 12] = c8(r); b.u8[o + 13] = c8(g); b.u8[o + 14] = c8(bl); b.u8[o + 15] = a <= 0 ? 0 : a >= 1 ? 255 : a * 255;
    b.u16[s + 8] = u * 65535; b.u16[s + 9] = v * 65535;
    b.i8[o + 20] = nx * l; b.i8[o + 21] = ny * l; b.i8[o + 22] = nz * l; b.i8[o + 23] = m * 10;
  };
  const upload = (buf, bs, usage) => { // 複数の束を1本のバッファへ
    const n = bs.reduce((s, b) => s + b.n, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const all = new Uint8Array(n * STRIDE);
    let o = 0;
    for (const b of bs) if (b.n) { all.set(b.u8.subarray(0, b.n * STRIDE), o); o += b.n * STRIDE; }
    gl.bufferData(gl.ARRAY_BUFFER, all, usage || gl.STATIC_DRAW);
    return n;
  };

  // ---- 形の部品 ----
  let uvR = [0, 0, 1, 1], mc = M.PLAIN; // 現在の材質(matで切替)
  const mat = (name, m = M.SOLID) => { if (name && G.Tex && G.Tex.ok) uvR = G.Tex.uv(name); mc = m; };
  const ORDER = [0, 1, 2, 0, 2, 3];
  const UVM = [ // 0-3: 地面(左右・上下反転違い) 4: 壁
    [0, 0, 1, 0, 1, 1, 0, 1], [1, 0, 0, 0, 0, 1, 1, 1], [0, 1, 1, 1, 1, 0, 0, 0], [1, 1, 0, 1, 0, 0, 1, 0], [0, 1, 1, 1, 1, 0, 0, 0],
  ];
  // p: 4点 / c: 色1つか4つ / s: 明るさ1つか4つ / n: 法線1つか4つ / a: 不透明度(葉は揺れの重み)
  const quad = (b, p, c, s = 1, n = [0, 1, 0], a = 1, uvm = 4) => {
    room(b, 6);
    const c4 = c[0].length, n4 = n[0].length, s4 = s.length, a4 = a.length, U = UVM[uvm], du = uvR[2] - uvR[0], dv = uvR[3] - uvR[1];
    for (const i of ORDER) {
      const q = p[i], cc = c4 ? c[i] : c, sh = s4 ? s[i] : s, nn = n4 ? n[i] : n;
      put(b, q[0], q[1], q[2], cc[0] * sh, cc[1] * sh, cc[2] * sh, a4 ? a[i] : a, uvR[0] + U[i * 2] * du, uvR[1] + U[i * 2 + 1] * dv, nn[0], nn[1], nn[2], mc);
    }
  };
  const tri = (b, p, c, s = 1, n = [0, 1, 0], a = 1) => {
    room(b, 3);
    const s4 = s.length, n4 = n[0].length, a4 = a.length;
    for (let i = 0; i < 3; i++) {
      const q = p[i], sh = s4 ? s[i] : s, nn = n4 ? n[i] : n;
      put(b, q[0], q[1], q[2], c[0] * sh, c[1] * sh, c[2] * sh, a4 ? a[i] : a,
        uvR[0] + [0, 1, 0.5][i] * (uvR[2] - uvR[0]), uvR[1] + [1, 1, 0][i] * (uvR[3] - uvR[1]), nn[0], nn[1], nn[2], mc);
    }
  };
  // 箱(北面と底面は絶対に見えないので作らない)
  const box = (b, x0, x1, z0, z1, y0, y1, c, top = 1.05) => {
    quad(b, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], c, top, [0, 1, 0], 1, 0);
    quad(b, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], c, [0.72, 0.72, 1, 1], [0, 0, 1]);
    quad(b, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], c, [0.68, 0.68, 0.95, 0.95], [1, 0, 0]);
    quad(b, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], c, [0.68, 0.68, 0.95, 0.95], [-1, 0, 0]);
  };
  // 角柱・円錐(r1=0で尖る)。sは下と上の明るさ
  const prism = (b, x, z, y0, y1, r0, r1, n, c, s0 = 0.8, s1 = 1.1, rot = 0, a0 = 1, a1 = 1, up = 0.25) => {
    for (let i = 0; i < n; i++) {
      const p0 = i / n * 6.2832 + rot, p1 = (i + 1) / n * 6.2832 + rot, pm = (p0 + p1) / 2;
      if (Math.sin(pm) < -0.8) continue; // 真北を向く面は見えない
      const A = [Math.cos(p0), Math.sin(p0)], B = [Math.cos(p1), Math.sin(p1)];
      const bl = [x + A[0] * r0, y0, z + A[1] * r0], br = [x + B[0] * r0, y0, z + B[1] * r0];
      const nA = [A[0], up, A[1]], nB = [B[0], up, B[1]];
      if (r1 > 0) quad(b, [bl, br, [x + B[0] * r1, y1, z + B[1] * r1], [x + A[0] * r1, y1, z + A[1] * r1]], c, [s0, s0, s1, s1], [nA, nB, nB, nA], [a0, a0, a1, a1]);
      else tri(b, [bl, br, [x, y1, z]], c, [s0, s0, s1], [nA, nB, [Math.cos(pm) * 0.6, up + 0.4, Math.sin(pm) * 0.6]], [a0, a0, a1]);
    }
  };
  const disc = (b, x, y, z, r, n, c, s, rot = 0) => {
    for (let i = 0; i < n; i++) {
      const p0 = i / n * 6.2832 + rot, p1 = (i + 1) / n * 6.2832 + rot;
      tri(b, [[x + Math.cos(p0) * r, y, z + Math.sin(p0) * r], [x + Math.cos(p1) * r, y, z + Math.sin(p1) * r], [x, y, z]], c, s);
    }
  };
  // 丸い葉のかたまり
  const ball = (b, x, y, z, r, ry, c, n, rot, sw, lite = false) => {
    const RG = lite ? [[-0.30, 0.98, 0.58], [0.55, 0.80, 1.06]] : [[-0.45, 0.80, 0.56], [0.15, 1.0, 0.86], [0.70, 0.70, 1.12]], top = RG.length - 1; // [高さ, 半径, 明るさ]
    for (let i = 0; i < n; i++) {
      const p0 = i / n * 6.2832 + rot, p1 = (i + 1) / n * 6.2832 + rot, pm = (p0 + p1) / 2;
      const cs = [Math.cos(p0), Math.sin(p0), Math.cos(p1), Math.sin(p1)];
      const lobe = [i % n, (i + 1) % n].map(q => 0.90 + G.U.hash2(q * 7 + (x | 0), z | 0) * 0.22); // こんもりと不揃いな輪郭
      const at = (k, e) => [x + cs[e] * r * RG[k][1] * lobe[e >> 1], y + RG[k][0] * ry * (1.5 - lobe[e >> 1] * 0.5), z + cs[e + 1] * r * RG[k][1] * lobe[e >> 1]];
      const nn = (k, e) => [cs[e], RG[k][0] * 1.4 + 0.15, cs[e + 1]];
      if (Math.sin(pm) > (lite ? -0.4 : -0.75)) for (let k = 0; k < top; k++) {
        quad(b, [at(k, 0), at(k, 2), at(k + 1, 2), at(k + 1, 0)], c, [RG[k][2], RG[k][2], RG[k + 1][2], RG[k + 1][2]], [nn(k, 0), nn(k, 2), nn(k + 1, 2), nn(k + 1, 0)], sw);
      }
      tri(b, [at(top, 0), at(top, 2), [x, y + ry, z]], c, [RG[top][2], RG[top][2], 1.24], [nn(top, 0), nn(top, 2), [0, 1, 0]], sw);
    }
  };

  // ---- 植物 ----
  const BARK = [0.40, 0.29, 0.20];
  const conifer = (b, x, y, z, k, c, n = 7, cheap = false) => {
    const rot = G.U.hash2(x | 0, z | 0) * 6;
    if (!cheap) { mat('bark'); prism(b, x, z, y - 1, y + 13 * k, 3.4 * k, 2.6 * k, 5, BARK, 0.7, 0.9, rot); }
    mat('leaf', M.LEAF);
    for (const [r, y0, y1, s0, s1, w] of cheap ? [[17, 5, 34, 0.55, 0.92, 0.1], [12, 24, 52, 0.72, 1.2, 0.3]]
      : [[17, 8, 30, 0.52, 0.86, 0.1], [13.5, 20, 41, 0.62, 1.0, 0.25], [9.5, 32, 54, 0.74, 1.25, 0.45]]) {
      prism(b, x, z, y + y0 * k, y + y1 * k, r * k, 0, n, c, s0, s1, rot + r, w, w * 1.6, 0.75);
    }
  };
  const roundTree = (b, x, y, z, k, c, cheap = false) => {
    const h = G.U.hash2((x * 3) | 0, (z * 5) | 0), rot = h * 6;
    if (!cheap) { mat('bark'); prism(b, x, z, y - 1, y + 20 * k, 3.8 * k, 2.6 * k, 5, BARK, 0.7, 0.9, rot); }
    mat('leaf', M.LEAF);
    ball(b, x, y + 29 * k, z, 16 * k, 15 * k, c, 7, rot, 0.25, cheap);
    if (cheap) return;
    const a = rot + 1;
    ball(b, x + Math.cos(a) * 8 * k, y + 21 * k, z + Math.abs(Math.sin(a)) * 7 * k + 2, 9.5 * k, 8.5 * k, c.map(v => v * 0.94), 5, rot, 0.2);
    ball(b, x - Math.cos(a) * 7 * k, y + 38 * k, z + 3, 9.5 * k, 8.5 * k, c.map(v => v * 1.08), 5, rot + 1, 0.4);
  };
  const tuft = (b, x, y, z, h, c, n, seed2) => { // 草の株: 先の尖った葉を束ねる
    mat('leaf', M.LEAF);
    for (let i = 0; i < n; i++) {
      const q = G.U.hash2(seed2 + i * 13, i * 7 + (x | 0)), lean = (i / Math.max(1, n - 1) - 0.5) * h * 0.9 + (q - 0.5) * 2, hh = h * (0.7 + q * 0.5), w = 0.9 + h * 0.05;
      const bx = x + lean * 0.25, bz = z + (q - 0.5) * 3;
      tri(b, [[bx - w, y - 0.5, bz], [bx + w, y - 0.5, bz], [bx + lean, y + hh, bz - 0.5]], c, [0.75, 0.75, 1.45], [0, 1, 0.25], [0, 0, 0.9]);
    }
  };
  const flower = (b, x, y, z, c, stem, seed2) => {
    const h = 5 + G.U.hash2(seed2, 3) * 3.5;
    mat('leaf', M.LEAF);
    tri(b, [[x - 0.7, y - 0.5, z], [x + 0.7, y - 0.5, z], [x, y + h, z]], stem, [0.8, 0.8, 1], [0, 1, 0.3], [0, 0, 0.6]);
    tri(b, [[x - 3, y + 1, z + 0.4], [x, y - 0.4, z + 0.4], [x + 3, y + 1.6, z + 0.4]], stem, 1.1, [0, 1, 0.3], 0);
    mat(null, M.PLAIN);
    const r = 2.3;
    for (let k = 0; k < 2; k++) { // 花びら(四枚)+芯
      const a = 0.3 + k * 1.57, dx = Math.cos(a) * r, dz = Math.sin(a) * r;
      quad(b, [[x - dx * 1.25, y + h, z - dz * 0.7], [x + dz * 0.75, y + h + 0.5, z - dx * 0.55], [x + dx * 1.25, y + h + 0.4, z + dz * 0.7], [x - dz * 0.75, y + h, z + dx * 0.55]], c, k ? 1.12 : 0.95, [0, 1, 0.35]);
    }
    quad(b, [[x - 0.8, y + h + 0.9, z - 0.8], [x + 0.8, y + h + 0.9, z - 0.8], [x + 0.8, y + h + 0.7, z + 0.8], [x - 0.8, y + h + 0.7, z + 0.8]], [1.0, 0.82, 0.32], 1.1, [0, 1, 0.3]);
  };
  const stone = (b, x, y, z, r, h, c, seed2) => { // 転がっている石
    mat('rock');
    const rot = G.U.hash2(seed2, 9) * 6;
    prism(b, x, z, y - 1, y + h * 0.7, r, r * 0.72, 6, c, 0.72, 0.98, rot, 1, 1, 0.5);
    for (let i = 0; i < 6; i++) {
      const p0 = i / 6 * 6.2832 + rot, p1 = (i + 1) / 6 * 6.2832 + rot;
      tri(b, [[x + Math.cos(p0) * r * 0.72, y + h * 0.7, z + Math.sin(p0) * r * 0.72], [x + Math.cos(p1) * r * 0.72, y + h * 0.7, z + Math.sin(p1) * r * 0.72], [x + r * 0.1, y + h, z]], c, [1, 1, 1.12]);
    }
  };
  const crystal = (b, x, y, z, k, c, seed2) => { // 六角柱の群晶
    mat(null, M.GLOW);
    for (const [dx, dz, r, h, lx] of [[0, -2, 6, 34, 0.06], [-7.5, 3, 4.2, 20, -0.24], [7, 4, 4.6, 24, 0.24]]) {
      const H = h * k * (0.8 + G.U.hash2(seed2 + dx, 5) * 0.45), R = r * k, cx = x + dx * k, cz = z + dz * k, tip = H * 0.72;
      for (let i = 0; i < 6; i++) {
        const p0 = i * 1.0472 + dx, p1 = p0 + 1.0472, pm = p0 + 0.5236, s = 0.62 + 0.38 * ((i * 5) % 3) / 2;
        if (Math.sin(pm) < -0.8) continue;
        const A = [cx + Math.cos(p0) * R, cz + Math.sin(p0) * R], B = [cx + Math.cos(p1) * R, cz + Math.sin(p1) * R], sx = lx * tip;
        const n = [Math.cos(pm), 0.2, Math.sin(pm)];
        quad(b, [[A[0], y - 1, A[1]], [B[0], y - 1, B[1]], [B[0] + sx, y + tip, B[1]], [A[0] + sx, y + tip, A[1]]], c, [s * 0.45, s * 0.45, s, s], n);
        tri(b, [[A[0] + sx, y + tip, A[1]], [B[0] + sx, y + tip, B[1]], [cx + lx * H, y + H, cz]], c, [s * 1.1, s * 1.1, 1.5], [n[0], 0.8, n[2]]);
      }
    }
  };

  // ---- 土地ごとの見た目 ----
  // g:草地など広い地面 p:道 → [質感, 明色, 暗色]。skirt:地図の外側の作り
  const LOOK = {
    grass: { g: ['grassA', '#6f9a44', '#46752f'], p: ['dirt', '#c9a56a', '#b28f58'], tree: ['#4f8f35', '#3c7a38'], skirt: 'land', fog: '#b9d6e2' },
    forest: { g: ['grassA', '#4a8436', '#2f6529'], p: ['dirt', '#a88a5c', '#8f744c'], tree: ['#33753a', '#255f36'], skirt: 'land', fog: '#9fc4b8' },
    swamp: { g: ['grassA', '#6f7f40', '#4f6234'], p: ['dirt', '#857852', '#6c6142'], tree: ['#5f7440', '#47603c'], skirt: 'land', fog: '#a9b79a' },
    volcano: { g: ['dirt', '#5a4540', '#463633'], p: ['dirt', '#7d6257', '#6b5148'], tree: ['#5a4a3a', '#4a3c30'], skirt: 'rock', fog: '#8f6a5c' },
    ruins: { g: ['ruinfloor', '#5a6878', '#46525f'], p: ['ruinfloor', '#6a788a', '#556273'], tree: ['#3c5a50', '#30483f'], skirt: 'rock', fog: '#1c2433' },
    town: { g: ['grassA', '#74a04c', '#4c7f38'], p: ['cobble', '#c9b48e', '#a9936e'], tree: ['#5c9a3c', '#438239'], skirt: 'land', fog: '#bfd8e2' },
    indoor: { g: ['plank', '#8a6a48', '#77593c'], p: ['plank', '#9a7850', '#86673f'], tree: ['#4f8f35', '#3c7a38'], skirt: 'rock', fog: '#2a2018' },
    cave: { g: ['dirt', '#6e6477', '#544c60'], p: ['dirt', '#978aa0', '#7f7389'], tree: ['#4a6a5a', '#3a584a'], skirt: 'rock', fog: '#8d93b4' },
    moon: { g: ['grassA', '#7386b8', '#53669a'], p: ['cobble', '#aab2d4', '#8c95bc'], tree: ['#8f9fdc', '#b48fd4'], skirt: 'land', fog: '#8496cc' },
    beach: { g: ['pave', '#d9cba8', '#c9b994'], p: ['cobble', '#c4a87e', '#ab9069'], tree: ['#5f9a3c', '#417a2e'], skirt: 'sea', fog: '#bfe0ea' },
    abyss: { g: ['sand', '#4a7f92', '#2a5670'], p: ['sand', '#5d8f98', '#44747f'], tree: ['#2f6a5a', '#25574c'], skirt: 'rock', fog: '#0f3a56' },
  };
  const ZLOOK = { // 場所ごとの個性
    brenzal_town: { roof: ['#4d5f78', '#5d5668', '#446a72'], wall: '#c9bba6', stone: '#8c8790' },
    terce_town: { roof: ['#3f7f7a', '#4a7a58', '#5a6f8c'], wall: '#e6dcc4', stone: '#9a9384' },
    quinsia: { roof: ['#2f73a8', '#3a86b0', '#c0593c'], wall: '#f4efe2', stone: '#cfc6b2' },
    lunaria: { roof: ['#5a62a8', '#6e5aa8', '#4a78a8'], wall: '#e4e8f8', stone: '#9aa3c2' },
    tenkan_peak: { g: ['pave', '#8f9cc8', '#7482b2'], p: ['pave', '#b9c1de', '#9ca7ca'], skirt: 'cloud', fog: '#7f97d2' },
    kanade_arena: { g: ['pave', '#7f86b8', '#666da0'], skirt: 'cloud', fog: '#6f78b8' },
    kagami_ma: { g: ['pave', '#8e97c0', '#7780ac'], skirt: 'cloud', fog: '#8a92c4' },
    archive_layer: { g: ['ruinfloor', '#5c6690', '#48517a'], fog: '#1a2040' },
  };
  let look = LOOK.grass, fogDay = [0.72, 0.84, 0.92];
  const pickLook = () => {
    const z = G.world;
    look = Object.assign({ roof: ['#c0593c', '#b0503a', '#a8683c'], wall: '#efe2c4', stone: '#a49a8c' }, LOOK[z.zone.biome] || LOOK.grass, ZLOOK[z.zoneId]);
    fogDay = hexRGB(look.fog);
  };

  // ---- ゾーンメッシュ構築 ----
  const buildZone = () => {
    const S = G.world.S, zn = G.world.zone, grid = S.grid, tw = S.tw, th = S.th;
    pickLook();
    AMP = zn.indoor ? 0 : (zn.town ? 3 : (zn.underwater ? 6 : (zn.biome === 'ruins' ? 0 : zn.biome === 'moon' ? 5 : 10)));
    buildHeights();
    lampList = []; occ = new Map();
    const solid = mkBuf(), flat = mkBuf(), over = mkBuf(), blobs = mkBuf(); // 影を落とす物 / 地面 / 半透明 / 接地影
    const H2 = G.U.hash2, mix = (a, b, t2) => [a[0] + (b[0] - a[0]) * t2, a[1] + (b[1] - a[1]) * t2, a[2] + (b[2] - a[2]) * t2];
    const gA = hexRGB(look.g[1]), gB = hexRGB(look.g[2]), pA = hexRGB(look.p[1]), pB = hexRGB(look.p[2]);
    const tA = hexRGB(look.tree[0]), tB = hexRGB(look.tree[1]), stoneC = hexRGB(look.stone);
    const grassy = look.g[0] === 'grassA', paved = look.g[0] === 'pave' || look.g[0] === 'ruinfloor';
    const at = (i, j) => (i < 0 || j < 0 || i >= tw || j >= th) ? null : grid[j][i];
    const gateOpen = c =>
      (c === 'D' && zn.gateFlag && G.quests.flags[zn.gateFlag]) ||
      (c === 'M' && G.time.isFullMoon() && G.time.isNight());
    const sandC = hexRGB('#e6d3a0');
    const fam = c => c === '=' ? 'p' : c === 's' ? 's' : (c === 'b' || c === 'f') ? 'b' : (c === '~' || c === 'o') ? 'w' : c === '_' ? '_' : 'g';
    // 角ごとの色: ゆるやかなむらで、タイルの市松模様を出さない
    const blend = (i, j) => G.U.clamp(vnoise(i * 0.21, j * 0.21, 40) * 0.75 + vnoise(i * 0.7, j * 0.7, 80) * 0.45 - 0.1, 0, 1);
    const groundCol = (i, j) => {
      let dk = 0;
      for (let b = -1; b <= 0; b++) for (let a = -1; a <= 0; a++) { const c = at(i + a, j + b); if (c === ',' || c === 'h' || c === 'T') dk += 0.16; }
      const c = mix(gA, gB, Math.min(1, blend(i, j) * 0.85 + dk));
      const w = vnoise(i * 0.12, j * 0.12, 120) - 0.5; // 暖色寄り・寒色寄りの大きなむら
      return [c[0] * (1 + w * 0.22), c[1] * (1 + w * 0.05), c[2] * (1 - w * 0.18)];
    };
    const pathCol = (i, j) => mix(pA, pB, blend(i + 50, j));
    const tallC = c => c === null ? false : (c === '#' || c === 'w' || c === 'c' || c === '*' || c === '^' || c === 'T' || (c === 'D' && !gateOpen(c)));
    const aoAt = (i, j) => { // 高い物の足元の淡い陰
      let n = 0;
      for (let b = -1; b <= 0; b++) for (let a = -1; a <= 0; a++) { const c = at(i + a, j + b); if (tallC(c)) n += c === 'T' ? 0.5 : 1; }
      return 1 - 0.13 * Math.min(n, 2);
    };
    const nrmAt = (i, j) => [(cornerH(i - 1, j) - cornerH(i + 1, j)) / (2 * T), 1, (cornerH(i, j - 1) - cornerH(i, j + 1)) / (2 * T)];
    const ground = (tx, ty, colF, matName, dy = 0, k = 1) => {
      const x0 = tx * T, x1 = x0 + T, z0 = ty * T, z1 = z0 + T;
      mat(matName);
      quad(flat, [[x0, cornerH(tx, ty) + dy, z0], [x1, cornerH(tx + 1, ty) + dy, z0], [x1, cornerH(tx + 1, ty + 1) + dy, z1], [x0, cornerH(tx, ty + 1) + dy, z1]],
        [colF(tx, ty), colF(tx + 1, ty), colF(tx + 1, ty + 1), colF(tx, ty + 1)],
        [aoAt(tx, ty) * k, aoAt(tx + 1, ty) * k, aoAt(tx + 1, ty + 1) * k, aoAt(tx, ty + 1) * k],
        [nrmAt(tx, ty), nrmAt(tx + 1, ty), nrmAt(tx + 1, ty + 1), nrmAt(tx, ty + 1)], 1, (H2(tx, 901) > 0.5 ? 1 : 0) + (H2(902, ty) > 0.5 ? 2 : 0));
    };
    // 隣の地面が道や砂へ食い込む不揃いな縁(境目の直線を消す)。inside(i,j)=縁の色が属する側か
    const fringe = (tx, ty, inside, colF, matName, hF, k = 0.78) => {
      const e = { n: inside(tx, ty - 1), s: inside(tx, ty + 1), w: inside(tx - 1, ty), e: inside(tx + 1, ty) };
      const nw = e.n || e.w || inside(tx - 1, ty - 1), ne = e.n || e.e || inside(tx + 1, ty - 1), sw = e.s || e.w || inside(tx - 1, ty + 1), se = e.s || e.e || inside(tx + 1, ty + 1);
      if (!nw && !ne && !sw && !se) return;
      mat(matName, M.FRINGE);
      const al = [[nw, e.n, ne], [e.w, false, e.e], [sw, e.s, se]], pt = (a, b) => {
        const i = tx + a / 2, j = ty + b / 2; return [i * T, hF(i, j) + 0.05, j * T];
      };
      for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
        const q = [[a, b], [a + 1, b], [a + 1, b + 1], [a, b + 1]];
        const av = q.map(([m2, n2]) => al[n2][m2] ? k : 0);
        if (!av.some(v => v)) continue;
        const o = (a === b) ? q : [q[1], q[2], q[3], q[0]], oa = (a === b) ? av : [av[1], av[2], av[3], av[0]];
        const cols = o.map(([m2, n2]) => colF(tx + (m2 > 0 ? 1 : 0), ty + (n2 > 0 ? 1 : 0)));
        quad(over, o.map(([m2, n2]) => pt(m2, n2)), cols, 1, [0, 1, 0], oa, 0);
      }
    };
    const hMid = (i, j) => { const a = Math.floor(i), b = Math.floor(j), f = i - a, g = j - b; return G.U.lerp(G.U.lerp(cornerH(a, b), cornerH(a + 1, b), f), G.U.lerp(cornerH(a, b + 1), cornerH(a + 1, b + 1), f), g); };
    const blob = (x, z, rx, rz, a) => { // 接地影(影の計算をしない夜・屋内用)
      const y = groundAt(x, z) + 0.8, sv = uvR; uvR = [0, 0, 1, 1]; const m = mc; mc = M.BLOB;
      quad(blobs, [[x - rx, y, z - rz], [x + rx, y, z - rz], [x + rx, y, z + rz], [x - rx, y, z + rz]], [0, 0, 0], 1, [0, 1, 0], a, 0);
      uvR = sv; mc = m;
    };

    // ---- 岩山: 隣り合う岩をひとつの塊として、削れた稜線でつなぐ ----
    const ROCKC = { grass: '#8a8378', forest: '#7d7a70', swamp: '#76745e', town: '#8f8a82', cave: '#8a7f9c', moon: '#aab4d8', beach: '#b8ab90', abyss: '#3f6480', ruins: '#5a6878', volcano: '#5a4a46', indoor: '#6b5a48' };
    const rockC = hexRGB(ROCKC[zn.biome] || '#8a8378'), cliffC = hexRGB(zn.biome === 'moon' ? '#8488b4' : zn.biome === 'cave' ? '#a08c86' : '#a08a70');
    const rampart = zn.town && zn.biome !== 'moon';
    const peak = look.skirt === 'cloud';
    const rockSkirt = look.skirt === 'rock';
    const edgeT = (i, j) => i <= 0 || j <= 0 || i >= tw || j >= th;
    const rockTop = (i, j, c) => {
      if (c === '^') return 24;
      const r = vnoise(i * 0.55, j * 0.55, 7);
      if (peak && edgeT(i, j)) return 9 + r * 6;
      return (rockSkirt ? 27 : 24) + r * 16;
    };
    const crag = (tx, ty, c) => {
      const same = (i, j) => { const q = at(i, j); return q === null ? rockSkirt : q === c; };
      const colr = c === '^' ? cliffC : rockC, cu = 5;
      const top = (i, j) => {
        let ox = 0, oz = 0, n = 0;
        for (let b = -1; b <= 0; b++) for (let a = -1; a <= 0; a++) if (same(i + a, j + b)) { ox += a * 2 + 1; oz += b * 2 + 1; n++; }
        const k = n === 4 ? 0 : cu * (0.7 + H2(i * 3, j * 5) * 0.8);
        return [i * T + Math.sign(ox) * k, cornerH(i, j) + rockTop(i, j, c) - (n === 4 ? 0 : 2), j * T + Math.sign(oz) * k];
      };
      const A = top(tx, ty), B = top(tx + 1, ty), C = top(tx + 1, ty + 1), D = top(tx, ty + 1);
      const tone = (i, j) => 0.86 + vnoise(i * 0.8, j * 0.8, 33) * 0.34;
      mat('rock');
      const n1 = (i, j) => [(rockTop(i - 1, j, c) - rockTop(i + 1, j, c)) / 64, 1, (rockTop(i, j - 1, c) - rockTop(i, j + 1, c)) / 64];
      quad(solid, [A, B, C, D], c === '^' ? mix(colr, gA, 0.35) : colr, [tone(tx, ty) * 1.12, tone(tx + 1, ty) * 1.12, tone(tx + 1, ty + 1) * 1.12, tone(tx, ty + 1) * 1.12], [n1(tx, ty), n1(tx + 1, ty), n1(tx + 1, ty + 1), n1(tx, ty + 1)], 1, (tx + ty) & 3);
      if (c === '^') mat('strata'); // 登れる崖は、手がかりのある段々の岩肌
      const side = (P0, P1, i0, j0, i1, j1, nx, nz) => { // 裾と中腹の2段で面を割る
        const g0 = cornerH(i0, j0) - 3, g1 = cornerH(i1, j1) - 3;
        const m0 = [(i0 * T + P0[0]) / 2 - nx * 0.6 + nx * (H2(i0 * 7, j0 * 3) - 0.3) * 3, g0 + (P0[1] - g0) * (0.42 + H2(i0, j0 * 9) * 0.2), (j0 * T + P0[2]) / 2 + nz * (H2(i0 * 7, j0 * 3) - 0.3) * 3];
        const m1 = [(i1 * T + P1[0]) / 2 - nx * 0.6 + nx * (H2(i1 * 7, j1 * 3) - 0.3) * 3, g1 + (P1[1] - g1) * (0.42 + H2(i1, j1 * 9) * 0.2), (j1 * T + P1[2]) / 2 + nz * (H2(i1 * 7, j1 * 3) - 0.3) * 3];
        const t0 = tone(i0, j0), t1 = tone(i1, j1), jg = (H2(i0 + 3, j1 + 8) - 0.5) * 0.5;
        quad(solid, [[i0 * T, g0, j0 * T], [i1 * T, g1, j1 * T], m1, m0], colr, [0.52 * t0, 0.52 * t1, 0.86 * t1, 0.86 * t0], [nx + jg * nz, 0.15, nz + jg * nx]);
        quad(solid, [m0, m1, P1, P0], colr, [0.90 * t0, 0.90 * t1, 1.12 * t1, 1.12 * t0], [nx - jg * nz, 0.5, nz - jg * nx]);
      };
      if (!same(tx, ty + 1)) side(D, C, tx, ty + 1, tx + 1, ty + 1, 0, 1);
      if (!same(tx + 1, ty)) side(C, B, tx + 1, ty + 1, tx + 1, ty, 1, 0);
      if (!same(tx - 1, ty)) side(A, D, tx, ty, tx, ty + 1, -1, 0);
      if (c === '#' && !peak && H2(tx * 5, ty * 11) > 0.86 && zn.biome !== 'abyss' && zn.biome !== 'ruins') tuft(solid, tx * T + 16, (A[1] + C[1]) / 2 - 1, ty * T + 18, 7, grassy ? gA : mix(gA, [0.4, 0.6, 0.45], 0.5), 4, tx * 7 + ty);
    };
    // ---- 遺構の壁: 石を積んだ四角い壁。高さが崩れて不揃い ----
    const wallH = (tx, ty) => 20 + Math.floor(H2(tx * 3 + 5, ty * 7) * 4) * 5;
    const ruinWall = (tx, ty) => {
      const y = -1, h = wallH(tx, ty), x0 = tx * T, x1 = x0 + T, z0 = ty * T, z1 = z0 + T, c = mix(rockC, stoneC, 0.15), t = 0.88 + H2(tx, ty * 3) * 0.24;
      const nb = (i, j) => at(i, j) === '*' ? wallH(i, j) : at(i, j) === null ? 99 : 0;
      mat('brick');
      quad(solid, [[x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]], c, 1.12 * t, [0, 1, 0], 1, 0);
      const s = nb(tx, ty + 1), e = nb(tx + 1, ty), w = nb(tx - 1, ty);
      if (s < h) quad(solid, [[x0, s ? s : y, z1], [x1, s ? s : y, z1], [x1, h, z1], [x0, h, z1]], c, [0.55 * t, 0.55 * t, t, t], [0, 0, 1]);
      if (e < h) quad(solid, [[x1, e ? e : y, z1], [x1, e ? e : y, z0], [x1, h, z0], [x1, h, z1]], c, [0.55 * t, 0.55 * t, t, t], [1, 0, 0]);
      if (w < h) quad(solid, [[x0, w ? w : y, z0], [x0, w ? w : y, z1], [x0, h, z1], [x0, h, z0]], c, [0.55 * t, 0.55 * t, t, t], [-1, 0, 0]);
      mat(null, M.GLOW);
      if (!s && H2(tx * 9, ty) > 0.62) quad(solid, [[x0 + 14, 3, z1 + 0.4], [x0 + 18, 3, z1 + 0.4], [x0 + 18, 15, z1 + 0.4], [x0 + 14, 15, z1 + 0.4]], [0.25, 0.85, 0.78], 0.9, [0, 0, 1]);
    };
    // ---- 街を囲む石垣 ----
    const lowWall = zn.biome === 'beach', RH = lowWall ? 13 : 25;
    const rampWall = (tx, ty) => {
      const x0 = tx * T, x1 = x0 + T, z0 = ty * T, z1 = z0 + T, isW = (i, j) => at(i, j) === '#';
      const near = (i, j) => { const c = at(i, j); return c === '~' || c === 'b'; };
      const sea = near(tx, ty - 1) || near(tx + 1, ty) || near(tx - 1, ty) || (lowWall && ty > 11);
      const y = Math.min(cornerH(tx, ty), cornerH(tx + 1, ty + 1)) - (sea ? 10 : 3), h = sea ? 1.5 : cornerH(tx, ty) * 0 + RH;
      if (sea) { // 波を受ける低い石積み
        for (let k = 0; k < 3; k++) { const q = H2(tx * 3 + k, ty * 5); stone(solid, x0 + 6 + k * 10, -7, z0 + 8 + q * 16, 10 + q * 5, 9 + q * 5, stoneC.map(v => v * (0.75 + q * 0.25)), tx * 7 + k); }
        return;
      }
      const s0 = isW(tx, ty + 1) ? 0 : 1, e0 = isW(tx + 1, ty) ? 0 : 1, w0 = isW(tx - 1, ty) ? 0 : 1, n0 = isW(tx, ty - 1) ? 0 : 1;
      mat('pave');
      quad(solid, [[x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]], stoneC, 1.08, [0, 1, 0], 1, 0);
      mat('brick');
      if (s0) quad(solid, [[x0, y, z1], [x1, y, z1], [x1, h, z1], [x0, h, z1]], stoneC, [0.55, 0.55, 1, 1], [0, 0, 1]);
      if (e0) quad(solid, [[x1, y, z1], [x1, y, z0], [x1, h, z0], [x1, h, z1]], stoneC, [0.55, 0.55, 1, 1], [1, 0, 0]);
      if (w0) quad(solid, [[x0, y, z0], [x0, y, z1], [x0, h, z1], [x0, h, z0]], stoneC, [0.55, 0.55, 1, 1], [-1, 0, 0]);
      if (!lowWall) { // 胸壁
        const mer = (x, z) => box(solid, x - 4.5, x + 4.5, z - 3.5, z + 3.5, h - 0.5, h + 8, stoneC, 1.15);
        for (const o of [8, 24]) { if (s0) mer(x0 + o, z1 - 3.5); if (n0) mer(x0 + o, z0 + 3.5); if (e0) mer(x1 - 4.5, z0 + o); if (w0) mer(x0 + 4.5, z0 + o); }
      }
      // 街の出入口には門塔を立てて「ここから出られる」と分かるようにする
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => at(tx + a, ty + b) === '=' && (tx === 0 || ty === 0 || tx === tw - 1 || ty === th - 1))) {
        const cx = x0 + 16, cz = z0 + 16, rc = hexRGB(look.roof[0]);
        mat('brick'); prism(solid, cx, cz, y, h + 22, 17, 15.5, 8, stoneC, 0.7, 1.08, 0.39);
        mat('pave'); prism(solid, cx, cz, h + 22, h + 25, 18.5, 18.5, 8, stoneC, 0.8, 0.9, 0.39);
        mat('shingle'); prism(solid, cx, cz, h + 25, h + 52, 19.5, 0, 8, rc, 0.85, 1.25, 0.39, 1, 1, 0.8);
        lampList.push({ x: cx, y: cz + 20, h: h + 6, c: [1.5, 1.0, 0.5], r: 120 });
      }
    };

    // ---- 家: つながった壁タイルをまとめて一軒にする ----
    const occBox = (tx, ty, h, i = 0, y = 0) => { // 箱形の外形
      const p = [];
      for (const X of [tx * T + i, (tx + 1) * T - i]) p.push([X, y, (ty + 1) * T - i], [X, y + h, (ty + 1) * T - i], [X, y + h, ty * T + i], [X, y, ty * T + i]);
      occ.set(ty * tw + tx, { z: ty * T + 16, p });
    };
    const seen = new Set();
    const house = (tx, ty, w2, h2) => {
      const x0 = tx * T + 1, z0 = ty * T + 1, x1 = (tx + w2) * T - 1, z1 = (ty + h2) * T - 1, zm = (z0 + z1) / 2;
      const y = -2, e = 31, rise = Math.min(w2, h2) * T * 0.37, rg = e + rise, o = 6, sl = rise / (z1 - zm), hue = H2(tx * 3, ty * 5);
      const wall = hexRGB(look.wall), roof = hexRGB(look.roof[Math.floor(hue * 2.999)]);
      const shape = { z: z1, p: [] };
      for (const X of [x0, x1]) shape.p.push([X, 0, z1 + 1], [X, 0, z0], [X, e, z0], [X, e, z1 + 1]);
      for (const X of [x0 - o, x1 + o]) shape.p.push([X, e - o * sl - 3, z1 + o], [X, e - o * sl, z0 - o], [X, rg + 1.5, zm]);
      for (let j = 0; j < h2; j++) for (let i = 0; i < w2; i++) occ.set((ty + j) * tw + tx + i, shape);
      const W = (x1 - x0) / w2, D = (z1 - z0) / h2;
      mat('plaster');
      for (let i = 0; i < w2; i++) quad(solid, [[x0 + i * W, y + 7, z1], [x0 + (i + 1) * W, y + 7, z1], [x0 + (i + 1) * W, e, z1], [x0 + i * W, e, z1]], wall, [0.82, 0.82, 0.98, 0.98], [0, 0, 1]);
      for (let i = 0; i < h2; i++) for (const [X, n] of [[x1, 1], [x0, -1]]) quad(solid, [[X, y + 7, z0 + i * D], [X, y + 7, z0 + (i + 1) * D], [X, e, z0 + (i + 1) * D], [X, e, z0 + i * D]], wall, [0.82, 0.82, 0.98, 0.98], [n, 0, 0]);
      mat('gable');
      for (const [X, n] of [[x1, 1], [x0, -1]]) tri(solid, [[X, e, z0], [X, e, z1], [X, rg - 1, zm]], wall, 0.96, [n, 0, 0]);
      mat('brick'); // 石の土台
      quad(solid, [[x0 - 1.5, y, z1 + 1.5], [x1 + 1.5, y, z1 + 1.5], [x1 + 1.5, y + 8, z1 + 1.5], [x0 - 1.5, y + 8, z1 + 1.5]], stoneC, [0.6, 0.6, 0.95, 0.95], [0, 0, 1]);
      quad(solid, [[x0 - 1.5, y + 8, z1], [x1 + 1.5, y + 8, z1], [x1 + 1.5, y + 8, z1 + 1.5], [x0 - 1.5, y + 8, z1 + 1.5]], stoneC, 1.15);
      for (const [X, n] of [[x1 + 1.5, 1], [x0 - 1.5, -1]]) quad(solid, [[X, y, z0], [X, y, z1 + 1.5], [X, y + 8, z1 + 1.5], [X, y + 8, z0]], stoneC, [0.6, 0.6, 0.95, 0.95], [n, 0, 0]);
      // 屋根: 南面と北面。瓦は半タイルごとに貼る
      mat('shingle');
      const RX0 = x0 - o, RX1 = x1 + o, nx = Math.round((RX1 - RX0) / 27), stepX = (RX1 - RX0) / nx;
      for (let i = 0; i < nx; i++) for (let k = 0; k < 2; k++) {
        const a = RX0 + i * stepX, b2 = a + stepX, t0 = k / 2, t1 = (k + 1) / 2, L = z1 + o - zm;
        const ya = rg - L * t0 * sl, yb = rg - L * t1 * sl, v = 0.93 + H2(tx + i, ty * 3 + k) * 0.14, s = [(k ? 0.84 : 0.98) * v, (k ? 0.84 : 0.98) * v, (k ? 0.98 : 1.14) * v, (k ? 0.98 : 1.14) * v];
        quad(solid, [[a, yb, zm + L * t1], [b2, yb, zm + L * t1], [b2, ya, zm + L * t0], [a, ya, zm + L * t0]], roof, s, [0, 1, sl]);
        quad(solid, [[a, yb, zm - L * t1], [b2, yb, zm - L * t1], [b2, ya, zm - L * t0], [a, ya, zm - L * t0]], roof, 0.86, [0, 1, -sl]);
      }
      const ey = rg - (z1 + o - zm) * sl, dark2 = roof.map(v => v * 0.5), beam = [0.42, 0.29, 0.19];
      mat('plank');
      quad(solid, [[RX0, ey - 3, z1 + o], [RX1, ey - 3, z1 + o], [RX1, ey, z1 + o], [RX0, ey, z1 + o]], beam, 0.9, [0, 0, 1]); // 軒先
      for (const [X, n] of [[RX1, 1], [RX0, -1]]) for (const sg of [1, -1]) // 破風
        quad(solid, [[X, ey - 3, zm + sg * (z1 + o - zm)], [X, rg - 3.5, zm], [X, rg + 0.5, zm], [X, ey + 0.5, zm + sg * (z1 + o - zm)]], beam, 1, [n, 0.2, 0]);
      mat(null, M.PLAIN);
      box(solid, RX0 - 1, RX1 + 1, zm - 2.5, zm + 2.5, rg - 2, rg + 1.6, dark2, 1.5); // 棟
      // 煙突
      mat('brick'); const chx = x0 + (hue > 0.5 ? 0.2 : 0.78) * (x1 - x0);
      box(solid, chx - 5, chx + 5, zm + 6, zm + 15, rg - 14, rg + 9, stoneC.map(v => v * 0.9)); mat(null, M.PLAIN); box(solid, chx - 6, chx + 6, zm + 5, zm + 16, rg + 9, rg + 11, stoneC.map(v => v * 0.7));
      // 戸口: 石段・枠・扉・庇
      const md = tx * T + (Math.floor(w2 / 2) + 0.5) * T;
      mat('pave'); box(solid, md - 13, md + 13, z1, z1 + 9, y, y + 4, stoneC, 1.2);
      mat('plank'); quad(solid, [[md - 10, y + 3, z1 + 2], [md + 10, y + 3, z1 + 2], [md + 10, y + 27, z1 + 2], [md - 10, y + 27, z1 + 2]], beam, 0.8, [0, 0, 1]);
      quad(solid, [[md - 7.5, y + 4, z1 + 2.4], [md + 7.5, y + 4, z1 + 2.4], [md + 7.5, y + 24.5, z1 + 2.4], [md - 7.5, y + 24.5, z1 + 2.4]], mix([0.55, 0.36, 0.2], roof, 0.25), [0.85, 0.85, 1.1, 1.1], [0, 0, 1]);
      mat(null, M.GLOW); quad(solid, [[md + 4, y + 12, z1 + 2.7], [md + 5.8, y + 12, z1 + 2.7], [md + 5.8, y + 14.5, z1 + 2.7], [md + 4, y + 14.5, z1 + 2.7]], [0.95, 0.75, 0.3], 1, [0, 0, 1]);
      // 窓(昼は硝子・夜は灯り)
      const win = (cx, wd) => {
        mat(null, M.PLAIN); quad(solid, [[cx - wd - 2, y + 11, z1 + 0.5], [cx + wd + 2, y + 11, z1 + 0.5], [cx + wd + 2, y + 25, z1 + 0.5], [cx - wd - 2, y + 25, z1 + 0.5]], beam, 0.95, [0, 0, 1]);
        mat(null, M.WINDOW);
        for (const sd of [-1, 1]) for (const lv of [0, 1]) quad(solid, [[cx + (sd < 0 ? -wd : 0.6), y + 13 + lv * 5.6, z1 + 0.9], [cx + (sd < 0 ? -0.6 : wd), y + 13 + lv * 5.6, z1 + 0.9], [cx + (sd < 0 ? -0.6 : wd), y + 17.8 + lv * 5.6, z1 + 0.9], [cx + (sd < 0 ? -wd : 0.6), y + 17.8 + lv * 5.6, z1 + 0.9]], [0.34, 0.50, 0.62], [0.9, 0.9, 1.25, 1.25], [0, 0, 1]);
        mat('plank'); quad(solid, [[cx - wd - 3, y + 11, z1 + 3.2], [cx + wd + 3, y + 11, z1 + 3.2], [cx + wd + 3, y + 11, z1], [cx - wd - 3, y + 11, z1]], beam, 1.3); // 窓台
        if (grassy || lowWall) for (let k = 0; k < 3; k++) { const fx = cx + (k - 1) * 5; mat(null, M.PLAIN); quad(solid, [[fx - 2.2, y + 11, z1 + 3], [fx + 2.2, y + 11, z1 + 3], [fx + 1.8, y + 14, z1 + 2], [fx - 1.8, y + 14, z1 + 2]], hexRGB(['#ff7f8f', '#ffd35e', '#f4f0ff'][Math.floor(H2(tx + k, cx | 0) * 3)]), 1, [0, 0.6, 1]); }
      };
      for (let i = 0; i < w2; i++) { const cx = tx * T + (i + 0.5) * T; if (Math.abs(cx - md) > 8) win(cx, 5.5); }
      // 軒下の荷物
      mat('plank');
      const bx = hue > 0.5 ? x0 + 9 : x1 - 9;
      prism(solid, bx, z1 + 8, y, y + 12, 5.4, 5.4, 7, [0.52, 0.36, 0.22], 0.7, 1, 0.2); disc(solid, bx, y + 12, z1 + 8, 5.2, 7, [0.4, 0.27, 0.16], 1);
      const cr = hue > 0.5 ? x0 + 20 : x1 - 20; box(solid, cr - 4.5, cr + 4.5, z1 + 3, z1 + 12, y, y + 9, [0.62, 0.46, 0.28], 1.1);
      lampList.push({ x: md, y: z1 + 16, h: y + 26, c: [1.6, 1.08, 0.52], r: 125, glow: 1 });
      blob((x0 + x1) / 2, (z0 + z1) / 2 + 6, (x1 - x0) * 0.68, (z1 - z0) * 0.78, 0.55);
    };
    for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
      if (grid[ty][tx] !== 'w' || seen.has(ty * 999 + tx)) continue;
      let w2 = 1, h2 = 1;
      while (at(tx + w2, ty) === 'w' && !seen.has(ty * 999 + tx + w2)) w2++;
      for (; ty + h2 < th; h2++) { let all = true; for (let i = 0; i < w2; i++) if (grid[ty + h2][tx + i] !== 'w') all = false; if (!all) break; }
      for (let j = 0; j < h2; j++) for (let i = 0; i < w2; i++) seen.add((ty + j) * 999 + tx + i);
      house(tx, ty, w2, h2);
    }

    // ---- 水面と岸 ----
    const waterCol = zn.biome === 'swamp' ? ['#5f7f58', '#3d5a44'] : zn.biome === 'moon' ? ['#8fb0f0', '#4a64a8'] : zn.biome === 'beach' ? ['#5fd0d0', '#2a86b4'] : ['#5cb8c8', '#2c78ac'];
    const wA = hexRGB(waterCol[0]), wB = hexRGB(waterCol[1]);
    const isWat = c => c === '~' || c === 'b';
    const shore = (i, j) => { let n = 0; for (let b = -1; b <= 0; b++) for (let a = -1; a <= 0; a++) { const c = at(i + a, j + b); if (c !== null && !isWat(c) && c !== '#') n++; } return n; };
    const WY = -5;
    const water = (tx, ty) => {
      const x0 = tx * T, x1 = x0 + T, z0 = ty * T, z1 = z0 + T;
      const deep = (i, j) => { let d = 0; for (let b = -2; b <= 1; b++) for (let a = -2; a <= 1; a++) { const c = at(i + a, j + b); if (c === null || isWat(c) || c === '#') d++; } return d / 16; };
      const P4 = [[tx, ty], [tx + 1, ty], [tx + 1, ty + 1], [tx, ty + 1]], d4 = P4.map(p => deep(p[0], p[1])), s4 = P4.map(p => shore(p[0], p[1]));
      mat('sand');
      quad(flat, P4.map(([i, j], k) => [i * T, s4[k] ? -9 : -18, j * T]), mix(gB, zn.biome === 'beach' ? sandC : [0.45, 0.42, 0.34], 0.6), d4.map(d => 0.9 - d * 0.35), [0, 1, 0], 1, 0);
      mat('water', M.WATER);
      quad(over, P4.map(([i, j]) => [i * T, WY, j * T]), d4.map(d => mix(wA, wB, smooth(G.U.clamp((d - 0.35) * 1.6, 0, 1)))), 1, [0, 1, 0], d4.map((d, k) => s4[k] ? 0.55 : 0.70 + d * 0.22), 0);
      // 岸: 草の縁から水底への土手と、寄せる泡
      const land = (i, j) => { const c = at(i, j); return c !== null && !isWat(c) && c !== '_' && c !== ' ' && !(c === '#' && rampart); };
      const bank = (i0, j0, i1, j1, nx, nz) => { // 岸の線は不揃いに揺らし、入り江の角は丸める
        const beach = zn.biome === 'beach', ax = i1 - i0, az = j1 - j0, lc = at(tx - nx, ty - nz), sd = beach || lc === 's', pt = lc === '=';
        const c = beach ? sandC : mix(pB, [0.35, 0.27, 0.2], 0.4), lipC = sd ? () => sandC : pt ? pathCol : groundCol, lc0 = lipC(i0, j0), lc1 = lipC(i1, j1);
        const end = q => land(tx + ax * q, ty + az * q) ? 1 : land(tx + ax * q - nx, ty + az * q - nz) ? 0 : -1, e0 = end(-1), e1 = end(1), N = 4;
        const at2 = t => { // [x, 高さ, z, 張り出し]
          let o = 1 + vnoise((i0 + ax * t) * 1.7, (j0 + az * t) * 1.7, 55) * 7;
          for (const [e, d] of [[e0, t], [e1, 1 - t]]) { if (e < 0) o *= smooth(Math.min(1, d * 2)); else if (e > 0 && d < 0.5) o += 9 * (1 - 2 * d) * (1 - 2 * d); }
          return [(i0 + ax * t) * T, hMid(i0 + ax * t, j0 + az * t), (j0 + az * t) * T, o];
        };
        for (let k = 0; k < N; k++) {
          const A = at2(k / N), B = at2((k + 1) / N), P = (V, o, y) => [V[0] + nx * o, y, V[2] + nz * o], cA = mix(lc0, lc1, k / N), cB = mix(lc0, lc1, (k + 1) / N);
          mat(sd ? 'sand' : pt ? look.p[0] : look.g[0]);
          quad(flat, [[A[0], A[1], A[2]], [B[0], B[1], B[2]], P(B, B[3], B[1] - 0.6), P(A, A[3], A[1] - 0.6)], [cA, cB, cB, cA], [1, 1, 0.94, 0.94], [[0, 1, 0], [0, 1, 0], [nx * 0.5, 1, nz * 0.5], [nx * 0.5, 1, nz * 0.5]], 1, 0);
          mat(beach ? 'sand' : 'dirt');
          quad(solid, [P(A, A[3] + 5, -10), P(B, B[3] + 5, -10), P(B, B[3], B[1] - 0.6), P(A, A[3], A[1] - 0.6)], c, [0.5, 0.5, 0.95, 0.95], [nx, 0.7, nz]);
          mat(null, M.FOAM);
          quad(over, [P(A, A[3] + 2, WY + 0.7), P(B, B[3] + 2, WY + 0.7), P(B, B[3] + 10, WY + 0.7), P(A, A[3] + 10, WY + 0.7)], [0.92, 0.97, 1], 1, [0, 1, 0], [0.75, 0.75, 0.05, 0.05], 0);
        }
      };
      if (land(tx, ty - 1)) bank(tx, ty, tx + 1, ty, 0, 1);
      if (land(tx, ty + 1)) bank(tx, ty + 1, tx + 1, ty + 1, 0, -1);
      if (land(tx - 1, ty)) bank(tx, ty, tx, ty + 1, 1, 0);
      if (land(tx + 1, ty)) bank(tx + 1, ty, tx + 1, ty + 1, -1, 0);
      // 岸辺の葦・睡蓮
      const h = H2(tx * 5 + 1, ty * 3 + 7);
      if (zn.biome !== 'beach' && zn.biome !== 'moon' && s4.some(v => v) && h > 0.45) tuft(solid, x0 + 6 + h * 18, -8, z0 + 8 + ((h * 37) % 1) * 16, 15, mix(gA, [0.75, 0.75, 0.35], 0.35), 5, tx * 3 + ty);
      else if (zn.biome !== 'beach' && h < 0.22) { mat('leaf', M.PLAIN); disc(solid, x0 + 8 + h * 60, WY + 1.4, z0 + 16, 4.5, 7, mix(gA, [0.3, 0.6, 0.3], 0.5), 1.05, h * 9); }
    };

    // ---- タイルを1枚ずつ組む ----
    const FL = ['#ff8fa3', '#ffd75e', '#c9a0ff', '#ffffff', '#ff9f5e'], bladeC = grassy ? gA : mix(gA, [0.42, 0.55, 0.36], 0.6);
    const southT = ty => zn.biome !== 'forest' || ty < th - 2;
    for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
      const c = grid[ty][tx], x0 = tx * T, z0 = ty * T, x1 = x0 + T, z1 = z0 + T, cx = x0 + 16, cz = z0 + 16;
      const h = H2(tx, ty), h2 = H2(tx * 3 + 1, ty * 7 + 2), hAvg = (cornerH(tx, ty) + cornerH(tx + 1, ty) + cornerH(tx + 1, ty + 1) + cornerH(tx, ty + 1)) / 4;
      const isG = (i, j) => { const q = at(i, j); return q !== null && fam(q) === 'g'; };
      if (c === '~') { water(tx, ty); continue; }
      if (c === '_') { // 奈落: 底へ落ちる断崖。空の上では雲海
        const CY = -40;
        if (peak) { mat(null, M.CLOUD); quad(flat, [[x0, CY, z0], [x1, CY, z0], [x1, CY, z1], [x0, CY, z1]], [0.9, 0.94, 1], 1); }
        else { mat('rock'); quad(flat, [[x0, -70, z0], [x1, -70, z0], [x1, -70, z1], [x0, -70, z1]], [0.05, 0.05, 0.09], 1, [0, 1, 0], 1, 0); }
        const drop = (i0, j0, i1, j1, nx, nz) => { mat('rock'); const lo = peak ? CY - 2 : -70, k = peak ? 0.55 : 0.05;
          quad(flat, [[i0 * T, lo, j0 * T], [i1 * T, lo, j1 * T], [i1 * T, cornerH(i1, j1), j1 * T], [i0 * T, cornerH(i0, j0), j0 * T]], rockC, [k, k, 0.95, 0.95], [nx, 0.3, nz]); };
        const rim = (i, j) => { const q = at(i, j); return q !== null && q !== '_'; };
        if (rim(tx, ty - 1)) drop(tx, ty, tx + 1, ty, 0, 1);
        if (rim(tx - 1, ty)) drop(tx, ty, tx, ty + 1, 1, 0);
        if (rim(tx + 1, ty)) drop(tx + 1, ty, tx + 1, ty + 1, -1, 0);
        continue;
      }
      if (c === 'l') { mat('lava', M.LAVA); quad(flat, [[x0, -3, z0], [x1, -3, z0], [x1, -3, z1], [x0, -3, z1]], [1.7, 0.62, 0.16], 1, [0, 1, 0], 1, 0); continue; }
      if (c === 'w') continue;
      if (c === '#' || c === '^') { if (c === '#' && rampart) { ground(tx, ty, groundCol, look.g[0]); rampWall(tx, ty); } else crag(tx, ty, c); occBox(tx, ty, c === '#' && rampart ? RH : rockTop(tx, ty, c), 2, hAvg); blob(cx, cz + 5, 26, 24, 0.4); continue; }
      if (c === '*') { ruinWall(tx, ty); occBox(tx, ty, wallH(tx, ty)); blob(cx, cz + 6, 26, 24, 0.45); continue; }

      if (c === 'b' || c === 'f') { // 板張りの橋・桟橋
        const over2 = isWat(at(tx, ty - 1)) || isWat(at(tx, ty + 1)) || isWat(at(tx - 1, ty)) || isWat(at(tx + 1, ty)), wc = [0.72, 0.53, 0.35];
        if (over2) water(tx, ty);
        mat('plank');
        const vert = at(tx, ty - 1) === 'b' || at(tx, ty + 1) === 'b';
        quad(solid, vert ? [[x0, 1.5, z0], [x1, 1.5, z0], [x1, 1.5, z1], [x0, 1.5, z1]] : [[x0, 1.5, z1], [x0, 1.5, z0], [x1, 1.5, z0], [x1, 1.5, z1]], wc, 0.95 + h * 0.12, [0, 1, 0], 1, 0);
        const edge = (i, j) => at(i, j) === '~';
        if (edge(tx, ty + 1)) quad(solid, [[x0, -3, z1], [x1, -3, z1], [x1, 1.5, z1], [x0, 1.5, z1]], wc, 0.62, [0, 0, 1]);
        const post = (px, pz) => { prism(solid, px, pz, -12, 11, 2, 1.8, 5, [0.5, 0.35, 0.22], 0.6, 1.1, 0.3); disc(solid, px, 11, pz, 1.9, 5, wc, 1.2, 0.3); };
        if (edge(tx - 1, ty) && ty % 2 === 0) post(x0 + 2, z0 + 4);
        if (edge(tx + 1, ty) && ty % 2 === 0) post(x1 - 2, z0 + 4);
        if (edge(tx, ty - 1) && tx % 2 === 0) post(x0 + 4, z0 + 2);
        if (edge(tx, ty + 1) && tx % 2 === 0) post(x0 + 4, z1 - 2);
        continue;
      }

      // 地面
      if (c === '=') {
        ground(tx, ty, pathCol, look.p[0]);
        fringe(tx, ty, isG, groundCol, look.g[0], hMid, zn.biome === 'cave' ? 0.62 : 0.78);
        if (look.p[0] === 'dirt' && h > 0.7) stone(solid, x0 + 5 + h2 * 22, hAvg, z0 + 5 + h * 20, 1.6 + h2 * 1.4, 1.8, mix(pA, [0.6, 0.58, 0.54], 0.6), tx + ty);
      } else if (c === 's') {
        ground(tx, ty, () => sandC, 'sand');
        fringe(tx, ty, (i, j) => { const q = at(i, j); return q !== null && fam(q) === 'g' && q !== '#'; }, groundCol, look.g[0], hMid, 0.7);
        if (h > 0.8) { mat(null, M.PLAIN); disc(solid, x0 + 6 + h2 * 20, 0.8, z0 + 8 + h * 12, 1.8, 5, hexRGB(['#ffd9c9', '#fff4e0', '#ffb8a8'][Math.floor(h2 * 3)]), 1.1); }
      } else if (c === 'r' || c === 'g') {
        ground(tx, ty, groundCol, look.g[0]);
        if (c === 'g') { // 床を走る光の線
          mat(null, M.GLOW);
          const gl2 = (i, j) => at(i, j) === 'g', q = (a, b2, d2, e2) => quad(flat, [[a, hAvg + 0.6, b2], [d2, hAvg + 0.6, b2], [d2, hAvg + 0.6, e2], [a, hAvg + 0.6, e2]], zn.biome === 'moon' ? [0.62, 0.70, 1.0] : [0.22, 0.78, 0.72], 1, [0, 1, 0], 1, 0);
          const N = gl2(tx, ty - 1), S2 = gl2(tx, ty + 1), W2 = gl2(tx - 1, ty), E = gl2(tx + 1, ty), full = N && S2 && W2 && E;
          if (!full) {
            if (N || S2) q(cx - 1.6, N ? z0 : cz - 1.6, cx + 1.6, S2 ? z1 : cz + 1.6);
            if (W2 || E) q(W2 ? x0 : cx - 1.6, cz - 1.6, E ? x1 : cx + 1.6, cz + 1.6);
            if (!N && !S2 && !W2 && !E) q(cx - 5, cz - 5, cx + 5, cz + 5);
          } else if ((tx + ty) % 2 === 0) q(cx - 2.6, cz - 2.6, cx + 2.6, cz + 2.6);
        }
        if (zn.biome === 'ruins' && c === 'r' && h > 0.93) stone(solid, cx - 6 + h2 * 12, 0, cz, 5 + h2 * 4, 5 + h2 * 5, rockC, tx * 3 + ty);
      } else { ground(tx, ty, groundCol, look.g[0]); }

      if (c === 'T') { // 木: 樹種・大きさ・色を1本ずつ変える。手前(南端)は背を低くして足元を隠さない
        const kd = zn.biome === 'town' ? 0.75 : zn.biome === 'grass' ? 0.35 : zn.biome === 'forest' ? 0.16 : zn.biome === 'moon' ? 1 : 0.45;
        const low = ty >= th - 2 ? 0.66 : 1, k = (0.88 + h2 * 0.30) * low, tc = mix(tA, tB, h).map(v => v * (0.88 + h2 * 0.3));
        const ox = cx + (h - 0.5) * 13, oz = cz + (H2(tx * 13, ty * 17) - 0.5) * 11;
        const inner = at(tx, ty + 1) === 'T' && at(tx, ty - 1) === 'T' && at(tx - 1, ty) === 'T' && at(tx + 1, ty) === 'T';
        if (H2(tx * 11, ty * 5) < kd) roundTree(solid, ox, hAvg, oz, k, tc, inner); else conifer(solid, ox, hAvg, oz, k, tc, inner ? 5 : 7, inner);
        { const cone = !(H2(tx * 11, ty * 5) < kd), p = cone ? [[ox - 16 * k, hAvg + 10 * k, oz + 3], [ox + 16 * k, hAvg + 10 * k, oz + 3], [ox - 7 * k, hAvg + 34 * k, oz], [ox + 7 * k, hAvg + 34 * k, oz], [ox, hAvg + 53 * k, oz]] : [];
          if (!cone) for (let q = 0; q < 9; q++) p.push([ox + Math.cos(q * 0.698) * 15 * k, hAvg + (29 + Math.sin(q * 0.698) * 16) * k, oz + 2]);
          occ.set(ty * tw + tx, { z: oz, p }); }
        blob(cx + 3, cz + 5, 21, 17, 0.5);
        continue;
      }
      if (c === 'c') {
        const cc = zn.biome === 'abyss' ? hexRGB(['#ff8f9a', '#ffb27a', '#8fe0ff', '#d79cff'][Math.floor(h * 4)]) : zn.mood === 'boss' ? hexRGB(h > 0.5 ? '#a9b4ff' : '#d0a8ff') : hexRGB(h > 0.35 ? '#7fd8ff' : '#a8b8ff');
        stone(solid, cx, hAvg, cz + 2, 12, 5, rockC.map(v => v * 0.8), tx + ty * 3);
        crystal(solid, cx, hAvg + 2, cz, 0.86 + h2 * 0.36, cc, tx * 7 + ty);
        occ.set(ty * tw + tx, { z: cz, p: [[cx - 12, hAvg, cz + 6], [cx + 12, hAvg, cz + 6], [cx - 11, hAvg + 18, cz], [cx + 11, hAvg + 20, cz], [cx, hAvg + 33, cz]] });
        blob(cx, cz + 4, 20, 15, 0.4);
        continue;
      }
      if (c === 'o') { // 気泡孔
        stone(solid, cx, hAvg, cz, 9, 5, rockC, tx + ty);
        mat(null, M.GLOW); disc(solid, cx + 0.9, hAvg + 5.4, cz, 4, 8, [0.62, 0.88, 1.0], 1.1);
        continue;
      }
      if (c === 'D') { // 封じられた門
        if (!gateOpen(c)) {
          occBox(tx, ty, 36, 4); mat('brick'); box(solid, x0 + 5, x1 - 5, z0, z1, -1, 36, rockC.map(v => v * 0.9));
          mat(null, M.GLOW);
          for (const X of [x0 + 4.6, x1 - 4.6]) quad(solid, [[X, 6, z0 + 10], [X, 6, z0 + 14], [X, 30, z0 + 14], [X, 30, z0 + 10]], [0.95, 0.5, 0.25], 1, [X < cx ? -1 : 1, 0, 0]);
          quad(solid, [[cx - 3, 36.5, z0], [cx + 3, 36.5, z0], [cx + 3, 36.5, z1], [cx - 3, 36.5, z1]], [0.95, 0.5, 0.25], 1);
        } else { mat(null, M.GLOW); quad(flat, [[cx - 2, 0.6, z0], [cx + 2, 0.6, z0], [cx + 2, 0.6, z1], [cx - 2, 0.6, z1]], [0.25, 0.85, 0.75], 1); }
        continue;
      }
      if (c === 'M') { // 月門: 石のアーチ。満月の夜だけ光の膜が張る
        const mC = [0.72, 0.76, 0.95];
        mat('brick');
        for (const s of [-1, 1]) { prism(solid, cx + s * 20, cz, hAvg - 1, hAvg + 44, 6, 5, 6, mC, 0.6, 1.05, 0.5); box(solid, cx + s * 20 - 8, cx + s * 20 + 8, cz - 8, cz + 8, hAvg - 1, hAvg + 5, mC); }
        for (let i = 0; i < 8; i++) { const a0 = i / 8 * Math.PI, a1 = (i + 1) / 8 * Math.PI, R0 = 15, R1 = 25, y0 = hAvg + 42;
          quad(solid, [[cx - Math.cos(a0) * R0, y0 + Math.sin(a0) * R0, cz + 5], [cx - Math.cos(a1) * R0, y0 + Math.sin(a1) * R0, cz + 5], [cx - Math.cos(a1) * R1, y0 + Math.sin(a1) * R1, cz + 5], [cx - Math.cos(a0) * R1, y0 + Math.sin(a0) * R1, cz + 5]], mC, 1, [0, 0.2, 1]);
          quad(solid, [[cx - Math.cos(a0) * R1, y0 + Math.sin(a0) * R1, cz + 5], [cx - Math.cos(a1) * R1, y0 + Math.sin(a1) * R1, cz + 5], [cx - Math.cos(a1) * R1, y0 + Math.sin(a1) * R1, cz - 5], [cx - Math.cos(a0) * R1, y0 + Math.sin(a0) * R1, cz - 5]], mC, 1.15, [-Math.cos(a0), Math.sin(a0), 0]); }
        mat(null, M.GLOW);
        const open = gateOpen(c);
        for (let i = 0; i < 10; i++) { const a0 = i / 10 * 6.2832, a1 = (i + 1) / 10 * 6.2832; tri(solid, [[cx + Math.cos(a0) * 15, hAvg + 40 + Math.sin(a0) * (a0 > 3.14 ? 40 : 15), cz], [cx + Math.cos(a1) * 15, hAvg + 40 + Math.sin(a1) * (a1 > 3.15 ? 40 : 15), cz], [cx, hAvg + 32, cz]], open ? [0.95, 0.98, 1.5] : [0.16, 0.18, 0.32], [0.8, 0.8, open ? 1.3 : 0.6], [0, 0, 1]); }
        lampList.push({ x: cx, y: cz + 16, h: hAvg + 30, c: open ? [0.9, 1.0, 1.7] : [0.25, 0.3, 0.55], r: 150, glow: open ? 2 : 0, gc: 1 });
        continue;
      }

      // 草・花・小石で地面に息を吹き込む
      const near = (k) => [x0 + 4 + ((h * 91 + k * 17.3) % 24), z0 + 4 + ((h2 * 57 + k * 11.9) % 24)];
      if (c === 'h') { // 草むら(歩みが遅くなる場所なので背を高く)
        const sea = zn.biome === 'abyss', bc = sea ? hexRGB('#3f9a7a') : mix(gA, gB, 0.4);
        for (let k = 0; k < 5; k++) { const [a, b2] = near(k * 1.3); tuft(solid, a, hAvg, b2, (sea ? 22 : 13) + ((h * 31 + k) % 1) * 5, bc.map(v => v * (0.92 + ((h2 * 13 + k * 0.37) % 1) * 0.22)), sea ? 3 : 4, tx * 5 + k); }
      } else if (c === 'F') {
        const f = Math.floor(h * 4.999), n = 3 + Math.floor(h2 * 2.5);
        for (let k = 0; k < n; k++) { const [a, b2] = near(k * 2.1); flower(solid, a, groundAt(a, b2), b2, hexRGB(zn.biome === 'moon' ? ['#dfe6ff', '#c8b4ff', '#a8d0ff', '#fff4d0', '#ffd0ec'][(f + k % 2) % 5] : FL[(f + (k === 2 ? 1 : 0)) % 5]), bladeC, tx * 3 + k); }
      } else if ((c === '.' || c === ',') && grassy) {
        const n = c === ',' ? 3 : h > 0.42 ? 1 : 0;
        for (let k = 0; k < n; k++) { const [a, b2] = near(k * 1.7); tuft(solid, a, groundAt(a, b2), b2, 5 + ((h * 53 + k) % 1) * 3.5, mix(gA, gB, 0.25 + h2 * 0.4), 3, tx * 5 + ty + k); }
        if (h2 > 0.965) { const [a, b2] = near(3); stone(solid, a, groundAt(a, b2), b2, 4 + h * 3, 4 + h * 3, rockC, tx * 3 + ty); }
        else if (h2 < 0.035 && zn.biome !== 'moon') { const [a, b2] = near(5); flower(solid, a, groundAt(a, b2), b2, hexRGB(FL[Math.floor(h * 4.99)]), bladeC, tx + ty * 3); }
        else if (zn.biome === 'forest' && h2 > 0.93) { const [a, b2] = near(4), y = groundAt(a, b2); mat(null, M.PLAIN); prism(solid, a, b2, y, y + 4, 1.1, 1, 5, [0.95, 0.9, 0.8], 0.8, 1); prism(solid, a, b2, y + 3.4, y + 6.4, 3.4, 0, 7, [0.86, 0.26, 0.2], 0.8, 1.2, 0, 1, 1, 0.8); }
      } else if (zn.biome === 'cave' || zn.biome === 'abyss') {
        if (h2 > 0.90) { const [a, b2] = near(2); stone(solid, a, groundAt(a, b2), b2, 3 + h * 5, 3 + h * 5, rockC, tx * 3 + ty); }
        else if (c === ',' || h2 < 0.05) { const [a, b2] = near(1), y = groundAt(a, b2); if (zn.biome === 'cave') crystal(solid, a, y, b2, 0.26 + h * 0.14, hexRGB('#7fd8ff'), tx + ty); else if (c === ',') tuft(solid, a, y, b2, 10, hexRGB('#3f9a8a'), 3, tx + ty); }
      } else if (zn.biome === 'beach' && c === '.' && h2 > 0.975) { // 港の樽と木箱
        mat('plank'); prism(solid, cx, cz, -1, 11, 5, 5, 7, [0.52, 0.36, 0.22], 0.7, 1); disc(solid, cx, 11, cz, 4.8, 7, [0.4, 0.27, 0.16], 1.1);
      }
      // 街灯: 道に沿った草地側へ等間隔に立てる
      if (zn.town && c === '.' && at(tx, ty + 1) === '=' && at(tx + 1, ty + 1) === '=' && at(tx - 1, ty + 1) === '=' && tx % 5 === 2 && at(tx, ty - 1) !== 'w') {
        const px = cx, pz = z1 - 6, y = hAvg, ic = [0.24, 0.24, 0.30];
        mat(null, M.PLAIN);
        prism(solid, px, pz, y - 1, y + 4, 4, 3, 6, ic, 0.7, 1.1); prism(solid, px, pz, y + 4, y + 32, 1.5, 1.2, 5, ic, 0.8, 1.2);
        prism(solid, px, pz, y + 32, y + 34, 4.2, 4.2, 6, ic, 0.9, 1.1); prism(solid, px, pz, y + 41, y + 47, 5.6, 0, 6, ic, 1, 1.5, 0, 1, 1, 0.8);
        mat(null, M.WINDOW); prism(solid, px, pz, y + 34, y + 41, 3.2, 3.8, 6, [0.85, 0.80, 0.62], 0.9, 1.05);
        lampList.push({ x: px, y: pz + 3, h: y + 38, c: [1.5, 1.05, 0.55], r: 130, glow: 1 });
      }
    }

    // ---- 焚き火の灯り ----
    for (const p of zn.props || []) if (p.type === 'rest') lampList.push({ x: p.x * T + 16, y: p.y * T + 16, h: groundAt(p.x * T + 16, p.y * T + 16) + 14, c: [1.8, 0.95, 0.35], r: 135, glow: 1, gc: 2, fl: 1 });

    // ---- ボス専用アリーナの装飾(篝火・柱・発光魔法陣) ----
    if (zn.mood === 'boss') {
      const theme = zn.biome === 'ruins' ? [0.35, 0.95, 0.85] : zn.biome === 'abyss' ? [0.35, 0.7, 1.0] : zn.biome === 'moon' ? [0.78, 0.7, 1.0] : [1.0, 0.55, 0.2];
      for (const [bx, bz] of [[4, 4], [tw - 5, 4], [4, th - 5], [tw - 5, th - 5]]) {
        const cc = at(bx, bz);
        if (cc === null || tallC(cc) || cc === '~' || cc === '_') continue;
        const x = bx * T + 16, z = bz * T + 16, y = groundAt(x, z);
        mat('brick'); prism(solid, x, z, y - 1, y + 5, 10, 8.5, 8, rockC, 0.7, 1.05, 0.4); disc(solid, x, y + 5, z, 8.5, 8, rockC, 1.1, 0.4);
        prism(solid, x, z, y + 5, y + 27, 4.2, 3.4, 6, rockC, 0.8, 1.05); prism(solid, x, z, y + 27, y + 33, 4, 8, 8, rockC.map(v => v * 0.8), 0.8, 1.1);
        mat(null, M.GLOW); prism(solid, x, z, y + 32, y + 48, 5.5, 0, 6, theme.map(v => v * 1.35), 1.1, 0.8, 0.3); disc(solid, x, y + 32.6, z, 7, 8, theme.map(v => v * 1.3), 1);
        lampList.push({ x, y: z, h: y + 38, c: theme.map(v => v * 1.6), r: 190, glow: 1, gc: zn.biome === 'ruins' ? 3 : 1, fl: 1 });
        blob(x, z + 4, 15, 12, 0.5);
      }
      // 中央の魔法陣(ボス出現地点): 二重の環と放射の線
      const cxw = tw * T / 2, czw = th * T / 2;
      mat(null, M.GLOW);
      const ring = (R1, R2, n, c, gap) => { for (let i = 0; i < n; i++) { if (gap && i % gap === 0) continue; const a0 = i / n * 6.2832, a1 = (i + 1) / n * 6.2832, P = (a, r) => { const x = cxw + Math.cos(a) * r, z = czw + Math.sin(a) * r; return [x, groundAt(x, z) + 0.9, z]; };
        quad(flat, [P(a0, R1), P(a1, R1), P(a1, R2), P(a0, R2)], c, 1, [0, 1, 0], 1, 0); } };
      ring(96, 99, 40, theme.map(v => v * 0.8)); ring(84, 85.6, 36, theme.map(v => v * 0.6), 4); ring(40, 41.8, 20, theme.map(v => v * 0.6), 5);
    }

    // ---- 地図の外側: 地面・道・森・海・雲海を続けて「虚無」を見せない ----
    {
      const span = n => { const a = []; for (const d of [24, 19, 15, 12, 9, 7, 5, 4, 3, 2, 1]) a.push(-d); for (let i = 0; i <= n; i++) a.push(i); for (const d of [1, 2, 3, 4, 5, 7, 9, 12, 15, 19, 24]) a.push(n + d); return a; };
      // 主人公が地図のどこに立っても画面に入らない外側は作らない(画面の縦横比で決まる)
      const D1 = DIST * G.U.clamp(1.1 / viewA, 1, 1.45), seen = (x, z, r) => {
        const north = -z, south = z - th * T, side = Math.max(-x, x - tw * T);
        return north < D1 * 1.38 + r && south < D1 * 0.50 + r && side < Math.tan(FOVY / 2) * viewA * Math.min(D1 * 1.9, D1 + (th * T - z) * 0.66 + 40) + r;
      };
      const XS = span(tw), ZS = span(th).filter(v => v >= -21 && v <= th + 9), kind = look.skirt;
      const exits = (zn.exits || []).filter(e => e.x === 0 || e.y === 0 || e.x + e.w === tw || e.y + e.h === th).map(e => {
        const hor = e.w === 1 && (e.x === 0 || e.x === tw - 1); // 東西へ抜ける道か
        return { hor, neg: hor ? e.x === 0 : e.y === 0, a: hor ? e.y : e.x, b: hor ? e.y + e.h : e.x + e.w };
      });
      const roadD = (i, j) => { // 出口の道からの横方向の距離(タイル)。道の延長線上に無ければ99
        let d = 99;
        for (const e of exits) { const along = e.hor ? (e.neg ? -i : i - tw) : (e.neg ? -j : j - th), v = e.hor ? j : i; if (along >= -0.01) d = Math.min(d, Math.max(e.a - v, v - e.b, 0)); }
        return d;
      };
      const outD = (i, j) => Math.max(0, -i, i - tw, -j, j - th);
      const isSea = (i, j) => kind === 'sea' && j >= 11.99;
      const hh = (i, j) => {
        const d = outD(i, j), c0 = cornerH(Math.round(G.U.clamp(i, 0, tw)), Math.round(G.U.clamp(j, 0, th))), rd = Math.min(1, roadD(i, j) / 3);
        if (kind === 'rock') { const t0 = rockTop(i, j, '#') + (zn.biome === 'ruins' ? -6 : 0), wall = (j > th ? 0.5 : 1); return c0 + (t0 + Math.min(d, 8) * (2 + vnoise(i * 0.3, j * 0.3, 60) * 7) * wall) * smooth(rd); }
        const south = j > th ? 0.12 : 1;
        return c0 * Math.max(0, 1 - d / 4) + 44 * smooth(Math.min(1, d / 14)) * (0.3 + vnoise(i * 0.16, j * 0.16, 60) * 1.1) * south * smooth(rd);
      };
      const gnd = (i, j) => { const c = groundCol(Math.round(i), Math.round(j)), v = aoAt(Math.round(G.U.clamp(i, 0, tw)), Math.round(G.U.clamp(j, 0, th))) - Math.min(0.12, outD(i, j) * 0.02); return c.map(q => q * v); };
      const rk = (i, j) => rockC.map(v => v * (0.80 + vnoise(i * 0.8, j * 0.8, 33) * 0.34));
      for (let b = 0; b < ZS.length - 1; b++) for (let a = 0; a < XS.length - 1; a++) {
        const i0 = XS[a], i1 = XS[a + 1], j0 = ZS[b], j1 = ZS[b + 1];
        if (i0 >= 0 && i1 <= tw && j0 >= 0 && j1 <= th) continue;
        if (kind !== 'cloud' && !seen(G.U.clamp(tw * T / 2, i0 * T, i1 * T), j0 * T, 40) && !seen(G.U.clamp(tw * T / 2, i0 * T, i1 * T), j1 * T, 40)) continue;
        const P4 = [[i0, j0], [i1, j0], [i1, j1], [i0, j1]], mi = (i0 + i1) / 2, mj = (j0 + j1) / 2, road = roadD(mi, mj) === 0;
        if (kind === 'cloud') { mat(null, M.CLOUD); quad(flat, P4.map(([i, j]) => [i * T, -40, j * T]), [0.9, 0.94, 1], 1);
          if (i1 - i0 < 2 && Math.abs(i1 - i0) && outD(mi, mj) < 1) { mat('rock'); // 足場の岩肌が雲へ沈む
            const lo = (i, j) => { const o = outD(i, j); return [i * T, o ? -42 : cornerH(G.U.clamp(i, 0, tw), G.U.clamp(j, 0, th)) + (zn.biome === 'moon' && zn.mood === 'boss' ? -1 : 0), j * T]; };
            quad(flat, P4.map(([i, j]) => lo(i, j)), rockC, P4.map(([i, j]) => outD(i, j) ? 0.6 : 0.95), [mi < 0 ? -1 : mi > tw ? 1 : 0, 0.5, mj > th ? 1 : 0.2], 1, 0); }
          continue; }
        if (isSea(mi, mj)) { mat('water', M.WATER); quad(flat, P4.map(([i, j]) => [i * T, WY - 0.4, j * T]), P4.map(([i, j]) => mix(wA, wB, Math.min(1, 0.55 + outD(i, j) * 0.08))), 0.9, [0, 1, 0], 1, 0); continue; }
        const nr = P4.map(([i, j]) => [(hh(i - 1, j) - hh(i + 1, j)) / 64, 1, (hh(i, j - 1) - hh(i, j + 1)) / 64]);
        const P3 = P4.map(([i, j]) => [i * T, isSea(i, j) && kind === 'sea' && outD(i, j) ? -8 : hh(i, j), j * T]), sz = i1 - i0;
        if (road) {
          mat(look.p[0]); quad(flat, P3, P4.map(([i, j]) => pathCol(Math.round(i), Math.round(j))), 1, nr, 1, 0);
          if (sz <= 1 && j1 - j0 <= 1 || outD(mi, mj) < 12) { // 道の両脇も草で馴染ませる
            const e = [[mi, j0 - 0.5], [i1 + 0.5, mj], [mi, j1 + 0.5], [i0 - 0.5, mj]].map(([p, q]) => roadD(p, q) > 0 && outD(p, q) > 0);
            mat(look.g[0], M.FRINGE);
            const ed = (k, p, q) => { // 辺p-qから内側へ16pxぶん
              if (!e[k]) return;
              const A = P3[p], B = P3[q], iq = P3[(q + 1) % 4], ip = P3[(p + 3) % 4], t = Math.min(0.5, 16 / Math.max(1, Math.hypot(iq[0] - B[0], iq[2] - B[2])));
              const L2 = (u, v, k2) => [u[0] + (v[0] - u[0]) * k2, u[1] + (v[1] - u[1]) * k2 + 0.05, u[2] + (v[2] - u[2]) * k2];
              quad(over, [L2(A, ip, 0), L2(B, iq, 0), L2(B, iq, t), L2(A, ip, t)], kind === 'rock' ? rk(mi, mj) : gnd(mi, mj), 1, [0, 1, 0], [0.78, 0.78, 0, 0], 0);
            };
            ed(0, 0, 1); ed(1, 1, 2); ed(2, 2, 3); ed(3, 3, 0);
          }
          continue;
        }
        if (kind === 'rock') { mat('rock'); quad(flat, P3, P4.map(([i, j]) => rk(i, j)), 1.1, nr, 1, (a + b) & 3); continue; }
        mat(grassy || kind === 'sea' || rampart ? 'grassA' : look.g[0]);
        const lawn = kind === 'sea' ? hexRGB('#7aa050') : null;
        quad(flat, P3, P4.map(([i, j]) => lawn ? lawn.map(v => v * (0.85 + blend(Math.round(i), Math.round(j)) * 0.3)) : gnd(i, j)), 1, nr, 1, (a & 1) + (b & 1) * 2);
      }
      // 外側の森(近くは一本ずつ、遠くは霞む影)
      if (kind === 'land' || kind === 'sea') {
        const dens = zn.biome === 'forest' ? 0.72 : zn.biome === 'grass' ? 0.55 : zn.biome === 'swamp' ? 0.5 : kind === 'sea' ? 0.22 : rampart && at(0, 0) === '#' ? 0.28 : 0.46;
        for (let j = -19; j < th + 6; j++) for (let i = -20; i < tw + 20; i++) {
          if (i >= 0 && i < tw && j >= 0 && j < th) continue;
          const d = Math.max(-i, i - tw + 1, -j, j - th + 1), h = H2(i * 3 + 11, j * 7 + 5);
          if (d > 7 && ((i & 1) || (j & 1))) continue;
          if (h > dens || roadD(i + 0.5, j + 0.5) < 1.2 || isSea(i, j + 1)) continue;
          if (rampart && at(0, 0) === '#' && d < 2) continue;
          const g = H2(i * 5, j * 9), x = (i + 0.5) * T + (g - 0.5) * 30, z = (j + 0.5) * T + (H2(i, j * 3) - 0.5) * 30;
          if (!seen(x, z, 34)) continue;
          const y = hh(i + 0.5, j + 0.5) - 2;
          const south = j >= th, k = (south ? 0.58 : 0.82) + H2(i * 7, j) * 0.55 + (d > 7 ? 0.25 : 0), tc = mix(tA, tB, h / dens).map(v => v * (0.80 + g * 0.3));
          const round = H2(i * 11, j * 5) < (zn.biome === 'town' || kind === 'sea' ? 0.7 : zn.biome === 'grass' ? 0.35 : zn.biome === 'moon' ? 1 : 0.15);
          if (round) roundTree(d > 5 ? flat : solid, x, y, z, k, tc, true); else conifer(d > 5 ? flat : solid, x, y, z, k, tc, d > 7 ? 4 : 5, true);
        }
      }
      if (kind === 'cloud') for (let n = 0; n < 9; n++) { // 雲海に浮かぶ峰
        const a = n / 9 * 6.28 + 0.4, x = tw * T / 2 + Math.cos(a) * (tw * 16 + 190 + H2(n, 3) * 190), z = th * T / 2 + Math.sin(a) * (th * 16 + 150 + H2(n, 5) * 200);
        if (z > th * T) continue;
        mat('rock'); const r = 46 + H2(n, 7) * 50, t = 24 + H2(n, 8) * 60; prism(flat, x, z, -60, t, r, 0, 7, rockC.map(v => v * 0.92), 0.6, 1.35, n, 1, 1, 0.6);
      }
    }

    if (!vbo) vbo = gl.createBuffer();
    if (!waterVbo) waterVbo = gl.createBuffer();
    castCount = solid.n;
    vertCount = upload(vbo, [solid, flat]);
    waterCount = over.n;
    blobCount = blobs.n;
    upload(waterVbo, [over, blobs]);
    meshN++;
  };

  let viewA = 1; // 画面の縦横比の段(向きを変えた時だけ、見える範囲に合わせて組み直す)
  const zoneKeyNow = () => {
    const z = G.world, a = G.game.vw / G.game.vh; viewA = [0.52, 0.66, 0.86, 1.4, 1.9, 2.3].find(v => a <= v) || Math.ceil(a * 2) / 2;
    // 太陽の向きはシェーダが決めるので、時刻ではメッシュを組み直さない
    return `${z.zoneId}|${viewA}|${z.zone.gateFlag ? !!G.quests.flags[z.zone.gateFlag] : 0}|${G.time.isFullMoon() && G.time.isNight() ? 1 : 0}`;
  };

  // ---- ポストプロセス用FBO ----
  const mkTex = (w, h, fmt) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, fmt, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const mkFbo = tex => {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return f;
  };
  const ensurePost = (w, h) => {
    if (ppW === w && ppH === h) return;
    ppW = w; ppH = h;
    if (sceneTex) gl.deleteTexture(sceneTex);
    if (bloomA) { gl.deleteTexture(bloomA.t); gl.deleteFramebuffer(bloomA.f); }
    if (bloomB) { gl.deleteTexture(bloomB.t); gl.deleteFramebuffer(bloomB.f); }
    sceneTex = mkTex(w, h, gl.RGB);
    const bw = Math.max(1, w >> 2), bh = Math.max(1, h >> 2);
    bloomA = { t: mkTex(bw, bh, gl.RGBA), w: bw, h: bh }; bloomA.f = mkFbo(bloomA.t);
    bloomB = { t: mkTex(bw, bh, gl.RGBA), w: bw, h: bh }; bloomB.f = mkFbo(bloomB.t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  const fsQuad = pr => {
    gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
    const aP = loc(pr, 'aP', 1);
    gl.enableVertexAttribArray(aP);
    gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 8, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // 描き終えた画面(アンチエイリアス済み)を写し取り、明るい所だけぼかして足す
  const runBloom = (w, h, amt) => {
    ensurePost(w, h);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
    const bw = bloomA.w, bh = bloomA.h;
    gl.viewport(0, 0, bw, bh);
    // ブライトパス(scene→bloomA)
    gl.useProgram(brightProg);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.f);
    gl.uniform1i(loc(brightProg, 'uT'), 0);
    gl.uniform1f(loc(brightProg, 'uThr'), 0.80);
    fsQuad(brightProg);
    // ブラー水平(bloomA→bloomB)→垂直(bloomB→bloomA)を2往復
    gl.useProgram(blurProg);
    const uDir = loc(blurProg, 'uDir');
    gl.uniform1i(loc(blurProg, 'uT'), 0);
    for (let k = 1; k < 3; k++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomB.f);
      gl.bindTexture(gl.TEXTURE_2D, bloomA.t); gl.uniform2f(uDir, k / bw, 0); fsQuad(blurProg);
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.f);
      gl.bindTexture(gl.TEXTURE_2D, bloomB.t); gl.uniform2f(uDir, 0, k / bh); fsQuad(blurProg);
    }
    // 画面へ加算
    gl.useProgram(addProg);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h);
    gl.bindTexture(gl.TEXTURE_2D, bloomA.t);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform1i(loc(addProg, 'uT'), 0);
    gl.uniform1f(loc(addProg, 'uAmt'), 0.85 * amt);
    fsQuad(addProg);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
  };

  // ---- カメラ・投影 ----
  // 縦画面は横幅が狭いので、その分カメラを引いて左右の見通しを確保する
  const PITCH = 0.86, DIST = 330, FOVY = 1.0;
  let dist = DIST;
  const updateCamera = (w, h) => {
    const p = G.player;
    const sh = G.fx.shakeOffset;
    dist = DIST * G.U.clamp(0.86 / (w / h), 1, 1.45);
    const cy = Math.sin(PITCH) * dist, cz = Math.cos(PITCH) * dist;
    const ctr = [p.x + sh.x, 10 + groundAt(p.x, p.y), p.y + sh.y];
    const eye = [ctr[0], ctr[1] + cy, ctr[2] + cz];
    const aspect = w / h, f = 1 / Math.tan(FOVY / 2);
    const vp = M4.mul(M4.persp(FOVY, aspect, 90, 2600), M4.lookAt(eye, ctr, [0, 1, 0]));
    const fwd = [0, -Math.sin(PITCH), -Math.cos(PITCH)];
    const right = [1, 0, 0];
    const upv = [0, Math.cos(PITCH), -Math.sin(PITCH)];
    cam = { eye, ctr, vp, f, aspect, w, h, fwd, right, upv };
  };

  // ワールド(x2d, 高さ, y2d) → 画面
  const projectXZ = (x, hgt, z) => {
    const m = cam.vp;
    const cx = m[0] * x + m[4] * hgt + m[8] * z + m[12];
    const cy2 = m[1] * x + m[5] * hgt + m[9] * z + m[13];
    const cw = m[3] * x + m[7] * hgt + m[11] * z + m[15];
    if (cw <= 1) return null;
    return {
      x: (cx / cw * 0.5 + 0.5) * cam.w,
      y: (1 - (cy2 / cw * 0.5 + 0.5)) * cam.h,
      w: cw,
      scale: (cam.h / 2) * cam.f / cw,
    };
  };

  const mouseWorld = () => {
    if (!cam) return null;
    const mx = G.input.mouse.x, my = G.input.mouse.y;
    const ndcX = (mx / cam.w) * 2 - 1, ndcY = 1 - (my / cam.h) * 2;
    const dx = ndcX * cam.aspect / cam.f, dy = ndcY / cam.f;
    const dir = [
      cam.right[0] * dx + cam.upv[0] * dy + cam.fwd[0],
      cam.right[1] * dx + cam.upv[1] * dy + cam.fwd[1],
      cam.right[2] * dx + cam.upv[2] * dy + cam.fwd[2],
    ];
    if (dir[1] >= -0.001) return null;
    let x = 0, y = 0, hgt = 0;
    for (let i = 0; i < 3; i++) { // 起伏のある地面の高さに合わせて交点を詰める
      const t = (hgt - cam.eye[1]) / dir[1];
      x = cam.eye[0] + dir[0] * t; y = cam.eye[2] + dir[2] * t; hgt = groundAt(x, y);
    }
    return { x, y };
  };

  // ---- 光と空気(時刻・天気・場所から決まる) ----
  // [時刻, 太陽/月の色, 空の環境光, 地面の照り返し, 霧の色(null=場所の色), 霧の混ざり]
  const SKY = [
    [0.00, [0, 0, 0], [0.24, 0.31, 0.52], [0.13, 0.15, 0.24], [0.13, 0.17, 0.33], 1],
    [0.165, [0, 0, 0], [0.24, 0.31, 0.52], [0.13, 0.15, 0.24], [0.13, 0.17, 0.33], 1],
    [0.205, [0.42, 0.24, 0.16], [0.36, 0.34, 0.48], [0.22, 0.18, 0.20], [0.86, 0.62, 0.52], 0.85],
    [0.27, [0.90, 0.70, 0.46], [0.28, 0.33, 0.46], [0.22, 0.19, 0.17], [0.95, 0.82, 0.66], 0.45],
    [0.38, [0.92, 0.84, 0.66], [0.27, 0.34, 0.46], [0.22, 0.20, 0.16], [1, 1, 1], 0],
    [0.62, [0.94, 0.86, 0.68], [0.27, 0.34, 0.46], [0.22, 0.20, 0.16], [1, 1, 1], 0],
    [0.73, [1.02, 0.76, 0.46], [0.29, 0.33, 0.45], [0.23, 0.20, 0.17], [1.0, 0.80, 0.58], 0.5],
    [0.795, [0.92, 0.52, 0.30], [0.35, 0.36, 0.52], [0.24, 0.21, 0.23], [0.86, 0.52, 0.48], 0.85],
    [0.835, [0, 0, 0], [0.29, 0.31, 0.50], [0.16, 0.16, 0.24], [0.34, 0.28, 0.44], 1],
    [0.87, [0, 0, 0], [0.24, 0.31, 0.52], [0.13, 0.15, 0.24], [0.13, 0.17, 0.33], 1],
    [1.00, [0, 0, 0], [0.24, 0.31, 0.52], [0.13, 0.15, 0.24], [0.13, 0.17, 0.33], 1],
  ];
  const lp3 = (a, b, t2) => [a[0] + (b[0] - a[0]) * t2, a[1] + (b[1] - a[1]) * t2, a[2] + (b[2] - a[2]) * t2];
  const environment = () => {
    const zone = G.world.zone, frac = G.time.frac();
    const wDark = G.weather ? G.weather.skyDarken() : 0;
    const dark = zone.dark ? 0.8 : Math.min(0.85, G.time.darkness() + wDark);
    if (zone.underwater) return { dark: 0.42, day: false, dir: [0.25, 0.9, 0.36], sun: [0.40, 0.62, 0.74], sky: [0.24, 0.46, 0.62], gnd: [0.10, 0.20, 0.30], fog: fogDay, den: 1.9, night: 0.75, cld: -1, sat: 1.10, con: 1.0, shadow: 0 };
    if (zone.dark) return { dark, day: false, dir: [-0.35, 0.85, 0.40], sun: [0.44, 0.52, 0.68], sky: [0.26, 0.31, 0.45], gnd: [0.13, 0.14, 0.21], fog: fogDay, den: 2.3, night: 1, cld: 0, sat: 1.08, con: 1.0, shadow: 0 };
    let i = 0; while (i < SKY.length - 2 && frac >= SKY[i + 1][0]) i++;
    const A = SKY[i], B = SKY[i + 1], t2 = G.U.clamp((frac - A[0]) / (B[0] - A[0]), 0, 1);
    let sun = lp3(A[1], B[1], t2), dir;
    const sky = lp3(A[2], B[2], t2).map(v => v * (1 - wDark * 0.35)), gnd = lp3(A[3], B[3], t2);
    const fog = lp3(fogDay, lp3(A[4], B[4], t2), A[5] + (B[5] - A[5]) * t2).map(v => v * (1 - wDark * 0.4));
    const day = frac > 0.172 && frac < 0.832;
    if (day) { // 朝は東、夕は西。正午もわずかに傾けて影で立体感を出す
      const a = G.U.clamp((frac - 0.20) / 0.60, 0, 1) * Math.PI;
      dir = [Math.cos(a) * 1.0 - 0.28 * Math.sin(a), 0.34 + Math.sin(a) * 0.82, 0.42];
      sun = sun.map(v => v * (1 - wDark * 1.1));
    } else { // 月明かり(満月ほど明るい)。新月でも足元は見える
      const full = 1 - Math.abs(G.time.moonPhase() - 4) / 4, up = G.U.clamp(Math.min(Math.abs(frac - 0.832), Math.abs(frac - 0.172)) / 0.03, 0, 1), mb = (0.34 + 0.34 * full) * up;
      sun = [mb * 0.72, mb * 0.86, mb * 1.18]; dir = [-0.42, 0.82, 0.40];
    }
    const l = Math.hypot(dir[0], dir[1], dir[2]);
    const cave = zone.biome === 'cave';
    if (zone.biome === 'moon' && day) { sun = [sun[0] * 0.70, sun[1] * 0.78, sun[2] * 1.02]; } // 月の土地は昼でも淡い光
    const night = G.U.clamp((dark - 0.12) * 2.1, 0, 1);
    return { dark, day, dir: dir.map(v => v / l), sun, sky, gnd, fog, den: 0.95 + wDark * 2, night,
      cld: cave || zone.indoor || !day ? 0 : 1 - wDark, sat: 1.10 - night * 0.09, con: 1.08 + night * 0.17, shadow: day ? G.U.clamp(Math.max(sun[0], sun[1]) * 1.5, 0, 0.86) : 0 };
  };

  // ---- シャドウマップ: 動いた時・太陽が進んだ時だけ描き直す ----
  let shadowKey = null, shadowX = 0, shadowZ = 0;
  const drawShadow = dir => {
    const px = G.player.x, pz = G.player.y, q = dir.map(v => Math.round(v * 120) / 120), key = meshN + '|' + q.join();
    if (key === shadowKey && Math.abs(px - shadowX) < 24 && Math.abs(pz - shadowZ) < 24) return;
    shadowKey = key; shadowX = px; shadowZ = pz;
    const c = [px, groundAt(px, pz), pz - 130], D = 800, H = 430;
    lightVP = M4.mul(M4.ortho(-H, H, -H, H, 1, 1600), M4.lookAt([c[0] + q[0] * D, c[1] + q[1] * D, c[2] + q[2] * D], c, [0, 1, 0]));
    const tx = 2 / SHADOW_SIZE; // 影の縁が歩くたびに揺れないよう、1テクセル単位に揃える
    lightVP[12] = Math.round(lightVP[12] / tx) * tx; lightVP[13] = Math.round(lightVP[13] / tx) * tx;
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFbo);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.disable(gl.BLEND); // 深度はRGBAに詰めた数値なので、混ぜると壊れる
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(depthProg);
    gl.uniformMatrix4fv(loc(depthProg, 'uLVP'), false, lightVP);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const aP2 = loc(depthProg, 'aPos', 1);
    gl.enableVertexAttribArray(aP2);
    gl.vertexAttribPointer(aP2, 3, gl.FLOAT, false, STRIDE, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, castCount);
    gl.enable(gl.BLEND);
  };

  // ---- 人物を建物や木の裏へ隠す ----
  const hull = pts => { // 投影した外形の凸包(手前から見た輪郭)
    pts.sort((a, b) => a.x - b.x || a.y - b.y);
    const half = list => { const o = []; for (const p of list) { while (o.length > 1 && (o[o.length - 1].x - o[o.length - 2].x) * (p.y - o[o.length - 2].y) - (o[o.length - 1].y - o[o.length - 2].y) * (p.x - o[o.length - 2].x) <= 0) o.pop(); o.push(p); } o.pop(); return o; };
    return half(pts).concat(half(pts.reverse()));
  };
  const hideBehind = (ctx, e, alpha) => {
    const tw = G.world.S.tw, ex = Math.floor(e.x / T), ez = Math.floor(e.y / T), done = [];
    for (let r = 0; r <= 2; r++) for (let q = -1; q <= 1; q++) {
      const tx = ex + q, o = tx < 0 || tx >= tw ? null : occ.get((ez + r) * tw + tx);
      if (!o || o.z <= e.y || done.includes(o)) continue;
      const pts = []; for (const v of o.p) { const s = projectXZ(v[0], v[1], v[2]); if (s) pts.push(s); }
      if (pts.length < 3) continue;
      if (!done.length) { ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = `rgba(0,0,0,${alpha})`; ctx.beginPath(); }
      done.push(o);
      hull(pts).forEach((v, k) => k ? ctx.lineTo(v.x, v.y) : ctx.moveTo(v.x, v.y));
      ctx.closePath();
    }
    if (done.length) { ctx.fill(); ctx.globalCompositeOperation = 'source-over'; }
  };
  // 隠し具合: 通行人は完全に、戦う相手・話せる相手・自分は薄く透けて見える
  const HIDE = { player: 0.72, enemy: 0.58, npc: 0.58, fake: 1, ally: 0.72, pet: 0.72, pickup: 0.5, prop: 0.6, decoy: 0.72 };

  // 灯りのにじみ(一度だけ描いて使い回す)
  const GLOWC = ['255,206,130', '200,215,255', '255,170,84', '110,240,220', '160,220,255'];
  const glowCv = [];
  const glowOf = k => {
    if (glowCv[k]) return glowCv[k];
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, `rgba(${GLOWC[k]},.85)`); g.addColorStop(0.35, `rgba(${GLOWC[k]},.32)`); g.addColorStop(1, `rgba(${GLOWC[k]},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return (glowCv[k] = c);
  };

  // キャラの表示倍率(ボスは威圧的に大きく)。頭上の目印もこれに合わせる
  const spriteScale = (pr, e) => Math.min(pr.scale * 1.15 * (e && e.def && e.def.boss ? (e.def.unique ? 1.7 : 1.35) : 1), 4.4);
  const footY = e => groundAt(e.x, e.y) + (G.world.tile(Math.floor(e.x / T), Math.floor(e.y / T)) === '^' ? 24 : 0); // 崖を走る間は崖の上に立つ

  // ---- メイン描画 ----
  const lampA = new Float32Array(16), lampB = new Float32Array(12);
  const draw = (ctx, w, h, dpr) => {
    if (glCanvas.width !== Math.floor(w * dpr) || glCanvas.height !== Math.floor(h * dpr)) {
      glCanvas.width = Math.floor(w * dpr); glCanvas.height = Math.floor(h * dpr);
      glCanvas.style.width = w + 'px'; glCanvas.style.height = h + 'px';
    }
    glCanvas.style.display = 'block';
    const key = zoneKeyNow();
    if (key !== zoneKey) { zoneKey = key; buildZone(); }
    updateCamera(w, h);
    const GW = glCanvas.width, GH = glCanvas.height, time = G.world.animT % 3600;
    const useBloom = bloomOk && !(G.settings && G.settings.bloom === false);
    const E = environment(), p = G.player;
    const useShadow = shadowOk && E.shadow > 0.02 && !(G.settings && G.settings.shadows === false);
    if (useShadow) drawShadow(E.dir);

    // 近い灯りから4つだけ計算する
    let lamps = [];
    if (E.night > 0) {
      for (const l of lampList) { const d = G.U.dist(l.x, l.y, p.x, p.y - 60); if (d < 620) lamps.push([l, d]); }
      if (G.world.zone.dark || G.world.zone.underwater) lamps.push([{ x: p.x, y: p.y + 14, h: groundAt(p.x, p.y) + 34, c: [0.62, 0.60, 0.58], r: 190 }, 0]); // 闇の中では足元をほのかに照らす
      lamps.sort((a, b) => a[1] - b[1]); lamps.length = Math.min(4, lamps.length);
      lampA.fill(0); lampB.fill(0);
      lamps.forEach(([l, d], i) => {
        const k = E.night * G.U.clamp((620 - d) / 160, 0, 1) * (l.fl ? 0.88 + 0.12 * Math.sin(time * 9 + l.x) * Math.sin(time * 5.3) : 1);
        lampA.set([l.x, l.h, l.y, l.r], i * 4); lampB.set([l.c[0] * k, l.c[1] * k, l.c[2] * k], i * 3);
      });
      for (let i = lamps.length; i < 4; i++) lampA[i * 4 + 3] = 1;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, GW, GH);
    gl.clearColor(E.fog[0], E.fog[1], E.fog[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    const u = n => loc(prog, n);
    gl.uniformMatrix4fv(u('uVP'), false, cam.vp);
    gl.uniform3fv(u('uFog'), E.fog);
    gl.uniform1f(u('uFogDen'), E.den);
    gl.uniform1f(u('uFogNear'), dist * 1.06); // 主人公より手前には霧をかけない
    gl.uniform1f(u('uTime'), time);
    gl.uniform1f(u('uCld'), E.cld);
    gl.uniform3fv(u('uSunDir'), E.dir);
    gl.uniform3fv(u('uSunCol'), E.sun);
    gl.uniform3fv(u('uSkyC'), E.sky);
    gl.uniform3fv(u('uGndC'), E.gnd);
    gl.uniform3fv(u('uEye'), cam.eye);
    gl.uniform3fv(u('uHorC'), E.fog);
    gl.uniform3fv(u('uZenC'), lp3(E.fog, E.day ? [0.30, 0.55, 0.92] : [0.05, 0.09, 0.24], 0.65));
    gl.uniform2f(u('uGrade'), E.sat, E.con);
    gl.uniform1f(u('uNight'), E.night);
    gl.uniform4fv(u('uLamp[0]'), lampA);
    gl.uniform3fv(u('uLampCol[0]'), lampB);
    gl.uniform1f(u('uShadowOn'), useShadow ? E.shadow : 0);
    if (lightVP) gl.uniformMatrix4fv(u('uLVP'), false, lightVP);
    gl.uniform1i(u('uShadow'), 1);
    if (shadowOk) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, shadowTex); }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1f(u('uTexOn'), atlasTex ? 1 : 0);
    // バンプ: 影OFF(最軽量)の時は切る
    gl.uniform1f(u('uBumpOn'), (G.settings && G.settings.maxDpr >= 1.2 && G.settings.shadows !== false) ? 1 : 0);
    gl.uniform1i(u('uTex'), 0);
    if (atlasTex) gl.bindTexture(gl.TEXTURE_2D, atlasTex);

    const bind = buf => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      const at = (n, size, type, norm, off) => { const a = loc(prog, n, 1); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, size, type, norm, STRIDE, off); };
      at('aPos', 3, gl.FLOAT, false, 0); at('aCol', 4, gl.UNSIGNED_BYTE, true, 12); at('aUV', 2, gl.UNSIGNED_SHORT, true, 16); at('aNrm', 4, gl.BYTE, true, 20);
    };
    if (vertCount) { gl.disable(gl.BLEND); bind(vbo); gl.drawArrays(gl.TRIANGLES, 0, vertCount); gl.enable(gl.BLEND); }
    const nOver = waterCount + (useShadow ? 0 : blobCount); // 接地影は、本物の影が出ない時だけ
    if (nOver) { // 地面にぴったり重なる縁や影は、奥行きをわずかに手前へずらす
      gl.depthMask(false); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1, -4);
      bind(waterVbo); gl.drawArrays(gl.TRIANGLES, 0, nOver);
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true);
    }
    if (useBloom && E.night > 0.02) runBloom(GW, GH, Math.min(1, E.night * 1.5)); // 光のにじみは暗い時だけ(昼は輪郭をくっきり、描画も軽く)

    // ---- オーバーレイ: エンティティを奥行きソートして既存2D描画を重ねる ----
    const drawList = [];
    const add = e => {
      const pr = projectXZ(e.x, footY(e), e.y);
      if (pr && pr.x > -260 && pr.x < w + 260 && pr.y > -160 && pr.y < h + 320) drawList.push({ e, pr });
    };
    for (const e of G.world.entities) if (!e.dead && e.draw) add(e);
    if (p && !p.dead) add(p);
    drawList.sort((a, b) => b.pr.w - a.pr.w);
    if (G.Labels) G.Labels.begin(w, h);
    for (const { e, pr } of drawList) {
      const s = spriteScale(pr, e);
      if (G.Labels) G.Labels.at(pr.x, pr.y, s, e);
      // pr はCSSピクセル。キャンバスはdpr倍なので必ずdprを掛ける(掛け忘れるとUIとタップ判定がずれる)
      ctx.setTransform(s * dpr, 0, 0, s * dpr, pr.x * dpr, pr.y * dpr);
      e.draw(ctx, { x: e.x, y: e.y }); // 自座標をcamに渡す→原点(0,0)に描かれる
      if (HIDE[e.kind]) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); hideBehind(ctx, e, e === p || e.kind !== 'npc' ? HIDE[e.kind] : 0.58); }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // 夜はキャラも一緒に暮れる(描いた画素だけを紺で沈める)。灯りのそばでは暖かく照らされる
    if (E.dark > 0.06) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = `rgba(14,20,52,${(E.dark * 0.45).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
      for (const [l] of lamps) {
        const pr = projectXZ(l.x, groundAt(l.x, l.y) + 12, l.y + 10); if (!pr || !l.glow) continue;
        const r = l.r * 0.75 * pr.scale; if (pr.x < -r || pr.x > w + r || pr.y < -r || pr.y > h + r) continue;
        ctx.globalAlpha = 0.5 * E.night;
        ctx.drawImage(glowOf(l.gc || 0), pr.x - r, pr.y - r, r * 2, r * 2);
      }
      ctx.restore();
      drawList.forEach(({ e, pr }, i) => { // 炎や転移門は自ら光るので、暮れた色の上からもう一度(手前に人が立つ時は重ねない)
        if (!e.drawGlow) return;
        const s = spriteScale(pr, e);
        for (let k = i + 1; k < drawList.length; k++) { const q = drawList[k].pr; if (Math.abs(q.x - pr.x) < 26 * s && q.y - pr.y < 44 * s) return; }
        ctx.setTransform(s * dpr, 0, 0, s * dpr, pr.x * dpr, pr.y * dpr);
        e.drawGlow(ctx, { x: e.x, y: e.y });
      });
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // 灯りのにじみはキャラの後ろへ
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    const glow = (k, x, y, z, rad, a) => {
      const pr = projectXZ(x, y, z); if (!pr) return;
      const r = rad * pr.scale; if (pr.x < -r || pr.x > w + r || pr.y < -r || pr.y > h + r) return;
      ctx.globalAlpha = a; ctx.drawImage(glowOf(k), pr.x - r, pr.y - r, r * 2, r * 2);
    };
    for (const l of lampList) if (l.glow && (E.night > 0.02 || l.glow === 2 || l.gc === 2)) glow(l.gc || 0, l.x, l.h, l.y, l.glow === 2 ? 60 : 40, 0.55 * Math.max(E.night, l.glow === 2 ? 1 : l.gc === 2 ? 0.4 : 0));
    ctx.restore();
    G.fx.drawProjected(ctx, (x, y) => projectXZ(x, groundAt(x, y), y));
    if (G.Labels) G.Labels.flush(ctx, w, h);
  };

  const hide = () => { if (glCanvas) glCanvas.style.display = 'none'; };
  const invalidate = () => { zoneKey = null; };

  return {
    init, active, draw, hide, mouseWorld, invalidate, groundAt,
    project: (x, y) => cam ? projectXZ(x, groundAt(x, y), y) : null,
    // その場所に立つキャラの表示倍率(頭上の目印の高さ合わせに使う)
    spriteScale: (x, y, e) => { const pr = cam && projectXZ(x, groundAt(x, y), y); return pr ? spriteScale(pr, e) : 1; },
    get ok() { return ok; },
    get reviving() { return reviving; }, // 描画の作り直し待ち(失敗ではない)
  };
})();
