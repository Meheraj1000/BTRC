"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import { api } from "@/lib/api";
import { brand } from "@/lib/brand";
import { busHasIssue, localIssueDetails, resolveIssueHref, type BusIssueDetail } from "@/lib/busIssue";
import {
  BANGLADESH_CENTER,
  BANGLADESH_MAX_ZOOM,
  BANGLADESH_MIN_ZOOM,
  BANGLADESH_NE,
  BANGLADESH_SW,
  isInBangladesh,
} from "@/lib/geo/bangladesh";
import bangladeshOutline from "@/lib/geo/bangladesh-outline.json";
import { useI18n } from "@/lib/i18n";
import { statusLabel } from "@/lib/statusLabel";
import { routingWaypoints } from "@/lib/roadWaypoints";
import type { BusLive } from "@/lib/types";

type RouteLine = {
  id: string;
  name: string;
  polyline: Array<{ lat: number; lng: number }>;
  stops?: Array<{ name: string; latitude: number; longitude: number; sequence?: number }>;
};

const BD_BOUNDS = L.latLngBounds(BANGLADESH_SW, BANGLADESH_NE);

function bangladeshExteriorRings(): Array<Array<[number, number]>> {
  const geometry = bangladeshOutline.features[0]?.geometry;
  if (!geometry || geometry.type !== "MultiPolygon") return [];
  return geometry.coordinates.map((polygon) =>
    polygon[0].map(([lng, lat]) => [lat, lng] as [number, number]),
  );
}

function BangladeshOnly() {
  const map = useMap();

  useEffect(() => {
    const paneName = "bd-outside";
    if (!map.getPane(paneName)) {
      const pane = map.createPane(paneName);
      pane.style.zIndex = "350";
      pane.style.pointerEvents = "none";
    }
    const holes = bangladeshExteriorRings();
    if (!holes.length) return;
    const outer: Array<[number, number]> = [
      [0, 70],
      [40, 70],
      [40, 110],
      [0, 110],
    ];
    const mask = L.polygon([outer, ...holes], {
      pane: paneName,
      stroke: false,
      fillColor: "#ffffff",
      fillOpacity: 1,
      fillRule: "evenodd",
      interactive: false,
    });
    const border = L.geoJSON(bangladeshOutline as GeoJSON.GeoJsonObject, {
      pane: paneName,
      interactive: false,
      style: { color: brand.primaryActive, weight: 2, fill: false },
    });
    mask.addTo(map);
    border.addTo(map);
    const keepOnTop = () => {
      mask.bringToFront();
      border.bringToFront();
    };
    map.on("zoomend", keepOnTop);
    return () => {
      map.off("zoomend", keepOnTop);
      map.removeLayer(mask);
      map.removeLayer(border);
    };
  }, [map]);

  return null;
}

function vehicleIcon(statusColor: string, heading = 0, selected = false, issue = false) {
  const size = selected ? 64 : 56;
  return L.divIcon({
    className: "vehicle-marker-wrap",
    html: `<div class="ride-marker ${selected ? "is-selected" : ""} ${issue ? "is-issue" : ""}" style="--status:${statusColor};--heading:${Number(heading) || 0}deg;width:${size}px;height:${size}px">
      <span class="ride-marker-glow" aria-hidden="true"></span>
      <span class="ride-marker-shadow" aria-hidden="true"></span>
      <svg class="ride-marker-vehicle" viewBox="0 0 36 64" aria-hidden="true">
        <rect x="1" y="13" width="7" height="12" rx="2.2" fill="#1b2430"/>
        <rect x="28" y="13" width="7" height="12" rx="2.2" fill="#1b2430"/>
        <rect x="1" y="40" width="7" height="12" rx="2.2" fill="#1b2430"/>
        <rect x="28" y="40" width="7" height="12" rx="2.2" fill="#1b2430"/>
        <rect x="8.5" y="2.5" width="19" height="59" rx="7" fill="currentColor" stroke="#ffffff" stroke-width="1.5"/>
        <path d="M12.5 7h11a2 2 0 0 1 2 2v6h-15V9a2 2 0 0 1 2-2z" fill="#1b3144"/>
        <rect x="16.6" y="18" width="2.8" height="28" rx="1" fill="#ffffff" opacity="0.28"/>
        <rect x="12" y="52" width="4.2" height="2.4" rx="0.8" fill="#ffd0cb"/>
        <rect x="19.8" y="52" width="4.2" height="2.4" rx="0.8" fill="#ffd0cb"/>
      </svg>
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2) + 6],
  });
}

function youIcon() {
  return L.divIcon({
    className: "you-marker-wrap",
    html: `<div class="you-marker" aria-hidden="true"><span class="you-marker-pulse"></span><span class="you-marker-dot"></span></div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -16],
  });
}

function sosIcon() {
  return L.divIcon({
    className: "sos-pin-wrap",
    html: `<div class="sos-pin" aria-hidden="true"><svg viewBox="0 0 32 42"><path d="M16 41.2S28 27.4 28 17.2A12 12 0 1 0 4 17.2C4 27.4 16 41.2 16 41.2z" fill="#da291c"/><circle cx="16" cy="16.5" r="5.2" fill="#ffffff"/></svg></div>`,
    iconSize: [32, 42],
    iconAnchor: [16, 40],
    popupAnchor: [0, -36],
  });
}

function colorFor(bus: BusLive) {
  if (busHasIssue(bus)) return brand.error;
  if (bus.trackingState === "STALE" || bus.complianceStatus === "STALE") return "#7b8794";
  return "#128a5b";
}

function BangladeshView({
  points,
  onReady,
}: {
  points: Array<[number, number]>;
  onReady: () => void;
}) {
  const map = useMap();
  const countryLocked = useRef(false);
  const fleetFitted = useRef(false);

  useEffect(() => {
    map.setMaxBounds(BD_BOUNDS);
    map.setMaxZoom(BANGLADESH_MAX_ZOOM);

    if (!countryLocked.current) {
      // Country-first: never open on a wider South Asia frame.
      map.fitBounds(BD_BOUNDS, { padding: [8, 8], animate: false });
      const countryZoom = map.getZoom();
      map.setMinZoom(Math.max(BANGLADESH_MIN_ZOOM, countryZoom));
      countryLocked.current = true;
      onReady();
    }

    if (fleetFitted.current) return;

    const inCountry = points.filter(([lat, lng]) => isInBangladesh(lat, lng));
    if (inCountry.length >= 2) {
      map.fitBounds(L.latLngBounds(inCountry), {
        padding: [36, 36],
        maxZoom: 13,
        animate: false,
      });
      fleetFitted.current = true;
    } else if (inCountry.length === 1) {
      map.setView(inCountry[0], 12, { animate: false });
      fleetFitted.current = true;
    }

    if (!BD_BOUNDS.contains(map.getBounds().pad(-0.01))) {
      map.fitBounds(BD_BOUNDS, { padding: [8, 8], animate: false });
    }
  }, [map, points, onReady]);

  return null;
}

function ZoomLabels() {
  const map = useMap();
  const { t } = useI18n();
  useEffect(() => {
    const root = map.getContainer();
    const zin = root.querySelector(".leaflet-control-zoom-in");
    const zout = root.querySelector(".leaflet-control-zoom-out");
    if (zin) {
      zin.setAttribute("title", t("Zoom in"));
      zin.setAttribute("aria-label", t("Zoom in"));
    }
    if (zout) {
      zout.setAttribute("title", t("Zoom out"));
      zout.setAttribute("aria-label", t("Zoom out"));
    }
  }, [map, t]);
  return null;
}

function RoadRoutes({ routes }: { routes: RouteLine[] }) {
  const map = useMap();
  const routesRef = useRef(routes);
  routesRef.current = routes;
  const [failedIds, setFailedIds] = useState<string[]>([]);

  const routeKey = useMemo(
    () =>
      routes
        .map((route) => {
          const waypoints = routingWaypoints(route.polyline);
          return `${route.id}:${waypoints.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join(";")}`;
        })
        .join("|"),
    [routes],
  );

  useEffect(() => {
    let disposed = false;
    const controls: L.Routing.Control[] = [];
    const failed = new Set<string>();
    setFailedIds([]);

    (async () => {
      (window as unknown as { L: typeof L }).L = L;
      await import("leaflet-routing-machine");
      if (disposed || !L.Routing) return;

      for (const route of routesRef.current) {
        const waypoints = routingWaypoints(route.polyline);
        if (waypoints.length < 2) continue;
        const control = L.Routing.control({
          waypoints: waypoints.map((p) => L.latLng(p.lat, p.lng)),
          router: L.Routing.osrmv1({
            serviceUrl: "https://router.project-osrm.org/route/v1",
            profile: "driving",
            suppressDemoServerWarning: true,
            timeout: 8000,
          }),
          lineOptions: {
            styles: [
              { color: brand.primaryActive, opacity: 0.28, weight: 9 },
              { color: brand.primary, opacity: 0.9, weight: 4 },
            ],
            addWaypoints: false,
            extendToWaypoints: false,
            missingRouteTolerance: 0,
          },
          waypointMode: "snap",
          addWaypoints: false,
          fitSelectedRoutes: false,
          routeWhileDragging: false,
          showAlternatives: false,
          show: false,
          collapsible: false,
          containerClassName: "nirapad-routing-hidden",
          createMarker: () => false,
          draggableWaypoints: false,
        } as L.Routing.RoutingControlOptions & L.Routing.PlanOptions);
        control.on("routingerror", () => {
          failed.add(route.id);
          if (!disposed) setFailedIds([...failed]);
        });
        if (disposed) return;
        control.addTo(map);
        controls.push(control);
      }
    })().catch(() => {
      if (!disposed) setFailedIds(routesRef.current.map((route) => route.id));
    });

    return () => {
      disposed = true;
      controls.forEach((control) => {
        map.removeControl(control);
      });
    };
  }, [map, routeKey]);

  if (!failedIds.length) return null;
  const failed = new Set(failedIds);
  return (
    <>
      {routes
        .filter((route) => failed.has(route.id) && route.polyline.length > 1)
        .map((route) => (
          <Polyline
            key={route.id}
            positions={route.polyline.map((p) => [p.lat, p.lng]) as Array<[number, number]>}
            pathOptions={{ color: brand.primaryActive, weight: 4, opacity: 0.7 }}
          />
        ))}
    </>
  );
}

function MapResize() {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(container);
    map.invalidateSize({ animate: false });
    return () => ro.disconnect();
  }, [map]);
  return null;
}

function IssueLines({ issues }: { issues: BusIssueDetail[] }) {
  const { t } = useI18n();
  return (
    <ul className="mt-1 space-y-1">
      {issues.map((issue) => (
        <li key={`${issue.kind}-${issue.label}-${issue.summaryText ?? ""}`}>
          <span className="font-semibold text-red-800">{t(issue.label)}</span>
          {issue.count != null && issue.count > 1 ? ` · ${issue.count}` : ""}
          {issue.status ? ` · ${t(issue.status)}` : ""}
          <div>
            {issue.summaryText ?? ""}
            {issue.summaryText && issue.summaryKey ? " — " : ""}
            {issue.summaryKey ? t(issue.summaryKey) : ""}
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function LiveMapInner({
  buses,
  routes = [],
  userLocation,
  sosLocation,
  activeBusId,
  onSelect,
}: {
  buses: BusLive[];
  routes?: RouteLine[];
  userLocation?: { lat: number; lng: number } | null;
  sosLocation?: { lat: number; lng: number; label?: string } | null;
  activeBusId?: string | null;
  onSelect?: (busId: string) => void;
}) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(activeBusId ?? null);
  const [viewReady, setViewReady] = useState(false);
  const [issueDetails, setIssueDetails] = useState<BusIssueDetail[]>([]);
  const [issueLoading, setIssueLoading] = useState(false);

  const bdBuses = useMemo(
    () => buses.filter((b) => isInBangladesh(Number(b.latitude), Number(b.longitude))),
    [buses],
  );

  const bdRoutes = useMemo(
    () =>
      routes
        .map((r) => ({
          ...r,
          polyline: (r.polyline ?? []).filter((p) => isInBangladesh(p.lat, p.lng)),
          stops: (r.stops ?? []).filter((s) => isInBangladesh(s.latitude, s.longitude)),
        }))
        .filter((r) => r.polyline.length > 0 || r.stops.length > 0),
    [routes],
  );

  const bdUser = userLocation && isInBangladesh(userLocation.lat, userLocation.lng) ? userLocation : null;
  const bdSos = sosLocation && isInBangladesh(sosLocation.lat, sosLocation.lng) ? sosLocation : null;

  const points = useMemo(() => {
    const pts: Array<[number, number]> = bdBuses.map((b) => [Number(b.latitude), Number(b.longitude)]);
    bdRoutes.forEach((r) => r.polyline.forEach((p) => pts.push([p.lat, p.lng])));
    if (bdUser) pts.push([bdUser.lat, bdUser.lng]);
    if (bdSos) pts.push([bdSos.lat, bdSos.lng]);
    return pts;
  }, [bdBuses, bdRoutes, bdUser, bdSos]);

  useEffect(() => {
    if (activeBusId) setSelectedId(activeBusId);
  }, [activeBusId]);

  const selected = buses.find((b) => b.busId === selectedId);
  const selectedIssue = selected != null && busHasIssue(selected);
  const shownIssues = issueDetails.length ? issueDetails : (selected && selectedIssue ? localIssueDetails(selected) : []);

  useEffect(() => {
    if (!selectedId || !selectedIssue) {
      setIssueDetails([]);
      setIssueLoading(false);
      return;
    }
    let cancelled = false;
    setIssueLoading(true);
    api<{ issues: BusIssueDetail[] }>(`/buses/${selectedId}/issues`)
      .then((data) => {
        if (!cancelled) setIssueDetails(data.issues ?? []);
      })
      .catch(() => {
        if (!cancelled) setIssueDetails([]);
      })
      .finally(() => {
        if (!cancelled) setIssueLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, selectedIssue]);

  function choose(busId: string) {
    setSelectedId(busId);
    onSelect?.(busId);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className={`map-frame ${viewReady ? "map-view-ready" : "map-view-pending"}`}>
        <MapContainer
          // Seed center/zoom inside Bangladesh; bounds apply on create so neighbors never flash.
          center={BANGLADESH_CENTER}
          zoom={8}
          bounds={BD_BOUNDS}
          boundsOptions={{ padding: [8, 8], animate: false }}
          minZoom={BANGLADESH_MIN_ZOOM}
          maxZoom={BANGLADESH_MAX_ZOOM}
          maxBounds={BD_BOUNDS}
          maxBoundsViscosity={1}
          scrollWheelZoom
          worldCopyJump={false}
          style={{ height: "100%", width: "100%", background: "#ffffff" }}
        >
          <TileLayer
            attribution={`&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · ${t("Bangladesh")}`}
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            bounds={BD_BOUNDS}
            noWrap
          />
          <BangladeshOnly />
          <MapResize />
          <ZoomLabels />
          <BangladeshView points={points} onReady={() => setViewReady(true)} />
          <RoadRoutes routes={bdRoutes} />
          {bdRoutes.flatMap((r) =>
            (r.stops ?? []).map((stop) => (
              <CircleMarker
                key={`${r.id}-${stop.sequence ?? stop.name}`}
                center={[stop.latitude, stop.longitude]}
                radius={7}
                pathOptions={{ color: brand.primaryActive, fillColor: brand.infoBg, fillOpacity: 0.9 }}
              >
                <Popup>
                  {stop.sequence ? `${stop.sequence}. ` : ""}
                  {stop.name}
                </Popup>
              </CircleMarker>
            )),
          )}
          {bdUser && (
            <Marker
              position={[bdUser.lat, bdUser.lng]}
              icon={youIcon()}
            >
              <Popup>{t("Your current location")}</Popup>
            </Marker>
          )}
          {bdSos && (
            <Marker
              position={[bdSos.lat, bdSos.lng]}
              icon={sosIcon()}
            >
              <Popup>{t("SOS requester location (device or provided). Not vehicle GPS.")}</Popup>
            </Marker>
          )}
          {bdBuses.map((b) => (
            <Marker
              key={b.busId}
              position={[Number(b.latitude), Number(b.longitude)]}
              zIndexOffset={busHasIssue(b) ? 800 : 0}
              icon={vehicleIcon(colorFor(b), Number(b.heading ?? 0), selectedId === b.busId, busHasIssue(b))}
              eventHandlers={{ click: () => choose(b.busId) }}
            >
              <Popup className={busHasIssue(b) ? "bus-issue-popup" : undefined}>
                <div className="text-sm">
                  <div className="font-semibold">{b.registrationNo ?? b.bus?.registrationNo ?? b.busId}</div>
                  <div>{b.routeName ?? b.bus?.route?.name ?? t("Unassigned route")}</div>
                  <div>
                    {t("Speed")}: {Number(b.speed).toFixed(1)} km/h
                  </div>
                  <div>
                    {t("Heading")}: {Number(b.heading ?? 0).toFixed(0)}°
                  </div>
                  <div>
                    {t("GPS")}: {t(statusLabel(b.trackingState ?? "ONLINE"))}
                  </div>
                  <div>
                    {t("Route")}: {b.complianceStatus ?? "—"}
                    {b.deviationM != null ? ` · ${Math.round(b.deviationM)} m` : ""}
                  </div>
                  {busHasIssue(b) && (
                    <>
                      <IssueLines issues={b.busId === selectedId && shownIssues.length ? shownIssues : localIssueDetails(b)} />
                      <a className="btn btn-primary mt-2 inline-flex" href={resolveIssueHref(
                        { busId: b.busId, registrationNo: b.registrationNo ?? b.bus?.registrationNo },
                        b.busId === selectedId && shownIssues.length ? shownIssues : localIssueDetails(b),
                      )}>
                        {t("How to resolve this issue")}
                      </a>
                    </>
                  )}
                  <div>
                    {t("Updated")}: {b.timestamp ? new Date(b.timestamp).toLocaleTimeString() : "—"}
                  </div>
                  <div className="text-xs text-slate-500">{b.dataLabel ?? b.source ?? t("SIMULATED")}</div>
                  <div className="text-xs text-slate-500">
                    {Number(b.latitude).toFixed(5)}, {Number(b.longitude).toFixed(5)} · {t("Bangladesh")}
                  </div>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
      {selected && selectedIssue && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-sm leading-relaxed text-red-950">
          <div className="font-semibold">{t("Issue details")}</div>
          <div className="break-all">{selected.registrationNo ?? selected.busId}</div>
          {issueLoading && <p className="text-xs text-red-800">{t("Loading issue details…")}</p>}
          <IssueLines issues={shownIssues} />
          <a
            className="btn btn-primary mt-2 inline-flex"
            href={resolveIssueHref(
              { busId: selected.busId, registrationNo: selected.registrationNo ?? selected.bus?.registrationNo },
              shownIssues,
            )}
          >
            {t("How to resolve this issue")}
          </a>
        </div>
      )}
      {selected && !selectedIssue && (
        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-600">
          {t("Selected")} <strong className="break-all">{selected.registrationNo ?? selected.busId}</strong>
          {" · "}
          {t(statusLabel(selected.trackingState ?? "ONLINE"))}
          {selected.complianceStatus ? ` · ${selected.complianceStatus}` : ""}
          {" · "}
          {Number(selected.speed).toFixed(1)} km/h
          {" · "}
          {selected.timestamp ? new Date(selected.timestamp).toLocaleTimeString() : "—"}
        </div>
      )}
    </div>
  );
}
