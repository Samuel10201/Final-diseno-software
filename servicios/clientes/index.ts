// Microservicio Clientes (CRM): composición y adaptador de entrada HTTP.
import { crearBd, migrar } from '../compartido/bd.ts';
import { crearBus } from '../compartido/bus-eventos.ts';
import { crearAlmacen } from '../compartido/almacen.ts';
import { registrarRespaldo } from '../compartido/respaldo.ts';
import { actorDe, crearApp, cuerpo, iniciarServidor } from '../compartido/http.ts';
import { DDL, crearEnviador, crearRepositorio } from './adaptadores-salida.ts';
import { EVENTOS_NOTIFICADOS } from './dominio.ts';
import { crearCasosClientes } from './casos-uso.ts';

const NOMBRE = 'clientes';

export async function iniciar(): Promise<void> {
  const bd = crearBd(NOMBRE);
  const bus = crearBus(bd, NOMBRE);
  const almacen = crearAlmacen(bd);
  await bus.preparar();
  await almacen.preparar();
  await migrar(bd, DDL);
  const casos = crearCasosClientes({ repo: crearRepositorio(bd), enviador: crearEnviador(bd), publicar: (t, d, a) => bus.publicar(t, d, a) });

  bus.suscribir('notificaciones', EVENTOS_NOTIFICADOS, (e) => casos.notificar(e));

  const app = crearApp(NOMBRE);
  const id = (v: string) => Number(v);
  app.get('/clientes', async (c) => c.json(await casos.buscar(actorDe(c), c.req.query('q') ?? '')));
  app.post('/clientes', async (c) => c.json(await casos.registrar(actorDe(c), await cuerpo(c)), 201));
  app.get('/clientes/:id', async (c) => c.json(await casos.ficha(actorDe(c), id(c.req.param('id')))));
  app.put('/clientes/:id', async (c) => c.json(await casos.actualizar(actorDe(c), id(c.req.param('id')), await cuerpo(c))));
  app.post('/clientes/:id/kyc', async (c) => c.json(await casos.vincular(actorDe(c), id(c.req.param('id')), await cuerpo(c)), 201));
  app.post('/clientes/:id/documentos', async (c) => {
    const d = await cuerpo(c);
    return c.json(await casos.agregarDocumento(actorDe(c), id(c.req.param('id')), d.tipo, d.nombre), 201);
  });
  app.get('/interno/clientes/:id/habilitacion', async (c) => c.json(await casos.habilitacion(id(c.req.param('id')))));
  app.get('/estadisticas', async (c) => c.json(await casos.estadisticas()));
  app.get('/notificaciones', async (c) => c.json(await casos.notificaciones(actorDe(c), Number(c.req.query('id_cliente') ?? 0))));
  app.patch('/notificaciones/:id', async (c) => c.json(await casos.marcarLeida(actorDe(c), id(c.req.param('id')))));

  registrarRespaldo(app, bd, almacen, 'clientes');

  iniciarServidor(app, NOMBRE);
}
