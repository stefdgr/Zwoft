/* global console */
// Inline the demo build's JS and CSS into one self-contained HTML file: dist-demo/zwoft-demo.html
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist-demo';
let html = readFileSync(join(dir, 'index.html'), 'utf8');
html = html.replace(/<link rel="(icon|apple-touch-icon)"[^>]*>\s*/g, '');
html = html.replace(/<script type="module" crossorigin src="\.\/(assets\/[^"]+\.js)"><\/script>/, (_, f) => {
  const js = readFileSync(join(dir, f), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script type="module">${js}</script>`;
});
html = html.replace(/<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+\.css)">/, (_, f) => {
  return `<style>${readFileSync(join(dir, f), 'utf8')}</style>`;
});
if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error('Unresolved asset reference left in HTML');
writeFileSync(join(dir, 'zwoft-demo.html'), html);
console.log(`dist-demo/zwoft-demo.html ${(html.length / 1024).toFixed(0)} kB`);
