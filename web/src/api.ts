// Adaptador del canal web hacia el API Gateway: todas las llamadas pasan por /api con el JWT.
import { useCallback, useEffect, useState } from 'react';

export type Rol =
  | 'cliente' | 'asesor' | 'cajero' | 'analista' | 'gerente' | 'director_fin'
  | 'oficial_riesgos' | 'oficial_seguridad' | 'auditor' | 'admin_ti';

export type Usuario = {
  id_usuario: number; usuario: string; nombre: string; rol: Rol; id_cliente: number | null; id_oficina: number | null;
  ciudad: string | null; monto_atribucion: number; permisos: string[];
};

const CLAVE = 'erp-sesion';
const CLAVE_CANAL = 'erp-canal';

/** Canal desde el que opera el cliente: portal web, app móvil o portal empresarial. */
export const canalActual = () => sessionStorage.getItem(CLAVE_CANAL) ?? 'web';

/** El teléfono simulado es un iframe del mismo portal: los cambios de canal y de sesión se avisan a la ventana que lo contiene. */
const avisarPortal = (evento: 'canal-cambiado' | 'sesion-vencida') => window.parent.dispatchEvent(new Event(evento));

export function elegirCanal(canal: string): void {
  sessionStorage.setItem(CLAVE_CANAL, canal);
  avisarPortal('canal-cambiado');
}

export const cerrarSesion = () => { avisarPortal('sesion-vencida'); };

export function sesionGuardada(): { token: string; usuario: Usuario } | null {
  try {
    return JSON.parse(sessionStorage.getItem(CLAVE) ?? 'null');
  } catch {
    return null;
  }
}

export function guardarSesion(s: { token: string; usuario: Usuario } | null): void {
  if (s) sessionStorage.setItem(CLAVE, JSON.stringify(s));
  else sessionStorage.removeItem(CLAVE);
  sessionStorage.removeItem(CLAVE_CANAL); // cada sesión empieza en el portal web
  olvidarNombresClientes();
}

let nombresClientes: Promise<Map<number, string>> | null = null;

/** Descarta los nombres guardados (al cambiar de sesión o al registrar un cliente). */
export function olvidarNombresClientes(): void {
  nombresClientes = null;
}

/**
 * Nombre del cliente a partir de su id, para que el personal vea "Ana María Rodríguez" y no "#1".
 * Se consulta una vez por sesión; si el rol no puede listar clientes, se queda con el id.
 */
export function useNombresClientes(): (id: number) => string {
  const [mapa, setMapa] = useState<Map<number, string>>(new Map());
  useEffect(() => {
    nombresClientes ??= api<any[]>('/clientes/clientes?q=')
      .then((l) => new Map(l.map((c) => [c.id_cliente, c.nombre_razon_social] as [number, string])))
      .catch(() => new Map());
    nombresClientes.then(setMapa);
  }, []);
  return (id) => mapa.get(id) ?? `Cliente #${id}`;
}

export class ErrorApi extends Error {
  estado: number;
  constructor(mensaje: string, estado: number) {
    super(mensaje);
    this.estado = estado;
  }
}

export async function api<T = any>(ruta: string, metodo = 'GET', cuerpo?: unknown): Promise<T> {
  const token = sesionGuardada()?.token;
  let r: Response;
  try {
    r = await fetch('/api' + ruta, {
      method: metodo,
      headers: {
        'content-type': 'application/json',
        'x-canal': canalActual(),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
  } catch {
    throw new ErrorApi('No hay conexión con el servidor', 0);
  }
  const datos = await r.json().catch(() => ({}));
  if (r.status === 401 && token) avisarPortal('sesion-vencida');
  if (!r.ok) throw new ErrorApi(datos.error ?? `Error ${r.status}`, r.status);
  return datos as T;
}

/** Carga datos al montar y cuando cambian las dependencias; expone recargar(). */
export function useCarga<T>(cargar: () => Promise<T>, deps: unknown[] = []) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recargar = useCallback(async () => {
    setCargando(true);
    try {
      setDatos(await cargar());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCargando(false);
    }
  }, deps);
  useEffect(() => {
    recargar();
  }, [recargar]);
  return { datos, error, cargando, recargar };
}

/** Ejecuta una acción (POST/PUT...) y guarda su mensaje de resultado o de error. */
export function useAccion() {
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  async function ejecutar<T>(accion: () => Promise<T>, exito?: (r: T) => string): Promise<T | null> {
    setOcupado(true);
    setMensaje(null);
    try {
      const r = await accion();
      if (exito) setMensaje({ tipo: 'ok', texto: exito(r) });
      return r;
    } catch (e) {
      setMensaje({ tipo: 'error', texto: (e as Error).message });
      return null;
    } finally {
      setOcupado(false);
    }
  }
  return { ocupado, mensaje, ejecutar, limpiar: () => setMensaje(null) };
}
