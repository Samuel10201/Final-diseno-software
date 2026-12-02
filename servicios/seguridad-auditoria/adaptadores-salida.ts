// Adaptadores de salida de Seguridad y auditoría: colecciones NoSQL (usuario, registro_auditoria)
// y emisor de JWT (Cognito / OIDC en el diseño).
import { sign } from 'hono/jwt';
import type { Bd } from '../compartido/bd.ts';
import { crearColeccion } from '../compartido/documentos.ts';
import type { EmisorTokens, RepositorioAuditoria, RepositorioUsuarios } from './casos-uso.ts';
import type { RegistroAuditoria, Usuario } from './dominio.ts';

export const ESQUEMA = 'seguridad';

export function crearAdaptadores(bd: Bd) {
  const usuario = crearColeccion(bd, ESQUEMA, 'usuario');
  const registro = crearColeccion(bd, ESQUEMA, 'registro_auditoria');

  const ddl = `CREATE SCHEMA IF NOT EXISTS ${ESQUEMA}; ${usuario.ddl} ${registro.ddl}`;

  // usuario: pk = id_usuario, sk = 'perfil'
  const usuarios: RepositorioUsuarios = {
    obtener: (id) => usuario.obtener<Usuario>(id, 'perfil'),
    guardar: (u) => usuario.poner(u.id_usuario, 'perfil', u),
    listar: async () => (await usuario.escanear<Usuario>()).sort((a, b) => a.id_usuario.localeCompare(b.id_usuario)),
  };

  // registro_auditoria: pk = id_usuario, sk = fecha#id_evento (como en el modelo de datos)
  const auditoria: RepositorioAuditoria = {
    ultimo: () => registro.ultimo<RegistroAuditoria>(),
    agregar: (r) => registro.poner(r.id_usuario, `${r.fecha}#${String(r.id_evento).padStart(10, '0')}`, r),
    recientes: (limite, filtro) => registro.escanear<RegistroAuditoria>(filtro, limite),
    todos: () => registro.enOrden<RegistroAuditoria>(),
  };

  const secreto = process.env.JWT_SECRETO ?? 'jwt-secreto-local';
  const tokens: EmisorTokens = {
    firmar: (u) => sign({
      sub: u.id_usuario,
      nombre: u.nombre,
      rol: u.rol,
      id_cliente: u.id_cliente,
      id_oficina: u.id_oficina,
      ciudad: u.ciudad,
      monto_atribucion: u.monto_atribucion,
      exp: Math.floor(Date.now() / 1000) + 8 * 3600,
    }, secreto, 'HS256'),
  };

  return { ddl, usuarios, auditoria, tokens, contarUsuarios: () => usuario.contar() };
}
