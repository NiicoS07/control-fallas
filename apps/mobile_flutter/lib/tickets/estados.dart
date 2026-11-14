/// Reparado/Completado conserva el ticket abierto hasta su cierre explícito.
const estadosTicketTerminales = {'CERRADO', 'CANCELADO'};

bool esTicketCerrado(String estado) =>
    estadosTicketTerminales.contains(estado.trim().toUpperCase());

bool esTicketAbierto(String estado) => !esTicketCerrado(estado);
