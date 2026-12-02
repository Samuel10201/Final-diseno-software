// Oficial de riesgos: alertas de fraude y AML generadas sobre el flujo de transacciones, y riesgo operacional.
import { useState } from 'react';
import { api, useAccion, useCarga, useNombresClientes } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Campo, Cifra, Cifras, Estado, EstadoDe, Tabla, Tarjeta, cuantos, etiqueta, fechaHora, pesos } from '../ui.tsx';

/** Severidad según el puntaje del motor de fraude: el oficial ve primero lo más grave. */
const severidad = (p: number) => (p >= 70 ? <Estado tipo="error">Alta · {p}</Estado> : p >= 40 ? <Estado tipo="alerta">Media · {p}</Estado> : <Estado tipo="neutro">Baja · {p}</Estado>);

export default function Riesgos({ usuario }: { usuario: Usuario }) {
  const [estado, setEstado] = useState('abierta');
  const alertas = useCarga<any[]>(() => api(`/riesgos/alertas${estado ? `?estado=${estado}` : ''}`), [estado]);
  const operacional = useCarga<any[]>(() => (usuario.rol === 'oficial_riesgos' ? api('/riesgos/riesgo-operacional') : Promise.resolve([])));
  const cartera = useCarga<any>(() => api('/colocacion/cartera'));
  const [elegida, setElegida] = useState<any>(null);
  const nombre = useNombresClientes();
  const a = useAccion();
  const [resolucion, setResolucion] = useState('');

  return (
    <div className="rejilla">
      <Tarjeta ancho titulo="Alertas de fraude y AML" detalle="Reglas: débito digital ≥ $10 M, retiro en efectivo ≥ $20 M, 3 o más débitos en 10 minutos"
        accion={
          <select value={estado} onChange={(e) => setEstado(e.target.value)} style={{ width: 'auto' }}>
            <option value="abierta">Abiertas</option><option value="cerrada">Cerradas</option><option value="">Todas</option>
          </select>}>
        <Aviso mensaje={alertas.error} />
        <Tabla key={estado} porPagina={6} filas={alertas.datos && [...alertas.datos].sort((a, b) => b.puntaje - a.puntaje)} vacio={estado === 'abierta' ? 'No hay alertas abiertas. Todo revisado.' : 'No hay alertas'} seleccion={setElegida} activa={(x: any) => x.id_alerta === elegida?.id_alerta} columnas={[
          { titulo: 'Alerta', valor: (x: any) => <>{etiqueta(x.regla)}<span className="secundario">{fechaHora(x.fecha)} · transacción #{x.id_transaccion}</span></> },
          { titulo: 'Cliente', valor: (x: any) => nombre(x.id_cliente) },
          { titulo: 'Valor', num: true, valor: (x: any) => pesos(x.valor) },
          { titulo: 'Severidad', valor: (x: any) => severidad(x.puntaje) },
          { titulo: 'Estado', valor: (x: any) => <EstadoDe valor={x.estado} /> },
        ]} />
      </Tarjeta>
      {elegida && (
        <Tarjeta ancho={usuario.rol !== 'oficial_riesgos'} titulo={etiqueta(elegida.regla)} detalle={elegida.descripcion} accion={<EstadoDe valor={elegida.estado} />}>
          <dl className="lista-datos">
            <dt>Cliente</dt><dd>{nombre(elegida.id_cliente)}</dd>
            <dt>Valor</dt><dd>{pesos(elegida.valor)}</dd>
            <dt>Severidad</dt><dd>{severidad(elegida.puntaje)}</dd>
            <dt>Canal</dt><dd>{etiqueta(elegida.canal)}</dd>
            <dt>Transacción</dt><dd>#{elegida.id_transaccion}</dd>
            {elegida.resolucion && <><dt>Resolución</dt><dd>{elegida.resolucion} (oficial id {elegida.id_oficial_riesgos})</dd></>}
          </dl>
          {elegida.estado === 'abierta' && usuario.rol === 'oficial_riesgos' && (
            <form className="formulario" onSubmit={async (e) => {
              e.preventDefault();
              const r = await a.ejecutar(() => api(`/riesgos/alertas/${elegida.id_cliente}/${elegida.id_alerta}`, 'PATCH', { resolucion }), () => 'Alerta cerrada');
              if (r) { setElegida(r); setResolucion(''); alertas.recargar(); }
            }}>
              <Campo etiqueta="Resolución"><input value={resolucion} onChange={(e) => setResolucion(e.target.value)} placeholder="Operación confirmada con el cliente" required /></Campo>
              <button className="primario" disabled={a.ocupado}>Cerrar alerta</button>
            </form>
          )}
          <Aviso mensaje={a.mensaje} />
        </Tarjeta>
      )}
      {usuario.rol === 'oficial_riesgos' && (
        <Tarjeta ancho={!elegida} titulo="Riesgo operacional" detalle="Eventos registrados desde las conciliaciones con diferencias">
          <Tabla porPagina={5} filas={operacional.datos} vacio="Sin eventos de riesgo operacional" columnas={[
            { titulo: 'Fecha', nowrap: true, valor: (x: any) => fechaHora(x.fecha) },
            { titulo: 'Tipo', valor: (x: any) => etiqueta(x.tipo) },
            { titulo: 'Descripción', valor: (x: any) => x.descripcion },
          ]} />
        </Tarjeta>
      )}
      <Tarjeta ancho titulo="Riesgo crediticio" detalle="Saldo de la cartera por calificación: de A (al día) a E (irrecuperable), según los días de mora">
        <Aviso mensaje={cartera.error} />
        <Cifras>
          {['A', 'B', 'C', 'D', 'E'].map((cal) => (
            <Cifra key={cal} titulo={`Calificación ${cal}`} valor={pesos(cartera.datos?.resumen[cal]?.saldo ?? 0)}
              detalle={cuantos(cartera.datos?.resumen[cal]?.creditos ?? 0, 'crédito', 'créditos')} />
          ))}
        </Cifras>
      </Tarjeta>
    </div>
  );
}
