// Núcleo común de las capas internas (entidades y casos de uso): actor, permisos, errores de negocio y
// los tipos que cruzan los puertos. No importa nada: ni el framework web, ni la base de datos, ni el bus.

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

/** Error de una regla de negocio: se devuelve al canal con su código HTTP y su mensaje. */
export class ErrorNegocio extends Error {
  estado: number;
  constructor(mensaje: string, estado = 400) {
    super(mensaje);
    this.estado = estado;
  }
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

export type Evento<D = any> = {
  id: number;
  tipo: string;
  origen: string;
  datos: D;
  actor: Actor | null;
  fecha: string;
};

export type InfoObjeto = { clave: string; bytes: number; fecha: string };
