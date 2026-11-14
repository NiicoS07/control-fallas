'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getMailTemplates, previewMailTemplate, saveMailTemplate, RestClientError,
} from '@/app/platform/_lib/api';
import {
  MAIL_TEMPLATE_LABELS, MailTemplateFields, MailTemplateRow, MailTemplateType, MailTemplatesResponse,
} from '@/app/platform/_lib/types';
import { SkeletonCard, SkeletonForm } from '@/components/ui/Skeleton';
import SwitchSegmentado from '@/components/ui/SwitchSegmentado';

const EMPTY_FIELDS: MailTemplateFields = { subject: '', greeting: '', body: '', buttonText: '', footer: '' };

const DEFAULT_PRESETS: Record<MailTemplateType, MailTemplateFields> = {
  ACTIVATION: {
    subject: '¡Activa tu cuenta en el Sistema de Control de Fallas!',
    greeting: 'Hola, {{nombre}},',
    body: [
      'Se ha creado una cuenta para ti en el Sistema de Control de Fallas con el rol de {{rol}}.',
      'Para activar tu cuenta y establecer tu contraseña, haz clic en el siguiente botón.',
      'Este enlace expirará en {{expiraEn}}.',
    ].join(' '),
    buttonText: 'Activar mi cuenta',
    footer: 'Este es un correo automático, por favor no respondas a este mensaje.',
  },
  RESET_PASSWORD: {
    subject: 'Reseteo de contraseña - Sistema de Control de Fallas',
    greeting: 'Hola, {{nombre}},',
    body: [
      'Hemos recibido una solicitud para resetear la contraseña de tu cuenta.',
      'Para crear una nueva contraseña, haz clic en el siguiente botón.',
      'Este enlace expirará en {{expiraEn}}.',
    ].join(' '),
    buttonText: 'Resetear mi contraseña',
    footer: 'Este es un correo automático, por favor no respondas a este mensaje. Si no solicitaste este cambio, ignora este correo.',
  },
};

type Banner = { tone: 'error' | 'success'; text: string } | null;

function fieldsOf(row: MailTemplateRow | null): MailTemplateFields {
  if (!row) return EMPTY_FIELDS;
  const { subject, greeting, body, buttonText, footer } = row;
  return { subject, greeting, body, buttonText, footer };
}

/**
 * RF046: editor de plantillas de correo (ACTIVATION/RESET_PASSWORD), usado
 * tanto por el superadmin (`platform/instituciones/[id]/correos`) como por
 * el admin de su propia institucion (`/admin/plantillas-correo`) — misma
 * API, mismo componente, el tenantId viene de cada pagina.
 */
export default function MailTemplatesEditor({ tenantId }: { tenantId: string }) {
  const [data, setData] = useState<MailTemplatesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<Banner>(null);
  const [activeType, setActiveType] = useState<MailTemplateType>('ACTIVATION');
  const [draft, setDraft] = useState<MailTemplateFields>(EMPTY_FIELDS);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const previewRequest = useRef(0);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getMailTemplates(tenantId);
      setData(res);
      const row = res.templates[activeType];
      setDraft(row ? fieldsOf(row) : DEFAULT_PRESETS[activeType]);
    } catch (error) {
      setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudo cargar las plantillas' });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  useEffect(() => { reload(); }, [reload]);

  function selectType(type: MailTemplateType) {
    setActiveType(type);
    setPreview(null);
    setBanner(null);
    setDraft(data?.templates[type] ? fieldsOf(data.templates[type]) : DEFAULT_PRESETS[type]);
  }

  function useDefaultPreset() {
    setDraft(DEFAULT_PRESETS[activeType]);
    setPreview(null);
  }

  async function handlePreview() {
    const requestId = ++previewRequest.current;
    setPreviewing(true);
    setBanner(null);
    try {
      const result = await previewMailTemplate(tenantId, { template: activeType, ...draft });
      if (requestId === previewRequest.current) setPreview(result);
    } catch (error) {
      if (requestId === previewRequest.current) {
        setBanner({
          tone: 'error',
          text: error instanceof RestClientError ? error.message : 'No se pudo generar la vista previa',
        });
      }
    } finally {
      if (requestId === previewRequest.current) setPreviewing(false);
    }
  }

  useEffect(() => {
    if (!data || !draft.subject || !draft.greeting || !draft.body || !draft.buttonText || !draft.footer) return;
    const currentRequest = ++previewRequest.current;
    const timer = window.setTimeout(() => { void handlePreview(); }, 600);
    return () => {
      window.clearTimeout(timer);
      previewRequest.current = Math.max(previewRequest.current, currentRequest) + 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, activeType, draft]);

  useEffect(() => {
    if (!data || !draft.subject || !draft.greeting || !draft.body || !draft.buttonText || !draft.footer) return;
    const timer = window.setTimeout(() => { void handlePreview(); }, 600);
    return () => window.clearTimeout(timer);
    // Preview follows every complete draft edit, including the default preset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, activeType, draft]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      const currentVersion = data?.templates[activeType]?.version ?? null;
      await saveMailTemplate(tenantId, { template: activeType, expectedTemplateVersion: currentVersion, fields: draft });
      setBanner({ tone: 'success', text: 'Plantilla guardada' });
      await reload();
    } catch (error) {
      if (error instanceof RestClientError && error.code === 'MAIL_TEMPLATE_VERSION_CONFLICT') {
        setBanner({ tone: 'error', text: 'La plantilla cambió desde que la cargaste. Recarga para ver la version mas reciente.' });
      } else {
        setBanner({ tone: 'error', text: error instanceof RestClientError ? error.message : 'No se pudo guardar la plantilla' });
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading && !data) {
    return (
      <div className="grid gap-5 lg:grid-cols-2" aria-busy="true">
        <SkeletonForm fields={5} />
        <SkeletonCard className="min-h-96" />
      </div>
    );
  }
  if (!data) return null;

  const currentRow = data.templates[activeType];
  const variables = data.variables[activeType] ?? [];

  return (
    <div className="space-y-4">
      {banner && (
        <div className={`rounded-md px-4 py-2 text-sm ${banner.tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
          {banner.text}
        </div>
      )}

      <SwitchSegmentado
        etiqueta="Tipo de plantilla de correo"
        valor={activeType}
        onChange={selectType}
        tamano="compacto"
        opciones={(Object.keys(MAIL_TEMPLATE_LABELS) as MailTemplateType[]).map((type) => ({
          valor: type,
          etiqueta: MAIL_TEMPLATE_LABELS[type],
        }))}
      />

      <div className="rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4 text-sm text-[var(--cf-gris-texto)]">
        {currentRow
          ? <>Esta institución tiene una plantilla propia (versión {currentRow.version}). El logo y los colores salen de su branding.</>
          : <>Sin plantilla propia: este correo usa los textos del sistema. Completa y guarda los campos para personalizarlo.</>}
        {' '}Variables disponibles:{' '}
        {variables.map((v) => (
          <code key={v} className="mx-0.5 rounded bg-[var(--cf-fondo)] px-1.5 py-0.5 text-xs">{`{{${v}}}`}</code>
        ))}
      </div>

      <form onSubmit={handleSave} className="grid gap-4 rounded-lg border border-[var(--cf-borde)] bg-[var(--cf-superficie)] p-4 lg:grid-cols-2">
        <div className="space-y-3">
          <Field label="Asunto" value={draft.subject} onChange={(v) => setDraft({ ...draft, subject: v })} maxLength={150} />
          <Field label="Saludo / encabezado" value={draft.greeting} onChange={(v) => setDraft({ ...draft, greeting: v })} maxLength={200} />
          <TextArea label="Párrafo principal" value={draft.body} onChange={(v) => setDraft({ ...draft, body: v })} maxLength={2000} rows={5} />
          <Field label="Texto del botón" value={draft.buttonText} onChange={(v) => setDraft({ ...draft, buttonText: v })} maxLength={60} />
          <TextArea label="Pie / firma" value={draft.footer} onChange={(v) => setDraft({ ...draft, footer: v })} maxLength={1000} rows={3} />

          <div className="flex items-center justify-between pt-2">
            <button type="button" onClick={useDefaultPreset} className="text-sm text-[var(--cf-gris-texto)] underline">
              Usar texto por defecto
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handlePreview}
                disabled={previewing}
                className="btn-secondary rounded-md px-3 py-1.5 text-sm disabled:opacity-50"
              >
                {previewing ? 'Generando…' : 'Vista previa'}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn-primary rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-50"
              >
                {saving ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium text-[var(--cf-tinta)]">Vista previa</p>
          {preview
            ? (
              <div className="overflow-hidden rounded-md border border-[var(--cf-borde)]">
                <div className="border-b border-[var(--cf-borde)] bg-[var(--cf-fondo)] px-3 py-1.5 text-xs text-[var(--cf-gris-texto)]">
                  Asunto: {preview.subject}
                </div>
                <iframe
                  title="Vista previa del correo"
                  srcDoc={preview.html}
                  sandbox=""
                  className="mx-auto h-[520px] max-w-[600px] bg-white"
                />
              </div>
            )
            : <p className="text-sm text-[var(--cf-gris-texto)]">Genera una vista previa para ver cómo se vería el correo con datos ficticios.</p>}
        </div>
      </form>
    </div>
  );
}

function Field({ label, value, onChange, maxLength }: {
  label: string; value: string; onChange: (v: string) => void; maxLength: number;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-[var(--cf-gris-texto)]">{label}</span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={maxLength}
        className="w-full rounded-md border border-[var(--cf-borde)] px-3 py-1.5"
      />
    </label>
  );
}

function TextArea({ label, value, onChange, maxLength, rows }: {
  label: string; value: string; onChange: (v: string) => void; maxLength: number; rows: number;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-[var(--cf-gris-texto)]">{label}</span>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={maxLength}
        rows={rows}
        className="w-full resize-none rounded-md border border-[var(--cf-borde)] px-3 py-1.5"
      />
    </label>
  );
}
