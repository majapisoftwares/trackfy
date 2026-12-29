import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { Footer } from "@/components/footer";
import { YoutubeScanScreen } from "@/components/youtube-scan-screen";
import { findAuthUserBySessionToken } from "@/src/lib/auth/repository";
import { AUTH_COOKIE_NAME } from "@/src/lib/auth/session";

export const metadata: Metadata = { title: "YouTube — Trackfy" };

export default async function YoutubeScanPage() {
  const token = (await cookies()).get(AUTH_COOKIE_NAME)?.value;
  const user = token ? await findAuthUserBySessionToken(token) : null;
  if (!user) redirect("/login");
  if (!user.isAdmin) redirect("/");

  return <><DashboardShell><section className="settings-page"><YoutubeScanScreen /></section></DashboardShell><Footer /></>;
}
