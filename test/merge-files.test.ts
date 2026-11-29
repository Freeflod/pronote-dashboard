// Fusion des pièces jointes d'un devoir et de sa séance. Données fictives.
/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeAttachments } from "../src/merge-files.ts";

const f = (name: string, url = `https://x/${name}`) => ({ name, url, isFile: true });

void test("mergeAttachments : ajoute les fichiers de la séance, sans doublon", () => {
	const out = mergeAttachments([f("a.pdf")], [f("a.pdf"), f("b.pdf"), f("b.pdf")]);
	assert.deepEqual(out.map((x) => x.name), ["a.pdf", "b.pdf"]);
});

void test("mergeAttachments : devoir sans fichier", () => {
	assert.equal(mergeAttachments([], [f("c.pdf")]).length, 1);
});
