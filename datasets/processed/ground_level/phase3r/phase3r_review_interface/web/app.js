/**
 * CLIMORA Phase 3R — Independent Human Review Client
 * Manages blind review state, keyboard navigation, submission, and post-decision comparison reveal.
 */

let records = [];
let currentIndex = 0;
let currentRecord = null;

const elements = {
    reviewedCount: document.getElementById("reviewed-count"),
    totalCount: document.getElementById("total-count"),
    progressBarFill: document.getElementById("progress-bar-fill"),
    progressPercent: document.getElementById("progress-percent"),
    reviewImage: document.getElementById("review-image"),
    imageLoading: document.getElementById("image-loading"),
    btnPrev: document.getElementById("btn-prev"),
    btnNext: document.getElementById("btn-next"),
    queuePosition: document.getElementById("queue-position"),
    infoQueueId: document.getElementById("info-queue-id"),
    infoSampleId: document.getElementById("info-sample-id"),
    infoOrigLabel: document.getElementById("info-orig-label"),
    infoSourcePath: document.getElementById("info-source-path"),
    infoCrossDup: document.getElementById("info-cross-dup"),
    infoStatus: document.getElementById("info-status"),
    comparisonCard: document.getElementById("comparison-card"),
    agreementBadge: document.getElementById("agreement-badge"),
    compHumanLabel: document.getElementById("comp-human-label"),
    compReviewerId: document.getElementById("comp-reviewer-id"),
    compHumanConf: document.getElementById("comp-human-conf"),
    compAiLabel: document.getElementById("comp-ai-label"),
    compAiCat: document.getElementById("comp-ai-cat"),
    compAiNotes: document.getElementById("comp-ai-notes"),
    annotationForm: document.getElementById("annotation-form"),
    reviewerId: document.getElementById("reviewer-id"),
    confidence: document.getElementById("confidence"),
    reviewerNotes: document.getElementById("reviewer-notes"),
    btnSubmit: document.getElementById("btn-submit"),
    btnReset: document.getElementById("btn-reset"),
    saveStatus: document.getElementById("save-status")
};

// Initialize Application
async function init() {
    // Restore persistent reviewer ID from localStorage
    const savedReviewerId = localStorage.getItem("climora_reviewer_id");
    if (savedReviewerId) {
        elements.reviewerId.value = savedReviewerId;
    }

    await loadProgress();
    await loadRecords();
    setupEventListeners();
}

async function loadProgress() {
    try {
        const resp = await fetch("/api/progress");
        if (!resp.ok) return;
        const data = await resp.json();
        elements.reviewedCount.textContent = data.reviewed_count;
        elements.totalCount.textContent = data.initial_queue_size;
        elements.progressBarFill.style.width = `${data.progress_percentage}%`;
        elements.progressPercent.textContent = `${data.progress_percentage}%`;
    } catch (err) {
        console.error("Error loading progress:", err);
    }
}

async function loadRecords() {
    try {
        const resp = await fetch("/api/records");
        if (!resp.ok) return;
        const data = await resp.json();
        records = data.records || [];
        if (records.length > 0) {
            // Find first pending record if any
            const firstPendingIdx = records.findIndex(r => r.review_status === "pending_human_review");
            currentIndex = firstPendingIdx >= 0 ? firstPendingIdx : 0;
            displayRecord(currentIndex);
        }
    } catch (err) {
        console.error("Error loading records:", err);
    }
}

async function displayRecord(idx) {
    if (idx < 0 || idx >= records.length) return;
    currentIndex = idx;
    const baseRec = records[idx];

    // Update queue position text
    elements.queuePosition.textContent = `Record ${idx + 1} of ${records.length}`;
    elements.btnPrev.disabled = idx === 0;
    elements.btnNext.disabled = idx === records.length - 1;

    // Fetch full record from server to ensure latest state
    elements.imageLoading.style.display = "flex";
    try {
        const resp = await fetch(`/api/record/${baseRec.queue_id}`);
        if (!resp.ok) throw new Error("Failed to load record details");
        currentRecord = await resp.json();
    } catch (e) {
        currentRecord = baseRec;
    }

    // Populate metadata
    elements.infoQueueId.textContent = currentRecord.queue_id;
    elements.infoSampleId.textContent = currentRecord.sample_id;
    elements.infoOrigLabel.textContent = currentRecord.original_dataset_label;
    elements.infoSourcePath.textContent = currentRecord.source_relative_path;
    elements.infoCrossDup.textContent = currentRecord.is_cross_dataset_duplicate;

    // Status pill
    elements.infoStatus.className = "status-pill";
    if (currentRecord.review_status === "reviewed") {
        elements.infoStatus.classList.add("reviewed");
        elements.infoStatus.textContent = "Reviewed";
    } else {
        elements.infoStatus.classList.add("pending");
        elements.infoStatus.textContent = "Pending Human Review";
    }

    // Load full-resolution image
    elements.reviewImage.onload = () => {
        elements.imageLoading.style.display = "none";
    };
    elements.reviewImage.onerror = () => {
        elements.imageLoading.textContent = "Error loading image from archive.";
    };
    elements.reviewImage.src = `/api/image/${currentRecord.queue_id}?t=${Date.now()}`;

    // Populate or clear form
    if (currentRecord.review_status === "reviewed") {
        const radio = elements.annotationForm.querySelector(`input[name="human_label"][value="${currentRecord.human_verified_label}"]`);
        if (radio) radio.checked = true;
        elements.confidence.value = currentRecord.human_confidence || "medium";
        elements.reviewerId.value = currentRecord.human_reviewer_id || elements.reviewerId.value;
        elements.reviewerNotes.value = currentRecord.human_reviewer_notes || "";

        // Show Post-Decision Comparison
        showComparison(currentRecord);
    } else {
        // Blind Review Mode: Clear radio selection and hide comparison
        const checkedRadio = elements.annotationForm.querySelector('input[name="human_label"]:checked');
        if (checkedRadio) checkedRadio.checked = false;
        elements.confidence.value = "high";
        elements.reviewerNotes.value = "";
        hideComparison();
    }

    elements.saveStatus.textContent = "";
}

function showComparison(rec) {
    elements.comparisonCard.classList.remove("hidden");
    elements.compHumanLabel.textContent = rec.human_verified_label.toUpperCase().replace("_", " ");
    elements.compReviewerId.textContent = rec.human_reviewer_id || "-";
    elements.compHumanConf.textContent = (rec.human_confidence || "-").toUpperCase();

    elements.compAiLabel.textContent = rec.ai_label.toUpperCase().replace("_", " ");
    elements.compAiCat.textContent = rec.ai_category || "-";
    elements.compAiNotes.textContent = rec.ai_notes || "None provided";

    elements.agreementBadge.className = "agreement-badge";
    if (rec.agreement_with_ai === "AGREED") {
        elements.agreementBadge.classList.add("agreed");
        elements.agreementBadge.textContent = "✓ AGREED WITH AI";
    } else if (rec.agreement_with_ai === "DISAGREED") {
        elements.agreementBadge.classList.add("disagreed");
        elements.agreementBadge.textContent = "✕ DISAGREED / CORRECTED";
    } else {
        elements.agreementBadge.classList.add("pending");
        elements.agreementBadge.textContent = "PENDING";
    }
}

function hideComparison() {
    elements.comparisonCard.classList.add("hidden");
}

async function handleFormSubmit(e) {
    if (e) e.preventDefault();
    if (!currentRecord) return;

    const selectedRadio = elements.annotationForm.querySelector('input[name="human_label"]:checked');
    if (!selectedRadio) {
        alert("Please select a verified label (1-5) before saving.");
        return;
    }

    const reviewerId = elements.reviewerId.value.trim();
    if (!reviewerId) {
        alert("Reviewer ID is required.");
        elements.reviewerId.focus();
        return;
    }
    localStorage.setItem("climora_reviewer_id", reviewerId);

    const payload = {
        queue_id: currentRecord.queue_id,
        human_verified_label: selectedRadio.value,
        human_confidence: elements.confidence.value,
        human_reviewer_id: reviewerId,
        human_reviewer_notes: elements.reviewerNotes.value.trim()
    };

    elements.btnSubmit.disabled = true;
    elements.saveStatus.textContent = "Saving decision...";

    try {
        const resp = await fetch("/api/review", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload)
        });

        if (!resp.ok) {
            const errData = await resp.json().catch(() => ({}));
            throw new Error(errData.message || "Failed to save review");
        }

        const res = await resp.json();
        currentRecord = res.record;
        records[currentIndex] = currentRecord;

        // Update UI
        elements.infoStatus.className = "status-pill reviewed";
        elements.infoStatus.textContent = "Reviewed";
        showComparison(currentRecord);

        elements.saveStatus.innerHTML = `<span style="color: #10b981;">Decision saved successfully. AI comparison revealed above.</span>`;
        await loadProgress();
    } catch (err) {
        console.error("Save error:", err);
        elements.saveStatus.innerHTML = `<span style="color: #ef4444;">Error: ${err.message}</span>`;
    } finally {
        elements.btnSubmit.disabled = false;
    }
}

async function handleReset() {
    if (!currentRecord) return;
    if (!confirm(`Reset record ${currentRecord.queue_id} back to Pending Human Review? This will re-hide AI predictions.`)) {
        return;
    }

    try {
        const resp = await fetch("/api/reset", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ queue_id: currentRecord.queue_id })
        });

        if (!resp.ok) throw new Error("Failed to reset record");
        const res = await resp.json();
        currentRecord = res.record;
        records[currentIndex] = currentRecord;

        await loadProgress();
        displayRecord(currentIndex);
    } catch (err) {
        console.error("Reset error:", err);
        alert(`Reset failed: ${err.message}`);
    }
}

function setupEventListeners() {
    elements.btnPrev.addEventListener("click", () => {
        if (currentIndex > 0) displayRecord(currentIndex - 1);
    });

    elements.btnNext.addEventListener("click", () => {
        if (currentIndex < records.length - 1) displayRecord(currentIndex + 1);
    });

    elements.annotationForm.addEventListener("submit", handleFormSubmit);
    elements.btnReset.addEventListener("click", handleReset);

    // Keyboard Shortcuts
    window.addEventListener("keydown", (e) => {
        const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : "";
        const isInputFocused = activeTag === "input" || activeTag === "textarea" || activeTag === "select";

        // Navigation (Left / Right Arrow)
        if (!isInputFocused) {
            if (e.key === "ArrowLeft") {
                if (currentIndex > 0) displayRecord(currentIndex - 1);
            } else if (e.key === "ArrowRight") {
                if (currentIndex < records.length - 1) displayRecord(currentIndex + 1);
            } else if (["1", "2", "3", "4", "5"].includes(e.key)) {
                const labelMap = {
                    "1": "flood",
                    "2": "water_accumulation",
                    "3": "no_flood",
                    "4": "uncertain",
                    "5": "not_applicable"
                };
                const val = labelMap[e.key];
                const radio = elements.annotationForm.querySelector(`input[name="human_label"][value="${val}"]`);
                if (radio) radio.checked = true;
            }
        }

        // Enter key to submit when not focused on textarea
        if (e.key === "Enter" && activeTag !== "textarea") {
            e.preventDefault();
            handleFormSubmit();
        }
    });
}

// Start app on DOMContentLoaded
document.addEventListener("DOMContentLoaded", init);

