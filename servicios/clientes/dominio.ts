// Capa de entidades de Clientes (CRM): Cliente, VinculacionKYC, ExpedienteDigital, DocumentoExpediente.
import { ErrorNegocio } from '../compartido/http.ts';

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
