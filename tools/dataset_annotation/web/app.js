/**
 * CLIMORA — Local Human Annotation Tool
 * Frontend Application Controller (app.js)
 * Zero external libraries — pure vanilla ES6+
 */

(function () {
  'use strict';

  // State
  const state = {
    allSamples: [],
    filteredSamples: [],
    currentIndex: 0,
    currentSample: null,
    
    // Filter
    filterType: 'all', // 'all', 'pending', 'reviewed', 'requires_second_review', 'label_uncertain', 'label_not_applicable'
    
    // Viewport & Canvas
    viewMode: 'overlay', // 'overlay' | 'side_by_side' | 'image_only' | 'mask_only'
    zoom: 1.0,
    pan: { x: 0, y: 0 },
    isPanning: false,
    panStart: { x: 0, y: 0 },
    
    // Mask Overlay
    opacity: 0.5,
    overlayColor: 'cyan', // 'cyan' | 'red' | 'lime' | 'magenta'
    rawMaskCanvas: null,  // Offscreen canvas storing binary mask pixel data
    
    // Reviewer Identity
    reviewerId: 'reviewer_default'
  };

  // Color mappings for overlay (RGB)
  const COLOR_MAP = {
    cyan:    { r: 0,   g: 220, b: 255 },
    red:     { r: 255, g: 40,  b: 40  },
    lime:    { r: 40,  g: 255, b: 40  },
    magenta: { r: 255, g: 0,   b: 255 }
  };

  // DOM Elements
  const el = {};

  function initDOMElements() {
    el.reviewerIdInput = document.getElementById('reviewerIdInput');
    el.backupBtn = document.getElementById('backupBtn');

    // Progress stats
    el.statTotal = document.getElementById('statTotal');
    el.statReviewed = document.getElementById('statReviewed');
    el.statPending = document.getElementById('statPending');
    el.statSecondReview = document.getElementById('statSecondReview');
    el.statUncertain = document.getElementById('statUncertain');
    el.statNA = document.getElementById('statNA');
    el.statPct = document.getElementById('statPct');

    // Filter pills
    el.filterPills = document.querySelectorAll('.filter-pill');

    // Navigation
    el.prevBtn = document.getElementById('prevBtn');
    el.nextBtn = document.getElementById('nextBtn');
    el.currentSampleIndex = document.getElementById('currentSampleIndex');
    el.filteredSampleCount = document.getElementById('filteredSampleCount');
    el.jumpSelect = document.getElementById('jumpSelect');

    // View Modes & Zoom
    el.modePills = document.querySelectorAll('.mode-pill');
    el.zoomOutBtn = document.getElementById('zoomOutBtn');
    el.zoomInBtn = document.getElementById('zoomInBtn');
    el.zoomResetBtn = document.getElementById('zoomResetBtn');
    el.zoomFitBtn = document.getElementById('zoomFitBtn');
    el.zoomLevelDisplay = document.getElementById('zoomLevelDisplay');

    // Opacity & Color
    el.opacityBar = document.getElementById('opacityBar');
    el.maskOpacitySlider = document.getElementById('maskOpacitySlider');
    el.opacityValue = document.getElementById('opacityValue');
    el.overlayColorSelect = document.getElementById('overlayColorSelect');

    // Viewport stages
    el.canvasViewport = document.getElementById('canvasViewport');
    el.viewportStage = document.getElementById('viewportStage');
    el.mainImage = document.getElementById('mainImage');
    el.maskCanvas = document.getElementById('maskCanvas');
    el.sideBySideStage = document.getElementById('sideBySideStage');
    el.sbsImage = document.getElementById('sbsImage');
    el.sbsMask = document.getElementById('sbsMask');

    // Metadata
    el.metaImageId = document.getElementById('metaImageId');
    el.metaImageFilename = document.getElementById('metaImageFilename');
    el.metaDimensions = document.getElementById('metaDimensions');
    el.metaChannels = document.getElementById('metaChannels');
    el.metaWaterPct = document.getElementById('metaWaterPct');
    el.metaImageSha = document.getElementById('metaImageSha');
    el.currentStatusBadge = document.getElementById('currentStatusBadge');

    // Annotation Form
    el.annotationForm = document.getElementById('annotationForm');
    el.confidenceSelect = document.getElementById('confidenceSelect');
    el.statusSelect = document.getElementById('statusSelect');
    el.reviewerNotesInput = document.getElementById('reviewerNotesInput');
    el.saveBtn = document.getElementById('saveBtn');
    el.saveNextBtn = document.getElementById('saveNextBtn');
    el.clearBtn = document.getElementById('clearBtn');
    el.saveFeedback = document.getElementById('saveFeedback');
  }

  // --------------------------------------------------------------------------
  // Application Bootstrap & Data Fetching
  // --------------------------------------------------------------------------
  async function initApp() {
    initDOMElements();

    // Restore saved reviewer identity from localStorage
    const savedReviewer = localStorage.getItem('climora_reviewer_id');
    if (savedReviewer) {
      state.reviewerId = savedReviewer;
      el.reviewerIdInput.value = savedReviewer;
    }

    setupEventListeners();
    await fetchSamples();
  }

  async function fetchSamples() {
    try {
      const res = await fetch('/api/samples');
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      const data = await res.json();
      state.allSamples = data.samples || [];
      updateProgressDisplay(data.progress);
      applyFilter('all');
    } catch (err) {
      showFeedback(`Failed to load samples: ${err.message}`, 'error');
    }
  }

  // --------------------------------------------------------------------------
  // Filtering & Sample Indexing
  // --------------------------------------------------------------------------
  function applyFilter(filterKey) {
    state.filterType = filterKey;

    if (filterKey === 'all') {
      state.filteredSamples = [...state.allSamples];
    } else if (filterKey === 'pending') {
      state.filteredSamples = state.allSamples.filter(s => s.annotation_status === 'pending');
    } else if (filterKey === 'reviewed') {
      state.filteredSamples = state.allSamples.filter(s => s.annotation_status === 'reviewed');
    } else if (filterKey === 'requires_second_review') {
      state.filteredSamples = state.allSamples.filter(s => s.annotation_status === 'requires_second_review');
    } else if (filterKey === 'uncertain') {
      state.filteredSamples = state.allSamples.filter(s => s.semantic_label === 'uncertain');
    } else if (filterKey === 'not_applicable') {
      state.filteredSamples = state.allSamples.filter(s => s.semantic_label === 'not_applicable');
    }

    // Update filter pills UI
    el.filterPills.forEach(pill => {
      const pStatus = pill.getAttribute('data-filter-status');
      const pLabel = pill.getAttribute('data-filter-label');
      if (pStatus === filterKey || pLabel === filterKey) {
        pill.classList.add('active');
      } else {
        pill.classList.remove('active');
      }
    });

    // Populate Jump dropdown
    populateJumpSelect();

    // Reset index to 0 or preserve current if possible
    if (state.filteredSamples.length > 0) {
      state.currentIndex = 0;
      loadSample(state.currentIndex);
    } else {
      state.currentSample = null;
      renderEmptyState();
    }
  }

  function populateJumpSelect() {
    el.jumpSelect.innerHTML = '';
    state.filteredSamples.forEach((s, idx) => {
      const opt = document.createElement('option');
      opt.value = idx;
      const statusIcon = s.annotation_status === 'reviewed' ? '✓ ' : s.annotation_status === 'requires_second_review' ? '⚠️ ' : '○ ';
      const lbl = s.semantic_label ? ` [${s.semantic_label}]` : '';
      opt.textContent = `${statusIcon}${s.image_id} (${s.image_filename})${lbl}`;
      el.jumpSelect.appendChild(opt);
    });
  }

  // --------------------------------------------------------------------------
  // Sample Display & Rendering
  // --------------------------------------------------------------------------
  function loadSample(index) {
    if (index < 0 || index >= state.filteredSamples.length) return;
    state.currentIndex = index;
    const sample = state.filteredSamples[index];
    state.currentSample = sample;

    // Update Navigation UI
    el.currentSampleIndex.textContent = index + 1;
    el.filteredSampleCount.textContent = state.filteredSamples.length;
    el.jumpSelect.value = index;
    el.prevBtn.disabled = (index === 0);
    el.nextBtn.disabled = (index === state.filteredSamples.length - 1);

    // Update Metadata
    el.metaImageId.textContent = sample.image_id;
    el.metaImageFilename.textContent = sample.image_filename;
    el.metaDimensions.textContent = `${sample.image_width} × ${sample.image_height} px`;
    el.metaChannels.textContent = '3 (RGB)';
    el.metaWaterPct.textContent = `${sample.water_pixel_percentage.toFixed(2)}%`;
    el.metaImageSha.textContent = sample.image_sha256 ? sample.image_sha256.substring(0, 16) + '...' : 'N/A';
    el.metaImageSha.title = sample.image_sha256 || '';

    // Update Status Badge
    updateStatusBadge(sample.annotation_status);

    // Populate Form Fields
    populateForm(sample);

    // Reset Zoom and Pan on image switch to avoid confusion
    resetTransform();

    // Load Images
    renderCurrentMedia();
  }

  function updateStatusBadge(status) {
    el.currentStatusBadge.className = 'status-badge';
    if (status === 'reviewed') {
      el.currentStatusBadge.classList.add('badge-reviewed');
      el.currentStatusBadge.textContent = 'REVIEWED';
    } else if (status === 'requires_second_review') {
      el.currentStatusBadge.classList.add('badge-requires_second_review');
      el.currentStatusBadge.textContent = '2ND REVIEW';
    } else {
      el.currentStatusBadge.classList.add('badge-pending');
      el.currentStatusBadge.textContent = 'PENDING';
    }
  }

  function onLabelSelected() {
    // When a reviewer selects a label for a pending sample, promote target status to 'reviewed'
    if (el.statusSelect && el.statusSelect.value === 'pending') {
      el.statusSelect.value = 'reviewed';
    }
  }

  function populateForm(sample) {
    // Uncheck all radios
    const radios = document.querySelectorAll('input[name="semantic_label"]');
    radios.forEach(r => {
      r.checked = (r.value === sample.semantic_label);
    });

    // Confidence: show saved confidence or empty unselected placeholder
    el.confidenceSelect.value = sample.confidence || '';

    // Status: reflect actual record status (pending, reviewed, or requires_second_review)
    el.statusSelect.value = sample.annotation_status || 'pending';

    // Notes
    el.reviewerNotesInput.value = sample.reviewer_notes || '';
  }

  function renderEmptyState() {
    el.currentSampleIndex.textContent = '0';
    el.filteredSampleCount.textContent = '0';
    el.metaImageId.textContent = 'None';
    el.metaImageFilename.textContent = 'No samples match filter';
    el.metaDimensions.textContent = '-';
    el.metaWaterPct.textContent = '-';
    el.metaImageSha.textContent = '-';
    el.mainImage.src = '';
    const ctx = el.maskCanvas.getContext('2d');
    ctx.clearRect(0, 0, el.maskCanvas.width, el.maskCanvas.height);
  }

  // --------------------------------------------------------------------------
  // Media & Mask Overlay Rendering
  // --------------------------------------------------------------------------
  function renderCurrentMedia() {
    const sample = state.currentSample;
    if (!sample) return;

    const imageUrl = `/api/image/${sample.image_filename}`;
    const maskUrl = `/api/mask/${sample.mask_filename}`;

    if (state.viewMode === 'side_by_side') {
      el.viewportStage.style.display = 'none';
      el.sideBySideStage.style.display = 'flex';
      el.sbsImage.src = imageUrl;
      el.sbsMask.src = maskUrl;
      return;
    }

    el.sideBySideStage.style.display = 'none';
    el.viewportStage.style.display = 'inline-block';

    // In 'image_only' mode: hide mask canvas
    if (state.viewMode === 'image_only') {
      el.mainImage.style.display = 'block';
      el.mainImage.style.opacity = '1';
      el.maskCanvas.style.display = 'none';
      el.mainImage.src = imageUrl;
      return;
    }

    // In 'mask_only' mode: hide main image
    if (state.viewMode === 'mask_only') {
      el.mainImage.style.display = 'block';
      el.mainImage.style.opacity = '0';
      el.maskCanvas.style.display = 'block';
      loadMaskCanvas(maskUrl, sample.image_width, sample.image_height, 1.0);
      el.mainImage.src = imageUrl;
      return;
    }

    // Default 'overlay' mode
    el.mainImage.style.display = 'block';
    el.mainImage.style.opacity = '1';
    el.maskCanvas.style.display = 'block';

    el.mainImage.onload = () => {
      loadMaskCanvas(maskUrl, el.mainImage.naturalWidth, el.mainImage.naturalHeight, state.opacity);
    };
    el.mainImage.src = imageUrl;
  }

  function loadMaskCanvas(maskUrl, width, height, opacity) {
    const canvas = el.maskCanvas;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    const maskImg = new Image();
    maskImg.crossOrigin = 'anonymous';
    maskImg.onload = () => {
      // 1. Draw raw mask into an offscreen canvas to inspect pixels
      const offCanvas = document.createElement('canvas');
      offCanvas.width = width;
      offCanvas.height = height;
      const offCtx = offCanvas.getContext('2d');
      offCtx.drawImage(maskImg, 0, 0, width, height);

      const imgData = offCtx.getImageData(0, 0, width, height);
      const data = imgData.data;
      const color = COLOR_MAP[state.overlayColor] || COLOR_MAP.cyan;
      const alphaVal = Math.round(opacity * 255);

      // Iterate through pixels: water is 255 (or > 128)
      for (let i = 0; i < data.length; i += 4) {
        const val = data[i]; // Grayscale mask
        if (val > 128) {
          // Water pixel -> tint with selected overlay color
          data[i] = color.r;
          data[i + 1] = color.g;
          data[i + 2] = color.b;
          data[i + 3] = alphaVal;
        } else {
          // Background -> completely transparent
          data[i + 3] = 0;
        }
      }

      ctx.putImageData(imgData, 0, 0);
      state.rawMaskData = imgData; // Cache for immediate redraw
    };
    maskImg.src = maskUrl;
  }

  function reapplyMaskColorAndOpacity() {
    if (state.viewMode !== 'overlay' && state.viewMode !== 'mask_only') return;
    if (!state.currentSample) return;
    const maskUrl = `/api/mask/${state.currentSample.mask_filename}`;
    const opacity = (state.viewMode === 'mask_only') ? 1.0 : state.opacity;
    loadMaskCanvas(maskUrl, el.maskCanvas.width || state.currentSample.image_width, el.maskCanvas.height || state.currentSample.image_height, opacity);
  }

  // --------------------------------------------------------------------------
  // Zoom & Pan Controller
  // --------------------------------------------------------------------------
  function updateTransform() {
    el.viewportStage.style.transform = `translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom})`;
    el.zoomLevelDisplay.textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function resetTransform() {
    state.zoom = 1.0;
    state.pan = { x: 0, y: 0 };
    updateTransform();
  }

  function fitToScreen() {
    if (!state.currentSample) return;
    const vp = el.canvasViewport;
    const vpW = vp.clientWidth - 40;
    const vpH = vp.clientHeight - 40;
    const imgW = state.currentSample.image_width;
    const imgH = state.currentSample.image_height;

    const scale = Math.min(vpW / imgW, vpH / imgH, 1.0);
    state.zoom = Math.max(0.2, Math.min(scale, 3.0));
    state.pan = { x: 0, y: 0 };
    updateTransform();
  }

  function setZoom(newZoom) {
    state.zoom = Math.max(0.2, Math.min(newZoom, 5.0));
    updateTransform();
  }

  // --------------------------------------------------------------------------
  // Annotation Actions (Save, Clear, Backup)
  // --------------------------------------------------------------------------
  async function saveCurrentAnnotation(advanceToNext = false) {
    if (!state.currentSample) return;

    // Get selected label radio
    const selectedRadio = document.querySelector('input[name="semantic_label"]:checked');
    if (!selectedRadio) {
      showFeedback('Please select a semantic label before saving!', 'error');
      return;
    }

    // Validate confidence explicitly
    const confidenceVal = el.confidenceSelect.value;
    if (!confidenceVal) {
      showFeedback('Please select a confidence level before saving!', 'error');
      el.confidenceSelect.focus();
      return;
    }

    // Validate status explicitly (must not be pending; only reviewed or requires_second_review accepted)
    const statusVal = el.statusSelect.value;
    if (!statusVal || statusVal === 'pending' || (statusVal !== 'reviewed' && statusVal !== 'requires_second_review')) {
      showFeedback('Please select a target status (Reviewed or Requires Second Review) before saving!', 'error');
      el.statusSelect.focus();
      return;
    }

    const payload = {
      image_id: state.currentSample.image_id,
      semantic_label: selectedRadio.value,
      reviewer_id: el.reviewerIdInput.value.trim() || 'reviewer_default',
      confidence: confidenceVal,
      annotation_status: statusVal,
      reviewer_notes: el.reviewerNotesInput.value.trim()
    };

    try {
      const res = await fetch('/api/annotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save');

      // Update sample in memory
      Object.assign(state.currentSample, data.record);
      // Also update in allSamples
      const matchAll = state.allSamples.find(s => s.image_id === state.currentSample.image_id);
      if (matchAll) Object.assign(matchAll, data.record);

      updateProgressDisplay(data.progress);
      updateStatusBadge(state.currentSample.annotation_status);
      populateJumpSelect();

      showFeedback(`Saved ${payload.image_id}: [${payload.semantic_label}] (${payload.confidence})`, 'success');

      if (advanceToNext) {
        if (state.currentIndex < state.filteredSamples.length - 1) {
          loadSample(state.currentIndex + 1);
        } else {
          showFeedback('Reached the last sample in this filter view.', 'success');
        }
      }
    } catch (err) {
      showFeedback(`Save failed: ${err.message}`, 'error');
    }
  }

  async function clearCurrentAnnotation() {
    if (!state.currentSample) return;
    if (!confirm(`Are you sure you want to clear the annotation for ${state.currentSample.image_id}?`)) {
      return;
    }

    try {
      const res = await fetch('/api/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          image_id: state.currentSample.image_id,
          reviewer_id: el.reviewerIdInput.value.trim() || 'reviewer_default'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to clear');

      Object.assign(state.currentSample, data.record);
      const matchAll = state.allSamples.find(s => s.image_id === state.currentSample.image_id);
      if (matchAll) Object.assign(matchAll, data.record);

      updateProgressDisplay(data.progress);
      populateForm(state.currentSample);
      updateStatusBadge(state.currentSample.annotation_status);
      populateJumpSelect();

      showFeedback(`Cleared annotation for ${state.currentSample.image_id} (reset to pending).`, 'success');
    } catch (err) {
      showFeedback(`Clear failed: ${err.message}`, 'error');
    }
  }

  async function triggerBackup() {
    try {
      const res = await fetch('/api/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backup failed');
      showFeedback(`💾 Backup created: ${data.backup_path}`, 'success');
    } catch (err) {
      showFeedback(`Backup error: ${err.message}`, 'error');
    }
  }

  // --------------------------------------------------------------------------
  // Progress Display & Feedback Toast
  // --------------------------------------------------------------------------
  function updateProgressDisplay(prog) {
    if (!prog) return;
    el.statTotal.textContent = prog.total_samples || 0;
    el.statReviewed.textContent = prog.reviewed_count || 0;
    el.statPending.textContent = prog.pending_count || 0;
    el.statSecondReview.textContent = prog.requires_second_review_count || 0;
    el.statUncertain.textContent = prog.label_distribution?.uncertain || 0;
    el.statNA.textContent = prog.label_distribution?.not_applicable || 0;
    el.statPct.textContent = `${prog.completion_percentage || 0}%`;
  }

  let feedbackTimeout = null;
  function showFeedback(msg, type = 'success') {
    if (feedbackTimeout) clearTimeout(feedbackTimeout);
    el.saveFeedback.textContent = msg;
    el.saveFeedback.className = `save-feedback ${type}`;
    el.saveFeedback.style.display = 'block';

    feedbackTimeout = setTimeout(() => {
      el.saveFeedback.style.display = 'none';
    }, 4000);
  }

  // --------------------------------------------------------------------------
  // View Modes & Toolbars
  // --------------------------------------------------------------------------
  function setViewMode(mode) {
    state.viewMode = mode;
    el.modePills.forEach(pill => {
      if (pill.getAttribute('data-mode') === mode) {
        pill.classList.add('active');
      } else {
        pill.classList.remove('active');
      }
    });

    if (mode === 'side_by_side') {
      el.opacityBar.style.display = 'none';
    } else {
      el.opacityBar.style.display = 'flex';
    }

    renderCurrentMedia();
  }

  function cycleViewMode() {
    const modes = ['overlay', 'side_by_side', 'image_only', 'mask_only'];
    const idx = modes.indexOf(state.viewMode);
    const nextMode = modes[(idx + 1) % modes.length];
    setViewMode(nextMode);
  }

  // --------------------------------------------------------------------------
  // Event Listeners & Keyboard Hotkeys
  // --------------------------------------------------------------------------
  function setupEventListeners() {
    // Reviewer ID save
    el.reviewerIdInput.addEventListener('change', (e) => {
      const val = e.target.value.trim() || 'reviewer_default';
      state.reviewerId = val;
      localStorage.setItem('climora_reviewer_id', val);
    });

    // Backup button
    el.backupBtn.addEventListener('click', triggerBackup);

    // Filters
    el.filterPills.forEach(pill => {
      pill.addEventListener('click', () => {
        const status = pill.getAttribute('data-filter-status');
        const label = pill.getAttribute('data-filter-label');
        applyFilter(status || label || 'all');
      });
    });

    // Navigation buttons
    el.prevBtn.addEventListener('click', () => {
      if (state.currentIndex > 0) loadSample(state.currentIndex - 1);
    });
    el.nextBtn.addEventListener('click', () => {
      if (state.currentIndex < state.filteredSamples.length - 1) loadSample(state.currentIndex + 1);
    });

    // Jump select
    el.jumpSelect.addEventListener('change', (e) => {
      loadSample(parseInt(e.target.value, 10));
    });

    // View mode pills
    el.modePills.forEach(pill => {
      pill.addEventListener('click', () => {
        setViewMode(pill.getAttribute('data-mode'));
      });
    });

    // Zoom buttons
    el.zoomInBtn.addEventListener('click', () => setZoom(state.zoom + 0.15));
    el.zoomOutBtn.addEventListener('click', () => setZoom(state.zoom - 0.15));
    el.zoomResetBtn.addEventListener('click', resetTransform);
    el.zoomFitBtn.addEventListener('click', fitToScreen);

    // Mask Opacity slider
    el.maskOpacitySlider.addEventListener('input', (e) => {
      state.opacity = parseInt(e.target.value, 10) / 100;
      el.opacityValue.textContent = `${e.target.value}%`;
      reapplyMaskColorAndOpacity();
    });

    // Color select
    el.overlayColorSelect.addEventListener('change', (e) => {
      state.overlayColor = e.target.value;
      reapplyMaskColorAndOpacity();
    });

    // Canvas Viewport Pan & Wheel Zoom
    el.canvasViewport.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom(state.zoom + delta);
    }, { passive: false });

    el.canvasViewport.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return; // Left click only
      state.isPanning = true;
      state.panStart = { x: e.clientX - state.pan.x, y: e.clientY - state.pan.y };
    });

    window.addEventListener('mousemove', (e) => {
      if (!state.isPanning) return;
      state.pan = { x: e.clientX - state.panStart.x, y: e.clientY - state.panStart.y };
      updateTransform();
    });

    window.addEventListener('mouseup', () => {
      state.isPanning = false;
    });

    // Semantic label selection radio listeners
    const labelRadios = document.querySelectorAll('input[name="semantic_label"]');
    labelRadios.forEach(radio => {
      radio.addEventListener('change', () => {
        if (radio.checked) {
          onLabelSelected();
        }
      });
    });

    // Action buttons
    el.saveBtn.addEventListener('click', () => saveCurrentAnnotation(false));
    el.saveNextBtn.addEventListener('click', () => saveCurrentAnnotation(true));
    el.clearBtn.addEventListener('click', clearCurrentAnnotation);

    // Keyboard Shortcuts
    window.addEventListener('keydown', handleKeyShortcuts);
  }

  function handleKeyShortcuts(e) {
    // If typing in input or textarea, don't trigger global hotkeys (except Enter in textarea handled normally)
    const activeEl = document.activeElement;
    const isTyping = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');

    if (isTyping) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        // Ctrl+Enter while typing in notes: Save
        e.preventDefault();
        saveCurrentAnnotation(false);
      }
      return;
    }

    const key = e.key.toLowerCase();

    // 1 / F: flood
    if (key === '1' || key === 'f') {
      e.preventDefault();
      document.getElementById('lbl_flood').checked = true;
      onLabelSelected();
    }
    // 2 / W: water_accumulation
    else if (key === '2' || key === 'w') {
      e.preventDefault();
      document.getElementById('lbl_accumulation').checked = true;
      onLabelSelected();
    }
    // 3 / N: no_flood
    else if (key === '3' || key === 'n') {
      e.preventDefault();
      document.getElementById('lbl_noflood').checked = true;
      onLabelSelected();
    }
    // 4 / U: uncertain
    else if (key === '4' || key === 'u') {
      e.preventDefault();
      document.getElementById('lbl_uncertain').checked = true;
      onLabelSelected();
    }
    // 5 / X: not_applicable
    else if (key === '5' || key === 'x') {
      e.preventDefault();
      document.getElementById('lbl_na').checked = true;
      onLabelSelected();
    }
    // Navigation: Left / A, Right / D
    else if (e.key === 'ArrowLeft' || key === 'a') {
      e.preventDefault();
      if (state.currentIndex > 0) loadSample(state.currentIndex - 1);
    }
    else if (e.key === 'ArrowRight' || key === 'd') {
      e.preventDefault();
      if (state.currentIndex < state.filteredSamples.length - 1) loadSample(state.currentIndex + 1);
    }
    // Save: Enter or S
    else if (e.key === 'Enter' || key === 's') {
      e.preventDefault();
      saveCurrentAnnotation(e.shiftKey); // Shift+Enter saves and advances
    }
    // Cycle view mode: O
    else if (key === 'o') {
      e.preventDefault();
      cycleViewMode();
    }
    // Reset transform: R
    else if (key === 'r') {
      e.preventDefault();
      resetTransform();
    }
    // Zoom: + / -
    else if (key === '+' || key === '=') {
      e.preventDefault();
      setZoom(state.zoom + 0.15);
    }
    else if (key === '-' || key === '_') {
      e.preventDefault();
      setZoom(state.zoom - 0.15);
    }
  }

  // Start app on DOMContentLoaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }

})();

