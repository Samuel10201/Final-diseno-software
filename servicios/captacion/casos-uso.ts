// Casos de uso de Captación (Core Banking):
// UC-002 Abrir cuenta de ahorro · UC-003 Abrir cuenta corriente · UC-004 Constituir y administrar CDT ·
// UC-005 Consultar saldos y movimientos · intereses y saldos.
import type { Actor } from '../compartido/nucleo.ts';
import { ErrorNegocio, exigirInterno, exigirRol, exigirTitular } from '../compartido/nucleo.ts';
import type { Cuenta, TipoCuenta, TipoMovimiento } from './dominio.ts';
import { condicionesCdt, interesMensual, liquidacionCdt, nuevoSaldo, numeroCuenta, validarPeriodo } from './dominio.ts';

export type Producto = { id_producto: number; tipo: string; nombre: string; tasa_ea: number };
export type Movimiento = {
  id_movimiento: number; id_cuenta: number; id_transaccion: number; tipo: TipoMovimiento; concepto: string;
  valor: number; saldo_resultante: number; fecha: string;
};
export type Cdt = {
  id_cdt: number; id_producto: number; id_cliente: number; id_cuenta_origen: number; monto: number; plazo_dias: number;
  tasa_ea: number; fecha_vencimiento: string; estado: string; id_transaccion: number | null;
};
export type CdtVigente = Cdt & { vencido: boolean };

// ---- puertos de salida
export interface RepositorioCaptacion {
  productoPorTipo(tipo: string): Promise<Producto>;
  productos(): Promise<Producto[]>;
  siguienteIdCuenta(): Promise<number>;
  crearCuenta(c: Omit<Cuenta, 'saldo' | 'estado' | 'fecha_apertura'>): Promise<Cuenta>;
  cuenta(id: number): Promise<Cuenta | null>;
  cuentaPorNumero(numero: string): Promise<Cuenta | null>;
  cuentas(idCliente: number | null): Promise<Cuenta[]>;
  movimientos(idCuenta: number, limite: number): Promise<Movimiento[]>;
  /** Aplica el movimiento con bloqueo de fila; devuelve null si ya existía (idempotencia). */
  aplicarMovimiento(idCuenta: number, idTransaccion: number, tipo: TipoMovimiento, concepto: string,
    calcular: (c: Cuenta) => number, idClienteEsperado: number | null): Promise<{ cuenta: Cuenta; movimiento: Movimiento }>;
  crearCdt(c: Omit<Cdt, 'id_cdt' | 'estado' | 'id_transaccion'>): Promise<Cdt>;
  activarCdt(id: number, idTransaccion: number): Promise<Cdt>;
  anularCdt(id: number): Promise<void>;
  cdts(idCliente: number | null): Promise<CdtVigente[]>;
  cdt(id: number): Promise<CdtVigente | null>;
  /** Cambia el estado solo si sigue en el esperado; devuelve false si otra petición se adelantó. */
  cambiarEstadoCdt(id: number, de: string, a: string): Promise<boolean>;
  cuentasALiquidar(periodo: string): Promise<(Cuenta & { tasa_ea: number })[]>;
  registrarLiquidacion(idCuenta: number, periodo: string, valor: number, idTransaccion: number): Promise<void>;
  estadisticas(): Promise<unknown>;
}
export interface CacheSaldos {
  obtener(idCuenta: number): number | undefined;
  guardar(idCuenta: number, saldo: number): void;
  invalidar(idCuenta: number): void;
  limpiar(): void;
}
export interface ServicioClientes {
  habilitacion(idCliente: number): Promise<{ habilitado: boolean; ciudad: string; motivo: string | null }>;
}
export interface ServicioOperaciones {
  registrar(actor: Actor, solicitud: object): Promise<{ transaccion: { id_transaccion: number } }>;
}
export type Publicar = (tipo: string, datos: unknown, actor: Actor | null) => Promise<number>;

export function crearCasosCaptacion(dep: {
  repo: RepositorioCaptacion; cache: CacheSaldos; clientes: ServicioClientes; operaciones: ServicioOperaciones; publicar: Publicar;
}) {
  const { repo, cache, clientes, operaciones, publicar } = dep;

  async function cuentaVisible(actor: Actor, id: number): Promise<Cuenta> {
    const c = await repo.cuenta(id);
    if (!c) throw new ErrorNegocio(`No existe la cuenta ${id}`, 404);
    exigirTitular(actor, c.id_cliente);
    return c;
  }

  async function clienteHabilitado(idCliente: number) {
    const h = await clientes.habilitacion(idCliente);
    if (!h.habilitado) throw new ErrorNegocio(h.motivo ?? 'Cliente no habilitado', 409);
    return h;
  }

  return {
    productos: () => repo.productos(),

    async abrirCuenta(actor: Actor, d: { id_cliente: number; tipo: TipoCuenta }) {
      exigirRol(actor, 'cliente', 'asesor', 'gerente');
      const idCliente = actor.rol === 'cliente' ? actor.id_cliente! : Number(d.id_cliente);
      if (d.tipo !== 'ahorro' && d.tipo !== 'corriente') throw new ErrorNegocio('El tipo de cuenta debe ser "ahorro" o "corriente"');
      const h = await clienteHabilitado(idCliente);
      const producto = await repo.productoPorTipo(d.tipo);
      const id = await repo.siguienteIdCuenta();
      const cuenta = await repo.crearCuenta({
        id_cuenta: id, id_producto: producto.id_producto, id_cliente: idCliente, numero: numeroCuenta(d.tipo, id),
        tipo: d.tipo, ciudad: h.ciudad,
      });
      await publicar('cuenta.abierta', { id_cuenta: cuenta.id_cuenta, id_cliente: idCliente, tipo: d.tipo, numero: cuenta.numero }, actor);
      return cuenta;
    },

    async cuentas(actor: Actor, idCliente: number | null) {
      if (actor.rol === 'cliente') return repo.cuentas(actor.id_cliente);
      exigirRol(actor, 'asesor', 'cajero', 'gerente', 'analista', 'auditor', 'director_fin', 'oficial_riesgos');
      return repo.cuentas(idCliente);
    },

    /** UC-005: el saldo se lee primero de la caché (ElastiCache en el diseño). */
    async saldoYMovimientos(actor: Actor, id: number) {
      const cuenta = await cuentaVisible(actor, id);
      let fuente = 'cache';
      let saldo = cache.obtener(id);
      if (saldo === undefined) {
        saldo = cuenta.saldo;
        cache.guardar(id, saldo);
        fuente = 'base de datos';
      }
      return { cuenta: { ...cuenta, saldo }, fuente_saldo: fuente, movimientos: await repo.movimientos(id, 50) };
    },

    async cuentaPorNumero(actor: Actor, numero: string) {
      exigirRol(actor, 'cliente', 'cajero', 'asesor', 'gerente', 'analista');
      const c = await repo.cuentaPorNumero(numero);
      if (!c || c.estado !== 'activa') throw new ErrorNegocio(`No existe una cuenta activa con el número ${numero}`, 404);
      // A otro cliente solo se le confirma que la cuenta existe (para transferir), sin saldo.
      if (actor.rol === 'cliente' && c.id_cliente !== actor.id_cliente) {
        return { id_cuenta: c.id_cuenta, numero: c.numero, tipo: c.tipo };
      }
      return c;
    },

    /** Interno (lo invoca Operaciones): débito o crédito atómico sobre la cuenta. */
    async aplicarMovimiento(actor: Actor, d: {
      id_cuenta: number; id_transaccion: number; tipo: TipoMovimiento; valor: number; concepto: string; id_cliente_titular?: number | null;
    }) {
      exigirInterno(actor);
      if (d.tipo !== 'credito' && d.tipo !== 'debito') throw new ErrorNegocio('Tipo de movimiento inválido');
      const r = await repo.aplicarMovimiento(d.id_cuenta, d.id_transaccion, d.tipo, d.concepto,
        (c) => nuevoSaldo(c, d.tipo, Number(d.valor)), d.id_cliente_titular ?? null);
      cache.invalidar(d.id_cuenta);
      return { saldo_resultante: r.movimiento.saldo_resultante, tipo_cuenta: r.cuenta.tipo, id_cliente: r.cuenta.id_cliente, numero: r.cuenta.numero };
    },

    async constituirCdt(actor: Actor, d: { id_cuenta_origen: number; monto: number; plazo_dias: number }) {
      exigirRol(actor, 'cliente', 'asesor', 'gerente');
      const origen = await cuentaVisible(actor, Number(d.id_cuenta_origen));
      await clienteHabilitado(origen.id_cliente);
      const monto = Number(d.monto);
      const cond = condicionesCdt(monto, Number(d.plazo_dias));
      const producto = await repo.productoPorTipo('cdt');
      const cdt = await repo.crearCdt({
        id_producto: producto.id_producto, id_cliente: origen.id_cliente, id_cuenta_origen: origen.id_cuenta, monto,
        plazo_dias: Number(d.plazo_dias), tasa_ea: cond.tasa_ea, fecha_vencimiento: cond.fecha_vencimiento,
      });
      try {
        // El dinero sale de la cuenta por Operaciones: así queda contabilizado y auditado como cualquier transacción.
        const r = await operaciones.registrar(actor, {
          tipo: 'constitucion_cdt', valor: monto, id_cuenta_origen: origen.id_cuenta, detalle: { id_cdt: cdt.id_cdt },
        });
        const activo = await repo.activarCdt(cdt.id_cdt, r.transaccion.id_transaccion);
        await publicar('cdt.constituido', { id_cdt: cdt.id_cdt, id_cliente: origen.id_cliente, monto, plazo_dias: cdt.plazo_dias }, actor);
        return { ...activo, interes_estimado: cond.interes_estimado };
      } catch (error) {
        await repo.anularCdt(cdt.id_cdt);
        throw error;
      }
    },

    async cdts(actor: Actor, idCliente: number | null) {
      if (actor.rol !== 'cliente') exigirRol(actor, 'asesor', 'gerente', 'auditor', 'director_fin');
      const lista = await repo.cdts(actor.rol === 'cliente' ? actor.id_cliente : idCliente);
      return lista.map((c) => ({ ...c, liquidacion: liquidacionCdt(c) }));
    },

    /** UC-004: redime un CDT y abona el dinero en la cuenta de la que salió. */
    async redimirCdt(actor: Actor, id: number) {
      exigirRol(actor, 'cliente', 'asesor', 'gerente');
      const cdt = await repo.cdt(id);
      if (!cdt) throw new ErrorNegocio(`No existe el CDT ${id}`, 404);
      exigirTitular(actor, cdt.id_cliente);
      // El estado intermedio evita pagar dos veces si llegan dos peticiones a la vez.
      if (!(await repo.cambiarEstadoCdt(id, 'activo', 'redimiendo'))) throw new ErrorNegocio(`El CDT está ${cdt.estado}`, 409);
      const l = liquidacionCdt(cdt);
      try {
        const r = await operaciones.registrar(actor, {
          tipo: 'redencion_cdt', valor: l.total, id_cuenta_destino: cdt.id_cuenta_origen,
          detalle: { id_cdt: id, capital: l.capital, interes: l.interes },
        });
        await repo.cambiarEstadoCdt(id, 'redimiendo', 'redimido');
        await publicar('cdt.redimido', { id_cdt: id, id_cliente: cdt.id_cliente, ...l, anticipada: !cdt.vencido, id_transaccion: r.transaccion.id_transaccion }, actor);
        return { ...cdt, estado: 'redimido', liquidacion: l, id_transaccion_redencion: r.transaccion.id_transaccion };
      } catch (error) {
        await repo.cambiarEstadoCdt(id, 'redimiendo', 'activo');
        throw error;
      }
    },

    /** Abona el interés del periodo a las cuentas de ahorro (una sola vez por cuenta y periodo). */
    async liquidarIntereses(actor: Actor, periodo: string) {
      exigirRol(actor, 'director_fin');
      validarPeriodo(periodo);
      let cuentas = 0;
      let total = 0;
      const fallos: string[] = [];
      for (const c of await repo.cuentasALiquidar(periodo)) {
        const valor = interesMensual(c.saldo, c.tasa_ea);
        if (valor <= 0) continue;
        try {
          const r = await operaciones.registrar(actor, {
            tipo: 'abono_intereses', valor, id_cuenta_destino: c.id_cuenta, detalle: { periodo },
          });
          await repo.registrarLiquidacion(c.id_cuenta, periodo, valor, r.transaccion.id_transaccion);
          cuentas += 1;
          total += valor;
        } catch (error) {
          fallos.push(`${c.numero}: ${(error as Error).message}`);
        }
      }
      return { periodo, cuentas_liquidadas: cuentas, total_intereses: total, fallos };
    },

    estadisticas: () => repo.estadisticas(),
  };
}
