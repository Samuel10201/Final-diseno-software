# ERP Bancario Integral Cloud — prototipo

Prototipo de la solución del taller final de Diseño de Software I (Universidad del Norte, 2026-30).
Implementa la arquitectura diseñada en Enterprise Architect (punto 1): arquitectura limpia, siete
microservicios con base de datos propia, API Gateway, comunicación síncrona por REST y asíncrona por
eventos, y un portal web con una vista para cada actor del caso de uso.

**Integrantes:** Samuel Vásquez, María Alejandra Lobo, Antonella Giammaria

El resultado del caso de uso principal ("operación financiera registrada, validada, contabilizada y
auditada") se comprueba en el portal: el auditor rastrea cualquier transacción y ve sus cuatro etapas.

## Arquitectura

```
Canales (portal web React)
   │ HTTPS + JWT
API Gateway (Hono) ── autentica el JWT, enruta /api/<microservicio>, bloquea /interno
   │ REST / JSON
┌──────────── Core Banking ─────────────┐  ┌──────────────── ERP corporativo ─────────────────┐
│ Captación   Colocación   Operaciones  │  │ Clientes (CRM)  Gestión financiera  Riesgos       │
│                                       │  │ Seguridad y auditoría                              │
└───────────────────────────────────────┘  └────────────────────────────────────────────────────┘
   │ SQL (un esquema por servicio)           │ bus de eventos (transaccion.registrada, ...)
PostgreSQL                                   consumidores: contabilidad, fraude, auditoría
```

Cada microservicio se encuentra en `servicios/<nombre>/` y respeta las capas de la arquitectura limpia:

| Archivo | Capa | Contenido |
|---|---|---|
| `dominio.ts` | Entidades | Tipos y reglas de negocio puras (sin base de datos ni HTTP) |
| `casos-uso.ts` | Casos de uso | Un caso de uso por función; declara los puertos (interfaces) que necesita |
| `adaptadores-salida.ts` | Adaptadores de salida | Repositorio PostgreSQL o colecciones NoSQL y clientes REST hacia otros servicios |
| `index.ts` | Adaptadores de entrada y composición | Rutas HTTP, consumidores del bus e inyección de los adaptadores |

`servicios/compartido/` contiene el acceso a la base de datos, el bus de eventos, el adaptador NoSQL y
las piezas HTTP comunes. `servicios/gateway/` contiene el API Gateway y la carga de datos de demostración.
`web/` contiene el portal.

### Microservicios y casos de uso

| Microservicio | Base de datos | Casos de uso |
|---|---|---|
| Captación | PostgreSQL + caché de saldos | UC-002, UC-003, UC-004, UC-005, liquidación de intereses |
| Colocación | PostgreSQL | UC-006, UC-007, UC-008, UC-009, UC-011 |
| Operaciones | PostgreSQL | UC-010, transacciones y conciliaciones |
| Clientes (CRM) | PostgreSQL | UC-001 (KYC / SARLAFT, expediente digital) |
| Gestión financiera | PostgreSQL | UC-012 (contabilidad por partida doble, tesorería, presupuesto), UC-014 |
| Riesgos | NoSQL (pk/sk) | UC-013 (calificación crediticia, fraude y AML, riesgo operacional) |
| Seguridad y auditoría | NoSQL (pk/sk) | UC-015, UC-019 (registro inmutable encadenado por hash) |
| Gateway + portal | — | UC-016 (salud de los servicios), UC-018 (tablero BI) |

UC-017 (respaldo y recuperación) y UC-020 (administración de canales digitales) están en el diseño y
no tienen pantalla en el prototipo.

### Flujo de una transacción

1. El canal envía la operación al API Gateway con el JWT; el gateway arma el actor (usuario, rol,
   atribución) y la reenvía a Operaciones.
2. Operaciones valida las reglas (permisos del rol, tope por canal, cuentas) y le pide a Captación
   el débito y el crédito. Si el crédito falla, devuelve el débito (saga con compensación).
3. En la misma transacción de base de datos en que marca la operación como aplicada, publica el
   evento `transaccion.registrada` (patrón outbox).
4. Tres consumidores procesan el evento por separado: Gestión financiera genera el asiento contable,
   Riesgos aplica las reglas de fraude y AML, y Seguridad y auditoría lo agrega a la cadena de auditoría.

### Del diseño en AWS al prototipo

| Diseño | Prototipo |
|---|---|
| CloudFront + WAF + Shield | Cabeceras de seguridad en el gateway y HTTPS del proveedor de despliegue |
| Amazon API Gateway + Cognito | Gateway Hono + JWT (HS256) emitido por Seguridad y auditoría; RBAC en cada servicio |
| Contenedores en EKS | Un contenedor por microservicio (`docker-compose.yml`); en Render, los siete en un proceso, cada uno en su puerto |
| Aurora PostgreSQL por microservicio | PostgreSQL con un esquema por microservicio y sin claves foráneas entre servicios |
| DynamoDB | Colecciones con clave de partición y de ordenamiento sobre JSONB (`compartido/documentos.ts`) |
| ElastiCache Redis | Caché de saldos con vencimiento en Captación |
| Amazon MSK (Kafka) | Bus de eventos con registro ordenado y offset por grupo consumidor (`compartido/bus-eventos.ts`) |
| S3 (expedientes) | Ruta `s3://` de cada documento del expediente |

## Cómo correrlo

Requisitos: Node.js 24 o superior y PostgreSQL (Docker sirve para levantarlo).

```bash
npm install
npm run build                 # compila el portal web
docker compose up -d postgres # PostgreSQL en el puerto 5433
npm start                     # 7 microservicios + gateway en http://localhost:8080
```

Al primer arranque se cargan los datos de demostración (clientes en las cinco ciudades, cuentas,
transacciones, un CDT, créditos con y sin mora y una alerta de fraude). Para desarrollar el portal con
recarga en caliente: `npm run dev` en la raíz y `npm --prefix web run dev` (http://localhost:5173).

Con Docker, un contenedor por microservicio: `docker compose up --build`.

Variables de entorno: ver `.env.example`.

## Despliegue (Render)

`render.yaml` define el servicio web y la base PostgreSQL. En Render: **New → Blueprint**, elegir este
repositorio y la rama; el enlace público queda en `https://<nombre>.onrender.com`. El plan gratuito
suspende el servicio tras 15 minutos sin uso: la primera visita tarda cerca de un minuto en despertarlo.

## Usuarios de demostración

Clave de todos: `demo123`. La pantalla de inicio de sesión tiene un botón por actor.

| Usuario | Actor | Qué puede hacer |
|---|---|---|
| `cliente.ana` | Cliente personal | Saldos y movimientos, transferencias, pagos, CDT, créditos |
| `empresa.caribe` | Cliente corporativo | Lo mismo en el portal empresarial |
| `asesor.luis` | Asesor comercial | Registrar clientes, KYC, expediente, abrir cuentas |
| `cajero.marta` | Cajero | Depósitos, retiros y recaudos en oficina |
| `analista.jorge` | Analista de crédito | Analizar y aprobar hasta $50 millones, desembolsar, cartera |
| `gerente.paula` | Gerente de oficina | Aprobar hasta $300 millones, tablero BI |
| `director.felipe` | Director financiero | Contabilidad, tesorería, presupuesto, conciliación, informes regulatorios |
| `riesgos.carla` | Oficial de riesgos | Alertas de fraude y AML, riesgo operacional |
| `seguridad.diego` | Oficial de seguridad | Usuarios, bloqueos, auditoría |
| `auditor.sofia` | Auditor interno | Trazabilidad y verificación de la cadena de auditoría |
| `admin.ti` | Administrador de TI | Salud de los microservicios |

### Recorrido sugerido

1. `cliente.ana` transfiere $12.000.000 a la cuenta 4000000048: la operación genera una alerta de fraude.
2. `riesgos.carla` ve la alerta y la cierra con una resolución.
3. `auditor.sofia` rastrea la transacción: registrada, validada, contabilizada y auditada.
4. `analista.jorge` analiza la solicitud vehicular de $60.000.000 de Ana e intenta aprobarla: supera
   su atribución y la solicitud se escala. `gerente.paula` la aprueba y la desembolsa.
5. `director.felipe` revisa el balance de prueba (cuadra) y concilia el día sin diferencias.

## Simplificaciones del prototipo

- La central de riesgo (Datacrédito / TransUnion) y las listas restrictivas se simulan.
- En Render los siete microservicios corren en un solo proceso, cada uno en su puerto y con su propio
  pool de conexiones; en `docker-compose.yml` cada uno tiene su contenedor.
- Las bases NoSQL, la caché y Kafka se reemplazan por los adaptadores descritos arriba; los casos de
  uso no cambian si se cambian esos adaptadores.
