import type { CertificateFormData, CertificateRecord, Regional } from '../types/mqc';
import { getTodayIsoDate } from '../utils/certificateUtils';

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
}

export const FIELD_LABELS_ID: Record<ValidatableFieldKey, string> = {
  birthName: 'Nama Lahir',
  gender: 'Jenis Kelamin',
  nationality: 'Kewarganegaraan',
  countryName: 'Negara Asal',
  birthPlace: 'Tempat Lahir',
  birthDateText: 'Tanggal Lahir',
  address: 'Alamat',
  formerReligion: 'Agama Sebelumnya',
  idNumber: 'NIK / Identitas',
  ikrarDate: 'Tanggal Ikrar',
  issueDate: 'Tanggal Terbit',
  ikrarLocation: 'Lokasi Ikrar',
  registrationNumber: 'No. Registrasi',
  pengurusName: 'Nama Pengurus',
  saksiName: 'Nama Saksi',
  general: 'Umum',
};

export async function validateCertificateFormWithAI(params: {
  formData: CertificateFormData;
  registrationNumber: string;
  selectedRegional?: Regional;
  latestGlobalCounter: number;
  existingCertificates: CertificateRecord[];
  editingCertId: string | null;
}): Promise<CertificateValidationResult> {
  const {
    formData,
    registrationNumber,
    selectedRegional,
    latestGlobalCounter,
    existingCertificates,
    editingCertId,
  } = params;

  const cleanIdNum = (formData.idNumber || '').replace(/\s+/g, '').toUpperCase();
  const cleanName = (formData.birthName || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const cleanReg = (registrationNumber || '').trim().toUpperCase();

  let sameIdNumberReg: string | undefined;
  let sameNameReg: string | undefined;
  let sameRegNumberName: string | undefined;

  for (const cert of existingCertificates) {
    if (editingCertId && cert.id === editingCertId) continue;
    const certIdNum = (cert.idNumber || '').replace(/\s+/g, '').toUpperCase();
    const certName = (cert.birthName || '').trim().toUpperCase().replace(/\s+/g, ' ');
    const certReg = (cert.registrationNumber || '').trim().toUpperCase();

    if (!sameIdNumberReg && cleanIdNum.length >= 8 && certIdNum && certIdNum === cleanIdNum) {
      sameIdNumberReg = `${cert.registrationNumber} (${cert.birthName})`;
    }
    if (!sameNameReg && cleanName.length >= 4 && certName && certName === cleanName) {
      sameNameReg = `${cert.registrationNumber} (${cert.birthName})`;
    }
    if (!sameRegNumberName && cleanReg && certReg && certReg === cleanReg) {
      sameRegNumberName = `${cert.registrationNumber} (${cert.birthName})`;
    }
  }

  const potentialDuplicateContext =
    sameIdNumberReg || sameNameReg || sameRegNumberName
      ? { sameIdNumberReg, sameNameReg, sameRegNumberName }
      : undefined;

  const response = await fetch('/api/ai/validate-certificate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      registrationNumber,
      regionalCode: formData.regionalCode,
      regionalName: selectedRegional?.name || formData.regionalCode,
      issueDate: formData.issueDate,
      ikrarDate: formData.ikrarDate,
      ikrarLocation: formData.ikrarLocation,
      birthName: formData.birthName,
      gender: formData.gender,
      nationality: formData.nationality,
      countryName: formData.countryName,
      birthPlace: formData.birthPlace,
      birthDateText: formData.birthDateText,
      address: formData.address,
      formerReligion: formData.formerReligion,
      hideFormerReligion: formData.hideFormerReligion,
      idNumber: formData.idNumber,
      pengurusName: formData.pengurusName,
      saksiName: formData.saksiName,
      latestGlobalCounter,
      todayIso: getTodayIsoDate(),
      potentialDuplicateContext,
    }),
  });

  if (!response.ok) {
    let errMessage = `Gagal memanggil layanan pemeriksaan AI (HTTP ${response.status}).`;
    try {
      const errBody = (await response.json()) as {
        error?: string | { code?: number; message?: string; status?: string };
      };
      if (typeof errBody?.error === 'string' && errBody.error.trim()) {
        const raw = errBody.error.trim();
        if (raw.startsWith('{') && raw.includes('503')) {
          errMessage =
            'Server AI sedang sibuk sementara (503). Silakan klik "Periksa Data dengan AI" lagi beberapa detik kemudian.';
        } else {
          errMessage = raw;
        }
      } else if (errBody?.error && typeof errBody.error === 'object') {
        const code = errBody.error.code;
        if (code === 503 || errBody.error.status === 'UNAVAILABLE') {
          errMessage =
            'Server AI sedang sibuk sementara (503). Silakan klik "Periksa Data dengan AI" lagi beberapa detik kemudian.';
        } else if (errBody.error.message) {
          errMessage = errBody.error.message;
        }
      }
    } catch {
      if (response.status === 503) {
        errMessage =
          'Server AI sedang sibuk sementara (503). Silakan klik "Periksa Data dengan AI" lagi beberapa detik kemudian.';
      }
    }
    throw new Error(errMessage);
  }

  return (await response.json()) as CertificateValidationResult;
}
