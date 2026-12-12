import { MediaKind, MediaStatus } from "@prisma/client";
import express, { Router } from "express";
import { z } from "zod";
import { ApiError, ok } from "../lib/apiResponse.js";
import { auditAction } from "../middlewares/audit.js";
import { authRequired, optionalAuth } from "../middlewares/auth.js";
import { mediaChunkLimiter, mediaStartLimiter } from "../middlewares/rateLimits.js";
import { requirePermission } from "../middlewares/rbac.js";
import { validate } from "../middlewares/validate.js";
import * as media from "../services/media.service.js";
import { param } from "../utils/http.js";

const router = Router();

const startBody = z.object({
  qrToken: z.string().trim().max(64).optional(),
  category: z.enum(media.MEDIA_CATEGORIES).default("OTHER"),
  note: z.string().trim().max(500).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  mimeType: z.string().trim().min(3).max(120),
});

const uploadBody = startBody.extend({
  fileName: z.string().trim().max(200).optional(),
  size: z.number().int().positive(),
});

const listQuery = z.object({
  status: z.nativeEnum(MediaStatus).optional(),
  kind: z.nativeEnum(MediaKind).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
});

const reviewBody = z.object({
  status: z.enum(["REVIEWED", "DISMISSED"]),
  note: z.string().trim().max(1000).optional(),
});

const keyBody = z.object({ key: z.string().min(10).max(200) });

router.get("/ice", (_req, res) => ok(res, { iceServers: media.iceServers() }));

router.post("/live", mediaStartLimiter, optionalAuth, validate(startBody), async (req, res, next) => {
  try {
    return ok(res, await media.startMedia(req, { ...req.body, kind: "LIVE" }), "Live video started", 201);
  } catch (err) {
    next(err);
  }
});

router.post("/upload", mediaStartLimiter, optionalAuth, validate(uploadBody), async (req, res, next) => {
  try {
    return ok(res, await media.startMedia(req, { ...req.body, kind: "UPLOAD" }), "Upload started", 201);
  } catch (err) {
    next(err);
  }
});

router.post(
  "/:id/chunk",
  mediaChunkLimiter,
  express.raw({ type: () => true, limit: "7mb" }),
  async (req, res, next) => {
    try {
      const index = Number(req.query.index);
      if (!Number.isInteger(index) || index < 0) throw new ApiError("Missing piece number", 400);
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const data = await media.appendChunk(param(req, "id"), req.get("x-publish-key") ?? "", index, body);
      return ok(res, data);
    } catch (err) {
      next(err);
    }
  },
);

router.post("/:id/finish", validate(keyBody), async (req, res, next) => {
  try {
    return ok(res, await media.finishMedia(param(req, "id"), req.body.key), "Video saved");
  } catch (err) {
    next(err);
  }
});

router.get("/mine", authRequired, async (req, res, next) => {
  try {
    return ok(res, await media.listMine(req));
  } catch (err) {
    next(err);
  }
});

/** Signed link, so a video element can play it without an Authorization header. */
router.get("/:id/file", async (req, res, next) => {
  try {
    const id = param(req, "id");
    if (!media.verifyFileLink(id, Number(req.query.exp), String(req.query.sig ?? ""))) {
      throw new ApiError("This video link has expired. Open the video again.", 403);
    }
    const file = await media.mediaFile(id);
    res.sendFile(file.path, {
      headers: { "Content-Type": file.mimeType, "Cache-Control": "private, no-store" },
    }, (err) => {
      if (err && !res.headersSent) next(new ApiError("Video not found", 404));
    });
  } catch (err) {
    next(err);
  }
});

router.get("/", authRequired, requirePermission("media.read"), validate(listQuery, "query"), async (req, res, next) => {
  try {
    return ok(res, await media.listMedia(req, req.query as z.infer<typeof listQuery>));
  } catch (err) {
    next(err);
  }
});

router.get(
  "/:id",
  authRequired,
  requirePermission("media.read"),
  auditAction("media.view", "CitizenMedia"),
  async (req, res, next) => {
    try {
      return ok(res, await media.getMedia(req, param(req, "id"), "/media"));
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id",
  authRequired,
  requirePermission("media.manage"),
  auditAction("media.review", "CitizenMedia"),
  validate(reviewBody),
  async (req, res, next) => {
    try {
      return ok(res, await media.reviewMedia(req, param(req, "id"), req.body), "Video updated");
    } catch (err) {
      next(err);
    }
  },
);

export default router;
