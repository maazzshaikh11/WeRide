import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { useRouteFit } from '../src/screens/map/useRouteFit';
import { planFitCenter } from '../src/utils/mapFit';

const PAD: [number, number, number, number] = [100, 60, 240, 32];
const LONG = [
  { lat: 18.5204, lng: 73.8567 },
  { lat: 18.7546, lng: 73.4062 },
];
const SAME = [
  { lat: 18.5204, lng: 73.8567 },
  { lat: 18.5204, lng: 73.8567 },
];

// The hook writes ONE primitive (setCamera with centre + zoom). fitBounds is gone
// by design: an animated fitBounds fought the follow camera and crashed MapLibre.
function makeCamera() {
  return { setCamera: jest.fn() };
}

type Props = {
  camera: ReturnType<typeof makeCamera>;
  mapReady?: boolean;
  following?: boolean;
  points?: typeof LONG;
  signature?: string;
};

let api: ReturnType<typeof useRouteFit> | null = null;

function Harness({ camera, mapReady = true, following = false, points = LONG, signature = 's1' }: Props) {
  api = useRouteFit({
    cameraRef: { current: camera } as any,
    mapReady,
    following,
    points,
    signature,
    padding: PAD,
  });
  return null;
}

function mount(props: Props) {
  let r!: TestRenderer.ReactTestRenderer;
  act(() => {
    r = TestRenderer.create(<Harness {...props} />);
  });
  return {
    update: (next: Props) =>
      act(() => {
        r.update(<Harness {...next} />);
      }),
  };
}

const expectedStop = (points: typeof LONG) => {
  const plan = planFitCenter(points)!;
  return {
    centerCoordinate: plan.center,
    zoomLevel: plan.zoom,
    pitch: 0,
    heading: 0,
    padding: { paddingTop: 100, paddingRight: 60, paddingBottom: 240, paddingLeft: 32 },
    animationDuration: 700,
    animationMode: 'easeTo',
  };
};

describe('useRouteFit', () => {
  it('frames the route once with UI-clearing padding when the map is ready', () => {
    const camera = makeCamera();
    mount({ camera });
    expect(camera.setCamera).toHaveBeenCalledTimes(1);
    expect(camera.setCamera).toHaveBeenCalledWith(expectedStop(LONG));
  });

  it('waits for the map to load', () => {
    const camera = makeCamera();
    const m = mount({ camera, mapReady: false });
    expect(camera.setCamera).not.toHaveBeenCalled();
    m.update({ camera, mapReady: true });
    expect(camera.setCamera).toHaveBeenCalledTimes(1);
  });

  it('does not re-fit on a re-route (same signature) — never fights the rider', () => {
    const camera = makeCamera();
    const m = mount({ camera });
    m.update({ camera, points: [...LONG, { lat: 18.6, lng: 73.6 }] }); // geometry changed
    expect(camera.setCamera).toHaveBeenCalledTimes(1);
  });

  it('re-fits when the signature changes (new destination / first route)', () => {
    const camera = makeCamera();
    const m = mount({ camera });
    m.update({ camera, signature: 's2' });
    expect(camera.setCamera).toHaveBeenCalledTimes(2);
  });

  it('never moves the camera while following the rider', () => {
    const camera = makeCamera();
    mount({ camera, following: true });
    expect(camera.setCamera).not.toHaveBeenCalled();
  });

  it('re-frames the route when leaving follow mode', () => {
    const camera = makeCamera();
    const m = mount({ camera, following: true });
    m.update({ camera, following: false });
    expect(camera.setCamera).toHaveBeenCalledTimes(1);
  });

  it("markFitted keeps the rider's own camera position when they pan out of follow mode", () => {
    const camera = makeCamera();
    const m = mount({ camera, following: true });
    act(() => api!.markFitted());
    m.update({ camera, following: false });
    expect(camera.setCamera).not.toHaveBeenCalled();
  });

  it('SAME start and end → centres at street zoom with padding', () => {
    const camera = makeCamera();
    mount({ camera, points: SAME });
    expect(camera.setCamera).toHaveBeenCalledWith({
      centerCoordinate: [73.8567, 18.5204],
      zoomLevel: 16,
      pitch: 0,
      heading: 0,
      padding: { paddingTop: 100, paddingRight: 60, paddingBottom: 240, paddingLeft: 32 },
      animationDuration: 700,
      animationMode: 'easeTo',
    });
  });

  it('does nothing without usable points', () => {
    const camera = makeCamera();
    mount({ camera, points: [] });
    expect(camera.setCamera).not.toHaveBeenCalled();
  });

  it('does not mark the fit as done when the camera ref is not attached yet', () => {
    const camera = makeCamera();
    const ref: { current: any } = { current: null };
    function Late({ ready }: { ready: boolean }) {
      useRouteFit({
        cameraRef: ref as any,
        mapReady: ready,
        following: false,
        points: LONG,
        signature: 'a',
        padding: PAD,
      });
      return null;
    }
    let r!: TestRenderer.ReactTestRenderer;
    act(() => { r = TestRenderer.create(<Late ready />); });
    expect(camera.setCamera).not.toHaveBeenCalled(); // no camera → nothing to move

    ref.current = camera; // camera attaches later
    act(() => { r.update(<Late ready={false} />); });
    act(() => { r.update(<Late ready />); }); // map (re)loads
    expect(camera.setCamera).toHaveBeenCalledTimes(1);
  });
});
