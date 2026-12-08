import type { ExportContext } from '../export/pdf';
import { PAPERS, exportFileName, type PaperId } from '../export/pages';
import { t, type MessageKey } from '../i18n';
import { EXPORT_KINDS, normalizeExport, visibleExportFields, type ExportSettings } from './exportSettings';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] {
  return Object.assign(document.createElement(tag), props);
}

function field(label: string, ...controls: HTMLElement[]): HTMLElement {
  const wrap = el('label', { className: 'field' });
  wrap.append(el('span', { className: 'field-label', textContent: label }), ...controls);
  return wrap;
}

function select(keys: readonly string[], prefix: string): HTMLSelectElement {
  const s = el('select');
  for (const k of keys) s.append(el('option', { value: k, textContent: t(`${prefix}${k}` as MessageKey) }));
  return s;
}

// png.ts est chargé à la demande : on reconnaît son erreur par son nom plutôt que par `instanceof`.
/** Monte la section « Export » ; `getContext` donne le niveau courant (le plan déjà généré, jamais régénéré ici). */
export function mountExportPanel(root: HTMLElement, getContext: () => ExportContext | null): void {
  const kind = select(EXPORT_KINDS, 'option.export.');
  const paper = select(Object.keys(PAPERS), 'option.paper.');
  const cellMm = el('input', { type: 'number', min: '10', max: '40', step: '0.1' });
  const maskRooms = el('input', { type: 'checkbox' });
  const pxPerCell = el('input', { type: 'number', min: '20', max: '300', step: '1' });
  const pngGrid = el('input', { type: 'checkbox' });
  const button = el('button', { type: 'button', textContent: t('button.download') });
  const status = el('p', { className: 'export-status' });
  status.setAttribute('aria-live', 'polite');

  const maskLabel = el('label', { className: 'inline field' });
  maskLabel.append(maskRooms, el('span', { textContent: t('label.maskRooms') }));
  const gridLabel = el('label', { className: 'inline field' });
  gridLabel.append(pngGrid, el('span', { textContent: t('label.pngGrid') }));
  const wraps: Record<Exclude<keyof ExportSettings, 'kind'>, HTMLElement> = {
    paper: field(t('label.paper'), paper),
    cellMm: field(t('label.cellMm'), cellMm),
    maskRooms: maskLabel,
    pxPerCell: field(t('label.pxPerCell'), pxPerCell),
    pngGrid: gridLabel,
  };

  const read = (): ExportSettings =>
    normalizeExport({
      kind: kind.value as ExportSettings['kind'],
      paper: paper.value as PaperId,
      cellMm: Number(cellMm.value),
      maskRooms: maskRooms.checked,
      pxPerCell: Number(pxPerCell.value),
      pngGrid: pngGrid.checked,
    });
  const sync = (s: ExportSettings): void => {
    kind.value = s.kind;
    paper.value = s.paper;
    cellMm.value = String(s.cellMm);
    maskRooms.checked = s.maskRooms;
    pxPerCell.value = String(s.pxPerCell);
    pngGrid.checked = s.pngGrid;
    const visible = visibleExportFields(s.kind);
    for (const [k, w] of Object.entries(wraps)) w.hidden = !visible.includes(k as keyof ExportSettings);
  };
  sync(normalizeExport({}));
  for (const c of [kind, paper, cellMm, maskRooms, pxPerCell, pngGrid]) c.addEventListener('change', () => sync(read()));

  button.addEventListener('click', async () => {
    const ctx = getContext();
    const s = read();
    sync(s);
    if (!ctx) return;
    button.disabled = true;
    status.textContent = '';
    try {
      const { downloadBlob } = await import('../export/download');
      const seed = ctx.params.seed;
      if (s.kind === 'vtt') {
        const { exportPng } = await import('../export/png');
        downloadBlob(await exportPng(ctx, { pxPerCell: s.pxPerCell, grid: s.pngGrid }), exportFileName(seed, 'vtt', 'png'));
      } else if (s.kind === 'plan') {
        const { exportSvg } = await import('../export/svgFile');
        downloadBlob(exportSvg(ctx), exportFileName(seed, 'plan', 'svg'));
      } else {
        const { exportPdf } = await import('../export/pdf');
        const blob = await exportPdf(s.kind, ctx, { paper: s.paper, cellMm: s.cellMm, maskRooms: s.maskRooms }, (done, total) => {
          status.textContent = t('status.pdf', { done, total });
        });
        downloadBlob(blob, exportFileName(seed, s.kind, 'pdf'));
        status.textContent = '';
      }
    } catch (e) {
      status.textContent =
        e instanceof Error && e.name === 'CanvasTooLargeError'
          ? t('error.canvasTooLarge')
          : t('error.export', { message: e instanceof Error ? e.message : String(e) });
    } finally {
      button.disabled = false;
    }
  });

  root.append(
    el('h2', { textContent: t('section.export') }),
    field(t('label.exportKind'), kind),
    ...Object.values(wraps),
    button,
    status,
  );
}
