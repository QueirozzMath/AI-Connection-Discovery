import history from "../lib/history.json";
import audit from "../lib/landmarks.json";
export function HistoryAudit({ en }: { en: boolean }) {
  const tr = (pt: string, eng: string) => (en ? eng : pt);
  const pmid = (id: string) => (
    <a
      key={id}
      className="text-primary underline"
      href={`https://pubmed.ncbi.nlm.nih.gov/${id}/`}
      target="_blank"
      rel="noreferrer"
    >
      PMID {id}
    </a>
  );
  const label = (r: string) =>
    r === "support"
      ? tr("Apoio", "Support")
      : r === "opposite"
        ? tr("Sentido oposto", "Opposite")
        : tr("Incerto", "Uncertain");
  const total = history.reduce((sum, r) => sum + r.size, 0);
  return (
    <details className="mt-4 text-xs space-y-3">
      <summary className="font-semibold text-primary cursor-pointer">
        {tr("Validação histórica", "Historical validation")} · {total} {tr("pares", "pairs")}
      </summary>
      <p>
        {tr(
          "Coindexação em cinco anos na amostra MEDLINE. Os 862 pares anteriores foram preservados e os novos cortes excluem repetições. Cada coluna de ranking mostra acertos entre os 50 primeiros.",
          "Five-year co-indexing in the MEDLINE sample. The previous 862 pairs were retained and additional cohorts exclude repeats. Ranking columns show hits in the top 50.",
        )}
      </p>
      <table className="w-full tabular-nums text-center">
        <thead>
          <tr>
            <th>{tr("Corte", "Cutoff")}</th>
            <th>{tr("Pares", "Pairs")}</th>
            <th>{tr("Original", "Original")}</th>
            <th>80/20</th>
            <th>+ NLI</th>
          </tr>
        </thead>
        <tbody>
          {history.map((r) => (
            <tr className="border-t" key={r.y}>
              <td>{r.y}</td>
              <td>
                {r.hits}/{r.size}
              </td>
              <td>{r.metrics.original.top50}</td>
              <td>{r.metrics.current.top50}</td>
              <td>{r.metrics.hybrid.top50}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {tr(
          "48 pares apareceram juntos. O modelo sinalizou três associações. Nenhum desses trechos demonstra o mecanismo via ponte. Sem previsão textual histórica, não se pode medir confirmação.",
          "48 pairs co-occurred. The model flagged three associations. None of those passages demonstrates a bridge mechanism. No historical predictions were recorded to assess confirmation.",
        )}
      </p>
      <details>
        <summary className="cursor-pointer">
          {tr("Auditar os 48 pares", "Audit all 48 pairs")}
        </summary>
        {audit.links.map((l) => (
          <div className="mt-2 border-t py-2" key={l.names.join("|")}>
            <p>
              {l.cut} · {l.names.join(" → ")}
            </p>
            <div className="flex flex-wrap gap-2">{l.pmids.map(pmid)}</div>
            <p>
              {l.eligible} {tr("resumos elegíveis", "eligible abstracts")}
            </p>
            {l.results.map((r) => (
              <blockquote key={r.pmid}>
                {pmid(r.pmid)} · {label(r.result)} · “{r.excerpt}”
              </blockquote>
            ))}
          </div>
        ))}
      </details>
      <h3 className="font-semibold">
        {tr("Ensaios de referência e controles negativos", "Landmark trials and negative controls")}
      </h3>
      <p>
        {tr(
          "Quatro benefícios e quatro resultados sem benefício demonstrado para o desfecho indicado. O NLI reconheceu 1 de 4 benefícios e não marcou apoio em nenhum controle. Errou o sentido do SPRINT. Os trechos foram selecionados manualmente. O teste de leitura é separado da recuperação do par.",
          "Four benefits and four outcomes without demonstrated benefit. NLI recognized one benefit and supported no controls. It reversed SPRINT. Passages were hand-selected. Reading and pair retrieval are separate tests.",
        )}
      </p>
      {audit.cases.map((c) => (
        <details key={c.pmid} className="border-t pt-2">
          <summary className="cursor-pointer">
            {c.cut} · {c.a} → {c.c} ·{" "}
            {c.positive ? tr("Benefício", "Benefit") : tr("Controle", "Control")}
          </summary>
          <p className="my-1">{c.claim}</p>
          {pmid(c.pmid)} · {c.year}
          <blockquote className="my-2 border-l pl-2">“{c.quote}”</blockquote>
          <p>NLI · {label(c.result)}</p>
          <p>
            {c.direct === null
              ? tr("Descritor ausente", "Missing descriptor")
              : c.direct
                ? tr("Par já observado", "Previously observed")
                : c.rank
                  ? "#" + c.rank
                  : tr("Ausente da lista histórica", "Absent from historical list")}
          </p>
        </details>
      ))}
      <p>
        {tr(
          "Amostra pequena e selecionada. Dois controles vêm do VITAL. Resultado nulo não prova o contrário. Uso de MeSH e modelo modernos, sem simulação da disponibilidade histórica dos textos.",
          "Small selected sample. Two controls are from VITAL. Null results do not prove the opposite. Modern MeSH and model, without reconstruction of historical text availability.",
        )}
      </p>
    </details>
  );
}
