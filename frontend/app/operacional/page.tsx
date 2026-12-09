"use client";

import { useEffect, useState } from "react";
import {
  FiActivity,
  FiAlertCircle,
  FiCalendar,
  FiDollarSign,
  FiRefreshCw,
  FiUsers,
} from "react-icons/fi";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface ProjectOption {
  id: string;
  name: string;
}

interface MetricPoint {
  date: string;
  revenue_robux: number | null;
  daily_active_users: number | null;
}

interface OperationalMetrics {
  project: ProjectOption;
  summary: {
    revenue_robux_total: number | null;
    average_daily_active_users: number | null;
  };
  series: MetricPoint[];
}

type MetricKey = "revenue_robux" | "daily_active_users";

function toInputDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getInitialDateRange() {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - 29);
  return { start: toInputDate(start), end: toInputDate(end) };
}

function getAuthHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  const token =
    localStorage.getItem("partner_token") ||
    sessionStorage.getItem("partner_token");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function formatNumber(value: number, maximumFractionDigits = 0): string {
  return new Intl.NumberFormat("pt-BR", {
    maximumFractionDigits,
  }).format(value);
}

function formatChartDate(value: string): string {
  return new Date(`${value}T00:00:00`).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
  });
}

function MetricChart({
  title,
  description,
  points,
  metric,
  color,
  formatValue,
}: {
  title: string;
  description: string;
  points: MetricPoint[];
  metric: MetricKey;
  color: string;
  formatValue: (value: number) => string;
}) {
  const values = points
    .map((point) => point[metric])
    .filter((value): value is number => value !== null);

  if (values.length === 0) {
    return (
      <section className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-gray-900">{title}</h2>
        <p className="mt-1 text-xs text-gray-500">{description}</p>
        <div className="mt-6 flex h-48 items-center justify-center rounded-2xl bg-gray-50 text-sm text-gray-400">
          Sem dados para este período.
        </div>
      </section>
    );
  }

  const width = 900;
  const height = 220;
  const paddingX = 28;
  const paddingY = 24;
  const peakValue = Math.max(...values);
  const chartScale = peakValue || 1;
  const usableWidth = width - paddingX * 2;
  const usableHeight = height - paddingY * 2;
  const dataPoints = points.flatMap((point, index) => {
    const value = point[metric];
    if (value === null) return [];
    const x =
      points.length === 1
        ? width / 2
        : paddingX + (index / (points.length - 1)) * usableWidth;
    const y = height - paddingY - (value / chartScale) * usableHeight;
    return [{ x, y, value, date: point.date }];
  });

  return (
    <section className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-gray-900">{title}</h2>
          <p className="mt-1 text-xs text-gray-500">{description}</p>
        </div>
        <span className="text-xs font-semibold text-gray-500">
          Pico: {formatValue(peakValue)}
        </span>
      </div>
      <div className="mt-5 h-48 w-full">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={title}
          className="h-full w-full overflow-visible"
          preserveAspectRatio="none"
        >
          {[0, 0.5, 1].map((fraction) => {
            const y = paddingY + fraction * usableHeight;
            return (
              <line
                key={fraction}
                x1={paddingX}
                x2={width - paddingX}
                y1={y}
                y2={y}
                stroke="#e5e7eb"
                strokeDasharray="4 6"
              />
            );
          })}
          {dataPoints.length > 1 && (
            <polyline
              points={dataPoints.map(({ x, y }) => `${x},${y}`).join(" ")}
              fill="none"
              stroke={color}
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {dataPoints.map(({ x, y, value, date }) => (
            <circle
              key={date}
              cx={x}
              cy={y}
              r="4"
              fill="white"
              stroke={color}
              strokeWidth="3"
            >
              <title>{`${formatChartDate(date)}: ${formatValue(value)}`}</title>
            </circle>
          ))}
        </svg>
      </div>
      <div className="mt-1 flex justify-between text-[11px] font-medium text-gray-400">
        <span>{formatChartDate(dataPoints[0].date)}</span>
        <span>{formatChartDate(dataPoints[dataPoints.length - 1].date)}</span>
      </div>
    </section>
  );
}

export default function OperationalPage() {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [dateRange, setDateRange] = useState(getInitialDateRange);
  const [metrics, setMetrics] = useState<OperationalMetrics | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const today = toInputDate(new Date());
  const invalidDateRange = dateRange.start > dateRange.end;

  useEffect(() => {
    const controller = new AbortController();

    async function loadProjects() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/projects`, {
          headers: getAuthHeaders(),
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error("Não foi possível carregar os projetos.");
        }
        const data: ProjectOption[] = await response.json();
        setProjects(data);
        if (data.length > 0) setSelectedProjectId((current) => current || data[0].id);
      } catch (error) {
        if (controller.signal.aborted) return;
        setProjectsError(
          error instanceof Error ? error.message : "Falha ao carregar os projetos."
        );
      } finally {
        if (!controller.signal.aborted) setLoadingProjects(false);
      }
    }

    loadProjects();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!selectedProjectId || invalidDateRange) return;
    const controller = new AbortController();

    async function loadMetrics() {
      setLoadingMetrics(true);
      setMetricsError(null);
      const params = new URLSearchParams({
        project_id: selectedProjectId,
        start_date: dateRange.start,
        end_date: dateRange.end,
      });

      try {
        const response = await fetch(
          `${API_BASE_URL}/api/operacional/metrics?${params.toString()}`,
          {
            headers: getAuthHeaders(),
            signal: controller.signal,
          }
        );
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(result.detail || "Não foi possível carregar as métricas.");
        }
        setMetrics(result);
      } catch (error) {
        if (controller.signal.aborted) return;
        setMetrics(null);
        setMetricsError(
          error instanceof Error ? error.message : "Falha ao carregar as métricas."
        );
      } finally {
        if (!controller.signal.aborted) setLoadingMetrics(false);
      }
    }

    loadMetrics();
    return () => controller.abort();
  }, [selectedProjectId, dateRange.start, dateRange.end, invalidDateRange]);

  const revenueValue =
    metrics?.summary.revenue_robux_total == null
      ? "—"
      : formatNumber(metrics.summary.revenue_robux_total);
  const activePlayersValue =
    metrics?.summary.average_daily_active_users == null
      ? "—"
      : formatNumber(metrics.summary.average_daily_active_users);

  return (
    <div className="min-h-full w-full bg-brand-cream px-6 py-8 md:px-12">
      <div className="mx-auto max-w-7xl">
        <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-brand-blue">
              <FiActivity size={15} />
              Desempenho Roblox
            </p>
            <h1 className="text-3xl font-black tracking-tight text-gray-900 md:text-4xl">
              Operacional
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-gray-600">
              Acompanhe a receita e os jogadores ativos dos seus jogos.
            </p>
          </div>
          <span className="rounded-full border border-brand-rock/40 bg-white/70 px-4 py-2 text-xs font-bold text-brand-blue">
            Dados em Robux · Analytics Roblox
          </span>
        </header>

        <section className="mb-6 grid gap-4 rounded-3xl border border-white/80 bg-white p-5 shadow-sm md:grid-cols-[minmax(220px,1.3fr)_1fr_1fr] md:items-end">
          <label className="flex flex-col gap-2 text-xs font-bold uppercase tracking-wider text-gray-600">
            Projeto / jogo
            <select
              value={selectedProjectId}
              onChange={(event) => setSelectedProjectId(event.target.value)}
              disabled={loadingProjects || projects.length === 0}
              className="h-11 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm font-semibold normal-case tracking-normal text-gray-800 outline-none transition focus:border-brand-rock focus:ring-2 focus:ring-brand-rock/30 disabled:opacity-60"
            >
              {projects.length === 0 && <option value="">Nenhum projeto disponível</option>}
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-2 text-xs font-bold uppercase tracking-wider text-gray-600">
            De
            <span className="relative">
              <FiCalendar
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="date"
                value={dateRange.start}
                max={dateRange.end}
                onChange={(event) =>
                  setDateRange((current) => ({ ...current, start: event.target.value }))
                }
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 pl-9 pr-3 text-sm font-semibold text-gray-800 outline-none transition focus:border-brand-rock focus:ring-2 focus:ring-brand-rock/30"
              />
            </span>
          </label>

          <label className="flex flex-col gap-2 text-xs font-bold uppercase tracking-wider text-gray-600">
            Até
            <span className="relative">
              <FiCalendar
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="date"
                value={dateRange.end}
                min={dateRange.start}
                max={today}
                onChange={(event) =>
                  setDateRange((current) => ({ ...current, end: event.target.value }))
                }
                className="h-11 w-full rounded-xl border border-gray-200 bg-gray-50 pl-9 pr-3 text-sm font-semibold text-gray-800 outline-none transition focus:border-brand-rock focus:ring-2 focus:ring-brand-rock/30"
              />
            </span>
          </label>
        </section>

        {projectsError && (
          <div className="mb-6 flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            <FiAlertCircle className="shrink-0" />
            <p>{projectsError}</p>
          </div>
        )}

        {invalidDateRange && (
          <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            A data inicial precisa ser anterior ou igual à data final.
          </div>
        )}

        {metricsError && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
            <FiAlertCircle className="mt-0.5 shrink-0" />
            <p>{metricsError}</p>
          </div>
        )}

        {!loadingProjects && projects.length === 0 && !projectsError ? (
          <div className="rounded-3xl border border-dashed border-brand-rock/60 bg-white/70 px-6 py-16 text-center">
            <FiUsers size={30} className="mx-auto mb-3 text-brand-blue" />
            <h2 className="font-bold text-gray-800">Nenhum projeto registrado</h2>
            <p className="mt-1 text-sm text-gray-500">
              Crie um projeto antes de consultar o desempenho dos jogos.
            </p>
          </div>
        ) : (
          <>
            <div className="mb-6 grid gap-4 md:grid-cols-2">
              <article className="rounded-3xl bg-[#141735] p-6 text-white shadow-lg">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-white/65">
                      Receita no período
                    </p>
                    <p className="mt-3 text-3xl font-black tracking-tight">
                      {loadingMetrics ? "..." : revenueValue}
                    </p>
                    <p className="mt-1 text-xs font-medium text-white/60">Robux</p>
                  </div>
                  <span className="rounded-2xl bg-white/10 p-3 text-brand-rock">
                    <FiDollarSign size={22} />
                  </span>
                </div>
              </article>

              <article className="rounded-3xl border border-brand-rock/40 bg-white p-6 shadow-sm">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-gray-500">
                      Média de jogadores ativos
                    </p>
                    <p className="mt-3 text-3xl font-black tracking-tight text-brand-blue">
                      {loadingMetrics ? "..." : activePlayersValue}
                    </p>
                    <p className="mt-1 text-xs font-medium text-gray-500">DAU médio por dia</p>
                  </div>
                  <span className="rounded-2xl bg-brand-rock/20 p-3 text-brand-blue">
                    <FiUsers size={22} />
                  </span>
                </div>
              </article>
            </div>

            {loadingMetrics && (
              <div className="mb-4 flex items-center gap-2 text-sm font-medium text-gray-500">
                <FiRefreshCw className="animate-spin" size={15} />
                Buscando métricas no Roblox...
              </div>
            )}

            <div className="grid gap-4 xl:grid-cols-2">
              <MetricChart
                title="Receita diária"
                description="Robux recebidos em cada dia do período selecionado."
                points={metrics?.series ?? []}
                metric="revenue_robux"
                color="#16587B"
                formatValue={(value) => `${formatNumber(value)} Robux`}
              />
              <MetricChart
                title="Jogadores ativos por dia"
                description="Usuários únicos ativos diariamente (DAU)."
                points={metrics?.series ?? []}
                metric="daily_active_users"
                color="#84B3CE"
                formatValue={(value) => formatNumber(value)}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
