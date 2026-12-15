import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'www');

const itemsToCopy = [
  'index.html',
  'styles.css',
  'manifest.json',
  'sw.js',
  'assets',
  'src'
];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const item of itemsToCopy) {
  const srcPath = path.join(root, item);
  const destPath = path.join(outDir, item);
  if (fs.existsSync(srcPath)) {
    fs.cpSync(srcPath, destPath, { recursive: true });
  }
}

console.log('Web assets preparados en ./www');
