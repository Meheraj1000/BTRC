import type { Server, Socket } from "socket.io";
import { logger } from "../config/logger.js";
import { canWatch, closeAbandonedLive, verifyPublisher } from "../services/media.service.js";

type Session = { publisher: string | null; viewers: Set<string> };

const sessions = new Map<string, Session>();
let server: Server | null = null;

const MAX_SIGNAL_CHARS = 64_000;

function session(id: string) {
  let row = sessions.get(id);
  if (!row) {
    row = { publisher: null, viewers: new Set() };
    sessions.set(id, row);
  }
  return row;
}

function idOf(payload: unknown) {
  const id = (payload as { id?: unknown } | null)?.id;
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

function reply(ack: unknown, body: Record<string, unknown>) {
  if (typeof ack === "function") ack(body);
}

function countTo(id: string) {
  const row = sessions.get(id);
  if (row?.publisher) server?.to(row.publisher).emit("live:viewers", { id, count: row.viewers.size });
}

function dropViewer(id: string, socketId: string) {
  const row = sessions.get(id);
  if (!row?.viewers.delete(socketId)) return;
  if (row.publisher) server?.to(row.publisher).emit("live:viewer-left", { id, viewer: socketId });
  countTo(id);
}

function dropPublisher(id: string, socketId: string) {
  const row = sessions.get(id);
  if (!row || row.publisher !== socketId) return;
  row.publisher = null;
  for (const viewer of row.viewers) server?.to(viewer).emit("live:publisher-left", { id });
}

function register(socket: Socket) {
  const publishing = new Set<string>();
  const watching = new Set<string>();

  socket.on("live:publish", async (payload: unknown, ack: unknown) => {
    const id = idOf(payload);
    const key = (payload as { key?: unknown } | null)?.key;
    if (!id || typeof key !== "string" || !(await verifyPublisher(id, key))) {
      reply(ack, { ok: false });
      return;
    }
    const row = session(id);
    if (row.publisher && row.publisher !== socket.id) server?.to(row.publisher).emit("live:replaced", { id });
    row.publisher = socket.id;
    publishing.add(id);
    reply(ack, { ok: true, viewers: [...row.viewers] });
    for (const viewer of row.viewers) server?.to(viewer).emit("live:publisher-online", { id });
    countTo(id);
  });

  socket.on("live:unpublish", (payload: unknown) => {
    const id = idOf(payload);
    if (!id) return;
    publishing.delete(id);
    dropPublisher(id, socket.id);
  });

  socket.on("live:watch", async (payload: unknown, ack: unknown) => {
    const id = idOf(payload);
    const user = socket.data.user as { sub?: string; roles?: string[] } | undefined;
    const allowed = Boolean(id && user?.sub && (await canWatch({ id: user.sub, roles: user.roles ?? [] }, id!)));
    if (!id || !allowed) {
      reply(ack, { ok: false });
      logger.info("live_watch_denied", { id: socket.id, mediaId: id });
      return;
    }
    const row = session(id);
    row.viewers.add(socket.id);
    watching.add(id);
    reply(ack, { ok: true, publisherOnline: Boolean(row.publisher) });
    if (row.publisher) server?.to(row.publisher).emit("live:viewer-joined", { id, viewer: socket.id });
    countTo(id);
  });

  socket.on("live:leave", (payload: unknown) => {
    const id = idOf(payload);
    if (!id) return;
    watching.delete(id);
    dropViewer(id, socket.id);
  });

  socket.on("live:signal", (payload: unknown) => {
    const id = idOf(payload);
    const to = (payload as { to?: unknown } | null)?.to;
    const data = (payload as { data?: unknown } | null)?.data;
    if (!id || typeof to !== "string" || data == null) return;
    if (JSON.stringify(data).length > MAX_SIGNAL_CHARS) return;
    const row = sessions.get(id);
    if (!row) return;
    const fromPublisher = row.publisher === socket.id && row.viewers.has(to);
    const fromViewer = row.viewers.has(socket.id) && row.publisher === to;
    if (!fromPublisher && !fromViewer) return;
    server?.to(to).emit("live:signal", { id, from: socket.id, data });
  });

  socket.on("disconnect", () => {
    for (const id of publishing) dropPublisher(id, socket.id);
    for (const id of watching) dropViewer(id, socket.id);
  });
}

export function attachLiveVideo(io: Server) {
  server = io;
  io.on("connection", register);
  const timer = setInterval(() => {
    closeAbandonedLive().catch((err) => logger.warn("live_sweep_failed", { err }));
  }, 30_000);
  timer.unref();
}

export function liveState(id: string) {
  const row = sessions.get(id);
  return { publisherOnline: Boolean(row?.publisher), viewers: row?.viewers.size ?? 0 };
}

export function endLiveSession(id: string) {
  const row = sessions.get(id);
  if (!row) return;
  for (const viewer of row.viewers) server?.to(viewer).emit("live:ended", { id });
  if (row.publisher) server?.to(row.publisher).emit("live:ended", { id });
  sessions.delete(id);
}

export function broadcastMedia(event: "media:new" | "media:update", payload: unknown, city?: string | null) {
  server?.to("role:SUPER_ADMIN").emit(event, payload);
  server?.to("role:GOVERNMENT").emit(event, payload);
  if (city) server?.to(`place:${city}`).emit(event, payload);
}
