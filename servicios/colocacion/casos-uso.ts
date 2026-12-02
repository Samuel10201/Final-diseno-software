// Casos de uso de Colocación (Core Banking): UC-006 Solicitar crédito · UC-007 Evaluar y aprobar crédito ·
// UC-008 Desembolsar crédito · UC-009 Administrar cuotas y amortizaciones · UC-011 Gestionar cartera y cobranza.
import type { Actor } from '../compartido/nucleo.ts';
import { ACTOR_SISTEMA, ErrorNegocio, exigirRol, exigirTitular } from '../compartido/nucleo.ts';
import type { CuotaPlan } from './dominio.ts';
import {
  LINEAS, accionCobranza, calificacionCartera, cuotaFija, recomendar, tablaAmortizacion, validarSolicitud, verificarAtribucion,
} from './dominio.ts';

export type Solicitud = {
  id_solicitud: number; id_cliente: number; linea: string; monto: number; plazo_meses: number; ingresos_mensuales: number;
  estado: string; fecha: string;
};
export type Credito = {
  id_credito: number; id_solicitud: number; numero: string; monto: number; tasa_ea: number; saldo_capital: number;
  dias_mora: number; id_aprobador: number; estado: string;
};
export type Cuota = { id_cuota: number; id_credito: number; numero: number; fecha_vencimiento: string; capital: number; interes: number; estado: string };

export interface RepositorioColocacion {
  crearSolicitud(s: Omit<Solicitud, 'id_solicitud' | 'estado' | 'fecha'>): Promise<Solicitud>;
  solicitud(id: number): Promise<Solicitud | null>;
  solicitudes(filtro: { id_cliente?: number | null; estado?: string }): Promise<(Solicitud & { ultima_evaluacion: unknown })[]>;
  cambiarEstado(id: number, estado: string): Promise<void>;
  registrarEvaluacion(e: { id_solicitud: number; id_analista: number; puntaje: number; decision: string; nivel_atribucion: string; observacion: string }): Promise<unknown>;
  evaluaciones(idSolicitud: number): Promise<unknown[]>;
  crearCredito(c: Omit<Credito, 'id_credito' | 'dias_mora' | 'estado' | 'numero'>): Promise<Credito>;
  credito(id: number): Promise<(Credito & { id_cliente: number; linea: string; plazo_meses: number }) | null>;
  creditos(idCliente: number | null): Promise<unknown[]>;
  registrarDesembolso(idCredito: number, idCuenta: number, valor: number, idTx: number, plan: CuotaPlan[], fecha: Date): Promise<void>;
  cuotas(idCredito: number): Promise<Cuota[]>;
  pagarCuota(idCuota: number, idTx: number): Promise<void>;
  cartera(): Promise<(Credito & { id_cliente: number; linea: string; vencida_desde: string | null; cuotas_vencidas: number })[]>;
  actualizarMora(idCredito: number, dias: number): Promise<void>;
  estadisticas(): Promise<unknown>;
}
export interface Externos {
  habilitacion(idCliente: number): Promise<{ habilitado: boolean; motivo: string | null; nombre: string }>;
  calificacion(idCliente: number): Promise<{ puntaje_central: number; nivel: string }>;
  transaccion(actor: Actor, solicitud: object): Promise<{ transaccion: { id_transaccion: number } }>;
  cuenta(actor: Actor, idCuenta: number): Promise<{ cuenta: { id_cliente: number; estado: string } }>;
}
export type Publicar = (tipo: string, datos: unknown, actor: Actor | null) => Promise<number>;

const APROBADORES = ['analista', 'gerente'] as const;

export function crearCasosColocacion(dep: { repo: RepositorioColocacion; ext: Externos; publicar: Publicar }) {
  const { repo, ext, publicar } = dep;

  async function buscarSolicitud(id: number) {
    const s = await repo.solicitud(id);
    if (!s) throw new ErrorNegocio(`No existe la solicitud ${id}`, 404);
    return s;
  }
  async function buscarCredito(id: number) {
    const c = await repo.credito(id);
    if (!c) throw new ErrorNegocio(`No existe el crédito ${id}`, 404);
    return c;
  }

  return {
    lineas: () => LINEAS,

    async simular(d: { linea: string; monto: number; plazo_meses: number; ingresos_mensuales: number }) {
      const v = validarSolicitud(d);
      const cuota = cuotaFija(v.monto, v.tasa, v.plazo);
      return { ...v, cuota, total_a_pagar: cuota * v.plazo, relacion_cuota_ingreso: Math.round((cuota / d.ingresos_mensuales) * 1000) / 1000 };
    },

    async solicitar(actor: Actor, d: { id_cliente?: number; linea: string; monto: number; plazo_meses: number; ingresos_mensuales: number }) {
      exigirRol(actor, 'cliente', 'asesor');
      const idCliente = actor.rol === 'cliente' ? actor.id_cliente! : Number(d.id_cliente);
      const v = validarSolicitud(d);
      const h = await ext.habilitacion(idCliente);
      if (!h.habilitado) throw new ErrorNegocio(h.motivo ?? 'Cliente no habilitado', 409);
      const s = await repo.crearSolicitud({
        id_cliente: idCliente, linea: v.linea, monto: v.monto, plazo_meses: v.plazo, ingresos_mensuales: Number(d.ingresos_mensuales),
      });
      await publicar('solicitud_credito.radicada', { id_solicitud: s.id_solicitud, id_cliente: idCliente, linea: v.linea, monto: v.monto }, actor);
      return s;
    },

    async solicitudes(actor: Actor, estado?: string) {
      if (actor.rol === 'cliente') return repo.solicitudes({ id_cliente: actor.id_cliente });
      exigirRol(actor, 'analista', 'gerente', 'asesor', 'oficial_riesgos', 'auditor');
      return repo.solicitudes({ estado });
    },

    async detalleSolicitud(actor: Actor, id: number) {
      const s = await buscarSolicitud(id);
      exigirTitular(actor, s.id_cliente);
      return { ...s, evaluaciones: await repo.evaluaciones(id) };
    },

    /** Paso 1 de UC-007: el motor consulta la central (vía Riesgos) y mide la capacidad de pago. */
    async analizar(actor: Actor, id: number) {
      exigirRol(actor, ...APROBADORES);
      const s = await buscarSolicitud(id);
      if (!['radicada', 'analizada', 'escalada'].includes(s.estado)) throw new ErrorNegocio(`La solicitud está ${s.estado}`, 409);
      const cal = await ext.calificacion(s.id_cliente);
      const tasa = LINEAS[s.linea as keyof typeof LINEAS].tasa_ea;
      const cuota = cuotaFija(s.monto, tasa, s.plazo_meses);
      const r = recomendar(cal.nivel, cal.puntaje_central, cuota, s.ingresos_mensuales);
      await repo.registrarEvaluacion({
        id_solicitud: id, id_analista: actor.id_usuario, puntaje: r.puntaje, decision: `recomienda_${r.recomendacion}`,
        nivel_atribucion: actor.rol, observacion: r.motivos.join('; ') || 'Cumple las políticas de crédito',
      });
      if (s.estado === 'radicada') await repo.cambiarEstado(id, 'analizada');
      return { solicitud: { ...s, estado: s.estado === 'radicada' ? 'analizada' : s.estado }, calificacion: cal, cuota, tasa_ea: tasa, ...r };
    },

    /** Paso 2 de UC-007: aprobar o rechazar dentro del nivel de atribución del usuario. */
    async decidir(actor: Actor, id: number, decision: 'aprobar' | 'rechazar', observacion: string) {
      exigirRol(actor, ...APROBADORES);
      const s = await buscarSolicitud(id);
      if (!['analizada', 'escalada'].includes(s.estado)) throw new ErrorNegocio('Primero analice la solicitud', 409);
      if (decision !== 'aprobar' && decision !== 'rechazar') throw new ErrorNegocio('La decisión debe ser "aprobar" o "rechazar"');
      if (decision === 'rechazar') {
        await repo.registrarEvaluacion({ id_solicitud: id, id_analista: actor.id_usuario, puntaje: 0, decision: 'rechazada', nivel_atribucion: actor.rol, observacion: observacion || 'Rechazada' });
        await repo.cambiarEstado(id, 'rechazada');
        await publicar('solicitud_credito.rechazada', { id_solicitud: id, id_cliente: s.id_cliente }, actor);
        return { estado: 'rechazada' };
      }
      try {
        verificarAtribucion(actor.monto_atribucion, s.monto);
      } catch (error) {
        await repo.registrarEvaluacion({ id_solicitud: id, id_analista: actor.id_usuario, puntaje: 0, decision: 'escalada', nivel_atribucion: actor.rol, observacion: (error as Error).message });
        await repo.cambiarEstado(id, 'escalada');
        await publicar('solicitud_credito.escalada', { id_solicitud: id, id_cliente: s.id_cliente, monto: s.monto }, actor);
        throw error;
      }
      const tasa = LINEAS[s.linea as keyof typeof LINEAS].tasa_ea;
      await repo.registrarEvaluacion({ id_solicitud: id, id_analista: actor.id_usuario, puntaje: 0, decision: 'aprobada', nivel_atribucion: actor.rol, observacion: observacion || 'Aprobada' });
      await repo.cambiarEstado(id, 'aprobada');
      const credito = await repo.crearCredito({ id_solicitud: id, monto: s.monto, tasa_ea: tasa, saldo_capital: s.monto, id_aprobador: actor.id_usuario });
      await publicar('credito.aprobado', { id_credito: credito.id_credito, id_solicitud: id, id_cliente: s.id_cliente, monto: s.monto }, actor);
      return { estado: 'aprobada', credito };
    },

    /** UC-008: el dinero entra a la cuenta del cliente por Operaciones y se genera el plan de pagos. */
    async desembolsar(actor: Actor, id: number, idCuenta: number, fechaDesembolso?: string) {
      exigirRol(actor, ...APROBADORES);
      const c = await buscarCredito(id);
      if (c.estado !== 'aprobado') throw new ErrorNegocio(`El crédito está ${c.estado}; solo se desembolsa uno aprobado`, 409);
      const cuenta = await ext.cuenta(actor, idCuenta);
      if (cuenta.cuenta.id_cliente !== c.id_cliente) throw new ErrorNegocio('La cuenta de destino no es del titular del crédito', 409);
      // Solo los datos de demostración usan una fecha pasada (para tener cartera en mora).
      const fecha = fechaDesembolso && actor.rol === 'sistema' ? new Date(fechaDesembolso) : new Date();
      const r = await ext.transaccion(actor, { tipo: 'desembolso', valor: c.monto, id_cuenta_destino: idCuenta, detalle: { id_credito: id } });
      const plan = tablaAmortizacion(c.monto, c.tasa_ea, c.plazo_meses, fecha);
      await repo.registrarDesembolso(id, idCuenta, c.monto, r.transaccion.id_transaccion, plan, fecha);
      await publicar('credito.desembolsado', { id_credito: id, id_cliente: c.id_cliente, linea: c.linea, monto: c.monto, id_transaccion: r.transaccion.id_transaccion }, actor);
      return { credito: await buscarCredito(id), cuotas: await repo.cuotas(id) };
    },

    async creditos(actor: Actor, idCliente: number | null) {
      if (actor.rol === 'cliente') return repo.creditos(actor.id_cliente);
      exigirRol(actor, 'analista', 'gerente', 'asesor', 'cajero', 'oficial_riesgos', 'auditor');
      return repo.creditos(idCliente);
    },

    async detalleCredito(actor: Actor, id: number) {
      const c = await buscarCredito(id);
      exigirTitular(actor, c.id_cliente);
      return { ...c, cuotas: await repo.cuotas(id) };
    },

    /** UC-009: se paga la cuota pendiente más antigua debitando la cuenta del cliente. */
    async pagarCuota(actor: Actor, id: number, idCuenta: number) {
      exigirRol(actor, 'cliente', 'cajero');
      const c = await buscarCredito(id);
      exigirTitular(actor, c.id_cliente);
      if (c.estado !== 'vigente') throw new ErrorNegocio(`El crédito está ${c.estado}`, 409);
      const cuota = (await repo.cuotas(id)).find((q) => q.estado === 'pendiente');
      if (!cuota) throw new ErrorNegocio('El crédito no tiene cuotas pendientes', 409);
      const valor = cuota.capital + cuota.interes;
      const r = await ext.transaccion(actor, {
        tipo: 'pago_cuota', valor, id_cuenta_origen: idCuenta, detalle: { id_credito: id, numero_cuota: cuota.numero, capital: cuota.capital, interes: cuota.interes },
      });
      await repo.pagarCuota(cuota.id_cuota, r.transaccion.id_transaccion);
      await publicar('cuota.pagada', { id_credito: id, numero: cuota.numero, valor, id_transaccion: r.transaccion.id_transaccion }, actor);
      return this.detalleCredito(actor, id);
    },

    /** UC-011: días de mora, calificación de la cartera y acción de cobranza sugerida. */
    async cartera(actor: Actor) {
      exigirRol(actor, 'analista', 'gerente', 'oficial_riesgos', 'auditor', 'director_fin');
      const hoy = Date.now();
      const filas = [];
      for (const c of await repo.cartera()) {
        const dias = c.vencida_desde ? Math.max(0, Math.floor((hoy - new Date(c.vencida_desde).getTime()) / 86_400_000)) : 0;
        if (dias !== c.dias_mora) await repo.actualizarMora(c.id_credito, dias);
        filas.push({ ...c, dias_mora: dias, calificacion: calificacionCartera(dias), accion_cobranza: accionCobranza(dias) });
      }
      const resumen: Record<string, { creditos: number; saldo: number }> = {};
      for (const f of filas) {
        resumen[f.calificacion] ??= { creditos: 0, saldo: 0 };
        resumen[f.calificacion].creditos += 1;
        resumen[f.calificacion].saldo += f.saldo_capital;
      }
      return { creditos: filas.sort((a, b) => b.dias_mora - a.dias_mora), resumen };
    },

    /** Interno (lo pide Ingeniería de datos): variables de cada crédito vigente para el modelo de impago. */
    async datosModelo() {
      const { creditos } = await this.cartera(ACTOR_SISTEMA);
      const filas = [];
      for (const c of creditos) {
        const s = await repo.solicitud(c.id_solicitud);
        const proxima = (await repo.cuotas(c.id_credito)).find((q) => q.estado === 'pendiente');
        filas.push({
          id_credito: c.id_credito, numero: c.numero, id_cliente: c.id_cliente, linea: c.linea, saldo_capital: c.saldo_capital,
          dias_mora: c.dias_mora, cuotas_vencidas: c.cuotas_vencidas, ingresos_mensuales: s?.ingresos_mensuales ?? 0,
          cuota: proxima ? proxima.capital + proxima.interes : 0,
        });
      }
      return filas;
    },

    /** UC-011: recordatorio de pago a cada cliente con cuotas vencidas (lo envía Clientes por SMS). */
    async enviarRecordatorios(actor: Actor) {
      exigirRol(actor, 'analista', 'gerente');
      const { creditos } = await this.cartera(actor);
      const enMora = creditos.filter((c) => c.dias_mora > 0);
      for (const c of enMora) {
        await publicar('cobranza.recordatorio', {
          id_credito: c.id_credito, id_cliente: c.id_cliente, numero: c.numero, dias_mora: c.dias_mora, cuotas_vencidas: c.cuotas_vencidas,
        }, actor);
      }
      return { recordatorios: enMora.length };
    },

    estadisticas: () => repo.estadisticas(),
  };
}
