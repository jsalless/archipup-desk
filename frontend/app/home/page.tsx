"use client";

import { useState, useEffect, useMemo } from "react";
import { IoMdNotificationsOutline } from "react-icons/io";
import { FiCalendar, FiLayers, FiFolder, FiArrowRight, FiTrendingUp, FiActivity, FiArrowUpRight } from "react-icons/fi";
import Link from "next/link";
import { NotificationsModal } from "@/components/notificationsModal";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const ACTIVITY_REQUEST_TIMEOUT_MS = 15_000;
const DASHBOARD_REQUEST_TIMEOUT_MS = 15_000;

interface TaskItem {
    id: string;
    kanban_id: string;
    project_id?: string | null;
    project_name?: string | null;
    title: string;
    description?: string | null;
    status: string;
    priority: string;
    due_date?: string | null;
    assignee_id?: string | null;
}

interface TeamActivity {
    id: string;
    kind: "message" | "task";
    occurred_at: string;
    actor_name: string | null;
    actor_avatar_url?: string | null;
    team_name: string | null;
    content: string | null;
    project_name: string | null;
    task_title: string | null;
    status: string | null;
    action: "created" | "updated" | "deleted" | "status_changed" | null;
    href: string;
}

interface DashboardMetrics {
    project_count: number;
    team_count: number;
    task_count: number;
    completed_task_count: number;
    in_progress_task_count: number;
    completion_rate: number | null;
}

const MONTH_NAMES = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const WEEKDAYS_SHORT = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];

const getAuthHeader = (): Record<string, string> => {
    if (typeof window === "undefined") return {};
    const token =
        localStorage.getItem("partner_token") || sessionStorage.getItem("partner_token");
    return token ? { Authorization: `Bearer ${token}` } : {};
};

function formatActivityTime(value: string): string {
    const date = new Date(value);
    const elapsed = Date.now() - date.getTime();
    if (!Number.isFinite(elapsed)) return "Data indisponível";
    if (elapsed < 60_000) return "Agora mesmo";
    if (elapsed < 3_600_000) return `Há ${Math.floor(elapsed / 60_000)} min`;
    if (elapsed < 86_400_000) return `Há ${Math.floor(elapsed / 3_600_000)} h`;
    if (elapsed < 604_800_000) return `Há ${Math.floor(elapsed / 86_400_000)} dias`;
    return date.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });
}

export default function Home() {
    const [userName, setUserName] = useState("Johnn");
    const [userId, setUserId] = useState<string>("");
    const [avatarUrl, setAvatarUrl] = useState("/Avatar1.svg");
    const [unreadCount, setUnreadCount] = useState(0);
    const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
    const [recentActivities, setRecentActivities] = useState<TeamActivity[]>([]);
    const [loadingActivities, setLoadingActivities] = useState(true);
    const [activitiesError, setActivitiesError] = useState<string | null>(null);
    const [dashboardMetrics, setDashboardMetrics] = useState<DashboardMetrics | null>(null);
    const [loadingDashboardMetrics, setLoadingDashboardMetrics] = useState(true);
    const [dashboardMetricsError, setDashboardMetricsError] = useState<string | null>(null);

    // Estado do Calendário e Tarefas
    const [currentDate, setCurrentDate] = useState(new Date());
    const [tasks, setTasks] = useState<TaskItem[]>([]);
    const [loadingTasks, setLoadingTasks] = useState(false);
    const [selectedDay, setSelectedDay] = useState<number | null>(null);
    const [selectedDeliveryTask, setSelectedDeliveryTask] = useState<TaskItem | null>(null);

    const fetchUnreadCount = async (uid: string) => {
        try {
            const response = await fetch(
                `${API_BASE_URL}/api/notifications/unread-count?user_id=${encodeURIComponent(uid)}`,
                { headers: getAuthHeader() }
            );
            if (!response.ok) {
                console.error("Erro ao buscar notificações não lidas:", response.status);
                return;
            }
            const data: { unread_count?: number } = await response.json();
            setUnreadCount(data.unread_count ?? 0);
        } catch (error) {
            console.error("Erro ao buscar notificações não lidas:", error);
        }
    };

    useEffect(() => {
        try {
            const rawUser = localStorage.getItem("partner_user") || sessionStorage.getItem("partner_user");
            if (rawUser) {
                const user = JSON.parse(rawUser);
                const name = user.first_name || user.full_name?.split(" ")[0] || user.name || "Johnn";
                setUserName(name);
                const photo =
                    user.avatar_url ||
                    user.default_avatar ||
                    user.avatar ||
                    user.photo_url ||
                    user.picture ||
                    user.user_metadata?.avatar_url ||
                    user.user_metadata?.default_avatar ||
                    user.user_metadata?.picture ||
                    user.user_metadata?.avatar ||
                    "/Avatar1.svg";
                setAvatarUrl(photo);
                if (user.id) {
                    setUserId(user.id);
                }
            }
        } catch {
            // Mantém os padrões em caso de falha de leitura
        }
    }, []);

    // Buscar tarefas do usuário no banco de dados
    const fetchUserTasks = async (uid: string) => {
        if (!uid) return;
        setLoadingTasks(true);
        try {
            const res = await fetch(`${API_BASE_URL}/api/users/${uid}/tasks`, {
                headers: getAuthHeader(),
            });
            if (res.ok) {
                const data = await res.json();
                setTasks(data || []);
            }
        } catch (err) {
            console.error("Erro ao buscar tarefas do usuário:", err);
        } finally {
            setLoadingTasks(false);
        }
    };

    useEffect(() => {
        if (!userId) return;
        fetchUserTasks(userId);
        void fetchUnreadCount(userId);
        const interval = setInterval(() => {
            void fetchUnreadCount(userId);
        }, 15000);
        return () => clearInterval(interval);
    }, [userId]);

    useEffect(() => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => {
            controller.abort();
            setActivitiesError("O servidor demorou para responder. Tente novamente.");
            setLoadingActivities(false);
        }, ACTIVITY_REQUEST_TIMEOUT_MS);

        async function fetchRecentActivities() {
            try {
                const response = await fetch(`${API_BASE_URL}/api/users/me/activity`, {
                    headers: getAuthHeader(),
                    signal: controller.signal,
                });
                const data: { activities?: TeamActivity[]; detail?: string } | null =
                    await response.json().catch(() => null);
                if (!response.ok) {
                    throw new Error(
                        data?.detail ||
                            `Não foi possível carregar as atividades recentes (HTTP ${response.status}).`
                    );
                }
                if (!data || !Array.isArray(data.activities)) {
                    throw new Error("A resposta de atividades veio em um formato inválido.");
                }
                setRecentActivities(data.activities);
            } catch (error) {
                if (controller.signal.aborted) return;
                setActivitiesError(
                    error instanceof Error
                        ? error.message
                        : "Não foi possível carregar as atividades recentes."
                );
            } finally {
                window.clearTimeout(timeoutId);
                if (!controller.signal.aborted) setLoadingActivities(false);
            }
        }

        void fetchRecentActivities();
        return () => {
            window.clearTimeout(timeoutId);
            controller.abort();
        };
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => {
            controller.abort();
            setDashboardMetricsError("O servidor demorou para responder. Tente novamente.");
            setLoadingDashboardMetrics(false);
        }, DASHBOARD_REQUEST_TIMEOUT_MS);

        async function fetchDashboardMetrics() {
            try {
                const response = await fetch(`${API_BASE_URL}/api/users/me/dashboard`, {
                    headers: getAuthHeader(),
                    signal: controller.signal,
                });
                const data: (DashboardMetrics & { detail?: string }) | null =
                    await response.json().catch(() => null);
                if (!response.ok) {
                    throw new Error(
                        data?.detail ||
                            `Não foi possível carregar os indicadores (HTTP ${response.status}).`
                    );
                }
                if (
                    !data ||
                    !Number.isFinite(data.project_count) ||
                    !Number.isFinite(data.team_count) ||
                    !Number.isFinite(data.task_count) ||
                    !Number.isFinite(data.completed_task_count) ||
                    !Number.isFinite(data.in_progress_task_count) ||
                    (data.completion_rate !== null &&
                        !Number.isFinite(data.completion_rate))
                ) {
                    throw new Error("Os indicadores retornaram em um formato inválido.");
                }
                setDashboardMetrics(data);
            } catch (error) {
                if (controller.signal.aborted) return;
                setDashboardMetricsError(
                    error instanceof Error
                        ? error.message
                        : "Não foi possível carregar os indicadores."
                );
            } finally {
                window.clearTimeout(timeoutId);
                if (!controller.signal.aborted) setLoadingDashboardMetrics(false);
            }
        }

        void fetchDashboardMetrics();
        return () => {
            window.clearTimeout(timeoutId);
            controller.abort();
        };
    }, []);

    // Navegação de Mês
    const handlePrevMonth = () => {
        setCurrentDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
        setSelectedDay(null);
    };

    const handleNextMonth = () => {
        setCurrentDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
        setSelectedDay(null);
    };

    // Cálculos do Calendário Dinâmico
    const currentYear = currentDate.getFullYear();
    const currentMonth = currentDate.getMonth();
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    // getDay(): 0 = Domingo, 1 = Segunda... Ajustando para Seg=0, Dom=6
    const firstDayIndex = (new Date(currentYear, currentMonth, 1).getDay() + 6) % 7;

    const realToday = new Date();
    const isCurrentRealMonth =
        realToday.getFullYear() === currentYear && realToday.getMonth() === currentMonth;
    const realTodayDay = realToday.getDate();

    // Tarefas agrupadas por dia neste mês
    const tasksByDay = useMemo(() => {
        const map: Record<number, TaskItem[]> = {};
        tasks.forEach((task) => {
            if (!task.due_date) return;
            try {
                // due_date formato: YYYY-MM-DD
                const parts = task.due_date.split("-");
                if (parts.length === 3) {
                    const y = parseInt(parts[0], 10);
                    const m = parseInt(parts[1], 10) - 1;
                    const d = parseInt(parts[2], 10);
                    if (y === currentYear && m === currentMonth) {
                        if (!map[d]) map[d] = [];
                        map[d].push(task);
                    }
                }
            } catch {}
        });
        return map;
    }, [tasks, currentYear, currentMonth]);

    // Tarefas para exibir na lista lateral
    const displayedTasks = useMemo(() => {
        if (selectedDay !== null) {
            return tasksByDay[selectedDay] || [];
        }
        // Se nenhum dia selecionado, exibe todas as tarefas que têm prazo neste mês (ordenadas pelo dia)
        const monthTasks: TaskItem[] = [];
        Object.keys(tasksByDay)
            .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
            .forEach((d) => {
                monthTasks.push(...tasksByDay[parseInt(d, 10)]);
            });
        return monthTasks;
    }, [tasksByDay, selectedDay]);

    const getStatusLabel = (status: string) => {
        switch (status) {
            case "in_progress":
                return { label: "Em Progresso", color: "bg-amber-100 text-amber-800" };
            case "review":
                return { label: "Em Revisão", color: "bg-indigo-100 text-indigo-800" };
            case "done":
                return { label: "Concluído", color: "bg-emerald-100 text-emerald-800" };
            default:
                return { label: "A Fazer", color: "bg-slate-100 text-slate-700" };
        }
    };

    const getPriorityBadge = (priority: string) => {
        switch (priority) {
            case "high":
                return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 uppercase">Alta</span>;
            case "low":
                return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 uppercase">Baixa</span>;
            default:
                return <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 uppercase">Média</span>;
        }
    };

    return (
        <div className="p-10 w-full h-full bg-brand-cream">
            {/* Header */}
            <header className="flex items-center justify-between mb-12">
                <h1 className="text-3xl font-bold text-zinc-900 tracking-tight">Bom dia, {userName}!</h1>
                <div className="flex items-center space-x-6">
                    <button
                        type="button"
                        onClick={() => setIsNotificationsOpen(true)}
                        className="relative cursor-pointer p-2 rounded-full hover:bg-zinc-100 transition-colors flex items-center justify-center border-none bg-transparent"
                        title="Ver notificações"
                        aria-label="Notificações"
                    >
                        <IoMdNotificationsOutline size={38} className="text-zinc-800 hover:text-zinc-950 transition-colors" />
                        {unreadCount > 0 && (
                            <span className="absolute top-0.5 right-0.5 min-w-[1.25rem] h-5 px-1.5 bg-red-500 rounded-full border-2 border-[#f5f5f5] text-[10px] font-bold text-white flex items-center justify-center shadow-sm animate-in zoom-in duration-200">
                                {unreadCount > 99 ? "99+" : unreadCount}
                            </span>
                        )}
                    </button>

                    <Link
                        href={userId ? `/perfil/${userId}` : "/perfil"}
                        title="Ver meu perfil"
                        className="w-16 h-16 md:w-[4.5rem] md:h-[4.5rem] rounded-full overflow-hidden bg-zinc-200 border-2 border-zinc-300 shadow-md flex items-center justify-center transition-transform hover:scale-105 shrink-0 cursor-pointer"
                    >
                        <img
                            src={avatarUrl}
                            alt="Foto do Usuário"
                            className="w-full h-full object-cover"
                            onError={() => setAvatarUrl("/Avatar1.svg")}
                        />
                    </Link>
                </div>
            </header>

            {/* Main Content */}
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-8">

                {/* Calendar Widget Dinâmico com Deadlines */}
                <div className="lg:col-span-1 xl:col-span-2 bg-brand-blue border border-brand-blue/30 rounded-2xl p-5 text-white shadow-xl h-[460px] flex flex-col relative overflow-hidden">
                    {/* Decorative blur blobs */}
                    <div className="absolute top-[-50px] right-[-50px] w-32 h-32 bg-brand-blue/20 blur-[50px] rounded-full pointer-events-none"></div>
                    <div className="absolute bottom-[-50px] left-[-50px] w-32 h-32 bg-brand-rock/20 blur-[50px] rounded-full pointer-events-none"></div>

                    {/* Header Centralizado: Entregas e Seleção do Mês em cima */}
                    <div className="flex flex-col items-center justify-center mb-2 relative z-10">
                        <h3 className="font-bold text-lg text-white tracking-wide">Entregas</h3>
                        <div className="flex items-center justify-center space-x-2 text-brand-cream text-sm font-medium mt-0.5">
                            <button
                                type="button"
                                onClick={handlePrevMonth}
                                title="Mês anterior"
                                className="hover:text-white transition-colors px-2 py-0.5 rounded hover:bg-white/10 cursor-pointer flex items-center justify-center"
                            >
                                ←
                            </button>
                            <span className="min-w-[130px] text-center capitalize select-none font-bold tracking-wide">
                                {MONTH_NAMES[currentMonth]} {currentYear}
                            </span>
                            <button
                                type="button"
                                onClick={handleNextMonth}
                                title="Próximo mês"
                                className="hover:text-white transition-colors px-2 py-0.5 rounded hover:bg-white/10 cursor-pointer flex items-center justify-center"
                            >
                                →
                            </button>
                        </div>
                    </div>

                    {/* Cabeçalho dos Dias da Semana */}
                    <div className="grid grid-cols-7 gap-2 mb-1.5 relative z-10">
                        {WEEKDAYS.map((day) => (
                            <div key={day} className="text-center text-xs font-semibold text-brand-cream">
                                {day}
                            </div>
                        ))}
                    </div>

                    {/* Grade dos Dias */}
                    <div className="grid grid-cols-7 gap-y-2 gap-x-1.5 flex-1 content-center items-center relative z-10">
                        {/* Espaçadores para o primeiro dia do mês */}
                        {[...Array(firstDayIndex)].map((_, i) => (
                            <div key={`empty-${i}`} className="w-8 h-8 sm:w-9 sm:h-9 xl:w-12 xl:h-12" />
                        ))}

                        {/* Dias do mês */}
                        {[...Array(daysInMonth)].map((_, i) => {
                            const day = i + 1;
                            const isToday = isCurrentRealMonth && day === realTodayDay;
                            const dayTasks = tasksByDay[day] || [];
                            const hasTasks = dayTasks.length > 0;
                            const isSelected = selectedDay === day;

                            let className =
                                "w-8 h-8 sm:w-9 sm:h-9 xl:w-12 xl:h-12 mx-auto flex flex-col items-center justify-center rounded-xl text-xs sm:text-sm xl:text-base font-medium transition-all duration-200 cursor-pointer relative ";

                            if (isToday) {
                                className += "bg-brand-cream text-brand-blue shadow-md shadow-brand-cream/30 font-bold";
                                if (isSelected) {
                                    className += " ring-2 ring-white scale-110";
                                }
                            } else if (isSelected) {
                                className += "bg-brand-rock text-brand-blue shadow-lg ring-2 ring-white scale-110 font-bold";
                            } else if (hasTasks) {
                                className += "bg-brand-rock text-black hover:bg-brand-blue hover:text-white hover:scale-110 shadow-md shadow-brand-rock/30 font-bold";
                            } else {
                                className += "text-zinc-300 hover:bg-white/10 hover:text-white";
                            }

                            return (
                                <div key={day} className="flex justify-center">
                                    <button
                                        type="button"
                                        onClick={() => setSelectedDay(selectedDay === day ? null : day)}
                                        title={
                                            hasTasks
                                                ? `${dayTasks.length} tarefa(s) com entrega neste dia`
                                                : isToday
                                                ? "Hoje"
                                                : `Dia ${day}`
                                        }
                                        className={className}
                                    >
                                        <span>{day}</span>
                                        {hasTasks && !isSelected && (
                                            <span className="w-1 h-1 rounded-full bg-black absolute bottom-1" />
                                        )}
                                    </button>
                                </div>
                            );
                        })}
                    </div>

                    <div className="flex items-center justify-center gap-5 mt-2 relative z-10 text-xs font-medium text-brand-cream">
                        <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-sm bg-brand-cream" aria-hidden="true" />
                            <span>Hoje</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-sm bg-brand-rock" aria-hidden="true" />
                            <span>Dia selecionado</span>
                        </div>
                    </div>
                </div>

                {/* Lista de Tarefas com Deadline */}
                <div className="flex flex-col h-[460px] overflow-y-auto pr-1">
                    <div className="flex items-center justify-between mb-2.5 shrink-0">
                        <span className="text-xs font-bold uppercase tracking-wider text-gray-500">
                            {selectedDay !== null
                                ? `Entregas em ${selectedDay} de ${MONTH_NAMES[currentMonth]}`
                                : `Entregas de ${MONTH_NAMES[currentMonth]}`}
                        </span>
                        {selectedDay !== null && (
                            <button
                                onClick={() => setSelectedDay(null)}
                                className="text-[11px] font-bold text-brand-blue hover:underline cursor-pointer"
                            >
                                Ver todos
                            </button>
                        )}
                    </div>

                    {displayedTasks.length === 0 ? (
                        <div className="bg-white rounded-2xl p-6 flex flex-col items-center justify-center text-center shadow-sm border border-gray-100 flex-1">
                            <div className="w-12 h-12 rounded-2xl bg-brand-rock/15 text-brand-blue flex items-center justify-center mb-3">
                                <FiCalendar size={24} />
                            </div>
                            <h4 className="font-bold text-gray-800 text-sm mb-1">
                                {selectedDay !== null
                                    ? `Sem entregas no dia ${selectedDay}`
                                    : "Nenhuma entrega neste mês"}
                            </h4>
                            <p className="text-xs text-gray-500 max-w-[200px] mb-4">
                                {selectedDay !== null
                                    ? "Não há nenhuma tarefa agendada com entrega para este dia."
                                    : "Defina datas de entrega para suas tarefas no Kanban para vê-las aqui."}
                            </p>
                            <Link
                                href="/projetos"
                                className="text-xs font-bold text-brand-blue hover:underline flex items-center gap-1"
                            >
                                <span>Ver Projetos e Kanban</span>
                                <FiArrowRight size={12} />
                            </Link>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-3">
                            {displayedTasks.map((task) => {
                                let dayNum = "--";
                                let weekdayAbbr = "TASK";
                                if (task.due_date) {
                                    try {
                                        const dParts = task.due_date.slice(0, 10).split("-");
                                        dayNum = dParts[2] || "--";
                                        const dateObj = new Date(
                                            parseInt(dParts[0], 10),
                                            parseInt(dParts[1], 10) - 1,
                                            parseInt(dParts[2], 10)
                                        );
                                        weekdayAbbr = WEEKDAYS_SHORT[dateObj.getDay()] || "DIA";
                                    } catch {}
                                }
                                const statusInfo = getStatusLabel(task.status);

                                return (
                                    <button
                                        type="button"
                                        key={task.id}
                                        onClick={() => setSelectedDeliveryTask(task)}
                                        className="w-full text-left bg-white rounded-2xl p-3.5 flex items-center space-x-3.5 shadow-sm border border-transparent hover:border-brand-rock/50 hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer group shrink-0"
                                    >
                                        {/* Badge do Dia */}
                                        <div className="bg-[#16587B] group-hover:bg-brand-rock transition-colors duration-300 w-[64px] h-[64px] rounded-2xl flex flex-col justify-center items-center shrink-0 shadow-sm">
                                            <span className="text-xl font-black text-brand-rock group-hover:text-[#16587B] transition-colors duration-300">
                                                {dayNum}
                                            </span>
                                            <span className="text-[10px] font-bold text-zinc-300 group-hover:text-[#16587B]/80 mt-[-2px] transition-colors duration-300">
                                                {weekdayAbbr}
                                            </span>
                                        </div>

                                        {/* Informações da Tarefa */}
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 mb-1">
                                                {task.project_name && (
                                                    <span className="text-[10px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md truncate max-w-[110px]">
                                                        {task.project_name}
                                                    </span>
                                                )}
                                                {getPriorityBadge(task.priority)}
                                            </div>
                                            <h4 className="font-bold text-zinc-900 text-sm leading-tight mb-1 group-hover:text-brand-rock-deep transition-colors duration-300 truncate">
                                                {task.title}
                                            </h4>
                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${statusInfo.color}`}>
                                                {statusInfo.label}
                                            </span>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

            </div>

            <section className="mt-10" aria-label="Indicadores reais dos seus projetos">
                {loadingDashboardMetrics ? (
                    <p className="rounded-xl bg-white px-4 py-8 text-center text-sm text-zinc-500 shadow-sm">
                        Carregando indicadores dos projetos...
                    </p>
                ) : dashboardMetricsError ? (
                    <p
                        role="alert"
                        className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                    >
                        Não foi possível carregar os indicadores: {dashboardMetricsError}
                    </p>
                ) : dashboardMetrics ? (
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                        <div className="flex items-center justify-between rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                            <div>
                                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                                    Projetos vinculados
                                </span>
                                <span className="text-2xl font-black text-zinc-900">
                                    {dashboardMetrics.project_count.toLocaleString("pt-BR")}
                                </span>
                                <span className="mt-0.5 block text-[11px] text-zinc-400">
                                    {dashboardMetrics.team_count} equipes relacionadas
                                </span>
                            </div>
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-blue/5 text-brand-blue">
                                <FiFolder size={22} />
                            </div>
                        </div>

                        <div className="flex items-center justify-between rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                            <div>
                                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                                    Tarefas nos projetos
                                </span>
                                <div className="flex items-baseline gap-2">
                                    <span className="text-2xl font-black text-zinc-900">
                                        {dashboardMetrics.task_count.toLocaleString("pt-BR")}
                                    </span>
                                    <span className="text-xs font-bold text-brand-blue">
                                        {dashboardMetrics.completed_task_count.toLocaleString("pt-BR")} concluídas
                                    </span>
                                </div>
                                <span className="mt-0.5 block text-[11px] text-zinc-400">
                                    {dashboardMetrics.in_progress_task_count.toLocaleString("pt-BR")} em andamento
                                </span>
                            </div>
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-blue/5 text-brand-blue">
                                <FiLayers size={22} />
                            </div>
                        </div>

                        <div className="flex items-center justify-between rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
                            <div>
                                <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-zinc-500">
                                    Conclusão das tarefas
                                </span>
                                <span className="text-2xl font-black text-zinc-900">
                                    {dashboardMetrics.completion_rate === null
                                        ? "—"
                                        : `${dashboardMetrics.completion_rate.toLocaleString("pt-BR", {
                                            maximumFractionDigits: 1,
                                        })}%`}
                                </span>
                                <span className="mt-0.5 block text-[11px] text-zinc-400">
                                    {dashboardMetrics.task_count === 0
                                        ? "Nenhuma tarefa cadastrada"
                                        : `${dashboardMetrics.completed_task_count} de ${dashboardMetrics.task_count} concluídas`}
                                </span>
                            </div>
                            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-rock/15 text-brand-blue">
                                <FiTrendingUp size={22} />
                            </div>
                        </div>

                    </div>
                ) : null}
            </section>

            {/* Atividades Recentes do Time */}
            <div className="bg-white rounded-2xl p-7 border border-zinc-200/80 shadow-sm mt-8">
                <div className="flex items-center justify-between mb-5">
                    <div className="flex items-center space-x-2.5">
                        <div className="w-9 h-9 rounded-xl bg-brand-blue/5 text-brand-blue flex items-center justify-center">
                            <FiActivity size={18} />
                        </div>
                        <div>
                            <h3 className="font-bold text-zinc-900 text-base">Atividades Recentes do Time</h3>
                            <p className="text-xs text-zinc-500">Mensagens e tarefas recentes das suas equipes</p>
                        </div>
                    </div>
                    <Link
                        href="/projetos"
                        className="text-xs font-bold text-brand-blue hover:underline flex items-center gap-1"
                    >
                        <span>Explorar Projetos</span>
                        <FiArrowUpRight size={14} />
                    </Link>
                </div>

                {loadingActivities ? (
                    <p className="rounded-xl bg-zinc-50 px-4 py-8 text-center text-sm text-zinc-500">
                        Carregando atividades recentes...
                    </p>
                ) : activitiesError ? (
                    <p
                        role="alert"
                        className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                    >
                        {activitiesError}
                    </p>
                ) : recentActivities.length === 0 ? (
                    <p className="rounded-xl bg-zinc-50 px-4 py-8 text-center text-sm text-zinc-500">
                        Nenhuma atividade recente.
                    </p>
                ) : (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                        {recentActivities.map((activity) => (
                            <Link
                                key={activity.id}
                                href={activity.href}
                                className="flex min-w-0 items-start gap-3 rounded-xl border border-zinc-200/60 bg-zinc-50 p-3.5 transition hover:border-brand-rock hover:bg-white"
                            >
                                {activity.actor_avatar_url ? (
                                    <img
                                        src={activity.actor_avatar_url}
                                        alt=""
                                        className="h-8 w-8 shrink-0 rounded-full object-cover"
                                    />
                                ) : (
                                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-blue/10 text-xs font-bold text-brand-blue">
                                        {(activity.actor_name?.charAt(0) || (activity.kind === "message" ? "M" : "T")).toUpperCase()}
                                    </span>
                                )}
                                <span className="min-w-0">
                                    {activity.kind === "message" ? (
                                        <>
                                            <span className="block text-xs leading-snug text-zinc-800">
                                                <strong className="text-zinc-900">
                                                    {activity.actor_name}
                                                </strong>{" "}
                                                enviou uma mensagem em{" "}
                                                <strong className="text-brand-blue">
                                                    {activity.team_name || "uma equipe"}
                                                </strong>
                                            </span>
                                            <span className="mt-1 block line-clamp-2 break-words text-xs text-zinc-600">
                                                {activity.content}
                                            </span>
                                        </>
                                    ) : (
                                        <>
                                            <span className="block text-xs leading-snug text-zinc-800">
                                                {activity.actor_name ? (
                                                    <>
                                                        <strong className="text-zinc-900">
                                                            {activity.actor_name}
                                                        </strong>{" "}
                                                        {activity.action === "created"
                                                            ? "criou"
                                                            : activity.action === "deleted"
                                                              ? "excluiu"
                                                              : activity.action === "status_changed"
                                                                ? "moveu"
                                                                : "atualizou"}{" "}
                                                        a tarefa{" "}
                                                    </>
                                                ) : (
                                                    <>Tarefa </>
                                                )}
                                                <strong className="text-zinc-900">
                                                    {activity.task_title}
                                                </strong>{" "}
                                                {activity.actor_name
                                                    ? "em"
                                                    : activity.action === "created"
                                                      ? "criada em"
                                                      : "atualizada em"}{" "}
                                                <strong className="text-brand-blue">
                                                    {activity.project_name || "um projeto"}
                                                </strong>
                                            </span>
                                        </>
                                    )}
                                    <span className="mt-1 block text-[10px] text-zinc-400">
                                        {formatActivityTime(activity.occurred_at)}
                                    </span>
                                </span>
                            </Link>
                        ))}
                    </div>
                )}
            </div>

            <NotificationsModal
                isOpen={isNotificationsOpen}
                onClose={() => setIsNotificationsOpen(false)}
                userId={userId}
                onUnreadCountChange={setUnreadCount}
            />
            {/* Modal de Detalhes da Entrega */}
            {selectedDeliveryTask && (
                <div
                    className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
                    onClick={() => setSelectedDeliveryTask(null)}
                >
                    <div
                        className="bg-white rounded-3xl shadow-2xl border border-gray-100 w-full max-w-lg p-6 md:p-7 space-y-5"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-start justify-between gap-4">
                            <div className="space-y-1.5 min-w-0">
                                {selectedDeliveryTask.project_name && (
                                    <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-brand-blue bg-brand-blue/10 px-2.5 py-0.5 rounded-full">
                                        {selectedDeliveryTask.project_name}
                                    </span>
                                )}
                                <h3 className="text-xl font-extrabold text-gray-900 leading-snug">
                                    {selectedDeliveryTask.title}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedDeliveryTask(null)}
                                className="px-3 py-1.5 rounded-full text-xs font-bold text-gray-500 hover:text-gray-800 hover:bg-gray-100 transition-colors cursor-pointer shrink-0"
                            >
                                Fechar
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="px-2.5 py-1 rounded-full font-bold bg-slate-100 text-slate-700">
                                Status: {getStatusLabel(selectedDeliveryTask.status).label}
                            </span>
                            <span className="px-2.5 py-1 rounded-full font-bold bg-amber-100 text-amber-800 uppercase text-[11px]">
                                Prioridade: {selectedDeliveryTask.priority === "high" ? "Alta" : selectedDeliveryTask.priority === "low" ? "Baixa" : "Média"}
                            </span>
                            {selectedDeliveryTask.due_date && (
                                <span className="px-2.5 py-1 rounded-full font-semibold bg-blue-50 text-brand-blue flex items-center gap-1.5">
                                    <FiCalendar size={12} />
                                    <span>
                                        {selectedDeliveryTask.due_date
                                            .slice(0, 10)
                                            .split("-")
                                            .reverse()
                                            .join("/")}
                                    </span>
                                </span>
                            )}
                        </div>

                        <div className="bg-gray-50 rounded-2xl p-4 border border-gray-100">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                                Descrição
                            </p>
                            <p className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">
                                {selectedDeliveryTask.description || "Sem descrição."}
                            </p>
                        </div>

                        <div className="pt-2 flex items-center justify-end gap-3">
                            <Link
                                href={
                                    selectedDeliveryTask.project_id
                                        ? `/projetos/${selectedDeliveryTask.project_id}`
                                        : "/projetos"
                                }
                                className="bg-brand-blue hover:bg-brand-blue-deep text-white px-5 py-2.5 rounded-full font-bold text-xs uppercase tracking-wider shadow-md flex items-center gap-2 transition-all"
                            >
                                <span>Abrir no Kanban</span>
                                <FiArrowRight size={14} />
                            </Link>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
