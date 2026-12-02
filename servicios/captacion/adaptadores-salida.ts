// Adaptadores de salida de Captación: repositorio PostgreSQL (esquema "captacion"),
// caché de saldos (ElastiCache Redis en el diseño) y clientes REST hacia Clientes y Operaciones.
import type { Bd } from '../compartido/bd.ts';
import { llamar } from '../compartido/http.ts';
import { ErrorNegocio } from '../compartido/nucleo.ts';
import type { CacheSaldos, RepositorioCaptacion, ServicioClientes, ServicioOperaciones } from './casos-uso.ts';

export const DDL = `
CREATE SCHEMA IF NOT EXISTS captacion;
CREATE TABLE IF NOT EXISTS captacion.producto_captacion (
  id_producto SERIAL PRIMARY KEY,
  tipo VARCHAR(15) NOT NULL UNIQUE,
  nombre VARCHAR(60) NOT NULL,
  tasa_ea NUMERIC(6,3) NOT NULL
);
CREATE TABLE IF NOT EXISTS captacion.cuenta (
  id_cuenta SERIAL PRIMARY KEY,
  id_producto INT NOT NULL REFERENCES captacion.producto_captacion(id_producto),
  id_cliente INT NOT NULL,
  numero VARCHAR(20) NOT NULL UNIQUE,
  tipo VARCHAR(10) NOT NULL,
  saldo NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (saldo >= 0),
  estado VARCHAR(10) NOT NULL DEFAULT 'activa',
  ciudad VARCHAR(40) NOT NULL,
  fecha_apertura TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS captacion.cdt (
  id_cdt SERIAL PRIMARY KEY,
  id_producto INT NOT NULL REFERENCES captacion.producto_captacion(id_producto),
  id_cliente INT NOT NULL,
  id_cuenta_origen INT NOT NULL REFERENCES captacion.cuenta(id_cuenta),
  monto NUMERIC(18,2) NOT NULL,
  plazo_dias INT NOT NULL,
  tasa_ea NUMERIC(6,3) NOT NULL,
  fecha_vencimiento DATE NOT NULL,
  estado VARCHAR(15) NOT NULL DEFAULT 'constituyendo',
  id_transaccion INT
);
CREATE TABLE IF NOT EXISTS captacion.movimiento (
  id_movimiento SERIAL PRIMARY KEY,
  id_cuenta INT NOT NULL REFERENCES captacion.cuenta(id_cuenta),
  id_transaccion INT NOT NULL,
  tipo VARCHAR(10) NOT NULL,
  concepto VARCHAR(30) NOT NULL,
  valor NUMERIC(18,2) NOT NULL,
  saldo_resultante NUMERIC(18,2) NOT NULL,
  fecha TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id_cuenta, id_transaccion, tipo)
);
CREATE TABLE IF NOT EXISTS captacion.liquidacion_interes (
  id_liquidacion SERIAL PRIMARY KEY,
  id_cuenta INT NOT NULL REFERENCES captacion.cuenta(id_cuenta),
  periodo VARCHAR(7) NOT NULL,
  valor NUMERIC(18,2) NOT NULL,
  id_transaccion INT NOT NULL,
  UNIQUE (id_cuenta, periodo)
);
INSERT INTO captacion.producto_captacion (tipo, nombre, tasa_ea) VALUES
  ('ahorro', 'Cuenta de ahorros', 1.5), ('corriente', 'Cuenta corriente', 0), ('cdt', 'Certificado de depósito a término', 0)
ON CONFLICT (tipo) DO NOTHING;`;

const CDT = 'SELECT *, fecha_vencimiento <= CURRENT_DATE AS vencido FROM captacion.cdt';

export function crearRepositorio(bd: Bd): RepositorioCaptacion {
  return {
    productoPorTipo: async (tipo) => {
      const p = await bd.uno('SELECT * FROM captacion.producto_captacion WHERE tipo = $1', [tipo]);
      if (!p) throw new ErrorNegocio(`No existe el producto ${tipo}`, 500);
      return p as any;
    },
    productos: () => bd.consulta('SELECT * FROM captacion.producto_captacion ORDER BY id_producto'),
    siguienteIdCuenta: async () =>
      (await bd.uno<{ id: number }>("SELECT nextval('captacion.cuenta_id_cuenta_seq')::int AS id"))!.id,
    crearCuenta: (c) => bd.uno(
      `INSERT INTO captacion.cuenta (id_cuenta, id_producto, id_cliente, numero, tipo, ciudad)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [c.id_cuenta, c.id_producto, c.id_cliente, c.numero, c.tipo, c.ciudad]) as any,
    cuenta: (id) => bd.uno('SELECT * FROM captacion.cuenta WHERE id_cuenta = $1', [id]),
    cuentaPorNumero: (n) => bd.uno('SELECT * FROM captacion.cuenta WHERE numero = $1', [n]),
    cuentas: (idCliente) => idCliente
      ? bd.consulta('SELECT * FROM captacion.cuenta WHERE id_cliente = $1 ORDER BY id_cuenta', [idCliente])
      : bd.consulta('SELECT * FROM captacion.cuenta ORDER BY id_cuenta DESC LIMIT 200'),
    movimientos: (id, limite) => bd.consulta(
      'SELECT * FROM captacion.movimiento WHERE id_cuenta = $1 ORDER BY id_movimiento DESC LIMIT $2', [id, limite]),

    aplicarMovimiento: (idCuenta, idTx, tipo, concepto, calcular, idClienteEsperado) => bd.transaccion(async (tx) => {
      const cuenta = await tx.uno<any>('SELECT * FROM captacion.cuenta WHERE id_cuenta = $1 FOR UPDATE', [idCuenta]);
      if (!cuenta) throw new ErrorNegocio(`No existe la cuenta ${idCuenta}`, 404);
      if (idClienteEsperado !== null && cuenta.id_cliente !== idClienteEsperado) {
        throw new ErrorNegocio('La cuenta de origen no pertenece al cliente autenticado', 403);
      }
      const previo = await tx.uno<any>(
        'SELECT * FROM captacion.movimiento WHERE id_cuenta = $1 AND id_transaccion = $2 AND tipo = $3', [idCuenta, idTx, tipo]);
      if (previo) return { cuenta, movimiento: previo }; // reintento de la misma transacción
      const saldo = calcular(cuenta);
      const actualizada = await tx.uno<any>('UPDATE captacion.cuenta SET saldo = $2 WHERE id_cuenta = $1 RETURNING *', [idCuenta, saldo]);
      const movimiento = await tx.uno<any>(
        `INSERT INTO captacion.movimiento (id_cuenta, id_transaccion, tipo, concepto, valor, saldo_resultante)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`, [idCuenta, idTx, tipo, concepto, Math.abs(saldo - cuenta.saldo), saldo]);
      return { cuenta: actualizada, movimiento };
    }),

    crearCdt: (c) => bd.uno(
      `INSERT INTO captacion.cdt (id_producto, id_cliente, id_cuenta_origen, monto, plazo_dias, tasa_ea, fecha_vencimiento)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [c.id_producto, c.id_cliente, c.id_cuenta_origen, c.monto, c.plazo_dias, c.tasa_ea, c.fecha_vencimiento]) as any,
    activarCdt: (id, idTx) => bd.uno(
      "UPDATE captacion.cdt SET estado = 'activo', id_transaccion = $2 WHERE id_cdt = $1 RETURNING *", [id, idTx]) as any,
    anularCdt: async (id) => {
      await bd.consulta("UPDATE captacion.cdt SET estado = 'anulado' WHERE id_cdt = $1", [id]);
    },
    cdts: (idCliente) => idCliente
      ? bd.consulta(`${CDT} WHERE id_cliente = $1 AND estado <> 'anulado' ORDER BY id_cdt DESC`, [idCliente])
      : bd.consulta(`${CDT} WHERE estado <> 'anulado' ORDER BY id_cdt DESC LIMIT 200`),
    cdt: (id) => bd.uno(`${CDT} WHERE id_cdt = $1`, [id]),
    cambiarEstadoCdt: async (id, de, a) =>
      (await bd.consulta('UPDATE captacion.cdt SET estado = $3 WHERE id_cdt = $1 AND estado = $2 RETURNING 1', [id, de, a])).length > 0,
    cuentasALiquidar: (periodo) => bd.consulta(
      `SELECT c.*, p.tasa_ea FROM captacion.cuenta c JOIN captacion.producto_captacion p USING (id_producto)
       WHERE c.tipo = 'ahorro' AND c.estado = 'activa' AND c.saldo > 0 AND p.tasa_ea > 0
         AND NOT EXISTS (SELECT 1 FROM captacion.liquidacion_interes l WHERE l.id_cuenta = c.id_cuenta AND l.periodo = $1)
       ORDER BY c.id_cuenta`, [periodo]),
    registrarLiquidacion: async (idCuenta, periodo, valor, idTx) => {
      await bd.consulta(
        'INSERT INTO captacion.liquidacion_interes (id_cuenta, periodo, valor, id_transaccion) VALUES ($1, $2, $3, $4)',
        [idCuenta, periodo, valor, idTx]);
    },
    estadisticas: async () => ({
      cuentas: await bd.consulta(
        `SELECT tipo, count(*)::int AS cantidad, COALESCE(sum(saldo), 0) AS saldo FROM captacion.cuenta
         WHERE estado = 'activa' GROUP BY tipo ORDER BY tipo`),
      por_ciudad: await bd.consulta(
        `SELECT ciudad, COALESCE(sum(saldo), 0) AS saldo FROM captacion.cuenta GROUP BY ciudad ORDER BY saldo DESC`),
      cdt: await bd.uno(
        "SELECT count(*)::int AS cantidad, COALESCE(sum(monto), 0) AS monto FROM captacion.cdt WHERE estado = 'activo'"),
    }),
  };
}

/** Caché de saldos con vencimiento (en producción: Amazon ElastiCache for Redis). */
export function crearCacheSaldos(ttlMs = 30_000): CacheSaldos {
  const datos = new Map<number, { saldo: number; vence: number }>();
  return {
    obtener(id) {
      const d = datos.get(id);
      if (!d || d.vence < Date.now()) return undefined;
      return d.saldo;
    },
    guardar(id, saldo) {
      datos.set(id, { saldo, vence: Date.now() + ttlMs });
    },
    invalidar(id) {
      datos.delete(id);
    },
    limpiar() {
      datos.clear();
    },
  };
}

export const servicioClientes: ServicioClientes = {
  habilitacion: (id) => llamar('clientes', `/interno/clientes/${id}/habilitacion`, { via: 'captacion' }),
};

export const servicioOperaciones: ServicioOperaciones = {
  registrar: (actor, solicitud) =>
    llamar('operaciones', '/transacciones', { metodo: 'POST', cuerpo: solicitud, actor, via: 'captacion' }),
};
