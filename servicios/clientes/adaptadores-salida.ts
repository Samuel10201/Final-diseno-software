// Adaptador de salida de Clientes (CRM): repositorio en PostgreSQL (esquema "clientes").
// El archivo de cada documento iría a S3; aquí se guarda su ruta.
import type { Bd } from '../compartido/bd.ts';
import type { EnviadorNotificaciones, RepositorioClientes } from './casos-uso.ts';

export const DDL = `
CREATE SCHEMA IF NOT EXISTS clientes;
CREATE TABLE IF NOT EXISTS clientes.cliente (
  id_cliente SERIAL PRIMARY KEY,
  tipo VARCHAR(10) NOT NULL CHECK (tipo IN ('persona', 'empresa')),
  documento VARCHAR(20) NOT NULL UNIQUE,
  nombre_razon_social VARCHAR(150) NOT NULL,
  ciudad VARCHAR(40) NOT NULL,
  segmento VARCHAR(20) NOT NULL,
  fecha_registro TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS clientes.vinculacion_kyc (
  id_vinculacion SERIAL PRIMARY KEY,
  id_cliente INT NOT NULL REFERENCES clientes.cliente(id_cliente),
  id_asesor INT NOT NULL,
  resultado VARCHAR(10) NOT NULL,
  nivel_riesgo_sarlaft VARCHAR(10) NOT NULL,
  motivo VARCHAR(150) NOT NULL,
  fecha_verificacion TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS clientes.expediente_digital (
  id_expediente SERIAL PRIMARY KEY,
  id_cliente INT NOT NULL UNIQUE REFERENCES clientes.cliente(id_cliente),
  fecha_actualizacion TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS clientes.documento_expediente (
  id_documento SERIAL PRIMARY KEY,
  id_expediente INT NOT NULL REFERENCES clientes.expediente_digital(id_expediente),
  tipo VARCHAR(30) NOT NULL,
  nombre VARCHAR(120) NOT NULL,
  ruta_s3 VARCHAR(200) NOT NULL,
  fecha TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS clientes.notificacion (
  id_notificacion SERIAL PRIMARY KEY,
  id_cliente INT NOT NULL REFERENCES clientes.cliente(id_cliente),
  id_evento BIGINT NOT NULL,
  canal VARCHAR(10) NOT NULL,
  asunto VARCHAR(100) NOT NULL,
  mensaje VARCHAR(300) NOT NULL,
  leida BOOLEAN NOT NULL DEFAULT false,
  fecha TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id_evento, id_cliente, asunto)
);`;

const ESTADO_KYC = `COALESCE((SELECT v.resultado FROM clientes.vinculacion_kyc v WHERE v.id_cliente = c.id_cliente
                    ORDER BY v.id_vinculacion DESC LIMIT 1), 'pendiente')`;

export function crearRepositorio(bd: Bd): RepositorioClientes {
  return {
    crear: (d) => bd.transaccion(async (tx) => {
      const c = await tx.uno(
        `INSERT INTO clientes.cliente (tipo, documento, nombre_razon_social, ciudad, segmento)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`, [d.tipo, d.documento, d.nombre_razon_social, d.ciudad, d.segmento]);
      await tx.consulta('INSERT INTO clientes.expediente_digital (id_cliente) VALUES ($1)', [c!.id_cliente]);
      return c as any;
    }),
    obtener: (id) => bd.uno('SELECT * FROM clientes.cliente WHERE id_cliente = $1', [id]),
    porDocumento: (doc) => bd.uno('SELECT * FROM clientes.cliente WHERE documento = $1', [doc]),
    buscar: (texto) => bd.consulta(
      `SELECT c.*, ${ESTADO_KYC} AS estado_kyc FROM clientes.cliente c
       WHERE c.nombre_razon_social ILIKE $1 OR c.documento LIKE $1 ORDER BY c.id_cliente DESC LIMIT 100`, [`%${texto}%`]),
    actualizar: (id, d) => bd.uno(
      `UPDATE clientes.cliente SET nombre_razon_social = $2, ciudad = $3, segmento = $4 WHERE id_cliente = $1 RETURNING *`,
      [id, d.nombre_razon_social, d.ciudad, d.segmento]) as any,
    registrarKyc: (v) => bd.uno(
      `INSERT INTO clientes.vinculacion_kyc (id_cliente, id_asesor, resultado, nivel_riesgo_sarlaft, motivo)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [v.id_cliente, v.id_asesor, v.resultado, v.nivel_riesgo_sarlaft, v.motivo]) as any,
    vinculaciones: (id) => bd.consulta(
      'SELECT * FROM clientes.vinculacion_kyc WHERE id_cliente = $1 ORDER BY id_vinculacion DESC', [id]),
    agregarDocumento: (id, tipo, nombre) => bd.transaccion(async (tx) => {
      const exp = await tx.uno<{ id_expediente: number }>(
        'UPDATE clientes.expediente_digital SET fecha_actualizacion = now() WHERE id_cliente = $1 RETURNING id_expediente', [id]);
      const ruta = `s3://erp-expedientes/${id}/${Date.now()}-${nombre.replace(/[^\w.-]/g, '_')}`;
      return (await tx.uno(
        `INSERT INTO clientes.documento_expediente (id_expediente, tipo, nombre, ruta_s3) VALUES ($1, $2, $3, $4) RETURNING *`,
        [exp!.id_expediente, tipo, nombre, ruta])) as any;
    }),
    documentos: (id) => bd.consulta(
      `SELECT d.* FROM clientes.documento_expediente d JOIN clientes.expediente_digital e USING (id_expediente)
       WHERE e.id_cliente = $1 ORDER BY d.id_documento DESC`, [id]),
    estadisticas: async () => ({
      por_tipo: await bd.consulta('SELECT tipo, count(*)::int AS cantidad FROM clientes.cliente GROUP BY tipo ORDER BY tipo'),
      por_ciudad: await bd.consulta('SELECT ciudad, count(*)::int AS cantidad FROM clientes.cliente GROUP BY ciudad ORDER BY cantidad DESC'),
      kyc: await bd.consulta(`SELECT ${ESTADO_KYC} AS estado, count(*)::int AS cantidad FROM clientes.cliente c GROUP BY 1`),
    }),
  };
}

/**
 * Envío de notificaciones. En producción el SMS sale por Amazon SNS y el correo por Amazon SES;
 * en el prototipo el envío queda en la tabla notificacion, que el cliente ve en el portal.
 */
export function crearEnviador(bd: Bd): EnviadorNotificaciones {
  return {
    enviar: async (idEvento, n) => {
      await bd.consulta(
        `INSERT INTO clientes.notificacion (id_cliente, id_evento, canal, asunto, mensaje) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id_evento, id_cliente, asunto) DO NOTHING`, [n.id_cliente, idEvento, n.canal, n.asunto, n.mensaje.slice(0, 300)]);
    },
    bandeja: (id) => bd.consulta('SELECT * FROM clientes.notificacion WHERE id_cliente = $1 ORDER BY id_notificacion DESC LIMIT 100', [id]),
    marcarLeida: async (idN, idCliente) => (await bd.consulta(
      'UPDATE clientes.notificacion SET leida = true WHERE id_notificacion = $1 AND id_cliente = $2 RETURNING 1', [idN, idCliente])).length > 0,
  };
}
