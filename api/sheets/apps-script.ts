import { proxyAppsScriptGet, proxyAppsScriptPost } from '../../server/sheetsProxy';

interface ServerlessReq {
  method?: string;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  setHeader: (name: string, value: string) => void;
  send: (body: string) => void;
  json: (body: unknown) => void;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method === 'GET') {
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
    return;
  }

  if (req.method === 'POST') {
    try {
      const parsedBody =
        typeof req.body === 'string'
          ? (JSON.parse(req.body) as { url?: unknown; payload?: unknown })
          : ((req.body ?? {}) as { url?: unknown; payload?: unknown });
      const targetUrl = typeof parsedBody.url === 'string' ? parsedBody.url : '';
      const proxied = await proxyAppsScriptPost(targetUrl, parsedBody.payload);
      res.setHeader('Content-Type', proxied.contentType);
      res.status(proxied.status).send(proxied.body);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal menulis data ke Apps Script Web App.';
      res.status(502).json({ error: message });
    }
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
