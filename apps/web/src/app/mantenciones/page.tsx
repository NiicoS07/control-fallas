import { redirect } from "next/navigation";

export default function MantencionesPage() {
  redirect("/estadisticas?vista=mantenciones");
}
