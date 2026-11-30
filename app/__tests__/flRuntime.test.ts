/** FL runtime gates: nothing collects, trains or uploads unless the rider opted in. */
const mockStart = jest.fn(() => () => undefined);
const mockStop = jest.fn();
const mockFeedRoute = jest.fn();
const mockFeedLocation = jest.fn();
const mockGetBatch = jest.fn();
const mockRunRound = jest.fn();
const mockEnabled = jest.fn();

jest.mock('@flvoice/fl/etaDataCollection', () => ({
  EtaDataCollector: jest.fn().mockImplementation(() => ({
    feedRoute: mockFeedRoute,
    feedLocation: mockFeedLocation,
    startCollection: mockStart,
    stopCollection: mockStop,
  })),
}));
jest.mock('@flvoice/fl/flDataStore', () => ({
  FlDataStore: jest.fn().mockImplementation(() => ({ getBatch: mockGetBatch, clear: jest.fn() })),
}));
jest.mock('@flvoice/fl/flRoundLogger', () => ({
  FlRoundLogger: jest.fn().mockImplementation(() => ({ logRound: jest.fn() })),
}));
jest.mock('../src/services/flService', () => ({
  flParticipationEnabled: () => mockEnabled(),
  createFlClient: jest.fn(() => ({ runRound: mockRunRound, trainedAgainstVersion: 1 })),
}));
jest.mock('../src/services/localStorage', () => ({ getFlData: () => ({}) }));

import { startEtaCollection, stopEtaCollectionAndTrain } from '../src/services/flRuntime';

beforeEach(() => {
  jest.clearAllMocks();
  mockGetBatch.mockReturnValue([]);
  mockRunRound.mockResolvedValue(null);
});

it('does not collect or train when the rider opted out', () => {
  mockEnabled.mockReturnValue(false);
  startEtaCollection();
  stopEtaCollectionAndTrain('u1');
  expect(mockStart).not.toHaveBeenCalled();
  expect(mockRunRound).not.toHaveBeenCalled();
});

it('does not train on a ride with too few samples', () => {
  mockEnabled.mockReturnValue(true);
  mockGetBatch.mockReturnValue([{ a: 1 }]); // 1 < minimum
  stopEtaCollectionAndTrain('u1');
  expect(mockRunRound).not.toHaveBeenCalled();
});

it('runs one round when opted in with enough samples', async () => {
  mockEnabled.mockReturnValue(true);
  mockGetBatch.mockReturnValue(Array.from({ length: 10 }, () => ({ a: 1 })));
  mockRunRound.mockResolvedValue({ localLoss: 0.4, sampleCount: 10 });
  stopEtaCollectionAndTrain('u1');
  await new Promise((r) => setTimeout(r, 0));
  expect(mockRunRound).toHaveBeenCalledTimes(1);
});
