// Capa de entidades de Captación: ProductoCaptacion, Cuenta, CDT, Movimiento, LiquidacionInteres.
import { ErrorNegocio } from '../compartido/nucleo.ts';

export type TipoCuenta = 'ahorro' | 'corriente';
export type EstadoCuenta = 'activa' | 'bloqueada' | 'cancelada';

export type Cuenta = {
  id_cuenta: number;
  id_producto: number;
  id_cliente: number;
  numero: string;
  tipo: TipoCuenta;
  saldo: number;
  estado: EstadoCuenta;
  ciudad: string;
  fecha_apertura: string;
};

export type TipoMovimiento = 'credito' | 'debito';

export const MONTO_MINIMO_CDT = 1_000_000;

/** Tasas efectivas anuales del CDT según plazo (días). */
export const TASAS_CDT: Record<number, number> = { 90: 9.5, 180: 10.2, 360: 11.0, 540: 11.4 };

export function numeroCuenta(tipo: TipoCuenta, secuencia: number): string {
  // ahorro empieza por 40, corriente por 30; dígito de control módulo 10
  const base = (tipo === 'ahorro' ? '40' : '30') + String(secuencia).padStart(7, '0');
  const control = base.split('').reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0) % 10;
  return base + control;
}

/** Regla del Core Banking: una cuenta activa no queda con saldo negativo (sin sobregiro). */
export function nuevoSaldo(cuenta: Cuenta, tipo: TipoMovimiento, valor: number): number {
  if (!(valor > 0)) throw new ErrorNegocio('El valor del movimiento debe ser positivo');
  if (cuenta.estado !== 'activa') throw new ErrorNegocio(`La cuenta ${cuenta.numero} está ${cuenta.estado}`, 409);
  const saldo = tipo === 'credito' ? cuenta.saldo + valor : cuenta.saldo - valor;
  if (saldo < 0) throw new ErrorNegocio(`Saldo insuficiente en la cuenta ${cuenta.numero}`, 409);
  return saldo;
}

export function condicionesCdt(monto: number, plazoDias: number, desde = new Date()) {
  if (!(monto >= MONTO_MINIMO_CDT)) throw new ErrorNegocio(`El monto mínimo de un CDT es $${MONTO_MINIMO_CDT.toLocaleString('es-CO')}`);
  const tasa = TASAS_CDT[plazoDias];
  if (!tasa) throw new ErrorNegocio(`Plazos disponibles (días): ${Object.keys(TASAS_CDT).join(', ')}`);
  const vencimiento = new Date(desde);
  vencimiento.setDate(vencimiento.getDate() + plazoDias);
  return { tasa_ea: tasa, fecha_vencimiento: vencimiento.toISOString().slice(0, 10), interes_estimado: interesCdt(monto, tasa, plazoDias) };
}

/** Interés que paga un CDT al cumplir su plazo. */
export function interesCdt(monto: number, tasaEa: number, plazoDias: number): number {
  return Math.round(monto * (Math.pow(1 + tasaEa / 100, plazoDias / 365) - 1));
}

/** Liquidación al redimir: al vencimiento se paga capital e intereses; antes del vencimiento solo se devuelve el capital. */
export function liquidacionCdt(cdt: { monto: number; tasa_ea: number; plazo_dias: number; vencido: boolean }) {
  const interes = cdt.vencido ? interesCdt(cdt.monto, cdt.tasa_ea, cdt.plazo_dias) : 0;
  return { capital: cdt.monto, interes, total: cdt.monto + interes };
}

/** Interés de un mes sobre el saldo, a partir de la tasa efectiva anual. */
export function interesMensual(saldo: number, tasaEa: number): number {
  return Math.round(saldo * (Math.pow(1 + tasaEa / 100, 1 / 12) - 1));
}

export function validarPeriodo(periodo: string): void {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo ?? '')) throw new ErrorNegocio('El periodo debe tener el formato AAAA-MM');
}
