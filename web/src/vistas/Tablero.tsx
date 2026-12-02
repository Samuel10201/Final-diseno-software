// Tablero de BI: indicadores de todos los dominios a partir de las estadísticas de cada microservicio.
import { useState } from 'react';
import { api, useCarga } from '../api.ts';
import { Aviso, Barras, Cifra, Cifras, Estado, Pestanas, Tabla, Tarjeta, cuantos, esEventoDeNegocio, etiqueta, fecha, nombreEvento, pesos } from '../ui.tsx';

const millones = (v: number) => `$${(v / 1_000_000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M`;

export default function Tablero() {
  const [p, setP] = useState<'indicadores' | 'datos' | 'modelo'>('indicadores');
  return (
    <>
      <Pestanas activa={p} cambiar={setP} opciones={[['indicadores', 'Indicadores'], ['datos', 'Data Lake y Data Warehouse'], ['modelo', 'Modelo predictivo']]} />
      {p === 'indicadores' && <Indicadores />}
      {p === 'datos' && <Datos />}
      {p === 'modelo' && <Modelo />}
    </>
  );
}

function Indicadores() {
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
      <Cifras>
        <Cifra titulo="Clientes" valor={clientes.toLocaleString('es-CO')} detalle={(d.clientes?.por_tipo ?? []).map((c: any) => `${c.cantidad} ${c.tipo === 'persona' ? 'personas' : 'empresas'}`).join(' · ')} />
        <Cifra titulo="Captaciones" valor={millones(captado)} detalle={`Cuentas ${millones(saldoCuentas)} · CDT ${millones(cap.cdt?.monto ?? 0)}`} />
        <Cifra titulo="Cartera vigente" valor={millones(cartera)} detalle={`En mora > 30 días: ${millones(col.en_mora?.saldo ?? 0)}`} />
        <Cifra titulo="Transacciones" valor={transacciones.toLocaleString('es-CO')} detalle={(d.operaciones?.por_estado ?? []).map((e: any) => `${e.cantidad} ${e.estado}${e.cantidad === 1 ? '' : 's'}`).join(' · ')} />
        <Cifra titulo="Alertas de fraude abiertas" valor={d.riesgos?.abiertas ?? 0} detalle={`${d.riesgos?.total ?? 0} en total`} />
        <Cifra titulo="Encaje" valor={fin.cumple_encaje ? <Estado tipo="ok">Cumple</Estado> : <Estado tipo="error">Déficit</Estado>}
          detalle={`Liquidez ${millones(fin.liquidez ?? 0)} / requerido ${millones(fin.encaje_requerido ?? 0)}`} />
      </Cifras>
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

/** Data Lake (zona cruda en el almacenamiento de objetos) y Data Warehouse (esquema estrella). */
function Datos() {
  const lago = useCarga<any>(() => api('/ingenieria-datos/data-lake'));
  const dw = useCarga<any>(() => api('/ingenieria-datos/warehouse'));
  const [objeto, setObjeto] = useState<{ clave: string; contenido: unknown } | null>(null);
  const l = lago.datos;
  const tipos: { tipo: string; objetos: number }[] = l?.por_tipo ?? [];
  const negocio = tipos.filter((t) => esEventoDeNegocio(t.tipo));
  const plataforma = tipos.filter((t) => !esEventoDeNegocio(t.tipo));
  const barras = (lista: typeof tipos) => lista.map((t) => ({ nombre: nombreEvento(t.tipo), valor: t.objetos }));
  const suma = (lista: typeof tipos) => cuantos(lista.reduce((s, t) => s + t.objetos, 0), 'evento', 'eventos');
  return (
    <div className="columna">
      <Aviso mensaje={lago.error ?? dw.error} />
      <Cifras>
        <Cifra titulo="Objetos en el Data Lake" valor={l?.objetos ?? '—'} detalle={l ? `${Math.round(l.bytes / 1024)} KB en ${l.bucket}` : ''} />
        <Cifra titulo="Particiones por fecha" valor={l?.particiones_fecha.length ?? '—'} />
        <Cifra titulo="Hechos de transacción (DW)" valor={dw.datos?.resumen.hechos_transaccion ?? '—'} />
        <Cifra titulo="Hechos de crédito (DW)" valor={dw.datos?.resumen.hechos_credito ?? '—'} />
      </Cifras>
      <div className="rejilla rejilla-lago">
        <Tarjeta titulo="Zona cruda: eventos del negocio" detalle="Cada evento del bus se guarda tal cual en crudo/eventos/fecha=…/tipo=…/"
          accion={l && <span className="tenue nowrap">{suma(negocio)}</span>}>
          {l ? <Barras filas={barras(negocio)} /> : <p className="tenue">Cargando…</p>}
          {plataforma.length > 0 && (
            <details className="plegable">
              <summary>Seguridad y plataforma <span className="tenue">· {suma(plataforma)}</span></summary>
              <Barras filas={barras(plataforma)} />
            </details>
          )}
        </Tarjeta>
        <Tarjeta titulo="Objetos más recientes" detalle="Seleccione uno para ver su contenido">
          <Tabla filas={l?.recientes} seleccion={async (o: any) => setObjeto({ clave: o.clave, contenido: await api(`/ingenieria-datos/data-lake/objeto?clave=${encodeURIComponent(o.clave)}`) })}
            activa={(o: any) => o.clave === objeto?.clave} columnas={[
              { titulo: 'Objeto', valor: (o: any) => {
                const [carpeta, archivo] = o.clave.split('/').slice(-2);
                const tipo = carpeta.replace('tipo=', '');
                return <>{nombreEvento(tipo)}<span className="secundario hash" title={o.clave}>{tipo}/{archivo}</span></>;
              } },
              { titulo: 'Bytes', num: true, valor: (o: any) => o.bytes },
            ]} />
        </Tarjeta>
        {objeto && (
          <Tarjeta ancho titulo="Contenido del objeto" accion={<button className="enlace" onClick={() => setObjeto(null)}>Cerrar</button>}>
            <p className="hash">{objeto.clave}</p>
            <pre className="detalle" style={{ maxWidth: 'none' }}>{JSON.stringify(objeto.contenido, null, 2)}</pre>
          </Tarjeta>
        )}
        <Tarjeta ancho titulo="Data Warehouse: transacciones por día y tipo" detalle="hecho_transaccion ⋈ dim_fecha, cargado por ETL incremental desde el bus">
          <Tabla porPagina={8} filas={dw.datos?.transacciones_por_dia} vacio="Sin hechos cargados" columnas={[
            { titulo: 'Fecha', nowrap: true, valor: (f: any) => fecha(f.fecha) },
            { titulo: 'Tipo', valor: (f: any) => etiqueta(f.tipo) },
            { titulo: 'Cantidad', num: true, valor: (f: any) => f.cantidad },
            { titulo: 'Valor', num: true, valor: (f: any) => pesos(f.valor) },
          ]} />
        </Tarjeta>
        <Tarjeta ancho titulo="Data Warehouse: créditos por línea" detalle="hecho_credito: desembolsos y recaudo de cuotas">
          <Tabla filas={dw.datos?.creditos_por_linea} vacio="Sin créditos cargados" columnas={[
            { titulo: 'Línea', valor: (f: any) => etiqueta(f.linea) },
            { titulo: 'Créditos', num: true, valor: (f: any) => f.creditos },
            { titulo: 'Desembolsado', num: true, valor: (f: any) => pesos(f.desembolsado) },
            { titulo: 'Recaudado', num: true, valor: (f: any) => pesos(f.recaudado) },
          ]} />
        </Tarjeta>
      </div>
    </div>
  );
}

const FACTOR: Record<string, string> = { mora: 'Días de mora', capacidad_pago: 'Cuota frente a ingresos', cuotas_vencidas: 'Cuotas vencidas', central_riesgo: 'Calificación de la central' };

/** Modelo predictivo de riesgo de impago (regresión logística) sobre la cartera vigente. */
function Modelo() {
  const m = useCarga<any>(() => api('/ingenieria-datos/modelos/impago'));
  const k = m.datos?.coeficientes;
  return (
    <div className="columna">
      <Aviso mensaje={m.error} />
      <Tarjeta titulo="Probabilidad de impago por crédito" detalle="Variables: mora y cuotas vencidas (Colocación), cuota frente a ingresos (solicitud) y calificación de la central (Riesgos)">
        <Tabla porPagina={10} filas={m.datos?.creditos} vacio="No hay créditos vigentes" columnas={[
          { titulo: 'Crédito', valor: (c: any) => c.numero },
          { titulo: 'Cliente', valor: (c: any) => `#${c.id_cliente}` },
          { titulo: 'Línea', valor: (c: any) => etiqueta(c.linea) },
          { titulo: 'Saldo', num: true, valor: (c: any) => pesos(c.saldo_capital) },
          { titulo: 'Mora', num: true, valor: (c: any) => `${c.dias_mora} d` },
          { titulo: 'Cuota/ingreso', num: true, valor: (c: any) => `${Math.round(c.relacion_cuota_ingreso * 100)} %` },
          { titulo: 'Central', valor: (c: any) => `${c.nivel} (${c.puntaje_central})` },
          { titulo: 'Probabilidad', num: true, valor: (c: any) => <strong>{(c.probabilidad * 100).toFixed(1)} %</strong> },
          { titulo: 'Riesgo', valor: (c: any) => <Estado tipo={c.segmento === 'bajo' ? 'ok' : c.segmento === 'medio' ? 'alerta' : 'error'}>{etiqueta(c.segmento)}</Estado> },
          { titulo: 'Factor principal', valor: (c: any) => FACTOR[c.factor_principal] ?? c.factor_principal },
        ]} />
      </Tarjeta>
      {k && (
        <Tarjeta titulo="Coeficientes del modelo" detalle="p = 1 / (1 + e^−z). En el prototipo son fijos; en producción se entrenan con el histórico de cartera del Data Lake">
          <dl className="lista-datos">
            <dt>Intercepto</dt><dd>{k.intercepto}</dd>
            <dt>Por cada 30 días de mora</dt><dd>+{k.meses_mora}</dd>
            <dt>Cuota / ingresos</dt><dd>+{k.relacion_cuota_ingreso} × relación</dd>
            <dt>Por cuota vencida</dt><dd>+{k.cuotas_vencidas}</dd>
            <dt>Calificación de la central</dt><dd>{Object.entries(k.calificacion).map(([n, v]) => `${n}: +${v}`).join(' · ')}</dd>
            <dt>Segmentos</dt><dd>bajo &lt; 10 % · medio &lt; 30 % · alto ≥ 30 %</dd>
          </dl>
        </Tarjeta>
      )}
    </div>
  );
}
