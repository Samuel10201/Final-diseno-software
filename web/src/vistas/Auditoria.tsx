// Auditor interno: trazabilidad de una operación de punta a punta y registro inmutable encadenado por hash.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Estado, EstadoDe, Tabla, Tarjeta, etiqueta, fechaHora, nombreRol, pesos } from '../ui.tsx';

// Nombre legible de cada evento de dominio; el código técnico se conserva debajo, en pequeño.
const ACCIONES: Record<string, string> = {
  'sesion.iniciada': 'Inicio de sesión', 'usuario.creado': 'Usuario creado', 'usuario.bloqueado': 'Usuario bloqueado',
  'usuario.desbloqueado': 'Usuario desbloqueado', 'cliente.registrado': 'Cliente registrado', 'cliente.vinculado': 'Vinculación KYC aprobada',
  'cliente.kyc_rechazado': 'Vinculación KYC rechazada', 'cliente.actualizado': 'Cliente actualizado',
  'expediente.documento_agregado': 'Documento al expediente', 'cuenta.abierta': 'Cuenta abierta', 'cdt.constituido': 'CDT constituido',
  'transaccion.registrada': 'Transacción registrada', 'transaccion.rechazada': 'Transacción rechazada',
  'solicitud_credito.radicada': 'Solicitud de crédito radicada', 'solicitud_credito.escalada': 'Solicitud escalada',
  'solicitud_credito.rechazada': 'Solicitud rechazada', 'credito.aprobado': 'Crédito aprobado', 'credito.desembolsado': 'Crédito desembolsado',
  'cuota.pagada': 'Cuota pagada', 'cobranza.recordatorio': 'Recordatorio de cobranza', 'alerta_fraude.generada': 'Alerta de fraude generada',
  'alerta_fraude.cerrada': 'Alerta de fraude cerrada', 'conciliacion.cuadrada': 'Conciliación cuadrada',
  'conciliacion.con_diferencias': 'Conciliación con diferencias', 'canal.actualizado': 'Canal actualizado',
  'respaldo.creado': 'Respaldo creado', 'respaldo.restaurado': 'Respaldo restaurado',
};
const accion = (a: string): ReactNode => <>{ACCIONES[a] ?? a}<span className="secundario hash">{a}</span></>;
/** IP sin el prefijo IPv6 que Node antepone a las direcciones IPv4. */
const ip = (v: string | null) => (v ? v.replace(/^::ffff:/, '') : '—');
const POR_PAGINA = 25;

export default function Auditoria({ usuario }: { usuario: Usuario }) {
  const [filtro, setFiltro] = useState('');
  const [aplicado, setAplicado] = useState('');
  const registro = useCarga<any[]>(() => api(`/seguridad-auditoria/auditoria?limite=150${aplicado ? `&recurso=${encodeURIComponent(aplicado)}` : ''}`), [aplicado]);
  const verificacion = useAccion();
  const [integridad, setIntegridad] = useState<any>(null);
  const [visibles, setVisibles] = useState(POR_PAGINA);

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
        <form className="acciones" onSubmit={(e) => { e.preventDefault(); setAplicado(filtro.trim()); setVisibles(POR_PAGINA); }}>
          <input placeholder="Recurso, p. ej. transaccion:10 o cliente:1" value={filtro} onChange={(e) => setFiltro(e.target.value)} style={{ maxWidth: 320 }} />
          <button>Filtrar</button>
          {aplicado && <button type="button" className="enlace" onClick={() => { setFiltro(''); setAplicado(''); }}>Quitar filtro</button>}
        </form>
        <Tabla filas={registro.datos?.slice(0, visibles)} columnas={[
          { titulo: 'Evento', valor: (r: any) => <>#{r.id_evento}<span className="secundario nowrap">{fechaHora(r.fecha)}</span></> },
          { titulo: 'Acción', valor: (r: any) => accion(r.accion) },
          { titulo: 'Usuario', valor: (r: any) => <>{r.usuario}<span className="secundario">{nombreRol(r.rol)} · id {r.id_usuario}</span></> },
          { titulo: 'Recurso', valor: (r: any) => <span className="nowrap">{r.recurso}</span> },
          { titulo: 'Origen', valor: (r: any) => r.origen },
          { titulo: 'IP', valor: (r: any) => <span className="nowrap">{ip(r.ip)}</span> },
          { titulo: 'Hash', valor: (r: any) => <span className="hash" title={r.hash}>{r.hash.slice(0, 12)}…</span> },
        ]} />
        {(registro.datos?.length ?? 0) > visibles && (
          <button className="mas" onClick={() => setVisibles(visibles + POR_PAGINA)}>
            Mostrar {Math.min(POR_PAGINA, registro.datos!.length - visibles)} más · {visibles} de {registro.datos!.length}
          </button>
        )}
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
            <dt>Auditoría</dt><dd>{t.auditoria.map((r: any) => `${ACCIONES[r.accion] ?? r.accion} (${r.usuario}, IP ${ip(r.ip)})`).join(' · ') || '—'}</dd>
          </dl>
        </>
      )}
    </Tarjeta>
  );
}
