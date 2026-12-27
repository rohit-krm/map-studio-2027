// Region-Aware & Mode-Aware Smart Location Search (Road Places + Railway Stations + Airports)
// Uses instant local hub index + Nominatim OSM (country-filtered) + Photon fallback. Zero API keys needed.

const RAILWAY_STATIONS = [
  // India
  { country: 'IN', code: 'JNU',  name: 'Jaunpur Junction (JNU)',           lat: 25.7618, lng: 82.6996, sub: 'Uttar Pradesh, India' },
  { country: 'IN', code: 'JOP',  name: 'Jaunpur City (JOP)',               lat: 25.7366, lng: 82.6817, sub: 'Uttar Pradesh, India' },
  { country: 'IN', code: 'SHG',  name: 'Shahganj Junction (SHG)',          lat: 26.0512, lng: 82.6865, sub: 'Jaunpur, UP, India' },
  { country: 'IN', code: 'ZBD',  name: 'Zafarabad Junction (ZBD)',         lat: 25.7024, lng: 82.7385, sub: 'Jaunpur, UP, India' },
  { country: 'IN', code: 'BSB',  name: 'Varanasi Junction (BSB)',          lat: 25.3267, lng: 82.9866, sub: 'Uttar Pradesh, India' },
  { country: 'IN', code: 'BSBS', name: 'Banaras Railway Station (BSBS)',   lat: 25.3075, lng: 82.9693, sub: 'Varanasi, UP, India' },
  { country: 'IN', code: 'LTT',  name: 'Lokmanya Tilak Terminus (LTT)',    lat: 19.0703, lng: 72.8918, sub: 'Mumbai, Maharashtra' },
  { country: 'IN', code: 'CSMT', name: 'Mumbai CSMT (CSMT)',               lat: 18.9398, lng: 72.8355, sub: 'Mumbai, Maharashtra' },
  { country: 'IN', code: 'MMCT', name: 'Mumbai Central (MMCT)',            lat: 18.9696, lng: 72.8194, sub: 'Mumbai, Maharashtra' },
  { country: 'IN', code: 'TNA',  name: 'Thane Railway Station (TNA)',      lat: 19.1860, lng: 72.9759, sub: 'Maharashtra, India' },
  { country: 'IN', code: 'NDLS', name: 'New Delhi Railway Station (NDLS)', lat: 28.6429, lng: 77.2191, sub: 'New Delhi, India' },
  { country: 'IN', code: 'ANVT', name: 'Anand Vihar Terminal (ANVT)',      lat: 28.6469, lng: 77.3160, sub: 'New Delhi, India' },
  { country: 'IN', code: 'LKO',  name: 'Lucknow Charbagh (LKO)',           lat: 26.8318, lng: 80.9191, sub: 'Uttar Pradesh, India' },
  { country: 'IN', code: 'PRYJ', name: 'Prayagraj Junction (PRYJ)',        lat: 25.4448, lng: 81.8256, sub: 'Uttar Pradesh, India' },
  { country: 'IN', code: 'CNB',  name: 'Kanpur Central (CNB)',             lat: 26.4539, lng: 80.3510, sub: 'Uttar Pradesh, India' },
  { country: 'IN', code: 'GKP',  name: 'Gorakhpur Junction (GKP)',         lat: 26.7606, lng: 83.3816, sub: 'Uttar Pradesh, India' },
  { country: 'IN', code: 'DDU',  name: 'Pt. DD Upadhyaya Jn (DDU)',        lat: 25.2804, lng: 83.1202, sub: 'Mughalsarai, UP' },
  { country: 'IN', code: 'PNBE', name: 'Patna Junction (PNBE)',            lat: 25.6033, lng: 85.1376, sub: 'Bihar, India' },
  { country: 'IN', code: 'HWH',  name: 'Howrah Junction (HWH)',            lat: 22.5839, lng: 88.3426, sub: 'Kolkata, West Bengal' },
  { country: 'IN', code: 'SBC',  name: 'KSR Bengaluru (SBC)',              lat: 12.9781, lng: 77.5697, sub: 'Karnataka, India' },
  { country: 'IN', code: 'MAS',  name: 'MGR Chennai Central (MAS)',        lat: 13.0827, lng: 80.2755, sub: 'Tamil Nadu, India' },
  { country: 'IN', code: 'ADI',  name: 'Ahmedabad Junction (ADI)',         lat: 23.0268, lng: 72.6012, sub: 'Gujarat, India' },
  { country: 'IN', code: 'JP',   name: 'Jaipur Junction (JP)',             lat: 26.9196, lng: 75.7878, sub: 'Rajasthan, India' },
  { country: 'IN', code: 'JAT',  name: 'Jammu Tawi (JAT)',                 lat: 32.7061, lng: 74.8808, sub: 'Jammu & Kashmir' },
  { country: 'IN', code: 'AYC',  name: 'Ayodhya Cantt (AYC)',              lat: 26.7745, lng: 82.1380, sub: 'Uttar Pradesh, India' },
  // USA
  { country: 'US', code: 'NYP',  name: 'New York Penn Station (NYP)',      lat: 40.7506, lng: -73.9935, sub: 'New York, USA' },
  { country: 'US', code: 'BOS',  name: 'Boston South Station (BOS)',       lat: 42.3519, lng: -71.0552, sub: 'Massachusetts, USA' },
  { country: 'US', code: 'WAS',  name: 'Washington Union Station (WAS)',   lat: 38.8971, lng: -77.0064, sub: 'Washington DC, USA' },
  { country: 'US', code: 'CHI',  name: 'Chicago Union Station (CHI)',      lat: 41.8786, lng: -87.6403, sub: 'Illinois, USA' },
  { country: 'US', code: 'LAX',  name: 'Los Angeles Union Station (LAX)',  lat: 34.0562, lng: -118.2365, sub: 'California, USA' },
  // UK
  { country: 'GB', code: 'STP',  name: 'London St Pancras Intl',           lat: 51.5319, lng: -0.1263, sub: 'London, UK' },
  { country: 'GB', code: 'MAN',  name: 'Manchester Piccadilly',            lat: 53.4774, lng: -2.2309, sub: 'Manchester, UK' },
  { country: 'GB', code: 'EDB',  name: 'Edinburgh Waverley',               lat: 55.9520, lng: -3.1899, sub: 'Scotland, UK' }
];

const AIRPORTS = [
  // India
  { country: 'IN', code: 'DEL', name: 'Indira Gandhi Intl Airport (DEL)',   lat: 28.5562, lng: 77.1000, sub: 'New Delhi, India' },
  { country: 'IN', code: 'BOM', name: 'Chhatrapati Shivaji Intl (BOM)',     lat: 19.0896, lng: 72.8656, sub: 'Mumbai, India' },
  { country: 'IN', code: 'VNS', name: 'Lal Bahadur Shastri Airport (VNS)',  lat: 25.4524, lng: 82.8593, sub: 'Varanasi, India' },
  { country: 'IN', code: 'LKO', name: 'Chaudhary Charan Singh Intl (LKO)',  lat: 26.7606, lng: 80.8893, sub: 'Lucknow, India' },
  { country: 'IN', code: 'BLR', name: 'Kempegowda Intl Airport (BLR)',      lat: 13.1986, lng: 77.7066, sub: 'Bengaluru, India' },
  { country: 'IN', code: 'HYD', name: 'Rajiv Gandhi Intl Airport (HYD)',    lat: 17.2403, lng: 78.4294, sub: 'Hyderabad, India' },
  { country: 'IN', code: 'MAA', name: 'Chennai Intl Airport (MAA)',         lat: 12.9941, lng: 80.1709, sub: 'Chennai, India' },
  { country: 'IN', code: 'CCU', name: 'Netaji Subhas Chandra Bose (CCU)',   lat: 22.6520, lng: 88.4463, sub: 'Kolkata, India' },
  { country: 'IN', code: 'AYJ', name: 'Maharishi Valmiki Intl (AYJ)',       lat: 26.7495, lng: 82.1506, sub: 'Ayodhya, India' },
  { country: 'IN', code: 'IXD', name: 'Prayagraj Airport (IXD)',            lat: 25.4401, lng: 81.7339, sub: 'Prayagraj, India' },
  // USA
  { country: 'US', code: 'JFK', name: 'John F. Kennedy Intl (JFK)',         lat: 40.6413, lng: -73.7781, sub: 'New York, USA' },
  { country: 'US', code: 'LAX', name: 'Los Angeles Intl Airport (LAX)',     lat: 33.9416, lng: -118.4085, sub: 'California, USA' },
  { country: 'US', code: 'ORD', name: "O'Hare Intl Airport (ORD)",          lat: 41.9742, lng: -87.9073, sub: 'Chicago, USA' },
  { country: 'US', code: 'BOS', name: 'Boston Logan Intl Airport (BOS)',    lat: 42.3656, lng: -71.0096, sub: 'Boston, USA' },
  { country: 'US', code: 'SFO', name: 'San Francisco Intl (SFO)',           lat: 37.6213, lng: -122.3790, sub: 'California, USA' },
  { country: 'US', code: 'MIA', name: 'Miami International Airport (MIA)',  lat: 25.7959, lng: -80.2870, sub: 'Florida, USA' },
  // UK & Global
  { country: 'GB', code: 'LHR', name: 'London Heathrow Airport (LHR)',      lat: 51.4700, lng: -0.4543, sub: 'London, UK' },
  { country: 'GB', code: 'LGW', name: 'London Gatwick Airport (LGW)',       lat: 51.1537, lng: -0.1821, sub: 'London, UK' },
  { country: 'AE', code: 'DXB', name: 'Dubai Intl Airport (DXB)',           lat: 25.2532, lng: 55.3657, sub: 'Dubai, UAE' },
  { country: 'SG', code: 'SIN', name: 'Singapore Changi Airport (SIN)',     lat: 1.3644,  lng: 103.9915, sub: 'Singapore' },
  { country: 'FR', code: 'CDG', name: 'Paris Charles de Gaulle (CDG)',      lat: 49.0097, lng: 2.5479, sub: 'Paris, France' },
  { country: 'JP', code: 'HND', name: 'Tokyo Haneda Airport (HND)',         lat: 35.5494, lng: 139.7798, sub: 'Tokyo, Japan' }
];

const POPULAR_PLACES = [
  // India (instant road suggestions while Nominatim loads)
  { country: 'IN', name: 'जौनपुर शाही पुल (Jaunpur Shahi Bridge)', lat: 25.74944, lng: 82.68494, sub: 'Jaunpur, UP, India' },
  { country: 'IN', name: 'Jaunpur, Uttar Pradesh',                  lat: 25.7464,  lng: 82.6837,  sub: 'Uttar Pradesh, India' },
  { country: 'IN', name: 'Gujar Tal, Jaunpur',                      lat: 25.96654, lng: 82.65333, sub: 'Jaunpur, UP, India' },
  { country: 'IN', name: 'Badlapur, Jaunpur',                       lat: 25.8891,  lng: 82.4494,  sub: 'Jaunpur, UP, India' },
  { country: 'IN', name: 'Machhlishahr, Jaunpur',                   lat: 25.6852,  lng: 82.4167,  sub: 'Jaunpur, UP, India' },
  { country: 'IN', name: 'Mariyahu, Jaunpur',                       lat: 25.6085,  lng: 82.6122,  sub: 'Jaunpur, UP, India' },
  { country: 'IN', name: 'Shahganj, Jaunpur',                       lat: 26.0545,  lng: 82.6857,  sub: 'Jaunpur, UP, India' },
  { country: 'IN', name: 'Varanasi (Kashi)',                        lat: 25.3176,  lng: 82.9739,  sub: 'Uttar Pradesh, India' },
  { country: 'IN', name: 'Lucknow, Uttar Pradesh',                  lat: 26.8467,  lng: 80.9462,  sub: 'Uttar Pradesh, India' },
  { country: 'IN', name: 'Prayagraj (Sangam)',                      lat: 25.4358,  lng: 81.8463,  sub: 'Uttar Pradesh, India' },
  { country: 'IN', name: 'Ayodhya Ram Mandir',                      lat: 26.7956,  lng: 82.1944,  sub: 'Ayodhya, UP, India' },
  { country: 'IN', name: 'New Delhi (India Gate)',                  lat: 28.6129,  lng: 77.2295,  sub: 'Delhi, India' },
  { country: 'IN', name: 'Mumbai (Gateway of India)',               lat: 18.9220,  lng: 72.8347,  sub: 'Maharashtra, India' },
  { country: 'IN', name: 'Bengaluru, Karnataka',                    lat: 12.9716,  lng: 77.5946,  sub: 'Karnataka, India' },
  // USA
  { country: 'US', name: 'New York City (Times Square)',            lat: 40.7580,  lng: -73.9855, sub: 'New York, USA' },
  { country: 'US', name: 'Boston, Massachusetts',                   lat: 42.3601,  lng: -71.0589, sub: 'Massachusetts, USA' },
  { country: 'US', name: 'Washington, D.C.',                        lat: 38.9072,  lng: -77.0369, sub: 'District of Columbia, USA' },
  { country: 'US', name: 'Chicago, Illinois',                       lat: 41.8781,  lng: -87.6298, sub: 'Illinois, USA' },
  { country: 'US', name: 'Los Angeles, California',                 lat: 34.0522,  lng: -118.2437, sub: 'California, USA' },
  { country: 'US', name: 'San Francisco, California',               lat: 37.7749,  lng: -122.4194, sub: 'California, USA' },
  // UK
  { country: 'GB', name: 'London, United Kingdom',                  lat: 51.5072,  lng: -0.1276,  sub: 'England, UK' },
  { country: 'GB', name: 'Manchester, United Kingdom',              lat: 53.4808,  lng: -2.2426,  sub: 'England, UK' }
];

function getRegionCountryCode(region) {
  if (region === 'india_hi' || region === 'india_en') return 'IN';
  if (region === 'us_en') return 'US';
  if (region === 'uk_en') return 'GB';
  return null; // Global
}

function isStationFeature(p) {
  const k = (p.osm_key || p.class || '').toLowerCase();
  const v = (p.osm_value || p.type || '').toLowerCase();
  const nm = (p.name || p.display_name || '').toLowerCase();
  if (k === 'railway' && (v === 'station' || v === 'halt' || v === 'stop')) return true;
  if (/\b(station|junction|jn|terminus|terminal|halt|cantt)\b/i.test(nm) && !/bus|metro|police|fire|petrol|gas|power/i.test(nm)) return true;
  return false;
}

function isAirportFeature(p) {
  const k = (p.osm_key || p.class || '').toLowerCase();
  const v = (p.osm_value || p.type || '').toLowerCase();
  const nm = (p.name || p.display_name || '').toLowerCase();
  if (k === 'aeroway' && (v === 'aerodrome' || v === 'terminal')) return true;
  if (/\b(airport|intl|international airport|aerodrome)\b/i.test(nm)) return true;
  return false;
}

export function attachSmartSearch({ inputEl, listEl, getMode, getRegion, onSelect }) {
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
    items.slice(0, 7).forEach((it) => {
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
    if (/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(q)) {
      hide();
      return;
    }

    const mode = getMode();
    const region = typeof getRegion === 'function' ? getRegion() : 'india_hi';
    const cc = getRegionCountryCode(region); // 'IN' | 'US' | 'GB' | null
    const qLow = q.toLowerCase();
    const mySeq = ++reqSeq;
    const icon = mode === 'train' ? '🚆' : (mode === 'flight' ? '✈️' : '📍');

    // 1. Instant local match filtered strictly by region (when India/US/UK selected)
    let localPool = mode === 'train' ? RAILWAY_STATIONS : (mode === 'flight' ? AIRPORTS : POPULAR_PLACES);
    if (cc) localPool = localPool.filter((x) => x.country === cc);

    const local = localPool.filter((s) =>
      (s.code && s.code.toLowerCase().includes(qLow)) ||
      s.name.toLowerCase().includes(qLow) ||
      (s.sub && s.sub.toLowerCase().includes(qLow))
    );
    if (local.length) renderItems(local, icon);

    // 2. Primary Live Online Search: OpenStreetMap Nominatim (has ALL villages, bazaars, towns & countrycodes filter!)
    let online = [];
    try {
      const suffix = mode === 'train' ? ' railway station' : (mode === 'flight' ? ' airport' : '');
      const ccParam = cc ? `&countrycodes=${cc.toLowerCase()}` : '';
      const langParam = region === 'india_hi' ? 'hi,en' : 'en';
      const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=8${ccParam}&accept-language=${langParam}&q=${encodeURIComponent(q + suffix)}`;
      const res = await fetch(nomUrl);
      if (res.ok && mySeq === reqSeq) {
        const data = await res.json();
        if (Array.isArray(data)) {
          online = data
            .filter((d) => {
              if (mode === 'train') return isStationFeature(d);
              if (mode === 'flight') return isAirportFeature(d);
              return true;
            })
            .map((d) => {
              const parts = String(d.display_name || '').split(',').map((s) => s.trim());
              const name = d.name || parts[0] || q;
              const sub = parts.slice(1, 4).join(', ');
              return { name, lat: Number(d.lat), lng: Number(d.lon), sub };
            })
            .filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lng));
        }
      }
    } catch {}

    if (mySeq !== reqSeq) return;

    // 3. Secondary Fallback: Photon API if Nominatim returned < 2 results
    if (online.length < 2) {
      try {
        const suffix = mode === 'train' ? ' railway station' : (mode === 'flight' ? ' airport' : '');
        const phUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(q + suffix)}&limit=8`;
        const res = await fetch(phUrl);
        if (res.ok && mySeq === reqSeq) {
          const data = await res.json();
          const phItems = (data.features || [])
            .filter((f) => {
              const p = f.properties || {};
              if (cc && p.countrycode && p.countrycode.toUpperCase() !== cc) return false;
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
          online = online.concat(phItems);
        }
      } catch {}
    }

    if (mySeq !== reqSeq) return;

    const merged = [...local];
    const seen = new Set(local.map((x) => x.name.toLowerCase()));
    online.forEach((o) => {
      const k = o.name.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        merged.push(o);
      }
    });

    if (merged.length > 0) {
      renderItems(merged, icon);
    } else if (mode === 'train') {
      renderEmpty('🚫 यहाँ कोई Railway Station नहीं मिला — नीचे Exact Lat, Lng डालकर कहीं से भी पटरी बना सकते हैं।');
    } else if (mode === 'flight') {
      renderEmpty('🚫 यहाँ कोई Airport नहीं मिला — नज़दीकी शहर लिखें या नीचे Exact Lat, Lng डालें।');
    } else {
      renderEmpty('कोई लोकेशन नहीं मिली — दूसरा नाम लिखें या नीचे Exact Lat, Lng डालें।');
    }
  }

  inputEl.addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => doSearch(e.target.value), 240);
  });
  inputEl.addEventListener('focus', () => {
    if (inputEl.value.trim().length >= 2) doSearch(inputEl.value);
  });
  inputEl.addEventListener('blur', () => { setTimeout(hide, 220); });
}
