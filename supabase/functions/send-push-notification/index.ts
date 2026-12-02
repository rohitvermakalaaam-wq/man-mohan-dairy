// Supabase Database Webhook receiver for INSERT events on public.notifications.
// Configure this function with JWT verification disabled and protect it using
// PUSH_WEBHOOK_SECRET in the x-push-webhook-secret header.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const expectedSecret = Deno.env.get("PUSH_WEBHOOK_SECRET") ?? "";
    const suppliedSecret = req.headers.get("x-push-webhook-secret") ?? "";
    if (!expectedSecret || suppliedSecret.length !== expectedSecret.length) {
      return json({ error: "Unauthorized" }, 401);
    }
    let mismatch = 0;
    for (let i = 0; i < expectedSecret.length; i++) {
      mismatch |= expectedSecret.charCodeAt(i) ^ suppliedSecret.charCodeAt(i);
    }
    if (mismatch !== 0) return json({ error: "Unauthorized" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
      JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
    const publicKey = Deno.env.get("WEB_PUSH_VAPID_PUBLIC_KEY") ?? "";
    const privateKey = Deno.env.get("WEB_PUSH_VAPID_PRIVATE_KEY") ?? "";
    const subject = Deno.env.get("WEB_PUSH_SUBJECT") ?? "mailto:admin@manmohandairy.example";

    if (!supabaseUrl || !serviceKey || !publicKey || !privateKey) {
      return json({ error: "Push service is not configured." }, 503);
    }

    const payload = await req.json();
    const record = payload?.record;
    if (payload?.type !== "INSERT" || payload?.table !== "notifications" ||
        payload?.schema !== "public" || !record?.user_id) {
      return json({ ignored: true });
    }

    const db = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: subscriptions, error } = await db
      .from("push_subscriptions")
      .select("endpoint,subscription")
      .eq("user_id", record.user_id);

    if (error) throw error;
    if (!subscriptions?.length) {
      await db.from("push_delivery_logs").insert({
        notification_id: String(record.id ?? ""),
        user_id: record.user_id,
        attempted: 0,
        sent: 0,
        failed: 0,
        expired: 0,
        status: "no_devices",
        error_summary: "No registered devices."
      });
      return json({ sent: 0, reason: "No registered devices." });
    }

    webpush.setVapidDetails(subject, publicKey, privateKey);

    const message = JSON.stringify({
      title: record.title || "Man Mohan Dairy",
      body: record.message || "Your order has an update.",
      order_id: record.order_id || null,
      url: "/man-mohan-dairy/dashboard.html",
      tag: record.order_id ? "mmd-order-" + record.order_id : "mmd-notification-" + record.id
    });

    let sent = 0;
    const expired: string[] = [];
    const failureCodes: number[] = [];
    const results = await Promise.allSettled(subscriptions.map(async (item) => {
      try {
        await webpush.sendNotification(item.subscription, message, { TTL: 60 * 60 });
        sent++;
      } catch (error) {
        const statusCode = (error as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) expired.push(item.endpoint);
        else { failureCodes.push(statusCode ?? 0); console.error("Push delivery failed", statusCode ?? "unknown"); }
      }
    }));

    if (expired.length) {
      await db.from("push_subscriptions").delete().in("endpoint", expired);
    }

    const failed = Math.max(0, results.length - sent - expired.length);
    const deliveryStatus = sent === results.length
      ? "sent"
      : sent > 0
        ? "partial"
        : expired.length === results.length
          ? "expired"
          : "failed";
    const { error: logError } = await db.from("push_delivery_logs").insert({
      notification_id: String(record.id ?? ""),
      user_id: record.user_id,
      attempted: results.length,
      sent,
      failed,
      expired: expired.length,
      status: deliveryStatus,
      error_summary: failureCodes.length
        ? "Push provider status codes: " + [...new Set(failureCodes)].join(", ")
        : null
    });
    if (logError) console.error("Could not save push delivery log", logError.message);

    return json({ sent, failed, expired: expired.length, attempted: results.length });
  } catch (error) {
    console.error("send-push-notification error", error);
    return json({ error: "Push notification delivery failed." }, 500);
  }
});
