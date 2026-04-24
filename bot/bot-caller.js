const fs = require("fs");
const path = require("path");
const nodeDataChannel = require("node-datachannel");
const { createClient } = require("@supabase/supabase-js");

// --- Config ---
const SUPABASE_URL = "https://pummgziabdgoxyhjiybg.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB1bW1nemlhYmRnb3h5aGppeWJnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcwNTc5ODYsImV4cCI6MjA5MjYzMzk4Nn0.mlpZ2ezSgkO-5_R67f_MCdaLeYlhMkLeebCStOYpPmU";
const CHANNEL = "call:demo";

// Audio file to stream (pass as CLI arg or default)
const audioFile = process.argv[2] || path.join(__dirname, "audio", "ai-voice-sample.wav");

// Opus codec settings
const OPUS_PAYLOAD_TYPE = 111;
const OPUS_SSRC = 42;
const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const FRAME_DURATION_MS = 20; // 20ms frames (standard for Opus)
const SAMPLES_PER_FRAME = (SAMPLE_RATE * FRAME_DURATION_MS) / 1000; // 960 samples

// --- WAV Parser ---
function parseWav(filePath) {
  const buffer = fs.readFileSync(filePath);
  // Find "data" chunk
  let offset = 12; // skip RIFF header
  while (offset < buffer.length - 8) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    if (chunkId === "fmt ") {
      const audioFormat = buffer.readUInt16LE(offset + 8);
      const numChannels = buffer.readUInt16LE(offset + 10);
      const sampleRate = buffer.readUInt32LE(offset + 12);
      const bitsPerSample = buffer.readUInt16LE(offset + 22);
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
  // Validate audio file exists
  if (!fs.existsSync(audioFile)) {
    console.error(`Audio file not found: ${audioFile}`);
    console.error("Place a WAV file at bot/audio/ai-voice-sample.wav or pass a path as argument");
    console.error("Usage: node bot-caller.js [path-to-wav-file]");
    process.exit(1);
  }

  console.log(`Loading audio: ${audioFile}`);
  const pcmData = parseWav(audioFile);
  console.log(`PCM data: ${pcmData.length} bytes`);

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  // Create peer connection
  const peer = new nodeDataChannel.PeerConnection("bot-caller", {
    iceServers: ["stun:stun.l.google.com:19302"],
  });

  // Set up audio track with Opus codec
  const audio = new nodeDataChannel.Audio("audio", "SendOnly");
  audio.addOpusCodec(OPUS_PAYLOAD_TYPE);
  audio.addSSRC(OPUS_SSRC, "bot-audio");

  const track = peer.addTrack(audio);

  // Set up RTP packetizer for Opus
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
    console.log("Track opened — streaming audio...");

    // Stream PCM data as Opus frames
    // Note: In production you'd encode PCM to Opus. For demo purposes,
    // we send raw PCM chunks. The receiving side gets raw audio data.
    const bytesPerFrame = SAMPLES_PER_FRAME * 2 * CHANNELS; // 16-bit samples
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

  // ICE / connection state logging
  peer.onStateChange((state) => {
    console.log("Connection state:", state);
  });

  peer.onGatheringStateChange((state) => {
    console.log("Gathering state:", state);
  });

  // Subscribe to Supabase channel for signaling
  const channel = supabase.channel(CHANNEL);

  // Listen for SDP answer from the phone
  channel.on("broadcast", { event: "sdp-answer" }, async (payload) => {
    console.log("Received SDP answer from phone");
    const answer = payload.payload;
    peer.setRemoteDescription(answer.sdp, answer.type);
  });

  // Listen for ICE candidates from the phone
  channel.on("broadcast", { event: "ice-candidate" }, (payload) => {
    const candidate = payload.payload;
    console.log("Received ICE candidate from phone");
    peer.addRemoteCandidate(candidate.candidate, candidate.mid);
  });

  await channel.subscribe((status) => {
    console.log("Supabase channel:", status);
  });

  // Wait for subscription
  await new Promise((resolve) => setTimeout(resolve, 1000));

  // Collect ICE candidates and send them
  peer.onLocalCandidate((candidate, mid) => {
    console.log("Sending ICE candidate");
    channel.send({
      type: "broadcast",
      event: "ice-candidate",
      payload: { candidate, mid },
    });
  });

  // Set local description and send offer
  peer.setLocalDescription();

  // Wait for gathering to complete, then send offer
  peer.onGatheringStateChange((state) => {
    if (state === "complete") {
      const desc = peer.localDescription();
      console.log("Sending SDP offer to phone...");
      channel.send({
        type: "broadcast",
        event: "sdp-offer",
        payload: { sdp: desc.sdp, type: desc.type },
      });
    }
  });

  // Keep process alive
  console.log("Bot caller running. Waiting for phone to answer...");
  console.log("Press Ctrl+C to stop.\n");

  process.on("SIGINT", () => {
    console.log("\nStopping bot...");
    if (streamingInterval) clearInterval(streamingInterval);
    supabase.removeChannel(channel);
    peer.close();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
