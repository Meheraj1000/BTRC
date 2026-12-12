"use client";

import { useEffect, useState } from "react";
import { Radio, Upload } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cameraProblem } from "@/lib/media";
import { FootageUpload } from "./FootageUpload";
import { LiveBroadcaster } from "./LiveBroadcaster";

export function ShareVideoPanel({ qrToken, busLabel }: { qrToken?: string; busLabel?: string }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"live" | "upload">("live");

  useEffect(() => {
    if (cameraProblem()) setTab("upload");
  }, []);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-secondary)] p-1" role="tablist">
        {([
          ["live", Radio, "Live video"],
          ["upload", Upload, "Upload video"],
        ] as const).map(([value, Icon, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${tab === value ? "bg-[var(--surface)] shadow-sm" : "text-[var(--text-muted)]"}`}
            onClick={() => setTab(value)}
          >
            <Icon className="h-4 w-4" aria-hidden /> {t(label)}
          </button>
        ))}
      </div>
      <div className={tab === "live" ? "" : "hidden"}>
        <LiveBroadcaster qrToken={qrToken} busLabel={busLabel} />
      </div>
      <div className={tab === "upload" ? "" : "hidden"}>
        <FootageUpload qrToken={qrToken} />
      </div>
    </div>
  );
}
