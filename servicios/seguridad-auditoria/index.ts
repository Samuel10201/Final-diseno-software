// Microservicio Seguridad y auditoría: composición (adaptadores -> casos de uso -> HTTP y bus).
import { crearBd, migrar } from '../compartido/bd.ts';
import { crearBus } from '../compartido/bus-eventos.ts';
import { crearAlmacen } from '../compartido/almacen.ts';
import { registrarRespaldo } from '../compartido/respaldo.ts';
import { actorDe, crearApp, cuerpo, iniciarServidor } from '../compartido/http.ts';
import type { Rol } from '../compartido/nucleo.ts';
import { crearAdaptadores, crearAdaptadoresPlataforma } from './adaptadores-salida.ts';
import { crearCasosPlataforma } from './casos-plataforma.ts';
import { crearCasosSeguridad } from './casos-uso.ts';
import { nuevoUsuario } from './dominio.ts';

const NOMBRE = 'seguridad-auditoria';

// Personal del banco de la demostración (clave de todos: demo123); el id es la posición (1..9).
// Los usuarios cliente se crean al sembrar los clientes, porque necesitan el id que asigna Clientes.
const PERSONAL: [string, string, Rol, number | null, string | null, number][] = [
  ['asesor.luis', 'Luis Fernando Ortega', 'asesor', 1, 'Barranquilla', 0],
  ['cajero.marta', 'Marta Lucía Herrera', 'cajero', 1, 'Barranquilla', 0],
  ['analista.jorge', 'Jorge Iván Restrepo', 'analista', 2, 'Bogotá', 50_000_000],
  ['gerente.paula', 'Paula Andrea Castro', 'gerente', 1, 'Barranquilla', 300_000_000],
  ['director.felipe', 'Felipe Montoya', 'director_fin', null, 'Bogotá', 0],
  ['riesgos.carla', 'Carla Méndez', 'oficial_riesgos', null, 'Bogotá', 0],
  ['seguridad.diego', 'Diego Salazar', 'oficial_seguridad', null, 'Bogotá', 0],
  ['auditor.sofia', 'Sofía Navarro', 'auditor', null, 'Bogotá', 0],
  ['admin.ti', 'Andrés Rojas', 'admin_ti', null, 'Bogotá', 0],
];

export async function iniciar(): Promise<void> {
  const bd = crearBd(NOMBRE);
  const bus = crearBus(bd, NOMBRE);
  const ad = crearAdaptadores(bd);
  const almacen = crearAlmacen(bd);
  await bus.preparar();
  await almacen.preparar();
  await migrar(bd, ad.ddl);

  const casos = crearCasosSeguridad({ ...ad, publicar: (t, d, a) => bus.publicar(t, d, a) });
  const plataforma = crearCasosPlataforma({ ...crearAdaptadoresPlataforma(bd, almacen), publicar: (t, d, a) => bus.publicar(t, d, a) });

  if ((await ad.contarUsuarios()) === 0) {
    for (const [i, [login, nombre, rol, oficina, ciudad, atribucion]] of PERSONAL.entries()) {
      await ad.usuarios.guardar(nuevoUsuario({
        id_usuario: i + 1, usuario: login, nombre, rol, clave: 'demo123', id_oficina: oficina, ciudad, monto_atribucion: atribucion,
      }));
    }
  }

  // ---- adaptador de entrada: consumidor de eventos (todo evento queda auditado)
  bus.suscribir('auditoria', '*', (e) => casos.registrarEvento(e));

  // ---- adaptador de entrada: HTTP
  const app = crearApp(NOMBRE);
  const ip = (c: { req: { header: (k: string) => string | undefined } }) => c.req.header('x-ip') ?? null;
  app.post('/login', async (c) => {
    const { usuario, clave } = await cuerpo(c);
    return c.json(await casos.iniciarSesion(usuario, clave, ip(c)));
  });
  app.post('/login/mfa', async (c) => {
    const { id_desafio, codigo } = await cuerpo(c);
    return c.json(await casos.verificarMfa(id_desafio, codigo, ip(c)));
  });
  app.get('/usuarios', async (c) => c.json(await casos.listarUsuarios(actorDe(c))));
  app.post('/usuarios', async (c) => c.json(await casos.crearUsuario(actorDe(c), await cuerpo(c)), 201));
  app.patch('/usuarios/:id', async (c) =>
    c.json(await casos.cambiarEstado(actorDe(c), Number(c.req.param('id')), (await cuerpo(c)).estado)));
  app.get('/auditoria', async (c) => c.json(await casos.consultarAuditoria(actorDe(c), {
    recurso: c.req.query('recurso'), usuario: c.req.query('usuario'), limite: Number(c.req.query('limite') ?? 200),
  })));
  app.get('/auditoria/verificar', async (c) => c.json(await casos.verificarIntegridad(actorDe(c))));

  app.get('/respaldos', async (c) => c.json(await plataforma.respaldos(actorDe(c))));
  app.post('/respaldos', async (c) => c.json(await plataforma.respaldar(actorDe(c)), 201));
  app.post('/respaldos/:id/restauracion', async (c) => c.json(await plataforma.restaurar(actorDe(c), c.req.param('id'))));
  app.get('/plataforma/bus', async (c) => c.json(await plataforma.estadoBus(actorDe(c))));

  // El registro de auditoría se respalda pero no se restaura: es inmutable y solo crece.
  registrarRespaldo(app, bd, almacen, 'seguridad', { noRestaurar: ['registro_auditoria'] });

  iniciarServidor(app, NOMBRE);
}
