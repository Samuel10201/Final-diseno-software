// Administrador de TI: salud de los microservicios y correspondencia entre el diseño (AWS) y el prototipo.
import { useEffect } from 'react';
import { api, useCarga } from '../api.ts';
import { Aviso, EstadoDe, Tabla, Tarjeta } from '../ui.tsx';

const CORRESPONDENCIA: [string, string, string][] = [
  ['Canales', 'Portal web, app móvil, portal empresarial', 'Portal React (este sitio); el canal viaja en la cabecera x-canal'],
  ['Seguridad perimetral', 'CloudFront + WAF + Shield', 'Cabeceras de seguridad (secure headers) en el gateway; HTTPS del proveedor de despliegue'],
  ['API Management', 'Amazon API Gateway', 'Gateway Hono: autentica, enruta /api/<servicio> y bloquea las rutas /interno'],
  ['Identidad', 'Cognito (OIDC / JWT + MFA)', 'Microservicio Seguridad y auditoría emite JWT HS256; RBAC por rol en cada servicio'],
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
