// Capa de casos de uso de Seguridad y auditoría:
// UC-015 Gestionar identidades y accesos · UC-019 Gestionar auditoría y trazabilidad.
// Depende solo de puertos (interfaces); los adaptadores se inyectan en index.ts.
import type { Actor } from '../compartido/http.ts';
import { ErrorNegocio, exigirRol } from '../compartido/http.ts';
import type { Evento } from '../compartido/bus-eventos.ts';
import type { RegistroAuditoria, Usuario, EstadoUsuario } from './dominio.ts';
import {
  HASH_INICIAL, MAX_INTENTOS, claveCorrecta, nuevoUsuario, publico, recursoDe, sellar, verificarCadena,
} from './dominio.ts';

// ---- puertos de salida
export interface RepositorioUsuarios {
  obtener(id: string): Promise<Usuario | null>;
  guardar(u: Usuario): Promise<void>;
  listar(): Promise<Usuario[]>;
}
export interface RepositorioAuditoria {
  ultimo(): Promise<RegistroAuditoria | null>;
  agregar(r: RegistroAuditoria): Promise<void>;
  recientes(limite: number, filtro: Partial<RegistroAuditoria>): Promise<RegistroAuditoria[]>;
  todos(): Promise<RegistroAuditoria[]>;
}
export interface EmisorTokens {
  firmar(u: Usuario): Promise<string>;
}
export type Publicar = (tipo: string, datos: unknown, actor: Actor | null) => Promise<number>;

export function crearCasosSeguridad(dep: {
  usuarios: RepositorioUsuarios; auditoria: RepositorioAuditoria; tokens: EmisorTokens; publicar: Publicar;
}) {
  const { usuarios, auditoria, tokens, publicar } = dep;

  async function buscarUsuario(id: string): Promise<Usuario> {
    const u = await usuarios.obtener(id);
    if (!u) throw new ErrorNegocio(`No existe el usuario ${id}`, 404);
    return u;
  }

  return {
    async iniciarSesion(idUsuario: string, clave: string) {
      const u = await usuarios.obtener(idUsuario ?? '');
      if (!u) throw new ErrorNegocio('Usuario o clave incorrectos', 401);
      if (u.estado === 'bloqueado') throw new ErrorNegocio('Usuario bloqueado: contacte al oficial de seguridad', 423);
      if (!claveCorrecta(clave ?? '', u.clave_hash)) {
        u.intentos_fallidos += 1;
        if (u.intentos_fallidos >= MAX_INTENTOS) {
          u.estado = 'bloqueado';
          await publicar('usuario.bloqueado', { id_usuario: u.id_usuario, motivo: 'intentos fallidos' }, null);
        }
        await usuarios.guardar(u);
        throw new ErrorNegocio('Usuario o clave incorrectos', 401);
      }
      u.intentos_fallidos = 0;
      await usuarios.guardar(u);
      await publicar('sesion.iniciada', { id_usuario: u.id_usuario, rol: u.rol }, null);
      return { token: await tokens.firmar(u), usuario: publico(u) };
    },

    async listarUsuarios(actor: Actor) {
      exigirRol(actor, 'oficial_seguridad', 'admin_ti');
      return (await usuarios.listar()).map(publico);
    },

    async crearUsuario(actor: Actor, datos: Parameters<typeof nuevoUsuario>[0]) {
      exigirRol(actor, 'oficial_seguridad');
      if (await usuarios.obtener(datos.id_usuario)) throw new ErrorNegocio('Ese usuario ya existe', 409);
      const u = nuevoUsuario(datos);
      await usuarios.guardar(u);
      await publicar('usuario.creado', { id_usuario: u.id_usuario, rol: u.rol }, actor);
      return publico(u);
    },

    async cambiarEstado(actor: Actor, id: string, estado: EstadoUsuario) {
      exigirRol(actor, 'oficial_seguridad');
      if (estado !== 'activo' && estado !== 'bloqueado') throw new ErrorNegocio('Estado inválido');
      if (id === actor.id_usuario) throw new ErrorNegocio('No puede cambiar el estado de su propio usuario');
      const u = await buscarUsuario(id);
      u.estado = estado;
      u.intentos_fallidos = 0;
      await usuarios.guardar(u);
      await publicar(estado === 'bloqueado' ? 'usuario.bloqueado' : 'usuario.desbloqueado', { id_usuario: id }, actor);
      return publico(u);
    },

    /** Consumidor del bus: todo evento de dominio queda en el registro inmutable. */
    async registrarEvento(e: Evento) {
      const anterior = await auditoria.ultimo();
      if (anterior && anterior.id_evento >= e.id) return; // ya registrado (idempotencia)
      const registro = sellar({
        id_evento: e.id,
        id_usuario: e.actor?.id_usuario ?? (e.datos?.id_usuario as string) ?? 'sistema',
        rol: e.actor?.rol ?? (e.datos?.rol as string) ?? 'sistema',
        accion: e.tipo,
        recurso: recursoDe(e.tipo, e.datos),
        origen: e.origen,
        detalle: e.datos,
        fecha: new Date(e.fecha).toISOString(),
        hash_anterior: anterior?.hash ?? HASH_INICIAL,
      });
      await auditoria.agregar(registro);
    },

    async consultarAuditoria(actor: Actor, filtro: { recurso?: string; id_usuario?: string; limite?: number }) {
      exigirRol(actor, 'auditor', 'oficial_seguridad');
      const f: Partial<RegistroAuditoria> = {};
      if (filtro.recurso) f.recurso = filtro.recurso;
      if (filtro.id_usuario) f.id_usuario = filtro.id_usuario;
      return auditoria.recientes(Math.min(filtro.limite ?? 200, 1000), f);
    },

    async verificarIntegridad(actor: Actor) {
      exigirRol(actor, 'auditor', 'oficial_seguridad');
      return verificarCadena(await auditoria.todos());
    },
  };
}
