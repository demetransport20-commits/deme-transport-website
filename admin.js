(() => {
  const cfg = window.DEME_SUPABASE_CONFIG || {};
  const ready = window.supabase && cfg.url && cfg.anonKey &&
    cfg.url.startsWith('https://') && !cfg.url.includes('PASTE_') && !cfg.anonKey.includes('PASTE_');
  const $ = id => document.getElementById(id);
  let db = null;

  const DOC_LABELS = {
    bolo: 'Annual Inspection (ቦሎ)',
    insurance: 'Insurance (ኢንሹራንስ)',
    cargo_permit: 'Transport Permit (ፍቃድ)',
    license: 'Driver License (መንጃ ፍቃድ)',
    other: 'Other'
  };

  const TABS = ['inquiries', 'vehicles', 'shipments', 'rates', 'documents', 'expenses'];

  const msg = (t, ok = false) => {
    const el = $('actionMsg');
    if (!el) return;
    el.textContent = t;
    el.className = ok ? 'ok' : 'error';
  };

  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function fmtETB(n) {
    return Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function daysUntil(dateStr) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(dateStr + 'T00:00:00');
    return Math.ceil((target - today) / (1000 * 60 * 60 * 24));
  }

  function statusBadge(days) {
    if (days < 0) return '<span class="badge badge-expired">Expired</span>';
    if (days <= 15) return '<span class="badge badge-urgent">Urgent</span>';
    if (days <= 30) return '<span class="badge badge-soon">Due Soon</span>';
    return '<span class="badge badge-valid">Valid</span>';
  }

  if (!ready) {
    $('loginMsg').textContent = 'Database አልተዋቀረም። README-AM.txt ይመልከቱ።';
    $('loginBtn').disabled = true;
    return;
  }

  db = window.supabase.createClient(cfg.url, cfg.anonKey);

  function setActiveTab(tabName) {
    const active = TABS.includes(tabName) ? tabName : 'inquiries';
    document.querySelectorAll('[data-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === active);
    });
    TABS.forEach(t => {
      const panel = $('tab-' + t);
      if (panel) panel.classList.toggle('hidden', t !== active);
    });
  }

  async function guard() {
    const { data: { session } } = await db.auth.getSession();
    if (!session) {
      $('loginPanel').classList.remove('hidden');
      $('dashboard').classList.add('hidden');
      $('logoutBtn').classList.add('hidden');
      return;
    }
    const { data, error } = await db
      .from('admin_users')
      .select('user_id')
      .eq('user_id', session.user.id)
      .maybeSingle();

    if (error || !data) {
      await db.auth.signOut();
      $('loginMsg').textContent = 'ይህ መለያ Admin ፈቃድ የለውም።';
      return;
    }

    $('loginPanel').classList.add('hidden');
    $('dashboard').classList.remove('hidden');
    $('logoutBtn').classList.remove('hidden');
    await refresh();
  }

  $('loginBtn').onclick = async () => {
    $('loginMsg').textContent = 'Signing in…';
    const { error } = await db.auth.signInWithPassword({
      email: $('email').value.trim(),
      password: $('password').value
    });
    $('loginMsg').textContent = error ? error.message : 'Login successful';
    if (!error) await guard();
  };

  $('logoutBtn').onclick = async () => {
    await db.auth.signOut();
    await guard();
  };

  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.onclick = () => setActiveTab(btn.dataset.tab);
  });

  async function refresh() {
    await Promise.all([
      loadInquiries(),
      loadVehicles(),
      loadShipments(),
      loadRates(),
      loadDocuments(),
      loadExpenses()
    ]);
  }

  async function loadInquiries() {
    const { data, error } = await db.from('inquiries').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) { msg(error.message); return; }
    $('newCount').textContent = data.filter(x => x.status === 'new').length;
    $('inquiriesBody').innerHTML = data.map(x => `<tr><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.inquiry_type)}</td><td>${esc(x.client_name)}<br>${esc(x.client_phone)}</td><td>${esc(x.origin || '')} → ${esc(x.destination || '')}</td><td>${x.quantity_quintals ?? '—'}</td><td>${x.total_offered_etb ?? '—'}</td><td><select data-status="${x.id}">${['new', 'contacted', 'quoted', 'approved', 'rejected', 'completed'].map(s => `<option ${s === x.status ? 'selected' : ''} value="${s}">${s}</option>`).join('')}</select></td><td><button data-save-status="${x.id}">Save</button></td></tr>`).join('') || '<tr><td colspan="8">No inquiries yet</td></tr>';
    document.querySelectorAll('[data-save-status]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.saveStatus;
        const status = document.querySelector(`[data-status="${id}"]`).value;
        const { error: upErr } = await db.from('inquiries').update({ status }).eq('id', id);
        msg(upErr ? upErr.message : 'Inquiry status updated', !upErr);
      };
    });
  }

  async function loadVehicles() {
    const { data, error } = await db.from('vehicles').select('*').order('plate_number');
    if (error) { msg(error.message); return; }
    $('vehicleCount').textContent = data.length;
    $('vehiclesBody').innerHTML = data.map(v => `<tr><td>${esc(v.plate_number)}</td><td>${esc(v.ownership_type)}</td><td>${esc(v.truck_type || '')}</td><td>${v.capacity_quintals ?? '—'}</td><td>${esc(v.driver_name || '')}</td><td>${esc(v.status)}</td></tr>`).join('') || '<tr><td colspan="6">No vehicles registered</td></tr>';
  }

  $('addVehicle').onclick = async () => {
    const p = {
      plate_number: $('vPlate').value.trim(),
      ownership_type: $('vOwner').value,
      truck_type: $('vType').value.trim() || null,
      capacity_quintals: Number($('vCapacity').value) || null,
      driver_name: $('vDriver').value.trim() || null,
      driver_phone: $('vPhone').value.trim() || null
    };
    if (!p.plate_number) { msg('Plate number required'); return; }
    const { error } = await db.from('vehicles').insert(p);
    msg(error ? error.message : 'Vehicle added', !error);
    if (!error) {
      ['vPlate', 'vType', 'vCapacity', 'vDriver', 'vPhone'].forEach(i => $(i).value = '');
      loadVehicles();
    }
  };

  async function loadShipments() {
    const { data, error } = await db.from('shipments').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) { msg(error.message); return; }
    $('shipmentCount').textContent = data.filter(x => !['delivered', 'cancelled'].includes(x.status)).length;
    $('shipmentsBody').innerHTML = data.map(s => `<tr><td>${esc(s.tracking_code)}</td><td>${esc(s.origin)} → ${esc(s.destination)}</td><td>${esc(s.vehicle_plate || '')}</td><td><select data-ship-status="${s.id}">${['registered', 'loading', 'in_transit', 'at_checkpoint', 'delivered', 'delayed', 'cancelled'].map(st => `<option value="${st}" ${st === s.status ? 'selected' : ''}>${st}</option>`).join('')}</select></td><td><input data-ship-location="${s.id}" value="${esc(s.current_location || '')}" placeholder="Current location"></td><td><button data-save-ship="${s.id}">Update</button><br>${new Date(s.last_updated).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="6">No shipments registered</td></tr>';
    document.querySelectorAll('[data-save-ship]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.saveShip;
        const status = document.querySelector(`[data-ship-status="${id}"]`).value;
        const location = document.querySelector(`[data-ship-location="${id}"]`).value.trim() || null;
        const { error: upErr } = await db.from('shipments').update({ status, current_location: location, last_updated: new Date().toISOString() }).eq('id', id);
        if (upErr) { msg(upErr.message); return; }
        await db.from('shipment_events').insert({ shipment_id: id, status, location, note: 'Admin status update' });
        msg('Shipment status updated', true);
        loadShipments();
      };
    });
  }

  $('addShipment').onclick = async () => {
    const p = {
      tracking_code: $('sCode').value.trim().toUpperCase(),
      origin: $('sOrigin').value.trim(),
      destination: $('sDestination').value.trim(),
      cargo_description: $('sCargo').value.trim() || null,
      vehicle_plate: $('sPlate').value.trim() || null,
      current_location: $('sLocation').value.trim() || null,
      status: $('sStatus').value,
      estimated_delivery: $('sDate').value || null,
      public_note: $('sNote').value.trim() || null
    };
    if (!p.tracking_code || !p.origin || !p.destination) { msg('Tracking code, origin and destination are required'); return; }
    const { data, error } = await db.from('shipments').insert(p).select().single();
    if (error) { msg(error.message); return; }
    await db.from('shipment_events').insert({ shipment_id: data.id, status: p.status, location: p.current_location, note: p.public_note });
    msg('Shipment registered. Tracking code: ' + p.tracking_code, true);
    loadShipments();
  };

  async function loadRates() {
    const { data, error } = await db.from('route_rates').select('*').order('origin');
    if (error) { msg(error.message); return; }
    $('ratesBody').innerHTML = data.map(r => `<tr><td>${esc(r.corridor)}</td><td>${esc(r.origin)}</td><td>${esc(r.destination)}</td><td>${r.rate_etb}</td><td>${r.active ? 'Yes' : 'No'}</td></tr>`).join('') || '<tr><td colspan="5">No rates</td></tr>';
  }

  $('addRate').onclick = async () => {
    const p = {
      corridor: $('rCorridor').value,
      origin: $('rOrigin').value.trim(),
      destination: $('rDestination').value.trim(),
      rate_etb: Number($('rRate').value),
      active: true
    };
    if (!p.origin || !p.destination || !Number.isFinite(p.rate_etb) || p.rate_etb < 0) { msg('Please enter valid route details and rate'); return; }
    const { error } = await db.from('route_rates').upsert(p, { onConflict: 'origin,destination' });
    msg(error ? error.message : 'Route rate saved', !error);
    if (!error) {
      ['rOrigin', 'rDestination', 'rRate'].forEach(i => $(i).value = '');
      loadRates();
    }
  };

  async function loadDocuments() {
    const tbody = $('docTableBody');
    const banner = $('docExpiryBanner');
    const summary = $('docExpirySummary');
    const countEl = $('docAlertCount');
    if (!tbody) return;

    const { data, error } = await db.from('fleet_documents').select('*').order('expiry_date', { ascending: true });
    if (error) { msg(error.message); return; }

    const rows = data || [];
    const alerts = rows.filter(r => daysUntil(r.expiry_date) <= 30);
    const expiredCount = alerts.filter(r => daysUntil(r.expiry_date) < 0).length;
    const dueCount = alerts.length - expiredCount;

    if (countEl) countEl.textContent = String(alerts.length);
    if (banner && summary) {
      if (alerts.length) {
        summary.textContent = ` ${expiredCount} expired, ${dueCount} expiring within 30 days.`;
        banner.classList.remove('hidden');
      } else {
        banner.classList.add('hidden');
      }
    }

    tbody.innerHTML = rows.length
      ? rows.map(r => {
          const d = daysUntil(r.expiry_date);
          return `<tr><td><strong>${esc(r.plate_number)}</strong></td><td>${esc(r.driver_name || '-')}</td><td>${esc(DOC_LABELS[r.doc_type] || r.doc_type)}</td><td>${esc(r.doc_number || '-')}</td><td>${esc(r.expiry_date)}</td><td>${d < 0 ? `${Math.abs(d)}d ago` : `${d}d`}</td><td>${statusBadge(d)}</td><td><button type="button" class="danger" data-del-doc="${esc(r.id)}">Delete</button></td></tr>`;
        }).join('')
      : '<tr><td colspan="8" style="text-align:center;">No documents recorded yet.</td></tr>';

    document.querySelectorAll('[data-del-doc]').forEach(btn => {
      btn.onclick = async () => {
        const { error: delErr } = await db.from('fleet_documents').delete().eq('id', btn.dataset.delDoc);
        msg(delErr ? delErr.message : 'Document deleted.', !delErr);
        if (!delErr) loadDocuments();
      };
    });
  }

  const docForm = $('docForm');
  if (docForm) {
    docForm.addEventListener('submit', async e => {
      e.preventDefault();
      const payload = {
        plate_number: $('docPlate').value.trim(),
        driver_name: $('docDriver').value.trim() || null,
        doc_type: $('docType').value,
        doc_number: $('docNumber').value.trim() || null,
        expiry_date: $('docExpiry').value
      };
      const { error } = await db.from('fleet_documents').insert(payload);
      msg(error ? error.message : 'Document saved.', !error);
      if (!error) {
        docForm.reset();
        loadDocuments();
      }
    });
  }

  function calcTripMetrics(r) {
    const rev = Number(r.freight_revenue || 0);
    const cost =
      Number(r.fuel_cost || 0) +
      Number(r.driver_per_diem || 0) +
      Number(r.garage_cost || 0) +
      Number(r.commission_cost || 0) +
      Number(r.other_cost || 0);
    const profit = rev - cost;
    const margin = rev > 0 ? ((profit / rev) * 100).toFixed(1) + '%' : '0.0%';
    return { rev, cost, profit, margin };
  }

  async function loadExpenses() {
    const tbody = $('expensesBody');
    if (!tbody) return;

    const { data, error } = await db.from('trip_expenses').select('*').order('trip_date', { ascending: false });
    if (error) { msg(error.message); return; }

    const rows = data || [];
    let sumRev = 0, sumCost = 0, sumProfit = 0;

    tbody.innerHTML = rows.length
      ? rows.map(r => {
          const m = calcTripMetrics(r);
          sumRev += m.rev;
          sumCost += m.cost;
          sumProfit += m.profit;
          const profitColor = m.profit >= 0 ? '#065f46' : '#991b1b';
          const pdfPayload = JSON.stringify({
            'Trip Date': r.trip_date,
            'Vehicle Plate': r.plate_number,
            'Route': r.route,
            'Freight Revenue (ETB)': fmtETB(m.rev),
            'Total Expenses (ETB)': fmtETB(m.cost),
            'Net Profit (ETB)': fmtETB(m.profit),
            'Profit Margin': m.margin
          });
          return `<tr><td>${esc(r.trip_date)}</td><td><strong>${esc(r.plate_number)}</strong></td><td>${esc(r.route)}</td><td>${fmtETB(m.rev)}</td><td>${fmtETB(m.cost)}</td><td style="font-weight:700;color:${profitColor}">${fmtETB(m.profit)}</td><td>${m.margin}</td><td><button type="button" class="ghost" style="padding:6px 10px;font-size:12px" onclick='printTripPdf(${pdfPayload})'>PDF</button> <button type="button" class="danger" data-del-exp="${esc(r.id)}">Delete</button></td></tr>`;
        }).join('')
      : '<tr><td colspan="8" style="text-align:center;">No trip records yet.</td></tr>';

    document.querySelectorAll('[data-del-exp]').forEach(btn => {
      btn.onclick = async () => {
        const { error: delErr } = await db.from('trip_expenses').delete().eq('id', btn.dataset.delExp);
        msg(delErr ? delErr.message : 'Trip record deleted.', !delErr);
        if (!delErr) loadExpenses();
      };
    });

    if ($('totalRevenue')) $('totalRevenue').textContent = fmtETB(sumRev);
    if ($('totalExpenses')) $('totalExpenses').textContent = fmtETB(sumCost);
    if ($('totalProfit')) {
      $('totalProfit').textContent = fmtETB(sumProfit);
      $('totalProfit').style.color = sumProfit >= 0 ? '#065f46' : '#991b1b';
    }
  }

  const expenseForm = $('expenseForm');
  if (expenseForm) {
    expenseForm.addEventListener('submit', async e => {
      e.preventDefault();
      const payload = {
        trip_date: $('eDate').value,
        plate_number: $('ePlate').value.trim(),
        route: $('eRoute').value.trim(),
        freight_revenue: Number($('eRevenue').value || 0),
        fuel_cost: Number($('eFuel').value || 0),
        driver_per_diem: Number($('ePerDiem').value || 0),
        garage_cost: Number($('eGarage').value || 0),
        commission_cost: Number($('eCommission').value || 0),
        other_cost: Number($('eOther').value || 0)
      };
      const { error } = await db.from('trip_expenses').insert(payload);
      msg(error ? error.message : 'Trip record saved.', !error);
      if (!error) {
        expenseForm.reset();
        loadExpenses();
      }
    });
  }

  db.auth.onAuthStateChange(() => { setTimeout(guard, 0); });
  guard();
})();

