// Inlines the scripts into one self-contained HTML file: node tools/bundle.js [outFile]
'use strict';
const fs = require('fs'), path = require('path');
const rootDir = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) =>
  '<script>\n' + fs.readFileSync(path.join(rootDir, src), 'utf8').replace(/<\/script/g, '<\\/script') + '\n</script>');
const out = process.argv[2] || path.join(rootDir, 'dist', 'spike-arena-trainer.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log('wrote', out, html.length, 'bytes');
