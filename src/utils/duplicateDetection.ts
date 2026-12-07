import type { CertificateRecord } from '../types/mqc';

export type DuplicateReason = 'reg_number' | 'id_number' | 'name_ikrar';

export interface DuplicateGroup {
  groupId: string;
  records: CertificateRecord[];
  recommendedKeepId: string;
  reasons: DuplicateReason[];
}

export interface DuplicateRecordMeta {
  groupId: string;
  reasons: DuplicateReason[];
  groupSize: number;
}

export interface DuplicateAnalysisResult {
  groups: DuplicateGroup[];
  recordMetaMap: Map<string, DuplicateRecordMeta>;
  totalInvolvedRows: number;
  removableCount: number;
}

export const DUPLICATE_REASON_LABELS: Record<DuplicateReason, string> = {
  reg_number: 'No. Registrasi Sama',
  id_number: 'NIK / ID Sama',
  name_ikrar: 'Nama & Tgl Ikrar Sama',
};

function normalizeRegNumber(raw: string): string {
  const cleaned = (raw || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned || /^ROW-\d+$/i.test(cleaned)) return '';
  return cleaned;
}

function normalizeIdNumber(raw: string): string {
  const cleaned = (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  // Ignore empty, dashes, or very short placeholders like "0000"
  if (cleaned.length < 6 || /^0+$/.test(cleaned)) return '';
  return cleaned;
}

function normalizePersonName(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ');
  return cleaned.length >= 3 ? cleaned : '';
}

export function scoreCertificateCompleteness(cert: CertificateRecord): {
  filledCount: number;
  maxFields: number;
  totalScore: number;
} {
  const fieldChecks = [
    Boolean(cert.birthName.trim()),
    Boolean(cert.birthPlace.trim()),
    Boolean(cert.birthDateText.trim()),
    Boolean(cert.address.trim()),
    Boolean(cert.idNumber.trim() && cert.idNumber.trim() !== '-'),
    Boolean(cert.gender),
    Boolean(cert.pengurusName.trim()),
    Boolean(cert.saksiName.trim()),
  ];

  const filledCount = fieldChecks.filter(Boolean).length;
  const maxFields = fieldChecks.length;

  let totalScore = filledCount * 10;
  if (cert.driveFolderUrl) totalScore += 35;
  if (cert.photoDataUrl) totalScore += 20;
  if (cert.source === 'sheet') totalScore += 15;
  if (cert.formerReligion.trim() && cert.formerReligion.trim() !== '-') totalScore += 5;

  return { filledCount, maxFields, totalScore };
}

export function analyzeDuplicates(records: CertificateRecord[]): DuplicateAnalysisResult {
  const n = records.length;
  if (n < 2) {
    return {
      groups: [],
      recordMetaMap: new Map(),
      totalInvolvedRows: 0,
      removableCount: 0,
    };
  }

  // Union-Find to cluster overlapping duplicate links cleanly
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let curr = x;
    while (parent[curr] !== curr) {
      parent[curr] = parent[parent[curr]];
      curr = parent[curr];
    }
    return curr;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const regBuckets = new Map<string, number[]>();
  const idBuckets = new Map<string, number[]>();
  const nameDateBuckets = new Map<string, number[]>();

  for (let i = 0; i < n; i += 1) {
    const rec = records[i];

    const regKey = normalizeRegNumber(rec.registrationNumber);
    if (regKey) {
      const list = regBuckets.get(regKey);
      if (list) list.push(i);
      else regBuckets.set(regKey, [i]);
    }

    const idKey = normalizeIdNumber(rec.idNumber);
    if (idKey) {
      const list = idBuckets.get(idKey);
      if (list) list.push(i);
      else idBuckets.set(idKey, [i]);
    }

    const nameKey = normalizePersonName(rec.birthName);
    const dateKey = (rec.ikrarDate || '').trim();
    if (nameKey && dateKey) {
      const composite = `${nameKey}|${dateKey}`;
      const list = nameDateBuckets.get(composite);
      if (list) list.push(i);
      else nameDateBuckets.set(composite, [i]);
    }
  }

  const recordReasons = new Map<number, Set<DuplicateReason>>();
  const markBucket = (buckets: Map<string, number[]>, reason: DuplicateReason) => {
    for (const indices of buckets.values()) {
      if (indices.length < 2) continue;
      const first = indices[0];
      for (const idx of indices) {
        union(first, idx);
        let set = recordReasons.get(idx);
        if (!set) {
          set = new Set();
          recordReasons.set(idx, set);
        }
        set.add(reason);
      }
    }
  };

  markBucket(regBuckets, 'reg_number');
  markBucket(idBuckets, 'id_number');
  markBucket(nameDateBuckets, 'name_ikrar');

  // Collect clusters with >= 2 records
  const clusterIndices = new Map<number, number[]>();
  for (const idx of recordReasons.keys()) {
    const root = find(idx);
    const list = clusterIndices.get(root);
    if (list) list.push(idx);
    else clusterIndices.set(root, [idx]);
  }

  const groups: DuplicateGroup[] = [];
  const recordMetaMap = new Map<string, DuplicateRecordMeta>();
  const reasonPriority: DuplicateReason[] = ['reg_number', 'id_number', 'name_ikrar'];

  let groupSeq = 1;
  for (const indices of clusterIndices.values()) {
    if (indices.length < 2) continue;

    const groupReasonSet = new Set<DuplicateReason>();
    for (const idx of indices) {
      const rSet = recordReasons.get(idx);
      if (rSet) {
        for (const r of rSet) groupReasonSet.add(r);
      }
    }
    const reasons = reasonPriority.filter((r) => groupReasonSet.has(r));

    const groupRecords = indices.map((idx) => records[idx]);
    // Sort most complete / authoritative record first
    groupRecords.sort((a, b) => {
      const scoreDiff =
        scoreCertificateCompleteness(b).totalScore - scoreCertificateCompleteness(a).totalScore;
      if (scoreDiff !== 0) return scoreDiff;
      return Date.parse(b.updatedAt || b.createdAt || '') - Date.parse(a.updatedAt || a.createdAt || '');
    });

    const groupId = `dup-group-${groupSeq}`;
    groupSeq += 1;

    const recommendedKeepId = groupRecords[0].id;
    groups.push({
      groupId,
      records: groupRecords,
      recommendedKeepId,
      reasons,
    });

    for (const rec of groupRecords) {
      recordMetaMap.set(rec.id, {
        groupId,
        reasons,
        groupSize: groupRecords.length,
      });
    }
  }

  // Sort groups: registration number duplicates first, then largest groups
  groups.sort((a, b) => {
    const aHasReg = a.reasons.includes('reg_number') ? 1 : 0;
    const bHasReg = b.reasons.includes('reg_number') ? 1 : 0;
    if (bHasReg !== aHasReg) return bHasReg - aHasReg;
    return b.records.length - a.records.length;
  });

  const totalInvolvedRows = groups.reduce((acc, g) => acc + g.records.length, 0);
  const removableCount = groups.reduce((acc, g) => acc + (g.records.length - 1), 0);

  return {
    groups,
    recordMetaMap,
    totalInvolvedRows,
    removableCount,
  };
}

/**
 * Safely merges any non-empty missing metadata (Drive folder, pas foto, gender, NIK, etc.)
 * from discarded duplicate rows into the record the admin chose to keep.
 */
export function mergeDuplicateRecords(
  kept: CertificateRecord,
  discarded: CertificateRecord[]
): CertificateRecord {
  let merged: CertificateRecord = { ...kept };

  for (const dup of discarded) {
    if (!merged.birthPlace.trim() && dup.birthPlace.trim()) {
      merged.birthPlace = dup.birthPlace;
    }
    if (!merged.birthDateText.trim() && dup.birthDateText.trim()) {
      merged.birthDateText = dup.birthDateText;
    }
    if (!merged.address.trim() && dup.address.trim()) {
      merged.address = dup.address;
    }
    if ((!merged.idNumber.trim() || merged.idNumber.trim() === '-') && dup.idNumber.trim()) {
      merged.idNumber = dup.idNumber;
    }
    if (!merged.gender && dup.gender) {
      merged.gender = dup.gender;
    }
    if (
      (!merged.formerReligion.trim() || merged.formerReligion.trim() === '-') &&
      dup.formerReligion.trim()
    ) {
      merged.formerReligion = dup.formerReligion;
    }
    if (!merged.pengurusName.trim() && dup.pengurusName.trim()) {
      merged.pengurusName = dup.pengurusName;
    }
    if (!merged.saksiName.trim() && dup.saksiName.trim()) {
      merged.saksiName = dup.saksiName;
    }
    if (!merged.driveFolderUrl && dup.driveFolderUrl) {
      merged.driveFolderUrl = dup.driveFolderUrl;
      merged.driveFolderId = merged.driveFolderId || dup.driveFolderId;
    }
    if (
      (!merged.driveUploadedFiles || merged.driveUploadedFiles.length === 0) &&
      dup.driveUploadedFiles &&
      dup.driveUploadedFiles.length > 0
    ) {
      merged.driveUploadedFiles = dup.driveUploadedFiles;
    }
    if (!merged.photoDataUrl && dup.photoDataUrl) {
      merged.photoDataUrl = dup.photoDataUrl;
      merged.photoPosition = dup.photoPosition !== 'none' ? dup.photoPosition : 'bottom-left';
    }
    if (merged.source !== 'sheet' && dup.source === 'sheet') {
      merged.source = 'sheet';
    }
  }

  merged.updatedAt = new Date().toISOString();
  return merged;
}
