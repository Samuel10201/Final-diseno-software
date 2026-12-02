// Datos de demostración. Se cargan por la API pública con los usuarios del banco (como lo haría
// cada actor desde su canal), así cada operación pasa por todo el flujo: queda registrada,
// contabilizada, vigilada por Riesgos y auditada. Solo corre si no hay clientes.
import { llamar } from '../compartido/http.ts';

type Token = string;

export async function sembrarDemo(base: string): Promise<void> {
  async function sesion(usuario: string): Promise<Token> {
    const r = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usuario, clave: 'demo123' }),
    });
    const d: any = await r.json();
    if (!r.ok) throw new Error(`login ${usuario}: ${d.error}`);
    // Segundo factor: en la demostración el código vuelve en la respuesta.
    const r2 = await fetch(`${base}/api/auth/mfa`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id_desafio: d.id_desafio, codigo: d.codigo_demo }),
    });
    const d2: any = await r2.json();
    if (!r2.ok) throw new Error(`MFA ${usuario}: ${d2.error}`);
    return d2.token;
  }
  async function api(token: Token, metodo: string, ruta: string, cuerpo?: unknown): Promise<any> {
    const r = await fetch(base + ruta, {
      method: metodo,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-canal': 'web' },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
    const d: any = await r.json();
    if (!r.ok) throw new Error(`${metodo} ${ruta}: ${d.error}`);
    return d;
  }

  const asesor = await sesion('asesor.luis');
  if ((await api(asesor, 'GET', '/api/clientes/clientes')).length > 0) return;
  console.log('[sembrar] cargando los datos de demostración...');

  const seguridad = await sesion('seguridad.diego');
  const cajero = await sesion('cajero.marta');
  const analista = await sesion('analista.jorge');

  // ---- UC-001: clientes en las cinco ciudades, con su vinculación KYC
  const fichas: [object, number, string][] = [
    [{ tipo: 'persona', documento: '1045678901', nombre_razon_social: 'Ana María Rodríguez', ciudad: 'Barranquilla', segmento: 'preferencial' }, 14_000_000, 'Salario y honorarios'],
    [{ tipo: 'persona', documento: '80123456', nombre_razon_social: 'Carlos Andrés Pérez', ciudad: 'Bogotá', segmento: 'masivo' }, 4_500_000, 'Salario'],
    [{ tipo: 'persona', documento: '1020304050', nombre_razon_social: 'Valentina Gómez Ruiz', ciudad: 'Medellín', segmento: 'masivo' }, 3_200_000, 'Salario'],
    [{ tipo: 'empresa', documento: '900123456', nombre_razon_social: 'Logística del Caribe S.A.S.', ciudad: 'Cartagena', segmento: 'corporativo' }, 80_000_000, 'Actividad comercial'],
    [{ tipo: 'empresa', documento: '901234567', nombre_razon_social: 'Café Andino Ltda.', ciudad: 'Cali', segmento: 'pyme' }, 25_000_000, 'Actividad comercial'],
    [{ tipo: 'persona', documento: '99999999', nombre_razon_social: 'Prospecto en lista restrictiva', ciudad: 'Bogotá', segmento: 'masivo' }, 2_000_000, 'No declarado'],
  ];
  const ids: number[] = [];
  for (const [datos, ingresos, origen] of fichas) {
    const c = await api(asesor, 'POST', '/api/clientes/clientes', datos);
    await api(asesor, 'POST', `/api/clientes/clientes/${c.id_cliente}/kyc`, {
      documento_verificado: true, origen_fondos: origen, pep: false, ingresos_mensuales: ingresos,
    });
    ids.push(c.id_cliente);
  }
  const [ana, carlos, valentina, caribe, cafe] = ids;
  await api(asesor, 'POST', `/api/clientes/clientes/${ana}/documentos`, { tipo: 'cedula', nombre: 'cedula-ana-rodriguez.pdf' });
  await api(asesor, 'POST', `/api/clientes/clientes/${caribe}/documentos`, { tipo: 'camara_comercio', nombre: 'camara-comercio-2026.pdf' });

  // ---- UC-015: usuarios de los clientes (portal personal y portal empresarial)
  await api(seguridad, 'POST', '/api/seguridad-auditoria/usuarios', { usuario: 'cliente.ana', nombre: 'Ana María Rodríguez', rol: 'cliente', clave: 'demo123', id_cliente: ana, ciudad: 'Barranquilla' });
  await api(seguridad, 'POST', '/api/seguridad-auditoria/usuarios', { usuario: 'empresa.caribe', nombre: 'Logística del Caribe S.A.S.', rol: 'cliente', clave: 'demo123', id_cliente: caribe, ciudad: 'Cartagena' });

  // ---- UC-002 / UC-003: cuentas
  const abrir = async (id: number, tipo: string) => (await api(asesor, 'POST', '/api/captacion/cuentas', { id_cliente: id, tipo })).id_cuenta;
  const anaAhorro = await abrir(ana, 'ahorro');
  const anaCorriente = await abrir(ana, 'corriente');
  const carlosAhorro = await abrir(carlos, 'ahorro');
  const valeAhorro = await abrir(valentina, 'ahorro');
  const caribeCorriente = await abrir(caribe, 'corriente');
  const cafeCorriente = await abrir(cafe, 'corriente');

  // ---- depósitos y retiros en la oficina (cajero)
  const deposito = (cuenta: number, valor: number) => api(cajero, 'POST', '/api/operaciones/transacciones', { tipo: 'deposito', valor, id_cuenta_destino: cuenta });
  await deposito(anaAhorro, 30_000_000);
  await deposito(anaCorriente, 4_000_000);
  await deposito(carlosAhorro, 6_000_000);
  await deposito(valeAhorro, 2_500_000);
  for (let i = 0; i < 3; i++) await deposito(caribeCorriente, 40_000_000);
  await deposito(cafeCorriente, 35_000_000);
  await api(cajero, 'POST', '/api/operaciones/transacciones', { tipo: 'retiro', valor: 500_000, id_cuenta_origen: carlosAhorro });

  // ---- canal digital de Ana: transferencia alta (dispara alerta de fraude), recaudo y CDT
  const clienteAna = await sesion('cliente.ana');
  await api(clienteAna, 'POST', '/api/operaciones/transacciones', { tipo: 'transferencia', valor: 12_000_000, id_cuenta_origen: anaAhorro, id_cuenta_destino: valeAhorro });
  await api(clienteAna, 'POST', '/api/operaciones/transacciones', { tipo: 'pago_recaudo', valor: 185_000, id_cuenta_origen: anaCorriente, id_convenio: 1, referencia: '7788-2201' });
  await api(clienteAna, 'POST', '/api/captacion/cdts', { id_cuenta_origen: anaAhorro, monto: 5_000_000, plazo_dias: 180 });
  // Solicitud que supera la atribución del analista: queda en la bandeja para la demostración.
  await api(clienteAna, 'POST', '/api/colocacion/solicitudes', { linea: 'vehicular', monto: 60_000_000, plazo_meses: 60, ingresos_mensuales: 14_000_000 });

  // ---- crédito de Carlos desembolsado hace 4 meses con una sola cuota pagada: cartera en mora
  const sCarlos = await api(asesor, 'POST', '/api/colocacion/solicitudes', { id_cliente: carlos, linea: 'libre_inversion', monto: 8_000_000, plazo_meses: 36, ingresos_mensuales: 4_500_000 });
  await api(analista, 'POST', `/api/colocacion/solicitudes/${sCarlos.id_solicitud}/analisis`);
  const dCarlos = await api(analista, 'POST', `/api/colocacion/solicitudes/${sCarlos.id_solicitud}/decision`, { decision: 'aprobar', observacion: 'Cumple políticas' });
  const hace4Meses = new Date();
  hace4Meses.setMonth(hace4Meses.getMonth() - 4);
  await llamar('colocacion', `/creditos/${dCarlos.credito.id_credito}/desembolso`, {
    metodo: 'POST', via: 'sembrar', cuerpo: { id_cuenta_destino: carlosAhorro, fecha_desembolso: hace4Meses.toISOString() },
  });
  await llamar('colocacion', `/creditos/${dCarlos.credito.id_credito}/pagos`, { metodo: 'POST', via: 'sembrar', cuerpo: { id_cuenta_origen: carlosAhorro } });

  // ---- crédito vehicular de Logística del Caribe, al día
  const sCaribe = await api(asesor, 'POST', '/api/colocacion/solicitudes', { id_cliente: caribe, linea: 'vehicular', monto: 45_000_000, plazo_meses: 60, ingresos_mensuales: 80_000_000 });
  await api(analista, 'POST', `/api/colocacion/solicitudes/${sCaribe.id_solicitud}/analisis`);
  const dCaribe = await api(analista, 'POST', `/api/colocacion/solicitudes/${sCaribe.id_solicitud}/decision`, { decision: 'aprobar', observacion: 'Empresa con flujo de caja suficiente' });
  await api(analista, 'POST', `/api/colocacion/creditos/${dCaribe.credito.id_credito}/desembolso`, { id_cuenta_destino: caribeCorriente });

  console.log('[sembrar] datos de demostración listos');
}
