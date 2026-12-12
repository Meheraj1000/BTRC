"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/StatCard";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { CATEGORY_LABEL, formatBytes } from "@/lib/media";
import type { RoleCode } from "@/lib/types";
import { ShareVideoPanel } from "./ShareVideoPanel";

type MineItem = {
  id: string;
  reference: string;
  kind: "LIVE" | "UPLOAD";
  status: "LIVE" | "RECEIVING" | "READY" | "REVIEWED" | "DISMISSED";
  category: string;
  bus: { registrationNo: string } | null;
  sizeBytes: number;
  createdAt: string;
  reviewedAt: string | null;
};

const STATUS_WORD: Record<MineItem["status"], string> = {
  LIVE: "Live now",
  RECEIVING: "Uploading",
  READY: "Waiting for review",
  REVIEWED: "Reviewed",
  DISMISSED: "Closed",
};

export function ShareVideoPage({ allow, scanHref }: { allow: RoleCode[]; scanHref?: string }) {
  const { t } = useI18n();
  const [items, setItems] = useState<MineItem[]>([]);

  const load = useCallback(() => {
    api<{ items: MineItem[] }>("/media/mine")
      .then((data) => setItems(data.items ?? []))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <AppShell allow={allow} title="Share video">
      <div className="mx-auto w-full max-w-lg space-y-4">
        <section className="card border-l-4 border-l-[var(--brand-primary)] p-4 sm:p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight">{t("Show monitors what is happening")}</h2>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {t("Go live from your phone camera, or send a video you already recorded. Police and transport monitors in your area can watch it.")}
          </p>
          {scanHref && (
            <p className="mt-2 text-sm">
              {t("On a bus?")}{" "}
              <Link className="font-medium underline" href={scanHref}>{t("Scan its QR code")}</Link>{" "}
              {t("so the video is linked to that bus.")}
            </p>
          )}
        </section>

        <section className="card p-4 sm:p-6">
          <ShareVideoPanel />
        </section>

        <section className="card space-y-2 p-4 sm:p-6">
          <h2 className="font-display text-base font-semibold">{t("My videos")}</h2>
          {items.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">{t("You have not shared a video yet.")}</p>
          ) : (
            <ul className="space-y-2">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2 text-sm">
                  <div>
                    <p className="font-medium">{item.reference}</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {t(item.kind === "LIVE" ? "Live video" : "Uploaded video")} · {t(CATEGORY_LABEL[item.category] ?? item.category)}
                      {item.bus ? ` · ${item.bus.registrationNo}` : ""} · {formatBytes(item.sizeBytes)}
                    </p>
                  </div>
                  <Badge tone={item.status === "REVIEWED" ? "green" : item.status === "LIVE" ? "red" : "slate"}>{STATUS_WORD[item.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
