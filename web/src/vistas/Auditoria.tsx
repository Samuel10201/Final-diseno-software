// Auditor interno: trazabilidad de una operación de punta a punta y registro inmutable encadenado por hash.
import { useState } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Estado, EstadoDe, Tabla, Tarjeta, etiqueta, fechaHora, pesos } from '../ui.tsx';

export default function Auditoria({ usuario }: { usuario: Usuario }) {
  const [filtro, setFiltro] = useState('');
  const [aplicado, setAplicado] = useState('');
  const registro = useCarga<any[]>(() => api(`/seguridad-auditoria/auditoria?limite=150${aplicado ? `&recurso=${encodeURIComponent(aplicado)}` : ''}`), [aplicado]);
  const verificacion = useAccion();
  const [integridad, setIntegridad] = useState<any>(null);

  return (
    <div className="columna">
      {usuario.rol === 'auditor' && <Trazabilidad />}
      <Tarjeta titulo="Registro de auditoría" detalle="Todo evento de dominio queda registrado; cada registro guarda el hash SHA-256 del anterior"
        accion={
          <div className="acciones">
            {integridad && (integridad.integra
              ? <Estado tipo="ok">Cadena íntegra · {integridad.revisados} registros</Estado>
              : <Estado tipo="error">Alterada en el evento #{integridad.primer_fallo}</Estado>)}
            <button disabled={verificacion.ocupado} onClick={async () => setIntegridad(await verificacion.ejecutar(() => api('/seguridad-auditoria/auditoria/verificar')))}>
              Verificar integridad</button>
          </div>}>
        <Aviso mensaje={verificacion.mensaje ?? registro.error} />
        <form className="acciones" onSubmit={(e) => { e.preventDefault(); setAplicado(filtro.trim()); }}>
          <input placeholder="Recurso, p. ej. transaccion:10 o cliente:1" value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ maxWidth: 320 }} />
          <button>Filtrar</button>
        </form>
        <Tabla filas={registro.datos} columnas={[
          { titulo: 'Evento', valor: (r: any) => `#${r.id_evento}` },
          { titulo: 'Fecha', valor: (r: any) => fechaHora(r.fecha) },
          { titulo: 'Usuario', valor: (r: any) => `${r.usuario} · id ${r.id_usuario} (${r.rol})` },
          { titulo: 'Acción', valor: (r: any) => r.accion },
          { titulo: 'Recurso', valor: (r: any) => r.recurso },
          { titulo: 'Origen', valor: (r: any) => r.origen },
          { titulo: 'IP', valor: (r: any) => r.ip ?? '—' },
          { titulo: 'Hash', valor: (r: any) => <span className="hash" title={r.hash}>{r.hash.slice(0, 12)}…</span> },
        ]} />
      </Tarjeta>
    </div>
  );
}

function Trazabilidad() {
  const [id, setId] = useState('');
  const a = useAccion();
  const [t, setT] = useState<any>(null);
  const etapas: [string, string][] = [['registrada', 'Registrada'], ['validada', 'Validada'], ['contabilizada', 'Contabilizada'], ['auditada', 'Auditada']];
  return (
    <Tarjeta titulo="Trazabilidad de una operación" detalle="Resultado del caso de uso principal: operación registrada, validada, contabilizada y auditada">
      <form className="acciones" onSubmit={async (e) => { e.preventDefault(); setT(await a.ejecutar(() => api(`/trazabilidad/${id}`))); }}>
        <input type="number" min="1" placeholder="N.º de transacción" value={id} onChange={(e) => setId(e.target.value)} style={{ maxWidth: 200 }} required />
        <button className="primario" disabled={a.ocupado}>Rastrear</button>
      </form>
      <Aviso mensaje={a.mensaje} />
      {t && (
        <>
          <div className="etapas">
            {etapas.map(([k, nombre]) => (
              <div key={k} className="etapa">
                <span className="tenue">{nombre}</span>
                {t.etapas[k] ? <Estado tipo="ok">Sí</Estado> : <Estado tipo="alerta">Pendiente</Estado>}
              </div>
            ))}
          </div>
          <dl className="lista-datos">
            <dt>Transacción</dt><dd>#{t.transaccion.id_transaccion} · {etiqueta(t.transaccion.tipo)} · {pesos(t.transaccion.valor)}</dd>
            <dt>Canal</dt><dd>{t.transaccion.canal}{t.transaccion.id_cajero ? ` · cajero ${t.transaccion.id_cajero}` : ''}</dd>
            <dt>Estado</dt><dd><EstadoDe valor={t.transaccion.estado} />{t.transaccion.motivo_rechazo ? ` ${t.transaccion.motivo_rechazo}` : ''}</dd>
            <dt>Asiento</dt><dd>{t.asientos.length ? t.asientos.map((s: any) => s.lineas.map((l: any) =>
              `${l.codigo_puc} ${l.debito ? 'D ' + pesos(l.debito) : 'C ' + pesos(l.credito)}`).join(' · ')).join(' | ') : '—'}</dd>
            <dt>Alertas</dt><dd>{t.alertas.length ? t.alertas.map((x: any) => etiqueta(x.regla)).join(', ') : 'Ninguna'}</dd>
            <dt>Auditoría</dt><dd>{t.auditoria.map((r: any) => `${r.accion} (${r.usuario}, IP ${r.ip ?? '—'})`).join(' · ') || '—'}</dd>
          </dl>
        </>
      )}
    </Tarjeta>
  );
}
