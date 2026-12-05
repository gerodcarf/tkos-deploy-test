interface Env {
  DB: D1Database; LEDGER: D1Database; OAUTH_KV: KVNamespace; ASSETS: Fetcher;
  LOGIN_TRIES: RateLimit; TOKEN_WRAP_KEY?: string; OWNER_NAME: string;
}
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/status") {
      const tables = async (db: D1Database) => (await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite_%' AND name <> 'd1_migrations'").all<{ name: string }>()).results.map((r) => r.name);
      const lastCron = await env.DB.prepare("SELECT value FROM setup WHERE key = 'last_cron'").first<string>("value").catch(() => null);
      return Response.json({
        host: url.host,
        vault_tables: await tables(env.DB).catch((e) => `error: ${e}`),
        ledger_tables: await tables(env.LEDGER).catch((e) => `error: ${e}`),
        kv_reachable: (await env.OAUTH_KV.list({ limit: 1 }).then(() => true).catch(() => false)),
        claim_waiting: (await env.OAUTH_KV.get("claim")) !== null,
        token_wrap_key_set: Boolean(env.TOKEN_WRAP_KEY && env.TOKEN_WRAP_KEY.length >= 32),
        rate_limiter: (await env.LOGIN_TRIES.limit({ key: "status" })).success,
        last_cron: lastCron,
      });
    }
    if (url.pathname === "/setup" && request.method === "POST") {
      const code = await request.text();
      const stored = await env.OAUTH_KV.get("claim");
      const hash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)));
      if (!stored || stored !== hash) return Response.json({ claimed: false }, { status: 403 });
      await env.OAUTH_KV.delete("claim");
      return Response.json({ claimed: true });
    }
    if (url.pathname === "/setup") {
      return new Response(`<!doctype html><meta charset="utf-8"><title>Claim</title><p id="r">Checking…</p><script>
fetch("/setup",{method:"POST",body:location.hash.slice(1)}).then(r=>r.json()).then(j=>{document.getElementById("r").textContent=j.claimed?"Claimed: the one-time code worked.":"Code not accepted.";history.replaceState(null,"","/setup")})</script>`, { headers: { "content-type": "text/html; charset=utf-8" } });
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    await env.DB.prepare("INSERT INTO setup (key, value) VALUES ('last_cron', ?1) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(new Date().toISOString()).run();
  },
} satisfies ExportedHandler<Env>;
