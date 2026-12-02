// Oficial de seguridad / administrador de TI: identidades, roles, permisos y bloqueos.
import { useState } from 'react';
import { api, useAccion, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Campo, EstadoDe, Tabla, Tarjeta, nombreRol, pesos, useConfirmar } from '../ui.tsx';

const ROLES = ['asesor', 'cajero', 'analista', 'gerente', 'director_fin', 'oficial_riesgos', 'oficial_seguridad', 'auditor', 'admin_ti', 'cliente'];

export default function Usuarios({ usuario }: { usuario: Usuario }) {
  const lista = useCarga<any[]>(() => api('/seguridad-auditoria/usuarios'));
  const a = useAccion();
  const crear = useAccion();
  const puedeEditar = usuario.rol === 'oficial_seguridad';
  const vacio = { usuario: '', nombre: '', rol: 'asesor', clave: '', ciudad: 'Barranquilla', monto_atribucion: '', id_cliente: '' };
  const [f, setF] = useState(vacio);
  const [confirmar, dialogo] = useConfirmar();

  async function cambiar(u: any) {
    const estado = u.estado === 'activo' ? 'bloqueado' : 'activo';
    if (estado === 'bloqueado' && !(await confirmar({
      titulo: `¿Bloquear a ${u.nombre}?`,
      filas: [['Usuario', u.usuario], ['Rol', nombreRol(u.rol)]],
      nota: 'No podrá iniciar sesión hasta que un oficial de seguridad lo desbloquee. Queda registrado en la auditoría.',
      boton: 'Bloquear', peligro: true,
    }))) return;
    if (await a.ejecutar(() => api(`/seguridad-auditoria/usuarios/${u.id_usuario}`, 'PATCH', { estado }), () => `Usuario ${u.usuario} ${estado}`)) lista.recargar();
  }

  return (
    <div className="rejilla">
      <Tarjeta ancho titulo="Usuarios" detalle="Control de acceso por rol (RBAC). Cinco claves erradas bloquean al usuario.">
        <Aviso mensaje={a.mensaje ?? lista.error} />
        <Tabla filas={lista.datos} columnas={[
          { titulo: 'Id', num: true, valor: (u: any) => u.id_usuario },
          { titulo: 'Usuario', valor: (u: any) => <><strong>{u.usuario}</strong><br /><span className="tenue">{u.nombre}</span></> },
          { titulo: 'Rol', valor: (u: any) => nombreRol(u.rol) },
          { titulo: 'Ciudad', valor: (u: any) => u.ciudad ?? '—' },
          { titulo: 'Atribución', num: true, valor: (u: any) => (u.monto_atribucion ? pesos(u.monto_atribucion) : '—') },
          { titulo: 'Permisos', valor: (u: any) => <span className="tenue">{u.permisos.join(', ')}</span> },
          { titulo: 'Estado', valor: (u: any) => <EstadoDe valor={u.estado} /> },
          ...(puedeEditar ? [{ titulo: '', valor: (u: any) => u.id_usuario !== usuario.id_usuario && (
            <button className={u.estado === 'activo' ? 'peligro' : ''} disabled={a.ocupado} onClick={() => cambiar(u)}>
              {u.estado === 'activo' ? 'Bloquear' : 'Desbloquear'}</button>) }] : []),
        ]} />
      </Tarjeta>
      {puedeEditar && (
        <Tarjeta titulo="Crear usuario">
          <form className="formulario" onSubmit={async (e) => {
            e.preventDefault();
            const r = await crear.ejecutar(() => api('/seguridad-auditoria/usuarios', 'POST', {
              ...f, monto_atribucion: Number(f.monto_atribucion || 0), id_cliente: f.id_cliente ? Number(f.id_cliente) : null,
            }), (u: any) => `Usuario ${u.usuario} (id ${u.id_usuario}) creado`);
            if (r) { setF(vacio); lista.recargar(); }
          }}>
            <div className="fila-campos">
              <Campo etiqueta="Usuario"><input value={f.usuario} onChange={(e) => setF({ ...f, usuario: e.target.value })} placeholder="nombre.apellido" required /></Campo>
              <Campo etiqueta="Rol">
                <select value={f.rol} onChange={(e) => setF({ ...f, rol: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{nombreRol(r)}</option>)}</select>
              </Campo>
            </div>
            <Campo etiqueta="Nombre"><input value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} required /></Campo>
            <div className="fila-campos">
              <Campo etiqueta="Clave inicial"><input type="password" value={f.clave} onChange={(e) => setF({ ...f, clave: e.target.value })} required minLength={6} /></Campo>
              {['analista', 'gerente'].includes(f.rol) && (
                <Campo etiqueta="Monto de atribución"><input type="number" value={f.monto_atribucion} onChange={(e) => setF({ ...f, monto_atribucion: e.target.value })} /></Campo>
              )}
              {f.rol === 'cliente' && (
                <Campo etiqueta="Id del cliente"><input type="number" value={f.id_cliente} onChange={(e) => setF({ ...f, id_cliente: e.target.value })} required /></Campo>
              )}
            </div>
            <Aviso mensaje={crear.mensaje} />
            <button className="primario" disabled={crear.ocupado}>Crear</button>
          </form>
        </Tarjeta>
      )}
      {dialogo}
    </div>
  );
}
