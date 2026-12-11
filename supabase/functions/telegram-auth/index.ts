import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});

async function hmac(key: Uint8Array, message: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(message)));
}
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

async function verifyTelegramInitData(initData: string, botToken: string) {
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!receivedHash || !Number.isFinite(authDate)) throw new Error("Invalid Telegram initData");
  if (Math.abs(Date.now() / 1000 - authDate) > 60 * 60 * 24) throw new Error("Telegram login expired. Reopen the Mini App.");
  params.delete("hash");
  const dataCheckString = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secretKey = await hmac(new TextEncoder().encode("WebAppData"), botToken);
  const calculatedHash = hex(await hmac(secretKey, dataCheckString));
  if (calculatedHash.length !== receivedHash.length) throw new Error("Telegram signature mismatch");
  let diff = 0;
  for (let i = 0; i < calculatedHash.length; i++) diff |= calculatedHash.charCodeAt(i) ^ receivedHash.charCodeAt(i);
  if (diff !== 0) throw new Error("Telegram signature mismatch");
  const rawUser = params.get("user");
  if (!rawUser) throw new Error("Telegram user data is missing");
  return { user: JSON.parse(rawUser), startParam: params.get("start_param") || "" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const botToken = Deno.env.get("BOT_TOKEN");
    const authSecret = Deno.env.get("AUTH_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!botToken || !authSecret || !supabaseUrl || !anonKey || !serviceKey) {
      return json({ error: "Server secrets are not configured. Set BOT_TOKEN and AUTH_SECRET in Supabase." }, 500);
    }
    const body = await req.json();
    if (typeof body.initData !== "string" || !body.initData) return json({ error: "Open this app inside Telegram." }, 400);
    const { user: tgUser, startParam } = await verifyTelegramInitData(body.initData, botToken);
    if (!tgUser?.id || !tgUser?.first_name) return json({ error: "Telegram user data is incomplete" }, 400);

    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const publicClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const email = `tg-${tgUser.id}@onlymoney.local`;
    const password = hex(await hmac(new TextEncoder().encode(authSecret), `only-money-user:${tgUser.id}`));

    const created = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { telegram_id: String(tgUser.id) },
    });
    if (created.error && !/already|exists|registered/i.test(created.error.message)) {
      throw new Error(`Could not create account: ${created.error.message}`);
    }
    const signedIn = await publicClient.auth.signInWithPassword({ email, password });
    if (signedIn.error || !signedIn.data.session || !signedIn.data.user) {
      throw new Error(`Could not start app session: ${signedIn.error?.message || "No session returned"}`);
    }
    const authUser = signedIn.data.user;
    const profile = await admin.from("profiles").select("id").eq("id", authUser.id).maybeSingle();
    if (profile.error) throw profile.error;
    if (!profile.data) {
      const inserted = await admin.from("profiles").insert({
        id: authUser.id, tg_id: tgUser.id, username: tgUser.username || null,
        first_name: tgUser.first_name, photo_url: tgUser.photo_url || null,
      });
      if (inserted.error && inserted.error.code !== "23505") throw inserted.error;
      if (!inserted.error && startParam) {
        const referral = await admin.rpc("apply_referral", { u: authUser.id, code: startParam });
        if (referral.error) throw referral.error;
      }
    } else {
      const updated = await admin.from("profiles").update({
        username: tgUser.username || null, first_name: tgUser.first_name,
        photo_url: tgUser.photo_url || null,
      }).eq("id", authUser.id);
      if (updated.error) throw updated.error;
    }
    return json({ access_token: signedIn.data.session.access_token, refresh_token: signedIn.data.session.refresh_token });
  } catch (error) {
    console.error("telegram-auth error", error);
    return json({ error: error instanceof Error ? error.message : "Authentication failed" }, 400);
  }
});
