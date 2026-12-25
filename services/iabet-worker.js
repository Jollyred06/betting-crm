'use strict';
// 🤖 IA Bet: l'addestramento gira qui, in un thread a parte, per non fermare il server (decine di migliaia di partite).
const { parentPort, workerData } = require('worker_threads');
const C = require('./iabet-core');
if (parentPort && workerData) try {
  let prova = null; try { prova = C.provaTiri(workerData.rows, { nowMs: workerData.nowMs, evalDays: workerData.evalDays }); } catch (e) { /* facoltativa */ }
  const r = C.build(workerData.rows, { nowMs: workerData.nowMs, evalDays: workerData.evalDays });
  parentPort.postMessage({ ok: true, state: C.pack(r.S), W: r.W, preds: r.preds, eval: r.eval, trained: r.trained, matches: r.matches, prova });
} catch (e) { parentPort.postMessage({ ok: false, error: e.message }); }
