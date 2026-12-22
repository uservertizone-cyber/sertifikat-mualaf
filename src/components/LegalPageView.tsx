import React from 'react';
import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';
import { MQC_PORTAL_LOGO_URL } from '../data/seedRegionals';

export type LegalPageKind = 'privacy' | 'terms';

interface LegalPageViewProps {
  kind: LegalPageKind;
  onNavigate: (target: 'home' | LegalPageKind) => void;
}

export const LegalPageView: React.FC<LegalPageViewProps> = ({ kind, onNavigate }) => {
  const isPrivacy = kind === 'privacy';

  return (
    <div className="min-h-screen bg-mqc-50/70 flex flex-col justify-between text-slate-800">
      <div className="h-1.5 w-full bg-mqc-600" />

      <header className="bg-white/95 border-b border-mqc-200/80 sticky top-0 z-20 backdrop-blur-md">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="inline-flex items-center gap-2 text-sm font-semibold text-mqc-900 hover:text-mqc-700"
          >
            <ArrowLeft className="w-4 h-4" />
            Kembali ke MQC Certify
          </button>

          <div className="flex items-center gap-2 text-xs font-semibold">
            <button
              type="button"
              onClick={() => onNavigate('privacy')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                isPrivacy
                  ? 'bg-mqc-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Kebijakan Privasi
            </button>
            <button
              type="button"
              onClick={() => onNavigate('terms')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                !isPrivacy
                  ? 'bg-mqc-600 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Syarat Layanan
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <article className="bg-white border border-mqc-200/80 rounded-3xl p-6 sm:p-9 shadow-[0_8px_28px_rgba(29,63,23,0.05)] space-y-6">
          <div className="flex items-center gap-3.5 pb-5 border-b border-slate-200">
            <img
              src={MQC_PORTAL_LOGO_URL}
              alt="Logo Yayasan Mualaf Quran Center Indonesia"
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/assets/template/watermark_logo.png';
              }}
              className="w-12 h-12 object-contain shrink-0"
            />
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-mqc-700">
                {isPrivacy ? (
                  <ShieldCheck className="w-3.5 h-3.5" />
                ) : (
                  <FileText className="w-3.5 h-3.5" />
                )}
                <span>MQC Certify · Yayasan Mualaf Quran Center Indonesia</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-mqc-950 mt-0.5">
                {isPrivacy
                  ? 'Kebijakan Privasi (Privacy Policy)'
                  : 'Syarat & Ketentuan Layanan (Terms of Service)'}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Berlaku efektif mulai 2026 · Website: sertifikat-mualaf.vercel.app &amp; mualaf.net
              </p>
            </div>
          </div>

          {isPrivacy ? (
            <div className="space-y-5 text-sm leading-relaxed text-slate-700">
              <section className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">1. Tentang Aplikasi</h2>
                <p>
                  <strong>MQC Certify</strong> adalah sistem internal resmi milik{' '}
                  <strong>Yayasan Mualaf Quran Center (MQC) Indonesia</strong> untuk pencatatan
                  administrasi ikrar syahadat, penerbitan sertifikat mualaf, dan pengarsipan
                  dokumen pendukung bagi pengurus Pusat serta cabang Regional resmi di seluruh
                  Indonesia.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">
                  2. Informasi yang Kami Kumpulkan dari Login Google
                </h2>
                <p>
                  Saat pengurus masuk menggunakan tombol <strong>Masuk dengan Akun Google</strong>,
                  aplikasi hanya membaca informasi profil dasar Google Anda:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>Nama tampilan (display name) dan alamat email Google untuk verifikasi akses pengurus Pusat atau Regional.</li>
                  <li>Foto profil akun Google (opsional) untuk ditampilkan pada sesi aktif.</li>
                  <li>
                    Akses Google Drive / Google Sheets hanya diminta apabila pengurus secara
                    eksplisit mengaktifkan mode koneksi Google API langsung, dan digunakan semata-mata
                    untuk membaca/menyimpan arsip sertifikat pada folder serta spreadsheet resmi MQC.
                  </li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">
                  3. Penggunaan &amp; Perlindungan Data
                </h2>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    Data mualaf dan berkas dokumen (KTP, KK, identitas pendukung, dan PDF sertifikat)
                    hanya digunakan untuk keperluan administrasi resmi Yayasan MQC Indonesia.
                  </li>
                  <li>
                    Pengurus Regional hanya memiliki akses untuk melihat data dan berkas yang
                    diunggah oleh wilayah regionalnya masing-masing.
                  </li>
                  <li>
                    Token akses Google tidak pernah disimpan permanen di penyimpanan browser
                    (<code>localStorage</code>) dan tidak pernah dibagikan kepada pihak ketiga mana
                    pun.
                  </li>
                  <li>
                    Kami tidak menjual, menyewakan, atau memperdagangkan data pengguna maupun data
                    Google kepada pihak ketiga.
                  </li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">
                  4. Kepatuhan Google API Services User Data Policy
                </h2>
                <p>
                  Penggunaan dan pemindahan informasi yang diterima dari Google API oleh MQC Certify
                  mematuhi <em>Google API Services User Data Policy</em>, termasuk persyaratan{' '}
                  <em>Limited Use</em>.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">5. Kontak &amp; Penghapusan Data</h2>
                <p>
                  Untuk pertanyaan privasi, pencabutan akses akun, atau permintaan penghapusan data,
                  hubungi Admin Pusat Yayasan Mualaf Quran Center Indonesia melalui email:{' '}
                  <a
                    href="mailto:mualafqurancenter@gmail.com"
                    className="font-semibold text-mqc-700 hover:underline"
                  >
                    mualafqurancenter@gmail.com
                  </a>{' '}
                  atau kunjungi{' '}
                  <a
                    href="https://mualaf.net"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-mqc-700 hover:underline"
                  >
                    mualaf.net
                  </a>
                  .
                </p>
              </section>
            </div>
          ) : (
            <div className="space-y-5 text-sm leading-relaxed text-slate-700">
              <section className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">1. Ketentuan Penggunaan</h2>
                <p>
                  Layanan <strong>MQC Certify</strong> disediakan khusus bagi pengurus resmi Pusat
                  dan Regional <strong>Yayasan Mualaf Quran Center (MQC) Indonesia</strong>. Dengan
                  mengakses dan menggunakan aplikasi ini, Anda menyetujui untuk mematuhi seluruh
                  aturan administrasi dan kerahasiaan data mualaf.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">
                  2. Tanggung Jawab Akun &amp; Kerahasiaan Data
                </h2>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    Pengurus wajib menjaga kerahasiaan akun Google, password portal regional, dan
                    tautan berkas identitas mualaf.
                  </li>
                  <li>
                    Pengurus bertanggung jawab atas keakuratan data yang diinput ke dalam formulir
                    sertifikat syahadat sebelum diterbitkan dan diarsipkan.
                  </li>
                  <li>
                    Dilarang menyebarluaskan dokumen identitas mualaf (KTP, KK, Paspor) di luar
                    keperluan administrasi resmi Yayasan MQC Indonesia.
                  </li>
                </ul>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">
                  3. Integrasi Google &amp; Ketersediaan Layanan
                </h2>
                <p>
                  MQC Certify terintegrasi dengan layanan Google (Google Sign-In, Google Sheets, dan
                  Google Drive) untuk sinkronisasi database dan pengarsipan berkas. Akses setiap
                  regional diatur sepenuhnya oleh Admin Pusat Yayasan MQC Indonesia dan dapat
                  dinonaktifkan sewaktu-waktu apabila diperlukan.
                </p>
              </section>

              <section className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">4. Kontak Resmi</h2>
                <p>
                  Pertanyaan terkait penggunaan sistem dapat disampaikan kepada Admin Pusat MQC
                  melalui email{' '}
                  <a
                    href="mailto:mualafqurancenter@gmail.com"
                    className="font-semibold text-mqc-700 hover:underline"
                  >
                    mualafqurancenter@gmail.com
                  </a>
                  .
                </p>
              </section>
            </div>
          )}
        </article>
      </main>

      <footer className="py-5 text-center text-xs text-slate-500 px-4">
        Yayasan Mualaf Quran Center Indonesia · mualaf.net
      </footer>
    </div>
  );
};
