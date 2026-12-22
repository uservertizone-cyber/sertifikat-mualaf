import type { CertificateFormData, Regional } from '../types/mqc';
import {
  formatIkrarDateParts,
  formatNationalityLabel,
  parseIsoDateParts,
} from './certificateUtils';

export const MQC_ADMIN_WA_DISPLAY = '0813-9999-0475';
export const MQC_ADMIN_WA_NUMBER = '6281399990475';

const DAYS_ID = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;
const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export interface AdminWaNotificationPayload {
  registrationNumber: string;
  data: CertificateFormData;
  regional?: Regional;
  driveFolderUrl?: string;
  drivePdfDownloadUrl?: string;
  drivePdfViewUrl?: string;
  sentAt: Date;
}

export function buildDrivePdfDownloadUrl(fileId: string): string {
  return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId.trim())}`;
}

export function formatIndonesianDateTime(dateInput: Date | string = new Date()): {
  dateLabel: string;
  timeLabel: string;
  fullLabel: string;
} {
  const dateObj = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const safeDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;

  const dayName = DAYS_ID[safeDate.getDay()];
  const dd = String(safeDate.getDate()).padStart(2, '0');
  const monthName = MONTHS_ID[safeDate.getMonth()];
  const yyyy = safeDate.getFullYear();

  const hh = String(safeDate.getHours()).padStart(2, '0');
  const mm = String(safeDate.getMinutes()).padStart(2, '0');

  // Detect Indonesia timezone label cleanly when applicable
  const tzOffsetMin = -safeDate.getTimezoneOffset();
  const tzLabel =
    tzOffsetMin === 420
      ? 'WIB'
      : tzOffsetMin === 480
        ? 'WITA'
        : tzOffsetMin === 540
          ? 'WIT'
          : 'WIB';

  const dateLabel = `${dayName}, ${dd} ${monthName} ${yyyy}`;
  const timeLabel = `${hh}:${mm} ${tzLabel}`;
  return {
    dateLabel,
    timeLabel,
    fullLabel: `${dateLabel} · ${timeLabel}`,
  };
}

function formatReadableIsoDate(isoDate: string): string {
  const { year, month, day } = parseIsoDateParts(isoDate);
  const monthName = MONTHS_ID[Math.max(0, Math.min(11, month - 1))];
  return `${String(day).padStart(2, '0')} ${monthName} ${year}`;
}

export function buildAdminNotificationMessage(payload: AdminWaNotificationPayload): string {
  const {
    registrationNumber,
    data,
    regional,
    driveFolderUrl,
    drivePdfDownloadUrl,
    drivePdfViewUrl,
    sentAt,
  } = payload;

  const regionalName = regional?.name ?? data.regionalCode;
  const regionalCode = (regional?.code ?? data.regionalCode).toUpperCase();
  const picName = regional?.pic && regional.pic !== '-' ? regional.pic : `Tim MQC ${regionalName}`;
  const picWa = regional?.wa && regional.wa !== '-' ? ` (${regional.wa})` : '';

  const timestamp = formatIndonesianDateTime(sentAt);
  const ikrarParts = formatIkrarDateParts(data.ikrarDate, data.sundayWord);
  const ikrarReadable = `${ikrarParts.dayId}, ${ikrarParts.dateTwoDigit} ${ikrarParts.monthId} ${ikrarParts.year}`;
  const issueReadable = formatReadableIsoDate(data.issueDate);

  const ttl = [data.birthPlace.trim(), data.birthDateText.trim()].filter(Boolean).join(', ') || '-';
  const cleanAddress = data.address.replace(/\r?\n/g, ', ').trim() || '-';
  const religionText = data.hideFormerReligion
    ? `${data.formerReligion || '-'} (Disembunyikan di sertifikat)`
    : data.formerReligion || '-';

  const lines: string[] = [
    '*ASSALAMUALAIKUM ADMIN MQC PUSAT*',
    '*NOTIFIKASI PEMBUATAN SERTIFIKAT MUALAF*',
    '━━━━━━━━━━━━━━━━━━━━━━',
    `*Pengirim* : Tim Regional ${regionalName} (${regionalCode})`,
    `*Koordinator (PIC)* : ${picName}${picWa}`,
    `*Tanggal Kirim* : ${timestamp.dateLabel}`,
    `*Jam Kirim* : ${timestamp.timeLabel}`,
    '━━━━━━━━━━━━━━━━━━━━━━',
    '',
    '*A. DATA REGISTRASI*',
    `• No. Sertifikat : *${registrationNumber}*`,
    `• Tanggal Terbit : ${issueReadable}`,
    `• Cabang Regional : ${regionalName} (${regionalCode})`,
    '',
    '*B. BIODATA MUALAF*',
    `• Nama Lahir : *${data.birthName.trim() || '-'}*`,
    `• Jenis Kelamin : ${data.gender || '-'}`,
    `• Kewarganegaraan : ${formatNationalityLabel(data)}`,
    `• Tempat, Tgl Lahir : ${ttl}`,
    `• Alamat : ${cleanAddress}`,
    `• Agama Sebelumnya : ${religionText}`,
    `• NIK / SIM / Passport : ${data.idNumber.trim() || '-'}`,
    '',
    '*C. DETAIL IKRAR SYAHADAT*',
    `• Hari, Tgl Ikrar : ${ikrarReadable}`,
    `• Lokasi Ikrar : ${data.ikrarLocation.trim() || '-'}`,
    `• Pengurus / Pembimbing : ${data.pengurusName.trim() || '-'}`,
    `• Saksi : ${data.saksiName.trim() || '-'}`,
    `• Kolom KUA : ${data.showKuaColumn ? 'Ya (4 Kolom)' : 'Tidak (3 Kolom)'}`,
  ];

  if (drivePdfDownloadUrl || drivePdfViewUrl || driveFolderUrl) {
    lines.push('', '*D. BERKAS & DOWNLOAD SERTIFIKAT*');
    if (drivePdfDownloadUrl) {
      lines.push(`• Download PDF Sertifikat : ${drivePdfDownloadUrl}`);
    }
    if (drivePdfViewUrl && drivePdfViewUrl !== drivePdfDownloadUrl) {
      lines.push(`• Pratinjau PDF di Drive : ${drivePdfViewUrl}`);
    }
    if (driveFolderUrl) {
      lines.push(`• Folder Google Drive : ${driveFolderUrl}`);
    }
  }

  lines.push(
    '',
    '━━━━━━━━━━━━━━━━━━━━━━',
    'Mohon izin melaporkan data mualaf baru untuk pembuatan & pencatatan sertifikat syahadat. Jazakumullahu khairan.',
    `_Dikirim oleh Tim Regional ${regionalName} melalui MQC Certify_`
  );

  return lines.join('\n');
}

export function buildAdminWhatsAppHref(
  message: string,
  targetNumber: string = MQC_ADMIN_WA_NUMBER
): string {
  const digits = targetNumber.replace(/\D/g, '') || MQC_ADMIN_WA_NUMBER;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
