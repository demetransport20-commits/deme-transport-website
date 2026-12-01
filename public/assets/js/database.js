(function () {
  const cfg = window.DEME_SUPABASE_CONFIG || {};
  let client = null;
  const configured = () => !!(window.supabase && cfg.url && cfg.anonKey &&
    cfg.url.startsWith('https://') && !cfg.url.includes('PASTE_') && !cfg.anonKey.includes('PASTE_'));
  if (configured()) client = window.supabase.createClient(cfg.url, cfg.anonKey);

  window.DEME_DB = {
    isConfigured: configured,
    client: () => client,
    async saveInquiry(payload) {
      if (!client) throw new Error('Database is not configured');
      const { error } = await client.from('inquiries').insert(payload);
      if (error) throw error;
      return true;
    },
    async loadPublicRates() {
      if (!client) return [];
      const { data, error } = await client.from('route_rates')
        .select('id,corridor,origin,destination,rate_etb,active')
        .eq('active', true).order('origin');
      if (error) throw error;
      return data || [];
    }
  };

  document.addEventListener('DOMContentLoaded', async () => {
    if (!client) return;
    try {
      const rows = await window.DEME_DB.loadPublicRates();
      if (!Array.isArray(window.dailyRates)) return;
      const labels = {
        djibouti: { en: 'Djibouti', am: 'ጅቡቲ', om: 'Jibuutii' },
        domestic: { en: 'Domestic', am: 'የሀገር ውስጥ', om: 'Keessaa' }
      };
      window.dailyRates = rows.map(r => ({
        id: r.id, corridor: r.corridor,
        label: labels[r.corridor] || labels.domestic,
        origin: r.origin, destination: r.destination, rate: Number(r.rate_etb)
      }));
      if (typeof window.renderRouteTable === 'function') window.renderRouteTable();
    } catch (e) { console.warn('Could not load shared route rates:', e); }
  });
})();
