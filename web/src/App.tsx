// Portal web (canal digital): menú según el rol del usuario autenticado.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { guardarSesion, sesionGuardada } from './api.ts';
import type { Rol, Usuario } from './api.ts';
import { Icono, etiqueta, nombreRol, pesos } from './ui.tsx';
import Login from './vistas/Login.tsx';
import MisProductos from './vistas/MisProductos.tsx';
import Clientes from './vistas/Clientes.tsx';
import Caja from './vistas/Caja.tsx';
import Creditos from './vistas/Creditos.tsx';
import Finanzas from './vistas/Finanzas.tsx';
import Riesgos from './vistas/Riesgos.tsx';
import Auditoria from './vistas/Auditoria.tsx';
import Usuarios from './vistas/Usuarios.tsx';
import Plataforma from './vistas/Plataforma.tsx';
import Tablero from './vistas/Tablero.tsx';

type Vista = {
  id: string; titulo: string; dominio: string; casos: string; roles: Rol[];
  componente: (u: Usuario) => ReactNode;
};

const VISTAS: Vista[] = [
  { id: 'productos', titulo: 'Mis productos', dominio: 'Captación · Operaciones · Colocación', casos: 'UC-002 a UC-006, UC-009, UC-010', roles: ['cliente'], componente: (u) => <MisProductos usuario={u} /> },
  { id: 'clientes', titulo: 'Clientes', dominio: 'Clientes (CRM) · Captación', casos: 'UC-001 a UC-004, UC-006', roles: ['asesor', 'gerente'], componente: (u) => <Clientes usuario={u} /> },
  { id: 'caja', titulo: 'Caja', dominio: 'Operaciones · Captación', casos: 'UC-005, UC-010', roles: ['cajero'], componente: () => <Caja /> },
  { id: 'creditos', titulo: 'Créditos', dominio: 'Colocación · Riesgos', casos: 'UC-007, UC-008, UC-011', roles: ['analista', 'gerente'], componente: (u) => <Creditos usuario={u} /> },
  { id: 'finanzas', titulo: 'Gestión financiera', dominio: 'Gestión financiera · Operaciones', casos: 'UC-012, UC-014', roles: ['director_fin', 'gerente'], componente: (u) => <Finanzas usuario={u} /> },
  { id: 'riesgos', titulo: 'Riesgos', dominio: 'Riesgos', casos: 'UC-013', roles: ['oficial_riesgos', 'gerente'], componente: (u) => <Riesgos usuario={u} /> },
  { id: 'auditoria', titulo: 'Auditoría y trazabilidad', dominio: 'Seguridad y auditoría', casos: 'UC-019', roles: ['auditor', 'oficial_seguridad'], componente: (u) => <Auditoria usuario={u} /> },
  { id: 'usuarios', titulo: 'Identidades y accesos', dominio: 'Seguridad y auditoría', casos: 'UC-015', roles: ['oficial_seguridad', 'admin_ti'], componente: (u) => <Usuarios usuario={u} /> },
  { id: 'tablero', titulo: 'Tablero BI', dominio: 'BI y analítica · Ingeniería de datos', casos: 'UC-018', roles: ['gerente', 'director_fin', 'oficial_riesgos', 'admin_ti'], componente: () => <Tablero /> },
  { id: 'plataforma', titulo: 'Plataforma cloud', dominio: 'Infraestructura · Canales', casos: 'UC-016, UC-017, UC-020', roles: ['admin_ti'], componente: () => <Plataforma /> },
];

/** Vista con la que abre cada rol cuando no es la primera del menú: el gerente empieza por sus indicadores. */
const INICIO: Partial<Record<Rol, string>> = { gerente: 'tablero' };



export default function App() {
  const [sesion, setSesion] = useState(sesionGuardada());
  const [vistaId, setVistaId] = useState<string | null>(null);

  useEffect(() => {
    const salir = () => {
      guardarSesion(null);
      setSesion(null);
    };
    window.addEventListener('sesion-vencida', salir);
    return () => window.removeEventListener('sesion-vencida', salir);
  }, []);

  if (!sesion) {
    return <Login entrar={(s) => { guardarSesion(s); setSesion(s); setVistaId(null); }} />;
  }

  const u = sesion.usuario;
  const mias = VISTAS.filter((v) => v.roles.includes(u.rol));
  const vista = mias.find((v) => v.id === (vistaId ?? INICIO[u.rol])) ?? mias[0];

  return (
    <div className="marco">
      <aside className="lateral">
        <div className="marca">
          <span className="logo" aria-hidden="true">
            <svg viewBox="0 0 32 32"><path d="M8 13l8-5 8 5v1H8zM10 15h2v7h-2zM15 15h2v7h-2zM20 15h2v7h-2zM8 23h16v2H8z" fill="currentColor" /></svg>
          </span>
          <div>
            <strong>ERP Bancario</strong>
            <small>Integral Cloud</small>
          </div>
        </div>
        <nav className="menu">
          {mias.map((v) => (
            <button key={v.id} className={v.id === vista?.id ? 'activo' : ''} aria-current={v.id === vista?.id ? 'page' : undefined} onClick={() => setVistaId(v.id)}>
              <Icono nombre={v.id} />{v.titulo}
            </button>
          ))}
        </nav>
        <div className="perfil">
          <strong>{u.nombre}</strong>
          <span>{nombreRol(u.rol)}{u.ciudad ? ` · ${u.ciudad}` : ''}</span>
          {u.monto_atribucion > 0 && <span>Atribución: {pesos(u.monto_atribucion)}</span>}
          <button className="enlace" onClick={() => { guardarSesion(null); setSesion(null); }}>Cerrar sesión</button>
        </div>
      </aside>
      <main className="contenido">
        {vista ? (
          <>
            <header className="cabecera">
              <h1>{vista.titulo}</h1>
              <p className="etiqueta-tecnica" title="Microservicios y casos de uso que atiende esta vista">
                <span>Microservicio: {vista.dominio}</span><span>{vista.casos}</span>
              </p>
            </header>
            <div key={vista.id}>{vista.componente(u)}</div>
          </>
        ) : (
          <p>El rol {etiqueta(u.rol)} no tiene vistas asignadas.</p>
        )}
      </main>
    </div>
  );
}
