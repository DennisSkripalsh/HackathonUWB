/**
 * PlaceCallSheet — bottom-sheet modal for placing an outgoing call.
 *
 * Mounted by HomeScreen and shown when the user taps the floating "📞 New
 * call" button. Routes through callActions.place which calls teammates'
 * placeOutgoingSignaledCall (Supabase invite -> peer inbox + native CallKit).
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { GlassButton } from '../../components/glass';
import { callActions, useSession } from '../../state';
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from '../../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

export function PlaceCallSheet({ visible, onClose }: Props) {
  const handle = useSession(s => s.handle);

  // The 4 hackathon teammate handles + the bot fallback. Tapping a chip
  // fills both the receiver peer id and a sensible display name.
  // Excludes self. @bot is always available — run bot-listener.js on a
  // laptop to make it pick up.
  const TEAMMATES: ReadonlyArray<{ handle: string; displayName: string }> = [
    { handle: 'alef', displayName: 'Alef' },
    { handle: 'dennis', displayName: 'Dennis' },
    { handle: 'mason', displayName: 'Mason' },
    { handle: 'kenji', displayName: 'Kenji' },
    { handle: 'bot', displayName: 'Bot (scam demo)' },
  ];
  const teammateOptions = TEAMMATES.filter(t => t.handle !== handle);

  // Default to the first teammate that isn't self; fall back to device-b
  // for backward compatibility with the original two-device demo flow.
  const defaultTarget =
    teammateOptions[0] ?? {
      handle: handle === 'device-a' ? 'device-b' : 'device-a',
      displayName: 'Demo callee',
    };

  const [remotePeerId, setRemotePeerId] = useState(defaultTarget.handle);
  const [displayName, setDisplayName] = useState(defaultTarget.displayName);
  const [placing, setPlacing] = useState(false);
  const [callError, setCallError] = useState<string | null>(null);

  // Reset error each time we open afresh.
  useEffect(() => {
    if (visible) setCallError(null);
  }, [visible]);

  // Slide-up animation.
  const slide = useRef(new Animated.Value(400)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.timing(slide, {
          toValue: 0,
          duration: 320,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: 240,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      slide.setValue(400);
      backdropOpacity.setValue(0);
    }
  }, [visible, slide, backdropOpacity]);

  const onPlaceRealCall = async () => {
    setCallError(null);
    setPlacing(true);
    try {
      await callActions.place(
        displayName.trim() || 'Callee',
        remotePeerId.trim(),
      );
      // Success: dismiss the sheet — IncomingCall/InCall modal will take over
      // via the bridge once the backend snapshot lands.
      onClose();
    } catch (e: any) {
      setCallError(e?.userMessage ?? e?.message ?? 'Could not place call.');
    } finally {
      setPlacing(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.scrim} pointerEvents="box-none">
        <Animated.View
          style={[styles.backdrop, { opacity: backdropOpacity }]}
        >
          <Pressable
            style={StyleSheet.absoluteFillObject}
            onPress={placing ? undefined : onClose}
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            { transform: [{ translateY: slide }] },
            elevation.lg,
          ]}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.handleBar} />
            <Text style={styles.title}>Place a call</Text>
            <Text style={styles.subtitle}>
              Calls the receiver through Supabase signaling and native
              CallKit/WebRTC. They must be signed in with their handle as the
              peer id.
            </Text>

            <Text style={styles.fieldLabel}>Quick call</Text>
            <View style={styles.chipRow}>
              {teammateOptions.map(t => {
                const selected = remotePeerId.trim() === t.handle;
                return (
                  <Pressable
                    key={t.handle}
                    onPress={() => {
                      setRemotePeerId(t.handle);
                      setDisplayName(t.displayName);
                    }}
                    disabled={placing}
                    style={[
                      styles.chip,
                      selected && styles.chipSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipLabel,
                        selected && styles.chipLabelSelected,
                      ]}
                    >
                      @{t.handle}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.fieldLabel, { marginTop: spacing.lg }]}>
              Receiver @handle
            </Text>
            <TextInput
              value={remotePeerId}
              onChangeText={setRemotePeerId}
              placeholder="alef"
              placeholderTextColor={palette.text[3]}
              style={styles.input}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              editable={!placing}
              returnKeyType="next"
            />

            <Text style={[styles.fieldLabel, { marginTop: spacing.lg }]}>
              Display name (CallKit handle)
            </Text>
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Demo callee"
              placeholderTextColor={palette.text[3]}
              style={styles.input}
              editable={!placing}
              returnKeyType="go"
              onSubmitEditing={onPlaceRealCall}
            />

            <View style={{ marginTop: spacing.xl }}>
              <GlassButton
                label={placing ? 'Placing call…' : '☎  Place call'}
                variant="primary"
                size="lg"
                onPress={onPlaceRealCall}
                disabled={placing || remotePeerId.trim().length === 0}
              />
            </View>

            {callError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{callError}</Text>
              </View>
            ) : null}

            <Pressable
              style={styles.cancel}
              onPress={onClose}
              disabled={placing}
            >
              <Text style={styles.cancelLabel}>Cancel</Text>
            </Pressable>
          </KeyboardAvoidingView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(20, 30, 60, 0.42)',
  },
  sheet: {
    backgroundColor: palette.surface[1],
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
    borderTopWidth: 1,
    borderTopColor: palette.hairline,
  },
  handleBar: {
    alignSelf: 'center',
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: palette.surface[3],
    marginBottom: spacing.lg,
  },
  title: {
    ...typography.title,
    color: palette.text[0],
    marginBottom: spacing.xs,
  },
  subtitle: {
    ...typography.caption,
    color: palette.text[2],
    marginBottom: spacing.xl,
  },
  fieldLabel: {
    ...typography.micro,
    color: palette.text[2],
    textTransform: 'uppercase',
    marginBottom: spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: palette.hairline,
    backgroundColor: palette.surface[2],
  },
  chipSelected: {
    backgroundColor: palette.accent[50],
    borderColor: palette.accent[500],
  },
  chipLabel: {
    ...typography.caption,
    color: palette.text[1],
    fontWeight: '600',
  },
  chipLabelSelected: {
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
  errorBanner: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: 'rgba(208, 74, 63, 0.10)',
    borderColor: palette.warn.hard,
    borderWidth: 1,
    borderRadius: radii.md,
  },
  errorBannerText: {
    ...typography.caption,
    color: palette.warn.hard,
  },
  cancel: {
    marginTop: spacing.lg,
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  cancelLabel: {
    ...typography.caption,
    color: palette.text[2],
    fontWeight: '600',
  },
});
