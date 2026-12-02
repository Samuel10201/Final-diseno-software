# ERP Bancario Integral Cloud — prototipo

Prototipo de la solución del taller final de Diseño de Software I (Universidad del Norte, 2026-30).
Implementa la arquitectura diseñada en Enterprise Architect (punto 1): arquitectura limpia, siete
microservicios de dominio con base de datos propia, un servicio de ingeniería de datos, API Gateway,
comunicación síncrona por REST y asíncrona por eventos, y un portal web con una vista para cada actor.

**Integrantes:** Samuel Vásquez, María Alejandra Lobo, Antonella Giammaria

El resultado del caso de uso principal ("operación financiera registrada, validada, contabilizada y
auditada") se comprueba en el portal: el auditor rastrea cualquier transacción y ve sus cuatro etapas.

## Arquitectura

```
Canales: portal web · app móvil · portal empresarial · oficinas (portal React)
   │ HTTPS + JWT (clave + código MFA)
API Gateway (Hono) ── límite de peticiones por IP, valida el JWT, enruta /api/<servicio>, bloquea /interno
   │ REST / JSON
┌──────────── Core Banking ─────────────┐  ┌──────────────── ERP corporativo ─────────────────┐
│ Captación   Colocación   Operaciones  │  │ Clientes (CRM)  Gestión financiera  Riesgos       │
│                                       │  │ Seguridad y auditoría                              │
└───────────────────────────────────────┘  └────────────────────────────────────────────────────┘
   │ SQL (un esquema por servicio)        │ bus de eventos → consumidores: contabilidad, fraude,
PostgreSQL                                  auditoría, notificaciones, data-lake
   │
Servicio de ingeniería de datos: Data Lake (objetos) → Data Warehouse (esquema estrella) → modelo predictivo
```

Cada servicio se encuentra en `servicios/<nombre>/` y respeta las capas de la arquitectura limpia:

| Archivo | Capa | Contenido |
|---|---|---|
| `dominio.ts` | Entidades | Tipos y reglas de negocio puras (sin base de datos ni HTTP) |
| `casos-uso.ts` | Casos de uso | Un caso de uso por función; declara los puertos (interfaces) que necesita |
| `adaptadores-salida.ts` | Adaptadores de salida | Repositorio PostgreSQL o colecciones NoSQL y clientes REST hacia otros servicios |
| `index.ts` | Adaptadores de entrada y composición | Rutas HTTP, consumidores del bus e inyección de los adaptadores |

Las dependencias van hacia adentro: `dominio.ts` y `casos-uso.ts` solo importan `compartido/nucleo.ts`
(actor, permisos y errores de negocio, sin librerías). El resto de `servicios/compartido/` es de los
adaptadores: contiene el acceso a la base de datos, el bus de eventos, el adaptador NoSQL,
el almacenamiento de objetos, el respaldo por esquema y las piezas HTTP comunes. `servicios/gateway/`
contiene el API Gateway y la carga de datos de demostración. `web/` contiene el portal.

### Servicios y casos de uso

Los casos de uso son los del catálogo del enunciado (UC-001 a UC-020), agrupados por dominio funcional
como en el diagrama de casos de uso.

| Servicio | Base de datos | Casos de uso |
|---|---|---|
| Captación | PostgreSQL + caché de saldos | UC-002, UC-003, UC-004 (constituir y redimir CDT), UC-005, liquidación de intereses |
| Colocación | PostgreSQL | UC-006, UC-007, UC-008, UC-009, UC-011 (cartera, cobranza y recordatorios) |
| Operaciones | PostgreSQL | UC-010, transacciones, conciliaciones, UC-020 (canales y sus topes) |
| Clientes (CRM) | PostgreSQL | UC-001 (KYC / SARLAFT, expediente digital), notificaciones por SMS y correo |
| Gestión financiera | PostgreSQL | UC-012 (partida doble, tesorería, presupuesto), UC-014 (informes regulatorios) |
| Riesgos | NoSQL (pk/sk) | UC-013 (calificación crediticia, fraude y AML, riesgo operacional) |
| Seguridad y auditoría | NoSQL (pk/sk) | UC-015 (identidades, MFA, bloqueos), UC-016, UC-017 (respaldos), UC-019 (auditoría encadenada) |
| Ingeniería de datos | Objetos + PostgreSQL (`dw`) | UC-018 (Data Lake, Data Warehouse, modelo de impago) |
| Gateway + portal | — | Canales digitales, salud y métricas (UC-016), tablero BI (UC-018) |

### Flujo de una transacción

1. El canal envía la operación al API Gateway con el JWT; el gateway arma el actor (usuario, rol,
   atribución, canal e IP) y la reenvía a Operaciones.
2. Operaciones valida las reglas (permisos del rol, canal activo y su tope, cuentas) y le pide a
   Captación el débito y el crédito. Si el crédito falla, devuelve el débito (saga con compensación).
3. En la misma transacción de base de datos en que marca la operación como aplicada, publica el
   evento `transaccion.registrada` (patrón outbox).
4. Los consumidores procesan el evento por separado: Gestión financiera genera el asiento contable,
   Riesgos aplica las reglas de fraude y AML, Seguridad y auditoría lo agrega a la cadena de auditoría
   con la IP de origen, Clientes avisa al cliente por SMS o correo e Ingeniería de datos lo guarda en el
   Data Lake y lo carga al Data Warehouse.

### Del diseño en AWS al prototipo

| Diseño | Prototipo |
|---|---|
| CloudFront + WAF + Shield | Límite de peticiones por IP y cabeceras de seguridad en el gateway; HTTPS del proveedor de despliegue |
| Amazon API Gateway + Cognito (OIDC / JWT + MFA) | Gateway Hono + JWT (HS256) emitido tras clave y código de un solo uso; RBAC en cada servicio |
| Contenedores en EKS | Un contenedor por servicio (`docker-compose.yml`); en Render, todos en un proceso, cada uno en su puerto |
| Aurora PostgreSQL por microservicio | PostgreSQL con un esquema por microservicio y sin claves foráneas entre servicios |
| DynamoDB | Colecciones con clave de partición y de ordenamiento sobre JSONB (`compartido/documentos.ts`) |
| ElastiCache Redis | Caché de saldos con vencimiento en Captación |
| Amazon MSK (Kafka) | Bus de eventos con registro ordenado y offset por grupo consumidor (`compartido/bus-eventos.ts`) |
| S3 | Almacenamiento de objetos con buckets `erp-respaldos` y `erp-data-lake` (`compartido/almacen.ts`) |
| Snapshots y respaldo | Cada microservicio exporta y restaura su esquema (`compartido/respaldo.ts`) |
| Amazon SNS / SES | Clientes registra los SMS y correos simulados; el cliente los ve en el portal |
| Data Lake, Data Warehouse y modelos (S3, Redshift, SageMaker) | Servicio de ingeniería de datos: zona cruda, esquema estrella `dw` y modelo logístico |
| CloudWatch / SIEM | Salud, peticiones, errores, latencia y lag del bus en la vista Plataforma; auditoría con IP |

## Cómo correrlo

Requisitos: Node.js 24 o superior y PostgreSQL (Docker sirve para levantarlo).

```bash
npm install
npm run build                 # compila el portal web
docker compose up -d postgres # PostgreSQL en el puerto 5433
npm start                     # 8 servicios + gateway en http://localhost:8080
```

Al primer arranque se cargan los datos de demostración por la API pública (clientes en las cinco
ciudades, cuentas, transacciones, un CDT, créditos con y sin mora y una alerta de fraude). Para
desarrollar el portal con recarga en caliente: `npm run dev` en la raíz y `npm --prefix web run dev`
(http://localhost:5173).

Con Docker, un contenedor por servicio: `docker compose up --build`.

Variables de entorno: ver `.env.example`. `MFA_DEMO=0` oculta el código MFA de la respuesta.

## Despliegue (Render)

`render.yaml` define el servicio web y la base PostgreSQL. En Render: **New → Blueprint**, elegir este
repositorio y la rama; el enlace público queda en `https://<nombre>.onrender.com`. El plan gratuito
suspende el servicio tras 15 minutos sin uso: la primera visita tarda cerca de un minuto en despertarlo.

## Usuarios de demostración

Clave de todos: `demo123`. La pantalla de inicio de sesión tiene un botón por actor. Después de la clave
se pide un código de 6 dígitos (MFA); como el prototipo no envía SMS reales, el código se muestra en
pantalla.

| Usuario | Actor | Qué puede hacer |
|---|---|---|
| `cliente.ana` | Cliente personal | Saldos y movimientos, transferencias, pagos, CDT, créditos, notificaciones; elige el canal |
| `empresa.caribe` | Cliente corporativo | Lo mismo desde el portal empresarial (tope mayor) |
| `asesor.luis` | Asesor comercial | Registrar y actualizar clientes, KYC, expediente, abrir cuentas y CDT |
| `cajero.marta` | Cajero | Depósitos, retiros y recaudos en oficina |
| `analista.jorge` | Analista de crédito | Analizar y aprobar hasta $50 millones, desembolsar, cartera y recordatorios |
| `gerente.paula` | Gerente de oficina | Aprobar hasta $300 millones, tablero BI y modelo predictivo |
| `director.felipe` | Director financiero | Contabilidad, tesorería, presupuesto, conciliación, informes regulatorios |
| `riesgos.carla` | Oficial de riesgos | Alertas de fraude y AML, riesgo operacional y crediticio |
| `seguridad.diego` | Oficial de seguridad | Usuarios, bloqueos, auditoría |
| `auditor.sofia` | Auditor interno | Trazabilidad y verificación de la cadena de auditoría |
| `admin.ti` | Administrador de TI | Salud y métricas, bus de eventos, respaldos, canales digitales |

### Recorrido sugerido

1. `cliente.ana` transfiere $12.000.000 a la cuenta 4000000048: la operación genera una alerta de fraude
   y Ana recibe el aviso en Notificaciones. Desde "App móvil" la misma transferencia se rechaza por el tope.
2. `riesgos.carla` ve la alerta y la cierra con una resolución.
3. `auditor.sofia` rastrea la transacción: registrada, validada, contabilizada y auditada (con la IP).
4. `analista.jorge` analiza la solicitud vehicular de $60.000.000 de Ana e intenta aprobarla: supera
   su atribución y la solicitud se escala. `gerente.paula` la aprueba y la desembolsa.
5. `director.felipe` revisa el balance de prueba (cuadra), concilia el día y descarga los informes regulatorios.
6. `gerente.paula` abre el tablero BI: Data Lake, Data Warehouse y probabilidad de impago de cada crédito.
7. `admin.ti` suspende el portal web, crea un respaldo y lo restaura.

## Simplificaciones del prototipo

- La central de riesgo (Datacrédito / TransUnion), las listas restrictivas, los SMS y los correos se simulan.
- El modelo de impago usa coeficientes fijos y documentados; en producción se entrenan con el histórico del Data Lake.
- En Render los servicios corren en un solo proceso, cada uno en su puerto y con su propio pool de
  conexiones; en `docker-compose.yml` cada uno tiene su contenedor.
- La infraestructura de AWS (zonas de disponibilidad, réplicas, balanceadores) se reemplaza por los
  adaptadores descritos arriba; los casos de uso no cambian si se cambian esos adaptadores.
