/**
 * Sends a VoIP push notification via APNs HTTP/2.
 *
 * Usage:
 *   node send-voip-push.js <device-token> <call-id> [caller-id] [receiver-id]
 *
 * Or require and call sendVoipPush() from bot-caller.js.
 *
 * Environment variables (or edit the constants below):
 *   APNS_KEY_PATH   — path to .p8 key file from Apple Developer Portal
 *   APNS_KEY_ID     — Key ID shown in Apple Developer Portal
 *   APNS_TEAM_ID    — your Apple Developer Team ID
 *   APNS_BUNDLE_ID  — app bundle ID (e.g. com.dennisskripalsh.hestia)
 *   APNS_USE_SANDBOX — set to "0" for production; defaults to sandbox
 */

const http2 = require("http2");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// --- Config (override via env vars) ---
const APNS_KEY_PATH = process.env.APNS_KEY_PATH || path.join(__dirname, "apns-key.p8");
const APNS_KEY_ID = process.env.APNS_KEY_ID || "4QABUW8C83";
const APNS_TEAM_ID = process.env.APNS_TEAM_ID || "RKCDFN2DT4";
const APNS_BUNDLE_ID = process.env.APNS_BUNDLE_ID || "com.dennisskripalsh.hestia";
const USE_SANDBOX = (process.env.APNS_USE_SANDBOX || "1") !== "0";

const APNS_HOST = USE_SANDBOX
  ? "api.sandbox.push.apple.com"
  : "api.push.apple.com";

// --- JWT token generation for APNs ---
let cachedJwt = null;
let cachedJwtExpiry = 0;

function base64url(buf) {
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function generateApnsJwt() {
  const now = Math.floor(Date.now() / 1000);
  // Reuse token for up to 50 minutes (APNs allows 60)
  if (cachedJwt && now < cachedJwtExpiry) return cachedJwt;

  const keyData = fs.readFileSync(APNS_KEY_PATH, "utf8");

  const header = base64url(Buffer.from(JSON.stringify({ alg: "ES256", kid: APNS_KEY_ID })));
  const claims = base64url(Buffer.from(JSON.stringify({ iss: APNS_TEAM_ID, iat: now })));
  const signingInput = `${header}.${claims}`;

  const sign = crypto.createSign("SHA256");
  sign.update(signingInput);
  const derSig = sign.sign(keyData);

  // Convert DER signature to raw r||s (64 bytes) for ES256/JWS
  const rawSig = derToRaw(derSig);
  const signature = base64url(rawSig);

  cachedJwt = `${signingInput}.${signature}`;
  cachedJwtExpiry = now + 50 * 60;
  return cachedJwt;
}

function derToRaw(derSig) {
  // DER: 0x30 <len> 0x02 <rlen> <r> 0x02 <slen> <s>
  let offset = 2;
  if (derSig[1] & 0x80) offset += (derSig[1] & 0x7f);

  offset += 1; // skip 0x02
  const rLen = derSig[offset++];
  const r = derSig.slice(offset, offset + rLen);
  offset += rLen;

  offset += 1; // skip 0x02
  const sLen = derSig[offset++];
  const s = derSig.slice(offset, offset + sLen);

  const raw = Buffer.alloc(64);
  r.copy(raw, 32 - r.length + (r[0] === 0 ? 1 : 0), r[0] === 0 ? 1 : 0);
  s.copy(raw, 64 - s.length + (s[0] === 0 ? 1 : 0), s[0] === 0 ? 1 : 0);
  return raw;
}

/**
 * Send a VoIP push notification to a device.
 * @param {string} deviceToken — hex-encoded VoIP push token from PushKit
 * @param {object} payload — the JSON payload (must include kind, callId, callerId, receiverId)
 * @returns {Promise<{status: number, body: string}>}
 */
function sendVoipPush(deviceToken, payload) {
  return new Promise((resolve, reject) => {
    const jwt = generateApnsJwt();
    const body = JSON.stringify({ voip: payload });

    const client = http2.connect(`https://${APNS_HOST}`);
    client.on("error", reject);

    const req = client.request({
      ":method": "POST",
      ":path": `/3/device/${deviceToken}`,
      "authorization": `bearer ${jwt}`,
      "apns-topic": `${APNS_BUNDLE_ID}.voip`,
      "apns-push-type": "voip",
      "apns-priority": "10",
      "apns-expiration": "0",
      "content-type": "application/json",
      "content-length": Buffer.byteLength(body),
    });

    let responseBody = "";
    let status;

    req.on("response", (headers) => {
      status = headers[":status"];
    });

    req.on("data", (chunk) => {
      responseBody += chunk.toString();
    });

    req.on("end", () => {
      client.close();
      if (status === 200) {
        resolve({ status, body: responseBody });
      } else {
        reject(new Error(`APNs responded ${status}: ${responseBody}`));
      }
    });

    req.on("error", (err) => {
      client.close();
      reject(err);
    });

    req.write(body);
    req.end();
  });
}

// --- CLI usage ---
if (require.main === module) {
  const [,, deviceToken, callId, callerId, receiverId] = process.argv;
  if (!deviceToken || !callId) {
    console.error("Usage: node send-voip-push.js <device-token> <call-id> [caller-id] [receiver-id]");
    process.exit(1);
  }
  const payload = {
    kind: "call.invite",
    callId,
    callerId: callerId || "bot-caller",
    receiverId: receiverId || "device-a",
    createdAt: new Date().toISOString(),
    handle: callerId || "Bot Caller",
  };
  console.log(`Sending VoIP push to ${deviceToken.substring(0, 8)}...`);
  console.log(`Host: ${APNS_HOST}`);
  sendVoipPush(deviceToken, payload)
    .then((res) => console.log("Success:", res))
    .catch((err) => console.error("Failed:", err.message));
}

module.exports = { sendVoipPush };
