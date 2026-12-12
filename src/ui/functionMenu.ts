import type { FunctionMenu } from '../decor/names';

/**
 * Menu de fonction d'une salle (5a §8), ouvert près du cartouche cliqué : titre, « Automatique (…) », puis les
 * fonctions du thème ; l'élément affiché est coché. Flèches haut/bas, Entrée (ou Espace) pour choisir, Échap pour
 * fermer ; un clic hors du menu, le défilement, un redimensionnement ou un nouveau rendu (`closeFunctionMenu`)
 * le ferment sans rien changer. Un seul menu ouvert à la fois.
 */

let closeCurrent: (() => void) | null = null;
/** Cartouche dont le menu vient d'être fermé par un pointerdown dessus : le clic qui suit ne le rouvre pas. */
let justClosed: { anchor: Element; at: number } | null = null;

export function closeFunctionMenu(): void {
  closeCurrent?.();
}

/** Ouvre le menu près de `anchor` ; `onChoose` reçoit l'id choisi, ou `null` pour « Automatique ». */
export function openFunctionMenu(anchor: Element, menu: FunctionMenu, onChoose: (id: string | null) => void): void {
  const swallowed = justClosed;
  justClosed = null;
  if (swallowed && swallowed.anchor === anchor && performance.now() - swallowed.at < 1000) return;
  closeFunctionMenu();

  const root = document.createElement('div');
  root.className = 'fn-menu';
  root.setAttribute('role', 'menu');
  // focalisable : un clic sur le titre ou la marge garde le clavier (Échap, flèches) dans le menu
  root.tabIndex = -1;
  const title = document.createElement('div');
  title.className = 'fn-menu-title';
  title.id = 'fn-menu-title';
  title.setAttribute('role', 'presentation');
  title.textContent = menu.title;
  root.setAttribute('aria-labelledby', title.id);
  root.append(title);

  const entries: { id: string | null; label: string; checked: boolean }[] = [
    { id: null, label: menu.auto, checked: !menu.forced },
    ...menu.items.map((i) => ({ id: i.id, label: i.label, checked: menu.forced && i.id === menu.shown })),
  ];
  const items = entries.map((e, k) => {
    const el = document.createElement('div');
    el.className = k === 0 ? 'fn-menu-item fn-menu-auto' : 'fn-menu-item';
    el.setAttribute('role', 'menuitemradio');
    el.setAttribute('aria-checked', String(e.checked));
    el.tabIndex = -1;
    const mark = document.createElement('span');
    mark.className = 'fn-menu-check';
    mark.setAttribute('aria-hidden', 'true');
    mark.textContent = e.checked ? '✓' : '';
    const text = document.createElement('span');
    text.textContent = e.label;
    el.append(mark, text);
    el.addEventListener('click', () => choose(e.id));
    el.addEventListener('pointermove', () => {
      if (document.activeElement !== el) el.focus({ preventScroll: true });
    });
    root.append(el);
    return el;
  });

  /** Focus sans faire défiler la page (ce qui fermerait le menu) ; seul le menu défile, s'il est trop haut. */
  function focusItem(el: HTMLElement): void {
    el.focus({ preventScroll: true });
    if (el.offsetTop < root.scrollTop) root.scrollTop = el.offsetTop;
    else if (el.offsetTop + el.offsetHeight > root.scrollTop + root.clientHeight) root.scrollTop = el.offsetTop + el.offsetHeight - root.clientHeight;
  }

  function choose(id: string | null): void {
    close();
    onChoose(id);
  }

  function onKey(ev: KeyboardEvent): void {
    const i = items.indexOf(document.activeElement as HTMLDivElement);
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      const next = i < 0 ? 0 : (i + step + items.length) % items.length;
      focusItem(items[next]!);
    } else if (ev.key === 'Home') focusItem(items[0]!);
    else if (ev.key === 'End') focusItem(items[items.length - 1]!);
    else if ((ev.key === 'Enter' || ev.key === ' ') && i >= 0) choose(entries[i]!.id);
    else if (ev.key === 'Escape' || ev.key === 'Tab') close();
    else return;
    ev.preventDefault();
  }
  const onPointerDown = (ev: PointerEvent): void => {
    if (ev.target instanceof Node && root.contains(ev.target)) return;
    // pointerdown sur le cartouche de ce menu : on ferme, et le clic qui suit ne doit pas rouvrir
    if (ev.target instanceof Node && anchor.contains(ev.target)) justClosed = { anchor, at: performance.now() };
    close();
  };
  const onScroll = (ev: Event): void => {
    if (!(ev.target instanceof Node && root.contains(ev.target))) close();
  };

  function close(): void {
    if (closeCurrent !== close) return;
    closeCurrent = null;
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', close);
    root.removeEventListener('keydown', onKey);
    root.remove();
  }
  closeCurrent = close;

  root.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', close);

  // Placé sous le cartouche (au-dessus s'il manque de place), décalé pour rester dans la fenêtre.
  document.body.append(root);
  const a = anchor.getBoundingClientRect();
  const m = root.getBoundingClientRect();
  const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight, pad = 8;
  let left = a.left;
  let top = a.bottom + 4;
  if (top + m.height > vh - pad) top = a.top - 4 - m.height;
  left = Math.max(pad, Math.min(left, vw - pad - m.width));
  top = Math.max(pad, Math.min(top, vh - pad - m.height));
  root.style.left = `${left + window.scrollX}px`;
  root.style.top = `${top + window.scrollY}px`;

  focusItem(items[entries.findIndex((e) => e.checked)]!);
}
