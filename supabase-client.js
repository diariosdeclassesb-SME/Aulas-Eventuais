// supabase-client.js
const SUPABASE_URL = 'https://sbbhhkcyzcyleontrexb.supabase.co';
// ⚠️ COLOQUE A SUA ANON KEY AQUI (NUNCA A SERVICE ROLE)
const SUPABASE_ANON_KEY = 'sb_publishable_kPfmfCQjWmrXHccLnM29lA_XnIQWWVr'; 

if (!window.supabase) {
    window.supabase = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}