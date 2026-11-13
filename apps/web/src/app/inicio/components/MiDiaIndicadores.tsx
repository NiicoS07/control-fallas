type Props = {
  paraTomar: number;
  tieneAlta: boolean;
  propios: number;
  mantenciones: number;
  equiposConFalla: number;
  cargando: boolean;
};

export default function MiDiaIndicadores(props: Props) {
  const indicadores = [
    {
      etiqueta: "Para tomar",
      valor: props.paraTomar,
      resaltar: props.tieneAlta,
    },
    { etiqueta: "Mis tickets abiertos", valor: props.propios, resaltar: false },
    {
      etiqueta: "Mantenciones pendientes",
      valor: props.mantenciones,
      resaltar: false,
    },
    {
      etiqueta: "Equipos con falla activa",
      valor: props.equiposConFalla,
      resaltar: false,
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {indicadores.map((indicador) => (
        <div
          key={indicador.etiqueta}
          className="rounded-xl border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <p className="text-xs text-gray-500">{indicador.etiqueta}</p>
          <p
            className={`mt-1 text-2xl font-semibold ${indicador.resaltar ? "text-red-600" : ""}`}
          >
            {props.cargando ? "—" : indicador.valor}
          </p>
        </div>
      ))}
    </div>
  );
}
