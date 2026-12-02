// Director financiero: contabilidad (libro diario, balance de prueba), tesorería, presupuesto,
// conciliación e intereses. El gerente la consulta.
import { useState } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Campo, Cifra, Cifras, Estado, EstadoDe, Pestanas, Tabla, Tarjeta, fecha, fechaHora, pesos, useConfirmar } from '../ui.tsx';

type P = 'tesoreria' | 'balance' | 'diario' | 'presupuesto' | 'conciliacion' | 'intereses' | 'regulatorios';

export default function Finanzas({ usuario }: { usuario: Usuario }) {
  const [p, setP] = useState<P>('tesoreria');
  const director = usuario.rol === 'director_fin';
  return (
    <>
      <Pestanas activa={p} cambiar={setP} opciones={[
        ['tesoreria', 'Tesorería'], ['balance', 'Balance de prueba'], ['diario', 'Libro diario'], ['presupuesto', 'Presupuesto'],
        ['conciliacion', 'Conciliación'], ['intereses', 'Liquidación de intereses'], ['regulatorios', 'Informes regulatorios'],
      ]} />
      {p === 'tesoreria' && <Tesoreria director={director} />}
      {p === 'balance' && <Balance />}
      {p === 'diario' && <Diario />}
      {p === 'presupuesto' && <Presupuesto director={director} />}
      {p === 'conciliacion' && <Conciliacion />}
      {p === 'intereses' && <Intereses director={director} />}
      {p === 'regulatorios' && <Regulatorios />}
    </>
  );
}

function Tesoreria({ director }: { director: boolean }) {
  const t = useCarga<any>(() => api('/gestion-financiera/tesoreria'));
  const a = useAccion();
  const x = t.datos?.actual;
  return (
    <>
      <Aviso mensaje={t.error} />
      {x && (
        <Cifras>
          <Cifra titulo="Liquidez (caja)" valor={pesos(x.liquidez)} />
          <Cifra titulo="Encaje requerido" valor={pesos(x.encaje_requerido)} detalle="8 % depósitos a la vista + 3,5 % CDT" />
          <Cifra titulo="Posición" valor={x.cumple_encaje ? <Estado tipo="ok">Cumple</Estado> : <Estado tipo="error">Déficit</Estado>} detalle={`Excedente ${pesos(x.excedente)}`} />
          <Cifra titulo="Cartera de créditos" valor={pesos(x.cartera)} />
        </Cifras>
      )}
      <Tarjeta titulo="Cierres de tesorería" accion={director && (
        <button className="primario" disabled={a.ocupado} onClick={async () => { if (await a.ejecutar(() => api('/gestion-financiera/tesoreria/cierres', 'POST'), () => 'Posición registrada')) t.recargar(); }}>
          Registrar cierre del día</button>)}>
        <Aviso mensaje={a.mensaje} />
        <Tabla porPagina={8} filas={t.datos?.cierres} vacio="Sin cierres registrados" columnas={[
          { titulo: 'Fecha', nowrap: true, valor: (c: any) => fechaHora(c.fecha) },
          { titulo: 'Liquidez', num: true, valor: (c: any) => pesos(c.liquidez) },
          { titulo: 'Encaje', num: true, valor: (c: any) => pesos(c.encaje) },
        ]} />
      </Tarjeta>
    </>
  );
}

function Balance() {
  const b = useCarga<any>(() => api('/gestion-financiera/balance-prueba'));
  return (
    <Tarjeta titulo="Balance de prueba" detalle="Cada transacción del Core Banking genera su asiento por partida doble"
      accion={b.datos && (b.datos.cuadra ? <Estado tipo="ok">Cuadra</Estado> : <Estado tipo="error">Descuadrado</Estado>)}>
      <Aviso mensaje={b.error} />
      <Tabla filas={b.datos?.cuentas} columnas={[
        { titulo: 'PUC', valor: (c: any) => c.codigo_puc },
        { titulo: 'Cuenta', valor: (c: any) => c.nombre },
        { titulo: 'Débitos', num: true, valor: (c: any) => pesos(c.debitos) },
        { titulo: 'Créditos', num: true, valor: (c: any) => pesos(c.creditos) },
        { titulo: 'Saldo', num: true, valor: (c: any) => pesos(c.saldo) },
      ]} />
      {b.datos && <p className="num"><strong>Totales: {pesos(b.datos.total_debitos)} = {pesos(b.datos.total_creditos)}</strong></p>}
    </Tarjeta>
  );
}

function Diario() {
  const d = useCarga<any[]>(() => api('/gestion-financiera/asientos?limite=60'));
  return (
    <Tarjeta titulo="Libro diario" detalle="Últimos 60 asientos" accion={<button onClick={d.recargar}>Actualizar</button>}>
      <Aviso mensaje={d.error} />
      <Tabla lista porPagina={10} filas={d.datos} columnas={[
        { titulo: '#', valor: (a: any) => a.id_asiento },
        { titulo: 'Fecha', nowrap: true, valor: (a: any) => fecha(a.fecha) },
        { titulo: 'Descripción', valor: (a: any) => a.descripcion },
        { titulo: 'Cuenta', valor: (a: any) => a.lineas.map((l: any) => <div key={l.codigo_puc + l.debito}>{l.codigo_puc} {l.cuenta}</div>) },
        { titulo: 'Débito', num: true, valor: (a: any) => a.lineas.map((l: any, i: number) => <div key={i}>{l.debito ? pesos(l.debito) : ''}&nbsp;</div>) },
        { titulo: 'Crédito', num: true, valor: (a: any) => a.lineas.map((l: any, i: number) => <div key={i}>{l.credito ? pesos(l.credito) : ''}&nbsp;</div>) },
      ]} />
    </Tarjeta>
  );
}

function Presupuesto({ director }: { director: boolean }) {
  const anio = new Date().getFullYear();
  const p = useCarga<any[]>(() => api(`/gestion-financiera/presupuesto?anio=${anio}`));
  const a = useAccion();
  const [f, setF] = useState({ codigo_puc: '4102', valor: '' });
  return (
    <div className="rejilla">
      <Tarjeta titulo={`Presupuesto ${anio}`} detalle="Ejecución calculada desde la contabilidad del año">
        <Aviso mensaje={p.error} />
        <Tabla filas={p.datos} columnas={[
          { titulo: 'PUC', valor: (x: any) => `${x.codigo_puc} ${x.nombre}` },
          { titulo: 'Presupuestado', num: true, valor: (x: any) => pesos(x.valor) },
          { titulo: 'Ejecutado', num: true, valor: (x: any) => pesos(x.ejecutado) },
          { titulo: '%', num: true, valor: (x: any) => `${x.porcentaje} %` },
          { titulo: 'Aprobó', valor: (x: any) => x.aprobado_por },
        ]} />
      </Tarjeta>
      {director && (
        <Tarjeta titulo="Ajustar presupuesto">
          <form className="formulario" onSubmit={async (e) => {
            e.preventDefault();
            if (await a.ejecutar(() => api('/gestion-financiera/presupuesto', 'PUT', { anio, codigo_puc: f.codigo_puc, valor: Number(f.valor) }), () => 'Presupuesto actualizado')) p.recargar();
          }}>
            <div className="fila-campos">
              <Campo etiqueta="Cuenta">
                <select value={f.codigo_puc} onChange={(e) => setF({ ...f, codigo_puc: e.target.value })}>
                  <option value="4102">4102 Ingresos por intereses de cartera</option>
                  <option value="5102">5102 Gasto por intereses de depósitos</option>
                </select>
              </Campo>
              <Campo etiqueta="Valor"><input type="number" min="0" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} required /></Campo>
            </div>
            <Aviso mensaje={a.mensaje} />
            <button className="primario" disabled={a.ocupado}>Aprobar valor</button>
          </form>
        </Tarjeta>
      )}
    </div>
  );
}

function Conciliacion() {
  const hoy = new Date().toLocaleDateString('en-CA');
  const [dia, setDia] = useState(hoy);
  const lista = useCarga<any[]>(() => api('/operaciones/conciliaciones'));
  const a = useAccion();
  const [resultado, setResultado] = useState<any>(null);
  return (
    <div className="rejilla">
      <Tarjeta titulo="Conciliar transacciones contra contabilidad" detalle="Cada transacción aplicada debe tener su asiento contable">
        <form className="acciones" onSubmit={async (e) => {
          e.preventDefault();
          const r = await a.ejecutar(() => api('/operaciones/conciliaciones', 'POST', { fecha: dia }));
          if (r) { setResultado(r); lista.recargar(); }
        }}>
          <input type="date" value={dia} onChange={(e) => setDia(e.target.value)} style={{ width: 'auto' }} />
          <button className="primario" disabled={a.ocupado}>Conciliar</button>
        </form>
        <Aviso mensaje={a.mensaje} />
        {resultado && (
          <>
            <p>{resultado.revisadas} transacciones revisadas · {resultado.diferencias === 0
              ? <Estado tipo="ok">Sin diferencias</Estado> : <Estado tipo="alerta">{resultado.diferencias} sin asiento</Estado>}</p>
            <Tabla porPagina={6} filas={resultado.detalles} columnas={[
              { titulo: 'Transacción', valor: (d: any) => `#${d.id_transaccion}` },
              { titulo: 'Resultado', valor: (d: any) => <EstadoDe valor={d.resultado} /> },
            ]} />
          </>
        )}
      </Tarjeta>
      <Tarjeta titulo="Conciliaciones anteriores">
        <Tabla porPagina={6} filas={lista.datos} vacio="Sin conciliaciones" columnas={[
          { titulo: '#', valor: (c: any) => c.id_conciliacion },
          { titulo: 'Corte', valor: (c: any) => fecha(c.fecha_corte) },
          { titulo: 'Diferencias', num: true, valor: (c: any) => c.diferencias },
          { titulo: 'Ejecutada', nowrap: true, valor: (c: any) => fechaHora(c.fecha_ejecucion) },
        ]} />
      </Tarjeta>
    </div>
  );
}

function Intereses({ director }: { director: boolean }) {
  const periodo = new Date().toISOString().slice(0, 7);
  const [p, setP] = useState(periodo);
  const a = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  return (
    <Tarjeta titulo="Liquidar intereses de cuentas de ahorro" detalle="Tasa de la cuenta de ahorros: 1,5 % E.A. Una sola liquidación por cuenta y periodo.">
      {director ? (
        <form className="acciones" onSubmit={async (e) => {
          e.preventDefault();
          if (!(await confirmar({
            titulo: `¿Liquidar los intereses de ${p}?`,
            nota: 'Se abonan los intereses a todas las cuentas de ahorro con saldo. Cada cuenta se liquida una sola vez por periodo.',
            boton: 'Liquidar',
          }))) return;
          await a.ejecutar(() => api('/captacion/liquidaciones', 'POST', { periodo: p }),
            (r: any) => `${r.cuentas_liquidadas} cuentas liquidadas por ${pesos(r.total_intereses)}${r.fallos.length ? `; fallos: ${r.fallos.join(', ')}` : ''}`);
        }}>
          <input type="month" value={p} onChange={(e) => setP(e.target.value)} style={{ width: 'auto' }} />
          <button className="primario" disabled={a.ocupado}>Liquidar</button>
        </form>
      ) : <p className="tenue">Solo el director financiero liquida intereses.</p>}
      <Aviso mensaje={a.mensaje} />
      {dialogo}
    </Tarjeta>
  );
}

/** UC-014: informes para la Superintendencia Financiera, armados con los datos de cada microservicio. */
function Regulatorios() {
  const tes = useCarga<any>(() => api('/gestion-financiera/tesoreria'));
  const cartera = useCarga<any>(() => api('/colocacion/cartera'));
  const alertas = useCarga<any[]>(() => api('/riesgos/alertas'));
  const corte = new Date().toLocaleDateString('en-CA');

  const descargar = (nombre: string, filas: (string | number)[][]) => {
    const csv = filas.map((f) => f.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `${nombre}-${corte}.csv`;
    a.click();
  };
  const x = tes.datos?.actual;
  const resumen = cartera.datos?.resumen ?? {};
  const calificaciones = ['A', 'B', 'C', 'D', 'E'].map((c) => ({ c, creditos: resumen[c]?.creditos ?? 0, saldo: resumen[c]?.saldo ?? 0 }));
  const sospechosas = alertas.datos ?? [];

  return (
    <div className="rejilla">
      <Tarjeta titulo="Posición de encaje" detalle={`Corte ${corte}`} accion={x && (
        <button onClick={() => descargar('encaje', [['concepto', 'valor'], ['depositos_vista', x.depositos_vista], ['cdt', x.cdt],
          ['encaje_requerido', x.encaje_requerido], ['disponible_caja', x.liquidez], ['excedente_o_deficit', x.excedente]])}>Descargar CSV</button>)}>
        <Aviso mensaje={tes.error} />
        {x && (
          <dl className="lista-datos">
            <dt>Depósitos a la vista</dt><dd>{pesos(x.depositos_vista)}</dd>
            <dt>CDT</dt><dd>{pesos(x.cdt)}</dd>
            <dt>Encaje requerido</dt><dd>{pesos(x.encaje_requerido)}</dd>
            <dt>Disponible en caja</dt><dd>{pesos(x.liquidez)}</dd>
            <dt>Resultado</dt><dd>{x.cumple_encaje ? <Estado tipo="ok">Cumple</Estado> : <Estado tipo="error">Déficit</Estado>}</dd>
          </dl>
        )}
      </Tarjeta>
      <Tarjeta titulo="Cartera por calificación de riesgo" detalle="Clasificación por altura de mora"
        accion={<button onClick={() => descargar('cartera-calificacion', [['calificacion', 'creditos', 'saldo'], ...calificaciones.map((f) => [f.c, f.creditos, f.saldo])])}>Descargar CSV</button>}>
        <Aviso mensaje={cartera.error} />
        <Tabla filas={calificaciones} columnas={[
          { titulo: 'Calificación', valor: (f) => f.c },
          { titulo: 'Créditos', num: true, valor: (f) => f.creditos },
          { titulo: 'Saldo de capital', num: true, valor: (f) => pesos(f.saldo) },
        ]} />
      </Tarjeta>
      <Tarjeta titulo="Operaciones sospechosas (insumo ROS a la UIAF)" ancho detalle="Alertas de fraude y AML generadas por Riesgos"
        accion={<button onClick={() => descargar('operaciones-sospechosas', [['fecha', 'id_cliente', 'id_transaccion', 'regla', 'canal', 'valor', 'estado'],
          ...sospechosas.map((a) => [a.fecha, a.id_cliente, a.id_transaccion, a.regla, a.canal, a.valor, a.estado])])}>Descargar CSV</button>}>
        <Aviso mensaje={alertas.error} />
        <Tabla porPagina={8} filas={alertas.datos} vacio="Sin operaciones sospechosas" columnas={[
          { titulo: 'Fecha', nowrap: true, valor: (a: any) => fechaHora(a.fecha) },
          { titulo: 'Cliente', valor: (a: any) => `#${a.id_cliente}` },
          { titulo: 'Transacción', valor: (a: any) => `#${a.id_transaccion}` },
          { titulo: 'Regla', valor: (a: any) => a.descripcion },
          { titulo: 'Valor', num: true, valor: (a: any) => pesos(a.valor) },
          { titulo: 'Estado', valor: (a: any) => <EstadoDe valor={a.estado} /> },
        ]} />
      </Tarjeta>
    </div>
  );
}
