/**
 * AddRiderSheet — add a rider to the ride by their name.
 *
 * Display names are unique (the rider claims one name), so the lookup is an
 * exact match on the name. The rider is not in the ride yet: they get an
 * invitation and have to approve it before they ride along.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { findByUsername } from '../services/userService';
import { useStyles, useTheme } from '../theme/ThemeProvider';
import { Avatar, Button, List, ListItem, Sheet, TextField } from '../ui';
import { colorForUid } from '../screens/garage/crew/CrewAvatars';

export interface AddRiderSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Called with the rider to invite. */
  onInvite: (rider: { uid: string; name: string }) => void;
  /** uids already added (they are not offered again). */
  existingUids?: readonly string[];
}

/** The rider's initials from their name (the profile is not loaded yet). */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.trim().slice(0, 2).toUpperCase();
}

export default function AddRiderSheet({ visible, onClose, onInvite, existingUids = [] }: AddRiderSheetProps) {
  const { type } = useTheme();
  const s = useStyles(({ colors: c }) => ({
    err: { ...type.sm, color: c.bad, marginTop: 10 },
    hint: { ...type.sm, marginTop: 10 },
  }));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ uid: string; name: string } | null>(null);

  useEffect(() => {
    if (!visible) {
      setQuery('');
      setFound(null);
      setError(null);
    }
  }, [visible]);

  const search = useCallback(async () => {
    const name = query.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    setFound(null);
    try {
      const hit = await findByUsername(name);
      if (!hit) {
        setError('No rider with that name. Check the spelling — names are exact.');
      } else if (existingUids.includes(hit.uid)) {
        setError('That rider is already in this ride.');
      } else {
        setFound(hit);
      }
    } catch {
      setError('Could not look that name up. Check your connection.');
    } finally {
      setBusy(false);
    }
  }, [query, existingUids]);

  return (
    <Sheet visible={visible} onClose={onClose} testID="sheet-AddRider" accessibilityLabel="Add a rider by name">
      <Text style={type.h2} accessibilityRole="header">Add a rider</Text>
      <Text style={[type.sm, { marginTop: 8 }]}>Type the rider's name. They will get a request and have to accept it.</Text>
      <TextField
        value={query}
        onChangeText={(v) => { setQuery(v); setError(null); setFound(null); }}
        placeholder="Their name"
        autoCapitalize="words"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel="Rider name"
        testID="add-rider-name"
        style={{ marginTop: 16 }}
      />
      <Button label="Search" variant="soft" style={{ marginTop: 12 }} loading={busy} onPress={() => void search()} testID="add-rider-search" />
      {error ? <Text style={s.err} accessibilityLiveRegion="polite" testID="add-rider-error">{error}</Text> : null}
      {found ? (
        <List style={{ marginTop: 12 }}>
          <ListItem
            first
            icon="users"
            title={found.name}
            subtitle="Send a ride request"
            right={<Avatar size={32} ring={false} initials={initialsOf(found.name)} color={colorForUid(found.uid)} />}
          />
          <Button
            label={`Invite ${found.name}`}
            variant="primary"
            style={{ marginTop: 12 }}
            onPress={() => { onInvite(found); onClose(); }}
            testID="add-rider-invite"
          />
        </List>
      ) : null}
      <View style={{ height: 8 }} />
    </Sheet>
  );
}
