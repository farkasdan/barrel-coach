import { build } from 'esbuild'; import { readFileSync, writeFileSync, mkdirSync } from 'fs';
const r = await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'esm', target: 'safari17', write: false, legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
mkdirSync("docs", { recursive: true }); writeFileSync('docs/index.html', readFileSync('src/index.html', 'utf8').replace('/*BUNDLE*/', () => js));
console.log('docs/index.html', (js.length / 1024 | 0) + ' KB');
