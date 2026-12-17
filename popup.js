const assignmentList = document.getElementById("assignmentList");
const summaryText = document.getElementById("summaryText");
const pendingCount = document.getElementById("pendingCount");
const dueSoonCount = document.getElementById("dueSoonCount");
const missedCount = document.getElementById("missedCount");
const lastSyncText = document.getElementById("lastSyncText");

const refreshBtn = document.getElementById("refreshBtn");
const dashboardBtn = document.getElementById("dashboardBtn");
const openLmsBtn = document.getElementById("openLmsBtn");
const clearBtn = document.getElementById("clearBtn");

document.addEventListener("DOMContentLoaded", loadAssignments);

refreshBtn.addEventListener("click", async () => {
  refreshBtn.textContent = "Scanning...";
  refreshBtn.disabled = true;

  chrome.runtime.sendMessage({ type: "SCAN_CURRENT_TAB" }, async (response) => {
    refreshBtn.textContent = "↻ Refresh";
    refreshBtn.disabled = false;

    if (!response || !response.success) {
      alert(response?.error || "Could not scan. Open LMS assignment page first.");
      return;
    }

    await loadAssignments();
  });
});

dashboardBtn.addEventListener("click", () => {
  chrome.tabs.create({
    url: chrome.runtime.getURL("dashboard.html")
  });
});

openLmsBtn.addEventListener("click", () => {
  chrome.tabs.create({
    url: "https://cms.bahria.edu.pk/"
  });
});

clearBtn.addEventListener("click", () => {
  const confirmed = confirm("Clear all saved assignments?");

  if (!confirmed) return;

  chrome.runtime.sendMessage({ type: "CLEAR_ASSIGNMENTS" }, () => {
    loadAssignments();
  });
});

async function loadAssignments() {
  chrome.runtime.sendMessage({ type: "GET_ASSIGNMENTS" }, (response) => {
    if (!response || !response.success) {
      renderEmpty("Could not load assignments.");
      return;
    }

    const assignments = normalizeAssignments(response.assignments || []);
    renderStats(assignments);
    renderAssignments(assignments);
    renderLastSync(response.lastSync);
  });
}

function normalizeAssignments(assignments) {
  const now = new Date();

  return assignments
    .map((item) => {
      const deadlineDate = new Date(item.deadlineISO || item.deadline);
      const diffMs = deadlineDate - now;
      const diffHours = diffMs / (1000 * 60 * 60);
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

      const isInvalidDate = isNaN(deadlineDate.getTime());
      const isMissed = !item.isSubmitted && !isInvalidDate && diffMs < 0;

      return {
        ...item,
        deadlineDate,
        diffMs,
        diffHours,
        diffDays,
        isMissed,
        isInvalidDate
      };
    })
    .sort((a, b) => {
      if (a.isSubmitted !== b.isSubmitted) return a.isSubmitted ? 1 : -1;
      if (a.isMissed !== b.isMissed) return a.isMissed ? 1 : -1;
      return a.deadlineDate - b.deadlineDate;
    });
}

function renderStats(assignments) {
  const pending = assignments.filter((item) => !item.isSubmitted && !item.isMissed);
  const dueSoon = pending.filter((item) => item.diffHours >= 0 && item.diffHours <= 48);
  const missed = assignments.filter((item) => item.isMissed);

  pendingCount.textContent = pending.length;
  dueSoonCount.textContent = dueSoon.length;
  missedCount.textContent = missed.length;

  summaryText.textContent = `${pending.length} pending assignment(s)`;
}

function renderAssignments(assignments) {
  if (!assignments.length) {
    renderEmpty("No assignments found yet. Open LMS Assignments page and click Refresh.");
    return;
  }

  const pendingFirst = assignments.filter((item) => !item.isSubmitted);

  assignmentList.innerHTML = pendingFirst
    .map((item) => createCardHTML(item))
    .join("");
}

function createCardHTML(item) {
  const status = getStatus(item);
  const dateText = item.isInvalidDate
    ? item.deadline
    : formatDate(item.deadlineDate);

  const cardClass = item.isSubmitted
    ? "submitted"
    : item.isMissed
      ? "missed"
      : "";

  const badgeClass = item.isSubmitted
    ? "submitted"
    : item.isMissed
      ? "missed"
      : "";

  const link = item.submitLink || item.sourceUrl || "#";

  return `
    <article class="card ${cardClass}">
      <div class="card-header">
        <div class="title">${escapeHTML(item.title)}</div>
        <div class="badge ${badgeClass}">${escapeHTML(status)}</div>
      </div>

      <div class="course">📘 ${escapeHTML(item.course || "Unknown Course")}</div>

      <div class="deadline-row">
        <div class="deadline">📅 ${escapeHTML(dateText)}</div>
        <a class="open-btn" href="${escapeAttribute(link)}" target="_blank">Open</a>
      </div>
    </article>
  `;
}

function getStatus(item) {
  if (item.isSubmitted) return "Submitted";
  if (item.isMissed) return "Missed";

  if (item.diffDays <= 0) return "Due today";
  if (item.diffDays === 1) return "1 day left";

  return `${item.diffDays} days left`;
}

function renderLastSync(lastSync) {
  if (!lastSync) {
    lastSyncText.textContent = "Last sync: Not synced yet";
    return;
  }

  lastSyncText.textContent = `Last sync: ${formatDate(new Date(lastSync))}`;
}

function renderEmpty(message) {
  assignmentList.innerHTML = `<div class="empty">${escapeHTML(message)}</div>`;
  summaryText.textContent = "No saved deadlines";
  pendingCount.textContent = "0";
  dueSoonCount.textContent = "0";
  missedCount.textContent = "0";
  lastSyncText.textContent = "Last sync: Not synced yet";
}

function formatDate(date) {
  return date.toLocaleString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function escapeHTML(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHTML(value);
}