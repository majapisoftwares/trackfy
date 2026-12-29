"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { ScanRow } from "@/src/lib/video/youtube/scan";

type Channel = { _id: string; channelName: string; youtubeChannelId?: string };
type Scan = {
  _id: string;
  channelId: string;
  status: "running" | "complete" | "failed";
  progress: number;
  rows: ScanRow[];
  phase?: string;
  importProgress?: number;
  error?: string;
};

const PAGE_SIZE = 30;
const fieldClass =
  "min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)] outline-none focus:border-[var(--muted-foreground)]";
const labelClass = "grid gap-1.5 text-xs font-semibold text-[var(--secondary-foreground)]";

async function readJson<T>(url: string, init?: RequestInit, message = "Não foi possível carregar a varredura."): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(message);
  return response.json() as Promise<T>;
}

function catalogStatus(row: ScanRow) {
  if (row.importStatus === "failed") return "Falha na importação";
  if (row.importStatus === "unidentified") return "Não identificado";
  return row.linked ? "Importado" : "Processando";
}

export function YoutubeScanScreen() {
  const queryClient = useQueryClient();
  const [selectedChannelId, setChannelId] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);

  const channels = useQuery({
    queryKey: ["youtube-scan-channels"],
    queryFn: () => readJson<Channel[]>("/api/youtube-scan?channels=1", undefined, "Não foi possível carregar os canais."),
  });
  const channelId = selectedChannelId || channels.data?.[0]?._id || "";

  const scan = useQuery({
    queryKey: ["youtube-scan", channelId],
    queryFn: () => readJson<Scan | null>(`/api/youtube-scan?channelId=${channelId}`),
    enabled: Boolean(channelId),
    refetchInterval: (query) => (query.state.data?.status === "running" ? 2000 : false),
  });

  const start = useMutation({
    mutationFn: (body: { channelId?: string; all?: boolean; reimport?: boolean }) =>
      readJson<Scan | Scan[]>(
        "/api/youtube-scan",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
        "Não foi possível iniciar a varredura. Verifique o canal e tente novamente.",
      ),
    onSuccess: (data) => {
      if (Array.isArray(data)) void queryClient.invalidateQueries({ queryKey: ["youtube-scan"] });
      else queryClient.setQueryData(["youtube-scan", data.channelId], data);
    },
  });

  const rows = useMemo(
    () =>
      (scan.data?.rows ?? []).filter(
        (row) =>
          row.title.toLowerCase().includes(search.toLowerCase()) &&
          (filter === "all" || (filter === "new" ? !row.linked : row.linked)),
      ),
    [scan.data, search, filter],
  );
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const running = scan.data?.status === "running";

  return (
    <section className="settings-content container" aria-labelledby="youtube-title">
      <header className="settings-heading">
        <p>Administração</p>
        <h1 id="youtube-title">YouTube</h1>
        <span>
          Os títulos identificados são adicionados automaticamente ao catálogo. Versões de áudio e episódios são agrupados sem duplicar títulos.
        </span>
      </header>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>
          Conta no Trackfy
          <select
            className={fieldClass}
            value={channelId}
            onChange={(event) => {
              setChannelId(event.target.value);
              setPage(1);
            }}
            disabled={running || start.isPending}
          >
            <option value="">Selecione uma conta</option>
            {channels.data?.map((channel) => (
              <option key={channel._id} value={channel._id}>
                {channel.channelName}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-2 sm:col-span-2 sm:flex-row">
          <button className="settings-save !mt-0" type="button" disabled={!channelId || running || start.isPending} onClick={() => start.mutate({ channelId })}>
            {running || start.isPending ? "Sincronizando..." : "Sincronizar canal"}
          </button>
          <button
            className="settings-save !mt-0"
            type="button"
            disabled={!channelId || running || start.isPending || scan.data?.status !== "complete"}
            onClick={() => start.mutate({ channelId, reimport: true })}
          >
            Reimportar sem nova varredura
          </button>
          <button className="settings-save !mt-0" type="button" disabled={start.isPending} onClick={() => start.mutate({ all: true })}>
            Sincronizar todos os canais
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-2 text-sm">
        {running && (
          <p role="status" aria-live="polite" className="text-[var(--secondary-foreground)]">
            {scan.data?.phase === "queued"
              ? "Na fila: aguardando a varredura de outro canal."
              : scan.data?.phase === "importing"
                ? `Importando ${scan.data.importProgress || 0} de ${scan.data.progress} vídeos.`
                : `Varredura em andamento: ${scan.data?.progress || 0} vídeos encontrados.`}
          </p>
        )}
        {(scan.isError || start.isError || channels.isError || scan.data?.status === "failed") && (
          <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4">
            <p className="font-semibold text-[var(--foreground)]">Não foi possível concluir a varredura</p>
            <p className="mt-1 text-[var(--muted-foreground)]">
              Verifique se os cookies da conta ainda dão acesso a este canal no YouTube Studio e tente novamente.
            </p>
          </div>
        )}
        {scan.data?.status === "complete" && (
          <p role="status" className="text-[var(--secondary-foreground)]">
            {scan.data.progress} vídeos encontrados · {scan.data.rows.filter((row) => row.linked).length} importados.
          </p>
        )}
      </div>

      {Boolean(scan.data?.rows.length) && (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Buscar uploads
              <input
                className={fieldClass}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
            </label>
            <label className={labelClass}>
              Situação no Trackfy
              <select
                className={fieldClass}
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value);
                  setPage(1);
                }}
              >
                <option value="all">Todos</option>
                <option value="new">Não importados</option>
                <option value="linked">Importados</option>
              </select>
            </label>
          </div>

          <div className="mt-4 max-w-full overflow-x-auto rounded-xl border border-[var(--border)]">
            <table className="w-full text-left text-sm">
              <thead className="bg-[var(--card)] text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                <tr>
                  <th className="px-4 py-3">Vídeo</th>
                  <th className="px-4 py-3">Catálogo</th>
                  <th className="px-4 py-3">YouTube</th>
                  <th className="px-4 py-3">Trackfy</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td className="px-4 py-6 text-[var(--muted-foreground)]" colSpan={4}>
                      Nenhum upload encontrado.
                    </td>
                  </tr>
                )}
                {rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((row) => (
                  <tr key={row.videoId} className="border-t border-[var(--border)] align-top">
                    <td className="max-w-xs px-4 py-3 break-words">
                      <a className="underline" href={`https://studio.youtube.com/video/${row.videoId}/edit`} target="_blank" rel="noreferrer">
                        {row.title}
                      </a>
                      <div className="text-xs text-[var(--muted-foreground)]">
                        {row.videoId} · {row.duration}
                      </div>
                    </td>
                    <td className="max-w-xs px-4 py-3 break-words">
                      {row.catalogTitle || row.suggestion.title}
                      <div className="text-xs text-[var(--muted-foreground)]">
                        {row.suggestion.kind === "episode"
                          ? `S${row.suggestion.season}E${row.suggestion.episode}`
                          : row.suggestion.kind === "movie"
                            ? "Filme"
                            : "Identificando"}{" "}
                        {row.suggestion.year || ""}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {row.visibility}
                      <div className="text-xs text-[var(--muted-foreground)]">{row.restriction}</div>
                    </td>
                    <td className="px-4 py-3">{catalogStatus(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <nav className="mt-4 flex items-center justify-end gap-3 text-sm" aria-label="Paginação dos uploads">
              <button className="settings-save !mt-0" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Anterior
              </button>
              <span className="text-[var(--muted-foreground)]">
                Página {page} de {pages}
              </span>
              <button className="settings-save !mt-0" type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Próxima
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
