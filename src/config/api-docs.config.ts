import type { NestJSReferenceConfiguration } from '@scalar/nestjs-api-reference';

const faviconSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
  '<rect width="64" height="64" rx="16" fill="#0e7490"/>' +
  '<path d="M32 9C25 21 18 28 18 39a14 14 0 0 0 28 0C46 28 39 21 32 9Z" fill="#fff"/>' +
  '</svg>';

export const apiDocsDescription =
  'Kontrak API Banyu Bening untuk aplikasi restoran. Identity, access control, staff management, restaurant master data, public catalog, table QR, customer ordering QR, payment Tunai/QRIS manual, settlement FEFO, snapshot HPP, cashier fulfillment, inventory/BOM, transactional outbox, realtime invalidation, health monitoring, dan integration foundation tersedia; shift, void, refund, struk, KDS, dan payment gateway berada pada milestone berikutnya.';

export const scalarConfig: NestJSReferenceConfiguration = {
  url: '/openapi.json',
  pageTitle: 'Banyu Bening | Referensi API',
  favicon: `data:image/svg+xml,${encodeURIComponent(faviconSvg)}`,
  theme: 'default',
  customCss: `
    .light-mode {
      --scalar-color-accent: #0e7490;
      --scalar-background-accent: #cffafe;
      --scalar-button-1: #0e7490;
      --scalar-button-1-hover: #155e75;
    }
    .dark-mode {
      --scalar-color-accent: #67e8f9;
      --scalar-background-accent: #164e63;
      --scalar-button-1: #0e7490;
      --scalar-button-1-hover: #0891b2;
    }
  `,
};
