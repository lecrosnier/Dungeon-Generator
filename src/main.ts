import { paramsToQuery } from './core/params';
import { functionMenu, setFunction } from './decor/names';
import { cycleDoorRetouche, retouchesToQuery, togglePillars, type Retouches } from './core/retouches';
import { getTheme } from './decor/themes';
import { renderToQuery } from './render/options';
import { roomHasPillars } from './render/parts/pillars';
import { t } from './i18n';
import { tryComputeView, type View } from './ui/app';
import { popDraw, pushDraw, type DrawHistory } from './ui/history';
import { mountExportPanel } from './ui/exportPanel';
import { closeFunctionMenu, openFunctionMenu } from './ui/functionMenu';
import { mountPanel } from './ui/panel';
import { randomSeed } from './ui/seed';
import './style.css';

document.title = t('app.title');

const preview = document.getElementById('preview');
const panelRoot = document.getElementById('panel');
const messages = document.getElementById('messages');
const help = document.getElementById('preview-help');
if (!preview || !panelRoot || !messages || !help) throw new Error('Conteneurs manquants dans index.html');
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
// Tirages précédents (refonte UI §6) : seul « Autre tirage » empile ; ◀ dépile.
let draws: DrawHistory = [];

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
  panel?.showRoundCount(roundCount(result));
}

/** Vue recalculée avec d'autres retouches, sans régénérer (même plan : `computeView` les garde). */
function showRetouches(view: View, r: Retouches): void {
  const rq = retouchesToQuery(r);
  show(tryComputeView(`${paramsToQuery(view.params)}&${renderToQuery(view.render)}${rq ? `&${rq}` : ''}`, randomSeed));
}

// Clics dans l'aperçu (§6, §7.3, 3b §7.4) : une porte ou un emplacement de passage change de type (cycle de
// passage ou de 3a selon `nextKindFor`), une salle taillée gagne ou perd ses piliers ; avec un thème, le numéro
// d'une salle ouvre le menu de ses fonctions (5a §8).
preview.addEventListener('click', (e) => {
  const view = current;
  const level = view?.dungeon.levels[0];
  const target = e.target instanceof Element ? e.target.closest('[data-label-room], [data-door], [data-room]') : null;
  if (!view || !level || !target) return;
  const label = target.getAttribute('data-label-room');
  const door = target.getAttribute('data-door');
  const room = target.getAttribute('data-room');
  const theme = view.render.theme;
  if (label !== null) {
    if (theme === 'none') return;
    const roomId = Number(label);
    const menu = functionMenu(level, getTheme(theme), view.params.seed, view.retouches, roomId);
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
    : room !== null ? togglePillars(view.retouches, level, Number(room), roomHasPillars) : view.retouches;
  if (next !== view.retouches) showRetouches(view, next);
});

const initial = tryComputeView(location.search, randomSeed);
show(initial);
if ('error' in initial) throw new Error(initial.error);
panel = mountPanel(
  panelRoot,
  { params: initial.params, render: initial.render },
  (p, r) => {
    // Une seed vide ne peut pas être générée (le champ en tire une au `change`) : on garde le plan précédent.
    if (p.seed === '') return;
    // Retouches en cours transmises : `computeView` les garde si le plan ne change pas, les vide sinon.
    const rq = current ? retouchesToQuery(current.retouches) : '';
    show(tryComputeView(`${paramsToQuery(p)}&${renderToQuery(r)}${rq ? `&${rq}` : ''}`, randomSeed));
  },
  {
    onReroll() {
      if (!current) return;
      const before = current;
      // Nouvelle seed, mêmes réglages et même rendu ; le plan change, donc pas de retouches.
      const result = tryComputeView(`${paramsToQuery({ ...before.params, seed: randomSeed() })}&${renderToQuery(before.render)}`, randomSeed);
      show(result);
      if ('error' in result) return;
      draws = pushDraw(draws, before.query);
      panel?.set(result.params, result.render);
      panel?.setBackEnabled(draws.length > 0);
    },
    onBack() {
      const popped = popDraw(draws);
      if (!popped) return;
      // Rouvert comme un lien : retouches du tirage restauré comprises (`fresh`).
      const result = tryComputeView(popped.query, randomSeed, { fresh: true });
      show(result);
      if ('error' in result) return;
      draws = popped.history;
      panel?.set(result.params, result.render);
      panel?.setBackEnabled(draws.length > 0);
    },
  },
);
panel.showRoundCount(roundCount(initial));
panel.setBackEnabled(false);
mountExportPanel(panel.exportRoot, () => {
  const level = current?.dungeon.levels[0];
  return current && level ? { level, params: current.params, render: current.render, retouches: current.retouches } : null;
});
