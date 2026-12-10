"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { FiChevronLeft, FiMail } from "react-icons/fi";
import { FaUserCircle } from "react-icons/fa";
import { RiPencilFill } from "react-icons/ri";
import { EditProfileModal } from "@/components/editProfileModal";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface UserProfile {
  id: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
  default_avatar?: string | null;
  role?: string | null;
  created_at?: string | null;
  user_metadata?: Record<string, any> | null;
}

export default function UserProfilePage() {
  const params = useParams();
  const router = useRouter();
  const userId = params?.id as string;

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [avatarSrc, setAvatarSrc] = useState<string>("/Avatar1.svg");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Controle de permissão de edição (apenas o dono pode editar)
  const [isOwner, setIsOwner] = useState(false);
  const [contribPeriod, setContribPeriod] = useState<"week" | "month" | "year">("week");
  const [contribData, setContribData] = useState<{
    total: number;
    buckets: { label: string; count: number }[];
  }>({ total: 0, buckets: [] });
  const [loadingContrib, setLoadingContrib] = useState(false);
  const [userProjects, setUserProjects] = useState<
    { id: string; name: string; description?: string | null; image_url?: string | null; created_at?: string | null }[]
  >([]);
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    if (!userId) return;

    const fetchUser = async () => {
      setLoading(true);
      setError(null);

      try {
        const res = await fetch(`${API_BASE_URL}/api/users/${userId}`);
        if (!res.ok) {
          if (res.status === 404) {
            throw new Error("Usuário não encontrado.");
          }
          throw new Error("Falha ao carregar informações do perfil.");
        }

        const data: UserProfile = await res.json();
        setProfile(data);

        // Define a foto de perfil inicial
        const photo =
          data.avatar_url ||
          data.user_metadata?.avatar_url ||
          data.default_avatar ||
          data.user_metadata?.default_avatar ||
          data.user_metadata?.picture ||
          "/Avatar1.svg";

        setAvatarSrc(photo);

        // Verifica se o usuário autenticado na sessão é o dono deste perfil
        try {
          const rawLogged =
            localStorage.getItem("partner_user") || sessionStorage.getItem("partner_user");
          if (rawLogged) {
            const loggedUser = JSON.parse(rawLogged);
            if (loggedUser.id === data.id || loggedUser.email === data.email) {
              setIsOwner(true);
            }
          }
        } catch {
          // Ignora erro de parse da sessão
        }
      } catch (err: any) {
        setError(err.message || "Erro ao buscar usuário.");
      } finally {
        setLoading(false);
      }
    };

    fetchUser();
  }, [userId]);

  useEffect(() => {
    if (!profile?.id) return;
    let active = true;
    const fetchContributions = async () => {
      setLoadingContrib(true);
      try {
        const res = await fetch(
          `${API_BASE_URL}/api/users/${profile.id}/contributions?period=${contribPeriod}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (active) {
          setContribData({
            total: data.total || 0,
            buckets: Array.isArray(data.buckets) ? data.buckets : [],
          });
        }
      } catch {
        // ignore
      } finally {
        if (active) setLoadingContrib(false);
      }
    };
    fetchContributions();
    return () => {
      active = false;
    };
  }, [profile?.id, contribPeriod]);

  useEffect(() => {
    if (!profile?.id) return;
    let active = true;
    const fetchUserProjects = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/users/${profile.id}/projects`);
        if (!res.ok) return;
        const data = await res.json();
        if (active) {
          setUserProjects(Array.isArray(data.projects) ? data.projects : []);
        }
      } catch {
        // ignore
      }
    };
    fetchUserProjects();
    return () => {
      active = false;
    };
  }, [profile?.id]);

  const handleSaveProfile = ({
    firstName,
    lastName,
    email,
    avatarUrl,
    defaultAvatar,
  }: {
    firstName: string;
    lastName: string;
    email: string;
    avatarUrl: string;
    defaultAvatar?: string;
    password?: string;
  }) => {
    if (!profile) return;

    const updatedFullName = `${firstName} ${lastName}`.trim();
    const updatedAvatar = avatarUrl || avatarSrc || defaultAvatar || "/Avatar1.svg";
    const updatedDefaultAvatar = defaultAvatar || profile.default_avatar || "/Avatar1.svg";

    const updatedProfile: UserProfile = {
      ...profile,
      first_name: firstName,
      last_name: lastName,
      full_name: updatedFullName,
      email: email,
      avatar_url: updatedAvatar,
      default_avatar: updatedDefaultAvatar,
    };

    setProfile(updatedProfile);
    setAvatarSrc(updatedAvatar);

    // Se for o usuário logado, atualiza também a sessão local
    try {
      const rawLogged =
        localStorage.getItem("partner_user") || sessionStorage.getItem("partner_user");
      if (rawLogged) {
        const loggedUser = JSON.parse(rawLogged);
        const updatedLogged = {
          ...loggedUser,
          first_name: firstName,
          last_name: lastName,
          full_name: updatedFullName,
          avatar_url: updatedAvatar,
          default_avatar: updatedDefaultAvatar,
        };
        if (localStorage.getItem("partner_user")) {
          localStorage.setItem("partner_user", JSON.stringify(updatedLogged));
        } else {
          sessionStorage.setItem("partner_user", JSON.stringify(updatedLogged));
        }
      }
    } catch {
      // Ignora erro
    }
  };

  // Tela de Carregando
  if (loading) {
    return (
      <div className="w-full min-h-screen bg-white flex flex-col items-center justify-center p-8">
        <div className="w-12 h-12 border-4 border-zinc-300 border-t-brand-blue rounded-full animate-spin mb-4" />
        <p className="text-zinc-600 font-medium text-sm">Carregando perfil...</p>
      </div>
    );
  }

  // Tela de Erro / Não encontrado
  if (error || !profile) {
    return (
      <div className="w-full min-h-screen bg-white flex flex-col items-center justify-center p-8 text-center">
        <FaUserCircle className="text-zinc-300 text-7xl mb-4" />
        <h2 className="text-2xl font-bold text-zinc-900 mb-2">Usuário não encontrado</h2>
        <p className="text-zinc-500 text-sm max-w-sm mb-6">
          Não foi possível localizar o perfil solicitado. Ele pode ter sido removido ou o ID está incorreto.
        </p>
        <Link
          href="/home"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-zinc-900 text-white text-sm font-semibold hover:bg-zinc-800 transition-colors"
        >
          <FiChevronLeft size={16} /> Voltar para o início
        </Link>
      </div>
    );
  }

  const displayName =
    profile.full_name ||
    (profile.first_name || profile.last_name
      ? `${profile.first_name || ""} ${profile.last_name || ""}`.trim()
      : "Usuário");

  const email = profile.email || "";

  return (
    <div className="w-full min-h-screen bg-white flex flex-col relative text-zinc-900">
      {/* Banner Superior Escuro */}
      <div className="w-full h-56 md:h-64 bg-black relative px-8 md:px-14 pt-8 flex items-start justify-between">
        {/* Botão Voltar */}
        <Link
          href="/home"
          className="inline-flex items-center gap-1.5 text-zinc-200 hover:text-white transition-colors text-sm font-medium tracking-wide group cursor-pointer"
        >
          <FiChevronLeft size={18} className="transition-transform group-hover:-translate-x-1" />
          <span>Voltar</span>
        </Link>
      </div>

      {/* Conteúdo Principal do Perfil */}
      <div className="w-full px-8 md:px-14 relative pb-16">
        {/* Linha com Avatar e Botão Editar Perfil */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 -mt-24 md:-mt-28 mb-4">
          {/* Avatar Circular */}
          <div className="relative w-40 h-40 md:w-48 md:h-48 rounded-full overflow-hidden border-4 border-white bg-zinc-200 shadow-xl shrink-0">
            <img
              src={avatarSrc}
              alt={displayName}
              className="w-full h-full object-cover"
              onError={() => setAvatarSrc("/Avatar1.svg")}
            />
          </div>

          {/* Botão Editar Perfil (Aparece se for o dono do perfil) */}
          {isOwner && (
            <div className="flex items-center md:pb-2">
              <button
                onClick={() => setIsEditing(true)}
                type="button"
                className="bg-brand-blue hover:bg-brand-blue active:scale-95 text-white text-base md:text-lg font-semibold px-7 py-2.5 rounded-full flex items-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer"
              >
                <span>Editar Perfil</span>
                <RiPencilFill size={18} />
              </button>
            </div>
          )}
        </div>

        {/* Informações do Usuário */}
        <div className="flex flex-col mt-2">
          <h1 className="text-3xl md:text-4xl font-extrabold text-zinc-950 tracking-tight">
            {displayName}
          </h1>

          {email && (
            <div className="flex items-center gap-2 text-zinc-600 text-sm md:text-base font-normal mt-2">
              <FiMail size={17} className="text-zinc-500 shrink-0" />
              <span>{email}</span>
            </div>
          )}
        </div>

        {/* Divisória / Espaço */}
        <div className="w-full my-12 border-b border-zinc-100" />

        {/* Gráfico de Contribuições */}
        <div className="w-full bg-white rounded-3xl border border-zinc-200/80 shadow-sm p-6 md:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-lg font-extrabold text-zinc-900">
                Tarefas Concluídas
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                {contribData.total}{" "}
                {contribData.total === 1 ? "tarefa concluída" : "tarefas concluídas"}{" "}
                {contribPeriod === "week"
                  ? "nesta semana"
                  : contribPeriod === "month"
                    ? "neste mês"
                    : "neste ano"}
              </p>
            </div>

            <div className="inline-flex rounded-xl bg-zinc-100 p-1 self-start sm:self-auto">
              {(
                [
                  { id: "week", label: "Semana" },
                  { id: "month", label: "Mês" },
                  { id: "year", label: "Ano" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setContribPeriod(tab.id)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    contribPeriod === tab.id
                      ? "bg-white text-brand-blue shadow-xs"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loadingContrib ? (
            <div className="h-48 flex items-center justify-center text-xs text-zinc-400">
              Carregando gráfico...
            </div>
          ) : contribData.buckets.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-center text-zinc-400">
              <FaUserCircle className="text-4xl mb-2 opacity-60" />
              <p className="text-xs">Nenhuma contribuição registrada.</p>
            </div>
          ) : (
            (() => {
              const rawMax = Math.max(5, ...contribData.buckets.map((b) => b.count));
              const step = Math.ceil(rawMax / 5);
              const yMax = step * 5;
              const yTicks = [yMax, yMax - step, yMax - step * 2, yMax - step * 3, yMax - step * 4, 0];

              return (
                <div className="w-full overflow-x-auto pb-2">
                  <div className="min-w-[440px] flex gap-3 pt-2">
                    {/* Eixo Y */}
                    <div className="h-44 flex flex-col justify-between items-end pr-2 text-[11px] font-medium text-zinc-400 select-none shrink-0 pb-6">
                      {yTicks.map((tick) => (
                        <span key={tick} className="leading-none">
                          {tick}
                        </span>
                      ))}
                    </div>

                    {/* Área das Barras */}
                    <div className="flex-1 relative h-44 pb-6">
                      {/* Linhas horizontais cinzas */}
                      <div className="absolute inset-0 bottom-6 flex flex-col justify-between pointer-events-none">
                        {yTicks.map((tick) => (
                          <div
                            key={tick}
                            className="w-full border-t border-zinc-200/70"
                          />
                        ))}
                      </div>

                      <div className="relative z-10 h-full flex items-end gap-1.5 sm:gap-2.5">
                        {contribData.buckets.map((bucket) => {
                          const heightPct = Math.round((bucket.count / yMax) * 100);
                          return (
                            <div
                              key={bucket.label}
                              className="flex-1 flex flex-col items-center justify-end h-full group relative"
                              title={`${bucket.label}: ${bucket.count} ${
                                bucket.count === 1 ? "tarefa" : "tarefas"
                              }`}
                            >
                              <div className="w-full flex-1 flex flex-col items-center justify-end">
                                {bucket.count > 0 ? (
                                  <>
                                    <span className="text-[10px] font-bold text-brand-blue mb-1 leading-none">
                                      {bucket.count}
                                    </span>
                                    <div
                                      style={{
                                        height: `${Math.max(heightPct, 6)}%`,
                                      }}
                                      className="w-full max-w-[32px] bg-brand-blue group-hover:bg-brand-blue-deep rounded-t-lg transition-all duration-300"
                                    />
                                  </>
                                ) : (
                                  <div className="w-full max-w-[32px] h-1 bg-brand-blue/35 rounded-full" />
                                )}
                              </div>
                              <span className="absolute -bottom-6 text-[11px] font-medium text-zinc-500 truncate max-w-full">
                                {bucket.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()
          )}
        </div>

        {/* Trilha de Projetos */}
        <div className="w-full mt-8 bg-white rounded-3xl border border-zinc-200/80 shadow-sm p-6 md:p-8">
          <div className="mb-6">
            <h2 className="text-lg font-extrabold text-zinc-900">
              Trilha de Projetos
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Projetos em que {displayName} já participou
            </p>
          </div>

          {userProjects.length === 0 ? (
            <p className="text-xs text-zinc-400 py-6 text-center">
              Nenhum projeto vinculado ainda.
            </p>
          ) : (
            <div className="relative pl-6 space-y-6 before:content-[''] before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-0.5 before:bg-zinc-200">
              {userProjects.map((proj) => (
                <Link
                  key={proj.id}
                  href={`/projetos/${proj.id}`}
                  className="relative block group"
                >
                  <span className="absolute -left-6 top-1.5 w-5 h-5 rounded-full bg-white border-4 border-brand-blue group-hover:scale-110 transition-transform" />
                  <div className="rounded-2xl border border-zinc-200/70 bg-zinc-50/70 group-hover:bg-white group-hover:border-brand-blue/40 group-hover:shadow-sm p-4 transition-all">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-zinc-900 group-hover:text-brand-blue transition-colors">
                        {proj.name}
                      </h3>
                      {proj.created_at && (
                        <span className="text-[11px] font-medium text-zinc-400 shrink-0">
                          {proj.created_at.slice(0, 10).split("-").reverse().join("/")}
                        </span>
                      )}
                    </div>
                    {proj.description && (
                      <p className="text-xs text-zinc-500 mt-1 line-clamp-2">
                        {proj.description}
                      </p>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Componente Modal de Edição de Perfil */}
      {isOwner && (
        <EditProfileModal
          isOpen={isEditing}
          onClose={() => setIsEditing(false)}
          userId={profile.id}
          initialFirstName={profile.first_name || ""}
          initialLastName={profile.last_name || ""}
          initialEmail={profile.email || ""}
          initialAvatarUrl={avatarSrc}
          initialDefaultAvatar={profile.default_avatar || profile.user_metadata?.default_avatar || "/Avatar1.svg"}
          onSave={handleSaveProfile}
        />
      )}
    </div>
  );
}
