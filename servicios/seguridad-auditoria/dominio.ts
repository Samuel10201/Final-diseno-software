// Capa de entidades de Seguridad y auditoría: Rol, Usuario, RegistroAuditoria.
// Reglas puras, sin base de datos ni HTTP.
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Rol } from '../compartido/nucleo.ts';
import { ErrorNegocio } from '../compartido/nucleo.ts';

export type EstadoUsuario = 'activo' | 'bloqueado';

export type Usuario = {
  id_usuario: number; // pk de la colección usuario
  usuario: string; // login
  nombre: string;
  rol: Rol;
  id_oficina: number | null;
  ciudad: string | null;
  monto_atribucion: number;
  permisos: string[];
  estado: EstadoUsuario;
  id_cliente: number | null;
  clave_hash: string;
  intentos_fallidos: number;
};

export type UsuarioPublico = Omit<Usuario, 'clave_hash' | 'intentos_fallidos'>;

export const ROLES: Rol[] = [
  'cliente', 'asesor', 'cajero', 'analista', 'gerente', 'director_fin',
  'oficial_riesgos', 'oficial_seguridad', 'auditor', 'admin_ti',
];

/** Permisos por rol (RBAC). El API Gateway solo autentica; cada servicio autoriza con el rol. */
export const PERMISOS_POR_ROL: Record<string, string[]> = {
  cliente: ['productos:propios', 'transferir', 'pagar', 'solicitar_credito'],
  asesor: ['clientes:gestionar', 'kyc', 'abrir_productos'],
  cajero: ['caja:depositos', 'caja:retiros', 'pagar'],
  analista: ['creditos:evaluar', 'creditos:aprobar_hasta_atribucion', 'cartera'],
  gerente: ['creditos:aprobar_hasta_atribucion', 'creditos:desembolsar', 'tablero', 'clientes:gestionar'],
  director_fin: ['contabilidad', 'tesoreria', 'presupuesto', 'conciliacion', 'tablero'],
  oficial_riesgos: ['riesgos:alertas', 'riesgos:calificaciones', 'cartera'],
  oficial_seguridad: ['usuarios:gestionar', 'auditoria:consultar'],
  auditor: ['auditoria:consultar', 'trazabilidad'],
  admin_ti: ['plataforma', 'usuarios:consultar'],
};

export const MAX_INTENTOS = 5;

export function cifrarClave(clave: string): string {
  const sal = randomBytes(16).toString('hex');
  return `${sal}:${scryptSync(clave, sal, 32).toString('hex')}`;
}

export function claveCorrecta(clave: string, guardado: string): boolean {
  const [sal, hash] = guardado.split(':');
  const calculado = scryptSync(clave, sal, 32);
  return timingSafeEqual(calculado, Buffer.from(hash, 'hex'));
}

export function nuevoUsuario(d: {
  id_usuario: number; usuario: string; nombre: string; rol: Rol; clave: string; id_oficina?: number | null;
  ciudad?: string | null; monto_atribucion?: number; id_cliente?: number | null;
}): Usuario {
  if (!/^[a-z0-9._-]{4,40}$/.test(d.usuario ?? '')) {
    throw new ErrorNegocio('El usuario debe tener de 4 a 40 caracteres: minúsculas, números, punto o guion');
  }
  if (!ROLES.includes(d.rol)) throw new ErrorNegocio(`Rol desconocido: ${d.rol}`);
  if (!d.nombre?.trim()) throw new ErrorNegocio('El nombre es obligatorio');
  if ((d.clave ?? '').length < 6) throw new ErrorNegocio('La clave debe tener al menos 6 caracteres');
  if (d.rol === 'cliente' && !d.id_cliente) throw new ErrorNegocio('Un usuario cliente debe estar asociado a un cliente');
  return {
    id_usuario: d.id_usuario,
    usuario: d.usuario,
    nombre: d.nombre.trim(),
    rol: d.rol,
    id_oficina: d.id_oficina ?? null,
    ciudad: d.ciudad ?? null,
    monto_atribucion: d.monto_atribucion ?? 0,
    permisos: PERMISOS_POR_ROL[d.rol] ?? [],
    estado: 'activo',
    id_cliente: d.id_cliente ?? null,
    clave_hash: cifrarClave(d.clave),
    intentos_fallidos: 0,
  };
}

export function publico(u: Usuario): UsuarioPublico {
  const { clave_hash: _c, intentos_fallidos: _i, ...resto } = u;
  return resto;
}

// ---------------------------------------------------------------- auditoría inmutable
export type RegistroAuditoria = {
  id_evento: number;
  id_usuario: number;
  usuario: string;
  rol: string;
  accion: string;
  recurso: string;
  origen: string;
  detalle: unknown;
  ip: string | null;
  fecha: string;
  hash_anterior: string;
  hash: string;
};

export const HASH_INICIAL = '0'.repeat(64);

/** Cada registro guarda el hash del anterior: alterar uno rompe todos los siguientes. */
export function sellar(r: Omit<RegistroAuditoria, 'hash'>): RegistroAuditoria {
  const contenido = JSON.stringify([r.id_evento, r.id_usuario, r.usuario, r.rol, r.accion, r.recurso, r.origen, r.detalle, r.ip ?? null, r.fecha, r.hash_anterior]);
  return { ...r, hash: createHash('sha256').update(contenido).digest('hex') };
}

export function verificarCadena(registros: RegistroAuditoria[]) {
  let anterior = HASH_INICIAL;
  for (const r of registros) {
    const esperado = sellar({ ...r, hash_anterior: anterior }).hash;
    if (r.hash_anterior !== anterior || r.hash !== esperado) {
      return { integra: false, revisados: registros.length, primer_fallo: r.id_evento };
    }
    anterior = r.hash;
  }
  return { integra: true, revisados: registros.length, primer_fallo: null };
}

/** Recurso afectado por un evento de dominio (lo que el auditor busca). */
export function recursoDe(tipo: string, datos: any): string {
  if (datos?.id_transaccion) return `transaccion:${datos.id_transaccion}`;
  if (datos?.id_credito) return `credito:${datos.id_credito}`;
  if (datos?.id_solicitud) return `solicitud:${datos.id_solicitud}`;
  if (datos?.id_cuenta) return `cuenta:${datos.id_cuenta}`;
  if (datos?.id_cdt) return `cdt:${datos.id_cdt}`;
  if (datos?.id_cliente) return `cliente:${datos.id_cliente}`;
  if (datos?.id_usuario) return `usuario:${datos.id_usuario}`;
  if (datos?.id_conciliacion) return `conciliacion:${datos.id_conciliacion}`;
  return tipo.split('.')[0];
}

// ---------------------------------------------------------------- segundo factor (MFA)
export const MFA_VIGENCIA_MS = 5 * 60_000;
export const MFA_MAX_INTENTOS = 3;

export type DesafioMfa = { id_desafio: string; id_usuario: number; codigo_hash: string; expira: number; intentos: number };

const hashCodigo = (codigo: string) => createHash('sha256').update(codigo).digest('hex');

/** Código de un solo uso de 6 dígitos (en producción lo envía Cognito por SMS o correo). */
export function nuevoDesafio(idUsuario: number): { desafio: DesafioMfa; codigo: string } {
  const codigo = String(randomInt(0, 1_000_000)).padStart(6, '0');
  return {
    codigo,
    desafio: { id_desafio: randomBytes(16).toString('hex'), id_usuario: idUsuario, codigo_hash: hashCodigo(codigo), expira: Date.now() + MFA_VIGENCIA_MS, intentos: 0 },
  };
}

export function codigoCorrecto(d: DesafioMfa, codigo: string): boolean {
  return timingSafeEqual(Buffer.from(d.codigo_hash, 'hex'), Buffer.from(hashCodigo(String(codigo ?? '')), 'hex'));
}
