// Asesor comercial: vinculación de clientes (KYC / SARLAFT), expediente digital y apertura de productos.
import { useState } from 'react';
import { api, olvidarNombresClientes, useAccion, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Campo, EstadoDe, Tabla, Tarjeta, etiqueta, fecha, pesos, useConfirmar } from '../ui.tsx';

const CIUDADES = ['Barranquilla', 'Bogotá', 'Medellín', 'Cali', 'Cartagena'];

export default function Clientes(_: { usuario: Usuario }) {
  const [texto, setTexto] = useState('');
  const [buscar, setBuscar] = useState('');
  const lista = useCarga<any[]>(() => api(`/clientes/clientes?q=${encodeURIComponent(buscar)}`), [buscar]);
  const [elegido, setElegido] = useState<number | null>(null);

  return (
    <div className="rejilla">
      <div className="columna">
        <Tarjeta titulo="Clientes" accion={
          <form className="acciones" onSubmit={(e) => { e.preventDefault(); setBuscar(texto); }}>
            <input placeholder="Nombre o documento" value={texto} onChange={(e) => setTexto(e.target.value)} style={{ width: 200 }} />
            <button>Buscar</button>
          </form>}>
          <Aviso mensaje={lista.error} />
          <Tabla filas={lista.datos} seleccion={(c: any) => setElegido(c.id_cliente)} activa={(c: any) => c.id_cliente === elegido} columnas={[
            { titulo: '#', valor: (c: any) => c.id_cliente },
            { titulo: 'Nombre / razón social', valor: (c: any) => c.nombre_razon_social },
            { titulo: 'Documento', valor: (c: any) => c.documento },
            { titulo: 'Ciudad', valor: (c: any) => c.ciudad },
            { titulo: 'KYC', valor: (c: any) => <EstadoDe valor={c.estado_kyc} /> },
          ]} />
        </Tarjeta>
        <NuevoCliente alCrear={(id) => { lista.recargar(); setElegido(id); }} />
      </div>
      {elegido ? <Ficha id={elegido} alCambiar={lista.recargar} /> : (
        <Tarjeta titulo="Ficha del cliente"><p className="tenue">Seleccione un cliente para ver su expediente, su vinculación y sus productos.</p></Tarjeta>
      )}
    </div>
  );
}

function NuevoCliente({ alCrear }: { alCrear: (id: number) => void }) {
  const a = useAccion();
  const vacio = { tipo: 'persona', documento: '', nombre_razon_social: '', ciudad: 'Barranquilla', segmento: 'masivo' };
  const [f, setF] = useState(vacio);
  const segmentos = f.tipo === 'persona' ? ['masivo', 'preferencial'] : ['pyme', 'corporativo'];
  return (
    <Tarjeta titulo="Registrar cliente" detalle="UC-001 · crea también su expediente digital">
      <form className="formulario" onSubmit={async (e) => {
        e.preventDefault();
        const r = await a.ejecutar(() => api('/clientes/clientes', 'POST', f), (c: any) => `Cliente #${c.id_cliente} registrado. Falta su vinculación KYC.`);
        if (r) { setF(vacio); olvidarNombresClientes(); alCrear(r.id_cliente); }
      }}>
        <div className="fila-campos">
          <Campo etiqueta="Tipo">
            <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value, segmento: e.target.value === 'persona' ? 'masivo' : 'pyme' })}>
              <option value="persona">Persona natural</option><option value="empresa">Empresa</option>
            </select>
          </Campo>
          <Campo etiqueta={f.tipo === 'persona' ? 'Cédula' : 'NIT'}>
            <input value={f.documento} onChange={(e) => setF({ ...f, documento: e.target.value })} required inputMode="numeric" />
          </Campo>
        </div>
        <Campo etiqueta={f.tipo === 'persona' ? 'Nombre completo' : 'Razón social'}>
          <input value={f.nombre_razon_social} onChange={(e) => setF({ ...f, nombre_razon_social: e.target.value })} required />
        </Campo>
        <div className="fila-campos">
          <Campo etiqueta="Ciudad">
            <select value={f.ciudad} onChange={(e) => setF({ ...f, ciudad: e.target.value })}>{CIUDADES.map((c) => <option key={c}>{c}</option>)}</select>
          </Campo>
          <Campo etiqueta="Segmento">
            <select value={f.segmento} onChange={(e) => setF({ ...f, segmento: e.target.value })}>{segmentos.map((s) => <option key={s}>{s}</option>)}</select>
          </Campo>
        </div>
        <Aviso mensaje={a.mensaje} />
        <button className="primario" disabled={a.ocupado}>Registrar</button>
      </form>
    </Tarjeta>
  );
}

function Ficha({ id, alCambiar }: { id: number; alCambiar: () => void }) {
  const ficha = useCarga<any>(() => api(`/clientes/clientes/${id}`), [id]);
  const cuentas = useCarga<any[]>(() => api(`/captacion/cuentas?id_cliente=${id}`), [id]);
  const kyc = useAccion();
  const doc = useAccion();
  const abrir = useAccion();
  const [confirmar, dialogo] = useConfirmar();
  const [v, setV] = useState({ documento_verificado: true, origen_fondos: '', pep: false, ingresos_mensuales: '' });
  const [d, setD] = useState({ tipo: 'cedula', nombre: '' });
  const c = ficha.datos;
  if (!c) return <Tarjeta titulo="Ficha del cliente"><Aviso mensaje={ficha.error} /><p className="tenue">Cargando…</p></Tarjeta>;

  return (
    <div className="columna">
      <Tarjeta titulo={c.nombre_razon_social} detalle={`${c.tipo === 'persona' ? 'Cédula' : 'NIT'} ${c.documento} · ${c.ciudad} · ${c.segmento}`}
        accion={<EstadoDe valor={c.estado_kyc} />}>
        {c.nivel_riesgo_sarlaft && <p className="tenue">Nivel de riesgo SARLAFT: <strong>{c.nivel_riesgo_sarlaft}</strong></p>}
        <h3>Productos</h3>
        <Tabla filas={cuentas.datos} vacio="Sin cuentas" columnas={[
          { titulo: 'Número', valor: (x: any) => x.numero },
          { titulo: 'Tipo', valor: (x: any) => etiqueta(x.tipo) },
          { titulo: 'Saldo', num: true, valor: (x: any) => pesos(x.saldo) },
          { titulo: 'Estado', valor: (x: any) => <EstadoDe valor={x.estado} /> },
        ]} />
        <div className="acciones">
          {['ahorro', 'corriente'].map((tipo) => (
            <button key={tipo} disabled={abrir.ocupado} onClick={async () => {
              const nombreTipo = tipo === 'ahorro' ? 'cuenta de ahorros' : 'cuenta corriente';
              const ya = (cuentas.datos ?? []).filter((x) => x.tipo === tipo).length;
              if (!(await confirmar({
                titulo: `¿Abrir una ${nombreTipo}?`,
                filas: [['Cliente', c.nombre_razon_social], ['Producto', nombreTipo], ['Cuentas de este tipo que ya tiene', String(ya)]],
                boton: 'Abrir la cuenta',
              }))) return;
              const r = await abrir.ejecutar(() => api('/captacion/cuentas', 'POST', { id_cliente: id, tipo }), (x: any) => `Cuenta ${x.numero} abierta`);
              if (r) cuentas.recargar();
            }}>Abrir cuenta {tipo === 'ahorro' ? 'de ahorros' : 'corriente'}</button>
          ))}
        </div>
        <Aviso mensaje={abrir.mensaje} />
        {dialogo}
      </Tarjeta>

      <Tarjeta titulo="Vinculación KYC / SARLAFT" detalle="Sin KYC aprobado no se abren productos ni se radican créditos">
        <form className="formulario" onSubmit={async (e) => {
          e.preventDefault();
          const r = await kyc.ejecutar(() => api(`/clientes/clientes/${id}/kyc`, 'POST', { ...v, ingresos_mensuales: Number(v.ingresos_mensuales) }),
            (x: any) => `Resultado: ${x.resultado} (riesgo ${x.nivel_riesgo_sarlaft}). ${x.motivo}`);
          if (r) { ficha.recargar(); alCambiar(); }
        }}>
          <div className="fila-campos">
            <Campo etiqueta="Origen de los fondos"><input value={v.origen_fondos} onChange={(e) => setV({ ...v, origen_fondos: e.target.value })} /></Campo>
            <Campo etiqueta="Ingresos mensuales"><input type="number" value={v.ingresos_mensuales} onChange={(e) => setV({ ...v, ingresos_mensuales: e.target.value })} required /></Campo>
          </div>
          <div className="acciones">
            <label><input type="checkbox" style={{ width: 'auto' }} checked={v.documento_verificado} onChange={(e) => setV({ ...v, documento_verificado: e.target.checked })} /> Documento verificado</label>
            <label><input type="checkbox" style={{ width: 'auto' }} checked={v.pep} onChange={(e) => setV({ ...v, pep: e.target.checked })} /> Persona expuesta políticamente</label>
          </div>
          <Aviso mensaje={kyc.mensaje} />
          <button className="primario" disabled={kyc.ocupado}>Registrar verificación</button>
        </form>
        <Tabla filas={c.vinculaciones} vacio="Sin verificaciones" columnas={[
          { titulo: 'Fecha', nowrap: true, valor: (x: any) => fecha(x.fecha_verificacion) },
          { titulo: 'Resultado', valor: (x: any) => <EstadoDe valor={x.resultado} /> },
          { titulo: 'Riesgo', valor: (x: any) => x.nivel_riesgo_sarlaft },
          { titulo: 'Motivo', valor: (x: any) => x.motivo },
          { titulo: 'Asesor', valor: (x: any) => `id ${x.id_asesor}` },
        ]} />
      </Tarjeta>

      <Tarjeta titulo="Expediente digital" detalle="Los archivos se guardan en el almacenamiento de objetos (S3)">
        <form className="fila-campos" onSubmit={async (e) => {
          e.preventDefault();
          const r = await doc.ejecutar(() => api(`/clientes/clientes/${id}/documentos`, 'POST', d), () => 'Documento agregado');
          if (r) { setD({ ...d, nombre: '' }); ficha.recargar(); }
        }}>
          <Campo etiqueta="Tipo">
            <select value={d.tipo} onChange={(e) => setD({ ...d, tipo: e.target.value })}>
              {['cedula', 'rut', 'camara_comercio', 'certificado_ingresos', 'declaracion_renta', 'otro'].map((t) => <option key={t} value={t}>{etiqueta(t)}</option>)}
            </select>
          </Campo>
          <Campo etiqueta="Archivo"><input value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} placeholder="certificado.pdf" required /></Campo>
          <button disabled={doc.ocupado}>Agregar</button>
        </form>
        <Aviso mensaje={doc.mensaje} />
        <Tabla filas={c.documentos} vacio="Expediente sin documentos" columnas={[
          { titulo: 'Tipo', valor: (x: any) => etiqueta(x.tipo) },
          { titulo: 'Archivo', valor: (x: any) => x.nombre },
          { titulo: 'Ruta', valor: (x: any) => <span className="hash">{x.ruta_s3}</span> },
        ]} />
      </Tarjeta>
    </div>
  );
}
