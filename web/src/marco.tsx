// Marco del portal web: menú lateral único, perfil, tema y cabecera de cada vista.
import { useState } from 'react';
import type { ReactNode } from 'react';
import { cerrarSesion } from './api.ts';
import type { Usuario } from './api.ts';
import { useTema } from './tema.ts';
import { Icono, nombreRol, pesos } from './ui.tsx';

export type ItemMenu = { id: string; titulo: string; icono: string; contador?: number };

export function Marca({ grande, detalle = 'Integral Cloud' }: { grande?: boolean; detalle?: string }) {
  return (
    <div className={'marca' + (grande ? ' grande' : '')}>
      <span className="logo" aria-hidden="true">
        <svg viewBox="0 0 32 32"><path d="M8 13l8-5 8 5v1H8zM10 15h2v7h-2zM15 15h2v7h-2zM20 15h2v7h-2zM8 23h16v2H8z" fill="currentColor" /></svg>
      </span>
      <div>
        <strong>{grande ? 'ERP Bancario Integral Cloud' : 'ERP Bancario'}</strong>
        <small>{detalle}</small>
      </div>
    </div>
  );
}

export function BotonTema() {
  const [tema, alternar] = useTema();
  return (
    <button type="button" className="boton-tema" onClick={alternar}>
      <Icono nombre={tema === 'claro' ? 'luna' : 'sol'} />{tema === 'claro' ? 'Modo oscuro' : 'Modo claro'}
    </button>
  );
}

/** Microservicios y casos de uso que atiende la vista. */
export function EtiquetaTecnica({ dominio, casos }: { dominio: string; casos: string }) {
  return (
    <p className="etiqueta-tecnica" title="Microservicios y casos de uso que atiende esta vista">
      <span>Microservicio: {dominio}</span><span>{casos}</span>
    </p>
  );
}

type Props = { usuario: Usuario; menu: ItemMenu[]; activa?: string; cambiar: (id: string) => void; children: ReactNode };

export function Marco({ usuario: u, menu, activa, cambiar, children }: Props) {
  const [abierto, setAbierto] = useState(false); // solo cuenta en pantallas angostas, donde el menú se pliega
  return (
    <div className="marco">
      <aside className={'lateral' + (abierto ? ' abierto' : '')}>
        <div className="lateral-cab">
          <Marca />
          <button type="button" className="boton-menu" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
            <Icono nombre="menu" />Menú
          </button>
        </div>
        <nav className="menu" aria-label="Menú principal">
          {menu.map((m) => (
            <button key={m.id} className={m.id === activa ? 'activo' : ''} aria-current={m.id === activa ? 'page' : undefined}
              onClick={() => { cambiar(m.id); setAbierto(false); window.scrollTo(0, 0); }}>
              <Icono nombre={m.icono} /><span>{m.titulo}</span>
              {!!m.contador && <span className="contador" aria-label={`${m.contador} sin leer`}>{m.contador}</span>}
            </button>
          ))}
        </nav>
        <div className="perfil">
          <strong>{u.nombre}</strong>
          <span>{nombreRol(u.rol)}{u.ciudad ? ` · ${u.ciudad}` : ''}</span>
          {u.monto_atribucion > 0 && <span>Atribución: {pesos(u.monto_atribucion)}</span>}
          <div className="perfil-acciones">
            <BotonTema />
            <button type="button" onClick={cerrarSesion}><Icono nombre="salir" />Cerrar sesión</button>
          </div>
        </div>
      </aside>
      <main className="contenido">{children}</main>
    </div>
  );
}
