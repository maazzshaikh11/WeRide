/**
 * LogoTile — kept as the shared brand-mark slot for the onboarding screens, but
 * rendered as the plain WeRide mark (components/Logo) with NO tile or rim behind
 * it, so there is no road-yellow border around the logo. Identical in every theme.
 */
import React from 'react';
import { View } from 'react-native';
import Logo from '../../../components/Logo';

export default function LogoTile({ size = 116 }: { size?: number }) {
  return (
    <View testID="logo-tile">
      <Logo size={size} />
    </View>
  );
}
