// Canal del cliente (portal web / portal empresarial).
import { useState } from 'react';
import { api, canalActual, elegirCanal, useAccion, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import {
  Aviso, Campo, Cifra, EstadoDe, Icono, Pestanas, ProgresoSolicitud, Tabla, Tarjeta, enPesos, etiqueta, fecha, fechaHora,
  nombreCuenta, pesos, useConfirmar,
} from '../ui.tsx';

type Cuenta = { id_cuenta: number; numero: string; tipo: string; saldo: number; estado: string; ciudad: string };
type Pestana = 'cuentas' | 'mover' | 'cdt' | 'creditos' | 'avisos';

const NOMBRE_TIPO: Record<string, string> = { ahorro: 'Cuenta de ahorros', corriente: 'Cuenta corriente' };
const TASAS_CDT: Record<number, number> = { 90: 9.5, 180: 10.2, 360: 11, 540: 11.4 };

export default function MisProductos({ usuario }: { usuario: Usuario }) {
  const [pestana, setPestana] = useState<Pestana>('cuentas');
  const avisos = useCarga<any[]>(() => api('/clientes/notificaciones'), [pestana]);
  const sinLeer = (avisos.datos ?? []).filter((n) => !n.leida).length;
  const [canal, setCanal] = useState(canalActual());
  const canales = useCarga<any[]>(() => api('/operaciones/canales'));
  const cuentas = useCarga<Cuenta[]>(() => api('/captacion/cuentas'));
  const cdts = useCarga<any[]>(() => api('/captacion/cdts'));
  const creditos = useCarga<any[]>(() => api('/colocacion/creditos'));
  const refrescar = () => { cuentas.recargar(); cdts.recargar(); creditos.recargar(); };

  const total = (cuentas.datos ?? []).reduce((s, c) => s + c.saldo, 0);
  const totalCdt = (cdts.datos ?? []).filter((c) => c.estado === 'activo').reduce((s, c) => s + c.monto, 0);
  const deuda = (creditos.datos ?? []).filter((c) => c.estado === 'vigente').reduce((s, c) => s + c.saldo_capital, 0);
  const canalElegido = (canales.datos ?? []).find((x) => x.codigo === canal);
  const persona = !usuario.nombre.match(/S\.A\.S|Ltda|S\.A\./);

  return (
    <>
      <div className="saludo">
        <h2>{persona ? `Hola, ${usuario.nombre.split(' ').slice(0, 2).join(' ')}` : usuario.nombre}</h2>
        <label className="canal tenue">
          Opera desde
          <select value={canal} onChange={(e) => { elegirCanal(e.target.value); setCanal(e.target.value); }}>
            {(canales.datos ?? []).filter((c) => c.codigo !== 'oficina').map((c) => (
              <option key={c.codigo} value={c.codigo}>{c.nombre}{c.activo ? '' : ' (fuera de servicio)'}</option>
            ))}
          </select>
          {canalElegido && (canalElegido.activo
            ? <span>· tope por operación {pesos(canalElegido.tope_transaccion)}</span>
            : <span className="estado estado-error"><span aria-hidden="true">✕</span>Canal suspendido por el administrador</span>)}
        </label>
      </div>
      <div className="cifras">
        <Cifra titulo="Saldo en cuentas" valor={pesos(total)} detalle={`${cuentas.datos?.length ?? 0} cuentas`} />
        <Cifra titulo="Inversiones en CDT" valor={pesos(totalCdt)} detalle={`${(cdts.datos ?? []).filter((c) => c.estado === 'activo').length} activos`} />
        <Cifra titulo="Saldo de créditos" valor={pesos(deuda)} detalle={deuda ? 'Capital pendiente' : 'Sin deudas vigentes'} />
      </div>
      <nav className="rapidas" aria-label="Accesos rápidos">
        <button onClick={() => setPestana('mover')}><Icono nombre="transferir" />Transferir</button>
        <button onClick={() => setPestana('mover')}><Icono nombre="pagar" />Pagar servicios</button>
        <button onClick={() => setPestana('cdt')}><Icono nombre="cdt" />Abrir un CDT</button>
        <button onClick={() => setPestana('creditos')}><Icono nombre="solicitar" />Solicitar crédito</button>
      </nav>
      <Pestanas activa={pestana} cambiar={setPestana}
        opciones={[['cuentas', 'Cuentas y movimientos'], ['mover', 'Transferir y pagar'], ['cdt', 'CDT'], ['creditos', 'Créditos'],
          ['avisos', `Notificaciones${sinLeer ? ` (${sinLeer})` : ''}`]]} />
      <Aviso mensaje={cuentas.error} />
      {pestana === 'cuentas' && <Cuentas cuentas={cuentas.datos} alAbrir={refrescar} />}
      {pestana === 'mover' && <Mover cuentas={cuentas.datos ?? []} canal={canalElegido} alTerminar={refrescar} />}
      {pestana === 'cdt' && <Cdts cuentas={cuentas.datos ?? []} cdts={cdts.datos} alTerminar={refrescar} />}
      {pestana === 'creditos' && <Creditos cuentas={cuentas.datos ?? []} creditos={creditos.datos} alTerminar={refrescar} />}
      {pestana === 'avisos' && <Avisos avisos={avisos.datos} alLeer={avisos.recargar} />}
    </>
  );
}

/** Selector de cuenta de origen: tipo, últimos dígitos y saldo disponible. */
function SelectorCuenta({ cuentas, valor, cambiar }: { cuentas: Cuenta[]; valor: string; cambiar: (v: string) => void }) {
  return (
    <select value={valor || String(cuentas[0]?.id_cuenta ?? '')} onChange={(e) => cambiar(e.target.value)}>
      {cuentas.map((c) => <option key={c.id_cuenta} value={c.id_cuenta}>{nombreCuenta(c)} · disponible {pesos(c.saldo)}</option>)}
    </select>
  );
}

const cuentaDe = (cuentas: Cuenta[], id: string) => cuentas.find((c) => String(c.id_cuenta) === id) ?? cuentas[0];

function Cuentas({ cuentas, alAbrir }: { cuentas: Cuenta[] | null; alAbrir: () => void }) {
  const [elegida, setElegida] = useState<number | null>(null);
  const [abriendo, setAbriendo] = useState(false);
  const id = elegida ?? cuentas?.[0]?.id_cuenta ?? null;
  const detalle = useCarga<any>(() => (id ? api(`/captacion/cuentas/${id}`) : Promise.resolve(null)), [id, cuentas]);

  return (
    <div className="columna">
      <div className="cuentas">
        {(cuentas ?? []).map((c) => (
          <button key={c.id_cuenta} className={'cuenta-tarjeta' + (c.id_cuenta === id ? ' activa' : '')} onClick={() => setElegida(c.id_cuenta)}
            aria-pressed={c.id_cuenta === id}>
            <span className="cuenta-tipo"><Icono nombre={c.tipo} />{NOMBRE_TIPO[c.tipo] ?? etiqueta(c.tipo)}</span>
            <small>N.º {c.numero}</small>
            <small>Saldo disponible</small>
            <strong>{pesos(c.saldo)}</strong>
            <EstadoDe valor={c.estado} />
          </button>
        ))}
        {!abriendo && (
          <button className="cuenta-tarjeta cuenta-nueva" onClick={() => setAbriendo(true)}>
            <Icono nombre="solicitar" />Abrir otra cuenta
          </button>
        )}
      </div>
      {abriendo && <AbrirCuenta cuentas={cuentas ?? []} alTerminar={(abierta) => { setAbriendo(false); if (abierta) alAbrir(); }} />}
      {detalle.datos && (
        <Tarjeta titulo={`Movimientos · ${nombreCuenta(detalle.datos.cuenta)}`}
          detalle={`Saldo leído de la ${detalle.datos.fuente_saldo === 'cache' ? 'caché de saldos (ElastiCache)' : 'base de datos (Aurora PostgreSQL)'}`}>
          <Tabla filas={detalle.datos.movimientos} vacio="La cuenta aún no tiene movimientos" columnas={[
            { titulo: 'Movimiento', valor: (m: any) => (
              <span className={`movimiento ${m.tipo === 'debito' ? 'sale' : 'entra'}`}>
                <Icono nombre={m.tipo === 'debito' ? 'sale' : 'entra'} />
                <span>{etiqueta(m.concepto)}<small>{fechaHora(m.fecha)} · transacción #{m.id_transaccion}</small></span>
              </span>) },
            { titulo: 'Valor', num: true, valor: (m: any) => (m.tipo === 'debito'
              ? <span>−{pesos(m.valor)}</span> : <span className="valor-entra">+{pesos(m.valor)}</span>) },
            { titulo: 'Saldo', num: true, valor: (m: any) => <span className="tenue">{pesos(m.saldo_resultante)}</span> },
          ]} />
        </Tarjeta>
      )}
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
    <Tarjeta titulo="Abrir otra cuenta" accion={<button className="enlace" onClick={() => alTerminar(false)}>Cancelar</button>}>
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

function Mover({ cuentas, canal, alTerminar }: { cuentas: Cuenta[]; canal: any; alTerminar: () => void }) {
  const convenios = useCarga<any[]>(() => api('/operaciones/convenios'));
  const t = useAccion();
  const p = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  const [tr, setTr] = useState({ origen: '', numero: '', valor: '' });
  const [pg, setPg] = useState({ origen: '', convenio: '', referencia: '', valor: '' });
  const origenTr = cuentaDe(cuentas, tr.origen);
  const origenPg = cuentaDe(cuentas, pg.origen);
  const excede = (c: Cuenta | undefined, v: string) => (c && Number(v) > c.saldo ? 'Supera el saldo disponible de la cuenta' : undefined);

  async function transferir() {
    t.limpiar();
    const destino = await t.ejecutar(() => api(`/captacion/cuentas/numero/${tr.numero.trim()}`));
    if (!destino) return;
    const ok = await confirmar({
      titulo: '¿Confirma la transferencia?',
      filas: [['Desde', nombreCuenta(origenTr)], ['Hacia', `${NOMBRE_TIPO[destino.tipo] ?? 'Cuenta'} N.º ${destino.numero}`],
        ['Valor', pesos(Number(tr.valor))], ['Canal', canal?.nombre ?? 'Portal web']],
      nota: 'Revise el número de la cuenta destino: una transferencia aplicada no se reversa desde el portal.',
      boton: `Transferir ${pesos(Number(tr.valor))}`,
    });
    if (!ok) return;
    const r = await t.ejecutar(() => api('/operaciones/transacciones', 'POST', {
      tipo: 'transferencia', valor: Number(tr.valor), id_cuenta_origen: origenTr.id_cuenta, id_cuenta_destino: destino.id_cuenta,
    }), (r: any) => `Transferencia aplicada. Comprobante #${r.transaccion.id_transaccion}. Nuevo saldo: ${pesos(r.saldo_origen)}`);
    if (r) { setTr({ ...tr, numero: '', valor: '' }); alTerminar(); }
  }

  async function pagar() {
    const convenio = (convenios.datos ?? []).find((c) => String(c.id_convenio) === pg.convenio) ?? convenios.datos?.[0];
    const ok = await confirmar({
      titulo: '¿Confirma el pago?',
      filas: [['Desde', nombreCuenta(origenPg)], ['Convenio', convenio?.empresa ?? '—'], ['Referencia', pg.referencia], ['Valor', pesos(Number(pg.valor))]],
      boton: `Pagar ${pesos(Number(pg.valor))}`,
    });
    if (!ok) return;
    const r = await p.ejecutar(() => api('/operaciones/transacciones', 'POST', {
      tipo: 'pago_recaudo', valor: Number(pg.valor), id_cuenta_origen: origenPg.id_cuenta, id_convenio: convenio?.id_convenio, referencia: pg.referencia,
    }), (r: any) => `Pago aplicado. Comprobante #${r.transaccion.id_transaccion}. Nuevo saldo: ${pesos(r.saldo_origen)}`);
    if (r) { setPg({ ...pg, referencia: '', valor: '' }); alTerminar(); }
  }

  return (
    <div className="rejilla">
      <Tarjeta titulo="Transferir a otra cuenta" detalle={canal ? `Tope en ${canal.nombre}: ${pesos(canal.tope_transaccion)} por operación` : undefined}>
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); transferir(); }}>
          <Campo etiqueta="Desde"><SelectorCuenta cuentas={cuentas} valor={tr.origen} cambiar={(v) => setTr({ ...tr, origen: v })} /></Campo>
          <Campo etiqueta="Número de la cuenta destino" ayuda="Prueba con 4000000048 (Valentina Gómez)">
            <input value={tr.numero} onChange={(e) => setTr({ ...tr, numero: e.target.value.replace(/\D/g, '') })} required inputMode="numeric" />
          </Campo>
          <Campo etiqueta="Valor" ayuda={excede(origenTr, tr.valor) ?? enPesos(tr.valor)}>
            <input type="number" min="1" value={tr.valor} onChange={(e) => setTr({ ...tr, valor: e.target.value })} required />
          </Campo>
          <Aviso mensaje={t.mensaje} />
          <button className="primario" disabled={t.ocupado || !!excede(origenTr, tr.valor)}>Revisar y transferir</button>
        </form>
      </Tarjeta>
      <Tarjeta titulo="Pagar servicios e impuestos" detalle="Recaudo por convenio">
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); pagar(); }}>
          <Campo etiqueta="Desde"><SelectorCuenta cuentas={cuentas} valor={pg.origen} cambiar={(v) => setPg({ ...pg, origen: v })} /></Campo>
          <Campo etiqueta="Convenio">
            <select value={pg.convenio} onChange={(e) => setPg({ ...pg, convenio: e.target.value })}>
              {(convenios.datos ?? []).map((c) => <option key={c.id_convenio} value={c.id_convenio}>{c.empresa}</option>)}
            </select>
          </Campo>
          <div className="fila-campos">
            <Campo etiqueta="Referencia de pago"><input value={pg.referencia} onChange={(e) => setPg({ ...pg, referencia: e.target.value })} required /></Campo>
            <Campo etiqueta="Valor" ayuda={excede(origenPg, pg.valor) ?? enPesos(pg.valor)}>
              <input type="number" min="1" value={pg.valor} onChange={(e) => setPg({ ...pg, valor: e.target.value })} required />
            </Campo>
          </div>
          <Aviso mensaje={p.mensaje} />
          <button className="primario" disabled={p.ocupado || !!excede(origenPg, pg.valor)}>Revisar y pagar</button>
        </form>
      </Tarjeta>
      {dialogo}
    </div>
  );
}

function Cdts({ cuentas, cdts, alTerminar }: { cuentas: Cuenta[]; cdts: any[] | null; alTerminar: () => void }) {
  const a = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  const [f, setF] = useState({ origen: '', monto: '', plazo: '180' });
  const origen = cuentaDe(cuentas, f.origen);
  const vence = new Date(Date.now() + Number(f.plazo) * 86_400_000).toISOString();

  async function constituir() {
    const ok = await confirmar({
      titulo: '¿Constituir el CDT?',
      filas: [['Monto', pesos(Number(f.monto))], ['Plazo', `${f.plazo} días`], ['Tasa', `${TASAS_CDT[Number(f.plazo)]} % E.A.`],
        ['Vence', fecha(vence)], ['Se debita de', nombreCuenta(origen)]],
      nota: 'El dinero queda invertido hasta el vencimiento.',
      boton: 'Constituir',
    });
    if (!ok) return;
    const r = await a.ejecutar(() => api('/captacion/cdts', 'POST', {
      id_cuenta_origen: origen.id_cuenta, monto: Number(f.monto), plazo_dias: Number(f.plazo),
    }), (c: any) => `CDT constituido a ${c.tasa_ea} % E.A. Interés estimado al vencimiento: ${pesos(c.interes_estimado)}`);
    if (r) { setF({ ...f, monto: '' }); alTerminar(); }
  }

  const ayudaMonto = Number(f.monto) > origen?.saldo ? 'Supera el saldo disponible de la cuenta'
    : f.monto && Number(f.monto) < 1_000_000 ? 'El monto mínimo es $ 1.000.000' : enPesos(f.monto);

  return (
    <div className="rejilla">
      <Tarjeta titulo="Constituir un CDT" detalle="Monto mínimo $ 1.000.000">
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); constituir(); }}>
          <Campo etiqueta="Debitar de"><SelectorCuenta cuentas={cuentas} valor={f.origen} cambiar={(v) => setF({ ...f, origen: v })} /></Campo>
          <div className="fila-campos">
            <Campo etiqueta="Monto" ayuda={ayudaMonto}>
              <input type="number" min="1000000" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} required />
            </Campo>
            <Campo etiqueta="Plazo">
              <select value={f.plazo} onChange={(e) => setF({ ...f, plazo: e.target.value })}>
                {Object.entries(TASAS_CDT).map(([d, tasa]) => <option key={d} value={d}>{d} días · {tasa} % E.A.</option>)}
              </select>
            </Campo>
          </div>
          <Aviso mensaje={a.mensaje} />
          <button className="primario" disabled={a.ocupado || Number(f.monto) > (origen?.saldo ?? 0)}>Revisar y constituir</button>
        </form>
      </Tarjeta>
      <Tarjeta titulo="Mis CDT">
        <Tabla filas={cdts} vacio="No tiene CDT" columnas={[
          { titulo: 'Monto', num: true, valor: (c: any) => pesos(c.monto) },
          { titulo: 'Plazo', valor: (c: any) => `${c.plazo_dias} días` },
          { titulo: 'Tasa', num: true, valor: (c: any) => `${c.tasa_ea} %` },
          { titulo: 'Vence', nowrap: true, valor: (c: any) => fecha(c.fecha_vencimiento) },
          { titulo: 'Estado', valor: (c: any) => <EstadoDe valor={c.estado} /> },
        ]} />
      </Tarjeta>
      {dialogo}
    </div>
  );
}

function Creditos({ cuentas, creditos, alTerminar }: { cuentas: Cuenta[]; creditos: any[] | null; alTerminar: () => void }) {
  const solicitudes = useCarga<any[]>(() => api('/colocacion/solicitudes'));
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
      <div className="columna">
        <Tarjeta titulo="Mis créditos" detalle="Seleccione uno para ver su plan de pagos">
          <Tabla filas={creditos} vacio="No tiene créditos" seleccion={(c: any) => setElegido(c.id_credito)} activa={(c: any) => c.id_credito === elegido} columnas={[
            { titulo: 'Número', valor: (c: any) => c.numero },
            { titulo: 'Línea', valor: (c: any) => etiqueta(c.linea) },
            { titulo: 'Saldo', num: true, valor: (c: any) => pesos(c.saldo_capital) },
            { titulo: 'Estado', valor: (c: any) => <EstadoDe valor={c.estado} /> },
          ]} />
        </Tarjeta>
        {detalle.datos && (
          <Tarjeta titulo={`Plan de pagos ${detalle.datos.numero}`} detalle={`${detalle.datos.tasa_ea} % E.A. · ${detalle.datos.plazo_meses} meses`}>
            {detalle.datos.estado === 'vigente' && proxima && (
              <div className="acciones">
                <select value={cuentaPago} onChange={(e) => setCuentaPago(e.target.value)} style={{ width: 'auto' }} aria-label="Cuenta para pagar">
                  {cuentas.map((c) => <option key={c.id_cuenta} value={c.id_cuenta}>{nombreCuenta(c)} · {pesos(c.saldo)}</option>)}
                </select>
                <button className="primario" disabled={pago.ocupado} onClick={pagar}>Pagar la cuota {proxima.numero}</button>
              </div>
            )}
            <Aviso mensaje={pago.mensaje} />
            <Tabla filas={detalle.datos.cuotas} columnas={[
              { titulo: 'N.º', valor: (q: any) => q.numero },
              { titulo: 'Vence', nowrap: true, valor: (q: any) => fecha(q.fecha_vencimiento) },
              { titulo: 'Capital', num: true, valor: (q: any) => pesos(q.capital) },
              { titulo: 'Interés', num: true, valor: (q: any) => pesos(q.interes) },
              { titulo: 'Estado', valor: (q: any) => <EstadoDe valor={q.estado} /> },
            ]} />
          </Tarjeta>
        )}
        <Tarjeta titulo="Mis solicitudes" detalle="Etapas de cada solicitud, de la radicación al desembolso">
          {(solicitudes.datos ?? []).length === 0 ? <p className="tenue">Sin solicitudes</p> : (
            <ul className="lista-solicitudes">
              {(solicitudes.datos ?? []).map((s: any) => (
                <li key={s.id_solicitud}>
                  <div className="tarjeta-cab"><strong>{etiqueta(s.linea)} · {pesos(s.monto)}</strong><span className="tenue">Solicitud #{s.id_solicitud}</span></div>
                  <ProgresoSolicitud estado={s.estado} />
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>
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
      {dialogo}
    </div>
  );
}

/** Notificaciones por SMS y correo (simuladas: en producción salen por Amazon SNS y SES). */
function Avisos({ avisos, alLeer }: { avisos: any[] | null; alLeer: () => void }) {
  return (
    <Tarjeta titulo="Notificaciones" detalle="Mensajes enviados por SMS y correo electrónico (simulados en el prototipo)">
      <Tabla filas={avisos} vacio="No tiene notificaciones" columnas={[
        { titulo: 'Fecha', nowrap: true, valor: (n: any) => fechaHora(n.fecha) },
        { titulo: 'Medio', valor: (n: any) => (n.canal === 'sms' ? 'SMS' : 'Correo') },
        { titulo: 'Asunto', valor: (n: any) => (n.leida ? n.asunto : <strong>{n.asunto}</strong>) },
        { titulo: 'Mensaje', valor: (n: any) => n.mensaje },
        { titulo: '', valor: (n: any) => !n.leida && (
          <button className="enlace nowrap" onClick={async () => { await api(`/clientes/notificaciones/${n.id_notificacion}`, 'PATCH'); alLeer(); }}>Marcar leída</button>) },
      ]} />
    </Tarjeta>
  );
}
