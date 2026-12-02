// Adaptadores de salida de Operaciones: repositorio PostgreSQL (esquema "operaciones")
// y clientes REST hacia Captación y Gestión financiera.
import type { Bd } from '../compartido/bd.ts';
import { llamar } from '../compartido/http.ts';
import type { RepositorioOperaciones, ServicioCaptacion, ServicioContabilidad } from './casos-uso.ts';
import { CANALES_INICIALES } from './dominio.ts';

export const DDL = `
CREATE SCHEMA IF NOT EXISTS operaciones;
CREATE TABLE IF NOT EXISTS operaciones.transaccion (
  id_transaccion SERIAL PRIMARY KEY,
  tipo VARCHAR(20) NOT NULL,
  canal VARCHAR(15) NOT NULL,
  valor NUMERIC(18,2) NOT NULL CHECK (valor > 0),
  id_cuenta_origen INT,
  id_cuenta_destino INT,
  id_cajero INT,
  id_oficina INT,
  estado VARCHAR(12) NOT NULL DEFAULT 'pendiente',
  motivo_rechazo VARCHAR(200),
  fecha TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS operaciones.convenio_recaudo (
  id_convenio SERIAL PRIMARY KEY,
  empresa VARCHAR(100) NOT NULL,
  codigo VARCHAR(20) NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS operaciones.pago_recaudo (
  id_pago SERIAL PRIMARY KEY,
  id_transaccion INT NOT NULL UNIQUE REFERENCES operaciones.transaccion(id_transaccion),
  id_convenio INT NOT NULL REFERENCES operaciones.convenio_recaudo(id_convenio),
  referencia VARCHAR(40) NOT NULL
);
CREATE TABLE IF NOT EXISTS operaciones.conciliacion (
  id_conciliacion SERIAL PRIMARY KEY,
  fuente VARCHAR(20) NOT NULL,
  fecha_corte DATE NOT NULL,
  diferencias INT NOT NULL,
  fecha_ejecucion TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS operaciones.detalle_conciliacion (
  id_detalle SERIAL PRIMARY KEY,
  id_conciliacion INT NOT NULL REFERENCES operaciones.conciliacion(id_conciliacion),
  id_transaccion INT NOT NULL REFERENCES operaciones.transaccion(id_transaccion),
  resultado VARCHAR(12) NOT NULL
);
INSERT INTO operaciones.convenio_recaudo (empresa, codigo) VALUES
  ('Energía Costa S.A. E.S.P.', 'ENE-001'), ('Acueducto Metropolitano', 'ACU-002'),
  ('Gas Natural Hogar', 'GAS-003'), ('Universidad privada - matrículas', 'EDU-004'), ('Impuesto predial distrital', 'IMP-005')
ON CONFLICT (codigo) DO NOTHING;
CREATE TABLE IF NOT EXISTS operaciones.canal (
  codigo VARCHAR(15) PRIMARY KEY,
  nombre VARCHAR(60) NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT true,
  tope_transaccion NUMERIC(18,2) NOT NULL,
  actualizado_por INT,
  fecha_actualizacion TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO operaciones.canal (codigo, nombre, tope_transaccion) VALUES
  ${CANALES_INICIALES.map(([c, n, t]) => `('${c}', '${n}', ${t})`).join(', ')}
ON CONFLICT (codigo) DO NOTHING;`;

export function crearRepositorio(bd: Bd): RepositorioOperaciones<Bd> {
  return {
    crear: (t) => bd.uno(
      `INSERT INTO operaciones.transaccion (tipo, canal, valor, id_cuenta_origen, id_cuenta_destino, id_cajero, id_oficina)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [t.tipo, t.canal, t.valor, t.id_cuenta_origen, t.id_cuenta_destino, t.id_cajero, t.id_oficina]) as any,
    marcar: (id, estado, motivo, tx = bd) => tx.uno(
      'UPDATE operaciones.transaccion SET estado = $2, motivo_rechazo = $3 WHERE id_transaccion = $1 RETURNING *',
      [id, estado, motivo?.slice(0, 200) ?? null]) as any,
    registrarPagoRecaudo: async (idTx, idConvenio, referencia, tx = bd) => {
      await tx.consulta('INSERT INTO operaciones.pago_recaudo (id_transaccion, id_convenio, referencia) VALUES ($1, $2, $3)',
        [idTx, idConvenio, referencia.slice(0, 40)]);
    },
    convenio: (id) => bd.uno('SELECT * FROM operaciones.convenio_recaudo WHERE id_convenio = $1', [id]),
    convenios: () => bd.consulta('SELECT * FROM operaciones.convenio_recaudo ORDER BY id_convenio'),
    canal: (codigo) => bd.uno('SELECT * FROM operaciones.canal WHERE codigo = $1', [codigo]),
    canales: () => bd.consulta("SELECT * FROM operaciones.canal ORDER BY array_position(ARRAY['web','app','empresarial','oficina'], codigo::text)"),
    configurarCanal: (codigo, activo, tope, idUsuario) => bd.uno(
      `UPDATE operaciones.canal SET activo = $2, tope_transaccion = $3, actualizado_por = $4, fecha_actualizacion = now()
       WHERE codigo = $1 RETURNING *`, [codigo, activo, tope, idUsuario]),
    obtener: (id) => bd.uno(
      `SELECT t.*, p.referencia, c.empresa AS convenio FROM operaciones.transaccion t
       LEFT JOIN operaciones.pago_recaudo p USING (id_transaccion) LEFT JOIN operaciones.convenio_recaudo c USING (id_convenio)
       WHERE t.id_transaccion = $1`, [id]),
    listar: ({ id_cuenta, limite }) => id_cuenta
      ? bd.consulta(
        `SELECT * FROM operaciones.transaccion WHERE id_cuenta_origen = $1 OR id_cuenta_destino = $1
         ORDER BY id_transaccion DESC LIMIT $2`, [id_cuenta, limite])
      : bd.consulta('SELECT * FROM operaciones.transaccion ORDER BY id_transaccion DESC LIMIT $1', [limite]),
    aplicadasDelDia: (fecha) => bd.consulta(
      `SELECT * FROM operaciones.transaccion WHERE estado = 'aplicada'
       AND fecha >= $1::date AND fecha < $1::date + 1 ORDER BY id_transaccion`, [fecha]),
    guardarConciliacion: (fecha, detalles) => bd.transaccion(async (tx) => {
      const diferencias = detalles.filter((d) => d.resultado !== 'conciliada').length;
      const c = await tx.uno<{ id_conciliacion: number }>(
        `INSERT INTO operaciones.conciliacion (fuente, fecha_corte, diferencias) VALUES ('contabilidad', $1, $2)
         RETURNING id_conciliacion`, [fecha, diferencias]);
      for (const d of detalles) {
        await tx.consulta('INSERT INTO operaciones.detalle_conciliacion (id_conciliacion, id_transaccion, resultado) VALUES ($1, $2, $3)',
          [c!.id_conciliacion, d.id_transaccion, d.resultado]);
      }
      return { id_conciliacion: c!.id_conciliacion, diferencias };
    }),
    conciliaciones: () => bd.consulta('SELECT * FROM operaciones.conciliacion ORDER BY id_conciliacion DESC LIMIT 50'),
    estadisticas: async () => ({
      por_tipo: await bd.consulta(
        `SELECT tipo, count(*)::int AS cantidad, COALESCE(sum(valor), 0) AS valor FROM operaciones.transaccion
         WHERE estado = 'aplicada' GROUP BY tipo ORDER BY valor DESC`),
      por_canal: await bd.consulta(
        `SELECT canal, count(*)::int AS cantidad FROM operaciones.transaccion WHERE estado = 'aplicada'
         GROUP BY canal ORDER BY cantidad DESC`),
      por_estado: await bd.consulta('SELECT estado, count(*)::int AS cantidad FROM operaciones.transaccion GROUP BY estado'),
    }),
    enTransaccion: (trabajo) => bd.transaccion(trabajo),
  };
}

export const servicioCaptacion: ServicioCaptacion = {
  mover: (actor, d) => llamar('captacion', '/interno/movimientos', { metodo: 'POST', cuerpo: d, actor, via: 'operaciones' }),
};

export const servicioContabilidad: ServicioContabilidad = {
  transaccionesContabilizadas: async (ids) => ids.length === 0 ? [] :
    llamar('gestion-financiera', '/interno/contabilizadas', { metodo: 'POST', cuerpo: { ids }, via: 'operaciones' }),
};
