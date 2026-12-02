// Componentes de interfaz compartidos por las vistas.
import { Children, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

const moneda = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const pesos = (v: number | null | undefined) => (v === null || v === undefined ? '—' : moneda.format(v));
/** Número con coma decimal: 10.2 → 10,2. */
export const decimal = (v: number) => v.toLocaleString('es-CO');
export const fecha = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
export const fechaHora = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const NOMBRES: Record<string, string> = {
  deposito: 'Depósito', retiro: 'Retiro', transferencia: 'Transferencia', pago_recaudo: 'Pago de recaudo',
  desembolso: 'Desembolso', pago_cuota: 'Pago de cuota', constitucion_cdt: 'Constitución de CDT', redencion_cdt: 'Redención de CDT',
  abono_intereses: 'Abono de intereses', reverso: 'Reverso', libre_inversion: 'Libre inversión',
  monto_alto_digital: 'Monto alto en canal digital', efectivo_alto: 'Efectivo por encima del umbral',
  rafaga_debitos: 'Ráfaga de débitos', diferencia_conciliacion: 'Diferencia en conciliación',
  cedula: 'Cédula', camara_comercio: 'Cámara de comercio', certificado_ingresos: 'Certificado de ingresos',
  declaracion_renta: 'Declaración de renta', sin_asiento: 'Sin asiento', caído: 'Caído', app: 'App móvil',
};
export const etiqueta = (v: string) => NOMBRES[v] ?? v.replace(/_/g, ' ').replace(/^\w/, (l) => l.toUpperCase());

export function Tarjeta(p: { titulo?: string; detalle?: string; accion?: ReactNode; children: ReactNode; ancho?: boolean }) {
  return (
    <section className={'tarjeta' + (p.ancho ? ' ancho' : '')}>
      {(p.titulo || p.accion) && (
        <header className="tarjeta-cab">
          <div>
            {p.titulo && <h2>{p.titulo}</h2>}
            {p.detalle && <p className="tenue">{p.detalle}</p>}
          </div>
          {p.accion}
        </header>
      )}
      {p.children}
    </section>
  );
}

export type Columna<F> = { titulo: string; valor: (f: F) => ReactNode; num?: boolean; nowrap?: boolean; soloAncho?: boolean };

/** Parte una lista en páginas. Devuelve las filas visibles y los controles, que solo aparecen si hay más de una página. */
export function usePaginas<F>(filas: F[] | null | undefined, porPagina = Infinity): { visibles: F[]; paginador: ReactNode } {
  const [pagina, setPagina] = useState(0);
  const total = filas?.length ?? 0;
  if (total <= porPagina) return { visibles: filas ?? [], paginador: null };
  const ultima = Math.ceil(total / porPagina) - 1;
  const actual = Math.min(pagina, ultima); // la lista pudo acortarse al filtrar o recargar
  const desde = actual * porPagina;
  const hasta = Math.min(desde + porPagina, total);
  return {
    visibles: filas!.slice(desde, hasta),
    paginador: (
      <div className="paginador">
        <span className="tenue">{desde + 1}–{hasta} de {total}</span>
        <button type="button" disabled={actual === 0} onClick={() => setPagina(actual - 1)}>Anterior</button>
        <button type="button" disabled={actual === ultima} onClick={() => setPagina(actual + 1)}>Siguiente</button>
      </div>
    ),
  };
}

/**
 * Tabla de datos. En pantallas angostas cada fila se muestra como una ficha con el título de cada columna;
 * con `porPagina` la tabla se pagina, para que una lista larga no estire la fila en la que está;
 * con `lista` conserva las filas y columnas (se desplaza de lado si no cabe) y oculta las marcadas como soloAncho.
 */
export function Tabla<F>(p: { columnas: Columna<F>[]; filas: F[] | null | undefined; vacio?: string; lista?: boolean; porPagina?: number; seleccion?: (f: F) => void; activa?: (f: F) => boolean }) {
  const clase = (c: Columna<F>) => [c.num && 'num', c.nowrap && 'nowrap', c.soloAncho && 'solo-ancho'].filter(Boolean).join(' ');
  const { visibles, paginador } = usePaginas(p.filas, p.porPagina);
  if (!p.filas) return <p className="tenue">Cargando…</p>;
  if (p.filas.length === 0) return <p className="tenue">{p.vacio ?? 'Sin registros'}</p>;
  return (
    <>
    <div className="tabla-marco">
      <table className={p.lista ? 'lista' : 'fichas'}>
        <thead>
          <tr>{p.columnas.map((c) => <th key={c.titulo} className={clase(c)}>{c.titulo}</th>)}</tr>
        </thead>
        <tbody>
          {visibles.map((f, i) => (
            <tr key={i} onClick={p.seleccion ? () => p.seleccion!(f) : undefined}
              className={(p.seleccion ? 'clic ' : '') + (p.activa?.(f) ? 'activa' : '')}>
              {p.columnas.map((c) => <td key={c.titulo} data-titulo={c.titulo} className={clase(c)}>{c.valor(f)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {paginador}
    </>
  );
}

const ICONOS: Record<string, string> = { ok: '✓', alerta: '!', error: '✕', info: 'i', neutro: '•' };

/** Insignia de estado: siempre icono + texto (el color nunca va solo). */
export function Estado({ tipo, children }: { tipo: 'ok' | 'alerta' | 'error' | 'info' | 'neutro'; children: ReactNode }) {
  return <span className={`estado estado-${tipo}`}><span aria-hidden="true">{ICONOS[tipo]}</span>{children}</span>;
}

const TIPO_ESTADO: Record<string, 'ok' | 'alerta' | 'error' | 'info' | 'neutro'> = {
  aprobado: 'ok', aprobada: 'ok', activa: 'ok', activo: 'ok', aplicada: 'ok', vigente: 'ok', pagada: 'ok', cerrada: 'ok', conciliada: 'ok',
  radicada: 'info', analizada: 'info', desembolsada: 'ok', pendiente: 'neutro', constituyendo: 'neutro', cancelado: 'neutro',
  escalada: 'alerta', abierta: 'alerta', sin_asiento: 'alerta',
  rechazado: 'error', rechazada: 'error', bloqueado: 'error', bloqueada: 'error', anulado: 'error', 'caído': 'error', 'con fallas': 'alerta',
};

export function EstadoDe({ valor }: { valor: string }) {
  return <Estado tipo={TIPO_ESTADO[valor] ?? 'neutro'}>{etiqueta(valor)}</Estado>;
}

export function Aviso({ mensaje }: { mensaje: { tipo: 'ok' | 'error'; texto: string } | null | string }) {
  if (!mensaje) return null;
  const m = typeof mensaje === 'string' ? { tipo: 'error' as const, texto: mensaje } : mensaje;
  return <div className={`aviso aviso-${m.tipo}`} role={m.tipo === 'error' ? 'alert' : 'status'}>{m.texto}</div>;
}

export function Campo(p: { etiqueta: string; children: ReactNode; ayuda?: string; error?: boolean }) {
  return (
    <label className="campo">
      <span>{p.etiqueta}</span>
      {p.children}
      {p.ayuda && <small className={p.error ? 'campo-error' : 'tenue'} role={p.error ? 'alert' : undefined}>{p.ayuda}</small>}
    </label>
  );
}

export function Cifra(p: { titulo: string; valor: ReactNode; detalle?: ReactNode }) {
  return (
    <div className="cifra">
      <span className="tenue">{p.titulo}</span>
      <strong>{p.valor}</strong>
      {p.detalle && <small className="tenue">{p.detalle}</small>}
    </div>
  );
}

/** Fila de cifras del mismo tamaño: el número de columnas sale de cuántas hay, para que no quede una suelta. */
export function Cifras({ children }: { children: ReactNode }) {
  return <div className={`cifras cifras-${Children.toArray(children).length}`}>{children}</div>;
}

export function Pestanas<T extends string>(p: { opciones: [T, string][]; activa: T; cambiar: (t: T) => void }) {
  return (
    <nav className="pestanas" role="tablist">
      {p.opciones.map(([id, texto]) => (
        <button key={id} role="tab" aria-selected={p.activa === id} className={p.activa === id ? 'activa' : ''} onClick={() => p.cambiar(id)}>
          {texto}
        </button>
      ))}
    </nav>
  );
}

/** Barras horizontales de una sola serie (magnitud): un tono, valor visible y detalle al pasar el cursor. */
export function Barras(p: { filas: { nombre: string; valor: number }[]; formato?: (v: number) => string }) {
  const max = Math.max(1, ...p.filas.map((f) => f.valor));
  const fmt = p.formato ?? ((v: number) => v.toLocaleString('es-CO'));
  if (p.filas.length === 0) return <p className="tenue">Sin datos</p>;
  return (
    <ul className="barras">
      {p.filas.map((f) => (
        <li key={f.nombre} title={`${f.nombre}: ${fmt(f.valor)}`}>
          <span className="barra-nombre">{f.nombre}</span>
          <span className="barra-pista"><span className="barra" style={{ width: `${(f.valor / max) * 100}%` }} /></span>
          <span className="barra-valor">{fmt(f.valor)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Cantidad con su sustantivo en singular o plural: 1 cuenta, 2 cuentas. */
export const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Valor escrito en un campo numérico, leído en pesos para que se vea si sobra o falta un cero. */
export const enPesos = (v: string) => (v && Number(v) > 0 ? `Son ${pesos(Number(v))}` : undefined);

/** Nombre de una cuenta como lo muestra la banca en línea: tipo y últimos cuatro dígitos. */
export const nombreCuenta = (c: { tipo: string; numero: string }) =>
  `${c.tipo === 'ahorro' ? 'Ahorros' : c.tipo === 'corriente' ? 'Corriente' : etiqueta(c.tipo)} •••• ${c.numero.slice(-4)}`;

export type PedidoConfirmacion = {
  titulo: string;
  filas?: [string, ReactNode][];
  nota?: ReactNode;
  boton: string;
  peligro?: boolean;
};

/**
 * Paso de confirmación para las operaciones que mueven dinero o no se pueden deshacer: muestra el resumen
 * y espera la decisión. Devuelve [confirmar(pedido) → Promise<boolean>, diálogo que la vista debe pintar].
 */
export function useConfirmar(): [(p: PedidoConfirmacion) => Promise<boolean>, ReactNode] {
  const [pedido, setPedido] = useState<PedidoConfirmacion | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const confirmar = (p: PedidoConfirmacion) => new Promise<boolean>((r) => { resolver.current = r; setPedido(p); });
  const cerrar = (ok: boolean) => { resolver.current?.(ok); resolver.current = null; setPedido(null); };
  return [confirmar, pedido && <Dialogo pedido={pedido} cerrar={cerrar} />];
}

function Dialogo({ pedido, cerrar }: { pedido: PedidoConfirmacion; cerrar: (ok: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="dialogo" onCancel={(e) => { e.preventDefault(); cerrar(false); }} aria-labelledby="dialogo-titulo">
      <h2 id="dialogo-titulo">{pedido.titulo}</h2>
      {pedido.filas && (
        <dl className="resumen">
          {pedido.filas.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      )}
      {pedido.nota && <p className="tenue">{pedido.nota}</p>}
      <div className="acciones dialogo-acciones">
        <button type="button" onClick={() => cerrar(false)}>Cancelar</button>
        <button type="button" autoFocus className={pedido.peligro ? 'primario peligro-lleno' : 'primario'} onClick={() => cerrar(true)}>{pedido.boton}</button>
      </div>
    </dialog>
  );
}

/** Etapas de un trámite (p. ej. una solicitud de crédito): las cumplidas, la actual y, si se detuvo, dónde. */
export function Progreso(p: { pasos: string[]; actual: number; detenido?: string }) {
  return (
    <ol className="progreso">
      {p.pasos.map((paso, i) => {
        const fallo = p.detenido && i === p.actual;
        const clase = fallo ? 'fallo' : i < p.actual || (i === p.actual && i === p.pasos.length - 1) ? 'hecho' : i === p.actual ? 'actual' : '';
        return (
          <li key={paso} className={clase} aria-current={i === p.actual ? 'step' : undefined}>
            <span className="progreso-punto" aria-hidden="true">{fallo ? '✕' : clase === 'hecho' ? '✓' : i + 1}</span>
            <span>{fallo ? p.detenido : paso}</span>
          </li>
        );
      })}
    </ol>
  );
}

const TRAZOS: Record<string, string> = {
  productos: 'M3 7h15a3 3 0 0 1 3 3v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7zm0 0 1.5-3h12L18 7M16 14h2',
  clientes: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 10v-1a6 6 0 0 1 12 0v1m3-10a3 3 0 1 0 0-6m2 16v-1a5 5 0 0 0-3-4.6',
  caja: 'M2 7h20v12H2zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 10v.01M18 16v.01',
  creditos: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4',
  finanzas: 'M4 20V10m6 10V4m6 16v-7m6 7H2',
  riesgos: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zM12 8v5m0 3v.01',
  auditoria: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm11 4-6-6M7 10h6',
  usuarios: 'M15 7a4 4 0 1 1-3.9 4.9L3 20v-3h3v-3h3l2.1-2.1A4 4 0 0 1 15 7zm1 3v.01',
  tablero: 'M3 3v18h18M7 15l4-4 3 3 6-6',
  plataforma: 'M7 18a5 5 0 0 1-.6-10A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z',
  ahorro: 'M19 10c.7 0 2 .5 2 2v2h-2l-1.5 3H15v2h-3v-2H9v2H6v-2.5A6 6 0 0 1 4 12c0-3.3 3.1-6 7-6h1.5c1.3-1.3 3-2 4.5-2v3c1 .8 1.6 1.9 2 3zM15 11v.01',
  corriente: 'M2 6h20v13H2zM2 10h20M6 15h4',
  entra: 'M12 4v16m0 0-6-6m6 6 6-6',
  sale: 'M12 20V4m0 0-6 6m6-6 6 6',
  transferir: 'M4 8h16m0 0-4-4m4 4-4 4M20 16H4m0 0 4-4m-4 4 4 4',
  pagar: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6',
  cdt: 'M12 3v18M17 7.5C17 5.6 14.8 5 12 5S7 5.8 7 8s2.2 3 5 3.5 5 1.3 5 3.5-2.2 3-5 3-5-.8-5-2.5',
  solicitar: 'M12 5v14M5 12h14',
  inicio: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  avisos: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  web: 'M3 4h18v12H3zM8 20h8M12 16v4',
  app: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18.5h2',
  empresarial: 'M4 21V4h10v17M14 9h6v12M2 21h20M8 8h2M8 12h2M8 16h2',
  sol: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  luna: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  salir: 'M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4M15 8l4 4-4 4M19 12H9',
};

/** Icono de trazo (24 × 24) que acompaña siempre a un texto: nunca reemplaza la etiqueta. */
export function Icono({ nombre }: { nombre: keyof typeof TRAZOS | string }) {
  return (
    <svg className="icono" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={TRAZOS[nombre] ?? ''} />
    </svg>
  );
}

const PASOS_SOLICITUD = ['Radicada', 'En análisis', 'Aprobada', 'Desembolsada'];
const PASO_DE: Record<string, number> = { radicada: 0, analizada: 1, escalada: 1, aprobada: 2, desembolsada: 3, rechazada: 2 };

/** Etapas de una solicitud de crédito, de la radicación al desembolso. */
export function ProgresoSolicitud({ estado }: { estado: string }) {
  return <Progreso pasos={PASOS_SOLICITUD} actual={PASO_DE[estado] ?? 0} detenido={estado === 'rechazada' ? 'Rechazada' : undefined} />;
}

const NOMBRE_ROL: Record<string, string> = {
  cliente: 'Cliente', asesor: 'Asesor comercial', cajero: 'Cajero', analista: 'Analista de crédito', gerente: 'Gerente de oficina',
  director_fin: 'Director financiero', oficial_riesgos: 'Oficial de riesgos', oficial_seguridad: 'Oficial de seguridad',
  auditor: 'Auditor interno', admin_ti: 'Administrador de TI',
};

/** Nombre del cargo para mostrar (oficial_riesgos → Oficial de riesgos). */
export const nombreRol = (rol: string) => NOMBRE_ROL[rol] ?? etiqueta(rol);

const EVENTOS: Record<string, string> = {
  'sesion.iniciada': 'Inicio de sesión', 'usuario.creado': 'Usuario creado', 'usuario.bloqueado': 'Usuario bloqueado',
  'usuario.desbloqueado': 'Usuario desbloqueado', 'cliente.registrado': 'Cliente registrado', 'cliente.vinculado': 'Vinculación KYC aprobada',
  'cliente.kyc_rechazado': 'Vinculación KYC rechazada', 'cliente.actualizado': 'Cliente actualizado',
  'expediente.documento_agregado': 'Documento al expediente', 'cuenta.abierta': 'Cuenta abierta', 'cdt.constituido': 'CDT constituido', 'cdt.redimido': 'CDT redimido',
  'transaccion.registrada': 'Transacción registrada', 'transaccion.rechazada': 'Transacción rechazada',
  'solicitud_credito.radicada': 'Solicitud de crédito radicada', 'solicitud_credito.escalada': 'Solicitud escalada',
  'solicitud_credito.rechazada': 'Solicitud rechazada', 'credito.aprobado': 'Crédito aprobado', 'credito.desembolsado': 'Crédito desembolsado',
  'cuota.pagada': 'Cuota pagada', 'cobranza.recordatorio': 'Recordatorio de cobranza', 'alerta_fraude.generada': 'Alerta de fraude generada',
  'alerta_fraude.cerrada': 'Alerta de fraude cerrada', 'conciliacion.cuadrada': 'Conciliación cuadrada',
  'conciliacion.con_diferencias': 'Conciliación con diferencias', 'canal.actualizado': 'Canal actualizado',
  'respaldo.creado': 'Respaldo creado', 'respaldo.restaurado': 'Respaldo restaurado',
};

/** Nombre legible de un evento de dominio (transaccion.registrada → Transacción registrada). */
export const nombreEvento = (tipo: string) => EVENTOS[tipo] ?? tipo;

/** Los eventos de acceso y de plataforma no describen el negocio del banco: se muestran aparte. */
export const esEventoDeNegocio = (tipo: string) => !['sesion', 'usuario', 'respaldo', 'canal'].includes(tipo.split('.')[0]);
