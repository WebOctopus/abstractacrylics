import { supabaseAdmin } from './supabase';

/**
 * Hold originals for the length of the Checkout Session so two people can't pay
 * for the same painting. A single conditional UPDATE per artwork makes this atomic.
 * Returns false (and releases anything it took) if any original is already held.
 */
export async function reserveOriginals(artworkIds: string[], sessionRef: string, until: Date): Promise<boolean> {
  const db = supabaseAdmin();
  const taken: string[] = [];
  const nowIso = new Date().toISOString();
  for (const id of artworkIds) {
    const { data, error } = await db
      .from('artworks')
      .update({ original_status: 'reserved', reserved_until: until.toISOString(), reserved_session_id: sessionRef })
      .eq('id', id)
      .or(`original_status.eq.available,and(original_status.eq.reserved,reserved_until.lt.${nowIso})`)
      .select('id');
    if (error || !data?.length) {
      await releaseOriginals(taken, sessionRef);
      if (error) throw error;
      return false;
    }
    taken.push(id);
  }
  return true;
}

/** Put held originals back on sale (only those held by this session). */
export async function releaseOriginals(artworkIds: string[], sessionRef: string): Promise<void> {
  if (!artworkIds.length) return;
  const { error } = await supabaseAdmin()
    .from('artworks')
    .update({ original_status: 'available', reserved_until: null, reserved_session_id: null })
    .in('id', artworkIds)
    .eq('original_status', 'reserved')
    .eq('reserved_session_id', sessionRef);
  if (error) throw error;
}
