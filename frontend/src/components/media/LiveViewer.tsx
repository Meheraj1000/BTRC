"use client";

import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { iceServers } from "@/lib/media";
import { getSocket } from "@/lib/socket";

type State = "connecting" | "waiting" | "playing" | "failed" | "ended" | "denied";

type Signal = { id: string; from: string; data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } };

const MESSAGES: Record<Exclude<State, "playing">, string> = {
  connecting: "Connecting to the phone…",
  waiting: "The phone is not connected right now. The picture returns when it reconnects.",
  failed: "A direct picture could not reach this desk on this network. Watch the saved recording below.",
  ended: "The live video has ended. The full recording is below.",
  denied: "You cannot watch this live video.",
};

export function LiveViewer({ mediaId, onEnded }: { mediaId: string; onEnded?: () => void }) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingRef = useRef<RTCIceCandidateInit[]>([]);
  const [state, setState] = useState<State>("connecting");
  const [muted, setMuted] = useState(true);
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;

  useEffect(() => {
    const socket = getSocket();
    let disposed = false;

    const reset = () => {
      pcRef.current?.close();
      pcRef.current = null;
      pendingRef.current = [];
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    const onSignal = async (payload: Signal) => {
      if (payload.id !== mediaId || disposed) return;
      if (payload.data.sdp?.type === "offer") {
        reset();
        const pc = new RTCPeerConnection({ iceServers: await iceServers() });
        pcRef.current = pc;
        pc.ontrack = (event) => {
          if (videoRef.current && event.streams[0]) {
            videoRef.current.srcObject = event.streams[0];
            void videoRef.current.play().catch(() => undefined);
          }
          setState("playing");
        };
        pc.onicecandidate = (event) => {
          if (event.candidate) socket.emit("live:signal", { id: mediaId, to: payload.from, data: { candidate: event.candidate.toJSON() } });
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "failed") setState("failed");
        };
        await pc.setRemoteDescription(payload.data.sdp);
        for (const candidate of pendingRef.current) await pc.addIceCandidate(candidate).catch(() => undefined);
        pendingRef.current = [];
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit("live:signal", { id: mediaId, to: payload.from, data: { sdp: pc.localDescription } });
        return;
      }
      if (payload.data.candidate) {
        const pc = pcRef.current;
        if (pc?.remoteDescription) await pc.addIceCandidate(payload.data.candidate).catch(() => undefined);
        else pendingRef.current.push(payload.data.candidate);
      }
    };
    const onLeft = (payload: { id: string }) => {
      if (payload.id !== mediaId) return;
      reset();
      setState("waiting");
    };
    const onBack = (payload: { id: string }) => {
      if (payload.id === mediaId) setState("connecting");
    };
    const onEnd = (payload: { id: string }) => {
      if (payload.id !== mediaId) return;
      reset();
      setState("ended");
      endedRef.current?.();
    };
    const watch = () => {
      socket.emit("live:watch", { id: mediaId }, (ack: { ok: boolean; publisherOnline?: boolean }) => {
        if (disposed) return;
        if (!ack?.ok) setState("denied");
        else if (!ack.publisherOnline) setState("waiting");
      });
    };

    socket.on("live:signal", onSignal);
    socket.on("live:publisher-left", onLeft);
    socket.on("live:publisher-online", onBack);
    socket.on("live:ended", onEnd);
    socket.on("connect", watch);
    setState("connecting");
    watch();

    return () => {
      disposed = true;
      socket.emit("live:leave", { id: mediaId });
      socket.off("live:signal", onSignal);
      socket.off("live:publisher-left", onLeft);
      socket.off("live:publisher-online", onBack);
      socket.off("live:ended", onEnd);
      socket.off("connect", watch);
      reset();
    };
  }, [mediaId]);

  return (
    <div className="relative overflow-hidden rounded-xl bg-[var(--ink-950)]">
      <video ref={videoRef} className="aspect-video w-full bg-black object-contain" autoPlay playsInline muted={muted} />
      {state === "playing" ? (
        <>
          <span className="absolute left-3 top-3 inline-flex items-center gap-2 rounded-full bg-[var(--error)] px-3 py-1 text-xs font-bold text-white">
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" aria-hidden /> LIVE
          </span>
          <button
            type="button"
            className="btn absolute right-3 top-3 bg-black/50 text-white"
            onClick={() => setMuted((value) => !value)}
            aria-label={muted ? t("Turn sound on") : t("Turn sound off")}
          >
            {muted ? <VolumeX className="h-4 w-4" aria-hidden /> : <Volume2 className="h-4 w-4" aria-hidden />}
          </button>
        </>
      ) : (
        <p className="absolute inset-0 grid place-items-center px-6 text-center text-sm text-white">{t(MESSAGES[state])}</p>
      )}
    </div>
  );
}
