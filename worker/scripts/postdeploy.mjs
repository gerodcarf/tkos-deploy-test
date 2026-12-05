// Runs in Workers Builds after `wrangler deploy`. Probes what the build's own Cloudflare token can do,
// without printing any secret: (1) set TOKEN_WRAP_KEY once if it is missing, (2) mint a one-time claim
// code into KV and print only a link, so the owner can find it in their own build log.
import { execFileSync } from "node:child_process";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const wrangler = (args, input) => execFileSync("npx", ["wrangler", ...args], { input, encoding: "utf8", stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
const step = (name, run) => { try { const r = run(); console.log(`[tkos-setup] ${name}: ok${r ? " (" + r + ")" : ""}`); } catch (e) { console.log(`[tkos-setup] ${name}: FAILED ${String(e.stderr || e.message).split("\n").filter(Boolean).slice(-2).join(" | ")}`); } };
step("list secrets", () => {
  const names = JSON.parse(wrangler(["secret", "list", "--format", "json"])).map((s) => s.name);
  if (names.includes("TOKEN_WRAP_KEY")) return "TOKEN_WRAP_KEY already set";
  wrangler(["secret", "put", "TOKEN_WRAP_KEY"], randomBytes(32).toString("hex"));
  return "TOKEN_WRAP_KEY generated and set";
});
step("claim code", () => {
  const code = randomBytes(16).toString("base64url");
  const hash = createHash("sha256").update(code).digest("hex");
  wrangler(["kv", "key", "put", "--binding", "OAUTH_KV", "--remote", "claim", hash, "--ttl", "3600"]);
  const host = (readFileSync(".deploy.log", "utf8").match(/https:\/\/([\w.-]+\.workers\.dev)/) || [])[1] || "<your-worker>.<your-subdomain>.workers.dev";
  console.log(`[tkos-setup] open https://${host}/setup#${code} within an hour to finish setup`);
  return "stored hashed in KV";
});
console.log(`[tkos-setup] build env names: ${Object.keys(process.env).filter((k) => /CLOUDFLARE|WORKERS|CF_/.test(k)).sort().join(", ")}`);
