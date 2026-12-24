"use client";

import { MonitorListPage } from "@/components/MonitorListPage";

export default function Page() {
  return (
    <MonitorListPage
      allow={["TRANSPORT_OWNER", "SUPER_ADMIN"]}
      title="Route Overview"
      kind="routes"
      backHref="/owner/dashboard"
    />
  );
}
