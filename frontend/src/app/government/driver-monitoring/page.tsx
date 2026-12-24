"use client";

import { MonitorListPage } from "@/components/MonitorListPage";

export default function Page() {
  return (
    <MonitorListPage
      allow={["GOVERNMENT", "SUPER_ADMIN"]}
      title="Driver Monitoring"
      kind="drivers"
      backHref="/government/dashboard"
    />
  );
}
