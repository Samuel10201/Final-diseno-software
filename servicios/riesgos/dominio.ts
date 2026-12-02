// Capa de entidades de Riesgos: CalificacionRiesgo, AlertaFraude, EventoRiesgoOperacional.
import { createHash } from 'node:crypto';

export type NivelRiesgo = 'A' | 'B' | 'C' | 'D' | 'E';

export type Calificacion = { id_cliente: number; puntaje_central: number; nivel: NivelRiesgo; fuente: string; fecha: string };

export type AlertaFraude = {
  id_alerta: string; id_cliente: number; id_transaccion: number; regla: string; descripcion: string;
  puntaje: number; valor: number; canal: string; estado: 'abierta' | 'cerrada'; id_oficial_riesgos: string | null;
  resolucion: string | null; fecha: string;
};

export function nivelDe(puntaje: number): NivelRiesgo {
  if (puntaje >= 800) return 'A';
  if (puntaje >= 700) return 'B';
  if (puntaje >= 600) return 'C';
  if (puntaje >= 500) return 'D';
  return 'E';
}

/**
 * Puntaje de la central de riesgo (Datacrédito / TransUnion en producción). Aquí se simula de
 * forma determinista a partir del documento: el mismo cliente siempre obtiene el mismo puntaje.
 */
export function puntajeCentral(documento: string): number {
  const h = createHash('sha256').update(documento).digest();
  return 420 + (h.readUInt16BE(0) % 531); // 420..950
}

export type TransaccionObservada = {
  id_transaccion: number; tipo: string; canal: string; valor: number; id_cliente_origen: number | null; fecha: string;
};

export const UMBRAL_DIGITAL = 10_000_000;
export const UMBRAL_EFECTIVO = 20_000_000;
export const VENTANA_MINUTOS = 10;
export const MAX_DEBITOS_VENTANA = 3;

/** Reglas de fraude y AML sobre una transacción y la actividad reciente del mismo cliente. */
export function evaluarFraude(t: TransaccionObservada, recientes: TransaccionObservada[]) {
  const alertas: { regla: string; descripcion: string; puntaje: number }[] = [];
  if (t.canal === 'sistema' || !t.id_cliente_origen) return alertas;
  if ((t.canal === 'web' || t.canal === 'app') && t.valor >= UMBRAL_DIGITAL) {
    alertas.push({ regla: 'monto_alto_digital', descripcion: `Débito de $${t.valor.toLocaleString('es-CO')} por canal ${t.canal}`, puntaje: 70 });
  }
  if (t.tipo === 'retiro' && t.valor >= UMBRAL_EFECTIVO) {
    alertas.push({ regla: 'efectivo_alto', descripcion: 'Retiro en efectivo por encima del umbral de reporte (AML)', puntaje: 55 });
  }
  const limite = new Date(t.fecha).getTime() - VENTANA_MINUTOS * 60_000;
  const enVentana = recientes.filter((r) => r.id_cliente_origen === t.id_cliente_origen && new Date(r.fecha).getTime() >= limite);
  if (enVentana.length >= MAX_DEBITOS_VENTANA) {
    alertas.push({ regla: 'rafaga_debitos', descripcion: `${enVentana.length} débitos en menos de ${VENTANA_MINUTOS} minutos`, puntaje: 60 });
  }
  return alertas;
}
