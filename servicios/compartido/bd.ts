// Adaptador de salida hacia PostgreSQL (Aurora PostgreSQL en el diseño).
// Cada microservicio abre su propio pool y solo toca su esquema: es dueño de sus datos.
import pg from 'pg';

// numeric y bigint llegan como texto: se convierten a número (pesos sin decimales).
pg.types.setTypeParser(1700, (v) => parseFloat(v));
pg.types.setTypeParser(20, (v) => parseInt(v, 10));

export type Fila = Record<string, any>;

export interface Bd {
  consulta<T = Fila>(sql: string, params?: unknown[]): Promise<T[]>;
  uno<T = Fila>(sql: string, params?: unknown[]): Promise<T | null>;
  transaccion<R>(trabajo: (tx: Bd) => Promise<R>): Promise<R>;
}

type Ejecutor = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> };

function envolver(ejecutor: Ejecutor, transaccion: Bd['transaccion']): Bd {
  return {
    async consulta(sql, params = []) {
      return (await ejecutor.query(sql, params)).rows;
    },
    async uno(sql, params = []) {
      return (await ejecutor.query(sql, params)).rows[0] ?? null;
    },
    transaccion,
  };
}

export function crearBd(nombreServicio: string): Bd {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL ?? 'postgres://erp:erp@localhost:5433/erp',
    max: 4,
    ssl: process.env.PGSSL === '1' ? { rejectUnauthorized: false } : undefined,
    application_name: nombreServicio,
    options: '-c TimeZone=America/Bogota', // "hoy" y los cortes contables son los de Colombia
  });
  pool.on('error', (e) => console.error(`[${nombreServicio}] error en la conexión a la base de datos: ${e.message}`));

  const transaccion: Bd['transaccion'] = async (trabajo) => {
    const cliente = await pool.connect();
    try {
      await cliente.query('BEGIN');
      const tx: Bd = envolver(cliente, (t) => t(tx));
      const resultado = await trabajo(tx);
      await cliente.query('COMMIT');
      return resultado;
    } catch (error) {
      await cliente.query('ROLLBACK');
      throw error;
    } finally {
      cliente.release();
    }
  };
  return envolver(pool, transaccion);
}

/** Ejecuta el DDL de un servicio con un candado: los servicios arrancan a la vez. */
export async function migrar(bd: Bd, sql: string): Promise<void> {
  await bd.transaccion(async (tx) => {
    await tx.consulta('SELECT pg_advisory_xact_lock(7243)');
    await tx.consulta(sql);
  });
}

/**
 * Versión de la estructura de datos del prototipo. Si la base viene de una versión anterior (otras columnas
 * u otra forma de los documentos), al arrancar se borran los esquemas de los servicios y se vuelven a crear
 * con los datos de demostración. Subir este número solo cuando un cambio no sea compatible con los datos.
 */
export const VERSION_DATOS = 2;
const ESQUEMAS = 'bus, seguridad, clientes, captacion, colocacion, operaciones, finanzas, riesgos, almacen, dw';

export async function asegurarVersionDatos(): Promise<void> {
  const cliente = new pg.Client({
    connectionString: process.env.DATABASE_URL ?? 'postgres://erp:erp@localhost:5433/erp',
    ssl: process.env.PGSSL === '1' ? { rejectUnauthorized: false } : undefined,
  });
  await cliente.connect();
  try {
    await cliente.query('BEGIN');
    await cliente.query('SELECT pg_advisory_xact_lock(7243)'); // los contenedores arrancan a la vez
    await cliente.query('CREATE TABLE IF NOT EXISTS public.version_datos (version INT NOT NULL)');
    const actual = (await cliente.query('SELECT max(version) AS v FROM public.version_datos')).rows[0]?.v ?? 0;
    if (actual < VERSION_DATOS) {
      console.warn(`[arranque] datos en versión ${actual}; se recrean los esquemas para la versión ${VERSION_DATOS}`);
      await cliente.query(`DROP SCHEMA IF EXISTS ${ESQUEMAS} CASCADE`);
      await cliente.query('DELETE FROM public.version_datos');
      await cliente.query('INSERT INTO public.version_datos (version) VALUES ($1)', [VERSION_DATOS]);
    }
    await cliente.query('COMMIT');
  } catch (error) {
    await cliente.query('ROLLBACK');
    throw error;
  } finally {
    await cliente.end();
  }
}
