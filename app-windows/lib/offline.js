'use strict';
// =====================================================================
//  File d'attente hors ligne : gains notés sans internet, envoyés par le
//  site dès que le réseau revient. Gardée sur le disque (survit au redémarrage).
// =====================================================================
const fs = require('node:fs');
const crypto = require('node:crypto');

function createQueue(file) {
  let items = [];
  try { items = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* vide */ }
  if (!Array.isArray(items)) items = [];
  const persist = () => { try { fs.writeFileSync(file, JSON.stringify(items, null, 1)); } catch (e) { console.error('file hors ligne', e); } };
  return {
    list: () => items.map((x) => ({ ...x })),
    count: () => items.length,
    /** entry = { kind: 'row', row } (ligne prête du site) ou { kind: 'quick', payload } (saisie rapide / page hors ligne) */
    add(entry) {
      if (!entry || !['row', 'quick'].includes(entry.kind)) throw new Error('Entrée invalide');
      const body = entry.kind === 'row' ? entry.row : entry.payload;
      if (!body || typeof body !== 'object' || JSON.stringify(body).length > 6000) throw new Error('Entrée invalide');
      const it = { qid: crypto.randomUUID(), at: new Date().toISOString(), kind: entry.kind, [entry.kind === 'row' ? 'row' : 'payload']: body };
      items.push(it);
      if (items.length > 200) items = items.slice(-200);
      persist();
      return it;
    },
    done(qids) {
      const set = new Set(Array.isArray(qids) ? qids.map(String) : []);
      const before = items.length;
      items = items.filter((x) => !set.has(x.qid));
      if (items.length !== before) persist();
      return items.length;
    },
  };
}

module.exports = { createQueue };
