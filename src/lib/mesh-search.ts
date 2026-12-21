import type { MeshDescriptor } from "./bundled-articles";

export function foldMeshTerm(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

type DescriptorIndex = {
  descriptor: MeshDescriptor;
  id: string;
  label: string;
  terms: { label: string; folded: string }[];
};
export type MeshMatch = { descriptor: MeshDescriptor; matchedTerm?: string | undefined; score: number };

const indexes = new WeakMap<MeshDescriptor[], DescriptorIndex[]>();

function getIndex(descriptors: MeshDescriptor[]) {
  let index = indexes.get(descriptors);
  if (!index) {
    index = descriptors.map((descriptor) => {
      const [id, label, , terms] = descriptor;
      return {
        descriptor, id: id.toLowerCase(), label: foldMeshTerm(label),
        terms: terms.map((term) => ({ label: term, folded: foldMeshTerm(term) })),
      };
    });
    indexes.set(descriptors, index);
  }
  return index;
}

export function searchMesh(descriptors: MeshDescriptor[], query: string): MeshMatch[] {
  const needle = foldMeshTerm(query);
  if (!needle) return [];
  const matches: MeshMatch[] = [];
  for (const entry of getIndex(descriptors)) {
    if (entry.id === needle || entry.label === needle) {
      matches.push({ descriptor: entry.descriptor, score: 0 });
      continue;
    }
    const score = entry.label.startsWith(needle) || entry.id.startsWith(needle) ? 2
      : entry.label.includes(needle) ? 4 : Infinity;
    let best = score;
    let matchedTerm: string | undefined;
    for (const term of entry.terms) {
      const rank = term.folded === needle ? 1 : term.folded.startsWith(needle) ? 3
        : term.folded.includes(needle) ? 5 : Infinity;
      if (rank < best) {
        best = rank;
        matchedTerm = term.label;
        if (best === 1) break;
      }
    }
    if (Number.isFinite(best)) matches.push({ descriptor: entry.descriptor, matchedTerm, score: best });
  }
  return matches.sort((a, b) =>
    a.score - b.score || a.descriptor[1].localeCompare(b.descriptor[1], "en") ||
    a.descriptor[0].localeCompare(b.descriptor[0])
  );
}
