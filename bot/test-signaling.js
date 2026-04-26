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

// Same fallback pattern as bot-caller.js — hardcoded values match the
// app's supabaseClient.ts so you can run this diagnostic without
// setting up .env.local first. Override via env if you have a
// different project.
const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://pummgziabdgoxyhjiybg.supabase.co";
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB1bW1nemlhYmRnb3h5aGppeWJnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcwNTc5ODYsImV4cCI6MjA5MjYzMzk4Nn0.mlpZ2ezSgkO-5_R67f_MCdaLeYlhMkLeebCStOYpPmU";
const CHANNEL = process.env.SUPABASE_SIGNALING_CHANNEL || "call:demo";

console.log(`Using project: ${SUPABASE_URL}`);
console.log(`Channel: ${CHANNEL}`);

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
