/**
 * bot-listener.js — long-running bot that ANSWERS calls from phones.
 *
 * Run this on a laptop and leave it running. From the app, pick `@bot`
 * in the Place-call sheet and the bot picks up + plays the canned scam
 * audio so the detection algorithms have something to chew on.
 *
 * This is the inverse of bot-caller.js (which initiates outgoing).
 * Here the bot is the answerer:
 *   1. Subscribe to inbox:bot
 *   2. On call.invite: subscribe to call:{callId}, send call.accepted
 *   3. Phone sends sdp.offer → bot sets remote, creates+sends answer
 *   4. ICE trickle in both directions
 *   5. On track open → stream audio file in 20ms Opus frames
 *   6. On call.end → close peer, go back to listening
 *
 * Usage:
 *   node bot-listener.js [path-to-audio.wav]
 *
 * The audio file is the canned scam recording played to whoever calls
 * @bot. Defaults to audio/scam_1.mp3 if you have one, falls back to
 * audio/ai-voice-sample.wav.
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const nodeDataChannel = require("node-datachannel");
const { createClient } = require("@supabase/supabase-js");
const { OpusEncoder } = require("@discordjs/opus");

// --- Env loading (same pattern as bot-caller.js) ---
function loadEnvLocal() {
  const envPath = path.resolve(__dirname, "..", ".env.local");
  if (!fs.existsSync(envPath)) return;
  const file = fs.readFileSync(envPath, "utf8");
  for (const rawLine of file.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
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
const BOT_PEER_ID = "bot";

// Audio file the bot plays to anyone who calls it. Uses ffmpeg to
// resample any input format (WAV/MP3/etc.) to 48kHz mono Int16 PCM.
// Requires ffmpeg in PATH.
const audioFile =
  process.argv[2] || path.join(__dirname, "audio", "scam_1.mp3");

// --- Opus / RTP packing constants ---
// CHANNELS=1 to match WebRTC's default Opus negotiation (mono). Sending
// stereo when the receiver expects mono = decoder produces silence.
// Opus only supports 8/12/16/24/48k sample rates — must resample.
const OPUS_PAYLOAD_TYPE = 111;
const OPUS_SSRC = 42;
const SAMPLE_RATE = 48000;
const CHANNELS = 1;
const FRAME_DURATION_MS = 20;
const SAMPLES_PER_FRAME = (SAMPLE_RATE * FRAME_DURATION_MS) / 1000; // 960

// --- Audio loader: ffmpeg → 48kHz mono Int16 PCM (any input format). ---
function loadAndResampleAudio(filePath) {
  console.log(`[bot] resampling ${filePath} -> 48kHz mono Int16 PCM via ffmpeg`);
  const pcmData = execSync(
    `ffmpeg -i "${filePath}" -f s16le -acodec pcm_s16le -ar ${SAMPLE_RATE} -ac ${CHANNELS} -`,
    { maxBuffer: 100 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] },
  );
  const seconds = pcmData.length / (SAMPLE_RATE * CHANNELS * 2);
  console.log(`[bot] PCM data: ${pcmData.length} bytes (${seconds.toFixed(1)}s)`);
  return pcmData;
}

// --- One call lifecycle, isolated so we can handle many sequentially ---
async function handleIncomingCall(supabase, invite, pcmData) {
  const callId = invite.callId;
  const callerId = invite.callerId;
  console.log(`\n[bot] picking up call ${callId} from @${callerId}`);

  // Build the answerer peer + audio track BEFORE accepting so SDP is ready
  const peer = new nodeDataChannel.PeerConnection(`bot-answer-${callId}`, {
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
    SAMPLE_RATE,
  );
  const packetizer = new nodeDataChannel.RtpPacketizer(rtpConfig);
  track.setMediaHandler(packetizer);

  // Opus encoder — must match the bot-caller settings or iOS will hear silence.
  const opusEncoder = new OpusEncoder(SAMPLE_RATE, CHANNELS);
  opusEncoder.setBitrate(64000);

  let streamingInterval = null;

  track.onOpen(() => {
    console.log(`[bot] track open — streaming ${pcmData.length} bytes as Opus`);
    const bytesPerFrame = SAMPLES_PER_FRAME * 2 * CHANNELS; // 960 * 2 * 1 = 1920
    let offset = 0;
    let frameCount = 0;
    streamingInterval = setInterval(() => {
      if (offset >= pcmData.length) {
        console.log(`[bot] audio playback complete — ${frameCount} Opus frames sent`);
        clearInterval(streamingInterval);
        streamingInterval = null;
        return;
      }
      const end = Math.min(offset + bytesPerFrame, pcmData.length);
      let frame = pcmData.slice(offset, end);
      // Pad partial last frame so the encoder always sees a full 20ms.
      if (frame.length < bytesPerFrame) {
        const padded = Buffer.alloc(bytesPerFrame);
        frame.copy(padded);
        frame = padded;
      }
      try {
        const opusFrame = opusEncoder.encode(frame);
        track.sendMessageBinary(opusFrame);
        frameCount++;
      } catch (err) {
        console.error("[bot] encode/send error:", err.message);
        clearInterval(streamingInterval);
        streamingInterval = null;
      }
      offset = end;
    }, FRAME_DURATION_MS);
  });

  peer.onStateChange(s => console.log(`[bot] peer state: ${s}`));

  // Subscribe to the call room so we can exchange SDP/ICE.
  const callChannel = supabase.channel(`call:${callId}`, {
    config: { broadcast: { self: false } },
  });

  // Trickle our local ICE out as we discover candidates.
  peer.onLocalCandidate((candidate, mid) => {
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

  let cleanupCalled = false;
  const cleanup = () => {
    if (cleanupCalled) return;
    cleanupCalled = true;
    if (streamingInterval) clearInterval(streamingInterval);
    try {
      peer.close();
    } catch {}
    try {
      supabase.removeChannel(callChannel);
    } catch {}
    console.log(`[bot] call ${callId} cleaned up. Listening for next…`);
  };

  callChannel.on("broadcast", { event: SIGNALING_EVENT }, envelope => {
    const msg = envelope?.payload || envelope;
    if (!msg || !msg.kind) return;
    console.log(`[bot] received ${msg.kind}`);

    switch (msg.kind) {
      case "sdp.offer":
        // Apply the phone's offer, then create + send our answer.
        try {
          peer.setRemoteDescription(msg.sdp, msg.type);
          peer.setLocalDescription();
          // Wait for gathering to complete, then send answer.
          peer.onGatheringStateChange(state => {
            if (state === "complete") {
              const desc = peer.localDescription();
              console.log("[bot] sending sdp.answer");
              callChannel.send({
                type: "broadcast",
                event: SIGNALING_EVENT,
                payload: {
                  kind: "sdp.answer",
                  callId,
                  type: "answer",
                  sdp: desc.sdp,
                },
              });
            }
          });
        } catch (e) {
          console.error("[bot] failed to handle offer:", e?.message ?? e);
          cleanup();
        }
        break;

      case "ice.candidate":
        if (msg.candidate) {
          try {
            peer.addRemoteCandidate(msg.candidate, msg.sdpMid || "0");
          } catch (e) {
            console.warn("[bot] add ICE failed:", e?.message ?? e);
          }
        }
        break;

      case "call.end":
      case "call.reject":
        console.log(`[bot] call ${msg.kind}, hanging up`);
        cleanup();
        break;
    }
  });

  await new Promise((resolve, reject) => {
    callChannel.subscribe(status => {
      if (status === "SUBSCRIBED") {
        console.log(`[bot] subscribed to call:${callId}`);
        resolve();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reject(new Error(`call channel subscribe failed: ${status}`));
      }
    });
  });

  // Send call.accepted so the caller knows to start sending SDP offer.
  await callChannel.send({
    type: "broadcast",
    event: SIGNALING_EVENT,
    payload: {
      kind: "call.accepted",
      callId,
      byPeerId: BOT_PEER_ID,
    },
  });
  console.log(`[bot] sent call.accepted, waiting for sdp.offer…`);
}

// --- Main: subscribe to inbox:bot and handle invites forever ---
async function main() {
  if (!fs.existsSync(audioFile)) {
    console.error(`[bot] audio file not found: ${audioFile}`);
    console.error(
      "  pass a different path: node bot-listener.js path/to/audio.wav",
    );
    process.exit(1);
  }
  console.log(`[bot] loading audio from ${audioFile}`);
  const pcmData = loadAndResampleAudio(audioFile);

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const inboxChannel = supabase.channel(`inbox:${BOT_PEER_ID}`, {
    config: { broadcast: { self: false } },
  });

  inboxChannel.on("broadcast", { event: SIGNALING_EVENT }, envelope => {
    const msg = envelope?.payload || envelope;
    if (!msg || msg.kind !== "call.invite") return;
    if (msg.receiverId !== BOT_PEER_ID) return;
    handleIncomingCall(supabase, msg, pcmData).catch(err => {
      console.error("[bot] handleIncomingCall failed:", err);
    });
  });

  await new Promise((resolve, reject) => {
    inboxChannel.subscribe(status => {
      if (status === "SUBSCRIBED") {
        console.log(`[bot] subscribed to inbox:${BOT_PEER_ID}`);
        resolve();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        reject(new Error(`inbox subscribe failed: ${status}`));
      }
    });
  });

  console.log(`\n[bot] @${BOT_PEER_ID} is online. Call me from the app.`);
  console.log("Press Ctrl+C to stop.\n");

  process.on("SIGINT", () => {
    console.log("\n[bot] shutting down…");
    try {
      supabase.removeChannel(inboxChannel);
    } catch {}
    process.exit(0);
  });
}

main().catch(err => {
  console.error("[bot] fatal:", err);
  process.exit(1);
});
