'use strict';
// 🤖 IA Bet: l'addestramento gira qui, in un thread a parte, per non fermare il server (decine di migliaia di partite).
const { parentPort, workerData } = require('worker_threads');
const C = require('./iabet-core');
if (parentPort && workerData) try {
  const r = C.build(workerData.rows, { nowMs: workerData.nowMs, evalDays: workerData.evalDays });
  parentPort.postMessage({ ok: true, state: C.pack(r.S), W: r.W, preds: r.preds, eval: r.eval, trained: r.trained, matches: r.matches });
} catch (e) { parentPort.postMessage({ ok: false, error: e.message }); }
