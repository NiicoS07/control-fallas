import { partesEnZona } from "@/lib/fechas";
import { saludoPorHora } from "@/lib/inicio/mi-dia";

export default function MiDiaSaludo({ nombre }: { nombre: string }) {
  const ahora = new Date();
  const horaChile = partesEnZona(ahora)?.hora ?? 0;

  return (
    <header>
      <h1 className="text-2xl font-semibold">
        {saludoPorHora(horaChile)}
        {nombre ? `, ${nombre}` : ""}
      </h1>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
        Tu resumen de trabajo
      </p>
    </header>
  );
}
