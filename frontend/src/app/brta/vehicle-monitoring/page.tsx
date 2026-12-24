"use client";

import { MonitorListPage } from "@/components/MonitorListPage";

export default function Page() {
  return (
    <MonitorListPage
      allow={["BRTA", "SUPER_ADMIN"]}
      title="Vehicle Monitoring"
      kind="vehicles"
      backHref="/brta/dashboard"
    />
  );
}
