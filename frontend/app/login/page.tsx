"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { FaGoogle } from "react-icons/fa6";
import { FiShield } from "react-icons/fi";
import { toast } from "react-toastify";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

const supabase =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

export default function LoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [verifyingSession, setVerifyingSession] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    let active = true;

    const verifyOAuthSession = async () => {
      if (!supabase) {
        if (active) setVerifyingSession(false);
        return;
      }

      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session?.access_token) {
          if (active) setVerifyingSession(false);
          return;
        }

        const res = await fetch(`${API_BASE_URL}/api/auth/sso-verify`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });

        const data = await res.json();

        if (!res.ok) {
          await supabase.auth.signOut();
          const msg =
            data.detail ||
            "Este Gmail não está cadastrado na plataforma. Solicite acesso a um administrador.";
          if (active) {
            setErrorMsg(msg);
            toast.error(msg);
            setVerifyingSession(false);
          }
          return;
        }

        localStorage.removeItem("partner_token");
        localStorage.removeItem("partner_user");
        sessionStorage.removeItem("partner_token");
        sessionStorage.removeItem("partner_user");

        localStorage.setItem("partner_token", data.access_token);
        localStorage.setItem("partner_user", JSON.stringify(data.user));

        toast.success("Login realizado com sucesso!");
        router.push("/home");
      } catch {
        if (active) {
          setErrorMsg("Falha ao validar sessão Google SSO.");
          setVerifyingSession(false);
        }
      }
    };

    verifyOAuthSession();

    return () => {
      active = false;
    };
  }, [router]);

  const handleGoogleSSO = async () => {
    setErrorMsg("");

    if (!supabase) {
      const msg =
        "Supabase não configurado no frontend (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY).";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/login`,
          queryParams: {
            prompt: "select_account",
          },
        },
      });

      if (error) {
        throw error;
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Erro ao iniciar login com Google.";
      setErrorMsg(msg);
      toast.error(msg);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-50 via-blue-50/40 to-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl border border-gray-100 p-8 md:p-10 flex flex-col items-center text-center">
        <div className="mb-6 flex items-center justify-center">
          <Image
            src="/Logo.svg"
            alt="Archipup Desk"
            width={320}
            height={144}
            className="h-36 w-auto object-contain"
            priority
          />
        </div>

        <h1 className="text-2xl font-extrabold text-gray-900 tracking-tight mb-2">
          Bem-vindo ao Archipup Desk
        </h1>
        <p className="text-sm text-gray-500 mb-8 leading-relaxed">
          Entre utilizando seu email de colaborador.
        </p>

        {errorMsg && (
          <div className="w-full mb-5 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-700 text-left">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleSSO}
          disabled={loading || verifyingSession}
          className="w-full py-3.5 px-5 rounded-xl bg-brand-blue hover:bg-brand-blue-deep active:scale-[0.99] text-white font-bold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {loading || verifyingSession ? (
            <>
              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              <span>
                {verifyingSession ? "Verificando sessão..." : "Conectando ao Google..."}
              </span>
            </>
          ) : (
            <>
              <FaGoogle size={18} />
              <span>Entrar com Google (SSO)</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
