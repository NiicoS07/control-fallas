export function inicialesTomadoPor(nombre?: string | null): string {
  const texto = nombre?.trim();
  if (!texto) return "—";
  // Correo no es el nombre visible: usar el identificador legible antes de @.
  const partes = (texto.includes("@") ? texto.split("@")[0].replace(/[._-]+/g, " ") : texto).trim().split(/\s+/).filter(Boolean);
  return partes.slice(0, 2).map((p) => p[0]?.toLocaleUpperCase("es-CL") ?? "").join("") || "—";
}
