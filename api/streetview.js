export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    if (req.query.img) {
      const parsed = new URL(String(req.query.img));
      const allowed = /(^|\.)(openstreetcam\.org|kartaview\.org|cloudfront\.net)$/i.test(parsed.hostname);
      if (!allowed || parsed.protocol !== 'https:') return res.status(403).end();
      const imgRes = await fetch(parsed.toString());
      if (!imgRes.ok) return res.status(imgRes.status).end();
      res.setHeader('Content-Type', imgRes.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.status(200).send(Buffer.from(await imgRes.arrayBuffer()));
    }

    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radius = Math.min(200, Math.max(30, Number(req.query.radius) || 80));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return res.status(400).json({ photos: [] });
    }

    const url = `https://api.openstreetcam.org/2.0/photo/?lat=${lat}&lng=${lng}&radius=${radius}&ipp=10`;
    const r = await fetch(url, { headers: { 'User-Agent': 'MapStudioSimple/1.0' } });
    if (!r.ok) return res.status(200).json({ photos: [] });
    const json = await r.json();
    const list = json?.result?.data || json?.osv?.list || [];
    const photos = (Array.isArray(list) ? list : []).map((p) => {
      const u = p.fileurlProc || p.fileurlLTh || p.fileurlTh || p.th_name || '';
      return {
        id: String(p.id || ''),
        lat: Number(p.lat),
        lng: Number(p.lng),
        shotDate: p.shot_date || '',
        url: u.startsWith('http') ? u : ''
      };
    }).filter((p) => p.url && Number.isFinite(p.lat) && Number.isFinite(p.lng));

    return res.status(200).json({ photos });
  } catch {
    return res.status(200).json({ photos: [] });
  }
}
