"use client";

import { MonitorListPage } from "@/components/MonitorListPage";

export default function Page() {
  return (
    <MonitorListPage
      allow={["SUPER_ADMIN"]}
      title="Vehicle Monitoring"
      kind="vehicles"
      backHref="/admin/dashboard"
    />
  );
}
