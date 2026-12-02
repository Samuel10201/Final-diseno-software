// Microservicio Colocación (Core Banking): composición y adaptador de entrada HTTP.
import { crearBd, migrar } from '../compartido/bd.ts';
import { crearBus } from '../compartido/bus-eventos.ts';
import { crearAlmacen } from '../compartido/almacen.ts';
import { registrarRespaldo } from '../compartido/respaldo.ts';
import { actorDe, crearApp, cuerpo, iniciarServidor } from '../compartido/http.ts';
import { DDL, crearRepositorio, externos } from './adaptadores-salida.ts';
import { crearCasosColocacion } from './casos-uso.ts';

const NOMBRE = 'colocacion';

export async function iniciar(): Promise<void> {
  const bd = crearBd(NOMBRE);
  const bus = crearBus(bd, NOMBRE);
  const almacen = crearAlmacen(bd);
  await bus.preparar();
  await almacen.preparar();
  await migrar(bd, DDL);
  const casos = crearCasosColocacion({ repo: crearRepositorio(bd), ext: externos, publicar: (t, d, a) => bus.publicar(t, d, a) });

  const app = crearApp(NOMBRE);
  const id = (v: string) => Number(v);
  app.get('/lineas', (c) => c.json(casos.lineas()));
  app.post('/simulaciones', async (c) => c.json(await casos.simular(await cuerpo(c))));
  app.get('/solicitudes', async (c) => c.json(await casos.solicitudes(actorDe(c), c.req.query('estado'))));
  app.post('/solicitudes', async (c) => c.json(await casos.solicitar(actorDe(c), await cuerpo(c)), 201));
  app.get('/solicitudes/:id', async (c) => c.json(await casos.detalleSolicitud(actorDe(c), id(c.req.param('id')))));
  app.post('/solicitudes/:id/analisis', async (c) => c.json(await casos.analizar(actorDe(c), id(c.req.param('id')))));
  app.post('/solicitudes/:id/decision', async (c) => {
    const d = await cuerpo(c);
    return c.json(await casos.decidir(actorDe(c), id(c.req.param('id')), d.decision, d.observacion ?? ''));
  });
  app.get('/creditos', async (c) => c.json(await casos.creditos(actorDe(c), c.req.query('id_cliente') ? Number(c.req.query('id_cliente')) : null)));
  app.get('/creditos/:id', async (c) => c.json(await casos.detalleCredito(actorDe(c), id(c.req.param('id')))));
  app.post('/creditos/:id/desembolso', async (c) => {
    const d = await cuerpo(c);
    return c.json(await casos.desembolsar(actorDe(c), id(c.req.param('id')), Number(d.id_cuenta_destino), d.fecha_desembolso), 201);
  });
  app.post('/creditos/:id/pagos', async (c) =>
    c.json(await casos.pagarCuota(actorDe(c), id(c.req.param('id')), Number((await cuerpo(c)).id_cuenta_origen)), 201));
  app.get('/cartera', async (c) => c.json(await casos.cartera(actorDe(c))));
  app.get('/interno/cartera-modelo', async (c) => c.json(await casos.datosModelo()));
  app.post('/cobranza/recordatorios', async (c) => c.json(await casos.enviarRecordatorios(actorDe(c)), 201));
  app.get('/estadisticas', async (c) => c.json(await casos.estadisticas()));

  registrarRespaldo(app, bd, almacen, 'colocacion');

  iniciarServidor(app, NOMBRE);
}
