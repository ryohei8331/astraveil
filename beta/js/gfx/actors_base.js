'use strict';
// 定義の見本と、専用の定義がまだ無い相手の受け皿。
// 各担当の actors_<担当>.js はこの後に読み込まれ、同じ名前を書けば上書きになる。
(() => {
  const D = (G.gfx.actorDefs = G.gfx.actorDefs || { enemy: {}, npc: {} });
  D.enemy = D.enemy || {};
  D.npc = D.npc || {};

  // 町の人: 立っている・歩く・話す。見た目は手元の2体を配色で変える
  const person = (model, palette, idle) => ({
    model,
    palette,
    height: model === 'mage' ? 1.72 : 1.78,
    turn: 5,
    rest: 0.35,
    setup(I, e, s) {
      s.wait = 3 + Math.random() * 8;
      if (idle) I.anim.play(idle, { hold: true, fade: 0.01 });
    },
    update(I, e, s, dt) {
      const a = I.anim;
      if (s.talking) {
        if (!a.playing('talk')) a.play('talk', { fade: 0.3 });
      } else if (a.playing('talk')) {
        a.stop(0.35);
        if (idle) a.play(idle, { hold: true, fade: 0.3 });
      }
      // ときどき、うなずいたり腕を組んだり
      if (idle || s.talking || s.speed > 0.2) return;
      s.wait -= dt;
      if (s.wait > 0) return;
      s.wait = 7 + Math.random() * 9;
      a.play(Math.random() < 0.5 ? 'think' : 'arms', { fade: 0.35, hold: false });
      s.wait += 4;
    },
  });
  if (!D.npc._default) D.npc._default = person('keeper');
  if (!D.fake)
    D.fake = e => {
      const k = [...(e.name || '')].reduce((a, c) => a + c.charCodeAt(0), 0);
      return k % 2 ? FAKE_M : FAKE_K;
    };
  const FAKE_K = person('keeper', { hair: 0x4a3426, vest: 0x3d5a4a, trousers: 0x4a4038 });
  const FAKE_M = person('mage', { hair: 0x2c2430 });
})();
