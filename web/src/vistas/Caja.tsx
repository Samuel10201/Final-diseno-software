// Cajero en oficina: consulta de cuenta, depósitos, retiros y recaudos.
import { useState } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import { Aviso, Campo, EstadoDe, Tabla, Tarjeta, etiqueta, fechaHora, pesos } from '../ui.tsx';

export default function Caja() {
  const [numero, setNumero] = useState('');
  const [cuenta, setCuenta] = useState<any>(null);
  const busqueda = useAccion();
  const op = useAccion();
  const [tipo, setTipo] = useState<'deposito' | 'retiro' | 'pago_recaudo'>('deposito');
  const [valor, setValor] = useState('');
  const [convenio, setConvenio] = useState('1');
  const [referencia, setReferencia] = useState('');
  const convenios = useCarga<any[]>(() => api('/operaciones/convenios'));
  const historial = useCarga<any[]>(() => (cuenta ? api(`/operaciones/transacciones?id_cuenta=${cuenta.id_cuenta}&limite=15`) : Promise.resolve([])), [cuenta]);

  async function consultar(n = numero) {
    const c = await busqueda.ejecutar(() => api(`/captacion/cuentas/numero/${n.trim()}`));
    setCuenta(c);
  }

  async function operar() {
    const cuerpo: any = { tipo, valor: Number(valor) };
    if (tipo === 'deposito') cuerpo.id_cuenta_destino = cuenta.id_cuenta;
    else cuerpo.id_cuenta_origen = cuenta.id_cuenta;
    if (tipo === 'pago_recaudo') { cuerpo.id_convenio = Number(convenio); cuerpo.referencia = referencia; }
    const r = await op.ejecutar(() => api('/operaciones/transacciones', 'POST', cuerpo),
      (r: any) => `${etiqueta(tipo)} #${r.transaccion.id_transaccion} aplicado. Saldo: ${pesos(r.saldo_origen ?? r.saldo_destino)}`);
    if (r) { setValor(''); setReferencia(''); consultar(cuenta.numero); }
  }

  return (
    <div className="rejilla">
      <div className="columna">
        <Tarjeta titulo="Consultar cuenta" detalle="Cuentas de prueba: 4000000015 (Ana) · 4000000037 (Carlos) · 3000000058 (Logística del Caribe)">
          <form className="acciones" onSubmit={(e) => { e.preventDefault(); consultar(); }}>
            <input placeholder="Número de cuenta" value={numero} onChange={(e) => setNumero(e.target.value)} style={{ maxWidth: 220 }} inputMode="numeric" required />
            <button className="primario" disabled={busqueda.ocupado}>Consultar</button>
          </form>
          <Aviso mensaje={busqueda.mensaje} />
          {cuenta && (
            <dl className="lista-datos">
              <dt>Cuenta</dt><dd>{cuenta.numero} · {etiqueta(cuenta.tipo)}</dd>
              <dt>Cliente</dt><dd>#{cuenta.id_cliente} · {cuenta.ciudad}</dd>
              <dt>Saldo</dt><dd><strong>{pesos(cuenta.saldo)}</strong></dd>
              <dt>Estado</dt><dd><EstadoDe valor={cuenta.estado} /></dd>
            </dl>
          )}
        </Tarjeta>
        {cuenta && (
          <Tarjeta titulo="Registrar operación" detalle="Tope en oficina: $50.000.000 por transacción">
            <form className="formulario" onSubmit={(e) => { e.preventDefault(); operar(); }}>
              <div className="fila-campos">
                <Campo etiqueta="Operación">
                  <select value={tipo} onChange={(e) => setTipo(e.target.value as any)}>
                    <option value="deposito">Depósito</option><option value="retiro">Retiro</option><option value="pago_recaudo">Pago de recaudo</option>
                  </select>
                </Campo>
                <Campo etiqueta="Valor"><input type="number" min="1" value={valor} onChange={(e) => setValor(e.target.value)} required /></Campo>
              </div>
              {tipo === 'pago_recaudo' && (
                <div className="fila-campos">
                  <Campo etiqueta="Convenio">
                    <select value={convenio} onChange={(e) => setConvenio(e.target.value)}>
                      {(convenios.datos ?? []).map((c) => <option key={c.id_convenio} value={c.id_convenio}>{c.empresa}</option>)}
                    </select>
                  </Campo>
                  <Campo etiqueta="Referencia"><input value={referencia} onChange={(e) => setReferencia(e.target.value)} required /></Campo>
                </div>
              )}
              <Aviso mensaje={op.mensaje} />
              <button className="primario" disabled={op.ocupado}>Aplicar</button>
            </form>
          </Tarjeta>
        )}
      </div>
      {cuenta && (
        <Tarjeta titulo="Últimas transacciones de la cuenta">
          <Tabla filas={historial.datos} vacio="Sin transacciones" columnas={[
            { titulo: '#', valor: (t: any) => t.id_transaccion },
            { titulo: 'Fecha', valor: (t: any) => fechaHora(t.fecha) },
            { titulo: 'Tipo', valor: (t: any) => etiqueta(t.tipo) },
            { titulo: 'Canal', valor: (t: any) => t.canal },
            { titulo: 'Valor', num: true, valor: (t: any) => pesos(t.valor) },
            { titulo: 'Estado', valor: (t: any) => <EstadoDe valor={t.estado} /> },
          ]} />
        </Tarjeta>
      )}
    </div>
  );
}
