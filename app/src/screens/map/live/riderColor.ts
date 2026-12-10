import { avatarColor } from '../../../theme/palettes';

/** Keep a rider's map marker and roster entry the same colour. */
export function riderColor(id: string, memberIds?: readonly string[] | null): string {
  const index = memberIds?.indexOf(id) ?? -1;
  if (index >= 0) return avatarColor(index);
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return avatarColor(hash);
}
