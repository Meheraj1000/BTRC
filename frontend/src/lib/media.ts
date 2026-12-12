import { API_BASE, api } from "./api";

export const MEDIA_CATEGORIES = [
  ["SAFETY", "Safety"],
  ["HARASSMENT", "Harassment"],
  ["ACCIDENT", "Accident"],
  ["RECKLESS_DRIVING", "Reckless driving"],
  ["OVERCROWDING", "Overcrowding"],
  ["OTHER", "Other"],
] as const;

export type MediaCategory = (typeof MEDIA_CATEGORIES)[number][0];

export const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(MEDIA_CATEGORIES);

export type MediaSession = {
  id: string;
  reference: string;
  publishKey: string;
  maxChunkBytes: number;
  maxBytes: number;
};

export type MediaItem = {
  id: string;
  reference: string;
  kind: "LIVE" | "UPLOAD";
  origin: "QR_SCAN" | "DIRECT";
  status: "LIVE" | "RECEIVING" | "READY" | "REVIEWED" | "DISMISSED";
  category: string;
  note: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  mimeType: string;
  fileName: string | null;
  sizeBytes: number;
  anonymous: boolean;
  reporterName: string | null;
  bus: { id: string; registrationNo: string; routeCode: string | null; routeName: string | null; company: string | null } | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  startedAt: string;
  endedAt: string | null;
  createdAt: string;
  publisherOnline: boolean;
  viewers: number;
};

export const UPLOAD_PIECE_BYTES = 2 * 1024 * 1024;

const RECORDER_TYPES = [
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp9,opus",
  "video/webm",
  "video/mp4;codecs=avc1,mp4a",
  "video/mp4",
];

export function recorderType() {
  if (typeof MediaRecorder === "undefined") return null;
  return RECORDER_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? null;
}

export function cameraProblem() {
  if (typeof window === "undefined") return null;
  if (!window.isSecureContext) return "The camera only works on a secure (https) page. Open the public site link, or upload a video instead.";
  if (!navigator.mediaDevices?.getUserMedia) return "This browser cannot open the camera. Upload a video instead.";
  if (!recorderType()) return "This browser cannot record video. Upload a video instead.";
  return null;
}

export async function currentPosition(timeout = 5000): Promise<{ latitude: number; longitude: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return null;
  try {
    const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout, maximumAge: 30_000 });
    });
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  } catch {
    return null;
  }
}

let iceCache: RTCIceServer[] | null = null;

export async function iceServers() {
  if (iceCache) return iceCache;
  try {
    const data = await api<{ iceServers: RTCIceServer[] }>("/media/ice");
    iceCache = data.iceServers;
  } catch {
    iceCache = [{ urls: "stun:stun.l.google.com:19302" }];
  }
  return iceCache;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sends one piece and retries through short network drops. Pieces must arrive in order. */
export async function sendPiece(session: Pick<MediaSession, "id" | "publishKey">, index: number, piece: Blob, attempts = 6) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const res = await fetch(`${API_BASE}/media/${session.id}/chunk?index=${index}`, {
        method: "POST",
        headers: { "x-publish-key": session.publishKey, "Content-Type": "application/octet-stream" },
        body: piece,
      });
      const json = (await res.json().catch(() => null)) as
        | { success: boolean; message?: string; data?: { received?: number; sizeBytes?: number; expected?: number } }
        | null;
      if (res.ok && json?.success) return { sizeBytes: json.data?.sizeBytes ?? 0 };
      if (res.status === 409 && typeof json?.data?.expected === "number" && json.data.expected > index) {
        return { sizeBytes: 0 };
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw Object.assign(new Error(json?.message ?? "The video piece was refused"), { final: true });
      }
      lastError = new Error(json?.message ?? `Upload failed (${res.status})`);
    } catch (err) {
      if ((err as { final?: boolean }).final) throw err;
      lastError = err;
    }
    await sleep(Math.min(8000, 800 * 2 ** attempt));
  }
  throw lastError instanceof Error ? lastError : new Error("The network is not reachable");
}

export function finishSession(session: Pick<MediaSession, "id" | "publishKey">) {
  return api<{ id: string; reference: string; status: string }>(`/media/${session.id}/finish`, {
    method: "POST",
    body: JSON.stringify({ key: session.publishKey }),
  });
}

export function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(0, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function mediaFileUrl(fileUrl: string | null) {
  return fileUrl ? `${API_BASE}${fileUrl}` : null;
}
