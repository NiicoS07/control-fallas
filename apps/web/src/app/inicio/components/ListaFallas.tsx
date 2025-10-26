"use client";

import { useEffect, useState } from "react";
import { useRealtimeSync } from "@/hooks/useRealtimeSync";
import { AlertCircle, Loader2 } from "lucide-react";

interface Ticket {
  id: number;
  titulo: string | null;
  descripcion: string | null;
  estado: string;
  prioridad: string;
  laboratorio: string;
  laboratorioId: number | null;
  tipoEquipo: string;
  tipoFalla: string;
  cantidadEquipos: number;
  createdAt: Date;
  reportadoPor: string;
}

export default function ListaFallas() {
  const [fallas, setFallas] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function fetchFallas() {
    try {
      setLoading(true);
      setError(null);
      const response = await fetch('/api/tickets/recientes', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error('Error al cargar las fallas');
      }
      const data = await response.json();
      setFallas(data);
    } catch (err: any) {
      console.error('Error al cargar fallas recientes:', err);
      setError(err.message || 'Error al cargar las fallas');
    } finally {
      setLoading(false);
    }
  }

  // Cargar fallas al montar
  useEffect(() => {
    fetchFallas();
  }, []);

  // Escuchar eventos de tiempo real para actualizar
  useRealtimeSync('equipos-updated', (data) => {
    console.log('🔔 Fallas Recientes: Evento recibido, recargando...', data);
    fetchFallas();
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="w-6 h-6 animate-spin text-gray-400" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-center">
        <AlertCircle className="w-5 h-5 text-red-600 mx-auto mb-2" />
        <p className="text-sm text-red-800">{error}</p>
      </div>
    );
  }

  if (fallas.length === 0) {
    return (
      <div className="bg-white p-6 rounded-lg shadow text-center text-gray-500">
        <p>No hay fallas recientes registradas.</p>
      </div>
    );
  }

  return (
    <ul className="divide-y text-sm">
      {fallas.map((f) => (
        <li
          key={f.id}
          className="py-2 px-2 cursor-pointer hover:bg-gray-50 transition"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <p className="font-medium truncate">
                {f.titulo || `${f.tipoFalla} - ${f.tipoEquipo}`}
              </p>
              <p className="text-xs text-gray-500">{f.laboratorio}</p>
              {f.cantidadEquipos > 1 && (
                <p className="text-xs text-gray-400">
                  {f.cantidadEquipos} equipos afectados
                </p>
              )}
            </div>
            <span
              className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${
                f.prioridad === 'CRITICA'
                  ? 'bg-red-100 text-red-800'
                  : f.prioridad === 'ALTA'
                  ? 'bg-orange-100 text-orange-800'
                  : f.prioridad === 'MEDIA'
                  ? 'bg-yellow-100 text-yellow-800'
                  : 'bg-gray-100 text-gray-800'
              }`}
            >
              {f.prioridad}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
