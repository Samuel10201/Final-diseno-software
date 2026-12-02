// Adaptadores de salida de Colocación: repositorio PostgreSQL (esquema "colocacion") y clientes REST
// hacia Clientes, Riesgos, Captación y Operaciones.
import type { Bd } from '../compartido/bd.ts';
import { llamar } from '../compartido/http.ts';
import type { Externos, RepositorioColocacion } from './casos-uso.ts';

export const DDL = `
CREATE SCHEMA IF NOT EXISTS colocacion;
CREATE TABLE IF NOT EXISTS colocacion.solicitud_credito (
  id_solicitud SERIAL PRIMARY KEY,
  id_cliente INT NOT NULL,
  linea VARCHAR(20) NOT NULL,
  monto NUMERIC(18,2) NOT NULL,
  plazo_meses INT NOT NULL,
  ingresos_mensuales NUMERIC(18,2) NOT NULL,
  estado VARCHAR(12) NOT NULL DEFAULT 'radicada',
  fecha TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS colocacion.evaluacion_credito (
  id_evaluacion SERIAL PRIMARY KEY,
  id_solicitud INT NOT NULL REFERENCES colocacion.solicitud_credito(id_solicitud),
  id_analista VARCHAR(40) NOT NULL,
  puntaje INT NOT NULL,
  decision VARCHAR(20) NOT NULL,
  nivel_atribucion VARCHAR(15) NOT NULL,
  observacion VARCHAR(300) NOT NULL,
  fecha TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS colocacion.credito (
  id_credito SERIAL PRIMARY KEY,
  id_solicitud INT NOT NULL UNIQUE REFERENCES colocacion.solicitud_credito(id_solicitud),
  numero VARCHAR(20) NOT NULL UNIQUE,
  monto NUMERIC(18,2) NOT NULL,
  tasa_ea NUMERIC(6,3) NOT NULL,
  saldo_capital NUMERIC(18,2) NOT NULL,
  dias_mora INT NOT NULL DEFAULT 0,
  id_aprobador VARCHAR(40) NOT NULL,
  estado VARCHAR(12) NOT NULL DEFAULT 'aprobado'
);
CREATE TABLE IF NOT EXISTS colocacion.cuota (
  id_cuota SERIAL PRIMARY KEY,
  id_credito INT NOT NULL REFERENCES colocacion.credito(id_credito),
  numero INT NOT NULL,
  fecha_vencimiento DATE NOT NULL,
  capital NUMERIC(18,2) NOT NULL,
  interes NUMERIC(18,2) NOT NULL,
  estado VARCHAR(10) NOT NULL DEFAULT 'pendiente',
  id_transaccion_pago INT,
  UNIQUE (id_credito, numero)
);
CREATE TABLE IF NOT EXISTS colocacion.desembolso (
  id_desembolso SERIAL PRIMARY KEY,
  id_credito INT NOT NULL REFERENCES colocacion.credito(id_credito),
  id_cuenta_destino INT NOT NULL,
  valor NUMERIC(18,2) NOT NULL,
  id_transaccion INT NOT NULL,
  fecha TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

const CREDITO_CON_SOLICITUD = `
  SELECT c.*, s.id_cliente, s.linea, s.plazo_meses FROM colocacion.credito c
  JOIN colocacion.solicitud_credito s USING (id_solicitud)`;

export function crearRepositorio(bd: Bd): RepositorioColocacion {
  return {
    crearSolicitud: (s) => bd.uno(
      `INSERT INTO colocacion.solicitud_credito (id_cliente, linea, monto, plazo_meses, ingresos_mensuales)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`, [s.id_cliente, s.linea, s.monto, s.plazo_meses, s.ingresos_mensuales]) as any,
    solicitud: (id) => bd.uno('SELECT * FROM colocacion.solicitud_credito WHERE id_solicitud = $1', [id]),
    solicitudes: ({ id_cliente, estado }) => bd.consulta(
      `SELECT s.*, (SELECT row_to_json(e) FROM colocacion.evaluacion_credito e WHERE e.id_solicitud = s.id_solicitud
                    ORDER BY e.id_evaluacion DESC LIMIT 1) AS ultima_evaluacion
       FROM colocacion.solicitud_credito s
       WHERE ($1::int IS NULL OR s.id_cliente = $1) AND ($2::text IS NULL OR s.estado = $2)
       ORDER BY s.id_solicitud DESC LIMIT 200`, [id_cliente ?? null, estado ?? null]),
    cambiarEstado: async (id, estado) => {
      await bd.consulta('UPDATE colocacion.solicitud_credito SET estado = $2 WHERE id_solicitud = $1', [id, estado]);
    },
    registrarEvaluacion: (e) => bd.uno(
      `INSERT INTO colocacion.evaluacion_credito (id_solicitud, id_analista, puntaje, decision, nivel_atribucion, observacion)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [e.id_solicitud, e.id_analista, e.puntaje, e.decision, e.nivel_atribucion, e.observacion.slice(0, 300)]),
    evaluaciones: (id) => bd.consulta('SELECT * FROM colocacion.evaluacion_credito WHERE id_solicitud = $1 ORDER BY id_evaluacion', [id]),
    crearCredito: (c) => bd.uno(
      `WITH n AS (SELECT nextval('colocacion.credito_id_credito_seq')::int AS id)
       INSERT INTO colocacion.credito (id_credito, id_solicitud, numero, monto, tasa_ea, saldo_capital, id_aprobador)
       SELECT n.id, $1, 'CR-' || lpad(n.id::text, 8, '0'), $2, $3, $4, $5 FROM n RETURNING *`,
      [c.id_solicitud, c.monto, c.tasa_ea, c.saldo_capital, c.id_aprobador]) as any,
    credito: (id) => bd.uno(`${CREDITO_CON_SOLICITUD} WHERE c.id_credito = $1`, [id]),
    creditos: (idCliente) => idCliente
      ? bd.consulta(`${CREDITO_CON_SOLICITUD} WHERE s.id_cliente = $1 ORDER BY c.id_credito DESC`, [idCliente])
      : bd.consulta(`${CREDITO_CON_SOLICITUD} ORDER BY c.id_credito DESC LIMIT 200`),
    registrarDesembolso: (idCredito, idCuenta, valor, idTx, plan, fecha) => bd.transaccion(async (tx) => {
      await tx.consulta(
        'INSERT INTO colocacion.desembolso (id_credito, id_cuenta_destino, valor, id_transaccion, fecha) VALUES ($1, $2, $3, $4, $5)',
        [idCredito, idCuenta, valor, idTx, fecha]);
      for (const q of plan) {
        await tx.consulta(
          'INSERT INTO colocacion.cuota (id_credito, numero, fecha_vencimiento, capital, interes) VALUES ($1, $2, $3, $4, $5)',
          [idCredito, q.numero, q.fecha_vencimiento, q.capital, q.interes]);
      }
      await tx.consulta("UPDATE colocacion.credito SET estado = 'vigente' WHERE id_credito = $1", [idCredito]);
      await tx.consulta(
        `UPDATE colocacion.solicitud_credito SET estado = 'desembolsada'
         WHERE id_solicitud = (SELECT id_solicitud FROM colocacion.credito WHERE id_credito = $1)`, [idCredito]);
    }),
    cuotas: (id) => bd.consulta('SELECT * FROM colocacion.cuota WHERE id_credito = $1 ORDER BY numero', [id]),
    pagarCuota: (idCuota, idTx) => bd.transaccion(async (tx) => {
      const q = await tx.uno<{ id_credito: number; capital: number }>(
        `UPDATE colocacion.cuota SET estado = 'pagada', id_transaccion_pago = $2 WHERE id_cuota = $1 RETURNING id_credito, capital`,
        [idCuota, idTx]);
      await tx.consulta(
        `UPDATE colocacion.credito SET saldo_capital = saldo_capital - $2,
           estado = CASE WHEN NOT EXISTS (SELECT 1 FROM colocacion.cuota WHERE id_credito = $1 AND estado = 'pendiente')
                         THEN 'cancelado' ELSE estado END
         WHERE id_credito = $1`, [q!.id_credito, q!.capital]);
    }),
    cartera: () => bd.consulta(
      `${CREDITO_CON_SOLICITUD.replace('SELECT c.*', `SELECT c.*,
         (SELECT min(fecha_vencimiento) FROM colocacion.cuota q WHERE q.id_credito = c.id_credito
            AND q.estado = 'pendiente' AND q.fecha_vencimiento < current_date) AS vencida_desde,
         (SELECT count(*)::int FROM colocacion.cuota q WHERE q.id_credito = c.id_credito
            AND q.estado = 'pendiente' AND q.fecha_vencimiento < current_date) AS cuotas_vencidas`)}
       WHERE c.estado = 'vigente' ORDER BY c.id_credito`),
    actualizarMora: async (id, dias) => {
      await bd.consulta('UPDATE colocacion.credito SET dias_mora = $2 WHERE id_credito = $1', [id, dias]);
    },
    estadisticas: async () => ({
      por_linea: await bd.consulta(
        `SELECT s.linea, count(*)::int AS creditos, COALESCE(sum(c.saldo_capital), 0) AS saldo
         FROM colocacion.credito c JOIN colocacion.solicitud_credito s USING (id_solicitud)
         WHERE c.estado = 'vigente' GROUP BY s.linea ORDER BY saldo DESC`),
      solicitudes: await bd.consulta('SELECT estado, count(*)::int AS cantidad FROM colocacion.solicitud_credito GROUP BY estado'),
      en_mora: await bd.uno(
        `SELECT count(*)::int AS creditos, COALESCE(sum(c.saldo_capital), 0) AS saldo FROM colocacion.credito c
         WHERE c.estado = 'vigente' AND EXISTS (SELECT 1 FROM colocacion.cuota q WHERE q.id_credito = c.id_credito
           AND q.estado = 'pendiente' AND q.fecha_vencimiento < current_date - 30)`),
    }),
  };
}

export const externos: Externos = {
  habilitacion: (id) => llamar('clientes', `/interno/clientes/${id}/habilitacion`, { via: 'colocacion' }),
  calificacion: (id) => llamar('riesgos', `/interno/calificacion/${id}`, { via: 'colocacion' }),
  transaccion: (actor, s) => llamar('operaciones', '/transacciones', { metodo: 'POST', cuerpo: s, actor, via: 'colocacion' }),
  cuenta: (actor, id) => llamar('captacion', `/cuentas/${id}`, { actor, via: 'colocacion' }),
};
