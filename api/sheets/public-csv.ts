import { proxyPublicSpreadsheetCsv } from '../../server/sheetsProxy';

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
    const rawId = req.query?.spreadsheetId;
    const rawSheet = req.query?.sheet;
    const spreadsheetId = Array.isArray(rawId) ? rawId[0] ?? '' : rawId ?? '';
    const sheet = Array.isArray(rawSheet) ? rawSheet[0] : rawSheet;
    const proxied = await proxyPublicSpreadsheetCsv(spreadsheetId, sheet);
    res.setHeader('Content-Type', proxied.contentType);
    res.status(proxied.status).send(proxied.body);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gagal mengambil CSV Google Spreadsheet.';
    res.status(502).json({ error: message });
  }
}
