"use client";

import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";
import { useI18n } from "@/lib/i18n";

export function SiteFooter({
  tone = "app",
  publicLinks = false,
}: {
  tone?: "app" | "dark";
  publicLinks?: boolean;
}) {
  const { t } = useI18n();
  const year = new Date().getFullYear();
  const dark = tone === "dark";

  return (
    <footer className={`site-footer ${dark ? "is-dark" : ""}`}>
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <BrandMark invert={dark} subtitle={t("National transport safety")} href="/" />
          <p>
            {t("This is a practice system for learning how public transport safety works in Bangladesh. It is not a live government service.")}
          </p>
        </div>
        <div className="site-footer-col">
          <div className="site-footer-label">{t("Safety")}</div>
          <p>{t("GPS is SIMULATED. Route status is rule-based. Verification is MANUAL / SIMULATED.")}</p>
          <p>{t("Practice system. Bus locations are simulated. For a real emergency, call 999.")}</p>
        </div>
        <div className="site-footer-col">
          <div className="site-footer-label">{publicLinks ? t("Get started") : t("System")}</div>
          {publicLinks ? (
            <nav className="site-footer-links" aria-label={t("Footer")}>
              <Link href="/">{t("Home")}</Link>
              <Link href="/login">{t("Sign in")}</Link>
              <Link href="/register">{t("Create a passenger account")}</Link>
            </nav>
          ) : (
            <p>{t("Overspeed, route deviation, and accident alerts stay marked for review.")}</p>
          )}
        </div>
      </div>
      <div className="site-footer-base">
        <span>© {year} {t("Nirapad Transit")}</span>
        <span>{t("Practice system")}</span>
      </div>
    </footer>
  );
}
