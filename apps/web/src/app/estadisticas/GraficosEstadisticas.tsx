import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ReactNode } from "react";
import { etiquetaEstado } from "@/lib/estados/presentacion";

type ModoGrafico = "meses" | "semanas" | "dias";

type SerieTemporal = {
  mes?: string;
  semana?: string;
  dia?: string;
  total: number;
  cerrados: number;
  pendientes: number;
  reparados?: number;
};

type EstadisticasGraficosProps = {
  vista?: "fallas" | "solicitudes";
  chartMode: ModoGrafico;
  estadisticasMensuales: SerieTemporal[];
  estadisticasSemanales?: SerieTemporal[];
  estadisticasDiarias?: SerieTemporal[];
  pisos: Array<{ piso: string; cantidad: number }>;
  tipos: Array<{ tipo: string; cantidad: number }>;
  distribucionEstados: Array<{
    estado: string;
    cantidad: number;
    porcentaje: number;
  }>;
  ubicaciones: Array<{ ubicacion: string; cantidad: number }>;
};

const COLORES_DISTRIBUCION = [
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
];

const TOOLTIP_ESTILO = {
  backgroundColor: "rgba(24, 24, 27, 0.94)",
  border: "1px solid #3f3f46",
  borderRadius: "0.5rem",
  color: "#e5e7eb",
};

function PanelGrafico({
  titulo,
  children,
}: {
  titulo: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-5 dark:border-zinc-700 dark:bg-zinc-900">
      <h3 className="mb-4 text-base font-semibold text-slate-900 dark:text-slate-100">
        {titulo}
      </h3>
      {children}
    </section>
  );
}

export default function GraficosEstadisticas(props: EstadisticasGraficosProps) {
  const serieTemporal =
    props.chartMode === "meses"
      ? props.estadisticasMensuales
      : props.chartMode === "semanas"
        ? props.estadisticasSemanales
        : props.estadisticasDiarias;
  const claveTemporal =
    props.chartMode === "meses"
      ? "mes"
      : props.chartMode === "semanas"
        ? "semana"
        : "dia";

  return (
    <div className="space-y-5">
      <PanelGrafico titulo={`Evolución de ${props.vista ?? "fallas"}`}>
        {serieTemporal?.length ? (
          <div className="overflow-x-auto">
            <div className="h-[300px] min-w-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={serieTemporal}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#71717a"
                    strokeOpacity={0.25}
                  />
                  <XAxis dataKey={claveTemporal} tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip contentStyle={TOOLTIP_ESTILO} />
                  <Line
                    type="monotone"
                    dataKey="total"
                    stroke="#3b82f6"
                    strokeWidth={2}
                    name="Total"
                  />
                  <Line
                    type="monotone"
                    dataKey={
                      props.vista === "solicitudes" ? "reparados" : "cerrados"
                    }
                    stroke="#10b981"
                    strokeWidth={2}
                    name={
                      props.vista === "solicitudes" ? "Completadas" : "Cerrados"
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="pendientes"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    name="Pendientes"
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <p
            className={[
              "rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-sm",
              "text-slate-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-400",
            ].join(" ")}
          >
            No hay datos{" "}
            {props.chartMode === "meses"
              ? "mensuales"
              : props.chartMode === "semanas"
                ? "semanales"
                : "diarios"}{" "}
            disponibles.
          </p>
        )}
      </PanelGrafico>

      <div className="grid gap-5 lg:grid-cols-2">
        <PanelGrafico
          titulo={`${props.vista === "solicitudes" ? "Solicitudes" : "Fallas"} por piso`}
        >
          <div className="overflow-x-auto">
            <div className="h-[300px] min-w-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={props.pisos}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#71717a"
                    strokeOpacity={0.25}
                  />
                  <XAxis dataKey="piso" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip contentStyle={TOOLTIP_ESTILO} />
                  <Bar dataKey="cantidad" fill="#3b82f6" name="Tickets" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </PanelGrafico>

        <PanelGrafico titulo="Tipos de equipo con más reportes">
          <div className="overflow-x-auto">
            <div className="h-[300px] min-w-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={props.tipos}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#71717a"
                    strokeOpacity={0.25}
                  />
                  <XAxis
                    dataKey="tipo"
                    angle={-35}
                    textAnchor="end"
                    height={90}
                    tick={{ fontSize: 11 }}
                  />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip contentStyle={TOOLTIP_ESTILO} />
                  <Bar dataKey="cantidad" fill="#0f766e" name="Tickets" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </PanelGrafico>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <PanelGrafico titulo="Distribución por estado">
          <div className="grid items-center gap-4 sm:grid-cols-2">
            <div className="h-[200px] min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={props.distribucionEstados}
                    dataKey="cantidad"
                    nameKey="estado"
                    cx="50%"
                    cy="50%"
                    outerRadius={78}
                    innerRadius={42}
                  >
                    {props.distribucionEstados.map((item, index) => (
                      <Cell
                        key={item.estado}
                        fill={
                          COLORES_DISTRIBUCION[
                            index % COLORES_DISTRIBUCION.length
                          ]
                        }
                      />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_ESTILO} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-2">
              {props.distribucionEstados.map((item, index) => (
                <li
                  className="flex items-center justify-between gap-3 text-sm"
                  key={item.estado}
                >
                  <span className="flex min-w-0 items-center gap-2 text-slate-700 dark:text-zinc-300">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor:
                          COLORES_DISTRIBUCION[
                            index % COLORES_DISTRIBUCION.length
                          ],
                      }}
                    />
                    <span className="truncate">
                      {props.vista === "solicitudes" &&
                      item.estado === "Reparados"
                        ? "Completadas"
                        : etiquetaEstado(item.estado)}
                    </span>
                  </span>
                  <span className="shrink-0 font-medium text-slate-900 dark:text-slate-100">
                    {item.cantidad}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      ({item.porcentaje}%)
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </PanelGrafico>

        <PanelGrafico titulo="Ubicaciones con más reportes">
          <div className="overflow-x-auto">
            <div className="h-[300px] min-w-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={props.ubicaciones} layout="vertical">
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="#71717a"
                    strokeOpacity={0.25}
                  />
                  <XAxis type="number" tick={{ fontSize: 12 }} />
                  <YAxis
                    dataKey="ubicacion"
                    type="category"
                    width={120}
                    tick={{ fontSize: 11 }}
                  />
                  <Tooltip contentStyle={TOOLTIP_ESTILO} />
                  <Bar dataKey="cantidad" fill="#0f766e" name="Tickets" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </PanelGrafico>
      </div>
    </div>
  );
}
