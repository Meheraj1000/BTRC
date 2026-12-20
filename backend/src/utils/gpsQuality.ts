import { env } from "../config/env.js";
import { ApiError } from "../lib/apiResponse.js";
import { haversineMeters } from "./geo.js";

export type TrackingState = "ONLINE" | "STALE";

export function parseGpsTimestamp(value?: string) {
  if (!value) return new Date();
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime())) {
    throw new ApiError("Invalid GPS timestamp", 422);
  }
  const now = Date.now();
  if (timestamp.getTime() > now + env.GPS_TIMESTAMP_FUTURE_SEC * 1000) {
    throw new ApiError("GPS timestamp is too far in the future", 422);
  }
  if (timestamp.getTime() < now - env.GPS_TIMESTAMP_PAST_HOURS * 60 * 60 * 1000) {
    throw new ApiError("GPS timestamp is too old", 422);
  }
  return timestamp;
}

export function assertGpsJump(
  previous: { latitude: unknown; longitude: unknown; timestamp: Date } | null,
  next: { latitude: number; longitude: number; timestamp: Date },
) {
  if (!previous) return;
  const ageMs = next.timestamp.getTime() - new Date(previous.timestamp).getTime();
  if (ageMs <= 0) {
    throw new ApiError("GPS timestamp must be newer than the latest reading", 409);
  }
  if (ageMs > 60 * 60 * 1000) return;
  const meters = haversineMeters(
    { lat: Number(previous.latitude), lng: Number(previous.longitude) },
    { lat: next.latitude, lng: next.longitude },
  );
  if (meters > env.GPS_MAX_JUMP_KM * 1000) {
    throw new ApiError("Unrealistic GPS jump rejected", 422);
  }
}

export function assertGpsAccuracy(accuracyMeters: number | undefined, required = false) {
  if (accuracyMeters === undefined) {
    if (required) throw new ApiError("GPS accuracy is required for this location source", 422);
    return;
  }
  if (
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters < 0 ||
    accuracyMeters > env.GPS_MAX_ACCURACY_METERS
  ) {
    throw new ApiError(`GPS accuracy must be between 0 and ${env.GPS_MAX_ACCURACY_METERS} meters`, 422);
  }
}

export function assertGpsSourcePriority(
  previous: { source: string; deviceId?: string | null; timestamp: Date } | null,
  incomingSource: string,
  now = Date.now(),
) {
  if (!previous || trackingState(previous.timestamp, now) !== "ONLINE") return;
  const priority = (source: string) => source === "DEVICE" ? 2 : source === "MOBILE" ? 1 : 0;
  if (priority(previous.source) > priority(incomingSource)) {
    throw new ApiError(`${previous.source} GPS is active; lower-priority sources are fallback only`, 409);
  }
}

export function toAlertDataSource(source: string) {
  if (source === "DEVICE" || source === "MOBILE") return "REAL" as const;
  if (source === "PUBLIC_DATASET") return "PUBLIC_DATASET" as const;
  if (source === "SYNTHETIC") return "SYNTHETIC" as const;
  return "SIMULATED" as const;
}

export function trackingState(timestamp: Date | string, now = Date.now()): TrackingState {
  const ms = timestamp instanceof Date ? timestamp.getTime() : new Date(timestamp).getTime();
  if (!Number.isFinite(ms)) return "STALE";
  return now - ms <= env.GPS_STALE_SECONDS * 1000 ? "ONLINE" : "STALE";
}

export function isValidCoordinate(latitude: number, longitude: number) {
  return (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}
