// Adaptadores de salida de ingeniería de datos: Data Lake sobre el almacenamiento de objetos (S3),
// Data Warehouse en esquema estrella (Redshift en producción) y clientes REST hacia Colocación y Riesgos.
import type { Bd } from '../compartido/bd.ts';
import type { Almacen } from '../compartido/almacen.ts';
import { llamar } from '../compartido/http.ts';
import type { DataLake, DataWarehouse, FuentesModelo } from './casos-uso.ts';

const BUCKET = 'erp-data-lake';

export const DDL = `
CREATE SCHEMA IF NOT EXISTS dw;
CREATE TABLE IF NOT EXISTS dw.dim_fecha (
  fecha DATE PRIMARY KEY,
  anio INT NOT NULL,
  mes INT NOT NULL,
  dia INT NOT NULL,
  dia_semana INT NOT NULL
);
CREATE TABLE IF NOT EXISTS dw.hecho_transaccion (
  id_transaccion INT PRIMARY KEY,
  fecha DATE NOT NULL REFERENCES dw.dim_fecha(fecha),
  tipo VARCHAR(20) NOT NULL,
  canal VARCHAR(15) NOT NULL,
  valor NUMERIC(18,2) NOT NULL,
  id_cliente_origen INT,
  id_cliente_destino INT
);
CREATE TABLE IF NOT EXISTS dw.hecho_credito (
  id_credito INT PRIMARY KEY,
  fecha_desembolso DATE NOT NULL REFERENCES dw.dim_fecha(fecha),
  id_cliente INT NOT NULL,
  linea VARCHAR(20) NOT NULL,
  monto NUMERIC(18,2) NOT NULL,
  cuotas_pagadas INT NOT NULL DEFAULT 0,
  valor_pagado NUMERIC(18,2) NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS dw.cuota_cargada (
  id_transaccion INT PRIMARY KEY
);`;

export function crearLago(almacen: Almacen): DataLake {
  return {
    guardar: async (clave, contenido) => {
      await almacen.poner(BUCKET, clave, contenido);
    },
    listar: (prefijo) => almacen.listar(BUCKET, prefijo),
    leer: (clave) => almacen.obtener(BUCKET, clave),
  };
}

export function crearWarehouse(bd: Bd): DataWarehouse {
  return {
    cargarEvento: (e) => bd.transaccion(async (tx) => {
      const fecha = new Date(e.fecha).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
      await tx.consulta(
        `INSERT INTO dw.dim_fecha (fecha, anio, mes, dia, dia_semana)
         VALUES ($1::date, extract(year FROM $1::date), extract(month FROM $1::date), extract(day FROM $1::date), extract(isodow FROM $1::date))
         ON CONFLICT (fecha) DO NOTHING`, [fecha]);
      const d = e.datos;
      if (e.tipo === 'transaccion.registrada') {
        await tx.consulta(
          `INSERT INTO dw.hecho_transaccion (id_transaccion, fecha, tipo, canal, valor, id_cliente_origen, id_cliente_destino)
           VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id_transaccion) DO NOTHING`,
          [d.id_transaccion, fecha, d.tipo, d.canal, d.valor, d.id_cliente_origen, d.id_cliente_destino]);
      } else if (e.tipo === 'credito.desembolsado') {
        await tx.consulta(
          `INSERT INTO dw.hecho_credito (id_credito, fecha_desembolso, id_cliente, linea, monto) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (id_credito) DO NOTHING`, [d.id_credito, fecha, d.id_cliente, d.linea ?? 'sin_dato', d.monto]);
      } else if (e.tipo === 'cuota.pagada') {
        // cuota_cargada evita sumar dos veces la misma cuota si el evento se reprocesa
        const nueva = await tx.consulta('INSERT INTO dw.cuota_cargada VALUES ($1) ON CONFLICT DO NOTHING RETURNING 1', [d.id_transaccion]);
        if (nueva.length) {
          await tx.consulta('UPDATE dw.hecho_credito SET cuotas_pagadas = cuotas_pagadas + 1, valor_pagado = valor_pagado + $2 WHERE id_credito = $1',
            [d.id_credito, d.valor]);
        }
      }
    }),
    transaccionesPorDia: () => bd.consulta(
      `SELECT f.fecha, h.tipo, count(*)::int AS cantidad, sum(h.valor) AS valor
       FROM dw.hecho_transaccion h JOIN dw.dim_fecha f USING (fecha)
       GROUP BY f.fecha, h.tipo ORDER BY f.fecha DESC, valor DESC LIMIT 100`),
    creditosPorLinea: () => bd.consulta(
      `SELECT linea, count(*)::int AS creditos, sum(monto) AS desembolsado, sum(valor_pagado) AS recaudado, sum(cuotas_pagadas)::int AS cuotas_pagadas
       FROM dw.hecho_credito GROUP BY linea ORDER BY desembolsado DESC`),
    resumen: async () => (await bd.uno(
      `SELECT (SELECT count(*) FROM dw.hecho_transaccion)::int AS hechos_transaccion,
              (SELECT count(*) FROM dw.hecho_credito)::int AS hechos_credito,
              (SELECT count(*) FROM dw.dim_fecha)::int AS dias`)) as any,
  };
}

export const fuentes: FuentesModelo = {
  cartera: () => llamar('colocacion', '/interno/cartera-modelo', { via: 'ingenieria-datos' }),
  calificacion: (id) => llamar('riesgos', `/interno/calificacion/${id}`, { via: 'ingenieria-datos' }),
};
