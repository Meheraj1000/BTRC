"use client";

import dynamic from "next/dynamic";
import "leaflet/dist/leaflet.css";
import "leaflet-routing-machine/dist/leaflet-routing-machine.css";
import { useMemo } from "react";
import { useAuth } from "@/lib/auth";
import { assignedPlaces } from "@/lib/geo/places";
import { useI18n } from "@/lib/i18n";
import type { BusLive } from "@/lib/types";

function MapLoading() {
  const { t } = useI18n();
  return (
    <div className="map-frame grid place-items-center bg-[var(--surface-secondary)] text-sm text-[var(--text-muted)]">
      {t("Loading map…")}
    </div>
  );
}

const Inner = dynamic(() => import("./LiveMapInner"), { ssr: false, loading: () => <MapLoading /> });

export function LiveMap(props: {
  buses: BusLive[];
  routes?: Array<{
    id: string;
    name: string;
    code?: string;
    startName?: string;
    endName?: string;
    city?: string;
    allowedSpeed?: number;
    polyline: Array<{ lat: number; lng: number }>;
    stops?: Array<{ name: string; latitude: number; longitude: number; sequence?: number; dwellSeconds?: number }>;
  }>;
  userLocation?: { lat: number; lng: number } | null;
  sosLocation?: { lat: number; lng: number; label?: string } | null;
  activeBusId?: string | null;
  onSelect?: (busId: string) => void;
  routeDetailsHref?: (routeId: string) => string;
  /** When set, the map is limited to these assigned places. Empty means none are assigned. */
  areas?: string[];
}) {
  const { user } = useAuth();
  const explicitAreas = props.areas;
  const areas = useMemo(
    () => (explicitAreas !== undefined ? explicitAreas : assignedPlaces(user)),
    [explicitAreas, user],
  );
  return <Inner {...props} areas={areas} />;
}
