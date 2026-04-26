//
//  EnsembleFusion.swift
//  Hestia — single decision point for the 5-layer detection ensemble.
//
//  Combines per-layer raw probabilities into one ensemble probability,
//  with full per-tier attribution for logs / UI.
//
//  Cascade (Approach B from the design doc — preserves the empirically
//  verified L1+L3+L5 cascade and adds L2 + L4 in their own tiers):
//
//    Tier 1   correlated direct catchers — max-rule
//             direct = max(L1, L3)
//
//    Tier 2   through-air specialist (L5) — votes only when direct sits
//             in the uncertainty band [0.25, 0.70] AND L5 itself >= 0.50
//             (mirrors VoiceAIDetector's previous inline logic).
//
//    Tier 3   independent statistical dimension (L2) — orthogonal axis,
//             two activation modes:
//               - corroboration: L2 >= 0.60 AND direct >= 0.30 →
//                 weighted average (0.7 * direct + 0.3 * L2)
//               - strong solo:   L2 >= 0.80 → 0.7 * L2 floor
//
//    Tier 4   AASIST-L (L4) — Phase 2 placeholder. Currently always nil;
//             when wired, mirror Tier 2's cascaded shape.
//
//  Risk levels match the previous VoiceAIDetector thresholds:
//    >= 0.70  dangerous
//    >= 0.40  suspicious
//    else     safe
//
//  Verified on the empirical probe set carried over from VoiceAIDetector:
//    airthroughmasonscam → AI ✓ (L5 escalates direct)
//    uw3 (human-through-air) → human ✓ (L5 below vote threshold)
//    cairn.qta (human in noisy room) → human ✓
//    direct masonscam → AI ✓ (Tier 1 alone fires)
//

import Foundation

public struct PerLayerSnapshot: Sendable {
    public let layer1: Double?
    public let layer2: Double?
    public let layer3: Double?
    public let layer4: Double?
    public let layer5: Double?
}

public struct EnsembleResult: Sendable {
    public let probability: Double           // [0, 1] — final ensemble score
    public let level: RiskLevel              // safe / suspicious / dangerous
    public let perLayer: PerLayerSnapshot
    public let attribution: [String]         // human-readable per-tier trace
}

public enum EnsembleFusion {

    // Tier-2 (L5) gating thresholds — preserved from VoiceAIDetector v1.
    private static let layer5GateLower: Double = 0.25
    private static let layer5GateUpper: Double = 0.70
    private static let layer5VoteThreshold: Double = 0.50

    // Tier-3 (L2) gating thresholds.
    private static let layer2CorroborationFloor: Double = 0.30   // direct must be at least this for L2 to corroborate
    private static let layer2CorroborationActivate: Double = 0.60
    private static let layer2StrongSoloActivate: Double = 0.80
    private static let layer2CorroborationDirectWeight: Double = 0.7
    private static let layer2CorroborationL2Weight: Double = 0.3
    private static let layer2StrongSoloFactor: Double = 0.7

    // Risk-level thresholds (parity with previous VoiceAIDetector cascade).
    private static let dangerousThreshold: Double = 0.70
    private static let suspiciousThreshold: Double = 0.40

    /// Combine per-layer raw probabilities into a single ensemble decision.
    ///
    /// Any layer may be `nil` (network failure, model not bundled, etc.) and
    /// the cascade degrades gracefully — present layers carry the decision.
    public static func combine(
        l1: Double?,
        l2: Double?,
        l3: Double?,
        l4: Double?,
        l5: Double?
    ) -> EnsembleResult {
        var attribution: [String] = []

        // --- Tier 1: correlated direct catchers (L1, L3) ---
        let directScores = [l1, l3].compactMap { $0 }
        var risk = directScores.max() ?? 0.0
        attribution.append(String(
            format: "T1 direct = max(L1=%@, L3=%@) = %.2f",
            fmt(l1), fmt(l3), risk
        ))

        // --- Tier 2: through-air specialist (L5) ---
        let inUncertaintyBand = risk >= layer5GateLower && risk <= layer5GateUpper
        if inUncertaintyBand {
            if let s5 = l5, s5 >= layer5VoteThreshold {
                if s5 > risk {
                    let prev = risk
                    risk = s5
                    attribution.append(String(
                        format: "T2 L5=%.2f voted in band [%.2f,%.2f] → escalated %.2f→%.2f",
                        s5, layer5GateLower, layer5GateUpper, prev, risk
                    ))
                } else {
                    attribution.append(String(
                        format: "T2 L5=%.2f did not exceed direct=%.2f (no change)",
                        s5, risk
                    ))
                }
            } else {
                attribution.append(String(
                    format: "T2 L5=%@ below vote threshold %.2f or absent (skipped)",
                    fmt(l5), layer5VoteThreshold
                ))
            }
        } else {
            attribution.append(String(
                format: "T2 direct=%.2f outside band [%.2f,%.2f] — L5 not consulted",
                risk, layer5GateLower, layer5GateUpper
            ))
        }

        // --- Tier 3: independent statistical dimension (L2) ---
        if let s2 = l2 {
            if s2 >= layer2CorroborationActivate && risk >= layer2CorroborationFloor {
                let candidate = max(
                    risk,
                    layer2CorroborationDirectWeight * risk + layer2CorroborationL2Weight * s2
                )
                if candidate > risk {
                    let prev = risk
                    risk = candidate
                    attribution.append(String(
                        format: "T3 L2=%.2f corroborated direct=%.2f → escalated %.2f→%.2f",
                        s2, prev, prev, risk
                    ))
                } else {
                    attribution.append(String(
                        format: "T3 L2=%.2f corroboration available but no change",
                        s2
                    ))
                }
            } else if s2 >= layer2StrongSoloActivate {
                let candidate = max(risk, layer2StrongSoloFactor * s2)
                if candidate > risk {
                    let prev = risk
                    risk = candidate
                    attribution.append(String(
                        format: "T3 L2=%.2f strong solo → escalated %.2f→%.2f",
                        s2, prev, risk
                    ))
                } else {
                    attribution.append(String(
                        format: "T3 L2=%.2f strong solo but no change",
                        s2
                    ))
                }
            } else {
                attribution.append(String(
                    format: "T3 L2=%.2f below corroboration/solo thresholds (skipped)",
                    s2
                ))
            }
        } else {
            attribution.append("T3 L2 absent")
        }

        // --- Tier 4: AASIST-L (Phase 2 placeholder) ---
        if let s4 = l4 {
            // Future: cascade analogously to T2 once AASIST-L is wired.
            // For now, log presence but don't act on it — its threshold
            // discipline hasn't been calibrated against our data.
            attribution.append(String(format: "T4 L4=%.2f (Phase 2 — not consulted)", s4))
        } else {
            attribution.append("T4 L4 disabled (Phase 2)")
        }

        // --- Final risk level ---
        let level: RiskLevel
        if risk >= dangerousThreshold {
            level = .dangerous
        } else if risk >= suspiciousThreshold {
            level = .suspicious
        } else {
            level = .safe
        }
        attribution.append(String(format: "Final ensemble: %.2f (%@)", risk, level.rawValue))

        return EnsembleResult(
            probability: risk,
            level: level,
            perLayer: PerLayerSnapshot(layer1: l1, layer2: l2, layer3: l3, layer4: l4, layer5: l5),
            attribution: attribution
        )
    }

    /// Aggregate Layer 2's three sub-confidences (entropy / amplitude
    /// modulation / spectral artifact bundle) into a single L2 probability.
    /// Uses noisy-OR — the principled form for combining independent
    /// evidence pointing at the same underlying phenomenon.
    public static func aggregateLayer2(
        entropy: Double,
        amplitudeMod: Double,
        spectral: Double
    ) -> Double {
        let p1 = clamp01(entropy)
        let p2 = clamp01(amplitudeMod)
        let p3 = clamp01(spectral)
        return 1.0 - (1.0 - p1) * (1.0 - p2) * (1.0 - p3)
    }

    private static func clamp01(_ x: Double) -> Double {
        if x.isNaN || x.isInfinite { return 0 }
        return min(1.0, max(0.0, x))
    }

    private static func fmt(_ x: Double?) -> String {
        guard let v = x else { return "n/a" }
        return String(format: "%.2f", v)
    }
}
