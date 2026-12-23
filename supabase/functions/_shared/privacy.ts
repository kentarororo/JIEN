// @ts-ignore Deno resolves npm: in Supabase Edge Functions.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// Read under the caller's JWT. Neither request fields nor old profile flags
// are proof of current permission.
export async function allowsAi(client: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await client.from('privacy_choices')
    .select('notice_version,sync_allowed,ai_allowed').eq('user_id', userId).maybeSingle();
  return !error && data?.notice_version === 1 && data.sync_allowed === true && data.ai_allowed === true;
}
