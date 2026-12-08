// Minage et Salvage : tier list des ressources, où les vendre et les raffiner, calculateur de fin de session,
// et le planificateur de l'objectif « Minage » (raffinerie, méthode, rendement), comme sur le site
import { useState, useEffect, useRef } from 'preact/hooks';
import { html } from '../lib/html.js';
import { toast, prefillGain, openGoalDraft } from '../lib/store.js';
import {
  ensureMiningModel, miningModel, miningSystems, assignTiers, sellListFor, rawListFor, refineListFor, bestPrice, refiningPlan,
  oresRanked, oreById, ago,
} from '../lib/mining.js';
import { fmt, store } from '../lib/util.js';
import { Panel, Empty, Icon } from '../ui/kit.js';

/** « 12,5 » -> 12.5 · « 20k » -> 20000 (quantités en SCU, décimales permises) */
const num = (v) => {
  const t = String(v ?? '').toLowerCase().replace(/[\s  ]/g, '').replace(',', '.');
  const mm = t.match(/^(\d+(?:\.\d+)?)(k|m|b)?$/);
  return mm ? parseFloat(mm[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[mm[2]] || 1) : 0;
};
const fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString('fr-FR');
export const fmtHours = (h) => {
  if (!h) return '—';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0).replace('.', ',')} h`;
  return `${(h / 24).toFixed(1).replace('.', ',')} j`;
};
const dots = (n) => '●'.repeat(n || 0) + '○'.repeat(Math.max(0, 3 - (n || 0)));
const where = (p) => [p.place, p.system].filter(Boolean).join(' · ');

const CFG = {
  mining: {
    title: 'Minage', word: 'minerai', Word: 'Minerai', words: 'minerais', one: 'un minerai',
    intro: 'Les minerais classés par prix de vente, où les vendre et les raffiner, et ce que rapporte ta session.',
    groups: (mm) => mm.ores, tierMode: 'rank', listTitle: 'Tier list des minerais', search: 'Chercher un minerai…',
    none: 'Aucun minerai trouvé.', rawTitle: 'Rachat du minerai brut', activity: 'Minage',
    legend: '⚗ se raffine · 💎 se vend tel quel · ⚠ illégal par endroits · ⚡ instable en quantum',
    tags: (o) => [o.refinable ? ['⚗', 'Se raffine'] : ['💎', 'Se vend tel quel (gemme ou minerai pur)'], o.illegal && ['⚠', 'Illégal dans certaines juridictions'], o.volatile && ['⚡', 'Instable en quantum']].filter(Boolean),
    subtitle: (g) => `${g.refinable ? '⚗ Se raffine avant la vente' : '💎 Se vend tel quel'}${g.illegal ? ' · ⚠ illégal par endroits' : ''}${g.volatile ? ' · ⚡ instable en quantum' : ''}`,
    guideTitle: 'Comment fonctionne le minage ?',
    guide: [
      ['Choisir son équipement', 'À pied avec le multi-outil et son embout de minage, en véhicule (ROC) ou en vaisseau de minage (Prospector, Golem, MOLE…). À pied et en ROC, on récolte surtout des gemmes dans les grottes et sur les planètes ; les vaisseaux attaquent les gros rochers et les astéroïdes.'],
      ['Scanner', 'Un ping révèle les gisements autour de toi, puis le scan d\'un rocher affiche sa composition, sa masse, sa résistance et son instabilité. On ne tire jamais au hasard : on vise les rochers riches en minerais des tiers S et A.'],
      ['Fracturer', 'Laser en mode fracture : monte la puissance doucement pour amener l\'énergie du rocher dans la zone verte et l\'y garder jusqu\'à ce qu\'il se brise. Trop de puissance surcharge le rocher et peut le faire exploser (surtout le Quantainium). Modules et gadgets élargissent la zone verte ou renforcent le laser.'],
      ['Extraire', 'Passe le laser en mode extraction sur les fragments : le minerai part dans les conteneurs du vaisseau. Les matériaux inertes prennent aussi de la place : préfère les fragments les plus riches.'],
      ['Raffiner', 'Dans une station avec un Refinery Deck, lance un ordre de raffinage. Chaque méthode équilibre rendement, coût et durée, et chaque raffinerie a un bonus ou un malus selon le minerai (voir la fiche du minerai). L\'objectif « Minage » calcule la combinaison la plus rentable.'],
      ['Vendre', 'Récupère le minerai raffiné et vends-le au terminal qui paie le plus (fiche du minerai). Les gemmes se vendent telles quelles, sans raffinage. Le Quantainium est instable : livre-le vite.'],
    ],
  },
  salvage: {
    title: 'Salvage', word: 'ressource', Word: 'Ressource', words: 'ressources', one: 'une ressource',
    intro: 'Les ressources du salvage classées par prix, où les vendre (et raffiner les Construction Materials), et ce que rapporte ta session.',
    groups: (mm) => mm.salvage, tierMode: 'relative', listTitle: 'Tier list du salvage', search: 'Chercher une ressource…',
    none: 'Aucune ressource de salvage trouvée.', rawTitle: 'Rachat de la forme brute', activity: 'Salvage',
    legend: '♻ hull scraping · 🏗 salvage structurel · ⚗ se raffine',
    tags: (o) => [[o.info.icon, o.info.how], o.refinable && ['⚗', 'Se raffine']].filter(Boolean),
    subtitle: (g) => `${g.info.icon} ${g.info.how}${g.raw.length ? ` · formes brutes : ${g.raw.map((r) => r.name).join(', ')}` : ''}`,
    guideTitle: 'Comment fonctionne le salvage ?',
    guide: [
      ['Trouver une épave', 'Contrats de salvage (missions), épaves abandonnées, restes de combats. Vérifie que tu as le droit de la récupérer (contrat ou épave libre) : récupérer le vaisseau de quelqu\'un d\'autre sans autorisation est un crime.'],
      ['Vider l\'épave', 'Avant de la découper, récupère ce qui a de la valeur : composants (au rayon tracteur), cargaison, armes. Ils se revendent à part, souvent plus cher que la matière. Une épave dont les boucliers ou l\'alimentation sont encore actifs ne peut pas être grattée.'],
      ['Gratter la coque', 'En mode salvage, passe les faisceaux de grattage sur la coque : la matière devient du RMC (Recycled Material Composite), rangé en caisses dans la soute. C\'est la boucle la plus simple et la plus rapide. Au multi-outil, le RMC sert surtout à réparer : revendre les cartouches pleines ne rapporte rien.'],
      ['Salvage structurel', 'Une fois la coque grattée, fracture l\'épave puis désintègre les morceaux. Tu obtiens des formes brutes (Rubble, Pebbles, Salvage, Pieces) qu\'il faut raffiner en Construction Materials. Sur un Vulture, éjecte le RMC avant : les deux partagent le même stockage.'],
      ['Vendre', 'Le RMC se vend directement aux terminaux commerciaux ; les Construction Materials après raffinage. Le raffinage ajoute du temps : compare avec la tier list avant de te lancer.'],
      ['Les vaisseaux', 'RSI Salvation pour débuter, Drake Vulture en solo, Aegis Reclaimer en équipage (l\'équipage déplace les caisses vers la soute). Pour en louer ou en acheter un, crée un objectif « Vaisseau » (page Vaisseaux, rôle Salvage).'],
    ],
  },
};

/** charge les prix UEX une fois pour toute l'appli ; renvoie [modèle, état, recharger] */
function useMiningModel() {
  const [st, setSt] = useState(() => ({ loading: !miningModel(), error: '', n: 0 }));
  const load = async (force = false) => {
    setSt((o) => ({ ...o, loading: true, error: '' }));
    try {
      await ensureMiningModel(force);
      setSt((o) => ({ loading: false, error: '', n: o.n + 1 }));
      if (force) toast(miningModel()?.data.stale ? 'UEX ne répond pas : derniers prix connus gardés' : 'Prix rechargés');
    } catch (e) {
      setSt((o) => ({ ...o, loading: false, error: e.message || String(e) }));
    }
  };
  useEffect(() => { if (!miningModel()) load(); }, []);
  return [miningModel(), st, load];
}

// ---------------------------------------------------------------- pages
export const Mining = () => html`<${ResourcePage} kind="mining" />`;
export const Salvage = () => html`<${ResourcePage} kind="salvage" />`;

function ResourcePage({ kind }) {
  const cfg = CFG[kind];
  const [mm, st, load] = useMiningModel();
  const [system, setSystem] = useState(() => store.get(`${kind}-system`, 'all'));
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(() => store.get(`${kind}-pick`, null));
  const [guide, setGuide] = useState(() => store.get(`${kind}-guide`, false));
  const [calc, setCalcRaw] = useState(() => ({ rows: [], refinery: 'auto', method: 'auto', sell: 'auto', fees: '', players: 1, ...store.get(`calc-${kind}`, {}) }));
  const calcRef = useRef(null);
  const setCalc = (fn) => setCalcRaw((o) => { const n = typeof fn === 'function' ? fn(o) : fn; store.set(`calc-${kind}`, n); return n; });
  const head = html`<div class="home-head">
    <div><h1>${cfg.title}</h1><p class="muted">${cfg.intro}</p></div>
    ${mm ? html`<div class="row-btns">
      <select value=${system} onChange=${(e) => { setSystem(e.currentTarget.value); store.set(`${kind}-system`, e.currentTarget.value); }} aria-label="Système">
        <option value="all">Tous les systèmes</option>${miningSystems().map((x) => html`<option key=${x} value=${x}>${x}</option>`)}
      </select>
      <button type="button" class="btn btn-ghost" disabled=${st.loading} onClick=${() => load(true)} title="Recharger les prix UEX Corp"><${Icon} name="reload" size=${16} /> ${st.loading ? 'Chargement…' : 'Recharger'}</button>
    </div>` : null}
  </div>`;
  if (!mm) {
    return html`<div class="page mining">${head}
      <${Panel}>${st.error ? html`<${Empty}>Impossible de charger les prix UEX Corp (${st.error}). Vérifie ta connexion puis réessaie.<//>
        <p class="center"><button type="button" class="btn btn-primary" onClick=${() => load()}>Réessayer</button></p>`
        : html`<${Empty}>Chargement des prix UEX Corp…<//>`}<//>
    </div>`;
  }
  const systems = miningSystems();
  const sys = system === 'all' || systems.includes(system) ? system : 'all';
  const all = cfg.groups(mm);
  const needle = q.trim().toLowerCase();
  const tiers = assignTiers(needle ? all.filter((o) => o.name.toLowerCase().includes(needle)) : all, sys, cfg.tierMode);
  const ranked = tiers.flatMap((t) => t.items);
  const g = all.find((o) => o.id === sel) || (needle ? null : all.find((o) => o.id === ranked[0]?.id)) || null;
  const pick = (id) => {
    setSel(id); store.set(`${kind}-pick`, id);
    if (window.innerWidth < 1100) setTimeout(() => document.querySelector('.mn-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };
  const addToCalc = (res) => {
    setCalc((o) => (o.rows.some((r) => r.id === res.id) ? o : { ...o, rows: [...o.rows.filter((r) => num(r.qty) || o.rows.length > 1), { id: res.id, qty: '', state: 'raw' }] }));
    setTimeout(() => { calcRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); calcRef.current?.querySelector(`[data-calc-res="${res.id}"] input`)?.focus(); }, 60);
  };
  return html`<div class="page mining">
    ${head}
    <details class="pn mn-guide" open=${guide} onToggle=${(e) => { setGuide(e.currentTarget.open); store.set(`${kind}-guide`, e.currentTarget.open); }}>
      <summary><h2 class="pn-h"><span>${cfg.guideTitle}</span><small>${guide ? 'masquer' : 'afficher le guide'}</small></h2></summary>
      <ol class="mn-steps">${cfg.guide.map(([t, p]) => html`<li key=${t}><strong>${t}</strong><p>${p}</p></li>`)}</ol>
    </details>
    <div class="mn-grid">
      <${Panel} class="mn-tiers" title=${cfg.listTitle} aside=${mm.data.stale ? `hors ligne : derniers prix connus (${ago(mm.data.at / 1000)})` : `prix UEX Corp chargés ${ago(mm.data.at / 1000)}`}>
        <input type="search" class="mn-search" placeholder=${cfg.search} value=${q} onInput=${(e) => setQ(e.currentTarget.value)} aria-label=${cfg.search} />
        <p class="muted small mn-legend">Classés par meilleur prix de vente par SCU${sys !== 'all' ? ` dans ${sys}` : ''} · ${cfg.legend}</p>
        ${tiers.length ? html`<div class="tierlist">${tiers.map((t) => html`<div key=${t.id} class="tier-row">
          <div class="tier-label" style=${`--tc: var(--tier-${t.id})`}>${t.id}</div>
          <div class="tier-items">${t.items.map((o) => html`<button key=${o.id} type="button" class=${`ore ${g?.id === o.id ? 'on' : ''}`} style=${`--tc: var(--tier-${t.id})`} aria-pressed=${g?.id === o.id} onClick=${() => pick(o.id)}>
            <span class="ore-name">${o.name}</span>
            <span class="ore-price">${fmt(o.best)} <small>aUEC/SCU</small></span>
            <span class="ore-tags">${cfg.tags(o).map(([i, tip]) => html`<i key=${i} title=${tip}>${i}</i>`)}</span>
          </button>`)}</div>
        </div>`)}</div>` : html`<${Empty}>${cfg.none}<//>`}
      <//>
      <${Detail} cfg=${cfg} kind=${kind} g=${g} system=${sys} onCalc=${addToCalc} />
    </div>
    <div ref=${calcRef}><${SaleCalc} kind=${kind} cfg=${cfg} mm=${mm} system=${sys} calc=${calc} setCalc=${setCalc} /></div>
    <p class="muted small">Prix et rendements envoyés par les joueurs sur UEX Corp : une estimation, les prix réels varient un peu.</p>
  </div>`;
}

/** fiche d'une ressource : où vendre, où raffiner, rachat brut */
function Detail({ cfg, kind, g, system, onCalc }) {
  if (!g) return html`<${Panel} class="mn-detail"><${Empty}>Choisis ${cfg.one} dans la tier list pour voir où ${kind === 'mining' ? 'le' : 'la'} vendre et ${kind === 'mining' ? 'le' : 'la'} raffiner.<//><//>`;
  const sells = sellListFor(g, system);
  const raws = rawListFor(g, system);
  const refs = refineListFor(g, system);
  const best = sells[0]?.price || 0;
  return html`<section class="pn mn-detail">
    <div class="mn-dhead">
      <div><h2>${g.name}</h2><p class="muted small">${cfg.subtitle(g)}</p></div>
      <div class="mn-best"><small>Meilleur prix</small><strong>${fmt(best || bestPrice(g, system))}</strong><small>aUEC / SCU</small></div>
    </div>
    <div class="row-btns mn-actions">
      <button type="button" class="btn btn-sm btn-ghost" onClick=${() => onCalc(g)}>🧮 Ajouter au calculateur</button>
      ${kind === 'mining' ? html`<button type="button" class="btn btn-sm btn-ghost" onClick=${() => openGoalDraft({ kind: 'mining', oreId: g.id, system })}>🎯 En faire un objectif</button>` : null}
    </div>
    <h3 class="sub-h">Où vendre <small class="muted">du meilleur prix au pire</small></h3>
    <div class="tbl-wrap"><table class="table mn-tbl">
      <thead><tr><th class="rank">#</th><th>Terminal</th><th>Forme</th><th class="num">Prix / SCU</th><th class="num">Demande</th><th>Mis à jour</th></tr></thead>
      <tbody>${sells.length ? sells.slice(0, 25).map((p, i) => html`<tr key=${`${p.t}-${p.c}`}>
        <td class="rank">${i + 1}</td>
        <td><strong>${p.name}</strong>${where(p) ? html`<br /><small class="muted">${where(p)}</small>` : null}</td>
        <td><span class="chip">${p.form}</span></td>
        <td class="num">${fmt(p.price)}${best ? html`<br /><small class=${p.price >= best * 0.95 ? 'good' : 'muted'}>${Math.round((p.price / best) * 100)} %</small>` : null}</td>
        <td class="num muted">${p.demand ? `${fmt(p.demand)} SCU` : '—'}</td>
        <td class="muted small">${ago(p.at)}</td>
      </tr>`) : html`<tr><td colspan="6" class="muted">Aucun point de vente connu${system !== 'all' ? ' dans ce système' : ''}.</td></tr>`}</tbody>
    </table></div>
    <h3 class="sub-h">Où raffiner <small class="muted">bonus de rendement de chaque raffinerie</small></h3>
    <div class="tbl-wrap"><table class="table mn-tbl">
      <thead><tr><th>Raffinerie</th><th class="num">Rendement</th><th>Mis à jour</th></tr></thead>
      <tbody>${refs.length ? refs.map((y) => html`<tr key=${y.tn}>
        <td><strong>${y.tn}</strong>${where(y) ? html`<br /><small class="muted">${where(y)}</small>` : null}</td>
        <td class="num"><span class=${`yield ${y.value > 0 ? 'pos' : y.value < 0 ? 'neg' : ''}`}>${y.value > 0 ? '+' : ''}${y.value} %</span></td>
        <td class="muted small">${ago(y.at)}</td>
      </tr>`) : html`<tr><td colspan="3" class="muted">${g.refinable ? 'Pas de données de rendement.' : 'Ne se raffine pas : se vend tel quel.'}</td></tr>`}</tbody>
    </table></div>
    ${raws.length ? html`<h3 class="sub-h">${cfg.rawTitle}</h3>
      <div class="tbl-wrap"><table class="table mn-tbl"><tbody>${raws.slice(0, 8).map((p) => html`<tr key=${`${p.t}-${p.c}`}>
        <td><strong>${p.name}</strong>${where(p) ? html`<br /><small class="muted">${where(p)}</small>` : null}</td>
        <td class="num">${fmt(p.price)} aUEC/SCU</td><td class="muted small">${ago(p.at)}</td>
      </tr>`)}</tbody></table></div>` : null}
  </section>`;
}

// ---------------------------------------------------------------- calculateur de vente (fin de session)
function SaleCalc({ kind, cfg, mm, system, calc: c, setCalc }) {
  const groups = cfg.groups(mm);
  const byName = groups.slice().sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const byValue = () => groups.slice().sort((a, b) => bestPrice(b, system) - bestPrice(a, system));
  useEffect(() => { if (!c.rows.length && groups.length) setCalc((o) => ({ ...o, rows: [{ id: byValue()[0].id, qty: '', state: 'raw' }] })); }, [c.rows.length, groups.length]);
  const set = (patch) => setCalc((o) => ({ ...o, ...patch }));
  const setRow = (i, patch) => setCalc((o) => ({ ...o, rows: o.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const sellsFor = (g) => sellListFor(g, system).filter((p) => p.form === 'Raffiné' || !g.refinable);
  const sellOpt = c.sell === 'auto' ? null : Number(c.sell);
  // points de vente qui rachètent au moins une ressource de la liste
  const buyers = new Map();
  for (const r of c.rows) {
    const g = groups.find((x) => x.id === r.id);
    if (!g) continue;
    for (const p of sellsFor(g)) {
      const o = buyers.get(p.t) || { t: p.t, name: p.name, place: where(p), n: new Set() };
      o.n.add(g.id);
      buyers.set(p.t, o);
    }
  }
  const sellChoice = sellOpt && buyers.has(sellOpt) ? sellOpt : null;
  const refineries = [...new Set(mm.data.yields.filter((y) => system === 'all' || !y.system || y.system === system).map((y) => y.tn))].sort();
  const anyRefinable = groups.some((g) => g.refinable);
  const lineResult = (r) => {
    const g = groups.find((x) => x.id === r.id);
    const qty = num(r.qty);
    if (!g || !qty) return null;
    if (r.state === 'refined' || !g.refinable) {
      const sells = sellsFor(g);
      const sell = sellChoice ? sells.find((p) => p.t === sellChoice) : sells[0];
      const value = sell ? qty * sell.price : 0;
      return { g, qty, how: g.refinable ? 'Déjà raffiné' : 'Vente directe', refined: qty, cost: 0, sell, value, net: value, hours: 0, missing: !sell };
    }
    const plan = refiningPlan(g, qty, { system, sell: sellChoice || undefined, refinery: c.refinery === 'auto' ? undefined : c.refinery });
    const soldHere = !sellChoice || plan.sells.some((p) => p.t === sellChoice);
    const opt = (c.method !== 'auto' && plan.options.find((o) => o.key === `m${c.method}`)) || plan.best;
    if (!opt) return { g, qty, how: '—', refined: 0, cost: 0, sell: null, value: 0, net: 0, hours: 0, missing: true };
    if (!soldHere && opt.key !== 'raw') return { g, qty, how: opt.name, refined: opt.refined, cost: opt.cost, sell: null, value: 0, net: -opt.cost, hours: opt.hours, missing: true, refinery: plan.refinery };
    const sell = opt.key === 'raw' ? opt.rawAt : plan.sell;
    return { g, qty, how: opt.name, refined: opt.refined, cost: opt.cost, sell, value: opt.value, net: opt.net, hours: opt.hours, refinery: opt.key === 'raw' ? null : plan.refinery, missing: !sell || !plan.price };
  };
  const ok = c.rows.map(lineResult).filter(Boolean);
  const value = ok.reduce((t, r) => t + r.value, 0);
  const cost = ok.reduce((t, r) => t + r.cost, 0);
  const fees = num(c.fees);
  const net = value - cost - fees;
  const players = Math.max(1, Math.min(50, parseInt(c.players, 10) || 1));
  const hours = Math.max(0, ...ok.map((r) => r.hours));
  // dernier résultat, repris par la page Paye (« Reprendre ce montant »)
  const items = ok.map((r) => `${r.g.name} ${fmt1(r.qty)} SCU`).join(', ');
  const lastKey = ok.length ? `${Math.round(value)}|${Math.round(cost)}|${Math.round(fees)}|${items}` : '';
  useEffect(() => { if (lastKey) store.set(`calc-last-${kind}`, { at: Date.now(), value: Math.round(value), cost: Math.round(cost), fees: Math.round(fees), items }); }, [lastKey]);
  const add = () => {
    const used = new Set(c.rows.map((r) => r.id));
    const next = byValue().find((g) => !used.has(g.id)) || groups[0];
    if (next) setCalc((o) => ({ ...o, rows: [...o.rows, { id: next.id, qty: '', state: 'raw' }] }));
  };
  const note = () => prefillGain({
    task: `Vente ${kind === 'mining' ? 'minage' : 'salvage'} : ${ok.map((r) => r.g.name).join(', ')}`.slice(0, 80),
    activity: cfg.activity,
    amount: Math.round(net / players),
    note: `${ok.map((r) => `${r.g.name} ${fmt1(r.qty)}`).join(', ')} SCU${players > 1 ? ` · part de 1/${players} sur ${fmt(net)} aUEC` : ''}`.slice(0, 300),
  });
  return html`<${Panel} class="mn-calc" title="🧮 Calculateur de vente" aside=${`ce que rapporte ta session : ${cfg.words}, raffinage, vente`}>
    <div class="calc-rows">${c.rows.map((r, i) => {
      const g = groups.find((x) => x.id === r.id);
      return html`<div key=${i} class="calc-row" data-calc-res=${r.id}>
        <select value=${String(r.id)} onChange=${(e) => setRow(i, { id: Number(e.currentTarget.value) })} aria-label=${cfg.Word}>
          ${byName.map((x) => html`<option key=${x.id} value=${String(x.id)}>${x.name}</option>`)}
        </select>
        <input type="text" inputmode="decimal" placeholder="Quantité (SCU)" value=${r.qty} onInput=${(e) => setRow(i, { qty: e.currentTarget.value })} aria-label="Quantité en SCU" />
        ${g?.refinable ? html`<select value=${r.state === 'refined' ? 'refined' : 'raw'} onChange=${(e) => setRow(i, { state: e.currentTarget.value })} aria-label="État">
          <option value="raw">Brut, à raffiner</option><option value="refined">Déjà raffiné</option>
        </select>` : html`<span class="muted small calc-direct">Se vend tel quel</span>`}
        <button type="button" class="ic-btn" title="Retirer" aria-label="Retirer" onClick=${() => setCalc((o) => ({ ...o, rows: o.rows.filter((_, j) => j !== i) }))}><${Icon} name="close" size=${15} /></button>
      </div>`;
    })}</div>
    <button type="button" class="btn btn-sm btn-ghost" onClick=${add}><${Icon} name="plus" size=${14} /> Ajouter ${cfg.one}</button>
    <div class="calc-opts">
      ${anyRefinable ? html`<label class="f">Raffinerie<select value=${c.refinery} onChange=${(e) => set({ refinery: e.currentTarget.value })}>
          <option value="auto">La meilleure (auto)</option>${refineries.map((x) => html`<option key=${x} value=${x}>${x}</option>`)}
        </select></label>
        <label class="f">Méthode de raffinage<select value=${String(c.method)} onChange=${(e) => set({ method: e.currentTarget.value })}>
          <option value="auto">La plus rentable</option>${mm.data.methods.map((x) => html`<option key=${x.id} value=${String(x.id)}>${x.name}</option>`)}
        </select></label>` : null}
      <label class="f">Lieu de vente<select value=${sellChoice ? String(sellChoice) : 'auto'} onChange=${(e) => set({ sell: e.currentTarget.value })}>
        <option value="auto">Le meilleur prix (auto)</option>
        ${[...buyers.values()].sort((a, b) => b.n.size - a.n.size || a.name.localeCompare(b.name, 'fr')).map((x) => html`<option key=${x.t} value=${String(x.t)}>${x.name}${x.place ? ` · ${x.place}` : ''} (${x.n.size}/${c.rows.length})</option>`)}
      </select></label>
      <label class="f">Autres frais (aUEC)<input type="text" inputmode="decimal" placeholder="carburant, location…" value=${c.fees} onInput=${(e) => set({ fees: e.currentTarget.value })} /></label>
      <label class="f">Partager entre<input type="number" min="1" max="50" value=${c.players} onInput=${(e) => set({ players: e.currentTarget.value })} /></label>
    </div>
    ${ok.length ? html`
      <div class="tbl-wrap"><table class="table mn-tbl calc-tbl">
        <thead><tr><th>${cfg.Word}</th><th class="num">Quantité</th><th>Traitement</th><th class="num">Après raffinage</th><th class="num">Frais</th><th>Vendu à</th><th class="num">Valeur</th></tr></thead>
        <tbody>${ok.map((r, i) => html`<tr key=${i}>
          <td><strong>${r.g.name}</strong></td>
          <td class="num">${fmt1(r.qty)} SCU</td>
          <td>${r.how}${r.refinery ? html`<br /><small class="muted">${r.refinery.tn}${r.refinery.value ? ` (${r.refinery.value > 0 ? '+' : ''}${r.refinery.value} %)` : ''}${r.hours ? ` · ${fmtHours(r.hours)}` : ''}</small>` : null}</td>
          <td class="num">${fmt1(r.refined)} SCU</td>
          <td class="num">${r.cost ? `−${fmt(r.cost)}` : '—'}</td>
          <td>${r.sell ? html`${r.sell.name} <span class="muted">${fmt(r.sell.price)}/SCU</span>${where(r.sell) ? html`<br /><small class="muted">${where(r.sell)}</small>` : null}` : html`<span class="bad-text">Pas racheté ici</span>`}</td>
          <td class="num strong">${fmt(r.value)}</td>
        </tr>`)}</tbody>
      </table></div>
      <div class="calc-total">
        <div class="calc-lines">
          <span>Valeur de vente <b>${fmt(value)}</b></span>
          ${cost ? html`<span>Frais de raffinage <b class="bad-text">−${fmt(cost)}</b></span>` : null}
          ${fees ? html`<span>Autres frais <b class="bad-text">−${fmt(fees)}</b></span>` : null}
          ${hours ? html`<span>Raffinage le plus long <b>${fmtHours(hours)}</b></span>` : null}
        </div>
        <div class="calc-net"><small>Bénéfice net</small><strong>${fmt(net)} aUEC</strong>${players > 1 ? html`<small>soit <b>${fmt(net / players)}</b> par joueur (${players})</small>` : null}</div>
        ${net > 0 ? html`<button type="button" class="btn btn-primary" onClick=${note}>📝 Noter comme tâche</button>` : null}
      </div>
      ${ok.some((r) => r.missing) ? html`<p class="muted small">Certaines ${cfg.words} ne sont pas rachetées au lieu choisi : choisis « Le meilleur prix (auto) » ou un autre terminal.</p>` : null}`
      : html`<${Empty}>Indique les quantités pour voir ce que tu vas gagner.<//>`}
  <//>`;
}

// ---------------------------------------------------------------- planificateur de l'objectif « Minage »
/** minerai + quantité + système -> la meilleure façon de raffiner et vendre ; onPlan reçoit { title, net, details } */
export function MiningPlanner({ oreId: firstOre = null, system: firstSystem = 'all', onPlan }) {
  const [mm, st, load] = useMiningModel();
  const [oreId, setOreId] = useState(firstOre);
  const [qty, setQty] = useState('32');
  const [system, setSystem] = useState(firstSystem);
  const [choice, setChoice] = useState({ method: null, refinery: null, sell: null });
  const reset = () => setChoice({ method: null, refinery: null, sell: null });
  const ores = mm ? oresRanked() : [];
  const ore = mm ? oreById(oreId) || oreById(ores[0]?.id) : null;
  const q = num(qty);
  const sys = mm && (system === 'all' || miningSystems().includes(system)) ? system : 'all';
  const plan = ore && q > 0 ? refiningPlan(ore, q, { system: sys, refinery: choice.refinery, sell: choice.sell }) : null;
  const chosen = plan ? plan.options.find((o) => o.key === choice.method) || plan.best : null;
  const isRaw = chosen?.key === 'raw';
  const isDirect = chosen?.key === 'direct';
  const details = chosen ? {
    ore: ore.name, ore_id: ore.id, qty: q, method: chosen.name,
    refinery: isRaw || isDirect ? null : plan.refinery?.tn || null, bonus: isRaw || isDirect ? 0 : plan.bonus,
    sell: isRaw ? chosen.rawAt.name : plan.sell?.name || null, sell_price: isRaw ? chosen.rawAt.price : plan.price,
    refined: Math.round(chosen.refined * 10) / 10, cost: Math.round(chosen.cost), hours: Math.round(chosen.hours * 10) / 10, net: Math.round(chosen.net),
  } : null;
  const key = details ? JSON.stringify(details) : '';
  useEffect(() => { onPlan(details ? { title: `${fmt(q)} SCU de ${ore.name}`, net: details.net, details } : null); }, [key]);
  if (!mm) {
    return html`<div class="mg-plan">${st.error ? html`<p class="muted">Impossible de charger les prix UEX Corp (${st.error}). <button type="button" class="link" onClick=${() => load()}>Réessayer</button></p>`
      : html`<p class="muted">Chargement des données de minage…</p>`}</div>`;
  }
  return html`<div class="mg-plan">
    <div class="f-row">
      <label class="f">Minerai<select value=${String(ore?.id || '')} onChange=${(e) => { setOreId(Number(e.currentTarget.value)); reset(); }}>
        ${ores.map((o) => html`<option key=${o.id} value=${String(o.id)}>[${o.tier}] ${o.name} — ${fmt(o.best)} aUEC/SCU</option>`)}
      </select></label>
      <label class="f">Quantité à miner (SCU brut)<input type="text" inputmode="decimal" value=${qty} onInput=${(e) => setQty(e.currentTarget.value)} /></label>
      <label class="f">Système<select value=${sys} onChange=${(e) => { setSystem(e.currentTarget.value); reset(); }}>
        <option value="all">Tous les systèmes</option>${miningSystems().map((x) => html`<option key=${x} value=${x}>${x}</option>`)}
      </select></label>
    </div>
    ${!(q > 0) ? html`<p class="muted">Indique une quantité valide (ex : 32, 96, 1,5k).</p>`
      : !chosen ? html`<p class="muted">Pas assez de données pour ce minerai dans ce système.</p>` : html`
      <div class="f-row">
        ${ore.refinable && plan.refineries.length ? html`<label class="f">Raffinerie <small class="muted">(meilleur bonus par défaut)</small>
          <select disabled=${isRaw} value=${plan.refinery?.tn || ''} onChange=${(e) => setChoice((o) => ({ ...o, refinery: e.currentTarget.value }))}>
            ${plan.refineries.map((r) => html`<option key=${r.tn} value=${r.tn}>${r.tn}${r.system ? ` · ${r.system}` : ''} — ${r.value > 0 ? '+' : ''}${r.value} %</option>`)}
          </select></label>` : null}
        ${plan.sells.length ? html`<label class="f">Revendre à <small class="muted">(meilleur prix par défaut)</small>
          <select disabled=${isRaw} value=${String(plan.sell?.t || '')} onChange=${(e) => setChoice((o) => ({ ...o, sell: Number(e.currentTarget.value) }))}>
            ${plan.sells.map((p) => html`<option key=${p.t} value=${String(p.t)}>${p.name}${p.place ? ` — ${p.place}` : ''}${p.system ? ` · ${p.system}` : ''} — ${fmt(p.price)} aUEC/SCU</option>`)}
          </select></label>` : html`<p class="muted small">Aucun point de vente connu pour ce minerai${sys !== 'all' ? ' dans ce système' : ''}.</p>`}
      </div>
      <div class="tbl-wrap"><table class="table mn-tbl plan-tbl">
        <thead><tr><th></th><th>Méthode</th><th class="num">Rendement</th><th class="num">Raffiné</th><th class="num">Coût</th><th class="num">Durée</th><th class="num">Gain net (aUEC)</th></tr></thead>
        <tbody>${plan.options.map((o, i) => {
          const me = o.method;
          const est = me && (me.estimated || me.costPerScu == null);
          const on = o.key === chosen.key;
          return html`<tr key=${o.key} class=${`plan-row ${on ? 'on' : ''}`} onClick=${() => setChoice((x) => ({ ...x, method: o.key }))}>
            <td><input type="radio" name="mg-method" checked=${on} aria-label=${o.name} onChange=${() => setChoice((x) => ({ ...x, method: o.key }))} /></td>
            <td><strong>${o.name}</strong>${i === 0 ? html` <span class="best-tag">⭐ Plus rentable</span>` : null}
              ${me ? html`<br /><small class="muted">Rendement ${dots(me.ry)} · Coût ${dots(me.rc)} · Vitesse ${dots(me.rs)}${me.samples ? ` · ${me.samples} rapport${me.samples > 1 ? 's' : ''}` : ''}</small>` : null}
              ${o.rawAt ? html`<br /><small class="muted">Rachat : ${o.rawAt.name}</small>` : null}</td>
            <td class="num">${est ? '≈ ' : ''}${Math.round((o.refined / q) * 100)} %</td>
            <td class="num">${fmt1(o.refined)} SCU</td>
            <td class="num">${o.cost ? fmt(o.cost) : (me && me.costPerScu == null ? '?' : '0')}</td>
            <td class="num">${fmtHours(o.hours)}</td>
            <td class="num strong">${fmt(o.net)}</td>
          </tr>`;
        })}</tbody>
      </table></div>
      <div class="plan-sum">
        <span>⛏ Miner <strong>${fmt(q)} SCU</strong> de <strong>${ore.name}</strong>
          ${isRaw ? html` → vendre brut à <strong>${chosen.rawAt.name}</strong>`
            : isDirect ? html` → vendre à <strong>${plan.sell?.name || '—'}</strong>`
            : html` → raffiner (<strong>${chosen.name}</strong>${plan.refinery ? html` à <strong>${plan.refinery.tn}</strong>, ${plan.bonus > 0 ? '+' : ''}${plan.bonus} %` : null}) → vendre ${fmt1(chosen.refined)} SCU à <strong>${plan.sell?.name || '—'}</strong>`}</span>
        <span class="plan-total">≈ ${fmt(chosen.net)} aUEC</span>
      </div>
      <p class="muted small">Estimation à partir des rapports de raffinage et des prix envoyés par les joueurs sur UEX Corp. ≈ : pas assez de rapports, valeur approximative.</p>`}
  </div>`;
}
