// Capa de casos de uso de Seguridad y auditoría:
// UC-015 Gestionar identidades y accesos · UC-019 Gestionar auditoría y trazabilidad.
// Depende solo de puertos (interfaces); los adaptadores se inyectan en index.ts.
import type { Actor } from '../compartido/http.ts';
import { ErrorNegocio, exigirRol } from '../compartido/http.ts';
import type { Evento } from '../compartido/bus-eventos.ts';
import type { DesafioMfa, RegistroAuditoria, Usuario, EstadoUsuario } from './dominio.ts';
import {
  HASH_INICIAL, MAX_INTENTOS, MFA_MAX_INTENTOS, claveCorrecta, codigoCorrecto, nuevoDesafio, nuevoUsuario, publico,
  recursoDe, sellar, verificarCadena,
} from './dominio.ts';

// ---- puertos de salida
export interface RepositorioUsuarios {
  obtener(id: number): Promise<Usuario | null>;
  porLogin(usuario: string): Promise<Usuario | null>;
  siguienteId(): Promise<number>;
  guardar(u: Usuario): Promise<void>;
  listar(): Promise<Usuario[]>;
}
export interface RepositorioDesafios {
  guardar(d: DesafioMfa): Promise<void>;
  obtener(id: string): Promise<DesafioMfa | null>;
  borrar(id: string): Promise<void>;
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

/** En la demostración el código MFA vuelve en la respuesta (no hay proveedor de SMS); MFA_DEMO=0 lo oculta. */
const MOSTRAR_CODIGO = process.env.MFA_DEMO !== '0';

export function crearCasosSeguridad(dep: {
  usuarios: RepositorioUsuarios; desafios: RepositorioDesafios; auditoria: RepositorioAuditoria; tokens: EmisorTokens; publicar: Publicar;
}) {
  const { usuarios, desafios, auditoria, tokens, publicar } = dep;

  async function buscarUsuario(id: number): Promise<Usuario> {
    const u = await usuarios.obtener(id);
    if (!u) throw new ErrorNegocio(`No existe el usuario ${id}`, 404);
    return u;
  }

  return {
    /** Paso 1: usuario y clave. Si son correctos, se envía el código del segundo factor. */
    async iniciarSesion(login: string, clave: string, ip: string | null) {
      const u = await usuarios.porLogin(login ?? '');
      if (!u) throw new ErrorNegocio('Usuario o clave incorrectos', 401);
      if (u.estado === 'bloqueado') throw new ErrorNegocio('Usuario bloqueado: contacte al oficial de seguridad', 423);
      if (!claveCorrecta(clave ?? '', u.clave_hash)) {
        u.intentos_fallidos += 1;
        if (u.intentos_fallidos >= MAX_INTENTOS) {
          u.estado = 'bloqueado';
          await publicar('usuario.bloqueado', { id_usuario: u.id_usuario, usuario: u.usuario, motivo: 'intentos fallidos', ip }, null);
        }
        await usuarios.guardar(u);
        throw new ErrorNegocio('Usuario o clave incorrectos', 401);
      }
      u.intentos_fallidos = 0;
      await usuarios.guardar(u);
      const { desafio, codigo } = nuevoDesafio(u.id_usuario);
      await desafios.guardar(desafio);
      return {
        mfa_requerido: true,
        id_desafio: desafio.id_desafio,
        destino: 'SMS al celular registrado',
        ...(MOSTRAR_CODIGO ? { codigo_demo: codigo } : {}),
      };
    },

    /** Paso 2: el código de un solo uso. Si es correcto se emite el JWT. */
    async verificarMfa(idDesafio: string, codigo: string, ip: string | null) {
      const d = await desafios.obtener(idDesafio ?? '');
      if (!d || d.expira < Date.now()) throw new ErrorNegocio('El código venció: inicie sesión de nuevo', 401);
      if (!codigoCorrecto(d, codigo)) {
        d.intentos += 1;
        if (d.intentos >= MFA_MAX_INTENTOS) await desafios.borrar(d.id_desafio);
        else await desafios.guardar(d);
        throw new ErrorNegocio('Código incorrecto', 401);
      }
      await desafios.borrar(d.id_desafio);
      const u = await buscarUsuario(d.id_usuario);
      if (u.estado === 'bloqueado') throw new ErrorNegocio('Usuario bloqueado: contacte al oficial de seguridad', 423);
      await publicar('sesion.iniciada', { id_usuario: u.id_usuario, usuario: u.usuario, rol: u.rol, ip, mfa: true }, null);
      return { token: await tokens.firmar(u), usuario: publico(u) };
    },

    async listarUsuarios(actor: Actor) {
      exigirRol(actor, 'oficial_seguridad', 'admin_ti');
      return (await usuarios.listar()).map(publico);
    },

    async crearUsuario(actor: Actor, datos: Omit<Parameters<typeof nuevoUsuario>[0], 'id_usuario'>) {
      exigirRol(actor, 'oficial_seguridad');
      if (await usuarios.porLogin(datos.usuario)) throw new ErrorNegocio('Ese usuario ya existe', 409);
      const u = nuevoUsuario({ ...datos, id_usuario: await usuarios.siguienteId() });
      await usuarios.guardar(u);
      await publicar('usuario.creado', { id_usuario: u.id_usuario, usuario: u.usuario, rol: u.rol }, actor);
      return publico(u);
    },

    async cambiarEstado(actor: Actor, id: number, estado: EstadoUsuario) {
      exigirRol(actor, 'oficial_seguridad');
      if (estado !== 'activo' && estado !== 'bloqueado') throw new ErrorNegocio('Estado inválido');
      if (id === actor.id_usuario) throw new ErrorNegocio('No puede cambiar el estado de su propio usuario');
      const u = await buscarUsuario(id);
      u.estado = estado;
      u.intentos_fallidos = 0;
      await usuarios.guardar(u);
      await publicar(estado === 'bloqueado' ? 'usuario.bloqueado' : 'usuario.desbloqueado', { id_usuario: id, usuario: u.usuario }, actor);
      return publico(u);
    },

    /** Consumidor del bus: todo evento de dominio queda en el registro inmutable. */
    async registrarEvento(e: Evento) {
      const anterior = await auditoria.ultimo();
      if (anterior && anterior.id_evento >= e.id) return; // ya registrado (idempotencia)
      const registro = sellar({
        id_evento: e.id,
        id_usuario: e.actor?.id_usuario ?? Number(e.datos?.id_usuario ?? 0),
        usuario: e.actor?.usuario ?? e.datos?.usuario ?? 'sistema',
        rol: e.actor?.rol ?? (e.datos?.rol as string) ?? 'sistema',
        accion: e.tipo,
        recurso: recursoDe(e.tipo, e.datos),
        origen: e.origen,
        detalle: e.datos,
        ip: e.actor?.ip ?? e.datos?.ip ?? null,
        fecha: new Date(e.fecha).toISOString(),
        hash_anterior: anterior?.hash ?? HASH_INICIAL,
      });
      await auditoria.agregar(registro);
    },

    async consultarAuditoria(actor: Actor, filtro: { recurso?: string; usuario?: string; limite?: number }) {
      exigirRol(actor, 'auditor', 'oficial_seguridad');
      const f: Partial<RegistroAuditoria> = {};
      if (filtro.recurso) f.recurso = filtro.recurso;
      if (filtro.usuario) f.usuario = filtro.usuario;
      return auditoria.recientes(Math.min(filtro.limite ?? 200, 1000), f);
    },

    async verificarIntegridad(actor: Actor) {
      exigirRol(actor, 'auditor', 'oficial_seguridad');
      return verificarCadena(await auditoria.todos());
    },
  };
}
