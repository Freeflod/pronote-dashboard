// Correctif local de Pawnote-LTS (PD-007) : un compte parent doit désigner l'élève (« membre ») dans chaque demande.
/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInThisContext } from "node:vm";
import { NEWS_FIND, NEWS_REPLACE, REPLACE, patchPawnote } from "../scripts/pawnote-patch.ts";

const DIST = new URL("../node_modules/@blockshub/pawnote-lts/dist/index.mjs", import.meta.url);

interface FakeSession {
	information: { accountKind: number };
	userResource?: { id: string };
}
type RequestData = Record<string, unknown> | undefined;
type RequestClass = new (session: FakeSession, name: string, data: RequestData) => { data: RequestData };
type ApiProperties = (session: FakeSession) => { signature: string };

/**
 * Exécute le constructeur de requête tel que le correctif l'écrit dans Pawnote-LTS. `ne` (propriétés
 * d'API selon la version du serveur) est simulé : la signature s'appelle « Signature ».
 */
function isFactory(v: unknown): v is (ne: ApiProperties) => RequestClass {
	return typeof v === "function";
}

function patchedRequestClass(): RequestClass {
	// Même contexte que le test : un autre contexte produirait des objets de prototype différent (deepEqual échouerait).
	const factory: unknown = runInThisContext(`(function (ne) { let ae; ${REPLACE}}; return ae; })`);
	if (!isFactory(factory)) throw new Error("Le correctif Pawnote-LTS ne produit pas un constructeur de requête.");
	return factory(() => ({ signature: "Signature" }));
}

const Request = patchedRequestClass();
const parent = (id?: string): FakeSession => ({ information: { accountKind: 7 }, userResource: id ? { id } : undefined });
const signature = (data: RequestData): unknown => (data ? data.Signature : undefined);

void test("compte parent : l'élève est désigné dans la signature", () => {
	const r = new Request(parent("ELEVE-FICTIF"), "PageCahierDeTexte", { Signature: { onglet: 88 }, data: {} });
	assert.deepEqual(signature(r.data), { onglet: 88, membre: { N: "ELEVE-FICTIF", G: 4 } });
});

void test("compte élève : signature inchangée", () => {
	const session: FakeSession = { information: { accountKind: 6 }, userResource: { id: "ELEVE-FICTIF" } };
	const r = new Request(session, "PageCahierDeTexte", { Signature: { onglet: 88 } });
	assert.deepEqual(signature(r.data), { onglet: 88 });
});

void test("compte parent sans élève choisi (pendant la connexion) : signature inchangée", () => {
	const r = new Request(parent(), "PageCahierDeTexte", { Signature: { onglet: 88 } });
	assert.deepEqual(signature(r.data), { onglet: 88 });
});

void test("membre déjà présent : jamais écrasé", () => {
	const r = new Request(parent("ELEVE-FICTIF"), "X", { Signature: { onglet: 88, membre: { N: "AUTRE", G: 4 } } });
	assert.deepEqual(signature(r.data), { onglet: 88, membre: { N: "AUTRE", G: 4 } });
});

void test("demande sans onglet ou sans données : rien n'est ajouté, aucune erreur", () => {
	assert.deepEqual(signature(new Request(parent("E"), "Identification", { Signature: {} }).data), {});
	assert.deepEqual(new Request(parent("E"), "Identification", { data: {} }).data, { data: {} });
	assert.equal(new Request(parent("E"), "FonctionParametres", undefined).data, undefined);
});

void test("le correctif s'applique une fois à la version installée de Pawnote-LTS", () => {
	const source = readFileSync(DIST, "utf8");
	const patched = patchPawnote(source);
	assert.equal(patched.split(REPLACE).length, 2);
});

void test("actualités : `listeNatures` (PRONOTE 2026) ou `listeCategories` donnent les catégories", () => {
	const categories = (e: Record<string, unknown>): string[] => {
		const run: unknown = runInThisContext(`(function (e) { ${NEWS_REPLACE.replace("map(ft)", "map((x) => x)")} return t; })`);
		if (typeof run !== "function") throw new Error("Correctif d'actualités invalide.");
		return (run as (e: Record<string, unknown>) => string[])({ listeModesAff: [{ G: 0 }], ...e });
	};
	assert.deepEqual(categories({ listeNatures: { V: ["a"] } }), ["a"]);
	assert.deepEqual(categories({ listeCategories: { V: ["b"] }, listeNatures: { V: ["a"] } }), ["b"]);
	assert.notEqual(NEWS_FIND, NEWS_REPLACE);
});

void test("le correctif refuse une source où le motif attendu manque (version de Pawnote-LTS changée)", () => {
	assert.throws(() => patchPawnote("ae=class{constructor(a,b,c){}}"), /motif attendu introuvable/);
});

void test("le correctif refuse une source où le motif apparaît plusieurs fois", () => {
	const source = readFileSync(DIST, "utf8");
	assert.throws(() => patchPawnote(source + source), /motif attendu introuvable/);
});

// --- Actualités PRONOTE 2026 : liste sans questions, détail par requête séparée (PD-020). Données fictives. ---
import { NEWS_SAVE_QUESTIONS_REPLACE, NEWS_SAVE_ITEM_REPLACE, NEWS_DETAIL_REPLACE, NEWS_INFO_REPLACE, NEWS_ITEM_REPLACE, NEWS_SURVEY_REPLACE } from "../scripts/pawnote-patch.ts";

interface SentRequest {
	name: string;
	data: Record<string, Record<string, unknown>>;
}
interface NewsItem {
	is: string;
	question?: unknown;
	questions?: unknown;
	allQuestions?: unknown;
	loadDetail: () => Promise<void>;
}
type NewsFactory = (
	ne: () => { signature: string; data: string },
	ae: new (session: unknown, name: string, data: SentRequest["data"]) => { send: () => Promise<unknown> },
	mt: (q: unknown, session: unknown) => unknown,
	Q: { News: number },
) => (item: { is: string }, raw: Record<string, unknown>, session: unknown, mode: number) => NewsItem;

function newsDetail(reply: unknown, sent: SentRequest[]): (item: { is: string }, raw: Record<string, unknown>) => NewsItem {
	// Fragment `pdNewsDetail=...` extrait du correctif, évalué avec des doubles de `ne`, `ae`, `mt`, `Q`.
	const body = NEWS_DETAIL_REPLACE.slice(2, NEWS_DETAIL_REPLACE.indexOf(",bt=e=>"));
	const factory: unknown = runInThisContext(`(function (ne, ae, mt, Q) { const ${body}; return pdNewsDetail; })`);
	if (typeof factory !== "function") throw new Error("Correctif de détail d'actualité invalide.");
	class FakeRequest {
		name: string;
		data: SentRequest["data"];
		constructor(_session: unknown, name: string, data: SentRequest["data"]) {
			this.name = name;
			this.data = data;
		}
		send(): Promise<unknown> {
			sent.push({ name: this.name, data: this.data });
			return Promise.resolve({ data: { data: { detailsActualite: reply } } });
		}
	}
	const build = (factory as NewsFactory)(
		() => ({ signature: "Signature", data: "data" }),
		FakeRequest,
		(q) => ({ decoded: q }),
		{ News: 8 },
	);
	return (item, raw) => build(item, raw, "SESSION", 0);
}

const rawListItem = {
	N: "A1",
	L: "Titre fictif",
	reponseAnonyme: false,
	estInformation: true,
	estSondage: false,
	nature: { _T: 24, V: { L: "Cat fictive", N: "C1" } },
	lue: true,
	dateDebut: { _T: 7, V: "01/01/2026" },
	dateFin: { _T: 7, V: "02/01/2026" },
	estProlonge: false,
	dateCreation: { _T: 7, V: "01/01/2026" },
	auteur: "Auteur fictif",
	estAuteur: false,
	prenom: "Prénom fictif",
	elmauteur: { _T: 24, V: { L: "Auteur fictif", N: "P1", G: 3, avecDiscussion: true } },
	public: { _T: 24, V: { L: "Élève fictif", N: "E1", G: 4 } },
	genrePublic: 4,
	estPublic: true,
	estPartage: false,
	informationListeContenu: { avecPJ: true, aToutRepondu: false, avecCommandeVisuResultat: false },
};

void test("actualités : la demande de détail reprend la forme de Pronote web (signature, élément aplati)", async () => {
	const sent: SentRequest[] = [];
	const item = newsDetail({ listeQuestions: { _T: 24, V: [{ id: "Q1" }] } }, sent)({ is: "information" }, rawListItem);
	await item.loadDetail();
	assert.equal(sent.length, 1);
	assert.equal(sent[0]?.name, "PageActualites");
	assert.deepEqual(sent[0]?.data.Signature, { onglet: 8 });
	const data = sent[0]?.data.data;
	assert.deepEqual(Object.keys(data ?? {}), ["genreRequeteActualite", "modeAffActu", "actualite"]);
	assert.equal(data?.genreRequeteActualite, 1);
	const actu = data?.actualite as Record<string, unknown>;
	assert.deepEqual(Object.keys(actu), [
		"N", "L", "Actif", "reponseAnonyme", "estInformation", "estSondage", "nature", "lue", "dateDebut", "dateFin",
		"estProlonge", "dateCreation", "auteur", "estAuteur", "elmauteur", "public", "genrePublic", "estPublic",
		"estPartage", "informationListeContenu", "listeCategories", "DateDebut", "estSelectionne",
	]);
	assert.deepEqual(actu.nature, { N: "C1", L: "Cat fictive" });
	assert.deepEqual(actu.elmauteur, { N: "P1", G: 3, L: "Auteur fictif" });
	assert.deepEqual(actu.public, { L: "Élève fictif", N: "E1", G: 4 });
	assert.deepEqual(actu.dateDebut, { _T: 7, V: "01/01/2026" });
	assert.equal("prenom" in actu, false);
});

void test("actualités : le détail remplit `question` (information) ou `questions` (sondage)", async () => {
	const info = newsDetail({ listeQuestions: { V: [{ id: "Q1" }] } }, [])({ is: "information" }, rawListItem);
	await info.loadDetail();
	assert.deepEqual(info.question, { decoded: { id: "Q1" } });
	assert.deepEqual(info.allQuestions, [{ decoded: { id: "Q1" } }]);
	const survey = newsDetail({ listeQuestions: { V: [{ id: "Q1" }, { id: "Q2" }] } }, [])({ is: "survey" }, rawListItem);
	await survey.loadDetail();
	assert.deepEqual(survey.questions, [{ decoded: { id: "Q1" } }, { decoded: { id: "Q2" } }]);
});

void test("actualités : une réponse sans `listeQuestions` est une erreur claire, jamais un contenu vide", async () => {
	const item = newsDetail({}, [])({ is: "information" }, rawListItem);
	await assert.rejects(item.loadDetail(), /illisible/);
});

void test("actualités : élément de liste sans questions (PRONOTE 2026) décodé sans erreur", () => {
	const run = (code: string, e: Record<string, unknown>): unknown => {
		const fn: unknown = runInThisContext(`(function (e, s, mt) { return ({ ${code} }); })`);
		return (fn as (e: Record<string, unknown>, s: unknown, mt: () => string) => unknown)(e, "S", () => "decodée");
	};
	const info = run(NEWS_INFO_REPLACE.replace(",get attachments()", ""), {}) as { question: { content: string } };
	assert.equal(info.question.content, "");
	assert.deepEqual(run(NEWS_SURVEY_REPLACE.replace(",isAnonymous", ""), {}), { questions: [] });
	assert.deepEqual(run(NEWS_SURVEY_REPLACE.replace(",isAnonymous", ""), { listeQuestions: { V: [1] } }), { questions: ["decodée"] });
	assert.ok(NEWS_ITEM_REPLACE.includes("pdNewsDetail"));
});

void test("actualités : la saisie envoie `E: 2` seulement avec des questions (accusé, sondage), pas pour un simple « lu »", () => {
	// Le fragment s'arrête au milieu de l'objet de réponse : on le ferme, puis on l'évalue avec `s` (actualité) et `i` (questions).
	const code = `(function (s, i, q) { return ({ ${NEWS_SAVE_ITEM_REPLACE}}}))}] }); })`;
	const fn: unknown = runInThisContext(code);
	if (typeof fn !== "function") throw new Error("Fragment de saisie invalide.");
	type Item = { E?: number; estPublic: boolean; listeQuestions: { E: number; reponse: { E: number } }[] };
	const genre = (): unknown => (fn as (s: unknown, i: unknown[], q: unknown) => { genreSaisie?: unknown })({ id: "A1", public: { G: 4 } }, [], { InformationText: 0, TextInput: 1 }).genreSaisie;
	const save = (questions: unknown[]): Item => (fn as (s: unknown, i: unknown[], q: unknown) => { listeActualites: Item[] })({ id: "A1", title: "T", public: { G: 4 } }, questions, { InformationText: 0, TextInput: 1 }).listeActualites[0] ?? { estPublic: false, listeQuestions: [] };
	const question = { id: "Q1", fullTitle: "Q", kind: 0, answerID: "7" };
	assert.equal(genre(), 0);
	const withQuestion = save([question]);
	assert.equal(withQuestion.E, 2);
	assert.equal(withQuestion.estPublic, true);
	assert.equal(withQuestion.listeQuestions[0]?.E, 2);
	assert.equal(withQuestion.listeQuestions[0]?.reponse.E, 2);
	const readOnly = save([]);
	assert.equal("E" in readOnly, false);
	assert.equal(readOnly.estPublic, true);
});

void test("actualités : une information à plusieurs questions garde toutes ses questions (Pawnote n'en lit qu'une)", async () => {
	const info = newsDetail({ listeQuestions: { V: [{ id: "Q1" }, { id: "Q2" }, { id: "Q3" }] } }, [])({ is: "information" }, rawListItem);
	await info.loadDetail();
	assert.deepEqual(info.question, { decoded: { id: "Q1" } });
	assert.equal((info.allQuestions as unknown[]).length, 3);
});

void test("actualités : un sondage n'envoie que les questions qui attendent une réponse, jamais l'énoncé", () => {
	const expr = NEWS_SAVE_QUESTIONS_REPLACE.replace(",a=new ae(", "");
	const fn: unknown = runInThisContext(`(function (s) { return ${expr}; })`);
	if (typeof fn !== "function") throw new Error("Fragment de saisie invalide.");
	const pick = (s: unknown): { id: string }[] => (fn as (s: unknown) => { id: string }[])(s);
	const survey = { is: "survey", questions: [{ id: "enonce", shouldAnswer: false }, { id: "Q2", shouldAnswer: true }, { id: "Q3", shouldAnswer: true }] };
	assert.deepEqual(pick(survey).map((q) => q.id), ["Q2", "Q3"]);
	assert.deepEqual(pick({ is: "information", question: { id: "I1" } }).map((q) => q.id), ["I1"]);
});

void test("actualités : `reponse.N` est un nombre pour l'accusé d'une information, la valeur reçue pour un sondage", () => {
	const fn: unknown = runInThisContext(`(function (s, i, q) { return ({ ${NEWS_SAVE_ITEM_REPLACE}}}))}] }); })`);
	if (typeof fn !== "function") throw new Error("Fragment de saisie invalide.");
	const answerN = (kind: number, answerID: string): unknown => {
		const sent = (fn as (s: unknown, i: unknown[], q: unknown) => { listeActualites: { listeQuestions: { reponse: { N: unknown } }[] }[] })(
			{ id: "A1", public: { G: 4 } },
			[{ id: "Q1", fullTitle: "Q", kind, answerID, choices: [], selectedAnswers: [] }],
			{ InformationText: 0, TextInput: 1 },
		);
		return sent.listeActualites[0]?.listeQuestions[0]?.reponse.N;
	};
	assert.strictEqual(answerN(0, "12"), 12);
	assert.strictEqual(answerN(2, "12"), "12");
	assert.strictEqual(answerN(2, "abc"), "abc");
});
