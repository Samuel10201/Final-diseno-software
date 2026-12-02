// Secciones del cliente: cuentas, transferencias, pagos, CDT, créditos y notificaciones. Las usan todos los canales.
import { useState } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import {
  Aviso, Campo, EstadoDe, Icono, ProgresoSolicitud, Tabla, Tarjeta, decimal, enPesos, etiqueta, fecha, fechaHora, nombreCuenta, pesos, useConfirmar, usePaginas,
} from '../ui.tsx';

export type Cuenta = { id_cuenta: number; numero: string; tipo: string; saldo: number; estado: string; ciudad: string };
export type Canal = { codigo: string; nombre: string; activo: boolean; tope_transaccion: number };

const NOMBRE_TIPO: Record<string, string> = { ahorro: 'Cuenta de ahorros', corriente: 'Cuenta corriente' };
const TASAS_CDT: Record<number, number> = { 90: 9.5, 180: 10.2, 360: 11, 540: 11.4 };

/** Selector de cuenta de origen: tipo, últimos dígitos y saldo disponible. */
function SelectorCuenta({ cuentas, valor, cambiar }: { cuentas: Cuenta[]; valor: string; cambiar: (v: string) => void }) {
  return (
    <select value={valor || String(cuentas[0]?.id_cuenta ?? '')} onChange={(e) => cambiar(e.target.value)}>
      {cuentas.map((c) => <option key={c.id_cuenta} value={c.id_cuenta}>{nombreCuenta(c)} · {pesos(c.saldo)}</option>)}
    </select>
  );
}

const cuentaDe = (cuentas: Cuenta[], id: string): Cuenta | undefined => cuentas.find((c) => String(c.id_cuenta) === id) ?? cuentas[0];

/** Las operaciones salen de una cuenta: mientras no haya ninguna, se explica qué falta. */
function SinCuenta({ cuentas }: { cuentas: Cuenta[] | null }) {
  return <p className="vacio">{cuentas ? 'Para esta operación necesita una cuenta. Ábrala desde Inicio.' : 'Cargando…'}</p>;
}

/** Movimientos de una cuenta, del más reciente al más antiguo. `version` cambia cuando hay que volver a consultarlos. */
function Movimientos({ id, version, porPagina, soloAncho }: { id: number; version: unknown; porPagina: number; soloAncho?: boolean }) {
  const detalle = useCarga<any>(() => api(`/captacion/cuentas/${id}`), [id, version]);
  if (!detalle.datos) return <Aviso mensaje={detalle.error} />;
  return (
    <div className={'movimientos' + (soloAncho ? ' solo-ancho' : '')}>
      <Tarjeta titulo={`Movimientos · ${nombreCuenta(detalle.datos.cuenta)}`}
        detalle={`Saldo leído de la ${detalle.datos.fuente_saldo === 'cache' ? 'caché de saldos (ElastiCache)' : 'base de datos (Aurora PostgreSQL)'}`}>
        <Tabla key={id} lista porPagina={porPagina} filas={detalle.datos.movimientos} vacio="La cuenta aún no tiene movimientos" columnas={[
          { titulo: 'Movimiento', valor: (m: any) => (
            <span className={`movimiento ${m.tipo === 'debito' ? 'sale' : 'entra'}`}>
              <Icono nombre={m.tipo === 'debito' ? 'sale' : 'entra'} />
              <span>{etiqueta(m.concepto)}<small>{fechaHora(m.fecha)} · <span className="solo-ancho">transacción </span>#{m.id_transaccion}</small></span>
            </span>) },
          { titulo: 'Valor', num: true, valor: (m: any) => (m.tipo === 'debito'
            ? <span>−{pesos(m.valor)}</span> : <span className="valor-entra">+{pesos(m.valor)}</span>) },
          { titulo: 'Saldo', num: true, soloAncho: true, valor: (m: any) => <span className="tenue">{pesos(m.saldo_resultante)}</span> },
        ]} />
      </Tarjeta>
    </div>
  );
}

/** Motivo por el que el valor no se puede mover: el saldo de la cuenta o el tope del canal. */
function impedimento(cuenta: Cuenta, valor: string, canal?: Canal): string | undefined {
  if (Number(valor) > cuenta.saldo) return 'Supera el saldo disponible de la cuenta';
  if (canal && Number(valor) > canal.tope_transaccion) return `Supera el tope de ${canal.nombre}: ${pesos(canal.tope_transaccion)} por operación`;
  return undefined;
}

export function Cuentas({ cuentas, alAbrir }: { cuentas: Cuenta[] | null; alAbrir: () => void }) {
  const [elegida, setElegida] = useState<number | null>(null);
  const [abriendo, setAbriendo] = useState(false);
  const id = elegida ?? cuentas?.[0]?.id_cuenta ?? null;

  return (
    <div className="rejilla">
      {abriendo && <AbrirCuenta cuentas={cuentas ?? []} alTerminar={(abierta) => { setAbriendo(false); if (abierta) alAbrir(); }} />}
      <div className="mis-cuentas">
        <Tarjeta titulo="Mis cuentas" accion={!abriendo && (
          <button onClick={() => setAbriendo(true)}>{cuentas?.length === 0 ? 'Abrir mi primera cuenta' : 'Abrir otra cuenta'}</button>)}>
          {cuentas?.length === 0 && <p className="vacio">Aún no tiene cuentas</p>}
          <div className="cuentas">
            {(cuentas ?? []).map((c) => (
              <button key={c.id_cuenta} className={'cuenta-tarjeta' + (c.id_cuenta === id ? ' activa' : '')} onClick={() => setElegida(c.id_cuenta)}
                aria-pressed={c.id_cuenta === id}>
                <span className="cuenta-tipo"><Icono nombre={c.tipo} />{NOMBRE_TIPO[c.tipo] ?? etiqueta(c.tipo)}</span>
                <small>N.º {c.numero}</small>
                <strong>{pesos(c.saldo)}</strong>
                <EstadoDe valor={c.estado} />
              </button>
            ))}
          </div>
        </Tarjeta>
      </div>
      {id && <Movimientos id={id} version={cuentas} porPagina={6} />}
    </div>
  );
}

/** Apertura de cuenta en dos pasos (elegir el tipo y confirmar): un clic suelto ya no abre una cuenta. */
function AbrirCuenta({ cuentas, alTerminar }: { cuentas: Cuenta[]; alTerminar: (abierta: boolean) => void }) {
  const [tipo, setTipo] = useState<'ahorro' | 'corriente' | null>(null);
  const abrir = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  const yaTiene = (t: string) => cuentas.filter((c) => c.tipo === t).length;

  async function enviar() {
    if (!tipo) return;
    const ok = await confirmar({
      titulo: `¿Abrir una ${NOMBRE_TIPO[tipo].toLowerCase()}?`,
      filas: [['Producto', NOMBRE_TIPO[tipo]], ['Titular', 'Usted'], ['Cuentas de este tipo que ya tiene', String(yaTiene(tipo))]],
      nota: 'La cuenta queda activa de inmediato y aparece en su lista de productos.',
      boton: 'Abrir la cuenta',
    });
    if (!ok) return;
    const r = await abrir.ejecutar(() => api('/captacion/cuentas', 'POST', { tipo }));
    if (r) alTerminar(true);
  }

  return (
    <Tarjeta ancho titulo="Abrir una cuenta" accion={<button className="enlace" onClick={() => alTerminar(false)}>Cancelar</button>}>
      <div className="opciones-tipo" role="radiogroup" aria-label="Tipo de cuenta">
        {(['ahorro', 'corriente'] as const).map((t) => (
          <button key={t} role="radio" aria-checked={tipo === t} className={tipo === t ? 'activa' : ''} onClick={() => setTipo(t)}>
            <strong>{NOMBRE_TIPO[t]}</strong>
            <span>{t === 'ahorro' ? 'Genera intereses (1,5 % E.A.)' : 'Para pagos frecuentes, sin intereses'}</span>
            {yaTiene(t) > 0 && <span>Ya tiene {yaTiene(t)} de este tipo</span>}
          </button>
        ))}
      </div>
      <Aviso mensaje={abrir.mensaje} />
      <div className="acciones">
        <button className="primario" disabled={!tipo || abrir.ocupado} onClick={enviar}>Continuar</button>
      </div>
      {dialogo}
    </Tarjeta>
  );
}

type PropsOperacion = { cuentas: Cuenta[] | null; canal?: Canal; alTerminar: () => void };

export function Transferir({ cuentas, canal, alTerminar }: PropsOperacion) {
  const t = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  const [f, setF] = useState({ origen: '', numero: '', valor: '' });
  const origen = cuentaDe(cuentas ?? [], f.origen);
  if (!origen) return <SinCuenta cuentas={cuentas} />;
  const impide = impedimento(origen, f.valor, canal);

  async function transferir(desde: Cuenta) {
    t.limpiar();
    const destino = await t.ejecutar(() => api(`/captacion/cuentas/numero/${f.numero.trim()}`));
    if (!destino) return;
    const ok = await confirmar({
      titulo: '¿Confirma la transferencia?',
      filas: [['Desde', nombreCuenta(desde)], ['Hacia', `${NOMBRE_TIPO[destino.tipo] ?? 'Cuenta'} N.º ${destino.numero}`],
        ['Valor', pesos(Number(f.valor))], ['Canal', canal?.nombre ?? 'Portal web']],
      nota: 'Revise el número de la cuenta destino: una transferencia aplicada no se reversa desde el portal.',
      boton: `Transferir ${pesos(Number(f.valor))}`,
    });
    if (!ok) return;
    const r = await t.ejecutar(() => api('/operaciones/transacciones', 'POST', {
      tipo: 'transferencia', valor: Number(f.valor), id_cuenta_origen: desde.id_cuenta, id_cuenta_destino: destino.id_cuenta,
    }), (r: any) => `Transferencia aplicada. Comprobante #${r.transaccion.id_transaccion}. Nuevo saldo: ${pesos(r.saldo_origen)}`);
    if (r) { setF({ ...f, numero: '', valor: '' }); alTerminar(); }
  }

  return (
    <div className="rejilla">
      <Tarjeta titulo="Transferir a otra cuenta" detalle="Se aplica de inmediato">
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); transferir(origen); }}>
          <Campo etiqueta="Desde"><SelectorCuenta cuentas={cuentas ?? []} valor={f.origen} cambiar={(v) => setF({ ...f, origen: v })} /></Campo>
          <Campo etiqueta="Número de la cuenta destino" ayuda="Prueba con 4000000048 (Valentina Gómez)">
            <input value={f.numero} onChange={(e) => setF({ ...f, numero: e.target.value.replace(/\D/g, '') })} required inputMode="numeric" />
          </Campo>
          <Campo etiqueta="Valor" ayuda={impide ?? enPesos(f.valor)} error={!!impide}>
            <input type="number" min="1" inputMode="numeric" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} required />
          </Campo>
          <Aviso mensaje={t.mensaje} />
          <button className="primario" disabled={t.ocupado || !!impide || canal?.activo === false}>Revisar y transferir</button>
        </form>
      </Tarjeta>
      <Movimientos id={origen.id_cuenta} version={cuentas} porPagina={4} soloAncho />
      {dialogo}
    </div>
  );
}

export function Pagar({ cuentas, canal, alTerminar }: PropsOperacion) {
  const convenios = useCarga<any[]>(() => api('/operaciones/convenios'));
  const p = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  const [f, setF] = useState({ origen: '', convenio: '', referencia: '', valor: '' });
  const origen = cuentaDe(cuentas ?? [], f.origen);
  if (!origen) return <SinCuenta cuentas={cuentas} />;
  const impide = impedimento(origen, f.valor, canal);

  async function pagar(desde: Cuenta) {
    const convenio = (convenios.datos ?? []).find((c) => String(c.id_convenio) === f.convenio) ?? convenios.datos?.[0];
    const ok = await confirmar({
      titulo: '¿Confirma el pago?',
      filas: [['Desde', nombreCuenta(desde)], ['Convenio', convenio?.empresa ?? '—'], ['Referencia', f.referencia], ['Valor', pesos(Number(f.valor))],
        ['Canal', canal?.nombre ?? 'Portal web']],
      boton: `Pagar ${pesos(Number(f.valor))}`,
    });
    if (!ok) return;
    const r = await p.ejecutar(() => api('/operaciones/transacciones', 'POST', {
      tipo: 'pago_recaudo', valor: Number(f.valor), id_cuenta_origen: desde.id_cuenta, id_convenio: convenio?.id_convenio, referencia: f.referencia,
    }), (r: any) => `Pago aplicado. Comprobante #${r.transaccion.id_transaccion}. Nuevo saldo: ${pesos(r.saldo_origen)}`);
    if (r) { setF({ ...f, referencia: '', valor: '' }); alTerminar(); }
  }

  return (
    <div className="rejilla">
      <Tarjeta titulo="Pagar servicios e impuestos" detalle="Recaudo por convenio">
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); pagar(origen); }}>
          <Campo etiqueta="Desde"><SelectorCuenta cuentas={cuentas ?? []} valor={f.origen} cambiar={(v) => setF({ ...f, origen: v })} /></Campo>
          <Campo etiqueta="Convenio">
            <select value={f.convenio} onChange={(e) => setF({ ...f, convenio: e.target.value })}>
              {(convenios.datos ?? []).map((c) => <option key={c.id_convenio} value={c.id_convenio}>{c.empresa}</option>)}
            </select>
          </Campo>
          <Campo etiqueta="Referencia de pago"><input value={f.referencia} onChange={(e) => setF({ ...f, referencia: e.target.value })} required /></Campo>
          <Campo etiqueta="Valor" ayuda={impide ?? enPesos(f.valor)} error={!!impide}>
            <input type="number" min="1" inputMode="numeric" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} required />
          </Campo>
          <Aviso mensaje={p.mensaje} />
          <button className="primario" disabled={p.ocupado || !!impide || canal?.activo === false}>Revisar y pagar</button>
        </form>
      </Tarjeta>
      <Movimientos id={origen.id_cuenta} version={cuentas} porPagina={5} soloAncho />
      {dialogo}
    </div>
  );
}

/** CDT del cliente: constituir, consultar y redimir. La usan el cliente y, desde la ficha, el asesor. */
export function Cdts({ cuentas, cdts, alTerminar, titulo = 'Mis CDT' }: { cuentas: Cuenta[] | null; cdts: any[] | null; alTerminar: () => void; titulo?: string }) {
  const a = useAccion();
  const redencion = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  const [f, setF] = useState({ origen: '', monto: '', plazo: '180' });
  const origen = cuentaDe(cuentas ?? [], f.origen);
  if (!origen) return <SinCuenta cuentas={cuentas} />;
  const vence = new Date(Date.now() + Number(f.plazo) * 86_400_000).toISOString();

  async function constituir(desde: Cuenta) {
    const ok = await confirmar({
      titulo: '¿Constituir el CDT?',
      filas: [['Monto', pesos(Number(f.monto))], ['Plazo', `${f.plazo} días`], ['Tasa', `${decimal(TASAS_CDT[Number(f.plazo)])} % E.A.`],
        ['Vence', fecha(vence)], ['Se debita de', nombreCuenta(desde)]],
      nota: 'El dinero queda invertido hasta el vencimiento.',
      boton: 'Constituir',
    });
    if (!ok) return;
    const r = await a.ejecutar(() => api('/captacion/cdts', 'POST', {
      id_cuenta_origen: desde.id_cuenta, monto: Number(f.monto), plazo_dias: Number(f.plazo),
    }), (c: any) => `CDT constituido a ${decimal(c.tasa_ea)} % E.A. Interés estimado al vencimiento: ${pesos(c.interes_estimado)}`);
    if (r) { setF({ ...f, monto: '' }); alTerminar(); }
  }

  async function redimir(c: any) {
    const destino = (cuentas ?? []).find((x) => x.id_cuenta === c.id_cuenta_origen);
    const ok = await confirmar({
      titulo: c.vencido ? '¿Redimir el CDT?' : '¿Redimir el CDT antes del vencimiento?',
      filas: [['Vence', fecha(c.fecha_vencimiento)], ['Capital', pesos(c.liquidacion.capital)], ['Intereses', pesos(c.liquidacion.interes)],
        ['Total a recibir', pesos(c.liquidacion.total)], ['Se abona en', destino ? nombreCuenta(destino) : 'la cuenta de origen']],
      nota: c.vencido ? undefined : 'La redención anticipada devuelve el capital y no paga intereses.',
      boton: `Redimir ${pesos(c.liquidacion.total)}`,
      peligro: !c.vencido,
    });
    if (!ok) return;
    const r = await redencion.ejecutar(() => api(`/captacion/cdts/${c.id_cdt}/redencion`, 'POST'),
      (x: any) => `CDT redimido. Se abonaron ${pesos(x.liquidacion.total)} con la transacción #${x.id_transaccion_redencion}`);
    if (r) alTerminar();
  }

  const impide = impedimento(origen, f.monto) ?? (f.monto && Number(f.monto) < 1_000_000 ? 'El monto mínimo es $ 1.000.000' : undefined);

  return (
    <div className="rejilla">
      <Tarjeta titulo="Constituir un CDT" detalle="Monto mínimo $ 1.000.000">
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); constituir(origen); }}>
          <Campo etiqueta="Debitar de"><SelectorCuenta cuentas={cuentas ?? []} valor={f.origen} cambiar={(v) => setF({ ...f, origen: v })} /></Campo>
          <div className="fila-campos fila-cdt">
            <Campo etiqueta="Monto" ayuda={impide ?? enPesos(f.monto)} error={!!impide}>
              <input type="number" min="1000000" inputMode="numeric" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} required />
            </Campo>
            <Campo etiqueta="Plazo">
              <select value={f.plazo} onChange={(e) => setF({ ...f, plazo: e.target.value })}>
                {Object.entries(TASAS_CDT).map(([d, tasa]) => <option key={d} value={d}>{d} días · {decimal(tasa)} % E.A.</option>)}
              </select>
            </Campo>
          </div>
          <Aviso mensaje={a.mensaje} />
          <button className="primario" disabled={a.ocupado || !!impide}>Revisar y constituir</button>
        </form>
      </Tarjeta>
      <Tarjeta titulo={titulo} detalle="Al vencimiento pagan capital e intereses">
        <Aviso mensaje={redencion.mensaje} />
        <Tabla filas={cdts} porPagina={5} vacio="No tiene CDT" columnas={[
          { titulo: 'Monto', num: true, valor: (c: any) => pesos(c.monto) },
          { titulo: 'Plazo', valor: (c: any) => `${c.plazo_dias} días` },
          { titulo: 'Tasa', num: true, valor: (c: any) => `${decimal(c.tasa_ea)} %` },
          { titulo: 'Vence', nowrap: true, valor: (c: any) => fecha(c.fecha_vencimiento) },
          { titulo: 'Estado', valor: (c: any) => <EstadoDe valor={c.estado} /> },
          { titulo: '', valor: (c: any) => c.estado === 'activo' && <button className="enlace" disabled={redencion.ocupado} onClick={() => redimir(c)}>Redimir</button> },
        ]} />
      </Tarjeta>
      {dialogo}
    </div>
  );
}

export function Creditos({ cuentas, creditos, alTerminar }: { cuentas: Cuenta[]; creditos: any[] | null; alTerminar: () => void }) {
  const solicitudes = useCarga<any[]>(() => api('/colocacion/solicitudes'));
  const paginaSolicitudes = usePaginas<any>(solicitudes.datos, 3);
  const [elegido, setElegido] = useState<number | null>(null);
  const detalle = useCarga<any>(() => (elegido ? api(`/colocacion/creditos/${elegido}`) : Promise.resolve(null)), [elegido]);
  const pago = useAccion();
  const sol = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  const [cuentaPago, setCuentaPago] = useState('');
  const [f, setF] = useState({ linea: 'libre_inversion', monto: '', plazo: '36', ingresos: '' });
  const [simulacion, setSimulacion] = useState<any>(null);
  const datos = () => ({ linea: f.linea, monto: Number(f.monto), plazo_meses: Number(f.plazo), ingresos_mensuales: Number(f.ingresos) });
  const proxima = (detalle.datos?.cuotas ?? []).find((q: any) => q.estado !== 'pagada');

  async function simular() {
    const s = await sol.ejecutar(() => api('/colocacion/simulaciones', 'POST', datos()));
    setSimulacion(s);
    return s;
  }
  async function solicitar() {
    const s = simulacion ?? await simular();
    if (!s) return;
    const ok = await confirmar({
      titulo: '¿Radicar la solicitud?',
      filas: [['Línea', etiqueta(f.linea)], ['Monto', pesos(Number(f.monto))], ['Plazo', `${f.plazo} meses`],
        ['Cuota estimada', pesos(s.cuota)], ['Cuota / ingresos', `${Math.round(s.relacion_cuota_ingreso * 100)} %`]],
      nota: 'Un analista evaluará la solicitud con la central de riesgo. El estado se ve en "Mis solicitudes".',
      boton: 'Radicar',
    });
    if (!ok) return;
    const r = await sol.ejecutar(() => api('/colocacion/solicitudes', 'POST', datos()),
      (x: any) => `Solicitud #${x.id_solicitud} radicada: un analista la evaluará`);
    if (r) { setSimulacion(null); solicitudes.recargar(); }
  }
  async function pagar() {
    const origen = cuentaDe(cuentas, cuentaPago);
    if (!origen) return;
    const ok = await confirmar({
      titulo: `¿Pagar la cuota ${proxima?.numero ?? ''}?`,
      filas: [['Crédito', detalle.datos.numero], ['Vence', fecha(proxima?.fecha_vencimiento)],
        ['Valor', pesos((proxima?.capital ?? 0) + (proxima?.interes ?? 0))], ['Se debita de', nombreCuenta(origen)]],
      boton: 'Pagar la cuota',
    });
    if (!ok) return;
    const r = await pago.ejecutar(() => api(`/colocacion/creditos/${elegido}/pagos`, 'POST', { id_cuenta_origen: origen.id_cuenta }),
      () => 'Cuota pagada');
    if (r) { detalle.recargar(); alTerminar(); }
  }
  const cambiar = (cambio: Partial<typeof f>) => { setF({ ...f, ...cambio }); setSimulacion(null); };

  return (
    <div className="rejilla">
      <Tarjeta ancho titulo="Mis créditos" detalle="Seleccione uno para ver su plan de pagos">
        <Tabla filas={creditos} vacio="No tiene créditos" seleccion={(c: any) => setElegido(c.id_credito)} activa={(c: any) => c.id_credito === elegido} columnas={[
          { titulo: 'Número', valor: (c: any) => c.numero },
          { titulo: 'Línea', valor: (c: any) => etiqueta(c.linea) },
          { titulo: 'Saldo', num: true, valor: (c: any) => pesos(c.saldo_capital) },
          { titulo: 'Estado', valor: (c: any) => <EstadoDe valor={c.estado} /> },
        ]} />
      </Tarjeta>
      {detalle.datos && (
        <Tarjeta ancho titulo={`Plan de pagos ${detalle.datos.numero}`} detalle={`${decimal(detalle.datos.tasa_ea)} % E.A. · ${detalle.datos.plazo_meses} meses`}>
          {detalle.datos.estado === 'vigente' && proxima && (
            <div className="acciones">
              <select value={cuentaPago} onChange={(e) => setCuentaPago(e.target.value)} style={{ width: 'auto' }} aria-label="Cuenta para pagar">
                {cuentas.map((c) => <option key={c.id_cuenta} value={c.id_cuenta}>{nombreCuenta(c)} · {pesos(c.saldo)}</option>)}
              </select>
              <button className="primario" disabled={pago.ocupado || !cuentas.length} onClick={pagar}>Pagar la cuota {proxima.numero}</button>
            </div>
          )}
          <Aviso mensaje={pago.mensaje} />
          <Tabla key={detalle.datos.id_credito} porPagina={6} filas={detalle.datos.cuotas} columnas={[
            { titulo: 'N.º', valor: (q: any) => q.numero },
            { titulo: 'Vence', nowrap: true, valor: (q: any) => fecha(q.fecha_vencimiento) },
            { titulo: 'Capital', num: true, valor: (q: any) => pesos(q.capital) },
            { titulo: 'Interés', num: true, valor: (q: any) => pesos(q.interes) },
            { titulo: 'Estado', valor: (q: any) => <EstadoDe valor={q.estado} /> },
          ]} />
        </Tarjeta>
      )}
      <Tarjeta titulo="Solicitar un crédito" detalle="La cuota no puede superar el 40 % de sus ingresos">
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); solicitar(); }}>
          <Campo etiqueta="Línea">
            <select value={f.linea} onChange={(e) => cambiar({ linea: e.target.value })}>
              <option value="libre_inversion">Libre inversión · 21,5 % E.A.</option>
              <option value="vehicular">Vehicular · 15,8 % E.A.</option>
              <option value="educativo">Educativo · 11,2 % E.A.</option>
              <option value="hipotecario">Hipotecario · 12,5 % E.A.</option>
            </select>
          </Campo>
          <div className="fila-campos">
            <Campo etiqueta="Monto" ayuda={enPesos(f.monto)}><input type="number" value={f.monto} onChange={(e) => cambiar({ monto: e.target.value })} required /></Campo>
            <Campo etiqueta="Plazo (meses)"><input type="number" value={f.plazo} onChange={(e) => cambiar({ plazo: e.target.value })} required /></Campo>
          </div>
          <Campo etiqueta="Ingresos mensuales" ayuda={enPesos(f.ingresos)}>
            <input type="number" value={f.ingresos} onChange={(e) => cambiar({ ingresos: e.target.value })} required />
          </Campo>
          {simulacion && (
            <dl className="lista-datos">
              <dt>Cuota mensual</dt><dd><strong>{pesos(simulacion.cuota)}</strong></dd>
              <dt>Total a pagar</dt><dd>{pesos(simulacion.total_a_pagar)}</dd>
              <dt>Cuota / ingresos</dt><dd>{Math.round(simulacion.relacion_cuota_ingreso * 100)} %</dd>
            </dl>
          )}
          <Aviso mensaje={sol.mensaje} />
          <div className="acciones">
            <button type="button" disabled={sol.ocupado || !f.monto || !f.ingresos} onClick={simular}>Simular cuota</button>
            <button className="primario" disabled={sol.ocupado}>Revisar y radicar</button>
          </div>
        </form>
      </Tarjeta>
      <Tarjeta titulo="Mis solicitudes" detalle="Etapas de cada solicitud, de la radicación al desembolso">
        {(solicitudes.datos ?? []).length === 0 ? <p className="tenue">Sin solicitudes</p> : (
          <ul className="lista-solicitudes">
            {paginaSolicitudes.visibles.map((s: any) => (
              <li key={s.id_solicitud}>
                <div className="tarjeta-cab"><strong>{etiqueta(s.linea)} · {pesos(s.monto)}</strong><span className="tenue">Solicitud #{s.id_solicitud}</span></div>
                <ProgresoSolicitud estado={s.estado} />
              </li>
            ))}
          </ul>
        )}
        {paginaSolicitudes.paginador}
      </Tarjeta>
      {dialogo}
    </div>
  );
}

/** Notificaciones por SMS y correo (simuladas: en producción salen por Amazon SNS y SES). */
export function Avisos({ avisos, alLeer }: { avisos: any[] | null; alLeer: () => void }) {
  const a = useAccion();
  const pagina = usePaginas(avisos, 8);
  return (
    <Tarjeta titulo="Mensajes del banco" detalle="Enviados por SMS y correo electrónico (simulados en el prototipo)">
      <Aviso mensaje={a.mensaje} />
      {!avisos ? <p className="tenue">Cargando…</p> : avisos.length === 0 ? <p className="vacio">No tiene notificaciones</p> : (
        <ul className="lista-avisos">
          {pagina.visibles.map((n) => (
            <li key={n.id_notificacion} className={n.leida ? '' : 'sin-leer'}>
              <div>
                <strong>{n.asunto}</strong>
                <p>{n.mensaje}</p>
                <small className="tenue">{fechaHora(n.fecha)} · {n.canal === 'sms' ? 'SMS' : 'Correo'}</small>
              </div>
              {!n.leida && (
                <button className="enlace nowrap" disabled={a.ocupado} onClick={async () => {
                  if (await a.ejecutar(() => api(`/clientes/notificaciones/${n.id_notificacion}`, 'PATCH'))) alLeer();
                }}>Marcar leída</button>)}
            </li>
          ))}
        </ul>
      )}
      {pagina.paginador}
    </Tarjeta>
  );
}
