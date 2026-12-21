import { evidenceSourceLabel, type EvidenceSource } from "../lib/pmc-evidence.ts";
import { useLanguage } from "./LanguageProvider";

export function EvidenceSourceNote({ sources }: { sources?: EvidenceSource[] | undefined }) {
  const english = useLanguage().language === "en";
  if (!sources?.length) return null;
  const full = sources.filter((entry) => entry.source === "pmc").length;
  const abstracts = sources.length - full;
  return (
    <details className="mt-2 rounded-md border border-border p-2 text-xs text-muted-foreground">
      <summary className="cursor-pointer font-medium">
        {english
          ? `Evidence sources · PMC ${full} · abstract only ${abstracts}`
          : `Fontes consultadas · PMC ${full} · apenas resumo ${abstracts}`}
      </summary>
      <ul className="mt-2 space-y-1">
        {sources.map((entry) => (
          <li key={entry.pmid}>
            PMID {entry.pmid} ·{" "}
            {entry.source === "pmc" && entry.pmcid ? (
              <a
                className="text-primary underline"
                href={`https://pmc.ncbi.nlm.nih.gov/articles/${entry.pmcid}/`}
                target="_blank"
                rel="noreferrer"
              >
                {evidenceSourceLabel(entry, english)}
              </a>
            ) : (
              evidenceSourceLabel(entry, english)
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
