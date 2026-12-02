import { useState } from 'react';
import { api } from '../api.ts';
import type { Usuario } from '../api.ts';
import { Aviso, Campo } from '../ui.tsx';

// Usuarios de demostración: uno por actor del caso de uso (clave demo123).
const DEMO: [string, string, string][] = [
  ['cliente.ana', 'Cliente personal', 'Consulta saldos, transfiere, paga, abre CDT y solicita créditos'],
  ['empresa.caribe', 'Cliente corporativo', 'Portal empresarial de Logística del Caribe'],
  ['asesor.luis', 'Asesor comercial', 'Vincula clientes (KYC) y abre productos'],
  ['cajero.marta', 'Cajero', 'Depósitos, retiros y recaudos en oficina'],
  ['analista.jorge', 'Analista de crédito', 'Evalúa y aprueba hasta $50 millones'],
  ['gerente.paula', 'Gerente de oficina', 'Aprueba hasta $300 millones y ve el tablero'],
  ['director.felipe', 'Director financiero', 'Contabilidad, tesorería, presupuesto y conciliación'],
  ['riesgos.carla', 'Oficial de riesgos', 'Alertas de fraude y AML'],
  ['seguridad.diego', 'Oficial de seguridad', 'Usuarios, bloqueos y auditoría'],
  ['auditor.sofia', 'Auditor interno', 'Trazabilidad y cadena de auditoría'],
  ['admin.ti', 'Administrador de TI', 'Salud de los microservicios'],
];

export default function Login({ entrar }: { entrar: (s: { token: string; usuario: Usuario }) => void }) {
  const [usuario, setUsuario] = useState('');
  const [clave, setClave] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [desafio, setDesafio] = useState<{ id_desafio: string; destino: string; codigo_demo?: string } | null>(null);
  const [codigo, setCodigo] = useState('');

  async function ingresar(u = usuario, c = clave) {
    setOcupado(true);
    setError(null);
    try {
      const d = await api('/auth/login', 'POST', { usuario: u, clave: c });
      setDesafio(d);
      setCodigo('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  async function verificar() {
    setOcupado(true);
    setError(null);
    try {
      entrar(await api('/auth/mfa', 'POST', { id_desafio: desafio!.id_desafio, codigo }));
    } catch (e) {
      setError((e as Error).message);
      if ((e as Error).message.includes('venció')) setDesafio(null);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="login">
      <section className="login-panel">
        <div className="marca grande">
          <span className="logo" aria-hidden="true">
            <svg viewBox="0 0 32 32"><path d="M8 13l8-5 8 5v1H8zM10 15h2v7h-2zM15 15h2v7h-2zM20 15h2v7h-2zM8 23h16v2H8z" fill="currentColor" /></svg>
          </span>
          <div>
            <strong>ERP Bancario Integral Cloud</strong>
            <small>Core Banking + ERP corporativo · arquitectura limpia</small>
          </div>
        </div>
        {desafio ? (
          <form onSubmit={(e) => { e.preventDefault(); verificar(); }} className="formulario">
            <h2>Verificación en dos pasos</h2>
            <p className="tenue">Enviamos un código de 6 dígitos por {desafio.destino} de <strong>{usuario}</strong>. Vence en 5 minutos.</p>
            {desafio.codigo_demo && (
              <div className="aviso aviso-ok">SMS simulado del prototipo: su código es <strong>{desafio.codigo_demo}</strong></div>
            )}
            <Campo etiqueta="Código">
              <input value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric"
                autoComplete="one-time-code" autoFocus required />
            </Campo>
            <Aviso mensaje={error} />
            <div className="acciones">
              <button className="primario" disabled={ocupado || codigo.length !== 6}>{ocupado ? 'Verificando…' : 'Verificar'}</button>
              {desafio.codigo_demo && <button type="button" onClick={() => setCodigo(desafio.codigo_demo!)}>Usar el código</button>}
              <button type="button" className="enlace" onClick={() => { setDesafio(null); setError(null); }}>Volver</button>
            </div>
          </form>
        ) : (
        <form onSubmit={(e) => { e.preventDefault(); ingresar(); }} className="formulario">
          <Campo etiqueta="Usuario"><input value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" required /></Campo>
          <Campo etiqueta="Clave"><input type="password" value={clave} onChange={(e) => setClave(e.target.value)} autoComplete="current-password" required /></Campo>
          <Aviso mensaje={error} />
          <button className="primario" disabled={ocupado}>{ocupado ? 'Validando…' : 'Iniciar sesión'}</button>
          <p className="tenue">Clave + código de un solo uso (MFA). El API Gateway valida el JWT de cada petición. Cinco claves erradas bloquean el usuario.</p>
        </form>
        )}
      </section>
      <section className="login-demo">
        <h2>Entrar como un actor</h2>
        <p className="tenue">Prototipo con datos de demostración. Clave de todos: <code>demo123</code></p>
        <ul>
          {DEMO.map(([u, rol, que]) => (
            <li key={u}>
              <button disabled={ocupado} onClick={() => { setUsuario(u); setClave('demo123'); ingresar(u, 'demo123'); }}>
                <strong>{rol}</strong>
                <span>{que}</span>
                <code>{u}</code>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
