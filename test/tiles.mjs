import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
const p = await b.newPage({ viewport: { width: 1600, height: 300 } });
const urls = {
  osm: 'https://tile.openstreetmap.org/17/109020/67412.png',
  esriDark: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/17/67412/109020',
  esriStreet: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/17/67412/109020',
  esriSat: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/17/67412/109020',
  cartoDark: 'https://a.basemaps.cartocdn.com/dark_all/17/109020/67412.png', cartoLight: 'https://a.basemaps.cartocdn.com/rastertiles/voyager/17/109020/67412.png',
  googleSat: 'https://mt1.google.com/vt/lyrs=y&x=109020&y=67412&z=17'
};
await p.setContent(`<body style="margin:0;display:flex;gap:4px;background:#888">${Object.entries(urls).map(([k,u])=>`<div><img src="${u}" width=256 height=256><div>${k}</div></div>`).join('')}</body>`);
await p.waitForTimeout(5000);
await p.screenshot({ path: '/tmp/tiles.png' });
await b.close();
