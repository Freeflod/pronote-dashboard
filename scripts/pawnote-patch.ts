/**
 * Correctif local de Pawnote-LTS 1.6.4 appliqué au build (PD-007).
 *
 * Depuis PRONOTE 2026, un compte parent doit désigner l'élève (« membre ») dans la signature de
 * chaque demande, sinon le serveur répond « accès refusé » puis ferme la session. pronotepy le fait
 * (ParentClient.post : membre = { N: id de l'élève, G: 4 }) ; Pawnote-LTS ne le fait pas.
 *
 * Second correctif (PD-020) : depuis PRONOTE 2026, la liste des catégories d'actualités s'appelle
 * `listeNatures` (mesuré sur le serveur de démonstration) au lieu de `listeCategories` ; sans lui,
 * `news()` plante (« Cannot read properties of undefined (reading 'V') »).
 *
 * Le premier correctif modifie le constructeur de la classe de requête du bundle ESM de Pawnote-LTS. Si le
 * motif n'est pas trouvé exactement une fois (nouvelle version), le build échoue : il faut alors
 * vérifier si la version amont corrige le problème et retirer ce correctif.
 */

const FIND = "ae=class{constructor(e,s,t){this.session=e,this.name=s,this.data=t}";

export const REPLACE =
	"ae=class{constructor(e,s,t){this.session=e,this.name=s,this.data=t;" +
	"const k=ne(e).signature,sg=t&&t[k];" +
	"7===e.information.accountKind&&e.userResource&&sg&&void 0!==sg.onglet&&!sg.membre&&" +
	"(sg.membre={N:e.userResource.id,G:4})}";

/** Fichier de Pawnote-LTS que esbuild charge (bundle ESM). */
export const PAWNOTE_FILTER = /[\\/]@blockshub[\\/]pawnote-lts[\\/]dist[\\/]index\.m?js$/;

export const NEWS_FIND = "const t=e.listeCategories.V.map(ft);";
export const NEWS_REPLACE = "const t=(e.listeCategories||e.listeNatures).V.map(ft),pdMode=e.listeModesAff[0].G;";

/**
 * Troisième correctif (PD-020), mesuré par capture de Pronote web 2026.2 : la liste ne porte plus les
 * questions ni le contenu (`categorie` devient `nature`, `listeQuestions` disparaît). Ils viennent d'une
 * requête de détail (`PageActualites`, `genreRequeteActualite: 1`) que Pronote web envoie avec la
 * signature (onglet + membre) et l'actualité « aplatie » (`toJSONAll()` : `nature`, `elmauteur`, `public`
 * sans enveloppe `_T`/`V`). Chaque actualité de la liste reçoit `loadDetail()`, qui remplit `question`
 * (information) ou `questions` (sondage) ; rien n'est marqué lu, rien n'est écrit.
 */
export const NEWS_CATEGORY_FIND = "category:s.find(s=>s.id===e.categorie.V.N)";
export const NEWS_CATEGORY_REPLACE = "category:s.find(s=>s.id===(e.categorie||e.nature).V.N)";
export const NEWS_INFO_FIND = "question:mt(e.listeQuestions.V[0],s),get attachments()";
export const NEWS_INFO_REPLACE =
	'question:e.listeQuestions?mt(e.listeQuestions.V[0],s):{attachments:[],answered:!1,answerDate:void 0,shouldAnswer:!1,content:""},get attachments()';
export const NEWS_SURVEY_FIND = "questions:e.listeQuestions.V.map(e=>mt(e,s)),isAnonymous";
export const NEWS_SURVEY_REPLACE = "questions:e.listeQuestions?e.listeQuestions.V.map(e=>mt(e,s)):[],isAnonymous";
export const NEWS_ITEM_FIND = "return n(e,s,t)})}})((await t.send())";
export const NEWS_ITEM_REPLACE = "return pdNewsDetail(n(e,s,t),e,s,pdMode)})}})((await t.send())";
export const NEWS_DETAIL_FIND = "},bt=e=>{const[s,t]=e.NbrHeures";
export const NEWS_DETAIL_REPLACE =
	"},pdNewsDetail=(item,raw,session,mode)=>Object.assign(item,{loadDetail:async()=>{" +
	"const k=ne(session),u=x=>x&&x.V?x.V:x,l=u(raw.elmauteur)||{},nat=u(raw.nature||raw.categorie)," +
	"a={N:raw.N,L:raw.L,Actif:!0,reponseAnonyme:raw.reponseAnonyme,estInformation:raw.estInformation," +
	"estSondage:raw.estSondage,nature:nat&&{N:nat.N,L:nat.L},lue:raw.lue,dateDebut:raw.dateDebut,dateFin:raw.dateFin," +
	"estProlonge:raw.estProlonge,dateCreation:raw.dateCreation,auteur:raw.auteur,estAuteur:raw.estAuteur," +
	"elmauteur:{N:l.N,G:l.G,L:l.L},public:u(raw.public),genrePublic:raw.genrePublic,estPublic:raw.estPublic," +
	"estPartage:raw.estPartage,informationListeContenu:raw.informationListeContenu,listeCategories:[]," +
	"DateDebut:raw.dateDebut,estSelectionne:!0}," +
	'd=(await new ae(session,"PageActualites",{[k.signature]:{onglet:Q.News},' +
	"[k.data]:{genreRequeteActualite:1,modeAffActu:mode,actualite:a}}).send()).data[k.data].detailsActualite;" +
	'if(!d||!d.listeQuestions)throw new Error("Détail d\'actualité illisible");' +
	'const qs=d.listeQuestions.V.map(q=>mt(q,session));item.allQuestions=qs,"information"===item.is?item.question=qs[0]:item.questions=qs}})' +
	",bt=e=>{const[s,t]=e.NbrHeures";

/**
 * Quatrième correctif (PD-020) : la saisie envoie aussi `genreSaisie: 0` (saisie d'actualité, valeur lue dans Pronote web ; sans lui le serveur répond sans erreur mais n'enregistre ni « lu » ni accusé : mesuré sur le compte réel). La saisie (accusé de réception, sondage) de Pronote web envoie l'état
 * « modification » (`E: 2`) sur l'actualité, chaque question et sa réponse, et `estPublic` ; Pawnote-LTS
 * les omet. Mesuré sur la capture d'un accusé de réception réel (noms et types seulement).
 *
 * `reponse.N` : nombre pour l'accusé d'une information (type 0, mesuré : `parseInt`), valeur reçue du
 * serveur, donc texte, pour un sondage (mesuré sur la réponse réelle à un sondage). Règle lue dans Pronote web 2026.2 (démonstration publique) : pour une saisie
 * d'actualité, `_serialiserListeQuestions` fait `reponse.toJSON()` puis `copieToJSON()` : le numéro de la
 * réponse n'est jamais converti, c'est la valeur reçue ; la réponse elle-même part dans `valeurReponse`.
 */
export const NEWS_SAVE_ITEM_FIND = "listeActualites:[{N:s.id,L:s.title??\"\",genrePublic:s.public.G,public:s.public,validationDirecte:!0,listeQuestions:i.map(e=>({N:e.id,L:e.fullTitle,genreReponse:e.kind,reponse:{N:parseInt(e.answerID),Actif:!0,";
export const NEWS_SAVE_ITEM_REPLACE = "genreSaisie:0,listeActualites:[{N:s.id,L:s.title??\"\",...i.length?{E:2}:{},genrePublic:s.public.G,public:s.public,estPublic:!0,validationDirecte:!0,listeQuestions:i.map(e=>({N:e.id,L:e.fullTitle,E:2,genreReponse:e.kind,reponse:{N:e.kind===q.InformationText?parseInt(e.answerID):e.answerID,E:2,Actif:!0,";

/**
 * Cinquième correctif (PD-020), mesuré sur la réponse réelle à un sondage : Pronote web n'envoie que les
 * questions qui attendent une réponse (`estReponseAttendue`), jamais l'énoncé (type 5) ; Pawnote-LTS envoie
 * toutes les questions du sondage.
 */
export const NEWS_SAVE_QUESTIONS_FIND = '"information"===s.is?[s.question]:s.questions,a=new ae(';
export const NEWS_SAVE_QUESTIONS_REPLACE = '"information"===s.is?[s.question]:s.questions.filter(e=>e.shouldAnswer),a=new ae(';

export function patchPawnote(source: string): string {
	let out = source;
	for (const [find, replace] of [
		[FIND, REPLACE],
		[NEWS_FIND, NEWS_REPLACE],
		[NEWS_CATEGORY_FIND, NEWS_CATEGORY_REPLACE],
		[NEWS_INFO_FIND, NEWS_INFO_REPLACE],
		[NEWS_SURVEY_FIND, NEWS_SURVEY_REPLACE],
		[NEWS_ITEM_FIND, NEWS_ITEM_REPLACE],
		[NEWS_DETAIL_FIND, NEWS_DETAIL_REPLACE],
		[NEWS_SAVE_ITEM_FIND, NEWS_SAVE_ITEM_REPLACE],
		[NEWS_SAVE_QUESTIONS_FIND, NEWS_SAVE_QUESTIONS_REPLACE],
	] as const) {
		const parts = out.split(find);
		if (parts.length !== 2) {
			throw new Error(
				"Correctif Pawnote-LTS : motif attendu introuvable ou multiple (version changée ?). Voir PD-007 et PD-020.",
			);
		}
		out = parts.join(replace);
	}
	return out;
}
