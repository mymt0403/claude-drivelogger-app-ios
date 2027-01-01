// まとめた JavaScript に、app/ のすべての画面が入っているかを確かめる。
// Expo Router は src/app があるとそちらを画面のフォルダとして使い、まとめ自体は成功するため。
// プロジェクトのフォルダで使う: node tool/check_bundle.js <expo export の出力先>
const fs = require('node:fs');
const path = require('node:path');

const filesIn = (dir) =>
  fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => path.join(f.parentPath, f.name));

const root = path.resolve('app');
const screens = filesIn(root).map((f) => `./${path.relative(root, f).replaceAll('\\', '/')}`);
const bundles = filesIn(process.argv[2]).filter((f) => /\.(hbc|js)$/.test(f));
const code = bundles.map((f) => fs.readFileSync(f, 'latin1')).join('\n');
const missing = screens.filter((s) => !code.includes(s));
if (bundles.length === 0 || screens.length === 0 || missing.length > 0) {
  console.error(`まとめに画面がない: ${missing.join(', ') || '(まとめたファイルか画面が見つからない)'}`);
  process.exit(1);
}
console.log(`${screens.length}画面がまとめに入っている`);
