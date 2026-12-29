import { AUTH_COOKIE_NAME } from "@/src/lib/auth/session";
import { cookies } from "next/headers";

export default async function Loading() {
  const cookieStore = await cookies();
  const hasSession = Boolean(cookieStore.get(AUTH_COOKIE_NAME)?.value);

  return (
    <main className="home-loading" aria-label="Carregando catálogo">
      <div className="skeleton skeleton-hero" />
      <div className="container skeleton-stack">
        {Array.from({ length: hasSession ? 4 : 2 }, (_, index) => index).map((section) => (
          <section key={section}>
            <div className="skeleton skeleton-heading" />
            <div className="skeleton-row">
              {[1, 2, 3, 4, 5].map((card) => (
                <div className="skeleton skeleton-card" key={card} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
