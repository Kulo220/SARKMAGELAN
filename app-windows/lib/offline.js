'use strict';
// =====================================================================
//  File d'attente hors ligne : tout ce que le joueur fait sans connexion
//  à la base (gains, votes, réponses, présences…), envoyé dans l'ordre dès
//  que la connexion revient. Gardée sur le disque (survit au redémarrage).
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
    /**
     * entry = { kind: 'row', row } (gain prêt), { kind: 'quick', payload } (saisie rapide)
     *      ou { kind: 'op', op, uid } (n'importe quelle action : ajout, modification, suppression, fonction de la base)
     */
    add(entry) {
      if (!entry || !['row', 'quick', 'op'].includes(entry.kind)) throw new Error('Entrée invalide');
      const body = entry.kind === 'row' ? entry.row : entry.kind === 'op' ? entry.op : entry.payload;
      if (!body || typeof body !== 'object' || JSON.stringify(body).length > 20000) throw new Error('Entrée invalide');
      if (entry.kind === 'op') {
        const okOp = ['insert', 'update', 'upsert', 'delete', 'rpc'].includes(body.t)
          && (body.t === 'rpc' ? /^[a-z_]{1,60}$/.test(body.fn || '') : /^[a-z_]{1,60}$/.test(body.table || ''));
        if (!okOp) throw new Error('Action invalide');
      }
      // rien n'est jamais jeté : au-delà de 5000 actions en attente, on refuse (le joueur est prévenu)
      if (items.length >= 5000) throw new Error('Trop d\'actions en attente : reconnecte-toi à internet');
      const it = { qid: crypto.randomUUID(), at: new Date().toISOString(), kind: entry.kind };
      it[entry.kind === 'row' ? 'row' : entry.kind === 'op' ? 'op' : 'payload'] = body;
      if (typeof entry.uid === 'string' && entry.uid.length < 80) it.uid = entry.uid;
      items.push(it);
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
