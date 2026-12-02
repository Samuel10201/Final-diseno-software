// Tema del portal: claro por defecto; la elección del usuario se guarda en el navegador.
import { useSyncExternalStore } from 'react';

export type Tema = 'claro' | 'oscuro';
const CLAVE = 'erp-tema';
const oyentes = new Set<() => void>();

const temaActual = (): Tema => (document.documentElement.dataset.tema === 'oscuro' ? 'oscuro' : 'claro');

function aplicar(tema: Tema): void {
  document.documentElement.dataset.tema = tema;
  oyentes.forEach((avisar) => avisar());
}

// El teléfono simulado es otro documento del mismo origen: recibe el cambio por el evento storage.
window.addEventListener('storage', (e) => {
  if (e.key === CLAVE) aplicar(e.newValue === 'oscuro' ? 'oscuro' : 'claro');
});

function suscribir(avisar: () => void): () => void {
  oyentes.add(avisar);
  return () => oyentes.delete(avisar);
}

/** Devuelve el tema y la función que lo alterna. */
export function useTema(): [Tema, () => void] {
  const tema = useSyncExternalStore(suscribir, temaActual);
  return [tema, () => {
    const nuevo: Tema = tema === 'claro' ? 'oscuro' : 'claro';
    localStorage.setItem(CLAVE, nuevo);
    aplicar(nuevo);
  }];
}
