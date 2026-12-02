// Administrador de TI: salud de los microservicios y correspondencia entre el diseño (AWS) y el prototipo.
import { useEffect, useState } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import { Aviso, Estado, EstadoDe, Tabla, Tarjeta, fechaHora, pesos, useConfirmar } from '../ui.tsx';

const CORRESPONDENCIA: [string, string, string][] = [
  ['Canales', 'Portal web, app móvil, portal empresarial', 'Portal React; el cliente elige el canal y cada canal tiene estado y tope configurables (UC-020)'],
  ['Seguridad perimetral', 'CloudFront + WAF + Shield', 'Límite de peticiones por IP y cabeceras de seguridad en el gateway; HTTPS del proveedor de despliegue'],
  ['API Management', 'Amazon API Gateway', 'Gateway Hono: autentica, enruta /api/<servicio> y bloquea las rutas /interno'],
  ['Identidad', 'Cognito (OIDC / JWT + MFA)', 'Seguridad y auditoría: clave + código de un solo uso (MFA) y JWT HS256; RBAC por rol en cada servicio'],
  ['Microservicios', 'Contenedores en EKS', '7 microservicios de dominio + servicio de ingeniería de datos (Node.js); un contenedor por servicio en docker-compose'],
  ['Comunicación síncrona', 'REST / JSON + JWT', 'REST/JSON entre servicios con secreto interno y el actor en cabeceras'],
  ['Comunicación asíncrona', 'Amazon MSK (Kafka)', 'Bus de eventos con log ordenado, offset por grupo consumidor y patrón outbox'],
  ['Bases relacionales', 'Aurora PostgreSQL por microservicio', 'PostgreSQL con un esquema propio por servicio; sin FK entre servicios'],
  ['Bases NoSQL', 'DynamoDB (Riesgos, Auditoría)', 'Colecciones clave de partición + clave de orden (pk/sk) sobre JSONB'],
  ['Caché', 'ElastiCache Redis', 'Caché de saldos con vencimiento en Captación'],
  ['Almacenamiento de objetos', 'S3 (expedientes, respaldos, Data Lake)', 'Esquema almacen con buckets erp-respaldos y erp-data-lake; ruta s3:// en el expediente digital'],
  ['Respaldo', 'Snapshots de Aurora y DynamoDB', 'Cada microservicio exporta y restaura su esquema (UC-017)'],
  ['Notificaciones', 'Amazon SNS (SMS) y SES (correo)', 'Clientes registra los SMS y correos simulados; el cliente los ve en el portal'],
  ['Ingeniería de datos', 'Data Lake (S3), Data Warehouse (Redshift), modelos (SageMaker)', 'Ingesta cruda desde el bus, ETL a esquema estrella dw y modelo logístico de impago (UC-018)'],
  ['Observabilidad', 'CloudWatch / SIEM', 'Salud, peticiones, errores y latencia por servicio, lag del bus (esta vista) y auditoría encadenada con IP'],
];

export default function Plataforma() {
  const salud = useCarga<any[]>(() => api('/plataforma/salud'));
  const metricas = useCarga<any[]>(() => api('/plataforma/metricas'));
  const bus = useCarga<any>(() => api('/seguridad-auditoria/plataforma/bus'));
  useEffect(() => {
    const t = setInterval(() => { salud.recargar(); metricas.recargar(); bus.recargar(); }, 10_000);
    return () => clearInterval(t);
  }, [salud.recargar, metricas.recargar, bus.recargar]);
  const m = new Map((metricas.datos ?? []).map((x) => [x.servicio, x]));

  return (
    <div className="columna">
      <Tarjeta titulo="Salud y métricas de los microservicios" detalle="Salud por /salud cada 10 segundos; peticiones, errores y latencia medidos en el API Gateway desde su arranque"
        accion={<button onClick={() => { salud.recargar(); metricas.recargar(); }}>Actualizar</button>}>
        <Aviso mensaje={salud.error} />
        <Tabla filas={salud.datos} columnas={[
          { titulo: 'Microservicio', valor: (s: any) => s.servicio },
          { titulo: 'Estado', valor: (s: any) => <EstadoDe valor={s.estado} /> },
          { titulo: 'Latencia /salud', num: true, valor: (s: any) => (s.latencia_ms === null ? '—' : `${s.latencia_ms} ms`) },
          { titulo: 'Peticiones', num: true, valor: (s: any) => m.get(s.servicio)?.peticiones ?? 0 },
          { titulo: 'Errores 5xx', num: true, valor: (s: any) => m.get(s.servicio)?.errores ?? 0 },
          { titulo: 'Latencia promedio', num: true, valor: (s: any) => (m.get(s.servicio)?.latencia_promedio_ms ?? null) === null ? '—' : `${m.get(s.servicio).latencia_promedio_ms} ms` },
        ]} />
      </Tarjeta>
      <Tarjeta titulo="Bus de eventos" detalle={`Último evento #${bus.datos?.ultimo_evento ?? '—'}. Pendientes = eventos que el grupo consumidor aún no procesa (lag)`}>
        <Aviso mensaje={bus.error} />
        <Tabla filas={bus.datos?.consumidores} columnas={[
          { titulo: 'Grupo consumidor', valor: (g: any) => g.grupo },
          { titulo: 'Último procesado', num: true, valor: (g: any) => `#${g.ultimo_id}` },
          { titulo: 'Pendientes', num: true, valor: (g: any) => g.pendientes },
          { titulo: 'Estado', valor: (g: any) => (g.pendientes > 20 ? <Estado tipo="alerta">Atrasado</Estado> : <Estado tipo="ok">Al día</Estado>) },
        ]} />
      </Tarjeta>
      <Respaldos />
      <Canales />
      <Tarjeta titulo="Del diseño al prototipo" detalle="Cada componente del modelo de despliegue en AWS y su equivalente en este prototipo">
        <Tabla filas={CORRESPONDENCIA} columnas={[
          { titulo: 'Capa', valor: (f) => <strong>{f[0]}</strong> },
          { titulo: 'Diseño (AWS)', valor: (f) => f[1] },
          { titulo: 'Prototipo', valor: (f) => f[2] },
        ]} />
      </Tarjeta>
    </div>
  );
}

/** UC-020: activar o suspender cada canal y fijar su tope por transacción. */
function Canales() {
  const canales = useCarga<any[]>(() => api('/operaciones/canales'));
  const a = useAccion();
  const [topes, setTopes] = useState<Record<string, string>>({});
  const [confirmar, dialogo] = useConfirmar();
  async function guardar(c: any, activo: boolean) {
    const tope = Number(topes[c.codigo] ?? c.tope_transaccion);
    if (c.activo && !activo && !(await confirmar({
      titulo: `¿Suspender ${c.nombre}?`,
      nota: 'Operaciones rechazará desde ya las transacciones de los clientes que entren por este canal.',
      boton: 'Suspender el canal', peligro: true,
    }))) return;
    if (await a.ejecutar(() => api(`/operaciones/canales/${c.codigo}`, 'PUT', { activo, tope_transaccion: tope }),
      () => `${c.nombre}: ${activo ? 'activo' : 'fuera de servicio'}, tope ${pesos(tope)}`)) canales.recargar();
  }
  return (
    <Tarjeta titulo="Canales digitales" detalle="UC-020 · Operaciones rechaza las transacciones de un canal suspendido o por encima de su tope">
      <Aviso mensaje={a.mensaje ?? canales.error} />
      <Tabla filas={canales.datos} columnas={[
        { titulo: 'Canal', valor: (c: any) => <strong>{c.nombre}</strong> },
        { titulo: 'Estado', valor: (c: any) => (c.activo ? <Estado tipo="ok">Activo</Estado> : <Estado tipo="error">Fuera de servicio</Estado>) },
        { titulo: 'Tope por transacción', valor: (c: any) => (
          <input type="number" min="1000" style={{ maxWidth: 170 }} value={topes[c.codigo] ?? String(c.tope_transaccion)}
            onChange={(e) => setTopes({ ...topes, [c.codigo]: e.target.value })} />) },
        { titulo: 'Actualizado', valor: (c: any) => <span className="tenue">{fechaHora(c.fecha_actualizacion)}{c.actualizado_por ? ` · id ${c.actualizado_por}` : ''}</span> },
        { titulo: '', valor: (c: any) => (
          <div className="acciones">
            <button disabled={a.ocupado} onClick={() => guardar(c, c.activo)}>Guardar tope</button>
            <button className={c.activo ? 'peligro' : ''} disabled={a.ocupado} onClick={() => guardar(c, !c.activo)}>{c.activo ? 'Suspender' : 'Activar'}</button>
          </div>) },
      ]} />
      {dialogo}
    </Tarjeta>
  );
}

/** UC-017: respaldo de cada microservicio en el almacenamiento de objetos y restauración. */
function Respaldos() {
  const lista = useCarga<any[]>(() => api('/seguridad-auditoria/respaldos'));
  const a = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  async function restaurar(r: any) {
    const id = r.id;
    if (!(await confirmar({
      titulo: '¿Restaurar este respaldo?',
      filas: [['Respaldo', id], ['Tomado', fechaHora(r.fecha)], ['Microservicios', String(r.servicios.length)]],
      nota: 'Los datos de los microservicios vuelven a ese momento. Lo registrado después del respaldo se pierde.',
      boton: 'Restaurar', peligro: true,
    }))) return;
    await a.ejecutar(() => api(`/seguridad-auditoria/respaldos/${id}/restauracion`, 'POST'),
      (r: any) => `Respaldo ${id} restaurado: ${r.resultados.map((x: any) => x.error ? `${x.servicio} con error (${x.error})` : `${x.servicio} ${x.filas} filas`).join(' · ')}`);
    lista.recargar();
  }
  return (
    <Tarjeta titulo="Respaldo y recuperación" detalle="UC-017 · cada microservicio exporta y restaura solo su esquema; las copias quedan en el bucket erp-respaldos (S3 en el diseño)"
      accion={<button className="primario" disabled={a.ocupado} onClick={async () => {
        if (await a.ejecutar(() => api('/seguridad-auditoria/respaldos', 'POST'),
          (m: any) => `Respaldo ${m.id} creado: ${m.servicios.reduce((s: number, x: any) => s + (x.filas ?? 0), 0)} filas de ${m.servicios.length} microservicios`)) lista.recargar();
      }}>Crear respaldo ahora</button>}>
      <Aviso mensaje={a.mensaje ?? lista.error} />
      <Tabla porPagina={5} filas={lista.datos} vacio="Aún no hay respaldos" columnas={[
        { titulo: 'Respaldo', valor: (r: any) => <strong>{r.id}</strong> },
        { titulo: 'Fecha', nowrap: true, valor: (r: any) => fechaHora(r.fecha) },
        { titulo: 'Creado por', valor: (r: any) => r.creado_por },
        { titulo: 'Filas', num: true, valor: (r: any) => r.servicios.reduce((s: number, x: any) => s + (x.filas ?? 0), 0) },
        { titulo: 'Tamaño', num: true, valor: (r: any) => `${Math.round(r.servicios.reduce((s: number, x: any) => s + (x.bytes ?? 0), 0) / 1024)} KB` },
        { titulo: 'Estado', valor: (r: any) => (r.completo ? <Estado tipo="ok">Completo</Estado> : <Estado tipo="error">Incompleto</Estado>) },
        { titulo: '', valor: (r: any) => r.completo && <button className="peligro" disabled={a.ocupado} onClick={() => restaurar(r)}>Restaurar</button> },
      ]} />
      {dialogo}
    </Tarjeta>
  );
}
