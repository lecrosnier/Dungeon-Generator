import { paramsToQuery } from './core/params';
import { retouchesToQuery } from './core/retouches';
import { renderToQuery } from './render/options';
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
if (!preview || !panelRoot || !messages) throw new Error('Conteneurs manquants dans index.html');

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
}

const initial = tryComputeView(location.search, randomSeed);
show(initial);
if ('error' in initial) throw new Error(initial.error);
mountPanel(panelRoot, { params: initial.params, render: initial.render }, (p, r) => {
  // Une seed vide ne peut pas être générée (le champ en tire une au `change`) : on garde le plan précédent.
  if (p.seed === '') return;
  // Retouches en cours transmises : `computeView` les garde si le plan ne change pas, les vide sinon.
  const rq = current ? retouchesToQuery(current.retouches) : '';
  show(tryComputeView(`${paramsToQuery(p)}&${renderToQuery(r)}${rq ? `&${rq}` : ''}`, randomSeed));
});
mountExportPanel(panelRoot, () => {
  const level = current?.dungeon.levels[0];
  return current && level ? { level, params: current.params, render: current.render, retouches: current.retouches } : null;
});
