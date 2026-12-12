"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { CctvFeed, type CameraView } from "@/components/CctvFeed";
import { LiveMap } from "@/components/map/LiveMap";
import { Badge, EmptyState, ErrorState } from "@/components/StatCard";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { assignedPlaces } from "@/lib/geo/places";
import { useI18n } from "@/lib/i18n";
import { CATEGORY_LABEL, formatBytes, mediaFileUrl, type MediaItem } from "@/lib/media";
import { getSocket } from "@/lib/socket";
import type { RoleCode } from "@/lib/types";
import { LiveViewer } from "./LiveViewer";

type Detail = MediaItem & {
  fileUrl: string | null;
  nearbyCameras: Array<CameraView & { distanceM: number | null }>;
};

type ListResponse = { items: MediaItem[]; total: number; page: number; pageSize: number; live: MediaItem[] };

const STATUS_WORD: Record<MediaItem["status"], string> = {
  LIVE: "Live now",
  RECEIVING: "Uploading",
  READY: "Needs review",
  REVIEWED: "Reviewed",
  DISMISSED: "Dismissed",
};

function tone(status: MediaItem["status"]) {
  if (status === "LIVE") return "red" as const;
  if (status === "READY") return "yellow" as const;
  if (status === "REVIEWED") return "green" as const;
  return "slate" as const;
}

function kindWord(item: MediaItem) {
  if (item.kind === "LIVE") return "Live video";
  return item.mimeType.startsWith("image/") ? "Uploaded photo" : "Uploaded video";
}

function when(value: string | null) {
  return value ? new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", hour12: false }) : "—";
}

export function MediaDesk({ allow, title }: { allow: RoleCode[]; title: string }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const places = useMemo(() => assignedPlaces(user), [user]);
  const [data, setData] = useState<ListResponse | null>(null);
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Detail | null>(null);
  const [recordingKey, setRecordingKey] = useState(0);
  const [reviewNote, setReviewNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState("");
  const detailRef = useRef<HTMLElement>(null);
  const selectedId = selected?.id;

  const query = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), pageSize: "15" });
    if (status) params.set("status", status);
    if (kind) params.set("kind", kind);
    return `?${params.toString()}`;
  }, [kind, page, status]);

  const load = useCallback(() => {
    api<ListResponse>(`/media${query}`)
      .then((next) => {
        setData(next);
        setError("");
      })
      .catch((err: Error) => setError(err.message));
  }, [query]);

  const open = useCallback(async (id: string) => {
    try {
      const detail = await api<Detail>(`/media/${id}`);
      setSelected(detail);
      setReviewNote(detail.reviewNote ?? "");
      setRecordingKey((value) => value + 1);
      setError("");
      requestAnimationFrame(() => detailRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 20_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    const socket = getSocket();
    const onNew = (item: MediaItem) => {
      load();
      if (item.status === "LIVE") setFlash(`${t("Live video started")}${item.bus ? ` · ${item.bus.registrationNo}` : ""}${item.city ? ` · ${item.city}` : ""}`);
    };
    const onUpdate = (item: MediaItem) => {
      load();
      if (item.id === selectedId) {
        setSelected((prev) => (prev ? { ...prev, ...item } : prev));
        setRecordingKey((value) => value + 1);
      }
    };
    socket.on("media:new", onNew);
    socket.on("media:update", onUpdate);
    return () => {
      socket.off("media:new", onNew);
      socket.off("media:update", onUpdate);
    };
  }, [load, selectedId, t]);

  async function refreshDetail() {
    if (selected) await open(selected.id);
  }

  async function review(next: "REVIEWED" | "DISMISSED") {
    if (!selected) return;
    setSaving(true);
    try {
      const item = await api<MediaItem>(`/media/${selected.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next, ...(reviewNote.trim() ? { note: reviewNote.trim() } : {}) }),
      });
      setSelected((prev) => (prev ? { ...prev, ...item } : prev));
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setSaving(false);
    }
  }

  const recording = selected ? mediaFileUrl(selected.fileUrl) : null;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <AppShell allow={allow} title={title}>
      <div className="space-y-4">
        {error && <ErrorState message={error} />}
        <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm">
          {t("Video sent from passengers' phones, live or uploaded. Every video is saved on the server as it arrives, so it can be reviewed even if the phone goes offline.")}
        </p>
        {places && (
          <p className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm">
            <span className="font-semibold">{t("Your assigned place")}: </span>
            {places.length ? `${places.join(", ")}. ${t("Videos from other places stay hidden.")}` : t("This police account has no assigned place yet, so no videos are shown.")}
          </p>
        )}
        {flash && (
          <button type="button" className="w-full rounded-xl bg-[var(--error)] px-3 py-2 text-left text-sm font-semibold text-white" onClick={() => setFlash("")}>
            {flash}
          </button>
        )}

        <section className="card space-y-3 p-3 sm:p-4">
          <h2 className="font-display text-lg font-semibold">{t("Live now")}</h2>
          {!data?.live.length ? (
            <p className="text-sm text-[var(--text-muted)]">{t("No one is streaming right now.")}</p>
          ) : (
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {data.live.map((item) => (
                <article key={item.id} className="rounded-xl border border-[var(--error)] p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{item.bus?.registrationNo ?? t("No bus linked")}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {t(CATEGORY_LABEL[item.category] ?? item.category)} · {item.city ?? t("Place unknown")} · {when(item.startedAt)}
                      </p>
                    </div>
                    <Badge tone="red">{item.publisherOnline ? "Live now" : "Reconnecting"}</Badge>
                  </div>
                  <button type="button" className="btn btn-danger mt-2 w-full" onClick={() => void open(item.id)}>{t("Watch live")}</button>
                </article>
              ))}
            </div>
          )}
        </section>

        {selected && (
          <section ref={detailRef} className="card space-y-4 p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold">{selected.reference}</h2>
                <p className="text-sm text-[var(--text-muted)]">
                  {t(kindWord(selected))} · {t(selected.origin === "QR_SCAN" ? "Started from a bus QR code" : "Sent without a QR code")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={tone(selected.status)}>{STATUS_WORD[selected.status]}</Badge>
                <button type="button" className="btn btn-ghost" onClick={() => void refreshDetail()} aria-label={t("Refresh")}>
                  <RefreshCw className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>{t("Close")}</button>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-3">
                {selected.status === "LIVE" && (
                  <LiveViewer key={selected.id} mediaId={selected.id} onEnded={() => void refreshDetail()} />
                )}
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold">
                    {selected.status === "LIVE" ? t("Recording so far") : t("Saved recording")}
                  </h3>
                  {!recording ? (
                    <p className="text-sm text-[var(--text-muted)]">{t("Nothing has been saved yet.")}</p>
                  ) : selected.mimeType.startsWith("image/") ? (
                    <img src={recording} alt={selected.reference} className="max-h-96 w-full rounded-xl bg-[var(--ink-950)] object-contain" />
                  ) : (
                    <video key={recordingKey} src={recording} controls playsInline preload="metadata" className="aspect-video w-full rounded-xl bg-black" />
                  )}
                  {recording && (
                    <a className="text-xs underline" href={recording} download={`${selected.reference}`}>{t("Download")}</a>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <div><dt className="text-xs text-[var(--text-muted)]">{t("Bus")}</dt><dd>{selected.bus ? `${selected.bus.registrationNo}${selected.bus.routeCode ? ` · ${selected.bus.routeCode}` : ""}` : "—"}</dd></div>
                  <div><dt className="text-xs text-[var(--text-muted)]">{t("Operator")}</dt><dd>{selected.bus?.company ?? "—"}</dd></div>
                  <div><dt className="text-xs text-[var(--text-muted)]">{t("Category")}</dt><dd>{t(CATEGORY_LABEL[selected.category] ?? selected.category)}</dd></div>
                  <div><dt className="text-xs text-[var(--text-muted)]">{t("Sent by")}</dt><dd>{selected.anonymous ? t("Anonymous (bus QR scan)") : selected.reporterName ?? "—"}</dd></div>
                  <div><dt className="text-xs text-[var(--text-muted)]">{t("Place")}</dt><dd>{selected.city ?? "—"}</dd></div>
                  <div><dt className="text-xs text-[var(--text-muted)]">{t("Started")}</dt><dd>{when(selected.startedAt)}</dd></div>
                  <div><dt className="text-xs text-[var(--text-muted)]">{t("Ended")}</dt><dd>{when(selected.endedAt)}</dd></div>
                  <div><dt className="text-xs text-[var(--text-muted)]">{t("Size")}</dt><dd>{formatBytes(selected.sizeBytes)}</dd></div>
                  {selected.note && <div className="sm:col-span-2"><dt className="text-xs text-[var(--text-muted)]">{t("Details")}</dt><dd>{selected.note}</dd></div>}
                </dl>
                {selected.latitude != null && selected.longitude != null && (
                  <LiveMap buses={[]} sosLocation={{ lat: selected.latitude, lng: selected.longitude, label: selected.reference }} />
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">{t("Nearest street cameras")}</h3>
              {selected.nearbyCameras.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)]">{t("No street camera is registered near this place.")}</p>
              ) : (
                <div className="grid gap-3 md:grid-cols-3">
                  {selected.nearbyCameras.map((camera) => (
                    <div key={camera.id} className="space-y-1">
                      <CctvFeed camera={camera} />
                      <p className="text-xs">
                        <span className="font-semibold">{camera.name}</span> · {camera.area}
                        {camera.distanceM != null ? ` · ${camera.distanceM < 1000 ? `${camera.distanceM} m` : `${(camera.distanceM / 1000).toFixed(1)} km`}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {selected.status !== "LIVE" && selected.status !== "RECEIVING" && (
              <div className="space-y-2 border-t border-[var(--border)] pt-3">
                <label className="block text-sm font-medium" htmlFor="media-review-note">{t("Review note")}</label>
                <textarea
                  id="media-review-note"
                  className="input min-h-20"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  maxLength={1000}
                  placeholder={t("What was seen, and what action was taken")}
                />
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void review("REVIEWED")}>{t("Mark reviewed")}</button>
                  <button type="button" className="btn btn-ghost" disabled={saving} onClick={() => void review("DISMISSED")}>{t("Dismiss")}</button>
                </div>
                {selected.reviewedAt && <p className="text-xs text-[var(--text-muted)]">{t("Last reviewed")} {when(selected.reviewedAt)}</p>}
              </div>
            )}
          </section>
        )}

        <section className="card space-y-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 className="font-display text-lg font-semibold">{t("All videos")}</h2>
            <div className="flex flex-wrap gap-2">
              <select className="input sm:w-44" aria-label={t("Status")} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
                <option value="">{t("All statuses")}</option>
                {(Object.keys(STATUS_WORD) as MediaItem["status"][]).map((value) => (
                  <option key={value} value={value}>{t(STATUS_WORD[value])}</option>
                ))}
              </select>
              <select className="input sm:w-40" aria-label={t("Type")} value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
                <option value="">{t("Live and uploaded")}</option>
                <option value="LIVE">{t("Live video")}</option>
                <option value="UPLOAD">{t("Uploaded video")}</option>
              </select>
            </div>
          </div>
          {!data ? (
            <p className="text-sm text-[var(--text-muted)]">{t("Loading…")}</p>
          ) : data.items.length === 0 ? (
            <EmptyState title="Citizen video" body="No videos match this view." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-[var(--text-muted)]">
                    <th className="py-2 pr-3">{t("Reference")}</th>
                    <th className="py-2 pr-3">{t("Bus")}</th>
                    <th className="py-2 pr-3">{t("Category")}</th>
                    <th className="py-2 pr-3">{t("Place")}</th>
                    <th className="py-2 pr-3">{t("Received")}</th>
                    <th className="py-2 pr-3">{t("Status")}</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id} className="border-t border-[var(--border)]">
                      <td className="py-2 pr-3 font-medium">
                        {item.reference}
                        <span className="block text-xs font-normal text-[var(--text-muted)]">{t(kindWord(item))} · {formatBytes(item.sizeBytes)}</span>
                      </td>
                      <td className="py-2 pr-3">{item.bus?.registrationNo ?? "—"}</td>
                      <td className="py-2 pr-3">{t(CATEGORY_LABEL[item.category] ?? item.category)}</td>
                      <td className="py-2 pr-3">{item.city ?? "—"}</td>
                      <td className="py-2 pr-3">{when(item.createdAt)}</td>
                      <td className="py-2 pr-3"><Badge tone={tone(item.status)}>{STATUS_WORD[item.status]}</Badge></td>
                      <td className="py-2 text-right">
                        <button type="button" className="btn btn-primary" onClick={() => void open(item.id)}>{t("Open")}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 text-sm">
              <button type="button" className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>{t("Previous")}</button>
              <span>{page} / {pages}</span>
              <button type="button" className="btn btn-ghost" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}>{t("Next")}</button>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
