// Adaptador de salida para los servicios con base NoSQL (DynamoDB en el diseño: Riesgos y
// Seguridad y auditoría). Expone la misma forma de acceso que DynamoDB: clave de partición
// (pk) + clave de ordenamiento (sk) y un documento JSON. En el prototipo se guarda en una
// tabla JSONB; cambiar a DynamoDB es reemplazar solo este archivo.
import type { Bd } from './bd.ts';

export type Documento<T> = T & { pk: string; sk: string };

export type Coleccion = ReturnType<typeof crearColeccion>;

export function crearColeccion(bd: Bd, esquema: string, nombre: string) {
  const tabla = `${esquema}.${nombre}`;
  const aDocumento = (f: any) => ({ ...f.datos, pk: f.pk, sk: f.sk });
  return {
    ddl: `CREATE TABLE IF NOT EXISTS ${tabla} (
      pk VARCHAR(80) NOT NULL, sk VARCHAR(160) NOT NULL, datos JSONB NOT NULL,
      orden BIGSERIAL, PRIMARY KEY (pk, sk));`,

    async poner(pk: string, sk: string, datos: object, tx: Bd = bd): Promise<void> {
      await tx.consulta(
        `INSERT INTO ${tabla} (pk, sk, datos) VALUES ($1, $2, $3)
         ON CONFLICT (pk, sk) DO UPDATE SET datos = EXCLUDED.datos`, [pk, sk, JSON.stringify(datos)]);
    },

    async borrar(pk: string, sk: string): Promise<void> {
      await bd.consulta(`DELETE FROM ${tabla} WHERE pk = $1 AND sk = $2`, [pk, sk]);
    },

    async obtener<T>(pk: string, sk: string): Promise<Documento<T> | null> {
      const f = await bd.uno(`SELECT pk, sk, datos FROM ${tabla} WHERE pk = $1 AND sk = $2`, [pk, sk]);
      return f ? aDocumento(f) : null;
    },

    /** Query por partición, ordenada por sk descendente (como ScanIndexForward=false). */
    async consultar<T>(pk: string, prefijoSk = ''): Promise<Documento<T>[]> {
      const filas = await bd.consulta(
        `SELECT pk, sk, datos FROM ${tabla} WHERE pk = $1 AND sk LIKE $2 ORDER BY sk DESC`, [pk, prefijoSk + '%']);
      return filas.map(aDocumento);
    },

    /** Scan con filtro por atributos (contención JSON), del más reciente al más antiguo. */
    async escanear<T>(filtro: object = {}, limite = 500): Promise<Documento<T>[]> {
      const filas = await bd.consulta(
        `SELECT pk, sk, datos FROM ${tabla} WHERE datos @> $1 ORDER BY orden DESC LIMIT $2`,
        [JSON.stringify(filtro), limite]);
      return filas.map(aDocumento);
    },

    /** Todos los documentos en orden de escritura (para recorrer la cadena de auditoría). */
    async enOrden<T>(): Promise<Documento<T>[]> {
      const filas = await bd.consulta(`SELECT pk, sk, datos FROM ${tabla} ORDER BY orden`);
      return filas.map(aDocumento);
    },

    async ultimo<T>(): Promise<Documento<T> | null> {
      const f = await bd.uno(`SELECT pk, sk, datos FROM ${tabla} ORDER BY orden DESC LIMIT 1`);
      return f ? aDocumento(f) : null;
    },

    async contar(): Promise<number> {
      return (await bd.uno<{ n: number }>(`SELECT count(*)::int AS n FROM ${tabla}`))!.n;
    },
  };
}
