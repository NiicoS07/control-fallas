/**
 * Hoja de XLSX cuando el tenant tiene plantilla (RF045): además de las
 * columnas filtradas y en su orden (ya aplicadas antes de llegar acá, igual
 * que en el CSV), se agrega una fila de título y, si está configurada, una de
 * encabezado, arriba de la tabla. El CSV se queda sin esto a propósito —
 * tiene que seguir siendo un CSV limpio, solo columnas — y el camino sin
 * plantilla tampoco se toca.
 *
 * La tabla sigue siendo filtrable: el autofiltro (`!autofilter`) apunta solo
 * a la fila de encabezados de columna y los datos, nunca a las filas de
 * título/encabezado de arriba.
 */

import * as XLSX from 'xlsx';
import {
  anchosXlsx,
  encabezados as encabezadosDeColumnas,
  filasParaXlsx,
  type ExportColumn,
} from '@/lib/export/columns';

export type EncabezadoHojaPlantilla = {
  titulo: string;
  encabezadoTexto: string | null;
};

export function hojaXlsxConPlantilla<T>(
  columnas: readonly ExportColumn<T>[],
  filas: readonly T[],
  plantilla: EncabezadoHojaPlantilla,
): XLSX.WorkSheet {
  const filasEncabezado: string[][] = [[plantilla.titulo]];
  if (plantilla.encabezadoTexto) filasEncabezado.push([plantilla.encabezadoTexto]);
  filasEncabezado.push([]); // fila en blanco, separa el título de la tabla

  const ws = XLSX.utils.aoa_to_sheet(filasEncabezado);
  const filaTabla = filasEncabezado.length; // fila (0-indexada) donde arranca el encabezado de columnas
  XLSX.utils.sheet_add_json(ws, filasParaXlsx(columnas, filas), {
    header: encabezadosDeColumnas(columnas),
    origin: filaTabla,
  });
  ws['!cols'] = anchosXlsx(columnas);

  const ultimaColumna = XLSX.utils.encode_col(Math.max(columnas.length - 1, 0));
  const filaEncabezadoExcel = filaTabla + 1; // 1-indexado
  const ultimaFilaExcel = filaEncabezadoExcel + filas.length;
  ws['!autofilter'] = { ref: `A${filaEncabezadoExcel}:${ultimaColumna}${ultimaFilaExcel}` };

  return ws;
}
