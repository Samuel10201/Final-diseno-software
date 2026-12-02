// Reglas del servicio de ingeniería de datos (UC-018): organización del Data Lake, transformación
// de eventos a hechos del Data Warehouse y modelo predictivo de riesgo de impago.

/** Zona cruda del Data Lake particionada por fecha y tipo de evento (como en S3 + Glue / Athena). */
export function claveCruda(e: { id: number; tipo: string; fecha: string }): string {
  const dia = new Date(e.fecha).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }); // fecha de Colombia
  return `crudo/eventos/fecha=${dia}/tipo=${e.tipo}/${String(e.id).padStart(10, '0')}.json`;
}

export function particionDe(clave: string): { fecha: string; tipo: string } {
  const fecha = /fecha=([^/]+)/.exec(clave)?.[1] ?? '—';
  const tipo = /tipo=([^/]+)/.exec(clave)?.[1] ?? '—';
  return { fecha, tipo };
}

// ---------------------------------------------------------------- modelo de riesgo de impago
/**
 * Regresión logística con coeficientes fijos. En producción se entrenan con el histórico de cartera del
 * Data Lake (SageMaker); en el prototipo se documentan aquí para que la predicción sea explicable.
 */
export const COEFICIENTES = {
  intercepto: -3.2,
  meses_mora: 1.1, // por cada 30 días de mora
  relacion_cuota_ingreso: 4.0,
  cuotas_vencidas: 0.35,
  calificacion: { A: 0, B: 0.5, C: 1.2, D: 2.0, E: 2.8 } as Record<string, number>,
};

export type VariablesCredito = { dias_mora: number; cuotas_vencidas: number; cuota: number; ingresos_mensuales: number; nivel: string };

export function probabilidadImpago(v: VariablesCredito) {
  const relacion = v.ingresos_mensuales > 0 ? v.cuota / v.ingresos_mensuales : 1;
  const aportes = {
    mora: COEFICIENTES.meses_mora * (v.dias_mora / 30),
    capacidad_pago: COEFICIENTES.relacion_cuota_ingreso * relacion,
    cuotas_vencidas: COEFICIENTES.cuotas_vencidas * v.cuotas_vencidas,
    central_riesgo: COEFICIENTES.calificacion[v.nivel] ?? COEFICIENTES.calificacion.E,
  };
  const z = COEFICIENTES.intercepto + Object.values(aportes).reduce((s, a) => s + a, 0);
  const probabilidad = 1 / (1 + Math.exp(-z));
  const segmento = probabilidad < 0.1 ? 'bajo' : probabilidad < 0.3 ? 'medio' : 'alto';
  const principal = Object.entries(aportes).sort((a, b) => b[1] - a[1])[0][0];
  return { probabilidad: Math.round(probabilidad * 1000) / 1000, segmento, relacion_cuota_ingreso: Math.round(relacion * 1000) / 1000, factor_principal: principal };
}
