import { useState } from "react";
import { entries, type Entry } from "../lib/preregistration";
export function Registry({ en }: { en: boolean }) {
  const [list, setList] = useState<Entry[]>([]);
  const [failed, setFailed] = useState(false);
  const refresh = () =>
    entries()
      .then((rows) => {
        setList(rows);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  return (
    <details
      className="my-3 space-y-2 text-xs"
      onToggle={(e) => {
        if (e.currentTarget.open) void refresh();
      }}
    >
      <summary className="cursor-pointer font-semibold text-primary">
        {en ? "Local prediction registry" : "Registro local de previsões"}
      </summary>
      <p>
        {en
          ? "Saved before each search in this browser. Clearing site data removes entries. Local clock and checksums do not certify priority."
          : "Salvo antes de cada busca neste navegador. Limpar dados do site apaga o registro. O relógio local e o hash não certificam anterioridade."}
      </p>
      <button type="button" className="underline" onClick={() => void refresh()}>
        {en ? "Refresh" : "Atualizar"}
      </button>
      {failed ? (
        <p role="alert">IndexedDB {en ? "unavailable" : "indisponível"}</p>
      ) : (
        <p>
          {list.length} {en ? "entries" : "registros"}
        </p>
      )}
      {list.length > 0 && (
        <a
          className="block underline"
          download="previsoes.json"
          href={
            "data:application/json;charset=utf-8," +
            encodeURIComponent(JSON.stringify(list, null, 2))
          }
        >
          {en ? "Export JSON" : "Exportar JSON"}
        </a>
      )}
      {list.map(({ id, created, snapshot: s, sha256 }) => (
        <details key={id} className="border-t pt-2 break-words">
          <summary className="cursor-pointer">
            {new Date(created).toLocaleString()} · {s.cutoff} · {s.labels.join(" → ")}
          </summary>
          <p>{s.hypothesis}</p>
          <p>{s.mechanism}</p>
          <p>{s.prediction}</p>
          <p>
            {s.model} · {s.selection}
          </p>
          <p className="break-all">SHA-256 · {sha256}</p>
        </details>
      ))}
    </details>
  );
}
