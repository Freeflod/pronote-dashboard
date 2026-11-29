// Fusion de pièces jointes : pure. Un doublon exact (nom et lien) n'apparaît qu'une fois.
import type { AttachmentDTO } from "./types.ts";

export function mergeAttachments(base: AttachmentDTO[], extra: AttachmentDTO[]): AttachmentDTO[] {
	const seen = new Set(base.map((f) => `${f.name}|${f.url}`));
	const out = [...base];
	for (const f of extra) {
		const id = `${f.name}|${f.url}`;
		if (seen.has(id)) continue;
		seen.add(id);
		out.push(f);
	}
	return out;
}
