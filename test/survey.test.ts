// Contrat : validation des réponses de sondage et mise en forme d'une réponse. Données fictives.
/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { replyProblem, replyToHtml, surveyProblem, type SurveyQuestionDTO } from "../src/survey.ts";

const base: SurveyQuestionDTO = { id: "q", title: "Q", content: "", kind: "single", required: true, maxChoices: 1, maxLength: 0, choices: [{ position: 0, label: "Oui", isTextInput: false }, { position: 1, label: "Autre", isTextInput: true }], answered: false };

void test("choix unique obligatoire", () => {
	assert.match(surveyProblem([base], []) ?? "", /manquant/);
	assert.equal(surveyProblem([base], [{ questionId: "q", selected: [0] }]), undefined);
});

void test("choix unique : deux choix refusés, choix inconnu refusé", () => {
	assert.match(surveyProblem([base], [{ questionId: "q", selected: [0, 1] }]) ?? "", /Un seul/);
	assert.match(surveyProblem([base], [{ questionId: "q", selected: [7] }]) ?? "", /inconnu/);
});

void test("choix « autre » : texte exigé", () => {
	assert.match(surveyProblem([base], [{ questionId: "q", selected: [1] }]) ?? "", /Précision/);
	assert.equal(surveyProblem([base], [{ questionId: "q", selected: [1], text: "x" }]), undefined);
});

void test("choix multiple : maximum respecté", () => {
	const q: SurveyQuestionDTO = { ...base, kind: "multiple", maxChoices: 1 };
	assert.match(surveyProblem([q], [{ questionId: "q", selected: [0, 1], text: "x" }]) ?? "", /au plus/);
});

void test("texte libre : obligatoire seulement si requis, longueur bornée", () => {
	const q: SurveyQuestionDTO = { ...base, kind: "input", choices: [], maxLength: 3 };
	assert.match(surveyProblem([q], []) ?? "", /manquante/);
	assert.match(surveyProblem([q], [{ questionId: "q", text: "abcd" }]) ?? "", /trop longue/);
	assert.equal(surveyProblem([{ ...q, required: false }], []), undefined);
});

void test("réponse à un message : HTML échappé, sauts de ligne", () => {
	assert.equal(replyToHtml("a <b> & c\nd"), "a &lt;b&gt; &amp; c<br>d");
});

void test("réponse à un message : vide ou trop longue refusée", () => {
	assert.ok(replyProblem("  \n"));
	assert.ok(replyProblem("x".repeat(4001)));
	assert.equal(replyProblem("Merci"), undefined);
});
