/* ============================================================
   行程規劃 Trip Planner
   - Leaflet map (OpenStreetMap / satellite tiles)
   - Search: Google Places (New) if connected, else Photon + Nominatim (OSM)
             + paste Google Maps links / coordinates + recent places
   - Routes: Google Routes API (traffic, transit) if connected, else OSRM
   - Everything saved to localStorage
   ============================================================ */

const COLORS = ['#e6194b', '#2e9e44', '#4363d8', '#f58231', '#911eb4', '#0fa3b1', '#d6336c', '#9a6324', '#469990', '#800000', '#5f3dc4', '#e67700'];
const MODES = {
  car:     { icon: '🚗', label: '駕車',     osrm: 'routed-car',  google: 'DRIVE',   gmaps: 'driving' },
  foot:    { icon: '🚶', label: '步行',     osrm: 'routed-foot', google: 'WALK',    gmaps: 'walking' },
  bike:    { icon: '🚲', label: '單車',     osrm: 'routed-bike', google: 'BICYCLE', gmaps: 'bicycling' },
  transit: { icon: '🚇', label: '公共交通', google: 'TRANSIT', gmaps: 'transit', googleOnly: true },
  plane:   { icon: '✈️', label: '飛機',     gmaps: 'driving' },
  custom:  { icon: '✏️', label: '自訂',     gmaps: 'transit' },
};
const STORE = 'tripPlanner.v1';
const CACHE = 'tripPlanner.routes.v2';
const SETTINGS = 'tripPlanner.settings.v1';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const PHOTON = 'https://photon.komoot.io/api/';
const LANG = 'zh-HK,zh-TW,zh,en';
const CAN_PROXY = location.protocol.startsWith('http') && /^(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);

const uid = () => Math.random().toString(36).slice(2, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = sel => document.querySelector(sel);

/* ---------------- Settings & i18n ---------------- */
let settings = { googleKey: '', gSearch: true, gRoutes: true, recent: [], mapStyle: 'clean', lang: 'zh' };
try { settings = { ...settings, ...(JSON.parse(localStorage.getItem(SETTINGS)) || {}) }; } catch {}
const saveSettings = () => localStorage.setItem(SETTINGS, JSON.stringify(settings));
const isEn = () => settings.lang === 'en';
const T = (zh, en) => (settings.lang === 'en' ? en : zh);
const apiLang = () => (isEn() ? 'en' : 'zh-HK');
const modeLabel = k => (isEn() ? ({ car: 'Drive', foot: 'Walk', bike: 'Bike', transit: 'Transit', plane: 'Flight', custom: 'Custom' }[k] || k) : (MODES[k]?.label || k));
const googleSearchOn = () => CAN_PROXY && !!settings.googleKey && settings.gSearch;
const googleRoutesOn = () => CAN_PROXY && !!settings.googleKey && settings.gRoutes;

function applyStaticI18n() {
  document.documentElement.lang = isEn() ? 'en' : 'zh-HK';
  document.title = T('行程規劃 Trip Planner', 'Trip Planner');
  $('#tripName').placeholder = T('行程名稱', 'Trip Name');
  const sdLabel = $('.start-date');
  if (sdLabel && sdLabel.firstChild) sdLabel.firstChild.textContent = T('出發日期 ', 'Start Date ');
  const saLabel = $('.chk');
  if (saLabel && saLabel.lastChild) saLabel.lastChild.textContent = T(' 顯示所有日子路線', ' Show all days');
  $('#btnAiPlanner').textContent = T('✨ AI 規劃', '✨ AI Plan');
  $('#btnTimelapse').textContent = T('▶ 縮時回顧', '▶ Timelapse');
  $('#btnTripMode').textContent = tripMode ? T('✏️ 返回編輯', '✏️ Editor') : T('📖 小冊子', '📖 Booklet');
  $('#btnFootprints').textContent = T('🌍 我的足跡', '🌍 Footprints');
  $('#btnSettings').textContent = T('⚙ 設定', '⚙ Settings');
  $('#btnExportMenu').textContent = T('⬇ 匯出 ▾', '⬇ Export ▾');
  $('#btnImport').textContent = T('⬆ 匯入行程 (JSON)', '⬆ Import Trip (JSON)');
  $('#btnReset').textContent = T('🗑 重設行程', '🗑 Reset Trip');
  const lblData = $('#lblDataMgmt'); if (lblData) lblData.textContent = T('行程資料管理', 'Trip Data');
  $('#btnExportWord').innerHTML = T('📝 小冊子 Word 檔 (.doc)<small>可編輯旅遊書（含相片同建議）</small>', '📝 Booklet Word (.doc)<small>Editable travel guide with photos & tips</small>');
  $('#btnExportPdf').innerHTML = T('📄 小冊子 PDF 檔 (.pdf)<small>一鍵直接下載 A4 旅遊書</small>', '📄 Booklet PDF (.pdf)<small>Direct A4 booklet download</small>');
  $('#btnExport').innerHTML = T('💾 行程備份 (JSON)<small>可傳俾手機／旅伴重新匯入</small>', '💾 Trip Backup (JSON)<small>Transfer or restore later</small>');
  $('#btnKml').innerHTML = T('🗺 Google 我的地圖 (KML)<small>匯入 Google My Maps 用</small>', '🗺 Google My Maps (KML)<small>Import into Google My Maps</small>');
  const adderTitle = $('.adder-title');
  if (adderTitle && adderTitle.firstChild) adderTitle.firstChild.textContent = T('加地點到 ', 'Add stop to ');
  $('#search').placeholder = T('🔍 搜尋地點、地址，或貼上 Google Maps 連結 / 座標', '🔍 Search place, address, or paste Google Maps link / coords');
  $('#btnPin').textContent = pinMode ? T('📍 篤 pin 模式（再撳關閉）', '📍 Pin mode (click to stop)') : T('📍 喺地圖篤 pin 加地點', '📍 Drop pin on map');
  $('#btnAddDay').textContent = T('＋ 新增一日', '＋ Add Day');
  const hint = $('.hint');
  if (hint) hint.innerHTML = T(
    '提示：拖動站點可以重新排序（跨日都得）；拖動地圖上嘅 pin 可以微調位置。<br>免費模式用 OpenStreetMap 計路線（唔包實時交通）。喺 ⚙ 設定連接 Google 後，可用 Google 搜尋、實時交通同 🚇 公共交通。',
    'Tip: Drag stops to reorder (even across days); drag map pins to fine-tune positions.<br>Free mode uses OpenStreetMap routing. Connect Google in ⚙ Settings for Google Search, live traffic & 🚇 Transit.'
  );
  // Map mode buttons
  const mm = { clean: T('🛣 簡潔', '🛣 Clean'), minimal: T('⬜ 極簡道路', '⬜ Minimal'), osm: T('🗺 詳細', '🗺 Detail'), sat: T('🛰 衛星', '🛰 Satellite') };
  document.querySelectorAll('#mapModes button[data-map]').forEach(b => { if (mm[b.dataset.map]) b.textContent = mm[b.dataset.map]; });
  // Booklet toolbar
  $('#btnExitTrip').textContent = T('← 返回編輯', '← Back to Editor');
  $('#tripToolbarTitle').textContent = T('📖 旅遊小冊子 · 行程表預覽', '📖 Travel Booklet Preview');
  $('#btnTripEdit').textContent = tripEditMode ? T('✅ 完成編輯', '✅ Done Editing') : T('✏️ 編輯', '✏️ Edit');
  $('#btnRefreshInfo').textContent = T('🔄 刷新小冊子', '🔄 Refresh Booklet');
  $('#btnTripWord').textContent = T('📝 匯出 Word', '📝 Export Word');
  $('#btnPrintPdf').textContent = T('📄 一鍵匯出 PDF', '📄 Export PDF');
  // Settings modal
  $('#settingsTitle').textContent = T('⚙ 設定 · 語言與 Google Maps', '⚙ Settings · Language & Google Maps');
  $('#gTest').textContent = T('🧪 測試連接', '🧪 Test Connection');
  $('#gClear').textContent = T('移除 Key', 'Remove Key');
  $('#gSave').textContent = T('儲存', 'Save');
  // AI modal
  const aiH2 = $('#aiModal h2'); if (aiH2) aiH2.textContent = T('✨ AI 行程規劃師', '✨ AI Trip Planner');
  $('#aiCancel').textContent = T('取消', 'Cancel');
  $('#aiGenerate').textContent = T('✨ 生成行程提案', '✨ Generate Proposal');
  // Proposal banner
  $('#btnProposalAccept').textContent = T('✅ 套用此提案', '✅ Accept Proposal');
  $('#btnProposalTweak').textContent = T('🔄 調整再生成', '🔄 Regenerate');
  $('#btnProposalDiscard').textContent = T('✕ 取消並還原', '✕ Discard & Restore');
  // Footprints overlay
  $('#btnExitFp').textContent = T('← 返回行程', '← Back to Trip');
  const fpTitle = $('.fp-title'); if (fpTitle) fpTitle.textContent = T('🌍 我的世界足跡 · 永久旅遊紀錄', '🌍 My World Footprints · Permanent Travel Log');
  $('#btnFpArchiveTrip').textContent = T('📥 記錄目前行程', '📥 Save Current Trip');
  $('#btnFpExport').textContent = T('⬇ 備份', '⬇ Backup');
  $('#btnFpImport').textContent = T('⬆ 還原', '⬆ Restore');
  $('#fpSearch').placeholder = T('🔍 搜尋去過嘅城市、景點、國家…', '🔍 Search cities, landmarks, countries…');
  $('#btnFpStamp').textContent = fpStampMode ? T('🚩 插旗模式（再撳關閉）', '🚩 Flag mode (click to stop)') : T('🚩 喺世界地圖篤一下打卡', '🚩 Drop flag on world map');
  const cbLbl = $('.fp-cb-lbl'); if (cbLbl) cbLbl.textContent = T('🚩 旗色', '🚩 Flag');
  // Home page i18n
  if ($('#btnGoHome')) $('#btnGoHome').textContent = T('🏠 主頁', '🏠 Home');
  if ($('#btnSaveTrip')) $('#btnSaveTrip').textContent = T('💾 儲存', '💾 Save');
  if ($('#homeSubText')) $('#homeSubText').textContent = T('3D 旅遊行程規劃', '3D Trip Planner');
  if ($('#btnHomeFootprints')) $('#btnHomeFootprints').textContent = T('🚩 我的足跡', '🚩 Footprints');
  if ($('#btnHomeSettings')) $('#btnHomeSettings').textContent = T('⚙ 設定', '⚙ Settings');
  if ($('#htpTitle')) $('#htpTitle').textContent = T('📂 已儲存行程', '📂 Saved Trips');
  if ($('#btnHomeNewTrip')) $('#btnHomeNewTrip').textContent = T('＋ 新行程', '＋ New Trip');
  if ($('#btnHomeAiTrip')) $('#btnHomeAiTrip').textContent = T('✨ AI 規劃', '✨ AI Plan');
  if ($('#htpFoot')) $('#htpFoot').textContent = T('拖動旋轉 3D 地球 · 滾輪縮放 · 撳行程進入規劃頁面', 'Drag to rotate 3D Earth · Scroll to zoom · Click a trip to plan');
  if ($('#hqsTitle')) $('#hqsTitle').textContent = T('🔍 快速查路線（邊度去邊度）', '🔍 Quick Route Lookup (From → To)');
  if ($('#hqsFrom')) $('#hqsFrom').placeholder = T('起點（例如：名古屋車站）', 'From (e.g. Nagoya Station)');
  if ($('#hqsTo')) $('#hqsTo').placeholder = T('目的地（例如：白川鄉）', 'To (e.g. Shirakawa-go)');
  if ($('#btnHqsGo')) $('#btnHqsGo').textContent = T('查詢', 'Go');
}

async function gFetch(path, { method = 'GET', body, fieldMask } = {}) {
  const headers = { 'X-Goog-Api-Key': settings.googleKey };
  if (fieldMask) headers['X-Goog-FieldMask'] = fieldMask;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch('/gproxy/' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok || data.error) throw new Error(data.error?.message || 'HTTP ' + res.status);
  return data;
}

/* ---------------- State ---------------- */
function defaultState() {
  return { id: uid(), name: '我的行程', startDate: '', days: [], activeDayId: null, showAll: false };
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s && !s.id) s.id = uid();
    return s;
  } catch { return null; }
}
let state = load() || defaultState();

/* ---------------- Multi-Trip Saved Library ---------------- */
const LIB_STORE = 'tripPlanner.library.v1';
let tripLibrary = [];
try { tripLibrary = JSON.parse(localStorage.getItem(LIB_STORE)) || []; } catch { tripLibrary = []; }
const saveLibrary = () => localStorage.setItem(LIB_STORE, JSON.stringify(tripLibrary));

function syncCurrentToLibrary(forceAdd) {
  if (!state.id) state.id = uid();
  const totalStops = (state.days || []).reduce((a, d) => a + (d.stops?.length || 0), 0);
  const idx = tripLibrary.findIndex(x => x.id === state.id);
  if (idx < 0 && !forceAdd) return;
  if (idx < 0 && totalStops === 0 && !forceAdd) return;
  let cover = '';
  for (const d of (state.days || [])) {
    for (const s of (d.stops || [])) { if (s.photo && !isBadPhotoUrl(s.photo)) { cover = s.photo; break; } }
    if (cover) break;
  }
  const entry = {
    id: state.id,
    name: (state.name || T('未命名行程', 'Untitled Trip')).trim(),
    startDate: state.startDate || '',
    daysCount: (state.days || []).length,
    stopsCount: totalStops,
    cover,
    updatedAt: Date.now(),
    data: JSON.parse(JSON.stringify(state)),
  };
  if (idx >= 0) tripLibrary[idx] = entry;
  else tripLibrary.unshift(entry);
  saveLibrary();
}

function save() {
  localStorage.setItem(STORE, JSON.stringify(state));
  // Auto-sync if this trip is already in the saved library
  if (tripLibrary.some(x => x.id === state.id)) syncCurrentToLibrary(false);
}

const activeDay = () => state.days.find(d => d.id === state.activeDayId) || null;
const findDay = id => state.days.find(d => d.id === id);

function newDay() {
  const used = state.days.map(d => d.color);
  const color = COLORS.find(c => !used.includes(c)) || COLORS[state.days.length % COLORS.length];
  const prev = state.days[state.days.length - 1];
  return { id: uid(), color, startTime: '09:00', defaultMode: prev?.defaultMode || 'car', collapsed: false, stops: [] };
}

/* ---------------- Time helpers ---------------- */
const toMin = hhmm => { const [h, m] = (hhmm || '09:00').split(':').map(Number); return h * 60 + (m || 0); };
function fmtClock(min, plain) {
  if (min == null || isNaN(min)) return '--:--';
  const day = Math.floor(min / 1440), m = ((Math.round(min) % 1440) + 1440) % 1440;
  const s = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  return day > 0 ? (plain ? `${s} (+${day})` : `${s}<sup>+${day}</sup>`) : s;
}
function fmtDur(min) {
  if (min == null) return '—';
  min = Math.round(min);
  const h = Math.floor(min / 60), m = min % 60;
  if (isEn()) return h ? `${h}h${m ? ' ' + m + 'm' : ''}` : `${m} min`;
  return h ? `${h} 小時${m ? ' ' + m + ' 分' : ''}` : `${m} 分鐘`;
}
function dayIsoDate(i) {
  if (!state.startDate) return '';
  const d = new Date(state.startDate + 'T00:00:00');
  d.setDate(d.getDate() + i);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dayDate(i) {
  if (!state.startDate) return '';
  const d = new Date(state.startDate + 'T00:00:00');
  d.setDate(d.getDate() + i);
  if (isEn()) {
    const mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
    const wk = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()];
    return `${mon} ${d.getDate()} (${wk})`;
  }
  const wk = '日一二三四五六'[d.getDay()];
  return `${d.getMonth() + 1}月${d.getDate()}日 (${wk})`;
}

/* ---------------- Weather Forecast (Open-Meteo, free & no key) ---------------- */
const weatherCache = {};
const weatherPending = new Set();

function wmoInfo(code) {
  if (code === 0) return { icon: '☀️', label: T('晴朗', 'Clear') };
  if (code <= 2) return { icon: '⛅', label: T('少雲', 'Partly Cloudy') };
  if (code === 3) return { icon: '☁️', label: T('多雲', 'Cloudy') };
  if (code === 45 || code === 48) return { icon: '🌫', label: T('有霧', 'Foggy') };
  if (code >= 51 && code <= 57) return { icon: '🌦', label: T('微雨', 'Drizzle') };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { icon: '🌧', label: T('有雨', 'Rain') };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: '❄️', label: T('落雪', 'Snow') };
  if (code >= 95) return { icon: '⛈', label: T('雷雨', 'Thunderstorm') };
  return { icon: '🌤', label: T('多雲', 'Cloudy') };
}

function dayWeatherSpot(day) {
  if (!day.stops?.length) return null;
  const sights = day.stops.filter(s => !s.isHotel && !(s.name || '').startsWith('🏨'));
  return sights[0] || day.stops[0];
}

function getDayWeather(day, di) {
  const spot = dayWeatherSpot(day);
  if (!spot) return null;
  const iso = dayIsoDate(di) || new Date().toISOString().slice(0, 10);
  const key = `${(+spot.lat).toFixed(2)},${(+spot.lng).toFixed(2)}|${iso}`;
  if (weatherCache[key]) return weatherCache[key];
  if (!weatherPending.has(key)) {
    weatherPending.add(key);
    fetchDayWeather(key, spot.lat, spot.lng, iso);
  }
  return null;
}

async function fetchDayWeather(key, lat, lng, iso) {
  try {
    const todayMs = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z').getTime();
    const targetMs = new Date(iso + 'T00:00:00Z').getTime();
    const diffDays = Math.round((targetMs - todayMs) / 86400000);
    let url, note = '';
    if (diffDays >= 0 && diffDays <= 15) {
      url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&start_date=${iso}&end_date=${iso}`;
    } else {
      // Far future or past: use same calendar date from last year for realistic seasonal climate
      const d = new Date(iso + 'T00:00:00Z');
      const nowYear = new Date().getUTCFullYear();
      let refYear = d.getUTCFullYear();
      while (new Date(Date.UTC(refYear, d.getUTCMonth(), d.getUTCDate())).getTime() > todayMs - 5 * 86400000) refYear--;
      const refIso = `${refYear}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&start_date=${refIso}&end_date=${refIso}`;
      note = T('往年同期', 'Hist. Avg');
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    const daily = d.daily || {};
    const tMax = daily.temperature_2m_max?.[0];
    const tMin = daily.temperature_2m_min?.[0];
    const code = daily.weather_code?.[0] ?? 2;
    const rain = daily.precipitation_probability_max?.[0];
    if (tMax != null && tMin != null) {
      const info = wmoInfo(code);
      weatherCache[key] = {
        icon: info.icon, label: info.label,
        min: Math.round(tMin), max: Math.round(tMax),
        avg: (tMin + tMax) / 2,
        rain: rain != null ? Math.round(rain) : null,
        note,
      };
    }
  } catch {
    // silently ignore transient weather network errors
  } finally {
    weatherPending.delete(key);
    scheduleRender();
  }
}

function tripAvgWeather() {
  const list = state.days.map((d, i) => getDayWeather(d, i)).filter(Boolean);
  if (!list.length) return null;
  const avg = list.reduce((a, w) => a + w.avg, 0) / list.length;
  const min = Math.min(...list.map(w => w.min));
  const max = Math.max(...list.map(w => w.max));
  return { avg: Math.round(avg), min, max, count: list.length };
}

function fmtWxShort(w) {
  if (!w) return '';
  return `${w.icon} ${w.min}°–${w.max}°C${w.rain != null && w.rain >= 20 ? ' · ☔' + w.rain + '%' : ''}${w.note ? ' (' + w.note + ')' : ''}`;
}
// absolute Date for "day index + minutes from midnight" (needs trip start date)
function absDate(di, min) {
  if (!state.startDate || min == null) return null;
  const d = new Date(state.startDate + 'T00:00:00');
  d.setDate(d.getDate() + di);
  d.setMinutes(Math.round(min));
  return d;
}

/* ---------------- Route cache + queue ---------------- */
let routeCache = {};
try { routeCache = JSON.parse(localStorage.getItem(CACHE)) || {}; } catch { routeCache = {}; }
const routeErrors = {};
const pending = new Set();
const queue = [];
let pumping = false;

function saveCache() {
  const keys = Object.keys(routeCache);
  if (keys.length > 300) keys.slice(0, keys.length - 300).forEach(k => delete routeCache[k]);
  try { localStorage.setItem(CACHE, JSON.stringify(routeCache)); }
  catch { routeCache = {}; localStorage.removeItem(CACHE); }
}
const ll = p => `${(+p.lat).toFixed(5)},${(+p.lng).toFixed(5)}`;
const routeKey = (prov, mode, a, b, dep) => `${prov}|${mode}|${ll(a)}|${ll(b)}|${dep || ''}`;

function requestRoute(k, job) {
  if (routeCache[k] || routeErrors[k] || pending.has(k)) return;
  pending.add(k);
  queue.push({ k, ...job });
  pump();
}
async function pump() {
  if (pumping) return;
  pumping = true;
  while (queue.length) {
    const j = queue.shift();
    try {
      routeCache[j.k] = j.prov === 'g' ? await googleRoute(j) : await osrmRoute(j);
      saveCache();
    } catch (e) {
      routeErrors[j.k] = String(e.message || e);
    }
    pending.delete(j.k);
    scheduleRender();
    await sleep(150);
  }
  pumping = false;
}

async function osrmRoute(j) {
  const url = `https://routing.openstreetmap.de/${MODES[j.mode].osrm}/route/v1/driving/` +
    `${j.a.lng},${j.a.lat};${j.b.lng},${j.b.lat}?overview=full&geometries=geojson`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  if (data.code !== 'Ok' || !data.routes?.length) throw new Error(data.message || data.code || '搵唔到路線');
  const r = data.routes[0];
  return {
    min: Math.max(1, Math.round(r.duration / 60)),
    km: r.distance / 1000,
    coords: r.geometry.coordinates.map(c => [+c[1].toFixed(5), +c[0].toFixed(5)]),
  };
}

const VEH = { SUBWAY: '🚇', METRO_RAIL: '🚇', HEAVY_RAIL: '🚆', RAIL: '🚆', COMMUTER_TRAIN: '🚆', HIGH_SPEED_TRAIN: '🚄', LONG_DISTANCE_TRAIN: '🚆', BUS: '🚌', INTERCITY_BUS: '🚌', TROLLEYBUS: '🚎', TRAM: '🚋', LIGHT_RAIL: '🚈', MONORAIL: '🚝', FERRY: '⛴', CABLE_CAR: '🚡', GONDOLA_LIFT: '🚠', FUNICULAR: '🚞', SHARE_TAXI: '🚐' };

async function googleRoute(j) {
  const pt = p => ({ location: { latLng: { latitude: +p.lat, longitude: +p.lng } } });
  const body = {
    origin: pt(j.a), destination: pt(j.b),
    travelMode: MODES[j.mode].google,
    languageCode: 'zh-HK', units: 'METRIC',
  };
  if (j.mode === 'car') body.routingPreference = j.dep ? 'TRAFFIC_AWARE' : 'TRAFFIC_UNAWARE';
  if (j.dep) body.departureTime = j.dep;
  const data = await gFetch('routes/directions/v2:computeRoutes', {
    method: 'POST', body,
    fieldMask: 'routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.legs.steps.transitDetails.transitLine,routes.legs.steps.travelMode',
  });
  const r = data.routes?.[0];
  if (!r) {
    if (j.mode === 'transit') {
      let km = haversineKm(j.a, j.b);
      let coords = [[j.a.lat, j.a.lng], [j.b.lat, j.b.lng]];
      // Follow the real land/bridge/coastal corridor (try Google DRIVE first, then OSRM) so train paths NEVER cut across the sea!
      try {
        const drvData = await gFetch('routes/directions/v2:computeRoutes', {
          method: 'POST',
          body: { origin: pt(j.a), destination: pt(j.b), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE', units: 'METRIC' },
          fieldMask: 'routes.distanceMeters,routes.polyline.encodedPolyline',
        });
        const dr = drvData.routes?.[0];
        const pts = dr?.polyline?.encodedPolyline ? decodePolyline(dr.polyline.encodedPolyline) : [];
        if (pts.length > 2) { coords = pts; km = (dr.distanceMeters || km * 1000) / 1000; }
      } catch {}
      if (coords.length <= 2) {
        try {
          const land = await osrmRoute({ ...j, mode: 'car' });
          if (land?.coords?.length > 2) { coords = land.coords; km = land.km || km; }
        } catch {}
      }
      const est = km > 30 ? Math.max(25, Math.round((km / 68) * 60 + 15)) : Math.max(10, Math.round((km / 22) * 60 + 8));
      const inJapan = j.a.lat >= 24 && j.a.lat <= 46 && j.a.lng >= 122 && j.a.lng <= 146;
      return {
        min: est, km, coords,
        estimated: true,
        estReason: inJapan ? T('日本鐵路不開放 API（可改分鐘）', 'Japan rail API N/A (edit min)') : T('無班次資料（可改分鐘）', 'No schedule (edit min)'),
      };
    }
    throw new Error(T('搵唔到路線', 'No route found'));
  }
  const secs = parseFloat(r.duration) || 0, stat = parseFloat(r.staticDuration) || 0;
  const out = {
    min: Math.max(1, Math.round(secs / 60)),
    km: (r.distanceMeters || 0) / 1000,
    coords: decodePolyline(r.polyline?.encodedPolyline || ''),
    google: true,
  };
  if (j.mode === 'car' && j.dep && stat && secs - stat > 120) out.traffic = Math.round((secs - stat) / 60);
  if (j.mode === 'transit') {
    const lines = [];
    (r.legs || []).forEach(l => (l.steps || []).forEach(s => {
      const tl = s.transitDetails?.transitLine;
      if (tl) lines.push(`${VEH[tl.vehicle?.type] || '🚍'} ${tl.nameShort || tl.name || ''}`.trim());
    }));
    out.transit = lines.join(' → ') || '🚶 全程步行';
  }
  return out;
}

function decodePolyline(str) {
  const pts = [];
  let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const which of [0, 1]) {
      let b, shift = 0, result = 0;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = (result & 1) ? ~(result >> 1) : (result >> 1);
      if (which === 0) lat += d; else lng += d;
    }
    pts.push([lat / 1e5, lng / 1e5]);
  }
  return pts;
}

/* ---------------- Schedule calculation ---------------- */
function haversineKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
}
function curvedArc(a, b, steps = 40) {
  const pts = [];
  const dLat = b.lat - a.lat, dLng = b.lng - a.lng;
  const dist = Math.hypot(dLat, dLng);
  const lift = Math.min(dist * 0.22, 18);
  const nx = -dLng / (dist || 1), ny = dLat / (dist || 1);
  // bend gently northward (or perpendicular) so flight arcs look natural
  const sign = nx >= 0 ? 1 : -1;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const bulge = Math.sin(Math.PI * t) * lift * sign;
    pts.push([a.lat + dLat * t + nx * bulge, a.lng + dLng * t + ny * bulge]);
  }
  return pts;
}

function transitDepartureIso(di, departMin, lng) {
  const min = Math.max(0, Math.round(departMin ?? 540)); // default 09:00
  const tzHours = Math.round((+lng || 0) / 15); // approximate local timezone from longitude
  const now = Date.now();
  let d = absDate(di, min);
  // If no startDate, or date is in the past, or > 45 days ahead (beyond Google's transit schedule window),
  // use an upcoming day at the exact planned local clock time at the destination.
  if (!d || d.getTime() < now + 120000 || d.getTime() > now + 45 * 86400000) {
    const base = new Date(now + 86400000); // tomorrow
    const utcMs = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), 0, min - tzHours * 60);
    d = new Date(utcMs);
    if (d.getTime() < now + 120000) d = new Date(d.getTime() + 86400000);
  }
  d.setMinutes(Math.round(d.getMinutes() / 15) * 15, 0, 0);
  return d.toISOString();
}

function legInfo(a, b, departMin, di) {
  const t = b.travel || { mode: 'car', custom: 30 };
  const mode = MODES[t.mode] ? t.mode : 'car';
  if (mode === 'custom') return { mode, min: Math.max(0, +t.custom || 0) };
  if (mode === 'plane') {
    const km = haversineKm(a, b);
    return { mode, min: Math.max(30, Math.round((km / 800) * 60 + 30)), km, coords: curvedArc(a, b, 36), isFlight: true };
  }
  const g = googleRoutesOn();
  if (MODES[mode].googleOnly && !g) return { mode, min: null, error: '公共交通需要連接 Google（⚙ 設定）', noRetry: true };
  const prov = g ? 'g' : 'o';
  let dep = '';
  if (prov === 'g' && mode === 'transit') {
    dep = transitDepartureIso(di, departMin, a.lng);
  } else if (prov === 'g' && mode === 'car') {
    const d = absDate(di, departMin);
    if (d) {
      d.setMinutes(Math.round(d.getMinutes() / 15) * 15, 0, 0); // 15-min buckets to reuse cache
      if (d.getTime() > Date.now() + 60000) dep = d.toISOString();
    }
  }
  const k = routeKey(prov, mode, a, b, dep);
  const c = routeCache[k];
  // Delete stale 2-point straight-line transit fallbacks so requestRoute() actually re-fetches real land routes!
  if (c && c.estimated && (!c.coords || c.coords.length <= 2)) {
    delete routeCache[k];
  } else if (c) {
    if (c.estimated && t.transitMin != null) return { mode, ...c, min: Math.max(0, +t.transitMin || 0), userEdited: true };
    return { mode, ...c };
  }
  if (routeErrors[k]) return { mode, min: null, error: routeErrors[k], key: k };
  requestRoute(k, { prov, mode, dep, a: { lat: a.lat, lng: a.lng }, b: { lat: b.lat, lng: b.lng } });
  return { mode, min: null, pending: true };
}

function computeDay(day) {
  const di = state.days.indexOf(day);
  let t = toMin(day.startTime);
  let uncertain = false, travel = 0, km = 0;
  const rows = day.stops.map((s, i) => {
    let leg = null;
    if (i > 0) {
      leg = legInfo(day.stops[i - 1], s, t, di);
      if (leg.min == null) uncertain = true; else { t += leg.min; travel += leg.min; }
      if (leg.km) km += leg.km;
    }
    const arrive = t, depart = t + Math.max(0, +s.stay || 0);
    t = depart;
    return { arrive, depart, leg, uncertain };
  });
  const end = rows.length ? rows[rows.length - 1].depart : null;
  return { rows, end, travel, km, uncertain };
}

/* ---------------- Google Maps links ---------------- */
function cleanPlaceQuery(s) {
  const raw = (s.name || '')
    .replace(/[🏨📍⭐]/g, '')
    .replace(/（(?:出發|入住|建議住宿|[^）]*機場)）/g, '')
    .replace(/建議住宿/g, '')
    .split(/[・/／]/)[0]
    .trim();
  // If the name is just raw coordinates or empty, fall back to lat,lng
  if (!raw || /^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(raw)) return `${s.lat},${s.lng}`;
  // Include short address/city context if available and not numeric coordinates
  const addr = (s.addr || '').trim();
  if (addr && !/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/.test(addr) && !addr.includes(raw)) {
    const tail = addr.split(',').slice(-2).join(' ').trim();
    if (tail) return `${raw} ${tail}`;
  }
  return raw;
}
function gmapsPlaceUrl(s) {
  if (s.gUri) return s.gUri;
  if (s.placeId) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.name)}&query_place_id=${s.placeId}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanPlaceQuery(s))}`;
}
function gmapsLegUrl(a, b, mode) {
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(cleanPlaceQuery(a))}&destination=${encodeURIComponent(cleanPlaceQuery(b))}&travelmode=${MODES[mode]?.gmaps || 'driving'}`;
}
function gmapsDayUrl(day) {
  const s = day.stops;
  if (s.length < 2) return s.length ? gmapsPlaceUrl(s[0]) : null;
  // most common leg mode (transit can't have waypoints in Google URLs → driving)
  const cnt = {};
  s.slice(1).forEach(x => { const m = x.travel?.mode || 'car'; cnt[m] = (cnt[m] || 0) + 1; });
  let mode = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
  if (!['car', 'foot', 'bike'].includes(mode)) mode = 'car';
  const wp = s.slice(1, -1).slice(0, 9).map(cleanPlaceQuery).join('|');
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(cleanPlaceQuery(s[0]))}&destination=${encodeURIComponent(cleanPlaceQuery(s[s.length - 1]))}` +
    (wp ? `&waypoints=${encodeURIComponent(wp)}` : '') + `&travelmode=${MODES[mode].gmaps}`;
}

/* ---------------- Actions ---------------- */
function addDay() {
  const d = newDay();
  state.days.forEach(x => x.collapsed = true);
  state.days.push(d);
  state.activeDayId = d.id;
  commit(true);
}
function ensureDay() {
  if (!activeDay()) {
    if (state.days.length) state.activeDayId = state.days[state.days.length - 1].id;
    else addDay();
  }
  return activeDay();
}
function addStop(place) {
  const day = ensureDay();
  day.collapsed = false;
  const stop = {
    id: uid(), name: place.name, lat: +place.lat, lng: +place.lng,
    stay: 60, travel: { mode: day.defaultMode || 'car', custom: 30 },
  };
  if (place.placeId) stop.placeId = place.placeId;
  if (place.gUri) stop.gUri = place.gUri;
  if (place.detail) stop.addr = place.detail;
  day.stops.push(stop);
  rememberRecent(place);
  commit(true);
  return stop;
}
function rememberRecent(p) {
  if (!p.name || p.name.startsWith('📍 讀取')) return;
  const item = { name: p.name, detail: p.detail || '', lat: +p.lat, lng: +p.lng, placeId: p.placeId, gUri: p.gUri };
  settings.recent = [item, ...(settings.recent || []).filter(r => r.name !== item.name || ll(r) !== ll(item))].slice(0, 10);
  saveSettings();
}
function setActive(id, fit = 'day') {
  state.activeDayId = id;
  commit(fit);
}
function moveStop(fromDayId, fromIdx, toDayId, toIdx) {
  const from = findDay(fromDayId), to = findDay(toDayId);
  if (!from || !to) return;
  const [s] = from.stops.splice(fromIdx, 1);
  if (from === to && toIdx > fromIdx) toIdx--;
  to.stops.splice(Math.max(0, Math.min(toIdx, to.stops.length)), 0, s);
  commit(false);
}

let fitPending = false;
function commit(fit) {
  save();
  if (fit) fitPending = fit;
  render();
}

/* ---------------- Rendering: sidebar ---------------- */
let renderTimer = null;
function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, 30);
}

function render() {
  applyStaticI18n();
  $('#tripName').value = state.name || '';
  $('#startDate').value = state.startDate || '';
  $('#showAll').checked = !!state.showAll;
  renderDaySelect();
  renderBadge();
  renderDays();
  renderAvgTemp();
  drawMap();
  prewarmActiveDayPhotos();
  if (tripMode) renderTripMode();
}

function renderAvgTemp() {
  const el = $('#avgTempBadge');
  if (!el) return;
  const aw = tripAvgWeather();
  if (!aw) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = isEn() ? `🌡 Avg ${aw.avg}°C (${aw.min}°–${aw.max}°C)` : `🌡 平均 ${aw.avg}°C (${aw.min}°–${aw.max}°C)`;
  el.title = isEn() ? `Average temp across ${aw.count} days: ${aw.avg}°C (${aw.min}°C to ${aw.max}°C)` : `整個行程 ${aw.count} 日平均氣溫 ${aw.avg}°C（最低 ${aw.min}°C ～ 最高 ${aw.max}°C）`;
}

function renderDaySelect() {
  const sel = $('#adderDay');
  const ad = activeDay();
  sel.innerHTML = state.days.map((d, i) =>
    `<option value="${d.id}" ${d === ad ? 'selected' : ''}>Day ${i + 1}${dayDate(i) ? ' · ' + dayDate(i) : ''}</option>`).join('') +
    `<option value="__new">${T(`＋ 新一日（Day ${state.days.length + 1}）`, `＋ New Day (Day ${state.days.length + 1})`)}</option>`;
  if (!ad) sel.value = '__new';
  sel.style.color = ad ? ad.color : '#666';
  $('#searchSrc').textContent = googleSearchOn() ? T('搜尋：Google', 'Search: Google') : T('搜尋：OpenStreetMap', 'Search: OpenStreetMap');
}
function renderBadge() {
  const b = $('#gBadge');
  b.className = 'g-badge ' + (settings.googleKey ? (CAN_PROXY ? 'on' : 'err') : 'off');
  b.textContent = !settings.googleKey ? T('Google：未連接', 'Google: Off') : (CAN_PROXY ? T('Google：已連接', 'Google: Connected') : T('Google：請用 start.bat 開', 'Google: Use start.bat'));
}

function renderDays() {
  const ae = document.activeElement;
  const focusKey = ae && ae.dataset ? ae.dataset.fk : null;
  let sel = null;
  try { sel = focusKey && ae.selectionStart != null ? [ae.selectionStart, ae.selectionEnd] : null; } catch {}

  const box = $('#days');
  if (!state.days.length) {
    box.innerHTML = `<div class="empty">未有行程 —— 直接喺上面搜尋地點，或者撳下面「＋ 新增一日」開始 ✨</div>`;
    return;
  }
  box.innerHTML = state.days.map((day, di) => renderDay(day, di)).join('');

  if (focusKey) {
    const el = box.querySelector(`[data-fk="${CSS.escape(focusKey)}"]`);
    if (el) { el.focus(); if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch {} }
  }
}

function renderDay(day, di) {
  const calc = computeDay(day);
  const active = day.id === state.activeDayId;
  const sum = day.stops.length
    ? (isEn()
      ? `${day.stops.length} stops · End ${fmtClock(calc.end)}${calc.uncertain ? '?' : ''}<br>Travel ${fmtDur(calc.travel)}${calc.km ? ' · ' + calc.km.toFixed(1) + ' km' : ''}`
      : `${day.stops.length} 個地點 · 完 ${fmtClock(calc.end)}${calc.uncertain ? '?' : ''}<br>交通 ${fmtDur(calc.travel)}${calc.km ? ' · ' + calc.km.toFixed(1) + ' km' : ''}`)
    : T('未有地點', 'No stops');
  let body = '';
  if (!day.collapsed) {
    const stops = day.stops.length
      ? day.stops.map((s, i) => (i > 0 ? renderLeg(day, s, i, calc.rows[i].leg) : '') + renderStop(day, s, i, calc.rows[i])).join('')
      : `<div class="empty">${T(`用上面嘅搜尋或者 📍 篤 pin，加地點入 Day ${di + 1}`, `Search above or drop a 📍 pin to add stops to Day ${di + 1}`)}</div>`;
    const dayUrl = gmapsDayUrl(day);
    const links = day.stops.length ? `
        <div class="day-links">
          <a href="${dayUrl}" target="_blank" rel="noopener">${T('🗺 喺 Google Maps 開全日路線 ↗', '🗺 Open full day in Google Maps ↗')}</a>
          <button data-act="copyDay" data-day="${day.id}">${T('📋 複製今日行程', '📋 Copy Day')}</button>
        </div>` : '';
    body = `
      <div class="day-body">
        <div class="day-settings">
          <label>${T('出發時間', 'Start')} <input type="time" class="first-time" data-act="startTime" data-day="${day.id}" data-fk="st-${day.id}" value="${esc(day.startTime)}"></label>
          <label>${T('預設交通', 'Mode')} <select data-act="defaultMode" data-day="${day.id}">
            ${Object.entries(MODES).map(([k, m]) => `<option value="${k}" ${day.defaultMode === k ? 'selected' : ''}>${m.icon} ${modeLabel(k)}${m.googleOnly ? ' (Google)' : ''}</option>`).join('')}
          </select></label>
          <span class="grow"></span>
          <button data-act="applyMode" data-day="${day.id}">${T('套用全日', 'Apply all')}</button>
          <button data-act="delDay" data-day="${day.id}" class="danger">${T('刪除', 'Delete')}</button>
        </div>
        <div class="stops" data-day="${day.id}">${stops}</div>
        ${links}
      </div>`;
  }
  const wx = getDayWeather(day, di);
  const wxHtml = wx ? `<div class="day-wx" title="${esc(wx.label)}${wx.note ? '（' + wx.note + '參考）' : ''}">${esc(fmtWxShort(wx))}</div>` : '';
  return `
    <div class="day ${active ? 'active' : ''}" style="--dc:${day.color}" data-day="${day.id}">
      <div class="day-head" data-act="toggleDay" data-day="${day.id}">
        <span class="caret">${day.collapsed ? '▶' : '▼'}</span>
        <div>
          <span class="title">Day ${di + 1}${day.theme ? ' · ' + esc(day.theme) : ''}</span>
          ${wxHtml}
        </div>
        <span class="date">${dayDate(di)}</span>
        <span class="sum">${sum}</span>
      </div>
      ${body}
    </div>`;
}

function renderStop(day, s, i, row) {
  const u = row.uncertain ? ' uncertain' : '';
  const q = row.uncertain ? '?' : '';
  return `
    <div class="stop ${s.isHotel ? 'is-hotel' : ''}" draggable="true" data-stop="${s.id}" data-day="${day.id}" data-idx="${i}">
      <div class="drag-handle" title="${T('按住拖動上下排序（亦可跨日拖放）', 'Drag to reorder (works across days)')}">⋮⋮</div>
      <div class="num" title="${T('拖動排序 / 撳一下喺地圖睇', 'Drag to reorder / Click to focus on map')}" data-act="focusStop" data-day="${day.id}" data-idx="${i}">${s.isHotel ? '🏨' : i + 1}</div>
      <div>
        <input class="name" data-act="name" data-day="${day.id}" data-idx="${i}" data-fk="n-${s.id}" value="${esc(s.name)}" title="${esc(s.addr || '')}">
        <div class="times">
          <span class="${u}">${i === 0 ? T('出發', 'Start') : T('到達', 'Arrive')} <b>${fmtClock(row.arrive)}${q}</b></span>
          <span>${T('停留', 'Stay')} <input type="number" min="0" step="5" class="stay" data-act="stay" data-day="${day.id}" data-idx="${i}" data-fk="s-${s.id}" value="${+s.stay || 0}"> ${T('分', 'm')}</span>
          <span class="${u}">${T('離開', 'Leave')} <b>${fmtClock(row.depart)}${q}</b></span>
          <a class="gm" href="${gmapsPlaceUrl(s)}" target="_blank" rel="noopener" title="${T('喺 Google Maps 睇呢個地方', 'Open in Google Maps')}">G↗</a>
        </div>
      </div>
      <div class="ctrl">
        <button data-act="up" data-day="${day.id}" data-idx="${i}" title="上移">▲</button>
        <button data-act="down" data-day="${day.id}" data-idx="${i}" title="下移">▼</button>
        <button data-act="del" data-day="${day.id}" data-idx="${i}" title="刪除">✕</button>
      </div>
    </div>`;
}

function renderLeg(day, s, i, leg) {
  const prev = day.stops[i - 1];
  const t = s.travel || { mode: 'car', custom: 30 };
  const g = googleRoutesOn();
  const modeBtns = Object.entries(MODES)
    .filter(([k, m]) => !m.googleOnly || g || t.mode === k)
    .map(([k, m]) => `<button class="${t.mode === k ? 'on' : ''}" data-act="mode" data-mode="${k}" data-day="${day.id}" data-idx="${i}" title="${m.label}">${m.icon}</button>`).join('');
  let info;
  if (t.mode === 'custom') {
    info = `<input type="number" min="0" step="5" class="custom-min" data-act="custom" data-day="${day.id}" data-idx="${i}" data-fk="c-${s.id}" value="${+t.custom || 0}"> 分鐘`;
  } else if (leg.pending) {
    info = `<span class="spin">⏳</span> 計算路線中…`;
  } else if (leg.error) {
    info = `<span class="err">⚠ ${esc(leg.error)}</span>` + (leg.noRetry ? '' : ` <button data-act="retry" data-key="${esc(leg.key)}">重試</button>`);
  } else if (leg.estimated) {
    const val = t.transitMin != null ? +t.transitMin : leg.min;
    info = `<span class="km">${leg.userEdited ? '自訂' : '約'}</span><input type="number" min="0" step="5" class="custom-min" data-act="transitMin" data-day="${day.id}" data-idx="${i}" data-fk="tm-${s.id}" value="${val}"> 分鐘 <span class="km">${leg.km.toFixed(1)} km</span> <span class="transit" title="Google 官方開發者 API 因版權限制唔支援日本鐵路班次，請撳隔離「查班次 ↗」喺 Google Maps 睇準確時間再改數字">${esc(leg.estReason)}</span>`;
  } else {
    info = `<span class="dur">${fmtDur(leg.min)}</span><span class="km">${leg.km.toFixed(1)} km</span>` +
      (leg.traffic ? `<span class="traffic">🚦 塞車 +${leg.traffic} 分</span>` : '') +
      (leg.transit ? `<span class="transit">${esc(leg.transit)}</span>` : '');
  }
  return `
    <div class="leg" data-leg-day="${day.id}" data-leg-idx="${i}">
      <div class="rail"></div>
      <div class="info">
        <span class="modes">${modeBtns}</span>
        ${info}
        <a href="${gmapsLegUrl(prev, s, t.mode)}" target="_blank" rel="noopener" title="喺 Google Maps 睇呢段路（可查準確日本鐵路／巴士班次）">${leg.estimated ? '查班次 ↗' : 'Google Maps ↗'}</a>
      </div>
    </div>`;
}

function dayText(day) {
  const di = state.days.indexOf(day), calc = computeDay(day);
  const lines = [`Day ${di + 1}${dayDate(di) ? ' ' + dayDate(di) : ''}`];
  day.stops.forEach((s, i) => {
    const r = calc.rows[i];
    if (i > 0 && r.leg) lines.push(`   ↓ ${MODES[r.leg.mode].icon} ${fmtDur(r.leg.min)}${r.leg.transit ? ' ' + r.leg.transit : ''}`);
    lines.push(`${i + 1}. ${fmtClock(r.arrive, true)}–${fmtClock(r.depart, true)}  ${s.name}`);
  });
  lines.push(`Google Maps: ${gmapsDayUrl(day)}`);
  return lines.join('\n');
}

/* ---------------- Sidebar events ---------------- */
const daysBox = $('#days');

daysBox.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act, day = findDay(el.dataset.day), idx = +el.dataset.idx;
  switch (act) {
    case 'toggleDay':
      if (day.id !== state.activeDayId) { day.collapsed = false; setActive(day.id, 'day'); }
      else { day.collapsed = !day.collapsed; commit(!day.collapsed ? 'day' : false); }
      break;
    case 'mode':
      day.stops[idx].travel = { ...(day.stops[idx].travel || {}), mode: el.dataset.mode };
      if (day.stops[idx].travel.custom == null) day.stops[idx].travel.custom = 30;
      state.activeDayId = day.id; commit(false);
      break;
    case 'up': if (idx > 0) moveStop(day.id, idx, day.id, idx - 1); break;
    case 'down': if (idx < day.stops.length - 1) moveStop(day.id, idx, day.id, idx + 2); break;
    case 'del': day.stops.splice(idx, 1); commit(false); break;
    case 'delDay':
      if (!confirm(`確定刪除 Day ${state.days.indexOf(day) + 1}？`)) return;
      state.days = state.days.filter(d => d !== day);
      if (state.activeDayId === day.id) state.activeDayId = state.days[state.days.length - 1]?.id || null;
      commit(true);
      break;
    case 'applyMode':
      day.stops.forEach(s => s.travel = { ...(s.travel || {}), mode: day.defaultMode });
      commit(false);
      break;
    case 'retry': delete routeErrors[el.dataset.key]; render(); break;
    case 'copyDay':
      try { await navigator.clipboard.writeText(dayText(day)); el.textContent = '✅ 已複製'; }
      catch { prompt('複製以下內容：', dayText(day)); }
      break;
    case 'focusStop': {
      const s = day.stops[idx];
      if (state.activeDayId !== day.id) { state.activeDayId = day.id; commit(false); }
      map.setView([s.lat, s.lng], Math.max(map.getZoom(), 15));
      markerIndex[s.id]?.openPopup();
      break;
    }
  }
});

daysBox.addEventListener('change', e => {
  const el = e.target, act = el.dataset.act;
  if (!act) return;
  const day = findDay(el.dataset.day), idx = +el.dataset.idx;
  switch (act) {
    case 'startTime': day.startTime = el.value || '09:00'; break;
    case 'defaultMode': day.defaultMode = el.value; break;
    case 'name': day.stops[idx].name = el.value; break;
    case 'stay': day.stops[idx].stay = Math.max(0, +el.value || 0); break;
    case 'custom': day.stops[idx].travel.custom = Math.max(0, +el.value || 0); break;
    case 'transitMin': day.stops[idx].travel.transitMin = Math.max(0, +el.value || 0); break;
    default: return;
  }
  commit(false);
});
daysBox.addEventListener('input', e => {
  const el = e.target, act = el.dataset.act;
  if (!['stay', 'custom', 'transitMin'].includes(act)) return;
  const day = findDay(el.dataset.day), idx = +el.dataset.idx;
  if (act === 'stay') day.stops[idx].stay = Math.max(0, +el.value || 0);
  if (act === 'custom') day.stops[idx].travel.custom = Math.max(0, +el.value || 0);
  if (act === 'transitMin') day.stops[idx].travel.transitMin = Math.max(0, +el.value || 0);
  save();
  scheduleRender();
});
daysBox.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('input')) e.target.blur();
});

/* drag & drop reordering (also across days + mobile touch on handle) */
let drag = null, dragExpandTimer = null, dragExpandDayId = null;
function clearDropUI() {
  clearTimeout(dragExpandTimer);
  dragExpandDayId = null;
  daysBox.querySelectorAll('.dragging, .drop-before, .drop-after, .drop-day').forEach(x => {
    x.classList.remove('dragging', 'drop-before', 'drop-after', 'drop-day');
  });
}
daysBox.addEventListener('dragstart', e => {
  if (e.target.matches('input, textarea, select')) { e.preventDefault(); return; }
  const st = e.target.closest('.stop');
  if (!st) return;
  drag = { day: st.dataset.day, idx: +st.dataset.idx };
  st.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', st.dataset.stop);
});
daysBox.addEventListener('dragover', e => {
  if (!drag) return;
  // Auto-scroll sidebar smoothly when dragging near top/bottom edge (makes Day 1 -> Day 5 effortless)
  const sb = $('.sidebar');
  if (sb) {
    const sr = sb.getBoundingClientRect();
    if (e.clientY < sr.top + 60) sb.scrollTop -= 14;
    else if (e.clientY > sr.bottom - 60) sb.scrollTop += 14;
  }
  const st = e.target.closest('.stop');
  const d = e.target.closest('.day');
  if (!st && !d) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  daysBox.querySelectorAll('.drop-before, .drop-after, .drop-day').forEach(x => x.classList.remove('drop-before', 'drop-after', 'drop-day'));
  if (st) {
    clearTimeout(dragExpandTimer); dragExpandDayId = null;
    const r = st.getBoundingClientRect();
    st.classList.add(e.clientY > r.top + r.height / 2 ? 'drop-after' : 'drop-before');
  } else if (d) {
    d.classList.add('drop-day');
    // Hovering a collapsed day for 450ms auto-expands it so you can drop into an exact position
    const targetDay = findDay(d.dataset.day);
    if (targetDay && targetDay.collapsed && dragExpandDayId !== targetDay.id) {
      clearTimeout(dragExpandTimer);
      dragExpandDayId = targetDay.id;
      dragExpandTimer = setTimeout(() => {
        if (!drag) return;
        targetDay.collapsed = false;
        renderDays();
      }, 450);
    }
  }
});
daysBox.addEventListener('drop', e => {
  if (!drag) return;
  e.preventDefault();
  const st = e.target.closest('.stop');
  if (st) {
    const r = st.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    moveStop(drag.day, drag.idx, st.dataset.day, +st.dataset.idx + (after ? 1 : 0));
  } else {
    const d = e.target.closest('.day');
    if (d) {
      const targetDay = findDay(d.dataset.day);
      if (targetDay) {
        targetDay.collapsed = false;
        moveStop(drag.day, drag.idx, d.dataset.day, targetDay.stops.length);
      }
    }
  }
  drag = null;
  clearDropUI();
});
daysBox.addEventListener('dragend', () => {
  drag = null;
  clearDropUI();
});

// Touch drag reordering via the ⋮⋮ handle (for phone / tablet)
let tDrag = null;
daysBox.addEventListener('touchstart', e => {
  const h = e.target.closest('.drag-handle');
  if (!h) return;
  const st = h.closest('.stop');
  if (!st) return;
  tDrag = { day: st.dataset.day, idx: +st.dataset.idx, targetDay: st.dataset.day, targetIdx: +st.dataset.idx };
  st.classList.add('dragging');
}, { passive: true });
daysBox.addEventListener('touchmove', e => {
  if (!tDrag) return;
  e.preventDefault();
  const touch = e.touches[0];
  const el = document.elementFromPoint(touch.clientX, touch.clientY);
  daysBox.querySelectorAll('.drop-before, .drop-after, .drop-day').forEach(x => x.classList.remove('drop-before', 'drop-after', 'drop-day'));
  const st = el?.closest('.stop');
  const d = el?.closest('.day');
  if (st) {
    const r = st.getBoundingClientRect();
    const after = touch.clientY > r.top + r.height / 2;
    st.classList.add(after ? 'drop-after' : 'drop-before');
    tDrag.targetDay = st.dataset.day;
    tDrag.targetIdx = +st.dataset.idx + (after ? 1 : 0);
  } else if (d) {
    d.classList.add('drop-day');
    tDrag.targetDay = d.dataset.day;
    tDrag.targetIdx = findDay(d.dataset.day)?.stops.length || 0;
  }
}, { passive: false });
daysBox.addEventListener('touchend', () => {
  if (!tDrag) return;
  if (tDrag.day !== tDrag.targetDay || tDrag.idx !== tDrag.targetIdx) {
    const td = findDay(tDrag.targetDay);
    if (td) td.collapsed = false;
    moveStop(tDrag.day, tDrag.idx, tDrag.targetDay, tDrag.targetIdx);
  }
  tDrag = null;
  clearDropUI();
});

/* ---------------- Top bar ---------------- */
$('#tripName').addEventListener('change', e => { state.name = e.target.value; save(); });
$('#startDate').addEventListener('change', e => { state.startDate = e.target.value; commit(false); });
$('#showAll').addEventListener('change', e => { state.showAll = e.target.checked; commit(e.target.checked ? 'all' : 'day'); });
$('#btnAddDay').addEventListener('click', addDay);
$('#adderDay').addEventListener('change', e => {
  if (e.target.value === '__new') addDay();
  else { const d = findDay(e.target.value); d.collapsed = false; setActive(d.id); }
  $('#search').focus();
});
$('#btnReset').addEventListener('click', () => {
  if (!confirm(T('確定清除目前編輯緊嘅行程？（唔會刪除你已儲存喺主頁嘅其他行程）', 'Clear the current trip? (Your other saved trips on the Home Page will not be deleted)'))) return;
  proposalBackup = null;
  $('#proposalBanner').hidden = true;
  state = defaultState();
  modal.hidden = true;
  commit(false);
});
$('#btnSaveTrip').addEventListener('click', () => {
  syncCurrentToLibrary(true);
  const b = $('#btnSaveTrip');
  const old = b.textContent;
  b.textContent = T('✅ 已儲存', '✅ Saved');
  setTimeout(() => { b.textContent = old; }, 1600);
});
function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const safeName = () => (state.name || 'trip').replace(/[\\/:*?"<>|]/g, '_');
const exportMenu = $('#exportMenu');
$('#btnExportMenu').addEventListener('click', e => {
  e.stopPropagation();
  exportMenu.hidden = !exportMenu.hidden;
});
document.addEventListener('click', e => {
  if (!e.target.closest('#exportDropdown')) exportMenu.hidden = true;
});
$('#btnExport').addEventListener('click', () => { exportMenu.hidden = true; download(safeName() + '.json', JSON.stringify(state, null, 2), 'application/json'); });
$('#btnKml').addEventListener('click', () => { exportMenu.hidden = true; download(safeName() + '.kml', buildKml(), 'application/vnd.google-earth.kml+xml'); });
$('#btnExportPdf').addEventListener('click', () => {
  exportMenu.hidden = true;
  exportBookletPdf();
});

async function exportBookletPdf() {
  if (!state.days.length) { alert('未有任何行程可以匯出！'); return; }
  if (typeof window.html2pdf !== 'function') {
    alert('PDF 模組仍在載入中，請稍等 2 秒再試！');
    return;
  }
  const btns = [$('#btnPrintPdf'), $('#btnExportMenu')].filter(Boolean);
  const oldTxts = btns.map(b => b.textContent);
  btns.forEach(b => { b.disabled = true; b.textContent = '⏳ 生成 PDF 中…'; });

  try {
    // Ensure booklet DOM is populated & missing photos fetched
    const needFetch = state.days.some(d => d.stops.some(s => !s.wikiFetched && !s.photo));
    if (needFetch) await enrichAllStops(false);
    renderTripMode();

    // Build a clean offscreen print-ready clone (no buttons/textareas, proxied CORS-safe images)
    const src = $('#tripContent');
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-99999px;top:0;width:794px;background:#fff;padding:0;margin:0;';
    const clone = src.cloneNode(true);
    clone.style.cssText = 'width:794px;margin:0;padding:18px 22px;box-shadow:none;border-radius:0;background:#fff;';
    clone.querySelectorAll('.no-print, .t-photo-btn, .t-note, .t-desc-edit, .t-edit-btn').forEach(el => el.remove());
    clone.querySelectorAll('.t-note-print.has-note, .t-desc-print.has-desc').forEach(el => { el.style.display = 'block'; });
    clone.querySelectorAll('.t-day + .t-day').forEach(el => { el.style.pageBreakBefore = 'always'; el.style.breakBefore = 'page'; });

    // Route external photos through local /imgproxy so html2canvas captures 100% of photos cleanly
    const imgs = [...clone.querySelectorAll('img')];
    await Promise.all(imgs.map(img => new Promise(resolve => {
      const u = img.getAttribute('src') || '';
      if (CAN_PROXY && /^https:\/\/([a-z0-9.-]+\.)?(wikimedia\.org|googleusercontent\.com|googleapis\.com)\//i.test(u)) {
        img.removeAttribute('crossorigin');
        img.onload = resolve;
        img.onerror = () => { img.remove(); resolve(); };
        img.src = '/imgproxy?url=' + encodeURIComponent(u);
      } else if (img.complete) {
        resolve();
      } else {
        img.onload = resolve;
        img.onerror = () => { img.remove(); resolve(); };
      }
    })));

    host.appendChild(clone);
    document.body.appendChild(host);
    try {
      await window.html2pdf().set({
        margin: [8, 8, 8, 8],
        filename: safeName() + '_小冊子.pdf',
        image: { type: 'jpeg', quality: 0.92 },
        html2canvas: { scale: 2, useCORS: true, logging: false, windowWidth: 794 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['avoid-all', 'css', 'legacy'] },
      }).from(clone).save();
    } finally {
      host.remove();
    }
  } catch (err) {
    alert('匯出 PDF 失敗：' + err.message);
  } finally {
    btns.forEach((b, i) => { b.disabled = false; b.textContent = oldTxts[i]; });
  }
}
async function exportBookletWord() {
  exportMenu.hidden = true;
  if (!state.days.length) { alert('未有任何行程可以匯出！'); return; }
  // Ensure photos & Wikipedia descriptions are loaded for stops that haven't been fetched yet
  const needFetch = state.days.some(d => d.stops.some(s => !s.wikiFetched && !s.photo));
  if (needFetch) {
    const btn = $('#btnExportMenu');
    const oldTxt = btn.textContent;
    btn.textContent = '⏳ 準備小冊子…';
    btn.disabled = true;
    await enrichAllStops(false);
    btn.textContent = oldTxt;
    btn.disabled = false;
  }
  download(safeName() + '_小冊子.doc', buildWordBooklet(), 'application/msword;charset=utf-8');
}
$('#btnExportWord').addEventListener('click', exportBookletWord);
$('#btnTripWord').addEventListener('click', exportBookletWord);

function buildWordBooklet() {
  const totalStops = state.days.reduce((a, d) => a + d.stops.length, 0);
  let totalTravel = 0, totalKm = 0;
  const calcs = state.days.map(d => { const c = computeDay(d); totalTravel += c.travel; totalKm += c.km; return c; });
  const dateRange = state.startDate
    ? `${dayDate(0)}${state.days.length > 1 ? ' ～ ' + dayDate(state.days.length - 1) : ''}`
    : `共 ${state.days.length} 日行程`;

  const seenHotels = new Set();
  const isHotelStop = s => !!(s.isHotel || (s.name || '').startsWith('🏨'));
  const hotelKey = s => `${cleanPlaceQuery(s)}|${(+s.lat).toFixed(3)},${(+s.lng).toFixed(3)}`;

  const daysHtml = state.days.map((day, di) => {
    const calc = calcs[di];
    const dTips = daySuggestions(day, calc);
    const firstStop = day.stops[0];
    const firstIsHotel = firstStop && isHotelStop(firstStop);
    const rowsHtml = day.stops.map((s, i) => {
      const row = calc.rows[i];
      const legHtml = (i > 0 && row.leg)
        ? `<p style="margin:6px 0 6px 18px;padding:4px 10px;border-left:3px solid ${day.color};color:#555;font-size:10.5pt;">
             ${MODES[row.leg.mode].icon} <b>${MODES[row.leg.mode].label}</b> · ${fmtDur(row.leg.min)}${row.leg.km ? ' (' + row.leg.km.toFixed(1) + ' km)' : ''}${row.leg.transit ? ' · ' + esc(row.leg.transit) : ''}
           </p>` : '';
      let isRepeatOtherDayHotel = false;
      if (isHotelStop(s)) {
        const hk = hotelKey(s);
        const sameAsMorning = i > 0 && firstIsHotel && (haversineKm(firstStop, s) < 0.35 || hotelKey(firstStop) === hk);
        const alreadySeen = seenHotels.has(hk);
        seenHotels.add(hk);
        if (sameAsMorning) {
          const cleanNm = (s.name || '').replace(/🏨\s*/, '').replace(/（入住）$/, '').trim();
          return legHtml + `
            <div style="background:#fffbeb;border:1px dashed #fbbf24;padding:8px 12px;margin-bottom:8px;font-size:10.5pt;color:#78350f;">
              🌙 <b>返回酒店休息：</b>${esc(cleanNm)}　<span style="color:${day.color};font-weight:bold;">（預計到達 ${fmtClock(row.arrive, true)}）</span>
            </div>`;
        }
        if (alreadySeen) isRepeatOtherDayHotel = true;
      }
      const chips = isRepeatOtherDayHotel ? [] : stopSuggestions(s, row, i);
      const imgCell = s.photo
        ? `<td width="160" style="width:160px;vertical-align:top;padding:8px;"><img src="${esc(s.photo)}" width="150" style="width:150px;height:auto;border-radius:6px;" alt="${esc(s.name)}" /></td>`
        : '';
      return legHtml + `
        <table width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #d1d5db;border-radius:8px;margin-bottom:8px;border-collapse:collapse;">
          <tr>
            ${imgCell}
            <td style="vertical-align:top;padding:10px 12px;">
              <div style="font-size:13pt;font-weight:bold;color:#111827;">${s.isHotel ? '🏨' : (i + 1) + '.'} ${esc(s.name)}</div>
              <div style="font-size:10pt;color:${day.color};font-weight:bold;margin:4px 0;">
                ${i === 0 ? '出發' : '到達'} ${fmtClock(row.arrive, true)} → 離開 ${fmtClock(row.depart, true)}${isRepeatOtherDayHotel ? '' : '（停留 ' + fmtDur(+s.stay || 0) + '）'}
              </div>
              ${s.addr ? `<div style="font-size:9.5pt;color:#6b7280;margin-bottom:4px;">📍 ${esc(s.addr)}</div>` : ''}
              ${!isRepeatOtherDayHotel && s.wikiDesc ? `<div style="font-size:10pt;color:#374151;line-height:1.5;margin-bottom:4px;">${esc(s.wikiDesc)}</div>` : ''}
              ${chips.length ? `<div style="font-size:9.5pt;color:#1e40af;margin-top:4px;">${chips.map(c => esc(c)).join(' ｜ ')}</div>` : ''}
              ${(s.tip || '').trim() && !isRepeatOtherDayHotel ? `<div style="font-size:10pt;background:#f8fafc;border-left:3px solid ${day.color};padding:5px 8px;margin-top:6px;"><b>💡 備註：</b>${esc(s.tip)}</div>` : ''}
            </td>
          </tr>
        </table>`;
    }).join('');

    const wx = getDayWeather(day, di);
    const wxWord = wx ? ` ｜ ${wx.icon} ${wx.label} ${wx.min}°–${wx.max}°C${wx.rain != null && wx.rain >= 20 ? ' · ☔' + wx.rain + '%' : ''}${wx.note ? ' (' + wx.note + ')' : ''}` : '';
    return `
      ${di > 0 ? '<br clear="all" style="page-break-before:always" />' : ''}
      <table width="100%" cellspacing="0" cellpadding="8" style="background:${day.color};color:#ffffff;margin-top:12px;margin-bottom:10px;">
        <tr>
          <td style="font-size:14pt;font-weight:bold;">Day ${di + 1}${day.theme ? ' · ' + esc(day.theme) : ''} ${dayDate(di)}<span style="font-size:10.5pt;font-weight:normal;">${esc(wxWord)}</span></td>
          <td align="right" style="font-size:10pt;">${day.stops.length} 個地點 · ${day.startTime}–${fmtClock(calc.end, true)} · 交通 ${fmtDur(calc.travel)}${calc.km ? ' / ' + calc.km.toFixed(1) + ' km' : ''}</td>
        </tr>
      </table>
      <div style="background:#fffbeb;border:1px solid #fde68a;padding:8px 12px;margin-bottom:10px;font-size:10pt;color:#78350f;">
        <b>💡 Day ${di + 1} 行程建議</b>
        <ul style="margin:4px 0 0 18px;padding:0;">${dTips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
      </div>
      ${rowsHtml}`;
  }).join('');

  const aw = tripAvgWeather();
  const awText = aw ? ` ｜ 🌡 平均氣溫 <b>${aw.avg}°C</b>（${aw.min}°–${aw.max}°C）` : '';
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${esc(state.name || '我的行程')} 小冊子</title>
<style>body{font-family:"Microsoft JhengHei","PingFang HK","Segoe UI",sans-serif;color:#1f2430;margin:20px;}</style>
</head><body>
  <h1 style="margin:0 0 6px;font-size:22pt;color:#111827;">🗺️ ${esc(state.name || '我的行程')}</h1>
  <p style="margin:0 0 14px;color:#4b5563;font-size:11pt;">
    📅 ${esc(dateRange)} ｜ 共 <b>${state.days.length}</b> 日 ｜ <b>${totalStops}</b> 個景點 ｜ 總交通 <b>${fmtDur(totalTravel)}</b>${totalKm ? ` ｜ 總距離 <b>${totalKm.toFixed(1)} km</b>` : ''}${awText}
  </p>
  <hr style="border:none;border-top:2px solid #e5e7eb;margin-bottom:14px;" />
  ${daysHtml}
</body></html>`;
}
$('#btnImport').addEventListener('click', () => $('#fileImport').click());
$('#fileImport').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    if (!Array.isArray(obj.days)) throw new Error('格式唔啱');
    state = { ...defaultState(), ...obj };
    modal.hidden = true;
    commit(true);
  } catch (err) { alert('匯入失敗：' + err.message); }
  e.target.value = '';
});

// KML for Google My Maps / Google Earth (one folder per day: pins + route line)
function buildKml() {
  const kmlColor = hex => 'ff' + hex.slice(5, 7) + hex.slice(3, 5) + hex.slice(1, 3);
  const folders = state.days.map((day, di) => {
    const calc = computeDay(day);
    const pins = day.stops.map((s, i) => `
      <Placemark><name>D${di + 1}-${i + 1} ${esc(s.name)}</name>
        <description>${i === 0 ? '出發' : '到達'} ${fmtClock(calc.rows[i].arrive, true)} · 離開 ${fmtClock(calc.rows[i].depart, true)}</description>
        <styleUrl>#d${di}</styleUrl><Point><coordinates>${s.lng},${s.lat},0</coordinates></Point></Placemark>`).join('');
    let coords = [];
    day.stops.forEach((s, i) => {
      if (i === 0) { coords.push([s.lat, s.lng]); return; }
      const leg = calc.rows[i].leg;
      coords = coords.concat(leg?.coords || [[s.lat, s.lng]]);
    });
    const line = coords.length > 1 ? `
      <Placemark><name>Day ${di + 1} 路線</name><styleUrl>#d${di}</styleUrl>
        <LineString><tessellate>1</tessellate><coordinates>${coords.map(c => `${c[1]},${c[0]},0`).join(' ')}</coordinates></LineString></Placemark>` : '';
    return `
    <Style id="d${di}"><LineStyle><color>${kmlColor(day.color)}</color><width>4</width></LineStyle>
      <IconStyle><color>${kmlColor(day.color)}</color></IconStyle></Style>
    <Folder><name>Day ${di + 1} ${dayDate(di)}</name>${pins}${line}</Folder>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(state.name)}</name>${folders}
</Document></kml>`;
}

/* ---------------- Settings modal ---------------- */
const modal = $('#settingsModal');
function openSettings() {
  $('#uiLang').value = settings.lang || 'zh';
  $('#gKey').value = settings.googleKey || '';
  $('#gSearch').checked = settings.gSearch;
  $('#gRoutes').checked = settings.gRoutes;
  $('#gTestOut').textContent = CAN_PROXY ? '' : T('⚠ 請用 start.bat 開（http://localhost:8765）先可以用 Google 功能', '⚠ Open via start.bat (http://localhost:8765) to use Google APIs');
  modal.hidden = false;
  $('#gKey').focus();
}
$('#uiLang').addEventListener('change', e => {
  settings.lang = e.target.value === 'en' ? 'en' : 'zh';
  saveSettings();
  Object.keys(weatherCache).forEach(k => delete weatherCache[k]);
  render();
});
$('#btnSettings').addEventListener('click', openSettings);
$('#gBadge').addEventListener('click', openSettings);
modal.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });
function applySettingsForm() {
  settings.lang = $('#uiLang').value === 'en' ? 'en' : 'zh';
  settings.googleKey = $('#gKey').value.trim();
  settings.gSearch = $('#gSearch').checked;
  settings.gRoutes = $('#gRoutes').checked;
  saveSettings();
  Object.keys(routeErrors).forEach(k => delete routeErrors[k]);
}
$('#gSave').addEventListener('click', () => { applySettingsForm(); modal.hidden = true; render(); });
$('#gClear').addEventListener('click', () => { $('#gKey').value = ''; applySettingsForm(); modal.hidden = true; render(); });
$('#gTest').addEventListener('click', async () => {
  const out = $('#gTestOut');
  const prevKey = settings.googleKey;
  settings.googleKey = $('#gKey').value.trim();
  if (!settings.googleKey) { out.textContent = '請先貼上 API key'; settings.googleKey = prevKey; return; }
  out.textContent = '⏳ 測試中…';
  const lines = [];
  try {
    const d = await gFetch('places/v1/places:autocomplete', { method: 'POST', body: { input: 'Victoria Peak', languageCode: 'zh-HK' } });
    lines.push(`✅ 搜尋 OK（${d.suggestions?.length || 0} 個建議）`);
  } catch (e) { lines.push('❌ 搜尋：' + e.message); }
  try {
    const r = await googleRoute({ mode: 'car', a: { lat: 22.2759, lng: 114.1455 }, b: { lat: 22.2934, lng: 114.1694 } });
    lines.push(`✅ 路線 OK（${r.min} 分鐘）`);
  } catch (e) { lines.push('❌ 路線：' + e.message); }
  out.innerHTML = lines.map(esc).join('<br>');
  settings.googleKey = prevKey;
});

/* ---------------- Search ---------------- */
const searchInput = $('#search'), resultsBox = $('#results');
let searchTimer = null, searchSeq = 0, results = [], selIdx = -1, lastQuery = '', gSession = null, searchNote = '';

const OSM_ICON = { tourism: '🏛', amenity: '🏪', shop: '🛍', railway: '🚉', public_transport: '🚉', aeroway: '✈️', natural: '⛰', leisure: '🌳', place: '🏙', highway: '🛣', building: '🏢', historic: '🏯', boundary: '🗺' };
const OSM_SUB = { restaurant: '🍴', cafe: '☕', fast_food: '🍔', bar: '🍺', hotel: '🏨', hostel: '🏨', museum: '🏛', attraction: '⭐', viewpoint: '🔭', park: '🌳', beach: '🏖', peak: '⛰', station: '🚉', bus_station: '🚌', ferry_terminal: '⛴', aerodrome: '✈️', mall: '🛍', temple: '⛩', place_of_worship: '⛩', zoo: '🦁', theme_park: '🎢', hospital: '🏥', university: '🎓', school: '🏫' };

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = searchInput.value.trim();
  if (!q) { showRecent(); return; }
  // instant: coordinates or Google Maps link
  const c = parseCoords(q);
  if (c) { results = [c]; selIdx = 0; searchNote = ''; paintResults(q); return; }
  if (q.length < 2) { resultsBox.hidden = true; return; }
  searchTimer = setTimeout(() => doSearch(q, false), googleSearchOn() ? 250 : 350);
});
searchInput.addEventListener('focus', () => {
  if (!searchInput.value.trim()) showRecent();
  else if (results.length) resultsBox.hidden = false;
});
searchInput.addEventListener('keydown', e => {
  const n = results.length;
  if (e.key === 'ArrowDown' && n) { selIdx = (selIdx + 1) % n; paintResults(lastQuery); e.preventDefault(); }
  else if (e.key === 'ArrowUp' && n) { selIdx = (selIdx - 1 + n) % n; paintResults(lastQuery); e.preventDefault(); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    const q = searchInput.value.trim();
    if (!resultsBox.hidden && n && selIdx >= 0 && q === lastQuery) pickResult(selIdx);
    else if (q) { clearTimeout(searchTimer); doSearch(q, true); }
  }
  else if (e.key === 'Escape') { closeResults(); }
});
document.addEventListener('click', e => { if (!e.target.closest('.search-wrap')) closeResults(); });
function closeResults() {
  resultsBox.hidden = true;
  if (previewMarker) { previewMarker.remove(); previewMarker = null; }
}

// "22.28, 114.15" or Google Maps URLs (@lat,lng / !3dlat!4dlng / q=lat,lng / ll=)
function parseCoords(q) {
  let m = q.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || q.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
    q.match(/[?&](?:q|ll|query|destination|center)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i) ||
    q.match(/^\s*(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)\s*$/);
  if (!m) {
    if (/maps\.app\.goo\.gl|goo\.gl\/maps/.test(q))
      return { src: 'warn', name: '短連結無法直接讀取', detail: '請喺瀏覽器打開條連結，再複製網址列嘅完整網址貼返入嚟' };
    return null;
  }
  const lat = +m[1], lng = +m[2];
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  let name = '';
  const pm = q.match(/\/place\/([^/@]+)/);
  if (pm) { try { name = decodeURIComponent(pm[1].replace(/\+/g, ' ')); } catch {} }
  return { src: 'coord', name: name || `📍 ${lat.toFixed(5)}, ${lng.toFixed(5)}`, detail: name ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : '座標（加入後會自動讀取地名）', lat, lng, needName: !name };
}

function showRecent() {
  const rec = settings.recent || [];
  if (!rec.length) { resultsBox.hidden = true; results = []; return; }
  results = rec.map(r => ({ ...r, src: 'recent' }));
  selIdx = -1; lastQuery = ''; searchNote = '';
  paintResults('', '最近加過嘅地點');
}

async function doSearch(q, deep) {
  const seq = ++searchSeq;
  lastQuery = q;
  resultsBox.hidden = false;
  if (!results.length || deep) resultsBox.innerHTML = `<div class="foot"><span class="spin">⏳</span> 搜尋中…</div>`;
  const c = map.getCenter();
  let list = [], note = '';
  if (googleSearchOn()) {
    try { list = await googleSuggest(q, c); }
    catch (e) { note = 'Google 搜尋失敗，改用 OpenStreetMap：' + e.message; }
  }
  if (!list.length || (deep && !googleSearchOn())) {
    let ag = [], wk = [], ph = [], no = [];
    const show = () => {
      if (seq !== searchSeq) return;
      const merged = list.concat(mergeFree(ag, wk, no, ph)).slice(0, 10);
      if (merged.length) {
        results = merged;
        if (selIdx < 0 || selIdx >= results.length) selIdx = 0;
        searchNote = note;
        paintResults(q);
      }
    };
    const tasks = [
      arcgisSearch(q, c).then(r => { ag = r; show(); }).catch(() => {}),
      wikiGeoSearch(q).then(r => { wk = r; show(); }).catch(() => {}),
      photonSearch(q, c).then(r => { ph = r; show(); }).catch(() => {}),
    ];
    if (deep || q.length >= 2) tasks.push(nominatimSearch(q).then(r => { no = r; show(); }).catch(() => {}));
    await Promise.all(tasks);
    list = list.concat(mergeFree(ag, wk, no, ph));
  }
  if (seq !== searchSeq) return;
  results = list.slice(0, 10);
  selIdx = results.length ? 0 : -1;
  searchNote = note;
  paintResults(q);
}

async function googleSuggest(q, c) {
  if (!gSession) gSession = crypto.randomUUID ? crypto.randomUUID() : uid() + uid();
  const d = await gFetch('places/v1/places:autocomplete', {
    method: 'POST',
    body: {
      input: q, languageCode: 'zh-HK', sessionToken: gSession,
      locationBias: { circle: { center: { latitude: c.lat, longitude: c.lng }, radius: 50000 } },
    },
  });
  return (d.suggestions || []).filter(s => s.placePrediction).map(s => {
    const p = s.placePrediction;
    return {
      src: 'google', placeId: p.placeId,
      name: p.structuredFormat?.mainText?.text || p.text?.text,
      detail: p.structuredFormat?.secondaryText?.text || p.text?.text || '',
      icon: gIcon(p.types || []),
    };
  });
}
function gIcon(types) {
  const t = types.join(' ');
  if (/restaurant|food/.test(t)) return '🍴';
  if (/cafe/.test(t)) return '☕';
  if (/lodging|hotel/.test(t)) return '🏨';
  if (/transit|subway|train|station/.test(t)) return '🚉';
  if (/airport/.test(t)) return '✈️';
  if (/park/.test(t)) return '🌳';
  if (/museum/.test(t)) return '🏛';
  if (/tourist|attraction/.test(t)) return '⭐';
  if (/shopping|store/.test(t)) return '🛍';
  if (/locality|political|sublocality/.test(t)) return '🏙';
  return '📍';
}

async function photonSearch(q, c) {
  const url = `${PHOTON}?q=${encodeURIComponent(q)}&limit=8&lat=${c.lat}&lon=${c.lng}&location_bias_scale=0.3`;
  const d = await (await fetch(url)).json();
  return (d.features || []).map(f => {
    const p = f.properties || {};
    const addr = [p.housenumber && p.street ? `${p.street} ${p.housenumber}` : p.street, p.district || p.locality, p.city, p.state, p.country]
      .filter((v, i, a) => v && v !== p.name && a.indexOf(v) === i).join(', ');
    return {
      src: 'osm', name: p.name || [p.street, p.housenumber].filter(Boolean).join(' ') || p.city || '未命名地點',
      detail: addr, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0],
      icon: OSM_SUB[p.osm_value] || OSM_ICON[p.osm_key] || '📍',
    };
  });
}
async function nominatimSearch(q) {
  const b = map.getBounds();
  const vb = `${b.getWest()},${b.getNorth()},${b.getEast()},${b.getSouth()}`;
  const url = `${NOMINATIM}/search?format=jsonv2&limit=6&accept-language=${encodeURIComponent(LANG)}&viewbox=${vb}&q=${encodeURIComponent(q)}`;
  const d = await (await fetch(url)).json();
  return d.map(r => ({
    src: 'osm', name: r.name || r.display_name.split(',')[0],
    detail: r.display_name.split(',').slice(1).join(',').trim(),
    lat: +r.lat, lng: +r.lon, icon: OSM_SUB[r.type] || OSM_ICON[r.category] || '📍',
  }));
}
async function arcgisSearch(q, c) {
  const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates` +
    `?SingleLine=${encodeURIComponent(q)}&f=json&maxLocations=6&outFields=PlaceName,Place_addr,Type,Country&langCode=zh-HK`;
  const d = await (await fetch(url)).json();
  return (d.candidates || []).filter(x => x.score >= 72 && x.location).map(x => {
    const a = x.attributes || {};
    const t = (a.Type || '').toLowerCase();
    const ic = /airport/.test(t) ? '✈️' : /hotel|motel|resort/.test(t) ? '🏨' : /restaurant|food|cafe|coffee/.test(t) ? '🍴' :
      /train|rail|metro|subway|station|bus/.test(t) ? '🚉' : /park|garden|beach/.test(t) ? '🌳' :
      /museum|landmark|tourist|amusement|theme/.test(t) ? '⭐' : /shop|mall|market|store/.test(t) ? '🛍' : '📍';
    return {
      src: 'arcgis',
      name: a.PlaceName || x.address.split(',')[0],
      detail: a.Place_addr || x.address,
      lat: +x.location.y, lng: +x.location.x,
      icon: ic, score: x.score,
    };
  });
}

async function wikiGeoSearch(q) {
  const isCjk = /[\u3400-\u9fff\u3040-\u30ff]/.test(q);
  const host = isCjk ? 'zh.wikipedia.org' : 'en.wikipedia.org';
  const url = `https://${host}/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=5` +
    `&prop=coordinates|description&colimit=5&variant=zh-hk&format=json&origin=*`;
  const d = await (await fetch(url)).json();
  const pages = Object.values(d.query?.pages || {})
    .filter(p => p.coordinates?.length)
    .sort((a, b) => (a.index || 99) - (b.index || 99));
  return pages.slice(0, 4).map(p => {
    const desc = p.description || 'Wikipedia 地標';
    const ic = /機場|airport/i.test(p.title + desc) ? '✈️' : /車站|站|station/i.test(p.title + desc) ? '🚉' :
      /寺|神社|廟|temple|shrine/i.test(p.title + desc) ? '⛩' : /公園|山|湖|島|park|mountain/i.test(p.title + desc) ? '🌳' :
      /塔|城|博物館|tower|castle|museum/i.test(p.title + desc) ? '🏛' : '⭐';
    return {
      src: 'wiki',
      name: p.title,
      detail: desc,
      lat: +p.coordinates[0].lat, lng: +p.coordinates[0].lon,
      icon: ic,
    };
  });
}

function mergeFree(ag, wk, no, ph) {
  const out = [];
  // Exact commercial POI matches (score >= 96) first, then Wikipedia landmarks (great for CJK aliases like 名古屋中部機場 / 大阪環球影城), then Nominatim / partial ArcGIS / Photon
  const agExact = ag.filter(x => x.score >= 96);
  const agRest = ag.filter(x => x.score < 96);
  const combined = [...agExact.slice(0, 2), ...wk.slice(0, 3), ...no.slice(0, 2), ...agRest.slice(0, 2), ...ph, ...no.slice(2)];
  combined.forEach(r => {
    if (r.lat == null || r.lng == null) return;
    if (!out.some(o => Math.abs(o.lat - r.lat) < 0.0015 && Math.abs(o.lng - r.lng) < 0.0015)) out.push(r);
  });
  return out;
}

function mergeOsm(a, b) {
  const out = [];
  [...b.slice(0, 2), ...a, ...b.slice(2)].forEach(r => {
    if (!out.some(o => Math.abs(o.lat - r.lat) < 0.0008 && Math.abs(o.lng - r.lng) < 0.0008)) out.push(r);
  });
  return out;
}

function hl(text, q) {
  let h = esc(text);
  const toks = q.split(/\s+/).filter(t => t.length >= 1).map(t => esc(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!toks.length) return h;
  return h.replace(new RegExp(`(${toks.join('|')})`, 'gi'), '<b>$1</b>');
}
const TAG = { google: 'Google', arcgis: '地圖', wiki: '地標', osm: 'OSM', recent: '最近', coord: '座標' };
function paintResults(q, header) {
  let html = header ? `<div class="hdr">${esc(header)}</div>` : '';
  if (searchNote) html += `<div class="warn">⚠ ${esc(searchNote)}</div>`;
  if (!results.length) {
    html += `<div class="foot">搵唔到「${esc(q)}」。試吓：英文名／中文名、加城市名（例如「淺草寺 東京」）、按 Enter 深入搜尋，或者用 📍 篤 pin，或貼上 Google Maps 連結。</div>`;
  } else {
    html += results.map((r, i) => r.src === 'warn'
      ? `<div class="warn">⚠ ${esc(r.name)}<small>${esc(r.detail)}</small></div>`
      : `<div data-i="${i}" class="r ${i === selIdx ? 'sel' : ''}">
          <span class="ic">${r.src === 'recent' ? '🕘' : r.src === 'coord' ? '📌' : (r.icon || '📍')}</span>
          <span class="nm">${hl(r.name, q)}<small>${esc(r.detail || '')}</small></span>
          <span class="tag ${r.src}">${TAG[r.src] || ''}</span>
        </div>`).join('');
    if (q && results[0]?.src !== 'coord') html += `<div class="foot">↑↓ 揀選 · Enter 加入 · 搵唔到？按 Enter 深入搜尋、貼 Google Maps 連結或者 📍 篤 pin</div>`;
  }
  resultsBox.innerHTML = html;
  resultsBox.hidden = false;
  if (selIdx >= 0) previewResult(results[selIdx]);
}
resultsBox.addEventListener('mousedown', e => e.preventDefault()); // keep input focus
resultsBox.addEventListener('click', e => {
  const d = e.target.closest('[data-i]');
  if (d) pickResult(+d.dataset.i);
});
resultsBox.addEventListener('mouseover', e => {
  const d = e.target.closest('[data-i]');
  if (d) previewResult(results[+d.dataset.i]);
});
let previewMarker = null;
function previewResult(r) {
  if (previewMarker) { previewMarker.remove(); previewMarker = null; }
  if (!r || r.lat == null) return;
  previewMarker = L.circleMarker([r.lat, r.lng], { radius: 11, color: '#111', weight: 2, fillColor: '#facc15', fillOpacity: .6 }).addTo(map);
  if (!map.getBounds().pad(-0.1).contains([r.lat, r.lng])) map.panTo([r.lat, r.lng]);
}
async function pickResult(i) {
  const r = results[i];
  if (!r || r.src === 'warn') return;
  if (r.src === 'google' && r.lat == null) {
    resultsBox.querySelector(`[data-i="${i}"] .nm small`)?.insertAdjacentHTML('beforeend', ' ⏳');
    try {
      const p = await gFetch(`places/v1/places/${encodeURIComponent(r.placeId)}?languageCode=zh-HK${gSession ? '&sessionToken=' + gSession : ''}`,
        { fieldMask: 'id,displayName,formattedAddress,location,googleMapsUri' });
      r.lat = p.location.latitude; r.lng = p.location.longitude;
      r.name = p.displayName?.text || r.name; r.detail = p.formattedAddress || r.detail; r.gUri = p.googleMapsUri;
    } catch (e) { alert('讀取地點失敗：' + e.message); return; }
    gSession = null; // session ends after details call
  }
  if (previewMarker) { previewMarker.remove(); previewMarker = null; }
  const stop = addStop(r);
  searchInput.value = '';
  resultsBox.hidden = true;
  results = []; lastQuery = '';
  if (r.needName) fillName(stop, r.lat, r.lng);
}

async function reverseName(lat, lng) {
  const url = `${NOMINATIM}/reverse?format=jsonv2&zoom=18&accept-language=${encodeURIComponent(LANG)}&lat=${lat}&lon=${lng}`;
  const d = await (await fetch(url)).json();
  const parts = (d.display_name || '').split(',').map(x => x.trim()).filter(Boolean);
  return { name: d.name || parts.slice(0, 2).join(', '), detail: d.display_name };
}
async function fillName(stop, lat, lng) {
  try {
    const r = await reverseName(lat, lng);
    if (r.name) { stop.name = r.name; stop.addr = r.detail; }
  } catch {}
  if (!stop.name || stop.name.startsWith('📍 讀取')) stop.name = `📍 ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  commit(false);
}

/* ---------------- Map ---------------- */
const map = L.map('map', { zoomControl: true }).setView([22.3193, 114.1694], 11);
const baseLayers = {
  clean: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri · Routing © OSRM / Google',
  }),
  minimal: L.layerGroup([
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16, attribution: 'Tiles &copy; Esri',
    }),
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
    }),
  ]),
  osm: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Routing © OSRM / Google',
  }),
  sat: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Imagery &copy; Esri',
  }),
};
let activeBase = null;
function setMapStyle(key) {
  if (!baseLayers[key]) key = 'clean';
  if (activeBase) map.removeLayer(activeBase);
  activeBase = baseLayers[key].addTo(map);
  settings.mapStyle = key;
  saveSettings();
  document.querySelectorAll('#mapModes button').forEach(b => b.classList.toggle('on', b.dataset.map === key));
}
$('#mapModes').addEventListener('click', e => {
  const b = e.target.closest('button[data-map]');
  if (b) setMapStyle(b.dataset.map);
});
setMapStyle(settings.mapStyle || 'clean');
const routeLayer = L.layerGroup().addTo(map);
let markerIndex = {};
let activeLegLayers = []; // [{ key, line, casing, badge, arrows, baseWeight }]
let highlightedLegKey = null;

// Shift a hex color's hue & lightness slightly per leg so overlapping legs stay distinct,
// while strictly avoiding washed-out bright yellow (hue 40-85) for high contrast on light maps.
function legShade(hex, legIndex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0, l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  const offsets = [0, -18, 16, -38, 155, -62, 195];
  let nh = (h + offsets[legIndex % offsets.length] + 360) % 360;
  // Never land in bright yellow / chartreuse (40°–88°): shift to rich dark amber / crimson / teal instead
  if (nh >= 40 && nh <= 88) nh = (legIndex % 2 === 0) ? 28 : 345;
  const dl = (legIndex % 2 === 0 ? -0.02 : -0.08);
  const nl = Math.max(0.32, Math.min(0.46, l + dl));
  return `hsl(${Math.round(nh)}, ${Math.round(Math.max(0.72, s) * 100)}%, ${Math.round(nl * 100)}%)`;
}

function highlightLeg(key) {
  if (highlightedLegKey === key) return;
  highlightedLegKey = key;
  activeLegLayers.forEach(item => {
    const isHit = !key || item.key === key;
    if (key && item.key === key) {
      item.casing?.setStyle({ opacity: 0.95, weight: 12 });
      item.line.setStyle({ opacity: 1, weight: 7.5 });
      item.casing?.bringToFront();
      item.line.bringToFront();
    } else {
      item.casing?.setStyle({ opacity: key ? 0.15 : 0.75, weight: 9 });
      item.line.setStyle({ opacity: key ? 0.2 : 0.88, weight: item.baseWeight });
    }
    if (item.badge) {
      const el = item.badge.getElement();
      if (el) el.style.opacity = isHit ? '1' : '0.22';
    }
    item.arrows.forEach(ar => {
      const el = ar.getElement();
      if (el) el.style.opacity = isHit ? '1' : '0.18';
    });
  });
}

function samplePointAt(pts, frac) {
  if (pts.length < 2) return null;
  const idx = Math.max(0, Math.min(pts.length - 2, Math.floor((pts.length - 1) * frac)));
  const a = pts[idx], b = pts[Math.min(pts.length - 1, idx + 1)];
  const lat = (a[0] + b[0]) / 2, lng = (a[1] + b[1]) / 2;
  // bearing in screen space (Leaflet north=up, east=right)
  const angle = Math.atan2(-(b[0] - a[0]), (b[1] - a[1]) * Math.cos(lat * Math.PI / 180)) * 180 / Math.PI;
  return { lat, lng, angle };
}

function pinIcon(color, label, dim) {
  return L.divIcon({
    className: '',
    html: `<div class="map-pin ${dim ? 'dim' : ''}" style="background:${color}"><span>${label}</span></div>`,
    iconSize: [28, 28], iconAnchor: [14, 28], popupAnchor: [0, -26],
  });
}

function drawMap() {
  routeLayer.clearLayers();
  markerIndex = {};
  activeLegLayers = [];
  highlightedLegKey = null;
  const ad = activeDay();
  const days = state.showAll ? state.days : (ad ? [ad] : []);
  const ordered = [...days].sort((a, b) => (a.id === state.activeDayId) - (b.id === state.activeDayId));
  const bounds = [];

  ordered.forEach(day => {
    const di = state.days.indexOf(day);
    const isActive = day.id === state.activeDayId;
    const calc = computeDay(day);

    day.stops.forEach((s, i) => {
      if (i > 0) {
        const prev = day.stops[i - 1], leg = calc.rows[i].leg;
        const pts = leg.coords?.length ? leg.coords : [[prev.lat, prev.lng], [s.lat, s.lng]];
        const segColor = isActive ? legShade(day.color, i - 1) : day.color;
        const baseWeight = isActive ? 5.5 : 3;
        let casing = null;
        if (isActive && leg.coords) {
          casing = L.polyline(pts, { color: '#fff', weight: 9, opacity: 0.75 }).addTo(routeLayer);
        }
        const line = L.polyline(pts, {
          color: segColor,
          weight: baseWeight,
          opacity: isActive ? 0.88 : 0.35,
          dashArray: leg.coords ? ((leg.mode === 'foot' || leg.mode === 'plane') ? '6 8' : (leg.estimated ? '10 6' : null)) : '6 8',
        }).addTo(routeLayer);
        const stepStr = `${i}→${i + 1}`;
        const label = `${MODES[leg.mode].icon} ${leg.min != null ? fmtDur(leg.min) : '…'}`;
        line.bindTooltip(`<b>#${stepStr}</b> ${label}` + (leg.transit ? '<br>' + esc(leg.transit) : ''), { sticky: true });

        let badge = null;
        const arrows = [];
        if (isActive && pts.length >= 2) {
          // Place directional chevrons along the leg so overlapping outgoing/return roads show clear flow
          const fracs = pts.length > 12 ? [0.28, 0.72] : [0.5];
          fracs.forEach(f => {
            const sp = samplePointAt(pts, f);
            if (!sp) return;
            const ar = L.marker([sp.lat, sp.lng], {
              interactive: false, zIndexOffset: 200,
              icon: L.divIcon({
                className: '',
                html: `<div class="leg-arrow" style="color:${segColor};transform:rotate(${Math.round(sp.angle)}deg)">➤</div>`,
                iconSize: [14, 14], iconAnchor: [7, 7],
              }),
            }).addTo(routeLayer);
            arrows.push(ar);
          });
          // Offset midpoint slightly along normal if multiple legs exist, and keep zIndex below pins (pins=1000)
          const mid = samplePointAt(pts, 0.5) || { lat: pts[Math.floor(pts.length / 2)][0], lng: pts[Math.floor(pts.length / 2)][1] };
          badge = L.marker([mid.lat, mid.lng], {
            interactive: false, zIndexOffset: 300,
            icon: L.divIcon({
              className: '',
              html: `<div class="leg-label" style="border-color:${segColor}"><span class="step-tag" style="background:${segColor}">${stepStr}</span>${label}</div>`,
              iconSize: null, iconAnchor: [38, 12],
            }),
          }).addTo(routeLayer);

          const legKey = `${day.id}:${i}`;
          activeLegLayers.push({ key: legKey, line, casing, badge, arrows, baseWeight });
          line.on('mouseover', () => highlightLeg(legKey));
          line.on('mouseout', () => highlightLeg(null));
        }
        line.on('click', () => { if (!isActive) setActive(day.id, 'day'); });
      }
      const row = calc.rows[i];
      const m = L.marker([s.lat, s.lng], {
        icon: pinIcon(day.color, state.showAll ? `${di + 1}-${i + 1}` : i + 1, !isActive),
        draggable: isActive,
        zIndexOffset: isActive ? 1000 : 0,
      }).addTo(routeLayer);
      m.bindPopup(`<b>Day ${di + 1} · #${i + 1} ${esc(s.name)}</b>${s.addr ? `<br><small>${esc(s.addr)}</small>` : ''}
        <br>${i === 0 ? '出發' : '到達'} ${fmtClock(row.arrive)} · 離開 ${fmtClock(row.depart)} · 停留 ${fmtDur(+s.stay || 0)}
        <br><a href="${gmapsPlaceUrl(s)}" target="_blank" rel="noopener">喺 Google Maps 睇 ↗</a>`);
      m.on('click', () => { if (!isActive) setActive(day.id, false); });
      m.on('mouseover', () => {
        if (pinMode || tlState.active) return;
        const pt = map.latLngToContainerPoint(m.getLatLng());
        showHoverCard(day, di, s, i, row, { mode: 'pin', x: pt.x, y: pt.y });
      });
      m.on('mouseout', () => hideHoverCard(s.id));
      m.on('dragstart', () => hideHoverCard());
      m.on('dragend', ev => {
        const p = ev.target.getLatLng();
        s.lat = +p.lat.toFixed(6); s.lng = +p.lng.toFixed(6);
        delete s.placeId; delete s.gUri;
        commit(false);
      });
      if (isActive) markerIndex[s.id] = m;
      if (isActive || state.showAll) bounds.push([s.lat, s.lng]);
    });
  });

  if (fitPending) {
    const mode = fitPending;
    fitPending = false;
    let targetPts = bounds;
    if (mode === 'day' && ad && ad.stops.length) {
      // Focus tightly on the active day's travel/sightseeing zone (excluding far-away overnight transit hotels when sightseeing stops exist)
      const sights = ad.stops.filter(s => !s.isHotel && !(s.name || '').startsWith('🏨'));
      const use = sights.length ? sights : ad.stops;
      targetPts = use.map(s => [s.lat, s.lng]);
    }
    if (targetPts.length === 1) map.flyTo(targetPts[0], Math.max(map.getZoom(), 14), { duration: 0.7 });
    else if (targetPts.length > 1) map.flyToBounds(targetPts, { padding: [55, 55], maxZoom: 15, duration: 0.75 });
  }
}

/* ---------------- Pin mode ---------------- */
let pinMode = false;
function setPinMode(on) {
  pinMode = on;
  $('#btnPin').classList.toggle('on', on);
  $('#btnPin').textContent = on ? '📍 篤 pin 模式（再撳關閉）' : '📍 喺地圖篤 pin 加地點';
  $('#pinBanner').hidden = !on;
  $('#map').classList.toggle('pin-mode', on);
}
$('#btnPin').addEventListener('click', () => setPinMode(!pinMode));
$('#btnPinDone').addEventListener('click', () => setPinMode(false));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (pinMode) setPinMode(false); modal.hidden = true; }
});

map.on('click', e => {
  if (!pinMode) return;
  const { lat, lng } = e.latlng;
  const stop = addStop({ name: '📍 讀取地名中…', lat: +lat.toFixed(6), lng: +lng.toFixed(6) });
  fitPending = false;
  fillName(stop, lat, lng);
});

/* ---------------- Trip Mode (Photos, Suggestions, PDF Export) ---------------- */
let tripMode = false;
let tripEditMode = false;
const wikiLoading = new Set();

function setTripMode(on) {
  tripMode = on;
  if (!on) tripEditMode = false;
  $('#btnTripMode').classList.toggle('on', on);
  $('#btnTripMode').textContent = on ? T('✏️ 返回編輯', '✏️ Editor') : T('📖 小冊子', '📖 Booklet');
  $('#btnTripEdit').classList.toggle('on', tripEditMode);
  $('#btnTripEdit').textContent = tripEditMode ? T('✅ 完成編輯', '✅ Done Editing') : T('✏️ 編輯', '✏️ Edit');
  $('#tripView').hidden = !on;
  if (on) {
    renderTripMode();
    enrichAllStops(false);
  } else {
    map.invalidateSize();
  }
}

$('#btnTripMode').addEventListener('click', () => setTripMode(!tripMode));
$('#btnExitTrip').addEventListener('click', () => setTripMode(false));
$('#btnTripEdit').addEventListener('click', () => {
  tripEditMode = !tripEditMode;
  $('#btnTripEdit').classList.toggle('on', tripEditMode);
  $('#btnTripEdit').textContent = tripEditMode ? T('✅ 完成編輯', '✅ Done Editing') : T('✏️ 編輯', '✏️ Edit');
  renderTripMode();
  if (tripEditMode) $('#tripTitleEdit')?.focus();
});
$('#btnPrintPdf').addEventListener('click', exportBookletPdf);
$('#btnRefreshInfo').addEventListener('click', () => {
  Object.keys(weatherCache).forEach(k => delete weatherCache[k]);
  enrichAllStops(true);
});

function isBadPhotoUrl(u) {
  if (!u) return true;
  if (/\.svg(\.png)?(\?|$)|\.gif(\?|$)/i.test(u)) return true;
  if (/(^|[\/_\-.])(logo|map|locator|flag|emblem|coat_of_arms|crest|seal|icon|symbol|diagram|chart|globe|blank|silhouette|wordmark|signature|route_map|karte|plan|monogram)([\/_\-.]|$)/i.test(u)) return true;
  return false;
}

async function fetchGooglePlaceInfo(stop, usedPhotos) {
  if (!googleSearchOn()) return { photo: '', desc: '' };
  try {
    const q = (stop.name || '').replace(/[🏨📍⭐]/g, '').replace(/（(?:出發|入住|建議住宿)）/g, '').trim();
    if (!q) return { photo: '', desc: '' };
    const isFood = /餐廳|拉麵|壽司|燒肉|鰻魚|咖啡|美食|市場|居酒屋|甜品|cafe|restaurant|ramen|sushi|food|dining/i.test(q);
    const d = await gFetch('places/v1/places:searchText', {
      method: 'POST',
      body: {
        textQuery: isFood ? q : q,
        languageCode: apiLang(),
        maxResultCount: 4,
        locationBias: { circle: { center: { latitude: +stop.lat, longitude: +stop.lng }, radius: 2000 } },
      },
      fieldMask: 'places.photos,places.editorialSummary,places.location,places.types',
    });
    // Only accept places reasonably close to the stop's real coordinates (<= 25 km)
    const nearby = (d.places || []).filter(p => {
      if (!p.location) return true;
      return haversineKm(stop, { lat: p.location.latitude, lng: p.location.longitude }) <= 25;
    });
    const desc = nearby.find(p => p.editorialSummary?.text)?.editorialSummary?.text || '';
    const photoNames = [];
    nearby.forEach(p => (p.photos || []).slice(0, 4).forEach(ph => { if (ph.name) photoNames.push(ph.name); }));
    for (const name of photoNames) {
      const m = await gFetch(`places/v1/${name}/media?maxWidthPx=600&skipHttpRedirect=true`);
      if (m.photoUri && !isBadPhotoUrl(m.photoUri) && !usedPhotos.has(m.photoUri)) return { photo: m.photoUri, desc };
    }
    return { photo: '', desc };
  } catch {}
  return { photo: '', desc: '' };
}

async function fetchCommonsGeoPhoto(lat, lng, usedPhotos) {
  try {
    const qs = new URLSearchParams({
      action: 'query', generator: 'geosearch', ggscoord: `${lat}|${lng}`,
      ggsradius: '350', ggsnamespace: '6', ggslimit: '10',
      prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: '600', format: 'json', origin: '*',
    });
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${qs}`);
    if (!res.ok) return '';
    const d = await res.json();
    const pages = Object.values(d.query?.pages || {});
    for (const p of pages) {
      const ii = p.imageinfo?.[0];
      if (!ii || !/^image\/(jpeg|webp)/.test(ii.mime || '')) continue;
      const u = ii.thumburl || ii.url;
      if (u && !isBadPhotoUrl(u) && !usedPhotos.has(u)) return u;
    }
  } catch {}
  return '';
}

async function wikiQuery(host, params, usedPhotos = new Set(), stopCoords = null) {
  const qs = new URLSearchParams({ action: 'query', prop: 'pageimages|extracts|coordinates', exintro: '1', explaintext: '1', exsentences: '2', pithumbsize: '600', variant: 'zh-hk', format: 'json', origin: '*', ...params });
  const res = await fetch(`https://${host}/w/api.php?${qs}`);
  if (!res.ok) return null;
  const d = await res.json();
  let pages = Object.values(d.query?.pages || {});
  if (!pages.length) return null;
  // Strictly reject unrelated Wikipedia articles (e.g. rock bands, history empires, distant airports)
  if (stopCoords && stopCoords.lat != null && stopCoords.lng != null) {
    pages = pages.filter(p => {
      const c = p.coordinates?.[0];
      if (!c) return false; // non-geographic article (like Oasis band or Greater East Asia Co-Prosperity Sphere!)
      return haversineKm(stopCoords, { lat: c.lat, lng: c.lon }) <= 20;
    });
    if (!pages.length) return null;
  }
  const goodThumb = p => {
    const u = p.thumbnail?.source || '';
    return u && !isBadPhotoUrl(u) ? u : '';
  };
  pages.sort((a, b) => {
    const ua = goodThumb(a), ub = goodThumb(b);
    const sa = ua && !usedPhotos.has(ua) ? 2 : (ua ? 1 : 0);
    const sb = ub && !usedPhotos.has(ub) ? 2 : (ub ? 1 : 0);
    return sb - sa;
  });
  const p = pages[0];
  return { photo: goodThumb(p), desc: (p.extract || '').trim() };
}

async function fetchStopWiki(stop, usedPhotos = new Set()) {
  const rawName = (stop.name || '').replace(/[🏨📍⭐]/g, '').replace(/（(?:出發|入住|建議住宿)）/g, '').trim();
  const parenMatch = rawName.match(/[（(]([^）)]+)[）)]/);
  const specificSub = parenMatch ? parenMatch[1].trim() : '';
  const cleanMain = cleanPlaceQuery(stop).replace(/^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/, '').trim();
  const coords = (stop.lat != null && stop.lng != null) ? { lat: +stop.lat, lng: +stop.lng } : null;
  let best = { photo: '', desc: '' };
  const merge = r => {
    if (!r) return;
    if ((!best.photo || usedPhotos.has(best.photo)) && r.photo && !isBadPhotoUrl(r.photo) && !usedPhotos.has(r.photo)) best.photo = r.photo;
    if (!best.desc && r.desc) best.desc = r.desc;
  };

  // 1. Google Places exact photo (real building/food photos!) + editorial summary
  if (googleSearchOn() && coords) {
    const gInfo = await fetchGooglePlaceInfo(stop, usedPhotos);
    if (gInfo.photo) best.photo = gInfo.photo;
    if (gInfo.desc) best.desc = gInfo.desc;
  }

  // 2. Coordinate-verified Wikipedia lookup (specific sub-name -> tight 400m geosearch -> main name)
  if (specificSub && specificSub.length >= 2) {
    merge(await wikiQuery('zh.wikipedia.org', { generator: 'search', gsrsearch: specificSub, gsrlimit: '5' }, usedPhotos, coords).catch(() => null));
  }
  if ((!best.photo || !best.desc) && coords) {
    merge(await wikiQuery('zh.wikipedia.org', { generator: 'geosearch', ggscoord: `${coords.lat}|${coords.lng}`, ggsradius: '400', ggslimit: '6' }, usedPhotos, coords).catch(() => null));
  }
  if ((!best.photo || !best.desc) && cleanMain && cleanMain.length >= 2) {
    merge(await wikiQuery('zh.wikipedia.org', { generator: 'search', gsrsearch: cleanMain, gsrlimit: '5' }, usedPhotos, coords).catch(() => null));
  }
  if ((!best.photo || usedPhotos.has(best.photo)) && coords) {
    // 3. Exact-location real JPEG photograph from Wikimedia Commons
    const cm = await fetchCommonsGeoPhoto(coords.lat, coords.lng, usedPhotos);
    if (cm) best.photo = cm;
  }
  if (!best.photo && coords) {
    merge(await wikiQuery('en.wikipedia.org', { generator: 'geosearch', ggscoord: `${coords.lat}|${coords.lng}`, ggsradius: '400', ggslimit: '5' }, usedPhotos, coords).catch(() => null));
  }
  return best;
}

async function enrichAllStops(force) {
  const usedPhotos = new Set();
  const targets = [];
  state.days.forEach(d => d.stops.forEach(s => {
    if (!force && s.photo && !isBadPhotoUrl(s.photo)) usedPhotos.add(s.photo);
    if (force || (!s.wikiFetched && !s.photo) || isBadPhotoUrl(s.photo)) targets.push(s);
  }));
  if (!targets.length) return;
  const workers = Array.from({ length: Math.min(4, targets.length) }, async () => {
    while (targets.length) {
      const s = targets.shift();
      if (!s || wikiLoading.has(s.id)) continue;
      wikiLoading.add(s.id);
      if (tripMode) renderTripMode();
      const info = await fetchStopWiki(s, usedPhotos);
      if (force || !s.customPhoto) {
        s.photo = info.photo || '';
        if (s.photo) usedPhotos.add(s.photo);
      }
      if (force || !s.customDesc) {
        if (!s.customDesc) s.wikiDesc = info.desc || '';
      }
      s.wikiFetched = true;
      wikiLoading.delete(s.id);
      save();
      if (tripMode) scheduleRender();
    }
  });
  await Promise.all(workers);
}

function daySuggestions(day, calc) {
  const tips = [];
  const n = day.stops.length;
  if (!n) return [T('呢日未有地點，返回編輯模式加返幾個景點啦。', 'No stops yet for this day.')];
  if (n >= 6) tips.push(T(`⚡ 今日排咗 ${n} 個地點，行程較緊湊，建議預留交通同排隊緩衝時間。`, `⚡ ${n} stops planned today — fairly packed, leave buffer time for transit & queues.`));
  else if (n >= 3) tips.push(T(`✨ 今日共 ${n} 個地點，節奏適中，可以慢慢行。`, `✨ ${n} stops today — well-balanced pace.`));
  else tips.push(T(`🌿 今日行程輕鬆，時間充裕，可以隨性加插附近咖啡店或美食。`, `🌿 Relaxed schedule with plenty of time for cafes or spontaneous stops.`));

  let walkMin = 0;
  calc.rows.forEach(r => { if (r.leg?.mode === 'foot' && r.leg.min) walkMin += r.leg.min; });
  if (walkMin >= 60) tips.push(T(`👟 今日預計步行共 ${fmtDur(walkMin)}，記得着對舒服嘅波鞋同帶水。`, `👟 ~${fmtDur(walkMin)} walking today — wear comfortable shoes and bring water.`));
  if (calc.travel >= 150) tips.push(T(`🚗 今日總交通時間達 ${fmtDur(calc.travel)}，建議準備行動電源同下載離線地圖。`, `🚗 Total travel time is ${fmtDur(calc.travel)} — bring a power bank and offline maps.`));
  if (calc.end != null && calc.end >= 22 * 60) tips.push(T(`🌙 預計 ${fmtClock(calc.end, true)} 先完成行程，記得留意尾班車／交通時間。`, `🌙 Finishes around ${fmtClock(calc.end, true)} — check last train/bus times.`));
  if (toMin(day.startTime) <= 8 * 60) tips.push(T(`☀️ 出發時間較早（${day.startTime}），建議前一晚執好嘢同早啲休息。`, `☀️ Early start (${day.startTime}) — prep bags the night before.`));
  const di = state.days.indexOf(day);
  const wx = di >= 0 ? getDayWeather(day, di) : null;
  if (wx) {
    if (wx.icon === '❄️' || wx.min <= 4) tips.push(T(`🧥 當日氣溫偏低（${wx.min}°–${wx.max}°C，${wx.label}），記得着羽絨、保暖內衣同防滑鞋！`, `🧥 Cold weather (${wx.min}°–${wx.max}°C, ${wx.label}) — pack a warm coat, layers & non-slip shoes!`));
    else if (wx.max >= 30) tips.push(T(`🧴 當日較炎熱（${wx.min}°–${wx.max}°C），記得搽防曬同多飲水。`, `🧴 Hot weather (${wx.min}°–${wx.max}°C) — bring sunscreen and stay hydrated.`));
    if (wx.rain != null && wx.rain >= 45 || wx.icon === '🌧' || wx.icon === '⛈') tips.push(T(`☔ 預計有機會落雨（${wx.label}${wx.rain != null ? ' ' + wx.rain + '%' : ''}），記得隨身帶遮或雨衣。`, `☔ Rain likely (${wx.label}${wx.rain != null ? ' ' + wx.rain + '%' : ''}) — bring an umbrella.`));
  }
  return tips;
}

function stopSuggestions(s, row, i) {
  const chips = [];
  const arrH = Math.floor(((row.arrive || 0) % 1440) / 60);
  if (arrH >= 11 && arrH <= 13) chips.push(T('🍽 啱啱午飯時段，建議順便搵附近餐廳或提早訂位', '🍽 Lunchtime — great spot to grab lunch or book ahead'));
  else if (arrH >= 17 && arrH <= 19) chips.push(T('🌅 黃昏／晚飯時段，適合睇日落或安排晚餐', '🌅 Sunset / dinner time — great for views or dinner'));
  else if (arrH >= 20) chips.push(T('🌃 夜間行程，記得確認景點開放時間', '🌃 Evening visit — double-check closing hours'));
  if ((+s.stay || 0) >= 120) chips.push(T('⏳ 預計停留較耐，可先查定門票或預約', '⏳ Longer stay — check tickets or reservations'));
  if (i === 0) chips.push(T('🎒 第一站：出發前檢查證件、車票同充電', '🎒 First stop: check passport, tickets & battery'));
  if (row.leg?.mode === 'foot' && row.leg.min >= 30) chips.push(T(`🚶 上一段步行 ${fmtDur(row.leg.min)}，落雨記得帶遮`, `🚶 ${fmtDur(row.leg.min)} walk before this stop`));
  return chips;
}

function renderTripMode() {
  const box = $('#tripContent');
  if (!state.days.length) {
    box.innerHTML = `<div class="empty" style="padding:40px">未有任何行程 —— 撳左上角「← 返回編輯」加返景點先啦！</div>`;
    return;
  }
  const totalStops = state.days.reduce((a, d) => a + d.stops.length, 0);
  let totalTravel = 0, totalKm = 0;
  const calcs = state.days.map(d => {
    const c = computeDay(d);
    totalTravel += c.travel; totalKm += c.km;
    return c;
  });
  const dateRange = state.startDate
    ? `${dayDate(0)}${state.days.length > 1 ? ' ～ ' + dayDate(state.days.length - 1) : ''}`
    : `共 ${state.days.length} 日行程`;

  const seenHotels = new Set();
  const isHotelStop = s => !!(s.isHotel || (s.name || '').startsWith('🏨'));
  const hotelKey = s => `${cleanPlaceQuery(s)}|${(+s.lat).toFixed(3)},${(+s.lng).toFixed(3)}`;

  const daysHtml = state.days.map((day, di) => {
    const calc = calcs[di];
    const dTips = daySuggestions(day, calc);
    const firstStop = day.stops[0];
    const firstIsHotel = firstStop && isHotelStop(firstStop);
    const items = day.stops.map((s, i) => {
      const row = calc.rows[i];
      const legHtml = (i > 0 && row.leg) ? `
        <div class="t-leg" style="--dc:${day.color}">
          <span>${MODES[row.leg.mode].icon} <b>${modeLabel(row.leg.mode)}</b> · ${fmtDur(row.leg.min)}${row.leg.km ? ' (' + row.leg.km.toFixed(1) + ' km)' : ''}${row.leg.transit ? ' · ' + esc(row.leg.transit) : ''}</span>
        </div>` : '';
      let isRepeatOtherDayHotel = false;
      if (isHotelStop(s)) {
        const hk = hotelKey(s);
        const sameAsMorning = i > 0 && firstIsHotel && (haversineKm(firstStop, s) < 0.35 || hotelKey(firstStop) === hk);
        const alreadySeen = seenHotels.has(hk);
        seenHotels.add(hk);
        if (sameAsMorning) {
          const cleanNm = (s.name || '').replace(/🏨\s*/, '').replace(/（入住）$/, '').trim();
          return legHtml + `
            <div class="t-return-hotel" style="--dc:${day.color}">
              <span>🌙 <b>${T('返回酒店休息：', 'Return to hotel: ')}</b>${esc(cleanNm)}</span>
              <span class="t-ret-time">${T('預計到達', 'Arrive')} ${fmtClock(row.arrive)}</span>
            </div>`;
        }
        if (alreadySeen) isRepeatOtherDayHotel = true;
      }
      const loading = wikiLoading.has(s.id);
      const photoHtml = s.photo
        ? `<img src="${esc(s.photo)}" alt="${esc(s.name)}" crossorigin="anonymous" onerror="this.style.display='none'">`
        : `<div class="t-photo-placeholder"><span class="big">${loading ? '⏳' : '📷'}</span>${loading ? T('搜尋相片中…', 'Loading photo…') : T('暫無相片<br>可自訂上傳', 'No photo<br>Upload custom')}</div>`;
      const chips = isRepeatOtherDayHotel ? [] : stopSuggestions(s, row, i);
      const note = s.tip || '';
      const descBlock = isRepeatOtherDayHotel ? '' : (tripEditMode
        ? `<textarea class="t-desc-edit no-print" data-tact="desc" data-day="${day.id}" data-idx="${i}" placeholder="${T('✏️ 輸入或修改景點簡介…', '✏️ Edit place description…')}">${esc(s.wikiDesc || '')}</textarea>
           <div class="t-desc-print ${(s.wikiDesc || '').trim() ? 'has-desc' : ''}">${esc(s.wikiDesc || '')}</div>`
        : (s.wikiDesc ? `<div class="t-stop-desc">${esc(s.wikiDesc)}</div>` : ''));
      const noteBlock = isRepeatOtherDayHotel
        ? `<div class="t-stop-addr">${i === 0 ? T('☀️ 由酒店出發開始今日行程', '☀️ Depart from hotel') : T('🌙 返回入住休息', '🌙 Return to hotel')}</div>`
        : (tripEditMode
          ? `<textarea class="t-note no-print" data-tact="tip" data-day="${day.id}" data-idx="${i}" placeholder="${T('✏️ 自訂備註／旅遊建議（會一齊匯出到 PDF／Word）', '✏️ Custom note / travel tip (included in PDF & Word)')}">${esc(note)}</textarea>
             <div class="t-note-print ${note.trim() ? 'has-note' : ''}">💡 ${T('備註：', 'Note: ')}${esc(note)}</div>`
          : (note.trim() ? `<div class="t-note-view">💡 ${esc(note)}</div>` : ''));
      return legHtml + `
        <div class="t-stop" style="--dc:${day.color}">
          <div class="t-photo-box">
            ${photoHtml}
            <span class="t-badge">${s.isHotel ? '🏨' : i + 1}</span>
            <button class="t-photo-btn no-print" data-tact="photo" data-day="${day.id}" data-idx="${i}">${T('📷 更換相片', '📷 Change Photo')}</button>
          </div>
          <div class="t-stop-body">
            <div class="t-stop-top">
              <div class="t-stop-name">${esc(s.name)}</div>
              <div class="t-stop-time">${i === 0 ? T('出發', 'Start') : T('到達', 'Arrive')} ${fmtClock(row.arrive)}${isRepeatOtherDayHotel ? '' : ` → ${T('離開', 'Leave')} ${fmtClock(row.depart)} (${T('停留', 'Stay')} ${fmtDur(+s.stay || 0)})`}</div>
            </div>
            ${s.addr ? `<div class="t-stop-addr">📍 ${esc(s.addr)}</div>` : ''}
            ${descBlock}
            ${chips.length ? `<div class="t-stop-tips">${chips.map(c => `<span class="t-chip">${esc(c)}</span>`).join('')}</div>` : ''}
            ${noteBlock}
          </div>
        </div>`;
    }).join('');

    const wx = getDayWeather(day, di);
    const wxPill = wx ? `<span class="t-wx-pill">${esc(wx.icon + ' ' + wx.label + ' ' + wx.min + '°–' + wx.max + '°C' + (wx.rain != null && wx.rain >= 20 ? ' · ☔' + wx.rain + '%' : '') + (wx.note ? ' (' + wx.note + ')' : ''))}</span>` : '';
    return `
      <section class="t-day" style="--dc:${day.color}">
        <div class="t-day-head">
          <h2>Day ${di + 1}${day.theme ? ' · ' + esc(day.theme) : ''}</h2>
          <span class="t-date">${dayDate(di)}</span>
          ${wxPill}
          <span class="t-sum">${day.stops.length} ${T('個地點', 'stops')} · ${day.startTime} – ${fmtClock(calc.end, true)} · ${T('交通', 'Travel')} ${fmtDur(calc.travel)}${calc.km ? ' / ' + calc.km.toFixed(1) + ' km' : ''}</span>
        </div>
        <div class="t-day-tips">
          <b>💡 Day ${di + 1} ${T('行程建議', 'Tips')}</b>
          <ul>${dTips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
        </div>
        ${items || `<div class="empty">${T('呢日未有地點', 'No stops')}</div>`}
      </section>`;
  }).join('');

  const aw = tripAvgWeather();
  const titleHtml = tripEditMode
    ? `<input id="tripTitleEdit" class="t-title-edit no-print" data-tact="tripTitle" value="${esc(state.name || '')}" placeholder="${T('輸入行程標題…', 'Enter trip title…')}" />
       <h1 class="t-desc-print has-desc">🗺️ ${esc(state.name || T('我的行程', 'My Trip'))}</h1>`
    : `<h1>🗺️ ${esc(state.name || T('我的行程', 'My Trip'))}</h1>`;
  box.innerHTML = `
    <header class="trip-cover">
      <div>
        ${titleHtml}
        <div class="meta"><span>📅 ${esc(dateRange)}</span></div>
      </div>
      <div class="trip-stats">
        <div class="trip-stat"><b>${state.days.length}</b><span>${T('日數', 'Days')}</span></div>
        <div class="trip-stat"><b>${totalStops}</b><span>${T('景點', 'Stops')}</span></div>
        ${aw ? `<div class="trip-stat"><b>${aw.avg}°C</b><span>${T('平均氣溫', 'Avg Temp')} (${aw.min}°–${aw.max}°)</span></div>` : ''}
        <div class="trip-stat"><b>${fmtDur(totalTravel)}</b><span>${T('總交通', 'Travel')}</span></div>
        ${totalKm ? `<div class="trip-stat"><b>${totalKm.toFixed(1)} km</b><span>${T('總距離', 'Distance')}</span></div>` : ''}
      </div>
    </header>
    ${daysHtml}`;
}

const tripPhotoInput = document.createElement('input');
tripPhotoInput.type = 'file';
tripPhotoInput.accept = 'image/*';
tripPhotoInput.hidden = true;
document.body.appendChild(tripPhotoInput);
let photoTarget = null;

$('#tripContent').addEventListener('click', e => {
  const btn = e.target.closest('[data-tact="photo"]');
  if (!btn) return;
  photoTarget = { day: btn.dataset.day, idx: +btn.dataset.idx };
  tripPhotoInput.click();
});
$('#tripContent').addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.tact === 'tripTitle') {
    state.name = el.value;
    $('#tripName').value = state.name;
    const h1 = el.nextElementSibling;
    if (h1) h1.textContent = '🗺️ ' + (state.name || T('我的行程', 'My Trip'));
    save();
    return;
  }
  if (el.dataset.tact === 'desc') {
    const day = findDay(el.dataset.day), s = day?.stops[+el.dataset.idx];
    if (!s) return;
    s.wikiDesc = el.value;
    s.customDesc = !!el.value.trim();
    const pr = el.nextElementSibling;
    if (pr && pr.classList.contains('t-desc-print')) {
      pr.textContent = s.wikiDesc;
      pr.classList.toggle('has-desc', !!s.wikiDesc.trim());
    }
    save();
    return;
  }
  if (el.dataset.tact !== 'tip') return;
  const day = findDay(el.dataset.day), s = day?.stops[+el.dataset.idx];
  if (!s) return;
  s.tip = el.value;
  const pr = el.nextElementSibling;
  if (pr && pr.classList.contains('t-note-print')) {
    pr.textContent = '💡 備註：' + s.tip;
    pr.classList.toggle('has-note', !!s.tip.trim());
  }
  save();
});
tripPhotoInput.addEventListener('change', e => {
  const f = e.target.files[0];
  if (!f || !photoTarget) return;
  const day = findDay(photoTarget.day), s = day?.stops[photoTarget.idx];
  if (!s) return;
  const img = new Image();
  const url = URL.createObjectURL(f);
  img.onload = () => {
    const max = 600;
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.width * scale);
    cv.height = Math.round(img.height * scale);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    s.photo = cv.toDataURL('image/jpeg', 0.8);
    s.customPhoto = true;
    URL.revokeObjectURL(url);
    save();
    renderTripMode();
  };
  img.src = url;
  e.target.value = '';
});

/* ---------------- Full Trip Timelapse ---------------- */
const tlLayer = L.layerGroup().addTo(map);
let tlState = { active: false, playing: false, speed: 1, raf: null, segs: [], segIdx: 0, segT: 0, lastTs: 0, vehicle: null, activeTrail: null, completedTrails: [], stats: null, waitingTiles: false, camToken: 0 };

function buildTimelapseData() {
  const segs = [];
  let totalStops = 0, totalKm = 0, totalTravel = 0, flights = 0, drives = 0, walks = 0;
  let prevStop = null, prevDi = -1;
  const allPts = [];

  state.days.forEach((day, di) => {
    const calc = computeDay(day);
    day.stops.forEach((s, si) => {
      totalStops++;
      allPts.push([s.lat, s.lng]);
      if (si === 0 && prevStop) {
        // Connect end of previous day to start of this day
        const dKm = haversineKm(prevStop, s);
        if (dKm > 0.2) {
          const isFlight = dKm > 250;
          const pts = isFlight ? curvedArc(prevStop, s, 44) : [[prevStop.lat, prevStop.lng], [s.lat, s.lng]];
          if (isFlight) flights++;
          totalKm += dKm;
          segs.push({
            di, color: day.color, mode: isFlight ? 'plane' : 'car',
            icon: isFlight ? '✈️' : '🚗', isFlight,
            fromName: prevStop.name, toName: s.name,
            pts, km: dKm, min: isFlight ? Math.max(40, Math.round((dKm / 800) * 60 + 30)) : Math.max(5, Math.round(dKm * 1.8)),
            dayLabel: `Day ${prevDi + 1} → Day ${di + 1}`,
            toStop: s, toIdx: si, arrive: calc.rows[si].arrive,
          });
        }
      } else if (si > 0) {
        const leg = calc.rows[si].leg;
        const a = day.stops[si - 1];
        const straightKm = haversineKm(a, s);
        const isFlight = leg.mode === 'plane' || straightKm > 250;
        const mode = isFlight ? 'plane' : leg.mode;
        const pts = isFlight ? curvedArc(a, s, 44) : (leg.coords?.length > 1 ? leg.coords : [[a.lat, a.lng], [s.lat, s.lng]]);
        const km = leg.km || straightKm;
        const min = leg.min || Math.max(1, Math.round(km * 2));
        totalKm += km;
        totalTravel += min;
        if (isFlight) flights++;
        else if (mode === 'foot') walks++;
        else drives++;
        segs.push({
          di, color: day.color, mode, icon: MODES[mode]?.icon || '🚗', isFlight,
          fromName: a.name, toName: s.name, pts, km, min,
          dayLabel: `Day ${di + 1}`,
          toStop: s, toIdx: si, arrive: calc.rows[si].arrive,
        });
      }
      prevStop = s; prevDi = di;
    });
  });

  // Precompute cumulative distances along each segment for constant-speed interpolation
  segs.forEach(seg => {
    const cum = [0];
    let tot = 0;
    for (let i = 1; i < seg.pts.length; i++) {
      tot += Math.hypot(seg.pts[i][0] - seg.pts[i - 1][0], seg.pts[i][1] - seg.pts[i - 1][1]);
      cum.push(tot);
    }
    seg.cum = cum;
    seg.totLen = tot || 1;
    // duration in ms at 1x speed (proportional but clamped for smooth viewing)
    seg.durMs = seg.isFlight ? 2600 : Math.max(1400, Math.min(3400, 1200 + seg.km * 45));
  });

  return { segs, allPts, stats: { days: state.days.filter(d => d.stops.length).length, totalStops, totalKm, totalTravel, flights, drives, walks } };
}

function interpSeg(seg, t) {
  const target = t * seg.totLen;
  let lo = 0, hi = seg.cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (seg.cum[mid] <= target) lo = mid; else hi = mid;
  }
  const span = seg.cum[hi] - seg.cum[lo] || 1;
  const frac = Math.max(0, Math.min(1, (target - seg.cum[lo]) / span));
  const p0 = seg.pts[lo], p1 = seg.pts[hi];
  const lat = p0[0] + (p1[0] - p0[0]) * frac;
  const lng = p0[1] + (p1[1] - p0[1]) * frac;
  const angle = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180 / Math.PI;
  const trail = seg.pts.slice(0, lo + 1);
  trail.push([lat, lng]);
  return { lat, lng, angle, trail };
}

function startTimelapse() {
  const data = buildTimelapseData();
  if (data.stats.totalStops < 2) {
    alert('需要至少 2 個地點先可以播放縮時回顧！');
    return;
  }
  if (tripMode) setTripMode(false);
  stopTimelapse(false);

  tlState.active = true;
  tlState.playing = true;
  tlState.segs = data.segs;
  tlState.allPts = data.allPts;
  tlState.stats = data.stats;
  tlState.segIdx = 0;
  tlState.segT = 0;
  tlState.lastTs = 0;
  tlState.completedTrails = [];

  $('#btnTimelapse').classList.add('on');
  $('#timelapseHud').hidden = false;
  $('#tlSummary').hidden = true;
  $('#tlPlayPause').textContent = '⏸';
  $('#tlSpeed').textContent = tlState.speed + 'x';

  // Dim normal route layer slightly while timelapse draws live trails
  routeLayer.clearLayers();
  tlLayer.clearLayers();

  // Draw faint ghost pins + clear stop name labels so user always knows where the timelapse is going!
  state.days.forEach((day, di) => {
    day.stops.forEach((s, i) => {
      L.marker([s.lat, s.lng], {
        icon: pinIcon(day.color, `${di + 1}-${i + 1}`, true),
        interactive: false,
      }).addTo(tlLayer);
    });
  });
  // Show starting stop name badge immediately
  const firstDay = state.days.find(d => d.stops.length);
  if (firstDay?.stops[0]) {
    const fs = firstDay.stops[0];
    L.marker([fs.lat, fs.lng], {
      interactive: false, zIndexOffset: 1600,
      icon: L.divIcon({ className: '', html: `<div class="tl-stop-lbl">${esc(fs.name)}</div>`, iconSize: null, iconAnchor: [-16, 18] }),
    }).addTo(tlLayer);
  }

  if (data.allPts.length) map.fitBounds(data.allPts, { paddingTopLeft: [70, 70], paddingBottomRight: [70, 150], maxZoom: 13 });
  setupTimelapseSegment(0);
  tlState.raf = requestAnimationFrame(stepTimelapse);
}

function targetZoomForSeg(seg) {
  if (seg.isFlight || seg.km >= 250) return 6;
  if (seg.km >= 80) return 9;
  if (seg.km >= 25) return 11;
  if (seg.km >= 5) return 13;
  if (seg.km >= 1.5) return 14;
  return 15;
}

function waitForMapTiles(maxWaitMs = 1600) {
  return new Promise(resolve => {
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
    const timer = setTimeout(finish, maxWaitMs);
    const layers = [];
    if (activeBase) {
      if (typeof activeBase.eachLayer === 'function') activeBase.eachLayer(l => layers.push(l));
      else layers.push(activeBase);
    }
    const loading = layers.filter(l => l._loading);
    if (!loading.length) {
      // Wait one tick after moveend in case tile requests are about to kick off
      setTimeout(() => {
        const still = layers.filter(l => l._loading);
        if (!still.length) { finish(); return; }
        let rem = still.length;
        still.forEach(l => l.once('load', () => { if (--rem <= 0) finish(); }));
      }, 120);
      return;
    }
    let rem = loading.length;
    loading.forEach(l => l.once('load', () => { if (--rem <= 0) finish(); }));
  });
}

function setupTimelapseSegment(idx) {
  const seg = tlState.segs[idx];
  if (!seg) return;
  const badge = $('#tlDayBadge');
  badge.textContent = seg.dayLabel;
  badge.style.background = seg.color;
  $('#tlTitle').textContent = `${seg.icon} ${seg.fromName} → ${seg.toName}`;
  const baseSub = `${seg.isFlight ? T('飛行', 'Flight') : modeLabel(seg.mode)} · ${fmtDur(seg.min)} · ${seg.km.toFixed(1)} km`;
  $('#tlSub').textContent = baseSub;

  // Show destination photo right inside the Timelapse HUD!
  const thumb = $('#tlThumb');
  if (thumb) {
    const ts = seg.toStop;
    if (ts?.photo && !isBadPhotoUrl(ts.photo)) {
      thumb.innerHTML = `<img src="${esc(ts.photo)}" alt="${esc(ts.name)}" onerror="this.parentElement.hidden=true">`;
      thumb.hidden = false;
    } else {
      thumb.hidden = true;
      if (ts && !ts.wikiFetched && !wikiLoading.has(ts.id)) {
        wikiLoading.add(ts.id);
        fetchStopWiki(ts).then(info => {
          if (info.photo && !ts.customPhoto) ts.photo = info.photo;
          if (info.desc && !ts.wikiDesc) ts.wikiDesc = info.desc;
          ts.wikiFetched = true;
          wikiLoading.delete(ts.id);
          save();
          if (tlState.active && tlState.segs[tlState.segIdx]?.toStop?.id === ts.id && ts.photo) {
            thumb.innerHTML = `<img src="${esc(ts.photo)}" alt="${esc(ts.name)}" onerror="this.parentElement.hidden=true">`;
            thumb.hidden = false;
          }
        }).catch(() => wikiLoading.delete(ts.id));
      }
    }
  }

  if (tlState.activeTrail) tlState.completedTrails.push(tlState.activeTrail);
  tlState.activeTrail = L.polyline([seg.pts[0]], {
    color: seg.color, weight: seg.isFlight ? 4 : 6, opacity: 0.92,
    dashArray: seg.isFlight ? '8 8' : null,
  }).addTo(tlLayer);

  const iconHtml = `<div class="tl-vehicle">${seg.icon}</div>`;
  if (!tlState.vehicle) {
    tlState.vehicle = L.marker(seg.pts[0], {
      icon: L.divIcon({ className: '', html: iconHtml, iconSize: [30, 30], iconAnchor: [15, 15] }),
      zIndexOffset: 2000, interactive: false,
    }).addTo(tlLayer);
  } else {
    tlState.vehicle.setIcon(L.divIcon({ className: '', html: iconHtml, iconSize: [30, 30], iconAnchor: [15, 15] }));
    tlState.vehicle.setLatLng(seg.pts[0]);
  }

  // Dynamic camera: smoothly zoom in/out for the segment and wait for map tiles to load before moving!
  const segBounds = L.latLngBounds(seg.pts).pad(0.15);
  const maxZ = targetZoomForSeg(seg);
  const curZ = map.getZoom();
  const targetZ = Math.min(maxZ, map.getBoundsZoom(segBounds, false, L.point(140, 220)));
  const zoomDelta = Math.abs(curZ - targetZ);
  const needsMove = zoomDelta >= 0.7 || !map.getBounds().pad(-0.15).contains(segBounds);

  if (needsMove) {
    const flySec = Math.max(0.75, Math.min(1.45, (0.75 + zoomDelta * 0.16) / Math.pow(tlState.speed, 0.35)));
    const token = ++tlState.camToken;
    tlState.waitingTiles = true;
    const release = () => {
      if (!tlState.active || tlState.camToken !== token) return;
      tlState.waitingTiles = false;
      tlState.lastTs = 0;
    };
    const safety = setTimeout(release, Math.round((flySec * 1000) + 2200));
    map.once('moveend', async () => {
      if (!tlState.active || tlState.camToken !== token) return;
      await waitForMapTiles(zoomDelta >= 2 ? 1800 : 1000);
      clearTimeout(safety);
      if (!tlState.active || tlState.camToken !== token) return;
      // Short visual breath after tiles appear so the viewer sees the crisp map clearly
      setTimeout(release, Math.round(280 / Math.sqrt(tlState.speed)));
    });
    map.flyToBounds(segBounds, {
      paddingTopLeft: [70, 70],
      paddingBottomRight: [70, 150],
      maxZoom: maxZ,
      duration: flySec,
      easeLinearity: 0.3,
    });
  } else {
    tlState.waitingTiles = false;
  }
}

function stepTimelapse(ts) {
  if (!tlState.active) return;
  if (!tlState.playing || tlState.waitingTiles) { tlState.lastTs = ts; tlState.raf = requestAnimationFrame(stepTimelapse); return; }
  if (!tlState.lastTs) tlState.lastTs = ts;
  const rawDt = Math.min(80, ts - tlState.lastTs);
  tlState.lastTs = ts;
  const dt = rawDt * tlState.speed;
  tlState.lastTs = ts;

  const seg = tlState.segs[tlState.segIdx];
  if (!seg) { finishTimelapse(); return; }

  tlState.segT += dt / seg.durMs;
  const clamped = Math.min(1, tlState.segT);
  const pos = interpSeg(seg, clamped);
  tlState.activeTrail.setLatLngs(pos.trail);
  tlState.vehicle.setLatLng([pos.lat, pos.lng]);

  // Rotate plane emoji subtly toward flight direction
  if (seg.isFlight) {
    const el = tlState.vehicle.getElement()?.querySelector('.tl-vehicle');
    if (el) el.style.transform = `rotate(${Math.round(pos.angle - 45)}deg)`;
  }

  const totalPct = ((tlState.segIdx + clamped) / tlState.segs.length) * 100;
  $('#tlFill').style.width = totalPct.toFixed(1) + '%';

  if (tlState.segT >= 1) {
    // Highlight arrived stop + show its clear destination name tag on the map!
    L.marker([seg.toStop.lat, seg.toStop.lng], {
      icon: pinIcon(seg.color, `${seg.di + 1}-${seg.toIdx + 1}`, false),
      zIndexOffset: 1500,
    }).addTo(tlLayer);
    L.marker([seg.toStop.lat, seg.toStop.lng], {
      interactive: false, zIndexOffset: 1650,
      icon: L.divIcon({ className: '', html: `<div class="tl-stop-lbl">${esc(seg.toStop.name)}</div>`, iconSize: null, iconAnchor: [-16, 18] }),
    }).addTo(tlLayer);

    tlState.segIdx++;
    tlState.segT = 0;
    if (tlState.segIdx >= tlState.segs.length) {
      finishTimelapse();
      return;
    }
    setupTimelapseSegment(tlState.segIdx);
  }
  tlState.raf = requestAnimationFrame(stepTimelapse);
}

function finishTimelapse() {
  tlState.playing = false;
  $('#tlPlayPause').textContent = '▶';
  $('#tlFill').style.width = '100%';
  const st = tlState.stats;
  $('#tlDayBadge').textContent = '🎉 旅程總結';
  $('#tlDayBadge').style.background = '#059669';
  $('#tlTitle').textContent = `${state.name || '我的行程'} · 完整回顧`;
  $('#tlSub').textContent = `共 ${st.days} 日 · ${st.totalStops} 個地點 · 總距離 ${st.totalKm.toFixed(1)} km`;

  const pills = [
    `📅 ${st.days} 日`,
    `📍 ${st.totalStops} 個地點`,
    `📏 ${st.totalKm.toFixed(1)} km`,
    `⏱ 交通 ${fmtDur(st.totalTravel)}`,
  ];
  if (st.flights) pills.push(`✈️ ${st.flights} 程飛機`);
  if (st.drives) pills.push(`🚗 ${st.drives} 段車程`);
  if (st.walks) pills.push(`🚶 ${st.walks} 段步行`);

  $('#tlSummary').innerHTML = `
    <div class="tl-summary-stats">${pills.map(p => `<span class="tl-pill">${p}</span>`).join('')}</div>
    <button id="tlArchiveBtn" class="primary">🌍 儲存至我的足跡</button>`;
  $('#tlSummary').hidden = false;
  $('#tlArchiveBtn').addEventListener('click', () => {
    archiveCurrentTripToFootprints();
    stopTimelapse(true);
    openFootprints();
  });

  if (tlState.allPts?.length) map.flyToBounds(tlState.allPts, { paddingTopLeft: [70, 70], paddingBottomRight: [70, 170], maxZoom: 13, duration: 1.1 });
}

function stopTimelapse(restoreMap = true) {
  if (tlState.raf) cancelAnimationFrame(tlState.raf);
  tlState.active = false;
  tlState.playing = false;
  tlState.waitingTiles = false;
  tlState.camToken++;
  tlState.vehicle = null;
  tlState.activeTrail = null;
  tlLayer.clearLayers();
  $('#timelapseHud').hidden = true;
  $('#btnTimelapse').classList.remove('on');
  if (restoreMap) drawMap();
}

$('#btnTimelapse').addEventListener('click', () => tlState.active ? stopTimelapse(true) : startTimelapse());
$('#tlClose').addEventListener('click', () => stopTimelapse(true));
$('#tlReplay').addEventListener('click', startTimelapse);
$('#tlPlayPause').addEventListener('click', () => {
  if (!tlState.active) return;
  if (tlState.segIdx >= tlState.segs.length) { startTimelapse(); return; }
  tlState.playing = !tlState.playing;
  $('#tlPlayPause').textContent = tlState.playing ? '⏸' : '▶';
});
$('#tlSpeed').addEventListener('click', () => {
  const next = { 1: 2, 2: 4, 4: 1 }[tlState.speed] || 1;
  tlState.speed = next;
  $('#tlSpeed').textContent = next + 'x';
});

/* ---------------- Permanent World Footprint Record ---------------- */
const FP_STORE = 'tripPlanner.footprints.v1';
let footprints = { places: [], trips: [], flagColor: '#e6194b' };
try {
  const raw = JSON.parse(localStorage.getItem(FP_STORE));
  if (raw && Array.isArray(raw.places)) footprints = { places: raw.places, trips: raw.trips || [], flagColor: raw.flagColor || '#e6194b' };
} catch {}
const saveFootprints = () => localStorage.setItem(FP_STORE, JSON.stringify(footprints));

function flagIcon(color, count) {
  const badge = count > 1 ? `<span class="fp-cnt">${count}</span>` : '';
  const svg = `<svg viewBox="0 0 28 32" xmlns="http://www.w3.org/2000/svg">
    <path d="M6 3 V29" stroke="#1f2937" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="6" cy="3.5" r="2.2" fill="#1f2937"/>
    <path d="M7.2 4.5 C12 3.2, 16.5 6.8, 24.5 5.2 L21.8 11.2 L24.5 17.2 C16.5 18.8, 12 15.2, 7.2 16.5 Z" fill="${color}" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>
  </svg>`;
  return L.divIcon({
    className: '',
    html: `<div class="fp-flag">${svg}${badge}</div>`,
    iconSize: [30, 34], iconAnchor: [7, 30], popupAnchor: [6, -26],
  });
}

function clusterFootprintPlaces(places, radiusPx = 42) {
  const clusters = [];
  places.forEach(p => {
    const pt = fpMap.latLngToLayerPoint([p.lat, p.lng]);
    let hit = null;
    for (const cl of clusters) {
      if (Math.hypot(pt.x - cl.px, pt.y - cl.py) <= radiusPx) { hit = cl; break; }
    }
    if (hit) {
      hit.items.push(p);
      const n = hit.items.length;
      hit.lat = hit.lat + (p.lat - hit.lat) / n;
      hit.lng = hit.lng + (p.lng - hit.lng) / n;
      const np = fpMap.latLngToLayerPoint([hit.lat, hit.lng]);
      hit.px = np.x; hit.py = np.y;
    } else {
      clusters.push({ lat: p.lat, lng: p.lng, px: pt.x, py: pt.y, items: [p] });
    }
  });
  return clusters;
}

let fpMap = null, fpLayer = null, fpStampMode = false;

function initFpMap() {
  if (fpMap) return;
  fpMap = L.map('footprintMap', { zoomControl: true, worldCopyJump: true }).setView([22, 114], 3);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Tiles &copy; Esri · 我的永久世界足跡',
  }).addTo(fpMap);
  fpLayer = L.layerGroup().addTo(fpMap);
  // Re-cluster flags automatically whenever zoom level changes!
  fpMap.on('zoomend', () => drawFootprintMap());

  fpMap.on('click', async e => {
    if (!fpStampMode) return;
    const { lat, lng } = e.latlng;
    const p = addFootprintPlace({
      name: '👣 讀取地名中…', country: '', lat: +lat.toFixed(5), lng: +lng.toFixed(5),
      date: $('#fpDate').value || new Date().toISOString().slice(0, 7), tripName: '自由打卡',
    });
    try {
      const url = `${NOMINATIM}/reverse?format=jsonv2&zoom=12&accept-language=${encodeURIComponent(LANG)}&lat=${lat}&lon=${lng}`;
      const d = await (await fetch(url)).json();
      const parts = (d.display_name || '').split(',').map(x => x.trim()).filter(Boolean);
      p.name = d.name || parts.slice(0, 2).join(', ') || `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
      p.country = d.address?.country || parts[parts.length - 1] || '';
    } catch {
      p.name = `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
    }
    saveFootprints();
    renderFootprints(false);
  });
}

function guessCountry(addr) {
  if (!addr) return '';
  const parts = String(addr).split(',').map(x => x.trim()).filter(x => x && !/^[\d.\-\s]+$/.test(x));
  return parts.length ? parts[parts.length - 1] : '';
}

function addFootprintPlace(item) {
  // avoid exact duplicate within ~50m in same trip
  const dup = footprints.places.find(p =>
    Math.abs(p.lat - item.lat) < 0.0005 && Math.abs(p.lng - item.lng) < 0.0005 && p.tripName === item.tripName);
  if (dup) return dup;
  const rec = {
    id: uid(), name: item.name, country: item.country || guessCountry(item.addr),
    lat: +item.lat, lng: +item.lng, date: item.date || '', tripName: item.tripName || '自由打卡',
  };
  footprints.places.unshift(rec);
  saveFootprints();
  renderFootprints(false);
  return rec;
}

function archiveCurrentTripToFootprints() {
  const stops = [];
  state.days.forEach(d => d.stops.forEach(s => stops.push({ s, color: d.color })));
  if (!stops.length) { alert('目前行程未有地點可以記錄！'); return; }
  const tripName = (state.name || '我的行程').trim();
  const date = state.startDate ? state.startDate.slice(0, 7) : new Date().toISOString().slice(0, 7);

  let added = 0;
  stops.forEach(({ s }) => {
    const before = footprints.places.length;
    addFootprintPlace({ name: s.name, addr: s.addr, lat: s.lat, lng: s.lng, date, tripName });
    if (footprints.places.length > before) added++;
  });

  // Save route legs for visual arcs on the world map
  const legs = [];
  let tripKm = 0;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1].s, b = stops[i].s;
    const km = haversineKm(a, b);
    tripKm += km;
    const mode = (b.travel?.mode === 'plane' || km > 250) ? 'plane' : (b.travel?.mode || 'car');
    legs.push({ from: [a.lat, a.lng], to: [b.lat, b.lng], mode, km });
  }
  const existing = footprints.trips.find(t => t.name === tripName && t.date === date);
  if (existing) { existing.legs = legs; existing.km = tripKm; }
  else footprints.trips.unshift({ id: uid(), name: tripName, date, color: state.days[0]?.color || '#e6194b', legs, km: tripKm });

  saveFootprints();
  renderFootprints(true);
  return added;
}

function openFootprints() {
  if (tripMode) setTripMode(false);
  if (tlState.active) stopTimelapse(true);
  $('#footprintView').hidden = false;
  initFpMap();
  setTimeout(() => { fpMap.invalidateSize(); renderFootprints(true); }, 60);
}
function closeFootprints() {
  setFpStampMode(false);
  $('#footprintView').hidden = true;
  map.invalidateSize();
}

function setFpStampMode(on) {
  fpStampMode = on;
  $('#btnFpStamp').classList.toggle('on', on);
  $('#btnFpStamp').textContent = on ? '👣 打卡模式（再撳關閉）' : '👣 喺世界地圖篤一下打卡';
  $('#fpStampBanner').hidden = !on;
  $('#footprintMap')?.classList.toggle('pin-mode', on);
}

function renderFootprints(fit) {
  const countries = new Set(footprints.places.map(p => p.country).filter(Boolean));
  const totalKm = footprints.trips.reduce((a, t) => a + (t.km || 0), 0);
  $('#fpStats').innerHTML = `
    <span class="fp-stat">🌍 ${countries.size} ${T('國家／地區', 'Countries/Regions')}</span>
    <span class="fp-stat">🚩 ${footprints.places.length} ${T('個足跡', 'Flags')}</span>
    <span class="fp-stat">🧳 ${footprints.trips.length} ${T('次旅程', 'Trips')}</span>
    ${totalKm ? `<span class="fp-stat">📏 ${Math.round(totalKm).toLocaleString()} km</span>` : ''}`;

  // Group places by tripName
  const groups = new Map();
  footprints.places.forEach(p => {
    const k = p.tripName || '自由打卡';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  });

  const listBox = $('#fpList');
  if (!footprints.places.length) {
    listBox.innerHTML = `<div class="empty" style="padding:24px">未有足跡紀錄 🌍<br><br>撳右上角「📥 記錄目前行程」，或者用上面搜尋／「👣 喺世界地圖篤一下打卡」開始記錄你行過嘅每一吋土地！</div>`;
  } else {
    listBox.innerHTML = [...groups.entries()].map(([gName, items]) => `
      <div class="fp-group">
        <div class="fp-group-head">
          <span>🧳 ${esc(gName)}</span>
          <span class="fp-group-sub">${items.length} 個足跡</span>
        </div>
        ${items.map(p => `
          <div class="fp-item" data-fp-focus="${p.id}">
            <span>🚩</span>
            <div class="fp-nm">${esc(p.name)}<small>${[p.country, p.date].filter(Boolean).join(' · ') || `${p.lat.toFixed(2)}, ${p.lng.toFixed(2)}`}</small></div>
            <button data-fp-del="${p.id}" title="刪除足跡">✕</button>
          </div>`).join('')}
      </div>`).join('');
  }

  if (!fpMap || !fpLayer) return;
  document.querySelectorAll('#fpColorBox button[data-fp-color]').forEach(b =>
    b.classList.toggle('on', b.dataset.fpColor === (footprints.flagColor || '#e6194b')));

  const bounds = footprints.places.map(p => [p.lat, p.lng]);
  if (fit) {
    if (bounds.length === 1) fpMap.setView(bounds[0], 11);
    else if (bounds.length > 1) fpMap.fitBounds(bounds, { padding: [50, 50], maxZoom: 12 });
    else fpMap.setView([20, 105], 2);
  }
  drawFootprintMap();
}

function drawFootprintMap() {
  if (!fpMap || !fpLayer) return;
  fpLayer.clearLayers();
  const flagColor = footprints.flagColor || '#e6194b';

  // Draw archived trip routes (curved dashed flight arcs for long-haul)
  footprints.trips.forEach(t => {
    (t.legs || []).forEach(l => {
      const isFlight = l.mode === 'plane' || l.km > 250;
      const pts = isFlight ? curvedArc({ lat: l.from[0], lng: l.from[1] }, { lat: l.to[0], lng: l.to[1] }, 36) : [l.from, l.to];
      L.polyline(pts, {
        color: isFlight ? '#2563eb' : flagColor,
        weight: isFlight ? 2.5 : 3.5,
        opacity: 0.72,
        dashArray: isFlight ? '6 6' : null,
      }).bindTooltip(`${isFlight ? '✈️' : '🚗'} ${esc(t.name)} (${Math.round(l.km)} km)`).addTo(fpLayer);
    });
  });

  // Cluster nearby flags automatically based on current zoom level
  const clusters = clusterFootprintPlaces(footprints.places, 42);
  clusters.forEach(cl => {
    if (cl.items.length === 1) {
      const p = cl.items[0];
      L.marker([p.lat, p.lng], {
        icon: flagIcon(flagColor, 1),
        title: p.name,
      }).bindPopup(`<b>🚩 ${esc(p.name)}</b><br>${esc([p.country, p.date, p.tripName].filter(Boolean).join(' · '))}`).addTo(fpLayer);
    } else {
      const names = cl.items.slice(0, 6).map(x => x.name).join('、') + (cl.items.length > 6 ? ` 等 ${cl.items.length} 個地點` : '');
      const m = L.marker([cl.lat, cl.lng], {
        icon: flagIcon(flagColor, cl.items.length),
        title: `${cl.items.length} 個足跡`,
        zIndexOffset: 500,
      }).bindTooltip(`<b>🚩 ${cl.items.length} 個足跡</b><br>${esc(names)}`, { direction: 'top', offset: [0, -28] }).addTo(fpLayer);
      m.on('click', () => {
        const pts = cl.items.map(x => [x.lat, x.lng]);
        fpMap.flyToBounds(pts, { padding: [70, 70], maxZoom: Math.min(16, fpMap.getZoom() + 3), duration: 0.65 });
      });
    }
  });
}

$('#fpColorBox').addEventListener('click', e => {
  const b = e.target.closest('button[data-fp-color]');
  if (!b) return;
  footprints.flagColor = b.dataset.fpColor;
  saveFootprints();
  renderFootprints(false);
});

$('#btnFootprints').addEventListener('click', openFootprints);
$('#btnExitFp').addEventListener('click', closeFootprints);
$('#btnFpStamp').addEventListener('click', () => setFpStampMode(!fpStampMode));
$('#btnFpStampDone').addEventListener('click', () => setFpStampMode(false));
$('#btnFpArchiveTrip').addEventListener('click', () => {
  const n = archiveCurrentTripToFootprints();
  if (n != null) {
    const btn = $('#btnFpArchiveTrip');
    btn.textContent = `✅ 已記錄（+${n}）`;
    setTimeout(() => btn.textContent = '📥 記錄目前行程', 2200);
  }
});
$('#fpList').addEventListener('click', e => {
  const del = e.target.closest('[data-fp-del]');
  if (del) {
    footprints.places = footprints.places.filter(p => p.id !== del.dataset.fpDel);
    saveFootprints();
    renderFootprints(false);
    return;
  }
  const row = e.target.closest('[data-fp-focus]');
  if (row) {
    const p = footprints.places.find(x => x.id === row.dataset.fpFocus);
    if (p && fpMap) fpMap.flyTo([p.lat, p.lng], Math.max(fpMap.getZoom(), 11), { duration: 0.7 });
  }
});
$('#btnFpExport').addEventListener('click', () => download('my-world-footprints.json', JSON.stringify(footprints, null, 2), 'application/json'));
$('#btnFpImport').addEventListener('click', () => $('#fileFpImport').click());
$('#fileFpImport').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    if (!Array.isArray(obj.places)) throw new Error('格式唔啱');
    footprints = { places: obj.places, trips: obj.trips || [] };
    saveFootprints();
    renderFootprints(true);
  } catch (err) { alert('還原失敗：' + err.message); }
  e.target.value = '';
});

// Quick search inside World Footprint sidebar
const fpSearchInput = $('#fpSearch'), fpResultsBox = $('#fpResults');
let fpSearchTimer = null, fpResList = [];
fpSearchInput.addEventListener('input', () => {
  clearTimeout(fpSearchTimer);
  const q = fpSearchInput.value.trim();
  if (q.length < 2) { fpResultsBox.hidden = true; return; }
  fpSearchTimer = setTimeout(async () => {
    fpResultsBox.hidden = false;
    fpResultsBox.innerHTML = `<div class="foot"><span class="spin">⏳</span> 搜尋中…</div>`;
    const c = fpMap ? fpMap.getCenter() : { lat: 22, lng: 114 };
    const [ag, wk, ph, no] = await Promise.all([
      arcgisSearch(q, c).catch(() => []),
      wikiGeoSearch(q).catch(() => []),
      photonSearch(q, c).catch(() => []),
      nominatimSearch(q).catch(() => []),
    ]);
    fpResList = mergeFree(ag, wk, no, ph).slice(0, 8);
    if (!fpResList.length) { fpResultsBox.innerHTML = `<div class="foot">搵唔到結果</div>`; return; }
    fpResultsBox.innerHTML = fpResList.map((r, i) => `
      <div data-fpi="${i}" class="r">
        <span class="ic">${r.icon || '📍'}</span>
        <span class="nm">${esc(r.name)}<small>${esc(r.detail || '')}</small></span>
        <span class="tag osm">＋打卡</span>
      </div>`).join('');
  }, 350);
});
fpResultsBox.addEventListener('click', e => {
  const d = e.target.closest('[data-fpi]');
  if (!d) return;
  const r = fpResList[+d.dataset.fpi];
  if (!r) return;
  addFootprintPlace({
    name: r.name, addr: r.detail, lat: r.lat, lng: r.lng,
    date: $('#fpDate').value || new Date().toISOString().slice(0, 7), tripName: '自由打卡',
  });
  fpSearchInput.value = '';
  fpResultsBox.hidden = true;
  if (fpMap) fpMap.flyTo([r.lat, r.lng], 11, { duration: 0.7 });
});
document.addEventListener('click', e => { if (!e.target.closest('.fp-adder')) fpResultsBox.hidden = true; });

/* ---------------- AI Trip Planner & Proposal Mode ---------------- */
const AI_CURATED = {
  tokyo: {
    label: '東京', keys: ['tokyo', '東京', '东京'],
    hotel: { name: '🏨 新宿／東京站建議住宿', lat: 35.6896, lng: 139.7006, tip: '建議住新宿站或東京站附近，JR山手線同機場特快都最方便。' },
    days: [
      { theme: '淺草・晴空塔・秋葉原', startTime: '09:30', stops: [
        { name: '淺草寺 雷門', lat: 35.714765, lng: 139.796655, stay: 90, mode: 'foot', tip: '早啲到影雷門同仲見世通人少好多，順便食人形燒。' },
        { name: '東京晴空塔 Tokyo Skytree', lat: 35.710063, lng: 139.8107, stay: 120, mode: 'foot', tip: '由淺草行過隅田川步道約 20 分鐘，樓下 Solamachi 好好行。' },
        { name: '上野恩賜公園・阿美橫丁', lat: 35.7115, lng: 139.7745, stay: 90, mode: 'car', tip: '阿美橫丁買手信、藥妝同掃街小食超平。' },
        { name: '秋葉原電器街', lat: 35.698353, lng: 139.773114, stay: 90, mode: 'foot', tip: '動漫模型、扭蛋同電器集中地，夜晚霓虹燈好有氣氛。' },
      ]},
      { theme: '明治神宮・原宿・澀谷夜景', startTime: '09:30', stops: [
        { name: '明治神宮', lat: 35.676398, lng: 139.699326, stay: 75, mode: 'foot', tip: '市中心森林參道好舒服，記得睇大鳥居同清酒牆。' },
        { name: '原宿竹下通・表參道', lat: 35.6715, lng: 139.7031, stay: 120, mode: 'foot', tip: '行竹下通食可麗餅，再去表參道睇特色建築同潮牌。' },
        { name: '澀谷十字路口・忠犬八公像', lat: 35.659482, lng: 139.700559, stay: 60, mode: 'foot', tip: '世界最繁忙十字路口，對面 Starbucks 或磁鐵展望台影相一流。' },
        { name: 'SHIBUYA SKY 展望台', lat: 35.658462, lng: 139.702247, stay: 90, mode: 'foot', tip: '強烈建議預早網上預約黃昏時段，一次過睇日落＋東京夜景！' },
      ]},
      { theme: '築地美食・銀座・東京鐵塔', startTime: '08:30', stops: [
        { name: '築地場外市場', lat: 35.665486, lng: 139.770667, stay: 90, mode: 'foot', tip: '早餐必食玉子燒、海鮮丼同和牛串，建議 9 點前到避開人潮。' },
        { name: '銀座中央通', lat: 35.671223, lng: 139.766486, stay: 150, mode: 'foot', tip: '旗艦店、百貨公司同老字號甜品集中地，行完順便食 lunch。' },
        { name: '皇居東御苑', lat: 35.685175, lng: 139.7528, stay: 60, mode: 'foot', tip: '免費入場，散步睇護城河同歷史城牆。' },
        { name: '東京鐵塔 Tokyo Tower', lat: 35.658581, lng: 139.745433, stay: 90, mode: 'car', tip: '芝公園同赤羽橋出口影東京鐵塔全景最靚！' },
      ]},
      { theme: '豐洲・台場海濱一日遊', startTime: '10:00', stops: [
        { name: 'teamLab Planets TOKYO（豐洲）', lat: 35.649124, lng: 139.789763, stay: 120, mode: 'car', tip: '要預早買飛！記得着易捲起褲腳嘅褲，入面有涉水展區。' },
        { name: '台場海濱公園・自由女神像', lat: 35.6275, lng: 139.7712, stay: 75, mode: 'car', tip: '可以同彩虹大橋同東京灣影全景相。' },
        { name: 'DiverCity Tokyo Plaza 獨角獸高達', lat: 35.625144, lng: 139.775544, stay: 120, mode: 'foot', tip: '睇 1:1 獨角獸高達變身表演，商場入面好多美食同購物。' },
        { name: '台場 AQUA CITY 夜景晚餐', lat: 35.6279, lng: 139.7731, stay: 90, mode: 'foot', tip: '望住彩虹大橋同東京鐵塔食晚餐，氣氛滿分。' },
      ]},
      { theme: '新宿御苑・購物・東京都廳', startTime: '09:30', stops: [
        { name: '新宿御苑', lat: 35.685176, lng: 139.710052, stay: 90, mode: 'foot', tip: '東京最靚大型庭園之一，四季都有唔同花景。' },
        { name: '新宿伊勢丹・東口購物區', lat: 35.6915, lng: 139.7046, stay: 150, mode: 'foot', tip: '最後一日衝刺買手信、藥妝同免稅百貨。' },
        { name: '東京都廳免費展望台', lat: 35.689634, lng: 139.692101, stay: 60, mode: 'foot', tip: '免費 45 樓高空景觀，天氣好仲睇到富士山。' },
        { name: '新宿思出橫丁・歌舞伎町', lat: 35.6938, lng: 139.7005, stay: 90, mode: 'foot', tip: '食串燒居酒屋、睇 3D 巨貓廣告牌，完美結束東京之旅！' },
      ]},
      { theme: '中目黑・代官山・六本木', startTime: '10:00', stops: [
        { name: '中目黑星巴克臻選東京烘焙工坊', lat: 35.649275, lng: 139.692578, stay: 90, mode: 'foot', tip: '全球最大級 Reserve Roastery，沿目黑川行好寫意。' },
        { name: '代官山蔦屋書店', lat: 35.6489, lng: 139.6997, stay: 90, mode: 'foot', tip: '文青咖啡店同選物店集中地。' },
        { name: '六本木之丘森大樓展望台', lat: 35.660464, lng: 139.729249, stay: 120, mode: 'car', tip: '近距離正對東京鐵塔夜景，順便行森美術館。' },
      ]},
    ],
  },
  osaka: {
    label: '大阪', keys: ['osaka', '大阪'],
    hotel: { name: '🏨 難波／心齋橋建議住宿', lat: 34.6669, lng: 135.5003, tip: '建議住難波或梅田附近，食宵夜、行街同搭南海電鐵去機場都超方便。' },
    days: [
      { theme: '大阪城・黑門市場・道頓堀', startTime: '09:30', stops: [
        { name: '大阪城天守閣', lat: 34.687315, lng: 135.526201, stay: 100, mode: 'car', tip: '大阪必去地標，行大阪城公園好舒服。' },
        { name: '黑門市場', lat: 34.6655, lng: 135.5067, stay: 90, mode: 'car', tip: '「大阪廚房」，即烤海鮮、和牛同水果必試。' },
        { name: '心齋橋筋商店街', lat: 34.6723, lng: 135.5013, stay: 120, mode: 'foot', tip: '有頂蓋商店街唔怕落雨，藥妝服飾一次買齊。' },
        { name: '道頓堀・固力果跑跑人', lat: 34.668724, lng: 135.501297, stay: 90, mode: 'foot', tip: '夜晚食章魚燒、大阪燒同搭道頓堀觀光船！' },
      ]},
      { theme: '日本環球影城 USJ 全日', startTime: '08:30', stops: [
        { name: '日本環球影城 USJ', lat: 34.665442, lng: 135.432338, stay: 420, mode: 'car', tip: '建議預早買 Express Pass，優先衝超級任天堂世界同哈利波特！' },
        { name: 'Universal CityWalk 晚餐', lat: 34.6677, lng: 135.4383, stay: 90, mode: 'foot', tip: '玩完出園即刻食飯買手信，唔使逼返市區搵食。' },
      ]},
      { theme: '梅田商圈・藍天大廈・中崎町', startTime: '10:00', stops: [
        { name: '中崎町復古街區', lat: 34.7069, lng: 135.5056, stay: 90, mode: 'foot', tip: '文青古著同特色咖啡店集中地。' },
        { name: '梅田 LUCUA・Grand Front Osaka', lat: 34.7031, lng: 135.4959, stay: 150, mode: 'foot', tip: '大阪最大購物美食樞紐。' },
        { name: '梅田藍天大廈 空中庭園展望台', lat: 34.705287, lng: 135.489661, stay: 90, mode: 'foot', tip: '360 度露天展望台，黃昏睇日落同大阪夜景一流。' },
      ]},
      { theme: '通天閣・新世界・阿倍野', startTime: '09:30', stops: [
        { name: '木津卸賣市場', lat: 34.6562, lng: 135.4985, stay: 75, mode: 'foot', tip: '地道海鮮早餐，比黑門市場更貼地。' },
        { name: '通天閣・新世界', lat: 34.652499, lng: 135.506306, stay: 100, mode: 'foot', tip: '復古懷舊大阪風情，必食元祖炸串。' },
        { name: '阿倍野 HARUKAS 300 展望台', lat: 34.6463, lng: 135.5133, stay: 100, mode: 'foot', tip: '超高層展望台加近鐵百貨最後買手信。' },
      ]},
    ],
  },
  kyoto: {
    label: '京都', keys: ['kyoto', '京都'],
    hotel: { name: '🏨 京都四條河原町／京都站建議住宿', lat: 35.0038, lng: 135.7681, tip: '住四條河原町行街食飯最旺；住京都站搭 JR 去嵐山、伏見、大阪最快捷。' },
    days: [
      { theme: '清水寺・二年坂・祇園', startTime: '09:00', stops: [
        { name: '清水寺', lat: 34.994856, lng: 135.785046, stay: 100, mode: 'foot', tip: '早啲到影清水舞台最靚，人流少好多。' },
        { name: '二年坂・三年坂', lat: 34.9977, lng: 135.7808, stay: 90, mode: 'foot', tip: '古色古香石板路，順便飲抹茶甜品同睇八坂之塔。' },
        { name: '八坂神社・祇園花見小路', lat: 35.003656, lng: 135.778553, stay: 120, mode: 'foot', tip: '黃昏喺花見小路同鴨川散步最有京都味道。' },
      ]},
      { theme: '伏見稻荷・錦市場・河原町', startTime: '08:30', stops: [
        { name: '伏見稻荷大社 千本鳥居', lat: 34.96714, lng: 135.772672, stay: 110, mode: 'car', tip: '行上少少半山位置影千本鳥居幾乎冇人！' },
        { name: '錦市場', lat: 35.00501, lng: 135.764927, stay: 90, mode: 'car', tip: '京都廚房，試豆乳冬甩、玉子燒同抹茶雪糕。' },
        { name: '先斗町・鴨川晚餐', lat: 35.0063, lng: 135.7711, stay: 100, mode: 'foot', tip: '傳統京都小巷食京料理或壽喜燒。' },
      ]},
      { theme: '嵐山竹林・渡月橋・金閣寺', startTime: '09:00', stops: [
        { name: '嵐山竹林小徑・天龍寺', lat: 35.0168, lng: 135.6713, stay: 120, mode: 'foot', tip: '可順便預約嵐山嵯峨野觀光小火車。' },
        { name: '渡月橋・嵐山大街', lat: 35.012864, lng: 135.67775, stay: 90, mode: 'foot', tip: '飲 % Arabica 咖啡望住桂川風景。' },
        { name: '金閣寺（鹿苑寺）', lat: 35.03937, lng: 135.729243, stay: 80, mode: 'car', tip: '下午陽光射落金閣倒影最金碧輝煌。' },
      ]},
    ],
  },
  nagoya: {
    label: '名古屋', keys: ['nagoya', '名古屋'],
    hotel: { name: '🏨 名古屋車站／榮區建議住宿', lat: 35.1709, lng: 136.8815, tip: '建議住名古屋車站附近酒店（如 JR Gate Tower / 名鐵一帶），搭高速巴士或 JR 去白川鄉、高山、伊勢都最順路。' },
    days: [
      { theme: '中部國際機場・榮商圈夜景', startTime: '11:00', stops: [
        { name: '中部國際機場（名古屋中部機場）', lat: 34.8584, lng: 136.8054, stay: 60, mode: 'car', tip: '落機可順便睇 Flight of Dreams 波音 787 展區。' },
        { name: '榮商圈・久屋大通公園', lat: 35.1709, lng: 136.9083, stay: 120, mode: 'car', tip: '名古屋市中心購物美食區，試埋味噌豬扒或手羽先！' },
        { name: '綠洲 21 Oasis 21・名古屋電視塔', lat: 35.1706, lng: 136.9094, stay: 75, mode: 'foot', tip: '夜晚水之宇宙船點燈影相超靚。' },
      ]},
      { theme: '名古屋城・大須觀音商店街', startTime: '09:30', stops: [
        { name: '名古屋城・本丸御殿', lat: 35.185588, lng: 136.899062, stay: 120, mode: 'car', tip: '必睇金光閃閃嘅本丸御殿壁畫同金鯱。' },
        { name: '大須觀音・大須商店街', lat: 35.1599, lng: 136.8995, stay: 150, mode: 'car', tip: '超過 1200 間舖頭，掃街小食、古著、動漫樣樣齊。' },
        { name: '名古屋車站・JR Gate Tower', lat: 35.170915, lng: 136.881537, stay: 100, mode: 'car', tip: '食鰻魚飯三吃（Hitsumabushi）做晚餐！' },
      ]},
      { theme: '熱田神宮・水族館／吉卜力公園', startTime: '09:30', stops: [
        { name: '熱田神宮', lat: 35.128056, lng: 136.908611, stay: 90, mode: 'car', tip: '日本三大神宮之一，門口蓬萊軒鰻魚飯超有名。' },
        { name: '名古屋港水族館', lat: 35.0908, lng: 136.8781, stay: 180, mode: 'car', tip: '睇殺人鯨同海豚表演，親子情侶都啱去。' },
        { name: '名古屋港花園碼頭日落', lat: 35.0933, lng: 136.8825, stay: 60, mode: 'foot', tip: '海風吹住睇黃昏，輕鬆結束行程。' },
      ]},
    ],
  },
  taipei: {
    label: '台北', keys: ['taipei', '台北', '臺北'],
    hotel: { name: '🏨 台北車站／西門町建議住宿', lat: 25.0441, lng: 121.5112, tip: '住台北車站或西門捷運站旁，去機場捷運、夜市同九份巴士都最就腳。' },
    days: [
      { theme: '西門町・龍山寺・寧夏夜市', startTime: '10:00', stops: [
        { name: '艋舺龍山寺', lat: 25.037157, lng: 121.499899, stay: 70, mode: 'foot', tip: '百年古蹟，順便食附近胡椒餅。' },
        { name: '西門町商圈', lat: 25.0422, lng: 121.5074, stay: 150, mode: 'foot', tip: '阿宗麵線、手搖飲同潮流小店集中地。' },
        { name: '寧夏夜市', lat: 25.0558, lng: 121.5153, stay: 110, mode: 'car', tip: '台北美食密度最高夜市，必試芋丸、蚵仔煎同豆花！' },
      ]},
      { theme: '中正紀念堂・永康街・台北 101', startTime: '09:30', stops: [
        { name: '中正紀念堂', lat: 25.03467, lng: 121.52183, stay: 80, mode: 'foot', tip: '整點可睇衛兵交接。' },
        { name: '永康街美食區', lat: 25.0329, lng: 121.5297, stay: 110, mode: 'foot', tip: '鼎泰豐、牛肉麵、蔥抓餅同芒果冰必試。' },
        { name: '台北 101・信義商圈', lat: 25.033964, lng: 121.564469, stay: 150, mode: 'car', tip: '上觀景台或去附近象山睇台北 101 夜景。' },
      ]},
      { theme: '九份老街・十分天燈一日遊', startTime: '09:30', stops: [
        { name: '十分老街・放天燈', lat: 25.0423, lng: 121.7763, stay: 120, mode: 'car', tip: '火車軌旁放天燈，順便行十分瀑布。' },
        { name: '九份老街', lat: 25.1099, lng: 121.8452, stay: 180, mode: 'car', tip: '黃昏紅燈籠著燈最靚，必食芋圓同去阿妹茶樓飲茶。' },
      ]},
      { theme: '大稻埕・迪化街・士林夜市', startTime: '10:00', stops: [
        { name: '迪化街・大稻埕碼頭', lat: 25.0562, lng: 121.5096, stay: 150, mode: 'foot', tip: '買手信乾貨、行文創老宅，黃昏碼頭貨櫃市集好 chill。' },
        { name: '士林夜市', lat: 25.0878, lng: 121.5241, stay: 120, mode: 'car', tip: '大雞排、大腸包小腸、豪大大雞排掃街！' },
      ]},
    ],
  },
  seoul: {
    label: '首爾', keys: ['seoul', '首爾', '首尔'],
    hotel: { name: '🏨 明洞／弘大建議住宿', lat: 37.5610, lng: 126.9853, tip: '住明洞換錢購物方便；住弘大直達機場快線 AREX，夜生活豐富。' },
    days: [
      { theme: '景福宮・北村韓屋・明洞', startTime: '09:30', stops: [
        { name: '景福宮', lat: 37.579617, lng: 126.977041, stay: 120, mode: 'foot', tip: '租韓服可免費入場，影相超有氣氛。' },
        { name: '北村韓屋村・三清洞', lat: 37.5826, lng: 126.983, stay: 100, mode: 'foot', tip: '傳統韓屋巷弄加質感咖啡店。' },
        { name: '明洞購物街・夜市', lat: 37.5637, lng: 126.9838, stay: 150, mode: 'car', tip: '換錢、買護膚品手信同掃街小食。' },
      ]},
      { theme: '弘大・延南洞・汝矣島漢江', startTime: '10:30', stops: [
        { name: '延南洞・弘大商圈', lat: 37.5563, lng: 126.9236, stay: 180, mode: 'foot', tip: '潮牌、文創小店同打卡咖啡店集中地。' },
        { name: 'The Hyundai Seoul 現代百貨', lat: 37.5259, lng: 126.9284, stay: 120, mode: 'car', tip: '首爾最紅室內空中花園百貨。' },
        { name: '汝矣島漢江公園', lat: 37.5284, lng: 126.9343, stay: 90, mode: 'foot', tip: '喺漢江邊叫炸雞食泡麵睇日落！' },
      ]},
      { theme: '聖水洞・江南・南山首爾塔', startTime: '10:30', stops: [
        { name: '聖水洞咖啡街', lat: 37.5445, lng: 127.056, stay: 150, mode: 'car', tip: '韓國最潮 Pop-up Store 同烘焙咖啡集中地。' },
        { name: 'COEX 星空圖書館', lat: 37.51, lng: 127.0596, stay: 90, mode: 'car', tip: '超震撼巨型書牆打卡位。' },
        { name: 'N 首爾塔（南山塔）', lat: 37.551169, lng: 126.988227, stay: 90, mode: 'car', tip: '搭纜車上山睇首爾全景夜景。' },
      ]},
      { theme: '廣藏市場・東大門', startTime: '10:00', stops: [
        { name: '廣藏市場', lat: 37.570028, lng: 126.999642, stay: 100, mode: 'foot', tip: '必試綠豆煎餅、生拌牛肉同麻藥紫菜包飯。' },
        { name: '益善洞韓屋街', lat: 37.5743, lng: 126.9896, stay: 90, mode: 'foot', tip: '超人氣韓屋改建餐廳同甜品店。' },
        { name: '東大門設計廣場 DDP', lat: 37.5665, lng: 127.009, stay: 120, mode: 'car', tip: '未來感建築同批發服飾商場。' },
      ]},
    ],
  },
  uk: {
    label: '英國', keys: ['united kingdom', 'england', 'london', 'britain', 'great britain', '英國', '英国', '英格蘭', '倫敦', '伦敦'],
    hotel: { name: '🏨 倫敦 Zone 1 市中心建議住宿（Paddington / King\'s Cross）', lat: 51.5154, lng: -0.1755, tip: '建議住 Paddington（直達 Heathrow 機場）或 King\'s Cross（搭火車去約克、愛丁堡、牛津最方便）。' },
    days: [
      { theme: '倫敦經典地標・大笨鐘・白金漢宮', startTime: '09:30', stops: [
        { name: '白金漢宮 Buckingham Palace', lat: 51.501364, lng: -0.14189, stay: 75, mode: 'foot', tip: '建議 10:30 前到睇衛兵交接儀式（Changing the Guard）。' },
        { name: '西敏寺・大笨鐘 Big Ben', lat: 51.500729, lng: -0.124625, stay: 90, mode: 'foot', tip: '喺 Westminster Bridge 影大笨鐘同國會大廈全景最靚！' },
        { name: '倫敦眼 London Eye・泰晤士河南岸', lat: 51.503324, lng: -0.119543, stay: 90, mode: 'foot', tip: '沿 South Bank 河畔散步，黃昏景色超正。' },
        { name: '柯芬園 Covent Garden・蘇豪區晚餐', lat: 51.5117, lng: -0.124, stay: 120, mode: 'foot', tip: '睇街頭表演、行市集，夜晚去 Soho 食飯或睇音樂劇！' },
      ]},
      { theme: '大英博物館・倫敦塔橋・波羅市場', startTime: '09:30', stops: [
        { name: '大英博物館 British Museum', lat: 51.519413, lng: -0.126957, stay: 150, mode: 'foot', tip: '免費入場（建議網上預約），必睇羅塞塔石碑同埃及木乃伊。' },
        { name: '波羅市場 Borough Market', lat: 51.505456, lng: -0.09107, stay: 90, mode: 'car', tip: '倫敦最人氣美食市集，必試油封鴨包、海鮮飯同生蠔！' },
        { name: '倫敦塔 Tower of London', lat: 51.508112, lng: -0.075949, stay: 100, mode: 'foot', tip: '睇英國皇室珠寶（Crown Jewels）同千年城堡歷史。' },
        { name: '倫敦塔橋 Tower Bridge・碎片大廈夜景', lat: 51.505455, lng: -0.075356, stay: 75, mode: 'foot', tip: '黃昏點燈後喺泰晤士河畔影塔橋超經典。' },
      ]},
      { theme: '牛津大學城・比斯特購物村／科茨沃爾德', startTime: '09:00', stops: [
        { name: '牛津大學城（基督堂學院 Christ Church）', lat: 51.7501, lng: -1.2559, stay: 120, mode: 'car', tip: '哈利波特霍格華茲大禮堂靈感地，建議預早網上訂票。' },
        { name: '拉德克利夫之家・博德利圖書館', lat: 51.7534, lng: -1.254, stay: 90, mode: 'foot', tip: '牛津最經典圓頂建築群，散步好有學院氣氛。' },
        { name: '科茨沃爾德水上伯頓 Bourton-on-the-Water', lat: 51.8842, lng: -1.7575, stay: 120, mode: 'car', tip: '「英國最美鄉村」蜂蜜色石屋配小溪石橋，影相一流。' },
      ]},
      { theme: '溫莎城堡・巨石陣・巴斯古羅馬浴場', startTime: '08:30', stops: [
        { name: '溫莎城堡 Windsor Castle', lat: 51.483893, lng: -0.6044, stay: 120, mode: 'car', tip: '英國皇室居住城堡，聖喬治禮拜堂好宏偉。' },
        { name: '巨石陣 Stonehenge', lat: 51.178882, lng: -1.826215, stay: 90, mode: 'car', tip: '世界文化遺產史前遺跡，空曠大風記得帶外套。' },
        { name: '巴斯羅馬浴場 Roman Baths・皇家新月樓', lat: 51.3811, lng: -2.3595, stay: 120, mode: 'car', tip: '古羅馬溫泉遺址配典雅喬治亞建築，超有英倫味道。' },
      ]},
      { theme: '自然歷史博物館・海德公園・牛津街購物', startTime: '09:30', stops: [
        { name: '自然歷史博物館 Natural History Museum', lat: 51.496715, lng: -0.176367, stay: 120, mode: 'foot', tip: '免費入場，大廳巨型藍鯨骨架同恐龍館必睇。' },
        { name: '海德公園 Hyde Park・肯辛頓宮', lat: 51.507268, lng: -0.16573, stay: 90, mode: 'foot', tip: '市中心超大皇家公園，散步餵天鵝好寫意。' },
        { name: '哈洛德百貨 Harrods・攝政街／牛津街', lat: 51.499405, lng: -0.163234, stay: 150, mode: 'foot', tip: '買英國茶葉（Fortnum & Mason）、餅乾手信同逛旗艦店。' },
      ]},
      { theme: '約克古城・肉舖街（斜角巷）', startTime: '08:30', stops: [
        { name: '約克大教堂 York Minster', lat: 53.9623, lng: -1.0819, stay: 100, mode: 'car', tip: '北歐最大哥德式大教堂之一，彩色玻璃窗極壯觀。' },
        { name: '約克肉舖街 The Shambles', lat: 53.9593, lng: -1.0801, stay: 90, mode: 'foot', tip: '中世紀木屋老街，哈利波特斜角巷原型！' },
        { name: 'Bettys 百年英式下午茶・古城牆散步', lat: 53.9599, lng: -1.0842, stay: 100, mode: 'foot', tip: '約克必試傳統三層英式下午茶同司康餅。' },
      ]},
      { theme: '愛丁堡城堡・皇家一英里・卡爾頓山', startTime: '09:00', stops: [
        { name: '愛丁堡城堡 Edinburgh Castle', lat: 55.948595, lng: -3.199913, stay: 120, mode: 'foot', tip: '建於死火山岩上嘅古堡，俯瞰成個愛丁堡市景。' },
        { name: '皇家一英里 Royal Mile・維多利亞街', lat: 55.9501, lng: -3.1883, stay: 120, mode: 'foot', tip: '彩色弧形老街打卡、行蘇格蘭格紋店同飲威士忌。' },
        { name: '卡爾頓山 Calton Hill 日落', lat: 55.9553, lng: -3.1825, stay: 75, mode: 'foot', tip: '行上山只需 10 分鐘，睇愛丁堡全城日落全景最靚！' },
      ]},
    ],
  },
};

// Popular day-trip / regional modules (auto-matched when mentioned in user's prompt)
const AI_REGIONS = [
  { keys: ['白川鄉', '白川乡', '合掌村', 'shirakawa'], theme: '白川鄉合掌村一日遊', startTime: '08:30',
    hotel: { name: '🏨 飛驒高山溫泉酒店建議住宿', lat: 36.1408, lng: 137.2513, tip: '白川鄉民宿較難訂，建議搭車 50 分鐘去高山住溫泉旅館，順便食飛驒牛晚餐！' },
    stops: [
    { name: '白川鄉合掌造聚落', lat: 36.2578, lng: 136.9062, stay: 150, mode: 'car', tip: '世界文化遺產合掌村，必行和田家同漫步田園小路。' },
    { name: '城山天守閣展望台（荻町城跡）', lat: 36.2624, lng: 136.9082, stay: 60, mode: 'foot', tip: '俯瞰成條白川鄉合掌村明信片全景嘅最佳打卡位！' },
    { name: '白川鄉 明善寺鄉土館・相逢橋', lat: 36.2554, lng: 136.9041, stay: 75, mode: 'foot', tip: '行過吊橋影靚相，順便試飛驒牛串燒同五平餅。' },
  ]},
  { keys: ['高山', '飛驒高山', '飞騨高山', 'takayama'], theme: '飛驒高山古街・朝市', startTime: '09:00',
    hotel: { name: '🏨 飛驒高山車站／溫泉區建議住宿', lat: 36.1408, lng: 137.2513, tip: '住高山車站附近酒店（如東急 Stay / 飛驒花里之湯），行去朝市同古街只需 10 分鐘。' },
    stops: [
    { name: '高山宮川朝市', lat: 36.1436, lng: 137.2583, stay: 75, mode: 'foot', tip: '早上必逛河邊市集，試飛驒牛握壽司同新鮮蘋果汁。' },
    { name: '高山三町古街（上三之町）', lat: 36.1411, lng: 137.2606, stay: 120, mode: 'foot', tip: '「飛驒小京都」江戶木屋老街，酒藏試飲＋飛驒牛燒肉必食！' },
    { name: '高山陣屋', lat: 36.1394, lng: 137.2578, stay: 75, mode: 'foot', tip: '日本唯一現存江戶時代代官所建築，庭園好清幽。' },
    { name: '飛驒之里民俗村', lat: 36.1322, lng: 137.2348, stay: 90, mode: 'car', tip: '保存多間飛驒傳統合掌造民居，影倒影好靚。' },
  ]},
  { keys: ['伊勢', '伊势', 'ise'], theme: '伊勢神宮・托福橫丁・夫婦岩', startTime: '08:30',
    hotel: { name: '🏨 伊勢市站／鳥羽溫泉建議住宿', lat: 34.4913, lng: 136.7096, tip: '可住伊勢市站旁方便第二朝坐近鐵，或直接即日來回返名古屋住。' },
    stops: [
    { name: '伊勢神宮 外宮（豐受大神宮）', lat: 34.4875, lng: 136.7036, stay: 75, mode: 'car', tip: '傳統參拜順序係「先外宮、後內宮」，參道巨木參天好莊嚴。' },
    { name: '伊勢神宮 內宮（皇大神宮）', lat: 34.4550, lng: 136.7258, stay: 100, mode: 'car', tip: '行過宇治橋進入日本最高級神社，記得去五十鈴川洗手。' },
    { name: '托福橫丁（おかげ横丁）', lat: 34.4608, lng: 136.7229, stay: 120, mode: 'foot', tip: '必食赤福餅、伊勢烏冬、松阪牛串燒同手捏壽司！' },
    { name: '二見興玉神社・夫婦岩', lat: 34.5094, lng: 136.7883, stay: 75, mode: 'car', tip: '海邊注連繩連起兩塊礁石，黃昏海景超有氣氛。' },
  ]},
  { keys: ['吉卜力', 'ghibli'], theme: '吉卜力公園一日遊', startTime: '09:30', stops: [
    { name: '吉卜力公園 Ghibli Park（愛・地球博記念公園）', lat: 35.1753, lng: 137.0886, stay: 360, mode: 'car', tip: '必須預早兩個月網上搶飛！吉卜力大倉庫、魔女之谷必去。' },
  ]},
  { keys: ['犬山', 'inuyama'], theme: '犬山城・城下町老街', startTime: '09:30', stops: [
    { name: '國寶 犬山城', lat: 35.3883, lng: 136.9392, stay: 90, mode: 'car', tip: '日本最古老現存木造天守閣，頂樓望木曾川風景無敵。' },
    { name: '犬山城下町老街・三光稻荷神社', lat: 35.3849, lng: 136.9396, stay: 150, mode: 'foot', tip: '影粉紅心形繪馬，喺老街掃五平餅、飛驒牛壽司同串燒。' },
  ]},
  { keys: ['金澤', '金沢', '金泽', 'kanazawa'], theme: '金澤兼六園・近江町市場・茶屋街', startTime: '09:00',
    hotel: { name: '🏨 金澤車站建議住宿', lat: 36.5780, lng: 136.6482, tip: '住金澤站旁交通最方便，鼓門夜景好靚。' },
    stops: [
    { name: '近江町市場', lat: 36.5718, lng: 136.6565, stay: 90, mode: 'foot', tip: '金澤海鮮廚房，必食北陸海鮮丼同甜蝦。' },
    { name: '兼六園・金澤城公園', lat: 36.5621, lng: 136.6626, stay: 120, mode: 'foot', tip: '日本三大名園之一，四季景色都好靚。' },
    { name: '東茶屋街', lat: 36.5724, lng: 136.6666, stay: 90, mode: 'foot', tip: '食金箔雪糕同影江戶茶屋古街。' },
  ]},
  { keys: ['富士山', '河口湖', 'kawaguchiko', 'fuji'], theme: '富士山・河口湖絕景一日遊', startTime: '08:30',
    hotel: { name: '🏨 河口湖溫泉旅館建議住宿', lat: 35.5096, lng: 138.7689, tip: '住河口湖湖畔溫泉旅館，第二朝起身直接喺房睇逆富士！' },
    stops: [
    { name: '新倉山淺間公園（忠靈塔）', lat: 35.5011, lng: 138.8012, stay: 90, mode: 'car', tip: '五重塔＋富士山經典打卡位，早啲到最清澈。' },
    { name: '河口湖大石公園', lat: 35.5227, lng: 138.7458, stay: 90, mode: 'car', tip: '湖畔花海配富士山倒影，順便食葡萄雪糕。' },
    { name: '忍野八海', lat: 35.4601, lng: 138.8328, stay: 90, mode: 'car', tip: '富士山雪水湧泉古村落，水清見底。' },
  ]},
  { keys: ['箱根', 'hakone'], theme: '箱根溫泉・大涌谷・蘆之湖', startTime: '08:30',
    hotel: { name: '🏨 箱根湯本／強羅溫泉旅館建議住宿', lat: 35.2330, lng: 139.1039, tip: '建議住一泊二食溫泉旅館，浸完溫泉食懷石料理！' },
    stops: [
    { name: '大涌谷（箱根空中纜車）', lat: 35.2442, lng: 139.0205, stay: 90, mode: 'car', tip: '必食黑玉子溫泉蛋，天氣好睇到富士山！' },
    { name: '蘆之湖海賊船・箱根神社水中鳥居', lat: 35.2045, lng: 139.0255, stay: 120, mode: 'car', tip: '平和鳥居係超人氣湖上打卡位。' },
    { name: '箱根湯本溫泉街', lat: 35.2330, lng: 139.1039, stay: 90, mode: 'car', tip: '買溫泉饅頭手信同浸日歸溫泉。' },
  ]},
  { keys: ['鎌倉', '镰仓', '江之島', 'kamakura'], theme: '鎌倉大佛・江之電・江之島', startTime: '09:30', stops: [
    { name: '鎌倉大佛（高德院）', lat: 35.3167, lng: 139.5357, stay: 60, mode: 'foot', tip: '鎌倉代表性地標。' },
    { name: '鎌倉高校前平交道（灌籃高手）', lat: 35.3067, lng: 139.5005, stay: 60, mode: 'car', tip: '影江之電列車配湘南海岸！' },
    { name: '江之島・展望燈塔日落', lat: 35.2999, lng: 139.4803, stay: 150, mode: 'car', tip: '必食吻仔魚丼，黃昏睇湘南日落同富士山剪影。' },
  ]},
  { keys: ['奈良', 'nara'], theme: '奈良公園餵鹿・東大寺', startTime: '09:30', stops: [
    { name: '奈良公園・春日大社', lat: 34.6851, lng: 135.8430, stay: 120, mode: 'foot', tip: '買鹿仙貝餵小鹿，小心佢哋搶紙袋！' },
    { name: '東大寺大佛殿', lat: 34.6890, lng: 135.8398, stay: 90, mode: 'foot', tip: '世界最大級木造建築同巨型盧舍那佛。' },
    { name: '奈良町老街', lat: 34.6788, lng: 135.8305, stay: 90, mode: 'foot', tip: '食中谷堂現搗艾草麻糬同散步老街。' },
  ]},
  { keys: ['神戶', '神户', 'kobe'], theme: '神戶北野異人館・神戶牛・神戶港', startTime: '10:00', stops: [
    { name: '北野異人館街', lat: 34.7010, lng: 135.1897, stay: 110, mode: 'foot', tip: '歐式歷史洋館同最靚 Starbucks 概念店。' },
    { name: '三宮・神戶牛鐵板燒午餐', lat: 34.6937, lng: 135.1955, stay: 100, mode: 'foot', tip: '午市套餐食 A5 神戶牛性價比最高！' },
    { name: '神戶港塔・美利堅公園夜景', lat: 34.6826, lng: 135.1867, stay: 100, mode: 'foot', tip: '海港夜景配 Mosaic 廣場好浪漫。' },
  ]},
  { keys: ['宇治', 'uji'], theme: '宇治抹茶・平等院鳳凰堂', startTime: '09:30', stops: [
    { name: '平等院鳳凰堂', lat: 34.8893, lng: 135.8077, stay: 90, mode: 'foot', tip: '日圓 10 蚊硬幣上嘅國寶建築。' },
    { name: '平等院表參道（中村藤吉・伊藤久右衛門）', lat: 34.8907, lng: 135.8065, stay: 120, mode: 'foot', tip: '抹茶控天堂！試抹茶芭菲、抹茶蕎麥麵同買抹茶粉。' },
  ]},
];

let proposalBackup = null;
const aiModal = $('#aiModal');

function parseAiPrompt(text, fallbackDays) {
  const t = (text || '').trim();
  let days = fallbackDays || 5;
  const numMap = { '一': 1, '二': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
  const mNum = t.match(/(\d{1,2})\s*(?:days?|d\b|日|天)/i);
  const mZh = t.match(/([一二兩三四五六七八九十])\s*(?:日|天)/);
  if (mNum) days = Math.max(1, Math.min(14, +mNum[1]));
  else if (mZh) days = numMap[mZh[1]] || days;

  const low = t.toLowerCase();
  // 1. Detect primary curated city (first one mentioned in prompt; use word-boundary for short ASCII keys like 'uk')
  let cityKey = null, cityLabel = '', bestPos = Infinity;
  for (const [key, city] of Object.entries(AI_CURATED)) {
    const keys = key === 'uk' ? [...city.keys, 'uk'] : city.keys;
    for (const k of keys) {
      let idx = -1;
      if (/^[a-z\s]+$/.test(k) && k.length <= 3) {
        const m = low.match(new RegExp(`\\b${k}\\b`));
        if (m) idx = m.index;
      } else {
        idx = low.indexOf(k);
      }
      if (idx >= 0 && idx < bestPos) { bestPos = idx; cityKey = key; cityLabel = city.label; }
    }
  }

  // 2. Detect all curated regional day-trips mentioned anywhere in prompt (in order mentioned)
  const matchedRegions = [];
  const usedStrings = new Set(cityKey ? AI_CURATED[cityKey].keys : []);
  AI_REGIONS.forEach(reg => {
    let pos = Infinity;
    for (const k of reg.keys) {
      const idx = low.indexOf(k);
      if (idx >= 0 && idx < pos) pos = idx;
    }
    if (pos < Infinity) {
      matchedRegions.push({ pos, reg });
      reg.keys.forEach(k => usedStrings.add(k));
    }
  });
  matchedRegions.sort((a, b) => a.pos - b.pos);

  // 3. Extract any OTHER custom place names from comma/clause segments (use strict \b word boundaries for English!)
  const segments = t
    .split(/[,，、;；\n]+|(?:\s*(?:包括|仲有|還有|順便|再加|加上|以及|同埋|有一日去|一日去|一天去|要去|想去|去埋)\s*)|(?:\b(?:including|include|with|plus|and)\b)/i)
    .map(s => s
      .replace(/\b(?:please|help me|can you|i want to|want to|plan|make|create|give me|a|an|the|for|in|to|of|on|at|trip|itinerary|travel|schedule|proposal|one day|day trip)\b/gi, ' ')
      .replace(/(?:幫我|規劃|行程|旅遊|自由行|提案|有一日|一日|一天|半日|最後一日|第一日|去|遊|玩)/g, ' ')
      .replace(/\b\d{1,2}\s*(?:days?|d)\b/gi, ' ')
      .replace(/[一二兩三四五六七八九十\d]+\s*[日天]/g, ' ')
      .replace(/[。!?！？()（）]/g, ' ')
      .replace(/\s+/g, ' ').trim())
    .filter(s => s.length >= 2);

  const extraCustomPlaces = [];
  segments.forEach(seg => {
    const sl = seg.toLowerCase();
    // Skip if already covered by primary city or a matched curated region
    let covered = false;
    for (const u of usedStrings) { if (sl.includes(u) || u.includes(sl)) { covered = true; break; } }
    if (!covered && !extraCustomPlaces.includes(seg)) extraCustomPlaces.push(seg);
  });

  const dest = cityLabel || matchedRegions[0]?.reg.keys[0] || extraCustomPlaces[0] || '東京';
  return { days, cityKey, dest, matchedRegions: matchedRegions.map(x => x.reg), extraCustomPlaces };
}

async function generateWithGemini(prompt, days, style, key) {
  const styleLabel = { classic: '經典必去景點', food: '美食與購物為主', relaxed: '輕鬆慢遊節奏' }[style] || '經典必去';
  const sys = `You are a travel itinerary planner. Return ONLY valid JSON (no markdown) matching:
{"tripName":"string","days":[{"theme":"short day theme in Traditional Chinese","startTime":"09:30","stops":[{"name":"place name","lat":35.68,"lng":139.76,"stay":90,"mode":"car|foot|bike|plane","tip":"1 short practical tip in Hong Kong Cantonese/Traditional Chinese"}]}]}
Rules:
- Exactly ${days} days, 3 to 4 geographically close stops per day in logical visiting order.
- CONTINUITY & HOTELS: Day 1 to Day ${days - 1} MUST end with a recommended hotel/accommodation stop (name starting with "🏨 ", stay: 0, isHotel: true, with a helpful accommodation tip). Day 2 to Day ${days} MUST start from the exact same hotel where the previous day ended (stay: 0, isHotel: true) so every day connects seamlessly by car/train/walk without teleporting!
- Style: ${styleLabel}.
- Use accurate real-world latitude and longitude for every stop.
- User request: ${prompt}`;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: sys }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.7 },
    }),
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error?.message || 'Gemini HTTP ' + res.status);
  const txt = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = JSON.parse(txt);
  if (!Array.isArray(parsed.days) || !parsed.days.length) throw new Error('AI 回傳格式唔完整');
  return parsed;
}

async function generateDynamicCityProposal(dest, days, style) {
  const c = map.getCenter();
  const [ag, no] = await Promise.all([arcgisSearch(dest, c).catch(() => []), nominatimSearch(dest).catch(() => [])]);
  const center = ag[0] || no[0];
  if (!center) throw new Error(`搵唔到目的地「${dest}」，試吓用英文名或常見城市名（例如 Tokyo、Paris、Rome）`);

  // Fetch real top landmarks near city center from Wikipedia (zh + en)
  const fetchGeo = async host => {
    const url = `https://${host}/w/api.php?action=query&generator=geosearch&ggscoord=${center.lat}|${center.lng}&ggsradius=10000&ggslimit=30&prop=coordinates|description&variant=zh-hk&format=json&origin=*`;
    const d = await (await fetch(url)).json();
    return Object.values(d.query?.pages || []).filter(p => p.coordinates?.length);
  };
  const [zhPages, enPages] = await Promise.all([fetchGeo('zh.wikipedia.org').catch(() => []), fetchGeo('en.wikipedia.org').catch(() => [])]);
  const pool = [];
  [...zhPages, ...enPages].forEach(p => {
    const lat = p.coordinates[0].lat, lng = p.coordinates[0].lon;
    if (!pool.some(x => Math.abs(x.lat - lat) < 0.002 && Math.abs(x.lng - lng) < 0.002)) {
      pool.push({ name: p.title, lat, lng, tip: p.description || `${dest} 熱門地標`, stay: style === 'relaxed' ? 120 : 90, mode: 'car' });
    }
  });
  if (pool.length < 2) {
    pool.push({ name: center.name, lat: center.lat, lng: center.lng, tip: `${dest} 市中心探索`, stay: 120, mode: 'foot' });
  }
  const perDay = style === 'relaxed' ? 3 : 4;
  const need = Math.min(pool.length, days * perDay);
  const picked = pool.slice(0, need);
  // Sort by angle around city center so each day groups geographically close spots!
  picked.sort((a, b) => Math.atan2(a.lat - center.lat, a.lng - center.lng) - Math.atan2(b.lat - center.lat, b.lng - center.lng));

  const outDays = [];
  for (let i = 0; i < days; i++) {
    const chunk = picked.slice(Math.floor(i * picked.length / days), Math.floor((i + 1) * picked.length / days));
    if (!chunk.length) continue;
    outDays.push({ theme: `${dest} 探索 Day ${i + 1}`, startTime: style === 'relaxed' ? '10:00' : '09:30', stops: chunk });
  }
  return { tripName: `${dest} ${days} 日遊（AI 提案）`, days: outDays };
}

async function buildCustomPlaceDay(placeName, style) {
  const c = map.getCenter();
  const [ag, wk, no] = await Promise.all([
    arcgisSearch(placeName, c).catch(() => []),
    wikiGeoSearch(placeName).catch(() => []),
    nominatimSearch(placeName).catch(() => []),
  ]);
  const hit = mergeFree(ag, wk, no, [])[0];
  if (!hit) return null;
  const stops = [{ name: hit.name, lat: hit.lat, lng: hit.lng, stay: style === 'relaxed' ? 120 : 90, mode: 'car', tip: hit.detail || `${placeName} 必去景點` }];
  // Find 1-2 nearby real landmarks within 5km so the day feels rich
  try {
    const url = `https://zh.wikipedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${hit.lat}|${hit.lng}&ggsradius=5000&ggslimit=8&prop=coordinates|description&variant=zh-hk&format=json&origin=*`;
    const d = await (await fetch(url)).json();
    const near = Object.values(d.query?.pages || []).filter(p => p.coordinates?.length);
    for (const p of near) {
      if (stops.length >= 3) break;
      const lat = p.coordinates[0].lat, lng = p.coordinates[0].lon;
      if (!stops.some(x => Math.abs(x.lat - lat) < 0.002 && Math.abs(x.lng - lng) < 0.002)) {
        stops.push({ name: p.title, lat, lng, stay: 75, mode: 'car', tip: p.description || `${placeName} 附近地標` });
      }
    }
  } catch {}
  return { theme: `${placeName} 一日遊`, startTime: style === 'relaxed' ? '10:00' : '09:30', stops };
}

function connectTripDaysWithHotels(days, baseHotel) {
  if (!days.length) return days;
  const fallbackHotel = baseHotel || {
    name: `🏨 ${days[0].stops?.[0]?.name || '市中心'} 附近建議住宿`,
    lat: days[0].stops?.[0]?.lat || 35.68, lng: days[0].stops?.[0]?.lng || 139.76,
    tip: '建議住交通樞紐或車站附近酒店，方便第二朝出發。',
  };
  let prevHotel = null;
  return days.map((d, i) => {
    const stops = (d.stops || []).map(s => ({ ...s }));
    if (!stops.length) return { ...d, stops };
    // Start Day 2+ from the hotel where the previous day ended
    if (i > 0 && prevHotel) {
      const firstSight = stops[0];
      const distKm = haversineKm(prevHotel, firstSight);
      firstSight.mode = distKm > 250 ? 'plane' : (distKm > 2.2 ? 'car' : 'foot');
      stops.unshift({
        name: `${prevHotel.name}（出發）`,
        lat: prevHotel.lat, lng: prevHotel.lng,
        stay: 0, mode: 'car', isHotel: true,
        tip: prevHotel.tip || '由前晚酒店出發，開始今日行程。',
      });
    }
    // End Day 1..(N-1) at the most logical hotel for tonight + tomorrow morning
    if (i < days.length - 1) {
      const nextFirst = days[i + 1]?.stops?.[0];
      let tonight = d.hotel || fallbackHotel;
      if (d.hotel && baseHotel && nextFirst) {
        const dFromHere = haversineKm(d.hotel, nextFirst);
        const dFromBase = haversineKm(baseHotel, nextFirst);
        // Stay locally if tomorrow is nearby (< 70 km); otherwise return to base city hotel if it's closer to tomorrow's start
        if (dFromHere > 70 && dFromBase < dFromHere) tonight = baseHotel;
      }
      const lastSight = stops[stops.length - 1];
      const distToHotel = haversineKm(lastSight, tonight);
      stops.push({
        name: `${tonight.name}（入住）`,
        lat: tonight.lat, lng: tonight.lng,
        stay: 0,
        mode: distToHotel > 250 ? 'plane' : (distToHotel > 2.2 ? 'car' : 'foot'),
        isHotel: true,
        tip: tonight.tip || '建議預早訂定呢區嘅酒店，方便聽朝出發。',
      });
      prevHotel = tonight;
    }
    return { ...d, stops };
  });
}

async function buildAiProposal(prompt, days, style) {
  const gKey = ($('#aiGeminiKey').value || '').trim();
  if (gKey) {
    settings.geminiKey = gKey;
    saveSettings();
    try {
      $('#aiStatus').textContent = '✨ 正在用 Gemini AI 度身訂造行程提案…';
      return await generateWithGemini(prompt, days, style, gKey);
    } catch (e) {
      $('#aiStatus').textContent = `⚠ Gemini 連線失敗（${e.message}），自動改用內置智能引擎…`;
    }
  }
  const parsed = parseAiPrompt(prompt, days);
  const nDays = Math.max(1, Math.min(14, days || parsed.days));
  const stayScale = style === 'relaxed' ? 1.2 : 1;

  // Build days for every requested regional day-trip + any custom places mentioned!
  const specialDays = parsed.matchedRegions.map(reg => ({
    theme: reg.theme,
    hotel: reg.hotel,
    startTime: style === 'relaxed' ? '09:30' : reg.startTime,
    stops: reg.stops.map(s => ({ ...s, stay: Math.round(s.stay * stayScale) })),
  }));
  if (parsed.extraCustomPlaces.length && (parsed.cityKey || parsed.matchedRegions.length)) {
    $('#aiStatus').textContent = `🔍 正在搜尋指定地點：${parsed.extraCustomPlaces.join('、')}…`;
    for (const place of parsed.extraCustomPlaces.slice(0, Math.max(1, nDays - 1))) {
      const d = await buildCustomPlaceDay(place, style);
      if (d) specialDays.push(d);
    }
  }

  if (parsed.cityKey && AI_CURATED[parsed.cityKey]) {
    const city = AI_CURATED[parsed.cityKey];
    const cityDays = city.days.map(tpl => ({
      theme: tpl.theme,
      hotel: city.hotel,
      startTime: style === 'relaxed' ? '10:00' : tpl.startTime,
      stops: tpl.stops.map(s => ({ ...s, stay: Math.round(s.stay * stayScale) })),
    }));
    // Compose logical schedule: Day 1 in base city -> middle days for requested day-trips -> remaining days in base city
    let outDays = [];
    if (!specialDays.length) {
      for (let i = 0; i < nDays; i++) outDays.push(cityDays[i % cityDays.length]);
    } else if (specialDays.length >= nDays) {
      outDays = specialDays.slice(0, nDays);
    } else {
      const citySlots = nDays - specialDays.length;
      outDays.push(cityDays[0]); // Day 1: arrival & base city
      outDays.push(...specialDays); // Middle days: all user-requested side trips!
      for (let i = 1; i < citySlots; i++) outDays.push(cityDays[i % cityDays.length]);
    }
    const extraLabel = parsed.matchedRegions.length || parsed.extraCustomPlaces.length
      ? '・' + [...parsed.matchedRegions.map(r => r.keys[0]), ...parsed.extraCustomPlaces].slice(0, 3).join('・')
      : '';
    return { tripName: `${city.label}${extraLabel} ${nDays} 日遊（AI 提案）`, days: connectTripDaysWithHotels(outDays, city.hotel) };
  }

  if (specialDays.length && specialDays.length >= nDays) {
    return { tripName: `${parsed.dest} ${nDays} 日遊（AI 提案）`, days: connectTripDaysWithHotels(specialDays.slice(0, nDays), specialDays[0].hotel) };
  }
  $('#aiStatus').textContent = `🔍 正在搜尋「${parsed.dest}」真實地標並編排 ${nDays} 日路線…`;
  const dyn = await generateDynamicCityProposal(parsed.dest, Math.max(1, nDays - specialDays.length), style);
  const baseH = dyn.days[0]?.stops?.[0]
    ? { name: `🏨 ${parsed.dest} 市中心建議住宿`, lat: dyn.days[0].stops[0].lat, lng: dyn.days[0].stops[0].lng, tip: `建議住 ${parsed.dest} 市中心或主要車站附近。` }
    : null;
  return { tripName: `${parsed.dest} ${nDays} 日遊（AI 提案）`, days: connectTripDaysWithHotels([...dyn.days, ...specialDays].slice(0, nDays), baseH) };
}

function applyProposalPreview(proposal) {
  if (!proposalBackup) proposalBackup = JSON.parse(JSON.stringify(state));
  const newDays = proposal.days.map((d, i) => ({
    id: uid(),
    color: COLORS[i % COLORS.length],
    theme: d.theme || '',
    startTime: d.startTime || '09:30',
    defaultMode: 'car',
    collapsed: i !== 0, // expand Day 1, collapse others for clean overview
    stops: (d.stops || []).map(s => ({
      id: uid(),
      name: s.name,
      lat: +s.lat,
      lng: +s.lng,
      stay: s.isHotel ? 0 : Math.max(15, +s.stay || 90),
      isHotel: !!s.isHotel,
      travel: { mode: MODES[s.mode] ? s.mode : 'car', custom: 30 },
      tip: s.tip || '',
    })),
  }));
  state = {
    ...defaultState(),
    name: proposal.tripName || 'AI 行程提案',
    startDate: state.startDate || '',
    days: newDays,
    activeDayId: newDays[0]?.id || null,
    showAll: true,
  };
  $('#pbTitle').textContent = `${state.name} · 共 ${newDays.length} 日`;
  $('#proposalBanner').hidden = false;
  if (tripMode) setTripMode(false);
  if (tlState.active) stopTimelapse(false);
  commit(true);
}

$('#btnAiPlanner').addEventListener('click', () => {
  $('#aiGeminiKey').value = settings.geminiKey || '';
  $('#aiStatus').textContent = '';
  aiModal.hidden = false;
  $('#aiPrompt').focus();
});
$('#aiCancel').addEventListener('click', () => { aiModal.hidden = true; });
aiModal.addEventListener('click', e => { if (e.target === aiModal) aiModal.hidden = true; });
aiModal.querySelectorAll('[data-ai-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    $('#aiPrompt').value = btn.dataset.aiPreset;
    const p = parseAiPrompt(btn.dataset.aiPreset, 5);
    $('#aiDays').value = p.days;
  });
});
$('#aiPrompt').addEventListener('input', () => {
  const m = $('#aiPrompt').value.match(/(\d{1,2})\s*(?:days?|d\b|日|天)/i);
  if (m) $('#aiDays').value = Math.max(1, Math.min(14, +m[1]));
});
$('#aiGenerate').addEventListener('click', async () => {
  const prompt = $('#aiPrompt').value.trim() || 'plan 5 day trip to tokyo';
  const days = Math.max(1, Math.min(14, +$('#aiDays').value || 5));
  const style = $('#aiStyle').value;
  const btn = $('#aiGenerate');
  btn.disabled = true;
  $('#aiStatus').textContent = '✨ AI 規劃中…';
  try {
    const proposal = await buildAiProposal(prompt, days, style);
    aiModal.hidden = true;
    applyProposalPreview(proposal);
  } catch (err) {
    $('#aiStatus').textContent = '⚠ ' + err.message;
  } finally {
    btn.disabled = false;
  }
});
$('#btnProposalAccept').addEventListener('click', () => {
  state.name = (state.name || '').replace(/（AI 提案）$/, '').trim() || '我的行程';
  proposalBackup = null;
  $('#proposalBanner').hidden = true;
  commit(false);
});
$('#btnProposalTweak').addEventListener('click', () => {
  $('#aiStatus').textContent = '';
  aiModal.hidden = false;
  $('#aiPrompt').focus();
});
$('#btnProposalDiscard').addEventListener('click', () => {
  if (proposalBackup) {
    state = proposalBackup;
    proposalBackup = null;
  }
  $('#proposalBanner').hidden = true;
  commit(true);
});

/* ---------------- Hover Zoom Preview Card ---------------- */
const hoverCard = $('#hoverCard');
let hoveredStopId = null, hoverHideTimer = null;

function renderHoverCardContent(day, di, s, i, row) {
  const loading = wikiLoading.has(s.id);
  const imgHtml = s.photo
    ? `<img src="${esc(s.photo)}" alt="${esc(s.name)}" onerror="this.remove()">`
    : `<div class="hc-ph">${loading ? '<span class="spin">⏳</span> 載入相片中…' : '📷 暫無相片'}</div>`;
  const desc = s.tip || s.wikiDesc || s.addr || '';
  hoverCard.style.setProperty('--dc', day.color);
  hoverCard.innerHTML = `
    <div class="hc-img-wrap">
      ${imgHtml}
      <span class="hc-badge">Day ${di + 1} · ${s.isHotel ? '🏨 住宿' : '#' + (i + 1)}</span>
    </div>
    <div class="hc-body">
      <div class="hc-name">${esc(s.name)}</div>
      <div class="hc-time">${i === 0 ? '出發' : '到達'} ${fmtClock(row.arrive, true)} → 離開 ${fmtClock(row.depart, true)}</div>
      ${desc ? `<div class="hc-desc">${esc(desc)}</div>` : ''}
    </div>`;
}

function showHoverCard(day, di, s, i, row, pos) {
  clearTimeout(hoverHideTimer);
  hoveredStopId = s.id;
  renderHoverCardContent(day, di, s, i, row);

  const mw = $('.map-wrap').getBoundingClientRect();
  hoverCard.classList.toggle('side', pos.mode === 'side');
  if (pos.mode === 'side') {
    const top = Math.max(105, Math.min(mw.height - 115, pos.y));
    hoverCard.style.left = '14px';
    hoverCard.style.top = `${top}px`;
    hoverCard.style.transform = 'translate(0, -50%)';
  } else {
    const x = Math.max(140, Math.min(mw.width - 140, pos.x));
    const y = Math.max(220, pos.y - 34);
    hoverCard.style.left = `${x}px`;
    hoverCard.style.top = `${y}px`;
    hoverCard.style.transform = 'translate(-50%, -100%)';
  }
  hoverCard.hidden = false;

  // Lazy-fetch exact photo + short intro on first hover
  if (!s.photo && !s.wikiFetched && !wikiLoading.has(s.id)) {
    wikiLoading.add(s.id);
    renderHoverCardContent(day, di, s, i, row);
    const used = new Set();
    state.days.forEach(d => d.stops.forEach(x => { if (x.photo) used.add(x.photo); }));
    fetchStopWiki(s, used).then(info => {
      if (info.photo && !s.customPhoto) s.photo = info.photo;
      if (info.desc && !s.wikiDesc) s.wikiDesc = info.desc;
      s.wikiFetched = true;
      wikiLoading.delete(s.id);
      save();
      if (hoveredStopId === s.id && !hoverCard.hidden) renderHoverCardContent(day, di, s, i, row);
    }).catch(() => {
      s.wikiFetched = true;
      wikiLoading.delete(s.id);
    });
  }
}

function hideHoverCard(onlyId) {
  if (onlyId && hoveredStopId !== onlyId) return;
  clearTimeout(hoverHideTimer);
  hoverHideTimer = setTimeout(() => {
    hoveredStopId = null;
    hoverCard.hidden = true;
  }, 220);
}

// Background-prewarm photos for the active day's stops so hovering ANY pin pops up name + photo immediately!
let prewarmRunning = false;
async function prewarmActiveDayPhotos() {
  if (prewarmRunning) return;
  const ad = activeDay();
  if (!ad || !ad.stops?.length) return;
  const todo = ad.stops.filter(s => !s.photo && !s.wikiFetched && !wikiLoading.has(s.id));
  if (!todo.length) return;
  prewarmRunning = true;
  const used = new Set();
  state.days.forEach(d => d.stops.forEach(x => { if (x.photo) used.add(x.photo); }));
  try {
    for (const s of todo.slice(0, 6)) {
      if (wikiLoading.has(s.id)) continue;
      wikiLoading.add(s.id);
      const info = await fetchStopWiki(s, used).catch(() => ({ photo: '', desc: '' }));
      if (info.photo && !s.customPhoto) { s.photo = info.photo; used.add(info.photo); }
      if (info.desc && !s.wikiDesc) s.wikiDesc = info.desc;
      s.wikiFetched = true;
      wikiLoading.delete(s.id);
      save();
    }
  } finally {
    prewarmRunning = false;
  }
}

map.on('movestart zoomstart', () => hideHoverCard());

// Also trigger hover preview when pointing to any stop card or leg in the left sidebar
daysBox.addEventListener('mouseover', e => {
  if (drag || tlState.active) return;
  const legEl = e.target.closest('.leg[data-leg-day]');
  if (legEl) {
    hideHoverCard();
    highlightLeg(`${legEl.dataset.legDay}:${legEl.dataset.legIdx}`);
    return;
  }
  const st = e.target.closest('.stop');
  if (!st) { highlightLeg(null); return; }
  highlightLeg(null);
  const day = findDay(st.dataset.day);
  const idx = +st.dataset.idx;
  const s = day?.stops[idx];
  if (!s || hoveredStopId === s.id) return;
  const di = state.days.indexOf(day);
  const calc = computeDay(day);
  const r = st.getBoundingClientRect();
  const mw = $('.map-wrap').getBoundingClientRect();
  showHoverCard(day, di, s, idx, calc.rows[idx], { mode: 'side', y: r.top + r.height / 2 - mw.top });
});
daysBox.addEventListener('mouseleave', () => { hideHoverCard(); highlightLeg(null); });

/* ---------------- Home Page: 3D Space Earth + Saved Trips + Quick Search ---------------- */
let homeActive = true;
const homeView = $('#homeView');

function openHomePage() {
  if (state.days?.some(d => d.stops?.length)) syncCurrentToLibrary(true);
  if (tripMode) setTripMode(false);
  if (tlState.active) stopTimelapse(true);
  homeActive = true;
  homeView.hidden = false;
  renderHomeTrips();
  initEarth3D();
  refreshEarthMarkers();
}

function enterPlanner(fitMode = 'all') {
  homeActive = false;
  homeView.hidden = true;
  setTimeout(() => {
    map.invalidateSize();
    fitPending = fitMode;
    render();
  }, 40);
}

function openTripFromLibrary(id) {
  const entry = tripLibrary.find(x => x.id === id);
  if (!entry) return;
  proposalBackup = null;
  $('#proposalBanner').hidden = true;
  state = JSON.parse(JSON.stringify(entry.data));
  if (!state.id) state.id = entry.id;
  if (state.days.length && !activeDay()) state.activeDayId = state.days[0].id;
  localStorage.setItem(STORE, JSON.stringify(state));
  enterPlanner('all');
}

function renderHomeTrips() {
  const box = $('#homeTripsList');
  if (!box) return;
  if (!tripLibrary.length) {
    box.innerHTML = `<div class="empty" style="color:#cbd5e1;border-color:rgba(148,163,184,.35)">${T('暫未有儲存行程 —— 撳上面「＋ 新行程」或「✨ AI 規劃」開始！', 'No saved trips yet — click "＋ New Trip" or "✨ AI Plan" above!')}</div>`;
    return;
  }
  box.innerHTML = tripLibrary.map(tr => {
    const isCur = tr.id === state.id;
    const thumb = tr.cover
      ? `<img src="${esc(tr.cover)}" alt="" onerror="this.remove()">`
      : '🗺️';
    const meta = isEn()
      ? `${tr.daysCount} days · ${tr.stopsCount} stops${tr.startDate ? ' · ' + tr.startDate : ''}`
      : `${tr.daysCount} 日 · ${tr.stopsCount} 個地點${tr.startDate ? ' · ' + tr.startDate : ''}`;
    return `
      <div class="htp-card ${isCur ? 'active' : ''}" data-open-trip="${tr.id}">
        <div class="htp-thumb">${thumb}</div>
        <div class="htp-info">
          <div class="htp-name">${esc(tr.name)}</div>
          <div class="htp-meta">${esc(meta)}</div>
        </div>
        <button class="htp-del" data-del-trip="${tr.id}" title="${T('刪除此儲存行程', 'Delete saved trip')}">✕</button>
      </div>`;
  }).join('');
}

$('#homeTripsList').addEventListener('click', e => {
  const del = e.target.closest('[data-del-trip]');
  if (del) {
    e.stopPropagation();
    const id = del.dataset.delTrip;
    if (!confirm(T('確定刪除呢個已儲存嘅行程？', 'Delete this saved trip?'))) return;
    tripLibrary = tripLibrary.filter(x => x.id !== id);
    saveLibrary();
    renderHomeTrips();
    refreshEarthMarkers();
    return;
  }
  const card = e.target.closest('[data-open-trip]');
  if (card) openTripFromLibrary(card.dataset.openTrip);
});
$('#btnGoHome').addEventListener('click', openHomePage);
$('#btnHomeNewTrip').addEventListener('click', () => {
  proposalBackup = null;
  $('#proposalBanner').hidden = true;
  state = defaultState();
  state.days.push(newDay());
  state.activeDayId = state.days[0].id;
  localStorage.setItem(STORE, JSON.stringify(state));
  enterPlanner(false);
});
$('#btnHomeAiTrip').addEventListener('click', () => {
  enterPlanner(false);
  setTimeout(() => $('#btnAiPlanner').click(), 80);
});
$('#btnHomeFootprints').addEventListener('click', () => { openFootprints(); });
$('#btnHomeSettings').addEventListener('click', () => { openSettings(); });

/* --- Interactive 3D Space Earth (Three.js) --- */
let earth = { ready: false, scene: null, camera: null, renderer: null, globeGroup: null, markerGroup: null, arcGroup: null, rotY: -2.2, rotX: 0.42, velY: 0, velX: 0, targetZ: 2.75, dragging: false, lastX: 0, lastY: 0, hitMeshes: [], raycaster: null, mouse: null, paused: false, goalRotY: null, goalRotX: null };

function latLngToVec3(lat, lng, r = 1.0) {
  const phi = (90 - lat) * Math.PI / 180;
  const theta = (lng + 180) * Math.PI / 180;
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta)
  );
}

function makeFallbackEarthTexture() {
  const cv = document.createElement('canvas');
  cv.width = 1024; cv.height = 512;
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#1e3a8a'); g.addColorStop(0.5, '#0c4a6e'); g.addColorStop(1, '#1e3a8a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1024, 512);
  // Subtle latitude/longitude grid so fallback still looks crisp & globe-like
  ctx.strokeStyle = 'rgba(147,197,253,0.18)'; ctx.lineWidth = 1;
  for (let x = 0; x <= 1024; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke(); }
  for (let y = 0; y <= 512; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(1024, y); ctx.stroke(); }
  return new THREE.CanvasTexture(cv);
}

function initEarth3D() {
  if (earth.ready) { resizeEarth(); return; }
  if (typeof window.THREE === 'undefined') { setTimeout(initEarth3D, 250); return; }
  const canvas = $('#earthCanvas');
  if (!canvas) return;
  earth.ready = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0, earth.targetZ);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  // Lighting (warm sun + soft ambient space fill)
  scene.add(new THREE.AmbientLight(0xdbeafe, 1.15));
  const sun = new THREE.DirectionalLight(0xffffff, 1.65);
  sun.position.set(5, 3, 5);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0x60a5fa, 0.55);
  rim.position.set(-4, -2, -3);
  scene.add(rim);

  // Deep-space 3D Starfield
  const starCount = 1600;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const r = 14 + Math.random() * 28;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    starPos[i * 3] = r * Math.sin(ph) * Math.cos(th);
    starPos[i * 3 + 1] = r * Math.cos(ph);
    starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xe2e8f0, size: 0.085, transparent: true, opacity: 0.85 }));
  scene.add(stars);

  // Globe group (rotates smoothly with drag/inertia)
  const globeGroup = new THREE.Group();
  globeGroup.position.set(0.32, 0, 0); // offset slightly right so left-middle saved trips panel balances beautifully!
  scene.add(globeGroup);

  const earthMat = new THREE.MeshPhongMaterial({
    map: makeFallbackEarthTexture(),
    specular: new THREE.Color(0x224466),
    shininess: 18,
  });
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  loader.load('https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg', tex => {
    earthMat.map = tex; earthMat.needsUpdate = true;
  });
  loader.load('https://unpkg.com/three-globe/example/img/earth-topology.png', bump => {
    earthMat.bumpMap = bump; earthMat.bumpScale = 0.025; earthMat.needsUpdate = true;
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 64), earthMat);
  globeGroup.add(sphere);

  // Soft blue atmospheric halo glow
  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vNormal; void main(){ vNormal = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vNormal; void main(){ float intensity = pow(0.66 - dot(vNormal, vec3(0.0,0.0,1.0)), 3.2); gl_FragColor = vec4(0.32,0.68,1.0,1.0) * intensity * 1.15; }`,
    blending: THREE.AdditiveBlending, side: THREE.BackSide, transparent: true, depthWrite: false,
  });
  globeGroup.add(new THREE.Mesh(new THREE.SphereGeometry(1.08, 48, 48), atmoMat));

  const markerGroup = new THREE.Group();
  const arcGroup = new THREE.Group();
  globeGroup.add(markerGroup);
  globeGroup.add(arcGroup);

  earth.scene = scene; earth.camera = camera; earth.renderer = renderer;
  earth.globeGroup = globeGroup; earth.markerGroup = markerGroup; earth.arcGroup = arcGroup;
  earth.raycaster = new THREE.Raycaster(); earth.mouse = new THREE.Vector2();

  // Pointer drag, zoom, hover tooltip, and click-to-open-trip
  let downX = 0, downY = 0;
  canvas.addEventListener('pointerdown', e => {
    earth.dragging = true;
    earth.goalRotY = earth.goalRotX = null;
    downX = earth.lastX = e.clientX;
    downY = earth.lastY = e.clientY;
    earth.velX = earth.velY = 0;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (earth.dragging) {
      const dx = e.clientX - earth.lastX, dy = e.clientY - earth.lastY;
      earth.lastX = e.clientX; earth.lastY = e.clientY;
      earth.velY = dx * 0.0055;
      earth.velX = dy * 0.0055;
      earth.rotY += earth.velY;
      earth.rotX = Math.max(-1.25, Math.min(1.25, earth.rotX + earth.velX));
      $('#earthTooltip').hidden = true;
      return;
    }
    // Hover raycast on 3D flags
    const rect = canvas.getBoundingClientRect();
    earth.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    earth.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    earth.raycaster.setFromCamera(earth.mouse, camera);
    const hits = earth.raycaster.intersectObjects(earth.hitMeshes, false);
    const tip = $('#earthTooltip');
    if (hits.length) {
      const meta = hits[0].object.userData;
      tip.textContent = `🚩 ${meta.name}${meta.tripName ? ' · ' + meta.tripName : ''}`;
      tip.style.left = e.clientX + 'px';
      tip.style.top = e.clientY + 'px';
      tip.hidden = false;
      canvas.style.cursor = 'pointer';
    } else {
      tip.hidden = true;
      canvas.style.cursor = 'grab';
    }
  });
  canvas.addEventListener('pointerup', e => {
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    earth.dragging = false;
    if (moved < 6) {
      const rect = canvas.getBoundingClientRect();
      earth.mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      earth.mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      earth.raycaster.setFromCamera(earth.mouse, camera);
      const hits = earth.raycaster.intersectObjects(earth.hitMeshes, false);
      if (hits.length && hits[0].object.userData.tripId) {
        openTripFromLibrary(hits[0].object.userData.tripId);
      }
    }
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    earth.targetZ = Math.max(1.55, Math.min(4.8, earth.targetZ + e.deltaY * 0.0016));
  }, { passive: false });
  window.addEventListener('resize', resizeEarth);

  refreshEarthMarkers();
  const REAL_EARTH_RAD_PER_SEC = (Math.PI * 2) / 86400; // true 24-hour real-time Earth rotation
  let lastFrameMs = performance.now();
  (function loop(nowMs) {
    requestAnimationFrame(loop);
    const dtSec = Math.min(0.1, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;
    if (homeView.hidden) return;
    if (!earth.dragging) {
      if (earth.goalRotY != null && earth.goalRotX != null) {
        // Smooth shortest-angle glide to the searched location
        let dY = earth.goalRotY - earth.rotY;
        while (dY > Math.PI) dY -= Math.PI * 2;
        while (dY < -Math.PI) dY += Math.PI * 2;
        const dX = earth.goalRotX - earth.rotX;
        earth.rotY += dY * 0.1;
        earth.rotX += dX * 0.1;
        if (Math.abs(dY) < 0.002 && Math.abs(dX) < 0.002) {
          earth.rotY = earth.goalRotY;
          earth.rotX = earth.goalRotX;
          earth.goalRotY = earth.goalRotX = null;
        }
      } else {
        earth.rotY += earth.velY + (earth.paused ? 0 : REAL_EARTH_RAD_PER_SEC * dtSec);
        earth.rotX = Math.max(-1.25, Math.min(1.25, earth.rotX + earth.velX));
        earth.velY *= 0.92;
        earth.velX *= 0.92;
      }
    }
    globeGroup.rotation.y = earth.rotY;
    globeGroup.rotation.x = earth.rotX;
    camera.position.z += (earth.targetZ - camera.position.z) * 0.1;
    stars.rotation.y += REAL_EARTH_RAD_PER_SEC * dtSec * 0.5;
    renderer.render(scene, camera);
  })(performance.now());
}

function resizeEarth() {
  if (!earth.ready) return;
  const w = window.innerWidth, h = window.innerHeight;
  earth.camera.aspect = w / h;
  earth.camera.updateProjectionMatrix();
  earth.renderer.setSize(w, h);
  earth.globeGroup.position.x = w > 900 ? 0.32 : 0;
}

function add3DFlag(lat, lng, colorHex, meta) {
  const pos = latLngToVec3(lat, lng, 1.002);
  const normal = pos.clone().normalize();
  const group = new THREE.Group();
  group.position.copy(pos);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);

  // Subtle glowing pin base on surface
  const base = new THREE.Mesh(
    new THREE.RingGeometry(0.004, 0.0085, 20),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(colorHex || '#f43f5e'), side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  );
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.001;
  group.add(base);

  // Ultra-slim metallic flagpole + tiny finial tip
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0014, 0.0014, 0.056, 12),
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.5, roughness: 0.3 })
  );
  pole.position.y = 0.028;
  group.add(pole);

  const finial = new THREE.Mesh(
    new THREE.SphereGeometry(0.0026, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  finial.position.y = 0.057;
  group.add(finial);

  // Delicate, thin waving pennant flag (smooth curved silhouette, not a chunky box)
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(0.012, 0.004, 0.022, -0.004, 0.036, 0.001);
  shape.lineTo(0.029, -0.010);
  shape.lineTo(0.036, -0.020);
  shape.bezierCurveTo(0.022, -0.024, 0.012, -0.016, 0, -0.020);
  shape.closePath();
  const flag = new THREE.Mesh(
    new THREE.ShapeGeometry(shape, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(colorHex || '#f43f5e'), side: THREE.DoubleSide })
  );
  flag.position.set(0.0015, 0.054, 0);
  flag.userData = meta;
  group.add(flag);

  // Invisible hit sphere for easy hover/click
  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = 0.036;
  hit.userData = meta;
  group.add(hit);
  earth.hitMeshes.push(hit);

  earth.markerGroup.add(group);
}

function add3DLabelPin(lat, lng, badgeText, placeName, colorHex) {
  const pos = latLngToVec3(lat, lng, 1.004);
  const normal = pos.clone().normalize();

  // Glowing dot + short vertical pin stem on Earth surface
  const baseGroup = new THREE.Group();
  baseGroup.position.copy(pos);
  baseGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.012, 14, 14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(colorHex) })
  );
  baseGroup.add(dot);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.015, 0.024, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(colorHex), side: THREE.DoubleSide, transparent: true, opacity: 0.75 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.002;
  baseGroup.add(ring);
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0022, 0.0022, 0.075, 10),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 })
  );
  stem.position.y = 0.038;
  baseGroup.add(stem);
  earth.arcGroup.add(baseGroup);

  // Crisp high-DPI floating 3D Sprite pill showing "START" / "END" + place name
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 144;
  const ctx = cv.getContext('2d');
  const shortNm = (placeName || '').length > 14 ? placeName.slice(0, 13) + '…' : (placeName || '');

  // Pill background with shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 4;
  ctx.fillStyle = 'rgba(15,23,42,0.92)';
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 6;
  const rx = 18, ry = 18, rw = 476, rh = 104, rad = 26;
  ctx.beginPath();
  ctx.moveTo(rx + rad, ry); ctx.lineTo(rx + rw - rad, ry); ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad);
  ctx.lineTo(rx + rw, ry + rh - rad); ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh);
  ctx.lineTo(rx + rad, ry + rh); ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad);
  ctx.lineTo(rx, ry + rad); ctx.quadraticCurveTo(rx, ry, rx + rad, ry);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.restore();

  // Colored START / END badge chip on left
  ctx.fillStyle = colorHex;
  ctx.beginPath();
  const bx = 34, by = 34, bw = 152, bh = 72, brad = 18;
  ctx.moveTo(bx + brad, by); ctx.lineTo(bx + bw - brad, by); ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + brad);
  ctx.lineTo(bx + bw, by + bh - brad); ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - brad, by + bh);
  ctx.lineTo(bx + brad, by + bh); ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - brad);
  ctx.lineTo(bx, by + brad); ctx.quadraticCurveTo(bx, by, bx + brad, by);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, bx + bw / 2, by + bh / 2 + 2);

  // Place name on right
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 30px "Segoe UI", "Microsoft JhengHei", sans-serif';
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(shortNm, bx + bw + 20, by + bh / 2 + 2, 265);

  const tex = new THREE.CanvasTexture(cv);
  tex.minFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.position.copy(latLngToVec3(lat, lng, 1.115));
  sprite.scale.set(0.36, 0.102, 1);
  sprite.renderOrder = 999;
  earth.arcGroup.add(sprite);
}

function add3DArc(lat1, lng1, lat2, lng2, colorHex = 0x38bdf8, thick = false) {
  const v1 = latLngToVec3(lat1, lng1, 1.008);
  const v2 = latLngToVec3(lat2, lng2, 1.008);
  const dist = v1.distanceTo(v2);
  const mid = v1.clone().add(v2).multiplyScalar(0.5).normalize().multiplyScalar(1.025 + Math.min(0.45, Math.max(0.05, dist * 0.28)));
  const curve = new THREE.QuadraticBezierCurve3(v1, mid, v2);
  if (thick) {
    // True thick 3D glowing guide tube (WebGL ignores Line linewidth > 1px)
    const core = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 48, 0.0075, 10, false),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    const glow = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 48, 0.015, 10, false),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.32 })
    );
    earth.arcGroup.add(glow);
    earth.arcGroup.add(core);
  } else {
    const line = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 36, 0.0032, 8, false),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.8 })
    );
    earth.arcGroup.add(line);
  }
}

function refreshEarthMarkers() {
  if (!earth.ready) return;
  while (earth.markerGroup.children.length) earth.markerGroup.remove(earth.markerGroup.children[0]);
  while (earth.arcGroup.children.length) earth.arcGroup.remove(earth.arcGroup.children[0]);
  earth.hitMeshes = [];

  const added = [];
  const nearDup = (lat, lng) => added.some(p => Math.abs(p[0] - lat) < 0.8 && Math.abs(p[1] - lng) < 0.8);

  // Plant 3D flags for saved trips
  tripLibrary.forEach(tr => {
    const stops = [];
    (tr.data?.days || []).forEach(d => (d.stops || []).forEach(s => stops.push({ s, color: d.color })));
    stops.forEach(({ s, color }) => {
      if (nearDup(s.lat, s.lng)) return;
      added.push([s.lat, s.lng]);
      add3DFlag(s.lat, s.lng, color || '#f43f5e', { name: s.name, tripName: tr.name, tripId: tr.id });
    });
    for (let i = 1; i < stops.length; i++) {
      if (haversineKm(stops[i - 1].s, stops[i].s) > 150) {
        add3DArc(stops[i - 1].s.lat, stops[i - 1].s.lng, stops[i].s.lat, stops[i].s.lng, 0x38bdf8);
      }
    }
  });
  // Plant 3D flags for permanent footprints
  const fpColor = footprints.flagColor || '#10b981';
  (footprints.places || []).forEach(p => {
    if (nearDup(p.lat, p.lng)) return;
    added.push([p.lat, p.lng]);
    add3DFlag(p.lat, p.lng, fpColor, { name: p.name, tripName: p.tripName || T('我的足跡', 'Footprint') });
  });
  // Default scenic sample flags if brand new user has zero trips/footprints
  if (!added.length) {
    [
      { name: 'Tokyo', lat: 35.68, lng: 139.76, c: '#f43f5e' },
      { name: 'Hong Kong', lat: 22.32, lng: 114.17, c: '#10b981' },
      { name: 'Paris', lat: 48.86, lng: 2.35, c: '#38bdf8' },
      { name: 'New York', lat: 40.71, lng: -74.01, c: '#f59e0b' },
    ].forEach(x => add3DFlag(x.lat, x.lng, x.c, { name: x.name }));
  }
}

function focusEarthOn(lat, lng, zoomZ = 1.95) {
  if (!earth.ready) return;
  earth.paused = true; // stop auto-rotation while focusing on searched area
  earth.goalRotY = -((lng + 90) * Math.PI / 180);
  earth.goalRotX = Math.max(-1.1, Math.min(1.1, lat * Math.PI / 180));
  earth.targetZ = Math.max(1.55, Math.min(4.2, zoomZ));
  earth.velX = earth.velY = 0;
}

/* --- Home Page Simple "Where to Where" Quick Search --- */
let hqsFromPlace = null, hqsToPlace = null;

function bindQuickSearchBox(inputSel, resSel, onPick) {
  const inp = $(inputSel), box = $(resSel);
  let tm = null, list = [];
  inp.addEventListener('input', () => {
    clearTimeout(tm);
    const q = inp.value.trim();
    if (q.length < 2) { box.hidden = true; return; }
    tm = setTimeout(async () => {
      box.hidden = false;
      box.innerHTML = `<div class="foot"><span class="spin">⏳</span> ${T('搜尋中…', 'Searching…')}</div>`;
      const c = { lat: 35, lng: 135 };
      let resList = [];
      if (googleSearchOn()) { try { resList = await googleSuggest(q, c); } catch {} }
      if (!resList.length) {
        const [ag, wk, no] = await Promise.all([arcgisSearch(q, c).catch(() => []), wikiGeoSearch(q).catch(() => []), nominatimSearch(q).catch(() => [])]);
        resList = mergeFree(ag, wk, no, []).slice(0, 6);
      }
      list = resList.slice(0, 6);
      if (!list.length) { box.innerHTML = `<div class="foot">${T('搵唔到結果', 'No results')}</div>`; return; }
      box.innerHTML = list.map((r, i) => `<div data-qi="${i}" class="r"><span class="ic">${r.icon || '📍'}</span><span class="nm">${esc(r.name)}<small>${esc(r.detail || '')}</small></span></div>`).join('');
    }, 300);
  });
  box.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('click', async e => {
    const d = e.target.closest('[data-qi]');
    if (!d) return;
    const r = list[+d.dataset.qi];
    if (!r) return;
    if (r.src === 'google' && r.lat == null) {
      try {
        const p = await gFetch(`places/v1/places/${encodeURIComponent(r.placeId)}?languageCode=${apiLang()}`, { fieldMask: 'displayName,formattedAddress,location,googleMapsUri' });
        r.lat = p.location.latitude; r.lng = p.location.longitude;
        r.name = p.displayName?.text || r.name; r.detail = p.formattedAddress || r.detail; r.gUri = p.googleMapsUri;
      } catch { return; }
    }
    inp.value = r.name;
    box.hidden = true;
    onPick(r);
  });
  document.addEventListener('click', e => { if (!e.target.closest('.hqs-field')) box.hidden = true; });
}

bindQuickSearchBox('#hqsFrom', '#hqsFromRes', r => { hqsFromPlace = r; focusEarthOn(r.lat, r.lng); });
bindQuickSearchBox('#hqsTo', '#hqsToRes', r => { hqsToPlace = r; focusEarthOn(r.lat, r.lng); });

$('#btnHqsGo').addEventListener('click', async () => {
  const out = $('#hqsResult');
  const qFrom = $('#hqsFrom').value.trim(), qTo = $('#hqsTo').value.trim();
  if (!qFrom || !qTo) { out.hidden = false; out.innerHTML = T('請輸入起點同目的地', 'Please enter both origin and destination'); return; }
  out.hidden = false;
  out.innerHTML = `<span class="spin">⏳</span> ${T('計算中…', 'Calculating…')}`;

  const resolveOne = async (q, cached) => {
    if (cached && cached.name === q && cached.lat != null) return cached;
    const [ag, wk, no] = await Promise.all([arcgisSearch(q, { lat: 35, lng: 135 }).catch(() => []), wikiGeoSearch(q).catch(() => []), nominatimSearch(q).catch(() => [])]);
    return mergeFree(ag, wk, no, [])[0] || null;
  };
  const [a, b] = await Promise.all([resolveOne(qFrom, hqsFromPlace), resolveOne(qTo, hqsToPlace)]);
  if (!a || !b) { out.innerHTML = T('⚠ 搵唔到其中一個地點，請從下拉列表揀選', '⚠ Could not find one of the places; please pick from suggestions'); return; }
  hqsFromPlace = a; hqsToPlace = b;

  // Show glowing arc + 3D START / END labels on 3D Earth!
  refreshEarthMarkers();
  add3DLabelPin(a.lat, a.lng, 'START', a.name, '#10b981');
  add3DLabelPin(b.lat, b.lng, 'END', b.name, '#f43f5e');
  add3DArc(a.lat, a.lng, b.lat, b.lng, 0xfacc15, true);
  const straightKm = haversineKm(a, b);
  const zoomZ = straightKm < 300 ? 1.85 : (straightKm < 1500 ? 2.2 : (straightKm < 4000 ? 2.65 : 3.2));
  focusEarthOn((a.lat + b.lat) / 2, (a.lng + b.lng) / 2, zoomZ);
  let pills = [];
  if (straightKm > 250) {
    const flMin = Math.max(40, Math.round((straightKm / 800) * 60 + 30));
    pills.push(`✈️ ${fmtDur(flMin)} (${Math.round(straightKm)} km)`);
  } else {
    try {
      const car = await osrmRoute({ mode: 'car', a, b });
      pills.push(`🚗 ${fmtDur(car.min)} (${car.km.toFixed(1)} km)`);
    } catch {
      pills.push(`📏 ${straightKm.toFixed(1)} km`);
    }
    if (straightKm <= 15) {
      try {
        const wk = await osrmRoute({ mode: 'foot', a, b });
        pills.push(`🚶 ${fmtDur(wk.min)}`);
      } catch {}
    }
  }
  out.innerHTML = `
    <div class="hqs-pills">${pills.map(p => `<span class="hqs-pill">${esc(p)}</span>`).join('')}</div>
    <button id="btnHqsPlan" class="primary" style="font-size:12px;padding:5px 10px">${T('🗺 喺規劃頁詳細計劃 →', '🗺 Plan in Trip Planner →')}</button>`;
  $('#btnHqsPlan').addEventListener('click', () => {
    proposalBackup = null;
    $('#proposalBanner').hidden = true;
    const d = newDay();
    d.stops = [
      { id: uid(), name: a.name, lat: +a.lat, lng: +a.lng, stay: 30, travel: { mode: 'car', custom: 30 }, addr: a.detail || '' },
      { id: uid(), name: b.name, lat: +b.lat, lng: +b.lng, stay: 90, travel: { mode: straightKm > 250 ? 'plane' : 'car', custom: 30 }, addr: b.detail || '' },
    ];
    state = { ...defaultState(), name: `${a.name} → ${b.name}`, days: [d], activeDayId: d.id };
    syncCurrentToLibrary(true);
    enterPlanner('day');
  });
});

/* ---------------- Boot ---------------- */
if (state.days.length && !activeDay()) state.activeDayId = state.days[0].id;
if (state.days.some(d => d.stops?.length) && !tripLibrary.some(x => x.id === state.id)) syncCurrentToLibrary(true);
fitPending = true;
render();
openHomePage();
