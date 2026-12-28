'use strict';
// ASTRAVEIL フル3D: 建物・家具・置物の土台。
//  1) 素材: 漆喰・板・石積み・瓦・茅・金物・布などを GPU で一度だけ焼いた配列テクスチャ(法線+高さ+色むら)
//  2) Builder: 部品(箱・筒・回転体・押し出し・布・葉むら・壁・屋根)を1枚の網へ組み立てる。遮蔽は自動で焼く
//  3) 'props' レイヤー: ゾーンの建物と置物を「かたまり」ごとに 近・中・遠 で描き分ける。影・炎・煙・灯りもここ
// 形の中身は props_town.js(街)と actors_props.js(調べられる物・落とし物)が X.props.site / X.props.kit に登録する。
(() => {
  const X = G.gfx;
  const W = X.world;
  const N = X.noise;
  const TM = 1.6;
  const PI = Math.PI;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // ======== 素材 ========
  // 番号と、1m あたりの繰り返し。木目・板目は U 方向、瓦と茅は V が軒へ向かう方向
  const MAT = { plaster: 0, plank: 1, ashlar: 2, rubble: 3, tile: 4, shingle: 5, thatch: 6, metal: 7, cloth: 8, timber: 9, brick: 10, leaf: 11 };
  const MATS = 12;
  const MSC = [0.4, 0.5, 0.4, 0.45, 0.5, 0.5, 0.5, 1.2, 1.6, 0.7, 0.5, 1.0];
  const GLOSS = [0.03, 0.10, 0.14, 0.10, 0.24, 0.10, 0.02, 0.62, 0.0, 0.10, 0.08, 0.12];
  // 種類: 頂点ごとに持ち、1回の描画の中で材質を切り替える
  const K = { solid: 0, glass: 1, lamp: 2, gem: 3, cloth: 4, leaf: 5, decal: 6, rune: 7, ember: 8, veil: 9 };

  const FS_MAT = `
#include <util>
in vec2 vUV; uniform float uLayer; uniform int uZ; // uZ: いつも0(shade.js の TILE_NOISE を参照)
vec2 gg(vec2 p, vec2 per){ p=mod(p,per); float a=hash12(p+17.3)*6.2831853; return vec2(cos(a),sin(a)); }
float pn(vec2 x, vec2 per){
  vec2 i=floor(x), f=fract(x), u=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(dot(gg(i,per),f), dot(gg(i+vec2(1,0),per),f-vec2(1,0)),u.x),
             mix(dot(gg(i+vec2(0,1),per),f-vec2(0,1)), dot(gg(i+vec2(1,1),per),f-vec2(1,1)),u.x),u.y)*1.5;
}
float fb(vec2 u, vec2 per, int o){ float s=0.,a=.5; for(int i=0;i<o+uZ;i++){ s+=a*pn(u*per,per); per*=2.; a*=.5; } return s; }
float fb(vec2 u, float per, int o){ return fb(u,vec2(per),o); }
vec4 wor(vec2 u, vec2 per, float jit){
  vec2 x=u*per,i=floor(x),f=fract(x); float d1=9.,d2=9.; vec2 id=vec2(0.);
  for(int y=-1;y<=1+uZ;y++)for(int k=-1;k<=1+uZ;k++){ vec2 g=vec2(k,y), q=mod(i+g,per); vec2 o=.5+(hash22(q+3.7)-.5)*jit; vec2 r=g+o-f; float d=dot(r,r); if(d<d1){d2=d1;d1=d;id=q;} else if(d<d2)d2=d; }
  return vec4(sqrt(d1),sqrt(d2),id);
}
// 段ごとに幅の違うれんが割り。xy=目地までの距離(0..), zw=番号
vec4 course(vec2 u, float rows, float cols, float jit){
  float r=floor(u.y*rows); float x=u.x*cols+hash12(vec2(r,7.))*.9+mod(r,2.)*.5; float i=floor(x), f=x-i;
  float j0=(hash12(vec2(mod(i,cols),r)+.3)-.5)*jit, j1=(hash12(vec2(mod(i+1.,cols),r)+.3)-.5)*jit;
  if(f<j0){ i-=1.; f+=1.; j1=j0; j0=(hash12(vec2(mod(i,cols),r)+.3)-.5)*jit; }
  else if(f>1.+j1){ i+=1.; f-=1.; j0=j1; j1=(hash12(vec2(mod(i+1.,cols),r)+.3)-.5)*jit; }
  float dx=min(f-j0,1.+j1-f)/cols, dy=(.5-abs(fract(u.y*rows)-.5))/rows;
  return vec4(dx,dy,mod(i,cols),r);
}
vec2 H(vec2 u){
  if(uLayer<.5){ // 漆喰: こて跡のうねりと細かな砂目
    float a=fb(u,3.,4), t=abs(fb(u+.3,vec2(5.,7.),3)); float h=.55+.22*a-.10*smoothstep(.10,.0,t)+.05*fb(u,40.,3);
    vec4 w=wor(u+fb(u,4.,3)*.06,vec2(3.),.9); float cr=smoothstep(.0,.012,w.y-w.x+.05*hash12(w.zw)); h-=.10*(1.-cr)*step(.55,hash12(w.zw+4.));
    return vec2(h,.5+.42*fb(u+.7,4.,5));
  }
  if(uLayer<1.5){ // 板: 横に走る木目、8枚
    float r=floor(u.y*8.), f=fract(u.y*8.); float s=hash12(vec2(r,3.)); vec2 q=vec2(u.x+s,u.y);
    float jx=fract(u.x+s*3.7), jd=min(jx,1.-jx);
    float g=fb(q+s,vec2(3.,48.),4), g2=fb(q+s*.5,vec2(6.,96.),3);
    float ring=sin((u.y*8.*3.+1.6*fb(q+s,vec2(2.,8.),3)+s*9.)*6.283);
    float e=smoothstep(.0,.07,min(f,1.-f))*smoothstep(0.,.006,jd);
    float h=e*(.62+.10*s+.12*(1.-pow(abs(f*2.-1.),3.)))+.10*g*e+.05*g2+.035*ring*e;
    float nail=smoothstep(.010,.004,length(vec2(abs(jd-.022),(f-.5)/8.*1.)-vec2(0.,.0)));
    return vec2(h-.2*nail,mix(.12,.5+.28*(s-.5)+.34*g+.16*g2+.06*ring,e)-.25*nail);
  }
  if(uLayer<2.5){ // 切り石: 段ごとに幅の違う角の丸い石
    vec2 q=u+vec2(fb(u,8.,2),fb(u+.5,8.,2))*.005; vec4 c=course(q,6.,4.,.55); float id=hash12(c.zw+5.);
    float e=min(c.x,c.y); float f=smoothstep(.002,.022,e+.004*fb(u,24.,3)); float ro=.5+.5*fb(u+id,16.,4);
    float chip=smoothstep(.60,.72,fb(u+.2,9.,4)+.5); float h=.10+f*(.50+.16*id)+.16*(ro-.5)*f-.12*chip*f;
    return vec2(h,mix(.20+.15*ro,.48+.46*(id-.5)+.34*(ro-.5),f));
  }
  if(uLayer<3.5){ // 野石積み: 丸い石を土で詰める
    vec2 q=u+vec2(fb(u,5.,3),fb(u+.4,5.,3))*.022; vec4 w=wor(q,vec2(6.,9.),.80); float e=w.y-w.x; float id=hash12(w.zw+2.);
    float f=smoothstep(.02,.24,e); float h=.08+f*(.36+.30*id)+.24*sqrt(sat(1.-w.x*w.x*1.5))*f+.12*fb(u,20.,4);
    return vec2(h,mix(.16+.10*fb(u,30.,2),.30+.52*id+.30*fb(u,12.,4),smoothstep(.02,.12,e)));
  }
  if(uLayer<4.5){ // 丸瓦: 8列6段。下の縁が浮く
    float col=u.x*8., row=u.y*6.; float r=floor(row), fy=fract(row); vec2 id=vec2(floor(col),r); float s=hash12(id+1.);
    float fx=fract(col)-.5; float arc=sqrt(max(0.,1.-pow(abs(fx)*2.05,2.))); float gap=smoothstep(.5,.44,abs(fx));
    float h=.10+(.22+.50*arc*gap)*(1.)+.20*pow(fy,1.5)*gap+.05*s; h*=mix(.55,1.,smoothstep(.0,.05,fy)); h+=.05*fb(u,24.,4);
    return vec2(h,(.36+.42*s+.30*fb(u+s,10.,4))*mix(.45,1.,smoothstep(0.,.14,fy))*mix(.40,1.,smoothstep(.02,.45,arc*gap)));
  }
  if(uLayer<5.5){ // 板ぶき・石板ぶき
    float r=floor(u.y*7.), fy=fract(u.y*7.); vec4 c=course(vec2(u.x,u.y),7.,9.,.65); float s=hash12(c.zw+2.);
    float ed=smoothstep(.0,.006,c.x); float low=smoothstep(1.,.90-.10*s,fy); float gr=fb(u+s,vec2(48.,4.),4);
    float h=.12+ed*(.18+.46*pow(fy,1.2)+.14*s)*mix(.75,1.,low)+.08*gr; h*=mix(.6,1.,smoothstep(0.,.05,fy));
    return vec2(h,(.34+.40*s+.34*gr)*mix(.35,1.,ed)*mix(.50,1.,smoothstep(0.,.22,fy)));
  }
  if(uLayer<6.5){ // 茅: 軒へ流れる細い束
    float a=fb(u+vec2(.02*fb(u,6.,2),0.),vec2(64.,4.),4), b=fb(u,vec2(128.,10.),3), c=fb(u+.3,vec2(14.,3.),3);
    float fy=fract(u.y*3.+.10*fb(u,vec2(10.,2.),2)); float st=smoothstep(.0,.16,fy);
    return vec2((.42+.34*a+.22*b+.22*c)*mix(.86,1.,st)+.04*fy,(.50+.46*a+.22*b+.24*c)*mix(.84,1.,st));
  }
  if(uLayer<7.5){ // 打ち出した金物
    vec4 w=wor(u,vec2(9.),.9); float sc=fb(u,16.,4); return vec2(.5+.26*w.x+.05*sc,.55+.20*fb(u,5.,5)+.08*sc);
  }
  if(uLayer<8.5){ // 布: 織り目
    vec2 q=u*64.; float a=.5+.5*sin(q.x*6.283), b=.5+.5*sin(q.y*6.283); float ck=mod(floor(q.x)+floor(q.y),2.);
    return vec2(.4+.25*mix(a,b,ck)+.2*fb(u,8.,3),.5+.14*(mix(a,b,ck)-.5)+.30*fb(u,6.,4));
  }
  if(uLayer<9.5){ // 一本物の材木: 長い木目と干割れ
    vec2 q=u; float g=fb(q,vec2(2.,32.),4), g2=fb(q+.4,vec2(4.,110.),3); float ring=sin((u.y*7.+1.4*fb(q,vec2(2.,5.),4))*6.283*2.);
    float cr=smoothstep(.055,.0,abs(fb(q+.2,vec2(2.,14.),3)))*smoothstep(.05,.25,fb(q+.6,vec2(3.,5.),3));
    return vec2(.58+.16*g+.06*g2+.05*ring-.42*cr,.5+.34*g+.18*g2+.08*ring-.42*cr);
  }
  if(uLayer<10.5){ // れんが
    vec2 q=u+vec2(fb(u,10.,2),fb(u+.5,10.,2))*.003; vec4 c=course(q,20.,8.,.12); float id=hash12(c.zw+9.); float e=min(c.x,c.y);
    float f=smoothstep(.002,.009,e+.002*fb(u,40.,2)); float ro=fb(u+id,24.,4); return vec2(.14+f*(.52+.12*id)+.14*ro*f,mix(.86,.34+.42*id+.34*ro,f));
  }
  // 葉の重なり(生け垣・蔦)
  float h=.05, v=.2;
  for(int l=0;l<4+uZ;l++){ float per=9.+float(l)*3.; vec2 x=(u+float(l)*.137)*per,i=floor(x),f=fract(x);
    for(int y=-1;y<=1+uZ;y++)for(int k=-1;k<=1+uZ;k++){ vec2 g=vec2(k,y),q=mod(i+g,per); vec2 o=hash22(q+float(l)*31.); float an=hash12(q+9.1+float(l))*6.283; vec2 d=vec2(cos(an),sin(an)), r=f-g-o; float a=dot(r,d), b=dot(r,vec2(-d.y,d.x)); float wd=.30*(1.-a*a*2.2); float e=(1.-abs(b)/max(wd,.01))*step(abs(a),.66);
      float hh=(.25+.16*float(l)+.2*hash12(q+4.))*step(.001,e)*(.75+.25*smoothstep(0.,.35,e))-.05*smoothstep(.06,.0,abs(b)); if(e>0.&&hh>h){h=hh; v=.20+.17*float(l)+.35*hash12(q+7.7)-.08*smoothstep(.05,.0,abs(b));} } }
  return vec2(h,v);
}
${X.TILE_OUT}`;
  const MSTR = [16, 9, 12, 14, 9, 9, 10, 10, 6, 9, 9, 9];

  let matTex = null;
  let pMat = null;
  let signTex = null;
  const bakeMaterials = function* () {
    const n = X.phone ? 320 : 512; // 電話では一回り小さく持つ(10MB 減る)
    matTex = X.texture(null, { w: n, h: n, d: MATS, format: 'rgba8', wrap: 'repeat', mips: true, target: 'array', aniso: 8 });
    yield* X.bakeTiles(pMat, matTex, MSTR, n);
  };

  // ======== 看板の絵(1枚の画布に並べる) ========
  // 上は 8列×4段の印(128px)。その下は行き先の名札(256×64px、4列)。'to:<ゾーン>' で引く
  const DECALS = {};
  const NAMES = {};
  const AW = 1024;
  const AH = 704;
  const decalUV = name => {
    const e = 4 / AW;
    const f = 4 / AH;
    const k = NAMES[name];
    if (k !== undefined) {
      const x = (k % 4) * 256;
      const y = 512 + Math.floor(k / 4) * 64;
      return [x / AW + e, y / AH + f, (x + 256) / AW - e, (y + 64) / AH - f];
    }
    const i = DECALS[name] === undefined ? 0 : DECALS[name];
    const x = (i % 8) * 128;
    const y = Math.floor(i / 8) * 128;
    return [x / AW + e, y / AH + f, (x + 128) / AW - e, (y + 128) / AH - f];
  };
  // 札に書く短い名前
  const shortName = z => (z.name.replace(/^第\d+拠点\s*/, '').replace(/^港湾都市\s*/, '').replace(/^月兎の郷\s*/, ''));
  const drawAtlas = () => {
    const c = document.createElement('canvas');
    c.width = AW;
    c.height = AH;
    const g = c.getContext('2d');
    let n = 0;
    const cell = (name, fn) => {
      DECALS[name] = n;
      g.save();
      g.beginPath();
      g.rect((n % 8) * 128, Math.floor(n / 8) * 128, 128, 128);
      g.clip();
      g.translate((n % 8) * 128 + 64, Math.floor(n / 8) * 128 + 64);
      g.lineJoin = 'round';
      g.lineCap = 'round';
      fn();
      g.restore();
      n++;
    };
    const poly = (pts, fill, stroke, lw) => {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.closePath();
      if (fill) {
        g.fillStyle = fill;
        g.fill();
      }
      if (stroke) {
        g.strokeStyle = stroke;
        g.lineWidth = lw || 4;
        g.stroke();
      }
    };
    const disc = (x, y, r, col) => {
      g.fillStyle = col;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fill();
    };
    const text = (s, size, col, y = 0) => {
      g.font = `900 ${size}px "Hiragino Mincho ProN","Yu Mincho",serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = col;
      g.fillText(s, 0, y);
    };
    const kanji = (s, col) => () => text(s, s.length > 1 ? 58 : 104, col, 4);
    cell('none', () => {});
    cell('inn', kanji('宿', '#f6e7bd'));
    cell('shop', kanji('道具', '#f6e7bd'));
    cell('smith', kanji('鍛冶', '#f4d9a4'));
    cell('guild', kanji('組合', '#f6e7bd'));
    cell('mage', kanji('魔術', '#dfe6ff'));
    cell('book', kanji('書庫', '#f6e7bd'));
    cell('port', kanji('船宿', '#f2f6fb'));
    // 星の紋(旗)
    cell('star', () => {
      const p = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * PI * 2 - PI / 2;
        const r = i % 2 ? 14 : i % 4 ? 30 : 52;
        p.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      poly(p, '#f3dc9a');
      disc(0, 0, 9, '#c99a3e');
    });
    // 月と兎(ルナリア)
    cell('moon', () => {
      disc(0, 0, 50, '#f4e6b0');
      g.fillStyle = 'rgba(120,96,150,.85)';
      g.beginPath();
      g.ellipse(2, 20, 17, 13, 0, 0, 7);
      g.ellipse(16, 4, 9, 8, 0, 0, 7);
      g.fill();
      for (const s of [0, 1]) {
        g.save();
        g.translate(14 + s * 9, -8);
        g.rotate(0.1 + s * 0.35);
        g.beginPath();
        g.ellipse(0, -10, 3.6, 13, 0, 0, 7);
        g.fill();
        g.restore();
      }
    });
    // 掲示板の紙 3種
    const paper = (tone, fn) => () => {
      g.fillStyle = 'rgba(30,16,6,.35)';
      g.fillRect(-46, -56, 98, 118);
      g.fillStyle = tone;
      g.fillRect(-50, -60, 98, 118);
      g.fillStyle = 'rgba(120,80,30,.16)';
      g.fillRect(-50, 40, 98, 18);
      fn();
      disc(-1, -52, 6, '#b8402e');
      disc(-3, -54, 2, '#f0a890');
    };
    const lines = (y0, y1, col) => {
      g.strokeStyle = col;
      g.lineWidth = 3.4;
      for (let y = y0; y < y1; y += 11) {
        g.beginPath();
        g.moveTo(-38, y);
        g.lineTo(-38 + 52 + ((y * 37) % 23), y);
        g.stroke();
      }
    };
    cell('paperA', paper('#f1e6c8', () => {
      g.font = '900 22px "Hiragino Mincho ProN",serif';
      g.textAlign = 'center';
      g.fillStyle = '#7a2a1c';
      g.fillText('討伐依頼', 0, -24);
      lines(-6, 46, 'rgba(70,46,26,.65)');
    }));
    cell('paperB', paper('#e8d6ae', () => {
      g.strokeStyle = '#5a4026';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(-34, 30);
      g.quadraticCurveTo(-12, -10, 8, 16);
      g.quadraticCurveTo(20, 30, 34, -14);
      g.stroke();
      g.strokeStyle = '#a03424';
      g.beginPath();
      g.moveTo(26, -24);
      g.lineTo(42, -6);
      g.moveTo(42, -24);
      g.lineTo(26, -6);
      g.stroke();
    }));
    cell('paperC', paper('#f6eedb', () => {
      lines(-34, 10, 'rgba(70,46,26,.6)');
      disc(22, 34, 13, 'rgba(170,40,30,.75)');
    }));
    // 羅針(道しるべ)・魚・三日月・剣
    cell('arrow', () => {
      poly([[-50, -12], [14, -12], [14, -34], [54, 0], [14, 34], [14, 12], [-50, 12]], '#f0e2bd');
    });
    cell('fish', () => {
      g.fillStyle = '#eef5fa';
      g.beginPath();
      g.ellipse(-6, 0, 40, 20, 0, 0, 7);
      g.fill();
      poly([[28, 0], [54, -20], [54, 20]], '#eef5fa');
      disc(-28, -5, 4, '#1d4468');
    });
    cell('rug', () => {
      g.fillStyle = '#8a2f2a';
      g.fillRect(-64, -64, 128, 128);
      g.strokeStyle = '#e0b860';
      g.lineWidth = 6;
      g.strokeRect(-52, -52, 104, 104);
      poly([[0, -40], [40, 0], [0, 40], [-40, 0]], '#2f5a66', '#e0b860', 5);
      poly([[0, -18], [18, 0], [0, 18], [-18, 0]], '#e0b860');
    });
    // 封印の文様(扉・石碑)
    const rune = k => () => {
      g.strokeStyle = '#fff';
      g.lineWidth = 6;
      for (let i = 0; i < 4; i++) {
        const y = -44 + i * 29;
        const h = N.rng(k * 31 + i);
        g.beginPath();
        g.moveTo(-26 + h() * 14, y);
        g.lineTo(-14 + h() * 30, y + 16);
        g.lineTo(20 + h() * 10, y + h() * 14);
        if (h() > 0.4) {
          g.moveTo(4, y - 6);
          g.lineTo(4 + h() * 12, y + 20);
        }
        g.stroke();
      }
    };
    cell('rune0', rune(3));
    cell('rune1', rune(8));
    cell('rune2', rune(15));
    cell('moonmark', () => {
      g.strokeStyle = '#fff';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(0, 0, 54, 0, 7);
      g.stroke();
      g.fillStyle = '#fff';
      g.beginPath();
      g.arc(0, 0, 40, 0.6, 5.68);
      g.quadraticCurveTo(-2, 0, 33, 22);
      g.fill();
      for (let i = 0; i < 8; i++) disc(Math.cos((i / 8) * 6.283) * 47, Math.sin((i / 8) * 6.283) * 47, 3, '#fff');
    });
    cell('starmark', () => {
      g.strokeStyle = '#fff';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(0, 0, 54, 0, 7);
      g.stroke();
      const p = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * PI * 2 - PI / 2;
        const r = i % 2 ? 17 : 46;
        p.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      poly(p, '#fff');
    });
    cell('book2', () => {
      g.fillStyle = '#f2e6c6';
      g.fillRect(-46, -30, 92, 58);
      g.strokeStyle = '#6b4a2c';
      g.lineWidth = 3;
      for (let i = 0; i < 5; i++) {
        g.beginPath();
        g.moveTo(-40, -20 + i * 10);
        g.lineTo(-6, -20 + i * 10);
        g.moveTo(6, -20 + i * 10);
        g.lineTo(40, -20 + i * 10);
        g.stroke();
      }
      g.fillStyle = 'rgba(80,50,20,.4)';
      g.fillRect(-2, -30, 4, 58);
    });
    cell('lock', () => {
      g.strokeStyle = '#fff';
      g.fillStyle = '#fff';
      g.lineWidth = 9;
      g.beginPath();
      g.arc(0, -12, 17, Math.PI, 0);
      g.lineTo(17, 0);
      g.moveTo(-17, -12);
      g.lineTo(-17, 0);
      g.stroke();
      g.fillRect(-28, -2, 56, 42);
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.arc(0, 14, 7, 0, 7);
      g.fill();
      g.fillRect(-3, 14, 6, 16);
    });
    cell('six', () => {
      // 六つの記録: 輪に並ぶ六つの印と、欠けた中央
      g.strokeStyle = '#fff';
      g.fillStyle = '#fff';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(0, 0, 40, 0, 7);
      g.stroke();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
        g.beginPath();
        g.moveTo(Math.cos(a) * 40, Math.sin(a) * 40);
        g.lineTo(Math.cos(a + Math.PI) * 14, Math.sin(a + Math.PI) * 14);
        g.stroke();
        g.beginPath();
        g.arc(Math.cos(a) * 40, Math.sin(a) * 40, 9, 0, 7);
        g.fill();
      }
      g.beginPath();
      g.arc(0, 0, 13, 0, 7);
      g.stroke();
    });
    cell('text', () => {
      g.fillStyle = '#fff';
      for (let y = 0; y < 6; y++) for (let x = 0; x < 7; x++) {
        const k = Math.sin(x * 7.3 + y * 13.7) * 43758.5;
        const f = k - Math.floor(k);
        if (f < 0.18) continue;
        g.fillRect(-46 + x * 13.5, -42 + y * 15, 4 + 6 * f, 2.6);
        g.fillRect(-46 + x * 13.5 + 3 * f, -42 + y * 15, 2.6, 8 * f + 2);
        if (f > 0.6) g.fillRect(-46 + x * 13.5, -36 + y * 15, 8, 2.4);
      }
    });
    cell('rest', kanji('憩', '#f6e7bd'));
    cell('notice', kanji('掲示', '#f6e7bd'));
    cell('ledger', () => lines(-40, 50, 'rgba(50,30,16,.75)'));
    // 出口の名札: よその土地から行ける所だけ
    const Z = G.DATA.zones;
    const to = [];
    for (const k in Z) for (const e of Z[k].exits || []) if (!to.includes(e.to) && Z[e.to]) to.push(e.to);
    to.slice(0, 12).forEach((id, i) => {
      NAMES['to:' + id] = i;
      const s = shortName(Z[id]);
      let size = 46;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      do g.font = `900 ${size}px "Hiragino Mincho ProN","Yu Mincho",serif`;
      while (g.measureText(s).width > 238 && --size > 20);
      g.lineJoin = 'round';
      g.lineWidth = 7;
      g.strokeStyle = 'rgba(24,12,4,.85)';
      const x = (i % 4) * 256 + 128;
      const y = 512 + Math.floor(i / 4) * 64 + 34;
      g.strokeText(s, x, y);
      g.fillStyle = '#fbeecb';
      g.fillText(s, x, y);
    });
    return c;
  };

  // ======== 部品づくり ========
  const LODS = 3; // 0 いつも 1 中距離まで 2 近くだけ
  class Builder {
    constructor() {
      // 頂点は型つき配列に直接書き、足りなくなったら倍に広げる
      this.cap = 4096;
      this.count = 0;
      this.pos = new Float32Array(this.cap * 3);
      this.nrm = new Int8Array(this.cap * 4);
      this.uv = new Float32Array(this.cap * 2);
      this.col = new Uint8Array(this.cap * 4);
      this.mt = new Uint8Array(this.cap * 4);
      this.lastC = null;
      this.c8 = [255, 255, 255];
      this.ix = [[], [], []];
      this.M = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
      this.stack = [];
      this.lod = 0;
      this.c = [1, 1, 1];
      this.layer = 0;
      this.kind = 0;
      this.par = 0;
      this.gloss = 0.1;
      this.flex = 0;
      this.ms = 1;
      this.rnd = N.rng(7);
    }
    grow() {
      this.cap *= 2;
      for (const [k, n] of [['pos', 3], ['nrm', 4], ['uv', 2], ['col', 4], ['mt', 4]]) {
        const a = this[k];
        const b = new a.constructor(this.cap * n);
        b.set(a);
        this[k] = b;
      }
    }
    // 位置と向きを決めて fn の中だけ有効にする
    at(x, y, z, yaw, fn) {
      this.stack.push(this.M.slice());
      this.move(x, y, z);
      if (yaw) this.rotY(yaw);
      fn(this);
      this.M = this.stack.pop();
      return this;
    }
    save(fn) {
      this.stack.push(this.M.slice());
      fn(this);
      this.M = this.stack.pop();
      return this;
    }
    move(x, y, z) {
      const m = this.M;
      for (let i = 0; i < 3; i++) m[9 + i] += m[i] * x + m[3 + i] * y + m[6 + i] * z;
      return this;
    }
    rotY(a) {
      const m = this.M;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let i = 0; i < 3; i++) {
        const r = m[i];
        const f = m[6 + i];
        m[i] = r * c - f * s;
        m[6 + i] = r * s + f * c;
      }
      return this;
    }
    rotX(a) {
      const m = this.M;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let i = 0; i < 3; i++) {
        const u = m[3 + i];
        const f = m[6 + i];
        m[3 + i] = u * c + f * s;
        m[6 + i] = f * c - u * s;
      }
      return this;
    }
    rotZ(a) {
      const m = this.M;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let i = 0; i < 3; i++) {
        const r = m[i];
        const u = m[3 + i];
        m[i] = r * c + u * s;
        m[3 + i] = u * c - r * s;
      }
      return this;
    }
    scale(s) {
      const m = this.M;
      for (let i = 0; i < 9; i++) m[i] *= s;
      return this;
    }
    // fn の中で変えた素材を元に戻す
    keep(fn) {
      const q = [this.layer, this.ms, this.c, this.kind, this.par, this.gloss, this.flex];
      fn(this);
      [this.layer, this.ms, this.c, this.kind, this.par, this.gloss, this.flex] = q;
      return this;
    }
    // 近くだけ・中距離までの部品
    near(fn) {
      return this.only(2, fn);
    }
    mid(fn) {
      return this.only(1, fn);
    }
    only(l, fn) {
      const o = this.lod;
      this.lod = Math.max(o, l);
      fn(this);
      this.lod = o;
      return this;
    }
    // 素材を選ぶ。o: { par:苔や光の量, gloss, flex:風でなびく量, kind }
    mat(name, hex, o) {
      const l = MAT[name];
      this.layer = l;
      this.ms = MSC[l];
      const c = typeof hex === 'string' ? X.lin(hex) : hex;
      this.c = c;
      this.kind = (o && o.kind) || (name === 'leaf' ? K.leaf : name === 'cloth' && o && o.flex ? K.cloth : 0);
      this.par = (o && o.par) || 0;
      this.gloss = o && o.gloss !== undefined ? o.gloss : GLOSS[l];
      this.flex = (o && o.flex) || 0;
      return this;
    }
    glow(kind, hex, par = 1, flex = 0) {
      this.layer = 0;
      this.ms = 1;
      this.c = X.lin(hex);
      this.kind = K[kind];
      this.par = par;
      this.gloss = 0.4;
      this.flex = flex;
      return this;
    }
    // 色だけ少し変える(1=そのまま)
    tone(k, fn) {
      const c = this.c;
      this.c = [c[0] * k, c[1] * k, c[2] * k];
      fn(this);
      this.c = c;
      return this;
    }
    v(x, y, z, nx, ny, nz, u, v) {
      const m = this.M;
      const i = this.count++;
      if (i >= this.cap) this.grow();
      const p = this.pos;
      const i3 = i * 3;
      const i4 = i * 4;
      p[i3] = m[0] * x + m[3] * y + m[6] * z + m[9];
      p[i3 + 1] = m[1] * x + m[4] * y + m[7] * z + m[10];
      p[i3 + 2] = m[2] * x + m[5] * y + m[8] * z + m[11];
      const a = m[0] * nx + m[3] * ny + m[6] * nz;
      const b = m[1] * nx + m[4] * ny + m[7] * nz;
      const c = m[2] * nx + m[5] * ny + m[8] * nz;
      const l = 127 / (Math.sqrt(a * a + b * b + c * c) || 1);
      const n = this.nrm;
      n[i4] = Math.round(a * l);
      n[i4 + 1] = Math.round(b * l);
      n[i4 + 2] = Math.round(c * l);
      n[i4 + 3] = 127;
      this.uv[i * 2] = u * this.ms;
      this.uv[i * 2 + 1] = v * this.ms;
      if (this.c !== this.lastC) {
        this.lastC = this.c;
        this.c8 = this.c.map(q => Math.round(Math.sqrt(clamp(q, 0, 1)) * 255));
      }
      const k = this.col;
      k[i4] = this.c8[0];
      k[i4 + 1] = this.c8[1];
      k[i4 + 2] = this.c8[2];
      k[i4 + 3] = clamp(this.par, 0, 1) * 255;
      const t = this.mt;
      t[i4] = this.layer;
      t[i4 + 1] = this.kind;
      t[i4 + 2] = clamp(this.gloss, 0, 1) * 255;
      t[i4 + 3] = clamp(this.flex, 0, 1) * 255;
      return i;
    }
    tri(a, b, c) {
      this.ix[this.lod].push(a, b, c);
    }
    // 四角形。a→b が U、a→d が V。uv を省くと長さから決める
    quad(a, b, c, d, uv, nr) {
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const f = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      let n = nr;
      if (!n) {
        const g = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const h = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
        n = [g[1] * h[2] - g[2] * h[1], g[2] * h[0] - g[0] * h[2], g[0] * h[1] - g[1] * h[0]];
      }
      let t = uv;
      if (!t) {
        const lu = Math.hypot(...e);
        const lv = Math.hypot(...f);
        const s = this.rnd() * 7;
        const r = this.rnd() * 7;
        t = [s, r, s + lu, r, s + lu, r + lv, s, r + lv];
      }
      const i = this.v(a[0], a[1], a[2], n[0], n[1], n[2], t[0], t[1]);
      this.v(b[0], b[1], b[2], n[0], n[1], n[2], t[2], t[3]);
      this.v(c[0], c[1], c[2], n[0], n[1], n[2], t[4], t[5]);
      this.v(d[0], d[1], d[2], n[0], n[1], n[2], t[6], t[7]);
      this.tri(i, i + 1, i + 2);
      this.tri(i, i + 2, i + 3);
      return this;
    }
    // 細かく割った四角形(遮蔽の陰影を乗せたい広い面)
    grid(a, b, c, d, nu, nv, bend) {
      const P = (s, t) => {
        const p = [0, 1, 2].map(i => lerp(lerp(a[i], b[i], s), lerp(d[i], c[i], s), t));
        return bend ? bend(p, s, t) : p;
      };
      const lu = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const lv = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
      const su = this.rnd() * 5;
      const sv = this.rnd() * 5;
      const id = [];
      for (let j = 0; j <= nv; j++) {
        for (let i = 0; i <= nu; i++) {
          const s = i / nu;
          const t = j / nv;
          const p = P(s, t);
          const e = 0.02;
          const q = P(s + (s < 0.5 ? e : -e), t);
          const r = P(s, t + (t < 0.5 ? e : -e));
          const k = (s < 0.5 ? 1 : -1) * (t < 0.5 ? 1 : -1);
          const x = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
          const y = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
          id.push(this.v(p[0], p[1], p[2], k * (x[1] * y[2] - x[2] * y[1]), k * (x[2] * y[0] - x[0] * y[2]), k * (x[0] * y[1] - x[1] * y[0]), su + s * lu, sv + t * lv));
        }
      }
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const o = j * (nu + 1) + i;
          this.tri(id[o], id[o + 1], id[o + nu + 2]);
          this.tri(id[o], id[o + nu + 2], id[o + nu + 1]);
        }
      }
      return this;
    }
    // 箱。x,z は中心、y は底。bev>0 で角を落とす。g: 木目の向き 'x'|'y'|'z'(省くと長い辺)
    box(x, y, z, w, h, d, bev = 0, g) {
      const a = w / 2;
      const b = h / 2;
      const c = d / 2;
      const long = g || (h >= w && h >= d ? 'y' : w >= d ? 'x' : 'z');
      return this.save(() => {
        this.move(x, y + b, z);
        const e = Math.min(bev, a * 0.6, b * 0.6, c * 0.6);
        const su = this.rnd() * 9;
        const sv = this.rnd() * 9;
        // 各面: 法線軸 n、面内の2軸 u,v
        const F = [
          [2, 0, 1, a, b, c],
          [0, 2, 1, c, b, a],
          [1, 0, 2, a, c, b],
        ];
        const ax = ['x', 'y', 'z'];
        for (const [ni, ui, vi, hu, hv, hn] of F) {
          for (const s of [-1, 1]) {
            const P = (p, q, r) => {
              const o = [0, 0, 0];
              o[ui] = p;
              o[vi] = q;
              o[ni] = r * s;
              return o;
            };
            const swap = ax[vi] === long;
            const U = (p, q) => (swap ? [su + q, sv + p + ni * 0.37] : [su + p, sv + q + ni * 0.37]);
            const nn = [0, 0, 0];
            nn[ni] = s;
            const A = hu - e;
            const B2 = hv - e;
            const t = [...U(-A, -B2), ...U(A, -B2), ...U(A, B2), ...U(-A, B2)];
            this.quad(P(-A, -B2, hn), P(A, -B2, hn), P(A, B2, hn), P(-A, B2, hn), t, nn);
          }
        }
        if (e <= 0) return;
        // 面取り: 稜ごとに1枚、少し明るく(擦れた角)
        // 遠くでは省く(1cm ほどのすきまは画素より細い)
        const cc = this.c;
        const ol = this.lod;
        this.lod = Math.max(ol, e >= 0.02 ? 1 : 2);
        this.c = [Math.min(1, cc[0] * 1.22), Math.min(1, cc[1] * 1.2), Math.min(1, cc[2] * 1.18)];
        for (const s of [-1, 1]) {
          for (const t of [-1, 1]) {
            const L = (p0, p1, p2, p3, n) => this.quad(p0, p1, p2, p3, null, n);
            L([-a + e, s * b, t * (c - e)], [a - e, s * b, t * (c - e)], [a - e, s * (b - e), t * c], [-a + e, s * (b - e), t * c], [0, s, t]);
            L([s * a, -b + e, t * (c - e)], [s * a, b - e, t * (c - e)], [s * (a - e), b - e, t * c], [s * (a - e), -b + e, t * c], [s, 0, t]);
            L([s * a, t * (b - e), -c + e], [s * a, t * (b - e), c - e], [s * (a - e), t * b, c - e], [s * (a - e), t * b, -c + e], [s, t, 0]);
          }
        }
        this.c = cc;
        this.lod = ol;
      });
    }
    // 二点を結ぶ角材
    beam(p, q, w, h, bev = 0) {
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const L = Math.hypot(...d) || 1e-3;
      return this.save(() => {
        this.move(p[0], p[1], p[2]);
        this.rotY(Math.atan2(d[0], d[2]));
        this.rotX(-Math.asin(clamp(d[1] / L, -1, 1)));
        this.box(0, -h / 2, L / 2, w, h, L, bev, 'z');
      });
    }
    // 回転体。prof: [[半径, 高さ], …] 下から上へ
    lathe(prof, seg = 10, o) {
      const a0 = (o && o.a0) || 0;
      const a1 = o && o.a1 !== undefined ? o.a1 : PI * 2;
      const su = this.rnd() * 5;
      const uk = o && o.uk ? o.uk : 1;
      const rows = [];
      let len = 0;
      const rm = Math.max(...prof.map(p => p[0]));
      const flat = o && o.flat;
      const Nn = prof.map((p, i) => {
        const q = prof[Math.max(0, i - 1)];
        const r = prof[Math.min(prof.length - 1, i + 1)];
        const dr = r[0] - q[0];
        const dy = r[1] - q[1];
        const l = Math.hypot(dr, dy) || 1;
        return [dy / l, -dr / l];
      });
      for (let i = 0; i < prof.length - 1; i++) {
        const p = prof[i];
        const q = prof[i + 1];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-4;
        const fn = [(q[1] - p[1]) / l, -(q[0] - p[0]) / l];
        // 折れの大きい所は面を分ける
        const soft = k => (!flat && Nn[k][0] * fn[0] + Nn[k][1] * fn[1] > 0.86 ? Nn[k] : fn);
        const n0 = soft(i);
        const n1 = soft(i + 1);
        const id = [];
        for (let k = 0; k <= seg; k++) {
          const t = a0 + ((a1 - a0) * k) / seg;
          const c = Math.cos(t);
          const s = Math.sin(t);
          const u = su + (k / seg) * (a1 - a0) * rm * uk;
          id.push(this.v(c * p[0], p[1], s * p[0], c * n0[0], n0[1], s * n0[0], u, len), this.v(c * q[0], q[1], s * q[0], c * n1[0], n1[1], s * n1[0], u, len + l));
        }
        for (let k = 0; k < seg; k++) {
          const b = k * 2;
          if (p[0] > 1e-4) this.tri(id[b], id[b + 2], id[b + 3]);
          if (q[0] > 1e-4) this.tri(id[b], id[b + 3], id[b + 1]);
        }
        len += l;
        rows.push(id);
      }
      return this;
    }
    cyl(x, y, z, r0, r1, h, seg = 8, cap = true) {
      return this.save(() => {
        this.move(x, y, z);
        const p = [[r0, 0], [r1, h]];
        if (cap) p.push([0, h]);
        this.lathe(p, seg);
      });
    }
    // 点列に沿う管
    tube(pts, r, seg = 6, r1) {
      const n = pts.length;
      let side = null;
      let len = 0;
      let prev = null;
      for (let i = 0; i < n; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(n - 1, i + 1)];
        let d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const l = Math.hypot(...d) || 1;
        d = d.map(v => v / l);
        if (!side) side = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
        const k = side[0] * d[0] + side[1] * d[1] + side[2] * d[2];
        let s = side.map((v, j) => v - d[j] * k);
        const sl = Math.hypot(...s) || 1;
        s = s.map(v => v / sl);
        side = s;
        const u = [d[1] * s[2] - d[2] * s[1], d[2] * s[0] - d[0] * s[2], d[0] * s[1] - d[1] * s[0]];
        if (i) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
        const rr = typeof r === 'function' ? r(i / (n - 1)) : r1 === undefined ? r : lerp(r, r1, i / (n - 1));
        const row = [];
        for (let j = 0; j <= seg; j++) {
          const t = (j / seg) * PI * 2;
          const c = Math.cos(t);
          const q = Math.sin(t);
          const nn = [0, 1, 2].map(m => s[m] * c + u[m] * q);
          row.push(this.v(pts[i][0] + nn[0] * rr, pts[i][1] + nn[1] * rr, pts[i][2] + nn[2] * rr, nn[0], nn[1], nn[2], len, (j / seg) * 6.28 * rr));
        }
        if (prev) {
          for (let j = 0; j < seg; j++) {
            this.tri(prev[j], row[j], row[j + 1]);
            this.tri(prev[j], row[j + 1], prev[j + 1]);
          }
        }
        prev = row;
      }
      return this;
    }
    // 平たい形の押し出し(看板の飾りなど)。pts は XY 平面・反時計回り、z=±d/2
    extrude(pts, d, bev = 0) {
      const n = pts.length;
      const h = d / 2;
      let area = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % n];
        area += a[0] * b[1] - a[1] * b[0];
      }
      const P = area < 0 ? pts.slice().reverse() : pts;
      const tris = earcut(P);
      // 面取り: 表裏の面を頂点の内向きに bev だけ縮め、あいだを斜めの帯でつなぐ
      let Q = P;
      if (bev) {
        Q = P.map((p, i) => {
          const q = P[(i + n - 1) % n];
          const r = P[(i + 1) % n];
          const l0 = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
          const l1 = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1;
          const mx = -(p[1] - q[1]) / l0 - (r[1] - p[1]) / l1;
          const my = (p[0] - q[0]) / l0 + (r[0] - p[0]) / l1;
          const m = mx * mx + my * my || 1;
          return [p[0] + (mx * 2 * bev) / Math.max(m, 0.8), p[1] + (my * 2 * bev) / Math.max(m, 0.8)];
        });
      }
      const hs = h - bev;
      for (const s of [-1, 1]) {
        const id = Q.map(p => this.v(p[0], p[1], s * h, 0, 0, s, p[0], p[1]));
        for (const t of tris) this.tri(id[t[0]], id[t[1]], id[t[2]]);
      }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = P[i];
        const b = P[j];
        const nx = b[1] - a[1];
        const ny = a[0] - b[0];
        this.quad([a[0], a[1], hs], [b[0], b[1], hs], [b[0], b[1], -hs], [a[0], a[1], -hs], null, [nx, ny, 0]);
        if (!bev) continue;
        const l = Math.hypot(nx, ny) || 1;
        for (const s of [-1, 1]) this.quad([a[0], a[1], s * hs], [b[0], b[1], s * hs], [Q[j][0], Q[j][1], s * h], [Q[i][0], Q[i][1], s * h], null, [nx / l, ny / l, s]);
      }
      return this;
    }
    // 楕円体。jig で形を崩す(袋・果物・石)
    ball(x, y, z, rx, ry, rz, seg = 8, jig = 0) {
      const R = Math.max(3, Math.round(seg * 0.6));
      const sd = this.rnd() * 50;
      const id = [];
      const P = (i, k) => {
        const a = (i / R) * PI - PI / 2;
        const t = (k / seg) * PI * 2;
        const c = Math.cos(a);
        const n = [Math.cos(t) * c, Math.sin(a), Math.sin(t) * c];
        const q = 1 + jig * N.perlin(n[0] * 1.7 + sd, n[1] * 1.7 + n[2] * 1.9);
        return [n, q];
      };
      for (let i = 0; i <= R; i++) {
        for (let k = 0; k <= seg; k++) {
          const [n, q] = P(i, k % seg);
          id.push(this.v(x + n[0] * rx * q, y + n[1] * ry * q, z + n[2] * rz * q, n[0] / rx, n[1] / ry, n[2] / rz, (k / seg) * 4 * rx, (i / R) * 3 * ry));
        }
      }
      for (let i = 0; i < R; i++) {
        for (let k = 0; k < seg; k++) {
          const o = i * (seg + 1) + k;
          if (i > 0) this.tri(id[o], id[o + seg + 1], id[o + 1]);
          if (i < R - 1) this.tri(id[o + 1], id[o + seg + 1], id[o + seg + 2]);
        }
      }
      return this;
    }
    // 葉むら: 楕円体の表面に小さな葉を散らす。cols は色の並び
    leaves(x, y, z, rx, ry, rz, n, size, cols, up = 0.35) {
      const R = this.rnd;
      const pal = cols.map(c => X.lin(c));
      this.layer = MAT.leaf;
      this.kind = K.leaf;
      this.gloss = 0.1;
      this.par = 0;
      this.ms = 1;
      for (let i = 0; i < n; i++) {
        const t = R() * PI * 2;
        const h = 1 - 2 * ((i + 0.5) / n);
        const c = Math.sqrt(1 - h * h);
        const d = [Math.cos(t) * c, h, Math.sin(t) * c];
        const k = 0.72 + 0.34 * R();
        const p = [x + d[0] * rx * k, y + d[1] * ry * k, z + d[2] * rz * k];
        const a = R() * PI * 2;
        let s = [Math.cos(a), 0.3 * (R() - 0.5), Math.sin(a)];
        const m = [d[0], d[1] + up, d[2]];
        const ml = Math.hypot(...m) || 1;
        const q = [s[1] * m[2] - s[2] * m[1], s[2] * m[0] - s[0] * m[2], s[0] * m[1] - s[1] * m[0]];
        const ql = Math.hypot(...q) || 1;
        s = [(q[1] * m[2] - q[2] * m[1]) / ql / ml, (q[2] * m[0] - q[0] * m[2]) / ql / ml, (q[0] * m[1] - q[1] * m[0]) / ql / ml];
        const z2 = size * (0.7 + 0.6 * R());
        const w = z2 * 0.42;
        const c0 = pal[Math.floor(R() * pal.length)];
        const sh = 0.62 + 0.38 * (0.5 + 0.5 * d[1]) * k;
        this.c = [c0[0] * sh, c0[1] * sh, c0[2] * sh];
        this.flex = 0.10 + 0.1 * R();
        const o = this.count;
        const e = [q[0] / ql, q[1] / ql, q[2] / ql];
        this.v(p[0] - s[0] * z2, p[1] - s[1] * z2, p[2] - s[2] * z2, m[0], m[1], m[2], 0, 0);
        this.v(p[0] + e[0] * w, p[1] + e[1] * w + size * 0.08, p[2] + e[2] * w, m[0], m[1], m[2], 1, 0);
        this.v(p[0] + s[0] * z2, p[1] + s[1] * z2, p[2] + s[2] * z2, m[0], m[1], m[2], 1, 1);
        this.v(p[0] - e[0] * w, p[1] - e[1] * w + size * 0.08, p[2] - e[2] * w, m[0], m[1], m[2], 0, 1);
        this.tri(o, o + 1, o + 2);
        this.tri(o, o + 2, o + 3);
      }
      return this;
    }
    // 小さな花: 5枚の花びら(先を起こした星形)。近くでは中心の黄色も付ける
    bloom(x, y, z, r, hex, nx = 0, ny = 1, nz = 0.3) {
      this.layer = MAT.leaf;
      this.kind = K.leaf;
      this.gloss = 0;
      this.ms = 1;
      this.par = 1;
      this.flex = 0.12;
      const c = X.lin(hex);
      const l = Math.hypot(nx, ny, nz);
      const n = [nx / l, ny / l, nz / l];
      const s = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [n[2], 0, -n[0]];
      const sl = Math.hypot(...s);
      const a = s.map(v => v / sl);
      const b = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]];
      this.c = [c[0] * 0.5, c[1] * 0.42, c[2] * 0.36];
      const o = this.v(x, y, z, n[0], n[1], n[2], 0, 0);
      const ph = this.rnd() * 6;
      for (let i = 0; i < 10; i++) {
        const t = ph + (i / 10) * PI * 2;
        const q = i % 2 ? r * 0.52 : r * 1.08;
        const k = i % 2 ? 0.78 : 1;
        this.c = [c[0] * k, c[1] * k, c[2] * k];
        const u = Math.cos(t) * q;
        const w = Math.sin(t) * q;
        const h = i % 2 ? r * 0.12 : r * 0.34;
        this.v(x + a[0] * u + b[0] * w + n[0] * h, y + a[1] * u + b[1] * w + n[1] * h, z + a[2] * u + b[2] * w + n[2] * h, n[0] + a[0] * u * 4, n[1] + a[1] * u * 4, n[2] + a[2] * u * 4, 1, 1);
      }
      for (let i = 0; i < 10; i++) this.tri(o, o + 1 + i, o + 1 + ((i + 1) % 10));
      return this;
    }
    // 看板の絵を貼った板。幅 w 高さ h、+Z 向き、中心 x,y
    decal(name, x, y, z, w, h, baseHex, o) {
      const [u0, v0, u1, v1] = decalUV(name);
      this.layer = o && o.layer ? MAT[o.layer] : MAT.plank;
      this.kind = o && o.rune ? K.rune : K.decal;
      this.ms = 1;
      this.gloss = 0.1;
      this.par = o && o.par !== undefined ? o.par : 1;
      this.flex = (o && o.flex) || 0;
      this.c = X.lin(baseHex);
      const a = w / 2;
      const b = h / 2;
      return this.quad([x - a, y - b, z], [x + a, y - b, z], [x + a, y + b, z], [x - a, y + b, z], [u0, v1, u1, v1, u1, v0, u0, v0], [0, 0, 1]);
    }
    bounds() {
      const P = this.pos;
      const lo = [1e9, 1e9, 1e9];
      const hi = [-1e9, -1e9, -1e9];
      for (let i = 0, k = 0; i < this.count; i++) {
        for (let j = 0; j < 3; j++, k++) {
          const q = P[k];
          if (q < lo[j]) lo[j] = q;
          if (q > hi[j]) hi[j] = q;
        }
      }
      return { lo, hi };
    }
    // 遮蔽: 粗い升目に形を写し、頂点から半球へ短い光線を飛ばす。軒下・樽のすきま・壁ぎわが自然に沈む
    bakeAO(groundY) {
      const P = this.pos;
      const n = this.count;
      if (!n) return;
      const REACH = 1.75;
      const { lo, hi } = this.bounds();
      // 光線の届く分だけ外側に余白を取り、内側のループから範囲の判定をなくす
      const o = lo.map(v => v - REACH);
      const ext = hi.map((v, i) => v + REACH - o[i]);
      const D = ext.map(v => Math.min(200, Math.ceil(v / 0.15)));
      const k = D.map((v, i) => (v - 1) / ext[i]);
      const Dx = D[0];
      const Dxy = D[0] * D[1];
      const V = new Uint8Array(Dxy * D[2]);
      const gh = Math.floor((groundY - o[1]) * k[1]);
      for (let z = 0; z < D[2]; z++) for (let y = 0; y < Math.min(gh, D[1]); y++) V.fill(1, Dx * y + Dxy * z, Dx * y + Dxy * z + Dx);
      for (let l = 0; l < LODS; l++) {
        const I = this.ix[l];
        for (let i = 0; i < I.length; i += 3) {
          const kind = this.mt[I[i] * 4 + 1];
          if (kind === K.leaf || kind === K.veil) continue;
          const a = I[i] * 3;
          const b = I[i + 1] * 3;
          const c = I[i + 2] * 3;
          const ax = (P[a] - o[0]) * k[0];
          const ay = (P[a + 1] - o[1]) * k[1];
          const az = (P[a + 2] - o[2]) * k[2];
          const bx = (P[b] - o[0]) * k[0] - ax;
          const by = (P[b + 1] - o[1]) * k[1] - ay;
          const bz = (P[b + 2] - o[2]) * k[2] - az;
          const cx = (P[c] - o[0]) * k[0] - ax;
          const cy = (P[c + 1] - o[1]) * k[1] - ay;
          const cz = (P[c + 2] - o[2]) * k[2] - az;
          const nu = Math.max(1, Math.ceil(Math.max(Math.abs(bx), Math.abs(by), Math.abs(bz)) * 1.2));
          const nv = Math.max(1, Math.ceil(Math.max(Math.abs(cx), Math.abs(cy), Math.abs(cz)) * 1.2));
          for (let u = 0; u <= nu; u++) {
            const s = u / nu;
            for (let v = 0; v <= nv * (1 - s) + 1e-6; v++) {
              const t = v / nv;
              V[((ax + bx * s + cx * t) | 0) + Dx * ((ay + by * s + cy * t) | 0) + Dxy * ((az + bz * s + cz * t) | 0)] = 1;
            }
          }
        }
      }
      const R = [];
      for (const d of DIRS) for (const s of STEPS) R.push(d[0] * s * k[0], d[1] * s * k[1], d[2] * s * k[2]);
      const Q = this.nrm;
      const ND = DIRS.length;
      const NS = STEPS.length;
      let li = -1;
      for (let i = 0; i < n; i++) {
        const x = P[i * 3];
        const y = P[i * 3 + 1];
        const z = P[i * 3 + 2];
        // 向きが同じで 16cm 以内の隣は、同じ値で足りる
        if (li >= 0 && Q[i * 4] === Q[li * 4] && Q[i * 4 + 1] === Q[li * 4 + 1] && Q[i * 4 + 2] === Q[li * 4 + 2]) {
          const ex = x - P[li * 3];
          const ey = y - P[li * 3 + 1];
          const ez = z - P[li * 3 + 2];
          if (ex * ex + ey * ey + ez * ez < 0.026) {
            Q[i * 4 + 3] = Q[li * 4 + 3];
            continue;
          }
        }
        li = i;
        const nx = Q[i * 4] / 127;
        const ny = Q[i * 4 + 1] / 127;
        const nz = Q[i * 4 + 2] / 127;
        const fx = (x + nx * 0.12 - o[0]) * k[0];
        const fy = (y + ny * 0.12 - o[1]) * k[1];
        const fz = (z + nz * 0.12 - o[2]) * k[2];
        let occ = 0;
        let sum = 0;
        for (let j = 0; j < ND; j++) {
          const d = DIRS[j];
          const w = nx * d[0] + ny * d[1] + nz * d[2];
          if (w < 0.12) continue;
          sum += w;
          for (let q = 0, r = j * NS * 3; q < NS; q++, r += 3) {
            if (V[((fx + R[r]) | 0) + Dx * ((fy + R[r + 1]) | 0) + Dxy * ((fz + R[r + 2]) | 0)] === 1) {
              occ += w * (1 - STEPS[q] / 2.4);
              break;
            }
          }
        }
        Q[i * 4 + 3] = (sum ? clamp(1 - (occ / sum) * 0.95, 0.12, 1) : 1) * 127;
      }
    }
  }
  // 半球に散らした方向(正二十面体の頂点+中間)
  const STEPS = [0.22, 0.45, 0.85, 1.5];
  const DIRS = [];
  for (let i = 0; i < 16; i++) {
    const y = 1 - (2 * (i + 0.5)) / 16;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    DIRS.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  // 耳切りによる多角形の三角分割(反時計回り)
  const earcut = P => {
    const id = P.map((_, i) => i);
    const out = [];
    const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    let guard = 0;
    while (id.length > 3 && guard++ < 500) {
      let cut = false;
      for (let i = 0; i < id.length; i++) {
        const a = id[(i + id.length - 1) % id.length];
        const b = id[i];
        const c = id[(i + 1) % id.length];
        if (cr(P[a], P[b], P[c]) <= 1e-9) continue;
        let ok = true;
        for (const j of id) {
          if (j === a || j === b || j === c) continue;
          if (cr(P[a], P[b], P[j]) >= 0 && cr(P[b], P[c], P[j]) >= 0 && cr(P[c], P[a], P[j]) >= 0) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        out.push([a, b, c]);
        id.splice(i, 1);
        cut = true;
        break;
      }
      if (!cut) break;
    }
    if (id.length === 3) out.push(id);
    return out;
  };

  // ======== シェーダ ========
  const VS = `
#include <frame>
#include <util>
#include <wind>
#include <ground>
in vec3 aPos; in vec4 aNrm; in vec2 aUV; in vec4 aCol; in vec4 aMat;
in vec4 iA,iB,iC,iD;
uniform float uInst; // 1=同じ形をたくさん置く描き方(置き場所を iA〜iC、色かけを iD で渡す)
uniform vec2 uGone; // x 丸ごと消える度合い(門など) y 視線をよけて、下の 1m を残して退く度合い(家・石像)
out vec4 vI;
out vec3 vP; out vec4 vN; out vec2 vT; out vec4 vC; out vec4 vM; out vec3 vL;
void main(){
  vec3 p=aPos, n=aNrm.xyz; vL=aPos;
  vI=vec4(0.);
  if(uInst>.5){
    p=vec3(dot(iA,vec4(aPos,1.)),dot(iB,vec4(aPos,1.)),dot(iC,vec4(aPos,1.)));
    n=vec3(dot(iA.xyz,n),dot(iB.xyz,n),dot(iC.xyz,n)); vI=iD;
  }
  float fx=aMat.w/255.;
  if(fx>0.){ // 布と葉: 風下へふくらみ、波が走る
    float ph=dot(p,vec3(1.7,1.1,1.3)); vec2 w=uWind.xy*(.35+.65*uWind.z); float s=sin(uTime*2.3+ph)+.5*sin(uTime*4.1+ph*2.3);
    if(aMat.y>4.5) p.xz+=w*fx*(.10+.12*s); else { p.xz+=w*fx*(.22+.20*s); p.y+=fx*.05*s; n=normalize(n+vec3(w.x,0.,w.y)*fx*.7*cos(uTime*2.3+ph)); }
  }
  vP=p; vN=vec4(n,aNrm.w); vT=aUV; vC=aCol; vM=aMat;
#ifndef DEPTH
  // 視線をよけて退く家: 前半で 1m より上が薄れて消え、後半は、0.9m までつぶした屋根がふたとして現れる(中がからっぽに見えないように。動いて下りる所は見せない)
  if(uGone.y>.5){ float b=max(textureLod(uHeightMap,mapUV(p.xz),0.).r,uHero.y)+.88; if(p.y>b) p.y=b+(p.y-b)*.015; vP=p; }
#endif
#ifdef DEPTH
  gl_Position=uShadowVP*vec4(p,1.);
#else
  gl_Position=uViewProj*vec4(p,1.);
#endif
}`;
  const FS = `
#include <frame>
#include <lighting>
#include <ground>
#include <dissolve>
#include <output>
uniform highp sampler2DArray uPMat; uniform sampler2D uSign; uniform float uLamp, uInst; uniform vec2 uGone;
in vec3 vP; in vec4 vN; in vec2 vT; in vec4 vC; in vec4 vM; in vec3 vL;
in vec4 vI;
vec2 turn(vec2 v, float a){ float c=cos(a), s=sin(a); return vec2(c*v.x-s*v.y,s*v.x+c*v.y); }
vec3 perturb(vec3 N, vec2 n, float k){
  vec3 dx=dFdx(vP), dy=dFdy(vP); vec2 tx=dFdx(vT), ty=dFdy(vT); vec3 a=cross(dy,N), b=cross(N,dx);
  vec3 T=a*tx.x+b*ty.x, B=a*tx.y+b*ty.y; float m=max(dot(T,T),dot(B,B)); if(m<1e-16) return N;
  return normalize(N+(T*n.x+B*n.y)*inversesqrt(m)*k);
}
void main(){
  if(uGone.x>0. && ign(gl_FragCoord.xy)<uGone.x) discard;
  float gh=vP.y-textureLod(uHeightMap,mapUV(vP.xz),0.).r, low=lowKeep(vP,vP.y-gh);
  if(uGone.y>0.){ float up=1.-low; if(uGone.y>.5){ up=smoothstep(.84,.88,vP.y-max(vP.y-gh,uHero.y)); low=1.; } if(ign(gl_FragCoord.xy)<(1.-abs(uGone.y*2.-1.))*up) discard; }
  if(uInst>.5 && ign(gl_FragCoord.xy)>=max(vI.w,low)+.001) discard;
  dissolveTop(vP,low);
  vec3 V=normalize(uCamPos-vP), N=normalize(vN.xyz);
  vec3 fN=cross(dFdx(vP),dFdy(vP)); fN*=dot(fN,V)<0.?-1.:1.; if(dot(fN,N)<0.) N=-N; // 薄い面は裏からも光を受ける
  float kind=vM.y, layer=vM.x; vec3 c=vC.rgb*vC.rgb; Surface s=surface(c,N); s.ao=vN.w; s.gloss=vM.z/255.; s.rim=.18;
  vec2 wq=abs(N.y)>.7?vP.xz:vec2(vP.x+vP.z,vP.y); float nb=texture(uNoise,wq*.13).r, nf=texture(uNoise,wq*.61).g;
  if(kind<.5||(kind>3.5&&kind<4.5)||(kind>5.5&&kind<7.5)){
    bool dc=kind>5.5; vec2 uv=dc?vec2(dot(vP,vec3(.45,0.,.45)),vP.y*.5):vT;
    vec4 m=texture(uPMat,vec3(uv,layer)); float far=smoothstep(10.,45.,distance(vP,uCamPos));
    vec3 mean=c*.80; s.albedo=mix(c*(.36+1.12*m.a),mean*1.12,far*.35); s.ao=mix(1.,s.ao,.88)*mix(.60+.52*m.b,.90,far*.6);
    if(!dc) s.normal=perturb(N,m.xy*2.-1.,(layer>3.5&&layer<5.5?1.15:1.)*(1.-far*.6));
    // 風雨: 大きな色むら、裾の土はね、北面と上面の苔
    s.albedo*=.80+.42*nb; float up=s.normal.y;
    float damp=smoothstep(.75,.0,gh+.35*(nf-.5))*step(-.5,gh); s.albedo*=mix(vec3(1.),vec3(.60,.54,.46),damp*.62*step(kind,.5));
    if(kind<.5&&vC.a>0.&&abs(layer-7.)>.5){ float mo=smoothstep(.46,.70,nb*.6+nf*.45+.18*up+.16*damp-.10+.25*(1.-m.b)*step(.2,up))*vC.a; s.albedo=mix(s.albedo,uGrassB.rgb*(.30+.55*m.a),mo*.85); s.gloss*=1.-mo; }
    if(layer>6.5&&layer<7.5){ s.metal=.80; float ru=smoothstep(.50,.72,nf)*vC.a; s.albedo=mix(s.albedo,vec3(.16,.075,.035),ru*.6); s.gloss*=1.-.5*ru; }
    if(layer>7.5&&layer<8.5){ s.trans=.35; s.rim=.10; }
    if(dc){ vec4 d=texture(uSign,vT); if(kind<6.5) s.albedo=mix(s.albedo,d.rgb*d.rgb*(.75+.35*m.a),d.a*vC.a); else { float pu=.72+.28*sin(uTime*1.3+vP.y*2.); s.albedo=c*.25; s.emissive=c*d.a*vC.a*2.6*pu; if(d.a<.12) discard; } }
    s.gloss=max(s.gloss,uMisc.y*.45*step(.2,up+.3)); s.albedo*=1.-.30*uMisc.y; s.albedo=snowOn(s.albedo,up,nf);
  } else if(kind<1.5){ // 窓: 昼は空を映し、夜は部屋の灯りがともる
    vec3 R=normalize(cross(vec3(0.,1.,0.),N)+1e-4); vec3 T=vec3(dot(V,R),V.y,max(dot(V,N),.12)); vec2 q=vT-T.xy/T.z*.55;
    float sd=hash12(floor(vC.aa*255.)+3.1); float room=.55+.45*texture(uNoise,q*.17+sd).r; float sh=smoothstep(.02,-.02,abs(fract(q.x*.55+sd)-.5)-.10-.08*sd)*step(q.y,.35);
    float cu=smoothstep(.30,.42,abs(vT.x)+.05*sin(vT.y*9.+sd*8.)); // 引いたカーテン
    vec3 warm=mix(vec3(1.,.36,.07),vec3(1.,.56,.18),room); float on=uLamp*step(.02,vC.a);
    s.albedo=vec3(.030,.036,.045)+vec3(.10,.07,.05)*cu; s.gloss=.86; s.rim=.1; s.normal=normalize(N+vec3(nf-.5,nb-.5,nf-.5)*.03);
    s.emissive=warm*c*on*(1.55*room*(1.-.72*sh)*(1.-.45*cu)+.22)*(.9+.1*sin(uTime*(1.1+sd)+sd*9.));
  } else if(kind<2.5){ // 灯り・行灯の紙: 芯が明るい
    float fr=max(dot(N,V),0.); float fl=.92+.08*sin(uTime*7.+vP.x*3.)*sin(uTime*3.1+vP.z); s.albedo=c*.8; s.trans=.6; s.gloss=.05;
    s.emissive=c*(.10+uLamp*(1.1+2.6*fr*fr)*fl)*vC.a*mix(vec3(1.,.62,.32),vec3(1.),fr);
  } else if(kind<3.5){ // 結晶: 面の奥から光る
    // 面は平らに立て、奥の割れ目の面を屈折ごしに見せる(ざらつかせると砂糖菓子に見える)
    N=normalize(mix(N,normalize(fN),.9)); float fr=pow(1.-max(dot(N,V),0.),3.), pu=.86+.14*sin(uTime*1.1+vP.x*.7+vP.z*.9);
    vec3 I=refract(-V,N,.68), g=I*1.9+vP*vec3(1.1,.55,1.1), f=abs(fract(g)-.5)*2., id=floor(g); float cell=hash12(id.xy+id.z*7.3), lim=max(f.x,max(f.y,f.z)), crack=smoothstep(.90,.985,lim)*(1.-smoothstep(.02,.10,fwidth(lim)));
    float tip=smoothstep(.0,1.6,gh); s.albedo=c*.30; s.gloss=.97; s.rim=.5; s.normal=N;
    float gl=pow(max(dot(I,-uKeyDir.xyz),0.),5.); vec3 sk=mix(uHorizon.rgb,uZenith.rgb,clamp(reflect(-V,N).y,0.,1.));
    s.emissive=c*vC.a*pu*(.10+.62*cell*cell+.55*crack+.22*tip+.25*uLamp)+c*uKeyCol.rgb*gl*.55+sk*fr*.55+mix(c,vec3(1.),.4)*crack*.10*vC.a;
  } else if(kind<5.5){ // 葉と花
    s.trans=.55; s.gloss=.08; s.rim=.25; s.albedo*=.82+.40*nf; if(vC.a>.5) s.trans=.8;
  } else if(kind<8.5){ // 熾火
    vec2 q=vP.xz+vP.y*vec2(.73,1.21); float a=texture(uNoise,q*.55+uTime*.02).b, b=texture(uNoise,q*1.3-uTime*.05).g; float h=smoothstep(.35,.85,a*.7+b*.5); s.albedo=vec3(.03,.025,.02); s.emissive=mix(vec3(.5,.05,.01),vec3(4.2,1.5,.3),h)*(.35+h)*vC.a;
  } else { // 渦の膜: 縁から中心へ巻き込む光の流れ
    if(uInst>.5) c=vI.rgb;
    float r=length(vT); float a1=2.8*(1.-r)+uTime*.35, a2=4.6*(1.-r)-uTime*.55; vec2 q1=turn(vT,a1), q2=turn(vT,a2);
    float n1=texture(uNoise,q1*.42+.3).r, n2=texture(uNoise,q2*.85+.7).g; float st=smoothstep(.42,.78,n1*.62+n2*.48); float core=pow(max(0.,1.-r),2.2), rim=smoothstep(.72,1.,r);
    s.albedo=vec3(.01); s.gloss=.2; s.emissive=(c*(.16+1.7*st*st+.9*rim)+mix(c,vec3(1.),.5)*core*1.6)*(1.-.62*uLamp);
  }
  if(uInst>.5){
    if(kind>6.5&&kind<7.5) s.emissive*=vI.rgb*(.85-.35*uLamp);
    else if(kind<8.5) s.emissive+=vI.rgb*(.35+.65*pow(1.-max(dot(N,V),0.),2.));
  }
  if(uGone.y>.01) outColor=encodeColor(applyFog(shadeWith(s,vP,V,mix(shadowAt(vP,s.normal),1.,uGone.y*.8)*cloudShadow(vP.xz)),vP),1.); else // 退いた家の中とふたは、消えた屋根の影で暗くしない
  outColor=encodeColor(applyFog(shade(s,vP,V),vP),1.);
}`;

  // ---- 炎・煙・火の粉・光の柱: 頂点だけで動く板。1回で描く ----
  const VS_FX = `
#include <frame>
in vec2 aX; in vec4 iA,iB,iC; // iA: 位置,種類 iB: 大きさ,速さ,乱数,寿命 iC: 色,濃さ
out vec2 vT; out vec4 vC; out float vK; out vec3 vP; out float vA; out float vS;
uniform float uLamp;
void main(){
  float k=iA.w, sd=iB.z; vec3 p=iA.xyz; vec3 R=vec3(uView[0][0],uView[1][0],uView[2][0]), U=vec3(uView[0][1],uView[1][1],uView[2][1]); vec2 q=aX; float a=1.; float age=fract(uTime/iB.w+sd);
  float sz=iB.x; vec2 w=uWind.xy*(.3+.7*uWind.z); vec3 up=vec3(0.,1.,0.);
  if(k<.5){ // 煙: 昇りながら広がり、風下へ流れる
    float y=age*iB.y*iB.w; p.y+=y; p.xz+=w*(age*age*iB.w*.55)+vec2(sin(sd*40.+age*5.),cos(sd*31.+age*4.))*.12*age; sz*=.35+1.5*age; a=smoothstep(0.,.10,age)*pow(1.-age,1.4)*(.45+.55*uLamp); float an=sd*6.283+age*.8; q=mat2(cos(an),sin(an),-sin(an),cos(an))*q; p+=(R*q.x+U*q.y)*sz;
  } else if(k<1.5){ // 炎: 根元を据えて揺れる
    float h=1.+.18*sin(uTime*11.+sd*20.)+.12*sin(uTime*17.+sd*9.); p+=R*q.x*sz*.62+up*(q.y*.5+.5)*sz*1.7*h; p.xz+=w*.10*(q.y*.5+.5)*sz;
  } else if(k<2.5){ // 火の粉
    float y=age*iB.y*iB.w; p.y+=y; p.x+=sin(sd*50.+age*9.)*.16*age*2.+w.x*age*.5; p.z+=cos(sd*37.+age*7.)*.16*age*2.+w.y*age*.5; a=pow(1.-age,1.5); p+=(R*q.x+U*q.y)*sz;
  } else if(k<3.5){ // 灯りのにじみ
    p+=(R*q.x+U*q.y)*sz; p+=(uCamPos-p)*min(.25/max(distance(uCamPos,p),.3),.4); a=(iB.y>.5?1.:uLamp)*smoothstep(.8,2.4,distance(uCamPos,iA.xyz)); // 鼻先の灯りが画面いっぱいの玉にならないように
  } else { // 漂う光の粒
    p+=vec3(sin(uTime*.5+sd*30.),.6*sin(uTime*.7+sd*17.)+age*iB.y,cos(uTime*.43+sd*23.))*vec3(.35,1.,.35); a=sin(age*3.1416); p+=(R*q.x+U*q.y)*sz;
  }
  vT=aX; vC=iC; vK=k; vP=p; vA=a*iC.w; vS=sd; gl_Position=uViewProj*vec4(p,1.);
}`;
  const FS_FX = `
#include <frame>
#include <lighting>
#include <output>
uniform highp sampler2D uSceneDepth;
in vec2 vT; in vec4 vC; in float vK; in vec3 vP; in float vA; in float vS;
float lz(float z){ return .1*2./(1.0002-z); }
void main(){
  float r=length(vT); float d0=lz(textureLod(uSceneDepth,gl_FragCoord.xy*uRes.zw,0.).r), d1=lz(gl_FragCoord.z); float soft=sat((d0-d1)*3.+.15);
  if(vK<.5){ if(r>1.) discard; float n=texture(uNoise,vT*.28+vS*3.+uTime*.015).r, f=texture(uNoise,vT*.7+vS+uTime*.03).g; float a=smoothstep(1.,.25,r+.9*(.5-n)+.3*(.5-f))*vA*soft;
    vec3 L=ambient(vec3(0.,.6,0.))*1.1+uKeyCol.rgb*.30; vec3 c=applyFog(vC.rgb*L,vP); outColor=vec4(encodeColor(c,1.).rgb*a,a); return; }
  if(vK<1.5){ float y=vT.y*.5+.5; float n=texture(uNoise,vec2(vT.x*.22+vS,y*.30-uTime*.95+vS*5.)).r, m=texture(uNoise,vec2(vT.x*.5-vS,y*.7-uTime*1.7)).g; float x=vT.x+(n-.5)*1.1*y; float w=(1.-y)*(.35+1.1*sqrt(max(y,.0)))*1.05;
    float a=smoothstep(w,w*.35,abs(x)+(m-.5)*.45*y)*smoothstep(0.,.10,y)*smoothstep(1.,.55,y); float core=smoothstep(.75,.0,abs(x)/max(w,.02)+y*.9); vec3 c=mix(vec3(2.6,.42,.05),vec3(4.2,2.0,.55),core)*vC.rgb; a*=vA; outColor=vec4(encodeColor(c,1.).rgb*a,a*.55); return; }
  float g=max(0.,1.-r); g*=g; float a=g*vA*(vK>2.5&&vK<3.5?soft:1.); if(a<.002) discard; outColor=vec4(encodeColor(vC.rgb,1.).rgb*a,0.);
}`;

  // ======== かたまり(クラスタ)とゾーン ========
  let zoneMesh = null;
  let clusters = [];
  let fxMesh = null;
  let fxN = 0;
  let pMain = null;
  let pDepth = null;
  let pFx = null;
  let ready = false;
  let broken = false;

  // 例外が出たら自分だけ止まる。レイヤーの見張りを持つ土台(X.initLayer がある)へは例外を渡し、
  // 代役の家を出してもらう。土台は次のマップでもう一度呼ぶので、用意と組み立ての入口(retry)では仕切り直す
  const guard = (fn, retry) => function (...a) {
    if (retry === 'init' || (retry && ready)) broken = false;
    if (broken) return undefined;
    try {
      return fn.apply(this, a);
    } catch (e) {
      broken = true;
      props.error = String((e && e.stack) || e).slice(0, 600);
      if (X.initLayer) throw e;
      console.warn('gfx props:', e && e.message, e && e.stack && e.stack.split('\n')[1]);
      return undefined;
    }
  };

  // 組み上がった Builder を頂点配列へ
  // 影の絵に写る三角形だけを拾う。下を向く面(光は必ず上から来る)と、手のひらより小さい面は影に出ない
  const castIx = (b, fine) => {
    const p = b.pos;
    const out = [];
    for (let l = 0; l < (fine ? 2 : 1); l++) {
      const ix = b.ix[l];
      for (let i = 0; i < ix.length; i += 3) {
        const a = ix[i] * 3;
        const u = ix[i + 1] * 3;
        const v = ix[i + 2] * 3;
        if (b.nrm[ix[i] * 4 + 1] < -90 && b.nrm[ix[i + 1] * 4 + 1] < -90) continue;
        const ax = p[u] - p[a];
        const ay = p[u + 1] - p[a + 1];
        const az = p[u + 2] - p[a + 2];
        const bx = p[v] - p[a];
        const by = p[v + 1] - p[a + 1];
        const bz = p[v + 2] - p[a + 2];
        const s = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx) / 2;
        if (s > (fine ? 0.006 : 0.022)) out.push(ix[i], ix[i + 1], ix[i + 2]);
      }
    }
    return out;
  };
  const pack = (Bs, shade) => {
    let nv = 0;
    let ni = 0;
    for (const b of Bs) {
      nv += b.count;
      for (const l of b.ix) ni += l.length;
      if (!shade || b.noShadow) continue;
      b.cast = [castIx(b, false), castIx(b, true)];
      ni += b.cast[0].length + b.cast[1].length;
    }
    const P = new Float32Array(nv * 3);
    const Nn = new Int8Array(nv * 4);
    const U = new Float32Array(nv * 2);
    const C = new Uint8Array(nv * 4);
    const M = new Uint8Array(nv * 4);
    const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let o = 0;
    let io = 0;
    const out = [];
    for (const b of Bs) {
      const n = b.count;
      P.set(b.pos.subarray(0, n * 3), o * 3);
      U.set(b.uv.subarray(0, n * 2), o * 2);
      Nn.set(b.nrm.subarray(0, n * 4), o * 4);
      C.set(b.col.subarray(0, n * 4), o * 4);
      M.set(b.mt.subarray(0, n * 4), o * 4);
      const first = io;
      const cnt = [];
      for (let l = 0; l < LODS; l++) {
        for (const q of b.ix[l]) I[io++] = q + o;
        cnt.push(io - first);
      }
      const { lo, hi } = b.bounds();
      const ce = lo.map((v, i) => (v + hi[i]) / 2);
      out.push({ first, cnt, cast: [], at: o, c: ce, r: n ? Math.hypot(hi[0] - ce[0], hi[1] - ce[1], hi[2] - ce[2]) : 0, half: [hi[0] - ce[0], hi[1] - ce[1], hi[2] - ce[2]], name: b.name || '', noShadow: !!b.noShadow, far: b.far || 0, gate: b.gate || null, ring: b.ring || null, fence: !!b.fence });
      o += n;
    }
    // 影の三角形は、段ごとに全部のかたまりを続けて並べる。隣り合って見えているかたまりを、1回の命令で描ける
    for (let l = 0; l < 2; l++)
      Bs.forEach((b, i) => {
        const s = b.cast ? b.cast[l] : [];
        out[i].cast.push(io, s.length);
        for (const q of s) I[io++] = q + out[i].at;
      });
    for (const b of Bs) b.cast = null;
    return {
      parts: out,
      desc: {
        attributes: {
          aPos: { data: P, size: 3 },
          aNrm: { data: Nn, size: 4, norm: true },
          aUV: { data: U, size: 2 },
          aCol: { data: C, size: 4, norm: true },
          aMat: { data: M, size: 4 },
        },
        index: I,
      },
    };
  };

  // かたまりを、隣どうしが続くように並べる(ヒルベルト曲線、4m の升)。並んで見えている物を1回の命令で描ける
  const inLine = Bs => {
    const key = b => {
      const { lo, hi } = b.bounds();
      let x = clamp(Math.floor(((lo[0] + hi[0]) / 2 + 20) / 4), 0, 63);
      let y = clamp(Math.floor(((lo[2] + hi[2]) / 2 + 20) / 4), 0, 63);
      let d = 0;
      for (let s = 32; s > 0; s >>= 1) {
        const rx = x & s ? 1 : 0;
        const ry = y & s ? 1 : 0;
        d += s * s * ((3 * rx) ^ ry);
        if (ry) continue;
        if (rx) {
          x = 63 - x;
          y = 63 - y;
        }
        [x, y] = [y, x];
      }
      return d;
    };
    return Bs.map(b => [key(b), b]).sort((a, b) => a[0] - b[0]).map(q => q[1]);
  };
  const JOIN = 3600; // 画面の外の物や残りの細かい部品がこれ以下なら、間も描いて命令を1回にまとめる(三角形 1200)

  // 登録口。site(zone, api) がゾーンの建物・置物を組み立てる
  const sites = [];
  const props = (X.props = {
    MAT, K, Builder, pack, decalUV,
    site(fn) {
      sites.push(fn);
    },
    // 動く部品の型。kit(name, B => …) で登録し、stamp(name, 行列…) で毎フレーム置く
    kits: new Map(),
    kit(name, fn) {
      props.kits.set(name, fn);
    },
    stats: { tris: 0, calls: 0, buildMs: 0, clusters: 0, list: () => clusters },
    get broken() {
      return broken;
    },
  });

  // ---- 動く部品(宝箱のふた・落とし物・門の扉など): 型ごとに1回の描画 ----
  const INST_MAX = 48;
  let kitMesh = null;
  let kitParts = new Map();
  const slots = new Map(); // name -> {n, buf, mesh}
  const buildKits = () => {
    const Bs = [];
    const names = [];
    for (const [name, fn] of props.kits) {
      const b = new Builder();
      b.name = name;
      b.rnd = N.rng(name.length * 131 + 7);
      fn(b);
      b.bakeAO(-0.02);
      Bs.push(b);
      names.push(name);
    }
    if (!Bs.length) return;
    const { parts, desc } = pack(Bs);
    kitMesh = X.mesh(desc);
    kitParts = new Map();
    slots.clear();
    names.forEach((n, i) => {
      kitParts.set(n, parts[i]);
      const buf = new Float32Array(INST_MAX * 16);
      const inst = { iA: { data: buf, size: 4, stride: 64, dynamic: true } };
      ['iB', 'iC', 'iD'].forEach((k, j) => {
        inst[k] = { from: 'iA', data: null, size: 4, stride: 64, offset: 16 * (j + 1), type: X.gl.FLOAT };
      });
      slots.set(n, { n: 0, way: [], buf, mesh: X.mesh({ share: kitMesh, attributes: desc.attributes, index: desc.index, instances: inst, instanceCount: 0 }), part: parts[i] });
    });
  };
  // 動く部品のうち、1つでもこの画(影なら影の範囲)に入るか
  const seen = (q, pass) => {
    const p = q.part;
    const r = Math.hypot(p.c[0], p.c[1], p.c[2]) + p.r;
    for (let i = 0; i < q.n; i++) {
      const o = i * 16;
      const b = q.buf;
      if (pass.visible(b[o + 3], b[o + 7], b[o + 11], r * Math.hypot(b[o], b[o + 4], b[o + 8]))) return true;
    }
    return false;
  };
  // 行ベクトル3本(3x4)と色かけ。yaw・傾き・大きさから作る
  props.stamp = (name, x, y, z, yaw, s = 1, pitch = 0, roll = 0, glow) => {
    const q = slots.get(name);
    if (!q || q.n >= INST_MAX) return;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cx = Math.cos(pitch);
    const sx = Math.sin(pitch);
    const cz = Math.cos(roll);
    const sz = Math.sin(roll);
    const o = q.n * 16;
    const b = q.buf;
    b[o] = (cy * cz + sy * sx * sz) * s;
    b[o + 1] = (-cy * sz + sy * sx * cz) * s;
    b[o + 2] = sy * cx * s;
    b[o + 3] = x;
    b[o + 4] = cx * sz * s;
    b[o + 5] = cx * cz * s;
    b[o + 6] = -sx * s;
    b[o + 7] = y;
    b[o + 8] = (-sy * cz + cy * sx * sz) * s;
    b[o + 9] = (sy * sz + cy * sx * cz) * s;
    b[o + 10] = cy * cx * s;
    b[o + 11] = z;
    b[o + 12] = glow ? glow[0] : 0;
    b[o + 13] = glow ? glow[1] : 0;
    b[o + 14] = glow ? glow[2] : 0;
    // 背の高い部品(月の門の扉など)も、主人公との間に立ったら薄れて消える
    const h = q.part.half;
    if (h[1] * s > 0.9) {
      const c = q.part.c;
      const hit = X.camera.inWay(
        x + (cy * c[0] + sy * c[2]) * s,
        y + c[1] * s,
        z + (cy * c[2] - sy * c[0]) * s,
        (Math.abs(cy) * h[0] + Math.abs(sy) * h[2]) * s + 0.8, // 両開きの扉は、片方だけ残さない
        h[1] * s,
        (Math.abs(sy) * h[0] + Math.abs(cy) * h[2]) * s,
      );
      q.way[q.n] = clamp((q.way[q.n] || 0) + (hit ? 0.09 : -0.07), 0, 1);
      b[o + 15] = 1 - q.way[q.n];
    } else b[o + 15] = 1;
    q.n++;
  };

  // ---- 炎と煙 ----
  const fxList = [];
  let fxDyn = 0; // これより後ろは毎フレーム書き換える分
  const FX_MAX = 260;
  const fxBuf = new Float32Array(FX_MAX * 12);
  const FXK = { smoke: 0, flame: 1, spark: 2, halo: 3, mote: 4 };
  const fxPush = (n, kind, x, y, z, size, speed, seed, life, r, g, b, a) => {
    if (n >= FX_MAX) return n;
    fxBuf.set([x, y, z, FXK[kind], size, speed, seed, life, r, g, b, a], n * 12);
    return n + 1;
  };
  props.fx = (kind, x, y, z, size, speed, seed, life, r, g, b, a) => {
    fxN = fxPush(fxN, kind, x, y, z, size, speed, seed, life, r, g, b, a);
  };
  // 置いた灯りのにじみと炎は、下がっている門や家が薄れたら一緒に薄れる(灯りだけが宙に残らないように)
  // 灯りを囲む、いちばん小さなかたまりが持ち主
  props.holder = (list, x, y, z) => {
    let own = null;
    let v = 1e9;
    for (const c of list) {
      if (Math.abs(x - c.c[0]) > c.half[0] + 0.5 || Math.abs(y - c.c[1]) > c.half[1] + 0.5 || Math.abs(z - c.c[2]) > c.half[2] + 0.5) continue;
      const u = (c.half[0] + 0.3) * (c.half[1] + 0.3) * (c.half[2] + 0.3);
      if (u < v) {
        v = u;
        own = c;
      }
    }
    return own;
  };
  const hung = []; // {i: fxBuf の番目, a: もとの濃さ, c: 持ち主のかたまり}
  const hang = () => {
    hung.length = 0;
    for (let i = 0; i < fxDyn; i++) {
      const k = fxBuf[i * 12 + 3];
      if (k !== FXK.halo && k !== FXK.flame && k !== FXK.spark) continue;
      const own = props.holder(clusters, fxBuf[i * 12], fxBuf[i * 12 + 1], fxBuf[i * 12 + 2]);
      if (own) hung.push({ i, a: fxBuf[i * 12 + 11], c: own });
    }
  };
  const swing = cam => {
    for (const h of hung) {
      const c = h.c;
      // 門は画面の外でも決まる。ほかは、最後に描いた時の薄れ方
      const k = c.gate || (c.ring && !X.camera.clash) ? gone(c, cam, 0) : c.way || 0;
      fxBuf[h.i * 12 + 11] = h.a * (1 - k);
    }
  };

  const api = {
    X, W, TM, K,
    zone: null,
    // 新しいかたまりを始める。近くにある物はまとめるほど描画が軽い
    cluster(name, seed = 1) {
      const b = new Builder();
      b.name = name;
      b.rnd = N.rng(seed * 7919 + 13);
      api.list.push(b);
      return b;
    },
    list: [],
    updaters: [],
    lamp(x, y, z, rad, r, g, b, on) {
      const L = { x, y, z, rad, r, g, b };
      if (on) L.on = on;
      X.lamps.push(L);
      return L;
    },
    smoke(x, y, z, n = 7, size = 0.42, tint = [0.62, 0.60, 0.60], a = 0.5) {
      for (let i = 0; i < n; i++) props.fx('smoke', x, y, z, size, 0.62, i / n + 0.013 * i, 6.5, tint[0], tint[1], tint[2], a);
    },
    halo(x, y, z, size, r, g, b, a = 0.5, always = 0) {
      props.fx('halo', x, y, z, size, always, 0, 1, r, g, b, a);
    },
    fire(x, y, z, s = 0.4) {
      props.fx('flame', x, y, z, s, 1, 0.1, 1, 1, 1, 1, 0.95);
      props.fx('flame', x + s * 0.22, y, z + s * 0.12, s * 0.74, 1, 0.47, 1, 1, 0.85, 0.7, 0.9);
      props.fx('flame', x - s * 0.24, y, z - s * 0.08, s * 0.66, 1, 0.81, 1, 1, 0.85, 0.7, 0.9);
      for (let i = 0; i < 7; i++) props.fx('spark', x, y + s * 0.5, z, 0.028, 0.55, i / 7, 2.2, 5, 1.7, 0.35, 1);
    },
  };
  props.api = api;
  // カメラの前から退く物。0=見せる 1=消す
  //   gate {x,z,dx,dz}: 門。カメラが門より外(dx,dz の側)に出たら消す。着いた時に門で景色が隠れない
  //   ring {x,y,z,r}  : 転移の輪。主人公とカメラの間に入ったら消す
  const ss = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  props.goneRing = (q, cam) => {
    const p = G.player;
    if (!p) return 0;
    const hx = p.x / 20 - cam[0];
    const hz = p.y / 20 - cam[2];
    const L = Math.hypot(hx, hz) || 1;
    const rx = q.x - cam[0];
    const rz = q.z - cam[2];
    const t = (rx * hx + rz * hz) / L;
    if (t > L - 0.35) return 0;
    const d = Math.abs(rx * hz - rz * hx) / L;
    // 線の上にある物と、カメラの鼻先(2.6m)にある物。鼻先の札は、脇にあっても画面を大きくふさぐ
    return Math.max(ss(q.r * 1.5, q.r * 1.15, d), ss(3.2, 2.6, Math.hypot(rx, rz)) * ss(3.4, 3.9, L)) * ss(L - 0.35, L - 0.75, t) * ss(-3.5, -2.5, t);
  };
  // それ以外の背の高いかたまり(家・石像・囲い)は、主人公との間に立ったら、下の 1m を残して退く(見えない壁にしない)。門は丸ごと。丸い穴は空けない
  const lowers = c => !c.gate && !c.ring;
  const gone = (c, cam, dt) => {
    const q = c.gate;
    if (q) return ss(-1.2, -0.1, (cam[0] - q.x) * q.dx + (cam[2] - q.z) * q.dz);
    let want = false;
    if (c.ring) { // 門と札: 主の場面と主との戦いでは、主を隠す時もまるごと退く
      const k = props.goneRing(c.ring, cam);
      if (!X.camera.clash) return k;
      want = X.camera.inWay(c.c[0], c.c[1], c.c[2], c.half[0], c.half[1], c.half[2]);
      c.way = clamp((c.way || 0) + (want ? dt * 5 : -dt * 4), 0, 1);
      return Math.max(k, c.way);
    }
    if (c.fence) { // 闘技場の囲い: 主人公より手前に来た一角は消す
      const f = X.camera.fwd;
      const dx = c.c[0] - cam[0];
      const dz = c.c[2] - cam[2];
      const l = Math.hypot(f[0], f[2]) || 1;
      want = (dx * f[0] + dz * f[2]) / l < X.camera.dist * 0.95 && dx * dx + dz * dz < 100;
    } else if (c.half[1] < 1.2 || c.r > 12) return 0;
    else want = X.camera.inWay(c.c[0], c.c[1], c.c[2], c.half[0], c.half[1], c.half[2]);
    return (c.way = clamp((c.way || 0) + (want ? dt * 5 : -dt * 4), 0, 1));
  };

  // 代役(standin)から橋・門・結晶を引き継ぐ。受け渡しの窓口があればそれを使い、なければ代役の組み立てを止める
  const takeOver = () => {
    const s = X.standin;
    if (!s) return;
    if (s.claimTiles) s.claimTiles('wcDMbl', layer);
    else if (!s._byProps) {
      s._byProps = true;
      s.build = () => {};
    }
  };

  const lampNow = api.lamp;
  let lodK = 1; // 混み具合に合わせた、段階の切り替え距離の倍率
  const layer = {
    name: 'props',
    order: 15, // 地形(10)のあと、草木(20)の前: 置き場所を先に決め、樹と草に避けてもらう
    init: guard(() => {
      ready = false;
      zoneMesh = null;
      fxMesh = null;
      pMat = X.program('bake-props', X.fsVS, FS_MAT);
      signTex = X.texture(drawAtlas(), { mips: true, aniso: 8, format: X.phone ? 'rgba4' : 'rgba8' }); // 平たい色の印と文字なので、16階調で足りる
      pMain = X.program('props', VS, FS);
      pDepth = X.program('props-depth', VS, 'void main(){}', { DEPTH: 1 });
      pFx = X.program('props-fx', VS_FX, FS_FX);
      buildKits();
      takeOver();
      ready = true;
    }, 'init'),
    // 地面の陰と草の間引きは、地形が絵を上げる前に済ませる。名前を書いている裏でも進むので、1つ組むごとに休む
    *prebuild(zone) {
      if (ready) broken = false;
      if (broken) return;
      const t0 = performance.now();
      api.zone = zone;
      api.list = [];
      api.updaters = [];
      api.pre = true;
      fxN = 0;
      api.lampsWanted = [];
      try {
        for (const f of sites) {
          // 途中で落ちても必ず戻す。戻らないと、次の build が自分の足す灯りを追い続けて終わらない
          api.lamp = (...a) => {
            api.lampsWanted.push(a);
          };
          try {
            f(zone, api);
          } finally {
            api.lamp = lampNow;
          }
          yield null;
        }
        for (const b of api.list) {
          const g = b.groundY !== undefined ? b.groundY : b.count ? W.heightAt(b.pos[0], b.pos[2]) : 0;
          if (b.noAO) continue;
          b.bakeAO(g);
          yield null;
        }
      } catch (e) {
        broken = true;
        props.error = String((e && e.stack) || e).slice(0, 600);
        throw e;
      }
      props.stats.buildMs = performance.now() - t0;
    },
    build: guard(() => {
      const t0 = performance.now();
      if (zoneMesh) zoneMesh.dispose();
      zoneMesh = null;
      clusters = [];
      for (const a of api.lampsWanted) api.lamp(...a);
      const Bs = inLine(api.list.filter(b => b.count));
      if (Bs.length) {
        const { parts, desc } = pack(Bs, true);
        zoneMesh = X.mesh(desc);
        clusters = parts;
      }
      api.list = [];
      fxDyn = fxN;
      hang();
      if (!fxMesh) {
        fxMesh = X.mesh({
          attributes: { aX: { data: new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), size: 2 } },
          index: new Uint16Array([0, 1, 2, 2, 1, 3]),
          instances: {
            iA: { data: fxBuf, size: 4, stride: 48, dynamic: true },
            iB: { from: 'iA', data: null, size: 4, stride: 48, offset: 16, type: X.gl.FLOAT },
            iC: { from: 'iA', data: null, size: 4, stride: 48, offset: 32, type: X.gl.FLOAT },
          },
          instanceCount: 0,
        });
      }
      props.stats.clusters = clusters.length;
      props.stats.buildMs += performance.now() - t0;
    }),
    update: guard(dt => {
      for (const s of slots.values()) s.n = 0;
      fxN = fxDyn;
      for (const f of api.updaters) f(dt);
      for (const f of props.tickers || []) f(dt, api);
      for (const s of slots.values()) if (s.n) s.mesh.update('iA', s.buf, s.n * 16);
    }),
    // かたまりごとに距離で部品の数を変える。見えている三角形が多すぎる時(横持ちで街を見渡す時など)は、切り替えの距離を少しずつ縮める
    // ただし目の前の家の窓の桟・花・隅石は、どんなに混んでも残す(影の絵には要らない)
    lodOf(c, cam, k, cast) {
      k *= lodK;
      const d = Math.max(0, Math.hypot(c.c[0] - cam[0], c.c[2] - cam[2]) - Math.min(c.r, 5));
      return d < Math.max(11 * k, cast ? 0 : 5.5) ? 2 : d < Math.max(27 * k, cast ? 0 : 12) ? 1 : 0;
    },
    shadow: guard(function (pass) {
      const gl = X.gl;
      gl.disable(gl.CULL_FACE);
      const cam = pass.cam;
      if (zoneMesh) {
        pDepth.use();
        pDepth.set('uInst', 0);
        let at = 0;
        let n = 0;
        for (const c of clusters) {
          if (c.noShadow || !pass.visible(c.c[0], c.c[1], c.c[2], c.r)) continue;
          // 影の絵は1点が約3cm。6mも離れれば細かな部品は写らないので、早めに粗い段へ落とす
          const l = Math.min(1, this.lodOf(c, cam, pass.q.reach * 0.26, true)) * 2;
          if (!c.cast[l + 1]) continue;
          const gap = c.cast[l] - at - n;
          if (n && (gap < 0 || gap > JOIN)) {
            zoneMesh.draw(undefined, at, n);
            n = 0;
          }
          if (!n) at = c.cast[l];
          n = c.cast[l] + c.cast[l + 1] - at;
        }
        if (n) zoneMesh.draw(undefined, at, n);
      }
      let any = false;
      for (const s of slots.values()) {
        if (!s.n || s.part.name[0] === '_' || !seen(s, pass)) continue;
        if (!any) pDepth.use().set('uInst', 1);
        any = true;
        s.mesh.draw(s.n, s.part.first, s.part.cnt[1]);
      }
    }),
    draw: guard(function (pass) {
      const gl = X.gl;
      gl.disable(gl.CULL_FACE);
      const t0 = X.stats.tris;
      const c0 = X.stats.calls;
      const cam = pass.cam;
      if (zoneMesh) {
        pMain.use();
        pMain.tex('uPMat', matTex);
        pMain.tex('uSign', signTex);
        pMain.set('uLamp', X.env.lampOn);
        pMain.set('uGone', 0, 0);
        pMain.set('uInst', 0);
        let was = 0;
        let at = 0;
        let n = 0;
        let hole = false; // 間に、消えている物がある
        for (const c of clusters) {
          if (!pass.visible(c.c[0], c.c[1], c.c[2], c.r)) continue;
          const k = gone(c, cam, pass.dt);
          const low = lowers(c); // 下の 1m を残して退くかたまり
          if (k > 0.99 && !low) {
            hole = true;
            continue;
          }
          const m = c.cnt[this.lodOf(c, cam, pass.q.reach)];
          if (!m) continue;
          const go = low ? -k : k;
          if (go !== was || (n && (hole || c.first - at - n > JOIN))) {
            if (n) zoneMesh.draw(undefined, at, n);
            n = 0;
            if (go !== was) pMain.set('uGone', low ? 0 : k, low ? k : 0);
            was = go;
          }
          hole = false;
          if (!n) at = c.first;
          n = c.first + m - at;
        }
        if (n) zoneMesh.draw(undefined, at, n);
        const t = X.stats.tris - t0;
        const cap = 52000 * (0.68 + 0.32 * pass.q.trim); // 画ぜんたいが持ち分を超えている間は、建物の持ち分も縮める
        if (t > cap) lodK = Math.max(0.5, lodK * 0.97);
        else if (t < cap * 0.77 && lodK < 1) lodK = Math.min(1, lodK + 0.004);
      }
      let any = false;
      for (const s of slots.values()) {
        if (!s.n || !seen(s, pass)) continue;
        if (!any) {
          pMain.use();
          pMain.tex('uPMat', matTex);
          pMain.tex('uSign', signTex);
          pMain.set('uLamp', X.env.lampOn);
          pMain.set('uGone', 0, 0);
          pMain.set('uInst', 1);
        }
        any = true;
        s.mesh.draw(s.n, s.part.first, s.part.cnt[2]);
      }
      props.stats.tris = X.stats.tris - t0;
      props.stats.calls = X.stats.calls - c0;
    }),
    transparent: guard(pass => {
      if (!fxMesh || !fxN) return;
      const gl = X.gl;
      swing(pass.cam);
      fxMesh.update('iA', fxBuf, fxN * 12);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      pFx.use();
      pFx.set('uLamp', X.env.lampOn);
      fxMesh.draw(fxN);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }),
    // 材質の絵を焼く(シェーダが訳し終わるのを待ってから)
    *prime() {
      if (!ready) return;
      yield* bakeMaterials();
    },
    overlay: guard((ctx, project) => {
      if (props.labels) props.labels(ctx, project);
    }),
    dispose() {
      if (zoneMesh) zoneMesh.dispose();
      zoneMesh = null;
    },
  };
  props.layer = layer;
  // 調べられる物・落とし物のうち、ここに体がある物は2Dの絵を出さない(どれかは actors_props.js が決める)
  X.scene.claim(e => ready && !broken && !layer.off && !!zoneMesh && !!props.claims && props.claims(e));
  props.isReady = () => ready && !broken;
  // 1つだけの網を描く(メニューの品物の絵)
  props.drawOne = (mesh, depth) => {
    X.gl.disable(X.gl.CULL_FACE);
    if (depth) pDepth.use().set('uInst', 0);
    else {
      pMain.use();
      pMain.set('uInst', 0);
      pMain.tex('uPMat', matTex);
      pMain.tex('uSign', signTex);
      pMain.set('uLamp', 1);
    }
    mesh.draw();
  };
  X.layer(layer);
})();
