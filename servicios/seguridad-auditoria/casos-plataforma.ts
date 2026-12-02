// Casos de uso de gobierno de la plataforma (dominio 9 del diagrama de casos de uso):
// UC-016 Administrar infraestructura Cloud (estado del bus de eventos) · UC-017 Gestionar respaldo y recuperación.
import type { Actor } from '../compartido/nucleo.ts';
import { ErrorNegocio, exigirRol } from '../compartido/nucleo.ts';

export type ResultadoServicio = { servicio: string; esquema?: string; tablas?: number; filas?: number; bytes?: number; error?: string };
export type Manifiesto = { id: string; fecha: string; creado_por: string; servicios: ResultadoServicio[]; completo: boolean };

// ---- puertos de salida
export interface Microservicios {
  nombres(): string[];
  respaldar(servicio: string, id: string, actor: Actor): Promise<ResultadoServicio>;
  restaurar(servicio: string, id: string, actor: Actor): Promise<ResultadoServicio>;
}
export interface Manifiestos {
  guardar(m: Manifiesto): Promise<void>;
  obtener(id: string): Promise<Manifiesto | null>;
  listar(): Promise<Manifiesto[]>;
}
export interface MonitorBus {
  consumidores(): Promise<{ grupo: string; ultimo_id: number; pendientes: number }[]>;
  ultimoEvento(): Promise<number>;
}
export type Publicar = (tipo: string, datos: unknown, actor: Actor | null) => Promise<number>;

export function idRespaldo(fecha = new Date()): string {
  return fecha.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15); // AAAAMMDD-HHMMSS
}

export function crearCasosPlataforma(dep: { servicios: Microservicios; manifiestos: Manifiestos; bus: MonitorBus; publicar: Publicar }) {
  const { servicios, manifiestos, bus, publicar } = dep;

  return {
    /** Cada microservicio exporta su propio esquema al almacenamiento de objetos. */
    async respaldar(actor: Actor) {
      exigirRol(actor, 'admin_ti');
      const id = idRespaldo();
      const resultados: ResultadoServicio[] = [];
      for (const s of servicios.nombres()) {
        try {
          resultados.push(await servicios.respaldar(s, id, actor));
        } catch (error) {
          resultados.push({ servicio: s, error: (error as Error).message });
        }
      }
      const m: Manifiesto = { id, fecha: new Date().toISOString(), creado_por: actor.usuario, servicios: resultados, completo: resultados.every((r) => !r.error) };
      await manifiestos.guardar(m);
      await publicar('respaldo.creado', { id_respaldo: id, completo: m.completo, filas: resultados.reduce((s, r) => s + (r.filas ?? 0), 0) }, actor);
      return m;
    },

    async respaldos(actor: Actor) {
      exigirRol(actor, 'admin_ti', 'auditor');
      return manifiestos.listar();
    },

    /** Recuperación: cada microservicio reemplaza su esquema por la copia del respaldo. */
    async restaurar(actor: Actor, id: string) {
      exigirRol(actor, 'admin_ti');
      const m = await manifiestos.obtener(id);
      if (!m) throw new ErrorNegocio(`No existe el respaldo ${id}`, 404);
      if (!m.completo) throw new ErrorNegocio('El respaldo está incompleto: no se puede restaurar', 409);
      const resultados: ResultadoServicio[] = [];
      for (const s of servicios.nombres()) {
        try {
          resultados.push(await servicios.restaurar(s, id, actor));
        } catch (error) {
          resultados.push({ servicio: s, error: (error as Error).message });
        }
      }
      await publicar('respaldo.restaurado', { id_respaldo: id, completo: resultados.every((r) => !r.error) }, actor);
      return { id, resultados };
    },

    /** Lag de cada grupo consumidor del bus (métrica de observabilidad, como el lag de Kafka). */
    async estadoBus(actor: Actor) {
      exigirRol(actor, 'admin_ti');
      return { ultimo_evento: await bus.ultimoEvento(), consumidores: await bus.consumidores() };
    },
  };
}
