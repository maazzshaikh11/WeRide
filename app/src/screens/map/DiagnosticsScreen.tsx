/**
 * E — diagnostics MVP (s2). Deliberately small: effective flags, Safe Mode,
 * breaker log, last 50 errors, counters, one Copy button (< 8 KB) and the
 * mock-location explanation. Opened by long-pressing the compass.
 */
import React, { useCallback, useState } from 'react';
import { ScrollView, Share, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { MAP_FLAGS, MapFlag, isSafeMode, setFlagOverride, setSafeMode } from '../../config/mapFlags';
import { allCounters, diagnosticsText, effectiveFlags, mockLocationCount, recentErrors } from '../../services/mapDiagnostics';

export default function DiagnosticsScreen(): React.ReactElement {
  const [, force] = useState(0);
  const refresh = useCallback(() => force((n) => n + 1), []);

  const onToggleSafeMode = (on: boolean) => {
    setSafeMode(on);
    refresh();
  };

  const onCopy = async () => {
    const text = diagnosticsText();
    await Share.share({ message: text });
  };

  const flags = effectiveFlags();
  // QA builds only: per-flag switches. Safe Mode still overrides them.
  const qaEditable = __DEV__ || flags['sim.enabled'];
  const errors = recentErrors();
  const counters = allCounters();
  const mock = mockLocationCount();

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} testID="diagnostics-screen">
      <Text style={styles.title}>Map diagnostics</Text>

      <View style={styles.row}>
        <Text style={styles.label}>Safe Mode (all post-M1 features off)</Text>
        <Switch
          value={isSafeMode()}
          onValueChange={onToggleSafeMode}
          accessibilityRole="switch"
          accessibilityLabel="Safe Mode: turn every post-M1 map feature off"
          accessibilityState={{ checked: isSafeMode() }}
          testID="safe-mode-switch"
        />
      </View>

      {mock > 0 ? (
        <Text style={styles.warn}>
          Mock location detected ({mock}x): your position is not being shared.
        </Text>
      ) : null}

      <Text style={styles.section}>Effective flags</Text>
      {Object.entries(flags).map(([k, v]) =>
        qaEditable ? (
          <View key={k} style={styles.flagRow}>
            <Text style={v ? styles.on : styles.off}>{k}</Text>
            <Switch
              value={v}
              disabled={isSafeMode()}
              onValueChange={(next) => {
                setFlagOverride(k as MapFlag, next);
                refresh();
              }}
              accessibilityRole="switch"
              accessibilityLabel={`${k} flag`}
              accessibilityState={{ checked: v, disabled: isSafeMode() }}
              testID={`flag-${k}`}
            />
          </View>
        ) : (
          <Text key={k} style={v ? styles.on : styles.off}>
            {k} = {String(v)}
          </Text>
        ),
      )}
      {qaEditable ? <Text style={styles.muted}>QA build: switches are persisted; Safe Mode overrides them.</Text> : null}

      <Text style={styles.section}>Counters</Text>
      {Object.keys(counters).length === 0 ? (
        <Text style={styles.muted}>(none)</Text>
      ) : (
        Object.entries(counters).map(([k, v]) => (
          <Text key={k} style={styles.muted}>
            {k} = {v}
          </Text>
        ))
      )}

      <Text style={styles.section}>Breaker</Text>
      <Text style={styles.muted}>see Copy (last 10 events)</Text>

      <Text style={styles.section}>Errors ({errors.length})</Text>
      {errors.length === 0 ? (
        <Text style={styles.muted}>(none)</Text>
      ) : (
        errors.slice(-10).map((e, i) => (
          <Text key={`${e.at}-${i}`} style={styles.error}>
            {e.at} [{e.source}] {e.message}
          </Text>
        ))
      )}

      <TouchableOpacity style={styles.copy} onPress={onCopy} accessibilityLabel="Copy diagnostics" testID="copy-diagnostics">
        <Text style={styles.copyText}>Copy diagnostics (&lt; 8 KB)</Text>
      </TouchableOpacity>

      <Text style={styles.footnote}>
        Some Android GNSS integrations deliver mock positions through the mock-provider API; those fixes are
        rejected, not fused, and never published. Geolocation is not recorded here.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0e0e10' },
  content: { padding: 16, paddingBottom: 40 },
  title: { color: '#fff', fontSize: 20, fontWeight: '700', marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { color: '#ddd', flex: 1 },
  section: { color: '#9aa0a6', marginTop: 18, marginBottom: 6, fontWeight: '700' },
  flagRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  on: { color: '#5bd67a', fontSize: 12 },
  off: { color: '#8a8f98', fontSize: 12 },
  muted: { color: '#b7bcc4', fontSize: 12 },
  error: { color: '#ff9a8a', fontSize: 12, marginBottom: 2 },
  warn: { color: '#ffcf6b', marginTop: 10 },
  copy: { marginTop: 20, backgroundColor: '#2b6cf6', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  copyText: { color: '#fff', fontWeight: '700' },
  footnote: { color: '#7d838c', fontSize: 11, marginTop: 18, lineHeight: 16 },
});
