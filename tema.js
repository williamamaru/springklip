// Lyst eller mørkt udseende, valgt på denne enhed. Køres før siden tegnes, så den ikke blinker.
{
  const KEY = 'springklip.tema', mq = matchMedia('(prefers-color-scheme: dark)');
  const get = () => { try { const v = localStorage.getItem(KEY); return ['lys', 'moerk', 'auto'].includes(v) ? v : 'lys'; } catch { return 'lys'; } };
  const use = () => {
    const v = get(), dark = v === 'moerk' || (v === 'auto' && mq.matches);
    document.documentElement.dataset.tema = dark ? 'moerk' : 'lys';
    const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#142536' : '#ffffff';
  };
  window.springklipTema = { get, set: (v) => { try { localStorage.setItem(KEY, v); } catch {} use(); } };
  mq.addEventListener?.('change', use); addEventListener('storage', (e) => { if (e.key === KEY) use(); });
  use();
}
