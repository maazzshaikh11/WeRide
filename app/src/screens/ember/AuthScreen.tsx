/**
 * AuthScreen — Ember auth (prototype v-auth).
 * Sign in / Create account segmented control; email + password go through
 * the real Firebase auth + appStore identity + FCM token save.
 * STUB: "Continue with Google" — no Google OAuth backend is wired in this
 * build (missing: @react-native-google-signin/google-signin + Firebase
 * console OAuth client). The button explains this instead of dead-ending.
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { firebaseAuth, saveFcmToken } from '../../services/firebaseService';
import { useAppStore } from '../../store/appStore';
import { useToastStore } from '../../store/toastStore';
import { EmberColors, EmberFonts, EmberRadius } from '../../theme/ember';
import EmberButton from '../../components/ember/EmberButton';

export default function AuthScreen({ navigation }: any) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const setUserId = useAppStore((s) => s.setUserId);
  const push = useToastStore((s) => s.push);

  const submit = async () => {
    setLoading(true);
    setError(null);
    try {
      const cred =
        mode === 'up'
          ? await firebaseAuth.createUserWithEmailAndPassword(email.trim(), password)
          : await firebaseAuth.signInWithEmailAndPassword(email.trim(), password);
      if (mode === 'up' && name.trim()) {
        await cred.user.updateProfile({ displayName: name.trim() }).catch(() => undefined);
      }
      setUserId(cred.user.uid);
      saveFcmToken(cred.user.uid).catch(() => undefined);
      navigation.replace('Permissions');
    } catch (e: any) {
      setError(e?.message ?? 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.mark}>
          <Text style={styles.markGlyph}>W</Text>
        </View>
        <Text style={styles.title}>{'Welcome,\nrider.'}</Text>
        <Text style={styles.hint}>Sign in to find your crew.</Text>

        <View style={styles.seg}>
          <Text
            style={[styles.segBtn, mode === 'in' && styles.segOn]}
            onPress={() => setMode('in')}
            accessibilityLabel="Sign in mode"
            accessibilityRole="button"
          >
            Sign in
          </Text>
          <Text
            style={[styles.segBtn, mode === 'up' && styles.segOn]}
            onPress={() => setMode('up')}
            accessibilityLabel="Create account mode"
            accessibilityRole="button"
          >
            Create account
          </Text>
        </View>

        {mode === 'up' ? (
          <>
            <Text style={styles.klabel}>FULL NAME</Text>
            <TextInput
              style={styles.field}
              placeholder="Your name"
              placeholderTextColor={EmberColors.t3}
              value={name}
              onChangeText={setName}
              accessibilityLabel="Full name input"
            />
          </>
        ) : null}
        <Text style={styles.klabel}>EMAIL</Text>
        <TextInput
          style={styles.field}
          placeholder="you@weride.app"
          placeholderTextColor={EmberColors.t3}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          accessibilityLabel="Email input"
        />
        <Text style={styles.klabel}>PASSWORD</Text>
        <TextInput
          style={styles.field}
          placeholder="••••••••"
          placeholderTextColor={EmberColors.t3}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          accessibilityLabel="Password input"
        />

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.cta}>
          <EmberButton
            title={loading ? 'Please wait…' : mode === 'up' ? 'Create account' : 'Continue'}
            onPress={submit}
            disabled={loading}
            accessibilityLabel={mode === 'up' ? 'Create account' : 'Continue'}
          />
        </View>

        <View style={styles.orRow}>
          <View style={styles.orLine} />
          <Text style={styles.orText}>OR</Text>
          <View style={styles.orLine} />
        </View>

        <EmberButton
          title="Continue with Google"
          variant="ghost"
          onPress={() =>
            push('Google sign-in is not set up in this build — use email instead', 'warn')
          }
          accessibilityLabel="Continue with Google"
        />
        <Text style={styles.terms}>{'By continuing you agree to the Terms\n& Privacy Policy.'}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: EmberColors.bg1 },
  content: { paddingHorizontal: 20, paddingTop: 26, paddingBottom: 30 },
  mark: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: EmberColors.ember,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  markGlyph: { fontFamily: EmberFonts.display, fontSize: 30, fontWeight: '700', color: '#0B0500' },
  title: { fontFamily: EmberFonts.display, fontSize: 32, fontWeight: '700', color: EmberColors.t1 },
  hint: { fontFamily: EmberFonts.ui, fontSize: 13.5, color: EmberColors.t3, marginTop: 8, marginBottom: 22 },
  seg: {
    flexDirection: 'row',
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair,
    borderRadius: EmberRadius.pill,
    padding: 4,
    marginBottom: 20,
  },
  segBtn: {
    flex: 1,
    textAlign: 'center',
    paddingVertical: 10,
    borderRadius: EmberRadius.pill,
    fontFamily: EmberFonts.uiSemiBold,
    fontSize: 13.5,
    fontWeight: '600',
    color: EmberColors.t3,
  },
  segOn: { backgroundColor: EmberColors.ember, color: '#0B0500' },
  klabel: {
    fontFamily: EmberFonts.mono,
    fontSize: 10,
    letterSpacing: 1.8,
    color: EmberColors.t3,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 10,
  },
  field: {
    backgroundColor: EmberColors.bg2,
    borderWidth: 1,
    borderColor: EmberColors.hair2,
    borderRadius: EmberRadius.lg,
    paddingVertical: 15,
    paddingHorizontal: 16,
    fontFamily: EmberFonts.ui,
    fontSize: 15,
    color: EmberColors.t1,
  },
  error: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.danger, marginTop: 14, textAlign: 'center' },
  cta: { marginTop: 22 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 20 },
  orLine: { flex: 1, height: 1, backgroundColor: EmberColors.hair },
  orText: { fontFamily: EmberFonts.ui, fontSize: 12, color: EmberColors.t3 },
  terms: { textAlign: 'center', color: EmberColors.t3, fontSize: 11.5, marginTop: 18, lineHeight: 18 },
});
