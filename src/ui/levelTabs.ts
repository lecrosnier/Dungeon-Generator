import { levelName, MAX_LEVELS, type DungeonStack } from '../core/stack';
import { t } from '../i18n';

/** Barre des niveaux au-dessus de l'aperçu (spec multi-niveaux §10). */
export interface LevelTabsModel {
  /** Onglets du plus haut au plus bas ; vide avec un seul niveau (seuls les boutons d'ajout restent). */
  tabs: { floor: number; name: string; selected: boolean; removable: boolean }[];
  canAddUp: boolean;
  canAddDown: boolean;
}

/** Croix sur le plus haut et le plus bas, jamais sur le rez-de-chaussée ; ajouts dans la limite de 5 niveaux. */
export function levelTabs(stack: DungeonStack, floor: number): LevelTabsModel {
  const floors = stack.levels.map((l) => l.floor);
  const top = floors[0], bottom = floors[floors.length - 1];
  const canAdd = floors.length < MAX_LEVELS;
  return {
    tabs: floors.length > 1
      ? floors.map((f) => ({ floor: f, name: levelName(f), selected: f === floor, removable: f !== 0 && (f === top || f === bottom) }))
      : [],
    canAddUp: canAdd,
    canAddDown: canAdd,
  };
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}

/** Monte la barre dans `root` ; `update` la redessine d'après le modèle. */
export function mountLevelTabs(
  root: HTMLElement,
  hooks: { onSelect(floor: number): void; onRemove(floor: number): void; onAdd(direction: 'up' | 'down'): void },
): { update(model: LevelTabsModel): void } {
  root.setAttribute('aria-label', t('label.levels'));
  const addUp = el('button', { type: 'button', className: 'level-add', textContent: t('button.addUpper') });
  const addDown = el('button', { type: 'button', className: 'level-add', textContent: t('button.addLower') });
  addUp.addEventListener('click', () => hooks.onAdd('up'));
  addDown.addEventListener('click', () => hooks.onAdd('down'));
  const tabs = el('div', { className: 'level-tabs-list' });
  tabs.setAttribute('role', 'tablist');
  root.replaceChildren(tabs, addUp, addDown);
  return {
    update(model) {
      tabs.replaceChildren(...model.tabs.map((tab) => {
        const wrap = el('span', { className: tab.selected ? 'level-tab selected' : 'level-tab' });
        const pick = el('button', { type: 'button', className: 'level-tab-name', textContent: tab.name });
        pick.setAttribute('role', 'tab');
        pick.setAttribute('aria-selected', String(tab.selected));
        pick.addEventListener('click', () => hooks.onSelect(tab.floor));
        wrap.append(pick);
        if (tab.removable) {
          const label = t('button.removeLevel', { name: tab.name });
          const close = el('button', { type: 'button', className: 'level-tab-close', textContent: '×', title: label });
          close.setAttribute('aria-label', label);
          close.addEventListener('click', () => hooks.onRemove(tab.floor));
          wrap.append(close);
        }
        return wrap;
      }));
      tabs.hidden = model.tabs.length === 0;
      addUp.disabled = !model.canAddUp;
      addDown.disabled = !model.canAddDown;
    },
  };
}
