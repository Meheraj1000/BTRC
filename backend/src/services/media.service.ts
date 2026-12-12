import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import type { CitizenMedia, MediaKind, MediaStatus, Prisma, RoleCode } from "@prisma/client";
import type { Request } from "express";
import { env } from "../config/env.js";
import { ApiError } from "../lib/apiResponse.js";
import { prisma } from "../lib/prisma.js";
import { broadcastMedia, endLiveSession, liveState } from "../lib/liveVideo.js";
import { hasPermission } from "../utils/permissions.js";
import { canonicalCity, isPlaceScopedPolice, policeCityScope, resolvePlace } from "../utils/policeArea.js";
import { toCamera } from "./camera.service.js";
import { notifyRoles } from "./notification.service.js";

export const MEDIA_CATEGORIES = ["SAFETY", "HARASSMENT", "ACCIDENT", "RECKLESS_DRIVING", "OVERCROWDING", "OTHER"] as const;

const EXTENSIONS: Record<string, string> = {
  "video/webm": ".webm",
  "video/mp4": ".mp4",
  "video/quicktime": ".mov",
  "video/3gpp": ".3gp",
  "video/x-matroska": ".mkv",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const FILE_LINK_SECONDS = 30 * 60;
const MAX_CHUNK_BYTES = 6 * 1024 * 1024;

export const mediaDir = () => path.resolve(env.MEDIA_DIR);
const maxBytes = () => env.MAX_VIDEO_MB * 1024 * 1024;

export function baseMime(value: string) {
  return value.split(";")[0].trim().toLowerCase();
}

function filePath(row: Pick<CitizenMedia, "id" | "mimeType">) {
  return path.join(mediaDir(), `${row.id}${EXTENSIONS[baseMime(row.mimeType)] ?? ".bin"}`);
}

function hashKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

function sameHash(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function newReference() {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  return `VID-${day}-${randomBytes(3).toString("hex").toUpperCase()}`;
}

const include = {
  bus: {
    select: {
      id: true,
      registrationNo: true,
      route: { select: { code: true, name: true } },
      company: { select: { name: true } },
    },
  },
  reporter: { select: { fullName: true } },
} satisfies Prisma.CitizenMediaInclude;

type MediaRow = Prisma.CitizenMediaGetPayload<{ include: typeof include }>;

export function toMedia(row: MediaRow) {
  const live = liveState(row.id);
  return {
    id: row.id,
    reference: row.reference,
    kind: row.kind,
    origin: row.origin,
    status: row.status,
    category: row.category,
    note: row.note,
    city: row.city,
    latitude: row.latitude,
    longitude: row.longitude,
    mimeType: baseMime(row.mimeType),
    fileName: row.fileName,
    sizeBytes: row.sizeBytes,
    anonymous: row.anonymous,
    reporterName: row.anonymous ? null : row.reporter?.fullName ?? null,
    bus: row.bus
      ? {
          id: row.bus.id,
          registrationNo: row.bus.registrationNo,
          routeCode: row.bus.route?.code ?? null,
          routeName: row.bus.route?.name ?? null,
          company: row.bus.company?.name ?? null,
        }
      : null,
    reviewNote: row.reviewNote,
    reviewedAt: row.reviewedAt,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    createdAt: row.createdAt,
    publisherOnline: live.publisherOnline,
    viewers: live.viewers,
  };
}

export function signFileLink(id: string, now = Date.now()) {
  const exp = Math.floor(now / 1000) + FILE_LINK_SECONDS;
  const sig = createHmac("sha256", env.JWT_SECRET).update(`${id}.${exp}`).digest("hex");
  return { exp, sig };
}

export function verifyFileLink(id: string, exp: number, sig: string, now = Date.now()) {
  if (!Number.isFinite(exp) || exp < Math.floor(now / 1000)) return false;
  const expected = createHmac("sha256", env.JWT_SECRET).update(`${id}.${exp}`).digest("hex");
  return sameHash(expected, sig);
}

/** Null means every place; an empty list means none. */
export async function mediaCityScope(user: { id: string; roles: RoleCode[] | string[] }) {
  if (!isPlaceScopedPolice(user.roles)) return null;
  const rows = await prisma.policeArea.findMany({ where: { userId: user.id }, select: { city: true } });
  return rows.map((row) => canonicalCity(row.city));
}

function inScope(cities: string[] | null, city: string | null) {
  if (!cities) return true;
  return Boolean(city && cities.some((item) => item.toLowerCase() === city.toLowerCase()));
}

export async function canWatch(user: { id: string; roles: string[] } | undefined, mediaId: string) {
  if (!user || !hasPermission(user.roles as RoleCode[], "media.read")) return false;
  const row = await prisma.citizenMedia.findUnique({ where: { id: mediaId }, select: { city: true } });
  if (!row) return false;
  return inScope(await mediaCityScope(user), row.city);
}

export async function startMedia(
  req: Request,
  input: {
    kind: MediaKind;
    qrToken?: string;
    category: string;
    note?: string;
    latitude?: number;
    longitude?: number;
    mimeType: string;
    fileName?: string;
    size?: number;
  },
) {
  const mime = baseMime(input.mimeType);
  if (!EXTENSIONS[mime]) throw new ApiError("This file type is not supported. Send a video or a photo.", 415);
  if (input.kind === "LIVE" && !mime.startsWith("video/")) throw new ApiError("Live sharing needs video", 415);
  if (input.size != null && input.size > maxBytes()) {
    throw new ApiError(`The file is larger than ${env.MAX_VIDEO_MB} MB`, 413);
  }

  let bus: { id: string; latestLoc: { latitude: unknown; longitude: unknown } | null } | null = null;
  if (input.qrToken) {
    const token = input.qrToken.trim().toLowerCase();
    if (!/^[a-f0-9]{16,64}$/.test(token)) throw new ApiError("Invalid QR code", 404);
    bus = await prisma.bus.findFirst({
      where: { qrToken: token, deletedAt: null },
      select: { id: true, latestLoc: { select: { latitude: true, longitude: true } } },
    });
    if (!bus) throw new ApiError("Vehicle not found for this QR code", 404);
  } else if (!req.user) {
    throw new ApiError("Sign in to share video without scanning a bus QR code", 401);
  }

  const hasPoint = Number.isFinite(input.latitude) && Number.isFinite(input.longitude);
  const latitude = hasPoint ? input.latitude! : bus?.latestLoc ? Number(bus.latestLoc.latitude) : null;
  const longitude = hasPoint ? input.longitude! : bus?.latestLoc ? Number(bus.latestLoc.longitude) : null;
  const city = await resolvePlace({ busId: bus?.id ?? null, latitude, longitude });

  const key = randomBytes(24).toString("hex");
  await fs.mkdir(mediaDir(), { recursive: true });
  const row = await prisma.citizenMedia.create({
    data: {
      reference: newReference(),
      kind: input.kind,
      origin: bus ? "QR_SCAN" : "DIRECT",
      status: input.kind === "LIVE" ? "LIVE" : "RECEIVING",
      category: (MEDIA_CATEGORIES as readonly string[]).includes(input.category) ? input.category : "OTHER",
      note: input.note?.trim() || null,
      busId: bus?.id ?? null,
      reporterId: req.user?.id ?? null,
      anonymous: !req.user,
      city,
      latitude,
      longitude,
      mimeType: mime,
      fileName: input.fileName?.slice(0, 200) ?? null,
      expectedSize: input.size ?? null,
      publishHash: hashKey(key),
    },
    include,
  });
  await fs.writeFile(filePath(row), Buffer.alloc(0));

  const dto = toMedia(row);
  if (row.kind === "LIVE") {
    broadcastMedia("media:new", dto, row.city);
    const where = row.bus ? ` from bus ${row.bus.registrationNo}` : "";
    await notifyRoles(["SUPER_ADMIN", "GOVERNMENT", "POLICE"], {
      type: "SOS",
      title: "Live video started",
      body: `A passenger started live video${where}${row.city ? ` in ${row.city}` : ""}. Open Citizen video to watch.`,
      payload: { mediaId: row.id, busId: row.busId, city: row.city, latitude, longitude },
    }).catch(() => undefined);
  }

  return {
    id: row.id,
    reference: row.reference,
    publishKey: key,
    maxChunkBytes: MAX_CHUNK_BYTES,
    maxBytes: maxBytes(),
  };
}

async function publishable(id: string, key: string) {
  const row = await prisma.citizenMedia.findUnique({ where: { id } });
  if (!row || !key || !sameHash(row.publishHash, hashKey(key))) throw new ApiError("Video session not found", 404);
  return row;
}

export async function verifyPublisher(id: string, key: string) {
  try {
    const row = await publishable(id, key);
    return row.kind === "LIVE" && row.status === "LIVE";
  } catch {
    return false;
  }
}

export async function appendChunk(id: string, key: string, index: number, body: Buffer) {
  const row = await publishable(id, key);
  if (row.status !== "LIVE" && row.status !== "RECEIVING") throw new ApiError("This video is already finished", 409);
  if (index < row.chunkCount) return { received: row.chunkCount, sizeBytes: row.sizeBytes };
  if (index > row.chunkCount) throw new ApiError("Video piece arrived out of order", 409, { expected: row.chunkCount });
  if (body.length === 0) throw new ApiError("Empty video piece", 400);
  if (body.length > MAX_CHUNK_BYTES) throw new ApiError("Video piece is too large", 413);
  if (row.sizeBytes + body.length > maxBytes()) {
    throw new ApiError(`The video is larger than ${env.MAX_VIDEO_MB} MB`, 413);
  }

  const claimed = await prisma.citizenMedia.updateMany({
    where: { id, chunkCount: index },
    data: { chunkCount: index + 1, sizeBytes: { increment: body.length } },
  });
  if (claimed.count === 0) {
    const now = await prisma.citizenMedia.findUnique({ where: { id }, select: { chunkCount: true, sizeBytes: true } });
    return { received: now?.chunkCount ?? index, sizeBytes: now?.sizeBytes ?? row.sizeBytes };
  }
  await fs.appendFile(filePath(row), body);
  return { received: index + 1, sizeBytes: row.sizeBytes + body.length };
}

export async function finishMedia(id: string, key: string) {
  const row = await publishable(id, key);
  if (row.status !== "LIVE" && row.status !== "RECEIVING") return { id: row.id, reference: row.reference, status: row.status };
  return closeMedia(row.id);
}

export async function closeMedia(id: string) {
  const row = await prisma.citizenMedia.update({
    where: { id },
    data: { status: "READY", endedAt: new Date() },
    include,
  });
  endLiveSession(row.id);
  const dto = toMedia(row);
  broadcastMedia(row.kind === "UPLOAD" ? "media:new" : "media:update", dto, row.city);
  if (row.kind === "UPLOAD") {
    await notifyRoles(["SUPER_ADMIN", "GOVERNMENT", "POLICE"], {
      type: "SOS",
      title: "Passenger video received",
      body: `${row.reference}${row.bus ? ` · bus ${row.bus.registrationNo}` : ""}${row.city ? ` · ${row.city}` : ""}. Open Citizen video to review.`,
      payload: { mediaId: row.id, busId: row.busId, city: row.city, latitude: row.latitude, longitude: row.longitude },
    }).catch(() => undefined);
  }
  return { id: row.id, reference: row.reference, status: row.status };
}

/** Live sessions whose phone stopped sending are closed so the recording becomes reviewable. */
export async function closeAbandonedLive(idleMs = 90_000) {
  const rows = await prisma.citizenMedia.findMany({
    where: { kind: "LIVE", status: "LIVE", updatedAt: { lt: new Date(Date.now() - idleMs) } },
    select: { id: true },
  });
  for (const row of rows) {
    if (!liveState(row.id).publisherOnline) await closeMedia(row.id).catch(() => undefined);
  }
}

function scopeWhere(cities: string[] | null): Prisma.CitizenMediaWhereInput {
  if (!cities) return {};
  if (cities.length === 0) return { id: "00000000-0000-0000-0000-000000000000" };
  return { city: { in: cities, mode: "insensitive" } };
}

export async function listMedia(req: Request, query: { status?: MediaStatus; kind?: MediaKind; page?: number; pageSize?: number }) {
  const cities = await policeCityScope(req);
  const page = Math.max(1, query.page ?? 1);
  const pageSize = Math.min(50, Math.max(1, query.pageSize ?? 20));
  const where: Prisma.CitizenMediaWhereInput = {
    ...scopeWhere(cities),
    ...(query.status ? { status: query.status } : {}),
    ...(query.kind ? { kind: query.kind } : {}),
  };
  const [rows, total, live] = await Promise.all([
    prisma.citizenMedia.findMany({
      where,
      include,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.citizenMedia.count({ where }),
    prisma.citizenMedia.findMany({
      where: { ...scopeWhere(cities), status: "LIVE" },
      include,
      orderBy: { startedAt: "desc" },
      take: 20,
    }),
  ]);
  return { items: rows.map(toMedia), total, page, pageSize, live: live.map(toMedia) };
}

async function scopedRow(req: Request, id: string) {
  const row = await prisma.citizenMedia.findUnique({ where: { id }, include });
  if (!row) throw new ApiError("Video not found", 404);
  const cities = await policeCityScope(req);
  if (!inScope(cities, row.city)) throw new ApiError("This video is outside your assigned place", 403);
  return row;
}

function distance(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(h));
}

export async function getMedia(req: Request, id: string, fileBase: string) {
  const row = await scopedRow(req, id);
  const link = signFileLink(row.id);
  let cameras: Array<ReturnType<typeof toCamera> & { distanceM: number | null }> = [];
  if (row.city) {
    const rows = await prisma.streetCamera.findMany({ where: { city: { equals: row.city, mode: "insensitive" } } });
    cameras = rows
      .map((camera) => ({
        ...toCamera(camera, true),
        distanceM: row.latitude != null && row.longitude != null
          ? Math.round(distance(row.latitude, row.longitude, camera.latitude, camera.longitude))
          : null,
      }))
      .sort((a, b) => (a.distanceM ?? 0) - (b.distanceM ?? 0))
      .slice(0, 3);
  }
  return {
    ...toMedia(row),
    fileUrl: row.sizeBytes > 0 ? `${fileBase}/${row.id}/file?exp=${link.exp}&sig=${link.sig}` : null,
    nearbyCameras: cameras,
  };
}

export async function reviewMedia(req: Request, id: string, body: { status: "REVIEWED" | "DISMISSED"; note?: string }) {
  const row = await scopedRow(req, id);
  if (row.status === "LIVE" || row.status === "RECEIVING") {
    throw new ApiError("Wait until the video has finished before reviewing it", 409);
  }
  const updated = await prisma.citizenMedia.update({
    where: { id: row.id },
    data: {
      status: body.status,
      reviewNote: body.note?.trim() || null,
      reviewedById: req.user?.id ?? null,
      reviewedAt: new Date(),
    },
    include,
  });
  const dto = toMedia(updated);
  broadcastMedia("media:update", dto, updated.city);
  return dto;
}

export async function listMine(req: Request) {
  if (!req.user) throw new ApiError("Authentication required", 401);
  const rows = await prisma.citizenMedia.findMany({
    where: { reporterId: req.user.id },
    include,
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  return {
    items: rows.map((row) => {
      const dto = toMedia(row);
      return {
        id: dto.id,
        reference: dto.reference,
        kind: dto.kind,
        status: dto.status,
        category: dto.category,
        bus: dto.bus,
        sizeBytes: dto.sizeBytes,
        createdAt: dto.createdAt,
        reviewedAt: dto.reviewedAt,
      };
    }),
  };
}

export async function mediaFile(id: string) {
  const row = await prisma.citizenMedia.findUnique({ where: { id }, select: { id: true, mimeType: true, sizeBytes: true } });
  if (!row || row.sizeBytes === 0) throw new ApiError("Video not found", 404);
  return { path: filePath(row), mimeType: baseMime(row.mimeType) };
}

export function iceServers() {
  const fallback = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  if (!env.WEBRTC_ICE_SERVERS) return fallback;
  try {
    const parsed = JSON.parse(env.WEBRTC_ICE_SERVERS) as unknown;
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : fallback;
  } catch {
    return fallback;
  }
}
