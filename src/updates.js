/* Service worker : enregistrement, détection d'une nouvelle version, clic sur une notification. */
import { say } from './ctx.js';

function tell() {
  if (typeof window.PX_onUpdate === 'function') window.PX_onUpdate();
  else say('Nouvelle version disponible : ferme et rouvre l\'application');
}

async function start() {
  const sw = navigator.serviceWorker;
  let had = !!sw.controller, told = false;
  sw.addEventListener('controllerchange', () => {
    // Le tout premier contrôle est l'installation, pas une mise à jour.
    if (had && !told) { told = true; tell(); }
    had = true;
  });
  sw.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'px-open' && typeof window.PX_onOpen === 'function') window.PX_onOpen(e.data);
  });
  const reg = await sw.register('sw.js');
  let last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < 15 * 60e3) return;
    last = Date.now();
    reg.update().catch(() => {});
  });
}

if ('serviceWorker' in navigator) {
  const go = () => start().catch((e) => console.warn('Mode hors ligne indisponible :', e));
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
}
