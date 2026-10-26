// Prueba de carga RNF09/RNF10/RNF14 (ver ticket prueba-carga-rnf10). Dos
// escenarios de VUs sobre la app en producción (next build + next start):
// - navegacion: 40 soportes/admins (sesión NextAuth real) navegando tickets,
//   tablero, detalle, mapa, estadísticas y comentarios.
// - escritorio: 10 credenciales de escritorio creando y comentando reportes.
// El perfil (PROFILE=sostenida|pico|smoke) decide rampa/meseta/pico; lo elige
// run.mjs vía `-e PROFILE=...`.
import http from 'k6/http';
import { check, sleep } from 'k6';
import exec from 'k6/execution';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000';
const DATA = JSON.parse(open(__ENV.CREDENTIALS_FILE));
const PROFILE = __ENV.PROFILE || 'smoke';

function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const PROFILES = {
  smoke: {
    navegacion: [{ duration: '5s', target: 2 }, { duration: '10s', target: 2 }, { duration: '5s', target: 0 }],
    escritorio: [{ duration: '5s', target: 1 }, { duration: '10s', target: 1 }, { duration: '5s', target: 0 }],
  },
  sostenida: {
    navegacion: [{ duration: '60s', target: 40 }, { duration: '300s', target: 40 }, { duration: '30s', target: 0 }],
    escritorio: [{ duration: '60s', target: 10 }, { duration: '300s', target: 10 }, { duration: '30s', target: 0 }],
  },
  pico: {
    navegacion: [{ duration: '20s', target: 80 }, { duration: '60s', target: 80 }, { duration: '20s', target: 0 }],
    escritorio: [{ duration: '20s', target: 20 }, { duration: '60s', target: 20 }, { duration: '20s', target: 0 }],
  },
};

export const options = {
  scenarios: {
    navegacion: {
      executor: 'ramping-vus',
      exec: 'navegacion',
      startVUs: 0,
      stages: PROFILES[PROFILE].navegacion,
      gracefulRampDown: '10s',
    },
    escritorio: {
      executor: 'ramping-vus',
      exec: 'escritorio',
      startVUs: 0,
      stages: PROFILES[PROFILE].escritorio,
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    // RNF14: operaciones frecuentes < 3s en p95. Se etiquetan por endpoint y
    // se revisan individualmente en el informe; el umbral agregado aquí es
    // la señal gruesa durante la corrida.
    'http_req_duration{tipo:frecuente}': ['p(95)<3000'],
    'http_req_duration{tipo:mapa}': ['p(95)<3000'], // RNF09
    http_req_failed: ['rate<0.05'],
  },
};

// --- estado por VU (persiste entre iteraciones de la misma VU en k6) -------
// Importante: el jar de cookies AUTOMÁTICO de k6 no sobrevive entre
// iteraciones de una misma VU (se confirmó con una repro aislada); hay que
// guardar explícitamente el jar devuelto por `http.cookieJar()` y pasarlo en
// cada request, o la sesión NextAuth se "pierde" a partir de la 2a iteración.
let webSession = null;
let webJar = null;
let escritorioSession = null;

function loginWeb(user) {
  webJar = http.cookieJar();
  const csrfRes = http.get(`${BASE_URL}/api/auth/csrf`, { jar: webJar, tags: { tipo: 'auth' } });
  const csrfToken = csrfRes.json('csrfToken');
  const callbackRes = http.post(
    `${BASE_URL}/api/auth/callback/credentials`,
    { csrfToken, email: user.email, password: DATA.password, callbackUrl: `${BASE_URL}/inicio`, json: 'true' },
    { jar: webJar, tags: { tipo: 'auth' }, redirects: 0 },
  );
  check(callbackRes, { 'login web ok': (r) => r.status === 200 || r.status === 302 });
  return true;
}

function loginDesktop(username) {
  const res = http.post(
    `${BASE_URL}/api/auth/login-desktop`,
    JSON.stringify({ username, password: DATA.password }),
    { headers: { 'Content-Type': 'application/json', 'Idempotency-Key': uuidv4() }, tags: { tipo: 'auth' } },
  );
  check(res, { 'login desktop ok': (r) => r.status === 200 });
  if (res.status !== 200) return null;
  return res.json('data.session.accessToken') || res.json('session.accessToken');
}

export function navegacion() {
  const vuId = exec.vu.idInTest;
  const user = DATA.webUsers[(vuId - 1) % DATA.webUsers.length];

  if (!webSession) {
    loginWeb(user);
    webSession = true;
  }

  const tablero = http.get(`${BASE_URL}/api/tickets/tablero`, { jar: webJar, tags: { tipo: 'frecuente', endpoint: 'tablero' } });
  check(tablero, { 'tablero 200': (r) => r.status === 200 });

  // Se elige una tarjeta al azar entre TODAS las columnas (no siempre la
  // primera): si todas las VUs abrieran siempre el mismo ticket se generaría
  // una contienda artificial sobre su `version` (CAS) que ningún usuario real
  // produciría, e inflaría los 409/500 de concurrencia sin decir nada de
  // RNF14. Solo se consideran tarjetas con `puedeAbrir: true`: un usuario
  // real nunca intenta abrir una que el tablero ya le muestra sin permiso,
  // así que incluirlas solo generaría 403 legítimos que inflan el umbral.
  let ticketId = null;
  try {
    const columnas = tablero.json('data.columnas') || [];
    const todas = columnas.flatMap((columna) => columna.tarjetas || []).filter((tarjeta) => tarjeta.puedeAbrir);
    if (todas.length) ticketId = todas[Math.floor(Math.random() * todas.length)].id;
  } catch { /* estructura inesperada: se reporta como miss, no como fallo duro */ }

  if (ticketId) {
    const detalle = http.get(`${BASE_URL}/api/tickets/${ticketId}`, { jar: webJar, tags: { tipo: 'frecuente', endpoint: 'ticket_detalle' } });
    check(detalle, { 'detalle 200': (r) => r.status === 200 });

    if (Math.random() < 0.3) {
      const comentario = http.post(
        `${BASE_URL}/api/tickets/${ticketId}/comentarios`,
        JSON.stringify({ mensaje: `Comentario de carga ${uuidv4()}` }),
        {
          jar: webJar,
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': uuidv4() },
          tags: { tipo: 'frecuente', endpoint: 'comentario' },
          // El 409 por colisión de CAS es un resultado esperado (ver el check
          // de abajo): sin esto, k6 lo cuenta igual como fallo en el umbral
          // agregado `http_req_failed`, que no sabe de checks.
          responseCallback: http.expectedStatuses(201, 409),
        },
      );
      check(comentario, { 'comentario 2xx|409': (r) => r.status === 201 || r.status === 409 });
    }
  }

  const laboratorioId = DATA.laboratorios[Math.floor(Math.random() * DATA.laboratorios.length)];
  const mapa = http.get(`${BASE_URL}/api/laboratorios/${laboratorioId}`, { jar: webJar, tags: { tipo: 'mapa', endpoint: 'laboratorio_detalle' } });
  check(mapa, { 'mapa 200': (r) => r.status === 200 });

  const stats = http.get(`${BASE_URL}/api/estadisticas/dashboard`, { jar: webJar, tags: { tipo: 'frecuente', endpoint: 'estadisticas' } });
  check(stats, { 'estadisticas 200': (r) => r.status === 200 });

  sleep(Math.random() * 2 + 1);
}

export function escritorio() {
  const vuId = exec.vu.idInTest;
  const username = DATA.desktopCredentials[(vuId - 1) % DATA.desktopCredentials.length];

  if (!escritorioSession) {
    const token = loginDesktop(username);
    escritorioSession = token ? { token } : null;
  }
  if (!escritorioSession) { sleep(5); return; }

  const headers = { Authorization: `Bearer ${escritorioSession.token}` };

  const misEquipos = http.get(`${BASE_URL}/api/equipos_api`, { headers, tags: { tipo: 'frecuente', endpoint: 'equipos_propios' } });
  check(misEquipos, { 'equipos propios 200': (r) => r.status === 200 });

  let disponible = null;
  try {
    const lista = misEquipos.json('data') || misEquipos.json() || [];
    disponible = (Array.isArray(lista) ? lista : []).find((eq) => eq.estadoTecnico === 'OK');
  } catch { /* se trata como "sin equipo disponible" */ }

  if (disponible) {
    const crear = http.post(
      `${BASE_URL}/api/tickets`,
      JSON.stringify({ tipo: 'FALLA', equipos: [{ equipoId: disponible.id, descripcion: 'Falla generada por la prueba de carga' }] }),
      {
        headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': uuidv4() },
        tags: { tipo: 'frecuente', endpoint: 'ticket_crear' },
        responseCallback: http.expectedStatuses(201, 409),
      },
    );
    check(crear, { 'crear ticket 201|409': (r) => r.status === 201 || r.status === 409 });
  } else {
    const misTickets = http.get(`${BASE_URL}/api/tickets`, { headers, tags: { tipo: 'frecuente', endpoint: 'mis_tickets' } });
    check(misTickets, { 'mis tickets 200': (r) => r.status === 200 });
    try {
      const propios = misTickets.json('data') || misTickets.json() || [];
      const propio = (Array.isArray(propios) ? propios : []).find((t) => t.estado !== 'CERRADO' && t.estado !== 'CANCELADO');
      if (propio) {
        const editar = http.post(
          `${BASE_URL}/api/tickets/${propio.id}/comentarios`,
          JSON.stringify({ mensaje: `Seguimiento de carga ${uuidv4()}` }),
          {
            headers: { ...headers, 'Content-Type': 'application/json', 'Idempotency-Key': uuidv4() },
            tags: { tipo: 'frecuente', endpoint: 'comentario_escritorio' },
            responseCallback: http.expectedStatuses(201, 409),
          },
        );
        check(editar, { 'editar/comentar 2xx|409': (r) => r.status === 201 || r.status === 409 });
      }
    } catch { /* sin tickets propios todavía */ }
  }

  sleep(Math.random() * 10 + 10);
}
