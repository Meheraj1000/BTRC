"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import type { BusLive, Overview } from "@/lib/types";
import { statusLabel } from "@/lib/statusLabel";
import { monitorSectionPath } from "@/lib/monitorDetailPath";
import { Badge, ErrorState, StatCard } from "./StatCard";
import { LiveMap } from "./map/LiveMap";

export type DashboardVariant = "admin" | "government" | "brta" | "police" | "owner";

type Activity = {
  alerts: Array<{ id: string; type: string; severity: string; message: string; registrationNo?: string | null; createdAt: string }>;
  complianceEvents: Array<{ id: string; registrationNo: string; routeCode?: string | null; fromStatus: string; toStatus: string; createdAt: string }>;
  audit: Array<{ id: string; action: string; entity?: string | null; actor?: string | null; createdAt: string }>;
};

function normalizeLive(row: Record<string, unknown>): BusLive {
  return {
    busId: String(row.busId ?? (row.bus as { id?: string } | undefined)?.id ?? ""),
    registrationNo: String(row.registrationNo ?? (row.bus as { registrationNo?: string } | undefined)?.registrationNo ?? ""),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    speed: Number(row.speed),
    heading: Number(row.heading ?? 0),
    timestamp: String(row.timestamp ?? ""),
    statusColor: (row.statusColor as BusLive["statusColor"]) ?? "GREEN",
    hasIssue: row.hasIssue === true,
    operationalStatus: row.operationalStatus ? String(row.operationalStatus) : undefined,
    source: String(row.source ?? "SIMULATION"),
    dataLabel: String(row.dataLabel ?? "SIMULATED"),
    trackingState: row.trackingState === "STALE" ? "STALE" : "ONLINE",
    complianceStatus: row.complianceStatus ? String(row.complianceStatus) : undefined,
    deviationM: row.deviationM == null ? undefined : Number(row.deviationM),
    routeId: row.routeId ? String(row.routeId) : undefined,
    routeName: row.routeName ? String(row.routeName) : undefined,
    allowedSpeed: row.allowedSpeed == null ? undefined : Number(row.allowedSpeed),
  };
}

export function DashboardView({
  showMap = true,
  variant = "admin",
}: {
  showMap?: boolean;
  variant?: DashboardVariant;
}) {
  const { user } = useAuth();
  const { t } = useI18n();
  const roles = user?.roles ?? [];
  const [overview, setOverview] = useState<Overview | null>(null);
  const [series, setSeries] = useState<{ dailyTrips: Array<{ day: string; trips: number }>; speedViolations: Array<{ day: string; count: number }> } | null>(null);
  const [buses, setBuses] = useState<BusLive[]>([]);
  const [pickedBusId, setPickedBusId] = useState<string | null>(null);
  const [routes, setRoutes] = useState<Array<{ id: string; name: string; polyline: Array<{ lat: number; lng: number }>; stops?: Array<{ name: string; latitude: number; longitude: number; sequence?: number }> }>>([]);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      api<Overview>("/analytics/overview"),
      api<{ dailyTrips: Array<{ day: string; trips: number }>; speedViolations: Array<{ day: string; count: number }> }>("/analytics/series"),
      api<{ items: Array<Record<string, unknown>> }>("/gps/live"),
      api<Array<{ id: string; name: string; polyline: Array<{ lat: number; lng: number }>; stops?: Array<{ name: string; latitude: number; longitude: number; sequence?: number }> }>>("/routes"),
      api<Activity>("/analytics/activity").catch(() => null),
    ])
      .then(([o, s, live, catalog, act]) => {
        setOverview(o);
        setSeries(s);
        setBuses((live.items ?? []).map(normalizeLive));
        setRoutes(Array.isArray(catalog) ? catalog : []);
        setActivity(act);
        setError("");
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    const socket = getSocket();
    const onLoc = (payload: Record<string, unknown>) => {
      const next = normalizeLive(payload);
      setBuses((prev) => [...prev.filter((b) => b.busId !== next.busId), next]);
    };
    const onRoute = (payload: Record<string, unknown>) => {
      setBuses((prev) => prev.map((b) => (
        b.busId === payload.busId
          ? { ...b, complianceStatus: String(payload.status ?? b.complianceStatus ?? ""), deviationM: payload.deviationM == null ? b.deviationM : Number(payload.deviationM) }
          : b
      )));
    };
    socket.on("bus:location", onLoc);
    socket.on("bus:location:ops", onLoc);
    socket.on("route:status", onRoute);
    return () => {
      socket.off("bus:location", onLoc);
      socket.off("bus:location:ops", onLoc);
      socket.off("route:status", onRoute);
    };
  }, []);

  const cards = overview?.cards ?? {};
  const showVerification = variant === "admin" || variant === "government" || variant === "brta" || variant === "owner";
  const showSos = variant === "admin" || variant === "government" || variant === "police";
  const showPassengers = variant === "admin" || variant === "government";
  const showAudit = variant === "admin" && roles.includes("SUPER_ADMIN");
  const count = (value: unknown) => (typeof value === "number" ? value : 0);
  const routeIssues = count(cards.vehiclesOffRoute) + count(cards.vehiclesDeviating);

  return (
    <div className="space-y-5">
      {error && <ErrorState message={error} />}
      <p className="text-xs text-[var(--text-muted)]">
        {t("GPS is SIMULATED. Route status is rule-based. Verification is MANUAL / SIMULATED.")}
      </p>
      <section>
        <h2 className="section-label mb-2">{t("Fleet")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Vehicles"
            value={cards.totalBuses ?? "—"}
            hint={
              <>
                {cards.activeBuses ?? 0} {t("active")}
              </>
            }
          />
          <StatCard
            label="Drivers"
            value={cards.totalDrivers ?? "—"}
            hint={
              <>
                {cards.activeDrivers ?? 0} {t("active")}
              </>
            }
          />
          {showPassengers && <StatCard label="Passengers" value={cards.totalPassengers ?? "—"} />}
          <StatCard label="Active routes" value={cards.activeRoutes ?? "—"} />
        </div>
      </section>
      <section>
        <h2 className="section-label mb-2">{t("Needs attention")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Inactive / offline"
            value={`${cards.inactiveBuses ?? 0} / ${cards.offlineBuses ?? 0}`}
            accent={count(cards.inactiveBuses) + count(cards.offlineBuses) > 0 ? "warn" : "brand"}
          />
          {showVerification && (
            <StatCard
              label="Pending verification"
              value={cards.pendingVehicleVerification ?? "—"}
              hint="Manual / simulated"
              accent={count(cards.pendingVehicleVerification) > 0 ? "warn" : "brand"}
            />
          )}
          {showVerification && (
            <StatCard
              label="Suspended vehicles"
              value={cards.suspendedVehicles ?? "—"}
              accent={count(cards.suspendedVehicles) > 0 ? "alert" : "brand"}
            />
          )}
          {showVerification && (
            <StatCard
              label="Pending licenses"
              value={cards.pendingLicense ?? "—"}
              accent={count(cards.pendingLicense) > 0 ? "warn" : "brand"}
            />
          )}
        </div>
      </section>
      <section>
        <h2 className="section-label mb-2">{t("Tracking")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard
            label="GPS online / stale"
            value={`${cards.vehiclesOnline ?? 0} / ${cards.vehiclesStale ?? 0}`}
            hint="SIMULATED GPS"
            accent={count(cards.vehiclesStale) > 0 ? "warn" : "brand"}
          />
          <StatCard label="On route" value={cards.vehiclesOnRoute ?? "—"} hint="Rule-based" />
          <StatCard
            label="Off route / deviating"
            value={`${cards.vehiclesOffRoute ?? 0} / ${cards.vehiclesDeviating ?? 0}`}
            hint="Rule-based"
            accent={routeIssues > 0 ? "alert" : "brand"}
          />
        </div>
      </section>
      <section>
        <h2 className="section-label mb-2">{t("Alerts")}</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Deviations today"
            value={cards.deviationsToday ?? cards.routeViolations ?? "—"}
            accent={count(cards.deviationsToday ?? cards.routeViolations) > 0 ? "warn" : "brand"}
          />
          <StatCard
            label="Overspeed today"
            value={cards.overspeedingAlerts ?? "—"}
            accent={count(cards.overspeedingAlerts) > 0 ? "warn" : "brand"}
          />
          {showSos && (
            <StatCard
              label="Open SOS"
              value={cards.openSos ?? cards.emergencyAlerts ?? "—"}
              accent={count(cards.openSos ?? cards.emergencyAlerts) > 0 ? "alert" : "brand"}
            />
          )}
          <StatCard
            label="Open complaints"
            value={cards.complaints ?? "—"}
            accent={count(cards.complaints) > 0 ? "warn" : "brand"}
          />
        </div>
      </section>

      {showMap && (
        <div id="live-monitoring-map">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold tracking-tight">{t("Live monitoring map")}</h2>
            <span className="text-xs text-[var(--text-muted)]">
              {t(
                "Bangladesh only · Vehicle logo = live GPS · Ring: green clear · red open issue · grey stale · SIMULATED GPS",
              )}
            </span>
          </div>
          <LiveMap
            buses={buses}
            routes={routes}
            activeBusId={pickedBusId}
            onSelect={setPickedBusId}
          />
        </div>
      )}

      <section className="monitor-launch" aria-label={t("Monitoring")}>
        <Link className="btn btn-primary" href={monitorSectionPath(variant, "vehicles")}>
          {t("Vehicle Monitoring")}
        </Link>
        <Link className="btn btn-primary" href={monitorSectionPath(variant, "drivers")}>
          {t("Driver Monitoring")}
        </Link>
        <Link className="btn btn-primary" href={monitorSectionPath(variant, "routes")}>
          {t("Route Overview")}
        </Link>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-4">
          <h3 className="font-display mb-3 text-base font-semibold tracking-tight">{t("Recent alerts / compliance")}</h3>
          {!activity?.alerts.length && !activity?.complianceEvents.length ? (
            <p className="text-sm text-slate-500">{t("No recent events.")}</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {(activity?.alerts ?? []).slice(0, 6).map((a) => (
                <li key={a.id}>
                  <Badge tone={a.severity === "HIGH" || a.severity === "CRITICAL" ? "red" : "yellow"}>{a.type}</Badge>
                  {" "}{a.registrationNo ?? ""} — {a.message}
                </li>
              ))}
              {(activity?.complianceEvents ?? []).slice(0, 4).map((e) => (
                <li key={e.id} className="text-slate-600">
                  {e.registrationNo} {e.routeCode ? `· ${e.routeCode}` : ""}: {t(statusLabel(e.fromStatus))} → {t(statusLabel(e.toStatus))}
                </li>
              ))}
            </ul>
          )}
        </section>
        {showAudit && (
          <section className="card p-4">
            <h3 className="font-display mb-3 text-base font-semibold tracking-tight">{t("Recent administrative activity")}</h3>
            {!activity?.audit.length ? <p className="text-sm text-slate-500">{t("No audit rows.")}</p> : (
              <ul className="space-y-2 text-sm">
                {activity.audit.map((row) => (
                  <li key={row.id}>
                    {row.action} {row.entity ? `· ${row.entity}` : ""} — {row.actor ?? t("system")}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <section className="card p-4">
          <h3 className="font-display mb-3 text-base font-semibold tracking-tight">{t("Daily trips (7 days)")}</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series?.dailyTrips ?? []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Area dataKey="trips" stroke="var(--brand-primary-active)" fill="var(--info-bg)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="card p-4">
          <h3 className="font-display mb-3 text-base font-semibold tracking-tight">{t("Speed violations")}</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series?.speedViolations ?? []}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Area dataKey="count" stroke="var(--warning)" fill="var(--warning-bg)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
      <p className="text-xs text-slate-500">{overview?.dataLabel}</p>
    </div>
  );
}
