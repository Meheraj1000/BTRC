"use client";

import { useParams } from "next/navigation";
import { MonitorItemDetailPage } from "@/components/MonitorItemDetailPage";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <MonitorItemDetailPage
      allow={["GOVERNMENT", "SUPER_ADMIN"]}
      title="Route details"
      kind="route"
      id={String(params.id)}
      backHref="/government/route-overview"
      backLabel="Back to route overview"
    />
  );
}
