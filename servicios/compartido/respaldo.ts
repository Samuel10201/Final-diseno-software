// Respaldo y recuperación de un microservicio (UC-017): cada servicio exporta y restaura SOLO su esquema,
// porque es el único dueño de sus datos. Lo coordina Seguridad y auditoría (dominio de gobierno).
// En el diseño: snapshots de Aurora y DynamoDB guardados en S3.
import type { Hono } from 'hono';
import type { Bd } from './bd.ts';
import type { Almacen } from './almacen.ts';
import { actorDe } from './http.ts';
import { ErrorNegocio, exigirInterno } from './nucleo.ts';

export const BUCKET_RESPALDOS = 'erp-respaldos';

type Copia = { esquema: string; fecha: string; tablas: Record<string, Record<string, unknown>[]> };

async function tablasDe(bd: Bd, esquema: string): Promise<string[]> {
  const tablas = (await bd.consulta<{ t: string }>(
    "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE'", [esquema])).map((f) => f.t);
  // Orden topológico por claves foráneas: primero las tablas referenciadas.
  const deps = await bd.consulta<{ hija: string; padre: string }>(
    `SELECT tc.table_name AS hija, ccu.table_name AS padre FROM information_schema.table_constraints tc
     JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name = ccu.constraint_name AND tc.constraint_schema = ccu.constraint_schema
     WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = $1`, [esquema]);
  const orden: string[] = [];
  const visitar = (t: string, camino: Set<string>) => {
    if (orden.includes(t) || camino.has(t)) return;
    camino.add(t);
    for (const d of deps.filter((x) => x.hija === t && x.padre !== t)) visitar(d.padre, camino);
    orden.push(t);
  };
  for (const t of tablas.sort()) visitar(t, new Set());
  return orden;
}

export async function exportarEsquema(bd: Bd, esquema: string): Promise<Copia> {
  const copia: Copia = { esquema, fecha: new Date().toISOString(), tablas: {} };
  for (const t of await tablasDe(bd, esquema)) copia.tablas[t] = await bd.consulta(`SELECT * FROM ${esquema}.${t}`);
  return copia;
}

/** Restaura las tablas del esquema, salvo las excluidas (p. ej. el registro de auditoría, que solo crece). */
export async function restaurarEsquema(bd: Bd, copia: Copia, excluir: string[] = []): Promise<number> {
  const esquema = copia.esquema;
  return bd.transaccion(async (tx) => {
    const tablas = (await tablasDe(tx, esquema)).filter((t) => !excluir.includes(t));
    if (tablas.length) await tx.consulta(`TRUNCATE ${tablas.map((t) => `${esquema}.${t}`).join(', ')}`);
    let filas = 0;
    for (const t of tablas) {
      const datos = copia.tablas[t] ?? [];
      if (datos.length) {
        await tx.consulta(`INSERT INTO ${esquema}.${t} SELECT * FROM json_populate_recordset(null::${esquema}.${t}, $1)`, [JSON.stringify(datos)]);
      }
      filas += datos.length;
      // Las secuencias siguen después del mayor id restaurado.
      const seriales = await tx.consulta<{ col: string; seq: string }>(
        `SELECT column_name AS col, pg_get_serial_sequence($1, column_name) AS seq FROM information_schema.columns
         WHERE table_schema = $2 AND table_name = $3 AND pg_get_serial_sequence($1, column_name) IS NOT NULL`, [`${esquema}.${t}`, esquema, t]);
      for (const s of seriales) {
        await tx.consulta(`SELECT setval($1, COALESCE((SELECT max(${s.col}) FROM ${esquema}.${t}), 0) + 1, false)`, [s.seq]);
      }
    }
    return filas;
  });
}

/** Rutas internas de respaldo y restauración de un microservicio. */
export function registrarRespaldo(app: Hono, bd: Bd, almacen: Almacen, esquema: string,
  opciones: { despuesDeRestaurar?: () => void; noRestaurar?: string[] } = {}): void {
  app.post('/interno/respaldos/:id', async (c) => {
    exigirInterno(actorDe(c));
    const copia = await exportarEsquema(bd, esquema);
    const info = await almacen.poner(BUCKET_RESPALDOS, `${c.req.param('id')}/${esquema}.json`, copia);
    const filas = Object.values(copia.tablas).reduce((s, f) => s + f.length, 0);
    return c.json({ esquema, tablas: Object.keys(copia.tablas).length, filas, bytes: info.bytes });
  });
  app.post('/interno/restauraciones/:id', async (c) => {
    exigirInterno(actorDe(c));
    const copia = await almacen.obtener<Copia>(BUCKET_RESPALDOS, `${c.req.param('id')}/${esquema}.json`);
    if (!copia) throw new ErrorNegocio(`El respaldo ${c.req.param('id')} no tiene copia de ${esquema}`, 404);
    const filas = await restaurarEsquema(bd, copia, opciones.noRestaurar);
    opciones.despuesDeRestaurar?.();
    return c.json({ esquema, filas });
  });
}
