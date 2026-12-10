import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { Place } from '../../../models/domain';
import { useTheme } from '../../../theme/ThemeProvider';
import { Button, List, ListItem, Sheet, TextField } from '../../../ui';
import { geocodeSearchStrict, type GeoResult } from '../../../utils/geocode';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSave: (place: Place) => boolean;
}

export default function MeetupSpotSheet({ visible, onClose, onSave }: Props) {
  const { type } = useTheme();
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [retry, setRetry] = useState(0);
  const [results, setResults] = useState<GeoResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setQuery('');
      setSubmitted('');
      setResults([]);
      setBusy(false);
      setError(null);
    }
  }, [visible]);

  useEffect(() => {
    if (!visible || !submitted) return;
    let active = true;
    void geocodeSearchStrict(submitted, 5).then((places) => {
      if (!active) return;
      setResults(places);
      if (!places.length) setError('No places found. Try adding the city.');
    }).catch(() => {
      if (active) setError('Could not search. Check your connection and try again.');
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [visible, submitted, retry]);

  const search = () => {
    if (query.trim().length < 3) return;
    setResults([]);
    setError(null);
    setBusy(true);
    setSubmitted(query.trim());
    setRetry((n) => n + 1);
  };

  return (
    <Sheet visible={visible} onClose={onClose} accessibilityLabel="Save a meetup spot">
      <View style={{ gap: 12 }}>
        <Text style={type.h2} accessibilityRole="header">Save a meetup spot</Text>
        <TextField accessibilityLabel="Search for a meetup spot" placeholder="Place, landmark or address" value={query} onChangeText={setQuery} onSubmitEditing={search} returnKeyType="search" error={error} />
        <Button label={busy ? 'Searching…' : 'Search'} onPress={search} disabled={busy || query.trim().length < 3} />
        {results.length ? (
          <List>
            {results.map(({ label, lat, lng }, i) => (
              <ListItem key={`${lat},${lng},${label}`} title={label} first={i === 0} icon="pin" onPress={() => {
                if (!onSave({ label, lat, lng })) setError('Could not save this meetup spot. Try again.');
              }} />
            ))}
          </List>
        ) : null}
      </View>
    </Sheet>
  );
}
