import { paramsToQuery } from './core/params';
import { cycleFunction } from './decor/names';
import { cycleDoorRetouche, retouchesToQuery, togglePillars, type Retouches } from './core/retouches';
import { getTheme } from './decor/themes';
import { renderToQuery } from './render/options';
import { roomHasPillars } from './render/parts/pillars';
import { t } from './i18n';
import { tryComputeView, type View } from './ui/app';
import { mountExportPanel } from './ui/exportPanel';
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

function show(result: View | { error: string }): void {
  if ('error' in result) {
    // On garde l'aperçu précédent et on signale l'erreur.
    showMessages([result.error]);
    return;
  }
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
// d'une salle fait défiler sa fonction (5a §8).
preview.addEventListener('click', (e) => {
  const level = current?.dungeon.levels[0];
  const target = e.target instanceof Element ? e.target.closest('[data-label-room], [data-door], [data-room]') : null;
  if (!current || !level || !target) return;
  const label = target.getAttribute('data-label-room');
  const door = target.getAttribute('data-door');
  const room = target.getAttribute('data-room');
  const theme = current.render.theme;
  const next = label !== null
    ? (theme === 'none' ? current.retouches : cycleFunction(current.retouches, level, getTheme(theme), current.params.seed, Number(label)))
    : door !== null
    ? cycleDoorRetouche(current.retouches, level, Number(door))
    : room !== null ? togglePillars(current.retouches, level, Number(room), roomHasPillars) : current.retouches;
  if (next !== current.retouches) showRetouches(current, next);
});

const initial = tryComputeView(location.search, randomSeed);
show(initial);
if ('error' in initial) throw new Error(initial.error);
panel = mountPanel(panelRoot, { params: initial.params, render: initial.render }, (p, r) => {
  // Une seed vide ne peut pas être générée (le champ en tire une au `change`) : on garde le plan précédent.
  if (p.seed === '') return;
  // Retouches en cours transmises : `computeView` les garde si le plan ne change pas, les vide sinon.
  const rq = current ? retouchesToQuery(current.retouches) : '';
  show(tryComputeView(`${paramsToQuery(p)}&${renderToQuery(r)}${rq ? `&${rq}` : ''}`, randomSeed));
});
panel.showRoundCount(roundCount(initial));
mountExportPanel(panelRoot, () => {
  const level = current?.dungeon.levels[0];
  return current && level ? { level, params: current.params, render: current.render, retouches: current.retouches } : null;
});
