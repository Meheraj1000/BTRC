import { NextRequest } from "next/server";

export const OFFLINE =
  "The API service is temporarily unavailable. Please try again later.";

let cached: { origin: string; at: number } | null = null;

export async function resolveOrigin(fresh = false) {
  const fallback = (process.env.API_ORIGIN ?? "").replace(/\/$/, "");
  if (fallback) return fallback;
  if (!fresh && cached && Date.now() - cached.at < 4000) return cached.origin;
  const connection = process.env.EDGE_CONFIG;
  if (!connection) return fallback;
  try {
    const endpoint = new URL(connection);
    const token = endpoint.searchParams.get("token") ?? "";
    const itemUrl = `${endpoint.origin}${endpoint.pathname.replace(/\/$/, "")}/item/origin`;
    const res = await fetch(itemUrl, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      cache: "no-store",
    });
    if (res.ok) {
      const value = (await res.json()) as unknown;
      if (typeof value === "string" && value.startsWith("https://")) {
        const origin = value.replace(/\/$/, "");
        cached = { origin, at: Date.now() };
        return origin;
      }
    }
  } catch {
    // The last deployed address is still usable when the live record cannot be read.
  }
  return fallback;
}

export async function proxyUpstream(req: NextRequest, basePath: string) {
  const upstream = await resolveOrigin();
  if (!upstream) return offline();
  const url = new URL(req.url);
  const headers = new Headers();
  const contentType = req.headers.get("content-type");
  const accept = req.headers.get("accept");
  const authorization = req.headers.get("authorization");
  const language = req.headers.get("accept-language");
  if (contentType) headers.set("content-type", contentType);
  if (accept) headers.set("accept", accept);
  if (authorization) headers.set("authorization", authorization);
  if (language) headers.set("accept-language", language);
  const publishKey = req.headers.get("x-publish-key");
  const range = req.headers.get("range");
  if (publishKey) headers.set("x-publish-key", publishKey);
  if (range) headers.set("range", range);
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const real = req.headers.get("x-real-ip")?.trim() ?? "";
  const ip = /^[0-9a-f.:]{3,64}$/i.test(forwarded) ? forwarded : /^[0-9a-f.:]{3,64}$/i.test(real) ? real : "";
  if (ip) headers.set("x-nirapad-client", ip);

  const method = req.method.toUpperCase();
  const init: RequestInit = { method, headers, redirect: "manual" };
  if (method !== "GET" && method !== "HEAD") init.body = await req.arrayBuffer();

  const first = await forward(`${upstream}${basePath}${url.search}`, basePath, init);
  if (first.response) return first.response;
  // A tunnel that restarted publishes a new address. Requests that never reached the API are safe to repeat.
  const safe = method === "GET" || method === "HEAD" || !first.timedOut;
  if (!safe) return offline();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const next = await resolveOrigin(true);
  if (!next) return offline();
  const second = await forward(`${next}${basePath}${url.search}`, basePath, init);
  return second.response ?? offline();
}

function offline() {
  return Response.json({ success: false, message: OFFLINE, data: null }, { status: 503 });
}

async function forward(
  target: string,
  basePath: string,
  init: RequestInit,
): Promise<{ response: Response | null; timedOut: boolean }> {
  try {
    const mediaFile = /\/media\/[^/]+\/file$/.test(basePath);
    const res = await fetch(target, { ...init, signal: AbortSignal.timeout(mediaFile ? 300_000 : 20_000) });
    const type = res.headers.get("content-type") ?? "";
    const disposition = res.headers.get("content-disposition");
    if (/^(video|image)\//i.test(type) && res.body) {
      const out = new Headers({ "content-type": type, "cache-control": "private, no-store" });
      for (const name of ["content-length", "content-range", "accept-ranges"]) {
        const value = res.headers.get(name);
        if (value) out.set(name, value);
      }
      return { response: new Response(res.body, { status: res.status, headers: out }), timedOut: false };
    }
    const body = await res.arrayBuffer();
    const download = Boolean(disposition) || /csv|pdf|sheet|excel|octet-stream|zip/i.test(type);
    const jsonRoute = basePath.startsWith("/api/");
    if (jsonRoute && !download && (!type.includes("application/json") || body.byteLength === 0)) {
      return { response: null, timedOut: false };
    }
    const out = new Headers();
    if (type) out.set("content-type", type);
    if (disposition) out.set("content-disposition", disposition);
    out.set("cache-control", "no-store");
    return { response: new Response(body, { status: res.status, headers: out }), timedOut: false };
  } catch (err) {
    return { response: null, timedOut: err instanceof Error && err.name === "TimeoutError" };
  }
}
