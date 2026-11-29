export default async function handler(req, res) {
  const instaboxUrl = (process.env.INSTABOX_RENDER_URL || '').replace(/\/+$/, '');
  const apiKey = process.env.INSTABOX_API_KEY || '';
  const action = String(req.query?.action || '');

  if (!instaboxUrl) {
    res.status(200).json({ available: false, reason: 'INSTABOX_RENDER_URL not configured' });
    return;
  }

  try {
    if (action === 'capabilities' && req.method === 'GET') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const healthRes = await fetch(`${instaboxUrl}/api/health`, {
          signal: controller.signal,
        });
        if (!healthRes.ok) {
          res.status(200).json({ available: false });
          return;
        }
        const data = await healthRes.json();
        res.status(200).json({
          available: Boolean(data?.serverRender),
          directOrigin: instaboxUrl,
          maxClipDurationSec: data?.maxClipDurationSec ?? 180,
          maxUploadBytes: data?.maxUploadBytes ?? 150 * 1024 * 1024,
        });
      } finally {
        clearTimeout(timer);
      }
      return;
    }

    if (action === 'create' && req.method === 'POST') {
      const fwdIp = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      const upstream = await fetch(`${instaboxUrl}/api/render/jobs`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { 'X-InstaBox-Secret': apiKey } : {}),
          ...(fwdIp ? { 'X-Forwarded-For': fwdIp } : {}),
        },
        body: JSON.stringify(req.body ?? {}),
      });
      const data = await upstream.json().catch(() => ({ error: 'Invalid response from InstaBox' }));
      if (!upstream.ok) {
        res.status(upstream.status).json(data);
        return;
      }
      res.status(201).json({
        ...data,
        directOrigin: instaboxUrl,
      });
      return;
    }

    res.status(400).json({ error: 'Unsupported action' });
  } catch (err) {
    res.status(502).json({
      available: false,
      error: err instanceof Error ? err.message : 'InstaBox unreachable',
    });
  }
}
