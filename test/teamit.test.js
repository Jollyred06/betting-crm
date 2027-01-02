// 31/12: nomi delle squadre all'italiana, solo per quello che si legge
const assert = require('assert'), I = require('../services/teamIt'), s = require('fs').readFileSync(require('path').join(__dirname, '../public/app.html'), 'utf8');
const t = I.itTeam;
assert.strictEqual(t('Internazionale'), 'Inter'); assert.strictEqual(t('Internazionale – Lazio'), 'Inter – Lazio'); assert.strictEqual(t('AC Milan U20'), 'Milan U20'); assert.strictEqual(t('Bayern Munich Ii'), 'Bayern Monaco II');
for (const x of ['Inter Turku', 'Internacional', 'Barcelona SC', 'Nice try', 'Lillestrom', 'Marseille Endoume', 'Athletic Club', '', 'Feirense']) assert.strictEqual(t(x), x);
assert.strictEqual(t(null), '');
// la lista nella pagina e' la stessa, esc protegge ancora, il nome copiato per la ricerca non cambia
const a = s.indexOf('  const TEAM_IT = '), b = s.indexOf('\n', s.indexOf('  const esc = s =>', a)), P = new Function(s.slice(a, b) + '; return { TEAM_IT, itTeam, esc };')();
assert.deepStrictEqual(P.TEAM_IT, I.TEAM_IT); assert.strictEqual(P.esc('Internazionale'), 'Inter'); assert.strictEqual(P.esc('<b>"&'), '&lt;b&gt;&quot;&amp;'); assert.strictEqual(P.esc(null), ''); assert.strictEqual(P.esc(3), '3');
assert.ok(/copyTeam\(\$\{JSON\.stringify\(team\)/.test(s));
// avvisi
const A = require('../services/alerts'), r = { id: 1, event_id: 'e', selection: 'home', pick: '1', home: 'Internazionale', away: 'AC Milan', commence_time: '2030-01-01T17:30:00Z', play: { book: 'Snai', odd: 1.9 }, min_odd: 1.85 };
const m = A.messageOf(r); assert.ok(/^⭐ Inter · Snai/.test(m.title) && /1 · Inter – Milan/.test(m.message)); assert.strictEqual(r.home, 'Internazionale', 'la partita vera non si tocca');
assert.ok(!/Internazionale/.test(JSON.stringify(A.batchMessageOf([r, { ...r, id: 2 }]))));
console.log('nomi all\'italiana: ok');
