// 27/12/2026 (Christian: «questo font cambia»): i caratteri stanno dentro la pagina, mai quello di riserva
const assert = require('assert'), fs = require('fs'), path = require('path'), { inlineFonts } = require('../services/cache');
const pub = path.join(__dirname, '..', 'public'), src = fs.readFileSync(path.join(pub, 'app.html'), 'utf8'), out = inlineFonts(src, path.join(pub, 'fonts'));
assert.strictEqual((out.match(/font-display:block;\s*src:url\(data:font\/woff2;base64,/g) || []).length, 6, 'tutti e 6 dentro');
assert.ok(!/url\(\/fonts\//.test(out) && !/preload" href="\/fonts/.test(out), 'niente da scaricare a parte');
const b64 = /base64,([A-Za-z0-9+/=]+)\)/.exec(out)[1]; assert.strictEqual(Buffer.from(b64, 'base64').slice(0, 4).toString(), 'wOF2');
assert.ok(out.length > src.length); assert.strictEqual(inlineFonts(src, '/non-esiste'), src, 'file mancanti: pagina com\'era');
assert.ok(!/FONTS/.test(fs.readFileSync(path.join(pub, 'sw.js'), 'utf8')));
console.log('font: ok');
