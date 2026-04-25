const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");

function loadEnvLocal() {
  const envPath = path.resolve(__dirname, "..", ".env.local");
  if (!fs.existsSync(envPath)) {
    return;
  }
  const file = fs.readFileSync(envPath, "utf8");
  for (const rawLine of file.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) {
      continue;
    }
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvLocal();

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const CHANNEL = process.env.SUPABASE_SIGNALING_CHANNEL || "call:demo";

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  console.error("Missing SUPABASE_URL and/or SUPABASE_ANON_KEY.");
  console.error("Set them in .env.local at repo root or export them in your shell.");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function main() {
  const channel = supabase.channel(CHANNEL);

  // Listen for any broadcast messages
  channel.on("broadcast", { event: "test" }, (payload) => {
    console.log("Received broadcast:", payload);
  });

  await channel.subscribe((status) => {
    console.log("Channel status:", status);
  });

  // Wait for subscription to be ready
  await new Promise((resolve) => setTimeout(resolve, 1000));

  // Send a test broadcast
  const result = await channel.send({
    type: "broadcast",
    event: "test",
    payload: { message: "Hello from bot!", timestamp: Date.now() },
  });

  console.log("Send result:", result);
  console.log("Signaling test complete. Waiting 3s for echo...");

  await new Promise((resolve) => setTimeout(resolve, 3000));
  await supabase.removeChannel(channel);
  process.exit(0);
}

main().catch(console.error);
