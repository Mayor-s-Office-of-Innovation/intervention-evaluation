import { baseTiles } from '../../shared/basemap.js';

export function areaPicker(el, initial, onPick) {
  if (!window.L) {
    el.textContent = 'Map unavailable. You can still search by address or cross streets.';
    el.classList.add('padded');
    return () => {};
  }
  const map = L.map(el,{scrollWheelZoom:false,zoomSnap:0.25,minZoom:11,maxZoom:19}).setView(initial,15);
  baseTiles(map);
  const circle = L.circle(initial,{color:'#007773',weight:2,fillOpacity:0.13}).addTo(map);
  const marker = L.marker(initial,{draggable:true,title:'Move search center',alt:'Search center',
    icon:L.divIcon({className:'',html:'<div class="place-pin"></div>',iconSize:[29,35],iconAnchor:[14,34]})
  }).addTo(map);
  function place({lat,lng}) {
    onPick({lat,lng,name:'Map pin'});
  }
  marker.on('dragend',()=>place(marker.getLatLng()));
  map.on('click',e=>place(e.latlng));
  function fit() {
    map.fitBounds(circle.getBounds(),{padding:[18,18],animate:false,maxZoom:18});
  }
  new ResizeObserver(()=>{
    map.invalidateSize({pan:false});
    fit();
  }).observe(el);
  return (point,radius)=>{
    marker.setLatLng(point);
    circle.setLatLng(point).setRadius(radius);
    fit();
  };
}
