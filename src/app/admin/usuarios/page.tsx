'use client';

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import {
  UserPlus,
  Search,
  Mail,
  Trash2,
  Shield,
  Wrench,
  Key,
  Loader2,
  XCircle,
  CheckCircle,
  Filter,
  MailCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { RutInput } from '@/components/ui/RutInput';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { validateRut } from '@/lib/validations/rut';
import { validatePhone } from '@/lib/validations/telefono';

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
  ultimoAcceso?: string;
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

/* ---------- CONSTANTES ---------- */
const rolIcons = {
  ADMIN: Shield,
  SOPORTE_TECNICO: Wrench,
};

const rolColors = {
  ADMIN: 'bg-purple-100 text-purple-700 dark:bg-purple-900 dark:text-purple-300',
  SOPORTE_TECNICO: 'bg-blue-100 text-blue-700 dark:bg-blue-900 dark:text-blue-300',
};

const rolNames = {
  ADMIN: 'Administrador',
  SOPORTE_TECNICO: 'Soporte Técnico',
};

/* ---------- MODAL GENÉRICO ---------- */
function Modal({
  open,
  title,
  description,
  confirmText = 'Aceptar',
  cancelText,
  variant = 'default',
  onClose,
  onConfirm,
  children,
}: {
  open: boolean;
  title: string;
  description?: string | React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: 'default' | 'danger' | 'success';
  onClose: () => void;
  onConfirm?: () => void;
  children?: React.ReactNode;
}) {
  if (!open) return null;

  const color =
    variant === 'danger'
      ? 'bg-red-600 hover:bg-red-700'
      : variant === 'success'
      ? 'bg-green-600 hover:bg-green-700'
      : 'bg-red-600 hover:bg-red-700';

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-xl bg-white shadow-lg dark:bg-gray-800">
        <div className="border-b px-5 py-4 dark:border-gray-700">
          <h3 className="text-lg font-semibold dark:text-white">{title}</h3>
        </div>
        {children ? (
          <div className="px-5 py-4">{children}</div>
        ) : (
          <div className="px-5 py-4 text-sm text-gray-700 dark:text-gray-300">{description}</div>
        )}
        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t dark:border-gray-700">
          {cancelText && (
            <button
              onClick={onClose}
              className="h-9 rounded-lg border px-3 text-sm hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-300"
            >
              {cancelText}
            </button>
          )}
          <button
            onClick={() => {
              if (onConfirm) onConfirm();
              else onClose();
            }}
            className={`h-9 rounded-lg px-3 text-sm text-white ${color}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- COMPONENTE PRINCIPAL ---------- */
export default function UsuariosPage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  // Estados de usuarios
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [credenciales, setCredenciales] = useState<CredencialDocente[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterRole, setFilterRole] = useState<FilterRole>('ALL');
  const [isLoading, setIsLoading] = useState(true);

  // Estados de modales
  const [showNewUserModal, setShowNewUserModal] = useState(false);
  const [showNewCredentialModal, setShowNewCredentialModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  // Estados de formulario usuario
  const [newUserData, setNewUserData] = useState({
    email: '',
    nombre: '',
    apellido: '',
    rut: '',
    telefono: '',
    rol: 'SOPORTE_TECNICO' as 'ADMIN' | 'SOPORTE_TECNICO',
  });
  const [rutValid, setRutValid] = useState(false);
  const [phoneValid, setPhoneValid] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  // Estados de formulario credencial
  const [newCredentialData, setNewCredentialData] = useState({
    username: '',
    password: '',
    descripcion: '',
  });
  const [generatedPassword, setGeneratedPassword] = useState('');

  // Redirección si no autenticado
  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/auth/login');
    }
  }, [status, router]);

  // Cargar datos
  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setIsLoading(true);
      const [usuariosRes, credencialesRes] = await Promise.all([
        fetch('/api/usuarios'),
        fetch('/api/credenciales-docente'),
      ]);

      if (usuariosRes.ok) {
        const data = await usuariosRes.json();
        setUsuarios(data);
      }

      if (credencialesRes.ok) {
        const data = await credencialesRes.json();
        setCredenciales(data);
      }
    } catch (error) {
      toast.error('Error al cargar datos');
    } finally {
      setIsLoading(false);
    }
  };

  // Generar contraseña automática para credenciales
  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let password = 'Alfa';
    for (let i = 0; i < 3; i++) {
      password += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    password += '_';
    return password;
  };

  // Crear nuevo usuario
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validaciones
    if (!newUserData.email || !newUserData.nombre) {
      setErrorMessage('Email y nombre son obligatorios');
      setShowErrorModal(true);
      return;
    }

    if (!newUserData.rut || !newUserData.telefono) {
      setErrorMessage('RUT y teléfono son obligatorios');
      setShowErrorModal(true);
      return;
    }

    if (!rutValid) {
      setErrorMessage('El RUT ingresado no es válido');
      setShowErrorModal(true);
      return;
    }

    if (!phoneValid) {
      setErrorMessage('El teléfono ingresado no es válido');
      setShowErrorModal(true);
      return;
    }

    setIsCreating(true);

    try {
      const response = await fetch('/api/usuarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newUserData),
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Usuario creado exitosamente', {
          description: 'Se ha enviado un email de activación',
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
        setErrorMessage(data.error || 'Error al crear usuario');
        setShowErrorModal(true);
      }
    } catch (error) {
      setErrorMessage('Error inesperado al crear usuario');
      setShowErrorModal(true);
    } finally {
      setIsCreating(false);
    }
  };

  // Crear nueva credencial docente
  const handleCreateCredential = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!newCredentialData.username) {
      setErrorMessage('El nombre de usuario es obligatorio');
      setShowErrorModal(true);
      return;
    }

    setIsCreating(true);

    try {
      const response = await fetch('/api/credenciales-docente', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newCredentialData),
      });

      const data = await response.json();

      if (response.ok) {
        toast.success('Credencial creada exitosamente');
        setShowNewCredentialModal(false);
        setNewCredentialData({ username: '', password: '', descripcion: '' });
        setGeneratedPassword('');
        loadData();
      } else {
        setErrorMessage(data.error || 'Error al crear credencial');
        setShowErrorModal(true);
      }
    } catch (error) {
      setErrorMessage('Error inesperado al crear credencial');
      setShowErrorModal(true);
    } finally {
      setIsCreating(false);
    }
  };

  // Toggle activo/inactivo
  const handleToggleActive = async (id: string, currentActive: boolean) => {
    // Verificar que no sea el mismo usuario
    if (session?.user && (session.user as any).id === id) {
      setErrorMessage('No puedes desactivar tu propia cuenta');
      setShowErrorModal(true);
      return;
    }

    try {
      const response = await fetch(`/api/usuarios/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activo: !currentActive }),
      });

      if (response.ok) {
        toast.success(currentActive ? 'Usuario desactivado' : 'Usuario activado');
        loadData();
      } else {
        const data = await response.json();
        setErrorMessage(data.error || 'Error al actualizar usuario');
        setShowErrorModal(true);
      }
    } catch (error) {
      setErrorMessage('Error inesperado');
      setShowErrorModal(true);
    }
  };

  // Eliminar usuario
  const handleDeleteUser = async () => {
    if (!selectedUserId) return;

    // Verificar que no sea el mismo usuario
    if (session?.user && (session.user as any).id === selectedUserId) {
      setErrorMessage('No puedes eliminar tu propia cuenta');
      setShowErrorModal(true);
      setShowDeleteModal(false);
      return;
    }

    try {
      const response = await fetch(`/api/usuarios/${selectedUserId}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        toast.success('Usuario eliminado');
        setShowDeleteModal(false);
        setSelectedUserId(null);
        loadData();
      } else {
        const data = await response.json();
        setErrorMessage(data.error || 'Error al eliminar usuario');
        setShowErrorModal(true);
      }
    } catch (error) {
      setErrorMessage('Error inesperado');
      setShowErrorModal(true);
    }
  };

  // Reenviar email de activación
  const handleResendEmail = async (id: string, email: string) => {
    try {
      const response = await fetch('/api/usuarios/resend-activation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: id }),
      });

      if (response.ok) {
        toast.success('Email enviado', {
          description: `Se ha reenviado el email a ${email}`,
        });
      } else {
        const data = await response.json();
        setErrorMessage(data.error || 'Error al enviar email');
        setShowErrorModal(true);
      }
    } catch (error) {
      setErrorMessage('Error inesperado al enviar email');
      setShowErrorModal(true);
    }
  };

  // Filtrar usuarios
  const filteredUsuarios = usuarios.filter((u) => {
    const matchesSearch =
      u.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.apellido?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.rut?.includes(searchTerm);

    const matchesRole = filterRole === 'ALL' || u.rol === filterRole;

    return matchesSearch && matchesRole;
  });

  if (status === 'loading' || isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-red-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Gestión de Usuarios</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Administra usuarios y credenciales docentes
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => {
              setNewCredentialData({
                username: '',
                password: generatePassword(),
                descripcion: '',
              });
              setGeneratedPassword(generatePassword());
              setShowNewCredentialModal(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium shadow transition-colors"
          >
            <Key className="w-4 h-4" />
            Nueva Credencial Docente
          </button>
          <button
            onClick={() => setShowNewUserModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium shadow transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            Nuevo Soporte Técnico
          </button>
        </div>
      </div>

      {/* Búsqueda y filtros */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input
            type="text"
            placeholder="Buscar por nombre, email o RUT..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter className="w-5 h-5 text-gray-500" />
          <select
            value={filterRole}
            onChange={(e) => setFilterRole(e.target.value as FilterRole)}
            className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-red-500 focus:border-red-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
          >
            <option value="ALL">Todos los roles</option>
            <option value="ADMIN">Administradores</option>
            <option value="SOPORTE_TECNICO">Soporte Técnico</option>
          </select>
        </div>
      </div>

      {/* Tabla de usuarios */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-gray-700">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                  Usuario
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider hidden md:table-cell">
                  RUT
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider hidden md:table-cell">
                  Teléfono
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                  Rol
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                  Estado
                </th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
              {filteredUsuarios.map((usuario) => {
                const RolIcon = rolIcons[usuario.rol];
                const isCurrentUser = session?.user && (session.user as any).id === usuario.id;

                return (
                  <tr key={usuario.id} className="hover:bg-gray-50 dark:hover:bg-gray-700">
                    <td className="px-4 py-4">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-gray-900 dark:text-white">
                          {usuario.nombre} {usuario.apellido}
                          {isCurrentUser && (
                            <span className="ml-2 text-xs text-red-600">(Tú)</span>
                          )}
                        </span>
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          {usuario.email}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-4 text-sm text-gray-700 dark:text-gray-300 hidden md:table-cell">
                      {usuario.rut || '-'}
                    </td>
                    <td className="px-4 py-4 text-sm text-gray-700 dark:text-gray-300 hidden md:table-cell">
                      {usuario.telefono ? `+56 ${usuario.telefono}` : '-'}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
                          rolColors[usuario.rol]
                        }`}
                      >
                        <RolIcon className="w-3 h-3" />
                        {rolNames[usuario.rol]}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-col gap-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium w-fit ${
                            usuario.activo
                              ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300'
                              : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
                          }`}
                        >
                          {usuario.activo ? (
                            <>
                              <CheckCircle className="w-3 h-3" />
                              Activo
                            </>
                          ) : (
                            <>
                              <XCircle className="w-3 h-3" />
                              Inactivo
                            </>
                          )}
                        </span>
                        {!usuario.emailVerificado && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-yellow-100 text-yellow-700 dark:bg-yellow-900 dark:text-yellow-300 w-fit">
                            Pendiente activación
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="flex justify-end gap-2">
                        {!usuario.emailVerificado && (
                          <button
                            onClick={() => handleResendEmail(usuario.id, usuario.email)}
                            className="p-1 hover:bg-gray-100 dark:hover:bg-gray-600 rounded"
                            title="Reenviar email de activación"
                          >
                            <MailCheck className="w-4 h-4 text-blue-600" />
                          </button>
                        )}
                        <button
                          onClick={() => handleToggleActive(usuario.id, usuario.activo)}
                          disabled={isCurrentUser}
                          className={`p-1 hover:bg-gray-100 dark:hover:bg-gray-600 rounded ${
                            isCurrentUser ? 'opacity-50 cursor-not-allowed' : ''
                          }`}
                          title={usuario.activo ? 'Desactivar' : 'Activar'}
                        >
                          {usuario.activo ? (
                            <XCircle className="w-4 h-4 text-orange-600" />
                          ) : (
                            <CheckCircle className="w-4 h-4 text-green-600" />
                          )}
                        </button>
                        <button
                          onClick={() => {
                            setSelectedUserId(usuario.id);
                            setShowDeleteModal(true);
                          }}
                          disabled={isCurrentUser}
                          className={`p-1 hover:bg-gray-100 dark:hover:bg-gray-600 rounded ${
                            isCurrentUser ? 'opacity-50 cursor-not-allowed' : ''
                          }`}
                          title="Eliminar"
                        >
                          <Trash2 className="w-4 h-4 text-red-600" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {filteredUsuarios.length === 0 && (
          <div className="text-center py-12">
            <p className="text-gray-500 dark:text-gray-400">No se encontraron usuarios</p>
          </div>
        )}
      </div>

      {/* Modal: Nuevo Usuario */}
      <Modal
        open={showNewUserModal}
        title="Crear Nuevo Usuario (Soporte Técnico)"
        onClose={() => setShowNewUserModal(false)}
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Nombre *
            </label>
            <input
              type="text"
              required
              value={newUserData.nombre}
              onChange={(e) => setNewUserData({ ...newUserData, nombre: e.target.value })}
              className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-red-500 focus:border-red-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
              disabled={isCreating}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Apellido
            </label>
            <input
              type="text"
              value={newUserData.apellido}
              onChange={(e) => setNewUserData({ ...newUserData, apellido: e.target.value })}
              className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-red-500 focus:border-red-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
              disabled={isCreating}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              RUT *
            </label>
            <RutInput
              value={newUserData.rut}
              onChange={(value) => setNewUserData({ ...newUserData, rut: value })}
              onValidation={setRutValid}
              required
              disabled={isCreating}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Teléfono *
            </label>
            <PhoneInput
              value={newUserData.telefono}
              onChange={(value) => setNewUserData({ ...newUserData, telefono: value })}
              onValidation={setPhoneValid}
              required
              disabled={isCreating}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Email *
            </label>
            <input
              type="email"
              required
              value={newUserData.email}
              onChange={(e) => setNewUserData({ ...newUserData, email: e.target.value })}
              className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-red-500 focus:border-red-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
              placeholder="correo@inacap.cl"
              disabled={isCreating}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Rol *
            </label>
            <select
              value={newUserData.rol}
              onChange={(e) =>
                setNewUserData({ ...newUserData, rol: e.target.value as 'ADMIN' | 'SOPORTE_TECNICO' })
              }
              className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-red-500 focus:border-red-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
              disabled={isCreating}
            >
              <option value="SOPORTE_TECNICO">Soporte Técnico</option>
              <option value="ADMIN">Administrador</option>
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <button
              type="button"
              onClick={() => setShowNewUserModal(false)}
              className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-300"
              disabled={isCreating}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isCreating || !rutValid || !phoneValid}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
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
      </Modal>

      {/* Modal: Nueva Credencial Docente */}
      <Modal
        open={showNewCredentialModal}
        title="Crear Nueva Credencial Docente"
        onClose={() => setShowNewCredentialModal(false)}
      >
        <form onSubmit={handleCreateCredential} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Nombre de usuario *
            </label>
            <input
              type="text"
              required
              value={newCredentialData.username}
              onChange={(e) =>
                setNewCredentialData({ ...newCredentialData, username: e.target.value })
              }
              className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
              placeholder="ssu_lab401"
              disabled={isCreating}
            />
            <p className="mt-1 text-xs text-gray-500">Ejemplo: ssu_lab401, ssu_aula302</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Contraseña *
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={newCredentialData.password || generatedPassword}
                onChange={(e) =>
                  setNewCredentialData({ ...newCredentialData, password: e.target.value })
                }
                className="flex-1 p-2.5 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                placeholder="Alfa123_"
                disabled={isCreating}
              />
              <button
                type="button"
                onClick={() => {
                  const newPass = generatePassword();
                  setGeneratedPassword(newPass);
                  setNewCredentialData({ ...newCredentialData, password: newPass });
                }}
                className="px-3 py-2 bg-gray-100 hover:bg-gray-200 dark:bg-gray-600 dark:hover:bg-gray-500 rounded-lg text-sm"
                disabled={isCreating}
              >
                Generar
              </button>
            </div>
            <p className="mt-1 text-xs text-gray-500">Formato sugerido: AlfaXXX_</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
              Descripción
            </label>
            <input
              type="text"
              value={newCredentialData.descripcion}
              onChange={(e) =>
                setNewCredentialData({ ...newCredentialData, descripcion: e.target.value })
              }
              className="w-full p-2.5 border border-gray-300 rounded-lg focus:ring-green-500 focus:border-green-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
              placeholder="Laboratorio 401"
              disabled={isCreating}
            />
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <button
              type="button"
              onClick={() => setShowNewCredentialModal(false)}
              className="px-4 py-2 border border-gray-300 rounded-lg hover:bg-gray-50 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-300"
              disabled={isCreating}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isCreating}
              className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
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
      </Modal>

      {/* Modal: Confirmar eliminación */}
      <Modal
        open={showDeleteModal}
        title="Confirmar eliminación"
        description="¿Estás seguro de que deseas eliminar este usuario? Esta acción no se puede deshacer."
        confirmText="Eliminar"
        cancelText="Cancelar"
        variant="danger"
        onClose={() => {
          setShowDeleteModal(false);
          setSelectedUserId(null);
        }}
        onConfirm={handleDeleteUser}
      />

      {/* Modal: Error */}
      <Modal
        open={showErrorModal}
        title="Error"
        description={errorMessage}
        confirmText="Entendido"
        variant="danger"
        onClose={() => {
          setShowErrorModal(false);
          setErrorMessage('');
        }}
      />
    </div>
  );
}
