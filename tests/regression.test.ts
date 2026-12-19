import { expect, test } from 'vitest';
import { normalizeParams } from '../src/core/params';
import { hashString } from '../src/core/rng';
import { roomPages } from '../src/export/pages';
import { generate } from '../src/gen/generate';
import { STYLE_IDS, normalizeRender } from '../src/render/options';
import { renderLevel } from '../src/render/svg';

// Empreintes figées avant le refactor des formes : un refactor ne doit faire bouger aucun plan ni aucun SVG.
// Seuls les niveaux sont hachés, pour que l'ajout de paramètres de génération ne change pas ces valeurs.
// 3b : les emplacements de passage vides (Door `kind: 'none'`, `passage`, ajoutés après toutes les portes)
// sont retirés avant hachage : ces empreintes prouvent que le tracé 3a (salles, couloirs, portes de salle,
// connexions) est inchangé octet pour octet. Le niveau complet, emplacements compris, est figé par
// `hashDungeon` dans tests/generate.test.ts (empreintes mises à jour en 3b pour ces seuls emplacements).

const fp = (s: string): string => hashString(s).map((n) => n.toString(16).padStart(8, '0')).join('');

const SEEDS = ['a', 'b', 'c', 'grand', 'centre'] as const;

function levelsPrints(seed: string): string[] {
  const out: string[] = [];
  for (const roomCount of [12, 40]) {
    for (const entrance of ['edge-s', 'center'] as const) {
      for (const connectionPreference of ['corridor', 'direct'] as const) {
        const d = generate(normalizeParams({ seed, roomCount, entrance, connectionPreference }));
        const levels = d.levels.map((lv) => ({ ...lv, doors: lv.doors.filter((dr) => !(dr.passage && dr.kind === 'none' && !dr.outside)) }));
        out.push(`${roomCount}/${entrance}/${connectionPreference} ${fp(JSON.stringify(levels))}`);
      }
    }
  }
  return out;
}

test('empreintes de génération : seed a', () => {
  expect(levelsPrints(SEEDS[0])).toMatchInlineSnapshot(`
    [
      "12/edge-s/corridor e1eca73ff85294d6a9029df04547d85e",
      "12/edge-s/direct c0224fe71c1caaaaa4b177322748d746",
      "12/center/corridor 09d5dad11b00ad50a2ae948dd9e8a7af",
      "12/center/direct 92c68f52efdc9636dd24d994cc6a7291",
      "40/edge-s/corridor 9c0c4191b1dcc50d4a2e7db52265e935",
      "40/edge-s/direct 4e2b60f10272e0a4d238827274cc819e",
      "40/center/corridor 4ca273c61553e316ffb68557f22684f1",
      "40/center/direct 3d2dfc827149fb0903357a3de7ad4eb3",
    ]
  `);
});
test('empreintes de génération : seed b', () => {
  expect(levelsPrints(SEEDS[1])).toMatchInlineSnapshot(`
    [
      "12/edge-s/corridor 02dd60ae973620ccd5a15e1fe66aceef",
      "12/edge-s/direct 271b3efe1a54e4deb4ca86a566fcbe7e",
      "12/center/corridor b85feea84e21b39267fbbe8130dfff9f",
      "12/center/direct f0a8007852626eea3f03f61d34bc5d6d",
      "40/edge-s/corridor f7db9ab7ba7786efba916f74cf04b4f5",
      "40/edge-s/direct c378a4d800f939747c3cecb96ba1aaef",
      "40/center/corridor 6c389eb3ce10d3294fea87f7bef751ea",
      "40/center/direct 4ce08d650acb6a86faa4548e4b3e9c34",
    ]
  `);
});
test('empreintes de génération : seed c', () => {
  expect(levelsPrints(SEEDS[2])).toMatchInlineSnapshot(`
    [
      "12/edge-s/corridor 94e89d92a6f82bab84c96c539641b5d1",
      "12/edge-s/direct 1ba139c6f03d05ee5a4a8717c6345dd1",
      "12/center/corridor cadff9bf06d76289daa510e8c79705bf",
      "12/center/direct 7b081a401773e157fbd6c48628c90b42",
      "40/edge-s/corridor 7d22dcd0db7cc5ec4e9e1cdf6fa91b42",
      "40/edge-s/direct b67f8f0808a3e94187c904e376ddbf28",
      "40/center/corridor a32160faeb0833c9f8d89295d6eb13d5",
      "40/center/direct 60b4dc2201ec01c0d7c0b1f0dd68eed0",
    ]
  `);
});
test('empreintes de génération : seed grand', () => {
  expect(levelsPrints(SEEDS[3])).toMatchInlineSnapshot(`
    [
      "12/edge-s/corridor 45cfda91a5a5863774a4ba957c085c7b",
      "12/edge-s/direct a95c46efd1e936c1f4d47f77b954e18e",
      "12/center/corridor 1127a46979a5235d1d87483934d30a7b",
      "12/center/direct 2e682f0a45887887cac1937bbb775878",
      "40/edge-s/corridor f75e91d95d21a2fe214cbc94382e6e65",
      "40/edge-s/direct d8c0d43932c7999e0aa0be31c7fe1157",
      "40/center/corridor 96f2e17a35f46c35f0c67362dcea5785",
      "40/center/direct 63a87cf6736775e7c7fa6760c07fc5f8",
    ]
  `);
});
test('empreintes de génération : seed centre', () => {
  expect(levelsPrints(SEEDS[4])).toMatchInlineSnapshot(`
    [
      "12/edge-s/corridor 32bc8966bc2aa8284f4e7798cdc7edb1",
      "12/edge-s/direct 96f047159e28892cf54bfabd514ba281",
      "12/center/corridor cb757052b3c9d0aa7bf555087723b94a",
      "12/center/direct 4d2c39d404b2da94f2b0ca4f1034ff39",
      "40/edge-s/corridor f1a14310e5db7bee253929ab2d7c4cc5",
      "40/edge-s/direct 6da0cc6d6dc330b6cb85b9544803d80e",
      "40/center/corridor c81abba04beb4fc4c337fd5b27623870",
      "40/center/direct 101e79d268a36b0d5c0206ccb9ba5b69",
    ]
  `);
});

test('empreintes de rendu : les 4 styles', () => {
  const level = generate(normalizeParams({ seed: 'rendu', roomCount: 20 })).levels[0]!;
  const prints = STYLE_IDS.flatMap((style) =>
    [false, true].map((rockTone) => `${style}${rockTone ? '+roche' : ''} ${fp(renderLevel(level, 'rendu', normalizeRender({ style, rockTone })))}`),
  );
  expect(prints).toMatchInlineSnapshot(`
    [
      "ink-woven efffd9523528835ab29641c55e4ae356",
      "ink-woven+roche ec587ef80f28029b4a14deca4c8f918f",
      "ink-chaotic 84ddd1763e8a68460cc8ec46b9d49640",
      "ink-chaotic+roche e096fb44146e505f32d420122e91d8ff",
      "plain 4207569de76af3f7f806d72eb19f8fb7",
      "plain+roche 7ebb95876adc12c5558832c3c3edded4",
      "blueprint 011c4b66b173a60266bf4613783ed1b1",
      "blueprint+roche 011c4b66b173a60266bf4613783ed1b1",
    ]
  `);
});

test('empreintes des pages de salle (masquées ou non) et du rendu masqué', () => {
  const level = generate(normalizeParams({ seed: 'rendu', roomCount: 20 })).levels[0]!;
  const pages = (mask: boolean) =>
    roomPages(level, 'a4', 10, mask).map((p) => ({ ...p, floorFilter: p.floorFilter ? [...p.floorFilter].sort() : null }));
  const masked = roomPages(level, 'a4', 10, true)[3]!;
  const svg = renderLevel(level, 'rendu', normalizeRender({ style: 'plain' }), {
    view: masked.view,
    floorFilter: masked.floorFilter!,
  });
  expect([fp(JSON.stringify(pages(false))), fp(JSON.stringify(pages(true))), fp(svg)]).toMatchInlineSnapshot(`
    [
      "51f4041be80872d4c765289da12cbea9",
      "5d3bf4a0fb5d123152c885e4740e76d2",
      "fb98f80a56b64b202babc0f63c418267",
    ]
  `);
});

// 5a : avec Thème = Aucun et État = Classique, le rendu ne change pas (empreintes figées avant le décor).
test('5a : none+active inchangé', () => {
  const prints = ['a', 'b', 'c', 'grand', 'centre'].flatMap((seed) => {
    const level = generate(normalizeParams({ seed, roomCount: 16, roomShapes: 'mixed' })).levels[0]!;
    return STYLE_IDS.map((style) => `${seed}/${style} ${fp(renderLevel(level, seed, normalizeRender({ style, theme: 'none', state: 'active' }), { retouches: { pillars: level.rooms.map((r) => r.id), doors: new Map(), functions: new Map() } }))}`);
  });
  expect(prints).toMatchInlineSnapshot(`
    [
      "a/ink-woven 8c348c5cea31547efdd009e33eabb34c",
      "a/ink-chaotic 5e240261cc283fe3bc408e57367aaa3a",
      "a/plain 101d707536b187aa435f1b1e222a8801",
      "a/blueprint f3c949afe53b4b9f801afe2b7800a6e9",
      "b/ink-woven 1a1f34d285ff28a9b9a02c1b4dc1c1ef",
      "b/ink-chaotic 953fd00cfc84dff2ec34fbbffd49a0d5",
      "b/plain 153f5cf1d0e547e7563829a6d347ece2",
      "b/blueprint 4c481e34d2656480de589aa9d59b12ff",
      "c/ink-woven 3d911d2e09bb4b1e8a6358c5cfeee99f",
      "c/ink-chaotic 39027ecdef623edf1ed6a3605bb1ccb7",
      "c/plain 908248f43d46887665ad6c1359e6537f",
      "c/blueprint f42020d18e4817871ee1c4508fd842e2",
      "grand/ink-woven 0dcf1e9924d25aebf2d8b92244c93722",
      "grand/ink-chaotic 10c0a6417dbed71af09ce2c578a78ba2",
      "grand/plain 85c62081ec7dcf4193757c8683867d3e",
      "grand/blueprint cb371d764c17c041cfec49ebc0f2ae28",
      "centre/ink-woven 1d333e16de2b9d32a3a020257e21ca0e",
      "centre/ink-chaotic 751fa81f158dc5692ef7a39c90d8885a",
      "centre/plain b9ef9af25d475a300bdcfcec4a26dd08",
      "centre/blueprint 931d101fb9adf24f2d9406820913bd63",
    ]
  `);
});

// 5b : les 4 thèmes de 5a gardent exactement leur rendu (empreintes figées sur 650e3f0, avant les 7 thèmes).
// Mises à jour avec le repli des petites salles (spec 5a §6.1, 5b §5 bis) : seules les petites salles qui
// étaient vides ont changé, chacune reçoit un objet (salles 11 et 12 de « a » ; 8, sauf en égouts, et 12 de
// « theme » ; 15 objets ajoutés en tout). Vérifié : les objets des autres salles sont identiques, et le SVG
// ne gagne que les éléments de ces objets, sans autre ligne modifiée.
// Mises à jour avec le décor autour des objets centraux uniques (demande de l'utilisateur, spec 5a §11) : seules
// les salles des fonctions dont la recette a changé bougent, chapelle d'entrée (salle 2 de « a », 1 de « theme »)
// en crypte et chapelle des ancêtres (salle 7 de « a ») en nains. Vérifié par un relevé des objets : toutes les
// autres salles gardent exactement leurs objets ; égouts et dragon sont inchangés.
// Mises à jour avec la règle `wall-row` (style symétrique §6 bis : literie et cercueils en rangées le long des
// murs longs) : seuls les caveaux (crypte) et les casernes (nains) bougent. Vérifié par un relevé des objets (ces
// 8 rendus, les gels de symmetric-render.test.ts et 30 plans × 11 thèmes) : seules les salles des fonctions passées
// en `wall-row` changent ; égouts et dragon (dortoir des kobolds resté en `wall`) sont inchangés.
// Mises à jour avec les états (lieux et états, tâche 2) : En activité remplit les stocks (×1,5, variantes `-full`)
// et allume l'éclairage ; seuls les rendus à thème bougent.
// Mises à jour avec les ajouts d'état (lieux et états, tâche 3) : torches murales en activité (marques, hors du
// placeur) ; relevé des objets sur 30 plans × 11 thèmes : en activité, les objets sont inchangés.
// Mises à jour avec les braseros allumés de l'état En activité (tâche 4), dans les salles qui ont la place.
// Les empreintes naines et du dortoir kobold intègrent les accès réservés au mobilier.
test('rendus de référence de la crypte, de la forteresse naine, des égouts et du dragon', () => {
  const prints = ['a', 'theme'].flatMap((seed) => {
    const level = generate(normalizeParams({ seed, roomCount: 12, roomShapes: 'varied' })).levels[0]!;
    return (['crypt', 'dwarf', 'sewer', 'dragon'] as const).flatMap((theme) =>
      (['ink-woven', 'plain'] as const).map((style) => `${seed}/${theme}/${style} ${fp(renderLevel(level, seed, normalizeRender({ style, theme, state: 'active' })))}`));
  });
  expect(prints).toMatchInlineSnapshot(`
    [
      "a/crypt/ink-woven b33e64c766154c3659ccea998ec47606",
      "a/crypt/plain d6b72fd151c0ce6537ed31b25c55e5cb",
      "a/dwarf/ink-woven da9450a69ac7258a04b8b828a55658af",
      "a/dwarf/plain 2ba1e5367b1d82a1b7a301c7c3f4f063",
      "a/sewer/ink-woven 6e6e6adb7b76854fffe34d6343b7b86e",
      "a/sewer/plain 5ef52a6c5dbab18c1befdfe374ab08c3",
      "a/dragon/ink-woven 6f5593241eda4d21d75b377573ec7c1a",
      "a/dragon/plain 8094d08374534c94eefafc5a584b442b",
      "theme/crypt/ink-woven 0234cc5456581a13ba925d47be6fa93d",
      "theme/crypt/plain 1472ccee08196714fe933f67d82ab468",
      "theme/dwarf/ink-woven 949668059f52b40bd6f420eb55de7ec9",
      "theme/dwarf/plain d3edd982f3e871f470144a3e4b47aa97",
      "theme/sewer/ink-woven 6b4f230d1d1916832645959f12624d6f",
      "theme/sewer/plain dd7d4cf732995c4a0c6c6727d7de6728",
      "theme/dragon/ink-woven 17def960bd795c820daddf5a74b85047",
      "theme/dragon/plain ecda3ba3e49b30605ced3ca24861b923",
    ]
  `);
});
