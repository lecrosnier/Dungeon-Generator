import { paramsToQuery } from './core/params';
import { t } from './i18n';
import { computeView, type View } from './ui/app';
import { mountPanel } from './ui/panel';
import { randomSeed } from './ui/seed';
import './style.css';

document.title = t('app.title');

const preview = document.getElementById('preview');
const panelRoot = document.getElementById('panel');
const messages = document.getElementById('messages');
if (!preview || !panelRoot || !messages) throw new Error('Conteneurs manquants dans index.html');

function show(view: View): void {
  history.replaceState(null, '', `?${view.query}`);
  preview!.innerHTML = view.svg;
  messages!.replaceChildren(
    ...view.messages.map((m) => {
      const li = document.createElement('li');
      li.textContent = m;
      return li;
    }),
  );
}

const initial = computeView(location.search, randomSeed);
show(initial);
mountPanel(panelRoot, initial.params, (p) => {
  // Une seed vide ne peut pas être générée : on garde le plan précédent.
  if (p.seed === '') return;
  show(computeView(paramsToQuery(p), randomSeed));
});
