/**
 * IncomingCallScreen — full-viewport ringing UI (light theme).
 * Shown as a fullScreenModal when useCall.state === 'ringing'.
 */
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { callActions, useCall } from '../../state';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import {
  elevation,
  palette,
  spacing,
  typography,
} from '../../theme';

export function IncomingCallScreen() {
  const caller = useCall(s => s.caller);
  const answer = () => {
    void callActions.answer();
  };
  const decline = () => {
    void callActions.decline();
  };

  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1400,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  const ringScale = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.6],
  });
  const ringOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.45, 0],
  });

  return (
    <View style={styles.bg}>
      <StatusBar barStyle="dark-content" backgroundColor={palette.surface[0]} />
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.top}>
          <Text style={styles.eyebrow}>Incoming call</Text>
          <Text style={styles.protectedBy}>Screened by Hestia</Text>
        </View>

        <View style={styles.center}>
          <View style={styles.avatarStack}>
            <Animated.View
              style={[
                styles.pulseRing,
                { transform: [{ scale: ringScale }], opacity: ringOpacity },
              ]}
            />
            <Avatar
              name={caller?.displayName}
              size={120}
              borderColor={palette.hairline}
            />
          </View>
          <Text style={styles.callerName}>
            {caller?.displayName ?? 'Unknown caller'}
          </Text>
          <Text style={styles.callerNumber}>{caller?.number ?? ''}</Text>
          <Text style={styles.label}>Mobile</Text>
        </View>

        <View style={styles.actions}>
          <ActionCircle
            label="Decline"
            color={palette.warn.hard}
            onPress={decline}
            icon="close"
          />
          <ActionCircle
            label="Accept"
            color={palette.accent[500]}
            onPress={answer}
            icon="phone"
          />
        </View>
      </SafeAreaView>
    </View>
  );
}

function ActionCircle({
  label,
  color,
  icon,
  onPress,
}: {
  label: string;
  color: string;
  icon: 'close' | 'phone';
  onPress: () => void;
}) {
  return (
    <View style={actionStyles.col}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          actionStyles.btn,
          { backgroundColor: color, opacity: pressed ? 0.85 : 1 },
          elevation.lg,
        ]}
      >
        <Icon name={icon} size={32} color="#FFFFFF" />
      </Pressable>
      <Text style={actionStyles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bg: { flex: 1, backgroundColor: palette.surface[0] },
  safe: { flex: 1, paddingHorizontal: spacing.xl },
  top: {
    alignItems: 'center',
    paddingTop: spacing.xl,
  },
  eyebrow: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    letterSpacing: 1.4,
  },
  protectedBy: {
    ...typography.caption,
    color: palette.accent[500],
    marginTop: spacing.xs,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarStack: {
    width: 160,
    height: 160,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
  },
  pulseRing: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 2,
    borderColor: palette.accent[500],
  },
  callerName: {
    ...typography.title,
    color: palette.text[0],
    marginBottom: spacing.xs,
  },
  callerNumber: {
    ...typography.body,
    color: palette.text[1],
  },
  label: {
    ...typography.micro,
    color: palette.text[2],
    marginTop: spacing.xs,
    textTransform: 'uppercase',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingBottom: spacing.xl,
  },
});

const actionStyles = StyleSheet.create({
  col: { alignItems: 'center', gap: spacing.sm },
  btn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    ...typography.caption,
    color: palette.text[1],
  },
});
