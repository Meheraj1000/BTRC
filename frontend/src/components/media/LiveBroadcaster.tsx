"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Radio, RefreshCw, Square } from "lucide-react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import {
  MEDIA_CATEGORIES,
  cameraProblem,
  currentPosition,
  finishSession,
  formatBytes,
  formatDuration,
  iceServers,
  recorderType,
  sendPiece,
  type MediaCategory,
  type MediaSession,
} from "@/lib/media";
import { getSocket } from "@/lib/socket";

type Phase = "idle" | "preview" | "starting" | "live" | "saving" | "done";

type Signal = { id: string; from: string; data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } };

export function LiveBroadcaster({ qrToken, busLabel }: { qrToken?: string; busLabel?: string }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("idle");
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [category, setCategory] = useState<MediaCategory>("SAFETY");
  const [note, setNote] = useState("");
  const [shareLocation, setShareLocation] = useState(true);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [reference, setReference] = useState("");
  const [viewers, setViewers] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [savedBytes, setSavedBytes] = useState(0);
  const [waiting, setWaiting] = useState(0);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sessionRef = useRef<MediaSession | null>(null);
  const queueRef = useRef<Blob[]>([]);
  const indexRef = useRef(0);
  const pumpRef = useRef<Promise<void>>(Promise.resolve());
  const peersRef = useRef(new Map<string, RTCPeerConnection>());
  const iceRef = useRef<RTCIceServer[]>([]);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const startedRef = useRef(0);
  const phaseRef = useRef<Phase>("idle");
  phaseRef.current = phase;

  const problem = cameraProblem();

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  async function openCamera(mode = facing) {
    setError("");
    stopTracks();
    const video = { facingMode: { ideal: mode }, width: { ideal: 1280 }, height: { ideal: 720 } };
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: true });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
        setWarning(t("Microphone is off, so the video has no sound."));
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setPhase("preview");
    } catch {
      setError(t("The camera did not open. Allow camera access in the browser settings, or upload a video instead."));
      setPhase("idle");
    }
  }

  function flip() {
    const next = facing === "environment" ? "user" : "environment";
    setFacing(next);
    void openCamera(next);
  }

  const drain = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) return;
    while (queueRef.current.length > 0) {
      const piece = queueRef.current[0];
      try {
        const result = await sendPiece(session, indexRef.current, piece);
        queueRef.current.shift();
        indexRef.current += 1;
        if (result.sizeBytes) setSavedBytes(result.sizeBytes);
        setWarning("");
      } catch (err) {
        setWarning(err instanceof Error ? err.message : t("The network is not reachable"));
        break;
      } finally {
        setWaiting(queueRef.current.length);
      }
    }
  }, [t]);

  const pump = useCallback(() => {
    pumpRef.current = pumpRef.current.then(drain);
    return pumpRef.current;
  }, [drain]);

  const closePeer = useCallback((viewer: string) => {
    peersRef.current.get(viewer)?.close();
    peersRef.current.delete(viewer);
  }, []);

  const connectViewer = useCallback(async (viewer: string) => {
    const session = sessionRef.current;
    const stream = streamRef.current;
    if (!session || !stream) return;
    closePeer(viewer);
    const socket = getSocket();
    const pc = new RTCPeerConnection({ iceServers: iceRef.current });
    peersRef.current.set(viewer, pc);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    pc.onicecandidate = (event) => {
      if (event.candidate) socket.emit("live:signal", { id: session.id, to: viewer, data: { candidate: event.candidate.toJSON() } });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") closePeer(viewer);
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("live:signal", { id: session.id, to: viewer, data: { sdp: pc.localDescription } });
  }, [closePeer]);

  useEffect(() => {
    const socket = getSocket();
    const mine = (payload: { id?: string }) => payload?.id === sessionRef.current?.id;
    const onJoin = (payload: { id: string; viewer: string }) => {
      if (mine(payload)) void connectViewer(payload.viewer);
    };
    const onLeft = (payload: { id: string; viewer: string }) => {
      if (mine(payload)) closePeer(payload.viewer);
    };
    const onCount = (payload: { id: string; count: number }) => {
      if (mine(payload)) setViewers(payload.count);
    };
    const onSignal = (payload: Signal) => {
      if (!mine(payload)) return;
      const pc = peersRef.current.get(payload.from);
      if (!pc) return;
      if (payload.data.sdp) void pc.setRemoteDescription(payload.data.sdp).catch(() => undefined);
      if (payload.data.candidate) void pc.addIceCandidate(payload.data.candidate).catch(() => undefined);
    };
    const onReconnect = () => {
      const session = sessionRef.current;
      if (!session || phaseRef.current !== "live") return;
      socket.emit("live:publish", { id: session.id, key: session.publishKey }, (ack: { ok: boolean; viewers?: string[] }) => {
        ack?.viewers?.forEach((viewer) => void connectViewer(viewer));
      });
    };
    socket.on("live:viewer-joined", onJoin);
    socket.on("live:viewer-left", onLeft);
    socket.on("live:viewers", onCount);
    socket.on("live:signal", onSignal);
    socket.on("connect", onReconnect);
    return () => {
      socket.off("live:viewer-joined", onJoin);
      socket.off("live:viewer-left", onLeft);
      socket.off("live:viewers", onCount);
      socket.off("live:signal", onSignal);
      socket.off("connect", onReconnect);
    };
  }, [closePeer, connectViewer]);

  useEffect(() => {
    if (phase !== "live") return;
    const timer = setInterval(() => setElapsed((Date.now() - startedRef.current) / 1000), 1000);
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      clearInterval(timer);
      window.removeEventListener("beforeunload", warn);
    };
  }, [phase]);

  async function goLive() {
    const stream = streamRef.current;
    const type = recorderType();
    if (!stream || !type) return;
    setPhase("starting");
    setError("");
    try {
      const position = shareLocation ? await currentPosition() : null;
      const session = await api<MediaSession>("/media/live", {
        method: "POST",
        body: JSON.stringify({
          ...(qrToken ? { qrToken } : {}),
          category,
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(position ?? {}),
          mimeType: type,
        }),
      });
      sessionRef.current = session;
      queueRef.current = [];
      indexRef.current = 0;
      setReference(session.reference);
      setSavedBytes(0);
      iceRef.current = await iceServers();

      const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 1_200_000 });
      recorder.ondataavailable = (event) => {
        if (event.data.size === 0) return;
        queueRef.current.push(event.data);
        setWaiting(queueRef.current.length);
        void pump();
      };
      recorderRef.current = recorder;
      recorder.start(3000);

      getSocket().emit("live:publish", { id: session.id, key: session.publishKey }, (ack: { ok: boolean; viewers?: string[] }) => {
        ack?.viewers?.forEach((viewer) => void connectViewer(viewer));
      });
      const lock = (navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock;
      wakeRef.current = lock ? await lock.request("screen").catch(() => null) : null;
      startedRef.current = Date.now();
      setElapsed(0);
      setPhase("live");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Live video did not start"));
      setPhase("preview");
    }
  }

  async function stopLive() {
    const session = sessionRef.current;
    const recorder = recorderRef.current;
    setPhase("saving");
    if (recorder && recorder.state !== "inactive") {
      await new Promise<void>((resolve) => {
        recorder.addEventListener("stop", () => resolve(), { once: true });
        recorder.stop();
      });
    }
    getSocket().emit("live:unpublish", { id: session?.id });
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    stopTracks();
    await wakeRef.current?.release().catch(() => undefined);
    wakeRef.current = null;
    await pump();
    if (queueRef.current.length > 0) await pump();
    if (session) await finishSession(session).catch(() => undefined);
    setPhase("done");
  }

  useEffect(() => () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    peersRef.current.forEach((pc) => pc.close());
    streamRef.current?.getTracks().forEach((track) => track.stop());
    void wakeRef.current?.release().catch(() => undefined);
  }, []);

  if (problem) {
    return <p className="rounded-xl bg-[var(--surface-secondary)] p-3 text-sm">{t(problem)}</p>;
  }

  const live = phase === "live";

  return (
    <div className="space-y-3">
      <div className={`relative overflow-hidden rounded-xl bg-[var(--ink-950)] ${phase === "idle" || phase === "done" ? "hidden" : ""}`}>
        <video ref={videoRef} className="aspect-[3/4] max-h-[60vh] w-full object-cover sm:aspect-video" muted playsInline autoPlay />
        {live && (
          <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-gradient-to-b from-black/70 to-transparent p-3 text-white">
            <span className="inline-flex items-center gap-2 rounded-full bg-[var(--error)] px-3 py-1 text-xs font-bold tracking-wide">
              <span className="h-2 w-2 animate-pulse rounded-full bg-white" aria-hidden /> LIVE · {formatDuration(elapsed)}
            </span>
            <span className="rounded-full bg-black/50 px-3 py-1 text-xs">
              {viewers} {t("watching")}
            </span>
          </div>
        )}
        {phase === "preview" && (
          <button type="button" className="btn absolute right-3 top-3 bg-black/50 text-white" onClick={flip} aria-label={t("Switch camera")}>
            <RefreshCw className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>

      {error && <p className="rounded-xl bg-[var(--error-bg)] p-3 text-sm text-[var(--error)]" role="alert">{error}</p>}
      {warning && <p className="text-xs text-[var(--text-muted)]" role="status">{warning}</p>}

      {(phase === "idle" || phase === "preview") && (
        <div className="space-y-3">
          <label className="block text-sm font-medium" htmlFor="live-category">{t("What is happening?")}</label>
          <select id="live-category" className="input" value={category} onChange={(e) => setCategory(e.target.value as MediaCategory)}>
            {MEDIA_CATEGORIES.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
          <textarea
            className="input min-h-20"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder={t("Optional details for monitors")}
            aria-label={t("Details")}
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={shareLocation} onChange={(e) => setShareLocation(e.target.checked)} />
            {t("Share my location with the video")}
          </label>
        </div>
      )}

      {phase === "idle" && (
        <button type="button" className="btn btn-primary w-full py-3 text-base" onClick={() => void openCamera()}>
          <Camera className="h-5 w-5" aria-hidden /> {t("Open camera")}
        </button>
      )}
      {phase === "preview" && (
        <button type="button" className="btn btn-danger w-full py-3 text-base" onClick={() => void goLive()}>
          <Radio className="h-5 w-5" aria-hidden /> {busLabel ? `${t("Go live from")} ${busLabel}` : t("Go live")}
        </button>
      )}
      {phase === "starting" && <p className="text-sm">{t("Starting live video…")}</p>}
      {live && (
        <div className="space-y-2">
          <p className="text-sm">
            {t("Monitoring desks can watch now. The video is also saved as it is recorded, so it stays safe even if this phone goes offline.")}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {t("Reference:")} {reference} · {t("Saved")} {formatBytes(savedBytes)}
            {waiting > 1 ? ` · ${waiting} ${t("pieces waiting for the network")}` : ""}
          </p>
          <button type="button" className="btn btn-ghost w-full border border-[var(--border)] py-3" onClick={() => void stopLive()}>
            <Square className="h-4 w-4" aria-hidden /> {t("Stop and save")}
          </button>
        </div>
      )}
      {phase === "saving" && <p className="text-sm">{t("Saving the last part of the video…")}</p>}
      {phase === "done" && (
        <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface-secondary)] p-3 text-sm" role="status">
          <p className="font-semibold">{t("Video saved")}</p>
          <p>{t("Reference:")} {reference} · {formatBytes(savedBytes)}</p>
          {queueRef.current.length > 0 && (
            <p className="text-[var(--error)]">{t("Some of the last seconds could not be sent because the network dropped.")}</p>
          )}
          <button type="button" className="btn btn-ghost" onClick={() => { setPhase("idle"); setReference(""); setWarning(""); }}>
            {t("Start another video")}
          </button>
        </div>
      )}
      <p className="text-xs text-[var(--text-muted)]">
        {t("Video goes to authorized monitoring desks in this application. It is not a 999 call.")}
      </p>
    </div>
  );
}
