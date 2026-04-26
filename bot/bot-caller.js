const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const nodeDataChannel = require("node-datachannel");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("crypto");
const { OpusEncoder } = require("@discordjs/opus");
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
const VOIP_DEVICE_TOKEN = process.argv[4] || process.env.VOIP_DEVICE_TOKEN || "3d74da9a853438d0cf60d72b113bddc8b7d64645f8c39388bddb82b95d5ad896";

// Audio file to stream (pass as CLI arg or default)
const audioFile = process.argv[2] || path.join(__dirname, "audio", "ai-voice-sample.wav");

// Opus codec settings.
// IMPORTANT: input WAV file MUST be 48kHz STEREO Int16 PCM. Opus only
// supports 8/12/16/24/48 kHz — 44.1k will produce silence on the
// receiver. Convert with:
//   ffmpeg -i your.wav -ar 48000 -ac 2 -c:a pcm_s16le your_48k_stereo.wav
// CHANNELS=2 because libdatachannel's audio.addOpusCodec() emits
// `stereo=1;sprop-stereo=1` in the SDP fmtp; mono PCM with that fmtp
// makes iOS Opus decoder output digital silence forever (see CHANNELS
// constant docstring below for the failure mode).
const OPUS_PAYLOAD_TYPE = 111;
const OPUS_SSRC = 42;
const SAMPLE_RATE = 48000;
// STEREO. libdatachannel's audio.addOpusCodec() unconditionally writes
// `stereo=1;sprop-stereo=1` into the SDP fmtp line. If we encode mono,
// iOS WebRTC's Opus decoder is told "stereo input is coming" but receives
// mono frames — the decoder produces digital silence (every render
// callback came in at rms=-120 dBFS). The fix is to make the actual
// Opus payload match the SDP declaration: encode stereo, send stereo.
// PCM source is converted to interleaved 16-bit stereo by ffmpeg in
// loadAndResampleAudio.
const CHANNELS = 2;
const FRAME_DURATION_MS = 20;
const SAMPLES_PER_FRAME = (SAMPLE_RATE * FRAME_DURATION_MS) / 1000; // 960

// --- Load audio file and convert to 48kHz stereo s16le PCM via ffmpeg ---
function loadAndResampleAudio(filePath) {
  console.log(`Converting ${filePath} to 48kHz stereo PCM...`);
  const pcmData = execSync(
    `ffmpeg -i "${filePath}" -f s16le -acodec pcm_s16le -ar ${SAMPLE_RATE} -ac ${CHANNELS} -`,
    { maxBuffer: 100 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] }
  );
  console.log(`PCM data: ${pcmData.length} bytes (${(pcmData.length / (SAMPLE_RATE * CHANNELS * 2)).toFixed(1)}s)`);
  return pcmData;
}

function pcmFrameRmsDb(frame) {
  if (!frame || frame.length < 2) return -120;
  let sumSquares = 0;
  let sampleCount = 0;
  for (let i = 0; i + 1 < frame.length; i += 2) {
    const sample = frame.readInt16LE(i) / 32768;
    sumSquares += sample * sample;
    sampleCount++;
  }
  if (!sampleCount) return -120;
  const meanSquare = sumSquares / sampleCount;
  if (meanSquare <= 0) return -120;
  return 10 * Math.log10(meanSquare);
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
  const pcmData = loadAndResampleAudio(audioFile);
  console.log(`Calling peer: ${RECEIVER_PEER_ID}`);

  const callId = crypto.randomUUID();
  console.log(`Call ID: ${callId}`);

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const peer = new nodeDataChannel.PeerConnection("bot-caller", {
    iceServers: ["stun:stun.l.google.com:19302"],
  });

  // Diagnostic: dump every local SDP so we can verify Opus rtpmap /
  // fmtp / SSRC are present. Without this, a missing rtpmap is invisible
  // — iOS silently fills the jitter buffer with zeros and we get the
  // "connected but silent" symptom.
  peer.onLocalDescription((sdp, type) => {
    console.log(`[bot][sdp] === LOCAL ${type.toUpperCase()} (len=${sdp.length}) ===`);
    console.log(sdp);
    console.log(`[bot][sdp] === END LOCAL ${type.toUpperCase()} ===`);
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

  // Opus encoder: 48kHz, stereo
  const opusEncoder = new OpusEncoder(SAMPLE_RATE, CHANNELS);
  opusEncoder.setBitrate(64000);

  let streamingInterval = null;

  track.onOpen(() => {
    console.log("Track opened - streaming Opus-encoded audio...");
    const bytesPerFrame = SAMPLES_PER_FRAME * 2 * CHANNELS; // 16-bit samples
    console.log(`[bot][audio] frameBytes=${bytesPerFrame} samplesPerFrame=${SAMPLES_PER_FRAME} sampleRate=${SAMPLE_RATE} channels=${CHANNELS}`);
    let offset = 0;
    let frameCount = 0;
    let sentBytes = 0;

    streamingInterval = setInterval(() => {
      if (offset >= pcmData.length) {
        console.log(`Audio playback complete. Sent ${frameCount} Opus frames (${sentBytes} bytes opus payload total).`);
        clearInterval(streamingInterval);
        return;
      }
      const end = Math.min(offset + bytesPerFrame, pcmData.length);
      let frame = pcmData.slice(offset, end);

      // Pad last frame if needed
      if (frame.length < bytesPerFrame) {
        const padded = Buffer.alloc(bytesPerFrame);
        frame.copy(padded);
        frame = padded;
      }

      try {
        const opusFrame = opusEncoder.encode(frame);
        const sendOk = track.sendMessageBinary(opusFrame);
        frameCount++;
        sentBytes += opusFrame.length;
        if (frameCount <= 5 || frameCount % 50 === 0) {
          const rmsDb = pcmFrameRmsDb(frame).toFixed(1);
          console.log(
            `[bot][audio] frame=${frameCount} offset=${offset}/${pcmData.length} pcmBytes=${frame.length} opusBytes=${opusFrame.length} rms=${rmsDb}dBFS sendOk=${sendOk}`,
          );
        }
      } catch (err) {
        console.error("Encode/send error:", err.message);
        clearInterval(streamingInterval);
      }
      offset = end;
    }, FRAME_DURATION_MS);
  });

  peer.onStateChange((state) => {
    console.log("Connection state:", state);
  });

  const callChannel = supabase.channel(`call:${callId}`, {
    config: { broadcast: { self: false } },
  });

  // Set up ICE candidate forwarding immediately
  peer.onLocalCandidate((candidate, mid) => {
    console.log("Sending ICE candidate");
    const payload = {
      kind: "ice.candidate",
      callId,
      candidate,
      sdpMid: mid,
      sdpMLineIndex: 0,
      usernameFragment: null,
    };
    collectedCandidates.push(payload);
    callChannel.send({
      type: "broadcast",
      event: SIGNALING_EVENT,
      payload,
    });
  });

  let cachedOfferSdp = null;
  function sendOffer() {
    const desc = peer.localDescription();
    if (!desc || !desc.sdp) return;
    cachedOfferSdp = desc.sdp;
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

  function resendOffer() {
    if (!cachedOfferSdp) return;
    console.log("Re-sending SDP offer...");
    callChannel.send({
      type: "broadcast",
      event: SIGNALING_EVENT,
      payload: {
        kind: "sdp.offer",
        callId,
        type: "offer",
        sdp: cachedOfferSdp,
      },
    });
    // Also re-send ICE candidates
    resendIceCandidates();
  }

  const collectedCandidates = [];
  function resendIceCandidates() {
    for (const c of collectedCandidates) {
      callChannel.send({
        type: "broadcast",
        event: SIGNALING_EVENT,
        payload: c,
      });
    }
    console.log(`Re-sent ${collectedCandidates.length} ICE candidates`);
  }

  callChannel.on("broadcast", { event: SIGNALING_EVENT }, (envelope) => {
    const msg = envelope?.payload || envelope;
    if (!msg || !msg.kind) return;

    console.log(`Received: ${msg.kind}`);

    switch (msg.kind) {
      case "call.accepted":
        console.log(`Call accepted by ${msg.byPeerId}`);
        // Phone just joined the call room — resend offer + ICE so it receives them
        resendOffer();
        break;

      case "sdp.answer":
        console.log("Received SDP answer");
        console.log(`[bot][sdp] === REMOTE ANSWER (len=${(msg.sdp || '').length}) ===`);
        console.log(msg.sdp);
        console.log(`[bot][sdp] === END REMOTE ANSWER ===`);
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

  // Start WebRTC offer proactively — don't wait for call.accepted
  // The phone will process the offer when it joins the call room after answering
  console.log("Creating SDP offer proactively...");
  peer.setLocalDescription();

  // Send offer once gathering completes
  peer.onGatheringStateChange((state) => {
    console.log("Gathering state:", state);
    if (state === "complete") {
      sendOffer();
    }
  });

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
