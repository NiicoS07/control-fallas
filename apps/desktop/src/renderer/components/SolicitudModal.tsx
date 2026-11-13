import React, { useMemo, useState } from 'react';
import { X, AlertCircle, Send, ClipboardList } from 'lucide-react';
import { invoke } from '../lib/ipc';
import MiniPlano from './MiniPlano';
import { idsEquiposSeleccionablesMiniPlano } from '../lib/miniplano';
import { describirErrorCrearSolicitud, type ErrorCrearSolicitud } from '../lib/solicitudErrors';
import { seleccionCubreLaboratorio, solicitudFormEsValido, construirBodySolicitud, type SolicitudFormState } from '../lib/solicitudForm';

interface Laboratorio {
  id: number;
  nombre: string;
  layoutJson?: unknown;
  equipos?: Array<{ id: number; codigoQR?: string | null; nombre?: string | null }>;
}

interface SolicitudModalProps {
  laboratorio: Laboratorio | null;
  onClose: () => void;
  onSuccess: () => void;
}

function SolicitudModal({ laboratorio, onClose, onSuccess }: SolicitudModalProps) {
  const [titulo, setTitulo] = useState('');
  const [descripcionGeneral, setDescripcionGeneral] = useState('');
  const [alcanceEspacioCompleto, setAlcanceEspacioCompleto] = useState(false);
  const [equiposSeleccionados, setEquiposSeleccionados] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ErrorCrearSolicitud | null>(null);
  const equiposDisponibles = useMemo(
    () => idsEquiposSeleccionablesMiniPlano(laboratorio?.layoutJson),
    [laboratorio?.layoutJson],
  );
  const equiposContabilizados = alcanceEspacioCompleto
    ? laboratorio?.equipos?.length ?? equiposDisponibles.length
    : equiposSeleccionados.length;

  const formState: SolicitudFormState = { titulo, descripcionGeneral, alcanceEspacioCompleto, equiposSeleccionados };
  const esValido = solicitudFormEsValido(formState);

  // A diferencia de reportar una falla, una solicitud no excluye equipos por
  // su estadoTecnico: la API decidio que pedir una instalacion no ocupa el
  // equipo (ver ticket "solicitud-modelo-api", decision 3), asi que un equipo
  // con falla o en reparacion se puede elegir igual. Solo se excluye uno dado
  // de baja, que ya no es un destino valido para nada.
  function actualizarEquiposSeleccionados(ids: number[]) {
    setEquiposSeleccionados(ids);
    setAlcanceEspacioCompleto(seleccionCubreLaboratorio(ids, equiposDisponibles));
  }

  function limpiarEquiposSeleccionados() {
    setEquiposSeleccionados([]);
    setAlcanceEspacioCompleto(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!esValido) return;

    setSubmitting(true);
    try {
      await invoke('ticket.create', { body: construirBodySolicitud(formState) });
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error al enviar la solicitud:', err);
      setError(describirErrorCrearSolicitud({ code: err?.code, apiMessage: err?.apiMessage }));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />

      <div className="relative z-10 bg-white rounded-xl shadow-2xl w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-4 sm:p-6 border-b border-gray-200">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 bg-blue-100 rounded-lg">
              <ClipboardList className="w-6 h-6 text-blue-600" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-gray-900">Solicitar instalación o cambio</h2>
              <p className="text-xs sm:text-sm text-gray-600">{laboratorio?.nombre || 'Tu laboratorio'}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg transition-colors" aria-label="Cerrar">
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Título <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ej: Instalar AlmaLinux en el laboratorio"
              required
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              ¿Qué se pide? <span className="text-red-600">*</span>
            </label>
            <textarea
              value={descripcionGeneral}
              onChange={(e) => setDescripcionGeneral(e.target.value)}
              placeholder="Programa, versión y motivo del pedido..."
              rows={3}
              required
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm resize-none"
            />
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 sm:p-4 space-y-3">
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={alcanceEspacioCompleto}
                onChange={(e) => setAlcanceEspacioCompleto(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm text-gray-700">
                <span className="font-semibold">Aplicar a todo el laboratorio</span>
                <span className="block text-xs text-gray-500">
                  Incluye todos los equipos del espacio, además de los que elijas abajo.
                </span>
              </span>
            </label>

            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-medium text-gray-700">Equipos concretos (opcional)</p>
                <div className="flex items-center gap-2">
                  <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-semibold">
                    {equiposContabilizados} equipo{equiposContabilizados !== 1 ? 's' : ''} seleccionado{equiposContabilizados !== 1 ? 's' : ''}
                  </span>
                  {(equiposSeleccionados.length > 0 || alcanceEspacioCompleto) && (
                    <button type="button" onClick={limpiarEquiposSeleccionados} disabled={submitting} className="text-xs font-semibold text-blue-700 hover:text-blue-900 disabled:opacity-50">
                      Limpiar
                    </button>
                  )}
                </div>
              </div>
              {laboratorio?.layoutJson ? (
                <div className="rounded-xl border border-gray-200 bg-white p-2 sm:p-3">
                  <MiniPlano
                    laboratorio={{
                      id: laboratorio.id,
                      nombre: laboratorio.nombre,
                      layoutJson: laboratorio.layoutJson,
                      equipos: laboratorio.equipos || [],
                    }}
                    modo="varios"
                    tamano="medio"
                    seleccion={equiposSeleccionados}
                    onSeleccionar={actualizarEquiposSeleccionados}
                    bloqueado={alcanceEspacioCompleto || submitting}
                    incluirTodos={alcanceEspacioCompleto}
                    mostrarEstadoTecnico
                  />
                </div>
              ) : (
                <p className="text-xs text-gray-500">No hay mapa configurado para este laboratorio.</p>
              )}
              <p className="mt-1.5 text-xs text-gray-500">
                Puedes elegir un equipo aunque ya tenga una falla o esté en reparación: pedir una instalación no ocupa el equipo.
              </p>
            </div>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
              <p className="text-sm text-red-700">{error.mensaje}</p>
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 px-4 py-2.5 border border-gray-300 rounded-lg text-gray-700 font-medium hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm sm:text-base"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || !esValido}
              className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 text-sm sm:text-base"
            >
              {submitting ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white" />
                  Enviando...
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  Enviar solicitud
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default SolicitudModal;
