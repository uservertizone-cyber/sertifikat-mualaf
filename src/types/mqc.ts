export type PhotoPosition = 'none' | 'top-right' | 'bottom-left';

export type SundayWord = 'Minggu' | 'Ahad';

export type GenderOption = '' | 'Laki-laki' | 'Perempuan';

export type NationalityType = 'WNI' | 'WNA';

export type PortalRole = 'pusat' | 'regional';

export interface PortalSession {
  role: PortalRole;
  regionalCode: string | null; // null when role === 'pusat'
  displayName: string;
  googleEmail?: string;
  googlePhotoUrl?: string;
}

export interface PortalUserAccount {
  regionalCode: string; // 'PUSAT' or regional code like 'JMB', 'JKT'
  wilayah: string;
  role: PortalRole;
  pic: string;
  password: string;
  active: boolean;
  googleEmail?: string;
}

export interface Regional {
  code: string;
  name: string;
  defaultLocation: string;
  lastCounter: number;
  pic: string;
  wa: string;
  accessCode?: string;
  isActive?: boolean;
  googleEmail?: string;
}

export interface DriveUploadedFileMeta {
  id: string;
  label: string;
  name: string;
  webViewLink: string;
}

export interface CertificateFormData {
  regionalCode: string;
  issueDate: string; // YYYY-MM-DD
  isManualRegNumber: boolean;
  manualRegNumber: string;
  incrementCountersOnManual: boolean;

  birthName: string;
  birthPlace: string;
  birthDateText: string;
  address: string;
  formerReligion: string;
  hideFormerReligion: boolean;
  idNumber: string;

  // Database-only fields (NOT printed on certificate)
  gender: GenderOption;
  nationality: NationalityType;
  countryName: string;

  photoDataUrl: string;
  photoPosition: PhotoPosition;

  ikrarDate: string; // YYYY-MM-DD
  sundayWord: SundayWord;
  ikrarLocation: string;
  pengurusName: string;
  saksiName: string;
  showKuaColumn: boolean;
}

export interface CertificateRecord extends CertificateFormData {
  id: string;
  registrationNumber: string;
  globalNumber: number | null;
  regionalNumber: number | null;
  driveFolderId?: string;
  driveFolderUrl?: string;
  driveUploadedFiles?: DriveUploadedFileMeta[];
  source?: 'local' | 'sheet';
  createdAt: string;
  updatedAt: string;
}

export interface MqcDatabase {
  version: number;
  lastGlobalCounter: number;
  pusatAccessCode?: string;
  pusatGoogleEmail?: string;
  regionals: Regional[];
  certificates: CertificateRecord[];
}
