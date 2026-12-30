const TILE_LIGHT = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=cb1_345x_1_c35f447893a720bcee1599fe';
const TILE_DARK = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=cb1_345x_1_c35f447893a720bcee1599fe';
const TILE_OPTS = {
  subdomains: 'abcd',
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
};

const isDark = () => document.documentElement.classList.contains('wa-dark');
const tileUrl = () => (isDark() ? TILE_DARK : TILE_LIGHT);

// Some maps follow the system setting and others also have a manual toggle.
export function baseTiles(map) {
  let current = tileUrl();
  const layer = L.tileLayer(current, TILE_OPTS).addTo(map);
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  // Redrawing in place can request fractional tile numbers at non-integer
  // zoom levels. Remount to let Leaflet choose its integer tile level.
  const update = () => {
    if (current === tileUrl()) return;
    current = tileUrl();
    layer.remove().setUrl(current,true).addTo(map);
  };
  media.addEventListener('change',update);
  window.addEventListener('themechange',update);
  map.once('unload',()=>{
    media.removeEventListener('change',update);
    window.removeEventListener('themechange',update);
  });
  return layer;
}
