/**
 * VoiceSheet — Ember crew intercom sheet (prototype sheet-voice).
 * Wired to the REAL Person D stack: VoxClient lifecycle over the /vox
 * socket, participants from ridersStore, mic permission via the real
 * requestMicrophonePermission. Hold-to-talk broadcasts voice_active.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { getVoxSocket } from '../../../services/socketService';
import { VoxClient } from '@flvoice/vox/voxClient';
import { requestMicrophonePermission } from '@flvoice/vox/micPermission';
import { useAppStore } from '../../../store/appStore';
import { useRidersStore } from '../../../store/ridersStore';
import { useToastStore } from '../../../store/toastStore';
import { EmberColors, EmberFonts } from '../../../theme/ember';
import EmberButton from '../../../components/ember/EmberButton';
import EmberSheet from '../../../components/ember/EmberSheet';

type VoiceStatus = 'connected' | 'connecting' | 'disconnected';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function VoiceSheet({ visible, onClose }: Props) {
  const groupId = useAppStore((s) => s.groupId);
  const userId = useAppStore((s) => s.userId);
  const riders = useRidersStore((s) => s.riders);
  const push = useToastStore((s) => s.push);

  const [status, setStatus] = useState<VoiceStatus>('connecting');
  const [muted, setMuted] = useState(false);
  const voxRef = useRef<VoxClient | null>(null);

  useEffect(() => {
    if (!visible || !groupId || !userId) return;
    let cancelled = false;
    let vox: VoxClient | null = null;
    setStatus('connecting');
    (async () => {
      const mic = await requestMicrophonePermission();
      if (!mic) {
        if (!cancelled) setStatus('disconnected');
        push('Microphone denied — intercom is listen-only', 'warn');
        return;
      }
      if (cancelled) return;
      vox = new VoxClient({ groupId, riderId: userId, socket: getVoxSocket() });
      voxRef.current = vox;
      try {
        await vox.start();
        if (!cancelled) setStatus('connected');
      } catch {
        if (!cancelled) setStatus('disconnected');
      }
    })();
    return () => {
      cancelled = true;
      vox?.stop().catch(() => undefined);
      voxRef.current = null;
      setStatus('disconnected');
    };
  }, [visible, groupId, userId, push]);

  const participantCount = riders.size > 0 ? riders.size : userId ? 1 : 0;

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (!next) voxRef.current?.setVoiceActive(true);
  };

  const leave = () => {
    voxRef.current?.stop().catch(() => undefined);
    setStatus('disconnected');
    onClose();
  };

  return (
    <EmberSheet visible={visible} onClose={onClose}>
      <View style={styles.center}>
        <Text style={styles.title}>Crew intercom</Text>
        <Text style={styles.sub}>
          Push-to-talk voice · {participantCount} rider{participantCount === 1 ? '' : 's'} on the channel
        </Text>
        <Text style={styles.wave}>▂▄▆█▆▄▂</Text>
        <Text style={styles.state}>
          {status === 'connected' ? (muted ? 'Muted' : 'Channel open') : status === 'connecting' ? 'Connecting…' : 'Disconnected'}
        </Text>
        <View style={styles.cta}>
          <Pressable
            onPressIn={() => voxRef.current?.setVoiceActive(true)}
            onPressOut={() => voxRef.current?.setVoiceActive(false)}
            disabled={status !== 'connected' || muted}
            accessibilityLabel="Hold to talk"
            accessibilityRole="button"
            style={[styles.talk, (status !== 'connected' || muted) && styles.talkOff]}
          >
            <Text style={styles.talkText}>Hold to talk</Text>
          </Pressable>
        </View>
        <View style={styles.row}>
          <View style={styles.half}>
            <EmberButton
              title={muted ? 'Unmute' : 'Mute'}
              variant="ghost"
              onPress={toggleMute}
              accessibilityLabel={muted ? 'Unmute' : 'Mute'}
            />
          </View>
          <View style={styles.half}>
            <EmberButton title="Leave" variant="ghost" onPress={leave} accessibilityLabel="Leave voice channel" />
          </View>
        </View>
      </View>
    </EmberSheet>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'stretch' },
  title: { fontFamily: EmberFonts.display, fontSize: 22, color: EmberColors.t1, textAlign: 'center' },
  sub: { fontFamily: EmberFonts.ui, fontSize: 13, color: EmberColors.t3, textAlign: 'center', marginTop: 6, marginBottom: 4 },
  wave: { fontSize: 30, color: EmberColors.ember, textAlign: 'center', marginVertical: 14, letterSpacing: 4 },
  state: { fontFamily: EmberFonts.uiSemiBold, fontSize: 15, color: EmberColors.t1, textAlign: 'center' },
  cta: { marginTop: 18 },
  talk: {
    backgroundColor: EmberColors.ember,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  talkOff: { opacity: 0.45 },
  talkText: { fontFamily: EmberFonts.uiBold, fontSize: 15, fontWeight: '700', color: '#0B0500' },
  row: { flexDirection: 'row', gap: 10, marginTop: 10 },
  half: { flex: 1 },
});
