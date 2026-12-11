# ONLY MONEY — Telegram Mini App

This folder is a Vite + React + TypeScript frontend, a Supabase SQL schema, and two Supabase Edge Functions.

## 1) Supabase database

1. Create a Supabase project.
2. Open **SQL Editor → New query**.
3. Paste the complete contents of `supabase/schema.sql` and run it once on a new/empty project.
4. In **Table Editor → tasks**, replace the example `example.com` URLs and `@YOUR_CHANNEL` / `@YOUR_GROUP` values with your real links and Telegram chat IDs. Keep the bot as an administrator in each channel/group so Telegram can check membership.
5. In **Authentication → Providers**, make sure Email provider is enabled (the app uses a private synthetic email per Telegram user; no email is sent).

> The SQL file is intended for a fresh project. Do not run it repeatedly on a database that already has these tables; it uses `CREATE TABLE` statements rather than migrations.

## 2) Edge Functions

Deploy these two folders as Supabase Edge Functions:

- `supabase/functions/telegram-auth/index.ts` — validates Telegram Mini App `initData` and issues a Supabase session.
- `supabase/functions/verify-join/index.ts` — checks channel/group membership through Telegram before awarding the task.

Using Supabase CLI from a computer/terminal:

```sh
npm install
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set BOT_TOKEN=YOUR_BOTFATHER_TOKEN AUTH_SECRET=YOUR_RANDOM_SECRET
npx supabase functions deploy telegram-auth --no-verify-jwt
npx supabase functions deploy verify-join
```

Generate a long random `AUTH_SECRET` (at least 32 random bytes). Never put `BOT_TOKEN`, `AUTH_SECRET`, or the Supabase `service_role` key in the frontend `.env` file. Supabase provides the `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` environment variables to Edge Functions.

If using the Supabase Dashboard instead of the CLI, create each function with the exact name above, paste the matching `index.ts`, then deploy. Set `BOT_TOKEN` and `AUTH_SECRET` under **Project Settings → Edge Functions → Secrets**.

## 3) Frontend setup

1. Install Node.js on a computer or use a trusted online development environment.
2. Copy `.env.example` to `.env`.
3. Fill in only these public frontend values:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_BOT_USERNAME=your_bot_username_without_at
VITE_APP_SHORTNAME=your_mini_app_short_name
```

4. Install and build:

```sh
npm install
npm run build
```

5. Publish the generated `dist/` folder to an HTTPS host such as Vercel, Netlify, or Cloudflare Pages.

## 4) Telegram BotFather

1. Create a bot with `/newbot` and save its token as the Supabase Edge Function secret `BOT_TOKEN`.
2. Use `/newapp`, select the bot, and set the deployed HTTPS URL.
3. Set `VITE_BOT_USERNAME` to the bot username (without `@`). Set `VITE_APP_SHORTNAME` to the exact Mini App short name from BotFather.
4. Add the bot as an administrator in each channel/group task so `getChatMember` can verify membership.

## 5) Make the first user an admin

Open the Mini App once using your Telegram account. In Supabase SQL Editor, run this query with your own numeric Telegram user ID:

```sql
update public.profiles set is_admin = true where tg_id = YOUR_TELEGRAM_ID;
```

Do not share your Telegram ID if you do not want to; it is only needed in your own Supabase dashboard.

## Important behavior and limitations

- Telegram `initData` is verified server-side using Telegram's HMAC signature and a 24-hour freshness check.
- The browser uses only the Supabase anon key. The service-role key stays in Supabase Edge Function secrets.
- User rewards and withdrawals are handled by database functions; the frontend does not directly write wallet balances.
- Withdrawal payouts are manual: the admin approves/rejects requests and sends bKash/Nagad payouts outside the app.
- The website/ad task timer confirms elapsed time only. It cannot prove that an ad was actually viewed. Use an ad network's server-side postback if you need verified ad views.
- Add real earning revenue before enabling withdrawals/rewards. Never promise payouts that are not funded.
- Quiz content and app settings are managed through Supabase Table Editor; this build does not include a full quiz/settings editor screen.

## Mobile note

You can upload/edit files and use the Supabase Dashboard from a phone, but building and deploying the Vite frontend is substantially easier in a computer terminal or a cloud IDE. The Mini App must be served over HTTPS and opened from Telegram.
