/**
 * Los filtros del tablero (RF041): leerlos de la URL y volver a escribirlos.
 *
 * Están acá y no en el componente porque la parte interesante es pura y hay que
 * poder probarla: **un valor que no existe se descarta al leer**. Si se copia
 * crudo desde la query string, el tablero queda atascado — la API responde 400,
 * el `<select>` muestra "Todo tipo" porque no existe esa opción, y cada cambio
 * de cualquier otro filtro vuelve a escribir el valor roto en la URL. El
 * usuario ve un error sin saber cuál de los cinco filtros lo causa.
 *
 * Descartar al leer corta las cuatro cosas: el control dice la verdad, la
 * consulta sale sin el valor malo, la URL se puede limpiar, y `descartados`
 * deja decir en pantalla qué se ignoró.
 */

import { esPrioridad, esTipoReporte } from '@/components/ui/ClasificacionTicket';

export type FiltrosTablero = {
  tipo: string;
  prioridad: string;
  espacio: string;
  desde: string;
  hasta: string;
  soloMios: boolean;
};

/**
 * El tablero separa Fallas de Solicitudes (y Mantención histórica): siempre hay
 * un tipo elegido, por omisión Fallas. Por eso el tipo no cuenta como "filtro".
 */
export const TIPO_PREDETERMINADO = 'FALLA';

export const FILTROS_VACIOS: FiltrosTablero = {
  tipo: TIPO_PREDETERMINADO,
  prioridad: '',
  espacio: '',
  desde: '',
  hasta: '',
  soloMios: false,
};

/** Nombre de cada filtro tal como se le dice al usuario. */
export const FILTRO_LABEL: Record<keyof FiltrosTablero, string> = {
  tipo: 'tipo',
  prioridad: 'prioridad',
  espacio: 'sala',
  desde: 'fecha desde',
  hasta: 'fecha hasta',
  soloMios: 'solo míos',
};

function normalizarTipo(tipo: string): string {
  return !tipo || tipo === 'MANTENCION' ? TIPO_PREDETERMINADO : tipo;
}

/** `lab:12` o `aula:3`, la misma forma que valida la ruta del tablero. */
export function esEspacio(valor: string): boolean {
  const [clase, id] = valor.split(':');
  return (clase === 'lab' || clase === 'aula') && /^\d+$/.test(id ?? '') && Number(id) > 0;
}

/**
 * Una fecha del filtro: `YYYY-MM-DD` y que exista de verdad. El `31-02` pasa el
 * formato pero no es un día, y `new Date` lo correría al 3 de marzo en vez de
 * fallar, así que se compara el día de vuelta.
 */
export function esFecha(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00`);
  if (Number.isNaN(fecha.getTime())) return false;
  const [anio, mes, dia] = valor.split('-').map(Number);
  return (
    fecha.getFullYear() === anio && fecha.getMonth() + 1 === mes && fecha.getDate() === dia
  );
}

export type FiltrosLeidos = {
  filtros: FiltrosTablero;
  /** Los filtros que venían con un valor imposible y se ignoraron. */
  descartados: Array<keyof FiltrosTablero>;
};

/**
 * Lee los filtros de la query string quedándose solo con lo que existe. Un
 * rango dado vuelta (`desde` después de `hasta`) descarta el `hasta`: la API lo
 * rechazaría con 400 y es el que se eligió último.
 */
export function normalizarFiltros(params: URLSearchParams): FiltrosLeidos {
  const descartados: Array<keyof FiltrosTablero> = [];

  const tomar = (clave: keyof FiltrosTablero, valido: (valor: string) => boolean): string => {
    const crudo = params.get(clave);
    if (crudo === null || crudo === '') return '';
    if (!valido(crudo)) {
      descartados.push(clave);
      return '';
    }
    return crudo;
  };

  const filtros: FiltrosTablero = {
    // Ya no hay una opción «Mantención» en el tablero de reportes (las programadas
    // tienen su vista y las históricas se ven en Fallas): un enlace viejo
    // `?tipo=MANTENCION` cae en Fallas.
    tipo: normalizarTipo(tomar('tipo', esTipoReporte)),
    prioridad: tomar('prioridad', esPrioridad),
    espacio: tomar('espacio', esEspacio),
    desde: tomar('desde', esFecha),
    hasta: tomar('hasta', esFecha),
    // Cualquier cosa que no sea "1" es simplemente no filtrar: no hay forma de
    // escribir mal un booleano, así que esto no se descarta ni se avisa.
    soloMios: params.get('soloMios') === '1',
  };

  // Las solicitudes no tienen prioridad: un filtro de prioridad no aplica.
  if (filtros.tipo === 'SOLICITUD') filtros.prioridad = '';

  if (filtros.desde && filtros.hasta && filtros.desde > filtros.hasta) {
    descartados.push('hasta');
    filtros.hasta = '';
  }

  return { filtros, descartados };
}

/** Lo contrario: los filtros de vuelta a query string, en orden estable. */
export function aConsulta(filtros: FiltrosTablero): string {
  const params = new URLSearchParams();
  params.set('tipo', filtros.tipo || TIPO_PREDETERMINADO);
  if (filtros.prioridad) params.set('prioridad', filtros.prioridad);
  if (filtros.espacio) params.set('espacio', filtros.espacio);
  if (filtros.desde) params.set('desde', filtros.desde);
  if (filtros.hasta) params.set('hasta', filtros.hasta);
  if (filtros.soloMios) params.set('soloMios', '1');
  return params.toString();
}

/** Para contar en pantalla si hay algo filtrado. */
export function hayFiltro(filtros: FiltrosTablero): boolean {
  return (
    !!filtros.prioridad ||
    !!filtros.espacio ||
    !!filtros.desde ||
    !!filtros.hasta ||
    filtros.soloMios
  );
}

/** "el tipo", "la prioridad y la fecha desde": para el aviso de descartados. */
export function listarDescartados(descartados: Array<keyof FiltrosTablero>): string {
  const nombres = descartados.map((clave) => FILTRO_LABEL[clave]);
  if (nombres.length <= 1) return nombres[0] ?? '';
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}
