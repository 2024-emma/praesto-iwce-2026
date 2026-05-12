/**
 * client-session.js — Praesto Tradeshow Staff Handoff
 *
 * Usage:
 *   Call csHandoff() from any button to show the handoff QR sheet.
 *   The QR encodes current quote items + optional note.
 *   Receiving iPad scans → same page opens with items restored.
 */
(function () {

  const ITEMS_KEY  = 'cfgItems';       // configurator quote items
  const CLIENT_KEY = 'cfgClientInfo';  // configurator client info (if any)

  const LS_HANDOFF_KEY = 'csHandoffPending';  // localStorage key for Safari fallback

  // ── SESSION IMPORT FROM URL ──────────────────────────────────────────────────
  // Reads #handoff=BASE64 from URL (or localStorage backup) and restores to sessionStorage.
  // The localStorage copy handles Safari's QR-scan → new-tab transition where sessionStorage
  // would otherwise be lost.
  function importFromURL() {
    const hash = window.location.hash;
    let payload = null;

    if (hash.startsWith('#handoff=')) {
      try {
        payload = JSON.parse(atob(decodeURIComponent(hash.slice(9))));
      } catch(e) {}
    }

    // Safari fallback: if no hash but there's a recent pending handoff in localStorage, use it.
    if (!payload) {
      try {
        const stored = JSON.parse(localStorage.getItem(LS_HANDOFF_KEY));
        if (stored && stored.ts && (Date.now() - stored.ts) < 5 * 60 * 1000) {
          payload = stored.payload;
        }
      } catch(e) {}
      // Either used it or it was stale — clear it.
      try { localStorage.removeItem(LS_HANDOFF_KEY); } catch(e) {}
    } else {
      // Hash found — also persist to localStorage so a fresh Safari tab can pick it up.
      try {
        localStorage.setItem(LS_HANDOFF_KEY, JSON.stringify({ ts: Date.now(), payload }));
      } catch(e) {}
    }

    if (!payload) return;

    if (payload.items && Array.isArray(payload.items)) {
      sessionStorage.setItem(ITEMS_KEY, JSON.stringify(payload.items));
    }
    if (payload.client) {
      sessionStorage.setItem(CLIENT_KEY, JSON.stringify(payload.client));
    }
    if (payload.note) {
      sessionStorage.setItem('csHandoffNote', payload.note);
    }
    // NOTE: We intentionally do NOT strip the hash via history.replaceState.
    // On iOS, the camera mini-browser (WKWebView) has isolated storage from Safari.
    // If we strip the hash there, "Open in Safari" passes the hash-less URL to Safari,
    // which then has nothing to import. Keeping the hash means Safari always sees it.
    // The banner dismisses itself; the hash sitting in the address bar is harmless.

    // Show received banner after page renders
    window._csShowReceivedBanner = true;
  }

  // ── BUILD HANDOFF URL ────────────────────────────────────────────────────────
  function buildHandoffURL(note) {
    const items     = getItems();
    const clientRaw = getRawClientInfo();
    const payload   = {};
    if (items      && items.length) payload.items  = items;
    if (clientRaw)                  payload.client = clientRaw;  // send raw so it round-trips
    if (note       && note.trim())  payload.note   = note.trim();
    if (!Object.keys(payload).length) return '';
    const page = window.location.pathname.split('/').pop() || 'configurator.html';
    const base = window.location.origin +
      window.location.pathname.replace(/[^/]*$/, '');
    return base + page + '#handoff=' + encodeURIComponent(btoa(JSON.stringify(payload)));
  }

  // ── STORAGE HELPERS ──────────────────────────────────────────────────────────
  function getItems() {
    try { return JSON.parse(sessionStorage.getItem(ITEMS_KEY)) || []; } catch(e) { return []; }
  }
  // Returns a normalised {name, company, phone, email} object for display purposes.
  // The configurator stores client info as { fields: {custName, custCompany,...}, bizType, prodInt }.
  function getClientInfo() {
    try {
      const raw = JSON.parse(sessionStorage.getItem(CLIENT_KEY));
      if (!raw) return null;
      // Configurator nested format
      if (raw.fields) {
        return {
          name:    raw.fields.custName    || '',
          company: raw.fields.custCompany || '',
          phone:   raw.fields.custPhone   || '',
          email:   raw.fields.custEmail   || '',
        };
      }
      return raw;
    } catch(e) { return null; }
  }

  // Returns the raw sessionStorage value — used when encoding the handoff payload
  // so it round-trips in whatever format the receiving page expects.
  function getRawClientInfo() {
    try { return JSON.parse(sessionStorage.getItem(CLIENT_KEY)); } catch(e) { return null; }
  }

  // ── CSS ──────────────────────────────────────────────────────────────────────
  function injectCSS() {
    const s = document.createElement('style');
    s.textContent = `
      /* Received handoff banner */
      .cs-received-banner {
        background: #2E7D4F; color: #fff;
        padding: 9px 20px; display: flex; align-items: center;
        justify-content: space-between; gap: 12px;
        font-size: 13px; animation: csSlideIn 0.3s ease;
      }
      .cs-received-left  { display: flex; align-items: center; gap: 8px; }
      .cs-received-icon  { font-size: 16px; }
      .cs-received-text  { font-weight: 700; }
      .cs-received-note  { font-size: 11px; color: rgba(255,255,255,0.7); margin-top: 1px; }
      .cs-received-close {
        background: transparent; border: none; color: rgba(255,255,255,0.6);
        font-size: 18px; cursor: pointer; padding: 4px 8px; font-family: inherit;
      }
      @keyframes csSlideIn { from { opacity:0; transform:translateY(-8px); } to { opacity:1; transform:translateY(0); } }

      /* Overlay */
      .cs-overlay {
        position: fixed; inset: 0; background: rgba(0,0,0,0.45);
        z-index: 2000; display: flex; align-items: flex-end;
        opacity: 0; pointer-events: none; transition: opacity 0.2s;
      }
      .cs-overlay.open { opacity: 1; pointer-events: all; }

      /* Bottom sheet */
      .cs-sheet {
        background: #fff; border-radius: 20px 20px 0 0;
        width: 100%; max-height: 88vh; overflow-y: auto;
        padding: 0 22px 40px;
        transform: translateY(100%); transition: transform 0.28s ease;
      }
      .cs-overlay.open .cs-sheet { transform: translateY(0); }
      .cs-handle-row { display: flex; justify-content: center; padding: 12px 0 4px; }
      .cs-handle     { width: 36px; height: 4px; background: #E0DAD2; border-radius: 2px; }

      .cs-sheet-title { font-size: 19px; font-weight: 800; margin-bottom: 4px; }
      .cs-sheet-sub   { font-size: 13px; color: #78716C; margin-bottom: 18px; line-height: 1.5; }

      /* Summary pill */
      .cs-summary {
        display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
        background: #EDF3F7; border: 1px solid #BDD5E3; border-radius: 10px;
        padding: 12px 14px; margin-bottom: 18px;
      }
      .cs-summary-count {
        font-size: 13px; font-weight: 700; color: #1D4E6B;
      }
      .cs-summary-empty {
        font-size: 13px; color: #78716C;
      }

      /* Note field */
      .cs-note-label {
        font-size: 11px; font-weight: 700; letter-spacing: 0.5px;
        text-transform: uppercase; color: #78716C; margin-bottom: 6px;
      }
      .cs-note-input {
        width: 100%; padding: 10px 12px; font-size: 14px;
        border: 1px solid #E5E2DC; border-radius: 8px;
        font-family: inherit; color: #1C1C1E; outline: none;
        resize: none; margin-bottom: 18px; background: #fff;
      }
      .cs-note-input:focus { border-color: #1D4E6B; box-shadow: 0 0 0 3px rgba(29,78,107,0.08); }

      /* Generate button */
      .cs-gen-btn {
        width: 100%; padding: 13px; background: #1D4E6B; color: #fff;
        border: none; border-radius: 10px; font-size: 15px; font-weight: 700;
        cursor: pointer; font-family: inherit;
      }
      .cs-gen-btn:active { opacity: 0.85; }
      .cs-gen-btn:disabled { opacity: 0.4; cursor: default; }

      /* QR section */
      .cs-qr-section  { text-align: center; }
      .cs-qr-title    { font-size: 16px; font-weight: 800; margin-bottom: 6px; }
      .cs-qr-sub      { font-size: 13px; color: #78716C; margin-bottom: 14px; line-height: 1.5; }
      .cs-qr-box      {
        background: #fff; border: 1px solid #E5E2DC; border-radius: 14px;
        padding: 16px; display: inline-block; margin-bottom: 14px;
      }
      .cs-qr-hint     {
        font-size: 12px; color: #78716C; background: #F8F6F2;
        border-radius: 8px; padding: 10px 14px; text-align: left;
        line-height: 1.55; margin-bottom: 16px;
      }
      .cs-back-btn {
        padding: 11px 24px; background: #F0EDE8; color: #1C1C1E;
        border: none; border-radius: 8px; font-size: 13px; font-weight: 600;
        cursor: pointer; font-family: inherit;
      }
    `;
    document.head.appendChild(s);
  }

  // ── INJECT MODAL ─────────────────────────────────────────────────────────────
  function injectModal() {
    const el = document.createElement('div');
    el.innerHTML = `
      <div class="cs-overlay" id="csOverlay">
        <div class="cs-sheet">
          <div class="cs-handle-row"><div class="cs-handle"></div></div>

          <!-- SETUP VIEW -->
          <div id="csSetupView">
            <div class="cs-sheet-title">Hand Off to Colleague</div>
            <div class="cs-sheet-sub">This will generate a QR code your colleague scans to continue from where you left off.</div>

            <div class="cs-summary" id="csSummary"></div>

            <div class="cs-note-label">Note for next staff (optional)</div>
            <textarea class="cs-note-input" id="csNote" rows="2"
              placeholder="e.g. Customer interested in blackout roller, discussed MC collection"></textarea>

            <button class="cs-gen-btn" id="csGenBtn">Generate Handoff QR</button>
          </div>

          <!-- QR VIEW -->
          <div id="csQRView" style="display:none">
            <div class="cs-qr-section">
              <div class="cs-qr-title">Ready to Hand Off</div>
              <div class="cs-qr-sub">Ask your colleague to scan this with their iPad camera.</div>
              <div class="cs-qr-box"><div id="csQRCode"></div></div>
              <div class="cs-qr-hint" id="csQRHint">Scan to open the Builder with all current items and notes transferred.</div>
              <button class="cs-back-btn" id="csBackBtn">← Back</button>
            </div>
          </div>

        </div>
      </div>
    `;
    document.body.appendChild(el.firstElementChild);

    document.getElementById('csOverlay').addEventListener('click', function(e) {
      if (e.target === this) csClose();
    });
    document.getElementById('csGenBtn').addEventListener('click', csGenerateQR);
    document.getElementById('csBackBtn').addEventListener('click', function() {
      document.getElementById('csQRView').style.display   = 'none';
      document.getElementById('csSetupView').style.display = 'block';
    });
  }

  // ── RECEIVED BANNER ──────────────────────────────────────────────────────────
  function showReceivedBanner() {
    const topbar = document.querySelector('.topbar');
    if (!topbar || document.getElementById('csReceivedBanner')) return;

    const items = getItems();
    const note  = sessionStorage.getItem('csHandoffNote') || '';
    const client = getClientInfo();

    const banner = document.createElement('div');
    banner.className = 'cs-received-banner';
    banner.id        = 'csReceivedBanner';
    banner.innerHTML = `
      <div class="cs-received-left">
        <span class="cs-received-icon">↙</span>
        <div>
          <div class="cs-received-text">
            Handoff received — ${items.length} item${items.length !== 1 ? 's' : ''} loaded
            ${client && client.name ? ' · ' + client.name : ''}
          </div>
          ${note ? `<div class="cs-received-note">${esc(note)}</div>` : ''}
        </div>
      </div>
      <button class="cs-received-close" onclick="this.closest('.cs-received-banner').remove()">✕</button>
    `;
    topbar.insertAdjacentElement('afterend', banner);

    // Auto-dismiss after 10 seconds
    setTimeout(() => { banner.remove(); }, 10000);
  }

  // ── OPEN / CLOSE ─────────────────────────────────────────────────────────────
  window.csHandoff = function () {
    // Populate summary
    const items  = getItems();
    const client = getClientInfo();
    const summary = document.getElementById('csSummary');

    const hasClient = client && client.name;
    const hasAnything = items.length > 0 || hasClient;

    if (!hasAnything) {
      summary.innerHTML = `<span class="cs-summary-empty">No items or client info yet — add something before handing off.</span>`;
      document.getElementById('csGenBtn').disabled = true;
    } else {
      const parts = [];
      if (items.length) parts.push(`📋 ${items.length} item${items.length !== 1 ? 's' : ''}`);
      if (hasClient) parts.push(`👤 <strong>${esc(client.name)}</strong>${client.company ? ', ' + esc(client.company) : ''}`);
      summary.innerHTML = `<span class="cs-summary-count">${parts.join(' &nbsp;·&nbsp; ')}</span>`;
      document.getElementById('csGenBtn').disabled = false;
    }

    // Reset to setup view
    document.getElementById('csSetupView').style.display = 'block';
    document.getElementById('csQRView').style.display   = 'none';
    document.getElementById('csNote').value = '';

    document.getElementById('csOverlay').classList.add('open');
  };

  window.csClose = function () {
    document.getElementById('csOverlay').classList.remove('open');
  };

  // ── GENERATE QR ──────────────────────────────────────────────────────────────
  function csGenerateQR() {
    const note = document.getElementById('csNote').value;
    const url  = buildHandoffURL(note);

    if (!url) return;

    document.getElementById('csSetupView').style.display = 'none';
    document.getElementById('csQRView').style.display   = 'block';

    // Update hint with note if present
    if (note.trim()) {
      document.getElementById('csQRHint').innerHTML =
        `<strong>Note passed:</strong> "${esc(note.trim())}"<br><br>Colleague scans to open the Builder with all items and this note.`;
    }

    const container = document.getElementById('csQRCode');
    container.innerHTML = '';

    if (typeof QRCode === 'undefined') {
      container.innerHTML = '<div style="padding:20px;color:#888;font-size:12px;">Loading QR library…</div>';
      const poll = setInterval(() => {
        if (typeof QRCode !== 'undefined') {
          clearInterval(poll);
          renderQR(container, url);
        }
      }, 200);
    } else {
      renderQR(container, url);
    }
  }

  function renderQR(container, url) {
    new QRCode(container, {
      text:         url,
      width:        200,
      height:       200,
      colorDark:    '#1D4E6B',
      colorLight:   '#ffffff',
      correctLevel: QRCode.CorrectLevel.M,
    });
  }

  // ── HELPERS ──────────────────────────────────────────────────────────────────
  function esc(str) {
    return String(str || '')
      .replace(/&/g,'&amp;').replace(/</g,'&lt;')
      .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  // ── ORDER FORM AUTO-FILL ─────────────────────────────────────────────────────
  function autofillOrderForm() {
    const client = getClientInfo();
    if (!client) return;
    const map = { fContact: 'name', fCompany: 'company', fPhone: 'phone', fEmail: 'email' };
    Object.entries(map).forEach(([fieldId, key]) => {
      const el = document.getElementById(fieldId);
      if (el && client[key] && !el.value) el.value = client[key];
    });
  }

  // ── LOAD QR LIBRARY ──────────────────────────────────────────────────────────
  if (typeof QRCode === 'undefined') {
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    document.head.appendChild(sc);
  }

  // ── INIT ─────────────────────────────────────────────────────────────────────
  importFromURL();  // Runs immediately so sessionStorage is set before rendering

  // Use domReady so it works whether the script loads early or late in the page
  function domReady(fn) {
    if (document.readyState !== 'loading') { fn(); }
    else { document.addEventListener('DOMContentLoaded', fn); }
  }

  domReady(function () {
    injectCSS();
    injectModal();
    autofillOrderForm();
    if (window._csShowReceivedBanner) showReceivedBanner();
  });

})();
