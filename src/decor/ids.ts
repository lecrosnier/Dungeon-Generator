/** Identifiants des thèmes (5a, 5b ; dans l'ordre du menu) et des états de décor (5a). */
export type ThemeId = 'castle' | 'crypt' | 'sewer' | 'cave' | 'temple' | 'dwarf' | 'goblin' | 'dragon' | 'wizard' | 'mine' | 'elven';
export const THEME_IDS: readonly ThemeId[] = ['castle', 'crypt', 'sewer', 'cave', 'temple', 'dwarf', 'goblin', 'dragon', 'wizard', 'mine', 'elven'];
export type StateId = 'classic' | 'bare' | 'ruined' | 'webs';
export const STATE_IDS: readonly StateId[] = ['classic', 'bare', 'ruined', 'webs'];
