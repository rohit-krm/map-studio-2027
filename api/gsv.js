// Future Google Street View Static API Proxy
// Set GOOGLE_MAPS_API_KEY in Vercel Environment Variables when ready!
// Right now (no-key mode), this returns 503 cleanly so the app uses Dynamic Zoom + In-Video Clips.

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      configured: false,
      message: 'GOOGLE_MAPS_API_KEY not configured yet. Using no-key Dynamic Zoom + In-Video Clip mode.'
    });
  }

  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const heading = Number(req.query.heading) || 0;
  const pitch = Number(req.query.pitch) || 0;
  const size = '640x640';

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Valid lat and lng required' });
  }

  try {
    const url = `https://maps.googleapis.com/maps/api/streetview?size=${size}&location=${lat},${lng}&heading=${heading}&pitch=${pitch}&fov=90&key=${encodeURIComponent(apiKey)}`;
    const r = await fetch(url);
    if (!r.ok) return res.status(r.status).end();
    res.setHeader('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(Buffer.from(await r.arrayBuffer()));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
