/**
 * AuthOtp — step 2 of 5 (demo `auth-otp`): six code boxes + the digit keypad. The 6th digit confirms the code with
 * Firebase; success resets to `Boot` (which sends new riders to Profile and onboarded riders to the Garage).
 * Resend has a real 60 s countdown; a wrong code shakes the boxes, an expired one asks for a new text.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TextInput, View } from 'react-native';
import { CodeBoxes, Motion, PressableScale, Screen, Stepper, TopBar, haptic, useReducedMotion } from '../../ui';
import { useStyles, useTheme } from '../../theme/ThemeProvider';
import { useResponsive } from '../../theme/responsive';
import { AuthFlowError, confirmPhoneCode, pendingPhoneNumber, startPhoneSignIn } from '../../services/authService';
import { useSessionStore } from '../../store/sessionStore';

export const RESEND_SECONDS = 60;
export const CODE_LENGTH = 6;

/** "+919876543210" → "+91 98765 43210"; anything else is shown as given. */
export function formatPhone(e164: string | null): string {
  if (!e164) return 'your phone';
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

/** "Resend in 0:24" */
export function resendLabel(seconds: number): string {
  return `Resend in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function useCountdown(start: number): [number, () => void] {
  const [left, setLeft] = useState(start);
  const [run, setRun] = useState(0);
  useEffect(() => {
    setLeft(start);
    const deadline = Date.now() + start * 1000;
    const id = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setLeft(remaining);
      if (!remaining) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [run, start]);
  return [left, () => setRun((r) => r + 1)];
}

const otpStyles = StyleSheet.create({
  /** The real input sits over the code boxes and is invisible: the boxes are the readout. */
  hiddenInput: { position: 'absolute', left: 0, right: 0, top: 0, height: 64, opacity: 0 },
});

export default function AuthOtpScreen({ navigation }: any) {
  const { type } = useTheme();
  const { isShortHeight } = useResponsive();
  const s = useStyles(({ colors: c, type: t }) => ({
    metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, minHeight: 44 },
    err: { ...t.sm, color: c.bad, marginTop: 4 },
    resend: { minHeight: 44, justifyContent: 'center' },
  }));
  const reduced = useReducedMotion();
  const phone = useRef(pendingPhoneNumber()).current;
  const uid = useSessionStore((s2) => s2.uid);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [left, restart] = useCountdown(RESEND_SECONDS);
  const shake = useRef(new Animated.Value(0)).current;
  const done = useRef(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const finish = useCallback(() => {
    if (done.current) return;
    done.current = true;
    navigation.reset({ index: 0, routes: [{ name: 'Boot' }] });
  }, [navigation]);

  // Android can verify the SMS by itself: the session appears without a code being typed.
  useEffect(() => {
    if (uid) finish();
  }, [uid, finish]);

  const shakeBoxes = () => {
    haptic('error');
    if (reduced) return;
    const d = Motion.shake.distance * 1.5;
    const step = (to: number) => Animated.timing(shake, { toValue: to, duration: Motion.shake.stepMs, useNativeDriver: true });
    Animated.sequence([step(-d), step(d), step(-d), step(d / 2), step(0)]).start();
  };

  const verify = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      await confirmPhoneCode(value);
      haptic('success');
      finish();
    } catch (e) {
      if (!alive.current) return;
      shakeBoxes();
      setError(e instanceof AuthFlowError ? e.message : 'Something went wrong. Please try again.');
      setCode('');
    } finally {
      if (alive.current) setBusy(false);
    }
  };


  const resend = async () => {
    if (left > 0 || resending || busy) return;
    if (!phone) {
      navigation.goBack();
      return;
    }
    setResending(true);
    setError(null);
    try {
      await startPhoneSignIn(phone, true);
      if (!alive.current) return;
      setCode('');
      restart();
    } catch (e) {
      if (alive.current) setError(e instanceof AuthFlowError ? e.message : 'Something went wrong. Please try again.');
    } finally {
      if (alive.current) setResending(false);
    }
  };

  return (
    <Screen testID="screen-AuthOtp">
      {/* the phone's own keyboard types the code — the app draws no keypad of its own */}
      <TopBar onBack={() => navigation.goBack()} style={isShortHeight ? { marginBottom: 8 } : undefined} />
      <Stepper step={2} style={isShortHeight ? { marginBottom: 10 } : undefined} />
      <Text style={type.label}>STEP 2 OF 5</Text>
      <Text style={[type.h1, { marginTop: isShortHeight ? 8 : 12 }]} accessibilityRole="header">Enter the{'\n'}6-digit code.</Text>
      <Text style={[type.body, { marginTop: isShortHeight ? 6 : 12 }]} testID="sent-to">
        Code requested for <Text style={type.bodyStrong}>{formatPhone(phone)}</Text>
      </Text>
      <Animated.View style={{ marginTop: isShortHeight ? 14 : 24, transform: [{ translateX: shake }] }}>
        <CodeBoxes value={code} length={CODE_LENGTH} error={Boolean(error)} height={isShortHeight ? 52 : 64} testID="code-boxes" />
        {/* The real input sits over the boxes (the boxes are the readout): the rider
            types the code on the phone's keyboard, one prompt, one answer. */}
        <TextInput
          value={code}
          onChangeText={(text: string) => {
            if (busy || resending) return; // the code is being checked — no second attempt
            const next = text.replace(/[^0-9]/g, '').slice(0, CODE_LENGTH);
            setCode(next);
            if (error) setError(null);
            if (next.length === CODE_LENGTH) verify(next);
          }}
          autoFocus
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          maxLength={CODE_LENGTH}
          style={otpStyles.hiddenInput}
          accessibilityLabel="6-digit code"
          testID="otp-code-input"
        />
      </Animated.View>
      {error ? (
        <Text style={s.err} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="otp-error">{error}</Text>
      ) : null}
      <View style={s.metaRow}>
        <Text style={type.sm} accessibilityLiveRegion="polite">{busy ? 'Checking…' : ''}</Text>
        {left > 0 ? (
          <Text style={type.sm} testID="resend-countdown">{resendLabel(left)}</Text>
        ) : (
          <PressableScale
            style={s.resend}
            onPress={resend}
            disabled={resending || busy}
            accessibilityRole="button"
            accessibilityLabel="Resend code"
            testID="resend-code"
          >
            <Text style={[type.bodyStrong, { textDecorationLine: 'underline' }]}>Resend code</Text>
          </PressableScale>
        )}
      </View>
      {left === 0 && !busy ? (
        <Text style={type.sm}>No SMS? Check the number above and your mobile signal. You can also go back and use email.</Text>
      ) : null}
    </Screen>
  );
}
