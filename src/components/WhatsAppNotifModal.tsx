import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  MessageCircle,
  RotateCcw,
  UserCheck,
  X,
} from 'lucide-react';
import {
  type AdminWaNotificationPayload,
  buildAdminNotificationMessage,
  buildAdminWhatsAppHref,
  formatIndonesianDateTime,
  MQC_ADMIN_WA_DISPLAY,
} from '../utils/whatsappNotification';

interface WhatsAppNotifModalProps {
  payload: AdminWaNotificationPayload;
  onClose: () => void;
  onDownloadPdf?: () => void;
  isGeneratingPdf?: boolean;
  savedConfirmationBanner?: string;
}

export const WhatsAppNotifModal: React.FC<WhatsAppNotifModalProps> = ({
  payload,
  onClose,
  onDownloadPdf,
  isGeneratingPdf = false,
  savedConfirmationBanner,
}) => {
  const defaultMessage = useMemo(() => buildAdminNotificationMessage(payload), [payload]);
  const [messageText, setMessageText] = useState(defaultMessage);
  const [copied, setCopied] = useState(false);

  const regionalLabel = payload.regional
    ? `${payload.regional.name} (${payload.regional.code})`
    : payload.data.regionalCode;
  const sentTimestamp = useMemo(
    () => formatIndonesianDateTime(payload.sentAt),
    [payload.sentAt]
  );
  const waHref = useMemo(() => buildAdminWhatsAppHref(messageText), [messageText]);
  const isEdited = messageText !== defaultMessage;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = messageText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-xl bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl shadow-xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-mqc-100 text-mqc-800 flex items-center justify-center shrink-0">
              <MessageCircle className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Konfirmasi Japri WA ke Admin MQC
              </h3>
              <p className="text-xs text-slate-500">
                Tujuan WhatsApp Admin MQC:{' '}
                <strong className="font-mono text-mqc-800">{MQC_ADMIN_WA_DISPLAY}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog notifikasi"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-xl hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
          {/* Post-Save Success Banner + Direct PDF Download */}
          {savedConfirmationBanner && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-2.5">
              <div className="flex items-start gap-2 text-emerald-950">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  <div className="font-bold text-emerald-900">
                    Data Tersimpan — Sertifikat Siap Diunduh
                  </div>
                  <p className="text-[11px] text-emerald-900/90 leading-relaxed">
                    {savedConfirmationBanner}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onDownloadPdf && (
                  <button
                    type="button"
                    disabled={isGeneratingPdf}
                    onClick={onDownloadPdf}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors disabled:opacity-60"
                  >
                    {isGeneratingPdf ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    {isGeneratingPdf ? 'Menyiapkan PDF...' : 'Download PDF Sertifikat'}
                  </button>
                )}
                {payload.driveFolderUrl && (
                  <a
                    href={payload.driveFolderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] text-xs font-semibold text-emerald-900 bg-white border border-emerald-300 hover:bg-emerald-100/70 rounded-xl transition-colors"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Buka Folder Drive
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Sender & Timestamp Summary */}
          <div className="p-3.5 bg-mqc-50/80 border border-mqc-200/80 rounded-2xl grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex items-start gap-2">
              <UserCheck className="w-4 h-4 text-mqc-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500">Pengirim Laporan</div>
                <div className="font-semibold text-mqc-950 truncate">
                  Tim Regional {regionalLabel}
                </div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Clock className="w-4 h-4 text-mqc-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[11px] text-slate-500">Tanggal &amp; Jam Kirim</div>
                <div className="font-semibold text-slate-900 tabular-nums">
                  {sentTimestamp.fullLabel}
                </div>
              </div>
            </div>
          </div>

          {/* Formatted WhatsApp Japri Preview (Editable) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="wa-japri-preview" className="font-semibold text-slate-700">
                Format Pesan Japri WhatsApp (Link Download PDF Tersemat)
              </label>
              {isEdited && (
                <button
                  type="button"
                  onClick={() => setMessageText(defaultMessage)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-mqc-700 hover:underline"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset Format
                </button>
              )}
            </div>
            <textarea
              id="wa-japri-preview"
              rows={13}
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              className="w-full p-3.5 text-xs leading-relaxed font-mono bg-slate-50 border border-slate-200 rounded-2xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-mqc-600/20 focus:border-mqc-600 focus:bg-white"
            />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors whitespace-nowrap"
          >
            {copied ? (
              <Check className="w-4 h-4 text-mqc-700" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            {copied ? 'Pesan Tersalin' : 'Salin Pesan Japri'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 min-h-[44px] text-xs font-medium text-slate-600 hover:text-slate-900 rounded-xl"
            >
              Tutup
            </button>
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-mqc-600 hover:bg-mqc-700 rounded-xl transition-colors whitespace-nowrap shadow-xs"
            >
              <MessageCircle className="w-4 h-4" />
              Kirim WA Admin ({MQC_ADMIN_WA_DISPLAY})
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

