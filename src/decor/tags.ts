import type { PropId } from './types';

/**
 * Étiquette d'un objet (spec lieux et états §6) : `stock` (vidé ou pillé), `furniture` (renversé ou cassé),
 * `light` (allumé ou éteint), `other` (ni retiré, ni vidé, ni renversé).
 */
export type PropTag = 'stock' | 'furniture' | 'light' | 'other';

/** Stocks qui ont une variante débordante (`<objet>-full`) et un reste (`<objet>-remnant`). */
export const STOCK_VARIANTS: readonly PropId[] = ['barrel', 'chest', 'coin-pile', 'coins', 'crate', 'ore', 'urn'];

const BASE_TAG: Record<PropId, PropTag> = {
  // stocks : réserves et trésors
  barrel: 'stock',
  chest: 'stock',
  'coin-pile': 'stock',
  coins: 'stock',
  crate: 'stock',
  ore: 'stock',
  urn: 'stock',
  'cargo-bale': 'stock',
  'moored-boat': 'other',
  'moored-boat-small': 'other',
  'dock-crane': 'other',
  bollard: 'other',
  'sail': 'other',
  'pennant': 'furniture',
  'cloth-roll': 'furniture',
  'printing-press': 'furniture',
  'hand-press': 'furniture',
  'type-case': 'furniture',
  'ration-table': 'furniture',
  'leaflet-table': 'furniture',
  'careened-hull': 'other',
  'small-hull': 'other',
  'ship-ribs': 'other',
  'council-chart': 'other',
  'chart': 'other',
  'ballot-box': 'furniture',
  'false-rack': 'other',
  'slid-rack': 'other',
  'nest-small': 'other',
  'chasm-small': 'other',
  'coffin-niche': 'other',
  'table-small': 'furniture',
  'leaflet-table-small': 'furniture',
  'pennant-small': 'furniture',
  // mobilier
  bed: 'furniture',
  bedroll: 'furniture',
  bookshelf: 'furniture',
  cauldron: 'furniture',
  desk: 'furniture',
  minecart: 'furniture',
  pew: 'furniture',
  'round-table': 'furniture',
  'round-table-small': 'furniture',
  shelf: 'furniture',
  table: 'furniture',
  'table-benches': 'furniture',
  telescope: 'furniture',
  'tool-rack': 'furniture',
  'torture-rack': 'furniture',
  'weapon-rack': 'furniture',
  // éclairage
  brazier: 'light',
  candles: 'light',
  firepit: 'light',
  // autres : monuments, objets fixes, restes, nature
  altar: 'other',
  anvil: 'other',
  bones: 'other',
  boulder: 'other',
  cage: 'other',
  carcass: 'other',
  'cell-bars': 'other',
  'cell-bars-small': 'other',
  chains: 'other',
  chasm: 'other',
  coffin: 'other',
  crystals: 'other',
  eggs: 'other',
  forge: 'other',
  fountain: 'other',
  grate: 'other',
  mushrooms: 'other',
  nest: 'other',
  refuse: 'other',
  rubble: 'other',
  sarcophagus: 'other',
  scorch: 'other',
  skull: 'other',
  statue: 'other',
  'summoning-circle': 'other',
  'summoning-circle-small': 'other',
  throne: 'other',
  totem: 'other',
  tree: 'other',
  valve: 'other',
  well: 'other',
  // ajouts d'état (spec lieux et états §7) : butin (ni pillé ni vidé), débris flottants, feu de camp (allumé),
  // couchage en fourrure
  loot: 'other',
  flotsam: 'other',
  campfire: 'light',
  'fur-bedroll': 'furniture',
  // grandes bibliothèques : lutrin, échelle et globe (renversés à l'abandon), piles de livres
  lectern: 'furniture',
  'library-ladder': 'furniture',
  globe: 'furniture',
  'book-pile': 'other',
};

/** Variantes cassées existantes : elles gardent l'étiquette de leur objet. */
const BROKEN: readonly PropId[] = [
  'barrel', 'crate', 'statue', 'table', 'urn',
  'bed', 'bookshelf', 'desk', 'minecart', 'pew', 'shelf', 'tool-rack', 'weapon-rack',
];

/**
 * Étiquette de chaque objet du catalogue (`PROP_FOOTPRINT`), variantes comprises : une variante (`-full`,
 * `-remnant`, `-broken`) a l'étiquette de son objet.
 */
export const PROP_TAG: Record<PropId, PropTag> = {
  ...BASE_TAG,
  ...Object.fromEntries(BROKEN.map((id) => [`${id}-broken`, BASE_TAG[id]!])),
  ...Object.fromEntries(STOCK_VARIANTS.flatMap((id) => [[`${id}-full`, 'stock'], [`${id}-remnant`, 'stock']])),
};
