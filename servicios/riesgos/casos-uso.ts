// Casos de uso de Riesgos: UC-013 Administrar riesgos financieros (crediticio, operacional, fraude y AML).
import type { Actor } from '../compartido/http.ts';
import { ErrorNegocio, exigirRol } from '../compartido/http.ts';
import type { Evento } from '../compartido/bus-eventos.ts';
import type { AlertaFraude, Calificacion, TransaccionObservada } from './dominio.ts';
import { VENTANA_MINUTOS, evaluarFraude, nivelDe, puntajeCentral } from './dominio.ts';

export interface RepositorioRiesgos {
  guardarAlerta(a: AlertaFraude): Promise<void>;
  alertas(filtro: Partial<AlertaFraude>): Promise<AlertaFraude[]>;
  alerta(idCliente: number, idAlerta: string): Promise<AlertaFraude | null>;
  guardarCalificacion(c: Calificacion): Promise<void>;
  calificaciones(idCliente: number): Promise<Calificacion[]>;
  guardarEventoOperacional(e: { id: string; tipo: string; descripcion: string; fecha: string; datos: unknown }): Promise<void>;
  eventosOperacionales(): Promise<unknown[]>;
}
export interface ServicioClientes {
  documento(idCliente: number): Promise<string>;
}
export type Publicar = (tipo: string, datos: unknown, actor: Actor | null) => Promise<number>;

const CON_ORIGEN = ['retiro', 'transferencia', 'pago_recaudo'];

export function crearCasosRiesgos(dep: { repo: RepositorioRiesgos; clientes: ServicioClientes; publicar: Publicar }) {
  const { repo, clientes, publicar } = dep;
  // Ventana deslizante de débitos recientes por cliente (procesamiento de flujo sobre el bus).
  let ventana: TransaccionObservada[] = [];

  return {
    /** Consumidor de "transaccion.registrada": monitoreo de fraude y AML. */
    async vigilar(e: Evento) {
      const d = e.datos;
      if (!CON_ORIGEN.includes(d.tipo)) return;
      const t: TransaccionObservada = {
        id_transaccion: d.id_transaccion, tipo: d.tipo, canal: d.canal, valor: d.valor, id_cliente_origen: d.id_cliente_origen,
        fecha: new Date(e.fecha).toISOString(),
      };
      const corte = new Date(t.fecha).getTime() - VENTANA_MINUTOS * 60_000;
      ventana = ventana.filter((r) => new Date(r.fecha).getTime() >= corte && r.id_transaccion !== t.id_transaccion);
      ventana.push(t);
      for (const a of evaluarFraude(t, ventana)) {
        const alerta: AlertaFraude = {
          id_alerta: `${t.id_transaccion}-${a.regla}`, id_cliente: t.id_cliente_origen!, id_transaccion: t.id_transaccion,
          regla: a.regla, descripcion: a.descripcion, puntaje: a.puntaje, valor: t.valor, canal: t.canal,
          estado: 'abierta', id_oficial_riesgos: null, resolucion: null, fecha: t.fecha,
        };
        if (await repo.alerta(alerta.id_cliente, alerta.id_alerta)) continue; // idempotencia
        await repo.guardarAlerta(alerta);
        await publicar('alerta_fraude.generada', { id_transaccion: t.id_transaccion, id_cliente: alerta.id_cliente, regla: a.regla }, null);
      }
    },

    /** Consumidor de conciliaciones con diferencias: se registran como riesgo operacional. */
    async registrarRiesgoOperacional(e: Evento) {
      await repo.guardarEventoOperacional({
        id: `conciliacion-${e.datos.id_conciliacion}`, tipo: 'diferencia_conciliacion',
        descripcion: `${e.datos.diferencias} transacciones sin asiento contable al corte ${e.datos.fecha_corte}`,
        fecha: new Date(e.fecha).toISOString(), datos: e.datos,
      });
    },

    /** Interno (lo pide Colocación): calificación de riesgo crediticio desde la central. */
    async calificar(idCliente: number) {
      const documento = await clientes.documento(idCliente);
      const puntaje = puntajeCentral(documento);
      const c: Calificacion = {
        id_cliente: idCliente, puntaje_central: puntaje, nivel: nivelDe(puntaje), fuente: 'central de riesgo (simulada)',
        fecha: new Date().toISOString(),
      };
      await repo.guardarCalificacion(c);
      return c;
    },

    async alertas(actor: Actor, estado?: string) {
      exigirRol(actor, 'oficial_riesgos', 'auditor', 'gerente', 'director_fin');
      return repo.alertas(estado ? { estado: estado as AlertaFraude['estado'] } : {});
    },

    async alertasDeTransaccion(id: number) {
      return repo.alertas({ id_transaccion: id });
    },

    async cerrarAlerta(actor: Actor, idCliente: number, idAlerta: string, resolucion: string) {
      exigirRol(actor, 'oficial_riesgos');
      const a = await repo.alerta(idCliente, idAlerta);
      if (!a) throw new ErrorNegocio('La alerta no existe', 404);
      if (a.estado === 'cerrada') throw new ErrorNegocio('La alerta ya está cerrada', 409);
      if (!resolucion?.trim()) throw new ErrorNegocio('Escriba la resolución de la alerta');
      const cerrada: AlertaFraude = { ...a, estado: 'cerrada', id_oficial_riesgos: actor.id_usuario, resolucion: resolucion.trim() };
      await repo.guardarAlerta(cerrada);
      await publicar('alerta_fraude.cerrada', { id_transaccion: a.id_transaccion, id_cliente: idCliente, resolucion }, actor);
      return cerrada;
    },

    async calificaciones(actor: Actor, idCliente: number) {
      exigirRol(actor, 'oficial_riesgos', 'analista', 'gerente');
      return repo.calificaciones(idCliente);
    },

    async eventosOperacionales(actor: Actor) {
      exigirRol(actor, 'oficial_riesgos', 'auditor');
      return repo.eventosOperacionales();
    },

    async estadisticas() {
      const todas = await repo.alertas({});
      const porRegla: Record<string, number> = {};
      for (const a of todas) porRegla[a.regla] = (porRegla[a.regla] ?? 0) + 1;
      return { abiertas: todas.filter((a) => a.estado === 'abierta').length, total: todas.length, por_regla: porRegla };
    },
  };
}
