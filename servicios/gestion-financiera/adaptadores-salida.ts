// Adaptador de salida de Gestión financiera: repositorio PostgreSQL (esquema "finanzas").
import type { Bd } from '../compartido/bd.ts';
import { ErrorNegocio } from '../compartido/http.ts';
import type { RepositorioFinanzas } from './casos-uso.ts';
import { PUC } from './dominio.ts';

const anioActual = new Date().getFullYear();

export const DDL = `
CREATE SCHEMA IF NOT EXISTS finanzas;
CREATE TABLE IF NOT EXISTS finanzas.cuenta_contable (
  id_cuenta_contable SERIAL PRIMARY KEY,
  codigo_puc VARCHAR(12) NOT NULL UNIQUE,
  nombre VARCHAR(100) NOT NULL,
  naturaleza VARCHAR(7) NOT NULL
);
CREATE TABLE IF NOT EXISTS finanzas.asiento_contable (
  id_asiento SERIAL PRIMARY KEY,
  id_transaccion_origen INT UNIQUE,
  fecha DATE NOT NULL DEFAULT current_date,
  descripcion VARCHAR(150) NOT NULL,
  aprobado_por VARCHAR(40)
);
CREATE TABLE IF NOT EXISTS finanzas.detalle_asiento (
  id_detalle SERIAL PRIMARY KEY,
  id_asiento INT NOT NULL REFERENCES finanzas.asiento_contable(id_asiento),
  id_cuenta_contable INT NOT NULL REFERENCES finanzas.cuenta_contable(id_cuenta_contable),
  debito NUMERIC(18,2) NOT NULL DEFAULT 0,
  credito NUMERIC(18,2) NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS finanzas.presupuesto (
  id_presupuesto SERIAL PRIMARY KEY,
  id_cuenta_contable INT NOT NULL REFERENCES finanzas.cuenta_contable(id_cuenta_contable),
  anio INT NOT NULL,
  valor NUMERIC(18,2) NOT NULL,
  aprobado_por VARCHAR(40) NOT NULL,
  UNIQUE (id_cuenta_contable, anio)
);
CREATE TABLE IF NOT EXISTS finanzas.posicion_tesoreria (
  id_posicion SERIAL PRIMARY KEY,
  fecha TIMESTAMPTZ NOT NULL DEFAULT now(),
  liquidez NUMERIC(18,2) NOT NULL,
  encaje NUMERIC(18,2) NOT NULL
);
INSERT INTO finanzas.cuenta_contable (codigo_puc, nombre, naturaleza) VALUES
  ${PUC.map(([c, n, nat]) => `('${c}', '${n}', '${nat}')`).join(', ')}
ON CONFLICT (codigo_puc) DO NOTHING;
INSERT INTO finanzas.presupuesto (id_cuenta_contable, anio, valor, aprobado_por)
SELECT id_cuenta_contable, ${anioActual}, v.valor, 'director.felipe' FROM finanzas.cuenta_contable
JOIN (VALUES ('4102', 25000000), ('5102', 6000000)) AS v(codigo, valor) ON v.codigo = codigo_puc
ON CONFLICT (id_cuenta_contable, anio) DO NOTHING;`;

export function crearRepositorio(bd: Bd): RepositorioFinanzas {
  return {
    existeAsientoDe: async (id) =>
      !!(await bd.uno('SELECT 1 FROM finanzas.asiento_contable WHERE id_transaccion_origen = $1', [id])),

    guardarAsiento: (idTx, a, aprobadoPor) => bd.transaccion(async (tx) => {
      const asiento = await tx.uno<{ id_asiento: number }>(
        `INSERT INTO finanzas.asiento_contable (id_transaccion_origen, descripcion, aprobado_por)
         VALUES ($1, $2, $3) RETURNING id_asiento`, [idTx, a.descripcion.slice(0, 150), aprobadoPor]);
      for (const l of a.lineas) {
        const cuenta = await tx.uno<{ id_cuenta_contable: number }>(
          'SELECT id_cuenta_contable FROM finanzas.cuenta_contable WHERE codigo_puc = $1', [l.codigo]);
        if (!cuenta) throw new ErrorNegocio(`La cuenta PUC ${l.codigo} no existe`, 500);
        await tx.consulta(
          'INSERT INTO finanzas.detalle_asiento (id_asiento, id_cuenta_contable, debito, credito) VALUES ($1, $2, $3, $4)',
          [asiento!.id_asiento, cuenta.id_cuenta_contable, l.debito, l.credito]);
      }
      return asiento!.id_asiento;
    }),

    asientos: (limite) => bd.consulta(
      `SELECT a.id_asiento, a.id_transaccion_origen, a.fecha, a.descripcion, a.aprobado_por,
              json_agg(json_build_object('codigo_puc', c.codigo_puc, 'cuenta', c.nombre, 'debito', d.debito, 'credito', d.credito)
                       ORDER BY d.id_detalle) AS lineas
       FROM finanzas.asiento_contable a
       JOIN finanzas.detalle_asiento d USING (id_asiento)
       JOIN finanzas.cuenta_contable c USING (id_cuenta_contable)
       GROUP BY a.id_asiento ORDER BY a.id_asiento DESC LIMIT $1`, [limite]),

    asientosDe: (idTx) => bd.consulta(
      `SELECT a.id_asiento, a.fecha, a.descripcion,
              json_agg(json_build_object('codigo_puc', c.codigo_puc, 'cuenta', c.nombre, 'debito', d.debito, 'credito', d.credito)
                       ORDER BY d.id_detalle) AS lineas
       FROM finanzas.asiento_contable a JOIN finanzas.detalle_asiento d USING (id_asiento)
       JOIN finanzas.cuenta_contable c USING (id_cuenta_contable)
       WHERE a.id_transaccion_origen = $1 GROUP BY a.id_asiento`, [idTx]),

    contabilizadas: async (ids) => (await bd.consulta<{ id: number }>(
      'SELECT id_transaccion_origen AS id FROM finanzas.asiento_contable WHERE id_transaccion_origen = ANY($1::int[])', [ids]))
      .map((f) => f.id),

    saldos: (anio) => bd.consulta(
      `SELECT c.codigo_puc, c.nombre, c.naturaleza,
              COALESCE(sum(d.debito), 0) AS debitos, COALESCE(sum(d.credito), 0) AS creditos
       FROM finanzas.cuenta_contable c
       LEFT JOIN finanzas.detalle_asiento d ON d.id_cuenta_contable = c.id_cuenta_contable
         AND ($1::int IS NULL OR d.id_asiento IN (SELECT id_asiento FROM finanzas.asiento_contable
                                                  WHERE extract(year FROM fecha) = $1::int))
       GROUP BY c.id_cuenta_contable ORDER BY c.codigo_puc`, [anio ?? null]),

    presupuesto: (anio) => bd.consulta(
      `SELECT p.id_presupuesto, c.codigo_puc, c.nombre, p.valor, p.aprobado_por
       FROM finanzas.presupuesto p JOIN finanzas.cuenta_contable c USING (id_cuenta_contable)
       WHERE p.anio = $1 ORDER BY c.codigo_puc`, [anio]),

    fijarPresupuesto: async (anio, codigo, valor, aprobadoPor) => {
      const cuenta = await bd.uno<{ id_cuenta_contable: number }>(
        'SELECT id_cuenta_contable FROM finanzas.cuenta_contable WHERE codigo_puc = $1', [codigo]);
      if (!cuenta) throw new ErrorNegocio(`La cuenta PUC ${codigo} no existe`, 404);
      await bd.consulta(
        `INSERT INTO finanzas.presupuesto (id_cuenta_contable, anio, valor, aprobado_por) VALUES ($1, $2, $3, $4)
         ON CONFLICT (id_cuenta_contable, anio) DO UPDATE SET valor = EXCLUDED.valor, aprobado_por = EXCLUDED.aprobado_por`,
        [cuenta.id_cuenta_contable, anio, valor, aprobadoPor]);
    },

    guardarPosicion: (p) => bd.uno(
      'INSERT INTO finanzas.posicion_tesoreria (liquidez, encaje) VALUES ($1, $2) RETURNING *', [p.liquidez, p.encaje]),
    posiciones: () => bd.consulta('SELECT * FROM finanzas.posicion_tesoreria ORDER BY id_posicion DESC LIMIT 20'),
  };
}
