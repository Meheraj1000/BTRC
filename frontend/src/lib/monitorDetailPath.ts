type DashboardVariant = "admin" | "government" | "brta" | "police" | "owner";

const HOME: Record<Exclude<DashboardVariant, "police">, string> = {
  admin: "/admin/dashboard",
  government: "/government/dashboard",
  brta: "/brta/dashboard",
  owner: "/owner/dashboard",
};

const SECTION: Record<"vehicles" | "drivers" | "routes", string> = {
  vehicles: "vehicle-monitoring",
  drivers: "driver-monitoring",
  routes: "route-overview",
};

function roleBase(variant: DashboardVariant) {
  if (variant === "government") return "/government";
  if (variant === "brta") return "/brta";
  if (variant === "owner") return "/owner";
  return "/admin";
}

export function monitorHomePath(variant: DashboardVariant) {
  return variant === "police" ? HOME.admin : HOME[variant];
}

export function monitorSectionPath(variant: DashboardVariant, kind: "vehicles" | "drivers" | "routes") {
  return `${roleBase(variant)}/${SECTION[kind]}`;
}

export function monitorItemPath(
  variant: DashboardVariant,
  kind: "bus" | "driver" | "route",
  id: string,
) {
  const base = roleBase(variant);
  if (kind === "bus") return `${base}/${variant === "brta" ? "vehicles" : "buses"}/${id}`;
  if (kind === "driver") return `${base}/drivers/${id}`;
  return `${base}/routes/${id}`;
}

export function monitorVariantFromHome(backHref: string): DashboardVariant {
  if (backHref.startsWith("/government")) return "government";
  if (backHref.startsWith("/brta")) return "brta";
  if (backHref.startsWith("/owner")) return "owner";
  return "admin";
}
