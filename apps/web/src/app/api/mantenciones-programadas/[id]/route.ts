import { NextRequest } from "next/server";
import { comandoProgramada } from "@/lib/api/mantencion-programada";
export function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  return comandoProgramada(req, params.id, "editar");
}
