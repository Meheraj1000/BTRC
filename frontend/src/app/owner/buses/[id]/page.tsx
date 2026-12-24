"use client";

import { useParams } from "next/navigation";
import { MonitorItemDetailPage } from "@/components/MonitorItemDetailPage";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <MonitorItemDetailPage
      allow={["TRANSPORT_OWNER", "SUPER_ADMIN"]}
      title="Vehicle details"
      kind="bus"
      id={String(params.id)}
      backHref="/owner/vehicle-monitoring"
      backLabel="Back to vehicle monitoring"
    />
  );
}
