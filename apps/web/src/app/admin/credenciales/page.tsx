'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff, KeyRound, Loader2, Search } from 'lucide-react';
import { apiJson } from '@/lib/api/client';
import { formatearFechaOGuion } from '@/lib/fechas';
import { SkeletonTable } from '@/components/ui/Skeleton';

type Laboratorio = { id: number; nombre: string };
type Credencial = {
  id: string; username: string; activo: boolean; descripcion: string | null;
  laboratorioId: number | null; laboratorio: Laboratorio | null;
  revisionAsignacion: string | null; createdAt: string;
};
type Dialogo = { tipo: 'crear' | 'asignar' | 'password' | 'desvincular'; laboratorio?: Laboratorio; credencial?: Credencial };

const motivos: Record<string, string> = {
  SIN_EQUIPOS: 'No tenía equipos asignados', VARIOS_LABORATORIOS: 'Tenía equipos en varios laboratorios',
  SIN_LABORATORIO: 'Tenía equipos fuera de un laboratorio', LABORATORIO_CON_OTRA_CREDENCIAL: 'El laboratorio conservó otra credencial',
};
function sugerirUsuario(nombre: string) {
  const numero = nombre.match(/\d+/)?.[0];
  const slug = nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return slug || (numero ? `laboratorio_${numero}` : 'laboratorio');
}
function generarPassword() {
  const valores = crypto.getRandomValues(new Uint8Array(16));
  const caracteres = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(valores, v => caracteres[v % caracteres.length]).join('');
}

export default function CredencialesDocentePage() {
  const [laboratorios, setLaboratorios] = useState<Laboratorio[]>([]);
  const [credenciales, setCredenciales] = useState<Credencial[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtroLab, setFiltroLab] = useState('ALL');
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [usuario, setUsuario] = useState('');
  const [password, setPassword] = useState('');
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [laboratorioDestino, setLaboratorioDestino] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [errorDialogo, setErrorDialogo] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);

  async function cargar() {
    const [labs, creds] = await Promise.all([
      apiJson<Laboratorio[]>('/api/laboratorios', { cache: 'no-store' }),
      apiJson<Credencial[]>('/api/credenciales-docente', { cache: 'no-store' }),
    ]);
    setLaboratorios(labs); setCredenciales(creds); setError('');
  }
  useEffect(() => {
    cargar().catch(e => setError(e.message || 'No se pudieron cargar las credenciales')).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (dialogo) dialogRef.current?.showModal();
    else dialogRef.current?.close();
  }, [dialogo]);

  const porLaboratorio = useMemo(() => new Map(credenciales.filter(c => c.laboratorioId !== null).map(c => [c.laboratorioId!, c])), [credenciales]);
  const disponibles = laboratorios.filter(l => !porLaboratorio.has(l.id));
  const coincide = (texto: string) => texto.toLocaleLowerCase().includes(busqueda.trim().toLocaleLowerCase());
  const filas = laboratorios.filter(l => (filtroLab === 'ALL' || filtroLab === String(l.id)) && coincide(`${l.nombre} ${porLaboratorio.get(l.id)?.username ?? ''}`));
  const huerfanas = credenciales.filter(c => c.laboratorioId === null && (filtroLab === 'ALL' || filtroLab === 'NONE') && coincide(`${c.username} ${c.descripcion ?? ''}`));

  function abrir(nuevo: Dialogo) {
    setDialogo(nuevo); setErrorDialogo(''); setMostrarPassword(false);
    setUsuario(nuevo.laboratorio ? sugerirUsuario(nuevo.laboratorio.nombre) : '');
    setPassword(''); setLaboratorioDestino(''); setMensaje('');
  }
  async function cambiar(credencial: Credencial) {
    setOcupado(true); setMensaje(''); setError('');
    try {
      await apiJson(`/api/credenciales-docente/${credencial.id}`, { method: 'PATCH', body: JSON.stringify({ activo: !credencial.activo }) });
      await cargar(); setMensaje(credencial.activo ? 'Credencial desactivada. Sus sesiones se cerrarán.' : 'Credencial activada.');
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo actualizar la credencial'); }
    finally { setOcupado(false); }
  }
  async function guardar(e: React.FormEvent) {
    e.preventDefault(); if (!dialogo) return;
    setOcupado(true); setErrorDialogo('');
    try {
      const crear = dialogo.tipo === 'crear';
      const body = crear ? { laboratorioId: dialogo.laboratorio!.id, username: usuario, password }
        : dialogo.tipo === 'password' ? { password }
        : { laboratorioId: dialogo.tipo === 'desvincular' ? null : Number(laboratorioDestino) };
      await apiJson(crear ? '/api/credenciales-docente' : `/api/credenciales-docente/${dialogo.credencial!.id}`, {
        method: crear ? 'POST' : 'PATCH', body: JSON.stringify(body),
      });
      setDialogo(null); setPassword('');
      setMensaje(crear ? 'Credencial creada para el laboratorio.' : dialogo.tipo === 'password' ? 'Contraseña restablecida. Las sesiones anteriores se cerrarán.' : 'Asignación actualizada. El historial de tickets se conserva.');
      await cargar().catch(e => setError(e.message));
    } catch (e) { setErrorDialogo(e instanceof Error ? e.message : 'No se pudo guardar'); }
    finally { setOcupado(false); }
  }
  const campo = 'w-full rounded-lg border border-gray-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 px-3 py-2 focus:ring-2 focus:ring-[var(--brand-primary)]';
  const boton = 'rounded-lg border border-gray-300 dark:border-zinc-600 px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50';
  const acciones = (c: Credencial) => <div className="flex flex-wrap gap-2">
    <button className={boton} disabled={ocupado} onClick={() => abrir({ tipo: 'password', credencial: c })}>Restablecer contraseña</button>
    <button className={boton} disabled={ocupado} onClick={() => cambiar(c)}>{c.activo ? 'Desactivar' : 'Activar'}</button>
    {c.laboratorioId !== null && <button className={boton} disabled={ocupado} onClick={() => abrir({ tipo: 'desvincular', credencial: c })}>Desvincular</button>}
  </div>;

  if (loading) {
    return (
      <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6" aria-busy="true">
        <div className="space-y-2">
          <div className="h-7 w-72 animate-pulse motion-reduce:animate-none rounded bg-slate-200 dark:bg-zinc-700" />
          <div className="h-4 w-96 max-w-full animate-pulse motion-reduce:animate-none rounded bg-slate-200 dark:bg-zinc-700" />
        </div>
        <SkeletonTable rows={6} columns={5} />
      </main>
    );
  }
  return <div className="min-h-screen bg-gray-50 dark:bg-zinc-950 p-4 sm:p-6 text-gray-800 dark:text-gray-100">
    <h1 className="text-2xl sm:text-3xl font-bold">Credenciales de Laboratorios</h1>
    <p className="mt-1 text-gray-600 dark:text-gray-400">Una credencial por laboratorio, con acceso a todos sus equipos.</p>
    {error && <div role="alert" className="my-4 rounded-xl border border-red-200 bg-red-50 p-4 text-red-800">{error} <button className="underline" onClick={() => cargar().catch(e => setError(e.message))}>Reintentar</button></div>}
    {mensaje && <p role="status" className="my-4 rounded-xl border border-green-200 bg-green-50 p-4 text-green-800">{mensaje}</p>}
    <div className="my-6 flex flex-col sm:flex-row gap-4 rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-4">
      <label className="flex-1 min-w-0"><span className="sr-only">Buscar laboratorio o usuario</span><div className="relative"><Search className="absolute left-3 top-3 h-5 w-5 text-gray-400" /><input className={`${campo} pl-10`} value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar laboratorio o usuario…" /></div></label>
      <label className="flex-1 min-w-0"><span className="sr-only">Filtrar por laboratorio</span><select className={campo} value={filtroLab} onChange={e => setFiltroLab(e.target.value)}><option value="ALL">Todos los laboratorios</option><option value="NONE">Credenciales sin laboratorio</option>{laboratorios.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}</select></label>
    </div>
    <h2 className="mb-4 text-lg font-semibold flex items-center gap-2"><KeyRound className="h-5 w-5 text-[var(--brand-primary)]" />Laboratorios ({filas.length})</h2>
    <div className="rounded-xl border border-gray-200 dark:border-zinc-700 overflow-x-auto bg-white dark:bg-zinc-900">
      <table className="w-full text-sm text-left"><thead className="bg-[var(--brand-primary)] text-[var(--theme-button-primary-text)]"><tr>{['Laboratorio', 'Usuario', 'Estado', 'Fecha de creación', 'Acciones'].map(t => <th key={t} className="p-4 font-semibold">{t}</th>)}</tr></thead>
        <tbody>{filas.map(l => { const c = porLaboratorio.get(l.id); return <tr key={l.id} className="border-t border-gray-200 dark:border-zinc-700"><td className="p-4 font-medium"><Link href={`/laboratorios/${l.id}`} className="hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]">{l.nombre}</Link></td><td className="p-4 font-mono">{c?.username ?? '—'}</td><td className="p-4"><span className={`inline-block rounded-full px-3 py-1 text-xs whitespace-nowrap ${!c ? 'bg-gray-100 text-gray-700' : c.activo ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}>{!c ? 'Sin credencial' : c.activo ? 'Activo' : 'Inactivo'}</span></td><td className="p-4 whitespace-nowrap">{c ? formatearFechaOGuion(c.createdAt) : '—'}</td><td className="p-4">{c ? acciones(c) : <button className="btn-primary rounded-lg px-3 py-2 text-sm whitespace-nowrap" disabled={ocupado} onClick={() => abrir({ tipo: 'crear', laboratorio: l })}>Crear credencial</button>}</td></tr>; })}
          {!filas.length && <tr><td colSpan={5} className="p-6 text-center text-gray-500">{laboratorios.length ? 'No hay laboratorios que coincidan con el filtro.' : 'Aún no hay laboratorios. Los que crees aparecerán aquí sin credencial.'}</td></tr>}
        </tbody></table>
    </div>
    {huerfanas.length > 0 && <section className="mt-8"><h2 className="text-lg font-semibold">Credenciales sin laboratorio ({huerfanas.length})</h2><p className="mt-1 mb-4 text-sm text-gray-600 dark:text-gray-400">Revisa las asignaciones heredadas. Sus tickets anteriores se conservan.</p><div className="space-y-3">{huerfanas.map(c => <div key={c.id} className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-4"><div><p className="font-mono font-medium">{c.username} <span className="font-sans text-xs">({c.activo ? 'Activo' : 'Inactivo'})</span></p><p className="text-sm text-gray-600 dark:text-gray-400">{c.descripcion}</p><p className="text-sm text-amber-800 dark:text-amber-300">{motivos[c.revisionAsignacion ?? ''] ?? 'Pendiente de asignar a un laboratorio'}</p></div><div className="flex flex-wrap gap-2">{acciones(c)}<button className={boton} disabled={ocupado || !disponibles.length} onClick={() => abrir({ tipo: 'asignar', credencial: c })}>{disponibles.length ? 'Asignar a laboratorio' : 'No hay laboratorios disponibles'}</button></div></div>)}</div></section>}
    <dialog ref={dialogRef} aria-labelledby="credencial-dialog-title" onCancel={e => { if (ocupado) e.preventDefault(); else { setDialogo(null); setPassword(''); } }} className="w-full max-w-lg rounded-2xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-800 dark:text-gray-100 p-6 backdrop:bg-black/40">
      {dialogo && <form onSubmit={guardar} className="space-y-4"><h2 id="credencial-dialog-title" className="text-xl font-semibold">{dialogo.tipo === 'crear' ? 'Crear credencial' : dialogo.tipo === 'password' ? 'Restablecer contraseña' : dialogo.tipo === 'asignar' ? 'Asignar a laboratorio' : 'Desvincular del laboratorio'}</h2><p className="text-sm text-gray-600 dark:text-gray-400">{dialogo.laboratorio?.nombre ?? `${dialogo.credencial?.username}${dialogo.credencial?.laboratorio ? ` · ${dialogo.credencial.laboratorio.nombre}` : ''}`}</p>
        {dialogo.tipo === 'crear' && <label className="block text-sm font-medium">Usuario<input className={`${campo} mt-1`} value={usuario} onChange={e => setUsuario(e.target.value)} required autoComplete="off" /></label>}
        {(dialogo.tipo === 'crear' || dialogo.tipo === 'password') && <><label className="block text-sm font-medium">Contraseña<div className="relative mt-1"><input className={`${campo} pr-12`} type={mostrarPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} required autoComplete="new-password" /><button type="button" className="absolute right-3 top-2.5" aria-label={mostrarPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'} onClick={() => setMostrarPassword(v => !v)}>{mostrarPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button></div></label><button type="button" className="text-sm text-[var(--brand-primary)] underline" onClick={() => { setPassword(generarPassword()); setMostrarPassword(true); }}>Generar contraseña</button><p className="text-sm text-gray-600 dark:text-gray-400">Guarda la contraseña en soporte antes de continuar. No se podrá consultar después.</p></>}
        {dialogo.tipo === 'asignar' && <label className="block text-sm font-medium">Laboratorio disponible<select className={`${campo} mt-1`} value={laboratorioDestino} onChange={e => setLaboratorioDestino(e.target.value)} required><option value="">Selecciona un laboratorio</option>{disponibles.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}</select></label>}
        {dialogo.tipo === 'desvincular' && <p className="text-sm">Esta credencial dejará de acceder a los equipos del laboratorio y sus sesiones se cerrarán. Conservará sus tickets anteriores y quedará en «Credenciales sin laboratorio».</p>}
        {errorDialogo && <p role="alert" className="rounded-lg bg-red-50 text-red-800 p-3 text-sm">{errorDialogo}</p>}
        <div className="flex justify-end gap-3 pt-3"><button type="button" className={boton} disabled={ocupado} onClick={() => { setDialogo(null); setPassword(''); }}>Cancelar</button><button type="submit" className="btn-primary rounded-lg px-4 py-2 text-sm inline-flex items-center gap-2 disabled:opacity-50" disabled={ocupado}>{ocupado && <Loader2 className="h-4 w-4 animate-spin" />}{dialogo.tipo === 'crear' ? 'Crear credencial' : 'Guardar'}</button></div>
      </form>}
    </dialog>
  </div>;
}
