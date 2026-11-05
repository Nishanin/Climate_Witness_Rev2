/**
 * CLIMORA Phase 3I — Negative Dataset Review Interface
 * Frontend Application Logic
 */

(function () {
  'use strict';

  // State
  let currentSampleId = null;
  let sampleList = [];
  let currentIndex = 0;
  let totalMatching = 0;
  let pageOffset = 0;
  const pageSize = 50;

  // DOM Elements
  const searchInput = document.getElementById('search-input');
  const filterStatus = document.getElementById('filter-status');
  const filterStream = document.getElementById('filter-stream');
  const filterCategory = document.getElementById('filter-category');
  const sampleListEl = document.getElementById('sample-list');
  const matchCountEl = document.getElementById('match-count');
  const pageIndicatorEl = document.getElementById('page-indicator');
  const prevPageBtn = document.getElementById('prev-page');
  const nextPageBtn = document.getElementById('next-page');

  const mainPreview = document.getElementById('main-preview');
  const spinner = document.getElementById('image-loading-spinner');
  const currentSampleTitle = document.getElementById('current-sample-title');
  const btnPrevSample = document.getElementById('btn-prev-sample');
  const btnNextSample = document.getElementById('btn-next-sample');

  const categoryOptions = document.querySelectorAll('input[name="cat"]');
  const confidenceOptions = document.querySelectorAll('input[name="conf"]');
  const reviewerNotes = document.getElementById('reviewer-notes');
  const btnSaveReview = document.getElementById('btn-save-review');
  const btnMarkPending = document.getElementById('btn-mark-pending');

  const progressText = document.getElementById('progress-text');
  const progressBar = document.getElementById('progress-bar');
  const btnExportCsv = document.getElementById('btn-export-csv');
  const btnExportJson = document.getElementById('btn-export-json');

  // Metadata elements
  const mId = document.getElementById('m-id');
  const mPath = document.getElementById('m-path');
  const mStream = document.getElementById('m-stream');
  const mLabel = document.getElementById('m-label');
  const mLicense = document.getElementById('m-license');
  const mRights = document.getElementById('m-rights');
  const mComm = document.getElementById('m-comm');
  const mStatus = document.getElementById('m-status');

  // Category mapping
  const CATEGORIES = [
    'dry_street',
    'wet_street_no_flood',
    'ordinary_puddle',
    'other_outdoor_scene',
    'indoor_scene',
    'graphic_or_screenshot',
    'irrelevant_or_non_photographic',
    'uncertain'
  ];

  // Initialize
  function init() {
    setupEventListeners();
    fetchProgress();
    fetchSamples();
  }

  function setupEventListeners() {
    // Search & Filter listeners
    let debounceTimer;
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        pageOffset = 0;
        fetchSamples();
      }, 300);
    });

    filterStatus.addEventListener('change', () => { pageOffset = 0; fetchSamples(); });
    filterStream.addEventListener('change', () => { pageOffset = 0; fetchSamples(); });
    filterCategory.addEventListener('change', () => { pageOffset = 0; fetchSamples(); });

    // Pagination
    prevPageBtn.addEventListener('click', () => {
      if (pageOffset >= pageSize) {
        pageOffset -= pageSize;
        fetchSamples();
      }
    });

    nextPageBtn.addEventListener('click', () => {
      if (pageOffset + pageSize < totalMatching) {
        pageOffset += pageSize;
        fetchSamples();
      }
    });

    // Sample Navigation
    btnPrevSample.addEventListener('click', selectPrevSample);
    btnNextSample.addEventListener('click', selectNextSample);

    // Review Actions
    btnSaveReview.addEventListener('click', saveCurrentReview);
    btnMarkPending.addEventListener('click', markCurrentPending);

    // Export
    btnExportCsv.addEventListener('click', () => {
      window.location.href = '/api/export/csv';
    });

    btnExportJson.addEventListener('click', () => {
      window.location.href = '/api/export/json';
    });

    // Keyboard Shortcuts
    window.addEventListener('keydown', handleKeyboardShortcuts);

    // Image loading feedback
    mainPreview.addEventListener('load', () => {
      spinner.classList.add('hidden');
    });
    mainPreview.addEventListener('error', () => {
      spinner.textContent = 'Failed to load image from archive';
      spinner.classList.remove('hidden');
    });
  }

  function handleKeyboardShortcuts(e) {
    // If typing in input or textarea, don't trigger shortcuts unless Enter in certain fields
    const tag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
    if (tag === 'input' && document.activeElement.type === 'text') return;
    if (tag === 'textarea' && e.key !== 'Enter') return;

    if (e.key >= '1' && e.key <= '8') {
      const idx = parseInt(e.key, 10) - 1;
      if (idx >= 0 && idx < CATEGORIES.length) {
        const catVal = CATEGORIES[idx];
        const rad = document.querySelector(`input[name="cat"][value="${catVal}"]`);
        if (rad) {
          rad.checked = true;
          highlightSelectedCategory();
        }
      }
      e.preventDefault();
    } else if (e.key === 'h' || e.key === 'H') {
      const rad = document.querySelector('input[name="conf"][value="high"]');
      if (rad) rad.checked = true;
      e.preventDefault();
    } else if (e.key === 'm' || e.key === 'M') {
      const rad = document.querySelector('input[name="conf"][value="medium"]');
      if (rad) rad.checked = true;
      e.preventDefault();
    } else if (e.key === 'l' || e.key === 'L') {
      const rad = document.querySelector('input[name="conf"][value="low"]');
      if (rad) rad.checked = true;
      e.preventDefault();
    } else if (e.key === 'Enter' && (e.ctrlKey || tag !== 'textarea')) {
      saveCurrentReview();
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && tag !== 'textarea') {
      selectPrevSample();
      e.preventDefault();
    } else if (e.key === 'ArrowRight' && tag !== 'textarea') {
      selectNextSample();
      e.preventDefault();
    }
  }

  function highlightSelectedCategory() {
    document.querySelectorAll('.cat-label').forEach(label => {
      const input = label.querySelector('input[type="radio"]');
      if (input && input.checked) {
        label.classList.add('selected');
      } else {
        label.classList.remove('selected');
      }
    });
  }

  categoryOptions.forEach(radio => {
    radio.addEventListener('change', highlightSelectedCategory);
  });

  // Fetch Progress Stats
  async function fetchProgress() {
    try {
      const resp = await fetch('/api/progress');
      if (!resp.ok) return;
      const data = await resp.json();
      const reviewed = data.reviewed_count || 0;
      const total = data.total_candidates || 4394;
      const pct = data.progress_percentage || 0;

      progressText.textContent = `Reviewed: ${reviewed.toLocaleString()} / ${total.toLocaleString()} (${pct}%)`;
      progressBar.style.width = `${pct}%`;
    } catch (err) {
      console.error('Error fetching progress:', err);
    }
  }

  // Fetch Samples List
  async function fetchSamples() {
    const params = new URLSearchParams({
      status: filterStatus.value,
      stream: filterStream.value,
      category: filterCategory.value,
      query: searchInput.value.trim(),
      limit: pageSize,
      offset: pageOffset
    });

    try {
      sampleListEl.innerHTML = '<div style="padding:1rem;color:#94a3b8;">Loading samples...</div>';
      const resp = await fetch(`/api/samples?${params.toString()}`);
      if (!resp.ok) throw new Error('Failed to fetch samples');
      const data = await resp.json();

      sampleList = data.samples || [];
      totalMatching = data.total_matching || 0;

      updatePaginationControls();
      renderSampleList();

      if (sampleList.length > 0) {
        // Select the first sample in list if none selected or not in current list
        const existingIdx = sampleList.findIndex(s => s.sample_id === currentSampleId);
        if (existingIdx >= 0) {
          currentIndex = existingIdx;
          loadSampleDetails(sampleList[currentIndex]);
        } else {
          currentIndex = 0;
          loadSampleDetails(sampleList[0]);
        }
      } else {
        clearSampleView();
      }
    } catch (err) {
      console.error('Error fetching samples:', err);
      sampleListEl.innerHTML = `<div style="padding:1rem;color:#f87171;">Error: ${err.message}</div>`;
    }
  }

  function updatePaginationControls() {
    matchCountEl.textContent = `${totalMatching.toLocaleString()} matching samples`;
    const currentPage = Math.floor(pageOffset / pageSize) + 1;
    const totalPages = Math.ceil(totalMatching / pageSize) || 1;
    pageIndicatorEl.textContent = `Page ${currentPage} of ${totalPages}`;

    prevPageBtn.disabled = pageOffset <= 0;
    nextPageBtn.disabled = pageOffset + pageSize >= totalMatching;
  }

  function renderSampleList() {
    sampleListEl.innerHTML = '';
    if (sampleList.length === 0) {
      sampleListEl.innerHTML = '<div style="padding:1rem;color:#94a3b8;font-size:0.85rem;">No matching samples found.</div>';
      return;
    }

    sampleList.forEach((sample, idx) => {
      const item = document.createElement('div');
      item.className = 'sample-item';
      if (sample.sample_id === currentSampleId) {
        item.classList.add('active');
      }

      const isReviewed = sample.review_status === 'reviewed';
      const statusBadge = isReviewed
        ? `<span class="badge badge-reviewed">reviewed</span>`
        : `<span class="badge badge-pending">pending</span>`;

      const catBadge = sample.relevance_category
        ? `<span class="badge badge-cat badge-cat-${sample.relevance_category}">${sample.relevance_category}</span>`
        : '';

      item.innerHTML = `
        <div class="sample-item-top">
          <span class="sample-id">${sample.sample_id}</span>
          ${statusBadge}
        </div>
        <div class="sample-filename" title="${sample.original_filename}">${sample.original_filename}</div>
        <div class="sample-item-footer">
          <span class="stream-pill">${sample.source_stream}</span>
          ${catBadge}
        </div>
      `;

      item.addEventListener('click', () => {
        currentIndex = idx;
        loadSampleDetails(sample);
      });

      sampleListEl.appendChild(item);
    });
  }

  function clearSampleView() {
    currentSampleId = null;
    currentSampleTitle.textContent = 'No Sample Selected';
    mainPreview.src = '';
    spinner.classList.add('hidden');
    mId.textContent = '-';
    mPath.textContent = '-';
    mStream.textContent = '-';
    mStatus.innerHTML = '<span class="badge badge-pending">none</span>';
    resetReviewForm();
  }

  function loadSampleDetails(sample) {
    currentSampleId = sample.sample_id;
    currentSampleTitle.textContent = `${sample.sample_id} — ${sample.original_filename}`;

    // Update active highlight in sidebar
    document.querySelectorAll('.sample-item').forEach((el, idx) => {
      if (idx === currentIndex) el.classList.add('active');
      else el.classList.remove('active');
    });

    // Load preview image
    spinner.textContent = 'Loading...';
    spinner.classList.remove('hidden');
    mainPreview.src = `/api/image/${sample.sample_id}?t=${Date.now()}`;

    // Fill metadata
    mId.textContent = sample.sample_id;
    mPath.textContent = sample.source_relative_path;
    mPath.title = sample.source_relative_path;
    mStream.textContent = sample.source_stream;

    const prov = sample.provenance || {};
    mLicense.textContent = prov.declared_license || 'CC BY-NC 4.0';
    mRights.innerHTML = `<span class="badge badge-warning">${prov.rights_verification_status || 'UNVERIFIED'}</span>`;
    mComm.innerHTML = `<span class="badge badge-danger">False</span>`;

    const isReviewed = sample.review_status === 'reviewed';
    mStatus.innerHTML = isReviewed
      ? `<span class="badge badge-reviewed">reviewed</span>`
      : `<span class="badge badge-pending">pending</span>`;

    // Populate review controls
    resetReviewForm();

    if (sample.relevance_category) {
      const catRadio = document.querySelector(`input[name="cat"][value="${sample.relevance_category}"]`);
      if (catRadio) catRadio.checked = true;
    }

    if (sample.reviewer_confidence) {
      const confRadio = document.querySelector(`input[name="conf"][value="${sample.reviewer_confidence}"]`);
      if (confRadio) confRadio.checked = true;
    }

    reviewerNotes.value = sample.reviewer_notes || '';
    highlightSelectedCategory();
  }

  function resetReviewForm() {
    categoryOptions.forEach(r => { r.checked = false; });
    confidenceOptions.forEach(r => { r.checked = false; });
    reviewerNotes.value = '';
    highlightSelectedCategory();
  }

  function selectPrevSample() {
    if (currentIndex > 0) {
      currentIndex--;
      loadSampleDetails(sampleList[currentIndex]);
    } else if (pageOffset >= pageSize) {
      pageOffset -= pageSize;
      fetchSamples().then(() => {
        if (sampleList.length > 0) {
          currentIndex = sampleList.length - 1;
          loadSampleDetails(sampleList[currentIndex]);
        }
      });
    }
  }

  function selectNextSample() {
    if (currentIndex < sampleList.length - 1) {
      currentIndex++;
      loadSampleDetails(sampleList[currentIndex]);
    } else if (pageOffset + pageSize < totalMatching) {
      pageOffset += pageSize;
      fetchSamples().then(() => {
        if (sampleList.length > 0) {
          currentIndex = 0;
          loadSampleDetails(sampleList[0]);
        }
      });
    }
  }

  async function saveCurrentReview() {
    if (!currentSampleId) return;

    const selectedCat = document.querySelector('input[name="cat"]:checked');
    if (!selectedCat) {
      alert('Please select a provisional relevance category (Keys 1-8).');
      return;
    }

    const selectedConf = document.querySelector('input[name="conf"]:checked');
    if (!selectedConf) {
      alert('Please select a reviewer confidence (H, M, or L).');
      return;
    }

    const payload = {
      status: 'reviewed',
      category: selectedCat.value,
      confidence: selectedConf.value,
      notes: reviewerNotes.value.trim(),
      reviewer_id: 'human_reviewer'
    };

    try {
      btnSaveReview.disabled = true;
      btnSaveReview.textContent = 'Saving...';

      const resp = await fetch(`/api/review/${currentSampleId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!resp.ok) {
        const errData = await resp.json();
        throw new Error(errData.error || 'Failed to save review');
      }

      const updated = await resp.json();

      // Update in memory sampleList
      if (sampleList[currentIndex]) {
        Object.assign(sampleList[currentIndex], updated.record);
      }

      // Refresh progress & sidebar item
      fetchProgress();
      renderSampleList();

      // Advance to next sample
      selectNextSample();
    } catch (err) {
      alert(`Save error: ${err.message}`);
    } finally {
      btnSaveReview.disabled = false;
      btnSaveReview.textContent = 'Save Review & Next (Enter)';
    }
  }

  async function markCurrentPending() {
    if (!currentSampleId) return;

    if (!confirm('Reset this sample back to pending? This will clear its category and confidence.')) {
      return;
    }

    try {
      const resp = await fetch(`/api/review/${currentSampleId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'pending' })
      });

      if (!resp.ok) throw new Error('Failed to reset sample');
      const updated = await resp.json();

      if (sampleList[currentIndex]) {
        Object.assign(sampleList[currentIndex], updated.record);
      }

      fetchProgress();
      renderSampleList();
      loadSampleDetails(sampleList[currentIndex]);
    } catch (err) {
      alert(`Reset error: ${err.message}`);
    }
  }

  // Start
  document.addEventListener('DOMContentLoaded', init);
})();

