const fs = require("fs");
const path = require("path");
const nodeDataChannel = require("node-datachannel");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const { sendVoipPush } = require("./send-voip-push");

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

// --- Config ---
const SUPABASE_URL =
  process.env.SUPABASE_URL || "https://pummgziabdgoxyhjiybg.supabase.co";
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB1bW1nemlhYmRnb3h5aGppeWJnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcwNTc5ODYsImV4cCI6MjA5MjYzMzk4Nn0.mlpZ2ezSgkO-5_R67f_MCdaLeYlhMkLeebCStOYpPmU";
const SIGNALING_EVENT = "signaling";
const BOT_PEER_ID = "bot-caller";
const RECEIVER_PEER_ID = process.argv[3] || "device-a";

// VoIP push token for the target device (printed by the app on startup, see Xcode console)
// Set via CLI arg 4, env var, or hardcode here after first run.
const VOIP_DEVICE_TOKEN = process.argv[4] || process.env.VOIP_DEVICE_TOKEN || "";

// Audio file to stream (pass as CLI arg or default)
const audioFile = process.argv[2] || path.join(__dirname, "audio", "ai-voice-sample.wav");

// Opus codec settings
const OPUS_PAYLOAD_TYPE = 111;
const OPUS_SSRC = 42;
const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const FRAME_DURATION_MS = 20;
const SAMPLES_PER_FRAME = (SAMPLE_RATE * FRAME_DURATION_MS) / 1000;

// --- WAV Parser ---
function parseWav(filePath) {
  const buffer = fs.readFileSync(filePath);
  let offset = 12;
  while (offset < buffer.length - 8) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    if (chunkId === "fmt ") {
      const numChannels = buffer.readUInt16LE(offset + 10);
      const sampleRate = buffer.readUInt32LE(offset + 12);
      const bitsPerSample = buffer.readUInt16LE(offset + 22);
      const audioFormat = buffer.readUInt16LE(offset + 8);
      console.log(`WAV: ${sampleRate}Hz, ${numChannels}ch, ${bitsPerSample}bit, format=${audioFormat}`);
    }
    if (chunkId === "data") {
      return buffer.slice(offset + 8, offset + 8 + chunkSize);
    }
    offset += 8 + chunkSize;
  }
  throw new Error("Could not find data chunk in WAV file");
}

// --- Main ---
async function main() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.error("Missing SUPABASE_URL and/or SUPABASE_ANON_KEY.");
    console.error("Set them in .env.local at repo root or export them in your shell.");
    process.exit(1);
  }

  if (!fs.existsSync(audioFile)) {
    console.error(`Audio file not found: ${audioFile}`);
    console.error("Usage: node bot-caller.js [path-to-wav-file] [receiver-peer-id]");
    process.exit(1);
  }

  console.log(`Loading audio: ${audioFile}`);
  const pcmData = parseWav(audioFile);
  console.log(`PCM data: ${pcmData.length} bytes`);
  console.log(`Calling peer: ${RECEIVER_PEER_ID}`);

  const callId = crypto.randomUUID();
  console.log(`Call ID: ${callId}`);

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const peer = new nodeDataChannel.PeerConnection("bot-caller", {
    iceServers: ["stun:stun.l.google.com:19302"],
  });

  const audio = new nodeDataChannel.Audio("audio", "SendOnly");
  audio.addOpusCodec(OPUS_PAYLOAD_TYPE);
  audio.addSSRC(OPUS_SSRC, "bot-audio");

  const track = peer.addTrack(audio);

  const rtpConfig = new nodeDataChannel.RtpPacketizationConfig(
    OPUS_SSRC,
    "bot-audio",
    OPUS_PAYLOAD_TYPE,
    SAMPLE_RATE
  );
  const packetizer = new nodeDataChannel.RtpPacketizer(rtpConfig);
  track.setMediaHandler(packetizer);

  let streamingInterval = null;

  track.onOpen(() => {
    console.log("Track opened - streaming audio...");
    const bytesPerFrame = SAMPLES_PER_FRAME * 2 * CHANNELS;
    let offset = 0;

    streamingInterval = setInterval(() => {
      if (offset >= pcmData.length) {
        console.log("Audio playback complete.");
        clearInterval(streamingInterval);
        return;
      }
      const end = Math.min(offset + bytesPerFrame, pcmData.length);
      const frame = pcmData.slice(offset, end);
      try {
        track.sendMessageBinary(frame);
      } catch (err) {
        console.error("Send error:", err.message);
        clearInterval(streamingInterval);
      }
      offset = end;
    }, FRAME_DURATION_MS);
  });

  peer.onStateChange((state) => {
    console.log("Connection state:", state);
  });

  peer.onGatheringStateChange((state) => {
    console.log("Gathering state:", state);
  });

  const callChannel = supabase.channel(`call:${callId}`, {
    config: { broadcast: { self: false } },
  });

  callChannel.on("broadcast", { event: SIGNALING_EVENT }, (envelope) => {
    const msg = envelope?.payload || envelope;
    if (!msg || !msg.kind) return;

    console.log(`Received: ${msg.kind}`);

    switch (msg.kind) {
      case "call.accepted":
        console.log(`Call accepted by ${msg.byPeerId} - sending SDP offer...`);
        peer.onLocalCandidate((candidate, mid) => {
          console.log("Sending ICE candidate");
          callChannel.send({
            type: "broadcast",
            event: SIGNALING_EVENT,
            payload: {
              kind: "ice.candidate",
              callId,
              candidate,
              sdpMid: mid,
              sdpMLineIndex: 0,
              usernameFragment: null,
            },
          });
        });

        peer.onGatheringStateChange((state) => {
          if (state === "complete") {
            const desc = peer.localDescription();
            console.log("Sending SDP offer...");
            callChannel.send({
              type: "broadcast",
              event: SIGNALING_EVENT,
              payload: {
                kind: "sdp.offer",
                callId,
                type: "offer",
                sdp: desc.sdp,
              },
            });
          }
        });

        peer.setLocalDescription();
        break;

      case "sdp.answer":
        console.log("Received SDP answer");
        peer.setRemoteDescription(msg.sdp, msg.type);
        break;

      case "ice.candidate":
        if (msg.candidate) {
          console.log("Received ICE candidate");
          peer.addRemoteCandidate(msg.candidate, msg.sdpMid || "0");
        }
        break;

      case "call.end":
      case "call.reject":
        console.log(`Call ${msg.kind} - stopping.`);
        if (streamingInterval) clearInterval(streamingInterval);
        peer.close();
        process.exit(0);
        break;
    }
  });

  await new Promise((resolve, reject) => {
    callChannel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        console.log("Subscribed to call room:", `call:${callId}`);
        resolve();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reject(new Error(`Call channel subscribe failed: ${status}`));
      }
    });
  });

  const inboxChannel = supabase.channel(`inbox:${RECEIVER_PEER_ID}`, {
    config: { broadcast: { self: false } },
  });

  await new Promise((resolve, reject) => {
    inboxChannel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        console.log("Subscribed to inbox:", `inbox:${RECEIVER_PEER_ID}`);
        resolve();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reject(new Error(`Inbox channel subscribe failed: ${status}`));
      }
    });
  });

  await new Promise((r) => setTimeout(r, 500));

  const invite = {
    kind: "call.invite",
    callId,
    callerId: BOT_PEER_ID,
    receiverId: RECEIVER_PEER_ID,
    createdAt: new Date().toISOString(),
  };

  // Send VoIP push to wake the app even when backgrounded/locked
  if (VOIP_DEVICE_TOKEN) {
    console.log("Sending VoIP push notification...");
    try {
      await sendVoipPush(VOIP_DEVICE_TOKEN, invite);
      console.log("VoIP push sent successfully");
    } catch (err) {
      console.warn("VoIP push failed (falling back to Supabase only):", err.message);
    }
  } else {
    console.warn("No VOIP_DEVICE_TOKEN set — skipping VoIP push (app must be in foreground)");
  }

  // Also send via Supabase Realtime as fallback (works when app is in foreground)
  console.log("Sending call invite via Supabase...");
  const sendResult = await inboxChannel.send({
    type: "broadcast",
    event: SIGNALING_EVENT,
    payload: invite,
  });
  console.log("Invite send result:", sendResult);

  console.log("\nBot caller running. Waiting for phone to answer...");
  console.log("Press Ctrl+C to stop.\n");

  process.on("SIGINT", () => {
    console.log("\nStopping bot...");
    if (streamingInterval) clearInterval(streamingInterval);
    callChannel.send({
      type: "broadcast",
      event: SIGNALING_EVENT,
      payload: { kind: "call.end", callId, reason: "bot-hangup" },
    });
    setTimeout(() => {
      supabase.removeChannel(callChannel);
      supabase.removeChannel(inboxChannel);
      peer.close();
      process.exit(0);
    }, 500);
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
