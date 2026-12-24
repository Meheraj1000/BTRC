"use client";

import Link from "next/link";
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
import { placeRings, pointInPlaces } from "@/lib/geo/places";
import { useI18n } from "@/lib/i18n";
import { statusLabel } from "@/lib/statusLabel";
import { routingWaypoints } from "@/lib/roadWaypoints";
import type { BusLive } from "@/lib/types";

type RouteLine = {
  id: string;
  name: string;
  code?: string;
  startName?: string;
  endName?: string;
  city?: string;
  allowedSpeed?: number;
  polyline: Array<{ lat: number; lng: number }>;
  stops?: Array<{ name: string; latitude: number; longitude: number; sequence?: number; dwellSeconds?: number }>;
};

function compass(heading: number) {
  const names = ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"] as const;
  const deg = ((heading % 360) + 360) % 360;
  return names[Math.round(deg / 45) % 8];
}

function matchRoute(routes: RouteLine[], bus: BusLive | undefined) {
  if (!bus) return undefined;
  return (
    routes.find((route) => route.id === bus.routeId) ??
    routes.find((route) => route.name && (route.name === bus.routeName || route.name === bus.bus?.route?.name))
  );
}

const BD_BOUNDS = L.latLngBounds(BANGLADESH_SW, BANGLADESH_NE);

function bangladeshExteriorRings(): Array<Array<[number, number]>> {
  const geometry = bangladeshOutline.features[0]?.geometry;
  if (!geometry || geometry.type !== "MultiPolygon") return [];
  return geometry.coordinates.map((polygon) =>
    polygon[0].map(([lng, lat]) => [lat, lng] as [number, number]),
  );
}

const COUNTRY_RINGS = bangladeshExteriorRings();

function BangladeshOnly({ rings, areaOnly }: { rings: Array<Array<[number, number]>>; areaOnly: boolean }) {
  const map = useMap();
  const ringKey = areaOnly
    ? rings.map((ring) => ring.map((point) => point.join(",")).join(";")).join("|")
    : "bd";

  useEffect(() => {
    const paneName = "bd-outside";
    if (!map.getPane(paneName)) {
      const pane = map.createPane(paneName);
      pane.style.zIndex = "450";
      pane.style.pointerEvents = "none";
    }
    const holes = rings;
    if (!holes.length) return;
    const outerForView = (): Array<[number, number]> => {
      const bounds = map.getBounds().pad(1.25);
      return [
        [bounds.getSouth(), bounds.getWest()],
        [bounds.getNorth(), bounds.getWest()],
        [bounds.getNorth(), bounds.getEast()],
        [bounds.getSouth(), bounds.getEast()],
      ];
    };
    const mask = L.polygon([outerForView(), ...holes], {
      pane: paneName,
      stroke: false,
      fillColor: "#ffffff",
      fillOpacity: 1,
      fillRule: "evenodd",
      interactive: false,
    });
    const border = areaOnly
      ? L.featureGroup(holes.map((ring) => L.polygon(ring, {
        pane: paneName,
        interactive: false,
        color: brand.primaryActive,
        weight: 2,
        fill: false,
      })))
      : L.geoJSON(bangladeshOutline as GeoJSON.GeoJsonObject, {
        pane: paneName,
        interactive: false,
        style: { color: brand.primaryActive, weight: 2, fill: false },
      });
    const clipTiles = () => {
      const pane = map.getPane("tilePane");
      if (!pane) return;
      const draw = holes
        .map((ring) => {
          const pts = ring.map(([lat, lng]) => map.latLngToLayerPoint([lat, lng]));
          if (pts.length < 3) return "";
          return `M${pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L")}Z`;
        })
        .join("");
      pane.style.clipPath = draw ? `path(evenodd, '${draw}')` : "";
    };
    mask.addTo(map);
    border.addTo(map);
    const refresh = () => {
      mask.setLatLngs([outerForView(), ...holes]);
      clipTiles();
      mask.bringToFront();
      border.bringToFront();
    };
    refresh();
    map.on("zoomend moveend resize", refresh);
    return () => {
      map.off("zoomend moveend resize", refresh);
      const pane = map.getPane("tilePane");
      if (pane) pane.style.clipPath = "";
      map.removeLayer(mask);
      map.removeLayer(border);
    };
  }, [map, rings, ringKey, areaOnly]);

  return null;
}

function vehicleIcon(statusColor: string, heading = 0, selected = false, issue = false) {
  const size = selected ? 64 : 56;
  return L.divIcon({
    className: "vehicle-marker-wrap",
    html: `<div class="ride-marker ${selected ? "is-selected" : ""} ${issue ? "is-issue" : ""}" style="--status:${statusColor};--heading:${Number(heading) || 0}deg;width:${size}px;height:${size}px">
      <span class="ride-marker-glow" aria-hidden="true"></span>
      <span class="ride-marker-shadow" aria-hidden="true"></span>
      <svg class="ride-marker-vehicle" viewBox="0 0 44 76" aria-hidden="true">
        <g fill="#1a2230">
          <rect x="2" y="18" width="8" height="14" rx="2.6"/>
          <rect x="34" y="18" width="8" height="14" rx="2.6"/>
          <rect x="2" y="46" width="8" height="14" rx="2.6"/>
          <rect x="34" y="46" width="8" height="14" rx="2.6"/>
        </g>
        <g fill="#e7eef3">
          <rect x="3.6" y="21.4" width="4.8" height="7.2" rx="1.4"/>
          <rect x="35.6" y="21.4" width="4.8" height="7.2" rx="1.4"/>
          <rect x="3.6" y="49.4" width="4.8" height="7.2" rx="1.4"/>
          <rect x="35.6" y="49.4" width="4.8" height="7.2" rx="1.4"/>
        </g>
        <path d="M15 8.2c0-3 3.1-5.2 7-5.2s7 2.2 7 5.2l1.6 7.4c.7 2.2 1.4 3.2 1.4 5.1V63c0 4-3.2 7-8 7h-4c-4.8 0-8-3-8-7V20.7c0-1.9.7-2.9 1.4-5.1L15 8.2z" fill="currentColor" stroke="#ffffff" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M16.2 22.5h11.6c1.3 0 2.2 1 2.2 2.2v30.6c0 1.2-.9 2.2-2.2 2.2H16.2c-1.3 0-2.2-1-2.2-2.2V24.7c0-1.2.9-2.2 2.2-2.2z" fill="#f7fafb"/>
        <path d="M16.4 9.2h11.2c.9 0 1.5.8 1.3 1.6L27.4 16H16.6l-1.5-5.2c-.2-.8.4-1.6 1.3-1.6z" fill="#dff3ff"/>
        <path d="M22 9.4v6.2" stroke="#8fb8cc" stroke-width="0.7"/>
        <rect x="15.2" y="5.6" width="3.6" height="2.3" rx="1.1" fill="#fff6c8"/>
        <rect x="25.2" y="5.6" width="3.6" height="2.3" rx="1.1" fill="#fff6c8"/>
        <circle cx="14.2" cy="18.5" r="1.5" fill="#d7e0e6"/>
        <circle cx="29.8" cy="18.5" r="1.5" fill="#d7e0e6"/>
        <g fill="#173044">
          <rect x="16.2" y="24.8" width="4.8" height="6.4" rx="1.1"/>
          <rect x="23" y="24.8" width="4.8" height="6.4" rx="1.1"/>
          <rect x="16.2" y="33.2" width="4.8" height="6.4" rx="1.1"/>
          <rect x="23" y="33.2" width="4.8" height="6.4" rx="1.1"/>
          <rect x="16.2" y="41.6" width="4.8" height="6.4" rx="1.1"/>
          <rect x="23" y="41.6" width="4.8" height="6.4" rx="1.1"/>
          <rect x="16.6" y="52.2" width="10.8" height="4.4" rx="1.2"/>
        </g>
        <g fill="#ffffff" opacity="0.55">
          <rect x="16.6" y="25.2" width="1.15" height="5.4" rx="0.5"/>
          <rect x="23.4" y="25.2" width="1.15" height="5.4" rx="0.5"/>
          <rect x="16.6" y="33.6" width="1.15" height="5.4" rx="0.5"/>
          <rect x="23.4" y="33.6" width="1.15" height="5.4" rx="0.5"/>
        </g>
        <rect x="15.4" y="64.2" width="3.8" height="2.4" rx="0.8" fill="#ff5a4d"/>
        <rect x="24.8" y="64.2" width="3.8" height="2.4" rx="0.8" fill="#ff5a4d"/>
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
  frame,
  areaOnly,
  onReady,
}: {
  points: Array<[number, number]>;
  frame: L.LatLngBounds;
  areaOnly: boolean;
  onReady: () => void;
}) {
  const map = useMap();
  const countryLocked = useRef(false);
  const fleetFitted = useRef(false);

  useEffect(() => {
    const limit = areaOnly ? frame : BD_BOUNDS;
    map.setMaxBounds(areaOnly ? frame.pad(0.05) : BD_BOUNDS);
    map.setMaxZoom(BANGLADESH_MAX_ZOOM);

    if (!countryLocked.current) {
      map.fitBounds(limit, { padding: [8, 8], animate: false });
      const fitted = map.getZoom();
      map.setMinZoom(areaOnly ? fitted : Math.max(BANGLADESH_MIN_ZOOM, fitted));
      countryLocked.current = true;
      onReady();
    }

    if (areaOnly || fleetFitted.current) return;

    const inFrame = points.filter(([lat, lng]) => limit.contains(L.latLng(lat, lng)));
    if (inFrame.length >= 2) {
      map.fitBounds(L.latLngBounds(inFrame), {
        padding: [36, 36],
        maxZoom: 13,
        animate: false,
      });
      fleetFitted.current = true;
    } else if (inFrame.length === 1) {
      map.setView(inFrame[0], Math.max(map.getZoom(), 12), { animate: false });
      fleetFitted.current = true;
    }

    if (!limit.contains(map.getCenter())) {
      map.fitBounds(limit, { padding: [8, 8], animate: false });
    }
  }, [map, points, frame, areaOnly, onReady]);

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

function FocusRoute({
  request,
  routes,
}: {
  request: { id: string; n: number } | null;
  routes: RouteLine[];
}) {
  const map = useMap();
  useEffect(() => {
    if (!request) return;
    const route = routes.find((item) => item.id === request.id);
    if (!route || route.polyline.length < 2) return;
    const bounds = L.latLngBounds(route.polyline.map((p) => [p.lat, p.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [32, 32], maxZoom: 13, animate: true });
  }, [map, request, routes]);
  return null;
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
  routeDetailsHref,
  areas,
}: {
  buses: BusLive[];
  routes?: RouteLine[];
  userLocation?: { lat: number; lng: number } | null;
  sosLocation?: { lat: number; lng: number; label?: string } | null;
  activeBusId?: string | null;
  onSelect?: (busId: string) => void;
  routeDetailsHref?: (routeId: string) => string;
  areas?: string[];
}) {
  const { t } = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(activeBusId ?? null);
  const [routeFocusId, setRouteFocusId] = useState<string | null>(null);
  const [fitRequest, setFitRequest] = useState<{ id: string; n: number } | null>(null);
  const [viewReady, setViewReady] = useState(false);
  const [issueDetails, setIssueDetails] = useState<BusIssueDetail[]>([]);
  const [issueLoading, setIssueLoading] = useState(false);

  const areaOnly = areas != null;
  const areaRings = useMemo(() => (areaOnly ? placeRings(areas) : []), [areaOnly, areas]);
  const areaFrame = useMemo(() => {
    if (!areaRings.length) return null;
    return L.latLngBounds(areaRings.flat());
  }, [areaRings]);
  const scopedPlaces = areas ?? [];
  const inScope = (lat: number, lng: number) => (
    areaOnly ? pointInPlaces(lat, lng, scopedPlaces) : isInBangladesh(lat, lng)
  );

  const bdBuses = useMemo(
    () => buses.filter((b) => inScope(Number(b.latitude), Number(b.longitude))),
    [buses, areaOnly, areas],
  );

  const bdRoutes = useMemo(
    () =>
      routes
        .filter((route) => !areaOnly || !route.city || scopedPlaces.some((place) => place.toLowerCase() === route.city!.toLowerCase()))
        .map((r) => ({
          ...r,
          polyline: (r.polyline ?? []).filter((p) => inScope(p.lat, p.lng)),
          stops: (r.stops ?? []).filter((s) => inScope(s.latitude, s.longitude)),
        }))
        .filter((r) => r.polyline.length > 0 || r.stops.length > 0),
    [routes, areaOnly, areas],
  );

  const bdUser = userLocation && inScope(userLocation.lat, userLocation.lng) ? userLocation : null;
  const bdSos = sosLocation && inScope(sosLocation.lat, sosLocation.lng) ? sosLocation : null;
  const viewBounds = areaFrame ?? BD_BOUNDS;
  const maskRings = areaFrame ? areaRings : COUNTRY_RINGS;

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
    const bus = buses.find((item) => item.busId === busId);
    const matched = matchRoute(bdRoutes, bus);
    if (matched) setRouteFocusId(matched.id);
    onSelect?.(busId);
  }

  function pickRoute(routeId: string) {
    setRouteFocusId(routeId);
    setFitRequest((prev) => ({ id: routeId, n: (prev?.n ?? 0) + 1 }));
  }

  const focusedRoute = bdRoutes.find((route) => route.id === routeFocusId) ?? matchRoute(bdRoutes, selected);
  const routeBuses = focusedRoute
    ? bdBuses.filter((bus) => bus.routeId === focusedRoute.id || bus.routeName === focusedRoute.name || bus.bus?.route?.name === focusedRoute.name)
    : [];

  if (areaOnly && !areaFrame) {
    return (
      <div className="map-frame grid place-items-center bg-white px-6 text-center text-sm text-[var(--text-muted)]">
        {t("This police account has no assigned place yet, so no buses or problems are shown.")}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className={`map-frame ${viewReady ? "map-view-ready" : "map-view-pending"}`}>
        <MapContainer
          center={areaFrame ? areaFrame.getCenter() : BANGLADESH_CENTER}
          zoom={areaFrame ? 11 : 8}
          bounds={viewBounds}
          boundsOptions={{ padding: [8, 8], animate: false }}
          minZoom={BANGLADESH_MIN_ZOOM}
          maxZoom={BANGLADESH_MAX_ZOOM}
          maxBounds={areaFrame ? areaFrame.pad(0.05) : BD_BOUNDS}
          maxBoundsViscosity={1}
          scrollWheelZoom
          worldCopyJump={false}
          style={{ height: "100%", width: "100%", background: "#ffffff" }}
        >
          <TileLayer
            attribution={`&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · ${t("Bangladesh")}`}
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            bounds={viewBounds}
            noWrap
          />
          <BangladeshOnly rings={maskRings} areaOnly={Boolean(areaFrame)} />
          <MapResize />
          <ZoomLabels />
          <BangladeshView points={points} frame={viewBounds} areaOnly={Boolean(areaFrame)} onReady={() => setViewReady(true)} />
          <RoadRoutes routes={bdRoutes} />
          <FocusRoute request={fitRequest} routes={bdRoutes} />
          {bdRoutes.map((route) =>
            route.polyline.length > 1 ? (
              <Polyline
                key={`hit-${route.id}`}
                positions={route.polyline.map((p) => [p.lat, p.lng] as [number, number])}
                pathOptions={{
                  color: route.id === focusedRoute?.id ? brand.secondary : brand.primary,
                  weight: route.id === focusedRoute?.id ? 6 : 16,
                  opacity: route.id === focusedRoute?.id ? 0.9 : 0.02,
                }}
                eventHandlers={{ click: () => pickRoute(route.id) }}
              >
                <Popup>
                  <div className="text-sm">
                    <div className="font-semibold">{route.code ? `${route.code} · ` : ""}{route.name}</div>
                    {(route.startName || route.endName) && (
                      <div>{route.startName ?? "—"} → {route.endName ?? "—"}</div>
                    )}
                    <div>
                      {route.city ? `${route.city} · ` : ""}
                      {route.stops?.length ?? 0} {t("Stops")}
                      {route.allowedSpeed != null ? ` · ${t("Limit")} ${route.allowedSpeed} km/h` : ""}
                    </div>
                  </div>
                </Popup>
              </Polyline>
            ) : null,
          )}
          {bdRoutes.flatMap((r) =>
            (r.stops ?? []).map((stop, index, stops) => (
              <CircleMarker
                key={`${r.id}-${stop.sequence ?? stop.name}`}
                center={[stop.latitude, stop.longitude]}
                radius={7}
                pathOptions={{ color: brand.primaryActive, fillColor: brand.infoBg, fillOpacity: 0.9 }}
                eventHandlers={{ click: () => pickRoute(r.id) }}
              >
                <Popup>
                  <div className="text-sm">
                    <div className="font-semibold">{r.code ? `${r.code} · ` : ""}{r.name}</div>
                    <div>
                      {stop.sequence ? `${stop.sequence}. ` : ""}
                      {stop.name}
                      {index === 0 ? ` · ${t("Start")}` : index === stops.length - 1 ? ` · ${t("End")}` : ""}
                    </div>
                    {stop.dwellSeconds ? <div>{t("Wait")} {stop.dwellSeconds}s</div> : null}
                  </div>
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
                  {(() => {
                    const route = matchRoute(bdRoutes, b);
                    const limit = b.allowedSpeed ?? b.bus?.route?.allowedSpeed ?? route?.allowedSpeed;
                    const fromTo = route?.startName || route?.endName ? `${route?.startName ?? "—"} → ${route?.endName ?? "—"}` : "";
                    return (
                      <>
                        {fromTo ? <div>{fromTo}{route?.city ? ` · ${route.city}` : ""}</div> : null}
                        <div>
                          {t("Speed")}: {Number(b.speed).toFixed(1)} km/h
                          {limit != null ? ` · ${t("Limit")} ${limit} km/h` : ""}
                          {limit != null && Number(b.speed) > limit ? ` · ${t("Over the limit")}` : ""}
                        </div>
                      </>
                    );
                  })()}
                  <div>
                    {t("Heading")}: {t(compass(Number(b.heading ?? 0)))} · {Number(b.heading ?? 0).toFixed(0)}°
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
      {bdRoutes.length > 0 && (
        <div className="route-chip-bar" aria-label={t("Routes")}>
          {bdRoutes.map((route) => (
            <div
              key={route.id}
              className={`route-chip ${route.id === focusedRoute?.id ? "is-active" : ""}`}
            >
              <button
                type="button"
                className="route-chip-main"
                onClick={() => pickRoute(route.id)}
                title={route.name}
              >
                {route.code ? <span className="route-chip-code">{route.code}</span> : null}
                <span className="route-chip-name">{route.name}</span>
              </button>
              {routeDetailsHref ? (
                <Link className="route-chip-details" href={routeDetailsHref(route.id)}>
                  {t("Details")}
                </Link>
              ) : null}
            </div>
          ))}
        </div>
      )}
      {(selected || focusedRoute) && (
        <div className="grid gap-3 md:grid-cols-2">
          {selected && (
            <section className={`rounded-xl border px-3 py-3 text-sm leading-relaxed ${selectedIssue ? "border-red-200 bg-red-50 text-red-950" : "border-slate-200 bg-white text-slate-800"}`}>
              <div className="font-semibold">{t("Vehicle")}</div>
              <div className="break-all">{selected.registrationNo ?? selected.bus?.registrationNo ?? selected.busId}</div>
              {selected.operationalStatus ? <div>{t(statusLabel(selected.operationalStatus))}</div> : null}
              <div>
                {t("Speed")}: {Number(selected.speed).toFixed(1)} km/h
                {(selected.allowedSpeed ?? focusedRoute?.allowedSpeed) != null
                  ? ` · ${t("Limit")} ${selected.allowedSpeed ?? focusedRoute?.allowedSpeed} km/h`
                  : ""}
                {(selected.allowedSpeed ?? focusedRoute?.allowedSpeed) != null &&
                Number(selected.speed) > Number(selected.allowedSpeed ?? focusedRoute?.allowedSpeed)
                  ? ` · ${t("Over the limit")}`
                  : ""}
              </div>
              <div>
                {t("Heading")}: {t(compass(Number(selected.heading ?? 0)))} · {Number(selected.heading ?? 0).toFixed(0)}°
              </div>
              <div>{t("GPS")}: {t(statusLabel(selected.trackingState ?? "ONLINE"))}</div>
              <div>
                {t("Route")}: {selected.complianceStatus ? t(statusLabel(selected.complianceStatus)) : "—"}
                {selected.deviationM != null ? ` · ${Math.round(selected.deviationM)} m` : ""}
              </div>
              <div>{t("Updated")}: {selected.timestamp ? new Date(selected.timestamp).toLocaleString() : "—"}</div>
              <div className="text-xs text-slate-500">
                {Number(selected.latitude).toFixed(5)}, {Number(selected.longitude).toFixed(5)} · {selected.dataLabel ?? selected.source ?? t("SIMULATED")}
              </div>
              {selectedIssue && (
                <>
                  {issueLoading && <p className="text-xs">{t("Loading issue details…")}</p>}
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
                </>
              )}
            </section>
          )}
          {focusedRoute && (
            <section className="rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm leading-relaxed text-slate-800">
              <div className="font-semibold">
                {t("Route")}
                {focusedRoute.code ? ` · ${focusedRoute.code}` : ""}
              </div>
              <div>{focusedRoute.name}</div>
              {(focusedRoute.startName || focusedRoute.endName) && (
                <div>{focusedRoute.startName ?? "—"} → {focusedRoute.endName ?? "—"}</div>
              )}
              <div>
                {focusedRoute.city ? `${focusedRoute.city} · ` : ""}
                {focusedRoute.allowedSpeed != null ? `${t("Limit")} ${focusedRoute.allowedSpeed} km/h · ` : ""}
                {focusedRoute.stops?.length ?? 0} {t("Stops")}
              </div>
              {!!focusedRoute.stops?.length && (
                <ol className="mt-1 max-h-36 list-decimal space-y-0.5 overflow-auto pl-5 text-xs">
                  {focusedRoute.stops.map((stop) => (
                    <li key={`${focusedRoute.id}-${stop.sequence ?? stop.name}`}>
                      {stop.name}
                      {stop.dwellSeconds ? ` · ${stop.dwellSeconds}s` : ""}
                    </li>
                  ))}
                </ol>
              )}
              <div className="mt-2 text-xs font-semibold">{t("Vehicles on this route")}</div>
              {!routeBuses.length ? (
                <p className="text-xs text-slate-500">{t("No live vehicles on this route")}</p>
              ) : (
                <ul className="mt-1 space-y-1 text-xs">
                  {routeBuses.map((bus) => (
                    <li key={bus.busId}>
                      <button type="button" className="font-semibold text-brand-700 underline" onClick={() => choose(bus.busId)}>
                        {bus.registrationNo ?? bus.busId}
                      </button>
                      {` · ${Number(bus.speed).toFixed(0)} km/h · ${t(compass(Number(bus.heading ?? 0)))}`}
                      {bus.complianceStatus ? ` · ${t(statusLabel(bus.complianceStatus))}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
      {!selected && !focusedRoute && bdRoutes.length > 0 && (
        <p className="text-xs text-slate-500">{t("Select a bus or a route to see its speed, direction, stops, and where it runs.")}</p>
      )}
    </div>
  );
}
