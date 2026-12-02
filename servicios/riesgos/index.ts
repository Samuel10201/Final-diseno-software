// Microservicio Riesgos (ERP corporativo): composición, consumidores de eventos y HTTP.
import { crearBd, migrar } from '../compartido/bd.ts';
import { crearBus } from '../compartido/bus-eventos.ts';
import { crearAlmacen } from '../compartido/almacen.ts';
import { registrarRespaldo } from '../compartido/respaldo.ts';
import { actorDe, crearApp, cuerpo, iniciarServidor } from '../compartido/http.ts';
import { crearAdaptadores } from './adaptadores-salida.ts';
import { crearCasosRiesgos } from './casos-uso.ts';

const NOMBRE = 'riesgos';

export async function iniciar(): Promise<void> {
  const bd = crearBd(NOMBRE);
  const bus = crearBus(bd, NOMBRE);
  const ad = crearAdaptadores(bd);
  const almacen = crearAlmacen(bd);
  await bus.preparar();
  await almacen.preparar();
  await migrar(bd, ad.ddl);
  const casos = crearCasosRiesgos({ repo: ad.repo, clientes: ad.clientes, publicar: (t, d, a) => bus.publicar(t, d, a) });

  bus.suscribir('fraude', ['transaccion.registrada'], (e) => casos.vigilar(e));
  bus.suscribir('riesgo-operacional', ['conciliacion.con_diferencias'], (e) => casos.registrarRiesgoOperacional(e));

  const app = crearApp(NOMBRE);
  app.get('/alertas', async (c) => c.json(await casos.alertas(actorDe(c), c.req.query('estado'))));
  app.patch('/alertas/:cliente/:alerta', async (c) => c.json(await casos.cerrarAlerta(
    actorDe(c), Number(c.req.param('cliente')), c.req.param('alerta'), (await cuerpo(c)).resolucion)));
  app.get('/calificaciones/:cliente', async (c) => c.json(await casos.calificaciones(actorDe(c), Number(c.req.param('cliente')))));
  app.get('/riesgo-operacional', async (c) => c.json(await casos.eventosOperacionales(actorDe(c))));
  app.get('/interno/calificacion/:cliente', async (c) => c.json(await casos.calificar(Number(c.req.param('cliente')))));
  app.get('/interno/alertas/transaccion/:id', async (c) => c.json(await casos.alertasDeTransaccion(Number(c.req.param('id')))));
  app.get('/estadisticas', async (c) => c.json(await casos.estadisticas()));

  registrarRespaldo(app, bd, almacen, 'riesgos');

  iniciarServidor(app, NOMBRE);
}
