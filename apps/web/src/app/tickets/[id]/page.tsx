"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  User,
  AlertCircle,
  CheckCircle,
  Clock,
  MapPin,
  Monitor,
  AlertTriangle,
  Loader2
} from "lucide-react";

interface Ticket {
  id: number;
  titulo: string | null;
  descripcion: string | null;
  estado: string;
  laboratorio: string;
  laboratorioId: number | null;
  tipoEquipo: string;
  tipoFalla: string;
  cantidadEquipos: number;
  createdAt: string;
  updatedAt: string;
  reportadoPor: string;
}

export default function DetalleTicketPage() {
  const params = useParams();
  const router = useRouter();
  const ticketId = params.id;

  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchTicket() {
      try {
        setLoading(true);
        setError(null);
        const response = await fetch(`/api/tickets/${ticketId}`);

        if (!response.ok) {
          throw new Error('No se pudo cargar el ticket');
        }

        const data = await response.json();
        setTicket(data);
      } catch (err: any) {
        console.error('Error al cargar ticket:', err);
        setError(err.message || 'Error al cargar el ticket');
      } finally {
        setLoading(false);
      }
    }

    if (ticketId) {
      fetchTicket();
    }
  }, [ticketId]);

  const getEstadoBadge = (estado: string) => {
    switch (estado) {
      case 'PENDIENTE':
        return 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200';
      case 'EN_REVISION':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200';
      case 'REPARADO':
        return 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200';
      case 'CERRADO':
        return 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200';
      case 'CANCELADO':
        return 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-zinc-700 dark:text-gray-200';
    }
  };

  const getEstadoIcon = (estado: string) => {
    switch (estado) {
      case 'PENDIENTE':
        return <Clock className="w-5 h-5 text-gray-600 dark:text-gray-400" />;
      case 'EN_REVISION':
        return <AlertCircle className="w-5 h-5 text-blue-600 dark:text-blue-400" />;
      case 'REPARADO':
        return <CheckCircle className="w-5 h-5 text-green-600 dark:text-green-400" />;
      case 'CERRADO':
        return <CheckCircle className="w-5 h-5 text-green-600 dark:text-green-400" />;
      case 'CANCELADO':
        return <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />;
      default:
        return <AlertTriangle className="w-5 h-5 text-gray-600 dark:text-gray-400" />;
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-red-600 dark:text-red-400" />
      </div>
    );
  }

  if (error || !ticket) {
    return (
      <div className="max-w-4xl mx-auto">
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-900/40 rounded-lg p-6 text-center">
          <AlertCircle className="w-12 h-12 text-red-600 dark:text-red-300 mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-red-800 dark:text-red-200 mb-2">
            Error al cargar el ticket
          </h2>
          <p className="text-red-700 dark:text-red-300 mb-4">
            {error || 'No se encontró el ticket'}
          </p>
          <button
            onClick={() => router.back()}
            className="inline-flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <button
          onClick={() => router.back()}
          className="inline-flex items-center gap-2 text-gray-600 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition mb-4"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver
        </button>

        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
              {ticket.titulo || `Ticket #${ticket.id}`}
            </h1>
            <p className="text-gray-600 dark:text-gray-400">
              {ticket.tipoFalla} - {ticket.tipoEquipo}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {getEstadoIcon(ticket.estado)}
            <span className={`px-3 py-1 rounded-full text-sm font-medium ${getEstadoBadge(ticket.estado)}`}>
              {ticket.estado}
            </span>
          </div>
        </div>
      </div>

      {/* Información principal */}
      <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6 mb-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Detalles del Ticket
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex items-start gap-3">
            <MapPin className="w-5 h-5 text-gray-400 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Laboratorio</p>
              <p className="text-gray-900 dark:text-white">{ticket.laboratorio}</p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Monitor className="w-5 h-5 text-gray-400 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Equipos afectados</p>
              <p className="text-gray-900 dark:text-white">{ticket.cantidadEquipos}</p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <User className="w-5 h-5 text-gray-400 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Reportado por</p>
              <p className="text-gray-900 dark:text-white">{ticket.reportadoPor}</p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Calendar className="w-5 h-5 text-gray-400 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400">Fecha de creación</p>
              <p className="text-gray-900 dark:text-white">
                {new Date(ticket.createdAt).toLocaleString('es-CL', {
                  dateStyle: 'medium',
                  timeStyle: 'short'
                })}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Descripción */}
      {ticket.descripcion && (
        <div className="bg-white dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg shadow-sm p-6">
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Descripción
          </h2>
          <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
            {ticket.descripcion}
          </p>
        </div>
      )}
    </div>
  );
}
