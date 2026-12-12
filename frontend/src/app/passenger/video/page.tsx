"use client";
import { ShareVideoPage } from "@/components/media/ShareVideoPage";

export default function Page() {
  return <ShareVideoPage allow={["PASSENGER", "SUPER_ADMIN"]} scanHref="/passenger/scan" />;
}
