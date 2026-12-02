// Arranque. SERVICIOS decide qué corre en este proceso:
//   - "todos" (por defecto): los 7 microservicios, ingeniería de datos y el gateway, cada uno en su puerto (un solo host).
//   - "captacion" o "gateway" ...: uno solo por contenedor (docker-compose.yml).
import { NOMBRES_SERVICIOS } from './compartido/servicios.ts';
import { asegurarVersionDatos } from './compartido/bd.ts';

const pedido = process.env.SERVICIOS ?? 'todos';
const lista = pedido === 'todos' ? [...NOMBRES_SERVICIOS, 'gateway'] : pedido.split(',').map((s) => s.trim());

await asegurarVersionDatos();

for (const nombre of lista) {
  if (nombre !== 'gateway' && !(NOMBRES_SERVICIOS as string[]).includes(nombre)) {
    console.error(`Servicio desconocido en SERVICIOS: "${nombre}"`);
    process.exit(1);
  }
  const modulo = await import(`./${nombre}/index.ts`);
  await modulo.iniciar();
}
