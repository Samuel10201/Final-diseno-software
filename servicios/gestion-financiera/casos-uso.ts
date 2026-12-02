// Casos de uso de Gestión financiera: UC-012 Gestionar contabilidad bancaria (contabilidad, tesorería, presupuesto).
import type { Actor } from '../compartido/http.ts';
import { ErrorNegocio, exigirRol } from '../compartido/http.ts';
import type { Evento } from '../compartido/bus-eventos.ts';
import type { Asiento } from './dominio.ts';
import { asientoDe, encajeRequerido, saldoSegunNaturaleza, validarPartidaDoble } from './dominio.ts';

export type SaldoCuenta = { codigo_puc: string; nombre: string; naturaleza: string; debitos: number; creditos: number };

export interface RepositorioFinanzas {
  existeAsientoDe(idTransaccion: number): Promise<boolean>;
  guardarAsiento(idTransaccion: number | null, a: Asiento, aprobadoPor: number | null): Promise<number>;
  asientos(limite: number): Promise<unknown[]>;
  asientosDe(idTransaccion: number): Promise<unknown[]>;
  contabilizadas(ids: number[]): Promise<number[]>;
  saldos(anio?: number): Promise<SaldoCuenta[]>;
  presupuesto(anio: number): Promise<{ id_presupuesto: number; codigo_puc: string; nombre: string; valor: number; aprobado_por: number }[]>;
  fijarPresupuesto(anio: number, codigo: string, valor: number, aprobadoPor: number): Promise<void>;
  guardarPosicion(p: { liquidez: number; encaje: number }): Promise<unknown>;
  posiciones(): Promise<unknown[]>;
}

export function crearCasosFinanzas(dep: { repo: RepositorioFinanzas }) {
  const { repo } = dep;
  const PERSONAL = ['director_fin', 'gerente', 'auditor'] as const;

  async function posicionActual() {
    const s = new Map((await repo.saldos()).map((c) => [c.codigo_puc, saldoSegunNaturaleza(c.naturaleza, c.debitos, c.creditos)]));
    const vista = (s.get('2105') ?? 0) + (s.get('2120') ?? 0);
    const cdt = s.get('2107') ?? 0;
    const liquidez = s.get('1105') ?? 0;
    const encaje = encajeRequerido(vista, cdt);
    return {
      liquidez, encaje_requerido: encaje, depositos_vista: vista, cdt, cartera: s.get('1410') ?? 0,
      cumple_encaje: liquidez >= encaje, excedente: liquidez - encaje,
    };
  }

  return {
    /** Consumidor de "transaccion.registrada": cada operación queda contabilizada (idempotente). */
    async contabilizar(e: Evento) {
      const t = e.datos;
      if (await repo.existeAsientoDe(t.id_transaccion)) return;
      const asiento = asientoDe(t);
      validarPartidaDoble(asiento);
      await repo.guardarAsiento(t.id_transaccion, { ...asiento, descripcion: `${asiento.descripcion} (tx ${t.id_transaccion})` }, null);
    },

    async libroDiario(actor: Actor, limite: number) {
      exigirRol(actor, ...PERSONAL);
      return repo.asientos(Math.min(limite, 500));
    },

    async asientosDeTransaccion(id: number) {
      return repo.asientosDe(id);
    },

    contabilizadas: (ids: number[]) => repo.contabilizadas(ids.map(Number).filter(Number.isFinite)),

    async balancePrueba(actor: Actor) {
      exigirRol(actor, ...PERSONAL);
      const cuentas = (await repo.saldos()).map((c) => ({ ...c, saldo: saldoSegunNaturaleza(c.naturaleza, c.debitos, c.creditos) }));
      const debitos = cuentas.reduce((s, c) => s + c.debitos, 0);
      const creditos = cuentas.reduce((s, c) => s + c.creditos, 0);
      return { cuentas, total_debitos: debitos, total_creditos: creditos, cuadra: Math.abs(debitos - creditos) < 0.005 };
    },

    async presupuesto(actor: Actor, anio: number) {
      exigirRol(actor, ...PERSONAL);
      const ejecutado = new Map((await repo.saldos(anio)).map((c) => [c.codigo_puc, saldoSegunNaturaleza(c.naturaleza, c.debitos, c.creditos)]));
      return (await repo.presupuesto(anio)).map((p) => {
        const ej = ejecutado.get(p.codigo_puc) ?? 0;
        return { ...p, ejecutado: ej, porcentaje: p.valor > 0 ? Math.round((ej / p.valor) * 1000) / 10 : 0 };
      });
    },

    async fijarPresupuesto(actor: Actor, d: { anio: number; codigo_puc: string; valor: number }) {
      exigirRol(actor, 'director_fin');
      if (!(Number(d.valor) >= 0)) throw new ErrorNegocio('El valor del presupuesto no puede ser negativo');
      await repo.fijarPresupuesto(Number(d.anio), d.codigo_puc, Number(d.valor), actor.id_usuario);
      return this.presupuesto(actor, Number(d.anio));
    },

    async tesoreria(actor: Actor) {
      exigirRol(actor, ...PERSONAL);
      return { actual: await posicionActual(), cierres: await repo.posiciones() };
    },

    async cerrarTesoreria(actor: Actor) {
      exigirRol(actor, 'director_fin');
      const p = await posicionActual();
      return repo.guardarPosicion({ liquidez: p.liquidez, encaje: p.encaje_requerido });
    },

    async estadisticas() {
      return posicionActual();
    },
  };
}
