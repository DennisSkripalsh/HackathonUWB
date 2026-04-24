const { createClient } = require("@supabase/supabase-js");

const SUPABASE_URL = "https://pummgziabdgoxyhjiybg.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB1bW1nemlhYmRnb3h5aGppeWJnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcwNTc5ODYsImV4cCI6MjA5MjYzMzk4Nn0.mlpZ2ezSgkO-5_R67f_MCdaLeYlhMkLeebCStOYpPmU";
const CHANNEL = "call:demo";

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
