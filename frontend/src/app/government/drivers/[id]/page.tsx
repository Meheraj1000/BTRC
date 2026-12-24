"use client";

import { useParams } from "next/navigation";
import { MonitorItemDetailPage } from "@/components/MonitorItemDetailPage";

export default function Page() {
  const params = useParams<{ id: string }>();
  return (
    <MonitorItemDetailPage
      allow={["GOVERNMENT", "SUPER_ADMIN"]}
      title="Driver details"
      kind="driver"
      id={String(params.id)}
      backHref="/government/driver-monitoring"
      backLabel="Back to driver monitoring"
    />
  );
}
