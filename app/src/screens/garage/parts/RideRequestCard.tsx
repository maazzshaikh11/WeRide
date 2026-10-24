/**
 * RideRequestCard — the invitations this rider has to answer.
 *
 * The ride's leader invited the rider by name; the rider is only in the ride
 * after accepting. Declining leaves the ride alone.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { respondToRequest, RideRequest, subscribeMyRequests } from '../../../services/rideRequestService';
import { useSessionStore } from '../../../store/sessionStore';
import { useToastStore } from '../../../store/toastStore';
import { useStyles, useTheme } from '../../../theme/ThemeProvider';
import { Text } from 'react-native';
import { Button, Card } from '../../../ui';

export default function RideRequestCard() {
  const { colors, type } = useTheme();
  const s = useStyles(({ colors: c }) => ({
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
    err: { ...type.sm, color: c.bad, marginTop: 8 },
  }));
  const uid = useSessionStore((st) => st.uid);
  const push = useToastStore((st) => st.push);
  const [requests, setRequests] = useState<RideRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return undefined;
    return subscribeMyRequests(uid, setRequests, (e) => setError(String((e as Error)?.message ?? '')));
  }, [uid]);

  const answer = useCallback(
    async (req: RideRequest, accept: boolean) => {
      setBusyId(req.id);
      setError(null);
      try {
        await respondToRequest(req, accept);
        push(accept ? `You are in for ${req.ride_name}` : 'Request declined', accept ? 'success' : 'info');
      } catch (e) {
        setError(String((e as Error)?.message ?? 'Could not answer the request'));
      } finally {
        setBusyId(null);
      }
    },
    [push],
  );

  const pending = requests.filter((r) => r.state === 'pending');
  if (!pending.length) return null;

  return (
    <Card style={{ marginTop: 16 }} testID="ride-requests">
      <Text style={type.label}>RIDE REQUESTS</Text>
      {pending.map((req) => (
        <View key={req.id} style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={type.listTitle}>{req.ride_name}</Text>
            <Text style={[type.listSub, { marginTop: 2 }]}>{`${req.from_name} invited you`}</Text>
          </View>
          <Button
            label="Accept"
            variant="primary"
            size="sm"
            loading={busyId === req.id}
            onPress={() => void answer(req, true)}
            accessibilityLabel={`Accept the ride request for ${req.ride_name}`}
            testID={`accept-request-${req.id}`}
          />
          <Button
            label="Decline"
            variant="soft"
            size="sm"
            disabled={busyId === req.id}
            onPress={() => void answer(req, false)}
            accessibilityLabel={`Decline the ride request for ${req.ride_name}`}
            testID={`decline-request-${req.id}`}
          />
        </View>
      ))}
      {error ? <Text style={s.err} accessibilityLiveRegion="polite">{error}</Text> : null}
    </Card>
  );
}
