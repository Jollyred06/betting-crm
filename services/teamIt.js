/**
 * 31/12/2026 (Christian: «Internazionale sarebbe Inter» → «Solo nomi»): i nomi delle squadre come li scriviamo in Italia, SOLO per quello che si legge
 * (app e avvisi). Database, abbinamenti, risultati e il nome copiato per la ricerca restano quelli di prima. La stessa lista e' in public/app.html (TEAM_IT).
 * Vale solo il nome intero (Inter Turku resta Inter Turku), piu' riserve e giovanili: «AC Milan U20» → «Milan U20».
 */
const TEAM_IT = { 'internazionale': 'Inter', 'fc internazionale milano': 'Inter', 'inter milan': 'Inter', 'ac milan': 'Milan', 'as roma': 'Roma', 'ss lazio': 'Lazio', 'ssc napoli': 'Napoli', 'juventus fc': 'Juventus', 'hellas verona': 'Verona', 'atalanta bc': 'Atalanta', 'acf fiorentina': 'Fiorentina', 'bayern munich': 'Bayern Monaco', 'as monaco': 'Monaco', 'marseille': 'Marsiglia', 'nice': 'Nizza', 'lyon': 'Lione', 'lille': 'Lilla', 'strasbourg': 'Strasburgo', 'paris saint-germain': 'PSG', 'sevilla': 'Siviglia', 'fc barcelona': 'Barcellona', 'barcelona': 'Barcellona', 'fc koln': 'Colonia', 'freiburg': 'Friburgo', 'sc freiburg': 'Friburgo', 'stuttgart': 'Stoccarda', 'vfb stuttgart': 'Stoccarda', 'hamburger sv': 'Amburgo', 'salzburg': 'Salisburgo', 'basel': 'Basilea', 'fc zurich': 'Zurigo', 'copenhagen': 'Copenaghen', 'fc copenhagen': 'Copenaghen', 'slavia prague': 'Slavia Praga', 'sparta prague': 'Sparta Praga', 'dinamo zagreb': 'Dinamo Zagabria', 'dynamo kyiv': 'Dinamo Kiev', 'crvena zvezda': 'Stella Rossa', 'sporting cp': 'Sporting Lisbona' };
const itOne = t => { const k = t.trim().toLowerCase(), n = TEAM_IT[k]; if (n) return n; const m = / (ii|iii|u\d\d)$/.exec(k), b = m && TEAM_IT[k.slice(0, m.index)]; return b ? b + ' ' + m[1].toUpperCase() : t; };
const itTeam = s => { const t = String(s ?? ''); return t.length > 90 ? t : t.includes(' – ') ? t.split(' – ').map(itOne).join(' – ') : itOne(t); };
/** Una copia della partita con i nomi all'italiana (per gli avvisi). */
const itTeams = r => (r ? { ...r, home: itTeam(r.home), away: itTeam(r.away), ...(Array.isArray(r.twins) ? { twins: r.twins.map(x => ({ ...x, home: itTeam(x.home), away: itTeam(x.away) })) } : {}) } : r);
module.exports = { TEAM_IT, itTeam, itTeams };
