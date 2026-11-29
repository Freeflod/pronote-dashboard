import { requestUrl } from "obsidian";
import {
	AttachmentKind,
	NewsQuestionKind,
	GradeKind,
	TabLocation,
	assignmentsFromWeek,
	assignmentStatus,
	createSessionHandle,
	discussionMessages,
	discussionSendMessage,
	discussions,
	evaluations,
	gradesOverview,
	loginCredentials,
	loginQrCode,
	loginToken,
	news,
	newsInformationAcknowledge,
	newsQuestionLocalMutate,
	newsRead,
	newsSurveySend,
	resource,
	resourceAssignments,
	resourcesFromWeek,
	timetableFromIntervals,
	translateToWeekNumber,
	use,
	type Attachment,
	type Evaluation,
	type Grade,
	type GradeValue,
	type NewsInformation,
	type NewsQuestion,
	type NewsSurvey,
	type Period,
	type RefreshInformation,
	type SessionHandle,
	type SubjectAverages,
} from "@blockshub/pawnote-lts";
import { mergeAttachments } from "./merge-files.ts";
import { photosFromResponse, studentPhotos, type PhotoCapture, type StudentPhoto } from "./avatar.ts";
import { pickPeriod } from "./periods";
import type {
	Account,
	AttachmentDTO,
	GradeDTO,
	HomeworkDTO,
	LessonDTO,
	ResultsDTO,
	Sections,
	SkillEvaluationDTO,
	Snapshot,
	SubjectAverageDTO,
} from "./types";
import { messageOptions } from "./message-options.ts";
import { discussionKey } from "./keys.ts";
import { replyProblem, replyToHtml, surveyProblem, type SurveyAnswerDTO, type SurveyQuestionDTO } from "./survey.ts";
import { formatPoints, friendlyName, htmlToMarkdown, limitHtml, startOfToday } from "./util";

export interface CollectOptions {
	weeksAhead: number;
	weeksBack: number;
	sections: Sections;
}

type Fetcher = NonNullable<Parameters<typeof createSessionHandle>[0]>;

/** Fetcher basé sur requestUrl d'Obsidian : pas de blocage CORS, fonctionne sur mobile. */
const obsidianFetcher: Fetcher = async (req) => {
	const headers: Record<string, string> = {};
	if (req.headers) {
		if (typeof Headers !== "undefined" && req.headers instanceof Headers) {
			req.headers.forEach((v, k) => (headers[k] = v));
		} else {
			Object.assign(headers, req.headers as Record<string, string>);
		}
	}
	const res = await requestUrl({
		url: req.url.toString(),
		method: req.method ?? "GET",
		body: req.content,
		headers,
		throw: false,
	});
	return { status: res.status, content: res.text, headers: res.headers };
};

/**
 * Même fetcher, qui note au passage les photos jointes à la réponse « paramètres de l'utilisateur ».
 * Pawnote-LTS ignore ces fichiers et fabrique à la place une adresse qui répond 404.
 */
function photoCapturingFetcher(): { fetcher: Fetcher; photos(): PhotoCapture | undefined } {
	let capture: PhotoCapture | undefined;
	const fetcher: Fetcher = async (req) => {
		const res = await obsidianFetcher(req);
		if (!capture && res.content.includes('"fichiers"')) capture = photosFromResponse(res.content);
		return res;
	};
	return { fetcher, photos: () => capture };
}

const GRADE_LABELS: Record<number, string> = {
	[GradeKind.Absent]: "Abs",
	[GradeKind.Exempted]: "Disp",
	[GradeKind.NotGraded]: "N.Not",
	[GradeKind.Unfit]: "Inapte",
	[GradeKind.Unreturned]: "N.Rendu",
	[GradeKind.AbsentZero]: "Abs (0)",
	[GradeKind.UnreturnedZero]: "N.Rendu (0)",
	[GradeKind.Congratulations]: "Félicitations",
	[GradeKind.Error]: "Erreur",
};

export function formatGrade(value: GradeValue | undefined): string | undefined {
	if (!value) return undefined;
	if (value.kind === GradeKind.Grade) {
		return formatPoints(value.points);
	}
	return GRADE_LABELS[value.kind] ?? "?";
}

function toAttachment(a: Attachment): AttachmentDTO {
	return { name: a.name, url: a.url, isFile: a.kind === AttachmentKind.File };
}

function toGradeDTO(g: Grade): GradeDTO {
	return {
		id: g.id,
		subject: g.subject.name,
		date: g.date.toISOString(),
		value: formatGrade(g.value) ?? "",
		outOf: formatGrade(g.outOf) ?? "20",
		average: formatGrade(g.average),
		coefficient: g.coefficient,
		comment: g.comment,
	};
}

function toAverageDTO(a: SubjectAverages): SubjectAverageDTO {
	return { subject: a.subject.name, student: formatGrade(a.student), classAverage: formatGrade(a.class_average) };
}

function toSkillEvaluation(e: Evaluation): SkillEvaluationDTO {
	return {
		id: e.id,
		name: e.name,
		subject: e.subject.name,
		date: e.date.toISOString(),
		skills: [...e.skills]
			.sort((a, b) => a.order - b.order)
			.map((k) => ({ id: k.id, level: k.level, abbreviation: k.abbreviation, domain: k.domainName, item: k.itemName })),
	};
}

/** Nombre maximal de notes et d'évaluations gardées, les plus récentes d'abord. */
const RESULTS_LIMIT = 20;

/** Période de l'onglet Pronote de l'élève courant (`session.userResource`), avec le repli de `pickPeriod`. */
function periodOf(session: SessionHandle, location: typeof TabLocation.Grades | typeof TabLocation.Evaluations): Period | undefined {
	const tab = session.userResource.tabs.get(location);
	return pickPeriod(tab?.defaultPeriod, tab?.periods.length ? tab.periods : session.instance.periods, Date.now());
}

export interface DiscussionDTO {
	/** Identifiant interne Pronote (participantsMessageID) : sert à retrouver la discussion. */
	id: string;
	subject: string;
	date: string;
	creator?: string;
	recipientName?: string;
	numberOfMessages: number;
	numberOfMessagesUnread: number;
	closed: boolean;
}

export interface MessageDTO {
	id: string;
	/** Texte converti par htmlToMarkdown. */
	text: string;
	date: string;
	/** Absent quand l'auteur est l'utilisateur lui-même. */
	author?: string;
	files: AttachmentDTO[];
}

/** Une actualité Pronote (information ou sondage) : seul `read` bouge, à l'ouverture explicite (PD-010). */
export interface NewsDTO {
	id: string;
	kind: "information" | "survey";
	title: string;
	category: string;
	author: string;
	date: string;
	read: boolean;
	/** Information : Pronote attend un accusé de réception (le plugin ne l'envoie pas). */
	needsAcknowledgement: boolean;
}

export interface NewsContentDTO {
	/** Texte converti par htmlToMarkdown (sondage : énoncés, sans les questions à réponse). */
	text: string;
	files: AttachmentDTO[];
	/** Sondage : questions auxquelles on peut répondre (vide pour une information). */
	questions: SurveyQuestionDTO[];
	/** Information : accusé de réception attendu et pas encore envoyé. */
	needsAcknowledgement: boolean;
}

export interface TimetableEntryDTO {
	id: string;
	kind: "lesson" | "activity" | "detention";
	title: string;
	color?: string;
	start: string;
	end: string;
	teachers: string[];
	rooms: string[];
	canceled: boolean;
	/** Contrôle annoncé (leçons seulement). */
	test: boolean;
	status?: string;
}

type Assignment = Awaited<ReturnType<typeof assignmentsFromWeek>>[number];

function toHomework(a: Assignment, extraFiles: AttachmentDTO[] = []): HomeworkDTO {
	return {
		id: a.id,
		subject: a.subject.name,
		color: a.backgroundColor,
		description: htmlToMarkdown(a.description),
		deadline: a.deadline.toISOString(),
		done: a.done,
		length: a.length,
		attachments: mergeAttachments(a.attachments.map(toAttachment), extraFiles),
	};
}

/**
 * Devoirs des `weeksAhead` prochaines semaines. Certains comptes (élève de collège, p. ex.) n'ont pas l'onglet « Travail à faire » :
 * Pronote répond « droits insuffisants ». Les devoirs se lisent alors dans les séances du cahier de texte qui en portent.
 */
async function assignmentsOf(session: SessionHandle, weeksAhead: number, weeksBack: number): Promise<Assignment[]> {
	const week = translateToWeekNumber(new Date(), session.instance.firstMonday);
	if (session.userResource.tabs.has(TabLocation.Assignments)) {
		try {
			return await assignmentsFromWeek(session, week, week + weeksAhead);
		} catch {
			// onglet refusé malgré tout : repli sur le cahier de texte
		}
	}
	const today = startOfToday().getTime();
	const end = today + 7 * 24 * 3600 * 1000 * (weeksAhead + 1);
	const lessons = await resourcesFromWeek(session, Math.max(1, week - Math.max(2, weeksBack)), week + 1);
	const byId = new Map<string, Assignment>();
	for (const r of lessons) {
		if (!r.haveAssignment || (r.assignmentDeadline && r.assignmentDeadline.getTime() < today)) continue;
		for (const a of await resourceAssignments(session, r.id)) {
			if (a.deadline.getTime() >= today && a.deadline.getTime() <= end) byId.set(a.id, a);
		}
	}
	return [...byId.values()];
}

/**
 * Pronote range souvent les fichiers d'un devoir dans la séance du cahier de texte qui le porte (`resourceID`),
 * pas dans le devoir : on les rattache au devoir. Une séance illisible n'enlève rien (le devoir reste affiché).
 */
async function toHomeworkWithLessonFiles(session: SessionHandle, list: Assignment[], warnings?: string[]): Promise<HomeworkDTO[]> {
	const files = new Map<string, AttachmentDTO[]>();
	for (const id of new Set(list.map((a) => a.resourceID).filter((x): x is string => !!x))) {
		try {
			const r = await resource(session, id);
			files.set(id, r.contents.flatMap((c) => c.files.map(toAttachment)));
		} catch (e) {
			// séance illisible : on garde les pièces du devoir seules et on s'arrête (inutile d'insister)
			warnings?.push(`Fichiers des séances indisponibles : ${(e as Error).message}`);
			break;
		}
	}
	return list.map((a) => toHomework(a, a.resourceID ? files.get(a.resourceID) : undefined));
}

function toLesson(r: Awaited<ReturnType<typeof resourcesFromWeek>>[number]): LessonDTO {
	return {
		id: r.id,
		subject: r.subject.name,
		color: r.backgroundColor,
		start: r.startDate.toISOString(),
		teachers: r.teachers,
		assignmentDeadline: r.assignmentDeadline?.toISOString(),
		contents: r.contents.map((c) => ({
			title: c.title,
			text: htmlToMarkdown(c.description),
			html: limitHtml(c.description),
			category: c.categoryText,
			files: c.files.map(toAttachment),
		})),
	};
}

type NewsEntry = NewsInformation | NewsSurvey;

function toNews(n: NewsEntry): NewsDTO {
	return {
		id: n.id,
		kind: n.is,
		title: n.title?.trim() || n.category.name,
		category: n.category.name,
		author: n.author,
		date: n.creationDate.toISOString(),
		read: n.read,
		needsAcknowledgement: n.is === "information" && n.needToAcknowledge && !n.acknowledged,
	};
}

/** `news()` avec un message clair : PRONOTE 2026 a changé la forme des actualités, Pawnote plante alors sur un champ absent. */
async function readNewsList(session: SessionHandle): ReturnType<typeof news> {
	try {
		return await news(session);
	} catch (e) {
		if (e instanceof TypeError) throw new Error("Actualités illisibles : Pronote a changé leur format (Pawnote-LTS à mettre à jour).");
		throw e;
	}
}

/** Ajouté au build (`scripts/pawnote-patch.ts`, PD-020) : PRONOTE 2026 ne met plus questions, contenu ni pièces jointes dans la liste. */
function hasDetailLoader(item: NewsEntry): item is NewsEntry & { loadDetail: () => Promise<void>; allQuestions?: NewsQuestion[] } {
	return "loadDetail" in item && typeof item.loadDetail === "function";
}

/** L'actualité avec son contenu (requête de détail : lecture seule, ne marque rien comme lu). */
async function findNews(session: SessionHandle, id: string): Promise<NewsEntry> {
	const item = (await readNewsList(session)).items.find((n) => n.id === id);
	if (!item) throw new Error("Actualité introuvable.");
	if (hasDetailLoader(item)) {
		try {
			await item.loadDetail();
		} catch {
			throw new Error("Contenu de l'actualité illisible : Pronote a refusé la demande de détail.");
		}
	}
	return item;
}

/** Type de réponse attendu par une question, ou `undefined` pour un simple énoncé. */
function surveyKind(q: NewsQuestion): SurveyQuestionDTO["kind"] | undefined {
	switch (q.kind) {
		case NewsQuestionKind.TextInput:
			return "input";
		case NewsQuestionKind.UniqueChoice:
			return "single";
		case NewsQuestionKind.MultipleChoice:
			return "multiple";
		default:
			return undefined;
	}
}

function toSurveyQuestion(q: NewsQuestion): SurveyQuestionDTO {
	return {
		id: q.id,
		title: q.title,
		content: htmlToMarkdown(q.content),
		kind: surveyKind(q) ?? "input",
		required: q.shouldAnswer,
		maxChoices: q.shouldRespectMaximumChoices ? q.maximumChoices : 0,
		maxLength: q.maximumLength,
		choices: [...q.choices].sort((a, b) => a.position - b.position).map((c) => ({ position: c.position, label: c.value, isTextInput: c.isTextInput })),
		answered: q.answered,
	};
}

function keyOfDiscussion(d: Awaited<ReturnType<typeof discussions>>["items"][number]): string {
	return discussionKey({ subject: d.subject, date: d.date.toISOString(), creator: d.creator });
}

function toDiscussion(d: Awaited<ReturnType<typeof discussions>>["items"][number]): DiscussionDTO {
	return {
		id: keyOfDiscussion(d),
		subject: d.subject,
		date: d.date.toISOString(),
		creator: d.creator,
		recipientName: d.recipientName,
		numberOfMessages: d.numberOfMessages,
		numberOfMessagesUnread: d.numberOfMessagesUnread,
		closed: d.closed,
	};
}

export class PronoteClient {
	private queue: Promise<unknown> = Promise.resolve();
	/** Appelé après chaque connexion avec ce qu'elle a appris des photos des élèves du compte (jamais bloquant). */
	onPhotos: ((a: Account, photos: StudentPhoto[], refresh: boolean) => void) | undefined;

	constructor(private save: () => Promise<void>) {}

	isConnected(a: Account): boolean {
		return !!(a.token && a.url && a.username);
	}

	private async remember(a: Account, info: RefreshInformation, session: SessionHandle) {
		a.url = info.url;
		a.token = info.token;
		a.username = info.username;
		a.kind = info.kind;
		a.navigatorIdentifier = info.navigatorIdentifier;
		a.resources = session.user.resources.map((r) => r.name);
		if (a.resourceIndex >= a.resources.length) a.resourceIndex = 0;
		if (!a.name.trim()) a.name = friendlyName(a.resources[a.resourceIndex] ?? "");
		await this.save();
	}

	private ensureDevice(a: Account) {
		if (!a.deviceUUID) a.deviceUUID = crypto.randomUUID();
		return a.deviceUUID;
	}

	/** Première connexion à partir du contenu du QR code et du code PIN. */
	async loginWithQr(a: Account, qrText: string, pin: string): Promise<void> {
		let qr: unknown;
		try {
			qr = JSON.parse(qrText);
		} catch {
			throw new Error("Le contenu du QR code n'est pas un JSON valide.");
		}
		const deviceUUID = this.ensureDevice(a);
		const capturing = photoCapturingFetcher();
		const session = createSessionHandle(capturing.fetcher);
		const info = await loginQrCode(session, { deviceUUID, pin, qr });
		await this.remember(a, info, session);
		this.reportPhotos(a, session, capturing.photos(), true); // reconnexion par QR code : les photos sont renouvelées
	}

	/** Connexion par identifiant et mot de passe (le mot de passe n'est pas conservé). */
	async loginWithPassword(a: Account, password: string): Promise<void> {
		const deviceUUID = this.ensureDevice(a);
		const session = createSessionHandle(obsidianFetcher);
		const info = await loginCredentials(session, {
			url: a.url,
			username: a.username,
			password,
			kind: a.kind as 6 | 7,
			deviceUUID,
		});
		await this.remember(a, info, session);
	}

	async logout(a: Account) {
		a.token = "";
		a.username = "";
		a.resources = [];
		a.resourceIndex = 0;
		a.cache = null;
		await this.save();
	}

	/** Transmet les photos de la connexion ; une erreur ici ne doit jamais faire échouer la session. */
	private reportPhotos(a: Account, session: SessionHandle, capture: PhotoCapture | undefined, refresh: boolean): void {
		if (!this.onPhotos) return;
		try {
			const students = session.user.resources.map((r) => ({ id: r.id, name: r.name, hasPhoto: r.profilePicture !== null }));
			this.onPhotos(a, studentPhotos(capture, students), refresh);
		} catch {
			// photo non lue : l'avatar reste sur l'initiale
		}
	}

	/**
	 * Ouvre une session avec le jeton enregistré. Le jeton est renouvelé à chaque
	 * connexion, donc les sessions sont exécutées une par une.
	 */
	run<T>(a: Account, fn: (session: SessionHandle, account: Account) => Promise<T>): Promise<T> {
		const job = this.queue.then(async () => {
			if (!this.isConnected(a)) {
				throw new Error("Pronote n'est pas connecté. Ouvrez les réglages du plugin.");
			}
			const capturing = photoCapturingFetcher();
			const session = createSessionHandle(capturing.fetcher);
			const info = await loginToken(session, {
				url: a.url,
				kind: a.kind as 6 | 7,
				username: a.username,
				token: a.token,
				deviceUUID: this.ensureDevice(a),
				navigatorIdentifier: a.navigatorIdentifier || undefined,
			});
			await this.remember(a, info, session);
			this.reportPhotos(a, session, capturing.photos(), false);
			if (a.resourceIndex > 0 && a.resourceIndex < session.user.resources.length) {
				use(session, a.resourceIndex);
			}
			return fn(session, a);
		});
		this.queue = job.catch(() => undefined);
		return job;
	}

	/** Devoirs de la semaine courante à `weeksAhead` semaines plus tard, par échéance. */
	async fetchHomework(session: SessionHandle, weeksAhead: number): Promise<HomeworkDTO[]> {
		const list = await assignmentsOf(session, weeksAhead, 2);
		return toHomeworkWithLessonFiles(session, list.sort((a, b) => a.deadline.getTime() - b.deadline.getTime()));
	}

	/** Emploi du temps entre deux dates (toutes classes : leçon, activité, retenue). */
	async fetchTimetable(
		session: SessionHandle,
		start: Date,
		end: Date,
	): Promise<TimetableEntryDTO[]> {
		const table = await timetableFromIntervals(session, start, end);
		return table.classes
			.map((c): TimetableEntryDTO => {
				if (c.is === "lesson") {
					return {
						id: c.id,
						kind: "lesson",
						title: c.subject?.name ?? "",
						color: c.backgroundColor,
						start: c.startDate.toISOString(),
						end: c.endDate.toISOString(),
						teachers: c.teacherNames,
						rooms: c.classrooms,
						canceled: c.canceled,
						test: c.test,
						status: c.status,
					};
				}
				return {
					id: c.id,
					kind: c.is,
					title: c.title ?? "",
					color: c.backgroundColor,
					start: c.startDate.toISOString(),
					end: c.endDate.toISOString(),
					teachers: c.is === "detention" ? c.teacherNames : [],
					rooms: c.is === "detention" ? c.classrooms : [],
					canceled: false,
					test: false,
				};
			})
			.sort((a, b) => a.start.localeCompare(b.start));
	}

	/** Contenus de séance (cahier de texte) des `weeksBack` dernières semaines et de la semaine suivante (les professeurs déposent à l'avance). */
	async fetchLessonContents(session: SessionHandle, weeksBack: number): Promise<LessonDTO[]> {
		const week = translateToWeekNumber(new Date(), session.instance.firstMonday);
		const list = await resourcesFromWeek(session, Math.max(1, week - weeksBack), week + 1);
		return list
			.filter((r) => r.contents.length > 0)
			.sort((a, b) => b.startDate.getTime() - a.startDate.getTime())
			.map(toLesson);
	}

	/** Liste des discussions. Ne lit aucun message : rien n'est marqué comme lu. */
	async fetchDiscussions(session: SessionHandle): Promise<DiscussionDTO[]> {
		const list = await discussions(session);
		return list.items.map(toDiscussion);
	}

	/** Liste des actualités, les plus récentes d'abord. Ne lit rien : rien n'est marqué comme lu. */
	async fetchNews(session: SessionHandle): Promise<NewsDTO[]> {
		const list = await readNewsList(session);
		return list.items.map(toNews).sort((a, b) => b.date.localeCompare(a.date));
	}

	/** Ouvre une actualité : la marque comme lue (ouverture explicite). Aucune autre écriture. */
	async readNews(session: SessionHandle, id: string): Promise<NewsContentDTO> {
		const item = await findNews(session, id);
		if (!item.read) await newsRead(session, item, true);
		if (item.is === "information") {
			// PRONOTE 2026 : une information peut avoir plusieurs blocs (questions) ; Pawnote n'expose que le premier.
			const blocks = hasDetailLoader(item) && item.allQuestions && item.allQuestions.length > 1 ? item.allQuestions : [item.question];
			const text = blocks.length > 1 ? blocks.map((q) => [q.title, htmlToMarkdown(q.content)].filter(Boolean).join("\n\n")).join("\n\n") : htmlToMarkdown(item.content);
			return { text, files: blocks.flatMap((q) => q.attachments.map(toAttachment)), questions: [], needsAcknowledgement: item.needToAcknowledge && !item.acknowledged };
		}
		const questions = [...item.questions].sort((a, b) => a.position - b.position);
		const asked = questions.filter((q) => surveyKind(q));
		return {
			text: questions.filter((q) => !surveyKind(q)).map((q) => [q.title, htmlToMarkdown(q.content)].filter(Boolean).join("\n\n")).join("\n\n"),
			files: questions.flatMap((q) => q.attachments.map(toAttachment)),
			questions: asked.map(toSurveyQuestion),
			needsAcknowledgement: false,
		};
	}

	/** Écriture : accusé de réception d'une information, sur clic confirmé de l'utilisateur. */
	async acknowledgeNews(session: SessionHandle, id: string): Promise<void> {
		const item = await findNews(session, id);
		if (item.is !== "information") throw new Error("Cette actualité n'attend pas d'accusé de réception.");
		if (!item.needToAcknowledge || item.acknowledged) return;
		await newsInformationAcknowledge(session, item, true);
	}

	/** Écriture : réponse à un sondage, sur clic confirmé. Revalide côté client, refuse un sondage déjà répondu. */
	async answerSurvey(session: SessionHandle, id: string, answers: SurveyAnswerDTO[]): Promise<void> {
		const item = await findNews(session, id);
		if (item.is !== "survey") throw new Error("Cette actualité n'est pas un sondage.");
		const asked = item.questions.filter((q) => surveyKind(q));
		if (asked.length === 0 || asked.every((q) => q.answered)) throw new Error("Ce sondage a déjà reçu une réponse.");
		const problem = surveyProblem(asked.map(toSurveyQuestion), answers);
		if (problem) throw new Error(problem);
		for (const q of asked) {
			const a = answers.find((x) => x.questionId === q.id);
			if (!a) continue;
			if (surveyKind(q) === "input") newsQuestionLocalMutate(q, a.text?.trim() ?? "");
			else newsQuestionLocalMutate(q, a.selected ?? [], a.text?.trim());
		}
		await newsSurveySend(session, item, true);
	}

	/**
	 * Écriture : réponse à une discussion, sur clic confirmé. Jamais à tous les participants : `includeParentsAndStudents` reste faux.
	 * `id` est le `DiscussionDTO.id`.
	 */
	async replyMessage(session: SessionHandle, id: string, text: string): Promise<void> {
		const problem = replyProblem(text);
		if (problem) throw new Error(problem);
		const list = await discussions(session);
		const discussion = list.items.find((d) => keyOfDiscussion(d) === id);
		if (!discussion) throw new Error("Discussion introuvable.");
		if (discussion.closed) throw new Error("Cette discussion est fermée.");
		const res = await discussionMessages(session, discussion, false);
		if (res.sendAction === undefined) throw new Error("Pronote n'autorise pas de répondre dans cette discussion.");
		await discussionSendMessage(session, discussion, replyToHtml(text), false);
	}

	/**
	 * Résultats de la période courante : notes et compétences, dans la session déjà ouverte (lecture seule).
	 * Si l'une des deux lectures échoue, l'autre est gardée et un avertissement le dit ; si les deux échouent, erreur.
	 */
	async fetchResults(session: SessionHandle): Promise<ResultsDTO> {
		const period = periodOf(session, TabLocation.Grades);
		const results: ResultsDTO = { periodName: period?.name ?? "", averages: [], grades: [], skillEvaluations: [], warnings: [] };
		if (!period) return results;
		const failures: string[] = [];
		const failed = { notes: false, skills: false };
		try {
			const overview = await gradesOverview(session, period);
			results.overallAverage = formatGrade(overview.overallAverage);
			results.classAverage = formatGrade(overview.classAverage);
			results.averages = overview.subjectsAverages.map(toAverageDTO);
			results.grades = [...overview.grades].sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, RESULTS_LIMIT).map(toGradeDTO);
		} catch (e) {
			failed.notes = true;
			failures.push(`Notes indisponibles : ${(e as Error).message}`);
		}
		try {
			const list = await evaluations(session, periodOf(session, TabLocation.Evaluations) ?? period);
			results.skillEvaluations = list
				.filter((e) => e.skills.length > 0)
				.sort((a, b) => b.date.getTime() - a.date.getTime())
				.slice(0, RESULTS_LIMIT)
				.map(toSkillEvaluation);
		} catch (e) {
			failed.skills = true;
			failures.push(`Compétences indisponibles : ${(e as Error).message}`);
		}
		if (failures.length === 2) {
			throw new Error(failures.join(" "));
		}
		results.warnings = failures;
		results.failed = failed;
		return results;
	}

	/**
	 * Ouvre une discussion : SEUL appel qui marque comme lu (ouverture explicite par l'enfant).
	 * `id` est le `DiscussionDTO.id`.
	 */
	async readMessage(session: SessionHandle, id: string): Promise<MessageDTO[]> {
		const list = await discussions(session);
		const discussion = list.items.find((d) => keyOfDiscussion(d) === id);
		if (!discussion) throw new Error("Discussion introuvable.");
		const { markAsRead } = messageOptions("open");
		const res = await discussionMessages(session, discussion, markAsRead);
		return res.sents
			.map(
				(m): MessageDTO => ({
					id: m.id,
					text: htmlToMarkdown(m.content),
					date: m.creationDate.toISOString(),
					author: m.author?.name,
					files: m.files.map(toAttachment),
				}),
			)
			.sort((a, b) => a.date.localeCompare(b.date));
	}

	/** Écrit l'état « fait » d'un devoir dans Pronote. */
	async setHomeworkDone(session: SessionHandle, id: string, done: boolean): Promise<void> {
		await assignmentStatus(session, id, done);
	}

	/** Récupère devoirs, cahier de texte et notes. Chaque bloc échoue séparément. */
	async collect(session: SessionHandle, _a: Account, s: CollectOptions): Promise<Snapshot> {
		const warnings: string[] = [];
		const week = translateToWeekNumber(new Date(), session.instance.firstMonday);

		const snapshot: Snapshot = {
			fetchedAt: new Date().toISOString(),
			studentName: session.userResource.name,
			className: session.userResource.className,
			homework: [],
			lessons: [],
			grades: [],
			averages: [],
			warnings,
		};

		if (s.sections.homework) try {
			const list = await assignmentsOf(session, s.weeksAhead, s.weeksBack);
			const today = startOfToday().getTime();
			snapshot.homework = await toHomeworkWithLessonFiles(
				session,
				list
					.filter((a) => !a.done || a.deadline.getTime() >= today)
					.sort((a, b) => a.deadline.getTime() - b.deadline.getTime()),
				warnings,
			);
		} catch (e) {
			warnings.push(`Devoirs indisponibles : ${(e as Error).message}`);
		}

		if (s.sections.lessons) try {
			const list = await resourcesFromWeek(session, Math.max(1, week - s.weeksBack), week + 1);
			snapshot.lessons = list
				.filter((r) => r.contents.length > 0)
				.sort((a, b) => b.startDate.getTime() - a.startDate.getTime())
				.map(toLesson);
		} catch (e) {
			warnings.push(`Cahier de texte indisponible : ${(e as Error).message}`);
		}

		if (s.sections.grades) try {
			const period = periodOf(session, TabLocation.Grades);
			if (period) {
				snapshot.periodName = period.name;
				const overview = await gradesOverview(session, period);
				snapshot.overallAverage = formatGrade(overview.overallAverage);
				if (overview.overallAverage?.kind === GradeKind.Grade) {
					snapshot.overallAverageValue = overview.overallAverage.points;
				}
				snapshot.grades = [...overview.grades]
					.sort((a, b) => b.date.getTime() - a.date.getTime())
					.slice(0, 30)
					.map(toGradeDTO);
				snapshot.averages = overview.subjectsAverages.map(toAverageDTO);
			}
		} catch (e) {
			warnings.push(`Notes indisponibles : ${(e as Error).message}`);
		}

		return snapshot;
	}
}
