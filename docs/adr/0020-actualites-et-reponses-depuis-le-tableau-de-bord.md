# PD-020 · Actualités Pronote et réponses depuis le tableau de bord

**Contexte.** La messagerie ne montrait que les discussions (`discussions()`). Les « Actualités » de Pronote (informations, sondages) passent par `news()`. Le superviseur veut aussi répondre depuis le tableau de bord : accusé de réception, sondages, discussions des professeurs. Un compte parent ne reçoit que les messages professeur vers parents : sa réponse part en son propre nom.

**Retenu.**
- Lecture : bloc « Actualités » dans l'onglet Messages (même réglage), liste sans rien marquer ; l'ouverture explicite marque lue ([PD-010](0010-ecritures-vers-pronote-fait-et-lu.md)).
- Écritures ajoutées, toutes sur clic puis confirmation intégrée (rien ne part au premier clic), hors ligne désactivées, sans file d'attente : accusé de réception d'une information, réponse à un sondage (validée avant envoi par `src/survey.ts`, refusée si déjà répondu), réponse à une discussion.
- Une réponse de discussion va à l'expéditeur seulement (`includeParentsAndStudents` toujours faux), jamais dans une discussion fermée ni sans droit d'envoi Pronote ; le texte est échappé (`replyToHtml`).
- Mode Enfant comme mode Parent : la session est celle du compte connecté, la réponse part au nom de ce compte.
- Comme PD-010 : ces écritures s'essaient d'abord sur le serveur de démonstration Pronote ; le compte réel d'un enfant seulement après, avec l'accord du superviseur.

**Écarté.** Répondre à tous les participants ; modifier un sondage déjà envoyé ; envoyer un accusé à l'ouverture sans clic.

**PRONOTE 2026 (mesuré par capture de Pronote web 2026.2, compte parent, noms de champs et types seulement).**
- La liste ne porte plus les questions, le contenu ni les pièces jointes : `categorie` devient `nature`, `listeCategories` devient `listeNatures`, `listeQuestions` disparaît.
- Le contenu vient d'une requête de détail : `PageActualites` avec `genreRequeteActualite: 1`, `modeAffActu` (nombre, `G` du mode de la liste) et `actualite` « aplatie » (`nature`, `elmauteur`, `public` sans enveloppe `_T`/`V`), avec la signature (onglet, membre). La réponse porte `detailsActualite.listeQuestions`. Un sondage a plusieurs questions : le client les expose toutes.
- Types de question : 0 information à accuser, 5 énoncé de sondage, 2 choix unique. La saisie n'envoie que les questions qui attendent une réponse, avec `E: 2` (modification) sur l'actualité, la question et la réponse ; un simple « lu » n'envoie ni question ni `E`.
- Pawnote-LTS est corrigé au build (`scripts/pawnote-patch.ts`) : `nature`, liste sans questions, `loadDetail()`, saisie.

**Conséquence.** Le client expose `acknowledgeNews`, `answerSurvey` et `replyMessage`. Vérifié sur le serveur réel (2026-11-29, compte parent, avec l'accord du superviseur) : le détail d'une information avec pièces jointes, l'accusé de réception et le « lu » seul sont acceptés avec ces formes. Non vérifié : la réponse à un sondage envoyée par le plugin (le navigateur met `reponse.N` en texte, Pawnote en nombre), la connexion par jeton de bout en bout, le format HTML attendu pour une réponse de discussion.
