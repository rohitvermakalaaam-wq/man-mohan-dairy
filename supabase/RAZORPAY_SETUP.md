# Razorpay payment backend — deployment checklist

The customer website is hosted at https://rohitvermakalaaam-wq.github.io/man-mohan-dairy/.
Razorpay secrets must never be placed in browser JavaScript or committed to this repository.

## Source files
- Edge Function: `supabase/functions/razorpay-payments/index.ts`
- Database migrations: `supabase/migrations/20261201000100_razorpay_payment_attempts.sql` and `supabase/migrations/20261202000100_online_customer_order.sql`

## Database status
The owner has confirmed that the payment-attempt migration ran successfully in the Supabase SQL Editor on 2026-12-02. It creates the server-only `payment_attempts` table and the restricted `mark_razorpay_order_paid` RPC. The separate online-order wrapper migration has now been added to the repository but has NOT yet been run.

## What the backend does
- Requires a valid signed-in Supabase customer.
- Loads the customer's own order and uses the database total.
- Saves one Razorpay order attempt per store order in a server-only table.
- Reuses the saved Razorpay order ID for retries.
- Verifies the signature using the order ID saved by the server (not the browser-supplied ID).
- Fetches the Razorpay order and payment, checks order ownership metadata, amount, currency and captured status.
- Calls a database function that atomically marks the payment attempt and store order as paid.
- Restricts browser CORS to the GitHub Pages origin for this website.

## Deployment (not yet completed)
1. An authorised adult/guardian who manages the business must create or access the Razorpay account and obtain **Test Mode** API credentials. Never paste the Key Secret into chat or GitHub.
2. In Supabase Dashboard, open **Project Settings / Edge Functions / Secrets** (menu wording may vary) and add:
   - `RAZORPAY_KEY_ID`
   - `RAZORPAY_KEY_SECRET`
3. Run the new SQL migration in the Supabase SQL Editor, then deploy this function from a trusted computer with the Supabase CLI linked to this project:
   ```sh
   supabase functions deploy razorpay-payments
   ```
   Or use the Supabase Dashboard Edge Functions editor/deployment flow if available for the project.
4. Confirm the deployed function responds to an authenticated request and that secrets are available server-side.

## Important: checkout is deliberately not enabled yet
The existing customer order RPC creates **Cash on Delivery** orders. This Edge Function currently creates/verifies a Razorpay payment for an existing order; it does not yet create a new Online-payment order atomically with the store's existing stock deduction and order-item logic.

Therefore:
- Keep Online Payment disabled in `app.js`.
- Do not create a COD order first and then launch Razorpay as a workaround; a cancelled/failed payment could leave an unintended COD order.
- Before enabling Online Payment, run `20261202000100_online_customer_order.sql`. It creates `create_online_customer_order`, a restricted wrapper that calls the existing `create_customer_order` and changes only the new order's payment method to `Online Payment` inside the same transaction. This reuses existing server-side price validation, stock locking/deduction, order-item insertion, milk triggers, and rollback guarantees without replacing the COD function. The updated Edge Function calls this RPC using the authenticated customer's JWT, then creates and saves the Razorpay order attempt. If gateway setup fails, it attempts to cancel the newly-created pending order through the customer's authenticated `cancel_customer_order` RPC so the existing cancellation trigger restores stock. The Edge Function source has been committed but is not deployed yet.
- Test success, failure, cancellation, duplicate callbacks, and ownership checks with Test Mode only.
- Keep COD working throughout.

Never expose the Razorpay Key Secret or Supabase secret/service-role key in HTML, browser JavaScript, or GitHub. Never mark an order Paid based only on a browser callback; the server must verify the captured payment.
