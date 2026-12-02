// Portal web (canal digital): menú según el rol del usuario autenticado.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { guardarSesion, sesionGuardada } from './api.ts';
import type { Rol, Usuario } from './api.ts';
import { EtiquetaTecnica, Marco } from './marco.tsx';
import { etiqueta } from './ui.tsx';
import Login from './vistas/Login.tsx';
import PortalCliente from './vistas/PortalCliente.tsx';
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
  { id: 'clientes', titulo: 'Clientes', dominio: 'Clientes (CRM) · Captación', casos: 'UC-001 a UC-004', roles: ['asesor', 'gerente'], componente: (u) => <Clientes usuario={u} /> },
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
  if (u.rol === 'cliente') return <PortalCliente usuario={u} />;

  const mias = VISTAS.filter((v) => v.roles.includes(u.rol));
  const vista = mias.find((v) => v.id === (vistaId ?? INICIO[u.rol])) ?? mias[0];

  return (
    <Marco usuario={u} menu={mias.map((v) => ({ id: v.id, titulo: v.titulo, icono: v.id }))} activa={vista?.id} cambiar={setVistaId}>
      {vista ? (
        <>
          <header className="cabecera">
            <h1>{vista.titulo}</h1>
            <EtiquetaTecnica dominio={vista.dominio} casos={vista.casos} />
          </header>
          <div key={vista.id}>{vista.componente(u)}</div>
        </>
      ) : (
        <p>El rol {etiqueta(u.rol)} no tiene vistas asignadas.</p>
      )}
    </Marco>
  );
}
