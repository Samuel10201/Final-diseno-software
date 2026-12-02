// Administrador de TI: salud de los microservicios y correspondencia entre el diseño (AWS) y el prototipo.
import { useEffect, useState } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import { Aviso, Estado, EstadoDe, Tabla, Tarjeta, fechaHora, pesos } from '../ui.tsx';

const CORRESPONDENCIA: [string, string, string][] = [
  ['Canales', 'Portal web, app móvil, portal empresarial', 'Portal React; el cliente elige el canal y cada canal tiene estado y tope configurables (UC-020)'],
  ['Seguridad perimetral', 'CloudFront + WAF + Shield', 'Límite de peticiones por IP y cabeceras de seguridad en el gateway; HTTPS del proveedor de despliegue'],
  ['API Management', 'Amazon API Gateway', 'Gateway Hono: autentica, enruta /api/<servicio> y bloquea las rutas /interno'],
  ['Identidad', 'Cognito (OIDC / JWT + MFA)', 'Seguridad y auditoría: clave + código de un solo uso (MFA) y JWT HS256; RBAC por rol en cada servicio'],
  ['Microservicios', 'Contenedores en EKS', '7 servicios Node.js independientes; un contenedor por servicio en docker-compose'],
  ['Comunicación síncrona', 'REST / JSON + JWT', 'REST/JSON entre servicios con secreto interno y el actor en cabeceras'],
  ['Comunicación asíncrona', 'Amazon MSK (Kafka)', 'Bus de eventos con log ordenado, offset por grupo consumidor y patrón outbox'],
  ['Bases relacionales', 'Aurora PostgreSQL por microservicio', 'PostgreSQL con un esquema propio por servicio; sin FK entre servicios'],
  ['Bases NoSQL', 'DynamoDB (Riesgos, Auditoría)', 'Colecciones clave de partición + clave de orden (pk/sk) sobre JSONB'],
  ['Caché', 'ElastiCache Redis', 'Caché de saldos con vencimiento en Captación'],
  ['Almacenamiento de objetos', 'S3 (expedientes)', 'Ruta s3:// del documento en el expediente digital'],
  ['Observabilidad', 'CloudWatch / SIEM', 'Salud y latencia de cada servicio (esta vista) y registro de auditoría encadenado'],
];

export default function Plataforma() {
  const salud = useCarga<any[]>(() => api('/plataforma/salud'));
  useEffect(() => {
    const t = setInterval(salud.recargar, 10_000);
    return () => clearInterval(t);
  }, [salud.recargar]);

  return (
    <div className="columna">
      <Tarjeta titulo="Salud de los microservicios" detalle="Se consulta /salud de cada servicio cada 10 segundos" accion={<button onClick={salud.recargar}>Actualizar</button>}>
        <Aviso mensaje={salud.error} />
        <Tabla filas={salud.datos} columnas={[
          { titulo: 'Microservicio', valor: (s: any) => s.servicio },
          { titulo: 'Estado', valor: (s: any) => <EstadoDe valor={s.estado} /> },
          { titulo: 'Latencia', num: true, valor: (s: any) => (s.latencia_ms === null ? '—' : `${s.latencia_ms} ms`) },
        ]} />
      </Tarjeta>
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
  async function guardar(c: any, activo: boolean) {
    const tope = Number(topes[c.codigo] ?? c.tope_transaccion);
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
    </Tarjeta>
  );
}
