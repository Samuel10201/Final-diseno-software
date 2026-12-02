// Microservicio Operaciones (Core Banking): composición y adaptador de entrada HTTP.
import { crearBd, migrar } from '../compartido/bd.ts';
import { crearBus } from '../compartido/bus-eventos.ts';
import { crearAlmacen } from '../compartido/almacen.ts';
import { registrarRespaldo } from '../compartido/respaldo.ts';
import { actorDe, crearApp, cuerpo, iniciarServidor } from '../compartido/http.ts';
import { DDL, crearRepositorio, servicioCaptacion, servicioContabilidad } from './adaptadores-salida.ts';
import { crearCasosOperaciones } from './casos-uso.ts';

const NOMBRE = 'operaciones';

export async function iniciar(): Promise<void> {
  const bd = crearBd(NOMBRE);
  const bus = crearBus(bd, NOMBRE);
  const almacen = crearAlmacen(bd);
  await bus.preparar();
  await almacen.preparar();
  await migrar(bd, DDL);
  const casos = crearCasosOperaciones({
    repo: crearRepositorio(bd), captacion: servicioCaptacion, contabilidad: servicioContabilidad,
    publicar: (t, d, a, tx) => bus.publicar(t, d, a, tx),
  });

  const app = crearApp(NOMBRE);
  app.post('/transacciones', async (c) => c.json(await casos.registrar(actorDe(c), await cuerpo(c)), 201));
  app.get('/transacciones', async (c) => c.json(await casos.listar(actorDe(c), {
    id_cuenta: c.req.query('id_cuenta') ? Number(c.req.query('id_cuenta')) : undefined,
    limite: c.req.query('limite') ? Number(c.req.query('limite')) : undefined,
  })));
  app.get('/transacciones/:id', async (c) => c.json(await casos.consultar(actorDe(c), Number(c.req.param('id')))));
  app.get('/convenios', async (c) => c.json(await casos.convenios()));
  app.get('/canales', async (c) => c.json(await casos.canales()));
  app.put('/canales/:codigo', async (c) => c.json(await casos.configurarCanal(actorDe(c), c.req.param('codigo'), await cuerpo(c))));
  app.post('/conciliaciones', async (c) => c.json(await casos.conciliar(actorDe(c), (await cuerpo(c)).fecha), 201));
  app.get('/conciliaciones', async (c) => c.json(await casos.conciliaciones(actorDe(c))));
  app.get('/estadisticas', async (c) => c.json(await casos.estadisticas()));

  registrarRespaldo(app, bd, almacen, 'operaciones');

  iniciarServidor(app, NOMBRE);
}
