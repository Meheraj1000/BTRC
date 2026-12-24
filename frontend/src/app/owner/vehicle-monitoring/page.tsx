"use client";

import { MonitorListPage } from "@/components/MonitorListPage";

export default function Page() {
  return (
    <MonitorListPage
      allow={["TRANSPORT_OWNER", "SUPER_ADMIN"]}
      title="Vehicle Monitoring"
      kind="vehicles"
      backHref="/owner/dashboard"
      hideOperator
    />
  );
}
