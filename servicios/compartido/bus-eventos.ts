// Bus de eventos asíncrono (Amazon MSK / Kafka en el diseño).
// Igual que Kafka: un registro de eventos ordenado y append-only, y cada grupo consumidor
// guarda su offset. El publicador escribe en la misma transacción que sus datos (outbox),
// así un evento nunca se pierde ni se publica de una operación que hizo rollback.
import type { Bd } from './bd.ts';
import { migrar } from './bd.ts';
import type { Actor } from './http.ts';

export type Evento<D = any> = {
  id: number;
  tipo: string;
  origen: string;
  datos: D;
  actor: Actor | null;
  fecha: string;
};

const ESQUEMA_BUS = `
CREATE SCHEMA IF NOT EXISTS bus;
CREATE TABLE IF NOT EXISTS bus.evento (
  id BIGSERIAL PRIMARY KEY,
  tipo VARCHAR(60) NOT NULL,
  origen VARCHAR(40) NOT NULL,
  datos JSONB NOT NULL,
  actor JSONB,
  fecha TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS bus.offset_consumidor (
  grupo VARCHAR(60) PRIMARY KEY,
  ultimo_id BIGINT NOT NULL DEFAULT 0
);`;

// Un id de secuencia se asigna al insertar pero se ve al hacer COMMIT; se lee con un pequeño
// retraso para no saltarse un evento cuya transacción aún no terminaba.
const RETRASO_LECTURA = "interval '1 second'";
const INTERVALO_MS = 700;

export type Bus = ReturnType<typeof crearBus>;

export function crearBus(bd: Bd, origen: string) {
  return {
    async preparar(): Promise<void> {
      await migrar(bd, ESQUEMA_BUS);
    },

    async publicar(tipo: string, datos: unknown, actor: Actor | null, tx: Bd = bd): Promise<number> {
      const fila = await tx.uno<{ id: number }>(
        'INSERT INTO bus.evento (tipo, origen, datos, actor) VALUES ($1, $2, $3, $4) RETURNING id',
        [tipo, origen, JSON.stringify(datos), actor ? JSON.stringify(actor) : null],
      );
      return fila!.id;
    },

    /** Consume en orden los eventos de los tipos indicados ('*' = todos). Los manejadores deben ser idempotentes. */
    suscribir(grupo: string, tipos: string[] | '*', manejar: (e: Evento) => Promise<void>): void {
      const ciclo = async () => {
        try {
          await bd.consulta('INSERT INTO bus.offset_consumidor (grupo) VALUES ($1) ON CONFLICT DO NOTHING', [grupo]);
          await bd.transaccion(async (tx) => {
            // SKIP LOCKED: si hay dos réplicas del servicio, solo una procesa el lote.
            const off = await tx.uno<{ ultimo_id: number }>(
              'SELECT ultimo_id FROM bus.offset_consumidor WHERE grupo = $1 FOR UPDATE SKIP LOCKED', [grupo]);
            if (!off) return;
            const eventos = await tx.consulta<Evento>(
              `SELECT * FROM bus.evento WHERE id > $1 AND fecha < clock_timestamp() - ${RETRASO_LECTURA}
               ORDER BY id LIMIT 100`, [off.ultimo_id]);
            for (const evento of eventos) {
              if (tipos === '*' || tipos.includes(evento.tipo)) await manejar(evento);
              await tx.consulta('UPDATE bus.offset_consumidor SET ultimo_id = $2 WHERE grupo = $1', [grupo, evento.id]);
            }
          });
        } catch (error) {
          console.error(`[bus:${grupo}] fallo al procesar un evento; se reintenta en el próximo ciclo:`, (error as Error).message);
        }
        setTimeout(ciclo, INTERVALO_MS);
      };
      setTimeout(ciclo, INTERVALO_MS);
    },
  };
}
