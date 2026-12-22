import { GoogleGenAI } from '@google/genai';

export type ValidationSeverity = 'error' | 'warning' | 'info';

export type ValidatableFieldKey =
  | 'birthName'
  | 'gender'
  | 'nationality'
  | 'countryName'
  | 'birthPlace'
  | 'birthDateText'
  | 'address'
  | 'formerReligion'
  | 'idNumber'
  | 'ikrarDate'
  | 'issueDate'
  | 'ikrarLocation'
  | 'registrationNumber'
  | 'pengurusName'
  | 'saksiName'
  | 'general';

export interface CertificateValidationIssue {
  field: ValidatableFieldKey;
  severity: ValidationSeverity;
  title: string;
  detail: string;
  suggestion: string;
  suggestedValue?: string;
}

export interface CertificateValidationResult {
  overallStatus: 'valid' | 'warning' | 'error';
  summary: string;
  issues: CertificateValidationIssue[];
  checkedAt: string;
  modelUsed?: string;
}

export interface ValidateCertificatePayload {
  registrationNumber: string;
  regionalCode: string;
  regionalName?: string;
  issueDate: string;
  ikrarDate: string;
  ikrarLocation: string;
  birthName: string;
  gender: string;
  nationality: string;
  countryName: string;
  birthPlace: string;
  birthDateText: string;
  address: string;
  formerReligion: string;
  hideFormerReligion: boolean;
  idNumber: string;
  pengurusName: string;
  saksiName: string;
  latestGlobalCounter?: number;
  todayIso?: string;
  potentialDuplicateContext?: {
    sameIdNumberReg?: string;
    sameNameReg?: string;
    sameRegNumberName?: string;
  };
}

export class CertificateValidationApiError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number = 500) {
    super(message);
    this.name = 'CertificateValidationApiError';
    this.statusCode = statusCode;
  }
}

const VALID_FIELD_KEYS: readonly ValidatableFieldKey[] = [
  'birthName',
  'gender',
  'nationality',
  'countryName',
  'birthPlace',
  'birthDateText',
  'address',
  'formerReligion',
  'idNumber',
  'ikrarDate',
  'issueDate',
  'ikrarLocation',
  'registrationNumber',
  'pengurusName',
  'saksiName',
  'general',
];

const SYSTEM_INSTRUCTION = `Anda adalah Auditor Data Senior untuk Sistem Sertifikat Mualaf Yayasan Mualaf Quran Center (MQC) Indonesia.
Tugas Anda adalah memeriksa formulir input Sertifikat Syahadat SEBELUM dicetak/disimpan agar mencegah kesalahan input manusia.

Periksa secara teliti poin-poin berikut:
1. VALIDASI NIK / IDENTITAS (idNumber):
   - Jika WNI dan terlihat seperti NIK (hanya angka/berisi angka panjang): NIK Indonesia WAJIB tepat 16 digit angka (tanpa spasi, huruf, atau tanda baca). Jika kelebihan (misal 17-18 digit) atau kurang (misal 14-15 digit), tandai severity "error".
   - Verifikasi struktur NIK Indonesia (16 digit): digit 7-8 = DD (tanggal lahir; untuk Perempuan ditambah +40, jadi 41..71), digit 9-10 = MM (bulan 01..12), digit 11-12 = YY (2 digit terakhir tahun lahir).
   - Bandingkan DDMMYY pada NIK dengan Tanggal Lahir (birthDateText) dan Jenis Kelamin (gender)! Jika tanggal/bulan/tahun lahir di NIK berbeda dengan birthDateText, atau kode +40 tidak sesuai dengan gender (Laki-laki vs Perempuan), tandai severity "error" atau "warning" dan jelaskan perbedaannya.
   - Jika WNA: biasanya menggunakan nomor Paspor (kombinasi huruf & angka 6-12 karakter), bukan 16 digit NIK.
   - Deteksi jika kolom NIK diisi nomor HP (diawali 08 / +62) atau kosong.

2. VALIDASI TANGGAL & KONSISTENSI USIA (birthDateText, ikrarDate, issueDate):
   - Deteksi jika Tanggal Ikrar Syahadat (ikrarDate) tertukar dengan Tanggal Lahir (birthDateText) — misalnya tanggal lahir diisi tahun ini/hari ini, atau tanggal ikrar diisi tahun lahir (puluhan tahun lalu), atau tanggal ikrar lebih awal daripada tanggal lahir! Tandai severity "error".
   - Periksa kewajaran usia mualaf pada saat ikrar (misal usia < 5 tahun, 0 tahun, negatif, atau > 110 tahun).
   - Periksa apakah tanggal lahir valid di kalender (misal tidak ada 30/31 Februari) dan formatnya rapi (contoh ideal: "19 AGUSTUS 1992").
   - Bandingkan Tanggal Terbit (issueDate) dengan Tanggal Ikrar (ikrarDate): biasanya sama atau tanggal terbit sedikit sesudah tanggal ikrar. Jika tanggal terbit jauh sebelum tanggal ikrar (> 7 hari sebelum ikrar) atau jauh di masa depan, tandai "warning".

3. VALIDASI NOMOR REGISTRASI & REGIONAL (registrationNumber, regionalCode, ikrarLocation):
   - Format standar: {NoGlobal}/MQC/{KodeRegional}/{NoRegional}/{BulanRomawi}/{Tahun}.
   - Pastikan Bulan Romawi (I..XII) dan Tahun di registrationNumber konsisten dengan issueDate (atau ikrarDate).
   - Pastikan kode regional di nomor registrasi konsisten dengan regionalCode & ikrarLocation.

4. VALIDASI KELENGKAPAN, TYPO & TERTUKAR KOLOM:
   - Pastikan birthName tidak kosong, bukan angka/kode, tidak ada spasi ganda atau typo mencolok.
   - Jika nationality = "WNA", countryName tidak boleh kosong atau "Indonesia".
   - Jika nationality = "WNI", pastikan alamat/tempat lahir masuk akal.
   - Deteksi jika Tempat Lahir diisi alamat panjang atau tanggal lahir, atau jika Agama Sebelumnya diisi "ISLAM" (kecuali memang bukan mualaf — beri warning untuk verifikasi).
   - Jika ada potentialDuplicateContext (NIK/Nama/Nomor sudah ada di database), beri severity "error" atau "warning".

5. ATURAN OUTPUT:
   - Gunakan Bahasa Indonesia yang jelas, sopan, singkat, dan langsung ke inti masalah.
   - Hanya isi "suggestedValue" JIKA perbaikan bersifat aman dan pasti dapat langsung diterapkan ke kolom tersebut (misal: menghapus spasi/tanda strip pada NIK, merapikan kapitalisasi/format tanggal "19 AGUSTUS 1992", atau mengisi tanggal ISO YYYY-MM-DD untuk ikrarDate/issueDate). JANGAN mengarang angka NIK atau data pribadi yang tidak diketahui!
   - Jika semua data sudah konsisten dan tidak ditemukan kesalahan, kembalikan overallStatus "valid" dan issues array kosong [].`;

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    overallStatus: {
      type: 'string',
      enum: ['valid', 'warning', 'error'],
      description:
        'error jika ada kesalahan fatal (NIK salah panjang/tanggal tertukar/duplikat), warning jika ada kejanggalan ringan, valid jika bersih.',
    },
    summary: {
      type: 'string',
      description: 'Ringkasan singkat hasil pemeriksaan dalam 1-2 kalimat bahasa Indonesia.',
    },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          field: {
            type: 'string',
            enum: [...VALID_FIELD_KEYS],
            description: 'Nama kolom formulir yang bermasalah.',
          },
          severity: {
            type: 'string',
            enum: ['error', 'warning', 'info'],
          },
          title: {
            type: 'string',
            description: 'Judul singkat masalah (maks 8 kata).',
          },
          detail: {
            type: 'string',
            description: 'Penjelasan detail kesalahan atau ketidaksesuaian yang ditemukan.',
          },
          suggestion: {
            type: 'string',
            description: 'Saran perbaikan praktis bagi admin.',
          },
          suggestedValue: {
            type: 'string',
            description:
              'Nilai pengganti langsung yang aman dan pasti untuk kolom terkait (opsional, kosongkan jika tidak pasti).',
          },
        },
        required: ['field', 'severity', 'title', 'detail', 'suggestion'],
      },
    },
  },
  required: ['overallStatus', 'summary', 'issues'],
} as const;

interface ModelCandidate {
  model: string;
  thinkingLevel?: 'low' | 'minimal';
}

// Free-tier-capable Gemini model fallback chain (fastest low-latency model first for serverless safety)
const MODEL_FALLBACK_CHAIN: readonly ModelCandidate[] = [
  { model: 'gemini-3.5-flash-lite' },
  { model: 'gemini-helium', thinkingLevel: 'minimal' },
  { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
];

function extractErrorMeta(err: unknown): {
  statusCode?: number;
  statusText?: string;
  message: string;
} {
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  let statusCode: number | undefined =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { code?: unknown })?.code === 'number'
        ? (err as { code: number }).code
        : undefined;
  let statusText: string | undefined;
  let cleanMessage = rawMessage;

  const trimmed = rawMessage.trim();
  const jsonStart = trimmed.indexOf('{');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
        code?: number;
        message?: string;
        status?: string;
      };
      const inner = parsed.error ?? parsed;
      if (typeof inner.code === 'number') statusCode = inner.code;
      if (typeof inner.status === 'string') statusText = inner.status;
      if (typeof inner.message === 'string' && inner.message.trim()) {
        cleanMessage = inner.message.trim();
      }
    } catch {
      // keep raw message
    }
  }

  return { statusCode, statusText, message: cleanMessage };
}

function isRetryableUpstreamError(err: unknown): boolean {
  const { statusCode, statusText, message } = extractErrorMeta(err);
  if (statusCode && [408, 429, 500, 502, 503, 504].includes(statusCode)) {
    return true;
  }
  const combined = `${statusText ?? ''} ${message}`.toLowerCase();
  return (
    combined.includes('503') ||
    combined.includes('unavailable') ||
    combined.includes('high demand') ||
    combined.includes('overloaded') ||
    combined.includes('resource_exhausted') ||
    combined.includes('rate limit') ||
    combined.includes('quota') ||
    combined.includes('timeout') ||
    combined.includes('econnreset') ||
    combined.includes('fetch failed') ||
    combined.includes('temporarily')
  );
}

function isModelNotFoundError(err: unknown): boolean {
  const { statusCode, statusText, message } = extractErrorMeta(err);
  if (statusCode === 404) return true;
  const combined = `${statusText ?? ''} ${message}`.toLowerCase();
  return combined.includes('not_found') || combined.includes('not found');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
  return trimmed;
}

export async function validateCertificateWithGemini(
  payload: ValidateCertificatePayload
): Promise<CertificateValidationResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new CertificateValidationApiError(
      'GEMINI_API_KEY belum terkonfigurasi di server. Tambahkan GEMINI_API_KEY di Environment Variables server agar fitur pemeriksaan AI dapat aktif.',
      500
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const userPrompt = JSON.stringify(
    {
      tanggalHariIni: payload.todayIso || new Date().toISOString().slice(0, 10),
      counterGlobalTerakhirDiDatabase: payload.latestGlobalCounter ?? null,
      dataFormulirSertifikat: {
        registrationNumber: payload.registrationNumber || '',
        regionalCode: payload.regionalCode || '',
        regionalName: payload.regionalName || '',
        issueDate: payload.issueDate || '',
        ikrarDate: payload.ikrarDate || '',
        ikrarLocation: payload.ikrarLocation || '',
        birthName: payload.birthName || '',
        gender: payload.gender || '(belum dipilih)',
        nationality: payload.nationality || 'WNI',
        countryName: payload.countryName || '',
        birthPlace: payload.birthPlace || '',
        birthDateText: payload.birthDateText || '',
        address: payload.address || '',
        formerReligion: payload.hideFormerReligion
          ? '(disembunyikan di sertifikat)'
          : payload.formerReligion || '',
        idNumber: payload.idNumber || '',
        idNumberDigitOnlyLength: (payload.idNumber || '').replace(/\D/g, '').length,
        pengurusName: payload.pengurusName || '',
        saksiName: payload.saksiName || '',
      },
      indikasiDuplikasiDatabase: payload.potentialDuplicateContext ?? null,
    },
    null,
    2
  );

  const inputPrompt = `Audit dan validasi data formulir sertifikat mualaf berikut:\n\n${userPrompt}`;

  let rawOutputText = '';
  let modelUsed = MODEL_FALLBACK_CHAIN[0].model;
  let lastError: unknown = null;

  outerLoop: for (const candidate of MODEL_FALLBACK_CHAIN) {
    const maxAttemptsPerModel = 2;
    for (let attempt = 1; attempt <= maxAttemptsPerModel; attempt += 1) {
      try {
        const interaction = await ai.interactions.create({
          model: candidate.model,
          input: inputPrompt,
          system_instruction: SYSTEM_INSTRUCTION,
          store: false,
          ...(candidate.thinkingLevel
            ? { generation_config: { thinking_level: candidate.thinkingLevel } }
            : {}),
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: RESPONSE_SCHEMA as unknown as Record<string, unknown>,
          },
        });

        const text = interaction.output_text?.trim() ?? '';
        if (!text) {
          throw new Error(`Model ${candidate.model} tidak mengembalikan hasil validasi.`);
        }

        rawOutputText = stripJsonCodeFence(text);
        modelUsed = candidate.model;
        break outerLoop;
      } catch (err) {
        lastError = err;
        const retryable = isRetryableUpstreamError(err);
        const notFound = isModelNotFoundError(err);

        // Immediately try next model if current model is not found
        if (notFound) {
          break;
        }

        // Non-retryable error (e.g., invalid API key 400/403) -> abort immediately
        if (!retryable) {
          break outerLoop;
        }

        // Wait briefly with jitter before retrying the same model once, then fail over to next model
        if (attempt < maxAttemptsPerModel) {
          await sleep(650 * attempt);
        }
      }
    }
  }

  if (!rawOutputText) {
    const { statusCode, statusText, message } = extractErrorMeta(lastError);
    const combined = `${statusText ?? ''} ${message}`.toLowerCase();

    if (
      statusCode === 503 ||
      combined.includes('unavailable') ||
      combined.includes('high demand') ||
      combined.includes('overloaded')
    ) {
      throw new CertificateValidationApiError(
        'Server AI Gemini sedang sibuk sementara (503). Sistem sudah mencoba beberapa model cadangan—silakan klik "Periksa Data dengan AI" lagi beberapa detik kemudian.',
        503
      );
    }

    if (
      statusCode === 429 ||
      combined.includes('resource_exhausted') ||
      combined.includes('quota') ||
      combined.includes('rate limit')
    ) {
      throw new CertificateValidationApiError(
        'Batas permintaan pemeriksaan AI sementara tercapai (429). Tunggu beberapa saat lalu coba klik "Periksa Data dengan AI" kembali.',
        429
      );
    }

    if (
      statusCode === 401 ||
      statusCode === 403 ||
      combined.includes('api_key_invalid') ||
      combined.includes('permission_denied')
    ) {
      throw new CertificateValidationApiError(
        'Kunci API Gemini tidak valid atau belum memiliki izin akses. Periksa pengaturan GEMINI_API_KEY di panel Settings > Secrets.',
        403
      );
    }

    throw new CertificateValidationApiError(
      message || 'Gagal menjalankan pemeriksaan data AI. Silakan coba lagi.',
      statusCode && statusCode >= 400 && statusCode < 600 ? statusCode : 500
    );
  }

  let parsed: {
    overallStatus?: 'valid' | 'warning' | 'error';
    summary?: string;
    issues?: CertificateValidationIssue[];
  };
  try {
    parsed = JSON.parse(rawOutputText) as {
      overallStatus?: 'valid' | 'warning' | 'error';
      summary?: string;
      issues?: CertificateValidationIssue[];
    };
  } catch {
    throw new CertificateValidationApiError(
      'Format respons pemeriksaan AI tidak terbaca dengan sempurna. Silakan klik "Periksa Data dengan AI" sekali lagi.',
      502
    );
  }

  const normalizedIssues: CertificateValidationIssue[] = Array.isArray(parsed.issues)
    ? parsed.issues.map((item) => ({
        field: VALID_FIELD_KEYS.includes(item.field) ? item.field : 'general',
        severity:
          item.severity === 'error' || item.severity === 'warning' || item.severity === 'info'
            ? item.severity
            : 'warning',
        title: String(item.title || 'Perlu Pemeriksaan').trim(),
        detail: String(item.detail || '').trim(),
        suggestion: String(item.suggestion || '').trim(),
        suggestedValue:
          typeof item.suggestedValue === 'string' && item.suggestedValue.trim().length > 0
            ? item.suggestedValue.trim()
            : undefined,
      }))
    : [];

  const computedStatus: 'valid' | 'warning' | 'error' =
    normalizedIssues.some((i) => i.severity === 'error')
      ? 'error'
      : normalizedIssues.some((i) => i.severity === 'warning')
        ? 'warning'
        : parsed.overallStatus === 'valid' ||
            parsed.overallStatus === 'warning' ||
            parsed.overallStatus === 'error'
          ? parsed.overallStatus
          : 'valid';

  return {
    overallStatus: computedStatus,
    summary:
      String(parsed.summary || '').trim() ||
      (computedStatus === 'valid'
        ? 'Seluruh data formulir sertifikat terlihat konsisten dan siap disimpan.'
        : 'Ditemukan beberapa hal yang perlu diperiksa sebelum mencetak sertifikat.'),
    issues: normalizedIssues,
    checkedAt: new Date().toISOString(),
    modelUsed,
  };
}
