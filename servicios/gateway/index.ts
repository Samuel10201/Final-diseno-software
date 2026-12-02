// API Gateway (API Management + Cognito en el diseño): único punto de entrada de los canales.
// Valida el JWT, arma el actor, enruta /api/<microservicio>/... y bloquea las rutas internas.
// También sirve el portal web (canal) y expone vistas agregadas: trazabilidad, salud y BI.
import { Hono } from 'hono';
import type { Context } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { getConnInfo } from '@hono/node-server/conninfo';
import { secureHeaders } from 'hono/secure-headers';
import { verify } from 'hono/jwt';
import { SECRETO_INTERNO, cabecerasActor, llamar } from '../compartido/http.ts';
import { ACTOR_SISTEMA } from '../compartido/nucleo.ts';
import type { Actor, Rol } from '../compartido/nucleo.ts';
import { NOMBRES_SERVICIOS, esServicio, urlServicio } from '../compartido/servicios.ts';
import type { NombreServicio } from '../compartido/servicios.ts';
import { sembrarDemo } from './sembrar.ts';

type Entorno = { Variables: { actor: Actor } };
const SECRETO_JWT = process.env.JWT_SECRETO ?? 'jwt-secreto-local';
const PUERTO = Number(process.env.PORT ?? 8080);

const CANALES_CLIENTE = ['web', 'app', 'empresarial'];

function actorDeToken(p: Record<string, any>, canal: string | undefined, ip: string): Actor {
  return {
    id_usuario: Number(p.sub), usuario: p.usuario, nombre: p.nombre, rol: p.rol, id_cliente: p.id_cliente ?? null,
    id_oficina: p.id_oficina ?? null, ciudad: p.ciudad ?? null, monto_atribucion: p.monto_atribucion ?? 0,
    canal: CANALES_CLIENTE.includes(canal ?? '') ? canal! : 'web', via: null, ip,
  };
}

/** IP del cliente: la primera de X-Forwarded-For (detrás del balanceador) o la del socket. */
function ipDe(c: Context): string {
  const reenviada = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  if (reenviada) return reenviada;
  try {
    return getConnInfo(c).remote.address ?? 'desconocida';
  } catch {
    return 'desconocida';
  }
}

/**
 * Límite de peticiones por IP en ventanas de un minuto (en el diseño lo hace AWS WAF).
 * El inicio de sesión tiene un límite menor para frenar la adivinación de claves.
 */
function crearLimitador(maximo: number) {
  const ventanas = new Map<string, { inicio: number; n: number }>();
  setInterval(() => {
    const corte = Date.now() - 60_000;
    for (const [ip, v] of ventanas) if (v.inicio < corte) ventanas.delete(ip);
  }, 60_000).unref();
  return (ip: string): boolean => {
    const ahora = Date.now();
    const v = ventanas.get(ip);
    if (!v || ahora - v.inicio >= 60_000) {
      ventanas.set(ip, { inicio: ahora, n: 1 });
      return true;
    }
    v.n += 1;
    return v.n <= maximo;
  };
}

/** Métricas por microservicio desde que arrancó el gateway (en el diseño: CloudWatch). */
const metricas = new Map<string, { peticiones: number; errores: number; ms_total: number }>();
function medir(servicio: string, estado: number, ms: number): void {
  const m = metricas.get(servicio) ?? { peticiones: 0, errores: 0, ms_total: 0 };
  m.peticiones += 1;
  if (estado >= 500) m.errores += 1;
  m.ms_total += ms;
  metricas.set(servicio, m);
}

/** Reenvía la petición al microservicio con el secreto interno y el actor (nunca las cabeceras del cliente). */
async function reenviar(c: Context, servicio: NombreServicio, ruta: string, actor: Actor | null): Promise<Response> {
  const url = urlServicio(servicio) + ruta + new URL(c.req.url).search;
  const cabeceras: Record<string, string> = { 'x-interno': SECRETO_INTERNO, 'content-type': 'application/json', 'x-ip': ipDe(c) };
  if (actor) Object.assign(cabeceras, cabecerasActor(actor));
  const conCuerpo = !['GET', 'HEAD'].includes(c.req.method);
  const inicio = performance.now();
  try {
    const r = await fetch(url, { method: c.req.method, headers: cabeceras, body: conCuerpo ? await c.req.text() : undefined });
    medir(servicio, r.status, performance.now() - inicio);
    return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') ?? 'application/json' } });
  } catch {
    medir(servicio, 503, performance.now() - inicio);
    return c.json({ error: `El microservicio ${servicio} no está disponible` }, 503);
  }
}

function permitido(c: Context<Entorno>, ...roles: Rol[]): boolean {
  return roles.includes(c.get('actor').rol);
}

export function crearGateway() {
  const app = new Hono<Entorno>();
  app.use('*', secureHeaders());
  app.get('/salud', (c) => c.json({ servicio: 'gateway', estado: 'ok' }));

  const limiteGeneral = crearLimitador(Number(process.env.LIMITE_PETICIONES ?? 600));
  const limiteLogin = crearLimitador(Number(process.env.LIMITE_LOGIN ?? 60));
  app.use('/api/*', async (c, next) => {
    const ip = ipDe(c);
    const permitida = c.req.path.startsWith('/api/auth/') ? limiteLogin(ip) : limiteGeneral(ip);
    if (!permitida) return c.json({ error: 'Demasiadas peticiones desde esta IP: espere un minuto' }, 429);
    await next();
  });

  // Inicio de sesión en dos pasos: clave y luego código de un solo uso (MFA).
  app.post('/api/auth/login', (c) => reenviar(c, 'seguridad-auditoria', '/login', null));
  app.post('/api/auth/mfa', (c) => reenviar(c, 'seguridad-auditoria', '/login/mfa', null));

  // Autenticación: todo /api/* (salvo el login) exige un JWT válido.
  app.use('/api/*', async (c, next) => {
    const auth = c.req.header('authorization') ?? '';
    try {
      const payload = await verify(auth.replace(/^Bearer /, ''), SECRETO_JWT, 'HS256');
      c.set('actor', actorDeToken(payload, c.req.header('x-canal'), ipDe(c)));
    } catch {
      return c.json({ error: 'Sesión inválida o vencida: inicie sesión de nuevo' }, 401);
    }
    await next();
  });

  app.get('/api/sesion', (c) => c.json(c.get('actor')));

  // Salud de cada microservicio (observabilidad: lo consulta el administrador de TI).
  app.get('/api/plataforma/salud', async (c) => {
    const resultados = await Promise.all(NOMBRES_SERVICIOS.map(async (nombre) => {
      const inicio = performance.now();
      try {
        const r = await fetch(urlServicio(nombre) + '/salud', { signal: AbortSignal.timeout(3000) });
        return { servicio: nombre, estado: r.ok ? 'activo' : 'con fallas', latencia_ms: Math.round(performance.now() - inicio) };
      } catch {
        return { servicio: nombre, estado: 'caído', latencia_ms: null };
      }
    }));
    return c.json(resultados);
  });

  app.get('/api/plataforma/metricas', (c) => {
    if (!permitido(c, 'admin_ti')) return c.json({ error: 'Sin permiso' }, 403);
    return c.json(NOMBRES_SERVICIOS.map((s) => {
      const m = metricas.get(s) ?? { peticiones: 0, errores: 0, ms_total: 0 };
      return { servicio: s, peticiones: m.peticiones, errores: m.errores, latencia_promedio_ms: m.peticiones ? Math.round(m.ms_total / m.peticiones) : null };
    }));
  });

  // Trazabilidad de una operación: registrada, validada, contabilizada y auditada (resultado del caso principal).
  app.get('/api/trazabilidad/:id', async (c) => {
    if (!permitido(c, 'auditor', 'director_fin', 'gerente', 'oficial_riesgos')) return c.json({ error: 'Sin permiso de trazabilidad' }, 403);
    const id = Number(c.req.param('id'));
    const actor = c.get('actor');
    try {
      const transaccion = await llamar('operaciones', `/transacciones/${id}`, { actor, via: 'gateway' });
      const [asientos, alertas, auditoria] = await Promise.all([
        llamar('gestion-financiera', `/interno/asientos/transaccion/${id}`, { via: 'gateway' }),
        llamar('riesgos', `/interno/alertas/transaccion/${id}`, { via: 'gateway' }),
        llamar('seguridad-auditoria', `/auditoria?recurso=transaccion:${id}`, { actor: ACTOR_SISTEMA, via: 'gateway' }),
      ]);
      return c.json({
        transaccion, asientos, alertas, auditoria,
        etapas: {
          registrada: true,
          validada: transaccion.estado === 'aplicada',
          contabilizada: asientos.length > 0,
          auditada: auditoria.length > 0,
        },
      });
    } catch (error) {
      const e = error as Error & { estado?: number };
      return c.json({ error: e.message }, (e.estado ?? 500) as 404);
    }
  });

  // Tablero de BI: estadísticas de cada dominio (los dashboards del diseño).
  app.get('/api/bi/resumen', async (c) => {
    if (!permitido(c, 'gerente', 'director_fin', 'oficial_riesgos', 'admin_ti')) return c.json({ error: 'Sin permiso para el tablero' }, 403);
    const partes = await Promise.all(NOMBRES_SERVICIOS.filter((n) => n !== 'seguridad-auditoria').map(async (n) => {
      try {
        return [n, await llamar(n, '/estadisticas', { via: 'gateway' })];
      } catch (error) {
        return [n, { error: (error as Error).message }];
      }
    }));
    return c.json(Object.fromEntries(partes));
  });

  // Enrutamiento a los microservicios.
  app.all('/api/:servicio/*', async (c) => {
    const servicio = c.req.param('servicio');
    if (!esServicio(servicio)) return c.json({ error: `No existe el servicio ${servicio}` }, 404);
    const ruta = c.req.path.slice(`/api/${servicio}`.length) || '/';
    if (ruta.startsWith('/interno')) return c.json({ error: 'Ruta interna: no se expone en el API Gateway' }, 403);
    return reenviar(c, servicio, ruta, c.get('actor'));
  });
  app.all('/api/*', (c) => c.json({ error: 'Ruta no encontrada' }, 404));

  // Canal web: portal React compilado (web/dist), con respaldo a index.html para las rutas del SPA.
  app.use('/*', serveStatic({ root: './web/dist' }));
  app.get('*', serveStatic({ path: './web/dist/index.html' }));
  return app;
}

async function esperarServicios(): Promise<void> {
  for (const nombre of NOMBRES_SERVICIOS) {
    for (let intento = 0; ; intento++) {
      try {
        if ((await fetch(urlServicio(nombre) + '/salud')).ok) break;
      } catch { /* aún no arranca */ }
      if (intento === 60) throw new Error(`El microservicio ${nombre} no respondió en 60 s`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

export async function iniciar(): Promise<void> {
  serve({ fetch: crearGateway().fetch, port: PUERTO, hostname: '::' }); // IPv6 + IPv4 (localhost puede resolver a ::1)
  console.log(`[gateway] escuchando en http://localhost:${PUERTO}`);
  await esperarServicios();
  if (process.env.SEMBRAR !== '0') {
    sembrarDemo(`http://127.0.0.1:${PUERTO}`).catch((e) => console.error('[sembrar] los datos de demostración quedaron incompletos:', e.message));
  }
}
