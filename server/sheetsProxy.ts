const SPREADSHEET_ID_RE = /^[a-zA-Z0-9-_]{15,120}$/;

export async function proxyPublicSpreadsheetCsv(
  spreadsheetId: string,
  sheetName?: string
): Promise<{ status: number; contentType: string; body: string }> {
  const cleanId = (spreadsheetId || '').trim();
  if (!SPREADSHEET_ID_RE.test(cleanId)) {
    return {
      status: 400,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({ error: 'ID Google Spreadsheet tidak valid.' }),
    };
  }

  const cleanSheet = (sheetName || '').trim().slice(0, 120);
  const sheetParam = cleanSheet ? `&sheet=${encodeURIComponent(cleanSheet)}` : '';
  const targetUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
    cleanId
  )}/gviz/tq?tqx=out:csv&headers=1${sheetParam}`;

  const upstream = await fetch(targetUrl, {
    method: 'GET',
    redirect: 'follow',
    headers: {
      'User-Agent': 'MQC-Certify-Sheets-Sync/1.0',
    },
  });

  const text = await upstream.text();
  const contentType = upstream.headers.get('content-type') || 'text/csv; charset=utf-8';
  return {
    status: upstream.status,
    contentType,
    body: text,
  };
}

export async function proxyAppsScriptGet(
  rawUrl: string
): Promise<{ status: number; contentType: string; body: string }> {
  let parsed: URL;
  try {
    parsed = new URL((rawUrl || '').trim());
  } catch {
    return {
      status: 400,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({ error: 'Format URL Apps Script tidak valid.' }),
    };
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'script.google.com' ||
    !parsed.pathname.startsWith('/macros/s/')
  ) {
    return {
      status: 400,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({
        error: 'URL harus berasal dari Google Apps Script Web App (https://script.google.com/macros/s/...).',
      }),
    };
  }

  const upstream = await fetch(parsed.toString(), {
    method: 'GET',
    redirect: 'follow',
    headers: {
      Accept: 'application/json, text/plain, */*',
      'User-Agent': 'MQC-Certify-Sheets-Sync/1.0',
    },
  });

  const text = await upstream.text();
  const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
  return {
    status: upstream.status,
    contentType,
    body: text,
  };
}
