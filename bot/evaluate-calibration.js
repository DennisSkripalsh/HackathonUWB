const fs = require("fs");
const path = require("path");

const DEFAULT_THRESHOLD = 24;
const DEFAULT_RUNS_DIR = path.join(__dirname, "calibration-runs");

function parseCsv(filePath) {
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) {
    return [];
  }
  const lines = raw.split(/\r?\n/);
  const header = splitCsvLine(lines[0]);
  return lines.slice(1).filter(Boolean).map((line) => {
    const fields = splitCsvLine(line);
    const row = {};
    for (let i = 0; i < header.length; i += 1) {
      row[header[i]] = fields[i] ?? "";
    }
    return normalizeRow(row);
  });
}

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeRow(row) {
  return {
    ...row,
    scenarioId: row.scenarioId,
    alertType: (row.alertType || "none").toLowerCase(),
    threshold: num(row.threshold, DEFAULT_THRESHOLD),
    timeToFirstAlertSec: row.timeToFirstAlertSec === "" ? null : num(row.timeToFirstAlertSec, null),
    duplicateAlerts: num(row.duplicateAlerts, 0),
    maxTotalScore: num(row.maxTotalScore, 0),
    maxTextPoints: num(row.maxTextPoints, 0),
    textContributionPct: num(row.textContributionPct, 0),
    maxAiTextProb: num(row.maxAiTextProb, 0),
    maxFraudProb: num(row.maxFraudProb, 0),
    asrP50Ms: num(row.asrP50Ms, 0),
    asrP95Ms: num(row.asrP95Ms, 0),
    classifierP50Ms: num(row.classifierP50Ms, 0),
    classifierP95Ms: num(row.classifierP95Ms, 0),
  };
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function p95(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1));
  return sorted[idx];
}

function countByAlert(rows, kind) {
  return rows.filter((r) => r.alertType === kind).length;
}

function countSoftOrHard(rows) {
  return rows.filter((r) => r.alertType === "soft" || r.alertType === "hard").length;
}

function evaluateScenario(rows, scenarioId) {
  const set = rows.filter((r) => r.scenarioId === scenarioId);
  const n = set.length;
  const hard = countByAlert(set, "hard");
  const soft = countByAlert(set, "soft");
  const softOrHard = countSoftOrHard(set);
  const duplicateAlerts = set.reduce((acc, r) => acc + r.duplicateAlerts, 0);
  const medianTextShare = median(set.map((r) => r.textContributionPct));
  const timeValues = set.map((r) => r.timeToFirstAlertSec).filter((v) => v !== null);
  const medianTimeToAlert = timeValues.length > 0 ? median(timeValues) : null;
  const threshold = median(set.map((r) => r.threshold));
  const medianMaxScore = median(set.map((r) => r.maxTotalScore));
  const aiDominatesCount = set.filter((r) => r.scenarioId === "TP-04" && r.maxAiTextProb > r.maxFraudProb).length;

  let pass = false;
  let gate = "";
  switch (scenarioId) {
    case "TP-01":
      gate = "hard<=1/3 AND medianTextShare<=35";
      pass = n >= 3 && hard <= 1 && medianTextShare <= 35;
      break;
    case "TP-02":
      gate = "hard>=2/3 AND duplicates=0 AND medianTimeToAlert<=35s";
      pass = n >= 3 && hard >= 2 && duplicateAlerts === 0 && medianTimeToAlert !== null && medianTimeToAlert <= 35;
      break;
    case "TP-03":
      gate = "hard=0/3 AND soft<=1/3 AND medianMaxScore<threshold";
      pass = n >= 3 && hard === 0 && soft <= 1 && medianMaxScore < threshold;
      break;
    case "TP-04":
      gate = "softOrHard>=2/3 AND aiDominates<=1/3";
      pass = n >= 3 && softOrHard >= 2 && aiDominatesCount <= 1;
      break;
    default:
      gate = "unknown";
      pass = false;
  }

  return {
    scenarioId,
    runs: n,
    hard,
    soft,
    softOrHard,
    duplicateAlerts,
    medianTextShare,
    medianTimeToAlert,
    medianMaxScore,
    threshold,
    aiDominatesCount,
    pass,
    gate,
  };
}

function evaluateGlobal(rows) {
  const pipelineLatencies = rows.map((r) => r.asrP95Ms + r.classifierP95Ms);
  const allDuplicates = rows.reduce((acc, r) => acc + r.duplicateAlerts, 0);
  const textShareMedian = median(rows.map((r) => r.textContributionPct));
  const textShareP95 = p95(rows.map((r) => r.textContributionPct));
  const pipelineP95 = p95(pipelineLatencies);

  const checks = [
    { name: "pipelineP95<=2500ms", pass: pipelineP95 <= 2500, value: pipelineP95 },
    { name: "duplicateAlertsTotal=0", pass: allDuplicates === 0, value: allDuplicates },
    { name: "textShareMedian<=35", pass: textShareMedian <= 35, value: textShareMedian },
    { name: "textShareP95<=45", pass: textShareP95 <= 45, value: textShareP95 },
  ];

  return {
    checks,
    pass: checks.every((c) => c.pass),
    pipelineP95,
    allDuplicates,
    textShareMedian,
    textShareP95,
  };
}

function printScenarioTable(results) {
  console.log("\nScenario gates");
  console.log("| Scenario | Runs | Hard | Soft | Soft/Hard | Duplicates | Median text% | Median TTA(s) | Gate | Pass |");
  console.log("|---|---:|---:|---:|---:|---:|---:|---:|---|---|");
  for (const r of results) {
    console.log(`| ${r.scenarioId} | ${r.runs} | ${r.hard} | ${r.soft} | ${r.softOrHard} | ${r.duplicateAlerts} | ${r.medianTextShare.toFixed(1)} | ${Number.isFinite(r.medianTimeToAlert) ? r.medianTimeToAlert.toFixed(1) : "n/a"} | ${r.gate} | ${r.pass ? "PASS" : "FAIL"} |`);
  }
}

function printGlobal(global) {
  console.log("\nGlobal gates");
  console.log("| Gate | Value | Pass |");
  console.log("|---|---:|---|");
  for (const c of global.checks) {
    const value = Number.isFinite(c.value) ? c.value.toFixed(1) : String(c.value);
    console.log(`| ${c.name} | ${value} | ${c.pass ? "PASS" : "FAIL"} |`);
  }
}

function printMatrixReadyTables(summaryFileName, scenarioResults, global) {
  console.log("\nMatrix-ready scenario closure table");
  console.log("| Scenario | Runs observed | Hard alerts | Soft alerts | Soft-or-hard alerts | AI>Fraud runs | Duplicates | Median text share (%) | Median time-to-alert (s) | Median max score | Threshold | Gate pass/fail | Evidence file |");
  console.log("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|");
  for (const r of scenarioResults) {
    console.log(
      `| ${r.scenarioId} | ${r.runs} | ${r.hard} | ${r.soft} | ${r.softOrHard} | ${r.aiDominatesCount} | ${r.duplicateAlerts} | ${r.medianTextShare.toFixed(1)} | ${Number.isFinite(r.medianTimeToAlert) ? r.medianTimeToAlert.toFixed(1) : "n/a"} | ${r.medianMaxScore.toFixed(1)} | ${r.threshold.toFixed(1)} | ${r.pass ? "PASS" : "FAIL"} | \`${summaryFileName}\` |`
    );
  }

  console.log("\nMatrix-ready global closure table");
  console.log("| Global gate ID | Global gate | Required | Observed | Pass/fail |");
  console.log("|---|---|---|---:|---|");
  console.log(`| G-01 | Text pipeline latency p95 | <= 2500 ms | ${global.pipelineP95.toFixed(1)} | ${global.pipelineP95 <= 2500 ? "PASS" : "FAIL"} |`);
  console.log(`| G-02 | Duplicate alerts (total) | 0 | ${global.allDuplicates} | ${global.allDuplicates === 0 ? "PASS" : "FAIL"} |`);
  console.log(`| G-03 | textContributionPct median | <= 35 | ${global.textShareMedian.toFixed(1)} | ${global.textShareMedian <= 35 ? "PASS" : "FAIL"} |`);
  console.log(`| G-04 | textContributionPct p95 | <= 45 | ${global.textShareP95.toFixed(1)} | ${global.textShareP95 <= 45 ? "PASS" : "FAIL"} |`);
}

function printLockDecision(scenarioResults, global) {
  const scenarioPass = scenarioResults.every((r) => r.pass);
  const globalPass = global.pass;
  const canLock = scenarioPass && globalPass;
  console.log("\nConstant lock gate");
  console.log(`- Scenario gates pass: ${scenarioPass ? "YES" : "NO"}`);
  console.log(`- Global gates pass: ${globalPass ? "YES" : "NO"}`);
  console.log(`- Constants may be locked: ${canLock ? "YES" : "NO (BLOCKED)"}`);
}

function writeSummaryMd(inputCsv, scenarioResults, global) {
  const outPath = path.join(path.dirname(inputCsv), `${path.basename(inputCsv, ".csv")}-summary.md`);
  const summaryFileName = path.basename(outPath);
  const lines = [];
  lines.push(`# Calibration Summary: ${path.basename(inputCsv)}`);
  lines.push("");
  lines.push("## Scenario gates");
  lines.push("");
  lines.push("| Scenario | Runs | Hard | Soft | Soft/Hard | Duplicates | Median text% | Median TTA(s) | Gate | Pass |");
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---|---|");
  for (const r of scenarioResults) {
    lines.push(`| ${r.scenarioId} | ${r.runs} | ${r.hard} | ${r.soft} | ${r.softOrHard} | ${r.duplicateAlerts} | ${r.medianTextShare.toFixed(1)} | ${Number.isFinite(r.medianTimeToAlert) ? r.medianTimeToAlert.toFixed(1) : "n/a"} | ${r.gate} | ${r.pass ? "PASS" : "FAIL"} |`);
  }
  lines.push("");
  lines.push("## Global gates");
  lines.push("");
  lines.push("| Gate | Value | Pass |");
  lines.push("|---|---:|---|");
  for (const c of global.checks) {
    const value = Number.isFinite(c.value) ? c.value.toFixed(1) : String(c.value);
    lines.push(`| ${c.name} | ${value} | ${c.pass ? "PASS" : "FAIL"} |`);
  }
  lines.push("");
  lines.push(`Overall result: **${scenarioResults.every((r) => r.pass) && global.pass ? "PASS" : "FAIL"}**`);
  lines.push("");
  lines.push("## Matrix-ready scenario closure table");
  lines.push("");
  lines.push("| Scenario | Runs observed | Hard alerts | Soft alerts | Soft-or-hard alerts | AI>Fraud runs | Duplicates | Median text share (%) | Median time-to-alert (s) | Median max score | Threshold | Gate pass/fail | Evidence file |");
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|");
  for (const r of scenarioResults) {
    lines.push(`| ${r.scenarioId} | ${r.runs} | ${r.hard} | ${r.soft} | ${r.softOrHard} | ${r.aiDominatesCount} | ${r.duplicateAlerts} | ${r.medianTextShare.toFixed(1)} | ${Number.isFinite(r.medianTimeToAlert) ? r.medianTimeToAlert.toFixed(1) : "n/a"} | ${r.medianMaxScore.toFixed(1)} | ${r.threshold.toFixed(1)} | ${r.pass ? "PASS" : "FAIL"} | \`${summaryFileName}\` |`);
  }
  lines.push("");
  lines.push("## Matrix-ready global closure table");
  lines.push("");
  lines.push("| Global gate ID | Global gate | Required | Observed | Pass/fail |");
  lines.push("|---|---|---|---:|---|");
  lines.push(`| G-01 | Text pipeline latency p95 | <= 2500 ms | ${global.pipelineP95.toFixed(1)} | ${global.pipelineP95 <= 2500 ? "PASS" : "FAIL"} |`);
  lines.push(`| G-02 | Duplicate alerts (total) | 0 | ${global.allDuplicates} | ${global.allDuplicates === 0 ? "PASS" : "FAIL"} |`);
  lines.push(`| G-03 | textContributionPct median | <= 35 | ${global.textShareMedian.toFixed(1)} | ${global.textShareMedian <= 35 ? "PASS" : "FAIL"} |`);
  lines.push(`| G-04 | textContributionPct p95 | <= 45 | ${global.textShareP95.toFixed(1)} | ${global.textShareP95 <= 45 ? "PASS" : "FAIL"} |`);
  lines.push("");
  lines.push("## Constant lock decision");
  lines.push("");
  lines.push(`- Scenario gates pass: **${scenarioResults.every((r) => r.pass) ? "YES" : "NO"}**`);
  lines.push(`- Global gates pass: **${global.pass ? "YES" : "NO"}**`);
  lines.push(`- Constants may be locked: **${scenarioResults.every((r) => r.pass) && global.pass ? "YES" : "NO (BLOCKED)"}**`);
  fs.writeFileSync(outPath, `${lines.join("\n")}\n`, "utf8");
  return outPath;
}

function findLatestSweepCsv(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return null;
  }
  const files = fs
    .readdirSync(dirPath)
    .filter((name) => /^sweep-.*\.csv$/i.test(name))
    .map((name) => path.join(dirPath, name));
  if (files.length === 0) {
    return null;
  }
  files.sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
  return files[files.length - 1];
}

function printUsageAndExit() {
  console.error("Usage:");
  console.error("  node evaluate-calibration.js <path-to-sweep.csv>");
  console.error("  node evaluate-calibration.js --latest");
  console.error("  node evaluate-calibration.js <directory-containing-sweeps>");
  process.exit(1);
}

function resolveInputCsv(args) {
  if (args.length === 0) {
    return findLatestSweepCsv(DEFAULT_RUNS_DIR);
  }
  const arg = args[0];
  if (arg === "-h" || arg === "--help") {
    printUsageAndExit();
  }
  if (arg === "--latest") {
    return findLatestSweepCsv(DEFAULT_RUNS_DIR);
  }
  const resolved = path.resolve(process.cwd(), arg);
  if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
    return findLatestSweepCsv(resolved);
  }
  return resolved;
}

function main() {
  const args = process.argv.slice(2);
  const csvPath = resolveInputCsv(args);
  if (!csvPath) {
    console.error(`No sweep CSV found in default runs directory: ${DEFAULT_RUNS_DIR}`);
    process.exit(1);
  }
  if (!fs.existsSync(csvPath)) {
    console.error(`CSV file not found: ${csvPath}`);
    process.exit(1);
  }

  const rows = parseCsv(csvPath);
  if (rows.length === 0) {
    console.error("CSV has no data rows.");
    process.exit(1);
  }

  const scenarios = ["TP-01", "TP-02", "TP-03", "TP-04"];
  const scenarioResults = scenarios.map((s) => evaluateScenario(rows, s));
  const global = evaluateGlobal(rows);
  const overallPass = scenarioResults.every((r) => r.pass) && global.pass;

  printScenarioTable(scenarioResults);
  printGlobal(global);
  const summaryPath = writeSummaryMd(csvPath, scenarioResults, global);
  printMatrixReadyTables(path.basename(summaryPath), scenarioResults, global);
  printLockDecision(scenarioResults, global);
  console.log(`\nSummary written: ${summaryPath}`);
  console.log(`Overall calibration result: ${overallPass ? "PASS" : "FAIL"}`);
  process.exit(overallPass ? 0 : 2);
}

main();
