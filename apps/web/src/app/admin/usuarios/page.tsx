'use client';
import { apiFetch } from "@/lib/api/client";
import { formatearFechaOGuion } from "@/lib/fechas";

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import {
  UserPlus,
  Key,
  Shield,
  Wrench,
  Search,
  Filter,
  Trash2,
  Power,
  PowerOff,
  MailCheck,
  Eye,
  EyeOff,
  Check,
  X,
  Loader2,
  AlertCircle,
  CheckCircle,
  ArrowUpDown,
} from 'lucide-react';
import { RutInput } from '@/components/ui/RutInput';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { validateRut, validatePhone } from '@control-fallas/shared';
import LoadingSpinner from '@/app/components/LoadingSpinner';

/* ---------- TIPOS ---------- */
interface Usuario {
  id: string;
  email: string;
  nombre: string;
  apellido?: string;
  rut?: string;
  telefono?: string;
  rol: 'ADMIN' | 'SOPORTE_TECNICO';
  activo: boolean;
  emailVerificado: boolean;
  createdAt: string;
}

interface CredencialDocente {
  id: string;
  username: string;
  activo: boolean;
  descripcion?: string;
  createdAt: string;
}

type FilterRole = 'ALL' | 'ADMIN' | 'SOPORTE_TECNICO';

/* ---------- COMPONENTE PRINCIPAL ---------- */
export default function UsuariosPage() {
  const { data: session } = useSession();

  // Estados principales
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [credenciales, setCredenciales] = useState<CredencialDocente[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterRole, setFilterRole] = useState<FilterRole>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortDesc, setSortDesc] = useState(false);

  // Estados de modales
  const [showNewUserModal, setShowNewUserModal] = useState(false);
  const [showNewCredentialModal, setShowNewCredentialModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<Usuario | null>(null);
  const [mensaje, setMensaje] = useState<{
    show: boolean;
    tipo: 'error' | 'success' | 'warning';
    titulo: string;
    texto: string;
  }>({ show: false, tipo: 'success', titulo: '', texto: '' });

  // Estados de formularios
  const [newUserData, setNewUserData] = useState({
    email: '',
    nombre: '',
    apellido: '',
    rut: '',
    telefono: '',
    rol: 'SOPORTE_TECNICO' as 'ADMIN' | 'SOPORTE_TECNICO',
  });
  const [newCredentialData, setNewCredentialData] = useState({
    username: '',
    password: '',
    descripcion: '',
  });
  const [generatedPassword, setGeneratedPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Estados de validación
  const [rutValid, setRutValid] = useState<boolean>(false);
  const [phoneValid, setPhoneValid] = useState<boolean>(false);

  // Estados de loading
  const [isCreating, setIsCreating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [loadingUserId, setLoadingUserId] = useState<string | null>(null);
  const [loadingAction, setLoadingAction] = useState<'toggle' | 'resend' | null>(null);

  // Cargar datos
  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      const [usersRes, credsRes] = await Promise.all([
        apiFetch('/api/usuarios', { cache: 'no-store' }),
        apiFetch('/api/credenciales-docente', { cache: 'no-store' }),
      ]);

      if (usersRes.ok) {
        const users = await usersRes.json();
        setUsuarios(users);
      }

      if (credsRes.ok) {
        const creds = await credsRes.json();
        setCredenciales(creds);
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

  // Crear usuario
  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();

    if (!newUserData.email || !newUserData.nombre) {
      setMensaje({
        show: true,
        tipo: 'error',
        titulo: 'Campos requeridos',
        texto: 'Email y nombre son obligatorios',
      });
      return;
    }

    if (!newUserData.rut || !newUserData.telefono) {
      setMensaje({
        show: true,
        tipo: 'error',
        titulo: 'Campos requeridos',
        texto: 'RUT y teléfono son obligatorios',
      });
      return;
    }

    if (!rutValid) {
      setMensaje({
        show: true,
        tipo: 'error',
        titulo: 'RUT inválido',
        texto: 'El RUT ingresado no es válido',
      });
      return;
    }

    if (!phoneValid) {
      setMensaje({
        show: true,
        tipo: 'error',
        titulo: 'Teléfono inválido',
        texto: 'El teléfono ingresado no es válido',
      });
      return;
    }

    setIsCreating(true);

    try {
      const res = await apiFetch('/api/usuarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify(newUserData),
      });

      const data = await res.json();

      if (res.ok) {
        setMensaje({
          show: true,
          tipo: 'success',
          titulo: 'Usuario creado',
          texto: 'Se ha enviado un email de activación',
        });
        setShowNewUserModal(false);
        setNewUserData({
          email: '',
          nombre: '',
          apellido: '',
          rut: '',
          telefono: '',
          rol: 'SOPORTE_TECNICO',
        });
        loadData();
      } else {
        setMensaje({
          show: true,
          tipo: 'error',
          titulo: 'Error al crear usuario',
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
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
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
        setGeneratedPassword('');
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
  async function handleToggleActive(id: string, currentActive: boolean, isCredencial: boolean = false) {
    if (!isCredencial && session?.user && (session.user as any).id === id) {
      setMensaje({
        show: true,
        tipo: 'warning',
        titulo: 'Acción no permitida',
        texto: 'No puedes desactivar tu propia cuenta',
      });
      return;
    }

    setLoadingUserId(id);
    setLoadingAction('toggle');

    const endpoint = isCredencial ? `/api/credenciales-docente/${id}` : `/api/usuarios/${id}`;

    try {
      const res = await apiFetch(endpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ activo: !currentActive }),
      });

      if (res.ok) {
        setMensaje({
          show: true,
          tipo: 'success',
          titulo: currentActive ? 'Desactivado' : 'Activado',
          texto: `${isCredencial ? 'Credencial' : 'Usuario'} ${
            currentActive ? 'desactivado' : 'activado'
          } correctamente`,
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
      setLoadingUserId(null);
      setLoadingAction(null);
    }
  }

  // Eliminar usuario
  async function handleDeleteUser() {
    if (!selectedUserId) return;

    if (session?.user && (session.user as any).id === selectedUserId) {
      setMensaje({
        show: true,
        tipo: 'warning',
        titulo: 'Acción no permitida',
        texto: 'No puedes eliminar tu propia cuenta',
      });
      setShowDeleteModal(false);
      return;
    }

    setIsDeleting(true);

    try {
      const res = await apiFetch(`/api/usuarios/${selectedUserId}`, {
        method: 'DELETE',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      });

      if (res.ok) {
        setMensaje({
          show: true,
          tipo: 'success',
          titulo: 'Usuario eliminado',
          texto: 'El usuario ha sido eliminado correctamente',
        });
        setShowDeleteModal(false);
        setSelectedUserId(null);
        loadData();
      } else {
        const data = await res.json();
        setMensaje({
          show: true,
          tipo: 'error',
          titulo: 'Error al eliminar',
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
      setIsDeleting(false);
    }
  }

  // Reenviar email
  async function handleResendEmail(id: string, email: string) {
    setLoadingUserId(id);
    setLoadingAction('resend');

    try {
      const res = await apiFetch('/api/usuarios/resend-activation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ userId: id }),
      });

      if (res.ok) {
        setMensaje({
          show: true,
          tipo: 'success',
          titulo: 'Email enviado',
          texto: `Se ha reenviado el email a ${email}`,
        });
      } else {
        const data = await res.json();
        setMensaje({
          show: true,
          tipo: 'error',
          titulo: 'Error al enviar email',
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
      setLoadingUserId(null);
      setLoadingAction(null);
    }
  }

  // Filtrar datos
  const filteredUsuarios = usuarios.filter((u) => {
    const matchesRole = filterRole === 'ALL' || filterRole === u.rol;
    const matchesSearch =
      searchTerm === '' ||
      u.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.rut && u.rut.includes(searchTerm));
    return matchesRole && matchesSearch;
  });

  const sortedUsuarios = [...filteredUsuarios].sort((a, b) =>
    sortDesc
      ? new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      : new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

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
        <h1 className="text-2xl md:text-3xl font-bold text-gray-800">Gestión de Usuarios</h1>
        <p className="text-gray-600 mt-1">Administra usuarios y credenciales del sistema</p>
      </div>

      {/* Botón de acción */}
      <div className="mb-6">
        <button
          onClick={() => setShowNewUserModal(true)}
          className="flex items-center justify-center gap-2 bg-[var(--theme-button-primary-bg)] hover:bg-[var(--theme-button-primary-hover-bg)] text-[var(--theme-button-primary-text)] px-4 py-2.5 rounded-lg font-medium transition-colors"
        >
          <UserPlus className="w-5 h-5" />
          Nuevo Soporte Técnico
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
              placeholder="Buscar por nombre, email o RUT..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
            />
          </div>

          {/* Filtro de rol */}
          <div className="relative">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
            <select
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value as FilterRole)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
            >
              <option value="ALL">Todos</option>
              <option value="ADMIN">Administradores</option>
              <option value="SOPORTE_TECNICO">Soporte Técnico</option>
            </select>
          </div>
        </div>
      </div>

      {/* Vista móvil - Cards */}
      <div className="block md:hidden space-y-4">
        {sortedUsuarios.map((usuario) => {
          const isCurrentUser = session?.user && (session.user as any).id === usuario.id;
            return (
              <div
                key={usuario.id}
                className="bg-white rounded-lg shadow p-4 border border-gray-200 cursor-pointer hover:shadow-md transition-shadow"
                onClick={() => {
                  setSelectedUser(usuario);
                  setShowDetailsModal(true);
                }}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-900">
                        {usuario.nombre} {usuario.apellido}
                      </p>
                      <p className="text-sm text-gray-600">{usuario.email}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      {usuario.rol === 'ADMIN' ? (
                        <Shield className="w-5 h-5 text-purple-600" />
                      ) : (
                        <Wrench className="w-5 h-5 text-blue-600" />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-1 rounded-full text-xs font-medium ${
                        usuario.activo ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {usuario.activo ? 'Activo' : 'Inactivo'}
                    </span>
                    {!usuario.emailVerificado && (
                      <span className="px-2 py-1 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700">
                        Pendiente
                      </span>
                    )}
                  </div>

                  <div
                    className="flex items-center gap-2 pt-2 border-t"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {!usuario.emailVerificado && (
                      <button
                        onClick={() => handleResendEmail(usuario.id, usuario.email)}
                        disabled={loadingUserId === usuario.id && loadingAction === 'resend'}
                        className={`flex items-center gap-1 text-sm ${
                          loadingUserId === usuario.id && loadingAction === 'resend'
                            ? 'text-gray-400 cursor-not-allowed'
                            : 'text-blue-600 hover:text-blue-700'
                        }`}
                        title="Reenviar email"
                      >
                        {loadingUserId === usuario.id && loadingAction === 'resend' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <MailCheck className="w-4 h-4" />
                        )}
                      </button>
                    )}
                    <button
                      onClick={() => handleToggleActive(usuario.id, usuario.activo)}
                      disabled={isCurrentUser || (loadingUserId === usuario.id && loadingAction === 'toggle')}
                      className={`flex items-center gap-1 text-sm ${
                        isCurrentUser || (loadingUserId === usuario.id && loadingAction === 'toggle')
                          ? 'text-gray-400 cursor-not-allowed'
                          : usuario.activo
                          ? 'text-orange-600 hover:text-orange-700'
                          : 'text-green-600 hover:text-green-700'
                      }`}
                      title={usuario.activo ? 'Desactivar' : 'Activar'}
                    >
                      {loadingUserId === usuario.id && loadingAction === 'toggle' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : usuario.activo ? (
                        <PowerOff className="w-4 h-4" />
                      ) : (
                        <Power className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      onClick={() => {
                        setSelectedUserId(usuario.id);
                        setShowDeleteModal(true);
                      }}
                      disabled={isCurrentUser}
                      className={`flex items-center gap-1 text-sm ${
                        isCurrentUser
                          ? 'text-gray-400 cursor-not-allowed'
                          : 'text-red-600 hover:text-red-700'
                      }`}
                      title="Eliminar"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
      </div>

      {/* Vista desktop - Tabla */}
      <div className="hidden md:block overflow-x-auto rounded-xl shadow">
        <table className="w-full text-sm">
          <thead className="bg-[var(--brand-primary)]">
            <tr className="text-white">
              <th className="px-4 py-3 text-left font-semibold">Nombre</th>
              <th className="px-4 py-3 text-left font-semibold">Email</th>
              <th className="px-4 py-3 text-left font-semibold">Rol</th>
              <th className="px-4 py-3 text-left font-semibold">Estado</th>
              <th className="px-4 py-3 text-center font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 bg-white">
              {sortedUsuarios.map((usuario) => {
                  const isCurrentUser = session?.user && (session.user as any).id === usuario.id;
                  return (
                    <tr
                      key={usuario.id}
                      className="hover:bg-gray-50 cursor-pointer"
                      onClick={() => {
                        setSelectedUser(usuario);
                        setShowDetailsModal(true);
                      }}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {usuario.rol === 'ADMIN' ? (
                            <Shield className="w-5 h-5 text-purple-600 flex-shrink-0" />
                          ) : (
                            <Wrench className="w-5 h-5 text-blue-600 flex-shrink-0" />
                          )}
                          <div>
                            <p className="font-medium text-gray-900">
                              {usuario.nombre} {usuario.apellido}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-600">{usuario.email}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-1 rounded-full text-xs font-medium ${
                            usuario.rol === 'ADMIN'
                              ? 'bg-purple-100 text-purple-700'
                              : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {usuario.rol === 'ADMIN' ? 'Administrador' : 'Soporte Técnico'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`px-2 py-1 rounded-full text-xs font-medium text-center ${
                              usuario.activo ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'
                            }`}
                          >
                            {usuario.activo ? 'Activo' : 'Inactivo'}
                          </span>
                          {!usuario.emailVerificado && (
                            <span className="px-2 py-1 rounded-full text-xs font-medium text-center bg-yellow-100 text-yellow-700">
                              Pendiente
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center gap-2">
                          {!usuario.emailVerificado && (
                            <button
                              onClick={() => handleResendEmail(usuario.id, usuario.email)}
                              disabled={loadingUserId === usuario.id && loadingAction === 'resend'}
                              className={`p-1.5 rounded transition-colors ${
                                loadingUserId === usuario.id && loadingAction === 'resend'
                                  ? 'text-gray-400 cursor-not-allowed'
                                  : 'text-blue-600 hover:bg-blue-50'
                              }`}
                              title="Reenviar email"
                            >
                              {loadingUserId === usuario.id && loadingAction === 'resend' ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <MailCheck className="w-4 h-4" />
                              )}
                            </button>
                          )}
                          <button
                            onClick={() => handleToggleActive(usuario.id, usuario.activo)}
                            disabled={isCurrentUser || (loadingUserId === usuario.id && loadingAction === 'toggle')}
                            className={`p-1.5 rounded transition-colors ${
                              isCurrentUser || (loadingUserId === usuario.id && loadingAction === 'toggle')
                                ? 'text-gray-400 cursor-not-allowed'
                                : usuario.activo
                                ? 'text-orange-600 hover:bg-orange-50'
                                : 'text-green-600 hover:bg-green-50'
                            }`}
                            title={usuario.activo ? 'Desactivar' : 'Activar'}
                          >
                            {loadingUserId === usuario.id && loadingAction === 'toggle' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : usuario.activo ? (
                              <PowerOff className="w-4 h-4" />
                            ) : (
                              <Power className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            onClick={() => {
                              setSelectedUserId(usuario.id);
                              setShowDeleteModal(true);
                            }}
                            disabled={isCurrentUser}
                            className={`p-1.5 rounded transition-colors ${
                              isCurrentUser
                                ? 'text-gray-400 cursor-not-allowed'
                                : 'text-red-600 hover:bg-red-50'
                            }`}
                            title="Eliminar"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
          </tbody>
        </table>
      </div>

      {/* Modal: Nuevo Usuario */}
      {showNewUserModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div
            className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-accent)] p-6 text-white">
              <h2 className="text-2xl font-bold">Nuevo Usuario</h2>
              <p className="text-red-100 mt-1">Crear cuenta de Soporte Técnico o Administrador</p>
            </div>

            <form onSubmit={handleCreateUser} className="p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Email <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="email"
                    value={newUserData.email}
                    onChange={(e) => setNewUserData({ ...newUserData, email: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] placeholder-gray-400"
                    placeholder="correo@inacap.cl"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Nombre <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={newUserData.nombre}
                    onChange={(e) => setNewUserData({ ...newUserData, nombre: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] placeholder-gray-400"
                    placeholder="Juan"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Apellido</label>
                  <input
                    type="text"
                    value={newUserData.apellido}
                    onChange={(e) => setNewUserData({ ...newUserData, apellido: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] placeholder-gray-400"
                    placeholder="Pérez"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    RUT <span className="text-red-600">*</span>
                  </label>
                  <RutInput
                    value={newUserData.rut}
                    onChange={(value) => setNewUserData({ ...newUserData, rut: value })}
                    onValidation={setRutValid}
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Teléfono <span className="text-red-600">*</span>
                  </label>
                  <PhoneInput
                    value={newUserData.telefono}
                    onChange={(value) => setNewUserData({ ...newUserData, telefono: value })}
                    onValidation={setPhoneValid}
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Rol <span className="text-red-600">*</span>
                  </label>
                  <select
                    value={newUserData.rol}
                    onChange={(e) =>
                      setNewUserData({
                        ...newUserData,
                        rol: e.target.value as 'ADMIN' | 'SOPORTE_TECNICO',
                      })
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]"
                  >
                    <option value="SOPORTE_TECNICO">Soporte Técnico</option>
                    <option value="ADMIN">Administrador</option>
                  </select>
                </div>
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowNewUserModal(false)}
                  className="btn-secondary flex-1 px-4 py-2 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="flex-1 px-4 py-2 bg-[var(--theme-button-primary-bg)] text-[var(--theme-button-primary-text)] rounded-lg hover:bg-[var(--theme-button-primary-hover-bg)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isCreating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Creando...
                    </>
                  ) : (
                    'Crear Usuario'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
              <p className="text-green-100 mt-1">Para aplicación de escritorio</p>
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
                    setGeneratedPassword(pwd);
                    setNewCredentialData({ ...newCredentialData, password: pwd });
                  }}
                  className="mt-2 text-sm text-green-600 hover:text-green-700"
                >
                  Generar contraseña aleatoria
                </button>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Descripción</label>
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

      {/* Modal: Confirmar Eliminación */}
      {showDeleteModal && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
          onClick={() => setShowDeleteModal(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-red-600 to-red-700 p-6 text-white">
              <div className="flex items-center gap-3">
                <AlertCircle className="w-8 h-8" />
                <h2 className="text-2xl font-bold">Confirmar Eliminación</h2>
              </div>
            </div>

            <div className="p-6">
              <p className="text-gray-700 mb-6">
                ¿Estás seguro de que deseas eliminar este usuario? Esta acción no se puede deshacer.
              </p>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  className="btn-secondary flex-1 px-4 py-2 rounded-lg transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleDeleteUser}
                  disabled={isDeleting}
                  className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Eliminando...
                    </>
                  ) : (
                    'Eliminar'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Detalles del Usuario */}
      {showDetailsModal && selectedUser && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4"
          onClick={() => setShowDetailsModal(false)}
        >
          <div
            className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-accent)] p-6 text-white">
              <div className="flex items-center gap-3">
                {selectedUser.rol === 'ADMIN' ? (
                  <Shield className="w-8 h-8" />
                ) : (
                  <Wrench className="w-8 h-8" />
                )}
                <div>
                  <h2 className="text-2xl font-bold">
                    {selectedUser.nombre} {selectedUser.apellido}
                  </h2>
                  <p className="text-red-100 mt-1">{selectedUser.email}</p>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-500 mb-1">Nombre</label>
                  <p className="text-gray-900 font-medium">{selectedUser.nombre}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-500 mb-1">Apellido</label>
                  <p className="text-gray-900 font-medium">{selectedUser.apellido || 'N/A'}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-500 mb-1">Email</label>
                  <p className="text-gray-900 font-medium">{selectedUser.email}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-500 mb-1">RUT</label>
                  <p className="text-gray-900 font-medium">{selectedUser.rut || 'N/A'}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-500 mb-1">Teléfono</label>
                  <p className="text-gray-900 font-medium">{selectedUser.telefono || 'N/A'}</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-500 mb-1">Rol</label>
                  <span
                    className={`inline-block px-3 py-1 rounded-full text-sm font-medium ${
                      selectedUser.rol === 'ADMIN'
                        ? 'bg-purple-100 text-purple-700'
                        : 'bg-blue-100 text-blue-700'
                    }`}
                  >
                    {selectedUser.rol === 'ADMIN' ? 'Administrador' : 'Soporte Técnico'}
                  </span>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-500 mb-1">Estado</label>
                  <div className="flex gap-2">
                    <span
                      className={`px-3 py-1 rounded-full text-sm font-medium ${
                        selectedUser.activo ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {selectedUser.activo ? 'Activo' : 'Inactivo'}
                    </span>
                    {!selectedUser.emailVerificado && (
                      <span className="px-3 py-1 rounded-full text-sm font-medium bg-yellow-100 text-yellow-700">
                        Email Pendiente
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-500 mb-1">
                    Fecha de Creación
                  </label>
                  <p className="text-gray-900 font-medium">
                    {formatearFechaOGuion(selectedUser.createdAt)}
                  </p>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t">
                <button
                  onClick={() => setShowDetailsModal(false)}
                  className="btn-secondary flex-1 px-4 py-2 rounded-lg transition-colors"
                >
                  Cerrar
                </button>
              </div>
            </div>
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
