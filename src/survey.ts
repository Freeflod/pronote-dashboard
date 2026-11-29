/** Module pur : réponses à un sondage Pronote et mise en forme d'une réponse à un message. */

export interface SurveyChoiceDTO {
	/** Valeur envoyée à Pronote pour ce choix. */
	position: number;
	label: string;
	/** Choix « autre » : demande un texte libre. */
	isTextInput: boolean;
}

export interface SurveyQuestionDTO {
	id: string;
	title: string;
	/** Texte converti par htmlToMarkdown. */
	content: string;
	kind: "input" | "single" | "multiple";
	required: boolean;
	maxChoices: number;
	maxLength: number;
	choices: SurveyChoiceDTO[];
	answered: boolean;
}

export interface SurveyAnswerDTO {
	questionId: string;
	selected?: number[];
	text?: string;
}

/** Longueur maximale d'une réponse à un message (garde-fou : Pronote a ses propres limites). */
export const REPLY_MAX_LENGTH = 4000;

/** Premier problème des réponses (texte à afficher), ou `undefined` si l'envoi est possible. */
export function surveyProblem(questions: SurveyQuestionDTO[], answers: SurveyAnswerDTO[]): string | undefined {
	const byId = new Map(answers.map((a) => [a.questionId, a]));
	for (const q of questions) {
		const a = byId.get(q.id);
		const text = a?.text?.trim() ?? "";
		const selected = a?.selected ?? [];
		if (q.kind === "input") {
			if (q.required && text === "") return `Réponse manquante : ${q.title}`;
			if (q.maxLength > 0 && text.length > q.maxLength) return `Réponse trop longue (${q.maxLength} caractères au plus) : ${q.title}`;
			continue;
		}
		if (q.required && selected.length === 0) return `Choix manquant : ${q.title}`;
		if (q.kind === "single" && selected.length > 1) return `Un seul choix possible : ${q.title}`;
		if (q.maxChoices > 0 && selected.length > q.maxChoices) return `${q.maxChoices} choix au plus : ${q.title}`;
		if (selected.some((p) => !q.choices.some((c) => c.position === p))) return `Choix inconnu : ${q.title}`;
		const other = q.choices.find((c) => c.isTextInput && selected.includes(c.position));
		if (other && text === "") return `Précision manquante : ${q.title}`;
	}
	return undefined;
}

/** Texte brut -> HTML sûr pour Pronote : tout est échappé, les sauts de ligne deviennent `<br>`. */
export function replyToHtml(text: string): string {
	return text
		.trim()
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/\r?\n/g, "<br>");
}

/** Problème d'une réponse à un message, ou `undefined`. */
export function replyProblem(text: string): string | undefined {
	const t = text.trim();
	if (t === "") return "Le message est vide.";
	if (t.length > REPLY_MAX_LENGTH) return `Message trop long (${REPLY_MAX_LENGTH} caractères au plus).`;
	return undefined;
}
