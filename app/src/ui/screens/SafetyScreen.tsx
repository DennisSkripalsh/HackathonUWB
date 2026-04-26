/**
 * SafetyScreen — actionable security guidance, grouped by scenario.
 * Each card lists concrete steps. Cards animate in on mount; tapping a
 * card expands its full detail.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassCard } from '../../components/glass';
import { AlgorithmGallery } from '../../components/AlgorithmGallery';
import { palette, radii, spacing, typography } from '../../theme';

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type SafetyScenario = {
  id: string;
  glyph: string;
  accent: string;
  title: string;
  oneLiner: string;
  steps: Array<{ heading: string; body: string }>;
};

const SCENARIOS: SafetyScenario[] = [
  {
    id: 'impersonation',
    glyph: '◊',
    accent: '#0E46A3',
    title: "If a contact's identity feels off",
    oneLiner: 'Verify before you trust. AI voice cloning is good and getting better.',
    steps: [
      {
        heading: '1.  Hang up. Call back on the number you already have.',
        body: 'Never trust the number that called you. Look up the contact in your address book and call them yourself.',
      },
      {
        heading: '2.  Use a code word.',
        body: "Agree on a private word with each family member. Anyone really them will know it. Anyone scammy won't.",
      },
      {
        heading: '3.  Ask about a shared private memory.',
        body: 'Something specific that only the two of you know. Don\'t accept generic answers like "you remember!"',
      },
      {
        heading: '4.  Refuse to act under pressure.',
        body: "Real emergencies survive a 5-minute pause. Scammers can't. \"Let me call you right back\" is always allowed.",
      },
    ],
  },
  {
    id: 'website',
    glyph: '⌘',
    accent: '#5C2D8C',
    title: "If a website was flagged or feels suspicious",
    oneLiner: "Don't enter credentials. Verify the domain through a known channel.",
    steps: [
      {
        heading: '1.  Stop typing. Close the tab.',
        body: 'Especially if it\'s asking for passwords, payment info, or one-time codes.',
      },
      {
        heading: '2.  Check the domain age + ownership.',
        body: 'A bank site registered last week is not your bank. Use whois.com or similar.',
      },
      {
        heading: '3.  Visit the real site by typing the URL yourself.',
        body: "Don't follow the link in the message. Go directly via your browser bookmark or a search engine.",
      },
      {
        heading: '4.  Report it.',
        body: 'Forward phishing to safebrowsing.google.com or report.netcraft.com — helps shut these down faster.',
      },
    ],
  },
  {
    id: 'recovery',
    glyph: '⊙',
    accent: '#C4443B',
    title: 'If you already shared something',
    oneLiner: "It's not too late. Time matters in the next hour.",
    steps: [
      {
        heading: '1.  Freeze your credit immediately.',
        body: 'Equifax, Experian, and TransUnion. Free, takes 5 minutes online. Reverses any opened account.',
      },
      {
        heading: '2.  Call your bank from the number on your card.',
        body: "Tell them what you shared. They can flag accounts and reverse pending transactions.",
      },
      {
        heading: '3.  Change passwords on anything reused.',
        body: 'Start with email and bank. Use a password manager so you don\'t have to remember.',
      },
      {
        heading: '4.  Report at reportfraud.ftc.gov',
        body: 'Helps law enforcement trace patterns. You may also need to file a police report for insurance.',
      },
    ],
  },
  {
    id: 'protect-family',
    glyph: '✦',
    accent: '#2D6E5C',
    title: 'Protect your family',
    oneLiner: 'Most attacks target the person least prepared to recognize them.',
    steps: [
      {
        heading: '1.  Set up trusted contacts.',
        body: 'Add elderly relatives. They get an alert when you flag a call. You see their flagged history (with permission).',
      },
      {
        heading: '2.  Pick a family code word together.',
        body: 'Use it on every voice/video call where money or sensitive info is discussed. Treat its absence as a red flag.',
      },
      {
        heading: '3.  Install Hestia on their device.',
        body: "We do the screening so they don't have to. Default-on, low effort, runs in the background.",
      },
      {
        heading: '4.  Talk about it.',
        body: 'The shame around getting scammed is what keeps people from reporting it. Make it normal to mention.',
      },
    ],
  },
];

export function SafetyScreen() {
  const [openId, setOpenId] = useState<string | null>('impersonation');

  const toggleOpen = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpenId(prev => (prev === id ? null : id));
  };

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.eyebrow}>Be safe out there</Text>
          <Text style={styles.title}>Safety actions</Text>
          <Text style={styles.summary}>
            Guidance for the moments when something feels off.
          </Text>
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          {SCENARIOS.map((scenario, idx) => (
            <ScenarioCard
              key={scenario.id}
              scenario={scenario}
              expanded={openId === scenario.id}
              onToggle={() => toggleOpen(scenario.id)}
              delay={idx * 80}
            />
          ))}

          {/* Algorithm performance charts (Kenji's reliability evals).
              Sits at the bottom of the Safety tab so the demo can
              flip down to it for the "here's why these warnings are
              trustworthy" beat. Tap any thumbnail to expand fullscreen. */}
          <View style={styles.galleryWrap}>
            <Text style={styles.galleryEyebrow}>Why we trust these warnings</Text>
            <Text style={styles.galleryTitle}>Detection performance</Text>
            <Text style={styles.gallerySummary}>
              Held-out evaluation results for the on-device classifiers
              that score each call. Tap any chart to enlarge.
            </Text>
            <View style={styles.gallerySpacer} />
            <AlgorithmGallery />
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function ScenarioCard({
  scenario,
  expanded,
  onToggle,
  delay,
}: {
  scenario: SafetyScenario;
  expanded: boolean;
  onToggle: () => void;
  delay: number;
}) {
  const enter = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;
  const chevron = useRef(new Animated.Value(expanded ? 1 : 0)).current;

  useEffect(() => {
    Animated.timing(enter, {
      toValue: 1,
      duration: 420,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [enter, delay]);

  useEffect(() => {
    Animated.timing(chevron, {
      toValue: expanded ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [expanded, chevron]);

  const opacity = enter;
  const translateY = enter.interpolate({
    inputRange: [0, 1],
    outputRange: [16, 0],
  });
  const chevronRotate = chevron.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '90deg'],
  });

  return (
    <Animated.View
      style={{
        opacity,
        transform: [{ translateY }, { scale: press }],
      }}
    >
      <Pressable
        onPress={onToggle}
        onPressIn={() =>
          Animated.spring(press, {
            toValue: 0.98,
            friction: 6,
            useNativeDriver: true,
          }).start()
        }
        onPressOut={() =>
          Animated.spring(press, {
            toValue: 1,
            friction: 6,
            useNativeDriver: true,
          }).start()
        }
      >
        <GlassCard intensity="medium" padding="lg" radius="lg">
          <View style={styles.cardHead}>
            <View
              style={[
                styles.glyphBubble,
                { backgroundColor: `${scenario.accent}1F` },
              ]}
            >
              <Text style={[styles.glyph, { color: scenario.accent }]}>
                {scenario.glyph}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{scenario.title}</Text>
              <Text style={styles.cardOneLiner}>{scenario.oneLiner}</Text>
            </View>
            <Animated.Text
              style={[
                styles.chevron,
                { transform: [{ rotate: chevronRotate }] },
              ]}
            >
              ›
            </Animated.Text>
          </View>

          {expanded ? (
            <View style={styles.steps}>
              {scenario.steps.map((step, i) => (
                <View key={i} style={styles.step}>
                  <Text style={styles.stepHeading}>{step.heading}</Text>
                  <Text style={styles.stepBody}>{step.body}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </GlassCard>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: palette.surface[0] },
  safe: { flex: 1 },
  header: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  eyebrow: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginBottom: spacing.xxs,
  },
  title: {
    ...typography.title,
    color: palette.text[0],
  },
  summary: {
    ...typography.caption,
    color: palette.text[2],
    marginTop: spacing.xs,
  },
  scroll: {
    paddingHorizontal: spacing.xl,
    paddingBottom: 200,
    gap: spacing.lg,
  },
  galleryWrap: {
    marginTop: spacing.xl,
    paddingTop: spacing.xl,
    borderTopWidth: 1,
    borderTopColor: palette.hairline,
  },
  galleryEyebrow: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    letterSpacing: 1.4,
    marginBottom: spacing.xxs,
  },
  galleryTitle: {
    ...typography.title,
    color: palette.text[0],
  },
  gallerySummary: {
    ...typography.caption,
    color: palette.text[2],
    marginTop: spacing.xs,
  },
  gallerySpacer: {
    height: spacing.lg,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  glyphBubble: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: {
    fontSize: 22,
    fontWeight: '800',
  },
  cardTitle: {
    ...typography.bodyStrong,
    color: palette.text[0],
  },
  cardOneLiner: {
    ...typography.caption,
    color: palette.text[2],
    marginTop: 2,
  },
  chevron: {
    fontSize: 26,
    color: palette.text[2],
    fontWeight: '600',
    width: 16,
    textAlign: 'center',
  },
  steps: {
    marginTop: spacing.lg,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: palette.hairline,
    gap: spacing.lg,
  },
  step: {},
  stepHeading: {
    ...typography.bodyStrong,
    color: palette.text[0],
    marginBottom: spacing.xs,
  },
  stepBody: {
    ...typography.caption,
    color: palette.text[1],
    lineHeight: 20,
  },
});
