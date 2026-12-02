// Analista de crédito / gerente: evaluación con la central de riesgo, aprobación por atribución,
// desembolso y cartera con su cobranza.
import { useState } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Campo, Cifra, Estado, EstadoDe, Pestanas, Tabla, Tarjeta, etiqueta, fecha, pesos } from '../ui.tsx';

export default function Creditos({ usuario }: { usuario: Usuario }) {
  const [pestana, setPestana] = useState<'bandeja' | 'cartera'>('bandeja');
  return (
    <>
      <p className="tenue" style={{ marginBottom: 12 }}>Su nivel de atribución: <strong>{pesos(usuario.monto_atribucion)}</strong>. Por encima, la solicitud se escala.</p>
      <Pestanas activa={pestana} cambiar={setPestana} opciones={[['bandeja', 'Bandeja de solicitudes'], ['cartera', 'Cartera y cobranza']]} />
      {pestana === 'bandeja' ? <Bandeja /> : <Cartera />}
    </>
  );
}

function Bandeja() {
  const [filtro, setFiltro] = useState('');
  const solicitudes = useCarga<any[]>(() => api(`/colocacion/solicitudes${filtro ? `?estado=${filtro}` : ''}`), [filtro]);
  const [elegida, setElegida] = useState<any>(null);

  return (
    <div className="rejilla">
      <Tarjeta titulo="Solicitudes" accion={
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ width: 'auto' }}>
          <option value="">Todas</option>
          {['radicada', 'analizada', 'escalada', 'aprobada', 'desembolsada', 'rechazada'].map((e) => <option key={e} value={e}>{etiqueta(e)}</option>)}
        </select>}>
        <Aviso mensaje={solicitudes.error} />
        <Tabla filas={solicitudes.datos} seleccion={setElegida} activa={(s: any) => s.id_solicitud === elegida?.id_solicitud} columnas={[
          { titulo: '#', valor: (s: any) => s.id_solicitud },
          { titulo: 'Cliente', valor: (s: any) => `#${s.id_cliente}` },
          { titulo: 'Línea', valor: (s: any) => etiqueta(s.linea) },
          { titulo: 'Monto', num: true, valor: (s: any) => pesos(s.monto) },
          { titulo: 'Plazo', num: true, valor: (s: any) => `${s.plazo_meses} m` },
          { titulo: 'Estado', valor: (s: any) => <EstadoDe valor={s.estado} /> },
        ]} />
      </Tarjeta>
      {elegida ? <Evaluacion key={elegida.id_solicitud} solicitud={elegida} alCambiar={solicitudes.recargar} /> : (
        <Tarjeta titulo="Evaluación"><p className="tenue">Seleccione una solicitud de la bandeja.</p></Tarjeta>
      )}
    </div>
  );
}

function Evaluacion({ solicitud, alCambiar }: { solicitud: any; alCambiar: () => void }) {
  const detalle = useCarga<any>(() => api(`/colocacion/solicitudes/${solicitud.id_solicitud}`));
  const creditos = useCarga<any[]>(() => api(`/colocacion/creditos?id_cliente=${solicitud.id_cliente}`));
  const cuentas = useCarga<any[]>(() => api(`/captacion/cuentas?id_cliente=${solicitud.id_cliente}`));
  const accion = useAccion();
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
    const r = await accion.ejecutar(() => api(`/colocacion/solicitudes/${s.id_solicitud}/decision`, 'POST', { decision, observacion }),
      (r: any) => (r.estado === 'aprobada' ? `Aprobada: crédito ${r.credito.numero} listo para desembolso` : 'Solicitud rechazada'));
    recargar();
    return r;
  }
  async function desembolsar() {
    const r = await accion.ejecutar(() => api(`/colocacion/creditos/${credito.id_credito}/desembolso`, 'POST',
      { id_cuenta_destino: Number(cuentaDestino || cuentas.datos?.[0]?.id_cuenta) }),
    (r: any) => `Desembolsado: ${pesos(r.credito.monto)} en la cuenta. Plan de ${r.cuotas.length} cuotas generado.`);
    if (r) recargar();
  }

  return (
    <div className="columna">
      <Tarjeta titulo={`Solicitud #${s.id_solicitud}`} detalle={`${etiqueta(s.linea)} · cliente #${s.id_cliente}`} accion={<EstadoDe valor={s.estado} />}>
        <dl className="lista-datos">
          <dt>Monto</dt><dd>{pesos(s.monto)}</dd>
          <dt>Plazo</dt><dd>{s.plazo_meses} meses</dd>
          <dt>Ingresos mensuales</dt><dd>{pesos(s.ingresos_mensuales)}</dd>
          <dt>Radicada</dt><dd>{fecha(s.fecha)}</dd>
        </dl>
        {['radicada', 'analizada', 'escalada'].includes(s.estado) && (
          <button onClick={analizar} disabled={accion.ocupado}>Analizar con la central de riesgo</button>
        )}
        {analisis && (
          <div className="columna" style={{ gap: 8 }}>
            <div className="cifras" style={{ marginBottom: 0 }}>
              <Cifra titulo="Central de riesgo" valor={`${analisis.calificacion.puntaje_central} · ${analisis.calificacion.nivel}`} />
              <Cifra titulo="Cuota" valor={pesos(analisis.cuota)} detalle={`${Math.round(analisis.relacion_cuota_ingreso * 100)} % de los ingresos`} />
            </div>
            <p>Recomendación del motor: {analisis.recomendacion === 'aprobar'
              ? <Estado tipo="ok">Aprobar</Estado> : <Estado tipo="error">Rechazar</Estado>}</p>
            {analisis.motivos.map((m: string) => <p key={m} className="tenue">· {m}</p>)}
          </div>
        )}
        {['analizada', 'escalada'].includes(s.estado) && (
          <>
            <Campo etiqueta="Observación"><input value={observacion} onChange={(e) => setObservacion(e.target.value)} /></Campo>
            <div className="acciones">
              <button className="primario" disabled={accion.ocupado} onClick={() => decidir('aprobar')}>Aprobar</button>
              <button className="peligro" disabled={accion.ocupado} onClick={() => decidir('rechazar')}>Rechazar</button>
            </div>
          </>
        )}
        {credito?.estado === 'aprobado' && (
          <div className="acciones">
            <select value={cuentaDestino} onChange={(e) => setCuentaDestino(e.target.value)} style={{ width: 'auto' }}>
              {(cuentas.datos ?? []).map((c) => <option key={c.id_cuenta} value={c.id_cuenta}>{c.numero} · {etiqueta(c.tipo)}</option>)}
            </select>
            <button className="primario" disabled={accion.ocupado} onClick={desembolsar}>Desembolsar {credito.numero}</button>
          </div>
        )}
        <Aviso mensaje={accion.mensaje} />
      </Tarjeta>
      <Tarjeta titulo="Historial de evaluación">
        <Tabla filas={detalle.datos?.evaluaciones} vacio="Aún sin evaluaciones" columnas={[
          { titulo: 'Fecha', valor: (e: any) => fecha(e.fecha) },
          { titulo: 'Decisión', valor: (e: any) => etiqueta(e.decision) },
          { titulo: 'Por', valor: (e: any) => `id ${e.id_analista} (${e.nivel_atribucion})` },
          { titulo: 'Observación', valor: (e: any) => e.observacion },
        ]} />
      </Tarjeta>
    </div>
  );
}

function Cartera() {
  const cartera = useCarga<any>(() => api('/colocacion/cartera'));
  const r = cartera.datos?.resumen ?? {};
  const envio = useAccion();
  return (
    <>
      <Aviso mensaje={cartera.error} />
      <div className="cifras">
        {['A', 'B', 'C', 'D', 'E'].map((cal) => (
          <Cifra key={cal} titulo={`Calificación ${cal}`} valor={pesos(r[cal]?.saldo ?? 0)} detalle={`${r[cal]?.creditos ?? 0} créditos`} />
        ))}
      </div>
      <Tarjeta titulo="Créditos vigentes" detalle="Días de mora según la cuota vencida más antigua; calificación con la escala de la Superfinanciera (simplificada)"
        accion={<button disabled={envio.ocupado} onClick={() => envio.ejecutar(() => api('/colocacion/cobranza/recordatorios', 'POST'),
          (x: any) => `${x.recordatorios} recordatorios de pago enviados por SMS`)}>Enviar recordatorios de cobranza</button>}>
        <Aviso mensaje={envio.mensaje} />
        <Tabla filas={cartera.datos?.creditos} vacio="Sin créditos vigentes" columnas={[
          { titulo: 'Crédito', valor: (c: any) => c.numero },
          { titulo: 'Cliente', valor: (c: any) => `#${c.id_cliente}` },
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
