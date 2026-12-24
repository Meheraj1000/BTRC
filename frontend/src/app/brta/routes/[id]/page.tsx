"use client";

import { useParams } from "next/navigation";
import { MonitorItemDetailPage } from "@/components/MonitorItemDetailPage";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <MonitorItemDetailPage
      allow={["BRTA", "SUPER_ADMIN"]}
      title="Route details"
      kind="route"
      id={String(params.id)}
      backHref="/brta/route-overview"
      backLabel="Back to route overview"
    />
  );
}
