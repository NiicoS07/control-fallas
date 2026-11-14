import { esTicketAbierto } from "../tickets/estados";

export type TicketMiDia = {
  id: number;
  titulo: string | null;
  estado: string;
  tipo: string;
  prioridad: string | null;
  ubicacion: string;
  fechaReporte: string;
  asignadoA?: string | null;
  asignadoANombre?: string | null;
};

export type MantencionMiDia = {
  id: number;
  titulo: string;
  estado: string;
  periodo: string | null;
  laboratorio: string;
  progreso: { total: number; resueltos: number };
  asignados: { usuarioId: string }[];
  columna: string;
};

export function saludoPorHora(hora: number): string {
  if (hora < 12) return "Buenos días";
  if (hora < 20) return "Buenas tardes";
  return "Buenas noches";
}

export function ticketsParaTomar<
  T extends { prioridad: string | null; fechaReporte: string },
>(tickets: T[]): T[] {
  const orden: Record<string, number> = { ALTA: 0, MEDIA: 1 };
  return tickets
    .filter(
      (ticket) => ticket.prioridad === "ALTA" || ticket.prioridad === "MEDIA",
    )
    .sort(
      (a, b) =>
        orden[a.prioridad ?? ""] - orden[b.prioridad ?? ""] ||
        new Date(a.fechaReporte).getTime() - new Date(b.fechaReporte).getTime(),
    );
}

export function mantencionesPendientes<
  T extends { columna: string; asignados: { usuarioId: string }[] },
>(items: T[], usuarioId: string): T[] {
  return items.filter(
    (item) =>
      item.columna === "SIN_TOMAR" ||
      (item.columna === "EN_CURSO" &&
        item.asignados.some((asignado) => asignado.usuarioId === usuarioId)),
  );
}

export function leerPreferenciaMiDia(valor: string | null): "mi-dia" | "mapa" {
  return valor === "mapa" ? "mapa" : "mi-dia";
}

export function preferenciaMiDia(usuarioId: string): "mi-dia" | "mapa" {
  try {
    return leerPreferenciaMiDia(
      localStorage.getItem(`inicio:vista:${usuarioId}`),
    );
  } catch {
    return "mi-dia";
  }
}

export function contarIndicadores(
  tickets: {
    asignadoA?: string | null;
    prioridad: string | null;
    estado: string;
  }[],
  usuarioId: string,
) {
  const activos = tickets.filter(
    (ticket) => esTicketAbierto(ticket.estado),
  );
  return {
    paraTomar: activos.filter(
      (ticket) =>
        !ticket.asignadoA &&
        ["PENDIENTE", "EN_REVISION"].includes(ticket.estado) &&
        (ticket.prioridad === "ALTA" || ticket.prioridad === "MEDIA"),
    ).length,
    propios: activos.filter((ticket) => ticket.asignadoA === usuarioId).length,
  };
}

export type ResultadoTomar = { ok: true } | { ok: false; mensaje: string };

export async function ejecutarTomarTicket(
  ticketId: number,
  asignar: (
    id: number,
  ) => Promise<{ ok: boolean; status: number; mensaje?: string }>,
  refrescar: () => Promise<TicketMiDia[]>,
): Promise<ResultadoTomar> {
  const respuesta = await asignar(ticketId);
  if (respuesta.ok) {
    await refrescar();
    return { ok: true };
  }
  if (respuesta.status === 409) {
    const tickets = await refrescar();
    const quien = tickets.find(
      (ticket) => ticket.id === ticketId,
    )?.asignadoANombre;
    return {
      ok: false,
      mensaje: quien
        ? `Ya lo tomó ${quien}. La lista fue actualizada.`
        : "Ya lo tomó otra persona. La lista fue actualizada.",
    };
  }
  return {
    ok: false,
    mensaje: "No se pudo tomar el ticket. Intenta nuevamente.",
  };
}
