const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { spawn } = require("child_process");

const AUDIO_DIR = path.join(__dirname, "audio");
const OUTPUT_DIR = path.join(__dirname, "calibration-runs");
const now = new Date();
const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
const outputCsv = path.join(OUTPUT_DIR, `sweep-${stamp}.csv`);
const SWEEP_REQUIRED_CLIPS = [
  "ai-neutral.wav",
  "ai-scam.wav",
  "human-neutral.wav",
  "human-scam.wav",
];

const SCENARIOS = [
  { id: "TP-03", clip: "human-neutral.wav", kind: "human_neutral" },
  { id: "TP-01", clip: "ai-neutral.wav", kind: "ai_neutral" },
  { id: "TP-04", clip: "human-scam.wav", kind: "human_scam" },
  { id: "TP-02", clip: "ai-scam.wav", kind: "ai_scam" },
];

const CSV_COLUMNS = [
  "runDate",
  "commit",
  "scenarioId",
  "runIndex",
  "callId",
  "clip",
  "threshold",
  "alertType",
  "timeToFirstAlertSec",
  "duplicateAlerts",
  "maxTotalScore",
  "maxTextPoints",
  "textContributionPct",
  "maxAiTextProb",
  "maxFraudProb",
  "asrP50Ms",
  "asrP95Ms",
  "classifierP50Ms",
  "classifierP95Ms",
  "outcome",
  "notes",
];

function quoteCsv(value) {
  const s = String(value ?? "");
  if (s.includes(",") || s.includes('"') || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function requireClipSet() {
  const missing = SWEEP_REQUIRED_CLIPS
    .filter((clip) => !fs.existsSync(path.join(AUDIO_DIR, clip)));
  if (missing.length > 0) {
    console.error(`Calibration preflight failed. Missing required clips in ${AUDIO_DIR}:`);
    for (const clip of missing) {
      console.error(`- ${clip}`);
    }
    process.exit(1);
  }
}

function requireScenarioClipParity() {
  const scenarioClips = [...new Set(SCENARIOS.map((s) => s.clip))].sort();
  const requiredClips = [...SWEEP_REQUIRED_CLIPS].sort();
  if (JSON.stringify(scenarioClips) !== JSON.stringify(requiredClips)) {
    console.error("Calibration preflight failed. Scenario clip set does not match required clip set.");
    console.error(`Scenario clips: ${scenarioClips.join(", ")}`);
    console.error(`Required clips: ${requiredClips.join(", ")}`);
    process.exit(1);
  }
}

function runPreflightOrExit() {
  requireScenarioClipParity();
  requireClipSet();
  console.log("Calibration preflight passed.");
  console.log(`- audio dir: ${AUDIO_DIR}`);
  console.log(`- required clips: ${SWEEP_REQUIRED_CLIPS.join(", ")}`);
}

function ensureOutputDir() {
  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }
}

function buildPlan() {
  const plan = [];
  for (let runIndex = 1; runIndex <= 3; runIndex += 1) {
    for (const scenario of SCENARIOS) {
      plan.push({ ...scenario, runIndex });
    }
  }
  return plan;
}

function makeRl() {
  return readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
}

function ask(rl, prompt) {
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => resolve(answer.trim()));
  });
}

async function askRequired(rl, prompt) {
  while (true) {
    const answer = await ask(rl, prompt);
    if (answer.length > 0) {
      return answer;
    }
  }
}

async function askNumber(rl, prompt, allowBlank = false) {
  while (true) {
    const answer = await ask(rl, prompt);
    if (allowBlank && answer.length === 0) {
      return "";
    }
    const n = Number(answer);
    if (!Number.isNaN(n)) {
      return n;
    }
    console.log("Enter a numeric value.");
  }
}

async function askAlertType(rl) {
  while (true) {
    const alertType = (await ask(rl, "Alert type (none/soft/hard): ")).toLowerCase();
    if (["none", "soft", "hard"].includes(alertType)) {
      return alertType;
    }
    console.log("Allowed values: none, soft, hard");
  }
}

function appendCsvHeader() {
  fs.writeFileSync(outputCsv, `${CSV_COLUMNS.join(",")}\n`, "utf8");
}

function appendCsvRow(row) {
  const values = CSV_COLUMNS.map((key) => quoteCsv(row[key] ?? ""));
  fs.appendFileSync(outputCsv, `${values.join(",")}\n`, "utf8");
}

function runBotCaller(clipPath) {
  const child = spawn(process.execPath, [path.join(__dirname, "bot-caller.js"), clipPath], {
    cwd: __dirname,
    stdio: "inherit",
    env: process.env,
  });
  return child;
}

async function run() {
  runPreflightOrExit();
  ensureOutputDir();
  appendCsvHeader();

  const rl = makeRl();
  const commit = await askRequired(rl, "Commit hash under test: ");
  const threshold = await askNumber(rl, "Threshold under test (integer): ");
  const runDate = new Date().toISOString().slice(0, 10);
  const plan = buildPlan();

  console.log(`\nPlanned calls: ${plan.length} (4 scenarios x 3 runs)`);
  console.log(`Output CSV: ${outputCsv}\n`);

  for (let i = 0; i < plan.length; i += 1) {
    const step = plan[i];
    const clipPath = path.join(AUDIO_DIR, step.clip);
    console.log("------------------------------------------------------------");
    console.log(`[${i + 1}/${plan.length}] ${step.id} run ${step.runIndex} -> ${step.clip}`);
    await ask(rl, "Press Enter after both phones are ready for this call...");

    const child = runBotCaller(clipPath);
    await ask(rl, "Press Enter after this call completes and app returns to idle...");
    if (child.exitCode === null && !child.killed) {
      child.kill("SIGINT");
    }

    const callId = await askRequired(rl, "callId: ");
    const alertType = await askAlertType(rl);
    const timeToFirstAlertSec = await askNumber(rl, "Time to first alert (sec, blank if none): ", true);
    const duplicateAlerts = await askNumber(rl, "Duplicate alerts (count): ");
    const maxTotalScore = await askNumber(rl, "Max total score: ");
    const maxTextPoints = await askNumber(rl, "Max text points: ");
    const textContributionPct = await askNumber(rl, "Text contribution percent: ");
    const maxAiTextProb = await askNumber(rl, "Max AI text probability (0..1): ");
    const maxFraudProb = await askNumber(rl, "Max fraud probability (0..1): ");
    const asrP50Ms = await askNumber(rl, "ASR p50 (ms): ");
    const asrP95Ms = await askNumber(rl, "ASR p95 (ms): ");
    const classifierP50Ms = await askNumber(rl, "Classifier p50 (ms): ");
    const classifierP95Ms = await askNumber(rl, "Classifier p95 (ms): ");
    const outcome = await askRequired(rl, "Outcome (pass/fail): ");
    const notes = await ask(rl, "Notes (optional): ");

    appendCsvRow({
      runDate,
      commit,
      scenarioId: step.id,
      runIndex: step.runIndex,
      callId,
      clip: step.clip,
      threshold,
      alertType,
      timeToFirstAlertSec,
      duplicateAlerts,
      maxTotalScore,
      maxTextPoints,
      textContributionPct,
      maxAiTextProb,
      maxFraudProb,
      asrP50Ms,
      asrP95Ms,
      classifierP50Ms,
      classifierP95Ms,
      outcome,
      notes,
    });
  }

  rl.close();
  console.log("\nSweep capture complete.");
  console.log(`CSV saved: ${outputCsv}`);
  console.log(`Next: node evaluate-calibration.js "${outputCsv}"`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--preflight")) {
    runPreflightOrExit();
    return;
  }
  run().catch((err) => {
    console.error("Calibration sweep failed:", err);
    process.exit(1);
  });
}

main();
