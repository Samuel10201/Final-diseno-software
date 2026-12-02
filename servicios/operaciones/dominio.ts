// Capa de entidades de Operaciones: Transaccion, PagoRecaudo, ConvenioRecaudo, Conciliacion.
import type { Actor, Rol } from '../compartido/http.ts';
import { ErrorNegocio } from '../compartido/http.ts';

export type TipoTransaccion =
  | 'deposito' | 'retiro' | 'transferencia' | 'pago_recaudo'
  | 'desembolso' | 'pago_cuota' | 'constitucion_cdt' | 'abono_intereses';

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
  abono_intereses: { origen: false, destino: true, roles: [], interna: true, nombre: 'Abono de intereses' },
};

/** Tope por transacción según el canal (control de riesgo operacional). */
export const TOPE_POR_CANAL: Record<string, number> = {
  web: 20_000_000, app: 10_000_000, oficina: 50_000_000, sistema: Number.POSITIVE_INFINITY,
};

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
  return actor.canal === 'app' ? 'app' : 'web';
}

export function validarSolicitud(s: SolicitudTransaccion, canal: string): Regla {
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
  const tope = TOPE_POR_CANAL[canal] ?? 0;
  if (valor > tope) throw new ErrorNegocio(`El canal ${canal} admite hasta $${tope.toLocaleString('es-CO')} por transacción`, 422);
  if (s.tipo === 'pago_recaudo' && (!s.id_convenio || !s.referencia?.trim())) {
    throw new ErrorNegocio('El pago de recaudo necesita el convenio y la referencia de pago');
  }
  return regla;
}
