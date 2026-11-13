// Validacion y armado del body de una SOLICITUD, separados de SolicitudModal.tsx
// para poder probarlos sin React (mismo patron que ticketCreateErrors.ts).
// La API exige titulo + descripcion, y al menos un alcance: el espacio
// completo de la credencial, equipos concretos, o ambos a la vez.

export interface SolicitudFormState {
  titulo: string;
  descripcionGeneral: string;
  alcanceEspacioCompleto: boolean;
  equiposSeleccionados: number[];
}

export function solicitudFormEsValido(state: SolicitudFormState): boolean {
  if (!state.titulo.trim() || !state.descripcionGeneral.trim()) return false;
  return state.alcanceEspacioCompleto || state.equiposSeleccionados.length > 0;
}

/** Selecting every available equipo is equivalent to applying the request to the whole lab. */
export function seleccionCubreLaboratorio(seleccion: number[], idsDisponibles: number[]): boolean {
  return idsDisponibles.length > 0 && idsDisponibles.every((id) => seleccion.includes(id));
}

export interface SolicitudBody {
  tipo: 'SOLICITUD';
  titulo: string;
  descripcionGeneral: string;
  alcanceEspacioCompleto?: boolean;
  equipos?: Array<{ equipoId: number }>;
}

export function construirBodySolicitud(state: SolicitudFormState): SolicitudBody {
  const body: SolicitudBody = {
    tipo: 'SOLICITUD',
    titulo: state.titulo.trim(),
    descripcionGeneral: state.descripcionGeneral.trim(),
  };
  // alcanceEspacioCompleto/equipos solo se mandan cuando aplican: la API ya
  // trata su ausencia como "no corresponde", sin que haga falta mandar
  // false/[] explicitos.
  if (state.alcanceEspacioCompleto) body.alcanceEspacioCompleto = true;
  if (state.equiposSeleccionados.length > 0) {
    body.equipos = state.equiposSeleccionados.map((equipoId) => ({ equipoId }));
  }
  return body;
}
