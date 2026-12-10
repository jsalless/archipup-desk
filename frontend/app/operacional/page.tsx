"use client";

import { useEffect, useState } from "react";
import {
  FiActivity,
  FiAlertCircle,
  FiCalendar,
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
  projects: {
    project: ProjectOption;
    summary: {
      revenue_robux_total: number | null;
      average_daily_active_users: number | null;
    };
    series: MetricPoint[];
  }[];
}

type MetricKey = "revenue_robux" | "daily_active_users";
const MAX_SELECTED_PROJECTS = 4;
const SERIES_COLORS = ["#16587B", "#84B3CE", "#141735", "#6B7280"];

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
  projects,
  metric,
  formatValue,
}: {
  title: string;
  description: string;
  projects: OperationalMetrics["projects"];
  metric: MetricKey;
  formatValue: (value: number) => string;
}) {
  const chartSeries = projects.map((item, index) => {
    const points = item.series.flatMap((point, pointIndex) => {
      const value = point[metric];
      if (value === null) return [];
      const width = 900;
      const paddingX = 28;
      const usableWidth = width - paddingX * 2;
      const x =
        item.series.length === 1
          ? width / 2
          : paddingX + (pointIndex / (item.series.length - 1)) * usableWidth;
      return [{ x, value, date: point.date }];
    });
    return {
      project: item.project,
      color: SERIES_COLORS[index],
      points,
    };
  });
  const values = chartSeries.flatMap((series) =>
    series.points.map((point) => point.value)
  );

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
  const usableHeight = height - paddingY * 2;
  const chartSeriesWithCoordinates = chartSeries.map((series) => ({
    ...series,
    points: series.points.map((point) => ({
      ...point,
      y: height - paddingY - (point.value / chartScale) * usableHeight,
    })),
  }));
  const allDataPoints = chartSeriesWithCoordinates.flatMap((series) => series.points);
  const firstDate = allDataPoints.reduce(
    (first, point) => (point.date < first ? point.date : first),
    allDataPoints[0].date
  );
  const lastDate = allDataPoints.reduce(
    (last, point) => (point.date > last ? point.date : last),
    allDataPoints[0].date
  );

  return (
    <section className="rounded-3xl border border-gray-100 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-gray-900">{title}</h2>
          <p className="mt-1 text-xs text-gray-500">{description}</p>
        </div>
        <span className="text-xs font-semibold text-gray-500">
          Pico entre projetos: {formatValue(peakValue)}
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
          {chartSeriesWithCoordinates.map((series) => (
            <g key={series.project.id}>
              {series.points.length > 1 && (
                <polyline
                  points={series.points.map(({ x, y }) => `${x},${y}`).join(" ")}
                  fill="none"
                  stroke={series.color}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {series.points.map(({ x, y, value, date }) => (
                <circle
                  key={`${series.project.id}-${date}`}
                  cx={x}
                  cy={y}
                  r="3"
                  fill="white"
                  stroke={series.color}
                  strokeWidth="2"
                >
                  <title>
                    {`${series.project.name} · ${formatChartDate(date)}: ${formatValue(value)}`}
                  </title>
                </circle>
              ))}
            </g>
          ))}
        </svg>
      </div>
      <div className="mt-1 flex justify-between text-[11px] font-medium text-gray-400">
        <span>{formatChartDate(firstDate)}</span>
        <span>{formatChartDate(lastDate)}</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
        {chartSeries.map((series) => (
          <span
            key={series.project.id}
            className="inline-flex items-center gap-2 text-xs font-semibold text-gray-600"
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: series.color }}
            />
            {series.project.name}
          </span>
        ))}
      </div>
    </section>
  );
}

export default function OperationalPage() {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState(getInitialDateRange);
  const [metrics, setMetrics] = useState<{
    requestKey: string;
    data: OperationalMetrics;
  } | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingMetrics, setLoadingMetrics] = useState(false);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const today = toInputDate(new Date());
  const invalidDateRange = dateRange.start > dateRange.end;
  const requestKey = JSON.stringify([
    selectedProjectIds,
    dateRange.start,
    dateRange.end,
  ]);
  const displayedMetrics =
    metrics?.requestKey === requestKey ? metrics.data : null;
  const isLoadingMetrics =
    loadingMetrics && selectedProjectIds.length > 0 && !invalidDateRange;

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
        if (data.length > 0) {
          setSelectedProjectIds((current) =>
            current.length > 0 ? current : [data[0].id]
          );
        }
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
    if (selectedProjectIds.length === 0 || invalidDateRange) return;
    const controller = new AbortController();

    async function loadMetrics() {
      setLoadingMetrics(true);
      setMetricsError(null);
      setMetrics(null);
      const params = new URLSearchParams();
      selectedProjectIds.forEach((projectId) => params.append("project_ids", projectId));
      params.set("start_date", dateRange.start);
      params.set("end_date", dateRange.end);

      try {
        const response = await fetch(
          `${API_BASE_URL}/api/operacional/metrics?${params.toString()}`,
          {
            headers: getAuthHeaders(),
            signal: controller.signal,
          }
        );
        const result: OperationalMetrics & { detail?: string } = await response.json();
        if (!response.ok) {
          throw new Error(
            result.detail || "Não foi possível carregar as métricas."
          );
        }
        setMetrics({ requestKey, data: result });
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
  }, [selectedProjectIds, dateRange.start, dateRange.end, invalidDateRange, requestKey]);

  function toggleProject(projectId: string) {
    setSelectedProjectIds((current) => {
      if (current.includes(projectId)) {
        return current.filter((id) => id !== projectId);
      }
      if (current.length >= MAX_SELECTED_PROJECTS) return current;
      return [...current, projectId];
    });
  }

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

        <section className="mb-6 grid gap-5 rounded-3xl border border-white/80 bg-white p-5 shadow-sm xl:grid-cols-[minmax(0,1.5fr)_minmax(180px,0.7fr)_minmax(180px,0.7fr)] xl:items-end">
          <fieldset className="min-w-0">
            <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-gray-600">
              Projetos / jogos (até {MAX_SELECTED_PROJECTS})
            </legend>
            <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto">
              {projects.map((project) => {
                const checked = selectedProjectIds.includes(project.id);
                const limitReached =
                  selectedProjectIds.length >= MAX_SELECTED_PROJECTS && !checked;
                return (
                  <label
                    key={project.id}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                      checked
                        ? "border-brand-blue bg-brand-blue text-white"
                        : "border-gray-200 bg-gray-50 text-gray-700 hover:border-brand-rock"
                    } ${limitReached ? "cursor-not-allowed opacity-50" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={limitReached}
                      onChange={() => toggleProject(project.id)}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 items-center justify-center rounded border text-[10px] ${
                        checked
                          ? "border-white/80 bg-white text-brand-blue"
                          : "border-gray-400 bg-white"
                      }`}
                    >
                      {checked ? "✓" : ""}
                    </span>
                    {project.name}
                  </label>
                );
              })}
              {projects.length === 0 && (
                <p className="text-sm text-gray-500">Nenhum projeto disponível.</p>
              )}
            </div>
          </fieldset>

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

        {projects.length > 0 && selectedProjectIds.length === 0 && (
          <div className="mb-6 rounded-2xl border border-brand-rock/50 bg-white px-4 py-3 text-sm text-gray-600">
            Selecione ao menos um projeto para ver as métricas.
          </div>
        )}

        {metricsError && selectedProjectIds.length > 0 && !invalidDateRange && (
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
            <div className="mb-6 grid gap-4 sm:grid-cols-2 2xl:grid-cols-4">
              {(displayedMetrics?.projects ?? []).map((item, index) => (
                <article
                  key={item.project.id}
                  className="rounded-3xl border border-brand-rock/40 bg-white p-5 shadow-sm"
                  style={{ borderTopColor: SERIES_COLORS[index], borderTopWidth: 4 }}
                >
                  <div className="mb-5 flex items-start justify-between gap-3">
                    <h2 className="min-w-0 break-words text-sm font-bold text-gray-800">
                      {item.project.name}
                    </h2>
                    <span className="shrink-0 rounded-xl bg-brand-rock/20 p-2 text-brand-blue">
                      <FiActivity size={17} />
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                        Receita
                      </p>
                      <p className="mt-1 break-words text-lg font-black text-[#141735]">
                        {isLoadingMetrics
                          ? "..."
                          : item.summary.revenue_robux_total == null
                            ? "—"
                            : formatNumber(item.summary.revenue_robux_total)}
                      </p>
                      <p className="text-[10px] text-gray-500">Robux</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                        DAU médio
                      </p>
                      <p className="mt-1 break-words text-lg font-black text-brand-blue">
                        {isLoadingMetrics
                          ? "..."
                          : item.summary.average_daily_active_users == null
                            ? "—"
                            : formatNumber(item.summary.average_daily_active_users)}
                      </p>
                      <p className="text-[10px] text-gray-500">jogadores / dia</p>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {isLoadingMetrics && (
              <div className="mb-4 flex items-center gap-2 text-sm font-medium text-gray-500">
                <FiRefreshCw className="animate-spin" size={15} />
                Buscando métricas no Roblox...
              </div>
            )}

            <div className="grid gap-4 xl:grid-cols-2">
              <MetricChart
                title="Receita diária"
                description="Compare os Robux recebidos por jogo em cada dia."
                projects={displayedMetrics?.projects ?? []}
                metric="revenue_robux"
                formatValue={(value) => `${formatNumber(value)} Robux`}
              />
              <MetricChart
                title="Jogadores ativos por dia"
                description="Compare o DAU diário de cada jogo. Os públicos não são somados."
                projects={displayedMetrics?.projects ?? []}
                metric="daily_active_users"
                formatValue={(value) => formatNumber(value)}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
