// Oficial de riesgos: alertas de fraude y AML generadas sobre el flujo de transacciones, y riesgo operacional.
import { useState } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Campo, EstadoDe, Tabla, Tarjeta, etiqueta, fechaHora, pesos } from '../ui.tsx';

export default function Riesgos({ usuario }: { usuario: Usuario }) {
  const [estado, setEstado] = useState('abierta');
  const alertas = useCarga<any[]>(() => api(`/riesgos/alertas${estado ? `?estado=${estado}` : ''}`), [estado]);
  const operacional = useCarga<any[]>(() => (usuario.rol === 'oficial_riesgos' ? api('/riesgos/riesgo-operacional') : Promise.resolve([])));
  const [elegida, setElegida] = useState<any>(null);
  const a = useAccion();
  const [resolucion, setResolucion] = useState('');

  return (
    <div className="rejilla">
      <Tarjeta titulo="Alertas de fraude y AML" detalle="Reglas: débito digital ≥ $10 M, retiro en efectivo ≥ $20 M, 3 o más débitos en 10 minutos"
        accion={
          <select value={estado} onChange={(e) => setEstado(e.target.value)} style={{ width: 'auto' }}>
            <option value="abierta">Abiertas</option><option value="cerrada">Cerradas</option><option value="">Todas</option>
          </select>}>
        <Aviso mensaje={alertas.error} />
        <Tabla filas={alertas.datos} vacio="No hay alertas" seleccion={setElegida} activa={(x: any) => x.id_alerta === elegida?.id_alerta} columnas={[
          { titulo: 'Fecha', valor: (x: any) => fechaHora(x.fecha) },
          { titulo: 'Regla', valor: (x: any) => etiqueta(x.regla) },
          { titulo: 'Cliente', valor: (x: any) => `#${x.id_cliente}` },
          { titulo: 'Tx', valor: (x: any) => `#${x.id_transaccion}` },
          { titulo: 'Valor', num: true, valor: (x: any) => pesos(x.valor) },
          { titulo: 'Puntaje', num: true, valor: (x: any) => x.puntaje },
          { titulo: 'Estado', valor: (x: any) => <EstadoDe valor={x.estado} /> },
        ]} />
      </Tarjeta>
      <div className="columna">
        {elegida && (
          <Tarjeta titulo={etiqueta(elegida.regla)} detalle={elegida.descripcion} accion={<EstadoDe valor={elegida.estado} />}>
            <dl className="lista-datos">
              <dt>Canal</dt><dd>{elegida.canal}</dd>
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
          <Tarjeta titulo="Riesgo operacional" detalle="Eventos registrados desde las conciliaciones con diferencias">
            <Tabla filas={operacional.datos} vacio="Sin eventos de riesgo operacional" columnas={[
              { titulo: 'Fecha', valor: (x: any) => fechaHora(x.fecha) },
              { titulo: 'Tipo', valor: (x: any) => etiqueta(x.tipo) },
              { titulo: 'Descripción', valor: (x: any) => x.descripcion },
            ]} />
          </Tarjeta>
        )}
      </div>
    </div>
  );
}
