import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

// Exact 210mm x 330mm (F4 / Folio) certificate dimensions
export const CERT_WIDTH_MM = 210;
export const CERT_HEIGHT_MM = 330;

function waitForImages(container: HTMLElement): Promise<void> {
  const images = Array.from(container.querySelectorAll('img'));
  return Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete && img.naturalWidth > 0) {
            resolve();
            return;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          window.setTimeout(done, 2500);
        })
    )
  ).then(() => undefined);
}

export function buildPdfFilename(registrationNumber: string, birthName: string): string {
  const regSafe = (registrationNumber || 'DRAFT')
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, '_');
  const nameSafe = (birthName || 'MUALAF')
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 40);
  return `Sertifikat_${regSafe}_${nameSafe}.pdf`;
}

async function renderCertificateToJsPdf(element: HTMLElement): Promise<jsPDF> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }
  await waitForImages(element);

  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.setTimeout(resolve, 60);
    });
  });

  const canvas = await html2canvas(element, {
    scale: 2.5,
    useCORS: true,
    allowTaint: true,
    backgroundColor: '#ffffff',
    logging: false,
    width: element.offsetWidth,
    height: element.offsetHeight,
    scrollX: 0,
    scrollY: 0,
  });

  const imgData = canvas.toDataURL('image/jpeg', 0.96);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [CERT_WIDTH_MM, CERT_HEIGHT_MM],
    compress: true,
  });

  pdf.addImage(imgData, 'JPEG', 0, 0, CERT_WIDTH_MM, CERT_HEIGHT_MM, undefined, 'FAST');
  return pdf;
}

export async function downloadCertificatePdf(
  element: HTMLElement,
  filename: string
): Promise<void> {
  const pdf = await renderCertificateToJsPdf(element);
  pdf.save(filename);
}

export async function generateCertificatePdfBlob(element: HTMLElement): Promise<Blob> {
  const pdf = await renderCertificateToJsPdf(element);
  return pdf.output('blob');
}
