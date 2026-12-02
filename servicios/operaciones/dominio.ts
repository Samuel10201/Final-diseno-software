// Capa de entidades de Operaciones: Transaccion, PagoRecaudo, ConvenioRecaudo, Conciliacion.
import type { Actor, Rol } from '../compartido/nucleo.ts';
import { ErrorNegocio } from '../compartido/nucleo.ts';

export type TipoTransaccion =
  | 'deposito' | 'retiro' | 'transferencia' | 'pago_recaudo'
  | 'desembolso' | 'pago_cuota' | 'constitucion_cdt' | 'redencion_cdt' | 'abono_intereses';

type Regla = { origen: boolean; destino: boolean; roles: Rol[]; interna: boolean; nombre: string };

/** Qué cuentas mueve cada tipo y quién puede pedirlo. Las internas solo las piden otros microservicios. */
export const REGLAS: Record<TipoTransaccion, Regla> = {
  deposito: { origen: false, destino: true, roles: ['cajero'], interna: false, nombre: 'Depósito' },
  retiro: { origen: true, destino: false, roles: ['cajero'], interna: false, nombre: 'Retiro' },
  transferencia: { origen: true, destino: true, roles: ['cliente', 'cajero'], interna: false, nombre: 'Transferencia' },
  pago_recaudo: { origen: true, destino: false, roles: ['cliente', 'cajero'], interna: false, nombre: 'Pago de recaudo' },
  desembolso: { origen: false, destino: true, roles: [], interna: true, nombre: 'Desembolso de crédito' },
  pago_cuota: { origen: true, destino: false, roles: [], interna: true, nombre: 'Pago de cuota' },
  constitucion_cdt: { origen: true, destino: false, roles: [], interna: true, nombre: 'Constitución de CDT' },
  redencion_cdt: { origen: false, destino: true, roles: [], interna: true, nombre: 'Redención de CDT' },
  abono_intereses: { origen: false, destino: true, roles: [], interna: true, nombre: 'Abono de intereses' },
};

/** Canal de atención (UC-020): el administrador lo activa o lo suspende y fija su tope por transacción. */
export type Canal = { codigo: string; nombre: string; activo: boolean; tope_transaccion: number; actualizado_por: number | null; fecha_actualizacion: string };

export const CANALES_INICIALES: [string, string, number][] = [
  ['web', 'Portal web', 20_000_000],
  ['app', 'App móvil', 10_000_000],
  ['empresarial', 'Portal empresarial', 200_000_000],
  ['oficina', 'Oficinas (5 ciudades)', 50_000_000],
];

/** Valida el cambio de configuración de un canal. */
export function validarCanal(d: { activo?: unknown; tope_transaccion?: unknown }): { activo: boolean; tope: number } {
  if (typeof d.activo !== 'boolean') throw new ErrorNegocio('Indique si el canal queda activo (true o false)');
  const tope = Number(d.tope_transaccion);
  if (!(tope >= 1_000) || !Number.isFinite(tope)) throw new ErrorNegocio('El tope por transacción debe ser de al menos $1.000');
  return { activo: d.activo, tope: Math.round(tope) };
}

export type SolicitudTransaccion = {
  tipo: TipoTransaccion;
  valor: number;
  id_cuenta_origen?: number | null;
  id_cuenta_destino?: number | null;
  id_convenio?: number | null;
  referencia?: string | null;
  detalle?: Record<string, unknown>;
};

export function canalDe(actor: Actor): string {
  if (actor.via) return 'sistema';
  if (actor.rol === 'cajero') return 'oficina';
  return ['app', 'empresarial'].includes(actor.canal) ? actor.canal : 'web';
}

/** El canal "sistema" (llamadas entre microservicios) no tiene configuración ni tope. */
export function validarSolicitud(s: SolicitudTransaccion, canal: Canal | null): Regla {
  const regla = REGLAS[s.tipo];
  if (!regla) throw new ErrorNegocio(`Tipo de transacción desconocido: ${s.tipo}`);
  const valor = Number(s.valor);
  if (!(valor > 0) || !Number.isFinite(valor)) throw new ErrorNegocio('El valor debe ser un número positivo');
  if (Math.round(valor) !== valor) throw new ErrorNegocio('El valor se expresa en pesos enteros');
  if (regla.origen && !s.id_cuenta_origen) throw new ErrorNegocio(`${regla.nombre}: falta la cuenta de origen`);
  if (regla.destino && !s.id_cuenta_destino) throw new ErrorNegocio(`${regla.nombre}: falta la cuenta de destino`);
  if (regla.origen && regla.destino && Number(s.id_cuenta_origen) === Number(s.id_cuenta_destino)) {
    throw new ErrorNegocio('La cuenta de origen y la de destino deben ser distintas');
  }
  if (canal && !canal.activo) throw new ErrorNegocio(`El canal ${canal.nombre} está fuera de servicio`, 503);
  if (canal && valor > canal.tope_transaccion) {
    throw new ErrorNegocio(`El canal ${canal.nombre} admite hasta $${canal.tope_transaccion.toLocaleString('es-CO')} por transacción`, 422);
  }
  if (s.tipo === 'pago_recaudo' && (!s.id_convenio || !s.referencia?.trim())) {
    throw new ErrorNegocio('El pago de recaudo necesita el convenio y la referencia de pago');
  }
  return regla;
}
