/**
 * LoginScreen — light theme with entrance animation.
 * Hero scales+fades in on mount. Captures a handle that doubles as the
 * caller/callee ID for Supabase signaling later.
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

export function LoginScreen() {
  const signIn = useSession(s => s.signIn);
  const [handle, setHandle] = useState('');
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

  const canSubmit = handle.trim().length > 0;
  const submit = () => {
    if (!canSubmit) return;
    signIn(handle.trim());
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
                <Text style={styles.label}>Handle</Text>
                <TextInput
                  value={handle}
                  onChangeText={setHandle}
                  placeholder="your handle"
                  placeholderTextColor={palette.text[3]}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  style={styles.input}
                  returnKeyType="next"
                />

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
