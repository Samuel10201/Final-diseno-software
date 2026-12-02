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
