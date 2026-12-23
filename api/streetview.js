export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  return res.status(200).json({ ok: true, note: 'Step 1 uses direct Google Street View opener without API key.' });
}
