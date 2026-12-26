'use strict';
// ASTRAVEIL フル3D: 仮の建物と置き物(家・結晶・門・橋・溶岩)。
// 本番の建物レイヤーが 'props' / 'buildings' の名で登録されれば家は消え、ほかの物も claimTiles で個別に外せる。
(() => {
  const X = G.gfx,
    W = X.world,
    N = X.noise,
    m4 = X.m4,
    PI = Math.PI;
  const hx = h => X.lin(h),
    nrm = v => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    };

  // ======== 引き継ぎ ========
  // 本番のレイヤーが受け持つマスの文字。渡されたレイヤーが例外で止まったら、代役がまた出てくる
  const taken = new Map();
  const isTaken = c => {
    if (!taken.has(c)) return false;
    const by = taken.get(c);
    return !(by && by.off);
  };

  // ======== 建物などの代役 ========
  const buildProps = zone => {
    const P = [],
      Nn = [],
      U = [],
      C = [],
      I = [],
      g = G.world.S,
      T = W.TM;
    let made = 0;
    const quad = (a, n, col, mt, uv) => {
      const o = P.length / 3;
      for (let i = 0; i < 4; i++) {
        P.push(...a[i]);
        Nn.push(n[0], n[1], n[2], n[3] === undefined ? 1 : n[3]);
        U.push(...(uv ? uv[i] : [0, 0]));
        C.push(col[0], col[1], col[2], mt);
      }
      I.push(o, o + 1, o + 2, o, o + 2, o + 3);
    };
    const face = (a, col, mt, uv) => {
      const u = [0, 1, 2].map(i => a[1][i] - a[0][i]),
        v = [0, 1, 2].map(i => a[3][i] - a[0][i]);
      quad(a, nrm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]), col, mt, uv);
    };
    const box = (x0, y0, z0, x1, y1, z1, col, mt = 0) => {
      const w = x1 - x0,
        h = y1 - y0,
        d = z1 - z0;
      face(
        [
          [x0, y0, z1],
          [x1, y0, z1],
          [x1, y1, z1],
          [x0, y1, z1],
        ],
        col,
        mt,
        [
          [0, 0],
          [w, 0],
          [w, h],
          [0, h],
        ]
      );
      face(
        [
          [x1, y0, z0],
          [x0, y0, z0],
          [x0, y1, z0],
          [x1, y1, z0],
        ],
        col,
        mt,
        [
          [0, 0],
          [w, 0],
          [w, h],
          [0, h],
        ]
      );
      face(
        [
          [x1, y0, z1],
          [x1, y0, z0],
          [x1, y1, z0],
          [x1, y1, z1],
        ],
        col,
        mt,
        [
          [0, 0],
          [d, 0],
          [d, h],
          [0, h],
        ]
      );
      face(
        [
          [x0, y0, z0],
          [x0, y0, z1],
          [x0, y1, z1],
          [x0, y1, z0],
        ],
        col,
        mt,
        [
          [0, 0],
          [d, 0],
          [d, h],
          [0, h],
        ]
      );
      face(
        [
          [x0, y1, z1],
          [x1, y1, z1],
          [x1, y1, z0],
          [x0, y1, z0],
        ],
        col,
        mt,
        [
          [0, 0],
          [w, 0],
          [w, d],
          [0, d],
        ]
      );
    };
    const seen = new Set(),
      H = G.U.hash2,
      isW = (x, y) => y >= 0 && x >= 0 && y < g.th && x < g.tw && g.grid[y][x] === 'w';
    const L = hx,
      noHouse = isTaken('w') || X.layers.some(l => (l.name === 'props' || l.name === 'buildings') && !l.off);
    if (!noHouse)
      for (let y = 0; y < g.th; y++)
        for (let x = 0; x < g.tw; x++) {
          if (!isW(x, y) || seen.has(y * 999 + x)) continue;
          let x1 = x,
            y1 = y;
          while (isW(x1 + 1, y) && !seen.has(y * 999 + x1 + 1)) x1++;
          for (;;) {
            let ok = true;
            for (let i = x; i <= x1; i++) if (!isW(i, y1 + 1) || seen.has((y1 + 1) * 999 + i)) ok = false;
            if (!ok) break;
            y1++;
          }
          for (let j = y; j <= y1; j++) for (let i = x; i <= x1; i++) seen.add(j * 999 + i);
          const h = H(x + 3, y + 5),
            X0 = x * T + 0.12,
            X1 = (x1 + 1) * T - 0.12,
            Z0 = y * T + 0.12,
            Z1 = (y1 + 1) * T - 0.12;
          let by = 9;
          for (const [a, b] of [
            [X0, Z0],
            [X1, Z0],
            [X0, Z1],
            [X1, Z1],
          ])
            by = Math.min(by, W.heightAt(a, b));
          const wh = 2.55 + 0.35 * h,
            wall = L(['#d9cdb6', '#cfc4b2', '#d4c2a2', '#c9c6bd'][(h * 4) | 0]),
            wood = L('#5b4433'),
            roof = L(['#8a4a3a', '#4f6076', '#7a5a42', '#5d6b52'][((h * 13) | 0) % 4]),
            W2 = X1 - X0,
            D2 = Z1 - Z0;
          made++;
          box(X0 - 0.08, by - 0.5, Z0 - 0.08, X1 + 0.08, by + 0.42, Z1 + 0.08, L('#8b867c'), 0);
          box(X0, by, Z0, X1, by + wh, Z1, wall, 0.1);
          const beam = (a, b, c, d, e, f) => box(a, b, c, d, e, f, wood, 0);
          for (const X2 of [X0, X1]) for (const Z2 of [Z0, Z1]) beam(X2 - 0.09, by, Z2 - 0.09, X2 + 0.09, by + wh, Z2 + 0.09);
          for (const Z2 of [Z0, Z1]) {
            beam(X0, by + wh - 0.16, Z2 - 0.05, X1, by + wh, Z2 + 0.05);
            beam(X0, by + 0.42, Z2 - 0.04, X1, by + 0.54, Z2 + 0.04);
            const n = Math.max(1, Math.round(W2 / 1.7));
            for (let i = 1; i < n; i++) {
              const q = X0 + (W2 * i) / n;
              beam(q - 0.06, by + 0.4, Z2 - 0.045, q + 0.06, by + wh, Z2 + 0.045);
            }
          }
          // 窓と扉(南面・北面)
          const n = Math.max(1, Math.round(W2 / 1.7));
          for (const [Z2, s] of [
            [Z1, 1],
            [Z0, -1],
          ])
            for (let i = 0; i < n; i++) {
              const q = X0 + (W2 * (i + 0.5)) / n,
                dr = s > 0 && i === n >> 1,
                ww = dr ? 0.42 : 0.3,
                y0 = by + (dr ? 0.1 : 1.1),
                y2 = by + (dr ? 2.0 : 1.85),
                z = Z2 + s * 0.02;
              box(
                q - ww - 0.07,
                y0 - 0.07,
                Math.min(z, z + s * 0.07),
                q + ww + 0.07,
                y2 + 0.08,
                Math.max(z, z + s * 0.07),
                wood,
                0
              );
              const zz = z + s * 0.078;
              const a =
                s > 0
                  ? [
                      [q - ww, y0, zz],
                      [q + ww, y0, zz],
                      [q + ww, y2, zz],
                      [q - ww, y2, zz],
                    ]
                  : [
                      [q + ww, y0, zz],
                      [q - ww, y0, zz],
                      [q - ww, y2, zz],
                      [q + ww, y2, zz],
                    ];
              face(a, dr ? L('#6b4a2e') : L('#ffcf86'), dr ? 0 : 0.5, [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ]);
            }
          X.lamps.push({ x: (X0 + X1) / 2 + 0.7, y: by + 2.1, z: Z1 + 0.7, rad: 7.5, r: 2.4, g: 1.35, b: 0.55 });
          // 切妻屋根
          const alongX = W2 >= D2,
            rh = (alongX ? D2 : W2) * 0.5 * 0.95 + 0.25,
            ov = 0.42,
            y0 = by + wh - 0.1,
            yr = y0 + rh;
          const run2 = Math.hypot((alongX ? D2 : W2) / 2 + ov, rh);
          if (alongX) {
            const cz = (Z0 + Z1) / 2,
              a = X0 - ov,
              b = X1 + ov,
              e = (rh * ov) / (D2 / 2);
            face(
              [
                [a, y0 - e, Z1 + ov],
                [b, y0 - e, Z1 + ov],
                [b, yr, cz],
                [a, yr, cz],
              ],
              roof,
              0.25,
              [
                [a, 0],
                [b, 0],
                [b, run2],
                [a, run2],
              ]
            );
            face(
              [
                [b, y0 - e, Z0 - ov],
                [a, y0 - e, Z0 - ov],
                [a, yr, cz],
                [b, yr, cz],
              ],
              roof,
              0.25,
              [
                [b, 0],
                [a, 0],
                [a, run2],
                [b, run2],
              ]
            );
            for (const [xx, s] of [
              [X1, 1],
              [X0, -1],
            ]) {
              const o = P.length / 3;
              for (const q of [
                [xx, y0, Z0],
                [xx, y0, Z1],
                [xx, yr - 0.05, cz],
              ]) {
                P.push(...q);
                Nn.push(s, 0, 0, 0.9);
                U.push(q[2], q[1]);
                C.push(...wall, 0.1);
              }
              I.push(o, o + 1, o + 2);
            }
            box(a, yr - 0.06, cz - 0.1, b, yr + 0.1, cz + 0.1, wood, 0);
            for (const xx of [a, b])
              for (const s of [-1, 1])
                face(
                  s > 0
                    ? [
                        [xx, y0 - e - 0.14, Z1 + ov],
                        [xx, y0 - e + 0.03, Z1 + ov],
                        [xx, yr + 0.05, cz],
                        [xx, yr - 0.14, cz],
                      ]
                    : [
                        [xx, y0 - e - 0.14, Z0 - ov],
                        [xx, y0 - e + 0.03, Z0 - ov],
                        [xx, yr + 0.05, cz],
                        [xx, yr - 0.14, cz],
                      ],
                  wood,
                  0
                );
          } else {
            const cx = (X0 + X1) / 2,
              a = Z0 - ov,
              b = Z1 + ov,
              e = (rh * ov) / (W2 / 2);
            face(
              [
                [X1 + ov, y0 - e, b],
                [X1 + ov, y0 - e, a],
                [cx, yr, a],
                [cx, yr, b],
              ],
              roof,
              0.25,
              [
                [b, 0],
                [a, 0],
                [a, run2],
                [b, run2],
              ]
            );
            face(
              [
                [X0 - ov, y0 - e, a],
                [X0 - ov, y0 - e, b],
                [cx, yr, b],
                [cx, yr, a],
              ],
              roof,
              0.25,
              [
                [a, 0],
                [b, 0],
                [b, run2],
                [a, run2],
              ]
            );
            for (const [zz, s] of [
              [Z1, 1],
              [Z0, -1],
            ]) {
              const o = P.length / 3;
              for (const q of [
                [X0, y0, zz],
                [X1, y0, zz],
                [cx, yr - 0.05, zz],
              ]) {
                P.push(...q);
                Nn.push(0, 0, s, 0.9);
                U.push(q[0], q[1]);
                C.push(...wall, 0.1);
              }
              I.push(o, o + 1, o + 2);
            }
            box(cx - 0.1, yr - 0.06, a, cx + 0.1, yr + 0.1, b, wood, 0);
            for (const zz of [a, b])
              for (const s of [-1, 1])
                face(
                  [
                    [cx + s * (W2 / 2 + ov), y0 - e - 0.14, zz],
                    [cx + s * (W2 / 2 + ov), y0 - e + 0.03, zz],
                    [cx, yr + 0.05, zz],
                    [cx, yr - 0.14, zz],
                  ],
                  wood,
                  0
                );
          }
          {
            const q = X0 + W2 * (0.22 + 0.2 * h),
              z = (Z0 + Z1) / 2 - D2 * 0.18;
            box(q - 0.22, by + wh, z - 0.22, q + 0.22, yr + 0.55, z + 0.22, L('#857d72'), 0);
          }
        }
    // 結晶・門・橋・溶岩
    for (let y = 0; y < g.th; y++)
      for (let x = 0; x < g.tw; x++) {
        const c = g.grid[y][x],
          px = (x + 0.5) * T,
          pz = (y + 0.5) * T;
        if (isTaken(c)) continue;
        if (c === 'c') {
          const r = N.rng(x * 77 + y * 13),
            by = W.heightAt(px, pz),
            gr = Math.max(0.26, Math.min(1.35, 0.62 + 1.5 * N.perlin(x * 0.43 + 2, y * 0.43 + 7) + 0.5 * (r() - 0.5))),
            jx = (r() - 0.5) * 0.8,
            jz = (r() - 0.5) * 0.8,
            nC = gr > 0.8 ? 8 : gr > 0.5 ? 6 : 5;
          for (let i = 0; i < nC; i++) {
            const a = r() * 6.28,
              d = (i ? 0.22 + 0.55 * r() : 0) * (0.6 + 0.5 * gr),
              tl = i ? 0.18 + 0.62 * r() * r() : 0.16 * r(),
              hh = (i ? 0.45 + 1.25 * r() * r() : 2.0 + 0.9 * r()) * gr,
              rr = hh * (0.09 + 0.06 * r()) + 0.04,
              bx = px + jx + Math.cos(a) * d,
              bz = pz + jz + Math.sin(a) * d,
              ax = Math.cos(a) * tl,
              az = Math.sin(a) * tl,
              col = L(N.perlin(x * 0.3 + 9, y * 0.3) + (r() - 0.5) * 0.35 < 0.14 ? '#7fcdf2' : '#ad9cf0');
            for (let k = 0; k < 6; k++) {
              const q = (k / 6) * 6.283 + a,
                q2 = ((k + 1) / 6) * 6.283 + a,
                p = (t, w, hy) => [bx + ax * hy + Math.cos(t) * w, by - 0.15 + hy, bz + az * hy + Math.sin(t) * w];
              const m = hh * 0.78;
              face([p(q2, rr * 0.8, 0), p(q, rr * 0.8, 0), p(q, rr, m), p(q2, rr, m)], col, 0.75, [
                [0, 0],
                [1, 0],
                [1, 0.8],
                [0, 0.8],
              ]);
              face([p(q2, rr, m), p(q, rr, m), p(q, 0.004, hh), p(q2, 0.004, hh)], col, 0.75, [
                [0, 0.8],
                [1, 0.8],
                [1, 1],
                [0, 1],
              ]);
            }
          }
          X.lamps.push({ x: px, y: by + 1.2, z: pz, rad: 5, r: 0.5, g: 1.3, b: 1.9 });
          made++;
        } else if (c === 'D' || c === 'M') {
          const by = W.heightAt(px, pz),
            st = L('#8d8a84');
          if (g.grid[y][x - 1] !== c)
            box(px - T * 0.5 - 0.28, by - 0.3, pz - 0.4, px - T * 0.5 + 0.28, by + 3.4, pz + 0.4, st, 0);
          if (g.grid[y][x + 1] !== c)
            box(px + T * 0.5 - 0.28, by - 0.3, pz - 0.4, px + T * 0.5 + 0.28, by + 3.4, pz + 0.4, st, 0);
          box(px - T * 0.5 - 0.4, by + 3.0, pz - 0.5, px + T * 0.5 + 0.4, by + 3.6, pz + 0.5, st, 0);
          const open =
            (c === 'D' && zone.gateFlag && G.quests.flags[zone.gateFlag]) ||
            (c === 'M' && G.time.isFullMoon() && G.time.isNight());
          if (!open)
            box(
              px - T * 0.5,
              by - 0.1,
              pz - 0.1,
              px + T * 0.5,
              by + 3.0,
              pz + 0.1,
              L(c === 'M' ? '#8fa0d8' : '#5b4433'),
              c === 'M' ? 0.75 : 0
            );
          made++;
        } else if (c === 'b') {
          const vert =
            g.grid[y][x - 1] === '~' || g.grid[y][x + 1] === '~' || g.grid[y][x - 1] === '_' || g.grid[y][x + 1] === '_';
          const wd = L('#7a5d42'),
            n = 6;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * T,
              b = ((i + 0.92) / n) * T,
              dh = 0.012 * ((i * 7 + x + y) % 3);
            if (vert) box(x * T - 0.06, 0.02 + dh, y * T + a, (x + 1) * T + 0.06, 0.11 + dh, y * T + b, wd, 0.12);
            else box(x * T + a, 0.02 + dh, y * T - 0.06, x * T + b, 0.11 + dh, (y + 1) * T + 0.06, wd, 0.12);
          }
          if (vert) {
            for (const [q, s] of [
              [x - 1, 0],
              [x + 1, 1],
            ])
              if (g.grid[y][q] !== 'b') {
                const xx = (x + s) * T;
                box(xx - 0.06, -0.3, pz - 0.06, xx + 0.06, 1.0, pz + 0.06, L('#5b4433'), 0);
                box(xx - 0.035, 0.82, y * T, xx + 0.035, 0.92, (y + 1) * T, L('#6b4f38'), 0);
              }
          } else
            for (const [q, s] of [
              [y - 1, 0],
              [y + 1, 1],
            ])
              if ((g.grid[q] || '')[x] !== 'b') {
                const zz = (y + s) * T;
                box(px - 0.06, -0.3, zz - 0.06, px + 0.06, 1.0, zz + 0.06, L('#5b4433'), 0);
                box(x * T, 0.82, zz - 0.035, (x + 1) * T, 0.92, zz + 0.035, L('#6b4f38'), 0);
              }
          made++;
        } else if (c === 'l') {
          quad(
            [
              [x * T - 0.3, -0.1, (y + 1) * T + 0.3],
              [(x + 1) * T + 0.3, -0.1, (y + 1) * T + 0.3],
              [(x + 1) * T + 0.3, -0.1, y * T - 0.3],
              [x * T - 0.3, -0.1, y * T - 0.3],
            ],
            [0, 1, 0],
            [1, 0.3, 0.05],
            1
          );
          if ((x + y) % 3 === 0) X.lamps.push({ x: px, y: 0.6, z: pz, rad: 6, r: 3.2, g: 1.1, b: 0.25, on: () => 1 });
          made++;
        } else if (c === 'g' || c === 'o') {
          if (c === 'o') X.lamps.push({ x: px, y: 0.5, z: pz, rad: 4, r: 0.3, g: 1.0, b: 1.1 });
        }
      }
    return made
      ? {
          attributes: {
            aPos: { data: new Float32Array(P), size: 3 },
            aNrm: { data: new Float32Array(Nn), size: 4 },
            aUV: { data: new Float32Array(U), size: 2 },
            aCol: { data: new Float32Array(C), size: 4 },
          },
          index: P.length / 3 > 65535 ? new Uint32Array(I) : new Uint16Array(I),
        }
      : null;
  };
  const VS_P = `
#include <frame>
in vec3 aPos; in vec4 aNrm; in vec2 aUV; in vec4 aCol; out vec3 vP; out vec4 vN; out vec2 vT; out vec4 vC;
void main(){ vP=aPos; vN=aNrm; vT=aUV; vC=aCol;
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(aPos,1.);
#else
  gl_Position=uViewProj*vec4(aPos,1.);
#endif
}`;
  const FS_P = `
#include <frame>
#include <lighting>
#include <ground>
#include <dissolve>
#include <output>
uniform highp sampler2DArray uDetail; uniform float uLamp; in vec3 vP; in vec4 vN; in vec2 vT; in vec4 vC;
void main(){
  dissolve(vP); vec3 N=normalize(vN.xyz), V=normalize(uCamPos-vP); float m=vC.a; vec3 c=vC.rgb; Surface s=surface(c,N);
  float g=vP.y-textureLod(uHeightMap,mapUV(vP.xz),0.).r; s.ao=mix(.55,1.,smoothstep(0.,.9,g)); vec3 an=abs(N);
  vec2 q=an.y>.6?vP.xz:an.x>an.z?vP.zy:vP.xy; 
  if(m>.9){ float a=texture(uNoise,vP.xz*.11+uTime*.006).r, b=texture(uNoise,vP.xz*.33-uTime*.011).b; float k=smoothstep(.35,.75,a*.6+b*.5); outColor=encodeColor(applyFog(mix(vec3(.05,.02,.02),vec3(3.6,.85,.10),k)+vec3(1.6,.9,.2)*pow(k,4.),vP),1.); return; }
  if(m>.7){ float fr=pow(1.-max(dot(N,V),0.),2.5); s.albedo=c*.55; s.gloss=.85; s.rim=.6; s.emissive=c*(.10+.55*vT.y*vT.y+.55*fr)*(.6+.9*uLamp); outColor=encodeColor(applyFog(shade(s,vP,V),vP),1.); return; }
  if(m>.4){ vec2 f=abs(fract(vT*vec2(2.,3.))-.5); float bar=smoothstep(.40,.44,max(f.x,f.y)); s.albedo=mix(vec3(.05,.07,.09),vec3(.10,.07,.05),bar); s.gloss=.75*(1.-bar); s.emissive=c*(1.-bar)*uLamp*(1.5+.6*texture(uNoise,vT*.3).r); }
  else if(m>.2){ // 屋根板
    vec2 r=vT*vec2(3.6,4.6); float row=floor(r.y); r.x+=mod(row,2.)*.5+.2*hash12(vec2(row,3.)); vec2 id=vec2(floor(r.x),row), f=fract(r); float h=hash12(id+floor(vP.xz*0.)); float e=smoothstep(0.,.07,min(f.x,1.-f.x))*smoothstep(.0,.10,f.y); s.albedo=c*(.62+.62*h)*mix(.35,1.,e)*(.80+.35*f.y); s.ao*=mix(.6,1.,f.y); 
    N=normalize(N+vec3(0.,-.35*(1.-f.y),0.)+(h-.5)*.18); s.normal=N; float mo=smoothstep(.56,.74,texture(uNoise,vP.xz*.21).g+.1*(1.-e)); s.albedo=mix(s.albedo,uGrassB.rgb*.6,mo*.55*uGrassA.w); }
  else { vec4 d=texture(uDetail,vec3(q*.35,m>.11?1.:2.)); if(m<.05){ s.albedo=c*(.55+.75*d.b)*(.8+.4*d.a); s.ao*=.7+.3*d.b; vec2 e=d.xy*2.-1.; s.normal=normalize(N+(an.y>.6?vec3(e.x,0.,e.y):an.x>an.z?vec3(0.,e.y,e.x):vec3(e.x,e.y,0.))*.5); }
    else if(m<.11){ float st=texture(uNoise,vec2(q.x*.35,q.y*.05)).g; s.albedo=c*(.86+.20*d.a)*mix(.72,1.,smoothstep(.30,.55,st+.18*g))*mix(vec3(.80,.78,.66),vec3(1.),smoothstep(.1,1.0,g)); }
    else { float w=texture(uNoise,vec2(vP.x*.6+vP.z*.6,vP.z*.05)).g; s.albedo=c*(.55+.8*w); } }
  outColor=encodeColor(applyFog(shade(s,vP,V),vP),1.);
}`;

  let props = null;
  let pP = null;
  let pPD = null;
  const layer = {
    name: 'standin',
    order: 40,
    // 例: G.gfx.standin.claimTiles('wcDMbl', 自分のレイヤー)。zone の build より前(ファイルの読み込み時か init)に呼ぶ
    //   w 家 / c 結晶 / D 門 / M 月の門 / b 橋 / l 溶岩(灯りも) / o 気泡孔の灯り
    claimTiles(chars, by) {
      for (const c of chars) taken.set(c, by || null);
    },
    init() {
      props = null;
      pP = X.program('standin-props', VS_P, FS_P);
      pPD = X.program('standin-props-depth', VS_P, 'void main(){}', { DEPTH: 1 });
    },
    build(zone) {
      if (props) props.dispose();
      const o = buildProps(zone);
      props = o ? X.mesh(o) : null;
    },
    shadow() {
      if (!props) return;
      X.gl.disable(X.gl.CULL_FACE);
      pPD.use();
      props.draw();
    },
    draw() {
      if (!props) return;
      X.gl.disable(X.gl.CULL_FACE);
      pP.use();
      pP.set('uLamp', X.env.lampOn);
      props.draw();
    },
  };
  X.standin = layer;
  X.layer(layer);
})();
