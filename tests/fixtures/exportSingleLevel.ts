/**
 * Empreintes (`tests/exportHarness.ts`) des exports à un niveau des donjons `CASES`. Relevées d'abord avec le code
 * du commit 61212b4, d'avant les exports multi-niveaux (ancienne forme d'`ExportContext`, même harnais) ; les
 * entrées `caves` (sans thème) n'ont pas changé depuis. Mises à jour ensuite : `castle/grand-format` en c8c42fe
 * (tuiles du décor extérieur), puis toutes les entrées `castle` et `crypt` en 37bab46 (objets essentiels, allées et
 * éclairage par fonction).
 */
export const SINGLE_LEVEL_EXPORTS: Record<string, string> = {
  'crypt/plan-mj': 'db1f762873565a00a5b1e5973f526ac8',
  'crypt/grand-format': '57e810c4a1a4d9fe7d800458af7a43fd',
  'crypt/salles': '0592adfdfcd059147228803d002767ac',
  'crypt/salles-a3': '30685ba3af025a39a63d7230d69697f8',
  'crypt/png-false': '2e35e7bc4280df7b2ff64982229a8dbb',
  'crypt/png-true': '3227bd82e6576aeff228fb6caaa46042',
  'crypt/svg': '4dbc74e0f439f5fa1fc61f172b8d5b3c',
  'castle/plan-mj': '1d2f2860020f19f111955b345bb891b2',
  'castle/grand-format': 'ea0e440ccaf3439041e4093b7c5781e9',
  'castle/salles': '7fe6084567ec98989f460af30ad6ccfc',
  'castle/salles-a3': '99e28acf9e0dc163de177afbad19af2d',
  'castle/png-false': 'c28fc95ca750fe97aae2b5a679d65d6e',
  'castle/png-true': 'fe4dfa66666c41b6984600c225c3b890',
  'castle/svg': '49ef35f5852f732537d6ef5d12fa0e7d',
  'caves/plan-mj': 'af8716fffaf178f93cc2ab529177479a',
  'caves/grand-format': 'df68d535f053ed01e449536632479c6c',
  'caves/salles': 'a44460e2d6e9fb9a06620d7b57cbeedb',
  'caves/salles-a3': '4429eef900e86ba2b1fd00118740ca1c',
  'caves/png-false': 'fc7375646801f3d36058ac857b218157',
  'caves/png-true': '266bc53afe5b390b05960f1e71f899ab',
  'caves/svg': 'f2c843d60a076743c365f2533f7884c1',
};
