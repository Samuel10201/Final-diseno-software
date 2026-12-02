// Casos de uso de Operaciones (Core Banking): transacciones, UC-010 Gestionar pagos y recaudos y conciliaciones.
// Una transacción mueve dinero entre cuentas de Captación (saga con compensación) y publica
// "transaccion.registrada": de ahí la contabilizan Gestión financiera, la vigila Riesgos y la audita Seguridad.
import type { Actor } from '../compartido/nucleo.ts';
import { ErrorNegocio, exigirInterno, exigirRol } from '../compartido/nucleo.ts';
import type { Canal, SolicitudTransaccion } from './dominio.ts';
import { REGLAS, canalDe, validarCanal, validarSolicitud } from './dominio.ts';

export type Transaccion = {
  id_transaccion: number; tipo: string; canal: string; valor: number;
  id_cuenta_origen: number | null; id_cuenta_destino: number | null;
  id_cajero: number | null; id_oficina: number | null; estado: string; motivo_rechazo: string | null; fecha: string;
};
type ResultadoMovimiento = { saldo_resultante: number; tipo_cuenta: string; id_cliente: number; numero: string };

// ---- puertos de salida
/** Tx es la unidad de trabajo del adaptador: el caso de uso la pasa de un puerto a otro sin saber qué es. */
export interface RepositorioOperaciones<Tx = unknown> {
  crear(t: Omit<Transaccion, 'id_transaccion' | 'estado' | 'motivo_rechazo' | 'fecha'>): Promise<Transaccion>;
  marcar(id: number, estado: string, motivo: string | null, tx?: Tx): Promise<Transaccion>;
  registrarPagoRecaudo(idTx: number, idConvenio: number, referencia: string, tx?: Tx): Promise<void>;
  convenio(id: number): Promise<{ id_convenio: number; empresa: string; codigo: string } | null>;
  convenios(): Promise<unknown[]>;
  canal(codigo: string): Promise<Canal | null>;
  canales(): Promise<Canal[]>;
  configurarCanal(codigo: string, activo: boolean, tope: number, idUsuario: number): Promise<Canal | null>;
  obtener(id: number): Promise<Transaccion | null>;
  listar(filtro: { id_cuenta?: number; limite: number }): Promise<Transaccion[]>;
  aplicadasDelDia(fecha: string): Promise<Transaccion[]>;
  guardarConciliacion(fecha: string, detalles: { id_transaccion: number; resultado: string }[]): Promise<{ id_conciliacion: number; diferencias: number }>;
  conciliaciones(): Promise<unknown[]>;
  estadisticas(): Promise<unknown>;
  enTransaccion<R>(trabajo: (tx: Tx) => Promise<R>): Promise<R>;
}
export interface ServicioCaptacion {
  mover(actor: Actor, d: { id_cuenta: number; id_transaccion: number; tipo: 'credito' | 'debito'; valor: number; concepto: string; id_cliente_titular: number | null }): Promise<ResultadoMovimiento>;
}
export interface ServicioContabilidad {
  transaccionesContabilizadas(ids: number[]): Promise<number[]>;
}
export type Publicar<Tx = unknown> = (tipo: string, datos: unknown, actor: Actor | null, tx?: Tx) => Promise<number>;

export function crearCasosOperaciones<Tx>(dep: {
  repo: RepositorioOperaciones<Tx>; captacion: ServicioCaptacion; contabilidad: ServicioContabilidad; publicar: Publicar<Tx>;
}) {
  const { repo, captacion, contabilidad, publicar } = dep;

  async function rechazar(t: Transaccion, motivo: string, actor: Actor, estado: number): Promise<never> {
    await repo.enTransaccion(async (tx) => {
      await repo.marcar(t.id_transaccion, 'rechazada', motivo, tx);
      await publicar('transaccion.rechazada', { id_transaccion: t.id_transaccion, tipo: t.tipo, valor: t.valor, motivo }, actor, tx);
    });
    throw new ErrorNegocio(motivo, estado);
  }

  return {
    async registrar(actor: Actor, s: SolicitudTransaccion) {
      const regla = REGLAS[s.tipo];
      if (!regla) throw new ErrorNegocio(`Tipo de transacción desconocido: ${s.tipo}`);
      if (regla.interna) exigirInterno(actor);
      else exigirRol(actor, ...regla.roles);
      const canal = canalDe(actor);
      const config = canal === 'sistema' ? null : await repo.canal(canal);
      if (canal !== 'sistema' && !config) throw new ErrorNegocio(`El canal ${canal} no está configurado`, 500);
      validarSolicitud(s, config);
      let convenio = null;
      if (s.tipo === 'pago_recaudo') {
        convenio = await repo.convenio(Number(s.id_convenio));
        if (!convenio) throw new ErrorNegocio('El convenio de recaudo no existe', 404);
      }

      const t = await repo.crear({
        tipo: s.tipo, canal, valor: Number(s.valor),
        id_cuenta_origen: regla.origen ? Number(s.id_cuenta_origen) : null,
        id_cuenta_destino: regla.destino ? Number(s.id_cuenta_destino) : null,
        id_cajero: actor.rol === 'cajero' ? actor.id_usuario : null,
        id_oficina: actor.id_oficina,
      });
      const concepto = s.tipo;
      // El cliente solo puede debitar sus propias cuentas (lo valida Captación con el titular).
      const titular = actor.rol === 'cliente' ? actor.id_cliente : null;

      let origen: ResultadoMovimiento | null = null;
      let destino: ResultadoMovimiento | null = null;
      if (t.id_cuenta_origen) {
        try {
          origen = await captacion.mover(actor, {
            id_cuenta: t.id_cuenta_origen, id_transaccion: t.id_transaccion, tipo: 'debito', valor: t.valor, concepto, id_cliente_titular: titular,
          });
        } catch (error) {
          return rechazar(t, (error as Error).message, actor, (error as ErrorNegocio).estado ?? 409);
        }
      }
      if (t.id_cuenta_destino) {
        try {
          destino = await captacion.mover(actor, {
            id_cuenta: t.id_cuenta_destino, id_transaccion: t.id_transaccion, tipo: 'credito', valor: t.valor, concepto, id_cliente_titular: null,
          });
        } catch (error) {
          // Compensación de la saga: se devuelve el débito ya aplicado.
          if (origen && t.id_cuenta_origen) {
            await captacion.mover(actor, {
              id_cuenta: t.id_cuenta_origen, id_transaccion: t.id_transaccion, tipo: 'credito', valor: t.valor, concepto: 'reverso', id_cliente_titular: null,
            });
          }
          return rechazar(t, (error as Error).message, actor, (error as ErrorNegocio).estado ?? 409);
        }
      }

      const aplicada = await repo.enTransaccion(async (tx) => {
        const final = await repo.marcar(t.id_transaccion, 'aplicada', null, tx);
        if (convenio) await repo.registrarPagoRecaudo(t.id_transaccion, convenio.id_convenio, s.referencia!.trim(), tx);
        await publicar('transaccion.registrada', {
          id_transaccion: t.id_transaccion, tipo: t.tipo, canal, valor: t.valor,
          id_cuenta_origen: t.id_cuenta_origen, id_cuenta_destino: t.id_cuenta_destino,
          tipo_cuenta_origen: origen?.tipo_cuenta ?? null, tipo_cuenta_destino: destino?.tipo_cuenta ?? null,
          id_cliente_origen: origen?.id_cliente ?? null, id_cliente_destino: destino?.id_cliente ?? null,
          convenio: convenio?.empresa ?? null, detalle: s.detalle ?? {},
        }, actor, tx);
        return final;
      });
      return {
        transaccion: aplicada,
        saldo_origen: origen?.saldo_resultante ?? null,
        saldo_destino: actor.rol === 'cliente' ? null : destino?.saldo_resultante ?? null,
      };
    },

    async consultar(actor: Actor, id: number) {
      exigirRol(actor, 'cajero', 'gerente', 'auditor', 'director_fin', 'oficial_riesgos');
      const t = await repo.obtener(id);
      if (!t) throw new ErrorNegocio(`No existe la transacción ${id}`, 404);
      return t;
    },

    async listar(actor: Actor, filtro: { id_cuenta?: number; limite?: number }) {
      exigirRol(actor, 'cajero', 'gerente', 'auditor', 'director_fin', 'oficial_riesgos');
      return repo.listar({ id_cuenta: filtro.id_cuenta, limite: Math.min(filtro.limite ?? 100, 500) });
    },

    convenios: () => repo.convenios(),

    canales: () => repo.canales(),

    /** UC-020: el administrador de canales activa o suspende un canal y fija su tope. */
    async configurarCanal(actor: Actor, codigo: string, d: { activo?: unknown; tope_transaccion?: unknown }) {
      exigirRol(actor, 'admin_ti');
      const v = validarCanal(d);
      const canal = await repo.configurarCanal(codigo, v.activo, v.tope, actor.id_usuario);
      if (!canal) throw new ErrorNegocio(`No existe el canal ${codigo}`, 404);
      await publicar('canal.actualizado', { canal: codigo, activo: v.activo, tope_transaccion: v.tope }, actor);
      return canal;
    },

    /** Cruza las transacciones aplicadas del día contra los asientos contables. */
    async conciliar(actor: Actor, fecha: string) {
      exigirRol(actor, 'director_fin', 'gerente');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '')) throw new ErrorNegocio('La fecha debe tener el formato AAAA-MM-DD');
      const aplicadas = await repo.aplicadasDelDia(fecha);
      const contabilizadas = new Set(await contabilidad.transaccionesContabilizadas(aplicadas.map((t) => t.id_transaccion)));
      const detalles = aplicadas.map((t) => ({
        id_transaccion: t.id_transaccion, resultado: contabilizadas.has(t.id_transaccion) ? 'conciliada' : 'sin_asiento',
      }));
      const c = await repo.guardarConciliacion(fecha, detalles);
      const datos = { id_conciliacion: c.id_conciliacion, fecha_corte: fecha, revisadas: detalles.length, diferencias: c.diferencias };
      await publicar(c.diferencias > 0 ? 'conciliacion.con_diferencias' : 'conciliacion.cuadrada', datos, actor);
      return { ...datos, detalles };
    },

    async conciliaciones(actor: Actor) {
      exigirRol(actor, 'director_fin', 'gerente', 'auditor');
      return repo.conciliaciones();
    },

    estadisticas: () => repo.estadisticas(),
  };
}
