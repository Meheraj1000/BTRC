"use client";

import { useParams } from "next/navigation";
import { MonitorItemDetailPage } from "@/components/MonitorItemDetailPage";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <MonitorItemDetailPage
      allow={["TRANSPORT_OWNER", "SUPER_ADMIN"]}
      title="Route details"
      kind="route"
      id={String(params.id)}
      backHref="/owner/route-overview"
      backLabel="Back to route overview"
    />
  );
}
