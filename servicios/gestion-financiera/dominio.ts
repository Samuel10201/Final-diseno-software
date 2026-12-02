// Capa de entidades de Gestión financiera: CuentaContable, AsientoContable (+ detalle), Presupuesto, PosicionTesoreria.
import { ErrorNegocio } from '../compartido/nucleo.ts';

/** Plan único de cuentas (PUC) simplificado del sector financiero. */
export const PUC: [string, string, 'debito' | 'credito'][] = [
  ['1105', 'Caja', 'debito'],
  ['1410', 'Cartera de créditos', 'debito'],
  ['2105', 'Depósitos en cuenta corriente', 'credito'],
  ['2107', 'Certificados de depósito a término', 'credito'],
  ['2120', 'Depósitos de ahorro', 'credito'],
  ['2595', 'Recaudos por pagar a convenios', 'credito'],
  ['4102', 'Ingresos por intereses de cartera', 'credito'],
  ['5102', 'Gasto por intereses de depósitos', 'debito'],
];

export type Linea = { codigo: string; debito: number; credito: number };
export type Asiento = { descripcion: string; lineas: Linea[] };

const pasivo = (tipoCuenta: string | null) => (tipoCuenta === 'corriente' ? '2105' : '2120');
const d = (codigo: string, valor: number): Linea => ({ codigo, debito: valor, credito: 0 });
const c = (codigo: string, valor: number): Linea => ({ codigo, debito: 0, credito: valor });

/** Traduce una transacción del Core Banking a su asiento contable. */
export function asientoDe(t: {
  tipo: string; valor: number; tipo_cuenta_origen: string | null; tipo_cuenta_destino: string | null;
  convenio?: string | null; detalle?: { capital?: number; interes?: number };
}): Asiento {
  const v = t.valor;
  const o = pasivo(t.tipo_cuenta_origen);
  const de = pasivo(t.tipo_cuenta_destino);
  switch (t.tipo) {
    case 'deposito': return { descripcion: 'Depósito en efectivo', lineas: [d('1105', v), c(de, v)] };
    case 'retiro': return { descripcion: 'Retiro en efectivo', lineas: [d(o, v), c('1105', v)] };
    case 'transferencia': return { descripcion: 'Transferencia entre cuentas', lineas: [d(o, v), c(de, v)] };
    case 'pago_recaudo': return { descripcion: `Recaudo ${t.convenio ?? ''}`.trim(), lineas: [d(o, v), c('2595', v)] };
    case 'desembolso': return { descripcion: 'Desembolso de crédito', lineas: [d('1410', v), c(de, v)] };
    case 'constitucion_cdt': return { descripcion: 'Constitución de CDT', lineas: [d(o, v), c('2107', v)] };
    case 'redencion_cdt': {
      const interes = Number(t.detalle?.interes ?? 0);
      const lineas = [d('2107', v - interes)];
      if (interes > 0) lineas.push(d('5102', interes));
      return { descripcion: 'Redención de CDT', lineas: [...lineas, c(de, v)] };
    }
    case 'abono_intereses': return { descripcion: 'Abono de intereses a cuentas de ahorro', lineas: [d('5102', v), c(de, v)] };
    case 'pago_cuota': {
      const interes = Number(t.detalle?.interes ?? 0);
      const capital = v - interes;
      const lineas = [d(o, v), c('1410', capital)];
      if (interes > 0) lineas.push(c('4102', interes));
      return { descripcion: 'Pago de cuota de crédito', lineas };
    }
    default: throw new ErrorNegocio(`No hay regla contable para la transacción ${t.tipo}`, 500);
  }
}

/** Partida doble: débitos = créditos y al menos dos líneas. */
export function validarPartidaDoble(a: Asiento): void {
  const debitos = a.lineas.reduce((s, l) => s + l.debito, 0);
  const creditos = a.lineas.reduce((s, l) => s + l.credito, 0);
  if (a.lineas.length < 2 || Math.abs(debitos - creditos) > 0.005) {
    throw new ErrorNegocio(`Asiento descuadrado: débitos ${debitos} ≠ créditos ${creditos}`, 500);
  }
}

/** Saldo de una cuenta según su naturaleza. */
export function saldoSegunNaturaleza(naturaleza: string, debitos: number, creditos: number): number {
  return naturaleza === 'debito' ? debitos - creditos : creditos - debitos;
}

/** Encaje bancario requerido: 8 % de los depósitos a la vista y 3,5 % de los CDT. */
export function encajeRequerido(depositosVista: number, cdt: number): number {
  return Math.round(depositosVista * 0.08 + cdt * 0.035);
}
