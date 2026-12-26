'use strict';
/**
 * 📉 26/12 (Christian: «prepara»): meno traffico dal database (piano gratuito: 5 GB al mese). La banca dati (~1 MB) e le giocate si
 * rileggevano intere a ogni calcolo. Ora il server dice al database quali righe ha gia' (numero + impronta) e il database manda SOLO
 * quelle nuove o cambiate, piu' l'elenco dei numeri nell'ordine giusto. Niente scadenze a tempo: ogni lettura controlla davvero tutto,
 * quindi il risultato e' identico alla lettura intera, anche dopo un salvataggio, una correzione o una cancellazione.
 * Quello che si manda VERSO il database non conta nel traffico.
 */
const mem = new WeakMap();   // pool -> Map(nome -> Map(id -> { h, row }))
let tot = { letture: 0, righe: 0, mandate: 0, intere: 0 };

/** base: la SELECT (con la colonna id, un numero unico); ids: la SELECT dei soli id, nell'ordine e con il limite voluti. */
async function read(pool, name, { base, ids }) {
  let byName = mem.get(pool); if (!byName) mem.set(pool, byName = new Map());
  const old = byName.get(name) || new Map(), oi = [...old.keys()], oh = oi.map(i => old.get(i).h);
  const [c, l] = await Promise.all([
    pool.query(`SELECT * FROM (SELECT x.*, left(md5(x::text), 16) AS _h FROM (${base}) x) y WHERE NOT EXISTS (SELECT 1 FROM unnest($1::int[], $2::text[]) AS k(i, h) WHERE k.i = y.id AND k.h = y._h)`, [oi, oh]),
    pool.query(`SELECT COALESCE(array_agg(z.id), '{}') AS _ids FROM (${ids}) z`)]);
  const list = l.rows[0] && l.rows[0]._ids;
  if (!Array.isArray(list)) return c.rows.map(r => ({ ...r }));   // un database finto (test): le righe come arrivano
  const got = new Map(c.rows.map(({ _h, ...row }) => [Number(row.id), { h: _h, row }]));
  let next = new Map(), ok = true;
  for (const id of list.map(Number)) { const e = got.get(id) || old.get(id); if (!e) { ok = false; break; } next.set(id, e); }
  tot.letture++; tot.righe += list.length; tot.mandate += c.rows.length;
  if (!ok) {   // una riga nata tra le due richieste: si rilegge tutto (raro)
    tot.intere++; byName.delete(name);
    return (await pool.query(base)).rows;
  }
  byName.set(name, next);
  return [...next.values()].map(e => ({ ...e.row }));   // ognuno la sua copia: chi la usa ci scrive sopra
}
const stats = () => ({ ...tot, risparmio: tot.righe ? Math.round(100 * (1 - tot.mandate / tot.righe)) : null });
module.exports = { read, stats, _reset: pool => { mem.delete(pool); tot = { letture: 0, righe: 0, mandate: 0, intere: 0 }; } };
