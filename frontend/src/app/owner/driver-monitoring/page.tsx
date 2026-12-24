"use client";

import { MonitorListPage } from "@/components/MonitorListPage";

export default function Page() {
  return (
    <MonitorListPage
      allow={["TRANSPORT_OWNER", "SUPER_ADMIN"]}
      title="Driver Monitoring"
      kind="drivers"
      backHref="/owner/dashboard"
      hideOperator
    />
  );
}
