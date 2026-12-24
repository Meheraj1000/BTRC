"use client";

import { MonitorListPage } from "@/components/MonitorListPage";

export default function Page() {
  return (
    <MonitorListPage
      allow={["GOVERNMENT", "SUPER_ADMIN"]}
      title="Vehicle Monitoring"
      kind="vehicles"
      backHref="/government/dashboard"
    />
  );
}
