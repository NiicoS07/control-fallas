"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

interface Laboratorio {
  id: number;
  nombre: string;
  numero?: string;
}

export default function LayoutLaboratorioPage() {
  const params = useParams();
  const router = useRouter();
  const [laboratorio, setLaboratorio] = useState<Laboratorio | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchLaboratorio() {
      try {
        const res = await fetch(`/api/laboratorios/${params.id}`, { cache: "no-store" });
        if (!res.ok) {
          throw new Error("Laboratorio no encontrado");
        }
        const data = await res.json();
        setLaboratorio(data);
      } catch (error) {
        console.error("Error al obtener laboratorio:", error);
        router.push("/admin/laboratorios/gestion");
      } finally {
        setLoading(false);
      }
    }

    if (params.id) {
      fetchLaboratorio();
    }
  }, [params.id, router]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-gray-500">Cargando...</p>
      </div>
    );
  }

  if (!laboratorio) {
    return null;
  }

  return (
    <section className="w-full min-h-[65dvh] pb-6 px-4 sm:px-6 md:px-2 pt-4 md:pt-4">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold">
            Layout de {laboratorio.nombre}
          </h1>
          {laboratorio.numero && (
            <p className="text-sm text-gray-500 mt-1">
              Número: {laboratorio.numero}
            </p>
          )}
        </div>
        <Link
          href="/admin/laboratorios/gestion"
          className="inline-flex items-center gap-2 h-9 px-3 sm:px-4 rounded-lg border border-gray-300 hover:bg-gray-50 text-sm whitespace-nowrap transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Volver</span>
        </Link>
      </div>

      {/* Contenido temporal */}
      <div className="bg-white rounded-xl shadow-md p-8 text-center">
        <div className="max-w-2xl mx-auto">
          <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg
              className="w-8 h-8 text-red-600"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z"
              />
            </svg>
          </div>
          <h2 className="text-lg font-semibold text-gray-800 mb-2">
            Vista de Layout
          </h2>
          <p className="text-gray-600 mb-4">
            Esta sección está en desarrollo. Aquí podrás ver y editar el layout del laboratorio{" "}
            <span className="font-semibold">{laboratorio.nombre}</span>.
          </p>
          <div className="bg-gray-50 rounded-lg p-4 text-sm text-left">
            <p className="text-gray-700">
              <strong>Funcionalidades futuras:</strong>
            </p>
            <ul className="mt-2 space-y-1 text-gray-600">
              <li>• Diseñador visual de layout del laboratorio</li>
              <li>• Posicionamiento de equipos en el espacio</li>
              <li>• Vista en 2D/3D del laboratorio</li>
              <li>• Gestión de ubicaciones de equipos</li>
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
