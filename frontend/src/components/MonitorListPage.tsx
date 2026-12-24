"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { MonitorItemDetail, type MonitorDetailKind } from "@/components/MonitorItemDetailPage";
import { Badge, EmptyState, ErrorState } from "@/components/StatCard";
import { api } from "@/lib/api";
import { busHasIssue, vehicleRowHasIssue } from "@/lib/busIssue";
import { useI18n } from "@/lib/i18n";
import { statusLabel } from "@/lib/statusLabel";
import type { BusLive, RoleCode } from "@/lib/types";

export type MonitorListKind = "vehicles" | "drivers" | "routes";

type VehicleRow = {
  id: string;
  registrationNo: string;
  vehicleType?: string;
  operationalStatus?: string;
  trackingState?: string;
  complianceStatus?: string | null;
  company?: { name?: string | null } | null;
  route?: { name?: string; code?: string } | null;
  driver?: { name?: string | null } | null;
  latestLoc?: { timestamp?: string; speed?: number } | null;
};

type DriverRow = {
  id: string;
  fullName?: string | null;
  licenseStatus?: string;
  status?: string;
  company?: { name?: string | null } | null;
  buses?: Array<{ registrationNo: string }>;
};

type RouteRow = {
  id: string;
  code: string;
  name: string;
  startName: string;
  endName: string;
  status: string;
  assignedVehicleCount?: number;
};

type PageResult<T> = { items?: T[]; total?: number };

function tone(status?: string | null): "green" | "yellow" | "red" | "slate" {
  if (!status) return "slate";
  if (["ACTIVE", "ONLINE", "ON_ROUTE", "VALID", "FIT"].includes(status)) return "green";
  if (["PENDING", "NEAR_ROUTE", "DEVIATING", "MAINTENANCE", "YELLOW"].includes(status)) return "yellow";
  if (["OFF_ROUTE", "STALE", "SUSPENDED", "OFFLINE", "EXPIRED", "INACTIVE"].includes(status)) return "red";
  return "slate";
}

function fmtWhen(value?: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString();
}

function prettyType(value?: string | null) {
  if (!value) return "—";
  return value.replaceAll("_", " ");
}

function labelOf(value?: string | null) {
  return value ? statusLabel(value) : "—";
}

function MonitorMark({ kind }: { kind: "bus" | "driver" | "route" }) {
  return (
    <span className="monitor-item-mark" aria-hidden>
      {kind === "bus" ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="4" y="4" width="16" height="13" rx="2.5" />
          <path d="M4 12h16M8 17v2M16 17v2M7.5 8.5h.01M16.5 8.5h.01" />
        </svg>
      ) : kind === "driver" ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="8" r="3.2" />
          <path d="M5.5 19c1.2-3.2 3.4-4.8 6.5-4.8s5.3 1.6 6.5 4.8" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="6.5" cy="7" r="2.2" />
          <circle cx="17.5" cy="17" r="2.2" />
          <path d="M8.4 8.4 15.6 15.6" />
        </svg>
      )}
    </span>
  );
}

async function loadEveryPage<T>(path: string, params: URLSearchParams) {
  const pageSize = 100;
  const items: T[] = [];
  let page = 1;
  let total = 0;
  do {
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    const result = await api<PageResult<T>>(`${path}?${params.toString()}`);
    const batch = result.items ?? [];
    items.push(...batch);
    total = result.total ?? items.length;
    if (!batch.length) break;
    page += 1;
  } while (items.length < total && page <= 50);
  return items;
}

export function MonitorListPage({
  allow,
  title,
  kind,
  backHref,
  hideOperator = false,
}: {
  allow: RoleCode[];
  title: string;
  kind: MonitorListKind;
  backHref: string;
  hideOperator?: boolean;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<{ kind: MonitorDetailKind; id: string; title: string } | null>(null);
  const [vehicleQ, setVehicleQ] = useState("");
  const [vehicleQDebounced, setVehicleQDebounced] = useState("");
  const [vehicleStatus, setVehicleStatus] = useState("");
  const [driverStatus, setDriverStatus] = useState("");
  const [routeQ, setRouteQ] = useState("");
  const [vehicles, setVehicles] = useState<VehicleRow[]>([]);
  const [drivers, setDrivers] = useState<DriverRow[]>([]);
  const [routes, setRoutes] = useState<RouteRow[]>([]);
  const [issueIds, setIssueIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => setVehicleQDebounced(vehicleQ), 300);
    return () => window.clearTimeout(timer);
  }, [vehicleQ]);

  useEffect(() => {
    if (!selected) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [selected]);

  const queryKey = useMemo(
    () => `${kind}|${vehicleQDebounced}|${vehicleStatus}|${driverStatus}|${routeQ}`,
    [kind, vehicleQDebounced, vehicleStatus, driverStatus, routeQ],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const run = async () => {
      if (kind === "vehicles") {
        const params = new URLSearchParams({ sortBy: "registrationNo" });
        if (vehicleQDebounced.trim()) params.set("q", vehicleQDebounced.trim());
        if (vehicleStatus) params.set("operationalStatus", vehicleStatus);
        const [rows, live] = await Promise.all([
          loadEveryPage<VehicleRow>("/buses", params),
          api<{ items: Array<Record<string, unknown>> }>("/gps/live").catch(() => ({ items: [] })),
        ]);
        if (cancelled) return;
        const liveRows = (live.items ?? []).map((row) => ({
          busId: String(row.busId ?? ""),
          hasIssue: row.hasIssue === true,
          complianceStatus: row.complianceStatus ? String(row.complianceStatus) : undefined,
          statusColor: row.statusColor ? String(row.statusColor) : undefined,
          operationalStatus: row.operationalStatus ? String(row.operationalStatus) : undefined,
        })) as BusLive[];
        setVehicles(rows);
        setIssueIds(new Set(liveRows.filter((bus) => busHasIssue(bus)).map((bus) => bus.busId)));
      } else if (kind === "drivers") {
        const params = new URLSearchParams();
        if (["PENDING", "VALID", "EXPIRED"].includes(driverStatus)) params.set("licenseStatus", driverStatus);
        else if (driverStatus) params.set("status", driverStatus);
        const rows = await loadEveryPage<DriverRow>("/drivers", params);
        if (cancelled) return;
        setDrivers(rows);
      } else {
        const params = new URLSearchParams();
        if (routeQ.trim()) params.set("q", routeQ.trim());
        const rows = await loadEveryPage<RouteRow>("/routes", params);
        if (cancelled) return;
        setRoutes(rows);
      }
      if (!cancelled) setError("");
    };
    run()
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey, kind, vehicleQDebounced, vehicleStatus, driverStatus, routeQ]);

  return (
    <AppShell allow={allow} title={title}>
      <div className="space-y-4">
        <Link className="btn btn-ghost" href={backHref}>
          {t("Back to dashboard")}
        </Link>
        <p className="text-xs text-[var(--text-muted)]">
          {t("GPS is SIMULATED. Route status is rule-based. Verification is MANUAL / SIMULATED.")}
        </p>
        {error && <ErrorState message={error} />}

        {kind === "vehicles" && (
          <section className="monitor-board">
            <div className="toolbar">
              <input
                className="input"
                aria-label={t("Search vehicles")}
                placeholder={t("Search registration")}
                value={vehicleQ}
                onChange={(e) => setVehicleQ(e.target.value)}
              />
              <select
                className="input"
                aria-label={t("Filter vehicle status")}
                value={vehicleStatus}
                onChange={(e) => setVehicleStatus(e.target.value)}
              >
                <option value="">{t("All statuses")}</option>
                <option value="ACTIVE">{t(statusLabel("ACTIVE"))}</option>
                <option value="INACTIVE">{t(statusLabel("INACTIVE"))}</option>
                <option value="MAINTENANCE">{t(statusLabel("MAINTENANCE"))}</option>
                <option value="OFFLINE">{t(statusLabel("OFFLINE"))}</option>
              </select>
            </div>
            {loading ? (
              <p className="text-sm text-slate-500">{t("Loading…")}</p>
            ) : !vehicles.length ? (
              <EmptyState title="No vehicles" body="No vehicles match the current filters." />
            ) : (
              <div className="monitor-items">
                {vehicles.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className={`monitor-item${vehicleRowHasIssue(v, issueIds) ? " is-issue" : ""}`}
                    onClick={() => setSelected({ kind: "bus", id: v.id, title: "Vehicle details" })}
                  >
                    <MonitorMark kind="bus" />
                    <span className="monitor-item-main">
                      <span className="monitor-item-title">{v.registrationNo}</span>
                      <span className="monitor-item-meta">
                        {t(prettyType(v.vehicleType))}
                        {!hideOperator ? ` · ${v.company?.name ?? "—"}` : ""}
                      </span>
                      <span className="monitor-item-meta">
                        {v.driver?.name ?? "—"} · {v.route?.code ?? v.route?.name ?? "—"}
                      </span>
                      <span className="cell-stack">
                        <Badge tone={tone(v.operationalStatus)}>{t(labelOf(v.operationalStatus))}</Badge>
                        <Badge tone={tone(v.trackingState)}>{t(labelOf(v.trackingState))}</Badge>
                        <Badge tone={tone(v.complianceStatus)}>{t(labelOf(v.complianceStatus))}</Badge>
                      </span>
                    </span>
                    <span className="monitor-item-side">
                      <span className="monitor-item-speed">
                        {v.latestLoc?.speed == null ? "—" : `${Number(v.latestLoc.speed).toFixed(1)} km/h`}
                      </span>
                      <span className="monitor-item-meta">{fmtWhen(v.latestLoc?.timestamp)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {!loading && <p className="text-xs text-slate-500">{vehicles.length} {t("records")}</p>}
          </section>
        )}

        {kind === "drivers" && (
          <section className="monitor-board">
            <select
              className="input w-full sm:w-56"
              aria-label={t("Filter drivers")}
              value={driverStatus}
              onChange={(e) => setDriverStatus(e.target.value)}
            >
              <option value="">{t("All drivers")}</option>
              <option value="ACTIVE">{t("Active")}</option>
              <option value="INACTIVE">{t("Inactive")}</option>
              <option value="SUSPENDED">{t("Suspended")}</option>
              <option value="PENDING">{t("Pending license")}</option>
              <option value="VALID">{t("Verified license")}</option>
              <option value="EXPIRED">{t("Expired license")}</option>
            </select>
            {loading ? (
              <p className="text-sm text-slate-500">{t("Loading…")}</p>
            ) : !drivers.length ? (
              <EmptyState title="No drivers" body="No drivers match the current filters." />
            ) : (
              <div className="monitor-items">
                {drivers.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className="monitor-item"
                    onClick={() => setSelected({ kind: "driver", id: d.id, title: "Driver details" })}
                  >
                    <MonitorMark kind="driver" />
                    <span className="monitor-item-main">
                      <span className="monitor-item-title">{d.fullName ?? "—"}</span>
                      <span className="monitor-item-meta">
                        {!hideOperator ? `${d.company?.name ?? "—"} · ` : ""}
                        {d.buses?.[0]?.registrationNo ?? t("No vehicle assigned")}
                      </span>
                      <span className="cell-stack">
                        <Badge tone={tone(d.licenseStatus)}>{t(labelOf(d.licenseStatus))}</Badge>
                        <Badge tone={tone(d.status)}>{t(labelOf(d.status))}</Badge>
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {!loading && <p className="text-xs text-slate-500">{drivers.length} {t("records")}</p>}
          </section>
        )}

        {kind === "routes" && (
          <section className="monitor-board">
            <input
              className="input w-full sm:w-64"
              aria-label={t("Search routes")}
              placeholder={t("Search code or name")}
              value={routeQ}
              onChange={(e) => setRouteQ(e.target.value)}
            />
            {loading ? (
              <p className="text-sm text-slate-500">{t("Loading…")}</p>
            ) : !routes.length ? (
              <EmptyState title="No routes" body="No routes are available for this view." />
            ) : (
              <div className="monitor-items">
                {routes.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className="monitor-item"
                    onClick={() => setSelected({ kind: "route", id: r.id, title: "Route details" })}
                  >
                    <MonitorMark kind="route" />
                    <span className="monitor-item-main">
                      <span className="monitor-item-title">{r.code}</span>
                      <span className="monitor-item-meta">{r.name}</span>
                      <span className="monitor-item-meta">{r.startName} → {r.endName}</span>
                      <span className="cell-stack">
                        <Badge tone={tone(r.status)}>{t(labelOf(r.status))}</Badge>
                      </span>
                    </span>
                    <span className="monitor-item-side">
                      <span className="monitor-item-speed">{r.assignedVehicleCount ?? 0}</span>
                      <span className="monitor-item-meta">{t("Vehicles")}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {!loading && <p className="text-xs text-slate-500">{routes.length} {t("records")}</p>}
          </section>
        )}
      </div>
      {selected ? (
        <div className="detail-modal" role="dialog" aria-modal="true" aria-label={t(selected.title)}>
          <button type="button" className="detail-modal-backdrop" aria-label={t("Close")} onClick={() => setSelected(null)} />
          <div className="detail-modal-panel">
            <div className="detail-modal-head">
              <button type="button" className="btn btn-ghost ml-auto" onClick={() => setSelected(null)}>
                {t("Close")}
              </button>
            </div>
            <MonitorItemDetail kind={selected.kind} id={selected.id} title={selected.title} />
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
