/**
 * RouteSheet — the modal route-details sheet, opened from the live screen's
 * ROUTE side button (spec §3.3.8, §4.6). The map's primary affordance is now
 * the draggable RouteBottomSheet; this modal remains for the side-button path.
 * The body lives in RouteDetailsContent so both stay in sync.
 */
import React from 'react';
import { Sheet } from '../ui';
import RouteDetailsContent from './RouteDetailsContent';

interface Props {
  visible: boolean;
  onClose: () => void;
  avoidHazards?: boolean;
  onToggleAvoidHazards?: () => void;
  onOpenInGoogleMaps?: () => void;
}

export default function RouteSheet({ visible, onClose, avoidHazards = false, onToggleAvoidHazards, onOpenInGoogleMaps }: Props) {
  return (
    <Sheet visible={visible} onClose={onClose} halfHeight testID="route-sheet" accessibilityLabel="Route details">
      <RouteDetailsContent
        avoidHazards={avoidHazards}
        onToggleAvoidHazards={onToggleAvoidHazards}
        onOpenInGoogleMaps={onOpenInGoogleMaps}
      />
    </Sheet>
  );
}
