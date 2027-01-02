import results from "../lib/retro-results.json";
export function RetroResults({ en }: { en: boolean }) {
  const tr = (pt: string, eng: string) => (en ? eng : pt);
  const names = {
    original: tr("Ordem original", "Original order"),
    current: "80/20",
    flat: tr("Peso igual por desenho", "Equal design weights"),
    mean: tr("Média", "Mean"),
    minimum: tr("Mínimo", "Minimum"),
    hybrid: "80/20 + NLI",
  };
  return (
    <details className="mt-3 text-xs space-y-2">
      <summary className="cursor-pointer text-primary">
        {tr("Validação retrospectiva · 862 conexões", "Backtest · 862 links")}
      </summary>
      <p>
        {tr(
          "Primeira coindexação A–C nos cinco anos após o corte na amostra MEDLINE. Não comprova mecanismo. Os pesos atuais e o NLI não superaram a ordem original no teste de 2020.",
          "First A–C co-indexing in the MEDLINE sample within five years. This does not establish a mechanism. Current weights and NLI did not beat original order in 2020.",
        )}
      </p>
      <p>
        {tr(
          "Cada célula mostra precisão média (AP) em % e acertos entre os 50 primeiros.",
          "Each cell shows average precision (AP) in % and hits in the top 50.",
        )}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-[11px] tabular-nums">
          <thead>
            <tr>
              <th>{tr("Ordem", "Ranking")}</th>
              {results.map((r) => (
                <th key={r.y}>{r.y}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(Object.keys(names) as (keyof typeof names)[]).map((k) => (
              <tr key={k} className="border-t">
                <th className="text-left py-1">{names[k]}</th>
                {results.map((r) => (
                  <td className="text-center px-1 whitespace-nowrap" key={r.y}>
                    {(r.metrics[k].ap * 100).toFixed(2)} · {r.metrics[k].top50}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {results.map((r) => (
        <p key={r.y}>
          {r.y} · {r.hits}/{r.size} {tr("coindexações", "co-indexings")} · {r.nli}{" "}
          {tr("caminhos com NLI", "paths with NLI")}
        </p>
      ))}
      <p>
        {tr(
          "Listas históricas, primeira ponte, pares inéditos sem repetição e até oito registros por ligação. Empates preservam a ordem original. Poucos eventos, MeSH atual e modelos posteriores ao corte limitam a interpretação. Comparação exploratória, sem calibração clínica.",
          "Historical lists, first bridge, unique unseen pairs and up to eight records per edge. Ties preserve original order. Few events, modern MeSH and later models limit interpretation. Exploratory comparison only.",
        )}
      </p>
    </details>
  );
}
