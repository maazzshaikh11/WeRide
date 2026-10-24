/**
 * sosSms: the automatic SOS text from this phone's SIM. Platform paths (Android / iOS / module missing), the
 * permission gate, one text per contact with the exact shared words, and per-contact failures not stopping the rest.
 */
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import type { EmergencyContact } from '../src/models/domain';
import { requestSmsPermission, sendSosSms } from '../src/services/sosSms';

const send = jest.fn(async () => ({ status: 'sent' }));
const contacts: EmergencyContact[] = [
  { id: 'c1', name: 'Mom', number: '+91 98000-00000' },
  { id: 'c2', name: 'Dad', number: '9811111111' },
];
const FIX = { lat: 18.9718, lng: 73.3902 };
const BODY = 'Arjun needs help. Live location: https://maps.google.com/?q=18.9718,73.3902 — sent by WeRide SOS.';

describe('sosSms', () => {
  const origOS = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    (Platform as { OS: string }).OS = 'android';
    (NativeModules as Record<string, unknown>).Sms = { send };
    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  });
  afterEach(() => {
    (Platform as { OS: string }).OS = origOS;
    delete (NativeModules as Record<string, unknown>).Sms;
    jest.restoreAllMocks();
  });

  it('Android: one text per contact from this phone, with the sanitized number and the SOS words', async () => {
    const out = await sendSosSms(contacts, 'Arjun', FIX);
    expect(out).toEqual([{ id: 'c1', status: 'sent' }, { id: 'c2', status: 'sent' }]);
    expect(send).toHaveBeenNthCalledWith(1, '+919800000000', BODY);
    expect(send).toHaveBeenNthCalledWith(2, '9811111111', BODY);
  });

  it('a receipt the carrier never confirmed is "unknown", never "sent"', async () => {
    send.mockResolvedValueOnce({ status: 'unknown', code: 42 } as never);
    const out = await sendSosSms(contacts, 'Arjun', FIX);
    expect(out).toEqual([{ id: 'c1', status: 'unknown' }, { id: 'c2', status: 'sent' }]);
  });

  it('an answer that is not the sent receipt (old build resolving true) is "unknown"', async () => {
    send.mockResolvedValueOnce(true as never);
    expect(await sendSosSms([contacts[0]], 'Arjun', FIX)).toEqual([{ id: 'c1', status: 'unknown' }]);
  });

  it('no GPS fix: the text goes out without a location link (the words match the composer fallback)', async () => {
    await sendSosSms([{ id: 'c1', name: 'Mom', number: '+919800000000' }], 'Arjun', null);
    expect(send).toHaveBeenCalledWith('+919800000000', 'Arjun needs help. — sent by WeRide SOS.');
  });

  it('permission refused: nothing is sent and every contact is "blocked"', async () => {
    (PermissionsAndroid.check as jest.Mock).mockResolvedValue(false);
    jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      [PermissionsAndroid.PERMISSIONS.SEND_SMS]: PermissionsAndroid.RESULTS.DENIED,
    } as any);
    const out = await sendSosSms(contacts, 'Arjun', FIX);
    expect(out).toEqual([{ id: 'c1', status: 'blocked' }, { id: 'c2', status: 'blocked' }]);
    expect(send).not.toHaveBeenCalled();
  });

  it('asks for READ_PHONE_STATE too — Android 13+ reads the SIM group id while sending (getGroupIdLevel1)', async () => {
    (PermissionsAndroid.check as jest.Mock).mockResolvedValue(false);
    const multi = jest.spyOn(PermissionsAndroid, 'requestMultiple').mockResolvedValue({
      [PermissionsAndroid.PERMISSIONS.SEND_SMS]: PermissionsAndroid.RESULTS.GRANTED,
      [PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE]: PermissionsAndroid.RESULTS.GRANTED,
    } as any);
    expect(await requestSmsPermission()).toBe(true);
    expect(multi).toHaveBeenCalledWith([
      PermissionsAndroid.PERMISSIONS.SEND_SMS,
      PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE,
    ]);
  });

  it('SEND_SMS alone is still enough: telephony permission denied never blocks the text', async () => {
    (PermissionsAndroid.check as jest.Mock).mockImplementation(async (p: any) =>
      p === PermissionsAndroid.PERMISSIONS.SEND_SMS,
    );
    const phone = jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    const out = await sendSosSms(contacts, 'Arjun', FIX);
    expect(out).toEqual([{ id: 'c1', status: 'sent' }, { id: 'c2', status: 'sent' }]);
    expect(phone).toHaveBeenCalledWith(PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE);
  });

  it('one contact failing does not stop the others', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    send.mockRejectedValueOnce(new Error('no sim'));
    const out = await sendSosSms(contacts, 'Arjun', FIX);
    expect(out).toEqual([{ id: 'c1', status: 'failed' }, { id: 'c2', status: 'sent' }]);
    expect(warn).toHaveBeenCalled();
  });

  it('an empty number is a failure, not a crash', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const out = await sendSosSms([{ id: 'c1', name: 'Mom', number: '  ' }], 'Arjun', FIX);
    expect(out).toEqual([{ id: 'c1', status: 'failed' }]);
    expect(send).not.toHaveBeenCalled();
  });

  it('iOS: "unsupported" — the red screen keeps the composer hand-off', async () => {
    (Platform as { OS: string }).OS = 'ios';
    expect(await sendSosSms(contacts, 'Arjun', FIX)).toEqual([
      { id: 'c1', status: 'unsupported' }, { id: 'c2', status: 'unsupported' },
    ]);
    expect(send).not.toHaveBeenCalled();
    expect(PermissionsAndroid.request).not.toHaveBeenCalled();
  });

  it('Android without the native module (old build): "unsupported", said in the log', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    delete (NativeModules as Record<string, unknown>).Sms;
    expect(await sendSosSms(contacts, 'Arjun', FIX)).toEqual([
      { id: 'c1', status: 'unsupported' }, { id: 'c2', status: 'unsupported' },
    ]);
    expect(warn).toHaveBeenCalled();
  });

  it('requestSmsPermission: already granted -> true, never a dialog; iOS -> false', async () => {
    expect(await requestSmsPermission()).toBe(true);
    expect(PermissionsAndroid.request).not.toHaveBeenCalled();
    (Platform as { OS: string }).OS = 'ios';
    expect(await requestSmsPermission()).toBe(false);
  });
});
