/**
 * The crew voice channel's lifetime.
 *
 * On device the mic died after a rider left the ride and rejoined the same
 * one: the old client was still stopping (it still held the microphone) while
 * the new one asked for it, and the new client was installed after the stop.
 * The channel is now serialised: a start waits for a pending stop, and a start
 * that is superseded tears its own client down.
 */
jest.mock('@flvoice/vox/micPermission', () => ({
  checkMicrophonePermission: jest.fn().mockResolvedValue(true),
  requestMicrophonePermission: jest.fn().mockResolvedValue(true),
}));

const mockVoxStart = jest.fn().mockResolvedValue(undefined);
const mockVoxStop = jest.fn().mockResolvedValue(undefined);
const mockVoxInstances: { start: jest.Mock; stop: jest.Mock }[] = [];
jest.mock('@flvoice/vox/voxClient', () => ({
  VoxClient: jest.fn().mockImplementation(() => {
    const inst = { start: mockVoxStart, stop: mockVoxStop, isMuted: false, setMuted: jest.fn() };
    mockVoxInstances.push(inst);
    return inst;
  }),
}));
jest.mock('../src/services/socketService', () => ({
  getVoxSocket: jest.fn(() => ({ on: jest.fn(), off: jest.fn(), emit: jest.fn() })),
  disconnectSockets: jest.fn(),
}));
const mockIce = { turnServers: [{ urls: ['turn:1.2.3.4:3478'], username: 'u', credential: 'c' }] };
jest.mock('../src/services/turnService', () => ({ fetchTurnIce: jest.fn() }));

import { VoxClient } from '@flvoice/vox/voxClient';
import { fetchTurnIce } from '../src/services/turnService';
import { startVoice, stopVoice, useVoiceStore } from '../src/hooks/useVoiceChannel';

const mockVoxClient = VoxClient as unknown as jest.Mock;
const mockFetchTurnIce = fetchTurnIce as jest.Mock;

describe('crew voice channel', () => {
  beforeEach(async () => {
    await stopVoice();
    mockVoxInstances.length = 0;
    mockVoxStart.mockClear();
    mockVoxStop.mockClear();
    mockVoxClient.mockClear();
    mockFetchTurnIce.mockReset().mockResolvedValue(mockIce);
    useVoiceStore.setState({ status: 'off', talking: false, muted: false, speakingPeerIds: [] });
  });

  it('joining makes the channel live, with the minted relay', async () => {
    await startVoice('g1', 'me');
    expect(mockVoxStart).toHaveBeenCalledTimes(1);
    expect(mockVoxClient.mock.calls[0][0].ice).toEqual(mockIce);
    expect(useVoiceStore.getState().status).toBe('live');
  });

  it('still joins STUN-only when the relay cannot be fetched', async () => {
    mockFetchTurnIce.mockResolvedValue(undefined);
    await startVoice('g1', 'me');
    expect(mockVoxClient.mock.calls[0][0].ice).toBeUndefined();
    expect(useVoiceStore.getState().status).toBe('live');
  });

  it('asking twice for the same ride does not open a second microphone', async () => {
    const a = startVoice('g1', 'me');
    const b = startVoice('g1', 'me');
    await Promise.all([a, b]);
    expect(mockVoxInstances.length).toBe(1);
  });

  it('a start that is superseded by a stop leaves no client behind (the rejoin bug)', async () => {
    let release!: () => void;
    mockVoxStart.mockImplementationOnce(() => new Promise<void>((r) => { release = r; }));

    const joining = startVoice('g1', 'me');
    // The rider leaves the ride while we were still joining.
    await stopVoice();
    release();
    await joining;

    // The superseded client must be torn down instead of holding the microphone.
    expect(mockVoxStop).toHaveBeenCalledTimes(1);
    expect(useVoiceStore.getState().status).toBe('off');
  });

  it('a new join waits for the old client to release the microphone', async () => {
    let releaseStop!: () => void;
    mockVoxStop.mockImplementationOnce(() => new Promise<void>((r) => { releaseStop = r; }));

    await startVoice('g1', 'me');
    const stopping = stopVoice();
    const rejoining = startVoice('g1', 'me');
    // The second join must not have asked for the mic yet.
    expect(mockVoxInstances.length).toBe(1);
    releaseStop();
    await stopping;
    await rejoining;
    expect(mockVoxInstances.length).toBe(2);
    expect(useVoiceStore.getState().status).toBe('live');
  });

  it('a microphone that is still held by the old client is retried, not given up on', async () => {
    // This is what the device showed: the first join failed because the mic had
    // not been released yet, and the channel stayed dead without a trace.
    mockVoxStart.mockRejectedValueOnce(new Error('AudioRecord start error'));

    await startVoice('g1', 'me');

    expect(mockVoxStart).toHaveBeenCalledTimes(2);
    expect(useVoiceStore.getState().status).toBe('live');
  });
});
