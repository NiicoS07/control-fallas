/**
 * Tipos compartidos para el sistema de tiempo real
 * Adaptado al esquema actual del proyecto
 */

// Estados de equipos (ya existentes en el proyecto)
export type EstadoEquipo = "ACTIVO" | "INACTIVO" | "FALLA_REPORTADA" | "EN_REPARACION" | "DADO_BAJA";

// Estado agregado para laboratorios (simplificado)
export type EstadoAgregado = "ACTIVO" | "INACTIVO" | "FALLA_REPORTADA" | "EN_REPARACION" | "DADO_BAJA";

export interface Equipo {
  id: number;
  laboratorioId?: number | null;
  aulaId?: number | null;
  estado: EstadoEquipo;
  tipo?: { nombre: string } | string;
  marca?: { nombre: string } | null;
  modelo?: { nombre: string } | null;
  rol?: string | null;
  codigoQR?: string;
}

export interface LabSummary {
  labId: number;
  counts: {
    ACTIVO: number;
    INACTIVO: number;
    FALLA_REPORTADA: number;
    EN_REPARACION: number;
    DADO_BAJA: number;
  };
  status: EstadoAgregado; // El peor estado encontrado
  updatedAt: number;
}

// Cliente de tiempo real genérico
export interface RealtimeClient {
  subscribe(channel: string, callback: (data: any) => void): () => void;
  publish(channel: string, data: any): void;
  disconnect(): void;
}

// Provider específico de Firebase con métodos extendidos
export interface FirebaseProvider extends RealtimeClient {
  onEquiposByLab(labId: number, callback: (equipos: Equipo[]) => void): () => void;
  onLabSummary(labId: number, callback: (summary: LabSummary | null) => void): () => void;
}
