export default function ListaFallas() {
  const fallas: any[] = []; // simula fetch

  if (fallas.length === 0) {
    return (
      <div className="bg-white p-6 rounded-lg shadow text-center text-gray-500">
        <p>No hay fallas recientes registradas.</p>
      </div>
    );
  }

  return (
    <ul className="divide-y bg-white rounded-lg shadow">
      {fallas.map(f => (
        <li key={f.id} className="p-4 hover:bg-gray-50">
          <p className="font-semibold">{f.issue}</p>
          <p className="text-sm text-gray-500">{f.sala}</p>
        </li>
      ))}
    </ul>
  );
}
