'use strict';
// お試し版(beta/)を作り直す: node tools/beta.js <コミットかブランチ> <公開番号>
// 公開版と同じサイトに置くと localStorage も同じになり、お試し版が本物の冒険を上書きしてしまう。
// そこで、保存に使う名前を必ず 'astraveil_…' から 'beta_astraveil_…' に変えて置く。変え残しがあれば作らない。
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'beta'), TMP = path.join(ROOT, '.beta_new');
const [, , from, num] = process.argv;
const stop = m => { fs.rmSync(TMP, { recursive: true, force: true }); console.error('中止: ' + m); process.exit(1); };
if (!from || !/^\d+$/.test(num || '')) stop('使い方 node tools/beta.js <コミットかブランチ> <公開番号>');
const old = fs.existsSync(path.join(OUT, 'index.html')) ? +(/\?v=(\d+)/.exec(fs.readFileSync(path.join(OUT, 'index.html'), 'utf8')) || [0, 0])[1] : 0;
if (+num <= old) stop(`公開番号は今の ${old} より大きくする(同じ番号だと、古いファイルが残って混ざる)`);

fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP);
const commit = execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', from + '^{commit}']).toString().trim();
execFileSync('tar', ['-x', '-C', TMP], { input: execFileSync('git', ['-C', ROOT, 'archive', commit, 'index.html', 'js'], { maxBuffer: 1 << 29 }) });

const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const STORE = /localStorage|sessionStorage|indexedDB|document\.cookie|caches\.|serviceWorker/;
let renamed = 0;
for (const f of walk(TMP)) {
  if (!/\.(js|html)$/.test(f) || f.includes(path.join('js', 'models'))) continue;
  const n = path.relative(TMP, f); let s = fs.readFileSync(f, 'utf8');
  if (/indexedDB|document\.cookie|caches\.|serviceWorker/.test(s)) stop(`${n}: 知らない保存の仕方がある。分け方を決めてから出す`);
  if (STORE.test(s)) {
    s = s.replace(/(['"])astraveil_/g, (m, q) => { renamed++; return q + 'beta_astraveil_'; });
    // 残ってよいのは、書き出すファイルの名前(`astraveil_${名前}…`)だけ
    if (/['"]astraveil_/.test(s) || /`astraveil_(?!\$\{G\.player\.name\})/.test(s)) stop(`${n}: 保存の名前が変わっていない`);
  } else if (/['"`]astraveil_(v1_|settings|pace|gl|boot|probe)/.test(s)) stop(`${n}: 保存の名前が思わぬ所にある`);
  if (n === 'index.html') {
    s = s.replace(/\?v=\d+/g, '?v=' + num).replace(/<title>[^<]*<\/title>/, '<title>ASTRAVEIL 3D(お試し版)</title>');
    if (/(?:src|href)="\//.test(s)) stop('index.html に / から始まる場所の指定がある(beta/ の下では届かない)');
  }
  fs.writeFileSync(f, s);
}
if (renamed < 8) stop(`保存の名前の付け替えが ${renamed} か所しかない(8か所以上のはず)`);
fs.rmSync(OUT, { recursive: true, force: true }); fs.renameSync(TMP, OUT);
console.log(`beta/ を作った: 元 ${commit}、番号 ${num}、保存の名前 ${renamed} か所`);
