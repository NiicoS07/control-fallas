export default function ListaFallas() {
  const fallas: any[] = [
    { id: 1, issue: "Teclado intermitente", sala: "Lab 501" },
    { id: 2, issue: "Proyector no prende", sala: "Lab 407" },
    { id: 3, issue: "Bloqueo de acceso", sala: "Lab 407" },
  ]; // simula fetch

  if (fallas.length === 0) {
    return (
      <div className="bg-white p-6 rounded-lg shadow text-center text-gray-500">
        <p>No hay fallas recientes registradas.</p>
      </div>
    );
  }

  return (
    <ul className="divide-y text-sm">
      {fallas.map((f) => (
        <li
          key={f.id}
          className="py-2 px-2 cursor-pointer hover:bg-gray-50 transition"
        >
          <p className="font-medium">{f.issue}</p>
          <p className="text-xs text-gray-500">{f.sala}</p>
        </li>
      ))}
    </ul>
  );
}
