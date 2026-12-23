import "server-only";
import { hasDatabaseConfiguration, listBirthdayWishRecords } from "@/lib/database";

export interface WishState {
  count: number;
  hasWished: boolean;
}

/** This year's wishes for each person, and whether this visitor sent one. */
export async function getWishStates(
  year: number,
  personIds: number[],
  voterKey: string | null
): Promise<Map<number, WishState>> {
  const states = new Map(personIds.map((id) => [id, { count: 0, hasWished: false }]));
  if (!hasDatabaseConfiguration()) return states;
  const wishes = await listBirthdayWishRecords(year, personIds).catch(() => []);
  for (const { person_id, voter_key } of wishes) {
    const state = states.get(person_id);
    if (!state) continue;
    state.count += 1;
    if (voter_key === voterKey) state.hasWished = true;
  }
  return states;
}
