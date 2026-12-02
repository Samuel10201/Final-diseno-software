// Capa de entidades de Colocación: SolicitudCredito, EvaluacionCredito, Credito, Cuota, Desembolso.
import { ErrorNegocio } from '../compartido/nucleo.ts';

export type Linea = 'hipotecario' | 'vehicular' | 'educativo' | 'libre_inversion';

export const LINEAS: Record<Linea, { nombre: string; tasa_ea: number; plazo_max: number; monto_min: number }> = {
  hipotecario: { nombre: 'Crédito hipotecario', tasa_ea: 12.5, plazo_max: 240, monto_min: 50_000_000 },
  vehicular: { nombre: 'Crédito vehicular', tasa_ea: 15.8, plazo_max: 72, monto_min: 10_000_000 },
  educativo: { nombre: 'Crédito educativo', tasa_ea: 11.2, plazo_max: 60, monto_min: 2_000_000 },
  libre_inversion: { nombre: 'Libre inversión', tasa_ea: 21.5, plazo_max: 60, monto_min: 1_000_000 },
};

/** Capacidad de pago: la cuota no puede pasar del 40 % de los ingresos mensuales. */
export const MAX_RELACION_CUOTA_INGRESO = 0.4;

export function validarSolicitud(d: { linea: string; monto: number; plazo_meses: number; ingresos_mensuales: number }) {
  const linea = LINEAS[d.linea as Linea];
  if (!linea) throw new ErrorNegocio(`Línea de crédito inválida. Opciones: ${Object.keys(LINEAS).join(', ')}`);
  const monto = Number(d.monto);
  const plazo = Number(d.plazo_meses);
  if (!(monto >= linea.monto_min)) throw new ErrorNegocio(`${linea.nombre}: el monto mínimo es $${linea.monto_min.toLocaleString('es-CO')}`);
  if (!Number.isInteger(plazo) || plazo < 6 || plazo > linea.plazo_max) {
    throw new ErrorNegocio(`${linea.nombre}: el plazo va de 6 a ${linea.plazo_max} meses`);
  }
  if (!(Number(d.ingresos_mensuales) > 0)) throw new ErrorNegocio('Indique los ingresos mensuales');
  return { linea: d.linea as Linea, monto, plazo, tasa: linea.tasa_ea };
}

export function tasaMensual(tasaEa: number): number {
  return Math.pow(1 + tasaEa / 100, 1 / 12) - 1;
}

/** Cuota fija del sistema francés. */
export function cuotaFija(monto: number, tasaEa: number, meses: number): number {
  const i = tasaMensual(tasaEa);
  return Math.round((monto * i) / (1 - Math.pow(1 + i, -meses)));
}

export type CuotaPlan = { numero: number; fecha_vencimiento: string; capital: number; interes: number; saldo: number };

export function tablaAmortizacion(monto: number, tasaEa: number, meses: number, desde: Date): CuotaPlan[] {
  const i = tasaMensual(tasaEa);
  const cuota = cuotaFija(monto, tasaEa, meses);
  const plan: CuotaPlan[] = [];
  let saldo = monto;
  for (let n = 1; n <= meses; n++) {
    const interes = Math.round(saldo * i);
    const capital = n === meses ? saldo : cuota - interes;
    saldo -= capital;
    const fecha = new Date(desde);
    fecha.setMonth(fecha.getMonth() + n);
    plan.push({ numero: n, fecha_vencimiento: fecha.toISOString().slice(0, 10), capital, interes, saldo });
  }
  return plan;
}

/** Recomendación del motor de decisión: calificación de la central + capacidad de pago. */
export function recomendar(nivel: string, puntajeCentral: number, cuota: number, ingresos: number) {
  const relacion = Math.round((cuota / ingresos) * 1000) / 1000;
  const motivos: string[] = [];
  if (nivel === 'D' || nivel === 'E') motivos.push(`Calificación ${nivel} en la central de riesgo`);
  if (relacion > MAX_RELACION_CUOTA_INGRESO) {
    motivos.push(`La cuota es el ${Math.round(relacion * 100)} % de los ingresos (máximo ${MAX_RELACION_CUOTA_INGRESO * 100} %)`);
  }
  const puntaje = Math.max(0, Math.min(1000, Math.round(puntajeCentral + 50 - relacion * 300)));
  return { puntaje, relacion_cuota_ingreso: relacion, recomendacion: motivos.length ? 'rechazar' : 'aprobar', motivos };
}

/** Nivel de atribución: cada aprobador decide hasta su monto; por encima, escala al gerente. */
export function verificarAtribucion(montoAtribucion: number, monto: number): void {
  if (monto > montoAtribucion) {
    throw new ErrorNegocio(
      `El monto ($${monto.toLocaleString('es-CO')}) supera su atribución ($${montoAtribucion.toLocaleString('es-CO')}); la solicitud se escaló al gerente`, 403);
  }
}

/** Calificación de cartera por días de mora (escala de la Superfinanciera simplificada). */
export function calificacionCartera(diasMora: number): string {
  if (diasMora <= 30) return 'A';
  if (diasMora <= 60) return 'B';
  if (diasMora <= 90) return 'C';
  if (diasMora <= 180) return 'D';
  return 'E';
}

export function accionCobranza(diasMora: number): string {
  if (diasMora === 0) return 'Al día';
  if (diasMora <= 30) return 'Recordatorio por SMS y correo';
  if (diasMora <= 90) return 'Gestión telefónica y acuerdo de pago';
  return 'Cobro prejurídico';
}
