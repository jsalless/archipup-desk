"use client";

import { useState, useEffect, useMemo } from "react";
import { IoMdNotificationsOutline } from "react-icons/io";
import { FiCalendar, FiLayers, FiFolder, FiArrowRight, FiTrendingUp, FiDollarSign, FiUsers, FiTarget, FiActivity, FiArrowUpRight } from "react-icons/fi";
import Link from "next/link";
import { NotificationsModal } from "@/components/notificationsModal";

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

const MONTH_NAMES = [
    "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
    "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
];

const WEEKDAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const WEEKDAYS_SHORT = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SÁB"];

export default function Home() {
    const [userName, setUserName] = useState("Johnn");
    const [userId, setUserId] = useState<string>("");
    const [avatarUrl, setAvatarUrl] = useState("/Avatar1.svg");
    const [unreadCount, setUnreadCount] = useState(0);
    const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

    // Estado do Calendário e Tarefas
    const [currentDate, setCurrentDate] = useState(new Date());
    const [tasks, setTasks] = useState<TaskItem[]>([]);
    const [loadingTasks, setLoadingTasks] = useState(false);
    const [selectedDay, setSelectedDay] = useState<number | null>(null);

    const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

    const getAuthHeader = (): Record<string, string> => {
        if (typeof window === "undefined") return {};
        const token =
            localStorage.getItem("partner_token") || sessionStorage.getItem("partner_token");
        return token ? { Authorization: `Bearer ${token}` } : {};
    };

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
                                        const dParts = task.due_date.split("-");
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
                                    <Link
                                        key={task.id}
                                        href={task.project_id ? `/projetos/${task.project_id}` : "/projetos"}
                                        className="bg-white rounded-2xl p-3.5 flex items-center space-x-3.5 shadow-sm border border-transparent hover:border-brand-rock/50 hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer group shrink-0"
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
                                    </Link>
                                );
                            })}
                        </div>
                    )}
                </div>

            </div>

            {/* Quick Corporate KPIs Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-10">
                {/* KPI 1 */}
                <div className="bg-white rounded-2xl p-5 border border-zinc-200/80 shadow-sm flex items-center justify-between hover:shadow-md transition-shadow">
                    <div>
                        <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider block mb-1">Projetos Ativos</span>
                        <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-black text-zinc-900">6</span>
                            <span className="text-xs font-bold text-brand-blue">100% no prazo</span>
                        </div>
                        <span className="text-[11px] text-zinc-400 mt-0.5 block">5 squads em operação</span>
                    </div>
                    <div className="w-12 h-12 rounded-2xl bg-brand-blue/5 text-brand-blue flex items-center justify-center shrink-0">
                        <FiFolder size={22} />
                    </div>
                </div>

                {/* KPI 2 */}
                <div className="bg-white rounded-2xl p-5 border border-zinc-200/80 shadow-sm flex items-center justify-between hover:shadow-md transition-shadow">
                    <div>
                        <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider block mb-1">Tarefas na Sprint</span>
                        <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-black text-zinc-900">84</span>
                            <span className="text-xs font-bold text-brand-blue">52 concluídas</span>
                        </div>
                        <span className="text-[11px] text-zinc-400 mt-0.5 block">18 em progresso ativo</span>
                    </div>
                    <div className="w-12 h-12 rounded-2xl bg-brand-blue/5 text-brand-blue flex items-center justify-center shrink-0">
                        <FiLayers size={22} />
                    </div>
                </div>

                {/* KPI 3 */}
                <div className="bg-white rounded-2xl p-5 border border-zinc-200/80 shadow-sm flex items-center justify-between hover:shadow-md transition-shadow">
                    <div>
                        <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider block mb-1">Taxa de Entrega</span>
                        <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-black text-zinc-900">94.2%</span>
                            <span className="text-xs font-bold text-brand-blue">+6.4%</span>
                        </div>
                        <span className="text-[11px] text-zinc-400 mt-0.5 block">SLA de sprint mantido</span>
                    </div>
                    <div className="w-12 h-12 rounded-2xl bg-brand-rock/15 text-brand-blue flex items-center justify-center shrink-0">
                        <FiTrendingUp size={22} />
                    </div>
                </div>

                {/* KPI 4 */}
                <div className="bg-white rounded-2xl p-5 border border-zinc-200/80 shadow-sm flex items-center justify-between hover:shadow-md transition-shadow">
                    <div>
                        <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider block mb-1">Colaboradores</span>
                        <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-black text-zinc-900">14</span>
                            <span className="text-xs font-bold text-brand-blue">98% ativos</span>
                        </div>
                        <span className="text-[11px] text-zinc-400 mt-0.5 block">Engajamento semanal</span>
                    </div>
                    <div className="w-12 h-12 rounded-2xl bg-brand-rock/15 text-brand-blue flex items-center justify-center shrink-0">
                        <FiUsers size={22} />
                    </div>
                </div>
            </div>

            {/* Meta de Faturamento da Empresa */}
            <div className="grid grid-cols-1 gap-8 mt-8">
                <div className="bg-white rounded-2xl p-7 border border-zinc-200/80 shadow-sm flex flex-col justify-between relative overflow-hidden">
                    <div>
                        {/* Header */}
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                            <div className="flex items-center space-x-3.5">
                                <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-brand-blue to-brand-rock text-white flex items-center justify-center shadow-md shrink-0">
                                    <FiDollarSign size={24} />
                                </div>
                                <div>
                                    <h3 className="text-lg font-bold text-zinc-900 tracking-tight">Meta de Faturamento da Empresa</h3>
                                    <p className="text-xs text-zinc-500 font-medium">Performance Financeira do Q3 • Setembro 2026</p>
                                </div>
                            </div>

                            <div className="inline-flex items-center gap-1.5 bg-brand-rock/15 text-brand-blue border border-brand-rock/30 font-bold text-xs px-3 py-1.5 rounded-full">
                                <FiTrendingUp size={14} />
                                <span>+18.4% vs mês anterior</span>
                            </div>
                        </div>

                        {/* Values Display */}
                        <div className="bg-zinc-50 rounded-2xl p-5 border border-zinc-200/60 mb-6">
                            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
                                <div>
                                    <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block mb-1">Faturamento Realizado</span>
                                    <div className="flex items-baseline gap-2">
                                        <span className="text-3xl md:text-4xl font-black text-zinc-900 tracking-tight">R$ 418.650,00</span>
                                    </div>
                                </div>
                                <div className="text-right">
                                    <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider block mb-1">Meta Mensal</span>
                                    <span className="text-lg font-bold text-zinc-700">R$ 500.000,00</span>
                                </div>
                            </div>

                            {/* Progress Bar */}
                            <div className="mt-4">
                                <div className="flex justify-between items-center text-xs font-bold mb-1.5">
                                    <span className="text-brand-blue flex items-center gap-1">
                                        <FiTarget size={13} />
                                        <span>83,7% da meta alcançada</span>
                                    </span>
                                    <span className="text-zinc-500">Faltam R$ 81.350,00</span>
                                </div>
                                <div className="w-full h-4 bg-zinc-200 rounded-full overflow-hidden p-0.5 border border-zinc-300/60 shadow-inner">
                                    <div
                                        className="h-full rounded-full bg-gradient-to-r from-brand-blue via-brand-blue to-brand-rock shadow-sm transition-all duration-1000"
                                        style={{ width: "83.7%" }}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Mini Supporting Metrics Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div className="bg-zinc-50 border border-zinc-200/60 rounded-xl p-3.5">
                                <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wide block mb-1">Ticket Médio</span>
                                <span className="text-lg font-bold text-zinc-900 block">R$ 14.950,00</span>
                                <span className="text-[10px] font-semibold text-brand-blue mt-0.5 block">+5.2% este mês</span>
                            </div>

                            <div className="bg-zinc-50 border border-zinc-200/60 rounded-xl p-3.5">
                                <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wide block mb-1">Contratos Ativos</span>
                                <span className="text-lg font-bold text-zinc-900 block">28 Clientes</span>
                                <span className="text-[10px] font-semibold text-zinc-500 mt-0.5 block">100% retenção no Q3</span>
                            </div>

                            <div className="bg-zinc-50 border border-zinc-200/60 rounded-xl p-3.5">
                                <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wide block mb-1">Projeção de Fechamento</span>
                                <span className="text-lg font-bold text-brand-blue-deep block">R$ 520.000,00</span>
                                <span className="text-[10px] font-semibold text-brand-blue mt-0.5 block">104% (Superavit previsto)</span>
                            </div>
                        </div>
                    </div>

                    {/* Footer link to BI */}
                    <div className="mt-6 pt-4 border-t border-zinc-100 flex items-center justify-between">
                        <span className="text-xs text-zinc-500">Dados integrados em tempo real com o pipeline do Power BI</span>
                        <Link
                            href="/projetos"
                            className="text-xs font-bold text-brand-blue hover:underline flex items-center gap-1.5"
                        >
                            <span>Ver Relatórios Analíticos</span>
                            <FiArrowRight size={13} />
                        </Link>
                    </div>
                </div>

            </div>

            {/* Atividades Recentes do Time */}
            <div className="bg-white rounded-2xl p-7 border border-zinc-200/80 shadow-sm mt-8">
                <div className="flex items-center justify-between mb-5">
                    <div className="flex items-center space-x-2.5">
                        <div className="w-9 h-9 rounded-xl bg-brand-blue/5 text-brand-blue flex items-center justify-center">
                            <FiActivity size={18} />
                        </div>
                        <div>
                            <h3 className="font-bold text-zinc-900 text-base">Atividades Recentes do Time</h3>
                            <p className="text-xs text-zinc-500">Últimas movimentações em projetos, kanbans e squads</p>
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

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-zinc-50 border border-zinc-200/60 rounded-xl p-3.5 flex items-start space-x-3">
                        <img src="/Avatar2.svg" alt="Camila" className="w-8 h-8 rounded-full shrink-0 mt-0.5" />
                        <div className="min-w-0">
                            <p className="text-xs text-zinc-800 font-medium leading-snug">
                                <span className="font-bold text-zinc-900">Camila Duarte</span> concluiu a tarefa <span className="font-semibold text-brand-blue">Autenticação OAuth2</span>
                            </p>
                            <span className="text-[10px] text-zinc-400 mt-1 block">Há 18 minutos</span>
                        </div>
                    </div>

                    <div className="bg-zinc-50 border border-zinc-200/60 rounded-xl p-3.5 flex items-start space-x-3">
                        <img src="/Avatar3.svg" alt="Lucas" className="w-8 h-8 rounded-full shrink-0 mt-0.5" />
                        <div className="min-w-0">
                            <p className="text-xs text-zinc-800 font-medium leading-snug">
                                <span className="font-bold text-zinc-900">Lucas Ferreira</span> moveu tarefa para <span className="font-semibold text-amber-700">Em Progresso</span>
                            </p>
                            <span className="text-[10px] text-zinc-400 mt-1 block">Há 42 minutos</span>
                        </div>
                    </div>

                    <div className="bg-zinc-50 border border-zinc-200/60 rounded-xl p-3.5 flex items-start space-x-3">
                        <img src="/Avatar3.svg" alt="Gabriel" className="w-8 h-8 rounded-full shrink-0 mt-0.5" />
                        <div className="min-w-0">
                            <p className="text-xs text-zinc-800 font-medium leading-snug">
                                <span className="font-bold text-zinc-900">Gabriel Costa</span> atualizou schema no <span className="font-semibold text-brand-blue">Power BI Analytics</span>
                            </p>
                            <span className="text-[10px] text-zinc-400 mt-1 block">Há 2 horas</span>
                        </div>
                    </div>

                    <div className="bg-zinc-50 border border-zinc-200/60 rounded-xl p-3.5 flex items-start space-x-3">
                        <img src="/Avatar1.svg" alt="Rafael" className="w-8 h-8 rounded-full shrink-0 mt-0.5" />
                        <div className="min-w-0">
                            <p className="text-xs text-zinc-800 font-medium leading-snug">
                                <span className="font-bold text-zinc-900">Rafael Oliveira</span> publicou pauta da <span className="font-semibold text-brand-blue">Sprint Review Q3</span>
                            </p>
                            <span className="text-[10px] text-zinc-400 mt-1 block">Há 3 horas</span>
                        </div>
                    </div>
                </div>
            </div>

            <NotificationsModal
                isOpen={isNotificationsOpen}
                onClose={() => setIsNotificationsOpen(false)}
                userId={userId}
                onUnreadCountChange={setUnreadCount}
            />
        </div>
    );
}
