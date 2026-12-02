// Supabase Edge Function: razorpay-payments
// Deploy with: supabase functions deploy razorpay-payments
// Required server-side secrets: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET.
// Never expose the Razorpay Key Secret or Supabase service key to the browser.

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

  let userDb: ReturnType<typeof createClient> | null = null;
  let createdOrderId: number | null = null;
  let cleanupNeeded = false;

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
    userDb = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userError } = await userDb.auth.getUser();
    if (userError || !userData.user) return json({ error: "Invalid session." }, 401);

    const body = await req.json();
    const action = body?.action;
    const basic = btoa(`${razorpayKeyId}:${razorpaySecret}`);

    // Create a genuine Online Payment order using the customer's JWT.
    // The database wrapper reuses the existing COD order logic atomically,
    // then changes the new order's payment_method before commit.
    if (action === "create_online_order") {
      const { data: newOrderId, error: createError } = await userDb.rpc(
        "create_online_customer_order",
        {
          p_items: body?.items,
          p_delivery_instructions: body?.delivery_instructions ?? null,
        },
      );

      if (createError) {
        console.error("Online order creation failed", createError.message);
        return json({ error: createError.message || "Could not create your order." }, 400);
      }

      createdOrderId = Number(newOrderId);
      if (!Number.isSafeInteger(createdOrderId) || createdOrderId <= 0) {
        return json({ error: "The order could not be created." }, 500);
      }
      cleanupNeeded = true;

      const { data: order, error: orderError } = await adminDb
        .from("orders")
        .select("id, customer_id, total_amount, status, payment_status, payment_method")
        .eq("id", createdOrderId)
        .eq("customer_id", userData.user.id)
        .maybeSingle();

      if (orderError) throw orderError;
      if (!order || order.payment_method !== "Online Payment" ||
          order.status !== "Pending" || order.payment_status !== "Pending") {
        throw new Error("New online order could not be validated.");
      }

      const amountPaise = Math.round(Number(order.total_amount) * 100);
      if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
        throw new Error("Invalid order amount.");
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

      if (!response.ok || !result?.id) {
        console.error("Razorpay order creation failed", result?.error?.code);
        throw new Error("Could not start online payment. Your order will be cancelled.");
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
        console.error("Payment attempt save failed", attemptInsertError.message);
        throw new Error("Could not save the payment attempt. Your order will be cancelled.");
      }

      cleanupNeeded = false;
      return json({
        order_id: order.id,
        key_id: razorpayKeyId,
        razorpay_order_id: result.id,
        amount: amountPaise,
        currency: "INR",
      });
    }

    if (action !== "verify_payment") {
      return json({ error: "Invalid payment request." }, 400);
    }

    const orderId = body?.order_id;
    const paymentId = body?.razorpay_payment_id;
    const razorpayOrderId = body?.razorpay_order_id;
    const signature = body?.razorpay_signature;

    if (!orderId || !paymentId || !razorpayOrderId || !signature) {
      return json({ error: "Missing payment verification details." }, 400);
    }

    const { data: order, error: orderError } = await adminDb
      .from("orders")
      .select("id, customer_id, total_amount, status, payment_status, payment_method")
      .eq("id", orderId)
      .eq("customer_id", userData.user.id)
      .maybeSingle();

    if (orderError) throw orderError;
    if (!order) return json({ error: "Order not found." }, 404);
    if (order.payment_method !== "Online Payment") {
      return json({ error: "This order was not created for online payment." }, 409);
    }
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

    const expectedSignature = await hmacHex(
      razorpaySecret,
      `${attempt.razorpay_order_id}|${paymentId}`,
    );
    if (!safeEqual(expectedSignature, String(signature))) {
      return json({ error: "Payment signature verification failed." }, 400);
    }

    const razorpayOrderResponse = await fetch(
      `https://api.razorpay.com/v1/orders/${encodeURIComponent(attempt.razorpay_order_id)}`,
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
        payment.order_id !== attempt.razorpay_order_id ||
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

    // If online order creation succeeded but the gateway setup did not,
    // cancel through the customer's authenticated RPC. Its existing trigger
    // restores tracked stock and milk stock exactly as it does for COD.
    if (cleanupNeeded && createdOrderId && userDb) {
      const { error: cancelError } = await userDb.rpc(
        "cancel_customer_order",
        { p_order_id: createdOrderId },
      );
      if (cancelError) {
        console.error("Online order cleanup failed", cancelError.message);
      }
    }

    return json({
      error: error instanceof Error
        ? error.message
        : "Payment service encountered an error.",
    }, 500);
  }
});
