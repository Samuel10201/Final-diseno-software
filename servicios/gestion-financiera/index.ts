// Microservicio Gestión financiera (ERP corporativo): composición, consumidor de eventos y HTTP.
import { crearBd, migrar } from '../compartido/bd.ts';
import { crearBus } from '../compartido/bus-eventos.ts';
import { crearAlmacen } from '../compartido/almacen.ts';
import { registrarRespaldo } from '../compartido/respaldo.ts';
import { actorDe, crearApp, cuerpo, iniciarServidor } from '../compartido/http.ts';
import { DDL, crearRepositorio } from './adaptadores-salida.ts';
import { crearCasosFinanzas } from './casos-uso.ts';

const NOMBRE = 'gestion-financiera';

export async function iniciar(): Promise<void> {
  const bd = crearBd(NOMBRE);
  const bus = crearBus(bd, NOMBRE);
  const almacen = crearAlmacen(bd);
  await bus.preparar();
  await almacen.preparar();
  await migrar(bd, DDL);
  const casos = crearCasosFinanzas({ repo: crearRepositorio(bd) });

  bus.suscribir('contabilidad', ['transaccion.registrada'], (e) => casos.contabilizar(e));

  const app = crearApp(NOMBRE);
  const anio = (v?: string) => Number(v ?? new Date().getFullYear());
  app.get('/asientos', async (c) => c.json(await casos.libroDiario(actorDe(c), Number(c.req.query('limite') ?? 100))));
  app.get('/balance-prueba', async (c) => c.json(await casos.balancePrueba(actorDe(c))));
  app.get('/presupuesto', async (c) => c.json(await casos.presupuesto(actorDe(c), anio(c.req.query('anio')))));
  app.put('/presupuesto', async (c) => c.json(await casos.fijarPresupuesto(actorDe(c), await cuerpo(c))));
  app.get('/tesoreria', async (c) => c.json(await casos.tesoreria(actorDe(c))));
  app.post('/tesoreria/cierres', async (c) => c.json(await casos.cerrarTesoreria(actorDe(c)), 201));
  app.get('/interno/asientos/transaccion/:id', async (c) => c.json(await casos.asientosDeTransaccion(Number(c.req.param('id')))));
  app.post('/interno/contabilizadas', async (c) => c.json(await casos.contabilizadas((await cuerpo(c)).ids ?? [])));
  app.get('/estadisticas', async (c) => c.json(await casos.estadisticas()));

  registrarRespaldo(app, bd, almacen, 'finanzas');

  iniciarServidor(app, NOMBRE);
}
