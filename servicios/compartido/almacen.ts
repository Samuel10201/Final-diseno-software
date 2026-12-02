// Almacenamiento de objetos (Amazon S3 en el diseño): buckets con objetos JSON identificados por clave.
// Lo usan los respaldos (bucket erp-respaldos) y el Data Lake (bucket erp-data-lake).
// En el prototipo los objetos se guardan en el esquema "almacen"; cambiar a S3 es reemplazar este archivo.
import type { Bd } from './bd.ts';
import { migrar } from './bd.ts';

const DDL = `
CREATE SCHEMA IF NOT EXISTS almacen;
CREATE TABLE IF NOT EXISTS almacen.objeto (
  bucket VARCHAR(40) NOT NULL,
  clave VARCHAR(300) NOT NULL,
  contenido JSONB NOT NULL,
  bytes INT NOT NULL,
  fecha TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (bucket, clave)
);`;

export type InfoObjeto = { clave: string; bytes: number; fecha: string };
export type Almacen = ReturnType<typeof crearAlmacen>;

export function crearAlmacen(bd: Bd) {
  return {
    preparar: () => migrar(bd, DDL),

    async poner(bucket: string, clave: string, contenido: unknown): Promise<InfoObjeto> {
      const texto = JSON.stringify(contenido);
      const f = await bd.uno<InfoObjeto>(
        `INSERT INTO almacen.objeto (bucket, clave, contenido, bytes) VALUES ($1, $2, $3, $4)
         ON CONFLICT (bucket, clave) DO UPDATE SET contenido = EXCLUDED.contenido, bytes = EXCLUDED.bytes, fecha = now()
         RETURNING clave, bytes, fecha`, [bucket, clave, texto, Buffer.byteLength(texto)]);
      return f!;
    },

    async obtener<T>(bucket: string, clave: string): Promise<T | null> {
      const f = await bd.uno<{ contenido: T }>('SELECT contenido FROM almacen.objeto WHERE bucket = $1 AND clave = $2', [bucket, clave]);
      return f?.contenido ?? null;
    },

    listar: (bucket: string, prefijo = '') => bd.consulta<InfoObjeto>(
      'SELECT clave, bytes, fecha FROM almacen.objeto WHERE bucket = $1 AND clave LIKE $2 ORDER BY clave DESC', [bucket, prefijo + '%']),
  };
}
