// Casos de uso de ingeniería de datos: UC-018 Gestionar Data Lake y BI
// (ingesta cruda, ETL al Data Warehouse, consultas analíticas y modelo predictivo).
import type { Actor } from '../compartido/http.ts';
import { exigirRol } from '../compartido/http.ts';
import type { Evento } from '../compartido/bus-eventos.ts';
import type { InfoObjeto } from '../compartido/almacen.ts';
import { COEFICIENTES, claveCruda, particionDe, probabilidadImpago } from './dominio.ts';

// ---- puertos de salida
export interface DataLake {
  guardar(clave: string, contenido: unknown): Promise<void>;
  listar(prefijo: string): Promise<InfoObjeto[]>;
  leer(clave: string): Promise<unknown>;
}
export interface DataWarehouse {
  cargarEvento(e: Evento): Promise<void>; // ETL incremental: dimensiones y hechos
  transaccionesPorDia(): Promise<unknown[]>;
  creditosPorLinea(): Promise<unknown[]>;
  resumen(): Promise<{ hechos_transaccion: number; hechos_credito: number; dias: number }>;
}
export interface FuentesModelo {
  cartera(): Promise<{ id_credito: number; numero: string; id_cliente: number; linea: string; saldo_capital: number; dias_mora: number;
    cuotas_vencidas: number; cuota: number; ingresos_mensuales: number }[]>;
  calificacion(idCliente: number): Promise<{ nivel: string; puntaje_central: number }>;
}

const ANALITICA = ['gerente', 'director_fin', 'oficial_riesgos', 'admin_ti'] as const;

export function crearCasosDatos(dep: { lago: DataLake; dw: DataWarehouse; fuentes: FuentesModelo }) {
  const { lago, dw, fuentes } = dep;

  return {
    /** Consumidor del bus: cada evento va crudo al Data Lake y transformado al Data Warehouse. */
    async ingerir(e: Evento) {
      await lago.guardar(claveCruda(e), e);
      await dw.cargarEvento(e);
    },

    async dataLake(actor: Actor) {
      exigirRol(actor, ...ANALITICA);
      const objetos = await lago.listar('crudo/');
      const porFecha: Record<string, { objetos: number; bytes: number }> = {};
      const porTipo: Record<string, number> = {};
      for (const o of objetos) {
        const p = particionDe(o.clave);
        porFecha[p.fecha] ??= { objetos: 0, bytes: 0 };
        porFecha[p.fecha].objetos += 1;
        porFecha[p.fecha].bytes += o.bytes;
        porTipo[p.tipo] = (porTipo[p.tipo] ?? 0) + 1;
      }
      return {
        bucket: 'erp-data-lake',
        objetos: objetos.length,
        bytes: objetos.reduce((s, o) => s + o.bytes, 0),
        particiones_fecha: Object.entries(porFecha).map(([fecha, v]) => ({ fecha, ...v })).sort((a, b) => b.fecha.localeCompare(a.fecha)),
        por_tipo: Object.entries(porTipo).map(([tipo, n]) => ({ tipo, objetos: n })).sort((a, b) => b.objetos - a.objetos),
        recientes: [...objetos].sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime()).slice(0, 10),
      };
    },

    async objeto(actor: Actor, clave: string) {
      exigirRol(actor, ...ANALITICA);
      return lago.leer(clave);
    },

    async warehouse(actor: Actor) {
      exigirRol(actor, ...ANALITICA);
      return { resumen: await dw.resumen(), transacciones_por_dia: await dw.transaccionesPorDia(), creditos_por_linea: await dw.creditosPorLinea() };
    },

    /** Modelo predictivo: probabilidad de impago de cada crédito vigente. */
    async modeloImpago(actor: Actor) {
      exigirRol(actor, ...ANALITICA);
      const filas = [];
      for (const c of await fuentes.cartera()) {
        const cal = await fuentes.calificacion(c.id_cliente);
        filas.push({ ...c, nivel: cal.nivel, puntaje_central: cal.puntaje_central, ...probabilidadImpago({ ...c, nivel: cal.nivel }) });
      }
      return { coeficientes: COEFICIENTES, creditos: filas.sort((a, b) => b.probabilidad - a.probabilidad) };
    },

    async estadisticas() {
      const r = await dw.resumen();
      return { objetos_data_lake: (await lago.listar('crudo/')).length, ...r };
    },
  };
}
