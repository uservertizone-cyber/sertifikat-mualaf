import { proxyAppsScriptGet } from '../../server/sheetsProxy';

interface ServerlessReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  setHeader: (name: string, value: string) => void;
  send: (body: string) => void;
  json: (body: unknown) => void;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const rawUrl = req.query?.url;
    const targetUrl = Array.isArray(rawUrl) ? rawUrl[0] ?? '' : rawUrl ?? '';
    const proxied = await proxyAppsScriptGet(targetUrl);
    res.setHeader('Content-Type', proxied.contentType);
    res.status(proxied.status).send(proxied.body);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal membaca data dari Apps Script Web App.';
    res.status(502).json({ error: message });
  }
}
