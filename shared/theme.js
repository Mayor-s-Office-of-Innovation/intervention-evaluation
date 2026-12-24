// Run before styles load so the page and map tiles start in the same theme.
// A manual preview follows this tab across dashboards. Ignore the old permanent
// localStorage override, which could mask system changes across browser sessions.
(() => {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const key = 'dashboard-theme-preview';
  const toggle = document.createElement('button');
  toggle.id = 'theme-toggle';
  toggle.className = 'theme-toggle';
  toggle.type = 'button';

  function apply(dark) {
    const mode = dark ? 'dark' : 'light';
    root.classList.toggle('wa-dark', dark);
    root.classList.toggle('wa-light', !dark);
    root.style.colorScheme = mode;
    toggle.textContent = dark ? '☀' : '☾';
    const target = dark ? 'light' : 'dark';
    toggle.title = dark === system.matches
      ? 'Switch to ' + target + ' mode (following OS)'
      : 'Use system theme (' + target + ')';
    toggle.setAttribute('aria-label', toggle.title);
    window.dispatchEvent(new CustomEvent('themechange'));
  }

  function select(dark) {
    try {
      if (dark === system.matches) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, dark ? 'dark' : 'light');
    } catch { /* The toggle still works on this page when storage is disabled. */ }
    apply(dark);
  }

  function restore() {
    let preview;
    try { preview = sessionStorage.getItem(key); } catch { /* Follow the OS. */ }
    apply(preview === 'dark' || preview === 'light' ? preview === 'dark' : system.matches);
  }

  restore();
  system.addEventListener('change', () => select(system.matches));
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
  toggle.addEventListener('click', () => select(!root.classList.contains('wa-dark')));
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(toggle));
})();
