"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ChevronRight, LogOut, Settings, UserPlus, UserRound, ListVideo } from "lucide-react";
import { useState } from "react";
import { type SessionPayload, useAuthSession } from "@/src/lib/auth/client";

export function AuthNav({ drawer = false }: { drawer?: boolean }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const session = useAuthSession();
  const logout = useMutation({
    mutationFn: async () => {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("LOGOUT_FAILED");
    },
    onSuccess: () => {
      queryClient.setQueryData<SessionPayload>(["auth-session"], {
        user: null,
      });
      queryClient.invalidateQueries({ queryKey: ["tracking"] });
      router.refresh();
    },
  });

  if (session.isPending) {
    if (drawer) return null;
    return <span className="nav-auth-placeholder" aria-hidden="true" />;
  }

  if (!session.data?.user) {
    if (drawer) {
      return (
        <div className="drawer-auth">
          <Link className="nav-link nav-create-account drawer-login-link" href="/criar-conta">
            <UserPlus aria-hidden="true" className="drawer-nav-icon" size={18} />
            Crie sua conta
            <ChevronRight aria-hidden="true" size={18} />
          </Link>
          <Link className="nav-link nav-login" href="/login">
            <UserRound aria-hidden="true" className="drawer-nav-icon" size={18} />
            Entrar
          </Link>
        </div>
      );
    }
    return (
      <div className="nav-guest-actions">
        <Link className="nav-link nav-login" href="/login">
          Login
        </Link>
        <Link className="nav-link nav-create-account" href="/criar-conta">
          Crie sua conta
          <ChevronRight aria-hidden="true" size={18} />
        </Link>
      </div>
    );
  }

  const displayName = session.data.user.nickname || session.data.user.email;
  const initials = displayName
    .split("@", 1)[0]
    .slice(0, 2)
    .toUpperCase();

  if (drawer) {
    return (
      <div className="drawer-auth">
        <button
          className="drawer-profile-button"
          type="button"
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
        >
          <LogOut aria-hidden="true" className="drawer-nav-icon" size={18} />
          {logout.isPending ? "Saindo..." : "Sair"}
        </button>
      </div>
    );
  }

  return (
    <div className="user-nav-menu">
      <button
        className="nav-user-trigger nav-auth-button"
        type="button"
        aria-expanded={isMenuOpen}
        aria-haspopup="menu"
        aria-label="Abrir menu do perfil"
        title={displayName}
        onClick={() => setIsMenuOpen((isOpen) => !isOpen)}
      >
        <span className="nav-avatar" aria-hidden="true">{initials}</span>
        <span className="nav-user-welcome"><small>Bem-vindo</small><strong>{displayName}</strong></span>
      </button>
      {isMenuOpen && (
        <div className="user-nav-popover" role="menu">
          <Link href="/arquivados" onClick={() => setIsMenuOpen(false)} role="menuitem">
            <Archive aria-hidden="true" size={17} /> Arquivados
          </Link>
          <Link href="/perfil" onClick={() => setIsMenuOpen(false)} role="menuitem">
            <UserRound aria-hidden="true" size={17} /> Perfil
          </Link>
          <Link href="/configuracoes" onClick={() => setIsMenuOpen(false)} role="menuitem">
            <Settings aria-hidden="true" size={17} /> Configurações
          </Link>
          {session.data.user.isAdmin && (
            <Link href="/painel/youtube" onClick={() => setIsMenuOpen(false)} role="menuitem">
              <ListVideo aria-hidden="true" size={17} /> YouTube
            </Link>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
          >
            <LogOut aria-hidden="true" size={17} />
            {logout.isPending ? "Saindo..." : "Sair"}
          </button>
        </div>
      )}
    </div>
  );
}
