// Analista de crédito / gerente: evaluación con la central de riesgo, aprobación por atribución,
// desembolso y cartera con su cobranza.
import { useState } from 'react';
import { api, useAccion, useCarga, useNombresClientes } from '../api.ts';
import type { Usuario } from '../api.ts';
import {
  Aviso, Campo, Cifra, Cifras, Estado, EstadoDe, Pestanas, ProgresoSolicitud, Tabla, Tarjeta, cuantos, etiqueta, fecha, nombreCuenta, pesos, useConfirmar,
} from '../ui.tsx';

const POR_ATENDER = ['radicada', 'analizada', 'escalada'];
const FILTROS: [string, string][] = [['atender', 'Por atender'], ['', 'Todas'], ['aprobada', 'Aprobadas'], ['desembolsada', 'Desembolsadas'], ['rechazada', 'Rechazadas']];

export default function Creditos({ usuario }: { usuario: Usuario }) {
  const [pestana, setPestana] = useState<'bandeja' | 'cartera'>('bandeja');
  return (
    <>
      <p className="tenue" style={{ marginBottom: 12 }}>Su nivel de atribución: <strong>{pesos(usuario.monto_atribucion)}</strong>. Por encima, la solicitud se escala.</p>
      <Pestanas activa={pestana} cambiar={setPestana} opciones={[['bandeja', 'Bandeja de solicitudes'], ['cartera', 'Cartera y cobranza']]} />
      {pestana === 'bandeja' ? <Bandeja usuario={usuario} /> : <Cartera />}
    </>
  );
}

/** Bandeja de trabajo: abre en lo pendiente, con el nombre del cliente y la señal de lo que supera la atribución. */
function Bandeja({ usuario }: { usuario: Usuario }) {
  const [filtro, setFiltro] = useState('atender');
  const solicitudes = useCarga<any[]>(() => api('/colocacion/solicitudes'));
  const nombre = useNombresClientes();
  const [elegida, setElegida] = useState<any>(null);
  const todas = solicitudes.datos ?? [];
  const pendientes = todas.filter((s) => POR_ATENDER.includes(s.estado));
  const filas = filtro === 'atender' ? pendientes : filtro ? todas.filter((s) => s.estado === filtro) : todas;

  return (
    <div className="rejilla">
      <Tarjeta titulo="Solicitudes">
        <div className="chips" role="group" aria-label="Filtrar solicitudes">
          {FILTROS.map(([id, texto]) => (
            <button key={id} className={filtro === id ? 'activa' : ''} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>
              {texto}{id === 'atender' && pendientes.length > 0 && <span className="contador">{pendientes.length}</span>}
            </button>
          ))}
        </div>
        <Aviso mensaje={solicitudes.error} />
        {solicitudes.datos && filas.length === 0 ? (
          <p className="vacio">{filtro === 'atender' ? 'No hay solicitudes pendientes. Bandeja al día.' : 'Sin solicitudes en este estado'}</p>
        ) : (
          <Tabla key={filtro} porPagina={6} filas={solicitudes.datos ? filas : null} seleccion={setElegida} activa={(s: any) => s.id_solicitud === elegida?.id_solicitud} columnas={[
            { titulo: 'Cliente', valor: (s: any) => <>{nombre(s.id_cliente)}<span className="secundario">Solicitud #{s.id_solicitud} · {fecha(s.fecha)}</span></> },
            { titulo: 'Línea', valor: (s: any) => etiqueta(s.linea) },
            { titulo: 'Monto', num: true, valor: (s: any) => <>{pesos(s.monto)}<span className="secundario">{s.plazo_meses} meses</span></> },
            { titulo: 'Estado', valor: (s: any) => (
              <>
                <EstadoDe valor={s.estado} />
                {POR_ATENDER.includes(s.estado) && s.monto > usuario.monto_atribucion && <span className="secundario">Supera su atribución</span>}
              </>) },
          ]} />
        )}
      </Tarjeta>
      {elegida ? <Evaluacion key={elegida.id_solicitud} solicitud={elegida} cliente={nombre(elegida.id_cliente)} alCambiar={solicitudes.recargar} /> : (
        <Tarjeta titulo="Evaluación"><p className="vacio">Seleccione una solicitud de la bandeja para evaluarla.</p></Tarjeta>
      )}
    </div>
  );
}

function Evaluacion({ solicitud, cliente, alCambiar }: { solicitud: any; cliente: string; alCambiar: () => void }) {
  const detalle = useCarga<any>(() => api(`/colocacion/solicitudes/${solicitud.id_solicitud}`));
  const creditos = useCarga<any[]>(() => api(`/colocacion/creditos?id_cliente=${solicitud.id_cliente}`));
  const cuentas = useCarga<any[]>(() => api(`/captacion/cuentas?id_cliente=${solicitud.id_cliente}`));
  const accion = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  const [analisis, setAnalisis] = useState<any>(null);
  const [observacion, setObservacion] = useState('');
  const [cuentaDestino, setCuentaDestino] = useState('');
  const s = detalle.datos ?? solicitud;
  const credito = (creditos.datos ?? []).find((c) => c.id_solicitud === s.id_solicitud);

  const recargar = () => { detalle.recargar(); creditos.recargar(); alCambiar(); };

  async function analizar() {
    const r = await accion.ejecutar(() => api(`/colocacion/solicitudes/${s.id_solicitud}/analisis`, 'POST'));
    if (r) { setAnalisis(r); recargar(); }
  }
  async function decidir(decision: 'aprobar' | 'rechazar') {
    const ok = await confirmar({
      titulo: decision === 'aprobar' ? '¿Aprobar el crédito?' : '¿Rechazar la solicitud?',
      filas: [['Cliente', cliente], ['Línea', etiqueta(s.linea)], ['Monto', pesos(s.monto)], ['Plazo', `${s.plazo_meses} meses`],
        ['Observación', observacion || '—']],
      nota: decision === 'aprobar'
        ? 'Si el monto supera su atribución, la solicitud se escala al siguiente nivel en lugar de aprobarse.'
        : 'El cliente verá la solicitud como rechazada. La decisión queda en el historial y en la auditoría.',
      boton: decision === 'aprobar' ? 'Aprobar' : 'Rechazar',
      peligro: decision === 'rechazar',
    });
    if (!ok) return;
    // Colocación responde con error de atribución al escalar, pero la solicitud ya pasó al gerente: es un resultado válido.
    const escalada = (e: Error) => { if (e.message.includes('se escaló')) return { estado: 'escalada' }; throw e; };
    await accion.ejecutar(() => api(`/colocacion/solicitudes/${s.id_solicitud}/decision`, 'POST', { decision, observacion }).catch(escalada),
      (r: any) => (r.estado === 'aprobada' ? `Aprobada: crédito ${r.credito.numero} listo para desembolso`
        : r.estado === 'escalada' ? 'Supera su atribución: la solicitud se escaló al gerente' : 'Solicitud rechazada'));
    recargar();
  }
  async function desembolsar() {
    const destino = (cuentas.datos ?? []).find((c) => String(c.id_cuenta) === cuentaDestino) ?? cuentas.datos?.[0];
    if (!destino) return;
    const ok = await confirmar({
      titulo: '¿Desembolsar el crédito?',
      filas: [['Crédito', credito.numero], ['Cliente', cliente], ['Valor', pesos(credito.monto)], ['Cuenta destino', nombreCuenta(destino)]],
      nota: 'El dinero se abona de inmediato y se genera el plan de cuotas.',
      boton: `Desembolsar ${pesos(credito.monto)}`,
    });
    if (!ok) return;
    const r = await accion.ejecutar(() => api(`/colocacion/creditos/${credito.id_credito}/desembolso`, 'POST', { id_cuenta_destino: destino.id_cuenta }),
      (r: any) => `Desembolsado: ${pesos(r.credito.monto)} en la cuenta. Plan de ${r.cuotas.length} cuotas generado.`);
    if (r) recargar();
  }

  return (
    <>
      <Tarjeta titulo={cliente} detalle={`Solicitud #${s.id_solicitud} · ${etiqueta(s.linea)}`} accion={<EstadoDe valor={s.estado} />}>
        <ProgresoSolicitud estado={s.estado} />
        <dl className="lista-datos">
          <dt>Monto</dt><dd>{pesos(s.monto)}</dd>
          <dt>Plazo</dt><dd>{s.plazo_meses} meses</dd>
          <dt>Ingresos mensuales</dt><dd>{pesos(s.ingresos_mensuales)}</dd>
          <dt>Radicada</dt><dd>{fecha(s.fecha)}</dd>
        </dl>
        {POR_ATENDER.includes(s.estado) && (
          <button onClick={analizar} disabled={accion.ocupado}>{analisis ? 'Volver a consultar la central de riesgo' : 'Paso 1 · Analizar con la central de riesgo'}</button>
        )}
        {analisis && (
          <div className="columna" style={{ gap: 8 }}>
            <Cifras>
              <Cifra titulo="Central de riesgo" valor={`${analisis.calificacion.puntaje_central} · ${analisis.calificacion.nivel}`} />
              <Cifra titulo="Cuota" valor={pesos(analisis.cuota)} detalle={`${Math.round(analisis.relacion_cuota_ingreso * 100)} % de los ingresos`} />
            </Cifras>
            <p>Recomendación del motor: {analisis.recomendacion === 'aprobar'
              ? <Estado tipo="ok">Aprobar</Estado> : <Estado tipo="error">Rechazar</Estado>}</p>
            {analisis.motivos.map((m: string) => <p key={m} className="tenue">· {m}</p>)}
          </div>
        )}
        {['analizada', 'escalada'].includes(s.estado) && (
          <>
            <Campo etiqueta="Paso 2 · Observación de la decisión"><input value={observacion} onChange={(e) => setObservacion(e.target.value)} placeholder="Cumple políticas de crédito" /></Campo>
            <div className="acciones">
              <button className="primario" disabled={accion.ocupado} onClick={() => decidir('aprobar')}>Aprobar</button>
              <button className="peligro" disabled={accion.ocupado} onClick={() => decidir('rechazar')}>Rechazar</button>
            </div>
          </>
        )}
        {credito?.estado === 'aprobado' && (
          <div className="acciones">
            <select value={cuentaDestino} onChange={(e) => setCuentaDestino(e.target.value)} style={{ width: 'auto' }} aria-label="Cuenta destino del desembolso">
              {(cuentas.datos ?? []).map((c) => <option key={c.id_cuenta} value={c.id_cuenta}>{nombreCuenta(c)}</option>)}
            </select>
            <button className="primario" disabled={accion.ocupado || !cuentas.datos?.length} onClick={desembolsar}>Desembolsar {credito.numero}</button>
          </div>
        )}
        <Aviso mensaje={accion.mensaje} />
      </Tarjeta>
      <Tarjeta ancho titulo="Historial de evaluación">
        <Tabla porPagina={5} filas={detalle.datos?.evaluaciones} vacio="Aún sin evaluaciones" columnas={[
          { titulo: 'Fecha', nowrap: true, valor: (e: any) => fecha(e.fecha) },
          { titulo: 'Decisión', valor: (e: any) => etiqueta(e.decision) },
          { titulo: 'Por', valor: (e: any) => `id ${e.id_analista} (${e.nivel_atribucion})` },
          { titulo: 'Observación', valor: (e: any) => e.observacion },
        ]} />
      </Tarjeta>
      {dialogo}
    </>
  );
}

function Cartera() {
  const cartera = useCarga<any>(() => api('/colocacion/cartera'));
  const nombre = useNombresClientes();
  const r = cartera.datos?.resumen ?? {};
  const envio = useAccion();
  return (
    <>
      <Aviso mensaje={cartera.error} />
      <Cifras>
        {['A', 'B', 'C', 'D', 'E'].map((cal) => (
          <Cifra key={cal} titulo={`Calificación ${cal}`} valor={pesos(r[cal]?.saldo ?? 0)} detalle={cuantos(r[cal]?.creditos ?? 0, 'crédito', 'créditos')} />
        ))}
      </Cifras>
      <Tarjeta titulo="Créditos vigentes" detalle="Días de mora según la cuota vencida más antigua; calificación con la escala de la Superfinanciera (simplificada)"
        accion={<button disabled={envio.ocupado} onClick={() => envio.ejecutar(() => api('/colocacion/cobranza/recordatorios', 'POST'),
          (x: any) => `${x.recordatorios} recordatorios de pago enviados por SMS`)}>Enviar recordatorios de cobranza</button>}>
        <Aviso mensaje={envio.mensaje} />
        <Tabla porPagina={10} filas={cartera.datos?.creditos} vacio="Sin créditos vigentes" columnas={[
          { titulo: 'Cliente', valor: (c: any) => <>{nombre(c.id_cliente)}<span className="secundario">{c.numero}</span></> },
          { titulo: 'Línea', valor: (c: any) => etiqueta(c.linea) },
          { titulo: 'Saldo', num: true, valor: (c: any) => pesos(c.saldo_capital) },
          { titulo: 'Cuotas vencidas', num: true, valor: (c: any) => c.cuotas_vencidas },
          { titulo: 'Mora', num: true, valor: (c: any) => `${c.dias_mora} días` },
          { titulo: 'Calif.', valor: (c: any) => <Estado tipo={c.calificacion === 'A' ? 'ok' : c.calificacion === 'B' ? 'alerta' : 'error'}>{c.calificacion}</Estado> },
          { titulo: 'Cobranza', valor: (c: any) => c.accion_cobranza },
        ]} />
      </Tarjeta>
    </>
  );
}
