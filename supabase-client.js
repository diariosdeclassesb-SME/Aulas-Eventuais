// supabase-client.js
const SUPABASE_URL = 'https://sbbhhkcyzcyleontrexb.supabase.co';
// Chave pública (publishable). NUNCA coloque aqui a service_role/secret.
const SUPABASE_ANON_KEY = 'sb_publishable_kPfmfCQjWmrXHccLnM29lA_XnIQWWVr';

// O script do CDN cria "window.supabase" como a BIBLIOTECA (com createClient).
// Aqui trocamos pelo CLIENTE pronto (com .auth, .from, .rpc), só uma vez.
if (window.supabase && typeof window.supabase.createClient === 'function') {
    window.supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}