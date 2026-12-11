import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Not signed in" }, 401);
    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const botToken = Deno.env.get("BOT_TOKEN");
    if (!url || !anonKey || !serviceKey || !botToken) return json({ error: "Server secrets are not configured" }, 500);

    const userClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Session invalid. Reopen the Mini App." }, 401);
    const body = await req.json();
    if (typeof body.task_id !== "string") return json({ error: "Task id is required" }, 400);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profile, error: profileError } = await admin.from("profiles").select("tg_id,banned").eq("id", user.id).single();
    if (profileError || !profile || profile.banned) return json({ error: "Account unavailable" }, 403);
    const { data: task, error: taskError } = await admin.from("tasks").select("chat_id,url,kind,active").eq("id", body.task_id).single();
    if (taskError || !task || !task.active || !["channel", "group"].includes(task.kind) || !task.chat_id) {
      return json({ error: "Task unavailable" }, 400);
    }
    const telegramResponse = await fetch(`https://api.telegram.org/bot${botToken}/getChatMember?chat_id=${encodeURIComponent(task.chat_id)}&user_id=${encodeURIComponent(String(profile.tg_id))}`);
    const telegramResult = await telegramResponse.json();
    if (!telegramResponse.ok || !telegramResult.ok) return json({ error: "Bot cannot check membership. Make the bot an administrator in that channel/group." }, 400);
    if (!["member", "administrator", "creator"].includes(telegramResult.result?.status)) {
      return json({ error: "Join the channel/group first, then tap Verify." }, 400);
    }
    const { error: rewardError } = await admin.rpc("grant_task", { u: user.id, p_task: body.task_id });
    if (rewardError) return json({ error: rewardError.message }, 400);
    return json({ ok: true });
  } catch (error) {
    console.error("verify-join error", error);
    return json({ error: error instanceof Error ? error.message : "Verification failed" }, 500);
  }
});
