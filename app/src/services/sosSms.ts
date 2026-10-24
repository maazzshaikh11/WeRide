/**
 * The SOS text to the rider's OWN emergency contacts, sent from this phone's SIM (`SmsManager`, Android):
 * free, works with no data, and uses the same words as the composer fallback (`sosSmsBody`). iOS forbids
 * apps sending SMS, so there the red screen keeps the composer hand-off. "sent" means the carrier's
 * sent-receipt came back OK (the OS accepted the text for delivery); no receipt — a rejected one or none
 * within the native 15 s — is "unknown", because the text may still have gone out.
 */
/* eslint-disable no-console -- the failing paths are logged for diagnostics; the red screen shows the real outcome */
import { NativeModules, PermissionsAndroid, Platform } from 'react-native';
import type { EmergencyContact } from '../models/domain';
import { smsRecipient, sosSmsBody } from './sosFormat';
import type { Fix } from './sosFormat';

export type SmsStatus = 'sent' | 'failed' | 'blocked' | 'unsupported' | 'unknown';
export interface SmsOutcome {
  id: string;
  status: SmsStatus;
}

/** What the native module resolves once the carrier's sent-receipt is in (or the send timed out). */
interface SmsSendResult {
  status?: string;
}

interface SmsNative {
  send: (address: string, body: string) => Promise<SmsSendResult | null | undefined>;
}

const nativeSms = (): SmsNative | null => {
  try {
    return (NativeModules as { Sms?: SmsNative }).Sms ?? null;
  } catch {
    return null;
  }
};

/**
 * Ask for the SMS permission (Android; `true` when it was granted before). Asked when a contact is saved
 * (AddContactSheet) so an emergency never starts with a system dialog on top of the red screen.
 * READ_PHONE_STATE rides along because Android 13+ reads the SIM group id inside the SMS routine and
 * fails with SecurityException(getGroupIdLevel1) without it; SEND_SMS stays the only gate.
 */
export async function requestSmsPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  try {
    const sms = PermissionsAndroid.PERMISSIONS.SEND_SMS;
    const phone = PermissionsAndroid.PERMISSIONS.READ_PHONE_STATE;
    if (await PermissionsAndroid.check(sms)) {
      // Await it: the SMS routine needs this grant to finish the send, so a
      // dialog fired and forgotten would just produce a failed text.
      if (!(await PermissionsAndroid.check(phone))) await PermissionsAndroid.request(phone);
      return true;
    }
    const granted = await PermissionsAndroid.requestMultiple([sms, phone]);
    return granted[sms] === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/** One text per contact, from this phone, with the position the SOS was sent with. */
export async function sendSosSms(contacts: EmergencyContact[], name: string | null, fix: Fix | null): Promise<SmsOutcome[]> {
  const unsupported = (): SmsOutcome[] => contacts.map((c) => ({ id: c.id, status: 'unsupported' as SmsStatus }));
  if (Platform.OS !== 'android') return unsupported();
  const mod = nativeSms();
  if (!mod) {
    console.warn('[sosSms] the SMS native module is missing from this build');
    return unsupported();
  }
  if (!(await requestSmsPermission())) return contacts.map((c) => ({ id: c.id, status: 'blocked' as SmsStatus }));

  const body = sosSmsBody(name, fix);
  const out: SmsOutcome[] = [];
  for (const c of contacts) {
    const address = smsRecipient(c.number);
    try {
      if (!address) throw new Error('empty number');
      const result = await mod.send(address, body);
      // Anything but the carrier's OK receipt is unconfirmed — including an old build answering `true`.
      out.push({ id: c.id, status: result?.status === 'sent' ? 'sent' : 'unknown' });
    } catch (e) {
      console.warn(`[sosSms] text to contact ${c.id} failed:`, e);
      out.push({ id: c.id, status: 'failed' });
    }
  }
  return out;
}
