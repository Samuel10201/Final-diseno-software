// Capa de entidades de Clientes (CRM): Cliente, VinculacionKYC, ExpedienteDigital, DocumentoExpediente.
import { ErrorNegocio } from '../compartido/nucleo.ts';

export const CIUDADES = ['Barranquilla', 'Bogotá', 'Medellín', 'Cali', 'Cartagena'];

export type TipoCliente = 'persona' | 'empresa';

export const SEGMENTOS: Record<TipoCliente, string[]> = {
  persona: ['masivo', 'preferencial'],
  empresa: ['pyme', 'corporativo'],
};

export type Cliente = {
  id_cliente: number;
  tipo: TipoCliente;
  documento: string;
  nombre_razon_social: string;
  ciudad: string;
  segmento: string;
  fecha_registro: string;
};

export type DatosCliente = Omit<Cliente, 'id_cliente' | 'fecha_registro'>;

export function validarCliente(d: Partial<DatosCliente>): DatosCliente {
  const tipo = d.tipo;
  if (tipo !== 'persona' && tipo !== 'empresa') throw new ErrorNegocio('El tipo debe ser "persona" o "empresa"');
  const documento = String(d.documento ?? '').replace(/\D/g, '');
  const largo = tipo === 'persona' ? [6, 12] : [9, 10];
  if (documento.length < largo[0] || documento.length > largo[1]) {
    throw new ErrorNegocio(tipo === 'persona' ? 'La cédula debe tener de 6 a 12 dígitos' : 'El NIT debe tener 9 o 10 dígitos');
  }
  const nombre = (d.nombre_razon_social ?? '').trim();
  if (nombre.length < 3) throw new ErrorNegocio('El nombre o razón social es obligatorio');
  if (!CIUDADES.includes(d.ciudad ?? '')) throw new ErrorNegocio(`La ciudad debe ser una de: ${CIUDADES.join(', ')}`);
  const segmento = d.segmento ?? SEGMENTOS[tipo][0];
  if (!SEGMENTOS[tipo].includes(segmento)) throw new ErrorNegocio(`Segmento inválido para ${tipo}: ${SEGMENTOS[tipo].join(', ')}`);
  return { tipo, documento, nombre_razon_social: nombre, ciudad: d.ciudad!, segmento };
}

// ---------------------------------------------------------------- KYC / SARLAFT
export type ResultadoKyc = 'aprobado' | 'rechazado';
export type NivelSarlaft = 'bajo' | 'medio' | 'alto';

export type VerificacionKyc = {
  documento_verificado: boolean;
  origen_fondos: string;
  pep: boolean; // persona expuesta políticamente
  ingresos_mensuales: number;
};

/** Documentos de la lista restrictiva simulada (en producción: consulta a listas SARLAFT/OFAC). */
export const LISTA_RESTRICTIVA = ['99999999', '900000001'];

export function evaluarKyc(cliente: Cliente, v: VerificacionKyc): { resultado: ResultadoKyc; nivel: NivelSarlaft; motivo: string } {
  if (LISTA_RESTRICTIVA.includes(cliente.documento)) {
    return { resultado: 'rechazado', nivel: 'alto', motivo: 'Documento en lista restrictiva' };
  }
  if (!v.documento_verificado) return { resultado: 'rechazado', nivel: 'alto', motivo: 'Documento de identidad no verificado' };
  if (!v.origen_fondos?.trim()) return { resultado: 'rechazado', nivel: 'alto', motivo: 'Falta declarar el origen de los fondos' };
  if (v.pep) return { resultado: 'aprobado', nivel: 'alto', motivo: 'PEP: requiere monitoreo reforzado' };
  if (cliente.tipo === 'empresa' || Number(v.ingresos_mensuales) > 50_000_000) {
    return { resultado: 'aprobado', nivel: 'medio', motivo: 'Debida diligencia estándar' };
  }
  return { resultado: 'aprobado', nivel: 'bajo', motivo: 'Debida diligencia simplificada' };
}

export const TIPOS_DOCUMENTO = ['cedula', 'rut', 'camara_comercio', 'certificado_ingresos', 'declaracion_renta', 'otro'];

// ---------------------------------------------------------------- notificaciones al cliente
export type CanalNotificacion = 'sms' | 'correo';
export type Notificacion = { id_cliente: number; canal: CanalNotificacion; asunto: string; mensaje: string };

const $ = (v: number) => `$${Number(v).toLocaleString('es-CO')}`;

const AVISOS_TRANSACCION: Record<string, { lado: 'origen' | 'destino'; canal: CanalNotificacion; asunto: string; texto: (v: string, d: any) => string }[]> = {
  deposito: [{ lado: 'destino', canal: 'correo', asunto: 'Depósito recibido', texto: (v) => `Se depositaron ${v} en su cuenta.` }],
  retiro: [{ lado: 'origen', canal: 'sms', asunto: 'Retiro en oficina', texto: (v) => `Se retiraron ${v} de su cuenta en oficina.` }],
  transferencia: [
    { lado: 'origen', canal: 'sms', asunto: 'Transferencia enviada', texto: (v) => `Transfirió ${v} desde su cuenta.` },
    { lado: 'destino', canal: 'correo', asunto: 'Transferencia recibida', texto: (v) => `Recibió una transferencia por ${v}.` },
  ],
  pago_recaudo: [{ lado: 'origen', canal: 'correo', asunto: 'Pago realizado', texto: (v, d) => `Pagó ${v} a ${String(d.convenio ?? 'un convenio').replace(/\.$/, '')}.` }],
  desembolso: [{ lado: 'destino', canal: 'sms', asunto: 'Crédito desembolsado', texto: (v) => `Desembolsamos ${v} de su crédito en su cuenta.` }],
  pago_cuota: [{ lado: 'origen', canal: 'correo', asunto: 'Cuota pagada', texto: (v, d) => `Pagó ${v} de la cuota ${d.detalle?.numero_cuota ?? ''} de su crédito.` }],
  constitucion_cdt: [{ lado: 'origen', canal: 'correo', asunto: 'CDT constituido', texto: (v) => `Constituyó un CDT por ${v}.` }],
  redencion_cdt: [{ lado: 'destino', canal: 'correo', asunto: 'CDT redimido', texto: (v) => `Abonamos ${v} de su CDT en su cuenta.` }],
  abono_intereses: [{ lado: 'destino', canal: 'correo', asunto: 'Intereses abonados', texto: (v, d) => `Abonamos ${v} de intereses del periodo ${d.detalle?.periodo ?? ''}.` }],
};

/** Qué avisar, a quién y por qué medio ante cada evento de dominio (en producción: Amazon SNS para SMS y SES para correo). */
export function notificacionesDe(tipo: string, d: any): Notificacion[] {
  switch (tipo) {
    case 'transaccion.registrada':
      return (AVISOS_TRANSACCION[d.tipo] ?? [])
        .map((a) => ({ a, id: a.lado === 'origen' ? d.id_cliente_origen : d.id_cliente_destino }))
        .filter((x) => x.id)
        .map(({ a, id }) => ({ id_cliente: id, canal: a.canal, asunto: a.asunto, mensaje: `${a.texto($(d.valor), d)} Transacción #${d.id_transaccion}.` }));
    case 'alerta_fraude.generada':
      return [{ id_cliente: d.id_cliente, canal: 'sms', asunto: 'Operación inusual',
        mensaje: `Detectamos una operación inusual (transacción #${d.id_transaccion}). Si no la reconoce, comuníquese con el banco.` }];
    case 'cliente.vinculado':
      return [{ id_cliente: d.id_cliente, canal: 'correo', asunto: 'Bienvenido', mensaje: 'Su vinculación fue aprobada: ya puede abrir productos.' }];
    case 'credito.aprobado':
      return [{ id_cliente: d.id_cliente, canal: 'correo', asunto: 'Crédito aprobado', mensaje: `Su crédito por ${$(d.monto)} fue aprobado y está pendiente de desembolso.` }];
    case 'solicitud_credito.rechazada':
      return [{ id_cliente: d.id_cliente, canal: 'correo', asunto: 'Solicitud de crédito', mensaje: `Su solicitud #${d.id_solicitud} no fue aprobada.` }];
    case 'cobranza.recordatorio':
      return [{ id_cliente: d.id_cliente, canal: 'sms', asunto: 'Recordatorio de pago',
        mensaje: `Su crédito ${d.numero} tiene ${d.dias_mora} días de mora (${d.cuotas_vencidas} cuotas vencidas). Póngase al día para evitar el cobro prejurídico.` }];
    default:
      return [];
  }
}

export const EVENTOS_NOTIFICADOS = ['transaccion.registrada', 'alerta_fraude.generada', 'cliente.vinculado', 'credito.aprobado',
  'solicitud_credito.rechazada', 'cobranza.recordatorio'];
