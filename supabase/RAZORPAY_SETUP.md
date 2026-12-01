# Razorpay payment backend (preparation)

The customer website is hosted on GitHub Pages, so Razorpay secrets must never be placed in browser JavaScript or committed to this repository.

## Edge Function
Source: `supabase/functions/razorpay-payments/index.ts`

Actions:
- `create_order`: requires a signed-in customer, loads their own order from Supabase, and creates a Razorpay order using the database total.
- `verify_payment`: validates Razorpay's HMAC signature, fetches the payment from Razorpay, checks order ID, INR amount and captured status, then marks that customer's order Paid / Online.

The function intentionally does not create customer orders. The existing `create_customer_order` RPC remains the source of truth for inventory, order items and totals.

## Not live yet
This is source-code preparation only. It is not deployed and Online Payment must remain disabled until the merchant account and bank settlement account are approved and the secrets are configured.

## Deploy after merchant onboarding
1. Use the authorised business owner/parent or guardian to complete merchant onboarding and bank verification.
2. In Supabase Edge Functions secrets, set:
   - `RAZORPAY_KEY_ID`
   - `RAZORPAY_KEY_SECRET`
   - Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions.
3. Deploy: `supabase functions deploy razorpay-payments`
4. Test only with Razorpay Test Mode credentials first. Never use a real payment for initial testing.
5. Before enabling the Online option in checkout, connect the Razorpay Checkout flow to this function and test success, failure, cancellation, duplicate callbacks and order ownership.

Never expose the Razorpay Key Secret or Supabase service-role key in GitHub, HTML, or browser JavaScript.
