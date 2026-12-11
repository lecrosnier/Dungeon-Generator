# Étape 3b — décisions prises en cours de réalisation

Pendant ton absence, je n'ai pas eu à te solliciter : voici toutes les décisions prises à ta place (par moi ou par les agents, et que j'ai validées). Chacune indique ce qu'elle coûterait si elle ne te convient pas. Les décisions prises **avec toi** (caverne spongieuse gardée, fusions OK, option des limites de zone, salles rondes 7/9, etc.) ne sont pas répétées ici.

## Décisions de conception

1. **Pas d'arche sur les passages.** Ni dans les boyaux ni dans les couloirs taillés : une arche tirée au hasard y devient une porte normale, et la lettre `a` est refusée dans le lien pour un passage. *Si faux :* ajouter l'arche à la rotation des passages de couloir taillé.
2. **Parois droites seulement autour des passages occupés.** Une porte ou une barricade redresse les parois sur une case de part et d'autre ; un emplacement vide garde le contour naturel. Les grottes restent lisses, mais la paroi se redresse localement quand tu ajoutes une porte au clic. *Si faux :* redresser tous les emplacements (grottes plus anguleuses, mais contour immuable).
3. **Limites de zone : réglage « Discrètes / Marquées »** dans la section Rendu, `zb=1` dans le lien pour « Marquées ». C'est une option de rendu : la changer garde tes retouches.
4. **Une grande salle ronde compte dans le nombre de salles rondes imposé.** *Si faux :* un filtre à ajouter.
5. **Les grottes ne proposent jamais de piliers** (elles ont leurs piliers naturels) : aucune zone cliquable de salle sur une grotte, donc pas d'info-bulle trompeuse. Les salles taillées et grandes salles taillées gardent les piliers au clic.
6. **Une galerie débouche librement dans sa grotte** (pas de case de porte côté grotte), uniquement par son extrémité.
7. **Grandes salles :** tentées pendant le dernier tiers de la croissance, rattachées à la salle la plus profonde ; elles ne reçoivent pas de boucle (sinon elles remontent vers l'entrée). En Mixte, une grande salle est taillée (rectangle, octogone, croix ou ronde), avec repli sur une grande grotte. La taille (Grande/Très grande) est grisée quand le nombre est 0.
8. **Fusion des grottes réglée à 18 % de tirage**, ce qui donne les ≈ 22 % de liaisons fusionnées voulus (une fusion réussit plus souvent qu'un boyau). En Mixte, la part fusionnée tombe à ≈ 8 %, car il faut deux grottes voisines.
9. **Boyaux d'au moins 3 cases** (pour retrouver le chapelet du prototype).
10. **Caverne :** le nombre de cercles grandit avec le nombre de zones voulu (≈ 10 cercles pour 15 zones), la spec le permettait et elle est à jour.
11. **Entrée des grottes :** le petit boyau d'entrée fait partie de la salle 1 ; sa porte est un emplacement de passage, vide par défaut (seule la flèche est dessinée) et cliquable. Avec l'entrée au centre, le boyau d'entrée est creusé dans un pilier de roche.
12. **Passage de 2 cases avec une porte secrète ou une herse :** la porte occupe une case, des planches l'autre (lecture littérale de la spec). *Si faux :* élargir le symbole sur toute la largeur.
13. **Portes de passage secrètes générées seulement sur les boucles** (comme les portes secrètes de salle) ; sinon elles deviennent normales, sans avertissement.
14. **Pages « une salle par page » :** un passage de 2 cases coupé par le bord de page est montré en entier (la page gagne une case de boyau), pour que la porte et ses planches ferment bien le passage.
15. **Effacement des retouches :** les réglages ignorés par le mode courant ne comptent pas (taille des grandes salles à 0 grande salle, connexion préférée et nombre de couloirs en modes de grotte, salles rondes en Grottes et Caverne). Changer `pd` (portes de passage) ou les limites de zone garde tes retouches.
16. **« Salles rondes » grisé en Grottes et Caverne** (ignoré par la génération), actif en Mixte.
17. **Lien de partage :** une entrée `dk` égale au type généré est gardée si elle vient du lien (comme en 3a) ; seul un clic qui ramène au type généré la retire.

## Limites connues (dette, acceptée par la relecture finale)

- Environ 0,7 % des boyaux n'ont aucun emplacement de porte (boyaux très courts en biais) : sur ≈ 13 % des plans Grottes de 14 salles, un boyau ne peut pas recevoir de porte.
- La bouche d'un boyau qui longe sa grotte peut avoir son emplacement quelques cases en retrait.
- En Mixte, l'avertissement « portes secrètes impossibles » est plus fréquent (pas de boucle entre deux salles taillées).
- Les boucles peuvent rendre 1 à 3 % des grandes salles un peu moins profondes que la médiane.
- Quelques poches de roche de 2 cases peuvent rester enfermées entre un boyau et ses grottes.
- Le tremblé des murs et des planches dépend de la position, pas de la seed.
