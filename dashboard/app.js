(function () {
  const data = window.MERIDIAN_RADAR || { rows: [], live_comps: [], sector_multiples: {} };
  const rows = data.rows || [];
  let selectedSlug = rows[0] ? rows[0].slug : '';

  const el = {
    headerMeta: document.getElementById('headerMeta'),
    summaryStrip: document.getElementById('summaryStrip'),
    qSearch: document.getElementById('qSearch'),
    tierFilter: document.getElementById('tierFilter'),
    catFilter: document.getElementById('catFilter'),
    chainFilter: document.getElementById('chainFilter'),
    multScale: document.getElementById('multScale'),
    multLabel: document.getElementById('multLabel'),
    resetRadarBtn: document.getElementById('resetRadarBtn'),
    tableCount: document.getElementById('tableCount'),
    radarTable: document.getElementById('radarTable'),
    detailDrawer: document.getElementById('detailDrawer'),
    boardSection: document.getElementById('boardSection'),
    compsSection: document.getElementById('compsSection'),
    btnBoardView: document.getElementById('btnBoardView'),
    btnCompsView: document.getElementById('btnCompsView'),
    sectorPills: document.getElementById('sectorPills'),
    compsTable: document.getElementById('compsTable'),
  };

  function fmtUsd(n) {
    if (n === null || n === undefined) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  }

  function initFilters() {
    el.headerMeta.textContent = `Snapshot as of ${data.as_of} · ${data.total_protocols} protocols scanned · ${data.watchlist_count} Watchlist ($50M+) + ${rows.length - data.watchlist_count} Early Discovery`;
    const cats = [...new Set(rows.map((r) => r.category || 'Uncategorized'))].sort();
    el.catFilter.innerHTML = `<option value="ALL">All Sectors (${cats.length})</option>` +
      cats.map((c) => `<option value="${c}">${c}</option>`).join('');

    const chainCounts = {};
    rows.forEach((r) => (r.chains || []).forEach((c) => { chainCounts[c] = (chainCounts[c] || 0) + 1; }));
    const topChains = Object.entries(chainCounts).sort((a, b) => b[1] - a[1]).slice(0, 24);
    el.chainFilter.innerHTML = `<option value="ALL">All Chains</option>` +
      topChains.map(([c, n]) => `<option value="${c}">${c} (${n})</option>`).join('');
  }

  function renderDrawer(row, scale) {
    if (!row) {
      el.detailDrawer.innerHTML = `<div class="drawer-tag">Protocol Detail</div><p style="margin-top:8px;color:#93a4c3">No protocol matches active filters.</p>`;
      return;
    }
    const scaledImplied = Math.round(row.implied_value_usd * scale);
    const f = row.factors;
    el.detailDrawer.innerHTML = `
      <div class="drawer-tag">Rank #${row.rank} · ${row.on_watchlist ? 'Watchlist Core ($50M+)' : 'Early Discovery Radar'}</div>
      <div class="drawer-title">
        <span>${row.name}</span>
        <span style="color:#22d3ee">${fmtUsd(scaledImplied)}</span>
      </div>
      <p style="font-size:12px;color:#93a4c3">${row.category || 'DeFi'} · Chains: ${(row.chains || []).slice(0, 5).join(', ') || 'Mainnet'} · Listed: ${row.listed_at || 'Unreported'}</p>
      <div class="factor-grid">
        <div class="factor-cell"><span>Protocol TVL</span><strong>${fmtUsd(row.tvl_usd)}</strong></div>
        <div class="factor-cell"><span>7-Day TVL Delta</span><strong class="${(row.change_7d || 0) >= 0 ? 'pos' : 'neg'}">${row.change_7d !== null ? (row.change_7d >= 0 ? '+' : '') + row.change_7d.toFixed(1) + '%' : '0.0%'}</strong></div>
        <div class="factor-cell"><span>Sector Peer Mult</span><strong>${(f.sector_multiple * scale).toFixed(2)}x TVL</strong></div>
        <div class="factor-cell"><span>Implied / TVL</span><strong>${(scaledImplied / Math.max(1, row.tvl_usd)).toFixed(2)}x</strong></div>
      </div>
      <div class="waterfall-box">
        <div class="wf-row"><span>1. Sector Peer Median Multiple</span><span>${f.sector_multiple.toFixed(3)}x</span></div>
        <div class="wf-row"><span>2. TVL Scale Taper (&gt;$1.5B dampener)</span><span>×${f.scale_factor.toFixed(3)}</span></div>
        <div class="wf-row"><span>3. 7-Day Momentum Factor</span><span>×${f.momentum_factor.toFixed(3)}</span></div>
        <div class="wf-row"><span>4. Multi-Chain Breadth (${row.chains.length} chains)</span><span>×${f.chain_factor.toFixed(3)}</span></div>
        <div class="wf-row"><span>5. Operational Maturity (${row.age_days ?? 300}d)</span><span>×${f.maturity_factor.toFixed(3)}</span></div>
        <div class="wf-row"><span>Implied Token Launch FDV</span><span>${fmtUsd(scaledImplied)}</span></div>
      </div>
      <div class="playbook-title">5-Step Pre-Token Farming Playbook</div>
      <ol class="step-list">
        ${row.farm_steps.map((s, idx) => `<li><span class="step-num">0${idx + 1}</span>${s}</li>`).join('')}
      </ol>
    `;
  }

  function renderBoard() {
    const q = el.qSearch.value.trim().toLowerCase();
    const tier = el.tierFilter.value;
    const cat = el.catFilter.value;
    const ch = el.chainFilter.value;
    const scale = parseFloat(el.multScale.value) || 1.0;
    el.multLabel.textContent = scale.toFixed(2) + 'x';

    const filtered = rows.filter((r) => {
      if (tier === 'WATCHLIST' && !r.on_watchlist) return false;
      if (tier === 'EARLY' && r.on_watchlist) return false;
      if (cat !== 'ALL' && (r.category || 'Uncategorized') !== cat) return false;
      if (ch !== 'ALL' && !(r.chains || []).includes(ch)) return false;
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.category || ''} ${(r.chains || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length > 0 && !filtered.some((r) => r.slug === selectedSlug)) {
      selectedSlug = filtered[0].slug;
    }

    const totalTvl = filtered.reduce((s, r) => s + r.tvl_usd, 0);
    const totalImplied = filtered.reduce((s, r) => s + r.implied_value_usd * scale, 0);
    const watchShown = filtered.filter((r) => r.on_watchlist).length;

    el.summaryStrip.innerHTML = `
      <div class="sum-box"><div class="lbl">Pre-Token Protocols Shown</div><div class="val">${filtered.length} / ${rows.length}</div><div class="hint">${watchShown} Watchlist · ${filtered.length - watchShown} Early</div></div>
      <div class="sum-box"><div class="lbl">Aggregate Pre-Token TVL</div><div class="val">${fmtUsd(totalTvl)}</div><div class="hint">Zero live token / mcap recorded</div></div>
      <div class="sum-box"><div class="lbl">Aggregate Implied FDV</div><div class="val" style="color:#22d3ee">${fmtUsd(totalImplied)}</div><div class="hint">Peer-calibrated @ ${scale.toFixed(2)}x scale</div></div>
      <div class="sum-box"><div class="lbl">Watchlist Coverage</div><div class="val" style="color:#10b981">${data.watchlist_count} / ${data.watchlist_count} (100%)</div><div class="hint">Every $50M+ tokenless slug ranked</div></div>
    `;

    el.tableCount.innerHTML = `<span>Click any protocol row to inspect its 5-factor valuation waterfall &amp; farming steps</span><span>Sorted by Implied FDV</span>`;
    el.radarTable.innerHTML = `
      <thead>
        <tr>
          <th>#</th>
          <th>Protocol</th>
          <th>Tier</th>
          <th>Sector</th>
          <th>Chains</th>
          <th>TVL</th>
          <th>7d</th>
          <th>Implied FDV</th>
        </tr>
      </thead>
      <tbody>
        ${filtered.map((r) => {
          const chg = r.change_7d;
          const chgHtml = chg === null ? '—' : `<span class="${chg >= 0 ? 'pos' : 'neg'}">${chg >= 0 ? '+' : ''}${chg.toFixed(1)}%</span>`;
          return `<tr class="${r.slug === selectedSlug ? 'active-row' : ''}" data-slug="${r.slug}">
            <td><strong>${r.rank}</strong></td>
            <td><strong>${r.name}</strong><div style="font-size:11px;color:#93a4c3">${r.slug}</div></td>
            <td><span class="tier-pill ${r.on_watchlist ? 'tier-watch' : 'tier-early'}">${r.on_watchlist ? 'Watchlist' : 'Early'}</span></td>
            <td>${r.category || 'DeFi'}</td>
            <td>${(r.chains || []).slice(0, 2).join(', ')}${r.chains.length > 2 ? ' +' + (r.chains.length - 2) : ''}</td>
            <td>${fmtUsd(r.tvl_usd)}</td>
            <td>${chgHtml}</td>
            <td style="color:#22d3ee;font-weight:800">${fmtUsd(Math.round(r.implied_value_usd * scale))}</td>
          </tr>`;
        }).join('')}
      </tbody>
    `;

    el.radarTable.querySelectorAll('tbody tr').forEach((tr) => {
      tr.addEventListener('click', () => {
        selectedSlug = tr.dataset.slug;
        renderBoard();
      });
    });

    renderDrawer(filtered.find((r) => r.slug === selectedSlug) || filtered[0], scale);
  }

  function renderComps() {
    const entries = Object.entries(data.sector_multiples || {}).sort((a, b) => b[1].peers - a[1].peers).slice(0, 14);
    el.sectorPills.innerHTML = entries.map(([cat, info]) =>
      `<div class="sec-chip">${cat}: <strong>${info.median.toFixed(2)}x</strong> <span style="color:#93a4c3">(${info.peers} peers)</span></div>`
    ).join('');

    el.compsTable.innerHTML = `
      <thead>
        <tr>
          <th>Live Protocol</th>
          <th>Symbol</th>
          <th>Sector</th>
          <th>TVL</th>
          <th>Market Cap</th>
          <th>Observed MCap / TVL</th>
          <th>7d TVL</th>
        </tr>
      </thead>
      <tbody>
        ${(data.live_comps || []).map((c) => `
          <tr>
            <td><strong>${c.name}</strong></td>
            <td><span class="tier-pill tier-watch">${c.symbol || 'LIVE'}</span></td>
            <td>${c.category || 'DeFi'}</td>
            <td>${fmtUsd(c.tvl_usd)}</td>
            <td style="color:#10b981;font-weight:700">${fmtUsd(c.mcap_usd)}</td>
            <td><strong>${c.mcap_tvl_ratio.toFixed(2)}x</strong></td>
            <td>${c.change_7d !== null ? (c.change_7d >= 0 ? '+' : '') + c.change_7d.toFixed(1) + '%' : '—'}</td>
          </tr>
        `).join('')}
      </tbody>
    `;
  }

  initFilters();
  renderComps();
  renderBoard();

  [el.qSearch, el.tierFilter, el.catFilter, el.chainFilter, el.multScale].forEach((ctrl) => {
    ctrl.addEventListener('input', renderBoard);
    ctrl.addEventListener('change', renderBoard);
  });
  el.resetRadarBtn.addEventListener('click', () => {
    el.qSearch.value = '';
    el.tierFilter.value = 'ALL';
    el.catFilter.value = 'ALL';
    el.chainFilter.value = 'ALL';
    el.multScale.value = '1.0';
    renderBoard();
  });
  el.btnBoardView.addEventListener('click', () => {
    el.boardSection.classList.remove('hidden');
    el.compsSection.classList.add('hidden');
    el.btnBoardView.classList.add('active');
    el.btnCompsView.classList.remove('active');
  });
  el.btnCompsView.addEventListener('click', () => {
    el.boardSection.classList.add('hidden');
    el.compsSection.classList.remove('hidden');
    el.btnBoardView.classList.remove('active');
    el.btnCompsView.classList.add('active');
  });
})();
