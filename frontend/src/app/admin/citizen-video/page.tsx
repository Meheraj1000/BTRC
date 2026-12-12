"use client";
import { MediaDesk } from "@/components/media/MediaDesk";

export default function Page() {
  return <MediaDesk allow={["SUPER_ADMIN"]} title="Citizen video" />;
}
