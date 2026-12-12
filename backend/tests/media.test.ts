import { promises as fs } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/lib/prisma.js";
import { mediaDir } from "../src/services/media.service.js";

const app = createApp();
const DEMO_PASSWORD = "Demo@12345";
const created: string[] = [];

async function login(email: string) {
  const res = await request(app).post("/api/auth/login").send({ email, password: DEMO_PASSWORD });
  return res.body.data?.accessToken as string;
}

async function dhakaQr() {
  const bus = await prisma.bus.findFirst({
    where: { deletedAt: null, qrToken: { not: null }, route: { is: { city: "Dhaka" } } },
    select: { qrToken: true, registrationNo: true },
  });
  if (!bus?.qrToken) throw new Error("Seed a Dhaka bus with a QR token first");
  return bus;
}

afterAll(async () => {
  for (const id of created) {
    await prisma.notification.deleteMany({ where: { payload: { path: ["mediaId"], equals: id } } });
    const row = await prisma.citizenMedia.findUnique({ where: { id }, select: { id: true } });
    if (row) await prisma.citizenMedia.delete({ where: { id } });
    for (const ext of [".webm", ".mp4"]) await fs.rm(path.join(mediaDir(), `${id}${ext}`), { force: true });
  }
});

describe("Citizen video", () => {
  it("lets anyone go live from a bus QR, saves every piece, and limits watchers to the bus's place", async () => {
    const bus = await dhakaQr();
    const start = await request(app)
      .post("/api/media/live")
      .send({ qrToken: bus.qrToken, category: "SAFETY", mimeType: "video/webm;codecs=vp8,opus" });
    expect(start.status).toBe(201);
    const { id, publishKey, reference } = start.body.data as { id: string; publishKey: string; reference: string };
    created.push(id);
    expect(reference).toMatch(/^VID-\d{8}-[0-9A-F]{6}$/);

    const piece = Buffer.from("first-piece");
    const first = await request(app)
      .post(`/api/media/${id}/chunk?index=0`)
      .set("x-publish-key", publishKey)
      .set("Content-Type", "application/octet-stream")
      .send(piece);
    expect(first.status).toBe(200);
    const repeat = await request(app)
      .post(`/api/media/${id}/chunk?index=0`)
      .set("x-publish-key", publishKey)
      .set("Content-Type", "application/octet-stream")
      .send(piece);
    expect(repeat.body.data.received).toBe(1);
    const skipped = await request(app)
      .post(`/api/media/${id}/chunk?index=5`)
      .set("x-publish-key", publishKey)
      .set("Content-Type", "application/octet-stream")
      .send(piece);
    expect(skipped.status).toBe(409);
    const forged = await request(app)
      .post(`/api/media/${id}/chunk?index=1`)
      .set("x-publish-key", "not-the-key-at-all")
      .set("Content-Type", "application/octet-stream")
      .send(piece);
    expect(forged.status).toBe(404);

    const dhaka = await login("police@nirapad.gov.bd");
    const ctg = await login("police.ctg@nirapad.gov.bd");
    const passenger = await login("passenger.fatima@demo.bd");

    const list = await request(app).get("/api/media").set("Authorization", `Bearer ${dhaka}`);
    expect(list.status).toBe(200);
    expect((list.body.data.live as Array<{ id: string }>).some((row) => row.id === id)).toBe(true);

    const otherPlace = await request(app).get(`/api/media/${id}`).set("Authorization", `Bearer ${ctg}`);
    expect(otherPlace.status).toBe(403);
    const ctgList = await request(app).get("/api/media").set("Authorization", `Bearer ${ctg}`);
    expect((ctgList.body.data.items as Array<{ id: string }>).some((row) => row.id === id)).toBe(false);
    const denied = await request(app).get("/api/media").set("Authorization", `Bearer ${passenger}`);
    expect(denied.status).toBe(403);

    const finish = await request(app).post(`/api/media/${id}/finish`).send({ key: publishKey });
    expect(finish.status).toBe(200);
    expect(finish.body.data.status).toBe("READY");

    const detail = await request(app).get(`/api/media/${id}`).set("Authorization", `Bearer ${dhaka}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.city).toBe("Dhaka");
    expect(detail.body.data.bus.registrationNo).toBe(bus.registrationNo);
    expect(detail.body.data.anonymous).toBe(true);
    const fileUrl = detail.body.data.fileUrl as string;
    const file = await request(app)
      .get(`/api${fileUrl}`)
      .buffer(true)
      .parse((res, done) => {
        const parts: Buffer[] = [];
        res.on("data", (part: Buffer) => parts.push(part));
        res.on("end", () => done(null, Buffer.concat(parts)));
      });
    expect(file.status).toBe(200);
    expect((file.body as Buffer).toString()).toBe("first-piece");
    const tampered = await request(app).get(`/api${fileUrl.replace(/sig=[0-9a-f]{4}/, "sig=0000")}`);
    expect(tampered.status).toBe(403);

    const review = await request(app)
      .patch(`/api/media/${id}`)
      .set("Authorization", `Bearer ${dhaka}`)
      .send({ status: "REVIEWED", note: "Checked" });
    expect(review.status).toBe(200);
    expect(review.body.data.status).toBe("REVIEWED");
  });

  it("needs a sign-in to share video without a QR code, and lists a user's own uploads", async () => {
    const anonymous = await request(app)
      .post("/api/media/upload")
      .send({ category: "OTHER", mimeType: "video/mp4", size: 10 });
    expect(anonymous.status).toBe(401);

    const passenger = await login("passenger.fatima@demo.bd");
    const start = await request(app)
      .post("/api/media/upload")
      .set("Authorization", `Bearer ${passenger}`)
      .send({ category: "ACCIDENT", mimeType: "video/mp4", size: 10, fileName: "clip.mp4", latitude: 23.75, longitude: 90.39 });
    expect(start.status).toBe(201);
    created.push(start.body.data.id);

    const unsupported = await request(app)
      .post("/api/media/upload")
      .set("Authorization", `Bearer ${passenger}`)
      .send({ category: "OTHER", mimeType: "application/zip", size: 10 });
    expect(unsupported.status).toBe(415);

    const mine = await request(app).get("/api/media/mine").set("Authorization", `Bearer ${passenger}`);
    expect(mine.status).toBe(200);
    expect((mine.body.data.items as Array<{ id: string }>).some((row) => row.id === start.body.data.id)).toBe(true);
  });
});
