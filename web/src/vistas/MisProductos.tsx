// Canal del cliente (portal web / portal empresarial).
import { useState } from 'react';
import { api, canalActual, elegirCanal, useAccion, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Campo, Cifra, EstadoDe, Pestanas, Tabla, Tarjeta, etiqueta, fecha, fechaHora, pesos } from '../ui.tsx';

type Cuenta = { id_cuenta: number; numero: string; tipo: string; saldo: number; estado: string; ciudad: string };

export default function MisProductos({ usuario }: { usuario: Usuario }) {
  const [pestana, setPestana] = useState<'cuentas' | 'mover' | 'cdt' | 'creditos' | 'avisos'>('cuentas');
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

  return (
    <>
      <div className="cifras">
        <Cifra titulo="Saldo en cuentas" valor={pesos(total)} detalle={`${cuentas.datos?.length ?? 0} cuentas`} />
        <Cifra titulo="Inversiones en CDT" valor={pesos(totalCdt)} />
        <Cifra titulo="Saldo de créditos" valor={pesos(deuda)} />
      </div>
      <div className="acciones" style={{ marginBottom: 12 }}>
        <span className="tenue">Canal de acceso:</span>
        <select value={canal} style={{ width: 'auto' }} onChange={(e) => { elegirCanal(e.target.value); setCanal(e.target.value); }}>
          {(canales.datos ?? []).filter((c) => c.codigo !== 'oficina').map((c) => (
            <option key={c.codigo} value={c.codigo}>{c.nombre}{c.activo ? '' : ' (fuera de servicio)'}</option>
          ))}
        </select>
        {(() => {
          const c = (canales.datos ?? []).find((x) => x.codigo === canal);
          return c && (c.activo ? <span className="tenue">Tope por transacción: {pesos(c.tope_transaccion)}</span>
            : <span className="estado estado-error"><span aria-hidden="true">✕</span>Canal suspendido por el administrador</span>);
        })()}
      </div>
      <Pestanas activa={pestana} cambiar={setPestana}
        opciones={[['cuentas', 'Cuentas y movimientos'], ['mover', 'Transferir y pagar'], ['cdt', 'CDT'], ['creditos', 'Créditos'],
          ['avisos', `Notificaciones${sinLeer ? ` (${sinLeer})` : ''}`]]} />
      <Aviso mensaje={cuentas.error} />
      {pestana === 'cuentas' && <Cuentas cuentas={cuentas.datos} alAbrir={refrescar} usuario={usuario} />}
      {pestana === 'mover' && <Mover cuentas={cuentas.datos ?? []} alTerminar={refrescar} />}
      {pestana === 'cdt' && <Cdts cuentas={cuentas.datos ?? []} cdts={cdts.datos} alTerminar={refrescar} />}
      {pestana === 'creditos' && <Creditos cuentas={cuentas.datos ?? []} creditos={creditos.datos} alTerminar={refrescar} />}
      {pestana === 'avisos' && <Avisos avisos={avisos.datos} alLeer={avisos.recargar} />}
    </>
  );
}

function Cuentas({ cuentas, alAbrir }: { cuentas: Cuenta[] | null; alAbrir: () => void; usuario: Usuario }) {
  const [elegida, setElegida] = useState<number | null>(null);
  const id = elegida ?? cuentas?.[0]?.id_cuenta ?? null;
  const detalle = useCarga<any>(() => (id ? api(`/captacion/cuentas/${id}`) : Promise.resolve(null)), [id, cuentas]);
  const abrir = useAccion();

  return (
    <div className="columna">
      <div className="cuentas">
        {(cuentas ?? []).map((c) => (
          <button key={c.id_cuenta} className={'cuenta-tarjeta' + (c.id_cuenta === id ? ' activa' : '')} onClick={() => setElegida(c.id_cuenta)}>
            <span className="tenue">Cuenta {c.tipo === 'ahorro' ? 'de ahorros' : 'corriente'} · {c.numero}</span>
            <strong>{pesos(c.saldo)}</strong>
            <EstadoDe valor={c.estado} />
          </button>
        ))}
      </div>
      <div className="acciones">
        <span className="tenue">Abrir una cuenta nueva:</span>
        {['ahorro', 'corriente'].map((tipo) => (
          <button key={tipo} disabled={abrir.ocupado} onClick={async () => {
            const r = await abrir.ejecutar(() => api('/captacion/cuentas', 'POST', { tipo }), (c: any) => `Cuenta ${c.numero} abierta`);
            if (r) alAbrir();
          }}>{tipo === 'ahorro' ? 'Cuenta de ahorros' : 'Cuenta corriente'}</button>
        ))}
      </div>
      <Aviso mensaje={abrir.mensaje} />
      {detalle.datos && (
        <Tarjeta titulo={`Movimientos de la cuenta ${detalle.datos.cuenta.numero}`}
          detalle={`Saldo leído de la ${detalle.datos.fuente_saldo === 'cache' ? 'caché de saldos (ElastiCache)' : 'base de datos (Aurora PostgreSQL)'}`}>
          <Tabla filas={detalle.datos.movimientos} vacio="La cuenta aún no tiene movimientos" columnas={[
            { titulo: 'Fecha', valor: (m: any) => fechaHora(m.fecha) },
            { titulo: 'Concepto', valor: (m: any) => etiqueta(m.concepto) },
            { titulo: 'Transacción', valor: (m: any) => `#${m.id_transaccion}` },
            { titulo: 'Valor', num: true, valor: (m: any) => (m.tipo === 'debito' ? '−' : '+') + pesos(m.valor) },
            { titulo: 'Saldo', num: true, valor: (m: any) => pesos(m.saldo_resultante) },
          ]} />
        </Tarjeta>
      )}
    </div>
  );
}

function Mover({ cuentas, alTerminar }: { cuentas: Cuenta[]; alTerminar: () => void }) {
  const convenios = useCarga<any[]>(() => api('/operaciones/convenios'));
  const t = useAccion();
  const p = useAccion();
  const [tr, setTr] = useState({ origen: '', numero: '', valor: '' });
  const [pg, setPg] = useState({ origen: '', convenio: '', referencia: '', valor: '' });
  const origenPorDefecto = String(cuentas[0]?.id_cuenta ?? '');

  async function transferir() {
    const r = await t.ejecutar(async () => {
      const destino = await api(`/captacion/cuentas/numero/${tr.numero.trim()}`);
      return api('/operaciones/transacciones', 'POST', {
        tipo: 'transferencia', valor: Number(tr.valor), id_cuenta_origen: Number(tr.origen || origenPorDefecto), id_cuenta_destino: destino.id_cuenta,
      });
    }, (r: any) => `Transferencia #${r.transaccion.id_transaccion} aplicada. Nuevo saldo: ${pesos(r.saldo_origen)}`);
    if (r) { setTr({ ...tr, numero: '', valor: '' }); alTerminar(); }
  }

  async function pagar() {
    const r = await p.ejecutar(() => api('/operaciones/transacciones', 'POST', {
      tipo: 'pago_recaudo', valor: Number(pg.valor), id_cuenta_origen: Number(pg.origen || origenPorDefecto),
      id_convenio: Number(pg.convenio || convenios.datos?.[0]?.id_convenio), referencia: pg.referencia,
    }), (r: any) => `Pago #${r.transaccion.id_transaccion} aplicado. Nuevo saldo: ${pesos(r.saldo_origen)}`);
    if (r) { setPg({ ...pg, referencia: '', valor: '' }); alTerminar(); }
  }

  const selectorCuenta = (valor: string, cambiar: (v: string) => void) => (
    <select value={valor || origenPorDefecto} onChange={(e) => cambiar(e.target.value)}>
      {cuentas.map((c) => <option key={c.id_cuenta} value={c.id_cuenta}>{c.numero} · {pesos(c.saldo)}</option>)}
    </select>
  );

  return (
    <div className="rejilla">
      <Tarjeta titulo="Transferir a otra cuenta" detalle="El tope depende del canal de acceso elegido arriba">
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); transferir(); }}>
          <Campo etiqueta="Desde">{selectorCuenta(tr.origen, (v) => setTr({ ...tr, origen: v }))}</Campo>
          <Campo etiqueta="Número de la cuenta destino" ayuda="Prueba con 4000000048 (Valentina Gómez)">
            <input value={tr.numero} onChange={(e) => setTr({ ...tr, numero: e.target.value })} required inputMode="numeric" />
          </Campo>
          <Campo etiqueta="Valor"><input type="number" min="1" value={tr.valor} onChange={(e) => setTr({ ...tr, valor: e.target.value })} required /></Campo>
          <Aviso mensaje={t.mensaje} />
          <button className="primario" disabled={t.ocupado}>Transferir</button>
        </form>
      </Tarjeta>
      <Tarjeta titulo="Pagar servicios e impuestos" detalle="Recaudo por convenio">
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); pagar(); }}>
          <Campo etiqueta="Desde">{selectorCuenta(pg.origen, (v) => setPg({ ...pg, origen: v }))}</Campo>
          <Campo etiqueta="Convenio">
            <select value={pg.convenio} onChange={(e) => setPg({ ...pg, convenio: e.target.value })}>
              {(convenios.datos ?? []).map((c) => <option key={c.id_convenio} value={c.id_convenio}>{c.empresa}</option>)}
            </select>
          </Campo>
          <div className="fila-campos">
            <Campo etiqueta="Referencia de pago"><input value={pg.referencia} onChange={(e) => setPg({ ...pg, referencia: e.target.value })} required /></Campo>
            <Campo etiqueta="Valor"><input type="number" min="1" value={pg.valor} onChange={(e) => setPg({ ...pg, valor: e.target.value })} required /></Campo>
          </div>
          <Aviso mensaje={p.mensaje} />
          <button className="primario" disabled={p.ocupado}>Pagar</button>
        </form>
      </Tarjeta>
    </div>
  );
}

function Cdts({ cuentas, cdts, alTerminar }: { cuentas: Cuenta[]; cdts: any[] | null; alTerminar: () => void }) {
  const a = useAccion();
  const [f, setF] = useState({ origen: '', monto: '', plazo: '180' });
  async function constituir() {
    const r = await a.ejecutar(() => api('/captacion/cdts', 'POST', {
      id_cuenta_origen: Number(f.origen || cuentas[0]?.id_cuenta), monto: Number(f.monto), plazo_dias: Number(f.plazo),
    }), (c: any) => `CDT constituido a ${c.tasa_ea} % E.A. Interés estimado: ${pesos(c.interes_estimado)}`);
    if (r) { setF({ ...f, monto: '' }); alTerminar(); }
  }
  return (
    <div className="rejilla">
      <Tarjeta titulo="Constituir un CDT" detalle="Monto mínimo $1.000.000. Tasas: 90 d 9,5 % · 180 d 10,2 % · 360 d 11 % · 540 d 11,4 % E.A.">
        <form className="formulario" onSubmit={(e) => { e.preventDefault(); constituir(); }}>
          <Campo etiqueta="Debitar de">
            <select value={f.origen} onChange={(e) => setF({ ...f, origen: e.target.value })}>
              {cuentas.map((c) => <option key={c.id_cuenta} value={c.id_cuenta}>{c.numero} · {pesos(c.saldo)}</option>)}
            </select>
          </Campo>
          <div className="fila-campos">
            <Campo etiqueta="Monto"><input type="number" min="1000000" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} required /></Campo>
            <Campo etiqueta="Plazo">
              <select value={f.plazo} onChange={(e) => setF({ ...f, plazo: e.target.value })}>
                {[90, 180, 360, 540].map((d) => <option key={d} value={d}>{d} días</option>)}
              </select>
            </Campo>
          </div>
          <Aviso mensaje={a.mensaje} />
          <button className="primario" disabled={a.ocupado}>Constituir CDT</button>
        </form>
      </Tarjeta>
      <Tarjeta titulo="Mis CDT">
        <Tabla filas={cdts} vacio="No tiene CDT" columnas={[
          { titulo: 'Monto', num: true, valor: (c: any) => pesos(c.monto) },
          { titulo: 'Plazo', valor: (c: any) => `${c.plazo_dias} días` },
          { titulo: 'Tasa', num: true, valor: (c: any) => `${c.tasa_ea} %` },
          { titulo: 'Vence', valor: (c: any) => fecha(c.fecha_vencimiento) },
          { titulo: 'Estado', valor: (c: any) => <EstadoDe valor={c.estado} /> },
        ]} />
      </Tarjeta>
    </div>
  );
}

function Creditos({ cuentas, creditos, alTerminar }: { cuentas: Cuenta[]; creditos: any[] | null; alTerminar: () => void }) {
  const solicitudes = useCarga<any[]>(() => api('/colocacion/solicitudes'));
  const [elegido, setElegido] = useState<number | null>(null);
  const detalle = useCarga<any>(() => (elegido ? api(`/colocacion/creditos/${elegido}`) : Promise.resolve(null)), [elegido]);
  const pago = useAccion();
  const sol = useAccion();
  const [cuentaPago, setCuentaPago] = useState('');
  const [f, setF] = useState({ linea: 'libre_inversion', monto: '', plazo: '36', ingresos: '' });
  const [simulacion, setSimulacion] = useState<any>(null);

  async function simular() {
    setSimulacion(await sol.ejecutar(() => api('/colocacion/simulaciones', 'POST',
      { linea: f.linea, monto: Number(f.monto), plazo_meses: Number(f.plazo), ingresos_mensuales: Number(f.ingresos) })));
  }
  async function solicitar() {
    const r = await sol.ejecutar(() => api('/colocacion/solicitudes', 'POST',
      { linea: f.linea, monto: Number(f.monto), plazo_meses: Number(f.plazo), ingresos_mensuales: Number(f.ingresos) }),
    (s: any) => `Solicitud #${s.id_solicitud} radicada: un analista la evaluará`);
    if (r) { setSimulacion(null); solicitudes.recargar(); }
  }
  async function pagar() {
    const r = await pago.ejecutar(() => api(`/colocacion/creditos/${elegido}/pagos`, 'POST', { id_cuenta_origen: Number(cuentaPago || cuentas[0]?.id_cuenta) }),
      () => 'Cuota pagada');
    if (r) { detalle.recargar(); alTerminar(); }
  }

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
            {detalle.datos.estado === 'vigente' && (
              <div className="acciones">
                <select value={cuentaPago} onChange={(e) => setCuentaPago(e.target.value)} style={{ width: 'auto' }}>
                  {cuentas.map((c) => <option key={c.id_cuenta} value={c.id_cuenta}>{c.numero} · {pesos(c.saldo)}</option>)}
                </select>
                <button className="primario" disabled={pago.ocupado} onClick={pagar}>Pagar la próxima cuota</button>
              </div>
            )}
            <Aviso mensaje={pago.mensaje} />
            <Tabla filas={detalle.datos.cuotas} columnas={[
              { titulo: 'N.º', valor: (q: any) => q.numero },
              { titulo: 'Vence', valor: (q: any) => fecha(q.fecha_vencimiento) },
              { titulo: 'Capital', num: true, valor: (q: any) => pesos(q.capital) },
              { titulo: 'Interés', num: true, valor: (q: any) => pesos(q.interes) },
              { titulo: 'Estado', valor: (q: any) => <EstadoDe valor={q.estado} /> },
            ]} />
          </Tarjeta>
        )}
      </div>
      <div className="columna">
        <Tarjeta titulo="Solicitar un crédito" detalle="La cuota no puede superar el 40 % de sus ingresos">
          <form className="formulario" onSubmit={(e) => { e.preventDefault(); solicitar(); }}>
            <Campo etiqueta="Línea">
              <select value={f.linea} onChange={(e) => setF({ ...f, linea: e.target.value })}>
                <option value="libre_inversion">Libre inversión · 21,5 % E.A.</option>
                <option value="vehicular">Vehicular · 15,8 % E.A.</option>
                <option value="educativo">Educativo · 11,2 % E.A.</option>
                <option value="hipotecario">Hipotecario · 12,5 % E.A.</option>
              </select>
            </Campo>
            <div className="fila-campos">
              <Campo etiqueta="Monto"><input type="number" value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} required /></Campo>
              <Campo etiqueta="Plazo (meses)"><input type="number" value={f.plazo} onChange={(e) => setF({ ...f, plazo: e.target.value })} required /></Campo>
            </div>
            <Campo etiqueta="Ingresos mensuales"><input type="number" value={f.ingresos} onChange={(e) => setF({ ...f, ingresos: e.target.value })} required /></Campo>
            {simulacion && (
              <dl className="lista-datos">
                <dt>Cuota mensual</dt><dd>{pesos(simulacion.cuota)}</dd>
                <dt>Total a pagar</dt><dd>{pesos(simulacion.total_a_pagar)}</dd>
                <dt>Cuota / ingresos</dt><dd>{Math.round(simulacion.relacion_cuota_ingreso * 100)} %</dd>
              </dl>
            )}
            <Aviso mensaje={sol.mensaje} />
            <div className="acciones">
              <button type="button" disabled={sol.ocupado} onClick={simular}>Simular</button>
              <button className="primario" disabled={sol.ocupado}>Radicar solicitud</button>
            </div>
          </form>
        </Tarjeta>
        <Tarjeta titulo="Mis solicitudes">
          <Tabla filas={solicitudes.datos} vacio="Sin solicitudes" columnas={[
            { titulo: '#', valor: (s: any) => s.id_solicitud },
            { titulo: 'Línea', valor: (s: any) => etiqueta(s.linea) },
            { titulo: 'Monto', num: true, valor: (s: any) => pesos(s.monto) },
            { titulo: 'Estado', valor: (s: any) => <EstadoDe valor={s.estado} /> },
          ]} />
        </Tarjeta>
      </div>
    </div>
  );
}

/** Notificaciones por SMS y correo (simuladas: en producción salen por Amazon SNS y SES). */
function Avisos({ avisos, alLeer }: { avisos: any[] | null; alLeer: () => void }) {
  return (
    <Tarjeta titulo="Notificaciones" detalle="Mensajes enviados por SMS y correo electrónico (simulados en el prototipo)">
      <Tabla filas={avisos} vacio="No tiene notificaciones" columnas={[
        { titulo: 'Fecha', valor: (n: any) => fechaHora(n.fecha) },
        { titulo: 'Medio', valor: (n: any) => (n.canal === 'sms' ? 'SMS' : 'Correo') },
        { titulo: 'Asunto', valor: (n: any) => (n.leida ? n.asunto : <strong>{n.asunto}</strong>) },
        { titulo: 'Mensaje', valor: (n: any) => n.mensaje },
        { titulo: '', valor: (n: any) => !n.leida && (
          <button className="enlace" onClick={async () => { await api(`/clientes/notificaciones/${n.id_notificacion}`, 'PATCH'); alLeer(); }}>Marcar leída</button>) },
      ]} />
    </Tarjeta>
  );
}
