# EcomRise billing — staged implementation (not deployed)

The existing GitHub Pages PWA uses Supabase Auth and seller records. The original plan catalog displays Startup INR 8,500 (1 month, 80 SKUs, 1 platform), Growth INR 14,000 (2 months, 160 SKUs, 2 platforms), Gold INR 17,000 (3 months, 320 SKUs, 3 platforms). These are **unconfirmed**. The old UI hardcodes an 18% GST surcharge; the draft removes that assumption from new quote and enrollment screens. Existing records are never modified.

## Review and test deployment
Do not merge to main or deploy against production until approved. Use an isolated non-production Supabase project and point a preview HTML copy at that project's publishable URL/key. Create a migration with `supabase migration new billing_invoices` and copy `schema.sql` into that generated migration, then apply it to the test project. The schema creates only new billing objects; it does not alter existing tables. Run advisors and verify privileges on that project. Do not run the schema twice.

Deploy both functions with their config settings; the public webhook verifies the raw HMAC itself. The client function checks the actual authenticated user via Supabase Auth. Server-only credentials belong in Supabase Edge Function Secrets, not in HTML, GitHub, email, or chat:
- BILLING_MODE=test; BILLING_APP_ORIGIN=the exact preview origin (scheme+host, no path or trailing slash)
- RAZORPAY_KEY_ID (rzp_test_...), RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
- RESEND_API_KEY, BILLING_EMAIL_FROM (verified sender; domain verification required)
- Supabase supplies its URL and service-role key at runtime.

Configure a **test** Razorpay webhook for payment.captured at the test project's /functions/v1/razorpay-webhook; set its unique signing secret. Keep test and live credentials/projects separate. No browser success callback can mark an order paid. The webhook signature is checked on the raw bytes, then the payment is re-fetched using the server's Razorpay credentials, validated against the stored order/amount/currency/mode, and captured transactionally. Duplicate or concurrent matching events use the same invoice. PDFs are generated automatically, stored in the private billing table, and returned only after owner/admin authorization. PDF generation and email retry independently of payment capture through webhook retry. Email status means provider submission, not inbox delivery. Duplicate submission uses a provider idempotency key; after 23 hours an unresolved delivery is flagged for manual review. Never re-send without checking provider logs.

## Acceptance checklist (not completed on a deployed instance)
- Confirm all three prices, GST registration, merchant legal name and address. If GST registered, stop: a compliant GST invoice workflow (GSTIN, buyer and place-of-supply details, relevant tax split/rates and credit notes) must be implemented/reviewed before enabling live mode.
- Run `deno test --allow-env supabase/functions/_shared/billing_test.ts` and type check both entrypoints.
- Test anonymous access and an authenticated seller attempting another seller's invoice ID; deny both; admin may read, KAM may not. Verify anon/authenticated have no direct billing writes or reads.
- Test valid test-mode captured payment and compare amount, payment ID, immutable invoice number, PDF and email attachment. Confirm TEST watermark, no real enrollment created.
- Test invalid signature, tampered raw body, wrong amount/order/mode, retry/replay and concurrent duplicate events. Check exactly one stored invoice and one provider submission. Simulate PDF generation/email failure and verify a retry does not create another invoice or service request.
- Test failed/abandoned checkout (no invoice), browser success without webhook (no invoice), mobile PWA download and fresh login.
- Confirm full refund/partial refund/dispute reconciliation and invoice correction/credit-note workflow before production. Not implemented in this draft. Billing history currently lists latest 100 orders, and PDF billing text requires English/Latin ASCII.
- Verify sender domain, email delivery and provider costs. Test charge, refunds, email and RLS before any production release.
- After review, use separate live project credentials and set BILLING_LIVE_CONFIRMED=yes, BILLING_PRODUCTION_REVIEWED=yes, BILLING_GST_STATUS=unregistered only when verified, BILLING_APPROVED_PRICES_PAISE as JSON (Startup, Growth, Gold in integer paise), BILLING_LEGAL_NAME and BILLING_LEGAL_ADDRESS. GST-registered live invoices are deliberately blocked. Switching keys in the same environment with unresolved test orders is not supported. The application does not auto-activate a service plan; it creates a new pending service request only after a verified live payment. This preserves the existing fulfillment workflow.

## Status
Local syntax check for frontend + local HMAC and sample PDF smoke test performed. No production database migrations, function deployments, real payments, or email deliveries were performed. No live secret has been configured. SQL integration, Deno dependency/type validation, real Razorpay sandbox and real email verification remain release gates.
