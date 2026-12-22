import {
  CertificateValidationApiError,
  validateCertificateWithGemini,
  type ValidateCertificatePayload,
} from '../../server/certificateValidator';

interface ServerlessReq {
  method?: string;
  body?: unknown;
}

interface ServerlessRes {
  status: (code: number) => ServerlessRes;
  json: (body: unknown) => void;
}

export default async function handler(req: ServerlessReq, res: ServerlessRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const body =
      typeof req.body === 'string'
        ? (JSON.parse(req.body) as ValidateCertificatePayload)
        : ((req.body ?? {}) as ValidateCertificatePayload);
    const result = await validateCertificateWithGemini(body);
    res.status(200).json(result);
  } catch (err) {
    const statusCode =
      err instanceof CertificateValidationApiError ? err.statusCode : 500;
    const message =
      err instanceof Error ? err.message : 'Gagal menjalankan pemeriksaan data AI.';
    res.status(statusCode).json({ error: message });
  }
}
