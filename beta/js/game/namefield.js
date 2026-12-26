'use strict';
// 名前を書く欄。文字盤を出せるのは本物の入力欄だけなので、枠は画面に描き、その上に透明な入力欄を重ねる。
// 使う側は、描くたびに G.NameField.at(ctx, x, y, w) を呼ぶ。呼ばれなくなったら、入力欄は自分で片づく。
G.NameField = (() => {
  const T = G.Theme, C = T.C, H = 52, MAX = 10;
  let el = null, seen = false, busy = false;

  const make = () => {
    el = document.createElement('input');
    Object.assign(el, { type: 'text', autocomplete: 'off', spellcheck: false, enterKeyHint: 'done', placeholder: 'ここを押して名前を書く' });
    if (el.setAttribute) { el.setAttribute('aria-label', '開拓者の名前'); el.setAttribute('autocapitalize', 'off'); el.setAttribute('class', 'namefield'); }
    Object.assign(el.style || {}, { position: 'fixed', zIndex: '9', display: 'none', margin: '0', padding: '0 14px', boxSizing: 'border-box', border: '0', outline: '0', background: 'transparent', color: C.ivory, textAlign: 'center', borderRadius: '12px', font: T.font(18, 'bold', 'mincho'), letterSpacing: '1px' });
    if (!el.addEventListener) return;
    // 打った文字が、歩く・攻撃などの操作にならないようにする
    for (const type of ['keydown', 'keyup']) el.addEventListener(type, e => { e.stopPropagation(); if (type === 'keydown' && e.key === 'Enter' && !e.isComposing) el.blur(); });
    el.addEventListener('focus', () => { busy = true; });
    el.addEventListener('blur', () => { busy = false; if (window.scrollTo) window.scrollTo(0, 0); if (G.game.reresize) G.game.reresize(); }); // 文字盤が画面を押し上げていたら、元へ戻す
    if (document.body && document.body.appendChild) document.body.appendChild(el);
  };
  // 書き始める。value=はじめに入れておく名前
  const open = (value = '') => { if (!el) make(); el.value = value; };
  const at = (ctx, x, y, w) => {
    if (!el) open();
    T.panel(ctx, x, y, w, H, { r: 12, fill: 'rgba(10,16,30,.82)', line: busy ? C.teal : 'rgba(232,196,106,.75)' });
    seen = true;
    const st = el.style || {}, now = [x, y, w].map(Math.round).join();
    if (el.at !== now) { el.at = now; Object.assign(st, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, width: `${Math.round(w)}px`, height: `${H}px` }); }
    if (st.display !== 'block') st.display = 'block';
  };
  // 毎コマの終わりに: この1コマで使われなかったら隠す
  const tick = () => {
    if (!seen && el && el.style && el.style.display !== 'none') { el.style.display = 'none'; if (el.blur) el.blur(); busy = false; }
    seen = false;
  };
  return { H, MAX, open, at, tick, get value() { return ((el && el.value) || '').trim().slice(0, MAX); }, get busy() { return busy; } };
})();
