import React from 'react';
import type { CertificateFormData } from '../types/mqc';
import { formatIkrarDateParts } from '../utils/certificateUtils';

interface CertificatePreviewProps {
  data: CertificateFormData;
  registrationNumber: string;
  id?: string;
}

export const CertificatePreview: React.FC<CertificatePreviewProps> = ({
  data,
  registrationNumber,
  id = 'printable-certificate',
}) => {
  const ikrarParts = formatIkrarDateParts(data.ikrarDate, data.sundayWord);
  const lokasiIkrar = data.ikrarLocation.trim() || 'Yogyakarta, Indonesia';
  const hasUploadedPhoto = Boolean(data.photoDataUrl);
  const showTopRightPhoto = hasUploadedPhoto && data.photoPosition === 'top-right';
  const showBottomLeftPhoto = hasUploadedPhoto && data.photoPosition === 'bottom-left';

  const birthNameDisplay = data.birthName.trim() || '';
  const birthPlaceDisplay = data.birthPlace.trim() || '';
  const birthDateDisplay = data.birthDateText.trim() || '';
  const addressDisplay = data.address.trim() || '';
  const formerReligionDisplay = data.formerReligion.trim() || '';
  const idNumberDisplay = data.idNumber.trim() || '';

  const signatureColCount = data.showKuaColumn ? 4 : 3;

  return (
    <div
      id={id}
      className="font-cert-anteb relative bg-white text-stone-950 select-text mx-auto shadow-lg print:shadow-none flex flex-col overflow-hidden"
      style={{
        width: '210mm',
        height: '330mm',
        padding: '3.6mm 3.3mm 3.4mm 3.3mm',
        boxSizing: 'border-box',
      }}
    >
      {/* Top Official Calm Green Banner + Logo + Title + White Registration Pill */}
      <div className="relative w-full shrink-0">
        <img
          src="/assets/template/header_banner.png"
          alt="Header Yayasan Mualaf Quran Center Indonesia"
          referrerPolicy="no-referrer"
          className="w-full h-auto block"
        />
        {/* Dynamic Registration Number centered inside the white rounded pill box */}
        <div
          className="absolute flex items-center justify-center px-3"
          style={{
            left: '26%',
            right: '26%',
            top: '84.2%',
            height: '13.3%',
          }}
        >
          <div className="text-[10pt] font-bold tracking-[0.015em] text-stone-950 whitespace-nowrap leading-none">
            <span>Registration Number: </span>
            <span className="tabular-nums">{registrationNumber}</span>
          </div>
        </div>
      </div>

      {/* Middle Area: Left Gold Border + Main Content Canvas + Right Gold Border */}
      <div className="relative flex-1 flex min-h-0">
        {/* Left Ornamental Gold Border (exact proportion: 8.9mm) */}
        <div className="w-[8.8mm] shrink-0 overflow-hidden pt-[1.5mm]">
          <img
            src="/assets/template/left_border.png"
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-top block"
          />
        </div>

        {/* Center White Content Area (measured margins: 11.5mm inner -> 23.6mm total page margin) */}
        <div className="relative flex-1 min-w-0 px-[11.5mm] pt-[3.2mm] pb-[1.2mm] flex flex-col justify-between overflow-hidden">
          {/* Centered Subtle MQC Watermark Logo */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-0"
          >
            <img
              src="/assets/template/watermark_logo.png"
              alt=""
              referrerPolicy="no-referrer"
              className="w-[114mm] h-auto object-contain opacity-[0.08]"
              style={{ transform: 'translateY(-10mm)' }}
            />
          </div>

          {/* Foreground Certificate Content (flex-1 min-h-0 so disclaimer strip below is NEVER pushed off or clipped) */}
          <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-between">
            {/* Block 1: Opening Phrase & Biodata */}
            <div>
              <div className="relative mb-[2.2mm]">
                <div className="text-center text-[9.8pt] leading-[1.3] text-stone-950">
                  <div className="font-bold tracking-[0.01em]">
                    Saya, yang bertanda tangan dibawah ini :
                  </div>
                  <div className="text-[8.8pt] text-stone-800 mt-[0.3mm]">
                    <span className="italic">I, the undersigned</span>{' '}
                    <span className="text-stone-400 mx-0.5">|</span> 我是以下签名者
                  </div>
                </div>

                {/* Optional Top-Right Pas Foto */}
                {showTopRightPhoto && (
                  <div className="absolute right-0 top-0 w-[19.5mm] h-[25.5mm] border-[1.5px] border-stone-950 bg-white overflow-hidden">
                    <img
                      src={data.photoDataUrl}
                      alt="Pas Foto Mualaf"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>

              {/* Biodata Table (Indented cleanly to match 40.6mm left visual axis of reference PDF) */}
              <div className={showTopRightPhoto ? 'pl-[8mm] pr-[23mm]' : 'pl-[15mm] pr-[2mm]'}>
                <table className="w-full border-collapse text-[9.1pt] leading-[1.24]">
                  <tbody>
                    <tr>
                      <td className="py-[0.95mm] pr-2 w-[31%] align-top">
                        <div className="font-bold text-stone-950 leading-[1.15]">Nama Lahir</div>
                        <div className="text-[7.8pt] text-stone-800 leading-[1.15]">
                          <span className="italic">Birth Name</span> | 姓名
                        </div>
                      </td>
                      <td className="py-[0.95mm] w-[3.5%] align-top font-bold text-stone-950 text-center">
                        :
                      </td>
                      <td className="py-[0.95mm] pl-1 w-[65.5%] align-top font-bold text-stone-950 uppercase tracking-[0.015em]">
                        {birthNameDisplay}
                      </td>
                    </tr>

                    <tr>
                      <td className="py-[0.95mm] pr-2 align-top">
                        <div className="font-bold text-stone-950 leading-[1.15]">Tempat Lahir</div>
                        <div className="text-[7.8pt] text-stone-800 leading-[1.15]">
                          <span className="italic">Place of Birth</span> | 出生地
                        </div>
                      </td>
                      <td className="py-[0.95mm] align-top font-bold text-stone-950 text-center">
                        :
                      </td>
                      <td className="py-[0.95mm] pl-1 align-top font-bold text-stone-950 uppercase tracking-[0.015em]">
                        {birthPlaceDisplay}
                      </td>
                    </tr>

                    <tr>
                      <td className="py-[0.95mm] pr-2 align-top">
                        <div className="font-bold text-stone-950 leading-[1.15]">Tanggal Lahir</div>
                        <div className="text-[7.8pt] text-stone-800 leading-[1.15]">
                          <span className="italic">Date of Birth</span> | 出生日期
                        </div>
                      </td>
                      <td className="py-[0.95mm] align-top font-bold text-stone-950 text-center">
                        :
                      </td>
                      <td className="py-[0.95mm] pl-1 align-top font-bold text-stone-950 uppercase tracking-[0.015em] tabular-nums">
                        {birthDateDisplay}
                      </td>
                    </tr>

                    <tr>
                      <td className="py-[0.95mm] pr-2 align-top">
                        <div className="font-bold text-stone-950 leading-[1.15]">Alamat</div>
                        <div className="text-[7.8pt] text-stone-800 leading-[1.15]">
                          <span className="italic">Address</span> | 地址
                        </div>
                      </td>
                      <td className="py-[0.95mm] align-top font-bold text-stone-950 text-center">
                        :
                      </td>
                      <td className="py-[0.95mm] pl-1 align-top font-bold text-stone-950 uppercase whitespace-pre-line leading-[1.26] tracking-[0.01em]">
                        {addressDisplay}
                      </td>
                    </tr>

                    {!data.hideFormerReligion && (
                      <tr>
                        <td className="py-[0.95mm] pr-2 align-top">
                          <div className="font-bold text-stone-950 leading-[1.15]">
                            Agama Sebelumnya
                          </div>
                          <div className="text-[7.8pt] text-stone-800 leading-[1.15]">
                            <span className="italic">Former Religion</span> | 原宗教
                          </div>
                        </td>
                        <td className="py-[0.95mm] align-top font-bold text-stone-950 text-center">
                          :
                        </td>
                        <td className="py-[0.95mm] pl-1 align-top font-bold text-stone-950 uppercase tracking-[0.015em]">
                          {formerReligionDisplay}
                        </td>
                      </tr>
                    )}

                    <tr>
                      <td className="py-[1.15mm] pr-2 align-top font-bold text-stone-950 text-[8.6pt] whitespace-nowrap">
                        NIK | SIM | PASSPORT No.
                      </td>
                      <td className="py-[1.15mm] align-top font-bold text-stone-950 text-center">
                        :
                      </td>
                      <td className="py-[1.15mm] pl-1 align-top font-bold text-stone-950 uppercase tracking-[0.02em] tabular-nums">
                        {idNumberDisplay}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Block 2: Trilingual Statement Paragraphs */}
            <div className="space-y-[2mm] text-stone-950 mt-[2.2mm]">
              {/* Indonesian */}
              <p className="text-[9pt] leading-[1.38] text-justify font-medium">
                Menyatakan bahwa mulai hari ini{' '}
                <strong className="font-bold">
                  {ikrarParts.dayId}, {ikrarParts.dateTwoDigit} {ikrarParts.monthId} tahun{' '}
                  {ikrarParts.year}
                </strong>{' '}
                di <strong className="font-bold">{lokasiIkrar}.</strong> saya memeluk agama Islam
                tanpa ada paksaan dari pihak manapun dan saya dalam keadaan sehat jasmani dan rohani
                dalam menyatakan hal ini, serta disaksikan oleh 2 (dua) orang saksi yang ikut
                bertanda tangan di surat ini, dan semenjak surat ini ditandatangani, saya menyatakan
                meninggalkan semua kepercayaan saya sebelumnya, serta saya menitipkan pengurusan
                jenazah saya agar diurus dan dimakamkan sesuai syariat Islam oleh Mualaf Quran
                Center.
              </p>

              {/* English */}
              <p className="text-[8.1pt] leading-[1.35] italic text-justify text-stone-900">
                Stating that starting today{' '}
                <strong className="font-bold">
                  {ikrarParts.dayEn}, {ikrarParts.monthEn} {ikrarParts.dateOrdinal},{' '}
                  {ikrarParts.year}
                </strong>{' '}
                at <strong className="font-bold">{lokasiIkrar}.</strong> I embraced Islam without
                any coercion from any party whatsoever, and I am in good health physically and
                mentally in stating this, and witnessed by 2 (two) witnesses who took part signed in
                this letter, and since this letter is signed, I declare that I renounce all my
                previous religious beliefs, and I entrust the management of my body to be taken care
                of and buried according to Islamic law by the Mualaf Quran Center.
              </p>

              {/* Mandarin */}
              <p className="text-[7.5pt] leading-[1.38] text-center text-stone-900 px-1">
                声明从今日起(声明书上的日期)，在印度尼西亚我自愿皈依伊斯兰教，没有受到任何人的威胁和强迫,
                我是在身体健康和精神壮态良好的情况下作此声明 ,并且有2位见证人一起在此声明书上签字 ,
                此声明从我签字起生效，我声明从即日起，我放弃之前所有的信仰，在我死后，我的遗体委托伊斯兰教遵照伊斯兰教的教规处理
              </p>
            </div>

            {/* Block 3: Shahadat Section */}
            <div className="text-center mt-[2.2mm]">
              <div className="text-[8.9pt] leading-[1.28] text-stone-950">
                <div className="font-medium">
                  Dan saya menyatakan bersedia untuk mengucapkan kedua kalimat syahadat yaitu:
                </div>
                <div className="text-[8pt] text-stone-800 mt-[0.4mm]">
                  <span className="italic">
                    And I declare wiling to utter two sentences creed, namely
                  </span>{' '}
                  | 二(2)句清真言是我自愿说的:
                </div>
              </div>

              <div
                dir="rtl"
                lang="ar"
                className="font-arabic text-[20.5pt] leading-[1.42] font-bold text-stone-950 my-[1.2mm]"
              >
                أَشْهَدُ أَنْ لَا إِلَهَ إِلَّا اللَّهُ وَأَشْهَدُ أَنَّ مُحَمَّدًا رَسُولُ اللَّهِ
              </div>

              <div className="space-y-[0.85mm] text-stone-950">
                <div className="text-[8.8pt] font-bold leading-[1.28]">
                  &quot; Aku bersaksi bahwa tidak ada tuhan yang patut disembah
                  <br />
                  dan diibadahi dengan benar kecuali Allah, dan ...
                </div>
                <div className="text-[7.3pt] leading-[1.24] text-stone-800">
                  <span className="italic">
                    &quot; I bare witness there is nothing worthy to worship except Allah and...
                  </span>{' '}
                  | 我作证，没有上帝，只有真主是唯一的
                </div>
                <div className="text-[8.8pt] font-bold leading-[1.28] pt-[0.5mm]">
                  ... aku bersaksi bahwa Nabi Muhammad adalah utusan Allah.&quot;
                </div>
                <div className="text-[7.3pt] leading-[1.24] text-stone-800">
                  <span className="italic">
                    I bare witness that Muhammad is the mesenger of Allah.&quot;
                  </span>{' '}
                  | 我作证，穆罕默德是真主的使者
                </div>
              </div>
            </div>

            {/* Block 4: Closing Kemenag Paragraph */}
            <div className="text-center mt-[2mm] px-[2mm]">
              <p className="text-[8.8pt] font-bold leading-[1.32] text-stone-950">
                Demikian surat pernyataan ini saya buat untuk dipergunakan dalam melengkapi
                persyaratan pencatatan dalam Kementrian Agama Republik Indonesia.
              </p>
              <p className="text-[7.3pt] leading-[1.3] text-stone-800 mt-[0.9mm]">
                <span className="italic">
                  So I&apos;ve created this statement to be used in completing the listing
                  requirements in the Ministry of Religious Affairs of the Republic of Indonesia
                </span>{' '}
                | 这份声明是递交印度尼西亚共和国宗教委员会
              </p>
            </div>

            {/* Block 5: Signatures + Clean Pas Foto Box + Materai */}
            <div className="mt-auto pt-[2.2mm] pb-[1.5mm] flex items-end gap-[3.5mm]">
              {/* Bottom-Left Clean Photo Box */}
              {data.photoPosition !== 'top-right' && (
                <div className="shrink-0 pb-[6.5mm]">
                  <div className="w-[19mm] h-[24.5mm] border-[1.6px] border-stone-950 bg-white flex flex-col items-center justify-center overflow-hidden text-center">
                    {showBottomLeftPhoto && (
                      <img
                        src={data.photoDataUrl}
                        alt="Pas Foto Mualaf"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Signature Columns */}
              <div
                className={`flex-1 grid gap-[3mm] text-center text-[8.3pt] ${
                  signatureColCount === 4 ? 'grid-cols-4' : 'grid-cols-3'
                }`}
              >
                {/* Column 1: Yang Menyatakan */}
                <div className="flex flex-col items-center justify-between min-h-[33mm]">
                  <div>
                    <div className="font-bold text-stone-950 text-[8.6pt] leading-[1.18]">
                      Yang Menyatakan
                    </div>
                    <div className="text-[7pt] text-stone-800 leading-[1.18] mt-[0.4mm]">
                      <span className="italic">Statement maker</span> | 当事人
                    </div>
                  </div>
                  <div className="my-0.5 w-[16mm] h-[10mm] border-[1.2px] border-stone-900 bg-white/90 flex flex-col items-center justify-center text-[5.4pt] font-semibold leading-[1.1] text-stone-950">
                    <span>Materai</span>
                    <span>10.000</span>
                    <span>Duty Stamp</span>
                  </div>
                  <div className="w-full">
                    {birthNameDisplay ? (
                      <div className="font-bold text-stone-950 uppercase text-[7.8pt] leading-tight pb-[0.8mm] border-b border-dotted border-stone-500">
                        {birthNameDisplay}
                      </div>
                    ) : (
                      <div className="border-b border-dotted border-stone-500 w-11/12 mx-auto h-3.5" />
                    )}
                  </div>
                </div>

                {/* Column 2: Pengurus */}
                <div className="flex flex-col items-center justify-between min-h-[33mm]">
                  <div>
                    <div className="font-bold text-stone-950 text-[8.6pt] leading-[1.18]">
                      Pengurus
                    </div>
                    <div className="text-[7pt] text-stone-800 leading-[1.18] mt-[0.4mm]">
                      <span className="italic">Team</span> | 经办人
                    </div>
                  </div>
                  <div className="h-[10mm]" />
                  <div className="w-full">
                    {data.pengurusName.trim() ? (
                      <div className="font-bold text-stone-950 uppercase text-[7.8pt] leading-tight pb-[0.8mm] border-b border-dotted border-stone-500">
                        {data.pengurusName.trim()}
                      </div>
                    ) : (
                      <div className="border-b border-dotted border-stone-500 w-11/12 mx-auto h-3.5" />
                    )}
                  </div>
                </div>

                {/* Column 3: Saksi */}
                <div className="flex flex-col items-center justify-between min-h-[33mm]">
                  <div>
                    <div className="font-bold text-stone-950 text-[8.6pt] leading-[1.18]">Saksi</div>
                    <div className="text-[7pt] text-stone-800 leading-[1.18] mt-[0.4mm]">
                      <span className="italic">Witness</span> | 见证人
                    </div>
                  </div>
                  <div className="h-[10mm]" />
                  <div className="w-full">
                    {data.saksiName.trim() ? (
                      <div className="font-bold text-stone-950 uppercase text-[7.8pt] leading-tight pb-[0.8mm] border-b border-dotted border-stone-500">
                        {data.saksiName.trim()}
                      </div>
                    ) : (
                      <div className="border-b border-dotted border-stone-500 w-11/12 mx-auto h-3.5" />
                    )}
                  </div>
                </div>

                {/* Column 4: KUA */}
                {data.showKuaColumn && (
                  <div className="flex flex-col items-center justify-between min-h-[33mm]">
                    <div>
                      <div className="font-bold text-stone-950 text-[8.6pt] leading-[1.18]">KUA</div>
                      <div className="text-[6.7pt] text-stone-800 leading-[1.2] mt-[0.4mm]">
                        <span className="italic">Religious Affairs Office</span>
                        <br />
                        宗教事务办公室
                      </div>
                    </div>
                    <div className="h-[8mm]" />
                    <div className="w-full">
                      <div className="border-b border-dotted border-stone-500 w-11/12 mx-auto h-3.5" />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Mandatory Footnote Disclaimer pinned cleanly above the green footer banner on EVERY certificate (past & future) */}
          <div className="relative z-10 shrink-0 text-center text-[7.8pt] font-semibold italic text-stone-900 tracking-[0.01em] pt-[1.4mm] pb-[1.2mm] border-t border-stone-200/80 bg-white/95">
            *sertifikat ini tidak diperuntukan untuk mencari sumbangan atau bantuan dalam bentuk
            apapun
          </div>
        </div>

        {/* Right Ornamental Gold Border (exact proportion: 8.9mm) */}
        <div className="w-[8.8mm] shrink-0 overflow-hidden pt-[1.5mm]">
          <img
            src="/assets/template/right_border.png"
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-top block"
          />
        </div>
      </div>

      {/* Bottom Official Green Footer Banner */}
      <div className="w-full shrink-0">
        <img
          src="/assets/template/footer_banner.png"
          alt="Footer Yayasan Mualaf Quran Center Indonesia"
          referrerPolicy="no-referrer"
          className="w-full h-auto block"
        />
      </div>
    </div>
  );
};
