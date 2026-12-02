// Adaptadores de salida de Riesgos: colecciones NoSQL (DynamoDB en el diseño) y cliente REST hacia Clientes.
import type { Bd } from '../compartido/bd.ts';
import { crearColeccion } from '../compartido/documentos.ts';
import { llamar } from '../compartido/http.ts';
import type { RepositorioRiesgos, ServicioClientes } from './casos-uso.ts';
import type { AlertaFraude, Calificacion } from './dominio.ts';

const ESQUEMA = 'riesgos';

export function crearAdaptadores(bd: Bd) {
  const alertas = crearColeccion(bd, ESQUEMA, 'alerta_fraude');           // pk: id_cliente · sk: fecha#id_alerta
  const calificaciones = crearColeccion(bd, ESQUEMA, 'calificacion_riesgo'); // pk: id_cliente · sk: fecha
  const operacional = crearColeccion(bd, ESQUEMA, 'evento_riesgo_operacional'); // pk: tipo · sk: fecha#id

  const ddl = `CREATE SCHEMA IF NOT EXISTS ${ESQUEMA}; ${alertas.ddl} ${calificaciones.ddl} ${operacional.ddl}`;

  const repo: RepositorioRiesgos = {
    guardarAlerta: (a) => alertas.poner(String(a.id_cliente), `${a.fecha}#${a.id_alerta}`, a),
    alertas: (filtro) => alertas.escanear<AlertaFraude>(filtro),
    alerta: async (idCliente, idAlerta) =>
      (await alertas.consultar<AlertaFraude>(String(idCliente))).find((a) => a.id_alerta === idAlerta) ?? null,
    guardarCalificacion: (c) => calificaciones.poner(String(c.id_cliente), c.fecha, c),
    calificaciones: (idCliente) => calificaciones.consultar<Calificacion>(String(idCliente)),
    guardarEventoOperacional: (e) => operacional.poner(e.tipo, `${e.fecha}#${e.id}`, e),
    eventosOperacionales: () => operacional.escanear({}),
  };

  const clientes: ServicioClientes = {
    documento: async (id) => (await llamar('clientes', `/interno/clientes/${id}/habilitacion`, { via: 'riesgos' })).documento,
  };

  return { ddl, repo, clientes };
}
