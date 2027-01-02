import comparison from "../lib/comparison.json";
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
  const selection = comparison.selection.results;
  const count = (key: "hits" | "methods", i: number) =>
    selection.reduce((sum, r) => sum + r[key][i]!, 0);
  const slots = selection.reduce((s, r) => s + r.anchors * 10, 0);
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
            <th>DeB.</th>
            <th>Sci.</th>
            <th>Sci.+</th>
          </tr>
        </thead>
        <tbody>
          {history.map((r, i) => (
            <tr className="border-t" key={r.y}>
              <td>{r.y}</td>
              <td>
                {r.hits}/{r.size}
              </td>
              <td>{r.metrics.original.top50}</td>

              <td>{r.metrics.hybrid.top50}</td>
              <td>{comparison.rows[i]!.sci.top50}</td>
              <td>{comparison.rows[i]!.focus.top50}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {tr(
          "Pares fixos · DeBERTa (8 acertos), SciVerify (10) e SciVerify com desempate por função MeSH (11). Os cortes já foram avaliados. A diferença não estabelece superioridade.",
          "Fixed pairs · DeBERTa (8 hits), SciVerify (10) and SciVerify with MeSH role tie-break (11). Reused cohorts do not establish superiority.",
        )}
      </p>
      <details>
        <summary className="cursor-pointer">
          {tr("Teste da seleção desde o início", "Candidate retrieval from scratch")}
        </summary>
        <p>
          {tr(
            "Dez candidatos por conceito que teve ao menos dez opções nos dois modos. Contagens de posições, com repetições entre listas. Ordem original → prioridade biológica.",
            "Ten candidates per anchor with at least ten options in both modes. Positions may repeat across lists. Original → biological priority.",
          )}
        </p>
        <p>
          {slots} {tr("posições por modo", "slots per mode")}
        </p>
        <p>
          {tr("Métodos ou instrumentos", "Methods or tools")} · {count("methods", 0)} →{" "}
          {count("methods", 1)}
        </p>
        <p>
          {tr("Coindexações em cinco anos", "Five-year co-indexing")} · {count("hits", 0)} →{" "}
          {count("hits", 1)}
        </p>
        <p>
          {tr(
            "Menos métodos também vieram com menos coindexações. A amostra não representa todo o PubMed. O modo é opcional.",
            "Fewer methods also came with fewer co-indexings. The sample does not represent all PubMed. This mode is optional.",
          )}
        </p>
      </details>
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
          "Quatro benefícios e quatro resultados sem benefício demonstrado para o desfecho indicado. DeBERTa reconheceu um benefício e SciVerify reconheceu dois. Nenhum apoiou os controles. SciVerify ficou incerto no SPRINT. Os trechos foram selecionados manualmente. O teste de leitura é separado da recuperação do par.",
          "Four benefits and four outcomes without demonstrated benefit. DeBERTa identified one benefit and SciVerify two. Neither supported any controls. SciVerify abstained on SPRINT. Passages were hand-selected. Reading and pair retrieval are separate tests.",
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
          <p>DeBERTa · {label(c.result)}</p>
          <p>SciVerify · {label(comparison.labels[c.pmid as keyof typeof comparison.labels])}</p>
          <p>
            {tr(
              "Posição entre 80 por âncora, original → biológica",
              "Anchor rank in top 80, original → biological",
            )}{" "}
            ·{" "}
            {comparison.selection.trials
              .find((t) => t.pmid === c.pmid)
              ?.ranks.map((r) => r ?? "—")
              .join(" → ")}
          </p>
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
