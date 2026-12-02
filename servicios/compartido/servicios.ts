// Catálogo de microservicios: nombre -> puerto interno.
// Cada servicio corre en su propio puerto; en Docker Compose cada uno va en su contenedor
// y su URL llega por variable de entorno (URL_CAPTACION, URL_GESTION_FINANCIERA, ...).

export const PUERTOS = {
  'seguridad-auditoria': 4001,
  clientes: 4002,
  captacion: 4003,
  colocacion: 4004,
  operaciones: 4005,
  'gestion-financiera': 4006,
  riesgos: 4007,
  // Servicio de ingeniería de datos (Data Lake, Data Warehouse, modelos predictivos): adaptador de salida del diseño.
  'ingenieria-datos': 4008,
} as const;

export type NombreServicio = keyof typeof PUERTOS;

export const NOMBRES_SERVICIOS = Object.keys(PUERTOS) as NombreServicio[];

/** URL base de un microservicio: la variable URL_<NOMBRE> o localhost con su puerto. */
export function urlServicio(nombre: NombreServicio): string {
  const variable = 'URL_' + nombre.toUpperCase().replace(/-/g, '_');
  return process.env[variable] ?? `http://127.0.0.1:${PUERTOS[nombre]}`;
}

export function esServicio(nombre: string): nombre is NombreServicio {
  return nombre in PUERTOS;
}
