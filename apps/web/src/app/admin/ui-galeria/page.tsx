"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, CircleUserRound, Search } from "lucide-react";
import { useSession } from "next-auth/react";
import { Badge } from "@/components/ui/Badge";
import { Boton } from "@/components/ui/Boton";
import { CampoFormulario, campoFormularioProps } from "@/components/ui/CampoFormulario";
import { EstadoError } from "@/components/ui/EstadoError";
import { EstadoVacio } from "@/components/ui/EstadoVacio";
import { SkeletonCard, SkeletonTable } from "@/components/ui/Skeleton";
import { Tabla, TablaCabecera, TablaCelda, TablaEncabezado, TablaFila } from "@/components/ui/Tabla";
import { Tarjeta } from "@/components/ui/Tarjeta";

function MuestraComponentes({ tema }: { tema: "claro" | "oscuro" }) {
  const [reintentos, setReintentos] = useState(0);
  const oscuro = tema === "oscuro";

  return (
    <section className={oscuro ? "dark" : ""}>
      <div className="space-y-5 rounded-2xl border border-slate-200 bg-[var(--cf-fondo)] p-5 text-slate-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-slate-100">
        <header className="flex items-baseline justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Tema {tema}</h2>
            <p className="text-sm text-slate-600 dark:text-zinc-400">Muestras de carga, estados, acciones y datos.</p>
          </div>
          <Badge tono="brand">Marca institucional</Badge>
        </header>

        <div className="grid gap-3 sm:grid-cols-2">
          <Tarjeta className="sm:col-span-2" titulo="Solicitudes recientes" descripcion="Sección con título, descripción y acciones." acciones={<Boton size="sm" variant="outline">Ver todas</Boton>}>
            <div className="flex flex-wrap gap-2">
              <Badge estado="PENDIENTE" />
              <Badge estado="EN_REVISION" />
              <Badge estado="REPARADO" />
              <Badge estado="CERRADO" />
              <Badge estado="CANCELADO" />
              <Badge tono="warning"><AlertTriangle className="mr-1 h-3.5 w-3.5" />Revisar ubicación</Badge>
              <Badge tono="success"><CheckCircle2 className="mr-1 h-3.5 w-3.5" />Disponible</Badge>
            </div>
          </Tarjeta>

          <div className="space-y-3">
            <EstadoVacio className="bg-white dark:bg-zinc-900" icono={<Search className="h-6 w-6" />} titulo="No hay equipos con estos filtros" descripcion="Prueba con otro código o limpia los filtros." accion={<Boton variant="outline" size="sm">Limpiar filtros</Boton>} />
            <EstadoError mensaje={`No se pudo cargar el listado${reintentos ? ` (reintentos: ${reintentos})` : ""}.`} onReintentar={() => setReintentos((count) => count + 1)} />
          </div>

          <Tarjeta titulo="Formulario" descripcion="Etiqueta, ayuda y campo con estado de foco." contenidoClassName="space-y-4">
            <CampoFormulario etiqueta="Nombre del equipo" ayuda="Usa el nombre que aparece en la etiqueta del equipo.">
              <input {...campoFormularioProps({ id: `nombre-${tema}`, placeholder: "Ej. Notebook laboratorio 3" })} />
            </CampoFormulario>
            <div className="flex flex-wrap gap-2">
              <Boton>Guardar cambios</Boton>
              <Boton variant="outline">Cancelar</Boton>
              <Boton variant="ghost">Más opciones</Boton>
              <Boton variant="destructive">Eliminar</Boton>
              <Boton cargando textoCargando="Guardando…">Guardar</Boton>
            </div>
          </Tarjeta>
        </div>

        <Tarjeta titulo="Equipos" descripcion="Cabecera fija dentro del área de tabla; hover discreto en filas.">
          <Tabla>
            <TablaCabecera><tr><TablaEncabezado>Código</TablaEncabezado><TablaEncabezado>Equipo</TablaEncabezado><TablaEncabezado>Estado</TablaEncabezado><TablaEncabezado>Responsable</TablaEncabezado></tr></TablaCabecera>
            <tbody>
              <TablaFila><TablaCelda>LAB-014</TablaCelda><TablaCelda>Notebook Dell</TablaCelda><TablaCelda><Badge estado="ACTIVO" /></TablaCelda><TablaCelda><span className="inline-flex items-center gap-2"><CircleUserRound className="h-4 w-4" />María Soto</span></TablaCelda></TablaFila>
              <TablaFila><TablaCelda>LAB-021</TablaCelda><TablaCelda>Proyector Epson</TablaCelda><TablaCelda><Badge estado="EN_REPARACION" /></TablaCelda><TablaCelda>Sin asignar</TablaCelda></TablaFila>
            </tbody>
          </Tabla>
        </Tarjeta>

        <div className="grid gap-3 sm:grid-cols-2">
          <SkeletonCard />
          <SkeletonTable rows={3} columns={3} />
        </div>
      </div>
    </section>
  );
}

export default function UIGaleriaPage() {
  const { data: session, status } = useSession();
  if (process.env.NODE_ENV !== "development") return <main className="p-6">Galería disponible solo en desarrollo.</main>;
  if (status === "loading") {
    return (
      <main
        className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6"
        aria-busy="true"
        aria-label="Cargando galería de componentes"
      >
        <div className="h-8 w-56 animate-pulse rounded bg-slate-200 motion-reduce:animate-none dark:bg-zinc-700" />
        <div className="grid gap-5 md:grid-cols-2">
          <SkeletonCard className="h-[32rem]" />
          <SkeletonCard className="h-[32rem]" />
        </div>
      </main>
    );
  }
  if ((session?.user as { rol?: string } | undefined)?.rol !== "ADMIN") return <main className="p-6">Acceso restringido a administradores.</main>;

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <header>
        <p className="text-sm text-slate-600 dark:text-zinc-400">Vista de desarrollo</p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">Galería de interfaz</h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-zinc-400">Componentes reutilizables de la guía UI, probados sobre las superficies clara y oscura.</p>
      </header>
      <div className="grid gap-6 xl:grid-cols-2">
        <MuestraComponentes tema="claro" />
        <MuestraComponentes tema="oscuro" />
      </div>
    </main>
  );
}
