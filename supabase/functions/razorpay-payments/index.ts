// Supabase Edge Function: razorpay-payments
// Deploy with: supabase functions deploy razorpay-payments
// Required secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET.
// Supabase injects SUPABASE_URL and SUPABASE_SECRET_KEYS.

import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://rohitvermakalaaam-wq.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseSecretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const serviceKey = supabaseSecretKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const razorpayKeyId = Deno.env.get("RAZORPAY_KEY_ID");
    const razorpaySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
    if (!supabaseUrl || !serviceKey || !razorpayKeyId || !razorpaySecret) {
      return json({ error: "Payment gateway is not configured yet." }, 503);
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return json({ error: "Please sign in first." }, 401);
    }

    const adminDb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const userDb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await userDb.auth.getUser();
    if (userError || !userData.user) return json({ error: "Invalid session." }, 401);

    const body = await req.json();
    const action = body?.action;
    const orderId = body?.order_id;
    if (!orderId || !["create_order", "verify_payment"].includes(action)) {
      return json({ error: "Invalid payment request." }, 400);
    }

    const { data: order, error: orderError } = await adminDb
      .from("orders")
      .select("id, customer_id, total_amount, status, payment_status")
      .eq("id", orderId)
      .eq("customer_id", userData.user.id)
      .maybeSingle();

    if (orderError) throw orderError;
    if (!order) return json({ error: "Order not found." }, 404);
    if (String(order.status).toLowerCase() === "cancelled") {
      return json({ error: "Cancelled orders cannot be paid." }, 409);
    }
    if (String(order.payment_status).toLowerCase() === "paid") {
      return json({ error: "This order is already marked as paid." }, 409);
    }

    const amountPaise = Math.round(Number(order.total_amount) * 100);
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
      return json({ error: "Invalid order amount." }, 400);
    }

    const basic = btoa(`${razorpayKeyId}:${razorpaySecret}`);

    if (action === "create_order") {
      const { data: existingAttempt, error: attemptReadError } = await adminDb
        .from("payment_attempts")
        .select("razorpay_order_id, amount_paise, currency, status")
        .eq("order_id", order.id)
        .eq("customer_id", userData.user.id)
        .maybeSingle();

      if (attemptReadError) throw attemptReadError;
      if (existingAttempt) {
        if (Number(existingAttempt.amount_paise) !== amountPaise ||
            existingAttempt.currency !== "INR" ||
            existingAttempt.status !== "created") {
          return json({ error: "A payment attempt already exists for this order." }, 409);
        }
        return json({
          key_id: razorpayKeyId,
          razorpay_order_id: existingAttempt.razorpay_order_id,
          amount: amountPaise,
          currency: "INR",
        });
      }

      const response = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          Authorization: `Basic ${basic}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: "INR",
          receipt: `mmd-${order.id}`,
          notes: { supabase_order_id: String(order.id) },
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        console.error("Razorpay order creation failed", result?.error?.code);
        return json({ error: "Could not start online payment." }, 502);
      }

      const { error: attemptInsertError } = await adminDb
        .from("payment_attempts")
        .insert({
          order_id: order.id,
          customer_id: userData.user.id,
          razorpay_order_id: result.id,
          amount_paise: amountPaise,
          currency: "INR",
          status: "created",
        });

      if (attemptInsertError) {
        // Handle a concurrent request by reusing the single saved attempt.
        const { data: savedAttempt, error: savedAttemptError } = await adminDb
          .from("payment_attempts")
          .select("razorpay_order_id, amount_paise, currency, status")
          .eq("order_id", order.id)
          .eq("customer_id", userData.user.id)
          .maybeSingle();
        if (savedAttemptError || !savedAttempt ||
            Number(savedAttempt.amount_paise) !== amountPaise ||
            savedAttempt.currency !== "INR" ||
            savedAttempt.status !== "created") {
          throw attemptInsertError;
        }
        return json({
          key_id: razorpayKeyId,
          razorpay_order_id: savedAttempt.razorpay_order_id,
          amount: amountPaise,
          currency: "INR",
        });
      }

      return json({
        key_id: razorpayKeyId,
        razorpay_order_id: result.id,
        amount: result.amount,
        currency: result.currency,
      });
    }

    const paymentId = body?.razorpay_payment_id;
    const razorpayOrderId = body?.razorpay_order_id;
    const signature = body?.razorpay_signature;
    if (!paymentId || !razorpayOrderId || !signature) {
      return json({ error: "Missing payment verification details." }, 400);
    }

    const { data: attempt, error: attemptError } = await adminDb
      .from("payment_attempts")
      .select("razorpay_order_id, amount_paise, currency, status")
      .eq("order_id", order.id)
      .eq("customer_id", userData.user.id)
      .maybeSingle();

    if (attemptError) throw attemptError;
    if (!attempt || attempt.status !== "created" ||
        attempt.razorpay_order_id !== razorpayOrderId ||
        Number(attempt.amount_paise) !== amountPaise ||
        attempt.currency !== "INR") {
      return json({ error: "No matching pending payment attempt was found." }, 409);
    }

    // Use the Razorpay order ID stored by our server, never an untrusted client value.
    const expectedSignature = await hmacHex(
      razorpaySecret,
      `${attempt.razorpay_order_id}|${paymentId}`,
    );
    if (!safeEqual(expectedSignature, String(signature))) {
      return json({ error: "Payment signature verification failed." }, 400);
    }

    const razorpayOrderResponse = await fetch(
      `https://api.razorpay.com/v1/orders/${encodeURIComponent(razorpayOrderId)}`,
      { headers: { Authorization: `Basic ${basic}` } },
    );
    const razorpayOrder = await razorpayOrderResponse.json();
    if (!razorpayOrderResponse.ok ||
        Number(razorpayOrder.amount) !== amountPaise ||
        razorpayOrder.currency !== "INR" ||
        String(razorpayOrder.notes?.supabase_order_id) !== String(order.id)) {
      return json({ error: "Gateway order does not match this store order." }, 409);
    }

    const paymentResponse = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
      { headers: { Authorization: `Basic ${basic}` } },
    );
    const payment = await paymentResponse.json();
    if (!paymentResponse.ok ||
        payment.order_id !== razorpayOrderId ||
        Number(payment.amount) !== amountPaise ||
        payment.currency !== "INR" ||
        payment.status !== "captured") {
      return json({ error: "Payment is not captured or does not match this order." }, 409);
    }

    const { data: updated, error: updateError } = await adminDb.rpc(
      "mark_razorpay_order_paid",
      {
        p_order_id: order.id,
        p_customer_id: userData.user.id,
        p_razorpay_order_id: attempt.razorpay_order_id,
        p_payment_id: paymentId,
        p_amount_paise: amountPaise,
      },
    );

    if (updateError) throw updateError;
    if (!updated?.success) {
      return json({ error: updated?.message ?? "Order payment could not be updated." }, 409);
    }

    return json({ verified: true, order_id: order.id, payment_status: "Paid" });
  } catch (error) {
    console.error("razorpay-payments error", error);
    return json({ error: "Payment service encountered an error." }, 500);
  }
});
