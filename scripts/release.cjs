'use strict';

const { createHash } = require('node:crypto');
const { readFileSync, writeFileSync } = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const worker = path.join(root, 'sw.js');
const original = readFileSync(worker, 'utf8');
const index = readFileSync(path.join(root, 'index.html'), 'utf8');
const release = original.match(/^const RELEASE = '(v\d+)';$/m)?.[1];

function refreshDigests() {
  if (!release || !index.includes('<meta name="app-release" content="' + release + '">')) {
    throw new Error('index.html 與 sw.js 的發布版本需一致，例如 v9。');
  }

  let updated = original;
  const bundles = ['direction-data.js', 'direction-ui.js', 'direction.css', 'drive-backup.js'];
  for (const file of bundles) {
    const url = file + '?v=' + release.slice(1);
    if (!index.includes('"' + url + '"')) {
      throw new Error('index.html 的資產引用缺少目前版本：' + url);
    }

  }
  const fixedAssets = [
    'index.html', 'rating-icons-v7.png', 'manifest.webmanifest?v=3',
    'apple-touch-icon-v3.png', 'icon-192-v3.png', 'icon-512-v3.png',
  ];
  for (const file of [...bundles, ...fixedAssets]) {
    const asset = readFileSync(path.join(root, file.split('?')[0]));
    const digest = createHash('sha256').update(asset).digest('hex');
    const prefix = "  '" + file + "': '";
    const oldLine = original.split('\n').find(line => line.startsWith(prefix));
    if (!oldLine) throw new Error('sw.js 缺少資產摘要：' + file);
    updated = updated.replace(oldLine, prefix + digest + "',");
  }
  return updated;
}

try {
  const options = process.argv.slice(2);
  if (options.length > 1 || (options.length === 1 && options[0] !== '--write')) {
    throw new Error('用法：node scripts/release.cjs [--write]');
  }
  const updated = refreshDigests();
  if (options[0] === '--write') {
    if (updated !== original) writeFileSync(worker, updated);
  } else if (updated !== original) {
    throw new Error('資產摘要與程式不符。檢查變更後請執行 node scripts/release.cjs --write。');
  }
  console.log('發布版本 ' + release + ' 的資產摘要已核對。');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
