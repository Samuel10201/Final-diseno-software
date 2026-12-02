// Servicio de ingeniería de datos (Data Lake, Data Warehouse, modelos predictivos): composición y HTTP.
import { crearBd, migrar } from '../compartido/bd.ts';
import { crearBus } from '../compartido/bus-eventos.ts';
import { crearAlmacen } from '../compartido/almacen.ts';
import { registrarRespaldo } from '../compartido/respaldo.ts';
import { actorDe, crearApp, iniciarServidor } from '../compartido/http.ts';
import { DDL, crearLago, crearWarehouse, fuentes } from './adaptadores-salida.ts';
import { crearCasosDatos } from './casos-uso.ts';

const NOMBRE = 'ingenieria-datos';

export async function iniciar(): Promise<void> {
  const bd = crearBd(NOMBRE);
  const bus = crearBus(bd, NOMBRE);
  const almacen = crearAlmacen(bd);
  await bus.preparar();
  await almacen.preparar();
  await migrar(bd, DDL);
  const casos = crearCasosDatos({ lago: crearLago(almacen), dw: crearWarehouse(bd), fuentes });

  // Ingesta: todos los eventos de dominio, en orden, al Data Lake y al Data Warehouse.
  bus.suscribir('data-lake', '*', (e) => casos.ingerir(e));

  const app = crearApp(NOMBRE);
  app.get('/data-lake', async (c) => c.json(await casos.dataLake(actorDe(c))));
  app.get('/data-lake/objeto', async (c) => c.json(await casos.objeto(actorDe(c), c.req.query('clave') ?? '')));
  app.get('/warehouse', async (c) => c.json(await casos.warehouse(actorDe(c))));
  app.get('/modelos/impago', async (c) => c.json(await casos.modeloImpago(actorDe(c))));
  app.get('/estadisticas', async (c) => c.json(await casos.estadisticas()));

  registrarRespaldo(app, bd, almacen, 'dw');

  iniciarServidor(app, NOMBRE);
}
