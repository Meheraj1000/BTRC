"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { LiveMap } from "@/components/map/LiveMap";
import { Badge, ErrorState } from "@/components/StatCard";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { getSocket } from "@/lib/socket";
import { statusLabel } from "@/lib/statusLabel";
import type { BusLive, RoleCode } from "@/lib/types";

export type MonitorDetailKind = "bus" | "driver" | "route";

type BusDetail = {
  id: string;
  registrationNo: string;
  vehicleType?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  capacity?: number | null;
  yearOfManufacture?: number | null;
  operationalStatus?: string | null;
  fitnessStatus?: string | null;
  registrationStatus?: string | null;
  insuranceStatus?: string | null;
  trackingState?: string | null;
  complianceStatus?: string | null;
  verificationLabel?: string | null;
  company?: { name?: string | null } | null;
  route?: {
    name?: string | null;
    code?: string | null;
    startName?: string | null;
    endName?: string | null;
    allowedSpeed?: number | null;
  } | null;
  driver?: { name?: string | null } | null;
  latestLoc?: {
    latitude: number;
    longitude: number;
    speed: number;
    timestamp: string;
    source?: string | null;
  } | null;
};

type DriverDetail = {
  id: string;
  fullName?: string | null;
  licenseNumber?: string | null;
  licenseStatus?: string | null;
  licenseExpiry?: string | null;
  licenseValidity?: string | null;
  status?: string | null;
  registrationStatus?: string | null;
  experienceYears?: number | null;
  verificationLabel?: string | null;
  dutyEligible?: boolean;
  phone?: string | null;
  email?: string | null;
  company?: { name?: string | null } | null;
  buses?: Array<{ id: string; registrationNo: string }>;
};

type RouteDetail = {
  id: string;
  code: string;
  name: string;
  startName: string;
  endName: string;
  city?: string | null;
  allowedSpeed?: number | null;
  status?: string | null;
  isDemo?: boolean;
  assignedVehicleCount?: number;
  company?: { name?: string | null } | null;
  polyline?: Array<{ lat: number; lng: number }>;
  stops?: Array<{ id?: string; name: string; sequence: number; dwellSeconds?: number; latitude?: number; longitude?: number }>;
  buses?: Array<{ id: string; registrationNo: string; operationalStatus?: string | null }>;
};

function liveFromBus(bus: BusDetail): BusLive | null {
  if (!bus.latestLoc) return null;
  return {
    busId: bus.id,
    registrationNo: bus.registrationNo,
    latitude: Number(bus.latestLoc.latitude),
    longitude: Number(bus.latestLoc.longitude),
    speed: Number(bus.latestLoc.speed),
    heading: 0,
    timestamp: bus.latestLoc.timestamp,
    statusColor: "GREEN",
    operationalStatus: bus.operationalStatus ?? undefined,
    source: bus.latestLoc.source ?? "SIMULATION",
    dataLabel: "SIMULATED",
    trackingState: bus.trackingState === "STALE" ? "STALE" : "ONLINE",
    complianceStatus: bus.complianceStatus ?? undefined,
    routeName: bus.route?.name ?? undefined,
    allowedSpeed: bus.route?.allowedSpeed ?? undefined,
  };
}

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
    routeId: row.routeId ? String(row.routeId) : undefined,
    routeName: row.routeName ? String(row.routeName) : undefined,
    allowedSpeed: row.allowedSpeed == null ? undefined : Number(row.allowedSpeed),
  };
}

function tone(status?: string | null): "green" | "yellow" | "red" | "slate" {
  if (!status) return "slate";
  if (["ACTIVE", "ONLINE", "ON_ROUTE", "VALID", "FIT", "APPROVED"].includes(status)) return "green";
  if (["PENDING", "NEAR_ROUTE", "DEVIATING", "MAINTENANCE", "YELLOW"].includes(status)) return "yellow";
  if (["OFF_ROUTE", "STALE", "SUSPENDED", "OFFLINE", "EXPIRED", "INACTIVE", "UNFIT", "REJECTED"].includes(status)) return "red";
  return "slate";
}

function when(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="detail-field">
      <div className="detail-field-label">{label}</div>
      <div className="detail-field-value">{value ?? "—"}</div>
    </div>
  );
}

function StatusBadge({ value }: { value?: string | null }) {
  const { t } = useI18n();
  if (!value) return <>—</>;
  return <Badge tone={tone(value)}>{t(statusLabel(value))}</Badge>;
}

export function MonitorItemDetail({
  kind,
  id,
  title,
}: {
  kind: MonitorDetailKind;
  id: string;
  title: string;
}) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [bus, setBus] = useState<BusDetail | null>(null);
  const [driver, setDriver] = useState<DriverDetail | null>(null);
  const [route, setRoute] = useState<RouteDetail | null>(null);
  const [mapBuses, setMapBuses] = useState<BusLive[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setBus(null);
    setDriver(null);
    setRoute(null);
    setMapBuses([]);
    const path = kind === "bus" ? `/buses/${id}` : kind === "driver" ? `/drivers/${id}` : `/routes/${id}`;
    api<BusDetail | DriverDetail | RouteDetail>(path)
      .then(async (row) => {
        if (cancelled) return;
        if (kind === "bus") {
          const next = row as BusDetail;
          setBus(next);
          const live = liveFromBus(next);
          setMapBuses(live ? [live] : []);
          return;
        }
        if (kind === "driver") {
          const next = row as DriverDetail;
          setDriver(next);
          const loaded = await Promise.all(
            (next.buses ?? []).map((item) => api<BusDetail>(`/buses/${item.id}`).catch(() => null)),
          );
          if (cancelled) return;
          const found = loaded.filter((item): item is BusDetail => item != null);
          setMapBuses(found.map(liveFromBus).filter((item): item is BusLive => item != null));
          return;
        }
        const next = row as RouteDetail;
        setRoute(next);
        const live = await api<{ items: Array<Record<string, unknown>> }>("/gps/live").catch(() => ({ items: [] }));
        if (cancelled) return;
        const assigned = new Set((next.buses ?? []).map((item) => item.id));
        setMapBuses((live.items ?? []).map(normalizeLive).filter((item) => assigned.has(item.busId)));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Unable to load details");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, kind]);

  useEffect(() => {
    const socket = getSocket();
    const onLoc = (payload: Record<string, unknown>) => {
      const next = normalizeLive(payload);
      setMapBuses((prev) => {
        if (!prev.some((item) => item.busId === next.busId) && kind !== "route") return prev;
        if (kind === "route" && route && !(route.buses ?? []).some((item) => item.id === next.busId)) return prev;
        return [...prev.filter((item) => item.busId !== next.busId), next];
      });
      setBus((prev) => (
        prev && prev.id === next.busId
          ? {
              ...prev,
              latestLoc: {
                latitude: next.latitude,
                longitude: next.longitude,
                speed: next.speed,
                timestamp: next.timestamp,
                source: next.source,
              },
              trackingState: next.trackingState ?? prev.trackingState,
            }
          : prev
      ));
    };
    socket.on("bus:location", onLoc);
    socket.on("bus:location:ops", onLoc);
    return () => {
      socket.off("bus:location", onLoc);
      socket.off("bus:location:ops", onLoc);
    };
  }, [kind, route]);

  const heading =
    bus?.registrationNo ?? driver?.fullName ?? (route ? `${route.code} · ${route.name}` : t(title));

  return (
      <section>
        <div className="section-label">{t(title)}</div>
        <h2 className="font-display mt-1 text-2xl font-semibold tracking-tight">{heading}</h2>

        {loading ? <p className="mt-4 text-sm text-[var(--text-muted)]">{t("Loading details…")}</p> : null}
        {error ? <div className="mt-4"><ErrorState message={error} /></div> : null}

        {bus ? (
          <div className="detail-body mt-4">
            <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <StatusBadge value={bus.operationalStatus} />
              <StatusBadge value={bus.trackingState} />
              <StatusBadge value={bus.complianceStatus} />
            </div>
            <div className="detail-grid">
              <Field label={t("Registration")} value={bus.registrationNo} />
              <Field label={t("Type")} value={bus.vehicleType ? t(bus.vehicleType.replaceAll("_", " ")) : "—"} />
              <Field label={t("Operator")} value={bus.company?.name ?? "—"} />
              <Field label={t("Driver")} value={bus.driver?.name ?? "—"} />
              <Field
                label={t("Route")}
                value={bus.route ? `${bus.route.code ? `${bus.route.code} · ` : ""}${bus.route.name ?? "—"}` : "—"}
              />
              <Field
                label={t("Origin → Destination")}
                value={bus.route ? `${bus.route.startName ?? "—"} → ${bus.route.endName ?? "—"}` : "—"}
              />
              <Field label={t("Capacity")} value={bus.capacity != null ? String(bus.capacity) : "—"} />
              <Field
                label={t("Make and model")}
                value={[bus.manufacturer, bus.model, bus.yearOfManufacture].filter(Boolean).join(" · ") || "—"}
              />
              <Field label={t("Fitness")} value={<StatusBadge value={bus.fitnessStatus} />} />
              <Field label={t("Registration status")} value={<StatusBadge value={bus.registrationStatus} />} />
              <Field label={t("Insurance")} value={<StatusBadge value={bus.insuranceStatus} />} />
              <Field
                label={t("Speed limit")}
                value={bus.route?.allowedSpeed != null ? `${bus.route.allowedSpeed} km/h` : "—"}
              />
              <Field label={t("Speed")} value={bus.latestLoc ? `${Number(bus.latestLoc.speed).toFixed(1)} km/h` : "—"} />
              <Field label={t("Last update")} value={when(bus.latestLoc?.timestamp)} />
              <Field
                label={t("Current location")}
                value={
                  bus.latestLoc
                    ? `${Number(bus.latestLoc.latitude).toFixed(5)}, ${Number(bus.latestLoc.longitude).toFixed(5)}`
                    : t("No current location")
                }
              />
              <Field
                label={t("GPS source")}
                value={bus.latestLoc?.source === "SIMULATION" || !bus.latestLoc?.source ? t("SIMULATED") : bus.latestLoc.source}
              />
            </div>
            </div>
            <div className="detail-map">
              <div className="detail-field-label mb-2">{t("Current location")}</div>
              {mapBuses.length ? (
                <LiveMap buses={mapBuses} activeBusId={bus.id} />
              ) : (
                <p className="text-sm text-[var(--text-muted)]">{t("No current location")}</p>
              )}
            </div>
            <p className="detail-span text-xs text-[var(--text-muted)]">
              {t(bus.verificationLabel ?? "MANUAL / SIMULATED VERIFICATION")}
              {" · "}
              {t("GPS is SIMULATED. Route status is rule-based. Verification is MANUAL / SIMULATED.")}
            </p>
          </div>
        ) : null}

        {driver ? (
          <div className="detail-body mt-4">
            <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <StatusBadge value={driver.status} />
              <StatusBadge value={driver.licenseValidity ?? driver.licenseStatus} />
              <StatusBadge value={driver.registrationStatus} />
            </div>
            <div className="detail-grid">
              <Field label={t("Name")} value={driver.fullName ?? "—"} />
              <Field label={t("Operator")} value={driver.company?.name ?? "—"} />
              <Field label={t("License")} value={driver.licenseNumber ?? "—"} />
              <Field label={t("License status")} value={<StatusBadge value={driver.licenseStatus} />} />
              <Field label={t("Expiry")} value={driver.licenseExpiry ? driver.licenseExpiry.slice(0, 10) : "—"} />
              <Field
                label={t("Experience")}
                value={driver.experienceYears != null ? `${driver.experienceYears} ${t("years")}` : "—"}
              />
              <Field label={t("Phone")} value={driver.phone ?? "—"} />
              <Field label={t("Email")} value={driver.email ?? "—"} />
              <Field label={t("Vehicle")} value={driver.buses?.map((item) => item.registrationNo).join(", ") || "—"} />
              <Field
                label={t("Duty eligibility")}
                value={driver.dutyEligible ? t("Eligible for duty") : t("Not eligible for duty")}
              />
            </div>
            </div>
            <div className="detail-map">
              <div className="detail-field-label mb-2">{t("Current location")}</div>
              {!driver.buses?.length ? (
                <p className="text-sm text-[var(--text-muted)]">{t("No vehicle assigned")}</p>
              ) : (
                <ul className="mb-3 space-y-1 text-sm">
                  {driver.buses.map((item) => {
                    const live = mapBuses.find((bus) => bus.busId === item.id);
                    return (
                      <li key={item.id}>
                        <span className="font-semibold">{item.registrationNo}</span>
                        {" · "}
                        {live
                          ? `${live.latitude.toFixed(5)}, ${live.longitude.toFixed(5)}`
                          : t("No current location")}
                      </li>
                    );
                  })}
                </ul>
              )}
              {mapBuses.length ? <LiveMap buses={mapBuses} activeBusId={mapBuses[0]?.busId} /> : null}
            </div>
            <p className="detail-span text-xs text-[var(--text-muted)]">
              {t(driver.verificationLabel ?? "MANUAL / SIMULATED VERIFICATION")}
            </p>
          </div>
        ) : null}

        {route ? (
          <div className="detail-body mt-4">
            <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              <StatusBadge value={route.status} />
              {route.isDemo ? <Badge tone="yellow">{t("Demo")}</Badge> : null}
            </div>
            <div className="detail-grid">
              <Field label={t("Code")} value={route.code} />
              <Field label={t("Name")} value={route.name} />
              <Field label={t("Origin → Destination")} value={`${route.startName} → ${route.endName}`} />
              <Field label={t("City")} value={route.city ?? "—"} />
              <Field label={t("Operator")} value={route.company?.name ?? "—"} />
              <Field
                label={t("Speed limit")}
                value={route.allowedSpeed != null ? `${route.allowedSpeed} km/h` : "—"}
              />
              <Field label={t("Vehicles")} value={String(route.assignedVehicleCount ?? route.buses?.length ?? 0)} />
              <Field label={t("Stops")} value={String(route.stops?.length ?? 0)} />
            </div>
            </div>
            <div className="detail-map">
              <div className="detail-field-label mb-2">{t("Current location")}</div>
              {mapBuses.length || route.polyline?.length ? (
                <LiveMap
                  buses={mapBuses}
                  routes={[{
                    id: route.id,
                    name: route.name,
                    code: route.code,
                    startName: route.startName,
                    endName: route.endName,
                    city: route.city ?? undefined,
                    allowedSpeed: route.allowedSpeed ?? undefined,
                    polyline: route.polyline ?? [],
                    stops: (route.stops ?? [])
                      .filter((stop) => stop.latitude != null && stop.longitude != null)
                      .map((stop) => ({
                        name: stop.name,
                        latitude: Number(stop.latitude),
                        longitude: Number(stop.longitude),
                        sequence: stop.sequence,
                        dwellSeconds: stop.dwellSeconds,
                      })),
                  }]}
                />
              ) : (
                <p className="text-sm text-[var(--text-muted)]">{t("No current location")}</p>
              )}
            </div>
            {route.buses?.length ? (
              <div className="detail-span">
                <div className="detail-field-label mb-2">{t("Assigned vehicles")}</div>
                <ul className="space-y-1 text-sm">
                  {route.buses.map((item) => {
                    const live = mapBuses.find((bus) => bus.busId === item.id);
                    return (
                      <li key={item.id} className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{item.registrationNo}</span>
                        <StatusBadge value={item.operationalStatus} />
                        <span className="text-[var(--text-muted)]">
                          {live
                            ? `${live.latitude.toFixed(5)}, ${live.longitude.toFixed(5)}`
                            : t("No current location")}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <p className="text-sm text-[var(--text-muted)]">{t("No vehicles are assigned to this route.")}</p>
            )}
            {route.stops?.length ? (
              <div className="detail-span">
                <div className="detail-field-label mb-2">{t("Stops")}</div>
                <ol className="list-decimal space-y-1 pl-5 text-sm">
                  {route.stops.map((stop) => (
                    <li key={stop.id ?? `${stop.sequence}-${stop.name}`}>
                      {stop.name}
                      {stop.dwellSeconds ? ` · ${stop.dwellSeconds}s` : ""}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
            <p className="detail-span text-xs text-[var(--text-muted)]">
              {t("GPS is SIMULATED. Route status is rule-based. Verification is MANUAL / SIMULATED.")}
            </p>
          </div>
        ) : null}
      </section>
  );
}

export function MonitorItemDetailPage({
  allow,
  title,
  kind,
  id,
  backHref,
  backLabel = "Back to dashboard",
}: {
  allow: RoleCode[];
  title: string;
  kind: MonitorDetailKind;
  id: string;
  backHref: string;
  backLabel?: string;
}) {
  const { t } = useI18n();
  return (
    <AppShell allow={allow} title={title}>
      <div className="mb-4">
        <Link className="btn btn-ghost" href={backHref}>
          {t(backLabel)}
        </Link>
      </div>
      <div className="card p-4 sm:p-5">
        <MonitorItemDetail kind={kind} id={id} title={title} />
      </div>
    </AppShell>
  );
}
