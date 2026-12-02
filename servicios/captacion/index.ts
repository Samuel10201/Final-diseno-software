// Microservicio Captación (Core Banking): composición y adaptador de entrada HTTP.
import { crearBd, migrar } from '../compartido/bd.ts';
import { crearBus } from '../compartido/bus-eventos.ts';
import { crearAlmacen } from '../compartido/almacen.ts';
import { registrarRespaldo } from '../compartido/respaldo.ts';
import { actorDe, crearApp, cuerpo, iniciarServidor } from '../compartido/http.ts';
import { DDL, crearCacheSaldos, crearRepositorio, servicioClientes, servicioOperaciones } from './adaptadores-salida.ts';
import { crearCasosCaptacion } from './casos-uso.ts';

const NOMBRE = 'captacion';

export async function iniciar(): Promise<void> {
  const bd = crearBd(NOMBRE);
  const bus = crearBus(bd, NOMBRE);
  const almacen = crearAlmacen(bd);
  await bus.preparar();
  await almacen.preparar();
  await migrar(bd, DDL);
  const cache = crearCacheSaldos();
  const casos = crearCasosCaptacion({
    repo: crearRepositorio(bd), cache, clientes: servicioClientes,
    operaciones: servicioOperaciones, publicar: (t, d, a) => bus.publicar(t, d, a),
  });

  const app = crearApp(NOMBRE);
  const idCliente = (v?: string) => (v ? Number(v) : null);
  app.get('/productos', async (c) => c.json(await casos.productos()));
  app.get('/cuentas', async (c) => c.json(await casos.cuentas(actorDe(c), idCliente(c.req.query('id_cliente')))));
  app.post('/cuentas', async (c) => c.json(await casos.abrirCuenta(actorDe(c), await cuerpo(c)), 201));
  app.get('/cuentas/numero/:numero', async (c) => c.json(await casos.cuentaPorNumero(actorDe(c), c.req.param('numero'))));
  app.get('/cuentas/:id', async (c) => c.json(await casos.saldoYMovimientos(actorDe(c), Number(c.req.param('id')))));
  app.get('/cdts', async (c) => c.json(await casos.cdts(actorDe(c), idCliente(c.req.query('id_cliente')))));
  app.post('/cdts', async (c) => c.json(await casos.constituirCdt(actorDe(c), await cuerpo(c)), 201));
  app.post('/cdts/:id/redencion', async (c) => c.json(await casos.redimirCdt(actorDe(c), Number(c.req.param('id')))));
  app.post('/liquidaciones', async (c) => c.json(await casos.liquidarIntereses(actorDe(c), (await cuerpo(c)).periodo)));
  app.post('/interno/movimientos', async (c) => c.json(await casos.aplicarMovimiento(actorDe(c), await cuerpo(c))));
  app.get('/estadisticas', async (c) => c.json(await casos.estadisticas()));

  registrarRespaldo(app, bd, almacen, 'captacion', { despuesDeRestaurar: () => cache.limpiar() });

  iniciarServidor(app, NOMBRE);
}
