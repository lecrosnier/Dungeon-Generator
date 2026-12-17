import { setFunction } from './decor/names';
import { cycleDoorRetouche, type Retouches } from './core/retouches';
import { t } from './i18n';
import {
  addLevelQuery, exportContext, functionMenuAt, levelChangeView, newDungeonQuery, removeLevelQuery, rerollQuery, retouchesChangeQuery,
  selectFloorQuery, startView, togglePillarsAt, tryComputeView, type View,
} from './ui/app';
import { popDraw, pushDraw, type DrawHistory } from './ui/history';
import { mountExportPanel } from './ui/exportPanel';
import { closeFunctionMenu, openFunctionMenu } from './ui/functionMenu';
import { levelTabs, mountLevelTabs } from './ui/levelTabs';
import { mountPanel, panelLevel } from './ui/panel';
import { randomSeed } from './ui/seed';
import './style.css';

document.title = t('app.title');

const preview = document.getElementById('preview');
const panelRoot = document.getElementById('panel');
const messages = document.getElementById('messages');
const help = document.getElementById('preview-help');
const tabsRoot = document.getElementById('level-tabs');
if (!preview || !panelRoot || !messages || !help || !tabsRoot) throw new Error('Conteneurs manquants dans index.html');
help.textContent = t('help.preview');
const helpBtn = document.getElementById('help-btn');
if (!helpBtn) throw new Error('Bouton d\'aide manquant dans index.html');
helpBtn.textContent = t('help.button');
helpBtn.title = t('help.title');
function setHelp(open: boolean): void {
  help!.hidden = !open;
  helpBtn!.setAttribute('aria-expanded', String(open));
}
helpBtn.addEventListener('click', (e) => { e.stopPropagation(); setHelp(help!.hasAttribute('hidden')); });
document.addEventListener('click', (e) => { if (!help!.hidden && !help!.contains(e.target as Node)) setHelp(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !help!.hidden) setHelp(false); });

function showMessages(list: string[]): void {
  messages!.replaceChildren(
    ...list.map((m) => {
      const li = document.createElement('li');
      li.textContent = m;
      return li;
    }),
  );
}

let current: View | null = null;

/** Nombre de salles rondes du plan, montré grisé dans le panneau quand « Salles rondes » est en Auto. */
const roundCount = (v: View): number | null => v.dungeon.levels[0]?.rooms.filter((r) => r.shape.kind === 'round').length ?? null;
let panel: ReturnType<typeof mountPanel> | null = null;
// États précédents du donjon entier (spec multi-niveaux §10) : « Autre tirage », « Nouveau donjon », ajout et retrait
// d'un niveau empilent ; ◀ dépile.
let draws: DrawHistory = [];

// Toute vue tirée de la vue affichée lui est comparée (`previous` de `computeView`) : seuls les niveaux dont le plan
// change perdent leurs retouches. Un lien ouvert ou un état restauré par ◀ est lu tel quel, sans vue précédente.
const tabs = mountLevelTabs(tabsRoot, {
  onSelect(floor) {
    if (current && floor !== current.floor) showLevel(tryComputeView(selectFloorQuery(current, floor), randomSeed, current));
  },
  onRemove(floor) {
    if (current) drawn(tryComputeView(removeLevelQuery(current, floor), randomSeed, current));
  },
  onAdd(direction) {
    if (current) drawn(tryComputeView(addLevelQuery(current, direction), randomSeed, current));
  },
});

function show(result: View | { error: string }): void {
  if ('error' in result) {
    // On garde l'aperçu précédent et on signale l'erreur.
    showMessages([result.error]);
    return;
  }
  closeFunctionMenu();
  current = result;
  history.replaceState(null, '', `?${result.query}`);
  preview!.innerHTML = result.svg;
  showMessages(result.messages);
  tabs.update(levelTabs(result.stack, result.floor));
  panel?.showRoundCount(roundCount(result));
}

/** Vue d'un autre niveau ou d'une autre pile : le panneau reprend les réglages du niveau affiché. */
function showLevel(result: View | { error: string }): void {
  show(result);
  if ('error' in result) return;
  panel?.set(result.params, result.render, panelLevel(result.stack, result.floor));
}

/** Nouvel état du donjon (tirage, ajout, retrait) : l'état affiché avant est empilé pour ◀. */
function drawn(result: View | { error: string }): void {
  const before = current;
  showLevel(result);
  if ('error' in result || !before || result.query === before.query) return;
  draws = pushDraw(draws, before.query);
  panel?.setBackEnabled(draws.length > 0);
}

/** Vue recalculée avec d'autres retouches du niveau affiché, sans régénérer (même plan : `computeView` les garde). */
function showRetouches(view: View, r: Retouches): void {
  show(tryComputeView(retouchesChangeQuery(view, r), randomSeed, view));
}

// Clics dans l'aperçu (§6, §7.3, 3b §7.4) : un escalier affiche son niveau d'arrivée (multi-niveaux §8) ; une porte ou
// un emplacement de passage change de type (cycle de passage ou de 3a selon `nextKindFor`), une salle taillée gagne
// ou perd ses piliers (jamais gagnés dans la salle d'un escalier) ; avec un thème, le numéro d'une salle ouvre le
// menu de ses fonctions (5a §8).
preview.addEventListener('click', (e) => {
  const view = current;
  const level = view?.dungeon.levels[0];
  const target = e.target instanceof Element ? e.target.closest('[data-target-floor], [data-label-room], [data-door], [data-room]') : null;
  if (!view || !level || !target) return;
  const stairTo = target.getAttribute('data-target-floor');
  const label = target.getAttribute('data-label-room');
  const door = target.getAttribute('data-door');
  const room = target.getAttribute('data-room');
  if (stairTo !== null) {
    showLevel(tryComputeView(selectFloorQuery(view, Number(stairTo)), randomSeed, view));
    return;
  }
  if (label !== null) {
    const roomId = Number(label);
    const menu = functionMenuAt(view, roomId);
    if (!menu) return;
    openFunctionMenu(target, menu, (id) => {
      // `current` peut avoir changé entre-temps : le menu se ferme à chaque rendu, donc c'est encore `view`.
      const next = setFunction(view.retouches, level, roomId, id);
      if (next !== view.retouches) showRetouches(view, next);
    });
    return;
  }
  const next = door !== null
    ? cycleDoorRetouche(view.retouches, level, Number(door))
    : room !== null ? togglePillarsAt(view, Number(room)) : view.retouches;
  if (next !== view.retouches) showRetouches(view, next);
});

const initial = startView(location.search, randomSeed);
show(initial);
panel = mountPanel(
  panelRoot,
  { params: initial.params, render: initial.render, level: panelLevel(initial.stack, initial.floor) },
  (p, r) => {
    // Une seed vide ne peut pas être générée (le champ en tire une au `change`) : on garde le plan précédent.
    if (p.seed === '' || !current) return;
    // Retouches en cours transmises : `computeView` les garde si le plan ne change pas, les vide sinon.
    // Le panneau n'est pas resynchronisé : les règles du niveau affiché ne dépendent pas de ses propres réglages.
    const result = levelChangeView(current, p, r, randomSeed);
    if (result) show(result);
    // Réglages revenus à ceux de l'aperçu affiché : on efface l'erreur d'un calcul précédent resté à l'écran.
    else showMessages(current.messages);
  },
  {
    onReroll() {
      // Nouvelle seed pour le niveau affiché, mêmes réglages et même rendu ; son plan change, donc pas de retouches.
      if (current) drawn(tryComputeView(rerollQuery(current, randomSeed()), randomSeed, current));
    },
    onNewDungeon() {
      if (current) drawn(tryComputeView(newDungeonQuery(current, randomSeed()), randomSeed, current));
    },
    onBack() {
      const popped = popDraw(draws);
      if (!popped) return;
      // Rouvert comme un lien, sans vue précédente : retouches de l'état restauré comprises.
      const result = tryComputeView(popped.query, randomSeed);
      showLevel(result);
      if ('error' in result) return;
      draws = popped.history;
      panel?.setBackEnabled(draws.length > 0);
    },
  },
);
panel.showRoundCount(roundCount(initial));
panel.setBackEnabled(false);
mountExportPanel(panel.exportRoot, () => (current ? exportContext(current) : null));
