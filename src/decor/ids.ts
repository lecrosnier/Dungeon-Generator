/** Identifiants des thèmes (5a, 5b ; dans l'ordre du menu) et des états de décor (5a). */
export type ThemeId = 'castle' | 'crypt' | 'sewer' | 'cave' | 'temple' | 'dwarf' | 'goblin' | 'dragon' | 'wizard' | 'mine' | 'elven' | 'flotilla';
export const THEME_IDS: readonly ThemeId[] = ['castle', 'crypt', 'sewer', 'cave', 'temple', 'dwarf', 'goblin', 'dragon', 'wizard', 'mine', 'elven', 'flotilla'];
export type StateId = 'active' | 'ruined' | 'webs' | 'flooded' | 'occupied' | 'blockade';
export const STATE_IDS: readonly StateId[] = ['active', 'ruined', 'webs', 'flooded', 'occupied', 'blockade'];
