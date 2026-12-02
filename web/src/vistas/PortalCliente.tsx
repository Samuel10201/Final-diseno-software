// Canales del cliente (UC-020): portal web y empresarial con menú lateral; app móvil con barra inferior.
// Las secciones son las mismas en todos los canales: cambia el marco que las contiene.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { api, canalActual, cerrarSesion, elegirCanal, useCarga } from '../api.ts';
import type { Usuario } from '../api.ts';
import { BotonTema, EtiquetaTecnica, Marca, Marco } from '../marco.tsx';
import { Aviso, Cifra, Cifras, Estado, Icono, cuantos, pesos } from '../ui.tsx';
import { Avisos, Cdts, Creditos, Cuentas, Pagar, Transferir } from './MisProductos.tsx';
import type { Canal, Cuenta } from './MisProductos.tsx';
import Telefono, { EN_TELEFONO } from './Telefono.tsx';

const SECCIONES = [
  { id: 'inicio', titulo: 'Inicio', corto: 'Inicio', dominio: 'Captación', casos: 'UC-002, UC-003, UC-005' },
  { id: 'transferir', titulo: 'Transferir', corto: 'Transferir', dominio: 'Operaciones · Captación', casos: 'UC-005, UC-020' },
  { id: 'pagar', titulo: 'Pagar servicios', corto: 'Pagar', dominio: 'Operaciones', casos: 'UC-010, UC-020' },
  { id: 'cdt', titulo: 'Inversiones en CDT', corto: 'CDT', dominio: 'Captación', casos: 'UC-004' },
  { id: 'creditos', titulo: 'Créditos', corto: 'Créditos', dominio: 'Colocación', casos: 'UC-006, UC-009' },
  { id: 'avisos', titulo: 'Notificaciones', corto: 'Avisos', dominio: 'Clientes (CRM)', casos: 'SMS y correo' },
] as const;
type Seccion = (typeof SECCIONES)[number]['id'] | 'perfil';

const angosta = window.matchMedia('(max-width: 640px)');
const suscribirAncho = (avisar: () => void) => {
  angosta.addEventListener('change', avisar);
  return () => angosta.removeEventListener('change', avisar);
};

export default function PortalCliente({ usuario }: { usuario: Usuario }) {
  const [canal, setCanal] = useState(canalActual());
  const pantallaAngosta = useSyncExternalStore(suscribirAncho, () => angosta.matches);
  const canales = useCarga<Canal[]>(() => api('/operaciones/canales'), [canal]);
  useEffect(() => {
    const leer = () => setCanal(canalActual());
    window.addEventListener('canal-cambiado', leer);
    return () => window.removeEventListener('canal-cambiado', leer);
  }, []);
  const elegido = canales.datos?.find((c) => c.codigo === canal);
  const selector = <SelectorCanal canales={canales.datos ?? []} canal={canal} />;

  // En un computador la app se ve dentro de un teléfono; en un teléfono real ocupa la pantalla.
  if (canal === 'app' && !pantallaAngosta) return <VitrinaApp usuario={usuario} canal={elegido} selector={selector} />;
  return <Portal usuario={usuario} canal={elegido} movil={canal === 'app'} selector={selector} />;
}

/** Canal desde el que opera el cliente: define el tope por operación y cómo se ve el portal. */
function SelectorCanal({ canales, canal }: { canales: Canal[]; canal: string }) {
  return (
    <div className="selector-canal" role="radiogroup" aria-label="Canal desde el que opera">
      {canales.filter((c) => c.codigo !== 'oficina').map((c) => (
        <button key={c.codigo} type="button" role="radio" aria-checked={c.codigo === canal} className={c.codigo === canal ? 'activa' : ''}
          onClick={() => { if (c.codigo !== canal) elegirCanal(c.codigo); }}>
          <Icono nombre={c.codigo} />{c.nombre}
        </button>
      ))}
    </div>
  );
}

function EstadoCanal({ canal }: { canal?: Canal }) {
  if (!canal) return null;
  return canal.activo
    ? <span className="tenue">Tope por operación: {pesos(canal.tope_transaccion)}</span>
    : <Estado tipo="error">{canal.nombre}: fuera de servicio</Estado>;
}

function Portal({ usuario, canal, movil, selector }: { usuario: Usuario; canal?: Canal; movil: boolean; selector: ReactNode }) {
  const [seccion, setSeccion] = useState<Seccion>('inicio');
  const avisos = useCarga<any[]>(() => api('/clientes/notificaciones'), [seccion]);
  const cuentas = useCarga<Cuenta[]>(() => api('/captacion/cuentas'));
  const cdts = useCarga<any[]>(() => api('/captacion/cdts'));
  const creditos = useCarga<any[]>(() => api('/colocacion/creditos'));
  const refrescar = () => {
    cuentas.recargar(); cdts.recargar(); creditos.recargar();
    setTimeout(avisos.recargar, 2500); // el aviso de la operación llega por el bus de eventos un poco después
  };
  const sinLeer = (avisos.datos ?? []).filter((n) => !n.leida).length;

  const total = (cuentas.datos ?? []).reduce((s, c) => s + c.saldo, 0);
  const activos = (cdts.datos ?? []).filter((c) => c.estado === 'activo');
  const invertido = activos.reduce((s, c) => s + c.monto, 0);
  const deuda = (creditos.datos ?? []).filter((c) => c.estado === 'vigente').reduce((s, c) => s + c.saldo_capital, 0);
  const persona = !usuario.nombre.match(/S\.A\.S|Ltda|S\.A\./);
  const saludo = persona ? `Hola, ${usuario.nombre.split(' ').slice(0, 2).join(' ')}` : usuario.nombre;
  const datosSeccion = SECCIONES.find((s) => s.id === seccion);

  const contenido = (
    <>
      <Aviso mensaje={cuentas.error} />
      {canal && !canal.activo && ['transferir', 'pagar'].includes(seccion) && (
        <Aviso mensaje={`El canal ${canal.nombre} está fuera de servicio. Cambie de canal para transferir o pagar.`} />
      )}
      {seccion === 'inicio' && <Cuentas cuentas={cuentas.datos} alAbrir={refrescar} />}
      {seccion === 'transferir' && <Transferir cuentas={cuentas.datos} canal={canal} alTerminar={refrescar} />}
      {seccion === 'pagar' && <Pagar cuentas={cuentas.datos} canal={canal} alTerminar={refrescar} />}
      {seccion === 'cdt' && <Cdts cuentas={cuentas.datos} cdts={cdts.datos} alTerminar={refrescar} />}
      {seccion === 'creditos' && <Creditos cuentas={cuentas.datos ?? []} creditos={creditos.datos} alTerminar={refrescar} />}
      {seccion === 'avisos' && <Avisos avisos={avisos.datos} alLeer={avisos.recargar} />}
    </>
  );

  if (movil) {
    return (
      <div className={'movil' + (EN_TELEFONO ? ' en-telefono' : '')}>
        <header className="movil-cab">
          <div className="movil-cab-fila">
            <button type="button" className="movil-icono" aria-label="Mi perfil" aria-current={seccion === 'perfil' ? 'page' : undefined} onClick={() => setSeccion('perfil')}>
              {usuario.nombre.split(' ').slice(0, 2).map((p) => p[0]).join('')}
            </button>
            <h1>{seccion === 'inicio' ? saludo : datosSeccion?.titulo ?? 'Mi perfil'}</h1>
            <button type="button" className="movil-icono" aria-label={`Notificaciones${sinLeer ? `: ${sinLeer} sin leer` : ''}`} aria-current={seccion === 'avisos' ? 'page' : undefined} onClick={() => setSeccion('avisos')}>
              <Icono nombre="avisos" />{sinLeer > 0 && <span className="contador">{sinLeer}</span>}
            </button>
          </div>
          {seccion === 'inicio' && (
            <div className="movil-saldo"><span>Saldo en cuentas</span><strong>{cuentas.datos ? pesos(total) : '…'}</strong></div>
          )}
        </header>
        <main className="movil-cuerpo" key={seccion}>
          {seccion === 'perfil' ? (
            <section className="tarjeta">
              <div><h2>{usuario.nombre}</h2><p className="tenue">{usuario.usuario}{usuario.ciudad ? ` · ${usuario.ciudad}` : ''}</p></div>
              <h3>Canal desde el que opera</h3>
              {selector}
              <EstadoCanal canal={canal} />
              <div className="perfil-acciones">
                <BotonTema />
                <button type="button" onClick={cerrarSesion}><Icono nombre="salir" />Cerrar sesión</button>
              </div>
            </section>
          ) : contenido}
        </main>
        <nav className="movil-barra" aria-label="Menú principal">
          {SECCIONES.filter((s) => s.id !== 'avisos').map((s) => (
            <button key={s.id} type="button" className={s.id === seccion ? 'activo' : ''} aria-current={s.id === seccion ? 'page' : undefined} onClick={() => setSeccion(s.id)}>
              <Icono nombre={s.id} />{s.corto}
            </button>
          ))}
        </nav>
      </div>
    );
  }

  return (
    <Marco usuario={usuario} activa={seccion} cambiar={(id) => setSeccion(id as Seccion)}
      menu={SECCIONES.map((s) => ({ id: s.id, titulo: s.titulo, icono: s.id, contador: s.id === 'avisos' ? sinLeer : 0 }))}>
      <header className="cabecera cabecera-fila">
        <div className="cabecera-titulo">
          <h1>{seccion === 'inicio' ? saludo : datosSeccion?.titulo}</h1>
          {datosSeccion && <EtiquetaTecnica dominio={datosSeccion.dominio} casos={datosSeccion.casos} />}
        </div>
        <div className="cabecera-canal">{selector}<EstadoCanal canal={canal} /></div>
      </header>
      {seccion === 'inicio' && (
        <Cifras>
          <Cifra titulo="Saldo en cuentas" valor={pesos(total)} detalle={cuantos(cuentas.datos?.length ?? 0, 'cuenta', 'cuentas')} />
          <Cifra titulo="Inversiones en CDT" valor={pesos(invertido)} detalle={cuantos(activos.length, 'CDT activo', 'CDT activos')} />
          <Cifra titulo="Saldo de créditos" valor={pesos(deuda)} detalle={deuda ? 'Capital pendiente' : 'Sin deudas vigentes'} />
        </Cifras>
      )}
      <div key={seccion}>{contenido}</div>
    </Marco>
  );
}

/** Canal App móvil visto desde un computador: la app funcionando dentro de un teléfono. */
function VitrinaApp({ usuario, canal, selector }: { usuario: Usuario; canal?: Canal; selector: ReactNode }) {
  return (
    <div className="vitrina">
      <aside className="vitrina-info">
        <Marca />
        <div className="vitrina-texto">
          <h1>App móvil</h1>
          <p className="tenue">Así se ve el banco desde el teléfono de {usuario.nombre}. Las operaciones que haga aquí se registran con el canal App móvil y mueven las mismas cuentas del portal web.</p>
          <EtiquetaTecnica dominio="Operaciones" casos="UC-020" />
        </div>
        <div className="vitrina-canal">
          <h2>Canal</h2>
          {selector}
          <EstadoCanal canal={canal} />
        </div>
        <div className="perfil-acciones">
          <BotonTema />
          <button type="button" onClick={cerrarSesion}><Icono nombre="salir" />Cerrar sesión</button>
        </div>
      </aside>
      <main className="vitrina-telefono"><Telefono /></main>
    </div>
  );
}
