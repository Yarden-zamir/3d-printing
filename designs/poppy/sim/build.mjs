// One file that opens anywhere, without a network: node designs/poppy/sim/build.mjs flame
import { build } from 'esbuild'; import { readFileSync, writeFileSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const k = process.argv[2] || 'flame', at = p => fileURLToPath(new URL(p, import.meta.url));
const r = await build({ entryPoints: [at('main.js')], bundle: true, minify: true, format: 'esm', target: 'es2022', write: false, alias: { toy: at(`../out/sim/${k}.json`) } });
const html = readFileSync(at('index.html'), 'utf8').replace('/*CODE*/', () => r.outputFiles[0].text.replaceAll('</script', '<\\/script')); writeFileSync(at(`../out/sim/${k}.html`), html); console.log(at(`../out/sim/${k}.html`), (html.length / 1e6).toFixed(1), 'MB');
