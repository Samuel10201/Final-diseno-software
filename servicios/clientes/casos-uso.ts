// Casos de uso de Clientes (CRM): UC-001 Registrar y administrar clientes (KYC / vinculación, expediente digital).
import type { Actor } from '../compartido/http.ts';
import type { Evento } from '../compartido/bus-eventos.ts';
import { ErrorNegocio, exigirRol, exigirTitular } from '../compartido/http.ts';
import type { Cliente, DatosCliente, Notificacion, VerificacionKyc } from './dominio.ts';
import { TIPOS_DOCUMENTO, evaluarKyc, notificacionesDe, validarCliente } from './dominio.ts';

export type Vinculacion = {
  id_vinculacion: number; id_cliente: number; id_asesor: number; resultado: string;
  nivel_riesgo_sarlaft: string; motivo: string; fecha_verificacion: string;
};
export type DocumentoExpediente = { id_documento: number; tipo: string; nombre: string; ruta_s3: string; fecha: string };
export type FichaCliente = Cliente & {
  estado_kyc: string; nivel_riesgo_sarlaft: string | null;
  vinculaciones: Vinculacion[]; documentos: DocumentoExpediente[];
};

export interface RepositorioClientes {
  crear(d: DatosCliente, actor: Actor): Promise<Cliente>; // crea también el expediente digital
  obtener(id: number): Promise<Cliente | null>;
  porDocumento(documento: string): Promise<Cliente | null>;
  buscar(texto: string): Promise<(Cliente & { estado_kyc: string })[]>;
  actualizar(id: number, d: DatosCliente): Promise<Cliente>;
  registrarKyc(v: Omit<Vinculacion, 'id_vinculacion' | 'fecha_verificacion'>): Promise<Vinculacion>;
  vinculaciones(id: number): Promise<Vinculacion[]>;
  agregarDocumento(id: number, tipo: string, nombre: string): Promise<DocumentoExpediente>;
  documentos(id: number): Promise<DocumentoExpediente[]>;
  estadisticas(): Promise<unknown>;
}

/** Puerto hacia el proveedor de mensajería (SNS / SES en el diseño). */
export interface EnviadorNotificaciones {
  enviar(idEvento: number, n: Notificacion): Promise<void>; // idempotente por (evento, cliente, asunto)
  bandeja(idCliente: number): Promise<unknown[]>;
  marcarLeida(idNotificacion: number, idCliente: number): Promise<boolean>;
}
export type Publicar = (tipo: string, datos: unknown, actor: Actor | null) => Promise<number>;

const PERSONAL_CONSULTA = ['asesor', 'gerente', 'cajero', 'analista', 'oficial_riesgos', 'auditor', 'director_fin'] as const;

export function crearCasosClientes(dep: { repo: RepositorioClientes; publicar: Publicar; enviador: EnviadorNotificaciones }) {
  const { repo, publicar, enviador } = dep;

  async function buscarCliente(id: number): Promise<Cliente> {
    const c = await repo.obtener(id);
    if (!c) throw new ErrorNegocio(`No existe el cliente ${id}`, 404);
    return c;
  }

  return {
    async registrar(actor: Actor, datos: Partial<DatosCliente>) {
      exigirRol(actor, 'asesor', 'gerente');
      const d = validarCliente(datos);
      if (await repo.porDocumento(d.documento)) throw new ErrorNegocio('Ya existe un cliente con ese documento', 409);
      const cliente = await repo.crear(d, actor);
      await publicar('cliente.registrado', { id_cliente: cliente.id_cliente, tipo: cliente.tipo, ciudad: cliente.ciudad }, actor);
      return cliente;
    },

    async actualizar(actor: Actor, id: number, datos: Partial<DatosCliente>) {
      exigirRol(actor, 'asesor', 'gerente');
      const actual = await buscarCliente(id);
      const d = validarCliente({ ...actual, ...datos, documento: actual.documento, tipo: actual.tipo });
      const cliente = await repo.actualizar(id, d);
      await publicar('cliente.actualizado', { id_cliente: id }, actor);
      return cliente;
    },

    async buscar(actor: Actor, texto: string) {
      exigirRol(actor, ...PERSONAL_CONSULTA);
      return repo.buscar(texto ?? '');
    },

    async ficha(actor: Actor, id: number): Promise<FichaCliente> {
      exigirRol(actor, 'cliente', ...PERSONAL_CONSULTA);
      exigirTitular(actor, id);
      const cliente = await buscarCliente(id);
      const vinculaciones = await repo.vinculaciones(id);
      const vigente = vinculaciones[0];
      return {
        ...cliente,
        estado_kyc: vigente?.resultado ?? 'pendiente',
        nivel_riesgo_sarlaft: vigente?.nivel_riesgo_sarlaft ?? null,
        vinculaciones,
        documentos: await repo.documentos(id),
      };
    },

    async vincular(actor: Actor, id: number, v: VerificacionKyc) {
      exigirRol(actor, 'asesor', 'gerente');
      const cliente = await buscarCliente(id);
      const r = evaluarKyc(cliente, v);
      const vinculacion = await repo.registrarKyc({
        id_cliente: id, id_asesor: actor.id_usuario, resultado: r.resultado, nivel_riesgo_sarlaft: r.nivel, motivo: r.motivo,
      });
      await publicar(r.resultado === 'aprobado' ? 'cliente.vinculado' : 'cliente.kyc_rechazado',
        { id_cliente: id, nivel_riesgo_sarlaft: r.nivel, motivo: r.motivo }, actor);
      return vinculacion;
    },

    async agregarDocumento(actor: Actor, id: number, tipo: string, nombre: string) {
      exigirRol(actor, 'asesor', 'gerente');
      await buscarCliente(id);
      if (!TIPOS_DOCUMENTO.includes(tipo)) throw new ErrorNegocio(`Tipo de documento inválido: ${TIPOS_DOCUMENTO.join(', ')}`);
      if (!nombre?.trim()) throw new ErrorNegocio('El nombre del archivo es obligatorio');
      const doc = await repo.agregarDocumento(id, tipo, nombre.trim());
      await publicar('expediente.documento_agregado', { id_cliente: id, tipo }, actor);
      return doc;
    },

    /** Consulta interna de Captación y Colocación: solo se abren productos a clientes con KYC aprobado. */
    async habilitacion(id: number) {
      const cliente = await buscarCliente(id);
      const vigente = (await repo.vinculaciones(id))[0];
      const habilitado = vigente?.resultado === 'aprobado';
      return {
        id_cliente: id, habilitado, ciudad: cliente.ciudad, documento: cliente.documento,
        nombre: cliente.nombre_razon_social, tipo: cliente.tipo,
        motivo: habilitado ? null : vigente ? `KYC rechazado: ${vigente.motivo}` : 'El cliente no tiene la vinculación KYC aprobada',
      };
    },

    estadisticas: () => repo.estadisticas(),

    /** Consumidor del bus: avisa al cliente de los movimientos y decisiones que lo afectan. */
    async notificar(e: Evento) {
      for (const n of notificacionesDe(e.tipo, e.datos)) {
        if (await repo.obtener(n.id_cliente)) await enviador.enviar(e.id, n);
      }
    },

    async notificaciones(actor: Actor, idCliente: number) {
      exigirRol(actor, 'cliente', 'asesor', 'gerente', 'auditor');
      const id = actor.rol === 'cliente' ? actor.id_cliente! : idCliente;
      return enviador.bandeja(id);
    },

    async marcarLeida(actor: Actor, idNotificacion: number) {
      exigirRol(actor, 'cliente');
      if (!(await enviador.marcarLeida(idNotificacion, actor.id_cliente!))) throw new ErrorNegocio('La notificación no existe', 404);
      return { leida: true };
    },
  };
}
