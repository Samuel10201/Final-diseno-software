// Teléfono simulado. La pantalla es el mismo portal en un iframe: así las medidas, los diálogos
// y el desplazamiento se comportan como en un teléfono real de 390 px de ancho.
import { useEffect, useState } from 'react';

const PARAMETRO = 'telefono';
const ANCHO = 390;
const ALTO = { min: 680, max: 844 };
const BORDE = 24; // marco del equipo, arriba y abajo
const MARGEN = 48;

/** Indica si este documento es la pantalla del teléfono simulado. */
export const EN_TELEFONO = window.self !== window.top && new URLSearchParams(window.location.search).has(PARAMETRO);

const hora = () => new Date().toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit', hour12: false });

export default function Telefono() {
  const [ventana, setVentana] = useState(window.innerHeight);
  const [reloj, setReloj] = useState(hora());
  useEffect(() => {
    const medir = () => setVentana(window.innerHeight);
    const t = setInterval(() => setReloj(hora()), 10_000);
    window.addEventListener('resize', medir);
    return () => { window.removeEventListener('resize', medir); clearInterval(t); };
  }, []);

  // El alto se ajusta a la ventana y solo se reduce la escala cuando no cabe ni el teléfono más bajo.
  const libre = ventana - MARGEN - BORDE;
  const alto = Math.round(Math.min(ALTO.max, Math.max(ALTO.min, libre)));
  const escala = Math.min(1, Math.max(0.6, libre / alto));

  return (
    <div style={{ width: (ANCHO + BORDE) * escala, height: (alto + BORDE) * escala }}>
      <div className="telefono" style={{ width: ANCHO + BORDE, height: alto + BORDE, transform: `scale(${escala})` }}>
        <iframe title="App móvil del banco" src={`/?${PARAMETRO}`} />
        <div className="telefono-estado" aria-hidden="true">
          <span>{reloj}</span>
          <span className="telefono-isla" />
          <svg viewBox="0 0 52 14" fill="currentColor">
            <path d="M0 9h3v4H0zM5 6h3v7H5zM10 3h3v10h-3zM15 0h3v13h-3z" />
            <rect x="25.5" y="1.5" width="22" height="11" rx="3" fill="none" stroke="currentColor" /><rect x="27.5" y="3.5" width="16" height="7" rx="1.5" /><path d="M49 5h2v4h-2z" />
          </svg>
        </div>
        <div className="telefono-indicador" aria-hidden="true" />
      </div>
    </div>
  );
}
