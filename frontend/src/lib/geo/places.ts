import type { AuthUser } from "@/lib/types";

/** Same boxes as backend `policeArea.ts`. A police account only monitors these places. */
export const PLACE_BOXES: Record<string, { minLat: number; maxLat: number; minLng: number; maxLng: number }> = {
  Dhaka: { minLat: 23.55, maxLat: 24.15, minLng: 90.15, maxLng: 90.65 },
  Chattogram: { minLat: 22.15, maxLat: 22.6, minLng: 91.7, maxLng: 92.05 },
  Sylhet: { minLat: 24.8, maxLat: 25.05, minLng: 91.75, maxLng: 92 },
  Rajshahi: { minLat: 24.3, maxLat: 24.5, minLng: 88.5, maxLng: 88.7 },
  Khulna: { minLat: 22.75, maxLat: 22.95, minLng: 89.45, maxLng: 89.7 },
};

export function canonicalPlace(value: string) {
  const trimmed = value.trim();
  return Object.keys(PLACE_BOXES).find((city) => city.toLowerCase() === trimmed.toLowerCase()) ?? trimmed;
}

export function placeBox(name: string) {
  return PLACE_BOXES[canonicalPlace(name)] ?? null;
}

/** Undefined for national accounts. An empty list means a police account with no place yet. */
export function assignedPlaces(user: AuthUser | null | undefined): string[] | undefined {
  if (!user?.roles.includes("POLICE")) return undefined;
  if (user.roles.includes("SUPER_ADMIN") || user.roles.includes("GOVERNMENT")) return undefined;
  return (user.areas ?? []).map(canonicalPlace);
}

export function pointInPlaces(lat: number, lng: number, places: string[]) {
  return places.some((name) => {
    const box = placeBox(name);
    return box != null && lat >= box.minLat && lat <= box.maxLat && lng >= box.minLng && lng <= box.maxLng;
  });
}

export function placeRings(places: string[]): Array<Array<[number, number]>> {
  return places.flatMap((name) => {
    const box = placeBox(name);
    if (!box) return [];
    return [[
      [box.minLat, box.minLng],
      [box.maxLat, box.minLng],
      [box.maxLat, box.maxLng],
      [box.minLat, box.maxLng],
    ] as Array<[number, number]>];
  });
}
