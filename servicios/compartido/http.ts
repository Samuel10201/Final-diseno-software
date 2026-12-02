// Piezas comunes de los adaptadores de entrada (HTTP) y del cliente REST entre servicios.
import { Hono } from 'hono';
import type { Context } from 'hono';
import { serve } from '@hono/node-server';
import { PUERTOS, urlServicio } from './servicios.ts';
import type { NombreServicio } from './servicios.ts';
import { ACTOR_SISTEMA, ErrorNegocio } from './nucleo.ts';
import type { Actor, Rol } from './nucleo.ts';

export const SECRETO_INTERNO = process.env.INTERNO_SECRETO ?? 'secreto-interno-local';

export function crearApp(nombre: string): Hono {
  const app = new Hono();
  app.get('/salud', (c) => c.json({ servicio: nombre, estado: 'ok', hora: new Date().toISOString() }));
  // Solo se entra por el API Gateway o desde otro microservicio (secreto compartido de la red interna).
  app.use('*', async (c, next) => {
    if (c.req.header('x-interno') !== SECRETO_INTERNO) {
      return c.json({ error: 'Acceso directo no permitido: se entra por el API Gateway' }, 401);
    }
    await next();
  });
  app.onError((error, c) => {
    if (error instanceof ErrorNegocio) return c.json({ error: error.message }, error.estado as 400);
    console.error(`[${nombre}]`, error);
    return c.json({ error: `Error interno en ${nombre}: ${error.message}` }, 500);
  });
  return app;
}

export function actorDe(c: Context): Actor {
  const h = (k: string) => c.req.header(k);
  const numero = (v: string | undefined) => (v ? Number(v) : null);
  return {
    id_usuario: Number(h('x-id-usuario') ?? 0),
    usuario: h('x-usuario') ?? 'sistema',
    nombre: decodeURIComponent(h('x-nombre') ?? 'Sistema'),
    rol: (h('x-rol') ?? 'sistema') as Rol,
    id_cliente: numero(h('x-id-cliente')),
    id_oficina: numero(h('x-id-oficina')),
    ciudad: h('x-ciudad') ? decodeURIComponent(h('x-ciudad')!) : null,
    monto_atribucion: Number(h('x-monto-atribucion') ?? 0),
    canal: h('x-canal') ?? 'web',
    via: h('x-via') ?? null,
    ip: h('x-ip') ?? null,
  };
}

export function cabecerasActor(a: Actor): Record<string, string> {
  const cab: Record<string, string> = {
    'x-id-usuario': String(a.id_usuario),
    'x-usuario': a.usuario,
    'x-nombre': encodeURIComponent(a.nombre),
    'x-rol': a.rol,
    'x-monto-atribucion': String(a.monto_atribucion),
    'x-canal': a.canal,
  };
  if (a.id_cliente !== null) cab['x-id-cliente'] = String(a.id_cliente);
  if (a.id_oficina !== null) cab['x-id-oficina'] = String(a.id_oficina);
  if (a.ciudad) cab['x-ciudad'] = encodeURIComponent(a.ciudad);
  if (a.via) cab['x-via'] = a.via;
  if (a.ip) cab['x-ip'] = a.ip;
  return cab;
}

type OpcionesLlamada = { metodo?: string; cuerpo?: unknown; actor?: Actor; via: string };

/** Cliente REST síncrono entre microservicios (REST/JSON con el secreto interno). */
export async function llamar<T = any>(servicio: NombreServicio, ruta: string, op: OpcionesLlamada): Promise<T> {
  const actor = { ...(op.actor ?? ACTOR_SISTEMA), via: op.via };
  let respuesta: Response;
  try {
    respuesta = await fetch(urlServicio(servicio) + ruta, {
      method: op.metodo ?? 'GET',
      headers: { 'content-type': 'application/json', 'x-interno': SECRETO_INTERNO, ...cabecerasActor(actor) },
      body: op.cuerpo === undefined ? undefined : JSON.stringify(op.cuerpo),
    });
  } catch {
    throw new ErrorNegocio(`El servicio ${servicio} no responde`, 503);
  }
  const datos = (await respuesta.json().catch(() => ({}))) as any;
  if (!respuesta.ok) {
    throw new ErrorNegocio(datos.error ?? `${servicio} respondió ${respuesta.status}`, respuesta.status >= 500 ? 502 : respuesta.status);
  }
  return datos as T;
}

export function iniciarServidor(app: Hono, nombre: NombreServicio): void {
  const puerto = Number(process.env.PUERTO_SERVICIO ?? PUERTOS[nombre]);
  const host = process.env.HOST_SERVICIO ?? '127.0.0.1';
  serve({ fetch: app.fetch, port: puerto, hostname: host });
  console.log(`[${nombre}] escuchando en ${host}:${puerto}`);
}

/** Lee el cuerpo JSON; si no es JSON válido responde 400 en vez de reventar. */
export async function cuerpo<T = any>(c: Context): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    throw new ErrorNegocio('El cuerpo de la petición no es JSON válido');
  }
}
