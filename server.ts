import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CertificateValidationApiError,
  validateCertificateWithGemini,
  type ValidateCertificatePayload,
} from './server/certificateValidator';
import {
  proxyAppsScriptGet,
  proxyAppsScriptPost,
  proxyPublicSpreadsheetCsv,
} from './server/sheetsProxy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '25mb' }));

  // Server-side Gemini AI certificate form validation
  app.post('/api/ai/validate-certificate', async (req, res) => {
    try {
      const payload = (req.body ?? {}) as ValidateCertificatePayload;
      const result = await validateCertificateWithGemini(payload);
      res.status(200).json(result);
    } catch (err) {
      const statusCode =
        err instanceof CertificateValidationApiError ? err.statusCode : 500;
      const message =
        err instanceof Error ? err.message : 'Gagal menjalankan pemeriksaan data AI.';
      res.status(statusCode).json({ error: message });
    }
  });

  // Server-side CORS-proof proxy for Public Google Sheets CSV (read-only)
  app.get('/api/sheets/public-csv', async (req, res) => {
    try {
      const spreadsheetId =
        typeof req.query.spreadsheetId === 'string' ? req.query.spreadsheetId : '';
      const sheet = typeof req.query.sheet === 'string' ? req.query.sheet : undefined;
      const proxied = await proxyPublicSpreadsheetCsv(spreadsheetId, sheet);
      res.status(proxied.status).type(proxied.contentType).send(proxied.body);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal mengambil CSV Google Spreadsheet.';
      res.status(502).json({ error: message });
    }
  });

  // Server-side CORS-proof proxy for Google Apps Script Web App GET
  app.get('/api/sheets/apps-script', async (req, res) => {
    try {
      const targetUrl = typeof req.query.url === 'string' ? req.query.url : '';
      const proxied = await proxyAppsScriptGet(targetUrl);
      res.status(proxied.status).type(proxied.contentType).send(proxied.body);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal membaca data dari Apps Script Web App.';
      res.status(502).json({ error: message });
    }
  });

  // Server-side verified proxy for Google Apps Script Web App POST (returns real JSON status, never blind no-cors)
  app.post('/api/sheets/apps-script', async (req, res) => {
    try {
      const body = (req.body ?? {}) as { url?: unknown; payload?: unknown };
      const targetUrl = typeof body.url === 'string' ? body.url : '';
      const proxied = await proxyAppsScriptPost(targetUrl, body.payload);
      res.status(proxied.status).type(proxied.contentType).send(proxied.body);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal menulis data ke Apps Script Web App.';
      res.status(502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MQC Certify server running on http://localhost:${PORT}`);
  });
}

void startServer();
