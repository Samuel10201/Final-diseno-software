// Adaptadores de salida de Seguridad y auditoría: colecciones NoSQL (usuario, registro_auditoria,
// desafio_mfa) y emisor de JWT (Cognito / OIDC en el diseño).
import { sign } from 'hono/jwt';
import type { Bd } from '../compartido/bd.ts';
import { crearColeccion } from '../compartido/documentos.ts';
import type { EmisorTokens, RepositorioAuditoria, RepositorioDesafios, RepositorioUsuarios } from './casos-uso.ts';
import type { DesafioMfa, RegistroAuditoria, Usuario } from './dominio.ts';
import type { Almacen } from '../compartido/almacen.ts';
import { BUCKET_RESPALDOS } from '../compartido/respaldo.ts';
import { llamar } from '../compartido/http.ts';
import { NOMBRES_SERVICIOS } from '../compartido/servicios.ts';
import type { NombreServicio } from '../compartido/servicios.ts';
import type { Manifiesto, Manifiestos, Microservicios, MonitorBus } from './casos-plataforma.ts';

export const ESQUEMA = 'seguridad';

export function crearAdaptadores(bd: Bd) {
  const usuario = crearColeccion(bd, ESQUEMA, 'usuario');
  const registro = crearColeccion(bd, ESQUEMA, 'registro_auditoria');
  const desafio = crearColeccion(bd, ESQUEMA, 'desafio_mfa');

  const ddl = `CREATE SCHEMA IF NOT EXISTS ${ESQUEMA}; ${usuario.ddl} ${registro.ddl} ${desafio.ddl}`;

  // usuario: pk = id_usuario, sk = 'perfil'
  const usuarios: RepositorioUsuarios = {
    obtener: (id) => usuario.obtener<Usuario>(String(id), 'perfil'),
    porLogin: async (login) => (await usuario.escanear<Usuario>({ usuario: login }, 1))[0] ?? null,
    siguienteId: async () => (await usuario.escanear<Usuario>()).reduce((m, u) => Math.max(m, u.id_usuario), 0) + 1,
    guardar: (u) => usuario.poner(String(u.id_usuario), 'perfil', u),
    listar: async () => (await usuario.escanear<Usuario>()).sort((a, b) => a.id_usuario - b.id_usuario),
  };

  const desafios: RepositorioDesafios = {
    guardar: (d) => desafio.poner(d.id_desafio, 'mfa', d),
    obtener: (id) => desafio.obtener<DesafioMfa>(id, 'mfa'),
    borrar: (id) => desafio.borrar(id, 'mfa'),
  };

  // registro_auditoria: pk = id_usuario, sk = fecha#id_evento (como en el modelo de datos)
  const auditoria: RepositorioAuditoria = {
    ultimo: () => registro.ultimo<RegistroAuditoria>(),
    agregar: (r) => registro.poner(String(r.id_usuario), `${r.fecha}#${String(r.id_evento).padStart(10, '0')}`, r),
    recientes: (limite, filtro) => registro.escanear<RegistroAuditoria>(filtro, limite),
    todos: () => registro.enOrden<RegistroAuditoria>(),
  };

  const secreto = process.env.JWT_SECRETO ?? 'jwt-secreto-local';
  const tokens: EmisorTokens = {
    firmar: (u) => sign({
      sub: String(u.id_usuario),
      usuario: u.usuario,
      nombre: u.nombre,
      rol: u.rol,
      id_cliente: u.id_cliente,
      id_oficina: u.id_oficina,
      ciudad: u.ciudad,
      monto_atribucion: u.monto_atribucion,
      amr: ['pwd', 'otp'], // métodos de autenticación usados (clave + código)
      exp: Math.floor(Date.now() / 1000) + 8 * 3600,
    }, secreto, 'HS256'),
  };

  return { ddl, usuarios, desafios, auditoria, tokens, contarUsuarios: () => usuario.contar() };
}

// ---------------------------------------------------------------- plataforma (UC-016 / UC-017)
export function crearAdaptadoresPlataforma(bd: Bd, almacen: Almacen) {
  const servicios: Microservicios = {
    nombres: () => NOMBRES_SERVICIOS,
    respaldar: async (s, id, actor) =>
      ({ ...(await llamar(s as NombreServicio, `/interno/respaldos/${id}`, { metodo: 'POST', actor, via: 'seguridad-auditoria' })), servicio: s }),
    restaurar: async (s, id, actor) =>
      ({ ...(await llamar(s as NombreServicio, `/interno/restauraciones/${id}`, { metodo: 'POST', actor, via: 'seguridad-auditoria' })), servicio: s }),
  };
  // El manifiesto de cada respaldo queda junto a sus copias, en el bucket de respaldos (no se restaura con ellas).
  const manifiestos: Manifiestos = {
    guardar: async (m) => {
      await almacen.poner(BUCKET_RESPALDOS, `${m.id}/manifiesto.json`, m);
    },
    obtener: (id) => almacen.obtener<Manifiesto>(BUCKET_RESPALDOS, `${id}/manifiesto.json`),
    listar: async () => {
      const claves = (await almacen.listar(BUCKET_RESPALDOS)).filter((o) => o.clave.endsWith('/manifiesto.json'));
      const lista = await Promise.all(claves.map((o) => almacen.obtener<Manifiesto>(BUCKET_RESPALDOS, o.clave)));
      return lista.filter((m): m is Manifiesto => !!m);
    },
  };
  const bus: MonitorBus = {
    consumidores: () => bd.consulta(
      `SELECT o.grupo, o.ultimo_id, GREATEST((SELECT COALESCE(max(id), 0) FROM bus.evento) - o.ultimo_id, 0)::int AS pendientes
       FROM bus.offset_consumidor o ORDER BY o.grupo`),
    ultimoEvento: async () => (await bd.uno<{ id: number }>('SELECT COALESCE(max(id), 0)::int AS id FROM bus.evento'))!.id,
  };
  return { servicios, manifiestos, bus };
}
