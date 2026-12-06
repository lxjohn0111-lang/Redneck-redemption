// Packs the Vite build into ONE self-contained index.html (JS, CSS and fonts inlined)
// and zips it for the CrazyGames uploader.
// usage: npm run build:crazygames   (runs `vite build` first)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const outDir = path.join(root, 'crazygames-upload');
const assets = path.join(dist, 'assets');

let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');

// CSS: inline, with every url(./font.woff2) turned into a data: URI
html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/assets\/([^"]+\.css)"[^>]*>/, (_, file) => {
  let css = fs.readFileSync(path.join(assets, file), 'utf8');
  css = css.replace(/url\(\.?\/?([^)'"]+\.(woff2|woff|ttf|png|jpg|svg))\)/g, (m, f, ext) => {
    const p = path.join(assets, path.basename(f));
    if (!fs.existsSync(p)) return m;
    const mime = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml' }[ext];
    return `url(data:${mime};base64,${fs.readFileSync(p).toString('base64')})`;
  });
  const out = `<style>\n${css}\n</style>`;
  return out;
});

// JS: pull the module out of <head> and inline it at the end of <body>
let js = null;
html = html.replace(/<script type="module"[^>]*src="\.\/assets\/([^"]+\.js)"[^>]*><\/script>\s*/, (_, file) => {
  js = fs.readFileSync(path.join(assets, file), 'utf8');
  return '';
});
if (!js) throw new Error('module script not found in dist/index.html');
// keep the HTML parser from ending the script early
js = js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
// function replacer: a string replacer would expand $&, $$, $' etc. inside the code
html = html.replace('</body>', () => `<script type="module">\n${js}\n</script>\n</body>`);

if (/assets\//.test(html)) throw new Error('an asset reference was left un-inlined');

fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'cg-'));
fs.writeFileSync(path.join(tmp, 'index.html'), html);
const zip = path.join(outDir, 'backwoods-bounty-crazygames.zip');
if (fs.existsSync(zip)) fs.unlinkSync(zip);
execFileSync('zip', ['-9', '-X', '-j', zip, path.join(tmp, 'index.html')]);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`index.html ${(html.length / 1024).toFixed(0)} KB -> ${path.relative(root, zip)} (${(fs.statSync(zip).size / 1024).toFixed(0)} KB)`);
