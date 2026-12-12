"use client";
import { ShareVideoPage } from "@/components/media/ShareVideoPage";

export default function Page() {
  return <ShareVideoPage allow={["DRIVER", "SUPER_ADMIN"]} />;
}
