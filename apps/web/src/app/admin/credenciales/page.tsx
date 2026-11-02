'use client';
import { newUuid } from "@/lib/uuid";
import { apiFetch } from "@/lib/api/client";
import { formatearFechaOGuion } from "@/lib/fechas";

import { useEffect, useState } from 'react';
import {
  Key,
  Search,
  Filter,
  Power,
  PowerOff,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  CheckCircle,
  ArrowUpDown,
  Plus,
  Edit,
  Monitor,
} from 'lucide-react';
import LoadingSpinner from '@/app/components/LoadingSpinner';

/* ---------- TIPOS ---------- */
interface CredencialDocente {
  id: string;
  username: string;
  activo: boolean;
  descripcion?: string;
  createdAt: string;
  updatedAt: string;
  _count?: {
    equiposAsignados: number;
  };
}

interface EquipoDocente {
  id: string;
  nombre: string;
  tipoEquipo: string;
  laboratorioNombre: string;
  laboratorioId: string;
  credencialDocenteId?: string;
  credencialDocente?: {
    id: string;
    username: string;
  };
}

/* ---------- COMPONENTE PRINCIPAL ---------- */
export default function CredencialesDocentePage() {
  // Estados principales
  const [credenciales, setCredenciales] = useState<CredencialDocente[]>([]);
  const [equipos, setEquipos] = useState<EquipoDocente[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortDesc, setSortDesc] = useState(false);
  const [filterLab, setFilterLab] = useState<string>('ALL');

  // Estados de modales
  const [showNewCredentialModal, setShowNewCredentialModal] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [selectedCredentialId, setSelectedCredentialId] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{
    show: boolean;
    tipo: 'error' | 'success' | 'warning';
    titulo: string;
    texto: string;
  }>({ show: false, tipo: 'success', titulo: '', texto: '' });

  // Estados de formularios
  const [newCredentialData, setNewCredentialData] = useState({
    username: '',
    password: '',
    descripcion: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [assigningId, setAssigningId] = useState<string | null>(null);

  // Obtener laboratorios únicos
  const laboratorios = Array.from(new Set(equipos.map((e) => e.laboratorioId))).map((labId) => {
    const equipo = equipos.find((e) => e.laboratorioId === labId);
    return { id: labId, nombre: equipo?.laboratorioNombre || '' };
  });

  // Cargar datos
  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      const [credsRes, equiposRes] = await Promise.all([
        apiFetch('/api/credenciales-docente', { cache: 'no-store' }),
        apiFetch('/api/equipos?tipo=DOCENTE', { cache: 'no-store' }),
      ]);

      if (credsRes.ok) {
        const creds = await credsRes.json();
        setCredenciales(creds);
      }

      if (equiposRes.ok) {
        const equiposData = await equiposRes.json();
        setEquipos(equiposData);
      }
    } catch (error) {
      console.error('Error cargando datos:', error);
      setMensaje({
        show: true,
        tipo: 'error',
        titulo: 'Error al cargar',
        texto: 'No se pudieron cargar los datos',
      });
    } finally {
      setLoading(false);
    }
  }

  // Generar contraseña
  function generatePassword() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let password = 'Alfa';
    for (let i = 0; i < 3; i++) {
      password += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    password += '_';
    return password;
  }

  // Auto-generar username basado en laboratorio
  function generateUsername(labNombre: string) {
    // Extraer número del laboratorio (ej: "Laboratorio 401" -> "401")
    const match = labNombre.match(/\d+/);
    const labNum = match ? match[0] : '000';
    return `ssu_lab${labNum}`;
  }

  // Crear credencial
  async function handleCreateCredential(e: React.FormEvent) {
    e.preventDefault();

    if (!newCredentialData.username || !newCredentialData.password) {
      setMensaje({
        show: true,
        tipo: 'error',
        titulo: 'Campos requeridos',
        texto: 'Usuario y contraseña son obligatorios',
      });
      return;
    }

    setIsCreating(true);

    try {
      const res = await apiFetch('/api/credenciales-docente', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': newUuid() },
        body: JSON.stringify(newCredentialData),
      });

      const data = await res.json();

      if (res.ok) {
        setMensaje({
          show: true,
          tipo: 'success',
          titulo: 'Credencial creada',
          texto: `Usuario: ${newCredentialData.username}`,
        });
        setShowNewCredentialModal(false);
        setNewCredentialData({ username: '', password: '', descripcion: '' });
        loadData();
      } else {
        setMensaje({
          show: true,
          tipo: 'error',
          titulo: 'Error al crear credencial',
          texto: data.error || 'Ocurrió un error',
        });
      }
    } catch (error) {
      setMensaje({
        show: true,
        tipo: 'error',
        titulo: 'Error inesperado',
        texto: 'Por favor, intenta de nuevo',
      });
    } finally {
      setIsCreating(false);
    }
  }

  // Toggle activo
  async function handleToggleActive(id: string, currentActive: boolean) {
    setTogglingId(id);
    try {
      const res = await apiFetch(`/api/credenciales-docente/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': newUuid() },
        body: JSON.stringify({ activo: !currentActive }),
      });

      if (res.ok) {
        setMensaje({
          show: true,
          tipo: 'success',
          titulo: currentActive ? 'Desactivado' : 'Activado',
          texto: `Credencial ${currentActive ? 'desactivada' : 'activada'} correctamente`,
        });
        loadData();
      } else {
        const data = await res.json();
        setMensaje({
          show: true,
          tipo: 'error',
          titulo: 'Error',
          texto: data.error || 'Ocurrió un error',
        });
      }
    } catch (error) {
      setMensaje({
        show: true,
        tipo: 'error',
        titulo: 'Error inesperado',
        texto: 'Por favor, intenta de nuevo',
      });
    } finally {
      setTogglingId(null);
    }
  }

  // Asignar credencial a equipo
  async function handleAssignCredential(equipoId: string, credencialId: string | null) {
    setAssigningId(equipoId);
    try {
      const res = await apiFetch(`/api/equipos/${equipoId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credencialDocenteId: credencialId }),
      });

      if (res.ok) {
        setMensaje({
          show: true,
          tipo: 'success',
          titulo: credencialId ? 'Credencial asignada' : 'Credencial removida',
          texto: `La credencial se ${credencialId ? 'asignó' : 'removió'} correctamente`,
        });
        loadData();
      } else {
        const data = await res.json();
        setMensaje({
          show: true,
          tipo: 'error',
          titulo: 'Error',
          texto: data.error || 'Ocurrió un error',
        });
      }
    } catch (error) {
      setMensaje({
        show: true,
        tipo: 'error',
        titulo: 'Error inesperado',
        texto: 'Por favor, intenta de nuevo',
      });
    } finally {
      setAssigningId(null);
    }
  }

  // Filtrar datos
  const filteredCredenciales = credenciales.filter((c) => {
    const matchesSearch =
      searchTerm === '' ||
      c.username.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (c.descripcion && c.descripcion.toLowerCase().includes(searchTerm.toLowerCase()));
    return matchesSearch;
  });

  const filteredEquipos = equipos.filter((e) => {
    const matchesLab = filterLab === 'ALL' || e.laboratorioId === filterLab;
    const matchesSearch =
      searchTerm === '' ||
      e.nombre.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesLab && matchesSearch;
  });

  const sortedCredenciales = [...filteredCredenciales].sort((a, b) =>
    sortDesc
      ? new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      : new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  const sortedEquipos = [...filteredEquipos].sort((a, b) => a.nombre.localeCompare(b.nombre));

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold text-gray-800">
          Credenciales Docente
        </h1>
        <p className="text-gray-600 mt-1">
          Gestiona las credenciales para equipos de laboratorios docentes
        </p>
      </div>

      {/* Botón de acción */}
      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <button
          onClick={() => {
            const pwd = generatePassword();
            setNewCredentialData({ ...newCredentialData, password: pwd });
            setShowNewCredentialModal(true);
          }}
          className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2.5 rounded-lg font-medium transition-colors"
        >
          <Plus className="w-5 h-5" />
          Nueva Credencial
        </button>
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-lg shadow p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Búsqueda */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              placeholder="Buscar credencial o equipo..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
            />
          </div>

          {/* Filtro de laboratorio */}
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <select
              value={filterLab}
              onChange={(e) => setFilterLab(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
            >
              <option value="ALL">Todos los laboratorios</option>
              {laboratorios.map((lab) => (
                <option key={lab.id} value={lab.id}>
                  {lab.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Sección: Credenciales */}
      <div className="mb-8">
        <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center gap-2">
          <Key className="w-6 h-6 text-green-600" />
          Credenciales Disponibles ({sortedCredenciales.length})
        </h2>

        {/* Vista móvil - Cards */}
        <div className="block md:hidden space-y-4">
          {sortedCredenciales.map((credencial) => (
            <div
              key={credencial.id}
              className="bg-white rounded-lg shadow p-4 border border-gray-200"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900">{credencial.username}</p>
                    <p className="text-sm text-gray-600">
                      {credencial.descripcion || 'Sin descripción'}
                    </p>
                  </div>
                  <Key className="w-5 h-5 text-green-600" />
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-1 rounded-full text-xs font-medium ${
                      credencial.activo
                        ? 'bg-green-100 text-green-700'
                        : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {credencial.activo ? 'Activo' : 'Inactivo'}
                  </span>
                  {credencial._count && (
                    <span className="px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                      {credencial._count.equiposAsignados} equipo(s)
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t">
                  <button
                    onClick={() => handleToggleActive(credencial.id, credencial.activo)}
                    disabled={togglingId === credencial.id}
                    className={`flex items-center gap-1 text-sm ${
                      togglingId === credencial.id
                        ? 'text-gray-400 cursor-not-allowed'
                        : credencial.activo
                        ? 'text-orange-600 hover:text-orange-700'
                        : 'text-green-600 hover:text-green-700'
                    }`}
                    title={credencial.activo ? 'Desactivar' : 'Activar'}
                  >
                    {togglingId === credencial.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : credencial.activo ? (
                      <PowerOff className="w-4 h-4" />
                    ) : (
                      <Power className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Vista desktop - Tabla */}
        <div className="hidden md:block">
          <div className="overflow-x-auto rounded-t-xl bg-green-600">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-white">
                  <th className="px-4 py-3 text-left font-semibold">Usuario</th>
                  <th className="px-4 py-3 text-left font-semibold">Descripción</th>
                  <th className="px-4 py-3 text-left font-semibold">Estado</th>
                  <th className="px-4 py-3 text-center font-semibold">Equipos Asignados</th>
                  <th className="px-4 py-3 text-center font-semibold">
                    <button
                      onClick={() => setSortDesc(!sortDesc)}
                      className="flex items-center justify-center gap-1 mx-auto hover:bg-green-700 px-2 py-1 rounded"
                    >
                      Fecha
                      <ArrowUpDown className="w-4 h-4" />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-center font-semibold">Acciones</th>
                </tr>
              </thead>
            </table>
          </div>

          <div className="overflow-x-auto bg-white rounded-b-xl shadow">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-gray-200">
                {sortedCredenciales.length === 0 ? (
                  <tr>
                    <td className="px-4 py-6 text-center text-gray-500" colSpan={6}>
                      No hay credenciales registradas.
                    </td>
                  </tr>
                ) : (
                  sortedCredenciales.map((credencial) => (
                    <tr key={credencial.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <Key className="w-5 h-5 text-green-600 flex-shrink-0" />
                          <p className="font-medium text-gray-900">{credencial.username}</p>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {credencial.descripcion || 'Sin descripción'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-1 rounded-full text-xs font-medium ${
                            credencial.activo
                              ? 'bg-green-100 text-green-700'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {credencial.activo ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                          {credencial._count?.equiposAsignados || 0}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center text-gray-600">
                        {formatearFechaOGuion(credencial.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            onClick={() => handleToggleActive(credencial.id, credencial.activo)}
                            className={`p-1.5 rounded transition-colors ${
                              credencial.activo
                                ? 'text-orange-600 hover:bg-orange-50'
                                : 'text-green-600 hover:bg-green-50'
                            }`}
                            title={credencial.activo ? 'Desactivar' : 'Activar'}
                          >
                            {credencial.activo ? (
                              <PowerOff className="w-4 h-4" />
                            ) : (
                              <Power className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Sección: Equipos DOCENTE */}
      <div>
        <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center gap-2">
          <Monitor className="w-6 h-6 text-blue-600" />
          Equipos DOCENTE ({sortedEquipos.length})
        </h2>

        {/* Vista móvil - Cards */}
        <div className="block md:hidden space-y-4">
          {sortedEquipos.map((equipo) => (
            <div
              key={equipo.id}
              className="bg-white rounded-lg shadow p-4 border border-gray-200"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <p className="font-semibold text-gray-900">{equipo.nombre}</p>
                    <p className="text-sm text-gray-600">{equipo.laboratorioNombre}</p>
                  </div>
                  <Monitor className="w-5 h-5 text-blue-600" />
                </div>

                <div className="flex items-center gap-2">
                  {equipo.credencialDocente ? (
                    <span className="px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">
                      {equipo.credencialDocente.username}
                    </span>
                  ) : (
                    <span className="px-2 py-1 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700">
                      Sin credencial
                    </span>
                  )}
                </div>

                <div className="pt-2 border-t">
                  <select
                    value={equipo.credencialDocenteId || ''}
                    onChange={(e) =>
                      handleAssignCredential(equipo.id, e.target.value || null)
                    }
                    disabled={assigningId === equipo.id}
                    className={`w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 ${
                      assigningId === equipo.id ? 'opacity-50 cursor-not-allowed' : ''
                    }`}
                  >
                    <option value="">Sin asignar</option>
                    {credenciales
                      .filter((c) => c.activo)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.username}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Vista desktop - Tabla */}
        <div className="hidden md:block">
          <div className="overflow-x-auto rounded-t-xl bg-blue-600">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-white">
                  <th className="px-4 py-3 text-left font-semibold">Equipo</th>
                  <th className="px-4 py-3 text-left font-semibold">Laboratorio</th>
                  <th className="px-4 py-3 text-left font-semibold">Credencial Asignada</th>
                  <th className="px-4 py-3 text-center font-semibold">Asignar</th>
                </tr>
              </thead>
            </table>
          </div>

          <div className="overflow-x-auto bg-white rounded-b-xl shadow">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-gray-200">
                {sortedEquipos.map((equipo) => (
                  <tr key={equipo.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Monitor className="w-5 h-5 text-blue-600 flex-shrink-0" />
                        <p className="font-medium text-gray-900">{equipo.nombre}</p>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{equipo.laboratorioNombre}</td>
                    <td className="px-4 py-3">
                      {equipo.credencialDocente ? (
                        <span className="px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">
                          {equipo.credencialDocente.username}
                        </span>
                      ) : (
                        <span className="px-2 py-1 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700">
                          Sin credencial
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={equipo.credencialDocenteId || ''}
                        onChange={(e) =>
                          handleAssignCredential(equipo.id, e.target.value || null)
                        }
                        className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500"
                      >
                        <option value="">Sin asignar</option>
                        {credenciales
                          .filter((c) => c.activo)
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.username}
                            </option>
                          ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal: Nueva Credencial */}
      {showNewCredentialModal && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
          onClick={() => setShowNewCredentialModal(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-green-600 to-green-700 p-6 text-white">
              <h2 className="text-2xl font-bold">Nueva Credencial Docente</h2>
              <p className="text-green-100 mt-1">Para equipos de laboratorios</p>
            </div>

            <form onSubmit={handleCreateCredential} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Usuario <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  value={newCredentialData.username}
                  onChange={(e) =>
                    setNewCredentialData({ ...newCredentialData, username: e.target.value })
                  }
                  placeholder="ej: ssu_lab401"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 placeholder-gray-400"
                  required
                />
                <p className="mt-1 text-xs text-gray-500">
                  Formato sugerido: ssu_labXXX (donde XXX es el número de laboratorio)
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Contraseña <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={newCredentialData.password}
                    onChange={(e) =>
                      setNewCredentialData({ ...newCredentialData, password: e.target.value })
                    }
                    placeholder="••••••••"
                    className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 placeholder-gray-400"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const pwd = generatePassword();
                    setNewCredentialData({ ...newCredentialData, password: pwd });
                  }}
                  className="mt-2 text-sm text-green-600 hover:text-green-700"
                >
                  Generar contraseña aleatoria
                </button>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Descripción
                </label>
                <input
                  type="text"
                  value={newCredentialData.descripcion}
                  onChange={(e) =>
                    setNewCredentialData({ ...newCredentialData, descripcion: e.target.value })
                  }
                  placeholder="ej: Laboratorio 401"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 placeholder-gray-400"
                />
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowNewCredentialModal(false)}
                  className="btn-secondary flex-1 px-4 py-2 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="flex-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isCreating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Creando...
                    </>
                  ) : (
                    'Crear Credencial'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Mensajes */}
      {mensaje.show && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
          onClick={() => setMensaje({ ...mensaje, show: false })}
        >
          <div
            className="bg-white rounded-xl shadow-2xl max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`p-6 text-white ${
                mensaje.tipo === 'success'
                  ? 'bg-gradient-to-r from-green-600 to-green-700'
                  : mensaje.tipo === 'warning'
                  ? 'bg-gradient-to-r from-yellow-600 to-yellow-700'
                  : 'bg-gradient-to-r from-red-600 to-red-700'
              }`}
            >
              <div className="flex items-center gap-3">
                {mensaje.tipo === 'success' ? (
                  <CheckCircle className="w-8 h-8" />
                ) : (
                  <AlertCircle className="w-8 h-8" />
                )}
                <h2 className="text-2xl font-bold">{mensaje.titulo}</h2>
              </div>
            </div>

            <div className="p-6">
              <p className="text-gray-700 mb-6">{mensaje.texto}</p>

              <button
                onClick={() => setMensaje({ ...mensaje, show: false })}
                className="w-full px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors"
              >
                Aceptar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
