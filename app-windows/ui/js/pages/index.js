// Les pages de la console et le rail de navigation
import { Bridge } from './bridge.js';
import { Home } from './home.js';
import { Journal } from './journal.js';
import { Notifications } from './notifications.js';
import { Settings } from './settings.js';
import { Goals } from './goals.js';
import { Sessions } from './sessions.js';
import { Stats } from './stats.js';
import { Calendar } from './calendar.js';
import { Members } from './members.js';
import { Profile } from './profile.js';
import { Fleet } from './fleet.js';
import { History } from './history.js';
import { Chat } from './chat.js';
import { Ships } from './ships.js';
import { Mining, Salvage } from './mining.js';
import { Trade } from './trade.js';
import { Payout } from './payout.js';
import { Equipment } from './equipment.js';
import { Refuel, Merc } from './guide.js';
import { Tips } from './tips.js';
import { PatchNotes } from './patchnotes.js';
import { Admin } from './admin.js';

const P = (id, label, icon, extra = {}) => ({ id, label, icon, ...extra });

export const NAV = [
  P('bridge', 'Pont', 'compass', { title: 'Pont de commandement', comp: Bridge }),
  P('home', 'Accueil', 'home', { comp: Home }),
  P('goals', 'Objectifs', 'target', { comp: Goals }),
  P('sessions', 'Sessions', 'calendar', { comp: Sessions }),
  P('calendar', 'Calendrier', 'week', { comp: Calendar }),
  P('journal', 'Journal de bord', 'logbook', { comp: Journal }),
  P('stats', 'Stats', 'bars', { comp: Stats }),
  P('tips', 'Bons plans', 'bulb', { comp: Tips }),
  P('patchnotes', 'Patch notes', 'patch', { comp: PatchNotes }),
  P('notifications', 'Notifications', 'bell', { comp: Notifications }),
  { group: 'orga', label: 'Orga', icon: 'columns', items: [
    P('members', 'Membres', 'people', { comp: Members }), P('profile', 'Profils', 'idcard', { comp: Profile }), P('fleet', 'Flotte', 'ship', { comp: Fleet }), P('history', 'Historique', 'history', { comp: History }),
    P('chat', 'Chat', 'chat', { title: 'Chat de l\'orga', comp: Chat }),
  ] },
  { group: 'tools', label: 'Outils', icon: 'wrench', items: [
    P('ships', 'Vaisseaux', 'ship', { comp: Ships }), P('mining', 'Minage', 'gem', { comp: Mining }), P('salvage', 'Salvage', 'recycle', { comp: Salvage }),
    P('trade', 'Commerce', 'crate', { comp: Trade }), P('payout', 'Paye', 'coins', { comp: Payout }), P('equipment', 'Équipement', 'shield', { comp: Equipment }),
    P('refuel', 'Ravitaillement', 'fuel', { title: 'Métier : ravitaillement', comp: Refuel }), P('merc', 'Mercenaire', 'crosshair', { title: 'Métier : mercenaire', comp: Merc }),
  ] },
  P('admin', 'Admin', 'gear', { officer: true, comp: Admin }),
];
const SETTINGS = P('settings', 'Mon appli', 'monitor', { title: 'Mon appli et mon compte', comp: Settings });
export const ALL = [...NAV.flatMap((x) => (x.group ? x.items : [x])), SETTINGS];
export const pageById = (id) => ALL.find((p) => p.id === id) || ALL[0];
