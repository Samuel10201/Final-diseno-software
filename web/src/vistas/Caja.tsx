// Cajero en oficina: consulta de cuenta, depósitos, retiros y recaudos.
import { useState } from 'react';
import { api, useAccion, useCarga, useNombresClientes } from '../api.ts';
import { Aviso, Campo, EstadoDe, Tabla, Tarjeta, enPesos, etiqueta, fechaHora, nombreCuenta, pesos, useConfirmar } from '../ui.tsx';

// Cuentas de los datos de demostración, para no tener que escribirlas.
const PRUEBA: [string, string][] = [['4000000015', 'Ana María'], ['4000000037', 'Carlos'], ['3000000058', 'Logística del Caribe']];

export default function Caja() {
  const [numero, setNumero] = useState('');
  const [cuenta, setCuenta] = useState<any>(null);
  const busqueda = useAccion();
  const op = useAccion();
  const nombre = useNombresClientes();
  const [confirmar, dialogo] = useConfirmar();
  const [tipo, setTipo] = useState<'deposito' | 'retiro' | 'pago_recaudo'>('deposito');
  const [valor, setValor] = useState('');
  const [convenio, setConvenio] = useState('1');
  const [referencia, setReferencia] = useState('');
  const convenios = useCarga<any[]>(() => api('/operaciones/convenios'));
  const historial = useCarga<any[]>(() => (cuenta ? api(`/operaciones/transacciones?id_cuenta=${cuenta.id_cuenta}&limite=15`) : Promise.resolve([])), [cuenta]);

  async function consultar(n = numero) {
    setNumero(n);
    const c = await busqueda.ejecutar(() => api(`/captacion/cuentas/numero/${n.trim()}`));
    setCuenta(c);
  }
  const excede = tipo !== 'deposito' && cuenta && Number(valor) > cuenta.saldo;

  async function operar() {
    const conv = (convenios.datos ?? []).find((c) => String(c.id_convenio) === convenio);
    const ok = await confirmar({
      titulo: `¿Aplicar ${tipo === 'deposito' ? 'el depósito' : tipo === 'retiro' ? 'el retiro' : 'el pago'}?`,
      filas: [['Cliente', nombre(cuenta.id_cliente)], ['Cuenta', nombreCuenta(cuenta)], ['Operación', etiqueta(tipo)],
        ...(tipo === 'pago_recaudo' ? [['Convenio', conv?.empresa ?? '—'], ['Referencia', referencia]] as [string, string][] : []),
        ['Valor', pesos(Number(valor))],
        ['Saldo después', pesos(cuenta.saldo + (tipo === 'deposito' ? 1 : -1) * Number(valor))]],
      nota: tipo === 'retiro' ? 'Entregue el efectivo solo después de ver la operación aplicada.' : 'Verifique el efectivo recibido antes de confirmar.',
      boton: `Aplicar ${pesos(Number(valor))}`,
    });
    if (!ok) return;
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
        <Tarjeta titulo="Consultar cuenta">
          <form className="acciones" onSubmit={(e) => { e.preventDefault(); consultar(); }}>
            <input placeholder="Número de cuenta" value={numero} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))} style={{ maxWidth: 220 }} inputMode="numeric" required aria-label="Número de cuenta" />
            <button className="primario" disabled={busqueda.ocupado}>Consultar</button>
          </form>
          <div className="chips">
            <span className="tenue">Cuentas de prueba:</span>
            {PRUEBA.map(([n, quien]) => (
              <button key={n} type="button" className={cuenta?.numero === n ? 'activa' : ''} onClick={() => consultar(n)}>{quien} · {n}</button>
            ))}
          </div>
          <Aviso mensaje={busqueda.mensaje} />
          {cuenta && (
            <dl className="lista-datos">
              <dt>Cuenta</dt><dd>{cuenta.numero} · {etiqueta(cuenta.tipo)}</dd>
              <dt>Cliente</dt><dd>{nombre(cuenta.id_cliente)} · {cuenta.ciudad}</dd>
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
                <Campo etiqueta="Valor" ayuda={excede ? 'Supera el saldo de la cuenta' : enPesos(valor)}>
                  <input type="number" min="1" value={valor} onChange={(e) => setValor(e.target.value)} required />
                </Campo>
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
              <button className="primario" disabled={op.ocupado || !!excede}>Revisar y aplicar</button>
            </form>
          </Tarjeta>
        )}
      </div>
      {cuenta && (
        <Tarjeta titulo="Últimas transacciones de la cuenta">
          <Tabla filas={historial.datos} vacio="Sin transacciones" columnas={[
            { titulo: '#', valor: (t: any) => t.id_transaccion },
            { titulo: 'Fecha', nowrap: true, valor: (t: any) => fechaHora(t.fecha) },
            { titulo: 'Tipo', valor: (t: any) => etiqueta(t.tipo) },
            { titulo: 'Canal', valor: (t: any) => t.canal },
            { titulo: 'Valor', num: true, valor: (t: any) => pesos(t.valor) },
            { titulo: 'Estado', valor: (t: any) => <EstadoDe valor={t.estado} /> },
          ]} />
        </Tarjeta>
      )}
      {dialogo}
    </div>
  );
}
