/**
 * LoginScreen — light theme with entrance animation.
 * Hero scales+fades in on mount. Lets the user pick which of the 4
 * teammate handles they are (alef / dennis / mason / kenji). The picked
 * handle becomes the localPeerId used by Supabase signaling so calls
 * route deterministically — no more typos sneaking in as "@1".
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GlassButton, GlassCard } from '../../components/glass';
import { Icon } from '../../components/Icon';
import { useSession } from '../../state';
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from '../../theme';

type Teammate = { handle: string; displayName: string };

const TEAMMATES: ReadonlyArray<Teammate> = [
  { handle: 'alef', displayName: 'Alef' },
  { handle: 'dennis', displayName: 'Dennis' },
  { handle: 'mason', displayName: 'Mason' },
  { handle: 'kenji', displayName: 'Kenji' },
];

export function LoginScreen() {
  const signIn = useSession(s => s.signIn);
  const [selectedHandle, setSelectedHandle] = useState<string | null>(null);
  const [password, setPassword] = useState('');

  const heroOpacity = useRef(new Animated.Value(0)).current;
  const heroLift = useRef(new Animated.Value(24)).current;
  const formOpacity = useRef(new Animated.Value(0)).current;
  const formLift = useRef(new Animated.Value(32)).current;

  useEffect(() => {
    Animated.stagger(120, [
      Animated.parallel([
        Animated.timing(heroOpacity, {
          toValue: 1,
          duration: 600,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(heroLift, {
          toValue: 0,
          duration: 600,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
      Animated.parallel([
        Animated.timing(formOpacity, {
          toValue: 1,
          duration: 540,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(formLift, {
          toValue: 0,
          duration: 540,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [heroOpacity, heroLift, formOpacity, formLift]);

  const canSubmit = selectedHandle != null;
  const submit = () => {
    if (!canSubmit || selectedHandle == null) return;
    signIn(selectedHandle);
  };

  return (
    <View style={styles.bg}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Animated.View
              style={[
                styles.hero,
                { opacity: heroOpacity, transform: [{ translateY: heroLift }] },
              ]}
            >
              <View style={styles.logoWrap}>
                <Icon name="shield" size={48} color={palette.accent[500]} />
              </View>
              <Text style={styles.brand}>Hestia</Text>
              <Text style={styles.tagline}>
                The hearth that keeps your calls safe.
              </Text>
            </Animated.View>

            <Animated.View
              style={{
                opacity: formOpacity,
                transform: [{ translateY: formLift }],
              }}
            >
              <GlassCard intensity="medium" padding="xl" radius="lg">
                <Text style={styles.label}>Who are you?</Text>
                <Text style={styles.helper}>
                  Pick your handle. It's your @-name for incoming and
                  outgoing calls between teammates.
                </Text>

                <View style={styles.pickerGrid}>
                  {TEAMMATES.map(t => {
                    const selected = selectedHandle === t.handle;
                    return (
                      <Pressable
                        key={t.handle}
                        onPress={() => setSelectedHandle(t.handle)}
                        style={[
                          styles.pickerTile,
                          selected && styles.pickerTileSelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.pickerName,
                            selected && styles.pickerNameSelected,
                          ]}
                        >
                          {t.displayName}
                        </Text>
                        <Text
                          style={[
                            styles.pickerHandle,
                            selected && styles.pickerHandleSelected,
                          ]}
                        >
                          @{t.handle}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.label, styles.labelSpaced]}>Password</Text>
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder="\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022"
                  placeholderTextColor={palette.text[3]}
                  secureTextEntry
                  autoCapitalize="none"
                  style={styles.input}
                  returnKeyType="go"
                  onSubmitEditing={submit}
                />

                <View style={styles.ctaWrap}>
                  <GlassButton
                    label="Sign in"
                    variant="primary"
                    size="lg"
                    onPress={submit}
                    disabled={!canSubmit}
                  />
                </View>

                <Pressable
                  style={styles.secondary}
                  onPress={() => signIn('guest')}
                >
                  <Text style={styles.secondaryLabel}>Continue as guest</Text>
                </Pressable>
              </GlassCard>
            </Animated.View>

            <Text style={styles.footer}>
              By continuing, you accept our nonexistent terms of service.
            </Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  bg: {
    flex: 1,
    backgroundColor: palette.surface[0],
  },
  safe: { flex: 1 },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxxl,
    paddingBottom: spacing.xl,
    justifyContent: 'space-between',
  },
  hero: {
    alignItems: 'center',
    marginBottom: spacing.xxxl,
  },
  logoWrap: {
    width: 96,
    height: 96,
    borderRadius: radii.xl,
    backgroundColor: palette.accent[50],
    borderWidth: 1,
    borderColor: palette.hairline,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
    ...elevation.md,
  },
  brand: {
    ...typography.display,
    color: palette.text[0],
    marginBottom: spacing.sm,
  },
  tagline: {
    ...typography.body,
    color: palette.text[1],
    textAlign: 'center',
    maxWidth: 280,
  },
  label: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  labelSpaced: {
    marginTop: spacing.lg,
  },
  helper: {
    ...typography.caption,
    color: palette.text[2],
    marginBottom: spacing.md,
  },
  pickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  pickerTile: {
    flexBasis: '47%',
    flexGrow: 1,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: palette.hairline,
    backgroundColor: palette.surface[2],
    alignItems: 'flex-start',
  },
  pickerTileSelected: {
    borderColor: palette.accent[500],
    backgroundColor: palette.accent[50],
  },
  pickerName: {
    ...typography.bodyStrong,
    color: palette.text[0],
  },
  pickerNameSelected: {
    color: palette.accent[500],
  },
  pickerHandle: {
    ...typography.micro,
    color: palette.text[2],
    marginTop: 2,
  },
  pickerHandleSelected: {
    color: palette.accent[500],
  },
  input: {
    ...typography.body,
    color: palette.text[0],
    backgroundColor: palette.surface[2],
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: palette.hairline,
  },
  ctaWrap: {
    marginTop: spacing.xxl,
  },
  secondary: {
    marginTop: spacing.lg,
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  secondaryLabel: {
    ...typography.caption,
    color: palette.accent[500],
    fontWeight: '600',
  },
  footer: {
    ...typography.micro,
    color: palette.text[3],
    textAlign: 'center',
    marginTop: spacing.xl,
  },
});
