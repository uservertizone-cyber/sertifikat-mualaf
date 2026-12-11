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

function validateAppsScriptUrl(
  rawUrl: string
): { ok: true; url: URL } | { ok: false; response: { status: number; contentType: string; body: string } } {
  let parsed: URL;
  try {
    parsed = new URL((rawUrl || '').trim());
  } catch {
    return {
      ok: false,
      response: {
        status: 400,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({ error: 'Format URL Apps Script tidak valid.' }),
      },
    };
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'script.google.com' ||
    !parsed.pathname.startsWith('/macros/s/')
  ) {
    return {
      ok: false,
      response: {
        status: 400,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({
          error:
            'URL harus berasal dari Google Apps Script Web App (https://script.google.com/macros/s/...).',
        }),
      },
    };
  }

  if (/\/dev\/?$/i.test(parsed.pathname)) {
    return {
      ok: false,
      response: {
        status: 400,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({
          error:
            'URL Apps Script masih berakhiran "/dev". Gunakan URL deployment produksi yang berakhiran "/exec" dengan akses "Siapa saja (Anyone)".',
        }),
      },
    };
  }

  return { ok: true, url: parsed };
}

export async function proxyAppsScriptGet(
  rawUrl: string
): Promise<{ status: number; contentType: string; body: string }> {
  const checked = validateAppsScriptUrl(rawUrl);
  if (!checked.ok) return checked.response;

  const upstream = await fetch(checked.url.toString(), {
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

export async function proxyAppsScriptPost(
  rawUrl: string,
  payload: unknown
): Promise<{ status: number; contentType: string; body: string }> {
  const checked = validateAppsScriptUrl(rawUrl);
  if (!checked.ok) return checked.response;

  if (!payload || typeof payload !== 'object') {
    return {
      status: 400,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({ error: 'Payload data untuk Apps Script tidak valid.' }),
    };
  }

  const upstream = await fetch(checked.url.toString(), {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Accept: 'application/json, text/plain, */*',
      'User-Agent': 'MQC-Certify-Sheets-Sync/1.0',
    },
    body: JSON.stringify(payload),
  });

  const text = await upstream.text();
  const trimmed = text.trimStart();

  if (
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML')
  ) {
    return {
      status: 403,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({
        error:
          'Apps Script menolak penulisan (mengembalikan halaman login HTML). Pastikan di Google Apps Script Anda sudah klik Terapkan → Deployment Baru → Aplikasi Web dengan "Yang memiliki akses: Siapa saja (Anyone)", lalu tempel URL /exec terbaru.',
      }),
    };
  }

  let parsedJson: {
    status?: string;
    result?: string;
    error?: string;
    message?: string;
    msg?: string;
    detail?: string;
    [key: string]: unknown;
  };
  try {
    parsedJson = JSON.parse(text) as {
      status?: string;
      result?: string;
      error?: string;
      message?: string;
      msg?: string;
      detail?: string;
    };
  } catch {
    return {
      status: 502,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({
        error:
          'Apps Script tidak mengembalikan konfirmasi JSON valid. Perbarui kode Apps Script menggunakan tombol "Salin Script 2 Arah (v3)" lalu lakukan Kelola Deployment → Versi Baru.',
      }),
    };
  }

  const normalizedStatus = String(parsedJson.status || parsedJson.result || '')
    .trim()
    .toLowerCase();
  const isExplicitErrorStatus =
    normalizedStatus === 'error' ||
    normalizedStatus === 'fail' ||
    normalizedStatus === 'failed' ||
    normalizedStatus === 'denied';
  const extractedErr =
    (typeof parsedJson.error === 'string' && parsedJson.error.trim()) ||
    (isExplicitErrorStatus &&
      ((typeof parsedJson.message === 'string' && parsedJson.message.trim()) ||
        (typeof parsedJson.msg === 'string' && parsedJson.msg.trim()) ||
        (typeof parsedJson.detail === 'string' && parsedJson.detail.trim()))) ||
    '';

  if (extractedErr || isExplicitErrorStatus) {
    return {
      status: 400,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({
        error: extractedErr
          ? `Apps Script error: ${extractedErr}`
          : `Apps Script mengembalikan status "${parsedJson.status || parsedJson.result}".`,
      }),
    };
  }

  if (!upstream.ok) {
    return {
      status: upstream.status,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({
        error: `Apps Script mengembalikan HTTP ${upstream.status}.`,
      }),
    };
  }

  return {
    status: 200,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify(parsedJson),
  };
}
