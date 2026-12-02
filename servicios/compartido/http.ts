// Piezas comunes de los adaptadores de entrada (HTTP) y del cliente REST entre servicios.
import { Hono } from 'hono';
import type { Context } from 'hono';
import { serve } from '@hono/node-server';
import { PUERTOS, urlServicio } from './servicios.ts';
import type { NombreServicio } from './servicios.ts';

export type Rol =
  | 'cliente' | 'asesor' | 'cajero' | 'analista' | 'gerente' | 'director_fin'
  | 'oficial_riesgos' | 'oficial_seguridad' | 'auditor' | 'admin_ti' | 'sistema';

/** Quién hace la operación. Lo arma el API Gateway desde el JWT; entre servicios viaja en cabeceras. */
export type Actor = {
  id_usuario: number; // id numérico del usuario (como en el modelo relacional)
  usuario: string; // login
  nombre: string;
  rol: Rol;
  id_cliente: number | null;
  id_oficina: number | null;
  ciudad: string | null;
  monto_atribucion: number;
  canal: string;
  via: string | null; // servicio que hace la llamada interna (null = viene del gateway)
  ip: string | null; // IP de origen, la registra la auditoría
};

export const ACTOR_SISTEMA: Actor = {
  id_usuario: 0, usuario: 'sistema', nombre: 'Sistema', rol: 'sistema', id_cliente: null, id_oficina: null,
  ciudad: null, monto_atribucion: 0, canal: 'sistema', via: 'sistema', ip: null,
};

export const SECRETO_INTERNO = process.env.INTERNO_SECRETO ?? 'secreto-interno-local';

/** Error de una regla de negocio: se devuelve al canal con su código HTTP y su mensaje. */
export class ErrorNegocio extends Error {
  estado: number;
  constructor(mensaje: string, estado = 400) {
    super(mensaje);
    this.estado = estado;
  }
}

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

export function exigirRol(actor: Actor, ...roles: Rol[]): void {
  if (actor.rol === 'sistema' || roles.includes(actor.rol)) return;
  throw new ErrorNegocio(`El rol "${actor.rol}" no tiene permiso para esta operación`, 403);
}

/** Operaciones que solo otro microservicio puede pedir (p. ej. aplicar un movimiento a una cuenta). */
export function exigirInterno(actor: Actor): void {
  if (!actor.via) throw new ErrorNegocio('Operación interna: solo la invoca otro microservicio', 403);
}

/** Un cliente solo ve y opera sus propios productos. */
export function exigirTitular(actor: Actor, idCliente: number): void {
  if (actor.rol === 'cliente' && actor.id_cliente !== idCliente) {
    throw new ErrorNegocio('El producto no pertenece al cliente autenticado', 403);
  }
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
