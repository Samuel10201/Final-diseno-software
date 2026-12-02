// Componentes de interfaz compartidos por las vistas.
import type { ReactNode } from 'react';

const moneda = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const pesos = (v: number | null | undefined) => (v === null || v === undefined ? '—' : moneda.format(v));
export const fecha = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
export const fechaHora = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const NOMBRES: Record<string, string> = {
  deposito: 'Depósito', retiro: 'Retiro', transferencia: 'Transferencia', pago_recaudo: 'Pago de recaudo',
  desembolso: 'Desembolso', pago_cuota: 'Pago de cuota', constitucion_cdt: 'Constitución de CDT',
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

export type Columna<F> = { titulo: string; valor: (f: F) => ReactNode; num?: boolean };

export function Tabla<F>(p: { columnas: Columna<F>[]; filas: F[] | null | undefined; vacio?: string; seleccion?: (f: F) => void; activa?: (f: F) => boolean }) {
  if (!p.filas) return <p className="tenue">Cargando…</p>;
  if (p.filas.length === 0) return <p className="tenue">{p.vacio ?? 'Sin registros'}</p>;
  return (
    <div className="tabla-marco">
      <table>
        <thead>
          <tr>{p.columnas.map((c) => <th key={c.titulo} className={c.num ? 'num' : ''}>{c.titulo}</th>)}</tr>
        </thead>
        <tbody>
          {p.filas.map((f, i) => (
            <tr key={i} onClick={p.seleccion ? () => p.seleccion!(f) : undefined}
              className={(p.seleccion ? 'clic ' : '') + (p.activa?.(f) ? 'activa' : '')}>
              {p.columnas.map((c) => <td key={c.titulo} className={c.num ? 'num' : ''}>{c.valor(f)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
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

export function Campo(p: { etiqueta: string; children: ReactNode; ayuda?: string }) {
  return (
    <label className="campo">
      <span>{p.etiqueta}</span>
      {p.children}
      {p.ayuda && <small className="tenue">{p.ayuda}</small>}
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
