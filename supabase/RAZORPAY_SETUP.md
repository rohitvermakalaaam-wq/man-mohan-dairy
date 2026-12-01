# Razorpay payment backend (preparation)

The customer website is hosted on GitHub Pages. Razorpay secrets must never be placed in browser JavaScript or committed to this repository.

## Source files
- Edge Function: `supabase/functions/razorpay-payments/index.ts`
- Database migration: `supabase/migrations/20261201000100_razorpay_payment_attempts.sql`

## What the backend does
- Requires a valid signed-in Supabase customer.
- Loads the order from the database and uses its database total.
- Saves one Razorpay order attempt per store order in a server-only table.
- Reuses the saved Razorpay order ID for retries.
- Verifies the signature using the order ID saved by the server (not the browser-supplied ID).
- Fetches the Razorpay order and payment, checks order ownership metadata, amount, currency and captured status.
- Calls a database function that atomically marks the payment attempt and store order as paid.

The payment_attempts table has RLS enabled and no browser policies. Only the Edge Function's server-side service credentials can access it.

## Not live yet
This is source-code preparation only. The SQL migration has NOT been run and the Edge Function has NOT been deployed. Online Payment must remain disabled until an authorised business owner/parent or guardian completes merchant onboarding and the test integration has been validated.

## Setup after authorised merchant onboarding
1. Review and run the SQL migration in the Supabase SQL Editor.
2. In Supabase Edge Function Secrets, set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` using Test Mode credentials first. Supabase injects its own URL and server-side secret-key environment variables.
3. Deploy with Supabase CLI: `supabase functions deploy razorpay-payments`.
4. Connect the customer checkout to the deployed function and Razorpay Checkout. Do not enable the Online Payment radio until this is complete.
5. Test success, failure, cancellation, duplicate callbacks and order ownership using Test Mode only.

Never expose the Razorpay Key Secret or Supabase secret/service-role key in GitHub, HTML, or browser JavaScript.
