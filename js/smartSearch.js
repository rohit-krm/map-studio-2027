// Mode-Aware Smart Location Autocomplete (Strict Railway Stations, Airports, Places)
// Zero API key needed — combines instant built-in hub database + live Photon search.

const RAILWAY_STATIONS = [
  { code: 'JNU',  name: 'Jaunpur Junction (JNU)',           lat: 25.7618, lng: 82.6996, sub: 'Uttar Pradesh, India' },
  { code: 'JOP',  name: 'Jaunpur City (JOP)',               lat: 25.7366, lng: 82.6817, sub: 'Uttar Pradesh, India' },
  { code: 'SHG',  name: 'Shahganj Junction (SHG)',          lat: 26.0512, lng: 82.6865, sub: 'Jaunpur, UP, India' },
  { code: 'ZBD',  name: 'Zafarabad Junction (ZBD)',         lat: 25.7024, lng: 82.7385, sub: 'Jaunpur, UP, India' },
  { code: 'BSB',  name: 'Varanasi Junction (BSB)',          lat: 25.3267, lng: 82.9866, sub: 'Uttar Pradesh, India' },
  { code: 'BSBS', name: 'Banaras Railway Station (BSBS)',   lat: 25.3075, lng: 82.9693, sub: 'Varanasi, UP, India' },
  { code: 'LTT',  name: 'Lokmanya Tilak Terminus (LTT)',    lat: 19.0703, lng: 72.8918, sub: 'Mumbai, Maharashtra' },
  { code: 'CSMT', name: 'Mumbai CSMT (CSMT)',               lat: 18.9398, lng: 72.8355, sub: 'Mumbai, Maharashtra' },
  { code: 'MMCT', name: 'Mumbai Central (MMCT)',            lat: 18.9696, lng: 72.8194, sub: 'Mumbai, Maharashtra' },
  { code: 'TNA',  name: 'Thane Railway Station (TNA)',      lat: 19.1860, lng: 72.9759, sub: 'Maharashtra, India' },
  { code: 'NDLS', name: 'New Delhi Railway Station (NDLS)', lat: 28.6429, lng: 77.2191, sub: 'New Delhi, India' },
  { code: 'ANVT', name: 'Anand Vihar Terminal (ANVT)',      lat: 28.6469, lng: 77.3160, sub: 'New Delhi, India' },
  { code: 'LKO',  name: 'Lucknow Charbagh (LKO)',           lat: 26.8318, lng: 80.9191, sub: 'Uttar Pradesh, India' },
  { code: 'PRYJ', name: 'Prayagraj Junction (PRYJ)',        lat: 25.4448, lng: 81.8256, sub: 'Uttar Pradesh, India' },
  { code: 'CNB',  name: 'Kanpur Central (CNB)',             lat: 26.4539, lng: 80.3510, sub: 'Uttar Pradesh, India' },
  { code: 'GKP',  name: 'Gorakhpur Junction (GKP)',         lat: 26.7606, lng: 83.3816, sub: 'Uttar Pradesh, India' },
  { code: 'DDU',  name: 'Pt. DD Upadhyaya Jn (DDU)',        lat: 25.2804, lng: 83.1202, sub: 'Mughalsarai, UP' },
  { code: 'PNBE', name: 'Patna Junction (PNBE)',            lat: 25.6033, lng: 85.1376, sub: 'Bihar, India' },
  { code: 'HWH',  name: 'Howrah Junction (HWH)',            lat: 22.5839, lng: 88.3426, sub: 'Kolkata, West Bengal' },
  { code: 'SBC',  name: 'KSR Bengaluru (SBC)',              lat: 12.9781, lng: 77.5697, sub: 'Karnataka, India' },
  { code: 'MAS',  name: 'MGR Chennai Central (MAS)',        lat: 13.0827, lng: 80.2755, sub: 'Tamil Nadu, India' },
  { code: 'ADI',  name: 'Ahmedabad Junction (ADI)',         lat: 23.0268, lng: 72.6012, sub: 'Gujarat, India' },
  { code: 'JP',   name: 'Jaipur Junction (JP)',             lat: 26.9196, lng: 75.7878, sub: 'Rajasthan, India' },
  { code: 'JAT',  name: 'Jammu Tawi (JAT)',                 lat: 32.7061, lng: 74.8808, sub: 'Jammu & Kashmir' },
  { code: 'AYC',  name: 'Ayodhya Cantt (AYC)',              lat: 26.7745, lng: 82.1380, sub: 'Uttar Pradesh, India' },
  { code: 'NYP',  name: 'New York Penn Station (NYP)',      lat: 40.7506, lng: -73.9935, sub: 'New York, USA' },
  { code: 'BOS',  name: 'Boston South Station (BOS)',       lat: 42.3519, lng: -71.0552, sub: 'Massachusetts, USA' },
  { code: 'WAS',  name: 'Washington Union Station (WAS)',   lat: 38.8971, lng: -77.0064, sub: 'Washington DC, USA' },
  { code: 'CHI',  name: 'Chicago Union Station (CHI)',      lat: 41.8786, lng: -87.6403, sub: 'Illinois, USA' },
  { code: 'LON',  name: 'London St Pancras Intl',           lat: 51.5319, lng: -0.1263, sub: 'London, UK' }
];

const AIRPORTS = [
  { code: 'DEL', name: 'Indira Gandhi Intl Airport (DEL)',   lat: 28.5562, lng: 77.1000, sub: 'New Delhi, India' },
  { code: 'BOM', name: 'Chhatrapati Shivaji Intl (BOM)',     lat: 19.0896, lng: 72.8656, sub: 'Mumbai, India' },
  { code: 'VNS', name: 'Lal Bahadur Shastri Airport (VNS)',  lat: 25.4524, lng: 82.8593, sub: 'Varanasi, India' },
  { code: 'LKO', name: 'Chaudhary Charan Singh Intl (LKO)',  lat: 26.7606, lng: 80.8893, sub: 'Lucknow, India' },
  { code: 'BLR', name: 'Kempegowda Intl Airport (BLR)',      lat: 13.1986, lng: 77.7066, sub: 'Bengaluru, India' },
  { code: 'HYD', name: 'Rajiv Gandhi Intl Airport (HYD)',    lat: 17.2403, lng: 78.4294, sub: 'Hyderabad, India' },
  { code: 'MAA', name: 'Chennai Intl Airport (MAA)',         lat: 12.9941, lng: 80.1709, sub: 'Chennai, India' },
  { code: 'CCU', name: 'Netaji Subhas Chandra Bose (CCU)',   lat: 22.6520, lng: 88.4463, sub: 'Kolkata, India' },
  { code: 'AYJ', name: 'Maharishi Valmiki Intl (AYJ)',       lat: 26.7495, lng: 82.1506, sub: 'Ayodhya, India' },
  { code: 'JFK', name: 'John F. Kennedy Intl (JFK)',         lat: 40.6413, lng: -73.7781, sub: 'New York, USA' },
  { code: 'LAX', name: 'Los Angeles Intl Airport (LAX)',     lat: 33.9416, lng: -118.4085, sub: 'California, USA' },
  { code: 'ORD', name: "O'Hare Intl Airport (ORD)",          lat: 41.9742, lng: -87.9073, sub: 'Chicago, USA' },
  { code: 'BOS', name: 'Boston Logan Intl Airport (BOS)',    lat: 42.3656, lng: -71.0096, sub: 'Boston, USA' },
  { code: 'SFO', name: 'San Francisco Intl (SFO)',           lat: 37.6213, lng: -122.3790, sub: 'California, USA' },
  { code: 'LHR', name: 'London Heathrow Airport (LHR)',      lat: 51.4700, lng: -0.4543, sub: 'London, UK' },
  { code: 'DXB', name: 'Dubai Intl Airport (DXB)',           lat: 25.2532, lng: 55.3657, sub: 'Dubai, UAE' },
  { code: 'SIN', name: 'Singapore Changi Airport (SIN)',     lat: 1.3644,  lng: 103.9915, sub: 'Singapore' },
  { code: 'CDG', name: 'Paris Charles de Gaulle (CDG)',      lat: 49.0097, lng: 2.5479, sub: 'Paris, France' },
  { code: 'HND', name: 'Tokyo Haneda Airport (HND)',         lat: 35.5494, lng: 139.7798, sub: 'Tokyo, Japan' }
];

function isStationFeature(p) {
  const k = (p.osm_key || '').toLowerCase();
  const v = (p.osm_value || '').toLowerCase();
  const nm = (p.name || '').toLowerCase();
  if (k === 'railway' && (v === 'station' || v === 'halt' || v === 'stop')) return true;
  if (/\b(station|junction|jn|terminus|terminal|halt|cantt)\b/i.test(nm) && !/bus|metro|police|fire|petrol|gas|power/i.test(nm)) return true;
  return false;
}

function isAirportFeature(p) {
  const k = (p.osm_key || '').toLowerCase();
  const v = (p.osm_value || '').toLowerCase();
  const nm = (p.name || '').toLowerCase();
  if (k === 'aeroway' && (v === 'aerodrome' || v === 'terminal')) return true;
  if (/\b(airport|intl|international airport|aerodrome)\b/i.test(nm)) return true;
  return false;
}

export function attachSmartSearch({ inputEl, listEl, getMode, onSelect }) {
  if (!inputEl || !listEl) return;
  let timer = null;
  let reqSeq = 0;

  function hide() { listEl.classList.add('hidden'); listEl.innerHTML = ''; }

  function renderEmpty(msg) {
    listEl.innerHTML = `<div class="smart-empty">${msg}</div>`;
    listEl.classList.remove('hidden');
  }

  function renderItems(items, icon) {
    if (!items.length) { hide(); return; }
    listEl.innerHTML = '';
    items.slice(0, 6).forEach((it) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'smart-opt';
      btn.innerHTML = `<span class="smart-ico">${icon}</span><span class="smart-txt"><strong>${it.name}</strong><small>${it.sub || ''}</small></span>`;
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        onSelect(it);
        hide();
      });
      listEl.appendChild(btn);
    });
    listEl.classList.remove('hidden');
  }

  async function doSearch(raw) {
    const q = raw.trim();
    if (q.length < 2) { hide(); return; }
    // If user typed/pasted raw coordinates directly, hide dropdown so they can use coords immediately!
    if (/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(q)) {
      hide();
      return;
    }

    const mode = getMode();
    const qLow = q.toLowerCase();
    const mySeq = ++reqSeq;
    const icon = mode === 'train' ? '🚆' : (mode === 'flight' ? '✈️' : '📍');

    // 1. Instant local match for Train Stations or Airports
    let local = [];
    if (mode === 'train') {
      local = RAILWAY_STATIONS.filter((s) =>
        s.code.toLowerCase().includes(qLow) ||
        s.name.toLowerCase().includes(qLow) ||
        s.sub.toLowerCase().includes(qLow)
      );
      if (local.length) renderItems(local, '🚆');
    } else if (mode === 'flight') {
      local = AIRPORTS.filter((a) =>
        a.code.toLowerCase().includes(qLow) ||
        a.name.toLowerCase().includes(qLow) ||
        a.sub.toLowerCase().includes(qLow)
      );
      if (local.length) renderItems(local, '✈️');
    }

    // 2. Live online search (Photon API) with STRICT mode filtering
    try {
      const suffix = mode === 'train' ? ' railway station' : (mode === 'flight' ? ' airport' : '');
      const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q + suffix)}&limit=10`;
      const res = await fetch(url);
      if (!res.ok || mySeq !== reqSeq) return;
      const data = await res.json();
      const feats = data.features || [];

      const online = feats
        .filter((f) => {
          const p = f.properties || {};
          if (mode === 'train') return isStationFeature(p);
          if (mode === 'flight') return isAirportFeature(p);
          return true;
        })
        .map((f) => {
          const p = f.properties || {};
          const c = f.geometry?.coordinates || [];
          const name = p.name || p.city || p.street || q;
          const sub = [p.city, p.state, p.country].filter(Boolean).join(', ');
          return { name, lat: Number(c[1]), lng: Number(c[0]), sub };
        })
        .filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lng));

      const merged = [...local];
      const seen = new Set(local.map((x) => x.name.toLowerCase()));
      online.forEach((o) => {
        if (!seen.has(o.name.toLowerCase())) {
          seen.add(o.name.toLowerCase());
          merged.push(o);
        }
      });

      if (merged.length > 0) {
        renderItems(merged, icon);
      } else if (mode === 'train') {
        renderEmpty('🚫 यहाँ कोई Railway Station नहीं मिला — नीचे lat, lng डालकर कहीं से भी पटरी बना सकते हैं।');
      } else if (mode === 'flight') {
        renderEmpty('🚫 यहाँ कोई Airport नहीं मिला — नज़दीकी शहर लिखें या नीचे lat, lng डालें।');
      } else {
        renderEmpty('कोई लोकेशन नहीं मिली — दूसरा नाम या lat, lng डालें।');
      }
    } catch {
      if (!local.length && mode === 'train') {
        renderEmpty('कोई station नहीं मिला — नीचे lat, lng डाल सकते हैं।');
      }
    }
  }

  inputEl.addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => doSearch(e.target.value), 200);
  });
  inputEl.addEventListener('focus', () => {
    if (inputEl.value.trim().length >= 2) doSearch(inputEl.value);
  });
  inputEl.addEventListener('blur', () => { setTimeout(hide, 200); });
}
