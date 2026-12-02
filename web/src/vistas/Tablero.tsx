// Tablero de BI: indicadores de todos los dominios a partir de las estadísticas de cada microservicio.
import { api, useCarga } from '../api.ts';
import { Aviso, Barras, Cifra, Estado, Tarjeta, etiqueta, pesos } from '../ui.tsx';

const millones = (v: number) => `$${(v / 1_000_000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M`;

export default function Tablero() {
  const r = useCarga<any>(() => api('/bi/resumen'));
  const d = r.datos;
  if (!d) return <><Aviso mensaje={r.error} /><p className="tenue">Cargando…</p></>;

  const cap = d.captacion ?? {};
  const saldoCuentas = (cap.cuentas ?? []).reduce((s: number, c: any) => s + c.saldo, 0);
  const captado = saldoCuentas + (cap.cdt?.monto ?? 0);
  const col = d.colocacion ?? {};
  const cartera = (col.por_linea ?? []).reduce((s: number, c: any) => s + c.saldo, 0);
  const clientes = (d.clientes?.por_tipo ?? []).reduce((s: number, c: any) => s + c.cantidad, 0);
  const fin = d['gestion-financiera'] ?? {};
  const transacciones = (d.operaciones?.por_estado ?? []).reduce((s: number, c: any) => s + c.cantidad, 0);
  const errores = Object.entries(d).filter(([, v]: [string, any]) => v?.error);

  return (
    <div className="columna">
      {errores.map(([n, v]: [string, any]) => <Aviso key={n} mensaje={`${n}: ${v.error}`} />)}
      <div className="cifras" style={{ marginBottom: 0 }}>
        <Cifra titulo="Clientes" valor={clientes.toLocaleString('es-CO')} detalle={(d.clientes?.por_tipo ?? []).map((c: any) => `${c.cantidad} ${c.tipo === 'persona' ? 'personas' : 'empresas'}`).join(' · ')} />
        <Cifra titulo="Captaciones" valor={millones(captado)} detalle={`Cuentas ${millones(saldoCuentas)} · CDT ${millones(cap.cdt?.monto ?? 0)}`} />
        <Cifra titulo="Cartera vigente" valor={millones(cartera)} detalle={`En mora > 30 días: ${millones(col.en_mora?.saldo ?? 0)}`} />
        <Cifra titulo="Transacciones" valor={transacciones.toLocaleString('es-CO')} detalle={(d.operaciones?.por_estado ?? []).map((e: any) => `${e.cantidad} ${e.estado}${e.cantidad === 1 ? '' : 's'}`).join(' · ')} />
        <Cifra titulo="Alertas de fraude abiertas" valor={d.riesgos?.abiertas ?? 0} detalle={`${d.riesgos?.total ?? 0} en total`} />
        <Cifra titulo="Encaje" valor={fin.cumple_encaje ? <Estado tipo="ok">Cumple</Estado> : <Estado tipo="error">Déficit</Estado>}
          detalle={`Liquidez ${millones(fin.liquidez ?? 0)} / requerido ${millones(fin.encaje_requerido ?? 0)}`} />
      </div>
      <div className="rejilla">
        <Tarjeta titulo="Saldo captado por ciudad">
          <Barras filas={(cap.por_ciudad ?? []).map((c: any) => ({ nombre: c.ciudad, valor: c.saldo }))} formato={pesos} />
        </Tarjeta>
        <Tarjeta titulo="Valor transado por tipo de operación">
          <Barras filas={(d.operaciones?.por_tipo ?? []).map((t: any) => ({ nombre: etiqueta(t.tipo), valor: t.valor }))} formato={pesos} />
        </Tarjeta>
        <Tarjeta titulo="Cartera por línea de crédito">
          <Barras filas={(col.por_linea ?? []).map((l: any) => ({ nombre: etiqueta(l.linea), valor: l.saldo }))} formato={pesos} />
        </Tarjeta>
        <Tarjeta titulo="Transacciones por canal">
          <Barras filas={(d.operaciones?.por_canal ?? []).map((c: any) => ({ nombre: etiqueta(c.canal), valor: c.cantidad }))} />
        </Tarjeta>
      </div>
    </div>
  );
}
