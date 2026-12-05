# WhatsApp ordering platform guide

## Customer workflow

1. Customers browse products, categories, brands or profession-based shortcuts.
2. Catalogue items can be added and adjusted without opening the product page.
3. Missing products can be added as custom items with quantity, unit, brand, size and notes.
4. Contractors can paste an original material list into the order request.
5. The browser saves the list locally, so refreshing or reopening the site does not remove it.
6. Customers enter contact and fulfilment details and place an order request without an account.
7. The request is stored as a draft quotation before WhatsApp opens.
8. The customer presses Send in WhatsApp. The site never claims automatic delivery.

## WhatsApp configuration

The click-to-chat recipient is `SHOP.whatsapp` in `apps/web/src/config/shop.ts`. Store the number as country code plus digits only, without spaces or `+`.

The current mode uses the official `wa.me` click-to-chat link. Automatic Cloud API notifications remain disabled until Meta credentials, an approved recipient and approved message templates are available. Never add credentials to frontend environment variables.

## Product import

Download `apps/web/public/templates/product-bulk-import-template.xlsx`. Product name and category are the only required fields. Brand, variant, unit, SKU, price, MRP, description, image URL and notes are optional. Blank prices mean price on confirmation. Blank images use the category-safe placeholder.

The template is ready for data preparation. Automated workbook ingestion into the catalogue is not yet connected to an admin upload action.

## Admin workflow

Staff use `/admin-login`; it is not linked from the customer storefront. New public requests appear in Quotations as draft quotations. Staff can review the customer details, material list and requested items before adding prices and progressing the quotation workflow.

The original order/inventory/procurement/reporting modules remain available to authorised roles. Public `/login` redirects to the shop so customers are never asked to create an account.

## Local setup

```bash
npm install
npm run dev --workspace=@hardware-erp/web -- --port 3001
```

The API and database setup remains documented in the repository README. The storefront requires `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_TENANT_ID` in `apps/web/.env.local`.

## Verified in this update

- Production web build and TypeScript checks pass.
- 136 API tests and 39 web tests pass.
- Homepage, custom-item creation, units, specifications, local persistence, customer login removal and private staff login were verified in the rendered site.
- The import workbook was rendered and checked for formula errors.

## Remaining limitations

- Automatic WhatsApp delivery requires official Meta credentials and approvals and is not enabled.
- The confirmation view supports browser print/save-as-PDF; a server-generated PDF file and protected public tracking link are not yet implemented.
- Reference photo/document upload from the guest order form needs secure object storage and malware/file validation before launch.
- Catalogue Excel ingestion, bulk product creation UI, product editing and category administration still need an admin implementation.
- Material lists are preserved verbatim. Automatic parsing is optional and should not become a dependency for order submission.
- Full quotation editing, customer approval links and final invoice handoff need additional admin/API work.

## Production launch checklist

- Configure the real domain, shop address, GSTIN, delivery areas and operating rules.
- Confirm the WhatsApp recipient and test click-to-chat on Android, iOS and desktop.
- Configure PostgreSQL, Redis, API secrets, backups and HTTPS.
- Add spam protection and duplicate submission safeguards to public order requests.
- Add protected object storage before enabling customer uploads.
- Complete product import and quotation pricing workflows.
- Run mobile accessibility, privacy, cancellation, shipping and tax reviews.
