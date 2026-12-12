"use client";

import { useEffect, useRef, useState } from "react";
import { FolderOpen, Upload, Video } from "lucide-react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import {
  MEDIA_CATEGORIES,
  UPLOAD_PIECE_BYTES,
  currentPosition,
  finishSession,
  formatBytes,
  sendPiece,
  type MediaCategory,
  type MediaSession,
} from "@/lib/media";

const TYPE_BY_EXTENSION: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
  mkv: "video/x-matroska",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function typeOf(file: File) {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return TYPE_BY_EXTENSION[ext] ?? "";
}

export function FootageUpload({ qrToken }: { qrToken?: string }) {
  const { t } = useI18n();
  const recordRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [category, setCategory] = useState<MediaCategory>("SAFETY");
  const [note, setNote] = useState("");
  const [shareLocation, setShareLocation] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function choose(next: File | undefined) {
    setError("");
    setReference("");
    setProgress(0);
    if (!next) return;
    const type = typeOf(next);
    if (!type.startsWith("video/") && !type.startsWith("image/")) {
      setError(t("Choose a video or a photo."));
      return;
    }
    setFile(next);
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError("");
    cancelRef.current = false;
    try {
      const position = shareLocation ? await currentPosition() : null;
      const session = await api<MediaSession>("/media/upload", {
        method: "POST",
        body: JSON.stringify({
          ...(qrToken ? { qrToken } : {}),
          category,
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(position ?? {}),
          mimeType: typeOf(file),
          fileName: file.name,
          size: file.size,
        }),
      });
      const pieces = Math.max(1, Math.ceil(file.size / UPLOAD_PIECE_BYTES));
      for (let index = 0; index < pieces; index += 1) {
        if (cancelRef.current) throw new Error(t("Upload cancelled. The part already sent is kept for review."));
        const piece = file.slice(index * UPLOAD_PIECE_BYTES, Math.min(file.size, (index + 1) * UPLOAD_PIECE_BYTES));
        await sendPiece(session, index, piece);
        setProgress(Math.round(((index + 1) / pieces) * 100));
      }
      await finishSession(session);
      setReference(session.reference);
      setFile(null);
      setNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Upload failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <input
        ref={recordRef}
        type="file"
        accept="video/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={pickRef}
        type="file"
        accept="video/*,image/*"
        className="hidden"
        onChange={(e) => {
          choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" className="btn btn-ghost border border-[var(--border)] py-3" disabled={busy} onClick={() => recordRef.current?.click()}>
          <Video className="h-4 w-4" aria-hidden /> {t("Record a video")}
        </button>
        <button type="button" className="btn btn-ghost border border-[var(--border)] py-3" disabled={busy} onClick={() => pickRef.current?.click()}>
          <FolderOpen className="h-4 w-4" aria-hidden /> {t("Choose from gallery")}
        </button>
      </div>

      {file && preview && (
        <div className="space-y-1">
          {typeOf(file).startsWith("image/") ? (
            <img src={preview} alt={file.name} className="max-h-72 w-full rounded-xl bg-[var(--ink-950)] object-contain" />
          ) : (
            <video src={preview} controls playsInline className="max-h-72 w-full rounded-xl bg-[var(--ink-950)]" />
          )}
          <p className="text-xs text-[var(--text-muted)]">{file.name} · {formatBytes(file.size)}</p>
        </div>
      )}

      {file && (
        <div className="space-y-3">
          <label className="block text-sm font-medium" htmlFor="upload-category">{t("What is happening?")}</label>
          <select id="upload-category" className="input" value={category} onChange={(e) => setCategory(e.target.value as MediaCategory)} disabled={busy}>
            {MEDIA_CATEGORIES.map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
          </select>
          <textarea
            className="input min-h-20"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            disabled={busy}
            placeholder={t("Optional details for monitors")}
            aria-label={t("Details")}
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={shareLocation} onChange={(e) => setShareLocation(e.target.checked)} disabled={busy} />
            {t("Share my location with the video")}
          </label>
          {busy ? (
            <div className="space-y-2">
              <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-secondary)]" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full bg-[var(--brand-primary)] transition-all" style={{ width: `${progress}%` }} />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span>{t("Uploading")} {progress}%</span>
                <button type="button" className="btn btn-ghost text-xs" onClick={() => { cancelRef.current = true; }}>{t("Cancel")}</button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-primary w-full py-3" onClick={() => void upload()}>
              <Upload className="h-4 w-4" aria-hidden /> {t("Send video")}
            </button>
          )}
        </div>
      )}

      {error && <p className="rounded-xl bg-[var(--error-bg)] p-3 text-sm text-[var(--error)]" role="alert">{error}</p>}
      {reference && (
        <p className="rounded-xl border border-[var(--border)] bg-[var(--surface-secondary)] p-3 text-sm" role="status">
          <span className="font-semibold">{t("Video received")}</span> · {t("Reference:")} {reference}
        </p>
      )}
    </div>
  );
}
